"use server"

/**
 * Transaction milestone actions — agent / TC facing wrappers around the
 * canonical milestone-service helpers. Each one:
 *   1. Updates the transaction row (where the structured field lives)
 *   2. Calls completeMilestone / setMilestoneDate which fans out to
 *      buyer / seller / lender / title portals via emitTransactionEvent
 *      (already wired in milestone-service.ts).
 *
 * Created to cover the appraisal / walkthrough / repair lifecycle paths
 * that the kernel event enum already names but didn't have action mutators:
 *   - APPRAISAL_COMPLETED
 *   - WALKTHROUGH_DUE / final_walkthrough_scheduled
 *   - LISTING_REPAIR_COMPLETED
 *
 * All actions are brokerage-scoped via auth; agents may only mutate
 * transactions in their own brokerage.
 */

import type { createServiceClient } from "@/lib/supabase/service" // type only: every door here writes on the service client AFTER the deal desk
import { revalidatePath } from "next/cache"
import {
  completeMilestone,
  overrideMilestone,
  setMilestoneDate,
} from "@/lib/transactions/milestone-service"
import { requireOverrideActor } from "@/lib/kernel/portal-auth"
import { usd } from "@/lib/format/money"

interface ScopedParams {
  transactionId: string
  brokerageId:   string
}

// ─── Generic complete + override ─────────────────────────────────────────────
// Thin agent-facing wrappers used by the milestone row UI. completeMilestone
// + overrideMilestone in lib/transactions/milestone-service already handle
// deadline mirror, lifecycle audit log, and fan-out — the wrappers just add
// brokerage scope verification + revalidation.

export interface CompleteMilestoneActionParams extends ScopedParams {
  milestoneName: string
  /** MERGED (wave 155, lane 155R28): the optional completion note of the retired app/actions/transactions.ts completeMilestone. */
  notes?: string
}

export async function completeMilestoneAction(
  params: CompleteMilestoneActionParams,
): Promise<{ success: boolean; error?: string }> {
  // WAVE 155: the tenant is the SESSION's (the body's brokerageId is only a CLAIM) and the seat must be on THE DEAL DESK for this
  // deal — lib/transactions/role-guard.ts decideDealDesk, the stage machine's own gate, asked through dealDeskFor at the foot of
  // this file. It reads the deal in the session's tenant on the service client and refuses a seat that does not work it:
  // a vendor or contact seat, an agent on someone else's deal, a team lead outside their team. Until this, the door proved the
  // deal with a read on the caller's row-security client, which an assigned vendor seat passes.
  const desk = await dealDeskFor(params.transactionId, params.brokerageId)
  if (!desk.ok) return { success: false, error: desk.error }
  const auth = { brokerageId: desk.brokerageId, userId: desk.userId }




  try {
    await completeMilestone({
      transactionId: params.transactionId,
      brokerageId:   auth.brokerageId,
      milestoneName: params.milestoneName,
      completedBy:   auth.userId,
      notes:         params.notes,
    })
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Milestone complete failed" }
  }

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true }
}

export interface OverrideMilestoneActionParams extends ScopedParams {
  milestoneName:   string
  overrideReason:  string
}

/**
 * Override an overdue / blocked milestone. Requires broker / admin /
 * superadmin / compliance via requireOverrideActor, plus a written reason
 * (min 10 chars) for the audit trail. Writes 'milestone.overridden'
 * lifecycle event.
 */
export async function overrideMilestoneAction(
  params: OverrideMilestoneActionParams,
): Promise<{ success: boolean; error?: string }> {
  let overrideCtx
  try {
    overrideCtx = await requireOverrideActor(params.overrideReason)
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Override authorization failed" }
  }
  const claim = decideClaimedTenant({ actingBrokerageId: overrideCtx.brokerageId, claimedBrokerageId: params.brokerageId }); if (!claim.ok) { // lane 93A: the ONE claimed-tenant decision table (§6), not a hand-rolled copy; the write carries the SESSION's brokerage
    return { success: false, error: "Brokerage mismatch" }
  }
  // Wave 159 lane A2: the override role is not reach. requireOverrideActor answers "may this seat override at all"; the ONE deal
  // desk answers "may this seat work THIS deal" (office-aware: a broker overrides only inside the offices they oversee). Its
  // refusal is relayed in English (desk.reason), never as a code.
  {
    const { decideDealDesk } = await import("@/lib/transactions/role-guard")
    const desk = await decideDealDesk({ userId: overrideCtx.userId, role: overrideCtx.userType ?? "", brokerageId: claim.brokerageId, transactionId: String(params.transactionId ?? "") })
    if (!desk.allowed) return { success: false, error: desk.reason }
  }

  try {
    await overrideMilestone({
      transactionId: params.transactionId,
      brokerageId:   claim.brokerageId,
      milestoneName: params.milestoneName,
      overrideBy:    overrideCtx.userId,
      overrideReason: overrideCtx.reason,
    })
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Override failed" }
  }

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true }
}

