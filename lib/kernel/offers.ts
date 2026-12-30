/**
 * lib/kernel/offers.ts
 *
 * Offer OS — canonical kernel commands for the full offer lifecycle.
 *
 * Rules:
 *  - All column names match the live `offers` schema:
 *      contact_id (not buyer_id), offer_price (not offer_amount),
 *      responded_at (not accepted_at), notes (not rejection_reason),
 *      list_price on listings (not price), seller_contact_id on listings (not seller_id),
 *      parent_offer_id + offer_type='counter' for counter history.
 *  - Delegates to existing lib/buyer-offer/ utilities — never duplicates logic.
 *  - Emits KernelEvent.OFFER_OS_* events only (never string literals).
 *  - Never calls AI ISA from here.
 *  - Returns { success: boolean; error?: string; data?: T } — never throws.
 */

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import type { SupabaseClient }   from "@supabase/supabase-js"
import { createClient }          from "@/lib/supabase/server"
import { createServiceClient }   from "@/lib/supabase/service"
import { KernelEvent }           from "@/lib/kernel/events"
import { isValidUUID }           from "@/lib/validations"
import { recordOutcomeForOfferSafe } from "@/lib/negotiation/auto-trigger"
import { COUNTER_CARRIED_COLUMNS, carryCounterTerms } from "@/lib/transactions/contract-terms"

// ─── SHARED TYPES ─────────────────────────────────────────────────────────────
// Types live in ./offer-types.ts (no side-effect imports) so client components
// can `import type` them without dragging the AI/server-only chain.

export type { KernelOfferResult, OfferRow } from "./offer-types"
import type { KernelOfferResult, OfferRow } from "./offer-types"

// ─── HELPER: emit lifecycle event + kernel notification ───────────────────────

async function emitOfferEvent(params: {
  event:       KernelEvent
  brokerageId: string
  entityId:    string
  actorUserId: string
  metadata?:   Record<string, unknown>
}): Promise<void> {
  const supabase = createServiceClient()
  const { event, brokerageId, entityId, actorUserId, metadata } = params

  await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    brokerageId:  brokerageId,
    entityType:   "offer",
    entityId:     entityId,
    event:    event,
    actorUserId: actorUserId,
    metadata:      metadata ?? {},
    auditOnly: true,
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

  // Resolve buyer (offer.contact_id) + seller (listing.seller_contact_id) so the
  // canonical fan-out can reach both sides' portals. Only events with a portal
  // template (e.g. OFFER_OS_SUBMITTED) produce a client card; others stay
  // staff-only (emitKernelEvent still runs processKernelEvent internally).
  //
  // REPRESENTATION GATE: on OUR listing an offer can come from an OUTSIDE buyer
  // (another brokerage's client, logged via mail/upload intake as a bare contact).
  // Buyer-side portal cards + sequence enrollment must only reach a buyer WE
  // represent — ground truth mirrors deal-type-resolver: on our listing, the buyer
  // is ours only when lib/transactions/buyer-representation.ts says so (ladder moved
  // past its default, or an active buyer-broker agreement).
  // Off-listing (external/IDX target) offers are inherently our-buyer.
  let buyerContactId: string | undefined
  let sellerContactId: string | undefined
  let listingId: string | undefined
  let transactionId: string | undefined
  try {
    const { data: o } = await supabase
      .from("offers")
      .select("contact_id, listing_id, transaction_id")
      .eq("id", entityId)
      .maybeSingle()
    buyerContactId = o?.contact_id ?? undefined
    listingId      = o?.listing_id ?? undefined
    transactionId  = o?.transaction_id ?? undefined
    if (listingId) {
      const { data: l } = await supabase
        .from("listings")
        .select("seller_contact_id")
        .eq("id", listingId)
        .maybeSingle()
      sellerContactId = l?.seller_contact_id ?? undefined
      if (sellerContactId && buyerContactId) {
        // The one representation read (lib/transactions/buyer-representation.ts) — "buyer_stage is
        // set" was always true (column DEFAULT), so outside buyers got our portal cards.
        const { readBuyerRepresentation } = await import("@/lib/transactions/buyer-representation")
        const rep = await readBuyerRepresentation(supabase as any, { contactId: buyerContactId, brokerageId })
        for (const r of rep.refusals) console.error(`[emitOfferEvent] offer ${entityId}: ${r}`)
        if (!rep.ours) buyerContactId = undefined  // outside buyer — no buyer-side client rail
      }
    }
  } catch { /* best-effort enrichment */ }

  // Row already written above → skipInsert (fan-out only).
  const { emitKernelEvent } = await import("./emit")
  await emitKernelEvent({
    event,
    brokerageId,
    entityType:      "offer",
    entityId,
    contactId:       buyerContactId,
    buyerContactId,
    sellerContactId,
    listingId,
    transactionId,
    agentUserId:     actorUserId,
    metadata,
    skipInsert:      true,
  }).catch(() => {})
}

