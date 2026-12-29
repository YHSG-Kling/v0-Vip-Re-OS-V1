// lib/offers/seller-closing-costs.ts
//
// SELLER CLOSING-COST BREAKDOWN (owner round 36: "closing costs is for seller
// side and another closing costs for buyer side") — the first-class SELLER
// sibling of lib/offers/buyer-closing-costs. PURE estimator: every regional
// line is a LOW–HIGH RANGE derived from the SAME 50-state + DC convention
// table (lib/offers/regional-closing-costs) the buyer side uses — the seller's
// customary share is the exact COMPLEMENT of the buyer's (sellerShareFactor),
// so the two sides can never double-claim or drop a cost between them.
//
// HONESTY CONTRACT (mirrors the buyer side, seller-flavored):
//   - COMMISSION IS NEVER ASSUMED. The seller's largest cost comes ONLY from
//     the deal's own records (the listing agreement rate, the transaction's
//     commission record) with a provenance label on the line. No record → the
//     line is PENDING, excluded from totals — a fabricated 6% would be as much
//     an invention as a fabricated 80% LTV on the buyer side.
//   - MORTGAGE PAYOFF IS NEVER ASSUMED. A real payoff figure rides with its
//     provenance note; otherwise the line is honestly "payoff pending" — a $0
//     placeholder would overstate the seller's net by the whole balance.
//   - Regional lines carry "regional estimate — {state} conventions"; the
//     SETTLEMENT STATEMENT (and the Closing Disclosure where one is issued) is
//     the named authority. Where a custom "varies", the band is honestly wide
//     (seller share 0.5–1×), never a faked precision.
//   - Property-tax proration is a NOTE, not a number: its direction and size
//     depend on the close date and the county's paid-through status, neither
//     of which this estimator invents.
//
// KEEP-ONE with the seller net sheet (lib/kernel/offer-net-sheet →
// lib/offers/net-sheet-calc): the net sheet stays the CANONICAL seller-money
// surface. This module supplies its CLOSING-COST section —
// deriveNetSheetClosingCostSection replaces the flat "other prorated fees"
// default with the state-convention band (labeled regional_estimate; manual
// overrides and injected costsResolvers always win).

import {
  getRegionalConventions,
  regionalLabel,
  type RegionalConventions,
} from "./regional-closing-costs"
// WAVE 159 (lane 159C, G159-06 "the same engine"): the transfer / deed taxes, the owner's title policy, the settlement fee and the
// recording fees below are THE ONE ENGINE's seller share (lib/offers/net-sheet-calc.ts estimateClosingCosts) — the cited state /
// county / city rule where one exists, the reviewed regional convention (labelled) only where none does.
import { estimateClosingCosts, estimateDateToday, estimateDisclaimer, estimateSourceText, prorateTax, type EstimateLineKey, type TaxProrationInput } from "./net-sheet-calc"
// The proration math moved to lib/offers/net-sheet-calc.ts (the engine runs it at every day of a closing window); its importers
// keep reading it from here.
export { prorateTax }
export type { TaxPaymentTiming, ProrationDayBasis, ClosingDayOwner, TaxProrationInput, TaxProrationResult } from "./net-sheet-calc"

// ─── Line model (same shape as BuyerCostLine — the two sides speak one idiom) ─

/** provenance: deal_fact (the deal's own records), cited_rule (a statute / county / city row the engine priced, with its citation and
 *  read date), regional_estimate (the reviewed state convention, where no row exists), industry_band (generic — not used now). */
export type SellerCostLineSource = "deal_fact" | "cited_rule" | "regional_estimate" | "industry_band"

export interface SellerCostLine {
  label: string
  low: number
  high: number
  note?: string
  /** true = the figure depends on a real record not on file yet (commission
   *  record, payoff statement, close date) — PENDING, excluded from totals,
   *  never a fabricated $0. */
  pending?: boolean
  /** provenance: deal_fact (the deal's own records), regional_estimate (state
   *  conventions), industry_band (generic — no state known) */
  source?: SellerCostLineSource
  /** human-readable provenance, e.g. "regional estimate — Texas conventions"
   *  or "per the listing agreement rate on file" */
  sourceLabel?: string
}