// ─── Appraisal completion ────────────────────────────────────────────────────

export interface MarkAppraisalCompleteParams extends ScopedParams {
  appraisalValue?:    number
  appraisalReportUrl?: string
  appraiserName?:     string
}

export async function markAppraisalCompleteAction(
  params: MarkAppraisalCompleteParams,
): Promise<{ success: boolean; error?: string }> {
  const desk = await dealDeskFor(params.transactionId, params.brokerageId)
  if (!desk.ok) return { success: false, error: desk.error }
  const tenantId = desk.brokerageId

  // (This door used to "verify the transaction belongs to the caller's brokerage" here, from the request body.)
  // THE DEAL DESK (wave 155) — lib/transactions/role-guard.ts decideDealDesk, the stage machine's own gate, asked through
  // dealDeskFor at the foot of this file. The tenant is the SESSION's (the body's brokerageId is only a claim), the deal is
  // read in it, and the seat must be one that works this deal. This door used to prove the deal with a read on the
  // caller's row-security client, which an assigned vendor seat passes. Writes below run on the service client, pinned
  // to this deal and tenant: gate first, then the service client (CLAUDE.md §4).
  const supabase = desk.db
  const user = { id: desk.userId }

  // Update structured appraisal fields on transactions row
  const updatePayload: Record<string, unknown> = {
    appraisal_completed_date: new Date().toISOString().slice(0, 10),
  }
  if (params.appraisalValue != null) updatePayload.appraisal_value = params.appraisalValue
  const { error: appraisalErr } = await supabase
    .from("transactions")
    .update(updatePayload)
    .eq("id", params.transactionId)
    .eq("brokerage_id", tenantId)
  if (appraisalErr) return { success: false, error: `Could not record the appraisal on the transaction: ${appraisalErr.message}` }

  // Complete the appraisal_completed milestone — fan-out fires here.
  try {
    await completeMilestone({
      transactionId: params.transactionId,
      brokerageId:   tenantId,
      milestoneName: "appraisal_completed",
      completedBy:   user.id,
    })
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Milestone complete failed" }
  }

  // THE PRODUCER OF KernelEvent.APPRAISAL_COMPLETED. Its portal template ("Appraisal
  // complete — your agent will review the value with you") existed with no emitter:
  // completeMilestone above emits the GENERIC MILESTONE_COMPLETED, whose template is
  // inspection-worded. The appraisal-specific event fires here, at the fact-point,
  // through the same canonical transaction emitter as APPRAISAL_ORDERED / _GAP below.
  // Best-effort — the milestone completion above is the record.
  try {
    const { emitTransactionEvent } = await import("@/lib/kernel/transactions")
    const { KernelEvent } = await import("@/lib/kernel/events")
    await emitTransactionEvent({
      event:       KernelEvent.APPRAISAL_COMPLETED,
      brokerageId: tenantId,
      entityId:    params.transactionId,
      actorUserId: user.id,
      metadata: {
        appraisal_completed_date: updatePayload.appraisal_completed_date,
        appraisal_value:          params.appraisalValue ?? null,
        appraiser_name:           params.appraiserName ?? null,
        appraisal_report_url:     params.appraisalReportUrl ?? null,
      },
    })
  } catch (err) {
    console.error("[markAppraisalCompleteAction] APPRAISAL_COMPLETED emit failed (non-blocking):", err)
  }

  // ── Appraisal-came-in-low detector (silent-risk close) ─────────────────────
  // Recording the value used to be the END of the story — nothing ever compared
  // it to the contract price. Compare here, and when it's short: emit the real
  // APPRAISAL_GAP_DETECTED kernel event (staff notify + the calm buyer/seller
  // portal cards) and convene the deal-save huddle. Best-effort — the milestone
  // completion above must never fail on the detector.
  if (params.appraisalValue != null) {
    try {
      await runAppraisalGapDetection({
        transactionId:  params.transactionId,
        brokerageId:    tenantId,
        actorUserId:    user.id,
        appraisalValue: params.appraisalValue,
      })
    } catch (err) {
      console.error("[markAppraisalCompleteAction] appraisal-gap detection failed (non-blocking):", err)
    }
  }

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true }
}

