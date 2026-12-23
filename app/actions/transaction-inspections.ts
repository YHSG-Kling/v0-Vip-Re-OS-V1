"use server"

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { revalidatePath } from "next/cache"
import { requireCallerTenant, requireStaffCallerTenant } from "@/lib/auth/require-caller"
import { scheduleInspection, updateInspection } from "@/lib/application/transactions"
import { requestQuoteApproval, approveQuote, declineQuote } from "@/lib/transactions/vendor-quote-workflow"
import { completeMilestone } from "@/lib/transactions/milestone-service"
import { KernelEvent } from "@/lib/kernel/events"
import { emitKernelEvent } from "@/lib/kernel/emit"

// ─── AUTH HELPERS ──────────────────────────────────────────────────────────────
//
// TOMBSTONE (lane 92A): the file-local `requireCallerForBrokerage(claimed?)` —
// DELETED as a duplicate. SURVIVOR: lib/auth/require-caller.ts:381 `requireCallerTenant`
// (whose comparison is lib/platform/acting-context.ts:292 `decideClaimedTenant`,
// the one decision table for a caller-supplied tenant). Nothing was lost:
// the copy read the session user and the users row, refused a foreign claimed
// brokerage, and returned userId/brokerageId — the survivor does all of that AND
// reads the users-row error (the copy did not: an RLS refusal of the caller's own
// row read as "Not authenticated"). The copy's `userRole` (`role ?? user_type ??
// "agent"`) had no reader in this file, and its default-to-agent is the grading
// defect require-caller.ts's header names.

async function verifyTransactionInBrokerage(transactionId: string, brokerageId: string) {
  const svc = createServiceClient()
  const { data: tx, error } = await svc
    .from("transactions")
    .select("brokerage_id")
    .eq("id", transactionId)
    .maybeSingle()
  // §3: a refused read resolves. Fail closed (false), but say so in the log — a
  // refusal must not be indistinguishable from "not in your brokerage".
  if (error) console.error("[transaction-inspections] transaction tenant check refused:", error.message)
  return !error && !!tx && tx.brokerage_id === brokerageId
}

// ─── SCHEDULE INSPECTION ───────────────────────────────────────────────────────

export async function scheduleInspectionAction(params: {
  transactionId: string
  brokerageId?: string
  inspectionType: string
  inspectorName: string
  inspectorCompany?: string
  inspectorEmail?: string
  inspectorPhone?: string
  scheduledDate?: string
  cost?: number
  notes?: string
}) {
  const auth = await requireStaffCallerTenant(params.brokerageId)
  if (!auth.ok) return { success: false, error: auth.error }

  if (!(await verifyTransactionInBrokerage(params.transactionId, auth.brokerageId))) {
    return { success: false, error: "Transaction not found in your brokerage" }
  }

  const supabase = await createClient()

  const result = await scheduleInspection({
    transaction_id: params.transactionId,
    inspection_type: params.inspectionType,
    inspector_name: params.inspectorName,
    inspector_company: params.inspectorCompany,
    inspector_email: params.inspectorEmail,
    inspector_phone: params.inspectorPhone,
    scheduled_date: params.scheduledDate,
    cost: params.cost,
    notes: params.notes,
  })

  if (!result.success) {
    return { success: false, error: result.error }
  }

  // Emit kernel event — through emitTransactionEvent (NOT a bare lifecycle_events
  // insert) so the INSPECTION_ORDERED portal template actually fires: the bare
  // insert wrote the ledger row but skipped fanOutKernelEvent, so the buyer/seller
  // "Home inspection scheduled" transparency card + notifications never happened.
  // emitTransactionEvent does the lifecycle_events insert itself.
  try {
    const { emitTransactionEvent } = await import("@/lib/kernel/transactions")
    await emitTransactionEvent({
      event:       KernelEvent.INSPECTION_ORDERED,
      brokerageId: auth.brokerageId,
      entityId:    params.transactionId,
      actorUserId: auth.userId,
      metadata: {
        inspection_type: params.inspectionType,
        inspector_name:  params.inspectorName,
        scheduled_date:  params.scheduledDate ?? null,
        cost:            params.cost ?? null,
      },
    })
  } catch (err) {
    console.error("[scheduleInspectionAction] kernel fan-out failed (non-blocking)", err)
  }

  // If cost provided, request quote approval
  if (params.cost && result.data?.id) {
    await requestQuoteApproval({
      transactionId:   params.transactionId,
      brokerageId:     auth.brokerageId,
      quoteType:       "inspector",
      vendorName:      params.inspectorName,
      quoteAmount:     params.cost,
      quoteDocumentId: result.data.id,
      requestedBy:     auth.userId,
    })

    await emitKernelEvent({
      brokerageId:   auth.brokerageId,
      entityType:    "transaction",
      entityId:      params.transactionId,
      transactionId: params.transactionId,
      event:         KernelEvent.INSPECTION_QUOTE_REQUESTED,
      actorUserId:   auth.userId,
      metadata:      { inspection_id: result.data.id, quote_amount: params.cost },
    })
  }

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true, data: result.data }
}

