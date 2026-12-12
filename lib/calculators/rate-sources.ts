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
    citation: "Cal. Rev. & Tax. Code § 11911(a) — $0.55 for each $500 or fractional part (county ordinance), as the Mono County Clerk-Recorder restates it",
    // Wave 159 (lane 159C, follow-up): re-read 2026-12-04 at a county recorder's page that cites § 11911 — the Legislature's own page
    // (leginfo.legislature.ca.gov, read 2026-11-25 by the earlier wave) refused this client (HTTP 403) on 2026-12-04.
    url: "https://monocounty.ca.gov/1757/Documentary-Transfer-Tax-DTT",
    retrievedOn: "2026-12-04",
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
    // Wave 159 (lane 159C, follow-up): re-read 2026-12-04 (the page shows the section as revised 2026-06-05; § 1402(a)(1) unchanged).
    retrievedOn: "2026-12-04",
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
  | "transfer_tax" | "transfer_surtax" | "local_transfer_tax" | "local_transfer_surtax" | "state_technology_fee"
  | "owner_title_premium" | "owner_title_payer" | "settlement_fee_payer" | "title_regime"
  | "recording_fee" | "note_stamp_tax" | "intangible_tax" | "property_tax_proration"
/** How a state sets title-insurance premiums: promulgated by the state (one rate at every company), filed by each insurer, set by a
 *  rating bureau, competitive, or — Iowa — issued by the state's own title guaranty program (private title insurance is barred). */
export type TitleRegime = "promulgated" | "filed" | "rating_bureau" | "competitive" | "state_title_guaranty"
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
  /** WHOLE-PRICE schedule: the total picks ONE formula, applied to the whole amount (Hawaii's conveyance tax, New York City's RPTT,
   *  D.C.'s $400,000 line, New Jersey's fee schedules). "below": a row covers amounts under its `upTo`; "through": up to and including. */
  | { kind: "schedule_by_total"; boundary: "below" | "through"; schedules: ReadonlyArray<{ upTo: number | null; formula: ClosingCostFormula }> }
  /** Graduated PER UNIT: each bracket's part of the amount pays `perUnit` for each started `unit` (New Jersey's realty transfer fee). */
  | { kind: "marginal_unit_brackets"; unit: number; brackets: ReadonlyArray<{ upTo: number | null; perUnit: number }> }
  /** A share of another formula's amount (Virginia's local recordation tax: one-third of the state's). Rounded to cents. */
  | { kind: "share_of"; numerator: number; denominator: number; of: ClosingCostFormula }
  /** Another formula's amount, never above `max` (Georgia's intangible recording tax: $25,000). */
  | { kind: "capped"; max: number; of: ClosingCostFormula }
  /** The sum of several formulas on the same amount (Virginia's deed-of-trust tax: the state's and the locality's one-third). */
  | { kind: "sum"; parts: ReadonlyArray<ClosingCostFormula> }
  /** The title-rate regime of a state — words only, never an amount. */
  | { kind: "title_regime"; regime: TitleRegime }
  /** NOT VERIFIED: no primary source could confirm the figure on the read date. The line is UNAVAILABLE — needs agent review — and
   *  `reason` says what is missing. Never priced, never replaced by a guess. */
  | { kind: "needs_review"; reason: string }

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
  /** The words after "not due" for an exempt property type (default "a single-family dwelling" — Miami-Dade's). */
  exemptWords?: string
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

// ═══ THE STATE LEVEL FOR ALL 50 STATES + D.C. (wave 159, lane 159C follow-up — owner: "a very close estimate for the closing costs for
// that county/state", for solo agents through multi-office brokerages nationwide). Every row below was read on 2026-12-04 at the URL it
// names: a state statute or constitution, the Department of Revenue, a county recorder / clerk, or the state insurance regulator. A
// state whose rule could NOT be confirmed at a primary source carries a `needs_review` row instead of a figure: the estimate prints it
// UNAVAILABLE — needs agent review, with the reason, and never prices around it. Where a state delegates to counties or cities, the
// largest places that change the answer have their own rows (New York City, Chicago, Clark County, Howard and Frederick counties,
// San Francisco, Wayne County, Barnstable County) and the rest of the state reads the state-level row, which says so.
// Payers: a statute that assigns the tax is cited as such (high); a custom the source records is medium; no payer field = the
// reviewed regional convention's payer, labelled; conflicting or unconfirmed custom is low (the side then needs agent review).
const REVIEW = (reason: string): ClosingCostFormula => ({ kind: "needs_review", reason })
const PER = (unit: number, amountPerUnit: number): PerUnitRule => ({ kind: "per_unit_ceil", unit, amountPerUnit })
const PCT = (pct: number): ClosingCostFormula => ({ kind: "percent_of_consideration", pct })
type StateRowInput = Omit<ClosingCostRule, "retrievedOn" | "effectiveDate" | "effectiveUntil" | "confirm" | "level"> & Partial<Pick<ClosingCostRule, "effectiveDate" | "effectiveUntil" | "level">>
const ROW = (r: StateRowInput): ClosingCostRule => ({ level: "state", retrievedOn: READ_159C, effectiveDate: null, effectiveUntil: null, confirm: "counsel_owner_to_confirm", ...r })
const NO_TAX_PAYER = { payer: "seller" as const, payerConfidence: "high" as const, payerBasis: "No tax is due, so no party pays one." }
const GRANTOR = (cite: string) => ({ payer: "seller" as const, payerConfidence: "high" as const, payerBasis: `${cite} imposes the tax on the grantor (the seller); the contract may shift it.` })
const UNCONFIRMED_ABSENCE = (state: string) =>
  `No ${state} state transfer-tax statute was found on 2026-12-04, but its absence could not be confirmed at a primary source — the title company confirms whether any state, county or city tax applies.`
