// lib/offers/net-sheet-calc.ts
//
// PURE offer net-sheet math + copy — NO server imports (no createServiceClient, no dynamic
// agent/remotion chain). Split out of lib/kernel/offer-net-sheet.ts so a CLIENT component
// (interactive-net-sheet.tsx) can import the calc without dragging the server runner's dynamic
// imports (@/lib/agents/agent-client-messages → direct-mail → @remotion/bundler) into the browser
// bundle. The server runner (lib/kernel/offer-net-sheet.ts) re-exports everything here, so existing
// importers are unchanged. SINGLE SOURCE OF TRUTH for the commission math: lib/offers/offer-math.

import { calcNetToSeller } from "@/lib/offers/offer-math"
import {
  citedSourceFor, applyPerUnitRule, closingCostRuleFor, applyClosingCostFormula, recordingFeeFor, jurisdictionLadder, jurisdictionPart,
  CLOSING_COST_RULES, RECORDING_PAGE_ASSUMPTION, ASSUMED_CLOSING_WINDOW_DAYS, closingCostReviewReason, TITLE_REGIME_WORDS, RULE_TABLE_REFRESH_DAYS,
  type ClosingCostRule, type ClosingCostRuleLine, type RuleConfidence, type RulePayer,
} from "@/lib/calculators/rate-sources"
import { buyerShareFactor, getRegionalConventions, normalizeStateCode, REGIONAL_CONVENTION_CITATION, sellerShareFactor, type CustomaryPayer, type RegionalConventions } from "@/lib/offers/regional-closing-costs"
// prorateTax + its types now live at the END of this file (wave 159, 159C, G159-06 — moved from seller-closing-costs.ts).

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
// lane 158F no product code called it (only a guard). SURVIVOR: lib/offers/net-sheet-calc.ts:892 buildSellerNetOptions — an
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
  /** WAVE 159 (lane 159C): the facts the ESTIMATED closing cost reads (dates, county, property type, tax bill…). Present → every
   *  option also carries `estimate` (estimateClosingCosts at that option's price). The figures above are not changed by it. */
  estimate?: SellerNetEstimateFacts | null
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
  /** WAVE 159 (lane 159C): the estimated closing cost at this price — present only when the caller passed `estimate` facts. */
  estimate?: ClosingCostEstimate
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
 * PURE. The commission a term prices at ONE sale price, or null when no term exists (never a default). ONE math for the seller net
 * and the closing-cost estimate (wave 159, lane 159C — lifted out of buildSellerNetOptions unchanged). A DOLLAR concession on the
 * signed agreement comes off the commission AT THIS PRICE (the agreed rate × this price, less the dollars, never below 0) — not as a
 * rate worked out at one price and stretched over the others.
 */
function commissionAtPrice(c: SellerCommissionTerm, price: number): number | null {
  if (c.basis === "not_provided") return null
  return c.flatAmount != null ? c.flatAmount
    : c.basis === "signed_agreement" && c.lessFlat ? Math.max(0, Math.round(price * c.lessFlat.ratePctBefore - c.lessFlat.amount * 100) / 100)
    : Math.round(price * (c.ratePct as number)) / 100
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
      const amount = commissionAtPrice(c, price) as number
      lines.push({ key: "commission", label: "Commission", figure: { status: "provided", amount, source: c.basis === "signed_agreement" ? { kind: "document", name: c.label, date: null } : { kind: "user_entered", name: c.label }, label: c.label } })
    }
    // Transfer tax: a caller's figure → the statute row (never for a county the row excludes) → not provided.
    {
      const k = knownFigure("transferTax", "Transfer / deed tax")
      const st = code ? citedSourceFor("transfer_tax", `US-${code}`) : null
      const countyExcluded = code === "FL" && /miami[-\s]?dade|\bdade\b/i.test(county)
      if (k) lines.push({ key: "transferTax", label: "Transfer / deed tax", figure: k })
      else if (st && st.rule.kind === "per_unit_ceil" && !countyExcluded && price > 0) {
        lines.push({ key: "transferTax", label: "Transfer / deed tax", figure: { status: "provided", amount: applyPerUnitRule(st.rule, price), source: { kind: "statute", name: st.label, citation: st.citation, url: st.url, retrievedOn: st.retrievedOn, effectiveDate: st.effectiveDate, caveats: st.caveats, confirm: st.confirm }, label: `${st.label} — ${st.citation} (read ${st.retrievedOn}; effective date ${st.effectiveDate ?? "not recorded"}). An estimate from the statute's rate: the amount owed is the one on the settlement statement the title or settlement company issues at closing. ${st.payerNote ?? "Who pays is set by your contract."}` } })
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
    const option: SellerNetOption = { pricePoint: pp.pricePoint, price, priceSource: pp.source, priceLabel: pp.label ?? pp.source, lines, providedDeductions, providedCredits, proceedsBeforeMissing: Math.round((price - providedDeductions + providedCredits) * 100) / 100, missing, partial: missing.length > 0, proceedsLabel: sellerProceedsLabel(missing) }
    // WAVE 159 (lane 159C): the ESTIMATE rides beside the figures — the same validated known figures become its quotes on file.
    if (input.estimate) option.estimate = estimateClosingCosts(estimateInputFromSellerNet(input.estimate, { price, state: input.state ?? null, county: input.county ?? null, commission: input.commission, known }))
    return option
  })

  return {
    version: "158F.1", state: code, stateName: conv?.stateName ?? null, commission: input.commission, options, requiredInputs, refusals,
    // WAVE 159 (lane 159C): the net-sheet sentence comes from THE ONE estimate disclaimer set (estimateDisclaimer, below) — the
    // former "Planning figures only…" spelling here was one of the duplicates it replaces (CLAUDE.md §6).
    disclaimer: `Statute figures carry their citation and the date they were read; confirm each with the title, escrow or closing company before relying on it. ${estimateDisclaimer("sellerNetSheet").display}`,
  }
}

// ─── WAVE 159 (lane 159C) — THE ONE ESTIMATED-CLOSING-COST PRODUCER ──────────────────────────────────────────────────────────────
//
// Owner (2026-12-04, verbatim): "the net sheet for a cma or a calculator needs to make a very close estimate for the closing costs
// for that county/state because everything is an estimate because the dates of procurement are unknown until an executed contract
// is in place."
//
// estimateClosingCosts is the ONE producer of an ESTIMATED closing cost. The CMA net-sheet tab, the portal net-sheet calculator, the
// CMA presentation, the saved seller CMA and the print read it through buildSellerNetOptions({ estimate }); the calculator engine
// (the public lead magnet included) calls it directly. The figures of buildSellerNetOptions above are unchanged: this rides beside.
//   LADDER    per line: a document / dated quote / entered figure on file → a municipality row → a county row → a state row of
//             CLOSING_COST_RULES (lib/calculators/rate-sources.ts) → the reviewed regional convention, printed "regional default"
//             at LOW confidence → unavailable (no amount, a missing-data badge). County and city are inputs, never guessed from a ZIP.
//   CATEGORY  known_fixed · date_dependent · rate_dependent · negotiated · unavailable.
//   RANGE     every line is low / base / high. A date-dependent line (proration, prepaid interest, a rate whose schedule changes) is
//             computed at every day of the closing window, and the window is printed. With no contract and no dates entered the
//             window is ASSUMED and says so; after an executed contract it is the contract's closing date and figures on file
//             replace the estimate line by line (`phase: "after_contract"`).
//   PAYER     seller / buyer / half each / each pays its own / varies — the rule's custom, else the regional convention's, labelled.
//             Where custom varies, each side's base counts the cost against it (conservative for both sides) and says so.
//   NEVER     a payoff (not from a loan amount, equity or a lien — a missing payoff is a badge and the proceeds are BEFORE it), a
//             commission nobody signed or typed as an example, one state's custom applied elsewhere, a regional default called an
//             industry standard, or "net" on a subtotal before payoff / proration.
//   REVIEW    any low-confidence or unavailable line a side carries → NEEDS_AGENT_REVIEW for that side, with the reasons. A quote
//             on file supersedes the line it covers.
// PURE: no clock (asOf is an input), no I/O.

export type EstimateCategory = "known_fixed" | "date_dependent" | "rate_dependent" | "negotiated" | "unavailable"
export type EstimateTier =
  | "document_on_file" | "quote_on_file" | "signed_agreement" | "executed_contract" | "entered"
  | "municipality_rule" | "county_rule" | "state_rule" | "regional_default" | "unavailable"
export type EstimateSide = "seller" | "buyer"
export interface MoneyRange { low: number; base: number; high: number }
export type EstimateLineKey =
  | "commission" | "sellerConcessions" | "transferTax" | "transferSurtax" | "localTransferTax" | "localTransferSurtax" | "stateTechnologyFee"
  | "closingCosts" | "ownerTitle" | "settlementFee" | "recording" | "noteStamps" | "intangibleTax" | "lenderTitle" | "prepaidInterest"
  | "propertyTaxProration" | "hoa" | "otherItem" | "mortgagePayoff"

export interface EstimateSource { name: string; citation: string | null; url: string | null; retrievedOn: string | null; effectiveDate: string | null; jurisdiction: string | null }

export interface EstimatedCostLine {
  key: EstimateLineKey
  label: string
  category: EstimateCategory
  tier: EstimateTier
  confidence: RuleConfidence
  payer: RulePayer
  /** Where the payer comes from, in words (the contract form, the agency, the regional convention). */
  payerNote: string
  /** The sides this line concerns. */
  sides: EstimateSide[]
  /** The seller's share; null = the line cannot be priced for the seller. A NEGATIVE range is a credit to the seller. */
  seller: MoneyRange | null
  /** The buyer's share; null = cannot be priced for the buyer. A NEGATIVE range is a credit to the buyer (an arrears proration). */
  buyer: MoneyRange | null
  source: EstimateSource | null
  /** The missing-data badge, in plain words ("Payoff statement needed"); null when nothing is missing. */
  badge: string | null
  /** Why low and high differ (the window, a regional band, who pays, page counts, a schedule change); null when they do not. */
  rangeWhy: string | null
  note: string
}

/** A figure the caller holds: a document (payoff statement, settlement statement), a DATED quote, or a figure a person entered. */
export interface EstimateFigureOnFile { amount: number; source: string; kind: "document" | "quote" | "entered"; date?: string | null; payer?: EstimateSide | "split" }

