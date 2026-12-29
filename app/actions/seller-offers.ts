"use server"

import { createClient } from "@/lib/supabase/server"
import { resolveAgentId } from "@/lib/kernel/agent-identity"
import { createServiceClient } from "@/lib/supabase/service"
import { revalidatePath } from "next/cache"
// TOMBSTONE (wave 159 QZ, lane YD): the transitionLifecycle import — the listing moves through offer-bridge.ts moveListingUnderContract.
import { emitTransactionEvent } from "@/lib/kernel/transactions"
import { KernelEvent } from "@/lib/kernel/events"
import { analyzeAndCompareOffers, calcNetToSeller } from "@/lib/offers/offer-analyzer"
import { isValidUUID } from "@/lib/validations"
import crypto from "crypto"
import { incrementUsage } from "@/lib/usage"
import { generateTextRouted as generateText } from "@/lib/ai/models"
import { ingestOfferLostSignalAction } from "@/app/actions/lead-signal-ingest"
import { CONTRACT_TERM_COLUMNS } from "@/lib/transactions/contract-terms"
import { byPriorityDesc } from "@/lib/kernel/priority-rank"

// ─── Auth helper ──────────────────────────────────────────────────────────────
// Every seller-side offer action (accept / counter / reject / portal-link /
// AI comparison) previously trusted caller-supplied brokerageId +
// agentUserId without authentication and never verified the listing they
// were operating on belonged to that brokerage. Any signed-in user could
// accept/reject/counter offers on any listing in the database — these are
// legally binding state transitions that create transactions.
async function requireCaller(): Promise<
  | { ok: true; userId: string; brokerageId: string; userType: string }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthorized" }
  const { data: u, error: uErr } = await supabase
    .from("users").select("brokerage_id, user_type").eq("id", user.id).maybeSingle()
  // WAVE 159 (lane 159A0b): a refused seat read refuses (CLAUDE.md §3), and the seat type rides along for the reach rule.
  if (uErr || !u?.brokerage_id) return { ok: false, error: "Unauthorized" }
  return { ok: true, userId: user.id, brokerageId: u.brokerage_id, userType: String((u as { user_type?: string | null }).user_type ?? "") }
}

type SellerOffersCaller = { userId: string; brokerageId: string; userType: string }

/**
 * May this caller work THIS listing's offers? (WAVE 159, lane 159A0b, §7.1 item 11.)
 *
 * It answered "the listing is in the caller's brokerage" and nothing else — so every agent of the tenant read, accepted,
 * countered and rejected (legally binding transitions that open a deal) the offers on ANY colleague's listing, generated its
 * seller portal link and spent the model on its comparison; a contact or vendor seat of the tenant passed too. Now the listing
 * is read inside the session tenant (a refused read refuses) and the ONE reach rule decides over the listing's agent
 * (lib/auth/agent-work-oversight.ts assertOverseesAgentWork({ agentId })): the listing's agent, their team lead, an office
 * broker of the listing's office, the tenant owner, compliance. Every caller below asks it BEFORE any read, model call or write.
 */
async function verifyListingInCallerBrokerage(
  listingId: string,
  who: SellerOffersCaller,
  act: "review" | "deal" = "review",
): Promise<boolean> {
  return (await listingOfferReach(listingId, who, act)).ok
}

/**
 * The same answer with its words (WAVE 159, lane 159F2 — R2A-06, owner OC-4). `act: "deal"` is the accept / counter / reject of an
 * offer — a legally binding party act: the compliance officer's tenant-wide REVIEW basis refuses it (assertOverseesAgentWork
 * { act: "deal" }), in words the offer screen shows. Every other seat is judged exactly as before. Not exported.
 */
async function listingOfferReach(listingId: string, who: SellerOffersCaller, act: "review" | "deal"): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUUID(listingId) || !who?.brokerageId || !who?.userId) return { ok: false, error: "Forbidden" }
  const svc = createServiceClient()
  const { data, error } = await svc
    .from("listings").select("brokerage_id, agent_id").eq("id", listingId).eq("brokerage_id", who.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The listing could not be read — nothing was changed." }
  if (!data || data.brokerage_id !== who.brokerageId) return { ok: false, error: "Forbidden" }
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertOverseesAgentWork(svc, { userId: who.userId, brokerageId: who.brokerageId, userType: who.userType }, { agentId: (data as { agent_id?: string | null }).agent_id ?? null }, "listing", { act })
  return reach.ok ? { ok: true } : { ok: false, error: reach.error }
}

// ── LOAD OFFERS FOR LISTING ───────────────────────────────────────────────────

// Column list kept out of the query chain so the tenant filters on the query
// itself stay auditable.
//
// THE CONTRACT TERMS COME FROM ONE PLACE. This list hand-typed all twelve of
// them, as did the comparison query below and the offer->transaction bridge —
// three copies that could disagree, and disagreeing is exactly how they came to
// be dropped at the bridge in the first place. lib/transactions/contract-terms.ts
// is now the single definition; only the columns that are NOT contract terms are
// spelled out here.
const OFFER_LIST_COLUMNS =
  `${CONTRACT_TERM_COLUMNS.join(", ")}, ` +
  "id, offer_number, offer_price, earnest_money, closing_date, " +
  "contingencies, buyer_notes, seller_net_estimate, " +
  "ai_recommendation, ai_analysis, ai_extraction_status, ai_extracted_data, " +
  "offer_document_url, offer_document_name, status, offer_type, parent_offer_id, " +
  "current_round, is_winning_offer, submitted_at, response_deadline, " +
  // form_source is rendered by the offers manager; it was missing here, so a
  // refresh through this reader would have blanked that column.
  "seller_viewed_at, contact_id, agent_id, brokerage_id, listing_id, form_source"

export async function getOffersForListing(listingId: string) {
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error, offers: [] }
  if (!await verifyListingInCallerBrokerage(listingId, auth)) {
    return { success: false, error: "Forbidden", offers: [] }
  }

  const supabase = createServiceClient()

  const { data: offers, error } = await supabase
    .from("offers")
    .select(OFFER_LIST_COLUMNS)
    .eq("listing_id", listingId)
    // tenant anchor (scope burn-down)
    .eq("brokerage_id", auth.brokerageId)
    .not("status", "in", '("rejected")')
    .order("submitted_at", { ascending: false })

  if (error) return { success: false, error: error.message, offers: [] }
  return { success: true, offers: offers ?? [] }
}