/** Commission comes ONLY from a real record — an amount or a rate, each with
 *  the provenance note that travels onto the line. */
export type SellerCommissionInput =
  | { kind: "amount"; amount: number; sourceNote: string }
  | { kind: "rate"; rateDecimal: number; sourceNote: string }

export interface SellerCostInput {
  salePrice: number
  /** the property's state ("TX" / "Texas"); unknown → the regional lines are PENDING
   *  (asked for), no regional labels (never a guessed state, never a generic band). */
  state?: string | null
  /** null = NO commission record on the listing/transaction — the line goes
   *  PENDING. A percentage is NEVER assumed. */
  commission: SellerCommissionInput | null
  /** null = no payoff statement on file — honest "payoff pending". */
  mortgagePayoff?: { amount: number; sourceNote: string } | null
  /** the buyer's negotiated closing-cost credit on the accepted offer
   *  (offers.closing_cost_contribution) — a deal fact. */
  buyerClosingCredit?: number | null
  /** WAVE 144 (lane 144D, owner ruling 6): the property-tax proration CONVENTION for this deal, as the settlement agent
   *  states it (or a compliance-approved jurisdiction rule). When every term is present the proration line becomes a
   *  NUMBER (prorateTax); otherwise it stays a pending note naming what is missing — never one state's rule for all. */
  taxProration?: Partial<TaxProrationInput> | null
  /** WAVE 159 (G159-06): the county and city, as the property record names them — a county or city rule (Miami-Dade's surtax, New
   *  York City's RPTT, Philadelphia's realty transfer tax) applies only when they are known; absent → the state rule with a
   *  "County needed" badge where the state has county rows. Never guessed. */
  county?: string | null
  municipality?: string | null
  /** "single_family" | "condo" | … — decides a surtax that exempts a property type. */
  propertyType?: string | null
  /** YYYY-MM-DD the estimate is made on (the rule in force and the table's freshness read it); absent → today. */
  asOf?: string | null
}

// ─── PROPERTY-TAX PRORATION — the deterministic math, every convention an INPUT (wave 144, lane 144D) ───────────────
//
// Owner (2026-10-25): "Net sheet math applies to closing math: tax proration (state-dependent) … estimates are compared with
// the authoritative final title/closing statement; never hard-code one state's rule for all."
// WHAT VARIES (realestate-mortgage skill: "Location matters — property tax rates vary … use local rates"; "show the math"):
// whether the jurisdiction collects in ARREARS (the seller has not yet paid their share of the period, so the seller credits
// the buyer) or in ADVANCE (the seller prepaid the period, so the buyer reimburses the seller); when the tax period starts (a
// calendar year, a July fiscal year, a county's own year); the day count (actual days of a 365-day year, actual/actual, or a
// 30/360 banker's year); and who owns the closing day. NONE of these is defaulted here: each is a required input, supplied by
// the settlement agent's proration instruction for the deal or by a compliance-approved jurisdiction rule (lane 144A's
// adaptive vocabulary) — a missing term leaves the line PENDING with the missing terms named. The settlement statement
// remains the authority; lib/offers/closing-cost-accuracy.ts grades the estimate against it.
//
// TOMBSTONE / MOVE (wave 159, lane 159C, G159-06): the types TaxPaymentTiming / ProrationDayBasis / ClosingDayOwner /
// TaxProrationInput / TaxProrationResult and prorateTax (with its date helpers) stood here. They moved, unchanged, to
// lib/offers/net-sheet-calc.ts (the end of the file, "PROPERTY-TAX PRORATION — the ONE proration math") so this module can call the
// engine without an import cycle; they are re-exported above.

/** The proration LINE: a number when the convention is complete, else the pending note (with what is missing). A
 *  reimbursement to the seller is a NEGATIVE cost (it raises the net). */