// Not exported ('use server' files may only export async Server Actions; this is an
// internal helper of markAppraisalCompleteAction).
//
// THE GAP RULE: any shortfall triggers (there is no "small enough to ignore" —
// severity lives in the copy + huddle risk level, which scale with the % gap).
// Price source: transactions.purchase_price — the canonical contract price column
// (per lib/kernel/transactions.ts: "purchase_price (not contract_price)").
// Idempotent per (transaction, appraisal value) via the lifecycle_events ledger:
// re-marking the same value never re-fires; a CORRECTED value fires fresh.
async function runAppraisalGapDetection(args: {
  transactionId:  string
  brokerageId:    string
  actorUserId:    string
  appraisalValue: number
}): Promise<void> {
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()

  const { data: tx } = await svc
    .from("transactions")
    .select("purchase_price, deal_name, property_address, property_city, property_state, property_zip, loan_amount, earnest_money")
    .eq("id", args.transactionId)
    .eq("brokerage_id", args.brokerageId)
    .maybeSingle()

  // Null-guarded: no contract price on file (or unparsable) → nothing to compare against.
  const contractPrice = Number((tx as { purchase_price?: number | string | null } | null)?.purchase_price ?? 0)
  if (!tx || !Number.isFinite(contractPrice) || contractPrice <= 0) return
  if (!Number.isFinite(args.appraisalValue) || args.appraisalValue <= 0) return
  if (args.appraisalValue >= contractPrice) return  // appraisal met/beat the price — no gap

  const gapAmount = contractPrice - args.appraisalValue
  const gapPct    = Math.round((gapAmount / contractPrice) * 1000) / 10

  // Idempotency — the emitted event's own ledger row is the dedupe key. emitTransactionEvent
  // writes lifecycle_events with our metadata, so an identical (transaction, appraisal_value)
  // detection has a row here and is skipped.
  const { data: already } = await svc
    .from("lifecycle_events")
    .select("id")
    .eq("entity_type", "transaction")
    .eq("entity_id", args.transactionId)
    .eq("event_type", "appraisal_gap_detected")
    .contains("metadata", { appraisal_value: args.appraisalValue })
    .limit(1)
    .maybeSingle()
  if (already) return

  // Severity scales with the % gap — one framing token drives both portal-card copy
  // (via {gap_framing}) and the huddle's risk level.
  const gapFraming =
    gapPct >= 5 ? "a significant gap" : gapPct >= 2 ? "a meaningful gap" : "a modest gap"
  // TOMBSTONE (§1.1, 2026-09-08): local `usd` lived here; survivor lib/format/money.ts:usd

  // (a) The REAL kernel event: staff notifications (default rules resolve agent + TC for
  // appraisal events) + the APPRAISAL_GAP_DETECTED portal template in event-fanout — the
  // calm "appraisal came in at $X vs $Y — here are the paths forward" card to the buyer,
  // and the seller-appropriate version on inside (dual) deals.
  const { emitTransactionEvent } = await import("@/lib/kernel/transactions")
  const { KernelEvent }          = await import("@/lib/kernel/events")
  await emitTransactionEvent({
    event:       KernelEvent.APPRAISAL_GAP_DETECTED,
    brokerageId: args.brokerageId,
    entityId:    args.transactionId,
    actorUserId: args.actorUserId,
    metadata: {
      appraisal_value:     args.appraisalValue,
      contract_price:      contractPrice,
      gap_amount:          gapAmount,
      gap_pct:             gapPct,
      appraisal_value_fmt: usd(args.appraisalValue),
      contract_price_fmt:  usd(contractPrice),
      gap_amount_fmt:      usd(gapAmount),
      gap_framing:         gapFraming,
    },
  })

  // (b) Convene the deal-save huddle through its EXISTING contract: an appraisal shortfall
  // is a failing LENDER (valuation/financing) component, which runDealSaveHuddle routes to
  // the Finance Manager over the manager-signals bus. The huddle is idempotent per open
  // (deal, manager) signal, so a re-detection while the signal is open never double-convenes.
  // Best-effort — the kernel event above already informed the humans.
  try {
    const { runDealSaveHuddle } = await import("@/lib/kernel/deal-save-huddle")
    const dealRow = tx as { deal_name?: string | null; property_address?: string | null }
    await runDealSaveHuddle({
      transactionId: args.transactionId,
      brokerageId:   args.brokerageId,
      riskLevel:     gapPct >= 5 ? "critical" : "at_risk",
      components: [{
        category: "LENDER",
        score:    0,
        issues: [
          `Appraisal came in low: ${usd(args.appraisalValue)} vs ${usd(contractPrice)} contract (${gapFraming} — ${usd(gapAmount)}, ${gapPct}%). Paths: renegotiate price, buyer covers the difference, or challenge the appraisal with comps — confirm the lender's read and the appraisal-contingency clock.`,
        ],
      }],
      dealName: dealRow?.deal_name ?? dealRow?.property_address ?? null,
    }, svc)
  } catch (err) {
    console.error("[runAppraisalGapDetection] deal-save huddle convene failed (non-blocking):", err)
  }

  // (c) THE APPRAISAL-GAP NEGOTIATION COPILOT — the huddle above tells the deal team a gap
  // exists; the copilot hands the AGENT the three priced plays (seller reduces / buyer covers
  // the gap in cash / meet-in-the-middle-or-re-appraise) WITH supporting comps, delivered as an
  // agent-facing transaction task so they walk into the negotiation prepared. Idempotent per
  // (transaction, appraisal value). Best-effort — the humans were already informed by (a)/(b).
  try {
    const { runAppraisalNegotiationCopilot } = await import("@/lib/kernel/appraisal-negotiation")
    const propRow = tx as {
      deal_name?: string | null; property_address?: string | null; property_city?: string | null
      property_state?: string | null; property_zip?: string | null
      loan_amount?: number | string | null; earnest_money?: number | string | null
    }
    await runAppraisalNegotiationCopilot({
      transactionId:   args.transactionId,
      brokerageId:     args.brokerageId,
      appraisalValue:  args.appraisalValue,
      contractPrice:   contractPrice,
      loanAmount:      propRow.loan_amount != null ? Number(propRow.loan_amount) : null,
      earnestMoney:    propRow.earnest_money != null ? Number(propRow.earnest_money) : null,
      dealName:        propRow.deal_name ?? null,
      propertyAddress: propRow.property_address ?? null,
      propertyCity:    propRow.property_city ?? null,
      propertyState:   propRow.property_state ?? null,
      propertyZip:     propRow.property_zip ?? null,
    }, svc)
  } catch (err) {
    console.error("[runAppraisalGapDetection] negotiation copilot failed (non-blocking):", err)
  }

  // (d) DELIBERATIVE EMITTER (round 36, closing_money_and_risk): an appraisal gap is the
  // canonical money-vs-close-date-vs-exposure tradeoff the registry marks deliberative —
  // raise the governed cross-manager referral so the deal's co-managers ARGUE the response
  // (seller reduces / buyer covers / split-or-reappraise) with grounded positions, one
  // bounded rebuttal round, a stated resolution and honest dissent, all persisted on the
  // referral row and rendered on the manager-trust surface. Recency-deduped per transaction
  // over the bus ledger (the (already) idempotency gate above also protects re-marks).
  // Best-effort — the humans were already informed by (a)/(b)/(c).
  try {
    const { raiseReferralDeduped } = await import("@/lib/managers/cross-referral")
    const dealRow = tx as { deal_name?: string | null; property_address?: string | null }
    const dealLabel = dealRow?.deal_name ?? dealRow?.property_address ?? "the deal"
    await raiseReferralDeduped({
      brokerageId: args.brokerageId,
      fromManager: "deal_coordinator",
      toManager: "finance_manager",
      collabDomain: "closing_money_and_risk",
      ask: `Appraisal on ${dealLabel} came in at ${usd(args.appraisalValue)} vs ${usd(contractPrice)} contract (${gapFraming} — ${usd(gapAmount)}, ${gapPct}%). ` +
        `Argue the response: seller reduces vs buyer covers vs split-or-reappraise — the close date, the commission math, and the contingency exposure all pull differently.`,
      entityType: "transaction",
      entityId: args.transactionId,
      payload: { appraisal_value: args.appraisalValue, gap_amount: gapAmount, gap_pct: gapPct },
      dedupe: { appraisal_gap_txn: args.transactionId },
    }, svc)
  } catch (err) {
    console.error("[runAppraisalGapDetection] deliberative referral failed (non-blocking):", err)
  }
}

