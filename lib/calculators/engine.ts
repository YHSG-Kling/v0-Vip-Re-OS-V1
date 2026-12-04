// lib/calculators/engine.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE ONE CALCULATOR MATH ENGINE (wave 156, lane 156H — owner: "the calculators would be a great lead magnet or added
// asset to the website"). A calculator is an ARTIFACT (like a guide, a flyer or a video), never a channel.
//
// PURE, DETERMINISTIC, NO I/O. The same function runs in the browser (the public calculator on the tenant website, a landing
// page, a QR scan — one route, one component), on the server (the recorded calculation, the opt-in recompute), and behind the
// signed-in seller net sheet. Same inputs → byte-identical result.
//
// THE RULES IT ENFORCES (directive 156H; CLAUDE.md §5):
//   1. NO INVENTED PERCENTAGE. There is no rate literal in this file: every rate a result uses is an input the person typed
//      or a cited statute from lib/calculators/rate-sources.ts selected by jurisdiction. A required value that is missing
//      returns `{ ok: false, missing: [{ message: "Enter a value…" }] }` — never a silent default.
//   2. EXPLICIT. Every result carries `assumptions` (each with its basis: you entered it, you marked it an estimate, a cited
//      source with its URL and the date read, the brokerage's agreement, or "not included"), the `period` it covers, and
//      `disclaimers`. An optional cost left blank is listed as "not included", never zero-filled silently.
//   3. EXTREMES ARE REFUSED OR COMPUTED, NEVER NaN. Negative → refused. Non-numeric → refused. Above the supported range →
//      refused. Zero is computed (a 0% rate amortizes linearly; a $0 price nets $0). Every output is checked finite.
//   4. TWO AUDIENCES, ONE ENGINE. `audience: "internal"` may carry the brokerage's agreed commission (an authorized seat only —
//      resolved by the caller from the SESSION, lib/calculators/artifact.ts computeInternalSellerNet). `audience: "public"`
//      REFUSES it outright: a public estimate never contains an internal commission term.
//   5. Buyer affordability is never presented as lender preapproval; the 1031 calculator is an educational timeline, not
//      individualized legal or tax eligibility.

import { applyPerUnitRule, citedSourceFor, ESTIMATE_PLACES, type CitedRateSource } from "./rate-sources"
// WAVE 158 (158F follow-up): the seller net's lines and totals come from THE ONE producer of a seller net figure.
// WAVE 159 (lane 159C): an ESTIMATED closing cost comes from THE ONE estimate producer, estimateClosingCosts (reached for the seller
// through buildSellerNetOptions({ estimate })).
import {
  buildSellerNetOptions, estimateClosingCosts, estimateRangeText, estimateDisclaimer,
  type SellerCommissionTerm, type SettlementKnownInput, type SellerNetLineKey, type ClosingCostEstimate, type SellerNetEstimateFacts, type EstimateSide, type EstimateFigureOnFile,
} from "../offers/net-sheet-calc"

export const CALCULATOR_ENGINE_VERSION = "156H.1"

export const CALCULATOR_KINDS = [
  "seller_net_sheet",
  "buyer_payment",
  "affordability_range",
  "buy_vs_rent",
  "refinance_break_even",
  "equity_proceeds",
  "closing_cost_estimate",
  "exchange_1031_timeline",
  "investor_cash_flow",
  "marketing_roi",
  "relocation_budget",
  "carry_cost",
] as const
export type CalculatorKind = (typeof CALCULATOR_KINDS)[number]

export type FieldKind = "money" | "percent" | "years" | "months" | "count" | "date" | "choice"

export interface FieldSpec {
  key: string
  label: string
  kind: FieldKind
  /** true = must be entered; "group" = at least one field of `group` must be entered; false = optional ("not included" when blank). */
  required: boolean | "group"
  group?: string
  options?: readonly string[]
  help?: string
}

/** Which side of the business a calculator speaks to — decides the follow-on manager (lib/calculators/artifact.ts). */
export type CalculatorSide = "seller" | "buyer" | "owner" | "investor" | "business" | "relocation"

export interface CalculatorSpec {
  kind: CalculatorKind
  title: string
  side: CalculatorSide
  period: string
  fields: readonly FieldSpec[]
  /** The group labels a "group" requirement reports when nothing in the group was entered. */
  groups?: Record<string, string>
}

// ── supported range (bounds, not rates) ──────────────────────────────────────
export const LIMITS = Object.freeze({ money: 100_000_000_000, percent: 100, years: 50, months: 600, count: 1_000_000_000 })

const money = (key: string, label: string, required: FieldSpec["required"] = true, extra: Partial<FieldSpec> = {}): FieldSpec => ({ key, label, kind: "money", required, ...extra })
const pct = (key: string, label: string, required: FieldSpec["required"] = true, extra: Partial<FieldSpec> = {}): FieldSpec => ({ key, label, kind: "percent", required, ...extra })

const PROPERTY_TAX_GROUP: readonly FieldSpec[] = [
  money("annualPropertyTax", "Annual property tax ($ — from the tax bill)", "group", { group: "property_tax" }),
  pct("propertyTaxRatePct", "Property-tax rate (% of price per year — from your county)", "group", { group: "property_tax" }),
]
const LOAN_FIELDS: readonly FieldSpec[] = [
  pct("ratePct", "Interest rate (% per year — your lender's quote)"),
  { key: "termYears", label: "Loan term (years)", kind: "years", required: true },
]
const TRANSFER_TAX_FIELDS: readonly FieldSpec[] = [
  { key: "includeTransferTax", label: "Include a transfer tax?", kind: "choice", options: ["yes", "no"], required: true },
  money("transferTaxAmount", "Transfer tax ($ — leave blank to use the cited statute for the chosen jurisdiction)", false),
]
/**
 * WAVE 159 (lane 159C) — ESTIMATE MODE. Blank / "quote" keeps every earlier rule (the title quote is required, the transfer-tax
 * choice is required). "estimate" prices the closing costs from the county / state rule ladder (estimateClosingCosts): every line a
 * range with its source, the closing window shown, a missing payoff a badge, and NEEDS_AGENT_REVIEW where confidence is low.
 * A figure the person enters still REPLACES the estimate of its line. The place is chosen from the rule table's own list — never
 * guessed from a ZIP.
 */
const ESTIMATE_FIELDS: readonly FieldSpec[] = [
  { key: "closingCostBasis", label: "Closing costs: from your quote, or estimated from the county and state rules", kind: "choice", options: ["quote", "estimate"], required: false, help: "Estimate prices title, settlement, recording and transfer taxes from the county and state rules; each line shows its source." },
  { key: "place", label: "County or city (for the local rules)", kind: "choice", options: ESTIMATE_PLACES.map((p) => p.value), required: false },
  { key: "propertyType", label: "Property type", kind: "choice", options: ["single family", "condo", "townhouse", "multi family", "vacant land", "other"], required: false },
  { key: "closingWindowStart", label: "Earliest expected closing date", kind: "date", required: false },
  { key: "closingWindowEnd", label: "Latest expected closing date", kind: "date", required: false },
  money("annualPropertyTax", "Annual property tax ($ — from the tax bill)", false),
]
const ESTIMATE_FIELD_KEYS: ReadonlySet<string> = new Set(ESTIMATE_FIELDS.map((f) => f.key))
const BUYER_LOAN_FIELDS: readonly FieldSpec[] = [
  money("loanAmount", "New loan amount ($ — estimate mode; enter 0 for cash)", false),
  pct("loanRatePct", "Loan interest rate (% — from your Loan Estimate; for prepaid interest)", false),
]