// ── ACCEPT OFFER ──────────────────────────────────────────────────────────────
export async function acceptOffer(params: {
  offerId: string
  listingId: string
  brokerageId?: string  // ignored — derived from session
  agentUserId?: string  // ignored — derived from session
  /**
   * THE FULLY EXECUTED CONTRACT, for an offer from an OUTSIDE buyer's agent (wave
   * 93, lane 93D2 — found live: such an offer could never become a transaction).
   * Their buyer signed on their paperwork, so our e-sign webhook — the only other
   * writer of the execution columns — never fires, and the transaction gate
   * refused "buyer has not signed yet" forever.
   *
   * The signed PDF is filed FIRST through the offer document door
   * (POST /api/offers/[offerId]/upload-document, docType 'signed_contract' — it is
   * stored, linked to the offer and scanned there); its documents.id comes here.
   * The execution is then recorded through the ONE seller-response door
   * (app/actions/buyer-offer/record-seller-response.ts): seller accepted + contract
   * on file, plus — when the buyer's signature is not yet established — a NAMED
   * human's attestation of it against that document (never inferred, never an
   * AI reading). Nothing about the gates changes: the readiness gate below and the
   * bridge's transaction-creation gate still decide.
   */
  executedContract?: {
    documentId: string
    buyerSignature?: { signedAt: string; attestation: string }
  }
}): Promise<{
  success: boolean
  error?: string
  /** The gate's refusal is "not fully executed" — the surface should ask for the executed contract. */
  needs_executed_contract?: boolean
  /** The buyer's signature is not established, and only an attestation can establish it. */
  needs_buyer_signature_attestation?: boolean
  /** Executed, but the compliance gate blocked (or could not run) — its reason is in `error`. */
  needs_compliance?: boolean
  /** The transaction the accept created (or that the compliance gate created for it). */
  transactionId?: string
}> {
  const { offerId, listingId } = params

  if (!isValidUUID(offerId) || !isValidUUID(listingId)) {
    return { success: false, error: "Invalid ID" }
  }

  // CRITICAL auth gate — accepting an offer is a legally binding state
  // transition. The previous version trusted caller-supplied brokerageId
  // + agentUserId, so any signed-in user could accept an offer on any
  // listing in the database, creating a transaction under spoofed identity.
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }
  const brokerageId = auth.brokerageId
  const agentUserId = auth.userId

  { const dealReach = await listingOfferReach(listingId, auth, "deal"); if (!dealReach.ok) {
    return { success: false, error: dealReach.error }
  } }

  const supabase = createServiceClient()

  // Also verify the offer belongs to this listing AND this brokerage. The read's
  // `error` is destructured (§3): a refused read used to render as "Forbidden".
  const { data: offerRow, error: offerRowError } = await supabase
    .from("offers")
    .select("brokerage_id, listing_id")
    .eq("id", offerId)
    .maybeSingle()
  if (offerRowError) return { success: false, error: `Could not read the offer: ${offerRowError.message}` }
  if (!offerRow || offerRow.brokerage_id !== brokerageId || offerRow.listing_id !== listingId) {
    return { success: false, error: "Forbidden" }
  }

  const { isOfferFullyExecuted } = await import("@/lib/transactions/offer-execution-state")

  // ── THE EXECUTED CONTRACT, RECORDED THROUGH THE ONE DOOR (lane 93D2) ─────────
  // FIRST, before compliance: the owner's ruling (2026-09-04) is that compliance
  // runs ONCE THE OFFER IS FULLY EXECUTED BY BOTH BUYER AND SELLER — execution is
  // the precondition of the gate, so the executed contract is recorded before the
  // gate is asked. Only when it is not already on file: a re-accept after a later
  // refusal must not re-stamp the execution time or attest twice. The predicate is
  // the ONE definition (lib/transactions/offer-execution-state.ts), never re-spelled.
  if (params.executedContract) {
    if (!isValidUUID(params.executedContract.documentId)) {
      return { success: false, error: "Invalid executed-contract document ID" }
    }
    const { data: execRow, error: execErr } = await supabase
      .from("offers")
      .select("buyer_signed_at, seller_response_type, seller_signed_at, fully_signed_contract_received_at, transaction_id")
      .eq("id", offerId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (execErr) return { success: false, error: `Could not read the offer's execution state: ${execErr.message}` }
    if (!execRow || !isOfferFullyExecuted(execRow as any)) {
      const { recordSellerResponse } = await import("@/app/actions/buyer-offer/record-seller-response")
      const recorded = await recordSellerResponse({
        offerId,
        responseType:   "accepted",
        documentId:     params.executedContract.documentId,
        buyerSignature: params.executedContract.buyerSignature,
        notes:          "Fully executed contract filed by the listing side — seller accepted the outside buyer's offer.",
        callerConverts: true,
      })
      if (!recorded.success) {
        return {
          success: false,
          error: `The executed contract was not recorded, so the offer was not accepted: ${recorded.error}`,
          needs_buyer_signature_attestation: recorded.needs_buyer_signature_attestation,
        }
      }
    }
  }

  // ── COMPLIANCE GATE (System 7.1B — ABSOLUTE) ─────────────────────────────
  // No offer may be accepted without a prior buyer.offer.compliance.passed event.
  const { checkCompliancePassed } = await import("@/lib/buyer-offer/compliance-gate")
  let complianceCheck = await checkCompliancePassed(offerId)
  if (!complianceCheck.passed) {
    // ── EXECUTED BUT NOT YET THROUGH COMPLIANCE → RUN THE ONE GATE (lane 93D2) ──
    // Refusing here sent a fully executed outside offer to a staff override. The
    // gate exists: lib/transactions/offer-compliance-loop.ts → submitOfferToCompliance
    // audits the brokerage checklist + the packet's signatures/initials and, on a
    // pass, creates the transaction itself (the bridge's gates still run inside).
    // Nothing is decided here: a block returns the gate's own reason.
    const { data: gateRow, error: gateRowError } = await supabase
      .from("offers")
      .select("buyer_signed_at, seller_response_type, seller_signed_at, fully_signed_contract_received_at, transaction_id")
      .eq("id", offerId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (gateRowError) return { success: false, error: `Could not read the offer's execution state: ${gateRowError.message}` }
    if (!gateRow || !isOfferFullyExecuted(gateRow as any)) {
      return {
        success: false,
        error: `Compliance gate: offer ${offerId} has not passed compliance review, and it cannot — the contract is not fully executed by both buyer and seller. File the executed contract first.`,
        needs_executed_contract: true,
        needs_buyer_signature_attestation: (gateRow && !gateRow.buyer_signed_at) || undefined,
      }
    }
    const { runOfferComplianceLoop } = await import("@/lib/transactions/offer-compliance-loop")
    const turn = await runOfferComplianceLoop(supabase as any, { brokerageId, offerId, trigger: "agreement_executed", actorUserId: agentUserId })
    if (turn.outcome === "advanced" && turn.transactionId) {
      // The gate created the transaction. What is left is the listing side's own
      // bookkeeping — exactly what the bridge path below does after its creation.
      const { error: winErr } = await supabase
        .from("offers")
        .update({ is_winning_offer: true, status: "accepted", responded_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("id", offerId)
        .eq("brokerage_id", brokerageId)
      const { error: sibErr } = await supabase
        .from("offers")
        .update({ is_winning_offer: false, updated_at: new Date().toISOString() })
        .eq("listing_id", listingId)
        .eq("brokerage_id", brokerageId)
        .neq("id", offerId)
      // TOMBSTONE (wave 159 QZ, lane YD — OI-P10-1): a bare, unread transitionLifecycle(listing_stage_machine → UNDER_CONTRACT)
      // stood here. Survivor: lib/transactions/offer-bridge.ts moveListingUnderContract — the gate's own bridge call already moved
      // the listing; this CONFIRMS it through the same mover (idempotent: `already`, no second event) and reads the outcome.
      const { moveListingUnderContract } = await import("@/lib/transactions/offer-bridge")
      const listingMove = await moveListingUnderContract(supabase, {
        brokerageId, listingId, offerId, transactionId: String(turn.transactionId), actorUserId: agentUserId, via: "accept_offer",
      })
      const listingRefused = "error" in listingMove ? [`the listing was not moved under contract: ${listingMove.error}`] : []
      // A listing that did not move is said in the one answer below, beside the winning-offer flags — never assumed moved.

      revalidatePath(`/dashboard/listings/${listingId}/offers`)
      revalidatePath(`/dashboard/transactions`)
      const flagRefused = [winErr, sibErr].filter(Boolean).map((e) => e!.message)
      return flagRefused.length === 0 && listingRefused.length === 0
        ? { success: true, transactionId: turn.transactionId }
        : { success: false, transactionId: turn.transactionId, error: `The transaction was created, but ${[flagRefused.length > 0 ? `the winning-offer flags were refused (${flagRefused.join(" | ")}) — correct them on the offers list` : "", ...listingRefused].filter(Boolean).join("; ")}.` }
    }
    if (turn.outcome === "blocked") {
      return { success: false, error: `Executed contract on file. Compliance gate blocked the transaction: ${turn.reason ?? "missing required documents"}`, needs_compliance: true }
    }
    // "outside_window"/"unknown": the gate did not run. A staff-passed gate event
    // could exist from a concurrent click — re-read once, then fail closed.
    complianceCheck = await checkCompliancePassed(offerId)
    if (!complianceCheck.passed) {
      return {
        success: false,
        error: `Compliance gate: offer ${offerId} has not passed compliance review, and the gate could not run (${turn.reason ?? turn.outcome}).`,
        needs_compliance: true,
      }
    }
  }

  // ── THE TRANSACTION GATE, BEFORE ANY WRITE (wave 93, lane 93D — found live) ──
  // An accepted offer MUST produce a transaction (below), and the bridge refuses
  // one unless the OFFER row carries buyer signature + executed contract +
  // compliance_passed_at. Asked only AFTER the accept, a refusal left the agent
  // with an accept-then-revert and — because the listing had already been moved
  // to UNDER_CONTRACT and nothing moved it back — a draft listing reading
  // "pending" with no accepted offer and no transaction. Ask the same gate the
  // bridge asks (one function, lib/transactions/offer-bridge.ts) first, and
  // refuse with its reason while nothing has been written.
  const { assertOfferReadyForTransaction } = await import("@/lib/transactions/offer-bridge")
  const readiness = await assertOfferReadyForTransaction({ offerId, brokerageId })
  if (!readiness.allowed) {
    // Say which remedy applies, so the surface can ask for the executed contract
    // (and the buyer-signature attestation) instead of showing a dead end.
    // Read off the gate's own row through the ONE predicate — never off its prose.
    const notExecuted = !!readiness.offer && !readiness.offer.transaction_id && !isOfferFullyExecuted(readiness.offer)
    return {
      success: false,
      error: `Offer cannot be accepted yet: ${readiness.reason}`,
      needs_executed_contract: notExecuted || undefined,
      needs_buyer_signature_attestation: (readiness.offer && !readiness.offer.buyer_signed_at) || undefined,
    }
  }

  // Mark this offer as winner; set all others to not winning — scoped
  const { error: winnerError } = await supabase
    .from("offers")
    .update({
      is_winning_offer: true,
      status:           "accepted",
      responded_at:     new Date().toISOString(),
      updated_at:       new Date().toISOString(),
    })
    .eq("id", offerId)
    .eq("brokerage_id", brokerageId)

  if (winnerError) return { success: false, error: winnerError.message }

  // ROLLBACK THAT SAYS WHETHER IT HAPPENED (lane 87E, swallowed-refusal census).
  // Every revert below used to drop its result and then report "acceptance
  // rolled back" — a refused revert left the offer reading ACCEPTED with no
  // transaction behind it while the agent was told it had been undone.
  const rollbackAcceptance = async (): Promise<string> => {
    const { error: revertError } = await supabase
      .from("offers")
      .update({ is_winning_offer: false, status: "submitted", responded_at: null, updated_at: new Date().toISOString() })
      .eq("id", offerId)
      .eq("brokerage_id", brokerageId)
    const { error: siblingsRevertError } = await supabase
      .from("offers")
      .update({ is_winning_offer: false, updated_at: new Date().toISOString() })
      .eq("listing_id", listingId)
      .eq("brokerage_id", brokerageId)
    const refused = [revertError, siblingsRevertError].filter(Boolean).map((e) => e!.message)
    if (refused.length === 0) return "acceptance rolled back."
    console.error(`[acceptOffer] ROLLBACK REFUSED for offer ${offerId}:`, refused.join(" | "))
    return `the rollback was REFUSED (${refused.join(" | ")}) — offer ${offerId} may still read accepted; correct it before re-accepting.`
  }

  // Clear winning flag on all other offers for this listing. A refusal here would
  // leave TWO winning offers on one listing, so it is read and the accept undone.
  const { error: siblingError } = await supabase
    .from("offers")
    // Live column is is_winning_offer; the older winning_offer alias was never deployed.
    .update({ is_winning_offer: false, updated_at: new Date().toISOString() })
    .eq("listing_id", listingId)
    .eq("brokerage_id", brokerageId)
    .neq("id", offerId)
  if (siblingError) {
    return {
      success: false,
      error: `[acceptOffer] Could not clear the other offers' winning flag (${siblingError.message}) — ${await rollbackAcceptance()}`,
    }
  }

  // OFFER_ACCEPTED is now emitted once, from the shared chokepoint createTransactionFromOffer (below),
  // which carries the real contract dates (earnest money / inspection / closing) in metadata so the
  // proactive "under contract" card is date-specific. Emitting here too would write a date-less card
  // first and the portal writer's title-dedupe would then suppress the rich one — so we don't.

  // (The listing's UNDER_CONTRACT transition now runs AFTER the transaction exists —
  // see below. Here it stranded the listing whenever the transaction was refused.)

  // ── CREATE TRANSACTION SHELL (HARD-REQUIRED) ─────────────────────────────
  // Accepted offer MUST always produce a transaction record.
  // This is a hard failure: if the transaction cannot be created, the entire
  // accept is rolled back by returning an error (offer status update already
  // happened, so we also revert it before returning).
  const { data: acceptedOffer } = await supabase
    .from("offers")
    .select("offer_price, closing_date, inspection_period_days, financing_contingency_days, appraisal_contingency_days, earnest_money, contact_id")
    .eq("id", offerId)
    .eq("brokerage_id", brokerageId)
    .single()

  if (!acceptedOffer) {
    // Revert: clear winning status so offer is not stranded
    return { success: false, error: `[acceptOffer] Could not load offer data — ${await rollbackAcceptance()}` }
  }
  let bridged: { transactionId: string } | null = null // the deal the bridge made (wave 159 QZ, lane YD): its id is returned and named on the listing's move
  try {
    const { createTransactionFromOffer } = await import("@/lib/transactions/offer-bridge")
    bridged = await createTransactionFromOffer({
      offerId,
      brokerageId,
      // deal_type is auto-resolved inside the bridge from ground truth (our listing + buyer-agent vs
      // listing-agent) so a seller-side accept becomes 'seller' OR 'dual' (in-house buyer on our own
      // listing) — never the old blanket 'buyer'. No need to declare it here.
      contractDate: new Date().toISOString().split("T")[0],
      actorUserId: agentUserId, // the listing's under-contract event names the accepting agent (session users.id). Next: use the already-verified compliance timestamp from the gate above
      compliancePassedAt: complianceCheck.complianceTimestamp ?? new Date().toISOString(),
      contractTerms: {
        closingDate: acceptedOffer.closing_date ?? undefined,
        inspectionDeadline: acceptedOffer.inspection_period_days
          ? new Date(Date.now() + acceptedOffer.inspection_period_days * 86400000).toISOString().split("T")[0]
          : undefined,
        financingDeadline: acceptedOffer.financing_contingency_days
          ? new Date(Date.now() + acceptedOffer.financing_contingency_days * 86400000).toISOString().split("T")[0]
          : undefined,
        appraisalDeadline: acceptedOffer.appraisal_contingency_days
          ? new Date(Date.now() + acceptedOffer.appraisal_contingency_days * 86400000).toISOString().split("T")[0]
          : undefined,
        earnestMoneyDue: acceptedOffer.earnest_money
          ? new Date(Date.now() + 3 * 86400000).toISOString().split("T")[0]
          : undefined,
      },
    })
  } catch (err) {
    // HARD FAIL — revert the offer status so it is not stranded as "accepted"
    // with no corresponding transaction.
    console.error("[acceptOffer] createTransactionFromOffer HARD FAIL — reverting offer:", err)
    // Reverts the winner AND clears the winning flag on every sibling.
    const rolledBack = await rollbackAcceptance()
    return {
      success: false,
      error: `[acceptOffer] Transaction creation failed — ${rolledBack} ${err instanceof Error ? err.message : String(err)}`,
    }
  }

  // TOMBSTONE (wave 159 QZ, lane YD — OI-P10-1): a bare, unread transitionLifecycle(listing_stage_machine → UNDER_CONTRACT)
  // stood here. Survivor: lib/transactions/offer-bridge.ts moveListingUnderContract, which createTransactionFromOffer above now
  // calls once the deal exists (wave 93's order holds: never before the transaction). This CONFIRMS it through the same mover
  // (idempotent: `already`, no second event) and reads the outcome — a listing that did not move is said, never assumed.
  const { moveListingUnderContract } = await import("@/lib/transactions/offer-bridge")
  const transactionId = bridged?.transactionId
  const listingMove = await moveListingUnderContract(supabase, { brokerageId, listingId, offerId, transactionId: transactionId ?? "", actorUserId: agentUserId, via: "accept_offer" })
  if ("error" in listingMove) {
    revalidatePath(`/dashboard/listings/${listingId}/offers`)
    return { success: false, transactionId, error: `The transaction was created, but the listing was not moved under contract: ${listingMove.error}` }
  }
  // The transaction id now comes back to the offers screen on this path too, as the gate path's always did.

  revalidatePath(`/dashboard/listings/${listingId}/offers`)
  revalidatePath(`/dashboard/transactions`)
  return { success: true, transactionId }
}

// ── SEND COUNTER OFFER ────────────────────────────────────────────────────────
export async function sendCounterOffer(params: {
  parentOfferId: string
  listingId: string
  brokerageId?: string  // ignored — derived from session
  agentUserId?: string  // ignored — derived from session
  counterPrice: number
  responseDeadline: string            // ISO string
  notes?: string
  contingencyChanges?: string[]
  // Optional term changes. Omitted = unchanged: the parent's term carries
  // forward (lib/transactions/contract-terms.ts carryCounterTerms).
  closingDate?: string
  earnestMoney?: number
}) {
  const {
    parentOfferId, listingId,
    counterPrice, responseDeadline, notes, contingencyChanges, closingDate, earnestMoney,
  } = params

  if (!isValidUUID(parentOfferId) || !isValidUUID(listingId)) {
    return { success: false, error: "Invalid ID" }
  }

  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }
  const brokerageId = auth.brokerageId
  const agentUserId = auth.userId

  { const dealReach = await listingOfferReach(listingId, auth, "deal"); if (!dealReach.ok) {
    return { success: false, error: dealReach.error }
  } }

  // TOMBSTONE (orphan doctrine §1.1, wave 96 lane 96A): this action's own counter
  // INSERT, parent update and OFFER_COUNTER_SENT emit were a second writer of the
  // counter row. Merged ONTO the survivor lib/kernel/offers.ts:326 issueCounterOffer
  // (the listing check, earnest money, response deadline, uploaded_by, the
  // tenant-scoped parent update and this fan-out all moved there first); what
  // stays here is the slide-over's GATE — session caller, listing in the caller's
  // brokerage — and then the service client, AFTER the gate (CLAUDE.md §4).
  const supabase = createServiceClient()
  const { issueCounterOffer } = await import("@/lib/kernel/offers")
  const result = await issueCounterOffer({
    offerId:          parentOfferId,
    listingId,
    brokerageId,
    agentId:          (await resolveAgentId(supabase as any, agentUserId)) as string,
    actorUserId:      agentUserId,
    counterPrice,
    closingDate,
    earnestMoney,
    contingencies:    contingencyChanges,
    notes,
    responseDeadline,
  }, supabase as any)
  if (!result.success || !result.data) return { success: false, error: result.error ?? "Insert failed" }

  revalidatePath(`/dashboard/listings/${listingId}/offers`)
  return {
    success: true,
    counterId: result.data.counterId,
    warning: result.data.warning,
  }
}

// ── REJECT OFFER ──────────────────────────────────────────────────────────────
export async function rejectOffer(params: {
  offerId: string
  listingId: string
  brokerageId?: string  // ignored — derived from session
  agentUserId?: string  // ignored — derived from session
  reason?: string
}) {
  const { offerId, listingId, reason } = params

  if (!isValidUUID(offerId) || !isValidUUID(listingId)) {
    return { success: false, error: "Invalid ID" }
  }

  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }
  const brokerageId = auth.brokerageId
  const agentUserId = auth.userId

  { const dealReach = await listingOfferReach(listingId, auth, "deal"); if (!dealReach.ok) {
    return { success: false, error: dealReach.error }
  } }

  const supabase = createServiceClient()

  // Capture the buyer-contact + price before flipping status so we can record
  // the "offer lost" behavioral signal against that buyer afterwards.
  const { data: rejectedOffer } = await supabase
    .from("offers")
    .select("contact_id, offer_price")
    .eq("id", offerId)
    .eq("brokerage_id", brokerageId)
    .eq("listing_id", listingId)
    .maybeSingle()

  const { error } = await supabase
    .from("offers")
    .update({
      status:       "rejected",
      responded_at: new Date().toISOString(),
      notes:        reason ?? null,
      updated_at:   new Date().toISOString(),
    })
    .eq("id", offerId)
    .eq("brokerage_id", brokerageId)
    .eq("listing_id", listingId)

  if (error) return { success: false, error: error.message }

  // Behavioral lead-intelligence signal: a tracked buyer-contact just lost an
  // offer — they remain in-market and highly motivated. Boosts intent /
  // motivation scores, idempotent per (contact, source, day). Only fires when
  // the offer is linked to a CRM contact; never blocks the rejection.
  if (rejectedOffer?.contact_id) {
    await ingestOfferLostSignalAction({
      contactId:   rejectedOffer.contact_id,
      offerId,
      offerAmount: Number(rejectedOffer.offer_price ?? 0),
    }).catch(() => {})
  }

  // Canonical fan-out: lifecycle event + staff notification + buyer portal
  // update ("Offer not accepted") so the buyer learns the outcome.
  await emitTransactionEvent({
    event:       KernelEvent.OFFER_REJECTED,
    entityType:  "offer",
    brokerageId,
    entityId:    offerId,
    actorUserId: agentUserId,
    metadata:    { listing_id: listingId, reason: reason ?? null },
  }).catch(() => {})

  revalidatePath(`/dashboard/listings/${listingId}/offers`)
  return { success: true }
}

// ── GENERATE SELLER PORTAL LINK ───────────────────────────────────────────────
// Stores a secure token in offers.ai_extracted_data.seller_portal_token (reuses jsonb)
// and returns the shareable URL. Seller views only — no accept/reject actions.
export async function generateSellerPortalLink(params: {
  listingId: string
  brokerageId?: string  // ignored — derived from session
}) {
  const { listingId } = params
  if (!isValidUUID(listingId)) return { success: false, error: "Invalid listing ID" }

  // Auth gate — was previously open, so any caller could mint a 7-day
  // seller-view token bound to another tenant's listing and stamp it
  // onto their offers' ai_extracted_data blobs.
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }
  if (!await verifyListingInCallerBrokerage(listingId, auth)) {
    return { success: false, error: "Forbidden" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const { resultFamily } = await import("@/lib/kernel/action-ledger")
  return resultFamily(await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "offer.seller_link.issue", actor: { type: "user", userId: auth.userId }, subject: { type: "listing", id: listingId }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED" }, async () => {

  const supabase = createServiceClient()

  const token = crypto.randomBytes(32).toString("hex")
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()

  // Write to each active offer's ai_extracted_data merging portal token — scoped
  const { data: activeOffers, error: activeOffersError } = await supabase
    .from("offers")
    .select("id, ai_extracted_data")
    .eq("listing_id", listingId)
    .eq("brokerage_id", auth.brokerageId)
    .not("status", "in", '("rejected")')
  if (activeOffersError) return { success: false, error: `Could not read this listing's offers: ${activeOffersError.message}` }

  // The link's token is only good on the offers it was STAMPED onto, so a
  // refused stamp is a link that opens onto fewer offers than the agent thinks
  // they are sharing. Each refusal is READ and a partial link is refused rather
  // than handed out (lane 87E, swallowed-refusal census).
  const unstamped: string[] = []
  for (const offer of activeOffers ?? []) {
    const merged = {
      ...(offer.ai_extracted_data ?? {}),
      seller_portal_token: token,
      seller_portal_expires_at: expiresAt,
    }
    const { error: stampError } = await supabase
      .from("offers")
      .update({ ai_extracted_data: merged, updated_at: new Date().toISOString() })
      .eq("id", offer.id)
      .eq("brokerage_id", auth.brokerageId)
    if (stampError) unstamped.push(`${offer.id}: ${stampError.message}`)
  }
  if (unstamped.length > 0) {
    console.error("[seller-offers] seller link token not stamped on:", unstamped.join(" | "))
    return {
      success: false,
      error: `The seller link was not created — ${unstamped.length} of ${(activeOffers ?? []).length} offer(s) refused the link token.`,
    }
  }

  const url = `${process.env.NEXT_PUBLIC_APP_URL}/seller/offers/${listingId}?token=${token}`
  return { success: true, url, expires_at: expiresAt }
  }))
}

