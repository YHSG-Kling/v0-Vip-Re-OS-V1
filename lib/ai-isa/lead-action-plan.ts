// lib/ai-isa/lead-action-plan.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE LEAD ACTION PLAN — pre-conversion, ISA-owned, keyed on a **LEAD**.
//
// OWNER RULING (2026-08-25), verbatim:
//
//   "make sure that there are automatic action plans for just leads which i
//    belive we built for emails and direct mail and video emails which brokerage
//    settings are use so the ai isa will automatically send. also ... we only
//    sent content to leads and contacts that are personalized and situation,
//    them first messaging."
//
// ── THIS IS NOT THE AGENT ACTION PLAN ───────────────────────────────────────
// lib/agent-orchestration/action-plan-generator.ts is keyed on a CONTACT and
// fires at conversion, because an agent cannot read a lead at all: live RLS on
// `public.leads` gates on `is_lead_visible_role()`, which admits broker /
// broker_admin / broker_owner / admin / team_lead / the ISA service role /
// platform — and NOT `agent`. This file is the other side of that wall: the ISA
// acting on an UNCONVERTED lead with no agent involved. Neither one calls the
// other and neither one duplicates the other.
//
// ── WHAT WAS ALREADY BUILT, MEASURED BEFORE ANY CODE WAS WRITTEN ────────────
// Every CHANNEL HALF the ruling names already exists. What did not exist was the
// PLAN that sequences them and the GATE that lets a brokerage authorise a send:
//
//   EMAIL          — sender: app/actions/ai-isa/initiate-engagement.ts (email
//                    branch). Scheduled by /api/cron/speed-to-lead, which selects
//                    `first_touched_at IS NULL` inside a 24h window. So it fires
//                    EXACTLY ONCE per lead and then never looks at that lead
//                    again. Touch 2..N had no scheduler at all.
//   VIDEO EMAIL    — producer: the lead_creative_handoff play (ISA → Asset
//                    Manager → commissionVideo, compliance-first) whose completion
//                    reaches lib/kernel/manager-signals.ts
//                    `campaign_orchestrator:lead_outreach_ready`, which writes an
//                    `agent_client_messages` row at status='proposed'. NOTHING
//                    could ever release it: there is no auto-send path for a lead
//                    proposal, so the first-touch email's own promise —
//                    "[Note: Personalized video intro is being prepared and will
//                    be sent shortly]" — was kept only if a human happened to
//                    approve. /api/cron/intro-video-email-backfill is the
//                    CONTACT-side backfill (trigger='contact_agent_assigned',
//                    joins `contacts`); it never sees a lead.
//   DIRECT MAIL    — two halves. The welcome-kit LETTER auto-sends inline from the
//                    email branch (triggerDirectMailCampaign). The persona
//                    POSTCARD is staged GATED by proposeLeadIntroPostcard and,
//                    like the video email, had no release path.
//
//   THE SETTINGS GATE — `ai_isa_settings.require_broker_approval` (BOOLEAN NOT
//                    NULL DEFAULT TRUE since migration 061) was named in
//                    resolve-isa-settings.ts's SELECT list and then DROPPED by
//                    `rowToSettings`, which folded only `settings` + `is_active`.
//                    Zero readers acted on it; zero writers set it. The one
//                    switch a broker would look for before letting an AI mail
//                    their leads reached no decision anywhere in the tree. Both
//                    halves are built now (§1 case 2) — on the EXISTING resolver,
//                    not a second one (§6).
//
// ── WHAT THIS FILE IS ───────────────────────────────────────────────────────
// A PLAN and a GOVERNOR, no new sender and no second sequencer:
//
//   · `leadAutoSendVerdict`  — PURE. The settings gate: auto-send, or stage for a
//                              human. Mutation-tested by
//                              scripts/lead-action-plan-simulator.ts.
//   · `planNextLeadTouch`    — PURE. Which of the three named channels is due
//                              next, and when — from the settings the broker
//                              actually set (`max_touches_lead`,
//                              `touch_interval_days`, `lead_allowed_channels`,
//                              `blocked_lifecycle_states`).
//   · `releaseDueLeadTouches`— the governor. Walks the LEAD-recipient proposals
//                              the existing producers wrote and releases only the
//                              ones the brokerage authorised, through the EXISTING
//                              sender (approveClientMessage), behind the EXISTING
//                              consent gates.
//   · `advanceLeadActionPlans` — the scheduler for touches 2..N. Re-arms the
//                              EXISTING producers via the EXISTING manager signal.
//
// ── FAIL CLOSED, EVERYWHERE (CLAUDE.md §4) ──────────────────────────────────
// An unreadable settings tier does NOT auto-send. A refused lead read does NOT
// auto-send. A refused suppression check does NOT auto-send. Nothing here ever
// renders "we could not check" as "checked and fine" — the touch stays
// `proposed`, which is a human's queue, not a silent drop.
//
// ── CONSENT IS NOT NEGOTIABLE ON THIS PATH ──────────────────────────────────
// These are leads who have consented to NOTHING — which is exactly why they are
// not assigned to agents (CLAUDE.md §5). This file invents no consent rule. It
// composes the ones that already exist: `pickLeadOutreachChannel`
// (lib/ai-isa/lead-channel-policy.ts) for channel eligibility, `checkSuppression`
// (lib/kernel/compliance/check-suppression.ts) for suppression,
// `conversionVerdictForRow` for conversion finality, `checkMaxTouches` for the
// touch cap, and `evaluateOutbound` for the content gate.
//
// NOT server-only: the PURE half is driven directly by the simulator. The async
// half takes an injected client and imports the service client lazily.

import { LEAD_NOT_REJECTED_FILTER } from "@/app/types/lead-management"
import type { AIISASettings, DeadEndOutcome, DeadEndEvidence } from "./settings-types"
import { DEFAULT_AISA_SETTINGS, ALWAYS_TERMINAL_DEAD_ENDS, canonicalDeadEnd, deadEndsFromLeadSources } from "./settings-types"
import { pickLeadOutreachChannel } from "./lead-channel-policy"
import { DEFAULT_FOLLOWUP_POLICY, loadFollowupPolicy, type FollowupPolicy } from "./followup-policy"
import { permittedLeadChannels, decideNextChannel } from "./next-best-touch"
import type { GenerationalCohort } from "@/lib/kernel/education"
import type { DecayedIntent } from "@/lib/lead-intelligence/behavioral-summary"
import type { recordNonAction as recordNonActionType } from "@/lib/kernel/action-ledger"
// Wave 106 (106B) — type-only (erased): the experience executors are manager keys + catalog capabilities.
import type { ManagerKey } from "@/lib/kernel/manager-registry"
import { isLifetimeRelationshipType, isSphereManaged } from "@/lib/contact-types"
import type { AppCapability } from "@/lib/agentic-os/app-capability-registry"

// ─────────────────────────────────────────────────────────────────────────────
// THE PLAN'S VOCABULARY
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The three channels the ruling names. `video_email` is an EMAIL that carries the
 * lead's persona intro reel — it is NOT a separate transport, and it deliberately
 * is not a new `agent_client_messages.channel` member: the live CHECK admits
 * {portal, portal_push, email, sms, voice_drop, direct_mail} and a reel email is
 * an email. The distinction lives in the PLAN, which is where it means something.
 */
export type LeadPlanChannel = "email" | "video_email" | "direct_mail"

/** What a lead-plan step maps to on the wire. */
export type LeadWireChannel = "email" | "direct_mail"

/** PURE. The transport a plan channel actually rides. */
export function wireChannelFor(channel: LeadPlanChannel): LeadWireChannel {
  return channel === "direct_mail" ? "direct_mail" : "email"
}

export interface LeadPlanStep {
  channel: LeadPlanChannel
  /** 1-based position in the plan. */
  order: number
  /** WHO already builds this touch. Named so nobody writes a second producer. */
  producer: string
  /** The one-word WHY carried onto `agent_client_messages.outreach_reason`. */
  outreachReason: "welcome" | "check_in"
}

/**
 * THE PLAN. Ordered, them-first, and deliberately short: three touches across
 * three channels beats five emails. Every step names the producer that already
 * exists, because the missing piece was never a producer (§1).
 *
 * The ORDER is the them-first order, not a convenience order: the introduction
 * comes first, the personal video second (it earns its place only after an
 * unanswered introduction), and physical mail last (it is the slowest and the
 * most expensive, and it is the only one that still works when the inbox does
 * not).
 */
export const LEAD_PLAN_STEPS: readonly LeadPlanStep[] = [
  {
    channel: "email",
    order: 1,
    producer: "app/actions/ai-isa/initiate-engagement.ts (email branch), scheduled by /api/cron/speed-to-lead",
    outreachReason: "welcome",
  },
  {
    channel: "video_email",
    order: 2,
    producer: "lib/kernel/manager-signals.ts campaign_orchestrator:lead_outreach_ready (reel from asset_manager:lead_creative_handoff)",
    outreachReason: "check_in",
  },
  {
    channel: "direct_mail",
    order: 3,
    producer: "lib/kernel/manager-signals.ts proposeLeadIntroPostcard (asset_manager:lead_creative_handoff, direct-mail half)",
    outreachReason: "check_in",
  },
] as const

// ─────────────────────────────────────────────────────────────────────────────
// THE SETTINGS GATE — PURE
// ─────────────────────────────────────────────────────────────────────────────

export type LeadAutoSendMode = "auto_send" | "stage_for_approval"

export type LeadAutoSendCode =
  | "authorised"
  | "settings_unreadable"
  | "isa_disabled"
  | "broker_approval_required"
  | "channel_not_allowed"

export interface LeadAutoSendVerdict {
  mode: LeadAutoSendMode
  code: LeadAutoSendCode
  reason: string
}

/**
 * The status shape `resolveIsaSettingsResult` answers with, narrowed to what this
 * gate needs. Passing the STATUS (not just the settings) is the whole point:
 * "resolved with these settings" and "we could not read the tier" are different
 * answers, and collapsing them is how a refused query becomes a send.
 */
export type LeadSettingsResolution =
  | { status: "resolved" | "default"; settings: AIISASettings }
  | { status: "unreadable"; detail: string }

/**
 * leadAutoSendVerdict — PURE, and the single decision this whole lane turns on.
 *
 * Extracted so it can be exercised and MUTATION-TESTED without a database: the
 * simulator flips `require_broker_approval` to auto-send anyway and proves the
 * guard goes red. Four ways to be refused, one way to be authorised, and the
 * refusals are ORDERED so the reason a broker sees is the most specific true one.
 *
 * ORDER MATTERS AND IS DELIBERATE:
 *   1. unreadable        — we could not read the policy. Never a send (§4).
 *   2. isa disabled      — the master switch is off; nothing else can override it.
 *   3. approval required — the brokerage wants a human. THE DEFAULT.
 *   4. channel excluded  — the brokerage allows sending, but not on this rail.
 *
 * A refusal is never a DROP. `stage_for_approval` means the drafted touch stays
 * at `agent_client_messages.status='proposed'`, which is a human's approval queue
 * — the broker still gets the work, they just release it themselves.
 */
