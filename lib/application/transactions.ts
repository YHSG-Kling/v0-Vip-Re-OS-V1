import { LISTING_PUBLIC_COLUMNS } from "@/lib/constants"
import { bestEffort } from "@/lib/db/best-effort"
import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"
import { milestoneJourneyFor } from "@/lib/transactions/milestone-catalog"
import { MILESTONE_STATUS } from "@/lib/transactions/transaction-stages"
import { DOCUMENT_OPEN_STATUSES } from "@/lib/transactions/coordination-status"
import { getDefaultCommissionStructure } from "@/lib/brokerage/get-default-commission-structure"
import { runPipelineSimple } from "@/lib/ai/pipeline"
import { transitionLifecycle } from "@/lib/kernel/lifecycle"
import { syncStampToAgentLedger } from "@/lib/commission/ledger-sync"
import { TRANSACTION_STATUSES_IN_ESCROW, TRANSACTION_STATUSES_TERMINAL, inPipelineColumn } from "@/lib/transactions/transaction-status"
import { TXN_STATUSES_AFTER, TXN_STAGES_AFTER } from "@/lib/enrichment/deal-vocabulary"
import { rosterForPrincipal } from "@/lib/notifications/transaction-parties-packet"
// ============================================
// HELPERS
// ============================================

// ─────────────────────────────────────────────────────────────────────────────
// ★ ACT-AS WRITE SEAM — THE TRANSACTIONS KERNEL ★
//
// WHAT WAS WRONG. Every function in this file opened its own cookie
// (RLS-scoped) client with `await createClient()` — 59 sites. That is correct
// for a tenant user and BROKEN for platform staff operating a tenant under an
// impersonation grant: the staff user is not a member of the target brokerage,
// so tenant RLS refuses their write, and supabase-js RESOLVES a refusal
// (CLAUDE.md §3). An UPDATE that matched nothing comes back `{ data: [], error:
// null }` — byte-identical to an update that worked — so support "fixed" a deal
// and nothing changed, with no error anywhere. On a money file that is the worst
// available failure mode: a commission marked paid that was not marked paid.
//
// It also ran the other way. A **read_only** grant had nothing standing between
// it and a write, because a cookie client carries no concept of a grant mode.
// §5 says a grant "walks the account and never exceeds it"; a read-only support
// session that could re-stage a transaction exceeds it.
//
// WHAT THIS IS. The ONE gate the WRITERS in this file resolve their client
// through (§6). It returns:
//   · the caller's own RLS client for a normal tenant user — byte-identical
//     behaviour to the `createClient()` it replaces, so no tenant seat changes;
//   · the SERVICE client under an ACTIVE FULL grant, re-validated on this very
//     call, so the support write actually lands;
//   · a REFUSAL under a read_only grant or no session at all.
// Readers are deliberately NOT converted: `getTransactions`, `loadClientDashboard`
// and the rest keep the caller's RLS client, which is what lets a read_only grant
// still SEE the tenant (see the reader/writer split in
// lib/platform/acting-context.ts).
//
// WHY A DYNAMIC IMPORT. Same reason `updateTransactionStage` (below) already
// uses one: this module is imported by "use server" actions AND by library code,
// and the seam pulls in `next/headers` through `@/lib/supabase/server`. Keeping
// it behind one lazy import in one place means a caller that never writes never
// drags the request-scoped cookie store in. One import site, not forty.
//
// AUDIT. `actorUserId` is the REAL human — the staff member when impersonating,
// the user otherwise. Stamp it wherever the written table carries an actor
// column; `userId` remains the EFFECTIVE (impersonated) identity.
// ─────────────────────────────────────────────────────────────────────────────
type TxnWriteGate =
  | { ok: true; db: any; userId: string; brokerageId: string | null; userType: string; actorUserId: string }
  | { ok: false; error: string }

async function actingWriteContext(): Promise<TxnWriteGate> {
  try {
    const { resolveWriteContext } = await import("@/lib/platform/acting-context")
    const ctx = await resolveWriteContext()
    if (!ctx.ok) return { ok: false, error: ctx.error }
    return {
      ok: true,
      db: ctx.db,
      userId: ctx.userId,
      brokerageId: ctx.brokerageId,
      userType: ctx.userType,
      actorUserId: ctx.actorUserId,
    }
  } catch {
    // FAIL CLOSED (§4). A gate that cannot run must refuse, not pass. The seam
    // itself already catches, but a failed dynamic import throws before it does.
    return { ok: false, error: "Unauthorized" }
  }
}

/**
 * Normalize ZIP codes to standard formats:
 * - "12345" → "12345" (5-digit unchanged)
 * - "12345 6789" → "12345-6789" (9-digit with space)
 * - "123456789" → "12345-6789" (9-digit without separator)
 */
function normalizeZip(zip?: string): string | undefined {
  if (!zip) return undefined
  const cleaned = zip.replace(/\s+/g, '').replace(/[^0-9]/g, '')
  if (cleaned.length === 5) return cleaned
  if (cleaned.length === 9) return `${cleaned.slice(0, 5)}-${cleaned.slice(5)}`
  return zip.trim()
}

// ============================================
// TRANSACTION CRUD
// ============================================

export async function getTransactions(filters?: {
  status?: string
  agent_id?: string
  agentId?: string
  brokerage_id?: string
}) {
  const agentIdValue = filters?.agent_id || filters?.agentId
  const supabase = await createClient()

  let query = supabase
    .from("transactions")
    .select(`
      *,
      transaction_milestones(*),
      transaction_participants(*),
      transaction_deadlines(*)
    `)
    .order("created_at", { ascending: false })

  if (filters?.status) query = query.eq("status", filters.status)
  if (agentIdValue) query = query.eq("agent_id", agentIdValue)
  if (filters?.brokerage_id) query = query.eq("brokerage_id", filters.brokerage_id)

  const { data, error } = await query
  if (error) {
    console.error("Error fetching transactions:", error)
    return { success: false, error: error.message }
  }
  return { success: true, data }
}

export async function getTransactionById(transactionId: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("transactions")
    .select(`
      *,
      transaction_milestones(*),
      transaction_participants(*),
      transaction_lenders(*),
      transaction_title_escrow(*),
      transaction_inspections(*),
      transaction_vendor_services(*),
      transaction_documents(*),
      transaction_timeline(*),
      transaction_deadlines(*),
      transaction_commissions(*),
      transaction_repair_negotiations(*)
    `)
    .eq("id", transactionId)
    .single()

  if (error) {
    console.error("Error fetching transaction:", error)
    return { success: false, error: error.message }
  }
  return { success: true, data }
}

export async function createTransaction(transactionData: {
  property_address: string
  property_city?: string
  property_state?: string // 2-letter US state code, e.g. "FL", "CA", "TX"
  property_zip?: string
  transaction_type: "purchase" | "sale" | "lease" | "dual"
  status?: string
  contract_price?: number
  listing_price?: number
  client_name?: string
  client_email?: string
  client_phone?: string
  agent_id?: string
  brokerage_id?: string
  contact_id?: string
  close_date?: string
  notes?: string
  commissionPercentage?: number
}) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db

  // Map the UI/legacy input contract onto live schema columns. The old code
  // spread the input directly, which wrote columns that don't exist
  // (transaction_type, contract_price, client_email, listing_price, notes),
  // used an invalid status ("new"), and omitted the NOT NULL deal_name — so the
  // insert always failed. deal_type CHECK is {buyer,seller,dual}.
  const DEAL_TYPE_MAP: Record<string, "buyer" | "seller" | "dual"> = {
    purchase: "buyer",
    sale: "seller",
    lease: "dual",
    dual: "dual",
  }

  // ── THE TRANSACTION-CREATION GATE (the MANUAL door) ───────────────────────
  //
  // Owner's rule: "when the transaction is created it is only created after the
  // compliance is good, all documents are present with full signatures and
  // initials."
  //
  // THIS WAS THE LARGEST HOLE. app/dashboard/transactions/components/
  // create-transaction-sheet.tsx → app/actions/transactions.ts:createTransaction
  // → here was a live door that inserted a `transactions` row having checked
  // NOTHING: no compliance state, no required-document list, no signature and no
  // initial. Every gate on the offer→transaction chain was irrelevant while this
  // sheet existed beside it.
  //
  // The gate refuses a manual create because a hand-typed deal has no offer to
  // point compliance at — which is precisely the ruling. The refusal is LEGIBLE
  // (the sheet renders `result.error` verbatim) and names what to do instead:
  // take the accepted offer through submit-to-compliance.
  const { assertTransactionCreationAllowed } = await import("@/lib/transactions/transaction-creation-gate")
  const creationGate = await assertTransactionCreationAllowed(supabase as any, {
    // Tenant from the SESSION — app/actions/transactions.ts resolves it from
    // getAgentContext() and passes it here; it is never read off the form.
    brokerageId: (transactionData.brokerage_id ?? "") as string,
    offerId:     null,
    contactIds:  [transactionData.contact_id ?? null],
    dealType:    DEAL_TYPE_MAP[transactionData.transaction_type] ?? "dual",
    stateCode:   transactionData.property_state ?? null,
    door:        "manual transaction sheet",
  })
  if (!creationGate.allowed) {
    return { success: false, error: creationGate.reason, gate: creationGate.detail }
  }

  const { data, error } = await supabase
    .from("transactions")
    .insert({
      brokerage_id:          transactionData.brokerage_id ?? null,
      agent_id:              transactionData.agent_id ?? null,
      contact_id:            transactionData.contact_id ?? null,  // primary client (hangs off a contact)
      deal_name:             transactionData.property_address, // NOT NULL
      deal_type:             DEAL_TYPE_MAP[transactionData.transaction_type] ?? "dual",
      status:                transactionData.status || "active",
      property_address:      transactionData.property_address,
      property_city:         transactionData.property_city ?? null,
      property_state:        transactionData.property_state ?? null,
      property_zip:          normalizeZip(transactionData.property_zip),
      purchase_price:        transactionData.contract_price ?? transactionData.listing_price ?? null,
      close_date:            transactionData.close_date ?? null,
      client_name:           transactionData.client_name ?? null,
      commission_percentage: transactionData.commissionPercentage ?? null,
    })
    .select()
    .single()

  if (error) {
    console.error("Error creating transaction:", error)
    return { success: false, error: error.message }
  }

  if (data) {
    // WAVE 153 (lane 153K — 153D outside-lane 5): the deal's required-document checklist version is pinned AT CREATION (never blocks).
    if (transactionData.brokerage_id) {
      const { pinDealChecklistAtCreation } = await import("@/lib/transactions/closing-compliance")
      const pin = await pinDealChecklistAtCreation(supabase as any, { brokerageId: transactionData.brokerage_id as string, transactionId: data.id })
      if (pin.error) console.warn(`[createTransaction] deal ${data.id}: checklist version not pinned at creation (the first closing check pins it) — ${pin.error}`)
    }
    // The result is READ. A refused or refused-to-run seeding used to vanish
    // here, leaving a deal with no journey and nothing saying so.
    const seeded = await generateMilestones(data.id, transactionData.transaction_type)
    if (!seeded.success) {
      console.error(`[createTransaction] deal ${data.id} created but its milestones were NOT seeded:`, seeded.error)
    }

    if (transactionData.commissionPercentage != null) {
      // TENANT + ACTOR FROM THE SEAM, NOT FROM `supabase.auth`. This used to call
      // `supabase.auth.getUser()` and then re-read that user's `users.brokerage_id`.
      // Under act-as `supabase` is now the SERVICE client, which carries no session
      // at all — `auth.getUser()` returns null and the whole branch would have gone
      // silent, dropping the commission-override lifecycle event on exactly the
      // support path this conversion exists to make work. The seam already resolved
      // both values, and it resolved the right ones: `brokerageId` is the TARGET
      // tenant while acting-as, and `actorUserId` is the REAL human (§ audit).
      if (gate.brokerageId) {
        await transitionLifecycle({
          brokerageId: gate.brokerageId,
          entityType:  "transaction",
          entityId:    data.id,
          fromState:   "active",
          toState:     "commission_overridden",
          actorUserId: gate.actorUserId,
          actorRole:   "broker",
          eventType:   "commission.overridden",
          metadata:    { commission_percentage: transactionData.commissionPercentage, resolved_from: "deal_override" },
        })
      }
    }
  }

  revalidatePath("/dashboard/transactions")
  return { success: true, data }
}

export async function updateTransaction(
  transactionId: string,
  updates: Partial<{
    property_address: string
    property_city: string
    property_state: string
    property_zip: string
    transaction_type: string
    status: string
    contract_price: number
    listing_price: number
    client_name: string
    client_email: string
    client_phone: string
    agent_id: string
    contract_date: string
    close_date: string
    notes: string
    commissionPercentage: number
  }>,
) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db

  const updatePayload: any = { ...updates, updated_at: new Date().toISOString() }
  // TOMBSTONE (wave 153, lane 153B): the commissionPercentage → commission_percentage mapping lived here. Its only caller
  // (app/actions/transactions.ts updateTransaction) now refuses commission edits; the survivor is the governed writer
  // lib/commission/commission-term-change.ts (attachment check, evidence, approval, close freeze). Kept as a refusal, never a write.
  if (updates.commissionPercentage !== undefined) {
    return { success: false, error: "Commission terms change through Commission terms on the deal, with the reason and any required approval — not through a deal edit." }
  }
  if (updates.property_zip !== undefined) {
    updatePayload.property_zip = normalizeZip(updates.property_zip)
  }

  // TENANT-PINNED (wave 157, lane 157O.3 — the deal detail editor is now a live door, D26): the caller's deal-desk gate already
  // proved the deal is in the session tenant; the write carries the same predicate so a service-role seam can never edit another
  // tenant's deal by id. `.single()` refuses a zero-row match (§3).
  const { data, error } = await supabase
    .from("transactions")
    .update(updatePayload)
    .eq("id", transactionId)
    .eq("brokerage_id", gate.brokerageId)
    .select()
    .single()

  if (error) {
    console.error("Error updating transaction:", error)
    return { success: false, error: error.message }
  }

  await addTimelineEntry(transactionId, "transaction_updated", "Transaction details updated")
  revalidatePath("/dashboard/transactions")
  revalidatePath(`/dashboard/transactions/${transactionId}`)
  return { success: true, data }
}

// ============================================
// MILESTONES
// ============================================

export async function generateMilestones(
  transactionId: string,
  transactionType: string,
  brokerageId?: string | null,
) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db

  // THE TENANT IS STAMPED, AND WITHOUT IT THIS DOES NOTHING VISIBLE.
  //
  // `transaction_milestones.brokerage_id` is NULLABLE with no default (verified
  // against the live schema), so omitting it did not fail — the rows landed
  // UNTENANTED. Every hazard reader, including completeHazardMilestone, filters
  // `.eq("brokerage_id", …)`, so on a directly-created transaction the whole
  // journey — the client-visible "Homeowner's Insurance Bound" step included —
  // was written and then invisible to the surfaces that exist to act on it.
  // Silently, because createTransaction ignored this function's return value.
  //
  // Derived from the transaction when the caller does not supply it, so no
  // existing caller has to change to become correct.
  let tenantId = brokerageId ?? null
  if (!tenantId) {
    const { data: txn, error: txnError } = await supabase
      .from("transactions")
      .select("brokerage_id")
      .eq("id", transactionId)
      .maybeSingle()
    if (txnError) {
      console.error("[generateMilestones] could not read the deal's tenant:", txnError.message)
      return { success: false, error: `Could not resolve the transaction's brokerage: ${txnError.message}` }
    }
    tenantId = (txn?.brokerage_id as string | null) ?? null
  }
  if (!tenantId) {
    // Refuse rather than write a journey nothing can read. An untenanted
    // milestone is worse than no milestone: it looks seeded and acts absent.
    console.error(`[generateMilestones] transaction ${transactionId} has no brokerage — milestones NOT seeded`)
    return { success: false, error: "This transaction has no brokerage, so its milestones would be invisible to every reader." }
  }

  // Build the journey from the SINGLE canonical catalog (milestone-catalog.ts), so a
  // directly-created transaction gets the SAME canonical identities, display names, and
  // curated visibility as one created via the offer→transaction bridge. milestone_type
  // carries the stable identity (drives education/reporting/calendar); milestone_name is
  // the human label; is_client_visible is the curated default (agent-overridable).
  const journey = milestoneJourneyFor(transactionType)
  const milestonesWithTransactionId = journey.map((m) => ({
    brokerage_id: tenantId,
    transaction_id: transactionId,
    milestone_name: m.name,
    milestone_type: m.id,
    is_client_visible: m.clientVisible,
    status: "pending",
  }))

  const { error } = await supabase.from("transaction_milestones").insert(milestonesWithTransactionId)
  if (error) {
    console.error("Error generating milestones:", error)
    return { success: false, error: error.message }
  }
  return { success: true }
}

export async function completeMilestone(milestoneId: string, completedBy?: string, notes?: string) {
  // The deal desk FIRST (dealDeskWriteContext), then the row pinned to the deal the desk read in the session's tenant.
  // `.single()` refuses an update that matched no row (CLAUDE.md §3: matching nothing is not a success).
  const gate = await dealDeskWriteContext({ table: "transaction_milestones", rowId: milestoneId })
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db

  const { data, error } = await supabase
    .from("transaction_milestones")
    .update({ status: "completed", completed_at: new Date().toISOString(), completed_by: completedBy, notes })
    .eq("id", milestoneId)
    .eq("transaction_id", gate.transactionId)
    .select("*, transactions(id)")
    .single()

  if (error) {
    console.error("Error completing milestone:", error)
    return { success: false, error: error.message }
  }

  if (data?.transactions?.id) {
    await addTimelineEntry(data.transactions.id, "milestone_completed", `Milestone "${data.milestone_name}" completed`)
    revalidatePath(`/dashboard/transactions/${data.transactions.id}`)
  }

  revalidatePath("/dashboard/transactions")
  return { success: true, data }
}

export async function getTransactionMilestones(transactionId: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("transaction_milestones")
    .select("*")
    .eq("transaction_id", transactionId)
    .order("target_date", { ascending: true })

  if (error) {
    console.error("Error getting milestones:", error)
    return { success: false, error: error.message }
  }
  return { success: true, milestones: data || [] }
}

export async function updateMilestone(
  milestoneId: string,
  updates: Partial<{ status: string; target_date: string; notes: string; assigned_to: string }>,
) {
  // The deal desk FIRST (dealDeskWriteContext): office-aware, tenant from the session, and under a full grant the desk is
  // asked about the impersonated seat (a grant walks the account and never exceeds it).
  const gate = await dealDeskWriteContext({ table: "transaction_milestones", rowId: milestoneId })
  if (!gate.ok) return { success: false, error: gate.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return await ledgerSessionAction({ brokerageId: gate.brokerageId, action: "transaction.milestone.update", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "transaction_milestone", id: milestoneId }, riskClass: updates.status !== undefined ? "LEGAL" : "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { effective_user_id: gate.userId, status: updates.status ?? null } }, async () => {
  const supabase = gate.db
  const { data, error } = await supabase
    .from("transaction_milestones")
    .update(withoutRowIdentity(updates))
    .eq("id", milestoneId)
    .eq("transaction_id", gate.transactionId)
    .select()
    .single()

  if (error) {
    console.error("Error updating milestone:", error)
    return { success: false, error: error.message }
  }
  revalidatePath("/dashboard/transactions")
  return { success: true, data }
  })
}

export async function getClosingChecklist(transactionId: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("closing_checklist_items")
    .select("*")
    .eq("transaction_id", transactionId)
    .order("sequence", { ascending: true })

  if (error) {
    console.error("Error getting checklist:", error)
    return { success: false, error: error.message }
  }
  return { success: true, items: data || [] }
}

export async function updateChecklistItem(itemId: string, completed: boolean) {
  const gate = await dealDeskWriteContext({ table: "closing_checklist_items", rowId: itemId })
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const { data, error } = await supabase
    .from("closing_checklist_items")
    .update({ completed, completed_at: completed ? new Date().toISOString() : null })
    .eq("id", itemId)
    .eq("transaction_id", gate.transactionId)
    .select()
    .single()

  if (error) {
    console.error("Error updating checklist item:", error)
    return { success: false, error: error.message }
  }
  revalidatePath("/transactions")
  return { success: true, data }
}

// ============================================
// PARTICIPANTS
// ============================================

export async function addParticipant(participantData: {
  transaction_id: string
  role: string
  name: string
  company?: string
  email?: string
  phone?: string
  license_number?: string
  notes?: string
}) {
  const gate = await dealDeskWriteContext({ transactionId: participantData.transaction_id })
  if (!gate.ok) return { success: false, error: gate.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return await ledgerSessionAction({ brokerageId: gate.brokerageId ?? "", action: "transaction.participant.add", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "transaction", id: participantData.transaction_id }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { effective_user_id: gate.userId, role: participantData.role } }, async () => {
  const supabase = gate.db
  const { data, error } = await supabase.from("transaction_participants").insert({ transaction_id: gate.transactionId, brokerage_id: gate.brokerageId, role: participantData.role, name: participantData.name, company: participantData.company, email: participantData.email, phone: participantData.phone, license_number: participantData.license_number, notes: participantData.notes }).select().single()

  if (error) {
    console.error("Error adding participant:", error)
    return { success: false, error: error.message }
  }

  await writeTimelineLine(gate.db, gate.brokerageId, {
    transaction_id: gate.transactionId,
    activity_type: "participant_added",
    description: `${participantData.role} "${participantData.name}" added to transaction`,
  })

  revalidatePath("/transactions")
  return { success: true, data }
  })
}

export async function updateParticipant(
  participantId: string,
  updates: Partial<{
    role: string; name: string; company: string; email: string
    phone: string; license_number: string; notes: string
  }>,
) {
  const gate = await dealDeskWriteContext({ table: "transaction_participants", rowId: participantId })
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const { data, error } = await supabase
    .from("transaction_participants")
    .update(withoutRowIdentity(updates))
    .eq("id", participantId).eq("transaction_id", gate.transactionId)
    .select()
    .single()

  if (error) {
    console.error("Error updating participant:", error)
    return { success: false, error: error.message }
  }
  revalidatePath("/transactions")
  return { success: true, data }
}

export async function removeParticipant(participantId: string) {
  const gate = await dealDeskWriteContext({ table: "transaction_participants", rowId: participantId })
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  // A DELETE that matched nothing also resolves (CLAUDE.md §3): `.select()` it and COUNT — zero rows is a refusal, not a removal.
  const { data: removed, error } = await supabase.from("transaction_participants").delete().eq("id", participantId).eq("transaction_id", gate.transactionId).select("id")

  if (error) {
    console.error("Error removing participant:", error)
    return { success: false, error: error.message }
  }
  if ((removed ?? []).length !== 1) return { success: false, error: "Participant not removed (no row matched)" }
  revalidatePath("/transactions")
  return { success: true }
}

