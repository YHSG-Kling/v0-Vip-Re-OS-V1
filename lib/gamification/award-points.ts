// lib/gamification/award-points.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE ONE POINT-AWARD PATH.
//
// Six writers used to advance an agent's points and no two of them agreed:
//
//   app/actions/gamification.addPoints          read agents.gamification_points,
//                                               added, wrote it back, THEN logged.
//   app/actions/agents.awardPoints              same read-modify-write, and its
//                                               ledger insert supplied NO
//                                               brokerage_id — so every row it
//                                               wrote was invisible to the
//                                               leaderboard populator, which
//                                               filters on that column.
//   app/actions/onboarding/mentor-session       raw ledger insert, no total.
//   lib/recruiting/challenge-runner             raw ledger insert, no total.
//   app/actions/listing-lifecycle-core          +50 straight onto the total, NO
//                                               ledger row at all.
//   app/actions/ai-agent-onboarding             `gamification_points = 100` —
//                                               an absolute OVERWRITE that
//                                               DELETED whatever the agent had
//                                               earned, and no ledger row.
//
// Two consequences, both structural. First, every read-modify-write pair is a
// lost update: two awards landing between the same SELECT and UPDATE keep only
// one. Second, `agents.gamification_points` and `SUM(agent_points_log.points)`
// could never agree, so the tier an agent is shown and the board they are ranked
// on were computed from two different numbers.
//
// public.award_agent_points() (m484) does the increment and the ledger insert in
// ONE statement pair inside ONE transaction, deriving the tenant from the agents
// row so a caller cannot mis-stamp it. This module is the only way the app calls
// it — pass the client you already resolved (RLS client, or the service client for
// cron/kernel lanes); the RPC authorises either.

// The enum only (pure string constants) — this module stays importable without a
// server runtime; the kernel emitter is lazy-imported where a badge is written.
import { KernelEvent } from "@/lib/kernel/events"
// Pure data (type-only import back into this module — no runtime cycle).

// TOMBSTONE: lib/gamification/award-census.ts merged here (its one importer); this file is the survivor.
// lib/gamification/award-census.ts
// ─────────────────────────────────────────────────────────────────────────────
// WAVE 154 (lane 154E — owner: "why is the gamification award function retired? that function needs to work.")
//
// THE AWARD CENSUS: for every reason the ledger can carry, WHERE the trusted business event comes from and HOW MUCH it can
// be trusted. Pure data, importable from a Client Component (award-points.ts imports it to decide what a surface may
// ADVERTISE). It deliberately does NOT declare a state: scripts/gamification-guard.ts DERIVES each reason's state —
// WORKING / NO EMITTER / EMITTER NOT WIRED / ADVERTISED BUT UNEARNABLE / EARNABLE BUT NOT SHOWN — from this census, the
// live LIFECYCLE_AWARD_RULES, the advertised list, and the emitter patterns found in STRIPPED source. A census row that
// names an emitter the source no longer carries turns the guard red, so this table cannot drift from the code.

/**
 * How far the triggering moment can be trusted as a REAL outcome.
 *   verified_outcome — a third party, a provider, the stage machine or a cron proves it (a close, a published post with an
 *                      external id, an accredited CE webhook, a client-authored review, a system-matched mentor pairing).
 *   bounded_self     — the seat performs it, but the award is bounded so it cannot be farmed (once per onboarding step,
 *                      once per agent for life).
 *   booking_only     — the event is a BOOKING, not a held outcome. Earnable (bounded), never advertised.
 *   self_attested    — the seat merely asserts it (types a number, posts a watch percentage, creates its own record).
 *                      NEVER wired to an award: that is the hole wave 153 closed.
 *   none             — no event exists at all.
 */
export type AwardTrust = "verified_outcome" | "bounded_self" | "booking_only" | "self_attested" | "none"

export interface AwardCensusRow {
  reason: PointReason | "CHALLENGE_PRIZE" | "ADMIN_ADJUSTMENT"
  /** How the award is reached: the event reactor (a LIFECYCLE_AWARD_RULES row), a call site, or nothing. */
  path: "reactor" | "call_site" | "none"
  /** The business moment, in words. */
  trigger: string
  /** file + a code token the guard must find in that file's STRIPPED source (proves the emitter / caller still stands). */
  emitters: ReadonlyArray<{ file: string; token: string }>
  trust: AwardTrust
  /** How the earning agents.id is reached (agents.id and users.id are DISJOINT — cross via agents.user_id). */
  agent: string
  /** Set when an owner decision is required before this reason can be earned or advertised. */
  ownerDecision?: string
}