export function leadAutoSendVerdict(input: {
  resolution: LeadSettingsResolution
  /** The transport this touch rides — the class `lead_allowed_channels` speaks. */
  channel: LeadWireChannel
}): LeadAutoSendVerdict {
  const { resolution, channel } = input

  if (resolution.status === "unreadable") {
    return {
      mode: "stage_for_approval",
      code: "settings_unreadable",
      reason:
        `AI ISA settings could not be read (${resolution.detail}) — staging this lead touch for a human. ` +
        `"Nobody checked" must never render as "checked and fine".`,
    }
  }

  const settings = resolution.settings

  if (settings.enabled === false) {
    return {
      mode: "stage_for_approval",
      code: "isa_disabled",
      reason: "The AI ISA master switch is OFF for this owner — the touch is drafted and staged, never sent.",
    }
  }

  if (settings.require_broker_approval !== false) {
    return {
      mode: "stage_for_approval",
      code: "broker_approval_required",
      reason:
        "This brokerage requires broker approval before the AI ISA sends (ai_isa_settings.require_broker_approval) — " +
        "the touch is staged for a human to release.",
    }
  }

  const allowed = settings.lead_allowed_channels ?? DEFAULT_AISA_SETTINGS.lead_allowed_channels
  if (!allowed.includes(channel)) {
    return {
      mode: "stage_for_approval",
      code: "channel_not_allowed",
      reason: `'${channel}' is not in this owner's lead_allowed_channels (${allowed.join(", ") || "none"}) — staged, not sent.`,
    }
  }

  return {
    mode: "auto_send",
    code: "authorised",
    reason: `Auto-send authorised: the AI ISA is on, broker approval is not required, and '${channel}' is an allowed lead channel.`,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// THE PERSONALIZATION FLOOR — PURE
// ─────────────────────────────────────────────────────────────────────────────

/**
 * "we only sent content to leads and contacts that are personalized and
 * situation, them first messaging" is a RULING, not a preference — so generic
 * blast copy on this path is a DEFECT, and the only place it can be caught before
 * it reaches a stranger's inbox is immediately before the send.
 *
 * This is a FLOOR, not a scorer. It asks two things a genuine one-to-one message
 * always satisfies and a blast never does:
 *
 *   1. IT ADDRESSES THEM. The lead's own first name appears in the body.
 *   2. IT KNOWS THEIR SITUATION. At least one fact this lead actually gave us —
 *      what they are looking for, their timeline, their motivation, their city,
 *      or the video that was made for them personally — appears in the body.
 *
 * Deliberately NOT a fair-housing or tone check: `evaluateOutbound` (Gate 4) and
 * the brand prohibited-word screen own those, and a second copy of a compliance
 * rule is the §6 defect. This checks only the thing no other gate checks.
 *
 * Failing it does NOT drop the touch — it DOWNGRADES it to
 * `stage_for_approval`, where a human sees copy that reads like a blast and can
 * fix it. Silently sending it is the outcome the ruling forbids.
 */
export function isPersonalizedForLead(input: {
  body: string
  firstName?: string | null
  situationFacts: Array<string | null | undefined>
}): { ok: boolean; reason: string } {
  const body = (input.body ?? "").toLowerCase()
  if (!body.trim()) return { ok: false, reason: "empty body" }

  const first = (input.firstName ?? "").trim().toLowerCase()
  const addressesThem = first.length > 1 && body.includes(first)
  if (!addressesThem) {
    return {
      ok: false,
      reason: first.length > 1
        ? `body never uses the lead's own name ("${input.firstName}") — reads as a blast`
        : "no first name on the lead to address them by",
    }
  }

  const facts = (input.situationFacts ?? [])
    .map((f) => (typeof f === "string" ? f.trim().toLowerCase() : ""))
    .filter((f) => f.length > 2)
  const matched = facts.filter((f) => body.includes(f))
  if (matched.length === 0) {
    return {
      ok: false,
      reason:
        facts.length === 0
          ? "no situation facts on file for this lead — nothing to be situational about"
          : `body carries none of this lead's own facts (${facts.slice(0, 4).join(", ")}) — not situational`,
    }
  }

  return { ok: true, reason: `addresses ${input.firstName} and carries their own situation (${matched[0]})` }
}

// ─────────────────────────────────────────────────────────────────────────────
// THE PLAN — PURE
// ─────────────────────────────────────────────────────────────────────────────

export type LeadTouchPlanCode =
  | "due"
  | "blocked_lifecycle"
  | "max_touches_reached"
  | "interval_not_elapsed"
  | "no_permitted_channel"
  | "plan_complete"
  // Lane 97B — the next-best-action checks (NBA_CHECKS below).
  | "convert_on_callback"
  | "duplicate"
  | "outreach_paused"
  | "appointment_scheduled"
  | "agent_handling"
  | "recently_contacted"
  | "quiet_hours"
  // Wave 98 (98C) — NEGATIVE INTELLIGENCE: a recorded dead end (settings-types.ts DEAD_END_OUTCOMES).
  | "dead_end"
  | "postponed"

// ─────────────────────────────────────────────────────────────────────────────
// NEXT-BEST-ACTION (lane 97B, blueprint row 13): WAIT and DO_NOTHING are real
// actions, and every decision carries the REASONS NOT TO ACT it weighed. Policy
// lives here, in code — never in a prompt. The LLM may write the touch; it never
// decides whether one goes.
// ─────────────────────────────────────────────────────────────────────────────

/** send_touch = run the plan step · convert = hand to the human/contact rail
 *  (owner ruling: a callback is positive intent → convert) · wait = not now, a
 *  time is known · do_nothing = no touch from this plan, with the reason. */
export type NextBestAction = "send_touch" | "convert" | "wait" | "do_nothing"

export type ReasonNotToActCode =
  | "duplicate"
  | "outreach_paused"
  | "appointment_scheduled"
  | "agent_handling"
  | "recently_contacted"
  | "quiet_hours"
  | "channel_restricted_no_consent"
  | "low_confidence"
  | "intent_declining"
  | "dead_end"
  | "postponed"

export interface ReasonNotToAct {
  code: ReasonNotToActCode
  /** true = this check alone stops the touch; false = recorded, weighed, not decisive. */
  blocking: boolean
  detail: string
  /** Wave 98 (98C): the canonical dead end behind a `dead_end` / `postponed` reason. */
  outcome?: DeadEndOutcome
  /** `postponed` only — when the person asked to be left until. */
  until?: Date | null
}

// TOMBSTONE (wave 143, lane 143E; owner: "the follow-up timetable must not depend on code"): NBA_FATIGUE_HOURS (48), NBA_QUIET_HOURS
// ({8, 21}) and NBA_AGENT_ACTIVE_DAYS (7) were literals here. They are the PLATFORM DEFAULTS of the tenant's versioned follow-up policy now —
// lib/ai-isa/followup-policy.ts DEFAULT_FOLLOWUP_POLICY.guardrails (minHoursBetweenTouches 48, quietHours 8-21, agentActiveDays 7), the ONE
// place a follow-up number lives (brokerage_settings.settings.followup_policy). Same values, so an unconfigured tenant behaves exactly as
// before; a tenant that sets the policy has its guardrails carried on the context (NextBestActionContext.guardrails, loaded by
// loadContactNbaContext) and reasonsNotToAct reads THOSE. The send window can only be narrowed inside 8am-9pm (47 CFR 64.1200(c)(1) — the
// window lib/communication/call-compliance.ts checkQuietHours holds). The three exports had no importer once the planner read the context.

export interface NextBestActionContext {
  /** The decayed intent (lib/lead-intelligence/behavioral-summary.ts scoreDecayedIntent). */
  intent?: DecayedIntent | null
  /** Positive intent: the person asked to be called back. LEAD subject → convert on it. CONTACT
   *  subject (wave 101C) → a callback is PENDING (an open ai_callback task / scheduled call
   *  activity): the agent's call is the next touch, so the ISA waits for it (see decideNextAction). */
  callbackRequested?: boolean
  /** Wave 101C: when the pending callback is due (contact subject) — the wait's dueAt. */
  callbackDueAt?: Date | null
  /** The survivor this row duplicates (leads.duplicate_of_lead_id / duplicate_of_contact_id). */
  duplicateOf?: string | null
  /** ai_outreach_paused — a human paused the ISA on this person. */
  outreachPaused?: boolean
  /** An appointment already on the calendar — no touch until it has happened. */
  appointmentAt?: Date | null
  /** The last touch by a human agent — inside guardrails.agentActiveDays they own it. */
  lastAgentTouchAt?: Date | null
  /** The last touch from ANY sender (fatigue scope). */
  lastAnyTouchAt?: Date | null
  /** On the DNC registry, or no TCPA consent — channel narrows to email + direct mail. */
  dncOrNoConsent?: boolean
  /** The recipient's local hour, when resolvable; null = not evaluated. */
  recipientLocalHour?: number | null
  /** Wave 98 (98C) — NEGATIVE INTELLIGENCE: the dead ends already recorded for this person
   *  (deadEndsFromLeadSources), so the plan never rediscovers one by touching again. */
  deadEnds?: readonly DeadEndEvidence[]
  /** The tenant's ai_isa_settings.suppress_on_outcomes (any spelling; canonicalised on read). */
  suppressOnOutcomes?: readonly string[]
  /** Wave 100 (100B): the person's CURRENT memory facts (lib/kernel/conversation-memory.ts
   *  currentMemoryFacts — expired facts never reach here). Evidence the decision read, never a blocker. */
  memoryFacts?: ReadonlyArray<{ key: string; value: string; confidence: number; observedAt: string }>
  /** Wave 102 (102B): the contact's HOUSEHOLD from the relationship graph (lib/kernel/relationship-graph.ts
   *  household — spouse / household member / co-buyer / co-owner contact ids). Evidence the decision
   *  read, never a blocker; a represented_by edge to an OUTSIDE agent lands in deadEnds instead. */
  householdContactIds?: readonly string[]
  /** Wave 143 (143E): the tenant's follow-up guardrails (lib/ai-isa/followup-policy.ts). Absent → the platform defaults. */
  guardrails?: FollowupPolicy["guardrails"]
}

export interface NbaEvidence { kind: string; detail: string }

export interface LeadTouchPlan {
  code: LeadTouchPlanCode
  /** The step to run when `code === "due"`. */
  step: LeadPlanStep | null
  /** The channel the step will actually ride, after consent narrowing. */
  channel: LeadPlanChannel | null
  reason: string
  /** When the next touch becomes due, when it is not due yet. */
  dueAt: Date | null
  /** Lane 97B: the next-best-action verdict. */
  action: NextBestAction
  /** Machine-readable reason (=== code). */
  reasonCode: LeadTouchPlanCode
  /** What the decision read (intent, its trend, the signals behind it). */
  evidence: NbaEvidence[]
  /** EVERY check that argued against acting — the decisive one and the weighed ones. */
  reasonsNotToAct: ReasonNotToAct[]
  /** Ordering key across people: the intent momentum rank (rising moderate intent
   *  outranks high-but-declining intent); 0 when no intent was supplied. */
  priority: number
}

type CorePlan = Pick<LeadTouchPlan, "code" | "step" | "channel" | "reason" | "dueAt">

const ACTION_FOR_CODE: Readonly<Record<LeadTouchPlanCode, NextBestAction>> = Object.freeze({
  due: "send_touch",
  convert_on_callback: "convert",
  interval_not_elapsed: "wait",
  appointment_scheduled: "wait",
  recently_contacted: "wait",
  quiet_hours: "wait",
  blocked_lifecycle: "do_nothing",
  max_touches_reached: "do_nothing",
  no_permitted_channel: "do_nothing",
  plan_complete: "do_nothing",
  duplicate: "do_nothing",
  outreach_paused: "do_nothing",
  agent_handling: "do_nothing",
  dead_end: "do_nothing",
  postponed: "wait",
})

/** PURE. Every reason-not-to-act check, in precedence order. */
/** @proofSeam exported so scripts/lead-action-plan-simulator.ts asserts every reason-not-to-act check on the pure function directly. */
export function reasonsNotToAct(ctx: NextBestActionContext | undefined, now: Date): ReasonNotToAct[] {
  const out: ReasonNotToAct[] = []
  if (!ctx) return out
  const H = 3_600_000
  const g = ctx.guardrails ?? DEFAULT_FOLLOWUP_POLICY.guardrails
  if (ctx.duplicateOf) out.push({ code: "duplicate", blocking: true, detail: `duplicate of ${ctx.duplicateOf} — act on the survivor` })
  if (ctx.outreachPaused) out.push({ code: "outreach_paused", blocking: true, detail: "a human paused the AI on this person" })
  // NEGATIVE INTELLIGENCE (wave 98, 98C): every recorded dead end, once per canonical outcome (newest
  // evidence wins). Always-terminal ones (opt-out, represented elsewhere) block whatever the settings
  // say; the rest block when the tenant suppresses on them; `postponed` waits until its date; `paused`
  // is the human switch already read above.
  const suppress = new Set((ctx.suppressOnOutcomes ?? DEFAULT_AISA_SETTINGS.suppress_on_outcomes).map(canonicalDeadEnd).filter(Boolean))
  const seen = new Set<DeadEndOutcome>()
  const newestFirst = [...(ctx.deadEnds ?? [])].sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0))
  for (const d of newestFirst) {
    if (seen.has(d.outcome)) continue
    seen.add(d.outcome)
    if (d.outcome === "paused") {
      if (!ctx.outreachPaused) out.push({ code: "outreach_paused", blocking: true, detail: `paused (${d.source})`, outcome: d.outcome })
      continue
    }
    if (d.outcome === "postponed") {
      if (d.until && d.until.getTime() > now.getTime()) {
        out.push({ code: "postponed", blocking: true, detail: `asked to be left until ${d.until.toISOString()} (${d.source})`, outcome: d.outcome, until: d.until })
      }
      continue
    }
    const blocking = ALWAYS_TERMINAL_DEAD_ENDS.has(d.outcome) || suppress.has(d.outcome)
    out.push({
      code: "dead_end",
      blocking,
      outcome: d.outcome,
      detail: `${d.outcome} recorded${d.at ? ` ${d.at.toISOString()}` : ""} (${d.source})${blocking ? "" : " — not in this brokerage's suppression rules, weighed only"}`,
    })
  }
  if (ctx.appointmentAt && ctx.appointmentAt.getTime() > now.getTime()) {
    out.push({ code: "appointment_scheduled", blocking: true, detail: `appointment on the calendar ${ctx.appointmentAt.toISOString()}` })
  }
  if (ctx.lastAgentTouchAt && now.getTime() - ctx.lastAgentTouchAt.getTime() < g.agentActiveDays * 24 * H) {
    out.push({ code: "agent_handling", blocking: true, detail: `an agent touched this person ${ctx.lastAgentTouchAt.toISOString()} (inside ${g.agentActiveDays}d)` })
  }
  if (ctx.lastAnyTouchAt && now.getTime() - ctx.lastAnyTouchAt.getTime() < g.minHoursBetweenTouches * H) {
    out.push({ code: "recently_contacted", blocking: true, detail: `touched ${ctx.lastAnyTouchAt.toISOString()} — inside the ${g.minHoursBetweenTouches}h fatigue window` })
  }
  if (typeof ctx.recipientLocalHour === "number" && (ctx.recipientLocalHour < g.quietHours.startHour || ctx.recipientLocalHour >= g.quietHours.endHour)) {
    out.push({ code: "quiet_hours", blocking: true, detail: `recipient local hour ${ctx.recipientLocalHour} is outside ${g.quietHours.startHour}:00-${g.quietHours.endHour}:00` })
  }
  if (ctx.dncOrNoConsent) {
    out.push({ code: "channel_restricted_no_consent", blocking: false, detail: "DNC or no TCPA consent — email and direct mail only, never SMS/phone/voicedrop" })
  }
  if (ctx.intent && (ctx.intent.confidence === "low" || ctx.intent.confidence === "none")) {
    out.push({ code: "low_confidence", blocking: false, detail: `intent ${ctx.intent.score}/100 rests on ${ctx.intent.independentSources} independent source(s)` })
  }
  if (ctx.intent && ctx.intent.trend === "falling") {
    out.push({ code: "intent_declining", blocking: false, detail: `intent falling ${ctx.intent.velocityPerDay}/day` })
  }
  return out
}

// deadEndsFromLeadSources lives beside the vocabulary it maps onto: lib/ai-isa/settings-types.ts.

/** The plan code a blocking reason maps to (same spelling — one vocabulary). */
const CODE_FOR_BLOCKING: Partial<Record<ReasonNotToActCode, LeadTouchPlanCode>> = {
  duplicate: "duplicate", outreach_paused: "outreach_paused", appointment_scheduled: "appointment_scheduled",
  agent_handling: "agent_handling", recently_contacted: "recently_contacted", quiet_hours: "quiet_hours",
  dead_end: "dead_end", postponed: "postponed",
}

function intentEvidence(intent: DecayedIntent | null | undefined): NbaEvidence[] {
  if (!intent) return []
  return [
    { kind: "intent", detail: `${intent.score}/100, ${intent.trend} ${intent.velocityPerDay}/day (accel ${intent.accelerationPerDay2}/day²), ${intent.confidence} confidence from ${intent.independentSources} source(s)` },
    ...intent.evidence.slice(0, 5).map((e) => ({
      kind: `signal:${e.type}`,
      detail: `${e.source} ${e.ageUnknown ? "age unknown" : `${e.ageDays}d old`} (half-life ${e.halfLifeDays}d) → +${e.contribution}`,
    })),
  ]
}

/**
 * planNextLeadTouch — PURE. What the plan says should happen to this lead next.
 *
 * Reads the settings a broker ACTUALLY SET rather than a constant, which is the
 * point: `max_touches_lead`, `touch_interval_days`, `lead_allowed_channels` and
 * `blocked_lifecycle_states` were written by the settings screen and read by
 * NOTHING that decides a send. This is their reader.
 *
 * Consent narrows the plan rather than the plan overriding consent:
 * `pickLeadOutreachChannel` and `permittedLeadChannels` (the canonical lead rule —
 * email or verified direct mail, never SMS / phone / social) decide what is even
 * possible, and the plan picks within that. A step whose channel is not permitted
 * is SKIPPED, not downgraded into a channel the lead never allowed.
 */
export function planNextLeadTouch(input: PlanNextLeadTouchInput): LeadTouchPlan {
  return decideNextAction(input.context, input.now, () => planLeadTouchCore(input), "lead")
}

/**
 * planNextContactTouch — PURE (wave 100, lane 100B). The CONTACT subject of the SAME NBA
 * (no second engine): the same reasonsNotToAct (dead ends, postponed-until, pause, appointment,
 * agent handling, fatigue, quiet hours, consent), the same intent priority, the same verdicts.
 * What differs is only the core once nothing argues against acting: a contact's cadence and
 * channel are engageContact's (decideNextChannel over the consent-permitted set), so the core
 * answers "due" and the channel stays the engine's call.
 * Wired: app/actions/ai-isa/engage-contact.ts (before the channel decision).
 */
export function planNextContactTouch(input: { now: Date; context?: NextBestActionContext }): LeadTouchPlan {
  return decideNextAction(input.context, input.now, () => ({
    code: "due", step: null, channel: null, reason: "no reason not to act — the contact engine picks the channel", dueAt: input.now,
  }), "contact")
}

function memoryEvidence(facts: NextBestActionContext["memoryFacts"]): NbaEvidence[] {
  return (facts ?? []).slice(0, 4).map((f) => ({ kind: `memory:${f.key}`, detail: `${f.value} (confidence ${f.confidence}, observed ${f.observedAt})` }))
}

/** THE NBA — one decision for both subjects; `core` is the subject's own plan when nothing blocks. */
function decideNextAction(ctx: NextBestActionContext | undefined, now: Date, core: () => CorePlan, subject: "lead" | "contact"): LeadTouchPlan {
  const reasons = reasonsNotToAct(ctx, now)
  const evidence = [...intentEvidence(ctx?.intent), ...memoryEvidence(ctx?.memoryFacts)]
  const priority = ctx?.intent ? ctx.intent.momentumRank : 0
  const finish = (plan: CorePlan): LeadTouchPlan =>
    ({ ...plan, action: ACTION_FOR_CODE[plan.code], reasonCode: plan.code, evidence, reasonsNotToAct: reasons, priority })

  // A duplicate is never worked — not even converted; the survivor is.
  const dup = reasons.find((r) => r.code === "duplicate")
  if (dup) return finish({ code: "duplicate", step: null, channel: null, reason: dup.detail, dueAt: null })
  // OWNER RULING: a callback is positive intent → convert. It outranks cadence,
  // fatigue and the plan itself (the conversion rail books the call).
  // A callback never overrides a terminal dead end (an opt-out, or represented by another agent).
  const terminal = reasons.some((r) => r.code === "dead_end" && r.outcome && ALWAYS_TERMINAL_DEAD_ENDS.has(r.outcome))
  if (ctx?.callbackRequested && !terminal && !reasons.some((r) => r.code === "outreach_paused")) {
    // A CONTACT is already converted: the same positive intent means the callback is PENDING on the
    // agent's desk (wave 101C) — the call IS the next touch, so an automated touch on top of it waits
    // until it is due (the appointment verdict: a call is a booked conversation).
    if (subject === "contact") {
      return finish({ code: "appointment_scheduled", step: null, channel: null, reason: "a callback is pending — the agent's call is the next touch", dueAt: ctx.callbackDueAt ?? null })
    }
    return finish({ code: "convert_on_callback", step: null, channel: null, reason: "callback requested — positive intent; convert and book the call", dueAt: now })
  }
  const blocking = reasons.find((r) => r.blocking)
  if (blocking) {
    const code = CODE_FOR_BLOCKING[blocking.code] ?? "blocked_lifecycle"
    const dueAt = code === "appointment_scheduled" ? (ctx?.appointmentAt ?? null)
      : code === "postponed" ? (blocking.until ?? null)
      : code === "recently_contacted" && ctx?.lastAnyTouchAt ? new Date(ctx.lastAnyTouchAt.getTime() + (ctx.guardrails ?? DEFAULT_FOLLOWUP_POLICY.guardrails).minHoursBetweenTouches * 3_600_000)
      : null
    return finish({ code, step: null, channel: null, reason: blocking.detail, dueAt })
  }
  return finish(core())
}

export interface PlanNextLeadTouchInput {
  now: Date
  settings: AIISASettings
  /** Touches already delivered on this lead, from isa_outreach_log. */
  touchesSoFar: number
  /** When the last ISA touch went out, if any. */
  lastTouchAt: Date | null
  /** The channel of the last touch — the rotation anchor. */
  lastChannel: string | null
  /** Which plan channels already have a staged-or-sent touch on this lead. */
  channelsAlreadyStaged: readonly LeadPlanChannel[]
  emailUsable: boolean
  mailingVerified: boolean
  /** True once a persona intro reel exists for this lead (the video-email input). */
  reelReady: boolean
  lifecycleState: string | null
  cohort?: GenerationalCohort
  /** Lane 97B: the next-best-action context. Omitted = the plan alone decides. */
  context?: NextBestActionContext
  /** WAVE 153 (lane 153F — convergence row 86's remaining step): the lead's OWN newest activity (its last inbound reply on the lead
   *  door — lead_conversation_history direction 'inbound'). Newer than our last touch → the next step is authored early. */
  lastLeadActivityAt?: Date | null
}

/** "Fresh" lead activity = at least this much newer than our last touch (our own sends also stamp activity — arbitrateCadence's rule). */
const FRESH_ACTIVITY_MARGIN_MS = 60 * 60 * 1000