// ─── Appraisal ordered (the PREVENTION coaching moment) ──────────────────────
// PAIRS with markAppraisalCompleteAction's gap detector above: that fires AFTER
// a low value lands; this fires BEFORE — when the appraisal is ORDERED — to coach
// the LISTING agent to be present and bring the appraiser packet. Kept as a
// SEPARATE action + separate lib so it never collides with the appraisal-gap
// path in this file.

export interface MarkAppraisalOrderedParams extends ScopedParams {
  appraisalOrderedDate?: string  // YYYY-MM-DD; defaults to today
  lenderName?:           string
  loanOfficerName?:      string
}

export async function markAppraisalOrderedAction(
  params: MarkAppraisalOrderedParams,
): Promise<{ success: boolean; error?: string; packet?: { fired: boolean; reason: string; pdfUrl?: string | null; taskId?: string | null } }> {
  const desk = await dealDeskFor(params.transactionId, params.brokerageId)
  if (!desk.ok) return { success: false, error: desk.error }
  const tenantId = desk.brokerageId

  // THE DEAL DESK (wave 155) — lib/transactions/role-guard.ts decideDealDesk, the stage machine's own gate, asked through
  // dealDeskFor at the foot of this file. The tenant is the SESSION's (the body's brokerageId is only a claim), the deal is
  // read in it, and the seat must be one that works this deal. This door used to prove the deal with a read on the
  // caller's row-security client, which an assigned vendor seat passes. Writes below run on the service client, pinned
  // to this deal and tenant: gate first, then the service client (CLAUDE.md §4).
  const supabase = desk.db
  const user = { id: desk.userId }

  const orderedDate = params.appraisalOrderedDate ?? new Date().toISOString().slice(0, 10)

  // Record the order on the lender row (canonical home for appraisal_ordered_date).
  try {
    const { updateLenderState } = await import("@/lib/kernel/transactions")
    await updateLenderState({
      transactionId:        params.transactionId,
      brokerageId:          tenantId,
      appraisalOrderedDate: orderedDate,
      lenderName:           params.lenderName,
      loanOfficerName:      params.loanOfficerName,
    })
  } catch (err) {
    console.error("[markAppraisalOrderedAction] updateLenderState failed (non-blocking):", err)
  }

  // Complete the appraisal_ordered milestone — canonical fan-out fires here.
  try {
    await completeMilestone({
      transactionId: params.transactionId,
      brokerageId:   tenantId,
      milestoneName: "appraisal_ordered",
      completedBy:   user.id,
    })
  } catch (err) {
    console.error("[markAppraisalOrderedAction] completeMilestone failed (non-blocking):", err)
  }

  // Client-facing "appraisal ordered" portal card (event-fanout has the template).
  try {
    const { emitTransactionEvent } = await import("@/lib/kernel/transactions")
    const { KernelEvent } = await import("@/lib/kernel/events")
    await emitTransactionEvent({
      event:       KernelEvent.APPRAISAL_ORDERED,
      brokerageId: tenantId,
      entityId:    params.transactionId,
      actorUserId: user.id,
      metadata:    { appraisal_ordered_date: orderedDate },
    })
  } catch (err) {
    console.error("[markAppraisalOrderedAction] APPRAISAL_ORDERED emit failed (non-blocking):", err)
  }

  // THE COACHING MOMENT — seller-gated, idempotent, best-effort. Composes the
  // appraiser packet PDF and creates the agent-facing "be present + bring the
  // packet" task. Must never fail the milestone flow above.
  let packet: { fired: boolean; reason: string; pdfUrl?: string | null; taskId?: string | null } | undefined
  try {
    const { runAppraiserPacketCoaching } = await import("@/lib/kernel/appraiser-packet")
    const res = await runAppraiserPacketCoaching({
      transactionId: params.transactionId,
      brokerageId:   tenantId,
      actorUserId:   user.id,
    })
    packet = { fired: res.fired, reason: res.reason, pdfUrl: res.pdfUrl, taskId: res.taskId }
  } catch (err) {
    console.error("[markAppraisalOrderedAction] appraiser-packet coaching failed (non-blocking):", err)
  }

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true, packet }
}

