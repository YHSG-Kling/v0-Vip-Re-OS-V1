// lib/offers/net-sheet-calc.ts
//
// PURE offer net-sheet math + copy — NO server imports (no createServiceClient, no dynamic
// agent/remotion chain). Split out of lib/kernel/offer-net-sheet.ts so a CLIENT component
// (interactive-net-sheet.tsx) can import the calc without dragging the server runner's dynamic
// imports (@/lib/agents/agent-client-messages → direct-mail → @remotion/bundler) into the browser
// bundle. The server runner (lib/kernel/offer-net-sheet.ts) re-exports everything here, so existing
// importers are unchanged. SINGLE SOURCE OF TRUTH for the commission math: lib/offers/offer-math.

import { calcNetToSeller } from "@/lib/offers/offer-math"
import { citedSourceFor, applyPerUnitRule } from "@/lib/calculators/rate-sources"
import { getRegionalConventions, normalizeStateCode } from "@/lib/offers/regional-closing-costs"

// ─── Types ────────────────────────────────────────────────────────────────────

/** The seller-responsible costs that net proceeds deducts. */
export interface SellerCosts {
  /** decimal, e.g. 0.06 */
  commissionRate: number
  mortgagePayoff: number
  countyCityTaxes: number
  hoaDuesProration: number
  otherProratedFees: number
  /**
   * Brokerage transaction fee charged to the SELLER at closing — a flat dollar
   * amount, never a percentage. Distinct from agent_commission_profiles.transaction_fee
   * and agents.transaction_fee, which are AGENT-side (paid out of the agent's split)
   * and must never reduce the seller's proceeds.
   */
  transactionFee: number
  /** the buyer's requested closing-cost credit (offers.closing_cost_contribution) */
  buyerClosingCredit: number
}

export interface OfferNetInput {
  offerId: string
  buyerName: string | null
  offerPrice: number
  financingType: string | null
  buyerClosingCredit: number
}

export interface OfferNetLine {
  offerId: string
  buyerName: string | null
  offerPrice: number
  financingType: string | null
  commission: number
  mortgagePayoff: number
  countyCityTaxes: number
  hoaDuesProration: number
  otherProratedFees: number
  transactionFee: number
  buyerClosingCredit: number
  netProceeds: number
}

export interface OfferNetRanking {
  lines: OfferNetLine[]
  /** offerId of the highest sticker price */
  topByPrice: string | null
  /** offerId of the highest net proceeds */
  topByNet: string | null
  /** true when the offer that nets the most is NOT the highest-priced offer */
  netBeatsPrice: boolean
}

export interface OfferNetSheetResult {
  listingsScanned: number
  comparisonsProposed: number
  portalCardsPushed: number
}

// ─── Pure helpers ───────────────────────────────────────────────────────────────

/**
 * Net proceeds for ONE offer. REUSES calcNetToSeller (offer-analyzer) for the
 * commission + buyer-credit core, then subtracts the seller-responsible costs the
 * offer/listing rows don't carry (payoff, taxes, HOA, other).
 */
export function computeNetProceeds(
  offer: { offerPrice: number; buyerClosingCredit: number },
  costs: Omit<SellerCosts, "buyerClosingCredit">,
): number {
  const afterCommissionAndCredit = calcNetToSeller({
    offer_price: offer.offerPrice,
    closing_cost_contribution: offer.buyerClosingCredit,
    commission_rate: costs.commissionRate,
  })
  return (
    afterCommissionAndCredit -
    costs.mortgagePayoff -
    costs.countyCityTaxes -
    costs.hoaDuesProration -
    costs.otherProratedFees -
    costs.transactionFee
  )
}

/** Build a per-offer net line (the breakdown the interactive sheet renders). */
function buildNetLine(offer: OfferNetInput, costs: SellerCosts): OfferNetLine {
  const buyerClosingCredit = offer.buyerClosingCredit
  const netProceeds = computeNetProceeds(
    { offerPrice: offer.offerPrice, buyerClosingCredit },
    {
      commissionRate: costs.commissionRate,
      mortgagePayoff: costs.mortgagePayoff,
      countyCityTaxes: costs.countyCityTaxes,
      hoaDuesProration: costs.hoaDuesProration,
      otherProratedFees: costs.otherProratedFees,
      transactionFee: costs.transactionFee,
    },
  )
  return {
    offerId: offer.offerId,
    buyerName: offer.buyerName,
    offerPrice: offer.offerPrice,
    financingType: offer.financingType,
    commission: offer.offerPrice * costs.commissionRate,
    mortgagePayoff: costs.mortgagePayoff,
    countyCityTaxes: costs.countyCityTaxes,
    hoaDuesProration: costs.hoaDuesProration,
    otherProratedFees: costs.otherProratedFees,
    transactionFee: costs.transactionFee,
    buyerClosingCredit,
    netProceeds,
  }
}

/**
 * Rank offers by NET PROCEEDS and report whether the net winner differs from the price winner.
 */
export function rankOffersByNet(
  offers: OfferNetInput[],
  costs: Omit<SellerCosts, "buyerClosingCredit">,
): OfferNetRanking {
  const lines = offers.map((o) =>
    buildNetLine(o, { ...costs, buyerClosingCredit: o.buyerClosingCredit }),
  )
  if (lines.length === 0) {
    return { lines, topByPrice: null, topByNet: null, netBeatsPrice: false }
  }
  const byPrice = [...lines].sort((a, b) => b.offerPrice - a.offerPrice)[0]
  const byNet = [...lines].sort((a, b) => b.netProceeds - a.netProceeds)[0]
  return {
    lines,
    topByPrice: byPrice.offerId,
    topByNet: byNet.offerId,
    netBeatsPrice: byPrice.offerId !== byNet.offerId,
  }
}

export function fmtUsd(n: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n)
}

function labelFor(line: OfferNetLine, idx: number): string {
  return line.buyerName ?? `Offer ${String.fromCharCode(65 + idx)}`
}

/**
 * Deterministic FALLBACK copy for the gated agent comparison summary.
 */
