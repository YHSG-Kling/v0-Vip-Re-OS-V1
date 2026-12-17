"use server"
import { resolveAgentId, resolveAgentIdInBrokerage } from "@/lib/kernel/agent-identity"
import { buildSellerNetOptions, resolveSellerCommissionTerm, signedCommissionFromAgreement, sellerNetPricePoints, settlementFigureText, EXECUTED_AGREEMENT_COLUMNS, REGIONAL_BAND_REFERENCE_NOTE, type SellerNetOption, type SellerCommissionTerm, type SettlementKnownInput, type SellerNetLineKey } from "@/lib/offers/net-sheet-calc"
import { deriveNetSheetClosingCostSection, disclosedBuyerAgentCommissionNote } from "@/lib/offers/seller-closing-costs"

/**
 * System 5.3: CMA & Listing Presentation Engine
 * Net Sheet Calculator
 * 
 * Calculates seller proceeds for multiple scenarios.
 * DOES NOT advance journey - only emits completion signals.
 */

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { isValidUUID } from "@/lib/validations"
import { REGIONAL_CONVENTION_CITATION } from "@/lib/offers/regional-closing-costs"

/** WAVE 155 (lane 155R12): ONE action-ledger receipt per user-initiated write, through the one helper (lib/kernel/action-ledger.ts
 *  ledgerSessionAction) with NO key — recording only, so a second save runs again and leaves a second receipt. Tenant and actor are
 *  the SESSION's (each caller resolves them). The helper answers `{ success, error }` WITHOUT running only when it refused the
 *  claim; callers here read their own result shape, so only that refusal maps through `refused` — a run's value is returned as is.
 *  A caller with NO tenant (platform staff) has no valid receipt row: never invented (CLAUDE.md §4) — it runs exactly as before. */
async function withReceipt<T, R>(rc: { brokerageId: string | null; userId: string; agentId?: string | null; action: string; subject: { type: string; id?: string | null; ref?: string | null }; riskClass: string; detail?: Record<string, unknown> }, run: () => Promise<T>, refused: (error: string) => R): Promise<T | R> {
  if (!rc.brokerageId) return run()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const out = await ledgerSessionAction({ brokerageId: rc.brokerageId, action: rc.action, actor: { type: "user", userId: rc.userId, agentId: rc.agentId ?? null }, subject: rc.subject, riskClass: rc.riskClass, reasonCode: "HUMAN_REQUESTED", detail: rc.detail ?? null }, () => { ran = true; return run() })
  return ran ? out as T : refused((out as { error?: string }).error ?? "The action was not recorded, so it did not run.")
}

export interface NetSheetInput {
  listingId: string
  contactId: string
  agentId: string
  
  // Sale scenarios
  salePrice: number
  alternatePrice?: number // For "what if" scenarios
  
  // Costs. WAVE 156 (lane 156H, round 4): nothing here has a default. (158F follow-up) The listing commission is the EXECUTED
  // agreement's; with none, the rate the agent typed is an EXAMPLE labelled with the date it was prepared; the buyer-broker side
  // is never assumed (and never added on top of a signed TOTAL). Closing costs in dollars are the agent's quote; absent, the line is
  // NOT PROVIDED and the regional band is shown only as a cited reference range. A blank payoff is NOT PROVIDED, never 0.
  listingCommissionRate?: number
  buyerCommissionRate?: number
  closingCosts?: number
  /** Prorations the buyer reimburses at closing — a CREDIT to the seller. */
  creditsToSeller?: number
  
  // Existing mortgage
  mortgageBalance?: number
  mortgagePayoffAmount?: number
  
  // Other costs
  propertyTaxes?: number
  hoaFees?: number
  repairCredits?: number
  sellerConcessions?: number
}

export interface NetSheetResult {
  success: boolean
  netSheetId?: string
  scenarios?: NetSheetScenario[]
  expiresAt?: string
  error?: string
  /** Post-NAR-settlement disclosure for the SELLER's sheet: the buyer-agent share
   *  disclosed on the accepted offer, when that offer names the seller as its
   *  payer. Null when no accepted offer discloses one — never an assumed co-op
   *  split (lib/offers/seller-closing-costs.ts:disclosedBuyerAgentCommissionNote). */
  disclosedBuyerAgentCommissionNote?: string | null
  /** The date the agent's stated assumptions were prepared (YYYY-MM-DD). */
  assumptionsAsOf?: string
}

/** One scenario — THE ONE producer's option (lib/offers/net-sheet-calc.ts SellerNetOption) with its name. `proceedsBeforeMissing`
 *  is printed only with `proceedsLabel`; a line nobody provided is `not_provided` with no amount. */
export type NetSheetScenario = SellerNetOption & { scenarioName: string; netProceeds: number; regionalBandReference: string | null }

/**
 * NET SHEET VALIDITY: 90 days from generation
 */
const NET_SHEET_VALIDITY_DAYS = 90

/**
 * Generate net sheet with multiple scenarios
 */
