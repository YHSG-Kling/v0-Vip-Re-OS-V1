/**
 * lib/listings/listing-compliance-loop.ts
 *
 * THE COMPLIANCE GATE'S TWO ARMS, CLOSED INTO A LOOP THE OS RUNS ON ITS OWN.
 *
 * Owner's ruling, verbatim (2026-09-05):
 *
 *   "after compliance gate, it either passes or fails and if fails, the
 *    compliance officer, tc or agent goes and gets the missing document and/or
 *    initials/signatures to upload so compliance can run again. if the
 *    compliance passes, then the listing is marked coming soon with coming
 *    soon/prelisting prep"
 *
 * Together with the two rulings before it — "the listing signed is part of the
 * gate to start compliance" and "if passed then the status is coming soon prep"
 * — that is a loop with a start, two arms, and a re-entry:
 *
 *      executed listing agreement  →  listing_signed   (compliance STARTS)
 *                │
 *                ▼
 *      assertListingActivationAllowed  (the ONE gate — never re-derived here)
 *                │
 *        ┌───────┴────────┐
 *      FAIL              PASS
 *        │                │
 *   name what is       walk the stage machine one hop at a time to
 *   missing — docs,    COMING_SOON_PREP, whose gated status is
 *   signatures,        coming_soon (listing-status-sync.ts)
 *   initials, apart —
 *   to tc + compliance
 *   officer + agent
 *        │
 *   they upload  →  scanUploadedDocument  →  RE-ENTER HERE  ─┘
 *
 * ── WHAT EXISTED, AND WHY THIS IS A BUILD RATHER THAN A MERGE (§1.2) ─────────
 *
 * Every piece of the loop existed as a PART, and nothing joined them:
 *   · the gate: lib/listings/listing-activation-gate.ts (four obligations,
 *     refusals that name documents, signatures and initials separately);
 *   · the fail-arm audience: notifyComplianceFlag already fans out to every
 *     `tc` and `compliance_officer` in the brokerage plus the acting agent —
 *     exactly the three roles the owner names;
 *   · the re-run trigger: scanUploadedDocument already re-runs the DOCUMENT gate
 *     (runListingAgreementGate) on every upload and records blockers on the
 *     document — and then stopped, never asking the listing gate and never
 *     moving the listing;
 *   · the pass arm: the gated map already hands `coming_soon` to
 *     COMING_SOON_PREP — but nothing ever transitioned a listing there on a
 *     pass; the only two writers of that stage are HUMAN actions in the
 *     execution engine, entered from REPAIRS_IN_PROGRESS and MEDIA_APPROVED.
 *   · the refusal at the MLS door (activateMLS, launchListing) returned its
 *     reason to the CALLER and told nobody else.
 * So: one gate, one audience helper, one re-run seam, one status map — and this
 * module is the wire between them. It spells NO predicate of its own.
 *
 * ── THE STAGE MACHINE IS RESPECTED, ONE HOP AT A TIME ────────────────────────
 *
 * lib/kernel/lifecycle.ts::transitionLifecycle is the raw kernel write and does
 * NOT check allowedFrom. lifecycle-definitions.ts says COMING_SOON_PREP is
 * entered only from MLS_DATE_CONFIRMED, which is entered only from
 * LISTING_AGREEMENT_SIGNED. A pass therefore advances
 *   LISTING_AGREEMENT_SIGNED → MLS_DATE_CONFIRMED → COMING_SOON_PREP
 * and each hop is checked against getStageDefinition(target).allowedFrom before
 * it is written. The middle stage records a FACT — the MLS start date — so the
 * first hop is taken only when the PLANNED MLS live date (listings.go_live_date,
 * read through compute-dom.ts resolveMlsLiveDates) is already on the row — a date
 * a person set at intake, on the timeline or at signature (wave 143, lane 143A:
 * markAgreementSigned no longer writes today's date into it). Without it the pass
 * is recorded as `passed_awaiting_date`, the agreement is still approved and
 * executed, and the loop does not invent a date to satisfy a stage; the moment
 * the date is recorded (lib/listings/mls-live-date.ts) the loop runs again.
 *
 * The loop NEVER REGRESSES a listing. It only acts inside the window between
 * the executed agreement and coming-soon; any listing already past that window
 * is left exactly where it is, and says so.
 *
 * ── FAIL CLOSED, AND UNKNOWN IS NOT A FAILURE (§3, §4) ───────────────────────
 *
 * supabase-js RESOLVES refusals, so a gate that could not run
 * (detail.complianceState === "unknown", or a refused listing read) produces NO
 * status change, NO stage change, and NO "compliance failed" notification —
 * telling a TC to chase paperwork because a read timed out is the misdirecting
 * message §2 calls the most expensive pattern in this codebase. It is logged as
 * unknown and left for the next trigger.
 *
 * ── IDEMPOTENT ON THE FAIL ARM ───────────────────────────────────────────────
 *
 * Every upload re-enters the loop. Without dedupe, a listing missing three
 * documents would page the compliance officer on every unrelated upload for
 * weeks. The blocker set is hashed and kept on listings.metadata.compliance_gate;
 * the audience is notified only when the set CHANGES — a new blocker, or one
 * cleared. The current blockers are always written back, so the surface a human
 * opens shows the live list even when nobody was paged.
 *
 * That metadata is read by every agent seat of the tenant, so the substantive
 * review's lines written there withhold a PRIVATE TERM's values (R2E-04 — the
 * commission rate; representation-gate.ts decisionBlockerLines). The values go
 * only in the notification body (decisionNoticeLines), to the deal's own people.
 * The review hash is over the written lines plus the evidence hash already on
 * this metadata — a changed rate still re-notifies, and the hash adds nothing a
 * reader of the metadata could not compute (a hash of the full lines would let
 * one guess a low-entropy rate offline).
 */
