// lib/calculators/rate-sources.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE ONLY RATES A CALCULATOR MAY APPLY WITHOUT THE PERSON TYPING THEM (wave 156, lane 156H).
//
// Owner ruling (directive 156H): "Do not invent one universal percentage for commissions, taxes, insurance, costs or
// mortgages. Obtain locale-specific rules from verified sources or user-supplied inputs." So a rate reaches the math in
// exactly two ways: the person enters it, or it is one of the rows below — each a STATUTE read at its primary source on
// the date in `retrievedOn`, selected by jurisdiction, applied with its stated scope and shown with its citation.
//
// A jurisdiction with no row here is NOT given a default. The engine answers "enter a value" (lib/calculators/engine.ts).
// That includes every state not listed (Texas included — an absence of a statute is not something this file can cite),
// and every county / city add-on the caveats name. Mortgage rates, insurance, property-tax rates, title and escrow
// charges and commissions have NO row and never will: they are priced per person, per policy, per county or by contract.
//
// PURE DATA, no I/O. Usable on the server and in the browser.

export type Jurisdiction = string // "US", "US-FL", "US-CA", "US-NY" — ISO 3166-2 style

/** A tax charged per started unit of consideration: ceil(consideration / unit) × amountPerUnit. */
export interface PerUnitRule { kind: "per_unit_ceil"; unit: number; amountPerUnit: number }
/** A statutory number of days from an event. */
export interface StatutoryDaysRule { kind: "statutory_days"; days: Record<string, number> }

export interface CitedRateSource {
  key: string
  appliesTo: "transfer_tax" | "exchange_1031_deadlines"
  jurisdiction: Jurisdiction
  label: string
  rule: PerUnitRule | StatutoryDaysRule
  citation: string
  url: string
  /** The day the primary source was read for this lane (YYYY-MM-DD). */
  retrievedOn: string
  /** What the row does NOT cover. Shown beside the figure, always. */
  caveats: string
  /** Who customarily pays is set by contract and local custom — never assumed. */
  payerNote?: string
  /** WAVE 158 (lane 158F): the date the rate took EFFECT, as the primary source states it. null = the source read on `retrievedOn`
   *  did not state one and none is invented here — `confirm` then carries the question to counsel / the owner. */
  effectiveDate: string | null
  /** WAVE 158 (lane 158F, owner ruling W158-12): a statute figure is applied as a SOURCED estimate; the model never certifies it.
   *  Every row is held for counsel / the owner to confirm before it is relied on in production. */
  confirm: "counsel_owner_to_confirm"
}

/** Florida's deed rate — ONE object, read by the cited-source row below and by the closing-cost rule table (wave 159, lane 159C). */
const FL_DEED_STAMPS: PerUnitRule = Object.freeze({ kind: "per_unit_ceil", unit: 100, amountPerUnit: 0.7 })

export const CITED_RATE_SOURCES: readonly CitedRateSource[] = Object.freeze([
  {
    key: "us_fl_documentary_stamp_deed",
    appliesTo: "transfer_tax",
    jurisdiction: "US-FL",
    label: "Florida documentary stamp tax on deeds",
    rule: FL_DEED_STAMPS,
    citation: "Fla. Stat. § 201.02(1)(a) — 70 cents on each $100 of the consideration, or fractional part thereof",
    // Wave 159 (lane 159C): re-read at the 2025 statute and at the Department of Revenue's page on 2026-12-04 (was 2024 / 2026-11-25).
    url: "https://www.flsenate.gov/Laws/Statutes/2025/201.02",
    retrievedOn: "2026-12-04",
    caveats: "Statewide rate. Miami-Dade County's rate is 60 cents per $100, plus a 45-cent surtax unless the deed conveys only a single-family dwelling (§ 201.02(1)(b), § 201.031); this row does not apply there — the closing-cost estimate's county rows do (CLOSING_COST_RULES). Consideration includes mortgages assumed.",
    payerNote: "Who pays is set by your contract and local custom.",
    effectiveDate: null,
    confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_ca_county_documentary_transfer",
    appliesTo: "transfer_tax",
    jurisdiction: "US-CA",
    label: "California county documentary transfer tax",
    rule: { kind: "per_unit_ceil", unit: 500, amountPerUnit: 0.55 },
    citation: "Cal. Rev. & Tax. Code § 11911(a) — $0.55 for each $500 or fractional part (county ordinance)",
    url: "https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=RTC&sectionNum=11911",
    retrievedOn: "2026-11-25",
    caveats: "County rate only, on consideration exclusive of liens remaining on the property. Many cities levy their own transfer tax on top (§ 11911(b) and charter cities); that is not included — add it as another cost.",
    payerNote: "Who pays is set by your contract and local custom.",
    effectiveDate: null,
    confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_ny_state_real_estate_transfer",
    appliesTo: "transfer_tax",
    jurisdiction: "US-NY",
    label: "New York State real estate transfer tax",
    rule: { kind: "per_unit_ceil", unit: 500, amountPerUnit: 2 },
    citation: "N.Y. Tax Law § 1402(a)(1) — $2 for each $500 or fractional part of the consideration",
    url: "https://www.nysenate.gov/legislation/laws/TAX/1402",
    retrievedOn: "2026-11-25",
    caveats: "State base rate only. The additional rate in cities of one million or more above the § 1402(a)(2) thresholds, the buyer's additional tax on residences of $1 million or more (§ 1402-a), and New York City's own transfer tax are not included — enter them as other costs.",
    payerNote: "Who pays is set by your contract and local custom.",
    effectiveDate: null,
    confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_irc_1031_a_3",
    appliesTo: "exchange_1031_deadlines",
    jurisdiction: "US",
    label: "Like-kind exchange identification and receipt periods",
    rule: { kind: "statutory_days", days: { identification: 45, receipt: 180 } },
    citation: "26 U.S.C. § 1031(a)(3) — identify within 45 days; receive by the earlier of 180 days or the return due date (with extensions)",
    url: "https://www.law.cornell.edu/uscode/text/26/1031",
    retrievedOn: "2026-11-25",
    caveats: "Educational timeline only. Whether a particular sale qualifies, and how the periods apply to it, is a legal and tax question for a qualified intermediary and a tax adviser.",
    effectiveDate: null,
    confirm: "counsel_owner_to_confirm",
  },
])