// ─── 1. LOAD OFFER WORKSPACE ──────────────────────────────────────────────────
// Returns a single offer with related listing and contact for the detail page.

export async function loadOfferWorkspace(offerId: string): Promise<KernelOfferResult<{
  offer:    OfferRow
  listing:  { id: string; address: string; list_price: number; seller_contact_id: string | null } | null
  contact:  { id: string; first_name: string; last_name: string; email: string | null; phone: string | null } | null
  history:  OfferRow[]
}>> {
  if (!isValidUUID(offerId)) return { success: false, error: "Invalid offer ID" }
  const supabase = await createClient()

  const { data: offer, error } = await supabase
    .from("offers")
    .select("*")
    .eq("id", offerId)
    .single()

  if (error || !offer) return { success: false, error: error?.message ?? "Offer not found" }

  const [listingResult, contactResult, historyRows] = await Promise.all([
    offer.listing_id
      ? supabase.from("listings")
          .select("id, address, list_price, seller_contact_id")
          .eq("id", offer.listing_id)
          .single()
      : Promise.resolve({ data: null, error: null }),

    offer.contact_id
      ? supabase.from("contacts")
          .select("id, first_name, last_name, email, phone")
          .eq("id", offer.contact_id)
          .single()
      : Promise.resolve({ data: null, error: null }),

    loadCounterChain(supabase, offer as { id: string; brokerage_id: string | null; parent_offer_id: string | null }),
  ])

  return {
    success: true,
    data: {
      offer:   offer as unknown as OfferRow,
      listing: listingResult.data as { id: string; address: string; list_price: number; seller_contact_id: string | null } | null,
      contact: contactResult.data as { id: string; first_name: string; last_name: string; email: string | null; phone: string | null } | null,
      history: historyRows,
    },
  }
}

/** The whole negotiation: walk up to the root offer, then every counter below it. Tenant-pinned; a refused read is logged. */
async function loadCounterChain(
  supabase: Awaited<ReturnType<typeof createClient>>,
  offer: { id: string; brokerage_id: string | null; parent_offer_id: string | null },
): Promise<OfferRow[]> {
  if (!offer.brokerage_id) return []
  const read = () => supabase.from("offers").select("*").eq("brokerage_id", offer.brokerage_id as string)
  let rootId = offer.id
  let parentId = offer.parent_offer_id
  for (let hop = 0; parentId && hop < 12; hop++) {
    const { data, error } = await read().eq("id", parentId).maybeSingle()
    if (error || !data) { console.error("[offers] the counter chain could not be read:", error?.message ?? "parent missing"); break }
    rootId = data.id as string
    parentId = data.parent_offer_id as string | null
  }
  const rows: OfferRow[] = []
  let ids = [rootId]
  const first = await read().eq("id", rootId)
  rows.push(...((first.data ?? []) as unknown as OfferRow[]))
  for (let hop = 0; ids.length && hop < 12; hop++) {
    const { data, error } = await read().in("parent_offer_id", ids)
    if (error) { console.error("[offers] the counter chain could not be read:", error.message); break }
    const next = ((data ?? []) as unknown as OfferRow[]).filter((r) => !rows.some((x) => x.id === r.id))
    rows.push(...next)
    ids = next.map((r) => r.id)
  }
  return rows.sort((a, b) => (a.current_round ?? 1) - (b.current_round ?? 1))
}