const S = Object.freeze({
  al: "https://www.revenue.alabama.gov/tax-types/recordation-tax/",
  ak: "https://dnr.alaska.gov/ssd/recoff/fees",
  az: "https://www.azleg.gov/const/9/24.htm",
  ar: "https://www.dfa.arkansas.gov/office/taxes/excise-tax-administration/miscellaneous-tax/arkansas-miscellaneous-tax-laws/real-property-transfer/",
  ca: "https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=RTC&sectionNum=11911",
  sf: "https://www.sf.gov/transfer-tax",
  co: "https://leg.colorado.gov/sites/default/files/images/olls/crs2023-title-39.pdf",
  ctDrs: "https://portal.ct.gov/DRS/Legislative-Summaries/2019-Legislative-Updates/Real-Estate-Conveyance-Tax-Change",
  ctSn: "https://portal.ct.gov/drs/publications/special-notices/2011/sn-2011-3",
  de: "https://delcode.delaware.gov/title30/c054/sc01/index.html",
  dcRec: "https://code.dccouncil.gov/us/dc/council/code/sections/42-1103",
  dcTr: "https://code.dccouncil.gov/us/dc/council/code/sections/47-903",
  gaTt: "https://dor.georgia.gov/real-estate-transfer-tax",
  gaInt: "https://dor.georgia.gov/intangible-recording-tax",
  hi: "https://files.hawaii.gov/tax/legal/hrs/hrs_247.pdf",
  id: "https://legislature.idaho.gov/sessioninfo/2008/legislation/S1400/",
  il: "https://tax.illinois.gov/research/taxinformation/property/rett.html",
  chi: "https://www.chicago.gov/city/en/depts/fin/supp_info/revenue/tax_list/real_property_transfertax.html",
  in: "https://forms.in.gov/Download.aspx?id=14831",
  ia: "https://www.legis.iowa.gov/docs/code/428A.1.pdf",
  iaTitle: "https://www.legis.iowa.gov/docs/ico/chapter/515.pdf",
  ks: "https://www.ksrevisor.gov/statutes/chapters/ch79/079_031_0002.html",
  ky: "https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=43160",
  la: "https://www.legis.la.gov/legis/LawPrint.aspx?d=77147",
  me: "https://legislature.maine.gov/statutes/36/title36sec4641-A.html",
  md: "https://mgaleg.maryland.gov/mgawebsite/Laws/StatuteText?article=gtp&section=13-203&enactments=false",
  mdBaltCo: "https://www.baltimorecountymd.gov/departments/budfin/taxpayer-services/deed-transfer-recordation",
  mdHoward: "https://www.mdcourts.gov/clerks/howard/landrecords",
  mdFrederick: "https://www.mdcourts.gov/clerks/frederick/recordingfees",
  ma: "https://malegislature.gov/Laws/GeneralLaws/PartI/TitleIX/Chapter64D/Section1",
  miState: "https://legislature.mi.gov/documents/mcl/pdf/MCL-207-525.pdf",
  miCounty: "https://legislature.mi.gov/documents/mcl/pdf/MCL-207-504.pdf",
  mnDeed: "https://www.revisor.mn.gov/statutes/cite/287.21",
  mnMrt: "https://www.revisor.mn.gov/statutes/cite/287.035",
  ms: "https://www.sos.ms.gov/adminsearch/ACCode/00000337c.pdf",
  mo: "https://revisor.mo.gov/main/OneSection.aspx?section=X++++25&bid=32062&constit=y",
  mt: "https://archive.legmt.gov/bills/mca/title_0000/article_0080/part_0010/section_0170/0000-0080-0010-0170.html",
  ne: "https://nebraskalegislature.gov/laws/statutes.php?statute=76-901",
  nv: "https://www.leg.state.nv.us/NRS/NRS-375.html",
  nh: "https://www.revenue.nh.gov/resource-center/frequently-asked-questions/real-estate-transfer-tax",
  njRtf: "https://nj.gov/treasury/taxation/taxamnesty/treasury/taxation/realty.shtml",
  njGpf: "https://nj.gov/treasury/taxation/pdf/lpt/GraduatedPercentFeeNotice.pdf",
  nmTitle: "https://www.srca.nm.gov/parts/title13/13.014.0018.html",
  nm: "https://www.nmlegis.gov/Sessions/98%20Regular/bills/senate/SB0296.pdf",
  ny: "https://www.tax.ny.gov/bus/transfer/rptidx.htm",
  nyc: "https://www.nyc.gov/site/finance/property/property-real-property-transfer-tax-rptt.page",
  nc: "https://www.ncleg.gov/EnactedLegislation/Statutes/HTML/BySection/Chapter_105/GS_105-228.30.html",
  nd: "https://ndlegis.gov/constit/a10.pdf",
  ohState: "https://codes.ohio.gov/ohio-revised-code/section-319.54",
  ohCounty: "https://codes.ohio.gov/ohio-revised-code/section-322.02",
  ok: "https://oklahoma.gov/content/dam/ok/en/tax/documents/resources/publications/ad-valorem/2021AdValoremDocumentaryStampsQuickReferenceGuide.pdf",
  or: "https://www.oregonlegislature.gov/bills_laws/ors/ors306.html",
  ri: "https://webserver.rilegislature.gov/Statutes/TITLE44/44-25/44-25-1.htm",
  sc: "https://dor.sc.gov/tax/deed-recording-fee",
  sd: "https://sdlegislature.gov/api/Statutes/43-4-21.html",
  tn: "https://www.tn.gov/revenue/taxes/local-taxes/recordation-taxes/due-date-tax-rate.html",
  ut: "https://le.utah.gov/interim/2019/pdf/00004306.pdf",
  vt: "https://legislature.vermont.gov/statutes/section/32/231/09602",
  vtDot: "https://tax.vermont.gov/property/property-transfer-tax",
  va801: "https://law.lis.virginia.gov/vacode/title58.1/chapter8/section58.1-801/",
  va802: "https://law.lis.virginia.gov/vacode/title58.1/chapter8/section58.1-802/",
  va803: "https://law.lis.virginia.gov/vacode/title58.1/chapter8/section58.1-803/",
  va814: "https://law.lis.virginia.gov/vacode/title58.1/chapter8/section58.1-814/",
  wv: "https://code.wvlegislature.gov/11-22-2/",
  wi: "https://docs.legis.wisconsin.gov/statutes/statutes/77/ii/22",
  wy: "https://wyoleg.gov/InterimCommittee/2026/03-202606082-01PropertyTaxPeoplesInitiativeandRealEstateTransferTaxInformation.pdf",
})