/** PURE. The cited source for one purpose in one jurisdiction, or null — never a nearest neighbour, never a national fallback. */
export function citedSourceFor(appliesTo: CitedRateSource["appliesTo"], jurisdiction: Jurisdiction | null | undefined): CitedRateSource | null {
  const j = String(jurisdiction ?? "").trim().toUpperCase()
  if (!j) return null
  return CITED_RATE_SOURCES.find((s) => s.appliesTo === appliesTo && s.jurisdiction === j) ?? null
}

/** PURE. Apply a per-unit rule. Rounded to cents. */
export function applyPerUnitRule(rule: PerUnitRule, consideration: number): number {
  if (!(consideration > 0)) return 0
  return Math.round(Math.ceil(consideration / rule.unit) * rule.amountPerUnit * 100) / 100
}

/** The jurisdictions an author may pick (every row's, de-duplicated, plus "none — the person enters every figure"). */
export const CALCULATOR_JURISDICTIONS: readonly Jurisdiction[] = Object.freeze([...new Set(CITED_RATE_SOURCES.map((s) => s.jurisdiction))])

// ═══ WAVE 159 (lane 159C) — THE CLOSING-COST RULE TABLE ═══════════════════════════════════════════════════════════════════════
//
// Owner (2026-12-04): "the net sheet for a cma or a calculator needs to make a very close estimate for the closing costs for that
// county/state because everything is an estimate because the dates of procurement are unknown until an executed contract is in place."
//
// What lib/offers/net-sheet-calc.ts estimateClosingCosts (THE ONE estimated-closing-cost producer) applies before a quote exists.
// THE LADDER, most specific first: a settlement figure / dated quote on file → a MUNICIPALITY row → a COUNTY row → a STATE row →
// the reviewed regional convention (lib/offers/regional-closing-costs.ts — printed "regional default", low confidence) → unavailable.
// A county or city is an INPUT, never guessed from a ZIP. Every row names its primary source (statute, Department of Revenue, the
// county clerk, the state's promulgated title rates, or the state-promulgated contract form for CUSTOM), the day it was read, the
// jurisdiction, the effective date the source states (null where it states none — never invented), a confidence tier, and is held
// for counsel / the owner to confirm. A PAYER is custom: the contract controls, and the row says which document records the custom.
// No vendor page is the sole source of any rate here.

export type ClosingCostRuleLine =
  | "transfer_tax" | "transfer_surtax" | "local_transfer_tax" | "state_technology_fee"
  | "owner_title_premium" | "owner_title_payer" | "settlement_fee_payer"
  | "recording_fee" | "note_stamp_tax" | "intangible_tax" | "property_tax_proration"
export type RuleConfidence = "high" | "medium" | "low"
/** Who customarily pays. "split" = half each; "each" = each side pays its own; "varies" = custom differs — the contract decides. */
export type RulePayer = "seller" | "buyer" | "split" | "each" | "varies"

export type ClosingCostFormula =
  | PerUnitRule
  | { kind: "percent_of_consideration"; pct: number }
  /** Graduated: each bracket's rate applies to the part of the consideration inside it. `upTo: null` = no ceiling. */
  | { kind: "marginal_brackets"; brackets: ReadonlyArray<{ upTo: number | null; pct: number }> }
  /** Liability rounded UP to `roundUpTo`, then each tier's rate per $1,000 on the part inside it; never below `minimum`. */
  | { kind: "per_thousand_tiers"; tiers: ReadonlyArray<{ upTo: number | null; perThousand: number }>; roundUpTo: number; minimum: number }
  /** A promulgated table: exact points up to the first tier, then (amount − subtract) × multiply, rounded to the dollar, + add. */
  | { kind: "subtract_multiply_add"; tablePoints: ReadonlyArray<{ amount: number; premium: number }>; tiers: ReadonlyArray<{ over: number; upTo: number | null; subtract: number; multiply: number; add: number }> }
  | { kind: "per_page"; firstPage: number; additionalPage: number }
  | { kind: "flat_fee"; amount: number }
  /** Mills per dollar: amount × mills / 1,000. */
  | { kind: "mills"; mills: number }
  | { kind: "no_tax" }
  | { kind: "proration_convention"; timing: "arrears" | "advance"; periodStartMonthDay: string; closingDayOwner: "buyer" | "seller"; dayBasis: "actual_365" | "actual_actual" | "banker_360" }
  | { kind: "payer_custom" }

