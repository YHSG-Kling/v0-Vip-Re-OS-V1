#!/usr/bin/env tsx
/**
 * scripts/wave159-c-guard.ts — wave 159, lane 159C. ONE ESTIMATED CLOSING COST, DRIVEN (acceptance 20–31, plus 61).
 *
 * Owner (2026-12-04, verbatim): "the net sheet for a cma or a calculator needs to make a very close estimate for the closing costs
 * for that county/state because everything is an estimate because the dates of procurement are unknown until an executed contract
 * is in place."
 *
 * What runs is the PRODUCT: lib/offers/net-sheet-calc.ts estimateClosingCosts (THE one producer) and estimatePanelRows (the one set
 * of printed words), buildSellerNetOptions({ estimate }) (how the CMA tab, the portal calculator and the saved seller CMA reach it),
 * lib/calculators/engine.ts runCalculator (estimate mode), lib/calculators/artifact.ts computeCalculatorArtifact (the PUBLIC lead
 * magnet, on the in-memory client with a counted event seam), lib/documents/client-pdf.ts netSheetPdfSpec (the print), and
 * lib/offers/buyer-closing-costs.ts (the disclaimer it now shares). No clock: every estimate carries asOf = 2026-12-04.
 *   T20 three-plus states and five Florida counties   T21 a dated quote on file wins; an undated one is refused
 *   T22 the closing window is computed over and shown T23 commission: example vs signed vs none
 *   T24 concessions are read before the totals        T25 a missing payoff is a badge, never a figure, never "net"
 *   T26 exact cents: the lines sum to the totals      T27 county property-tax proration
 *   T28 buyer vs seller by county custom              T29 badges + NEEDS_AGENT_REVIEW
 *   T30 the lead magnet and every surface use the same producer
 *   T31 after an executed contract, actual dates and figures replace the estimate
 *   A61 a recorded mortgage balance is labelled a balance and never used as the payoff (seller-cma.ts, net-sheet-tab.tsx)
 *   DSC one estimate-disclaimer set, draft-marked; the former spellings in files this lane owns are gone (stripped source)
 *   SRC every rule row is cited (https URL, read date, effective date, confidence); no ungrounded percentage in the producer
 *
 * RED AT BASE: W159C_ROOT=<base tree> runs the same checks against the pre-wave tree.
 * Writes nothing (no file output at all). BLIND SPOTS: printed at the end.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { stripComments, blankStrings } from "./strip-comments"
import { mentionsFigure, figureFinderControl } from "./figure-absence"
import { memSupabase } from "./in-memory-supabase"

const ROOT = process.env.W159C_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))
function attempt<T>(fn: () => T): T | { __threw: string } { try { return fn() } catch (e) { return { __threw: (e as Error)?.message ?? String(e) } } }
const threw = (v: unknown): v is { __threw: string } => !!v && typeof v === "object" && "__threw" in (v as object)
const ok = <T,>(v: T | { __threw: string } | undefined | null): v is T => v != null && !threw(v)

// ── seams (installed BEFORE any product module loads) ────────────────────────────────────────────────────────────────────
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/server": "export async function createClient(){ throw new Error('no session client in this guard') }",
  "@/lib/supabase/service": "export function createServiceClient(){ throw new Error('no service client in this guard') }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) {
    const p = join(ROOT, c)
    if (existsSync(p) && !statSync(p).isDirectory()) return p
  }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
const tryLoad = async (p: string): Promise<any> => {
  if (!existsSync(join(ROOT, p))) { console.log(`  · ${p} is absent in this tree`); return {} }
  try { return await quiet(() => import(pathToFileURL(join(ROOT, p)).href)) } catch (e) { console.log(`  · ${p} could not be loaded here: ${(e as Error)?.message?.slice(0, 200)}`); return {} }
}

// ── exact cents ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const cents = (n: number) => Math.round(n * 100)
const sameCents = (a: unknown, b: number) => typeof a === "number" && cents(a) === cents(b)
const rangeIs = (r: any, low: number, base: number, high: number) => !!r && sameCents(r.low, low) && sameCents(r.base, base) && sameCents(r.high, high)
const flatIs = (r: any, n: number) => rangeIs(r, n, n, n)
const lineOf = (e: any, key: string) => (e?.lines ?? []).find((l: any) => l.key === key)
/** Integer-cent sum of every line's share for a side — compared with the side's printed total EXACTLY. */
function sideSum(e: any, side: "seller" | "buyer") {
  const t = { low: 0, base: 0, high: 0 }
  for (const l of e?.lines ?? []) {
    if (l.key === "mortgagePayoff") continue
    const r = l[side]
    if (!r || !(l.sides ?? []).includes(side)) continue
    t.low += cents(r.low); t.base += cents(r.base); t.high += cents(r.high)
  }
  return t
}
const sumsMatch = (e: any, side: "seller" | "buyer") => { const s = sideSum(e, side), c = e?.[side]?.costs; return !!c && s.low === cents(c.low) && s.base === cents(c.base) && s.high === cents(c.high) }

const AS_OF = "2026-12-04"
const W = { earliest: "2027-02-01", latest: "2027-03-15", source: "the expected closing dates the agent entered" }
const W_YEAR_END = { earliest: "2026-12-15", latest: "2027-01-20", source: "the expected closing dates the agent entered" }