// ─── APPROVE INSPECTION QUOTE ──────────────────────────────────────────────────

export async function approveInspectionQuoteAction(params: {
  activityId: string
  transactionId: string
  brokerageId?: string
  vendorName: string
  notes?: string
}) {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  const auth = await requireStaffCallerTenant(params.brokerageId)
  if (!auth.ok) return { success: false, error: auth.error }

  if (!(await verifyTransactionInBrokerage(params.transactionId, auth.brokerageId))) {
    return { success: false, error: "Transaction not found in your brokerage" }
  }

  const supabase = await createClient()

  await approveQuote({
    activityId:    params.activityId,
    transactionId: params.transactionId,
    brokerageId:   auth.brokerageId,
    vendorName:    params.vendorName,
    quoteType:     "inspector",
    approvedBy:    auth.userId,
    notes:         params.notes,
  })

  await emitKernelEvent({
    brokerageId:   auth.brokerageId,
    entityType:    "transaction",
    entityId:      params.transactionId,
    transactionId: params.transactionId,
    event:         KernelEvent.INSPECTION_QUOTE_APPROVED,
    actorUserId:   auth.userId,
    metadata:      { vendor_name: params.vendorName },
  })

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true }
}

// ─── DECLINE INSPECTION QUOTE ──────────────────────────────────────────────────

export async function declineInspectionQuoteAction(params: {
  activityId: string
  transactionId: string
  brokerageId?: string
  reason?: string
}) {
  const auth = await requireStaffCallerTenant(params.brokerageId)
  if (!auth.ok) return { success: false, error: auth.error }

  if (!(await verifyTransactionInBrokerage(params.transactionId, auth.brokerageId))) {
    return { success: false, error: "Transaction not found in your brokerage" }
  }

  await declineQuote({
    activityId:    params.activityId,
    transactionId: params.transactionId,
    brokerageId:   auth.brokerageId,
    declinedBy:    auth.userId,
    reason:        params.reason,
  })

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true }
}

// ─── MARK INSPECTION COMPLETE ──────────────────────────────────────────────────

export async function markInspectionCompleteAction(params: {
  inspectionId: string
  transactionId: string
  brokerageId?: string; /** MERGED (lane 155R28): the retired app/actions/transactions.ts completeInspection's findings. */ issuesFound?: string
}) {
  const auth = await requireCallerTenant(params.brokerageId)
  if (!auth.ok) return { success: false, error: auth.error }

  if (!(await verifyTransactionInBrokerage(params.transactionId, auth.brokerageId))) {
    return { success: false, error: "Transaction not found in your brokerage" }
  }

  // Verify inspection belongs to this transaction
  const svc = createServiceClient()
  const { data: inspection } = await svc
    .from("transaction_inspections")
    .select("transaction_id")
    .eq("id", params.inspectionId)
    .maybeSingle()
  if (!inspection || inspection.transaction_id !== params.transactionId) {
    return { success: false, error: "Inspection not found for this transaction" }
  }

  const result = await updateInspection(params.inspectionId, {
    status: "report_received",
    completed_date: new Date().toISOString(), ...(params.issuesFound?.trim() ? { issues_found: params.issuesFound.trim() } : {}),
  })

  if (!result.success) {
    return { success: false, error: result.error }
  }

  // Fan-out to buyer / seller / lender / title portals so each side sees
  // the inspection completion without polling the inspections table.
  try {
    const { emitTransactionEvent } = await import("@/lib/kernel/transactions")
    await emitTransactionEvent({
      event:       KernelEvent.MILESTONE_COMPLETED,
      brokerageId: auth.brokerageId,
      entityId:    params.transactionId,
      actorUserId: auth.userId,
      metadata: {
        milestone_name: "inspection_completed",
        inspection_id:  params.inspectionId,
      },
    })
  } catch (err) {
    console.error("[markInspectionCompleteAction] fan-out failed (non-blocking)", err)
  }

  // INSPECTION_COMPLETED — added to lib/kernel/events.ts beside INSPECTION_ORDERED
  // (CLAUDE.md §1.2: BUILD the missing half — INSPECTION_ORDERED/INSPECTION_DUE are
  // not completion, so the portal's "inspection.completed" card had no kernel moment
  // it could alias to). This IS that completion moment. Kept separate from the
  // generic MILESTONE_COMPLETED emit above so the portal alias fires on its own
  // dedicated event rather than a same-spelling coincidence with other milestones.
  try {
    const { emitTransactionEvent } = await import("@/lib/kernel/transactions")
    await emitTransactionEvent({
      event:       KernelEvent.INSPECTION_COMPLETED,
      brokerageId: auth.brokerageId,
      entityId:    params.transactionId,
      actorUserId: auth.userId,
      metadata: {
        inspection_id: params.inspectionId,
      },
    })
  } catch (err) {
    console.error("[markInspectionCompleteAction] emitTransactionEvent(INSPECTION_COMPLETED) failed (non-blocking)", err)
  }

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true }
}

