import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import {
  CONTRACT_TERM_COLUMNS,
  copyContractTerms,
} from "./contract-terms"
import { createServiceClient } from "@/lib/supabase/service"
// THE ONE DEFINITION of "the executed contract is on file" — imported, never
// re-spelled, so this gate and the transaction-creation gate that now refuses on
// the same fact cannot drift apart (CLAUDE.md §6).
import { offerExecutionPath } from "./offer-execution-state"
import { ensureRequiredMilestones, seedJourneyMilestones } from "./milestone-service"
import { transitionLifecycle } from "@/lib/kernel/lifecycle"
import { populateInitialParticipants } from "./participant-populator"
import { deriveEarnestDueDate, addDaysToDateString, isCalendarDate } from "./earnest-terms"

/**
 * PURE. Derive the three standard contingency DEADLINE DATES that the
 * transaction row carries as first-class columns (inspection_deadline,
 * appraisal_deadline, financing_deadline) plus the closing date.
 *
 * Precedence, per term:
 *   1. contract_date + the offer's contingency-DAY column — TZ-safe UTC day math
 *      off the EXECUTION date, which is what the contract actually says
 *      ("inspection within 10 days of execution").
 *   2. the caller-supplied term, but ONLY when it is a real calendar date.
 *
 * WHY THE ORDER: every caller (submit-to-compliance, seller-offers, the kernel
 * converter) computed these as `Date.now() + days`, i.e. days from the moment
 * the button was clicked. On any deal whose contract date is not today — a
 * backdated execution, an inbound offer processed days later — that silently
 * moved every deadline. Deriving here, from the contract date, fixes the class
 * once for all four accept flows instead of in three separate copies.
 */
export function deriveContractDeadlines(input: {
  contractDate:              string | null | undefined
  inspectionPeriodDays?:     number | null
  appraisalContingencyDays?: number | null
  financingContingencyDays?: number | null
  offerClosingDate?:         string | null
  fallback?: {
    inspectionDeadline?: string
    appraisalDeadline?:  string
    financingDeadline?:  string
    closingDate?:        string
  }
}): {
  inspectionDeadline: string | null
  appraisalDeadline:  string | null
  financingDeadline:  string | null
  closingDate:        string | null
} {
  const base = input.contractDate ? String(input.contractDate).slice(0, 10) : null
  const fromDays = (days: number | null | undefined, fallback: string | undefined): string | null => {
    if (base && isCalendarDate(base) && typeof days === "number" && Number.isFinite(days)) {
      return addDaysToDateString(base, days)
    }
    return isCalendarDate(fallback) ? fallback.slice(0, 10) : null
  }
  const closing = isCalendarDate(input.offerClosingDate)
    ? String(input.offerClosingDate).slice(0, 10)
    : isCalendarDate(input.fallback?.closingDate)
      ? input.fallback!.closingDate!.slice(0, 10)
      : null
  return {
    inspectionDeadline: fromDays(input.inspectionPeriodDays,     input.fallback?.inspectionDeadline),
    appraisalDeadline:  fromDays(input.appraisalContingencyDays, input.fallback?.appraisalDeadline),
    financingDeadline:  fromDays(input.financingContingencyDays, input.fallback?.financingDeadline),
    closingDate:        closing,
  }
}

/**
 * The offer columns the bridge reads. Hoisted OUT of the query chain on purpose:
 * scripts/tenant-scope-guard.ts examines the 500 characters that follow a
 * `.from("<table>")` looking for scoping evidence, and a select list long enough
 * to push `.eq("id", …)` past that window would read as an unscoped query.
 */
const OFFER_BRIDGE_COLUMNS = [
  "id", "agent_id", "contact_id", "listing_id", "offer_price", "closing_date",
  "property_address", "earnest_money", "earnest_money_due_at", "earnest_money_due_days",
  "esign_provider", "provider_envelope_id",
  ...CONTRACT_TERM_COLUMNS,
].join(", ")

/**
 * Canonical "is this offer eligible to become a transaction?" gate. Reads SOURCE-OF-TRUTH
 * fields on the offers row — callers can't fabricate compliance / signature state by
 * passing them as params; the gate refuses if the OFFER itself doesn't show them.
 *
 * Enforces, in order:
 *   1. Offer exists in the brokerage (and not orphaned).
 *   2. No prior transaction (no double-create).
 *   3. Buyer has signed (buyer_signed_at IS NOT NULL).
 *   4. Executed contract on file — either:
 *        (a) buyer-first original offer: seller_response_type='accepted' AND
 *            fully_signed_contract_received_at set, OR
 *        (b) seller-first counter: seller_signed_at AND
 *            fully_signed_contract_received_at set
 *   5. Compliance passed (compliance_passed_at IS NOT NULL).
 *
 * Same gate logic as app/actions/buyer-offer/submit-to-compliance.ts — pulled INTO the
 * bridge so every caller (the submit action, the e-sign webhook, the seller-accept path,
 * the kernel-level converter, and any future agentic caller) inherits identical
 * enforcement. Fail-closed: missing fields = refusal, no exceptions for "trust me" callers.
 */
export interface OfferGateRow {
  id:                                string
  brokerage_id:                      string
  transaction_id:                    string | null
  buyer_signed_at:                   string | null
  seller_signed_at:                  string | null
  seller_response_type:              string | null
  fully_signed_contract_received_at: string | null
  compliance_passed_at:              string | null
}

export interface OfferGateResult {
  allowed: boolean
  reason?: string
  offer?:  OfferGateRow
}

export async function assertOfferReadyForTransaction(params: {
  offerId:     string
  brokerageId: string
}): Promise<OfferGateResult> {
  const supabase = createServiceClient()
  const { data, error } = await supabase
    .from("offers")
    .select("id, brokerage_id, transaction_id, buyer_signed_at, seller_signed_at, seller_response_type, fully_signed_contract_received_at, compliance_passed_at")
    .eq("id", params.offerId)
    .maybeSingle()
  if (error) return { allowed: false, reason: `offer load failed: ${error.message}` }
  if (!data) return { allowed: false, reason: "offer not found" }
  if (data.brokerage_id !== params.brokerageId) {
    return { allowed: false, reason: "offer brokerage mismatch" }
  }
  const o = data as OfferGateRow
  if (o.transaction_id)  return { allowed: false, reason: "transaction already exists for this offer", offer: o }
  if (!o.buyer_signed_at) return { allowed: false, reason: "buyer has not signed yet", offer: o }
  // TOMBSTONE (§1/§6, 2026-09-04): the two-line `executedViaResponse ||
  // executedViaCounter` boolean that stood here was one of THREE copies of the
  // same reading. SURVIVOR: lib/transactions/offer-execution-state.ts —
  // `offerExecutionPath` (the seller half, which also carries the provenance the
  // gate event records) and `isOfferFullyExecuted` (both legs together). The
  // buyer leg stays its OWN refusal one line above, because "the buyer has not
  // signed" and "the executed contract is not on file" are different remedies
  // and this gate's messages are read by a TC.
  if (!offerExecutionPath(o)) {
    return { allowed: false, reason: "executed contract not on file (seller_response_type or seller_signed_at + fully_signed_contract_received_at missing)", offer: o }
  }
  if (!o.compliance_passed_at) {
    return { allowed: false, reason: "compliance has not passed on this offer", offer: o }
  }
  return { allowed: true, offer: o }
}

