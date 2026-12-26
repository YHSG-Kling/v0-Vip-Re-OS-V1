/**
 * WAVE 159 ROUND QZ — SCREEN LANE R5 (plans in score-S7.md) GUARD: seven screens say what they know, and only that.
 *
 * From the independent reviewers' scores of the running app (scores-after/score-S7.md — onboarding, communications,
 * intelligence, vendor-portal, lender-portal, title-portal, mobile-contacts).
 *
 *   A. RSC PROPS     the vendor, lender and title dashboards are RENDERED (the page function runs against a fake database) and
 *                    their element trees walked: no plain function may reach a client component or a DOM element from a
 *                    server tree (the vendor-portal capture defect — `onCompleteAction={async () => fetch(…)}` handed to a
 *                    "use client" panel). Server actions ("use server" modules, inline "use server" bodies) are allowed.
 *   B. VENDOR        an unlinked or unreadable vendor seat gets a sentence and a next step, never a dashboard built on a
 *                    users.id posing as a vendors.id.
 *   C. LENDER        the lender seat resolves through lender-linkage; zero shared deals is ONE empty state; no constant
 *                    "Pending Approvals"; "no decision yet" is "—", not 0%; the brief's CTA opens the lender's own file.
 *   D. TITLE         every count comes from the files assigned to THIS title company (the KPI read every RLS-visible deal); the
 *                    buckets sum to the total; "issues not checked" is said, not shown as clear.
 *   E. PORTAL PANELS doc status without "0/0 Complete"; active-file links go to routes that exist.
 *   F. ONBOARDING    a broker owner gets their agents' progress and the doors to it — no raw role key; an empty tenant is told
 *                    to invite an agent; a refused roster read is said as one.
 *   G. COMMUNICATIONS the average reply time is computed (THE ONE reply-gap rule), "—" when none; enrollments are tenant-scoped;
 *                    empty panels name the cause and the next step; the bar folds into "More".
 *   H. INTELLIGENCE  no default 50/100, no 0% accuracy of nothing, "All clear" only after a check ran, no raw entity id, the
 *                    owner sees top agents instead of an agent's points card, the empty board says so, one nav layer.
 *   I. MOBILE        the field list reads the CRM's scoped loader, sorts A–Z, shows each contact once, never nests a link in a
 *                    link, honors do-not-contact, and searches server-side (a GET form, ?q=).
 *
 * Every NEGATIVE is red at base-qz3 (A's function-prop negative at base-qz2 — the root fix landed upstream in 4850da18f,
 * before base-qz3) and every positive control proves the finder still sees what it looks for. The one row green at base
 * on purpose is labeled "invariant (holds at base too …)".
 *
 * Run WITHOUT --conditions=react-server (as its npm script does): that condition resolves React's server build, which has
 * no useState, so the "use client" components this guard renders to HTML could not render under it.
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-r5-s7-guard.ts
 * At base:      W159R5S7_ROOT=<base tree> npx tsx scripts/wave159-r5-s7-guard.ts
 * Last lines:   N passed, M failed · WAVE159_R5S7_PASS | WAVE159_R5S7_FAIL · BLIND SPOTS
 * Writes nothing. No live database, no provider, no model, no network.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, dirname } from "node:path"
import { blankComments } from "./strip-comments"

const ROOT = process.env.W159R5S7_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}

// ── the fake database (one per scenario) ─────────────────────────────────────────────────────────────────────────────────
type Tables = Record<string, any[]>
const EMBED_TABLE_FK: Record<string, string> = {
  vendors: "vendor_id", transactions: "transaction_id", contacts: "contact_id", users: "user_id", brokerages: "brokerage_id",
  campaign_sequences: "sequence_id", behavioral_patterns: "pattern_id",
}
const FK_TABLE: Record<string, string> = { contact_id: "contacts", transaction_id: "transactions", vendor_id: "vendors", user_id: "users" }
/** Top-level embeds of a PostgREST select: `alias:target!hint(…)`. Nested embeds are not resolved (blind spot). */
function topLevelEmbeds(sel: string): Array<{ key: string; table: string; fk: string; inner: boolean }> {
  const out: Array<{ key: string; table: string; fk: string; inner: boolean }> = []
  let depth = 0, tok = ""
  for (const ch of sel) {
    if (ch === "(") {
      if (depth === 0) {
        const t = tok.trim(); tok = ""
        const [aliasPart, targetPart] = t.includes(":") ? t.split(":") : [null, t]
        const [target, hint] = String(targetPart).split("!")
        const table = target.endsWith("_id") ? FK_TABLE[target] ?? target : target
        const fk = target.endsWith("_id") ? target : EMBED_TABLE_FK[target] ?? `${target.replace(/s$/, "")}_id`
        out.push({ key: (aliasPart ?? target).trim(), table, fk, inner: hint === "inner" })
      }
      depth++
    } else if (ch === ")") depth--
    else if (depth === 0) { if (ch === ",") tok = ""; else tok += ch }
  }
  return out
}
function fakeDb(tables: Tables, opts: { refuse?: string[]; user?: any } = {}) {
  const calls: Array<{ table: string; ops: any[] }> = []
  const refuse = new Set(opts.refuse ?? [])
  const from = (table: string) => {
    const ops: any[] = []
    let single: "single" | "maybe" | null = null, head = false, wantCount = false, write = false
    const exec = () => {
      calls.push({ table, ops })
      if (refuse.has(table)) return { data: null, error: { message: `permission denied for table ${table}`, code: "42501" }, count: null }
      if (write) return { data: null, error: null, count: null }
      let rows = (tables[table] ?? []).map((r) => ({ ...r }))
      const sel = ops.find((o) => o[0] === "select")
      if (sel && typeof sel[1] === "string") {
        for (const e of topLevelEmbeds(sel[1])) {
          rows = rows.map((r) => ({ ...r, [e.key]: (tables[e.table] ?? []).find((x) => x.id === r[e.fk]) ?? null }))
          if (e.inner) rows = rows.filter((r) => r[e.key] !== null)
        }
      }
      const get = (r: any, col: string) => (col.includes(".") ? col.split(".").reduce((o: any, k) => (o == null ? undefined : o[k]), r) : r[col])
      for (const [op, col, a, b] of ops) {
        if (op === "eq") rows = rows.filter((r) => get(r, col) === a)
        else if (op === "neq") rows = rows.filter((r) => get(r, col) !== a)
        else if (op === "in") rows = rows.filter((r) => (a as any[]).includes(get(r, col)))
        else if (op === "is") rows = rows.filter((r) => (get(r, col) ?? null) === a)
        else if (op === "not" && a === "is") rows = rows.filter((r) => (get(r, col) ?? null) !== b)
        else if (op === "gte") rows = rows.filter((r) => get(r, col) >= a)
        else if (op === "lte") rows = rows.filter((r) => get(r, col) <= a)
        else if (op === "gt") rows = rows.filter((r) => get(r, col) > a)
        else if (op === "lt") rows = rows.filter((r) => get(r, col) < a)
      }
      const lim = ops.find((o) => o[0] === "limit")
      if (lim) rows = rows.slice(0, lim[1])
      if (head) return { data: null, error: null, count: rows.length }
      if (single === "maybe") return rows.length > 1 ? { data: null, error: { message: "multiple rows", code: "PGRST116" } } : { data: rows[0] ?? null, error: null }
      if (single === "single") return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: "not one row", code: "PGRST116" } }
      return { data: rows, error: null, count: wantCount ? rows.length : null }
    }
    const b: any = new Proxy({}, {
      get(_t, prop: string) {
        if (prop === "then") return (res: any, rej: any) => Promise.resolve().then(exec).then(res, rej)
        if (prop === "maybeSingle") return () => { single = "maybe"; return b }
        if (prop === "single") return () => { single = "single"; return b }
        return (...args: any[]) => {
          ops.push([prop, ...args])
          if (prop === "select" && args[1]?.head) head = true
          if (prop === "select" && args[1]?.count) wantCount = true
          if (["insert", "update", "upsert", "delete"].includes(prop)) write = true
          return b
        }
      },
    })
    return b
  }
  return {
    from, calls,
    rpc: async () => ({ data: null, error: null }),
    auth: { getUser: async () => ({ data: { user: opts.user ?? null }, error: null }) },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) },
  }
}

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__R5 = { React: null as any, db: null as any, pathname: "/", calls: [] as any[], vendorJobs: [] as any[], brief: null as any,
  agentCtx: null as any, trust: null as any, valueDash: null as any, patterns: [] as any[], accuracy: null as any, rankings: [] as any[],
  contactsResult: null as any }
