#!/usr/bin/env tsx
/**
 * scripts/wave159-fg-guard.ts (npm run test:wave159-fg) — WAVE 159 · ROUND QZ · LANE FG · Academy, Video library,
 * Financials and Support.
 *
 * WHAT IT PROVES, by driving the product's own modules and components (never a copy of them):
 *   A. FINANCIALS ROUTES ON THE KERNEL'S ANSWER, AND FAILS CLOSED.
 *      A1 lib/kernel/financial.ts loadFinancialWorkspace, run against an in-memory service client: a broker OWNER (and a
 *         broker admin) with NO agents row resolves to accessLevel "brokerage" — at base the books roster was spelled
 *         `broker || admin`, so the owner read as "personal". Controls: "broker" is brokerage, an agent stays personal,
 *         a compliance officer is NOT widened, a team lead on the FACT (teams.team_lead_id) is "team".
 *      A2 app/dashboard/financials/financials-landing.tsx resolveFinancialsLanding: brokerage/system → the brokerage view,
 *         team → the team view, a refused workspace → "unavailable", personal without an agent record → the one
 *         no-agent-record state, personal with one → the agent's own page; an unknown level is refused.
 *      A3 app/dashboard/financials/page.tsx asks the workspace BEFORE it returns anything (the base returned the
 *         "Finishing your account setup" line first) and never prints that line. POSITIVE CONTROL: the finder flags the
 *         base shape.
 *      A4 the two notices render: the refused read says it could not load (and why), never the setup line.
 *   B. OWNER RULING — an agent-scoped view shows no other agent's payout. ownSplitOf picks the caller's own split from a
 *      deal carrying several participants' splits; the page filters the embed to the caller's agent id and never indexes
 *      `commission_splits[0]` (at base it did). POSITIVE CONTROL: the finder flags the base expression.
 *   C. THE BROKERAGE BOOKS: the header names the brokerage and the scope; a brokerage with no closed transaction gets one
 *      intentional empty state (two next steps, no "$0"); a refused count is "unknown", never "empty"; a missing
 *      projection prints "—", never "$0" (at base formatCurrency(null) was "$0").
 *   D. ACADEMY: a category with no course reads "Course being prepared" (owner ruling), never "0 resources"; the hero
 *      says "No courses assigned yet" instead of a 0% bar over "0/0".
 *   E. VIDEO LIBRARY: "Send approved videos to YouTube" is disabled with "Approve a video first" while nothing is
 *      approved (enabled once something is); one label "Create video"; the AI Videos card no longer repeats the header's
 *      Create / Library / Pipeline / Analytics buttons; one empty state with one button.
 *   F. SUPPORT: "New ticket" is reachable from the Help Center tab that opens by default; before any search the empty
 *      knowledge base says so instead of "No help articles found. Try a different search".
 *
 * Red at base:  W159FG_ROOT=<the round-QZ base tree> NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fg-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fg-guard.ts
 * Last lines:   N passed, M failed · WAVE159_FG_PASS | WAVE159_FG_FAIL · BLIND SPOTS
 * Reads only; writes nothing.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159FG_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** comments stripped, strings kept — for copy that lives in string literals. */
const code = (f: string) => stripComments(raw(f))
/** comments AND string contents blanked — for scans that look for code tokens only (CLAUDE.md §2). */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))

// ── seams: modules load from ROOT; Next-only specifiers, server actions and the service client are stubbed ─────────────
const G = globalThis as any
G.__FG = { React: null as any, svc: null as any }
const S = "globalThis.__FG"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(u) { throw new Error('REDIRECT ' + u) }; export function notFound() { throw new Error('NOT_FOUND') }",
  // The kernel's reads go through the service client; the guard hands it an in-memory one (fakeSvc below).
  "@/lib/supabase/service": `export function createServiceClient() { return ${S}.svc }`,
  "@/lib/supabase/server": `export async function createClient() { return ${S}.svc }; export { createClient as createServerClient }`,
  "@/lib/supabase/client": `export function createClient() { return ${S}.svc }; export const supabase = new Proxy({}, { get: (_t, k) => ${S}.svc?.[k] }); export default supabase; export const isSupabaseConfigured = () => !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) /* the real body (folded from services/supabase.ts, wave 159 round QZ); useAuth imports it */`,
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
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&rsquo;/g, "’").replace(/\s+/g, " ").trim()

