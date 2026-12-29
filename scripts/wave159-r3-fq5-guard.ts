#!/usr/bin/env tsx
/**
 * scripts/wave159-r3-fq5-guard.ts (npm run test:wave159-r3-fq5) — WAVE 159 · ROUND QZ · FIX LANE R3-FQ5 (resumes snapshot FQ5).
 *
 * The owner's bar is 22/25 per screen with no dimension below 4. This guard holds the CORRECTNESS fixes on the five screens of
 * score-S4 this lane owns — financials, compliance, coordinator, users-settings, assignment-rules — by driving the product's
 * own modules and components (react-dom/server), and reads source only where the fix is wiring (which fold a widget reads).
 *
 *   A. FINANCIALS — one ledger. The brokerage books page printed four answers to one question (KPI tiles and trend from the
 *      nightly summary, office table and Margin by Source from commission_splits, the action list from the active-agent count,
 *      the ledger card from the ledger): "Company dollar $0" beside "$47,051", "On Track" over a "high" action, "-—" for an
 *      empty expense, a cron name and a table name on screen, a forecast tooltip "Actual / Actual" and a "Nov 26" tick.
 *   B. COMPLIANCE — "nobody checked" never renders as fine: with nothing reviewed, no 100/100 "Low Risk", no "Stable", no Export.
 *   C. COORDINATOR — the sidebar's count and the home read the SAME assignment scope; the gate title is the page's h1; the
 *      admin path names the screen and button that hold the fix.
 *   D. USERS-SETTINGS — a person's name and the words after it are one string (no "Lena Brandtcan't" / "officerso").
 *   E. ASSIGNMENT RULES — the empty state's step list is derived from the steps in force; the preview names the agent through
 *      the engine's own read-only default-method resolver and prints no code token.
 *
 * Red at base:  W159R3FQ5_ROOT=<base-qz3 tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx --conditions=react-server scripts/wave159-r3-fq5-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-r3-fq5-guard.ts
 * Last lines:   N passed, M failed · WAVE159_R3_FQ5_PASS | WAVE159_R3_FQ5_FAIL · BLIND SPOTS
 * Writes nothing.
 */
// A viewer west of Greenwich — the zone in which `new Date("2026-12")` reads as November (A8). Set before any Date is made.
process.env.TZ = "America/Los_Angeles"
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159R3FQ5_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** comments removed, strings kept — for scans that read the words a screen prints. */
const code = (f: string) => stripComments(raw(f))
/** comments AND string contents blanked — for scans that look for code tokens only. */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))