// ─── Appraiser packet → the appraiser (wave 155, lane 155K — directive K6) ───
// The packet the coaching moment composed reaches the appraiser ONLY when the transaction's agent names the recipient here. The
// tenant and the person come from the SESSION (CLAUDE.md §4); the packet is this transaction's newest appraiser_packet row. All the
// rules (agent of the deal, appraiser recipient, no AI-sourced comparable, share grant, governed egress, ledger) live in
// lib/vendors/appraiser-independence.ts sendAppraiserPacket.

export interface SendAppraiserPacketParams {
  transactionId:      string
  /** An appraiser on the agent's bench (vendors.category 'appraiser'), or … */
  vendorId?:          string | null
  /** … the address of the appraiser the lender / AMC assigned, which the agent CONFIRMS. */
  recipientEmail?:    string | null
  confirmRecipient?:  boolean
  note?:              string | null
}

export async function sendAppraiserPacketAction(
  params: SendAppraiserPacketParams,
): Promise<{ success: boolean; error?: string; deliveredTo?: string; linkValidUntil?: string }> {
  const { getAgentContext } = await import("@/lib/identity/get-agent-context")
  const ctx = await getAgentContext()
  if (!ctx.userId || !ctx.brokerageId) return { success: false, error: "Unauthorized" }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { data: doc, error } = await svc
    .from("generated_documents")
    .select("id")
    .eq("brokerage_id", ctx.brokerageId)
    .eq("transaction_id", String(params.transactionId ?? ""))
    .eq("document_type", "appraiser_packet")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) return { success: false, error: "The appraiser packet could not be read — nothing was sent." }
  if (!doc) return { success: false, error: "No appraiser packet exists for this transaction yet — mark the appraisal ordered first." }
  const { sendAppraiserPacket } = await import("@/lib/vendors/appraiser-independence")
  const r = await sendAppraiserPacket(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, impersonating: ctx.isImpersonating === true }, {
    transactionId: String(params.transactionId), documentId: (doc as { id: string }).id,
    vendorId: params.vendorId ?? null, recipientEmail: params.recipientEmail ?? null, confirmRecipient: params.confirmRecipient === true, note: params.note ?? null,
  })
  if (!r.ok) return { success: false, error: r.message }
  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true, deliveredTo: r.deliveredTo, linkValidUntil: r.expiresAt }
}