export interface ClosingCostRule {
  key: string
  line: ClosingCostRuleLine
  /** "US-FL" (state), "US-FL-MIAMI-DADE" (county), "US-PA-PHILADELPHIA" (municipality). */
  jurisdiction: Jurisdiction
  level: "state" | "county" | "municipality"
  label: string
  formula: ClosingCostFormula
  /** Absent = the row states no custom; the estimate then reads the reviewed regional convention for the payer (labelled). */
  payer?: RulePayer
  payerBasis?: string
  payerConfidence?: RuleConfidence
  /** Property types the row does not apply to (Miami-Dade's surtax and a single-family dwelling). */
  propertyTypesExempt?: readonly string[]
  citation: string
  url: string
  alsoRead?: ReadonlyArray<{ citation: string; url: string }>
  /** YYYY-MM-DD the primary source was read. */
  retrievedOn: string
  /** The date the source says the figure took effect; null = it states none. */
  effectiveDate: string | null
  /** Exclusive end (a scheduled change the source already announces); null = open. */
  effectiveUntil: string | null
  confidence: RuleConfidence
  caveats: string
  confirm: "counsel_owner_to_confirm"
}

const READ_159C = "2026-12-04"
const SRC = Object.freeze({
  flDor: "https://floridarevenue.com/taxes/taxesfees/Pages/doc_stamp.aspx",
  flCrsp: "https://floridarealtors.org/sites/default/files/2025-03/CRSP17%20Contract%20for%20Residential%20Sale%20and%20Purchase_redlined.pdf",
  flTitle: "https://www.law.cornell.edu/regulations/florida/Fla-Admin-Code-Ann-R-69O-186-003",
  flRecording: "https://www.flsenate.gov/Laws/Statutes/2025/28.24",
  santaRosaClerk: "https://santarosaclerk.com/uploads/2026/03/030526-recording-instruction-sheet.pdf",
  txConst: "https://tlc.texas.gov/docs/legref/TxConst.pdf",
  txTdi: "https://www.tdi.texas.gov/title/titlerates2026.html",
  txTrec: "https://www.trec.texas.gov/sites/default/files/pdf-forms/20-18.pdf",
  txHarris: "https://www.cclerk.hctx.net/RealProperty.aspx",
  txComptroller: "https://comptroller.texas.gov/taxes/property-tax/pay/",
  paDor: "https://www.pa.gov/agencies/revenue/resources/tax-types-and-information/realty-transfer-tax",
  phila: "https://www.phila.gov/services/payments-assistance-taxes/taxes/property-and-real-estate-taxes/realty-transfer-tax/",
  waDor: "https://dor.wa.gov/taxes-rates/other-taxes/real-estate-excise-tax",
  waLocal: "https://dor.wa.gov/sites/default/files/2026-03/84-0013-May26_REET.pdf",
})
const CRSP_5A = "Florida Realtors / The Florida Bar residential contract (CRSP-17, Rev. 3/25) ¶5(a): the seller pays taxes and surtaxes on the deed and recording fees for documents needed to cure title. The Department of Revenue: every party to the deed is liable for the tax whatever the contract says."
const CRSP_5C = "CRSP-17 ¶5(c): the contract designates who pays the owner's policy (and selects the title agent)."
const NW_FL_OWNER_TITLE = (county: string, label: string): ClosingCostRule => ({
  key: `us_fl_${county.toLowerCase().replace(/-/g, "_")}_owner_title_payer`, line: "owner_title_payer", jurisdiction: `US-FL-${county}`, level: "county",
  label: `${label} County — who customarily pays the owner's title policy`, formula: { kind: "payer_custom" },
  payer: "seller", payerConfidence: "medium",
  payerBasis: `${CRSP_5C} In ${label} County the seller customarily pays it (the reviewed regional convention: the seller pays in most Florida counties).`,
  citation: "CRSP-17 ¶5(c) and the Finance Manager's reviewed regional convention (lib/offers/regional-closing-costs.ts)", url: SRC.flCrsp,
  retrievedOn: READ_159C, effectiveDate: null, effectiveUntil: null, confidence: "medium",
  caveats: "Custom, not law — the purchase contract controls. Confirm with the title agent on the deal.", confirm: "counsel_owner_to_confirm",
})