// ============================================
// LENDERS
// ============================================

export async function addLender(lenderData: {
  transaction_id: string
  lender_name: string
  loan_officer_name?: string
  loan_officer_email?: string
  loan_officer_phone?: string
  loan_type?: string
  loan_amount?: number
  interest_rate?: number
  loan_term_years?: number
  pre_approval_date?: string
  pre_approval_amount?: number
  appraisal_ordered_date?: string
  appraisal_completed_date?: string
  appraisal_value?: number
  underwriting_status?: string
  clear_to_close_date?: string
  notes?: string
}) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const { data, error } = await supabase.from("transaction_lenders").insert(lenderData).select().single()

  if (error) {
    console.error("Error adding lender:", error)
    return { success: false, error: error.message }
  }

  await addTimelineEntry(lenderData.transaction_id, "lender_added", `Lender "${lenderData.lender_name}" added`)
  revalidatePath("/transactions")
  return { success: true, data }
}

export async function updateLender(
  lenderId: string,
  updates: Partial<{
    lender_name: string; loan_officer_name: string; loan_officer_email: string
    loan_officer_phone: string; loan_type: string; loan_amount: number
    interest_rate: number; loan_term_years: number; pre_approval_date: string
    pre_approval_amount: number; appraisal_ordered_date: string
    appraisal_completed_date: string; appraisal_value: number
    underwriting_status: string; clear_to_close_date: string; notes: string
  }>,
) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const { data, error } = await supabase
    .from("transaction_lenders")
    .update(updates)
    .eq("id", lenderId)
    .select()
    .single()

  if (error) {
    console.error("Error updating lender:", error)
    return { success: false, error: error.message }
  }
  revalidatePath("/transactions")
  return { success: true, data }
}

// ============================================
// TITLE & ESCROW
// ============================================

export async function addTitleEscrow(data: {
  transaction_id: string
  /** The SESSION tenant, stamped by the gated door (app/actions/transactions.ts addTitleEscrow) — every reader pins brokerage_id. */
  brokerage_id?: string
  title_company_name: string
  title_officer_name?: string
  title_officer_email?: string
  title_officer_phone?: string
  escrow_company_name?: string
  escrow_officer_name?: string
  escrow_officer_email?: string
  escrow_officer_phone?: string
  escrow_number?: string
  title_search_ordered_date?: string
  title_search_completed_date?: string
  title_commitment_date?: string
  title_issues?: string
  earnest_money_amount?: number
  earnest_money_held_by?: string
  earnest_money_received_date?: string
  closing_scheduled_date?: string
  closing_location?: string
  notes?: string
}) {
  const gate = await dealDeskWriteContext({ transactionId: data.transaction_id })
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const { data: result, error } = await supabase.from("transaction_title_escrow").insert({ ...data, transaction_id: gate.transactionId, brokerage_id: gate.brokerageId }).select().single()

  if (error) {
    console.error("Error adding title/escrow:", error)
    return { success: false, error: error.message }
  }

  await writeTimelineLine(gate.db, gate.brokerageId, { transaction_id: gate.transactionId, activity_type: "title_escrow_added", description: `Title company "${data.title_company_name}" assigned` })
  // gate.brokerageId is nullable on the act-as seam; a closing without a tenant
  // cannot be announced to one, so the emit is skipped (and said) rather than
  // typed away (integrator, 2026-09-03).
  if (data.closing_scheduled_date && !gate.brokerageId) {
    console.error(`[addTitleEscrow] CLOSING_SCHEDULED not emitted: no brokerage on the write context for transaction ${data.transaction_id}`)
  }
  if (data.closing_scheduled_date && gate.brokerageId) {
    await emitClosingScheduled({
      transactionId: data.transaction_id,
      brokerageId:   gate.brokerageId,
      actorUserId:   gate.actorUserId ?? gate.userId,
      closingScheduledDate: data.closing_scheduled_date,
      closingLocation: data.closing_location ?? null,
    })
  }
  revalidatePath("/transactions")
  return { success: true, data: result }
}

export async function updateTitleEscrow(titleEscrowId: string, updates: Record<string, unknown>) {
  const gate = await dealDeskWriteContext({ table: "transaction_title_escrow", rowId: titleEscrowId })
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const { data, error } = await supabase
    .from("transaction_title_escrow")
    .update(withoutRowIdentity(updates))
    .eq("id", titleEscrowId).eq("transaction_id", gate.transactionId)
    .select()
    .single()

  if (error) {
    console.error("Error updating title/escrow:", error)
    return { success: false, error: error.message }
  }
  const scheduled = typeof updates.closing_scheduled_date === "string" ? updates.closing_scheduled_date : null
  if (scheduled && !gate.brokerageId) {
    console.error(`[updateTitleEscrow] CLOSING_SCHEDULED not emitted: no brokerage on the write context for title/escrow ${titleEscrowId}`)
  }
  if (scheduled && gate.brokerageId && (data as { transaction_id?: string } | null)?.transaction_id) {
    await emitClosingScheduled({
      transactionId: (data as { transaction_id: string }).transaction_id,
      brokerageId:   gate.brokerageId,
      actorUserId:   gate.actorUserId ?? gate.userId,
      closingScheduledDate: scheduled,
      closingLocation: typeof updates.closing_location === "string" ? updates.closing_location : null,
    })
  }
  revalidatePath("/transactions")
  return { success: true, data }
}

// THE PRODUCER OF KernelEvent.CLOSING_SCHEDULED at the fact-point. The portal template
// ("Closing scheduled — bring a government-issued ID…") and the staff-bell label both
// existed; the only emitters were the title portal's `closing_ready` status flip and the
// calendar watcher's T-24h reminder — neither is the moment the agent/TC WRITES the
// date. `transaction_title_escrow.closing_scheduled_date` is that moment (the war room,
// the health scorer and the deal detail all read it as "closing scheduled"), and this
// module is its ONE writer. Best-effort: the escrow row is the record. Not exported —
// this is a `"use server"` module, where every export is a public endpoint.
async function emitClosingScheduled(args: {
  transactionId: string
  brokerageId: string
  actorUserId: string
  closingScheduledDate: string
  closingLocation: string | null
}): Promise<void> {
  try {
    const { emitTransactionEvent } = await import("@/lib/kernel/transactions")
    const { KernelEvent } = await import("@/lib/kernel/events")
    await emitTransactionEvent({
      event:       KernelEvent.CLOSING_SCHEDULED,
      brokerageId: args.brokerageId,
      entityId:    args.transactionId,
      actorUserId: args.actorUserId,
      metadata: {
        closing_scheduled_date: args.closingScheduledDate,
        closing_date:           args.closingScheduledDate,
        closing_location:       args.closingLocation,
        source:                 "title_escrow_write",
      },
    })
  } catch (err) {
    console.error("[transactions] CLOSING_SCHEDULED emit failed (escrow row saved):", err)
  }
}

// ============================================
// INSPECTIONS
// ============================================

export async function scheduleInspection(inspectionData: {
  transaction_id: string
  inspection_type: string
  inspector_name?: string
  inspector_company?: string
  inspector_email?: string
  inspector_phone?: string
  scheduled_date?: string
  cost?: number
  notes?: string
}) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const { data, error } = await supabase
    .from("transaction_inspections")
    .insert({ ...inspectionData, status: "scheduled" })
    .select()
    .single()

  if (error) {
    console.error("Error scheduling inspection:", error)
    return { success: false, error: error.message }
  }

  await addTimelineEntry(
    inspectionData.transaction_id,
    "inspection_scheduled",
    `${inspectionData.inspection_type} inspection scheduled`,
  )
  revalidatePath("/transactions")
  return { success: true, data }
}

export async function updateInspection(
  inspectionId: string,
  updates: Partial<{
    status: string; scheduled_date: string; completed_date: string
    inspector_name: string; inspector_company: string; inspector_email: string
    inspector_phone: string; cost: number
    report_url: string; issues_found: string; notes: string
  }>,
) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const { data, error } = await supabase
    .from("transaction_inspections")
    .update(updates)
    .eq("id", inspectionId)
    .select()
    .single()

  if (error) {
    console.error("Error updating inspection:", error)
    return { success: false, error: error.message }
  }
  revalidatePath("/transactions")
  return { success: true, data }
}

export async function completeInspection(inspectionId: string, reportUrl?: string, issuesFound?: string) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const { data, error } = await supabase
    .from("transaction_inspections")
    .update({
      // "report received" is a status value, not a boolean column.
      status: reportUrl ? "report_received" : "completed",
      completed_date: new Date().toISOString().split("T")[0], // DATE column
      report_url: reportUrl,
      issues_found: issuesFound,
    })
    .eq("id", inspectionId)
    .select("*, transactions(id)")
    .single()

  if (error) {
    console.error("Error completing inspection:", error)
    return { success: false, error: error.message }
  }

  if (data?.transactions?.id) {
    await addTimelineEntry(data.transactions.id, "inspection_completed", `${data.inspection_type} inspection completed`)

    // Fan-out to buyer + seller + lender + title portals — the event was
    // previously only logged to the timeline. Use MILESTONE_COMPLETED with
    // milestone_name='inspection_completed' since the enum doesn't have a
    // dedicated INSPECTION_COMPLETED event yet.
    try {
      // TOMBSTONE (§1.3) — the SECOND `await createClient()` that stood here is
      // gone. It was named `supabaseSvc` but was never a service client; it was a
      // duplicate of the very cookie client this function already held, opened
      // only to reach `auth.getUser()`. Under act-as `gate.db` IS the service
      // client and carries no session, so that call would have returned null and
      // silently skipped the whole portal fan-out. Both values now come from the
      // seam that already resolved them: `gate.actorUserId` is the REAL human
      // behind the request (the staff member when impersonating), which is what
      // an audit column must carry.
      const { data: tx } = await supabase
        .from("transactions")
        .select("brokerage_id")
        .eq("id", data.transactions.id)
        .maybeSingle()
      if (tx?.brokerage_id && gate.actorUserId) {
        const { emitTransactionEvent } = await import("@/lib/kernel/transactions")
        const { KernelEvent } = await import("@/lib/kernel/events")
        await emitTransactionEvent({
          event:        KernelEvent.MILESTONE_COMPLETED,
          brokerageId:  tx.brokerage_id,
          entityId:     data.transactions.id,
          actorUserId:  gate.actorUserId,
          metadata: {
            milestone_name:    "inspection_completed",
            inspection_type:   data.inspection_type,
            report_received:   !!reportUrl,
            issues_found:      issuesFound ?? null,
          },
        })
      }
    } catch (err) {
      console.error("[completeInspection] fan-out failed (non-blocking)", err)
    }
  }
  revalidatePath("/transactions")
  return { success: true, data }
}

// ============================================
// VENDOR SERVICES
// ============================================

export async function orderVendorService(serviceData: {
  transaction_id: string
  service_type: string
  vendor_name: string
  vendor_email?: string
  vendor_phone?: string
  cost?: number
  scheduled_date?: string
  notes?: string
}) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const { data, error } = await supabase
    .from("transaction_vendor_services")
    .insert({ ...serviceData, status: "ordered" })
    .select()
    .single()

  if (error) {
    console.error("Error ordering vendor service:", error)
    return { success: false, error: error.message }
  }

  await addTimelineEntry(
    serviceData.transaction_id,
    "vendor_service_ordered",
    `${serviceData.service_type} ordered from ${serviceData.vendor_name}`,
  )
  revalidatePath("/transactions")
  return { success: true, data }
}

export async function updateVendorService(
  serviceId: string,
  updates: Partial<{ status: string; scheduled_date: string; completed_date: string; cost: number; paid: boolean; notes: string }>,
) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const { data, error } = await supabase
    .from("transaction_vendor_services")
    .update(updates)
    .eq("id", serviceId)
    .select()
    .single()

  if (error) {
    console.error("Error updating vendor service:", error)
    return { success: false, error: error.message }
  }
  revalidatePath("/transactions")
  return { success: true, data }
}

// ============================================
// DOCUMENTS
// ============================================

export async function addTransactionDocument(docData: {
  transaction_id: string
  document_type: string
  document_name: string
  file_url?: string
  file_size?: number
  uploaded_by?: string
  requires_signature?: boolean
  notes?: string
}) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const { data, error } = await supabase
    .from("transaction_documents")
    .insert({ ...docData, status: "requested" })
    .select()
    .single()

  if (error) {
    console.error("Error adding document:", error)
    return { success: false, error: error.message }
  }

  await addTimelineEntry(docData.transaction_id, "document_uploaded", `Document "${docData.document_name}" uploaded`)
  revalidatePath("/transactions")
  return { success: true, data }
}

export async function updateDocumentStatus(documentId: string, status: string, signedAt?: string) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const updates: Record<string, unknown> = { status }
  if (signedAt) updates.signed_at = signedAt

  const { data, error } = await supabase
    .from("transaction_documents")
    .update(updates)
    .eq("id", documentId)
    .select()
    .single()

  if (error) {
    console.error("Error updating document status:", error)
    return { success: false, error: error.message }
  }
  revalidatePath("/transactions")
  return { success: true, data }
}

/**
 * WAVE 98 (owner: client-visible deal documents) — the staff WRITER of
 * transaction_documents.client_visible (m690), the flag the portal's
 * isClientVisibleDealDocument reads. Same gate as updateDocumentStatus (the acting
 * session's RLS-scoped client, so a document outside the caller's deals matches
 * nothing). Publishing a DENIED type (CDA / disbursement / internal) is refused here
 * as well as hidden on read. The update is `.select()`ed and COUNTED: zero rows means
 * the tenant predicate refused, and that is reported, never "saved".
 */
export async function setDocumentClientVisibility(documentId: string, visible: boolean) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return await ledgerSessionAction({ brokerageId: gate.brokerageId ?? "", action: "transaction.document.set_client_visibility", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "transaction_document", id: documentId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { effective_user_id: gate.userId, visible } }, async () => {
  const supabase = gate.db
  const { data: doc, error: readErr } = await supabase
    .from("transaction_documents")
    .select("id, doc_type, transaction_id")
    .eq("id", documentId)
    .maybeSingle()
  if (readErr) return { success: false, error: readErr.message }
  if (!doc) return { success: false, error: "Document not found" }
  const { isClientHiddenDealDocType } = await import("@/lib/kernel/deal-document-visibility")
  if (visible && isClientHiddenDealDocType((doc as { doc_type?: string | null }).doc_type)) {
    return { success: false, error: "This document type (CDA / disbursement / internal) is never shown to clients." }
  }
  const { data, error } = await supabase
    .from("transaction_documents")
    .update({ client_visible: visible })
    .eq("id", documentId)
    .select("id, client_visible")
  if (error) return { success: false, error: error.message }
  if (!data || data.length !== 1) return { success: false, error: "Document visibility not saved (no row matched)" }
  revalidatePath(`/dashboard/transactions/${(doc as { transaction_id: string }).transaction_id}`)
  return { success: true, data: data[0] }
  })
}

// ============================================
// TIMELINE
// ============================================

export async function addTimelineEntry(
  transactionId: string,
  activityType: string,
  description: string,
  performedBy?: string,
  metadata?: Record<string, unknown>,
) {
  // This one returns void, so its only refusal channel is the log — same shape
  // its existing insert-error branch already uses. BRACED deliberately: the
  // unbraced form makes the `return` unconditional and silently turns the whole
  // function into a no-op for every caller, tenant seats included.
  const gate = await dealDeskWriteContext({ transactionId })
  if (!gate.ok) {
    console.error("[addTimelineEntry] refused:", gate.error)
    return { ok: false as const, error: gate.error }
  }
  const supabase = gate.db
  return writeTimelineLine(supabase, gate.brokerageId, {
    transaction_id: gate.transactionId,
    activity_type: activityType,
    description,
    performed_by: performedBy,
    metadata,
  })

}

export async function getTransactionTimeline(transactionId: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("transaction_timeline")
    .select("*")
    .eq("transaction_id", transactionId)
    .order("created_at", { ascending: false })

  if (error) {
    console.error("Error fetching timeline:", error)
    return { success: false, error: error.message }
  }
  return { success: true, data }
}

// ============================================
// DEADLINES
// ============================================

export async function addDeadline(deadlineData: {
  transaction_id: string
  deadline_type: string
  notes: string
  deadline_date: string
}) {
  const gate = await dealDeskWriteContext({ transactionId: deadlineData.transaction_id })
  if (!gate.ok) return { success: false, error: gate.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return await ledgerSessionAction({ brokerageId: gate.brokerageId ?? "", action: "transaction.deadline.add", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "transaction", id: deadlineData.transaction_id }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED", detail: { effective_user_id: gate.userId, deadline_type: deadlineData.deadline_type } }, async () => {
  const supabase = gate.db
  const { data, error } = await supabase
    .from("transaction_deadlines")
    .insert({
      transaction_id: gate.transactionId, brokerage_id: gate.brokerageId,
      deadline_type: deadlineData.deadline_type,
      notes: deadlineData.notes,
      deadline_date: deadlineData.deadline_date,
      status: "pending",
    })
    .select()
    .single()

  if (error) {
    console.error("Error adding deadline:", error)
    return { success: false, error: error.message }
  }

  await writeTimelineLine(gate.db, gate.brokerageId, {
    transaction_id: gate.transactionId,
    activity_type: "deadline_added",
    description: `Deadline "${deadlineData.notes}" added for ${deadlineData.deadline_date}`,
  })
  revalidatePath("/transactions")
  return { success: true, data }
  })
}

export async function updateDeadline(
  deadlineId: string,
  updates: Partial<{ status: string; deadline_date: string; notes: string; completed_at: string }>,
) {
  const gate = await dealDeskWriteContext({ table: "transaction_deadlines", rowId: deadlineId })
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const { data, error } = await supabase
    .from("transaction_deadlines")
    .update(withoutRowIdentity(updates))
    .eq("id", deadlineId).eq("transaction_id", gate.transactionId)
    .select()
    .single()

  if (error) {
    console.error("Error updating deadline:", error)
    return { success: false, error: error.message }
  }
  revalidatePath("/transactions")
  return { success: true, data }
}