export const AWARD_CENSUS: readonly AwardCensusRow[] = [
  { reason: "LISTING_CLOSED", path: "reactor", trigger: "TRANSACTION_CLOSED — the kernel close command or the gated stage machine", trust: "verified_outcome",
    emitters: [{ file: "lib/kernel/transactions.ts", token: "KernelEvent.TRANSACTION_CLOSED" }, { file: "lib/transactions/stage-progression.ts", token: "KernelEvent.TRANSACTION_CLOSED" }],
    agent: "transactions.agent_id (entity transaction)" },
  { reason: "FIRST_CLOSE", path: "reactor", trigger: "the agent's first TRANSACTION_CLOSED, once for life", trust: "verified_outcome",
    emitters: [{ file: "lib/kernel/transactions.ts", token: "KernelEvent.TRANSACTION_CLOSED" }, { file: "lib/transactions/stage-progression.ts", token: "KernelEvent.TRANSACTION_CLOSED" }],
    agent: "transactions.agent_id" },
  { reason: "REPEAT_CLIENT_CLOSED", path: "reactor", trigger: "TRANSACTION_CLOSED where either contact already closed with this agent", trust: "verified_outcome",
    emitters: [{ file: "lib/kernel/transactions.ts", token: "KernelEvent.TRANSACTION_CLOSED" }], agent: "transactions.agent_id + prior closed/funded transaction" },
  { reason: "REFERRAL_CONVERTED", path: "reactor", trigger: "a referral marked won AND evidenced by a closed/funded transaction (referrals.transaction_id or the referred contact on the deal); or that deal closing after the referral was won — once per transaction", trust: "verified_outcome",
    emitters: [{ file: "app/actions/referrals/referral-actions.ts", token: "KernelEvent.REFERRAL_CONVERTED" }, { file: "lib/kernel/transactions.ts", token: "KernelEvent.TRANSACTION_CLOSED" }],
    agent: "referrals.agent_id" },
  { reason: "SHOWING_COMPLETED", path: "reactor", trigger: "a real showings row marked completed (never a requested or proposed slot)", trust: "verified_outcome",
    emitters: [{ file: "app/actions/showings.ts", token: "KernelEvent.SHOWING_COMPLETED" }, { file: "app/actions/seller-showings.ts", token: "KernelEvent.SHOWING_COMPLETED" }],
    agent: "metadata.agent_id, else showings.agent_id" },
  { reason: "OFFER_SUBMITTED", path: "reactor", trigger: "the buyer lifecycle crossing into BUYER_OFFER_SUBMITTED — once per buyer contact", trust: "verified_outcome",
    emitters: [{ file: "lib/buyer-lifecycle/lifecycle-logger.ts", token: "KernelEvent.OFFER_SUBMITTED" }], agent: "contacts.agent_id (entity buyer_lifecycle)" },
  { reason: "SOCIAL_POST_PUBLISHED", path: "reactor", trigger: "the publisher cron posted an APPROVED post and got an external post id", trust: "verified_outcome",
    emitters: [{ file: "app/api/cron/publish-social-posts/route.ts", token: "KernelEvent.SOCIAL_POST_PUBLISHED" }], agent: "social_posts.agent_id, else social_posts.user_id → agents.user_id" },
  { reason: "CLIENT_REVIEW_RECEIVED", path: "reactor", trigger: "the CLIENT (isContactSelf) submits a review or testimonial; rating null (testimonial) or ≥ 4 — once per client per year", trust: "verified_outcome",
    emitters: [{ file: "lib/reputation/review-landed.ts", token: "KernelEvent.REVIEW_RECEIVED" }, { file: "app/actions/portal-lifetime.ts", token: "onReviewLanded(" }, { file: "app/actions/multi-persona.ts", token: "onReviewLanded(" }],
    agent: "agent_reviews.agent_id (entity agent_review)" },
  { reason: "CERTIFICATION_EARNED", path: "reactor", trigger: "awardCertification inserts an agent_certifications row after a SERVER re-check of eligibility (once per certification name)", trust: "verified_outcome",
    emitters: [{ file: "lib/onboarding/certification-engine.ts", token: "KernelEvent.CERTIFICATION_AWARDED" }], agent: "agent_certifications.agent_id" },
  { reason: "CE_COMPLETED", path: "reactor", trigger: "an accredited CE provider webhook records a NEW agent_ce_completions row", trust: "verified_outcome",
    emitters: [{ file: "app/api/webhooks/ce-provider/route.ts", token: "KernelEvent.CE_COMPLETED" }], agent: "metadata.agent_id (provider-resolved)" },
  { reason: "COMPETENCY_IMPROVED", path: "reactor", trigger: "the adaptive development radar measured a competency RISE — once per competency per year", trust: "verified_outcome",
    emitters: [{ file: "lib/education/skill-freshness-radar.ts", token: "KernelEvent.COMPETENCY_IMPROVED" }], agent: "metadata.agent_id" },
  { reason: "MENTOR_SESSION_HELD", path: "reactor", trigger: "a session logged by a PARTY to an ACTIVE system-matched mentor pairing — both parties, once per pairing per ISO week", trust: "verified_outcome",
    emitters: [{ file: "app/actions/onboarding/mentor-session.ts", token: "KernelEvent.MENTOR_SESSION_HELD" }], agent: "metadata.mentor_agent_id + mentee_agent_id (from agent_mentor_relationships)" },
  { reason: "ONBOARDING_COMPLETED", path: "reactor", trigger: "the agent onboarding completion edge (false → true) or completeOnboarding — once for life", trust: "bounded_self",
    emitters: [{ file: "lib/kernel/agent-onboarding.ts", token: "KernelEvent.ONBOARDING_COMPLETED" }, { file: "lib/onboarding/certification-engine.ts", token: "KernelEvent.ONBOARDING_COMPLETED" }, { file: "lib/kernel/onboarding.ts", token: "KernelEvent.USER_ONBOARDING_COMPLETED" }],
    agent: "agent_onboarding.agent_id / users.id → agents.user_id" },
  { reason: "ONBOARDING_STEP_COMPLETED", path: "reactor", trigger: "an onboarding step completed — once per step uuid", trust: "bounded_self",
    emitters: [{ file: "lib/kernel/onboarding.ts", token: "KernelEvent.USER_ONBOARDING_STEP_COMPLETED" }], agent: "users.id → agents.user_id" },
  { reason: "FIRST_CONTACT", path: "reactor", trigger: "the agent's first CONTACT_CREATED, once for life (never a sale milestone)", trust: "bounded_self",
    emitters: [{ file: "lib/kernel/crm.ts", token: "KernelEvent.CONTACT_CREATED" }], agent: "contacts.agent_id" },
  // WAVE 155 (155C — owner R3 "appt with a signed agreement"): the booking award is RETIRED (no rule); the appointment earns
  // only as SIGNED_AGREEMENT_APPOINTMENT below. Kept here because historical ledger rows may carry the reason.
  { reason: "FIRST_APPOINTMENT", path: "none", trigger: "RETIRED (owner R3): ISA_APPOINTMENT_SCHEDULED is a BOOKING — a booked or held appointment alone earns nothing", trust: "booking_only",
    emitters: [{ file: "lib/ai-isa/appointment-scheduler.ts", token: "KernelEvent.ISA_APPOINTMENT_SCHEDULED" }], agent: "—" },
  { reason: "SIGNED_AGREEMENT_APPOINTMENT", path: "reactor", trigger: "an EXECUTED listing agreement (both signatures + compliance passed) or buyer agreement (provider / click-through, or a recorded wet signature WITH the document) preceded by a genuine, held appointment by that agent with that client — once per agreement (the root of a correction chain). Both emits reach the reactor: the listing agreement's, and (wave 155, lane 155R12) the buyer agreement's at all three places it becomes executed — the provider webhook, the buyer's click-through and the agent-recorded signature", trust: "verified_outcome",
    emitters: [{ file: "app/actions/seller-listing/execution-engine.ts", token: "KernelEvent.LISTING_AGREEMENT_SIGNED" },
      { file: "lib/esign-webhooks/finalize-packet.ts", token: "processKernelEvent({ event: KernelEvent.BUYER_BROKER_AGREEMENT_SIGNED" },
      { file: "app/actions/buyer-broker-agreements.ts", token: "processKernelEvent({ event: KernelEvent.BUYER_BROKER_AGREEMENT_SIGNED" }], agent: "listings.agent_id / buyer_broker_agreements.agent_id (from the evidence row, never the payload)" },
  { reason: "WORK_ANNIVERSARY", path: "reactor", trigger: "the weekly recruit-outreach cron finds a work anniversary — once per year", trust: "verified_outcome",
    emitters: [{ file: "lib/gamification/work-anniversaries.ts", token: "KernelEvent.AGENT_WORK_ANNIVERSARY" }], agent: "entity agent" },
  { reason: "LIFETIME_TOUCHPOINT_KEPT", path: "reactor", trigger: "a lifetime touch actually SENT (the one sent-row ledger) — once per client per year", trust: "verified_outcome",
    emitters: [{ file: "lib/sphere/lifetime-touchpoint-ledger.ts", token: "KernelEvent.LIFETIME_CUSTOMER_TOUCHPOINT_SENT" }], agent: "metadata.agent_id" },
  { reason: "SELLER_LIFETIME_TRANSITION", path: "reactor", trigger: "the seller's post-close lifetime transition (side seller)", trust: "verified_outcome",
    emitters: [{ file: "lib/application/listing-lifecycle.ts", token: "KernelEvent.LIFETIME_CUSTOMER" }], agent: "metadata.agent_id" },
  // WAVE 157 (157R.2, D23): ONCE per (receiving agent, contact) — a re-move of the same client to the same agent earns nothing new.
  { reason: "CONTACT_ASSIGNED", path: "call_site", trigger: "an authorized reassignment moves a contact to the agent — once per agent per contact for life", trust: "verified_outcome",
    emitters: [{ file: "app/actions/contact-reassignment.ts", token: "awardAgentPointsOnce(svc," }], agent: "input.toAgentId, proven in-tenant and active before the move" },
  { reason: "CHALLENGE_PRIZE", path: "call_site", trigger: "a broker-created challenge ends; the cron scores it and pays the configured prize — once per challenge per winner", trust: "verified_outcome",
    emitters: [{ file: "lib/recruiting/challenge-runner.ts", token: "awardAgentPointsOnce(svc," }], agent: "challenge_participants.agent_id" },
  { reason: "ADMIN_ADJUSTMENT", path: "call_site", trigger: "a tenant admin's audited correction (reason + action ledger), never to their own record", trust: "verified_outcome",
    emitters: [{ file: "app/actions/gamification.ts", token: "awardAgentPointsOnce(svc," }], agent: "agents.id read in the session's tenant" },
  // ── no trusted event — NOT wired, NOT advertised ──
  { reason: "REFERRAL_CREATED", path: "none", trigger: "createReferral — the seat types its own referral record (any number of them)", trust: "self_attested",
    emitters: [{ file: "app/actions/referrals/referral-actions.ts", token: "KernelEvent.REFERRAL_RECEIVED" }], agent: "referrals.agent_id",
    ownerDecision: "A referral is credited when it CLOSES (REFERRAL_CONVERTED, evidenced). Points for merely entering one need a third-party author (a partner-portal submission) first." },
  // WAVE 155 (155C): the two former owner questions, answered by the owner (R1, R2) and moved up into the verified rows.
  { reason: "TRAINING_COMPLETED", path: "reactor", trigger: "a course quiz PASSED — graded on the server by gradeQuiz from the stored questions at the course threshold, persisted, once per course (the watched-video emitter, entity 'agent', never earns)", trust: "verified_outcome",
    emitters: [{ file: "app/actions/academy-learning.ts", token: "KernelEvent.TRAINING_COURSE_COMPLETED" }, { file: "lib/academy/course-completion.ts", token: "gradeQuiz(questions, clean" }],
    agent: "metadata.agent_id, re-verified through agents.user_id → the learner's persisted passing attempt" },
  { reason: "OPEN_HOUSE_HOSTED", path: "reactor", trigger: "an open house HELD — the host ends it (or the post-event sweep finds a sign-in), never from draft or cancelled; one per listing + date (a duplicate calendar row counts once); sign-ins and RSVPs stay a separate analytic", trust: "verified_outcome",
    emitters: [{ file: "lib/gamification/lifecycle-awards.ts", token: "KernelEvent.LISTING_OPEN_HOUSE_COMPLETED" }, { file: "app/actions/seller-open-house.ts", token: "recordOpenHouseHeld(" }, { file: "app/actions/open-house-automation.ts", token: "recordOpenHouseHeld(" }],
    agent: "open_house_events.agent_id of the canonical held row" },
  { reason: "VENDOR_REVIEW_WRITTEN", path: "none", trigger: "VENDOR_REVIEW_SUBMITTED is in the enum and nothing emits it", trust: "none", emitters: [], agent: "—",
    ownerDecision: "Should an agent earn points for reviewing a vendor (submitVendorReview, verified when a party to the deal)?" },
  { reason: "FOLLOWUP_SENT", path: "none", trigger: "no follow-up-sent event exists", trust: "none", emitters: [], agent: "—",
    ownerDecision: "No trusted follow-up outcome exists; retire the reason or name the event." },
  { reason: "CAP_HIT", path: "none", trigger: "KernelEvent.CAP_HIT has no emitter", trust: "none", emitters: [], agent: "—",
    ownerDecision: "A commission-cap award would tie points to compensation — confirm it stays unearned." },
]