function prorationLine(i: SellerCostInput, fallbackNote: string, sourceLabel: string | null): SellerCostLine {
  const p = i.taxProration ? prorateTax(i.taxProration) : null
  if (p && p.ok) {
    const signed = p.direction === "seller_credits_buyer" ? p.amount : -p.amount
    return { label: "Property-tax proration", low: signed, high: signed, note: p.note, source: "deal_fact", sourceLabel: String(i.taxProration?.source ?? "").trim() }
  }
  const missingNote = p && !p.ok ? ` Still needed to compute it: ${p.missing.join("; ")}.` : ""
  return { label: "Property-tax proration", low: 0, high: 0, pending: true, note: `${fallbackNote}${missingNote}`, ...(sourceLabel ? { sourceLabel } : {}) }
}

export interface SellerClosingEstimate {
  /** resolved region ("TX") when state conventions applied; null = no state — those lines are pending */
  regionState: string | null
  /** "regional estimate — Texas conventions" when regionState is set */
  regionLabel: string | null
  /** false = no commission record on file — the line is pending, not assumed */
  commissionKnown: boolean
  /** false = no payoff statement on file — the line is pending, not $0 */
  payoffKnown: boolean
  lines: SellerCostLine[]
  /** totals EXCLUDE pending lines (stated in the disclaimer) */
  totalLow: number
  totalHigh: number
  /** total as % of the sale price */
  pctLow: number
  pctHigh: number
  disclaimer: string
}

const r = (n: number) => Math.round(n / 10) * 10
/** The engine's second state / county / city levies, printed under their own label with "(seller share)". */
const SELLER_TAX_KEYS: readonly EstimateLineKey[] = ["transferSurtax", "localTransferTax", "localTransferSurtax", "stateTechnologyFee"]
const pctFmt = (n: number) => {
  const p = Math.round(n * 1000) / 10
  return Number.isInteger(p) ? String(p) : p.toFixed(1)
}

/** PURE: the seller's estimated closing costs — the sale-side complement of
 *  estimateBuyerClosingCosts. Deal facts ride with provenance; regional lines
 *  ride the convention table; nothing is assumed. */