export async function completeDeadline(deadlineId: string) {
  const gate = await dealDeskWriteContext({ table: "transaction_deadlines", rowId: deadlineId })
  if (!gate.ok) return { success: false, error: gate.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return await ledgerSessionAction({ brokerageId: gate.brokerageId ?? "", action: "transaction.deadline.complete", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "transaction_deadline", id: deadlineId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED", detail: { effective_user_id: gate.userId } }, async () => {
  const supabase = gate.db
  const { data, error } = await supabase
    .from("transaction_deadlines")
    .update({ status: "completed", completed_at: new Date().toISOString() })
    .eq("id", deadlineId).eq("transaction_id", gate.transactionId)
    .select("*, transactions(id)")
    .single()

  if (error) {
    console.error("Error completing deadline:", error)
    return { success: false, error: error.message }
  }

  if (data) {
    await writeTimelineLine(gate.db, gate.brokerageId, { transaction_id: gate.transactionId, activity_type: "deadline_completed", description: `Deadline "${data.notes}" completed` })
  }
  revalidatePath("/transactions")
  return { success: true, data }
  })
}

export async function getUpcomingDeadlines(agentId?: string, days = 7) {
  const supabase = await createClient()
  const futureDate = new Date()
  futureDate.setDate(futureDate.getDate() + days)

  let query = supabase
    .from("transaction_deadlines")
    .select("*, transactions(*)")
    .eq("status", "pending")
    .lte("deadline_date", futureDate.toISOString())
    .order("deadline_date", { ascending: true })

  if (agentId) query = query.eq("transactions.agent_id", agentId)

  const { data, error } = await query
  if (error) {
    console.error("Error fetching deadlines:", error)
    return { success: false, error: error.message }
  }
  return { success: true, data }
}

// ============================================
// COMMISSIONS
// ============================================

const COMMISSION_LABEL = /^[a-z][a-z0-9_]{0,39}$/
const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The ONLY columns a commission-line request may set (lane 159F1, R2A-08). Pure; each value checked; the amount computed. */
function commissionLineFromRequest(input: unknown):
  | { ok: true; row: { recipient_type: string; recipient_name: string; recipient_id: string | null; commission_type: string; rate_percentage: number | null; flat_amount: number | null; split_percentage: number | null; calculated_amount: number | null; notes: string | null } }
  | { ok: false; error: string } {
  const i = (input ?? {}) as Record<string, unknown>
  const label = (v: unknown) => String(v ?? "").trim().toLowerCase()
  const num = (v: unknown, min: number, max: number): number | null | "bad" => {
    if (v === undefined || v === null || v === "") return null
    const n = Number(v)
    return Number.isFinite(n) && n >= min && n <= max ? n : "bad"
  }
  const recipientType = label(i.recipient_type), commissionType = label(i.commission_type)
  if (!COMMISSION_LABEL.test(recipientType)) return { ok: false, error: "Choose who receives this commission line." }
  if (!COMMISSION_LABEL.test(commissionType)) return { ok: false, error: "Choose the kind of commission line." }
  const recipientName = String(i.recipient_name ?? "").trim().slice(0, 200)
  if (!recipientName) return { ok: false, error: "Name the recipient of this commission line." }
  const recipientId = i.recipient_id ? String(i.recipient_id) : null
  if (recipientId && (!UUID_SHAPE.test(recipientId) || recipientType !== "agent")) return { ok: false, error: "Only an agent recipient is named by id — nothing was added." }
  const rate = num(i.rate_percentage, 0, 100), flat = num(i.flat_amount, 0, 1e9), split = num(i.split_percentage, 0, 100)
  if (rate === "bad" || flat === "bad" || split === "bad") return { ok: false, error: "A rate or split must be between 0 and 100, and an amount zero or more." }
  if (rate === null && flat === null) return { ok: false, error: "Give the line a rate or an amount." }
  // A percentage line's amount depends on the deal's gross and the agent's plan: calculateCommissions computes it. A flat line's is
  // its amount times its split. The caller's own `calculated_amount` is never read.
  const calculated = rate !== null ? null : Math.round((flat as number) * ((split ?? 100) / 100) * 100) / 100
  return { ok: true, row: { recipient_type: recipientType, recipient_name: recipientName, recipient_id: recipientId, commission_type: commissionType, rate_percentage: rate, flat_amount: flat, split_percentage: split, calculated_amount: calculated, notes: String(i.notes ?? "").trim().slice(0, 2000) || null } }
}

export async function addCommission(commissionData: {
  transaction_id: string
  recipient_type: string
  recipient_name: string
  recipient_id?: string
  commission_type: string
  rate_percentage?: number
  flat_amount?: number
  calculated_amount?: number
  split_percentage?: number
  notes?: string
}) {
  // WAVE 159 (lane 159F1, finding R2A-08). Before: any session seat, on its own RLS client (the service client under a full
  // grant, with no desk), and the caller's whole object SPREAD into the insert — `calculated_amount`, `status`, `brokerage_id`,
  // `paid_date` or any other column of the seven-year commission stamp were whatever the request said (mass assignment), and live
  // RLS lets the deal's agent write the table. Now: the deal desk (office-aware, Q33) and the brokerage's books tier — the same two
  // gates markCommissionPaid stands on — then an ALLOWLISTED row whose tenant, deal and status are the server's and whose amount
  // is computed here (a flat line: its amount times its split; a percentage line: left for calculateCommissions, the one
  // calculator). Every number is checked; a recipient named by id must be an agent of this brokerage.
  const commissionLine = commissionLineFromRequest(commissionData)
  if (!commissionLine.ok) return { success: false, error: commissionLine.error }
  const gate = await dealDeskWriteContext({ transactionId: String(commissionData?.transaction_id ?? "") })
  if (!gate.ok) return { success: false, error: gate.error }
  const { isBrokerageFinanceAdmin } = await import("@/lib/auth/resolve-user-role")
  if (!isBrokerageFinanceAdmin({ user_type: gate.userType })) {
    return { success: false, error: "Only the brokerage's broker or admin can add a commission line." }
  }
  if (commissionLine.row.recipient_id) {
    const { data: rcpt, error: rcptErr } = await gate.db.from("agents").select("id").eq("id", commissionLine.row.recipient_id).eq("brokerage_id", gate.brokerageId).maybeSingle()
    if (rcptErr) return { success: false, error: "The recipient could not be verified — nothing was added." }
    if (!rcpt) return { success: false, error: "The recipient is not an agent of your brokerage — nothing was added." }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return await ledgerSessionAction({ brokerageId: gate.brokerageId, action: "commission.line.add", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "transaction", id: gate.transactionId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", detail: { effective_user_id: gate.userId, recipient_type: commissionLine.row.recipient_type, commission_type: commissionLine.row.commission_type } }, async () => {
  const supabase = gate.db
  const { data, error } = await supabase
    .from("transaction_commissions")
    .insert({ ...commissionLine.row, transaction_id: gate.transactionId, brokerage_id: gate.brokerageId, status: "pending" })
    .select()
    .single()

  if (error) {
    console.error("Error adding commission:", error)
    return { success: false, error: error.message }
  }
  revalidatePath("/transactions")
  return { success: true, data }
  })
}

export async function calculateCommissions(transactionId: string) {
  // WAVE 159 (lane 159F1, R2A-08): recalculating rewrites the deal's commission stamp and books its distribution lines — the same
  // desk + books-tier gates as addCommission / markCommissionPaid (it ran on any session seat's client before).
  const gate = await dealDeskWriteContext({ transactionId })
  if (!gate.ok) return { success: false, error: gate.error }
  const { isBrokerageFinanceAdmin } = await import("@/lib/auth/resolve-user-role")
  if (!isBrokerageFinanceAdmin({ user_type: gate.userType })) {
    return { success: false, error: "Only the brokerage's broker or admin can recalculate a deal's commissions." }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return await ledgerSessionAction({ brokerageId: gate.brokerageId, action: "commission.lines.recalculate", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "transaction", id: gate.transactionId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", detail: { effective_user_id: gate.userId } }, async () => {
  const supabase = gate.db
  const { data: transaction, error: txnErr } = await supabase
    .from("transactions")
    .select("*, transaction_commissions(*)")
    .eq("id", gate.transactionId)
    .eq("brokerage_id", gate.brokerageId)
    .maybeSingle()

  if (txnErr) return { success: false, error: "The deal could not be read — nothing was recalculated." }
  if (!transaction) return { success: false, error: "Transaction not found" }

  // Commission Engine 8.0 — fetch async data before the sync map
  const grossCommission = transaction.estimated_commission ?? 0
  const hasPercentComm = transaction.transaction_commissions?.some(
    (c: { rate_percentage?: number }) => c.rate_percentage,
  )

  let profile: { split_percent?: number; transaction_fee_value?: number; structure_type?: string; royalty_percent?: number } | null = null
  let capData: { cap_paid_to_date?: number; cap_amount?: number; is_capped?: boolean } | null = null

  if (hasPercentComm && transaction.agent_id) {
    const [profileResult, capResult] = await Promise.all([
      supabase
        .from("agent_commission_profiles")
        .select("split_percent, transaction_fee_value, structure_type, royalty_percent")
        .eq("agent_id", transaction.agent_id)
        .eq("is_active", true)
        .maybeSingle(),
      supabase
        .from("agent_cap_tracking")
        .select("cap_paid_to_date, cap_amount, is_capped")
        .eq("agent_id", transaction.agent_id)
        .maybeSingle(),
    ])
    profile = profileResult.data
    capData = capResult.data
  }

  const updatedCommissions =
    transaction.transaction_commissions?.map(
      (comm: { id: string; rate_percentage?: number; flat_amount?: number; split_percentage?: number }) => {
        let amount = comm.flat_amount || 0
        if (comm.rate_percentage) {
          const effectiveSplit = capData?.is_capped ? 100 : (profile?.split_percent ?? comm.split_percentage ?? 70)
          const brokerageFee = capData?.is_capped ? 0 : grossCommission * ((100 - effectiveSplit) / 100)
          const transactionFee = profile?.transaction_fee_value ?? 0
          const agentNet = grossCommission - brokerageFee - transactionFee
          amount = agentNet
        }
        if (comm.split_percentage) amount = amount * (comm.split_percentage / 100)
        return { id: comm.id, calculated_amount: amount }
      },
    ) || []

  // Run all async side-effects after the sync map
  if (hasPercentComm && transaction.agent_id) {
    const effectiveSplit = capData?.is_capped ? 100 : (profile?.split_percent ?? 70)
    const brokerageFee = capData?.is_capped ? 0 : grossCommission * ((100 - effectiveSplit) / 100)
    const transactionFee = profile?.transaction_fee_value ?? 0
    const agentNet = grossCommission - brokerageFee - transactionFee

    const distributions: Record<string, unknown>[] = [
      {
        transaction_id: transaction.id,
        brokerage_id: transaction.brokerage_id,
        agent_id: transaction.agent_id,
        distribution_type: "agent",
        calculation_type: "percent",
        calculation_value: effectiveSplit,
        calculated_amount: agentNet,
        source_of_funds: "brokerage",
        cap_applied: capData?.is_capped ?? false,
        status: "pending",
      },
    ]
    if (brokerageFee > 0) {
      distributions.push({
        transaction_id: transaction.id,
        brokerage_id: transaction.brokerage_id,
        distribution_type: "brokerage",
        calculation_type: "percent",
        calculation_value: 100 - effectiveSplit,
        calculated_amount: brokerageFee,
        source_of_funds: "brokerage",
        cap_applied: false,
        status: "pending",
      })
    }
    if (transactionFee > 0) {
      distributions.push({
        transaction_id: transaction.id,
        brokerage_id: transaction.brokerage_id,
        agent_id: transaction.agent_id,
        distribution_type: "fee",
        calculation_type: "flat",
        calculation_value: transactionFee,
        calculated_amount: transactionFee,
        source_of_funds: "agent",
        status: "pending",
      })
    }

    // Check for existing distributions, then write all side-effects in parallel
    const { data: existing, error: existingErr } = await supabase
      .from("commission_distributions")
      .select("id")
      .eq("transaction_id", transaction.id)
      .eq("brokerage_id", gate.brokerageId)
      .limit(1)
    // CLAUDE.md §3 (lane 159F1): a refused read is not "no lines yet" — booking on top of it would double the distribution.
    if (existingErr) return { success: false, error: "The deal's distribution lines could not be read — nothing was recalculated." }

    const writes: Promise<unknown>[] = []

    if (!existing || existing.length === 0) {
      // The refusal is READ and returned (it was swallowed: the books silently lacked the lines while the call said success).
      const { error: distErr } = await supabase.from("commission_distributions").insert(distributions)
      if (distErr) return { success: false, error: "The deal's distribution lines could not be booked — nothing was recalculated." }
    }

    if (!capData?.is_capped && brokerageFee > 0) {
      const newPaid = (capData?.cap_paid_to_date ?? 0) + brokerageFee
      const nowCapped = newPaid >= (capData?.cap_amount ?? 999999)
      writes.push(
        (async () => {
          try {
            return await supabase
              .from("agent_cap_tracking")
              .update({ cap_paid_to_date: newPaid, is_capped: nowCapped })
              .eq("agent_id", transaction.agent_id)
          } catch (err: unknown) {
            // Silent fail - cap tracking should not block transaction
          }
        })()
      )
    }

    // NOTE: agent_earnings (the period mtd/ytd dashboard aggregate) is owned and
    // populated by the earnings-rollup cron, which SUMS agent_commissions across the
    // period. This manual per-transaction path must NOT upsert agent_earnings — doing
    // so would overwrite the YTD total with a single deal's values (transaction_count
    // 1). (Previously this upsert silently failed on a missing unique constraint; now
    // that the constraint exists it would corrupt the aggregate, so it's removed.)

    await Promise.all(writes)
  }

  // These are the recalculated payout amounts on the seven-year deal stamp. The
  // loop returned { success: true, data: updatedCommissions } whatever happened,
  // so a refused write handed the caller the NEW numbers while the stored rows
  // kept the OLD ones — the caller displayed a recalculation that never landed.
  for (const comm of updatedCommissions) {
    const { data: recalcRows, error: recalcError } = await supabase
      .from("transaction_commissions")
      .update({ calculated_amount: comm.calculated_amount })
      .eq("id", comm.id)
      .eq("transaction_id", gate.transactionId)
      .select("id")
    if (recalcError) {
      return { success: false, error: `Could not persist the recalculated commission ${comm.id}: ${recalcError.message}` }
    }
    if ((recalcRows ?? []).length !== 1) return { success: false, error: "A commission line changed while it was recalculated — nothing more was written. Refresh and try again." }
  }

  revalidatePath("/transactions")
  return { success: true, data: updatedCommissions }
  })
}

export async function markCommissionPaid(commissionId: string, paidDate: string, checkNumber?: string) {
  // The deal desk FIRST, then the books: marking a payout paid keeps the brokerage's books, so the seat must also be in
  // BROKERAGE_FINANCE_ADMIN_USER_TYPES (the narrowing app/actions/transactions.ts requireTransactionActor applies with
  // requireFinance). The desk makes a broker's reach office-filtered (Q33: owner tenant-wide, broker per location).
  const gate = await dealDeskWriteContext({ table: "transaction_commissions", rowId: commissionId })
  if (!gate.ok) return { success: false, error: gate.error }
  const { isBrokerageFinanceAdmin } = await import("@/lib/auth/resolve-user-role")
  if (!isBrokerageFinanceAdmin({ user_type: gate.userType })) {
    return { success: false, error: "Only the brokerage's broker or admin can mark a commission paid." }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return await ledgerSessionAction({ brokerageId: gate.brokerageId, action: "commission.line.mark_paid", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "transaction_commission", id: commissionId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", detail: { effective_user_id: gate.userId, paid_date: paidDate } }, async () => {
  const supabase = gate.db
  const { data, error } = await supabase
    .from("transaction_commissions")
    .update({ status: "paid", paid_date: paidDate, check_number: checkNumber })
    .eq("id", commissionId)
    .eq("transaction_id", gate.transactionId)
    .select()
    .single()

  // The stamp is the seven-year record; the agent's payable ledger has to agree
  // with it. Before this, marking paid here left agent_commissions on 'pending'
  // and the two surfaces disagreed about whether the agent had been paid.
  if (data) {
    await syncStampToAgentLedger(supabase, {
      transaction_id: (data as { transaction_id: string }).transaction_id,
      recipient_type: (data as { recipient_type: string }).recipient_type,
      recipient_id:   (data as { recipient_id?: string | null }).recipient_id ?? null,
      status:         "paid",
      paid_date:      paidDate,
    })
  }

  if (error) {
    console.error("Error marking commission paid:", error)
    return { success: false, error: error.message }
  }
  revalidatePath("/transactions")
  return { success: true, data }
  })
}

// ============================================
// REPAIR NEGOTIATIONS
// ============================================

export async function submitRepairRequest(requestData: {
  transaction_id: string
  requested_by: "buyer" | "seller"
  item_description: string
  estimated_cost?: number
  priority?: string
  notes?: string
}) {
  const gate = await dealDeskWriteContext({ transactionId: requestData.transaction_id })
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const { data, error } = await supabase
    .from("transaction_repair_negotiations")
    .insert({ ...requestData, transaction_id: gate.transactionId, brokerage_id: gate.brokerageId, status: "requested" })
    .select()
    .single()

  if (error) {
    console.error("Error submitting repair request:", error)
    return { success: false, error: error.message }
  }

  await writeTimelineLine(gate.db, gate.brokerageId, {
    transaction_id: gate.transactionId,
    activity_type: "repair_requested",
    description: `Repair request submitted: ${requestData.item_description}`,
  })
  revalidatePath("/transactions")
  return { success: true, data }
}

export async function respondToRepairRequest(
  requestId: string,
  response: "accepted" | "rejected" | "counter",
  counterOffer?: number,
  notes?: string,
) {
  const gate = await dealDeskWriteContext({ table: "transaction_repair_negotiations", rowId: requestId })
  if (!gate.ok) return { success: false, error: gate.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return await ledgerSessionAction({ brokerageId: gate.brokerageId ?? "", action: "transaction.repair_request.respond", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "transaction_repair_negotiation", id: requestId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED", detail: { effective_user_id: gate.userId, response } }, async () => {
  const supabase = gate.db
  // Map response → status CHECK (requested|countered|approved|rejected|withdrawn|completed).
  const RESPONSE_STATUS: Record<"accepted" | "rejected" | "counter", string> = {
    accepted: "approved",
    rejected: "rejected",
    counter: "countered",
  }
  const updates: Record<string, unknown> = {
    status: RESPONSE_STATUS[response],
    response_note: notes,
    responded_at: new Date().toISOString(),
    // counter offer goes into estimated_cost (the only numeric offer column).
    ...(response === "counter" && counterOffer !== undefined ? { estimated_cost: counterOffer } : {}),
  }

  const { data, error } = await supabase
    .from("transaction_repair_negotiations")
    .update(withoutRowIdentity(updates))
    .eq("id", requestId).eq("transaction_id", gate.transactionId)
    .select("*, transactions(id)")
    .single()

  if (error) {
    console.error("Error responding to repair request:", error)
    return { success: false, error: error.message }
  }

  if (data) {
    await writeTimelineLine(gate.db, gate.brokerageId, { transaction_id: gate.transactionId, activity_type: "repair_response", description: `Repair request ${response}: ${data.item_description}` })
  }
  revalidatePath("/transactions")
  return { success: true, data }
  })
}

export async function finalizeRepairNegotiation(
  requestId: string,
  resolution: "repair" | "credit" | "as_is",
  finalAmount?: number,
) {
  const gate = await dealDeskWriteContext({ table: "transaction_repair_negotiations", rowId: requestId })
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  // Map resolution → status CHECK; finalAmount→actual_cost; persist the
  // resolution detail in notes (no resolution/final_amount/resolved_at columns).
  const RESOLUTION_STATUS: Record<"repair" | "credit" | "as_is", string> = {
    repair: "completed",
    credit: "approved",
    as_is: "rejected",
  }
  const { data, error } = await supabase
    .from("transaction_repair_negotiations")
    .update({
      status: RESOLUTION_STATUS[resolution] ?? "completed",
      actual_cost: finalAmount ?? null,
      responded_at: new Date().toISOString(),
      notes: `Resolved: ${resolution}${finalAmount != null ? ` ($${finalAmount})` : ""}`,
    })
    .eq("id", requestId).eq("transaction_id", gate.transactionId)
    .select("*, transactions(id)")
    .single()

  if (error) {
    console.error("Error finalizing repair negotiation:", error)
    return { success: false, error: error.message }
  }

  if (data) {
    await writeTimelineLine(gate.db, gate.brokerageId, {
      transaction_id: gate.transactionId,
      activity_type: "repair_resolved",
      description: `Repair negotiation resolved: ${resolution} - $${finalAmount || 0}`,
    })
  }
  revalidatePath("/transactions")
  return { success: true, data }
}

// ============================================
// DASHBOARD STATS
// ============================================

export async function getTransactionStats(agentId?: string) {
  const supabase = await createClient()

  // tenant anchor (scope burn-down): resolve the caller's brokerage and scope
  // every dashboard count to it (RLS remains the backstop).
  const { data: { user } } = await supabase.auth.getUser()
  let brokerageId: string | null = null
  if (user) {
    const { data: profile } = await supabase
      .from("users")
      .select("brokerage_id")
      .eq("id", user.id)
      .maybeSingle()
    brokerageId = profile?.brokerage_id ?? null
  }

  let activeQuery = supabase
    .from("transactions")
    .select("id", { count: "exact", head: true })
    .in("status", ["under_contract"])
  if (agentId) activeQuery = activeQuery.eq("agent_id", agentId)
  if (brokerageId) activeQuery = activeQuery.eq("brokerage_id", brokerageId)
  const { count: activeCount } = await activeQuery

  const { count: pendingDocsCount } = await supabase
    .from("transaction_documents")
    // 'pending' is not a value this ladder has — the writer inserts
    // 'requested' — so this count was always zero.
    .select("id", { count: "exact", head: true })
    .in("status", [...DOCUMENT_OPEN_STATUSES])

  const today = new Date().toISOString().split("T")[0]
  let tasksQuery = supabase
    .from("tasks")
    .select("id", { count: "exact", head: true })
    .eq("due_date", today)
    .eq("status", "pending")
  if (brokerageId) tasksQuery = tasksQuery.eq("brokerage_id", brokerageId)
  const { count: tasksToday } = await tasksQuery

  const startOfMonth = new Date()
  startOfMonth.setDate(1)
  const endOfMonth = new Date(startOfMonth)
  endOfMonth.setMonth(endOfMonth.getMonth() + 1)

  let closingQuery = supabase
    .from("transactions")
    .select("id", { count: "exact", head: true })
    .in("status", [...TRANSACTION_STATUSES_IN_ESCROW])
    .gte("close_date", startOfMonth.toISOString())
    .lt("close_date", endOfMonth.toISOString())
  if (brokerageId) closingQuery = closingQuery.eq("brokerage_id", brokerageId)
  const { count: closingThisMonth } = await closingQuery

  return {
    activeCount: activeCount || 0,
    pendingDocsCount: pendingDocsCount || 0,
    tasksToday: tasksToday || 0,
    closingThisMonth: closingThisMonth || 0,
  }
}

export async function getPendingDocuments(transactionId?: string, limit = 20) {
  const supabase = await createClient()
  let query = supabase
    .from("transaction_documents")
    .select("*, transactions(id, property_address)")
    .in("status", [...DOCUMENT_OPEN_STATUSES])
    .order("created_at", { ascending: false })
    .limit(limit)

  if (transactionId) query = query.eq("transaction_id", transactionId)

  const { data, error } = await query
  if (error) {
    console.error("Error fetching pending documents:", error)
    return []
  }

  return (
    data?.map((doc) => ({
      id: doc.id,
      type: doc.document_type || doc.name,
      transaction: doc.transactions?.property_address || "Unknown",
      dueDate: doc.due_date || "Not set",
      priority: doc.priority || "medium",
    })) || []
  )
}

export async function generateClientTimeline(transactionId: string, transactionType: string, financingType: string) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const { data: transaction, error: transactionError } = await supabase
    .from("transactions")
    .select("*")
    .eq("id", transactionId)
    .single()
  // A refused read resolves in supabase-js — without this, "permission denied"
  // would arrive as `transaction === null` and read as "no such transaction".
  if (transactionError) return { success: false, error: transactionError.message }
  if (!transaction) return { success: false }

  const timelinePrompt = `Generate realistic transaction timeline:

Transaction Type: ${transactionType}
Financing: ${financingType}
Closing Date: ${transaction.close_date || "TBD"}

Create milestones for ${transactionType === "buyer_side" ? "BUYER" : "SELLER"}:

Each milestone needs:
- name (client-friendly)
- target_date
- what_happens
- why_it_matters
- typical_duration_days
- potential_delays
- client_actions

Be realistic. Don't overpromise.

Return JSON array of milestones.`

    const timeline = JSON.parse(await runPipelineSimple(timelinePrompt, { feature: "transaction_timeline" }))

  // THE TRANSACTION IS THE MILESTONE'S TENANT, and it is already loaded above.
  // Every consumer of transaction_milestones narrows on brokerage_id —
  // lib/transactions/milestone-service (seed/ensure/complete, which also DEDUPES
  // on it, so unstamped rows get silently duplicated), deadline-monitor,
  // closing-orchestration, closing-war-room, title-closing-watchtower,
  // lib/kernel/transactions, copilot, the calendar and the lender portal — so an
  // AI-generated client timeline written without the stamp was invisible to the
  // deadline monitor, the war room and the client portal alike, while still
  // occupying the transaction's milestone list for nobody.
  if (!transaction.brokerage_id) {
    return { success: false, error: "Transaction has no brokerage — refusing to write untenanted milestones" }
  }

  if (timeline.data?.milestones) {
    for (const milestone of timeline.data.milestones) {
      const { error: milestoneError } = await supabase.from("transaction_milestones").insert({
        transaction_id: transactionId,
        brokerage_id: transaction.brokerage_id,
        milestone_name: milestone.name,
        milestone_type: milestone.type || "date_driven",
        target_date: milestone.target_date,
        status: "pending", // CHECK: pending|completed|overdue|cancelled
        is_client_visible: true,
      })
      if (milestoneError) {
        console.error(`[generateClientTimeline] failed to insert milestone "${milestone.name}":`, milestoneError.message)
      }
    }
  }

  return { success: true, milestones: timeline.data?.milestones || [] }
}

// TOMBSTONE (wave 157, lane 157O.3 — CLAUDE.md §1 case 1, owner D25): generateCostBreakdown(transactionId) lived here — the
// model-authored closing-cost estimate (runPipelineSimple → JSON amounts → cost_breakdown_tracking). SURVIVOR:
// app/actions/transactions/closing-cost-estimate.ts:41 saveClosingCostEstimateAction — the deterministic engine
// (lib/calculators/engine.ts runCalculator "closing_cost_estimate") over the deal's recorded price or a labeled scenario price and
// the person's own figures. See the tombstone in app/actions/transactions.ts for what was merged and what was not.

export async function generateStatusUpdate(transactionId: string) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const { data: transaction } = await supabase
    .from("transactions")
    .select(`*, transaction_milestones(*), transaction_lenders(*)`)
    .eq("id", transactionId)
    .single()

  if (!transaction) return { success: false }

  // `upcoming` is not one of the four values transaction_milestones_status_check admits
  // (cancelled|completed|overdue|pending), so this list was ALWAYS empty and every
  // AI-written client update said "Upcoming: " with nothing after it. MILESTONE_STATUS
  // (lib/transactions/transaction-stages.ts:81) is the ONE vocabulary for this column.
  const recentMilestones = transaction.transaction_milestones?.filter((m: any) => m.status === MILESTONE_STATUS.COMPLETED).slice(-3)
  const upcomingMilestones = transaction.transaction_milestones?.filter(
    (m: any) => m.status === MILESTONE_STATUS.PENDING || m.status === MILESTONE_STATUS.OVERDUE,
  ).slice(0, 3)

  // `transactions.current_stage` and `transactions.days_in_current_stage` DO NOT EXIST —
  // this prompt rendered "Current Stage: undefined / Days in Stage: 0" on every run.
  // The stage lives in `transactions.stage`; how long it has been there is recorded by
  // the lifecycle event the stage engine emits (transitionLifecycle, "stage.advanced").
  //
  // DOTTED WRITE PATH (CLAUDE.md §1, lane BC 2026-09-08 hunt 1): transitionLifecycle
  // (lib/kernel/lifecycle.ts) writes `event_type = \`lifecycle.${eventType}\`` — never the
  // bare eventType string. stage-progression.ts passes eventType "stage.advanced", so the
  // row actually lands as "lifecycle.stage.advanced" (confirmed by
  // lib/platform/tenant-webhooks-core.ts:94, which already names it correctly). This query
  // read the undotted string and so matched ZERO rows on every call — `stageEnteredAt`
  // silently fell back to `transaction.updated_at` (any field write, not just a stage
  // advance) for every AI status-update generation. Fixed onto what is actually written.
  const { data: lastAdvance } = await supabase
    .from("lifecycle_events")
    .select("created_at")
    .eq("entity_type", "transaction")
    .eq("entity_id", transactionId)
    .eq("event_type", "lifecycle.stage.advanced")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  const stageEnteredAt = lastAdvance?.created_at ?? transaction.updated_at ?? null
  const daysInStage = stageEnteredAt
    ? Math.max(0, Math.floor((Date.now() - new Date(stageEnteredAt).getTime()) / (1000 * 60 * 60 * 24)))
    : 0

  const updatePrompt = `Generate client-friendly status update:

Current Stage: ${transaction.stage ?? transaction.status ?? "unknown"}
Days in Stage: ${daysInStage}
Recent Completed: ${recentMilestones?.map((m: any) => m.milestone_name).join(", ")}
Upcoming: ${upcomingMilestones?.map((m: any) => m.milestone_name).join(", ")}

Write 2-3 sentences:
1. Current status clearly
2. Next steps expectations
3. Address delays honestly or reassure if on track
4. Action needed if applicable

Tone: Honest, reassuring, specific (no vague language)`

    const update = JSON.parse(await runPipelineSimple(updatePrompt, { feature: "transaction_update" }))

  if (update.data?.update) {
    await bestEffort(supabase.from("client_friendly_updates").insert({
      transaction_id: transactionId,
      update_text: update.data.update,
      update_type: "status_change",
      ai_generated: true,
      tone: "informative",
      sent_via: "portal",
    }), "AI-generated client update text; regenerated on the next status change")
    return { success: true, update: update.data.update }
  }

  return { success: false }
}

export async function generateSmartChecklist(transactionId: string, stage: string) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return await ledgerSessionAction({ brokerageId: gate.brokerageId ?? "", action: "transaction.checklist.generate", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "transaction", id: transactionId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { effective_user_id: gate.userId, stage } }, async () => {
  const supabase = gate.db

  // Tenant anchor: the checklist rows carry brokerage_id, and the honest place
  // to get it is the transaction itself (RLS-scoped for a tenant caller, so a
  // foreign deal reads as absent, not as someone else's).
  const { data: txnRow, error: txnErr } = await supabase
    .from("transactions")
    .select("id, brokerage_id")
    .eq("id", transactionId)
    .maybeSingle()
  if (txnErr) return { success: false, error: txnErr.message }
  if (!txnRow) return { success: false, error: "Transaction not found" }

  const checklistPrompt = `Generate smart checklist for transaction stage: ${stage}

Create tasks for:
- Agent responsibilities
- Client responsibilities
- Vendor coordination
- Document requirements
- Deadline tracking

Each task:
- task_name
- task_description
- assigned_to_role (client|agent|lender|title|vendor)
- priority (low|medium|high|critical)
- due_date_offset (days from now)
- client_visible (boolean)
- help_content

Return JSON array of tasks.`

    const checklist = JSON.parse(await runPipelineSimple(checklistPrompt, { feature: "transaction_checklist" }))

  // HONESTY CONTRACT (same as ai-coordinator-panel.tsx): report the server's
  // verdict — proposedCount (what the model suggested) vs createdCount (what the
  // database now agrees with) plus per-row `skipped` refusals. supabase-js
  // RESOLVES refusals (§3), so every insert below reads its error; the old loop
  // discarded them all and this function said { success: true } no matter what.
  const proposedTasks: any[] = Array.isArray(checklist.data?.tasks) ? checklist.data.tasks : []
  if (proposedTasks.length === 0) {
    return { success: false, error: "The model proposed no checklist tasks — nothing was written.", proposedCount: 0, createdCount: 0, skipped: [] as string[] }
  }

  const { data: checklistRecord, error: checklistErr } = await supabase
    .from("smart_checklists")
    .insert({
      transaction_id: transactionId,
      brokerage_id: txnRow.brokerage_id,
      checklist_type: "stage_specific",
      total_items: proposedTasks.length,
      completed_items: 0,
      percent_complete: 0,
      auto_generated: true,
    })
    .select()
    .single()

  if (checklistErr || !checklistRecord) {
    return {
      success: false,
      error: checklistErr?.message ?? "The checklist row was refused — no tasks were written.",
      proposedCount: proposedTasks.length,
      createdCount: 0,
      skipped: [] as string[],
    }
  }

  let createdCount = 0
  const skipped: string[] = []
  for (const task of proposedTasks) {
        // task_items links to the transaction via checklist_id → smart_checklists,
        // not a direct transaction_id. Real columns: title/description/assigned_to/
        // completed (no status/client_visible).
        //
        // THE DEADLINE WAS ASKED FOR AND THEN THROWN AWAY. The prompt above
        // requires `due_date_offset (days from now)` on every task, and this
        // insert dropped it, so `task_items.due_date` was NULL on every row this
        // generator has ever written. detectTransactionIssues, ~40 lines below,
        // reads exactly that column to count OVERDUE TASKS
        // (`!t.completed && t.due_date && new Date(t.due_date) < new Date()`) and
        // feeds the count into the transaction-health prompt — so "Overdue Tasks"
        // was structurally 0 for every deal on the platform and the health score
        // was computed as if no checklist task were ever late. Deadline tracking
        // was in the prompt, in the schema and in the reader; only the write was
        // missing.
        //
        // A non-numeric or negative offset is left NULL rather than coerced:
        // a fabricated deadline on a compliance checklist is worse than an
        // absent one.
        const offsetDays = Number(task.due_date_offset)
        const dueDate = Number.isFinite(offsetDays) && offsetDays >= 0
          ? new Date(Date.now() + offsetDays * 86_400_000).toISOString()
          : null
        const { error: itemErr } = await supabase.from("task_items").insert({
          checklist_id: checklistRecord.id,
          brokerage_id: txnRow.brokerage_id,
          title: task.task_name,
          description: task.task_description,
          assigned_to: task.assigned_to_role,
          priority: task.priority,
          due_date: dueDate,
          completed: false,
        })
        if (itemErr) {
          skipped.push(`${task.task_name ?? "(untitled task)"}: ${itemErr.message}`)
        } else {
          createdCount += 1
        }
  }

  // total_items was written from the PROPOSAL; if the database refused some,
  // the stored denominator would overstate the checklist. Correct it to what
  // actually landed — a refusal here is reported, never swallowed.
  if (createdCount !== proposedTasks.length) {
    const { error: fixErr } = await supabase
      .from("smart_checklists")
      .update({ total_items: createdCount })
      .eq("id", checklistRecord.id)
    if (fixErr) skipped.push(`checklist total_items correction refused: ${fixErr.message}`)
  }

  return {
    success: createdCount > 0,
    error: createdCount > 0 ? undefined : "Every proposed task was refused by the database.",
    checklistId: checklistRecord.id,
    proposedCount: proposedTasks.length,
    createdCount,
    skipped,
  }
  })
}

/**
 * READER for the smart-checklist card (app/dashboard/transactions/[id]/
 * smart-checklist-panel.tsx). task_items has no direct transaction FK — it
 * links via checklist_id → smart_checklists.transaction_id (same join the
 * health counter below uses).
 *
 * Deliberately the CALLER'S RLS client, not the write gate: a read_only
 * support grant may look, and RLS scopes a tenant user to their own deals.
 * Every read destructures { error } (§3) — a refused read comes back as
 * { success: false }, never as an empty (and therefore reassuring) checklist.
 */
export async function getSmartChecklists(transactionId: string): Promise<
  | {
      success: true
      checklists: Array<{
        id: string
        checklist_type: string | null
        total_items: number | null
        completed_items: number | null
        percent_complete: number | null
        auto_generated: boolean | null
        created_at: string | null
      }>
      items: Array<{
        id: string
        checklist_id: string
        title: string | null
        description: string | null
        assigned_to: string | null
        priority: string | null
        due_date: string | null
        completed: boolean | null
        completed_at: string | null
        created_at: string | null
      }>
    }
  | { success: false; error: string }
> {
  const supabase = await createClient()
  const { data: checklists, error: clErr } = await supabase
    .from("smart_checklists")
    .select("id, checklist_type, total_items, completed_items, percent_complete, auto_generated, created_at")
    .eq("transaction_id", transactionId)
    .order("created_at", { ascending: false })
  if (clErr) return { success: false, error: clErr.message }

  const checklistIds = (checklists ?? []).map((c: any) => c.id)
  if (checklistIds.length === 0) return { success: true, checklists: [], items: [] }

  const { data: items, error: itErr } = await supabase
    .from("task_items")
    .select("id, checklist_id, title, description, assigned_to, priority, due_date, completed, completed_at, created_at")
    .in("checklist_id", checklistIds)
    .order("created_at", { ascending: true })
  if (itErr) return { success: false, error: itErr.message }

  return { success: true, checklists: checklists ?? [], items: (items ?? []) as any }
}

/**
 * The COMPLETION WRITER task_items never had. The card renders a checkbox per
 * task; this is what the checkbox lands on.
 *
 * §3, both traps: the error is read AND the update is `.select()`-counted —
 * an UPDATE that matched nothing resolves `{ data: [], error: null }`, which is
 * byte-identical to one that worked. Zero rows here means the tenant/transaction
 * predicate refused (or the task is gone), and that is reported as a failure,
 * never as success.
 *
 * Tenant scope comes from the SESSION via the write gate (§4); the task is
 * additionally pinned to the transaction the caller is looking at through the
 * checklist join, so a valid task id from another deal cannot be flipped from
 * this page.
 */
export async function setTaskItemCompleted(
  taskItemId: string,
  transactionId: string,
  completed: boolean,
): Promise<{ success: true; rollupError?: string } | { success: false; error: string }> {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const receipted = await ledgerSessionAction({ brokerageId: gate.brokerageId ?? "", action: "transaction.task_item.set_completed", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "task_item", id: taskItemId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { effective_user_id: gate.userId, transaction_id: transactionId, completed } }, async (): Promise<{ success: true; rollupError?: string } | { success: false; error: string }> => {
  const supabase = gate.db

  // Pin the task to THIS transaction (task → checklist → transaction).
  const { data: taskRow, error: taskErr } = await supabase
    .from("task_items")
    .select("id, checklist_id")
    .eq("id", taskItemId)
    .maybeSingle()
  if (taskErr) return { success: false, error: taskErr.message }
  if (!taskRow?.checklist_id) return { success: false, error: "Task not found" }

  const { data: checklistRow, error: clErr } = await supabase
    .from("smart_checklists")
    .select("id, transaction_id")
    .eq("id", taskRow.checklist_id)
    .maybeSingle()
  if (clErr) return { success: false, error: clErr.message }
  if (!checklistRow || checklistRow.transaction_id !== transactionId) {
    return { success: false, error: "Task does not belong to this transaction" }
  }

  // Session-tenant check: the transaction must be in the caller's brokerage.
  const { data: txnRow, error: txnErr } = await supabase
    .from("transactions")
    .select("id, brokerage_id")
    .eq("id", transactionId)
    .maybeSingle()
  if (txnErr) return { success: false, error: txnErr.message }
  if (!txnRow) return { success: false, error: "Transaction not found" }
  if (gate.brokerageId && txnRow.brokerage_id !== gate.brokerageId) {
    return { success: false, error: "Transaction is not in your brokerage" }
  }

  const { data: updated, error: updErr } = await supabase
    .from("task_items")
    .update({ completed, completed_at: completed ? new Date().toISOString() : null })
    .eq("id", taskItemId)
    .eq("checklist_id", checklistRow.id)
    .select("id")
  if (updErr) return { success: false, error: updErr.message }
  if (!updated || updated.length === 0) {
    return { success: false, error: "The update matched no task — nothing was changed." }
  }

  // Roll the count up onto the checklist so completed_items / percent_complete
  // (which the health scorer's denominator reads) stay true. A refusal here is
  // returned beside the success, not swallowed.
  let rollupError: string | undefined
  const { data: allItems, error: countErr } = await supabase
    .from("task_items")
    .select("completed")
    .eq("checklist_id", checklistRow.id)
  if (countErr) {
    rollupError = countErr.message
  } else {
    const total = (allItems ?? []).length
    const done = (allItems ?? []).filter((t: any) => t.completed).length
    const { error: rollErr } = await supabase
      .from("smart_checklists")
      .update({
        completed_items: done,
        percent_complete: total > 0 ? Math.round((done / total) * 100) : 0,
      })
      .eq("id", checklistRow.id)
    if (rollErr) rollupError = rollErr.message
  }

  return rollupError ? { success: true, rollupError } : { success: true }
  })
  return receipted.success === true ? { success: true, ...("rollupError" in receipted ? { rollupError: receipted.rollupError } : {}) } : { success: false, error: ("error" in receipted && receipted.error) || "Not done" }
}

export async function detectTransactionIssues(transactionId: string) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return await ledgerSessionAction({ brokerageId: gate.brokerageId ?? "", action: "transaction.health.detect_issues", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "transaction", id: transactionId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { effective_user_id: gate.userId } }, async () => {
  const supabase = gate.db
  const { data: transaction } = await supabase
    .from("transactions")
    .select(`*, transaction_milestones(*), transaction_lenders(*)`)
    .eq("id", transactionId)
    .single()

  if (!transaction) return { success: false }

  const overdueMilestones = transaction.transaction_milestones?.filter(
    (m: any) => m.status !== "completed" && new Date(m.target_date) < new Date(),
  )

  // task_items has no direct FK to transactions — it links via
  // checklist_id → smart_checklists.transaction_id. Fetch through the checklists.
  const { data: txChecklists } = await supabase
    .from("smart_checklists")
    .select("id")
    .eq("transaction_id", transactionId)
  const checklistIds = (txChecklists || []).map((c: any) => c.id)
  let overdueTasks: any[] = []
  if (checklistIds.length > 0) {
    const { data: tasks } = await supabase
      .from("task_items")
      .select("completed, due_date")
      .in("checklist_id", checklistIds)
    overdueTasks = (tasks || []).filter(
      (t: any) => !t.completed && t.due_date && new Date(t.due_date) < new Date(),
    )
  }

  const issuePrompt = `Analyze transaction health:

Days in Current Stage: ${transaction.days_in_current_stage || 0}
Overdue Milestones: ${overdueMilestones?.length || 0}
Overdue Tasks: ${overdueTasks?.length || 0}
Financing Status: ${transaction.transaction_lenders?.[0]?.underwriting_status || "unknown"}

Detect issues:
- Timeline delays
- Communication gaps
- Documentation problems
- Financing risks
- Coordination issues

Return:
{
  "health_score": 85,
  "health_status": "healthy|at_risk|critical",
  "narrative": "two or three sentences explaining the score in plain language",
  "red_flags": [],
  "warning_signs": [],
  "recommendations": [],
  "requires_intervention": false
}`

    const analysis = JSON.parse(await runPipelineSimple(issuePrompt, { feature: "transaction_issue_analysis" }))

  if (analysis.data) {
    // `ai_narrative` is the finding here; `scored_at` is stamped alongside it.
    //
    // The deal-health breakdown (app/transactions/[transactionId]/page.tsx:112)
    // selects `ai_narrative` beside every score and orders on `scored_at`.
    // MEASURED LIVE against hrvaqgvukzxfskkcrwbt on 2026-08-28
    // (information_schema.columns): `scored_at` carries DEFAULT now(), so the
    // ordering was never actually broken — it is stamped explicitly only so the
    // value is visible to an offline scan instead of resting on a default no
    // file in this repo records. `ai_narrative` has NO default and NO writer:
    // the explanation beside every health score has been blank on every deal,
    // and the model that produced the score is the only thing that can write it,
    // which is why the prompt above now asks for it.
    await bestEffort(supabase.from("transaction_health_factors").insert({
      transaction_id: transactionId,
      factor_type: "comprehensive",
      factor_score: analysis.data.health_score || 100,
      ai_narrative: typeof analysis.data.narrative === "string" ? analysis.data.narrative : null,
      scored_at: new Date().toISOString(),
      red_flags: analysis.data.red_flags || [],
      warning_signs: analysis.data.warning_signs || [],
      recommendations: analysis.data.recommendations || [],
    }), "health breakdown history row; the analysis is returned to the caller")

    await bestEffort(supabase
      .from("transactions")
      .update({
        health_score: analysis.data.health_score || 100,
        health_status: analysis.data.health_status || "healthy",
      })
      .eq("id", transactionId), "health score cache on the deal; recomputed by every analysis")

    if (analysis.data.requires_intervention) {
      await bestEffort(supabase.from("proactive_interventions").insert({
        transaction_id: transactionId,
        issue_detected: analysis.data.red_flags?.[0] || "Health score declined",
        severity: analysis.data.health_status === "critical" ? "critical" : "medium",
        ai_recommendation: analysis.data.recommendations?.[0] || "Review transaction status",
        resolved: false,
        client_impacted: true,
      }), "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent")
    }
  }

  return { success: true, analysis: analysis.data }
  })
}

// ============================================
// EDUCATIONAL CONTENT DELIVERY
// ============================================

/**
 * Deliver stage-appropriate education to the contact tied to this transaction.
 *
 * Post-1042: instead of writing to the dropped `educational_moments` table,
 * this resolves a published `learning_modules` row tagged with the matching
 * stage_tag and creates a `learning_assignments` row for the buyer/seller
 * contact. The customer portal feed surfaces it from there.
 */
export async function deliverEducationalContent(transactionId: string, stage: string) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, message: gate.error }
  const supabase = gate.db

  const { data: transaction } = await supabase
    .from("transactions")
    .select("id, brokerage_id, buyer_contact_id, seller_contact_id, contact_id")
    .eq("id", transactionId)
    .maybeSingle()
  if (!transaction) throw new Error("Transaction not found")

  const contactId =
    (transaction.buyer_contact_id as string | null) ??
    (transaction.seller_contact_id as string | null) ??
    (transaction.contact_id as string | null)
  if (!contactId)            return { success: false, message: "No contact tied to transaction" }
  if (!transaction.brokerage_id) return { success: false, message: "No brokerage on transaction" }

  // Map the legacy stage string to learning_modules.stage_tags vocabulary.
  const stageTags: Record<string, string[]> = {
    offer:           ["offer_accepted", "offer_submitted"],
    inspection:      ["inspection_scheduled", "inspection_period"],
    appraisal:       ["appraisal_ordered", "appraisal", "appraisal_completed"],
    clear_to_close:  ["clear_to_close_received", "closing_prep"],
  }
  const tags = stageTags[stage] ?? [stage]

  const { data: candidates } = await supabase
    .from("learning_modules")
    .select("id, title")
    .eq("brokerage_id", transaction.brokerage_id)
    .eq("status", "published")
    .overlaps("stage_tags", tags)
    .order("display_priority", { ascending: false })
    .limit(1)

  const moduleRow = (candidates ?? [])[0] as { id: string; title: string } | undefined
  if (!moduleRow) return { success: false, message: `No learning module published for stage ${stage}` }

  const { data: existing } = await supabase
    .from("learning_assignments")
    .select("id")
    .eq("contact_id", contactId)
    .eq("module_id", moduleRow.id)
    .maybeSingle()
  if (existing) return { success: false, message: "Content already delivered" }

  await bestEffort(supabase.from("learning_assignments").insert({
    brokerage_id:    transaction.brokerage_id,
    module_id:       moduleRow.id,
    contact_id:      contactId,
    signal_source:   `stage:${stage}`,
    signal_metadata: { transaction_id: transactionId, stage },
    priority_score:  70,
    status:          "open",
  }), "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent")

  return { success: true, content: moduleRow, message: `Educational content delivered for ${stage} stage` }
}