/**
 * Canonical point values. Lives here, not in a "use server" module, so it can be a
 * const — and so the SURFACE that advertises "+50 for a showing" and the AWARDER
 * that grants it read the same number. They did not: /dashboard/motivation
 * advertised 500 for a closed deal, 200 for a referral and 50 for a showing, while
 * the awarder granted 100, 75 and 10. Every card on that page overstated the reward
 * by between 2x and 5x.
 */
export const POINT_VALUES = {
  LISTING_CLOSED: 100,
  OFFER_SUBMITTED: 50,
  REFERRAL_CREATED: 75,
  VENDOR_REVIEW_WRITTEN: 25,
  SHOWING_COMPLETED: 50,
  FOLLOWUP_SENT: 10,
  SOCIAL_POST_PUBLISHED: 15,
  TRAINING_COMPLETED: 25,
  OPEN_HOUSE_HOSTED: 25,
  CONTACT_ASSIGNED: 10,
  ONBOARDING_STEP_COMPLETED: 10,
  ONBOARDING_COMPLETED: 100,
  SELLER_LIFETIME_TRANSITION: 50,
  MENTOR_SESSION_HELD: 75,
  CAP_HIT: 200,
  // ── Layer-6 lifecycle milestones (wave 103, lane 103C) — awarded by the EVENT
  //    REACTOR on canonical kernel events (awardLifecycleMilestones below), never by
  //    a call site. "FIRST_*" fire once per agent for life; the rest once per
  //    reference (the certification, the close, the session, the referral).
  CERTIFICATION_EARNED: 150,
  FIRST_CONTACT: 25,
  FIRST_APPOINTMENT: 50,
  FIRST_CLOSE: 250,
  CE_COMPLETED: 25,
  WORK_ANNIVERSARY: 100,
  /** The owner's "knows the client for life" model: a kept anniversary touch on a past client. */
  LIFETIME_TOUCHPOINT_KEPT: 15,
  REFERRAL_CONVERTED: 100,
  /** A close for a contact the agent has ALREADY closed with — the repeat client. */
  REPEAT_CLIENT_CLOSED: 150,
  /** Wave 106 (106D): a competency score ROSE on evidence (the adaptive development loop's update
   *  step). The improvement earns it — a completed module earns nothing here by design. */
  COMPETENCY_IMPROVED: 50,
  /** WAVE 154 (154E): a CLIENT-authored review / testimonial (REVIEW_RECEIVED). 25 is not new: it is what the retired
   *  `review_received` action key paid (it mapped onto VENDOR_REVIEW_WRITTEN, 25). That key fired when an AI review-REQUEST
   *  draft was generated, not when a client reviewed — the value moves onto the real moment. Owner may re-price. */
  CLIENT_REVIEW_RECEIVED: 25,
  /** WAVE 155 (155C — owner R3: "appt with a signed agreement"): an appointment that the agent turned into an EXECUTED
   *  listing / buyer agreement. 50 is not new: it is FIRST_APPOINTMENT's value, which paid on a BOOKING (retired below — a
   *  booking alone earns nothing). Once per agreement (the canonical executed row). Owner may re-price. */
  SIGNED_AGREEMENT_APPOINTMENT: 50,
} as const