export function estimateSellerClosingCosts(i: SellerCostInput): SellerClosingEstimate {
  const price = Math.max(0, i.salePrice)
  const conv: RegionalConventions | null = getRegionalConventions(i.state)
  const regLabel = conv ? regionalLabel(conv) : null
  const lines: SellerCostLine[] = []

  // ── Deal-fact lines: only from real records, provenance on the line ──────
  const commissionKnown = i.commission != null
  if (i.commission) {
    const amount =
      i.commission.kind === "amount" ? Math.max(0, Math.round(i.commission.amount)) : r(price * i.commission.rateDecimal)
    lines.push({
      label: "Real estate commission",
      low: amount,
      high: amount,
      note:
        i.commission.kind === "rate"
          ? `${pctFmt(i.commission.rateDecimal)}% of the sale price — ${i.commission.sourceNote}`
          : i.commission.sourceNote,
      source: "deal_fact",
      sourceLabel: i.commission.sourceNote,
    })
  } else {
    lines.push({
      label: "Real estate commission",
      low: 0,
      high: 0,
      pending: true,
      note:
        "pending — no commission record on the listing or transaction, and a rate is NEVER assumed. Attach the listing agreement to complete this line.",
    })
  }

  const payoffKnown = i.mortgagePayoff != null
  if (i.mortgagePayoff) {
    const amount = Math.max(0, Math.round(i.mortgagePayoff.amount))
    lines.push({
      label: "Mortgage payoff",
      low: amount,
      high: amount,
      note: i.mortgagePayoff.sourceNote,
      source: "deal_fact",
      sourceLabel: i.mortgagePayoff.sourceNote,
    })
  } else {
    lines.push({
      label: "Mortgage payoff",
      low: 0,
      high: 0,
      pending: true,
      note:
        "payoff pending — request the payoff statement from the seller's lender. A $0 placeholder would overstate the net by the whole balance, so this line stays pending until the real figure lands.",
    })
  }

  const credit = i.buyerClosingCredit != null && i.buyerClosingCredit > 0 ? Math.round(i.buyerClosingCredit) : 0
  if (credit > 0) {
    lines.push({
      label: "Buyer closing-cost credit",
      low: credit,
      high: credit,
      note: "the credit negotiated on the accepted offer",
      source: "deal_fact",
      sourceLabel: "per the accepted offer's negotiated credit",
    })
  }

  // ── Closing-cost lines: THE ONE ENGINE's seller share (wave 159, lane 159C, G159-06 "the same engine") ────────
  // TOMBSTONE: this block priced its own transfer / deed tax (the convention's transferTaxPct × sellerShareFactor), owner's title
  // (the convention's percent band × share), settlement fee (half-to-full of the band) and recording (the band), each rounded to
  // $10 — a second closing-cost calculator beside the engine, blind to every cited state, county and city rule. SURVIVOR:
  // lib/offers/net-sheet-calc.ts:1218 estimateClosingCosts. Every figure below is the engine line's seller share, to the cent; only
  // the labels are this breakdown's. A line the engine cannot price is PENDING here with the engine's own badge.
  if (conv) {
    const est = estimateClosingCosts({
      price, state: conv.state, county: i.county ?? null, municipality: i.municipality ?? null, propertyType: i.propertyType ?? null,
      asOf: i.asOf ?? estimateDateToday(),
      payoffs: i.mortgagePayoff ? [{ amount: i.mortgagePayoff.amount, source: i.mortgagePayoff.sourceNote }] : null,
    })
    const attorney = conv.settlementModel === "attorney"
    for (const l of est.lines) {
      const label = l.key === "transferTax" ? "Transfer / deed tax (seller share)"
        : SELLER_TAX_KEYS.includes(l.key) ? `${l.label} (seller share)`
        : l.key === "ownerTitle" ? "Owner's title insurance (seller share)"
        : l.key === "settlementFee" ? (attorney ? "Seller's closing attorney fee" : "Settlement / escrow fee (seller share)")
        : l.key === "recording" ? "Recording — deed & payoff release"
        : null
      // The state's transfer line is always printed (a buyer-paid tax reads $0 with the custom named); another line only when it
      // concerns the seller.
      if (!label || (l.key !== "transferTax" && !l.sides.includes("seller"))) continue
      const custom = l.payer === "buyer" ? `customarily BUYER-paid in ${conv.stateName} — your contract controls. ` : ""
      const counsel = l.key === "settlementFee" && attorney
        ? (conv.attorneyClosing ? `${conv.stateName} is an attorney-closing state — the seller customarily retains counsel. ` : `attorney closings are customary in ${conv.stateName}. `)
        : ""
      const words = `${custom}${counsel}${l.badge ? `${l.badge}. ` : ""}${l.note}${l.rangeWhy ? ` Why a range: ${l.rangeWhy}.` : ""}`
      const cited = l.tier !== "regional_default" && !!l.source?.citation
      const s = l.seller
      lines.push(s
        ? { label, low: s.low, high: s.high, note: words, source: cited ? "cited_rule" : "regional_estimate", sourceLabel: cited ? estimateSourceText(l.source) : regLabel! }
        : { label, low: 0, high: 0, pending: true, note: `pending — ${words}`, sourceLabel: cited ? estimateSourceText(l.source) : regLabel! })
    }

    // Proration is a NOTE until the deal's own convention is supplied (wave 144: prorateTax) — the close date, the
    // tax bill, arrears vs advance, the period, the day count and the closing-day owner; none is invented here.
    lines.push(prorationLine(
      i,
      `prorated to your closing date — direction and size depend on the close date and the county's paid-through status. ${conv.stateName} effective property tax runs ~${conv.propertyTaxLowPct}%–${conv.propertyTaxHighPct}%/yr (${regLabel})`,
      regLabel!,
    ))
  } else {
    // WAVE 156 (lane 156H, round 4): with NO state there is no reviewed convention to estimate from, so these lines are PENDING —
    // the generic bands that stood here (transfer tax 0–1% of price, owner's title 0–0.5%, settlement $250–$1,200, recording
    // $50–$300) were figures nobody sourced. SURVIVOR of the estimate: the state's row of lib/offers/regional-closing-costs.ts
    // (REGIONAL_CONVENTION_CITATION) or the seller's own quotes.
    const ask = "pending — enter the property's state (for the reviewed regional convention) or a quote from the title / settlement company; no generic band is assumed"
    lines.push({ label: "Transfer / deed tax (seller share)", low: 0, high: 0, pending: true, note: ask })
    lines.push({ label: "Owner's title insurance (seller share)", low: 0, high: 0, pending: true, note: ask })
    lines.push({ label: "Settlement / escrow fee (seller share)", low: 0, high: 0, pending: true, note: ask })
    lines.push({ label: "Recording — deed & payoff release", low: 0, high: 0, pending: true, note: ask })
    lines.push(prorationLine(i, "prorated to your closing date — depends on the close date and the county's paid-through status", null))
  }

  const totalLow = lines.reduce((s, l) => s + (l.pending ? 0 : l.low), 0)
  const totalHigh = lines.reduce((s, l) => s + (l.pending ? 0 : l.high), 0)

  // WAVE 159 (lane 159C, resume): the estimate sentence is the seller one from THE ONE estimate disclaimer set (lib/offers/net-sheet-calc.ts
  // estimateDisclaimer("sellerNetSheet"), draft-marked). TOMBSTONE: the former spelling here ("Planning estimates only — every line is a
  // range, not a quote. The settlement statement … is the binding document …") duplicated it (CLAUDE.md §6); it could not import the set
  // before, because net-sheet-calc imported this module (prorateTax) — that cycle is gone.
  const baseDisclaimer = `Every line is a range, not a quote. ${estimateDisclaimer("sellerNetSheet").display}`
  const regionalDisclaimer = conv
    ? ` Labeled lines are estimated from ${conv.stateName} closing conventions — the settlement statement is the authority.`
    : ""
  const pendingBits: string[] = []
  if (!commissionKnown) pendingBits.push("the commission (no record on file — a rate is never assumed)")
  if (!payoffKnown) pendingBits.push("the mortgage payoff (request the payoff statement)")
  const pendingDisclaimer = pendingBits.length
    ? ` Lines marked pending — ${pendingBits.join(" and ")} — are excluded from the totals, not zero.`
    : ""

  return {
    regionState: conv?.state ?? null,
    regionLabel: regLabel,
    commissionKnown,
    payoffKnown,
    lines,
    totalLow,
    totalHigh,
    pctLow: price > 0 ? Math.round((totalLow / price) * 1000) / 10 : 0,
    pctHigh: price > 0 ? Math.round((totalHigh / price) * 1000) / 10 : 0,
    disclaimer: `${baseDisclaimer}${regionalDisclaimer}${pendingDisclaimer}`,
  }
}