/** The state-level rows (and the county / city rows that change a state's answer) for every state not already above. */
function STATE_RULE_ROWS(): ClosingCostRule[] {
  return [
    // ── Alabama ──
    ROW({ key: "us_al_deed_tax", line: "transfer_tax", jurisdiction: "US-AL", label: "Alabama deed tax", formula: PER(500, 0.5),
      citation: "Code of Ala. § 40-22-1; Alabama Department of Revenue, Recordation Tax — deeds: $.50 for each $500 of value or fraction", url: S.al,
      confidence: "high", caveats: "The statute does not say who pays; the payer shown is the reviewed regional convention's." }),
    ROW({ key: "us_al_mortgage_tax", line: "intangible_tax", jurisdiction: "US-AL", label: "Alabama mortgage recording tax", formula: PER(100, 0.15),
      payer: "buyer", payerConfidence: "medium", payerBasis: "A tax on the mortgage the borrower gives; the reviewed regional convention records the buyer as payer.",
      citation: "Code of Ala. § 40-22-2; Alabama Department of Revenue — mortgages: $.15 for each $100 of indebtedness or fraction", url: S.al,
      confidence: "high", caveats: "On each NEW mortgage; a cash purchase owes none." }),
    // ── Alaska ──
    ROW({ key: "us_ak_transfer_review", line: "transfer_tax", jurisdiction: "US-AK", label: "Alaska transfer tax", formula: REVIEW(UNCONFIRMED_ABSENCE("Alaska")),
      citation: "Alaska Recorder's Office fee schedule (read) — it lists recording fees and no transfer tax, which is not a statement that none exists", url: S.ak,
      confidence: "low", caveats: "Unverified — needs agent review." }),
    ROW({ key: "us_ak_recording", line: "recording_fee", jurisdiction: "US-AK", label: "Alaska Recorder's Office recording fee", formula: { kind: "per_page", firstPage: 25, additionalPage: 5 },
      payer: "each", payerConfidence: "medium", payerBasis: "The recorder charges whoever records the document: the deed and mortgage for the buyer, lien releases for the seller (the contract controls).",
      citation: "AS 40.17.030(a)(10); 11 AAC 05.200; Alaska Recorder's Office — $20.00 first page or fraction, $5.00 each additional page, $5.00 certification per document (carried in the first page: $25.00)", url: S.ak,
      confidence: "high", caveats: "Per document; $2.00 for each name indexed over six." }),
    // ── Arizona ──
    ROW({ key: "us_az_no_transfer_tax", line: "transfer_tax", jurisdiction: "US-AZ", label: "Arizona — no transfer tax on a conveyance", formula: { kind: "no_tax" }, ...NO_TAX_PAYER,
      citation: "Ariz. Const. art. 9, § 24 — the state and its political subdivisions shall not impose any new tax, fee, stamp requirement or other assessment on conveying an interest in real property", url: S.az,
      confidence: "medium", caveats: "The section bars NEW charges; the affidavit of legal value filed with the deed (A.R.S. § 11-1133) is a form, not a tax." }),
    // ── Arkansas ──
    ROW({ key: "us_ar_transfer_tax", line: "transfer_tax", jurisdiction: "US-AR", label: "Arkansas real property transfer tax", formula: PCT(0.33),
      payer: "split", payerConfidence: "medium", payerBasis: "Arkansas Department of Finance and Administration: one-half by the grantor and one-half by the grantee unless they agree otherwise.",
      citation: "Ark. Code § 26-60-105; Arkansas Department of Finance and Administration, Real Property Transfer Tax — $3.30 per $1,000 of actual consideration", url: S.ar,
      confidence: "medium", caveats: "Read through the Department's page as indexed; the statute's rounding of a fraction of $1,000 is not modelled (the estimate is proportional)." }),
    // ── California: San Francisco's own tax replaces the county rate; other cities add theirs ──
    ROW({ key: "us_ca_san_francisco_transfer_review", line: "transfer_tax", jurisdiction: "US-CA-SAN-FRANCISCO", level: "municipality", label: "San Francisco real property transfer tax",
      formula: REVIEW("San Francisco (a city and county) levies its own graduated transfer tax in place of the county rate; its current schedule could not be read directly and the sources disagree on the top tiers — the title or escrow company's figure is needed."),
      citation: "City and County of San Francisco, Assessor-Recorder — transfer tax (Business and Tax Regulations Code, Article 12-C); the page did not render for a direct read", url: S.sf,
      confidence: "low", caveats: "Unverified — needs agent review." }),
    ROW({ key: "us_ca_city_transfer_review", line: "local_transfer_tax", jurisdiction: "US-CA", label: "California city transfer tax",
      formula: REVIEW("Many California cities levy their own transfer tax on top of the county's — Los Angeles (with its Measure ULA tax on higher-priced sales), Oakland, Berkeley and others; no city rate is on file here — the title or escrow company's figure is needed."),
      citation: "Cal. Rev. & Tax. Code § 11911(b) and charter-city ordinances — a city may levy its own documentary transfer tax (the Legislature's page refused this client on 2026-12-04; subdivision (b) was seen only in a search result's text of the statute)", url: S.ca,
      confidence: "low", caveats: "Unverified for any city — needs agent review." }),
    // ── Colorado ──
    ROW({ key: "us_co_documentary_fee", line: "transfer_tax", jurisdiction: "US-CO", label: "Colorado documentary fee",
      formula: { kind: "schedule_by_total", boundary: "through", schedules: [{ upTo: 500, formula: { kind: "no_tax" } }, { upTo: null, formula: PER(100, 0.01) }] },
      payer: "buyer", payerConfidence: "medium", payerBasis: "C.R.S. § 39-13-102: collected by the clerk and recorder from the party recording the deed (the buyer).",
      citation: "C.R.S. § 39-13-102 — one cent for each $100 of consideration or major fraction; none at $500 or less", url: S.co,
      confidence: "high", caveats: "The statute rounds a major fraction of $100; the estimate rounds any fraction up — at most one cent more." }),
    // ── Connecticut ──
    ROW({ key: "us_ct_state_conveyance", line: "transfer_tax", jurisdiction: "US-CT", label: "Connecticut state real estate conveyance tax (residential, graduated)",
      formula: { kind: "marginal_brackets", brackets: [{ upTo: 800_000, pct: 0.75 }, { upTo: 2_500_000, pct: 1.25 }, { upTo: null, pct: 2.25 }] },
      citation: "Connecticut Department of Revenue Services — residential: 0.75% of the consideration up to and including $800,000, 1.25% of the part up to $2,500,000, 2.25% of the part above (from July 1, 2020)", url: S.ctDrs,
      effectiveDate: "2020-07-01", confidence: "high", caveats: "Residential property. Unimproved land and non-residential property are taxed at other rates." }),
    ROW({ key: "us_ct_municipal_conveyance", line: "local_transfer_tax", jurisdiction: "US-CT", label: "Connecticut municipal conveyance tax", formula: PCT(0.25),
      citation: "Connecticut Department of Revenue Services, Special Notice 2011(3) — the municipal real estate conveyance tax is 0.25% of the consideration", url: S.ctSn,
      confidence: "medium", caveats: "Some targeted municipalities may levy a higher municipal rate — confirm with the town clerk." }),
    // ── Delaware ──
    ROW({ key: "us_de_state_rtt", line: "transfer_tax", jurisdiction: "US-DE", label: "Delaware state realty transfer tax", formula: PCT(2.5),
      payer: "split", payerConfidence: "high", payerBasis: "30 Del. C. § 5402: the tax is apportioned equally between the grantor and the grantee.",
      citation: "30 Del. C. § 5402 — 2.5% where the county or municipality levies the full 1.5% local tax (3% where it does not)", url: S.de,
      confidence: "medium", caveats: "3% where the place has not enacted the full 1.5% local tax. A first-time homebuyer's state share is reduced by one-half percent — not applied automatically." }),
    ROW({ key: "us_de_local_rtt_review", line: "local_transfer_tax", jurisdiction: "US-DE", label: "Delaware county / town realty transfer tax",
      formula: REVIEW("Delaware counties and towns levy their own realty transfer tax (up to 1.5% under 30 Del. C. § 5402); this place's rate is not on file — the settlement agent's figure is needed."),
      citation: "30 Del. C. § 5402 — the state rate depends on the local 1.5% tax", url: S.de, confidence: "low", caveats: "Unverified for any county or town — needs agent review." }),
    // ── District of Columbia ──
    ROW({ key: "us_dc_deed_transfer", line: "transfer_tax", jurisdiction: "US-DC", label: "D.C. deed transfer tax",
      formula: { kind: "schedule_by_total", boundary: "below", schedules: [{ upTo: 400_000, formula: PCT(1.1) }, { upTo: null, formula: PCT(1.45) }] },
      payer: "seller", payerConfidence: "high", payerBasis: "D.C. Code § 47-903: the transfer tax is imposed on the transferor.",
      citation: "D.C. Code § 47-903 — 1.1% of the consideration, plus 0.35% except on residential property under $400,000", url: S.dcTr,
      confidence: "high", caveats: "Commercial property pays 1.45% at any price." }),
    ROW({ key: "us_dc_deed_recordation", line: "transfer_surtax", jurisdiction: "US-DC", label: "D.C. deed recordation tax",
      formula: { kind: "schedule_by_total", boundary: "below", schedules: [{ upTo: 400_000, formula: PCT(1.1) }, { upTo: null, formula: PCT(1.45) }] },
      payer: "buyer", payerConfidence: "low", payerBasis: "D.C. Code § 42-1103: the parties are jointly liable; the reviewed regional convention records the buyer as the customary payer (unconfirmed).",
      citation: "D.C. Code § 42-1103 — 1.1% of the consideration, plus 0.35% except on residential property under $400,000", url: S.dcRec,
      confidence: "high", caveats: "Commercial property pays 1.45% at any price." }),
    // ── Georgia ──
    ROW({ key: "us_ga_transfer_tax", line: "transfer_tax", jurisdiction: "US-GA", label: "Georgia real estate transfer tax", formula: PER(100, 0.1),
      payer: "seller", payerConfidence: "high", payerBasis: "Georgia Department of Revenue: the tax is paid by the seller (the grantor).",
      citation: "O.C.G.A. § 48-6-1; Georgia Department of Revenue — $1.00 for the first $1,000 and $0.10 for each additional $100 or fraction", url: S.gaTt,
      confidence: "high", caveats: "On the consideration less any lien or encumbrance that remains." }),
    ROW({ key: "us_ga_intangible_recording", line: "intangible_tax", jurisdiction: "US-GA", label: "Georgia intangible recording tax on the note",
      formula: { kind: "capped", max: 25_000, of: PER(500, 1.5) }, payer: "buyer", payerConfidence: "medium", payerBasis: "Georgia Department of Revenue: the holder of the note pays it and may pass it to the borrower.",
      citation: "Georgia Department of Revenue, Intangible Recording Tax — $1.50 for each $500 or fraction of the note, at most $25,000", url: S.gaInt,
      confidence: "high", caveats: "On each NEW long-term note secured by Georgia real property; a cash purchase owes none." }),
    // ── Hawaii ──
    ROW({ key: "us_hi_conveyance_tax", line: "transfer_tax", jurisdiction: "US-HI", label: "Hawaii conveyance tax",
      formula: { kind: "schedule_by_total", boundary: "below", schedules: [
        { upTo: 600_000, formula: PCT(0.1) }, { upTo: 1_000_000, formula: PCT(0.2) }, { upTo: 2_000_000, formula: PCT(0.3) }, { upTo: 4_000_000, formula: PCT(0.5) },
        { upTo: 6_000_000, formula: PCT(0.7) }, { upTo: 10_000_000, formula: PCT(0.9) }, { upTo: null, formula: PCT(1) }] },
      payer: "seller", payerConfidence: "high", payerBasis: "HRS § 247-4: the conveyance tax is paid by the grantor (the seller).",
      citation: "HRS § 247-2(1) — 10 cents per $100 under $600,000, rising to $1.00 per $100 at $10 million or more, on the whole value", url: S.hi,
      confidence: "high", caveats: "Schedule (1). A condominium or single-family home whose buyer is not eligible for the homeowner's exemption pays schedule (2)'s higher rates (15 cents to $1.25 per $100) — the agent confirms which applies. Read from the Department of Taxation's unofficial compilation current to December 31, 2025." }),
    // ── Idaho ──
    ROW({ key: "us_id_transfer_review", line: "transfer_tax", jurisdiction: "US-ID", label: "Idaho transfer tax", formula: REVIEW(UNCONFIRMED_ABSENCE("Idaho")),
      citation: "Idaho Senate Bill 1400 (2008) — states the Legislature's intent not to impose any form of real estate transfer tax; its enactment was not confirmed", url: S.id,
      confidence: "low", caveats: "Unverified — needs agent review." }),
    // ── Illinois: state + county statewide; Chicago's city and CTA portions ──
    ROW({ key: "us_il_state_rett", line: "transfer_tax", jurisdiction: "US-IL", label: "Illinois state real estate transfer tax", formula: PER(500, 0.5),
      citation: "35 ILCS 200/31-10; Illinois Department of Revenue — 50 cents for each $500 of value or fraction", url: S.il,
      confidence: "high", caveats: "Read through the Department's page as indexed. Home-rule municipalities may add their own tax." }),
    ROW({ key: "us_il_county_rett", line: "transfer_surtax", jurisdiction: "US-IL", label: "Illinois county real estate transfer tax", formula: PER(500, 0.25),
      citation: "55 ILCS 5/5-1031 — a county tax of 25 cents for each $500 of value or fraction (computed with the state tax on form PTAX-203)", url: S.il,
      confidence: "medium", caveats: "Levied by county ordinance — confirm the county levies it." }),
    ROW({ key: "us_il_chicago_city_rett", line: "local_transfer_tax", jurisdiction: "US-IL-CHICAGO", level: "municipality", label: "City of Chicago real property transfer tax (city portion)", formula: PER(500, 3.75),
      payer: "buyer", payerConfidence: "high", payerBasis: "City of Chicago Department of Finance: the city portion is paid by the transferee (the buyer).",
      citation: "City of Chicago Department of Finance, Real Property Transfer Tax — $3.75 per $500 of transfer price or fraction (city portion)", url: S.chi,
      confidence: "high", caveats: "The CTA portion is a separate line." }),
    ROW({ key: "us_il_chicago_cta_rett", line: "local_transfer_surtax", jurisdiction: "US-IL-CHICAGO", level: "municipality", label: "City of Chicago real property transfer tax (CTA portion)", formula: PER(500, 1.5),
      payer: "seller", payerConfidence: "high", payerBasis: "City of Chicago Department of Finance: the CTA portion is paid by the transferor (the seller).",
      citation: "City of Chicago Department of Finance — supplemental CTA portion $1.50 per $500 or fraction, on transfers on or after April 1, 2008", url: S.chi,
      effectiveDate: "2008-04-01", confidence: "high", caveats: "Cook County's 25 cents per $500 is the county line." }),
    // ── Indiana ──
    ROW({ key: "us_in_transfer_review", line: "transfer_tax", jurisdiction: "US-IN", label: "Indiana transfer tax", formula: REVIEW(UNCONFIRMED_ABSENCE("Indiana")),
      citation: "Indiana sales disclosure form instructions (State Form 46021) — a filing fee is paid to the county auditor; no transfer tax is named", url: S.in,
      confidence: "low", caveats: "Unverified — needs agent review. The sales disclosure filing fee is a separate small charge (sources state $10 and $20)." }),
    // ── Iowa ──
    ROW({ key: "us_ia_transfer_tax", line: "transfer_tax", jurisdiction: "US-IA", label: "Iowa real estate transfer tax",
      formula: { kind: "marginal_unit_brackets", unit: 500, brackets: [{ upTo: 500, perUnit: 0 }, { upTo: null, perUnit: 0.8 }] },
      citation: "Iowa Code § 428A.1 — 80 cents for each $500 or fractional part in excess of $500", url: S.ia,
      confidence: "high", caveats: "The statute does not say who pays here; the payer shown is the reviewed regional convention's." }),
    ROW({ key: "us_ia_title_regime", line: "title_regime", jurisdiction: "US-IA", label: "Iowa title coverage", formula: { kind: "title_regime", regime: "state_title_guaranty" },
      citation: "Iowa Code § 515.48(10) — insurers may not write title insurance in Iowa; coverage is issued by the Iowa Finance Authority's Title Guaranty Division", url: S.iaTitle,
      confidence: "high", caveats: "The Title Guaranty certificate's fee replaces an owner's title premium." }),
    // ── Kansas ──
    ROW({ key: "us_ks_transfer_review", line: "transfer_tax", jurisdiction: "US-KS", label: "Kansas transfer tax", formula: REVIEW(UNCONFIRMED_ABSENCE("Kansas")),
      citation: "K.S.A. 79-3102 — the mortgage registration fee, repealed January 1, 2019 (L. 2014, ch. 140, § 22); no transfer-tax statute was found", url: S.ks,
      confidence: "low", caveats: "Unverified — needs agent review. Kansas no longer charges a mortgage registration fee." }),
    // ── Kentucky ──
    ROW({ key: "us_ky_deed_tax", line: "transfer_tax", jurisdiction: "US-KY", label: "Kentucky real estate transfer tax", formula: PER(500, 0.5), ...GRANTOR("KRS 142.050"),
      citation: "KRS 142.050 — 50 cents for each $500 of value or fraction, paid by the grantor", url: S.ky, confidence: "high", caveats: "On the value of the property transferred." }),
    // ── Louisiana ──
    ROW({ key: "us_la_transfer_review", line: "transfer_tax", jurisdiction: "US-LA", label: "Louisiana transfer tax", formula: REVIEW(`${UNCONFIRMED_ABSENCE("Louisiana")} New Orleans charges per act of sale; its current amount was not confirmed.`),
      citation: "Louisiana Revised Statutes — a dated per-act fee schedule for acts of sale in New Orleans (read through the search index); no state transfer-tax statute was found", url: S.la,
      confidence: "low", caveats: "Unverified — needs agent review." }),
    // ── Maine ──
    ROW({ key: "us_me_transfer_tax", line: "transfer_tax", jurisdiction: "US-ME", label: "Maine real estate transfer tax",
      formula: { kind: "marginal_unit_brackets", unit: 500, brackets: [{ upTo: 1_000_000, perUnit: 2.2 }, { upTo: null, perUnit: 6 }] },
      payer: "split", payerConfidence: "high", payerBasis: "36 M.R.S. § 4641-A: imposed one-half on the grantor and one-half on the grantee.",
      citation: "36 M.R.S. § 4641-A — $2.20 for each $500 or fraction; on consideration above $1,000,000 an additional $3.80 for each $500 of the excess (P.L. 2025, c. 388)", url: S.me,
      confidence: "low", caveats: "The date the additional rate above $1,000,000 took effect was not found — confirm before relying on a figure above $1,000,000." }),
    // ── Maryland: state transfer tax; county transfer and recordation taxes ──
    ROW({ key: "us_md_state_transfer", line: "transfer_tax", jurisdiction: "US-MD", label: "Maryland state transfer tax", formula: PCT(0.5),
      citation: "Md. Code, Tax–Property § 13-203 — 0.5% of the consideration (0.25% on a deed to a first-time Maryland homebuyer, paid by the seller)", url: S.md,
      confidence: "high", caveats: "First-time Maryland homebuyer: 0.25%, paid entirely by the seller — not applied automatically." }),
    ROW({ key: "us_md_county_transfer_review", line: "local_transfer_tax", jurisdiction: "US-MD", label: "Maryland county transfer tax",
      formula: REVIEW("Maryland counties set their own transfer tax (Baltimore County 1.5%; Howard 1.25%; Frederick none). This county's rate is not on file — enter the county, or the settlement agent's figure is needed."),
      citation: "Baltimore County Office of Budget and Finance, Deed Transfer and Recordation — county transfer tax 1.5% of the consideration (each county sets its own)", url: S.mdBaltCo,
      confidence: "low", caveats: "Baltimore County and Baltimore City share a name the estimate cannot tell apart, so neither has its own row." }),
    ROW({ key: "us_md_county_recordation_review", line: "local_transfer_surtax", jurisdiction: "US-MD", label: "Maryland county recordation tax",
      formula: REVIEW("Maryland counties set their own recordation tax per $500 (Baltimore County $2.50; Howard $2.50; Frederick $7.00). This county's rate is not on file — enter the county, or the settlement agent's figure is needed."),
      citation: "Baltimore County Office of Budget and Finance — recordation $2.50 each $500 or fraction of the consideration (each county sets its own)", url: S.mdBaltCo,
      confidence: "low", caveats: "Unverified for this county — needs agent review." }),
    ROW({ key: "us_md_howard_transfer", line: "local_transfer_tax", jurisdiction: "US-MD-HOWARD", level: "county", label: "Howard County transfer tax", formula: PCT(1.25),
      citation: "Howard County Circuit Court, Land Records — county transfer tax 1.25% of the consideration", url: S.mdHoward,
      confidence: "low", caveats: "Read through the search index — the court's page refused a direct read; confirm with the clerk." }),
    ROW({ key: "us_md_howard_recordation", line: "local_transfer_surtax", jurisdiction: "US-MD-HOWARD", level: "county", label: "Howard County recordation tax", formula: PER(500, 2.5),
      citation: "Howard County Circuit Court, Land Records — recordation tax $2.50 per $500 or fractional part of the consideration", url: S.mdHoward,
      confidence: "low", caveats: "Read through the search index — the court's page refused a direct read; confirm with the clerk." }),
    ROW({ key: "us_md_frederick_transfer", line: "local_transfer_tax", jurisdiction: "US-MD-FREDERICK", level: "county", label: "Frederick County — no county transfer tax", formula: { kind: "no_tax" }, ...NO_TAX_PAYER,
      citation: "Frederick County Circuit Court, Recording Fees — Frederick County does not impose a county transfer tax", url: S.mdFrederick,
      confidence: "low", caveats: "Read through the search index — the court's page refused a direct read." }),
    ROW({ key: "us_md_frederick_recordation", line: "local_transfer_surtax", jurisdiction: "US-MD-FREDERICK", level: "county", label: "Frederick County recordation tax", formula: PER(500, 7),
      citation: "Frederick County Circuit Court, Recording Fees — recordation tax $7.00 for every $500 of consideration", url: S.mdFrederick,
      confidence: "low", caveats: "Read through the search index — the court's page refused a direct read; confirm with the clerk." }),
    // ── Massachusetts ──
    ROW({ key: "us_ma_deeds_excise", line: "transfer_tax", jurisdiction: "US-MA", label: "Massachusetts deeds excise", formula: PER(500, 2.28),
      payer: "seller", payerConfidence: "medium", payerBasis: "M.G.L. c. 64D § 1: the excise is on the grantor's deed; the seller customarily pays it.",
      citation: "M.G.L. c. 64D § 1 — $2.00 for each $500 or fraction, with the 14% surtax: $2.28 per $500", url: S.ma,
      confidence: "medium", caveats: "The surtax figure ($2.28) was read through the Department of Revenue's page as indexed; the statute's base is $2.00." }),
    ROW({ key: "us_ma_barnstable_deeds_excise", line: "transfer_tax", jurisdiction: "US-MA-BARNSTABLE", level: "county", label: "Massachusetts deeds excise (Barnstable County)", formula: PER(500, 1.71),
      payer: "seller", payerConfidence: "medium", payerBasis: "M.G.L. c. 64D § 1: the excise is on the grantor's deed; the seller customarily pays it.",
      citation: "M.G.L. c. 64D § 1 — $1.50 for each $500 in Barnstable County, with the 14% surtax: $1.71 per $500", url: S.ma,
      confidence: "medium", caveats: "Barnstable County's own deeds excise is a separate line." }),
    ROW({ key: "us_ma_barnstable_county_excise_review", line: "local_transfer_surtax", jurisdiction: "US-MA-BARNSTABLE", level: "county", label: "Barnstable County deeds excise",
      formula: REVIEW("Barnstable County levies its own deeds excise in addition to the state's; its rate is not on file — the settlement agent's figure is needed."),
      citation: "M.G.L. c. 64D § 1 — the reduced state rate applies in Barnstable County because the county levies its own excise", url: S.ma,
      confidence: "low", caveats: "Unverified — needs agent review." }),
    // ── Michigan: state tax + county tax (Wayne County may levy more) ──
    ROW({ key: "us_mi_state_rett", line: "transfer_tax", jurisdiction: "US-MI", label: "Michigan state real estate transfer tax", formula: PER(500, 3.75), ...GRANTOR("MCL 207.523"),
      citation: "MCL 207.525(1) — $3.75 for each $500 or fraction of the total value (from January 1, 1995)", url: S.miState,
      confidence: "high", caveats: "The act's exemptions (MCL 207.526) are not applied automatically." }),
    ROW({ key: "us_mi_county_rett", line: "local_transfer_tax", jurisdiction: "US-MI", label: "Michigan county real estate transfer tax", formula: PER(500, 0.55),
      citation: "MCL 207.504 — 55 cents for each $500 or fraction in a county under 2,000,000 people", url: S.miCounty,
      confidence: "high", caveats: "A county of 2,000,000 or more (Wayne) may levy up to 75 cents — its own row." }),
    ROW({ key: "us_mi_wayne_county_rett_review", line: "local_transfer_tax", jurisdiction: "US-MI-WAYNE", level: "county", label: "Wayne County real estate transfer tax",
      formula: REVIEW("MCL 207.504 lets a county of 2,000,000 or more set its rate up to 75 cents per $500; Wayne County's adopted rate is not on file — the title company's figure is needed."),
      citation: "MCL 207.504 — not more than 75 cents per $500 as authorized by the county board in a county of 2,000,000 or more", url: S.miCounty,
      confidence: "low", caveats: "Unverified — needs agent review." }),
    // ── Minnesota ──
    ROW({ key: "us_mn_deed_tax", line: "transfer_tax", jurisdiction: "US-MN", label: "Minnesota deed tax", formula: PCT(0.33),
      citation: "Minn. Stat. § 287.21 — .0033 of the net consideration", url: S.mnDeed,
      confidence: "high", caveats: "Hennepin and Ramsey counties may add a small county deed tax (the reviewed regional convention records 0.34% there) — not included." }),
    ROW({ key: "us_mn_mortgage_registry", line: "intangible_tax", jurisdiction: "US-MN", label: "Minnesota mortgage registry tax", formula: PCT(0.23),
      payer: "buyer", payerConfidence: "high", payerBasis: "Minn. Stat. § 287.035: paid by the mortgagor (the borrower).",
      citation: "Minn. Stat. § 287.035 — .0023 of the debt secured", url: S.mnMrt, confidence: "high", caveats: "On each NEW mortgage; a cash purchase owes none." }),
    // ── Mississippi ──
    ROW({ key: "us_ms_transfer_review", line: "transfer_tax", jurisdiction: "US-MS", label: "Mississippi transfer tax", formula: REVIEW(UNCONFIRMED_ABSENCE("Mississippi")),
      citation: "Mississippi Secretary of State, rules for electronic recording in the chancery clerks' offices — recording fees only; no transfer-tax statute was found", url: S.ms,
      confidence: "low", caveats: "Unverified — needs agent review." }),
    // ── Missouri ──
    ROW({ key: "us_mo_no_transfer_tax", line: "transfer_tax", jurisdiction: "US-MO", label: "Missouri — no transfer tax on a conveyance", formula: { kind: "no_tax" }, ...NO_TAX_PAYER,
      citation: "Mo. Const. art. X, § 25 (adopted November 2, 2010) — the state, counties and other political subdivisions may not impose any new tax on the sale or transfer of homes or any other real estate", url: S.mo,
      effectiveDate: "2010-12-02", confidence: "medium", caveats: "The section bars NEW taxes; no tax in force before it was found." }),
    // ── Montana ──
    ROW({ key: "us_mt_no_transfer_tax", line: "transfer_tax", jurisdiction: "US-MT", label: "Montana — no transfer tax on a conveyance", formula: { kind: "no_tax" }, ...NO_TAX_PAYER,
      citation: "Mont. Const. art. VIII, § 17 (Initiative 105, 2010) — the state or any local government unit may not impose any tax on the sale or transfer of real property", url: S.mt,
      confidence: "high", caveats: "Recording, title and settlement charges still apply." }),
    // ── Nebraska ──
    ROW({ key: "us_ne_doc_stamp", line: "transfer_tax", jurisdiction: "US-NE", label: "Nebraska documentary stamp tax", formula: PER(1000, 3.32), ...GRANTOR("Neb. Rev. Stat. § 76-901"),
      citation: "Neb. Rev. Stat. § 76-901 — $3.32 for each $1,000 of value or fraction, before January 1, 2032", url: S.ne,
      effectiveUntil: "2032-01-01", confidence: "high", caveats: "The rate falls to $2.32 per $1,000 on January 1, 2032 — the next row." }),
    ROW({ key: "us_ne_doc_stamp_2032", line: "transfer_tax", jurisdiction: "US-NE", label: "Nebraska documentary stamp tax (from 2032)", formula: PER(1000, 2.32), ...GRANTOR("Neb. Rev. Stat. § 76-901"),
      citation: "Neb. Rev. Stat. § 76-901 — $2.32 for each $1,000 of value or fraction, on and after January 1, 2032", url: S.ne,
      effectiveDate: "2032-01-01", confidence: "high", caveats: "Scheduled by the statute ahead of its effective date." }),
    // ── Nevada ──
    ROW({ key: "us_nv_rptt", line: "transfer_tax", jurisdiction: "US-NV", label: "Nevada real property transfer tax (counties under 700,000)", formula: PER(500, 1.95),
      citation: "NRS 375.020 and 375.023 — $0.65 for each $500 or fraction in a county under 700,000, plus $1.30 for each $500: $1.95 per $500", url: S.nv,
      confidence: "low", caveats: "Chapter 375 lets a smaller county add to the rate; Washoe County's adopted rate was not confirmed. Buyer and seller are jointly liable." }),
    ROW({ key: "us_nv_clark_rptt", line: "transfer_tax", jurisdiction: "US-NV-CLARK", level: "county", label: "Nevada real property transfer tax (Clark County)", formula: PER(500, 2.55),
      citation: "NRS 375.020 and 375.023 — $1.25 for each $500 or fraction in a county of 700,000 or more, plus $1.30 for each $500: $2.55 per $500", url: S.nv,
      confidence: "high", caveats: "Buyer and seller are jointly liable; the contract sets who pays." }),
    // ── New Hampshire ──
    ROW({ key: "us_nh_transfer_tax", line: "transfer_tax", jurisdiction: "US-NH", label: "New Hampshire real estate transfer tax", formula: PER(100, 1.5),
      payer: "split", payerConfidence: "high", payerBasis: "N.H. Department of Revenue Administration: $.75 per $100 is paid by the buyer and $.75 per $100 by the seller.",
      citation: "RSA 78-B:1; N.H. Department of Revenue Administration — $.75 per $100 (or fraction) on each of the buyer and the seller: $1.50 per $100 in all", url: S.nh,
      confidence: "high", caveats: "A $20 minimum applies to each party." }),
    // ── New Jersey ──
    ROW({ key: "us_nj_realty_transfer_fee", line: "transfer_tax", jurisdiction: "US-NJ", label: "New Jersey realty transfer fee",
      formula: { kind: "schedule_by_total", boundary: "through", schedules: [
        { upTo: 350_000, formula: { kind: "marginal_unit_brackets", unit: 500, brackets: [{ upTo: 150_000, perUnit: 2 }, { upTo: 200_000, perUnit: 3.35 }, { upTo: null, perUnit: 3.9 }] } },
        { upTo: null, formula: { kind: "marginal_unit_brackets", unit: 500, brackets: [{ upTo: 150_000, perUnit: 2.9 }, { upTo: 200_000, perUnit: 4.25 }, { upTo: 550_000, perUnit: 4.8 }, { upTo: 850_000, perUnit: 5.3 }, { upTo: 1_000_000, perUnit: 5.8 }, { upTo: null, perUnit: 6.05 }] } }] },
      payer: "seller", payerConfidence: "high", payerBasis: "New Jersey Division of Taxation: the seller (grantor) is responsible for the realty transfer fee.",
      citation: "New Jersey Division of Taxation, Realty Transfer Fee — the standard schedule per $500 by bracket, and a higher schedule when the consideration is over $350,000", url: S.njRtf,
      confidence: "high", caveats: "Senior, disabled and low-income sellers may qualify for a reduced schedule — not applied automatically." }),
    ROW({ key: "us_nj_graduated_percent_fee", line: "transfer_surtax", jurisdiction: "US-NJ", label: "New Jersey graduated percent fee (over $1 million)",
      formula: { kind: "schedule_by_total", boundary: "through", schedules: [
        { upTo: 1_000_000, formula: { kind: "no_tax" } }, { upTo: 2_000_000, formula: PCT(1) }, { upTo: 2_500_000, formula: PCT(2) }, { upTo: 3_000_000, formula: PCT(2.5) },
        { upTo: 3_500_000, formula: PCT(3) }, { upTo: null, formula: PCT(3.5) }] },
      payer: "seller", payerConfidence: "high", payerBasis: "New Jersey Division of Taxation (July 2, 2025): the fee is now legally imposed on the grantor instead of the grantee.",
      citation: "P.L. 2025, c. 69; New Jersey Division of Taxation memorandum of July 2, 2025 — on the total consideration: 1% over $1,000,000 to $2,000,000; 2% to $2,500,000; 2.5% to $3,000,000; 3% to $3,500,000; 3.5% above", url: S.njGpf,
      effectiveDate: "2025-07-10", confidence: "high", caveats: "Replaced the buyer's 1% fee on transfers over $1 million, for deeds recorded on or after July 10, 2025. Which property classes it reaches is set by the statute — the memorandum read does not list them." }),
    // ── New Mexico ──
    ROW({ key: "us_nm_transfer_review", line: "transfer_tax", jurisdiction: "US-NM", label: "New Mexico transfer tax", formula: REVIEW(UNCONFIRMED_ABSENCE("New Mexico")),
      citation: "New Mexico Senate Bill 296 (1998), a proposed Recordation Tax Act — not enacted law; no transfer-tax statute was found", url: S.nm,
      confidence: "low", caveats: "Unverified — needs agent review." }),
    ROW({ key: "us_nm_title_regime", line: "title_regime", jurisdiction: "US-NM", label: "New Mexico title rates", formula: { kind: "title_regime", regime: "promulgated" },
      citation: "13.14.18 NMAC — the Superintendent of Insurance promulgates title insurance forms and their rates", url: S.nmTitle,
      confidence: "medium", caveats: "The basic premium brackets (Appendix A) were not read, so no premium is computed here." }),
    // ── New York: state mansion tax; New York City's state additional, supplemental mansion and RPTT ──
    ROW({ key: "us_ny_mansion_tax", line: "transfer_surtax", jurisdiction: "US-NY", label: "New York mansion tax (buyer, residences of $1 million or more)",
      formula: { kind: "schedule_by_total", boundary: "below", schedules: [{ upTo: 1_000_000, formula: { kind: "no_tax" } }, { upTo: null, formula: PCT(1) }] },
      payer: "buyer", payerConfidence: "high", payerBasis: "New York State Department of Taxation and Finance: the additional tax is paid by the grantee (the buyer).",
      propertyTypesExempt: ["vacant_land"], exemptWords: "vacant land is not a residence",
      citation: "N.Y. Tax Law § 1402-a; Department of Taxation and Finance — 1% of the consideration on a residence of $1 million or more", url: S.ny,
      confidence: "high", caveats: "Residential real property only (a one-to-three-family house, a condominium or a cooperative unit)." }),
    ROW({ key: "us_ny_nyc_state_transfer", line: "transfer_tax", jurisdiction: "US-NY-NEW-YORK", level: "municipality", label: "New York State transfer tax (New York City)",
      formula: { kind: "schedule_by_total", boundary: "below", schedules: [{ upTo: 3_000_000, formula: PER(500, 2) }, { upTo: null, formula: PER(500, 3.25) }] }, ...GRANTOR("The Department of Taxation and Finance (Tax Law article 31)"),
      citation: "N.Y. Tax Law § 1402; Department of Taxation and Finance — $2 for each $500 or fraction; in a city of one million or more an additional $1.25 for each $500 on residential property of $3 million or more", url: S.ny,
      confidence: "high", caveats: "Residential property; other property types follow other thresholds — not applied." }),
    ROW({ key: "us_ny_nyc_mansion_tax", line: "transfer_surtax", jurisdiction: "US-NY-NEW-YORK", level: "municipality", label: "New York mansion tax (New York City)",
      formula: { kind: "schedule_by_total", boundary: "below", schedules: [
        { upTo: 1_000_000, formula: { kind: "no_tax" } }, { upTo: 2_000_000, formula: PCT(1) },
        { upTo: null, formula: REVIEW("In New York City the buyer's tax on a residence of $2 million or more is graduated (the supplemental tax); the schedule in form TP-584-NYC was not read — the title company's figure is needed.") }] },
      payer: "buyer", payerConfidence: "high", payerBasis: "New York State Department of Taxation and Finance: the additional tax is paid by the grantee (the buyer).",
      propertyTypesExempt: ["vacant_land"], exemptWords: "vacant land is not a residence",
      citation: "N.Y. Tax Law § 1402-a; Department of Taxation and Finance — 1% on a residence of $1 million or more; in a city of one million or more a supplemental tax applies from $2 million", url: S.ny,
      confidence: "high", caveats: "Residential real property only." }),
    ROW({ key: "us_ny_nyc_rptt", line: "local_transfer_tax", jurisdiction: "US-NY-NEW-YORK", level: "municipality", label: "New York City real property transfer tax (residential)",
      formula: { kind: "schedule_by_total", boundary: "through", schedules: [{ upTo: 500_000, formula: PCT(1) }, { upTo: null, formula: PCT(1.425) }] },
      payer: "seller", payerConfidence: "low", payerBasis: "The reviewed regional convention records the seller (grantor) as the payer; the Department of Finance page read does not state it.",
      citation: "NYC Department of Finance, Real Property Transfer Tax — residential one-to-three-family, condominium or cooperative: 1% at $500,000 or less, 1.425% above", url: S.nyc,
      confidence: "high", caveats: "Residential rates; commercial property pays higher rates — not applied." }),
    ROW({ key: "us_ny_mortgage_recording_review", line: "intangible_tax", jurisdiction: "US-NY", label: "New York mortgage recording tax",
      formula: REVIEW("New York's mortgage recording tax (Tax Law § 253) varies by county and loan size; its rates were not read — the lender's Loan Estimate or the title company's figure is needed."),
      citation: "New York State Department of Taxation and Finance — mortgage recording tax (the rate pages did not load for a direct read)", url: S.ny,
      confidence: "low", caveats: "Unverified — needs agent review." }),
    // ── North Carolina ──
    ROW({ key: "us_nc_excise_tax", line: "transfer_tax", jurisdiction: "US-NC", label: "North Carolina excise tax on conveyances", formula: PER(500, 1),
      citation: "N.C. Gen. Stat. § 105-228.30 — $1 on each $500 or fractional part of the consideration or value", url: S.nc,
      confidence: "high", caveats: "A few counties levy an additional local land-transfer tax by local act — not included." }),
    // ── North Dakota ──
    ROW({ key: "us_nd_no_transfer_tax", line: "transfer_tax", jurisdiction: "US-ND", label: "North Dakota — no transfer or mortgage tax", formula: { kind: "no_tax" }, ...NO_TAX_PAYER,
      citation: "N.D. Const. art. X, § 27 — the state and any county, township, city or other political subdivision may not impose any mortgage taxes or any sales or transfer taxes on the mortgage or transfer of real property", url: S.nd,
      confidence: "high", caveats: "Recording, title and settlement charges still apply." }),
    // ── Ohio ──
    ROW({ key: "us_oh_conveyance_fee", line: "transfer_tax", jurisdiction: "US-OH", label: "Ohio real property conveyance fee (state)", formula: PER(100, 0.1),
      citation: "ORC 319.54(G)(3) — $1, or 10 cents for each $100 or fraction, whichever is greater", url: S.ohState,
      confidence: "high", caveats: "The county's permissive fee is a separate line." }),
    ROW({ key: "us_oh_county_permissive_review", line: "local_transfer_tax", jurisdiction: "US-OH", label: "Ohio county permissive conveyance fee",
      formula: REVIEW("Each Ohio county may levy a permissive real property transfer tax of up to 30 cents per $100 (ORC 322.02), on the grantor; this county's adopted rate is not on file — the title company's figure is needed."),
      citation: "ORC 322.02 — a county may levy a real property transfer tax of not more than 30 cents per $100, levied on the grantor", url: S.ohCounty,
      confidence: "low", caveats: "Unverified for any county — needs agent review." }),
    // ── Oklahoma ──
    ROW({ key: "us_ok_doc_stamps", line: "transfer_tax", jurisdiction: "US-OK", label: "Oklahoma documentary stamp tax", formula: PER(500, 0.75),
      citation: "68 O.S. § 3201; Oklahoma Tax Commission, Documentary Stamps quick reference guide — 75 cents for each $500 or fraction", url: S.ok,
      confidence: "high", caveats: "The guide read is the Commission's 2021 edition." }),
    // ── Oregon ──
    ROW({ key: "us_or_no_state_transfer_tax", line: "transfer_tax", jurisdiction: "US-OR", label: "Oregon — no state transfer tax", formula: { kind: "no_tax" }, ...NO_TAX_PAYER,
      citation: "ORS 306.815 (2025 edition) — a local government may not impose a real estate transfer tax unless it was in effect on March 31, 1997; no state transfer-tax statute was found", url: S.or,
      confidence: "medium", caveats: "Washington County's transfer tax predates 1997 and is a separate line." }),
    ROW({ key: "us_or_no_local_transfer_tax", line: "local_transfer_tax", jurisdiction: "US-OR", label: "Oregon — no local transfer tax", formula: { kind: "no_tax" }, ...NO_TAX_PAYER,
      citation: "ORS 306.815 — no local real estate transfer tax unless in effect on March 31, 1997", url: S.or,
      confidence: "medium", caveats: "Washington County is the exception (its own row)." }),
    ROW({ key: "us_or_washington_county_review", line: "local_transfer_tax", jurisdiction: "US-OR-WASHINGTON", level: "county", label: "Washington County (Oregon) transfer tax",
      formula: REVIEW("Washington County's transfer tax was in effect before March 31, 1997 and survives ORS 306.815; its rate was not read — the title company's figure is needed."),
      citation: "ORS 306.815 — the grandfather date", url: S.or, confidence: "low", caveats: "Unverified — needs agent review." }),
    // ── Rhode Island ──
    ROW({ key: "us_ri_conveyance_tax", line: "transfer_tax", jurisdiction: "US-RI", label: "Rhode Island real estate conveyance tax",
      formula: { kind: "marginal_unit_brackets", unit: 500, brackets: [{ upTo: 800_000, perUnit: 3.75 }, { upTo: null, perUnit: 7.5 }] },
      payer: "seller", payerConfidence: "medium", payerBasis: "R.I. Gen. Laws § 44-25-1: paid by the grantor unless the parties agree otherwise.",
      citation: "R.I. Gen. Laws § 44-25-1 — $3.75 for each $500 or fraction (from October 1, 2025, P.L. 2025 ch. 278), plus $3.75 for each $500 of residential consideration above $800,000", url: S.ri,
      effectiveDate: "2025-10-01", confidence: "low", caveats: "The $800,000 threshold is adjusted for inflation from 2026 and the adjusted figure was not found; the additional rate is for residential property only." }),
    // ── South Carolina ──
    ROW({ key: "us_sc_deed_recording_fee", line: "transfer_tax", jurisdiction: "US-SC", label: "South Carolina deed recording fee", formula: PER(500, 1.85),
      citation: "South Carolina Department of Revenue, Deed Recording Fee — $1.85 for each $500 or fraction ($1.30 state + $0.55 county)", url: S.sc,
      confidence: "high", caveats: "On the realty's value." }),
    // ── South Dakota ──
    ROW({ key: "us_sd_transfer_fee", line: "transfer_tax", jurisdiction: "US-SD", label: "South Dakota real estate transfer fee", formula: PER(500, 0.5), ...GRANTOR("SDCL 43-4-21"),
      citation: "SDCL 43-4-21 — 50 cents for each $500 of value or fraction, paid by the grantor", url: S.sd, confidence: "high", caveats: "On the value of the interest conveyed." }),
    // ── Tennessee ──
    ROW({ key: "us_tn_transfer_tax", line: "transfer_tax", jurisdiction: "US-TN", label: "Tennessee realty transfer tax", formula: PER(100, 0.37),
      citation: "Tennessee Department of Revenue, Recordation Taxes — transfer tax 37 cents per $100 of consideration", url: S.tn,
      confidence: "high", caveats: "The statute does not set a payer here; the payer shown is the reviewed regional convention's." }),
    ROW({ key: "us_tn_mortgage_tax", line: "intangible_tax", jurisdiction: "US-TN", label: "Tennessee mortgage tax",
      formula: { kind: "marginal_unit_brackets", unit: 100, brackets: [{ upTo: 2000, perUnit: 0 }, { upTo: null, perUnit: 0.115 }] },
      payer: "buyer", payerConfidence: "medium", payerBasis: "A tax on the borrower's recorded debt; the reviewed regional convention records the buyer as payer.",
      citation: "Tennessee Department of Revenue, Recordation Taxes — mortgage tax 11.5 cents per $100 of indebtedness, the first $2,000 exempt", url: S.tn,
      confidence: "high", caveats: "On each NEW loan; a cash purchase owes none." }),
    // ── Utah ──
    ROW({ key: "us_ut_no_transfer_tax", line: "transfer_tax", jurisdiction: "US-UT", label: "Utah — no transfer tax on a conveyance", formula: { kind: "no_tax" }, ...NO_TAX_PAYER,
      citation: "Utah Legislature, Tax Restructuring and Equalization Task Force (2019) — Utah is one of 12 states that does not charge a real estate transfer tax", url: S.ut,
      confidence: "low", caveats: "A legislative staff statement, not a statute — confirm with the title company." }),
    // ── Vermont ──
    ROW({ key: "us_vt_property_transfer_tax", line: "transfer_tax", jurisdiction: "US-VT", label: "Vermont property transfer tax (principal residence)",
      formula: { kind: "marginal_brackets", brackets: [{ upTo: 200_000, pct: 0.5 }, { upTo: null, pct: 1.47 }] },
      citation: "32 V.S.A. § 9602; Vermont Department of Taxes — a principal residence: 0.5% of the first $200,000, then 1.25% plus the 0.22% clean water surcharge (1.47%)", url: S.vt,
      alsoRead: [{ citation: "Vermont Department of Taxes, Property Transfer Tax", url: S.vtDot }],
      confidence: "low", caveats: "For a home the buyer will occupy as a principal residence. Other purchases pay 1.47%, and a residence that will not be a principal residence pays 3.40% plus the surcharge — the agent confirms which applies. The payer is not set here (the regional convention's, labelled)." }),
    // ── Virginia ──
    ROW({ key: "us_va_grantor_tax", line: "transfer_tax", jurisdiction: "US-VA", label: "Virginia grantor tax", formula: PER(500, 0.5), ...GRANTOR("Va. Code § 58.1-802"),
      citation: "Va. Code § 58.1-802 — 50 cents for each $500 or fraction, paid by the grantor", url: S.va802,
      confidence: "high", caveats: "Northern Virginia and Hampton Roads add a regional congestion relief fee — not included." }),
    ROW({ key: "us_va_state_recordation", line: "transfer_surtax", jurisdiction: "US-VA", label: "Virginia state recordation tax on the deed", formula: PER(100, 0.25),
      payer: "buyer", payerConfidence: "low", payerBasis: "The statute does not assign it; the reviewed regional convention records the buyer as the customary payer (unconfirmed).",
      citation: "Va. Code § 58.1-801 — 25 cents on each $100 or fraction of the consideration or value", url: S.va801,
      confidence: "high", caveats: "On the deed. The locality's one-third is the local line." }),
    ROW({ key: "us_va_local_recordation", line: "local_transfer_tax", jurisdiction: "US-VA", label: "Virginia city / county recordation tax on the deed",
      formula: { kind: "share_of", numerator: 1, denominator: 3, of: PER(100, 0.25) },
      payer: "buyer", payerConfidence: "low", payerBasis: "Follows the state recordation tax; the reviewed regional convention records the buyer as the customary payer (unconfirmed).",
      citation: "Va. Code § 58.1-814 — a city or county may impose a recordation tax equal to one-third of the state recordation tax", url: S.va814,
      confidence: "medium", caveats: "Where the locality levies it — confirm." }),
    ROW({ key: "us_va_deed_of_trust", line: "intangible_tax", jurisdiction: "US-VA", label: "Virginia recordation tax on the deed of trust (state and local)",
      formula: { kind: "sum", parts: [PER(100, 0.25), { kind: "share_of", numerator: 1, denominator: 3, of: PER(100, 0.25) }] },
      payer: "buyer", payerConfidence: "medium", payerBasis: "A tax on the borrower's recorded deed of trust; the reviewed regional convention records the buyer as payer.",
      citation: "Va. Code § 58.1-803 — 25 cents on each $100 or fraction of the obligation; Va. Code § 58.1-814 — the locality's one-third", url: S.va803,
      alsoRead: [{ citation: "Va. Code § 58.1-814", url: S.va814 }],
      confidence: "medium", caveats: "On each NEW loan. The locality's share applies where it is levied; any reduced rate § 58.1-803 sets for a larger obligation is not modelled." }),
    // ── West Virginia ──
    ROW({ key: "us_wv_excise_tax", line: "transfer_tax", jurisdiction: "US-WV", label: "West Virginia excise tax on the privilege of transferring real property", formula: PER(500, 1.65), ...GRANTOR("W. Va. Code § 11-22-2"),
      citation: "W. Va. Code § 11-22-2 — $1.10 state plus $0.55 county for each $500 or fraction: $1.65, paid by the grantor", url: S.wv,
      confidence: "high", caveats: "On the consideration or value of the property transferred." }),
    // ── Wisconsin ──
    ROW({ key: "us_wi_transfer_fee", line: "transfer_tax", jurisdiction: "US-WI", label: "Wisconsin real estate transfer fee", formula: PER(100, 0.3), ...GRANTOR("Wis. Stat. § 77.22(1)"),
      citation: "Wis. Stat. § 77.22(1) — 30 cents for each $100 of value or fraction, imposed on the grantor", url: S.wi,
      confidence: "high", caveats: "Read through the statute's index entry; the Legislature's page refused a direct read." }),
    // ── Wyoming ──
    ROW({ key: "us_wy_no_transfer_tax", line: "transfer_tax", jurisdiction: "US-WY", label: "Wyoming — no transfer tax on a conveyance", formula: { kind: "no_tax" }, ...NO_TAX_PAYER,
      citation: "Wyoming Legislative Service Office memorandum (2026) — estimates what a real estate transfer tax would raise if imposed, i.e. none is in force", url: S.wy,
      confidence: "low", caveats: "A legislative staff memorandum, not a statute — confirm with the title company." }),
    // ── Title-rate regimes the rows above already cite ──
    ROW({ key: "us_tx_title_regime", line: "title_regime", jurisdiction: "US-TX", label: "Texas title rates", formula: { kind: "title_regime", regime: "promulgated" },
      citation: "Texas Department of Insurance — basic premium rates promulgated for every title insurer", url: SRC.txTdi, confidence: "high", caveats: "The premium itself is the owner's title premium row." }),
    ROW({ key: "us_fl_title_regime", line: "title_regime", jurisdiction: "US-FL", label: "Florida title rates", formula: { kind: "title_regime", regime: "promulgated" },
      citation: "Fla. Admin. Code R. 69O-186.003 — premium rates promulgated by the Office of Insurance Regulation", url: SRC.flTitle, confidence: "high", caveats: "The premium itself is the owner's title premium row." }),
  ]
}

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
  // ── THE OTHER STATES AND D.C. (follow-up round, 2026-12-04) — see STATE_RULE_ROWS below. ──────────────────────────────────────
  ...STATE_RULE_ROWS(),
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