import type { SupabaseClient } from "@supabase/supabase-js"
import { createHash } from "node:crypto"
import { getStageDefinition, type ListingStage } from "@/lib/listing-lifecycle/lifecycle-definitions"
import type { UnexecutedDocument } from "@/lib/listings/listing-activation-gate"
// THE MLS LIVE DATE, ONE READER (wave 143, lane 143A): planned vs verified is decided in compute-dom, never re-derived here.
import { resolveMlsLiveDates } from "@/lib/listings/compute-dom"
// THE PACKET'S COMPLIANCE HOPS (wave 142, lane 142B; owner: "only after compliance approval: FULLY
// EXECUTED (listing)"): the newest listing agreement's esign_status walks compliance_pending →
// correction_required | compliance_approved → fully_executed through the ONE writer. The gate is unchanged.
import { advanceEsignPacketState } from "@/lib/esign/packet-state-writer"
import type { EsignPacketState } from "@/lib/esign/packet-states"

type ListingComplianceTrigger =
  | "agreement_executed"   // the executed agreement just landed — the loop's first run
  | "document_uploaded"    // a remediation upload — the loop's re-entry
  | "activation_refused"   // a human/autonomous MLS door was refused — tell the roles
  | "mls_live_date_set"    // the planned MLS live date landed (lib/listings/mls-live-date.ts) — the hop that waited on it
  | "compliance_review_recorded" // a compliance reviewer accepted / held the packet (app/actions/compliance/representation-review.ts)

type ListingComplianceOutcome =
  | "advanced"              // gate passed and the listing moved to COMING_SOON_PREP
  | "passed_awaiting_date"  // gate passed; MLS start date not on the row, so no stage hop
  | "blocked"               // gate refused; blockers recorded, audience told if the set changed
  | "outside_window"        // listing is not between agreement-signed and coming-soon; untouched
  | "unknown"               // the gate could not run; nothing changed, nothing claimed
  | "awaiting_review"       // wave 156 (156B): every compared term agrees; a compliance reviewer has not accepted the packet yet

interface ListingComplianceLoopResult {
  outcome:  ListingComplianceOutcome
  stage:    string | null
  /** What a TC/agent has to do. Empty on a pass. */
  blockers: string[]
  /** True only when notifyComplianceFlag was actually sent this run. */
  notified: boolean
  reason:   string | null
}