/**
 * Create transaction from accepted offer
 * Enforces: contract_date + compliance_passed_at + signature-completeness gates
 */
export async function createTransactionFromOffer(params: {
  offerId: string
  brokerageId: string
  contractDate: string
  compliancePassedAt: string
  contractTerms: {
    earnestMoneyDue?: string
    inspectionDeadline?: string
    appraisalDeadline?: string
    financingDeadline?: string
    closingDate?: string
  }
  /** Set by callers that ARE the authoritative gate (submitOfferToCompliance — which
   *  did the brokerage-required-docs audit + packet-completeness scan + stamped
   *  compliance_passed_at all in one atomic call). Default false: re-verify the gate
   *  inside the bridge from the offer row's source-of-truth fields. */
  skipOfferGate?: boolean
  /** Which side WE represent — passed by the caller, which knows it (don't assume in-house/buyer):
   *  the seller accepting an offer ON OUR LISTING is 'seller'; the buyer-offer flows (incl. external/IDX
   *  targets) are 'buyer' (default). deal_type drives compliance REQUIRED-DOC seeding, client persona,
   *  and seller-close logic, so a seller deal mislabeled 'buyer' seeds the wrong docs. 'dual' (we hold
   *  both sides of one deal) needs an explicit signal and is left to the caller. */
  dealType?: "buyer" | "seller" | "dual"; /** wave 159 QZ (lane YD; one line — this file is cited by line): the users.id whose act made the deal, for the LISTING's under-contract event (moveListingUnderContract, end of file); absent = the system's act (NULL actor). Never an agents.id. */ actorUserId?: string
}) {
  const supabase = createServiceClient()

  // Validate caller-supplied params first (no compute wasted on bad calls).
  if (!params.contractDate) {
    throw new Error("[offer-bridge] contract_date required to create transaction")
  }
  if (!params.compliancePassedAt) {
    throw new Error("[offer-bridge] compliance_passed_at required to create transaction")
  }

  // Canonical OFFER-side gate — read source-of-truth fields and refuse if buyer/seller
  // signatures, executed contract, or compliance aren't on the offer. Callers can't
  // fabricate this by passing fake params; the gate looks at the OFFER row.
  if (!params.skipOfferGate) {
    const gate = await assertOfferReadyForTransaction({
      offerId:     params.offerId,
      brokerageId: params.brokerageId,
    })
    if (!gate.allowed) {
      throw new Error(`[offer-bridge] Gate refused transaction creation: ${gate.reason}`)
    }
  }
  
  // Get offer details.
  // NOTE: buyer_agents table does NOT exist — use offer.agent_id directly.
  //       offer.buyer_id does NOT exist — live FK is offer.contact_id.
  // Also pull esign_provider + provider_envelope_id so we can stamp the transaction
  // with the canonical external-provider tracking columns (m106). Without this,
  // sync-from-provider can't pull documents for transactions whose provider isn't
  // Dotloop (which is the only one with a dedicated legacy column).
  // The column list is OFFER_BRIDGE_COLUMNS (above) — it carries every contract
  // TERM as well as the identity and date columns.
  const { data: offer, error: offerError } = await supabase
    .from("offers")
    .select(OFFER_BRIDGE_COLUMNS)
    .eq("id", params.offerId)
    .maybeSingle()

  if (offerError || !offer) {
    throw new Error(`[offer-bridge] Offer not found: ${params.offerId}`)
  }

  // Resolve property address + seller_contact_id from the in-house listing if any. seller_contact_id
  // present == this offer is on OUR listing (the seller side is ours). See deal-type-resolver.ts.
  let resolvedAddress = (offer as any).property_address ?? null
  let sellerContactId: string | null = null
  // The property's state — needed so the required-document checklist applies the
  // state-specific rules (the same resolution submitOfferToCompliance does:
  // in-house → listings.state, outside property → parse it off the address).
  let stateCode: string | null = null
  if ((offer as any).listing_id) {
    const { data: listing } = await supabase
      .from("listings")
      .select("address, city, state, seller_contact_id")
      .eq("id", (offer as any).listing_id)
      .maybeSingle()
    if (listing) {
      if (!resolvedAddress) {
        resolvedAddress = [listing.address, listing.city, listing.state].filter(Boolean).join(", ")
      }
      sellerContactId = (listing as any).seller_contact_id ?? null
      stateCode = ((listing as any).state as string | null) ?? null
    }
  }
  if (!stateCode && resolvedAddress) {
    const m = String(resolvedAddress).match(/,\s*([A-Za-z]{2})\s*\d{5}(?:-\d{4})?\b/)
    stateCode = m ? m[1].toUpperCase() : null
  }

  // Who do WE represent? Ground truth: our-listing (seller side) + whether the BUYER is OUR client (in
  // our buyer pipeline → buyer_stage set; an outside buyer's mail/upload-intake offer has none). 'dual'
  // = our listing + our buyer (covers BOTH two-agent and single-agent dual). Caller dealType overrides.
  // Drives compliance required-doc seeding + persona. Only check the buyer when the listing is ours.
  // REPRESENTATION IS PROVEN, NOT DEFAULTED (wave 93 lane 93D2). contacts.buyer_stage carries a
  // column DEFAULT of 'BUYER_CONTACT_CREATED' (live, 2026-10-01), so "buyer_stage is set" was true
  // for EVERY contact — the seller included — and every outside buyer's offer on our listing was
  // labelled 'dual' (dual agency: wrong disclosures, buyer-side portal cards and touchpoints sent to
  // a buyer another brokerage represents). Proven live in the wave-93c walk (transaction fa61808f
  // came out 'dual' for an uploaded outside offer). The buyer is ours when the buyer ladder has
  // MOVED past the default, or when an ACTIVE buyer-broker agreement names them — the same
  // agreement test lib/kernel/compliance/active-representation.ts:48 and lib/buyer-broker/gate.ts:57 use.
  // The read itself lives in ONE place: lib/transactions/buyer-representation.ts.
  let ourBuyer = false
  if (sellerContactId && (offer as any).contact_id) {
    const { readBuyerRepresentation } = await import("./buyer-representation")
    const rep = await readBuyerRepresentation(supabase as any, { contactId: (offer as any).contact_id, brokerageId: params.brokerageId })
    for (const r of rep.refusals) console.error(`[offer-bridge] offer ${params.offerId}: ${r}`)
    ourBuyer = rep.ours
  }
  const { resolveDealType } = await import("./deal-type-resolver")
  const dealType = params.dealType ?? resolveDealType({ ourListing: !!sellerContactId, ourBuyer })

  // REPRESENTATION-AWARE client linkage. On a 'seller' deal the buyer is an OUTSIDE
  // party (another brokerage represents them) — offer.contact_id is just the intake
  // record we logged for the paperwork. Stamping them as buyer_contact_id/contact_id
  // made every informing rail (portal cards, sequence auto-enrollment, weekly deal
  // notes — all keyed off transactions.buyer_contact_id/contact_id via
  // resolveEventContacts) treat another agent's client as OUR represented buyer:
  // "your offer was accepted!" cards + drip enrollment to someone we don't represent.
  // The client FK on a seller deal is the SELLER; the outside buyer still appears on
  // the deal via transaction_participants (populated from the offer row below).
  const representsBuyer = dealType !== "seller"
  const clientContactId = representsBuyer
    ? ((offer as any).contact_id ?? null)
    : (sellerContactId ?? (offer as any).contact_id ?? null)

  // Create transaction — use contact_id (not buyer_id) and agent_id (not buyer_agents join)
  // deal_name is NOT NULL on transactions; default to property_address (or
  // a synthetic name from offer id if address is somehow missing) so the
  // chain never fails the insert.
  const dealName = resolvedAddress
    ?? `Transaction ${params.offerId.slice(0, 8)}`

  // CONTRACT DATES AS FIRST-CLASS TRANSACTION COLUMNS. Until now the bridge
  // persisted the closing date and the three contingency deadlines ONLY as
  // milestone target_dates — while transactions.close_date, .inspection_deadline,
  // .appraisal_deadline and .financing_deadline (all live columns) stayed NULL
  // forever on every offer-created deal. Six real readers key off those columns
  // (kernel/fire-drills, kernel/team-query, kernel/client-pulse ×2,
  // managers/deliberation, workflow/intelligence/proactive-checks), so the
  // deal-health, client-pulse and fire-drill rails saw a deal with no dates at
  // all. Derived from the CONTRACT date (not "now") — see deriveContractDeadlines.
  const contractDeadlines = deriveContractDeadlines({
    contractDate:              params.contractDate,
    inspectionPeriodDays:      (offer as any).inspection_period_days      as number | null,
    appraisalContingencyDays:  (offer as any).appraisal_contingency_days  as number | null,
    financingContingencyDays:  (offer as any).financing_contingency_days  as number | null,
    offerClosingDate:          (offer as any).closing_date                as string | null,
    fallback: {
      inspectionDeadline: params.contractTerms.inspectionDeadline,
      appraisalDeadline:  params.contractTerms.appraisalDeadline,
      financingDeadline:  params.contractTerms.financingDeadline,
      closingDate:        params.contractTerms.closingDate,
    },
  })
  // THE CONTRACT TERMS THEMSELVES (m387). Copied 1:1 off the offer — same column
  // names on both sides — and spread FIRST in the payload below so that the
  // explicitly named columns after it always win. A term and a deadline are
  // different facts (see CONTRACT_TERM_COLUMNS) and the two name sets are
  // disjoint, so nothing here can overwrite a date the derivation above produced.
  const contractTerms = copyContractTerms(offer as unknown as Record<string, unknown>)

  // ── THE TRANSACTION-CREATION GATE, AND IT IS NOT SKIPPABLE ────────────────
  //
  // Owner's rule: "when the transaction is created it is only created after the
  // compliance is good, all documents are present with full signatures and
  // initials. the required document list is in the settings…"
  //
  // `skipOfferGate` above lets the authoritative caller skip re-reading the
  // OFFER COLUMNS it just stamped. It does NOT and must not skip this: no caller
  // in the tree checked the required-document list AND the per-document
  // signature/initial state before creating a transaction. submitOfferToCompliance
  // audited required-document PRESENCE and walked a packet when one was staged,
  // which is not the same claim as "every required contract in this file carries
  // every party's signature and every party's initials".
  //
  // Fail-closed by construction: assertTransactionCreationAllowed refuses when it
  // cannot read the checklist, the deal file, or the compliance ledger.
  // brokerageId is the caller's session tenant, and the gate re-reads the offer's
  // own brokerage_id and refuses a mismatch.
  const { assertTransactionCreationAllowed } = await import("./transaction-creation-gate")
  // agents.id ≠ users.id (23503) — cross via agents.user_id before asking for an
  // agent-scoped checklist, or the agent scope silently matches nothing.
  let gateAgentUserId: string | null = null
  let gateTeamId: string | null = null
  if ((offer as any).agent_id) {
    const { data: agentRow } = await supabase
      .from("agents").select("user_id").eq("id", (offer as any).agent_id).maybeSingle()
    gateAgentUserId = (agentRow?.user_id as string | null) ?? null
    if (gateAgentUserId) {
      const { data: userRow } = await supabase
        .from("users").select("team_id").eq("id", gateAgentUserId).maybeSingle()
      gateTeamId = (userRow?.team_id as string | null) ?? null
    }
  }
  const creationGate = await assertTransactionCreationAllowed(supabase as any, {
    brokerageId: params.brokerageId,
    offerId:     params.offerId,
    listingId:   (offer as any).listing_id ?? null,
    contactIds:  [(offer as any).contact_id ?? null, sellerContactId],
    agentUserId: gateAgentUserId,
    teamId:      gateTeamId,
    dealType,
    stateCode,
    door:        "offer → transaction",
  })
  if (!creationGate.allowed) {
    throw new Error(`[offer-bridge] Gate refused transaction creation: ${creationGate.reason}`)
  } // wave 156 (156B): the executed-terms review runs INSIDE the creation gate above (its "terms_reviewed" obligation) — see the foot

  const { data: transaction, error: txnError } = await supabase
    .from("transactions")
    .insert({
      ...contractTerms,
      brokerage_id:         params.brokerageId,
      agent_id:             (offer as any).agent_id,
      contact_id:           clientContactId,             // live FK — OUR client (seller on 'seller' deals)
      buyer_contact_id:     representsBuyer ? (offer as any).contact_id : null,  // only when the buyer is OURS
      seller_contact_id:    sellerContactId,             // resolved from listing → enables seller-side close logic
      listing_id:           (offer as any).listing_id ?? null,
      offer_id:             params.offerId,
      deal_name:            dealName,
      property_address:     resolvedAddress,
      // Schema CHECK: deal_type ∈ {buyer, seller, dual}. Auto-resolved from ground truth (above) so
      // seller-side and DUAL deals are labeled correctly — the old blanket 'buyer' seeded the wrong
      // compliance docs + persona for every non-buyer deal.
      deal_type:            dealType,
      purchase_price:       (offer as any).offer_price,
      // Earnest DEPOSIT AMOUNT (a dollar figure) carried onto the transaction as a first-class term,
      // distinct from the earnest DUE DATE (an EMD milestone, seeded below). Owner correction R28:
      // the amount is currency ("Earnest Deposit: $X"), never a date.
      earnest_money:        (offer as any).earnest_money ?? null,
      contract_date:        params.contractDate,
      // The dates the deal now lives by — persisted ON the transaction, not only
      // as milestones. close_date is the canonical closing date every finance /
      // commission / scorecard reader uses; the three deadlines feed the
      // contingency + deal-health rails.
      close_date:           contractDeadlines.closingDate,
      estimated_close_date: contractDeadlines.closingDate,
      inspection_deadline:  contractDeadlines.inspectionDeadline,
      appraisal_deadline:   contractDeadlines.appraisalDeadline,
      financing_deadline:   contractDeadlines.financingDeadline,
      compliance_passed_at: params.compliancePassedAt,
      stage:                "UNDER_CONTRACT",
      status:               "under_contract",
      // m106 — generic provider tracking inherited from the source offer's envelope so
      // sync-from-provider can pull documents for this transaction regardless of
      // which provider the brokerage uses. Dotloop transactions also keep their
      // legacy dotloop_loop_id via the back-link from ai-offer-creation, but the
      // generic columns are now the single source of truth.
      external_provider_source:         (offer as any).esign_provider       ?? null,
      external_provider_transaction_id: (offer as any).provider_envelope_id ?? null,
      created_at:           new Date().toISOString(),
    })
    .select()
    .single()
  
  const replayed = (txnError as { code?: string } | null)?.code === "23505" ? await readWinningTransaction(supabase, params, (offer as any).listing_id ?? null) : null; if (replayed) return replayed; if (txnError || !transaction) { // wave 156 (156B): m1001 — a racing twin reads back the winner
    throw new Error(`[offer-bridge] Failed to create transaction: ${txnError?.message}`)
  }

  // WAVE 153 (lane 153K — 153D outside-lane 5): the deal's required-document checklist version is pinned AT CREATION (never blocks).
  {
    const { pinDealChecklistAtCreation } = await import("@/lib/transactions/closing-compliance")
    const pin = await pinDealChecklistAtCreation(supabase as any, { brokerageId: params.brokerageId, transactionId: transaction.id })
    if (pin.error) console.warn(`[offer-bridge] transaction ${transaction.id}: checklist version not pinned at creation (the first closing check pins it) — ${pin.error}`)
  }

  // THE FINANCING TERM FOLLOWS THE OFFER (wave 145, lane 145Z — m871): the brokerage term the offer was written with is
  // carried 1:1 onto the transaction beside its platform roll-up (financing_type, copied above with the contract terms).
  // Through the column's one reader / writer — never in the insert or a select list, so a database without m871 still
  // creates the deal. Non-fatal: the deal stands; a refused carry is logged with its reason.
  {
    const { readFinancingSubtype, persistFinancingSubtype } = await import("@/lib/offers/financing-subtype")
    const fromOffer = await readFinancingSubtype(supabase as any, { table: "offers", id: params.offerId, brokerageId: params.brokerageId })
    if (fromOffer.ok && fromOffer.subtype) {
      const carried = await persistFinancingSubtype(supabase as any, { table: "transactions", id: transaction.id, brokerageId: params.brokerageId, subtype: fromOffer.subtype })
      if (!carried.ok) console.error(`[offer-bridge] transaction ${transaction.id}: the offer's financing term was not carried — ${carried.error}`)
    } else if (!fromOffer.ok) console.error(`[offer-bridge] transaction ${transaction.id}: the offer's financing term could not be read — ${fromOffer.error}`)
  }

  // THE CONTRACT'S CLOSING DEADLINE IS ITS OWN FACT (wave 148, lane 148I — owner ruling 21, m927): close_date above is the
  // EFFECTIVE date and is overwritten by the close; the executed contract's deadline is kept on contract_closing_date (source
  // executed_contract). Its WORDING (on / on or before) is not on the offer row — it stays NULL (unknown, never assumed)
  // until it is read off the executed contract — by the deterministic reader just below (wave 150) or by a person
  // (app/actions/transactions.ts recordClosingDateChange, kind contract_wording).
  // A separate statement, so a database without m927 still creates the deal; a refusal is logged with its reason.
  {
    const { seedContractClosing, readContractWordingAtPromotion } = await import("@/lib/transactions/closing-dates")
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    const seeded = await seedContractClosing(supabase as any, { brokerageId: params.brokerageId, transactionId: transaction.id, date: contractDeadlines.closingDate ?? null })
    if (!seeded.ok) console.warn(`[offer-bridge] transaction ${transaction.id}: the contract's closing deadline was not recorded — ${seeded.error}`)
    // WAVE 150 (lane 150XY — the wave-149 §4 carried "contract reader"): read the WORDING off the executed signed contract on
    // file with the DETERMINISTIC reader (no model) and record a confident reading through the ONE governed door, as the system
    // actor naming the document. Anything short of an unambiguous sentence whose date agrees stays NULL ("unknown") for a person.
    const wording = await readContractWordingAtPromotion(supabase as any, {
      brokerageId: params.brokerageId, transactionId: transaction.id, contactId: ((offer as any).contact_id as string | null) ?? null,
      offerId: params.offerId, expectedDate: contractDeadlines.closingDate ?? null,
    }, { ledger: withActionLedger })
    if (!wording.ok) console.warn(`[offer-bridge] transaction ${transaction.id}: closing wording not read from the contract — ${wording.reason}`)
  }

  // Log contract date set event via kernel
  await transitionLifecycle({
    brokerageId: params.brokerageId,
    entityType:  "transaction",
    entityId:    transaction.id,
    fromState:   "offer_accepted",
    toState:     "UNDER_CONTRACT",
    actorUserId: "",
    actorRole:   "tc",
    eventType:   "contract_date.set",
    metadata:    {
      contract_date:       params.contractDate,
      compliance_passed_at: params.compliancePassedAt,
      created_from_offer:  params.offerId,
    },
  })
  
  // Earnest-money due date + title company come from the compliance review gate's contract read:
  // offers.earnest_money_due_at is the scanner-resolved calendar date (contract_date +
  // earnest_money_due_days); the title/escrow company is extracted onto the scanned signed contract
  // (documents.extracted_fields.title_company). These feed both the EMD milestone date and the
  // proactive "under contract" portal card.
  // TZ-safe: derive the calendar due date from the execution (contract) date + "N days from
  // execution" via pure UTC date arithmetic — NOT new Date(timestamptz).toISOString(), which would
  // shift a money-sensitive deadline by a day for non-UTC stored times. Fall back to the stored
  // value's literal date portion, then to any caller-provided term.
  // DUE DATE only — never the amount. deriveEarnestDueDate refuses a non-date fallback (a mis-passed
  // dollar amount like "$5000"), so the earnest DEPOSIT AMOUNT can never leak into the DUE-date slot.
  const earnestDueDate: string | undefined = deriveEarnestDueDate({
    contractDate:        params.contractDate,
    earnestMoneyDueDays: (offer as any).earnest_money_due_days as number | null,
    earnestMoneyDueAt:   (offer as any).earnest_money_due_at as string | null,
    fallbackDue:         params.contractTerms.earnestMoneyDue ?? null,
  })
  let titleCompany: string | null = null
  try {
    const { data: doc } = await supabase
      .from("documents")
      .select("extracted_fields")
      .eq("contact_id", (offer as any).contact_id)
      .eq("classification", "signed_contract")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    titleCompany = ((doc?.extracted_fields as any)?.title_company as string) ?? null
  } catch { /* title company is best-effort enrichment */ }

  // ensureRequiredMilestones looks up dates by snake_case milestone_name key
  // e.g. contractTerms["closing_date"], contractTerms["inspection_deadline"]
  // Normalise camelCase keys from the offer bridge params before passing in
  // Milestone dates come from the SAME derivation the transaction columns above
  // used, so a deadline can never read one date on the deal row and a different
  // one on its milestone card.
  const normalisedTerms: Record<string, string> = {}
  const { closingDate, inspectionDeadline, appraisalDeadline, financingDeadline } = contractDeadlines
  if (closingDate)        normalisedTerms["closing_date"]        = closingDate
  if (inspectionDeadline) normalisedTerms["inspection_deadline"] = inspectionDeadline
  if (appraisalDeadline)  normalisedTerms["appraisal_deadline"]  = appraisalDeadline
  if (financingDeadline)  normalisedTerms["financing_deadline"]  = financingDeadline
  if (earnestDueDate)     normalisedTerms["earnest_money_due"]   = earnestDueDate

  // Seed the FULL buyer journey first (celebratory + deadline + compliance milestones
  // from the canonical catalog), then ensure the deadline-critical set — which dedupes
  // by identity, so it fills the deadline dates + mirrors them rather than duplicating.
  // An offer transaction now carries the same rich journey a directly-created one does.
  // THE JOURNEY FOLLOWS THE DEAL SIDE. This was the literal "purchase" while
  // `dealType` — resolved a few lines above from ground truth and written to
  // transactions.deal_type — sat unused, so a SELLER-side deal was seeded the
  // buyer's milestone journey and the seller's own steps never appeared. The
  // catalog already splits the two (milestone-catalog.ts:milestoneJourneyFor
  // switches on "sale"); nothing was missing except passing the side we had.
  await seedJourneyMilestones(
    transaction.id,
    params.brokerageId,
    dealType === "seller" ? "sale" : "purchase",
  )
  await ensureRequiredMilestones(
    transaction.id,
    params.brokerageId,
    normalisedTerms
  )
  
  // Back-link the offer to the created transaction
  const { error: offerBackLinkErr } = await supabase
    .from("offers")
    .update({ transaction_id: transaction.id, updated_at: new Date().toISOString() })
    .eq("id", params.offerId)
  if (offerBackLinkErr) console.error(`[offer-bridge] transaction created but the offer was NOT back-linked to it: ${offerBackLinkErr.message}`)

  // TRANSACTION COST BREAKDOWN (burn-down round 4): the client portal's
  // transaction detail reads transaction_cost_breakdown — writer-less until
  // now, so every client's cost panel rendered empty. Persist the accepted
  // offer's numbers at the moment the deal is born: seller side rides the SAME
  // net-sheet math the offer comparison used (defaultSellerCosts marks every
  // line an ESTIMATE — provenance discipline, agents refine later); buyer side
  // carries the contract facts we actually have (price, earnest money, credit).
  // UNIQUE(transaction_id) live-verified → upsert is pass-10 safe. Best-effort.
  try {
    const { defaultSellerCosts } = await import("@/lib/offers/net-sheet-calc")
    const offerPrice = Number((offer as any).offer_price) || 0
    // The seller's closing-cost contribution IS a contract term and is now read
    // (CONTRACT_TERM_COLUMNS). It was hard-zeroed here only because the select
    // did not carry it, which understated the buyer's credit and overstated the
    // seller's net on every offer that negotiated one.
    const buyerCredit = Number((offer as any).closing_cost_contribution) || 0
    const costs = defaultSellerCosts({ listPrice: offerPrice, commissionRateDecimal: 0, hoaDuesMonthly: null }) // 156H r4: no 6% — the commission is the listing agreement's, recorded as MISSING here
    await sentinelWrite(supabase, supabase.from("transaction_cost_breakdown").upsert({
      transaction_id: transaction.id,
      brokerage_id: params.brokerageId,
      buyer_costs: {
        offer_price: offerPrice,
        earnest_money: Number((offer as any).earnest_money) || 0,
        seller_closing_credit: buyerCredit,
        provenance: "contract",
      },
      seller_costs: {
        commission_rate: null, missing: ["commission (the listing agreement's term — never assumed)", "county/city taxes", "other prorated fees"],
        estimated_commission: null,
        county_city_taxes: costs.countyCityTaxes,
        hoa_dues_proration: costs.hoaDuesProration,
        other_prorated_fees: costs.otherProratedFees,
        mortgage_payoff: costs.mortgagePayoff,
        provenance: "default_estimate", // every line an estimate until confirmed
      },
      net_proceeds: null as number | null, // 156H r4: a net is not computed on a missing commission (computeNetProceeds stays the offer comparison's, with real terms)
      updated_at: new Date().toISOString(),
    }, { onConflict: "transaction_id" }), { table: "transaction_cost_breakdown", flow: "offer_bridge_cost_breakdown", brokerageId: params.brokerageId, reason: "estimate seeded at offer→deal bridge; never blocks the bridge (by ruling) — ledgered instead of silent" })
  } catch { /* best-effort — never blocks the offer→deal bridge */ }

  // CONTINGENCY DEADLINES — the offer's NON-STANDARD contingencies (home-sale, HOA, title, insurance,
  // survey, attorney review) become watched deadlines in transaction_deadlines so none passes silently
  // (the standard inspection/financing/appraisal ones are already milestone-tracked above). Reuses the
  // existing deadline table + watcher; idempotent + best-effort — never blocks the offer→deal bridge.
  try {
    const { ensureContingencyDeadlines } = await import("./contingency-deadlines")
    await ensureContingencyDeadlines(supabase, { transactionId: transaction.id, brokerageId: params.brokerageId })
  } catch { /* best-effort — the deadline-watcher + reapers are the safety net */ }

  // Create first activity — Agent task (correct location, no changes) — activity_type: transaction_started
  // The transaction's first task. A lost row is a deal under contract whose
  // "schedule inspection" next-action never appears for the agent.
  const { error: transactionStartedActivityError } = await supabase.from("activities").insert({
    transaction_id: transaction.id,
    brokerage_id:   params.brokerageId,
    agent_id:       (offer as any).agent_id,  // buyer_agents table does NOT exist
    activity_type:  "transaction_started",
    title:          "Transaction Created - Schedule Inspection",
    description:    "Transaction is now under contract. Next step: schedule home inspection.",
    priority:       "high",
    status:         "pending",
    created_at:     new Date().toISOString(),
  })
  if (transactionStartedActivityError) {
    console.error(`[offer-bridge] transaction_started activity REJECTED for transaction ${transaction.id} — the agent gets no first task:`, transactionStartedActivityError.message)
  }
  
  // Client-facing "under contract" card now flows through the canonical kernel template path
  // (idempotent + buyer/seller-aware) instead of a one-off direct transparency_updates write — this
  // is the single chokepoint all four accept flows share, so emitting here gives every flow the same
  // notification + sequence-enrollment + portal card. For the seller-accept path (which also emits
  // OFFER_ACCEPTED) the portal writer's idempotency collapses the two into one card. Best-effort:
  // never break transaction creation on a fan-out failure. Contract dates surface as their own
  // milestone cards (earnest money, inspection, closing) as the deal progresses.
  try {
    const { emitTransactionEvent } = await import("@/lib/kernel/transactions")
    const { KernelEvent } = await import("@/lib/kernel/events")
    await emitTransactionEvent({
      event:       KernelEvent.OFFER_ACCEPTED,
      brokerageId: params.brokerageId,
      entityId:    transaction.id,
      actorUserId: "",
      metadata: {
        earnest_money_due:      earnestDueDate ?? null,
        earnest_money_due_days: (offer as any).earnest_money_due_days ?? null,
        title_company:          titleCompany,
        inspection_deadline:    contractDeadlines.inspectionDeadline,
        closing_date:           contractDeadlines.closingDate,
        created_from_offer:     params.offerId,
      },
    })
  } catch (err) {
    console.error("[offer-bridge] emitTransactionEvent(OFFER_ACCEPTED) failed", err)
  }

  // BUYER_UNDER_CONTRACT — the buyer-side "you're under contract" moment. Was declared
  // in lib/kernel/events.ts but never emitted anywhere (a reader-less AND writer-less
  // enum member — CLAUDE.md §1.2: BUILD the missing half). Distinct from
  // LISTING_UNDER_CONTRACT (the seller-side event, fired separately from a listing
  // stage transition in app/actions/listing-lifecycle-core.ts): this is the audience
  // the transaction.under_contract portal card and its celebratory copy is written
  // for. Only fired when WE represent the buyer on this deal (representsBuyer) — on a
  // pure 'seller' deal there is no buyer contact of ours to card. entityType
  // "transaction" so the portal-stream projector's resolveEntityContext reads
  // transactions.contact_id, which on a buyer/dual deal IS the buyer (clientContactId
  // above). Best-effort: never break transaction creation on a fan-out failure.
  if (representsBuyer) {
    try {
      const { emitTransactionEvent } = await import("@/lib/kernel/transactions")
      const { KernelEvent } = await import("@/lib/kernel/events")
      await emitTransactionEvent({
        event:       KernelEvent.BUYER_UNDER_CONTRACT,
        brokerageId: params.brokerageId,
        entityId:    transaction.id,
        actorUserId: "",
        metadata: {
          property_address:   resolvedAddress,
          closing_date:        contractDeadlines.closingDate,
          inspection_deadline: contractDeadlines.inspectionDeadline,
          created_from_offer:  params.offerId,
        },
      })
    } catch (err) {
      console.error("[offer-bridge] emitTransactionEvent(BUYER_UNDER_CONTRACT) failed", err)
    }
  }

  // Auto-populate transaction_participants from offer + listing + brokerage
  // preferred-vendor directory. Never inserts placeholders — only rows for
  // which we can resolve real names/emails. Idempotent (skips when the
  // transaction already has any participants).
  try {
    const roster = await populateInitialParticipants(supabase as any, transaction.id, params.brokerageId)
    // A refused roster read/insert is the accept email to the cooperating agent
    // not happening — say so beside the deal, never as "nobody to tell".
    if (roster.error) console.error(`[offer-bridge] participant roster for ${transaction.id} NOT written: ${roster.error}`)
  } catch (err: any) {
    // Failure here must not roll back the transaction. The agent can still
    // populate participants manually from the transaction UI.
    console.error("[offer-bridge] populateInitialParticipants failed (non-fatal):", err?.message ?? err)
  }

  // ── OBLIGATION 5, SECOND HALF: tell the parties. ──────────────────────────
  // Terms and dates are now saved (above); this is where every party learns
  // them. Runs AFTER populateInitialParticipants on purpose — the roster it
  // writes IS the recipient list and the contact-info block of the message.
  // Idempotent (marker on activities), audience-scoped (staff vs client vs
  // outside professional), and HONEST: a fan-out that reached nobody is logged
  // as not-sent, never swallowed. Never throws — a notification failure must
  // not roll back a created transaction, but it must not be invisible either.
  let partiesNotified: { sent: boolean; already_notified: boolean; errors: string[] } | null = null
  try {
    const { notifyTransactionParties } = await import("@/lib/notifications/notify-helpers")
    partiesNotified = await notifyTransactionParties(supabase as any, {
      transactionId: transaction.id,
      brokerageId:   params.brokerageId,
    })
    if (!partiesNotified.sent && !partiesNotified.already_notified) {
      console.error(
        `[offer-bridge] transaction ${transaction.id} created but NO party was notified:`,
        partiesNotified.errors.join(" | "),
      )
    } else if (partiesNotified.errors.length > 0) {
      console.warn(
        `[offer-bridge] party notification for ${transaction.id} completed with issues:`,
        partiesNotified.errors.join(" | "),
      )
    }
  } catch (err: any) {
    console.error("[offer-bridge] notifyTransactionParties threw (non-fatal):", err?.message ?? err)
  }

  // THE LISTING GOES UNDER CONTRACT WITH ITS DEAL (wave 159 round QZ, lane YD — owner, OI-P10-1). Every door that makes a deal
  // from an offer passes here, so the listing moves here: once, after the deal exists, read and counted (end of this file).
  const listingMove = await moveListingUnderContract(supabase, { brokerageId: params.brokerageId, listingId: ((offer as any).listing_id as string | null) ?? null, offerId: params.offerId, transactionId: transaction.id, actorUserId: params.actorUserId ?? null, via: "offer_bridge" })

  return {
    success: true,
    transactionId: transaction.id,
    // Reported, not assumed: callers (and the e2e proof) can see whether the
    // parties were actually told.
    partiesNotified: partiesNotified?.sent ?? false,
    // Reported the same way: whether the listing now reads under contract, and if not, why.
    listingMove,
  }
}