// ============================================
// TRANSACTION HEALTH MONITORING
// ============================================

export async function monitorTransactionHealth(transactionId: string) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  const { data: transaction } = await supabase
    .from("transactions")
    // communications was a writer-less legacy table (burn-down round 6 repoint) — transaction_communications is the WRITTEN per-deal comms log
    .select(`*, transaction_milestones(*), transaction_communications(*)`)
    .eq("id", transactionId)
    .maybeSingle()

  if (!transaction) throw new Error("Transaction not found")

  const milestones = transaction.transaction_milestones || []
  const communications = transaction.transaction_communications || []

  const onTrackCount = milestones.filter(
    (m: any) => m.status === "completed" || new Date(m.target_date) > new Date(),
  ).length
  const delayedCount = milestones.filter(
    (m: any) => m.status !== "completed" && new Date(m.target_date) < new Date(),
  ).length

  // transaction_communications has no direction column (writer logs agent→client drafts/sends) —
  // the most recent logged comm stands in for the last client touch.
  const lastClientComm = communications
    .slice()
    .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0]

  const daysUntilClose = transaction.close_date
    ? Math.ceil((new Date(transaction.close_date).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    : 0

  const prompt = `Analyze transaction health and predict potential issues:

TRANSACTION DATA:
- Current Stage: ${transaction.status}
- Days Until Close: ${daysUntilClose}

TIMELINE STATUS:
- Milestones on track: ${onTrackCount}
- Milestones delayed: ${delayedCount}

COMMUNICATION PATTERNS:
- Last client response: ${lastClientComm ? new Date(lastClientComm.created_at).toLocaleDateString() : "None"}

Calculate health scores (0-100):
{
  "overall_health": 85,
  "narrative": "two or three sentences explaining the overall health score in plain language",
  "timeline_health": 90,
  "communication_health": 80,
  "documentation_health": 85,
  "financing_health": 90,
  "risk_factors": [],
  "recommendations": [],
  "predicted_close_date": "${transaction.close_date}",
  "confidence_in_closing": "high",
  "client_notification_needed": false,
  "broker_escalation_needed": false
}`

  try {
    const health = JSON.parse(await runPipelineSimple(prompt, { feature: "transaction_health" }))
    if (!health.data) throw new Error("Health analysis failed")

    await bestEffort(supabase
      .from("transactions")
      .update({
        health_score: health.data.overall_health,
        health_status:
          health.data.overall_health < 50 ? "critical" : health.data.overall_health < 75 ? "at_risk" : "healthy",
      })
      .eq("id", transactionId), "health score cache on the deal; recomputed by every analysis")

    // Same two stamps as the issue-analysis writer above — one vocabulary, so
    // the breakdown's narrative behaves identically whichever analysis produced
    // the row.
    await bestEffort(supabase.from("transaction_health_factors").insert({
      transaction_id: transactionId,
      factor_type: "comprehensive",
      factor_score: health.data.overall_health,
      ai_narrative: typeof health.data.narrative === "string" ? health.data.narrative : null,
      scored_at: new Date().toISOString(),
      red_flags: health.data.risk_factors,
      recommendations: health.data.recommendations,
    }), "health breakdown history row; the analysis is returned to the caller")

    return { success: true, health: health.data }
  } catch (error) {
    throw new Error("Health monitoring failed")
  }
}

// ============================================
// DELAY DETECTION & EARLY WARNING
// ============================================

export async function detectTransactionDelays(transactionId: string) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return await ledgerSessionAction({ brokerageId: gate.brokerageId ?? "", action: "transaction.timeline.detect_delays", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "transaction", id: transactionId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { effective_user_id: gate.userId } }, async () => {
  const supabase = gate.db
  const { data: transaction } = await supabase
    .from("transactions")
    .select(`*, transaction_milestones(*), tasks(*)`)
    .eq("id", transactionId)
    .maybeSingle()

  if (!transaction) throw new Error("Transaction not found")

  const delays: any[] = []

  for (const milestone of transaction.transaction_milestones || []) {
    if (new Date(milestone.target_date) < new Date() && milestone.status !== "completed") {
      const daysOverdue = Math.ceil(
        (Date.now() - new Date(milestone.target_date).getTime()) / (1000 * 60 * 60 * 24),
      )
      delays.push({
        type: "milestone_overdue",
        item: milestone.milestone_name,
        days_overdue: daysOverdue,
        responsible_party: milestone.responsible_party,
      })
    }
  }

  for (const task of transaction.tasks || []) {
    if (task.due_date && new Date(task.due_date) < new Date() && task.status !== "completed") {
      const daysOverdue = Math.ceil((Date.now() - new Date(task.due_date).getTime()) / (1000 * 60 * 60 * 24))
      delays.push({ type: "task_overdue", item: task.title, days_overdue: daysOverdue, assigned_to: task.assigned_to })
    }
  }

  if (delays.length === 0) return { success: true, delays: [], impact: null }

  const prompt = `Analyze the impact of these delays on closing date:

Target Close Date: ${transaction.close_date}
Current Delays: ${JSON.stringify(delays)}

{
  "will_delay_closing": false,
  "estimated_new_close_date": null,
  "days_delayed": 0,
  "critical_path_affected": false,
  "client_communication_needed": false,
  "recommended_client_message": "",
  "action_items": []
}`

    const impact = JSON.parse(await runPipelineSimple(prompt, { feature: "transaction_impact" }))

  if (impact.data?.client_communication_needed) {
    await bestEffort(supabase.from("timeline_transparency").insert({
      transaction_id: transactionId,
      delays,
      reason_for_delays: impact.data.action_items,
      impact_on_closing: impact.data.days_delayed,
      communicated_to_client: true,
    }), "delay transparency record from an AI impact read returned to the caller")
  }

  return { success: true, delays, impact: impact.data }
  })
}