export interface ClosingCostEstimateInput {
  /** The scenario price (an executed contract's price replaces it). */
  price: number
  state: string | null | undefined
  county?: string | null
  municipality?: string | null
  /** "single_family" | "condo" | "townhouse" | "multi_family" | "vacant_land" | "other" — decides Miami-Dade's surtax. */
  propertyType?: string | null
  /** YYYY-MM-DD the estimate is made on — the assumed window and the rule schedule read it; no clock is read. */
  asOf: string
  closingWindow?: { earliest: string; latest: string; source: string } | null
  /** After an EXECUTED contract: its closing date (and price) replace the window (and the scenario price). */
  executedContract?: { closingDate: string; price?: number | null; source: string } | null
  commission?: SellerCommissionTerm | null
  /** Seller credits / concessions to the buyer — read BEFORE the totals. */
  concessions?: { amount: number; source: string } | null
  /** The seller's liens to pay off: undefined / null = NOT PROVIDED (never inferred); [] = none (owned free and clear). */
  payoffs?: ReadonlyArray<{ amount: number; source: string }> | null
  /** A RECORDED mortgage balance (a saved sheet's balance, an estimated balance) — LABELLED as a balance beside the payoff badge and
   *  never used as the payoff (acceptance 61: a balance is not a payoff statement — interest, fees and escrow change it). */
  recordedBalance?: { amount: number; source: string } | null
  /** The annual property-tax bill (the tax record or the bill). Absent → the regional default band, at low confidence. */
  annualPropertyTax?: { amount: number; source: string } | null
  /** The deal's own proration instruction (transactions.tax_proration) — after a contract it replaces the convention row. */
  prorationInstruction?: TaxProrationInput | null
  hoa?: { amount: number; source: string } | null
  hasHoa?: boolean | null
  /** The buyer's financing: null = unknown; cash; or each NEW loan (the rate is the Loan Estimate's — never defaulted). */
  buyerFinancing?: { kind: "cash" } | { kind: "loans"; loans: ReadonlyArray<{ amount: number; ratePct?: number | null }> } | null
  /** Figures on file; each REPLACES the estimate of its line. `closingCosts` is one combined title / settlement / recording figure;
   *  `prepaids` one combined prepaid interest / tax / insurance-escrow figure (it replaces the prepaid-interest estimate, never added to it). */
  quotes?: Partial<Record<"transferTax" | "ownerTitle" | "settlementFee" | "recording" | "closingCosts" | "propertyTaxProration" | "lenderTitle" | "prepaids", EstimateFigureOnFile>>
  /** Other seller deductions / credits entered on the sheet (buyer-broker compensation, liens, repairs, credits to the seller…). */
  otherItems?: ReadonlyArray<{ label: string; amount: number; source: string; credit?: boolean; /** default the seller */ side?: EstimateSide }> | null
  recordingPages?: { deed?: number | null; mortgage?: number | null; release?: number | null } | null
}

// ── THE ONE ESTIMATE DISCLAIMER SET (wave 159, lane 159C — integrator cross-lane item from lane 159L item 10) ─────────
// "This is an estimate, not an appraisal / not a Closing Disclosure" was spelled six different ways across the repo
// (CLAUDE.md §6). This set is the ONE vocabulary: one sentence set per estimate kind, the text of
// docs/legal/drafts/v2026-12-04/14-ESTIMATE-AVM-AND-CLOSING-COST-DISCLAIMERS.md §3 (sections 3.1–3.6), shown in product
// marked as draft wording (ESTIMATE_DISCLAIMER_STATUS; WORDING MOVED 2026-12-30, was "Draft — pending counsel review") until
// VIPAgents.ai records its approval. Producers import estimateDisclaimer() rather than writing their own sentence. A variable the
// caller does not hold is never invented: the sentence falls back to neutral words or drops the clause, and is listed in `missing`.
export const ESTIMATE_DISCLAIMER_STATUS = "Draft wording, not yet approved by VIPAgents.ai" as const
const ESTIMATE_DISCLAIMER_SOURCE = "Estimate disclaimers draft (version 2026-12-04, section 3), not yet approved by VIPAgents.ai" as const // rides on every disclaimer as `.source` (159U: it was exported to nobody)
const ESTIMATE_DISCLAIMER_KINDS = Object.freeze(["homeValue", "rent", "sellerCma", "buyerClosingCosts", "sellerNetSheet", "calculator"] as const) // the ONE roster; the type below derives from it
export type EstimateDisclaimerKind = (typeof ESTIMATE_DISCLAIMER_KINDS)[number]
export interface EstimateDisclaimerVars { sourceName?: string | null; asOfDate?: string | null; range?: string | null; brokerageName?: string | null; agentName?: string | null }
export interface EstimateDisclaimer { kind: EstimateDisclaimerKind; draftSection: string; text: string; display: string; status: typeof ESTIMATE_DISCLAIMER_STATUS; source: typeof ESTIMATE_DISCLAIMER_SOURCE; missing: Array<keyof EstimateDisclaimerVars> }
const DISCLAIMER_SECTION: Record<EstimateDisclaimerKind, string> = { homeValue: "3.1", rent: "3.2", sellerCma: "3.3", buyerClosingCosts: "3.4", sellerNetSheet: "3.5", calculator: "3.6" }
const DISCLAIMER_NEEDS: Record<EstimateDisclaimerKind, Array<keyof EstimateDisclaimerVars>> = {
  homeValue: ["sourceName", "asOfDate", "range", "brokerageName"], rent: ["sourceName", "asOfDate", "range"], sellerCma: ["agentName", "brokerageName"],
  buyerClosingCosts: ["sourceName"], sellerNetSheet: [], calculator: [],
}
/** PURE. The one disclaimer sentence for an estimate kind, with the draft marker on `display`. */
export function estimateDisclaimer(kind: EstimateDisclaimerKind, vars: EstimateDisclaimerVars = {}): EstimateDisclaimer {
  const v = (k: keyof EstimateDisclaimerVars) => { const s = vars[k]; return typeof s === "string" && s.trim() ? s.trim() : null }
  const missing = DISCLAIMER_NEEDS[kind].filter((k) => !v(k))
  const src = v("sourceName") ?? "the source named beside the figure"
  const asOf = v("asOfDate") ? ` as of ${v("asOfDate")}` : ""
  const range = v("range") ? ` (range ${v("range")})` : ""
  const brokerage = v("brokerageName")
  const text =
    kind === "homeValue" ? `Estimated value: an automated estimate from ${src}${asOf}${range}. It is not an appraisal, not a broker price opinion, and not ${brokerage ? `${brokerage}'s` : "this brokerage's"} opinion of value. Actual value depends on the home's condition and the market. Ask us for a comparative market analysis prepared by a licensed agent.`
    : kind === "rent" ? `Estimated rent: an automated estimate from ${src}${asOf}${range}. Actual rent depends on the home, the lease terms and the market.`
    : kind === "sellerCma" ? `This comparative market analysis was prepared by ${v("agentName") ?? "a licensed agent"}${brokerage ? ` of ${brokerage}` : " of this brokerage"}, a licensed real estate professional, from recorded sales and listings named in it. It is an opinion of a likely price range for marketing purposes. It is not an appraisal and should not be used to obtain a loan.`
    : kind === "buyerClosingCosts" ? `Estimated closing costs: a planning estimate built from ${src} and customary costs in your state. It is not a Loan Estimate or a Closing Disclosure. Your lender must give you a Loan Estimate after you apply and a Closing Disclosure before closing; use those for your actual costs. Lines marked 'not provided' are not included.`
    : kind === "sellerNetSheet" ? "Estimated net proceeds: an estimate, not a settlement statement or Closing Disclosure. It uses the figures shown and their sources; lines marked 'not provided' are not included and will reduce or change your proceeds. Your mortgage payoff comes only from your lender's payoff statement. Commission shown is an example unless it is the figure in your signed agreement; commission is negotiable."
    : "Educational estimate only, from the figures you entered and the assumptions shown. It is not a loan offer, an approval, an appraisal, or legal, tax or financial advice. Talk to a lender for loan terms."
  return { kind, draftSection: DISCLAIMER_SECTION[kind], text, display: `${text} (${ESTIMATE_DISCLAIMER_STATUS}.)`, status: ESTIMATE_DISCLAIMER_STATUS, source: ESTIMATE_DISCLAIMER_SOURCE, missing }
}

export const NEEDS_AGENT_REVIEW = "NEEDS_AGENT_REVIEW" as const
export interface EstimateReview { state: typeof NEEDS_AGENT_REVIEW | "ESTIMATE_READY"; label: string; reasons: string[] }

export interface ClosingCostEstimate {
  version: "159C.1"
  phase: "before_contract" | "after_contract"
  asOf: string | null
  price: number
  priceBasis: string
  jurisdiction: { state: string | null; stateName: string | null; county: string | null; municipality: string | null; ladder: string[] }
  window: { earliest: string; latest: string; base: string; basis: "executed_contract" | "entered" | "assumed"; label: string } | null
  lines: EstimatedCostLine[]
  seller: { costs: MoneyRange; costsLabel: string; payoffs: number | null; proceeds: MoneyRange; proceedsLabel: string; isNet: boolean; before: string[]; review: EstimateReview }
  buyer: { costs: MoneyRange; costsLabel: string; before: string[]; review: EstimateReview }
  rangeExplanation: string
  refusals: string[]
  /** How this estimate was built for its phase (window / executed contract) — a method note, not the disclaimer. */
  methodNote: string
  /** The ONE disclaimer set's sentence for each side (seller net sheet / buyer closing costs), draft-marked. */
  disclaimers: Record<EstimateSide, EstimateDisclaimer>
}

/** The facts buildSellerNetOptions passes on (its own price, state, county and commission are added per option). */
export type SellerNetEstimateFacts = Omit<ClosingCostEstimateInput, "price" | "state" | "county" | "commission">

const c2 = (n: number) => Math.round(n * 100) / 100
const ZERO: MoneyRange = Object.freeze({ low: 0, base: 0, high: 0 })
const flat = (n: number): MoneyRange => ({ low: c2(n), base: c2(n), high: c2(n) })
const negR = (r: MoneyRange): MoneyRange => ({ low: c2(-r.high), base: c2(-r.base), high: c2(-r.low) })
const addR = (a: MoneyRange, b: MoneyRange): MoneyRange => ({ low: c2(a.low + b.low), base: c2(a.base + b.base), high: c2(a.high + b.high) })
const DAY_MS = 86_400_000
const YMD_159 = /^(\d{4})-(\d{2})-(\d{2})$/
function dayOf(s: unknown): number | null {
  const m = typeof s === "string" ? YMD_159.exec(s.trim()) : null
  if (!m) return null
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3])
  const t = Date.UTC(y, mo - 1, d), dt = new Date(t)
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? Math.round(t / DAY_MS) : null
}
const ymdOf = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10)
const CONF_RANK: Record<RuleConfidence, number> = { low: 0, medium: 1, high: 2 }
const minConf = (...cs: RuleConfidence[]): RuleConfidence => cs.reduce((a, b) => (CONF_RANK[b] < CONF_RANK[a] ? b : a), "high" as RuleConfidence)
const fromRegional = (p: CustomaryPayer): RulePayer => (p === "none" ? "seller" : p)
const PAYER_SIDES: Record<RulePayer, EstimateSide[]> = { seller: ["seller"], buyer: ["buyer"], split: ["seller", "buyer"], each: ["seller", "buyer"], varies: ["seller", "buyer"] }
const VARIES_WHY = "who pays varies by contract — the low end has the other side paying it; the base and high count it against this side"
const VARIES_CUSTOM_WHY = "who pays varies by local custom — the regional convention puts the seller at half to all of it and the buyer at none to half; the contract decides"

/** Each side's share of a whole-line amount under a payer custom (a half is rounded to the cent on the seller, the buyer takes the rest). */
function shareOut(payer: RulePayer, a: MoneyRange): { seller: MoneyRange; buyer: MoneyRange } {
  if (payer === "seller") return { seller: a, buyer: ZERO }
  if (payer === "buyer") return { seller: ZERO, buyer: a }
  if (payer === "each") return { seller: a, buyer: a }
  if (payer === "split") {
    const s = { low: c2(a.low / 2), base: c2(a.base / 2), high: c2(a.high / 2) }
    return { seller: s, buyer: { low: c2(a.low - s.low), base: c2(a.base - s.base), high: c2(a.high - s.high) } }
  }
  const v = { low: 0, base: a.base, high: a.high }
  return { seller: v, buyer: v }
}
/** The share when WHO PAYS comes from the regional convention, not a cited row. A "varies" custom takes the convention's own reviewed
 *  widths (lib/offers/regional-closing-costs.ts sellerShareFactor / buyerShareFactor — the seller half to all, the buyer none to half),
 *  so the two sides never double-claim or drop a cost between them; every other custom is shareOut. Wave 159, lane 159C, G159-06: the
 *  seller and buyer breakdowns priced owner's title with these factors before they moved onto this engine — merged here first. */