export function composeComparisonFallback(args: {
  listingAddress: string
  ranking: OfferNetRanking
}): { agentSummary: string; sellerCardBody: string } {
  const { listingAddress, ranking } = args
  const lines = ranking.lines
  const netWinner = lines.find((l) => l.offerId === ranking.topByNet) ?? lines[0]
  const priceWinner = lines.find((l) => l.offerId === ranking.topByPrice) ?? lines[0]
  const netWinnerIdx = lines.findIndex((l) => l.offerId === ranking.topByNet)
  const priceWinnerIdx = lines.findIndex((l) => l.offerId === ranking.topByPrice)
  const netWinnerLabel = labelFor(netWinner, netWinnerIdx < 0 ? 0 : netWinnerIdx)
  const priceWinnerLabel = labelFor(priceWinner, priceWinnerIdx < 0 ? 0 : priceWinnerIdx)

  let headline: string
  if (lines.length === 1) {
    headline = `Net sheet ready for ${listingAddress}: ${netWinnerLabel} nets the seller about ${fmtUsd(netWinner.netProceeds)} after costs.`
  } else if (ranking.netBeatsPrice) {
    const delta = netWinner.netProceeds - priceWinner.netProceeds
    headline = `Offer comparison ready for ${listingAddress}: ${netWinnerLabel} nets ~${fmtUsd(delta)} more than the highest-priced offer (${priceWinnerLabel}) despite a lower price — net proceeds beat sticker price here.`
  } else {
    headline = `Offer comparison ready for ${listingAddress}: ${netWinnerLabel} is both the highest price and the highest net to the seller (${fmtUsd(netWinner.netProceeds)} after costs).`
  }

  const agentSummary = [
    headline,
    `Side-by-side net proceeds (offer price − commission − payoff − taxes − HOA − other − buyer credit):`,
    lines
      .map((l, i) => `· ${labelFor(l, i)}: ${fmtUsd(l.offerPrice)} → nets ${fmtUsd(l.netProceeds)}`)
      .join("\n"),
    `Open the interactive net sheet to adjust the payoff, taxes, HOA and commission with the seller live, then approve the portal summary.`,
  ].join("\n")

  const sellerCardBody = [
    `We compared ${lines.length === 1 ? "your offer" : `your ${lines.length} offers`} by what you actually KEEP at closing — not just the price on the page.`,
    ranking.netBeatsPrice
      ? `The offer that puts the most in your pocket isn't the highest-priced one. Your agent will walk you through the full net sheet.`
      : `Your agent has the full net sheet ready and will walk you through every number.`,
    `This is a read-only summary — nothing is decided until you and your agent talk it through.`,
  ].join(" ")

  return { agentSummary, sellerCardBody }
}

/** A stable signature of the current offer-set (sorted, order-independent) for 24h idempotency. */
export function offerSetSignature(offerIds: string[]): string {
  return [...offerIds].sort().join(",")
}

/** Default seller-responsible cost assumptions when the data isn't on file (editable starting points). */
export function defaultSellerCosts(args: {
  listPrice: number | null
  commissionRateDecimal: number
  hoaDuesMonthly: number | null
  /** Brokerage transaction fee charged to the seller — flat dollars, default 0. */
  transactionFee?: number | null
}): Omit<SellerCosts, "buyerClosingCredit"> {
  return {
    commissionRate: args.commissionRateDecimal,
    mortgagePayoff: 0,
    // WAVE 156 (lane 156H, round 4): 0 until entered — the 0.5%-of-price taxes and 1%-of-price "other fees" that stood here were
    // nobody's figures. The interactive net sheet asks for them (lib/kernel/offer-net-sheet.ts / interactive-net-sheet.tsx).
    countyCityTaxes: 0,
    hoaDuesProration: args.hoaDuesMonthly ? Math.round(args.hoaDuesMonthly) : 0,
    otherProratedFees: 0,
    transactionFee: args.transactionFee != null ? Math.round(Number(args.transactionFee)) : 0,
  }
}

// ─── Line-item PROVENANCE + confidence (the Seller Decision trust layer) ──────
//
// Every cost line knows WHERE its number came from, so the sheet can say
// "verified" vs "estimate — confirm with your agent" instead of presenting a
// default as a fact. Same discipline as the document kernel's per-field
// ledger, applied to the seller's money.

export type CostLineSource =
  | "public_record"      // pulled from a records lookup (tax data)
  | "confirmed"          // a human confirmed/entered the real figure
  | "template"           // brokerage/market template value
  | "regional_estimate"  // state-convention band (lib/offers/seller-closing-costs) — a LABELED estimate
  | "default"            // heuristic starting point — an ESTIMATE, not a fact

export type CostLineKey = "commissionRate" | "mortgagePayoff" | "countyCityTaxes" | "hoaDuesProration" | "otherProratedFees" | "transactionFee"

export type SellerCostProvenance = Record<CostLineKey, CostLineSource>

/** Everything starts as a default estimate until something better lands. */
export function defaultProvenance(): SellerCostProvenance {
  return {
    commissionRate: "template", // the brokerage's own rate — policy, not a guess
    mortgagePayoff: "default",
    countyCityTaxes: "default",
    hoaDuesProration: "default",
    otherProratedFees: "default",
    // A brokerage transaction fee is policy, not a guess — but it defaults to
    // zero, and zero is a real answer (many brokerages charge none).
    transactionFee: "template",
  }
}

export type NetSheetConfidence = "high" | "medium" | "low"

/**
 * PURE: how much can a seller trust these numbers? The PAYOFF dominates —
 * a defaulted payoff of $0 silently overstates net proceeds by the whole
 * mortgage balance (the single worst failure a net sheet can have).
 */
export function netSheetConfidence(prov: SellerCostProvenance): NetSheetConfidence {
  const strong = (s: CostLineSource) => s === "confirmed" || s === "public_record"
  if (!strong(prov.mortgagePayoff)) return "low"
  if (strong(prov.countyCityTaxes) && strong(prov.hoaDuesProration)) return "high"
  return "medium"
}

export interface NetSheetPolicyVerdict {
  decision: "green" | "amber" | "red"
  reasons: string[]
  /** the lines still carrying estimates the agent should confirm. */
  needsConfirmation: CostLineKey[]
}

/**
 * PURE: may these numbers go seller-facing? green = presentation-grade;
 * amber = usable with estimate disclosure; red = the DOLLAR FIGURES stay
 * agent-only until the payoff is real (the comparison narrative may still
 * flow — it carries no numbers).
 */
export function decideNetSheetPolicy(prov: SellerCostProvenance): NetSheetPolicyVerdict {
  const confidence = netSheetConfidence(prov)
  // regional_estimate is BETTER than a blind default (labeled state-convention
  // band) but it is still an estimate — it stays on the disclose-first list.
  const needsConfirmation = (Object.keys(prov) as CostLineKey[]).filter(
    (k) => prov[k] === "default" || prov[k] === "regional_estimate",
  )
  if (confidence === "low") {
    return {
      decision: "red",
      reasons: ["the mortgage payoff is an unconfirmed default — net figures would overstate what the seller keeps"],
      needsConfirmation,
    }
  }
  if (confidence === "medium") {
    return {
      decision: "amber",
      reasons: [`estimates remain on: ${needsConfirmation.join(", ") || "prorations"} — disclose before presenting`],
      needsConfirmation,
    }
  }
  return { decision: "green", reasons: ["payoff and prorations verified or confirmed"], needsConfirmation }
}

// ─── Counter what-if (the scenario builder's pure core) ───────────────────────

export interface CounterScenario {
  counterPrice: number
  netProceeds: number
  /** net delta vs the offer as written. */
  deltaVsOffer: number
  /** plain-language tradeoff line — factual, no persuasion. */
  explanation: string
}

/** PURE: "what if we counter at X?" — recomputed net + the tradeoff, live. */
export function counterScenario(
  offer: { offerPrice: number; buyerClosingCredit: number },
  counterPrice: number,
  costs: Omit<SellerCosts, "buyerClosingCredit">,
): CounterScenario {
  const baseNet = computeNetProceeds(offer, costs)
  const counterNet = computeNetProceeds({ offerPrice: counterPrice, buyerClosingCredit: offer.buyerClosingCredit }, costs)
  const delta = counterNet - baseNet
  const explanation =
    delta === 0
      ? `Countering at ${fmtUsd(counterPrice)} nets the same as the offer as written.`
      : delta > 0
        ? `Countering at ${fmtUsd(counterPrice)} would net ${fmtUsd(delta)} more — if the buyer accepts. Weigh that against the risk of losing them.`
        : `Countering at ${fmtUsd(counterPrice)} would net ${fmtUsd(-delta)} less than the offer as written.`
  return { counterPrice, netProceeds: counterNet, deltaVsOffer: delta, explanation }
}

