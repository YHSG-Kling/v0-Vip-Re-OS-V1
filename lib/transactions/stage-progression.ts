import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveAgentId } from "@/lib/kernel/agent-identity"
import { STAGE_TRANSITIONS, CRITICAL_MILESTONES, TransactionStage, STAGE_TO_STATUS_MAP, MILESTONE_NAMES } from "./transaction-stages"
import { getMilestones } from "./milestone-service"
import { resolveMilestoneIdentity } from "./milestone-identity"
import { transitionLifecycle } from "@/lib/kernel/lifecycle"
import { seedStageAutoTasks } from "./stage-auto-tasks"
// The INSPECTION seeding calls the action directly (wave 159 round QZ, lane QM2): lib/transactions/compliance-checks-seeder.ts only
// reshaped these two arguments into an object around this same function, and this module already imports its sibling from here.
import { canProceedToClosingPrep, seedTransactionComplianceChecks } from "@/app/actions/transaction-compliance"

export interface StageProgressionResult {
  success: boolean
  newStage?: TransactionStage
  blockers?: string[]
  error?: string
}

/** The VERIFIED-CLOSING stage — the one transition the review ask, the lifetime conversion and the post-close
 *  touchpoints key on. Named once so the gate and the close effects cannot drift apart. */
const CLOSED_STAGE: TransactionStage = "CLOSED"
/** The CDA milestone CRITICAL_MILESTONES pins on CLOSING_PREP — required only when the brokerage uses a CDA. */
const CDA_MILESTONE: string = MILESTONE_NAMES.CDA_DELIVERED

/**
 * Check if transaction can advance to next stage
 * Validates: contract_date set, compliance passed, all critical milestones complete
 */