async function main() {
  console.log(`wave159-c guard — ROOT=${ROOT}`)
  const NS = await tryLoad("lib/offers/net-sheet-calc.ts")
  const RS = await tryLoad("lib/calculators/rate-sources.ts")
  const E = await tryLoad("lib/calculators/engine.ts")
  const ART = await tryLoad("lib/calculators/artifact.ts")
  const PDF = await tryLoad("lib/documents/client-pdf.ts")
  const BCC = await tryLoad("lib/offers/buyer-closing-costs.ts")
  const has = typeof NS.estimateClosingCosts === "function" && typeof NS.resolveSellerCommissionTerm === "function"
  check("the ONE producer exists: lib/offers/net-sheet-calc.ts exports estimateClosingCosts and estimatePanelRows", has && typeof NS.estimatePanelRows === "function")
  const est = (input: Record<string, unknown>) => (has ? attempt(() => NS.estimateClosingCosts({ asOf: AS_OF, ...input })) : { __threw: "estimateClosingCosts absent" }) as any
  const example = (pct: number) => (has ? NS.resolveSellerCommissionTerm({ enteredPct: pct }) : null)

  // ── the golden scenarios (each figure below is derived by hand in the comment beside it) ──────────────────────────────────
  const santaRosa = est({ price: 400000, state: "FL", county: "Santa Rosa", closingWindow: W, commission: example(5), payoffs: [{ amount: 212345.67, source: "Lender payoff statement" }], annualPropertyTax: { amount: 3650, source: "Santa Rosa County tax bill" }, propertyType: "single_family" })
  const okaloosa = est({ price: 350000, state: "FL", county: "Okaloosa", closingWindow: W, commission: example(5), payoffs: [], buyerFinancing: { kind: "cash" }, annualPropertyTax: { amount: 2900, source: "Okaloosa County tax bill" }, propertyType: "single_family" })
  const escambia = est({ price: 289900, state: "FL", county: "Escambia County", closingWindow: W, commission: example(5), payoffs: [{ amount: 100000.01, source: "First mortgage payoff statement" }, { amount: 25000.5, source: "Home-equity line payoff statement" }], buyerFinancing: { kind: "loans", loans: [{ amount: 231920, ratePct: 6.75 }, { amount: 28990, ratePct: 8.5 }] }, propertyType: "single_family" })
  const walton = est({ price: 1250000, state: "FL", county: "Walton", closingWindow: W, commission: example(5), payoffs: [], hoa: { amount: 450, source: "HOA estoppel letter" }, concessions: { amount: 7500, source: "The buyer's offer" }, propertyType: "condo" })
  const miamiSfr = est({ price: 500000, state: "FL", county: "Miami-Dade", closingWindow: W, commission: example(5), payoffs: [], propertyType: "single_family" })
  const miamiLand = est({ price: 500000, state: "FL", county: "Miami-Dade", closingWindow: W, commission: example(5), payoffs: [], propertyType: "vacant_land" })
  const harris = est({ price: 375000, state: "TX", county: "Harris", closingWindow: W_YEAR_END, commission: example(5), payoffs: [], buyerFinancing: { kind: "cash" }, annualPropertyTax: { amount: 9125, source: "Harris County tax statement" }, propertyType: "single_family" })
  const philly = est({ price: 300000, state: "PA", county: null, municipality: "Philadelphia", closingWindow: W, commission: example(5), payoffs: [], propertyType: "single_family" })
  const seattle = est({ price: 800000, state: "WA", county: "King", municipality: "Seattle", closingWindow: W_YEAR_END, commission: example(5), payoffs: [], propertyType: "single_family" })
  const afterContract = est({ price: 400000, state: "FL", county: "Santa Rosa", closingWindow: W, executedContract: { closingDate: "2027-02-26", price: 395000, source: "Executed contract, 2027-01-10" }, commission: example(5), payoffs: [{ amount: 212345.67, source: "Lender payoff statement" }], quotes: { ownerTitle: { amount: 2050, source: "Title company quote", kind: "quote", date: "2027-01-12" }, settlementFee: { amount: 695, source: "Settlement agent quote", kind: "quote", date: "2027-01-12" }, recording: { amount: 0, source: "Settlement statement", kind: "document" } }, annualPropertyTax: { amount: 3650, source: "Santa Rosa County tax bill" }, propertyType: "single_family" })
  const noPayoff = est({ price: 400000, state: "FL", county: "Santa Rosa", commission: example(5) })
  const recorded = est({ price: 400000, state: "FL", county: "Santa Rosa", commission: example(5), recordedBalance: { amount: 180000, source: "the mortgage balance recorded on the saved net sheet" } })
  const noCommission = est({ price: 400000, state: "FL", county: "Santa Rosa", commission: null, payoffs: [] })
  const signed = est({ price: 400000, state: "FL", county: "Santa Rosa", payoffs: [], commission: has ? NS.resolveSellerCommissionTerm({ signed: { ratePct: 4.5, label: "Signed listing agreement — 4.5%" } }) : null })
  const undated = est({ price: 400000, state: "FL", county: "Santa Rosa", commission: null, quotes: { ownerTitle: { amount: 1999, source: "Title company quote", kind: "quote" } } })
  const dated = est({ price: 400000, state: "FL", county: "Santa Rosa", commission: null, quotes: { ownerTitle: { amount: 1999, source: "Title company quote", kind: "quote", date: "2026-12-01" } } })
  const noCounty = est({ price: 400000, state: "FL", county: null, commission: example(5), payoffs: [] })
  const GOLDENS: Array<[string, any]> = [["Santa Rosa", santaRosa], ["Okaloosa", okaloosa], ["Escambia", escambia], ["Walton", walton], ["Miami-Dade single-family", miamiSfr], ["Miami-Dade vacant land", miamiLand], ["Harris TX", harris], ["Philadelphia PA", philly], ["Seattle WA", seattle], ["after contract", afterContract]]

  section("T20 — three-plus states and five Florida counties, each from its own cited rule")
  // FL deed stamps: $0.70 per $100 (s. 201.02) → 400000 → 2800; 350000 → 2450; 289900 → 2029.30; 1250000 → 8750.
  check("Santa Rosa: deed stamps $2,800.00 (state rule, cited)", flatIs(lineOf(santaRosa, "transferTax")?.seller, 2800) && lineOf(santaRosa, "transferTax")?.tier === "state_rule", lineOf(santaRosa, "transferTax"))
  check("Okaloosa: deed stamps $2,450.00", flatIs(lineOf(okaloosa, "transferTax")?.seller, 2450), lineOf(okaloosa, "transferTax"))
  check("Escambia (\"Escambia County\" spelling): deed stamps $2,029.30", flatIs(lineOf(escambia, "transferTax")?.seller, 2029.3), lineOf(escambia, "transferTax"))
  check("Walton: deed stamps $8,750.00", flatIs(lineOf(walton, "transferTax")?.seller, 8750), lineOf(walton, "transferTax"))
  // Miami-Dade: $0.60 per $100 (county rule) → 3000; surtax $0.45 per $100 on other than a single-family dwelling → 2250.
  check("Miami-Dade: deed stamps $3,000.00 from the COUNTY rule (not the state's 0.70)", flatIs(lineOf(miamiSfr, "transferTax")?.seller, 3000) && lineOf(miamiSfr, "transferTax")?.tier === "county_rule", lineOf(miamiSfr, "transferTax"))
  check("Miami-Dade: the surtax is $0 for a single-family dwelling and $2,250.00 for vacant land (property type decides)", flatIs(lineOf(miamiSfr, "transferSurtax")?.seller, 0) && flatIs(lineOf(miamiLand, "transferSurtax")?.seller, 2250), [lineOf(miamiSfr, "transferSurtax"), lineOf(miamiLand, "transferSurtax")])
  // FL promulgated owner's policy (69O-186.003): 5.75/thousand to 100k + 5.00/thousand above → 400k: 575+1500 = 2075; 350k: 1825; 289,900: 1524.50; 1.25M: 575+4500+(250k×2.50/1000=625)=5700.
  check("FL promulgated title premium: Santa Rosa $2,075.00 · Okaloosa $1,825.00 · Escambia $1,524.50 · Walton $5,700.00 (seller pays in the panhandle)", flatIs(lineOf(santaRosa, "ownerTitle")?.seller, 2075) && flatIs(lineOf(okaloosa, "ownerTitle")?.seller, 1825) && flatIs(lineOf(escambia, "ownerTitle")?.seller, 1524.5) && flatIs(lineOf(walton, "ownerTitle")?.seller, 5700), ["ownerTitle", lineOf(santaRosa, "ownerTitle")?.seller, lineOf(okaloosa, "ownerTitle")?.seller, lineOf(escambia, "ownerTitle")?.seller, lineOf(walton, "ownerTitle")?.seller])
  check("TX (Harris): no transfer tax — $0 from the Texas Constitution row, not a regional percentage", flatIs(lineOf(harris, "transferTax")?.seller, 0) && /tlc\.texas\.gov/.test(lineOf(harris, "transferTax")?.source?.url ?? ""), lineOf(harris, "transferTax"))
  check("TX (Harris): the TDI promulgated owner's policy $2,139.00 (state rule)", flatIs(lineOf(harris, "ownerTitle")?.seller, 2139) && lineOf(harris, "ownerTitle")?.tier === "state_rule", lineOf(harris, "ownerTitle"))
  // PA 1% state realty transfer tax split → 1500 each; Philadelphia 3.578% split → 5367 each.
  check("PA (Philadelphia): state 1% split $1,500.00 each side; city 3.578% split $5,367.00 each side (municipality rule)", flatIs(lineOf(philly, "transferTax")?.seller, 1500) && flatIs(lineOf(philly, "transferTax")?.buyer, 1500) && flatIs(lineOf(philly, "localTransferTax")?.seller, 5367) && flatIs(lineOf(philly, "localTransferTax")?.buyer, 5367) && lineOf(philly, "localTransferTax")?.tier === "municipality_rule", [lineOf(philly, "transferTax"), lineOf(philly, "localTransferTax")])
  // WA graduated REET: 2026 tiers 1.1% to 525,000 + 1.28% → 9295.00; 2027 tiers (first tier to 551,000) → 9248.20; the window crosses 2027-01-01.
  check("WA (Seattle): graduated REET $9,248.20 – $9,295.00 because the window crosses the 2027-01-01 threshold change; local 0.5% $4,000.00; technology fee $5.00", rangeIs(lineOf(seattle, "transferTax")?.seller, 9248.2, 9248.2, 9295) && flatIs(lineOf(seattle, "localTransferTax")?.seller, 4000) && flatIs(lineOf(seattle, "stateTechnologyFee")?.seller, 5), [lineOf(seattle, "transferTax")?.seller, lineOf(seattle, "localTransferTax")?.seller, lineOf(seattle, "stateTechnologyFee")?.seller])
  const states = new Set(GOLDENS.filter(([, e]) => ok(e)).map(([, e]) => e.jurisdiction?.state))
  const flCounties = new Set(GOLDENS.filter(([, e]) => ok(e) && e.jurisdiction?.state === "FL").map(([, e]) => String(e.jurisdiction?.county ?? "").toLowerCase()))
  check(`coverage: ${states.size} states (FL + TX + PA + WA) and ${flCounties.size} Florida counties computed`, states.size >= 4 && flCounties.size >= 5, { states: [...states], flCounties: [...flCounties] })

  section("T21 — a dated quote on file replaces its line; an undated one is refused and the estimate stands")
  check("a DATED owner's-title quote replaces the estimate (tier quote on file, its source and date printed)", lineOf(dated, "ownerTitle")?.tier === "quote_on_file" && flatIs(lineOf(dated, "ownerTitle")?.seller, 1999) && /Title company quote, 2026-12-01/.test(lineOf(dated, "ownerTitle")?.source?.name ?? ""), lineOf(dated, "ownerTitle"))
  check("an UNDATED quote is refused in plain words (no input key shown) and the rule estimate stands", (undated?.refusals ?? []).some((r: string) => /owner's title insurance quote has no date/.test(r)) && !(undated?.refusals ?? []).some((r: string) => /\bownerTitle\b/.test(r)) && lineOf(undated, "ownerTitle")?.tier !== "quote_on_file" && flatIs(lineOf(undated, "ownerTitle")?.seller, 2075), { refusals: undated?.refusals, line: lineOf(undated, "ownerTitle") })
  check("…POSITIVE CONTROL: the dated twin of that quote carries no refusal", ok(dated) && (dated.refusals ?? []).length === 0, dated?.refusals)

  section("T22 — date-dependent lines are computed over a plausible closing window, and the window is shown")
  check("an entered window is printed with its dates and source", santaRosa?.window?.label === `Closing window 2027-02-01 to 2027-03-15 — ${W.source}` && santaRosa?.window?.basis === "entered" && santaRosa?.window?.base === "2027-02-22", santaRosa?.window)
  check("no dates and no contract → a window ASSUMED 30 to 60 days after the estimate date, and it says so", noPayoff?.window?.basis === "assumed" && noPayoff?.window?.earliest === "2027-01-03" && noPayoff?.window?.latest === "2027-02-02" && /ASSUMED \(30 to 60 days after 2026-12-04\)/.test(noPayoff?.window?.label ?? ""), noPayoff?.window)
  const pr = lineOf(santaRosa, "propertyTaxProration")
  check("the proration is a RANGE over the window with its reason (low = earliest day, high = latest day)", pr?.category === "date_dependent" && cents(pr?.seller?.low) < cents(pr?.seller?.high) && /2027-02-01 to 2027-03-15/.test(pr?.rangeWhy ?? ""), pr)
  const panelSR = ok(santaRosa) && typeof NS.estimatePanelRows === "function" ? attempt(() => NS.estimatePanelRows(santaRosa, "seller")) : null
  check("the printed panel shows the same window text", ok(panelSR) && (panelSR as any).windowText === santaRosa?.window?.label, (panelSR as any)?.windowText)
  const badDay = est({ price: 400000, state: "FL", county: "Santa Rosa", asOf: "2026-02-30", commission: null, payoffs: [] })
  check("an impossible estimate date assumes NO window: the proration is unavailable with a badge, never a guessed date", badDay?.window === null && lineOf(badDay, "propertyTaxProration")?.seller === null && !!lineOf(badDay, "propertyTaxProration")?.badge, { window: badDay?.window, line: lineOf(badDay, "propertyTaxProration") })

  section("T23 — commission is an example unless a signed agreement exists; none is never a figure")
  check("an entered 5% is labelled an example (tier entered) — $20,000.00 on $400,000", lineOf(santaRosa, "commission")?.tier === "entered" && flatIs(lineOf(santaRosa, "commission")?.seller, 20000) && /example/i.test(`${lineOf(santaRosa, "commission")?.label} ${lineOf(santaRosa, "commission")?.note}`), lineOf(santaRosa, "commission"))
  check("a SIGNED 4.5% is the signed agreement — $18,000.00 at high confidence", lineOf(signed, "commission")?.tier === "signed_agreement" && flatIs(lineOf(signed, "commission")?.seller, 18000) && lineOf(signed, "commission")?.confidence === "high", lineOf(signed, "commission"))
  check("no commission → no figure: the line is unavailable and the proceeds are BEFORE commission (never a house rate)", lineOf(noCommission, "commission")?.seller === null && /BEFORE commission/.test(noCommission?.seller?.proceedsLabel ?? "") && noCommission?.seller?.isNet === false, { line: lineOf(noCommission, "commission"), label: noCommission?.seller?.proceedsLabel })

  section("T24 — concessions are read before the totals")
  check("Walton: a $7,500.00 concession is a seller cost and a buyer credit of the same amount", flatIs(lineOf(walton, "sellerConcessions")?.seller, 7500) && flatIs(lineOf(walton, "sellerConcessions")?.buyer, -7500), lineOf(walton, "sellerConcessions"))
  check("…and it is INSIDE the totals: seller costs $86,249.32 / $87,308.22 / $88,502.00; proceeds $1,161,498.00 / $1,162,691.78 / $1,163,750.68", rangeIs(walton?.seller?.costs, 86249.32, 87308.22, 88502) && rangeIs(walton?.seller?.proceeds, 1161498, 1162691.78, 1163750.68), { costs: walton?.seller?.costs, proceeds: walton?.seller?.proceeds })
  check("…HOA charges from the estoppel letter ride as a figure on file", flatIs(lineOf(walton, "hoa")?.seller, 450), lineOf(walton, "hoa"))

  section("T25 / A61 — a missing payoff is a badge, never a figure, and never \"net\"")
  const po = lineOf(noPayoff, "mortgagePayoff")
  check("payoff not provided → no amount, the badge \"Payoff statement needed\", proceeds labelled BEFORE mortgage payoff, not net", po?.seller === null && /Payoff statement needed/.test(po?.badge ?? "") && /^Estimated proceeds BEFORE mortgage payoff/.test(noPayoff?.seller?.proceedsLabel ?? "") && noPayoff?.seller?.isNet === false && noPayoff?.seller?.payoffs === null, { po, label: noPayoff?.seller?.proceedsLabel })
  const panelNP = ok(noPayoff) && typeof NS.estimatePanelRows === "function" ? attempt(() => NS.estimatePanelRows(noPayoff, "seller")) : null
  const npRow = ok(panelNP) ? (panelNP as any).rows.find((r: any) => /payoff/i.test(r.label)) : null
  check("the printed row says \"Not available\" with its badge — never \"$0\"", npRow?.amount === "Not available" && /Payoff statement needed/.test(npRow?.badge ?? "") && !mentionsFigure(String(npRow?.amount ?? ""), /\$0(?![\d,.])/), npRow)
  const rb = lineOf(recorded, "mortgagePayoff")
  const wrongIfBalanceUsed = ok(recorded) ? (cents(recorded.seller.proceeds.base) - 18000000) / 100 : NaN
  check("A61: a RECORDED balance of $180,000.00 is named as a balance, NOT used as the payoff (no amount, still BEFORE payoff)", rb?.seller === null && /recorded mortgage balance of \$180,000\.00/.test(rb?.badge ?? "") && /is a balance, not a payoff/.test(rb?.badge ?? "") && recorded?.seller?.payoffs === null && /BEFORE mortgage payoff/.test(recorded?.seller?.proceedsLabel ?? ""), rb)
  check("A61: the proceeds a balance-as-payoff would give appear nowhere in the estimate", ok(recorded) && Number.isFinite(wrongIfBalanceUsed) && !mentionsFigure(JSON.stringify(recorded), String(wrongIfBalanceUsed)), wrongIfBalanceUsed)
  check("two payoffs are summed to the cent: $100,000.01 + $25,000.50 = $125,000.51", sameCents(escambia?.seller?.payoffs, 125000.51), escambia?.seller?.payoffs)
  check("owned free and clear (payoffs: []) prints \"None\", and only then may the proceeds be called net", flatIs(lineOf(okaloosa, "mortgagePayoff")?.seller, 0) && okaloosa?.seller?.isNet === true && /^Estimated net to the seller/.test(okaloosa?.seller?.proceedsLabel ?? ""), { line: lineOf(okaloosa, "mortgagePayoff"), label: okaloosa?.seller?.proceedsLabel })
  // A61 at the two producers 159H named: the payoff must never fall back to the recorded balance (stripped code, strings blanked).
  const BAL_AS_PAYOFF = /\b\w*[pP]ayoff\w*\s*(?:\?\?|\|\|)\s*[\w?.]*[bB]alance\b/
  const specimenHit = BAL_AS_PAYOFF.test(blankStrings(stripComments(`put("mortgagePayoff", params.mortgagePayoffAmount ?? params.mortgageBalance, "x")`))) && BAL_AS_PAYOFF.test(blankStrings(stripComments("useState(blankOr(latestNetSheet?.mortgage_payoff_amount ?? latestNetSheet?.mortgage_balance))")))
  const specimenTombstone = !BAL_AS_PAYOFF.test(blankStrings(stripComments("// TOMBSTONE: `params.mortgagePayoffAmount ?? params.mortgageBalance` priced a balance\nconst x = 1")))
  check("…POSITIVE CONTROL: the finder sees both shapes 159H reported in code, and not inside a tombstone comment", specimenHit && specimenTombstone)
  for (const f of ["app/actions/seller-cma.ts", "app/dashboard/listings/[id]/cma/tabs/net-sheet-tab.tsx"]) {
    const src = raw(f)
    check(`A61: ${f} never prices the recorded balance as the payoff, and hands the balance to the producer as recordedBalance`, !!src && !BAL_AS_PAYOFF.test(blankStrings(stripComments(src))) && /recordedBalance/.test(stripComments(src)), BAL_AS_PAYOFF.exec(blankStrings(stripComments(src)))?.[0] ?? "(absent file or no recordedBalance)")
  }

  section("T26 — exact cents: every side's lines sum to its total; proceeds = price − costs − payoffs")
  for (const [name, e] of GOLDENS) {
    const p = ok(e) ? e.price : NaN, po2 = ok(e) ? cents(e.seller.payoffs ?? 0) : NaN
    check(`${name}: seller and buyer line shares sum to the printed totals to the cent; proceeds low/base/high = price − costs high/base/low − payoffs`,
      ok(e) && sumsMatch(e, "seller") && sumsMatch(e, "buyer") && cents(e.seller.proceeds.low) === cents(p) - cents(e.seller.costs.high) - po2 && cents(e.seller.proceeds.base) === cents(p) - cents(e.seller.costs.base) - po2 && cents(e.seller.proceeds.high) === cents(p) - cents(e.seller.costs.low) - po2,
      ok(e) ? { seller: [sideSum(e, "seller"), e.seller.costs], buyer: [sideSum(e, "buyer"), e.buyer.costs] } : e)
  }
  // Escambia, two new loans: note stamps 0.35/100 on 260,910 → 2,609.10 → rounded up to 2,610 units → 913.50; intangible 2 mills → 521.82.
  check("Escambia penny lines: note stamps $913.50, intangible tax $521.82 (buyer), recording $183.00 – $463.50", flatIs(lineOf(escambia, "noteStamps")?.buyer, 913.5) && flatIs(lineOf(escambia, "intangibleTax")?.buyer, 521.82) && rangeIs(lineOf(escambia, "recording")?.buyer, 183, 276.5, 463.5), [lineOf(escambia, "noteStamps")?.buyer, lineOf(escambia, "intangibleTax")?.buyer, lineOf(escambia, "recording")?.buyer])
  check("Escambia totals: seller $18,745.77 / $19,260.18 / $19,826.61; proceeds $145,072.88 / $145,639.31 / $146,153.72; buyer $1,617.15 / $2,547.92 / $4,440.70", rangeIs(escambia?.seller?.costs, 18745.77, 19260.18, 19826.61) && rangeIs(escambia?.seller?.proceeds, 145072.88, 145639.31, 146153.72) && rangeIs(escambia?.buyer?.costs, 1617.15, 2547.92, 4440.7), { s: escambia?.seller?.costs, p: escambia?.seller?.proceeds, b: escambia?.buyer?.costs })
  check("Okaloosa totals: seller $22,521.30 / $23,038.15 / $23,582.00; proceeds $326,418.00 / $326,961.85 / $327,478.70", rangeIs(okaloosa?.seller?.costs, 22521.3, 23038.15, 23582) && rangeIs(okaloosa?.seller?.proceeds, 326418, 326961.85, 327478.7), { s: okaloosa?.seller?.costs, p: okaloosa?.seller?.proceeds })
  check("Santa Rosa proceeds $160,822.33 / $161,409.33 / $161,969.33", rangeIs(santaRosa?.seller?.proceeds, 160822.33, 161409.33, 161969.33), santaRosa?.seller?.proceeds)
  check("Seattle seller costs $56,253.20 / $57,703.20 / $59,200.00 · Philadelphia $22,517.00 / $22,992.00 / $23,467.00", rangeIs(seattle?.seller?.costs, 56253.2, 57703.2, 59200) && rangeIs(philly?.seller?.costs, 22517, 22992, 23467), { wa: seattle?.seller?.costs, pa: philly?.seller?.costs })

  section("T27 — county property-tax proration (arrears, actual days from 1 January)")
  // 3650/365 = 10.00 a day: Feb 1 → 31 days 310.00; Feb 22 (window midpoint) → 52 days 520.00; Mar 15 → 73 days 730.00.
  check("Santa Rosa bill $3,650: $310.00 / $520.00 / $730.00 over 2027-02-01 … 2027-03-15", rangeIs(lineOf(santaRosa, "propertyTaxProration")?.seller, 310, 520, 730), lineOf(santaRosa, "propertyTaxProration")?.seller)
  // 2900 × 31/365 = 246.30; × 52/365 = 413.15; × 73/365 = 580.00.
  check("Okaloosa bill $2,900: $246.30 / $413.15 / $580.00", rangeIs(lineOf(okaloosa, "propertyTaxProration")?.seller, 246.3, 413.15, 580), lineOf(okaloosa, "propertyTaxProration")?.seller)
  check("Escambia with NO bill: a regional-default band at LOW confidence with the badge \"Tax bill needed\"", lineOf(escambia, "propertyTaxProration")?.tier === "regional_default" && lineOf(escambia, "propertyTaxProration")?.confidence === "low" && /Tax bill needed/.test(lineOf(escambia, "propertyTaxProration")?.badge ?? ""), lineOf(escambia, "propertyTaxProration"))
  check("Harris TX across the year end: the seller's arrears share runs $25.00 – $9,125.00 and the buyer receives it as a credit", rangeIs(lineOf(harris, "propertyTaxProration")?.seller, 25, 50, 9125) && rangeIs(lineOf(harris, "propertyTaxProration")?.buyer, -9125, -50, -25), lineOf(harris, "propertyTaxProration"))

  section("T28 — buyer vs seller by county custom")
  const mdTitle = lineOf(miamiSfr, "ownerTitle")
  check("Miami-Dade: the BUYER pays the owner's policy by custom ($2,575.00 low end), the seller's share is $0", mdTitle?.payer === "buyer" && flatIs(mdTitle?.seller, 0) && sameCents(mdTitle?.buyer?.low, 2575), mdTitle)
  const mdPanel = ok(miamiSfr) && typeof NS.estimatePanelRows === "function" ? attempt(() => NS.estimatePanelRows(miamiSfr, "seller")) : null
  check("…and the seller's sheet prints \"Paid by the buyer by custom\", not \"$0\"", ok(mdPanel) && (mdPanel as any).rows.some((r: any) => /owner/i.test(r.label) && r.amount === "Paid by the buyer by custom"), ok(mdPanel) ? (mdPanel as any).rows.map((r: any) => [r.label, r.amount]) : mdPanel)
  check("…POSITIVE CONTROL: in Santa Rosa (seller custom) the same line is the seller's $2,075.00", lineOf(santaRosa, "ownerTitle")?.payer === "seller" && flatIs(lineOf(santaRosa, "ownerTitle")?.buyer, 0))
  const srBuyer = ok(santaRosa) && typeof NS.estimatePanelRows === "function" ? attempt(() => NS.estimatePanelRows(santaRosa, "buyer")) : null
  check("…and the Santa Rosa BUYER's sheet prints the owner's policy as \"Paid by the seller by custom\"", ok(srBuyer) && (srBuyer as any).rows.some((r: any) => /owner/i.test(r.label) && r.amount === "Paid by the seller by custom"), ok(srBuyer) ? (srBuyer as any).rows.map((r: any) => [r.label, r.amount]) : srBuyer)
  check("Miami-Dade's conflicting custom carries the badge \"Who pays needs confirming\"", /Who pays needs confirming/.test(mdTitle?.badge ?? ""), mdTitle?.badge)
  check("Escambia: the buyer's loan lines (note stamps, intangible tax, prepaid interest) are the buyer's only; the buyer's subtotal is BEFORE the lender's title policy", flatIs(lineOf(escambia, "noteStamps")?.seller, 0) && flatIs(lineOf(escambia, "intangibleTax")?.seller, 0) && rangeIs(lineOf(escambia, "prepaidInterest")?.buyer, 49.64, 347.48, 1538.85) && /BEFORE lender's title policy/.test(escambia?.buyer?.costsLabel ?? ""), { costsLabel: escambia?.buyer?.costsLabel, pi: lineOf(escambia, "prepaidInterest")?.buyer })
  check("Harris TX: the escrow fee is split half each ($175.00 – $350.00 a side)", lineOf(harris, "settlementFee")?.payer === "split" && rangeIs(lineOf(harris, "settlementFee")?.seller, 175, 262.5, 350) && rangeIs(lineOf(harris, "settlementFee")?.buyer, 175, 262.5, 350), lineOf(harris, "settlementFee"))

  section("T29 — missing-data badges and NEEDS_AGENT_REVIEW")
  const allLines = GOLDENS.concat([["no payoff", noPayoff], ["no county", noCounty]]).flatMap(([n, e]) => (ok(e) ? e.lines.map((l: any) => [n, l]) : []))
  const unpriced = allLines.filter(([, l]: any) => l.tier === "unavailable" || (l.seller === null && l.buyer === null))
  check(`every unavailable line (${unpriced.length}) has no amount and a badge in plain words`, unpriced.length > 0 && unpriced.every(([, l]: any) => l.seller === null && l.buyer === null && typeof l.badge === "string" && l.badge.length > 8 && !/_/.test(l.badge)), unpriced.filter(([, l]: any) => !l.badge).map(([n, l]: any) => [n, l.key]))
  const lowLines = allLines.filter(([, l]: any) => l.confidence === "low" && l.tier !== "unavailable")
  check(`every low-confidence priced line (${lowLines.length}) says why (a badge or a range reason)`, lowLines.length > 0 && lowLines.every(([, l]: any) => !!l.badge || !!l.rangeWhy), lowLines.filter(([, l]: any) => !l.badge && !l.rangeWhy).map(([n, l]: any) => [n, l.key]))
  check("a side with a low-confidence or unavailable line is NEEDS_AGENT_REVIEW, with reasons", has && noPayoff?.seller?.review?.state === NS.NEEDS_AGENT_REVIEW && (noPayoff?.seller?.review?.reasons ?? []).length > 0, noPayoff?.seller?.review)
  check("a missing county is a badge, not a statewide answer: \"County needed\" on the owner's-title payer", /County needed/.test(lineOf(noCounty, "ownerTitle")?.badge ?? "") && /County needed/.test(lineOf(noCounty, "transferTax")?.badge ?? ""), [lineOf(noCounty, "ownerTitle")?.badge, lineOf(noCounty, "transferTax")?.badge])
  const prose = JSON.stringify(GOLDENS.map(([, e]) => (ok(e) ? [e.lines.map((l: any) => [l.label, l.note, l.badge, l.source?.name, l.payerNote]), e.rangeExplanation, e.methodNote] : null)))
  check("a regional default is never called an industry standard (only \"not an industry standard\" appears)", prose.length > 100 && !/(?<!not an )industry standard/i.test(prose.replace(/not an industry standard/gi, "")), (prose.match(/.{40}industry standard.{20}/i) ?? [""])[0])
  check("no enum or snake_case leaks into the printed panel", [panelSR, panelNP, mdPanel].every((p) => ok(p) && !/\b[a-z]+_[a-z_]+\b/.test(JSON.stringify(p))), (JSON.stringify(panelSR).match(/\b[a-z]+_[a-z_]+\b/) ?? [""])[0])

  section("T31 — after an executed contract, actual dates and figures replace the estimate")
  check("phase after contract; the window IS the contract's closing date", afterContract?.phase === "after_contract" && afterContract?.window?.basis === "executed_contract" && afterContract?.window?.earliest === "2027-02-26" && afterContract?.window?.latest === "2027-02-26", afterContract?.window)
  check("the contract price ($395,000) replaces the scenario price; stamps $2,765.00; commission example $19,750.00", sameCents(afterContract?.price, 395000) && flatIs(lineOf(afterContract, "transferTax")?.seller, 2765) && flatIs(lineOf(afterContract, "commission")?.seller, 19750), { price: afterContract?.price })
  check("quotes and documents on file replace their lines (title $2,050.00, settlement $695.00, recording $0 per the settlement statement); proration at 56 days $560.00", lineOf(afterContract, "ownerTitle")?.tier === "quote_on_file" && flatIs(lineOf(afterContract, "ownerTitle")?.seller, 2050) && flatIs(lineOf(afterContract, "settlementFee")?.seller, 695) && lineOf(afterContract, "recording")?.tier === "document_on_file" && flatIs(lineOf(afterContract, "propertyTaxProration")?.seller, 560), afterContract?.lines?.map((l: any) => [l.key, l.tier, l.seller]))
  check("every seller figure is now a single number: costs $25,820.00, proceeds $156,834.33, no review needed", flatIs(afterContract?.seller?.costs, 25820) && flatIs(afterContract?.seller?.proceeds, 156834.33) && afterContract?.seller?.review?.state === "ESTIMATE_READY", { costs: afterContract?.seller?.costs, proceeds: afterContract?.seller?.proceeds, review: afterContract?.seller?.review })
  check("…POSITIVE CONTROL: the same facts BEFORE the contract are a range with a review flag", !flatIs(santaRosa?.seller?.costs, santaRosa?.seller?.costs?.base) && santaRosa?.seller?.review?.state === "NEEDS_AGENT_REVIEW")

  section("T30 — the lead magnet, the engine and every surface use the same producer")
  const engineOut = typeof E.runCalculator === "function" ? attempt(() => E.runCalculator("seller_net_sheet", { closingCostBasis: "estimate", salePrice: 400000, listingCommissionPct: 5, mortgagePayoff: "212345.67", place: "santa rosa county, fl", propertyType: "single family", closingWindowStart: "2027-02-01", closingWindowEnd: "2027-03-15", annualPropertyTax: 3650 }, { audience: "public", jurisdiction: "US-FL", asOf: AS_OF })) : null
  const same = (a: any, b: any) => ok(a) && ok(b) && a.lines.length === b.lines.length && a.lines.every((l: any, i: number) => l.key === b.lines[i].key && l.tier === b.lines[i].tier && JSON.stringify(l.seller) === JSON.stringify(b.lines[i].seller) && JSON.stringify(l.buyer) === JSON.stringify(b.lines[i].buyer)) && JSON.stringify(a.seller.costs) === JSON.stringify(b.seller.costs) && JSON.stringify(a.seller.proceeds) === JSON.stringify(b.seller.proceeds)
  check("the engine's estimate mode returns THE producer's estimate (same lines, tiers and cents as a direct call)", ok(engineOut) && (engineOut as any).ok === true && same((engineOut as any).estimate, santaRosa), ok(engineOut) ? { ok: (engineOut as any).ok, missing: (engineOut as any).missing, refused: (engineOut as any).refused } : engineOut)
  check("…its headline is the producer's base proceeds with the producer's label", ok(engineOut) && sameCents((engineOut as any).headline?.value, 161409.33) && (engineOut as any).headline?.label === santaRosa?.seller?.proceedsLabel, (engineOut as any)?.headline)
  const FORM = randomUUID(), BRK = randomUUID(), AGT = randomUUID()
  const mem = memSupabase({ lead_capture_forms: [{ id: FORM, brokerage_id: BRK, agent_id: AGT, slug: "seller-net", name: "What will I net?", is_active: true, magnet_type: "calculator", settings: { calculator: { kind: "seller_net_sheet", jurisdiction: "US-FL" } } }] })
  const events: string[] = []
  const magnet = typeof ART.computeCalculatorArtifact === "function"
    ? await quiet(() => ART.computeCalculatorArtifact({ formId: FORM, asOf: AS_OF, inputs: { closingCostBasis: "estimate", salePrice: 400000, listingCommissionPct: 5, mortgagePayoff: "212345.67", place: "santa rosa county, fl", propertyType: "single family", closingWindowStart: "2027-02-01", closingWindowEnd: "2027-03-15", annualPropertyTax: 3650 } }, { client: mem, trackMagnetEvent: async (i: any) => { events.push(i.eventType); return { success: true } } })).catch((e: Error) => ({ __threw: e.message }))
    : null
  const mo = ok(magnet) ? (magnet as any).outcome : null
  check("the PUBLIC lead magnet (computeCalculatorArtifact) returns the SAME estimate as a direct producer call", (magnet as any)?.success === true && mo?.ok === true && same(mo?.estimate, santaRosa), mo ? { ok: mo.ok, missing: mo.missing, refused: mo.refused } : magnet)
  check("…and records one calculation_completed event; its outcome mentions the base proceeds $161,409.33", events.length === 1 && events[0] === "calculation_completed" && mentionsFigure(JSON.stringify(mo ?? {}), "161409.33"), events)
  check("…POSITIVE CONTROL: the figure finder still sees a figure and ignores ids", figureFinderControl())
  const PANEL_SURFACES = ["app/components/calculators/CalculatorArtifact.tsx", "app/components/calculators/EngineCalculatorPanel.tsx", "app/dashboard/listings/[id]/cma/tabs/net-sheet-tab.tsx", "app/components/portal/NetSheetCalculator.tsx"]
  for (const f of PANEL_SURFACES) check(`${f} prints the producer's panel (estimatePanelRows) — no closing-cost arithmetic of its own`, /\bestimatePanelRows\s*\(/.test(code(f)) && !/closing_cost_percent|regionalMidpoint|\.midpoint\b/.test(code(f)), f)
  check("app/actions/kernel-bridges.ts recomputes the PDF estimate from FACTS with the producer (never a client's figures)", /estimateClosingCosts\s*\(/.test(code("app/actions/kernel-bridges.ts")) && /estimatePanelRows\s*\(/.test(code("app/actions/kernel-bridges.ts")))
  check("app/actions/seller-cma.ts saves the producer's estimate (buildSellerNetOptions with estimate facts)", /buildSellerNetOptions\s*\(/.test(code("app/actions/seller-cma.ts")) && /\bestimate\s*:/.test(code("app/actions/seller-cma.ts")) && /scenarios\s*=\s*sheet\.options\.map[\s\S]{0,1500}\bo\.estimate\b/.test(code("app/actions/seller-cma.ts")))
  check("…POSITIVE CONTROL: the panel finder does not see a call that only sits in a comment", !/\bestimatePanelRows\s*\(/.test(stripComments("// estimatePanelRows(est, 'seller')\nconst a = 1")) && /\bestimatePanelRows\s*\(/.test(stripComments("const p = estimatePanelRows(est, 'seller')")))
  const pdfText = ok(panelNP) && typeof PDF.netSheetPdfSpec === "function" ? JSON.stringify(attempt(() => PDF.netSheetPdfSpec({ propertyAddress: "1 Main St", scenarios: [{ label: "Estimate", salePrice: 400000, commission: 20000, closingCosts: null, mortgagePayoff: null, netProceeds: 0 }], estimate: panelNP }, { brokerageName: "Example Realty" }, "December 4, 2026"))) : ""
  check("the PDF prints the estimate panel: the payoff \"Not available\" with its badge, where each figure comes from, and the disclaimer", /Payoff statement needed/.test(pdfText) && /Where each estimate comes from/.test(pdfText) && /Draft — pending counsel review/.test(pdfText), pdfText.slice(0, 300))

  section("DSC — ONE estimate disclaimer set (draft text, marked pending counsel review)")
  const D = typeof NS.estimateDisclaimer === "function" ? NS.estimateDisclaimer : null
  const kinds = ["homeValue", "rent", "sellerCma", "buyerClosingCosts", "sellerNetSheet", "calculator"]
  const all = D ? kinds.map((k) => attempt(() => D(k, { sourceName: "Example Source", asOfDate: "2026-12-01", range: "$400,000 to $440,000", brokerageName: "Example Realty", agentName: "Pat Agent" }))) : []
  check("estimateDisclaimer gives one sentence set for all six estimate kinds, each display marked \"Draft — pending counsel review\"", all.length === 6 && all.every((d: any) => ok(d) && d.status === "Draft — pending counsel review" && d.display.endsWith("(Draft — pending counsel review.)") && d.missing.length === 0), all.map((d: any) => d?.kind ?? d))
  const hv = D ? attempt(() => D("homeValue", {})) : null
  check("a variable the caller does not hold is NEVER invented: it is listed as missing and neutral words stand in", ok(hv) && JSON.stringify((hv as any).missing) === JSON.stringify(["sourceName", "asOfDate", "range", "brokerageName"]) && /this brokerage's opinion of value/.test((hv as any).text) && !/\(range/.test((hv as any).text), hv)
  check("the calculator engine's general disclaimer IS the set's calculator sentence", !!D && E.DISCLAIMERS?.general === (D("calculator") as any).display, E.DISCLAIMERS?.general)
  const opts = typeof NS.buildSellerNetOptions === "function" ? attempt(() => NS.buildSellerNetOptions({ state: "FL", commission: NS.resolveSellerCommissionTerm({ enteredPct: 5 }), known: {}, prices: [{ pricePoint: "target", price: 400000, source: "the price entered" }] })) : null
  check("the seller net sheet's disclaimer carries the set's net-sheet sentence", !!D && ok(opts) && String((opts as any).disclaimer).includes((D("sellerNetSheet") as any).display), (opts as any)?.disclaimer)
  check("the estimate panel prints the side's sentence (seller net sheet / buyer closing costs)", !!D && ok(panelSR) && (panelSR as any).disclaimer === santaRosa.disclaimers.seller.display && /not a Loan Estimate or a Closing Disclosure/.test((attempt(() => NS.estimatePanelRows(santaRosa, "buyer")) as any)?.disclaimer ?? ""), (panelSR as any)?.disclaimer)
  const bcc = typeof BCC.estimateBuyerClosingCosts === "function" ? attempt(() => BCC.estimateBuyerClosingCosts({ purchasePrice: 400000, state: "TX", loanAmount: 320000, sellerCredit: 0 })) : null
  check("the buyer closing-cost breakdown (lib/offers/buyer-closing-costs.ts) carries the set's buyer sentence", ok(bcc) && /Estimated closing costs: a planning estimate built from/.test(String((bcc as any).disclaimer)) && /Draft — pending counsel review/.test(String((bcc as any).disclaimer)), (bcc as any)?.disclaimer ?? bcc)
  const OLD = [/Educational estimate only, built from the figures shown under Assumptions/, /Planning figures only\. A line marked/, /Planning estimates only — every line is a range/]
  const owned = ["lib/calculators/engine.ts", "lib/offers/net-sheet-calc.ts", "lib/offers/buyer-closing-costs.ts"]
  const stillSpelled = owned.flatMap((f) => OLD.filter((re) => re.test(code(f))).map((re) => `${f}: ${re.source}`))
  check("the former spellings are gone from the files this lane owns (comment-stripped code; tombstones may name them)", owned.every((f) => code(f).length > 0) && stillSpelled.length === 0, stillSpelled)
  check("…POSITIVE CONTROL: the finder sees an old spelling in code and not in a tombstone comment", OLD[1].test(stripComments(`const d = "Planning figures only. A line marked"`)) && !OLD[1].test(stripComments(`// was "Planning figures only. A line marked"\nconst d = 1`)))

  section("SRC — every rule is cited; no ungrounded percentage in the producer")
  const RULES: any[] = Array.isArray(RS.CLOSING_COST_RULES) ? RS.CLOSING_COST_RULES : []
  const bad = RULES.filter((r) => !/^https:\/\//.test(r.url ?? "") || !/^\d{4}-\d{2}-\d{2}$/.test(r.retrievedOn ?? "") || !("effectiveDate" in r) || !["high", "medium", "low"].includes(r.confidence) || !String(r.citation ?? "").trim())
  check(`${RULES.length} closing-cost rule rows: each has an https source, a read date, an effective-date field and a confidence`, RULES.length >= 20 && bad.length === 0, bad.map((r) => r.key))
  const juris = new Set(RULES.map((r) => r.jurisdiction))
  check("rows exist for FL, five FL counties' customs (Santa Rosa, Okaloosa, Escambia, Walton, Miami-Dade), TX/Harris, PA/Philadelphia and WA/Seattle", ["US-FL", "US-FL-MIAMI-DADE", "US-FL-SANTA-ROSA", "US-FL-OKALOOSA", "US-FL-ESCAMBIA", "US-FL-WALTON", "US-TX", "US-TX-HARRIS", "US-PA", "US-PA-PHILADELPHIA", "US-WA", "US-WA-SEATTLE"].every((j) => juris.has(j)), [...juris])
  const rows159 = RULES.filter((r) => /^US-(FL|TX|PA|WA)/.test(r.jurisdiction))
  check(`the ${rows159.length} FL / TX / PA / WA rows were read on 2026-12-04 (not vacuous: at least 20 rows)`, rows159.length >= 20 && rows159.every((r) => r.retrievedOn === "2026-12-04"), RULES.filter((r) => /^US-(FL|TX|PA|WA)/.test(r.jurisdiction) && r.retrievedOn !== "2026-12-04").map((r) => r.key))
  const nsSrc = raw("lib/offers/net-sheet-calc.ts")
  const start = nsSrc.indexOf("THE ONE ESTIMATED-CLOSING-COST PRODUCER")
  const producerCode = start > 0 ? blankStrings(stripComments(nsSrc.slice(nsSrc.lastIndexOf("\n", start)))) : ""
  const FRACTION = /(?<![\w.$])(\d+\.\d+)(?![\w])/g
  const fractions = producerCode.match(FRACTION) ?? []
  check("the estimate producer's code (comments stripped, strings blanked) has NO fractional literal — every rate comes from a cited row", producerCode.length > 2000 && fractions.length === 0, fractions.slice(0, 10))
  check("…POSITIVE CONTROL: the scanner sees 0.007 in code and not in a comment or a string", (blankStrings(stripComments("const t = price * 0.007")).match(FRACTION) ?? []).length === 1 && (blankStrings(stripComments(`// price * 0.007\nconst s = "0.007"`)).match(FRACTION) ?? []).length === 0)

  console.log("\n──────────────────────────────────────────────────")
  if (fails.length) { console.log("FAILURES:"); for (const f of fails) console.log(`  - ${f}`) }
  console.log(`${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_C_PASS" : "WAVE159_C_FAIL")
  console.log(`
BLIND SPOTS (stated, not hidden):
  · The CMA tab, the portal calculator and the calculator panels are client components and are not rendered here: their use of the
    one producer is read from comment-stripped SOURCE (estimatePanelRows calls); the producer itself is driven directly.
  · The saveNetSheet door (seller-cma.ts) and generateNetSheetPdf (kernel-bridges.ts) are "use server" doors and are read from source
    here, not driven on the in-memory client; the PDF SPEC they build is driven (netSheetPdfSpec with the producer's panel).
  · The goldens are hand-derivable from the cited rows (the derivation is beside each check), but the rows themselves — rates, county
    customs, recording fees — are the 2026-12-04 reading of public pages and are for counsel / the owner to confirm. A rate that
    changes after that date is not seen until a row is updated (effectiveUntil holds the one already-announced change: WA REET 2027).
  · Only the counties with rows (Santa Rosa, Okaloosa, Escambia, Walton, Miami-Dade, Harris, Philadelphia, Seattle) answer at county or
    city level; every other county answers from the state row or the labelled regional default with a "County needed" badge.
  · The transactions closing-cost door (app/actions/transactions/closing-cost-estimate.ts) is not given the executed contract's facts by
    this lane: after-contract replacement is proven in the producer (T31) and through its inputs, not through that door.
  · Disclaimer spellings OUTSIDE this lane's files (lib/marketing/estimate-sources.ts, lib/kernel/equity-trigger.ts,
    lib/market-reports/contract.ts, lib/market-reports/producer.ts, lib/listing-presentation/meeting-kit.ts,
    lib/offers/seller-closing-costs.ts) are not checked here — listed CROSS-LANE in the lane report.
`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log(`${passed} passed, ${failed + 1} failed`); console.log("WAVE159_C_FAIL"); process.exit(1) })