const S = "globalThis.__R5"
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const SREF = (name: string, body: string) =>
  `export const ${name} = Object.assign(${body}, { $$typeof: Symbol.for("react.server.reference"), $$id: "guard#${name}" })`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.db } export async function createServerClient(){ return ${S}.db }`,
  "@/lib/supabase/client": `export function createClient(){ return ${S}.db }`,
  "next/headers": `export async function headers(){ return new Map([["user-agent", "wave159-r5-guard"]]) } export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){} } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export function unstable_cache(f){ return f }",
  "next/navigation": `export function redirect(u){ const e = new Error("NEXT_REDIRECT " + u); e.digest = "NEXT_REDIRECT;" + u; throw e } export function notFound(){ throw new Error("NEXT_NOT_FOUND") } export function useRouter(){ return { push(){}, replace(){}, refresh(){}, prefetch(){}, back(){} } } export function usePathname(){ return ${S}.pathname } export function useSearchParams(){ return new URLSearchParams() }`,
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "@/lib/ai/models": `const no = async () => { throw new Error("model seam") }; export const AI_TASK_ROUTING = {}; export function modelIdentityFor(){ return { provider: "fixture", model: "fixture" } } export function selectModelForTask(){ return "fixture" } export class AIFairUseError extends Error {} export const generateAIResponse = no, generateObjectRouted = no, generateTextRouted = no, streamTextRouted = no, generateSimpleText = no, generatePublicContent = no, generateOutboundMessage = no`,
}
const BRIEF = `export async function generateUserTypeBrief(){ return ${S}.brief }`
const SCOPED: Array<{ parent: RegExp; spec: string; code: string }> = [
  // The vendor page's loaders are fixtures (their own guards drive them); this guard judges what the PAGE hands its panels.
  { parent: /app\/vendor\/dashboard\/page\.tsx$/, spec: "@/app/actions/vendor-marketplace", code: SREF("getAllVendorBookings", "async () => []") },
  { parent: /app\/vendor\/dashboard\/page\.tsx$/, spec: "@/app/actions/vendor-portal", code: SREF("getVendorJobs", `async () => ${S}.vendorJobs`) },
  { parent: /app\/vendor\/dashboard\/page\.tsx$/, spec: "@/app/actions/vendor-payments",
    code: SREF("getVendorEarningsSummary", "async () => ({ invoices: [], paidOutAmount: 0, pendingAmount: 0, availableAmount: 0 })") },
  { parent: /app\/(vendor|lender|title)\/dashboard\/page\.tsx$/, spec: "@/lib/intelligence/user-type-briefs", code: BRIEF },
  // The intelligence page's loaders: fixtures that RECORD what they were asked (an agent id of null must never be asked for).
  { parent: /app\/dashboard\/intelligence\/page\.tsx$/, spec: "@/lib/identity/get-agent-context", code: `export async function getAgentContext(){ return ${S}.agentCtx }` },
  { parent: /app\/dashboard\/intelligence\/page\.tsx$/, spec: "@/app/actions/analytics",
    code: `${SREF("loadValueDrivenDashboard", `async (id) => { ${S}.calls.push(["loadValueDrivenDashboard", id]); return ${S}.valueDash }`)}
${SREF("calculateTrustCapital", `async (id) => { ${S}.calls.push(["calculateTrustCapital", id]); if (${S}.trust === "throw") throw new Error("refused"); return ${S}.trust }`)}` },
  { parent: /app\/dashboard\/intelligence\/page\.tsx$/, spec: "@/app/actions/pattern-actions",
    code: `${SREF("getActivePatterns", `async () => ${S}.patterns`)}
${SREF("getPatternAccuracyStats", `async () => ${S}.accuracy`)}` },
  { parent: /app\/dashboard\/intelligence\/page\.tsx$/, spec: "@/app/actions/gamification",
    code: `${SREF("getLeaderboard", `async (p) => ({ ok: true, rankings: ${S}.rankings, currentAgentId: null, brokerageId: "b", scope: "brokerage", metricType: "points", periodLabel: p?.periodLabel })`)}
${SREF("getAgentPointsAndTier", `async (id) => { ${S}.calls.push(["getAgentPointsAndTier", id]); return { agentId: id, agentName: "", points: 0, currentTierId: "unranked", currentTier: "Unranked", nextTier: "Bronze", pointsToNextTier: 500, progressPercent: 0, underStrain: false } }`)}
${SREF("getAgentBadges", `async (id) => { ${S}.calls.push(["getAgentBadges", id]); return { ok: true, badges: [] } }`)}` },
  { parent: /app\/dashboard\/intelligence\/page\.tsx$/, spec: "@/lib/intelligence/feedback-aggregator",
    code: `export async function getWeeklyMetrics(){ return { totalFeedback: 0, positiveCount: 0, negativeCount: 0, avgRating: 0, editedCount: 0, rejectedCount: 0 } }` },
  { parent: /app\/mobile\/contacts\/page\.tsx$/, spec: "@/app/actions/contacts",
    code: SREF("getContacts", `async (p) => { ${S}.calls.push(["getContacts", p]); return ${S}.contactsResult }`) },
]
/** The server actions this guard DRIVES for real; every other app/actions module is a stub of its exports. */
const DRIVE = ["app/actions/communications.ts"].map((p) => pathToFileURL(join(ROOT, p)).href)
const ACTIONS_DIR = pathToFileURL(join(ROOT, "app/actions/")).href
const USE_SERVER = /^\s*["']use server["']/
const USE_CLIENT = /^\s*["']use client["']/
function actionStub(file: URL): string {
  const src = readFileSync(file, "utf8")
  const isServer = USE_SERVER.test(blankComments(src))
  const names = new Set<string>()
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  const body = `async () => ({ ok: false, success: false, error: "guard stub" })`
  // A "use server" module's exports are server references — legitimate props of a client component. A module WITHOUT the
  // directive is not, so its stubs stay plain functions and the walk below would flag one handed to a client.
  return [...names].map((n) => (isServer ? SREF(n, body) : `export const ${n} = ${body}`)).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
function absPath(abs: string): string | null {
  for (const c of [abs, `${abs}.ts`, `${abs}.tsx`, `${abs}/index.ts`, `${abs}/index.tsx`]) if (existsSync(c) && !statSync(c).isDirectory()) return c
  return null
}
/** The first-party file a specifier names, the way the resolve hook below maps it (tsconfig paths, relative imports). */
function firstParty(spec: string, fromFile: string): string | null {
  if (spec.startsWith("@/components/")) return aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)
  if (spec.startsWith("@/")) return aliasPath(spec.slice(2))
  if (spec.startsWith(".")) return absPath(join(dirname(fromFile), spec))
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const parent = decodeURIComponent(String(ctx?.parentURL ?? "")).split("?")[0]
    for (const s of SCOPED) if (s.spec === spec && s.parent.test(parent)) return { url: dataUrl(s.code), shortCircuit: true }
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    let target = spec
    if (spec.startsWith("@/components/")) { const a = aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`); if (a) target = pathToFileURL(a).href }
    else if (spec.startsWith("@/")) { const a = aliasPath(spec.slice(2)); if (a) target = pathToFileURL(a).href }
    const r = next(target, ctx)
    const path = String(r?.url ?? "").split("?")[0]
    if (path.startsWith(ACTIONS_DIR) && /\.tsx?$/.test(path) && !DRIVE.includes(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
globalThis.fetch = (async (u: unknown) => { throw new Error(`network refused in proof: ${String(u).slice(0, 80)}`) }) as typeof fetch
const load = async (p: string): Promise<any> => {
  if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }
  try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } }
}
const src = (p: string) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), "utf8") : "")
const code = (p: string) => blankComments(src(p))
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim()
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)

// ── the RSC prop walk ──────────────────────────────────────────────────────────────────────────────────────────────────────
const clientTypes = new Set<any>(), serverTypes = new Set<any>()
const scanned = new Set<string>()
/** Register every component a first-party .tsx module graph exports, split by its "use client" directive. The module is
 *  imported by the SAME file URL the page's own imports resolve to, so the exported function IS the element type. */
async function registerComponents(file: string, depth = 0): Promise<void> {
  if (scanned.has(file) || depth > 4) return
  scanned.add(file)
  for (const m of blankComments(readFileSync(file, "utf8")).matchAll(/\bimport\s+(?!type\b)[^'";]*?\bfrom\s*["']([^"']+)["']/g)) {
    const f = firstParty(m[1], file)
    if (!f || !f.endsWith(".tsx") || f.includes("/app/actions/")) continue
    const isClient = USE_CLIENT.test(blankComments(readFileSync(f, "utf8")))
    let mod: any
    try { mod = await import(pathToFileURL(f).href) } catch { continue }
    for (const v of Object.values(mod)) if (typeof v === "function" || (v && typeof v === "object" && (v as any).$$typeof)) (isClient ? clientTypes : serverTypes).add(v)
    if (!isClient) await registerComponents(f, depth + 1)
  }
}
const SERVER_REF = Symbol.for("react.server.reference")
const isServerAction = (f: any) =>
  f?.$$typeof === SERVER_REF || /^[^{]*\{\s*["']use server["']/.test(Function.prototype.toString.call(f))
/** Every function prop that would reach a client component or a DOM element from this server tree. */
async function functionPropsInTree(node: any, out: string[], trail = "page", depth = 0): Promise<void> {
  if (depth > 80 || node == null || typeof node !== "object") return
  if (Array.isArray(node)) { for (const n of node) await functionPropsInTree(n, out, trail, depth + 1); return }
  if (typeof node.then === "function") { await functionPropsInTree(await node, out, trail, depth + 1); return }
  const t = node.type
  if (t === undefined) return
  const props = node.props ?? {}
  const name = typeof t === "string" ? t : typeof t === "symbol" ? "Fragment" : (t.displayName || t.name || t.render?.name || t.type?.name || "anonymous")
  const flag = (kind: string) => {
    for (const [k, v] of Object.entries(props)) if (k !== "children" && typeof v === "function" && !isServerAction(v)) out.push(`${trail} > <${name}> (${kind}) prop "${k}"`)
  }
  const walkChildren = async () => {
    for (const [k, v] of Object.entries(props)) if (k === "children" || (v && typeof v === "object")) await functionPropsInTree(v, out, `${trail} > ${name}`, depth + 1)
  }
  if (typeof t === "string") { flag("DOM element"); await walkChildren(); return }
  if (clientTypes.has(t)) { flag("client component"); await walkChildren(); return }
  if (serverTypes.has(t)) {
    let rendered: any
    try {
      rendered = typeof t === "function" ? await t(props) : t.render ? t.render(props, null) : typeof t.type === "function" ? await t.type(props) : null
    } catch { await walkChildren(); return }
    await functionPropsInTree(rendered, out, `${trail} > ${name}`, depth + 1)
    return
  }
  await walkChildren() // a library component, a stub, a Fragment: opaque — its children are still the server's
}

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const B1 = id(1), U_V = id(11), U_L = id(12), U_T = id(13), U_OWN = id(14), U_AG = id(15)
const V1 = id(21), L1 = id(22), T1 = id(23), A1 = id(31), A2 = id(32)
const userOf = (uid: string) => ({ id: uid, email: `seat-${uid.slice(-2)}@example.test` })
const deals = (n: number) => Array.from({ length: n }, (_, i) => ({
  id: id(100 + i), brokerage_id: B1, status: i === 0 ? "pending" : i % 3 === 0 ? "closed" : "under_contract",
  property_address: `${100 + i} Harbor Way`, deal_name: null, closing_date: new Date(Date.now() + (i + 2) * 86_400_000).toISOString().slice(0, 10),
  created_at: new Date(Date.now() - i * 86_400_000).toISOString(), transaction_type: "purchase",
}))

async function main() {
  console.log(`WAVE 159 ROUND QZ — SCREEN LANE R5 GUARD  root: ${AT_BASE ? ROOT : "worktree"}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__R5.React = React
  G.React = React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  /** Run a page function against `db`, signed in as `user`; return its tree and its HTML. */
  const runPage = async (f: any, db: any, searchParams: Record<string, string> = {}): Promise<{ tree: any; html: string; threw: string | null }> => {
    if (!f) return { tree: null, html: "NOT LOADED", threw: "not loaded" }
    G.__R5.db = db
    const el = await quiet(() => f({ searchParams: Promise.resolve(searchParams), params: Promise.resolve({}) }))
    if (el && typeof el === "object" && "__threw" in (el as any)) return { tree: null, html: `THREW ${(el as any).__threw}`, threw: (el as any).__threw }
    const html = await quiet(async () => render(h("main", null, el as any)))
    return { tree: el, html: typeof html === "string" ? html : `THREW ${(html as any).__threw}`, threw: null }
  }
  G.__R5.brief = { summary: "", priorities: [], metrics: [], userType: "vendor", generatedAt: new Date().toISOString() }

  // ═══ A. RSC PROPS ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · no plain function crosses from a server page into a client component")
  {
    // POSITIVE CONTROL — the walk sees the defect it exists for, and lets the two legitimate shapes through.
    function SyntheticClient(_p: any) { return null }
    clientTypes.add(SyntheticClient)
    const inlineAction = async function act(_x: string) { "use server"; return 1 }
    const tagged = Object.assign(async () => 1, { $$typeof: SERVER_REF })
    const found: string[] = []
    await functionPropsInTree(h("div", null, h(SyntheticClient, { onCompleteAction: async () => 1, ok: tagged, alsoOk: inlineAction })), found)
    check("positive control: a plain async arrow handed to a client component is flagged; a server reference and an inline \"use server\" body are not",
      found.length === 1 && /onCompleteAction/.test(found[0]), found)
    const dom: string[] = []
    await functionPropsInTree(h("button", { onClick: () => 1 }, "x"), dom)
    check("positive control: an event handler on a DOM element in a server tree is flagged", dom.length === 1, dom)

    const vendorWorld = () => fakeDb({
      user_role_assignments: [{ user_id: U_V, role: "vendor", vendor_id: V1, brokerage_id: B1, agent_id: null }],
      vendors: [{ id: V1, name: "Ortega Photo", category: "photographer", brokerage_id: B1 }],
      users: [{ id: U_V, brokerage_id: B1, user_type: "vendor" }],
    }, { user: userOf(U_V) })
    G.__R5.vendorJobs = [{ id: id(501), status: "scheduled", job_title: "Listing photos", vendor_assignments: [{ scheduled_date: null, transactions: { property_address: "12 Elm St" } }] }]
    for (const [label, page, mk] of [
      ["vendor", "app/vendor/dashboard/page.tsx", vendorWorld],
      ["lender", "app/lender/dashboard/page.tsx", () => fakeDb({
        user_role_assignments: [{ user_id: U_L, role: "vendor", vendor_id: L1, brokerage_id: B1 }],
        vendors: [{ id: L1, name: "Harborline Lending", category: "lender", brokerage_id: B1 }],
        users: [{ id: U_L, brokerage_id: B1, user_type: "vendor" }], brokerages: [{ id: B1, name: "Larkhaven Realty" }],
        vendor_assignments: [{ id: id(601), vendor_id: L1, transaction_id: id(100), brokerage_id: B1 }], transactions: deals(4),
      }, { user: userOf(U_L) })],
      ["title", "app/title/dashboard/page.tsx", () => fakeDb({
        user_role_assignments: [{ user_id: U_T, role: "vendor", vendor_id: T1, brokerage_id: B1 }],
        vendors: [{ id: T1, name: "Keystone Title & Escrow", category: "title", brokerage_id: B1, phone: null }],
        users: [{ id: U_T, brokerage_id: B1, user_type: "vendor" }], brokerages: [{ id: B1, name: "Larkhaven Realty" }],
        vendor_assignments: [{ id: id(602), vendor_id: T1, transaction_id: id(100), brokerage_id: B1 }], transactions: deals(4), title_orders: [],
      }, { user: userOf(U_T) })],
    ] as Array<[string, string, () => any]>) {
      const mod = await load(page)
      if (mod.__err) { check(`${label} dashboard loads`, false, absent(mod.__err)); continue }
      await registerComponents(join(ROOT, page))
      const r = await runPage(mod.default, mk())
      const bad: string[] = []
      if (r.tree) await functionPropsInTree(r.tree, bad)
      check(`${label} dashboard renders (the page function runs to a tree)`, !!r.tree && !/^THREW/.test(r.html), r.threw ?? r.html.slice(0, 200))
      check(`${label} dashboard: no plain function reaches a client component or DOM element`, !!r.tree && bad.length === 0, bad)
    }
  }

  // ═══ B. VENDOR ══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · an unlinked vendor seat is told so, never shown a dashboard")
  {
    const mod = await load("app/vendor/dashboard/page.tsx")
    const unlinked = await runPage(mod.default, fakeDb({ user_role_assignments: [], users: [{ id: U_V, brokerage_id: B1, user_type: "vendor" }] }, { user: userOf(U_V) }))
    const t = visible(unlinked.html)
    check("a login with no vendor link reads \"not linked to a vendor company yet\" with a next step — no panels",
      /not linked to a vendor company yet/i.test(t) && /Contact support/.test(t) && !/Earnings/i.test(t), t.slice(0, 300))
    const refused = await runPage(mod.default, fakeDb({ users: [] }, { user: userOf(U_V), refuse: ["user_role_assignments"] }))
    check("a REFUSED grant read says it could not be read — not an empty dashboard",
      /could not be read/i.test(visible(refused.html)) && !/Earnings/i.test(visible(refused.html)), visible(refused.html).slice(0, 300))
  }

  // ═══ C. LENDER ══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · the lender seat: canonical resolution, one empty state, no invented numbers")
  {
    const mod = await load("app/lender/dashboard/page.tsx")
    const none = await runPage(mod.default, fakeDb({
      user_role_assignments: [{ user_id: U_L, role: "vendor", vendor_id: L1, brokerage_id: B1 }],
      vendors: [{ id: L1, name: "Harborline Lending", category: "lender", brokerage_id: B1 }],
      users: [{ id: U_L, brokerage_id: B1, user_type: "vendor" }], brokerages: [{ id: B1, name: "Larkhaven Realty" }],
      vendor_assignments: [], transactions: deals(16),
    }, { user: userOf(U_L) }))
    const t = visible(none.html)
    check("zero shared deals is ONE empty state that names the firm and the next step",
      (t.match(/No [\w ]*deals are shared with you yet/gi) ?? []).length === 1 && /When an agent adds Harborline Lending/.test(t) && /Open loan pipeline/.test(t), t.slice(0, 400))
    check("no constant \"Pending Approvals\" tile (it was a hardcoded 0)", !/Pending Approvals/i.test(t) && !/Pending Approvals/.test(code("app/lender/dashboard/page.tsx")), t.slice(0, 200))
    check("invariant (holds at base too — kept so it cannot regress): the 16 deals the lender is NOT on never reach its screen", !/\b16\b/.test(t) && !/Harbor Way/.test(t), t.slice(0, 300))
    const unlinked = await runPage(mod.default, fakeDb({
      user_role_assignments: [{ user_id: U_L, role: "vendor", vendor_id: V1, brokerage_id: B1 }],
      vendors: [{ id: V1, name: "Ortega Photo", category: "photographer", brokerage_id: B1 }], users: [{ id: U_L, brokerage_id: B1, user_type: "vendor" }],
    }, { user: userOf(U_L) }))
    check("a seat with no lender-category vendor reads \"not linked to a lending company\" (no users.id fallback)",
      /not linked to a lending company/i.test(visible(unlinked.html)), visible(unlinked.html).slice(0, 300))

    const panel = await load("app/lender/components/os/lender-pipeline-panel.tsx")
    const metricsOf = typeof panel.lenderPipelineMetrics === "function" ? panel.lenderPipelineMetrics : null
    const undecided = metricsOf ? metricsOf([{ id: "a1", status: "processing", loan_amount: 300000, created_at: "2026-11-01" }]) : null
    check("no decision yet → approval rate null (not 0%) and no processing time", !!undecided && undecided.approvalRate === null && undecided.avgProcessingDays === null,
      metricsOf ? undecided : absent("lenderPipelineMetrics"))
    const decided = metricsOf ? metricsOf([{ id: "a1", status: "approved", created_at: "2026-11-01T00:00:00Z", approved_at: "2026-11-05T00:00:00Z" }, { id: "a2", status: "denied" }]) : null
    check("positive control: one approved, one denied → 50% and 4.0 days", !!decided && decided.approvalRate === 50 && Math.abs((decided.avgProcessingDays ?? 0) - 4) < 0.01, decided)
    const View = panel.LenderPipelineMetricsView
    const viewHtml = View && undecided ? visible(render(h(View, { metrics: undecided }))) : ""
    check("the measured view shows \"—\" and says no application was decided", /—/.test(viewHtml) && /No application has been approved or denied yet/.test(viewHtml) && !/\b0%/.test(viewHtml), viewHtml.slice(0, 300) || absent("LenderPipelineMetricsView"))

    const brief = code("lib/intelligence/user-type-briefs/tc-compliance-lender-vendor.ts")
    check("the lender brief's closing CTA opens the lender's own closing file, not the agent's transaction page",
      /href:\s*`\/lender\/underwriting\/\$\{c\.id\}`/.test(brief), "CTA href not /lender/underwriting/<id>")
    check("the lender quiet-day line asks for nothing (no \"follow up on open pre-approvals\")", !/open pre-approvals/i.test(brief))
  }

  // ═══ D. TITLE ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · title: every count is THIS company's files")
  {
    const b = await load("app/title/components/os/title-operations-panel.tsx")
    const tb = typeof b.titleFileBuckets === "function" ? b.titleFileBuckets : null
    const sample = [
      { status: "pending", hasTitleIssue: false }, { status: "clear_to_close", hasTitleIssue: false }, { status: "under_contract", hasTitleIssue: true },
      { status: "closed", hasTitleIssue: true }, { status: "lost", hasTitleIssue: false }, { status: "active", hasTitleIssue: false },
    ]
    const bk = tb ? tb(sample) : null
    check("the buckets sum to the files assigned (each file in exactly one bucket)",
      !!bk && bk.total === 6 && bk.issue + bk.pending + bk.ready + bk.inProgress + bk.closed + bk.inactive === 6 && bk.issue === 1 && bk.closed === 1, bk ?? absent("titleFileBuckets"))
    const banner = typeof b.titleBanner === "function" && bk ? b.titleBanner({ ...bk, issue: 0 }, { issuesChecked: false, closingSoon: 0 }) : null
    check("an unread title-issue check is said (\"could not be checked\"), never a clear banner", !!banner && banner.tone === "unknown" && /could not be checked/i.test(banner.title), banner ?? absent("titleBanner"))

    const mod = await load("app/title/dashboard/page.tsx")
    const world = fakeDb({
      user_role_assignments: [{ user_id: U_T, role: "vendor", vendor_id: T1, brokerage_id: B1 }],
      vendors: [{ id: T1, name: "Keystone Title & Escrow", category: "title", brokerage_id: B1, phone: null }],
      users: [{ id: U_T, brokerage_id: B1, user_type: "vendor" }], brokerages: [{ id: B1, name: "Larkhaven Realty" }],
      vendor_assignments: [{ id: id(602), vendor_id: T1, transaction_id: id(101), brokerage_id: B1 }], transactions: deals(16), title_orders: [],
    }, { user: userOf(U_T) })
    const r = await runPage(mod.default, world)
    const t = visible(r.html)
    // Pin moved by wave 159 round QZ lane SF: the four stat tiles ("Files assigned 1") repeated the Operations overview and
    // were removed; the overview's own line states the same count ("1 file assigned to you"). The rule is unchanged.
    check("16 RLS-visible deals, 1 assigned → the screen counts 1 file (\"1 file assigned to you\"), never 16",
      /\b1 file assigned to you\b/.test(t) && !/\b16\b/.test(t), t.slice(0, 500))
    const refused = await runPage(mod.default, fakeDb({ ...Object.fromEntries(Object.entries({
      user_role_assignments: [{ user_id: U_T, role: "vendor", vendor_id: T1, brokerage_id: B1 }],
      vendors: [{ id: T1, name: "Keystone Title & Escrow", category: "title", brokerage_id: B1, phone: null }],
      users: [{ id: U_T, brokerage_id: B1, user_type: "vendor" }], vendor_assignments: [{ id: id(602), vendor_id: T1, transaction_id: id(101), brokerage_id: B1 }],
      transactions: deals(4),
    })) }, { user: userOf(U_T), refuse: ["title_orders"] }))
    check("a refused title_orders read renders the \"unknown\" banner, not \"on track\"", /data-title-banner="unknown"/.test(refused.html) && !/on track/i.test(visible(refused.html)), visible(refused.html).slice(0, 300))
  }

  // ═══ E. PORTAL PANELS ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("E · shared portal panels")
  {
    const doc = await load("app/(external-portal)/components/os/external-doc-status-panel.tsx")
    const html = doc.ExternalDocStatusPanel ? visible(render(h(doc.ExternalDocStatusPanel, { partnerType: "lender", partnerId: L1, documents: [] }))) : ""
    check("an empty doc panel has no \"0/0 Complete\" header and says what will appear", !!html && !/0\/0/.test(html) && /No documents are on your files yet/.test(html), html.slice(0, 300) || absent("ExternalDocStatusPanel"))
    const files = await load("app/(external-portal)/components/os/external-active-files-panel.tsx")
    const hrefs: string[] = []
    for (const partnerType of ["vendor", "lender", "title"]) {
      const out = files.ExternalActiveFilesPanel ? render(h(files.ExternalActiveFilesPanel, {
        partnerType, partnerId: "p", files: [{ id: "f1", transactionId: id(100), propertyAddress: "1 Main St", status: "active", lastActivity: new Date().toISOString() }],
      })) : ""
      for (const m of out.matchAll(/href="([^"]+)"/g)) hrefs.push(m[1])
    }
    const routeExists = (href: string) => {
      const segs = href.split("?")[0].split("/").filter(Boolean)
      const walk = (dir: string, i: number): boolean => {
        if (i === segs.length) return existsSync(join(dir, "page.tsx"))
        if (existsSync(join(dir, segs[i])) && walk(join(dir, segs[i]), i + 1)) return true
        try { for (const d of readdirSync(dir)) if (/^\[.+\]$/.test(d) && walk(join(dir, d), i + 1)) return true } catch {}
        return false
      }
      return walk(join(ROOT, "app"), 0)
    }
    const dead = hrefs.filter((x) => x.startsWith("/") && !routeExists(x))
    check("every active-file link for vendor, lender and title opens a route that exists", hrefs.length >= 3 && dead.length === 0, { hrefs, dead })
    check("positive control: the route finder rejects a path with no page", !routeExists("/vendor/does-not-exist/jobs/1") && routeExists("/vendor/jobs"))
  }

  // ═══ F. ONBOARDING ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("F · onboarding for a seat without a curriculum")
  {
    const mod = await load("app/dashboard/onboarding/page.tsx")
    const ownerWorld = (extra: Tables = {}, refuse: string[] = []) => fakeDb({
      users: [{ id: U_OWN, brokerage_id: B1, user_type: "broker_owner", first_name: "Dana", last_name: "Whitfield" }, { id: U_AG, brokerage_id: B1, first_name: "Jordan", last_name: "Reyes" }],
      brokerages: [{ id: B1, name: "Larkhaven Realty" }],
      agents: [{ id: A1, user_id: U_AG, brokerage_id: B1 }],
      agent_onboarding: [{ id: id(701), agent_id: A1, user_id: U_AG, brokerage_id: B1, status: "in_progress", completion_percentage: 40, current_day: 3, start_date: "2026-11-01", certified_at: null }],
      ...extra,
    }, { user: userOf(U_OWN), refuse })
    const t = visible((await runPage(mod.default, ownerWorld())).html)
    // PIN MOVED (wave 159 round QZ, lane TF): the full-table door reads "Open detailed progress" now (a secondary button; each row
    // opens its own agent). The rule is unchanged — both doors are offered.
    check("the broker owner gets a heading, their agents' progress and the two doors — no raw role key",
      /Agent onboarding/.test(t) && /Open detailed progress/.test(t) && /Manage curriculum/.test(t) && /Jordan Reyes/.test(t) && /40% complete/.test(t) && !/broker_owner/.test(t), t.slice(0, 400))
    const empty = visible((await runPage(mod.default, ownerWorld({ agents: [], agent_onboarding: [] }))).html)
    check("an empty tenant is told to invite its first agent", /No agents yet/.test(empty) && /Invite agent/.test(empty), empty.slice(0, 300))
    const refused = visible((await runPage(mod.default, ownerWorld({}, ["agent_onboarding"]))).html)
    check("a refused roster read is said as one, not as \"no agents\"", /could not be read/i.test(refused) && !/No agents yet/.test(refused), refused.slice(0, 300))
    const roster = await load("lib/onboarding/onboarding-roster.ts")
    const rr = roster.loadOnboardingRoster ? await quiet(() => roster.loadOnboardingRoster(fakeDb({}, { refuse: ["agent_onboarding"] }), B1)) : null
    check("loadOnboardingRoster reports a refused anchor read (readFailed), positive control: a readable empty tenant does not",
      !!rr && typeof (rr as any).readFailed === "string" && !((await roster.loadOnboardingRoster(fakeDb({}), B1)) as any).readFailed, rr ?? absent("loadOnboardingRoster"))
  }

  // ═══ G. COMMUNICATIONS ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("G · communications: computed reply time, scoped reads, empty states with a next step")
  {
    const gap = await load("lib/intelligence/conversation-insights.ts")
    const avg = typeof gap.averageReplyMinutes === "function" ? gap.averageReplyMinutes : null
    const t0 = Date.parse("2026-12-01T10:00:00Z")
    const at = (min: number) => new Date(t0 + min * 60_000).toISOString()
    const thread = [
      { conversation_id: "c1", direction: "inbound", created_at: at(0) }, { conversation_id: "c1", direction: "outbound", created_at: at(30) },
      { conversation_id: "c2", sender_type: "contact", created_at: at(0) }, { conversation_id: "c2", sender_type: "agent", created_at: at(90) },
    ]
    const r1 = avg ? avg(thread) : null
    check("two replies (30 and 90 minutes) average to 60; nothing to measure is null, not 0", !!r1 && r1.avgMinutes === 60 && r1.replies === 2 && avg!([]).avgMinutes === null, r1 ?? absent("averageReplyMinutes"))

    const comms = await load("app/actions/communications.ts")
    let stats: any = null
    if (typeof comms.getCommunicationStats === "function") {
      G.__R5.db = fakeDb({ users: [{ id: U_AG, brokerage_id: B1 }], messages: thread.map((m, i) => ({ id: id(800 + i), brokerage_id: B1, type: "sms", ...m })) }, { user: userOf(U_AG) })
      stats = await quiet(() => comms.getCommunicationStats({ startDate: at(-60) }))
    }
    check("getCommunicationStats returns the average reply time it measured (60 minutes)", stats?.success === true && stats.stats?.avgResponseMinutes === 60, stats ?? absent("getCommunicationStats"))
    const page = code("app/dashboard/communications/page.tsx")
    check("the page never passes a constant average reply time (it was 45)", !/avgResponseTime:\s*\d/.test(page) && /avgResponseMinutes/.test(page))
    const chainOf = (s: string) => (s.match(/from\(\s*["']sequence_enrollments["']\s*\)[\s\S]*?\.limit\(/) ?? [""])[0]
    check("positive control: the chain finder sees a tenant predicate in a scoped read and none in an unscoped one",
      /\.eq\(\s*["']brokerage_id["']/.test(chainOf(`from("sequence_enrollments").select("*").eq("brokerage_id", b).limit(5)`)) && !/\.eq\(\s*["']brokerage_id["']/.test(chainOf(`from("sequence_enrollments").select("*").eq("status", "active").limit(5)`)))
    check("the sequence-enrollment read on the SERVICE client is tenant-scoped", /\.eq\(\s*["']brokerage_id["']\s*,\s*brokerageId\s*\)/.test(chainOf(page)), chainOf(page).slice(0, 300))

    const radar = await load("app/dashboard/communications/components/os/inbox-radar.tsx")
    const rh = radar.InboxRadar ? visible(render(h(radar.InboxRadar, { totalUnread: 0, emailUnread: 0, smsUnread: 0, voicemailCount: null, urgentCount: 0, avgResponseTime: null, responseTimeTrend: null, oldestUnreadHours: 0 }))) : ""
    check("Avg Response with nothing measured reads \"—\" and \"no replies in 30 days\"", /Avg Response — /.test(rh) && /no replies in 30 days/.test(rh) && !/nullm|NaN/.test(rh), rh.slice(0, 300) || absent("InboxRadar"))
    const rh2 = radar.InboxRadar ? visible(render(h(radar.InboxRadar, { totalUnread: 0, emailUnread: 0, smsUnread: 0, voicemailCount: 0, urgentCount: 0, avgResponseTime: 75, responseTimeTrend: null, oldestUnreadHours: 0 }))) : ""
    check("positive control: a measured 75 minutes reads \"1h\"", /Avg Response 1h/.test(rh2), rh2.slice(0, 200))

    const pp = await load("app/dashboard/communications/components/os/response-pressure-panel.tsx")
    const empty = { line: "No messages in the last 30 days. Connect your mailbox or phone number to see replies here.", action: { label: "Connect inbox", href: "/settings/connections" } }
    const ph = pp.ResponsePressurePanel ? render(h(pp.ResponsePressurePanel, { items: [], onReply() {}, onGenerateResponse() {}, onMarkRead() {}, empty } as any)) : ""
    check("an empty Response Pressure names the cause and links Connect inbox — no \"All caught up!\" and no 400px scroll box",
      /Connect your mailbox/.test(ph) && /href="\/settings\/connections"/.test(ph) && !/All caught up/.test(ph) && !/h-\[400px\]/.test(ph), visible(ph).slice(0, 300))
    const sp = await load("app/dashboard/communications/components/os/sentiment-urgency-panel.tsx")
    const sh = sp.SentimentUrgencyPanel ? render(h(sp.SentimentUrgencyPanel, { items: [], onViewConversation() {}, onPrioritize() {}, empty } as any)) : ""
    check("an empty Sentiment panel says why and what to do", /Connect inbox/.test(sh) && !/No sentiment data available yet/.test(sh), visible(sh).slice(0, 200))
    const qp = await load("app/dashboard/communications/components/os/sequence-execution-panel.tsx")
    const qh = qp.SequenceExecutionPanel ? render(h(qp.SequenceExecutionPanel, { enrollments: [], onPause: async () => {}, onResume: async () => {}, onSkipStep: async () => {}, onRemove: async () => {}, onViewSequence() {} })) : ""
    check("an empty Sequences panel says how a contact gets there, with a ≥44px door", /Enroll a contact in a sequence/.test(qh) && /min-h-11/.test(qh) && !/h-\[350px\]/.test(qh), visible(qh).slice(0, 200))
    const strip = await load("app/dashboard/communications/components/os/communications-command-strip.tsx")
    const st = strip.CommunicationsCommandStrip ? visible(render(h(strip.CommunicationsCommandStrip, {}))) : ""
    check("the bar shows Inbox, Sequences and More — Outreach, Intelligence and AI Chat are folded into the menu", /More/.test(st) && /Inbox/.test(st) && !/Outreach|Intelligence|AI Chat/.test(st), st)
    const stripSrc = code("app/dashboard/communications/components/os/communications-command-strip.tsx")
    check("positive control: the folded destinations are still reachable from the menu", ["/dashboard/communications/outreach", "/dashboard/communications/intelligence", "/dashboard/chat"].every((x) => stripSrc.includes(`"${x}"`)))
  }

  // ═══ H. INTELLIGENCE ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("H · intelligence: no default as a measurement, no all-clear without a check")
  {
    const radar = await load("app/dashboard/intelligence/components/os/pattern-radar.tsx")
    const rh = radar.PatternRadar ? visible(render(h(radar.PatternRadar, { trustCapitalScore: null, totalValueDelivered: null, activePatterns: 0, highPriorityPatterns: 0, accuracyRate: null, pendingPredictions: 0 }))) : ""
    check("no data → \"Not enough data yet\", accuracy \"—\" with \"no predictions scored yet\", value \"—\" (never 50/100, 0%, $0)",
      /Not enough data yet/.test(rh) && /no predictions scored yet/.test(rh) && !/\/100|0%|\$0/.test(rh), rh.slice(0, 300) || absent("PatternRadar"))
    const rh2 = radar.PatternRadar ? visible(render(h(radar.PatternRadar, { trustCapitalScore: 62, totalValueDelivered: 1200, activePatterns: 2, highPriorityPatterns: 1, accuracyRate: 75, pendingPredictions: 1 }))) : ""
    check("positive control: measured values still print (62/100, 75%, $1,200)", /62\/100/.test(rh2) && /75%/.test(rh2) && /\$1,200/.test(rh2), rh2.slice(0, 300))

    const ex = await load("app/dashboard/intelligence/components/os/exception-patterns-panel.tsx")
    const unchecked = ex.ExceptionPatternsPanel ? visible(render(h(ex.ExceptionPatternsPanel, { exceptions: [], checked: false }))) : ""
    check("no check on record → \"Not checked yet\", never \"All clear\"", /Not checked yet/.test(unchecked) && !/All clear/.test(unchecked), unchecked.slice(0, 200))
    const ran = ex.ExceptionPatternsPanel ? visible(render(h(ex.ExceptionPatternsPanel, { exceptions: [], checked: true }))) : ""
    check("positive control: a check that ran and found nothing reads \"All clear\"", /All clear/.test(ran), ran.slice(0, 200))

    const lb = await load("app/dashboard/intelligence/components/os/leaderboard-panel.tsx")
    const lh = lb.LeaderboardPanel ? visible(render(h(lb.LeaderboardPanel, { rankings: [], currentUserRank: null, metricType: "points", periodLabel: "This month" }))) : ""
    check("an empty leaderboard says \"No points earned this month yet\"", /No points earned this month yet/.test(lh), lh.slice(0, 200))

    const cs = await load("app/dashboard/intelligence/components/os/intelligence-command-strip.tsx")
    const ch = cs.IntelligenceCommandStrip ? render(h(cs.IntelligenceCommandStrip, { trustCapitalScore: null, activePatternCount: 0, onRefresh() {} } as any)) : ""
    check("the header is an h1 \"Intelligence\", says trust is not scored, labels the refresh button, and carries no second nav row",
      /<h1[^>]*>Intelligence<\/h1>/.test(ch) && /not enough data yet/.test(ch) && /aria-label="Refresh intelligence"/.test(ch) && !/href="\/dashboard\/(analytics|patterns|motivation|ai-quality|team)"/.test(ch), visible(ch).slice(0, 300))
    const footers: Array<[string, string]> = [["operational-insights-panel", "/dashboard/analytics"], ["behavior-patterns-panel", "/dashboard/patterns"], ["leaderboard-panel", "/dashboard/motivation"], ["ai-quality-panel", "/dashboard/ai-quality"], ["team-heatmap-panel", "/dashboard/team"]]
    check("positive control: each retired header destination survives as a panel footer link",
      footers.every(([f, href]) => code(`app/dashboard/intelligence/components/os/${f}.tsx`).includes(`href="${href}"`)), footers.filter(([f, href]) => !code(`app/dashboard/intelligence/components/os/${f}.tsx`).includes(`href="${href}"`)))

    const client = await load("app/dashboard/intelligence/intelligence-os-client.tsx")
    const rawId = "9f3c2a71-5b6d-4e8f-a1b2-c3d4e5f60789"
    const base = {
      trustCapitalScore: null, totalValueDelivered: null, exceptionsChecked: true, activePatternCount: 1, highPriorityPatterns: 1,
      accuracyStats: { correct: 0, incorrect: 0, pending: 0, accuracy_rate: 0 },
      patterns: [{ id: "p1", patternName: "Stalled seller", patternSlug: "stalled", entityType: "contact", entityId: rawId, entityName: "", confidence: 0.85, status: "active", recommendedAction: "Call them" }],
      leaderboardRankings: [{ rank: 1, agentId: A1, agentName: "Jordan Reyes", points: 300, tier: "Bronze", metricValue: 300 }],
      currentUserRank: null, periodLabel: "This month",
      aiQualityMetrics: { thisWeekMetrics: { totalFeedback: 0, positiveRate: 0, avgRating: 0, editedResponses: 0, rejectedResponses: 0 }, weekOverWeekChange: { positiveRate: 0, avgRating: 0 }, recentIssues: [] },
      teamMembers: [], totalAgents: 0, averageActivityScore: 0, pointsData: null, recentBadges: [], nextBadgeProgress: null, pointDrivers: [], operationalInsights: [], brokerageId: B1,
    }
    const oh = client.IntelligenceOSClient ? render(h(client.IntelligenceOSClient, base)) : ""
    const ov = visible(oh)
    // PIN MOVED (wave 159 round QZ, lane TF): the overview's Exception Patterns card is gone — it repeated BehaviorPatternsPanel's
    // own cards (intelligence-os-client.tsx tombstone). The rule is held on the survivor's card for the same pattern: no raw id in
    // the words, the record named in words ("Unnamed contact", behavior-patterns-panel.tsx).
    check("an exception with no entity name never prints its raw id (links may carry it; the words never do)", !!oh && !/^THREW/.test(oh) && !ov.includes(rawId.slice(0, 8)) && /Unnamed contact/.test(ov),
      ov.includes(rawId.slice(0, 8)) ? ov.slice(Math.max(0, ov.indexOf(rawId.slice(0, 8)) - 200), ov.indexOf(rawId.slice(0, 8)) + 60) : ov.slice(0, 300) || absent("IntelligenceOSClient"))
    check("a seat with no points (the owner) sees the brokerage's top agents, not \"Your Progress\"", /Top agents this month/.test(visible(oh)) && /Jordan Reyes/.test(visible(oh)) && !/Your Progress/.test(visible(oh)), visible(oh).slice(0, 300))

    const page = await load("app/dashboard/intelligence/page.tsx")
    Object.assign(G.__R5, { agentCtx: { agentId: null, brokerageId: B1, userId: U_OWN }, trust: { trust_capital_score: 50, metrics: { value_given: 0, closed_deals: 0, referral_count: 0, recipients_helped: 0 }, insights: {} },
      valueDash: null, patterns: [], accuracy: { correct: 0, incorrect: 0, pending: 0, accuracy_rate: 0 }, rankings: [], calls: [] })
    const pg = await runPage(page.default, fakeDb({ agents: [], pattern_detections: [], ai_search_citation_observations: [] }, { user: userOf(U_OWN) }))
    const pt = visible(pg.html)
    const askedNull = (G.__R5.calls as any[]).filter(([, a]) => a === null || a === undefined)
    check("the owner's page asks no agent-scoped loader for a null agent id", !pg.threw && askedNull.length === 0, pg.threw ?? askedNull)
    // PIN MOVED (wave 159 round QZ, lane XD): the owner's seat has no agents row, so its trust line now says WHERE trust is
    // scored ("scored per agent, on each agent's own book" — intelligence-command-strip.tsx / pattern-radar.tsx agentBook) instead
    // of "not enough data yet", which promised a score this seat never gets. The rule is unchanged: the owner is told trust is
    // not scored here, never shown the 50-point base.
    check("the owner's page: trust not scored, exceptions \"Not checked yet\", top agents instead of points",
      /not enough data yet|scored per agent/.test(pt) && /Not checked yet/.test(pt) && /Top agents/.test(pt) && !/Your Progress/.test(pt) && !/50\/100/.test(pt), pt.slice(0, 400))
    Object.assign(G.__R5, { agentCtx: { agentId: A1, brokerageId: B1, userId: U_AG }, calls: [] })
    const ag = visible((await runPage(page.default, fakeDb({ agents: [], pattern_detections: [{ id: "d1", brokerage_id: B1, status: "dismissed" }], ai_search_citation_observations: [] }, { user: userOf(U_AG) }))).html)
    // PIN MOVED (wave 159 round QZ, lane TF): the reviewed tenant's all-clear is now said by the survivor, BehaviorPatternsPanel
    // ("No active patterns detected", shown only when `checked` is true); the unreviewed case above still reads "Not checked yet".
    check("an agent with zero trust evidence is not shown the 50-point base; a tenant the detector has reviewed reads \"All clear\"",
      /not enough data yet/.test(ag) && !/50\/100/.test(ag) && /No active patterns detected/.test(ag) && !/Not checked yet/.test(ag), ag.slice(0, 400))
    G.__R5.trust = { trust_capital_score: 65, metrics: { value_given: 2000, closed_deals: 1, referral_count: 0, recipients_helped: 0 }, insights: {} }
    const ag2 = visible((await runPage(page.default, fakeDb({ agents: [], pattern_detections: [], ai_search_citation_observations: [] }, { user: userOf(U_AG) }))).html)
    check("positive control: an agent with evidence is scored (65/100)", /65\/100/.test(ag2), ag2.slice(0, 300))
  }

  // ═══ I. MOBILE ══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("I · the field contact list")
  {
    // The page is driven whole: getContacts is a recording fixture handing back DB-shaped rows (one id twice, one
    // do-not-contact person, one with no phone, one with no recorded type), and the search is the page's own ?q=.
    const page = await load("app/mobile/contacts/page.tsx")
    const mk = (first: string, last: string, i: number, extra: any = {}) => ({ id: id(900 + i), first_name: first, last_name: last, email: `${first.toLowerCase()}@example.test`, phone: "(555) 010-00" + String(i).padStart(2, "0"), phone_secondary: null, contact_type: null, dnc_status: false, phone_opt_out: false, sms_opt_out: false, email_opt_out: false, ...extra })
    const rows = [mk("Zoe", "Park", 1), mk("Adam", "Lee", 2, { contact_type: "buyer" }), mk("Adam", "Lee", 2), mk("Mia", "Cho", 3, { phone: null }), mk("Ben", "Ortiz", 4, { dnc_status: true })]
    G.__R5.contactsResult = { success: true, contacts: rows }
    const html = (await runPage(page.default, fakeDb({}, { user: userOf(U_AG) }))).html
    const names = [...html.matchAll(/href="\/crm\?contact=[^"]+"[^>]*>([^<]+)</g)].map((m) => m[1])
    check("A–Z by name, each contact once", names.join("|") === "Adam Lee|Ben Ortiz|Mia Cho|Zoe Park", names.length ? names : visible(html).slice(0, 200) || absent("the mobile contacts page"))
    const nested = /<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<a\b/.test(html)
    check("no link inside a link (call/text/email are siblings of the name link)", names.length > 0 && !nested)
    check("positive control: the nested-link finder sees one", /<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<a\b/.test(`<a href="/x"><span><a href="tel:1">c</a></span></a>`))
    check("Call and Text are tel:/sms: buttons of ≥44px; a do-not-contact person gets neither", /href="tel:5550100001"/.test(html) && /href="sms:5550100001"/.test(html) && /min-h-11/.test(html) && !/href="tel:5550100004"/.test(html) && !/href="sms:5550100004"/.test(html), visible(html).slice(0, 300))
    const badges = [...html.matchAll(/<[a-z]+[^>]*data-slot="badge"[^>]*>([\s\S]*?)<\//g)].map((m) => m[1].trim())
    check("no empty pill: a badge appears only where a type is recorded, in words, and never blank", badges.length === 1 && badges[0] === "Buyer", badges)
    const found = (await runPage(page.default, fakeDb({}, { user: userOf(U_AG) }), { q: "ortiz" })).html
    const foundNames = [...found.matchAll(/href="\/crm\?contact=[^"]+"[^>]*>([^<]+)</g)].map((m) => m[1])
    check("the search is a GET form on this page (?q=) that narrows the list server-side", /<form[^>]*action="\/mobile\/contacts"[^>]*method="get"/.test(found) && /name="q"/.test(found) && foundNames.join("|") === "Ben Ortiz", foundNames)
    const missed = visible((await runPage(page.default, fakeDb({}, { user: userOf(U_AG) }), { q: "nobody-by-this-name" })).html)
    check("a search that matches nothing says so and offers Clear search", /No contact matches/.test(missed) && /Clear search/.test(missed), missed.slice(0, 200))
    G.__R5.calls = []
    G.__R5.contactsResult = { success: false, error: "Your account is not linked to a brokerage yet.", contacts: [] }
    const refused = visible((await runPage(page.default, fakeDb({}, { user: userOf(U_AG) }))).html)
    check("the page reads the CRM's scoped loader (getContacts) and says a refused read as one", (G.__R5.calls as any[]).some(([n]) => n === "getContacts") && /could not be read/i.test(refused), { calls: G.__R5.calls, text: refused.slice(0, 200) })
    check("the page runs no contacts query of its own (one source)", !/\.from\(\s*["']contacts["']\s*\)/.test(code("app/mobile/contacts/page.tsx")) && !USE_CLIENT.test(code("app/mobile/contacts/page.tsx")))
    G.__R5.contactsResult = { success: true, contacts: [] }
    const none = visible((await runPage(page.default, fakeDb({}, { user: userOf(U_AG) }))).html)
    check("no contacts → an empty state with the next step", /No contacts yet/.test(none) && /Add a contact in the CRM/.test(none), none.slice(0, 200))
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_R5S7_PASS" : "WAVE159_R5S7_FAIL")
  console.log("BLIND SPOTS: server render only — client effects (LenderPipelinePanel's own read, menus that open on click) do not run; the fake database implements eq/neq/in/is/not-is/gt/gte/lt/lte/limit/head-count and ONE level of embeds, and ignores or()/ilike/order/range; the RSC walk descends first-party server components only (library components are opaque, their children are walked); the communications page and its loaders are judged by source and by their components, not rendered whole.")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_R5S7_FAIL"); process.exit(1) })
