/**
 * lib/kernel/transactions.ts
 *
 * Transaction OS — Offer-to-Transaction Compliance Bridge.
 *
 * Business rule (enforced here and nowhere else):
 *   A transaction is created ONLY when the offer is accepted AND compliance passes.
 *   If accepted but not compliant → explicit HOLD state. No silent stranded offers.
 *
 * Column contracts (live schema):
 *   offers:        contact_id (not buyer_id), offer_price, responded_at (not accepted_at)
 *   transactions:  purchase_price (not contract_price), buyer_contact_id, compliance_passed_at
 *   activities:    buyer.offer.compliance.passed (compliance gate signal)
 *
 * No 'use server' — this is a library module, not a Server Action entrypoint.
 * Every function returns { success, error?, data? } — never throws.
 */

import { createServiceClient } from "@/lib/supabase/service"
import { resolveUserIdToAgentRecord } from "@/lib/kernel/agent-identity-resolver"
import { KernelEvent }         from "@/lib/kernel/events"
// TOMBSTONE (dead-import tranche): `processKernelEvent` was imported here and
// never called. Survivor: `emitKernelEvent` at lib/kernel/emit.ts:112, reached
// through emitTransactionEvent below (fanOutKernelEvent, the earlier survivor,
// was itself folded onto emitKernelEvent on 2026-09-03 — see the tombstone in
// lib/kernel/event-fanout.ts). The emit adds the audit row, contact/buyer/
// seller/listing resolution, portal updates and sequence auto-enrolment on top;
// the direct call would have skipped all of them.
import { isValidUUID }         from "@/lib/validations"
import { OFFER_AUDIT_EVENT } from "@/lib/buyer-offer/offer-lifecycle"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { STAGE_TRANSITIONS, type TransactionStage } from "@/lib/transactions/transaction-stages"

// ─── TYPES ────────────────────────────────────────────────────────────────────

export interface KernelTxResult<T = unknown> {
  success:    boolean
  error?:     string
  data?:      T
}

export interface OfferComplianceState {
  offerId:              string
  passed:               boolean
  complianceEventId?:   string
  complianceTimestamp?: string
  holdReason?:          string
}

export interface AcceptOfferConditionallyInput {
  offerId:     string
  agentId:     string
  brokerageId: string
  listingId:   string
}

export interface AcceptOfferConditionallyResult {
  offerId:       string
  accepted:      boolean
  complianceState: OfferComplianceState
  /** Populated only when compliance passes and transaction is created. */
  transactionId?: string
  holdReason?:    string
}

// Database row types (snake_case)
export interface DbTransaction {
  id: string
  brokerage_id: string
  listing_id: string
  buyer_contact_id: string
  seller_contact_id?: string
  listing_agent_id: string
  buyer_agent_id?: string
  purchase_price: number
  status: string
  closing_date?: string
  contract_date: string
  compliance_passed_at?: string
  created_at: string
  updated_at: string
}

// Application types (camelCase) - what kernel returns
export interface KernelTransaction {
  id: string
  brokerageId: string
  listingId: string
  buyerContactId: string
  sellerContactId?: string
  listingAgentId: string
  buyerAgentId?: string
  purchasePrice: number
  status: string
  closingDate?: string
  contractDate: string
  compliancePassedAt?: string
  createdAt: string
  updatedAt: string
}

export interface CreateTransactionInput {
  offerId:            string
  brokerageId:        string
  agentId:            string
  listingId:          string
  contactId:          string
  offerPrice:         number
  closingDate?:       string
  compliancePassedAt: string
  contractDate:       string
  inspectionPeriodDays?:   number
  financingContingencyDays?: number
  appraisalContingencyDays?: number
  earnestMoney?:      number
}

export interface SeedMilestonesInput {
  transactionId: string
  brokerageId:   string
  /**
   * transactions.deal_type as it is actually written by the two creators:
   * 'buyer' | 'seller' | 'dual' (offer-bridge) and 'purchase' | 'sale' | 'lease'
   * (createManualTransaction). Only the SELL side changes the journey, so
   * 'seller' and 'sale' select the seller catalog and anything else — including
   * a legacy NULL — selects the buyer one. Never guessed from the caller.
   */
  dealType?:     string | null
  /**
   * The dates the deal already lives by, read off the transaction row by the
   * caller. Used to FILL deadline target dates on the required milestones and to
   * mirror them into transaction_deadlines + calendar_events — the job
   * ensureRequiredMilestones does. Absent terms stay absent: nothing here
   * invents a date.
   *
   * There is deliberately NO contractDate field any more. The old body used it
   * for `contract_date + days_from_contract` template math that this function no
   * longer performs (see the note on the function), and a parameter that is
   * accepted and ignored is the same lie as a docstring describing wiring that
   * does not exist. The one canonical contract-anchored derivation lives at
   * lib/transactions/offer-bridge.ts:deriveContractDeadlines.
   */
  contractTerms?: {
    closingDate?:        string
    inspectionDeadline?: string
    appraisalDeadline?:  string
    financingDeadline?:  string
    earnestMoneyDue?:    string
  }
}

// ─── MAPPING: snake_case → camelCase ──────────────────────────────────────────

function mapDbToKernelTransaction(db: DbTransaction): KernelTransaction {
  return {
    id: db.id,
    brokerageId: db.brokerage_id,
    listingId: db.listing_id,
    buyerContactId: db.buyer_contact_id,
    sellerContactId: db.seller_contact_id,
    listingAgentId: db.listing_agent_id,
    buyerAgentId: db.buyer_agent_id,
    purchasePrice: db.purchase_price,
    status: db.status,
    closingDate: db.closing_date,
    contractDate: db.contract_date,
    compliancePassedAt: db.compliance_passed_at,
    createdAt: db.created_at,
    updatedAt: db.updated_at,
  }
}

// ─── HELPER: emit lifecycle_events + kernel notification ──────────────────────
//
// EXPORTED so action files outside this module (lender-portal-actions,
// transaction-inspections, multi-persona, etc.) can fire the canonical
// transaction-stage event without re-implementing contact-context resolution.
// Same contract as before — inserts lifecycle_events row + calls
// fanOutKernelEvent with buyer/seller/listing context auto-resolved.

export async function emitTransactionEvent(params: {
  event:       KernelEvent
  brokerageId: string
  entityId:    string
  actorUserId: string
  metadata?:   Record<string, unknown>
  /** Optional override — defaults to 'transaction'. Pass 'offer' for events
   *  where entityId is an offer id (so we resolve buyer/seller contacts
   *  from the offer + listing rather than the transaction). */
  entityType?: "transaction" | "offer" | "listing"
}): Promise<void> {
  const supabase = createServiceClient()
  const { event, brokerageId, entityId, actorUserId, metadata } = params
  const entityType = params.entityType ?? "transaction"

  // ── Enrich the event with contact + transaction + listing context (shared resolver — the SAME
  //    logic the kernel reactor uses for bare callers, so there's one resolution path, no drift)
  //    so the fan-out can fire portal updates + sequence enrollment for both buyer and seller
  //    without each call site re-resolving.
  const { resolveEventContacts } = await import("./resolve-event-contacts")
  const { contactId, buyerContactId, sellerContactId, listingId, transactionId } =
    await resolveEventContacts(supabase, entityType, entityId)

  // Single canonical emit — the lifecycle_events row (with the actor) AND the fan-out
  // (notifications + sequence auto-enroll + portal update) happen here. The refused-row case
  // used to be invisible (the insert's error was never read); it is logged now.
  const { emitKernelEvent } = await import("./emit")
  const r = await emitKernelEvent({
    event,
    brokerageId,
    entityType,
    entityId,
    actorUserId,
    contactId,
    buyerContactId,
    sellerContactId,
    transactionId,
    listingId,
    agentUserId: actorUserId,
    metadata:    metadata ?? {},
  })
  if (r.error) {
    console.error(`[emitTransactionEvent] lifecycle_events row refused for ${event} on ${entityType}:${entityId}: ${r.error}`)
  }
}

// ─── 1. EVALUATE OFFER COMPLIANCE ────────────────────────────────────────────
/**
 * Checks whether a compliance.passed activity exists for the offer.
 * Source of truth: activities table, entity_type='offer', entity_id=offerId,
 * activity_type=OFFER_AUDIT_EVENT.COMPLIANCE_PASSED.
 *
 * Does NOT accept/reject the offer — read-only.
 */
export async function evaluateOfferCompliance(
  offerId: string
): Promise<KernelTxResult<OfferComplianceState>> {
  if (!isValidUUID(offerId)) {
    return { success: false, error: "Invalid offer ID" }
  }

  const supabase = createServiceClient()

  const { data: event, error } = await supabase
    .from("activities")
    .select("id, created_at")
    .eq("entity_type", "offer")
    .eq("entity_id", offerId)
    .eq("activity_type", OFFER_AUDIT_EVENT.COMPLIANCE_PASSED)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) return { success: false, error: error.message }

  const state: OfferComplianceState = {
    offerId,
    passed:               !!event,
    complianceEventId:    event?.id,
    complianceTimestamp:  event?.created_at ?? undefined,
    holdReason:           event
      ? undefined
      : "Offer has not passed compliance review (buyer.offer.compliance.passed not found)",
  }

  return { success: true, data: state }
}

// ─── 2. ACCEPT OFFER CONDITIONALLY ───────────────────────────────────────────
/**
 * The canonical acceptance gate:
 *   1. Runs evaluateOfferCompliance().
 *   2. If NOT compliant → writes hold state, returns blockerType='compliance_hold'.
 *   3. If compliant → marks offer accepted + creates transaction shell.
 *
 * Rule: offer.status is ONLY written to 'accepted' from this function.
 * Rule: transaction is ONLY created from createTransactionFromCompliantAcceptedOffer().
 */
