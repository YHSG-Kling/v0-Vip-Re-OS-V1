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
 *   FU3 (follow-up 3, 2026-12-07) AN IMPACT FIGURE IS ONE SOMEBODY ENTERED: the ONE ladder (lib/finance/commission-leak-policy.ts
 *       impactFigure — recorded → entered estimate → entered % × price → the agent's OWN median over 3+ closed deals → no figure,
 *       in words) is driven pure, through loadOwnCommissionHistory on the in-memory database (another agent's and another tenant's
 *       deals never feed it), through recommendActionsForAgent (the income engine) and composeAgentActionQueue (the action queue),
 *       through composeWeekInReviewScript; the surfaces read it through storedImpact; the sweep sees the money-literal shapes
 *   FU4 (follow-up 4, 2026-12-07) A FIGURE NOBODY ENTERED IS NO FIGURE — the three sites FU3 queued: the dead broker-KPI module
 *       (list price × a PERCENT read as a fraction) is deleted with its survivors named at file:line and checked; the lifetime-value
 *       scorer prices a referral only from the agent's own history (scoreContactNpv, projectAgentSphereReferralValue and
 *       analyzeIncomeGap driven on the in-memory database — the forecast and the gap SAY what they left out); the mail campaign
 *       preview shows entered cost and the agent's own recorded response rate (mailReturnPreview, loadOwnMailRecord driven) and the
 *       return only in words; the sweep's three OPEN hits are gone
 *   FU4b (follow-up 4, merged onto the survivor) what FU4 still lacked against the follow-up's own "done": the scorer's tombstone at
 *       file:line (derived from the estimator's source); the BASIS beside every sphere dollar ("based on your N closed deals" — from
 *       the counted rows' own basis signals) and a stored sphere figure not shown once the ledger no longer values it; the lifetime-
 *       value and forecast reads seated from the SESSION (getAgentIncomeForecast / getAgentLifetimeNpvRanked driven through the seam —
 *       a caller's agent id is ignored, another agent's and another tenant's rows never come back); a refused ledger read is said in words, never a silent $0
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
  check("the PDF prints the estimate panel: the payoff \"Not available\" with its badge, where each figure comes from, and the disclaimer", /Payoff statement needed/.test(pdfText) && /Where each estimate comes from/.test(pdfText) && /Draft wording, not yet approved by VIPAgents\.ai/.test(pdfText) && !/pending counsel review/.test(pdfText), pdfText.slice(0, 300))

  section("DSC — ONE estimate disclaimer set (draft text, marked not yet approved by VIPAgents.ai)")
  const D = typeof NS.estimateDisclaimer === "function" ? NS.estimateDisclaimer : null
  const kinds = ["homeValue", "rent", "sellerCma", "buyerClosingCosts", "sellerNetSheet", "calculator"]
  const all = D ? kinds.map((k) => attempt(() => D(k, { sourceName: "Example Source", asOfDate: "2026-12-01", range: "$400,000 to $440,000", brokerageName: "Example Realty", agentName: "Pat Agent" }))) : []
  check("estimateDisclaimer gives one sentence set for all six estimate kinds, each display marked \"Draft wording, not yet approved by VIPAgents.ai\" (WORDING MOVED 2026-12-30 from \"Draft — pending counsel review\")", all.length === 6 && all.every((d: any) => ok(d) && d.status === "Draft wording, not yet approved by VIPAgents.ai" && d.display.endsWith("(Draft wording, not yet approved by VIPAgents.ai.)") && d.missing.length === 0), all.map((d: any) => d?.kind ?? d))
  const hv = D ? attempt(() => D("homeValue", {})) : null
  check("a variable the caller does not hold is NEVER invented: it is listed as missing and neutral words stand in", ok(hv) && JSON.stringify((hv as any).missing) === JSON.stringify(["sourceName", "asOfDate", "range", "brokerageName"]) && /this brokerage's opinion of value/.test((hv as any).text) && !/\(range/.test((hv as any).text), hv)
  check("the calculator engine's general disclaimer IS the set's calculator sentence", !!D && E.DISCLAIMERS?.general === (D("calculator") as any).display, E.DISCLAIMERS?.general)
  const opts = typeof NS.buildSellerNetOptions === "function" ? attempt(() => NS.buildSellerNetOptions({ state: "FL", commission: NS.resolveSellerCommissionTerm({ enteredPct: 5 }), known: {}, prices: [{ pricePoint: "target", price: 400000, source: "the price entered" }] })) : null
  check("the seller net sheet's disclaimer carries the set's net-sheet sentence", !!D && ok(opts) && String((opts as any).disclaimer).includes((D("sellerNetSheet") as any).display), (opts as any)?.disclaimer)
  check("the estimate panel prints the side's sentence (seller net sheet / buyer closing costs)", !!D && ok(panelSR) && (panelSR as any).disclaimer === santaRosa.disclaimers.seller.display && /not a Loan Estimate or a Closing Disclosure/.test((attempt(() => NS.estimatePanelRows(santaRosa, "buyer")) as any)?.disclaimer ?? ""), (panelSR as any)?.disclaimer)
  const bcc = typeof BCC.estimateBuyerClosingCosts === "function" ? attempt(() => BCC.estimateBuyerClosingCosts({ purchasePrice: 400000, state: "TX", loanAmount: 320000, sellerCredit: 0 })) : null
  check("the buyer closing-cost breakdown (lib/offers/buyer-closing-costs.ts) carries the set's buyer sentence", ok(bcc) && /Estimated closing costs: a planning estimate built from/.test(String((bcc as any).disclaimer)) && /Draft wording, not yet approved by VIPAgents\.ai/.test(String((bcc as any).disclaimer)), (bcc as any)?.disclaimer ?? bcc)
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
  await followUp3()
  await followUp4()
  await followUp4b()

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
    "* 3 / 100", a rate held in a variable with another name, or other rates (5 %, 2 %).
  · FU3: THE MONEY-LITERAL SWEEP (same roots, comment- and string-blanked source) sees a 4+-digit literal (1234 or 1_234) as the
    "|| / ??" fallback of a commission / GCI read, assigned to a *gci* / *impact* / *commission* key or name, or dividing /
    multiplying a gap / gci / commission / listings figure. It does NOT see a 3-digit dollar figure (500), a figure held in a
    variable with another name (const AVG = 8000; x * AVG), a figure on the line after the read, or a literal in a JSON / SQL file.
    Millisecond constants (86_400_000, 3_600_000, 60_000, 24_000, 1_000) are excluded by value. The three hits FU3 left OPEN (the
    mail campaign preview's invented averages; the lifetime-value scorer's assumed $8,500 per referral) were closed by FU4.
  · FU3: recommendActionsForAgent and composeAgentActionQueue run on the in-memory database, which does not model RLS or project
    the income-gap row's contacts embed (so a contact name is not judged here). The composer reads the clock for ages and the
    seven-day NPV window (it takes no asOf): its fixture's touchpoint is due 2000-01-01, and only clock-free values (dollars, notes,
    the no-figure impact score, counts) are asserted — never an urgency or a priority that depends on the run date. The surfaces
    (the queue card, the voice briefing and income answer, the weekly e-mail, the income-truth page, the week-in-review proposal)
    are read from stripped SOURCE, not rendered; composeWeekInReviewScript is driven. The commission plan rows
    (agent_commission_profiles) carry a SPLIT of the commission, not a rate on the price, so they are not a rung of the ladder.
  · FU4: scoreContactNpv, projectAgentSphereReferralValue, analyzeIncomeGap and loadOwnMailRecord run on the in-memory database,
    which does not model RLS (the lifetime panel and forecast card read the projection with the caller's RLS client; that RLS is
    not judged here). The scorer and the projection read the clock (no asOf): the contact's last touch is 2000-01-01 and the ledger
    rows are stamped 2999, so only clock-free values are asserted. The scorer's per-tier referral RATES (ANNUAL_REFERRAL_RATE,
    "calibrated from common industry data") still multiply the agent's own median — a model assumption, not an entered figure;
    reported, not judged. The forecaster's own-deal read (lib/income-forecast/forecaster.ts \`commission_amount ?? estimated ?? 0\`)
    stops at the DEFAULT 0 and under-counts; reported, not judged. The mail preview's response rate counts every recorded response
    type (a QR scan and an appointment alike) and no record ties a response to a closed deal, so the return is words only. The
    API row cap is MODELLED (1,000, the platform default, and 250): the live project's setting is not readable from SQL and was
    not read; the loader does not depend on its value. Only the RESPONSE read is paged — the campaign read is still one request
    of up to 1,000 of the agent's mailed campaigns. The
    dialog's AI box (app/actions/ai-direct-mail.ts aiPredictCampaignROI) is NOT judged here: it returns a model's words and no
    figure since the mail-notes follow-up, and scripts/wave159-c-mail-notes-guard.ts (test:wave159-c-mail-notes) holds it. The tree-wide percent-as-fraction finder sees a row's commission_rate (written
    \`x.commission_rate\` or \`Number(x.commission_rate)\`) multiplied by a *price* with no ÷ 100; it does NOT see the rate held in a
    differently named variable, or a fraction parameter (lib/offers/offer-math.ts commission_rate is documented as a DECIMAL).
    The surfaces (the lifetime panel, the forecast card, income truth, the voice answer, the weekly e-mail, the mail dialog) are
    read from stripped SOURCE, not rendered.
  · FU4b: the session reads run through the getAgentContext seam, not a cookie session, and on the in-memory database (no RLS).
    The snapshot's sphere column has no basis beside it: the basis said next to a STORED figure is the ledger's CURRENT one, so a
    snapshot whose figure has drifted from today's ledger is labelled with today's basis — the figure is withheld only when the
    ledger values none of the agent's contacts (or could not be read). The weekly e-mail's HTML builder is not exported, so the
    e-mail is judged from stripped source only. rescanLifetimeNpvForecastAction still takes a body-supplied brokerageId — not this
    section's door; reported and queued.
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
// FU3 (follow-up 3) — the three MONEY-LITERAL shapes the income engine used (an invented dollar or cents figure, not a rate):
//   fallback   a 4+-digit literal as the `||` / `??` fallback of a commission / GCI read     `commission_amount … || 800_000`
//   named      a 4+-digit literal assigned to a *gci* / *impact* / *commission* key or name  `estimated_gci_impact_cents: 350_000`
//   perdeal    a 4+-digit literal dividing or multiplying a gap / gci / commission / listings figure   `gapDollars / 8000`
// Time constants in milliseconds (86_400_000, 3_600_000, 60_000, 24_000, 1_000) are not money and are excluded. A hit's key is
// canonical — "<shape> <operator or name> <number>" — so the reviewed list names the figure, not the surrounding text.
const MONEY_BIG = String.raw`(?:\d{1,3}(?:_\d{3})+|\d{4,})(?![\d_.])`
const NOT_TIME = String.raw`(?!86_?400_?000\b|3_?600_?000\b|60_?000\b|1_?000\b|24_?000\b)`
const MONEY_FALLBACK = new RegExp(String.raw`(?:commission|gci)[^\n;]*?(\|\||\?\?)\s*${NOT_TIME}(${MONEY_BIG})`, "gi")
const MONEY_NAMED = new RegExp(String.raw`\b(\w*(?:gci|impact|commission)\w*)\s*(?::|=(?![=>]))\s*[^\n,;]*?\b${NOT_TIME}(${MONEY_BIG})`, "gi")
const MONEY_PER_DEAL = new RegExp(String.raw`\b\w*(?:gap|gci|commission|listings?)\w*\b[^\n;]*?([*/])\s*${NOT_TIME}(${MONEY_BIG})`, "gi")
function sweepHits(raw: string): Array<{ line: number; match: string }> {
  const out: Array<{ line: number; match: string }> = []
  const noStrings = blankStrings(raw), noComments = blankComments(raw)
  for (const [re, text] of [[RATE_TIMES, noStrings], [RATE_NAMED, noStrings], [RATE_WORDS, noComments]] as const) {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(text))) out.push({ line: text.slice(0, m.index).split("\n").length, match: m[0].replace(/\s+/g, " ") })
  }
  for (const [re, kind] of [[MONEY_FALLBACK, "fallback"], [MONEY_NAMED, "named"], [MONEY_PER_DEAL, "perdeal"]] as const) {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(noStrings))) out.push({ line: noStrings.slice(0, m.index).split("\n").length, match: `${kind} ${m[1]} ${m[2]}` })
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
  { file: "app/dashboard/marketing/video-staging/staging-client.tsx", match: "* 0.03", n: 2, verdict: "legitimate", why: "frame-preview text inset, 3% of the frame width on each side (wave 159 round QZ), not money" },
  { file: "lib/kernel/broker-objectives.ts", match: "gci: 0.1", n: 2, verdict: "legitimate", why: "relevance weight of the GCI signal in an objective map, not a rate or money" },
  { file: "lib/kernel/appraisal-negotiation.ts", match: "* 0.03", n: 1, verdict: "legitimate", why: "economics.expectedValueUsd is read only by the model router (lib/ai/models.ts shouldUseExpensiveReasoning) to pick a model tier; never shown, stored as revenue, or invoiced" },
  { file: "lib/offers/offer-strategy-advisor.ts", match: "* 0.025", n: 1, verdict: "legitimate", why: "economics.expectedValueUsd — the same model-routing value hint, never shown or summed as money" },
  // (FU3 closed the two OPEN hits that stood here on 2026-12-07 — lib/agent-action-queue/composer.ts and
  //  lib/income-engine/action-recommender.ts "* 0.025"; both files are now in FIXED and must not match at all.)
  // ── FU3 money-literal shapes (2026-12-07), reviewed one by one ──
  // (FU4 closed the three OPEN hits FU3 listed here on 2026-12-07 — create-campaign-dialog.tsx "fallback ?? 12000" and
  //  "named avgCommission 12000" (one invented $12,000 average commission, two shapes), and lib/lifetime-customer-npv/scorer.ts
  //  "named FALLBACK_AVG_REFERRAL_GCI 8500". Both files are in FU4's FIXED list and must not match any shape at all.)
  { file: "app/dashboard/financials/components/planning/business-planning-panel.tsx", match: "perdeal / 10000", n: 1, verdict: "legitimate", why: "rounds a suggested annual target (the agent's own YTD GCI × 1.2) up to the next $10,000 in an editable field — a rounding step on their own figure, not an assumed commission" },
  { file: "lib/income-engine/gap-analyzer.ts", match: "perdeal * 10000", n: 1, verdict: "legitimate", why: "gap as a percent to two decimals (× 10000 ÷ 100), not money" },
  { file: "lib/kernel/transactions.ts", match: "perdeal * 10000", n: 1, verdict: "legitimate", why: "the agent's split as a percent to two decimals (× 10000 ÷ 100) of RECORDED amounts, not money" },
  { file: "lib/wealth-advisor/scan-opportunities.ts", match: "perdeal / 10000", n: 1, verdict: "legitimate", why: "a rate gap in basis points converted to a fraction, not a commission" },
  { file: "lib/platform/demo-tenant.ts", match: "named estimated_commission 14760", n: 1, verdict: "legitimate", why: "the labelled demo tenant's seed deal: an estimate ENTERED on a demo record (shown only inside the demo tenant), not a fallback" },
  { file: "lib/platform/demo-tenant.ts", match: "named estimated_commission 18450", n: 1, verdict: "legitimate", why: "demo tenant seed deal (an entered estimate on a demo record)" },
  { file: "lib/platform/demo-tenant.ts", match: "named estimated_commission 16170", n: 1, verdict: "legitimate", why: "demo tenant seed deal (an entered estimate on a demo record)" },
  { file: "lib/platform/demo-tenant.ts", match: "named estimated_commission 21750", n: 1, verdict: "legitimate", why: "demo tenant seed deal (an entered estimate on a demo record)" },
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
  // FU3: one positive control PER money-literal shape, each line built to hit exactly its own shape, then the misses.
  const MONEY_CONTROL = [
    "const g = Math.round(Number(tx.commission_amount ?? 0) * 100) || 800_000", // 1 fallback || 800_000
    "const row = { estimated_gci_impact_cents: 350_000 }",                      // 2 named estimated_gci_impact_cents 350_000
    "const n = Math.max(1, Math.ceil(gapDollars / 8000))",                      // 3 perdeal / 8000
    "const total = listingsNeeded * 800_000",                                   // 4 perdeal * 800_000
    "// const g = tx.commission_amount || 800_000 in a comment",                // miss — comment
    "const s = \"estimated_gci_impact_cents: 350_000\"",                        // miss — inside a string
    "const commissionWindowMs = 86_400_000",                                    // miss — a day in milliseconds
    "const gciPct = commission_rate * 100",                                     // miss — a percent conversion, not a 4+-digit figure
  ].join("\n")
  const mctl = sweepHits(MONEY_CONTROL)
  const wantMoney: Array<[number, string]> = [[1, "fallback || 800_000"], [2, "named estimated_gci_impact_cents 350_000"], [3, "perdeal / 8000"], [4, "perdeal * 800_000"]]
  check("FU3 sweep POSITIVE CONTROL: each money-literal shape is seen on its own line with its canonical key (|| 800_000 beside a commission read; 350_000 assigned to a gci/impact key; gap ÷ 8000; listings × 800_000) — and the comment, the string, a millisecond day and a ×100 percent are missed", mctl.length === 4 && wantMoney.every(([l, k]) => mctl.some((h) => h.line === l && h.match === k)), mctl)
  const FIXED = ["app/actions/source-analytics.ts", "lib/kernel/reporting.ts", "lib/financials/revenue-projection.ts", "lib/agent-action-queue/composer.ts", "lib/income-engine/action-recommender.ts", "lib/finance/commission-leak-policy.ts"]
  check("the five fixed folds, the forecast, the action queue, the income engine and the ladder no longer match ANY shape — rate or money literal (stripped source)", FIXED.every((f) => existsSync(join(ROOT, f)) && sweepHits(raw(f)).length === 0), FIXED.map((f) => [f, sweepHits(raw(f))]))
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

// ═══ FU3 — follow-up 3 (2026-12-07): AN IMPACT FIGURE IS ONE SOMEBODY ENTERED ══════════════════════════════════════════════════════
// The income engine (lib/income-engine/action-recommender.ts) priced an action with an $8,000 fallback, $6,000 / $4,000 per buyer,
// $3,500 per referral, list price × 2.5% and gap ÷ $8,000; the action queue (lib/agent-action-queue/composer.ts) priced an at-risk
// listing at list price × 2.5%. Both now read THE ONE LADDER. Driven here: the ladder itself, the history read on the in-memory
// database, both producers on the in-memory database (fixed asOf for the engine; clock-free values only for the queue), the spoken
// week-in-review, and the surfaces' reads from stripped source.
const F3_ASOF = new Date("2026-12-04T12:00:00.000Z")
const F3_DAY = (n: number) => new Date(F3_ASOF.getTime() + n * 86_400_000).toISOString().slice(0, 10)
const F3_OTHER_B = randomUUID()
const F3_AGENT = randomUUID(), F3_AGENT_USER = randomUUID(), F3_OTHER_AGENT = randomUUID()
const F3 = { rec: randomUUID(), pct: randomUUID(), est: randomUUID(), none: randomUUID(), foreign: randomUUID(), lRate: randomUUID(), lNone: randomUUID(), lOther: randomUUID(), sphere: randomUUID() }
/** Every deal in the world: the agent's four open deals, their own closed deals (`own`), and the NOISE that must never feed
 *  their history — another agent in the same tenant (5 closed × $100,000), the same agent id in another tenant (3 closed × $50,000),
 *  an own open deal with a recorded commission (not closed), and an own closed deal at the DEFAULT 0 (nothing recorded). */
function f3Transactions(own: number[]) {
  const open = (id: string, facts: Record<string, unknown>) => ({ id, brokerage_id: SESSION_B, agent_id: F3_AGENT, status: "under_contract", stage: "UNDER_CONTRACT", estimated_close_date: F3_DAY(20), property_address: `${id.slice(0, 4)} Fixture St`, purchase_price: 400000, commission_amount: 0, estimated_commission: null, commission_percentage: null, close_date: null, contact_id: null, ...facts })
  const closed = (agent: string, brokerage: string, amount: number, i: number, status = "closed") => ({ id: randomUUID(), brokerage_id: brokerage, agent_id: agent, status, stage: "CLOSED", estimated_close_date: null, property_address: `${i} Closed Ct`, purchase_price: 300000, commission_amount: amount, estimated_commission: null, commission_percentage: null, close_date: F3_DAY(-10 - i), contact_id: null })
  return [
    open(F3.rec, { commission_amount: 7000 }),
    open(F3.pct, { commission_percentage: 2.5 }),
    open(F3.est, { estimated_commission: 8000 }),
    open(F3.none, {}),
    ...own.map((a, i) => closed(F3_AGENT, SESSION_B, a, i, i === 0 ? "funded" : "closed")),
    ...[0, 1, 2, 3, 4].map((i) => closed(F3_OTHER_AGENT, SESSION_B, 100000, 20 + i)),
    ...[0, 1, 2].map((i) => closed(F3_AGENT, F3_OTHER_B, 50000, 30 + i)),
    { ...open(randomUUID(), { commission_amount: 70000 }), estimated_close_date: null },
    closed(F3_AGENT, SESSION_B, 0, 40),
    { ...open(F3.foreign, { commission_amount: 9999 }), agent_id: F3_OTHER_AGENT },
  ]
}
function f3World(own: number[], extra: Record<string, any[]> = {}) {
  const listing = (id: string, brokerage: string, rate: number | null, price: number, address: string) => ({ id, brokerage_id: brokerage, agent_id: F3_AGENT, status: "active", go_live_date: F3_DAY(-60), last_price_change_at: null, list_price: price, commission_rate: rate, address })
  return memSupabase({
    transactions: f3Transactions(own),
    listings: [listing(F3.lRate, SESSION_B, 3, 500000, "1 Rate St"), listing(F3.lNone, SESSION_B, null, 500000, "2 Unpriced St"), listing(F3.lOther, F3_OTHER_B, 3, 900000, "3 Other Tenant St")],
    contacts: [],
    ...extra,
  }, { uuidIds: true }) as any
}

async function followUp3() {
  section("FU3 — an impact figure is one somebody entered: the ONE ladder, the income engine, the action queue, the surfaces")
  const CLP = await tryLoad("lib/finance/commission-leak-policy.ts")
  const has = ["dealCommissionFigure", "impactFigure", "loadOwnCommissionHistory", "impactSentence", "storedImpact", "impactBasisWords"].every((k) => typeof CLP[k] === "function") && typeof CLP.IMPACT_NOT_ESTIMATED === "string"
  check("THE ONE LADDER exists beside the one reading of a recorded commission (lib/finance/commission-leak-policy.ts impactFigure, loadOwnCommissionHistory, storedImpact)", has)
  // The words are pinned here as the owner-facing sentence (not read from the module), so the producers below are judged even in a
  // tree without the ladder (RED AT BASE drives the old engine and queue, not just a missing export).
  const NOT = "Impact not estimated — no commission recorded"
  check("the words for no figure are plain English, carry no number, and are the module's one constant", CLP.IMPACT_NOT_ESTIMATED === NOT && !/\d/.test(NOT))
  const MIN = (CLP.OWN_HISTORY_MIN_DEALS as number | undefined) ?? 3
  check(`the minimum own history is named and is 3 (a median of fewer is one deal or the average of two)`, CLP.OWN_HISTORY_MIN_DEALS === 3)

  if (has) {
    // ── the ladder, pure ──
    const d = CLP.dealCommissionFigure, imp = CLP.impactFigure
    const same = (f: any, amount: number, basis: string, deals?: number) => !!f && sameCents(f.amount, amount) && f.basis === basis && (deals === undefined || f.deals === deals)
    // Rung 4 has ONE door (loadOwnCommissionHistory; the median helper is internal): drive it with a client that returns exactly
    // these amounts as the seat's own closed deals.
    const ownRows = (amounts: unknown[]) => ({ from: () => { const rows = amounts.map((a) => ({ commission_amount: a, status: "closed", agent_id: F3_AGENT, brokerage_id: SESSION_B })); const b: any = { select: () => b, eq: () => b, in: () => b, order: () => b, limit: () => b, then: (res: any, rej: any) => Promise.resolve({ data: rows, error: null }).then(res, rej) }; return b } })
    const ohOf = (amounts: unknown[]) => CLP.loadOwnCommissionHistory(ownRows(amounts), { agentId: F3_AGENT, brokerageId: SESSION_B })
    const [oh2, oh3, oh4, ohZero] = await Promise.all([ohOf([4000, 6000]), ohOf([9000, 4000, 6000]), ohOf([4000, 6000, 8000, 10000]), ohOf([0, null, 4000, 6000])])
    check("rung 1 RECORDED: a deal's recorded commission is that figure", same(d({ commission_amount: 5000, estimated_commission: 9000, commission_percent: 3, price: 400000 }), 5000, "recorded"))
    check("rung 2 ENTERED ESTIMATE: an estimate behind the DEFAULT-0 recorded amount is read (0 is not a recorded commission)", same(d({ commission_amount: 0, estimated_commission: 8000 }), 8000, "entered_estimate"))
    check("rung 3 ENTERED % × PRICE: 2.5 (a percent) × $400,000 = $10,000", same(d({ commission_amount: 0, commission_percent: 2.5, price: 400000 }), 10000, "entered_rate"))
    check("…NEGATIVE: a price with no rate entered is NO figure (never price × an assumed rate); a rate above 100 % or a rate with no price is refused", d({ price: 400000 }) === null && d({ commission_percent: 250, price: 400000 }) === null && d({ commission_percent: 3 }) === null && d({ commission_amount: 0, estimated_commission: 0 }) === null && d(null) === null)
    check(`rung 4 OWN HISTORY: two recorded closed deals are too few (null); three give their median, labelled with the count (an even count takes the middle two)`, oh2 === null && same(oh3, 6000, "own_history", 3) && same(oh4, 7000, "own_history", 4), { oh2, oh3, oh4 })
    check("…the history counts RECORDED amounts only: DEFAULT 0 and null are not deals with a commission (so [0, null, 4000, 6000] is too few)", ohZero === null, ohZero)
    check("the whole ladder: the deal's own record wins over history; history stands in only for a deal with none; nothing → null", same(imp({ commission_amount: 5000 }, oh3), 5000, "recorded") && same(imp({ price: 400000 }, oh3), 6000, "own_history", 3) && imp(null, null) === null && imp({ price: 400000 }, null) === null)
    check("…NEGATIVE: a history object under the minimum is refused even when handed in directly (no forged 2-deal median)", imp(null, { amount: 6000, basis: "own_history", deals: 2 }) === null)
    check("the ONE sentence: a figure says its basis ('based on your 3 closed deals'); none says the words", CLP.impactSentence(oh3) === "Impact about $6,000 — based on your 3 closed deals." && CLP.impactSentence(null) === `${NOT}.` && CLP.impactSentence(d({ commission_amount: 0, commission_percent: 2.5, price: 400000 })) === "Impact about $10,000 — the commission rate entered × the price.")
    const rt = CLP.storedImpact(600000, "Call the buyer. Impact about $6,000 — based on your 3 closed deals.")
    const rtNone = CLP.storedImpact(0, `Call the buyer. ${NOT}.`)
    const legacy = CLP.storedImpact(350000, "Client closed within 90d. Send personal thank-you + 3-name referral ask.")
    check("storedImpact round trip: the stored figure reads back as dollars WITH its basis, and the description loses the sentence", rt.dollars === 6000 && rt.words === "about $6,000 — based on your 3 closed deals" && rt.note === "based on your 3 closed deals" && rt.description === "Call the buyer.", rt)
    check("…0 cents (the column DEFAULT) reads back as not estimated, never $0", rtNone.dollars === null && rtNone.words === NOT && rtNone.description === "Call the buyer.", rtNone)
    check("…FAIL CLOSED: a positive figure stored WITHOUT a basis sentence (a row written before this rule — the old $3,500 referral) is shown as not estimated, never as money", legacy.dollars === null && legacy.words === NOT && legacy.description === "Client closed within 90d. Send personal thank-you + 3-name referral ask.", legacy)

    // ── the history read, on the in-memory database ──
    const hist = (own: number[], seat: { agentId: string | null; brokerageId: string | null }) => CLP.loadOwnCommissionHistory(f3World(own), seat)
    const h3 = await hist([4000, 6000, 9000], { agentId: F3_AGENT, brokerageId: SESSION_B })
    const h2 = await hist([4000, 6000], { agentId: F3_AGENT, brokerageId: SESSION_B })
    check("history POSITIVE: three own closed deals (one FUNDED — the canonical closed column) → median $6,000 over 3 deals", same(h3, 6000, "own_history", 3), h3)
    check("history NEGATIVE: two own closed deals → no history — although another agent in the SAME tenant has 5 closed deals at $100,000 and the same agent id has 3 at $50,000 in ANOTHER tenant, an own open deal has $70,000 recorded, and an own closed deal sits at the DEFAULT 0", h2 === null, h2)
    const hOther = await hist([4000, 6000], { agentId: F3_OTHER_AGENT, brokerageId: SESSION_B })
    const hOtherTenant = await hist([4000, 6000], { agentId: F3_AGENT, brokerageId: F3_OTHER_B })
    check("…POSITIVE CONTROL: the noise IS readable — pinned to the other agent it is their $100,000 over 5; pinned to the other tenant it is $50,000 over 3 (so the negative is the pin, not an unreadable fixture)", same(hOther, 100000, "own_history", 5) && same(hOtherTenant, 50000, "own_history", 3), { hOther, hOtherTenant })
    check("…FAIL CLOSED: no agent or no tenant on the seat → no history read at all", (await hist([4000, 6000, 9000], { agentId: null, brokerageId: SESSION_B })) === null && (await hist([4000, 6000, 9000], { agentId: F3_AGENT, brokerageId: null })) === null)
    const allRows = f3Transactions([4000, 6000])
    const loose = { from: () => { const b: any = { select: () => b, eq: () => b, in: () => b, order: () => b, limit: () => b, then: (res: any, rej: any) => Promise.resolve({ data: allRows, error: null }).then(res, rej) }; return b } }
    check("…a LOOSER client that ignores every filter still cannot let another agent's or tenant's deal in (the rows are re-checked after the read)", (await CLP.loadOwnCommissionHistory(loose, { agentId: F3_AGENT, brokerageId: SESSION_B })) === null)
  }

  // ── the income engine, driven (fixed asOf) ──
  const AR = await tryLoad("lib/income-engine/action-recommender.ts")
  const G = globalThis as any
  const gap = { gap_to_goal_cents: 20000 * 100 }
  const sphere = [{ id: randomUUID(), contact_id: F3.sphere, agent_id: F3_AGENT, brokerage_id: SESSION_B, npv_score: 80, npv_dollars: 51000, tier: "gold", recommended_action: "check-in call", recommended_cadence: "monthly", next_touchpoint_due: F3_DAY(2), score_delta: 0, computed_at: "2026-12-01T00:00:00.000Z" }]
  const recommend = async (own: number[]) => {
    if (typeof AR.recommendActionsForAgent !== "function") return { __threw: "recommendActionsForAgent absent" }
    G.__C159.client = f3World(own, { lifetime_customer_npv_scores: sphere })
    try { return await quiet(() => AR.recommendActionsForAgent({ agentId: F3_AGENT, agentUserId: F3_AGENT_USER, brokerageId: SESSION_B, gap, maxActions: 50, asOf: F3_ASOF })) } catch (e) { return { __threw: (e as Error)?.message } } finally { G.__C159.client = null }
  }
  const withH: any = await recommend([4000, 6000, 9000])
  const noH: any = await recommend([4000, 6000])
  const arOk = Array.isArray(withH) && Array.isArray(noH)
  check("the income engine runs on the in-memory database at a fixed asOf (both worlds)", arOk, { withH: withH?.__threw, noH: noH?.__threw })
  if (arOk) {
    const by = (rows: any[], cat: string, key: "transaction_id" | "listing_id" | null, id?: string) => rows.filter((a) => a.action_category === cat && (key === null || a[key] === id))
    const one = (rows: any[], cat: string, key: "transaction_id" | "listing_id" | null, id?: string) => { const xs = by(rows, cat, key, id); return xs.length === 1 ? xs[0] : null }
    const cents = (a: any, c: number, basis: string | null) => !!a && a.estimated_gci_impact_cents === c && a.impact_basis === basis
    const ends = (a: any, s: string) => !!a && typeof a.action_description === "string" && a.action_description.endsWith(s)
    const brief = (rows: any[]) => rows.map((a) => [a.action_category, a.estimated_gci_impact_cents, a.impact_basis, a.action_description?.slice(-70)])
    for (const [label, rows] of [["with 3 closed deals", withH], ["with 2 closed deals", noH]] as const) {
      check(`engine (${label}) — RECORDED: the deal with $7,000 recorded is priced at exactly that, and says so`, cents(one(rows, "negotiation_close", "transaction_id", F3.rec), 700000, "recorded") && ends(one(rows, "negotiation_close", "transaction_id", F3.rec), "Impact about $7,000 — the commission recorded on this deal."), brief(rows))
      check(`engine (${label}) — ENTERED %: 2.5 % × $400,000 on the deal → $10,000; the listing's entered 3 % × $500,000 → $15,000`, cents(one(rows, "negotiation_close", "transaction_id", F3.pct), 1000000, "entered_rate") && cents(one(rows, "pricing_correction", "listing_id", F3.lRate), 1500000, "entered_rate") && ends(one(rows, "pricing_correction", "listing_id", F3.lRate), "Impact about $15,000 — the commission rate entered × the price."), brief(rows))
      check(`engine (${label}) — ENTERED ESTIMATE behind the DEFAULT-0 amount → $8,000`, cents(one(rows, "negotiation_close", "transaction_id", F3.est), 800000, "entered_estimate"), brief(rows))
      check(`engine (${label}) — the other tenant's listing (same agent id) is never read, priced or shown`, by(rows, "pricing_correction", "listing_id", F3.lOther).length === 0 && rows.every((a: any) => !String(a.action_description).includes("$27,000")), brief(rows))
      check(`engine (${label}) — the sphere touch carries NO dollars: the lifetime-value $51,000 is not a recorded commission and is not in the words`, cents(one(rows, "sphere_nurture", null), 0, null) && ends(one(rows, "sphere_nurture", null), `${NOT}.`) && !String(one(rows, "sphere_nurture", null)?.action_description).includes("51,000"), brief(rows))
      check(`engine (${label}) — EVERY action's money reads back through storedImpact exactly (figure ↔ basis sentence; 0 ↔ the words)`, has && rows.length >= 8 && rows.every((a: any) => { const s = CLP.storedImpact(a.estimated_gci_impact_cents, a.action_description); return a.estimated_gci_impact_cents > 0 ? s.dollars === Math.round(a.estimated_gci_impact_cents / 100) && s.note !== NOT : s.dollars === null && s.words === NOT }), brief(rows))
    }
    // Referral asks: one per own deal CLOSED (status closed, not funded) in the last 90 days in this tenant — with three own deals
    // that is two (the first is funded) plus the own DEFAULT-0 closed deal = 3; with two own deals, 1 + 1 = 2.
    check("engine HISTORY ≥ 3 — the deal with nothing entered, the unpriced listing and each referral ask get the agent's OWN median, labelled 'based on your 3 closed deals'", cents(one(withH, "negotiation_close", "transaction_id", F3.none), 600000, "own_history") && ends(one(withH, "negotiation_close", "transaction_id", F3.none), "Impact about $6,000 — based on your 3 closed deals.") && cents(one(withH, "pricing_correction", "listing_id", F3.lNone), 600000, "own_history") && by(withH, "referral_ask", null).length === 3 && by(withH, "referral_ask", null).every((a: any) => cents(a, 600000, "own_history")), brief(withH))
    const acqW = one(withH, "listing_acquisition", null), acqN = one(noH, "listing_acquisition", null)
    check("engine HISTORY ≥ 3 — the $20,000 gap is counted from the agent's own median: 4 listings at $6,000, impact capped at the gap, labelled", !!acqW && acqW.action_title === "Win 4 new listings to close $20,000 gap" && cents(acqW, 2000000, "own_history") && String(acqW.action_description).includes("4 listings at your middle recorded commission of $6,000 each") && ends(acqW, "Impact about $20,000 — based on your 3 closed deals."), acqW)
    check("engine NONE — the deal with nothing entered and the unpriced listing get NO figure (0 cents, no basis) and the words; the actions still rank and show", cents(one(noH, "negotiation_close", "transaction_id", F3.none), 0, null) && ends(one(noH, "negotiation_close", "transaction_id", F3.none), `${NOT}.`) && cents(one(noH, "pricing_correction", "listing_id", F3.lNone), 0, null) && by(noH, "referral_ask", null).length === 2 && by(noH, "referral_ask", null).every((a: any) => cents(a, 0, null) && ends(a, `${NOT}.`)), brief(noH))
    check("engine NONE — the gap action still fires but counts NO listings (no invented $8,000 per listing) and says why, in words", !!acqN && acqN.action_title === "Win new listings to close $20,000 gap" && !/\d+ new listing/.test(acqN.action_title) && cents(acqN, 0, null) && String(acqN.action_description).includes(`How many listings close the gap is not counted — fewer than ${MIN} of your closed deals have a commission recorded.`) && !/8,000|8000/.test(String(acqN.action_description)), acqN)
    const nNone = one(noH, "negotiation_close", "transaction_id", F3.none), nRec = one(noH, "negotiation_close", "transaction_id", F3.rec), wNone = one(withH, "negotiation_close", "transaction_id", F3.none)
    check("engine RANKING treats unknown EXPLICITLY: the unpriced deal's priority equals the priced deal's beside it and its own priority with a figure — never 0-so-last", !!nNone && !!nRec && !!wNone && nNone.priority_score === nRec.priority_score && nNone.priority_score === wNone.priority_score && nNone.priority_score > 0, { nNone: nNone?.priority_score, nRec: nRec?.priority_score, wNone: wNone?.priority_score })
    check("engine ISOLATION — the other agent's $100,000 deals and the other tenant's $50,000 deals never price an action (no action anywhere carries $100,000 or $50,000, and the other agent's open deal is never an action)", [...withH, ...noH].every((a: any) => a.estimated_gci_impact_cents !== 10000000 && a.estimated_gci_impact_cents !== 5000000 && a.transaction_id !== F3.foreign) && [...withH, ...noH].every((a: any) => !/\$100,000|\$50,000/.test(String(a.action_description))), brief([...withH, ...noH]))
    // Closed deals are addressed "<n> Closed Ct": own 0–2 and 40, the other agent's 20–24, the other tenant's 30–32.
    const referralTitles = (rows: any[]) => by(rows, "referral_ask", null).map((a: any) => String(a.action_title))
    check("…and the same agent id's closed deals in ANOTHER tenant (30–32 Closed Ct) and the other agent's (20–24) never become a referral ask; POSITIVE CONTROL: the agent's own recent closes (1, 2 and 40 Closed Ct) do", [...referralTitles(withH), ...referralTitles(noH)].every((t) => !/\b(?:2[0-4]|3[0-2]) Closed Ct\b/.test(t)) && ["1 Closed Ct", "2 Closed Ct", "40 Closed Ct"].every((a) => referralTitles(withH).some((t) => t.endsWith(a))), { withH: referralTitles(withH), noH: referralTitles(noH) })
  }

  // ── the action queue, driven (clock-free values only) ──
  const CMP = await tryLoad("lib/agent-action-queue/composer.ts")
  const queueWorld = (own: number[]) => f3World(own, { // the seat and its agents row: the listing rate is a PRIVATE TERM (m1388), read through readListingPrivateTerms, which crosses agents.user_id
    users: [{ id: F3_AGENT_USER, brokerage_id: SESSION_B, user_type: "agent" }], agents: [{ id: F3_AGENT, user_id: F3_AGENT_USER, brokerage_id: SESSION_B }], portal_event_stream: [
      { id: randomUUID(), brokerage_id: SESSION_B, agent_action_required: true, agent_action_status: "open", transaction_id: F3.rec, contact_id: null, listing_id: null, event_type: "buyer_question", agent_copy: "Buyer asked about the closing date", agent_action_label: "Reply to the buyer", severity: "high", occurred_at: "2026-12-01T00:00:00.000Z" },
      { id: randomUUID(), brokerage_id: SESSION_B, agent_action_required: true, agent_action_status: "open", transaction_id: F3.foreign, contact_id: null, listing_id: null, event_type: "buyer_question", agent_copy: "Another agent's buyer asked", agent_action_label: "Reply", severity: "high", occurred_at: "2026-12-01T00:00:00.000Z" },
    ],
    proactive_interventions: [
      { id: "dh-est", brokerage_id: SESSION_B, resolved: false, transaction_id: F3.est, issue_detected: "Appraisal gap on the estimate-only deal", severity: "high", ai_recommendation: "Ask the lender for the appraisal.", created_at: "2026-12-01T00:00:00.000Z" },
      { id: "dh-none", brokerage_id: SESSION_B, resolved: false, transaction_id: F3.none, issue_detected: "Inspection repair dispute on the unpriced deal", severity: "high", ai_recommendation: "Call the listing agent.", created_at: "2026-12-01T00:00:00.000Z" },
      { id: "dh-foreign", brokerage_id: SESSION_B, resolved: false, transaction_id: F3.foreign, issue_detected: "Another agent's deal", severity: "critical", ai_recommendation: null, created_at: "2026-12-01T00:00:00.000Z" },
    ],
    listing_health_interventions: [
      { id: "lh-rate", brokerage_id: SESSION_B, agent_id: F3_AGENT, resolved: false, listing_id: F3.lRate, issue_detected: "Showings dropped on the rated listing", severity: "medium", ai_recommendation: "Refresh the photos.", category: "engagement", created_at: "2026-12-01T00:00:00.000Z" },
      { id: "lh-none", brokerage_id: SESSION_B, agent_id: F3_AGENT, resolved: false, listing_id: F3.lNone, issue_detected: "Showings dropped on the unpriced listing", severity: "medium", ai_recommendation: "Refresh the photos.", category: "engagement", created_at: "2026-12-01T00:00:00.000Z" },
    ],
    lifetime_customer_npv_scores: [{ ...sphere[0], next_touchpoint_due: "2000-01-01" }],
    income_gap_recommended_actions: [
      { id: "ig-priced", agent_id: F3_AGENT, brokerage_id: SESSION_B, status: "open", action_category: "negotiation_close", action_title: "Drive 10 Main St to close", action_description: "Verify financing. Impact about $7,000 — the commission recorded on this deal.", action_rank: 1, contact_id: null, transaction_id: F3.rec, listing_id: null, estimated_gci_impact_cents: 700000, estimated_effort_hours: 1, confidence_score: 85, impact_score: 90, urgency_score: 70, priority_score: 80, due_by: null, created_at: "2026-12-01T00:00:00.000Z" },
      { id: "ig-legacy", agent_id: F3_AGENT, brokerage_id: SESSION_B, status: "open", action_category: "referral_ask", action_title: "Ask for referral — 5 Oak Ave", action_description: "Client closed within 90d. Send personal thank-you.", action_rank: 2, contact_id: null, transaction_id: null, listing_id: null, estimated_gci_impact_cents: 350000, estimated_effort_hours: 0.25, confidence_score: 55, impact_score: 70, urgency_score: 60, priority_score: 60, due_by: null, created_at: "2026-12-01T00:00:00.000Z" },
    ],
  })
  const compose = async (own: number[]) => typeof CMP.composeAgentActionQueue === "function"
    ? await (async () => { const w = queueWorld(own), g = globalThis as any; g.__C159.client = w /* the service seam is the same world (lib/supabase/service stub) */; try { return await quiet(() => CMP.composeAgentActionQueue(w, { agentUserId: F3_AGENT_USER, agentsId: F3_AGENT, brokerageId: SESSION_B, limit: 50 })) } catch (e) { return { __threw: (e as Error).message } } finally { g.__C159.client = null } })()
    : { __threw: "composeAgentActionQueue absent" }
  const qN: any = await compose([4000, 6000]), qW: any = await compose([4000, 6000, 9000])
  const qOk = ok(qN) && Array.isArray(qN.items) && ok(qW) && Array.isArray(qW.items)
  check("the action queue composes on the in-memory database (both worlds)", qOk, { qN: qN?.__threw, qW: qW?.__threw })
  if (qOk) {
    const item = (q: any, source: string, pick: (i: any) => boolean) => { const xs = q.items.filter((i: any) => i.source === source && pick(i)); return xs.length === 1 ? xs[0] : null }
    const money = (i: any, dollars: number | null, note: string | null) => !!i && i.impactDollars === dollars && (i.impactNote ?? null) === note
    const qb = (q: any) => q.items.map((i: any) => [i.source, i.id?.slice?.(0, 9), i.impactDollars, i.impactNote, i.impactScore])
    check("queue — RECORDED: an event on the agent's own deal with $7,000 recorded carries $7,000 and its basis", money(item(qN, "portal_event", (i) => i.transactionId === F3.rec), 7000, "the commission recorded on this deal"), qb(qN))
    check("queue — THEIR OWN MONEY ONLY: an event on ANOTHER agent's deal ($9,999 recorded) carries no dollars and no note; that agent's deal-health item never reaches this queue", money(item(qN, "portal_event", (i) => i.transactionId === F3.foreign), null, null) && !qN.items.some((i: any) => i.id === "dh-foreign") && !qN.items.some((i: any) => i.impactDollars === 9999), qb(qN))
    check("queue — ENTERED ESTIMATE: the deal-health item on the estimate-only deal is priced from it (the old `commission_amount ?? estimate` read stopped at the DEFAULT 0): $8,000 × 0.7 (high) = $5,600", money(item(qN, "deal_health", (i) => i.id === "dh-est"), 5600, "70% of $8,000 at risk (high-severity finding) — the commission estimate entered on this deal") /* PIN MOVED, RULE KEPT (round QZ, lane FR-A): same figure and basis; the note now says the figure is the at-risk share. PIN MOVED, RULE KEPT (round QZ pass 9, lane XA): same figure, share and basis; the note also names where the share comes from (the finding's severity) */, qb(qN))
    check("queue — ENTERED %: the at-risk listing with 3 % entered: $500,000 × 3 % × 0.4 (medium) = $6,000, said as the entered rate (not list price × 2.5 %)", money(item(qN, "listing_health", (i) => i.id === "lh-rate"), 6000, "40% of $15,000 at risk (medium-severity finding) — the commission rate entered × the price") /* PIN MOVED, RULE KEPT (lane XA): the share's source is named */, qb(qN))
    const dN = item(qN, "deal_health", (i) => i.id === "dh-none"), lN = item(qN, "listing_health", (i) => i.id === "lh-none")
    check("queue — NONE: the unpriced deal and the unpriced listing carry NO dollars and the words; their impact score is the severity rule, said in code (40 for high, 27.5 for medium) — not a silent 0", money(dN, null, NOT) && money(lN, null, NOT) && dN.impactScore === 40 && lN.impactScore === 27.5, qb(qN))
    check("queue — the lifetime-value touch carries no dollars (the $51,000 is not a recorded commission) and says so", money(item(qN, "lifetime_npv", () => true), null, NOT) && !qN.items.some((i: any) => i.impactDollars === 51000), qb(qN))
    check("queue — stored income actions read back through storedImpact: the priced row is $7,000 with its basis and a clean detail; the legacy $3,500 row with no basis sentence is NOT money", money(item(qN, "income_gap", (i) => i.id === "ig-priced"), 7000, "the commission recorded on this deal") && item(qN, "income_gap", (i) => i.id === "ig-priced")?.detail === "Verify financing." && money(item(qN, "income_gap", (i) => i.id === "ig-legacy"), null, NOT) && item(qN, "income_gap", (i) => i.id === "ig-legacy")?.detail === "Client closed within 90d. Send personal thank-you.", qb(qN))
    check("queue — the TOTAL counts only figures somebody entered ($7,000 + $5,600 + $6,000 + $7,000 = $25,600) and says how many it leaves out (4: the unpriced deal, the unpriced listing, the touch, the legacy row)", qN.totalImpactSum === 25600 && qN.unestimatedCount === 4, { total: qN.totalImpactSum, unestimated: qN.unestimatedCount })
    check("queue HISTORY ≥ 3 — the unpriced deal and listing take the agent's own $6,000 median (× 0.7 = $4,200; × 0.4 = $2,400), labelled; the total grows by exactly that and the unestimated count drops to 2", money(item(qW, "deal_health", (i) => i.id === "dh-none"), 4200, "70% of $6,000 at risk (high-severity finding) — based on your 3 closed deals") && money(item(qW, "listing_health", (i) => i.id === "lh-none"), 2400, "40% of $6,000 at risk (medium-severity finding) — based on your 3 closed deals") /* PIN MOVED, RULE KEPT (lane XA): the share's source is named */ && qW.totalImpactSum === 25600 + 4200 + 2400 && qW.unestimatedCount === 2, qb(qW))
    check("…POSITIVE CONTROL: the queue saw every seeded source (2 events, 2 own deal-health, 2 listing-health, 1 touch, 2 income actions)", qN.countBySource.portal_event === 2 && qN.countBySource.deal_health === 2 && qN.countBySource.listing_health === 2 && qN.countBySource.lifetime_npv === 1 && qN.countBySource.income_gap === 2, qN.countBySource)
  }

  // ── the spoken week-in-review, driven ──
  const WIR = await tryLoad("lib/kernel/week-in-review.ts")
  const script = typeof WIR.composeWeekInReviewScript === "function" ? attempt(() => WIR.composeWeekInReviewScript({ firstName: "Ana", ytdGciCents: null, annualGoalCents: null, projectedYearEndCents: null, gapToGoalCents: null, weighted30Cents: null, actions: [
    { title: "Drive 10 Main St to close", description: "Verify financing. Impact about $7,000 — the commission recorded on this deal.", impactCents: 700000 },
    { title: "Ask for referral — 5 Oak Ave", description: "Client closed within 90d.", impactCents: 350000 },
    { title: "Win new listings to close $20,000 gap", description: `Call past clients. ${NOT}.`, impactCents: 0 },
  ] })) : { __threw: "composeWeekInReviewScript absent" }
  check("week-in-review (spoken): a figure is said WITH its basis; the legacy $3,500 and the 0-cent row are said as 'Impact not estimated — no commission recorded'", typeof script === "string" && script.includes("1. Drive 10 Main St to close — worth about $7,000 — the commission recorded on this deal.") && script.includes(`2. Ask for referral — 5 Oak Ave — ${NOT}.`) && script.includes(`3. Win new listings to close $20,000 gap — ${NOT}.`) && !script.includes("3,500"), script)

  // ── the surfaces read the money through the ONE reader (stripped source) ──
  const SURF3: Array<[string, RegExp[], RegExp[]]> = [
    ["app/dashboard/agent/components/agent-action-queue-card.tsx", [/\bitem\.impactNote\b/, /\.unestimatedCount\b/, /no impact estimate — no commission recorded/], []],
    ["app/api/agent-assistant/tool-call/route.ts", [/storedImpact\(\s*a\.estimated_gci_impact_cents\s*,\s*a\.action_description\s*\)/, /\bitem\.impactNote\b/, /unestimated_count:\s*queue\.unestimatedCount/], [/dollars\(\s*a\.estimated_gci_impact_cents\s*\)/]],
    ["app/api/cron/weekly-income-digest/route.ts", [/storedImpact\(\s*a\.impactCents\s*,\s*a\.description\s*\)/], [/fmtCents\(\s*a\.impactCents\s*\)/]],
    ["app/dashboard/income-truth/page.tsx", [/storedImpact\(\s*row\.estimated_gci_impact_cents\s*,\s*row\.action_description\s*\)/], [/fmtCents\(\s*a\.estimated_gci_impact_cents\s*\)/]],
    ["lib/kernel/week-in-review.ts", [/storedImpact\(\s*a\.impactCents\s*,\s*a\.description\s*\)/, /storedImpact\(\s*top\.estimated_gci_impact_cents\s*,\s*top\.action_description\s*\)/], []],
  ]
  for (const [f, must, mustNot] of SURF3) {
    const c = code(f)
    check(`${f} reads every impact through the one reader and prints the words (stripped source: ${must.length} required read${must.length === 1 ? "" : "s"}${mustNot.length ? `, ${mustNot.length} retired one gone` : ""})`, c.length > 0 && must.every((re) => re.test(c)) && mustNot.every((re) => !re.test(c)), { missing: must.filter((re) => !re.test(c)).map(String), stillThere: mustNot.filter((re) => re.test(c)).map(String) })
  }
  check("…POSITIVE CONTROL: the surface finder misses a read named only in a comment, and sees a live one", !/storedImpact\(\s*a\.impactCents\s*,\s*a\.description\s*\)/.test(stripComments("// storedImpact(a.impactCents, a.description)\nconst x = 1\n")) && /storedImpact\(\s*a\.impactCents\s*,\s*a\.description\s*\)/.test(stripComments("const i = storedImpact(a.impactCents, a.description)\n")))
  // Tree-wide: no surface turns the stored cents into dollars on its own (every reader goes through storedImpact).
  const DIRECT = /\b(?:estimated_gci_impact_cents|impactCents)\b[^\n;]{0,24}\/\s*100\b(?!\d)/
  const direct: string[] = []
  const walk3 = (dir: string) => {
    for (const n of readdirSync(join(ROOT, dir))) {
      if (n === "node_modules" || n.startsWith(".")) continue
      const rel = `${dir}/${n}`
      if (statSync(join(ROOT, rel)).isDirectory()) walk3(rel)
      else if (/\.(ts|tsx)$/.test(n) && !n.endsWith(".d.ts") && DIRECT.test(blankStrings(raw(rel)))) direct.push(rel)
    }
  }
  for (const r of ["app", "lib"]) if (existsSync(join(ROOT, r))) walk3(r)
  check(`no file under app/ or lib/ divides the stored impact cents into dollars itself (every reader goes through storedImpact) — ${direct.length} found`, direct.length === 0, direct)
  check("…POSITIVE CONTROL: that finder sees the retired composer read and misses it in a comment or a string", DIRECT.test(blankStrings("const d = Math.round(Number(r.estimated_gci_impact_cents ?? 0) / 100)")) && !DIRECT.test(blankStrings("// Number(r.estimated_gci_impact_cents ?? 0) / 100\nconst s = \"impactCents / 100\"\n")))
}