export const CLOSING_COST_RULES: readonly ClosingCostRule[] = Object.freeze([
  // ── Florida ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    key: "us_fl_doc_stamp_deed", line: "transfer_tax", jurisdiction: "US-FL", level: "state", label: "Florida documentary stamp tax on the deed",
    formula: FL_DEED_STAMPS, payer: "seller", payerConfidence: "medium", payerBasis: CRSP_5A,
    citation: "Fla. Stat. § 201.02(1)(a) — 70 cents on each $100 of the consideration or fractional part (all counties except Miami-Dade)",
    url: "https://www.flsenate.gov/Laws/Statutes/2025/201.02", alsoRead: [{ citation: "Florida Department of Revenue, Documentary Stamp Tax", url: SRC.flDor }, { citation: "CRSP-17 ¶5(a)", url: SRC.flCrsp }],
    retrievedOn: READ_159C, effectiveDate: null, effectiveUntil: null, confidence: "high",
    caveats: "Consideration includes any mortgage the buyer assumes.", confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_fl_miami_dade_doc_stamp_deed", line: "transfer_tax", jurisdiction: "US-FL-MIAMI-DADE", level: "county", label: "Miami-Dade documentary stamp tax on the deed",
    formula: { kind: "per_unit_ceil", unit: 100, amountPerUnit: 0.6 }, payer: "seller", payerConfidence: "medium", payerBasis: CRSP_5A,
    citation: "Fla. Stat. § 201.02(1)(b); Florida Department of Revenue — Miami-Dade County: 60 cents on each $100, or portion thereof",
    url: SRC.flDor, alsoRead: [{ citation: "Fla. Stat. § 201.02", url: "https://www.flsenate.gov/Laws/Statutes/2025/201.02" }],
    retrievedOn: READ_159C, effectiveDate: null, effectiveUntil: null, confidence: "high",
    caveats: "Replaces the statewide 70-cent rate in Miami-Dade County only.", confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_fl_miami_dade_surtax", line: "transfer_surtax", jurisdiction: "US-FL-MIAMI-DADE", level: "county", label: "Miami-Dade discretionary surtax on the deed",
    formula: { kind: "per_unit_ceil", unit: 100, amountPerUnit: 0.45 }, payer: "seller", payerConfidence: "medium", payerBasis: CRSP_5A,
    propertyTypesExempt: ["single_family", "condo", "townhouse"],
    citation: "Fla. Stat. § 201.031 (authorized by § 125.0167); Florida Department of Revenue — surtax of 45 cents on each $100; not due on a document that transfers only a single-family dwelling",
    url: SRC.flDor, alsoRead: [{ citation: "Fla. Stat. § 201.031", url: "https://www.flsenate.gov/Laws/Statutes/2025/201.031" }],
    retrievedOn: READ_159C, effectiveDate: null, effectiveUntil: null, confidence: "medium",
    caveats: "Whether a condominium unit or a townhouse transfers 'only a single-family dwelling' is for the title agent to confirm on the deal. Department of Revenue example: a $500,000 vacant lot in Miami-Dade owes $3,000 + $2,250 = $5,250.",
    confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_fl_note_stamps", line: "note_stamp_tax", jurisdiction: "US-FL", level: "state", label: "Florida documentary stamp tax on the note / mortgage",
    formula: { kind: "per_unit_ceil", unit: 100, amountPerUnit: 0.35 }, payer: "buyer", payerConfidence: "medium",
    payerBasis: "CRSP-17 ¶5(b): the buyer pays taxes and recording fees on notes and mortgages.",
    citation: "Fla. Stat. § 201.08(1) — 35 cents on each $100 of the obligation or portion thereof (the $2,450 cap in (1)(a) is for unsecured notes; a mortgage-secured obligation under (1)(b) is not capped)",
    url: "https://www.flsenate.gov/Laws/Statutes/2025/201.08", alsoRead: [{ citation: "CRSP-17 ¶5(b)", url: SRC.flCrsp }],
    retrievedOn: READ_159C, effectiveDate: null, effectiveUntil: null, confidence: "high",
    caveats: "On each NEW loan; a cash purchase owes none.", confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_fl_intangible_tax", line: "intangible_tax", jurisdiction: "US-FL", level: "state", label: "Florida nonrecurring intangible tax on the mortgage",
    formula: { kind: "mills", mills: 2 }, payer: "buyer", payerConfidence: "medium", payerBasis: "CRSP-17 ¶5(b): the buyer pays taxes on notes and mortgages.",
    citation: "Fla. Stat. § 199.133(1) — a nonrecurring tax of 2 mills on each dollar of an obligation secured by a mortgage on Florida real property",
    url: "https://www.flsenate.gov/Laws/Statutes/2025/199.133", alsoRead: [{ citation: "Santa Rosa County Clerk recording sheet (2 mills)", url: SRC.santaRosaClerk }],
    retrievedOn: READ_159C, effectiveDate: null, effectiveUntil: null, confidence: "high",
    caveats: "On each NEW mortgage; a cash purchase owes none.", confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_fl_owner_title_premium", line: "owner_title_premium", jurisdiction: "US-FL", level: "state", label: "Florida promulgated owner's title premium",
    formula: { kind: "per_thousand_tiers", roundUpTo: 100, minimum: 100, tiers: [{ upTo: 100_000, perThousand: 5.75 }, { upTo: 1_000_000, perThousand: 5 }, { upTo: 5_000_000, perThousand: 2.5 }, { upTo: 10_000_000, perThousand: 2.25 }, { upTo: null, perThousand: 2 }] },
    payer: "varies", payerConfidence: "low", payerBasis: `${CRSP_5C} Custom differs by county.`,
    citation: "Fla. Admin. Code R. 69O-186.003(1) — $5.75 per $1,000 to $100,000; $5.00 to $1 million; $2.50 to $5 million; $2.25 to $10 million; $2.00 above; any fraction of $100 counted as a full $100; minimum $100",
    url: SRC.flTitle, retrievedOn: READ_159C, effectiveDate: "2002-07-01", effectiveUntil: null, confidence: "high",
    caveats: "The original (non-reissue) owner's premium on the sale price. Endorsements, a reissue credit and the lender's simultaneous-issue policy are not included.", confirm: "counsel_owner_to_confirm",
  },
  NW_FL_OWNER_TITLE("SANTA-ROSA", "Santa Rosa"),
  NW_FL_OWNER_TITLE("OKALOOSA", "Okaloosa"),
  NW_FL_OWNER_TITLE("ESCAMBIA", "Escambia"),
  NW_FL_OWNER_TITLE("WALTON", "Walton"),
  {
    key: "us_fl_miami_dade_owner_title_payer", line: "owner_title_payer", jurisdiction: "US-FL-MIAMI-DADE", level: "county", label: "Miami-Dade County — who customarily pays the owner's title policy",
    formula: { kind: "payer_custom" }, payer: "buyer", payerConfidence: "low",
    payerBasis: `${CRSP_5C} The reviewed regional convention records the buyer as the customary payer in Miami-Dade and Broward; other sources conflict.`,
    citation: "CRSP-17 ¶5(c) and the Finance Manager's reviewed regional convention (lib/offers/regional-closing-costs.ts)", url: SRC.flCrsp,
    retrievedOn: READ_159C, effectiveDate: null, effectiveUntil: null, confidence: "low",
    caveats: "Sources conflict on this county's custom — the agent confirms who pays before the figure is relied on.", confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_fl_recording", line: "recording_fee", jurisdiction: "US-FL", level: "state", label: "Florida clerk recording fee",
    formula: { kind: "per_page", firstPage: 10, additionalPage: 8.5 }, payer: "each", payerConfidence: "medium",
    payerBasis: "CRSP-17 ¶5(a)–(b): the seller pays recording fees for documents needed to cure title; the buyer pays recording fees on the deed and on notes and mortgages.",
    citation: "Fla. Stat. § 28.24(13) — $5 for the first page and $4 for each additional page, plus the (13)(d) and (13)(e) charges: $10.00 first page, $8.50 each additional page",
    url: SRC.flRecording, alsoRead: [{ citation: "Santa Rosa County Clerk of Court, Recording Instruction Sheet (March 9, 2026): $10.00 first page, $8.50 each additional page", url: SRC.santaRosaClerk }],
    retrievedOn: READ_159C, effectiveDate: null, effectiveUntil: null, confidence: "high",
    caveats: "Per document; $1.00 more per name over four. The page count is the recorded document's own.", confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_fl_tax_proration", line: "property_tax_proration", jurisdiction: "US-FL", level: "state", label: "Florida property-tax proration convention",
    formula: { kind: "proration_convention", timing: "arrears", periodStartMonthDay: "01-01", closingDayOwner: "buyer", dayBasis: "actual_actual" },
    citation: "Fla. Stat. § 197.333 (taxes due November 1, delinquent April 1 — paid in arrears for the calendar year); CRSP-17 ¶5(d) (prorated through the day before Closing; on the prior year's tax when the current year's is not known)",
    url: "https://www.flsenate.gov/Laws/Statutes/2025/197.333", alsoRead: [{ citation: "CRSP-17 ¶5(d)", url: SRC.flCrsp }],
    retrievedOn: READ_159C, effectiveDate: null, effectiveUntil: null, confidence: "medium",
    caveats: "The contract does not state a day count; actual days of the tax year is used and the settlement agent's figure replaces it. A closing before April 1 may also settle the PRIOR year's unpaid bill from the seller's proceeds.",
    confirm: "counsel_owner_to_confirm",
  },
  // ── Texas ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    key: "us_tx_no_transfer_tax", line: "transfer_tax", jurisdiction: "US-TX", level: "state", label: "Texas — no transfer tax on a conveyance",
    formula: { kind: "no_tax" }, payer: "seller", payerConfidence: "high", payerBasis: "No tax is due, so no party pays one.",
    citation: "Tex. Const. art. VIII, § 29(a) — after January 1, 2016, no law may be enacted that imposes a transfer tax on a transaction that conveys fee simple title to real property",
    url: SRC.txConst, retrievedOn: READ_159C, effectiveDate: "2016-01-01", effectiveUntil: null, confidence: "high",
    caveats: "Recording, title and escrow charges still apply.", confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_tx_owner_title_premium", line: "owner_title_premium", jurisdiction: "US-TX", level: "state", label: "Texas promulgated basic owner's title premium",
    formula: {
      kind: "subtract_multiply_add",
      tablePoints: [{ amount: 25_000, premium: 308 }, { amount: 50_000, premium: 465 }, { amount: 100_000, premium: 780 }],
      tiers: [
        { over: 100_000, upTo: 1_000_000, subtract: 100_000, multiply: 0.00494, add: 780 },
        { over: 1_000_000, upTo: 5_000_000, subtract: 1_000_000, multiply: 0.00406, add: 5_226 },
        { over: 5_000_000, upTo: 15_000_000, subtract: 5_000_000, multiply: 0.00335, add: 21_466 },
        { over: 15_000_000, upTo: 25_000_000, subtract: 15_000_000, multiply: 0.00238, add: 54_966 },
        { over: 25_000_000, upTo: 50_000_000, subtract: 25_000_000, multiply: 0.00143, add: 78_766 },
        { over: 50_000_000, upTo: 100_000_000, subtract: 50_000_000, multiply: 0.00129, add: 114_516 },
        { over: 100_000_000, upTo: null, subtract: 100_000_000, multiply: 0.00116, add: 179_016 },
      ],
    },
    payer: "seller", payerConfidence: "medium",
    payerBasis: "TREC One to Four Family Residential Contract (20-18) ¶6A: the contract checks whether the seller or the buyer pays the owner's policy; the reviewed regional convention records the seller as the customary payer.",
    citation: "Texas Department of Insurance, basic premium rates effective March 1, 2026 — above $100,000: subtract, multiply, round to the nearest dollar, add",
    url: SRC.txTdi, alsoRead: [{ citation: "TREC 20-18 ¶6A", url: SRC.txTrec }],
    retrievedOn: READ_159C, effectiveDate: "2026-03-01", effectiveUntil: null, confidence: "high",
    caveats: "Only the published table points ($25,000, $50,000, $100,000) are carried below $100,000 — another amount there is unavailable. Endorsements and the loan policy are not included.",
    confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_tx_escrow_fee_payer", line: "settlement_fee_payer", jurisdiction: "US-TX", level: "state", label: "Texas — who pays the escrow fee",
    formula: { kind: "payer_custom" }, payer: "split", payerConfidence: "medium",
    payerBasis: "TREC 20-18 ¶12A(1)(a) and ¶12A(2): the seller pays one-half of the escrow fee and the buyer pays one-half.",
    citation: "TREC One to Four Family Residential Contract (Resale), form 20-18, ¶12A", url: SRC.txTrec,
    retrievedOn: READ_159C, effectiveDate: null, effectiveUntil: null, confidence: "medium",
    caveats: "The fee itself is the title company's — only its split is stated here.", confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_tx_harris_recording", line: "recording_fee", jurisdiction: "US-TX-HARRIS", level: "county", label: "Harris County Clerk recording fee",
    formula: { kind: "per_page", firstPage: 25, additionalPage: 4 }, payer: "each", payerConfidence: "medium",
    payerBasis: "TREC 20-18 ¶12A: the seller pays recording of the releases of existing liens; the buyer pays recording fees (the deed and deed of trust).",
    citation: "Harris County Clerk, Real Property recording fees — $25.00 first page ($5 recording + $10 archive + $10 records management), $4.00 each additional page (Tex. Loc. Gov't Code § 118.011)",
    url: SRC.txHarris, alsoRead: [{ citation: "TREC 20-18 ¶12A", url: SRC.txTrec }],
    retrievedOn: READ_159C, effectiveDate: null, effectiveUntil: null, confidence: "high",
    caveats: "Per document. The page count is the recorded document's own.", confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_tx_tax_proration", line: "property_tax_proration", jurisdiction: "US-TX", level: "state", label: "Texas property-tax proration convention",
    formula: { kind: "proration_convention", timing: "arrears", periodStartMonthDay: "01-01", closingDayOwner: "seller", dayBasis: "actual_actual" },
    citation: "Texas Comptroller — property taxes are due on receipt of the bill and delinquent if unpaid February 1 (Tax Code § 31.02), so they are paid in arrears for the calendar year; TREC 20-18 ¶13 — prorated through the Closing Date",
    url: SRC.txComptroller, alsoRead: [{ citation: "TREC 20-18 ¶13", url: SRC.txTrec }],
    retrievedOn: READ_159C, effectiveDate: null, effectiveUntil: null, confidence: "medium",
    caveats: "Assumes the year's taxes are unpaid at closing (TREC ¶13: the parties re-adjust when the year's statements issue). A December closing whose taxes the seller already paid reverses the direction.",
    confirm: "counsel_owner_to_confirm",
  },
  // ── Pennsylvania ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    key: "us_pa_state_rtt", line: "transfer_tax", jurisdiction: "US-PA", level: "state", label: "Pennsylvania state realty transfer tax",
    formula: { kind: "percent_of_consideration", pct: 1 }, payer: "split", payerConfidence: "medium",
    payerBasis: "Pennsylvania Department of Revenue: the buyer and the seller are each liable for the full tax; the reviewed regional convention records a 50/50 split by custom.",
    citation: "Pennsylvania Department of Revenue, Realty Transfer Tax — 1 percent on the value of the real estate transferred; local taxes are often added",
    url: SRC.paDor, retrievedOn: READ_159C, effectiveDate: null, effectiveUntil: null, confidence: "high",
    caveats: "The local (municipal and school district) tax is a separate row; without the municipality it is unavailable.", confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_pa_philadelphia_rtt", line: "local_transfer_tax", jurisdiction: "US-PA-PHILADELPHIA", level: "municipality", label: "City of Philadelphia realty transfer tax",
    formula: { kind: "percent_of_consideration", pct: 3.578 }, payer: "split", payerConfidence: "medium",
    payerBasis: "City of Philadelphia: the tax is usually split evenly between the buyer and the seller, but this is not a legal requirement.",
    citation: "City of Philadelphia, Realty Transfer Tax — 3.578% (City) + 1% (Commonwealth) = 4.578% (total)",
    url: SRC.phila, retrievedOn: READ_159C, effectiveDate: "2025-07-01", effectiveUntil: null, confidence: "high",
    caveats: "The Commonwealth's 1% is the state row; this row is the City's share only.", confirm: "counsel_owner_to_confirm",
  },
  // ── Washington ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    key: "us_wa_state_reet_2023", line: "transfer_tax", jurisdiction: "US-WA", level: "state", label: "Washington state real estate excise tax (graduated)",
    formula: { kind: "marginal_brackets", brackets: [{ upTo: 525_000, pct: 1.1 }, { upTo: 1_525_000, pct: 1.28 }, { upTo: 3_025_000, pct: 2.75 }, { upTo: null, pct: 3 }] },
    payer: "seller", payerConfidence: "medium", payerBasis: "Washington Department of Revenue: usually the seller pays this tax, but if they don't, the buyer is responsible.",
    citation: "RCW 82.45.060; Washington Department of Revenue — graduated rates for sales on or after January 1, 2023: 1.1% to $525,000; 1.28% to $1,525,000; 2.75% to $3,025,000; 3% above",
    url: SRC.waDor, retrievedOn: READ_159C, effectiveDate: "2023-01-01", effectiveUntil: "2027-01-01", confidence: "high",
    caveats: "Thresholds are adjusted every four years — the next row applies from January 1, 2027.", confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_wa_state_reet_2027", line: "transfer_tax", jurisdiction: "US-WA", level: "state", label: "Washington state real estate excise tax (graduated, 2027 thresholds)",
    formula: { kind: "marginal_brackets", brackets: [{ upTo: 551_000, pct: 1.1 }, { upTo: 1_551_000, pct: 1.28 }, { upTo: 3_051_000, pct: 2.75 }, { upTo: null, pct: 3 }] },
    payer: "seller", payerConfidence: "medium", payerBasis: "Washington Department of Revenue: usually the seller pays this tax, but if they don't, the buyer is responsible.",
    citation: "RCW 82.45.060; Washington Department of Revenue — thresholds effective January 1, 2027: 1.1% to $551,000; 1.28% to $1,551,000; 2.75% to $3,051,000; 3% above",
    url: SRC.waDor, retrievedOn: READ_159C, effectiveDate: "2027-01-01", effectiveUntil: null, confidence: "high",
    caveats: "Announced by the Department ahead of its effective date.", confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_wa_technology_fee", line: "state_technology_fee", jurisdiction: "US-WA", level: "state", label: "Washington state technology fee",
    formula: { kind: "flat_fee", amount: 5 }, payer: "seller", payerConfidence: "medium", payerBasis: "Collected with the excise tax (Washington Department of Revenue).",
    citation: "Washington Department of Revenue, Real Estate Excise Tax — a $5.00 state technology fee applies to every transfer",
    url: SRC.waDor, retrievedOn: READ_159C, effectiveDate: null, effectiveUntil: null, confidence: "high",
    caveats: "Flat, per transfer.", confirm: "counsel_owner_to_confirm",
  },
  {
    key: "us_wa_seattle_local_reet", line: "local_transfer_tax", jurisdiction: "US-WA-SEATTLE", level: "municipality", label: "Seattle local real estate excise tax",
    formula: { kind: "percent_of_consideration", pct: 0.5 }, payer: "seller", payerConfidence: "medium", payerBasis: "Washington Department of Revenue: usually the seller pays the excise tax.",
    citation: "Washington Department of Revenue, local REET rate table, rates effective May 1, 2026 — Seattle (location code 1726): 0.50%",
    url: SRC.waLocal, retrievedOn: READ_159C, effectiveDate: "2026-05-01", effectiveUntil: null, confidence: "high",
    caveats: "Local rates change by city ordinance; the table's own date governs.", confirm: "counsel_owner_to_confirm",
  },
  // ── California / New York: the cited rows above, carried into the ladder unchanged (no second literal). Their payer is the
  //    reviewed regional convention's, labelled as such.
  ...CITED_RATE_SOURCES.filter((s) => s.appliesTo === "transfer_tax" && s.jurisdiction !== "US-FL" && s.rule.kind === "per_unit_ceil").map((s): ClosingCostRule => ({
    key: `${s.key}_ladder`, line: "transfer_tax", jurisdiction: s.jurisdiction, level: "state", label: s.label, formula: s.rule as PerUnitRule,
    citation: s.citation, url: s.url, retrievedOn: s.retrievedOn, effectiveDate: s.effectiveDate, effectiveUntil: null, confidence: "medium",
    caveats: s.caveats, confirm: s.confirm,
  })),
])