export const CALCULATOR_SPECS: Readonly<Record<CalculatorKind, CalculatorSpec>> = Object.freeze({
  seller_net_sheet: {
    kind: "seller_net_sheet", title: "Seller estimated net sheet", side: "seller", period: "One time, at closing",
    groups: { listing_commission: "the listing commission you agreed to (a % or a $ amount)" },
    fields: [
      money("salePrice", "Expected sale price"),
      // WAVE 158 (158F follow-up): a payoff nobody provided is NOT zero — blank leaves it "not provided" and the total says it is BEFORE it.
      money("mortgagePayoff", "Mortgage payoff (from the lender's payoff statement — enter 0 if none; leave blank if not known yet)", false),
      pct("listingCommissionPct", "Listing commission (% of price — from your listing agreement)", "group", { group: "listing_commission" }),
      money("listingCommissionAmount", "Listing commission ($ — a flat fee instead of a %)", "group", { group: "listing_commission" }),
      pct("buyerBrokerCompPct", "Buyer-broker compensation you agree to pay (% — optional)", false),
      money("buyerBrokerCompAmount", "Buyer-broker compensation you agree to pay ($ — optional)", false),
      money("titleEscrowFees", "Title, escrow and settlement charges (from a quote)"),
      ...TRANSFER_TAX_FIELDS,
      money("otherLiens", "Other liens to pay off", false),
      money("sellerConcessions", "Concessions / credits to the buyer", false),
      money("repairCredits", "Repairs or repair credits", false),
      money("proratedPropertyTax", "Prorated property tax owed at closing", false),
      money("hoaAtClosing", "HOA dues / transfer fees at closing", false), money("transactionFee", "Brokerage transaction fee charged to you (flat $, per your listing agreement)", false), money("creditsToSeller", "Credits TO you at closing (e.g. prorated taxes or HOA dues the buyer reimburses)", false),
      money("otherCosts", "Other costs", false),
      ...ESTIMATE_FIELDS,
    ],
  },
  buyer_payment: {
    kind: "buyer_payment", title: "Monthly payment estimate", side: "buyer", period: "Per month",
    groups: { property_tax: "the annual property tax or the property-tax rate" },
    fields: [
      money("price", "Purchase price"),
      money("downPayment", "Down payment ($)"),
      ...LOAN_FIELDS,
      ...PROPERTY_TAX_GROUP,
      money("annualInsurance", "Homeowners insurance per year (from a quote)"),
      money("hoaMonthly", "HOA dues per month", false),
      money("mortgageInsuranceMonthly", "Mortgage insurance per month (from your lender)", false),
    ],
  },
  affordability_range: {
    kind: "affordability_range", title: "Affordability range", side: "buyer", period: "Per month (budget) and purchase price (range)",
    groups: { property_tax: "the annual property tax or the property-tax rate" },
    fields: [
      money("grossMonthlyIncome", "Gross monthly income"),
      money("monthlyDebts", "Monthly debt payments (enter 0 if none)"),
      money("downPayment", "Down payment available ($)"),
      ...LOAN_FIELDS,
      ...PROPERTY_TAX_GROUP,
      money("annualInsurance", "Homeowners insurance per year (estimate)"),
      money("hoaMonthly", "HOA dues per month", false),
      pct("housingRatioPct", "Housing-payment limit (% of gross income — ask your lender which applies)"),
      pct("totalDebtRatioPct", "Total-debt limit (% of gross income — ask your lender which applies)"),
    ],
  },
  buy_vs_rent: {
    kind: "buy_vs_rent", title: "Buy versus rent", side: "buyer", period: "Over the number of years you enter",
    groups: { property_tax: "the annual property tax or the property-tax rate" },
    fields: [
      money("monthlyRent", "Current monthly rent"),
      pct("rentIncreasePct", "Expected yearly rent increase (%)"),
      money("homePrice", "Home price"),
      money("downPayment", "Down payment ($)"),
      ...LOAN_FIELDS,
      ...PROPERTY_TAX_GROUP,
      money("annualInsurance", "Homeowners insurance per year"),
      money("annualMaintenance", "Maintenance budget per year ($)"),
      money("hoaMonthly", "HOA dues per month", false),
      money("buyingClosingCosts", "Your closing costs to buy ($)"),
      pct("appreciationPct", "Expected yearly home-value change (%)"),
      pct("sellingCostPct", "Cost to sell at the end (% of value)"),
      { key: "years", label: "Years you plan to stay", kind: "years", required: true },
      pct("investmentReturnPct", "Yearly return if you invested the cash instead (%, optional)", false),
    ],
  },
  refinance_break_even: {
    kind: "refinance_break_even", title: "Refinance break-even", side: "owner", period: "Months until the costs are recovered",
    fields: [
      money("currentBalance", "Current loan balance"),
      pct("currentRatePct", "Current interest rate (%)"),
      { key: "remainingMonths", label: "Months left on the current loan", kind: "months", required: true },
      pct("newRatePct", "New interest rate (% — your lender's quote)"),
      { key: "newTermMonths", label: "New loan term (months)", kind: "months", required: true },
      money("refinanceCosts", "Refinance closing costs ($)"),
    ],
  },
  equity_proceeds: {
    kind: "equity_proceeds", title: "Equity and estimated proceeds", side: "seller", period: "Today, if sold at the value you enter",
    groups: { selling_costs: "the cost to sell (a % or a $ amount)" },
    fields: [
      money("estimatedValue", "Your estimate of the home's value"),
      money("mortgageBalance", "Mortgage balance (enter 0 if none)"),
      money("otherLiens", "Other liens / home-equity loans", false),
      pct("sellingCostPct", "Cost to sell (% of value)", "group", { group: "selling_costs" }),
      money("sellingCostAmount", "Cost to sell ($)", "group", { group: "selling_costs" }),
    ],
  },
  closing_cost_estimate: {
    kind: "closing_cost_estimate", title: "Closing-cost estimator", side: "buyer", period: "One time, at closing",
    fields: [
      { key: "side", label: "Are you buying or selling?", kind: "choice", options: ["buyer", "seller"], required: true },
      money("price", "Price"),
      money("lenderFees", "Lender fees (from your Loan Estimate)", false),
      money("titleInsurance", "Title insurance (from a quote)", false),
      money("settlementFees", "Escrow / settlement / attorney fees", false),
      money("recordingFees", "Recording fees", false),
      money("prepaidsEscrows", "Prepaid interest, taxes and insurance", false),
      money("inspections", "Inspections and appraisal", false),
      money("otherCosts", "Other costs", false),
      ...TRANSFER_TAX_FIELDS,
      ...ESTIMATE_FIELDS,
      ...BUYER_LOAN_FIELDS,
    ],
  },
  exchange_1031_timeline: {
    kind: "exchange_1031_timeline", title: "1031 exchange timeline (educational)", side: "investor", period: "Calendar days from the transfer of the property you sell",
    fields: [
      { key: "relinquishedTransferDate", label: "Date the property you sell transfers (YYYY-MM-DD)", kind: "date", required: true },
      { key: "returnDueDate", label: "Your tax return due date with extensions (YYYY-MM-DD, optional)", kind: "date", required: false },
    ],
  },
  investor_cash_flow: {
    kind: "investor_cash_flow", title: "Investor cap-rate and cash-flow worksheet", side: "investor", period: "Per year (and per month)",
    groups: { property_tax: "the annual property tax or the property-tax rate", maintenance: "maintenance (a % of rent or a $ amount per month)" },
    fields: [
      money("purchasePrice", "Purchase price"),
      money("downPayment", "Down payment ($)"),
      ...LOAN_FIELDS,
      money("closingCosts", "Closing and rehab costs paid in cash", false),
      money("monthlyRent", "Monthly rent"),
      pct("vacancyPct", "Vacancy (% of the year)"),
      ...PROPERTY_TAX_GROUP,
      money("annualInsurance", "Insurance per year"),
      money("hoaMonthly", "HOA dues per month", false),
      pct("maintenancePctOfRent", "Maintenance (% of rent)", "group", { group: "maintenance" }),
      money("maintenanceMonthly", "Maintenance ($ per month)", "group", { group: "maintenance" }),
      pct("managementPctOfRent", "Property management (% of rent)", false),
      money("otherMonthly", "Other expenses per month", false),
    ],
  },
  marketing_roi: {
    kind: "marketing_roi", title: "Marketing ROI", side: "business", period: "For the campaign period you enter figures for",
    groups: { conversion: "closings, or the lead-to-closing conversion rate" },
    fields: [
      money("spend", "Marketing spend"),
      { key: "leads", label: "Leads generated", kind: "count", required: true },
      { key: "closings", label: "Closings from those leads", kind: "count", required: "group", group: "conversion" },
      pct("conversionPct", "Lead-to-closing conversion (%)", "group", { group: "conversion" }),
      money("revenuePerClosing", "Your revenue per closing ($)"),
    ],
  },
  relocation_budget: {
    kind: "relocation_budget", title: "Relocation budget", side: "relocation", period: "One time (plus the months you enter)",
    fields: [
      money("movers", "Movers or truck (from quotes)", false),
      money("packing", "Packing supplies", false),
      money("travel", "Travel", false),
      money("temporaryHousingMonthly", "Temporary housing per month", false),
      { key: "temporaryHousingMonths", label: "Months of temporary housing", kind: "months", required: false },
      money("storageMonthly", "Storage per month", false),
      { key: "storageMonths", label: "Months of storage", kind: "months", required: false },
      money("deposits", "Deposits (rent, utilities)", false),
      money("utilitiesSetup", "Utility connection fees", false),
      money("otherCosts", "Other costs", false),
    ],
  },
  carry_cost: {
    kind: "carry_cost", title: "Property-tax and insurance carry cost", side: "owner", period: "Per month, and over the months you enter",
    fields: [
      money("annualPropertyTax", "Annual property tax (from the tax bill)"),
      money("annualInsurance", "Insurance per year"),
      money("hoaMonthly", "HOA dues per month", false),
      money("utilitiesMonthly", "Utilities per month", false),
      money("maintenanceMonthly", "Maintenance per month", false),
      money("mortgagePaymentMonthly", "Mortgage payment per month", false),
      { key: "months", label: "Months to carry the property", kind: "months", required: true },
    ],
  },
})