// ─── WAVE 156 (lane 156B) — the two guards the creation call above names on one line each (line-neutral: this file is cited
// by line across the tree). ────────────────────────────────────────────────────────────────────────────────────────────────

// TOMBSTONE (wave 156 round 2): the bridge-only `assertExecutedTermsNotHeld` moved INTO the creation gate every `transactions`
// writer runs — lib/transactions/transaction-creation-gate.ts assertTransactionCreationAllowed, obligation "terms_reviewed" — so the
// manual sheet, the kernel's manual door and the service wrapper meet the same hold check as this bridge (one decision, five doors).

/**
 * ONE EXECUTED CONTRACT → ONE TRANSACTION, ATOMICALLY (m1001: unique (brokerage_id, offer_id) on live transactions). The gate's
 * "already became a transaction" read cannot see a racing twin — two deliveries of one e-sign webhook both read "none" — so the
 * constraint is the arbiter: the loser's INSERT is refused with 23505 and the bridge reports the WINNER's id as a replay instead
 * of creating, or claiming, a second deal. The winner already seeded milestones and told the parties; the replay does neither.
 */
async function readWinningTransaction(
  supabase: ReturnType<typeof createServiceClient>,
  params: { brokerageId: string; offerId: string },
  listingId: string | null,
): Promise<{ success: true; transactionId: string; partiesNotified: false; replay: true }> {
  const { data: winner, error } = await supabase
    .from("transactions").select("id").eq("brokerage_id", params.brokerageId).eq("offer_id", params.offerId).is("deleted_at", null).maybeSingle()
  // ANOTHER OFFER WON THE LISTING (m1609, wave 160 pilot A): hold this one as a backup and say so.
  if (!error && !winner && listingId) {
    const held = await recordBackupPosition(supabase, { brokerageId: params.brokerageId, offerId: params.offerId, listingId })
    if (!held.ok) throw new Error(`Another contract on this listing was signed first, and this offer's backup position could not be saved: ${held.reason}`)
    throw Object.assign(new Error(`Another contract on this listing was signed first, so this offer is held as backup position ${held.position}. It becomes the deal only if the first one ends.`), { backupPosition: held.position })
  }
  if (error || !winner) throw new Error(`[offer-bridge] Failed to create transaction: a concurrent creation won and could not be read back (${error?.message ?? "no row"})`)
  return { success: true, transactionId: String((winner as { id: string }).id), partiesNotified: false, replay: true }
}