// ============================================
// CELEBRATION MOMENTS
// ============================================

export async function celebrateMilestone(transactionId: string, milestone: string) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, message: gate.error }
  const supabase = gate.db

  const celebrations: Record<string, any> = {
    offer_accepted: { message: "Your offer was accepted! This is a huge step. Here's what happens next...", tone: "excited" },
    inspection_passed: { message: "Great news! The inspection went well. No major issues found. Moving forward!", tone: "reassuring" },
    appraisal_at_value: { message: "Excellent! The appraisal came in at value. This clears a major hurdle.", tone: "positive" },
    clear_to_close: { message: "Clear to Close! Your lender has approved everything. Closing date confirmed!", tone: "celebratory" },
    closed: { message: "Congratulations! The house is officially yours! Welcome home!", tone: "triumphant" },
  }

  const celebration = celebrations[milestone]
  if (!celebration) return { success: false, message: "No celebration for this milestone" }

  const { error: celebrationErr } = await supabase.from("client_friendly_updates").insert({
    transaction_id: transactionId,
    update_text: celebration.message,
    update_type: "celebration",
    tone: celebration.tone,
  })
  if (celebrationErr) return { success: false, message: `Celebration not recorded: ${celebrationErr.message}` }

  return { success: true, celebration, message: "Celebration moment recorded" }
}

// ============================================
// CLIENT PORTAL DASHBOARD DATA
// ============================================

/** Which side of the deal the portal viewer is on — buyer, seller, or unknown.
 *  Unknown is deliberate and safe: the roster redaction drops BOTH principals
 *  rather than guess. */
function resolveViewerSide(
  viewerContactId: string | null | undefined,
  transaction: { buyer_contact_id?: string | null; seller_contact_id?: string | null },
): "buyer" | "seller" | null {
  if (!viewerContactId) return null
  if (viewerContactId === transaction.seller_contact_id) return "seller"
  if (viewerContactId === transaction.buyer_contact_id)  return "buyer"
  return null
}

/**
 * Stamp the read receipt on a client's unread updates — THE WRITE HALF, MOVED
 * OUT OF THE LOADER ON PURPOSE.
 *
 * `client_friendly_updates.read_at` had three writers of the row and none that
 * ever marked it seen, so an agent could not tell an update the client had read
 * from one they had never opened. The stamp was first written inline inside
 * `loadClientDashboard`, and act-as-read-path-simulator refused it for two
 * reasons that are really one:
 *
 *   · this file's header names `loadClientDashboard` among the READERS
 *     deliberately left on the caller's RLS client — that is what lets a
 *     read_only act-as grant still SEE the tenant — and
 *   · every WRITER in this file must resolve its client from
 *     actingWriteContext(), because under an act-as grant the caller's client is
 *     refused by the TARGET tenant's RLS and supabase-js RESOLVES that refusal
 *     as success (§3). Forty writers were converted for exactly that reason.
 *
 * A function cannot be both. So the loader stays a reader and the write lives
 * here, behind the seam — and the split is not bookkeeping, it is the correct
 * behaviour: under a READ_ONLY grant the gate refuses and a support seat
 * previewing a client's dashboard no longer marks that client's mail as read.
 * For an ordinary client session the seam returns the caller's own client and
 * the path is byte-identical.
 *
 * Returns the refusal rather than throwing: a receipt that could not be stamped
 * must not cost the client the dashboard they asked for.
 */
async function stampClientUpdateReceipts(
  transactionId: string,
): Promise<{ stamped: number; refusal: string | null }> {
  const gate = await actingWriteContext()
  if (!gate.ok) return { stamped: 0, refusal: gate.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const receipted = await ledgerSessionAction({ brokerageId: gate.brokerageId ?? "", action: "transaction.client_update.mark_read", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "transaction", id: transactionId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { effective_user_id: gate.userId } }, async (): Promise<{ stamped: number; refusal: string | null }> => {
  // The predicate is the transaction plus "not already read" — never anything
  // the caller supplied about WHICH rows to touch; the contact was proven a
  // party to this transaction by the loader before this is reached. `.select()`
  // the update and COUNT it: an UPDATE that matches nothing resolves exactly
  // like one that worked (§3).
  const { data, error } = await gate.db
    .from("client_friendly_updates")
    .update({ read_at: new Date().toISOString() })
    .eq("transaction_id", transactionId)
    .is("read_at", null)
    .select("id")
  if (error) return { stamped: 0, refusal: error.message }
  return { stamped: (data ?? []).length, refusal: null }
  })
  return "stamped" in receipted ? receipted : { stamped: 0, refusal: receipted.error ?? "not recorded" }
}

export async function loadClientDashboard(transactionId: string, contactId?: string) {
  const supabase = await createClient()
  
  // Fetch transaction with full relationships - specify which foreign key to use.
  //
  // BOTH embeds must name their FK. The contacts one always did; agents(*) did
  // not, and transactions has THREE foreign keys into agents (agent_id,
  // buyer_agent_id, seller_agent_id — verified live). PostgREST cannot choose
  // between them and answers an ambiguous many-to-one embed with an error
  // rather than a row, which lands on the `!transaction` throw below and shows
  // the client "Transaction not found" for a transaction that exists. The
  // half-disambiguated select is the tell: whoever hit the contacts ambiguity
  // fixed the one they were looking at.
  const { data: transaction } = await supabase
    .from("transactions")
    .select(`*, contacts!transactions_contact_id_fkey(*), agents!transactions_agent_id_fkey(*)`)
    .eq("id", transactionId)
    .single()
  
  if (!transaction) throw new Error("Transaction not found")
  // A deal has up to three represented-contact links: contact_id (the client FK),
  // buyer_contact_id, seller_contact_id. Any of them may be the portal viewer —
  // on a dual deal the seller's portal must open the same transaction page, and
  // on a seller-side deal contact_id IS the seller. Matching only contact_id
  // locked legitimate parties out.
  if (contactId) {
    const allowedContacts = [
      transaction.contact_id,
      transaction.buyer_contact_id,
      transaction.seller_contact_id,
    ].filter(Boolean)
    if (!allowedContacts.includes(contactId)) {
      throw new Error("Unauthorized: Transaction does not belong to this contact")
    }
  }
  
  const persona = transaction.contacts?.contact_persona || (transaction.deal_type === "seller" ? "seller" : "buyer")

  // The contact whose portal feed we're reading. Post-1042, learning
  // assignments are keyed off contact_id, so resolve it once up front.
  const portalContactId: string | null =
    (transaction.buyer_contact_id as string | null) ??
    (transaction.seller_contact_id as string | null) ??
    (transaction.contact_id as string | null) ??
    null

  // Fetch all client-visible data in parallel from real tables
  const [
    milestones,
    clientFriendlyUpdates,
    transparencyUpdates,
    educationalMoments,
    timelineTransparency,
    titleEscrow,
    closingChecklist,
    teamContacts,
    requestedDocuments,
    health,
    costBreakdown,
  ] = await Promise.all([
    // Client-visible milestones
    supabase
      .from("transaction_milestones")
      .select("id, milestone_name, target_date, status, completed_at, notes")
      .eq("transaction_id", transactionId)
      .order("target_date", { ascending: true })
      .then(r => r.data || []),
    // Client-friendly updates. ai_generated/sent_via ADDED (§1, wave 56
    // dead-code sweep): both columns were written by the insert sites above
    // and read by nothing once getRecentUpdates (a dead duplicate of THIS
    // query) was deleted — readerless-write-census went 43→45 the moment the
    // dead reader stopped masking it. Selected here and surfaced on
    // combinedUpdates below so the portal can label AI-authored updates the
    // same way UnifiedInboxTab already does for messages.
    supabase
      .from("client_friendly_updates")
      .select("id, update_text, update_type, tone, created_at, read_at, ai_generated, sent_via")
      .eq("transaction_id", transactionId)
      .order("created_at", { ascending: false })
      .limit(15)
      .then(r => r.data || []),
    // Transparency updates
    supabase
      .from("transparency_updates")
      .select("id, title, plain_language_summary, stage, responsible_party, responsible_party_name, next_step, next_step_date, created_at")
      .eq("transaction_id", transactionId)
      .order("created_at", { ascending: false })
      .limit(10)
      .then(r => r.data || []),
    // Educational moments — post-1042, sourced from learning_assignments
    // joined with learning_modules. transaction_id is recorded in
    // signal_metadata when deliverEducationalContent() seeds the assignment.
    portalContactId
      ? supabase
          .from("learning_assignments")
          .select("id, signal_metadata, status, viewed_at, completed_at, created_at, module:module_id(title, body, channels)")
          .eq("contact_id", portalContactId)
          .contains("signal_metadata", { transaction_id: transactionId })
          .order("created_at", { ascending: false })
          .limit(5)
          .then(r => r.data || [])
      : Promise.resolve([]),
    // Timeline transparency (delays)
    supabase
      .from("timeline_transparency")
      .select("id, delays, reason_for_delays, impact_on_closing, communicated_to_client, created_at")
      .eq("transaction_id", transactionId)
      .order("created_at", { ascending: false })
      .limit(3)
      .then(r => r.data || []),
    // Title/Escrow - earnest money status only
    supabase
      .from("transaction_title_escrow")
      .select("earnest_money_amount, earnest_money_held_by, earnest_money_received_date")
      .eq("transaction_id", transactionId)
      .maybeSingle()
      .then(r => r.data),
    // Closing checklist - required items summary only
    supabase
      .from("closing_checklist_items")
      .select("id, item_name, category, completed, required")
      .eq("transaction_id", transactionId)
      .eq("required", true)
      .order("sequence", { ascending: true })
      .then(r => r.data || []),
    // Team contacts from participants
    supabase
      .from("transaction_participants")
      .select("id, role, name, company, email, phone")
      .eq("transaction_id", transactionId)
      .then(r => r.data || []),
    // Requested documents
    supabase
      .from("transaction_documents")
      .select("id, doc_label, doc_type, status, created_at")
      .eq("transaction_id", transactionId)
      .eq("status", "requested")
      .order("created_at", { ascending: false })
      .then(r => r.data || []),
    // Transaction health
    getTransactionHealth(transactionId),
    // Cost breakdown — BUILT (§1 wave 56 dead-code sweep): getCostBreakdown
    // stood below, never called, while lib/transactions/offer-bridge.ts:504-506
    // already names this exact gap in its own comment ("the client portal's
    // transaction detail reads transaction_cost_breakdown — writer-less until
    // now, so every client's cost panel rendered empty") and has written this
    // table since. The writer existed; the reader just never ran.
    getCostBreakdown(transactionId),
  ])
  
  const personaConfig = getPersonaConfig(persona, transaction.deal_type || "buyer")
  
  // Calculate progress from milestones. THE INLINE COPY THAT STOOD HERE IS DELETED —
  // survivor: calculateOverallProgress in this file (search its JSDoc), which was
  // declared and called by nothing while this line re-typed its body. The survivor
  // additionally honours a closed/funded deal, which this copy could not.
  const progressPercent = calculateOverallProgress(transaction, milestones)
  
  // ── THE READ RECEIPT NOBODY WAS WRITING ─────────────────────────────────
  //
  // `client_friendly_updates.read_at` was selected by this loader (the query
  // above names it) and READ BY NOBODY DOWNSTREAM, and — the census finding —
  // WRITTEN BY NOBODY ANYWHERE. Its three writers (this file at :1747 and
  // :2213, lib/kernel/transactions.ts:1623) all insert the update and none ever
  // marks it seen, so an agent had no way to tell an update the client had read
  // from one they had never opened.
  //
  // THIS is the moment it is seen: a CLIENT is loading their own transaction
  // dashboard and these updates are about to render. `contactId` present is what
  // makes the viewer a client — the staff preview path calls this loader without
  // one, and a staff preview must never mark a client's mail as read.
  //
  // The unread flag is computed BEFORE the stamp so the very load that marks
  // them read still shows them as new; after that they are not.
  const isClientView = Boolean(contactId)
  const updateWasUnread = new Set(
    clientFriendlyUpdates.filter((u: any) => u.read_at == null).map((u: any) => u.id as string),
  )
  if (isClientView && updateWasUnread.size > 0) {
    // The write itself rides the act-as seam in stampClientUpdateReceipts above
    // — this loader must keep the caller's RLS client so a read_only grant can
    // still SEE the tenant, and a writer in this file must NOT. A refusal is
    // logged and never allowed to cost the client their dashboard.
    const receipt = await stampClientUpdateReceipts(transactionId)
    if (receipt.refusal) {
      console.error("[client-dashboard] read receipts NOT stamped — updates will keep reading as unopened:", receipt.refusal)
    } else if (receipt.stamped === 0) {
      console.warn("[client-dashboard] read receipt matched 0 rows for transaction", transactionId, "— the client saw updates the agent will still see as unread")
    }
  }

  // Combine updates from multiple sources
  const combinedUpdates = [
    ...clientFriendlyUpdates.map((u: any) => ({
      id: u.id,
      text: u.update_text,
      type: u.update_type,
      timestamp: u.created_at,
      icon: getUpdateIcon(u.update_type),
      source: "friendly_update",
      /** Unread as of the moment this page was opened — see the read-receipt
       *  note above. Lets the portal badge genuinely-new updates. */
      is_new: updateWasUnread.has(u.id),
      // AI-authored, labeled — never ambiguous (same disclosure convention
      // as app/components/contact/UnifiedInboxTab.tsx's aiAuthored badge).
      ai_generated: u.ai_generated ?? false,
      sent_via: u.sent_via ?? null,
    })),
    ...transparencyUpdates.map((u: any) => ({
      id: u.id,
      text: u.plain_language_summary || u.title,
      type: "info",
      timestamp: u.created_at,
      icon: "info",
      source: "transparency",
      nextStep: u.next_step,
      nextStepDate: u.next_step_date,
    })),
  ].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()).slice(0, 15)
  
  // Format earnest money status (no sensitive financial data)
  const earnestMoneyStatus = titleEscrow ? {
    received: !!titleEscrow.earnest_money_received_date,
    heldBy: titleEscrow.earnest_money_held_by || "Escrow",
    receivedDate: titleEscrow.earnest_money_received_date,
  } : null
  
  // Closing checklist summary (required items only)
  const checklistSummary = {
    totalRequired: closingChecklist.length,
    completed: closingChecklist.filter((i: any) => i.completed).length,
    pendingItems: closingChecklist.filter((i: any) => !i.completed).map((i: any) => ({
      id: i.id,
      name: i.item_name,
      category: i.category,
    })),
  }
  
  // ── THE RELATIONSHIP CARD (wave 159, lane 159K3 — CM-17-01) ───────────────
  // What the client's relationship with the brokerage is, from the RECORDED agreement and the location brokerage it is tied
  // to (owner ruling), read by the one reader beside the representation gate (lib/kernel/compliance/active-representation.ts
  // readRepresentationStatus). Tenant = the brokerage of the transaction THIS session's RLS client just read, never a request.
  // Gate first, then the service client (CLAUDE.md §4): the portal contact's own session cannot read listing_agreements,
  // agents or locations under their RLS policies (live read 2026-12-07: tenant-only SELECT policies), so the service client is
  // used ONLY once the session is proven to BE that contact (contacts.user_id = auth.uid(), read on the caller's RLS client).
  // Any other viewer (staff preview) reads on its own RLS client, and there a "nothing found" cannot be told apart from
  // "hidden from you", so it is shown as "could not be read" — never as "not recorded" (fail closed, never a guess).
  const relationship = await (async () => {
    const { readRepresentationStatus, REPRESENTATION_LABELS } = await import("@/lib/kernel/compliance/active-representation")
    const viewerContactId = contactId ?? portalContactId
    const brokerageId = (transaction.brokerage_id as string | null) ?? null
    const listingId = (transaction.listing_id as string | null) ?? null
    const unavailable = { kind: "unavailable" as const, label: "Could not be read" as const, detail: REPRESENTATION_LABELS.unavailable }
    if (!viewerContactId || !brokerageId) return unavailable
    let provenContact = false
    if (contactId) {
      const { data: auth } = await supabase.auth.getUser()
      const uid = auth?.user?.id
      if (uid) {
        const { data: own, error: ownErr } = await supabase
          .from("contacts")
          .select("id")
          .eq("id", contactId)
          .eq("user_id", uid)
          .limit(1)
        provenContact = !ownErr && (own ?? []).length === 1
      }
    }
    if (provenContact) {
      const { createServiceClient } = await import("@/lib/supabase/service")
      return readRepresentationStatus(createServiceClient(), { brokerageId, contactId: viewerContactId, listingId })
    }
    const seen = await readRepresentationStatus(supabase, { brokerageId, contactId: viewerContactId, listingId })
    return seen.kind === "not_recorded" ? unavailable : seen
  })()

  // Format timeline delays for client
  const delayInfo = timelineTransparency.length > 0 ? {
    hasDelays: timelineTransparency.some((t: any) => t.delays?.length > 0),
    impactOnClosing: timelineTransparency[0]?.impact_on_closing || 0,
    reasons: timelineTransparency[0]?.reason_for_delays || [],
  } : null
  
  return {
    persona,
    personaConfig,
    hero: {
      // Honest address from the transaction's OWN fields — outside-listing deals
      // have no listings row, and legacy rows may lack property_address entirely.
      // Never render a blank hero: fall back to deal_name, then a neutral label.
      property_address: transaction.property_address || transaction.deal_name || "Your transaction",
      current_stage_display: friendlyStageName(transaction.stage || transaction.status, persona),
      status_message: await generateFriendlyStatusMessage(transaction, persona),
      progress_percent: progressPercent,
      health_indicator: health.overall_health >= 75 ? "on_track" : "needs_attention",
      days_until_closing: calculateDaysUntil(transaction.close_date),
      persona_theme: personaConfig.theme,
    },
    timeline: milestones.map((m: any) => ({
      id: m.id,
      name: m.milestone_name,
      date: m.target_date,
      status: m.status,
      icon: getMilestoneIcon(m.milestone_name),
      description: m.notes || getDefaultMilestoneDescription(m.milestone_name),
    })),
    next_actions: requestedDocuments.slice(0, 5).map((d: any) => ({
      id: d.id,
      task: `Submit: ${d.doc_label || d.doc_type}`,
      due_date: null,
      priority: "high",
      help_url: null,
    })),
    earnestMoney: earnestMoneyStatus,
    checklistSummary,
    delayInfo,
    // wave 159 (159K3): the relationship card — see the note above `relationship`.
    relationship,
    // buyer_costs / seller_costs jsonb, each provenance-marked ("contract" vs
    // "estimate" — see lib/transactions/offer-bridge.ts:507-509). {} when the
    // deal predates m-whatever added this table or offer acceptance hasn't
    // run yet — never thrown, matching every other optional panel here.
    costBreakdown,
    updates: combinedUpdates,
    // THE CLIENT'S VIEW OF THE ROSTER, REDACTED AT THE SAME BOUNDARY THE
    // TRANSACTION-CREATED NOTICE USES (lib/notifications/transaction-parties-packet.ts).
    // transaction_participants holds BOTH principals with their email + phone, and
    // this panel handed the whole table to whichever side opened the portal — the
    // buyer could read the seller's personal email and phone number, and vice versa.
    // One rule, one implementation: a principal sees the professionals plus their
    // OWN row; the counterparty principal is dropped whole. When the viewer's side
    // can't be resolved, BOTH principals are dropped rather than risk the leak.
    team: rosterForPrincipal(
      teamContacts.map((p: any) => ({
        role:    p.role ?? "party",
        name:    p.name ?? "",
        company: p.company ?? null,
        email:   p.email ?? null,
        phone:   p.phone ?? null,
      })),
      // The VIEWER's side — the caller-supplied contactId when the portal knows
      // who is looking, falling back to the deal's own resolved contact. An
      // unresolved side yields null, which drops BOTH principals.
      resolveViewerSide(contactId ?? portalContactId, transaction),
    ).map((p, i) => ({
      id: (teamContacts as any[]).find((t: any) => t.role === p.role && t.name === p.name)?.id ?? `party-${i}`,
      role: p.role,
      name: p.name,
      // NORMALISED to null, not left `undefined`. `PartyContact` declares these
      // optional, so they arrive as `string | null | undefined`; the portal reads
      // one shape for "absent" and an absent field must not depend on WHICH kind
      // of absent it is. Redacted and never-supplied both mean "nothing to show".
      company: p.company ?? null,
      email: p.email ?? null,
      phone: p.phone ?? null,
    })),
    // The ids the page's own controls need. All three are already on the row
    // above (the select is `*`), so this costs no extra query — their absence
    // from the returned shape is the only reason "Update Client", "Call Client"
    // and "Send Email" had nothing to call.
    //
    // Classes, verified against the live FKs:
    //   contact_id   → contacts(id)
    //   agent_id     → agents(id)     — an agents id, never a session users id
    //   brokerage_id → brokerages(id)
    contact_id: (transaction.contact_id as string | null) ?? null,
    agent_id: (transaction.agent_id as string | null) ?? null,
    brokerage_id: (transaction.brokerage_id as string | null) ?? null,
    // The page read this off data.team[0].transactions.health_score — a path
    // that does not exist on a participant row — so it always fell through to
    // the literal 75 and rendered it three times as though measured.
    health_score: (transaction.health_score as number | null) ?? health.overall_health,
    client: transaction.contacts
      ? {
          id: transaction.contacts.id as string,
          // contacts has no `name` column; compose it.
          name:
            [transaction.contacts.first_name, transaction.contacts.last_name]
              .filter(Boolean)
              .join(" ") || null,
          email: (transaction.contacts.email as string | null) ?? null,
          phone: (transaction.contacts.phone as string | null) ?? null,
        }
      : null,
    educationalContent: educationalMoments.length > 0
      ? (() => {
          // Supabase join returns module as an array; pick the first row.
          const first  = educationalMoments[0] as { module?: Array<{ title?: string; body?: string | null; channels?: string[] | null }> | { title?: string; body?: string | null; channels?: string[] | null } | null; viewed_at?: string | null }
          const mod    = Array.isArray(first.module) ? first.module[0] : first.module
          return {
            title:  mod?.title ?? "",
            content: mod?.body ?? "",
            type:   (mod?.channels ?? [])[0] ?? "article",
            isRead: !!first.viewed_at,
          }
        })()
      : getPersonaEducation(persona, transaction.stage || transaction.status),
    personaTools: getPersonaSpecificTools(persona),
    contactAgent: {
      message: "Have questions? Your agent is here to help.",
      action: "Contact Your Agent",
    },
  }
  }