function shareOutByCustom(p: CustomaryPayer, a: MoneyRange): { seller: MoneyRange; buyer: MoneyRange } {
  if (p !== "varies") return shareOut(fromRegional(p), a)
  const part = (f: { low: number; high: number }): MoneyRange => ({ low: c2(a.low * f.low), base: c2((a.base * (f.low + f.high)) / 2), high: c2(a.high * f.high) })
  return { seller: part(sellerShareFactor(p)), buyer: part(buyerShareFactor(p)) }
}
const ruleSource = (r: ClosingCostRule): EstimateSource => ({ name: r.label, citation: r.citation, url: r.url, retrievedOn: r.retrievedOn, effectiveDate: r.effectiveDate, jurisdiction: r.jurisdiction })
const regionalSource = (conv: RegionalConventions): EstimateSource => ({ name: `${conv.stateName} regional default (the reviewed regional convention — not an industry standard)`, citation: REGIONAL_CONVENTION_CITATION, url: null, retrievedOn: null, effectiveDate: null, jurisdiction: `US-${conv.state}` })
const ruleTier = (r: ClosingCostRule): EstimateTier => (r.level === "municipality" ? "municipality_rule" : r.level === "county" ? "county_rule" : "state_rule")
const PAYER_WORDS: Record<RulePayer, string> = { seller: "the seller", buyer: "the buyer", split: "half each", each: "each side pays its own", varies: "varies — the contract decides" }
/** Rows exist for a more specific jurisdiction of this state on this line (so a missing county / city is a gap, not a statewide answer). */
const hasLocalRows = (line: ClosingCostRuleLine, state: string | null) => !!state && CLOSING_COST_RULES.some((r) => r.line === line && r.jurisdiction.startsWith(`US-${state}-`))
/** The badge of a row the table marks NOT VERIFIED at this amount (a needs-review row, or the part of a schedule this amount reaches):
 *  the line is UNAVAILABLE and says why — it is never priced around. null = the row is verified at this amount. */
const reviewBadgeOf = (r: ClosingCostRule, amount: number): string | null => {
  const why = closingCostReviewReason(r.formula, amount)
  return why ? `Unavailable — needs agent review: ${why}` : null
}