// ═══ FU4 — follow-up 4 (2026-12-07): A FIGURE NOBODY ENTERED IS NO FIGURE — the three sites FU3 queued ═══════════════════════════
// Site 1 lib/data/brokerKPIs.ts priced GCI as list_price × commission_rate (the column is a PERCENT: 100× too high), showed a 35 %
//        net margin, a fixed 15-minute speed-to-lead and a 12-minute response time. Nothing in app/, lib/ or components/ called it,
//        so it is deleted under CLAUDE.md §1.3 with a tombstone naming the survivors at file:line (derived and checked here).
// Site 2 lib/lifetime-customer-npv/scorer.ts priced every referral at an assumed $8,500 → npv_dollars → the income forecast's
//        sphere slice → the gap. Now the ladder's own-history rung (3+ closed deals) or no figure, and the forecast and the gap SAY
//        what they left out. Driven: the readers, scoreContactNpv, projectAgentSphereReferralValue and analyzeIncomeGap on the
//        in-memory database, composeWeekInReviewScript; the surfaces from stripped source.
// Site 3 the mail campaign dialog projected revenue from invented per-audience commissions ($12,000 fallback) and response rates.
//        Now lib/direct-mail/return-preview.ts: the entered cost, the agent's OWN recorded response rate (3+ responses), and the
//        return in words only. Driven pure and through loadOwnMailRecord on the in-memory database.
// The words are pinned here (not read from the modules), so RED AT BASE judges the old code, not just a missing export.
const F4_NPV_NOT = "Value not estimated — no commission recorded"
const F4_MAIL_NOT = "Return not estimated — no record ties a mail response to a closed deal"
const F4_LEFT = (n: number) => n === 1
  ? "1 sphere contact has no referral value estimated — no commission recorded — so it is not counted in this forecast."
  : `${n} sphere contacts have no referral value estimated — no commission recorded — so they are not counted in this forecast.`