// ─── AGREED COMMISSION RESOLUTION ────────────────────────────────────────────
//
// Every net sheet must price the commission the seller ACTUALLY agreed to, not a
// house default. The agreed terms live on listing_agreements (rates stored as
// PERCENT values — 3 means 3% — matching lib/revenue-protection/scorer.ts and
// app/actions/seller-cma.ts). The seller normally pays BOTH sides, so a single
// listing-side rate understates the commission and OVERSTATES the seller's net.
//
// One resolver, used by every sheet, so the CMA tab and the offers tab cannot
// quote a seller two different numbers for the same listing.

export interface AgreementCommissionFields {
  listing_commission_rate: number | null
  buyer_commission_rate: number | null
  total_commission_rate: number | null
  commission_is_flat_fee: boolean | null
  commission_flat_amount: number | null
  // ── THE NEGOTIATED CONCESSION ────────────────────────────────────────────
  // An agent who discounts a military or repeat-client seller records it HERE,
  // on the agreement, the moment the agreement is uploaded
  // (app/actions/seller-listing/execution-engine.ts:899-902). The commission
  // LEDGER row that reduces the invoice at closing
  // (`commission_adjustments`, read by the waterfall) can only be written when
  // a TRANSACTION already exists — which, for a listing that has just gone
  // live, it does not. So between "the agreement is signed" and "the deal is
  // under contract" — exactly the window in which every net sheet on this page
  // is produced — the agreement was the ONLY record of the discount, and no
  // sheet read it. Every seller net sheet quoted the FULL commission the agent
  // had already promised to cut.
  //
  // OPTIONAL on purpose: a caller whose select does not name these columns is
  // unchanged, and gets exactly the unadjusted number it got before.
  has_commission_adjustment?: boolean | null
  /** The REASON vocabulary (military, repeat_client, …) — carried for labelling only. */
  adjustment_type?: string | null
  /** The magnitude. Its UNIT is adjustment_value_type and is never assumed. */
  adjustment_value?: number | null
  /** Live CHECK: 'percent' | 'flat' (scripts/check-vocabularies.ts:853). */
  adjustment_value_type?: string | null
}

/** The two units the live CHECK allows on listing_agreements.adjustment_value_type. */
const ADJUSTMENT_VALUE_TYPES = ["percent", "flat"] as const

/**
 * How the recorded concession was (or was not) applied to the rate. NEVER
 * collapsed into "no adjustment" — a discount that could not be priced is a
 * different fact from a seller who negotiated none, and the difference is money.
 */
export type CommissionAdjustmentState =
  /** No concession is recorded on the agreement. */
  | "none"
  /** Applied: a percentage came off the total rate. */
  | "applied_percent"
  /** Applied: a flat dollar amount came off the commission. */
  | "applied_flat"
  /** Recorded, but adjustment_value_type is NULL or outside the CHECK — the unit
   *  is unknown, so applying it would be a guess about a dollar figure. */
  | "unit_unknown"
  /** Recorded with no value, or against a price of 0 for a flat amount — nothing
   *  to subtract. */
  | "not_priceable"
  /** Recorded, but the base is a flat FEE, not a rate: the concession belongs on
   *  the fee itself and this resolver will not invent that arithmetic. */
  | "flat_fee_base"

export interface AgreedCommission {
  /** Decimal rate to apply to the sale price (0.055 = 5.5%). */
  rate: number
  isFlatFee: boolean
  flatAmount: number | null
  source: CostLineSource
  /** Short provenance label for the UI — never present an estimate as a fact. */
  label: string
  /** True when no executed listing agreement backed the number. */
  isEstimate: boolean
  /** What happened to the agreement's recorded concession. See the type. */
  adjustmentState: CommissionAdjustmentState
  /** WAVE 156 (156H round 4): TRUE when no commission term is on file at all — the rate is then 0 and the line must be ASKED for. */
  missing?: boolean
  /** The rate BEFORE the concession, when one was applied; null otherwise. */
  rateBeforeAdjustment: number | null
  /**
   * TRUE when a concession IS recorded on the agreement and this resolver could
   * not price it ('unit_unknown', 'not_priceable', 'flat_fee_base'). The number
   * returned is then the UNDISCOUNTED commission, i.e. the seller's net is
   * understated — the caller must say so rather than print it flat.
   */
  adjustmentUnpriced: boolean
}

// TOMBSTONE (wave 156, lane 156H, round 4) — `FALLBACK_TOTAL_COMMISSION_RATE` (a 6% "house fallback" applied to the seller's net
// whenever no commission term was on file) stood here. SURVIVOR: resolveAgreedCommission's last branch below returns rate 0 with
// `missing: true` and a label that asks for the agreed commission — a commission is the seller's contract, never a default.

/**
 * PURE. Apply the agreement's recorded commission concession to a resolved rate,
 * HONOURING THE STORED UNIT.
 *
 * `adjustment_value` is a bare number; `adjustment_value_type` is the only thing
 * that says whether 1 means one PERCENT of the sale price or one DOLLAR. On a
 * $700,000 sale those two readings differ by roughly $6,999 in the seller's
 * pocket — which is why the unit is never assumed here. Where the ledger writer
 * falls back to "percent" when the type is absent
 * (execution-engine.ts:963, `?? "percent"`), this refuses instead: the caller is
 * told the concession could not be priced and the UNDISCOUNTED number is
 * returned, because understating a discount is a number the agent can spot and
 * fix, while silently applying the wrong unit is not.
 *
 * The concession is a CREDIT (a reduction) — that is the direction the ledger
 * writer stamps for a seller-negotiated listing concession — and the resulting
 * rate is floored at 0: a discount larger than the commission zeroes it, it
 * never pays the seller.
 */
function applyAgreementAdjustment(
  base: AgreedCommission,
  a: AgreementCommissionFields | null | undefined,
  price: number,
): AgreedCommission {
  const value = a?.adjustment_value
  // has_commission_adjustment is the agent's own "yes, there is one" flag; a
  // value without it (or vice versa) is still treated as recorded, because
  // either half alone is evidence a concession was entered.
  const recorded = !!(a && (a.has_commission_adjustment || value != null))
  if (!recorded) return base

  const unit = a?.adjustment_value_type
  const unitKnown = typeof unit === "string" && (ADJUSTMENT_VALUE_TYPES as readonly string[]).includes(unit)
  const unpriced = (state: CommissionAdjustmentState): AgreedCommission => ({
    ...base,
    adjustmentState: state,
    rateBeforeAdjustment: null,
    adjustmentUnpriced: true,
  })

  if (!unitKnown) return unpriced("unit_unknown")
  if (value == null || !Number.isFinite(Number(value))) return unpriced("not_priceable")
  if (base.isFlatFee) return unpriced("flat_fee_base")

  const v = Number(value)
  if (unit === "percent") {
    const adjusted = Math.max(0, base.rate - v / 100)
    return {
      ...base,
      rate: adjusted,
      rateBeforeAdjustment: base.rate,
      adjustmentState: "applied_percent",
      adjustmentUnpriced: false,
      label: `${base.label} · less ${v}% ${commissionConcessionLabel(a?.adjustment_type)}`,
    }
  }

  // 'flat': dollars off the commission. Expressing it as a rate needs a price to
  // divide by; without one there is nothing to express and nothing is guessed.
  if (!(price > 0)) return unpriced("not_priceable")
  const adjusted = Math.max(0, base.rate - v / price)
  return {
    ...base,
    rate: adjusted,
    rateBeforeAdjustment: base.rate,
    adjustmentState: "applied_flat",
    adjustmentUnpriced: false,
    label: `${base.label} · less ${fmtUsd(v)} ${commissionConcessionLabel(a?.adjustment_type)}`,
  }
}