/**
 * Page counts a recording fee is computed on until the documents exist — ASSUMPTIONS, printed as such beside the figure (the
 * recorded document sets the real count). Not a rate: the per-page rate is the county's / the statute's row above.
 */
export const RECORDING_PAGE_ASSUMPTION = Object.freeze({
  deed: { low: 1, base: 2, high: 4 },
  mortgage: { low: 10, base: 15, high: 25 },
  release: { low: 1, base: 2, high: 3 },
  label: "page counts are assumed until the documents exist (the recorded document sets the real count)",
})

/** With no contract and no dates entered, the closing window the date-dependent lines span — an ASSUMPTION, always printed. */
export const ASSUMED_CLOSING_WINDOW_DAYS = Object.freeze({ from: 30, to: 60 })

/** PURE. "Miami-Dade County" / "Dade" / "santa rosa" → "MIAMI-DADE" / "MIAMI-DADE" / "SANTA-ROSA"; blank → null. Never from a ZIP. */
export function jurisdictionPart(raw: string | null | undefined): string | null {
  const t = String(raw ?? "").trim().toUpperCase().replace(/\b(COUNTY|PARISH|CITY OF|CITY|TOWNSHIP|BOROUGH)\b/g, " ").replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "")
  if (!t) return null
  return t === "DADE" || t === "MIAMI-DADE" || t === "MIAMIDADE" ? "MIAMI-DADE" : t
}

