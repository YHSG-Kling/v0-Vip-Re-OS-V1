"use server"
import { resolveAgentId, resolveAgentIdInBrokerage } from "@/lib/kernel/agent-identity"
import { resolveAgreedCommission, resolveClosingCosts } from "@/lib/offers/net-sheet-calc"
import { deriveNetSheetClosingCostSection, disclosedBuyerAgentCommissionNote } from "@/lib/offers/seller-closing-costs"

/**
 * System 5.3: CMA & Listing Presentation Engine
 * Net Sheet Calculator
 * 
 * Calculates seller proceeds for multiple scenarios.
 * DOES NOT advance journey - only emits completion signals.
 */

import { createClient } from "@/lib/supabase/server"
import { isValidUUID } from "@/lib/validations"
import { getFinancialDefaults } from "@/lib/brokerage/get-brokerage-settings"
import { sellerNetScenario, scenarioPrice, type SellerNetScenario, type AgreedCommission as EngineAgreedCommission } from "@/lib/calculators/engine"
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
  
  // Costs. WAVE 156 (lane 156H, round 4): nothing here has a default. The two rates are PERCENTS of price and are the AGENT's
  // stated assumption — shown as the agent's estimate with the date it was prepared. Absent, the listing commission comes from
  // the executed listing agreement, else the listing record's rate, else the brokerage's configured commission structure, else
  // it is ASKED for; the buyer-broker side is never assumed. Closing costs in dollars: absent → the brokerage's configured
  // percent, else the reviewed regional convention (REGIONAL_CONVENTION_CITATION), else ASKED for.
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

/** One scenario — the engine's shape (lib/calculators/engine.ts SellerNetScenario): `netProceeds` is null and `missing` says
 *  what to enter when a figure is absent. */