function getDefaultMilestoneDescription(milestoneName: string): string {
  const descriptions: Record<string, string> = {
    "Offer Submitted": "Your offer has been submitted to the seller.",
    "Offer Accepted": "Congratulations! The seller has accepted your offer.",
    "Earnest Money Deposited": "Your earnest money deposit has been received.",
    "Home Inspection Scheduled": "The home inspection has been scheduled.",
    "Home Inspection Complete": "The inspection is complete and the report is ready.",
    "Repair Negotiations Complete": "Repair negotiations have been finalized.",
    "Appraisal Ordered": "The appraisal has been ordered by your lender.",
    "Appraisal Complete": "The appraisal has been completed.",
    "Loan Approved": "Your loan has been approved.",
    "Title Search Complete": "The title search has been completed.",
    "Final Walkthrough": "Time for your final walkthrough before closing.",
    "Closing Documents Signed": "All closing documents have been signed.",
    "Funds Transferred": "Funds have been transferred.",
    "Keys Received": "You've received the keys to your new home!",
    "Listing Agreement Signed": "The listing agreement has been signed.",
    "Property Listed": "Your property is now listed on the market.",
    "Offer Received": "You've received an offer on your property.",
    "Title Clear": "Title is clear and ready for closing.",
    "Closing Scheduled": "Your closing date has been scheduled.",
    "Funds Received": "Funds have been received from the sale.",
    "Keys Delivered": "Keys have been delivered to the new owner.",
  }
  return descriptions[milestoneName] || "This milestone is in progress."
}

// ============================================
// AGENT DASHBOARD
// ============================================

export async function loadAgentDashboard() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")

  // `profiles!inner(brokerage_id)` embedded a table that DOES NOT EXIST, and
  // `!inner` made PostgREST reject the entire query — so `agent` was always null
  // and the agent dashboard has always thrown "Agent brokerage not found". The
  // id-class comment below was correct and was never the reason this failed.
  // `agents` carries its own `brokerage_id`; there was never a join to make.
  const { data: agent, error: agentError } = await supabase
    .from("agents")
    .select("id, brokerage_id")
    .eq("user_id", user.id)
    .maybeSingle()

  if (agentError) throw new Error(`Could not resolve the agent's brokerage: ${agentError.message}`)

  // agent_id is agents.id, not users.id. For non-agent users there is no agent
  // row → return empty rather than filtering by a users.id (which never matches).
  const agentId = agent?.id ?? null
  const brokerageId = agent?.brokerage_id
  if (!brokerageId) throw new Error("Agent brokerage not found")

  const { data: transactions } = agentId
    ? await supabase
        .from("transactions")
        .select(`*, contacts!transactions_contact_id_fkey(*), listings(${LISTING_PUBLIC_COLUMNS})`)
        .eq("agent_id", agentId)
        .order("created_at", { ascending: false })
    : { data: [] as any[] }

  const pipeline = await calculatePipeline(transactions || [], brokerageId)
  const atRiskDeals = identifyAtRiskDeals(transactions || [])
  const upcomingMilestones = agentId ? await getUpcomingMilestones(agentId) : []

  return { agentId, pipeline, atRiskDeals, upcomingMilestones, transactions: transactions || [] }
}

export async function getAgentTransactionKanban() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")

  const { data: agent } = await supabase.from("agents").select("*").eq("user_id", user.id).maybeSingle()
  // agent_id is agents.id; non-agent users have no agent row → empty board.
  const agentId = agent?.id ?? null

  const { data: transactions } = agentId
    ? await supabase
        .from("transactions")
        .select(`*, contacts!transactions_contact_id_fkey(*), listings(${LISTING_PUBLIC_COLUMNS})`)
        .eq("agent_id", agentId)
        // Terminal deals are done — closed/funded/lost/archived, from the ONE vocabulary
        // (lib/transactions/transaction-status.ts:76). This was `.neq("status","closed")`,
        // which dragged funded/lost/archived deals onto the board to land in no column.
        .not("status", "in", `(${TRANSACTION_STATUSES_TERMINAL.join(",")})`)
        .order("created_at", { ascending: false })
    : { data: [] as any[] }

  // Columns come from PIPELINE_COLUMN_STATUSES — lib/transactions/transaction-status.ts:83.
  // These filters used to name `offer`/`negotiation`/`inspection`/`appraisal`/`financing`,
  // none of which transactions_status_check admits (they are lowercased `stage` values),
  // so every column but "Leads" was permanently empty.
  return {
    lead: { title: "Leads", deals: transactions?.filter((t) => inPipelineColumn(t.status, "lead") || !t.status) || [], color: "gray" },
    offer: { title: "Active Offers", deals: transactions?.filter((t) => inPipelineColumn(t.status, "offer")) || [], color: "blue" },
    contract: {
      title: "Under Contract",
      deals: transactions?.filter((t) => inPipelineColumn(t.status, "contract")) || [],
      color: "yellow",
    },
    closing: { title: "Closing Soon", deals: transactions?.filter((t) => inPipelineColumn(t.status, "closing")) || [], color: "green" },
  }
}

export async function updateTransactionStage(transactionId: string, targetStage: string, reason?: string) {
  // ACT-AS WRITE SEAM — resolves userId, brokerageId, userType via the canonical chain,
  // refuses a read_only impersonation grant, and narrows brokerageId to a real tenant.
  // (Was `requireWriteContext` from the retired lib/kernel/identity.ts; survivor is
  // lib/platform/acting-context.ts:143. Its `if (!ctx)` could never be true — the old
  // function either threw or returned an object — so the only thing standing between a
  // read_only grant and this stage advance was the try/catch. Now the gate says so.)
  const { resolveWriteContextForTenant } = await import("@/lib/platform/acting-context")
  try {
    const ctx = await resolveWriteContextForTenant()
    if (!ctx.ok) return { success: false, error: ctx.error }

    const { TransactionOrchestrator } = await import("@/lib/transactions/transaction-orchestrator")
    const orchestrator = new TransactionOrchestrator({
      transactionId,
      brokerageId: ctx.brokerageId,
      userId: ctx.userId,
      userRole: ctx.userType, // userType is already canonical — never use .role
    })

    const result = await orchestrator.advanceToStage(targetStage as any, reason)
    if (result.success) revalidatePath("/transactions")
    return result
  } catch (err) {
    return { success: false, error: "Not authenticated" }
  }
}

export async function getClientTasks(transactionId: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from("tasks")
    .select("*")
    .eq("transaction_id", transactionId)
    .order("due_date", { ascending: true })
  return data || []
}

export async function autoProgressMilestone(transactionId: string, completedMilestone: string) {
  const gate = await actingWriteContext()
  if (!gate.ok) return { success: false, error: gate.error }
  const supabase = gate.db
  // transactions → contacts carries THREE FKs (transactions_contact_id_fkey,
  // transactions_buyer_contact_id_fkey, transactions_seller_contact_id_fkey), so the
  // bare `contacts(*)` was ambiguous: PostgREST refused the WHOLE request (PGRST201)
  // and supabase-js resolved it, so `transaction` was null and this function returned
  // {success:false} every time — no milestone was ever auto-progressed, no educational
  // content ever delivered. Named contact_id: the client on this deal, which is the
  // party whose persona drives the next-stage content (same hint the rest of this file
  // already uses at lines ~1990/2337/2361). Embed names the column read (#214).
  const { data: transaction, error: transactionError } = await supabase
    .from("transactions")
    .select("*, contacts!transactions_contact_id_fkey(id, contact_persona)")
    .eq("id", transactionId)
    .single()

  // Check the error — an unchecked read reports a refusal as an absence.
  if (transactionError) {
    console.error("Error loading transaction for milestone auto-progress:", transactionError)
    return { success: false }
  }
  if (!transaction) return { success: false }

  // contacts.persona is a phantom; contact_persona is the real column.
  const persona = transaction.contacts?.contact_persona || "buyer"

  const { error: milestoneDoneErr } = await supabase
    .from("transaction_milestones")
    .update({ status: "completed", completed_at: new Date().toISOString() })
    .eq("transaction_id", transactionId)
    .eq("milestone_name", completedMilestone)
  if (milestoneDoneErr) console.error(`[transactions] milestone completion refused: ${milestoneDoneErr.message}`)

  await celebrateMilestone(transactionId, completedMilestone.toLowerCase().replace(/ /g, "_"))

  const nextStage = getNextStage(completedMilestone, persona)
  if (nextStage) await deliverEducationalContent(transactionId, nextStage)

  return { success: true, nextStage }
}

// ============================================
// PRIVATE HELPERS
// ============================================

// TOMBSTONE (§1, wave 56 dead-code sweep): `getClientTimeline` stood here,
// never called — loadClientDashboard's own Promise.all (~line 2632) already
// queries transaction_milestones directly with a leaner client-safe column
// list (id, milestone_name, target_date, status, completed_at, notes vs this
// function's bare `select("*")`), same order-by. That inline query is the
// survivor.

async function getCostBreakdown(transactionId: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from("transaction_cost_breakdown")
    .select("*")
    .eq("transaction_id", transactionId)
    .maybeSingle()
  return data || {}
}

// TOMBSTONE (§1, wave 56 dead-code sweep): `getRecentUpdates` stood here,
// never called — loadClientDashboard's own Promise.all (~line 2639) already
// queries client_friendly_updates directly (id, update_text, update_type,
// tone, created_at, read_at, limit 15 vs this function's bare `select("*")`
// limit 10) and feeds it into `combinedUpdates`. That inline query is the
// survivor.

async function getTransactionHealth(transactionId: string) {
  const supabase = await createClient()
  const { data: transaction } = await supabase
    .from("transactions")
    .select("health_score")
    .eq("id", transactionId)
    .single()
  return { overall_health: transaction?.health_score || 75 }
}

// TOMBSTONE (§1, wave 56 dead-code sweep): `getTeamContacts` stood here,
// never called — loadClientDashboard's own Promise.all (~line 2691) already
// queries transaction_participants directly with a lean, client-safe column
// list (id, role, name, company, email, phone, no `agents(*)` embed — the
// redaction the header at ~line 2833 requires happens on THAT shape) and
// feeds it through rosterForPrincipal. That inline query is the survivor.

async function calculatePipeline(transactions: any[], brokerageId: string) {
  // Same PIPELINE_COLUMN_STATUSES the kanban uses — lib/transactions/transaction-status.ts:83.
  // Was filtering on `prospecting`/`offer`/`negotiation`/`inspection`/`appraisal`/`financing`,
  // six literals transactions_status_check does not admit, so four of the five buckets were
  // permanently empty and conversionRate counted only `closed` (never `funded`).
  const stages = {
    prospecting: transactions.filter((t) => inPipelineColumn(t.status, "lead")),
    active_offer: transactions.filter((t) => inPipelineColumn(t.status, "offer")),
    under_contract: transactions.filter((t) => inPipelineColumn(t.status, "contract")),
    closing_soon: transactions.filter((t) => inPipelineColumn(t.status, "closing")),
    closed: transactions.filter((t) => inPipelineColumn(t.status, "closed")),
  }

  const totalValue = transactions.reduce((sum, t) => sum + (t.purchase_price || 0), 0)
  const commissionStructure = await getDefaultCommissionStructure(brokerageId)
  const estimatedCommission = totalValue * commissionStructure.agentBuyerSideRate

  return {
    stages,
    totalDeals: transactions.length,
    totalValue,
    estimatedCommission,
    conversionRate: stages.closed.length / Math.max(transactions.length, 1),
  }
}