// ─── UPLOAD INSPECTION REPORT ──────────────────────────────────────────────────

export async function uploadInspectionReportAction(params: {
  inspectionId: string
  transactionId: string
  brokerageId?: string
  reportUrl: string
  fileName: string
}) {
  const auth = await requireCallerTenant(params.brokerageId)
  if (!auth.ok) return { success: false, error: auth.error }
  return ledgered(auth, { action: "transaction.inspection_report.upload", subject: { type: "transaction_inspection", id: params.inspectionId }, riskClass: "LOW_RISK_WRITE", detail: { transaction_id: params.transactionId } }, async () => {

  if (!(await verifyTransactionInBrokerage(params.transactionId, auth.brokerageId))) {
    return { success: false, error: "Transaction not found in your brokerage" }
  }

  // Verify inspection belongs to this transaction
  const svc = createServiceClient()
  const { data: inspection } = await svc
    .from("transaction_inspections")
    .select("transaction_id")
    .eq("id", params.inspectionId)
    .maybeSingle()
  if (!inspection || inspection.transaction_id !== params.transactionId) {
    return { success: false, error: "Inspection not found for this transaction" }
  }

  const supabase = await createClient()

  // Update inspection with report URL
  await updateInspection(params.inspectionId, {
    report_url: params.reportUrl,
    status: "report_received",
  })

  // Add as transaction document
  const { error: inspectionDocErr } = await supabase.from("transaction_documents").insert({
    transaction_id: params.transactionId,
    brokerage_id:   auth.brokerageId,
    doc_type:       "inspection_report",
    doc_label:      params.fileName,
    storage_url:    params.reportUrl,
    status:         "uploaded",
    uploaded_by:    auth.userId,
    uploaded_at:    new Date().toISOString(),
  })
  if (inspectionDocErr) return { success: false, error: `Inspection recorded, but the report was not added to the transaction documents: ${inspectionDocErr.message}` }

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true }
  })
}

// ─── REQUEST INSURANCE QUOTE ───────────────────────────────────────────────────

export async function requestInsuranceQuoteAction(params: {
  transactionId: string
  brokerageId?: string
  vendorName: string
  vendorEmail?: string
  vendorPhone?: string
  notes?: string
}) {
  const auth = await requireCallerTenant(params.brokerageId)
  if (!auth.ok) return { success: false, error: auth.error }

  if (!(await verifyTransactionInBrokerage(params.transactionId, auth.brokerageId))) {
    return { success: false, error: "Transaction not found in your brokerage" }
  }

  const supabase = await createClient()

  // Insert into vendor services
  const { data, error } = await supabase
    .from("transaction_vendor_services")
    .insert({
      transaction_id: params.transactionId,
      brokerage_id:   auth.brokerageId,
      service_type:   "insurance_quote",
      vendor_name:    params.vendorName,
      vendor_email:   params.vendorEmail,
      vendor_phone:   params.vendorPhone,
      status:         "quote_requested",
      notes:          params.notes,
      created_at:     new Date().toISOString(),
    })
    .select()
    .single()

  if (error) {
    return { success: false, error: error.message }
  }

  await emitKernelEvent({
    brokerageId:   auth.brokerageId,
    entityType:    "transaction",
    entityId:      params.transactionId,
    transactionId: params.transactionId,
    event:         KernelEvent.INSURANCE_QUOTE_REQUESTED,
    actorUserId:   auth.userId,
    metadata:      { vendor_name: params.vendorName, service_id: data?.id },
  })

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true, data }
}