export type PointReason = keyof typeof POINT_VALUES

/**
 * Every earning action a surface could name, with its label. The list a surface may ADVERTISE is POINT_EARNING_ACTIONS
 * below — derived from this by "a live award rule exists" — because advertising points nothing awards is the same lie as
 * advertising the wrong number (see POINT_VALUES).
 */
const EARNING_ACTION_LABELS: ReadonlyArray<{ reason: PointReason; label: string }> = [
  { reason: "LISTING_CLOSED", label: "Close a deal" },
  { reason: "FIRST_CLOSE", label: "Your first closing (one time)" },
  { reason: "REPEAT_CLIENT_CLOSED", label: "Close again with a past client" },
  // WAVE 154 (154E): "Send a referral" is no longer offered — entering a referral is self-attested (any number of
  // records). The referral now earns when it CLOSES, evidenced by the closed transaction.
  { reason: "REFERRAL_CONVERTED", label: "A referral closes" },
  { reason: "SHOWING_COMPLETED", label: "Complete a showing" },
  { reason: "OFFER_SUBMITTED", label: "Submit an offer" },
  { reason: "SOCIAL_POST_PUBLISHED", label: "Publish an approved social post" },
  { reason: "CLIENT_REVIEW_RECEIVED", label: "A client leaves you a review" },
  { reason: "CERTIFICATION_EARNED", label: "Earn a certification" },
  { reason: "CE_COMPLETED", label: "Complete accredited CE" },
  { reason: "COMPETENCY_IMPROVED", label: "Improve a measured skill" },
  { reason: "MENTOR_SESSION_HELD", label: "Hold a mentor session (weekly)" },
  { reason: "LIFETIME_TOUCHPOINT_KEPT", label: "Keep a past-client touch" },
  // WAVE 155 (155C): the three owner rulings. Each is offered only while its census row says reactor + verified_outcome.
  { reason: "SIGNED_AGREEMENT_APPOINTMENT", label: "Turn a listing appointment into a signed agreement" },
  { reason: "OPEN_HOUSE_HOSTED", label: "Hold an open house (one per open house)" },
  { reason: "TRAINING_COMPLETED", label: "Pass a course quiz" },
  { reason: "VENDOR_REVIEW_WRITTEN", label: "Review a vendor" },
  { reason: "FOLLOWUP_SENT", label: "Send a follow-up" },
]

/** Minimal shape of the supabase client this needs — any of the app's clients satisfies it. */
export interface RpcCapableClient {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>
}

export interface AwardPointsInput {
  agentId: string
  points: number
  /** Free text stored on the ledger row — the event that earned them. */
  reason: string
  referenceType?: string | null
  referenceId?: string | null
}

export type AwardPointsResult =
  | { ok: true; brokerageId: string; pointsAdded: number; newTotal: number; logId: string }
  | { ok: false; error: string }

/**
 * Award points atomically. Returns the agent's NEW total so the caller can run the
 * badge check against a number that is actually in the database, rather than
 * against its own stale arithmetic.
 */