/**
 * THE BACK-POINTER'S DOOR FOR A DEAL THAT WAS NOT MADE FROM THE OFFER'S TERMS (wave 158, integration).
 *
 * `transactions.offer_id` and `offers.transaction_id` are two stores of ONE edge, and this file is their one writer
 * (scripts/parent-child-graph-guard.ts, arrow deal.offer>transaction). A deal that arrives by a departing agent's move
 * (lib/kernel/brokerage-transfer.ts executeDealMobility) carries the source deal AS WRITTEN, so it cannot be made by
 * createTransactionFromOffer above — and it used to write `offers.transaction_id` itself: a second writer of a two-way pointer,
 * which is how the two stores come to disagree. It sets and clears the pointer through these two doors instead.
 *
 * Both are compare-and-set inside ONE tenant and both RETURN the rows they changed: the caller counts them (a write that
 * matches nothing resolves without an error — CLAUDE.md §3). Neither creates, deletes or re-terms anything.
 */
export async function setOfferTransactionPointer(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  svc: any, a: { brokerageId: string; offerId: string; transactionId: string; at: string },
): Promise<{ data: Array<{ id: string }> | null; error: { message: string } | null }> {
  // Links only an offer of THIS tenant that points at no deal yet.
  const { data, error } = await svc.from("offers").update({ transaction_id: a.transactionId, updated_at: a.at })
    .eq("id", a.offerId).eq("brokerage_id", a.brokerageId).is("transaction_id", null).select("id")
  return { data: (data ?? null) as Array<{ id: string }> | null, error: error ? { message: String(error.message ?? error) } : null }
}