// ── result contract ──────────────────────────────────────────────────────────
export type AssumptionBasis = "you_entered" | "you_entered_estimate" | "cited_source" | "brokerage_agreement" | "not_included" | "property_record" | "scenario_input" // wave 157 (157R.1, D02): scenario_input = a figure ENTERED as a labelled scenario because no verified term is on file — never a default
  | "regional_default" // wave 159 (159C): the reviewed regional convention, printed as a regional default (never an industry standard)
export interface Assumption {
  key: string
  label: string
  display: string
  basis: AssumptionBasis
  source?: { citation: string; url: string; retrievedOn: string; caveats: string }
}
export interface ResultLine { key: string; label: string; amount: number; /** wave 156H round 4: a CREDIT adds to the result (the engine refuses negative inputs, so a credit is its own line kind, never a negative cost). */ kind?: "credit" }
export type OutputValue = number | string | null
export interface CalculatorResult {
  ok: true
  kind: CalculatorKind
  title: string
  audience: CalculatorAudience
  period: string
  headline: { label: string; value: OutputValue; unit: "usd" | "months" | "years" | "percent" | "date" | "text" }
  outputs: Record<string, OutputValue>
  lines: ResultLine[]
  assumptions: Assumption[]
  notes: string[]
  disclaimers: string[]
  engineVersion: string
  /** WAVE 159 (lane 159C): estimate mode only — the one estimate producer's full result, and which side this calculator speaks for. */
  estimate?: ClosingCostEstimate
  estimateSide?: EstimateSide
}
export interface CalculatorRefusal {
  ok: false
  kind: CalculatorKind | string
  missing: Array<{ key: string; label: string; message: string }>
  refused: Array<{ key: string; label: string; reason: string }>
}
export type CalculatorOutcome = CalculatorResult | CalculatorRefusal

export type CalculatorAudience = "public" | "internal"

/** The brokerage's agreed listing commission — INTERNAL audience only, resolved from the session by the caller. */
export interface AgreedCommission { listingRatePct: number | null; flatAmount: number | null; label: string; /** TRUE when the signed figure is the TOTAL rate (it already carries the buyer-broker share). */ includesBuyerBroker?: boolean
  /** The signed agreement's DOLLAR concession and its unpriced-concession note, carried as signedCommissionFromAgreement returns them (lib/offers/net-sheet-calc.ts SignedCommission) so the one producer takes the dollars off at the price being computed. */
  lessFlat?: { amount: number; ratePctBefore: number } | null; concessionNote?: string | null }

export interface CalculatorContext {
  audience: CalculatorAudience
  /** "US-FL" etc. — selects a cited statute; null → the person enters every figure. */
  jurisdiction?: string | null
  agreedCommission?: AgreedCommission | null
  /** Input keys the person marked as estimates; (wave 157, D02) scenarioKeys: keys the CALLER labels scenario inputs — basis `scenario_input`. */
  estimateKeys?: readonly string[]; scenarioKeys?: readonly string[]
  /**
   * Inputs that did NOT come from the person, each with where it came from — never a default. Today only the property's own
   * public record (its county tax bill, via the ONE property rail: lib/ai-isa/property-lookup-rail.ts lookupPublicPropertyFacts).
   */
  inputSources?: Readonly<Record<string, { basis: "property_record"; citation: string; url?: string | null; retrievedOn?: string | null }>>
  /** WAVE 159 (lane 159C): YYYY-MM-DD the CALLER read (the engine reads no clock) — estimate mode's assumed closing window starts from it. */
  asOf?: string | null
}

// WAVE 159 (lane 159C): `general` is the calculators sentence of THE ONE estimate disclaimer set
// (lib/offers/net-sheet-calc.ts estimateDisclaimer("calculator"), draft-marked) — the engine's own former spelling
// ("Educational estimate only, built from the figures shown under Assumptions…") was one of the six duplicates it replaces.
export const DISCLAIMERS = Object.freeze({
  general: estimateDisclaimer("calculator").display,
  notPreapproval: "This is not a lender preapproval, a prequalification or a commitment to lend. Only a lender can tell you what you qualify for.",
  legalTax: "Educational timeline only — not individualized legal or tax advice. Whether a sale qualifies for a 1031 exchange, and how the deadlines apply to it, is a question for a qualified intermediary and your tax adviser.",
  investment: "Not investment advice. Rent, vacancy, expenses and value change; verify every figure before you rely on it.",
  equalHousing: "Equal Housing Opportunity.",
})

// ── validation ───────────────────────────────────────────────────────────────
type Values = Record<string, number | string>

function readNumber(raw: unknown): number | "blank" | "nan" {
  if (raw === null || raw === undefined) return "blank"
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : "nan"
  if (typeof raw === "string") {
    const t = raw.trim().replace(/[$,\s]/g, "")
    if (!t) return "blank"
    if (!/^-?\d+(\.\d+)?$/.test(t)) return "nan"
    return Number(t)
  }
  return "nan"
}
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
function readDate(raw: unknown): string | "blank" | "bad" {
  if (raw === null || raw === undefined || (typeof raw === "string" && !raw.trim())) return "blank"
  if (typeof raw !== "string") return "bad"
  const m = DATE_RE.exec(raw.trim())
  if (!m) return "bad"
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const d = new Date(t)
  if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return "bad"
  return raw.trim()
}

/** PURE. Validate every input against its spec. Missing required → "Enter a value"; negative / non-numeric / out of range → refused. */
function validateCalculatorInputs(spec: CalculatorSpec, inputs: Record<string, unknown>, skipRequired: ReadonlySet<string> = new Set()): { values: Values; missing: CalculatorRefusal["missing"]; refused: CalculatorRefusal["refused"] } {
  const values: Values = {}
  const missing: CalculatorRefusal["missing"] = []
  const refused: CalculatorRefusal["refused"] = []
  const src = inputs && typeof inputs === "object" ? inputs : {}
  for (const f of spec.fields) {
    const raw = (src as Record<string, unknown>)[f.key]
    if (f.kind === "choice") {
      const v = typeof raw === "string" ? raw.trim().toLowerCase() : ""
      if (!v) { if (f.required === true && !skipRequired.has(f.key)) missing.push({ key: f.key, label: f.label, message: `Enter a value: ${f.label}` }); continue }
      if (!(f.options ?? []).includes(v)) { refused.push({ key: f.key, label: f.label, reason: `choose one of: ${(f.options ?? []).join(", ")}` }); continue }
      values[f.key] = v
      continue
    }
    if (f.kind === "date") {
      const d = readDate(raw)
      if (d === "blank") { if (f.required === true && !skipRequired.has(f.key)) missing.push({ key: f.key, label: f.label, message: `Enter a value: ${f.label}` }); continue }
      if (d === "bad") { refused.push({ key: f.key, label: f.label, reason: "not a real calendar date (YYYY-MM-DD)" }); continue }
      values[f.key] = d
      continue
    }
    const n = readNumber(raw)
    if (n === "blank") { if (f.required === true && !skipRequired.has(f.key)) missing.push({ key: f.key, label: f.label, message: `Enter a value: ${f.label}` }); continue }
    if (n === "nan") { refused.push({ key: f.key, label: f.label, reason: "not a number" }); continue }
    if (n < 0) { refused.push({ key: f.key, label: f.label, reason: "cannot be negative" }); continue }
    const max = f.kind === "money" ? LIMITS.money : f.kind === "percent" ? LIMITS.percent : f.kind === "years" ? LIMITS.years : f.kind === "months" ? LIMITS.months : LIMITS.count
    if (n > max) { refused.push({ key: f.key, label: f.label, reason: `above the supported maximum (${max.toLocaleString("en-US")})` }); continue }
    if ((f.kind === "count" || f.kind === "months") && !Number.isInteger(n)) { refused.push({ key: f.key, label: f.label, reason: "must be a whole number" }); continue }
    values[f.key] = n
  }
  const groups = new Map<string, FieldSpec[]>()
  for (const f of spec.fields) if (f.required === "group" && f.group) groups.set(f.group, [...(groups.get(f.group) ?? []), f])
  for (const [g, fs] of groups) {
    if (fs.some((f) => skipRequired.has(f.key))) continue
    if (fs.some((f) => f.key in values) || fs.some((f) => refused.some((r) => r.key === f.key))) continue
    const label = spec.groups?.[g] ?? fs.map((f) => f.label).join(" or ")
    missing.push({ key: g, label, message: `Enter a value: ${label}` })
  }
  return { values, missing, refused }
}