/**
 * A rule row older than this (days between its read date and the estimate date) is STALE: the estimate does not give a
 * confident number from it — the line drops to low confidence with "Refresh needed", and the side is NEEDS_AGENT_REVIEW
 * (owner, 2026-12-07, G159-06: "stale fee tables trigger refresh rather than false certainty"). A POLICY, not a rate: one
 * year, because state and county rates change at most yearly by statute or ordinance and every row here names its read date.
 */
export const RULE_TABLE_REFRESH_DAYS = 365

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
    case "schedule_by_total": {
      const pick = scheduleFor(f, amount)
      return pick ? applyClosingCostFormula(pick, amount) : null
    }
    case "marginal_unit_brackets": {
      let lower = 0, sum = 0
      for (const b of f.brackets) {
        const top = b.upTo == null ? amount : Math.min(amount, b.upTo)
        if (top > lower) sum += Math.ceil((top - lower) / f.unit) * b.perUnit
        if (b.upTo == null || amount <= b.upTo) break
        lower = b.upTo
      }
      return cents(sum)
    }
    case "share_of": {
      const whole = applyClosingCostFormula(f.of, amount)
      return whole == null || !(f.denominator > 0) ? null : cents((whole * f.numerator) / f.denominator)
    }
    case "capped": {
      const v = applyClosingCostFormula(f.of, amount)
      return v == null ? null : cents(Math.min(f.max, v))
    }
    case "sum": {
      let total = 0
      for (const p of f.parts) {
        const v = applyClosingCostFormula(p, amount)
        if (v == null) return null
        total += v
      }
      return cents(total)
    }
    // needs_review / title_regime / per_page / proration_convention / payer_custom price nothing here.
    default: return null
  }
}