/** projectAgentSphereReferralValue keeps rows computed in the last 30 days by the CLOCK (it takes no asOf): a row stamped 2999 is
 *  inside that window on any run date, so the fixture is clock-independent. */
const F4_NEW = "2999-01-02T00:00:00.000Z", F4_OLD = "2999-01-01T00:00:00.000Z"
const f4Basis = (deals: number) => [{ label: `Referral value based on your ${deals} closed deals`, weight: 0, basis: "own_history", deals }]
const F4C = { a: randomUUID(), b: randomUUID(), c: randomUUID(), d: randomUUID(), e: randomUUID(), f: randomUUID() }
/** The sphere ledger: one priced contact, its older history row, three contacts with no value (a legacy row priced at the old
 *  $8,500 with no basis, a not-estimated row, a basis under the minimum), and the noise — another agent, another tenant. */
function f4Ledger() {
  const row = (contact: string, agent: string, brokerage: string, dollars: number, signals: unknown[], tier: string, at = F4_NEW) =>
    ({ id: randomUUID(), contact_id: contact, agent_id: agent, brokerage_id: brokerage, npv_score: 60, npv_dollars: dollars, signals, tier, computed_at: at })
  return [
    row(F4C.a, F3_AGENT, SESSION_B, 13440, f4Basis(3), "gold"),
    row(F4C.a, F3_AGENT, SESSION_B, 99000, f4Basis(3), "platinum", F4_OLD),
    row(F4C.b, F3_AGENT, SESSION_B, 51000, [{ label: "Home value $900,000", weight: 0.1, dollars: 900000 }], "gold"),
    row(F4C.c, F3_AGENT, SESSION_B, 0, [{ label: F4_NPV_NOT, weight: 0, basis: "not_estimated" }], "silver"),
    row(F4C.f, F3_AGENT, SESSION_B, 20000, f4Basis(2), "gold"),
    row(F4C.d, F3_OTHER_AGENT, SESSION_B, 50000, f4Basis(5), "gold"),
    row(F4C.e, F3_AGENT, F3_OTHER_B, 70000, f4Basis(3), "gold"),
  ]
}
/** memSupabase has no `.like` (the gap analyzer's month filter): pass it to `.ilike` — the same `%` grammar; a month key has no case. */
function withLike(m: any) {
  const from = m.from
  m.from = (t: string) => { const b = from(t); if (typeof b.like !== "function") b.like = (c: string, p: string) => b.ilike(c, p); return b }
  return m
}
function walkTs(roots: string[], onFile: (rel: string) => void) {
  const walk = (dir: string) => {
    for (const n of readdirSync(join(ROOT, dir))) {
      if (n === "node_modules" || n.startsWith(".")) continue
      const rel = `${dir}/${n}`
      if (statSync(join(ROOT, rel)).isDirectory()) walk(rel)
      else if (/\.(ts|tsx)$/.test(n) && !n.endsWith(".d.ts")) onFile(rel)
    }
  }
  for (const r of roots) if (existsSync(join(ROOT, r))) walk(r)
}

