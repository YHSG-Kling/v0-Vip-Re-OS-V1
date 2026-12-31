#!/usr/bin/env tsx
/**
 * scripts/wave159-xd-guard.ts (npm run test:wave159-xd) — WAVE 159 · ROUND QZ · SCREEN-FIX LANE XD.
 *
 * Holds the fixes for three plans the review scored below the bar (scores-p9: score-F11 financials 20/25 and intelligence 21/25,
 * score-F06 campaigns-ads 21/25). It drives the product's own folds and components (react-dom/server), and reads source only
 * where the fix is layout or wiring.
 *
 *   F. FINANCIALS — the office table adds up to the headline (both are sums of the SAME per-closing integer cents; the rows
 *      had each been rounded to whole dollars on their own, $29,101 + $17,951 = $47,052 under a $47,051 tile); the priority
 *      chip is words, never the stored token "medium"; the banner's link says what it does ("Log expenses"); the empty agent
 *      P&L is a titled card in the month's words; the expense split says "nothing logged" instead of a $0.00 table; the KPI
 *      row is two per row on a phone; "Net profit" never breaks; the caps card no longer stands beside a card three times
 *      its height; the by-office rows say they are GCI; every month on the trend axis is labelled.
 *   I. INTELLIGENCE — the insights card no longer repeats the pattern count (and is not drawn when it has nothing else); the
 *      radar leads with what it measured and says "Client trust" in ONE line when it has none; an owner seat (no agent book)
 *      is told where trust is scored instead of "not enough data yet"; priority in words; the patterns header wraps at 390
 *      and Investigate is a full-width target there.
 *   A. CAMPAIGNS-ADS — the result tiles say what they total and when the last result synced, and which campaigns stopped
 *      syncing; platform and status chips are words ("Facebook", "Draft"); a disconnected card carries its Reconnect link;
 *      the tiles lose their blank band; variation Approve/Reject carry words; the phone tabs fit their half.
 *
 * Run:          npx tsx scripts/wave159-xd-guard.ts
 * Red at base:  W159XD_ROOT=<a git archive of eaed13409, node_modules linked> npx tsx scripts/wave159-xd-guard.ts
 * Last lines:   N passed, M failed · WAVE159_XD_OK | WAVE159_XD_FAIL · BLIND SPOTS
 * Writes nothing; no database, no network, no model (every server action is a stub, fetch throws).
 */
process.env.TZ = "America/New_York"
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159XD_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** comments removed, strings kept — for the words a screen prints (a tombstone is not a call site — CLAUDE.md §2). */
const code = (f: string) => stripComments(raw(f))
/** comments AND string contents blanked — for code tokens only. */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))
const visible = (html: string) => html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim()
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&gt;/g, ">").replace(/&lt;/g, "<")