/** PURE. The jurisdiction keys to try, most specific first: municipality, county, state. */
export function jurisdictionLadder(state: string | null, county?: string | null, municipality?: string | null): string[] {
  if (!state) return []
  const st = `US-${state.toUpperCase()}`
  const out: string[] = []
  const m = jurisdictionPart(municipality), c = jurisdictionPart(county)
  if (m) out.push(`${st}-${m}`)
  if (c && c !== m) out.push(`${st}-${c}`)
  out.push(st)
  return out
}

/** PURE. The most specific row for a line on a date (effective window honoured), or null — never a neighbouring jurisdiction. */
export function closingCostRuleFor(line: ClosingCostRuleLine, ladder: readonly string[], onDate: string): ClosingCostRule | null {
  for (const j of ladder) {
    const hit = CLOSING_COST_RULES.find((r) => r.line === line && r.jurisdiction === j
      && (r.effectiveDate == null || r.effectiveDate <= onDate) && (r.effectiveUntil == null || onDate < r.effectiveUntil))
    if (hit) return hit
  }
  return null
}

/** PURE. Apply an amount formula to a consideration / liability / obligation. Rounded to cents. null = the rule cannot price it. */
export function applyClosingCostFormula(f: ClosingCostFormula, amount: number): number | null {
  const cents = (n: number) => Math.round(n * 100) / 100
  if (!(amount >= 0) || !Number.isFinite(amount)) return null
  switch (f.kind) {
    case "per_unit_ceil": return applyPerUnitRule(f, amount)
    case "percent_of_consideration": return cents((amount * f.pct) / 100)
    case "mills": return cents((amount * f.mills) / 1000)
    case "flat_fee": return cents(f.amount)
    case "no_tax": return 0
    case "marginal_brackets": {
      let lower = 0, sum = 0
      for (const b of f.brackets) {
        const top = b.upTo == null ? amount : Math.min(amount, b.upTo)
        if (top > lower) sum += ((top - lower) * b.pct) / 100
        if (b.upTo == null || amount <= b.upTo) break
        lower = b.upTo
      }
      return cents(sum)
    }
    case "per_thousand_tiers": {
      if (!(amount > 0)) return 0
      const liability = Math.ceil(amount / f.roundUpTo) * f.roundUpTo
      let lower = 0, sum = 0
      for (const t of f.tiers) {
        const top = t.upTo == null ? liability : Math.min(liability, t.upTo)
        if (top > lower) sum += ((top - lower) * t.perThousand) / 1000
        if (t.upTo == null || liability <= t.upTo) break
        lower = t.upTo
      }
      return cents(Math.max(f.minimum, sum))
    }
    case "subtract_multiply_add": {
      const point = f.tablePoints.find((p) => p.amount === amount)
      if (point) return point.premium
      const tier = f.tiers.find((t) => amount > t.over && (t.upTo == null || amount <= t.upTo))
      return tier ? Math.round((amount - tier.subtract) * tier.multiply) + tier.add : null
    }
    default: return null
  }
}