/** PURE. THE ONE estimated closing cost (wave 159, lane 159C). See the header above for the ladder and the rules it keeps. */
export function estimateClosingCosts(input: ClosingCostEstimateInput): ClosingCostEstimate {
  const refusals: string[] = []
  const code = normalizeStateCode(input.state ?? null)
  const conv = getRegionalConventions(code)
  const county = jurisdictionPart(input.county), municipality = jurisdictionPart(input.municipality)
  const ladder = jurisdictionLadder(code, input.county, input.municipality)
  const asOfDay = dayOf(input.asOf)
  if (asOfDay == null) refusals.push("The estimate date is not a real calendar date (year-month-day) — no window is assumed, so date-dependent lines are unavailable unless dates are entered.")

  // ── PRICE and WINDOW ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const ec = input.executedContract ?? null
  const ecDay = ec ? dayOf(ec.closingDate) : null
  if (ec && ecDay == null) refusals.push("The executed contract's closing date is not a real calendar date (year-month-day) — it is not used.")
  const afterContract = !!ec && ecDay != null
  const ecPrice = afterContract && typeof ec!.price === "number" && Number.isFinite(ec!.price) && ec!.price > 0 ? ec!.price : null
  const price = c2(ecPrice ?? Math.max(0, Number(input.price) || 0))
  const priceBasis = ecPrice != null ? `the executed contract's price (${ec!.source})` : "the scenario price"
  let window: ClosingCostEstimate["window"] = null
  {
    const cw = input.closingWindow
    const e = cw ? dayOf(cw.earliest) : null, l = cw ? dayOf(cw.latest) : null
    if (cw && !(e != null && l != null && e <= l && l - e <= 400)) refusals.push("The closing window entered is not usable (two real dates, earliest first, no more than about a year apart) — it is not used.")
    const mk = (a: number, b: number, basis: "executed_contract" | "entered" | "assumed", label: string) => ({ earliest: ymdOf(a), latest: ymdOf(b), base: ymdOf(a + Math.floor((b - a) / 2)), basis, label })
    if (afterContract) window = mk(ecDay!, ecDay!, "executed_contract", `Closing date ${ymdOf(ecDay!)} — from the executed contract (${ec!.source})`)
    else if (cw && e != null && l != null && e <= l && l - e <= 400) window = mk(e, l, "entered", `Closing window ${ymdOf(e)} to ${ymdOf(l)} — ${cw.source}`)
    else if (asOfDay != null) window = mk(asOfDay + ASSUMED_CLOSING_WINDOW_DAYS.from, asOfDay + ASSUMED_CLOSING_WINDOW_DAYS.to, "assumed", `Closing window ${ymdOf(asOfDay + ASSUMED_CLOSING_WINDOW_DAYS.from)} to ${ymdOf(asOfDay + ASSUMED_CLOSING_WINDOW_DAYS.to)} — ASSUMED (${ASSUMED_CLOSING_WINDOW_DAYS.from} to ${ASSUMED_CLOSING_WINDOW_DAYS.to} days after ${input.asOf}); no contract yet — enter the expected closing dates to narrow it`)
  }
  const windowDays: number[] = []
  if (window) for (let d = dayOf(window.earliest)!; d <= dayOf(window.latest)!; d++) windowDays.push(d)
  const sampleDates = window ? [...new Set([window.earliest, window.base, window.latest])] : []
  const ruleDate = window?.base ?? "9999-12-31"

  const lines: EstimatedCostLine[] = []
  const push = (l: Omit<EstimatedCostLine, "sides"> & { sides?: EstimateSide[] }) => lines.push({ ...l, sides: l.sides ?? PAYER_SIDES[l.payer] })
  const unavailable = (key: EstimateLineKey, label: string, payer: RulePayer, badge: string, note: string, source: EstimateSource | null = null, sides?: EstimateSide[]) =>
    push({ key, label, category: "unavailable", tier: "unavailable", confidence: "low", payer, payerNote: PAYER_WORDS[payer], seller: null, buyer: null, source, badge, rangeWhy: null, note, sides })
  const okAmt = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0
  const onFile = (key: EstimateLineKey, label: string, q: EstimateFigureOnFile, defaultPayer: RulePayer, sides?: EstimateSide[]) => {
    const payer: RulePayer = q.payer ?? (defaultPayer === "varies" || defaultPayer === "each" ? "seller" : defaultPayer)
    const tier: EstimateTier = q.kind === "document" ? "document_on_file" : q.kind === "quote" ? "quote_on_file" : afterContract ? "executed_contract" : "entered"
    const sh = shareOut(payer, flat(q.amount))
    push({ key, label, category: "known_fixed", tier, confidence: q.kind === "entered" ? "medium" : "high", payer, payerNote: q.payer ? "as the figure on file states" : PAYER_WORDS[payer],
      seller: sh.seller, buyer: sh.buyer, source: { name: `${q.source}${q.date ? `, ${q.date}` : ""}`, citation: null, url: null, retrievedOn: null, effectiveDate: null, jurisdiction: null }, badge: null, rangeWhy: null,
      note: q.kind === "entered" ? "A figure entered on the sheet — it replaces the estimate for this line." : "On file — it replaces the estimate for this line.", sides })
  }
  const quote = (k: keyof NonNullable<ClosingCostEstimateInput["quotes"]>): EstimateFigureOnFile | null => {
    const q = input.quotes?.[k]
    if (!q) return null
    // Plain English to a person: the line's name, never the input key.
    const nm = k === "prepaids" ? "prepaids" : (ESTIMATE_SHORT_NAME[k as EstimateLineKey] ?? "closing-cost")
    if (!okAmt(q.amount) || !String(q.source ?? "").trim()) { refusals.push(`The ${nm} figure on file is not a usable amount with a named source — the estimate is used instead.`); return null }
    if (q.kind === "quote" && !String(q.date ?? "").trim()) { refusals.push(`The ${nm} quote has no date — it is not used until its date is recorded; the estimate stands.`); return null }
    return q
  }
  /** A rule-priced line over the window: the rule in force at each sampled date; low / high across them; base at the base date. */
  const ruled = (ruleLine: ClosingCostRuleLine, amountOf: (r: ClosingCostRule) => number | null): { rule: ClosingCostRule; range: MoneyRange | null; changed: boolean } | null => {
    const dates = sampleDates.length ? sampleDates : [ruleDate]
    const rules = dates.map((d) => closingCostRuleFor(ruleLine, ladder, d))
    const baseRule = closingCostRuleFor(ruleLine, ladder, ruleDate) ?? rules.find((r) => r) ?? null
    if (!baseRule) return null
    const vals = rules.map((r) => (r ? amountOf(r) : null))
    const baseVal = amountOf(baseRule)
    if (vals.some((v) => v == null) || baseVal == null) return { rule: baseRule, range: null, changed: false }
    const nums = vals as number[]
    return { rule: baseRule, range: { low: c2(Math.min(...nums)), base: c2(baseVal), high: c2(Math.max(...nums)) }, changed: new Set(rules.map((r) => r?.key)).size > 1 }
  }

  // ── 1. COMMISSION (seller) — signed, or an example typed as one, or unavailable ─────────────────────────────────────────────
  {
    const t = input.commission ?? null
    const amt = t ? commissionAtPrice(t, price) : null
    if (!t || t.basis === "not_provided" || amt == null) unavailable("commission", "Commission", "seller", "Commission not agreed — no signed agreement on this deal and no example entered", "A rate is never assumed; the proceeds are before it.")
    else push({ key: "commission", label: "Commission", category: t.basis === "signed_agreement" ? "known_fixed" : "negotiated", tier: t.basis === "signed_agreement" ? "signed_agreement" : "entered",
      confidence: t.basis === "signed_agreement" ? "high" : "medium", payer: "seller", payerNote: "the listing agreement", seller: flat(amt), buyer: ZERO,
      source: { name: t.label, citation: null, url: null, retrievedOn: null, effectiveDate: null, jurisdiction: null }, badge: null, rangeWhy: null,
      note: t.basis === "signed_agreement" ? "From the signed listing agreement." : "An EXAMPLE entered for this scenario — not an agreed rate." })
  }
  // ── 2. CONCESSIONS — read BEFORE the totals: a seller credit to the buyer ──────────────────────────────────────────────────
  if (input.concessions) {
    const cn = input.concessions
    if (!okAmt(cn.amount) || !String(cn.source ?? "").trim()) refusals.push("The seller concession is not a usable amount with a named source — it is not used.")
    else if (cn.amount > 0) push({ key: "sellerConcessions", label: "Seller concessions / credits to the buyer", category: "negotiated", tier: afterContract ? "executed_contract" : "entered", confidence: "high", payer: "seller",
      payerNote: "the offer / contract", seller: flat(cn.amount), buyer: negR(flat(cn.amount)), sides: ["seller", "buyer"], source: { name: cn.source, citation: null, url: null, retrievedOn: null, effectiveDate: null, jurisdiction: null },
      badge: null, rangeWhy: null, note: "Reduces the seller's proceeds and the buyer's cash to close by the same amount." })
  }
  // ── 3. TRANSFER / DEED TAXES ─────────────────────────────────────────────────────────────────────────────────────────────
  {
    const q = quote("transferTax")
    if (q) onFile("transferTax", "Transfer / deed tax", q, closingCostRuleFor("transfer_tax", ladder, ruleDate)?.payer ?? "seller")
    else {
      const r = ruled("transfer_tax", (rule) => applyClosingCostFormula(rule.formula, price))
      if (r && r.range) {
        const payer: RulePayer = r.rule.payer ?? (conv ? fromRegional(conv.transferTaxPayer) : "varies")
        const countyGap = r.rule.level === "state" && !county && hasLocalRows("transfer_tax", code)
        const sh = shareOut(payer, r.range)
        const none = r.rule.formula.kind === "no_tax"
        push({ key: "transferTax", label: none ? `Transfer tax — none (${r.rule.label.replace(/^[A-Z][A-Za-z .]+ — /, "")})` : r.rule.label, category: none ? "known_fixed" : r.changed ? "date_dependent" : "rate_dependent", tier: ruleTier(r.rule),
          confidence: countyGap ? "low" : minConf(r.rule.confidence, r.rule.payerConfidence ?? "low"), payer, payerNote: r.rule.payerBasis ?? `the ${conv?.stateName ?? "state"} regional convention (labelled)`,
          seller: sh.seller, buyer: sh.buyer, source: ruleSource(r.rule), badge: countyGap ? "County needed — a county rate may apply" : null,
          rangeWhy: r.changed ? `the rate schedule changes inside the closing window (${r.rule.label}, effective ${r.rule.effectiveDate ?? "date not stated"})` : payer === "varies" ? VARIES_WHY : null, note: r.rule.caveats })
      } else if (r && !r.range) unavailable("transferTax", r.rule.label, r.rule.payer ?? (conv ? fromRegional(conv.transferTaxPayer) : "seller"), reviewBadgeOf(r.rule, price) ?? "Transfer tax not computable from the rule — the title company's figure is needed", r.rule.caveats, ruleSource(r.rule))
      else if (conv) {
        const payer = fromRegional(conv.transferTaxPayer)
        const amt = flat((price * conv.transferTaxPct) / 100)
        const sh = shareOut(payer, amt)
        push({ key: "transferTax", label: `Transfer / deed tax (${conv.stateName} regional default)`, category: "rate_dependent", tier: "regional_default", confidence: "low", payer,
          payerNote: `the ${conv.stateName} regional convention (labelled)`, seller: sh.seller, buyer: sh.buyer, source: regionalSource(conv), badge: "No state or county rule on file — the title company's figure is needed",
          rangeWhy: payer === "varies" ? VARIES_WHY : null, note: conv.transferTaxNote })
      } else unavailable("transferTax", "Transfer / deed tax", "varies", "Property state needed", "Without the state no rule applies.")
    }
    // A second state / county levy (Miami-Dade's surtax, a county tax, a mansion tax, a recordation tax) — exempt property types are not
    // charged, an unknown type is a range and a badge (only where the row names exempt types); nothing owed at this price → no line.
    const s = ruled("transfer_surtax", (rule) => applyClosingCostFormula(rule.formula, price))
    if (s && !q) {
      const payer = s.rule.payer ?? (conv ? fromRegional(conv.transferTaxPayer) : "varies")
      const sReview = reviewBadgeOf(s.rule, price)
      if (sReview || !s.range) unavailable("transferSurtax", s.rule.label, payer, sReview ?? "Not computable from the rule — the title company's figure is needed", s.rule.caveats, ruleSource(s.rule))
      else {
        const pt = String(input.propertyType ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_")
        const exemptTypes = s.rule.propertyTypesExempt ?? []
        const exWords = s.rule.exemptWords ?? "a single-family dwelling"
        const exempt = !!pt && exemptTypes.includes(pt)
        const known = exemptTypes.length === 0 || !!pt
        if (exempt || s.range.high > 0) {
          const amt: MoneyRange = exempt ? ZERO : known ? s.range : { low: 0, base: s.range.base, high: s.range.high }
          const sh = shareOut(payer, amt)
          push({ key: "transferSurtax", label: exempt ? `${s.rule.label} — not due (${exWords})` : s.rule.label, category: "rate_dependent", tier: ruleTier(s.rule),
            confidence: known ? minConf(s.rule.confidence, s.rule.payerConfidence ?? "low") : "low", payer, payerNote: s.rule.payerBasis ?? PAYER_WORDS[payer], seller: sh.seller, buyer: sh.buyer, source: ruleSource(s.rule),
            badge: known ? null : "Property type needed — the surtax depends on it", rangeWhy: known ? (payer === "varies" ? VARIES_WHY : null) : `the property type is not known: the low end is ${exWords} (not due), the base and high are any other property`, note: s.rule.caveats })
        }
      }
    }
    // A local (city / municipal / county) transfer tax: the place's row, the state's "rest of the state" row, or a gap the badge names
    // when this state has only place rows. A NOT VERIFIED row is unavailable with its reason; a row of no tax prints no line.
    const lt = ruled("local_transfer_tax", (rule) => applyClosingCostFormula(rule.formula, price))
    if (lt && !q) {
      const payer = lt.rule.payer ?? (conv ? fromRegional(conv.transferTaxPayer) : "varies")
      const ltReview = reviewBadgeOf(lt.rule, price)
      if (ltReview || !lt.range) unavailable("localTransferTax", lt.rule.label, payer, ltReview ?? "Local transfer tax not computable from the rule — the title company's figure is needed", lt.rule.caveats, ruleSource(lt.rule))
      else if (lt.rule.formula.kind !== "no_tax") {
        const sh = shareOut(payer, lt.range)
        push({ key: "localTransferTax", label: lt.rule.label, category: "rate_dependent", tier: ruleTier(lt.rule), confidence: minConf(lt.rule.confidence, lt.rule.payerConfidence ?? "low"), payer,
          payerNote: lt.rule.payerBasis ?? PAYER_WORDS[payer], seller: sh.seller, buyer: sh.buyer, source: ruleSource(lt.rule), badge: null, rangeWhy: payer === "varies" ? VARIES_WHY : null, note: lt.rule.caveats })
      }
    }
    // A second local levy (Chicago's CTA portion, a Maryland county's recordation tax): only where a row exists — the gap, if any, is
    // already named by the local transfer-tax line.
    const ls = ruled("local_transfer_surtax", (rule) => applyClosingCostFormula(rule.formula, price))
    if (ls && !q) {
      const payer = ls.rule.payer ?? (conv ? fromRegional(conv.transferTaxPayer) : "varies")
      const lsReview = reviewBadgeOf(ls.rule, price)
      if (lsReview || !ls.range) unavailable("localTransferSurtax", ls.rule.label, payer, lsReview ?? "Not computable from the rule — the title company's figure is needed", ls.rule.caveats, ruleSource(ls.rule))
      else if (ls.rule.formula.kind !== "no_tax" && ls.range.high > 0) {
        const sh = shareOut(payer, ls.range)
        push({ key: "localTransferSurtax", label: ls.rule.label, category: "rate_dependent", tier: ruleTier(ls.rule), confidence: minConf(ls.rule.confidence, ls.rule.payerConfidence ?? "low"), payer,
          payerNote: ls.rule.payerBasis ?? PAYER_WORDS[payer], seller: sh.seller, buyer: sh.buyer, source: ruleSource(ls.rule), badge: null, rangeWhy: payer === "varies" ? VARIES_WHY : null, note: ls.rule.caveats })
      }
    }
    if (!lt && !q && hasLocalRows("local_transfer_tax", code)) {
      unavailable("localTransferTax", "Local transfer tax", conv ? fromRegional(conv.transferTaxPayer) : "varies", municipality || county ? "No rule on file for this city — the title company's figure is needed" : "City / municipality needed for the local transfer tax", "Local transfer and excise taxes are set city by city.")
    }
    const tf = ruled("state_technology_fee", (rule) => applyClosingCostFormula(rule.formula, price))
    if (tf && tf.range && !q) {
      const payer = tf.rule.payer ?? "seller"
      const sh = shareOut(payer, tf.range)
      push({ key: "stateTechnologyFee", label: tf.rule.label, category: "known_fixed", tier: ruleTier(tf.rule), confidence: minConf(tf.rule.confidence, tf.rule.payerConfidence ?? "low"), payer,
        payerNote: tf.rule.payerBasis ?? PAYER_WORDS[payer], seller: sh.seller, buyer: sh.buyer, source: ruleSource(tf.rule), badge: null, rangeWhy: null, note: tf.rule.caveats })
    }
  }
  // ── 4. TITLE, SETTLEMENT, RECORDING — a combined figure on file replaces the seller's share of all three ─────────────────────
  const combined = quote("closingCosts")
  if (combined) onFile("closingCosts", "Title, escrow and settlement charges (combined figure)", combined, "seller", ["seller"])
  const sideList = (payer: RulePayer): EstimateSide[] => PAYER_SIDES[payer].filter((sd) => !(combined && sd === "seller"))
  const dropSeller = <T extends { seller: MoneyRange | null }>(x: T): T => (combined ? { ...x, seller: null } : x)
  {
    const q = quote("ownerTitle")
    if (q && !combined) onFile("ownerTitle", "Owner's title insurance", q, "seller")
    else if (!q) {
      const prem = closingCostRuleFor("owner_title_premium", ladder, ruleDate)
      const payerRule = closingCostRuleFor("owner_title_payer", ladder, ruleDate)
      const countyGap = !payerRule && !county && hasLocalRows("owner_title_payer", code)
      const regime = closingCostRuleFor("title_regime", ladder, ruleDate)
      const regimeNote = regime && regime.formula.kind === "title_regime" ? ` Title rates here: ${TITLE_REGIME_WORDS[regime.formula.regime]} (${regime.citation}; read ${regime.retrievedOn}).` : ""
      if (prem) {
        const amt = applyClosingCostFormula(prem.formula, price)
        const payer: RulePayer = payerRule?.payer ?? prem.payer ?? (conv ? fromRegional(conv.ownerTitlePayer) : "varies")
        const byCustom = !payerRule?.payer && !prem.payer && !!conv
        const payerConf: RuleConfidence = payerRule?.payerConfidence ?? prem.payerConfidence ?? "low"
        if (amt == null) unavailable("ownerTitle", prem.label, payer, "Title premium not computable here for this amount — the title company's figure is needed", prem.caveats, ruleSource(prem), sideList(payer))
        else {
          const sh = byCustom && conv ? shareOutByCustom(conv.ownerTitlePayer, flat(amt)) : shareOut(payer, flat(amt))
          // Who pays the owner's policy is COUNTY CUSTOM, so both sheets print the line (the other side's reads "Paid by … by custom"),
          // and a low-confidence custom (sources conflict) carries a badge saying the agent confirms it.
          push(dropSeller({ key: "ownerTitle", label: "Owner's title insurance", category: "rate_dependent", tier: ruleTier(prem), confidence: minConf(prem.confidence, payerConf), payer,
            payerNote: payerRule?.payerBasis ?? prem.payerBasis ?? PAYER_WORDS[payer], seller: sh.seller, buyer: sh.buyer, source: ruleSource(prem),
            badge: countyGap ? "County needed — who pays the owner's policy is county custom" : payerConf === "low" ? "Who pays needs confirming — sources conflict on this county's custom; the contract decides" : null, rangeWhy: payer === "varies" ? (byCustom ? VARIES_CUSTOM_WHY : VARIES_WHY) : null,
            note: `${prem.label}. ${prem.caveats}${payerRule ? ` Payer: ${payerRule.caveats}` : ""}${regimeNote}`, sides: sideList("each") }))
        }
      } else if (conv) {
        // The payer: a county / state custom row when one exists (it outranks the regional convention), else the convention, labelled.
        const payer: RulePayer = payerRule?.payer ?? fromRegional(conv.ownerTitlePayer)
        const byCustom = !payerRule?.payer
        const band: MoneyRange = { low: c2((price * conv.ownerTitleLowPct) / 100), base: c2((price * (conv.ownerTitleLowPct + conv.ownerTitleHighPct)) / 200), high: c2((price * conv.ownerTitleHighPct) / 100) }
        const sh = byCustom ? shareOutByCustom(conv.ownerTitlePayer, band) : shareOut(payer, band)
        push(dropSeller({ key: "ownerTitle", label: `Owner's title insurance (${conv.stateName} regional default)`, category: "rate_dependent", tier: "regional_default", confidence: "low", payer,
          payerNote: payerRule?.payerBasis ?? `the ${conv.stateName} regional convention (labelled)`, seller: sh.seller, buyer: sh.buyer, source: regionalSource(conv), badge: "No promulgated rate on file — the title company's quote is needed",
          rangeWhy: `a regional band of ${conv.ownerTitleLowPct}% to ${conv.ownerTitleHighPct}% of the price${payer === "varies" ? `; ${byCustom ? VARIES_CUSTOM_WHY : VARIES_WHY}` : ""}`, note: `${conv.titleNote}${regimeNote}`, sides: sideList("each") }))
      } else unavailable("ownerTitle", "Owner's title insurance", "varies", "Property state needed", "Without the state no rule applies.", null, sideList("varies"))
    }
  }
  {
    const q = quote("settlementFee")
    const settleLabel = !conv ? "Settlement / closing fee" : conv.settlementModel === "attorney" ? "Closing attorney fee" : conv.settlementModel === "escrow_company" ? "Escrow fee" : "Settlement / closing fee"
    if (q && !combined) onFile("settlementFee", settleLabel, q, "seller")
    else if (!q) {
      const payerRule = closingCostRuleFor("settlement_fee_payer", ladder, ruleDate)
      const payer: RulePayer = payerRule?.payer ?? "each"
      if (conv) {
        const band: MoneyRange = { low: c2(conv.settlementFeeLow), base: c2((conv.settlementFeeLow + conv.settlementFeeHigh) / 2), high: c2(conv.settlementFeeHigh) }
        const sh = shareOut(payer, band)
        push(dropSeller({ key: "settlementFee", label: `${settleLabel} (${conv.stateName} regional default)`, category: "negotiated", tier: "regional_default", confidence: "low", payer,
          payerNote: payerRule?.payerBasis ?? "each side customarily pays its own settlement charge (regional convention — the contract controls)", seller: sh.seller, buyer: sh.buyer,
          source: payerRule ? { ...regionalSource(conv), name: `${regionalSource(conv).name}; split per ${payerRule.citation}` } : regionalSource(conv),
          badge: "Settlement / escrow quote needed", rangeWhy: `the ${conv.stateName} regional band for the fee, $${conv.settlementFeeLow} to $${conv.settlementFeeHigh}`, note: "The settlement or escrow company's quote replaces this line.", sides: sideList(payer) }))
      } else unavailable("settlementFee", settleLabel, "each", "Property state needed", "Without the state no rule applies.", null, sideList("each"))
    }
  }
  {
    const q = quote("recording")
    if (q && !combined) onFile("recording", "Recording fees", q, "seller", ["seller"])
    // Only a per-page row prices a recording fee; any other row on this line is treated as no row (the regional band, labelled).
    const recRule = closingCostRuleFor("recording_fee", ladder, ruleDate)
    const rule = recRule && recRule.formula.kind === "per_page" ? recRule : null
    const pg = RECORDING_PAGE_ASSUMPTION
    const pages = (doc: "deed" | "mortgage" | "release"): MoneyRange => {
      const given = Number(input.recordingPages?.[doc])
      return given > 0 ? { low: given, base: given, high: given } : pg[doc]
    }
    const fee = (doc: "deed" | "mortgage" | "release"): MoneyRange | null => {
      if (!rule) return null
      const p = pages(doc)
      const lo = recordingFeeFor(rule.formula, p.low), ba = recordingFeeFor(rule.formula, p.base), hi = recordingFeeFor(rule.formula, p.high)
      return lo == null || ba == null || hi == null ? null : { low: lo, base: ba, high: hi }
    }
    const assumedPages = !(Number(input.recordingPages?.deed) > 0)
    if (rule) {
      // SELLER: Florida — only documents needed to cure title (often none); elsewhere on the ladder — one lien release per payoff.
      const rel = fee("release")!
      let seller: MoneyRange
      let sellerWhy: string
      if (rule.jurisdiction === "US-FL") { seller = { low: 0, base: 0, high: rel.high }; sellerWhy = "the seller records only documents needed to cure title — often none (CRSP-17 ¶5(a))" }
      else {
        const n = Array.isArray(input.payoffs) ? input.payoffs.length : null
        seller = n == null ? { low: 0, base: rel.base, high: rel.high } : { low: c2(rel.low * n), base: c2(rel.base * n), high: c2(rel.high * n) }
        sellerWhy = n == null ? "the number of liens to release is not known (no payoff statement)" : `${n} lien release${n === 1 ? "" : "s"}; ${pg.label}`
      }
      // BUYER: the deed, plus one mortgage per new loan (unknown financing → deed only at the low end, one mortgage at base / high).
      const deed = fee("deed")!, mort = fee("mortgage")!
      const fin = input.buyerFinancing ?? null
      const nLoans = fin?.kind === "loans" ? fin.loans.length : fin?.kind === "cash" ? 0 : null
      const buyer: MoneyRange = nLoans == null ? { low: deed.low, base: c2(deed.base + mort.base), high: c2(deed.high + mort.high) } : { low: c2(deed.low + mort.low * nLoans), base: c2(deed.base + mort.base * nLoans), high: c2(deed.high + mort.high * nLoans) }
      const showSeller = !(q && !combined) && !combined
      push({ key: "recording", label: `${rule.label}`, category: "known_fixed", tier: ruleTier(rule), confidence: minConf(rule.confidence, rule.payerConfidence ?? "low", assumedPages ? "medium" : "high"), payer: "each",
        payerNote: rule.payerBasis ?? PAYER_WORDS.each, seller: showSeller ? seller : null, buyer, source: ruleSource(rule), badge: nLoans == null ? "Financing needed — a mortgage is recorded only with a loan" : null,
        rangeWhy: `${showSeller ? `seller: ${sellerWhy}; ` : ""}buyer: the deed${nLoans == null ? " and, if financed, one mortgage" : nLoans ? ` and ${nLoans} mortgage${nLoans === 1 ? "" : "s"}` : ""}${assumedPages ? `; ${pg.label}` : ""}`,
        note: rule.caveats, sides: showSeller ? ["seller", "buyer"] : ["buyer"] })
    } else if (conv) {
      const band: MoneyRange = { low: c2(conv.recordingFeeLow), base: c2((conv.recordingFeeLow + conv.recordingFeeHigh) / 2), high: c2(conv.recordingFeeHigh) }
      const showSeller = !(q && !combined) && !combined
      push({ key: "recording", label: `Recording fees (${conv.stateName} regional default)`, category: "known_fixed", tier: "regional_default", confidence: "low", payer: "each",
        payerNote: "each side records its own documents (regional convention — the contract controls)", seller: showSeller ? band : null, buyer: band, source: regionalSource(conv),
        badge: "No county recording rule on file — the settlement agent's figure is needed", rangeWhy: `the ${conv.stateName} regional band, $${conv.recordingFeeLow} to $${conv.recordingFeeHigh}`, note: "Recording charges are set by the county.", sides: showSeller ? ["seller", "buyer"] : ["buyer"] })
    } else unavailable("recording", "Recording fees", "each", "Property state needed", "Without the state no rule applies.", null, q || combined ? ["buyer"] : ["seller", "buyer"])
  }
  // ── 5. THE BUYER'S LOAN: note / mortgage taxes, the lender's policy, prepaid interest ─────────────────────────────────────────
  {
    const fin = input.buyerFinancing ?? null
    const loans = fin?.kind === "loans" ? fin.loans.filter((l) => okAmt(l.amount) && l.amount > 0) : []
    for (const [line, key, label] of [["note_stamp_tax", "noteStamps", "Note / mortgage documentary stamps"], ["intangible_tax", "intangibleTax", "Intangible tax on the mortgage"]] as Array<[ClosingCostRuleLine, EstimateLineKey, string]>) {
      const rule = closingCostRuleFor(line, ladder, ruleDate)
      if (!rule || fin?.kind === "cash") continue
      if (fin == null) { unavailable(key, rule.label, "buyer", reviewBadgeOf(rule, 0) ?? "Loan amount needed (or cash)", rule.caveats, ruleSource(rule)); continue }
      // A NOT VERIFIED row, or a loan the rule cannot price, is unavailable — never counted as nothing.
      const loanReview = loans.map((l) => reviewBadgeOf(rule, l.amount)).find((b) => !!b) ?? null
      const perLoan = loans.map((l) => applyClosingCostFormula(rule.formula, l.amount))
      if (loanReview || perLoan.some((v) => v == null)) { unavailable(key, rule.label, rule.payer ?? "buyer", loanReview ?? "Not computable from the rule for this loan — the lender's or title company's figure is needed", rule.caveats, ruleSource(rule), ["buyer"]); continue }
      const total = (perLoan as number[]).reduce((a, v) => a + v, 0)
      push({ key, label: rule.label || label, category: "rate_dependent", tier: ruleTier(rule), confidence: minConf(rule.confidence, rule.payerConfidence ?? "low"), payer: rule.payer ?? "buyer",
        payerNote: rule.payerBasis ?? PAYER_WORDS.buyer, seller: ZERO, buyer: flat(total), source: ruleSource(rule), badge: null, rangeWhy: null, note: `${loans.length} loan${loans.length === 1 ? "" : "s"}. ${rule.caveats}`, sides: ["buyer"] })
    }
    const lt = quote("lenderTitle"), pre = quote("prepaids")
    if (lt) onFile("lenderTitle", lt.amount === 0 ? `Lender's title policy — ${lt.source.charAt(0).toLowerCase()}${lt.source.slice(1)}` : "Lender's title policy", lt, "buyer", ["buyer"])
    else if (fin == null || loans.length) {
      unavailable("lenderTitle", "Lender's title policy", "buyer", fin == null ? "Financing needed" : "Lender's policy quote needed — priced by the title company with the owner's policy", "The lender's (simultaneous-issue) policy and its endorsements are not estimated here.", null, ["buyer"])
    }
    if (pre) onFile("prepaidInterest", "Prepaid interest, taxes and insurance (combined figure)", pre, "buyer", ["buyer"])
    else if (fin == null) unavailable("prepaidInterest", "Prepaid interest", "buyer", "Financing needed — loan amount and rate from the Loan Estimate", "Interest from the closing date to the end of that month.", null, ["buyer"])
    else if (loans.length) {
      const noRate = loans.some((l) => !(typeof l.ratePct === "number" && Number.isFinite(l.ratePct) && l.ratePct >= 0))
      if (noRate) unavailable("prepaidInterest", "Prepaid interest", "buyer", "Interest rate needed — from the Loan Estimate (never assumed)", "Interest from the closing date to the end of that month.", null, ["buyer"])
      else if (!window) unavailable("prepaidInterest", "Prepaid interest", "buyer", "Closing dates needed", "Interest from the closing date to the end of that month.", null, ["buyer"])
      else {
        const yearly = loans.reduce((a, l) => a + (l.amount * (l.ratePct as number)) / 100, 0)
        const at = (day: number) => { const dt = new Date(day * DAY_MS); const dim = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate(); return c2((yearly * (dim - dt.getUTCDate() + 1)) / 365) }
        const vals = windowDays.map(at)
        const dayCounts = windowDays.map((d) => { const dt = new Date(d * DAY_MS); return new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate() - dt.getUTCDate() + 1 })
        push({ key: "prepaidInterest", label: "Prepaid interest (closing date to month end)", category: "date_dependent", tier: "entered", confidence: "medium", payer: "buyer",
          payerNote: "the borrower's (TREC 20-18 ¶12A(2) lists it among the buyer's expenses)", seller: ZERO, buyer: { low: Math.min(...vals), base: at(dayOf(window.base)!), high: Math.max(...vals) }, sides: ["buyer"],
          source: { name: "the loan amount and rate entered (Loan Estimate)", citation: null, url: null, retrievedOn: null, effectiveDate: null, jurisdiction: null }, badge: null,
          rangeWhy: window.earliest === window.latest ? null : `the closing date anywhere in ${window.earliest} to ${window.latest} — from ${Math.min(...dayCounts)} to ${Math.max(...dayCounts)} days of interest`, note: "Per-diem on a 365-day year; the lender's own day count and first-payment date replace it." })
      }
    }
  }
  // ── 6. PROPERTY-TAX PRORATION — date-dependent; computed at every day of the window by the ONE proration math (prorateTax) ───
  {
    const q = quote("propertyTaxProration")
    const instr = input.prorationInstruction ?? null
    const conventionRule = closingCostRuleFor("property_tax_proration", ladder, ruleDate)
    if (q) onFile("propertyTaxProration", "Property-tax proration", q, "seller", ["seller", "buyer"])
    else if (instr) {
      const p = prorateTax(instr)
      if (!p.ok) unavailable("propertyTaxProration", "Property-tax proration", "seller", `The deal's proration instruction is incomplete: ${p.missing.join(", ")}`, "From the settlement agent's instruction for this deal.")
      else {
        const signed = p.direction === "seller_credits_buyer" ? p.amount : -p.amount
        push({ key: "propertyTaxProration", label: "Property-tax proration (the deal's instruction)", category: "date_dependent", tier: afterContract ? "executed_contract" : "entered", confidence: "high", payer: "seller",
          payerNote: p.direction === "seller_credits_buyer" ? "the seller credits the buyer" : "the buyer reimburses the seller", seller: flat(signed), buyer: flat(-signed), sides: ["seller", "buyer"],
          source: { name: instr.source, citation: null, url: null, retrievedOn: null, effectiveDate: null, jurisdiction: null }, badge: null, rangeWhy: null, note: p.note })
      }
    } else if (conventionRule && conventionRule.formula.kind === "proration_convention" && window) {
      const f = conventionRule.formula
      const billed = input.annualPropertyTax && okAmt(input.annualPropertyTax.amount) && input.annualPropertyTax.amount > 0 ? input.annualPropertyTax : null
      const taxLow = billed ? billed.amount : conv ? (price * conv.propertyTaxLowPct) / 100 : 0
      const taxHigh = billed ? billed.amount : conv ? (price * conv.propertyTaxHighPct) / 100 : 0
      const taxBase = (taxLow + taxHigh) / 2
      const srcText = billed ? billed.source : `${conv?.stateName ?? "regional"} regional default tax band`
      const periodStartFor = (day: number) => {
        const y = new Date(day * DAY_MS).getUTCFullYear()
        const thisYear = `${y}-${f.periodStartMonthDay}`
        return dayOf(thisYear)! <= day ? thisYear : `${y - 1}-${f.periodStartMonthDay}`
      }
      const sellerCost = (day: number, annual: number): number | null => {
        if (!(annual > 0)) return null
        const p = prorateTax({ annualTax: annual, periodStart: periodStartFor(day), timing: f.timing, closeDate: ymdOf(day), closingDayOwner: f.closingDayOwner, dayBasis: f.dayBasis, source: `${conventionRule.citation} — ${srcText}` })
        return p.ok ? (p.direction === "seller_credits_buyer" ? p.amount : -p.amount) : null
      }
      const lows = windowDays.map((d) => sellerCost(d, taxLow)), highs = windowDays.map((d) => sellerCost(d, taxHigh))
      const baseVal = sellerCost(dayOf(window.base)!, taxBase)
      if (lows.some((v) => v == null) || highs.some((v) => v == null) || baseVal == null) unavailable("propertyTaxProration", "Property-tax proration", "seller", "Tax bill needed", "No bill and no regional band to estimate from.", ruleSource(conventionRule), ["seller", "buyer"])
      else {
        const seller: MoneyRange = { low: c2(Math.min(...(lows as number[]), ...(highs as number[]))), base: c2(baseVal), high: c2(Math.max(...(lows as number[]), ...(highs as number[]))) }
        const why: string[] = []
        if (window.earliest !== window.latest) why.push(`the closing date anywhere in ${window.earliest} to ${window.latest}${window.basis === "assumed" ? " (an assumed window)" : ""}`)
        if (!billed && conv) why.push(`no tax bill on file — the ${conv.stateName} regional default of ${conv.propertyTaxLowPct}% to ${conv.propertyTaxHighPct}% of the price a year`)
        push({ key: "propertyTaxProration", label: "Property-tax proration", category: "date_dependent", tier: billed ? ruleTier(conventionRule) : "regional_default", confidence: billed ? conventionRule.confidence : "low",
          payer: "seller", payerNote: f.timing === "arrears" ? `paid in arrears: the seller credits the buyer for the seller's days (${f.closingDayOwner === "buyer" ? "the buyer" : "the seller"} owns the closing day)` : "paid in advance: the buyer reimburses the seller",
          seller, buyer: negR(seller), sides: ["seller", "buyer"], source: ruleSource(conventionRule), badge: billed ? null : "Tax bill needed — the county tax record or bill", rangeWhy: why.length ? why.join("; ") : null,
          note: `${conventionRule.caveats} Tax figure: ${srcText}.` })
      }
    } else unavailable("propertyTaxProration", "Property-tax proration", "seller", !window ? "Closing dates needed" : "Proration convention needed — the settlement agent's instruction (arrears or advance, the tax period, the day count)", "No convention row for this state is on file; one state's custom is never applied to another.", null, ["seller", "buyer"])
  }
  // ── 7. HOA, OTHER SELLER ITEMS, PAYOFFS ──────────────────────────────────────────────────────────────────────────────────────
  if (input.hoa && okAmt(input.hoa.amount)) push({ key: "hoa", label: "HOA dues / estoppel / transfer fees", category: "known_fixed", tier: "entered", confidence: "medium", payer: "seller", payerNote: "the HOA statement",
    seller: flat(input.hoa.amount), buyer: ZERO, source: { name: input.hoa.source, citation: null, url: null, retrievedOn: null, effectiveDate: null, jurisdiction: null }, badge: null, rangeWhy: null, note: "From the HOA's statement." })
  else if (input.hasHoa) unavailable("hoa", "HOA dues / estoppel / transfer fees", "seller", "HOA statement needed", "The association's statement sets the dues owed and its fees.")
  for (const it of input.otherItems ?? []) {
    if (!okAmt(it.amount) || !String(it.label ?? "").trim()) { refusals.push(`"${String(it.label ?? "an item")}" is not a usable amount — it is not used.`); continue }
    const sd: EstimateSide = it.side ?? "seller"
    const amt = flat(it.credit ? -it.amount : it.amount)
    push({ key: "otherItem", label: it.label, category: "known_fixed", tier: "entered", confidence: "medium", payer: sd, payerNote: "entered on the sheet", seller: sd === "seller" ? amt : ZERO, buyer: sd === "buyer" ? amt : ZERO, sides: [sd],
      source: { name: it.source, citation: null, url: null, retrievedOn: null, effectiveDate: null, jurisdiction: null }, badge: null, rangeWhy: null, note: it.credit ? `A credit TO the ${sd}.` : "Entered on the sheet." })
  }
  const payoffsKnown = Array.isArray(input.payoffs)
  const bal = input.recordedBalance && okAmt(input.recordedBalance.amount) && String(input.recordedBalance.source ?? "").trim() ? input.recordedBalance : null
  if (!payoffsKnown) unavailable("mortgagePayoff", "Mortgage payoff", "seller",
    bal ? `Payoff statement needed — the mortgage amount on record, ${estimateUsd(bal.amount)} (${bal.source}), is not today's loan balance and never the payoff, and is not used as one` : "Payoff statement needed — a payoff is never estimated from the loan amount, equity or a lien",
    bal ? "A mortgage amount on record can be the original principal; today's balance differs, and the payoff adds interest to the payoff date, fees and escrow — so it is shown for reference only. Only the servicer's payoff statement is the payoff: request it from each servicer." : "Request the payoff statement from each lender.", null, ["seller"])
  else if ((input.payoffs as ReadonlyArray<{ amount: number; source: string }>).length === 0) push({ key: "mortgagePayoff", label: "Mortgage payoff — none (owned free and clear)", category: "known_fixed", tier: "entered", confidence: "high", payer: "seller",
    payerNote: "the seller", seller: ZERO, buyer: ZERO, sides: ["seller"], source: null, badge: null, rangeWhy: null, note: "No lien to pay off, as stated." })
  else (input.payoffs as ReadonlyArray<{ amount: number; source: string }>).forEach((p, i, all) => {
    if (!okAmt(p.amount)) { refusals.push(`Payoff ${i + 1} is not a usable amount — it is not used.`); return }
    push({ key: "mortgagePayoff", label: all.length > 1 ? `Mortgage payoff (lien ${i + 1} of ${all.length})` : "Mortgage payoff", category: "known_fixed", tier: "document_on_file", confidence: "high", payer: "seller", payerNote: "the seller",
      seller: flat(p.amount), buyer: ZERO, sides: ["seller"], source: { name: p.source, citation: null, url: null, retrievedOn: null, effectiveDate: null, jurisdiction: null }, badge: null, rangeWhy: null, note: "From the payoff statement." })
  })

  // ── STALE RULE TABLE → REFRESH, NOT CERTAINTY (owner 2026-12-07, G159-06) ──────────────────────────────────────────────────
  // A line priced from a cited row read more than RULE_TABLE_REFRESH_DAYS before the estimate date keeps its figure for
  // reference but drops to LOW confidence with "Refresh needed", so the side is NEEDS_AGENT_REVIEW — never a confident number.
  if (asOfDay != null) {
    for (const l of lines) {
      if (l.tier !== "state_rule" && l.tier !== "county_rule" && l.tier !== "municipality_rule") continue
      const readDay = dayOf(l.source?.retrievedOn)
      if (readDay == null || asOfDay - readDay <= RULE_TABLE_REFRESH_DAYS) continue
      const stale = `Refresh needed — this rule was read on ${l.source?.retrievedOn}, more than ${RULE_TABLE_REFRESH_DAYS} days before ${input.asOf}; confirm the current rate before relying on it`
      l.confidence = "low"
      l.badge = l.badge ? `${stale}. ${l.badge}` : stale
    }
  }

  // ── TOTALS, PROCEEDS, REVIEW ──────────────────────────────────────────────────────────────────────────────────────────────
  const short = (l: EstimatedCostLine) => ESTIMATE_SHORT_NAME[l.key] ?? l.label
  const sideOf = (sd: EstimateSide) => lines.filter((l) => l.sides.includes(sd))
  const sumSide = (sd: EstimateSide) => sideOf(sd).filter((l) => l.key !== "mortgagePayoff").reduce((a, l) => (l[sd] ? addR(a, l[sd] as MoneyRange) : a), ZERO)
  const missingOf = (sd: EstimateSide) => [...new Set(sideOf(sd).filter((l) => l[sd] == null).map(short))]
  const review = (sd: EstimateSide): EstimateReview => {
    const reasons = sideOf(sd).filter((l) => l.confidence === "low" || l[sd] == null).map((l) => `${l.label}: ${l.badge ?? "low confidence — " + TIER_TEXT[l.tier]}`)
    return reasons.length ? { state: NEEDS_AGENT_REVIEW, label: "Needs agent review", reasons } : { state: "ESTIMATE_READY", label: "Estimate ready — every line is on file or sourced at medium or high confidence", reasons: [] }
  }
  const sellerCosts = sumSide("seller"), buyerCosts = sumSide("buyer")
  const sellerReview = review("seller")
  const payoffSum = payoffsKnown ? c2(lines.filter((l) => l.key === "mortgagePayoff" && l.seller).reduce((a, l) => a + (l.seller as MoneyRange).base, 0)) : null
  const before = missingOf("seller")
  const costBefore = before.filter((b) => b !== "mortgage payoff")
  const proceeds: MoneyRange = { low: c2(price - sellerCosts.high - (payoffSum ?? 0)), base: c2(price - sellerCosts.base - (payoffSum ?? 0)), high: c2(price - sellerCosts.low - (payoffSum ?? 0)) }
  const isNet = before.length === 0
  const buyerBefore = missingOf("buyer")
  const whys = lines.filter((l) => l.rangeWhy).map((l) => `${l.label} — ${l.rangeWhy}`)

  return {
    version: "159C.1", phase: afterContract ? "after_contract" : "before_contract", asOf: asOfDay != null ? input.asOf : null, price, priceBasis,
    jurisdiction: { state: code, stateName: conv?.stateName ?? null, county, municipality, ladder },
    window, lines,
    seller: {
      costs: sellerCosts,
      costsLabel: costBefore.length ? `Estimated seller closing costs BEFORE ${joinWords(costBefore)} — a subtotal, not a net figure` : "Estimated seller closing costs (a range until the settlement statement)",
      payoffs: payoffSum, proceeds,
      proceedsLabel: !isNet ? `Estimated proceeds BEFORE ${joinWords(before)} — not yet provided (a partial figure, not your net)`
        : sellerReview.state === NEEDS_AGENT_REVIEW ? "Estimated net to the seller — a range with low-confidence lines; needs agent review before it is relied on"
        : "Estimated net to the seller — a range until the settlement statement",
      isNet, before, review: sellerReview,
    },
    buyer: {
      costs: buyerCosts,
      costsLabel: buyerBefore.length ? `Estimated buyer closing costs BEFORE ${joinWords(buyerBefore)} — a subtotal (before the down payment)` : "Estimated buyer closing costs and prepaids (before the down payment)",
      before: buyerBefore, review: review("buyer"),
    },
    rangeExplanation: whys.length ? `Why these are ranges: ${whys.join("; ")}.` : "Every line is a single figure.",
    refusals,
    methodNote: afterContract
      ? "After the executed contract: the contract's closing date and price replace the estimate's window and scenario price, and figures on file replace their lines. Remaining rule lines are still estimates."
      : "Before an executed contract the closing date is unknown, so date-dependent lines are ranges over the window shown. Statute, county and city rows carry their citation and read date; confirm each with the title, escrow or closing company before relying on it; a regional default is a reviewed convention, not an industry standard.",
    disclaimers: {
      seller: estimateDisclaimer("sellerNetSheet"),
      buyer: estimateDisclaimer("buyerClosingCosts", { sourceName: "the rules, quotes and figures named on each line" }),
    },
  }
}

const ESTIMATE_SHORT_NAME: Partial<Record<EstimateLineKey, string>> = {
  // transferSurtax / localTransferSurtax have no short name: the second levy differs by place (a county surtax, a mansion tax, a recordation
  // tax, Chicago's CTA portion), so the line's own label is printed.
  commission: "commission", transferTax: "transfer tax", localTransferTax: "local transfer tax", ownerTitle: "owner's title insurance",
  settlementFee: "settlement fee", recording: "recording fees", noteStamps: "note / mortgage stamps", intangibleTax: "intangible tax", lenderTitle: "lender's title policy",
  prepaidInterest: "prepaid interest", propertyTaxProration: "property-tax proration", hoa: "HOA charges", mortgagePayoff: "mortgage payoff",
}
const TIER_TEXT: Record<EstimateTier, string> = {
  document_on_file: "document on file", quote_on_file: "dated quote on file", signed_agreement: "signed agreement", executed_contract: "executed contract", entered: "figure entered",
  municipality_rule: "city rule", county_rule: "county rule", state_rule: "state rule", regional_default: "regional default (not an industry standard)", unavailable: "unavailable",
}

/**
 * PURE. The seller-net figures a caller already validated (buildSellerNetOptions' `known`) become the estimate's figures on file.
 * Module-private: its one caller is buildSellerNetOptions above (every surface reaches it through that, never directly).
 */
function estimateInputFromSellerNet(
  facts: SellerNetEstimateFacts,
  at: { price: number; state: string | null; county: string | null; commission: SellerCommissionTerm; known: Partial<Record<SellerNetLineKey, SettlementKnownInput>> },
): ClosingCostEstimateInput {
  const k = at.known
  const onFile = (v: SettlementKnownInput): EstimateFigureOnFile => ({ amount: v.amount, source: v.source.name, kind: v.source.kind === "document" ? "document" : v.source.kind === "settlement_input" ? "quote" : "entered", date: "date" in v.source ? v.source.date : null })
  const quotes: NonNullable<ClosingCostEstimateInput["quotes"]> = { ...(facts.quotes ?? {}) }
  const map: Array<[SellerNetLineKey, keyof typeof quotes]> = [["transferTax", "transferTax"], ["ownerTitle", "ownerTitle"], ["settlementFee", "settlementFee"], ["recording", "recording"], ["closingCosts", "closingCosts"], ["propertyTaxes", "propertyTaxProration"]]
  for (const [from, to] of map) { const v = k[from]; if (v && !quotes[to]) quotes[to] = onFile(v) }
  const other: Array<{ label: string; amount: number; source: string; credit?: boolean; side?: EstimateSide }> = [...(facts.otherItems ?? [])]
  for (const key of SELLER_NET_EXTRA_KEYS) { const v = k[key]; if (v) other.push({ label: EXTRA_LABEL[key], amount: v.amount, source: v.source.name, credit: key === "creditsToSeller" || undefined }) }
  return {
    ...facts, price: at.price, state: at.state, county: at.county, commission: at.commission, quotes, otherItems: other,
    payoffs: facts.payoffs !== undefined ? facts.payoffs : k.mortgagePayoff ? (k.mortgagePayoff.amount === 0 ? [] : [{ amount: k.mortgagePayoff.amount, source: k.mortgagePayoff.source.name }]) : null,
    concessions: facts.concessions ?? (k.sellerCredits ? { amount: k.sellerCredits.amount, source: k.sellerCredits.source.name } : null),
    hoa: facts.hoa ?? (k.hoa ? { amount: k.hoa.amount, source: k.hoa.source.name } : null),
  }
}

/** PURE. Money to the cent, never "$0" for a missing figure (a missing figure has no amount to print). */
export function estimateUsd(n: number): string {
  const s = Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return n < 0 ? `−$${s}` : `$${s}`
}
/** PURE. A range in words: one figure when low = high, else "low – high (base …)"; a negative range is a credit. */
export function estimateRangeText(r: MoneyRange | null): string {
  if (!r) return "Not available"
  if (r.low === r.high) return r.base < 0 ? `Credit of ${estimateUsd(-r.base)}` : estimateUsd(r.base)
  return `${estimateUsd(r.low)} to ${estimateUsd(r.high)} (base ${estimateUsd(r.base)})`
}
const PAYER_TEXT: Record<RulePayer, string> = { seller: "Seller", buyer: "Buyer", split: "Split half each", each: "Each side pays its own", varies: "Varies — the contract decides" }
const CONF_TEXT: Record<RuleConfidence, string> = { high: "High", medium: "Medium", low: "Low" }

export interface EstimatePanel {
  heading: string
  windowText: string
  phaseText: string
  review: EstimateReview
  rows: Array<{ label: string; amount: string; paidBy: string; basis: string; confidence: string; source: string; badge: string | null }>
  totalLabel: string
  total: string
  proceedsLabel: string | null
  proceeds: string | null
  rangeExplanation: string
  disclaimer: string
}

/**
 * PURE. The ONE set of words every surface prints for an estimate (CMA tab, portal calculator, presentation, PDF, lead magnet):
 * plain English, no enum, no snake_case, a missing line "Not available" with its badge — never "$0".
 */
export function estimatePanelRows(est: ClosingCostEstimate, side: EstimateSide): EstimatePanel {
  const rows = est.lines.filter((l) => l.sides.includes(side)).map((l) => {
    const r = l[side]
    const none = r && r.low === 0 && r.high === 0
    return {
      label: l.label,
      amount: !r ? "Not available" : none ? (l.key === "mortgagePayoff" ? "None" : side === "seller" && l.payer === "buyer" ? "Paid by the buyer by custom" : side === "buyer" && l.payer === "seller" ? "Paid by the seller by custom" : "None") : estimateRangeText(r),
      paidBy: PAYER_TEXT[l.payer],
      basis: `${TIER_TEXT[l.tier].charAt(0).toUpperCase()}${TIER_TEXT[l.tier].slice(1)}`,
      confidence: `${CONF_TEXT[l.confidence]} confidence`,
      source: estimateSourceText(l.source) || "—",
      badge: l.badge,
    }
  })
  const s = est.seller, b = est.buyer
  return {
    heading: side === "seller" ? "Estimated closing costs — seller" : "Estimated closing costs — buyer",
    windowText: est.window ? est.window.label : "Closing dates not known — date-dependent lines are not available",
    phaseText: est.phase === "after_contract" ? "After the executed contract — actual dates and figures on file replace the estimate" : "Before a contract — an estimate over the closing window shown",
    review: side === "seller" ? s.review : b.review,
    rows,
    totalLabel: side === "seller" ? s.costsLabel : b.costsLabel,
    total: estimateRangeText(side === "seller" ? s.costs : b.costs),
    proceedsLabel: side === "seller" ? s.proceedsLabel : null,
    proceeds: side === "seller" ? estimateRangeText(s.proceeds) : null,
    rangeExplanation: `${est.rangeExplanation} ${est.methodNote}`,
    disclaimer: est.disclaimers[side].display,
  }
}

/**
 * PURE. A line's provenance in words — the rule's name, its citation, the date it was read and its effective date — the ONE spelling
 * every surface prints beside an engine figure (estimatePanelRows here; the seller and buyer breakdowns in
 * lib/offers/seller-closing-costs.ts and lib/offers/buyer-closing-costs.ts, which print this engine's lines since wave 159, G159-06).
 * "" when the line has no source.
 */
export function estimateSourceText(src: EstimateSource | null): string {
  return src ? [src.name, src.citation, src.retrievedOn ? `read ${src.retrievedOn}` : null, src.effectiveDate ? `effective ${src.effectiveDate}` : null].filter(Boolean).join(" — ") : ""
}

// ── THE NET-SHEET PROVENANCE BLOCK (wave 159, round Z, lane ZD2 — punch list P5) ─────────────────────────────────────────────
// The agent-only net-sheet appendix printed figures with no account of how they were made. This block is that account, in words,
// from the ONE estimate the figures came from: the VERSION (engine + the sheet's build), the ASSUMPTIONS the figures rest on (price
// basis, commission basis, the closing window, what is not on file), the DATES (estimate as of, built, every rule's read and
// effective dates) and the VARIABLE FEES (each line whose amount moves with the date, the rate, the contract or local custom, and
// why). It carries NO amount: it is printed beside the figures on agent / staff surfaces only, and is safe to print anywhere.
export interface NetSheetProvenance {
  heading: string
  version: string
  assumptions: string[]
  dates: string[]
  variableFees: string[]
}

/** PURE. The provenance block for one stored net-sheet row's estimate (null estimate = a legacy row with no stored line estimate). */
export function netSheetProvenance(input: { estimate: ClosingCostEstimate | null; builtAt: string | null; commissionLabel?: string | null; payoffOnFile: boolean; prorationsOnFile: boolean; rowVersion?: string | null }): NetSheetProvenance {
  const est = input.estimate
  const built = typeof input.builtAt === "string" && /^\d{4}-\d{2}-\d{2}/.test(input.builtAt) ? input.builtAt.slice(0, 10) : null
  const version = [est ? `Estimate engine ${est.version}` : "No line-by-line estimate is stored on this row", input.rowVersion ? `net sheet ${input.rowVersion}` : null, built ? `built ${built}` : "build date not recorded"].filter(Boolean).join(" · ")
  const assumptions: string[] = []
  if (est) assumptions.push(`Price: ${est.priceBasis}.`, est.window ? `${est.window.label}.` : "No closing window — date-dependent lines are not available.", `Phase: ${est.phase === "after_contract" ? "after the executed contract" : "before a contract (an estimate, not a settlement statement)"}.`)
  assumptions.push(`Commission: ${input.commissionLabel && input.commissionLabel.trim() ? input.commissionLabel.trim() : "not on file — the proceeds are before it"}.`)
  assumptions.push(input.payoffOnFile ? "Mortgage payoff: on file." : "Mortgage payoff: not on file — the proceeds are before it; the lender's written payoff statement replaces it.")
  assumptions.push(input.prorationsOnFile ? "Prorations: on file." : "Property-tax and HOA prorations: not on file — settled at closing from the tax bill and the HOA statement.")
  for (const r of est?.refusals ?? []) assumptions.push(r)
  const dates: string[] = []
  if (est?.asOf) dates.push(`Estimate as of ${est.asOf}.`)
  if (built) dates.push(`Net sheet built ${built}.`)
  const seen = new Set<string>()
  for (const l of est?.lines ?? []) {
    const src = l.source
    if (!src || (!src.retrievedOn && !src.effectiveDate)) continue
    const line = `${l.label}: ${[src.retrievedOn ? `rule read ${src.retrievedOn}` : null, src.effectiveDate ? `effective ${src.effectiveDate}` : null].filter(Boolean).join(", ")}.`
    if (!seen.has(line)) { seen.add(line); dates.push(line) }
  }
  const CATEGORY_WHY: Record<EstimateCategory, string> = { known_fixed: "", date_dependent: "moves with the closing date", rate_dependent: "moves with a rate or the price", negotiated: "set by negotiation", unavailable: "no published source to estimate it from — the agent confirms it" }
  const variableFees = (est?.lines ?? []).filter((l) => l.sides.includes("seller") && (l.category !== "known_fixed" || l.rangeWhy)).map((l) => `${l.label} — ${l.rangeWhy ?? CATEGORY_WHY[l.category]}${l.badge ? ` (${l.badge})` : ""}.`)
  return { heading: "How these figures were made", version, assumptions, dates, variableFees }
}

/** PURE. The provenance block as printable lines (one list for a slide or an appendix). */
export function netSheetProvenanceLines(p: NetSheetProvenance): string[] {
  return [`Version: ${p.version}.`, ...p.assumptions.map((a) => `Assumption — ${a}`), ...p.dates.map((d) => `Date — ${d}`), ...(p.variableFees.length ? p.variableFees.map((v) => `Variable fee — ${v}`) : ["Variable fees: none — every line is fixed or on file."])]
}

/** PURE. Today's calendar date (UTC, YYYY-MM-DD) — the estimate date a breakdown uses when its caller names none. */
export function estimateDateToday(): string {
  return new Date().toISOString().slice(0, 10)
}

// ── A PAYOFF IS TYPED FROM THE LENDER'S PAYOFF STATEMENT — OR IT IS NOT PROVIDED (wave 159, lane 159C, acceptance 61) ─────────
// The one reader of a payoff a person typed. Blank, a word, or a negative is NOT PROVIDED (null) — never 0, never "fully paid off":
// the sheet then says "Payoff statement needed" and every total is BEFORE the payoff. Only a typed 0 means "no mortgage".
// "$212,345.67" reads as 212345.67 (a comma is never a decimal point here).
/** PURE. A typed payoff → its amount, or null (not provided). */
export function payoffFigureFromInput(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) && raw >= 0 ? Math.round(raw * 100) / 100 : null
  const t = String(raw ?? "").replace(/[$,\s]/g, "")
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null
  return Math.round(Number(t) * 100) / 100
}
/**
 * PURE. The words beside a mortgage figure ON RECORD (a recorded mortgage's amount, a saved sheet's balance, an estimate) — shown
 * for reference, never used as the payoff. Owner (2026-12-07, G159-06): a recorded mortgage principal is NOT today's loan balance
 * and NEVER the payoff; only the servicer's payoff statement is a verified payoff.
 */