// ─── SUBMIT INSURANCE QUOTE FOR APPROVAL ───────────────────────────────────────

export async function submitInsuranceQuoteApprovalAction(params: {
  serviceId: string
  transactionId: string
  brokerageId?: string
  vendorName: string
  quoteAmount: number
}) {
  const auth = await requireStaffCallerTenant(params.brokerageId)
  if (!auth.ok) return { success: false, error: auth.error }

  if (!(await verifyTransactionInBrokerage(params.transactionId, auth.brokerageId))) {
    return { success: false, error: "Transaction not found in your brokerage" }
  }

  // Verify vendor service belongs to this transaction + brokerage
  const svc = createServiceClient()
  const { data: service } = await svc
    .from("transaction_vendor_services")
    .select("transaction_id, brokerage_id")
    .eq("id", params.serviceId)
    .maybeSingle()
  if (
    !service ||
    service.transaction_id !== params.transactionId ||
    service.brokerage_id !== auth.brokerageId
  ) {
    return { success: false, error: "Vendor service not found for this transaction" }
  }

  const supabase = await createClient()

  // Update service with quote amount
  await supabase
    .from("transaction_vendor_services")
    .update({ cost: params.quoteAmount, status: "pending_approval" })
    .eq("id", params.serviceId)

  // Request approval through workflow
  await requestQuoteApproval({
    transactionId:   params.transactionId,
    brokerageId:     auth.brokerageId,
    quoteType:       "insurance",
    vendorName:      params.vendorName,
    quoteAmount:     params.quoteAmount,
    quoteDocumentId: params.serviceId,
    requestedBy:     auth.userId,
  })

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true }
}

// ─── APPROVE INSURANCE QUOTE ───────────────────────────────────────────────────

export async function approveInsuranceQuoteAction(params: {
  activityId: string
  serviceId: string
  transactionId: string
  brokerageId?: string
  vendorName: string
  notes?: string
}) {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  const auth = await requireStaffCallerTenant(params.brokerageId)
  if (!auth.ok) return { success: false, error: auth.error }

  if (!(await verifyTransactionInBrokerage(params.transactionId, auth.brokerageId))) {
    return { success: false, error: "Transaction not found in your brokerage" }
  }

  // Verify vendor service belongs to this transaction + brokerage
  const svc = createServiceClient()
  const { data: service } = await svc
    .from("transaction_vendor_services")
    .select("transaction_id, brokerage_id")
    .eq("id", params.serviceId)
    .maybeSingle()
  if (
    !service ||
    service.transaction_id !== params.transactionId ||
    service.brokerage_id !== auth.brokerageId
  ) {
    return { success: false, error: "Vendor service not found for this transaction" }
  }

  const supabase = await createClient()

  // Update service status
  await supabase
    .from("transaction_vendor_services")
    .update({ status: "approved" })
    .eq("id", params.serviceId)

  await approveQuote({
    activityId:    params.activityId,
    transactionId: params.transactionId,
    brokerageId:   auth.brokerageId,
    vendorName:    params.vendorName,
    quoteType:     "insurance",
    approvedBy:    auth.userId,
    notes:         params.notes,
  })

  await emitKernelEvent({
    brokerageId:   auth.brokerageId,
    entityType:    "transaction",
    entityId:      params.transactionId,
    transactionId: params.transactionId,
    event:         KernelEvent.INSURANCE_QUOTE_APPROVED,
    actorUserId:   auth.userId,
    metadata:      { vendor_name: params.vendorName },
  })

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true }
}

// ─── UPDATE EARNEST MONEY ──────────────────────────────────────────────────────