// ─── 2. LOAD OFFERS FOR LISTING (seller view) ─────────────────────────────────

export async function loadOffersForListing(listingId: string): Promise<KernelOfferResult<OfferRow[]>> {
  if (!isValidUUID(listingId)) return { success: false, error: "Invalid listing ID" }
  const supabase = await createClient()

  const { data, error } = await supabase
    .from("offers")
    .select("*")
    .eq("listing_id", listingId)
    .not("status", "in", '("rejected","withdrawn")')
    .order("submitted_at", { ascending: false })

  if (error) return { success: false, error: error.message }
  return { success: true, data: (data ?? []) as unknown as OfferRow[] }
}

// ─── 3. LOAD OFFERS FOR BUYER (buyer view) ────────────────────────────────────

export async function loadOffersForBuyer(contactId: string): Promise<KernelOfferResult<OfferRow[]>> {
  if (!isValidUUID(contactId)) return { success: false, error: "Invalid contact ID" }
  const supabase = await createClient()

  const { data, error } = await supabase
    .from("offers")
    .select("*")
    .eq("contact_id", contactId)
    .order("submitted_at", { ascending: false })

  if (error) return { success: false, error: error.message }
  return { success: true, data: (data ?? []) as unknown as OfferRow[] }
}

// ─── 4. RECORD OFFER SUBMITTED ────────────────────────────────────────────────
// Marks an offer as submitted + emits OFFER_OS_SUBMITTED.

export async function recordOfferSubmitted(params: {
  offerId:    string
  agentId:    string
  brokerageId: string
}): Promise<KernelOfferResult<{ offerId: string }>> {
  const { offerId, agentId, brokerageId } = params
  if (!isValidUUID(offerId)) return { success: false, error: "Invalid offer ID" }

  const supabase = await createClient()

  const { error } = await supabase
    .from("offers")
    .update({ status: "submitted", submitted_at: new Date().toISOString() })
    .eq("id", offerId)

  if (error) return { success: false, error: error.message }

  await emitOfferEvent({
    event:       KernelEvent.OFFER_OS_SUBMITTED,
    brokerageId,
    entityId:    offerId,
    actorUserId: agentId,
  }).catch(() => {})

  return { success: true, data: { offerId } }
}

// ─── 5. RECORD AI SINGLE ANALYSIS ────────────────────────────────────────────
// Writes AI analysis into offers.ai_analysis (jsonb). Emits OFFER_OS_AI_ANALYZED.

export async function recordOfferAiAnalysis(params: {
  offerId:         string
  agentId:         string
  brokerageId:     string
  analysis:        string
  strengthScore:   number
  netToSeller:     number
  recommendation:  string
}): Promise<KernelOfferResult<{ offerId: string }>> {
  const { offerId, agentId, brokerageId, analysis, strengthScore, netToSeller, recommendation } = params
  if (!isValidUUID(offerId)) return { success: false, error: "Invalid offer ID" }

  const supabase = await createClient()

  const { error } = await supabase
    .from("offers")
    .update({
      ai_analysis: {
        analysis_type:    "single",
        ai_recommendation: analysis,
        net_to_seller:    netToSeller,
        strength_score:   strengthScore,
        analyzed_at:      new Date().toISOString(),
        analyzed_by_user: agentId,
      },
      ai_recommendation:     recommendation.substring(0, 500),
      seller_net_estimate:   netToSeller,
      ai_extraction_status:  "completed",
    })
    .eq("id", offerId)

  if (error) return { success: false, error: error.message }

  await emitOfferEvent({
    event:       KernelEvent.OFFER_OS_AI_ANALYZED,
    brokerageId,
    entityId:    offerId,
    actorUserId: agentId,
    metadata:    { strength_score: strengthScore, net_to_seller: netToSeller },
  }).catch(() => {})

  return { success: true, data: { offerId } }
}