// ─── Final walkthrough scheduling + completion ───────────────────────────────

export interface ScheduleFinalWalkthroughParams extends ScopedParams {
  walkthroughDate: string // YYYY-MM-DD
  notes?:          string
}

export async function scheduleFinalWalkthroughAction(
  params: ScheduleFinalWalkthroughParams,
): Promise<{ success: boolean; error?: string }> {
  const desk = await dealDeskFor(params.transactionId, params.brokerageId)
  if (!desk.ok) return { success: false, error: desk.error }
  const tenantId = desk.brokerageId

  // THE DEAL DESK (wave 155) — lib/transactions/role-guard.ts decideDealDesk, the stage machine's own gate, asked through
  // dealDeskFor at the foot of this file. The tenant is the SESSION's (the body's brokerageId is only a claim), the deal is
  // read in it, and the seat must be one that works this deal. This door used to prove the deal with a read on the
  // caller's row-security client, which an assigned vendor seat passes. Writes below run on the service client, pinned
  // to this deal and tenant: gate first, then the service client (CLAUDE.md §4).
  const supabase = desk.db
  const user = { id: desk.userId }

  try {
    await setMilestoneDate(
      params.transactionId,
      tenantId,
      "final_walkthrough_scheduled",
      params.walkthroughDate,
      user.id,
      params.notes ?? "Final walkthrough scheduled",
    )
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Schedule failed" }
  }

  // THE CLOSING-GIFT HANDOFF (wave 157, lane 157N; D30) — AFTER the walkthrough date landed, never instead of it: a manual
  // policy opens (or, on a reschedule, updates) the deal's ONE closing-gift task; a budgeted policy proposes through the
  // paid door; an unset policy does nothing. The scheduling result above is the record — a gift failure never undoes it.
  try {
    const { onFinalWalkthroughScheduled } = await import("@/lib/gifting/closing-gift-handoff")
    const gift = await onFinalWalkthroughScheduled(supabase, { brokerageId: tenantId, transactionId: params.transactionId, walkthroughDate: params.walkthroughDate, actorUserId: user.id })
    if (gift.outcome === "unreadable") console.error(`[scheduleFinalWalkthroughAction] closing-gift handoff could not run: ${gift.error}`)
  } catch (err) {
    console.error("[scheduleFinalWalkthroughAction] closing-gift handoff failed (the walkthrough is scheduled):", err)
  }

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true }
}