export async function updateEarnestMoneyAction(params: {
  transactionId: string
  brokerageId?: string
  titleEscrowId?: string
  earnestMoneyAmount?: number
  earnestMoneyHeldBy?: string
  earnestMoneyReceivedDate?: string
}) {
  const auth = await requireCallerTenant(params.brokerageId)
  if (!auth.ok) return { success: false, error: auth.error }
  // THE DEAL DESK (lib/transactions/role-guard.ts decideDealDesk) — it reads the deal in the SESSION's tenant and decides the seat.
  const desk = await (await import("@/lib/transactions/role-guard")).decideDealDesk({ userId: auth.userId, role: auth.userType ?? "", brokerageId: auth.brokerageId, transactionId: String(params.transactionId ?? "") }) // X2-05 (lane 159X2): left as the review act — test:deal-desk pins the compliance officer as a desk seat that records earnest money; whether it is a money act they may not take is an OWNER QUESTION
  if (!desk.allowed) return { success: false, error: desk.reason }


  // If updating an existing escrow row, verify it belongs to caller's brokerage
  // and to this transaction before touching it.
  if (params.titleEscrowId) {
    const svc = createServiceClient()
    const { data: escrow } = await svc
      .from("transaction_title_escrow")
      .select("transaction_id, brokerage_id")
      .eq("id", params.titleEscrowId)
      .maybeSingle()
    if (
      !escrow ||
      escrow.transaction_id !== params.transactionId ||
      escrow.brokerage_id !== auth.brokerageId
    ) {
      return { success: false, error: "Escrow record not found for this transaction" }
    }
  }

  const supabase = createServiceClient() // after the desk (CLAUDE.md §4): the two live policies name fewer seats than the desk admits

  const updates: Record<string, unknown> = {}
  if (params.earnestMoneyAmount !== undefined) {
    updates.earnest_money_amount = params.earnestMoneyAmount
  }
  if (params.earnestMoneyHeldBy !== undefined) {
    updates.earnest_money_held_by = params.earnestMoneyHeldBy
  }
  if (params.earnestMoneyReceivedDate !== undefined) {
    updates.earnest_money_received_date = params.earnestMoneyReceivedDate
  }

  if (params.titleEscrowId) {
    // Update existing record
    const { data: saved, error } = await supabase
      .from("transaction_title_escrow")
      .update(updates)
      .eq("id", params.titleEscrowId).eq("transaction_id", params.transactionId).eq("brokerage_id", auth.brokerageId).select("id")

    if (error || (saved ?? []).length !== 1) { // COUNTED: an update that matches nothing also resolves (CLAUDE.md §3)
      return { success: false, error: error?.message ?? "Earnest money not saved (no row matched)" }
    }
  } else {
    // Create new record
    const { error } = await supabase.from("transaction_title_escrow").insert({
      ...updates,
      transaction_id: params.transactionId,
      brokerage_id:   auth.brokerageId,
    })

    if (error) {
      return { success: false, error: error.message }
    }
  }

  // If earnest money received date is set, complete the milestone + emit event.
  // EARNEST_MONEY_RECEIVED has a buyer/seller portal template ("Earnest money
  // received") — the bare insert here meant the card never posted.
  if (params.earnestMoneyReceivedDate) {
    await emitKernelEvent({
      brokerageId:   auth.brokerageId,
      entityType:    "transaction",
      entityId:      params.transactionId,
      transactionId: params.transactionId,
      event:         KernelEvent.EARNEST_MONEY_RECEIVED,
      actorUserId:   auth.userId,
      metadata:      {
        amount:       params.earnestMoneyAmount ?? null,
        held_by:      params.earnestMoneyHeldBy ?? null,
        received_at:  params.earnestMoneyReceivedDate,
      },
    })

    // Complete earnest_money_due milestone
    await completeMilestone({
      transactionId: params.transactionId,
      brokerageId:   auth.brokerageId,
      milestoneName: "earnest_money_due",
      completedBy:   auth.userId,
    })

    await emitKernelEvent({
      brokerageId:   auth.brokerageId,
      entityType:    "transaction",
      entityId:      params.transactionId,
      transactionId: params.transactionId,
      event:         KernelEvent.EARNEST_MONEY_MILESTONE_COMPLETED,
      actorUserId:   auth.userId,
      metadata:      { milestone: "earnest_money_due" },
    })
  }

  revalidatePath(`/dashboard/transactions/${params.transactionId}`)
  return { success: true }
}