// ── seams: modules load from ROOT; Next-only specifiers, the database clients and server actions are stubbed ──────────────
const G = globalThis as any
G.__XD = { React: null as any }
const S = "globalThis.__XD"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const REFUSING_DB = `new Proxy({}, { get(){ throw new Error("database refused by the guard") } })`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${REFUSING_DB} }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${REFUSING_DB} } export async function createServerClient(){ return ${REFUSING_DB} }`,
  "@/lib/supabase/client": `export function createClient(){ return ${REFUSING_DB} }`,
  "next/headers": "export async function headers(){ return new Map() } export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){} } }",
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export function unstable_cache(f){ return f }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') } export function notFound(){ throw new Error('notFound') }",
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
globalThis.fetch = (async (u: unknown) => { throw new Error(`network refused by the guard: ${String(u).slice(0, 80)}`) }) as typeof fetch
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const count = (s: string, re: RegExp) => (s.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g")) ?? []).length
/** The body of a top-level function in a source file (from its declaration to the next top-level declaration). */
function fnBody(src: string, name: string): string {
  const at = src.search(new RegExp(`\\n(?:export\\s+)?(?:async\\s+)?function\\s+${name}\\b`))
  if (at < 0) return ""
  const rest = src.slice(at + 1)
  const end = rest.slice(1).search(/\n(?:export\s+)?(?:async\s+)?(?:function|const|interface|type)\s+[A-Za-z]/)
  return end < 0 ? rest : rest.slice(0, end + 1)
}

// ── a two-office ledger whose company-dollar shares carry cents: $29,100.55 + $17,950.55 = $47,051.10 ─────────────────────
const kinds = (brokerage: number, agent: number) => ({ agent, brokerage, team_member: 0, referral: 0, residual: 0, royalty: 0, fee: 0 })
const share = (kind: string, agentId: string | null, cents: number) => ({ kind, agentId, teamId: null, sourceOfFunds: null, entryCents: cents, correctionCents: 0, netCents: cents, paidCents: cents, status: "paid", capStatus: null, refs: [] })
function txn(id: string, agentId: string, gross: number, brokerage: number) {
  const a = gross - brokerage
  return { transactionId: id, brokerageId: "b1", agentId, closeDate: "2026-12-05", grossCents: gross, grossSource: "commission_calculations", shares: [share("brokerage", null, brokerage), share("agent", agentId, a)], byKind: kinds(brokerage, a), conservation: { ok: true, deltaCents: 0 } }
}
function graphOf(txns: any[]) {
  const sum = (f: (t: any) => number) => txns.reduce((s, t) => s + f(t), 0)
  const roll = (key: string) => ({ key, transactions: txns.length, grossCents: sum((t) => t.grossCents), brokerageShareCents: sum((t) => t.byKind.brokerage), agentShareCents: sum((t) => t.byKind.agent), teamShareCents: 0, referralShareCents: 0, residualShareCents: 0, royaltyShareCents: 0, feeShareCents: 0, adjustmentCents: 0, retainedCents: sum((t) => t.byKind.brokerage), paidCents: sum((t) => t.grossCents), unpaidCents: 0 })
  return { measured: true, transactions: txns, brokerage: roll("brokerage"), byPeriod: [roll("2026-12")] }
}
const NOW = new Date("2026-12-16T18:00:00Z")

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__XD.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`root: ${AT_BASE ? `${ROOT} (BASE)` : "this tree"}`)

  // ═══ F. FINANCIALS ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("F · financials: the office table adds up to the headline; priority in words; titled, plain empty states; layout")
  const BB = await load("lib/finance/brokerage-books-figures.ts")
  const PAGE = "app/dashboard/financials/brokerage/page.tsx"
  const pc = code(PAGE), pt = tokens(PAGE)
  {
    const graph = graphOf([txn("t1", "ag1", 9_700_183, 2_910_055), txn("t2", "ag2", 5_983_517, 1_795_055)])
    const offices = new Map([["loc-h", "Harbor Office"], ["loc-c", "Cedar Hills Office"]])
    const figures = fn(BB, "brokerageBooksFigures") ? BB.brokerageBooksFigures(graph, NOW) : null
    const rows = fn(BB, "ledgerProductionByOffice") ? BB.ledgerProductionByOffice({ transactions: graph.transactions, stampedOffice: new Map(), currentOffice: new Map([["ag1", "loc-h"], ["ag2", "loc-c"]]), officeNames: offices }) : null
    const wholeDollarSum = (rows ?? []).reduce((s: number, r: any) => s + Math.round(r.companyDollar), 0)
    check("F1 POSITIVE CONTROL the defect is in this ledger: each office rounded to whole dollars on its own sums to $47,052, one dollar over the tile's $47,051 (the ledger's $47,051.10)",
      !!figures && rows?.length === 2 && wholeDollarSum === 47052 && Math.round(figures.companyDollarYtd) === 47051, { wholeDollarSum, tile: figures?.companyDollarYtd, rows })
    const totals = fn(BB, "ledgerOfficeTotals")
    const t = totals && rows ? totals(rows) : null
    check("F1 NEGATIVE (red at base: no total, rows rounded alone) — the offices' total is the headline to the cent: GCI, company dollar, agent payouts and closings, from the same per-closing cents",
      !!t && !!figures && t.companyDollar === figures.companyDollarYtd && t.gci === figures.gciYtd && t.agentPayouts === figures.agentPayoutsYtd && t.closings === figures.closingsYtd && t.companyDollar === 47051.1,
      t ?? absent("ledgerOfficeTotals"))
    const prod = fnBody(pc, "ProductionByOffice")
    const WHOLE_DOLLAR_CELL = /\{usdFormat\(o\.(?:gci|companyDollar|agentPayouts)\)\}/
    check("F2 POSITIVE CONTROL the finder flags the base cell `{usdFormat(o.companyDollar)}` (a row rounded to whole dollars on its own)", WHOLE_DOLLAR_CELL.test("<td>{usdFormat(o.companyDollar)}</td>"))
    check("F2 NEGATIVE (red at base) — the office table prints cents, carries an \"All offices\" total (mobile list and md+ table) computed by ledgerOfficeTotals, and its agent count is the ledger's distinct agents",
      prod.length > 0 && !WHOLE_DOLLAR_CELL.test(prod) && /ledgerOfficeTotals\(rows/.test(prod) && count(prod, /data-office-total/) === 2 && count(prod, /All offices/) === 2
        && /usd2Grouped\(total\.companyDollar\)/.test(prod) && /<ProductionByOffice\s+rows=\{officeProduction\}\s+agentCount=\{ledgerAgentIds\.length\}/.test(pt),
      { found: prod.length > 0, wholeDollar: WHOLE_DOLLAR_CELL.test(prod), totals: /ledgerOfficeTotals\(rows/.test(prod) })

    // The banner and the priority chip.
    const acts = fn(BB, "brokerageBooksActions") && figures ? BB.brokerageBooksActions({ figures, capExposure: null, expensesLoggedThisMonth: null }) : []
    const logOnly = acts.filter((a: any) => a.id === "log-expenses")
    const banner = fn(BB, "bannerFromActions") && logOnly.length === 1 ? BB.bannerFromActions(logOnly, logOnly[0].href) : null
    check("F3 NEGATIVE (red at base: \"See it\") — a banner that links straight to its one action says what the link does: \"Log expenses\" to #log-expense",
      banner?.ctaLabel === "Log expenses" && banner?.ctaHref === "#log-expense", banner ?? { acts })
    const toList = fn(BB, "bannerFromActions") && logOnly.length === 1 ? BB.bannerFromActions(logOnly) : null
    const two = fn(BB, "bannerFromActions") && logOnly.length === 1 ? BB.bannerFromActions([logOnly[0], { ...logOnly[0], id: "x2" }]) : null
    check("F3 POSITIVE CONTROL a banner that links to the LIST still reads \"See it\" / \"See them\"", toList?.ctaLabel === "See it" && two?.ctaLabel === "See them", { toList, two })

    const PR = await load("lib/kernel/priority-rank.ts")
    const pl = fn(PR, "priorityLabel")
    check("F4 NEGATIVE (red at base: no label, the token printed) — ONE priority vocabulary in words: critical/urgent → Urgent, high/medium/low → \"… priority\", unknown → null (the caller decides)",
      !!pl && pl("critical") === "Urgent" && pl("urgent") === "Urgent" && pl("high") === "High priority" && pl("medium") === "Medium priority" && pl("LOW") === "Low priority" && pl("weird") === null && pl(null) === null,
      pl ? ["critical", "high", "medium", "low", "weird"].map((p) => pl(p)) : absent("priorityLabel"))
    const STRIP = await load("app/dashboard/financials/components/os/financial-command-strip.tsx")
    if (fn(STRIP, "FinancialCommandStrip")) {
      const med = render(h(STRIP.FinancialCommandStrip, { priority: { id: "a", title: "1 item to review", description: "Log December's operating expenses — Nothing logged", urgency: "medium", ctaLabel: "Log expenses", ctaHref: "#log-expense" }, periodSummary: { mtdRevenue: 47051, pendingCommissions: 0 }, role: "broker" }))
      const hi = render(h(STRIP.FinancialCommandStrip, { priority: { id: "b", title: "1 high-priority item", description: "x — y", urgency: "high", ctaLabel: "See it", ctaHref: "#financial-actions" }, periodSummary: { mtdRevenue: 47051, pendingCommissions: 0 }, role: "broker" }))
      check("F5 POSITIVE CONTROL a high banner carries an urgency chip on both trees (the finder sees a chip)", /\bhigh\b/i.test(visible(hi).replace(/high-priority/g, "")), visible(hi).slice(0, 300))
      check("F5 NEGATIVE (red at base: a bare \"medium\" chip beside \"1 item to review\", \"high\" beside a high one) — a medium banner prints no stored token and no chip; a high one says \"High priority\"; the link reads \"Log expenses\"",
        !/\bmedium\b/i.test(visible(med)) && !/data-urgency=/.test(med) && /Log expenses/.test(visible(med)) && /data-urgency="high"/.test(hi) && /High priority/.test(visible(hi)) && !/>\s*high\s*</.test(hi),
        { med: visible(med).slice(0, 200), hi: visible(hi).slice(0, 200) })
    } else check("F5 the financial command strip loads", false, STRIP.__err)
    const STACK = await load("app/dashboard/financials/components/os/financial-action-stack.tsx")
    if (fn(STACK, "FinancialActionStack")) {
      const sh = render(h(STACK.FinancialActionStack, { actions: [{ id: "a1", title: "Log December's operating expenses", description: "No expenses are logged", priority: "medium", type: "expense", href: "#log-expense", ctaLabel: "Log expenses" }, { id: "a2", title: "Net margin is under 15%", description: "x", priority: "high", type: "budget" }] }))
      check("F6 NEGATIVE (red at base: \"medium\" / \"high\" chips, an unlabelled arrow button inside a link) — the list's chips are words, and the arrow is ONE labelled link",
        /Medium priority/.test(visible(sh)) && /High priority/.test(visible(sh)) && !/>\s*medium\s*</.test(sh) && /<a[^>]*aria-label="Log expenses"[^>]*href="#log-expense"|<a[^>]*href="#log-expense"[^>]*aria-label="Log expenses"/.test(sh)
          && !/<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<button/.test(sh), visible(sh).slice(0, 300))
    } else check("F6 the action stack loads", false, STACK.__err)

    // The agent P&L card.
    const APL = await load("app/dashboard/financials/brokerage/agent-pl-table.tsx")
    if (fn(APL, "AgentPLTable")) {
      const empty = render(h(APL.AgentPLTable, { rows: [], monthYear: "2026-12" }))
      const row = { agent_id: "ag1", agent_name: "Jordan Reyes", month_year: "2026-12", gci_gross: 97001.83, agent_payout: 67901.28, brokerage_gross: 29100.55, ai_cost_cents: 1200, fee_income_cents: 0, marketing_spend_cents: 0, net_brokerage_margin: 29088.55, roi_multiple: null, transaction_count: 1, computed_at: "2026-12-16T05:00:00Z" }
      const full = render(h(APL.AgentPLTable, { rows: [row], monthYear: "2026-12" }))
      check("F7 NEGATIVE (red at base: an untitled one-line card) — the empty agent P&L is a titled card (\"Agent P&L — December\") whose line says what fills in and when",
        /data-agent-pl-empty/.test(empty) && /Agent P&amp;L — December|Agent P&L — December/.test(empty.replace(/<[^>]+>/g, " ")) && /after tonight's update/.test(visible(empty)) && !/2026-12/.test(visible(empty)), visible(empty))
      check("F7 NEGATIVE (red at base: \"Agent P&L Truth — 2026-12\") — the populated title is the same words with the month in words, never the period key",
        /Agent P&L — December/.test(visible(full)) && !/2026-12/.test(visible(full)) && !/Truth/.test(visible(full)) && /Jordan Reyes/.test(visible(full)), visible(full).slice(0, 200))
    } else check("F7 the agent P&L table loads", false, APL.__err)

    // The expense split.
    const ROLL = "app/dashboard/financials/brokerage/office-expense-rollup.tsx"
    const rc = code(ROLL)
    const emptyAt = rc.search(/if \(rollup\.rowsCounted === 0\b/), tableAt = rc.search(/<table\b|<Table\b/)
    check("F8 POSITIVE CONTROL the split's per-office table is still drawn when expenses exist (the finder sees it)", tableAt > 0, { tableAt })
    check("F8 NEGATIVE (red at base: a $0.00 table per office two cards below \"Not logged\") — with no company expense counted the card says so and links to the form, BEFORE any table",
      emptyAt > 0 && emptyAt < tableAt && /No company expenses are logged for \$\{year\} yet/.test(rc) && /href="#log-expense"/.test(rc.slice(emptyAt, tableAt)) && /could not be loaded/.test(rc),
      { emptyAt, tableAt })

    // Layout of the books page.
    check("F9 NEGATIVE (red at base: one KPI per row on a phone — five tall cards) — two per row below md, the fifth across both; five from md",
      /<div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-5">/.test(pc) && !/grid-cols-1 sm:grid-cols-2 md:grid-cols-5/.test(pc) && /<Card className="col-span-2 md:col-span-1">/.test(pc))
    check("F9 NEGATIVE (red at base: \"Net profit\" broken onto two lines at 390) — the label never wraps and the figure beside it may shrink",
      /<span className="shrink-0 whitespace-nowrap font-bold">Net profit<\/span>/.test(pc) && /<div className="min-w-0 text-right">/.test(pc))
    const yearAt = pc.indexOf('id="books-year"')
    const year = yearAt > 0 ? pc.slice(yearAt) : ""
    const iMargin = year.indexOf("<MarginBreakdownPanel"), iRecruit = year.indexOf("<RecruitingAndReferralEconomics"), iCaps = year.search(/Agent Caps|AGENT CAPS/), iFcast = year.search(/6-Month Forecast|SIX-MONTH|six-month forecast/i)
    const pairAt = year.indexOf("data-books-year-pair")
    check("F10 NEGATIVE (red at base: the 180px caps card beside the 508px margin card, recruiting alone at the bottom) — the margin pairs with recruiting & referral economics, and the caps card follows at full width; the economics card mounts once",
      pairAt > 0 && pairAt < iMargin && iMargin < iRecruit && iRecruit < iCaps && iCaps > 0 && count(pt, /<RecruitingAndReferralEconomics\b/) === 1,
      { pairAt, iMargin, iRecruit, iCaps, iFcast, mounts: count(pt, /<RecruitingAndReferralEconomics\b/) })
    const MB = await load("app/dashboard/financials/components/os/margin-breakdown-panel.tsx")
    if (fn(MB, "MarginBreakdownPanel")) {
      const base = { grossIncome: 156837, breakdown: [], netMargin: 30, bySource: [{ source: "Harbor Office", revenue: 97002, margin: 30 }] }
      const plain = visible(render(h(MB.MarginBreakdownPanel, base)))
      const named = visible(render(h(MB.MarginBreakdownPanel, { ...base, bySourceLabels: { title: "By office — GCI and the share kept", revenue: "GCI", margin: "kept" } })))
      check("F11 POSITIVE CONTROL without labels the panel keeps its default heading (\"Margin by Source\") for its other callers", /Margin by Source/.test(plain), plain.slice(0, 200))
      check("F11 NEGATIVE (red at base: \"Margin by Source\" over each office's GCI) — the books page's rows say what they are: by office, GCI, the share kept",
        /By office — GCI and the share kept/.test(named) && /\$97,002 GCI/.test(named) && /30(?:\.0)?% kept/.test(named) && !/Margin by Source/.test(named)
          && /bySourceLabels=\{\{\s*title:\s*"By office — GCI and the share kept"/.test(pc), named.slice(0, 300))
    } else check("F11 the margin panel loads", false, MB.__err)
    const chart = code("app/dashboard/financials/brokerage/pl-trend-chart.tsx")
    const xAxis = chart.slice(chart.indexOf("<XAxis"), chart.indexOf("/>", chart.indexOf("<XAxis")))
    check("F12 NEGATIVE (red at base: recharts dropped 8 of 12 month ticks at 390) — every month is labelled: interval 0, the month's three letters",
      /interval=\{0\}/.test(xAxis) && /tickFormatter=\{/.test(xAxis) && /useEngagedTooltip\(\)/.test(chart), xAxis)
  }

  // ═══ I. INTELLIGENCE ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("I · intelligence: no repeated count, what is measured first, the owner told where trust lives, words for priority")
  {
    const ip = code("app/dashboard/intelligence/page.tsx")
    const REPEAT = /id:\s*"patterns-(?:active|urgent)"/
    check("I1 POSITIVE CONTROL the finder flags the base insight `id: \"patterns-active\"`", REPEAT.test(`insights.push({ id: "patterns-active", type: "trend" })`))
    check("I1 NEGATIVE (red at base: \"4 Active Patterns Detected\" under a strip and a radar that already say 4) — the insights never restate the pattern count; a tombstone names the survivors",
      ip.length > 0 && !REPEAT.test(ip) && /TOMBSTONE \(wave 159 round QZ, lane XD[\s\S]{0,900}pattern-radar\.tsx/.test(raw("app/dashboard/intelligence/page.tsx")) && /agentBook=\{agentId != null\}/.test(ip))
    const IC = await load("app/dashboard/intelligence/intelligence-os-client.tsx")
    const props = {
      trustCapitalScore: null, totalValueDelivered: null, exceptionsChecked: true, activePatternCount: 4, highPriorityPatterns: 2,
      accuracyStats: { correct: 0, incorrect: 0, pending: 0, accuracy_rate: 0 },
      patterns: [{ id: "p1", patternName: "Offer imminent", patternSlug: "offer-imminent", entityType: "contact", entityId: "c1", entityName: "Olivia Park", confidence: 0.9, status: "active", recommendedAction: "Call today", highPriority: true }],
      leaderboardRankings: [{ rank: 1, agentId: "a1", agentName: "Jordan Reyes", points: 300, tier: "Bronze", metricValue: 300 }],
      currentUserRank: null, periodLabel: "This month",
      aiQualityMetrics: { thisWeekMetrics: { totalFeedback: 0, positiveRate: 0, avgRating: 0, editedResponses: 0, rejectedResponses: 0 }, weekOverWeekChange: { positiveRate: 0, avgRating: 0 }, recentIssues: [] },
      teamMembers: [], totalAgents: 0, averageActivityScore: 0, pointsData: null, recentBadges: [], nextBadgeProgress: null, pointDrivers: [], operationalInsights: [], brokerageId: "b1",
    }
    if (fn(IC, "IntelligenceOSClient")) {
      const none = render(h(IC.IntelligenceOSClient, { ...props, agentBook: false }))
      const one = render(h(IC.IntelligenceOSClient, { ...props, operationalInsights: [{ id: "trust-low", type: "risk", title: "Client trust below target", description: "x", priority: "medium" }] }))
      check("I2 POSITIVE CONTROL with an insight the card is drawn (both trees)", /Operational Insights/.test(visible(one)) && /Client trust below target/.test(visible(one)), visible(one).slice(0, 200))
      check("I7 NEGATIVE (red at base: a bare \"medium\" chip) — an insight's priority is words, and the link is not doubled while the card shows",
        /Medium priority/.test(visible(one)) && !/>\s*medium\s*</.test(one) && !/data-analytics-link/.test(one), visible(one).slice(visible(one).indexOf("Operational Insights"), visible(one).indexOf("Operational Insights") + 200))
      check("I2 NEGATIVE (red at base: an Operational Insights card holding nothing new) — with no insight the card is not drawn, and its way to the full analytics stays on the page",
        !/Operational Insights/.test(visible(none)) && /<a[^>]*href="\/dashboard\/analytics"[^>]*data-analytics-link|<a[^>]*data-analytics-link[^>]*href="\/dashboard\/analytics"/.test(none), visible(none).slice(0, 300))
      check("I3 NEGATIVE (red at base: \"Trust capital: not enough data yet\" for an owner, whose seat has no agent book and is never scored) — the owner is told where trust is scored",
        /Client trust: scored per agent/.test(visible(none)) && /Client trust is scored per agent/.test(visible(none)) && !/not enough data yet/i.test(visible(none)) && !/Trust capital/i.test(visible(none)) && !/50\/100/.test(visible(none)),
        visible(none).slice(0, 400))
    } else check("I2 the intelligence client loads", false, IC.__err)
    const RA = await load("app/dashboard/intelligence/components/os/pattern-radar.tsx")
    if (fn(RA, "PatternRadar")) {
      const empty = render(h(RA.PatternRadar, { trustCapitalScore: null, totalValueDelivered: null, activePatterns: 4, highPriorityPatterns: 2, accuracyRate: null, pendingPredictions: 0 }))
      const ev = visible(empty)
      const scored = visible(render(h(RA.PatternRadar, { trustCapitalScore: 62, totalValueDelivered: 1200, activePatterns: 4, highPriorityPatterns: 2, accuracyRate: 75, pendingPredictions: 1 })))
      check("I4 POSITIVE CONTROL measured client figures still print on both trees (62/100, $1,200, 75%)", /62\/100/.test(scored) && /\$1,200/.test(scored) && /75%/.test(scored), scored.slice(0, 300))
      check("I4b NEGATIVE (red at base: \"Trust Capital\", \"Value Delivered\") — the measured rows say what they measure in plain words, and over what period",
        /Client trust, last 30 days 62\/100/.test(scored) && /Est\. value given to clients, this month \$1,200/.test(scored) && !/Trust Capital|Value Delivered/.test(scored), scored.slice(0, 300))
      check("I4 NEGATIVE (red at base: \"Not scored\" badge, \"Not enough data yet\", a dash, then the tiles) — the four measured tiles come first and the unmeasured client figures are ONE line; no badge for a score that does not exist",
        ev.indexOf("Active Patterns") >= 0 && ev.indexOf("Active Patterns") < ev.indexOf("Client trust") && count(ev, /Not enough data yet/) === 1 && !/Not scored/.test(ev) && !/Trust Capital|Value Delivered/.test(ev)
          && count(empty, /data-radar-client-measures="none"/) === 1 && !/\/100|0%|\$0/.test(ev), ev.slice(0, 400))
    } else check("I4 the radar loads", false, RA.__err)
    const CS = await load("app/dashboard/intelligence/components/os/intelligence-command-strip.tsx")
    if (fn(CS, "IntelligenceCommandStrip")) {
      const agent = visible(render(h(CS.IntelligenceCommandStrip, { trustCapitalScore: null, activePatternCount: 4, onRefresh() {} } as any)))
      check("I5 NEGATIVE (red at base: \"Trust capital:\") — the strip says \"Client trust\"; an agent with no evidence still reads \"not enough data yet\"",
        /Client trust: not enough data yet/.test(agent) && !/Trust capital/i.test(agent), agent.slice(0, 200))
    } else check("I5 the command strip loads", false, CS.__err)
    const BP = await load("app/dashboard/intelligence/components/os/behavior-patterns-panel.tsx")
    if (fn(BP, "BehaviorPatternsPanel")) {
      const bh = render(h(BP.BehaviorPatternsPanel, { patterns: [{ id: "p1", patternName: "Offer imminent", patternSlug: "offer-imminent", entityType: "contact", entityId: "c1", entityName: "Olivia Park", confidence: 0.9, status: "active", recommendedAction: "Call today", highPriority: true }] }))
      // The header: the row that holds the card title, and the title element itself.
      const head = /<div class="([^"]*)"><div data-slot="card-title" class="([^"]*)">(?:(?!<\/div>)[\s\S])*?Behavior Patterns/.exec(bh)
      const inv = decode(/<a\b[^>]*data-pattern-action="investigate"[^>]*>/.exec(bh)?.[0] ?? "")
      // WORDING MOVED (2026-12-28): the no-break left the flex title for its two-word label (d92bf8f5f, test:ui-wiring-census
      // NOWRAP_FLEX_ROW refuses it on a flex row). The rule is unchanged — the title's words never break — so either place holds it.
      const titleNoBreak = !!head && (/\bwhitespace-nowrap\b/.test(head[2]) || /<span class="[^"]*\bwhitespace-nowrap\b[^"]*">Behavior Patterns<\/span>/.test(bh))
      check("I6 POSITIVE CONTROL the finder reads the header row and the Investigate link on both trees", !!head && inv.length > 0, bh.slice(0, 400))
      check("I6 POSITIVE CONTROL the no-break finder refuses a title whose words may break", !/\bwhitespace-nowrap\b/.test("flex items-center gap-2 text-base") && !/<span class="[^"]*\bwhitespace-nowrap\b[^"]*">Behavior Patterns<\/span>/.test('<span class="text-sm">Behavior Patterns</span>'))
      check("I6 NEGATIVE (red at base: the title squeezed onto two lines and Investigate wrapping alone at 390) — the header row wraps, the title never breaks; Investigate is a full-width target on a phone and sits at the row's end from sm",
        !!head && /\bflex-wrap\b/.test(head[1]) && titleNoBreak
          && /\bw-full\b/.test(inv) && /\bsm:w-auto\b/.test(inv) && /\bsm:ml-auto\b/.test(inv) && count(bh, /data-pattern-action="investigate"/) === 1,
        { row: head?.[1], title: head?.[2], inv })
    } else check("I6 the patterns panel loads", false, BP.__err)
  }

  // ═══ A. CAMPAIGNS-ADS ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · campaigns-ads: what the tiles total and as of when; words for platform and status; Reconnect; compact tiles")
  {
    const AT = await load("lib/ads/ad-creator-types.ts")
    const VOC = await load("scripts/check-vocabularies.ts")
    const vocab = (VOC.CHECK_VOCABULARIES ?? VOC.checkVocabularies ?? VOC.default ?? Object.values(VOC).find((v: any) => v && typeof v === "object" && v.ad_campaigns)) as any
    const platforms: string[] = vocab?.ad_campaigns?.platform ?? []
    const statuses: string[] = [...(vocab?.ad_campaigns?.status ?? []), ...(vocab?.ad_creative_variations?.approval_status ?? [])]
    check("A1 POSITIVE CONTROL the stored vocabularies are read from the generated cache (scripts/check-vocabularies.ts), not restated here", platforms.length >= 5 && statuses.length >= 8 && platforms.includes("facebook") && statuses.includes("pending_review"), { platforms, statuses })
    const plat = fn(AT, "adPlatformLabel"), stat = fn(AT, "adStatusLabel")
    const platOut = plat ? platforms.map((p) => [p, plat(p)]) : []
    check("A1 NEGATIVE (red at base: chips read \"facebook\", \"draft\", \"approved\") — every stored platform and status reads as words: capitalized, no underscore, never the raw token",
      !!plat && !!stat && platOut.every(([p, l]) => /^[A-Z]/.test(l) && !/_/.test(l) && l !== p) && statuses.every((s) => /^[A-Z]/.test(stat(s)) && !/_/.test(stat(s)))
        && plat("facebook") === "Facebook" && plat("vibe_ctv") === "Streaming TV (Vibe)" && stat("pending_review") === "Pending review" && stat("live") === "Live",
      plat ? { platOut, statOut: statuses.map((s) => stat?.(s)) } : absent("adPlatformLabel / adStatusLabel"))

    const scope = fn(AT, "adResultsScopeLine")
    const C = (id: string, status: string, platform = "facebook") => ({ id, status, platform })
    const campaigns = [C("c1", "draft"), C("c2", "live"), C("c3", "live"), C("c4", "paused"), C("c5", "live", "google")]
    const rows = [
      { ad_campaign_id: "c2", captured_at: "2026-12-23T23:00:00Z" }, { ad_campaign_id: "c2", captured_at: "2026-12-22T23:00:00Z" },
      { ad_campaign_id: "c3", captured_at: "2026-12-23T23:00:00Z" }, { ad_campaign_id: "c4", captured_at: "2026-12-18T23:00:00Z" },
      { ad_campaign_id: "c5", captured_at: "2026-12-25T23:00:00Z" }, { ad_campaign_id: "zz", captured_at: "2026-12-26T23:00:00Z" },
    ]
    const truth = { c1: "not_configured", c2: "not_configured", c3: "not_configured", c4: "not_configured", c5: "confirmed" }
    const line = scope ? scope({ campaigns, rows, accountTruth: truth }) : null
    // PIN MOVED (wave 159 round QZ, lane XG): the tiles are no longer "every result synced" added up — they add each campaign's
    // NEWEST reading, the platform's last 30 days as of that sync (lib/kernel/ads.ts newestAdReadingPerCampaign), so the line
    // that said "Totals of every result synced" became untrue and was reworded (lib/ads/ad-creator-types.ts adResultsScopeLine).
    // The pins are the RULE now, not the sentence: the period (last 30 days), how many campaigns, the newest reading's date, and
    // which campaigns stopped syncing and when — test:wave159-xg holds the words to the reading rule.
    check("A2 NEGATIVE (red at base: \"Total spend $1,221.15\" with no period, beside cards saying \"stopped updating\") — the tiles say what they add up and as of when, and which campaigns stopped syncing and since when",
      !!line && /last 30 days/.test(line.totals) && /4 of your 5 campaigns/.test(line.totals) && /Dec 25, 2026/.test(line.totals) && !/every result/.test(line.totals)
        && /^3 campaigns have stopped syncing because their ad account is not connected/.test(line.stale ?? "") && /2 on Dec 23, 1 on Dec 18/.test(line.stale ?? "") && /last 30 days as of/.test(line.stale ?? ""),
      line ?? absent("adResultsScopeLine"))
    const allOk = scope ? scope({ campaigns: [C("c5", "live", "google")], rows, accountTruth: { c5: "confirmed" } }) : undefined
    check("A2 NEGATIVE (edges) — a row for another tenant's campaign is never counted; all confirmed → no stale line; no rows → no line at all (the tiles' own \"No ad results yet\" says it)",
      !!allOk && /your campaign/.test(allOk.totals) && /last 30 days/.test(allOk.totals) && /Dec 25, 2026/.test(allOk.totals) && !/Dec 26/.test(allOk.totals) && allOk.stale === null && scope?.({ campaigns, rows: [], accountTruth: truth }) === null, allOk)

    const cl = code("app/dashboard/campaigns/ads/ads-dashboard-client.tsx")
    const AD = await load("app/dashboard/campaigns/ads/ads-dashboard-client.tsx")
    const camp = (n: number, status: string, platform = "facebook", variations: any[] = []) => ({ id: `c${n}`, campaign_name: `Campaign ${n}`, platform, objective: "leads", status, daily_budget: 25, lifetime_budget: null,
      start_date: null, end_date: null, targeting_config: null, created_at: "2026-11-01T00:00:00Z", ad_creative_variations: variations })
    const variation = (id: string, approval_status: string) => ({ id, variation_name: "A", headline: "Spring seller seminar", primary_text: "Thinking of selling?", description: null, call_to_action: "SIGN_UP", media_asset_url: null, destination_url: null, approval_status })
    const five = [camp(1, "draft", "facebook", [variation("v1", "draft")]), camp(2, "live", "facebook", [variation("v2", "approved")]), camp(3, "live"), camp(4, "paused"), camp(5, "live", "google")]
    const perfRow = (id: string, c: string, spend: number, at: string) => ({ id, ad_campaign_id: c, creative_variation_id: null, impressions: 1200, clicks: 30, ctr: 2.5, spend, conversions: 0, leads: 3, cost_per_lead: null, revenue_attributed: null, captured_at: at })
    const perf = [perfRow("p1", "c2", 207.9, "2026-12-23T23:00:00Z"), perfRow("p2", "c3", 100, "2026-12-23T23:00:00Z"), perfRow("p3", "c4", 50, "2026-12-18T23:00:00Z"), perfRow("p4", "c5", 80, "2026-12-25T23:00:00Z")]
    const html = AD.AdsDashboardClient ? render(h(AD.AdsDashboardClient, {
      userId: "u1", brokerageId: "b1", userRole: "broker_owner", agentName: "Dana", campaigns: five, performanceData: perf, audiences: [],
      adConnections: [{ platform: "facebook", connected: false, truth: "not_configured", accountId: null }, { platform: "google_ads", connected: true, truth: "confirmed", accountId: "g1" }],
      campaignAccountTruth: { c1: "not_configured", c2: "not_configured", c3: "not_configured", c4: "not_configured", c5: "confirmed" },
      kpis: { tiles: [{ key: "spend", label: "Total spend", value: "$437.90", measured: true }, { key: "leads", label: "Leads", value: "12", measured: true }], note: null },
    })) : ""
    const text = visible(html)
    check("A3 POSITIVE CONTROL the Ads Manager renders the five campaigns (both trees)", /Campaign 5/.test(text) && /All \(5\)/.test(text), /^THREW/.test(html) ? html : text.slice(0, 200) || absent(`AdsDashboardClient ${AD.__err ?? ""}`))
    const scopeBlock = visible(/<div[^>]*data-ads-results-scope[^>]*>[\s\S]*?<\/div>/.exec(html)?.[0] ?? "")
    // PIN MOVED (wave 159 round QZ, lane XG): the rule, not lane XD's sentence (see A2).
    check("A3 NEGATIVE (rendered; red at base: no as-of line) — above the tiles: what they add up and as of when, the three campaigns that stopped syncing",
      /last 30 days of 4 of your 5 campaigns/.test(scopeBlock) && /Dec 25, 2026/.test(scopeBlock) && /3 campaigns have stopped syncing/.test(scopeBlock) && html.indexOf("data-ads-results-scope") < html.indexOf("Total spend"),
      scopeBlock || text.slice(0, 300))
    const reconnect = [...html.matchAll(/<a\b[^>]*data-campaign-reconnect[^>]*>([^<]*)<\/a>/g)]
    check("A4 NEGATIVE (rendered; red at base: \"reconnect the account\" with no control on the card) — each card on a disconnected account carries a Reconnect link to the same OAuth start the Ad accounts card uses; a confirmed account's card has none",
      reconnect.length === 3 && reconnect.every((m) => /href="\/api\/integrations\/oauth\/meta_ads"/.test(m[0]) && /Reconnect Meta/.test(m[1])) && !/Reconnect Google Ads/.test(text),
      reconnect.map((m) => m[0]))
    check("A5 NEGATIVE (rendered; red at base: \"facebook\", \"google\", \"draft\" chips) — the cards print the platform and the variation status as words",
      /\bFacebook\b/.test(text) && /\bGoogle\b/.test(text) && !/>\s*facebook\s*</.test(html) && !/>\s*google\s*</.test(html) && !/>\s*draft\s*</.test(html), text.slice(0, 300))
    const tileAt = html.indexOf("Total spend")
    const tileCard = decode(html.slice(html.lastIndexOf('<div data-slot="card"', tileAt), tileAt))
    check("A6 NEGATIVE (rendered; red at base: a Card's own py-6/gap-6 around a pt-4 — one number in a tall empty box) — the result tiles are compact (py-0, gap-0, p-4)",
      tileAt > 0 && /data-slot="card"[^>]*class="[^"]*\bpy-0\b/.test(tileCard) && /\bgap-0\b/.test(tileCard) && /data-slot="card-content"[^>]*class="[^"]*\bp-4\b/.test(tileCard) && /kpis\.tiles\.map\(/.test(cl),
      tileCard.slice(0, 400))
    const approveBtn = /<button\b[^>]*aria-label="Approve A"[^>]*>([\s\S]*?)<\/button>/.exec(html)?.[1] ?? ""
    const rejectBtn = /<button\b[^>]*aria-label="Reject A"[^>]*>([\s\S]*?)<\/button>/.exec(html)?.[1] ?? ""
    check("A7 NEGATIVE (rendered; red at base: ✓ and ✕ alone, two unlabeled squares) — a draft variation's buttons carry their words",
      /Approve/.test(visible(approveBtn)) && /Reject/.test(visible(rejectBtn)), { approveBtn: approveBtn.slice(0, 200), rejectBtn: rejectBtn.slice(0, 200) })
    check("A8 NEGATIVE (red at base: \"Account disconnected (3)\" wrapped onto two lines in its half at 390) — the status tabs are text-xs below sm, and still an even two-column grid",
      /<TabsTrigger key=\{t\.key\} value=\{t\.key\} className="whitespace-normal text-xs sm:text-sm">/.test(cl) && /<TabsList className="grid h-auto w-full grid-cols-2/.test(cl))
    // WORDING MOVED (wave 160 LVL, ad spend is shown only to whoever paid): the CPL cell also dashes a withheld amount.
    check("A9 CONTROL — a CPL cell that ignores a withheld amount is not the one on the page", !/\{leads > 0 \? adSpendLabel\(cpl\) : "—"\}/.test(cl))
    check("A9 NEGATIVE (red at base: \"$207.9\" and \"$0.00\" CPL in the performance table) — the table's spend is to the cent and CPL is \"—\" with no lead",
      /<TableCell className="text-right">\{campaign\.amount_withheld \?\? adSpendLabel\(spend\)\}<\/TableCell>/.test(cl) && /\{leads > 0 && !campaign\.amount_withheld \? adSpendLabel\(cpl\) : "—"\}/.test(cl) && !/\$\{spend\.toLocaleString\(\)\}/.test(cl))
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_XD_OK" : "WAVE159_XD_FAIL")
  console.log(`
BLIND SPOTS:
  · No browser runs: the 390/1440 layouts (KPI grid, Net profit, caps card, the radar order, the patterns header, the tiles'
    padding, the tab size, every month on the axis) are judged on class tokens and source order, never on measured pixels.
  · ProductionByOffice and the books page are server code that this harness cannot render; F2 reads the function's stripped
    source (it proves the cells, the total and its fold), F1 proves the fold's arithmetic on a ledger with cents.
  · The expense split (F8) is an async server component over the live expense reader; its empty branch is read in source.
  · The recharts axis (F12) does not draw under react-dom/server (no measured width); its props are read in source.
  · A2/A3 judge the WORDING of what the tiles total. Whether those totals are right is judged by test:wave159-xg: every
    ad_performance row is a provider's trailing-30-day snapshot written every 6 h, and every reader takes each campaign's
    NEWEST reading (lib/kernel/ads.ts newestAdReadingPerCampaign) — it no longer adds them all up (159XD.md OWNER 1, 159XG.md).`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_XD_FAIL"); process.exit(1) })