// ─── 6. COMPARE OFFERS (seller-side AI) ──────────────────────────────────────
// TOMBSTONE (orphan doctrine §1.1, wave 55): compareOffersForListing deleted —
// SURVIVOR: lib/offers/offer-analyzer.ts:60 (analyzeAndCompareOffers), called
// from app/actions/seller-offers.ts:triggerOfferComparison. Two writers of
// `offer_comparison` for the SAME feature (rank a listing's pending offers by
// net-to-seller) had grown up side by side: this one did the net-sheet math
// only and emitted OFFER_OS_AI_COMPARED (signal_registry disposition
// "feed_only", zero consumers); the survivor additionally calls the model for
// a real recommendation/ranking rationale and emits OFFER_COMPARISON_GENERATED,
// which IS handled (listing_concierge -> campaign_orchestrator, a gated seller
// message — lib/kernel/event-reactor.ts, lib/kernel/signal-routing.ts). This
// one also had no live caller anywhere outside its own re-export from
// lib/kernel/index.ts — an orphan, not a second entry point. Merged onto the
// survivor FIRST (this file's only real advantage): the insert now
// `.select("id").single()`s its own row and returns `comparisonId`, and the
// kernel-event metadata now carries `comparison_id` — both now at
// lib/offers/offer-analyzer.ts:206-228. NOT carried over: `agent_id: agentId`
// here was a raw users.id written into a column that FKs agents(id)
// (agents.id and users.id are DISJOINT, CLAUDE.md §3) — the survivor already
// resolves this correctly via resolveAgentIdInBrokerage — and the insert's
// `{ data }` was destructured without `error` (CLAUDE.md §3: a swallowed
// refusal degrades silently), which the survivor already reads and logs.
// The OFFER_OS_AI_COMPARED signal is retired with it — tombstoned at
// lib/kernel/events.ts, lib/kernel/signal-registry.ts,
// lib/kernel/signal-routing.ts and lib/kernel/event-reactor.ts (no other
// emitter existed).

// ─── 7. COUNTER OFFER ────────────────────────────────────────────────────────
// Creates a new offers row with offer_type='counter' + parent_offer_id.
// (offer_counters table does NOT exist — counter history lives in offers table.)
//
// THE ONE COUNTER WRITER (wave 96, lane 96A — CLAUDE.md §1 merge). The slide-over's
// app/actions/seller-offers.ts sendCounterOffer was a second writer of the same row;
// it is now a thin gate that delegates here. What it had and this lacked was merged
// ONTO this survivor first: the listing check (a counter is refused unless the parent
// sits on the listing the caller named), the earnest-money and response-deadline
// terms, uploaded_by (users.id — the person who typed it), the tenant-scoped parent
// update, ONE status for a freshly issued counter ("submitted" — the slide-over's,
// which every open-offer reader already admits), and the OFFER_COUNTER_SENT fan-out:
// the event the cooperating-agent copy keys on (lib/offers/outside-agent-record.ts
// COOPERATING_AGENT_COPY_EVENTS), so a counter issued from the approvals queue, by
// voice or from the signed-counter recorder now copies the outside buyer's agent
// exactly as the slide-over's always did. OFFER_OS_COUNTERED still emits (its feed).

/** The status a freshly issued counter is written with — one spelling (CLAUDE.md §6). */
export const COUNTER_ISSUED_STATUS = "submitted"