/** The window the loop governs. Derived from the stage machine, not typed twice. */
const WINDOW_START: ListingStage = "LISTING_AGREEMENT_SIGNED"
const WINDOW_MID:   ListingStage = "MLS_DATE_CONFIRMED"
const WINDOW_END:   ListingStage = "COMING_SOON_PREP"

function blockerHash(blockers: string[]): string {
  return createHash("sha256").update([...blockers].sort().join("\n")).digest("hex").slice(0, 16)
}

function allowedHop(from: string, to: ListingStage): boolean {
  const def = getStageDefinition(to)
  return !!def && (def.allowedFrom as readonly string[]).includes(from)
}

/**
 * Run one turn of the loop for a listing. Safe to call from any trigger, as often
 * as uploads arrive; it decides for itself whether anything should happen.
 */
export async function runListingComplianceLoop(
  supabase: SupabaseClient,
  params: {
    brokerageId: string
    listingId:   string
    trigger:     ListingComplianceTrigger
    /** users.id of the human who caused this run, or null for an autonomous one. */
    actorUserId?: string | null
  },
): Promise<ListingComplianceLoopResult> {
  const { brokerageId, listingId, trigger } = params

  // ── 1 · The listing, inside the tenant. A refused read is UNKNOWN, not "no listing". ──
  const { data: row, error: rowErr } = await supabase
    .from("listings")
    .select("id, lifecycle_stage, go_live_date, agent_id, metadata, seller_contact_id")
    .eq("id", listingId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (rowErr) {
    console.error(`[listing-compliance-loop] listing ${listingId} could not be read (${rowErr.message}); nothing changed`)
    return { outcome: "unknown", stage: null, blockers: [], notified: false, reason: `listing read refused: ${rowErr.message}` }
  }
  if (!row) return { outcome: "unknown", stage: null, blockers: [], notified: false, reason: "no such listing in this brokerage" }

  const stage = (row as { lifecycle_stage?: string | null }).lifecycle_stage ?? null
  const inWindow = stage === WINDOW_START || stage === WINDOW_MID
  // WAVE 156 (lane 156B) — A LATER DOCUMENT CAN INVALIDATE AN APPROVED PACKET. Past the window, an upload (or a reviewer's
  // decision) on a listing whose packet was approved — or already revoked — re-enters so the substantive review runs again;
  // a hold there REVOKES downstream readiness (the activation gate refuses a "revoked" gate state) and opens the repair loop.
  const priorGateState = (((row as { metadata?: Record<string, unknown> | null }).metadata ?? {}) as { compliance_gate?: { state?: string } }).compliance_gate?.state
  const reEntersPastWindow = (trigger === "document_uploaded" || trigger === "compliance_review_recorded") && (priorGateState === "passed" || priorGateState === "revoked")
  // An MLS door refused OUTSIDE the window (activateMLS at MLS_READY, launchListing) still
  // owes the three roles the list of what is missing — that refusal used to reach only the
  // caller. So the fail arm runs for that trigger at any stage; the PASS arm never advances
  // from outside the window, because a listing at MLS_READY has already been through here.
  if (!inWindow && trigger !== "activation_refused" && !reEntersPastWindow) {
    return { outcome: "outside_window", stage, blockers: [], notified: false, reason: `stage ${stage ?? "(none)"} is not between ${WINDOW_START} and ${WINDOW_END}` }
  }

  // ── 1b · THE PACKET ENTERS COMPLIANCE — recorded on the newest listing agreement before the gate runs.
  //        Inside the window only: an activation refused later (MLS_READY) re-tells the roles below but the
  //        agreement is already past review, and the ladder would refuse the regression anyway.
  const stamp = (to: EsignPacketState, extra: { notify?: boolean; detail?: string | null } = {}) => stampAgreementPacket(supabase, brokerageId, listingId, to, params.actorUserId ?? null, extra)
  if (inWindow) await stamp("compliance_pending")

  // ── 2 · THE gate. Imported dynamically for the same reason lib/kernel/listings.ts does:
  //        it reaches a `server-only` module that the tsx guards cannot load.
  const { assertListingActivationAllowed } = await import("@/lib/listings/listing-activation-gate")
  // inWindow ⇒ THIS RUN IS THE COMPLIANCE REVIEW (wave 143, lane 143A): obligation 1 asks for the provider's
  // all-signed evidence, not for the `compliance_passed` mark this very run writes on a pass (the gate's
  // `complianceReview` doc). Outside the window an `activation_refused` run mirrors the DOOR, so it asks the door's question.
  const gate = await assertListingActivationAllowed(supabase, { brokerageId, listingId, door: `compliance loop (${trigger})`, complianceReview: inWindow, reReview: reEntersPastWindow })

  const meta = ((row as { metadata?: Record<string, unknown> | null }).metadata ?? {}) as Record<string, unknown>
  const prior = (meta.compliance_gate ?? {}) as { blockers_hash?: string }

  // ── 3 · UNKNOWN: the gate could not run. Say so; change nothing; page nobody. ──
  if (gate.detail.complianceState === "unknown" && !gate.allowed) {
    console.error(`[listing-compliance-loop] listing ${listingId}: the gate could NOT run (${gate.reason}). This is not "compliance failed" and nobody is being asked to chase paperwork for it`)
    return { outcome: "unknown", stage, blockers: [], notified: false, reason: gate.reason }
  }

  // ── 4 · FAIL arm: name the work, tell the three roles, but only when the work changed. ──
  if (!gate.allowed) {
    const blockers: string[] = [
      ...gate.detail.missingRequired.map((d: string) => `missing document: ${d}`),
      ...gate.detail.unexecuted.flatMap((u: UnexecutedDocument) => [
        ...u.missingSignatures.map((s: string) => `${u.label}: ${s} not signed`),
        ...u.missingInitials.map((i: string) => `${u.label}: ${i} not initialed`),
      ]),
    ]
    if (blockers.length === 0) blockers.push(...gate.refusals.map((r: { message: string }) => r.message))
    const hash = blockerHash(blockers)
    const changed = prior.blockers_hash !== hash

    let notified = false
    if (changed) {
      const listingAgentUserId = await resolveListingAgentUserId(supabase, (row as { agent_id?: string | null }).agent_id ?? null)
      const { notifyComplianceFlag } = await import("@/lib/notifications/notify-helpers")
      const sent = await notifyComplianceFlag(supabase, {
        brokerageId,
        agentUserId: params.actorUserId ?? listingAgentUserId,
        alsoNotifyUserIds: [listingAgentUserId],
        flag: {
          type:       "compliance.listing_gate_blocked",
          severity:   "high",
          title:      `Listing compliance blocked — ${blockers.length} item${blockers.length === 1 ? "" : "s"} to fix, then it re-runs on upload`,
          body:       blockers.join("\n"),
          // ComplianceFlag.entityType admits offer | transaction | document, not listing.
          // "document" + the listing id is the spelling markAgreementSigned already uses
          // for this exact flag family, so the bell deep-links the same way. Recorded as
          // a vocabulary gap rather than widened here.
          entityType: "document",
          entityId:   listingId,
        },
      })
      notified = sent.notified_count > 0
    }

    await writeGateState(supabase, listingId, brokerageId, meta, {
      state: inWindow || !reEntersPastWindow ? "blocked" : "revoked", blockers, blockers_hash: hash, checked_at: new Date().toISOString(), trigger,
    })
    // The deficiency list already rang through notifyComplianceFlag above (deduped on the blocker set);
    // the hop is recorded without a second bell (owner: "no duplicates").
    if (inWindow) await stamp("correction_required", { notify: false })
    return { outcome: "blocked", stage, blockers, notified, reason: gate.reason }
  }

  // ── 4b · THE SUBSTANTIVE REVIEW (wave 156, lane 156B — owner: "a signature is not compliance"). ──
  // The gate above answered presence, signatures, initials and the state checklist. This compares what the executed agreement
  // SAYS against the listing, the agreement record and the seller on file, and asks whether an authorized reviewer accepted
  // THIS evidence (lib/kernel/compliance/representation-gate.ts). Anything short of `allow` stops here: a HOLD names the form and
  // the term and links the real document; needs_review puts a short item in Compliance's queue. A reader that could not run is
  // unknown — nothing changes and nobody is paged.
  const { loadAndDecideListingRepresentation, decisionBlockerLines, decisionNoticeLines, recordRepresentationDecision, resolveAssignedCoordinators } = await import("@/lib/kernel/compliance/representation-gate")
  const review = await loadAndDecideListingRepresentation(supabase, { brokerageId, listingId, gate })
  if (!review.ok) {
    console.error(`[listing-compliance-loop] listing ${listingId}: the substantive review could NOT run (${review.error}); nothing changed`)
    return { outcome: "unknown", stage, blockers: [], notified: false, reason: review.error }
  }
  const decision = review.decision
  if (decision.verdict !== "allow") {
    const awaiting = decision.verdict === "needs_review"
    const reviewBlockers = decisionBlockerLines(decision)
    const reviewHash = blockerHash([...reviewBlockers, `evidence:${decision.evidenceHash}`])
    const reviewChanged = prior.blockers_hash !== reviewHash
    let reviewNotified = false
    if (reviewChanged) {
      const listingAgentUserId = await resolveListingAgentUserId(supabase, (row as { agent_id?: string | null }).agent_id ?? null)
      const { notifyComplianceFlag } = await import("@/lib/notifications/notify-helpers")
      const assigned = await resolveAssignedCoordinators(supabase, { brokerageId, contactIds: [(row as { seller_contact_id?: string | null }).seller_contact_id ?? null] })
      if (assigned.error) console.error(`[listing-compliance-loop] listing ${listingId}: ${assigned.error}; the TC roster is told instead`)
      const sent = await notifyComplianceFlag(supabase, {
        brokerageId,
        agentUserId: params.actorUserId ?? listingAgentUserId,
        alsoNotifyUserIds: [listingAgentUserId],
        assignedCoordinatorUserIds: assigned.userIds,
        flag: {
          type:       awaiting ? "compliance.listing_review_ready" : "compliance.listing_terms_hold",
          severity:   awaiting ? "medium" : "high",
          title:      awaiting
            ? "Listing agreement ready for compliance review — every compared term agrees"
            : `Listing agreement on hold — ${decision.blockingReasons.filter((r) => r.severity !== "review").length} item(s) to fix`,
          body:       decisionNoticeLines(decision).join("\n"),
          entityType: "listing",
          entityId:   listingId,
          documentId: decision.blockingReasons.find((r) => r.documentId)?.documentId ?? null,
        },
      })
      reviewNotified = sent.notified_count > 0
      const receipt = await recordRepresentationDecision(supabase, decision, params.actorUserId ?? null, brokerageId)
      if (!receipt.ok) console.error(`[listing-compliance-loop] listing ${listingId}: the review decision receipt was not written (${receipt.error})`)
    }
    await writeGateState(supabase, listingId, brokerageId, meta, {
      state: !inWindow ? "revoked" : awaiting ? "awaiting_review" : "blocked", blockers: reviewBlockers, blockers_hash: reviewHash,
      checked_at: new Date().toISOString(), trigger, verdict: decision.verdict, evidence_hash: decision.evidenceHash, version: decision.version,
    })
    if (inWindow && !awaiting) await stamp("correction_required", { notify: false })
    return { outcome: awaiting ? "awaiting_review" : "blocked", stage, blockers: reviewBlockers, notified: reviewNotified, reason: reviewBlockers.join(" ") }
  }
  // wave 157 (157O.2): a packet that passed on the DETERMINISTIC auto-pass leaves its decision receipt (the compared terms, the policy
  // version, the evidence hash) — the record of who decided when no person did. Deduped on the evidence hash the gate state carries.
  if (decision.autoPass && (prior as { evidence_hash?: string }).evidence_hash !== decision.evidenceHash) {
    const receipt = await recordRepresentationDecision(supabase, decision, null, brokerageId)
    if (!receipt.ok) console.error(`[listing-compliance-loop] listing ${listingId}: the auto-pass decision receipt was not written (${receipt.error})`)
    await writeGateState(supabase, listingId, brokerageId, meta, {
      state: "passed", blockers: [], blockers_hash: blockerHash([]), checked_at: new Date().toISOString(), trigger, verdict: "allow", evidence_hash: decision.evidenceHash, version: decision.version,
      decided_by: "deterministic_auto_pass", auto_pass_policy: decision.autoPass.policyRef,
    })
  }
  // Approved and consistent. Past the window this RESTORES a revoked listing (the repair landed and was re-approved).
  if (!inWindow && priorGateState === "revoked") {
    await writeGateState(supabase, listingId, brokerageId, meta, {
      state: "passed", blockers: [], blockers_hash: blockerHash([]), checked_at: new Date().toISOString(), trigger, verdict: "allow", evidence_hash: decision.evidenceHash, version: decision.version,
    })
  }

  // ── 5 · PASS arm: walk to COMING_SOON_PREP, one allowed hop at a time. ──
  if (!inWindow) {
    return { outcome: "outside_window", stage, blockers: [], notified: false, reason: `gate passed at ${stage}, which is past the window this loop advances` }
  }

  // ── 5a · COMPLIANCE APPROVED — recorded BEFORE the stage hops (wave 143, lane 143A; closes 142K finding 5). ──
  // The gate just passed in review mode, so this run IS the approval. It writes the compliance mark the
  // agreement row has always carried in the SAME update as the ladder state (the ONE writer stamps each hop's
  // companion column — lib/esign/packet-states.ts hopCompanionColumns), and it lands first because the
  // stage machine's gated status (coming_soon) asks listingAgreementComplianceState, which reads that mark.
  // `fully_executed` (and the execution stamp that goes with it, and ONLY it) follows below — never at the
  // provider's completion.
  await stamp("compliance_approved", { notify: false })
  const markExecuted = (detail: string) => stamp("fully_executed", { detail })

  const { transitionLifecycle } = await import("@/lib/kernel/lifecycle")
  const { KernelEvent } = await import("@/lib/kernel/events")
  // inWindow === true above means stage is one of the two window stages, never null.
  let current: string = stage as string
  const hops: string[] = []

  if (current === WINDOW_START) {
    // THE PLANNED MLS LIVE DATE (wave 143, lane 143A): the stage records a FACT — a date the agent set —
    // read through the ONE resolver (lib/listings/compute-dom.ts), so a verified date and a planned one are
    // never confused. The loop still invents nothing: no date, no hop.
    const goLive = resolveMlsLiveDates({ go_live_date: (row as { go_live_date?: string | null }).go_live_date ?? null }).planned
    if (!goLive) {
      await writeGateState(supabase, listingId, brokerageId, meta, {
        state: "passed_awaiting_date", blockers: [], blockers_hash: blockerHash([]), checked_at: new Date().toISOString(), trigger,
      })
      // Compliance approved ⇒ the agreement is FULLY EXECUTED (owner); the stage waits only on the MLS date.
      await markExecuted("The listing waits on its planned MLS live date.")
      return {
        outcome: "passed_awaiting_date", stage, blockers: [], notified: false,
        reason: "compliance passed; the planned MLS live date is not on the listing, so it stays at LISTING_AGREEMENT_SIGNED until one is set",
      }
    }
    if (!allowedHop(current, WINDOW_MID)) {
      await markExecuted(`The stage move is pending (stage machine refuses ${current} → ${WINDOW_MID}).`)
      return { outcome: "unknown", stage, blockers: [], notified: false, reason: `stage machine refuses ${current} → ${WINDOW_MID}` }
    }
    const r1 = await transitionLifecycle({
      brokerageId, entityType: "listing_stage_machine", entityId: listingId,
      fromState: current, toState: WINDOW_MID, actorUserId: params.actorUserId ?? null,
      eventType: KernelEvent.LISTING_STAGE_CHANGED,
      metadata: { source: "listing-compliance-loop", trigger, mls_start_date: goLive, mls_start_date_basis: "planned" },
    }, supabase as any)
    if (!r1.success) {
      await markExecuted(`The stage move is pending (transition to ${WINDOW_MID} refused).`)
      return { outcome: "unknown", stage, blockers: [], notified: false, reason: `transition to ${WINDOW_MID} refused: ${r1.error ?? "no reason"}` }
    }
    hops.push(WINDOW_MID); current = WINDOW_MID
  }

  if (!allowedHop(current, WINDOW_END)) {
    await markExecuted(`The stage move is pending (stage machine refuses ${current} → ${WINDOW_END}).`)
    return { outcome: "unknown", stage: current, blockers: [], notified: false, reason: `stage machine refuses ${current} → ${WINDOW_END}` }
  }
  // transitionLifecycle resolves the gate VERDICT itself for the gated stage and stamps
  // `coming_soon` through the shared map — one authority, asked one more time rather
  // than trusted from a variable this function holds (§6).
  const r2 = await transitionLifecycle({
    brokerageId, entityType: "listing_stage_machine", entityId: listingId,
    fromState: current, toState: WINDOW_END, actorUserId: params.actorUserId ?? null,
    eventType: KernelEvent.LISTING_STAGE_CHANGED,
    metadata: { source: "listing-compliance-loop", trigger, compliance_evidence: gate.detail.complianceEvidence },
  }, supabase as any)
  if (!r2.success) {
    await markExecuted(`The stage move is pending (transition to ${WINDOW_END} refused).`)
    return { outcome: "unknown", stage: current, blockers: [], notified: false, reason: `transition to ${WINDOW_END} refused: ${r2.error ?? "no reason"}` }
  }
  hops.push(WINDOW_END)

  await writeGateState(supabase, listingId, brokerageId, meta, {
    state: "passed", blockers: [], blockers_hash: blockerHash([]), checked_at: new Date().toISOString(), trigger, advanced: hops,
  })
  // compliance_approved was RECORDED above (evidence); fully_executed is ANNOUNCED — one bell for the one moment.
  await markExecuted(`The listing moved to ${WINDOW_END}.`)
  return { outcome: "advanced", stage: WINDOW_END, blockers: [], notified: false, reason: null }
}

/** One packet hop on the listing's newest agreement; a ladder refusal is logged, never thrown into the loop. */
async function stampAgreementPacket(
  supabase: SupabaseClient,
  brokerageId: string,
  listingId: string,
  to: EsignPacketState,
  actorUserId: string | null,
  extra: { notify?: boolean; detail?: string | null },
): Promise<void> {
  const r = await advanceEsignPacketState(supabase as any, {
    brokerageId, record: { table: "listing_agreements", listingId }, to,
    source: actorUserId ? "ui" : "system", actorUserId, notify: extra.notify, detail: extra.detail ?? null,
  })
  if (!r.ok) console.warn(`[listing-compliance-loop] listing ${listingId} agreement packet → ${to} not recorded: ${r.reason}`)
}

/** listings.agent_id is an agents.id; notifications want users.id. The two are DISJOINT (§3). */
async function resolveListingAgentUserId(supabase: SupabaseClient, agentId: string | null): Promise<string | null> {
  if (!agentId) return null
  const { data, error } = await supabase.from("agents").select("user_id").eq("id", agentId).maybeSingle()
  if (error) {
    console.error(`[listing-compliance-loop] agent ${agentId} user_id could not be read (${error.message}); the listing agent will not be on this notification`)
    return null
  }
  return (data as { user_id?: string | null } | null)?.user_id ?? null
}

async function writeGateState(
  supabase: SupabaseClient,
  listingId: string,
  brokerageId: string,
  meta: Record<string, unknown>,
  gateState: Record<string, unknown>,
): Promise<void> {
  // An UPDATE matching nothing also resolves (§3) — the tenant filter is on the write,
  // and the returned rows are counted so a refused or unmatched write is not silence.
  const { data, error } = await supabase
    .from("listings")
    .update({ metadata: { ...meta, compliance_gate: gateState }, updated_at: new Date().toISOString() })
    .eq("id", listingId)
    .eq("brokerage_id", brokerageId)
    .select("id")
  if (error) console.error(`[listing-compliance-loop] gate state for listing ${listingId} not recorded: ${error.message}`)
  else if (!data || data.length === 0) console.error(`[listing-compliance-loop] gate state for listing ${listingId} matched no row (wrong tenant?)`)
}