export type NetSheetScenario = SellerNetScenario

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
    const financialDefaults = await getFinancialDefaults(brokerageId)

    const closingCostPercent = financialDefaults.closing_cost_percent

    // ── Money correctness: this sheet used to price NOTHING the seller agreed to.
    // It charged the brokerage's DEFAULT commission rates, defaulted closing costs
    // to a flat brokerage percent, and had no transaction-fee line at all — so a
    // flat-fee listing or a $395 brokerage fee simply did not appear. The three
    // other net sheets already resolve these; this one now shares their resolvers.
    const [{ data: nsListing }, { data: nsAgreement }] = await Promise.all([
      supabase.from("listings").select("state, commission_rate").eq("id", input.listingId).maybeSingle(),
      supabase
        .from("listing_agreements")
        .select("listing_commission_rate, buyer_commission_rate, total_commission_rate, commission_is_flat_fee, commission_flat_amount, seller_transaction_fee, has_commission_adjustment, adjustment_type, adjustment_value, adjustment_value_type")
        .eq("listing_id", input.listingId)
        // WAVE 158 (158F): only an EXECUTED agreement is contract-backed; a draft's rate is not the seller's agreed term.
        .not("fully_executed_at", "is", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ])

    const nsAgreed = resolveAgreedCommission({
      agreement: nsAgreement ?? null,
      listingCommissionRatePercent: (nsListing?.commission_rate as number | null) ?? null,
      referencePrice: input.salePrice,
    })
    // The AGREED seller transaction fee — a flat dollar charge that does not scale.
    const nsTransactionFee = Number(nsAgreement?.seller_transaction_fee ?? 0) || 0
    const nsListingState = (nsListing?.state as string | null) ?? null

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

    // Calculate scenarios — every one through the ONE engine (lib/calculators/engine.ts sellerNetScenario → runCalculator).
    // WAVE 156 (lane 156H, round 4): the listing commission is, in order, the executed agreement, the agent's stated rate, the
    // listing record's rate, the brokerage's configured structure (its GROSS rate — the agent-split rates that priced this sheet
    // before were the agent's share, not the seller's cost), or ASKED for. Never a house number.
    const confirmed = !nsAgreed.isEstimate && !nsAgreed.missing
    const pctOf = (rateDecimal: number) => Math.round(rateDecimal * 100 * 10_000) / 10_000
    const engineAgreed: EngineAgreedCommission | null = confirmed
      ? (nsAgreed.isFlatFee
          ? { listingRatePct: null, flatAmount: nsAgreed.flatAmount, label: nsAgreed.label }
          : { listingRatePct: pctOf(nsAgreed.rate), flatAmount: null, label: nsAgreed.label })
      // WAVE 158 (158F) TOMBSTONE: the listing record's rate and the brokerage's structure were priced here AS the agreed
      // commission. Neither is signed. SURVIVOR: with no executed agreement, a rate the agent typed (input, or the listing record's
      // rate the agent entered) is an EXAMPLE, priced as the agent's estimate and labelled so (calculateScenario agentKeys).
      : null
    const nsInput: NetSheetInput = input.listingCommissionRate == null && !confirmed && nsAgreed.source === "template"
      ? { ...input, listingCommissionRate: pctOf(nsAgreed.rate) }
      : input
    const scenarios: NetSheetScenario[] = []
    const preparedOn = new Date().toISOString().slice(0, 10)
    const nsCtx = { agreed: engineAgreed, agreementConfirmed: confirmed, transactionFee: nsTransactionFee, state: nsListingState, brokeragePercent: closingCostPercent, preparedOn }
    scenarios.push(calculateScenario("Primary Scenario", input.salePrice, nsInput, nsCtx))
    if (input.alternatePrice && input.alternatePrice > 0) {
      scenarios.push(calculateScenario("Alternate Scenario", input.alternatePrice, nsInput, nsCtx))
    }
    scenarios.push(calculateScenario(`Conservative (-${SCENARIO_OFFSET_PCT}%)`, scenarioPrice(input.salePrice, -SCENARIO_OFFSET_PCT), nsInput, nsCtx))
    scenarios.push(calculateScenario(`Optimistic (+${SCENARIO_OFFSET_PCT}%)`, scenarioPrice(input.salePrice, SCENARIO_OFFSET_PCT), nsInput, nsCtx))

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

/** The scenario spread, in whole percent of the primary price — a presentation choice, not a market figure. */
const SCENARIO_OFFSET_PCT = 5

/**
 * One net sheet scenario. Pure — all brokerage data is resolved upstream in generateNetSheet.
 *
 * TOMBSTONE (wave 156, lane 156H, round 4) — lib/cma/net-sheet-math.ts (computeNetSheetScenario) is DELETED; this delegated to it with the
 * brokerage's agent-split rates on both sides and a closing-cost percent fallback. SURVIVOR: lib/calculators/engine.ts:815
 * sellerNetScenario → runCalculator("seller_net_sheet"). Closing costs are still tiered by the canonical resolver per scenario
 * price (entered → brokerage's configured percent → the reviewed regional convention), and with none of those the figure is
 * ASKED for — the scenario's net is then null and `missing` names it.
 */
function calculateScenario(
  scenarioName: string,
  salePrice: number,
  input: NetSheetInput,
  ctx: {
    agreed: EngineAgreedCommission | null
    agreementConfirmed: boolean
    transactionFee: number
    state: string | null
    brokeragePercent: number
    preparedOn: string
  },
): NetSheetScenario {
  const closing = resolveClosingCosts({
    explicitAmount: input.closingCosts,
    brokerageClosingCostPercent: ctx.brokeragePercent,
    regionalMidpoint: deriveNetSheetClosingCostSection(salePrice, ctx.state)?.midpoint ?? null,
    salePrice,
  })
  const agentKeys = [
    ...(!ctx.agreed && input.listingCommissionRate != null ? ["listingCommissionPct"] : []),
    ...(!ctx.agreementConfirmed && input.buyerCommissionRate != null ? ["buyerBrokerCompPct"] : []),
  ]
  const s = sellerNetScenario(scenarioName, {
    salePrice,
    listingCommissionPct: ctx.agreed ? null : input.listingCommissionRate,
    buyerBrokerCompPct: ctx.agreementConfirmed ? null : input.buyerCommissionRate,
    closingCosts: closing.missing ? null : closing.amount,
    mortgagePayoff: input.mortgagePayoffAmount ?? input.mortgageBalance ?? 0,
    propertyTaxes: input.propertyTaxes, hoaFees: input.hoaFees, repairCredits: input.repairCredits,
    sellerConcessions: input.sellerConcessions, transactionFee: ctx.transactionFee || null, creditsToSeller: input.creditsToSeller,
  }, { audience: "internal", agreedCommission: ctx.agreed, estimateKeys: agentKeys, closingCostsEstimate: closing.isEstimate })
  // Label each figure the agent did not take from a document: the agent's estimate WITH its date, the closing cost's source.
  s.assumptions = s.assumptions.map((a) =>
    agentKeys.includes(a.key) ? { ...a, display: a.key === "listingCommissionPct" ? `${a.display} — an example the agent entered as of ${ctx.preparedOn}, not an agreed rate` : `${a.display} — the agent's estimate as of ${ctx.preparedOn}` }
    : a.key === "titleEscrowFees" && closing.isEstimate
      ? { ...a, display: `${a.display} — ${closing.label}${closing.source === "regional_estimate" ? ` (${REGIONAL_CONVENTION_CITATION})` : ""}` }
      : a)
  return s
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
  mortgagePayoff: number
  agentCommission: number
  closingCosts: number
  estimatedNet: number
  notes?: string
}

export async function shareNetSheetToPortal(params: {
  listingId: string
  contactId: string
  netSheetData: NetSheetPortalData
}): Promise<{ success: boolean; error?: string }> {
  try {
    if (!isValidUUID(params.listingId)) return { success: false, error: "Invalid listing ID" }
    if (!isValidUUID(params.contactId)) return { success: false, error: "Invalid contact ID" }

    const supabase = await createClient()

    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { success: false, error: "Not authenticated" }

    const { data: agent } = await supabase
      .from("users")
      .select("brokerage_id")
      .eq("id", user.id)
      .maybeSingle()
    const brokerageId = (agent as { brokerage_id: string | null } | null)?.brokerage_id ?? null

    // Scoped whenever the tenant is known — one agents row per (user, brokerage).
    const agentRecordId = brokerageId
      ? await resolveAgentIdInBrokerage(supabase, user.id, brokerageId)
      : await resolveAgentId(supabase, user.id)
    if (!agentRecordId) {
      return { success: false, error: "No agent profile for this user — the net sheet was not shared to the portal." }
    }

    return await withReceipt({ brokerageId, userId: user.id, agentId: agentRecordId, action: "seller.net_sheet.share_to_portal", subject: { type: "contact", id: params.contactId }, riskClass: "COMMUNICATION", detail: { listing_id: params.listingId } }, async () => {
    const message =
      `Based on a sale price of ${formatCurrency(params.netSheetData.estimatedSalePrice)}, ` +
      `your estimated net proceeds are ${formatCurrency(params.netSheetData.estimatedNet)}. ` +
      `This includes ${formatCurrency(params.netSheetData.agentCommission)} in commission, ` +
      `${formatCurrency(params.netSheetData.closingCosts)} in closing costs, and a ` +
      `${formatCurrency(params.netSheetData.mortgagePayoff)} mortgage payoff. ` +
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
        net_sheet: params.netSheetData,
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
      description: `Estimated net: ${formatCurrency(params.netSheetData.estimatedNet)}`,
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
  netSheetData: NetSheetPortalData
  agentName: string
}): Promise<string> {
  const { generateText } = await import("ai")

  const { text } = await generateText({
    model: "anthropic/claude-opus-4-6" as any,
    prompt: `Write a warm, plain-language explanation of a seller net sheet for a real estate client.
Keep it conversational, reassuring, and under 150 words.

Net sheet details:
- Sale price: ${formatCurrency(params.netSheetData.estimatedSalePrice)}
- Mortgage payoff: ${formatCurrency(params.netSheetData.mortgagePayoff)}
- Commission: ${formatCurrency(params.netSheetData.agentCommission)}
- Closing costs: ${formatCurrency(params.netSheetData.closingCosts)}
- Estimated net: ${formatCurrency(params.netSheetData.estimatedNet)}

Agent's name: ${params.agentName}

Write as if ${params.agentName} is explaining this to their seller client.
No jargon. No fine print. Just clarity and confidence.`,
  })

  return text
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