/** An in-memory service client: eq / is / in filters over the rows handed to it; every read resolves { data, error }. */
function fakeSvc(tables: Record<string, any[]>) {
  const from = (t: string) => {
    const preds: Array<(r: any) => boolean> = []
    let lim = Infinity
    const result = () => ({ data: (tables[t] ?? []).filter((r) => preds.every((p) => p(r))).slice(0, lim), error: null })
    const b: any = {
      select: () => b, order: () => b, gte: () => b, lte: () => b, not: () => b, neq: () => b,
      limit: (n: number) => { lim = n; return b },
      eq: (c: string, v: unknown) => { preds.push((r) => String(r[c]) === String(v)); return b },
      is: (c: string, v: unknown) => { preds.push((r) => (r[c] ?? null) === v); return b },
      in: (c: string, vs: unknown[]) => { preds.push((r) => vs.map(String).includes(String(r[c]))); return b },
      maybeSingle: async () => ({ data: result().data[0] ?? null, error: null }),
      single: async () => ({ data: result().data[0] ?? null, error: null }),
      then: (res: any, rej: any) => Promise.resolve(result()).then(res, rej),
    }
    return b
  }
  return { from, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: null } }) } }
}

// ── finders (each has a POSITIVE CONTROL against the base shape) ───────────────────────────────────────────────────────
/** DEFECT when the FinancialsPage body returns anything before it has asked loadFinancialWorkspaceAction. */
function returnsBeforeWorkspace(tok: string): boolean | null {
  const start = tok.search(/export\s+default\s+async\s+function\s+FinancialsPage\s*\(/)
  if (start < 0) return null
  const body = tok.slice(start)
  const ws = body.search(/\bloadFinancialWorkspaceAction\s*\(/)
  const ret = body.search(/\breturn\b/)
  if (ws < 0) return true
  return ret >= 0 && ret < ws
}
/** DEFECT: a deal's split read by POSITION (`commission_splits[0]`, `commission_splits?.[0]`) — whichever participant came first. */
const indexesFirstSplit = (tok: string) => /commission_splits\s*(?:\?\.)?\s*\[\s*0\s*\]/.test(tok)
/** DEFECT: the YouTube queue button carries no `disabled` — offered with nothing approved. */
function youtubeButtonNeverDisabled(src: string): boolean | null {
  const at = src.indexOf("Send approved videos to YouTube")
  if (at < 0) return null
  const open = src.lastIndexOf("<Button", at)
  if (open < 0) return null
  return !/\bdisabled\s*=/.test(src.slice(open, at))
}
/** DEFECT: a category's count printed as "{count} resources" — "0 resources" on an empty library. */
const printsZeroResources = (src: string) => /\{\s*count\s*\}\s*resources\b/.test(src)

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__FG.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`root: ${ROOT}${AT_BASE ? "  (BASE — red expected)" : ""}`)

  // ═══ A. FINANCIALS ROUTING ═══════════════════════════════════════════════════════════════════════════════════════════
  section("A · /dashboard/financials routes on the kernel's workspace answer, and fails closed")
  const K = await load("lib/kernel/financial.ts")
  const lfw = fn(K, "loadFinancialWorkspace")
  const B = "b-larkhaven", OWNER = "u-owner", ADMIN = "u-badmin", AGENT_U = "u-agent", CO = "u-co", LEAD = "u-lead", BROKER = "u-broker"
  const tables = {
    users: [OWNER, ADMIN, AGENT_U, CO, LEAD, BROKER].map((id) => ({ id, brokerage_id: B })),
    agents: [{ id: "a-agent", user_id: AGENT_U, brokerage_id: B }, { id: "a-lead", user_id: LEAD, brokerage_id: B }],
    teams: [{ id: "t-coast", team_lead_id: LEAD, deleted_at: null, created_at: "2026-01-01" }],
  }
  const ws = async (userId: string, userType: string, agentId: string | null) => {
    G.__FG.svc = fakeSvc(tables)
    return lfw ? await lfw({ ctx: { userId, agentId, brokerageId: B, userType, platformRole: null, isTenantPrincipal: false } }) : null
  }
  if (lfw) {
    const owner = await ws(OWNER, "broker_owner", null)
    check("A1 NEGATIVE a broker OWNER with no agents row resolves to accessLevel \"brokerage\" (base: \"personal\" — the roster was spelled broker || admin)",
      owner?.success === true && owner?.data?.accessLevel === "brokerage", owner)
    const badmin = await ws(ADMIN, "broker_admin", null)
    check("A1 NEGATIVE a broker ADMIN with no agents row resolves to \"brokerage\" too", badmin?.data?.accessLevel === "brokerage", badmin?.data)
    const broker = await ws(BROKER, "broker", null)
    check("A1 POSITIVE CONTROL the harness answers: \"broker\" is \"brokerage\" (true before and after)", broker?.success === true && broker?.data?.accessLevel === "brokerage", broker)
    const agent = await ws(AGENT_U, "agent", "a-agent")
    check("A1 CONTROL an agent stays \"personal\" (the roster never widens an agent)", agent?.success === true && agent?.data?.accessLevel === "personal", agent?.data)
    const co = await ws(CO, "compliance_officer", null)
    check("A1 CONTROL a compliance officer is NOT widened to brokerage scope (held out of the books roster)", co?.data?.accessLevel === "personal", co?.data)
    const lead = await ws(LEAD, "agent", "a-lead")
    check("A1 CONTROL a team lead on the FACT (teams.team_lead_id) is \"team\"", lead?.data?.accessLevel === "team", lead?.data)
  } else check("A1 loadFinancialWorkspace loads", false, K.__err)

  const L = await load("app/dashboard/financials/financials-landing.tsx")
  const land = fn(L, "resolveFinancialsLanding")
  if (land) {
    const ok = (accessLevel: string, agentId: string | null) => ({ success: true, data: { agentId, brokerageId: B, accessLevel } })
    const r1 = land(ok("brokerage", null)), r2 = land(ok("system", null)), r3 = land(ok("team", "a-lead"))
    check(`A2 NEGATIVE brokerage and system access land on the brokerage view (${L.BROKERAGE_FINANCIALS_HREF}), whatever the agent row`,
      r1.kind === "redirect" && r1.to === L.BROKERAGE_FINANCIALS_HREF && r2.kind === "redirect" && r2.to === L.BROKERAGE_FINANCIALS_HREF && L.BROKERAGE_FINANCIALS_HREF === "/dashboard/financials/brokerage", [r1, r2])
    check(`A2 NEGATIVE team access lands on the team view (${L.TEAM_FINANCIALS_HREF})`, r3.kind === "redirect" && r3.to === L.TEAM_FINANCIALS_HREF && L.TEAM_FINANCIALS_HREF === "/dashboard/financials/team", r3)
    const refused = land({ success: false, error: "Brokerage identity verification failed" })
    check("A2 NEGATIVE a refused workspace read is \"unavailable\" with the reason — never the setup state", refused.kind === "unavailable" && /verification failed/.test(refused.reason), refused)
    check("A2 NEGATIVE a missing result, and an unknown access level, are refused too (fail closed)", land(null).kind === "unavailable" && land(ok("galaxy", "a-agent")).kind === "unavailable")
    check("A2 POSITIVE personal access with no agent record is the ONE no-agent-record state", land(ok("personal", null)).kind === "no_agent_record")
    const mine = land(ok("personal", "a-agent"))
    check("A2 POSITIVE personal access with an agent record lands on the agent's own page, with the kernel's tenant", mine.kind === "personal" && mine.agentId === "a-agent" && mine.brokerageId === B, mine)
    // The kernel's answer, end to end: the owner from A1 is routed to the books.
    if (lfw) { const o = await ws(OWNER, "broker_owner", null); const r = land(o); check("A2 END TO END the broker owner with no agents row is routed to the brokerage books, not a setup message", r.kind === "redirect" && r.to === "/dashboard/financials/brokerage", r) }
  } else check("A2 resolveFinancialsLanding exists", false, absent("app/dashboard/financials/financials-landing.tsx"))

  const pageTok = tokens("app/dashboard/financials/page.tsx"), pageCode = code("app/dashboard/financials/page.tsx")
  const BASE_SHAPE = `export default async function FinancialsPage() {\n  const context = await ensureAgentContextInPlace()\n  if (!context.agentId) {\n    return (<div>Finishing your account setup</div>)\n  }\n  const workspaceResult = await loadFinancialWorkspaceAction()\n`
  check("A3 POSITIVE CONTROL the finder flags the base shape (a return before the workspace is asked)", returnsBeforeWorkspace(blankStrings(stripComments(BASE_SHAPE))) === true)
  check("A3 NEGATIVE page.tsx asks loadFinancialWorkspaceAction BEFORE it returns anything", returnsBeforeWorkspace(pageTok) === false, returnsBeforeWorkspace(pageTok))
  check("A3 NEGATIVE page.tsx routes through resolveFinancialsLanding and never prints \"Finishing your account setup\"",
    /\bresolveFinancialsLanding\s*\(/.test(pageTok) && !/Finishing your account setup/.test(pageCode))
  check("A3 the three non-money landings are wired: redirect(landing.to), <FinancialsUnavailable reason=…>, <NoAgentRecordNotice />",
    /landing\.kind\s*===\s*"redirect"\s*\)\s*redirect\(\s*landing\.to\s*\)/.test(pageCode) && /landing\.kind\s*===\s*"unavailable"\s*\)\s*return\s*<FinancialsUnavailable\b/.test(pageCode) && /landing\.kind\s*===\s*"no_agent_record"\s*\)\s*return\s*<NoAgentRecordNotice\b/.test(pageCode))

  const N = L
  if (fn(N, "FinancialsUnavailable") && fn(N, "NoAgentRecordNotice")) {
    const u = visible(render(h(N.FinancialsUnavailable, { reason: "Missing brokerage context" })))
    check("A4 NEGATIVE the refused read renders an honest could-not-load with its reason and an h1 — never the setup line",
      /<h1\b/.test(render(h(N.FinancialsUnavailable, { reason: "x" }))) && /couldn.t load your financials/i.test(u) && /Missing brokerage context/.test(u) && !/Finishing your account setup|refresh in a moment/i.test(u), u)
    const n = visible(render(h(N.NoAgentRecordNotice, {})))
    check("A4 POSITIVE the no-agent-record notice says what is true (no agent record, so no earnings) and has an h1", /No earnings to show/.test(n) && /isn.t linked to an agent record/.test(n) && !/refresh in a moment/i.test(n), n)
  } else check("A4 the notices render", false, absent("FinancialsUnavailable / NoAgentRecordNotice"))

  // ═══ B. OWNER RULING — NO OTHER AGENT'S PAYOUT ════════════════════════════════════════════════════════════════════════
  section("B · an agent-scoped view shows the agent's own split, never another agent's payout")
  const own = fn(L, "ownSplitOf")
  if (own) {
    const deal = [{ agent_id: "a-other", agent_amount: 9100, status: "paid" }, { agent_id: "a-agent", agent_amount: 6020, status: "pending" }]
    const pick = own(deal, "a-agent")
    check("B1 NEGATIVE on a deal with two participants' splits (the other agent's FIRST), the agent sees their own 6,020 — not the 9,100", pick?.agent_amount === 6020 && pick?.agent_id === "a-agent", pick)
    check("B1 NEGATIVE a deal where the agent has no split shows NO amount (null), never the other participant's", own([deal[0]], "a-agent") === null)
    check("B1 CONTROL no agent id → nothing (fail closed)", own(deal, null) === null && own(deal, "") === null)
  } else check("B1 ownSplitOf exists", false, absent("ownSplitOf"))
  check("B2 POSITIVE CONTROL the finder flags the base expression `tx.commission_splits?.[0]?.status` / `commission_splits[0].agent_amount`",
    indexesFirstSplit("x = tx.commission_splits?.[0]?.status") && indexesFirstSplit("formatCurrency(tx.commission_splits[0].agent_amount || 0)") && !indexesFirstSplit("ownSplitOf(tx.commission_splits, agentId)"))
  check("B2 NEGATIVE the agent page never reads a deal's split by position", !indexesFirstSplit(pageTok))
  check("B2 NEGATIVE the deal read filters the embedded splits to the caller's agent id and asks for agent_id, and the page picks with ownSplitOf",
    /\.eq\(\s*"commission_splits\.agent_id"\s*,\s*agentId\s*\)/.test(pageCode) && /commission_splits\s*\(\s*agent_id\s*,/.test(pageCode) && /\bownSplitOf\s*\(/.test(pageTok))
  const ownKeyed = (pageCode.match(/\.eq\(\s*"agent_id"\s*,\s*agentId\s*\)/g) ?? []).length
  check(`B3 every money read on the agent page is keyed on the caller's own agent id (${ownKeyed} reads, ≥ 3: splits, pending payouts, deals)`, ownKeyed >= 3)

  // ═══ C. THE BROKERAGE BOOKS ══════════════════════════════════════════════════════════════════════════════════════════
  section("C · the brokerage books: named, scoped, an intentional empty state, no invented $0")
  const BH = L
  const bstate = fn(BH, "brokerageBooksState")
  if (bstate && fn(BH, "BrokerageNoClosingsYet") && fn(BH, "BrokerageBooksHeader")) {
    check("C1 NEGATIVE 0 closed transactions → the empty state; 4 → the books", bstate({ count: 0 }) === "empty" && bstate({ count: 4 }) === "books")
    check("C1 NEGATIVE a refused or missing count is \"unknown\" — never \"no closed transactions\" (fail closed)", bstate({ count: 0, error: { message: "permission denied" } }) === "unknown" && bstate({ count: null }) === "unknown")
    const empty = render(h(BH.BrokerageNoClosingsYet, { brokerageName: "Quietwater Realty" }))
    const ev = visible(empty)
    check("C2 NEGATIVE the empty brokerage names itself, says what will appear, offers \"Open a transaction\" and \"Set up commission plans\" — and prints no $0",
      /No closed transactions yet at Quietwater Realty/.test(ev) && /appear here as soon as a deal closes/.test(ev) && /href="\/dashboard\/transactions"/.test(empty) && /href="\/dashboard\/financials\/agreements"/.test(empty) && /Open a transaction/.test(ev) && /Set up commission plans/.test(ev) && !/\$0/.test(ev), ev)
    const hdr = render(h(BH.BrokerageBooksHeader, { brokerageName: "Larkhaven Realty Group", scope: "whole", activeAgents: 6 }))
    check("C2 POSITIVE the books header is an h1 naming the brokerage, with the whole-brokerage scope line",
      /<h1\b[^>]*>Financials<span[^>]*> — Larkhaven Realty Group<\/span><\/h1>/.test(hdr) && visible(hdr).includes(BH.WHOLE_BROKERAGE_SCOPE) && /6 active agents/.test(visible(hdr)), hdr.slice(0, 300))
    const unconfirmed = visible(render(h(BH.BrokerageBooksHeader, { brokerageName: "Larkhaven Realty Group", scope: "unconfirmed" })))
    check("C2 CONTROL a refused books-authority read never claims a scope it could not confirm", unconfirmed.includes(BH.UNCONFIRMED_BOOKS_SCOPE) && !unconfirmed.includes(BH.OFFICE_BOOKS_SCOPE) && !unconfirmed.includes(BH.WHOLE_BROKERAGE_SCOPE))
  } else check("C1 the brokerage books header and its empty state exist", false, absent("brokerageBooksState / BrokerageNoClosingsYet"))
  const bp = code("app/dashboard/financials/brokerage/page.tsx")
  const ZERO_FMT = /if\s*\(\s*val\s*==\s*null\s*\)\s*return\s*"\$0"/
  check("C3 POSITIVE CONTROL the finder flags the base formatter (`if (val == null) return \"$0\"`)", ZERO_FMT.test(`const formatCurrency = (val) => {\n  if (val == null) return "$0"\n}`))
  check("C3 NEGATIVE the brokerage page never invents $0 for a figure with no row behind it", bp.length > 0 && !ZERO_FMT.test(bp) && /if\s*\(\s*val\s*==\s*null\s*\)\s*return\s*"—"/.test(bp))
  const emptyAt = bp.search(/if\s*\(\s*booksState\s*===\s*"empty"\s*\)/), firstTile = bp.indexOf("GCI MTD")
  check("C3 NEGATIVE the empty brokerage returns its empty state BEFORE any KPI tile, from a count whose error is read (brokerageBooksState)",
    emptyAt > 0 && firstTile > emptyAt && /brokerageBooksState\(\s*\{\s*count:\s*closedRes\.count\s*,\s*error:\s*closedRes\.error\s*\}\s*\)/.test(bp), { emptyAt, firstTile })
  const strip = code("app/dashboard/financials/components/os/financial-command-strip.tsx")
  check("C3 the shared command strip prints \"—\" for a figure the caller did not supply, and the books page no longer hard-codes Pending 0",
    /:\s*"—"\s*$/m.test(strip.slice(strip.indexOf("const formatCurrency"), strip.indexOf("const formatCurrency") + 400)) && !/pendingCommissions:\s*0\b/.test(bp))

  // ═══ D. ACADEMY ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · Academy: a category with no course is being prepared; nothing assigned is not 0%")
  const CC = await load("app/academy/components/os/academy-command-strip.tsx")
  check("D1 POSITIVE CONTROL the finder flags the base count line `{count} resources`", printsZeroResources(`<p className="text-sm">{count} resources</p>`))
  check("D1 NEGATIVE neither the Academy page nor its category card prints `{count} resources`",
    !printsZeroResources(code("app/academy/page.tsx")) && !printsZeroResources(code("app/academy/components/os/academy-command-strip.tsx")))
  if (fn(CC, "CategoryCard") && fn(CC, "categoryCountLabel")) {
    const icon = (p: any) => h("svg", p)
    const zero = visible(render(h(CC.CategoryCard, { icon, title: "Video Training", count: 0, description: "Watch and learn" })))
    check("D1 NEGATIVE a category with no course reads \"Course being prepared\" (owner ruling), never \"0 resources\"", /Course being prepared/.test(zero) && !/\b0 resources\b/.test(zero), zero)
    const three = visible(render(h(CC.CategoryCard, { icon, title: "SOPs & Guides", count: 3, description: "Step-by-step procedures" })))
    check("D1 POSITIVE a category with courses still counts them (3 resources; 1 resource)", /3 resources/.test(three) && /Step-by-step procedures/.test(three) && CC.categoryCountLabel(1) === "1 resource", three)
    const page = code("app/academy/page.tsx")
    check("D1 the Academy page mounts the shared card for all three categories", (page.match(/<CategoryCard\b/g) ?? []).length === 3 && /import\s*\{\s*CategoryCard\s*\}\s*from\s+"@\/app\/academy\/components\/os\/academy-command-strip"/.test(page))
  } else check("D1 CategoryCard is a component of its own (beside the hero strip)", false, absent("CategoryCard in app/academy/components/os/academy-command-strip.tsx"))
  const ST = await load("app/academy/components/os/academy-command-strip.tsx")
  if (fn(ST, "AcademyCommandStrip")) {
    const props = { agentName: "Jordan Reyes", currentPoints: 0, currentTier: "Unranked", onGenerateLearningPath: () => {}, generating: false }
    const none = visible(render(h(ST.AcademyCommandStrip, { ...props, completedCount: 0, totalContent: 0 })))
    check("D2 NEGATIVE with nothing assigned the hero says \"No courses assigned yet\" — no 0% bar, no \"0/0\"", /No courses assigned yet/.test(none) && !/\b0%/.test(none) && !/0\/0/.test(none), none)
    const some = visible(render(h(ST.AcademyCommandStrip, { ...props, completedCount: 1, totalContent: 4 })))
    check("D2 POSITIVE with courses assigned the bar and the count are back (25%, 1/4)", /25%/.test(some) && /1\/4 resources completed/.test(some), some)
  } else check("D2 the command strip loads", false, ST.__err)

  // ═══ E. VIDEO LIBRARY ════════════════════════════════════════════════════════════════════════════════════════════════
  section("E · Video library: the YouTube queue waits for an approved video; one Create video; one empty state")
  const BASE_BUTTON = `<Button variant="outline" onClick={() => { void handleQueueYouTube() }}>\n  <Share2 className="h-4 w-4 mr-2" />\n  Send approved videos to YouTube\n</Button>`
  check("E1 POSITIVE CONTROL the finder flags the base button (no `disabled`)", youtubeButtonNeverDisabled(BASE_BUTTON) === true)
  const libPage = code("app/dashboard/videos/library/page.tsx"), libHeader = code("app/components/features/video/VideosDashboard.tsx")
  const holder = libHeader.includes("Send approved videos to YouTube") ? libHeader : libPage
  check("E1 NEGATIVE the YouTube queue button carries `disabled`", youtubeButtonNeverDisabled(holder) === false, youtubeButtonNeverDisabled(holder))
  const VH = await load("app/components/features/video/VideosDashboard.tsx")
  if (fn(VH, "VideoLibraryHeader") && fn(VH, "youtubeQueueGate")) {
    const ytButton = (html: string) => { const at = html.indexOf("Send approved videos to YouTube"); const open = html.lastIndexOf("<button", at); return html.slice(open, html.indexOf(">", open) + 1) }
    // PIN MOVED (wave 159 round QZ, lane TC): the gate reads FINISHED videos from the queue's own status read
    // (app/actions/youtube-backfill.ts youtubeQueueStatusAction), not the approved-SCRIPT count, which left the button enabled
    // beside "No AI video made yet". Same rule — with nothing to send the button is disabled and says why — on the true count;
    // lane TC's own NEGATIVEs (test:wave159-tc V1) hold the script/video split.
    const ready = (n: number) => ({ success: true, canQueue: true, finishedVideos: n, notYetQueued: n })
    const zero = render(h(VH.VideoLibraryHeader, { approvedScripts: 0, queueStatus: ready(0), onCreate: () => {}, onQueueYouTube: () => {} }))
    check("E2 NEGATIVE with 0 finished approved videos the queue button is disabled and says why (APPROVE_FIRST_HINT)", /\bdisabled=""/.test(ytButton(zero)) && visible(zero).includes(VH.APPROVE_FIRST_HINT) && /^Approve a script/.test(VH.APPROVE_FIRST_HINT), ytButton(zero))
    const two = render(h(VH.VideoLibraryHeader, { approvedScripts: 2, queueStatus: ready(2), onCreate: () => {}, onQueueYouTube: () => {} }))
    check("E2 POSITIVE with 2 finished approved videos the button is enabled and the hint is gone", !/\sdisabled=""/.test(ytButton(two)) && !visible(two).includes(VH.APPROVE_FIRST_HINT), ytButton(two))
    check("E2 CONTROL the gate itself: 0 finished / a refused read → disabled, 1 → enabled", VH.youtubeQueueGate(ready(0), 0).disabled && VH.youtubeQueueGate({ success: false, error: "x" }, 0).disabled && !VH.youtubeQueueGate(ready(1), 1).disabled)
    const zv = visible(zero)
    check("E3 the header's one create label is \"Create video\", and it comes first", zv.indexOf("Create video") >= 0 && zv.indexOf("Create video") < zv.indexOf("Send approved videos") && VH.CREATE_VIDEO_LABEL === "Create video")
    const empty = render(h(VH.VideoLibraryEmptyState, { onCreate: () => {} }))
    check("E3 one empty state with ONE button (\"Create video\") and the how-a-video-gets-made copy — not \"No scripts found\"",
      (empty.match(/<button\b/g) ?? []).length === 1 && visible(empty).includes(VH.VIDEO_LIBRARY_EMPTY_COPY) && /fair-housing-checked/.test(VH.VIDEO_LIBRARY_EMPTY_COPY) && !/No scripts found|Create Script/.test(visible(empty)))
  } else check("E2 the library header renders", false, VH.__err ?? absent("VideoLibraryHeader in app/components/features/video/VideosDashboard.tsx"))
  // PIN MOVED (wave 159 round QZ, lane FQ6): the filter card's className gained `py-0` (no dead band above its inputs). Same
  // assertion: the filter card is rendered only when scripts.length > 0.
  check("E3 NEGATIVE the library page no longer says \"No scripts found\" / \"Create Script\", and hides the filter card at 0 scripts",
    !/No scripts found|\bCreate Script\s*(?:<|$)|>\s*Create Video\s*</m.test(libPage) && /\{\s*scripts\.length\s*>\s*0\s*&&\s*\(\s*<Card className="mb-6 py-0">/.test(libPage))
  check("E3 POSITIVE CONTROL the label finder flags the base empty state and header, and passes the variation dialog's title",
    /No scripts found|\bCreate Script\s*(?:<|$)|>\s*Create Video\s*</m.test(`<h3>No scripts found</h3>\n<Button>\n  Create Script\n</Button>`) && /\bCreate Script\s*(?:<|$)|>\s*Create Video\s*</m.test(`<Button>\n  Create Script\n</Button>`) &&
    !/No scripts found|\bCreate Script\s*(?:<|$)|>\s*Create Video\s*</m.test(`<DialogTitle>Create Script Variation</DialogTitle>`))
  const vd = tokens("app/components/features/video/VideosDashboard.tsx"), vdCode = code("app/components/features/video/VideosDashboard.tsx")
  check("E4 NEGATIVE the AI Videos card no longer repeats the header's Create and the tab row's Library / Pipeline / Analytics buttons",
    vd.length > 0 && !/"\/dashboard\/videos\/create"/.test(vdCode) && !/"\/dashboard\/videos\/analytics"/.test(vdCode) && !/>\s*(Library|Pipeline|Analytics|Create)\s*</.test(vdCode))
  check("E4 the AI Videos card shares the stats row (no max-w-md column with a blank block beside it)", !/max-w-md">\s*<VideosDashboard/.test(libPage) && /lg:grid-cols-3/.test(libPage))

  // ═══ F. SUPPORT ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("F · Support: New ticket from the Help Center; the empty knowledge base says so")
  const HC = await load("app/dashboard/help/help-client.tsx")
  if (fn(HC, "HelpCenterClient")) {
    const html = render(h(HC.HelpCenterClient, { brokerageName: "Larkhaven Realty Group", supportEmail: "hello@larkhaven.example", supportPhone: "(555) 010-2200", initialArticles: [], initialTickets: [], ticketsError: null, canRaiseWithPlatform: false }))
    const v = visible(html)
    check("F1 NEGATIVE the Help Center tab (open by default) offers \"New ticket\" — base: only inside My Tickets", /New ticket/.test(v), v.slice(0, 300))
    check("F1 NEGATIVE before any search the empty knowledge base says so — not \"No help articles found. Try a different search\"",
      /hasn.t published help articles yet/.test(v) && !/No help articles found/.test(v), v.slice(0, 600))
    check("F1 the header no longer spends half a phone on \"Back to Dashboard\"; Fraud & Trust is its own resource card", !/Back to Dashboard/.test(v) && /href="\/dashboard\/fraud-network"/.test(html))
  } else check("F1 the help client renders", false, HC.__err)
  const empt = fn(HC, "helpArticlesEmptyCopy")
  if (empt) check("F2 POSITIVE after a search that matched nothing, the copy names the search", /No help articles match "escrow"/.test(empt("escrow")) && /raise a ticket/.test(empt(null)))
  else check("F2 helpArticlesEmptyCopy exists", false, absent("helpArticlesEmptyCopy"))

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_FG_PASS" : "WAVE159_FG_FAIL")
  console.log("BLIND SPOTS: the pages themselves are async server components / client pages behind auth and are not rendered whole —")
  console.log("  their routing, ordering and reads are judged on comment-stripped source (A3, B2, B3, C3, E3, E4); the kernel is driven")
  console.log("  against an in-memory client that answers eq / is / in only. Layout (wrapping, gutters, composition) is re-judged on")
  console.log("  the integrator's fresh captures, not here.")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