export async function awardAgentPoints(
  db: RpcCapableClient,
  input: AwardPointsInput,
): Promise<AwardPointsResult> {
  if (!input.agentId) return { ok: false, error: "awardAgentPoints: no agent id was supplied" }
  const points = Math.trunc(Number(input.points))
  if (!Number.isFinite(points) || points === 0) {
    return { ok: false, error: `awardAgentPoints: ${String(input.points)} is not a whole number of points` }
  }

  const { data, error } = await db.rpc("award_agent_points", {
    p_agent_id: input.agentId,
    p_points: points,
    p_reason: input.reason,
    p_reference_type: input.referenceType ?? null,
    p_reference_id: input.referenceId ?? null,
  })

  // supabase-js RESOLVES a refusal, so the error has to be read, never assumed away.
  if (error) return { ok: false, error: `award_agent_points refused the award: ${error.message}` }

  const row = data as
    | { brokerage_id?: string; points_added?: number; new_total?: number; log_id?: string }
    | null
  if (!row?.brokerage_id || row.new_total == null) {
    return { ok: false, error: "award_agent_points returned no row — the award did not land" }
  }

  return {
    ok: true,
    brokerageId: row.brokerage_id,
    pointsAdded: Number(row.points_added ?? points),
    newTotal: Number(row.new_total),
    logId: String(row.log_id ?? ""),
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// LAYER 6 — LIFECYCLE GAMIFICATION (wave 103, lane 103C)
//
// ONE award path (awardAgentPoints above), ONE trigger: the event reactor
// (lib/kernel/event-reactor.ts) calls awardLifecycleMilestones (lifecycle-awards.ts)
// for every canonical kernel event, and LIFECYCLE_AWARD_RULES says which events earn what. Call sites
// never award for an event they also emit — that was the double-award shape the
// client-side awardPointsForAction hooks had (a showing marked complete awarded
// from the component AND emitted SHOWING_COMPLETED; the moment the reactor
// learned to award, both would have landed).
//
// IDEMPOTENT. public.award_agent_points() ADDS — it is not idempotent on anything,
// and the reactor can see the same event twice (a retried emit, a merged
// audit-row + fan-out pair). awardAgentPointsOnce reads the ledger for the
// (agent, reason, reference | window) it is about to write and declines when a row
// already stands. Badges are idempotent at the database (agent_badges_unique on
// agent_id + badge_id, m484 §"does not add a UNIQUE … already exists").
//
// WAVE 154 (154E): the once-check now runs INSIDE the database under an advisory lock
// (public.award_agent_points_once, m968) — concurrent twins serialize. The text below is the
// pre-m968 fallback's blind spot, kept because the fallback still runs until m968 is applied:
// the once-check is read-then-write, not a constraint. Two
// reactor runs for the same event inside the same few milliseconds can both pass
// the read. A partial UNIQUE on (agent_id, reason, reference_id) was considered
// and REJECTED: CONTACT_ASSIGNED legitimately repeats on the same contact when it
// moves A → B → A, and the ledger already holds such pairs.

/** Minimal shape of a client that can both call the RPC and read/write tables. */
export interface LedgerCapableClient extends RpcCapableClient {
  from: (table: string) => any
}

/** The idempotency key of a once-award: a reference, a time window, or both. Neither = once for life. */
export interface OnceKey {
  referenceId?: string | null
  /** Only rows created on/after this instant count as "already awarded". */
  since?: Date | null
}

export type AwardOnceResult = AwardPointsResult | { ok: true; alreadyAwarded: true }

/** PostgREST's "no such function" (the RPC is not on this database yet). Module-internal (wave 154, lane 154A3:
 *  test:orphan-exports — no proof and no other module calls it, so it is not exported; its one caller is awardAgentPointsOnce). */
function isMissingFunction(err: { message: string; code?: string } | null | undefined): boolean {
  if (!err) return false
  return (err as { code?: string }).code === "PGRST202" || /could not find the function|function .* does not exist/i.test(err.message)
}

const UUID_RE =/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** agent_points_log.reference_id is a uuid column (m484's RPC takes `p_reference_id uuid`).
 *  @proofSeam the proof asserts the shapes the ledger admits */
export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v)
}

/**
 * Award ONCE per (agent, reason, once-key). Reads the ledger first; a standing row
 * declines the award without error. A refused read fails CLOSED (award withheld) —
 * assuming "not yet awarded" on a flaky read is how a ledger double-awards.
 * @proofSeam the proof drives it against an in-memory client (idempotency, fail-closed)
 */
export async function awardAgentPointsOnce(
  db: LedgerCapableClient,
  input: AwardPointsInput & { once: OnceKey },
): Promise<AwardOnceResult> {
  if (!input.agentId) return { ok: false, error: "awardAgentPointsOnce: no agent id was supplied" }
  const ref = input.once.referenceId ?? null
  if (ref !== null && !isUuid(ref)) {
    return { ok: false, error: `awardAgentPointsOnce: reference ${String(ref)} is not a uuid — agent_points_log.reference_id is uuid` }
  }

  // WAVE 154 (154E) — THE RACE CLOSED AT THE DATABASE. public.award_agent_points_once() (m968) takes a transaction-scoped
  // advisory lock on (agent, reason, reference), re-reads the ledger under it and only then calls award_agent_points():
  // two concurrent workers / a repeated webhook serialize on the lock and the second sees the first's row. Until m968 is
  // applied the function is absent (PGRST202) and the read-then-write below remains the fallback — said aloud, not silent.
  const points = Math.trunc(Number(input.points))
  if (!Number.isFinite(points) || points === 0) {
    return { ok: false, error: `awardAgentPointsOnce: ${String(input.points)} is not a whole number of points` }
  }
  const { data: onceData, error: onceErr } = await db.rpc("award_agent_points_once", {
    p_agent_id: input.agentId,
    p_points: points,
    p_reason: input.reason,
    p_reference_type: input.referenceType ?? null,
    p_reference_id: ref,
    p_since: input.once.since ? input.once.since.toISOString() : null,
  })
  if (!onceErr) {
    const row = onceData as { already_awarded?: boolean; brokerage_id?: string; points_added?: number; new_total?: number; log_id?: string } | null
    if (row?.already_awarded) return { ok: true, alreadyAwarded: true }
    if (!row?.brokerage_id || row.new_total == null) return { ok: false, error: "award_agent_points_once returned no row — the award did not land" }
    return { ok: true, brokerageId: row.brokerage_id, pointsAdded: Number(row.points_added ?? points), newTotal: Number(row.new_total), logId: String(row.log_id ?? "") }
  }
  if (!isMissingFunction(onceErr)) return { ok: false, error: `award_agent_points_once refused, award withheld (fail closed): ${onceErr.message}` }
  console.warn("[awardAgentPointsOnce] award_agent_points_once is not on this database yet (m968 unapplied) — read-then-write fallback, concurrent twins may both land")

  let q = db.from("agent_points_log").select("id").eq("agent_id", input.agentId).eq("reason", input.reason).limit(1)
  if (ref !== null) q = q.eq("reference_id", ref)
  if (input.once.since) q = q.gte("created_at", input.once.since.toISOString())
  const { data: prior, error: readErr } = (await q.maybeSingle()) as { data: { id: string } | null; error: { message: string } | null }
  if (readErr) return { ok: false, error: `awardAgentPointsOnce: ledger read refused, award withheld (fail closed): ${readErr.message}` }
  if (prior?.id) return { ok: true, alreadyAwarded: true }

  return awardAgentPoints(db, {
    agentId: input.agentId,
    points: input.points,
    reason: input.reason,
    referenceType: input.referenceType ?? null,
    referenceId: ref,
  })
}

// ─── THE RULE TABLE ───────────────────────────────────────────────────────────

/** How often one agent may earn the reason. */
export type MilestoneScope =
  | "per_reference"          // once per entity (this close, this session, this certification)
  | "first_ever"             // once per agent, for life
  | "per_year"               // once per agent per calendar year (work anniversary)
  | "per_reference_per_year" // once per entity per calendar year (a kept anniversary touch per client)
  | "per_reference_per_week" // once per entity per ISO week, Monday 00:00 UTC (a mentor pairing's session)

export interface LifecycleAwardRule {
  event: KernelEvent
  reason: PointReason
  scope: MilestoneScope
  /** Who earns it. `acting` = the agent the event resolves to; `mentor_and_mentee` = both parties on a session;
   *  `referral_agent` = the agent on each WON referral the closed transaction evidences (wave 154). */
  party: "acting" | "mentor_and_mentee" | "referral_agent"
  /** Extra predicate on the resolved context (e.g. the contact was closed with before). */
  when?: "repeat_client" | "seller_side" | "positive_review" | "referral_closed_deal" | "graded_course_pass" | "held_open_house" | "signed_agreement_appointment"
  /** Where the idempotency reference comes from; default = the event's entityId. `evidence.transaction` = the closed
   *  transaction the server found evidencing a referral (never a client-supplied id). WAVE 155 (155C): `evidence.course` = the
   *  module whose persisted graded pass the server re-read; `evidence.open_house` = the CANONICAL held open house for that
   *  listing + date; `evidence.agreement` = the canonical executed agreement (the root of a correction chain). */
  referenceFrom?: "entity" | "metadata.stepId" | "metadata.referral_id" | "metadata.contact_id" | "metadata.relationship_id" | "evidence.transaction" | "evidence.course" | "evidence.open_house" | "evidence.agreement"
  referenceType: string
  /** WAVE 153 (lane 153I): the emitter's entity the rule is keyed on. Another emitter of the SAME event with a different
   *  entity never earns (app/actions/ai-content-generation.tsx emits SOCIAL_POST_PUBLISHED for a generated DRAFT,
   *  entityType 'ai_generated_content' — only the publisher's 'social_post' is a published post). */
  entityType?: string
}

/**
 * THE AGENT LIFECYCLE and the CUSTOMER LIFECYCLE, as kernel events → awards. Pure
 * data: the proof walks it (every event is a real KernelEvent, every reason has a
 * POINT_VALUE, every scope is one the awarder implements).
 * @proofSeam the proof walks the table against the real KernelEvent enum
 */
export const LIFECYCLE_AWARD_RULES: readonly LifecycleAwardRule[] = [
  // ── agent lifecycle ──
  { event: KernelEvent.USER_ONBOARDING_STEP_COMPLETED, reason: "ONBOARDING_STEP_COMPLETED", scope: "per_reference", party: "acting", referenceFrom: "metadata.stepId", referenceType: "onboarding_step" },
  { event: KernelEvent.USER_ONBOARDING_COMPLETED, reason: "ONBOARDING_COMPLETED", scope: "first_ever", party: "acting", referenceType: "user" },
  { event: KernelEvent.ONBOARDING_COMPLETED, reason: "ONBOARDING_COMPLETED", scope: "first_ever", party: "acting", referenceType: "agent_onboarding" },
  { event: KernelEvent.CERTIFICATION_AWARDED, reason: "CERTIFICATION_EARNED", scope: "per_reference", party: "acting", referenceType: "agent_certification" },
  { event: KernelEvent.CONTACT_CREATED, reason: "FIRST_CONTACT", scope: "first_ever", party: "acting", referenceType: "contact" },
  // TOMBSTONE (wave 155, lane 155C — owner R3 "appt with a signed agreement"; CLAUDE.md §1): `{ event: ISA_APPOINTMENT_SCHEDULED,
  // reason: "FIRST_APPOINTMENT", first_ever }` stood here — 50 points on a BOOKING. A booked (or merely held) appointment earns
  // nothing now. SURVIVOR: the two SIGNED_AGREEMENT_APPOINTMENT rows below, which pay only when the server finds an EXECUTED
  // listing / buyer agreement AND a genuine prior appointment by that agent with that client, once per agreement.
  { event: KernelEvent.LISTING_AGREEMENT_SIGNED, reason: "SIGNED_AGREEMENT_APPOINTMENT", scope: "per_reference", party: "acting", when: "signed_agreement_appointment", entityType: "listing_stage_machine", referenceFrom: "evidence.agreement", referenceType: "listing_agreement" },
  { event: KernelEvent.BUYER_BROKER_AGREEMENT_SIGNED, reason: "SIGNED_AGREEMENT_APPOINTMENT", scope: "per_reference", party: "acting", when: "signed_agreement_appointment", entityType: "buyer_broker_agreement", referenceFrom: "evidence.agreement", referenceType: "buyer_broker_agreement" },
  // WAVE 155 (155C — owner R1): a course is completed by a PASSED quiz. The event comes from the server grader
  // (app/actions/academy-learning.ts submitModuleQuiz, entity learning_module); the award re-reads the persisted attempt. The
  // self-attested video-progress emitter of the same event (entity 'agent', percentWatched) never earns.
  { event: KernelEvent.TRAINING_COURSE_COMPLETED, reason: "TRAINING_COMPLETED", scope: "per_reference", party: "acting", when: "graded_course_pass", entityType: "learning_module", referenceFrom: "evidence.course", referenceType: "learning_module" },
  // WAVE 155 (155C — owner R2 "leave open house count"): one award per open house HELD — the canonical event for that listing +
  // date (lib/gamification/lifecycle-awards.ts recordOpenHouseHeld is the one emitter). A sign-in, an RSVP, a draft, a
  // cancellation or a duplicate calendar row never adds one. The stage machine's own emit (entity listing_stage_machine) never earns.
  { event: KernelEvent.LISTING_OPEN_HOUSE_COMPLETED, reason: "OPEN_HOUSE_HOSTED", scope: "per_reference", party: "acting", when: "held_open_house", entityType: "open_house_event", referenceFrom: "evidence.open_house", referenceType: "open_house_event" },
  { event: KernelEvent.SHOWING_COMPLETED, reason: "SHOWING_COMPLETED", scope: "per_reference", party: "acting", referenceType: "showing" },
  { event: KernelEvent.TRANSACTION_CLOSED, reason: "LISTING_CLOSED", scope: "per_reference", party: "acting", referenceType: "transaction" },
  { event: KernelEvent.TRANSACTION_CLOSED, reason: "FIRST_CLOSE", scope: "first_ever", party: "acting", referenceType: "transaction" },
  { event: KernelEvent.CE_COMPLETED, reason: "CE_COMPLETED", scope: "per_reference", party: "acting", referenceType: "agent_ce_completion" },
  // WAVE 154 (154E): keyed on the PAIRING per ISO week, not per session row. logMentorSession inserted a new row per call,
  // so "once per session" was once per click — 75 to each party, unbounded. The pairing is the system-matched
  // agent_mentor_relationships row the emitter now requires (metadata.relationship_id, server-derived).
  { event: KernelEvent.MENTOR_SESSION_HELD, reason: "MENTOR_SESSION_HELD", scope: "per_reference_per_week", party: "mentor_and_mentee", referenceFrom: "metadata.relationship_id", referenceType: "mentor_relationship" },
  { event: KernelEvent.AGENT_WORK_ANNIVERSARY, reason: "WORK_ANNIVERSARY", scope: "per_year", party: "acting", referenceType: "agent" },
  // Wave 106 (106D): the development loop's competency update — once per competency node per year
  // (the entity is the deterministic competency uuid; metadata.agent_id names the earner), so a
  // score that oscillates across the bar cannot farm the award.
  { event: KernelEvent.COMPETENCY_IMPROVED, reason: "COMPETENCY_IMPROVED", scope: "per_reference_per_year", party: "acting", referenceType: "competency" },
  // ── customer lifecycle — "knows the client for life" earns the agent recognition ──
  // Wave 104 (lane 104E): the kept touch rides the TOUCH itself — LIFETIME_CUSTOMER_TOUCHPOINT_SENT, emitted
  // ONCE by lib/sphere/lifetime-touchpoint-ledger.ts (metadata.agent_id = the agent who kept it) — no longer
  // ANNIVERSARY_TRIGGERED, a calendar date the system fired whether or not anyone touched the client.
  { event: KernelEvent.LIFETIME_CUSTOMER_TOUCHPOINT_SENT, reason: "LIFETIME_TOUCHPOINT_KEPT", scope: "per_reference_per_year", party: "acting", referenceType: "contact" },
  // Wave 104 (lane 104E): the seller's lifetime transition now EMITS LIFETIME_CUSTOMER (metadata.side 'seller')
  // from lib/application/listing-lifecycle.ts handleSellerToLifetimeTransition, and the award moves here from
  // the call site. `when: "seller_side"` keeps the buyer-side LIFETIME_CUSTOMER (lifecycle-logger) out of it.
  { event: KernelEvent.LIFETIME_CUSTOMER, reason: "SELLER_LIFETIME_TRANSITION", scope: "per_reference", party: "acting", when: "seller_side", referenceType: "contact" },
  // TOMBSTONE (wave 154, lane 154E — CLAUDE.md §1): `{ event: REFERRAL_RECEIVED, reason: "REFERRAL_CREATED", per referral }`
  // stood here. REFERRAL_RECEIVED is emitted by createReferral (app/actions/referrals/referral-actions.ts), a public
  // "use server" door where the seat TYPES its own referral record — each new record paid 75, unbounded: the fabricated
  // achievement the retired addPoints was closed for. SURVIVOR: the two REFERRAL_CONVERTED rows below, which pay only
  // when a closed/funded transaction evidences the referral, once per transaction.
  { event: KernelEvent.REFERRAL_CONVERTED, reason: "REFERRAL_CONVERTED", scope: "per_reference", party: "acting", when: "referral_closed_deal", referenceFrom: "evidence.transaction", referenceType: "transaction" },
  // The deal closing AFTER the referral was marked won — the same award, the same once-key (the transaction id).
  { event: KernelEvent.TRANSACTION_CLOSED, reason: "REFERRAL_CONVERTED", scope: "per_reference", party: "referral_agent", referenceType: "transaction" },
  // WAVE 154 (154E): a review the CLIENT wrote (both emitters require isContactSelf). Keyed on the client per year, so a
  // client resubmitting a testimonial cannot farm it; a low rating earns nothing.
  { event: KernelEvent.REVIEW_RECEIVED, reason: "CLIENT_REVIEW_RECEIVED", scope: "per_reference_per_year", party: "acting", when: "positive_review", entityType: "agent_review", referenceFrom: "metadata.contact_id", referenceType: "contact" },
  { event: KernelEvent.TRANSACTION_CLOSED, reason: "REPEAT_CLIENT_CLOSED", scope: "per_reference", party: "acting", when: "repeat_client", referenceType: "transaction" },
  // ── WAVE 153 (lane 153I — owner ruling 17: "check that the gamification system works properly") ──
  // The last two client-fired awards (app/lib/gamification/award-on-action.ts, a PUBLIC "use server" door any signed-in
  // seat could call in a loop) move onto the moments that PROVE the outcome:
  //   · an offer: the buyer's lifecycle crossing into BUYER_OFFER_SUBMITTED (app/actions/buyer-offers.ts → lifecycle-logger
  //     → OFFER_SUBMITTED on entity buyer_lifecycle = the buyer contact). transitionLifecycle forwards no metadata, so the
  //     reference is the buyer contact: once per buyer, however often the stage is re-entered — never per click.
  //   · a social post: the publisher's SOCIAL_POST_PUBLISHED (app/api/cron/publish-social-posts, entity social_post), after
  //     approval and a real external post id — no longer the moment a post was merely SCHEDULED. Once per post.
  { event: KernelEvent.OFFER_SUBMITTED, reason: "OFFER_SUBMITTED", scope: "per_reference", party: "acting", entityType: "buyer_lifecycle", referenceType: "contact" },
  { event: KernelEvent.SOCIAL_POST_PUBLISHED, reason: "SOCIAL_POST_PUBLISHED", scope: "per_reference", party: "acting", entityType: "social_post", referenceType: "social_post" },
]

/**
 * The earning actions a surface may advertise, and the ONE place their point value comes from: only reasons a LIVE award
 * rule grants (LIFECYCLE_AWARD_RULES). Training, vendor reviews, open houses and follow-ups have no verified-outcome awarder
 * (wave 153, lane 153I census — a completed module earns nothing by design, wave 106; a vendor review has no emitter; an
 * open house is self-attested), so /dashboard/motivation no longer promises points for them.
 */
export const POINT_EARNING_ACTIONS: ReadonlyArray<{ reason: PointReason; label: string }> =
  // WAVE 154 (154E): a live rule is necessary but not sufficient — the census (lib/gamification/award-census.ts) must also
  // call the triggering moment a VERIFIED outcome. A booking (FIRST_APPOINTMENT) or a seat's own assertion is never offered.
  EARNING_ACTION_LABELS.filter((a) =>
    LIFECYCLE_AWARD_RULES.some((r) => r.reason === a.reason) &&
    AWARD_CENSUS.some((c) => c.reason === a.reason && c.path === "reactor" && c.trust === "verified_outcome"))

/**
 * WAVE 155 (155C — directive C4: "a listed reward with no trusted event is shown as unavailable"). Can a catalog badge be
 * earned today? A points-threshold badge (trigger_event null / 'points_threshold') always can; a milestone badge only when a
 * live award rule — or an audited call site in the census — grants the reason it names. m705's 'First Appointment' badge
 * (FIRST_APPOINTMENT, retired by owner R3) reads false, so the Motivation page shows it as unavailable instead of earnable.
 * @proofSeam the proof asserts every m705 seed is either earnable or rendered unavailable
 */
export function badgeTriggerEarnable(triggerEvent: string | null | undefined): boolean {
  const t = triggerEvent ?? "points_threshold"
  if (t === "points_threshold") return true
  return LIFECYCLE_AWARD_RULES.some((r) => r.reason === t) || AWARD_CENSUS.some((c) => c.reason === t && c.path === "call_site")
}

export interface MilestonePlan {
  reason: PointReason
  points: number
  referenceType: string
  once: OnceKey
  party: LifecycleAwardRule["party"]
}

export interface MilestoneContext {
  entityId: string
  metadata?: Record<string, unknown> | null
  now: Date
  /** TRANSACTION_CLOSED only: the closing contact already closed with this agent before. */
  repeatClient?: boolean
  /** The event's entity type — a rule keyed on one (LifecycleAwardRule.entityType) skips every other emitter. */
  entityType?: string | null
  /** REFERRAL_CONVERTED only (wave 154): the closed/funded transaction the SERVER found evidencing the referral. Absent =
   *  no evidence = no award. Never taken from the event payload. */
  referralEvidenceTransactionId?: string | null
  /** WAVE 155 (155C): evidence the SERVER found — never the event payload. Absent = no evidence = no award. */
  courseEvidenceModuleId?: string | null
  openHouseEvidenceId?: string | null
  agreementEvidenceId?: string | null
}

function referenceFor(rule: LifecycleAwardRule, ctx: MilestoneContext): string | null {
  const meta = ctx.metadata ?? {}
  const raw =
    rule.referenceFrom === "metadata.stepId" ? meta.stepId :
    rule.referenceFrom === "metadata.referral_id" ? meta.referral_id :
    rule.referenceFrom === "metadata.contact_id" ? meta.contact_id :
    rule.referenceFrom === "metadata.relationship_id" ? meta.relationship_id :
    rule.referenceFrom === "evidence.transaction" ? ctx.referralEvidenceTransactionId :
    rule.referenceFrom === "evidence.course" ? ctx.courseEvidenceModuleId :
    rule.referenceFrom === "evidence.open_house" ? ctx.openHouseEvidenceId :
    rule.referenceFrom === "evidence.agreement" ? ctx.agreementEvidenceId :
    ctx.entityId
  return isUuid(raw) ? raw : null
}

/** Monday 00:00 UTC of the ISO week holding `now`. Module-internal (wave 154, lane 154A3 — test:orphan-exports): its one caller is
 *  planLifecycleAwards, and scripts/gamification-guard.ts asserts the boundary through that planner's weekly once-key. */
function isoWeekStartUtc(now: Date): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d
}