/** Reason → a short human tail for the provenance label. Unknown reasons say so. */
function commissionConcessionLabel(reason: string | null | undefined): string {
  if (!reason) return "agreed concession"
  return `${reason.replace(/_/g, " ")} concession`
}

/**
 * PURE. Resolve the commission rate a seller net sheet should charge.
 * Precedence: flat fee → total rate → listing+buyer rates → listings.commission_rate
 * → house default. Anything below an executed agreement is flagged as an estimate.
 *
 * Then, and only on an agreement-backed base, the agreement's recorded concession
 * is applied through applyAgreementAdjustment above — see that function for why
 * the stored unit is honoured rather than defaulted.
 */
export function resolveAgreedCommission(args: {
  agreement: AgreementCommissionFields | null | undefined
  /** listings.commission_rate, a PERCENT value (listing side only). */
  listingCommissionRatePercent: number | null | undefined
  /** Price the flat fee is expressed against (list price or the offer price). */
  referencePrice: number | null | undefined
}): AgreedCommission {
  const a = args.agreement
  const price = Number(args.referencePrice ?? 0)
  /** Defaults every branch below shares: no concession seen yet. */
  const unadjusted = { adjustmentState: "none" as CommissionAdjustmentState, rateBeforeAdjustment: null, adjustmentUnpriced: false }

  if (a?.commission_is_flat_fee && a.commission_flat_amount != null) {
    const flat = Number(a.commission_flat_amount)
    return applyAgreementAdjustment({
      rate: price > 0 ? flat / price : 0,
      isFlatFee: true,
      flatAmount: flat,
      source: "confirmed",
      label: "Flat fee per listing agreement",
      isEstimate: false,
      ...unadjusted,
    }, a, price)
  }

  if (a?.total_commission_rate != null) {
    return applyAgreementAdjustment({
      rate: Number(a.total_commission_rate) / 100,
      isFlatFee: false, flatAmount: null, source: "confirmed",
      label: "Total rate per listing agreement", isEstimate: false,
      ...unadjusted,
    }, a, price)
  }

  if (a && (a.listing_commission_rate != null || a.buyer_commission_rate != null)) {
    const listing = Number(a.listing_commission_rate ?? 0)
    const buyer = Number(a.buyer_commission_rate ?? 0)
    return applyAgreementAdjustment({
      rate: (listing + buyer) / 100,
      isFlatFee: false, flatAmount: null, source: "confirmed",
      label: `Listing ${listing}% + buyer ${buyer}% per listing agreement`,
      isEstimate: false,
      ...unadjusted,
    }, a, price)
  }

  // Below this line there is no agreement backing the rate, so there is no
  // agreement concession to apply either.
  if (args.listingCommissionRatePercent != null) {
    return {
      rate: Number(args.listingCommissionRatePercent) / 100,
      isFlatFee: false, flatAmount: null, source: "template",
      label: "Listing-side rate only — no executed agreement on file",
      isEstimate: true,
      ...unadjusted,
    }
  }

  return {
    rate: 0,
    isFlatFee: false, flatAmount: null, source: "default",
    label: "Not on file — enter the commission in your listing agreement (no rate is assumed)",
    isEstimate: true, missing: true,
    ...unadjusted,
  }
}

// TOMBSTONE (wave 158, integration) — `resolveClosingCosts` (entered figure → the brokerage's configured percent → the regional
// band midpoint → ask), its result type `ResolvedClosingCosts` and `BROKERAGE_SETTINGS_UNSET_CLOSING_PERCENT` stood here; after
// lane 158F no product code called it (only a guard). SURVIVOR: lib/offers/net-sheet-calc.ts:869 buildSellerNetOptions — an
// entered figure is `known.closingCosts` (finite, ≥ 0, a named source, a dated quote) and is printed with that source; with none,
// owner's title / settlement / recording are each NOT PROVIDED with what to ask for, and every total is labelled BEFORE them. The
// brokerage-percent and regional-band tiers are gone from the seller net sheet by the owner's wave-158 ruling (no invented closing
// cost): the survivor takes no percent of any kind, so the settings layer's unset 2% cannot pose as policy, and the band is shown
// only as a cited reference range (REGIONAL_BAND_REFERENCE_NOTE) that is never added in. The wave-156 tombstone for the 2% house
// default (FALLBACK_CLOSING_COST_PERCENT) that stood here names the same survivor. `CostLineSource` stays (its other readers above).

// ─── WAVE 158 (lane 158F) — THE THREE-OPTION SELLER NET: ONE typed result every renderer prints from ───────────────────────────
//
// Owner ruling (2026-12-03, verbatim): "commission rate should only be for an example." Directive 158F: no arbitrary commission, no
// invented closing cost, missing is not zero, AI writes words and never arithmetic.
//
//   PRICES      the three options are the CMA's OWN low / mid / high (or prices a person typed) — never a multiplier of the middle.
//   COMMISSION  a rate from an EXECUTED agreement on THIS deal (`signed_agreement`), else a figure a person typed, printed as an
//               example that person entered (`scenario_not_agreed`), else `not_provided`. Never defaulted, never inferred, never the
//               brokerage's house structure, never model-supplied. A signed term that contradicts an entered figure wins, and the
//               contradiction is SAID.
//   COSTS       each line is, in order: a document-backed / dated settlement-quote amount the caller supplies → a STATUTE row of
//               lib/calculators/rate-sources.ts (citation, retrieval date, effective date, counsel/owner-to-confirm) → `not_provided`
//               with what to ask for. Florida vs attorney-closing states and county variability decide WHICH INPUTS ARE REQUIRED (the
//               reviewed convention table supplies words only, never a figure here). A value whose source cannot be named is not printed.
//   MISSING     a SettlementFigure that is not provided has NO `amount` field — a renderer cannot print it as $0. The option's total is
//               `proceedsBeforeMissing`, labelled "BEFORE …" the missing items, and `partial` says so.

/** Where a settlement figure came from. A figure with no nameable source is never a SettlementFigure. */
export type SettlementSource =
  | { kind: "document"; name: string; date: string | null; state?: string | null }
  | { kind: "settlement_input"; name: string; date: string; state?: string | null }
  | { kind: "statute"; name: string; citation: string; url: string; retrievedOn: string; effectiveDate: string | null; caveats: string; confirm: "counsel_owner_to_confirm" }
  | { kind: "user_entered"; name: string }

/** A seller-side money line. `not_provided` carries NO amount — by type, a renderer cannot print a missing input as a number. */
export type SettlementFigure =
  | { status: "provided"; amount: number; source: SettlementSource; label: string }
  | { status: "not_provided"; label: string; ask: string }