export async function completeFinalWalkthroughAction(
  params: ScopedParams,
): Promise<{ success: boolean; error?: string }> {
  const desk = await dealDeskFor(params.transactionId, params.brokerageId)
  if (!desk.ok) return { success: false, error: desk.error }
  const tenantId = desk.brokerageId

  // THE DEAL DESK (wave 155) — lib/transactions/role-guard.ts decideDealDesk, the stage machine's own gate, asked through
  // dealDeskFor at the foot of this file. The tenant is the SESSION's (the body's brokerageId is only a claim), the deal is
  // read in it, and the seat must be one that works this deal. This door used to prove the deal with a read on the
  // caller's row-security client, which an assigned vendor seat passes. Writes below run on the service client, pinned
  // to this deal and tenant: gate first, then the service client (CLAUDE.md §4).
  const supabase = desk.db
  const user = { id: desk.userId }

  try {
    await completeMilestone({
      transactionId: params.transactionId,
      brokerageId:   tenantId,
      milestoneName: "final_walkthrough_scheduled",
      completedBy:   user.id,
    })
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Walkthrough complete failed" }
  }

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true }
}

// ─── Repair negotiation tracking ─────────────────────────────────────────────
// Uses transaction_repair_negotiations + completeMilestone for the wrap-up
// event. Repair items are individual line-items; the "repair_completed"
// milestone fires when all are resolved.

export interface RequestRepairParams extends ScopedParams {
  itemDescription: string
  estimatedCost?:  number
  priority?:       "critical" | "high" | "medium" | "low"
  requestedBy?:    "buyer" | "seller"  // defaults to "buyer"
  /** MERGED (wave 155, lane 155R28): the free-text note the retired app/actions/transactions.ts submitRepairRequest carried. */
  notes?:          string
}

export async function requestRepairAction(
  params: RequestRepairParams,
): Promise<{ success: boolean; repairId?: string; error?: string }> {
  const desk = await dealDeskFor(params.transactionId, params.brokerageId)
  if (!desk.ok) return { success: false, error: desk.error }
  const tenantId = desk.brokerageId

  // THE DEAL DESK (wave 155) — lib/transactions/role-guard.ts decideDealDesk, the stage machine's own gate, asked through
  // dealDeskFor at the foot of this file. The tenant is the SESSION's (the body's brokerageId is only a claim), the deal is
  // read in it, and the seat must be one that works this deal. This door used to prove the deal with a read on the
  // caller's row-security client, which an assigned vendor seat passes. Writes below run on the service client, pinned
  // to this deal and tenant: gate first, then the service client (CLAUDE.md §4).
  const supabase = desk.db
  const user = { id: desk.userId }

  const { data, error } = await supabase
    .from("transaction_repair_negotiations")
    .insert({
      transaction_id:    params.transactionId,
      brokerage_id:      tenantId,
      requested_by:      params.requestedBy ?? "buyer",
      item_description:  params.itemDescription,
      estimated_cost:    params.estimatedCost ?? null,
      priority:          params.priority ?? "medium",
      status:            "requested",
      ...(params.notes?.trim() ? { notes: params.notes.trim() } : {}),
    })
    .select("id")
    .maybeSingle()

  if (error || !data) {
    return { success: false, error: error?.message ?? "Repair request insert failed" }
  }

  // Fan-out via the kernel event so the other side of the deal sees the request
  try {
    const { emitTransactionEvent } = await import("@/lib/kernel/transactions")
    const { KernelEvent } = await import("@/lib/kernel/events")
    await emitTransactionEvent({
      event:       KernelEvent.LISTING_REPAIR_REQUIRED,
      brokerageId: tenantId,
      entityId:    params.transactionId,
      actorUserId: user.id,
      metadata: {
        repair_id:        data.id,
        item_description: params.itemDescription,
        estimated_cost:   params.estimatedCost ?? null,
        priority:         params.priority ?? "medium",
        requested_by:     params.requestedBy ?? "buyer",
      },
    })
  } catch (err) {
    console.error("[requestRepairAction] fan-out failed (non-blocking)", err)
  }

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true, repairId: data.id }
}

export interface CompleteRepairParams extends ScopedParams {
  repairId:   string
  actualCost?: number
  notes?:     string
}