/** A review earns only when it is positive: a testimonial (no rating) or 4–5 stars. */
function isPositiveReview(meta: Record<string, unknown> | null | undefined): boolean {
  const r = (meta ?? {}).rating
  if (r === null || r === undefined) return true
  const n = Number(r)
  return Number.isFinite(n) && n >= 4
}

/** @proofSeam PURE — the proof asserts the rule table resolves to the right once-keys without a database. */
export function planLifecycleAwards(event: string, ctx: MilestoneContext): MilestonePlan[] {
  const yearStart = new Date(Date.UTC(ctx.now.getUTCFullYear(), 0, 1))
  const weekStart = isoWeekStartUtc(ctx.now)
  const plans: MilestonePlan[] = []
  for (const rule of LIFECYCLE_AWARD_RULES) {
    if (rule.event !== event) continue
    if (rule.entityType && ctx.entityType !== rule.entityType) continue
    if (rule.when === "repeat_client" && !ctx.repeatClient) continue
    if (rule.when === "seller_side" && (ctx.metadata as { side?: unknown } | null | undefined)?.side !== "seller") continue
    if (rule.when === "positive_review" && !isPositiveReview(ctx.metadata)) continue
    if (rule.when === "referral_closed_deal" && !isUuid(ctx.referralEvidenceTransactionId)) continue
    if (rule.when === "graded_course_pass" && !isUuid(ctx.courseEvidenceModuleId)) continue
    if (rule.when === "held_open_house" && !isUuid(ctx.openHouseEvidenceId)) continue
    if (rule.when === "signed_agreement_appointment" && !isUuid(ctx.agreementEvidenceId)) continue
    const ref = referenceFor(rule, ctx)
    let once: OnceKey
    switch (rule.scope) {
      case "first_ever":             once = {}; break
      case "per_year":               once = { since: yearStart }; break
      case "per_reference":          if (!ref) continue; once = { referenceId: ref }; break
      case "per_reference_per_year": if (!ref) continue; once = { referenceId: ref, since: yearStart }; break
      case "per_reference_per_week": if (!ref) continue; once = { referenceId: ref, since: weekStart }; break
    }
    plans.push({ reason: rule.reason, points: POINT_VALUES[rule.reason], referenceType: rule.referenceType, once, party: rule.party })
  }
  return plans
}

// ─── THE DATABASE-TOUCHING HALF lives in lib/gamification/lifecycle-awards.ts ──
// (agent resolution, the reactor hook, the badge writer). It is kept OUT of this file
// on purpose: app/dashboard/motivation/motivation-client.tsx (a Client Component)
// imports POINT_VALUES from here, and the badge writer lazy-imports @/lib/kernel/emit,
// a `server-only` graph — one such edge into a client bundle breaks the build
// (wave 102.1 lesson 4). This file stays importable from either side.