function identifyAtRiskDeals(transactions: any[]) {
  const today = new Date()
  return transactions
    .filter((t) => {
      if (t.status === "closed") return false
      const closingDate = t.close_date ? new Date(t.close_date) : null
      const daysTilClosing = closingDate
        ? Math.ceil((closingDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
        : 999
      const hasExpiredContingency = t.inspection_contingency_date && new Date(t.inspection_contingency_date) < today
      const closingSoon = daysTilClosing < 7 && daysTilClosing > 0
      const lowHealthScore = (t.health_score || 100) < 60
      return hasExpiredContingency || closingSoon || lowHealthScore
    })
    .map((t) => ({ ...t, riskFactors: getRiskFactors(t), priority: calculateRiskPriority(t) }))
    .sort((a, b) => b.priority - a.priority)
}

function getRiskFactors(transaction: any): string[] {
  const factors: string[] = []
  const today = new Date()
  if (transaction.inspection_contingency_date && new Date(transaction.inspection_contingency_date) < today)
    factors.push("Inspection contingency expired")
  if (transaction.financing_contingency_date && new Date(transaction.financing_contingency_date) < today)
    factors.push("Financing contingency expired")
  if (transaction.close_date) {
    const daysTilClosing = Math.ceil(
      (new Date(transaction.close_date).getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
    )
    if (daysTilClosing < 7 && daysTilClosing > 0) factors.push(`Closing in ${daysTilClosing} days`)
  }
  if ((transaction.health_score || 100) < 60) factors.push("Low health score")
  return factors
}

function calculateRiskPriority(transaction: any): number {
  let priority = 0
  if ((transaction.health_score || 100) < 40) priority += 50
  else if ((transaction.health_score || 100) < 60) priority += 30
  if (transaction.close_date) {
    const daysTilClosing = Math.ceil(
      (new Date(transaction.close_date).getTime() - Date.now()) / (1000 * 60 * 60 * 24),
    )
    if (daysTilClosing < 3) priority += 40
    else if (daysTilClosing < 7) priority += 20
  }
  const purchasePrice = transaction.purchase_price || 0
  if (purchasePrice > 1000000) priority += 20
  else if (purchasePrice > 500000) priority += 10
  return priority
}

async function getUpcomingMilestones(agentId: string) {
  const supabase = await createClient()
  
  // Get milestones first
  const { data: milestones } = await supabase
    .from("transaction_milestones")
    .select("id, transaction_id, status, target_date")
    .eq("status", "pending")
    .gte("target_date", new Date().toISOString())
    .order("target_date", { ascending: true })
    .limit(10)

  if (!milestones || milestones.length === 0) return []

  // Get transactions for these milestones
  const transactionIds = milestones.map(m => m.transaction_id).filter(Boolean)
  const { data: transactions } = await supabase
    .from("transactions")
    .select("id, agent_id, property_address, contact_id")
    .in("id", transactionIds)
    .eq("agent_id", agentId)

  if (!transactions || transactions.length === 0) return []

  // Get contacts
  const contactIds = transactions.map(t => t.contact_id).filter(Boolean)
  let contactMap = new Map()
  if (contactIds.length > 0) {
    const { data: contacts } = await supabase
      .from("contacts")
      .select("id, first_name, last_name")
      .in("id", contactIds)
    contactMap = new Map(contacts?.map(c => [c.id, { name: `${c.first_name} ${c.last_name}` }]) || [])
  }

  const transactionMap = new Map(transactions.map(t => [t.id, t]))

  // Merge data
  return milestones
    .filter(m => transactionMap.has(m.transaction_id))
    .map(m => {
      const transaction = transactionMap.get(m.transaction_id)!
      return {
        ...m,
        transactions: {
          agent_id: transaction.agent_id,
          property_address: transaction.property_address,
          contacts: contactMap.get(transaction.contact_id) || { name: "Unknown" }
        }
      }
    })
}

function getNextStage(currentMilestone: string, persona: string): string | null {
  const buyerFlow = ["offer", "inspection", "appraisal", "financing", "clear_to_close", "closed"]
  const sellerFlow = ["listing", "offer", "negotiation", "inspection", "appraisal", "clear_to_close", "closed"]
  const flow = persona.includes("seller") ? sellerFlow : buyerFlow
  const currentIndex = flow.findIndex((stage) => currentMilestone.toLowerCase().includes(stage))
  return currentIndex >= 0 && currentIndex < flow.length - 1 ? flow[currentIndex + 1] : null
}

function getPersonaConfig(persona: string, transactionType: string) {
  const configs: Record<string, any> = {
    first_time_buyer: { theme: "buyer", primaryColor: "blue", title: "Your Home Buying Journey", icon: "home", welcomeMessage: "We're here to guide you through every step of buying your first home!" },
    luxury_buyer: { theme: "luxury", primaryColor: "purple", title: "Luxury Property Acquisition", icon: "crown", welcomeMessage: "White-glove service for your premium property purchase." },
    motivated_seller: { theme: "seller", primaryColor: "green", title: "Fast-Track Home Sale", icon: "trending-up", welcomeMessage: "Let's get your home sold quickly and for top dollar." },
    investor: { theme: "investor", primaryColor: "amber", title: "Investment Property Acquisition", icon: "bar-chart", welcomeMessage: "Data-driven insights for your investment portfolio." },
    relocating: { theme: "relocation", primaryColor: "teal", title: "Relocation Concierge", icon: "map", welcomeMessage: "Making your move to a new city seamless." },
  }
  return (
    configs[persona] ||
    (transactionType === "sale"
      ? { theme: "seller", primaryColor: "green", title: "Your Home Selling Journey", icon: "home", welcomeMessage: "Let's sell your home for the best price." }
      : { theme: "buyer", primaryColor: "blue", title: "Your Home Buying Journey", icon: "home", welcomeMessage: "Welcome to your home buying journey!" })
  )
}

function getPersonaSpecificTools(persona: string) {
  const tools: Record<string, any[]> = {
    first_time_buyer: [
      { name: "Affordability Calculator", url: "/tools/affordability", icon: "calculator" },
      { name: "Mortgage Comparison", url: "/tools/mortgage", icon: "percent" },
      { name: "Neighborhood Guide", url: "/tools/neighborhoods", icon: "map" },
      { name: "First-Time Buyer Guide", url: "/resources/first-time", icon: "book" },
    ],
    motivated_seller: [
      { name: "Home Value Estimator", url: "/home-value", icon: "dollar-sign" },
      { name: "Seller Net Calculator", url: "/tools/seller-net", icon: "calculator" },
      { name: "Staging Checklist", url: "/resources/staging", icon: "check-square" },
      { name: "Market Timeline", url: "/tools/market-timeline", icon: "clock" },
    ],
    investor: [
      { name: "ROI Calculator", url: "/tools/roi", icon: "trending-up" },
      { name: "Cash Flow Analyzer", url: "/tools/cash-flow", icon: "dollar-sign" },
      { name: "Market Analysis", url: "/tools/market-analysis", icon: "bar-chart" },
      { name: "Rental Comps", url: "/tools/rental-comps", icon: "home" },
    ],
    relocating: [
      { name: "City Comparison", url: "/tools/city-compare", icon: "map" },
      { name: "School District Finder", url: "/tools/schools", icon: "graduation-cap" },
      { name: "Commute Calculator", url: "/tools/commute", icon: "navigation" },
      { name: "Moving Checklist", url: "/resources/moving", icon: "truck" },
    ],
  }
  return tools[persona] || [
    { name: "Market Data", url: "/tools/market", icon: "bar-chart" },
    { name: "Mortgage Calculator", url: "/tools/mortgage", icon: "calculator" },
  ]
}

function getPersonaEducation(persona: string, stage: string) {
  const education: Record<string, Record<string, any>> = {
    first_time_buyer: {
      offer: { title: "Understanding Your Offer", content: "Learn what happens after your offer is submitted.", videoUrl: "/education/first-time-buyer-offer.mp4", checklist: ["Review offer terms with your agent", "Prepare earnest money deposit", "Stay available for calls", "Avoid major purchases or new credit"] },
      inspection: { title: "Home Inspection 101", content: "What to expect during your home inspection.", videoUrl: "/education/inspection-guide.mp4", checklist: ["Attend the inspection if possible", "Ask inspector questions", "Review the full report carefully", "Discuss repair requests with your agent"] },
      appraisal: { title: "Understanding Appraisals", content: "How appraisals work and what happens if the value comes in low.", videoUrl: "/education/appraisal-explained.mp4", checklist: ["Appraiser will visit the home", "Keep property accessible", "Wait 1-2 weeks for report", "Review results with your agent"] },
      financing: { title: "Final Loan Steps", content: "What your lender needs and how to stay on track.", videoUrl: "/education/loan-processing.mp4", checklist: ["Provide all requested documents promptly", "Don't change jobs or income", "Avoid opening new credit accounts", "Stay in close contact with your lender"] },
    },
    motivated_seller: {
      listing: { title: "Maximizing Your Sale", content: "Quick wins to prepare your home for a fast, profitable sale.", videoUrl: "/education/fast-sale-tips.mp4", checklist: ["Declutter and depersonalize all rooms", "Deep clean entire home", "Make minor repairs and touch-ups", "Professional photos scheduled"] },
      negotiation: { title: "Negotiation Strategies", content: "How to evaluate offers and negotiate the best deal.", videoUrl: "/education/seller-negotiation.mp4", checklist: ["Review all offers thoroughly", "Check buyer pre-approval letters", "Consider terms beyond just price", "Respond to offers promptly"] },
      inspection: { title: "Buyer Inspection Period", content: "What buyers look for and how to handle repair requests.", videoUrl: "/education/seller-inspection.mp4", checklist: ["Keep home clean and accessible", "Make property available for inspection", "Review buyer's inspection report", "Negotiate repairs fairly"] },
    },
    investor: {
      due_diligence: { title: "Investment Property Analysis", content: "Key metrics to validate your investment thesis.", videoUrl: "/education/investor-due-diligence.mp4", checklist: ["Review comparable rental rates", "Analyze cash-on-cash return", "Inspect property thoroughly", "Verify seller's income/expense statements"] },
      closing: { title: "Investor Closing Checklist", content: "Tax considerations and entity setup.", videoUrl: "/education/investor-closing.mp4", checklist: ["Confirm LLC or entity setup complete", "Review 1031 exchange requirements", "Coordinate with CPA on tax strategy", "Have property management company lined up"] },
    },
    luxury_buyer: {
      offer: { title: "Luxury Property Negotiations", content: "Strategic considerations for high-value property purchases.", videoUrl: "/education/luxury-offer-strategy.mp4", checklist: ["Review property disclosure carefully", "Consider additional inspections", "Verify HOA rules and fees", "Evaluate resale potential"] },
    },
    military_buyer: {
      offer: { title: "VA Loan Offer Process", content: "Using your VA benefits effectively in the offer process.", videoUrl: "/education/va-loan-offers.mp4", checklist: ["Ensure VA funding fee is addressed", "Confirm seller accepts VA financing", "Have COE ready for lender", "Discuss PCS timeline with agent"] },
    },
  }
  return education[persona]?.[stage] || null
}

function friendlyStageName(status: string, persona: string): string {
  const buyerStages: Record<string, string> = { offer: "Offer Submitted", inspection: "Home Inspection", appraisal: "Appraisal", financing: "Loan Processing", clear_to_close: "Clear to Close", closed: "Welcome Home!" }
  const sellerStages: Record<string, string> = { listing: "Active Listing", offer: "Offer Received", negotiation: "Negotiating Terms", inspection: "Buyer Inspection", appraisal: "Appraisal", clear_to_close: "Clear to Close", closed: "Sold!" }
  const isSeller = persona.includes("seller") || status === "listing"
  return isSeller ? sellerStages[status] || status : buyerStages[status] || status
}

async function generateFriendlyStatusMessage(transaction: any, persona: string): Promise<string> {
  const isSeller = persona.includes("seller") || transaction.transaction_type === "sale"
  const buyerMessages: Record<string, string> = { offer: "Your offer has been submitted! We're waiting to hear back from the seller.", inspection: "Time for the home inspection. We'll make sure everything looks good.", appraisal: "The appraiser is evaluating the home's value for your lender.", financing: "Your loan is being processed. Almost there!", clear_to_close: "You're cleared to close! Final walkthrough coming up.", closed: "Congratulations! The house is officially yours!" }
  const sellerMessages: Record<string, string> = { listing: "Your home is live! We're marketing it to qualified buyers.", offer: "Great news! You've received an offer. Let's review it together.", negotiation: "We're negotiating the best terms for you.", inspection: "The buyer is inspecting the property. This is normal.", appraisal: "The appraisal is in progress. Fingers crossed!", clear_to_close: "You're cleared to close! Almost time to celebrate.", closed: "Congratulations! Your home is sold!" }
  return isSeller
    ? sellerMessages[transaction.status] || "Your listing is progressing smoothly."
    : buyerMessages[transaction.status] || "Your transaction is progressing smoothly."
}

/**
 * ONE PROGRESS NUMBER FOR THE CLIENT PORTAL.
 *
 * This function was declared here and CALLED BY NOTHING, while the very expression
 * it wraps was re-typed inline at line 2147 and fed straight into
 * `hero.progress_percent`. Two copies of one rule, one of them unreachable — the
 * shape §1 exists to collapse. It is now the survivor and the inline copy CALLS it.
 *
 * `transaction` was the parameter that made it a survivor worth keeping, and it was
 * read by NOTHING: milestone rows are seeded and completed by different code paths
 * from the one that closes a deal, so a FUNDED transaction whose last milestone was
 * never ticked showed the client "83% complete" on a house they already own. A deal
 * the deal-vocabulary partition calls finished-and-won is 100% by definition.
 *
 * A LOST or ARCHIVED deal is deliberately NOT forced to 100%: it is past, not
 * complete, and claiming completion for a deal that fell apart is the same class of
 * lie in the other direction. The finished-and-won subset is named explicitly against
 * lib/enrichment/deal-vocabulary.ts (TXN_STATUSES_AFTER / TXN_STAGES_AFTER) so a
 * value added to that partition cannot silently gain or lose this behaviour.
 */
const TXN_WON_STATUSES = new Set<string>(
  TXN_STATUSES_AFTER.filter((v) => v === "closed" || v === "funded"),
)
const TXN_WON_STAGES = new Set<string>(TXN_STAGES_AFTER.filter((v) => v === "CLOSED"))

function calculateOverallProgress(transaction: any, timeline: any[]): number {
  const status = String(transaction?.status ?? "").trim()
  const stage = String(transaction?.stage ?? "").trim()
  if (TXN_WON_STATUSES.has(status) || TXN_WON_STAGES.has(stage)) return 100

  const completed = timeline.filter((m) => m.status === "completed").length
  return Math.round((completed / Math.max(timeline.length, 1)) * 100)
}

function calculateDaysUntil(closingDate: string): number {
  if (!closingDate) return 0
  return Math.ceil((new Date(closingDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
}

function getMilestoneIcon(milestoneName: string): string {
  const icons: Record<string, string> = { "Offer Accepted": "check-circle", "Home Inspection": "search", Appraisal: "dollar-sign", "Loan Processing": "file-text", "Clear to Close": "check-square", Closing: "home" }
  return icons[milestoneName] || "circle"
}

function getUpdateIcon(updateType: string): string {
  const icons: Record<string, string> = { celebration: "party-popper", urgent: "alert-triangle", info: "info", milestone: "flag" }
  return icons[updateType] || "bell"
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE DEAL-DETAIL WRITE CONTEXT (wave 155 follow-on, 2026-11-20) — the deal desk FIRST, then the service client.
//
// WHAT WAS WRONG (measured on the live database, pg_policies, 2026-11-20). The nine deal-detail writers above (participants,
// title / escrow, deadlines, the repair response) wrote through the caller's row-security client. Each of those four tables —
// and transaction_timeline — carries exactly two policies: the agents on the deal, and the seats `broker`, `admin`,
// `super_admin`, `tc` of the row's tenant; and BOTH policies' WITH CHECK require the NEW row's brokerage_id to be the
// caller's tenant.
//   · A broker owner, a broker admin, a compliance officer and a team lead working a team member's deal pass the deal desk
//     (lib/transactions/role-guard.ts decideDealDesk) and were then refused by the database: the edit came back "not saved".
//   · addParticipant, addDeadline and addTimelineEntry inserted with NO brokerage_id, so that WITH CHECK refused them for
//     EVERY seat, the agent on the deal included: nobody could add a participant or a deadline from the deal page, and no
//     timeline line written by this file landed.
//
// WHAT THIS IS. CLAUDE.md §4 — gate first, then use the service client. It stands ON the one write seam (actingWriteContext:
// the session, the grant mode — a read_only grant still refuses — and the EFFECTIVE seat and tenant), asks the ONE deal desk
// about THIS deal with that seat and tenant, and only then hands back the service client. The roster is the desk's: this file
// carries none, and no longer inherits the policies'. Every writer then pins its row to the deal the desk just read IN the
// session's tenant (`transaction_id`), stamps the session tenant on what it inserts, and never lets a patch move a row to
// another deal or tenant (withoutRowIdentity). A child row's own brokerage_id is not the pin — older writers never stamped
// it; the deal's tenant is the truth (the same rule as app/actions/transactions.ts requireDealRowActor).
// A grant walks the account and never exceeds it (§5): under a full grant the desk is asked with the impersonated seat.
// Fail closed: an unreadable row, an unreadable deal, or a gate that cannot run refuses. Not exported.
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Wave 159 lane A2: the milestone, closing-checklist and commission-line writers stand on this context too (CLAUDE.md §1 law 2,
// one canonical path). Before, they wrote by bare row id through actingWriteContext's client, which under a FULL impersonation
// grant is the service client: no tenant predicate and no deal desk, so a grant could reach another tenant's row.
type DealChildTable =
  | "transaction_participants" | "transaction_deadlines" | "transaction_title_escrow" | "transaction_repair_negotiations"
  | "transaction_milestones" | "closing_checklist_items" | "transaction_commissions"
type DealDeskWriteGate =
  | { ok: true; db: any; transactionId: string; brokerageId: string; userId: string; actorUserId: string; userType: string }
  | { ok: false; error: string }

async function dealDeskWriteContext(target: { transactionId: string } | { table: DealChildTable; rowId: string }): Promise<DealDeskWriteGate> {
  const seam = await actingWriteContext()
  if (!seam.ok) return { ok: false, error: seam.error }
  if (!seam.brokerageId) return { ok: false, error: "Your account is not linked to a brokerage yet." }
  try {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const db: any = createServiceClient()
    let transactionId = "transactionId" in target ? String(target.transactionId ?? "") : ""
    if ("rowId" in target) {
      // The row's deal, read after the session is known. A refused read refuses (CLAUDE.md §3: the error is read).
      const { data: row, error } = await db.from(target.table).select("transaction_id").eq("id", target.rowId).maybeSingle()
      if (error) return { ok: false, error: `Could not verify the record: ${error.message}` }
      transactionId = String((row as { transaction_id?: string | null } | null)?.transaction_id ?? "")
      if (!transactionId) return { ok: false, error: "Record not found" }
    }
    if (!transactionId) return { ok: false, error: "Transaction not found" }
    const { decideDealDesk } = await import("@/lib/transactions/role-guard")
    const desk = await decideDealDesk({ userId: seam.userId, role: seam.userType ?? "", brokerageId: seam.brokerageId, transactionId })
    if (!desk.allowed) return { ok: false, error: desk.reason }
    // OC-5 (owner, wave 159 resume): a coordinator writes only on the deals explicitly ASSIGNED to them — the ONE assignment
    // resolver (lib/auth/agent-work-oversight.ts assertAssignedWork) decides, never "any deal of the tenant". Fail closed.
    const { toCanonicalRole } = await import("@/lib/security/types")
    if (toCanonicalRole(String(seam.userType ?? "")) === "tc") {
      const { assertAssignedWork } = await import("@/lib/auth/agent-work-oversight")
      const assigned = await assertAssignedWork(db, { userId: seam.userId, brokerageId: seam.brokerageId, userType: seam.userType }, { kind: "deal", id: transactionId })
      if (!assigned.ok) return { ok: false, error: assigned.error }
    }
    return { ok: true, db, transactionId, brokerageId: seam.brokerageId, userId: seam.userId, actorUserId: seam.actorUserId ?? seam.userId, userType: seam.userType ?? "" }
  } catch {
    return { ok: false, error: "Unauthorized" }
  }
}

/** A child row's identity is never patched: its id, its deal and its tenant are dropped from any update, so a row cannot be moved. */
function withoutRowIdentity(patch: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...(patch ?? {}) }
  delete rest.id
  delete rest.transaction_id
  delete rest.brokerage_id
  return rest
}

/**
 * THE ONE insert of a deal's timeline line (transaction_timeline). The tenant is stamped HERE, after the row, from the desk
 * context that holds the client: addTimelineEntry resolves it for the deal it is handed (every other caller's door), the
 * deal-detail writers hand over the one they already hold. Best-effort by contract — the act is the record — so a refusal is
 * read, logged and RETURNED (CLAUDE.md §3), never thrown: a caller that wants to say "the line did not land" can.
 */
async function writeTimelineLine(
  db: any,
  brokerageId: string | null,
  row: { transaction_id: string; activity_type: string; description: string; performed_by?: string; metadata?: Record<string, unknown> },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await db.from("transaction_timeline").insert({ ...row, brokerage_id: brokerageId ?? undefined })
  if (error) { console.error("Error adding timeline entry:", error); return { ok: false, error: String(error.message ?? error) } } return { ok: true }
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE DEAL'S CLOSING TEAM (wave 156, lane 156D) — who conducts the closing, whom each lawyer represents, and which actual party
// owns each closing document and task. Owner (2026-11-25): "in many states, it is a closing attorney not title."
//
// These ride the SAME deal-desk gate as every deal-detail writer above (dealDeskWriteContext: the desk first, then the service
// client) — no second gate. The rules are PURE in lib/transactions/closing-parties.ts (read lazily); the state's legal rule is the
// sourced table lib/state-forms/closing-participants.ts. A lender / title company / attorney is a VENDOR CATEGORY (CLAUDE.md §4):
// an on-platform party names its vendors row, which must already be ASSIGNED to this deal on the vendor rail (vendor_assignments)
// in the session's tenant; an off-platform party is a roster row with no vendor and opens a task for the deal's agent to confirm
// its facts with the party directly. NOTHING here creates a vendor, a user, a seat or a portal account, and nothing infers whom an
// attorney represents. The m1010 columns may not be applied yet: a read falls back and SAYS so; a write refuses and says so.
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const CLOSING_SCHEMA_PENDING = "The closing-party fields are not on this database yet (migration m1010 has not been applied), so nothing was saved."
const isMissingColumn = (e: { code?: string | null; message?: string | null } | null | undefined): boolean =>
  !!e && (e.code === "42703" || e.code === "PGRST204" || /column .* does not exist|Could not find the '.*' column/i.test(String(e.message ?? "")))

const PARTY_BASE_COLS = "id, name, company, email, phone, role, license_number, notes"
const PARTY_M1010_COLS = "party_role, represents, vendor_id, fact_source, fact_confirmed_at, fact_confirmed_by, fact_evidence"
const SETTLEMENT_BASE_COLS = "id, title_company_name, escrow_company_name, escrow_number, closing_scheduled_date, closing_location"
const SETTLEMENT_M1010_COLS = "settlement_agent_kind, settlement_agent_participant_id, settlement_agent_basis, title_file_number, payoff_status, hoa_estoppel_status, recording_status"

/** The deal's agent's users.id — who a confirmation task is for (agents.id and users.id are DISJOINT, CLAUDE.md §3). */
async function dealAgentUserId(db: any, brokerageId: string, transactionId: string): Promise<string | null> {
  const { data: tx, error } = await db.from("transactions").select("agent_id").eq("id", transactionId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error || !(tx as { agent_id?: string | null } | null)?.agent_id) return null
  const { data: ag, error: agErr } = await db.from("agents").select("user_id").eq("id", (tx as { agent_id: string }).agent_id).eq("brokerage_id", brokerageId).maybeSingle()
  if (agErr) return null
  return ((ag as { user_id?: string | null } | null)?.user_id) ?? null
}

/** Open ONE pending task on the deal (deduped on category + party) — the next action a person owes. Returns its id, or null. */
async function openClosingPartyTask(db: any, g: { brokerageId: string; transactionId: string; fallbackUserId: string }, t: { category: string; title: string; description: string; participantId: string | null; priority: "high" | "medium" }): Promise<string | null> {
  let q = db.from("transaction_tasks").select("id").eq("transaction_id", g.transactionId).eq("brokerage_id", g.brokerageId).eq("category", t.category).eq("status", "pending")
  q = t.participantId ? q.eq("responsible_participant_id", t.participantId) : q
  const { data: open, error: openErr } = await q.limit(1)
  if (!openErr && (open ?? []).length > 0) return (open as Array<{ id: string }>)[0].id
  const assignee = (await dealAgentUserId(db, g.brokerageId, g.transactionId)) ?? g.fallbackUserId
  const row: Record<string, unknown> = { transaction_id: g.transactionId, brokerage_id: g.brokerageId, title: t.title.slice(0, 180), description: t.description.slice(0, 2000), category: t.category, priority: t.priority, status: "pending", ai_generated: false, automatable: false, assigned_user_id: assignee }
  if (t.participantId) row.responsible_participant_id = t.participantId
  const { data, error } = await db.from("transaction_tasks").insert(row).select("id")
  if (error || !data || data.length !== 1) { console.error(`[closing-team] the ${t.category} task was not opened: ${error?.message ?? "no row"}`); return null }
  return (data[0] as { id: string }).id
}

/** Read the deal's closing facts (tenant-pinned, on the desk's client). `schemaPending` = the m1010 columns are not there yet. */
async function readClosingFacts(db: any, brokerageId: string, transactionId: string) {
  const { data: tx, error: txErr } = await db.from("transactions").select("id, property_state, financing_type, deal_type, status, stage").eq("id", transactionId).eq("brokerage_id", brokerageId).maybeSingle()
  if (txErr) return { ok: false as const, error: `Could not read the deal: ${txErr.message}` }
  if (!tx) return { ok: false as const, error: "Transaction not found" }
  let schemaPending = false
  let parts = await db.from("transaction_participants").select(`${PARTY_BASE_COLS}, ${PARTY_M1010_COLS}`).eq("transaction_id", transactionId)
  if (parts.error && isMissingColumn(parts.error)) { schemaPending = true; parts = await db.from("transaction_participants").select(PARTY_BASE_COLS).eq("transaction_id", transactionId) }
  if (parts.error) return { ok: false as const, error: `Could not read the deal's parties: ${parts.error.message}` }
  let te = await db.from("transaction_title_escrow").select(`${SETTLEMENT_BASE_COLS}, ${SETTLEMENT_M1010_COLS}`).eq("transaction_id", transactionId).limit(1)
  if (te.error && isMissingColumn(te.error)) { schemaPending = true; te = await db.from("transaction_title_escrow").select(SETTLEMENT_BASE_COLS).eq("transaction_id", transactionId).limit(1) }
  if (te.error) return { ok: false as const, error: `Could not read the deal's settlement record: ${te.error.message}` }
  let docs = await db.from("transaction_documents").select("id, doc_type, doc_label, status, responsible_participant_id").eq("transaction_id", transactionId)
  if (docs.error && isMissingColumn(docs.error)) { schemaPending = true; docs = await db.from("transaction_documents").select("id, doc_type, doc_label, status").eq("transaction_id", transactionId) }
  if (docs.error) return { ok: false as const, error: `Could not read the deal's documents: ${docs.error.message}` }
  return { ok: true as const, tx: tx as Record<string, string | null>, participants: (parts.data ?? []) as Array<Record<string, any>>, settlement: (((te.data ?? []) as Array<Record<string, any>>)[0]) ?? null, documents: (docs.data ?? []) as Array<Record<string, any>>, schemaPending }
}

/** The closing facts in the pure module's shape (one mapping, read by the card and by setSettlementAgent's re-assessment). */
function closingTeamInput(facts: Extract<Awaited<ReturnType<typeof readClosingFacts>>, { ok: true }>) {
  const s = facts.settlement
  return {
    stateCode: facts.tx.property_state ?? null, financingType: facts.tx.financing_type ?? null, dealType: facts.tx.deal_type ?? null,
    participants: facts.participants.map((p) => ({ id: p.id as string, name: (p.name ?? null) as string | null, company: p.company ?? null, email: p.email ?? null, phone: p.phone ?? null, role: p.role ?? null, party_role: p.party_role ?? null, represents: p.represents ?? null, vendor_id: p.vendor_id ?? null, fact_source: p.fact_source ?? null, fact_confirmed_at: p.fact_confirmed_at ?? null, fact_confirmed_by: (p.fact_confirmed_by ?? null) as string | null, fact_evidence: (p.fact_evidence ?? null) as string | null })),
    settlement: s ? { kind: s.settlement_agent_kind ?? null, participantId: s.settlement_agent_participant_id ?? null, basis: s.settlement_agent_basis ?? null, titleFileNumber: s.title_file_number ?? null, escrowNumber: s.escrow_number ?? null, closingLocation: s.closing_location ?? null, closingDate: s.closing_scheduled_date ?? null, payoffStatus: s.payoff_status ?? null, hoaEstoppelStatus: s.hoa_estoppel_status ?? null, recordingStatus: s.recording_status ?? null, titleCompanyName: s.title_company_name ?? null } : null,
  }
}

/** The deal page's Closing Team card: the state's sourced rule, the parties and whom they represent, the checklist, and who owns each closing document. */
export async function getClosingTeam(transactionId: string) {
  const gate = await dealDeskWriteContext({ transactionId })
  if (!gate.ok) return { success: false as const, error: gate.error }
  const facts = await readClosingFacts(gate.db, gate.brokerageId, gate.transactionId)
  if (!facts.ok) return { success: false as const, error: facts.error }
  const cp = await import("@/lib/transactions/closing-parties")
  // The insurance item reads the deal's OWN insurance checkpoint (the same loader the closing gate and the insurance card read).
  const { loadLenderInsuranceCheckpoint } = await import("@/lib/transactions/lender-insurance-checkpoint")
  const insLoaded = await loadLenderInsuranceCheckpoint(gate.db, { brokerageId: gate.brokerageId, transactionId: gate.transactionId }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }))
  const input = { ...closingTeamInput(facts), insurance: insLoaded.ok
    ? { state: insLoaded.facts.checkpoint.state, label: insLoaded.facts.checkpoint.label, detail: insLoaded.facts.checkpoint.detail, coaching: insLoaded.facts.checkpoint.coaching ?? null }
    : { unreadable: "The deal's insurance record could not be read" } }
  const assessment = cp.assessClosingTeam(input)
  const checklist = cp.dealTeamChecklist(input, assessment)
  const KEY_DOCS = ["closing_disclosure", "settlement_statement", "title_commitment", "deed", "payoff_statement", "hoa_estoppel"]
  const documents = [
    ...facts.documents.map((d) => ({ id: d.id as string | null, docType: String(d.doc_type ?? ""), label: String(d.doc_label ?? d.doc_type ?? ""), status: String(d.status ?? ""), responsibleParticipantId: (d.responsible_participant_id as string | null) ?? null, owner: cp.closingDocumentOwner(String(d.doc_type ?? ""), input, assessment) })),
    ...KEY_DOCS.filter((k) => !facts.documents.some((d) => String(d.doc_type ?? "").includes(k))).map((k) => ({ id: null as string | null, docType: k, label: k.replace(/_/g, " "), status: "not_on_file", responsibleParticipantId: null as string | null, owner: cp.closingDocumentOwner(k, input, assessment) })),
  ]
  // SIGNED CHANGES AFTER THE CLOSING DISCLOSURE: the executed addenda / amendments (contract_term_versions, the one versioned record)
  // signed after the latest recorded Closing Disclosure receipt. What they mean for the CD is the pure rule's — a corrected disclosure,
  // and a new wait only on the lender's determination; nothing here restarts or waives one. A refused read is said, never "no change".
  let cdAfterChange: { changedTerms: string[]; consequence: ReturnType<typeof cp.closingDisclosureConsequence> } | { unreadable: string } | null = null
  const { data: rcpt, error: rErr } = await gate.db.from("trid_disclosure_receipts").select("received_at, delivered_at").eq("transaction_id", gate.transactionId).eq("brokerage_id", gate.brokerageId).order("disclosure_version", { ascending: false }).limit(1)
  const lastCd = (((rcpt ?? []) as Array<{ received_at?: string | null; delivered_at?: string | null }>)[0]) ?? null
  const since = lastCd ? (lastCd.received_at ?? lastCd.delivered_at ?? null) : null
  if (rErr) cdAfterChange = { unreadable: "The Closing Disclosure receipts could not be read." }
  else if (since) {
    const { data: vers, error: vErr } = await gate.db.from("contract_term_versions").select("terms, executed_at, source, status").eq("transaction_id", gate.transactionId).eq("brokerage_id", gate.brokerageId).eq("status", "executed")
    if (vErr) cdAfterChange = { unreadable: "The signed contract changes could not be read." }
    else {
      const changedTerms = [...new Set(((vers ?? []) as Array<{ terms?: Record<string, unknown> | null; executed_at?: string | null; source?: string | null }>)
        .filter((v) => (v.source === "addendum" || v.source === "amendment") && !!v.executed_at && Date.parse(String(v.executed_at)) > Date.parse(since))
        .flatMap((v) => Object.keys(v.terms ?? {})))]
      if (changedTerms.length > 0) cdAfterChange = { changedTerms, consequence: cp.closingDisclosureConsequence({ changedTerms, financing: assessment.financing }) }
    }
  }
  // The vocabularies ride the answer so the card never restates them (CLAUDE.md §6) and the browser bundle never loads the rule module.
  const vocab = { partyRoles: cp.CLOSING_PARTY_ROLES.map((r) => ({ value: r, label: cp.PARTY_ROLE_LABEL[r] })), represents: [...cp.PARTY_REPRESENTS], settlementKinds: [...cp.SETTLEMENT_AGENT_KINDS], bases: [...cp.SETTLEMENT_AGENT_BASES], checkStatuses: [...cp.CLOSING_CHECK_STATUSES] }
  return { success: true as const, schemaPending: facts.schemaPending, assessment, checklist, documents, participants: input.participants, settlement: input.settlement, aiRule: cp.CLOSING_STATEMENT_AI_RULE, vocab, cdAfterChange, waitRestartingChanges: [...cp.WAIT_RESTARTING_CD_CHANGES] }
}

/**
 * Record a closing party on the deal: an attorney (buyer's, seller's, lender's, or the closing attorney), a title or escrow company,
 * the lender, or another authorized settlement entity. ON-PLATFORM: `vendor_id` names a vendors row of THIS tenant, of a category
 * that fits the role, already assigned to THIS deal. OFF-PLATFORM: no vendor — the row is marked agent-entered and a task asks the
 * deal's agent to confirm the facts with the party directly. Representation is what the caller states (a side-specific role states
 * its own side); a settlement attorney with nothing stated stays UNKNOWN and the same task asks.
 */
export async function recordClosingParty(input: {
  transaction_id: string; party_role: string; represents?: string | null; name: string
  company?: string | null; email?: string | null; phone?: string | null; license_number?: string | null; notes?: string | null; vendor_id?: string | null
}) {
  const gate = await dealDeskWriteContext({ transactionId: input.transaction_id })
  if (!gate.ok) return { success: false as const, error: gate.error }
  const cp = await import("@/lib/transactions/closing-parties")
  const draft = cp.decideClosingPartyDraft({ partyRole: input.party_role, represents: input.represents ?? null, name: input.name, vendorId: input.vendor_id ?? null })
  if (!draft.ok) return { success: false as const, error: draft.error }
  const db = gate.db
  let factSource: Exclude<import("@/lib/transactions/closing-parties").ClosingFactSource, "party_confirmed"> = "agent_entered" // a confirmation is recorded only by confirmClosingPartyFact
  if (input.vendor_id) {
    // THE VENDOR RAIL (CLAUDE.md §4): this tenant's vendor, a category that fits the role, already assigned to THIS deal. Never created here.
    const { data: v, error: vErr } = await db.from("vendors").select("id, category, brokerage_id").eq("id", input.vendor_id).eq("brokerage_id", gate.brokerageId).maybeSingle()
    if (vErr) return { success: false as const, error: `Could not verify the vendor: ${vErr.message}` }
    if (!v) return { success: false as const, error: "That vendor is not on your brokerage's vendor bench, so it cannot be recorded as a party on this deal." }
    const category = (v as { category?: string | null }).category ?? null
    if (!cp.vendorCategoryFitsRole(draft.partyRole, category)) return { success: false as const, error: `That vendor is a '${category ?? "unknown"}' vendor, which does not fit the role ${cp.PARTY_ROLE_LABEL[draft.partyRole]}.` }
    const { data: asg, error: aErr } = await db.from("vendor_assignments").select("id, assignment_type").eq("vendor_id", input.vendor_id).eq("transaction_id", gate.transactionId).eq("brokerage_id", gate.brokerageId).limit(1)
    if (aErr) return { success: false as const, error: `Could not verify the vendor's assignment: ${aErr.message}` }
    if ((asg ?? []).length === 0) return { success: false as const, error: "Assign this vendor to the deal first (the deal's vendors), then record its closing role." }
    factSource = "vendor_seat"
    // ONE VOCABULARY (CLAUDE.md §6, m1011): counsel on the deal ledger is typed 'attorney' — the vendors.category spelling — never
    // 'other'. An attorney assigned before m1011 (as 'other') is re-typed here, pinned to this deal and tenant and COUNTED.
    const a0 = (asg as Array<{ id: string; assignment_type?: string | null }>)[0]
    if (cp.isAttorneyRole(draft.partyRole) && a0.assignment_type !== cp.COUNSEL_ASSIGNMENT_TYPE) {
      const { data: retyped, error: tErr } = await db.from("vendor_assignments").update({ assignment_type: cp.COUNSEL_ASSIGNMENT_TYPE }).eq("id", a0.id).eq("transaction_id", gate.transactionId).eq("brokerage_id", gate.brokerageId).select("id")
      if (tErr) return { success: false as const, error: tErr.code === "23514" ? "The deal ledger cannot record an attorney assignment yet (migration m1011 has not been applied), so nothing was saved." : `Could not record the attorney's assignment type: ${tErr.message}` }
      if (!retyped || retyped.length !== 1) return { success: false as const, error: "The attorney's assignment on this deal was not found, so nothing was saved." }
    }
  }
  const name = input.name.trim().slice(0, 200)
  const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
  return resultFamily(await ledgerSessionAction({ brokerageId: gate.brokerageId, action: "transaction.closing_party.record", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "transaction", id: gate.transactionId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED", detail: { effective_user_id: gate.userId, party_role: draft.partyRole, represents: draft.represents, on_platform: !!input.vendor_id } }, async () => {
    const fields = {
      role: draft.partyRole, name,
      company: input.company ?? null, email: input.email ?? null, phone: input.phone ?? null, license_number: input.license_number ?? null, notes: input.notes ?? null,
      party_role: draft.partyRole, represents: draft.represents, vendor_id: input.vendor_id ?? null, fact_source: factSource,
    }
    const { data, error } = await db.from("transaction_participants").insert({ ...fields, transaction_id: gate.transactionId, brokerage_id: gate.brokerageId }).select("id")
    if (error) return { success: false as const, error: isMissingColumn(error) ? CLOSING_SCHEMA_PENDING : error.message }
    if (!data || data.length !== 1) return { success: false as const, error: "The party was not recorded (no row came back)." }
    const participantId = (data[0] as { id: string }).id
    const asks: string[] = []
    if (factSource === "agent_entered") asks.push("confirm their name, firm, contact details and license directly with them (they are not on the platform — no account is created for them)")
    if (draft.represents === null && cp.isAttorneyRole(draft.partyRole)) asks.push("ask whom they represent — a closing attorney is never assumed to represent every party")
    let taskId: string | null = null
    if (asks.length > 0) {
      taskId = await openClosingPartyTask(db, { brokerageId: gate.brokerageId, transactionId: gate.transactionId, fallbackUserId: gate.userId }, {
        category: "closing_party_confirmation", participantId, priority: "medium",
        title: `[Closing party] Confirm ${cp.PARTY_ROLE_LABEL[draft.partyRole].toLowerCase()} ${name}`,
        description: `${cp.PARTY_ROLE_LABEL[draft.partyRole]} ${name} was added to the deal. Please ${asks.join("; and ")}. Record what they confirmed and how (email, call, engagement letter) on the deal's Closing Team card.`,
      })
    }
    await writeTimelineLine(db, gate.brokerageId, { transaction_id: gate.transactionId, activity_type: "closing_party_recorded", description: `${cp.PARTY_ROLE_LABEL[draft.partyRole]} "${name}" recorded${input.vendor_id ? " (on the platform)" : " (not on the platform — confirmation requested)"}` })
    revalidatePath(`/dashboard/transactions/${gate.transactionId}`)
    return { success: true as const, participantId, onPlatform: !!input.vendor_id, represents: draft.represents, confirmationTaskId: taskId }
  }))
}

/** The deal's agent / coordinator records that a party CONFIRMED its facts, with the evidence (how and when). Closes the confirmation task. */
export async function confirmClosingPartyFact(participantId: string, input: { evidence: string; represents?: string | null }) {
  const gate = await dealDeskWriteContext({ table: "transaction_participants", rowId: participantId })
  if (!gate.ok) return { success: false as const, error: gate.error }
  const evidence = String(input?.evidence ?? "").trim()
  if (evidence.length < 5) return { success: false as const, error: "Say how the party confirmed it (for example: 'email from the attorney, 11/20, engagement letter attached')." }
  const cp = await import("@/lib/transactions/closing-parties")
  const db = gate.db
  const { data: p, error: pErr } = await db.from("transaction_participants").select("id, party_role, represents").eq("id", participantId).eq("transaction_id", gate.transactionId).maybeSingle()
  if (pErr) return { success: false as const, error: isMissingColumn(pErr) ? CLOSING_SCHEMA_PENDING : `Could not read the party: ${pErr.message}` }
  if (!p) return { success: false as const, error: "Participant not found on this deal." }
  const patch: Record<string, unknown> = { fact_source: ("party_confirmed" satisfies import("@/lib/transactions/closing-parties").ClosingFactSource), fact_confirmed_at: new Date().toISOString(), fact_confirmed_by: gate.actorUserId, fact_evidence: evidence.slice(0, 1000) }
  if (input?.represents != null && input.represents !== "") {
    const d = cp.decideClosingPartyDraft({ partyRole: (p as { party_role?: string | null }).party_role, represents: input.represents, name: "confirmed" })
    if (!d.ok) return { success: false as const, error: d.error }
    patch.represents = d.represents
  }
  const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
  return resultFamily(await ledgerSessionAction({ brokerageId: gate.brokerageId, action: "transaction.closing_party.confirm", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "transaction_participant", id: participantId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED", detail: { transaction_id: gate.transactionId, represents: patch.represents ?? null } }, async () => {
    const { data: upd, error } = await db.from("transaction_participants").update(withoutRowIdentity(patch)).eq("id", participantId).eq("transaction_id", gate.transactionId).select("id")
    if (error) return { success: false as const, error: isMissingColumn(error) ? CLOSING_SCHEMA_PENDING : error.message }
    if (!upd || upd.length !== 1) return { success: false as const, error: "The confirmation was not recorded (no row matched)." }
    const { data: closed, error: closeErr } = await db.from("transaction_tasks").update({ status: "completed", completed_at: new Date().toISOString(), completed_by: gate.actorUserId })
      .eq("transaction_id", gate.transactionId).eq("brokerage_id", gate.brokerageId).eq("category", "closing_party_confirmation").eq("responsible_participant_id", participantId).eq("status", "pending").select("id")
    if (closeErr) console.error(`[closing-team] the confirmation task was not closed (the confirmation stands): ${closeErr.message}`)
    revalidatePath(`/dashboard/transactions/${gate.transactionId}`)
    return { success: true as const, tasksClosed: (closed ?? []).length }
  }))
}

/**
 * Record WHO CONDUCTS THE CLOSING — the settlement agent, as the contract names it or the party confirms it. The party must already
 * be on this deal, and its role must fit the kind (an attorney for 'attorney', the title / escrow company for theirs). The state's
 * sourced rule is then read: a non-attorney settlement agent in a state whose source requires an attorney opens a counsel-review task
 * for a person — the OS never overrides the contract and never decides the legal question.
 */
export async function setSettlementAgent(transactionId: string, input: { participantId: string; kind: string; basis: string }) {
  const gate = await dealDeskWriteContext({ transactionId })
  if (!gate.ok) return { success: false as const, error: gate.error }
  const cp = await import("@/lib/transactions/closing-parties")
  if (!cp.isSettlementAgentKind(input?.kind)) return { success: false as const, error: `Choose who conducts the closing: ${cp.SETTLEMENT_AGENT_KINDS.join(", ").replace(/_/g, " ")}.` }
  if (!cp.isSettlementAgentBasis(input?.basis)) return { success: false as const, error: "Say where this comes from: named in the contract, confirmed by the party, or entered by you." }
  const db = gate.db
  const { data: p, error: pErr } = await db.from("transaction_participants").select("id, name, party_role").eq("id", input.participantId).eq("transaction_id", gate.transactionId).maybeSingle()
  if (pErr) return { success: false as const, error: isMissingColumn(pErr) ? CLOSING_SCHEMA_PENDING : `Could not read the party: ${pErr.message}` }
  if (!p) return { success: false as const, error: "Record the settlement agent as a party on this deal first." }
  const role = (p as { party_role?: string | null }).party_role ?? null
  const fits = input.kind === "attorney" ? cp.isAttorneyRole(role) : input.kind === "title_company" ? role === "title_company" : input.kind === "escrow_company" ? role === "escrow_company" : role === "other_settlement_entity"
  if (!fits) return { success: false as const, error: `${(p as { name?: string | null }).name ?? "That party"} is recorded as ${cp.isClosingPartyRole(role) ? cp.PARTY_ROLE_LABEL[role] : "no closing role"}, which does not fit a ${input.kind.replace(/_/g, " ")} settlement agent.` }
  const { data: te, error: teErr } = await db.from("transaction_title_escrow").select("id").eq("transaction_id", gate.transactionId).limit(1)
  if (teErr) return { success: false as const, error: `Could not read the settlement record: ${teErr.message}` }
  const teId = (((te ?? []) as Array<{ id: string }>)[0])?.id
  if (!teId) return { success: false as const, error: "Add the deal's title / escrow record first (the Title & Escrow card), then record who conducts the closing." }
  const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
  return resultFamily(await ledgerSessionAction({ brokerageId: gate.brokerageId, action: "transaction.settlement_agent.set", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "transaction", id: gate.transactionId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED", detail: { kind: input.kind, basis: input.basis, participant_id: input.participantId } }, async () => {
    const { data: upd, error } = await db.from("transaction_title_escrow").update({ settlement_agent_kind: input.kind, settlement_agent_participant_id: input.participantId, settlement_agent_basis: input.basis, updated_at: new Date().toISOString() }).eq("id", teId).eq("transaction_id", gate.transactionId).select("id")
    if (error) return { success: false as const, error: isMissingColumn(error) ? CLOSING_SCHEMA_PENDING : error.message }
    if (!upd || upd.length !== 1) return { success: false as const, error: "The settlement agent was not recorded (no row matched)." }
    const facts = await readClosingFacts(db, gate.brokerageId, gate.transactionId)
    let counselTaskId: string | null = null
    let findings: Array<{ key: string; severity: string; message: string }> = []
    if (facts.ok) {
      const team = cp.assessClosingTeam(closingTeamInput(facts))
      findings = team.findings
      const legal = team.findings.find((f) => f.key === "state_requires_attorney_closing")
      if (legal) counselTaskId = await openClosingPartyTask(db, { brokerageId: gate.brokerageId, transactionId: gate.transactionId, fallbackUserId: gate.userId }, { category: "closing_counsel_review", participantId: null, priority: "high", title: "[Closing] Confirm who may conduct this closing", description: `${legal.message}${legal.source ? ` Source: ${legal.source.title} (${legal.source.url}).` : ""} This is a legal question for the brokerage's counsel — the OS does not decide it.` })
    }
    revalidatePath(`/dashboard/transactions/${gate.transactionId}`)
    return { success: true as const, findings, counselTaskId }
  }))
}

/** The settlement record's closing checks: title file number, payoff, HOA / estoppel, recording. Only these fields cross the door. */
export async function updateClosingChecks(transactionId: string, patch: { title_file_number?: string | null; payoff_status?: string | null; hoa_estoppel_status?: string | null; recording_status?: string | null }) {
  const gate = await dealDeskWriteContext({ transactionId })
  if (!gate.ok) return { success: false as const, error: gate.error }
  const cp = await import("@/lib/transactions/closing-parties")
  const allowed = new Set(["title_file_number", "payoff_status", "hoa_estoppel_status", "recording_status"])
  const refused = Object.keys(patch ?? {}).filter((k) => !allowed.has(k))
  if (refused.length > 0) return { success: false as const, error: `The settlement record's ${refused.join(", ")} cannot be changed here.` }
  const out: Record<string, unknown> = {}
  for (const k of ["payoff_status", "hoa_estoppel_status", "recording_status"] as const) {
    if (!(k in (patch ?? {}))) continue
    const v = patch[k]
    if (v != null && !cp.isClosingCheckStatus(v)) return { success: false as const, error: `Choose a status: ${cp.CLOSING_CHECK_STATUSES.join(", ").replace(/_/g, " ")}.` }
    out[k] = v ?? null
  }
  if ("title_file_number" in (patch ?? {})) out.title_file_number = patch.title_file_number ? String(patch.title_file_number).trim().slice(0, 80) : null
  if (Object.keys(out).length === 0) return { success: false as const, error: "Nothing to save." }
  const db = gate.db
  const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
  return resultFamily(await ledgerSessionAction({ brokerageId: gate.brokerageId, action: "transaction.closing_checks.update", actor: { type: "user", userId: gate.actorUserId }, subject: { type: "transaction", id: gate.transactionId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { fields: Object.keys(out) } }, async () => {
    const { data: upd, error } = await db.from("transaction_title_escrow").update({ ...out, updated_at: new Date().toISOString() }).eq("transaction_id", gate.transactionId).select("id")
    if (error) return { success: false as const, error: isMissingColumn(error) ? CLOSING_SCHEMA_PENDING : error.message }
    if (!upd || upd.length === 0) return { success: false as const, error: "Add the deal's title / escrow record first (the Title & Escrow card)." }
    revalidatePath(`/dashboard/transactions/${gate.transactionId}`)
    return { success: true as const }
  }))
}

/** Name the ACTUAL party responsible for one of the deal's documents or tasks (or clear it). The party must be on THIS deal. */
export async function assignClosingResponsibility(transactionId: string, input: { target: "document" | "task"; id: string; participantId: string | null }) {
  const gate = await dealDeskWriteContext({ transactionId })
  if (!gate.ok) return { success: false as const, error: gate.error }
  const db = gate.db
  if (input?.participantId) {
    const { data: p, error } = await db.from("transaction_participants").select("id").eq("id", input.participantId).eq("transaction_id", gate.transactionId).maybeSingle()
    if (error) return { success: false as const, error: `Could not read the party: ${error.message}` }
    if (!p) return { success: false as const, error: "That party is not on this deal." }
  }

  // The write below is to the deal's documents / tasks (never to the four deal-detail tables above); it is pinned to the desk's deal.
  const table = input?.target === "task" ? "transaction_tasks" : input?.target === "document" ? "transaction_documents" : null
  if (!table) return { success: false as const, error: "Choose a document or a task." }
  const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
  return resultFamily(await ledgerSessionAction({ brokerageId: gate.brokerageId, action: "transaction.closing_responsibility.assign", actor: { type: "user", userId: gate.actorUserId }, subject: { type: table === "transaction_tasks" ? "transaction_task" : "transaction_document", id: input.id }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { transaction_id: gate.transactionId, participant_id: input.participantId ?? null } }, async () => {
    const { data: upd, error } = await db.from(table).update({ responsible_participant_id: input.participantId ?? null }).eq("id", input.id).eq("transaction_id", gate.transactionId).select("id")
    if (error) return { success: false as const, error: isMissingColumn(error) ? CLOSING_SCHEMA_PENDING : error.message }
    if (!upd || upd.length !== 1) return { success: false as const, error: `That ${input.target} is not on this deal.` }
    revalidatePath(`/dashboard/transactions/${gate.transactionId}`)
    return { success: true as const }
  }))
}