export function recordedBalanceLabel(amount: number): string {
  return `Mortgage amount on record ${estimateUsd(amount)} — not today's loan balance and never the payoff; only the servicer's payoff statement is the payoff.`
}

// ── PROPERTY-TAX PRORATION — the ONE proration math (lane 144D's, wave 144), every convention an INPUT ─────────────────────
// TOMBSTONE / MOVE (wave 159, lane 159C, G159-06 "the same engine"): this block stood in lib/offers/seller-closing-costs.ts. It moved
// here, unchanged, so the seller closing-cost estimator can call THIS engine (estimateClosingCosts) without an import cycle;
// seller-closing-costs.ts re-exports prorateTax and its types, so its importers (lib/transactions/tax-proration.ts) are unchanged.
// What varies by jurisdiction — arrears or advance, the tax period's start, the day count, who owns the closing day — is a
// required input supplied by the settlement agent's instruction or an approved jurisdiction rule; nothing is defaulted.
export type TaxPaymentTiming = "arrears" | "advance"
export type ProrationDayBasis = "actual_365" | "actual_actual" | "banker_360"
export type ClosingDayOwner = "buyer" | "seller"

export interface TaxProrationInput {
  /** The tax bill for the WHOLE tax period, in dollars (the tax record / the title's figure). */
  annualTax: number
  /** The tax period's first day (YYYY-MM-DD). */
  periodStart: string
  timing: TaxPaymentTiming
  /** YYYY-MM-DD — the closing date, inside the tax period. */
  closeDate: string
  closingDayOwner: ClosingDayOwner
  dayBasis: ProrationDayBasis
  /** Where the convention came from — the settlement agent's instruction, or the approved jurisdiction rule's citation. */
  source: string
}