/** The one printed word for a missing input. */
export const SETTLEMENT_NOT_PROVIDED = "not provided"

/** PURE: the printable text of a figure — "$12,300" or "not provided", never "$0" for a missing input. */
export function settlementFigureText(f: SettlementFigure): string {
  return f.status === "provided" ? fmtUsd(f.amount) : SETTLEMENT_NOT_PROVIDED
}

/** The commission a seller net may print. Only `signed_agreement` is a contract figure. */
export type SellerCommissionTerm =
  | { basis: "signed_agreement"; ratePct: number | null; flatAmount: number | null; label: string; contradiction: string | null; /** TRUE when the signed figure is the TOTAL (it already carries the buyer-broker share) — a separately typed buyer-broker figure is then not added again. */ includesBuyerBroker?: boolean
      /** A DOLLAR concession the signed agreement records (SignedCommission.lessFlat): the commission at ANY price is that price × `ratePctBefore` less `amount`, floored at 0. `ratePct` above is the same commission expressed at the reference price. */ lessFlat?: { amount: number; ratePctBefore: number } | null
      /** Set when the agreement records a concession that could NOT be priced: the commission printed is BEFORE it. Carried into the sheet's refusals. */ concessionNote?: string | null }
  | { basis: "scenario_not_agreed"; ratePct: number | null; flatAmount: number | null; label: string; enteredBy: string | null }
  | { basis: "not_provided"; label: string; refusal: string | null }

const pctText = (p: number) => String(Math.round(p * 10_000) / 10_000)

/** The exact words each basis prints. "brokerage fee" is never one of them, and an example is never called the rate. */
export const SELLER_COMMISSION_LABEL = {
  scenarioPct: (pct: number, enteredBy?: string | null) => `${pctText(pct)}% — an example ${enteredBy?.trim() ? `${enteredBy.trim()} entered` : "you entered"}, not an agreed rate`,
  scenarioFlat: (amount: number, enteredBy?: string | null) => `${fmtUsd(amount)} — an example ${enteredBy?.trim() ? `${enteredBy.trim()} entered` : "you entered"}, not an agreed fee`,
  notProvided: "Commission not provided — no signed agreement on this deal and no example entered; the proceeds are before commission",
} as const

/**
 * PURE. The ONE commission resolver for a seller net (wave 158, lane 158F).
 * `signed` must come from an EXECUTED agreement on THIS deal (listing_agreements via resolveAgreedCommission with !isEstimate) — a
 * brokerage's default structure, a listing row's rate or a model's figure is NOT a signed term and must not be passed here.
 */
export function resolveSellerCommissionTerm(args: {
  signed?: { ratePct?: number | null; flatAmount?: number | null; label: string; includesBuyerBroker?: boolean; lessFlat?: { amount: number; ratePctBefore: number } | null; concessionNote?: string | null } | null
  enteredPct?: number | null
  enteredAmount?: number | null
  /** Who typed the example (the preparer's display name) — printed with it. */
  enteredBy?: string | null
}): SellerCommissionTerm {
  const okPct = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 100
  const okAmt = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0
  const sg = args.signed
  const signedPct = sg && okPct(sg.ratePct) ? sg.ratePct : null
  const signedFlat = sg && okAmt(sg.flatAmount) ? sg.flatAmount : null
  if (sg && (signedPct != null || signedFlat != null)) {
    let contradiction: string | null = null
    if (okPct(args.enteredPct) && signedPct != null && signedFlat == null && Math.abs(args.enteredPct - signedPct) > 1e-9) contradiction = `An example of ${pctText(args.enteredPct)}% was entered, but the signed agreement says ${pctText(signedPct)}% — the signed agreement is used.`
    else if (okPct(args.enteredPct) && signedFlat != null) contradiction = `An example of ${pctText(args.enteredPct)}% was entered, but the signed agreement sets a flat fee of ${fmtUsd(signedFlat)} — the signed agreement is used.`
    else if (okAmt(args.enteredAmount) && signedFlat != null && Math.round(args.enteredAmount * 100) !== Math.round(signedFlat * 100)) contradiction = `An example of ${fmtUsd(args.enteredAmount)} was entered, but the signed agreement says ${fmtUsd(signedFlat)} — the signed agreement is used.`
    else if (okAmt(args.enteredAmount) && signedFlat == null && signedPct != null) contradiction = `An example of ${fmtUsd(args.enteredAmount)} was entered, but the signed agreement says ${pctText(signedPct)}% — the signed agreement is used.`
    const lf = sg.lessFlat
    const lessFlat = signedFlat == null && lf && okAmt(lf.amount) && okPct(lf.ratePctBefore) ? { amount: lf.amount, ratePctBefore: lf.ratePctBefore } : null
    const concessionNote = typeof sg.concessionNote === "string" && sg.concessionNote.trim() ? sg.concessionNote : null
    return { basis: "signed_agreement", ratePct: signedFlat != null ? null : signedPct, flatAmount: signedFlat, label: sg.label, contradiction, includesBuyerBroker: sg.includesBuyerBroker === true, lessFlat, concessionNote }
  }
  const by = (typeof args.enteredBy === "string" ? args.enteredBy.trim() : "") || null
  if (args.enteredAmount != null) {
    if (!okAmt(args.enteredAmount)) return { basis: "not_provided", label: SELLER_COMMISSION_LABEL.notProvided, refusal: "The example commission amount entered is not a usable dollar figure — enter 0 or more." }
    return { basis: "scenario_not_agreed", ratePct: null, flatAmount: args.enteredAmount, label: SELLER_COMMISSION_LABEL.scenarioFlat(args.enteredAmount, by), enteredBy: by }
  }
  if (args.enteredPct != null) {
    if (!okPct(args.enteredPct)) return { basis: "not_provided", label: SELLER_COMMISSION_LABEL.notProvided, refusal: "The example commission rate entered is not a usable percentage — enter a value from 0 up to (not including) 100." }
    return { basis: "scenario_not_agreed", ratePct: args.enteredPct, flatAmount: null, label: SELLER_COMMISSION_LABEL.scenarioPct(args.enteredPct, by), enteredBy: by }
  }
  return { basis: "not_provided", label: SELLER_COMMISSION_LABEL.notProvided, refusal: null }
}

/**
 * The listing_agreements columns an executed-agreement read selects (one spelling for every door).
 *
 * THE CONCESSION COLUMNS ARE PART OF THE TERM (PR #52 review, 2026-12-03). Wave 158 (lane 158F) introduced this list with the five
 * rate / fee columns only. resolveAgreedCommission applies the agreement's negotiated concession from `has_commission_adjustment`,
 * `adjustment_type`, `adjustment_value` and `adjustment_value_type` — and reads their ABSENCE as "no concession" (the fields are
 * optional on AgreementCommissionFields so that a caller who never selected them is unchanged). So every door that read through
 * this list priced the UNDISCOUNTED commission on an agreement that grants a discount — the defect the comment above
 * AgreementCommissionFields records as already fixed once. They are selected here now, so no door can leave them out.
 */
export const EXECUTED_AGREEMENT_COLUMNS = "listing_commission_rate, buyer_commission_rate, total_commission_rate, commission_is_flat_fee, commission_flat_amount, fully_executed_at, has_commission_adjustment, adjustment_type, adjustment_value, adjustment_value_type"