// ── seams: modules load from ROOT; Next-only specifiers and server actions are stubbed (nothing is called) ────────────────
const G = globalThis as any
G.__R3 = { React: null as any }
const S = "globalThis.__R3"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }",
}
function actionStub(file: string | URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "guard stub" })`).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string): string => {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : realUrl(spec.slice(2))
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/\s+/g, " ").trim()

// ── a two-closing ledger in December 2026 (cents): $100,000 + $56,837 GCI, 30% to the brokerage, every share paid ───────────
const kinds = (brokerage: number, agent: number) => ({ agent, brokerage, team_member: 0, referral: 0, residual: 0, royalty: 0, fee: 0 })
const share = (kind: string, agentId: string | null, cents: number, paid = true) => ({ kind, agentId, teamId: null, sourceOfFunds: null, entryCents: cents, correctionCents: 0, netCents: cents, paidCents: paid ? cents : 0, status: paid ? "paid" : "pending", capStatus: null, refs: [] })
function txn(id: string, agentId: string, gross: number, paid = true) {
  const b = Math.round(gross * 0.3), a = gross - b
  return { transactionId: id, brokerageId: "b1", agentId, closeDate: "2026-12-05", grossCents: gross, grossSource: "commission_calculations", shares: [share("brokerage", null, b), share("agent", agentId, a, paid)], byKind: kinds(b, a), conservation: { ok: true, deltaCents: 0 } }
}
function graphOf(txns: any[]) {
  const sum = (f: (t: any) => number) => txns.reduce((s, t) => s + f(t), 0)
  const roll = (key: string) => ({ key, transactions: txns.length, grossCents: sum((t) => t.grossCents), brokerageShareCents: sum((t) => t.byKind.brokerage), agentShareCents: sum((t) => t.byKind.agent), teamShareCents: 0, referralShareCents: 0, residualShareCents: 0, royaltyShareCents: 0, feeShareCents: 0, adjustmentCents: 0, reversalCents: 0, paidCents: 0, unpaidCents: 0, companyObligationCents: 0, tenantCostCents: 0, platformCoveredCostCents: 0, contributionMarginCents: 0, conservationFailures: 0, residualFindings: 0, evidenceRows: 0 })
  return { measured: true, transactions: txns, brokerage: roll("brokerage"), byPeriod: [roll("2026-12")] }
}
const NOW = new Date("2026-12-16T18:00:00Z")

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__R3.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  // ═══ A. FINANCIALS ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · Financials: every commission figure on the brokerage books page is a fold of ONE ledger")
  const BB = await load("lib/finance/brokerage-books-figures.ts")
  const PAGE_F = "app/dashboard/financials/brokerage/page.tsx"
  const fp = code(PAGE_F), ft = tokens(PAGE_F)
  // Every check below runs on its own: a fold the base tree lacks is red BY NAME (never one "absent" line hiding the rest), and
  // the page-wiring checks run whatever the module's state.
  const BBOK = !!(fn(BB, "brokerageBooksFigures") && fn(BB, "ledgerProductionByOffice") && fn(BB, "bannerFromActions") && fn(BB, "brokerageBooksActions"))
  const viaBB = (name: string, run: () => [boolean, unknown?]) => {
    if (!BBOK) return check(name, false, absent(BB.__err ?? "lib/finance/brokerage-books-figures.ts"))
    try { const [ok, detail] = run(); check(name, ok, detail) } catch (e) { check(name, false, `THREW ${String((e as Error)?.message ?? e).slice(0, 200)}`) }
  }
  const graph = graphOf([txn("t1", "ag1", 10_000_000), txn("t2", "ag2", 5_683_700)])
  const offices = new Map([["loc-h", "Harbor Office"], ["loc-c", "Cedar Hills Office"]])
  viaBB("A1 NEGATIVE the figures fold the ledger: GCI $156,837, company dollar $47,051.10, a 30.0% share (never a 0.0% beside a non-zero GCI)", () => {
    const f = BB.brokerageBooksFigures(graph, NOW)
    return [f.gciYtd === 156837 && Math.abs(f.companyDollarYtd - 47051.1) < 0.01 && f.companyDollarSharePct === 30 && f.gciMtd === 156837 && f.months.length === 12 && f.monthsWithClosings === 1, f]
  })
  viaBB("A2 NEGATIVE production by office reads the SAME ledger: offices sum to the page's company dollar, and an unstamped closing is placed by its agent's current office (not 7/7 \"No office assigned\")", () => {
    const f = BB.brokerageBooksFigures(graph, NOW)
    const rows = BB.ledgerProductionByOffice({ transactions: graph.transactions, stampedOffice: new Map(), currentOffice: new Map([["ag1", "loc-h"], ["ag2", "loc-c"]]), officeNames: offices })
    const officeCompany = rows.reduce((s: number, r: any) => s + r.companyDollar, 0)
    return [rows.length === 2 && Math.abs(officeCompany - f.companyDollarYtd) < 0.01 && rows.every((r: any) => r.locationId && r.placedByCurrentOffice === 1 && r.companyDollar > 0) && rows[0].name === "Harbor Office", rows]
  })
  viaBB("A2 POSITIVE CONTROL the office stamped at close wins over the current office (m427), and an agent with no office at all still lands in \"No office assigned\" — the finder still sees the bucket", () => {
    const stray = BB.ledgerProductionByOffice({ transactions: graph.transactions, stampedOffice: new Map([["t1|ag1", "loc-c"]]), currentOffice: new Map([["ag1", "loc-h"]]), officeNames: offices })
    return [stray.some((r: any) => r.locationId === "loc-c" && r.placedByCurrentOffice === 0) && stray.some((r: any) => r.locationId === null && r.name === "No office assigned"), stray]
  })
  check("A2 NEGATIVE ONE SOURCE the page's office table, Margin by Source and the action list read the ledger folds; the commission_splits rollup (pnl.byOffice) no longer feeds a widget",
    /officeProduction\s*=\s*ledgerProductionByOffice\(/.test(ft) && /<ProductionByOffice\s+rows=\{officeProduction\}/.test(ft) && /bySource=\{\(officeProduction\s*\?\?\s*\[\]\)\.map\(/.test(ft)
      && !/pnl\.byOffice/.test(ft) && /brokerageBooksFigures\(ledger,/.test(ft) && /brokerageBooksActions\(\{/.test(ft))
  check("A2 POSITIVE CONTROL the wiring finder flags the base page's office table (pnl.byOffice.map)", /pnl\.byOffice/.test(blankStrings(stripComments("const bySource = pnl.byOffice.map((o) => ({ source: o.name }))"))))

  const STRIP = await load("app/dashboard/financials/components/os/financial-command-strip.tsx")
  const high = { id: "x", title: "Net margin is under 15% this month", description: "4.1% of December's GCI is left", priority: "high", type: "budget" }
  viaBB("A3 NEGATIVE the banner FOLLOWS the action list: one high action → \"1 high-priority item\" linking to the list, never \"Financials On Track\"", () => {
    const banner = BB.bannerFromActions([high, { ...high, id: "y", priority: "medium", title: "Log December's operating expenses" }])
    const withHigh = visible(render(h(STRIP.FinancialCommandStrip, { priority: banner, periodSummary: { mtdRevenue: 47051, pendingCommissions: 0 }, role: "broker" })))
    return [banner?.title === "1 high-priority item" && banner?.ctaHref === "#financial-actions" && /1 high-priority item/.test(withHigh) && !/Financials On Track/.test(withHigh), withHigh]
  })
  if (fn(STRIP, "FinancialCommandStrip")) {
    const quiet = visible(render(h(STRIP.FinancialCommandStrip, { priority: null, role: "broker" })))
    check("A3 POSITIVE CONTROL no priority renders \"Financials On Track\" — the finder sees the phrase", /Financials On Track/.test(quiet), quiet)
  } else check("A3 the financial command strip loads", false, STRIP.__err)
  viaBB("A3 POSITIVE an empty action list (and only that) is the strip's \"On Track\" (bannerFromActions([]) is null)", () => [BB.bannerFromActions([]) === null])
  // Wave 159 round QZ pass 6 (lane TC): the pin moved from the literal one-argument call to the rule it stood for — the banner is
  // bannerFromActions over the SAME brokerActions. The second argument is where "See it" lands, and it may only come from
  // booksActionsLayout(brokerActions) (one action → that action's own href, so the banner and the list never hold the same item).
  const bannerAnchorOk = /bannerFromActions\(brokerActions\)/.test(ft) || /const booksLayout\s*=\s*booksActionsLayout\(brokerActions\)/.test(ft)
  check("A3 NEGATIVE the page's banner is bannerFromActions(brokerActions), and the strip's period figures are the ledger's",
    /brokerPriority[^=]*=\s*bannerFromActions\(brokerActions(?:,\s*booksLayout\.anchor)?\)/.test(ft) && bannerAnchorOk && /priority=\{brokerPriority\}/.test(ft) && /pendingCommissions:\s*figures\.owedToAgents/.test(ft))

  viaBB("A4 NEGATIVE \"pending payouts\" is what the ledger still owes: all paid → no payout action; one unpaid share → \"1 agent owed $70,000\" (never the active-agent count)", () => {
    const acts0 = BB.brokerageBooksActions({ figures: BB.brokerageBooksFigures(graph, NOW), capExposure: null, expensesLoggedThisMonth: 0 })
    const owedGraph = graphOf([txn("t1", "ag1", 10_000_000, false), txn("t2", "ag2", 5_683_700)])
    const acts1 = BB.brokerageBooksActions({ figures: BB.brokerageBooksFigures(owedGraph, NOW), capExposure: null, expensesLoggedThisMonth: 0 })
    const owed = acts1.find((a: any) => a.id === "agents-owed")
    return [!acts0.some((a: any) => /payout|owed/i.test(`${a.title} ${a.description}`)) && owed?.description === "1 agent owed $70,000", { acts0, acts1 }]
  })

  viaBB("A5 NEGATIVE an expense cell is \"Not logged\" (none), \"$0\" (a logged zero) or \"-$1,200\" — never \"-—\" or \"-$0\"",
    () => [BB.expenseCell(null).text === "Not logged" && BB.expenseCell(0).text === "$0" && BB.expenseCell(1200).text === "-$1,200"])
  const MINUS_DASH = /-\{formatCurrency\(/
  check("A5 POSITIVE CONTROL the finder flags the base line item `-{formatCurrency(latestPL?.operating_expenses)}`", MINUS_DASH.test("<span>-{formatCurrency(latestPL?.operating_expenses)}</span>"))
  check("A5 NEGATIVE the P&L line items render through expenseCell and the page has no `-{formatCurrency(` left", !MINUS_DASH.test(fp) && /expenseCell\(e\.value\)/.test(ft))

  viaBB("A6 NEGATIVE with TZ west of Greenwich, \"2026-12\" ticks as \"Dec 26\" (monthTick)", () => [BB.monthTick("2026-12") === "Dec 26", BB.monthTick("2026-12")])
  check("A6 POSITIVE CONTROL the base parse reproduces the defect here: new Date(\"2026-12\") reads \"Nov 26\"",
    new Date("2026-12").toLocaleDateString("en-US", { month: "short", year: "2-digit" }) === "Nov 26")
  const fc = code("app/dashboard/financials/brokerage/forecast-chart.tsx")
  const ACTUAL_ACTUAL = /name\s*===\s*"projected"\s*\?\s*"Projected"\s*:\s*"Actual"/
  check("A6 POSITIVE CONTROL the finder flags the base tooltip (name === \"projected\" ? \"Projected\" : \"Actual\")", ACTUAL_ACTUAL.test(`name === "projected" ? "Projected" : "Actual",`))
  check("A6 NEGATIVE the forecast's two series are \"Projected\" and \"Closed\" and the tooltip prints each series' own name (the base test against \"projected\" never matched, so both read \"Actual\")",
    /name="Projected"/.test(fc) && /name="Closed"/.test(fc) && !ACTUAL_ACTUAL.test(fc) && /monthTick\(item\.forecast_month\)/.test(fc))
  viaBB("A7 NEGATIVE an undated deal is counted apart in the forecast, never guessed into a month (one month with a value → no chart)", () => {
    const fcast = BB.sixMonthForecast({ figures: { monthKey: "2026-12", gciMtd: 156837 }, pipeline: [{ estimatedCommission: 10000, winProbability: 0.5, expectedCloseDate: null }] })
    return [fcast?.monthsWithValue === 1 && fcast?.undatedDeals === 1, fcast]
  })
  check("A7 NEGATIVE a chart with fewer than two points is a sentence: the trend and the forecast are drawn only from two points up",
    /figures\.monthsWithClosings\s*>=\s*2\s*\?/.test(ft) && /forecast\.monthsWithValue\s*>=\s*2\s*\?/.test(ft))

  // A8 — no internal identifier on the owner's screen.
  const CAPTION = /from agent_cap_tracking|agent_cap_tracking\s*—|brokerage-pl-rollup cron/
  check("A8 POSITIVE CONTROL the finder flags the base captions (\"…from agent_cap_tracking — the ledger…\", \"Run the nightly brokerage-pl-rollup cron\")",
    CAPTION.test("Where each agent stands, from agent_cap_tracking — the ledger the payout engine applies") && CAPTION.test("Run the nightly brokerage-pl-rollup cron to populate."))
  check("A8 NEGATIVE the books page prints no table or cron name (the cap caption, the agent P&L sentence)", fp.length > 0 && !CAPTION.test(fp) && !CAPTION.test(code("app/dashboard/financials/brokerage/agent-pl-table.tsx")))
  const APL = await load("app/dashboard/financials/brokerage/agent-pl-table.tsx")
  if (fn(APL, "AgentPLTable")) {
    const t = visible(render(h(APL.AgentPLTable, { rows: [], monthYear: "2026-12" })))
    // PIN MOVED (wave 159 round QZ, lane XD): the empty card now carries a title like every card on the page ("Agent P&L —
    // December"), and its sentence says what fills in and when. The rule is unchanged: the month in words, when it appears
    // ("after tonight's update"), in the owner's words — no cron or table name (CAPTION, above), no "2026-12" key.
    check("A8 NEGATIVE the empty agent P&L says when it appears, in the owner's words (\"Agent P&L — December … after tonight's update.\")",
      /^Agent P&L — December\b/.test(t) && /appear[s]? here after tonight's update\.$/.test(t) && !CAPTION.test(t) && !/2026-12/.test(t), t)
  } else check("A8 the agent P&L table loads", false, APL.__err)
  check("A8 a refused ledger read is said in words; the table names go to the server log, not the screen", /refusedReads\.length > 0 && \(/.test(fp) && !/\[\.\.\.graph\.warnings,\s*\.\.\.rec\.warnings\]\)\.join\(" · "\)\}/.test(fp))

  // ═══ B. COMPLIANCE ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · Compliance: \"nobody checked\" never renders as \"checked and fine\"")
  const RC = await load("lib/compliance/compliance-flag-policy.ts") // review coverage was folded here from lib/compliance/review-coverage.ts (wave 159 round QZ)
  if (fn(RC, "complianceWindowReviewed")) {
    const z = { communicationsReviewed: 0, conversationsAnalyzed: 0, flagsRaised: 0, contentPending: 0 }
    check("B1 NEGATIVE zero of everything is an UNMEASURED window; one review, one flag or one pending item makes it measured",
      RC.complianceWindowReviewed(z) === false && RC.complianceWindowReviewed({ ...z, communicationsReviewed: 1 }) && RC.complianceWindowReviewed({ ...z, flagsRaised: 1 }) && RC.complianceWindowReviewed({ ...z, contentPending: 1 }))
  } else check("B1 NEGATIVE zero of everything is an UNMEASURED window (one rule decides it for every surface)", false, absent(RC.__err ?? "complianceWindowReviewed"))
  const RADAR = await load("app/dashboard/compliance/components/os/compliance-risk-radar.tsx")
  if (fn(RADAR, "ComplianceRiskRadar")) {
    const zeros = { flaggedFiles: 0, openExceptions: 0, missingDisclosures: 0, criticalPressure: 0, reviewBacklog: 0, complianceRate: null }
    const unmeasured = visible(render(h(RADAR.ComplianceRiskRadar, { ...zeros, measured: false })))
    check("B2 NEGATIVE with nothing checked the radar reads \"Not measured\" — no green \"Stable\", no \"0%\" pressure", /Not measured/.test(unmeasured) && !/Stable/.test(unmeasured) && !/\b0%/.test(unmeasured), unmeasured)
    const measured = visible(render(h(RADAR.ComplianceRiskRadar, { ...zeros, complianceRate: 98 })))
    check("B2 POSITIVE CONTROL a measured, quiet window still reads \"Stable\" — the finder sees the word", /Stable/.test(measured), measured)
  } else check("B2 the risk radar loads", false, RADAR.__err)
  const POL = await load("app/dashboard/compliance/components/os/policy-reporting-panel.tsx")
  if (fn(POL, "PolicyReportingPanel")) {
    const props = { complianceRate: null, totalViolations: 0, criticalViolations: 0, totalCommunications: 0 }
    const off = render(h(POL.PolicyReportingPanel, { ...props, measured: false }))
    const exportBtn = (html: string) => (html.match(/<button[^>]*>(?:(?!<\/button>)[\s\S])*Export(?:(?!<\/button>)[\s\S])*<\/button>/) ?? [""])[0]
    check("B3 NEGATIVE an unmeasured report offers no Export (disabled) and says \"Nothing to export yet\"", /\bdisabled=""/.test(exportBtn(off)) && /Nothing to export yet/.test(visible(off)), exportBtn(off))
    const on = render(h(POL.PolicyReportingPanel, { ...props, complianceRate: 97, totalCommunications: 40, measured: true }))
    check("B3 POSITIVE CONTROL a measured report's Export is enabled — the finder reads the button", exportBtn(on).length > 0 && !/\bdisabled=""/.test(exportBtn(on)), exportBtn(on))
  } else check("B3 the policy and reporting panel loads", false, POL.__err)
  const PAGE_C = "app/dashboard/compliance/page.tsx", ct = tokens(PAGE_C)
  check("B4 NEGATIVE the page asks the ONE rule, and the 100/100 score card, the radar and the report all follow it (score card only when the window was reviewed)",
    /windowReviewed\s*=\s*complianceWindowReviewed\(/.test(ct) && /riskScore\s*&&\s*windowReviewed\s*&&/.test(ct) && /riskScore\s*&&\s*!windowReviewed\s*&&/.test(ct)
      && /<ComplianceRiskRadar\s+measured=\{windowReviewed/.test(ct) && /<PolicyReportingPanel\s+measured=\{windowReviewed\}/.test(ct) && /NOTHING_REVIEWED_SENTENCE/.test(ct))
  const CS = await load("app/dashboard/compliance/components/os/compliance-command-strip.tsx")
  if (fn(CS, "ComplianceCommandStrip")) {
    // Wave 159 round QZ (lane SC): the pin moved from "Open the review queue" (#pending — an empty queue beside "Nothing is waiting
    // on you") to "Check content now" (#ai-compliance-review — the first check). The rule is unchanged: the step is the primary button.
    const anchor = (html: string) => (html.match(/<a[^>]*href="#ai-compliance-review"[^>]*>/) ?? [""])[0]
    const un = render(h(CS.ComplianceCommandStrip, { pendingApprovalsCount: 0, criticalViolations: 0, complianceRate: null, totalCommunications: 0, blockingIssues: 0 }))
    check("B5 NEGATIVE with nothing reviewed the strip's next step (\"Check content now\") is the primary button, not an outline", /Check content now/.test(visible(un)) && /bg-primary/.test(anchor(un)) && !/bg-background/.test(anchor(un)), anchor(un))
  } else check("B5 the compliance command strip loads", false, CS.__err)
  const NAV = await load("app/config/navigation-config.ts")
  const navLabel = NAV?.NAVIGATION_BY_ROLE?.compliance_officer?.sidebarItems?.find((i: any) => i.id === "dashboard")?.label ?? null
  const cp = code(PAGE_C)
  const h1 = cp.includes("<h1") ? cp.slice(cp.indexOf("<h1"), cp.indexOf("</h1>")).replace(/<[^>]*>/g, " ").replace(/\{[^}]*\}/g, " ").replace(/\s+/g, " ").trim() : null
  check("B6 NEGATIVE the compliance h1 says what the header bar says (the officer's menu label, read from the menu — not pinned here)", !!navLabel && h1 === navLabel, { navLabel, h1 })

  // B7 / A9 — no enum token on screen: a stored key printed straight into JSX (`{e.actor_role}` → "broker_admin").
  const RAW_KEY = /\{\s*[a-z]\.(severity|actor_role|content_type|entity_type|category)\s*(?:(?:\?\?|\|\|)\s*"[^"]*"\s*)?\}/g
  const rawKeys = (s: string) => [...s.matchAll(RAW_KEY)].map((m) => m[0])
  check("B7 POSITIVE CONTROL the finder flags the base renders ({e.severity}, {e.actor_role}, {f.content_type}, {e.entity_type ?? \"entity\"}, {e.category || \"other\"})",
    rawKeys(`<Badge>{e.severity}</Badge><span>{e.actor_role}</span><span>{f.content_type}</span>{e.entity_type ?? "entity"}<Badge>{e.category || "other"}</Badge>`).length === 5)
  check("B7 NEGATIVE the compliance page prints no stored key raw — a role reads through userTypeLabel, any other key through formatFieldName",
    cp.length > 0 && rawKeys(cp).length === 0 && /userTypeLabel\(e\.actor_role\)/.test(cp) && /formatFieldName\(e\.severity\)/.test(cp) && /formatFieldName\(f\.content_type\)/.test(cp), rawKeys(cp))
  check("A9 NEGATIVE the books page's expense list prints its category as a word (\"Office\"), not the stored key",
    fp.length > 0 && rawKeys(fp).length === 0 && /formatFieldName\(e\.category/.test(fp), rawKeys(fp))

  // ═══ C. COORDINATOR ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · Coordinator: the sidebar count and the home read one assignment scope; the gate is the page's h1")
  const BC = tokens("app/api/dashboard/badge-counts/route.ts")
  const TENANT_WIDE_FOR_TC = /\[\s*"tc"\s*,\s*"broker"\s*,\s*"admin"\s*,\s*"team_lead"\s*\]\.includes\(userType\)/
  check("C1 POSITIVE CONTROL the finder flags the base branch that counted EVERY open deal in the tenant for a coordinator", TENANT_WIDE_FOR_TC.test(`["tc", "broker", "admin", "team_lead"].includes(userType)`))
  const dealsFn = BC.slice(BC.indexOf("const coordinatorDeals"), BC.indexOf("const coordinatorApprovals"))
  check("C1 NEGATIVE a coordinator's \"active deals\" is the deals ASSIGNED to them (resolveAssignedWork — the scope their Deals list and home read), tenant-pinned; a refused read logs and counts nothing",
    !TENANT_WIDE_FOR_TC.test(BC) && /isCoordinator\s*\?\s*coordinatorDeals\(\)/.test(BC) && /resolveAssignedWork\(/.test(dealsFn) && /\.in\(\s*"\s*"\s*,\s*a\.scope\.dealIds\s*\)/.test(dealsFn) && /if\s*\(\s*!a\.ok\s*\)\s*return\s*\{\s*count:\s*0,\s*error:/.test(dealsFn),
    dealsFn.slice(0, 300))
  const CO = "app/dashboard/coordinator/page.tsx", cop = code(CO), cot = tokens(CO)
  check("C2 NEGATIVE the not-set-up gate's title is the page's h1 (the page had no heading at all)", /<h1 className="text-lg font-semibold leading-tight">\s*\{viewerIsAdmin/.test(cop))
  const read = cot.slice(cot.indexOf("async function readAssignedDeals"), cot.indexOf("export default async function"))
  check("C2 NEGATIVE the home lists the deals ASSIGNED to the coordinator (resolveAssignedWork, open statuses, tenant-pinned, a refused read is { ok: false } — never an empty list), each status in the vocabulary's words",
    /resolveAssignedWork\(/.test(read) && /\.in\(\s*"\s*"\s*,\s*\[\.\.\.TRANSACTION_STATUSES_OPEN\]\s*\)/.test(read) && /\.eq\(\s*"\s*"\s*,\s*viewer\.brokerageId\s*\)/.test(read) && /if\s*\(\s*error\s*\)\s*return\s*\{\s*ok:\s*false\s*\}/.test(read)
      && /statusLabel\(\s*"transaction"/.test(cop) && !/\.replace\(\/_\/g/.test(cot), read.slice(0, 200))
  const usersPage = code("app/dashboard/admin/users/page.tsx")
  check("C3 NEGATIVE the admin path the coordinator is told names the screen and button that hold the fix — and that button exists on that screen",
    /on the User Management page, with the "Set up coordinator profile" button beside your name/.test(cop) && !/Settings → Team → Transaction Coordinators/.test(cop)
      && />\s*User Management\s*<\/h1>/.test(usersPage.replace(/<Users[^>]*\/>/g, "")) && />Set up coordinator profile</.test(usersPage))

  // ═══ D. USERS-SETTINGS ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("D · Users-settings: a name and the words after it are one string")
  const RUN_TOGETHER = /\{fullName\(u\)\}\s+can&apos;t|\[missingHelpers\.length - 1\]\}`\s*:\s*missingHelpers\[0\]\}\s+so\b/
  check("D1 POSITIVE CONTROL the finder flags the base JSX (\"{fullName(u)} can&apos;t …\" and \"…missingHelpers[0]} so\")",
    RUN_TOGETHER.test("{fullName(u)} can&apos;t open the coordinator workspace yet") && RUN_TOGETHER.test("`${missingHelpers[missingHelpers.length - 1]}` : missingHelpers[0]} so"))
  // Wave 159 round QZ (lane UF): the words after the name moved to lib/kernel/seat-usage.ts ACCOUNT_SETUP_GAP_WORDS (Business
  // administration says the same blocker in the same words); the name and those words are still ONE template string.
  const gapWords = code("lib/kernel/seat-usage.ts")
  check("D1 NEGATIVE the coordinator-gap banner, the agent-gap banner and the empty tenant's invite line are each one template string",
    !RUN_TOGETHER.test(usersPage) && /`\$\{fullName\(u\)\} \$\{ACCOUNT_SETUP_GAP_WORDS\.coordinator_profile\}\.`/.test(usersPage) && /\} so approvals and closings don't all wait on you\./.test(usersPage)
      && /`\$\{agentGaps\.map\(\(u\) => fullName\(u\)\)\.join\(", "\)\} \$\{ACCOUNT_SETUP_GAP_WORDS\.agent_record\}\./.test(usersPage)
      && /coordinator_profile: "can't open the coordinator workspace yet — the coordinator profile is missing"/.test(gapWords) && /agent_record: "can't own contacts, deals or commissions until an agent record exists"/.test(gapWords))

  // ═══ E. ASSIGNMENT RULES ═════════════════════════════════════════════════════════════════════════════════════════════
  section("E · Assignment rules: the step list is derived; the preview names the agent, read-only, with no code token")
  const RM = await load("lib/lead-assignment/rule-matcher.ts")
  if (fn(RM, "routingStepsInForce") && fn(RM, "stepListWords")) {
    const w = (solo: boolean, n: number) => RM.stepListWords(RM.routingStepsInForce({ soloPlan: solo, activeRuleCount: n }))
    check("E1 NEGATIVE no rules on a brokerage plan → \"steps 1, 4 and 5\" (step 2 is skipped there; step 3 has nothing to run)", w(false, 0) === "steps 1, 4 and 5", w(false, 0))
    check("E1 POSITIVE the derivation follows the plan and the rules (solo → \"steps 1 and 2\"; with rules → \"steps 1, 3, 4 and 5\")", w(true, 0) === "steps 1 and 2" && w(false, 2) === "steps 1, 3, 4 and 5")
  } else check("E1 NEGATIVE no rules on a brokerage plan → \"steps 1, 4 and 5\" (the steps in force are derived)", false, absent(RM.__err ?? "routingStepsInForce"))
  const AR = "app/dashboard/admin/assignment-rules/page.tsx", arp = code(AR), art = tokens(AR)
  check("E1 the empty state's sentence is built from routingStepsInForce, not written by hand", /stepListWords\(routingStepsInForce\(\{\s*soloPlan:/.test(art) && !/steps 1, 2, 4 and 5/.test(arp))
  const TOKEN = /load-balance fallback/
  check("E2 POSITIVE CONTROL the finder flags the base chip (<Badge variant=\"secondary\">load-balance fallback</Badge>)", TOKEN.test(`<Badge variant="secondary">load-balance fallback</Badge>`))
  const act = tokens("app/actions/admin/assignment-rules.ts")
  const prev = act.slice(act.indexOf("export async function previewFallbackAssigneeAction"))
  check("E2 NEGATIVE the preview prints no code token and NAMES who would receive the contact, through the engine's own default-method resolver, gated on the session's admin before the service client",
    !TOKEN.test(arp) && /previewFallbackAssigneeAction\(/.test(art) && prev.length > 0 && /assignByDefaultMethod\(svc,\s*auth\.brokerageId,/.test(prev)
      && prev.indexOf("requireAdmin()") > 0 && prev.indexOf("requireAdmin()") < prev.indexOf("createServiceClient()") && /\.eq\(\s*"\s*"\s*,\s*auth\.brokerageId\s*\)/.test(prev))
  const WRITE = /\.(insert|update|upsert|delete|rpc)\(/
  check("E3 POSITIVE CONTROL the write finder flags `svc.from(\"x\").update({})`", WRITE.test(blankStrings(`svc.from("x").update({})`)))
  const writers = ["lib/lead-assignment/default-assignment.ts", "lib/lead-assignment/capacity-pick.ts", "lib/lead-assignment/routing-profiles.ts"].filter((f) => WRITE.test(tokens(f)))
  check("E3 the resolver the preview asks writes nothing (default-assignment, capacity-pick, routing-profiles hold no insert/update/upsert/delete/rpc)",
    ["lib/lead-assignment/default-assignment.ts", "lib/lead-assignment/capacity-pick.ts", "lib/lead-assignment/routing-profiles.ts"].every((f) => tokens(f).length > 0) && writers.length === 0, writers)

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_R3_FQ5_PASS" : "WAVE159_R3_FQ5_FAIL")
  console.log("BLIND SPOTS: rendered under react-dom/server — no browser, so widths (390/1440), clipping and occlusion are judged by the "
    + "reviewer's re-capture, not here. The brokerage books page and the coordinator home are server pages that need a live database; "
    + "their WIRING is read from comment-stripped source (A2, A3, A5, A7, A8, B4, C1–C3), their FOLDS are driven as functions. The "
    + "preview's named agent needs a session, so E2 proves the action's gate and resolver, not its answer for a real tenant. Shell "
    + "items (header title, scope chip, menu names, Today's focus) are CROSS-LANE, not held here.")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_R3_FQ5_FAIL"); process.exit(1) })