async function followUp4() {
  section("FU4 — a figure nobody entered is no figure: the broker KPIs (deleted, survivors named), the lifetime-value scorer and what the forecast leaves out, the mail return preview")
  const G = globalThis as any

  // ── SITE 1: the dead broker-KPI module ──
  // The defect shape (comment- and string-blanked source): a ROW's commission_rate — a PERCENT in the database (3 = 3 %) — multiplied
  // into a price with no ÷ 100. Four spellings: price × Number(row.rate), price × row.rate, and both reversed.
  const PCT_AS_FRACTION = new RegExp([
    String.raw`[\w.]*price\b\s*\*\s*Number\(\s*[\w?.]*\.commission_rate\s*\)(?!\s*\/\s*100\b)`,
    String.raw`[\w.]*price\b\s*\*\s*[\w?]+\.commission_rate\b(?!\s*\/\s*100\b)`,
    String.raw`Number\(\s*[\w?.]*\.commission_rate\s*\)\s*\*\s*(?:Number\(\s*)?[\w?.]*price\b(?!\s*\)?\s*\/\s*100\b)`,
    String.raw`[\w?]+\.commission_rate\b\s*\*\s*(?:Number\(\s*)?[\w?.]*price\b(?!\s*\)?\s*\/\s*100\b)`,
  ].join("|"))
  const pctHits = (blanked: string) => blanked.split("\n").flatMap((l, i) => PCT_AS_FRACTION.test(l) ? [`${i + 1}: ${l.trim().slice(0, 110)}`] : [])
  const PCT_CONTROL = [
    "const gci = listing.list_price * Number(listing.commission_rate)",        // 1 hit — the deleted module's line
    "const g = Number(l.commission_rate) * Number(l.list_price)",              // 2 hit — reversed
    "const h = row.price * row.commission_rate",                               // 3 hit — no Number()
    "const fine = listing.list_price * Number(listing.commission_rate) / 100", // miss — ÷ 100
    "// listing.list_price * Number(listing.commission_rate)",                 // miss — comment
    "const s = \"list_price * Number(listing.commission_rate)\"",              // miss — string
    "const commission = offer_price * commission_rate",                        // miss — a documented FRACTION parameter, not a row's column
  ].join("\n")
  const pctCtl = pctHits(blankStrings(PCT_CONTROL))
  check("…POSITIVE CONTROL: the percent-as-fraction finder sees the deleted module's line, the reversed and the Number()-less spellings, and misses ÷ 100, a comment, a string and a fraction parameter", pctCtl.length === 3 && ["1:", "2:", "3:"].every((p) => pctCtl.some((h) => h.startsWith(p))), pctCtl)
  const KPI = "lib/data/brokerKPIs.ts"
  const kpiGone = !existsSync(join(ROOT, KPI))
  check("site 1: the dead broker-KPI module is gone, or prices GCI through the ladder (lib/data/brokerKPIs.ts: list price × a PERCENT read as a fraction, a 35 % margin, two fixed minute counts nobody measured)", kpiGone || (pctHits(blankStrings(raw(KPI))).length === 0 && /dealCommissionFigure\(/.test(code(KPI)) && !/\*\s*0?\.35\b/.test(blankStrings(raw(KPI)))), kpiGone ? null : pctHits(blankStrings(raw(KPI))))
  const pctFound: string[] = []
  let pctScanned = 0
  walkTs(["app", "lib", "components", "services", "hooks"], (rel) => { pctScanned++; for (const h of pctHits(blankStrings(raw(rel)))) pctFound.push(`${rel}:${h}`) })
  check(`no file under app/, lib/, components/, services/, hooks/ multiplies a price by a row's commission PERCENT as if it were a fraction (${pctScanned} files) — ${pctFound.length} found`, pctScanned > 1000 && pctFound.length === 0, pctFound)
  // No caller: the two names appear nowhere in code (a tombstone or a doc naming them is not a call site).
  const KPI_NAME = /\b(?:getBrokerKPIs|getAgentPerformance)\b/
  const kpiRefs: string[] = []
  walkTs(["app", "lib", "components"], (rel) => { if (KPI_NAME.test(blankStrings(raw(rel)))) kpiRefs.push(rel) })
  check(`no code under app/, lib/ or components/ names getBrokerKPIs or getAgentPerformance — the proof the deletion took no caller (${kpiRefs.length} found)`, kpiRefs.length === 0, kpiRefs)
  check("…POSITIVE CONTROL: that finder sees an import and a re-export, and misses a name in a comment or a string", KPI_NAME.test(blankStrings("import { getBrokerKPIs } from \"@/lib/data\"\n")) && KPI_NAME.test(blankStrings("export { getAgentPerformance } from \"./x\"\n")) && !KPI_NAME.test(blankStrings("// getBrokerKPIs was deleted\nconst s = \"getAgentPerformance\"\n")))
  const DI = await tryLoad("lib/data/index.ts")
  check("lib/data/index.ts (driven import) no longer exports getBrokerKPIs / getAgentPerformance — POSITIVE CONTROL: the module loaded (its service-delivery exports are functions)", typeof DI.getServiceDeliveryMetrics === "function" && typeof DI.getTransactionRisks === "function" && !("getBrokerKPIs" in DI) && !("getAgentPerformance" in DI), Object.keys(DI))
  const idxRaw = raw("lib/data/index.ts")
  const survivors = [...idxRaw.matchAll(/(app\/actions\/[\w/-]+\.ts):(\d+) (\w+)/g)].map((m) => ({ file: m[1], line: Number(m[2]), name: m[3], text: raw(m[1]).split("\n")[Number(m[2]) - 1] ?? "" }))
  check("…its TOMBSTONE names the survivors at file:line and each named line IS that export's declaration (derived, not pinned): the brokerage stats, the brokerage dashboard, the measured speed-to-lead", /TOMBSTONE[\s\S]{0,400}lib\/data\/brokerKPIs\.ts/.test(idxRaw) && survivors.length >= 3 && survivors.every((s) => new RegExp(`^export async function ${s.name}\\s*\\(`).test(s.text)) && ["getBrokerageStats", "getBrokerageDashboard", "getSpeedToLeadMetrics"].every((n) => survivors.some((s) => s.name === n)), survivors.map((s) => [s.file, s.line, s.name, s.text.slice(0, 60)]))

  // ── SITE 2: the lifetime-value scorer, the forecast's sphere slice, the gap ──
  const CUR = await tryLoad("lib/lifetime-customer-npv/current.ts")
  const curOk = ["storedNpvValue", "npvBasisSignal", "sphereLeftOutNote", "projectionNoteFromDiagnostics", "topByValue"].every((k) => typeof CUR[k] === "function")
  check("site 2: the lifetime-value readers live beside the ledger's current-row rule (lib/lifetime-customer-npv/current.ts storedNpvValue, npvBasisSignal, sphereLeftOutNote, projectionNoteFromDiagnostics) and the words are its one constant", curOk && CUR.NPV_NOT_ESTIMATED === F4_NPV_NOT && !/\d/.test(F4_NPV_NOT))
  if (curOk) {
    const sv = CUR.storedNpvValue
    const priced = sv(13440, f4Basis(3)), str = sv("1250.4", f4Basis(4)), legacy = sv(51000, []), zero = sv(0, f4Basis(3)), under = sv(20000, f4Basis(2))
    check("storedNpvValue: a figure WITH its own-history basis (3+ deals) reads back as whole dollars and says its basis", priced.dollars === 13440 && priced.note === "based on your 3 closed deals" && priced.words === "about $13,440 — based on your 3 closed deals" && str.dollars === 1250 && str.note === "based on your 4 closed deals", { priced, str })
    check("…FAIL CLOSED: a positive figure with NO basis (every row priced at the old $8,500 per referral), a basis under 3 deals, and 0 (the column DEFAULT) read as not estimated — the words, never $0 or the stored number", [legacy, zero, under].every((v: any) => v.dollars === null && v.words === F4_NPV_NOT && v.note === F4_NPV_NOT), { legacy, zero, under })
    const b3 = CUR.npvBasisSignal({ amount: 6000, basis: "own_history", deals: 3 }), bNone = CUR.npvBasisSignal(null), b2 = CUR.npvBasisSignal({ amount: 6000, basis: "own_history", deals: 2 }), bRec = CUR.npvBasisSignal({ amount: 6000, basis: "recorded" })
    check("npvBasisSignal: own history over 3 deals → 'Referral value based on your 3 closed deals' (weight 0 — it moves no score); none, 2 deals, or a basis that is not history → the not-estimated words", b3.label === "Referral value based on your 3 closed deals" && b3.basis === "own_history" && b3.deals === 3 && b3.weight === 0 && [bNone, b2, bRec].every((b: any) => b.basis === "not_estimated" && b.label === F4_NPV_NOT && b.weight === 0), { b3, bNone, b2, bRec })
    check("…round trip: what the scorer writes is what the reader reads (npvBasisSignal → storedNpvValue)", sv(1344, [b3]).dollars === 1344 && sv(0, [bNone]).dollars === null && sv(1344, [bNone]).dollars === null)
    check("sphereLeftOutNote: none → no sentence; one / several → plain English with the count and no dollar figure", CUR.sphereLeftOutNote(0) === null && CUR.sphereLeftOutNote(1) === F4_LEFT(1) && CUR.sphereLeftOutNote(3) === F4_LEFT(3) && !/\$/.test(F4_LEFT(3)), [CUR.sphereLeftOutNote(1), CUR.sphereLeftOutNote(3)])
    check("projectionNoteFromDiagnostics: a persisted gap's diagnostics.sphere_note reads back; none, blank or no diagnostics → null", CUR.projectionNoteFromDiagnostics({ sphere_note: F4_LEFT(2) }) === F4_LEFT(2) && CUR.projectionNoteFromDiagnostics({}) === null && CUR.projectionNoteFromDiagnostics({ sphere_note: "  " }) === null && CUR.projectionNoteFromDiagnostics(null) === null)
    const lr = (contact: string, dollars: number, signals: unknown[], score: number, at = F4_NEW) => ({ contact_id: contact, npv_dollars: dollars, signals, npv_score: score, computed_at: at })
    const rk = CUR.topByValue([lr("p1", 9000, f4Basis(3), 10), lr("u-legacy", 51000, [], 70), lr("p2", 12000, f4Basis(4), 5), lr("u-none", 0, [{ basis: "not_estimated" }], 95), lr("p1", 99000, f4Basis(3), 99, F4_OLD)], 10).map((r: any) => r.contact_id)
    check("topByValue: priced contacts rank by stored value; a contact with NO value ranks after every priced one (by relationship score — never as $0, never at a legacy $51,000); a history row never ranks", JSON.stringify(rk) === JSON.stringify(["p2", "p1", "u-none", "u-legacy"]), rk)
  }
  const fallbackLives = (text: string) => /\bFALLBACK_AVG_REFERRAL_GCI\b|\bavgReferralGci\b/.test(stripComments(text))
  const scorerRaw = raw("lib/lifetime-customer-npv/scorer.ts")
  check("scorer.ts: the assumed $8,500 per referral is gone — no FALLBACK_AVG_REFERRAL_GCI and no avgReferralGci door (stripped source); its TOMBSTONE names the survivor (the ladder's loadOwnCommissionHistory)", scorerRaw.length > 0 && !fallbackLives(scorerRaw) && /TOMBSTONE[\s\S]{0,900}loadOwnCommissionHistory/.test(scorerRaw))
  check("…POSITIVE CONTROL: that finder sees a live constant and misses one named only in a comment", fallbackLives("const FALLBACK_AVG_REFERRAL_GCI = 8500\n") && !fallbackLives("// FALLBACK_AVG_REFERRAL_GCI 8500 was removed\nconst x = 1\n"))

  // scoreContactNpv, driven. The contact: engagement 100, home value $1.6M, last touched 2000-01-01 (recency 10 on any run date —
  // clock-free), no deals or referrals of its own → npv score ≈ 36 → BRONZE (7 % a year); engagement-recency adjust 0.6 + 0.04 = 0.64.
  const SC = await tryLoad("lib/lifetime-customer-npv/scorer.ts")
  const F4_CONTACT = randomUUID()
  const scoreWorld = (own: number[], agent: string, brokerage: string) => memSupabase({
    transactions: f3Transactions(own),
    contacts: [{ id: F4_CONTACT, contact_id: randomUUID(), agent_id: agent, brokerage_id: brokerage, contact_type: "past_client", engagement_score: 100, intent_score: 0, referral_potential: null, home_value_estimate: 1600000, equity_estimate: 0, household_income: null, home_owner_status: null, last_contacted_at: "2000-01-01T00:00:00.000Z", created_at: "1999-01-01T00:00:00.000Z" }],
    sphere_engagement_scores: [], referrals: [], lifetime_customer_touchpoints: [], wealth_advisor_recommendations: [], lifetime_customer_npv_scores: [],
  }, { uuidIds: true }) as any
  const score = async (own: number[], agent = F3_AGENT, brokerage = SESSION_B, historyCache?: Map<string, unknown>): Promise<any> => {
    if (typeof SC.scoreContactNpv !== "function") return { __threw: "scoreContactNpv absent" }
    const db = scoreWorld(own, agent, brokerage)
    G.__C159.client = db
    try {
      const r = await quiet(() => SC.scoreContactNpv({ contactId: F4_CONTACT, brokerageId: brokerage, ...(historyCache ? { historyCache } : {}) }))
      return { r, row: (db.tables.lifetime_customer_npv_scores ?? [])[0] ?? null }
    } catch (e) { return { __threw: (e as Error)?.message } } finally { G.__C159.client = null }
  }
  const basisOf = (signals: any) => (Array.isArray(signals) ? signals : []).find((s: any) => s && (s.basis === "own_history" || s.basis === "not_estimated"))
  const cache = new Map<string, unknown>()
  const s3 = await score([4000, 6000, 9000], F3_AGENT, SESSION_B, cache), s2 = await score([4000, 6000])
  check("scoreContactNpv (driven, in-memory database) — 3 own closed deals: the 5-year value is priced from the agent's OWN middle commission — bronze 7 %/yr × $6,000 × 5 years × 0.64 = $1,344 — and carries the basis signal 'Referral value based on your 3 closed deals'", ok(s3) && s3.r?.tier === "bronze" && s3.r?.npvDollars === 1344 && basisOf(s3.r?.signals)?.basis === "own_history" && basisOf(s3.r?.signals)?.deals === 3 && basisOf(s3.r?.signals)?.label === "Referral value based on your 3 closed deals", ok(s3) ? { tier: s3.r?.tier, npv: s3.r?.npvDollars, basis: basisOf(s3.r?.signals) } : s3)
  check("…the row it writes stores $1,344 with that signal and reads back through storedNpvValue as $1,344; the history read is cached per agent for the run (the rollup passes one map per brokerage)", ok(s3) && s3.row?.npv_dollars === 1344 && basisOf(s3.row?.signals)?.basis === "own_history" && (!curOk || CUR.storedNpvValue(s3.row.npv_dollars, s3.row.signals).dollars === 1344) && cache.size === 1 && cache.has(F3_AGENT), ok(s3) ? { row: s3.row?.npv_dollars, cache: [...cache.keys()] } : s3)
  check("scoreContactNpv — 2 own closed deals: NO dollar figure (null — not an assumed $8,500 per referral); the row stores 0 (the column DEFAULT) with the not-estimated signal and reads back as the words — although another agent in this tenant has 5 closed at $100,000 and the same agent id has 3 at $50,000 in another tenant", ok(s2) && s2.r?.npvDollars === null && basisOf(s2.r?.signals)?.basis === "not_estimated" && basisOf(s2.r?.signals)?.label === F4_NPV_NOT && s2.row?.npv_dollars === 0 && (!curOk || CUR.storedNpvValue(s2.row.npv_dollars, s2.row.signals).words === F4_NPV_NOT), ok(s2) ? { npv: s2.r?.npvDollars, row: s2.row?.npv_dollars, basis: basisOf(s2.r?.signals) } : s2)
  const sOther = await score([4000, 6000], F3_OTHER_AGENT, SESSION_B), sTen = await score([4000, 6000], F3_AGENT, F3_OTHER_B)
  check("…POSITIVE CONTROL: the noise IS readable when the contact belongs to it — the other agent's contact is priced from their $100,000 median ($22,400), a contact in the other tenant from that tenant's $50,000 ($11,200)", ok(sOther) && sOther.r?.npvDollars === 22400 && ok(sTen) && sTen.r?.npvDollars === 11200, { other: ok(sOther) ? sOther.r?.npvDollars : sOther, tenant: ok(sTen) ? sTen.r?.npvDollars : sTen })

  // projectAgentSphereReferralValue, driven (the forecast's sphere slice and the gap's left-out count).
  const proj = async (agentId: string, brokerageId: string, viaDb: boolean): Promise<any> => {
    if (typeof SC.projectAgentSphereReferralValue !== "function") return { __threw: "projectAgentSphereReferralValue absent" }
    const db = memSupabase({ lifetime_customer_npv_scores: f4Ledger() }, { uuidIds: true }) as any
    G.__C159.client = db
    try { return await quiet(() => SC.projectAgentSphereReferralValue({ agentId, brokerageId, horizonDays: 90, ...(viaDb ? { db } : {}) })) } catch (e) { return { __threw: (e as Error)?.message } } finally { G.__C159.client = null }
  }
  const pOwn = await proj(F3_AGENT, SESSION_B, true), pSvc = await proj(F3_AGENT, SESSION_B, false)
  check("projectAgentSphereReferralValue (driven) — only the contact priced from own history is ADDED ($13,440 ÷ 5 years × 90/365 × 0.50 gold = $331); the legacy $51,000 row, the not-estimated row and the 2-deal basis are COUNTED as left out (3) and said; that contact's older $99,000 row is history, not state", ok(pOwn) && typeof pOwn === "object" && pOwn.dollars === 331 && pOwn.counted === 1 && pOwn.leftOut === 3 && pOwn.note === F4_LEFT(3), pOwn)
  check("…the caller's client is the one read when it passes one (db), and the service client gives the same answer when none is passed", ok(pSvc) && typeof pSvc === "object" && pSvc.dollars === 331 && pSvc.leftOut === 3, pSvc)
  const pOther = await proj(F3_OTHER_AGENT, SESSION_B, true), pTen = await proj(F3_AGENT, F3_OTHER_B, true)
  check("…POSITIVE CONTROL: the other agent's ($50,000 → $1,233) and the other tenant's ($70,000 → $1,726) rows ARE readable when pinned to them — so the $331 is the pin, not an unreadable fixture", ok(pOther) && pOther.dollars === 1233 && pOther.leftOut === 0 && pOther.note === null && ok(pTen) && pTen.dollars === 1726 && pTen.leftOut === 0, { pOther, pTen })

  // analyzeIncomeGap, driven at a fixed asOf (2026-12-04 → 27 days left in the year).
  const GA = await tryLoad("lib/income-engine/gap-analyzer.ts")
  const gapWorld = () => withLike(memSupabase({
    income_forecast_snapshots: [
      { id: "snap-own", agent_id: F3_AGENT, brokerage_id: SESSION_B, weighted_30: 3000, weighted_60: 6000, weighted_90: 9000, sphere_referral_expected: 331, low_band_pct: 25, high_band_pct: 15, deal_count: 4, active_listing_count: 2, computed_at: "2026-12-01T00:00:00.000Z" },
      { id: "snap-other-tenant", agent_id: F3_AGENT, brokerage_id: F3_OTHER_B, weighted_30: 0, weighted_60: 0, weighted_90: 500000, sphere_referral_expected: 999999, low_band_pct: 25, high_band_pct: 15, deal_count: 9, active_listing_count: 9, computed_at: "2026-12-03T00:00:00.000Z" },
    ],
    agent_goals: [{ id: randomUUID(), agent_id: F3_AGENT, goal_type: "gross_commission", year: 2026, target_value: 200000, current_value: 120000 }],
    agent_pl_snapshot: [{ id: randomUUID(), agent_id: F3_AGENT, month_year: "2026-10", gci_gross: 70000 }, { id: randomUUID(), agent_id: F3_AGENT, month_year: "2026-11", gci_gross: 50000 }],
    lifetime_customer_npv_scores: f4Ledger(),
  }, { uuidIds: true }))
  const runGap = async (brokerageId: string): Promise<any> => {
    if (typeof GA.analyzeIncomeGap !== "function") return { __threw: "analyzeIncomeGap absent" }
    G.__C159.client = gapWorld()
    try { return await quiet(() => GA.analyzeIncomeGap({ agentId: F3_AGENT, brokerageId, asOf: F3_ASOF })) } catch (e) { return { __threw: (e as Error)?.message } } finally { G.__C159.client = null }
  }
  const gOwn = await runGap(SESSION_B), gTen = await runGap(F3_OTHER_B)
  check("analyzeIncomeGap (driven, asOf 2026-12-04) — the projection SAYS what it left out: projection_note and diagnostics.sphere_note are the 3-contact sentence, and diagnostics counts 3 not estimated", ok(gOwn) && gOwn.projection_note === F4_LEFT(3) && gOwn.diagnostics?.sphere_note === F4_LEFT(3) && gOwn.diagnostics?.sphere_contacts_not_estimated === 3, ok(gOwn) ? { note: gOwn.projection_note, d: gOwn.diagnostics } : gOwn)
  check("…and adds NO assumed amount: the sphere term is this tenant's snapshot ($331, priced contacts only) — 180-day = ($9,000 + $331) = 933,100 cents; year-end = $120,000 YTD + $9,000 ÷ 90 × 27 + $331 × 27/180 = $122,749.65; gap to the $200,000 goal = $77,250.35", ok(gOwn) && gOwn.diagnostics?.sphere_referral_dollars === 331 && gOwn.weighted_180_cents === 933100 && gOwn.projected_year_end_cents === 12274965 && gOwn.gap_to_goal_cents === 7725035, ok(gOwn) ? [gOwn.weighted_180_cents, gOwn.projected_year_end_cents, gOwn.gap_to_goal_cents, gOwn.diagnostics?.sphere_referral_dollars] : gOwn)
  check("…TENANT PIN: the same agent id's NEWER snapshot in another tenant ($999,999 sphere) is not this tenant's; POSITIVE CONTROL: pinned to that tenant it IS read (and that tenant's ledger leaves nobody out — no sentence)", ok(gTen) && gTen.diagnostics?.sphere_referral_dollars === 999999 && (gTen.projection_note ?? null) === null, ok(gTen) ? { sphere: gTen.diagnostics?.sphere_referral_dollars, note: gTen.projection_note } : gTen)

  // The spoken week-in-review says the sentence right after the projection it qualifies.
  const WIR = await tryLoad("lib/kernel/week-in-review.ts")
  const wir = (note: string | null): any => typeof WIR.composeWeekInReviewScript === "function"
    ? attempt(() => WIR.composeWeekInReviewScript({ firstName: "Ana", ytdGciCents: 12000000, annualGoalCents: 20000000, projectedYearEndCents: 12274965, gapToGoalCents: 7725035, weighted30Cents: null, projectionNote: note, actions: [] }))
    : { __threw: "composeWeekInReviewScript absent" }
  const sWith = wir(F4_LEFT(3)), sNone = wir(null)
  const pace = "On the current pace you'd finish near $122,750 — about $77,250 short, so this week matters."
  check("week-in-review (spoken): the left-out sentence is said RIGHT AFTER the projected year-end it qualifies; with nothing left out, nothing extra is said", typeof sWith === "string" && sWith.includes(pace) && sWith.indexOf(F4_LEFT(3)) > sWith.indexOf(pace) && sWith.indexOf(F4_LEFT(3)) - sWith.indexOf(pace) <= pace.length + 2 && typeof sNone === "string" && sNone.includes(pace) && !sNone.includes("sphere contact"), { sWith, sNone })

  // ── SITE 3: the mail campaign return preview ──
  const RP = await tryLoad("lib/direct-mail/return-preview.ts")
  const rpOk = typeof RP.mailReturnPreview === "function" && typeof RP.loadOwnMailRecord === "function"
  check("site 3: the ONE mail return preview exists (lib/direct-mail/return-preview.ts mailReturnPreview + loadOwnMailRecord); its minimum is 3 recorded responses and its return words carry no number", rpOk && RP.MAIL_RATE_MIN_RESPONSES === 3 && RP.MAIL_RETURN_NOT_ESTIMATED === F4_MAIL_NOT && !/\d|\$/.test(F4_MAIL_NOT))
  if (rpOk) {
    const mp = RP.mailReturnPreview
    const NOT_R = "Responses not estimated — fewer than 3 responses recorded on your past mailings"
    const rec = mp({ quantity: 500, perPieceCost: 0.75 }, { piecesMailed: 1200, responses: 14, campaigns: 2 })
    check("mailReturnPreview — RECORDED: the agent's own 14 responses on 1,200 pieces → that rate; 500 pieces → about 6 responses, said with its basis; the cost is the entered 500 × $0.75 = $375; the return is the words, never a figure", sameCents(rec.costDollars, 375) && rec.responseRate === 14 / 1200 && rec.responses === 6 && rec.responseWords === "about 6 responses — based on your 1,200 pieces mailed (14 responses recorded)" && rec.returnWords === F4_MAIL_NOT, rec)
    const two = mp({ quantity: 500, perPieceCost: 0.75 }, { piecesMailed: 1200, responses: 2, campaigns: 2 }), none = mp({ quantity: 500, perPieceCost: 0.75 }, null)
    const forged = mp({ quantity: 500, perPieceCost: 0.75 }, { piecesMailed: 10, responses: 40, campaigns: 1 }), noPieces = mp({ quantity: 500, perPieceCost: 0.75 }, { piecesMailed: 0, responses: 9, campaigns: 0 })
    check("…NONE: 2 recorded responses, no record, more responses than pieces, or no pieces mailed → NO rate and NO count (no per-audience rate nobody entered), the words; the cost still shows (it was entered)", [two, none, forged, noPieces].every((p: any) => p.responseRate === null && p.responses === null && p.responseWords === NOT_R && p.returnWords === F4_MAIL_NOT && sameCents(p.costDollars, 375)), { two, none, forged, noPieces })
    const noQty = mp({ quantity: "", perPieceCost: 0.75 }, { piecesMailed: 1200, responses: 14, campaigns: 2 })
    check("…a rate on record but no quantity typed → no count and no cost (nothing entered), and it says what to enter", noQty.costDollars === null && noQty.responses === null && noQty.responseWords === "Responses not estimated — enter how many pieces to mail", noQty)

    // loadOwnMailRecord, driven: the seat's own campaigns in this tenant that mailed pieces, and the responses recorded on them.
    const M = { c1: randomUUID(), c2: randomUUID(), c0: randomUUID(), cOther: randomUUID(), cTen: randomUUID() }
    const camp = (id: string, agent: string, brokerage: string, pieces: number) => ({ id, agent_id: agent, brokerage_id: brokerage, pieces_mailed: pieces, quantity: pieces, campaign_name: "Fixture mailing" })
    const resp = (campaign: string, brokerage: string, n: number) => Array.from({ length: n }, () => ({ id: randomUUID(), campaign_id: campaign, brokerage_id: brokerage, response_type: "qr_scan", created_at: "2026-11-01T00:00:00.000Z" }))
    const mailSeed = () => ({
      direct_mail_campaigns: [camp(M.c1, F3_AGENT, SESSION_B, 800), camp(M.c2, F3_AGENT, SESSION_B, 400), camp(M.c0, F3_AGENT, SESSION_B, 0), camp(M.cOther, F3_OTHER_AGENT, SESSION_B, 5000), camp(M.cTen, F3_AGENT, F3_OTHER_B, 3000)],
      direct_mail_responses: [...resp(M.c1, SESSION_B, 10), ...resp(M.c2, SESSION_B, 4), ...resp(M.c0, SESSION_B, 2), ...resp(M.cOther, SESSION_B, 50), ...resp(M.cTen, F3_OTHER_B, 30), ...resp(M.c1, F3_OTHER_B, 7)],
    })
    const load = (db: any, seat: { agentId: string | null; brokerageId: string | null }) => RP.loadOwnMailRecord(db, seat).catch((e: Error) => ({ __threw: e.message }))
    const sameRec = (r: any, pieces: number, responses: number, campaigns: number) => !!r && r.piecesMailed === pieces && r.responses === responses && r.campaigns === campaigns
    const own = await load(memSupabase(mailSeed(), { uuidIds: true }), { agentId: F3_AGENT, brokerageId: SESSION_B })
    check("loadOwnMailRecord (driven, in-memory database) — the agent's own mailed campaigns in this tenant: 800 + 400 pieces, 10 + 4 responses (2 campaigns); the planning campaign (0 pieces), another agent's 5,000 pieces, the same agent id's campaign in another tenant, and 7 responses stamped with another tenant on their own campaign are never counted", sameRec(own, 1200, 14, 2), own)
    const oOther = await load(memSupabase(mailSeed(), { uuidIds: true }), { agentId: F3_OTHER_AGENT, brokerageId: SESSION_B }), oTen = await load(memSupabase(mailSeed(), { uuidIds: true }), { agentId: F3_AGENT, brokerageId: F3_OTHER_B })
    check("…POSITIVE CONTROL: the noise IS readable when pinned to it — the other agent's record is 5,000 pieces / 50 responses, the other tenant's 3,000 / 30", sameRec(oOther, 5000, 50, 1) && sameRec(oTen, 3000, 30, 1), { oOther, oTen })
    const noAgent = await load(memSupabase(mailSeed(), { uuidIds: true }), { agentId: null, brokerageId: SESSION_B }), noTenant = await load(memSupabase(mailSeed(), { uuidIds: true }), { agentId: F3_AGENT, brokerageId: null })
    const refused = await load(memSupabase(mailSeed(), { uuidIds: true, refuse: { direct_mail_responses: "permission denied for table direct_mail_responses" } }), { agentId: F3_AGENT, brokerageId: SESSION_B })
    check("…FAIL CLOSED: no agent or no tenant on the seat → no record at all; a REFUSED response read → no record (never zero responses, which would read as a measured 0 %)", noAgent === null && noTenant === null && refused === null, { noAgent, noTenant, refused })
    const seed = mailSeed()
    const loose = { from: (t: string) => { const rows = (seed as any)[t] ?? []; const b: any = { select: () => b, eq: () => b, gt: () => b, in: () => b, order: () => b, limit: () => b, range: () => b, then: (res: any, rej: any) => Promise.resolve({ data: rows, error: null }).then(res, rej) }; return b } }
    check("…a LOOSER client that ignores every filter (the page window too, so every page repeats the same rows) still cannot let another agent's or tenant's campaign or response in, and counts no response twice (the rows are re-checked after the read and counted by id)", sameRec(await load(loose, { agentId: F3_AGENT, brokerageId: SESSION_B }), 1200, 14, 2))
    check("…and the loaded record drives the preview end to end: 500 pieces at the agent's own 14 / 1,200 → about 6 responses", ok(own) && mp({ quantity: 500, perPieceCost: 0.75 }, own).responses === 6)

    // THE ROW CAP (added on top of FU4, 2026-12-07). One request returns at most the API's row cap whatever `.limit()` asks for,
    // with no error, so a single read of a long response list is cut short and the rate reads LOWER than the one on record.
    // `capped` models that cap over the in-memory database: every read answers with at most `cap` rows.
    const capped = (inner: any, cap: number) => ({ from: (t: string) => { const q = inner.from(t); const w: any = new Proxy(q, { get: (target: any, prop: string | symbol) => prop === "then" ? (res: any, rej: any) => Promise.resolve(target).then((r: any) => ({ ...r, data: Array.isArray(r?.data) ? r.data.slice(0, cap) : r?.data })).then(res, rej) : typeof target[prop] === "function" ? (...a: any[]) => { const out = target[prop](...a); return out === target ? w : out } : target[prop] }); return w } })
    const BIG = randomUUID()
    const bigSeed = () => ({ direct_mail_campaigns: [camp(BIG, F3_AGENT, SESSION_B, 5000)], direct_mail_responses: resp(BIG, SESSION_B, 2300) })
    const bigSeat = { agentId: F3_AGENT, brokerageId: SESSION_B }
    const oneRead = await capped(memSupabase(bigSeed(), { uuidIds: true }), 1000).from("direct_mail_responses").select("id").eq("brokerage_id", SESSION_B).limit(20000)
    const uncappedRead = await memSupabase(bigSeed(), { uuidIds: true }).from("direct_mail_responses").select("id").eq("brokerage_id", SESSION_B).limit(20000)
    check("ROW CAP — POSITIVE CONTROL: the cap model bites — ONE read of 2,300 recorded responses that asks for 20,000 answers with exactly 1,000 rows and no error (the same read with no cap answers 2,300)", Array.isArray(oneRead?.data) && oneRead.data.length === 1000 && !oneRead.error && Array.isArray(uncappedRead?.data) && uncappedRead.data.length === 2300, { capped: oneRead?.data?.length, uncapped: uncappedRead?.data?.length })
    const big1000 = await load(capped(memSupabase(bigSeed(), { uuidIds: true }), 1000), bigSeat), bigFree = await load(memSupabase(bigSeed(), { uuidIds: true }), bigSeat)
    check("loadOwnMailRecord under a 1,000-row cap counts ALL 2,300 responses on the 5,000 pieces (read a page at a time), the same record an uncapped read gives — never the first 1,000, which would say 20 % where 46 % is on record", sameRec(big1000, 5000, 2300, 1) && sameRec(bigFree, 5000, 2300, 1), { big1000, bigFree })
    const big250 = await load(capped(memSupabase(bigSeed(), { uuidIds: true }), 250), bigSeat)
    check("…and under a cap SMALLER than the page it asks for (250): still all 2,300 — the read moves on by the rows it was given, so it does not depend on what the cap is", sameRec(big250, 5000, 2300, 1), big250)
    const big100 = await load(capped(memSupabase(bigSeed(), { uuidIds: true }), 100), bigSeat)
    check("…FAIL CLOSED: a record longer than the loader pages through (20 pages of 100 = 2,000 of the 2,300) → NO record, never the 2,000 it did read", big100 === null, big100)
    const partial = mp({ quantity: 500, perPieceCost: 0.75 }, { piecesMailed: 5000, responses: 1000, campaigns: 1 }), whole = mp({ quantity: 500, perPieceCost: 0.75 }, big1000)
    check("…what the cap would have cost: 1,000 of 2,300 counted says about 100 responses to a 500-piece send; the whole record says about 230", partial.responses === 100 && ok(big1000) && whole.responses === 230, { partial: partial.responses, whole: whole.responses })

    // THE TOMBSTONE names its survivor at file:line (CLAUDE.md §1). The line is DERIVED from the survivor's source, never pinned.
    const TOMB_RE = /SURVIVOR: mailReturnPreview at lib\/direct-mail\/return-preview\.ts:(\d+)/
    const declLine = raw("lib/direct-mail/return-preview.ts").split("\n").findIndex((l) => /^export function mailReturnPreview\(/.test(l)) + 1
    const citesDecl = (text: string) => { const m = text.match(TOMB_RE); return !!m && Number(m[1]) === declLine }
    check("the dialog's tombstone for the two deleted tables names its survivor at file:line, and that line is where mailReturnPreview is declared", declLine > 0 && citesDecl(raw("app/dashboard/campaigns/mail/components/create-campaign-dialog.tsx")), { declLine, cited: raw("app/dashboard/campaigns/mail/components/create-campaign-dialog.tsx").match(TOMB_RE)?.[1] ?? null })
    check("…POSITIVE CONTROL: a tombstone citing the line below, or naming the file with no line, is NOT accepted", declLine > 0 && !citesDecl(`// SURVIVOR: mailReturnPreview at lib/direct-mail/return-preview.ts:${declLine + 1}`) && !citesDecl("// Survivor: lib/direct-mail/return-preview.ts mailReturnPreview") && citesDecl(`// SURVIVOR: mailReturnPreview at lib/direct-mail/return-preview.ts:${declLine}`))
  }

  // ── THE SURFACES (stripped source): each reads the one reader and prints the words ──
  const SURF4: Array<[string, RegExp[], RegExp[]]> = [
    ["app/actions/lifetime-npv.ts", [/storedNpvValue\(\s*r\.npv_dollars\s*,\s*r\.signals\s*\)/, /projectAgentSphereReferralValue\(/, /db:\s*supabase\b/], [/Number\(\s*r\.npv_dollars/]],
    ["app/components/features/lifetime-customers/lifetime-npv-panel.tsx", [/\br\.npvWords\b/, /\bnotEstimatedCount\b/, /not estimated — no commission recorded, so not in this total/], []],
    ["app/dashboard/agent/components/income-forecast-card.tsx", [/\bdata\.sphereNote\b/], []],
    ["lib/income-forecast/forecaster.ts", [/sphereReferralExpected\s*=\s*sphere\.dollars/, /sphereNote:\s*sphere\.note/], []],
    ["lib/income-engine/gap-analyzer.ts", [/\.eq\("brokerage_id",\s*input\.brokerageId\)/, /sphere_note:\s*sphereLive\.note/], []],
    ["app/actions/income-engine.ts", [/projection_note:\s*gap\.projection_note/], []],
    ["app/dashboard/income-truth/page.tsx", [/projectionNoteFromDiagnostics\(\s*s\.diagnostics\s*\)/, /\{projectionNote\s*&&/], []],
    ["app/api/agent-assistant/tool-call/route.ts", [/projectionNoteFromDiagnostics\(\s*s\.diagnostics\s*\)/, /projection_note:\s*projectionNote\b/], []],
    ["app/api/cron/weekly-income-digest/route.ts", [/projectionNote:\s*g\.projection_note/, /params\.projectionNote\b/], []],
    ["lib/kernel/week-in-review.ts", [/projectionNote:\s*projectionNoteFromDiagnostics\(/, /\.eq\("brokerage_id",\s*a\.brokerage_id\)/], []],
    ["app/api/cron/lifetime-npv-forecast-rollup/route.ts", [/scoreContactNpv\(\{[^}]*\bhistoryCache\b/], []],
    ["app/dashboard/campaigns/mail/page.tsx", [/loadOwnMailRecord\(\s*await createClient\(\)\s*,\s*\{\s*agentId:\s*ctx\.agentId\s*,\s*brokerageId\s*\}\s*\)/], []],
    ["app/dashboard/campaigns/mail/mail-dashboard.tsx", [/ownMailRecord=\{ownMailRecord\}/], []],
    ["app/dashboard/campaigns/mail/components/create-campaign-dialog.tsx", [/mailReturnPreview\(\s*\{\s*quantity:\s*formData\.quantity\s*,\s*perPieceCost:\s*formData\.perPieceCost\s*\}\s*,\s*ownMailRecord\s*\)/, /preview\.responseWords/, /preview\.returnWords/], [/AVG_COMMISSION_BY_SEGMENT/, /EST_RESPONSE_RATE_BY_SEGMENT/, /\?\?\s*12000\b/, /\bavgCommission\b/, /industry benchmark/i]],
  ]
  for (const [f, must, mustNot] of SURF4) {
    const c = code(f)
    check(`${f} reads through the one reader and prints the words (stripped source: ${must.length} required${mustNot.length ? `, ${mustNot.length} retired gone` : ""})`, c.length > 0 && must.every((re) => re.test(c)) && mustNot.every((re) => !re.test(c)), { missing: must.filter((re) => !re.test(c)).map(String), stillThere: mustNot.filter((re) => re.test(c)).map(String) })
  }
  check("…POSITIVE CONTROL: the surface finder misses a read named only in a comment, and sees the retired table in live code", !/projectionNoteFromDiagnostics\(\s*s\.diagnostics\s*\)/.test(stripComments("// projectionNoteFromDiagnostics(s.diagnostics)\nconst x = 1\n")) && /AVG_COMMISSION_BY_SEGMENT/.test(stripComments("const AVG_COMMISSION_BY_SEGMENT: Record<string, number> = { sphere: 10000 }\n")))

  // ── THE SWEEP: the files this follow-up fixed match NO shape (rate or money literal) ──
  const FIXED4 = ["lib/lifetime-customer-npv/scorer.ts", "lib/lifetime-customer-npv/current.ts", "lib/direct-mail/return-preview.ts", "app/dashboard/campaigns/mail/components/create-campaign-dialog.tsx", "lib/income-forecast/forecaster.ts", "app/actions/lifetime-npv.ts"]
  check("the lifetime-value scorer and its readers, the forecaster, the mail preview and the dialog match NO sweep shape — rate or money literal (stripped source); the three OPEN hits FU3 listed are gone", FIXED4.every((f) => existsSync(join(ROOT, f)) && sweepHits(raw(f)).length === 0), FIXED4.map((f) => [f, existsSync(join(ROOT, f)) ? sweepHits(raw(f)) : "absent"]))
}

// ═══ FU4b — follow-up 4, merged ONTO the survivor above (2026-12-07): what it still lacked against the follow-up's own "done" ═══════
// A second lane closed the same site in parallel; its work (FU4 above) is the survivor and is kept whole. This section holds only
// what the follow-up asked for and the survivor did not yet do, each DRIVEN with a positive control:
//   1. the scorer's tombstone names its survivor at FILE:LINE (derived from the estimator's source, never pinned);
//   2. every surface that shows sphere DOLLARS says what they are based on ("based on your N closed deals"), and a stored sphere
//      figure with no basis left in the ledger is not shown (fail closed, the survivor's own storedNpvValue rule);
//   3. the lifetime-value and forecast reads take the agent seat and the tenant from the SESSION — both pages handed them a USERS
//      id, which an agents(id) column never matches, and the ledger's RLS admits the whole tenant, so a body id read any agent's;
//   4. a REFUSED ledger read is said in words, never a measured $0 with nothing left out (CLAUDE.md §3: supabase-js resolves it).
// The words are pinned here (not read from the modules), so RED AT BASE judges the old code, not just a missing export.
const F4B_UNREADABLE = "Sphere referrals are not counted in this forecast — your lifetime customer scores could not be read."
const F4B_NOT_SAVED = "The sphere referrals in this projection were saved before their basis was recorded — recompute it to see what they are based on."
const F4B_BASIS = (dollars: number, counted: number, deals: string) =>
  `Sphere referrals add about $${dollars.toLocaleString("en-US")} over the next 90 days from ${counted} lifetime customer${counted === 1 ? "" : "s"} — each valued from your own recorded commissions, based on your ${deals} closed deals.`
const F4B_AGENT_USER = randomUUID()
/** A client that IGNORES every filter and answers each read with the whole table — the shape of a widened read. */
function f4bLoose(seed: Record<string, any[]>) {
  return { from: (t: string) => { const rows = seed[t] ?? []; const b: any = { select: () => b, eq: () => b, gte: () => b, in: () => b, order: () => b, limit: () => b, maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }), then: (res: any, rej: any) => Promise.resolve({ data: rows, error: null }).then(res, rej) }; return b } }
}
/** Seat a session (getAgentContext) and a client for one call, restoring both after. */
async function f4bSeated<T>(ctx: Record<string, unknown> | null, client: unknown, fn: () => Promise<T>): Promise<T | { __threw: string }> {
  const G = globalThis as any
  const before = G.__C159.ctx
  G.__C159.ctx = ctx ?? { isAuthenticated: false, userId: null, agentId: null, brokerageId: null }
  G.__C159.client = client
  try { return await quiet(fn) } catch (e) { return { __threw: (e as Error)?.message ?? String(e) } } finally { G.__C159.ctx = before; G.__C159.client = null }
}
const f4bCtx = (agentId: string | null, brokerageId: string | null = SESSION_B) => ({ isAuthenticated: true, userId: F4B_AGENT_USER, agentId, brokerageId, userType: "agent", role: "agent", isImpersonating: false })

async function followUp4b() {
  section("FU4b — merged onto the survivor: the tombstone at file:line, the BASIS beside every sphere dollar, the session seat, a refused read said")

  // ── 1. THE TOMBSTONE names its survivor at file:line, and each named line IS that declaration ──
  const POLICY = "lib/finance/commission-leak-policy.ts"
  const policyLines = raw(POLICY).split("\n")
  const declOf = (re: RegExp) => policyLines.findIndex((l) => re.test(l)) + 1
  const histLine = declOf(/^export async function loadOwnCommissionHistory\(/), figLine = declOf(/^export function impactFigure\(/)
  const cites = (text: string) => {
    const h = text.match(/SURVIVOR: loadOwnCommissionHistory at lib\/finance\/commission-leak-policy\.ts:(\d+)/), f = text.match(/impactFigure at\s*(?:\/\/\s*)?lib\/finance\/commission-leak-policy\.ts:(\d+)/)
    return !!h && !!f && Number(h[1]) === histLine && Number(f[1]) === figLine
  }
  const scorerSrc = raw("lib/lifetime-customer-npv/scorer.ts")
  check("1 · the scorer's TOMBSTONE for the assumed $8,500 per referral names its survivor at FILE:LINE — loadOwnCommissionHistory and impactFigure in lib/finance/commission-leak-policy.ts — and each line is that function's declaration (derived from the estimator's source)", histLine > 0 && figLine > 0 && /TOMBSTONE/.test(scorerSrc) && cites(scorerSrc), { histLine, figLine, cited: scorerSrc.match(/commission-leak-policy\.ts:\d+/g) })
  check("…POSITIVE CONTROL: a tombstone citing the line below, or naming the file with no line, is NOT accepted", histLine > 0 && !cites(`// SURVIVOR: loadOwnCommissionHistory at lib/finance/commission-leak-policy.ts:${histLine + 1}, read through impactFigure at lib/finance/commission-leak-policy.ts:${figLine}`) && !cites("// Survivor: lib/finance/commission-leak-policy.ts — loadOwnCommissionHistory read through impactFigure") && cites(`// SURVIVOR: loadOwnCommissionHistory at lib/finance/commission-leak-policy.ts:${histLine}, read through impactFigure at lib/finance/commission-leak-policy.ts:${figLine}`))

  // ── 2. THE BASIS, pure ──
  const CUR = await tryLoad("lib/lifetime-customer-npv/current.ts")
  const has = (k: string) => typeof CUR[k] === "function"
  const own331 = F4B_BASIS(331, 1, "3")
  if (has("sphereBasisNote")) {
    const one = CUR.sphereBasisNote({ dollars: 331, counted: 1, horizonDays: 90, deals: [3] })
    const range = CUR.sphereBasisNote({ dollars: 1200, counted: 3, horizonDays: 90, deals: [4, 3, 4] })
    check("2 · sphereBasisNote: the dollars, the horizon, how many contacts, and 'based on your N closed deals' — the N read from the counted rows' own basis signals; contacts scored on different days give the RANGE, never one picked", one === own331 && range === "Sphere referrals add about $1,200 over the next 90 days from 3 lifetime customers — each valued from your own recorded commissions, based on your 3 to 4 closed deals (as each contact was last scored).", { one, range })
    const none = [CUR.sphereBasisNote({ dollars: 0, counted: 0, horizonDays: 90, deals: [] }), CUR.sphereBasisNote({ dollars: 500, counted: 2, horizonDays: 90, deals: [2] }), CUR.sphereBasisNote({ dollars: 500, counted: 2, horizonDays: 90, deals: [] })]
    check("…NO BASIS, NO SENTENCE: nothing counted, a basis under 3 deals, or no basis at all → null (a figure is never labelled with a basis it does not have)", none.every((n: unknown) => n === null), none)
  } else check("2 · sphereBasisNote exists beside the ledger's readers (lib/lifetime-customer-npv/current.ts)", false, "absent")
  if (has("projectionBasisFromDiagnostics")) {
    const pb = CUR.projectionBasisFromDiagnostics
    check("projectionBasisFromDiagnostics: a stored analysis's basis sentence reads back; a stored sphere figure with NO sentence (saved before it was recorded) is never left unlabelled — it says so; 0 or no diagnostics → null", pb({ sphere_basis_note: own331, sphere_referral_dollars: 331 }) === own331 && pb({ sphere_referral_dollars: 331 }) === F4B_NOT_SAVED && pb({ sphere_referral_dollars: "120.5" }) === F4B_NOT_SAVED && pb({ sphere_referral_dollars: 0 }) === null && pb(null) === null)
  } else check("projectionBasisFromDiagnostics exists beside projectionNoteFromDiagnostics", false, "absent")

  // ── 2 + 4. projectAgentSphereReferralValue, DRIVEN: the basis, a refused read, a widened read ──
  const SC = await tryLoad("lib/lifetime-customer-npv/scorer.ts")
  const proj = async (db: any, agentId = F3_AGENT, brokerageId = SESSION_B): Promise<any> => typeof SC.projectAgentSphereReferralValue !== "function" ? { __threw: "absent" }
    : await quiet(() => SC.projectAgentSphereReferralValue({ agentId, brokerageId, horizonDays: 90, db })).catch((e: Error) => ({ __threw: e.message }))
  const ledger = () => memSupabase({ lifetime_customer_npv_scores: f4Ledger() }, { uuidIds: true }) as any
  const pOwn = await proj(ledger()), pOther = await proj(ledger(), F3_OTHER_AGENT)
  check("projectAgentSphereReferralValue (driven) SAYS ITS BASIS: the one priced contact's $331 'based on your 3 closed deals' — the deal count is the counted row's own basis signal (basisDeals [3]); the 3 left out are still said by the survivor's sentence", ok(pOwn) && pOwn.dollars === 331 && pOwn.basisNote === own331 && JSON.stringify(pOwn.basisDeals) === "[3]" && pOwn.unreadable === false && pOwn.note === F4_LEFT(3), pOwn)
  check("…POSITIVE CONTROL: the other agent in the tenant is said with THEIR basis ($1,233, based on their 5 closed deals) — so the 3 above is read from the rows, not a constant", ok(pOther) && pOther.dollars === 1233 && pOther.basisNote === F4B_BASIS(1233, 1, "5"), pOther)
  const extraPriced = { id: randomUUID(), contact_id: randomUUID(), agent_id: F3_AGENT, brokerage_id: SESSION_B, npv_score: 60, npv_dollars: 4000, signals: f4Basis(4), tier: "silver", computed_at: F4_NEW }
  const pMixed = await proj(memSupabase({ lifetime_customer_npv_scores: [...f4Ledger(), extraPriced] }, { uuidIds: true }))
  check("…two priced contacts scored on different days (3 and 4 deals) → the sentence names the range", ok(pMixed) && pMixed.counted === 2 && typeof pMixed.basisNote === "string" && pMixed.basisNote.includes("based on your 3 to 4 closed deals (as each contact was last scored)"), pMixed)
  const pRefused = await proj(memSupabase({ lifetime_customer_npv_scores: f4Ledger() }, { uuidIds: true, refuse: { lifetime_customer_npv_scores: "permission denied for table lifetime_customer_npv_scores" } }))
  check("4 · a REFUSED ledger read is SAID — unreadable, the could-not-be-read sentence, nothing counted and no basis — never a measured $0 with 'nothing left out' (POSITIVE CONTROL: the same ledger, readable, counts 1 and leaves out 3 — above)", ok(pRefused) && pRefused.unreadable === true && pRefused.note === F4B_UNREADABLE && pRefused.dollars === 0 && pRefused.counted === 0 && pRefused.basisNote === null && ok(pOwn) && pOwn.counted === 1 && pOwn.leftOut === 3, pRefused)
  const looseSeed = { lifetime_customer_npv_scores: f4Ledger() }
  const looseAll = await (f4bLoose(looseSeed).from("lifetime_customer_npv_scores").select("*").eq("agent_id", F3_AGENT) as any)
  const pLoose = await proj(f4bLoose(looseSeed))
  check("…a WIDENED read (a client that ignores every filter) still cannot let another agent's or tenant's contact into this agent's slice: the rows are re-checked after the read — the same $331, 1 counted, 3 left out", ok(pLoose) && pLoose.dollars === 331 && pLoose.counted === 1 && pLoose.leftOut === 3 && pLoose.basisNote === own331, pLoose)
  check("…POSITIVE CONTROL: that client IS widened — asked for one agent, it answers all 7 ledger rows, the other agent's and the other tenant's among them", Array.isArray(looseAll?.data) && looseAll.data.length === 7 && looseAll.data.some((r: any) => r.agent_id === F3_OTHER_AGENT) && looseAll.data.some((r: any) => r.brokerage_id === F3_OTHER_B))

  // ── 2. analyzeIncomeGap, DRIVEN: the basis stored beside the figure; a basis-less stored figure is not added ──
  const GA = await tryLoad("lib/income-engine/gap-analyzer.ts")
  const snapOwn = { id: "snap-own", agent_id: F3_AGENT, brokerage_id: SESSION_B, weighted_30: 3000, weighted_60: 6000, weighted_90: 9000, sphere_referral_expected: 331, low_band_pct: 25, high_band_pct: 15, deal_count: 4, active_listing_count: 2, computed_at: "2026-12-01T00:00:00.000Z" }
  const gapWith = (ledgerRows: any[], refuse?: Record<string, string>) => withLike(memSupabase({
    income_forecast_snapshots: [snapOwn],
    agent_goals: [{ id: randomUUID(), agent_id: F3_AGENT, goal_type: "gross_commission", year: 2026, target_value: 200000, current_value: 120000 }],
    agent_pl_snapshot: [{ id: randomUUID(), agent_id: F3_AGENT, month_year: "2026-10", gci_gross: 70000 }, { id: randomUUID(), agent_id: F3_AGENT, month_year: "2026-11", gci_gross: 50000 }],
    lifetime_customer_npv_scores: ledgerRows,
  }, { uuidIds: true, ...(refuse ? { refuse } : {}) }))
  const runGap = async (db: any): Promise<any> => {
    if (typeof GA.analyzeIncomeGap !== "function") return { __threw: "analyzeIncomeGap absent" }
    return f4bSeated(f4bCtx(F3_AGENT), db, () => GA.analyzeIncomeGap({ agentId: F3_AGENT, brokerageId: SESSION_B, asOf: F3_ASOF }))
  }
  const gPriced = await runGap(gapWith(f4Ledger()))
  check("analyzeIncomeGap (driven, asOf 2026-12-04): the sphere dollars inside the 180-day figure and the projection carry their BASIS — projection_basis_note and diagnostics.sphere_basis_note are '$331 … based on your 3 closed deals' (and the counted contact is recorded); the totals are the survivor's (933,100 cents)", ok(gPriced) && gPriced.projection_basis_note === own331 && gPriced.diagnostics?.sphere_basis_note === own331 && gPriced.diagnostics?.sphere_contacts_counted === 1 && gPriced.weighted_180_cents === 933100, ok(gPriced) ? { basis: gPriced.projection_basis_note, w180: gPriced.weighted_180_cents } : gPriced)
  const unpriced = f4Ledger().filter((r: any) => r.contact_id !== F4C.a)
  const gNoBasis = await runGap(gapWith(unpriced))
  check("…FAIL CLOSED: the snapshot still stores $331 of sphere, but the ledger no longer values ANY of this agent's contacts from their own commissions — that stored figure has no basis, so it is NOT added: 180-day = the pipeline's 900,000 cents, year-end $120,000 + $2,700 = 12,270,000 cents, no basis sentence, and the left-out sentence says why", ok(gNoBasis) && gNoBasis.weighted_180_cents === 900000 && gNoBasis.projected_year_end_cents === 12270000 && gNoBasis.diagnostics?.sphere_referral_dollars === 0 && (gNoBasis.projection_basis_note ?? null) === null && gNoBasis.projection_note === F4_LEFT(3), ok(gNoBasis) ? { w180: gNoBasis.weighted_180_cents, ye: gNoBasis.projected_year_end_cents, sphere: gNoBasis.diagnostics?.sphere_referral_dollars, note: gNoBasis.projection_note } : gNoBasis)
  const gRefused = await runGap(gapWith(f4Ledger(), { lifetime_customer_npv_scores: "permission denied for table lifetime_customer_npv_scores" }))
  check("…a REFUSED ledger read: the stored figure is not added either (180-day 900,000 cents) and the analysis SAYS the scores could not be read — recorded in diagnostics as unreadable (POSITIVE CONTROL: the readable ledger adds it — 933,100, above)", ok(gRefused) && gRefused.weighted_180_cents === 900000 && gRefused.projection_note === F4B_UNREADABLE && gRefused.diagnostics?.sphere_unreadable === true && ok(gPriced) && gPriced.weighted_180_cents === 933100, ok(gRefused) ? { w180: gRefused.weighted_180_cents, note: gRefused.projection_note } : gRefused)
  const sphereKeys = ok(gPriced) ? Object.keys(gPriced.diagnostics ?? {}).filter((k) => k.startsWith("sphere_")) : []
  const listed: readonly string[] = Array.isArray(CUR.SPHERE_DIAGNOSTIC_KEYS) ? CUR.SPHERE_DIAGNOSTIC_KEYS : []
  check(`every sphere key the analyzer stores (${sphereKeys.length}: ${sphereKeys.join(", ")}) is one the Income Truth page prints as a SENTENCE, never raw (SPHERE_DIAGNOSTIC_KEYS) — derived from the driven analysis, so a new key cannot slip out as a bare number`, sphereKeys.length >= 5 && sphereKeys.includes("sphere_referral_dollars") && sphereKeys.every((k) => listed.includes(k)), { sphereKeys, listed })
  check("…POSITIVE CONTROL: a key the list does not hold is caught", listed.length > 0 && !["sphere_referral_dollars", "sphere_new_key"].every((k) => listed.includes(k)))

  // ── 3. THE SESSION SEAT, DRIVEN through both reads ──
  const ACT = await tryLoad("app/actions/lifetime-npv.ts")
  const snapRow = (agent: string, brokerage: string, w90: number, sphere: number, at: string) => ({ id: randomUUID(), agent_id: agent, brokerage_id: brokerage, computed_at: at, weighted_30: 1000, weighted_60: 2000, weighted_90: w90, raw_30: 0, raw_60: 0, raw_90: 0, sphere_referral_expected: sphere, low_band_pct: 25, high_band_pct: 15, deal_count: 2, active_listing_count: 1, by_stage: [], weighted_90_delta: null, previous_snapshot_id: null })
  // The client also answers auth.getUser() (a signed-in user), so a read that still asks the CLIENT who is signed in — and takes
  // the agent from its caller — runs here too, and RED AT BASE shows what it returns rather than a missing method.
  const withAuth = (db: any) => { db.auth = { getUser: async () => ({ data: { user: { id: F4B_AGENT_USER } }, error: null }) }; return db }
  const forecastWorld = (ledgerRows: any[] = f4Ledger(), refuse?: Record<string, string>) => withAuth(memSupabase({
    income_forecast_snapshots: [
      snapRow(F3_AGENT, SESSION_B, 9000, 331, "2026-12-01T00:00:00.000Z"),
      snapRow(F3_OTHER_AGENT, SESSION_B, 50000, 1233, "2026-12-03T00:00:00.000Z"),
      snapRow(F3_AGENT, F3_OTHER_B, 70000, 1726, "2026-12-04T00:00:00.000Z"),
    ],
    lifetime_customer_npv_scores: ledgerRows,
    contacts: [],
  }, { uuidIds: true, ...(refuse ? { refuse } : {}) }) as any)
  const forecast = async (ctx: any, db: any): Promise<any> => typeof ACT.getAgentIncomeForecast !== "function" ? { __threw: "absent" } : f4bSeated(ctx, db, () => (ACT.getAgentIncomeForecast as any)({ agentId: F3_OTHER_AGENT }))
  const fOwn = await forecast(f4bCtx(F3_AGENT), forecastWorld())
  check("3 · getAgentIncomeForecast (driven) answers for the SESSION's seat, whatever id a caller passes (it was handed { agentId: <another agent> } here): this agent's own snapshot in this tenant — pipeline $9,000 + sphere $331 = $9,331, with the sphere's basis and the survivor's left-out sentence", ok(fOwn) && fOwn.success === true && fOwn.data?.agentId === F3_AGENT && fOwn.data?.brokerageId === SESSION_B && fOwn.data?.weighted90 === 9000 && fOwn.data?.sphereReferralExpected === 331 && fOwn.data?.totalForecast90 === 9331 && fOwn.data?.totalIncludesSphere === true && fOwn.data?.sphereBasisNote === own331 && fOwn.data?.sphereNote === F4_LEFT(3), ok(fOwn) ? fOwn.data ?? fOwn : fOwn)
  const fOther = await forecast(f4bCtx(F3_OTHER_AGENT), forecastWorld()), fTen = await forecast(f4bCtx(F3_AGENT, F3_OTHER_B), forecastWorld())
  check("…POSITIVE CONTROL: seated as the other agent, the same call answers with THEIR snapshot ($50,000 + $1,233, based on their 5 closed deals); seated in the other tenant, with that tenant's — so the answer above is the seat, not the fixture", ok(fOther) && fOther.data?.agentId === F3_OTHER_AGENT && fOther.data?.totalForecast90 === 51233 && fOther.data?.sphereBasisNote === F4B_BASIS(1233, 1, "5") && ok(fTen) && fTen.data?.brokerageId === F3_OTHER_B && fTen.data?.weighted90 === 70000, { other: ok(fOther) ? fOther.data : fOther, tenant: ok(fTen) ? fTen.data?.weighted90 : fTen })
  const fNoBasis = await forecast(f4bCtx(F3_AGENT), forecastWorld(f4Ledger().filter((r: any) => r.contact_id !== F4C.a)))
  const fRefused = await forecast(f4bCtx(F3_AGENT), forecastWorld(f4Ledger(), { lifetime_customer_npv_scores: "permission denied for table lifetime_customer_npv_scores" }))
  check("…FAIL CLOSED: with no contact valued from the agent's own commissions left in the ledger, the stored $331 has no basis — it is not shown and the headline is the PIPELINE ONLY ($9,000, totalIncludesSphere false, no basis sentence); a refused ledger read the same, with the could-not-be-read sentence", ok(fNoBasis) && fNoBasis.data?.sphereReferralExpected === 0 && fNoBasis.data?.totalForecast90 === 9000 && fNoBasis.data?.totalIncludesSphere === false && fNoBasis.data?.sphereBasisNote === null && fNoBasis.data?.sphereNote === F4_LEFT(3) && ok(fRefused) && fRefused.data?.totalForecast90 === 9000 && fRefused.data?.totalIncludesSphere === false && fRefused.data?.sphereNote === F4B_UNREADABLE, { noBasis: ok(fNoBasis) ? fNoBasis.data : fNoBasis, refused: ok(fRefused) ? fRefused.data : fRefused })
  const fAnon = await forecast(null, forecastWorld()), fNoSeat = await forecast(f4bCtx(null), forecastWorld()), fNoTenant = await forecast(f4bCtx(F3_AGENT, null), forecastWorld())
  check("…no session → Unauthorized; a session with no agent seat, or no tenant → no forecast (null), never another agent's", ok(fAnon) && fAnon.success === false && fAnon.error === "Unauthorized" && ok(fNoSeat) && fNoSeat.success === true && fNoSeat.data === null && ok(fNoTenant) && fNoTenant.data === null, { fAnon, fNoSeat, fNoTenant })

  const ranked = async (ctx: any, db: any): Promise<any> => typeof ACT.getAgentLifetimeNpvRanked !== "function" ? { __threw: "absent" } : f4bSeated(ctx, db, () => (ACT.getAgentLifetimeNpvRanked as any)({ agentId: F3_OTHER_AGENT, limit: 100 }))
  const contactsOf = (r: any) => ok(r) && Array.isArray(r.rows) ? r.rows.map((x: any) => x.contactId).sort() : r
  const rOwn = await ranked(f4bCtx(F3_AGENT), forecastWorld())
  const ownIds = [F4C.a, F4C.b, F4C.c, F4C.f].sort()
  check("getAgentLifetimeNpvRanked (driven) answers for the SESSION's seat in its tenant — although this table's RLS admits the whole tenant and the caller passed { agentId: <another agent> }: this agent's 4 current contacts, the priced one at $13,440 'based on your 3 closed deals', never the other agent's or the other tenant's", ok(rOwn) && rOwn.success === true && JSON.stringify(contactsOf(rOwn)) === JSON.stringify(ownIds) && rOwn.rows.find((x: any) => x.contactId === F4C.a)?.npvDollars === 13440 && rOwn.rows.find((x: any) => x.contactId === F4C.a)?.npvNote === "based on your 3 closed deals", contactsOf(rOwn))
  const rOther = await ranked(f4bCtx(F3_OTHER_AGENT), forecastWorld()), rLoose = await ranked(f4bCtx(F3_AGENT), withAuth(f4bLoose({ lifetime_customer_npv_scores: f4Ledger(), contacts: [] })))
  check("…POSITIVE CONTROL: seated as the other agent, the same call answers with THEIR one contact ($50,000) — the seat decides; and a WIDENED client still yields only this agent's 4 (the rows are re-checked)", ok(rOther) && JSON.stringify(contactsOf(rOther)) === JSON.stringify([F4C.d]) && rOther.rows[0]?.npvDollars === 50000 && JSON.stringify(contactsOf(rLoose)) === JSON.stringify(ownIds), { other: contactsOf(rOther), loose: contactsOf(rLoose) })
  const rAnon = await ranked(null, forecastWorld()), rNoSeat = await ranked(f4bCtx(null), forecastWorld())
  check("…no session → Unauthorized; no agent seat → an honest empty list", ok(rAnon) && rAnon.success === false && rAnon.error === "Unauthorized" && ok(rNoSeat) && rNoSeat.success === true && Array.isArray(rNoSeat.rows) && rNoSeat.rows.length === 0, { rAnon, rNoSeat })

  // ── 2. the spoken week-in-review says the basis too, after the left-out sentence (which stays right after the projection) ──
  const WIR = await tryLoad("lib/kernel/week-in-review.ts")
  const script = typeof WIR.composeWeekInReviewScript === "function"
    ? attempt(() => WIR.composeWeekInReviewScript({ firstName: "Ana", ytdGciCents: 12000000, annualGoalCents: 20000000, projectedYearEndCents: 12274965, gapToGoalCents: 7725035, weighted30Cents: null, projectionNote: F4_LEFT(3), projectionBasis: own331, actions: [] }))
    : { __threw: "absent" }
  const pace = "On the current pace you'd finish near $122,750 — about $77,250 short, so this week matters."
  check("week-in-review (spoken): the basis of the sphere dollars is SAID — after the left-out sentence, which stays right after the projection it qualifies", typeof script === "string" && script.includes(own331) && script.indexOf(F4_LEFT(3)) > script.indexOf(pace) && script.indexOf(own331) > script.indexOf(F4_LEFT(3)), script)

  // ── the surfaces (stripped source) ──
  const SURF4B: Array<[string, RegExp[], RegExp[]]> = [
    ["app/actions/lifetime-npv.ts", [/getAgentLifetimeNpvRanked\(params\?:/, /getAgentIncomeForecast\(\)\s*:/, /await getAgentContext\(\)[\s\S]*await getAgentContext\(\)/, /sphereBasisNote\(\{/, /\.eq\("brokerage_id",\s*seat\.brokerageId\)/], [/params\.agentId[\s\S]*export async function rescanLifetimeNpvForecastAction/, /\.eq\("agent_id",\s*params\./]],
    ["app/dashboard/agent/components/income-forecast-card.tsx", [/data\.sphereBasisNote/, /data\.totalIncludesSphere\s*\?/], [/from your Lifetime Customer NPV scores/]],
    ["app/dashboard/income-truth/page.tsx", [/projectionBasisFromDiagnostics\(\s*s\.diagnostics\s*\)/, /!SPHERE_DIAGNOSTIC_KEYS\.includes\(k\)/, /projectionBasis\s*\?\s*"incl\. sphere referrals"\s*:\s*"pipeline only"/], [/Object\.entries\(s\.diagnostics\)\.map\(/, /Next 180 days \(incl\. sphere\)/]],
    ["app/api/cron/weekly-income-digest/route.ts", [/projectionBasisNote:\s*g\.projection_basis_note/, /params\.projectionBasisNote\s*\?\s*"incl\. sphere referrals"\s*:\s*"pipeline only"/], [/<strong>180d \(incl\. sphere\):<\/strong>/]],
    ["app/api/agent-assistant/tool-call/route.ts", [/projectionBasisFromDiagnostics\(\s*s\.diagnostics\s*\)/, /projection_basis_note:\s*projectionBasis\b/, /\$\{projectionBasis\s*\?/], []],
    ["lib/kernel/week-in-review.ts", [/projectionBasis:\s*projectionBasisFromDiagnostics\(/], []],
    ["app/actions/income-engine.ts", [/projection_basis_note:\s*gap\.projection_basis_note/], []],
    ["lib/income-forecast/forecaster.ts", [/sphereBasisNote:\s*sphere\.basisNote/], []],
    ["app/dashboard/agent/page.tsx", [/getAgentIncomeForecast\(\)/], [/getAgentIncomeForecast\(\s*\{/]],
    ["app/lifetime-customers/page.tsx", [/getAgentLifetimeNpvRanked\(\{\s*limit:\s*100\s*\}\)/], [/getAgentLifetimeNpvRanked\(\s*\{[^}]*\bagentId\b/]],
  ]
  for (const [f, must, mustNot] of SURF4B) {
    const c = code(f)
    check(`${f} (stripped source: ${must.length} required${mustNot.length ? `, ${mustNot.length} retired gone` : ""})`, c.length > 0 && must.every((re) => re.test(c)) && mustNot.every((re) => !re.test(c)), { missing: must.filter((re) => !re.test(c)).map(String), stillThere: mustNot.filter((re) => re.test(c)).map(String) })
  }
  check("…POSITIVE CONTROL: the surface finder misses the retired call named only in a comment, and sees it in live code", !/getAgentIncomeForecast\(\s*\{/.test(stripComments("// getAgentIncomeForecast({ agentId: user.id })\ngetAgentIncomeForecast()\n")) && /getAgentIncomeForecast\(\s*\{/.test(stripComments("getAgentIncomeForecast({ agentId: user.id })\n")) && /Object\.entries\(s\.diagnostics\)\.map\(/.test(stripComments("{Object.entries(s.diagnostics).map(([k, v]) => k)}\n")))
}

main().catch((e) => { console.error(e); console.log(`${passed} passed, ${failed + 1} failed`); console.log("WAVE159_C_FAIL"); process.exit(1) })