/** Why a recorded concession could not be priced, in a person's words (CommissionAdjustmentState's three unpriced states). */
const UNPRICED_CONCESSION_REASON: Record<string, string> = {
  unit_unknown: "the agreement does not say whether its amount is a percent or dollars",
  not_priceable: "no amount is recorded for it, or there is no price to take a dollar amount from",
  flat_fee_base: "the agreement sets a flat fee, and a concession against a flat fee is not computed here",
}

/** What signedCommissionFromAgreement returns: the `signed` input of resolveSellerCommissionTerm. */
interface SignedCommission {
  /** The agreed rate AFTER any priced concession. For a DOLLAR concession this is the rate at `referencePrice` (see lessFlat). */
  ratePct: number | null
  flatAmount: number | null
  label: string
  includesBuyerBroker: boolean
  /** A DOLLAR concession, kept as dollars: a sheet that prices several sale prices takes it off each one exactly (buildSellerNetOptions) rather than scaling it with the price. Null for a percent concession (already in ratePct) and for none. */
  lessFlat: { amount: number; ratePctBefore: number } | null
  /** Set when the agreement records a concession this could not price: ratePct / flatAmount are then BEFORE it, and this says so and why. */
  concessionNote: string | null
}

/** PURE: an EXECUTED listing_agreements row → the `signed` input of resolveSellerCommissionTerm, or null (not executed / no term). */
export function signedCommissionFromAgreement(row: (AgreementCommissionFields & { fully_executed_at?: string | null }) | null | undefined, referencePrice: number): SignedCommission | null {
  if (!row || !row.fully_executed_at) return null
  const a = resolveAgreedCommission({ agreement: row, listingCommissionRatePercent: null, referencePrice })
  if (a.isEstimate || a.missing) return null
  // The agreement's TOTAL rate, or listing + buyer, already carries the buyer-broker share (resolveAgreedCommission sums them).
  const includesBuyerBroker = !a.isFlatFee && (row.total_commission_rate != null || row.buyer_commission_rate != null)
  const pct = (rate: number) => Math.round(rate * 100 * 10_000) / 10_000
  // A concession that is recorded but could not be priced is NOT "no concession": the figure is the undiscounted one, and both
  // the label every renderer prints beside it and the sheet's refusals say so (never a silent full commission).
  const concessionNote = a.adjustmentUnpriced
    ? `The signed agreement records a commission concession that could not be priced (${UNPRICED_CONCESSION_REASON[a.adjustmentState] ?? "its terms could not be read"}) — the commission shown is BEFORE that concession, so the seller's net is understated. Record the concession's amount and unit on the listing agreement.`
    : null
  const label = a.adjustmentUnpriced ? `${a.label} · BEFORE a recorded concession that could not be priced` : a.label
  if (a.isFlatFee) return { ratePct: null, flatAmount: a.flatAmount, label, includesBuyerBroker: false, lessFlat: null, concessionNote }
  const dollars = Number(row.adjustment_value)
  const lessFlat = a.adjustmentState === "applied_flat" && a.rateBeforeAdjustment != null && Number.isFinite(dollars) && dollars >= 0 ? { amount: dollars, ratePctBefore: pct(a.rateBeforeAdjustment) } : null
  return { ratePct: pct(a.rate), flatAmount: null, label, includesBuyerBroker, lessFlat, concessionNote }
}

export type SellerNetPricePoint = "conservative" | "target" | "aspirational"
export const SETTLEMENT_LINE_KEYS = ["commission", "transferTax", "ownerTitle", "settlementFee", "recording", "mortgagePayoff", "propertyTaxes", "hoa", "sellerCredits"] as const
export type SettlementLineKey = (typeof SETTLEMENT_LINE_KEYS)[number]
/**
 * WAVE 158 (158F follow-up): lines a sheet carries ONLY when the caller supplies them — they are not part of every sale, so an
 * absent one is not "missing" (it is not printed at all). `creditsToSeller` is a CREDIT (adds to the proceeds); the rest deduct.
 */
export const SELLER_NET_EXTRA_KEYS = ["buyerBrokerComp", "otherLiens", "repairCredits", "transactionFee", "otherCosts", "creditsToSeller"] as const
export type SellerNetExtraKey = (typeof SELLER_NET_EXTRA_KEYS)[number]
/** Every key a seller-net line can carry. `closingCosts` is ONE combined title / settlement / recording quote (it covers those three). */
export type SellerNetLineKey = SettlementLineKey | SellerNetExtraKey | "closingCosts"
/** A figure the caller holds: a document (payoff statement, settlement statement), a DATED settlement quote, or a person's own figure. */
export interface SettlementKnownInput { amount: number; source: Exclude<SettlementSource, { kind: "statute" }> }

export interface SellerNetOptionsInput {
  /** The prices, each with its source — the CMA's own low / mid / high, or a price a person typed (sellerNetPricePoints). */
  prices: Array<{ pricePoint: SellerNetPricePoint; price: number; source: string; label?: string }>
  /** The PROPERTY's state ("FL" / "Florida"). */
  state: string | null | undefined
  county?: string | null
  commission: SellerCommissionTerm
  known?: Partial<Record<Exclude<SellerNetLineKey, "commission">, SettlementKnownInput>>
}

export interface SellerNetOption {
  pricePoint: SellerNetPricePoint
  price: number
  priceSource: string
  /** The printed name of this price ("CMA low", "Illustration: 5% below the price you entered"). */
  priceLabel: string
  lines: Array<{ key: SellerNetLineKey; label: string; figure: SettlementFigure; credit?: true }>
  /** Sum of the PROVIDED deductions only. */
  providedDeductions: number
  /** Sum of the PROVIDED credits to the seller (creditsToSeller). */
  providedCredits: number
  /** price − providedDeductions + providedCredits. Never the seller's net while `partial` — always printed with `proceedsLabel`. */
  proceedsBeforeMissing: number
  /** The short names of the inputs not yet provided (in line order). */
  missing: string[]
  partial: boolean
  /** The qualifier that MUST travel with proceedsBeforeMissing wherever it is printed. */
  proceedsLabel: string
}

export interface SellerNetOptions {
  version: "158F.1"
  state: string | null
  stateName: string | null
  commission: SellerCommissionTerm
  options: SellerNetOption[]
  /** Jurisdiction-aware list of what to ask for (attorney vs title/escrow closing, county variability). Words only. */
  requiredInputs: string[]
  /** Inputs refused (unsupported value, wrong state, undated quote) and a signed-term contradiction — said, never silently used. */
  refusals: string[]
  disclaimer: string
}

const SHORT_NAME: Record<SellerNetLineKey, string> = {
  commission: "commission", transferTax: "transfer tax", ownerTitle: "title insurance", settlementFee: "settlement / closing fee",
  recording: "recording fees", mortgagePayoff: "mortgage payoff", propertyTaxes: "property taxes", hoa: "HOA dues", sellerCredits: "negotiated seller credits",
  closingCosts: "title / settlement charges", buyerBrokerComp: "buyer-broker compensation", otherLiens: "other liens", repairCredits: "repairs / repair credits",
  transactionFee: "brokerage transaction fee", otherCosts: "other costs", creditsToSeller: "credits to you at closing",
}
const EXTRA_LABEL: Record<SellerNetExtraKey, string> = {
  buyerBrokerComp: "Buyer-broker compensation", otherLiens: "Other liens", repairCredits: "Repairs / repair credits",
  transactionFee: "Brokerage transaction fee", otherCosts: "Other costs", creditsToSeller: "Credits to you at closing",
}