export async function acceptOfferConditionally(
  params: AcceptOfferConditionallyInput
): Promise<KernelTxResult<AcceptOfferConditionallyResult>> {
  const { offerId, agentId, brokerageId, listingId } = params

  if (!isValidUUID(offerId) || !isValidUUID(agentId)) {
    return { success: false, error: "Invalid IDs" }
  }

  // Step 1: Compliance gate
  const complianceResult = await evaluateOfferCompliance(offerId)
  if (!complianceResult.success || !complianceResult.data) {
    return { success: false, error: complianceResult.error ?? "Compliance check failed" }
  }

  const complianceState = complianceResult.data

  if (!complianceState.passed) {
    // Write hold state to transaction_compliance_log so it is visible in UI
    const supabase = createServiceClient()
    await sentinelWrite(supabase, supabase.from("transaction_compliance_log").insert({
      brokerage_id:   brokerageId,
      check_type:     "offer_acceptance_gate",
      check_label:    "Compliance Bridge — Offer Acceptance Blocked",
      status:         "fail",
      failure_reason: complianceState.holdReason ?? "compliance.passed event not found",
      is_blocking:    true,
      checked_at:     new Date().toISOString(),
      created_at:     new Date().toISOString(),
    }), { table: "transaction_compliance_log", flow: "offer_acceptance_gate_hold", brokerageId: brokerageId, reason: "the acceptance is refused regardless (returned); the hold row is its UI echo" })

    return {
      success: true,   // not a system error — a business hold
      data: {
        offerId,
        accepted:        false,
        complianceState,
        holdReason:      complianceState.holdReason,
      },
    }
  }

  // Step 2: Accept the offer (write to DB)
  const supabase = createServiceClient()

  const { error: acceptError } = await supabase
    .from("offers")
    .update({
      status:           "accepted",
      responded_at:     new Date().toISOString(),
      is_winning_offer: true,
      updated_at:       new Date().toISOString(),
    })
    .eq("id", offerId)

  if (acceptError) return { success: false, error: acceptError.message }

  // Reject all other pending/countered offers on same listing
  const { error: siblingWinnerErr } = await supabase
    .from("offers")
    .update({
      is_winning_offer: false,
      updated_at:       new Date().toISOString(),
    })
    .eq("listing_id", listingId)
    .neq("id", offerId)
  if (siblingWinnerErr) console.error(`[kernel/transactions] sibling offers' winning flag NOT cleared — two winners possible: ${siblingWinnerErr.message}`)

  // Step 3: Create transaction
  const { data: offerRow } = await supabase
    .from("offers")
    .select("contact_id, offer_price, closing_date, inspection_period_days, financing_contingency_days, appraisal_contingency_days, earnest_money")
    .eq("id", offerId)
    .maybeSingle()

  if (!offerRow) return { success: false, error: "Offer data unavailable after acceptance" }

  const contractDate = new Date().toISOString().split("T")[0]
  const txResult = await createTransactionFromCompliantAcceptedOffer({
    offerId,
    brokerageId,
    agentId,
    listingId,
    contactId:          (offerRow as any).contact_id,
    offerPrice:         (offerRow as any).offer_price,
    closingDate:        (offerRow as any).closing_date ?? undefined,
    compliancePassedAt: complianceState.complianceTimestamp ?? new Date().toISOString(),
    contractDate,
    inspectionPeriodDays:    (offerRow as any).inspection_period_days ?? undefined,
    financingContingencyDays: (offerRow as any).financing_contingency_days ?? undefined,
    appraisalContingencyDays: (offerRow as any).appraisal_contingency_days ?? undefined,
    earnestMoney:       (offerRow as any).earnest_money ?? undefined,
  })

  if (!txResult.success) {
    // Hard rollback — revert offer status so it is not stranded. The message used
    // to say "rolled back" whether or not the revert landed.
    const { error: rollbackErr } = await supabase
      .from("offers")
      .update({ status: "submitted", responded_at: null, is_winning_offer: false, updated_at: new Date().toISOString() })
      .eq("id", offerId)
    if (rollbackErr) {
      return { success: false, error: `Transaction creation failed (${txResult.error}) AND the acceptance rollback was refused (${rollbackErr.message}) — the offer is stranded as accepted` }
    }
    return { success: false, error: `Transaction creation failed — acceptance rolled back: ${txResult.error}` }
  }

  return {
    success: true,
    data: {
      offerId,
      accepted:        true,
      complianceState,
      transactionId:   txResult.data?.transactionId,
    },
  }
}

// ─── 3. CREATE TRANSACTION FROM COMPLIANT ACCEPTED OFFER ─────────────────────
/**
 * Creates the transaction shell. Only called from acceptOfferConditionally().
 * Delegates to lib/transactions/offer-bridge.ts for milestone seeding.
 *
 * Rule: compliance_passed_at must be provided — enforces the contract gate.
 * Rule: Does NOT call offer-bridge.ts buyer_agents join (removed in Task 1).
 */