export async function generateNetSheet(input: NetSheetInput): Promise<NetSheetResult> {
  try {
    // Validation
    if (!isValidUUID(input.listingId)) {
      return { success: false, error: "Invalid listing ID" }
    }
    if (!isValidUUID(input.contactId)) {
      return { success: false, error: "Invalid contact ID" }
    }
    if (!isValidUUID(input.agentId)) {
      return { success: false, error: "Invalid agent ID" }
    }
    if (!input.salePrice || input.salePrice <= 0) {
      return { success: false, error: "Invalid sale price" }
    }

    const supabase = await createClient()
    // WAVE 155 (lane 155R12): no session gate stood here (a public endpoint); the siblings' exact gate (the session user).
    const { data: { user: sessionUser } } = await supabase.auth.getUser()
    if (!sessionUser) return { success: false, error: "Not authenticated" }

    // pass 13: callers pass MIXED id classes (the presentation tab sends
    // listing.agent_id = agents.id; direct actions send users.id). Resolve both
    // once — the users lookup below and the activities.agent_user_id stamps
    // (users FK) need the auth users.id or they fail outright.
    const { data: nsIdRow } = await supabase
      .from("agents").select("user_id, brokerage_id")
      .or(`id.eq.${input.agentId},user_id.eq.${input.agentId}`)
      .maybeSingle()
    const nsAgentUserId = nsIdRow?.user_id ?? input.agentId

    // Get agent's brokerage for commission structure
    const { data: profile } = await supabase
      .from("users")
      .select("brokerage_id")
      .eq("id", nsAgentUserId)
      .maybeSingle()

    const brokerageId = profile?.brokerage_id ?? nsIdRow?.brokerage_id
    if (!brokerageId) {
      return { success: false, error: "Agent brokerage not found" }
    }

    // The tenant here is the one the caller's RLS-scoped reads above resolved for that agent (finding: from an argument, not the session).
    return await withReceipt({ brokerageId: brokerageId as string, userId: sessionUser.id, action: "seller.net_sheet.generate", subject: { type: "listing", id: input.listingId }, riskClass: "LOW_RISK_WRITE", detail: { contact_id: input.contactId } }, async (): Promise<NetSheetResult> => {
    // WAVE 158 (lane 158F, owner ruling "commission rate should only be for an example"). TOMBSTONE: the brokerage's default
    // commission structure was fetched here and priced the seller's commission when no agreement was on file. A house default is
    // not a seller's agreement. SURVIVOR: the EXECUTED listing agreement read below; anything else is an example, labelled so.
    // (158F follow-up) TOMBSTONE: the brokerage's configured closing-cost PERCENT (getFinancialDefaults) and the regional band's
    // midpoint priced the closing line. SURVIVOR: the agent's quote only; the band is a cited reference range, never added.
    const [{ data: nsListing, error: nsListingError }, { data: nsAgreement, error: nsAgreementError }, { data: nsCma, error: nsCmaError }] = await Promise.all([
      supabase.from("listings").select("state").eq("id", input.listingId).maybeSingle(),
      supabase
        .from("listing_agreements")
        .select(`${EXECUTED_AGREEMENT_COLUMNS}, seller_transaction_fee`)
        .eq("listing_id", input.listingId)
        // WAVE 158 (158F): only an EXECUTED agreement is contract-backed; a draft's rate is not the seller's agreed term.
        .not("fully_executed_at", "is", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.from("cma_reports").select("recommended_price, price_range_low, price_range_high").eq("listing_id", input.listingId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ])
    if (nsListingError) return { success: false, error: `The listing could not be read: ${nsListingError.message}` }
    if (nsAgreementError) return { success: false, error: `The listing agreement could not be read: ${nsAgreementError.message}` }
    if (nsCmaError) return { success: false, error: `The CMA could not be read: ${nsCmaError.message}` }

    // The AGREED seller transaction fee — a flat dollar charge that does not scale.
    const nsTransactionFee = nsAgreement ? Number((nsAgreement as { seller_transaction_fee?: number | null }).seller_transaction_fee ?? 0) || 0 : 0
    const nsListingState = (nsListing?.state as string | null) ?? null
    const nsCmaRange = nsCma ? { low: (nsCma as { price_range_low?: number | null }).price_range_low ?? null, mid: (nsCma as { recommended_price?: number | null }).recommended_price ?? null, high: (nsCma as { price_range_high?: number | null }).price_range_high ?? null } : null

    // ── POST-NAR-SETTLEMENT DISCLOSURE ON THE SELLER'S OWN SHEET (wave 26) ────
    // §5 keeps commission off the AGENT-facing display. This is a SELLER
    // document about the SELLER's money: where the accepted offer records the
    // seller as the payer of the buyer-agent share, that share is a cost the
    // seller bears, and omitting it makes the net-proceeds headline wrong by
    // exactly that amount. Disclosing it here is the seller's own figure, not a
    // commission readout for an agent.
    //
    // HONEST BY CONSTRUCTION — disclosedBuyerAgentCommissionNote returns null
    // unless disclosed_commission_payer is literally 'seller' AND a real pct or
    // flat figure is on the offer. It never derives an assumed co-op split, so a
    // pre-listing CMA net sheet (no accepted offer) simply carries no note.
    // disclosed_commission_payer's CHECK admits buyer|either|split|seller, so
    // the payer test is exhaustive over the live vocabulary.
    let nsDisclosedBuyerAgentNote: string | null = null
    {
      const { data: nsAcceptedOffer, error: nsOfferErr } = await supabase
        .from("offers")
        .select("disclosed_buyer_commission_pct, disclosed_buyer_commission_flat, disclosed_commission_payer")
        .eq("listing_id", input.listingId)
        .eq("status", "accepted")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle()
      // supabase-js RESOLVES refusals. A refused read is not "nothing was
      // disclosed" — say so rather than silently dropping a disclosure.
      if (nsOfferErr) {
        console.error("[net-sheet] accepted-offer disclosure read refused — the buyer-agent disclosure line is NOT on this sheet:", nsOfferErr.message)
      } else if (nsAcceptedOffer) {
        nsDisclosedBuyerAgentNote = disclosedBuyerAgentCommissionNote(nsAcceptedOffer)
      }
    }

    // Emit start event.
    //
    // TENANT — AND WHY THE TRIGGER COULD NOT SUPPLY IT HERE.
    //
    // `activities` carries `activities_set_brokerage` (BEFORE INSERT), so this
    // table reads as netted. But the trigger is **SECURITY INVOKER**
    // (`prosecdef = false`): each of its lookups runs under the RLS of whoever is
    // inserting, and `supabase` here is the SESSION client. Its first matching
    // branch is `contact_id → contacts`, and `contacts` RLS gives a
    // `user_type = 'agent'` caller `agent_read_own_contacts` ONLY — the contacts
    // assigned to their own `agents.id`. This action never reads `contacts` at
    // all, so nothing establishes that the caller can see the seller it is
    // writing about.
    //
    // The chain is ELSIF, which is what makes it sharp: `contact_id IS NOT NULL`
    // MATCHES, the SELECT returns no row, and the chain STOPS — it never falls
    // through to `agent_user_id`, which this row also carries and which the same
    // caller *could* have read (`users_same_brokerage_select`). Proven live: a
    // row carrying both anchors, inserted by a caller who cannot read the
    // contact, is refused 23502 while the identical row with an explicit stamp
    // lands.
    //
    // And `activities.brokerage_id` is NOT NULL, so this was never a hidden row —
    // the net sheet's start/completion events were REFUSED, silently, for every
    // agent working a colleague's seller. `brokerageId` is already resolved 40
    // lines above from the acting agent's `users.brokerage_id`, which is the
    // exact expression the readers of this table compare.
    const { error: nsStartError } = await supabase.from("activities").insert({
      brokerage_id: brokerageId,
      activity_type: "seller.net_sheet.started",
      listing_id: input.listingId,
      contact_id: input.contactId,
      agent_user_id: nsAgentUserId,
      metadata: {
        sale_price: input.salePrice,
        alternate_price: input.alternatePrice
      }
    })
    // Destructured: supabase-js RESOLVES a refused insert, so the bare `await`
    // this replaced reported success over a row that was never written.
    if (nsStartError) {
      console.error("[net-sheet] seller.net_sheet.started NOT recorded:", nsStartError.message)
    }

    // Calculate scenarios — every one through THE ONE producer (lib/offers/net-sheet-calc.ts:892 buildSellerNetOptions).
    // Commission: the EXECUTED agreement, else the rate the agent typed LABELLED an example, else not provided. Price points: the
    // primary (and alternate) price the agent named, then the CMA's own low / recommended / high, else labelled illustrations of
    // the typed price (sellerNetPricePoints) — never an unlabelled ±5%.
    const preparedOn = new Date().toISOString().slice(0, 10)
    const signed = signedCommissionFromAgreement(nsAgreement as never, input.salePrice)
    const commission = resolveSellerCommissionTerm({ signed, enteredPct: signed ? null : input.listingCommissionRate ?? null, enteredBy: `the agent (as of ${preparedOn})` })
    const named = [{ name: "Primary Scenario", price: input.salePrice, source: "the price the agent entered" }, ...(input.alternatePrice && input.alternatePrice > 0 ? [{ name: "Alternate Scenario", price: input.alternatePrice, source: "the alternate price the agent entered" }] : [])]
    const points = sellerNetPricePoints({ cma: nsCmaRange, typedPrice: input.salePrice }).filter((pt) => !(pt.basis === "typed_illustration" && pt.pricePoint === "target"))
    const nsCtx = { commission, signedIncludesBuyer: !!signed?.includesBuyerBroker, transactionFee: nsTransactionFee, state: nsListingState, preparedOn }
    const scenarios: NetSheetScenario[] = [
      ...named.map((n) => calculateScenario(n.name, n.price, n.source, n.name, input, nsCtx)),
      ...points.map((pt) => calculateScenario(pt.label, pt.price, pt.source, pt.label, input, nsCtx)),
    ]

    // Calculate expiration (90 days)
    const expiresAt = new Date()
    expiresAt.setDate(expiresAt.getDate() + NET_SHEET_VALIDITY_DAYS)

    const netSheetId = crypto.randomUUID()

    // Emit completion event. Same tenant, same reason — see the start event above.
    const { error: nsDoneError } = await supabase.from("activities").insert({
      brokerage_id: brokerageId,
      activity_type: "seller.net_sheet.completed",
      listing_id: input.listingId,
      contact_id: input.contactId,
      agent_user_id: nsAgentUserId,
      metadata: {
        net_sheet_id: netSheetId,
        scenario_count: scenarios.length,
        primary_net_proceeds: scenarios[0].netProceeds,
        primary_proceeds_label: scenarios[0].proceedsLabel,
        missing: scenarios[0].missing,
        expires_at: expiresAt.toISOString(),
        validity_days: NET_SHEET_VALIDITY_DAYS
      }
    })
    if (nsDoneError) {
      console.error("[net-sheet] seller.net_sheet.completed NOT recorded:", nsDoneError.message)
    }

    // GOVERNANCE VOCABULARY. The row above says `seller.net_sheet.completed`, but
    // the net-sheet validator that gates the seller's decision reads
    // `seller.net_sheet.generated` / `.regenerated` and nothing else. Nothing wrote
    // either one, so deriveNetSheetValidityFromEvents always came back null and
    // every listing reported "Net sheet not yet generated" no matter how many net
    // sheets had been produced. logNetSheetActivity is the canonical writer of that
    // vocabulary; this is its call site. Best-effort — the net sheet is already
    // built, and a missing governance row must not fail it.
    try {
      const { logNetSheetActivity } = await import("@/app/actions/seller-decision-governance")
      const gov = await logNetSheetActivity({
        listing_id: input.listingId,
        event_type: "generated",
        validity_days: NET_SHEET_VALIDITY_DAYS,
        metadata: { net_sheet_id: netSheetId, expires_at: expiresAt.toISOString() },
      })
      if (!gov.success) {
        console.error("[net-sheet] governance row NOT written:", gov.error)
      }
    } catch (err) {
      console.error("[net-sheet] governance row NOT written:", err)
    }

    return {
      success: true,
      netSheetId,
      scenarios,
      expiresAt: expiresAt.toISOString(),
      // Null when nothing real is disclosed — the sheet then carries no line,
      // which is the honest state, not a missing feature.
      disclosedBuyerAgentCommissionNote: nsDisclosedBuyerAgentNote,
      assumptionsAsOf: preparedOn,
    }
    }, (error) => ({ success: false as const, error }))
  } catch (error: any) {
    console.error("[System 5.3] Net sheet generation error:", error)
    return {
      success: false,
      error: error.message || "Failed to generate net sheet"
    }
  }
}

/**
 * One net sheet scenario. Pure — all brokerage data is resolved upstream in generateNetSheet.
 *
 * TOMBSTONE (wave 156, lane 156H, round 4) — lib/cma/net-sheet-math.ts (computeNetSheetScenario) is DELETED.
 * TOMBSTONE (wave 158, 158F follow-up) — this delegated to lib/calculators/engine.ts sellerNetScenario with a tiered closing cost
 * (entered → the brokerage's configured percent → the regional band midpoint), `?? 0` for a payoff nobody gave, and ±5%
 * "Conservative" / "Optimistic" multipliers. SURVIVOR: lib/offers/net-sheet-calc.ts:892 buildSellerNetOptions (+ sellerNetPricePoints).
 */
function calculateScenario(
  scenarioName: string,
  salePrice: number,
  priceSource: string,
  priceLabel: string,
  input: NetSheetInput,
  ctx: { commission: SellerCommissionTerm; signedIncludesBuyer: boolean; transactionFee: number; state: string | null; preparedOn: string },
): NetSheetScenario {
  const you = (name: string): SettlementKnownInput["source"] => ({ kind: "user_entered", name })
  const known: Partial<Record<Exclude<SellerNetLineKey, "commission">, SettlementKnownInput>> = {}
  const put = (k: Exclude<SellerNetLineKey, "commission">, v: number | undefined | null, name: string) => { if (typeof v === "number" && Number.isFinite(v)) known[k] = { amount: v, source: you(name) } }
  put("closingCosts", input.closingCosts, `Title / settlement quote the agent entered (as of ${ctx.preparedOn})`)
  put("mortgagePayoff", input.mortgagePayoffAmount ?? input.mortgageBalance, "Mortgage payoff the agent entered")
  put("propertyTaxes", input.propertyTaxes, "Property-tax proration the agent entered")
  put("hoa", input.hoaFees, "HOA dues the agent entered")
  put("repairCredits", input.repairCredits, "Repair credits the agent entered")
  put("sellerCredits", input.sellerConcessions, "Seller concessions the agent entered")
  put("creditsToSeller", input.creditsToSeller, "Prorations the buyer reimburses")
  if (ctx.transactionFee > 0) put("transactionFee", ctx.transactionFee, "Brokerage transaction fee per the signed listing agreement")
  if (typeof input.buyerCommissionRate === "number" && input.buyerCommissionRate > 0) {
    put("buyerBrokerComp", Math.round(salePrice * input.buyerCommissionRate) / 100, `Buyer-broker compensation — ${input.buyerCommissionRate}%, the agent's estimate as of ${ctx.preparedOn}, not an agreed rate`)
  }
  const sheet = buildSellerNetOptions({ prices: [{ pricePoint: "target", price: salePrice, source: priceSource, label: priceLabel }], state: ctx.state, commission: ctx.commission, known })
  const o = sheet.options[0]
  const band = deriveNetSheetClosingCostSection(salePrice, ctx.state)
  return {
    ...o, scenarioName, netProceeds: o.proceedsBeforeMissing,
    // Shown beside the closing line as a cited reference — never part of the proceeds.
    regionalBandReference: band ? `${band.regionLabel}: ${band.low.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })}–${band.high.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })}. ${REGIONAL_BAND_REFERENCE_NOTE} Source: ${REGIONAL_CONVENTION_CITATION}.` : null,
    missing: [...o.missing, ...sheet.refusals],
  }
}

/**
 * Check if net sheet is still valid (within 90 days)
 */
export async function isNetSheetValid(listingId: string): Promise<boolean> {
  try {
    if (!isValidUUID(listingId)) {
      return false
    }

    const supabase = await createClient()

    // Find most recent net sheet completion
    const { data: events } = await supabase
      .from("activities")
      .select("created_at, metadata")
      .eq("listing_id", listingId)
      .eq("activity_type", "seller.net_sheet.completed")
      .order("created_at", { ascending: false })
      .limit(1)

    if (!events || events.length === 0) {
      return false
    }

    const latestEvent = events[0]
    const createdAt = new Date(latestEvent.created_at)
    const now = new Date()
    const daysSinceCreation = Math.floor((now.getTime() - createdAt.getTime()) / (1000 * 60 * 60 * 24))

    return daysSinceCreation <= NET_SHEET_VALIDITY_DAYS
  } catch (error) {
    console.error("[System 5.3] Net sheet validation error:", error)
    return false
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Seller Portal: Share net sheet as a transparency update
// ─────────────────────────────────────────────────────────────────────────────

function formatCurrency(n: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n)
}

export interface NetSheetPortalData {
  estimatedSalePrice: number
  /** WAVE 158 (158F follow-up): null = NOT PROVIDED (never printed as $0). */
  mortgagePayoff: number | null
  agentCommission: number | null
  closingCosts: number | null
  estimatedNet: number
  /** The qualifier that travels with estimatedNet (lib/offers/net-sheet-calc.ts sellerProceedsLabel). */
  proceedsLabel?: string
  notProvided?: string[]
  notes?: string
}

/** A portal figure: "$12,300", or "not provided" for a figure nobody supplied. */
function portalFigure(n: number | null | undefined): string {
  return typeof n === "number" && Number.isFinite(n) ? formatCurrency(n) : settlementFigureText({ status: "not_provided", label: "", ask: "" })
}

/**
 * WAVE 159 (lane 159F3, R2E-09 / R2E-10) — THE LISTING DOOR for the seller's net sheet: who may explain it with the model or put it
 * on the seller's portal. Session → seat → reach over THIS listing, before any model call or write:
 *   · the SESSION user and tenant (never a body's — CLAUDE.md §4); no session, or no tenant, refuses;
 *   · the listing read INSIDE that tenant (service client, after the session is confirmed), with its agent and its seller;
 *   · reach through the ONE rule (lib/auth/agent-work-oversight.ts assertWorksAgentRecord): the listing's agent, their team lead,
 *     their office's broker, the tenant owner, or a coordinator the listing is assigned to. The compliance officer reviews listings
 *     and does not explain or share a seller's figures (a read, never this act). Fail closed: a refused read refuses, in words.
 * `contactId` (the share) must be the listing's OWN seller — never another contact's portal.
 * Was: generateNetSheetExplanation had NO authentication at all (an anonymous POST spent a model with free text in the prompt, on
 * no tenant's meter); shareNetSheetToPortal took the contact and the listing from the caller with no reach check.
 */
async function listingSellerDoor(listingId: string, act: string): Promise<
  | { ok: true; userId: string; brokerageId: string; firstName: string | null; listing: { id: string; agent_id: string | null; seller_contact_id: string | null } }
  | { ok: false; error: string }
> {
  if (!isValidUUID(listingId)) return { ok: false, error: "That listing could not be identified, so nothing was done." }
  const session = await createClient()
  const { data: { user } } = await session.auth.getUser()
  if (!user) return { ok: false, error: "Please sign in again — nothing was done." }
  const svc = createServiceClient()
  const { data: seat, error: seatError } = await svc.from("users").select("brokerage_id, user_type, first_name").eq("id", user.id).maybeSingle()
  if (seatError) return { ok: false, error: "Your account could not be read, so nothing was done." }
  const seatRow = seat as { brokerage_id?: string | null; user_type?: string | null; first_name?: string | null } | null
  const brokerageId = seatRow?.brokerage_id ?? null
  if (!brokerageId) return { ok: false, error: `Only the listing's agent or their broker can ${act}.` }
  const { data: listingRow, error: listingError } = await svc.from("listings").select("id, agent_id, seller_contact_id").eq("id", listingId).eq("brokerage_id", brokerageId).maybeSingle()
  if (listingError) return { ok: false, error: "The listing could not be read, so nothing was done." }
  const listing = listingRow as { id: string; agent_id: string | null; seller_contact_id: string | null } | null
  if (!listing) return { ok: false, error: "That listing is not in your brokerage." }
  const { assertWorksAgentRecord } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertWorksAgentRecord(svc as never, { userId: user.id, brokerageId, userType: seatRow?.user_type ?? null }, { kind: "listing", id: listing.id, agentId: listing.agent_id }, "listing")
  if (!reach.ok) return { ok: false, error: `${reach.error} Only the listing's agent or their broker can ${act}.` }
  if (reach.basis.startsWith("compliance officer")) return { ok: false, error: `A compliance officer reviews listings; only the listing's agent or their broker can ${act}.` }
  return { ok: true, userId: user.id, brokerageId, firstName: seatRow?.first_name ?? null, listing }
}

/** What the seller's portal prints for a figure the server cannot derive (X2-08) — never the browser's number, never $0. */
const NOT_ESTIMATED = "not estimated"

/**
 * WAVE 159 (lane 159X2, X2-08) — the seller-portal figures, recomputed on the SERVER from the listing's own inputs through THE ONE
 * calculator (lib/offers/net-sheet-calc.ts). Read inside the session tenant the listing door already proved; a refused read
 * refuses (never an invented figure). The price is the listing's list price; the commission is the EXECUTED agreement's (an
 * unexecuted or absent agreement → not estimated); the agreed seller transaction fee is a known line; the payoff and closing costs
 * are never stored server-side, so the proceeds carry the calculator's own "before …" qualifier.
 */
async function serverNetSheetFigures(
  svc: ReturnType<typeof createServiceClient>,
  args: { listingId: string; brokerageId: string },
): Promise<{ ok: true; figures: { listPrice: number | null; estimatedNet: number | null; commission: number | null; priceText: string; netText: string; commissionText: string; proceedsLabel: string } } | { ok: false; error: string }> {
  const [{ data: lst, error: lstErr }, { data: agr, error: agrErr }] = await Promise.all([
    svc.from("listings").select("list_price, state").eq("id", args.listingId).eq("brokerage_id", args.brokerageId).maybeSingle(),
    svc.from("listing_agreements").select(`${EXECUTED_AGREEMENT_COLUMNS}, seller_transaction_fee`).eq("listing_id", args.listingId).not("fully_executed_at", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ])
  if (lstErr) return { ok: false, error: "The listing could not be read, so nothing was shared." }
  if (agrErr) return { ok: false, error: "The listing agreement could not be read, so nothing was shared." }
  const listRow = lst as { list_price?: number | string | null; state?: string | null } | null
  const price = Number(listRow?.list_price ?? NaN)
  if (!Number.isFinite(price) || price <= 0) {
    return { ok: true, figures: { listPrice: null, estimatedNet: null, commission: null, priceText: "a price not yet set on the listing", netText: NOT_ESTIMATED, commissionText: NOT_ESTIMATED, proceedsLabel: "Estimated proceeds" } }
  }
  const signed = signedCommissionFromAgreement(agr as never, price)
  const commissionTerm = resolveSellerCommissionTerm({ signed, enteredPct: null, enteredBy: null })
  const fee = agr ? Number((agr as { seller_transaction_fee?: number | null }).seller_transaction_fee ?? 0) || 0 : 0
  const known: Partial<Record<Exclude<SellerNetLineKey, "commission">, SettlementKnownInput>> = {}
  if (fee > 0) known.transactionFee = { amount: fee, source: { kind: "user_entered", name: "Brokerage transaction fee per the signed listing agreement" } }
  const sheet = buildSellerNetOptions({ prices: [{ pricePoint: "target", price, source: "the listing's list price", label: "List price" }], state: listRow?.state ?? null, commission: commissionTerm, known })
  const opt = sheet.options[0]
  const commissionLine = opt?.lines.find((l) => l.key === "commission") ?? null
  const commission = commissionLine && commissionLine.figure.status === "provided" ? commissionLine.figure.amount : null
  return {
    ok: true,
    figures: {
      listPrice: price,
      estimatedNet: opt ? opt.proceedsBeforeMissing : null,
      commission,
      priceText: `the list price of ${formatCurrency(price)}`,
      netText: opt ? formatCurrency(opt.proceedsBeforeMissing) : NOT_ESTIMATED,
      commissionText: commission === null ? NOT_ESTIMATED : formatCurrency(commission),
      proceedsLabel: oneLine(opt?.proceedsLabel, 160) || "Estimated proceeds",
    },
  }
}

/** The free-text qualifier the producer wrote, as one short line (it rides into a prompt and a portal message). */
function oneLine(s: string | null | undefined, max: number): string {
  return String(s ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, max)
}

export async function shareNetSheetToPortal(params: {
  listingId: string
  contactId: string
  netSheetData: NetSheetPortalData
}): Promise<{ success: boolean; error?: string }> {
  try {
    if (!isValidUUID(params.listingId)) return { success: false, error: "Invalid listing ID" }
    if (!isValidUUID(params.contactId)) return { success: false, error: "Invalid contact ID" }

    // WAVE 159 (lane 159F3, R2E-10): the listing door first — session tenant, reach over THIS listing — and the contact must be
    // the listing's own seller. Nothing is written for anyone else's portal.
    const door = await listingSellerDoor(params.listingId, "share a net sheet to the seller's portal")
    if (!door.ok) return { success: false, error: door.error }
    if (!door.listing.seller_contact_id || door.listing.seller_contact_id !== params.contactId) {
      return { success: false, error: "A net sheet goes only to this listing's own seller — that contact is not the seller on this listing, so nothing was shared." }
    }

    const supabase = await createClient()
    const user = { id: door.userId }
    const brokerageId: string | null = door.brokerageId

    // Scoped whenever the tenant is known — one agents row per (user, brokerage).
    const agentRecordId = brokerageId
      ? await resolveAgentIdInBrokerage(supabase, user.id, brokerageId)
      : await resolveAgentId(supabase, user.id)
    if (!agentRecordId) {
      return { success: false, error: "No agent profile for this user — the net sheet was not shared to the portal." }
    }

    // WAVE 159 (lane 159X2, X2-08 / R2E-10b): THE SELLER'S PORTAL SHOWS THE SERVER'S FIGURES, NEVER THE BROWSER'S. Every dollar
    // figure below used to be the agent's browser payload, printed verbatim on the seller's portal under "Your Estimated Net
    // Proceeds". They are now RECOMPUTED here from the listing's own inputs (list price, state, the EXECUTED listing agreement and
    // its agreed transaction fee) through THE ONE calculator (lib/offers/net-sheet-calc.ts buildSellerNetOptions +
    // signedCommissionFromAgreement + resolveSellerCommissionTerm — never a second formula). A figure the server cannot derive (the
    // payoff and the closing costs are typed by the agent and never stored; a price or commission the listing does not carry) is
    // printed "not estimated" — the browser's number is never used, and is not stored on the row either.
    const portal = await serverNetSheetFigures(createServiceClient(), { listingId: params.listingId, brokerageId: door.brokerageId })
    if (!portal.ok) return { success: false, error: portal.error }

    return await withReceipt({ brokerageId, userId: user.id, agentId: agentRecordId, action: "seller.net_sheet.share_to_portal", subject: { type: "contact", id: params.contactId }, riskClass: "COMMUNICATION", detail: { listing_id: params.listingId, figures: "server_recomputed" } }, async () => {
    const d = portal.figures
    const qualifier = d.proceedsLabel
    const message =
      `Based on ${d.priceText}: ${qualifier}: ${d.netText}. ` +
      `Commission: ${d.commissionText}. Closing costs: ${NOT_ESTIMATED}. ` +
      `Mortgage payoff: ${NOT_ESTIMATED}. ` +
      `Review the full breakdown in your portal.`

    const { error } = await supabase.from("transparency_updates").insert({
      listing_id: params.listingId,
      contact_id: params.contactId,
      agent_id: agentRecordId,
      update_type: "net_sheet",
      title: "Your Estimated Net Proceeds",
      message,
      is_visible_to_client: true,
      metadata: {
        net_sheet: { source: "server_recomputed", listPrice: d.listPrice, estimatedNet: d.estimatedNet, agentCommission: d.commission, closingCosts: null, mortgagePayoff: null, proceedsLabel: d.proceedsLabel },
        generated_at: new Date().toISOString(),
      },
    })

    if (error) return { success: false, error: error.message }

    // Log an activity so the timeline reflects this action. The portal message
    // above already checked its error; this row is what the agent and the AI
    // read back as "the net sheet was shared", so it checks its own too.
    const { error: netSheetActivityError } = await supabase.from("activities").insert({
      activity_type: "net_sheet_shared_to_portal",
      contact_id: params.contactId,
      agent_id: agentRecordId,
      brokerage_id: brokerageId,
      title: "Net sheet shared to seller portal",
      description: `${d.proceedsLabel}: ${d.netText}`,
    })
    if (netSheetActivityError) {
      console.error("[shareNetSheetToPortal] net_sheet_shared_to_portal activity REJECTED — the seller sees the net sheet but the timeline does not:", netSheetActivityError.message)
    }

    return { success: true }
    }, (error) => ({ success: false as const, error }))
  } catch (err: any) {
    console.error("[System 5.3] shareNetSheetToPortal error:", err)
    return { success: false, error: err.message || "Failed to share net sheet" }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// AI: Generate plain-language net sheet explanation for the seller
// Uses Vercel AI Gateway (no provider package needed)
// ─────────────────────────────────────────────────────────────────────────────

export async function generateNetSheetExplanation(params: {
  /** WAVE 159 (lane 159F3, R2E-09): the listing the sheet is for — the door judges reach over it. */
  listingId: string
  netSheetData: NetSheetPortalData
  /** IGNORED (kept so an older client still type-checks): the name is the SESSION user's own, never free text from a caller. */
  agentName?: string
}): Promise<{ success: boolean; text?: string; error?: string }> {
  // WAVE 159 (lane 159F3, R2E-09): authenticated, reach-gated and METERED. Was an anonymous door onto a fixed model with the
  // caller's free text in the prompt, billed to no tenant. Now: the listing door first (session tenant, reach over THIS listing);
  // the model through the one router (lib/ai/models.ts generateTextRouted) with the SESSION tenant, so affordAI's fair-use check
  // and the tenant meter (ai_tool_usage) see it; the agent's name is the session user's own; the qualifier is one short line.
  const door = await listingSellerDoor(params.listingId, "explain this net sheet")
  if (!door.ok) return { success: false, error: door.error }
  const d = params.netSheetData ?? ({} as NetSheetPortalData)
  const agentName = oneLine(door.firstName, 60) || "Your agent"
  const qualifier = oneLine(d.proceedsLabel, 120) || "Estimated proceeds"
  // Law 5: a metered model call is a consequential action — ONE receipt (session user, session tenant, the listing).
  return await withReceipt({ brokerageId: door.brokerageId, userId: door.userId, action: "seller.net_sheet.explain", subject: { type: "listing", id: door.listing.id }, riskClass: "LOW_RISK_WRITE" }, async (): Promise<{ success: boolean; text?: string; error?: string }> => {
  try {
    const { generateTextRouted } = await import("@/lib/ai/models")
    const { text } = await generateTextRouted({
      feature: "client_message",
      brokerageId: door.brokerageId,
      userId: door.userId,
      maxTokens: 400,
      prompt: `Write a warm, plain-language explanation of a seller net sheet for a real estate client.
Keep it conversational, reassuring, and under 150 words.

Net sheet details:
- Sale price: ${formatCurrency(Number(d.estimatedSalePrice))}
- Mortgage payoff: ${portalFigure(d.mortgagePayoff)}
- Commission: ${portalFigure(d.agentCommission)}
- Closing costs: ${portalFigure(d.closingCosts)}
- ${qualifier}: ${formatCurrency(Number(d.estimatedNet))}

A figure marked "not provided" has not been supplied yet — it is NOT zero. Never call the total the seller's net while any figure is
not provided; repeat the qualifier above exactly as written. Do not add, estimate or round any figure.

Agent's name: ${agentName}

Write as if ${agentName} is explaining this to their seller client.
No jargon. No fine print. Just clarity and confidence.`,
    })
    return { success: true, text }
  } catch (err) {
    return { success: false, error: err instanceof Error && /fair-use/i.test(err.message) ? err.message : "The explanation could not be written just now — try again in a moment." }
  }
  }, (error) => ({ success: false, error }))
}

// ─────────────────────────────────────────────────────────────────────────────
// Save draft explanation to ai_message_drafts for email follow-up
// ─────────────────────────────────────────────────────────────────────────────

export async function saveNetSheetEmailDraft(params: {
  contactId: string
  listingId: string
  draftBody: string
}): Promise<{ success: boolean; error?: string }> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { success: false, error: "Not authenticated" }

    const { data: agent } = await supabase
      .from("users")
      .select("brokerage_id")
      .eq("id", user.id)
      .maybeSingle()

    return await withReceipt({ brokerageId: agent?.brokerage_id ?? null, userId: user.id, action: "seller.net_sheet.save_email_draft", subject: { type: "contact", id: params.contactId }, riskClass: "LOW_RISK_WRITE", detail: { listing_id: params.listingId } }, async () => {
    const { error } = await supabase.from("ai_message_drafts").insert({
      agent_user_id: user.id,
      contact_id: params.contactId,
      listing_id: params.listingId,
      brokerage_id: agent?.brokerage_id ?? null,
      channel: "email",
      draft_subject: "Your Estimated Net Proceeds",
      draft_body: params.draftBody,
      trigger_event: "net_sheet_generated",
      status: "pending",
      context_summary: "AI-generated plain-language explanation of seller net sheet",
    })

    if (error) return { success: false, error: error.message }
    return { success: true }
    }, (error) => ({ success: false as const, error }))
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to save draft" }
  }
}

/**
 * Get net sheet expiration status
 */
export async function getNetSheetExpiration(listingId: string): Promise<{
  isValid: boolean
  daysRemaining?: number
  expiresAt?: string
  needsRenewal?: boolean
}> {
  try {
    if (!isValidUUID(listingId)) {
      return { isValid: false }
    }

    const supabase = await createClient()

    const { data: events } = await supabase
      .from("activities")
      .select("created_at, metadata")
      .eq("listing_id", listingId)
      .eq("activity_type", "seller.net_sheet.completed")
      .order("created_at", { ascending: false })
      .limit(1)

    if (!events || events.length === 0) {
      return { isValid: false, needsRenewal: true }
    }

    const latestEvent = events[0]
    const createdAt = new Date(latestEvent.created_at)
    const expiresAt = new Date(createdAt)
    expiresAt.setDate(expiresAt.getDate() + NET_SHEET_VALIDITY_DAYS)
    
    const now = new Date()
    const daysRemaining = Math.floor((expiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
    
    const isValid = daysRemaining > 0
    const needsRenewal = daysRemaining <= 7 // Warn when < 7 days remaining

    return {
      isValid,
      daysRemaining: Math.max(0, daysRemaining),
      expiresAt: expiresAt.toISOString(),
      needsRenewal
    }
  } catch (error) {
    console.error("[System 5.3] Net sheet expiration check error:", error)
    return { isValid: false, needsRenewal: true }
  }
}