export async function canAdvanceStage(
  transactionId: string,
  currentStage: TransactionStage,
  targetStage: TransactionStage,
  brokerageId: string,
  /**
   * WAVE 159 resume (lane A2, gate G159-05 — "model text cannot … waive compliance"): how a target OFF the ladder is told.
   * "refuse" (the default — every ordinary move): refused by name at once, before any read or any gate that writes.
   * "report": ONLY the C23 stage override (app/actions/transaction-stage-machine.ts) asks this. The override passes the
   * ladder's order (a SOFT blocker, lib/kernel/status-override.ts) — so the early return handed it that ONE soft blocker
   * and NOTHING ELSE: compliance_passed_at, a FAILED blocking compliance check, a deal-breaker flag, TRID and the closing
   * review never ran, and an override whose reason merely said "compliance is waived" moved a deal UNDER_CONTRACT →
   * CLOSING_PREP over a failed blocking check (scripts/wave159-a2-guard.ts G5a, red before this). Reported, the ladder is
   * one blocker among the target's own gates, which all run.
   */
  opts: { ladder?: "refuse" | "report" } = {},
): Promise<{ allowed: boolean; blockers: string[] }> {
  const supabase = createServiceClient()
  const blockers: string[] = []

  // 1. Validate transition is allowed by state machine
  // An unknown / null current stage has no allowed targets — refused by name, never a TypeError out of the gate.
  const allowedTargets: TransactionStage[] = STAGE_TRANSITIONS[currentStage] ?? []
  if (!allowedTargets.includes(targetStage)) {
    if (opts.ladder !== "report") {
      return {
        allowed: false,
        blockers: [`Cannot transition from ${currentStage} to ${targetStage}. Not an allowed transition.`]
      }
    }
    blockers.push(`Cannot transition from ${currentStage} to ${targetStage}. Not an allowed transition.`)
  }

  // 2. Get transaction to check contract_date and compliance
  const { data: transaction } = await supabase
    .from("transactions")
    .select("contract_date, compliance_passed_at")
    .eq("id", transactionId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  if (!transaction) {
    return { allowed: false, blockers: ["Transaction not found"] }
  }

  // 3. Require contract_date for any post-contract stage
  if (!transaction.contract_date && targetStage !== "LOST") {
    blockers.push("contract_date must be set before advancing to post-contract stages")
  }

  // 4. Require compliance_passed_at for any post-contract stage
  if (!transaction.compliance_passed_at && targetStage !== "LOST") {
    blockers.push("compliance_passed_at must be set before advancing to post-contract stages")
  }

  // 5. Check critical milestones for current stage.
  //    CDA IF THE BROKERAGE REQUIRES ONE (owner, wave 142: "CDA … available ONLY when brokerage settings say the
  //    brokerage uses CDA … Disabled → no mandatory CDA … NOTHING BLOCKS CLOSING"; wave 144 ruling 19: "CDA if the
  //    brokerage requires"). CRITICAL_MILESTONES pins `cda_delivered` on CLOSING_PREP for EVERY deal, so a brokerage
  //    that never uses a CDA could never leave closing prep. The ONE answer to "does this brokerage use a CDA?" is
  //    lib/transactions/cda-closing-policy.ts resolveCdaMode over brokerages.offers_cda — read here, never re-spelled.
  //    FAIL CLOSED (§4): a refused read keeps the milestone requirement (and says why); only an explicit no-CDA answer
  //    lifts it.
  let criticalForStage = CRITICAL_MILESTONES[currentStage] || []
  if (criticalForStage.includes(CDA_MILESTONE)) {
    const { data: brokerageRow, error: brokerageErr } = await supabase
      .from("brokerages")
      .select("offers_cda, non_cda_payout_default")
      .eq("id", brokerageId)
      .maybeSingle()
    if (brokerageErr || !brokerageRow) {
      blockers.push(`CDA requirement could not be read (${brokerageErr?.message ?? "brokerage not found"}) — the CDA milestone stays required`)
    } else {
      // WAVE 152 (lane 152H): THE EFFECTIVE POLICY FOR THIS DEAL — the brokerage's CDA setting in force when the deal OPENED (or a
      // finance admin's switch of this deal), never today's setting applied backwards: a deal opened before the brokerage opted in
      // closes without a CDA; one opened after needs the delivered CDA (cda-closing-policy.ts §1c). Unreadable → the milestone stays.
      const { resolveCdaMode, loadEffectiveCdaModes } = await import("./cda-closing-policy")
      const effective = await loadEffectiveCdaModes(supabase, {
        brokerageId,
        transactionIds: [transactionId],
        live: {
          offersCda: (brokerageRow as { offers_cda?: boolean | null }).offers_cda ?? null,
          nonCdaPayoutDefault: (brokerageRow as { non_cda_payout_default?: string | null }).non_cda_payout_default ?? null,
        },
      })
      const governing = effective.ok ? effective.deals[transactionId]?.governing : undefined
      if (!governing) {
        blockers.push(`CDA requirement could not be read (${effective.ok ? "deal not found" : effective.error}) — the CDA milestone stays required`)
      } else {
        const mode = resolveCdaMode(governing)
        if (!mode.cdaRequired) criticalForStage = criticalForStage.filter((m) => m !== CDA_MILESTONE)
      }
    }
  }
  if (criticalForStage.length > 0) {
    // A milestone read that FAILS refuses the advance with its reason (fail closed, §4) instead of throwing out of
    // the gate.
    let milestones: Array<{ milestone_type?: string | null; milestone_name?: string | null; status?: string | null; completed_at?: string | null }> = []
    try {
      milestones = await getMilestones(transactionId, brokerageId)
    } catch (e) {
      blockers.push(`Critical milestones could not be read (${e instanceof Error ? e.message : String(e)})`)
    }

    // ONE milestone vocabulary (§6). transaction_milestones carries milestone_type + milestone_name — there is NO
    // `name` column (scripts/schema-snapshot.ts), so the `m.name === criticalName` lookup that stood here never matched
    // a real row: every advance out of INSPECTION / APPRAISAL / FINANCING_PENDING / CLOSING_PREP was refused with
    // "not found", the gated close was unreachable, and closings went through the ungated door instead. The canonical
    // bridge is lib/transactions/milestone-identity.ts resolveMilestoneIdentity (closing-orchestration and the
    // milestone service already read it); completion is completed_at OR status 'completed', as detectCDAMissing reads it.
    for (const criticalName of criticalForStage) {
      const milestone = milestones.find((m) => resolveMilestoneIdentity(m) === criticalName)
      if (!milestone) {
        blockers.push(`Critical milestone "${criticalName}" not found`)
      } else if (!milestone.completed_at && milestone.status !== "completed") {
        blockers.push(`Critical milestone "${criticalName}" must be completed`)
      }
    }
  }

  // 6. Get contact_id for compliance_flags lookup (query by contact linkage, not transaction)
  const { data: txn } = await supabase
    .from("transactions")
    .select("contact_id, offer_id")
    .eq("id", transactionId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  // 7. TOMBSTONE (wave 144, lane 144B): "Contingencies not initialed" — this step read offers.contingencies (a list
  //    of contingency TYPES: createOffer writes ["financing", "inspection", "appraisal"], app/actions/buyer-offers.ts)
  //    and refused every advance while any entry lacked the substring "initialed". No writer ever stores an initialing
  //    state there, so every deal with a contingency was frozen at UNDER_CONTRACT. Initials are verified on the
  //    EXECUTED DOCUMENTS before the transaction exists — SURVIVOR: lib/transactions/transaction-creation-gate.ts
  //    (obligation 4, INITIALS ARE COMPLETE, via lib/compliance/signature-completeness.ts) — and re-checked on the
  //    closing packet by lib/transactions/closing-compliance.ts (step 9 below). Whether a contingency must be actively
  //    REMOVED before closing depends on the state and the contract form (an active removal form in some, a deadline
  //    that lapses on its own in others) and is not invented here; transactions.*_contingency_removed_at stay the
  //    record the closing managers (closing-orchestration, deal-autopsy, fire-drills) read.

  // 8. Check compliance_flags for unresolved deal_breaker severity by contact linkage
  if (txn?.contact_id) {
    const { data: dealBreakerFlags } = await supabase
      .from("compliance_flags")
      .select("id, flag_type:violation_type, severity, status")
      .eq("contact_id", txn.contact_id)
      .eq("severity", "deal_breaker")
      .in("status", ["flagged"])

    if (dealBreakerFlags && dealBreakerFlags.length > 0) {
      for (const flag of dealBreakerFlags) {
        blockers.push(`Deal-breaker compliance flag: ${flag.flag_type} (${flag.status})`)
      }
    }
  }

  // 8b. THE CLOSE HOLDS ON A CORRECT SETTLEMENT RECORD — IN BOTH CDA MODES — AND, WITHOUT A CDA, ON THE CLOSING QUESTION
  //     (wave 152, lane 152G). Owner, verbatim (2026-11-11): "anytime there is a change at closing to transaction, the final closing
  //     desclosure has to be correct. evn though the brokerage doesnt support a cda, compliance still needs to accurate along with
  //     the closing disclosure. that is not informational." The ruling this records: the no-CDA close is no longer informational
  //     (OWNER-SQL §L L6.2 option (b) is superseded for the settlement and the closing question). So, at the gated close:
  //       (a) THE ONE closing check runs fresh (runClosingCompliance, trigger final_check — idempotent: it writes and tells only what
  //           changed) and its tail RECONCILES the latest settlement record against the executed terms. The deal closes only when the
  //           reconciliation is READY and the final settlement record / Closing Disclosure is on file. Each discrepancy clears by
  //           AUTHORITATIVE evidence — a corrected statement read and compared, a person's verified reading, or one authorized waiver
  //           with a written reason on its compliance row (152E's override door) — never by a date and never by "approve all".
  //           A check that cannot run refuses (fail closed). Step 9 then reads the rows it just refreshed.
  //       (b) WITHOUT A CDA the closing question ("is any executed change unrecorded?") is ASKED here as a BLOCKING row and must be
  //           answered "no" (pass) — a CDA brokerage answers it at CDA submit (app/actions/cda-portal.ts). A CDA is still never a
  //           closing requirement (resolveCdaMode.blocksClosing stays false); what holds is the record being unverified.
  if (targetStage === CLOSED_STAGE) {
    const { closingSettlementGate } = await import("@/lib/offers/closing-cost-accuracy")
    const settlementGate = await closingSettlementGate(supabase, { transactionId, brokerageId }, {
      // the closing question is ASKED here (the gate only reads its answer): the writer every closing gate reads, BLOCKING
      askClosingQuestion: async () => {
        const { ensureClosingAttestationAsked, closingAttestationState } = await import("@/lib/commission/closing-verification")
        const asked = await ensureClosingAttestationAsked(supabase as never, { brokerageId, transactionId })
        return asked.ok ? closingAttestationState(supabase as never, { brokerageId, transactionId }) : asked
      },
    })
    blockers.push(...settlementGate.blockers)

    // 8c. FINAL CLOSING COMPLIANCE TAKES CHARGE (wave 153, lane 153D). Owner, verbatim (2026-11-14): "when the transaction is closing
    //     and goes through a compliance review, they take charge of approving and making sure all docs are accurate and submitted
    //     (settlement statement and cda-if required are part of the check)". The ONE readiness list (required documents at the deal's
    //     checklist version + execution, term and commission rows, the final settlement record, TRID, insurance, the CDA if this deal
    //     uses one or the closing question if not) is recomputed HERE, after 8b refreshed the checks, and the deal closes only on a
    //     reviewer's APPROVAL made on that same list (lib/transactions/closing-compliance.ts closingReviewGate). A hold or a rejection holds it
    //     by name; a change since the approval reopens it. Required where the review runs in the app for a brokerage; a team / solo
    //     subscription closes on the closing question (8b). A list that cannot be read holds the close (fail closed).
    const { closingReviewGate } = await import("./closing-compliance")
    const review = await closingReviewGate(supabase, { brokerageId, transactionId })
    blockers.push(...review.blockers)
  }

  // 9. Block CLOSING_PREP — AND the CLOSE itself — if any blocking transaction compliance check has failed or is
  //    still pending / needs review. CLOSING COMPLIANCE (lib/transactions/closing-compliance.ts runClosingCompliance:
  //    governing terms vs the settlement statement, the closing-stage checklist, signatures/initials, closing
  //    participants) writes its findings as blocking transaction_compliance_log rows and is typically re-run DURING
  //    closing prep, when the final statement lands. Asking this gate only on the way INTO closing prep let a
  //    mismatch found afterwards close the deal anyway (wave 144, lane 144B). The SAME rule, read by the SAME function.
  if (targetStage === "CLOSING_PREP" || targetStage === CLOSED_STAGE) {
    const complianceResult = await canProceedToClosingPrep(transactionId, brokerageId)
    if (!complianceResult.allowed) {
      blockers.push(...complianceResult.blockers)
    }
  }

  // 10. TRID GATE — a financed deal may not be CONSUMMATED (CLOSED) unless the buyer
  //     RECEIVED the Closing Disclosure at least 3 business days before closing (federal
  //     TILA-RESPA rule, 12 CFR 1026.19(f)). This turns the forward-looking TRID clock
  //     (now federal-holiday-aware) into a HARD GATE instead of a post-hoc alert. Only
  //     applies when a trid_timeline row exists (a financed deal with TRID tracking);
  //     cash deals have no row and are not gated.
  if (targetStage === "CLOSED") {
    // WAVE 153 (lane 153C, integrator): TRID from the lender's receipt ledger (lender-confirmed / deemed receipt on the federal
    // business-day calendar, revisions classified by the lender) — covers a financed deal with no timeline row and names a
    // pending report or an escalated revision; a cash deal is not TRID. lib/compliance/trid-disclosure-clock-evidence.ts.
    const { tridClosingReadinessItem } = await import("@/lib/compliance/trid-disclosure-clock-evidence")
    const trid = await tridClosingReadinessItem(supabase as never, { brokerageId, transactionId })
    if (trid.blocking) blockers.push(`TRID: ${trid.detail} Next step: ${trid.nextAction}`)
  }

  return {
    allowed: blockers.length === 0,
    blockers
  }
}

/**
 * Advance transaction to next stage with full validation
 * Emits lifecycle event on success
 */
export async function advanceStage(params: {
  transactionId: string
  targetStage: TransactionStage
  brokerageId: string
  userId: string
  reason?: string
}): Promise<StageProgressionResult> {
  const supabase = createServiceClient()

  // 1. Get current stage
  const { data: transaction } = await supabase
    .from("transactions")
    .select("stage, status")
    .eq("id", params.transactionId)
    .eq("brokerage_id", params.brokerageId)
    .maybeSingle()

  if (!transaction) {
    return { success: false, error: "Transaction not found" }
  }

  const currentStage = transaction.stage as TransactionStage

  // 2. Validate transition
  const validation = await canAdvanceStage(
    params.transactionId,
    currentStage,
    params.targetStage,
    params.brokerageId
  )

  if (!validation.allowed) {
    return {
      success: false,
      blockers: validation.blockers,
      error: `Stage advancement blocked: ${validation.blockers.join(", ")}`
    }
  }

  // 3. Update stage and status.
  // stage holds the UPPERCASE state-machine value (transactions_stage_check); status holds the
  // LOWERCASE coarse status (transactions_status_check). Writing the UPPERCASE stage straight into
  // status violated the status CHECK, so Postgres rejected the WHOLE row and no advance past
  // UNDER_CONTRACT ever persisted. Map stage → the valid status value instead.
  // THE VERIFIED-CLOSING DATE. `close_date` is written at transaction creation from the CONTRACT's scheduled closing
  // (lib/transactions/offer-bridge.ts contractDeadlines.closingDate), and closeTransactionCommand overwrites it with the
  // day the deal really closed. This writer — the gated stage machine's close — left the SCHEDULED date in place, so
  // the review ask (lib/reputation/review-ask.ts: close_date + the tenant's delay) and the post-close touchpoints were
  // timed from a date on the contract instead of the verified closing event (owner, wave 144 ruling 19: "Review
  // requests fire at the VERIFIED closing event, not a scheduled date"). Same atomic write as the stage.
  const closesDeal = params.targetStage === CLOSED_STAGE
  const closedOn = new Date().toISOString().slice(0, 10)
  const stageUpdate = {
    stage: params.targetStage,
    status: STAGE_TO_STATUS_MAP[params.targetStage],
    updated_at: new Date().toISOString(),
    ...(closesDeal ? { close_date: closedOn } : {}),
  }
  // tenant anchor (scope burn-down): pinned to the caller's transaction + brokerage
  const { error: updateError } = await supabase
    .from("transactions")
    .update(stageUpdate)
    .eq("id", params.transactionId)
    .eq("brokerage_id", params.brokerageId)

  if (updateError) {
    return { success: false, error: updateError.message }
  }
  // THE ACTUAL CLOSING DAY (wave 148, lane 148I — owner ruling 21, m927): the verified close stamps actual_close_date beside
  // the effective close_date, so the contract's deadline (contract_closing_date) and the real day stay distinguishable. A
  // separate best-effort write — a database without m927 still closes the deal (logged).
  if (closesDeal) {
    const { recordActualClosing } = await import("./closing-dates")
    const stamped = await recordActualClosing(supabase, { brokerageId: params.brokerageId, transactionId: params.transactionId, closedOn: closedOn, source: "stage_machine" })
    if (!stamped.ok) console.warn(`[stage-progression] actual closing day not stamped for ${params.transactionId}: ${stamped.error}`)
  }

  // 4. Emit lifecycle event via kernel
  await transitionLifecycle({
    brokerageId:  params.brokerageId,
    entityType:   "transaction",
    entityId:     params.transactionId,
    fromState:    currentStage,
    toState:      params.targetStage,
    actorUserId:  params.userId,
    actorRole:    "tc",
    eventType:    "stage.advanced",
    metadata:     { reason: params.reason ?? null },
  })

  // 4b. KernelEvent.TRANSACTION_STAGE_CHANGED — CLAUDE.md §1 (BUILD the missing half, lane Z1
  // 2026-09-08 hunt 3): the dotted `lifecycle.stage.advanced` row above is the audit trail, but
  // nothing was ever emitting the ENUM event that the kernel event-reactor, the portal ("Deal
  // update" card), the just-in-time education firer, the deal-ended contact-recheck, and the Deal
  // Coordinator spawn trigger all read (lib/kernel/event-reactor.ts, lib/kernel/event-fanout.ts) —
  // every one of them was silently dead on the real stage-advance path since this IS where a
  // transaction's stage actually changes. Best-effort / non-blocking: the stage write above already
  // succeeded, so a fan-out failure here must not undo or fail the advance.
  try {
    const { emitTransactionEvent } = await import("@/lib/kernel/transactions")
    const { KernelEvent } = await import("@/lib/kernel/events")
    await emitTransactionEvent({
      event:       KernelEvent.TRANSACTION_STAGE_CHANGED,
      brokerageId: params.brokerageId,
      entityId:    params.transactionId,
      actorUserId: params.userId,
      metadata: {
        from_stage: currentStage,
        to_stage:   params.targetStage,
        reason:     params.reason ?? null,
      },
    })
  } catch (err) {
    console.error("[stage-progression] emitTransactionEvent(TRANSACTION_STAGE_CHANGED) failed (non-blocking)", err)
  }

  // 5. Seed stage auto-tasks for the new stage
  await seedStageAutoTasks({
    transactionId: params.transactionId,
    brokerageId:   params.brokerageId,
    stage:         params.targetStage,
    userId:        params.userId,
  }).catch(error => {
    console.error("[stage-progression] seedStageAutoTasks failed:", error)
  })

  // 6. On INSPECTION stage, seed transaction compliance checks
  if (params.targetStage === "INSPECTION") {
    await seedTransactionComplianceChecks(params.transactionId, params.brokerageId).catch(error => {
      console.error("[stage-progression] seedTransactionComplianceChecks failed:", error)
    })
  }

  // 7. Trigger commission calculations based on stage
  if (params.targetStage === "CLOSING_PREP") {
    // Trigger preview commission calculation
    const { calculateCommission } = await import("@/lib/commission/engine")
    await calculateCommission({
      transactionId: params.transactionId,
      brokerageId: params.brokerageId,
      calculationMode: 'preview',
      triggeredBy: params.userId
    }).catch(error => {
      console.error("[v0] Commission preview calculation failed:", error)
      // Don't block stage advancement on commission calculation failure
    })

    // ── THE CLOSING QUESTION, ASKED EARLY WITHOUT A CDA (wave 152, lane 152G — owner: "that is not informational") ──
    // A CDA brokerage's agent answers "is any executed change unrecorded?" at CDA submit. Without a CDA it is asked HERE, on entering
    // closing prep, as the same BLOCKING row (closing-verification.ts — the writer every closing gate reads), so the agent / TC sees
    // it on the deal's closing page before anyone tries to close; canAdvanceStage step 8b holds the close until it is answered "no".
    // A refused mode read asks it anyway (fail closed: the question is never skipped because a setting could not be read).
    try {
      // WAVE 152 (lane 152H): the CDA mode that governs THIS deal (cda-closing-policy.ts §1c); unreadable → asked anyway (fail closed).
      const { resolveCdaMode, loadEffectiveCdaModes } = await import("./cda-closing-policy")
      const eff = await loadEffectiveCdaModes(supabase, { brokerageId: params.brokerageId, transactionIds: [params.transactionId] })
      const governing = eff.ok ? eff.deals[params.transactionId]?.governing : undefined
      const cdaRequired = !!governing && resolveCdaMode(governing).cdaRequired
      if (!cdaRequired) {
        const { ensureClosingAttestationAsked } = await import("@/lib/commission/closing-verification")
        const asked = await ensureClosingAttestationAsked(supabase as never, { brokerageId: params.brokerageId, transactionId: params.transactionId })
        if (!asked.ok) console.error(`[stage-progression] closing question not asked for ${params.transactionId} (the close still holds on it): ${asked.error}`)
      }
    } catch (e) {
      console.error("[stage-progression] closing question ask failed (the close still holds on it):", e instanceof Error ? e.message : String(e))
    }

    // ── Buyer move-in concierge (Deal Coordinator) ────────────────────────────
    // Entering CLOSING_PREP is when the buyer's second job begins — turn on utilities, change address,
    // book movers. Stand up the dated move-in checklist now so the guided-DIY concierge (and the
    // handoff recommendation) is ready before move-in. Buyer-side only; best-effort — never blocks the
    // stage advance. The Utility Connect EXTERNAL handoff stays gated behind a feature flag.
    try {
      const { ensureBuyerMoveCase } = await import("@/lib/transactions/buyer-move")
      await ensureBuyerMoveCase(supabase, {
        transactionId: params.transactionId,
        brokerageId: params.brokerageId,
      })
    } catch (e) {
      console.error("[stage-progression] buyer move-case ensure failed:", e)
    }

    // ── Proactive closing-cost push (Deal Coordinator) ────────────────────────
    // The buyer closing-cost estimator + portal card (BuyerClosingCostsCard on
    // /portal/[contactId]/transaction/[transactionId]) already exist, but nothing pushed them —
    // entering CLOSING_PREP is exactly when "what do I actually bring to closing?" becomes the
    // buyer's live question. Propose a GATED client message (proposeClientMessage — a human
    // approves; nothing auto-sends) deep-linking the existing card. Idempotent per transaction
    // via the rationale tag. Buyer-side only: skipped when we don't represent the buyer
    // (deal_type seller/sale) or the deal has no price yet — the card itself renders nothing
    // without a price, so we never push a hollow estimate. Best-effort, never blocks the advance.
    try {
      const { data: txForCosts } = await supabase
        .from("transactions")
        .select("buyer_contact_id, contact_id, purchase_price, deal_type, property_address, property_state")
        .eq("id", params.transactionId)
        .eq("brokerage_id", params.brokerageId)
        .maybeSingle()
      const buyerContactId = (txForCosts?.buyer_contact_id ?? txForCosts?.contact_id ?? null) as string | null
      const dealType = String(txForCosts?.deal_type ?? "")
      const price = Number(txForCosts?.purchase_price ?? 0)
      const costsTag = `[CLOSING_COSTS_READY] [${params.transactionId}]`
      if (buyerContactId && Number.isFinite(price) && price > 0 && dealType !== "seller") {
        const { data: dupMsg } = await supabase
          .from("agent_client_messages")
          .select("id")
          .eq("brokerage_id", params.brokerageId)
          .ilike("rationale", `%${costsTag}%`)
          .limit(1)
          .maybeSingle()
        if (!dupMsg) {
          const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
          await proposeClientMessage({
            brokerageId: params.brokerageId,
            agentKind: "deal_coordinator",
            entityType: "transaction",
            entityId: params.transactionId,
            recipientContactId: buyerContactId,
            audience: "buyer",
            subject: "Your estimated closing costs are ready",
            body: `Your estimated closing costs are ready — a plain-numbers breakdown of what to plan for beyond your down payment${txForCosts?.property_address ? ` on ${txForCosts.property_address}` : ""}. Each line is labeled with where its number comes from: your lender's real terms where we have them, and ${txForCosts?.property_state ? `${txForCosts.property_state} closing conventions (a labeled regional estimate)` : "your state's closing conventions (a labeled regional estimate)"} where we don't — your lender's Loan Estimate is the authority on the lender lines. Walk through them before closing day so nothing at the table is a surprise: open your deal page at /portal/${buyerContactId}/transaction/${params.transactionId} and look for "Your closing costs, in plain numbers." Questions on any line? Just reply — happy to go through it together.`,
            rationale: `${costsTag} — the deal entered closing prep; the buyer's closing-cost estimate card is live on their portal and this is the moment they need it. Drafted for approval, never auto-sent.`,
            channel: "portal",
            outreachReason: "milestone_update",
          })
        }
      }
    } catch (e) {
      console.error("[stage-progression] closing-cost push propose failed:", e)
    }
  } else if (params.targetStage === "CLOSED") {
    // Trigger final commission calculation
    const { calculateCommission } = await import("@/lib/commission/engine")
    await calculateCommission({
      transactionId: params.transactionId,
      brokerageId: params.brokerageId,
      calculationMode: 'final',
      triggeredBy: params.userId
    }).catch(error => {
      console.error("[stage-progression] Final commission calculation failed:", error)
    })

    // ── AMOUNT SET IN STONE AT CLOSE (close ≠ paid) ───────────────────────────
    // The deal is CLOSED (final CD, both signed). The final calc above FROZE the commission amount —
    // it can't change now. Close does NOT pay: the ledger tracks the money AFTER close (the brokerage
    // receives the deposit at the closing table, then disburses the agent's split; 'paid' is stamped
    // at DISBURSEMENT, not here). For a NON-CDA brokerage there is no CDA broker-sign, so closing the
    // deal auto-APPROVES the earnings record (pending → approved) to keep the later disbursement path
    // uniform; a CDA brokerage was already approved by the broker's CDA signature. Best-effort.
    try {
      const { finalizeCommissionAtClose } = await import("@/lib/commission/reconcile-tracking")
      await finalizeCommissionAtClose(supabase, {
        transactionId: params.transactionId,
        brokerageId:   params.brokerageId,
        actorUserId:   params.userId,
      })
    } catch (e) {
      console.error("[stage-progression] commission finalize-on-close failed:", e)
    }

    // TOMBSTONE (wave 152, lane 152G): "CLOSING WITHOUT A CDA — the closing question asked INFORMATIONALLY after the close" (wave 151,
    //    lane 151K; OWNER-SQL §L L6.2 option (b)) stood here: the deal closed first, then a non-blocking row asked whether any executed
    //    change was unrecorded (keyed on finalizeCommissionAtClose's `offersCda`). The owner ruled (2026-11-11) "that is not
    //    informational". SURVIVOR: canAdvanceStage step 8b (lib/transactions/stage-progression.ts, this file) asks the same question
    //    through the same writer (lib/commission/closing-verification.ts ensureClosingAttestationAsked) as a BLOCKING row BEFORE the
    //    close and holds the close until it is answered "no"; the CLOSING_PREP entry below asks it early. Nothing here creates a CDA,
    //    asserts funds received or releases a payout — the funds-received gate and CLOSED / PAYOUT PENDING stand.

    // ── CLOSING-COST ACCURACY FLYWHEEL (owner round 34, rec 5) ────────────────
    // The deal just CLOSED. If a scanned Closing Disclosure is on the document
    // kernel rail, grade the regional closing-cost estimate against the CD's
    // provenance-checked extracted figures and record one accuracy observation
    // (per-state report on the superadmin platform page arms the yearly finance
    // review — the convention table itself stays code and is never auto-tuned).
    // The recorder is honest at every exit (no CD / no state / no mappable
    // figure → nothing recorded) and idempotent. Best-effort; never blocks close.
    try {
      const { recordClosingCostAccuracy } = await import("@/lib/offers/closing-cost-accuracy")
      await recordClosingCostAccuracy(supabase as any, {
        transactionId: params.transactionId,
        brokerageId: params.brokerageId,
      })
    } catch (e) {
      console.error("[stage-progression] closing-cost accuracy observation failed:", e)
    }

    // ── NET-SHEET SURPRISE GUARD at close (drift fix, round 34 audit) ─────────
    // The guard's only previous trigger lived in lib/documents/auto-filer.ts,
    // which has no runtime callers — so the seller estimate-vs-settlement
    // reconciliation never actually fired. Close is the moment the final
    // settlement figures exist; the runner is idempotent, read-only on the deal,
    // and no-ops honestly when no settlement document/figures are on file.
    try {
      const { runNetSheetSurpriseGuard } = await import("@/lib/net-sheet/net-sheet-guard-runner")
      // agentUserId intentionally omitted — the runner alerts the transaction's
      // own agent (t.agent_id), not whoever clicked the stage change.
      await runNetSheetSurpriseGuard({
        brokerageId: params.brokerageId,
        transactionId: params.transactionId,
      })
    } catch (e) {
      console.error("[stage-progression] net-sheet surprise guard failed:", e)
    }

    // ── Session D: Close Listing requirements ─────────────────────────────────
    // 1. Get transaction to find seller_contact_id and listing_id
    const { data: closedTxn, error: closedTxnErr } = await supabase
      .from("transactions")
      .select("seller_contact_id, buyer_contact_id, contact_id, listing_id, close_date, brokerage_id, agent_id")
      .eq("id", params.transactionId)
      .eq("brokerage_id", params.brokerageId)
      .maybeSingle()
    if (closedTxnErr) console.error(`[stage-progression] closed transaction re-read REFUSED (${closedTxnErr.message}) — the close landed; the post-close fan-out below runs on what could be read`)

    // ── THE CLOSE IS AN EVENT (wave 144, lane 144B) ───────────────────────────
    // lib/kernel/transactions.ts closeTransactionCommand — the other close door — emits TRANSACTION_CLOSED and
    // DEAL_CLOSED. This door (the GATED one) emitted only TRANSACTION_STAGE_CHANGED, so for a deal closed through the
    // stage machine the post-close sequences (campaign_sequences trigger_event 'transaction_closed'), the portal
    // "Closed!" cards (event-fanout), the deal_closed notification rules, tenant webhooks, gamification and the
    // journey resume (JOURNEY_PROGRESS_CONTRACT: "Journey resumes on transaction.closed") never fired. Same events,
    // same payload shape as the kernel close; a per-transaction dedupe key so one closing fans out once. Best-effort:
    // the close already landed.
    try {
      const { emitKernelEvent } = await import("@/lib/kernel/emit")
      const { KernelEvent } = await import("@/lib/kernel/events")
      for (const event of [KernelEvent.TRANSACTION_CLOSED, KernelEvent.DEAL_CLOSED]) {
        const emitted = await emitKernelEvent({
          event,
          brokerageId:     params.brokerageId,
          entityType:      "transaction",
          entityId:        params.transactionId,
          transactionId:   params.transactionId,
          listingId:       (closedTxn?.listing_id as string | null) ?? undefined,
          buyerContactId:  (closedTxn?.buyer_contact_id as string | null) ?? undefined,
          sellerContactId: (closedTxn?.seller_contact_id as string | null) ?? undefined,
          actorUserId:     params.userId,
          agentUserId:     params.userId,
          metadata:        { reason: params.reason ?? null, close_date: closedOn, closed_via: "stage_machine" },
          dedupeKey:       `${event}:${params.transactionId}`,
          dedupeWindowSec: 7 * 86_400,
        })
        if (emitted.error) console.error(`[stage-progression] ${event} for transaction ${params.transactionId}: ${emitted.error}`)
      }
    } catch (e) {
      console.error("[stage-progression] TRANSACTION_CLOSED / DEAL_CLOSED emit failed (non-blocking):", e)
    }

    // ── AI-PREDICTION CLOSE-TIME GRADER (owner round 36) ──────────────────────
    // The deal just CLOSED — the one moment the real outcome exists. Stamp
    // actual_outcome on every ungraded transaction-entity ai_predictions row
    // (frozen win-probability snapshots + deal_close_probability calls) so the
    // deal_outcome accuracy rail grades from real events only, and mark the
    // deal's contacts' lead_conversion predictions converted (ledger
    // completeness — deliberately NOT rail-graded; positives-only would be
    // survivorship). Idempotent; best-effort — grading never blocks a close.
    try {
      const { gradeTransactionPredictionOutcomes, markLeadConversionOutcomes } =
        await import("@/lib/analytics/ai-prediction-outcomes")
      const outcomeDate = (closedTxn?.close_date as string | null) ?? new Date().toISOString()
      await gradeTransactionPredictionOutcomes(supabase as any, {
        transactionId: params.transactionId,
        outcome: "closed",
        outcomeDate,
      })
      await markLeadConversionOutcomes(supabase as any, {
        contactIds: [closedTxn?.contact_id, closedTxn?.buyer_contact_id, closedTxn?.seller_contact_id],
        transactionId: params.transactionId,
        outcomeDate,
      })
    } catch (e) {
      console.error("[stage-progression] ai-prediction close-time grading failed:", e)
    }

    // 2. CONTACT → LIFETIME, THROUGH THE ONE WRITER (wave 144, lane 144B — §1 case 1: the duplicate merged onto the
    //    survivor). TOMBSTONE: an inline `contacts.update({ contact_type: lifetime_customer, lifecycle_state: … })` for
    //    the SELLER only stood here. It (a) never converted the BUYER of a deal closed through the stage machine,
    //    (b) ignored the tenant's lifetime_conversion policy, so a brokerage that holds conversion until the agent's
    //    payout is recorded ("CLOSED / PAYOUT PENDING", owner wave 142) was converted anyway, and (c) scheduled no
    //    post-close touchpoints. SURVIVOR: lib/kernel/lifetime-conversion.ts — lifetimeConversionVerdict +
    //    promoteDealContactsToLifetime (both parties, both columns, tenant-pinned, COUNTED, the touchpoint schedule
    //    ONCE per transaction) or holdLifetimeConversionPendingPayout, the exact sequence closeTransactionCommand runs,
    //    released later by markCommissionPaid → releaseLifetimeConversionOnPayout. The close itself is the verified
    //    closing (canAdvanceStage above gated it); its records are the ones that gate requires.
    let sellerConvertedToLifetime = false
    const lifetimeContactIds = [closedTxn?.buyer_contact_id, closedTxn?.seller_contact_id]
      .filter((id): id is string => typeof id === "string" && id.length > 0)
    if (lifetimeContactIds.length > 0) {
      try {
        const { readLifetimeConversionPolicy, lifetimeConversionVerdict, promoteDealContactsToLifetime, holdLifetimeConversionPendingPayout } =
          await import("@/lib/kernel/lifetime-conversion")
        const policy = await readLifetimeConversionPolicy(supabase, params.brokerageId)
        const verdict = lifetimeConversionVerdict({ closed: true, requiredRecordsComplete: true, payoutVerified: false, requirePayoutVerified: policy.requirePayoutVerified })
        // agents.id of the DEAL's agent (transactions.agent_id FKs agents) — the touchpoints belong to the agent on the
        // deal, never to whoever clicked the stage change.
        const agentRecordId = (closedTxn?.agent_id as string | null) ?? null
        if (verdict.action === "convert") {
          const promotion = await promoteDealContactsToLifetime(supabase, {
            brokerageId: params.brokerageId, transactionId: params.transactionId, contactIds: lifetimeContactIds,
            agentRecordId, closeDate: closedOn,
          })
          for (const e of promotion.errors) console.error(`[stage-progression] lifetime conversion at close: ${e}`)
          // COUNTED (§3): every party on the deal matched — the seller is a lifetime customer now.
          sellerConvertedToLifetime = !!closedTxn?.seller_contact_id && promotion.promoted === lifetimeContactIds.length
        } else {
          const hold = await holdLifetimeConversionPendingPayout(supabase, { brokerageId: params.brokerageId, transactionId: params.transactionId, contactIds: lifetimeContactIds, agentRecordId })
          if (hold.error) console.error(`[stage-progression] lifetime conversion HOLD (${verdict.label}) not recorded: ${hold.error}`)
        }
      } catch (e) {
        console.error("[stage-progression] lifetime conversion step failed:", e instanceof Error ? e.message : String(e))
      }
    }

    if (closedTxn?.seller_contact_id) {
      // Promote the past client into the FB retargeting audiences (brokerage + agent) —
      // past clients are the highest-ROI referral/repeat + lookalike-seed audience, and the
      // lifetime transition previously had no audience hook. Consent-gated, idempotent,
      // non-blocking (a sync hiccup never blocks closing the deal). Only once the seller IS a
      // lifetime customer: a conversion the tenant holds until payout is not one yet.
      if (sellerConvertedToLifetime) {
        try {
          const { onContactBecameLifetimeForAudience } = await import("@/lib/audiences/audience-sync")
          void onContactBecameLifetimeForAudience({
            contactId: closedTxn.seller_contact_id, brokerageId: params.brokerageId,
          }).catch((e) => console.error("[stage-progression] lifetime audience promote failed:", e))
        } catch { /* best-effort */ }

        // Content channel — keep the past client on the AGENT's newsletter (source 'auto_lifetime').
        try {
          const { enrollContactInNewsletter } = await import("@/lib/content/newsletter-enrollment")
          void enrollContactInNewsletter({ contactId: closedTxn.seller_contact_id, brokerageId: params.brokerageId, tier: "lifetime" })
            .catch((e) => console.error("[stage-progression] lifetime newsletter enroll failed:", e))
        } catch { /* best-effort */ }
      }

      // 3. Grant portal access to the sold listing view if not already enabled
      //    Tenant comes from the TRANSACTION record this grant hangs off —
      //    closedTxn.brokerage_id, which the select above already constrained
      //    to params.brokerageId, so the row cannot carry a tenant the deal
      //    doesn't belong to. Unstamped it would be readable AND writable by
      //    every brokerage (`brokerage_id IS NULL OR …` policy), which for a
      //    portal-access grant means any tenant could toggle a client's portal.
      await sentinelWrite(supabase, supabase
        .from("contact_portal_modules")
        .upsert({
          brokerage_id: closedTxn.brokerage_id,
          contact_id: closedTxn.seller_contact_id,
          module_key: "sold_listing",
          is_enabled: true,
          // FKs agents(id), not users(id) — a raw user id is FK-rejected (agent-identity rule).
          enabled_by_agent_id: await resolveAgentId(supabase, params.userId),
          enabled_at: new Date().toISOString(),
        }, { onConflict: "contact_id,module_key" }), { table: "contact_portal_modules", flow: "contact_portal_modules_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
    }

    // 4. Mark the listing as sold
    if (closedTxn?.listing_id) {
      const { error: listingSoldErr } = await supabase
        .from("listings")
        .update({
          status: "sold",
          lifecycle_stage: "CLOSED",
          stage_updated_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", closedTxn.listing_id)
        .eq("brokerage_id", params.brokerageId)
      if (listingSoldErr) console.error(`[stage-progression] listing NOT marked sold on close: ${listingSoldErr.message}`)

      // A newly-closed listing grades the listing_price accuracy rail — drop the
      // accuracy-gate's cached verdicts so autonomy reflects the new track record
      // without waiting out the TTL or a process restart. Best-effort.
      try {
        const { __clearAccuracyGateCache } = await import("@/lib/managers/accuracy-gate")
        __clearAccuracyGateCache()
      } catch { /* cache invalidation is never load-bearing */ }
    }

    // 5. TOMBSTONE (wave 143, lane 143E): "Auto-schedule review request draft (5 days post-close)" — this hook drafted a
    //    `pending` review_requests row at the stage move AND wrote a reminder activity a hard-coded 5 days out (ignoring
    //    the tenant's review_request_delay_days). The pending row then made the review-request-on-close cron skip the
    //    client (its dedupe was "any review_requests row for this contact"), so the autonomous ask never went out; the
    //    reminder told the agent to send a draft nobody had reviewed. SURVIVOR: lib/reputation/review-ask.ts
    //    askForReviewAtClose — the ONE path from a verified closing (status closed | funded) to a sent ask, called by
    //    app/api/cron/review-request-on-close once the tenant's delay has elapsed. Nothing is written here: the closing
    //    IS the trigger, and the engine owns timing, duplicates, platform, copy screening and the send.
  } else if (params.targetStage === "LOST") {
    // ── AI-PREDICTION CLOSE-TIME GRADER, lost side (owner round 36) ───────────
    // LOST is the other REAL terminal event — grading only wins would inflate
    // every probability rail. Stamp the loss on every ungraded transaction-
    // entity prediction for this deal. Idempotent; never blocks the stage move.
    try {
      const { gradeTransactionPredictionOutcomes } = await import("@/lib/analytics/ai-prediction-outcomes")
      await gradeTransactionPredictionOutcomes(supabase as any, {
        transactionId: params.transactionId,
        outcome: "lost",
        outcomeDate: new Date().toISOString(),
      })
    } catch (e) {
      console.error("[stage-progression] ai-prediction lost-grading failed:", e)
    }
  }

  return {
    success: true,
    newStage: params.targetStage
  }
}