// ─── GET PENDING QUOTE APPROVALS ───────────────────────────────────────────────
//
// TOMBSTONE: `getPendingQuoteApprovalsAction(transactionId)` — DELETED as a
// duplicate. SURVIVOR: app/dashboard/transactions/[id]/page.tsx:323 — the same
// query, predicate for predicate (`activities` where transaction_id, activity_type
// = 'client_quote_approval_needed', status = 'pending'), run in that page's
// parallel fetch and handed to TransactionDetailClient as the
// `pendingQuoteApprovals` prop that both the inspection tab and the insurance tab
// already render.
//
// NOTHING WAS LOST IN THE MERGE. This export's only claim over the survivor was
// its brokerage guard, and the survivor proves strictly more before it reads:
// the page resolves the transaction under the caller's brokerage and 404s
// otherwise, then requires the caller to be the owning agent or a
// broker/admin/tc, and it reads on the RLS-scoped client rather than a service
// client. It also had no caller: its one importer
// (app/dashboard/transactions/[id]/page.tsx's client component) imported it and
// never called it, because every mutation in this file ends in
// `revalidatePath("/dashboard/transactions/{id}")` and the client follows with
// `router.refresh()` — so the page re-runs its own read and the prop is already
// the fresher of the two.
//
// It was also one more `"use server"` export, i.e. a public HTTP endpoint over
// another tenant's pending vendor quotes and amounts, kept alive by an import
// that never fired.

// ─── GET INSPECTIONS ───────────────────────────────────────────────────────────
//
// TOMBSTONE: `getInspectionsAction(transactionId)` — DELETED as a duplicate.
// SURVIVOR: app/dashboard/transactions/[id]/page.tsx:298 — the same query, field
// for field (`transaction_inspections` select * where transaction_id, ordered
// created_at desc), run in the page's parallel data fetch and handed to
// TransactionDetailClient as the `inspections` prop. That is the ONE surface
// that renders inspections, and every mutation in this file ends in
// `revalidatePath("/dashboard/transactions/{id}")` + a client `router.refresh()`,
// so the page re-runs its own read — this export could never be the fresher one.
//
// NOTHING WAS LOST IN THE MERGE. The only thing this export carried that the
// survivor lacks is its brokerage guard, and the survivor already proves strictly
// more before it reads: page.tsx:89-90 fetches the transaction with
// `.eq("brokerage_id", brokerageId)` and 404s otherwise, then page.tsx:108-111
// additionally requires the caller to be the owning agent (resolved through
// agents.id, not users.id) or broker/admin/tc. The reader also runs on the
// RLS-scoped client rather than a service client.
//
// It was also one more ungated-by-nothing `"use server"` endpoint: a public HTTP
// entry point over another tenant's inspection schedule, inspector contact
// details and costs, reachable with only a transaction uuid had the guard ever
// been weakened.

/**
 * WAVE 155 (lane 155R9, G12): ONE agent_action_ledger receipt per session write — ledgerSessionAction
 * (lib/kernel/action-ledger.ts) does the claim → run → settle. Who and which tenant come from the SESSION (CLAUDE.md §4);
 * "session" resolves them through getAgentContext. NO idempotency key: a person's second save runs again and leaves a
 * second receipt. The export's value comes back unchanged; a refused claim (only a malformed action name, caught by
 * test:action-ledger §14) throws instead of returning a value of another shape. No session tenant → the write runs exactly
 * as before, unrecorded (agent_action_ledger.brokerage_id is NOT NULL — there is no valid row to write).
 * @proofSeam scripts/ledger-receipts-transaction2-guard.ts
 */
async function ledgered<T>(
  who: { userId?: string | null; brokerageId?: string | null; agentId?: string | null } | null | undefined | "session",
  what: { action: string; subject: { type: string; id?: string | null; ref?: string | null }; riskClass: string; detail?: Record<string, unknown> },
  run: () => Promise<T>,
): Promise<T> {
  const seat = who === "session" ? await (await import("@/lib/identity/get-agent-context")).getAgentContext() : who
  if (!seat?.userId || !seat.brokerageId) return run()
  const id = what.subject.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(what.subject.id) ? what.subject.id : null
  const subject = { type: what.subject.type, id, ref: id ? what.subject.ref ?? null : what.subject.ref ?? what.subject.id ?? null }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const r = await ledgerSessionAction({ brokerageId: seat.brokerageId, action: what.action, actor: { type: "user", userId: seat.userId, agentId: seat.agentId ?? null }, subject, riskClass: what.riskClass, reasonCode: "HUMAN_REQUESTED", detail: what.detail ?? null }, async () => { ran = true; return run() })
  if (!ran) throw new Error((r as { error?: string }).error ?? "action ledger refused the claim")
  return r as T
}