export async function completeRepairAction(
  params: CompleteRepairParams,
): Promise<{ success: boolean; error?: string }> {
  const desk = await dealDeskFor(params.transactionId, params.brokerageId)
  if (!desk.ok) return { success: false, error: desk.error }
  const supabase = desk.db, user = { id: desk.userId }, tenantId = desk.brokerageId // the deal desk (see dealDeskFor); service client after the gate

  // Verify repair row belongs to this brokerage + transaction
  const { data: repair } = await supabase
    .from("transaction_repair_negotiations")
    .select("id, item_description")
    .eq("id", params.repairId)
    .eq("transaction_id", params.transactionId)
    .eq("brokerage_id", tenantId)
    .maybeSingle()
  if (!repair) return { success: false, error: "Repair not found" }

  const { error } = await supabase
    .from("transaction_repair_negotiations")
    .update({
      status:        "completed",
      actual_cost:   params.actualCost ?? null,
      response_note: params.notes ?? null,
      responded_at:  new Date().toISOString(),
      updated_at:    new Date().toISOString(),
    })
    .eq("id", params.repairId).eq("transaction_id", params.transactionId).eq("brokerage_id", tenantId) // service client: pinned to the deal and the session's tenant

  if (error) return { success: false, error: error.message }

  // Fan-out — buyer + seller portals show the repair as completed.
  try {
    const { emitTransactionEvent } = await import("@/lib/kernel/transactions")
    const { KernelEvent } = await import("@/lib/kernel/events")
    await emitTransactionEvent({
      event:       KernelEvent.LISTING_REPAIR_COMPLETED,
      brokerageId: tenantId,
      entityId:    params.transactionId,
      actorUserId: user.id,
      metadata: {
        repair_id:        params.repairId,
        item_description: repair.item_description,
        actual_cost:      params.actualCost ?? null,
      },
    })
  } catch (err) {
    console.error("[completeRepairAction] fan-out failed (non-blocking)", err)
  }

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true }
}

// Imported at the foot (lane 93A) so the file:line references other files hold into this one stay true (ES imports hoist).
import { decideClaimedTenant } from "@/lib/platform/acting-context"
import { requireCallerTenant } from "@/lib/auth/require-caller"

/**
 * THE DEAL DESK for this file's doors (wave 155). Not exported: a "use server" export would be a public endpoint.
 *   1. the SESSION and its tenant — requireCallerTenant decides the body's brokerageId as a CLAIM (another tenant's is refused);
 *   2. the ONE "who may work this deal" decision — lib/transactions/role-guard.ts decideDealDesk (admins within their offices, the
 *      coordinator on a deal ASSIGNED to them — OC-5; an agent or team lead for their own / led team's; every other seat refused), which reads the deal
 *      in that tenant on the service client and refuses when a read is refused;
 *   3. the service client, handed back only AFTER both — the doors write through it pinned to this deal and tenant.
 */
async function dealDeskFor(
  transactionId: string,
  claimedBrokerageId: string | null | undefined,
): Promise<{ ok: true; brokerageId: string; userId: string; db: ReturnType<typeof createServiceClient> } | { ok: false; error: string }> {
  const auth = await requireCallerTenant(claimedBrokerageId)
  if (!auth.ok) return { ok: false, error: auth.error }
  const { decideDealDesk } = await import("@/lib/transactions/role-guard")
  const desk = await decideDealDesk({ userId: auth.userId, role: auth.userType ?? "", brokerageId: auth.brokerageId, transactionId: String(transactionId ?? "") })
  if (!desk.allowed) return { ok: false, error: desk.reason }
  const service = await import("@/lib/supabase/service")
  // OC-5 (owner, wave 159 resume): a coordinator runs the calendar of a deal explicitly ASSIGNED to them — never any deal of the
  // tenant. The ONE assignment resolver decides (lib/auth/agent-work-oversight.ts assertAssignedWork). Fail closed.
  const { toCanonicalRole } = await import("@/lib/security/types")
  if (toCanonicalRole(String(auth.userType ?? "")) === "tc") {
    const { assertAssignedWork } = await import("@/lib/auth/agent-work-oversight")
    const assigned = await assertAssignedWork(service.createServiceClient(), { userId: auth.userId, brokerageId: auth.brokerageId, userType: auth.userType }, { kind: "deal", id: String(transactionId ?? "") })
    if (!assigned.ok) return { ok: false, error: assigned.error }
  }
  return { ok: true, brokerageId: auth.brokerageId, userId: auth.userId, db: service.createServiceClient() }
}