/** PURE. The one formula of a whole-price schedule that covers `amount`, or null. */
function scheduleFor(f: Extract<ClosingCostFormula, { kind: "schedule_by_total" }>, amount: number): ClosingCostFormula | null {
  const hit = f.schedules.find((s) => s.upTo == null || (f.boundary === "below" ? amount < s.upTo : amount <= s.upTo))
  return hit ? hit.formula : null
}

/**
 * PURE. Why a formula is UNAVAILABLE at this amount — the needs-review reason it carries (directly, or as the part of a schedule /
 * share / cap / sum that this amount reaches) — or null when the formula is verified at this amount. The estimate prints the reason
 * as the line's badge; it never prices around it.
 */
export function closingCostReviewReason(f: ClosingCostFormula, amount: number): string | null {
  switch (f.kind) {
    case "needs_review": return f.reason
    case "schedule_by_total": { const pick = scheduleFor(f, amount); return pick ? closingCostReviewReason(pick, amount) : null }
    case "share_of": case "capped": return closingCostReviewReason(f.of, amount)
    case "sum": { for (const p of f.parts) { const r = closingCostReviewReason(p, amount); if (r) return r } return null }
    default: return null
  }
}

/** The words for a title-rate regime. */
export const TITLE_REGIME_WORDS: Record<TitleRegime, string> = {
  promulgated: "premiums are promulgated by the state — the same at every title company",
  filed: "each insurer files its own rates with the state",
  rating_bureau: "rates are filed by a rating bureau for its member insurers",
  competitive: "rates are competitive — quotes differ by company",
  state_title_guaranty: "private title insurance is barred; the state's title guaranty program issues the coverage",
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