/** The undo of setOfferTransactionPointer, for a rollback: clears the pointer only while it still names THAT deal. */
export async function clearOfferTransactionPointer(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  svc: any, a: { brokerageId: string; offerId: string; transactionId: string },
): Promise<{ data: Array<{ id: string }> | null; error: { message: string } | null }> {
  const { data, error } = await svc.from("offers").update({ transaction_id: null })
    .eq("id", a.offerId).eq("brokerage_id", a.brokerageId).eq("transaction_id", a.transactionId).select("id")
  return { data: (data ?? null) as Array<{ id: string }> | null, error: error ? { message: String(error.message ?? error) } : null }
}

/**
 * THE LISTING GOES UNDER CONTRACT WITH ITS DEAL — ONE MOVER FOR EVERY DOOR (wave 159 round QZ, lane YD; owner, register row
 * OI-P10-1: "Listing status after a compliance-gate deal should go active-under contract.").
 *
 * Every door that turns an offer into a deal passes createTransactionFromOffer above: the compliance gate
 * (app/actions/buyer-offer/submit-to-compliance.ts submitOfferToCompliance — the agent's button, the e-sign webhook, the cron,
 * an upload, the compliance officer's approval), acceptOfferConditionally (lib/kernel/transactions.ts), convertOfferToTransaction
 * (app/actions/buyer-offer/convert-to-transaction.ts) and the listing side's acceptOffer (app/actions/seller-offers.ts). Only
 * acceptOffer moved the listing, with two bare transitionLifecycle calls whose results nobody read. A deal the gate made left
 * its listing "active": offered for a showing on the public page and counted in the agent's "Active Listings".
 *
 * ONE VOCABULARY (§6): the move is the stage machine's UNDER_CONTRACT, which writes listings.status 'pending' in the same
 * UPDATE (lib/listings/listing-status-sync.ts statusForStage) — the value acceptOffer, markUnderContract
 * (app/actions/seller-listing/execution-engine.ts) and the agent's status picker write, and the value the IDX importer gives an
 * MLS "Active Under Contract" (lib/property-alerts/saved-home-watch.ts idxFeedStatus). No new status, no new column.
 *
 *  · No listing on the deal (an outside property): `no_listing` — not an error.
 *  · The listing is read pinned to the deal's brokerage. Another tenant's listing, or one that is gone, reads as no row:
 *    `not_found`, said, and nothing is written. The stage write itself is pinned and COUNTED by transitionLifecycle
 *    (lib/kernel/lifecycle.ts): a write that matched nothing comes back `refused` with its words, never as success (§3).
 *  · Already pending or sold, or already at UNDER_CONTRACT: `already`, no write and no second event — so a second door
 *    reaching the same listing (acceptOffer confirms after the gate) cannot fan CONTRACT_SIGNED out twice.
 *  · Never throws. The deal is made; a listing that did not move is returned to the caller and logged, never turned into a
 *    failed deal.
 */