// ── RECORD SELLER VIEW ────────────────────────────────────────────────────────
// Called from the seller portal when a seller views the offer-comparison page.
// The legitimate caller is either:
//   - The seller themselves (portal session), OR
//   - The agent (when previewing)
// Previously fully open — any caller could stamp seller_viewed_at on any
// listing's offers. We require auth and verify the listing belongs to
// either the caller's brokerage (agent path) or the caller's seller
// contact (portal path).
export async function recordSellerView(listingId: string) {
  if (!isValidUUID(listingId)) return { success: false, error: "Invalid listing ID" }

  const authClient = await createClient()
  const { data: { user } } = await authClient.auth.getUser()
  if (!user) return { success: false, error: "Unauthorized" }

  const svc = createServiceClient()

  // Try agent path: the caller reaches the listing's agent inside their own tenant (WAVE 159, lane 159A0b, §7.1 item 11 —
  // it was "same brokerage as the listing", which stamped seller_viewed_at — the evidence "your seller has seen this offer"
  // — from any seat of the tenant on any colleague's listing).
  const { data: callerRow, error: callerErr } = await svc
    .from("users").select("brokerage_id, user_type").eq("id", user.id).maybeSingle()
  const { data: listingRow, error: listingErr } = await svc
    .from("listings").select("brokerage_id, seller_contact_id").eq("id", listingId).maybeSingle()
  if (callerErr || listingErr) return { success: false, error: "The listing could not be read — nothing was recorded." }
  if (!listingRow) return { success: false, error: "Listing not found" }

  const isAgentInBrokerage = !!callerRow?.brokerage_id && callerRow.brokerage_id === listingRow.brokerage_id
    && await verifyListingInCallerBrokerage(listingId, { userId: user.id, brokerageId: callerRow.brokerage_id, userType: String((callerRow as { user_type?: string | null }).user_type ?? "") })

  // Try seller-self path
  let isSellerSelf = false
  if (listingRow.seller_contact_id) {
    const { data: sellerContact } = await svc
      .from("contacts").select("contact_user_id, email").eq("id", listingRow.seller_contact_id).maybeSingle()
    isSellerSelf =
      !!sellerContact &&
      (sellerContact.contact_user_id === user.id ||
        !!(sellerContact.email && user.email && sellerContact.email.toLowerCase() === user.email.toLowerCase()))
  }

  if (!isAgentInBrokerage && !isSellerSelf) {
    return { success: false, error: "Forbidden" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return await ledgerSessionAction({ brokerageId: listingRow.brokerage_id, action: "offer.seller_view.record", actor: { type: "user", userId: user.id }, subject: { type: "listing", id: listingId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { path: isSellerSelf ? "seller_self" : "agent_preview" } }, async () => {

  const now = new Date().toISOString()
  // `.select()` + `error` are read deliberately. This previously discarded both
  // and returned {success:true} whether or not the stamp landed — and
  // seller_viewed_at is the evidence an agent relies on to say "your seller has
  // seen this offer". A count of 0 is a legitimate outcome (already viewed), so
  // it is reported honestly rather than treated as failure.
  const { data: stamped, error: stampErr } = await svc
    .from("offers")
    .update({ seller_viewed_at: now, updated_at: now })
    .eq("listing_id", listingId)
    .eq("brokerage_id", listingRow.brokerage_id)
    .is("seller_viewed_at", null)
    .select("id")
  if (stampErr) return { success: false, error: stampErr.message }

  return { success: true, newlyViewed: stamped?.length ?? 0 }
  })
}

// ── TRIGGER AI COMPARISON ─────────────────────────────────────────────────────
export async function triggerOfferComparison(params: {
  listingId: string
  brokerageId?: string  // ignored — derived from session
  agentUserId?: string  // ignored — derived from session
}) {
  const { listingId } = params
  if (!isValidUUID(listingId)) return { success: false, error: "Invalid listing ID" }

  // Auth gate — burns paid AI inference and reads sensitive offer data.
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }
  const brokerageId = auth.brokerageId
  const agentUserId = auth.userId

  if (!await verifyListingInCallerBrokerage(listingId, auth)) {
    return { success: false, error: "Forbidden" }
  }

  const supabase = createServiceClient()

  const { data: listing } = await supabase
    .from("listings")
    .select("list_price")
    .eq("id", listingId)
    .eq("brokerage_id", brokerageId)
    .single()

  const { data: offersRaw } = await supabase
    .from("offers")
    .select(`${CONTRACT_TERM_COLUMNS.join(", ")}, id, offer_number, offer_price, earnest_money, closing_date, contingencies, seller_net_estimate`)
    .eq("listing_id", listingId)
    .eq("brokerage_id", brokerageId)
    .not("status", "in", '("rejected","countered")')

  if (!offersRaw || offersRaw.length < 2) {
    return { success: false, error: "At least 2 active offers are required for AI comparison" }
  }

  // THE BROKERAGE'S REAL RATE, not a house default. This read `0.06` with a
  // comment saying the real rate was configurable elsewhere — so every net-to-
  // seller figure in the comparison, and the ranking built on top of it, was
  // computed at a rate the brokerage may never have charged. The resolver was
  // already here, used by the duplicate comparison action that this one absorbed
  // (see the note below), and is carried across rather than left to die with it.
  const commissionResult = await resolveCommissionRate(listingId, brokerageId, Number(listing?.list_price ?? 0))
  if ("error" in commissionResult) return { success: false, error: commissionResult.error }

  const result = await analyzeAndCompareOffers({
    listingId,
    brokerageId,
    agentUserId,
    listPrice: listing?.list_price ?? 0,
    offers: offersRaw as any,
    commissionRate: commissionResult.totalRate,
  })

  return result
}

// ── LOAD LATEST PERSISTED OFFER COMPARISON ────────────────────────────────────
// triggerOfferComparison (via lib/offers/offer-analyzer.ts:analyzeAndCompareOffers)
// and kernel compareOffersForListing persist comparison rows to offer_comparison —
// this reads the latest one back so a generated comparison survives page refresh
// instead of re-burning AI inference.
//
// The claim above was ASPIRATIONAL until wave 13. The analyzer wrote
// offers.ai_recommendation per offer and a lifecycle event, and never wrote an
// offer_comparison row at all — so `ai_recommendation` and `ai_analysis_notes`
// selected here were NULL on every read, and "survives page refresh" did not.
export async function loadLatestOfferComparison(listingId: string) {
  if (!isValidUUID(listingId)) return { success: false, error: "Invalid listing ID" }

  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  if (!await verifyListingInCallerBrokerage(listingId, auth)) {
    return { success: false, error: "Forbidden" }
  }

  const supabase = createServiceClient()

  // agent_id is WHO RAN THE COMPARISON — both writers stamp it
  // (lib/kernel/offers.ts:336 and lib/offers/offer-analyzer.ts:194) and it is
  // AGENTS class (agents.id, disjoint from the users.id in created_by beside it).
  // Nothing read it, so on a co-listed or team-covered listing the agent opening
  // this page was shown a recommendation as though it were their own analysis with
  // no way to see that a colleague had generated it — and no way to tell a
  // comparison run before a handover from one run after it.
  const { data: comparison, error } = await supabase
    .from("offer_comparison")
    .select("id, offer_ids, comparison_matrix, net_to_seller_by_offer, ai_recommendation, ai_analysis_notes, recommended_offer_id, agent_id, created_at")
    .eq("listing_id", listingId)
    // tenant anchor (scope burn-down)
    .eq("brokerage_id", auth.brokerageId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) return { success: false, error: error.message }
  if (!comparison) return { success: true, comparison: null }

  // The generating agent's display name, resolved agents → users (agents.user_id)
  // and anchored to the caller's own brokerage, so an id from anywhere else stays
  // unresolved rather than borrowing a name. Four states, never collapsed.
  const generatedByAgentId = (comparison as { agent_id: string | null }).agent_id ?? null
  let generatedByName: string | null = null
  let generatedByState: "resolved" | "unresolved" | "not_recorded" | "lookup_refused" = "not_recorded"
  if (generatedByAgentId) {
    const { data: agentRow, error: agentErr } = await supabase
      .from("agents")
      .select("id, users(first_name, last_name)")
      .eq("id", generatedByAgentId)
      .eq("brokerage_id", auth.brokerageId)
      .maybeSingle()
    if (agentErr) {
      console.error("[seller-offers] comparison author lookup refused:", agentErr.message)
      generatedByState = "lookup_refused"
    } else {
      const u = (agentRow as any)?.users
      generatedByName = [u?.first_name, u?.last_name].filter(Boolean).join(" ").trim() || null
      generatedByState = generatedByName ? "resolved" : "unresolved"
    }
  }

  return { success: true, comparison: { ...comparison, generatedByAgentId, generatedByName, generatedByState } }
}

// ── FETCH LINKED TRANSACTION FOR A LISTING ────────────────────────────────────
export async function getTransactionByListingId(listingId: string): Promise<{
  id: string
  property_address: string | null
  contract_price: number | null
  status: string | null
} | null> {
  if (!isValidUUID(listingId)) return null

  const auth = await requireCaller()
  if (!auth.ok) return null
  if (!await verifyListingInCallerBrokerage(listingId, auth)) return null

  const supabase = createServiceClient()
  const { data } = await supabase
    .from("transactions")
    // contract_price does NOT exist — live column is purchase_price
    .select("id, property_address, purchase_price, status")
    .eq("listing_id", listingId)
    .eq("brokerage_id", auth.brokerageId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  return data ? { ...data, contract_price: (data as any).purchase_price } : null
}

// ── FETCH REPAIR NEGOTIATION ITEMS FOR A TRANSACTION ─────────────────────────
// Repair negotiations happen post-acceptance inside transactions, not at the offer stage.
export async function getRepairNegotiationItems(transactionId: string): Promise<{
  success: boolean
  items: {
    id: string
    item_description: string
    estimated_cost: number | null
    actual_cost: number | null
    status: string | null
    priority: string | null
    requested_by: string | null
  }[]
  error?: string
}> {
  if (!isValidUUID(transactionId)) return { success: false, items: [], error: "Invalid transaction ID" }

  const auth = await requireCaller()
  if (!auth.ok) return { success: false, items: [], error: auth.error }

  const supabase = createServiceClient()

  // Verify transaction belongs to caller's brokerage
  const { data: tx, error: txErr } = await supabase
    .from("transactions").select("brokerage_id").eq("id", transactionId).maybeSingle()
  if (txErr || !tx || tx.brokerage_id !== auth.brokerageId) {
    return { success: false, items: [], error: "Forbidden" }
  }
  // WAVE 159 (lane 159A0b, §7.1 item 11): the ONE deal desk (office-aware), not tenant alone.
  const { requireDealDesk } = await import("@/lib/transactions/role-guard")
  const desk = await requireDealDesk(transactionId, { userId: auth.userId, userType: auth.userType, brokerageId: auth.brokerageId })
  if (!desk.ok) return { success: false, items: [], error: "Forbidden" }

  const { data, error } = await supabase
    .from("transaction_repair_negotiations")
    .select("id, item_description, estimated_cost, actual_cost, status, priority, requested_by")
    .eq("transaction_id", transactionId)
    // priority is TEXT (CHECK critical|high|medium|low): `ORDER BY priority ASC`
    // sorted it alphabetically, so `low` outranked `medium`. SQL orders by
    // created_at (request order); the rank is applied in code
    // (lib/kernel/priority-rank.ts). No limit here, so no over-fetch needed.
    .order("created_at", { ascending: true })
  if (error) return { success: false, items: [], error: error.message }
  return { success: true, items: [...(data ?? [])].sort(byPriorityDesc) }
}

// ── LOOKUP MLS NUMBER BY BUYER CONTACT + PROPERTY ADDRESS ─────────────────────
// Buyers don't have listings — their properties are matched via property_alert_results.
export async function getMlsNumberByAddress(contactId: string, propertyAddress: string): Promise<string | null> {
  if (!isValidUUID(contactId) || !propertyAddress) return null

  const auth = await requireCaller()
  if (!auth.ok) return null

  const supabase = createServiceClient()

  // Verify contact is in caller's brokerage
  const { data: contact, error: contactErr } = await supabase
    .from("contacts").select("brokerage_id").eq("id", contactId).maybeSingle()
  if (contactErr || !contact || contact.brokerage_id !== auth.brokerageId) return null
  // WAVE 159 (lane 159A0b, §7.1 item 11): THE contact gate, not tenant alone — "no all-agents access to all contacts" (Q33).
  const { assertCanActOnContact } = await import("@/lib/auth/contact-access")
  const contactGate = await assertCanActOnContact(contactId, { intent: "read" })
  if (!contactGate.ok) return null

  const { data } = await supabase
    .from("property_alert_results")
    .select("mls_number, list_price")
    .eq("contact_id", contactId)
    .ilike("property_address", `%${propertyAddress.trim()}%`)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  return data?.mls_number ?? null
}

// AI analysis functions — inlined to avoid Turbopack re-export resolution failures

function extractScore(text: string): number {
  const match = text.match(/STRENGTH SCORE:\s*(\d+)/)
  return match ? parseInt(match[1], 10) : 50
}

// ── PRIVATE HELPER: the commission an offer comparison may price with ─────────
// WAVE 158 (lane 158F, owner ruling "commission rate should only be for an example"). TOMBSTONE: this summed the BROKERAGE's default
// agent split rates (agentBuyerSideRate + agentListingSideRate from getDefaultCommissionStructure) and priced every seller's net with
// it — an agent-side split presented as the seller's cost, with no signed agreement behind it. SURVIVOR: the EXECUTED listing agreement
// on THIS listing (lib/offers/net-sheet-calc.ts signedCommissionFromAgreement); with none, the net is computed BEFORE commission and
// says so (basis not_provided) — never a default.
async function resolveCommissionRate(listingId: string | null | undefined, brokerageId: string, referencePrice: number): Promise<{
  brokerageId: string
  totalRate: number
  basis: "signed_agreement" | "not_provided"
  label: string
} | { error: string }> {
  const { signedCommissionFromAgreement, EXECUTED_AGREEMENT_COLUMNS, SELLER_COMMISSION_LABEL } = await import("@/lib/offers/net-sheet-calc")
  if (!listingId) return { brokerageId, totalRate: 0, basis: "not_provided", label: SELLER_COMMISSION_LABEL.notProvided }
  const svc = createServiceClient()
  const { data: agreement, error } = await svc.from("listing_agreements").select(EXECUTED_AGREEMENT_COLUMNS).eq("listing_id", listingId).eq("brokerage_id", brokerageId).not("fully_executed_at", "is", null).order("fully_executed_at", { ascending: false }).limit(1).maybeSingle()
  if (error) return { error: "The listing agreement could not be read, so the net to the seller was not computed." }
  const signed = signedCommissionFromAgreement(agreement as any, referencePrice)
  if (!signed) return { brokerageId, totalRate: 0, basis: "not_provided", label: SELLER_COMMISSION_LABEL.notProvided }
  const rate = signed.flatAmount != null ? (referencePrice > 0 ? signed.flatAmount / referencePrice : 0) : (signed.ratePct as number) / 100
  return { brokerageId, totalRate: rate, basis: "signed_agreement", label: signed.label }
}

export async function analyzeOffer(offerId: string, _userId?: string) {
  if (!isValidUUID(offerId)) return { success: false, error: "Invalid offer ID" }

  // Auth gate — burns paid AI inference and writes ai_analysis onto the offer.
  // Was previously taking caller-supplied userId for both usage tracking
  // and the commission lookup that determines net-to-seller math.
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }
  const userId = auth.userId
  // WAVE 159 (lane 159A0b, §7.1 item 11): reach over the offer's LISTING (its agent — the reach rule) BEFORE the ledger
  // reservation, the usage meter and the model call. Any seat of the tenant spent the model on any colleague's offer before.
  {
    const { data: o, error: oErr } = await createServiceClient().from("offers").select("listing_id").eq("id", offerId).eq("brokerage_id", auth.brokerageId).maybeSingle()
    if (oErr) return { success: false, error: "The offer could not be read — nothing was analyzed." }
    const offerListingId = (o as { listing_id?: string | null } | null)?.listing_id ?? null
    if (!o || !offerListingId || !await verifyListingInCallerBrokerage(offerListingId, auth)) return { success: false, error: "Offer not found" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "offer.analysis.generate", actor: { type: "user", userId: auth.userId }, subject: { type: "offer", id: offerId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {

  const supabase = createServiceClient()

  const { data: offer } = await supabase
    .from("offers")
    .select(`*, listing:listings(id, address, list_price, seller_contact_id), buyer:contacts(id, first_name, last_name)`)
    .eq("id", offerId)
    .eq("brokerage_id", auth.brokerageId)
    .single()

  if (!offer) return { success: false, error: "Offer not found" }

  const commissionResult = await resolveCommissionRate((offer.listing as any)?.id ?? null, auth.brokerageId, Number(offer.offer_price ?? 0))
  if ("error" in commissionResult) return { success: false, error: commissionResult.error }
  const { brokerageId: usageBrokerageId, totalRate, basis: commissionBasis } = commissionResult

  const netToSeller = calcNetToSeller({
    offer_price:              offer.offer_price,
    closing_cost_contribution: offer.closing_cost_contribution ?? null,
    commission_rate:          totalRate,
  })

  // ── llm_calls CEILING, CONSULTED BEFORE THE SPEND (wave 26) ───────────────
  // The increment below has metered this lane since the tenant fix; nothing ever
  // read the counter back. plan_limits carries an `llm_calls` row per tier and
  // lib/usage/check-cap.ts already held its cap message — the ceiling existed
  // and was never asked. A metered ceiling with no reader is a writer with no
  // reader (CLAUDE.md §1) on a metric the tenant is billed against.
  //
  // NOT a second AI gate: generateTextRouted below still runs the
  // ai_tokens_monthly fair-use pre-flight (lib/ai/fair-use.ts, m479). That meters
  // TOKENS; this meters CALLS — the counter this function itself writes.
  //
  // BEFORE the increment, deliberately: the bump at the end of this block is
  // unconditional and fires ahead of the model call, so checking after it would
  // charge the tenant for the call it just refused. addQuantity:1 asks whether
  // THIS call crosses the cap. Soft-warn passes; only the hard cap refuses, with
  // check-cap's own message rather than a second wording (§6).
  //
  // Keyed on usageBrokerageId — the SAME id the counter is written under two
  // lines down, so the cap reads exactly the row the spend will bump.
  {
    const { checkUsageCap } = await import("@/lib/usage/check-cap")
    const llmCap = await checkUsageCap({
      brokerageId: usageBrokerageId,
      metric: "llm_calls",
      addQuantity: 1,
    })
    if (!llmCap.allowed) {
      return {
        success: false as const,
        error: llmCap.message ?? "You've reached this month's plan limit for AI requests.",
      }
    }
  }

  // METERED TO THE TENANT, NOT A PERSON. This passed `userId` — a users.id — as
  // the brokerageId, so the counter row failed usage_counters' tenant RLS
  // (brokerage_id = current_user_brokerage_id()), the error was swallowed, and
  // this paid inference was never metered. The commission resolver above already
  // returned the real brokerage id.
  await incrementUsage(usageBrokerageId, "llm_calls", 1)

  const listPrice = Number((offer.listing as any)?.list_price ?? 0)

  const { text: analysis } = await generateText({
    brokerageId: auth.brokerageId,
    userId: auth.userId,
    model: "openai/gpt-4o-mini",
    prompt: `You are a real estate offer analysis expert. Analyze this offer and provide structured feedback.

Property: ${(offer.listing as any)?.address ?? "Unknown"}
List Price: $${listPrice.toLocaleString()}
Offer Amount: $${Number(offer.offer_price).toLocaleString()}
Earnest Money: $${Number(offer.earnest_money ?? 0).toLocaleString()}
Down Payment: ${offer.down_payment_percent ?? 0}%
Financing: ${offer.financing_type ?? "unknown"}
Contingencies: ${offer.contingencies?.join(", ") || "None"}
Close Date: ${offer.closing_date ?? "TBD"}
${commissionBasis === "signed_agreement" ? `Net to Seller (after the signed commission and the buyer's credit; before payoff, taxes and closing costs): $${netToSeller.toLocaleString()}` : `Proceeds before commission (no signed listing agreement on file), payoff, taxes and closing costs: $${netToSeller.toLocaleString()}`}

Return this exact format:

STRENGTH SCORE: [0-100]

KEY ADVANTAGES:
- [Advantage 1]
- [Advantage 2]

RISK FACTORS:
- [Risk 1]

RECOMMENDATION: [Accept/Counter/Reject]

REASONING: [2-3 sentences]`,
  })

  // Persisted so the offer card and the comparison read the same verdict; a
  // refusal is READ and reported beside the analysis instead of the card
  // silently showing the previous one (lane 87E, swallowed-refusal census).
  const { error: analysisSaveError } = await supabase
    .from("offers")
    .update({
      ai_analysis: {
        analysis_type:     "single",
        ai_recommendation: analysis,
        net_to_seller:     netToSeller,
        strength_score:    extractScore(analysis),
        analyzed_at:       new Date().toISOString(),
        analyzed_by_user:  userId,
      },
      ai_recommendation: analysis.substring(0, 500),
    })
    .eq("id", offerId)
    .eq("brokerage_id", auth.brokerageId)
  if (analysisSaveError) {
    console.error(`[seller-offers] analysis for offer ${offerId} not saved:`, analysisSaveError.message)
  }

  return {
    success:   true,
    analysis,
    net_sheet: { net_to_seller: netToSeller, purchase_price: offer.offer_price },
    warning: analysisSaveError ? `The analysis was produced but not saved to the offer: ${analysisSaveError.message}` : undefined,
  }
  })
}

// ── analyzeMultipleOffers WAS HERE — SURVIVOR: app/actions/seller-offers.ts:triggerOfferComparison ──
//
// Two implementations of one capability: compare this listing's active offers,
// rank them by net to seller, and persist the result to `offer_comparison`. They
// were not variants — they were the same feature written twice, with different
// offer filters and two different commission rates, so which comparison a seller
// saw depended on which surface happened to call.
//
// The survivor delegates to lib/offers/offer-analyzer.ts:analyzeAndCompareOffers,
// which is also what lib/kernel/offers.ts:compareOffers uses — one analyzer, one
// persisted shape. What the deleted copy had and the survivor did not is the
// COMMISSION RATE: it resolved the brokerage's real configured rate through
// resolveCommissionRate, while the survivor hardcoded 0.06. That was merged onto
// the survivor FIRST (above); only then was this removed.
//
// It became callable-by-nobody when the seller portal stopped invoking it on
// every page load — it re-burned paid inference per render to rebuild a
// comparison that was already persisted. That is why it surfaced now; it is not
// why it was deleted. The capability is intact at the survivor.

export async function calculateNetSheet(params: {
  /** The offer this sheet is for — its listing (state, executed agreement) is read under the SESSION's tenant. */
  offer_id?: string | null
  purchase_price:      number
  earnest_money:       number
  /** WAVE 158 (158F): an example commission (a DECIMAL, 0.05 = 5%) the PERSON typed — printed as that example, never as an agreed rate. */
  agent_commission?:   number
  /** WAVE 158 (158F): a closing-cost AMOUNT from a dated title / settlement quote. The old `closing_costs` FRACTION (the offer card
   *  passed a hard-coded 0.02) is gone — no percentage of the price is ever assumed. */
  closing_costs_quote?: { amount: number; source: string; date: string } | null
  seller_concessions?: number
  loan_payoff?:        number
  property_taxes?:     number
  hoa_dues?:           number
}) {
  // WAVE 158 (lane 158F, owner ruling "commission rate should only be for an example"). TOMBSTONE: this door priced the commission
  // with the BROKERAGE's default structure ("The brokerage's commission term on file") and the closing costs as purchase_price × the
  // caller's fraction. SURVIVOR: lib/offers/net-sheet-calc.ts buildSellerNetOptions — the executed agreement on THIS listing, else the
  // typed example, else not provided; closing costs only from a dated quote or a cited statute; missing lines are not provided, not $0.
  const { getAgentContext } = await import("@/lib/identity/get-agent-context")
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { success: false as const, error: "Sign in to prepare a net sheet." }
  // WAVE 158 (158F, CLAUDE.md §5 "contacts, lenders and vendors see no financials"): this door reads a listing's signed commission
  // under the session tenant. Only a licensed agent and the tenant roster prepare a seller's net sheet (the same seats as
  // lib/calculators/artifact.ts computeInternalSellerNet). Fails closed.
  const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  const seat = String(ctx.role ?? ctx.userType ?? "").toLowerCase()
  if (seat !== "agent" && !TENANT_ADMIN_USER_TYPES.has(seat)) return { success: false as const, error: "Your seat cannot prepare a seller's net sheet." }
  const { buildSellerNetOptions, resolveSellerCommissionTerm, signedCommissionFromAgreement, EXECUTED_AGREEMENT_COLUMNS } = await import("@/lib/offers/net-sheet-calc")
  const price = Number(params.purchase_price)
  if (!(Number.isFinite(price) && price > 0)) return { success: false as const, error: "This offer has no price, so there is nothing to calculate." }
  let state: string | null = null
  let signed: ReturnType<typeof signedCommissionFromAgreement> = null
  if (params.offer_id) {
    if (!isValidUUID(params.offer_id)) return { success: false as const, error: "Invalid offer." }
    const supabase = await createClient()
    const { data: offer, error: oErr } = await supabase.from("offers").select("listing_id").eq("id", params.offer_id).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (oErr) return { success: false as const, error: "The offer could not be read, so no net sheet was prepared." }
    const listingId = (offer as { listing_id?: string | null } | null)?.listing_id ?? null
    if (listingId) {
      const [{ data: listing, error: lErr }, { data: agreement, error: aErr }] = await Promise.all([
        supabase.from("listings").select("state").eq("id", listingId).eq("brokerage_id", ctx.brokerageId).maybeSingle(),
        supabase.from("listing_agreements").select(EXECUTED_AGREEMENT_COLUMNS).eq("listing_id", listingId).eq("brokerage_id", ctx.brokerageId).not("fully_executed_at", "is", null).order("fully_executed_at", { ascending: false }).limit(1).maybeSingle(),
      ])
      if (lErr || aErr) return { success: false as const, error: "The listing or its agreement could not be read, so no net sheet was prepared." }
      state = (listing as { state?: string | null } | null)?.state ?? null
      signed = signedCommissionFromAgreement(agreement as any, price)
    }
  }
  const commission = resolveSellerCommissionTerm({ signed, enteredPct: typeof params.agent_commission === "number" && Number.isFinite(params.agent_commission) ? params.agent_commission * 100 : null })
  const typed = (n: number | undefined, name: string) => (typeof n === "number" && Number.isFinite(n) ? { amount: n, source: { kind: "user_entered" as const, name } } : undefined)
  const q = params.closing_costs_quote
  const sheet = buildSellerNetOptions({
    prices: [{ pricePoint: "target", price, source: "the offer price" }],
    state, commission,
    known: {
      ...(q ? { settlementFee: { amount: q.amount, source: { kind: "settlement_input" as const, name: q.source, date: q.date } } } : {}),
      ...(typeof params.seller_concessions === "number" && params.seller_concessions > 0 ? { sellerCredits: { amount: params.seller_concessions, source: { kind: "document" as const, name: "the closing-cost credit requested in the offer", date: null } } } : {}),
      ...(typed(params.loan_payoff, "the payoff figure you entered") ? { mortgagePayoff: typed(params.loan_payoff, "the payoff figure you entered")! } : {}),
      ...(typed(params.property_taxes, "the tax figure you entered") ? { propertyTaxes: typed(params.property_taxes, "the tax figure you entered")! } : {}),
      ...(typed(params.hoa_dues, "the HOA figure you entered") ? { hoa: typed(params.hoa_dues, "the HOA figure you entered")! } : {}),
    },
  })
  const o = sheet.options[0]
  const fig = (k: string) => o.lines.find((l) => l.key === k)?.figure
  const amt = (k: string) => { const f = fig(k); return f && f.status === "provided" ? f.amount : null }
  const closing = ["transferTax", "ownerTitle", "settlementFee", "recording"].map(amt).filter((x): x is number => x != null)
  return {
    success: true as const,
    purchase_price: price,
    deductions: {
      agent_commission:   amt("commission"),
      closing_costs:      closing.length ? closing.reduce((a, b) => a + b, 0) : null,
      seller_concessions: amt("sellerCredits") ?? 0,
      loan_payoff:        amt("mortgagePayoff"),
      property_taxes:     amt("propertyTaxes"),
      hoa_dues:           amt("hoa"),
      total:              o.providedDeductions,
    },
    /** Proceeds BEFORE every input not provided — always shown with proceeds_label. */
    net_to_seller: o.proceedsBeforeMissing,
    proceeds_label: o.proceedsLabel,
    earnest_money: params.earnest_money,
    commission_basis: commission.basis,
    commission_label: commission.label,
    sheet,
  }
}