export type TaxProrationResult =
  | {
      ok: true
      /** arrears → the seller credits the buyer; advance → the buyer reimburses the seller. */
      direction: "seller_credits_buyer" | "buyer_reimburses_seller"
      amount: number
      sellerDays: number
      totalDays: number
      note: string
    }
  | { ok: false; pending: true; missing: string[] }

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/

function ymdParts(s: unknown): { y: number; m: number; d: number } | null {
  if (typeof s !== "string") return null
  const m = YMD_RE.exec(s.slice(0, 10))
  if (!m) return null
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3])
  const dim = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1]
  return mo >= 1 && mo <= 12 && d >= 1 && d <= (dim ?? 0) ? { y, m: mo, d } : null
}

/** Whole days from a to b (b − a), on UTC calendar dates — no local-time drift. */
const dayIndex = (p: { y: number; m: number; d: number }) => Math.round(Date.UTC(p.y, p.m - 1, p.d) / 86_400_000)

/** 30/360 (US) day count from a to b. */
function days360(a: { y: number; m: number; d: number }, b: { y: number; m: number; d: number }): number {
  const d1 = Math.min(a.d, 30)
  const d2 = b.d === 31 && d1 === 30 ? 30 : b.d
  return (b.y - a.y) * 360 + (b.m - a.m) * 30 + (d2 - d1)
}