export async function createTransactionFromCompliantAcceptedOffer(
  params: CreateTransactionInput
): Promise<KernelTxResult<{ transactionId: string }>> {
  const { offerId, brokerageId, agentId, listingId, contactId,
          offerPrice, closingDate, compliancePassedAt, contractDate,
          inspectionPeriodDays, financingContingencyDays, appraisalContingencyDays, earnestMoney } = params

  if (!compliancePassedAt) {
    return { success: false, error: "compliance_passed_at required to create transaction (compliance bridge gate)" }
  }
  if (!contractDate) {
    return { success: false, error: "contract_date required to create transaction" }
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- earnestMoney is
  // deliberately NOT turned into a due date here (see contractTerms below).
  void earnestMoney

  try {
    const { createTransactionFromOffer, deriveContractDeadlines } = await import("@/lib/transactions/offer-bridge")

    // ONE derivation, shared with the bridge (no second copy of the date math).
    const fallbackDeadlines = deriveContractDeadlines({
      contractDate,
      inspectionPeriodDays:     inspectionPeriodDays     ?? null,
      appraisalContingencyDays: appraisalContingencyDays ?? null,
      financingContingencyDays: financingContingencyDays ?? null,
      offerClosingDate:         closingDate ?? null,
    })

    const result = await createTransactionFromOffer({
      offerId,
      brokerageId,
      // deal_type is auto-resolved in the bridge from ground truth (our listing + buyer-agent vs
      // listing-agent) → 'seller' OR 'dual' (in-house buyer on our listing). No need to declare it.
      contractDate,
      compliancePassedAt,
      // CONTRACT-ANCHORED, NOT CLOCK-ANCHORED. These were `Date.now() + days`,
      // i.e. "N days from whenever this button was clicked" — on any deal whose
      // contract date is not today (a backdated execution, an inbound offer
      // processed days later) every contingency deadline silently moved. The
      // bridge derives the same terms from contract_date + the offer's own
      // day columns; these stay as an explicit, TZ-safe fallback in the same
      // frame of reference. earnestMoneyDue is NOT passed: a due date invented
      // from "there is an earnest amount" (the old `now + 3 days`) is fabricated
      // data — the bridge derives the real one from
      // offers.earnest_money_due_days / earnest_money_due_at or leaves it unset.
      contractTerms: {
        closingDate:        fallbackDeadlines.closingDate        ?? undefined,
        inspectionDeadline: fallbackDeadlines.inspectionDeadline ?? undefined,
        financingDeadline:  fallbackDeadlines.financingDeadline  ?? undefined,
        appraisalDeadline:  fallbackDeadlines.appraisalDeadline  ?? undefined,
      },
    })

    if (!result.transactionId) {
      return { success: false, error: "offer-bridge did not return a transactionId" }
    }

    // Write compliance log entry confirming bridge succeeded
    const supabase = createServiceClient()

    // FREEZE THE EXECUTED TERMS (wave 143, lane 143A — contract precedence). The offers rows stay editable by agents; a
    // dispute, and closing compliance's "does the settlement match the contract", need what was SIGNED. Every executed version
    // of the offer's chain (the original and any executed counter) is written to the immutable record
    // (lib/offers/governing-terms.ts snapshotExecutedTerms → contract_term_versions); precedence is read with
    // governingContractTerms. The transaction already exists, so a refusal here is LOGGED, never a reason to undo the promotion.
    {
      const { freezeExecutedTermsAfterPromotion } = await import("@/lib/offers/governing-terms")
      await freezeExecutedTermsAfterPromotion({ brokerageId, offerId, transactionId: result.transactionId, client: supabase as any })
    }
    await sentinelWrite(supabase, supabase.from("transaction_compliance_log").insert({
      brokerage_id:   brokerageId,
      transaction_id: result.transactionId,
      check_type:     "offer_acceptance_gate",
      check_label:    "Compliance Bridge — Transaction Created",
      status:         "pass",
      is_blocking:    false,
      checked_at:     new Date().toISOString(),
      created_at:     new Date().toISOString(),
    }), { table: "transaction_compliance_log", flow: "offer_acceptance_gate_pass", brokerageId: brokerageId, reason: "pass echo after the transaction was created" })

    return { success: true, data: { transactionId: result.transactionId } }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}

// ─── 4. RE-SEED A TRANSACTION'S MILESTONES (the idempotent RETRY entry point) ─
/**
 * THE RETRY ENTRY POINT FOR A TRANSACTION THAT ENDED UP WITH NO MILESTONES.
 *
 * WHAT THIS USED TO BE, AND WHY IT IS NOT THAT ANY MORE (wave 14, C1).
 *
 * Its docstring said "Called by offer-bridge internally, but exposed here for
 * idempotent retry." Neither half was true: the bridge calls
 * lib/transactions/milestone-service.ts:seedJourneyMilestones, and nothing
 * anywhere called this. The false comment is exactly why nobody noticed.
 *
 * Read side by side against the live seeder, the OLD BODY was a strictly lesser
 * second seeder, and the verdict is from CAPABILITY, not from having no caller:
 *
 *   · ITS SOURCE CANNOT PRODUCE A ROW. It read transaction_milestone_templates +
 *     milestone_template_items. Nothing in this tree WRITES either table — they
 *     are on the known-writerless list in scripts/writerless-read-sweep.ts — so
 *     `template?.id` is null on every live run and the function returned
 *     `{ count: 0 }` every time. That is not an extra capability to preserve; it
 *     is a seeder that cannot seed.
 *   · ITS ROWS CARRIED THE IDENTITY DEFECT IT DOCUMENTED. milestone_name was the
 *     template's DISPLAY TITLE and milestone_type was whatever the template
 *     carried (usually null), while every completion path matches on the
 *     canonical snake_case identity — so its milestones could never complete and
 *     sat "pending" in the client portal forever. The catalog + identity design
 *     (milestone-catalog.ts + milestone-identity.ts) exists to make that
 *     impossible. Porting the template path would have re-imported the class, so
 *     it was NOT ported: the defect is fixed at the survivor, never carried over.
 *   · ITS IDEMPOTENCY GUARD WAS COARSER AND FAILED OPEN. `.eq("transaction_id")`
 *     with no brokerage scope, counting ALL milestones (so one stray row muted
 *     re-seeding entirely), and `.then(r => ({ count: r.count ?? 0 }))` DROPPED
 *     the error — supabase-js resolves a refused query, so a denied count read
 *     as zero and the function seeded on top of whatever was already there.
 *   · IT ACCEPTED contractTerms AND NEVER READ THEM. The deadline capability it
 *     advertised in its own signature did not exist.
 *
 * So the seeding JOB has one survivor and it is named:
 *   lib/transactions/milestone-service.ts:seedJourneyMilestones
 * (plus its companion ensureRequiredMilestones for the deadline-critical set +
 * the transaction_deadlines / calendar_events mirror).
 *
 * WHAT SURVIVES HERE IS THE CAPABILITY THE NAME PROMISED AND NOBODY BUILT: a
 * kernel-level, idempotent RE-SEED. It is real and it was missing. The bridge
 * inserts the transaction row FIRST and seeds after, and seedJourneyMilestones
 * THROWS on a refused insert — so a transaction whose seeding failed is already
 * committed, carries zero milestones, and had no way back. A transaction with no
 * milestones is invisible to five of the nine closing detectors (inspection
 * window/overdue, earnest money, walkthrough, CDA), which is a deal the closing
 * lane silently has nothing to say about.
 *
 * This function is now a caller of the survivor, not a second seeder: no second
 * milestone vocabulary is introduced, and the rows it produces are the same rows
 * the bridge would have written. It is WIRED — lib/transactions/
 * closing-orchestration.ts:runClosingOrchestration invokes it for exactly the
 * transactions described above, and reports what it did rather than healing
 * silently.
 *
 * FAILS CLOSED. The existence check destructures `error`: if we cannot READ what
 * is already there we do not seed, because "the read was refused" and "this deal
 * has no milestones" are the same value in supabase-js and only one of them is a
 * reason to write.
 */
export async function seedTransactionMilestones(
  params: SeedMilestonesInput
): Promise<KernelTxResult<{
  /** Milestones on the transaction AFTER this call. */
  count:   number
  /** True only when this call actually created rows. */
  seeded:  boolean
  /**
   * What this call DID, as a required discriminant rather than an inference off
   * `count`: 'already_seeded' (the deal had milestones and was left alone) or
   * 'seeded' (this call created them). A refusal never reaches here — it comes
   * back as success:false with the message.
   */
  outcome: "already_seeded" | "seeded"
}>> {
  const { transactionId, brokerageId, dealType, contractTerms } = params
  if (!isValidUUID(transactionId)) return { success: false, error: "Invalid transaction ID" }
  if (!isValidUUID(brokerageId))   return { success: false, error: "Invalid brokerage ID" }

  const supabase = createServiceClient()

  // Idempotency guard, tenant-scoped and error-checked. A refused read is NOT
  // "this transaction has no milestones" — it is "we could not look", and
  // seeding on that basis is how a deal gets a duplicate journey.
  const { data: existing, error: existingError } = await supabase
    .from("transaction_milestones")
    .select("id")
    .eq("transaction_id", transactionId)
    .eq("brokerage_id", brokerageId)

  if (existingError) {
    return { success: false, error: `Could not read existing milestones: ${existingError.message}` }
  }
  if ((existing?.length ?? 0) > 0) {
    return { success: true, data: { count: existing!.length, seeded: false, outcome: "already_seeded" } }
  }

  // THE JOURNEY FOLLOWS THE DEAL SIDE — same rule the bridge applies, same two
  // catalogs. 'seller' (offer-bridge vocabulary) and 'sale' (manual-transaction
  // vocabulary) both mean the sell side; everything else, NULL included, is the
  // buyer journey.
  const side = dealType === "seller" || dealType === "sale" ? "sale" : "purchase"

  // ensureRequiredMilestones looks the dates up by their snake_case term keys —
  // the same normalisation the bridge does before calling it, so a milestone
  // card can never show a different date than the transaction row it came from.
  const normalisedTerms: Record<string, string> = {}
  if (contractTerms?.closingDate)        normalisedTerms["closing_date"]        = contractTerms.closingDate
  if (contractTerms?.inspectionDeadline) normalisedTerms["inspection_deadline"] = contractTerms.inspectionDeadline
  if (contractTerms?.appraisalDeadline)  normalisedTerms["appraisal_deadline"]  = contractTerms.appraisalDeadline
  if (contractTerms?.financingDeadline)  normalisedTerms["financing_deadline"]  = contractTerms.financingDeadline
  if (contractTerms?.earnestMoneyDue)    normalisedTerms["earnest_money_due"]   = contractTerms.earnestMoneyDue

  try {
    const { seedJourneyMilestones, ensureRequiredMilestones } =
      await import("@/lib/transactions/milestone-service")
    // Order matters and matches the bridge: the full journey first (celebratory
    // + deadline + compliance milestones from the canonical catalog), then the
    // deadline-critical set, which dedupes by canonical identity and therefore
    // FILLS dates on the journey rows rather than duplicating them.
    await seedJourneyMilestones(transactionId, brokerageId, side)
    await ensureRequiredMilestones(transactionId, brokerageId, normalisedTerms)
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }

  const { data: after, error: afterError } = await supabase
    .from("transaction_milestones")
    .select("id")
    .eq("transaction_id", transactionId)
    .eq("brokerage_id", brokerageId)

  if (afterError) {
    return { success: false, error: `Seeded, but the verification read failed: ${afterError.message}` }
  }

  return { success: true, data: { count: after?.length ?? 0, seeded: true, outcome: "seeded" } }
}

// ─── 5. LINK OFFER TO TRANSACTION ────────────────────────────────────────────
// TOMBSTONE (wave 144, lane 144I — parent/child graph audit, arrow deal.offer>transaction).
// `linkOfferToTransaction` stood here: a SECOND writer of the back-pointer offers.transaction_id,
// unpinned to any tenant (`.eq("id", offerId)` on the service client) and called by nothing — only the
// lib/kernel/index.ts barrel re-exported it. offers ↔ transactions is a TWO-WAY pointer
// (transactions.offer_id AND offers.transaction_id), and a two-way pointer may have exactly ONE writer
// or the two halves can disagree. SURVIVOR: lib/transactions/offer-bridge.ts createTransactionFromOffer —
// it writes transactions.offer_id when it creates the deal (:377), back-links offers.transaction_id in the
// same flow (:509-513), and already carries this function's only extra behaviour, the "already linked"
// idempotency, as a REFUSAL before any transaction is created (offer-bridge.ts:139 "transaction already
// exists for this offer"). Nothing was merged because nothing was missing on the survivor.
// Held by scripts/parent-child-graph-guard.ts (bidirectional-second-writer).

// ─── 7. EMIT TRANSACTION INITIATED EVENT ─────────────────────────────────────
/**
 * Emits TRANSACTION_CREATED (or LISTING_UNDER_CONTRACT) lifecycle event.
 * Called after transaction shell is created.
 */
export async function emitTransactionInitiatedEvent(params: {
  transactionId: string
  offerId:       string
  listingId:     string
  brokerageId:   string
  agentId:       string
}): Promise<KernelTxResult<void>> {
  const { transactionId, offerId, listingId, brokerageId, agentId } = params

  try {
    await emitTransactionEvent({
      event:       KernelEvent.LISTING_UNDER_CONTRACT,
      brokerageId,
      entityId:    transactionId,
      actorUserId: agentId,
      metadata:    { offer_id: offerId, listing_id: listingId, source: "compliance_bridge" },
    })
    return { success: true }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}

// ─── LOAD COMPLIANCE BRIDGE STATUS (for UI) ───────────────────────────────────
/**
 * Single read to power the ComplianceBridgePanel UI:
 *   - offer status
 *   - compliance state
 *   - linked transaction (if any)
 *   - blocking log entries
 */
export async function loadComplianceBridgeStatus(offerId: string): Promise<KernelTxResult<{
  offerStatus:     string | null
  complianceState: OfferComplianceState
  transactionId:   string | null
  transactionStatus: string | null
  blockerEntries:  Array<{ id: string; failure_reason: string | null; checked_at: string | null }>
}>> {
  if (!isValidUUID(offerId)) return { success: false, error: "Invalid offer ID" }

  const supabase = createServiceClient()

  const [offerResult, complianceResult, blockerResult] = await Promise.all([
    supabase
      .from("offers")
      .select("id, status, transaction_id")
      .eq("id", offerId)
      .maybeSingle(),

    evaluateOfferCompliance(offerId),

    supabase
      .from("transaction_compliance_log")
      .select("id, failure_reason, checked_at")
      .eq("check_type", "offer_acceptance_gate")
      .eq("status", "fail")
      .order("checked_at", { ascending: false })
      .limit(5),
  ])

  const offer        = offerResult.data
  const compState    = complianceResult.data ?? { offerId, passed: false }
  const blockers     = blockerResult.data ?? []
  const txId         = (offer as any)?.transaction_id ?? null

  let transactionStatus: string | null = null
  if (txId) {
    const { data: tx } = await supabase
      .from("transactions")
      .select("status")
      .eq("id", txId)
      .maybeSingle()
    transactionStatus = (tx as any)?.status ?? null
  }

  return {
    success: true,
    data: {
      offerStatus:      (offer as any)?.status ?? null,
      complianceState:  compState,
      transactionId:    txId,
      transactionStatus,
      blockerEntries:   blockers,
    },
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// CANONICAL TRANSACTION OS COMMANDS
//
// Business rules:
//   • transactions.purchase_price  (not contract_price)
//   • transactions.deal_type       (not transaction_type)
//   • transactions.property_zip    (not property_zip_code)
//   • transaction_milestones.is_client_visible — controls portal visibility
//   • Closing requires stage=CLOSING_PREP OR explicit override by broker/admin
//   • Reopening requires broker/admin role — writes audit trail to transaction_timeline
//   • Commission recalculation reads agent_commission_profiles, writes transaction_commissions
//   • emitClientFriendlyUpdate writes client_friendly_updates AND respects consent/DNC
//
// No 'use server' — this is a library module.
// Every function returns KernelTxResult<T>.
// ═══════════════════════════════════════════════════════════════════════════════

// ─── createManualTransaction ──────────────────────────────────────────────────

export interface CreateManualTransactionInput {
  brokerageId:      string
  agentId:          string
  propertyAddress:  string
  propertyCity?:    string
  propertyState?:   string
  propertyZip?:     string
  dealType:         "purchase" | "sale" | "lease" | "dual"
  purchasePrice?:   number
  contactId?:       string
  closeDate?:       string
  dealName?:        string
  commissionPct?:   number
}

export async function createManualTransaction(
  input: CreateManualTransactionInput,
): Promise<KernelTxResult<{ transactionId: string }>> {
  if (!input.propertyAddress?.trim()) {
    return { success: false, error: "Property address is required." }
  }
  try {
    const supabase = await createServiceClient()

    // ── THE TRANSACTION-CREATION GATE ────────────────────────────────────────
    // The kernel's manual creator is exported from lib/kernel/index.ts, so it is
    // one import away from being a live door even though no surface calls it
    // today. It gets the SAME gate as the surfaces that are live — a gate that
    // only covers the doors currently in use is a gate with a scheduled expiry.
    //
    // deal_type here is the kernel's own {purchase|sale|lease|dual} spelling;
    // the checklist speaks {buyer|seller|dual}, so it is translated rather than
    // passed through (a wrong deal_type resolves the wrong required documents).
    const { assertTransactionCreationAllowed } = await import("@/lib/transactions/transaction-creation-gate")
    const KERNEL_DEAL_TYPE: Record<string, "buyer" | "seller" | "dual"> = {
      purchase: "buyer", sale: "seller", lease: "dual", dual: "dual",
    }
    const creationGate = await assertTransactionCreationAllowed(supabase as any, {
      brokerageId: input.brokerageId,   // caller's session tenant
      offerId:     null,
      contactIds:  [input.contactId ?? null],
      dealType:    KERNEL_DEAL_TYPE[input.dealType] ?? "dual",
      stateCode:   input.propertyState ?? null,
      door:        "kernel createManualTransaction",
    })
    if (!creationGate.allowed) {
      return { success: false, error: creationGate.reason }
    }

    const { data, error } = await supabase
      .from("transactions")
      .insert({
        brokerage_id:     input.brokerageId,
        agent_id:         input.agentId,
        property_address: input.propertyAddress.trim(),
        property_city:    input.propertyCity  ?? null,
        property_state:   input.propertyState ?? null,
        property_zip:     input.propertyZip   ?? null,
        deal_type:        input.dealType,
        purchase_price:   input.purchasePrice ?? null,
        contact_id:       input.contactId     ?? null,
        close_date:       input.closeDate     ?? null,
        deal_name:        input.dealName?.trim() || input.propertyAddress.trim(),
        commission_percentage: input.commissionPct ?? null,
        status:           "active",
        stage:            "UNDER_CONTRACT",
        created_at:       new Date().toISOString(),
        updated_at:       new Date().toISOString(),
      })
      .select("id")
      .single()

    if (error || !data) return { success: false, error: error?.message ?? "Insert failed" }

    // WAVE 153 (lane 153K — 153D outside-lane 5): the deal's required-document checklist version is pinned AT CREATION (never blocks).
    {
      const { pinDealChecklistAtCreation } = await import("@/lib/transactions/closing-compliance")
      const pin = await pinDealChecklistAtCreation(supabase as never, { brokerageId: input.brokerageId, transactionId: data.id })
      if (pin.error) console.warn(`[createManualTransaction] deal ${data.id}: checklist version not pinned at creation (the first closing check pins it) — ${pin.error}`)
    }

    // Write initial timeline entry
    await sentinelWrite(supabase, supabase.from("transaction_timeline").insert({
      transaction_id: data.id,
      brokerage_id:   input.brokerageId,
      activity_type:  "transaction_created",
      description:    "Transaction created manually",
      performed_by:   input.agentId,
      created_at:     new Date().toISOString(),
    }), { table: "transaction_timeline", flow: "transaction_created_timeline", brokerageId: input.brokerageId, reason: "timeline echo after the transaction row landed (checked above)" })

    return { success: true, data: { transactionId: data.id } }
  } catch (e: any) {
    return { success: false, error: e?.message ?? "Unknown error in createManualTransaction" }
  }
}

// ─── loadTransactionWorkspace ─────────────────────────────────────────────────

export async function loadTransactionWorkspace(transactionId: string): Promise<KernelTxResult<{
  transaction: KernelTransaction
  milestones:  unknown[]
  documents:   unknown[]
  participants: unknown[]
  complianceLogs: unknown[]
  commissions: unknown[]
}>> {
  try {
    const supabase = await createServiceClient()
    const [txResult, msResult, docResult, ptResult, clResult, commResult] = await Promise.all([
      supabase.from("transactions").select("*").eq("id", transactionId).maybeSingle(),
      supabase.from("transaction_milestones").select("*").eq("transaction_id", transactionId).order("target_date", { ascending: true, nullsFirst: false }),
      supabase.from("transaction_documents").select("*").eq("transaction_id", transactionId),
      supabase.from("transaction_participants").select("*").eq("transaction_id", transactionId),
      supabase.from("transaction_compliance_log").select("*").eq("transaction_id", transactionId).order("created_at", { ascending: false }),
      supabase.from("transaction_commissions").select("*").eq("transaction_id", transactionId),
    ])
    if (!txResult.data) return { success: false, error: "Transaction not found" }
    return {
      success: true,
      data: {
        transaction:    mapDbToKernelTransaction(txResult.data as DbTransaction),
        milestones:     msResult.data  ?? [],
        documents:      docResult.data ?? [],
        participants:   ptResult.data  ?? [],
        complianceLogs: clResult.data  ?? [],
        commissions:    commResult.data ?? [],
      },
    }
  } catch (e: any) {
    return { success: false, error: e?.message ?? "Unknown error in loadTransactionWorkspace" }
  }
}

// ─── advanceTransactionStage ──────────────────────────────────────────────────
// Thin kernel contract — delegates to TransactionOrchestrator via dynamic import.

export async function advanceTransactionStageCommand(params: {
  transactionId: string
  brokerageId:   string
  userId:        string
  userRole:      string
  targetStage:   string
  reason?:       string
}): Promise<KernelTxResult<{ newStage: string }>> {
  try {
    const { TransactionOrchestrator } = await import("@/lib/transactions/transaction-orchestrator")
    const orchestrator = new TransactionOrchestrator({
      transactionId: params.transactionId,
      brokerageId:   params.brokerageId,
      userId:        params.userId,
      userRole:      params.userRole,
    })
    const result = await orchestrator.advanceToStage(params.targetStage as any, params.reason)
    if (!result.success) return { success: false, error: result.error ?? "Advance blocked", data: undefined }
    return { success: true, data: { newStage: params.targetStage } }
  } catch (e: any) {
    return { success: false, error: e?.message ?? "Unknown error in advanceTransactionStageCommand" }
  }
}

// ─── completeTransactionMilestone ────────────────────────────────────────────

export async function completeTransactionMilestone(params: {
  milestoneId:    string
  transactionId:  string
  brokerageId:    string
  completedBy:    string
  notes?:         string
}): Promise<KernelTxResult<void>> {
  try {
    const supabase = await createServiceClient()
    // TENANT + DEAL PINNED AND COUNTED (wave 146, lane 146Z on lane 146G's Outside-lane 5): on the service client an id-only
    // update completed ANY tenant's milestone and reported success for an id that matched nothing (CLAUDE.md §3). Pinned to
    // the caller's brokerage and deal, a wrong-tenant or wrong-deal id now refuses instead of resolving as done.
    const { data: completed, error } = await supabase
      .from("transaction_milestones")
      .update({
        status:       "completed",
        completed_at: new Date().toISOString(),
        completed_by: params.completedBy,
        notes:        params.notes ?? null,
      })
      .eq("id", params.milestoneId)
      .eq("brokerage_id", params.brokerageId)
      .eq("transaction_id", params.transactionId)
      .select("id")

    if (error) return { success: false, error: error.message }
    if (!completed || completed.length === 0) return { success: false, error: "milestone not found on this deal in this brokerage" }

    await sentinelWrite(supabase, supabase.from("transaction_timeline").insert({
      transaction_id: params.transactionId,
      brokerage_id:   params.brokerageId,
      activity_type:  "milestone_completed",
      description:    "Milestone marked as completed",
      performed_by:   params.completedBy,
      created_at:     new Date().toISOString(),
    }), { table: "transaction_timeline", flow: "milestone_completed_timeline", brokerageId: params.brokerageId, reason: "timeline echo after the milestone update landed (checked above)" })

    return { success: true }
  } catch (e: any) {
    return { success: false, error: e?.message ?? "Unknown error in completeTransactionMilestone" }
  }
}

// ─── setMilestoneClientVisibility ────────────────────────────────────────────

export async function setMilestoneClientVisibilityCommand(params: {
  milestoneId:   string
  transactionId: string
  isVisible:     boolean
}): Promise<KernelTxResult<void>> {
  try {
    const supabase = await createServiceClient()
    const { error } = await supabase
      .from("transaction_milestones")
      .update({ is_client_visible: params.isVisible })
      .eq("id", params.milestoneId)
    if (error) return { success: false, error: error.message }
    return { success: true }
  } catch (e: any) {
    return { success: false, error: e?.message ?? "Unknown error in setMilestoneClientVisibility" }
  }
}

// ─── attachTransactionDocument ────────────────────────────────────────────────

export async function attachTransactionDocument(params: {
  transactionId: string
  brokerageId:   string
  uploadedBy:    string
  docType:       string
  docLabel?:     string
  storageUrl:    string
  notes?:        string
}): Promise<KernelTxResult<{ documentId: string }>> {
  try {
    const supabase = await createServiceClient()
    const { data, error } = await supabase
      .from("transaction_documents")
      .insert({
        transaction_id: params.transactionId,
        brokerage_id:   params.brokerageId,
        uploaded_by:    params.uploadedBy,
        doc_type:       params.docType,
        doc_label:      params.docLabel  ?? null,
        storage_url:    params.storageUrl,
        notes:          params.notes     ?? null,
        status:         "requested",
        uploaded_at:    new Date().toISOString(),
        created_at:     new Date().toISOString(),
      })
      .select("id")
      .single()
    if (error || !data) return { success: false, error: error?.message ?? "Insert failed" }
    return { success: true, data: { documentId: data.id } }
  } catch (e: any) {
    return { success: false, error: e?.message ?? "Unknown error in attachTransactionDocument" }
  }
}

// ─── updateLenderState ───────────────────────────────────────────────────────

export async function updateLenderState(params: {
  transactionId:           string
  brokerageId:             string
  lenderName?:             string
  loanOfficerName?:        string
  loanOfficerEmail?:       string
  loanOfficerPhone?:       string
  loanType?:               string
  loanAmount?:             number
  underwritingStatus?:     string
  appraisalOrderedDate?:   string
  appraisalCompletedDate?: string
  appraisalValue?:         number
  clearToCloseDate?:       string
  notes?:                  string
}): Promise<KernelTxResult<void>> {
  try {
    const supabase = await createServiceClient()
    const { data: existing } = await supabase
      .from("transaction_lenders")
      .select("id")
      .eq("transaction_id", params.transactionId)
      .maybeSingle()

    const payload: Record<string, unknown> = {
      transaction_id:           params.transactionId,
      brokerage_id:             params.brokerageId,
      lender_name:              params.lenderName            ?? null,
      loan_officer_name:        params.loanOfficerName       ?? null,
      loan_officer_email:       params.loanOfficerEmail      ?? null,
      loan_officer_phone:       params.loanOfficerPhone      ?? null,
      loan_type:                params.loanType              ?? null,
      loan_amount:              params.loanAmount            ?? null,
      underwriting_status:      params.underwritingStatus    ?? null,
      appraisal_ordered_date:   params.appraisalOrderedDate  ?? null,
      appraisal_completed_date: params.appraisalCompletedDate ?? null,
      appraisal_value:          params.appraisalValue        ?? null,
      clear_to_close_date:      params.clearToCloseDate      ?? null,
      notes:                    params.notes                 ?? null,
      updated_at:               new Date().toISOString(),
    }

    // (Was a reassigned `;({ error: err } = await …)` — read, but in a shape no
    // census could see. Same behaviour, one binding per write.)
    if (existing?.id) {
      const { error: lenderUpdErr } = await supabase
        .from("transaction_lenders")
        .update(payload)
        .eq("id", existing.id)
      if (lenderUpdErr) return { success: false, error: lenderUpdErr.message }
    } else {
      const { error: lenderInsErr } = await supabase
        .from("transaction_lenders")
        .insert({ ...payload, created_at: new Date().toISOString() })
      if (lenderInsErr) return { success: false, error: lenderInsErr.message }
    }

    return { success: true }
  } catch (e: any) {
    return { success: false, error: e?.message ?? "Unknown error in updateLenderState" }
  }
}

// ─── updateVendorState ───────────────────────────────────────────────────────

export async function updateVendorState(params: {
  transactionId: string
  brokerageId:   string
  serviceType:   string
  vendorName:    string
  vendorEmail?:  string
  vendorPhone?:  string
  status?:       string
  scheduledDate?: string
  cost?:         number
  notes?:        string
}): Promise<KernelTxResult<{ serviceId: string }>> {
  try {
    const supabase = await createServiceClient()
    const { data, error } = await supabase
      .from("transaction_vendor_services")
      .insert({
        transaction_id: params.transactionId,
        brokerage_id:   params.brokerageId,
        service_type:   params.serviceType,
        vendor_name:    params.vendorName,
        vendor_email:   params.vendorEmail   ?? null,
        vendor_phone:   params.vendorPhone   ?? null,
        // transaction_vendor_services.status CHECK has no "pending" (the procurement ladder is quote_requested →
        // pending_approval → approved → ordered → scheduled → in_progress → completed); the default refused the whole
        // insert (wave 152, 152K — row 45 census). A recorded vendor with a date is scheduled, otherwise ordered.
        status:         params.status        ?? (params.scheduledDate ? "scheduled" : "ordered"),
        scheduled_date: params.scheduledDate ?? null,
        cost:           params.cost          ?? null,
        notes:          params.notes         ?? null,
        created_at:     new Date().toISOString(),
        updated_at:     new Date().toISOString(),
      })
      .select("id")
      .single()
    if (error || !data) return { success: false, error: error?.message ?? "Insert failed" }
    return { success: true, data: { serviceId: data.id } }
  } catch (e: any) {
    return { success: false, error: e?.message ?? "Unknown error in updateVendorState" }
  }
}

// ─── closeTransactionCommand ──────────────────────────────────────────────────

export async function closeTransactionCommand(params: {
  transactionId: string
  brokerageId:   string
  agentId:       string
  reason?:       string
}): Promise<KernelTxResult<{ commission: CloseCommissionOutcome | null }>> {
  try {
    const supabase = await createServiceClient()

    // IDENTITY CLASS (m343). params.agentId is a USERS id — it is passed as
    // agentUserId/actorUserId elsewhere in this command and used to look up
    // agents by user_id. But activities, agent_commission_profiles and
    // commission_calculations ALL FK AGENTS, so those writes were foreign-key
    // violations. This command already resolved the agents row further down for
    // lifetime touchpoints and used it only there — the seventh instance in this
    // codebase of the class being resolved correctly in one spot and ignored in
    // the next. Resolved ONCE, at the top, for every agents-class write below.
    const agentRecordId = await resolveUserIdToAgentRecord(params.agentId, params.brokerageId)
    const today = new Date().toISOString().slice(0, 10)
    const nowIso = new Date().toISOString()

    // Capture related entities BEFORE the close so we can propagate state
    const { data: txBefore, error: txBeforeError } = await supabase
      .from("transactions")
      .select("listing_id, buyer_contact_id, seller_contact_id, contact_id, deal_type, property_address, stage")
      .eq("id", params.transactionId)
      .eq("brokerage_id", params.brokerageId)
      .maybeSingle()
    if (txBeforeError) return { success: false, error: `Could not read the transaction before closing it: ${txBeforeError.message}` }
    if (!txBefore) return { success: false, error: "Transaction not found in this brokerage — nothing was closed" }

    // THE VERIFIED CLOSE IS GATED AT ITS AUTHORITATIVE WRITE (wave 144, lane 144B outside-lane item 1, applied by
    // lane 144I — owner ruling 19: "every promotion is guarded at its authoritative WRITE, not only in the UI").
    // This door (the "Close Transaction" button) used to close a deal from ANY stage with no closing compliance,
    // CDA or milestone check, and the review ask, lifetime conversion and commission finalization below then
    // followed an UNVERIFIED close. The gate is THE stage machine's (lib/transactions/stage-progression.ts
    // canAdvanceStage — transition order, contract date, closing compliance, CDA only where the brokerage uses
    // one, critical milestones); never a second copy of its rules here.
    // Re-closing an already-CLOSED deal is idempotent: success, and nothing below runs twice (the 142K re-run
    // second-hold finding).
    const stageBefore = (txBefore as { stage?: string | null }).stage ?? null
    if (stageBefore === "CLOSED") return { success: true }
    // An unknown / missing stage cannot be judged by the stage machine — refuse rather than close (fail closed).
    if (!stageBefore || !Object.prototype.hasOwnProperty.call(STAGE_TRANSITIONS, stageBefore)) {
      return { success: false, error: `Closing blocked: the transaction's stage (${stageBefore ?? "none"}) is not a stage the closing gate can judge` }
    }
    const { canAdvanceStage } = await import("@/lib/transactions/stage-progression")
    const closeGate = await canAdvanceStage(params.transactionId, stageBefore as TransactionStage, "CLOSED", params.brokerageId)
    if (!closeGate.allowed) return { success: false, error: `Closing blocked: ${closeGate.blockers.join("; ")}` }

    const { data: closedRows, error } = await supabase
      .from("transactions")
      .update({
        status:     "closed",
        stage:      "CLOSED",
        close_date: today,
        updated_at: nowIso,
      })
      .eq("id", params.transactionId)
      .eq("brokerage_id", params.brokerageId)
      .select("id")

    if (error) return { success: false, error: error.message }
    // A tenant-pinned UPDATE that matches nothing RESOLVES with no error (CLAUDE.md §3) — count it, or a
    // wrong-tenant / already-gone deal reports a close that never happened (the 142J finding).
    if (!closedRows || closedRows.length === 0) return { success: false, error: "No transaction was closed — 0 rows matched this transaction in this brokerage" }
    // THE ACTUAL CLOSING DAY (wave 148, lane 148I — owner ruling 21, m927) — beside the effective close_date; a separate
    // best-effort write so a database without m927 still closes the deal (logged).
    {
      const { recordActualClosing } = await import("@/lib/transactions/closing-dates")
      const stamped = await recordActualClosing(supabase, { brokerageId: params.brokerageId, transactionId: params.transactionId, closedOn: today, source: "close_command" })
      if (!stamped.ok) console.warn(`[closeTransactionCommand] actual closing day not stamped for ${params.transactionId}: ${stamped.error}`)
    }

    // Timeline + lifecycle_event + per-contact activity rows
    // (activity rows are what the CRM contact Activity tab reads — the
    // transaction_timeline rows alone never surface there.)
    const activityWrites: any[] = []
    if (txBefore?.buyer_contact_id) {
      activityWrites.push(
        (async () => {
          const { error: closedActivityError } = await supabase.from("activities").insert({
            brokerage_id:   params.brokerageId,
            agent_id:       agentRecordId,
            contact_id:     txBefore.buyer_contact_id,
            transaction_id: params.transactionId,
            activity_type:  "transaction_closed",
            title:          "Transaction Closed",
            description:    params.reason ? `Transaction closed: ${params.reason}` : "Transaction closed — congratulations!",
            status:         "completed",
            priority:       "high",
            entity_type:    "transaction",
            created_at:     nowIso,
          })
          if (closedActivityError) {
            console.error("[closeTransaction] buyer transaction_closed activity REJECTED — the CRM Activity tab will not show the close:", closedActivityError.message)
          }
        })()
      )
    }
    if (txBefore?.seller_contact_id && txBefore.seller_contact_id !== txBefore.buyer_contact_id) {
      activityWrites.push(
        (async () => {
          const { error: closedActivityError } = await supabase.from("activities").insert({
            brokerage_id:   params.brokerageId,
            agent_id:       agentRecordId,
            contact_id:     txBefore.seller_contact_id,
            transaction_id: params.transactionId,
            activity_type:  "transaction_closed",
            title:          "Transaction Closed",
            description:    params.reason ? `Transaction closed: ${params.reason}` : "Transaction closed — congratulations!",
            status:         "completed",
            priority:       "high",
            entity_type:    "transaction",
            created_at:     nowIso,
          })
          if (closedActivityError) {
            console.error("[closeTransaction] seller transaction_closed activity REJECTED — the CRM Activity tab will not show the close:", closedActivityError.message)
          }
        })()
      )
    }

    // Both echo rows RESOLVE their refusals (§3); the close itself already landed,
    // so each is declared allowed-to-fail and a loss is ledgered (service client).
    await Promise.all([
      sentinelWrite(supabase, supabase.from("transaction_timeline").insert({
        transaction_id: params.transactionId,
        brokerage_id:   params.brokerageId,
        activity_type:  "transaction_closed",
        description:    params.reason ? `Transaction closed: ${params.reason}` : "Transaction closed",
        performed_by:   params.agentId,
        created_at:     nowIso,
      }), { table: "transaction_timeline", flow: "transaction_closed_timeline", brokerageId: params.brokerageId, reason: "timeline echo after the close landed" }),
      sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
        brokerageId:  params.brokerageId,
        entityType:   "transaction",
        entityId:     params.transactionId,
        event:    KernelEvent.TRANSACTION_CLOSED,
        actorUserId: params.agentId,
        // Must match the metadata handed to the skipInsert emitKernelEvent call
        // below: that call fans out with { reason, close_date } in memory, but
        // THIS is the row a later reader (the portal-stream-projector cron)
        // re-reads from the table. Without it here the persisted audit row
        // carried metadata: null forever — a one-sided wire of the same shape
        // this sweep was named for (rich payload in-process, empty on disk).
        metadata:      { reason: params.reason ?? null, close_date: today },
        createdAt:    nowIso,
        auditOnly: true,
      }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "transaction_closed_event_row", brokerageId: params.brokerageId, reason: "the persisted TRANSACTION_CLOSED row the portal projector re-reads; fan-out below runs regardless" }),
      ...activityWrites,
    ])

    // Kernel fan-out — fires staff notifications, auto-enrolls both
    // contacts (buyer + seller) into any campaign_sequence with
    // trigger_event='transaction_closed' (e.g. the seeded "Lifetime
    // onboard" drip), and writes transparency_updates per contact so
    // the seller AND buyer portals show "Closed!" + "Welcome to your
    // lifetime portal" cards immediately.
    try {
      // Row already written in the Promise.all above → skipInsert (fan-out only).
      const { emitKernelEvent } = await import("./emit")
      await emitKernelEvent({
        event:           KernelEvent.TRANSACTION_CLOSED,
        brokerageId:     params.brokerageId,
        entityType:      "transaction",
        entityId:        params.transactionId,
        transactionId:   params.transactionId,
        listingId:       txBefore?.listing_id ?? undefined,
        buyerContactId:  txBefore?.buyer_contact_id ?? undefined,
        sellerContactId: txBefore?.seller_contact_id ?? undefined,
        agentUserId:     params.agentId,
        metadata:        { reason: params.reason ?? null, close_date: today },
        skipInsert:      true,
      })
    } catch (e) {
      console.error("[closeTransactionCommand] emitKernelEvent failed", e)
    }

    // KernelEvent.DEAL_CLOSED — CLAUDE.md §1/§2 (BUILD the missing half, lane Z1 2026-09-08
    // hunt 2): the live database (hrvaqgvukzxfskkcrwbt) carries active notification_rules rows
    // on trigger_event='deal_closed' (a brokerage genuinely asked to be notified on this exact
    // spelling), but nothing anywhere emitted KernelEvent.DEAL_CLOSED — only the newer, differently
    // -spelled TRANSACTION_CLOSED above, which those rules don't match (notification-engine.ts
    // compares trigger_event to the event string exactly). Both are canonical KernelEvent members
    // (DEAL_CLOSED predates the Layer-6 transaction-orchestration TRANSACTION_CLOSED) so rather than
    // pick one spelling and orphan the configured rule, this IS the same real-world moment for a
    // closing transaction — emit both. Best-effort / non-blocking: the close already succeeded.
    try {
      const { emitKernelEvent } = await import("./emit")
      await emitKernelEvent({
        event:           KernelEvent.DEAL_CLOSED,
        brokerageId:     params.brokerageId,
        entityType:      "transaction",
        entityId:        params.transactionId,
        transactionId:   params.transactionId,
        listingId:       txBefore?.listing_id ?? undefined,
        buyerContactId:  txBefore?.buyer_contact_id ?? undefined,
        sellerContactId: txBefore?.seller_contact_id ?? undefined,
        agentUserId:     params.agentId,
        metadata:        { reason: params.reason ?? null, close_date: today },
      })
    } catch (e) {
      console.error("[closeTransactionCommand] emitKernelEvent(DEAL_CLOSED) failed (non-blocking)", e)
    }

    // NEGATIVE INTELLIGENCE (wave 100, lane 100B): the property SOLD — a seller lead still being
    // prospected at this address is a property_sold dead end (lib/kernel/ai-isa.ts). Best-effort:
    // the close already landed; a miss is logged, never thrown.
    try {
      const { recordPropertySoldForClosedAddress } = await import("@/lib/kernel/ai-isa")
      const sold = await recordPropertySoldForClosedAddress(supabase, {
        brokerageId: params.brokerageId,
        address: (txBefore as { property_address?: string | null } | null)?.property_address ?? null,
        transactionId: params.transactionId,
      })
      if (sold.errors.length) console.warn("[closeTransactionCommand] property_sold dead end not fully recorded:", sold.errors.join("; "))
    } catch (e) {
      console.error("[closeTransactionCommand] property_sold dead-end writer failed (non-blocking)", e)
    }

    // RELATIONSHIP GRAPH (wave 102, lane 102B): the close PROVES four edges — buyer bought_from
    // seller, seller sold_to buyer, buyer owns the home, seller previously_owned it
    // (lib/kernel/relationship-graph.ts planTransactionCloseEdges). Derived here at the survivor
    // writer, never by a second pipeline. Best-effort: the close already landed; a lost edge is
    // ledgered on the same sentinel ledger the other post-close echoes use.
    try {
      const { deriveTransactionCloseEdges, resolveCoBuyerContactIds } = await import("@/lib/kernel/relationship-graph")
      // 102F — the OTHER buyer-side contacts (the row's client on a buyer deal, buyer/co_buyer
      // roster rows whose email is a contact) become co_buyer edges at the same close.
      const coBuyers = await resolveCoBuyerContactIds(supabase, { brokerageId: params.brokerageId, transactionId: params.transactionId, tx: txBefore ?? {} })
      if (coBuyers.errors.length > 0) console.warn("[closeTransactionCommand] co-buyer resolution partial:", coBuyers.errors.join("; "))
      const edges = await deriveTransactionCloseEdges(supabase, {
        brokerageId:     params.brokerageId,
        transactionId:   params.transactionId,
        buyerContactId:  txBefore?.buyer_contact_id ?? null,
        sellerContactId: txBefore?.seller_contact_id ?? null,
        listingId:       txBefore?.listing_id ?? null,
        coBuyerContactIds: coBuyers.ids,
        closeDate:       today,
        actorUserId:     params.agentId,
      })
      if (edges.errors.length > 0) {
        const { recordBestEffortLoss } = await import("@/lib/kernel/write-sentinel")
        await recordBestEffortLoss(supabase, { table: "relationship_edges", flow: "transaction_close_relationship_edges", brokerageId: params.brokerageId, reason: edges.degraded ? "relationship_edges unreachable — edges derived once it is" : "relationship edges after the close landed" }, edges.errors.join("; "), null)
      }
    } catch (e) {
      console.error("[closeTransactionCommand] relationship edge derivation failed (non-blocking)", e)
    }

    // ── Propagate close to related entities ────────────────────────────────
    // 1. Listing → CLOSED on its lifecycle stage machine + status='closed'
    //    (closes the loop: prior to this fix the listing stayed UNDER_CONTRACT
    //     forever even after the transaction closed)
    if (txBefore?.listing_id) {
      try {
        const { transitionLifecycle } = await import("@/lib/kernel/lifecycle")
        await transitionLifecycle({
          brokerageId: params.brokerageId,
          entityType:  "listing_stage_machine",
          entityId:    txBefore.listing_id,
          fromState:   "UNDER_CONTRACT",
          toState:     "CLOSED",
          actorUserId: params.agentId,
          eventType:   "TRANSACTION_CLOSED",
          metadata:    { transaction_id: params.transactionId },
        })
      } catch {}
      await sentinelWrite(supabase, supabase
        .from("listings")
        .update({ status: "sold", updated_at: nowIso })
        .eq("id", txBefore.listing_id), { table: "listings", flow: "listing_sold_on_close", brokerageId: params.brokerageId, reason: "listing status mirror on close; the transaction close already landed" })
    }

    // 2 + 4. Buyer + seller contacts → lifetime_customer, and their post-close touchpoint schedule.
    //    (Lifetime Customers retention surface depends on this conversion; prior to the wave-27 fix
    //     only the listing-close path converted the seller, and the transaction-close path converted
    //     neither party.) WAVE 142 (lane 142C; owner: "Lifetime conversion after verified closing +
    //     complete records; CLOSED / PAYOUT PENDING until payout verified where rules require; no
    //     duplicate conversions"): the inline contact write that stood here (BOTH columns, error READ)
    //     and the touchpoint schedule that stood at step 4 MOVED to the ONE writer
    //     lib/kernel/lifetime-conversion.ts promoteDealContactsToLifetime, which the payout path
    //     (lib/kernel/financial.ts markCommissionPaid → releaseLifetimeConversionOnPayout) shares, so a
    //     tenant that holds conversion until the agent is paid converts ONCE, there, never twice. The
    //     close itself is the verified closing (the gates above), its records the ones this command
    //     requires; the tenant's policy (brokerage_settings.settings.lifetime_conversion) decides
    //     convert-now vs hold. Not failed over: the transaction really did close and unwinding it over
    //     a downstream promotion would be the larger harm — every refusal is logged by name.
    const lifetimeContactIds: string[] = []
    if (txBefore?.buyer_contact_id)  lifetimeContactIds.push(txBefore.buyer_contact_id)
    if (txBefore?.seller_contact_id) lifetimeContactIds.push(txBefore.seller_contact_id)
    if (lifetimeContactIds.length > 0) {
      try {
        const { readLifetimeConversionPolicy, lifetimeConversionVerdict, promoteDealContactsToLifetime, holdLifetimeConversionPendingPayout } = await import("@/lib/kernel/lifetime-conversion")
        const policy = await readLifetimeConversionPolicy(supabase, params.brokerageId)
        const verdict = lifetimeConversionVerdict({ closed: true, requiredRecordsComplete: true, payoutVerified: false, requirePayoutVerified: policy.requirePayoutVerified })
        if (verdict.action === "convert") {
          const promotion = await promoteDealContactsToLifetime(supabase, {
            brokerageId: params.brokerageId, transactionId: params.transactionId, contactIds: lifetimeContactIds,
            agentRecordId, closeDate: today, nowIso,
          })
          for (const e of promotion.errors) console.error(`[transactions] lifetime conversion at close: ${e}`)
        } else {
          const hold = await holdLifetimeConversionPendingPayout(supabase, { brokerageId: params.brokerageId, transactionId: params.transactionId, contactIds: lifetimeContactIds, agentRecordId, nowIso })
          if (hold.error) console.error(`[transactions] lifetime conversion HOLD (${verdict.label}) not recorded: ${hold.error}`)
        }
      } catch (e) {
        console.error("[transactions] lifetime conversion step failed:", e instanceof Error ? e.message : String(e))
      }
    }

    // 3. Commission at close — THE SAME at-close sequence the gated door runs (lib/transactions/stage-progression.ts advanceStage
    //    → CLOSED): the ONE engine's FINAL calculation (it prices from the agreement in force or refuses by name — it never
    //    presumes a rate over an executed agreement), the deal stamp, then finalizeCommissionAtClose, which RECONCILES the close
    //    (wave 159, lane Y3 — owner addendum 2026-12-09 §2A, G159-N08). WAS: a PREVIEW recalculation inside `try {} catch {}`
    //    whose result was never read, and `{ success: true }` — so a deal closed by this button recorded no payable at all and
    //    nobody was told: the silent CLOSED-success. Now every refusal is read and logged by name, and the close reports its
    //    commission verdict (CLOSED — PAYOUT REVIEW, with the findings in words) to its caller. The deal really did close (the
    //    gate above verified it); a commission exception does not unwind it — it freezes the payout and tells the people who
    //    resolve it (the reconciler's task + alerts).
    let commissionAtClose: CloseCommissionOutcome | null = null
    try {
      const { calculateCommission } = await import("@/lib/commission/engine")
      const priced = await calculateCommission({ transactionId: params.transactionId, brokerageId: params.brokerageId, calculationMode: "final", triggeredBy: params.agentId })
      if (!priced?.success) console.error(`[transactions] final commission calculation at close refused for ${params.transactionId}: ${(priced as { error?: string } | undefined)?.error ?? "no result"}`)
    } catch (e) {
      console.error(`[transactions] final commission calculation at close threw for ${params.transactionId}: ${e instanceof Error ? e.message : String(e)}`)
    }
    try {
      const stamped = await recalculateCommissionStateCommand({
        transactionId: params.transactionId,
        brokerageId:   params.brokerageId,
        agentId:       params.agentId,
      })
      if (!stamped.success) console.error(`[transactions] commission stamp at close not written for ${params.transactionId}: ${stamped.error ?? "unknown"}`)
    } catch (e) {
      console.error(`[transactions] commission stamp at close threw for ${params.transactionId}: ${e instanceof Error ? e.message : String(e)}`)
    }
    try {
      const { finalizeCommissionAtClose } = await import("@/lib/commission/reconcile-tracking")
      const fin = await finalizeCommissionAtClose(supabase, { transactionId: params.transactionId, brokerageId: params.brokerageId, actorUserId: params.agentId })
      const rec = (fin as { reconciliation?: CloseCommissionOutcome | null } | undefined)?.reconciliation ?? null
      commissionAtClose = rec
        ? { state: rec.state, label: rec.label, findings: rec.findings, frozen: rec.frozen, listedForFinanceReview: rec.listedForFinanceReview === true, message: rec.message ?? UNRECONCILED_CLOSE.message }
        : UNRECONCILED_CLOSE
    } catch (e) {
      console.error(`[transactions] commission reconciliation at close threw for ${params.transactionId}: ${e instanceof Error ? e.message : String(e)}`)
      commissionAtClose = UNRECONCILED_CLOSE
    }

    // 4. TOMBSTONE (wave 142, lane 142C): the lifetime-customer touchpoint schedule (3-day, 30-day,
    //    6-month, anniversary, 18-month referral ask) that stood here moved to the survivor
    //    lib/kernel/lifetime-conversion.ts promoteDealContactsToLifetime (POST_CLOSE_TOUCHPOINTS), written
    //    ONCE per transaction (an existing schedule for related_transaction_id is the guard) by step 2
    //    above or by the payout release — never twice.

    // 5. Closing-gift task for the agent — surfaces in their inbox as a
    //    high-priority next-action so they don't forget to send a gift.
    //    Recommendation engine (aiRecommendGift) runs when the agent opens
    //    the task; we just need to plant the prompt here.
    //    MERGED HERE (wave 150, lane 150Z — lane 150SZ Outside-lane 3, orphan doctrine §1.1): the at-most-once check the
    //    deleted duplicate lib/transactions/gift-order-trigger.ts checkAndTriggerGiftOrder carried ("gift already
    //    ordered" → no second task) — a re-run close never plants a second gift task for the same client. Its other parts
    //    were NOT merged: the conditional-approval milestone trigger with a fixed 7-day due date is a fixed timetable the
    //    owner's rulings forbid (the close is the moment; timing is the person's), and it had 0 live callers.
    try {
      for (const contactId of lifetimeContactIds) {
        const { data: priorGift, error: priorGiftErr } = await supabase.from("activities").select("id")
          .eq("brokerage_id", params.brokerageId).eq("transaction_id", params.transactionId).eq("contact_id", contactId)
          .eq("activity_type", "closing_gift_due").limit(1)
        if (priorGiftErr) { console.error("[transactions] closing-gift task check refused — not planted twice blind:", priorGiftErr.message); continue }
        if ((priorGift ?? []).length > 0) continue
        await sentinelWrite(
          supabase,
          supabase.from("activities").insert({
            brokerage_id:   params.brokerageId,
            agent_id:       agentRecordId,
            contact_id:     contactId,
            transaction_id: params.transactionId,
            activity_type:  "closing_gift_due",
            title:          "Send closing gift",
            description:    "Pick a gift from the marketplace or generate an AI recommendation. Suggested timing: within 7 days of close.",
            status:         "pending",
            priority:       "high",
            entity_type:    "contact",
            scheduled_at:   new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
            created_at:     nowIso,
          }),
          {
            table: "activities",
            flow: "transaction_close_gift_reminder_task",
            brokerageId: params.brokerageId,
            reason:
              "the transaction is already CLOSED and error-checked above; a gift-reminder task is a nudge, and one missing nudge must not report a completed closing as failed",
          },
        )
      }
    } catch {}

    // 6. TOMBSTONE (wave 143, lane 143E): "Schedule review request post-close (J8.1)" — an inline INSERT of a `scheduled`
    //    review_requests row for the BUYER only (never the seller, no platform, no link). It was one of five writers of
    //    that table on the close path, and because the review-request-on-close cron skipped any contact that already had
    //    a row, this one made the cron skip the client: the autonomous "a review is always asked at closing" ask never
    //    went out. SURVIVOR: lib/reputation/review-ask.ts askForReviewAtClose, which the review-request-on-close cron
    //    runs for every verified closing (status closed | funded) once the tenant's review_request_delay_days has
    //    elapsed — it asks the agent's client(s) (seller side → seller, buyer side → buyer, dual → both), once, on one
    //    platform with a real link, screened for incentive / gating, through dispatchEmail / dispatchSms.

    return { success: true, data: { commission: commissionAtClose } }
  } catch (e: any) {
    return { success: false, error: e?.message ?? "Unknown error in closeTransactionCommand" }
  }
}

/** What a close reports about its commission (wave 159, lane Y3): the reconciler's verdict in words — never an amount. */
interface CloseCommissionOutcome {
  state: string
  label: string
  findings: string[]
  frozen: boolean
  /** Wave 159 round Z, lane ZA2 (P6 / Z20 / RA12): the exception is in finance's payout review on this same request. */
  listedForFinanceReview: boolean
  /** Wave 159 round Z, lane ZA2: the close-result message the close button shows (lib/commission/reconcile-tracking.ts). */
  message: string
}

/** The close whose commission could not be reconciled at all: held, and NOT claimed to be in finance's queue (nobody confirmed it). */
const UNRECONCILED_CLOSE: CloseCommissionOutcome = {
  state: "UNRECONCILED", label: "CLOSED — PAYOUT REVIEW", frozen: true, listedForFinanceReview: false,
  findings: ["The commission at this close could not be reconciled — finance must confirm it before any payout."],
  message: "Transaction closed — CLOSED — PAYOUT REVIEW. The commission at this close could not be reconciled, and it could not be confirmed in finance's payout review — tell the brokerage's finance admin. Every payout on this deal is held. No commission amount was filled in.",
}

// ─── reopenTransactionCommand ─────────────────────────────────────────────────

export async function reopenTransactionCommand(params: {
  transactionId:        string
  brokerageId:          string
  requestingUserId:     string
  requestingUserRole:   string
  reason:               string
}): Promise<KernelTxResult<void>> {
  if (!["broker", "admin"].includes(params.requestingUserRole)) {
    return { success: false, error: "Only brokers and admins can reopen transactions." }
  }
  try {
    const supabase = await createServiceClient()
    const { error } = await supabase
      .from("transactions")
      .update({
        status:     "active",
        stage:      "CLOSING_PREP",
        updated_at: new Date().toISOString(),
      })
      .eq("id", params.transactionId)
      .eq("brokerage_id", params.brokerageId)

    if (error) return { success: false, error: error.message }

    await sentinelWrite(supabase, supabase.from("transaction_timeline").insert({
      transaction_id: params.transactionId,
      brokerage_id:   params.brokerageId,
      activity_type:  "transaction_reopened",
      description:    `Transaction reopened by ${params.requestingUserRole}: ${params.reason}`,
      performed_by:   params.requestingUserId,
      metadata:       { reason: params.reason, role: params.requestingUserRole } as any,
      created_at:     new Date().toISOString(),
    }), { table: "transaction_timeline", flow: "transaction_reopened_timeline", brokerageId: params.brokerageId, reason: "timeline echo after the reopen landed (checked above)" })

    await sentinelWrite(supabase, supabase.from("audit_log").insert({
      entity_type: "transaction",
      entity_id:   params.transactionId,
      action:      "reopen",
      user_id:     params.requestingUserId,
      before:      { status: "closed", stage: "CLOSED" } as any,
      after:       { status: "active", stage: "CLOSING_PREP" } as any,
      created_at:  new Date().toISOString(),
    }), { table: "audit_log", flow: "transaction_reopen_audit", brokerageId: params.brokerageId, reason: "audit echo of a reopen already written to the transaction timeline above" })

    return { success: true }
  } catch (e: any) {
    return { success: false, error: e?.message ?? "Unknown error in reopenTransactionCommand" }
  }
}

// ─── recalculateCommissionStateCommand ───────────────────────────────────────

export async function recalculateCommissionStateCommand(params: {
  transactionId: string
  brokerageId:   string
  agentId:       string
}): Promise<KernelTxResult<{ grossCommission: number; agentNet: number; brokerageNet: number }>> {
  try {
    const supabase = await createServiceClient()

    // IDENTITY CLASS (m343). params.agentId is a USERS id — it is passed as
    // agentUserId/actorUserId elsewhere in this command and used to look up
    // agents by user_id. But activities, agent_commission_profiles and
    // commission_calculations ALL FK AGENTS, so those writes were foreign-key
    // violations. This command already resolved the agents row further down for
    // lifetime touchpoints and used it only there — the seventh instance in this
    // codebase of the class being resolved correctly in one spot and ignored in
    // the next. Resolved ONCE, at the top, for every agents-class write below.
    const agentRecordId = await resolveUserIdToAgentRecord(params.agentId, params.brokerageId)

    // TOMBSTONE (wave 144, lane 144D — LAW 2 "one canonical path"; owner ruling 9 "deterministic engine calculates"):
    // the SECOND commission calculator that stood here is GONE. It priced the deal on today's live profile (never the
    // agreement in force on the deal's date), INVENTED terms when none existed (an 80 % split, a 3 % gross — and fell back to
    // the agent's split_percent AS the gross rate, the exact defect lib/brokerage/get-default-commission-structure.ts names and
    // fixed), read the legacy royalty_percent as a percent of gross though its units are unrecorded, ignored concessions,
    // referrals, the cap, team splits and revenue share, and wrote a commission_calculations row whose total_commission
    // disagreed with the engine's (lib/kernel/economic-graph.ts reads that table for its conservation check). Nothing in it
    // was missing from the survivor. SURVIVOR: lib/commission/engine.ts calculateCommission — run here in PREVIEW (it posts
    // nothing); the stamp below carries the engine's numbers, or nothing at all when the engine refuses.
    const { data: tx, error: txErr } = await supabase
      .from("transactions")
      .select("id, agent_id")
      .eq("id", params.transactionId)
      .eq("brokerage_id", params.brokerageId)
      .maybeSingle()
    if (txErr) return { success: false, error: `Transaction read refused: ${txErr.message}` }
    if (!tx) return { success: false, error: "Transaction not found" }
    // The stamp is the DEAL AGENT's (agents-class, the engine's own agent — transactions.agent_id), never the closing
    // user's: a broker or coordinator who closes a deal must not be stamped as the agent paid on it (ledger-sync matches
    // agent_commissions.agent_id — the engine's agent — against recipient_id).
    const dealAgentId = ((tx as { agent_id?: string | null }).agent_id ?? null) || agentRecordId

    const { calculateCommission } = await import("@/lib/commission/engine")
    const priced = await calculateCommission({
      transactionId: params.transactionId,
      brokerageId: params.brokerageId,
      calculationMode: "preview",
      triggeredBy: params.agentId,
    })
    if (!priced.success) {
      return { success: false, error: `The commission engine could not price this deal, so no commission stamp was written: ${priced.error ?? "unknown"}` }
    }
    const grossCommission  = priced.gross_commission
    const agentNet         = priced.net_to_agent
    const brokerageNet     = priced.net_to_brokerage
    // The stamp's rate is the agent's EFFECTIVE share of the gross of record (after fees, caps, team and referral) — the
    // figure the stamp's amount is, not the agreement's headline split.
    const splitPercent     = grossCommission > 0 ? Math.round((agentNet / grossCommission) * 10000) / 100 : 0

    // Upsert transaction_commissions rows. THIS IS THE DEAL STAMP — the record
    // retention keeps for seven years and the numbers the agent is paid on. The
    // command returned { success: true } with freshly computed grossCommission /
    // agentNet / brokerageNet whatever the write did, so a refusal handed the
    // caller a recalculation that exists only in memory.
    //
    // 🐛 IDENTITY CLASS ON recipient_id — RESOLVED FROM THE READERS, NOT GUESSED.
    // This wrote `params.agentId`, which the m343 note at the top of this command
    // says is a USERS id. `transaction_commissions.recipient_id` has NO foreign
    // key (live pg_constraint on the table carries only tc_transaction_id_fkey
    // and the brokerage FK), so nothing in the database pins the class and no
    // error was ever raised — the wrong id just sat on the seven-year deal stamp.
    // THE READERS SETTLE IT, and they are unanimous that for
    // recipient_type = 'agent' this is an AGENTS id:
    //   · lib/commission/ledger-sync.ts:152 syncStampToAgentLedger matches
    //     `agent_commissions.agent_id` (a live FK → agents(id)) against
    //     stamp.recipient_id;
    //   · lib/commission/ledger-sync.ts:188 syncAgentLedgerToStamp writes back
    //     `.eq("recipient_id", ledger.agent_id)` from that same agents-class
    //     column;
    //   · that file's own header (line 36) states the rule: "recipient_id →
    //     agents(id) in practice, NO FK".
    // agents.id and users.id are DISJOINT (§3), so a users id here matched NO
    // agent_commissions row: every STAMP → PAYABLE sync silently synced 0 rows
    // and the two commission ledgers could never agree — the exact divergence
    // ledger-sync.ts was written to prevent. `agentRecordId` is already resolved
    // at the top of this command through lib/kernel/agent-identity-resolver.ts.
    if (!dealAgentId) {
      return { success: false, error: "No agents record resolves for this deal in this brokerage — the commission stamp was NOT written rather than stamped with an id no reader can match" }
    }
    const { error: stampError } = await supabase.from("transaction_commissions").upsert([
      {
        transaction_id:    params.transactionId,
        brokerage_id:      params.brokerageId,
        recipient_type:    "agent",
        recipient_name:    "Agent",
        recipient_id:      dealAgentId,
        commission_type:   "commission_split",
        rate_percentage:   splitPercent,
        calculated_amount: agentNet,
        status:            "pending",
        updated_at:        new Date().toISOString(),
      },
      {
        transaction_id:    params.transactionId,
        brokerage_id:      params.brokerageId,
        recipient_type:    "brokerage",
        recipient_name:    "Brokerage",
        recipient_id:      params.brokerageId,
        commission_type:   "brokerage_split",
        rate_percentage:   100 - splitPercent,
        calculated_amount: brokerageNet,
        status:            "pending",
        updated_at:        new Date().toISOString(),
      },
    ], { onConflict: "transaction_id,recipient_type" })
    if (stampError) {
      return { success: false, error: `Could not persist the recalculated commission stamp: ${stampError.message}` }
    }

    // TOMBSTONE (wave 144, lane 144D): the commission_calculations insert that stood here is gone — that table is the
    // ENGINE's frozen snapshot of a FINAL calculation (lib/commission/waterfall/11-validate-persist.ts recordCalculationEvidence,
    // with the agreement, concessions, referral and cap it used). A preview re-stamp is not a calculation of record.

    return {
      success: true,
      data: { grossCommission, agentNet, brokerageNet },
    }
  } catch (e: any) {
    return { success: false, error: e?.message ?? "Unknown error in recalculateCommissionStateCommand" }
  }
}

// ─── emitClientFriendlyUpdateCommand ─────────────────────────────────────────

export async function emitClientFriendlyUpdateCommand(params: {
  transactionId: string
  brokerageId:   string
  agentId:       string
  contactId:     string
  updateType:    string
  updateText:    string
  tone?:         string
  sendVia?:      string
}): Promise<KernelTxResult<void>> {
  try {
    const supabase = await createServiceClient()

    // Write to client_friendly_updates (live table)
    const { error } = await supabase.from("client_friendly_updates").insert({
      transaction_id: params.transactionId,
      brokerage_id:   params.brokerageId,
      update_type:    params.updateType,
      update_text:    params.updateText,
      tone:           params.tone    ?? "professional",
      sent_via:       params.sendVia ?? "portal",
      ai_generated:   false,
      created_at:     new Date().toISOString(),
    })

    if (error) return { success: false, error: error.message }

    // Write timeline entry so agent sees the update was sent
    await sentinelWrite(supabase, supabase.from("transaction_timeline").insert({
      transaction_id: params.transactionId,
      brokerage_id:   params.brokerageId,
      activity_type:  "client_update_sent",
      description:    `Client update sent: ${params.updateText.slice(0, 120)}`,
      performed_by:   params.agentId,
      created_at:     new Date().toISOString(),
    }), { table: "transaction_timeline", flow: "client_update_timeline", brokerageId: params.brokerageId, reason: "timeline echo after the client update landed (checked above)" })

    return { success: true }
  } catch (e: any) {
    return { success: false, error: e?.message ?? "Unknown error in emitClientFriendlyUpdateCommand" }
  }
}

// ─── prefillTransactionFormFromRecord ────────────────────────────────────────

export async function prefillTransactionFormFromRecord(transactionId: string): Promise<KernelTxResult<{
  propertyAddress: string | null
  propertyCity:    string | null
  propertyState:   string | null
  propertyZip:     string | null
  dealType:        string | null
  purchasePrice:   number | null
  closeDate:       string | null
  dealName:        string | null
  commissionPct:   number | null
  agentId:         string | null
  contactId:       string | null
}>> {
  try {
    const supabase = await createServiceClient()
    const { data, error } = await supabase
      .from("transactions")
      .select("property_address, property_city, property_state, property_zip, deal_type, purchase_price, close_date, deal_name, commission_percentage, agent_id, contact_id")
      .eq("id", transactionId)
      .maybeSingle()

    if (error || !data) return { success: false, error: error?.message ?? "Transaction not found" }

    return {
      success: true,
      data: {
        propertyAddress: (data as any).property_address  ?? null,
        propertyCity:    (data as any).property_city     ?? null,
        propertyState:   (data as any).property_state    ?? null,
        propertyZip:     (data as any).property_zip      ?? null,
        dealType:        (data as any).deal_type         ?? null,
        purchasePrice:   (data as any).purchase_price    ?? null,
        closeDate:       (data as any).close_date        ?? null,
        dealName:        (data as any).deal_name         ?? null,
        commissionPct:   (data as any).commission_percentage ?? null,
        agentId:         (data as any).agent_id          ?? null,
        contactId:       (data as any).contact_id        ?? null,
      },
    }
  } catch (e: any) {
    return { success: false, error: e?.message ?? "Unknown error in prefillTransactionFormFromRecord" }
  }
}
