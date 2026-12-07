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
 *   ST  the rule table at STATE level for all 50 states + D.C. (driven in every state: a cited figure or "unavailable — needs agent
 *       review", never a guess), the places that change the answer (New York City, Chicago, Clark, Howard, San Francisco …), and
 *       hand-derived goldens in eighteen states
 *   G06 (gate G159-06, resume 2026-12-07) CA and AZ goldens; Florida's two-county difference; a convention-set "varies" payer splits
 *       by the reviewed complement (no double claim); THE SAME ENGINE — the seller and buyer
 *       breakdowns equal the engine to the cent in eleven fixtures across ten states (FL ×2, TX, PA/Philadelphia, WA/Seattle, NY, CA,
 *       IL/Chicago, GA, AZ, CO) and the agent packet's net sheet carries the engine's estimate; no app / lib file outside the engine
 *       prices from the regional convention's money fields; a stale rule table asks for refresh (NEEDS_AGENT_REVIEW); PDF = UI for
 *       the Philadelphia fixture (the spec's rows are the panel's, and the spec renders)
 *   FU2 (follow-up 2, 2026-12-07) REVENUE IS THE RECORDED COMMISSION: the five report folds that priced a missing commission as
 *       price × 3% are DRIVEN on the in-memory database (recorded → that revenue; none / DEFAULT 0 → $0 and counted; funded is
 *       closed; an open deal is neither), every surface says the count in words, the revenue forecast's 2.5% fallback is gone, the
 *       tree sweep for the shape lists every hit, and the dead 2% closing-cost percent is tombstoned onto the engine
 *
 * RED AT BASE: W159C_ROOT=<base tree> runs the same checks against the pre-wave tree.
 * Writes nothing (no file output at all). BLIND SPOTS: printed at the end.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { stripComments, blankStrings, blankComments } from "./strip-comments"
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
  // No client unless a section seats one (FU2 seats the in-memory database for the revenue reports); otherwise a read throws.
  "@/lib/supabase/server": "export async function createClient(){ const c = globalThis.__C159.client; if (!c) throw new Error('no session client in this guard'); return c }",
  "@/lib/supabase/service": "export function createServiceClient(){ const c = globalThis.__C159.client; if (!c) throw new Error('no service client in this guard'); return c }",
  // The seller net sheet's door (app/actions/calculators.ts calculateSellerNet): the session comes from this seat, and the ledger
  // wrapper is a COUNTED pass-through (the door's own receipt behaviour is held by ledger-receipts-visible-guard, not here).
  "@/lib/identity/get-agent-context": "export const getAgentContext = async () => globalThis.__C159.ctx",
  "@/lib/identity": "export const getAgentContext = async () => globalThis.__C159.ctx",
  "@/lib/kernel/action-ledger": "export async function ledgerSessionAction(_c, run){ globalThis.__C159.ledger++; return run() }; export async function withActionLedger(_c, run){ return run() }; export async function ledgerToolCall(_c, run){ return run() }; export function governanceRecord(){ return {} }; export async function recordNonAction(){ return null }",
}
const SESSION_B = randomUUID(), SESSION_U = randomUUID()
;(globalThis as any).__C159 = { ledger: 0, client: null, ctx: { isAuthenticated: true, userId: SESSION_U, agentId: null, brokerageId: SESSION_B, userType: "broker", role: "broker", isImpersonating: false } }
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
  // Restated 2026-12-07 (owner, G159-06: "recorded mortgage principal ≠ today's balance ≠ payoff") — same strength: the exact figure,
  // and BOTH halves of the rule named (not today's balance; never the payoff), still no amount and still BEFORE payoff.
  check("A61: a mortgage amount ON RECORD of $180,000.00 is named as not today's balance and never the payoff, NOT used as the payoff (no amount, still BEFORE payoff)", rb?.seller === null && /mortgage amount on record, \$180,000\.00/.test(rb?.badge ?? "") && /not today's loan balance and never the payoff/.test(rb?.badge ?? "") && recorded?.seller?.payoffs === null && /BEFORE mortgage payoff/.test(recorded?.seller?.proceedsLabel ?? ""), rb)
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

  section("A61-D — the three doors that took a balance (or a blank) as the payoff, DRIVEN")
  // The one parser of a typed payoff: blank / junk / negative is NOT PROVIDED (null) — never 0; only a typed 0 is "no mortgage".
  const PF = typeof NS.payoffFigureFromInput === "function" ? NS.payoffFigureFromInput : null
  const pfCases: Array<[unknown, number | null]> = [["", null], ["   ", null], [null, null], [undefined, null], ["abc", null], ["-5", null], [-5, null], [Number.NaN, null], ["0", 0], [0, 0], ["$212,345.67", 212345.67], [212345.67, 212345.67]]
  const pfBad = PF ? pfCases.filter(([inp, want]) => { const got = attempt(() => PF(inp)); return threw(got) || (want === null ? got !== null : !sameCents(got, want)) }).map(([inp]) => String(inp)) : ["payoffFigureFromInput absent"]
  check("payoffFigureFromInput: blank, spaces, null, junk and negatives are NOT PROVIDED (null, never 0); \"0\" is 0; \"$212,345.67\" is 212,345.67", pfBad.length === 0, pfBad)
  const CALC = await tryLoad("app/actions/calculators.ts")
  const doorBase = { homeValue: 500000, location: "Tampa", state: "FL", brokerageId: SESSION_B, titleEscrowFees: 3000, transferTaxAmount: 0, listingCommissionPct: 5 }
  const door = async (extra: Record<string, unknown>) => (typeof CALC.calculateSellerNet === "function" ? await quiet(() => CALC.calculateSellerNet({ ...doorBase, ...extra })).catch((e: Error) => ({ __threw: e.message })) : { __threw: "calculateSellerNet absent" }) as any
  const dBlank = await door({ mortgagePayoff: "" })
  const dBalance = await door({ mortgageBalance: 180000 })
  const dTyped = await door({ mortgagePayoff: "212345.67" })
  const dZero = await door({ mortgagePayoff: "0" })
  const dJunk = await door({ mortgagePayoff: "abc" })
  check("calculateSellerNet NEGATIVE (red at base) — a recorded balance of $180,000 and no payoff: the payoff is null with the badge \"Payoff statement needed\", the total is BEFORE the payoff, and the balance comes back LABELLED, not priced",
    dBalance?.success === true && dBalance.mortgage_payoff === null && dBalance.payoff_badge === "Payoff statement needed" && /BEFORE mortgage payoff/.test(dBalance.proceeds_label ?? "") && /Mortgage amount on record \$180,000\.00/.test(dBalance.recorded_mortgage_balance?.label ?? "") && /not today's loan balance and never the payoff; only the servicer's payoff statement is the payoff/.test(dBalance.recorded_mortgage_balance?.label ?? ""),
    dBalance && { success: dBalance.success, payoff: dBalance.mortgage_payoff, badge: dBalance.payoff_badge, label: dBalance.proceeds_label, rb: dBalance.recorded_mortgage_balance, err: dBalance.error ?? dBalance.__threw })
  check("…and the proceeds a balance-as-payoff would give ($180,000 less) appear nowhere in that result",
    dBalance?.success === true && dBlank?.success === true && sameCents(dBalance.net_proceeds, dBlank.net_proceeds) && !mentionsFigure(JSON.stringify(dBalance), String((cents(dBlank.net_proceeds) - 18000000) / 100)), { balance: dBalance?.net_proceeds, blank: dBlank?.net_proceeds })
  check("calculateSellerNet NEGATIVE — a BLANK payoff is null and \"Payoff statement needed\", never $0 and never \"net\"", dBlank?.success === true && dBlank.mortgage_payoff === null && dBlank.payoff_badge === "Payoff statement needed" && /BEFORE mortgage payoff/.test(dBlank.proceeds_label ?? ""), dBlank && { payoff: dBlank.mortgage_payoff, label: dBlank.proceeds_label, err: dBlank.error ?? dBlank.__threw })
  check("…POSITIVE CONTROL (red at base) — a payoff typed from the statement ($212,345.67) IS priced: payoff 212,345.67, no badge, and the proceeds fall by exactly that to the cent",
    dTyped?.success === true && sameCents(dTyped.mortgage_payoff, 212345.67) && dTyped.payoff_badge === null && !/BEFORE mortgage payoff/.test(dTyped.proceeds_label ?? "") && dBlank?.success === true && cents(dBlank.net_proceeds) - cents(dTyped.net_proceeds) === 21234567,
    dTyped && { payoff: dTyped.mortgage_payoff, label: dTyped.proceeds_label, net: dTyped.net_proceeds, blank: dBlank?.net_proceeds, err: dTyped.error ?? dTyped.__threw })
  check("…a typed 0 is \"no mortgage\" (payoff $0, not BEFORE the payoff); junk (\"abc\") is refused in plain words, never read as 0",
    dZero?.success === true && dZero.mortgage_payoff === 0 && !/BEFORE mortgage payoff/.test(dZero.proceeds_label ?? "") && dJunk?.success === false && /payoff statement/i.test(String(dJunk.error ?? "")),
    { zero: dZero && [dZero.mortgage_payoff, dZero.proceeds_label, dZero.error], junk: dJunk && [dJunk.success, dJunk.error] })
  // The two client doors and the portal calculator (client components — read from comment-stripped source, strings blanked).
  const BLANK_AS_ZERO = /\b\w*(?:[pP]ayoff|[bB]alance)\w*\s*===\s*""\s*\?\s*0\b/
  const PREFILL = /useState\([^)\n]*\bcurrentMortgageBalance\b/
  const ctrl = BLANK_AS_ZERO.test(blankStrings(stripComments(`const mb = mortgageBalance === "" ? 0 : parseFloat(mortgageBalance)`))) && BLANK_AS_ZERO.test(blankStrings(stripComments(`calc({ mortgageBalance: payoff === "" ? 0 : Number(payoff) })`)))
    && PREFILL.test(blankStrings(stripComments(`const [payoff, setPayoff] = useState(typeof currentMortgageBalance === "number" ? String(currentMortgageBalance) : "")`)))
    && !BLANK_AS_ZERO.test(blankStrings(stripComments(`// TOMBSTONE: \`payoff === "" ? 0 : …\` sent a blank as 0\nconst x = 1`))) && !PREFILL.test(blankStrings(stripComments(`// was useState(String(currentMortgageBalance))\nconst [p] = useState("")`)))
  check("…POSITIVE CONTROL: the finders see the blank-as-0 and the balance-prefill shapes in code, and not inside a tombstone comment", ctrl)
  for (const f of ["app/dashboard/calculators/calculators-client.tsx", "app/dashboard/transactions/[id]/transaction-detail-client.tsx"]) {
    const c = code(f), b = blankStrings(stripComments(raw(f)))
    check(`${f}: a blank payoff is never sent as 0, the balance is never sent as the payoff, and the typed payoff goes to calculateSellerNet as mortgagePayoff`,
      c.length > 0 && !BLANK_AS_ZERO.test(b) && !/calculateSellerNet\(\{[^}]*\bmortgageBalance\s*:/.test(c) && /calculateSellerNet\(\{[^}]*\bmortgagePayoff\b/.test(c) && !/fully paid off/i.test(c),
      BLANK_AS_ZERO.exec(b)?.[0] ?? (/fully paid off/i.test(c) ? "fully paid off" : "(no mortgagePayoff sent)"))
  }
  check("app/dashboard/calculators/calculators-client.tsx shows a blank payoff as \"Unknown — payoff statement needed\", never \"not provided\" alone or $0", /Unknown — payoff statement needed/.test(code("app/dashboard/calculators/calculators-client.tsx")))
  const nsc = code("app/components/portal/NetSheetCalculator.tsx"), nscB = blankStrings(stripComments(raw("app/components/portal/NetSheetCalculator.tsx")))
  check("app/components/portal/NetSheetCalculator.tsx: the payoff input starts BLANK (no prefill from the balance); the balance is printed with recordedBalanceLabel and handed to the producer as recordedBalance",
    nsc.length > 0 && !PREFILL.test(nscB) && /\[\s*payoff\s*,\s*setPayoff\s*\]\s*=\s*useState\(\s*""\s*\)/.test(nsc) && /recordedBalanceLabel\s*\(/.test(nsc) && /recordedBalance\s*:/.test(nsc) && /payoffFigureFromInput\s*\(/.test(nsc),
    PREFILL.exec(nscB)?.[0] ?? "(no recordedBalanceLabel / recordedBalance)")
  check("app/actions/kernel-bridges.ts hands the balance to the producer as recordedBalance (named, never priced) for the PDF", /recordedBalance\s*:\s*isFiniteNumber\(\s*ef\.recordedBalance\s*\)/.test(code("app/actions/kernel-bridges.ts")))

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
  const owned = ["lib/calculators/engine.ts", "lib/offers/net-sheet-calc.ts", "lib/offers/buyer-closing-costs.ts", "lib/offers/seller-closing-costs.ts"]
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

  section("ST — the cited rule table at STATE level: all 50 states + D.C., DRIVEN, with goldens in eighteen states")
  // The rule is "50 states + the District of Columbia"; the list's size is checked, and coverage is derived from the rows.
  const US51 = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" ")
  const stTransfer = RULES.filter((r) => r.level === "state" && r.line === "transfer_tax")
  const stCovered = new Set(stTransfer.map((r) => String(r.jurisdiction).replace(/^US-/, "")))
  const stMissing = US51.filter((s) => !stCovered.has(s))
  check(`every one of the 50 states + D.C. has a STATE-level transfer-tax row (${US51.length - stMissing.length} of ${new Set(US51).size}) — a cited rate, a cited "none", or "unavailable — needs agent review"`, new Set(US51).size === 51 && stMissing.length === 0, stMissing)
  const stStale = stTransfer.filter((r) => r.retrievedOn !== "2026-12-04" || !/^https:\/\//.test(r.url ?? ""))
  check(`each of the ${stTransfer.length} state transfer-tax rows was read on 2026-12-04 at an https page (statute, Department of Revenue or recorder)`, stTransfer.length >= 51 && stStale.length === 0, stStale.map((r) => [r.key, r.retrievedOn]))
  const REVIEW_BADGE = /^Unavailable — needs agent review: \S/
  check("…POSITIVE CONTROL: the review-badge finder sees the review wording and not another missing-data badge", REVIEW_BADGE.test("Unavailable — needs agent review: the rate was not read") && !REVIEW_BADGE.test("Payoff statement needed") && !REVIEW_BADGE.test("County needed — the county's custom decides who pays"))
  const drive51 = stTransfer.map((row) => {
    const st = String(row.jurisdiction).replace(/^US-/, "")
    const l = lineOf(est({ price: 400000, state: st, county: null, commission: null, payoffs: [] }), "transferTax")
    const review = row.formula?.kind === "needs_review"
    const good = review
      ? l?.seller === null && l?.buyer === null && REVIEW_BADGE.test(l?.badge ?? "")
      : (l?.seller != null || l?.buyer != null) && l?.source?.url === row.url && !REVIEW_BADGE.test(l?.badge ?? "")
    return { st, review, good, got: l ? { s: l.seller, b: l.buyer, badge: l.badge, url: l.source?.url } : null }
  })
  const nReview = drive51.filter((d) => d.review).length, nPriced = drive51.length - nReview
  check(`DRIVEN at $400,000 in every state: the ${nReview} unverified rows print "Unavailable — needs agent review" and NO figure; the ${nPriced} verified rows (a rate or a cited none) print a figure from that row's own source`,
    drive51.length >= 51 && nReview > 0 && nPriced > 0 && drive51.every((d) => d.good), drive51.filter((d) => !d.good))

  // Each golden below is derived by hand from the cited row named beside it (price, then the arithmetic).
  const g = (input: Record<string, unknown>) => est({ commission: null, payoffs: [], ...input })
  const loan = (amount: number) => ({ kind: "loans", loans: [{ amount, ratePct: 6 }] })
  const GA = g({ price: 400000, state: "GA", buyerFinancing: loan(320000) })
  const GAcap = g({ price: 3000000, state: "GA", buyerFinancing: loan(9000000) })
  const NJlo = g({ price: 300000, state: "NJ" }), NJhi = g({ price: 1500000, state: "NJ" }), NJtop = g({ price: 2600000, state: "NJ" })
  const CT = g({ price: 1000000, state: "CT" })
  const DC = g({ price: 600000, state: "DC" })
  const HI = g({ price: 800000, state: "HI" })
  const ME = g({ price: 400000, state: "ME" })
  const VA = g({ price: 500000, state: "VA", buyerFinancing: loan(400000) })
  const MN = g({ price: 350000, state: "MN", buyerFinancing: loan(280000) })
  const NE = g({ price: 250000, state: "NE" })
  const NE32 = g({ price: 250000, state: "NE", closingWindow: { earliest: "2032-03-01", latest: "2032-03-20", source: "the expected closing dates the agent entered" } })
  const NV = g({ price: 450000, state: "NV", county: "Clark" })
  const CHI = g({ price: 500000, state: "IL", county: "Cook", municipality: "Chicago" })
  const NYC = g({ price: 1500000, state: "NY", county: "Kings", municipality: "New York City", propertyType: "condo", buyerFinancing: loan(1200000) })
  const NYC25 = g({ price: 2500000, state: "NY", county: "Kings", municipality: "New York City", propertyType: "condo" })
  const NYland = g({ price: 1500000, state: "NY", county: "Albany", propertyType: "vacant_land" }), NYhouse = g({ price: 1500000, state: "NY", county: "Albany", propertyType: "single_family" })
  const HOW = g({ price: 500000, state: "MD", county: "Howard" }), MDx = g({ price: 500000, state: "MD", county: null })
  const IA = g({ price: 100000, state: "IA" })
  const TN = g({ price: 300000, state: "TN", buyerFinancing: loan(240000) })
  const CO = g({ price: 500000, state: "CO" })
  const NH = g({ price: 400000, state: "NH" })
  const MI = g({ price: 300000, state: "MI", county: "Kent" })
  const SF = g({ price: 1200000, state: "CA", county: "San Francisco" })
  // GA: $0.10 per $100 → 4,000 × 0.10 = 400.00 (seller); intangible $1.50 per $500 of the note → 640 × 1.50 = 960.00 (buyer); a
  // $9,000,000 note → 18,000 × 1.50 = 27,000 → capped at 25,000.00.
  check("GA golden: transfer tax $400.00 (seller); intangible tax $960.00 on a $320,000 note (buyer); capped at $25,000.00 on a $9,000,000 note", flatIs(lineOf(GA, "transferTax")?.seller, 400) && flatIs(lineOf(GA, "intangibleTax")?.buyer, 960) && flatIs(lineOf(GAcap, "intangibleTax")?.buyer, 25000), [lineOf(GA, "transferTax")?.seller, lineOf(GA, "intangibleTax")?.buyer, lineOf(GAcap, "intangibleTax")?.buyer])
  // NJ realty transfer fee, per $500 by bracket. $300,000 (to $350,000 schedule): 300 × 2 = 600 + 100 × 3.35 = 335 + 200 × 3.90 = 780 →
  // 1,715.00. $1,500,000: 300 × 2.90 = 870 + 100 × 4.25 = 425 + 700 × 4.80 = 3,360 + 600 × 5.30 = 3,180 + 300 × 5.80 = 1,740 + 1,000 ×
  // 6.05 = 6,050 → 15,625.00. Graduated percent fee on the whole consideration: 1% → 15,000.00; at $2,600,000, 2.5% → 65,000.00.
  check("NJ golden: realty transfer fee $1,715.00 at $300,000 and $15,625.00 at $1,500,000; graduated percent fee $15,000.00 at $1.5M, $65,000.00 at $2.6M, none at $300,000", flatIs(lineOf(NJlo, "transferTax")?.seller, 1715) && flatIs(lineOf(NJhi, "transferTax")?.seller, 15625) && flatIs(lineOf(NJhi, "transferSurtax")?.seller, 15000) && flatIs(lineOf(NJtop, "transferSurtax")?.seller, 65000) && !lineOf(NJlo, "transferSurtax"), [lineOf(NJlo, "transferTax")?.seller, lineOf(NJhi, "transferTax")?.seller, lineOf(NJhi, "transferSurtax")?.seller, lineOf(NJtop, "transferSurtax")?.seller, !!lineOf(NJlo, "transferSurtax")])
  // CT: 800,000 × 0.75% = 6,000 + 200,000 × 1.25% = 2,500 → 8,500.00; municipal 0.25% → 2,500.00.
  check("CT golden: state conveyance tax $8,500.00 at $1,000,000 (marginal) + municipal $2,500.00", flatIs(lineOf(CT, "transferTax")?.seller, 8500) && flatIs(lineOf(CT, "localTransferTax")?.seller, 2500), [lineOf(CT, "transferTax")?.seller, lineOf(CT, "localTransferTax")?.seller])
  // DC: at $400,000 or more, 1.45% of the whole → 600,000 × 1.45% = 8,700.00 transfer (seller) and 8,700.00 recordation (buyer).
  check("DC golden: deed transfer tax $8,700.00 (seller) and recordation tax $8,700.00 (buyer) at $600,000", flatIs(lineOf(DC, "transferTax")?.seller, 8700) && flatIs(lineOf(DC, "transferSurtax")?.buyer, 8700) && flatIs(lineOf(DC, "transferSurtax")?.seller, 0), [lineOf(DC, "transferTax")?.seller, lineOf(DC, "transferSurtax")])
  // HI: $600,000 to under $1,000,000 → 0.20% of the whole → 1,600.00.
  check("HI golden: conveyance tax $1,600.00 at $800,000", flatIs(lineOf(HI, "transferTax")?.seller, 1600), lineOf(HI, "transferTax")?.seller)
  // ME: $2.20 per $500 → 800 × 2.20 = 1,760.00, split → 880.00 each side.
  check("ME golden: transfer tax $1,760.00 split — $880.00 each side at $400,000", flatIs(lineOf(ME, "transferTax")?.seller, 880) && flatIs(lineOf(ME, "transferTax")?.buyer, 880), lineOf(ME, "transferTax"))
  // VA: grantor 1,000 × 0.50 = 500.00 (seller); state recordation 5,000 × 0.25 = 1,250.00 (buyer); local one-third → 416.67 (buyer);
  // deed of trust on $400,000: 4,000 × 0.25 = 1,000 + one-third 333.33 → 1,333.33 (buyer).
  check("VA golden: grantor tax $500.00 (seller); recordation $1,250.00 + local $416.67 (buyer); deed of trust $1,333.33 on a $400,000 note", flatIs(lineOf(VA, "transferTax")?.seller, 500) && flatIs(lineOf(VA, "transferSurtax")?.buyer, 1250) && flatIs(lineOf(VA, "localTransferTax")?.buyer, 416.67) && flatIs(lineOf(VA, "intangibleTax")?.buyer, 1333.33), [lineOf(VA, "transferTax")?.seller, lineOf(VA, "transferSurtax")?.buyer, lineOf(VA, "localTransferTax")?.buyer, lineOf(VA, "intangibleTax")?.buyer])
  // MN: deed tax 0.33% → 1,155.00; mortgage registry tax 0.23% of 280,000 → 644.00 (buyer).
  check("MN golden: deed tax $1,155.00 at $350,000; mortgage registry tax $644.00 on a $280,000 note (buyer)", flatIs(lineOf(MN, "transferTax")?.seller, 1155) && flatIs(lineOf(MN, "intangibleTax")?.buyer, 644), [lineOf(MN, "transferTax")?.seller, lineOf(MN, "intangibleTax")?.buyer])
  // NE: $3.32 per $1,000 → 250 × 3.32 = 830.00; a closing on or after 2032-01-01 → 250 × 2.32 = 580.00 (the scheduled change).
  check("NE golden: documentary stamp tax $830.00 at $250,000, and $580.00 for a closing window in 2032 (the scheduled rate change)", flatIs(lineOf(NE, "transferTax")?.seller, 830) && flatIs(lineOf(NE32, "transferTax")?.seller, 580), [lineOf(NE, "transferTax")?.seller, lineOf(NE32, "transferTax")?.seller])
  // NV Clark: $2.55 per $500 → 900 × 2.55 = 2,295.00 (the county row, not the state's 1.95).
  check("NV golden: Clark County $2,295.00 at $450,000 — from the COUNTY row", flatIs(lineOf(NV, "transferTax")?.seller, 2295) && lineOf(NV, "transferTax")?.tier === "county_rule", lineOf(NV, "transferTax"))
  // IL / Chicago at $500,000 (1,000 units of $500): state 0.50 → 500.00; county 0.25 → 250.00 (seller); city 3.75 → 3,750.00 (buyer);
  // CTA portion 1.50 → 1,500.00 (seller).
  check("IL golden: state $500.00 + county $250.00 (seller); Chicago $3,750.00 (buyer) + CTA $1,500.00 (seller) at $500,000", flatIs(lineOf(CHI, "transferTax")?.seller, 500) && flatIs(lineOf(CHI, "transferSurtax")?.seller, 250) && flatIs(lineOf(CHI, "localTransferTax")?.buyer, 3750) && flatIs(lineOf(CHI, "localTransferTax")?.seller, 0) && flatIs(lineOf(CHI, "localTransferSurtax")?.seller, 1500), [lineOf(CHI, "transferTax")?.seller, lineOf(CHI, "transferSurtax")?.seller, lineOf(CHI, "localTransferTax"), lineOf(CHI, "localTransferSurtax")?.seller])
  // NYC condo $1,500,000: state $2 per $500 (under $3M) → 6,000.00; mansion 1% → 15,000.00 (buyer); city RPTT 1.425% → 21,375.00.
  // $2,500,000: state 5,000 × 2 = 10,000.00; city 35,625.00; the mansion tax there is graduated and NOT read → unavailable.
  check("NY golden: New York City $1.5M condo — state $6,000.00, mansion tax $15,000.00 (buyer), city transfer tax $21,375.00; at $2.5M state $10,000.00, city $35,625.00", flatIs(lineOf(NYC, "transferTax")?.seller, 6000) && flatIs(lineOf(NYC, "transferSurtax")?.buyer, 15000) && flatIs(lineOf(NYC, "localTransferTax")?.seller, 21375) && flatIs(lineOf(NYC25, "transferTax")?.seller, 10000) && flatIs(lineOf(NYC25, "localTransferTax")?.seller, 35625), [lineOf(NYC, "transferTax")?.seller, lineOf(NYC, "transferSurtax")?.buyer, lineOf(NYC, "localTransferTax")?.seller, lineOf(NYC25, "transferTax")?.seller, lineOf(NYC25, "localTransferTax")?.seller])
  check("NY: the New York City mansion tax at $2M or more is UNAVAILABLE with \"needs agent review\" (never the 1% figure $25,000)", lineOf(NYC25, "transferSurtax")?.buyer === null && REVIEW_BADGE.test(lineOf(NYC25, "transferSurtax")?.badge ?? "") && !mentionsFigure(JSON.stringify(lineOf(NYC25, "transferSurtax") ?? {}), "25000"), lineOf(NYC25, "transferSurtax"))
  check("NY: the mortgage recording tax is unavailable with \"needs agent review\" (rates not read), never a guessed figure", lineOf(NYC, "intangibleTax")?.buyer === null && REVIEW_BADGE.test(lineOf(NYC, "intangibleTax")?.badge ?? ""), lineOf(NYC, "intangibleTax"))
  check("NY: outside the city the mansion tax is $15,000.00 on a $1.5M house and $0 on vacant land (\"vacant land is not a residence\")", flatIs(lineOf(NYhouse, "transferSurtax")?.buyer, 15000) && flatIs(lineOf(NYland, "transferSurtax")?.buyer, 0) && /vacant land is not a residence/.test(lineOf(NYland, "transferSurtax")?.label ?? ""), [lineOf(NYhouse, "transferSurtax")?.buyer, lineOf(NYland, "transferSurtax")?.label])
  // MD Howard $500,000: state 0.5% → 2,500 split 1,250 each; county 1.25% → 6,250 split 3,125; recordation $2.50 per $500 → 2,500 split.
  check("MD golden: Howard County $500,000 — state $1,250.00, county transfer $3,125.00, recordation $1,250.00, each side (split)", flatIs(lineOf(HOW, "transferTax")?.seller, 1250) && flatIs(lineOf(HOW, "transferTax")?.buyer, 1250) && flatIs(lineOf(HOW, "localTransferTax")?.seller, 3125) && flatIs(lineOf(HOW, "localTransferSurtax")?.buyer, 1250), [lineOf(HOW, "transferTax"), lineOf(HOW, "localTransferTax")?.seller, lineOf(HOW, "localTransferSurtax")?.buyer])
  check("MD: with no county the county transfer and recordation taxes are unavailable with \"needs agent review\" (never one county's rate statewide)", ["localTransferTax", "localTransferSurtax"].every((k) => lineOf(MDx, k)?.seller === null && REVIEW_BADGE.test(lineOf(MDx, k)?.badge ?? "")), [lineOf(MDx, "localTransferTax")?.badge, lineOf(MDx, "localTransferSurtax")?.badge])
  // IA: the first $500 is exempt, then $0.80 per $500 → 199 units × 0.80 = 159.20.
  check("IA golden: transfer tax $159.20 at $100,000 (first $500 exempt)", flatIs(lineOf(IA, "transferTax")?.seller, 159.2), lineOf(IA, "transferTax")?.seller)
  // TN: $0.37 per $100 → 1,110.00 (buyer); mortgage tax on 240,000: the first $2,000 exempt → 2,380 × 0.115 = 273.70 (buyer).
  check("TN golden: transfer tax $1,110.00 (buyer) at $300,000; mortgage tax $273.70 on a $240,000 note", flatIs(lineOf(TN, "transferTax")?.buyer, 1110) && flatIs(lineOf(TN, "intangibleTax")?.buyer, 273.7), [lineOf(TN, "transferTax")?.buyer, lineOf(TN, "intangibleTax")?.buyer])
  // CO: one cent per $100 → 5,000 × 0.01 = 50.00 (buyer). NH: $1.50 per $100 → 6,000, split → 3,000.00 each. MI Kent: state 600 × 3.75 =
  // 2,250.00; county 600 × 0.55 = 330.00.
  check("CO / NH / MI goldens: documentary fee $50.00 (buyer); NH $3,000.00 each side; MI state $2,250.00 + county $330.00", flatIs(lineOf(CO, "transferTax")?.buyer, 50) && flatIs(lineOf(NH, "transferTax")?.seller, 3000) && flatIs(lineOf(NH, "transferTax")?.buyer, 3000) && flatIs(lineOf(MI, "transferTax")?.seller, 2250) && flatIs(lineOf(MI, "localTransferTax")?.seller, 330), [lineOf(CO, "transferTax")?.buyer, lineOf(NH, "transferTax")?.seller, lineOf(MI, "transferTax")?.seller, lineOf(MI, "localTransferTax")?.seller])
  check("CA: San Francisco's own transfer tax is unavailable with \"needs agent review\" (never the county's $0.55 per $500)", lineOf(SF, "transferTax")?.seller === null && REVIEW_BADGE.test(lineOf(SF, "transferTax")?.badge ?? "") && lineOf(SF, "transferTax")?.tier === "unavailable", lineOf(SF, "transferTax"))
  const ST_GOLD: Array<[string, any]> = [["GA", GA], ["NJ", NJhi], ["CT", CT], ["DC", DC], ["HI", HI], ["ME", ME], ["VA", VA], ["MN", MN], ["NE", NE], ["NV", NV], ["IL", CHI], ["NY", NYC], ["MD", HOW], ["IA", IA], ["TN", TN], ["CO", CO], ["NH", NH], ["MI", MI]]
  const goldStates = new Set(ST_GOLD.filter(([, e]) => ok(e)).map(([, e]) => e.jurisdiction?.state))
  check(`goldens computed in ${goldStates.size} states beyond FL / TX / PA / WA (at least ten required); every one sums to its totals to the cent`, goldStates.size >= 10 && ST_GOLD.every(([, e]) => ok(e) && sumsMatch(e, "seller") && sumsMatch(e, "buyer")), ST_GOLD.filter(([, e]) => !(ok(e) && sumsMatch(e, "seller") && sumsMatch(e, "buyer"))).map(([n]) => n))
  check("…and a side with an unverified line is NEEDS_AGENT_REVIEW (New York City at $2.5M, San Francisco)", has && NYC25?.buyer?.review?.state === NS.NEEDS_AGENT_REVIEW && SF?.seller?.review?.state === NS.NEEDS_AGENT_REVIEW, [NYC25?.buyer?.review?.state, SF?.seller?.review?.state])
  const W_ = RS.TITLE_REGIME_WORDS ?? {}
  check("title regime is printed where it is cited: New Mexico (promulgated) and Iowa (title guaranty, private title insurance barred) say so on the owner's-title line", typeof W_.promulgated === "string" && typeof W_.state_title_guaranty === "string" && (lineOf(g({ price: 400000, state: "NM" }), "ownerTitle")?.note ?? "").includes(W_.promulgated) && (lineOf(IA, "ownerTitle")?.note ?? "").includes(W_.state_title_guaranty), [lineOf(g({ price: 400000, state: "NM" }), "ownerTitle")?.note, lineOf(IA, "ownerTitle")?.note])
  check("…POSITIVE CONTROL: a state with no cited regime (Georgia) prints no regime sentence", ok(GA) && !/Title rates here:/.test(lineOf(GA, "ownerTitle")?.note ?? "") && /Title rates here:/.test(lineOf(IA, "ownerTitle")?.note ?? ""), lineOf(GA, "ownerTitle")?.note)
  const stPanels = [NYC, CHI, VA, HOW].map((e) => (ok(e) ? attempt(() => NS.estimatePanelRows(e, "seller")) : null))
  check("the new lines print in plain English: no enum or snake_case in the New York City, Chicago, Virginia or Howard County panels", stPanels.every((p) => ok(p) && !/\b[a-z]+_[a-z_]+\b/.test(JSON.stringify(p))), stPanels.map((p) => (JSON.stringify(p).match(/\b[a-z]+_[a-z_]+\b/) ?? [""])[0]))

  section("G06 — G159-06: the SAME engine everywhere, county differences, a stale table asks for refresh, PDF = UI")
  const SCC = await tryLoad("lib/offers/seller-closing-costs.ts")
  const LPB = await tryLoad("lib/workflow/intelligence/listing-presentation-builder.ts")
  // Two more cited goldens (CA, AZ) beside the eighteen above. CA: Cal. Rev. & Tax. Code § 11911 — $0.55 per $500: 500,000 ÷ 500 × 0.55 =
  // $550, the seller's by custom; the city tax is a needs-review line. AZ: no transfer tax on a conveyance — a cited "none".
  const CA5 = g({ price: 500000, state: "CA" })
  const AZ = g({ price: 450000, state: "AZ", county: "Maricopa" })
  check("CA golden: the county documentary transfer tax at $500,000 is $550.00, the seller's, cited (§ 11911), and the city tax is a needs-review line", flatIs(lineOf(CA5, "transferTax")?.seller, 550) && lineOf(CA5, "transferTax")?.tier === "state_rule" && /11911/.test(lineOf(CA5, "transferTax")?.source?.citation ?? "") && lineOf(CA5, "localTransferTax")?.seller === null && /^Unavailable — needs agent review: \S/.test(lineOf(CA5, "localTransferTax")?.badge ?? ""), [lineOf(CA5, "transferTax")?.seller, lineOf(CA5, "localTransferTax")?.badge])
  check("AZ golden: no transfer tax — a cited \"none\" ($0.00 on both sides, state rule with an https source), never a guessed rate", /^Transfer tax — none/.test(lineOf(AZ, "transferTax")?.label ?? "") && flatIs(lineOf(AZ, "transferTax")?.seller, 0) && flatIs(lineOf(AZ, "transferTax")?.buyer, 0) && /^https:\/\//.test(lineOf(AZ, "transferTax")?.source?.url ?? ""), lineOf(AZ, "transferTax"))
  check("Florida county difference, two counties: Miami-Dade's deed stamps ($0.60/$100 → $3,000.00 at $500,000) differ from Santa Rosa's state rate ($0.70/$100 → $2,800.00 at $400,000) per $100 of price", flatIs(lineOf(miamiSfr, "transferTax")?.seller, 3000) && flatIs(lineOf(santaRosa, "transferTax")?.seller, 2800) && lineOf(miamiSfr, "transferTax")?.tier === "county_rule" && lineOf(santaRosa, "transferTax")?.tier === "state_rule", [lineOf(miamiSfr, "transferTax")?.seller, lineOf(santaRosa, "transferTax")?.seller])
  // A "varies" payer that comes from the REGIONAL CONVENTION (no cited payer row) takes the convention's own reviewed widths — the seller
  // half to all, the buyer none to half (lib/offers/regional-closing-costs.ts sellerShareFactor / buyerShareFactor, merged onto the engine
  // before the breakdowns moved onto it) — so the two sides never double-claim. CA $500,000, owner's title band 0.20%–0.45%:
  // $1,000.00 / $1,625.00 / $2,250.00 → seller $500.00 / $1,218.75 / $2,250.00, buyer $0.00 / $406.25 / $1,125.00 (bases sum to $1,625.00).
  const caOT = lineOf(CA5, "ownerTitle")
  const claimsTwice = (l: any, whole: number) => cents(l?.seller?.base ?? 0) + cents(l?.buyer?.base ?? 0) > cents(whole)
  check("a convention-set 'varies' owner's-title payer (CA, no payer row): seller half to all, buyer none to half, and the two bases sum to the band's base — no double claim",
    rangeIs(caOT?.seller, 500, 1218.75, 2250) && rangeIs(caOT?.buyer, 0, 406.25, 1125) && !claimsTwice(caOT, 1625) && caOT?.tier === "regional_default", [caOT?.seller, caOT?.buyer, caOT?.tier])
  check("…POSITIVE CONTROL: the double-claim finder recognises the shape it guards against (both sides charged the whole $1,625.00 base)",
    claimsTwice({ seller: { base: 1625 }, buyer: { base: 1625 } }, 1625) && !claimsTwice({ seller: { base: 1218.75 }, buyer: { base: 406.25 } }, 1625))

  // THE SAME ENGINE: the seller and buyer breakdowns (lib/offers/seller-closing-costs.ts, lib/offers/buyer-closing-costs.ts — the net
  // sheet's closing-cost section, the portal buyer card, the closing-cost accuracy grader, the transaction proration door) print the
  // engine's figures to the cent, in eleven fixtures across ten states (Florida twice). RED AT BASE: they priced the regional band.
  const SELLER_KEYS = ["transferTax", "transferSurtax", "localTransferTax", "localTransferSurtax", "stateTechnologyFee", "ownerTitle", "settlementFee", "recording"]
  const BUYER_KEYS = ["ownerTitle", "settlementFee", "recording", "transferTax", "transferSurtax", "localTransferTax", "localTransferSurtax", "stateTechnologyFee"]
  const NOT_CLOSING = new Set(["Real estate commission", "Mortgage payoff", "Buyer closing-cost credit", "Property-tax proration"])
  const FX: Array<{ name: string; price: number; state: string; county?: string | null; municipality?: string | null; propertyType?: string | null }> = [
    { name: "FL Santa Rosa", price: 400000, state: "FL", county: "Santa Rosa" }, { name: "FL Miami-Dade", price: 500000, state: "FL", county: "Miami-Dade", propertyType: "single_family" },
    { name: "TX Harris", price: 375000, state: "TX", county: "Harris" }, { name: "PA Philadelphia", price: 300000, state: "PA", municipality: "Philadelphia" },
    { name: "WA Seattle", price: 800000, state: "WA", county: "King", municipality: "Seattle" }, { name: "NY New York City", price: 1500000, state: "NY", county: "Kings", municipality: "New York City", propertyType: "condo" },
    { name: "CA", price: 500000, state: "CA" }, { name: "IL Chicago", price: 500000, state: "IL", county: "Cook", municipality: "Chicago" },
    { name: "GA", price: 400000, state: "GA" }, { name: "AZ Maricopa", price: 450000, state: "AZ", county: "Maricopa" }, { name: "CO", price: 500000, state: "CO" },
  ]
  type Pair = { low: number | null; high: number | null }
  const pairsEqual = (a: Pair[], b: Pair[]) => a.length === b.length && a.every((p, i) => p.low === b[i].low && p.high === b[i].high)
  const sellerPairs = (fx: (typeof FX)[number]) => {
    const e = est({ price: fx.price, state: fx.state, county: fx.county ?? null, municipality: fx.municipality ?? null, propertyType: fx.propertyType ?? null, commission: null, payoffs: null })
    const m = typeof SCC.estimateSellerClosingCosts === "function" ? attempt(() => SCC.estimateSellerClosingCosts({ salePrice: fx.price, state: fx.state, county: fx.county ?? null, municipality: fx.municipality ?? null, propertyType: fx.propertyType ?? null, asOf: AS_OF, commission: null, mortgagePayoff: null })) : null
    const ePairs: Pair[] = ok(e) ? e.lines.filter((l: any) => SELLER_KEYS.includes(l.key) && (l.key === "transferTax" || l.sides.includes("seller"))).map((l: any) => (l.seller ? { low: cents(l.seller.low), high: cents(l.seller.high) } : { low: null, high: null })) : []
    const mPairs: Pair[] = ok(m) ? (m as any).lines.filter((l: any) => !NOT_CLOSING.has(l.label)).map((l: any) => (l.pending ? { low: null, high: null } : { low: cents(l.low), high: cents(l.high) })) : []
    return { ePairs, mPairs }
  }
  const sellerParity = FX.map((fx) => ({ fx: fx.name, ...sellerPairs(fx) }))
  const sellerOff = sellerParity.filter((p) => p.ePairs.length === 0 || !pairsEqual(p.ePairs, p.mPairs))
  check(`seller breakdown = the engine's seller share, line by line to the cent (pending exactly where the engine cannot price), in ${FX.length} fixtures across ${new Set(FX.map((f) => f.state)).size} states`, sellerOff.length === 0, sellerOff.map((p) => ({ fx: p.fx, engine: p.ePairs, module: p.mPairs })).slice(0, 3))
  const buyerOff = FX.map((fx) => {
    const e = est({ price: fx.price, state: fx.state, county: fx.county ?? null, municipality: fx.municipality ?? null, propertyType: fx.propertyType ?? null, commission: null, payoffs: null, buyerFinancing: { kind: "cash" } })
    const m = typeof BCC.estimateBuyerClosingCosts === "function" ? attempt(() => BCC.estimateBuyerClosingCosts({ purchasePrice: fx.price, loanAmount: 0, sellerCredit: 0, state: fx.state, county: fx.county ?? null, municipality: fx.municipality ?? null, propertyType: fx.propertyType ?? null, asOf: AS_OF })) : null
    const eLines = ok(e) ? e.lines.filter((l: any) => BUYER_KEYS.includes(l.key) && l.sides.includes("buyer")) : []
    const sum = (ls: any[], k: "low" | "high") => ls.reduce((a: number, l: any) => a + cents(l.buyer[k]), 0)
    const ePriced = eLines.filter((l: any) => l.buyer), eUnpriced = eLines.filter((l: any) => !l.buyer)
    const mPriced = ok(m) ? (m as any).lines.filter((l: any) => !l.pending && !/insurance \(year one/i.test(l.label)) : []
    const mPendingEngine = ok(m) ? (m as any).lines.filter((l: any) => l.pending && eUnpriced.some((u: any) => u.label === l.label)) : []
    const good = ok(e) && ok(m) && ePriced.length > 0 && sum(ePriced, "low") === mPriced.reduce((a: number, l: any) => a + cents(l.low), 0) && sum(ePriced, "high") === mPriced.reduce((a: number, l: any) => a + cents(l.high), 0) && mPendingEngine.length === eUnpriced.length
    return good ? null : { fx: fx.name, engine: ok(e) ? [sum(ePriced, "low"), sum(ePriced, "high"), eUnpriced.length] : e, module: ok(m) ? [mPriced.map((l: any) => [l.label, l.low, l.high])] : m }
  }).filter(Boolean)
  check(`buyer breakdown (cash) = the engine's buyer share to the cent — owner's title + settlement + recording & transfer; every part the engine cannot price is its own pending line — in the same ${FX.length} fixtures`, buyerOff.length === 0, buyerOff.slice(0, 3))
  const doctored = sellerParity.find((p) => p.fx === "PA Philadelphia")
  check("…POSITIVE CONTROL: the parity comparator flags a breakdown one cent off the engine (Philadelphia's transfer line + $0.01)", !!doctored && doctored.ePairs.length > 0 && !pairsEqual(doctored.ePairs, doctored.mPairs.map((p, i) => (i === 0 && p.low != null ? { low: p.low + 1, high: (p.high ?? 0) + 1 } : p))))
  const phl = sellerParity.find((p) => p.fx === "PA Philadelphia")
  // Philadelphia: the Commonwealth's 1% + the City's 3.578% (eff. 2025-07-01; the row's citation: "3.578% (City) + 1% (Commonwealth) =
  // 4.578%"), half each by custom: 300,000 × 1% ÷ 2 = $1,500.00 and 300,000 × 3.578% ÷ 2 = $5,367.00 — $6,867.00 on the seller.
  check("…NEGATIVE CONTROL driven: Philadelphia's seller breakdown carries the CITY realty transfer tax ($1,500.00 state + $5,367.00 city = 300,000 × 4.578% ÷ 2), not a statewide band", !!phl && phl.mPairs[0]?.low === 150000 && phl.mPairs.filter((p) => p.low != null).slice(0, 2).reduce((a, p) => a + (p.low ?? 0), 0) === 686700, phl?.mPairs)
  const SAME_ENGINE_FILES = ["lib/offers/seller-closing-costs.ts", "lib/offers/buyer-closing-costs.ts", "lib/workflow/intelligence/listing-presentation-builder.ts"]
  check("the breakdowns and the agent packet's net sheet CALL the engine (stripped source): estimateClosingCosts in both breakdowns; buildSellerNetOptions with estimate facts in the packet, and the packet's own call of computeNetSheet hands it the estimate date (159D)", /\bestimateClosingCosts\s*\(/.test(code(SAME_ENGINE_FILES[0])) && /\bestimateClosingCosts\s*\(/.test(code(SAME_ENGINE_FILES[1])) && /buildSellerNetOptions\s*\(\s*\{[\s\S]{0,900}\bestimate\s*:/.test(code(SAME_ENGINE_FILES[2])) && /\bcomputeNetSheet\s*\([^;]{0,600}\{\s*estimate\s*:\s*\{\s*asOf\s*:/.test(code(SAME_ENGINE_FILES[2])), SAME_ENGINE_FILES.map((f) => [f, /\bestimateClosingCosts\s*\(|\bestimate\s*:/.test(code(f))]))
  const pkt = typeof LPB.computeNetSheet === "function" && typeof NS.resolveSellerCommissionTerm === "function" ? attempt(() => LPB.computeNetSheet({ low: 380000, mid: 400000, high: 420000 }, "FL", NS.resolveSellerCommissionTerm({ enteredPct: 5 }), { county: "Santa Rosa", estimate: { asOf: AS_OF } })) : null
  check("the agent packet's net sheet (computeNetSheet) carries the engine's estimate on each option — the $400,000 option's deed stamps are the engine's $2,800.00", ok(pkt) && (pkt as any[]).length === 3 && flatIs(lineOf((pkt as any[])[1]?.option?.estimate, "transferTax")?.seller, 2800), ok(pkt) ? (pkt as any[]).map((r) => !!r?.option?.estimate) : pkt)
  // No second calculator: outside the engine, no app / lib file reads the regional convention's money fields (stripped code, strings blanked).
  const CONV_MONEY = /\.(transferTaxPct|ownerTitleLowPct|ownerTitleHighPct|settlementFeeLow|settlementFeeHigh|recordingFeeLow|recordingFeeHigh)\b/
  const walk = (dir: string): string[] => { const p = join(ROOT, dir); if (!existsSync(p)) return []; const out: string[] = []; for (const n of readdirSync(p)) { if (n === "node_modules" || n.startsWith(".")) continue; const rel = `${dir}/${n}`; const st = statSync(join(ROOT, rel)); if (st.isDirectory()) out.push(...walk(rel)); else if (/\.(ts|tsx)$/.test(n)) out.push(rel) } return out }
  const scanned = [...walk("lib"), ...walk("app")]
  const ENGINE_HOME = new Set(["lib/offers/net-sheet-calc.ts", "lib/offers/regional-closing-costs.ts"])
  const secondCalc = scanned.filter((f) => !ENGINE_HOME.has(f) && CONV_MONEY.test(blankStrings(code(f))))
  check(`no second closing-cost calculator: outside the engine, none of ${scanned.length} app / lib files prices from the regional convention's money fields (RED AT BASE: the two breakdowns did)`, scanned.length > 500 && secondCalc.length === 0, secondCalc)
  check("…POSITIVE CONTROL: the finder sees `price * conv.transferTaxPct / 100` in code, and not in a tombstone comment", CONV_MONEY.test(blankStrings(stripComments("const t = price * conv.transferTaxPct / 100"))) && !CONV_MONEY.test(blankStrings(stripComments("// TOMBSTONE: price * conv.transferTaxPct / 100\nconst t = 1"))))

  // A STALE TABLE ASKS FOR REFRESH. The fresh date is the latest read date in the table; the stale date is one day past the refresh
  // window after it (both derived from the rows, not pinned).
  const reads = RULES.map((r) => String(r.retrievedOn)).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s)).sort()
  const refreshDays = typeof RS.RULE_TABLE_REFRESH_DAYS === "number" ? RS.RULE_TABLE_REFRESH_DAYS : NaN
  const lastRead = reads[reads.length - 1] ?? "2026-12-04"
  const staleAsOf = Number.isFinite(refreshDays) ? new Date(Date.parse(`${lastRead}T00:00:00Z`) + (refreshDays + 1) * 86400000).toISOString().slice(0, 10) : "2027-12-06"
  const fresh = est({ price: 400000, state: "FL", county: "Santa Rosa", asOf: lastRead, commission: null, payoffs: [] })
  const stale = est({ price: 400000, state: "FL", county: "Santa Rosa", asOf: staleAsOf, commission: null, payoffs: [] })
  const ruleTiers = new Set(["state_rule", "county_rule", "municipality_rule"])
  const staleRuleLines = ok(stale) ? stale.lines.filter((l: any) => ruleTiers.has(l.tier)) : []
  check(`NEGATIVE: a rule table read more than ${refreshDays} days before the estimate (as of ${staleAsOf}) asks for REFRESH — every cited line drops to low confidence with "Refresh needed", and the side is NEEDS_AGENT_REVIEW, never a confident number`, staleRuleLines.length >= 3 && staleRuleLines.every((l: any) => l.confidence === "low" && /^Refresh needed — this rule was read on \d{4}-\d{2}-\d{2}/.test(l.badge ?? "")) && stale.seller.review.state === NS.NEEDS_AGENT_REVIEW && /needs agent review|BEFORE/.test(stale.seller.proceedsLabel), staleRuleLines.map((l: any) => [l.key, l.confidence, l.badge]).slice(0, 3))
  check(`…POSITIVE CONTROL: the same deal as of the table's latest read (${lastRead}) carries no refresh badge`, ok(fresh) && fresh.lines.filter((l: any) => ruleTiers.has(l.tier)).length >= 3 && !fresh.lines.some((l: any) => /Refresh needed/.test(l.badge ?? "")), ok(fresh) ? fresh.lines.map((l: any) => l.badge).filter(Boolean) : fresh)
  const staleModule = typeof SCC.estimateSellerClosingCosts === "function" ? attempt(() => SCC.estimateSellerClosingCosts({ salePrice: 400000, state: "FL", county: "Santa Rosa", asOf: staleAsOf, commission: null })) : null
  check("…and the seller breakdown carries the refresh words on its stale lines (the same engine, the same answer)", ok(staleModule) && (staleModule as any).lines.some((l: any) => l.label === "Transfer / deed tax (seller share)" && /Refresh needed/.test(l.note ?? "")), ok(staleModule) ? (staleModule as any).lines.map((l: any) => l.note).slice(2, 4) : staleModule)

  // PDF = UI for one fixture (Philadelphia): the printed estimate is the panel the screen prints — every row's label and amount in the
  // PDF table, every row's source sentence, the totals — and the PDF renders.
  const phlEst = philly
  const phlPanel: any = ok(phlEst) ? attempt(() => NS.estimatePanelRows(phlEst, "seller")) : null
  const phlSpec: any = ok(phlPanel) && typeof PDF.netSheetPdfSpec === "function" ? attempt(() => PDF.netSheetPdfSpec({ propertyAddress: "1 Example St, Philadelphia, PA", scenarios: [{ label: "Estimate", salePrice: 300000, commission: null, closingCosts: null, mortgagePayoff: null, netProceeds: 0 }], estimate: phlPanel }, { brokerageName: "Example Realty" }, "December 4, 2026")) : null
  const phlTable = ok(phlSpec) ? phlSpec.sections.find((s: any) => s.heading === phlPanel.heading)?.table?.rows ?? [] : []
  const phlBullets: string[] = ok(phlSpec) ? phlSpec.sections.find((s: any) => s.heading === "Where each estimate comes from")?.bullets ?? [] : []
  const phlTotals: string[] = ok(phlSpec) ? phlSpec.sections.find((s: any) => s.heading === "Estimate totals")?.paragraphs ?? [] : []
  check("PDF = UI (Philadelphia): every panel row's label and amount is the PDF table's row, in order; each row's source is printed; the totals line is the panel's", ok(phlPanel) && phlPanel.rows.length >= 4 && phlTable.length === phlPanel.rows.length && phlPanel.rows.every((r: any, i: number) => phlTable[i]?.[0] === r.label && phlTable[i]?.[1] === r.amount) && phlPanel.rows.every((r: any, i: number) => (phlBullets[i] ?? "").startsWith(`${r.label}: paid by`) && (phlBullets[i] ?? "").includes(r.source)) && phlTotals[0] === `${phlPanel.totalLabel}: ${phlPanel.total}`, { panel: ok(phlPanel) ? phlPanel.rows.map((r: any) => [r.label, r.amount]) : phlPanel, pdf: phlTable })
  const phlBytes: any = ok(phlSpec) && typeof PDF.renderClientPdf === "function" ? await PDF.renderClientPdf(phlSpec).catch((e: Error) => ({ __threw: e.message })) : null
  check("…and that spec RENDERS (pdf-lib, in memory): a PDF document comes back", ok(phlBytes) && phlBytes instanceof Uint8Array && phlBytes.length > 2000 && String.fromCharCode(...phlBytes.slice(0, 5)) === "%PDF-", ok(phlBytes) ? phlBytes.length : phlBytes)
  check("…POSITIVE CONTROL: the row comparator sees a PDF row whose amount differs from the panel's", ok(phlPanel) && phlPanel.rows.length > 0 && !phlPanel.rows.every((r: any, i: number) => (i === 0 ? [r.label, `${r.amount} `] : phlTable[i])?.[1] === r.amount))

  await followUp2()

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
  · Only the places with rows (Santa Rosa, Okaloosa, Escambia, Walton, Miami-Dade, Harris, Philadelphia, Seattle, New York City,
    Chicago, Clark, Howard, Frederick, Barnstable, Wayne, Washington County OR, San Francisco) answer at county or city level; every
    other county answers from the state row or the labelled regional default with a "County needed" badge. Baltimore County and
    Baltimore City (and Los Angeles County and City) share one place key, so neither has its own row — the state's review line stands.
  · ST: the state table covers the transfer / deed / excise tax in all 51; mortgage and intangible taxes only where read (AL, FL, GA,
    MN, TN, VA; New York's is a review line); recording fees only for FL, Harris and Alaska; the title regime only for TX, FL, NM and
    IA — every other dimension falls to the labelled regional default at LOW confidence, which makes the side NEEDS_AGENT_REVIEW.
    "51 of 51" counts rows, not verified rates: ${nReview} states are "unavailable — needs agent review" and say so when driven.
  · The transactions closing-cost door (app/actions/transactions/closing-cost-estimate.ts) is not given the executed contract's facts by
    this lane: after-contract replacement is proven in the producer (T31) and through its inputs, not through that door.
  · G06: buyer parity is driven for a CASH buyer (owner's title, settlement, recording and transfer); the financed buyer's loan lines
    (note stamps, intangible tax, prepaid interest) are the engine's lines printed under the engine's labels, read in the probe, not
    summed here. The escrow-deposit line in the buyer breakdown is NOT the engine's (the engine has no escrow-deposit line). The
    "no second calculator" scan reads the seven convention money fields only — a calculator that hard-codes its own percentage
    without those fields is caught by SRC / the lane's grep, not by this scan. PDF = UI is proven on the spec and on rendered BYTES;
    the rendered page was looked at by hand once (lane report), not here.
  · Disclaimer spellings OUTSIDE this lane's files (lib/marketing/estimate-sources.ts, lib/kernel/equity-trigger.ts,
    lib/market-reports/contract.ts, lib/market-reports/producer.ts, lib/listing-presentation/meeting-kit.ts) are not checked
    here — listed CROSS-LANE in the lane report. (lib/offers/seller-closing-costs.ts joined the checked files on 2026-12-07.)
  · FU2: the five folds run on the in-memory database, which does not model RLS (it admits every row) or project the drilldown's
    agents → users name embed; who may read these reports is lane 159A1's and is not judged here. The surfaces that print the count
    (reports, source analytics, source detail, the revenue pipeline page, the source e-mail and the reports e-mail) are read from
    stripped SOURCE, not rendered. The year test in generateTransactionPipelineReport reads the clock (no asOf), so its fixture closes
    in 2999. THE SWEEP sees a 3 / 2.5 / 6 % rate written as "* 0.0x" or "0.0x *", a commission- or GCI-named constant, a "?? / ||"
    fallback rate, and the phrases "assumed commission" / "default commission rate", over app, lib, services, hooks, contexts,
    constants, workflows, remotion, supabase/functions, plugins, tools and types (scripts/ and e2e/ excluded). It does NOT see
    "* 3 / 100", a rate held in a variable with another name, or other rates (5 %, 2 %); the income engine's fixed $3,500 referral
    and $8,000-per-listing figures are outside its pattern. Two hits are OPEN (agent-facing action-queue / income-engine estimates
    priced at list price × 2.5%) — listed above and in the lane report, not fixed by this lane.
`)
  process.exit(failed === 0 ? 0 : 1)
}

// ═══ FU2 — follow-up 2 (2026-12-07): REVENUE IS THE RECORDED COMMISSION ═══════════════════════════════════════════════════════════
// Owner ruling: no figure nobody entered. Five report folds priced a missing commission as purchase_price × 0.03
// (app/actions/source-analytics.ts ×3, lib/kernel/reporting.ts ×2). Each is DRIVEN here on the in-memory database through its real
// export and real gates (requireCallerTenant, the session's report scope): a recorded commission is that revenue; a closed deal with
// none recorded (null, or the column's DEFAULT 0) is $0 and is COUNTED; an open deal is neither; a funded deal is closed. Then the
// tree sweep for the same shape (stripped source, every hit listed), the revenue forecast's 2.5% fallback, and the dead 2% closing-cost
// percent. RED AT BASE: W159C_ROOT=<base tree> (the lane report quotes the run).
const FU_AGENT = randomUUID(), FU_AGENT_USER = randomUUID()
const FU_CREATED = "2026-06-01T12:00:00.000Z"
const FU_CLOSED_ON = "2026-11-20"
/** generateTransactionPipelineReport counts "closed this year" against the CLOCK's year and takes no asOf; a close date after any
 *  plausible run date keeps the fixture clock-independent (the year-start test is `close_date >= 1 January of this year`). */
const FU_PIPE_CLOSED_ON = "2999-01-15"
const FU_FROM = "2026-01-01T00:00:00.000Z", FU_TO = "2026-12-04T23:59:59.999Z"
const FU_PRICE = 400000, FU_RECORDED = 5000
function revenueWorld(deal: Record<string, unknown>) {
  const m: any = memSupabase({
    // The report-scope reader: a single-office brokerage, so the broker seat is brokerage-wide.
    brokerages: [{ id: SESSION_B, plan_tier: "brokerage" }],
    locations: [],
    users: [{ id: SESSION_U, brokerage_id: SESSION_B, user_type: "broker", platform_role: null, team_id: null, first_name: "Bea", last_name: "Broker" }],
    agents: [{ id: FU_AGENT, user_id: FU_AGENT_USER, brokerage_id: SESSION_B }],
    contacts: [], leads: [], raw_scraped_leads: [], activities: [], messages: [], marketing_campaigns: [], vendor_usage_tracking: [],
    transactions: [{ id: randomUUID(), brokerage_id: SESSION_B, agent_id: FU_AGENT, contact_id: null, deal_name: "Fixture deal", source: "zillow", source_family: "lead", purchase_price: FU_PRICE, status: "closed", stage: "CLOSED", close_date: FU_CLOSED_ON, created_at: FU_CREATED, ...deal }],
  }, { uuidIds: true })
  m.auth = { getUser: async () => ({ data: { user: { id: SESSION_U, email: "seat@example.test", user_metadata: {} } }, error: null }) }
  return m
}
const FU_CTX = { userId: SESSION_U, agentId: "", brokerageId: SESSION_B, userType: "broker", locationId: null, teamId: null }

/** The five sites' readings for ONE deal, each through its own export on a fresh database. */
async function fiveSites(SA: any, REP: any, deal: Record<string, unknown>) {
  const G = globalThis as any
  const run = async (fn: () => Promise<any>) => { G.__C159.client = revenueWorld(deal); try { return await quiet(fn) } catch (e) { return { __threw: (e as Error)?.message ?? String(e) } } finally { G.__C159.client = null } }
  const perf = typeof SA.getSourcePerformance === "function" ? await run(() => SA.getSourcePerformance({ brokerageId: SESSION_B, agentIds: null, dateFrom: FU_FROM, dateTo: FU_TO })) : { __threw: "getSourcePerformance absent" }
  const drill = typeof SA.getSourceDrilldown === "function" ? await run(() => SA.getSourceDrilldown(SESSION_B, "zillow::lead", null, FU_FROM, FU_TO)) : { __threw: "getSourceDrilldown absent" }
  const kSrc = typeof REP.generateSourcePerformanceReport === "function" ? await run(() => REP.generateSourcePerformanceReport({ ctx: FU_CTX, dateFrom: FU_FROM, dateTo: FU_TO })) : { __threw: "generateSourcePerformanceReport absent" }
  const pipeDeal = { ...deal, close_date: deal.close_date === undefined ? FU_PIPE_CLOSED_ON : deal.close_date }
  const kPipe = typeof REP.generateTransactionPipelineReport === "function"
    ? await (async () => { G.__C159.client = revenueWorld(pipeDeal); try { return await quiet(() => REP.generateTransactionPipelineReport({ ctx: FU_CTX })) } catch (e) { return { __threw: (e as Error)?.message } } finally { G.__C159.client = null } })()
    : { __threw: "generateTransactionPipelineReport absent" }
  const src = (perf as any)?.sources?.find((s: any) => s.source === "zillow" && s.source_family === "lead")
  const month = String((deal.close_date ?? FU_CLOSED_ON) as string).slice(0, 7)
  const tl = (drill as any)?.timeline?.find((t: any) => t.month === month)
  const ag = (drill as any)?.agents?.find((a: any) => a.agent_id === FU_AGENT)
  const ks = (kSrc as any)?.data?.sources?.find((s: any) => s.source === "zillow")
  const kp = (kPipe as any)?.data
  return {
    raw: { perf, drill, kSrc, kPipe },
    s1: src ? { revenue: src.revenue_attributed, uncounted: src.closed_without_commission, closed: src.closed_count, summaryUncounted: (perf as any)?.summary?.closed_without_commission } : null,
    s2: tl ? { revenue: tl.revenue, uncounted: tl.closed_without_commission } : null,
    s3: ag ? { revenue: ag.revenue, uncounted: ag.closed_without_commission } : null,
    s4: ks ? { revenue: ks.revenue, uncounted: ks.closed_without_commission, summaryUncounted: (kSrc as any)?.data?.summary?.closed_without_commission } : null,
    s5: kp ? { revenue: kp.closedYTDValue, uncounted: kp.closedYTDWithoutCommission, closed: kp.closedYTD } : null,
  }
}

// The sweep for the same shape: an assumed commission RATE multiplied into money, a commission/GCI constant or fallback rate, or the
// words. Numbers and named rates are matched on comment- AND string-blanked source (blankStrings — offsets intact, so a hit's line is
// exact); the words on comment-blanked source (blankComments — a label that says "assumed commission" is itself a finding).
const SWEEP_ROOTS = ["app", "lib", "services", "hooks", "contexts", "constants", "workflows", "remotion", "supabase/functions", "plugins", "tools", "types"]
const RATE_TIMES = /\*\s*0?\.0(?:3|25|6)(?!\d)|(?<![\d.])0?\.0(?:3|25|6)\s*\*/g
const RATE_NAMED = /(?:commission|gci)\w*\s*(?:[:=]|\?\?|\|\|)\s*0?\.\d+|(?:\?\?|\|\|)\s*0?\.0(?:3|25|6)(?!\d)/gi
const RATE_WORDS = /assumed[\s_-]*commission|default[\s_-]*commission[\s_-]*rate/gi
function sweepHits(raw: string): Array<{ line: number; match: string }> {
  const out: Array<{ line: number; match: string }> = []
  const noStrings = blankStrings(raw), noComments = blankComments(raw)
  for (const [re, text] of [[RATE_TIMES, noStrings], [RATE_NAMED, noStrings], [RATE_WORDS, noComments]] as const) {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(text))) out.push({ line: text.slice(0, m.index).split("\n").length, match: m[0].replace(/\s+/g, " ") })
  }
  return out
}
/** EVERY hit, reviewed (2026-12-07): file → [match text, how many, verdict, why]. A hit not on this list, or more of one than
 *  listed, fails. The five fixed sites and the revenue forecast are NOT listed — they must not match at all. */
const SWEEP_REVIEWED: Array<{ file: string; match: string; n: number; verdict: "legitimate" | "OPEN"; why: string }> = [
  { file: "lib/ai/image-generation.ts", match: "* 0.025", n: 1, verdict: "legitimate", why: "image padding in pixels, not money" },
  { file: "lib/ai/image-generation.ts", match: "* 0.06", n: 1, verdict: "legitimate", why: "text band height in pixels, not money" },
  { file: "lib/contacts/persona-layers.ts", match: "* 0.03", n: 1, verdict: "legitimate", why: "evidence confidence step per search, not money" },
  { file: "lib/documents/artifact-pdf.ts", match: "* 0.06", n: 1, verdict: "legitimate", why: "PDF page margin, not money" },
  { file: "lib/intelligence/conversation-insights.ts", match: "* 0.03", n: 1, verdict: "legitimate", why: "score penalty per unanswered question, not money" },
  { file: "lib/kernel/neighbor-farm.ts", match: "* 0.03", n: 1, verdict: "legitimate", why: "mover-likelihood score per year of tenure, not money" },
  { file: "lib/kernel/person-identity.ts", match: "* 0.025", n: 1, verdict: "legitimate", why: "identity-match confidence per corroboration, not money" },
  { file: "lib/video/body-visual-model.ts", match: "* 0.06", n: 2, verdict: "legitimate", why: "video safe-area margins, not money" },
  { file: "remotion/ProductPromoReel.tsx", match: "* 0.06", n: 1, verdict: "legitimate", why: "font size relative to frame width, not money" },
  { file: "remotion/ProductPromoReel.tsx", match: "* 0.03", n: 1, verdict: "legitimate", why: "font size relative to frame width, not money" },
  { file: "lib/kernel/broker-objectives.ts", match: "gci: 0.1", n: 2, verdict: "legitimate", why: "relevance weight of the GCI signal in an objective map, not a rate or money" },
  { file: "lib/kernel/appraisal-negotiation.ts", match: "* 0.03", n: 1, verdict: "legitimate", why: "economics.expectedValueUsd is read only by the model router (lib/ai/models.ts shouldUseExpensiveReasoning) to pick a model tier; never shown, stored as revenue, or invoiced" },
  { file: "lib/offers/offer-strategy-advisor.ts", match: "* 0.025", n: 1, verdict: "legitimate", why: "economics.expectedValueUsd — the same model-routing value hint, never shown or summed as money" },
  { file: "lib/agent-action-queue/composer.ts", match: "* 0.025", n: 1, verdict: "OPEN", why: "an at-risk listing's 'impact' dollars = list price × 2.5% (agent action queue ranking + the dollars shown on the item) — the same invented-commission shape, AGENT-facing; not fixed here (needs the listing agreement's recorded rate), reported and queued" },
  { file: "lib/income-engine/action-recommender.ts", match: "* 0.025", n: 1, verdict: "OPEN", why: "estimated_gci_impact_cents = list price × 2.5% (income-truth page, weekly digest, voice) — the same shape, AGENT-facing; not fixed here, reported and queued" },
]

async function followUp2() {
  section("FU2 — revenue is the RECORDED commission: five report folds DRIVEN, the forecast, the sweep, the dead closing-cost percent")
  const CLP = await tryLoad("lib/finance/commission-leak-policy.ts")
  const hasRec = typeof CLP.recordedCommission === "function" && typeof CLP.closedWithoutCommissionNote === "function"
  check("the ONE reading of 'the commission recorded on this deal' exists (lib/finance/commission-leak-policy.ts recordedCommission + closedWithoutCommissionNote)", hasRec)
  if (hasRec) {
    const rc = CLP.recordedCommission
    check("recordedCommission: a positive recorded amount is itself; 0 (the column DEFAULT), null, blank, negative and non-numbers are 'nothing recorded' (null)", rc(5000) === 5000 && rc("1250.50") === 1250.5 && rc(0) === null && rc(null) === null && rc(undefined) === null && rc("") === null && rc(-10) === null && rc(Number.NaN) === null && rc("abc") === null)
    const n1 = CLP.closedWithoutCommissionNote(1), n2 = CLP.closedWithoutCommissionNote(2), n0 = CLP.closedWithoutCommissionNote(0), open = CLP.closedWithoutCommissionNote(3, "open")
    check("the words: one closed deal / several / none (no words) / open deals in a forecast — plain English, no figure", n1 === "1 closed deal has no commission recorded, so it is not counted in this revenue." && n2 === "2 closed deals have no commission recorded, so they are not counted in this revenue." && n0 === null && open === "3 open deals have no commission recorded, so they are not counted in this forecast.", { n1, n2, n0, open })
  }

  const SA = await tryLoad("app/actions/source-analytics.ts")
  const REP = await tryLoad("lib/kernel/reporting.ts")
  const SITES = [
    ["S1 getSourcePerformance (app/actions/source-analytics.ts)", "s1"],
    ["S2 getSourceDrilldown timeline (app/actions/source-analytics.ts)", "s2"],
    ["S3 getSourceDrilldown agent rows (app/actions/source-analytics.ts)", "s3"],
    ["S4 generateSourcePerformanceReport (lib/kernel/reporting.ts)", "s4"],
    ["S5 generateTransactionPipelineReport closed this year (lib/kernel/reporting.ts)", "s5"],
  ] as const
  const recorded = await fiveSites(SA, REP, { commission_amount: FU_RECORDED })
  const none = await fiveSites(SA, REP, { commission_amount: null })
  const zero = await fiveSites(SA, REP, { commission_amount: 0 })
  const funded = await fiveSites(SA, REP, { status: "funded", stage: "CLOSED", commission_amount: FU_RECORDED })
  const openDeal = await fiveSites(SA, REP, { status: "under_contract", stage: "UNDER_CONTRACT", commission_amount: null })
  const brief = (r: any) => ({ s1: r.s1, s2: r.s2, s3: r.s3, s4: r.s4, s5: r.s5, threw: Object.fromEntries(Object.entries(r.raw).map(([k, v]: [string, any]) => [k, v?.__threw ?? v?.error ?? null])) })
  for (const [label, k] of SITES) {
    const p = (recorded as any)[k], n = (none as any)[k], z = (zero as any)[k]
    check(`${label} — POSITIVE: a closed deal with $${FU_RECORDED} recorded contributes exactly $${FU_RECORDED}, and nothing is counted as unrecorded`, !!p && sameCents(p.revenue, FU_RECORDED) && p.uncounted === 0, brief(recorded))
    check(`${label} — NEGATIVE: a closed deal with NO commission recorded contributes $0 (not price × 3%) and the unrecorded-deal number is 1`, !!n && sameCents(n.revenue, 0) && n.uncounted === 1, brief(none))
    check(`${label} — NEGATIVE: the column DEFAULT 0 is 'nothing recorded' too — $0 and counted, never a $0 commission silently summed`, !!z && sameCents(z.revenue, 0) && z.uncounted === 1, brief(zero))
  }
  check("S1 / S4 summaries carry the unrecorded-deal number the surfaces print (1 for the one closed deal with none recorded)", none.s1?.summaryUncounted === 1 && none.s4?.summaryUncounted === 1 && recorded.s1?.summaryUncounted === 0 && recorded.s4?.summaryUncounted === 0, { s1: none.s1, s4: none.s4 })
  check("CLOSED is the canonical column: a FUNDED deal (closed and disbursed) is closed revenue in all five folds", [funded.s1, funded.s2, funded.s3, funded.s4, funded.s5].every((r: any) => !!r && sameCents(r.revenue, FU_RECORDED) && r.uncounted === 0) && funded.s1?.closed === 1 && funded.s5?.closed === 1, brief(funded))
  check("CONTROL — an OPEN deal with no commission is neither revenue nor an unrecorded CLOSED deal in any fold (the count is closed deals only)", [openDeal.s1, openDeal.s4].every((r: any) => !!r && sameCents(r.revenue, 0) && r.uncounted === 0) && (!openDeal.s2 || (sameCents(openDeal.s2.revenue, 0) && openDeal.s2.uncounted === 0)) && (!openDeal.s3 || (sameCents(openDeal.s3.revenue, 0) && openDeal.s3.uncounted === 0)) && !!openDeal.s5 && sameCents(openDeal.s5.revenue, 0) && openDeal.s5.uncounted === 0 && openDeal.s5.closed === 0, brief(openDeal))
  check("…POSITIVE CONTROL: the fixture really reaches every fold — the open deal shows up as a transaction in S1 and S4 and in the drilldown's rows", (openDeal.raw.perf as any)?.sources?.[0]?.transaction_count === 1 && (openDeal.raw.kSrc as any)?.data?.sources?.[0]?.transaction_count === 1 && ((openDeal.raw.drill as any)?.agents ?? []).some((a: any) => a.agent_id === FU_AGENT && a.transaction_count === 1), brief(openDeal))

  // The SURFACES say it in words (stripped source): every surface that renders one of these totals calls the one wording.
  // Each surface must make EVERY listed call (order-free); a call named only in a comment does not count.
  const note = (arg: string) => new RegExp(`closedWithoutCommissionNote\\(\\s*${arg}`)
  const SURFACES: Array<[string, RegExp[]]> = [
    ["app/dashboard/reports/reports-client.tsx", [note("topSource\\.closed_without_commission"), note("source\\.closed_without_commission"), note("pipelineData\\.closedYTDWithoutCommission")]],
    ["app/dashboard/analytics/source/source-analytics-client.tsx", [note("summary\\.closed_without_commission"), note("source\\.closed_without_commission")]],
    ["app/dashboard/analytics/source/[sourceId]/source-detail-client.tsx", [note("s\\.closed_without_commission"), note("a\\.closed_without_commission"), note("data\\.slice\\(-12\\)\\.reduce\\([^;]{0,80}closed_without_commission")]],
    ["app/actions/reporting-kernel.ts", [note("d\\.summary\\.closed_without_commission")]],
    ["app/actions/source-analytics.ts", [note("result\\.summary\\.closed_without_commission"), note("source\\.closed_without_commission")]],
    ["app/dashboard/financials/pipeline/page.tsx", [note("w\\.unpricedCount\\s*,\\s*\"open\"\\s*\\)")]],
  ]
  for (const [f, res] of SURFACES) check(`${f} prints the unrecorded-deal number in words at every total it renders (${res.length} call${res.length === 1 ? "" : "s"} of closedWithoutCommissionNote)`, res.every((re) => re.test(code(f))), res.filter((re) => !re.test(code(f))).map(String))
  check("…POSITIVE CONTROL: the surface finder misses a file that names the wording only in a comment", !note("s\\.closed_without_commission").test(stripComments("// closedWithoutCommissionNote(s.closed_without_commission)\nexport const x = 1\n")) && note("s\\.closed_without_commission").test(stripComments("const t = closedWithoutCommissionNote(s.closed_without_commission)\n")))

  // The revenue FORECAST (lib/financials/revenue-projection.ts) carried the same shape: an unrecorded commission = price × 2.5%.
  const RP = await tryLoad("lib/financials/revenue-projection.ts")
  const NOW = new Date("2026-12-04T00:00:00Z"), in20 = new Date(NOW.getTime() + 20 * 86_400_000).toISOString()
  const rpOk = typeof RP.estimateGci === "function" && typeof RP.projectPipeline === "function"
  check("forecast — NEGATIVE: an open deal with no commission recorded is $0 (not price × 2.5%) and is COUNTED as unpriced in each window", rpOk && RP.estimateGci({ purchase_price: FU_PRICE }) === 0 && (() => { const r = RP.projectPipeline([{ agent_id: "a", stage: "UNDER_CONTRACT", close_date: in20, purchase_price: FU_PRICE, agent: { id: "a", first_name: "A", last_name: "B" } }], NOW); return r.windows.every((w: any) => w.weightedGci === 0 && w.unpricedCount === 1) })(), rpOk ? RP.estimateGci({ purchase_price: FU_PRICE }) : "absent")
  check("forecast — POSITIVE: a recorded commission, an entered estimate (behind a DEFAULT-0 amount), and a recorded percentage × price are each read", rpOk && RP.estimateGci({ commission_amount: FU_RECORDED, purchase_price: FU_PRICE }) === FU_RECORDED && RP.estimateGci({ commission_amount: 0, estimated_commission: 8000 }) === 8000 && RP.estimateGci({ commission_percentage: 3, purchase_price: FU_PRICE }) === 12000)

  // THE SWEEP — every hit listed, none unreviewed.
  const sweepFiles: string[] = []
  const walk = (d: string) => {
    for (const n of readdirSync(join(ROOT, d))) {
      if (n === "node_modules" || n.startsWith(".")) continue
      const rel = `${d}/${n}`
      if (statSync(join(ROOT, rel)).isDirectory()) walk(rel)
      else if (/\.(ts|tsx|js|jsx|mjs)$/.test(n) && !n.endsWith(".d.ts")) sweepFiles.push(rel)
    }
  }
  for (const r of SWEEP_ROOTS) if (existsSync(join(ROOT, r))) walk(r)
  const found: Array<{ file: string; line: number; match: string }> = []
  for (const f of sweepFiles) for (const h of sweepHits(raw(f))) found.push({ file: f, ...h })
  const CONTROL = [
    "const gci = price * 0.03",            // hit — the rate times money
    "const fee = 0.025 * listPrice",       // hit — rate first
    "const r = rate ?? 0.06",              // hit — a fallback rate
    "const COMMISSION_RATE = 0.03",        // hit — a named commission constant
    "const label = \"assumed commission\"", // hit — the words in a label
    "// price * 0.03 in a comment",        // miss — comment
    "const s = \"price * 0.03\"",          // miss — inside a string (the number scans)
    "const pad = width * 0.3",             // miss — not a commission-sized rate
  ].join("\n")
  const ctl = sweepHits(CONTROL)
  check("sweep POSITIVE CONTROL: the finder sees all five live shapes (times, rate-first, fallback, named constant, the words) and misses the comment, the string and a 0.3 factor", ctl.length === 5 && [1, 2, 3, 4, 5].every((l) => ctl.some((h) => h.line === l)), ctl)
  const FIXED = ["app/actions/source-analytics.ts", "lib/kernel/reporting.ts", "lib/financials/revenue-projection.ts"]
  check("the five fixed folds and the forecast no longer match the shape at all (stripped source)", FIXED.every((f) => existsSync(join(ROOT, f)) && sweepHits(raw(f)).length === 0), FIXED.map((f) => [f, sweepHits(raw(f))]))
  const counted = new Map<string, number>()
  for (const h of found) counted.set(`${h.file}|${h.match}`, (counted.get(`${h.file}|${h.match}`) ?? 0) + 1)
  const unreviewed = found.filter((h) => { const r = SWEEP_REVIEWED.find((x) => x.file === h.file && x.match === h.match); return !r || (counted.get(`${h.file}|${h.match}`) ?? 0) > r.n })
  check(`sweep: every hit in ${sweepFiles.length} files (${SWEEP_ROOTS.join(", ")}) is reviewed — ${found.length} hit(s), ${unreviewed.length} unreviewed`, sweepFiles.length > 1000 && unreviewed.length === 0, unreviewed)
  const stale = SWEEP_REVIEWED.filter((x) => (counted.get(`${x.file}|${x.match}`) ?? 0) === 0)
  if (stale.length) console.log(`  · reviewed entries that no longer match (fixed or moved — prune them): ${stale.map((x) => `${x.file} ${x.match}`).join("; ")}`)
  for (const x of SWEEP_REVIEWED.filter((r) => r.verdict === "OPEN" && (counted.get(`${r.file}|${r.match}`) ?? 0) > 0)) console.log(`  · OPEN (not fixed, reported): ${x.file} "${x.match}" — ${x.why}`)

  // THE DEAD DEFAULT — a closing-cost PERCENT must not survive as a fallback; its tombstone names the one engine at its real line.
  const settingsCode = code("lib/brokerage/get-brokerage-settings.ts"), settingsRaw = raw("lib/brokerage/get-brokerage-settings.ts")
  const percentLives = (text: string) => /\bclosing_cost_percent\b/.test(stripComments(text))
  check("get-brokerage-settings.ts no longer types or defaults closing_cost_percent (stripped source)", settingsCode.length > 0 && !percentLives(settingsRaw))
  check("…POSITIVE CONTROL: the percent finder sees a live default and misses a comment-only mention", percentLives("const d = { closing_cost_percent: 0.02 }") && !percentLives("// closing_cost_percent: 0.02 was removed\nconst d = {}"))
  const stone = /TOMBSTONE[\s\S]{0,900}closing_cost_percent[\s\S]{0,900}SURVIVOR: estimateClosingCosts at lib\/offers\/net-sheet-calc\.ts:(\d+)/.exec(settingsRaw)
  const engineLine = stone ? (raw("lib/offers/net-sheet-calc.ts").split("\n")[Number(stone[1]) - 1] ?? "") : ""
  check("…its TOMBSTONE names the survivor at file:line, and that line IS the engine's declaration (derived, not pinned)", !!stone && /export function estimateClosingCosts\s*\(/.test(engineLine), { line: stone?.[1], text: engineLine.slice(0, 80) })
}

main().catch((e) => { console.error(e); console.log(`${passed} passed, ${failed + 1} failed`); console.log("WAVE159_C_FAIL"); process.exit(1) })