function planLeadTouchCore(input: PlanNextLeadTouchInput): CorePlan {
  const s = input.settings

  // HARD LIFECYCLE STOP, from the broker's own list. Note for whoever reads this
  // next: DEFAULT_AISA_SETTINGS.blocked_lifecycle_states carries four members and
  // only ONE of them ('representation') is a live `leads_lifecycle_state_check`
  // value — 'active_transaction', 'closing' and 'do_not_contact' can never match a
  // lead row. That is reported, not silently "fixed" here: the list is the
  // broker's, this is its reader, and narrowing it in code would put the rule in
  // two places (§6).
  const blocked = s.blocked_lifecycle_states ?? DEFAULT_AISA_SETTINGS.blocked_lifecycle_states
  if (input.lifecycleState && blocked.includes(input.lifecycleState)) {
    return {
      code: "blocked_lifecycle",
      step: null,
      channel: null,
      reason: `lifecycle_state '${input.lifecycleState}' is in this owner's blocked_lifecycle_states`,
      dueAt: null,
    }
  }

  const maxTouches = s.max_touches_lead ?? DEFAULT_AISA_SETTINGS.max_touches_lead
  if (input.touchesSoFar >= maxTouches) {
    return {
      code: "max_touches_reached",
      step: null,
      channel: null,
      reason: `${input.touchesSoFar} touches delivered, cap is max_touches_lead=${maxTouches}`,
      dueAt: null,
    }
  }

  // CADENCE. `touch_interval_days` had no reader anywhere before this.
  // WAVE 153 (lane 153F, owner ruling 13 — "earlier lead touches is like speed to lead"; convergence row 86's remaining step): the
  // interval is GUIDANCE for a quiet lead, not a wall in front of an active one. A lead who did something AFTER our last touch (its own
  // reply on the lead door, at least FRESH_ACTIVITY_MARGIN_MS newer) gets the next step authored NOW instead of waiting out the interval;
  // whether the touch goes now or a bounded while later is the follow-up arbiter's call at release (releaseDueLeadTouches →
  // arbitratePlannedTouch lead_touch_release). The fatigue floor stays deterministic: no early step inside
  // guardrails.minHoursBetweenTouches of the last touch, and every gate below (cap, consent, roster, staged) still applies.
  const intervalDays = s.touch_interval_days ?? DEFAULT_AISA_SETTINGS.touch_interval_days
  let earlyOnActivity: string | null = null
  if (input.lastTouchAt) {
    const dueAt = new Date(input.lastTouchAt.getTime() + intervalDays * 24 * 60 * 60 * 1000)
    if (dueAt.getTime() > input.now.getTime()) {
      const act = input.lastLeadActivityAt ?? null
      const floorHours = (input.context?.guardrails ?? DEFAULT_FOLLOWUP_POLICY.guardrails).minHoursBetweenTouches
      const fresh = !!act && act.getTime() >= input.lastTouchAt.getTime() + FRESH_ACTIVITY_MARGIN_MS && act.getTime() <= input.now.getTime()
      const pastFloor = input.now.getTime() - input.lastTouchAt.getTime() >= floorHours * 3_600_000
      if (!fresh || !pastFloor) {
        return {
          code: "interval_not_elapsed",
          step: null,
          channel: null,
          reason: fresh
            ? `the lead was active at ${act!.toISOString()} after our last touch, but the last touch (${input.lastTouchAt.toISOString()}) is inside the ${floorHours}h fatigue floor — the early step waits for the floor; touch_interval_days=${intervalDays} would make it due ${dueAt.toISOString()}`
            : `last touch ${input.lastTouchAt.toISOString()}; touch_interval_days=${intervalDays} makes the next one due ${dueAt.toISOString()}`,
          dueAt: fresh ? new Date(input.lastTouchAt.getTime() + floorHours * 3_600_000) : dueAt,
        }
      }
      earlyOnActivity = `the lead was active at ${act!.toISOString()}, after our last touch at ${input.lastTouchAt.toISOString()} — authored early instead of waiting until ${dueAt.toISOString()} (touch_interval_days=${intervalDays}); the arbiter decides the moment at release`
    }
  }

  // WHAT CONSENT PERMITS — the canonical lead rule, not a local re-spelling.
  const permitted = new Set<string>(
    permittedLeadChannels({ emailUsable: input.emailUsable, mailingVerified: input.mailingVerified }),
  )
  if (permitted.size === 0) {
    return {
      code: "no_permitted_channel",
      step: null,
      channel: null,
      reason: "neither the email nor the mailing address is verified — pickLeadOutreachChannel answers no_outreach",
      dueAt: null,
    }
  }

  // WHAT THE BROKERAGE ALLOWS on top of what consent permits.
  const allowedWire = new Set(s.lead_allowed_channels ?? DEFAULT_AISA_SETTINGS.lead_allowed_channels)

  const staged = new Set(input.channelsAlreadyStaged)
  const eligible = LEAD_PLAN_STEPS.filter((step) => {
    if (staged.has(step.channel)) return false
    const wire = wireChannelFor(step.channel)
    if (!allowedWire.has(wire)) return false
    if (wire === "email" && !permitted.has("email")) return false
    if (wire === "direct_mail" && !permitted.has("direct_mail")) return false
    // The video email needs a reel; without one it is just another email, and
    // sending "here is your personal video" with no video is the promise the
    // first-touch email already fails to keep.
    if (step.channel === "video_email" && !input.reelReady) return false
    return true
  })

  if (eligible.length === 0) {
    return {
      code: "plan_complete",
      step: null,
      channel: null,
      reason: "every plan step is already staged, disallowed by settings, or unsupported by this lead's verified channels",
      dueAt: null,
    }
  }

  // ROTATION, through the ONE decision brain (lib/ai-isa/next-best-touch.ts), so
  // a lead gets the same cohort-aware, don't-hammer-one-rail treatment a contact
  // does — over the narrower lead set. The plan order is the tie-break; the brain
  // only gets to move a step forward when it would otherwise repeat the last rail.
  let chosen = eligible[0]
  if (input.lastChannel && eligible.length > 1) {
    // Never ordered by age group (owner ruling 18, wave 145): the rotation reads the one neutral default order.
    const rotation = decideNextChannel({
      permitted: Array.from(permitted) as Array<"email" | "direct_mail" | "newsletter">,
      lastChannel: input.lastChannel,
    })
    const preferred = eligible.find((step) => wireChannelFor(step.channel) === rotation.channel)
    if (preferred && wireChannelFor(chosen.channel) === input.lastChannel) chosen = preferred
  }

  return {
    code: "due",
    step: chosen,
    channel: chosen.channel,
    reason: `${earlyOnActivity ? `EARLY on fresh activity: ${earlyOnActivity}. ` : ""}plan step ${chosen.order} (${chosen.channel}) is due — produced by ${chosen.producer}`,
    dueAt: input.now,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// THE GOVERNOR — async
// ─────────────────────────────────────────────────────────────────────────────

/** One lead-recipient proposal, and what the governor decided about it. */
export interface LeadTouchRelease {
  messageId: string
  leadId: string
  channel: LeadWireChannel
  mode: LeadAutoSendMode
  code: LeadAutoSendCode | "refused"
  /**
   * WHAT THE SETTINGS GATE ITSELF ANSWERED, always, independently of what
   * happened afterwards. Kept separate from `code` because "the brokerage never
   * authorised this" and "the brokerage authorised it and then the lead's own
   * consent refused it" are different facts, and a single field that collapses
   * them cannot answer the only question that matters here: did the SETTINGS let
   * this through? The simulator asserts on THIS field, so a gate that opened is
   * provable without any provider ever being called.
   */
  gate: LeadAutoSendCode
  /** Set only when the governor actually released it through the sender. */
  sendStatus?: "sent" | "skipped" | "failed"
  /** WAVE 152 (152I, convergence row 86): set when the follow-up arbiter held an otherwise-releasable touch a bounded time —
   *  the proposal stays `proposed` and the next sweep asks again (bounded by policy.arbiter.maxDeferDays). */
  arbiterHeld?: { until: string | null; source: string; rationale: string }
  /** WAVE 153 (153F): set when the lead replied AFTER this touch was drafted — staged for a person, never released on its schedule. */
  supersededByReply?: { repliedAt: string; proposedAt: string }
  reason: string
}

export interface ReleaseDueLeadTouchesResult {
  /** Lead-recipient proposals examined. The DENOMINATOR for every count below. */
  examined: number
  /** Released through approveClientMessage and confirmed sent. */
  sent: number
  /** Left at status='proposed' for a human — the fail-closed outcome. */
  staged: number
  /** WAVE 152 (152I, row 86): left at status='proposed' because the arbiter chose a bounded wait (not a human hold). */
  held?: number
  /** Released but the sender itself refused (opt-out, no address, provider). */
  failed: number
  decisions: LeadTouchRelease[]
  warnings: string[]
}

/**
 * releaseDueLeadTouches — THE MISSING HALF (§1 case 2).
 *
 * The producers already write LEAD-recipient proposals into
 * `agent_client_messages` at status='proposed'. Until this function existed, the
 * ONLY thing that could move one of those rows was a human clicking approve in the
 * Command Center — so a brokerage that wanted its AI ISA to send simply could not
 * say so, and the video email the first-touch email promises was never sent by
 * anything.
 *
 * It adds NO sender. `approveClientMessage` is the sender, and it already carries
 * the lead-recipient branch, the CAN-SPAM email gate, the direct-mail opt-out
 * gate, the deliverable-address check and the "leads support email + direct mail
 * only" refusal. This function decides ONLY whether the brokerage authorised the
 * release — and re-checks the gates that could have changed since the proposal was
 * written.
 *
 * Every read destructures `{ data, error }` and READS the error (§3): supabase-js
 * RESOLVES a refusal, and a refused lead read that reads as "no stops on file" is
 * how an auto-sender mails somebody who opted out yesterday.
 *
 * ── SCOPE, STATED SO IT IS NOT A SURPRISE ───────────────────────────────────
 * This governs EVERY `audience='lead'` proposal in the brokerage, not only the
 * ones the three plan steps produce — including the hot-seller nurture proposals
 * from lib/ai-isa/lead-nurture.ts. That is deliberate and it is the ruling: a
 * lead proposal can only ever ride email or verified direct mail (the canonical
 * channel rule), which are two of the three channels the owner named, and
 * filtering by `agent_kind` would be a SECOND rule about who may send — the
 * §6 defect — layered on top of the brokerage's own switch.
 *
 * It changes nothing until a broker acts: `require_broker_approval` is NOT NULL
 * DEFAULT TRUE live, and DEFAULT_AISA_SETTINGS agrees, so every existing
 * brokerage keeps a human in the loop until one explicitly turns that off.
 */
export async function releaseDueLeadTouches(input: {
  brokerageId: string
  /** Restrict to one lead — used by the per-lead path and by the simulator. */
  leadId?: string | null
  limit?: number
  now?: Date
  supabase?: any
  /** WAVE 152 (152I, row 86): the arbiter's model seam (a simulator injects it; production asks the routed model). */
  arbiterDecide?: (a: { brokerageId: string; system: string; prompt: string }) => Promise<Record<string, unknown>>
}): Promise<ReleaseDueLeadTouchesResult> {
  const out: ReleaseDueLeadTouchesResult = {
    examined: 0, sent: 0, staged: 0, failed: 0, decisions: [], warnings: [],
  }

  // FAIL CLOSED (§4): with no tenant this refuses rather than running an
  // un-scoped read on the service client, which bypasses RLS. Tenant comes from
  // the caller's session or from a per-brokerage cron sweep — never from a body.
  if (!input.brokerageId) {
    out.warnings.push("releaseDueLeadTouches requires a brokerageId — refusing an un-scoped service-client read")
    return out
  }

  const supabase = input.supabase ?? (await import("@/lib/supabase/service")).createServiceClient()
  const now = input.now ?? new Date()
  const limit = Math.max(1, Math.min(input.limit ?? 50, 200))

  // ── THE POLICY, ONCE PER SWEEP ────────────────────────────────────────────
  // Resolved through the EXISTING resolver (§6). A LEAD has no agent by
  // definition — CLAUDE.md §5, and `initiateAIISAEngagement` refuses a lead with
  // an `agent_id` outright — so the scope is the BROKERAGE tier and the cascade
  // falls through agent → team → brokerage → platform on its own.
  const resolution = await resolveLeadSettingsResolution({ brokerageId: input.brokerageId })

  let q = supabase
    .from("agent_client_messages")
    .select("id, recipient_lead_id, recipient_contact_id, channel, subject, body, status, brokerage_id, proposed_at")
    .eq("brokerage_id", input.brokerageId)
    .eq("audience", "lead")
    .eq("status", "proposed")
    .not("recipient_lead_id", "is", null)
    .order("proposed_at", { ascending: true })
    .limit(limit)
  if (input.leadId) q = q.eq("recipient_lead_id", input.leadId)

  const { data: proposals, error: proposalsError } = await q
  if (proposalsError) {
    // A refused read is NOT an empty queue. Say so rather than reporting a clean
    // sweep of zero (§2: a broken finder and a clean tree both report zero).
    out.warnings.push(`agent_client_messages read refused (${proposalsError.message}) — NOTHING was released this sweep`)
    return out
  }

  for (const row of (proposals ?? []) as Array<Record<string, any>>) {
    out.examined++
    const messageId = row.id as string
    const leadId = row.recipient_lead_id as string
    const wire: LeadWireChannel = row.channel === "direct_mail" ? "direct_mail" : "email"

    // A proposal that names BOTH a lead and a contact is the conversion race.
    // `approveClientMessage` would take the CONTACT branch; the governor refuses
    // to auto-release it rather than guess which person it is for.
    const verdict = leadAutoSendVerdict({ resolution, channel: wire })

    if (row.recipient_contact_id) {
      out.staged++
      out.decisions.push({
        messageId, leadId, channel: wire, mode: "stage_for_approval", code: "refused", gate: verdict.code,
        reason: "proposal names both a lead and a contact — staged for a human rather than auto-routed",
      })
      continue
    }

    if (verdict.mode === "stage_for_approval") {
      out.staged++
      out.decisions.push({ messageId, leadId, channel: wire, mode: verdict.mode, code: verdict.code, gate: verdict.code, reason: verdict.reason })
      continue
    }

    // ── WAVE 153 (lane 153F): A REPLY SUPERSEDES THE QUEUE. A touch drafted BEFORE the lead's latest words is not released on its
    // schedule — it would answer a conversation that has moved on. Their reply already went to the lead door (which reads it now);
    // this proposal is staged for a person to re-read against what they said (never a wait, never a silent send). An unreadable
    // history fails closed the same way. ──
    if (row.proposed_at) {
      const { data: replied, error: repliedErr } = await supabase
        .from("lead_conversation_history")
        .select("occurred_at")
        .eq("brokerage_id", input.brokerageId)
        .eq("lead_id", leadId)
        .eq("direction", "inbound")
        .gte("occurred_at", row.proposed_at as string)
        .order("occurred_at", { ascending: false })
        .limit(1)
        .maybeSingle()
      if (repliedErr || replied?.occurred_at) {
        out.staged++
        out.decisions.push({
          messageId, leadId, channel: wire, mode: "stage_for_approval", code: "refused", gate: verdict.code,
          ...(replied?.occurred_at ? { supersededByReply: { repliedAt: String(replied.occurred_at), proposedAt: String(row.proposed_at) } } : {}),
          reason: repliedErr
            ? `whether the lead wrote to us since this touch was drafted could not be read (${repliedErr.message}) — staged for a person rather than sent on a schedule`
            : `the lead wrote to us at ${String(replied!.occurred_at)}, after this touch was drafted at ${String(row.proposed_at)} — not released on its schedule; their reply went to the lead door, and a person re-reads this touch against what they said`,
        })
        continue
      }
    }

    // ── THE BROKERAGE SAID YES. NOW RE-CHECK EVERYTHING THAT COULD HAVE MOVED ──
    const eligibility = await leadStillSendable({
      supabase, brokerageId: input.brokerageId, leadId, channel: wire,
      body: String(row.body ?? ""), settings: resolutionSettings(resolution), now,
    })
    if (!eligibility.ok) {
      out.staged++
      out.decisions.push({
        messageId, leadId, channel: wire, mode: "stage_for_approval", code: "refused", gate: verdict.code,
        reason: eligibility.reason,
      })
      continue
    }

    // ── THE ARBITER DECIDES THE MOMENT (wave 152, lane 152I — convergence row 86; owner ruling 7: no fixed timetable) ──
    // touch_interval_days decided only that the plan MAY author this step (a floor); whether NOW is the moment to release it
    // is the follow-up arbiter's — release now, or a bounded wait (the proposal stays `proposed`; the next sweep asks again,
    // and policy.arbiter.maxDeferDays withdraws the wait). Every gate above already ran; the arbiter only chooses among what is
    // lawful. Its outage, a refusal or the arbiter switched off keeps the planner's verdict: release. Ledgered (followup.decision.*).
    {
      const { arbitratePlannedTouch } = await import("./followup-arbiter")
      const arb = await arbitratePlannedTouch(supabase, {
        brokerageId: input.brokerageId, planner: "lead_touch_release", subject: { type: "lead", id: leadId }, now,
        options: [{ id: "release_now", kind: "communication", channels: [wire === "direct_mail" ? "direct_mail" : "email"], why: [`the lead plan's step is due and the brokerage authorised auto-send (${verdict.code})`, `every gate re-checked just now: ${wire} is still sendable`] }],
        planned: "release_now",
        moment: { key: "lead_touch_release", intent: "A lead-plan touch is due and every gate passed — release it now, or hold it a bounded time if the evidence says now is the wrong moment for this person." },
      }, process.env.NEXT_RUNTIME || input.arbiterDecide ? { decide: input.arbiterDecide as never } : { decide: async () => { throw new Error("no model call outside the application server") } })
      if (arb.choice === "wait") {
        const until = arb.decision.waitHours !== null ? new Date(now.getTime() + arb.decision.waitHours * 3_600_000).toISOString() : null
        out.held = (out.held ?? 0) + 1
        out.decisions.push({ messageId, leadId, channel: wire, mode: verdict.mode, code: verdict.code, gate: verdict.code, arbiterHeld: { until, source: arb.decision.source, rationale: arb.decision.rationale.slice(0, 300) }, reason: `the follow-up arbiter held this touch${until ? ` until ${until}` : ""} — ${arb.decision.rationale.slice(0, 200)}` })
        continue
      }
    }

    // ── RELEASE, THROUGH THE EXISTING SENDER ──────────────────────────────────
    // `null` approver: no human approved this. The brokerage's own
    // `require_broker_approval = false` IS the standing authorisation, and there
    // is no person to name. Stamping some human's id here would be a false audit
    // trail on the exact record a regulator would ask for.
    const { approveClientMessage } = await import("@/lib/agents/agent-client-messages")
    // ACTION LEDGER (wave 98): WHY = the lead plan's step; the proposal id is the cycle
    // (approveClientMessage), so a re-swept proposal never sends twice. Wave 100A: a lead-plan
    // touch is the ISA's NURTURE_TOUCH (action-ledger.ts REASON_CODE_MAP.nba_plan.due), not a
    // campaign-sequence step — one spelling for both hid the ISA's revenue inside campaigns'.
    const res = await approveClientMessage(messageId, null, undefined, supabase, {
      reasonCode: "NURTURE_TOUCH",
      reasonDetail: `lead action plan auto-release (${verdict.code})`,
    })

    if (res.status === "sent") out.sent++
    else if (res.status === "failed") out.failed++
    else out.staged++

    out.decisions.push({
      messageId, leadId, channel: wire, mode: "auto_send", code: verdict.code, gate: verdict.code,
      sendStatus: res.status,
      reason: res.status === "sent" ? verdict.reason : `sender answered '${res.status}': ${JSON.stringify(res.result)}`,
    })
  }

  return out
}

/** Narrow a resolution to its settings, or the constant default when unreadable. */
function resolutionSettings(resolution: LeadSettingsResolution): AIISASettings {
  return resolution.status === "unreadable" ? DEFAULT_AISA_SETTINGS : resolution.settings
}

/**
 * Resolve the ISA policy for a lead's brokerage through THE EXISTING RESOLVER,
 * preserving the three-state answer. `resolveIsaSettings` (the compatibility
 * shape) collapses `unreadable` onto the defaults and would therefore hand this
 * gate `require_broker_approval: true` — which happens to be the safe answer, but
 * for the wrong reason and with no way to SAY that nobody could look. The gate
 * needs to distinguish "the broker chose this" from "we could not read it", so it
 * calls `resolveIsaSettingsResult` and keeps the status.
 */
export async function resolveLeadSettingsResolution(scope: {
  brokerageId: string
  teamId?: string | null
  agentId?: string | null
}): Promise<LeadSettingsResolution> {
  try {
    const { resolveIsaSettingsResult } = await import("./resolve-isa-settings")
    const result = await resolveIsaSettingsResult(scope)
    if (result.status === "unreadable") {
      return { status: "unreadable", detail: `${result.ownerType} tier: ${result.detail}` }
    }
    return { status: result.status, settings: result.settings }
  } catch (err) {
    // A THROW is not "no settings". It is "we could not look" — same fail-closed
    // answer as a refused read, and said out loud rather than swallowed.
    return { status: "unreadable", detail: `resolver threw — ${(err as Error)?.message ?? "unknown error"}` }
  }
}

/**
 * Re-run every gate that could have changed between the proposal being written
 * and the governor releasing it. A staged touch can sit for days; consent moves.
 *
 * Nothing here is a NEW rule. It is the existing ones, composed, in the order that
 * costs least when it refuses:
 *   conversion finality → lead stops → channel policy → touch cap → suppression →
 *   personalization floor → content compliance.
 */
async function leadStillSendable(args: {
  supabase: any
  brokerageId: string
  leadId: string
  channel: LeadWireChannel
  body: string
  settings: AIISASettings
  now: Date
}): Promise<{ ok: boolean; reason: string }> {
  const { supabase, brokerageId, leadId, channel } = args

  const { data: lead, error: leadError } = await supabase
    .from("leads")
    .select(
      "id, brokerage_id, agent_id, contact_id, status, is_active, lifecycle_state, ai_outreach_paused, dnc_status, " +
      "email, email_verified, email_opt_out, direct_mail_opt_out, " +
      "mailing_address, mailing_address_verified, mailing_city, mailing_state, mailing_zip, " +
      "first_name, last_name, city, property_interest, timeline, motivation_type, preferred_channel",
    )
    .eq("id", leadId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  // FAIL CLOSED. A refused read is not an unblocked lead.
  if (leadError) return { ok: false, reason: `lead read refused (${leadError.message}) — refusing to auto-send on an unverified state` }
  if (!lead) return { ok: false, reason: `lead ${leadId} not found in brokerage ${brokerageId}` }

  // CONVERSION FINALITY — the survivor gate, not a re-spelling of it. A lead that
  // became a client while its touch sat in the queue must not be mailed as a lead.
  const { conversionVerdictForRow } = await import("@/lib/contact-promotion/conversion-finality")
  const verdict = conversionVerdictForRow(lead as { id?: string; contact_id?: string | null }, leadId)
  if (!verdict.allowed) return { ok: false, reason: `conversion finality: ${verdict.reason}` }

  if (lead.agent_id) return { ok: false, reason: "lead now has an agent — it converted; the CONTACT owns every action from here" }
  if (lead.is_active === false) return { ok: false, reason: "lead is inactive" }
  if (lead.ai_outreach_paused === true) return { ok: false, reason: "ai_outreach_paused is set on this lead" }
  if (lead.dnc_status === true) return { ok: false, reason: "lead is on DNC" }

  const blocked = args.settings.blocked_lifecycle_states ?? DEFAULT_AISA_SETTINGS.blocked_lifecycle_states
  if (lead.lifecycle_state && blocked.includes(lead.lifecycle_state)) {
    return { ok: false, reason: `lifecycle_state '${lead.lifecycle_state}' is blocked by this owner's settings` }
  }

  // THE CANONICAL LEAD CHANNEL RULE. Not a second copy — the same pure function
  // initiateAIISAEngagement routes through.
  const emailUsable = !!(lead.email && lead.email_verified === true && lead.email_opt_out !== true)
  const mailingVerified = !!(
    lead.mailing_address_verified === true &&
    lead.mailing_address && lead.mailing_city && lead.mailing_state && lead.mailing_zip &&
    lead.direct_mail_opt_out !== true
  )
  const permitted = pickLeadOutreachChannel({ requestedChannel: channel, emailUsable, mailingVerified })
  if (permitted !== channel) {
    return {
      ok: false,
      reason: `pickLeadOutreachChannel answers '${permitted}' for this lead, not '${channel}' — refusing to send on a channel the lead's verification does not permit`,
    }
  }

  // THE TOUCH CAP — the existing governor, which also refuses a suppressed entity.
  const { checkMaxTouches } = await import("./isa-outreach-logger")
  const underCap = await checkMaxTouches(leadId, "lead", brokerageId)
  if (!underCap) return { ok: false, reason: "checkMaxTouches refused — touch cap reached or the lead is suppressed" }

  // SUPPRESSION — the designated writer's designated reader. `mail` carries the
  // printed address so the address arm of contact_suppression_list can bind; a
  // lead has no contact row, so contactId is honestly omitted rather than faked.
  const { checkSuppression } = await import("@/lib/kernel/compliance/check-suppression")
  const suppression = await checkSuppression({
    brokerageId,
    contactId: null,
    email: channel === "email" ? (lead.email ?? null) : null,
    phone: null,
    channel: channel === "direct_mail" ? "mail" : "email",
    mailingStreet: channel === "direct_mail" ? (lead.mailing_address ?? null) : null,
    mailingZip: channel === "direct_mail" ? (lead.mailing_zip ?? null) : null,
  })
  if (suppression.suppressed) return { ok: false, reason: `suppressed: ${suppression.reason ?? "on the suppression list"}` }

  // THE PERSONALIZATION FLOOR — the owner's ruling, checked where it can still
  // stop something. A body that reads as a blast is STAGED, never sent.
  const personalized = isPersonalizedForLead({
    body: args.body,
    firstName: lead.first_name ?? null,
    situationFacts: [lead.property_interest, lead.timeline, lead.motivation_type, lead.city, "video"],
  })
  if (!personalized.ok) {
    return { ok: false, reason: `not them-first / situational (${personalized.reason}) — staged for a human to rewrite, not sent` }
  }

  // CONTENT COMPLIANCE — the kernel gate, on the exact bytes about to go out.
  const { evaluateOutbound } = await import("@/lib/kernel/compliance") // PURE CUT (wave 145, lane 145Z): the module, not the barrel
  const compliance = await evaluateOutbound({
    actorContext: { userId: brokerageId, role: "isa", brokerageId },
    journeyType: "buyer",
    persona: "other",
    messageType: channel === "direct_mail" ? "direct_mail" : "email",
    content: args.body.replace(/<[^>]+>/g, " "),
    contact: {
      id: leadId,
      first_name: lead.first_name ?? "",
      last_name: lead.last_name ?? "",
      email: lead.email ?? undefined,
      contact_type: "buyer",
      tcpa_consent: false,
      isa_reengage_allowed: true,
      dnc_status: false,
    } as any,
  }, { client: supabase })
  if (!compliance.allowed) {
    return { ok: false, reason: `compliance gate blocked the body: ${compliance.blockedReason ?? (compliance.violations ?? []).join("; ")}` }
  }

  return { ok: true, reason: personalized.reason }
}

// TOMBSTONE (wave 102C): `nonActionRecordFor` (lane 98B — the recordNonAction context for a wait /
// do_nothing verdict, null when the plan acts) was MERGED onto its survivor `decisionRecordFor` below
// (this file), which records EVERY verdict with the same shape; the wait / do_nothing rows it writes
// are byte-identical to the ones nonActionRecordFor wrote (test:lead-action-plan NBA-LEDGER-*).

/** The ledger reason of each verdict — the m687/m693 vocabulary (nba_plan map in action-ledger.ts:
 *  due → NURTURE_TOUCH, convert_on_callback → CONVERSATION_RESPONSE; WAIT_COOLDOWN / NO_ACTION_NEEDED as before). */
const DECISION_REASON_CODE: Record<NextBestAction, "WAIT_COOLDOWN" | "NO_ACTION_NEEDED" | "NURTURE_TOUCH" | "CONVERSATION_RESPONSE"> = {
  wait: "WAIT_COOLDOWN", do_nothing: "NO_ACTION_NEEDED", send_touch: "NURTURE_TOUCH", convert: "CONVERSATION_RESPONSE",
}

/**
 * PURE (lane 98B, widened in wave 102C — owner answer 3: "acting decisions ARE ledgered as decisions
 * with the same snapshot"). The recordNonAction context for EVERY verdict — wait / do_nothing (the
 * 98B rows: WAIT_COOLDOWN / NO_ACTION_NEEDED, the plan's own reasonCode and every reason-not-to-act
 * in `detail`), and since 102C send_touch / convert too — so lib/kernel/decision-replay.ts replays
 * the acting verdicts as well. The acting row is the DECISION, not the act: it stays status 'skipped'
 * (recordNonAction), the act is its chokepoint's own 'executed' row, and attribution's "executed"
 * rule is untouched (lib/intelligence/roi-ledger.ts:195 — a `*.decision.send_touch` row is not
 * attribution-eligible). Cycle = verdict code + UTC day: the sweep's re-runs hold each verdict to one
 * row per day. `decisionInput` (wave 101B) is the compact planner input the replay harness re-runs.
 */
/** @proofSeam exported so scripts/lead-action-plan-simulator.ts asserts the verdict → ledger mapping (wait, do_nothing, send_touch, convert) on the pure function directly; the sweep and engageContact are its runtime callers. */
export function decisionRecordFor(
  plan: LeadTouchPlan,
  at: { brokerageId: string; leadId: string; now: Date } | { brokerageId: string; contactId: string; now: Date },
  decisionInput?: DecisionInputSnapshot,
): NonActionRecord {
  // Wave 100 (100B): the contact subject of the same NBA records on the same ledger, its own domain.
  const subject = "contactId" in at ? { type: "contact" as const, id: at.contactId } : { type: "lead" as const, id: at.leadId }
  return {
    brokerageId: at.brokerageId,
    domain: subject.type,
    decision: plan.action,
    actor: { type: "manager", managerKey: "ai_isa" },
    subject,
    reasonCode: DECISION_REASON_CODE[plan.action],
    reasonDetail: `${plan.reasonCode}: ${plan.reason}`.slice(0, 500),
    cycle: `${plan.reasonCode}:${at.now.toISOString().slice(0, 10)}`,
    until: plan.dueAt ? plan.dueAt.toISOString() : null,
    systemSource: subject.type === "contact" ? "contact_next_action" : "lead_action_plan",
    detail: {
      plan_code: plan.reasonCode,
      reasons_not_to_act: plan.reasonsNotToAct,
      evidence: plan.evidence.slice(0, 6),
      priority: plan.priority,
      ...(decisionInput ? { decision_input: decisionInput } : {}),
    },
  }
}
type NonActionRecord = Parameters<typeof recordNonActionType>[0]

// ─────────────────────────────────────────────────────────────────────────────
// DECISION INPUT SNAPSHOT (wave 101, lane 101B; gap map row 20) — the recorded input the replay
// harness re-runs. The ledger row already carried the VERDICT (plan_code, reasons_not_to_act) but
// not what it was decided ON, so a changed rule could not be replayed against past decisions. This
// is that input, compact: settings narrowed to the four keys the core reads, dates as ISO, intent
// without its evidence list (evidence never decides), memory facts as a count (evidence only), at
// most 20 dead ends. Rides ledger `detail.decision_input` — no new table.
// ─────────────────────────────────────────────────────────────────────────────

export const DECISION_INPUT_VERSION = 1

export interface DecisionInputSnapshot {
  v: number
  subject: "lead" | "contact"
  now: string
  /** Lead only — the core plan's inputs. */
  core?: {
    settings: Pick<AIISASettings, "blocked_lifecycle_states" | "max_touches_lead" | "touch_interval_days" | "lead_allowed_channels">
    touchesSoFar: number
    lastTouchAt: string | null
    lastChannel: string | null
    channelsAlreadyStaged: LeadPlanChannel[]
    emailUsable: boolean
    mailingVerified: boolean
    reelReady: boolean
    lifecycleState: string | null
    cohort: string | null
    /** WAVE 153 (153F): the lead's own newest activity the plan read (absent on a pre-153 snapshot = none). */
    lastLeadActivityAt?: string | null
  }
  context?: {
    intent: Omit<DecayedIntent, "evidence"> | null
    callbackRequested: boolean
    duplicateOf: string | null
    outreachPaused: boolean
    appointmentAt: string | null
    lastAgentTouchAt: string | null
    lastAnyTouchAt: string | null
    dncOrNoConsent: boolean
    recipientLocalHour: number | null
    deadEnds: Array<{ outcome: DeadEndOutcome; at: string | null; source: string; until?: string | null }>
    suppressOnOutcomes: string[] | null
    memoryFactCount: number
    /** Wave 143: the tenant's guardrails the decision ran under (absent on a pre-143 snapshot = the platform defaults). */
    guardrails?: FollowupPolicy["guardrails"]
  }
}

const iso = (d: Date | null | undefined): string | null => (d instanceof Date && Number.isFinite(d.getTime()) ? d.toISOString() : null)
const dateOf = (s: string | null | undefined): Date | null => (s && Number.isFinite(Date.parse(s)) ? new Date(s) : null)

function contextSnapshot(ctx: NextBestActionContext | undefined): DecisionInputSnapshot["context"] {
  if (!ctx) return undefined
  let intent: Omit<DecayedIntent, "evidence"> | null = null
  if (ctx.intent) {
    const { evidence: _evidence, ...rest } = ctx.intent
    void _evidence
    intent = rest
  }
  return {
    intent,
    callbackRequested: ctx.callbackRequested === true,
    duplicateOf: ctx.duplicateOf ?? null,
    outreachPaused: ctx.outreachPaused === true,
    appointmentAt: iso(ctx.appointmentAt),
    lastAgentTouchAt: iso(ctx.lastAgentTouchAt),
    lastAnyTouchAt: iso(ctx.lastAnyTouchAt),
    dncOrNoConsent: ctx.dncOrNoConsent === true,
    recipientLocalHour: typeof ctx.recipientLocalHour === "number" ? ctx.recipientLocalHour : null,
    deadEnds: (ctx.deadEnds ?? []).slice(0, 20).map((d) => ({ outcome: d.outcome, at: iso(d.at), source: d.source, ...(d.until !== undefined ? { until: iso(d.until) } : {}) })),
    suppressOnOutcomes: ctx.suppressOnOutcomes ? [...ctx.suppressOnOutcomes] : null,
    memoryFactCount: (ctx.memoryFacts ?? []).length,
    ...(ctx.guardrails ? { guardrails: ctx.guardrails } : {}),
  }
}

/** PURE. The compact, JSON-safe input of one NBA decision. */
export function decisionInputSnapshot(
  input: { subject: "lead"; plan: PlanNextLeadTouchInput } | { subject: "contact"; now: Date; context?: NextBestActionContext },
): DecisionInputSnapshot {
  if (input.subject === "contact") {
    return { v: DECISION_INPUT_VERSION, subject: "contact", now: input.now.toISOString(), context: contextSnapshot(input.context) }
  }
  const p = input.plan
  return {
    v: DECISION_INPUT_VERSION,
    subject: "lead",
    now: p.now.toISOString(),
    core: {
      settings: {
        blocked_lifecycle_states: p.settings.blocked_lifecycle_states,
        max_touches_lead: p.settings.max_touches_lead,
        touch_interval_days: p.settings.touch_interval_days,
        lead_allowed_channels: p.settings.lead_allowed_channels,
      },
      touchesSoFar: p.touchesSoFar,
      lastTouchAt: iso(p.lastTouchAt),
      lastChannel: p.lastChannel,
      channelsAlreadyStaged: [...p.channelsAlreadyStaged],
      emailUsable: p.emailUsable,
      mailingVerified: p.mailingVerified,
      reelReady: p.reelReady,
      lifecycleState: p.lifecycleState,
      cohort: p.cohort ?? null,
      ...(p.lastLeadActivityAt ? { lastLeadActivityAt: iso(p.lastLeadActivityAt) } : {}),
    },
    context: contextSnapshot(p.context),
  }
}

function contextFromSnapshot(c: DecisionInputSnapshot["context"]): NextBestActionContext | undefined {
  if (!c) return undefined
  return {
    intent: c.intent ? { ...c.intent, evidence: [] } : undefined,
    callbackRequested: c.callbackRequested,
    duplicateOf: c.duplicateOf,
    outreachPaused: c.outreachPaused,
    appointmentAt: dateOf(c.appointmentAt),
    lastAgentTouchAt: dateOf(c.lastAgentTouchAt),
    lastAnyTouchAt: dateOf(c.lastAnyTouchAt),
    dncOrNoConsent: c.dncOrNoConsent,
    recipientLocalHour: c.recipientLocalHour,
    deadEnds: (c.deadEnds ?? []).map((d) => ({ outcome: d.outcome, at: dateOf(d.at), source: d.source, ...(d.until !== undefined ? { until: dateOf(d.until) } : {}) })),
    suppressOnOutcomes: c.suppressOnOutcomes ?? undefined,
    ...(c.guardrails ? { guardrails: c.guardrails } : {}),
  }
}

/**
 * PURE. Re-run the CURRENT planner on a recorded snapshot. null = not replayable (unknown version,
 * or a lead snapshot without its core inputs). Deterministic: the clock is the snapshot's `now`.
 */
export function planFromDecisionInput(snap: DecisionInputSnapshot | null | undefined): LeadTouchPlan | null {
  if (!snap || snap.v !== DECISION_INPUT_VERSION || !Number.isFinite(Date.parse(snap.now))) return null
  const now = new Date(snap.now)
  const context = contextFromSnapshot(snap.context)
  if (snap.subject === "contact") return planNextContactTouch({ now, context })
  if (snap.subject !== "lead" || !snap.core) return null
  const c = snap.core
  return planNextLeadTouch({
    now,
    settings: { ...DEFAULT_AISA_SETTINGS, ...c.settings } as AIISASettings,
    touchesSoFar: c.touchesSoFar,
    lastTouchAt: dateOf(c.lastTouchAt),
    lastChannel: c.lastChannel,
    channelsAlreadyStaged: c.channelsAlreadyStaged,
    emailUsable: c.emailUsable,
    mailingVerified: c.mailingVerified,
    reelReady: c.reelReady,
    lifecycleState: c.lifecycleState,
    cohort: (c.cohort ?? undefined) as GenerationalCohort | undefined,
    context,
    lastLeadActivityAt: dateOf(c.lastLeadActivityAt ?? null),
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// THE CONTACT SUBJECT'S INPUTS (wave 100, lane 100B) — the SAME inputs the lead
// sweep feeds planNextLeadTouch, through the SAME helpers, keyed by contact:
//   · dead ends — deadEndsFromLeadSources over ai_isa_activities.outcome and
//     voice_calls.outcome (the call disposition) keyed by contact_id OR by a
//     lineage lead (leads.contact_id), contacts.qualification_summary (already
//     represented), and the lineage lead's long_term_nurture_until (postponed
//     with its date); ai_outreach_paused rides as `paused`;
//   · decayed intent — buildBehavioralIntentSummary(...).decayedIntent;
//   · memory — loadContactMemoryForPrompt → currentMemoryFacts (current only);
//   · reasons-not-to-act — fatigue from contacts.last_contacted_at on an
//     AUTONOMOUS run (a human who asks for the touch is not fatigued by their own
//     ask), the tenant's suppress_on_outcomes.
// FAIL CLOSED: a refused dead-end read returns ok:false — "nobody checked whether
// this person said no" must never render as "they never said no" (§4).
// ─────────────────────────────────────────────────────────────────────────────

export interface ContactNbaRow {
  id: string
  ai_outreach_paused?: boolean | null
  qualification_summary?: string | null
  last_contacted_at?: string | null
}

// ─── WAVE 101C — THE THREE INPUTS THE CONTACT NBA WAS NOT FED ───────────────
// reasonsNotToAct already weighed `lastAgentTouchAt` (agent_handling), `appointmentAt`
// (appointment_scheduled) and `callbackRequested`; nothing loaded them for a contact, so a
// person the agent called yesterday, or with a showing tomorrow, or waiting on a callback, got
// an automated touch anyway. Sources (each one's WRITER named):
//   · agent touch — `activities` a human agent COMPLETED with the person: a touch type
//     (AGENT_TOUCH_ACTIVITY_TYPES), an agent named (agent_id / agent_user_id), completed
//     (status 'completed' or completed_at). Scheduled rows are commitments, not touches.
//   · appointment — the earliest FUTURE of: `showings.scheduled_at` (the showing writers) and
//     `activities` meeting / showing / listing_appointment rows still open
//     (lib/ai-isa/qualification-signals.ts writeFollowUpActivity writes status 'scheduled').
//   · pending callback — `tasks` source 'ai_callback' status 'pending' (lib/ai-isa/callback-task.ts
//     createCallbackTask; the reader app/api/cron/ai-callback-dispatch uses the same predicate) and
//     `activities` call rows still open (landCallbackOnAgentContact → scheduleFollowUp).
const AGENT_TOUCH_ACTIVITY_TYPES: ReadonlySet<string> = new Set(["call", "email", "text", "sms", "meeting", "showing", "listing_appointment", "video_call"])
const APPOINTMENT_ACTIVITY_TYPES: ReadonlySet<string> = new Set(["meeting", "showing", "listing_appointment"])
const CLOSED_ACTIVITY_STATUSES: ReadonlySet<string> = new Set(["completed", "cancelled", "canceled", "failed", "no_show", "missed"])

export interface ContactTouchRows {
  activities: ReadonlyArray<{ activity_type: string | null; status: string | null; agent_id?: string | null; agent_user_id?: string | null; scheduled_at?: string | null; completed_at?: string | null; created_at?: string | null }>
  showings: ReadonlyArray<{ scheduled_at: string | null; status: string | null }>
  callbackTasks: ReadonlyArray<{ due_date: string | null; status: string | null }>
}

const at = (v: string | null | undefined): Date | null => (v && Number.isFinite(Date.parse(v)) ? new Date(v) : null)

/** PURE (wave 101C). The three NBA inputs from the rows above. */
/** @proofSeam exported so scripts/lead-action-plan-simulator.ts asserts each input's rule (and its positive control) on the pure function directly. */
export function contactTouchSignals(rows: ContactTouchRows, now: Date): Pick<NextBestActionContext, "lastAgentTouchAt" | "appointmentAt" | "callbackRequested" | "callbackDueAt"> {
  let lastAgentTouchAt: Date | null = null
  let appointmentAt: Date | null = null
  let callbackDueAt: Date | null = null
  let callbackRequested = false
  const later = (a: Date | null, b: Date | null) => (!a ? b : !b ? a : a > b ? a : b)
  const sooner = (a: Date | null, b: Date | null) => (!a ? b : !b ? a : a < b ? a : b)
  for (const a of rows.activities) {
    const type = (a.activity_type ?? "").toLowerCase()
    const status = (a.status ?? "").toLowerCase()
    const done = status === "completed" || !!a.completed_at
    if (done && AGENT_TOUCH_ACTIVITY_TYPES.has(type) && (a.agent_id || a.agent_user_id)) {
      lastAgentTouchAt = later(lastAgentTouchAt, at(a.completed_at) ?? at(a.created_at))
    }
    if (done || CLOSED_ACTIVITY_STATUSES.has(status)) continue
    const when = at(a.scheduled_at)
    if (APPOINTMENT_ACTIVITY_TYPES.has(type) && when && when > now) appointmentAt = sooner(appointmentAt, when)
    if (type === "call") { callbackRequested = true; callbackDueAt = sooner(callbackDueAt, when) }
  }
  for (const s of rows.showings) {
    const when = at(s.scheduled_at)
    if (when && when > now && !CLOSED_ACTIVITY_STATUSES.has((s.status ?? "").toLowerCase())) appointmentAt = sooner(appointmentAt, when)
  }
  for (const t of rows.callbackTasks) {
    if ((t.status ?? "").toLowerCase() !== "pending") continue
    callbackRequested = true
    callbackDueAt = sooner(callbackDueAt, at(t.due_date))
  }
  return { lastAgentTouchAt, appointmentAt, callbackRequested, callbackDueAt }
}

/**
 * PURE (wave 101C). THE ORDER of a contact batch by the NBA: people the NBA would act on come
 * first, then by the NBA's own priority (intent momentum — rising moderate intent outranks
 * high-but-declining), then the detector's order (ghosted before stale, oldest first). A person
 * whose inputs could not be read sorts LAST (engageContact refuses them anyway — fail closed).
 * Wired: app/api/cron/stale-contact-monitor/route.ts.
 */
/** @proofSeam exported so scripts/lead-action-plan-simulator.ts asserts the order (and its controls) on the pure function directly. */
export function rankContactsForTouch<T>(items: ReadonlyArray<{ item: T; plan: LeadTouchPlan | null }>): T[] {
  const acts = (p: LeadTouchPlan | null) => (p && (p.action === "send_touch" || p.action === "convert") ? 1 : 0)
  return items
    .map((x, i) => ({ ...x, i }))
    .sort((a, b) =>
      Number(!!b.plan) - Number(!!a.plan)
      || acts(b.plan) - acts(a.plan)
      || (b.plan?.priority ?? 0) - (a.plan?.priority ?? 0)
      || a.i - b.i)
    .map((x) => x.item)
}

export type ContactNbaContextResult =
  | { ok: true; context: NextBestActionContext }
  | { ok: false; error: string }

export async function loadContactNbaContext(
  supabase: any,
  input: {
    brokerageId: string; contact: ContactNbaRow; humanInitiated: boolean; now: Date
    /** Wave 105C: a caller that already read the contact's memory spine (the context compiler,
     *  lib/kernel/mission-context.ts) hands it in so the spine is read ONCE per turn. */
    preloaded?: { memory?: import("@/lib/kernel/conversation-memory").ContactMemoryForPrompt | null }
  },
): Promise<ContactNbaContextResult> {
  const { brokerageId, contact, now } = input
  const { data: lineage, error: lineageErr } = await supabase
    .from("leads").select("id, long_term_nurture_until")
    .eq("brokerage_id", brokerageId).eq("contact_id", contact.id).limit(20)
  if (lineageErr) return { ok: false, error: `lineage leads read refused: ${lineageErr.message}` }
  const leadIds = ((lineage ?? []) as Array<{ id: string }>).map((l) => l.id)
  const keyed = leadIds.length > 0 ? `contact_id.eq.${contact.id},lead_id.in.(${leadIds.join(",")})` : `contact_id.eq.${contact.id}`
  const [isaRes, callRes] = await Promise.all([
    supabase.from("ai_isa_activities").select("outcome, created_at")
      .eq("brokerage_id", brokerageId).eq("activity_type", "outcome_recorded").or(keyed)
      .not("outcome", "is", null).order("created_at", { ascending: false }).limit(200),
    supabase.from("voice_calls").select("outcome, created_at")
      .eq("brokerage_id", brokerageId).or(keyed)
      .not("outcome", "is", null).order("created_at", { ascending: false }).limit(200),
  ])
  if (isaRes.error || callRes.error) {
    return { ok: false, error: `dead-end outcome read refused: ${(isaRes.error ?? callRes.error)?.message}` }
  }
  // Wave 101C: agent touch / appointment / pending callback (contactTouchSignals above). FAIL CLOSED
  // like the dead-end read: "nobody checked for a booked showing" never renders as "none booked".
  const [actRes, showRes, cbRes] = await Promise.all([
    supabase.from("activities").select("activity_type, status, agent_id, agent_user_id, scheduled_at, completed_at, created_at")
      .eq("brokerage_id", brokerageId).eq("contact_id", contact.id)
      .order("created_at", { ascending: false }).limit(200),
    supabase.from("showings").select("scheduled_at, status")
      .eq("brokerage_id", brokerageId).eq("contact_id", contact.id)
      .gte("scheduled_at", now.toISOString()).order("scheduled_at", { ascending: true }).limit(20),
    supabase.from("tasks").select("due_date, status")
      .eq("brokerage_id", brokerageId).eq("contact_id", contact.id)
      .eq("source", "ai_callback").eq("status", "pending").limit(20),
  ])
  if (actRes.error || showRes.error || cbRes.error) {
    return { ok: false, error: `touch / appointment / callback read refused: ${(actRes.error ?? showRes.error ?? cbRes.error)?.message}` }
  }
  const touch = contactTouchSignals({ activities: actRes.data ?? [], showings: showRes.data ?? [], callbackTasks: cbRes.data ?? [] }, now)
  const nurtureUntil = ((lineage ?? []) as Array<{ long_term_nurture_until: string | null }>)
    .map((l) => l.long_term_nurture_until).filter((v): v is string => !!v).sort().pop() ?? null
  const deadEnds = deadEndsFromLeadSources({
    isaOutcomes: isaRes.data ?? [],
    callOutcomes: callRes.data ?? [],
    qualificationSummary: contact.qualification_summary ?? null,
    longTermNurtureUntil: nurtureUntil,
    subject: "contact",
  })
  if (contact.ai_outreach_paused === true) deadEnds.push({ outcome: "paused", at: null, source: "contacts.ai_outreach_paused" })

  // Wave 102 (102B): the RELATIONSHIP GRAPH — household (evidence) and represented_by. A contact
  // represented by an OUTSIDE agent is another brokerage's client: an always-terminal
  // already_represented dead end (reasonsNotToAct blocks it whatever the settings say). A refused
  // read fails closed like the reads above; "no graph yet" (m698 unapplied) is an empty graph.
  const { neighbors: graphNeighbors, household: graphHousehold, representedByOutsideAgent } = await import("@/lib/kernel/relationship-graph")
  const [repRes, hhRes] = await Promise.all([
    graphNeighbors(supabase, { brokerageId, entity: { type: "contact", id: contact.id }, types: ["represented_by"], direction: "out" }),
    graphHousehold(supabase, { brokerageId, contactId: contact.id }),
  ])
  if (!repRes.ok || !hhRes.ok) return { ok: false, error: `relationship graph read refused: ${repRes.error ?? hhRes.error}` }
  const outsideRep = representedByOutsideAgent(repRes.edges, contact.id)
  if (outsideRep) {
    const at = Number.isFinite(Date.parse(outsideRep.evidence?.observed_at ?? "")) ? new Date(outsideRep.evidence.observed_at) : null
    deadEnds.push({ outcome: "already_represented", at, source: "relationship_edges.represented_by" })
  }
  const householdContactIds = hhRes.members.map((m) => m.contactId)

  const resolution = await resolveLeadSettingsResolution({ brokerageId })
  // An unreadable policy narrows to the DEFAULT suppressions — the always-terminal dead ends
  // (opt-out, represented) block regardless, so the fallback can only be stricter-or-equal.
  const suppressOnOutcomes = resolution.status === "unreadable"
    ? DEFAULT_AISA_SETTINGS.suppress_on_outcomes
    : (resolution.settings.suppress_on_outcomes ?? DEFAULT_AISA_SETTINGS.suppress_on_outcomes)

  // Wave 143 (143E): the tenant's follow-up guardrails ride the context so the fatigue floor / agent-handling window /
  // send window are THE TENANT'S (legal floor intact). A refused read keeps the platform defaults — same limits as before.
  const followup = await loadFollowupPolicy(supabase, brokerageId)

  const { buildBehavioralIntentSummary } = await import("@/lib/lead-intelligence/behavioral-summary")
  const { loadContactMemoryForPrompt, currentMemoryFacts } = await import("@/lib/kernel/conversation-memory")
  const [summary, memory] = await Promise.all([
    buildBehavioralIntentSummary(contact.id, brokerageId, supabase, { now }),
    input.preloaded && "memory" in input.preloaded
      ? Promise.resolve(input.preloaded.memory ?? null)
      : loadContactMemoryForPrompt({ contactId: contact.id, brokerageId, client: supabase, now }),
  ])
  const lastAny = contact.last_contacted_at && Number.isFinite(Date.parse(contact.last_contacted_at)) ? new Date(contact.last_contacted_at) : null
  return {
    ok: true,
    context: {
      intent: summary.decayedIntent.independentSources > 0 ? summary.decayedIntent : undefined,
      outreachPaused: contact.ai_outreach_paused === true,
      lastAnyTouchAt: input.humanInitiated ? null : lastAny,
      // AUTONOMOUS runs only, like fatigue: a human who asks for the touch is never told "an agent is
      // handling it" / "wait for the showing" / "wait for the callback" by their own desk's work.
      lastAgentTouchAt: input.humanInitiated ? null : touch.lastAgentTouchAt,
      appointmentAt: input.humanInitiated ? null : touch.appointmentAt,
      callbackRequested: input.humanInitiated ? false : touch.callbackRequested,
      callbackDueAt: input.humanInitiated ? null : touch.callbackDueAt,
      deadEnds,
      suppressOnOutcomes,
      memoryFacts: memory ? currentMemoryFacts(memory.spine, now) : [],
      householdContactIds,
      guardrails: followup.policy.guardrails,
    },
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// THE SCHEDULER FOR TOUCHES 2..N — async
// ─────────────────────────────────────────────────────────────────────────────

export interface AdvanceLeadPlansResult {
  /** ISA-owned, unconverted, unassigned leads the sweep looked at. */
  examined: number
  /** Leads where the plan said a step was due and the producer was re-armed. */
  advanced: number
  /** Leads with nothing due, and WHY — the denominator's other half. */
  skipped: Array<{ leadId: string; code: LeadTouchPlanCode; reason: string }>
  warnings: string[]
}

/**
 * advanceLeadActionPlans — the scheduler nothing was.
 *
 * /api/cron/speed-to-lead selects `first_touched_at IS NULL` inside a 24-hour
 * window, so it fires the FIRST touch and then never sees that lead again. That
 * is the whole reason `max_touches_lead` and `touch_interval_days` had no reader:
 * there was never a second touch for them to govern.
 *
 * This adds NO producer. When the plan says a step is due it publishes the
 * EXISTING `asset_manager:lead_creative_handoff` signal, which is what already
 * commissions the persona intro reel (compliance-first, through the Director) and
 * stages the persona postcard. `publishManagerSignal` dedupes on an open signal
 * for the same entity, so re-arming is idempotent by construction.
 */
export async function advanceLeadActionPlans(input: {
  brokerageId: string
  leadId?: string | null
  limit?: number
  now?: Date
  supabase?: any
}): Promise<AdvanceLeadPlansResult> {
  const out: AdvanceLeadPlansResult = { examined: 0, advanced: 0, skipped: [], warnings: [] }

  if (!input.brokerageId) {
    out.warnings.push("advanceLeadActionPlans requires a brokerageId — refusing an un-scoped service-client read")
    return out
  }

  const supabase = input.supabase ?? (await import("@/lib/supabase/service")).createServiceClient()
  const now = input.now ?? new Date()
  const limit = Math.max(1, Math.min(input.limit ?? 50, 200))

  const resolution = await resolveLeadSettingsResolution({ brokerageId: input.brokerageId })
  const settings = resolutionSettings(resolution)

  // An unreadable policy does not schedule new outreach either. Advancing a plan
  // is not itself a send, but it COMMISSIONS one — and doing that against a policy
  // we could not read is the same failure one hop earlier.
  if (resolution.status === "unreadable") {
    out.warnings.push(`ISA settings unreadable (${resolution.detail}) — no lead plan advanced this sweep`)
    return out
  }
  if (settings.enabled === false) {
    out.warnings.push("AI ISA master switch is OFF for this owner — no lead plan advanced")
    return out
  }

  // The population: ISA-owned, unconverted, unassigned leads that have HAD a first
  // touch (the plan starts at step 2 — step 1 is speed-to-lead's, and duplicating
  // it is how a lead gets two hellos).
  const { excludeConvertedLeads } = await import("@/lib/contact-promotion/conversion-finality")
  let q = supabase
    .from("leads")
    .select(
      "id, brokerage_id, first_touched_at, first_touch_channel, lifecycle_state, is_active, agent_id, contact_id, " +
      "ai_outreach_paused, dnc_status, email, email_verified, email_opt_out, direct_mail_opt_out, " +
      "mailing_address, mailing_address_verified, mailing_city, mailing_state, mailing_zip, enrichment_profile, " +
      "duplicate_of_lead_id, duplicate_of_contact_id, qualification_summary, long_term_nurture_until, timeline",
    )
    .eq("brokerage_id", input.brokerageId)
    .eq("ai_isa_owner", true)
    .eq("is_active", true)
    .not("first_touched_at", "is", null)
    .is("agent_id", null)
    .or(LEAD_NOT_REJECTED_FILTER) // a rejected lead is closed: no next touch
    .limit(limit)
  if (input.leadId) q = q.eq("id", input.leadId)

  const { data: leads, error: leadsError } = await excludeConvertedLeads(q)
  if (leadsError) {
    out.warnings.push(`leads read refused (${leadsError.message}) — NO plan advanced this sweep`)
    return out
  }

  // NEGATIVE INTELLIGENCE (wave 98, 98C) — the dead ends already recorded for this page of leads, in
  // TWO batched reads (not one per lead). A refused read stops the sweep: "nobody checked whether this
  // person said no" must never render as "they never said no" (§4 fail closed).
  const pageIds = ((leads ?? []) as Array<{ id: string }>).map((l) => l.id)
  const isaOutcomesByLead = new Map<string, Array<{ outcome: string | null; created_at: string | null }>>()
  const callOutcomesByLead = new Map<string, Array<{ outcome: string | null; created_at: string | null }>>()
  if (pageIds.length > 0) {
    const [isaRes, callRes] = await Promise.all([
      supabase.from("ai_isa_activities").select("lead_id, outcome, created_at")
        .eq("brokerage_id", input.brokerageId).eq("activity_type", "outcome_recorded").in("lead_id", pageIds)
        .not("outcome", "is", null).order("created_at", { ascending: false }).limit(1000),
      supabase.from("voice_calls").select("lead_id, outcome, created_at")
        .eq("brokerage_id", input.brokerageId).in("lead_id", pageIds)
        .not("outcome", "is", null).order("created_at", { ascending: false }).limit(1000),
    ])
    if (isaRes.error || callRes.error) {
      out.warnings.push(`dead-end outcome read refused (${(isaRes.error ?? callRes.error)?.message}) — NO plan advanced this sweep`)
      return out
    }
    for (const r of (isaRes.data ?? []) as Array<{ lead_id: string; outcome: string | null; created_at: string | null }>) {
      const a = isaOutcomesByLead.get(r.lead_id) ?? []; a.push(r); isaOutcomesByLead.set(r.lead_id, a)
    }
    for (const r of (callRes.data ?? []) as Array<{ lead_id: string; outcome: string | null; created_at: string | null }>) {
      const a = callOutcomesByLead.get(r.lead_id) ?? []; a.push(r); callOutcomesByLead.set(r.lead_id, a)
    }
  }

  const { cohortFromEnrichment } = await import("./adaptive-reengagement")
  const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
  const { buildLeadDecayedIntent } = await import("@/lib/lead-intelligence/behavioral-summary")
  const { recordNonAction } = await import("@/lib/kernel/action-ledger")

  for (const lead of (leads ?? []) as Array<Record<string, any>>) {
    out.examined++
    const leadId = lead.id as string

    // TOMBSTONE (lane 97B): `ai_outreach_paused || dnc_status` used to skip the lead
    // outright here. DNC is a PHONE registry; the ruling is "non-consenting leads get
    // email + direct mail only", and a lead plan never rides anything else — so DNC
    // now NARROWS (recorded as channel_restricted_no_consent) and the pause is a
    // blocking reason-not-to-act. Survivor: planNextLeadTouch's context (this file).

    // Touches DELIVERED, from the ISA's own record of truth.
    const { count: touchCount, error: touchError } = await supabase
      .from("isa_outreach_log")
      .select("id", { count: "exact", head: true })
      .eq("lead_id", leadId)
      .eq("brokerage_id", input.brokerageId)
    if (touchError) {
      out.skipped.push({ leadId, code: "blocked_lifecycle", reason: `isa_outreach_log count refused (${touchError.message}) — not advancing on an unknown touch count` })
      continue
    }

    const { data: lastTouch, error: lastTouchError } = await supabase
      .from("isa_outreach_log")
      .select("channel, created_at")
      .eq("lead_id", leadId)
      .eq("brokerage_id", input.brokerageId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (lastTouchError) {
      out.skipped.push({ leadId, code: "blocked_lifecycle", reason: `isa_outreach_log read refused (${lastTouchError.message})` })
      continue
    }

    // WAVE 153 (153F, row 86): the lead's OWN newest activity — its last reply on the lead door. An unreadable history only withholds
    // the early step (said in the warnings); the plan then decides on the interval exactly as before.
    const { data: lastIn, error: lastInError } = await supabase
      .from("lead_conversation_history")
      .select("occurred_at")
      .eq("brokerage_id", input.brokerageId)
      .eq("lead_id", leadId)
      .eq("direction", "inbound")
      .order("occurred_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (lastInError) out.warnings.push(`lead ${leadId}: its conversation history could not be read (${lastInError.message}) — no early step on fresh activity this sweep`)
    const lastLeadActivityAt = !lastInError && lastIn?.occurred_at ? new Date(lastIn.occurred_at as string) : null

    // What the producers have ALREADY staged for this lead — so the plan never
    // asks for a second copy of a touch that is already waiting on a human.
    const { data: staged, error: stagedError } = await supabase
      .from("agent_client_messages")
      .select("channel, status, sent_at")
      .eq("brokerage_id", input.brokerageId)
      .eq("recipient_lead_id", leadId)
      .in("status", ["proposed", "approved", "sent"])
    if (stagedError) {
      out.skipped.push({ leadId, code: "blocked_lifecycle", reason: `agent_client_messages read refused (${stagedError.message})` })
      continue
    }

    // A staged EMAIL row could be the video email or a plain one; the reel's own
    // presence is what distinguishes them, so both are marked and the plan simply
    // has nothing email-shaped left to ask for.
    const stagedChannels: LeadPlanChannel[] = []
    for (const s of (staged ?? []) as Array<{ channel: string }>) {
      if (s.channel === "direct_mail") stagedChannels.push("direct_mail")
      else if (s.channel === "email") { stagedChannels.push("email"); stagedChannels.push("video_email") }
    }
    // Step 1 already went out — speed-to-lead stamped first_touched_at for it.
    if (lead.first_touched_at) stagedChannels.push("email")
    // FATIGUE SCOPE (lane 97B): the newest SENT touch from any producer, not only the ISA log.
    const sentTimes = ((staged ?? []) as Array<{ sent_at?: string | null }>)
      .map((r) => (r.sent_at ? new Date(r.sent_at).getTime() : NaN)).filter((t) => Number.isFinite(t))
    const lastSentAt = sentTimes.length > 0 ? new Date(Math.max(...sentTimes)) : null

    // THE REEL IS KEYED INSIDE THE JSONB, NOT IN A COLUMN. `ai_video_projects`
    // has NO `lead_id` column (live information_schema, 2026-08-25) — the lead
    // reel play stamps `video_metadata.audience='lead'` + `video_metadata.lead_id`
    // so the completion publisher can route it 1:1 instead of broadcasting it.
    // Querying a `lead_id` COLUMN here would have been a 42703 on every sweep, and
    // an unchecked one would have read as "this lead has no reel", forever.
    const { count: reelCount, error: reelError } = await supabase
      .from("ai_video_projects")
      .select("id", { count: "exact", head: true })
      .eq("brokerage_id", input.brokerageId)
      .eq("video_metadata->>lead_id", leadId)
    if (reelError) {
      out.warnings.push(`ai_video_projects count refused for lead ${leadId} (${reelError.message}) — treating the reel as absent`)
    }

    const planInput: PlanNextLeadTouchInput = {
      now,
      settings,
      touchesSoFar: touchCount ?? 0,
      lastTouchAt: lastTouch?.created_at ? new Date(lastTouch.created_at as string) : (lead.first_touched_at ? new Date(lead.first_touched_at as string) : null),
      lastChannel: (lastTouch?.channel as string | null) ?? (lead.first_touch_channel as string | null) ?? null,
      channelsAlreadyStaged: stagedChannels,
      emailUsable: !!(lead.email && lead.email_verified === true && lead.email_opt_out !== true),
      mailingVerified: !!(
        lead.mailing_address_verified === true &&
        lead.mailing_address && lead.mailing_city && lead.mailing_state && lead.mailing_zip &&
        lead.direct_mail_opt_out !== true
      ),
      reelReady: (reelCount ?? 0) > 0,
      lifecycleState: (lead.lifecycle_state as string | null) ?? null,
      cohort: cohortFromEnrichment(lead.enrichment_profile as { age?: number | null; age_range?: string | null } | null),
      lastLeadActivityAt,
      context: {
        duplicateOf: (lead.duplicate_of_lead_id as string | null) ?? (lead.duplicate_of_contact_id as string | null) ?? null,
        outreachPaused: lead.ai_outreach_paused === true,
        dncOrNoConsent: true, // a lead is pre-consent by definition; dnc_status only confirms it
        lastAnyTouchAt: lastSentAt,
        deadEnds: deadEndsFromLeadSources({
          isaOutcomes: isaOutcomesByLead.get(leadId),
          callOutcomes: callOutcomesByLead.get(leadId),
          qualificationSummary: (lead.qualification_summary as string | null) ?? null,
          longTermNurtureUntil: (lead.long_term_nurture_until as string | null) ?? null,
        }),
        suppressOnOutcomes: settings.suppress_on_outcomes,
        // LANE 98B: the decayed intent of an UNCONVERTED lead, from its lead-keyed rows
        // (lib/lead-intelligence/behavioral-summary.ts buildLeadDecayedIntent). Null → omitted,
        // and the plan decides on cadence alone exactly as before.
        intent: (await buildLeadDecayedIntent(supabase, input.brokerageId, { id: leadId, timeline: (lead.timeline as string | null) ?? null }, now)) ?? undefined,
      },
    }
    const plan = planNextLeadTouch(planInput)

    // NBA → LEDGER (lane 98B): a wait / do_nothing verdict is an action too — recorded on
    // agent_action_ledger with its reason code and every reason-not-to-act, once per lead per
    // verdict per UTC day (the sweep re-runs; the idempotency key holds it to one row).
    // Wave 101 (101B): + the compact planner input (detail.decision_input) the replay harness re-runs.
    // Wave 102 (102C): EVERY verdict is a decision row — the acting ones (send_touch / convert) too,
    // with the same snapshot; the send below is its own 'executed' row (decisionRecordFor).
    const decisionRow = decisionRecordFor(plan, { brokerageId: input.brokerageId, leadId, now }, decisionInputSnapshot({ subject: "lead", plan: planInput }))
    {
      const rec = await recordNonAction(decisionRow, { client: supabase })
      if (!rec.recorded && rec.error) out.warnings.push(`lead ${leadId}: ${decisionRow.decision} not ledgered — ${rec.error}`)
    }

    if (plan.code !== "due" || !plan.step) {
      out.skipped.push({ leadId, code: plan.code, reason: plan.reason })
      continue
    }

    // RE-ARM THE EXISTING PRODUCER. Nothing new is authored here: the handoff is
    // what commissions the compliance-first reel and stages the persona postcard,
    // and it dedupes on its own open signal.
    const pub = await publishManagerSignal({
      brokerageId: input.brokerageId,
      fromManager: "ai_isa",
      toManager: "asset_manager",
      signalType: "lead_creative_handoff",
      message: `Lead action plan step ${plan.step.order} (${plan.step.channel}) is due — build the persona creative for this lead.`,
      entityType: "lead",
      entityId: leadId,
      payload: { lead_action_plan_step: plan.step.order, plan_channel: plan.step.channel },
    }, supabase)

    if (pub.ok) out.advanced++
    else out.warnings.push(`lead ${leadId}: could not publish lead_creative_handoff — ${pub.reason ?? "unknown"}`)
  }

  return out
}

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 106 (lane 106B) — THE NEXT BEST EXPERIENCE: THE ADAPTIVE CUSTOMER JOURNEY
// ═════════════════════════════════════════════════════════════════════════════
// OWNER (2026-10-06): not "every buyer gets Sequence #4". PERSON + OPPORTUNITY +
// BEHAVIOR + MEMORY + TRANSACTION STATE + EDUCATION STATE + FATIGUE + POLICY =
// NEXT BEST EXPERIENCE; the experiences are communication, education, video,
// properties, appointment, agent intervention, market update, portal task,
// document explanation, nothing/wait; AI ISA + Shopping Agent + Listing Concierge +
// Asset Manager + Campaign Manager + Deal Coordinator together.
//
// THIS IS THE SAME NBA, ONE RUNG UP — not a second planner. decideNextAction above
// answers "may the ISA touch this person now, and why not" (the WHETHER). The
// experience planner takes that verdict as its first input and answers the WHAT:
// which KIND of experience serves this person next, ranked, with the manager that
// executes it. Every slice reaches it through the reader that already owns it:
//   PERSON ........ the contact row (CONTACT_CONTEXT_COLUMNS, lib/kernel/mission-context.ts)
//   OPPORTUNITY ... loadContactNbaContext (dead ends, agent touch, appointment, callback, household)
//   BEHAVIOR ...... decayed intent (buildBehavioralIntentSummary, inside the NBA context) +
//                   marketing_campaign_touchpoints (the campaign bridge's rows) + the portal's
//                   education views (lifecycle_events PORTAL_EDUCATION_VIEWED)
//   MEMORY ........ loadContactMemoryForPrompt → currentMemoryFacts (inside the NBA context)
//   TRANSACTION ... transactions (contact_id / buyer_contact_id) + transaction_milestones
//                   (the milestone-service's rows; is_client_visible is the portal task)
//   EDUCATION ..... learning_assignments keyed by contact_id (lib/kernel/education.ts) +
//                   learning_modules (milestone_key ties a lesson to the deal's stage)
//   FATIGUE ....... buyer_fatigue_scores.risk_level (the one calculator, contact scope — read
//                   as lib/kernel/deconflict reads it) + the NBA's 48h fatigue window
//   POLICY ........ resolveLeadSettingsResolution (contact_allowed_channels, auto-send) +
//                   the compliance hard flag the caller already evaluated
// The planner is PURE and DETERMINISTIC — no model call inside it ("use expensive
// reasoning only when expected value justifies it"). WAVE 143 (143E; owner: "managers check
// intent and determine the proper follow-up … AI always listening"): it is now the CANDIDATE
// SET and the HARD VERDICTS — `locked` marks a choice fixed by a compliance flag, a blocking
// NBA verdict or high fatigue — and lib/ai-isa/followup-arbiter.ts has the model pick the best
// of the PERMITTED candidates (and a bounded wait) with its rationale on the ledger row; an
// invalid / unavailable / over-budget answer keeps THIS planner's verdict. The planner's scores
// stay what they were: a ranking the arbiter is shown, not a schedule. SEQUENCES STAY THE DELIVERY SURVIVOR: the planner chooses, the
// enroller / engageContact / the delegated manager delivers. FAIL CLOSED: an unreadable
// consent-bearing slice (the NBA context, the transaction) refuses the plan; an unreadable
// evidence slice (fatigue, education, behavior) is published as a blind spot beside it.

/**
 * THE ONE EXPERIENCE VOCABULARY (CLAUDE.md §6). A const, not a CHECK: it is written only
 * into agent_action_ledger.detail.experience (jsonb) and lifecycle_events.metadata — no column
 * carries it, so no m718 is owed. isExperienceKind is the reader-side guard.
 */
export const EXPERIENCE_KINDS = Object.freeze([
  "communication", "education", "video", "properties", "appointment",
  "agent_intervention", "market_update", "portal_task", "document_explanation",
  // WAVE 144 (lane 144Z — owner ruling 11: "message, education, human task, property review, REFERRAL TO A QUALIFIED
  // PROFESSIONAL"): its own kind, never a message that pretends to be advice. Executed by the ISA's introduction rail below
  // (prepareProfessionalIntroduction): ONE agent task carrying the brokerage's qualified bench — the client chooses (RESPA §8).
  "professional_referral",
  "wait",
] as const)
export type ExperienceKind = (typeof EXPERIENCE_KINDS)[number]
export function isExperienceKind(v: unknown): v is ExperienceKind {
  return typeof v === "string" && (EXPERIENCE_KINDS as readonly string[]).includes(v)
}

/** The six managers the owner named as executing the journey together. */
export type ExperienceExecutor = Extract<ManagerKey, "ai_isa" | "shopping_agent" | "listing_concierge" | "asset_manager" | "campaign_orchestrator" | "deal_coordinator">

export interface ExperienceExecution {
  manager: ExperienceExecutor
  /** The catalog capability the ISA delegates through (lib/kernel/manager-delegation.ts
   *  requestDelegation — owned by `manager` per CAPABILITY_MANAGER). null = the executor acts on
   *  its own rail (named in `rail`) and the planner only hands it the request. */
  capability: AppCapability | null
  rail: string
}

/** WHO EXECUTES EACH EXPERIENCE — the manager registry's own ownership, spelled once. */
export const EXPERIENCE_EXECUTORS: Readonly<Record<ExperienceKind, ExperienceExecution>> = Object.freeze({
  communication:        { manager: "ai_isa",               capability: null,                   rail: "campaign sequences (lib/campaign-sequences) / engageContact — the ISA delivers itself" },
  education:            { manager: "campaign_orchestrator", capability: "education_assign",     rail: "learning_assignments via education_assign (lib/kernel/education.ts assignResource)" },
  video:                { manager: "asset_manager",         capability: "content_repurpose",    rail: "lib/video/memory-video.ts offerMemoryVideo / lib/video/intro-video-reactor.ts dispatchAnniversaryVideo" },
  properties:           { manager: "shopping_agent",        capability: null,                   rail: "lib/property-alerts/alert-engine.ts (the shopping agent's own match rail)" },
  appointment:          { manager: "shopping_agent",        capability: "appointment_schedule", rail: "appointment_schedule" },
  agent_intervention:   { manager: "ai_isa",               capability: null,                   rail: "lib/ai-isa/callback-task.ts createCallbackTask (assigneeType 'agent') — a human decides" },
  market_update:        { manager: "listing_concierge",     capability: "cma_generate",         rail: "cma_generate (the seller's market update)" },
  portal_task:          { manager: "deal_coordinator",      capability: "transaction_advance",  rail: "transaction_milestones.is_client_visible (lib/transactions/milestone-service.ts)" },
  document_explanation: { manager: "deal_coordinator",      capability: null,                   rail: "lib/kernel/client-story-drafts.ts (the deal coordinator explains its own documents)" },
  // WAVE 144 (lane 144Z): the ISA executes it ITSELF (recordAndExecuteExperience → prepareProfessionalIntroduction) — it never
  // delegates a referral to an automated hand-off: a lender introduction is the consumer's choice, made through their agent.
  professional_referral: { manager: "ai_isa",              capability: null,                   rail: "prepareProfessionalIntroduction (this file) → ONE agent task (lib/ai-isa/followup-arbiter.ts routeToAgent) naming the brokerage's lender bench (vendors.category ∈ LENDER_BENCH_CATEGORIES, lib/kernel/lender-linkage.ts) — the agent offers, the client chooses, nothing is sent to a lender" },
  wait:                 { manager: "ai_isa",               capability: null,                   rail: "nothing — the decision row is the act" },
})

export interface NextBestExperienceInput {
  now: Date
  subject: "lead" | "contact"
  /** OPPORTUNITY + BEHAVIOR(intent) + MEMORY + FATIGUE(touch window) — loadContactNbaContext's context. */
  nba: NextBestActionContext
  person: { contactType: string | null; persona: string | null; hasAssignedAgent: boolean; stage?: string | null; tags?: readonly string[] | null }
  behavior: { touchpoints7d: number; lastTouchpointChannel: string | null; portalEducationViews: number }
  transaction: { id: string; stage: string | null; status: string | null; nextMilestone: { name: string; type: string | null; targetDate: string | null; clientVisible: boolean } | null } | null
  education: { open: number; completed: number; nextModule: { id: string; title: string | null; milestoneKey: string | null } | null } | null
  fatigue: { riskLevel: string | null }
  policy: {
    /** A HARD fair-housing / compliance flag the caller already holds (evaluateOutbound's hard verdict,
     *  a compliance hold on the person). Warnings pass through (§5); only a hard flag escalates. */
    complianceHardFlag: boolean
    allowedChannels: readonly string[]
    autoSendAllowed: boolean
    videoAllowed: boolean
  }
  /** Slices that could not be read (published, never silent). */
  blindSpots?: readonly string[]
  /** Wave 108G — LEARNED tuning promoted by the self-optimizing manager team (tenant policy optimization_tuning,
   *  lib/kernel/self-optimization.ts resolveOptimizationTuning): a bounded bias (±15) on an experience a slice ALREADY
   *  argued for. It never creates a candidate and never overrides the forced precedence (compliance / wait). */
  tuning?: { experienceBias?: Partial<Record<"education" | "properties", number>> }
}

export interface RankedExperience {
  kind: ExperienceKind
  score: number
  reasons: string[]
  manager: ExperienceExecutor
  capability: AppCapability | null
  dueAt: Date | null
  /** Wave 108: the manager the experience is ROUTED THROUGH (the requester of the executor's capability)
   *  when it is not the AI ISA — a LIFETIME contact's video goes through sphere_of_influence. */
  via?: ManagerKey
}

/** Wave 108 owner ruling: SPHERE OF INFLUENCE handles LIFETIME contacts — it requests their video. */
export const LIFETIME_EXPERIENCE_OWNER: ManagerKey = "sphere_of_influence"

export interface NextBestExperiencePlan {
  /** Wave 143 (143E): set when a HARD verdict (compliance flag, blocking NBA verdict, high / critical fatigue) fixed the
   *  choice — the follow-up arbiter (lib/ai-isa/followup-arbiter.ts) is never asked to second-guess it. */
  locked?: { kind: ExperienceKind; reason: string } | null
  chosen: RankedExperience
  ranked: RankedExperience[]
  /** The WHETHER verdict the WHAT was built on. */
  nba: LeadTouchPlan
  /** Which slices contributed a reason (the proof asserts each one can). */
  contributed: string[]
  blindSpots: string[]
  evidence: NbaEvidence[]
}

const ACTIVE_TX_STAGES: ReadonlySet<string> = new Set(["UNDER_CONTRACT", "INSPECTION", "APPRAISAL", "FINANCING_PENDING", "CLOSING_PREP"])
const ACTIVE_TX_STATUSES: ReadonlySet<string> = new Set(["under_contract", "pending", "clear_to_close"])
const DOCUMENT_MILESTONE = /disclosure|contract|addend|inspection|appraisal|title|loan|financ|document|closing|settlement|escrow/i
const FATIGUE_WAIT_LEVELS: ReadonlySet<string> = new Set(["high", "critical"])

/** PURE. The transaction is ACTIVE (a document / portal task can be owed) only inside the contract-to-close window. */
export function transactionIsActive(tx: NextBestExperienceInput["transaction"]): boolean {
  if (!tx) return false
  return (!!tx.stage && ACTIVE_TX_STAGES.has(tx.stage)) || (!!tx.status && ACTIVE_TX_STATUSES.has(tx.status))
}

/**
 * planNextBestExperience — PURE, DETERMINISTIC. Every slice adds a candidate with a reason; the
 * highest score is the chosen experience. Precedence that is not a score: a HARD compliance flag
 * is agent_intervention whatever else is true; a blocking NBA verdict (dead end, pause, agent
 * handling, appointment, the 48h fatigue window, quiet hours) or a high/critical fatigue score is
 * `wait` — nothing automated outranks "do not touch this person now".
 * @proofSeam exported so scripts/next-best-experience-guard.ts asserts every slice's contribution (and its control) on the pure function directly.
 */
export function planNextBestExperience(input: NextBestExperienceInput): NextBestExperiencePlan {
  const now = input.now
  const nba = planNextContactTouch({ now, context: input.nba })
  const cand = new Map<ExperienceKind, { score: number; reasons: string[]; dueAt: Date | null }>()
  const contributed = new Set<string>()
  const add = (kind: ExperienceKind, delta: number, reason: string, slice: string, dueAt: Date | null = null) => {
    const c = cand.get(kind) ?? { score: 0, reasons: [], dueAt: null }
    c.score += delta
    c.reasons.push(reason)
    if (dueAt && (!c.dueAt || dueAt < c.dueAt)) c.dueAt = dueAt
    cand.set(kind, c)
    contributed.add(slice)
  }

  // POLICY — the hard flag. A human decides; nothing automated is ranked above it.
  if (input.policy.complianceHardFlag) add("agent_intervention", 100, "hard fair-housing / compliance flag — a human decides the next touch", "policy")

  // OPPORTUNITY / FATIGUE (touch window) — the WHETHER. wait / do_nothing are not overridden.
  if (nba.action === "wait" || nba.action === "do_nothing") add("wait", 90, `NBA ${nba.reasonCode}: ${nba.reason}`, "opportunity", nba.dueAt)
  if (nba.action === "convert") add("appointment", 80, nba.reason, "opportunity")
  // FATIGUE — the calculator's contact-scope score. high / critical → wait (owner: fatigue → wait).
  if (input.fatigue.riskLevel && FATIGUE_WAIT_LEVELS.has(input.fatigue.riskLevel)) add("wait", 85, `fatigue risk ${input.fatigue.riskLevel} (buyer_fatigue_scores) — no new experience until it eases`, "fatigue")

  // TRANSACTION STATE — inside contract-to-close the deal's next pending milestone is the experience.
  const tx = input.transaction
  if (tx && transactionIsActive(tx)) {
    const m = tx.nextMilestone
    if (m && DOCUMENT_MILESTONE.test(`${m.name} ${m.type ?? ""}`)) {
      add("document_explanation", 70, `transaction ${tx.stage ?? tx.status} — next milestone "${m.name}"${m.targetDate ? ` due ${m.targetDate}` : ""} is a document the client will be asked to read`, "transaction", at(m.targetDate))
    } else if (m) {
      add("portal_task", 65, `transaction ${tx.stage ?? tx.status} — next milestone "${m.name}"${m.clientVisible ? " (client-visible)" : ""} is the client's next step`, "transaction", at(m.targetDate))
    } else {
      add("portal_task", 40, `transaction ${tx.stage ?? tx.status} with no pending milestone on the board — the portal needs its next step`, "transaction")
    }
  }

  // EDUCATION STATE — an open lesson (or one keyed to the deal's stage) beats a generic touch.
  const ed = input.education
  if (ed && ed.nextModule) {
    const stageMatch = !!ed.nextModule.milestoneKey && !!tx?.stage && ed.nextModule.milestoneKey.toUpperCase() === tx.stage.toUpperCase()
    add("education", stageMatch ? 72 : 60, `${ed.open} open lesson(s), ${ed.completed} completed — next "${ed.nextModule.title ?? ed.nextModule.id}"${stageMatch ? ` matches the deal stage ${tx?.stage}` : ""}`, "education")
  } else if (ed && ed.open === 0 && ed.completed > 0 && input.behavior.portalEducationViews > 0) {
    add("education", 35, `${ed.completed} lesson(s) completed and ${input.behavior.portalEducationViews} portal education view(s) — they read; offer the next lesson`, "education")
  }

  // BEHAVIOR — decayed intent + campaign touchpoints. Buyers with intent get properties, sellers a market update.
  const intent = input.nba.intent
  const type = (input.person.contactType ?? "").toLowerCase()
  const buyerish = type === "buyer" || type === "both"
  const sellerish = type === "seller" || type === "both"
  if (intent && intent.score >= 60 && intent.trend !== "falling") {
    if (buyerish && input.subject === "contact") add("properties", 55 + (input.behavior.touchpoints7d === 0 ? 5 : 0), `intent ${intent.score}/100 ${intent.trend}${input.behavior.touchpoints7d === 0 ? ", no campaign touch in 7d" : ""} — show matching properties`, "behavior")
    if (sellerish) add("market_update", 55, `intent ${intent.score}/100 ${intent.trend} — a market update on their home`, "behavior")
  }
  // Three campaign touches in a week cancel the default message entirely (30 − 30): the floor (wait) wins
  // unless another slice argues for a DIFFERENT kind of experience.
  if (input.behavior.touchpoints7d >= 3) add("communication", -30, `${input.behavior.touchpoints7d} campaign touchpoints in 7d — another message is the wrong experience`, "behavior")

  // PERSON — who they are to us.
  // WAVE 108: the LIFETIME test reads the contact-type survivor (LIFETIME_CONTACT_TYPES via
  // isLifetimeRelationshipType — tolerant of the retired 'lifetime' / 'past_client' spellings). The
  // literal pair that stood here matched only RETIRED spellings, so a canonical 'lifetime_customer'
  // never reached its memory video. The video is ROUTED THROUGH sphere_of_influence (see lifetimeVia).
  // MOVED PIN (wave 159, lane CV — owner §3, 2026-12-22): lane CT gave a tag-only SPHERE contact this memory / anniversary
  // video too. A sphere friend has no closing to remember and no home anniversary with us ("Sphere is not lifetime history"),
  // so the video is a PROVEN lifetime customer's (the TYPE); person.tags is still handed over and changes nothing here.
  if (isLifetimeRelationshipType(type, input.person.tags)) add("video", 45, `${type} — a lifetime customer (closed business on file): a memory / anniversary moment the Sphere Manager owns, not a nurture message`, "person")
  // A SPHERE MEMBER (the Sphere Manager looks after them; no completed business on file) keeps relationship-specific support:
  // the agent's own personal touch, which a person chooses — never an automated nurture and never a lifetime memory (lane CV).
  else if (isSphereManaged(type, input.person.tags)) add("agent_intervention", 40, "a sphere relationship (no completed business on file — not a lifetime customer): the agent's own personal touch, chosen by a person, not an automated nurture", "person")
  if (!input.person.hasAssignedAgent && input.subject === "contact") add("agent_intervention", 20, "no assigned agent — an experience needs an owner", "person")

  // MEMORY — what they told us (current facts only).
  for (const f of input.nba.memoryFacts ?? []) {
    if (f.key === "channel_preference" && /video/i.test(f.value)) add("video", 15, `memory: prefers video (${f.value})`, "memory")
    if (f.key === "timeline" && /^1-3|1 ?- ?3|asap|now/i.test(f.value)) { if (buyerish) add("properties", 10, `memory: timeline ${f.value}`, "memory"); if (sellerish) add("market_update", 10, `memory: timeline ${f.value}`, "memory") }
    if (f.key === "price_expectation" && buyerish) add("properties", 5, `memory: price expectation ${f.value}`, "memory")
  }

  // POLICY — what the brokerage allows shapes what can be chosen.
  if (!input.policy.videoAllowed && cand.has("video")) add("video", -100, "video not permitted by policy / opt-out", "policy")
  if (input.policy.autoSendAllowed && input.policy.allowedChannels.length > 0) add("communication", 30, `default — a personalised touch on ${input.policy.allowedChannels.join("/")} (the sequence stays the delivery survivor)`, "policy")
  else add("communication", 10, "no auto-send / no permitted channel — a communication would stage for a human", "policy")
  if (input.fatigue.riskLevel === "moderate") { for (const k of ["communication", "market_update", "video"] as const) if (cand.has(k)) add(k, -10, "fatigue moderate — tempered", "fatigue") }

  // LEARNED — the manager team's promoted bias (education_intervention / property_recommendation classes), clamped,
  // only on a kind another slice already proposed (a bias never invents an experience).
  for (const [k, raw] of Object.entries(input.tuning?.experienceBias ?? {}) as Array<["education" | "properties", number | undefined]>) {
    const b = typeof raw === "number" && Number.isFinite(raw) ? Math.max(-15, Math.min(15, Math.round(raw))) : 0
    if (b !== 0 && cand.has(k)) add(k, b, `learned bias ${b > 0 ? "+" : ""}${b} (optimization_tuning — promoted team optimization)`, "learned")
  }

  // The floor: nothing argues for acting.
  if (!cand.has("wait")) add("wait", 5, "nothing else argues for an experience", "floor")

  const order = (k: ExperienceKind) => EXPERIENCE_KINDS.indexOf(k)
  const ranked: RankedExperience[] = [...cand.entries()]
    .map(([kind, c]) => ({ kind, score: c.score, reasons: c.reasons, manager: EXPERIENCE_EXECUTORS[kind].manager, capability: EXPERIENCE_EXECUTORS[kind].capability, dueAt: c.dueAt, ...(kind === "video" && isLifetimeRelationshipType(type, input.person.tags) ? { via: LIFETIME_EXPERIENCE_OWNER } : {}) }))
    .sort((a, b) => b.score - a.score || order(a.kind) - order(b.kind))
  // Precedence that is not a score (see the doc comment).
  const forced: ExperienceKind | null = input.policy.complianceHardFlag ? "agent_intervention"
    : (nba.action === "wait" || nba.action === "do_nothing" || (input.fatigue.riskLevel && FATIGUE_WAIT_LEVELS.has(input.fatigue.riskLevel))) ? "wait"
    : null
  const chosen = (forced ? ranked.find((r) => r.kind === forced) : null) ?? ranked[0]
  const lockedReason = input.policy.complianceHardFlag ? "a hard fair-housing / compliance flag — a human decides"
    : (nba.action === "wait" || nba.action === "do_nothing") ? `NBA ${nba.reasonCode}: ${nba.reason}`
    : (input.fatigue.riskLevel && FATIGUE_WAIT_LEVELS.has(input.fatigue.riskLevel)) ? `fatigue risk ${input.fatigue.riskLevel}`
    : null
  const locked = forced && lockedReason ? { kind: forced, reason: lockedReason } : null
  return { locked, chosen, ranked, nba, contributed: [...contributed], blindSpots: [...(input.blindSpots ?? [])], evidence: nba.evidence }
}

/**
 * PURE. What a CONTACT (portal / client surface) may see of a plan: the kind and when — never
 * the reasons (they name intent scores, fatigue, dead ends), never a manager, never anything
 * financial (CLAUDE.md §5: contacts see no financials). @proofSeam exported so the proof asserts it.
 */
export function contactFacingExperience(plan: NextBestExperiencePlan): { experience: ExperienceKind; dueAt: string | null } {
  return { experience: plan.chosen.kind, dueAt: plan.chosen.dueAt ? plan.chosen.dueAt.toISOString() : null }
}

/** The keys a plan must never carry (the proof's positive control also uses it). */
export const FINANCIAL_KEY_PATTERN = /commission|cost|margin|usd|cents|revenue|payout/i

/** The ledger reason code of a chosen experience (the m693 vocabulary, lib/kernel/action-ledger.ts). */
export function experienceReasonCode(kind: ExperienceKind): "WAIT_COOLDOWN" | "TRANSACTION_MILESTONE" | "BUYER_PROPERTY_MATCH" | "HUMAN_REQUESTED" | "COMPLIANCE_NOTICE" | "NURTURE_TOUCH" {
  switch (kind) {
    case "wait": return "WAIT_COOLDOWN"
    case "portal_task": case "document_explanation": return "TRANSACTION_MILESTONE"
    case "properties": return "BUYER_PROPERTY_MATCH"
    case "agent_intervention": return "COMPLIANCE_NOTICE"
    default: return "NURTURE_TOUCH"
  }
}

// ─── THE LOADER — every slice through its survivor reader ─────────────────────────────────────

export type NextBestExperienceInputsResult =
  | { ok: true; input: NextBestExperienceInput }
  | { ok: false; error: string }

export interface ExperienceContactRow extends ContactNbaRow {
  contact_type?: string | null
  contact_persona?: string | null
  agent_id?: string | null
  buyer_stage?: string | null
  video_opt_out?: boolean | null; tags?: readonly string[] | null // m1361: the 'sphere' relationship is a TAG
}

/** The contact columns the loader needs (the enroller reads them itself; engage-contact already holds them). */
export const EXPERIENCE_CONTACT_COLUMNS = "id, ai_outreach_paused, qualification_summary, last_contacted_at, contact_type, contact_persona, agent_id, buyer_stage, video_opt_out, tags"

export async function loadNextBestExperienceInputs(
  supabase: any,
  args: {
    brokerageId: string
    contact: ExperienceContactRow
    humanInitiated: boolean
    now: Date
    /** The caller already evaluated the hard compliance flag (evaluateOutbound / a hold). Default false — the send-time gate still runs. */
    complianceHardFlag?: boolean
    preloaded?: { nba?: NextBestActionContext | null; memory?: import("@/lib/kernel/conversation-memory").ContactMemoryForPrompt | null }
  },
): Promise<NextBestExperienceInputsResult> {
  const { brokerageId, contact, now } = args
  const blindSpots: string[] = []
  const msg = (e: unknown) => (e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e))

  // OPPORTUNITY / MEMORY / INTENT — fail closed (consent-bearing).
  const nbaRes = args.preloaded?.nba
    ? { ok: true as const, context: args.preloaded.nba }
    : await loadContactNbaContext(supabase, { brokerageId, contact, humanInitiated: args.humanInitiated, now, ...(args.preloaded && "memory" in args.preloaded ? { preloaded: { memory: args.preloaded.memory ?? null } } : {}) })
  if (!nbaRes.ok) return { ok: false, error: nbaRes.error }

  // TRANSACTION STATE — fail closed (a document explanation on the wrong deal is a wrong experience).
  const txRes = await supabase.from("transactions").select("id, stage, status")
    .eq("brokerage_id", brokerageId).or(`contact_id.eq.${contact.id},buyer_contact_id.eq.${contact.id}`)
    .is("deleted_at", null).not("stage", "in", "(CLOSED,LOST)")
    .order("created_at", { ascending: false }).limit(1)
  if (txRes.error) return { ok: false, error: `transactions read refused: ${msg(txRes.error)}` }
  const txRow = ((txRes.data ?? []) as Array<{ id: string; stage: string | null; status: string | null }>)[0] ?? null
  let transaction: NextBestExperienceInput["transaction"] = null
  if (txRow) {
    const msRes = await supabase.from("transaction_milestones").select("milestone_name, milestone_type, status, target_date, is_client_visible")
      .eq("brokerage_id", brokerageId).eq("transaction_id", txRow.id).eq("status", "pending")
      .order("target_date", { ascending: true }).limit(10)
    if (msRes.error) return { ok: false, error: `transaction_milestones read refused: ${msg(msRes.error)}` }
    const rows = (msRes.data ?? []) as Array<{ milestone_name: string; milestone_type: string | null; target_date: string | null; is_client_visible: boolean | null }>
    const m = rows.find((r) => r.is_client_visible) ?? rows[0] ?? null
    transaction = { id: txRow.id, stage: txRow.stage, status: txRow.status, nextMilestone: m ? { name: m.milestone_name, type: m.milestone_type, targetDate: m.target_date, clientVisible: !!m.is_client_visible } : null }
  }

  // EDUCATION STATE — evidence (blind spot on refusal).
  let education: NextBestExperienceInput["education"] = null
  const laRes = await supabase.from("learning_assignments").select("module_id, status, completed_at, created_at")
    .eq("brokerage_id", brokerageId).eq("contact_id", contact.id).order("created_at", { ascending: false }).limit(50)
  if (laRes.error) blindSpots.push(`education: learning_assignments read refused — ${msg(laRes.error)}`)
  else {
    const rows = (laRes.data ?? []) as Array<{ module_id: string; status: string | null }>
    const open = rows.filter((r) => r.status === "open" || r.status === "viewed")
    const completed = rows.filter((r) => r.status === "completed").length
    let nextModule: NonNullable<NextBestExperienceInput["education"]>["nextModule"] = null
    if (open[0]) {
      const modRes = await supabase.from("learning_modules").select("id, title, milestone_key").eq("id", open[0].module_id).limit(1).maybeSingle()
      if (modRes.error) blindSpots.push(`education: learning_modules read refused — ${msg(modRes.error)}`)
      const mod = (modRes.data ?? null) as { id: string; title: string | null; milestone_key: string | null } | null
      nextModule = { id: open[0].module_id, title: mod?.title ?? null, milestoneKey: mod?.milestone_key ?? null }
    }
    education = { open: open.length, completed, nextModule }
  }

  // FATIGUE — the calculator's row (contact scope); evidence.
  let riskLevel: string | null = null
  const ftRes = await supabase.from("buyer_fatigue_scores").select("risk_level").eq("brokerage_id", brokerageId).eq("contact_id", contact.id).maybeSingle()
  if (ftRes.error) blindSpots.push(`fatigue: buyer_fatigue_scores read refused — ${msg(ftRes.error)}`)
  else riskLevel = (ftRes.data as { risk_level?: string | null } | null)?.risk_level ?? null

  // BEHAVIOR — campaign touchpoints (7d) + portal education views (30d); evidence.
  const since7 = new Date(now.getTime() - 7 * 86_400_000).toISOString()
  const since30 = new Date(now.getTime() - 30 * 86_400_000).toISOString()
  let touchpoints7d = 0, lastTouchpointChannel: string | null = null, portalEducationViews = 0
  const tpRes = await supabase.from("marketing_campaign_touchpoints").select("channel, created_at")
    .eq("brokerage_id", brokerageId).eq("contact_id", contact.id).gte("created_at", since7).order("created_at", { ascending: false }).limit(50)
  if (tpRes.error) blindSpots.push(`behavior: marketing_campaign_touchpoints read refused — ${msg(tpRes.error)}`)
  else { const rows = (tpRes.data ?? []) as Array<{ channel: string | null }>; touchpoints7d = rows.length; lastTouchpointChannel = rows[0]?.channel ?? null }
  const evRes = await supabase.from("lifecycle_events").select("id")
    .eq("brokerage_id", brokerageId).eq("entity_type", "contact").eq("entity_id", contact.id).eq("event_type", "portal_education_viewed").gte("created_at", since30).limit(50)
  if (evRes.error) blindSpots.push(`behavior: lifecycle_events read refused — ${msg(evRes.error)}`)
  else portalEducationViews = ((evRes.data ?? []) as unknown[]).length

  // POLICY — the tenant's ISA settings (the same resolver the NBA reads).
  const resolution = await resolveLeadSettingsResolution({ brokerageId })
  const settings = resolution.status === "unreadable" ? null : resolution.settings
  if (!settings) blindSpots.push("policy: ai_isa_settings unreadable — defaults applied (no auto-send)")
  const allowedChannels: readonly string[] = settings?.contact_allowed_channels ?? []
  const autoSendAllowed = !!settings && settings.require_broker_approval !== true

  // LEARNED TUNING (wave 108G) — the promoted optimization_tuning bias; a refused read tunes nothing (published).
  let tuning: NextBestExperienceInput["tuning"] = undefined
  const tsRes = await supabase.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
  if (tsRes.error) blindSpots.push(`learned: optimization_tuning unreadable — no learned bias (${msg(tsRes.error)})`)
  else {
    const { resolveOptimizationTuning } = await import("@/lib/kernel/self-optimization")
    const eb = resolveOptimizationTuning((tsRes.data as { settings?: unknown } | null)?.settings ?? null).experienceBias
    if (Object.keys(eb).length > 0) tuning = { experienceBias: eb }
  }

  return {
    ok: true,
    input: {
      now, subject: "contact", nba: nbaRes.context,
      person: { contactType: contact.contact_type ?? null, persona: contact.contact_persona ?? null, hasAssignedAgent: !!contact.agent_id, stage: contact.buyer_stage ?? null, tags: Array.isArray(contact.tags) ? contact.tags : null },
      behavior: { touchpoints7d, lastTouchpointChannel, portalEducationViews },
      transaction, education, fatigue: { riskLevel },
      policy: { complianceHardFlag: args.complianceHardFlag === true, allowedChannels, autoSendAllowed, videoAllowed: contact.video_opt_out !== true },
      blindSpots,
      tuning,
    },
  }
}

// ─── EVIDENCE + EXECUTION — withActionLedger + emitKernelEvent per chosen experience ───────────

/** A request the planner hands a delivery survivor (memory video, anniversary reel, portal task). */
export interface PlannerIssuedRequest {
  source: "next_best_experience"
  experience: ExperienceKind
  reasons: readonly string[]
  /** The agent_action_ledger row of the choice, when the ledger accepted it. */
  ledgerActionId?: string | null
}

export type ExperienceExecutionResult =
  | { mode: "delegated"; delegationId: string; manager: ExperienceExecutor; capability: AppCapability }
  | { mode: "caller"; manager: ExperienceExecutor; rail: string }
  | { mode: "none" }
  | { mode: "unexecuted"; manager: ExperienceExecutor; reason: string }

export interface ExperienceRecordDeps {
  /** WAVE 144 (lane 144Z): the professional-referral rail's seam (default prepareProfessionalIntroduction). */
  introduce?: (a: { brokerageId: string; contactId: string; reasons: readonly string[]; now: Date }, client: any) => Promise<ProfessionalIntroductionResult>
  ledger?: typeof import("@/lib/kernel/action-ledger").withActionLedger
  emit?: (input: Record<string, unknown>) => Promise<unknown>
  delegate?: (input: { brokerageId: string; missionId: string | null; requestingManager: ManagerKey; assignedManager: ManagerKey; capability: AppCapability; objective: string; inputEntities: Record<string, unknown>; actor: { type: "manager"; id: string } }, client: any) => Promise<{ ok: true; delegation: { id: string } } | { ok: false; reason: string }>
}

export interface RecordedExperience {
  execution: ExperienceExecutionResult
  ledgered: boolean
  eventEmitted: boolean
  warnings: string[]
}

export type ProfessionalIntroductionResult = { ok: true; bench: number } | { ok: false; reason: string }

/**
 * THE PROFESSIONAL-REFERRAL RAIL (wave 144, lane 144Z — owner ruling 11: a life change "TRIGGERS … a governed evaluation and
 * next-best action … (message, education, human task, property review, referral to a qualified professional)").
 * A referral is a PERSON's introduction the consumer chooses — RESPA §8 forbids a fee or a thing of value for referring
 * settlement business, so nothing here hands the person to a lender, books a lender, or sends them anything. It writes ONE agent
 * task (the arbiter's routeToAgent surface — activities, idempotent per contact per UTC day) that names the brokerage's QUALIFIED
 * bench (vendors pinned to the brokerage, category ∈ LENDER_BENCH_CATEGORIES — a lender is a vendor category, never a user
 * type) and the remedy when the bench is empty; the agent records an accepted introduction through the ONE referral writer
 * (lib/kernel/lender-linkage.ts recordLenderReferral, from the buyer financing panel). Every read is tenant-pinned and read for
 * its error; a refused read or a missing agent of record is `ok:false` with the reason — never a pretended introduction.
 */
export async function prepareProfessionalIntroduction(
  svc: any,
  a: { brokerageId: string; contactId: string; reasons: readonly string[]; now: Date },
): Promise<ProfessionalIntroductionResult> {
  if (!a.brokerageId || !a.contactId) return { ok: false, reason: "brokerage and contact are required" }
  const { data: contact, error: cErr } = await svc.from("contacts").select("id, first_name, last_name, agent_id").eq("id", a.contactId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (cErr) return { ok: false, reason: `contact read refused: ${cErr.message}` }
  if (!contact) return { ok: false, reason: "contact not in this brokerage" }
  if (!contact.agent_id) return { ok: false, reason: "no agent of record to offer the introduction — a referral is a person's introduction, never automated" }
  const { LENDER_BENCH_CATEGORIES, isLenderVendorCategory } = await import("@/lib/kernel/lender-linkage")
  const { data: bench, error: bErr } = await svc.from("vendors").select("id, name, category").eq("brokerage_id", a.brokerageId).in("category", [...LENDER_BENCH_CATEGORIES]).limit(10)
  if (bErr) return { ok: false, reason: `vendor bench read refused: ${bErr.message}` }
  const lenders = ((bench ?? []) as Array<{ id: string; name: string | null; category: string | null }>).filter((v) => isLenderVendorCategory(v.category))
  const names = lenders.map((v) => v.name).filter((n): n is string => !!n).slice(0, 5)
  const who = [contact.first_name, contact.last_name].filter(Boolean).join(" ").trim() || "this client"
  const { routeToAgent } = await import("./followup-arbiter")
  const tasked = await routeToAgent(svc, {
    brokerageId: a.brokerageId, contactId: a.contactId, agentId: contact.agent_id as string, now: a.now,
    title: `Offer ${who} an introduction to a qualified lender`,
    description: [
      a.reasons[0] ?? "A life change suggests a financing question.",
      names.length ? `Your brokerage's lender bench: ${names.join(", ")}.` : "Your brokerage has no lender on its vendor bench yet — add one, or introduce one of your own partners.",
      "The client chooses whether and whom to talk to; no referral fee may be paid or received for it (RESPA §8). Record an accepted introduction from the financing panel.",
    ].join(" "),
  })
  return tasked ? { ok: true, bench: lenders.length } : { ok: false, reason: "the agent's introduction task was not written (no agent to give it to, or the write was refused)" }
}

/**
 * ONE chosen experience → ONE ledger row (`journey.experience.<kind>`, detail.experience for
 * outcome attribution — lib/intelligence/roi-ledger.ts byExperience) + ONE audit event
 * (NEXT_BEST_EXPERIENCE_CHOSEN) + the hand-off to its executor: a catalog capability owned
 * by another manager is DELEGATED (lib/kernel/manager-delegation.ts, lazy — a refused delegation
 * is returned as `unexecuted` with its reason, never thrown, never pretended); an ai_isa kind is
 * returned as `caller` (the engage path / the sequence delivers it); `wait` executes nothing.
 * Idempotent per (contact, kind, UTC day) through the ledger's cycle key.
 */
export async function recordAndExecuteExperience(
  svc: any,
  args: { brokerageId: string; contactId: string; plan: NextBestExperiencePlan; now: Date; missionId?: string | null; systemSource?: string; arbitration?: Record<string, unknown> | null },
  deps: ExperienceRecordDeps = {},
): Promise<RecordedExperience> {
  const { brokerageId, contactId, plan, now } = args
  const chosen = plan.chosen
  const exec = EXPERIENCE_EXECUTORS[chosen.kind]
  const day = now.toISOString().slice(0, 10)
  const warnings: string[] = []
  const ledger = deps.ledger ?? (await import("@/lib/kernel/action-ledger")).withActionLedger
  const emit = deps.emit ?? (async (input: Record<string, unknown>) => (await import("@/lib/kernel/emit")).emitKernelEvent(input as any))
  const delegate: NonNullable<ExperienceRecordDeps["delegate"]> = deps.delegate ?? (async (input, client) => {
    const { requestDelegation } = await import("@/lib/kernel/manager-delegation")
    return requestDelegation(input as any, client)
  })

  const run = async (): Promise<ExperienceExecutionResult> => {
    if (chosen.kind === "wait") return { mode: "none" }
    // WAVE 144 (lane 144Z): a referral to a qualified professional is executed HERE, on the ISA's own rail, for every caller alike
    // (the engage path, the moment conductor, the sequence enroller): the agent's task with the bench is the act; nothing is sent.
    if (chosen.kind === "professional_referral") {
      const introduce: NonNullable<ExperienceRecordDeps["introduce"]> = deps.introduce ?? ((a, client) => prepareProfessionalIntroduction(client, a))
      const t = await introduce({ brokerageId, contactId, reasons: chosen.reasons, now }, svc)
      return t.ok
        ? { mode: "caller", manager: exec.manager, rail: `${exec.rail} — the agent's introduction task is written (${t.bench} lender(s) on the bench)` }
        : { mode: "unexecuted", manager: exec.manager, reason: t.reason }
    }
    if (exec.manager === "ai_isa") return { mode: "caller", manager: exec.manager, rail: exec.rail }
    if (!exec.capability) return { mode: "unexecuted", manager: exec.manager, reason: `no catalog capability — ${exec.manager} executes on its own rail (${exec.rail}); the request is on the ledger` }
    try {
      // A lifetime contact's experience is requested BY the Sphere Manager (chosen.via), not the ISA.
      const requester: ManagerKey = chosen.via ?? "ai_isa"
      const r = await delegate({
        brokerageId, missionId: args.missionId ?? null, requestingManager: requester, assignedManager: exec.manager, capability: exec.capability,
        objective: `Next best experience for contact ${contactId}: ${chosen.kind} — ${chosen.reasons[0] ?? ""}`,
        // WAVE 146 (lane 146I — closes lane 144F Still open 7): the arbiter's CHANNEL and FORMAT travel with the hand-off, so
        // the delegated manager executes the decision that was made (and ledgered) instead of re-deciding it blind.
        inputEntities: {
          contact_id: contactId, experience: chosen.kind, reasons: chosen.reasons, due_at: chosen.dueAt?.toISOString() ?? null, ...(chosen.via ? { routed_via: chosen.via } : {}),
          ...(args.arbitration ? { channel: (args.arbitration.channel as string | null | undefined) ?? null, format: (args.arbitration.format as string | null | undefined) ?? null, stance: (args.arbitration.stance as string | null | undefined) ?? null } : {}),
        },
        actor: { type: "manager", id: requester },
      }, svc)
      if (!r.ok) return { mode: "unexecuted", manager: exec.manager, reason: r.reason }
      return { mode: "delegated", delegationId: r.delegation.id, manager: exec.manager, capability: exec.capability }
    } catch (e) {
      return { mode: "unexecuted", manager: exec.manager, reason: `delegation threw: ${(e as Error).message}` }
    }
  }

  let ledgered = true
  const execution = await ledger<ExperienceExecutionResult>(
    {
      brokerageId, action: `journey.experience.${chosen.kind}`,
      actor: { type: "manager", managerKey: "ai_isa" },
      subject: { type: "contact", id: contactId },
      reasonCode: experienceReasonCode(chosen.kind),
      reasonDetail: chosen.reasons.join("; ").slice(0, 500),
      cycle: `nbe:${chosen.kind}:${day}`,
      systemSource: args.systemSource ?? "next_best_experience",
      policyKey: args.arbitration ? "followup_policy" : "ai_isa_settings",
      detail: {
        ...(args.arbitration ? { arbitration: args.arbitration } : {}),
        experience: chosen.kind, score: chosen.score, manager: exec.manager, capability: exec.capability,
        ranked: plan.ranked.map((r) => ({ kind: r.kind, score: r.score })),
        contributed: plan.contributed, blind_spots: plan.blindSpots, nba_reason_code: plan.nba.reasonCode,
        ...(args.missionId ? { mission_id: args.missionId } : {}),
      },
    },
    run,
    {
      settle: (r) => ({ status: r.mode === "delegated" || r.mode === "caller" ? "executed" : "skipped", outcome: r.mode === "delegated" ? `delegated:${r.delegationId}` : r.mode, error: r.mode === "unexecuted" ? r.reason : null }),
      replay: (claim) => { ledgered = claim.kind !== "refused"; warnings.push(`ledger ${claim.kind} — not re-executed`); return { mode: "none" } },
    },
    { client: svc },
  )

  let eventEmitted = false
  try {
    const ev = await emit({
      event: "next_best_experience_chosen", brokerageId, entityType: "contact", entityId: contactId, contactId,
      metadata: { experience: chosen.kind, score: chosen.score, manager: exec.manager, capability: exec.capability, reasons: chosen.reasons.slice(0, 5), execution: execution.mode, nba_reason_code: plan.nba.reasonCode },
      auditOnly: true, dedupeKey: `nbe:${chosen.kind}:${day}`, dedupeWindowSec: 86_400, client: svc,
    }) as { inserted?: boolean; error?: string | null } | undefined
    eventEmitted = !!ev?.inserted
    if (ev && !ev.inserted && ev.error) warnings.push(`event not written: ${ev.error}`)
  } catch (e) { warnings.push(`event threw: ${(e as Error).message}`) }

  return { execution, ledgered, eventEmitted, warnings }
}

/**
 * THE ENROLLER'S QUESTION (wired: lib/campaign-sequences/auto-enroll.ts autoEnrollContact and
 * lib/kernel/event-fanout.ts enrollMatchingSequences): may this person be dropped into the default
 * sequence, or does the journey say otherwise? `wait` and `agent_intervention` OVERRIDE the default
 * sequence — ledgered as the decision; every other kind lets the sequence enrol (it remains the
 * delivery survivor). An unreadable plan is a refusal (fail closed), stated.
 */
export type EnrollmentVerdict =
  | { proceed: true; experience: ExperienceKind; reason: string }
  | { proceed: false; experience: ExperienceKind | null; reason: string }

export async function journeyVerdictForEnrollment(
  svc: any,
  args: { brokerageId: string; contactId: string; now?: Date },
  deps: ExperienceRecordDeps & { load?: typeof loadNextBestExperienceInputs } = {},
): Promise<EnrollmentVerdict> {
  const now = args.now ?? new Date()
  const { data: row, error } = await svc.from("contacts").select(EXPERIENCE_CONTACT_COLUMNS)
    .eq("id", args.contactId).eq("brokerage_id", args.brokerageId).maybeSingle()
  if (error) return { proceed: false, experience: null, reason: `contact read refused: ${error.message}` }
  if (!row) return { proceed: false, experience: null, reason: "contact not in this brokerage" }
  const load = deps.load ?? loadNextBestExperienceInputs
  const inputs = await load(svc, { brokerageId: args.brokerageId, contact: row as ExperienceContactRow, humanInitiated: false, now })
  if (!inputs.ok) return { proceed: false, experience: null, reason: `journey inputs unreadable — not enrolling: ${inputs.error}` }
  const plan = planNextBestExperience(inputs.input)
  const kind = plan.chosen.kind
  if (kind === "wait" || kind === "agent_intervention") {
    const rec = await recordAndExecuteExperience(svc, { brokerageId: args.brokerageId, contactId: args.contactId, plan, now, systemSource: "sequence_enroller" }, deps)
    return { proceed: false, experience: kind, reason: `journey says ${kind}: ${plan.chosen.reasons[0] ?? ""}${rec.ledgered ? "" : " (not ledgered)"}` }
  }
  return { proceed: true, experience: kind, reason: plan.chosen.reasons[0] ?? "" }
}