/**
 * THE REGIONAL CLOSING-COST BAND RULE (wave 158, 158F follow-up — one rule on every surface). A reviewed regional convention band
 * (lib/offers/seller-closing-costs.ts deriveNetSheetClosingCostSection, cited REGIONAL_CONVENTION_CITATION) is a REFERENCE RANGE: a
 * surface may show it, labelled and cited, and it is NEVER added into a proceeds total. The closing-cost line is a quote a person
 * entered, or it reads "not provided" and every total says it is BEFORE it. These are the one set of words each surface prints.
 */
export const REGIONAL_BAND_REFERENCE_NOTE = "Reference range only — it is not added into the proceeds. Enter the title / settlement quote to include closing costs."

/** The what-if spread used ONLY when no CMA range exists — every price it makes is labelled an illustration of the typed price. */
export const ILLUSTRATION_OFFSET_PCT = 5

/**
 * PURE. THE PRICE-POINT RULE (wave 158, 158F follow-up — one rule, four surfaces). Where the CMA's own range exists (low ≤ mid ≤
 * high, all positive) the three prices ARE the CMA's low / recommended / high. Where only a typed price exists, the other two are
 * ±ILLUSTRATION_OFFSET_PCT of it and are LABELLED illustrations of that typed price — never presented as a market figure.
 * TOMBSTONE: lib/calculators/engine.ts scenarioPrice (an unlabelled ±5% "Quick Sale" / "Premium" multiplier) is retired onto this.
 */
export function sellerNetPricePoints(args: { cma?: { low?: number | null; mid?: number | null; high?: number | null } | null; typedPrice?: number | null; /** What the typed price IS, in words ("the price you entered" / "the list price"). */ typedName?: string }): Array<{ pricePoint: SellerNetPricePoint; price: number; source: string; label: string; basis: "cma_range" | "typed_illustration" }> {
  const ok = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0
  const c = args.cma
  if (c && ok(c.low) && ok(c.mid) && ok(c.high) && c.low <= c.mid && c.mid <= c.high) {
    return [
      { pricePoint: "conservative", price: Math.round(c.low), source: "the CMA's low value", label: "CMA low", basis: "cma_range" },
      { pricePoint: "target", price: Math.round(c.mid), source: "the CMA's recommended value", label: "CMA recommended", basis: "cma_range" },
      { pricePoint: "aspirational", price: Math.round(c.high), source: "the CMA's high value", label: "CMA high", basis: "cma_range" },
    ]
  }
  if (!ok(args.typedPrice)) return []
  const t = args.typedPrice
  const nm = String(args.typedName ?? "").trim() || "the price you entered"
  const at = (pct: number) => Math.round((t * (100 + pct)) / 100)
  return [
    { pricePoint: "conservative", price: at(-ILLUSTRATION_OFFSET_PCT), source: `an illustration of ${nm}`, label: `Illustration: ${ILLUSTRATION_OFFSET_PCT}% below ${nm}`, basis: "typed_illustration" },
    { pricePoint: "target", price: Math.round(t), source: nm, label: nm.charAt(0).toUpperCase() + nm.slice(1), basis: "typed_illustration" },
    { pricePoint: "aspirational", price: at(ILLUSTRATION_OFFSET_PCT), source: `an illustration of ${nm}`, label: `Illustration: ${ILLUSTRATION_OFFSET_PCT}% above ${nm}`, basis: "typed_illustration" },
  ]
}