// ─── Commission resolution (records only — the caller passes row snippets) ───

/** PURE: resolve the deal's commission from its OWN records, best record first.
 *  Returns null (→ pending line) when no record exists — never an assumption.
 *  Rates arrive as PERCENT figures (e.g. 5.5), exactly as the columns store them. */
export function resolveSellerCommission(rec: {
  /** transactions.commission_amount — the recorded dollar figure */
  transactionCommissionAmount?: number | null
  /** listings.commission_rate — the listing agreement's percent */
  listingCommissionRatePct?: number | null
  /** transactions.commission_percentage — the transaction's percent on file */
  transactionCommissionPct?: number | null
}): SellerCommissionInput | null {
  const amt = Number(rec.transactionCommissionAmount)
  if (Number.isFinite(amt) && amt > 0) {
    return { kind: "amount", amount: amt, sourceNote: "per the transaction's commission record" }
  }
  const listRate = Number(rec.listingCommissionRatePct)
  if (Number.isFinite(listRate) && listRate > 0 && listRate < 100) {
    return { kind: "rate", rateDecimal: listRate / 100, sourceNote: "per the listing agreement rate on file" }
  }
  const txRate = Number(rec.transactionCommissionPct)
  if (Number.isFinite(txRate) && txRate > 0 && txRate < 100) {
    return { kind: "rate", rateDecimal: txRate / 100, sourceNote: "per the transaction's commission rate on file" }
  }
  return null
}