/**
 * PURE — the property-tax proration for a deal, from the deal's own convention. Rounded to the cent once, at the end.
 * The seller owns the days from the period start up to the closing (through the closing day when the seller owns it).
 * Reached through estimateClosingCosts (at every day of a closing window) and estimateSellerClosingCosts({ taxProration }).
 */
export function prorateTax(input: Partial<TaxProrationInput> | null | undefined): TaxProrationResult {
  const i = input ?? {}
  const missing: string[] = []
  const annualTax = Number(i.annualTax)
  if (!(Number.isFinite(annualTax) && annualTax > 0)) missing.push("the tax bill for the period")
  const start = ymdParts(i.periodStart)
  if (!start) missing.push("the tax period's start date")
  if (i.timing !== "arrears" && i.timing !== "advance") missing.push("whether the jurisdiction collects in arrears or in advance")
  const close = ymdParts(i.closeDate)
  if (!close) missing.push("the closing date")
  if (i.closingDayOwner !== "buyer" && i.closingDayOwner !== "seller") missing.push("who owns the closing day")
  if (i.dayBasis !== "actual_365" && i.dayBasis !== "actual_actual" && i.dayBasis !== "banker_360") missing.push("the day-count basis")
  if (!String(i.source ?? "").trim()) missing.push("the source of the convention (the settlement agent's instruction or the approved jurisdiction rule)")
  if (missing.length > 0 || !start || !close) return { ok: false, pending: true, missing }

  const end = { y: start.y + 1, m: start.m, d: start.d }
  const startIdx = dayIndex(start)
  const endIdx = dayIndex(end) // exclusive: the next period's first day
  const closeIdx = dayIndex(close)
  if (closeIdx < startIdx || closeIdx >= endIdx) return { ok: false, pending: true, missing: ["a closing date inside the stated tax period"] }

  // The seller's last owned day: the day before closing when the buyer owns the closing day, else the closing day itself.
  const sellerLastIdx = i.closingDayOwner === "buyer" ? closeIdx - 1 : closeIdx
  let sellerDays: number
  let totalDays: number
  if (i.dayBasis === "banker_360") {
    totalDays = 360
    const lastDate = new Date((sellerLastIdx + 1) * 86_400_000) // the day AFTER the seller's last day = the count's end
    const after = { y: lastDate.getUTCFullYear(), m: lastDate.getUTCMonth() + 1, d: lastDate.getUTCDate() }
    sellerDays = Math.max(0, Math.min(360, days360(start, after)))
  } else {
    totalDays = i.dayBasis === "actual_365" ? 365 : endIdx - startIdx
    sellerDays = Math.max(0, Math.min(totalDays, sellerLastIdx - startIdx + 1))
  }
  const cents = (n: number) => Math.round(n * 100) / 100
  if (i.timing === "arrears") {
    const amount = cents((annualTax * sellerDays) / totalDays)
    return {
      ok: true,
      direction: "seller_credits_buyer",
      amount,
      sellerDays,
      totalDays,
      note: `taxes are paid in arrears here, so the seller credits the buyer for the seller's ${sellerDays} of ${totalDays} days of the $${annualTax.toLocaleString("en-US")} bill (${i.dayBasis}; the ${i.closingDayOwner} owns the closing day) — ${String(i.source).trim()}`,
    }
  }
  const amount = cents((annualTax * (totalDays - sellerDays)) / totalDays)
  return {
    ok: true,
    direction: "buyer_reimburses_seller",
    amount,
    sellerDays,
    totalDays,
    note: `taxes are paid in advance here, so the buyer reimburses the seller for the buyer's ${totalDays - sellerDays} of ${totalDays} days of the $${annualTax.toLocaleString("en-US")} bill the seller prepaid (${i.dayBasis}; the ${i.closingDayOwner} owns the closing day) — ${String(i.source).trim()}`,
  }
}