function joinWords(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? "") : xs.length === 2 ? `${xs[0]} and ${xs[1]}` : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`
}

/** PURE: the qualifier for an option's total, from its missing list. */
export function sellerProceedsLabel(missing: string[]): string {
  return missing.length
    ? `Estimated proceeds BEFORE ${joinWords(missing)} — not yet provided (a partial figure, not your net)`
    : "Estimated proceeds — every line provided; the settlement statement is final"
}

/**
 * PURE. The three seller options — the deterministic calculator is the ONLY producer of these figures (a model may explain them;
 * it never supplies one). Missing inputs stay missing.
 */
export function buildSellerNetOptions(input: SellerNetOptionsInput): SellerNetOptions {
  const code = normalizeStateCode(input.state ?? null)
  const conv = getRegionalConventions(code)
  const refusals: string[] = []
  const requiredInputs: string[] = []
  const county = String(input.county ?? "").trim()
  if (input.commission.basis === "not_provided" && input.commission.refusal) refusals.push(input.commission.refusal)
  if (input.commission.basis === "signed_agreement" && input.commission.contradiction) refusals.push(input.commission.contradiction)
  if (input.commission.basis === "signed_agreement" && input.commission.concessionNote) refusals.push(input.commission.concessionNote)

  // Validate a caller's known figure ONCE: finite, ≥ 0, a named source, a dated quote, and the PROPERTY's state.
  const known: Partial<Record<SellerNetLineKey, SettlementKnownInput>> = {}
  for (const [k, v] of Object.entries(input.known ?? {}) as Array<[SellerNetLineKey, SettlementKnownInput | undefined]>) {
    if (!v) continue
    const nm = SHORT_NAME[k] ?? k
    if (!(typeof v.amount === "number" && Number.isFinite(v.amount) && v.amount >= 0)) { refusals.push(`The ${nm} figure supplied is not a usable amount (it must be 0 or more) — it is not used.`); continue }
    if (!v.source || !String(v.source.name ?? "").trim()) { refusals.push(`The ${nm} figure has no named source — it is not printed.`); continue }
    if (v.source.kind === "settlement_input" && !String(v.source.date ?? "").trim()) { refusals.push(`The ${nm} settlement quote has no date — it is not used until its date is recorded.`); continue }
    const srcState = "state" in v.source ? v.source.state : null
    if (srcState != null && String(srcState).trim()) {
      const sc = normalizeStateCode(String(srcState))
      if (!code || sc !== code) { refusals.push(`The ${nm} figure is for ${sc ?? String(srcState)}, but the property is in ${code ?? "an unknown state"} — it is not used.`); continue }
    }
    known[k] = v
  }
  // THE BUYER-BROKER OVERLAP (158F follow-up, item 5): a signed TOTAL already carries the buyer-broker share — a separately typed
  // buyer-broker figure on top of it would charge the seller that share twice. It is refused, said, and not added.
  if (known.buyerBrokerComp && input.commission.basis === "signed_agreement" && input.commission.includesBuyerBroker) {
    refusals.push(`A buyer-broker compensation figure of ${fmtUsd(known.buyerBrokerComp.amount)} was entered, but the signed agreement's commission (${input.commission.label}) already includes the buyer-broker share — it is not added a second time.`)
    delete known.buyerBrokerComp
  }

  const knownFigure = (k: SellerNetLineKey, label: string): SettlementFigure | null => {
    const v = known[k]
    return v ? { status: "provided", amount: Math.round(v.amount * 100) / 100, source: v.source, label: `${label} — ${v.source.name}${"date" in v.source && v.source.date ? `, ${v.source.date}` : ""}` } : null
  }

  // Which inputs this jurisdiction needs (words only — the convention table never supplies a figure here).
  const settlementLabel = !conv ? "Settlement / closing fee" : conv.settlementModel === "attorney" ? "Closing attorney fee" : conv.settlementModel === "escrow_company" ? "Escrow fee" : "Settlement / closing fee"
  if (!conv) requiredInputs.push("The property's state — without it no jurisdiction rule applies and every closing cost must come from a quote.")
  else {
    if (conv.attorneyClosing || conv.settlementModel === "attorney") requiredInputs.push(`${conv.stateName}: closings are customarily handled by an attorney — the closing attorney's fee quote.`)
    else requiredInputs.push(`${conv.stateName}: the ${conv.settlementModel === "escrow_company" ? "escrow company's" : "title / settlement company's"} fee quote.`)
    if (conv.titleConvention === "regulated_promulgated") requiredInputs.push(`${conv.stateName} promulgates title premiums — the title company computes the owner's policy; who pays it ${conv.ownerTitlePayer === "varies" ? "varies by county" : `is customarily the ${conv.ownerTitlePayer}`}, and your contract controls.`)
    else if (conv.titleConvention === "state_title_guaranty") requiredInputs.push(`${conv.stateName}: the title guaranty fee from the state title guaranty division.`)
    else requiredInputs.push(`${conv.stateName}: an owner's title policy quote (customary payer: ${conv.ownerTitlePayer}; your contract controls).`)
    requiredInputs.push(`The county${county ? ` (${county})` : ""}: recording charges and any county or city transfer tax${county ? "" : " — enter the county"}.`)
  }
  requiredInputs.push("The lender's payoff statement, the property-tax bill and closing date (proration), the HOA statement if any, and any negotiated credits.")

  const options: SellerNetOption[] = input.prices.map((pp) => {
    const price = Math.round(Number(pp.price) * 100) / 100
    const lines: SellerNetOption["lines"] = []
    const c = input.commission
    if (c.basis === "not_provided") lines.push({ key: "commission", label: "Commission", figure: { status: "not_provided", label: c.label, ask: "the commission in the signed listing agreement, or an example you choose to enter" } })
    else {
      // A DOLLAR concession on the signed agreement comes off the commission AT THIS PRICE (the agreed rate × this price, less the
      // dollars, never below 0) — not as a rate worked out at one price and stretched over the others.
      const amount = c.flatAmount != null ? c.flatAmount
        : c.basis === "signed_agreement" && c.lessFlat ? Math.max(0, Math.round(price * c.lessFlat.ratePctBefore - c.lessFlat.amount * 100) / 100)
        : Math.round(price * (c.ratePct as number)) / 100
      lines.push({ key: "commission", label: "Commission", figure: { status: "provided", amount, source: c.basis === "signed_agreement" ? { kind: "document", name: c.label, date: null } : { kind: "user_entered", name: c.label }, label: c.label } })
    }
    // Transfer tax: a caller's figure → the statute row (never for a county the row excludes) → not provided.
    {
      const k = knownFigure("transferTax", "Transfer / deed tax")
      const st = code ? citedSourceFor("transfer_tax", `US-${code}`) : null
      const countyExcluded = code === "FL" && /miami[-\s]?dade|\bdade\b/i.test(county)
      if (k) lines.push({ key: "transferTax", label: "Transfer / deed tax", figure: k })
      else if (st && st.rule.kind === "per_unit_ceil" && !countyExcluded && price > 0) {
        lines.push({ key: "transferTax", label: "Transfer / deed tax", figure: { status: "provided", amount: applyPerUnitRule(st.rule, price), source: { kind: "statute", name: st.label, citation: st.citation, url: st.url, retrievedOn: st.retrievedOn, effectiveDate: st.effectiveDate, caveats: st.caveats, confirm: st.confirm }, label: `${st.label} — ${st.citation} (read ${st.retrievedOn}; effective date ${st.effectiveDate ?? "not recorded"}; counsel/owner to confirm). ${st.payerNote ?? "Who pays is set by your contract."}` } })
      } else lines.push({ key: "transferTax", label: "Transfer / deed tax", figure: { status: "not_provided", label: "Transfer / deed tax", ask: countyExcluded ? `${county} applies its own documentary stamp rate — the title company's figure` : conv ? `no verified statute row for ${conv.stateName} here — the title / settlement company's figure` : "the property's state, or the title / settlement company's figure" } })
    }
    // ONE combined title / settlement / recording quote covers those three lines (it is never split or guessed apart).
    const combined = knownFigure("closingCosts", "Title, escrow and settlement charges (combined quote)")
    if (combined) lines.push({ key: "closingCosts", label: "Title, escrow and settlement charges", figure: combined })
    const simple: Array<[SettlementLineKey, string, string]> = [
      ...(combined ? [] : [
        ["ownerTitle", "Owner's title insurance", "the title company's quote (or state-promulgated premium) and who pays it under your contract"],
        ["settlementFee", settlementLabel, conv?.settlementModel === "attorney" ? "the closing attorney's fee quote" : "the settlement / escrow company's fee quote"],
        ["recording", "Recording fees", "the county recorder's / settlement agent's recording charges"],
      ] as Array<[SettlementLineKey, string, string]>),
      ["mortgagePayoff", "Mortgage payoff", "the lender's payoff statement (or 'none' if the home is owned free and clear)"],
      ["propertyTaxes", "Property-tax proration", "the county tax bill and the closing date"],
      ["hoa", "HOA dues / transfer fees", "the HOA's statement (or 'none')"],
      ["sellerCredits", "Negotiated seller credits", "the credits in the purchase contract"],
    ]
    for (const [key, label, ask] of simple) lines.push({ key, label, figure: knownFigure(key, label) ?? { status: "not_provided", label, ask } })
    // Optional lines: printed only when supplied; a credit adds.
    for (const key of SELLER_NET_EXTRA_KEYS) {
      const f = knownFigure(key, EXTRA_LABEL[key])
      if (f) lines.push(key === "creditsToSeller" ? { key, label: EXTRA_LABEL[key], figure: f, credit: true } : { key, label: EXTRA_LABEL[key], figure: f })
    }
    const sum = (credit: boolean) => Math.round(lines.reduce((a, l) => a + (l.figure.status === "provided" && !!l.credit === credit ? l.figure.amount : 0), 0) * 100) / 100
    const providedDeductions = sum(false), providedCredits = sum(true)
    const missing = lines.filter((l) => l.figure.status === "not_provided").map((l) => SHORT_NAME[l.key])
    return { pricePoint: pp.pricePoint, price, priceSource: pp.source, priceLabel: pp.label ?? pp.source, lines, providedDeductions, providedCredits, proceedsBeforeMissing: Math.round((price - providedDeductions + providedCredits) * 100) / 100, missing, partial: missing.length > 0, proceedsLabel: sellerProceedsLabel(missing) }
  })

  return {
    version: "158F.1", state: code, stateName: conv?.stateName ?? null, commission: input.commission, options, requiredInputs, refusals,
    disclaimer: "Planning figures only. A line marked \"not provided\" is not zero — it has not been supplied yet, and every total is before it. Statute figures carry their citation and are for counsel / the owner to confirm. The settlement statement (or Closing Disclosure) is the binding document.",
  }
}