/** PURE: post-NAR-settlement note — the buyer-agent share DISCLOSED on the
 *  accepted offer, when the offer records the seller as its payer. Returns
 *  null when nothing real is disclosed (never an assumed co-op split). */
export function disclosedBuyerAgentCommissionNote(offer: {
  disclosed_buyer_commission_pct?: number | null
  disclosed_buyer_commission_flat?: number | null
  disclosed_commission_payer?: string | null
}): string | null {
  if (offer.disclosed_commission_payer !== "seller") return null
  const pct = Number(offer.disclosed_buyer_commission_pct)
  if (Number.isFinite(pct) && pct > 0) {
    return `includes the buyer-agent share disclosed on the accepted offer (${pctFmt(pct / 100)}%, seller-paid)`
  }
  const flat = Number(offer.disclosed_buyer_commission_flat)
  if (Number.isFinite(flat) && flat > 0) {
    return `includes the buyer-agent share disclosed on the accepted offer ($${Math.round(flat).toLocaleString("en-US")}, seller-paid)`
  }
  return null
}

// ─── Net-sheet integration (keep-one — the net sheet stays canonical) ────────

export interface NetSheetClosingCostSection {
  regionState: string
  regionLabel: string
  /** the engine's closing-cost lines (cited rule or regional convention) — commission, payoff, and the
   *  buyer credit are the net sheet's OWN inputs and are never duplicated here */
  lines: SellerCostLine[]
  low: number
  high: number
  /** the band midpoint — the net sheet's "other prorated fees" starting value */
  midpoint: number
  /** WAVE 159 (G159-06): the lines the engine could NOT price (a needs-review row, a county or city it needs) — they are NOT in
   *  low / high, so the band is BEFORE them; a surface names them rather than reading the band as the whole cost. */
  notIncluded: string[]
}

/** PURE: the closing-cost section the seller net sheet mounts where it used to
 *  hold a flat default. The engine's closing-cost lines only (no deal-fact duplication); null
 *  when the state is unknown or the price is not positive — the net sheet's
 *  flat default then stands, honestly unlabeled. The county / city / estimate date, when the caller holds them, reach the engine. */
export function deriveNetSheetClosingCostSection(
  salePrice: number | null | undefined,
  state: string | null | undefined,
  place?: { county?: string | null; municipality?: string | null; propertyType?: string | null; asOf?: string | null } | null,
): NetSheetClosingCostSection | null {
  const price = Number(salePrice)
  if (!Number.isFinite(price) || price <= 0) return null
  const est = estimateSellerClosingCosts({ salePrice: price, state, commission: null, mortgagePayoff: null, ...(place ?? {}) })
  if (!est.regionState || !est.regionLabel) return null
  const engineLine = (l: SellerCostLine) => l.label !== "Property-tax proration" && (l.source === "regional_estimate" || l.source === "cited_rule" || (l.pending === true && !!l.sourceLabel))
  const lines = est.lines.filter((l) => engineLine(l) && !l.pending)
  if (lines.length === 0) return null
  const low = lines.reduce((s, l) => s + l.low, 0)
  const high = lines.reduce((s, l) => s + l.high, 0)
  return {
    regionState: est.regionState,
    regionLabel: est.regionLabel,
    lines,
    low,
    high,
    midpoint: Math.round((low + high) / 2),
    notIncluded: est.lines.filter((l) => engineLine(l) && l.pending).map((l) => l.label),
  }
}