export type ListingUnderContractMove =
  | { outcome: "moved"; listingId: string; status: "pending" }
  | { outcome: "already"; listingId: string; status: string }
  | { outcome: "no_listing" }
  | { outcome: "not_found" | "refused"; listingId: string; error: string }

export async function moveListingUnderContract(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  svc: any,
  a: { brokerageId: string; listingId: string | null | undefined; offerId: string; transactionId: string; actorUserId?: string | null; via: string },
  transition: typeof transitionLifecycle = transitionLifecycle,
): Promise<ListingUnderContractMove> {
  if (!a.listingId) return { outcome: "no_listing" }
  const listingId = a.listingId
  const notMoved = (outcome: "not_found" | "refused", error: string): ListingUnderContractMove => {
    console.error(`[offer-bridge] deal ${a.transactionId}: listing ${listingId} was NOT moved under contract (${outcome}) — ${error}`)
    return { outcome, listingId, error }
  }
  try {
    const { data: row, error: readError } = await svc
      .from("listings").select("id, status, lifecycle_stage").eq("id", listingId).eq("brokerage_id", a.brokerageId).maybeSingle()
    if (readError) return notMoved("refused", `the listing could not be read: ${String(readError.message ?? readError)}`)
    if (!row) return notMoved("not_found", "it matched no listing in the deal's brokerage (another brokerage's, or removed) — nothing was written")
    const status = String((row as { status?: string | null }).status ?? "")
    const stage = String((row as { lifecycle_stage?: string | null }).lifecycle_stage ?? "")
    if (status === "pending" || status === "sold" || stage === "UNDER_CONTRACT") return { outcome: "already", listingId, status }
    const moved = await transition({
      brokerageId: a.brokerageId,
      entityType:  "listing_stage_machine",
      entityId:    listingId,
      fromState:   stage,
      toState:     "UNDER_CONTRACT",
      actorUserId: a.actorUserId ?? "",
      eventType:   "UNDER_CONTRACT",
      metadata:    { winning_offer_id: a.offerId, transaction_id: a.transactionId, via: a.via, from_status: status || null },
    }, svc)
    if (!moved.ok) return notMoved("refused", moved.error ?? "the stage machine refused the move")
    return { outcome: "moved", listingId, status: "pending" }
  } catch (err) {
    return notMoved("refused", err instanceof Error ? err.message : String(err))
  }
}