export async function issueCounterOffer(params: {
  offerId:         string
  agentId:         string
  brokerageId:     string
  counterPrice?:   number
  closingDate?:    string
  earnestMoney?:   number
  contingencies?:  string[]
  possessionTerms?: string
  notes?:          string
  /** ISO deadline for the other side's answer — the cooperating agent's copy names it. */
  responseDeadline?: string
  /** When set, the parent must sit on this listing (the slide-over's gate). */
  listingId?:      string
  /** users.id of the person issuing the counter (uploaded_by + the event actor). */
  actorUserId?:    string
}, client?: SupabaseClient): Promise<KernelOfferResult<{ counterId: string; round: number; warning?: string }>> {
  const { offerId, agentId, brokerageId, counterPrice, closingDate, earnestMoney, contingencies, possessionTerms, notes, responseDeadline } = params
  if (!isValidUUID(offerId)) return { success: false, error: "Invalid offer ID" }
  if (params.listingId !== undefined && !isValidUUID(params.listingId)) return { success: false, error: "Invalid ID" }

  // client-param overload: a caller-supplied client (e.g. the sessionless voice
  // webhook's service client, AFTER its own guard) runs the SAME transition;
  // every existing caller keeps the auth-cookie client + RLS unchanged.
  const supabase = client ?? await createClient()

  const parentColumns = `id, offer_price, current_round, listing_id, contact_id, brokerage_id, ${COUNTER_CARRIED_COLUMNS.join(", ")}`
  const { data: offer, error: parentReadError } = await supabase
    .from("offers")
    .select(parentColumns)
    .eq("id", offerId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle<Record<string, any>>()

  if (parentReadError) return { success: false, error: `Offer could not be read: ${parentReadError.message}` }
  if (!offer) return { success: false, error: "Offer not found" }
  if (params.listingId !== undefined && (offer as any).listing_id !== params.listingId) return { success: false, error: "Forbidden" }

  // AGENT-CONCESSION GATE (wave 146, lane 146I — owner ruling 4: "block unauthorized commitment"). A counter carries the chain's
  // terms forward; while an agent concession promised on that chain awaits the broker's decision, the counter would commit it.
  // The offer is already proven to be in this brokerage (the read above is brokerage-pinned), so the concession ledger — a
  // finance table an agent's own client may not read — is read on the service client, tenant-pinned; a refused read refuses.
  {
    const { unauthorizedConcessionsOnOfferChain, unauthorizedConcessionRefusal } = await import("@/lib/commission/agent-concession")
    const pending = await unauthorizedConcessionsOnOfferChain(createServiceClient() as any, { brokerageId, offerId })
    if (!pending.ok) return { success: false, error: pending.error }
    if (pending.unauthorized.length > 0) return { success: false, error: unauthorizedConcessionRefusal(pending.unauthorized, "This counter") }
  }

  const nextRound = ((offer as any).current_round ?? 1) + 1
  const now = new Date().toISOString()

  const { data: counter, error } = await supabase
    .from("offers")
    .insert({
      // Unchanged terms carry forward from the offer being countered; only the
      // terms this counter names replace them (lib/transactions/contract-terms.ts).
      ...carryCounterTerms(offer, {
        closing_date:     closingDate,
        earnest_money:    earnestMoney,
        contingencies:    contingencies,
        possession_terms: possessionTerms,
      }),
      listing_id:      (offer as any).listing_id,
      contact_id:      (offer as any).contact_id,
      brokerage_id:    brokerageId,
      agent_id:        agentId,
      uploaded_by:     params.actorUserId ?? null,
      parent_offer_id: offerId,
      offer_type:      "counter",
      current_round:   nextRound,
      offer_price:     counterPrice ?? (offer as any).offer_price,
      notes:           notes ?? null,
      status:          COUNTER_ISSUED_STATUS,
      response_deadline: responseDeadline ?? null,
      ai_extraction_status: "manual",
      submitted_at:    now,
      created_at:      now,
      updated_at:      now,
    })
    .select("id")
    .single()

  if (error || !counter) return { success: false, error: error?.message ?? "Counter creation failed" }

  // The original offer is always the parent root and stays part of the
  // executed contract — we do NOT mark it superseded when a counter is
  // issued. We DO set has_counter=true (the agent-UI checkbox signal that a
  // counter exists) and status='countered' so any "open offers" filter still
  // sees that this offer received a counter. The counter row already exists, so a
  // refusal here does not undo the send: it is READ and returned as a warning.
  const { error: counteredFlagErr } = await supabase
    .from("offers")
    .update({ status: "countered", has_counter: true, updated_at: now })
    .eq("id", offerId)
    .eq("brokerage_id", brokerageId)
  if (counteredFlagErr) console.error(`[issueCounterOffer] parent ${offerId} not marked countered:`, counteredFlagErr.message)

  const actor = params.actorUserId ?? agentId
  await emitOfferEvent({
    event:       KernelEvent.OFFER_OS_COUNTERED,
    brokerageId,
    entityId:    counter.id,
    actorUserId: actor,
    metadata:    { parent_offer_id: offerId, round: nextRound, counter_price: counterPrice },
  }).catch(() => {})
  // Canonical fan-out: lifecycle event + staff notification + portal updates, and
  // the cooperating buyer's agent's copy, which names the response deadline.
  await emitOfferEvent({
    event:       KernelEvent.OFFER_COUNTER_SENT,
    brokerageId,
    entityId:    counter.id,
    actorUserId: actor,
    metadata: {
      listing_id:        (offer as any).listing_id ?? null,
      parent_offer_id:   offerId,
      counter_price:     counterPrice ?? (offer as any).offer_price,
      round:             nextRound,
      response_deadline: responseDeadline ?? null,
    },
  }).catch(() => {})

  return {
    success: true,
    data: {
      counterId: counter.id,
      round: nextRound,
      ...(counteredFlagErr ? { warning: `The counter was sent, but the original offer still reads its old status: ${counteredFlagErr.message}` } : {}),
    },
  }
}

// ─── 8. RESPOND TO COUNTER (buyer-side) ──────────────────────────────────────
// Buyer accepts or rejects the seller's counter. Delegates to buyer-offer handler.

export async function respondToCounter(params: {
  counterId:   string
  agentId:     string
  brokerageId: string
  response:    "accept" | "reject" | "counter_back"
  counterPrice?: number
  notes?:      string
}): Promise<KernelOfferResult<{ offerId: string }>> {
  const { counterId, agentId, brokerageId, response, counterPrice, notes } = params
  if (!isValidUUID(counterId)) return { success: false, error: "Invalid counter ID" }

  const { respondToCounter: buyerRespondToCounter } = await import("@/app/actions/buyer-offer/respond-to-counter")
  const result = await buyerRespondToCounter({
    offerId:     counterId,
    response,
    userId:      agentId,
    counterTerms: counterPrice ? { counter_price: counterPrice, notes } : undefined,
  })

  if (!result.success) return { success: false, error: result.error }

  await emitOfferEvent({
    event:       KernelEvent.OFFER_OS_COUNTER_RESPONDED,
    brokerageId,
    entityId:    counterId,
    actorUserId: agentId,
    metadata:    { response, counter_price: counterPrice },
  }).catch(() => {})

  // Sprint 8 outcome loop:
  //   accept       → outcome 'accepted'
  //   reject       → outcome 'rejected'
  //   counter_back → chain continues, no outcome yet
  if (response === "accept")      void recordOutcomeForOfferSafe(counterId, "accepted")
  else if (response === "reject") void recordOutcomeForOfferSafe(counterId, "rejected")

  return { success: true, data: { offerId: counterId } }
}

// ─── 9. ACCEPT OFFER ─────────────────────────────────────────────────────────
// Sets status='accepted', responded_at=now(). Emits OFFER_OS_ACCEPTED.
// (accepted_at column does NOT exist — use responded_at)

export async function acceptOffer(params: {
  offerId:     string
  agentId:     string
  brokerageId: string
}, client?: SupabaseClient): Promise<KernelOfferResult<{ offerId: string }>> {
  const { offerId, agentId, brokerageId } = params
  if (!isValidUUID(offerId)) return { success: false, error: "Invalid offer ID" }

  // client-param overload (see issueCounterOffer) — default stays the cookie client.
  const supabase = client ?? await createClient()

  const { data: offer } = await supabase
    .from("offers")
    .select("id, listing_id, contact_id, offer_price, closing_date, transaction_id")
    .eq("id", offerId)
    .single()

  if (!offer) return { success: false, error: "Offer not found" }

  // AGENT-CONCESSION GATE (wave 146, lane 146I — owner ruling 4): accepting makes the contract, so an agent concession on the
  // chain that still awaits the broker's decision would be committed by it. Tenant-pinned on the caller's brokerage; a refused
  // read refuses (fail closed). Read on the service client (the concession ledger is a finance table).
  {
    const { unauthorizedConcessionsOnOfferChain, unauthorizedConcessionRefusal } = await import("@/lib/commission/agent-concession")
    const pending = await unauthorizedConcessionsOnOfferChain(createServiceClient() as any, { brokerageId, offerId })
    if (!pending.ok) return { success: false, error: pending.error }
    if (pending.unauthorized.length > 0) return { success: false, error: unauthorizedConcessionRefusal(pending.unauthorized, "Accepting this offer") }
  }

  const { error } = await supabase
    .from("offers")
    .update({ status: "accepted", responded_at: new Date().toISOString() })
    .eq("id", offerId)

  if (error) return { success: false, error: error.message }

  // Reject all other still-open offers on same listing. 'submitted' is the
  // status BOTH intake rails write for received offers (app/api/offers/upload
  // + lib/inbound-mail/offer-intake.ts — it is also the column default), so
  // omitting it stranded competing intake offers as open after an accept.
  if ((offer as any).listing_id) {
    const { error: siblingRejectErr } = await supabase
      .from("offers")
      .update({ status: "rejected" })
      .eq("listing_id", (offer as any).listing_id)
      .neq("id", offerId)
      .in("status", ["pending", "submitted", "countered"])
    if (siblingRejectErr) console.error(`[kernel/offers] competing offers on the listing NOT marked rejected after acceptance: ${siblingRejectErr.message}`)
  }

  // Update linked transaction if present
  if ((offer as any).transaction_id) {
    const { error: underContractErr } = await supabase
      .from("transactions")
      .update({
        status:         "under_contract",
        purchase_price: (offer as any).offer_price,
        contract_date:  new Date().toISOString().split("T")[0],
        close_date:     (offer as any).closing_date ?? null,
      })
      .eq("id", (offer as any).transaction_id)
    if (underContractErr) console.error(`[kernel/offers] offer accepted but the linked transaction was NOT moved under contract: ${underContractErr.message}`)
  }

  await emitOfferEvent({
    event:       KernelEvent.OFFER_OS_ACCEPTED,
    brokerageId,
    entityId:    offerId,
    actorUserId: agentId,
    metadata:    { listing_id: (offer as any).listing_id, contact_id: (offer as any).contact_id },
  }).catch(() => {})

  // Sprint 8 — close the negotiation learning loop. Idempotent and
  // failure-isolated; never blocks the offer acceptance.
  void recordOutcomeForOfferSafe(offerId, "accepted")

  return { success: true, data: { offerId } }
}

// ─── 10. REJECT OFFER ────────────────────────────────────────────────────────
// Sets status='rejected', responded_at=now(), notes=reason.
// (rejection_reason column does NOT exist — use notes)

export async function rejectOffer(params: {
  offerId:     string
  agentId:     string
  brokerageId: string
  reason?:     string
}, client?: SupabaseClient): Promise<KernelOfferResult<{ offerId: string }>> {
  const { offerId, agentId, brokerageId, reason } = params
  if (!isValidUUID(offerId)) return { success: false, error: "Invalid offer ID" }

  // client-param overload (see issueCounterOffer) — default stays the cookie client.
  const supabase = client ?? await createClient()

  const { error } = await supabase
    .from("offers")
    .update({
      status:       "rejected",
      responded_at: new Date().toISOString(),
      notes:        reason ?? null,   // rejection_reason does NOT exist
    })
    .eq("id", offerId)

  if (error) return { success: false, error: error.message }

  await emitOfferEvent({
    event:       KernelEvent.OFFER_OS_REJECTED,
    brokerageId,
    entityId:    offerId,
    actorUserId: agentId,
    metadata:    { reason: reason ?? null },
  }).catch(() => {})

  void recordOutcomeForOfferSafe(offerId, "rejected")

  return { success: true, data: { offerId } }
}

// ─── 11. WITHDRAW OFFER (buyer-side) ─────────────────────────────────────────

export async function withdrawOffer(params: {
  offerId:     string
  agentId:     string
  brokerageId: string
  reason?:     string
}, client?: SupabaseClient): Promise<KernelOfferResult<{ offerId: string }>> {
  const { offerId, agentId, brokerageId, reason } = params
  if (!isValidUUID(offerId)) return { success: false, error: "Invalid offer ID" }

  // client-param overload (see issueCounterOffer) — default stays the cookie client.
  const supabase = client ?? await createClient()

  // MERGED (wave 155, lane 155R29) from the retired app/actions/buyer-offer/track-offer-lifecycle.ts withdrawOffer twin, which
  // this survivor lacked: (1) only a still-OPEN offer may be withdrawn — an accepted / rejected / expired / voided / already
  // withdrawn offer is refused, never rewritten; (2) the update is pinned to the tenant and COUNTED (CLAUDE.md §3: a zero-row
  // update resolves with no error, so a wrong-tenant or closed offer used to report success); (3) the buyer.offer.withdrawn
  // lifecycle activity is filed — getOfferLifecycleState derives the state from activities, so without it a withdrawn offer
  // still read PENDING to convert-to-transaction and the expiry sweep.
  const { data: withdrawn, error } = await supabase
    .from("offers")
    .update({
      status:       "withdrawn",
      responded_at: new Date().toISOString(),
      notes:        reason ?? null,
    })
    .eq("id", offerId)
    .eq("brokerage_id", brokerageId)
    .not("status", "in", "(accepted,rejected,withdrawn,expired,voided)")
    .select("id")

  if (error) return { success: false, error: error.message }
  if (!withdrawn || withdrawn.length === 0) {
    return { success: false, error: "Offer not found in your brokerage, or it is no longer open — nothing was withdrawn" }
  }

  const { OFFER_EVENT } = await import("@/lib/buyer-offer/offer-lifecycle")
  const { error: lifecycleError } = await supabase.from("activities").insert({
    brokerage_id: brokerageId,
    activity_type: OFFER_EVENT.WITHDRAWN,
    title:        "Offer withdrawn",
    description:  reason ?? "Offer withdrawn",
    notes:        JSON.stringify({ offer_id: offerId, new_state: "WITHDRAWN", reason: reason ?? null }),
    status:       "completed",
    entity_type:  "offer",
    entity_id:    offerId,
  })
  // The offer row already moved; a lost lifecycle row is said, never swallowed (§3).
  if (lifecycleError) console.error(`[kernel/offers] withdrawOffer ${offerId}: offers.status moved but the ${OFFER_EVENT.WITHDRAWN} activity did NOT land:`, lifecycleError.message)

  await emitOfferEvent({
    event:       KernelEvent.OFFER_OS_WITHDRAWN,
    brokerageId,
    entityId:    offerId,
    actorUserId: agentId,
    metadata:    { reason: reason ?? null },
  }).catch(() => {})

  void recordOutcomeForOfferSafe(offerId, "withdrawn")

  return { success: true, data: { offerId } }
}

// ─── UTILITY: GET COUNTER HISTORY ────────────────────────────────────────────
// Returns the full negotiation chain rooted at a given offer ID (or any offer in the chain).

export async function getOfferNegotiationHistory(offerId: string): Promise<KernelOfferResult<OfferRow[]>> {
  if (!isValidUUID(offerId)) return { success: false, error: "Invalid offer ID" }
  const supabase = await createClient()

  // Fetch the root offer (could be the original or any counter in the chain)
  const { data: root } = await supabase
    .from("offers")
    .select("id, parent_offer_id, brokerage_id")
    .eq("id", offerId)
    .single()

  const rootId = (root as any)?.parent_offer_id ?? offerId

  // tenant anchor (scope burn-down): the chain query is pinned to the validated
  // root offer's brokerage — a counter chain never spans tenants.
  let chainQuery = supabase
    .from("offers")
    .select("*")
    .or(`id.eq.${rootId},parent_offer_id.eq.${rootId}`)
    .order("current_round", { ascending: true })
  if ((root as any)?.brokerage_id) chainQuery = chainQuery.eq("brokerage_id", (root as any).brokerage_id)
  const { data, error } = await chainQuery

  if (error) return { success: false, error: error.message }
  return { success: true, data: (data ?? []) as unknown as OfferRow[] }
}