/**
 * The places a calculator offers in estimate mode, DERIVED from the rows above: each county / city that has a row ("santa rosa
 * county, fl", "seattle, wa"), and "another county, <state>" for each state with a row (the state rules only). A chosen place
 * names its state — a calculator never guesses a county from a ZIP or a city from a county.
 */
export const ESTIMATE_PLACES: ReadonlyArray<{ value: string; state: string; county: string | null; municipality: string | null }> = Object.freeze((() => {
  const out: Array<{ value: string; state: string; county: string | null; municipality: string | null }> = []
  const seen = new Set<string>()
  for (const r of CLOSING_COST_RULES) {
    if (seen.has(r.jurisdiction)) continue
    seen.add(r.jurisdiction)
    const [, st, ...rest] = r.jurisdiction.split("-")
    const abbr = st.toLowerCase()
    if (r.level === "state") continue
    const name = rest.join("-").toLowerCase().replace(/(?<!miami)-(?!dade)/g, " ")
    out.push(r.level === "county" ? { value: `${name} county, ${abbr}`, state: st, county: name, municipality: null } : { value: `${name}, ${abbr}`, state: st, county: null, municipality: name })
  }
  const states = [...new Set(CLOSING_COST_RULES.filter((r) => r.level === "state").map((r) => r.jurisdiction.split("-")[1]))]
  for (const st of states) out.push({ value: `another county, ${st.toLowerCase()}`, state: st, county: null, municipality: null })
  return out
})())

/** PURE. A per-page recording fee for a document of `pages` pages (0 pages → 0). */
export function recordingFeeFor(f: ClosingCostFormula, pages: number): number | null {
  if (f.kind !== "per_page") return null
  if (!(pages > 0)) return 0
  return Math.round((f.firstPage + (Math.ceil(pages) - 1) * f.additionalPage) * 100) / 100
}