/**
 * A SECOND EXECUTED OFFER ON A LISTING WITH A STANDING DEAL: it takes its place in line (position 2 onward) and creates nothing.
 * The position is kept on `offers.metadata.backup`. COUNTED: an update matching no row is a failure.
 */
export async function recordBackupPosition(
  db: ReturnType<typeof createServiceClient>,
  input: { brokerageId: string; offerId: string; listingId: string },
): Promise<{ ok: true; position: number } | { ok: false; reason: string }> {
  const { data, error } = await db.from("offers").select("id, metadata").eq("brokerage_id", input.brokerageId).eq("listing_id", input.listingId)
  if (error) return { ok: false, reason: error.message }
  type Meta = { backup?: { position?: number } } & Record<string, unknown>
  const rows = (data ?? []) as Array<{ id: string; metadata: Meta | null }>
  const mine = rows.find((o) => o.id === input.offerId)
  if (!mine) return { ok: false, reason: "the offer is not on this listing" }
  const held = Number(mine.metadata?.backup?.position ?? 0)
  if (held > 1) return { ok: true, position: held }
  const position = Math.max(1, ...rows.map((o) => Number(o.metadata?.backup?.position ?? 0))) + 1
  const { data: saved, error: saveError } = await db.from("offers")
    .update({ metadata: { ...(mine.metadata ?? {}), backup: { position, recorded_at: new Date().toISOString() } } })
    .eq("id", input.offerId).eq("brokerage_id", input.brokerageId).select("id")
  if (saveError || (saved ?? []).length === 0) return { ok: false, reason: saveError?.message ?? "the offer was not updated" }
  return { ok: true, position }
}