// ── math helpers (pure) ──────────────────────────────────────────────────────
const cents = (n: number) => Math.round(n * 100) / 100
const usd = (n: number) => `$${cents(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** Monthly principal + interest. A 0% rate amortizes linearly. Stable at very long terms (no (1+r)^n overflow path). */
function monthlyPrincipalInterest(loan: number, ratePct: number, months: number): number {
  if (!(loan > 0) || !(months > 0)) return 0
  const r = ratePct / 100 / 12
  if (r === 0) return loan / months
  return (loan * r) / (1 - Math.pow(1 + r, -months))
}
/** Balance after k payments of the level payment above. */
function balanceAfter(loan: number, ratePct: number, months: number, k: number): number {
  if (!(loan > 0) || !(months > 0)) return 0
  const paid = Math.min(Math.max(0, k), months)
  if (paid >= months) return 0
  const r = ratePct / 100 / 12
  const pmt = monthlyPrincipalInterest(loan, ratePct, months)
  if (r === 0) return Math.max(0, loan - pmt * paid)
  const g = Math.pow(1 + r, paid)
  return Math.max(0, loan * g - (pmt * (g - 1)) / r)
}
function addDaysIso(iso: string, days: number): string {
  const m = DATE_RE.exec(iso)!
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + days * 86_400_000
  return new Date(t).toISOString().slice(0, 10)
}

// ── assumption builder ───────────────────────────────────────────────────────
function assumptionsFor(spec: CalculatorSpec, values: Values, ctx: CalculatorContext, skip: ReadonlySet<string> = new Set()): Assumption[] {
  const est = new Set(ctx.estimateKeys ?? []), scen = new Set(ctx.scenarioKeys ?? [])
  const out: Assumption[] = []
  for (const f of spec.fields) {
    if (skip.has(f.key)) continue
    if (f.key in values) {
      const v = values[f.key]
      const display = typeof v === "string" ? v : f.kind === "money" ? usd(v) : f.kind === "percent" ? `${v}%` : `${v} ${f.kind === "years" ? "years" : f.kind === "months" ? "months" : ""}`.trim()
      const from = ctx.inputSources?.[f.key]
      if (from) out.push({ key: f.key, label: f.label, display, basis: from.basis, source: { citation: from.citation, url: from.url ?? "", retrievedOn: from.retrievedOn ?? "", caveats: "From the property's public record; taxes can be reassessed after a sale." } })
      else if (scen.has(f.key)) out.push({ key: f.key, label: f.label, display: `${display} — an example you entered, not an agreed rate`, basis: "scenario_input" }); else out.push({ key: f.key, label: f.label, display, basis: est.has(f.key) ? "you_entered_estimate" : "you_entered" })
    } else if (f.required !== true) {
      out.push({ key: f.key, label: f.label, display: "not included", basis: "not_included" })
    }
  }
  return out
}
const sourceOf = (s: CitedRateSource): Assumption["source"] => ({ citation: s.citation, url: s.url, retrievedOn: s.retrievedOn, caveats: s.caveats })

function finiteOr(outputs: Record<string, OutputValue>, lines: ResultLine[]): string | null {
  for (const [k, v] of Object.entries(outputs)) if (typeof v === "number" && !Number.isFinite(v)) return k
  for (const l of lines) if (!Number.isFinite(l.amount)) return l.key
  return null
}

/** Transfer tax: entered amount, else the cited statute for the jurisdiction, else "enter a value". */
function transferTax(values: Values, ctx: CalculatorContext, consideration: number): { amount: number; assumption: Assumption } | { missing: CalculatorRefusal["missing"][number] } | null {
  if (values.includeTransferTax !== "yes") return null
  if (typeof values.transferTaxAmount === "number") {
    return { amount: values.transferTaxAmount, assumption: { key: "transferTax", label: "Transfer tax", display: usd(values.transferTaxAmount), basis: (ctx.estimateKeys ?? []).includes("transferTaxAmount") ? "you_entered_estimate" : "you_entered" } }
  }
  const s = citedSourceFor("transfer_tax", ctx.jurisdiction ?? null)
  if (!s || s.rule.kind !== "per_unit_ceil") {
    return { missing: { key: "transferTaxAmount", label: "Transfer tax", message: `Enter a value: transfer tax — there is no verified statute for ${ctx.jurisdiction ? String(ctx.jurisdiction) : "this calculator's jurisdiction"} (enter 0 if none applies)` } }
  }
  const amount = applyPerUnitRule(s.rule, consideration)
  return { amount, assumption: { key: "transferTax", label: s.label, display: `${usd(amount)} (${s.rule.amountPerUnit} per ${s.rule.unit} or part)`, basis: "cited_source", source: sourceOf(s) } }
}

function refusal(kind: CalculatorKind | string, missing: CalculatorRefusal["missing"], refused: CalculatorRefusal["refused"]): CalculatorRefusal {
  return { ok: false, kind, missing, refused }
}

const num = (v: Values, k: string): number => (typeof v[k] === "number" ? (v[k] as number) : 0)
const has = (v: Values, k: string): boolean => typeof v[k] === "number"

// ── WAVE 159 (lane 159C) — estimate mode helpers ────────────────────────────────────────────────────────────────────────────
type EstimatePlace = { state: string; county: string | null; municipality: string | null }
/** The place for estimate mode: chosen from the rule table's own list (never guessed from a ZIP); it must agree with the calculator's state. */
function estimatePlace(values: Values, ctx: CalculatorContext): EstimatePlace | { missing: CalculatorRefusal["missing"][number] } | { refused: CalculatorRefusal["refused"][number] } {
  const ctxState = /^US-([A-Z]{2})$/.exec(String(ctx.jurisdiction ?? "").trim().toUpperCase())?.[1] ?? null
  const chosen = typeof values.place === "string" ? ESTIMATE_PLACES.find((p) => p.value === values.place) ?? null : null
  if (chosen && ctxState && chosen.state !== ctxState) return { refused: { key: "place", label: "County or city", reason: `is in ${chosen.state}, but this calculator is set up for ${ctxState}` } }
  if (chosen) return { state: chosen.state, county: chosen.county, municipality: chosen.municipality }
  if (ctxState) return { state: ctxState, county: null, municipality: null }
  return { missing: { key: "place", label: "County or city (for the local rules)", message: "Enter a value: County or city (for the local rules) — an estimate needs the property's county and state" } }
}
/** The closing dates entered: both or neither, earliest first. */
function estimateWindow(values: Values): { earliest: string; latest: string; source: string } | null | { missing: CalculatorRefusal["missing"][number] } | { refused: CalculatorRefusal["refused"][number] } {
  const a = typeof values.closingWindowStart === "string" ? values.closingWindowStart : null, b = typeof values.closingWindowEnd === "string" ? values.closingWindowEnd : null
  if (!a && !b) return null
  if (!a || !b) return { missing: { key: !a ? "closingWindowStart" : "closingWindowEnd", label: "Expected closing dates", message: "Enter a value: both the earliest and the latest expected closing date (the same date twice for one day)" } }
  if (b < a) return { refused: { key: "closingWindowEnd", label: "Latest expected closing date", reason: "is before the earliest expected closing date" } }
  return { earliest: a, latest: b, source: "the closing dates you entered" }
}
/** The estimate's own lines for one side, as result lines at the base figure (a negative share is a credit line). No summation here. */
function estimateResultLines(est: ClosingCostEstimate, side: EstimateSide): ResultLine[] {
  const seen = new Map<string, number>()
  return est.lines.flatMap((l): ResultLine[] => {
    const r = l[side]
    if (!l.sides.includes(side) || !r || l.key === "mortgagePayoff" && r.base === 0 && side === "buyer") return []
    // A line the OTHER side pays by custom is shown on the panel ("Paid by … by custom"), not as a $0 result line here.
    if (r.low === 0 && r.high === 0 && ((side === "buyer" && l.payer === "seller") || (side === "seller" && l.payer === "buyer"))) return []
    const n = (seen.get(l.key) ?? 0) + 1
    seen.set(l.key, n)
    const key = n > 1 ? `${l.key}${n}` : l.key
    return [r.base < 0 ? { key, label: l.label, amount: cents(-r.base), kind: "credit" as const } : { key, label: l.label, amount: cents(r.base) }]
  })
}
/** Each sourced estimate line as an assumption: a statute / county / city row with its citation and read date, or a labelled regional default. */
function estimateAssumptions(est: ClosingCostEstimate, side: EstimateSide): Assumption[] {
  return est.lines.flatMap((l): Assumption[] => {
    if (!l.sides.includes(side) || !l.source) return []
    if (l.tier === "regional_default") return [{ key: `estimate.${l.key}`, label: l.label, display: `${estimateRangeText(l[side])} — a regional default (a reviewed convention, not an industry standard), low confidence`, basis: "regional_default", source: { citation: l.source.citation ?? l.source.name, url: l.source.url ?? "", retrievedOn: l.source.retrievedOn ?? "", caveats: l.note } }]
    if ((l.tier === "state_rule" || l.tier === "county_rule" || l.tier === "municipality_rule") && l.source.url) return [{ key: `estimate.${l.key}`, label: l.label, display: `${estimateRangeText(l[side])} — who pays: ${l.payerNote}`, basis: "cited_source", source: { citation: l.source.citation ?? l.source.name, url: l.source.url, retrievedOn: l.source.retrievedOn ?? "", caveats: `${l.note}${l.source.effectiveDate ? ` Effective ${l.source.effectiveDate}.` : ""}` } }]
    return []
  })
}
/** The estimate's notes, in order: the window, the review state and its reasons, refusals, the range explanation. */
function estimateNotes(est: ClosingCostEstimate, side: EstimateSide): string[] {
  const rv = side === "seller" ? est.seller.review : est.buyer.review
  return [
    est.window ? est.window.label : "No closing dates and no estimate date — the date-dependent lines are not available.",
    rv.state === "NEEDS_AGENT_REVIEW" ? `Needs agent review: ${rv.reasons.join("; ")}` : rv.label,
    ...est.refusals,
    est.rangeExplanation,
  ]
}

/**
 * THE ENGINE. PURE. kind + inputs + context → a result with its assumptions, period and disclaimers, or a refusal that
 * names what is missing ("Enter a value…") and what was refused (negative, non-numeric, out of range, an internal term on
 * a public estimate).
 */
export function runCalculator(kind: string, inputs: Record<string, unknown>, ctx: CalculatorContext): CalculatorOutcome {
  if (!(CALCULATOR_KINDS as readonly string[]).includes(kind)) return refusal(kind, [], [{ key: "kind", label: "Calculator", reason: "unknown calculator" }])
  const spec = CALCULATOR_SPECS[kind as CalculatorKind]
  const audience: CalculatorAudience = ctx.audience === "internal" ? "internal" : "public"
  if (audience === "public" && ctx.agreedCommission) {
    return refusal(kind, [], [{ key: "agreedCommission", label: "Brokerage commission terms", reason: "internal commission terms never enter a public estimate" }])
  }
  const agreed = audience === "internal" && kind === "seller_net_sheet" ? ctx.agreedCommission ?? null : null
  if (agreed && !(typeof agreed.flatAmount === "number" && agreed.flatAmount >= 0) && !(typeof agreed.listingRatePct === "number" && agreed.listingRatePct >= 0 && agreed.listingRatePct <= LIMITS.percent)) {
    return refusal(kind, [], [{ key: "agreedCommission", label: "Brokerage commission terms", reason: "the brokerage's agreement carries no usable listing commission" }])
  }
  const skip = new Set<string>(agreed ? ["listingCommissionPct", "listingCommissionAmount"] : [])
  // WAVE 159 (lane 159C): ESTIMATE MODE is chosen explicitly; only then do the quote-only requirements step aside (the rule ladder
  // prices those lines, and a figure entered still replaces its line). Blank or "quote" keeps every earlier refusal.
  const estimateMode = (kind === "seller_net_sheet" || kind === "closing_cost_estimate") && String((inputs as Record<string, unknown> | null)?.closingCostBasis ?? "").trim().toLowerCase() === "estimate"
  const requiredSkip = new Set<string>([...skip, ...(estimateMode ? ["includeTransferTax", "titleEscrowFees"] : [])])
  const { values, missing, refused } = validateCalculatorInputs(spec, inputs, requiredSkip)
  if (missing.length || refused.length) return refusal(kind, missing, refused)

  const assumptions = assumptionsFor(spec, values, ctx, skip).filter((a) => estimateMode || a.basis !== "not_included" || !(ESTIMATE_FIELD_KEYS.has(a.key) || a.key === "loanAmount" || a.key === "loanRatePct"))
  const disclaimers: string[] = [DISCLAIMERS.general]
  const notes: string[] = []
  let outputs: Record<string, OutputValue> = {}
  let lines: ResultLine[] = []
  let headline!: CalculatorResult["headline"]
  const extraMissing: CalculatorRefusal["missing"] = []
  const extraRefused: CalculatorRefusal["refused"] = []

  const taxMonthlyFor = (price: number) => (has(values, "annualPropertyTax") ? num(values, "annualPropertyTax") / 12 : (price * num(values, "propertyTaxRatePct")) / 100 / 12)
  // WAVE 159 (lane 159C): estimate mode's place, window and facts — resolved once, before either case reads them.
  let place: EstimatePlace | null = null
  let estimateFacts: SellerNetEstimateFacts | null = null
  let result159: { estimate: ClosingCostEstimate; estimateSide: EstimateSide } | null = null
  if (estimateMode) {
    const p = estimatePlace(values, ctx), w = estimateWindow(values)
    if ("missing" in p) extraMissing.push(p.missing); else if ("refused" in p) extraRefused.push(p.refused); else place = p
    if (w && "missing" in w) extraMissing.push(w.missing); else if (w && "refused" in w) extraRefused.push(w.refused)
    if (place && !extraMissing.length && !extraRefused.length) {
      const taxFrom = ctx.inputSources?.annualPropertyTax
      estimateFacts = {
        asOf: String(ctx.asOf ?? ""),
        municipality: place.municipality,
        propertyType: typeof values.propertyType === "string" ? values.propertyType.replace(/\s+/g, "_") : null,
        closingWindow: w && !("missing" in w) && !("refused" in w) ? w : null,
        annualPropertyTax: has(values, "annualPropertyTax") ? { amount: num(values, "annualPropertyTax"), source: taxFrom ? taxFrom.citation : "the annual property tax you entered" } : null,
      }
    }
  }

  switch (spec.kind) {
    case "seller_net_sheet": {
      if (estimateMode && !estimateFacts) break
      const price = num(values, "salePrice")
      if (agreed) assumptions.unshift({ key: "listingCommission", label: "Listing commission", display: agreed.label, basis: "brokerage_agreement" })
      // Estimate mode: the transfer tax is the rule ladder's unless an amount is entered (that figure replaces the line).
      const tt = estimateMode ? null : transferTax(values, ctx, price)
      if (tt && "missing" in tt) { extraMissing.push(tt.missing); break }
      if (tt) assumptions.push(tt.assumption)
      // WAVE 158 (158F follow-up) — ONE PRODUCER. TOMBSTONE: this case summed its own thirteen lines (and the payoff was a
      // required "enter 0" field that a caller's `?? 0` filled when nobody knew it). SURVIVOR: lib/offers/net-sheet-calc.ts
      // buildSellerNetOptions — the engine validates the person's inputs and hands each one over as a user-entered figure; a
      // settlement line left blank stays NOT PROVIDED (no line, no $0) and the headline is that producer's sellerProceedsLabel.
      const term: SellerCommissionTerm = agreed
        ? { basis: "signed_agreement", ratePct: typeof agreed.flatAmount === "number" ? null : agreed.listingRatePct, flatAmount: typeof agreed.flatAmount === "number" ? agreed.flatAmount : null, label: agreed.label, contradiction: null, includesBuyerBroker: agreed.includesBuyerBroker === true, lessFlat: typeof agreed.flatAmount === "number" ? null : agreed.lessFlat ?? null, concessionNote: agreed.concessionNote ?? null }
        : has(values, "listingCommissionAmount")
          ? { basis: "scenario_not_agreed", ratePct: null, flatAmount: num(values, "listingCommissionAmount"), label: "Listing commission", enteredBy: null }
          : { basis: "scenario_not_agreed", ratePct: num(values, "listingCommissionPct"), flatAmount: null, label: "Listing commission", enteredBy: null }
      const you = (name: string): SettlementKnownInput["source"] => ({ kind: "user_entered", name })
      const known: Partial<Record<Exclude<SellerNetLineKey, "commission">, SettlementKnownInput>> = estimateMode
        ? {
          ...(has(values, "titleEscrowFees") ? { closingCosts: { amount: num(values, "titleEscrowFees"), source: you("Title, escrow and settlement charges you entered") } } : {}),
          ...(has(values, "transferTaxAmount") ? { transferTax: { amount: num(values, "transferTaxAmount"), source: you("Transfer tax you entered") } } : {}),
        }
        : {
          closingCosts: { amount: num(values, "titleEscrowFees"), source: you("Title, escrow and settlement charges you entered") },
          transferTax: tt ? { amount: tt.amount, source: you(tt.assumption.basis === "cited_source" ? `${tt.assumption.label} (cited statute)` : "Transfer tax you entered") } : { amount: 0, source: you("No transfer tax included — you chose not to include one") },
        }
      if (estimateMode && values.includeTransferTax === "no" && !has(values, "transferTaxAmount")) notes.push("You chose not to include a transfer tax, but an estimate prices it from the rule for the place — enter 0 as the transfer-tax amount if none applies to this sale.")
      const put = (k: Exclude<SellerNetLineKey, "commission">, field: string, name: string) => { if (has(values, field)) known[k] = { amount: num(values, field), source: you(name) } }
      put("mortgagePayoff", "mortgagePayoff", "Mortgage payoff you entered")
      put("propertyTaxes", "proratedPropertyTax", "Prorated property tax you entered")
      put("hoa", "hoaAtClosing", "HOA at closing you entered")
      put("sellerCredits", "sellerConcessions", "Concessions / credits you entered")
      put("otherLiens", "otherLiens", "Other liens you entered")
      put("repairCredits", "repairCredits", "Repairs / repair credits you entered")
      put("transactionFee", "transactionFee", "Brokerage transaction fee you entered")
      put("otherCosts", "otherCosts", "Other costs you entered")
      put("creditsToSeller", "creditsToSeller", "Credits to you you entered")
      if (has(values, "buyerBrokerCompAmount")) known.buyerBrokerComp = { amount: num(values, "buyerBrokerCompAmount"), source: you("Buyer-broker compensation you entered") }
      else if (has(values, "buyerBrokerCompPct")) known.buyerBrokerComp = { amount: cents((price * num(values, "buyerBrokerCompPct")) / 100), source: you("Buyer-broker compensation you entered") }
      const sheet = buildSellerNetOptions({ prices: [{ pricePoint: "target", price, source: "the sale price you entered" }], state: estimateMode ? place?.state ?? null : null, county: estimateMode ? place?.county ?? null : null, commission: term, known, estimate: estimateFacts })
      const opt = sheet.options[0]
      for (const r of sheet.refusals) notes.push(r)
      // WAVE 159 (lane 159C) — ESTIMATE MODE: the lines, the range and the headline are the one estimate producer's (opt.estimate,
      // built by buildSellerNetOptions at this price). The proceeds label says BEFORE whatever is not available; "net" only when nothing is.
      if (estimateMode && opt.estimate) {
        const est = opt.estimate, s = est.seller
        lines = estimateResultLines(est, "seller")
        assumptions.push(...estimateAssumptions(est, "seller"))
        notes.push(...estimateNotes(est, "seller"))
        outputs = {
          salePrice: cents(price), estimatedNetLow: s.proceeds.low, estimatedNet: s.proceeds.base, estimatedNetHigh: s.proceeds.high,
          closingCostsLow: s.costs.low, closingCostsBase: s.costs.base, closingCostsHigh: s.costs.high,
          closingWindow: est.window ? `${est.window.earliest} to ${est.window.latest}` : null, review: s.review.label, notProvided: s.before.length ? s.before.join(", ") : null,
        }
        if (s.proceeds.base < 0) notes.push("At the base estimate the costs exceed the sale price: at this price you would bring money to closing.")
        headline = { label: s.proceedsLabel, value: s.proceeds.base, unit: "usd" }
        result159 = { estimate: est, estimateSide: "seller" }
        break
      }
      const ENGINE_KEY: Partial<Record<SellerNetLineKey, [string, string]>> = {
        mortgagePayoff: ["mortgagePayoff", "Mortgage payoff"], otherLiens: ["otherLiens", "Other liens"], commission: ["listingCommission", "Listing commission"],
        buyerBrokerComp: ["buyerBrokerComp", "Buyer-broker compensation"], closingCosts: ["titleEscrowFees", "Title, escrow and settlement"], transferTax: ["transferTax", "Transfer tax"],
        sellerCredits: ["sellerConcessions", "Concessions / credits"], repairCredits: ["repairCredits", "Repairs / repair credits"], propertyTaxes: ["proratedPropertyTax", "Prorated property tax"],
        hoa: ["hoaAtClosing", "HOA at closing"], otherCosts: ["otherCosts", "Other costs"], transactionFee: ["transactionFee", "Brokerage transaction fee"], creditsToSeller: ["creditsToSeller", "Credits to you at closing"],
      }
      lines = opt.lines.flatMap((l): ResultLine[] => {
        const k = ENGINE_KEY[l.key]
        if (!k || l.figure.status !== "provided") return []
        return [l.credit ? { key: k[0], label: k[1], amount: cents(l.figure.amount), kind: "credit" as const } : { key: k[0], label: k[1], amount: cents(l.figure.amount) }]
      })
      for (const a of assumptions) if (a.basis === "not_included" && ["mortgagePayoff", "proratedPropertyTax", "hoaAtClosing", "sellerConcessions"].includes(a.key)) a.display = "not provided — the total is before it"
      const net = cents(opt.proceedsBeforeMissing)
      outputs = { salePrice: cents(price), totalDeductions: cents(opt.providedDeductions), totalCredits: cents(opt.providedCredits), estimatedNet: net, notProvided: opt.missing.length ? opt.missing.join(", ") : null }
      if (net < 0) notes.push("The deductions exceed the sale price: at this price you would bring money to closing.")
      headline = { label: opt.proceedsLabel, value: net, unit: "usd" }
      break
    }
    case "buyer_payment": {
      const price = num(values, "price"), down = num(values, "downPayment")
      if (down > price) { extraRefused.push({ key: "downPayment", label: "Down payment", reason: "cannot exceed the purchase price" }); break }
      const months = Math.round(num(values, "termYears") * 12)
      if (months < 1) { extraRefused.push({ key: "termYears", label: "Loan term", reason: "must be at least one month" }); break }
      const loan = price - down
      const pi = monthlyPrincipalInterest(loan, num(values, "ratePct"), months)
      const tax = taxMonthlyFor(price), ins = num(values, "annualInsurance") / 12
      lines = [
        { key: "principalInterest", label: "Principal and interest", amount: pi },
        { key: "propertyTax", label: "Property tax", amount: tax },
        { key: "insurance", label: "Homeowners insurance", amount: ins },
        { key: "hoa", label: "HOA dues", amount: num(values, "hoaMonthly") },
        { key: "mortgageInsurance", label: "Mortgage insurance", amount: num(values, "mortgageInsuranceMonthly") },
      ].map((l) => ({ ...l, amount: cents(l.amount) }))
      const total = cents(lines.reduce((a, l) => a + l.amount, 0))
      outputs = { loanAmount: cents(loan), monthlyTotal: total, totalInterestOverTerm: cents(Math.max(0, pi * months - loan)), paymentsCount: months }
      headline = { label: "Estimated monthly payment", value: total, unit: "usd" }
      disclaimers.push(DISCLAIMERS.notPreapproval)
      if (!has(values, "mortgageInsuranceMonthly")) notes.push("Mortgage insurance is not included — ask your lender whether your loan requires it.")
      break
    }
    case "affordability_range": {
      const income = num(values, "grossMonthlyIncome"), months = Math.round(num(values, "termYears") * 12)
      if (months < 1) { extraRefused.push({ key: "termYears", label: "Loan term", reason: "must be at least one month" }); break }
      const housingBudget = (income * num(values, "housingRatioPct")) / 100
      const debtBudget = (income * num(values, "totalDebtRatioPct")) / 100 - num(values, "monthlyDebts")
      const down = num(values, "downPayment")
      const fixed = num(values, "annualInsurance") / 12 + num(values, "hoaMonthly") + (has(values, "annualPropertyTax") ? num(values, "annualPropertyTax") / 12 : 0)
      const tr = has(values, "annualPropertyTax") ? 0 : num(values, "propertyTaxRatePct") / 100 / 12
      const f = monthlyPrincipalInterest(1, num(values, "ratePct"), months)
      const priceFor = (budget: number): number => {
        const room = budget - fixed
        if (!(room > 0)) return 0
        const p = (room + f * down) / (f + tr)
        if (p >= down) return p
        return tr > 0 ? Math.min(down, room / tr) : down
      }
      const a = priceFor(housingBudget), b = priceFor(debtBudget)
      outputs = {
        housingBudgetMonthly: cents(Math.max(0, housingBudget)), totalDebtBudgetMonthly: cents(Math.max(0, debtBudget)),
        priceWithinBothLimits: cents(Math.min(a, b)), rangeLow: cents(Math.min(a, b)), rangeHigh: cents(Math.max(a, b)),
      }
      headline = { label: "Price where both of your limits hold", value: cents(Math.min(a, b)), unit: "usd" }
      notes.push("The range runs from the price where BOTH limits you entered hold to the price where only the looser one does.")
      disclaimers.push(DISCLAIMERS.notPreapproval)
      break
    }
    case "buy_vs_rent": {
      const price = num(values, "homePrice"), down = num(values, "downPayment")
      if (down > price) { extraRefused.push({ key: "downPayment", label: "Down payment", reason: "cannot exceed the home price" }); break }
      const months = Math.round(num(values, "termYears") * 12), years = Math.round(num(values, "years"))
      if (months < 1) { extraRefused.push({ key: "termYears", label: "Loan term", reason: "must be at least one month" }); break }
      if (years < 1) { extraRefused.push({ key: "years", label: "Years you plan to stay", reason: "must be at least one year" }); break }
      const loan = price - down, rate = num(values, "ratePct")
      const pi = monthlyPrincipalInterest(loan, rate, months)
      const carryMonthly = taxMonthlyFor(price) + num(values, "annualInsurance") / 12 + num(values, "annualMaintenance") / 12 + num(values, "hoaMonthly")
      const g = num(values, "rentIncreasePct") / 100, a = num(values, "appreciationPct") / 100, sell = num(values, "sellingCostPct") / 100
      const inv = has(values, "investmentReturnPct") ? num(values, "investmentReturnPct") / 100 : null
      const upfront = down + num(values, "buyingClosingCosts")
      let rentTotal = 0, ownOutlay = upfront, breakEvenYear: number | null = null
      let ownNet = 0, rentNet = 0, equity = 0
      for (let y = 1; y <= years; y++) {
        rentTotal += num(values, "monthlyRent") * 12 * Math.pow(1 + g, y - 1)
        const piMonths = Math.max(0, Math.min(12, months - (y - 1) * 12))
        ownOutlay += pi * piMonths + carryMonthly * 12
        const value = price * Math.pow(1 + a, y)
        equity = value - balanceAfter(loan, rate, months, y * 12) - value * sell
        ownNet = ownOutlay - equity
        rentNet = rentTotal - (inv === null ? 0 : upfront * (Math.pow(1 + inv, y) - 1))
        if (breakEvenYear === null && ownNet <= rentNet) breakEvenYear = y
      }
      outputs = {
        netCostOfRenting: cents(rentNet), netCostOfOwning: cents(ownNet), ownerEquityAtEnd: cents(equity),
        totalRentPaid: cents(rentTotal), ownerCashOutlay: cents(ownOutlay), breakEvenYear,
        cheaperOption: ownNet <= rentNet ? "buying" : "renting",
      }
      headline = { label: `Lower net cost over ${years} year${years === 1 ? "" : "s"}`, value: ownNet <= rentNet ? "buying" : "renting", unit: "text" }
      notes.push("Property tax, insurance, maintenance and HOA are held at the figures you entered for every year; they are not inflated.")
      if (inv === null) notes.push("The return on cash a renter could invest instead is not included (you did not enter one).")
      disclaimers.push(DISCLAIMERS.notPreapproval)
      break
    }
    case "refinance_break_even": {
      const bal = num(values, "currentBalance")
      const cur = monthlyPrincipalInterest(bal, num(values, "currentRatePct"), num(values, "remainingMonths"))
      const nw = monthlyPrincipalInterest(bal, num(values, "newRatePct"), num(values, "newTermMonths"))
      const savings = cur - nw, costs = num(values, "refinanceCosts")
      const breakEven = savings > 0 ? Math.ceil(costs / savings) : null
      outputs = {
        currentPayment: cents(cur), newPayment: cents(nw), monthlySavings: cents(savings), breakEvenMonths: breakEven,
        remainingPaymentsCurrent: cents(cur * num(values, "remainingMonths")), remainingPaymentsNew: cents(nw * num(values, "newTermMonths") + costs),
      }
      headline = { label: "Months to recover the refinance costs", value: breakEven, unit: "months" }
      if (breakEven === null) notes.push("The new payment is not lower, so the costs are never recovered from monthly savings.")
      if (num(values, "newTermMonths") > num(values, "remainingMonths")) notes.push("The new term is longer than the time left on your loan: compare total remaining payments, not only the monthly figure.")
      disclaimers.push(DISCLAIMERS.notPreapproval)
      break
    }
    case "equity_proceeds": {
      const value = num(values, "estimatedValue")
      const liens = num(values, "mortgageBalance") + num(values, "otherLiens")
      const selling = has(values, "sellingCostAmount") ? num(values, "sellingCostAmount") : (value * num(values, "sellingCostPct")) / 100
      outputs = { equity: cents(value - liens), sellingCosts: cents(selling), estimatedProceeds: cents(value - liens - selling) }
      lines = [{ key: "liens", label: "Mortgage and liens", amount: cents(liens) }, { key: "sellingCosts", label: "Cost to sell", amount: cents(selling) }]
      headline = { label: "Estimated proceeds", value: cents(value - liens - selling), unit: "usd" }
      notes.push("The value is your own estimate, not an appraisal or a market valuation.")
      break
    }
    case "closing_cost_estimate": {
      const price = num(values, "price")
      // WAVE 159 (lane 159C) — ESTIMATE MODE: the one estimate producer prices the side's lines from the rule ladder; every figure the
      // person entered replaces its line (attributed to the side they speak for), and the other entries ride as that side's own items.
      if (estimateMode) {
        if (!estimateFacts || !place) break
        const side: EstimateSide = values.side === "seller" ? "seller" : "buyer"
        const entered = (field: string, name: string): EstimateFigureOnFile | undefined => (has(values, field) ? { amount: num(values, field), source: `${name} you entered`, kind: "entered", payer: side } : undefined)
        const quotes: NonNullable<Parameters<typeof estimateClosingCosts>[0]["quotes"]> = {}
        const put = (k: keyof typeof quotes, q: EstimateFigureOnFile | undefined) => { if (q) quotes[k] = q }
        put("ownerTitle", entered("titleInsurance", "Title insurance"))
        put("settlementFee", entered("settlementFees", "Escrow / settlement / attorney fees"))
        put("recording", entered("recordingFees", "Recording fees"))
        put("transferTax", entered("transferTaxAmount", "Transfer tax"))
        if (side === "buyer") {
          put("prepaids", entered("prepaidsEscrows", "Prepaid interest, taxes and insurance"))
          // A buyer's title quote covers the lender's policy too — it is not charged a second time as its own line.
          if (has(values, "titleInsurance")) quotes.lenderTitle = { amount: 0, source: "Included in the title insurance you entered", kind: "entered", payer: "buyer" }
        }
        const otherKeys: Array<[string, string]> = [["lenderFees", "Lender fees"], ["inspections", "Inspections and appraisal"], ["otherCosts", "Other costs"], ...(side === "seller" ? [["prepaidsEscrows", "Prepaid interest, taxes and insurance"] as [string, string]] : [])]
        const loan = has(values, "loanAmount") ? num(values, "loanAmount") : null
        const est = estimateClosingCosts({
          ...estimateFacts, price, state: place.state, county: place.county, commission: null, quotes,
          otherItems: otherKeys.filter(([k]) => has(values, k)).map(([k, label]) => ({ label, amount: num(values, k), source: `${label} you entered`, side })),
          buyerFinancing: loan == null ? null : loan === 0 ? { kind: "cash" } : { kind: "loans", loans: [{ amount: loan, ratePct: has(values, "loanRatePct") ? num(values, "loanRatePct") : null }] },
        })
        const sd = side === "seller" ? est.seller : est.buyer
        lines = estimateResultLines(est, side).filter((l) => !l.key.startsWith("mortgagePayoff"))
        assumptions.push(...estimateAssumptions(est, side))
        notes.push(...estimateNotes(est, side))
        outputs = { side, totalLow: sd.costs.low, total: sd.costs.base, totalHigh: sd.costs.high, shareOfPricePct: price > 0 ? cents((sd.costs.base / price) * 100) : null, closingWindow: est.window ? `${est.window.earliest} to ${est.window.latest}` : null, review: sd.review.label }
        headline = { label: sd.costsLabel, value: sd.costs.base, unit: "usd" }
        if (side === "buyer") disclaimers.push(DISCLAIMERS.notPreapproval)
        result159 = { estimate: est, estimateSide: side }
        break
      }
      const keys = ["lenderFees", "titleInsurance", "settlementFees", "recordingFees", "prepaidsEscrows", "inspections", "otherCosts"]
      const tt = transferTax(values, ctx, price)
      if (tt && "missing" in tt) { extraMissing.push(tt.missing); break }
      if (!keys.some((k) => has(values, k)) && !tt) { extraMissing.push({ key: "costs", label: "Closing costs", message: "Enter a value: at least one closing cost from your quotes or Loan Estimate" }); break }
      if (tt) assumptions.push(tt.assumption)
      const spec2 = CALCULATOR_SPECS.closing_cost_estimate
      lines = keys.filter((k) => has(values, k)).map((k) => ({ key: k, label: spec2.fields.find((f) => f.key === k)!.label.replace(/\s*\(.*\)$/, ""), amount: cents(num(values, k)) }))
      if (tt) lines.push({ key: "transferTax", label: "Transfer tax", amount: tt.amount })
      const total = cents(lines.reduce((s, l) => s + l.amount, 0))
      outputs = { side: String(values.side), total, shareOfPricePct: price > 0 ? cents((total / price) * 100) : null }
      headline = { label: "Estimated closing costs", value: total, unit: "usd" }
      if (values.side === "buyer") disclaimers.push(DISCLAIMERS.notPreapproval)
      break
    }
    case "exchange_1031_timeline": {
      const s = citedSourceFor("exchange_1031_deadlines", "US")
      if (!s || s.rule.kind !== "statutory_days") { extraRefused.push({ key: "source", label: "Statute", reason: "the cited statute is unavailable" }); break }
      const t = String(values.relinquishedTransferDate)
      const ident = addDaysIso(t, s.rule.days.identification)
      const d180 = addDaysIso(t, s.rule.days.receipt)
      const due = typeof values.returnDueDate === "string" ? values.returnDueDate : null
      if (due && due < t) { extraRefused.push({ key: "returnDueDate", label: "Return due date", reason: "is before the transfer date" }); break }
      const receipt = due && due < d180 ? due : d180
      outputs = { identificationDeadline: ident, receiptDeadline: receipt, receiptDeadlineReason: due && due < d180 ? "your return due date comes first" : "180 days after the transfer" }
      assumptions.push({ key: "statute", label: s.label, display: `${s.rule.days.identification} and ${s.rule.days.receipt} days`, basis: "cited_source", source: sourceOf(s) })
      headline = { label: "Identify replacement property by", value: ident, unit: "date" }
      if (!due) notes.push("If your tax return (with extensions) is due before the 180th day, that earlier date is the deadline — enter it to see.")
      disclaimers.push(DISCLAIMERS.legalTax)
      break
    }
    case "investor_cash_flow": {
      const price = num(values, "purchasePrice"), down = num(values, "downPayment")
      if (down > price) { extraRefused.push({ key: "downPayment", label: "Down payment", reason: "cannot exceed the purchase price" }); break }
      const months = Math.round(num(values, "termYears") * 12)
      if (months < 1) { extraRefused.push({ key: "termYears", label: "Loan term", reason: "must be at least one month" }); break }
      const rent = num(values, "monthlyRent")
      const effectiveRent = rent * 12 * (1 - num(values, "vacancyPct") / 100)
      const maint = has(values, "maintenanceMonthly") ? num(values, "maintenanceMonthly") * 12 : (rent * 12 * num(values, "maintenancePctOfRent")) / 100
      const mgmt = (effectiveRent * num(values, "managementPctOfRent")) / 100
      const opex = taxMonthlyFor(price) * 12 + num(values, "annualInsurance") + num(values, "hoaMonthly") * 12 + maint + mgmt + num(values, "otherMonthly") * 12
      const noi = effectiveRent - opex
      const debt = monthlyPrincipalInterest(price - down, num(values, "ratePct"), months) * 12
      const cash = down + num(values, "closingCosts")
      outputs = {
        effectiveRentAnnual: cents(effectiveRent), operatingExpensesAnnual: cents(opex), netOperatingIncome: cents(noi),
        capRatePct: price > 0 ? cents((noi / price) * 100) : null, debtServiceAnnual: cents(debt),
        cashFlowAnnual: cents(noi - debt), cashFlowMonthly: cents((noi - debt) / 12),
        cashOnCashPct: cash > 0 ? cents(((noi - debt) / cash) * 100) : null,
      }
      headline = { label: "Cash flow per month", value: cents((noi - debt) / 12), unit: "usd" }
      disclaimers.push(DISCLAIMERS.investment)
      break
    }
    case "marketing_roi": {
      const spend = num(values, "spend"), leads = num(values, "leads")
      const closings = has(values, "closings") ? num(values, "closings") : (leads * num(values, "conversionPct")) / 100
      if (has(values, "closings") && closings > leads) { extraRefused.push({ key: "closings", label: "Closings", reason: "cannot exceed the leads generated" }); break }
      const revenue = closings * num(values, "revenuePerClosing")
      outputs = {
        closings: cents(closings), revenue: cents(revenue), netReturn: cents(revenue - spend),
        roiPct: spend > 0 ? cents(((revenue - spend) / spend) * 100) : null,
        costPerLead: leads > 0 ? cents(spend / leads) : null, costPerClosing: closings > 0 ? cents(spend / closings) : null,
      }
      headline = { label: "Return on marketing spend", value: spend > 0 ? cents(((revenue - spend) / spend) * 100) : null, unit: "percent" }
      if (!(spend > 0)) notes.push("With no spend entered there is no return ratio to compute.")
      break
    }
    case "relocation_budget": {
      const items: Array<[string, string, number]> = [
        ["movers", "Movers or truck", num(values, "movers")], ["packing", "Packing supplies", num(values, "packing")], ["travel", "Travel", num(values, "travel")],
        ["temporaryHousing", "Temporary housing", num(values, "temporaryHousingMonthly") * num(values, "temporaryHousingMonths")],
        ["storage", "Storage", num(values, "storageMonthly") * num(values, "storageMonths")],
        ["deposits", "Deposits", num(values, "deposits")], ["utilitiesSetup", "Utility connections", num(values, "utilitiesSetup")], ["otherCosts", "Other", num(values, "otherCosts")],
      ]
      const entered = CALCULATOR_SPECS.relocation_budget.fields.some((f) => has(values, f.key))
      if (!entered) { extraMissing.push({ key: "costs", label: "Relocation costs", message: "Enter a value: at least one moving cost from your quotes" }); break }
      if (has(values, "temporaryHousingMonthly") !== has(values, "temporaryHousingMonths")) { extraMissing.push({ key: "temporaryHousing", label: "Temporary housing", message: "Enter a value: both the monthly cost and the number of months of temporary housing" }); break }
      if (has(values, "storageMonthly") !== has(values, "storageMonths")) { extraMissing.push({ key: "storage", label: "Storage", message: "Enter a value: both the monthly cost and the number of months of storage" }); break }
      lines = items.map(([key, label, amount]) => ({ key, label, amount: cents(amount) }))
      const total = cents(lines.reduce((s, l) => s + l.amount, 0))
      outputs = { total }
      headline = { label: "Relocation budget", value: total, unit: "usd" }
      break
    }
    case "carry_cost": {
      const m = num(values, "months")
      if (m < 1) { extraRefused.push({ key: "months", label: "Months", reason: "must be at least one month" }); break }
      lines = [
        { key: "propertyTax", label: "Property tax", amount: num(values, "annualPropertyTax") / 12 },
        { key: "insurance", label: "Insurance", amount: num(values, "annualInsurance") / 12 },
        { key: "hoa", label: "HOA", amount: num(values, "hoaMonthly") },
        { key: "utilities", label: "Utilities", amount: num(values, "utilitiesMonthly") },
        { key: "maintenance", label: "Maintenance", amount: num(values, "maintenanceMonthly") },
        { key: "mortgage", label: "Mortgage payment", amount: num(values, "mortgagePaymentMonthly") },
      ].map((l) => ({ ...l, amount: cents(l.amount) }))
      const monthly = cents(lines.reduce((s, l) => s + l.amount, 0))
      outputs = { monthlyCarry: monthly, totalCarry: cents(monthly * m), months: m }
      headline = { label: `Carry cost over ${m} month${m === 1 ? "" : "s"}`, value: cents(monthly * m), unit: "usd" }
      break
    }
  }
  if (extraMissing.length || extraRefused.length) return refusal(kind, extraMissing, extraRefused)
  const bad = finiteOr(outputs, lines)
  if (bad) return refusal(kind, [], [{ key: bad, label: bad, reason: "the result is outside the range this calculator can represent — check the inputs" }])
  if (audience === "public") disclaimers.push(DISCLAIMERS.equalHousing)
  return {
    ok: true, kind: spec.kind, title: spec.title, audience, period: spec.period, headline,
    outputs, lines, assumptions, notes, disclaimers, engineVersion: CALCULATOR_ENGINE_VERSION,
    ...(result159 ? { estimate: result159.estimate, estimateSide: result159.estimateSide } : {}),
  }
}

/** PURE. The calculator spec for a kind, or null. */
export function calculatorSpec(kind: string): CalculatorSpec | null {
  return (CALCULATOR_KINDS as readonly string[]).includes(kind) ? CALCULATOR_SPECS[kind as CalculatorKind] : null
}

// TOMBSTONE (wave 158, 158F follow-up): `scenarioPrice(base, offsetPct)` stood here — an unlabelled ±5% multiplier that four seller
// surfaces printed as "Quick Sale" / "Premium" / "Conservative" / "Optimistic". SURVIVOR: lib/offers/net-sheet-calc.ts:843
// sellerNetPricePoints — the CMA's own low / recommended / high where the range exists, else ±5% of the typed price LABELLED an
// illustration of that price.

// TOMBSTONE (wave 158, integration) — `sellerNetScenario` (with its `SellerNetScenario` / `SellerNetScenarioInput` shape, merged here
// from lib/cma/net-sheet-math.ts in 156H round 4) stood here: a named-scenario adapter over runCalculator("seller_net_sheet"). After
// lane 158F every seller net-sheet surface calls the one producer directly and no product code called this (only guards and a
// canary). SURVIVOR: lib/offers/net-sheet-calc.ts:892 buildSellerNetOptions — for the same facts it prints each provided line with
// its source (a credit to the seller adds, a fee / prorated tax / seller concession deducts), and a figure nobody gave (commission,
// closing quote, payoff) is NOT PROVIDED with an ask and the total is labelled BEFORE it, never $0. The engine's own front door
// (runCalculator above) still refuses a missing commission or title quote with a null net and keeps internal terms out of a public
// estimate.
