#!/usr/bin/env tsx
/**
 * scripts/wave159-fp2-guard.ts (npm run test:wave159-fp2) — WAVE 159 · ROUND QZ · FIX LANE FP2.
 *
 * Review C's ten P2 findings (app pages, server components, client components) and the five list components the rendered
 * empty-state census found saying nothing on empty data. Every fix is judged on the product's own output: pages and components
 * rendered with react-dom/server, loaders and server actions driven on a fake database that honours the select list (so a
 * column the read never asked for is absent, as it is in PostgREST). Each NEGATIVE is red at base and has a POSITIVE CONTROL.
 *
 *   I1  ACADEMY            a refused course read is "could not load" (never "being prepared" / "No courses assigned yet");
 *                          a category no Academy writer can fill (Scripts & Templates) points to the Template Marketplace
 *                          instead of promising a course that cannot appear; published courses are still counted.
 *   I2  INVITATIONS        "revoked, but the seat was not released" marks the row revoked, says so, and offers Release seat.
 *   I3  TRANSACTIONS       a coordinator (no agents row) sees the deals assigned to them, not "Finishing your account setup".
 *   I4  OWN PLAN           ?done= never overrides an invalid or unreadable link.
 *   I5  SELLER LISTING     the seller's listing read carries the MLS verification columns, so "Live on the MLS" can be said.
 *   I6  COORDINATOR        "Ask an admin to set me up" is offered only to a transaction coordinator.
 *   I7  ADMIN USERS        a refused office/team read says so, instead of drawing everyone unplaced.
 *   I8  FINANCIALS         over a refused split read the tiles say "Unavailable", never "No splits yet" / "0 deals".
 *   I9  SETTINGS → USERS   (already fixed by 5ebea2cb8 — regression only) a seat with grants in two tenants names neither.
 *   I10 SELLER HOME        a refused messages / feedback / offers read is said, never folded into "Nothing new yet".
 *   E   EMPTY STATES       the five components test:rendered-empty-states named render an empty sentence on its own props.
 *
 * Red at base:  W159FP2_ROOT=<the base tree> NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fp2-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fp2-guard.ts
 * Last lines:   N passed, M failed · WAVE159_FP2_PASS | WAVE159_FP2_FAIL · BLIND SPOTS
 * Writes nothing.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankComments } from "./strip-comments"

const ROOT = process.env.W159FP2_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** comments removed (strings kept: the copy under test IS strings) — a tombstone naming the old words is not a use. */
const code = (f: string) => stripComments(raw(f))

// ── the fake database: filters applied, the SELECT LIST HONOURED (a column the read did not ask for is absent) ───────────────
type Row = Record<string, any>
type Op = ["eq" | "neq" | "gte" | "lte" | "in", string, unknown]
function splitTop(s: string): string[] {
  const out: string[] = []; let d = 0, cur = ""
  for (const ch of s) { if (ch === "(") d++; if (ch === ")") d--; if (d === 0 && ch === ",") { out.push(cur); cur = ""; continue } cur += ch }
  if (cur.trim()) out.push(cur)
  return out.map((x) => x.trim()).filter(Boolean)
}
function project(row: Row, sel: string | null): Row {
  if (!sel || splitTop(sel).some((i) => i === "*")) return { ...row }
  const out: Row = {}
  for (const item of splitTop(sel.replace(/\s+/g, " "))) {
    const embed = /^(?:([A-Za-z_]\w*)\s*:\s*)?([A-Za-z_]\w*)(?:!\w+)?\s*\(/.exec(item)
    if (embed) { const name = embed[1] ?? embed[2]; out[name] = row[name] ?? row[embed[2]] ?? null; continue }
    const m = /^(?:([A-Za-z_]\w*)\s*:\s*)?([A-Za-z_]\w*)(?:::\w+)?$/.exec(item)
    if (m) out[m[1] ?? m[2]] = row[m[2]] === undefined ? null : row[m[2]]
  }
  return out
}
function fakeDb(tables: Record<string, Row[]>, refuse: ReadonlySet<string> = new Set()) {
  const reads: Array<{ table: string; filters: Op[] }> = []
  const refusal = (table: string) => ({ data: null, error: { message: `permission denied for table ${table}`, code: "42501" } })
  const from = (table: string) => {
    const filters: Op[] = []
    reads.push({ table, filters })
    let single: "none" | "maybe" | "one" = "none"
    let sel: string | null = null
    let patch: Row | null = null
    const match = (r: Row) => filters.every(([op, col, v]) =>
      op === "eq" ? r[col] === v : op === "neq" ? r[col] !== v : op === "gte" ? String(r[col]) >= String(v) : op === "lte" ? String(r[col]) <= String(v) : (v as unknown[]).includes(r[col]))
    const run = () => {
      if (refuse.has(table)) return refusal(table)
      const hit = (tables[table] ?? []).filter(match)
      if (patch) for (const r of hit) Object.assign(r, patch)
      const rows = hit.map((r) => project(r, sel))
      if (single !== "none") return { data: rows[0] ?? null, error: single === "one" && !rows[0] ? { message: "no rows", code: "PGRST116" } : null }
      return { data: rows, error: null }
    }
    const noop = () => b
    const b: any = {
      select: (s?: string) => { sel = s ?? "*"; return b },
      order: noop, limit: noop, or: noop, not: noop, is: noop, range: noop, filter: noop, contains: noop, overlaps: noop, ilike: noop, match: noop, textSearch: noop,
      eq: (c: string, v: unknown) => { filters.push(["eq", c, v]); return b },
      neq: (c: string, v: unknown) => { filters.push(["neq", c, v]); return b },
      gte: (c: string, v: unknown) => { filters.push(["gte", c, v]); return b },
      lte: (c: string, v: unknown) => { filters.push(["lte", c, v]); return b },
      in: (c: string, v: unknown[]) => { filters.push(["in", c, v]); return b },
      update: (p: Row) => { patch = p; sel = "*"; return b },
      maybeSingle: () => { single = "maybe"; return Promise.resolve(run()) },
      single: () => { single = "one"; return Promise.resolve(run()) },
      then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej),
      insert: (rows: Row | Row[]) => {
        const arr = Array.isArray(rows) ? rows : [rows]
        const result = refuse.has(table) ? refusal(table) : { data: arr, error: null }
        if (!result.error) (tables[table] ??= []).push(...arr)
        const ib: any = { select: () => ib, single: () => Promise.resolve({ ...result, data: result.data?.[0] ?? null }), maybeSingle: () => Promise.resolve({ ...result, data: result.data?.[0] ?? null }), then: (res: any, rej: any) => Promise.resolve(result).then(res, rej) }
        return ib
      },
    }
    return b
  }
  return { from, reads, tables, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: G.__FP2.authUser }, error: null }) } }
}

// ── seams: modules load from ROOT; Next-only specifiers and server actions are stubbed, except the action files driven (?drive) ─
const G = globalThis as any
G.__FP2 = { React: null as any, pathname: "/", db: null as any, authUser: null as any, actor: null as any, act: {} as Record<string, unknown>, seed: null as any, drive: null as any,
  seatUsage: null as any, vendorSeats: {} as Record<string, unknown[]>, payer: "your account", seat: null as any, scope: null as any, ctx: null as any }
G.__FP2.db = fakeDb({})
const S = "globalThis.__FP2"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export const useParams = () => ({}); export function redirect(to){ throw new Error('redirect ' + to) }; export function notFound(){ throw new Error('notFound') }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.db }`,
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/supabase/client": `export function createClient(){ return ${S}.db }`,
  "@/lib/identity/ensure-agent-context": `export async function ensureAgentContextInPlace(){ return ${S}.ctx ?? { isAuthenticated: true } }`,
}
/** A useState shim for client components whose state is set in an effect or a click: a test seeds the state BY CALL ORDER for
 *  one render. Every other hook is React's own. Unseeded, it is plain useState.
 *  DRIVE mode (__FP2.drive, keyed to the file): the component is CALLED as a function, its state lives in __FP2.drive.slots by call
 *  order and persists across calls, and startTransition queues the callback on __FP2.drive.pending — so a test can press a real
 *  onClick from the returned tree, await the transition, and read the state the component's own handler wrote. */
const reactShim = (key: string) => `const G = globalThis; const R = G.__FP2.React; export default R;
export const useEffect = R.useEffect, useLayoutEffect = R.useLayoutEffect, useMemo = R.useMemo, useCallback = R.useCallback, useRef = R.useRef, useId = R.useId, useContext = R.useContext, useReducer = R.useReducer, Fragment = R.Fragment, createElement = R.createElement;
const driving = () => { const d = G.__FP2.drive; return d && d.key === ${JSON.stringify(key)} ? d : null }
export function useTransition() { const d = driving(); if (d) return [false, (f) => { d.pending.push(Promise.resolve().then(f)) }]; return R.useTransition() }
export function useState(init) { const d = driving(); if (d) { const k = d.i++; if (!Object.prototype.hasOwnProperty.call(d.slots, k)) d.slots[k] = { v: typeof init === "function" ? init() : init }; const slot = d.slots[k]; return [slot.v, (n) => { slot.v = typeof n === "function" ? n(slot.v) : n }] }
  const s = G.__FP2.seed; if (s && s.key === ${JSON.stringify(key)}) { const k = s.i++; if (Object.prototype.hasOwnProperty.call(s.values, k)) return R.useState(s.values[k]) } return R.useState(init) }`
const SHIMMED = ["app/academy/page.tsx", "app/dashboard/admin/users/invitations/invitations-table.tsx"]
const SELLER_HOME = "app/portal/[contactId]/seller-home.tsx"
const PARENT_STUBS: Array<{ parent: string; spec: string; code: () => string }> = [
  // the admin users page (as test:wave159-fi drives it): the seat resolver and the vendor seats answer from fixtures
  { parent: "app/dashboard/admin/users/page.tsx", spec: "@/lib/kernel/seat-usage",
    code: () => `export * from ${JSON.stringify(alias("@/lib/kernel/seat-usage"))}; export async function resolveSeatUsage(){ return ${S}.seatUsage }` },
  { parent: "app/dashboard/admin/users/page.tsx", spec: "@/lib/kernel/lender-linkage",
    code: () => `export * from ${JSON.stringify(alias("@/lib/kernel/lender-linkage"))}; export async function vendorSeatsForUser(_c, id){ return ${S}.vendorSeats[id] ?? [] }` },
  { parent: "app/dashboard/coordinator/page.tsx", spec: "@/lib/identity", code: () => `export async function getAgentContext(){ return ${S}.actor }` },
  { parent: "app/settings/users/page.tsx", spec: "@/lib/kernel/resolve-user-office", code: () => `export async function resolveSessionSeatWords(){ return { payer: ${S}.payer } }` },
  // the transactions page: the deals-lost board is an ASYNC server component (react-dom/server cannot render one) — its own guard judges it
  { parent: "app/dashboard/transactions/page.tsx", spec: "./deals-lost-board", code: () => "export function DealsLostBoard(){ return null }" },
  // the seller home: its five async server children are judged by their own guards; the kernel milestone filter passes rows through
  ...["./components/seller-mode/ShareMyHomeCard:ShareMyHomeCard", "@/app/components/portal/ContactVendorToolkitCard:ContactVendorToolkitCard",
    "@/app/components/portal/HomeValueReportCard:HomeValueReportCard", "@/app/components/negotiation/negotiation-mirror-panel:NegotiationMirrorPanel",
    "@/app/components/portal/milestone-education-panel:MilestoneEducationPanel"].map((x) => {
    const [spec, name] = x.split(":"); return { parent: SELLER_HOME, spec, code: () => `export function ${name}(){ return null }; export default ${name}` }
  }),
  { parent: SELLER_HOME, spec: "@/lib/kernel/portal", code: () => "export function selectClientMilestones(rows){ return rows ?? [] }" },
  // DRIVEN action files: their session, ledger and seat doors answer from fixtures; the rule under test is the file's own
  { parent: "app/actions/academy.ts?drive", spec: "@/lib/identity/get-agent-context", code: () => `export async function getAgentContext(){ return ${S}.actor }` },
  { parent: "app/actions/admin/invitations.ts?drive", spec: "@/lib/kernel/action-ledger", code: () => "export async function ledgerSessionAction(_m, fn){ return await fn() }" },
  { parent: "app/actions/admin/invitations.ts?drive", spec: "@/lib/kernel/users",
    code: () => `export async function redispatchInvitation(){ return { ok: true } }; export async function releaseInvitationSeat(){ return ${S}.seat }; export function invitationSeatReleaseNote(r){ return r && r.ok && r.why === "released" ? "Invitation revoked — the seat it held is free again." : null }` },
  { parent: "app/actions/admin/invitations.ts?drive", spec: "@/lib/onboarding/state-machine", code: () => "export async function advanceBrokerageOnboarding(){ return { ok: true, status: 'completed' } }" },
  { parent: "app/actions/admin/invitations.ts?drive", spec: "@/lib/auth/agent-work-oversight",
    code: () => "export async function resolveAgentWorkListScope(){ return { ok: true, scope: { kind: 'tenant', canWrite: true } } }; export function agentWorkInListScope(){ return true }" },
  { parent: "app/actions/transactions.ts?drive", spec: "@/lib/identity/get-agent-context", code: () => `export async function getAgentContext(){ return ${S}.actor }` },
  { parent: "app/actions/transactions.ts?drive", spec: "@/lib/auth/agent-work-oversight",
    code: () => `export async function resolveAgentWorkListScope(){ return ${S}.scope }; export function applyAgentWorkListScope(q){ return q }` },
  { parent: "app/actions/transactions.ts?drive", spec: "@/lib/application/transactions", code: () => "export {}" },
  { parent: "app/actions/transactions.ts?drive", spec: "@/lib/kernel/crm", code: () => "export async function createContactManually(){ return { ok: false } }" },
  { parent: "app/actions/portal-seller.ts?drive", spec: "@/lib/portal/require-contact-access", code: () => "export async function requireContactAccess(){ return { ok: true } }" },
  { parent: "app/actions/portal-seller.ts?drive", spec: "@/lib/kernel/notification-engine", code: () => "export async function processKernelEvent(){ return null }" },
  { parent: "app/actions/portal-seller.ts?drive", spec: "@/lib/kernel/events", code: () => "export const KernelEvent = new Proxy({}, { get: (_t, k) => String(k) })" },
  { parent: "app/actions/portal-seller.ts?drive", spec: "@/lib/storage/signed-doc-url", code: () => "export function documentOpenHref(){ return '#' }" },
]
/** Every server action outside a driven file answers from __FP2.act[name] when a test set it, else refuses. */
function actionStub(file: string | URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async (...a) => { const f = ${S}.act[${JSON.stringify(n)}]; return typeof f === "function" ? f(...a) : f !== undefined ? f : { ok: false, success: false, error: "guard stub" } }`).join("\n") || "export {}"
}
const ACTION_FILES = (path: string) => path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path)
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
function alias(spec: string): string {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : realUrl(spec.slice(2))
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const parent = String(ctx?.parentURL ?? "")
    for (const p of PARENT_STUBS) {
      const [file, q] = p.parent.split("?")
      if (spec === p.spec && parent === realUrl(file) + (q ? `?${q}` : "")) return { url: dataUrl(p.code()), shortCircuit: true }
    }
    if (spec === "react" && SHIMMED.some((f) => parent === realUrl(f))) return { url: dataUrl(reactShim(parent)), shortCircuit: true }
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if (parent.startsWith("data:")) return r
    const url = String(r.url ?? "")
    const path = url.split("?")[0]
    if (ACTION_FILES(path) && !url.includes("?drive")) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string, query = ""): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p) + query) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim()
/** The census's own text extraction (scripts/rendered-empty-states-guard.ts textOf): one line per text node between tags. */
const censusText = (html: string) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, "\n").replace(/<[^>]+>/g, "\n")
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&nbsp;/g, " ")
  .split("\n").map((l) => l.trim()).filter(Boolean).join("\n")
const quiet = async <T>(f: () => Promise<T>): Promise<T | { threw: string }> => {
  const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}
  try { return await f() } catch (err) { return { threw: String((err as Error)?.message ?? err).slice(0, 300) } } finally { console.error = e; console.warn = w }
}

// ── fixture ids ────────────────────────────────────────────────────────────────────────────────────────────────────────
const B1 = "11111111-1111-4111-8111-111111111111", B2 = "22222222-2222-4222-8222-222222222222"
const U_OWN = "a0000000-0000-4000-8000-000000000001", U_AGENT = "a0000000-0000-4000-8000-000000000002", U_TC = "a0000000-0000-4000-8000-000000000003"
const U_ADMIN = "a0000000-0000-4000-8000-000000000007", U_ISA = "a0000000-0000-4000-8000-00000000000b"
const L1 = "d0000000-0000-4000-8000-000000000001", C1 = "f0000000-0000-4000-8000-000000000001", INV = "b0000000-0000-4000-8000-000000000001"
const OFFICE = "e1000000-0000-4000-8000-000000000001", TEAM = "e2000000-0000-4000-8000-000000000001"
const person = (id: string, first: string, last: string, user_type: string, extra: Row = {}): Row =>
  ({ id, first_name: first, last_name: last, email: `${first.toLowerCase()}@larkhaven.example`, user_type, status: "active", brokerage_id: B1, created_at: "2026-10-01T12:00:00Z", location_id: null, team_id: null, deleted_at: null, ...extra })
const module_ = (id: string, title: string, channels: string[]): Row => ({ id, title, summary: `${title} summary`, body: "", audience_roles: ["agent"], gap_tags: [], stage_tags: [], channels,
  estimated_minutes: 5, view_count: 3, cover_image_url: null, status: "published", authored_by: null, created_at: "2026-11-01T00:00:00Z" })

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__FP2.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { const e = console.error; console.error = () => {}; try { return renderToStaticMarkup(el) } catch (err) { return `THREW ${String((err as Error)?.message ?? err).slice(0, 300)}` } finally { console.error = e } }
  /** An async server page: call it, then render what it returned. A redirect / throw is reported, never swallowed. */
  const renderPage = async (Page: any, props: any = {}): Promise<string> => {
    if (typeof Page !== "function") return "NOT LOADED"
    const r = await quiet(async () => render(await Page(props)))
    return typeof r === "string" ? r : `THREW ${r.threw}`
  }

  // ═══ I1. ACADEMY ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("I1 · Academy: a refused course read is said; a category no writer fills is not \"being prepared\"")
  {
    const AA = await load("app/actions/academy.ts", "?drive")
    const getContent = fn(AA, "getAcademyContent")
    const drive = async (tables: Record<string, Row[]>, refuse: string[] = []) => { G.__FP2.db = fakeDb(tables, new Set(refuse)); return getContent ? quiet(() => getContent({ searchQuery: "" })) : { threw: absent("getAcademyContent") } }
    const refused = await drive({}, ["learning_modules"])
    check("I1a NEGATIVE (red at base) — a REFUSED learning_modules read returns null (\"could not be read\"), never [] (which every surface draws as an empty library)",
      refused === null, refused)
    const library = { learning_modules: [module_("m1", "Listing presentation", ["article"]), module_("m2", "Open house checklist", ["article"]), module_("m3", "Pricing conversations", ["video"])] }
    const read = (await drive(library)) as any
    check("I1a POSITIVE CONTROL — a readable library comes back as rows in the page's vocabulary (2 sop, 1 loom_link)",
      Array.isArray(read) && read.filter((r: Row) => r.type === "sop").length === 2 && read.filter((r: Row) => r.type === "loom_link").length === 1, read)
    // FP2 residual: the Template Marketplace read follows the same rule — null = could not be read, never [].
    {
      const getTpl = fn(AA, "getMarketplaceTemplates")
      G.__FP2.actor = { isAuthenticated: true, userId: U_AGENT, brokerageId: B1, userType: "agent", agentId: "ag-1" }
      G.__FP2.db = fakeDb({ template_marketplace: [] }, new Set(["template_marketplace"]))
      const tplRefused = getTpl ? await quiet(() => getTpl({ searchQuery: "" })) : { threw: absent("getMarketplaceTemplates") }
      G.__FP2.db = fakeDb({ template_marketplace: [{ id: "tpl-1", template_name: "Price objection reply", template_body: "x", template_type: "script", visibility: "global", rating: 4, usage_count: 3, metadata: null, created_at: "2026-11-01T00:00:00Z", updated_at: null }] })
      const tplRead = getTpl ? ((await quiet(() => getTpl({ searchQuery: "" }))) as any) : null
      check("I1i NEGATIVE — a REFUSED template_marketplace read returns null (\"could not be read\"), never [] (\"No templates found\")", tplRefused === null, tplRefused)
      check("I1i POSITIVE CONTROL — a readable marketplace comes back as its rows", Array.isArray(tplRead) && tplRead.length === 1 && tplRead[0].id === "tpl-1", tplRead)
      G.__FP2.actor = null
    }

    const DF = await load("lib/education/delivery-format.ts")
    const authored = fn(DF, "isAuthoredAcademyType")
    check("I1b NEGATIVE (red at base) — which Academy categories a WRITER can fill is derived from the writers' own channel rule: sop and loom_link yes, case_study no",
      !!authored && authored("sop") === true && authored("loom_link") === true && authored("case_study") === false, authored ? null : absent("isAuthoredAcademyType"))

    const CC = await load("app/academy/components/os/academy-command-strip.tsx")
    const state = fn(CC, "academyCategoryState")
    check("I1c NEGATIVE (red at base) — academyCategoryState: an unread library is \"unread\"; an empty category no writer fills is \"elsewhere\"; an empty authored one is still \"counted\" (being prepared)",
      !!state && state("sop", null) === "unread" && state("case_study", []) === "elsewhere" && state("sop", []) === "counted" && state("case_study", [{ type: "case_study" }]) === "counted",
      state ? null : absent("academyCategoryState"))
    const icon = (p: any) => h("svg", p)
    const card = (p: Row) => (fn(CC, "CategoryCard") ? visible(render(h(CC.CategoryCard, { icon, description: "Ready-to-use content", ...p }))) : `NOT LOADED ${CC.__err}`)
    const elsewhere = card({ title: "Scripts & Templates", count: 0, state: "elsewhere" })
    check("I1d NEGATIVE (red at base) — Scripts & Templates (no Academy writer produces it) never says \"Course being prepared … once a manager publishes it\"; it points to the Template Marketplace",
      !/being prepared|once a manager publishes/i.test(elsewhere) && /Template Marketplace/.test(elsewhere), elsewhere)
    const unread = card({ title: "SOPs & Guides", count: 0, state: "unread" })
    check("I1e NEGATIVE (red at base) — over a refused read a category says it could not load, never \"Course being prepared\"", /Could not load/.test(unread) && !/being prepared/i.test(unread), unread)
    const preparing = card({ title: "Video Training", count: 0 })
    check("I1e POSITIVE CONTROL — an authored category with nothing published still reads \"Course being prepared\" (the owner ruling stands)", /Course being prepared/.test(preparing), preparing)
    const strip = (p: Row) => (fn(CC, "AcademyCommandStrip") ? visible(render(h(CC.AcademyCommandStrip, { agentName: "Ava", completedCount: 0, totalContent: 0, onGenerateLearningPath: () => {}, generating: false, ...p }))) : `NOT LOADED ${CC.__err}`)
    const stripUnread = strip({ contentUnavailable: true })
    check("I1f NEGATIVE (red at base) — the hero over a refused read says the courses could not be loaded, never \"No courses assigned yet\"",
      /couldn't load your courses/i.test(stripUnread) && !/No courses assigned yet/.test(stripUnread), stripUnread)
    check("I1f POSITIVE CONTROL — with a readable, empty library the hero still says \"No courses assigned yet\"", /No courses assigned yet/.test(strip({})))

    // The PAGE, end to end: whatever getAcademyContent answered is the state the page's effect would set (seeded by call order:
    // 1 = academyContent, 4 = loading); the page renders it.
    const PAGE = await load("app/academy/page.tsx")
    const KEY = realUrl("app/academy/page.tsx")
    const seeded = (content: unknown) => { G.__FP2.seed = { key: KEY, i: 0, values: { 1: content, 4: false } }; const out = PAGE.default ? render(h(PAGE.default)) : `NOT LOADED ${PAGE.__err}`; G.__FP2.seed = null; return out }
    const refusedHtml = seeded(refused)
    const refusedText = visible(refusedHtml)
    check("I1g NEGATIVE (red at base) — the Academy page over a refused read: \"could not load\" in the hero, the cards and the resource list — no \"being prepared\", no \"No courses assigned yet\"",
      /couldn't load your courses/i.test(refusedText) && /Could not load/.test(refusedText) && !/being prepared/i.test(refusedText) && !/No courses assigned yet/.test(refusedText) && /data-surface-state="error"/.test(refusedHtml),
      PAGE.__err ?? refusedText.slice(0, 400))
    const readText = visible(seeded(read))
    const after = (t: string, title: string) => t.slice(t.indexOf(title), t.indexOf(title) + 220)
    check("I1h NEGATIVE (red at base) — over a readable library the page counts 2 SOPs & Guides and 1 Video Training, and Scripts & Templates points to the marketplace instead of \"being prepared\"",
      /SOPs & Guides 2 resources/.test(readText) && /Video Training 1 resource\b/.test(readText) && !/being prepared/i.test(after(readText, "Scripts & Templates")) && /Template Marketplace/.test(after(readText, "Scripts & Templates")),
      { sop: after(readText, "SOPs & Guides").slice(0, 60), scripts: after(readText, "Scripts & Templates").slice(0, 160) })
  }

  // ═══ I2. INVITATIONS ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("I2 · Invitations: revoked-but-seat-held is a revoked row with a Release seat step, not \"Revoke failed\"")
  {
    const IV = await load("app/actions/admin/invitations.ts", "?drive")
    const revoke = fn(IV, "revokeInvitationAction")
    const tables = () => ({ users: [person(U_OWN, "Olivia", "Grant", "broker_owner")], user_invitations: [{ id: INV, brokerage_id: B1, status: "pending", invited_by: U_OWN, team_id: null, email: "rae@larkhaven.example" }] })
    const run = async (seat: Row) => { const t = tables(); G.__FP2.db = fakeDb(t); G.__FP2.authUser = { id: U_OWN }; G.__FP2.seat = seat; return { r: (revoke ? await quiet(() => revoke(INV)) : { threw: absent("revokeInvitationAction") }) as any, t } }
    const partial = await run({ ok: false, error: "the invitee's seat was not released (permission denied)" })
    check("I2a NEGATIVE (red at base) — the action says WHICH half landed: revoked: true, seatReleased: false (still ok:false — the seat is still billed)",
      partial.r?.ok === false && partial.r.revoked === true && partial.r.seatReleased === false && partial.t.user_invitations[0].status === "revoked", partial.r)
    const whole = await run({ ok: true, why: "released", releasedUserId: "x" })
    check("I2a POSITIVE CONTROL — a clean revoke is ok:true, seatReleased:true, and the invitation is revoked", whole.r?.ok === true && whole.r.seatReleased === true && whole.t.user_invitations[0].status === "revoked", whole.r)

    const TB = await load("app/dashboard/admin/users/invitations/invitations-table.tsx")
    const KEY = realUrl("app/dashboard/admin/users/invitations/invitations-table.tsx")
    // The table's OWN click path, pressed: call the component (drive mode), find the named button in the tree it returns, press its
    // onClick with the revoke door answering `answer`, await the transition, and read the state its handler wrote (by call order:
    // 0 rows · 1 feedback · 3 seatReleasePending). Pressing again re-calls the component over the state the last press left.
    type Press = { rows: any[]; feedback: string | null; seatPending: Record<string, boolean> | undefined; asked: unknown[]; err?: string }
    const kids = (el: any): any[] => { const c = el?.props?.children; return c == null ? [] : Array.isArray(c) ? c.flat(Infinity) : [c] }
    const textOf = (el: any): string => typeof el === "string" || typeof el === "number" ? String(el) : kids(el).map(textOf).join("")
    const findButton = (el: any, ok: (b: any) => boolean): any => {
      if (!el || typeof el !== "object") return null
      if (Array.isArray(el)) { for (const x of el.flat(Infinity)) { const f = findButton(x, ok); if (f) return f } return null }
      if (typeof el.props?.onClick === "function" && ok(el)) return el
      for (const k of kids(el)) { const f = findButton(k, ok); if (f) return f }
      return null
    }
    const drive = { key: KEY, i: 0, slots: {} as Record<number, { v: any }>, pending: [] as Promise<unknown>[] }
    const press = async (initial: any[], ok: (b: any) => boolean, answer: unknown, fresh: boolean): Promise<Press> => {
      const asked: unknown[] = []
      if (fresh) drive.slots = {}
      if (!TB.InvitationsTable) return { rows: [], feedback: null, seatPending: undefined, asked, err: `NOT LOADED ${TB.__err}` }
      G.__FP2.drive = drive
      try {
        drive.i = 0; drive.pending = []
        const button = findButton(TB.InvitationsTable({ initialRows: initial }), ok)
        if (!button) return { rows: drive.slots[0]?.v, feedback: drive.slots[1]?.v, seatPending: drive.slots[3]?.v, asked, err: "no such button" }
        G.__FP2.act.revokeInvitationAction = async (id: unknown) => { asked.push(id); return answer }
        button.props.onClick()
        await Promise.all(drive.pending)
        return { rows: drive.slots[0]?.v, feedback: drive.slots[1]?.v, seatPending: drive.slots[3]?.v, asked }
      } catch (e) { return { rows: [], feedback: null, seatPending: undefined, asked, err: String((e as Error)?.message ?? e).slice(0, 200) } }
      finally { G.__FP2.drive = null; delete G.__FP2.act.revokeInvitationAction }
    }
    const isRevoke = (b: any) => textOf(b).trim() === "Revoke"
    const isRelease = (b: any) => /^Release the seat /.test(String(b.props["aria-label"] ?? ""))
    const pendingRow = { id: INV, email: "rae@larkhaven.example", first_name: "Rae", last_name: "Quinn", user_type: "tc", status: "pending", invited_by_name: "Olivia Grant", days_until_expiry: 5, accepted_at: null }
    const p1 = await press([pendingRow], isRevoke, partial.r, true)
    check("I2b NEGATIVE (red at base) — pressing Revoke on that answer leaves the row REVOKED, the seat release pending, and a sentence that says the invitation is revoked (never \"Revoke failed\")",
      !p1.err && p1.rows?.[0]?.status === "revoked" && p1.seatPending?.[INV] === true && /revoked/i.test(p1.feedback ?? "") && !/Revoke failed/.test(p1.feedback ?? "") && p1.asked[0] === INV,
      { status: p1.rows?.[0]?.status, seatPending: p1.seatPending, feedback: p1.feedback, asked: p1.asked, err: p1.err })
    const p4 = await press([pendingRow], isRelease, whole.r, false)
    check("I2b …then pressing Release seat asks the same door for the same invitation, and the row stays revoked with nothing pending and the action's own note",
      !p4.err && p4.asked[0] === INV && p4.rows?.[0]?.status === "revoked" && p4.seatPending?.[INV] === false && /seat it held is free/.test(p4.feedback ?? ""),
      { status: p4.rows?.[0]?.status, seatPending: p4.seatPending, feedback: p4.feedback, asked: p4.asked, err: p4.err })
    const p2 = await press([pendingRow], isRevoke, { ok: false, error: "Forbidden" }, true)
    check("I2b POSITIVE CONTROL — pressing Revoke on a refusal that revoked nothing keeps the row pending, leaves no release step, and says \"Revoke failed\"",
      !p2.err && p2.rows?.[0]?.status === "pending" && !p2.seatPending?.[INV] && /Revoke failed: Forbidden/.test(p2.feedback ?? ""), { status: p2.rows?.[0]?.status, feedback: p2.feedback, err: p2.err })
    const p3 = await press([pendingRow], isRevoke, whole.r, true)
    check("I2b …a clean revoke: row revoked, nothing pending, the action's own note",
      !p3.err && p3.rows?.[0]?.status === "revoked" && !p3.seatPending?.[INV] && /seat it held is free/.test(p3.feedback ?? ""), { status: p3.rows?.[0]?.status, feedback: p3.feedback, err: p3.err })
    const row = { ...pendingRow, status: "revoked", days_until_expiry: null }
    G.__FP2.seed = { key: KEY, i: 0, values: { 0: [row], 1: p1.feedback ?? "x", 3: { [INV]: true } } }
    const html = TB.InvitationsTable ? render(h(TB.InvitationsTable, { initialRows: [row] })) : `NOT LOADED ${TB.__err}`
    G.__FP2.seed = null
    check("I2c NEGATIVE (red at base) — the revoked row whose seat is still held offers a named \"Release seat\" button (it re-asks the same door, which completes the release)",
      /<button[^>]*aria-label="Release the seat Rae Quinn(?:&#x27;|')s invitation held"[^>]*>[\s\S]*?Release seat/.test(html) && /Revoked/.test(visible(html)), visible(html).slice(0, 300))
    const plainHtml = TB.InvitationsTable ? render(h(TB.InvitationsTable, { initialRows: [row] })) : ""
    check("I2c POSITIVE CONTROL — a revoked row with nothing pending has no Release seat button", !/Release seat/.test(plainHtml) && /Revoked/.test(visible(plainHtml)))
    check("I2d the table asks the ONE revoke door for the retry (no second release path)", /handleReleaseSeat[\s\S]{0,400}revokeInvitationAction\(id\)/.test(code("app/dashboard/admin/users/invitations/invitations-table.tsx")))
  }

  // ═══ I3. TRANSACTIONS ══════════════════════════════════════════════════════════════════════════════════════════════
  section("I3 · Transactions: a coordinator with no agents row sees the deals assigned to them")
  {
    const TA = await load("app/actions/transactions.ts", "?drive")
    const getTx = fn(TA, "getTransactions")
    const deal = { id: "t0000000-0000-4000-8000-000000000001", brokerage_id: B1, agent_id: "ag-1", property_address: "41 Harbor Lane, Destin FL", status: "under_contract", purchase_price: 512000, deal_type: "purchase", created_at: "2026-11-20T00:00:00Z" }
    G.__FP2.actor = { isAuthenticated: true, userId: U_TC, brokerageId: B1, userType: "tc", agentId: null }
    G.__FP2.scope = { ok: true, scope: { brokerageId: B1, kind: "assigned", canWrite: true, agentIds: [], assigned: { contactIds: [], listingIds: [], dealIds: [deal.id] } } }
    G.__FP2.db = fakeDb({ transactions: [deal] })
    const r = getTx ? ((await quiet(() => getTx())) as any) : { threw: absent("getTransactions") }
    check("I3a NEGATIVE (red at base) — getTransactions says which list scope it served (scopeKind: \"assigned\" for a coordinator), from the SESSION's scope",
      r?.success === true && r.scopeKind === "assigned" && (r.data ?? []).length === 1, r)

    const PAGE = await load("app/dashboard/transactions/page.tsx")
    const drive = async (tx: any, agents: Row[] = []) => {
      G.__FP2.db = fakeDb({ agents, brokerages: [{ id: B1, name: "Larkhaven Realty Group", logo_url: null }], deal_health_scores: [] })
      G.__FP2.authUser = { id: U_TC }; G.__FP2.act = { getTransactions: tx }
      const out = await renderPage(PAGE.default); G.__FP2.act = {}; return out
    }
    const tcEmptyHtml = await drive({ success: true, data: [], scopeKind: "assigned" })
    const tcEmpty = visible(tcEmptyHtml)
    check("I3b NEGATIVE (red at base) — a coordinator (no agents row) with nothing assigned is told \"No deals are assigned to you yet\" — not \"Finishing your account setup\", not an agent's create-from-contact",
      /No deals are assigned to you yet/.test(tcEmpty) && !/Finishing your account setup/.test(tcEmpty) && !/Create from Contact/.test(tcEmpty), PAGE.__err ?? tcEmpty.slice(0, 300))
    const tcDealHtml = await drive({ success: true, data: [deal], scopeKind: "assigned" })
    const tcDeal = visible(tcDealHtml)
    check("I3c NEGATIVE (red at base) — with a deal assigned, the coordinator sees it (\"41 Harbor Lane\") and no portfolio scan (that door scans an AGENT's own book)",
      /41 Harbor Lane/.test(tcDeal) && !/Finishing your account setup/.test(tcDeal) && !/AI Portfolio Risk Scan/.test(tcDeal), tcDeal.slice(0, 300))
    const ownHtml = await drive({ success: true, data: [], scopeKind: "own" })
    check("I3d POSITIVE CONTROL — an AGENT seat whose agents row is still missing is still told \"Finishing your account setup\"", /Finishing your account setup/.test(visible(ownHtml)), visible(ownHtml).slice(0, 200))
    const agentHtml = await drive({ success: true, data: [deal], scopeKind: "own" }, [{ id: "ag-1", user_id: U_TC, brokerage_id: B1 }])
    check("I3d POSITIVE CONTROL — an agent WITH an agents row and an open deal still gets the portfolio scan", /AI Portfolio Risk Scan/.test(visible(agentHtml)) && /41 Harbor Lane/.test(visible(agentHtml)), visible(agentHtml).slice(0, 200))
    // FP2 residual: a seat that works no deals (the lead desk) is told the page is not open to its role — never the failure card.
    G.__FP2.actor = { isAuthenticated: true, userId: U_ISA, brokerageId: B1, userType: "isa", agentId: null }
    G.__FP2.scope = { ok: true, scope: { brokerageId: B1, kind: "lead_desk", canWrite: false, agentIds: [] } }
    G.__FP2.db = fakeDb({ transactions: [deal] })
    const isaTx = getTx ? ((await quiet(() => getTx())) as any) : null
    check("I3e NEGATIVE — getTransactions for a lead-desk seat answers a ROLE refusal (seatRefused: true), with no deal", isaTx?.success === false && isaTx.seatRefused === true && (isaTx.data ?? []).length === 0, isaTx)
    const isaPage = visible(await drive({ success: false, error: "Your seat does not work on transactions.", data: [], seatRefused: true }))
    check("I3e NEGATIVE — the page tells that seat Transactions is not open to its role, never \"We couldn't load your transactions\"",
      /Transactions is not open to your role/.test(isaPage) && !/couldn.t load your transactions/i.test(isaPage), isaPage.slice(0, 300))
    const outage = visible(await drive({ success: false, error: "Your transactions could not be read right now. Try again in a moment.", data: [] }))
    check("I3e POSITIVE CONTROL — a refused READ (no seatRefused) still gets the failure card, not a role notice",
      /couldn.t load your transactions/i.test(outage) && !/not open to your role/.test(outage), outage.slice(0, 300))
  }

  // ═══ I4. OWN PLAN ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("I4 · /own-plan/[token]: ?done= never overrides an invalid or unreadable link")
  {
    const PAGE = await load("app/own-plan/[token]/page.tsx")
    const drive = async (view: Row, done: string) => { G.__FP2.act = { getSponsorOfferByLinkAction: view }; const out = visible(await renderPage(PAGE.default, { params: Promise.resolve({ token: "t.k" }), searchParams: Promise.resolve({ done }) })); G.__FP2.act = {}; return out }
    const invalid = await drive({ ok: false, code: "link_invalid", error: "x" }, "started")
    check("I4a NEGATIVE (red at base) — an expired / invalid link with ?done=started says the link is not valid, never \"Your own plan has started\"",
      /has expired or is not valid/.test(invalid) && !/has started/.test(invalid), PAGE.__err ?? invalid)
    const refusedRead = await drive({ ok: false, code: "read_refused", error: "x" }, "declined")
    check("I4b NEGATIVE (red at base) — an unreadable offer with ?done=declined says it could not be loaded, never \"You declined\"", /could not be loaded/.test(refusedRead) && !/You declined/.test(refusedRead), refusedRead)
    const converted = await drive({ ok: false, code: "link_used", status: "converted" }, "started")
    check("I4c POSITIVE CONTROL — a spent link whose RECORD says converted still reads \"Your own plan has started\" (the status comes from the record)", /Your own plan has started/.test(converted), converted)
  }

  // ═══ I5. SELLER LISTING ════════════════════════════════════════════════════════════════════════════════════════════
  section("I5 · The seller's listing read carries the MLS verification, so a verified listing says \"Live on the MLS\"")
  {
    const RS = await load("lib/portal/resolve-seller-context.ts")
    const PF = await load("app/components/features/portal/portal-facts.ts")
    const listing = { id: L1, seller_contact_id: C1, address: "12 Gulf Breeze Way", city: "Destin", state: "FL", list_price: 650000, status: "active", listing_date: "2026-10-20",
      go_live_date: "2026-11-01", mls_live_date_actual: "2026-11-03", go_live_confirmed_at: "2026-11-03T15:00:00Z", go_live_confirmed_source: "idx", mls_live_date_basis: "feed_list_date",
      mls_live_timezone: "America/Chicago", bedrooms: 3, bathrooms: 2, sqft: 1800, public_remarks: null, primary_photo_url: null }
    G.__FP2.db = fakeDb({ listings: [listing] })
    const read = fn(RS, "readSellerListing") ? ((await quiet(() => RS.readSellerListing(G.__FP2.db, C1))) as any) : { threw: absent("readSellerListing") }
    const line = fn(PF, "listingMarketLine") && read?.listing ? PF.listingMarketLine(read.listing, new Date("2026-12-01T12:00:00Z")) : null
    check("I5a NEGATIVE (red at base) — a feed-verified listing, read through the seller's ONE listing read, says \"Live on the MLS since Nov 3, 2026\" (base: \"(planned date)\" from Nov 1)",
      !!line && line.basis === "verified" && /^Live on the MLS since Nov 3, 2026$/.test(String(line.dateLabel)) && line.days === 28, { line, cols: read?.listing && Object.keys(read.listing) })
    check("I5b the read carries all five live-date columns the reader uses (projected by the fake: a column not selected is absent)",
      !!read?.listing && ["mls_live_date_actual", "go_live_confirmed_at", "go_live_confirmed_source", "mls_live_date_basis", "mls_live_timezone"].every((c) => c in read.listing), read?.listing && Object.keys(read.listing))
    const truth = fn(PF, "listingMarketLine") ? PF.listingMarketLine(listing).days : null
    check("I5c NEGATIVE (red at base) — the materialized dom counts from the date the line prints (the verified Nov 3), not from the planned Nov 1",
      typeof read?.listing?.dom === "number" && read.listing.dom === truth, { dom: read?.listing?.dom, verifiedDays: truth })
    const planned = { ...listing, mls_live_date_actual: null, go_live_confirmed_at: null, go_live_confirmed_source: null }
    G.__FP2.db = fakeDb({ listings: [planned] })
    const pr = fn(RS, "readSellerListing") ? ((await quiet(() => RS.readSellerListing(G.__FP2.db, C1))) as any) : null
    const pline = fn(PF, "listingMarketLine") && pr?.listing ? PF.listingMarketLine(pr.listing, new Date("2026-12-01T12:00:00Z")) : null
    check("I5 POSITIVE CONTROL — an unverified listing still says \"(planned date)\" (the verified label is earned by the evidence, not by the select)", /\(planned date\)$/.test(String(pline?.dateLabel)), pline)
  }

  // ═══ I6. COORDINATOR ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("I6 · Coordinator home: \"Ask an admin to set me up\" is offered only to a transaction coordinator")
  {
    const PAGE = await load("app/dashboard/coordinator/page.tsx")
    const tables = () => ({ users: [person(U_OWN, "Olivia", "Grant", "broker_owner"), person(U_ADMIN, "Marcus", "Bell", "broker_admin"), person(U_TC, "Rae", "Quinn", "tc"), person(U_AGENT, "Ava", "Cole", "agent"), person(U_ISA, "Ida", "Shore", "isa")], transaction_coordinators: [] as Row[] })
    const as = async (userId: string, userType: string) => { G.__FP2.actor = { isAuthenticated: true, userId, brokerageId: B1, userType, agentId: null }; G.__FP2.db = fakeDb(tables()); return renderPage(PAGE.default, { searchParams: Promise.resolve({}) }) }
    for (const [uid, type, who] of [[U_AGENT, "agent", "an agent"], [U_ISA, "isa", "an ISA"]] as const) {
      const html = await as(uid, type)
      const t = visible(html)
      check(`I6a NEGATIVE (red at base) — ${who} is NOT offered \"Ask an admin to set me up\" (the door refuses every non-coordinator); the card says the workspace is for coordinators and links to their deals`,
        !/Ask an admin/.test(t) && /This workspace is for transaction coordinators/.test(t) && /href="\/dashboard\/transactions"/.test(html) && !/href="\/dashboard"/.test(html), PAGE.__err ?? t.slice(0, 300))
    }
    const tcHtml = await as(U_TC, "tc")
    const tc = visible(tcHtml)
    // Wave 159 round QZ (lane SC): the pin moved — a coordinator with no profile and NO assigned deals is no longer offered the
    // Deals link ("Open your deals" led to a list that had to be empty: deals are assigned to a coordinator PROFILE). The rule is
    // unchanged: the coordinator IS offered "Ask an admin to set me up", with who can fix it.
    check("I6b POSITIVE CONTROL — a transaction coordinator with no profile IS offered \"Ask an admin to set me up\", with who can fix it, and no Deals link while none can be assigned",
      /Ask an admin to set me up/.test(tc) && /Olivia Grant/.test(tc) && !/href="\/dashboard\/transactions"/.test(tcHtml), tc.slice(0, 300))
    check("I6c NEGATIVE (red at base) — the coordinator's \"meanwhile\" line no longer promises \"the brokerage's active deals\" (a coordinator sees only the deals assigned to them)",
      !/brokerage's active deals/.test(tc) && /deals assigned to you/.test(tc), tc.match(/Until then[^.]*\./)?.[0] ?? tc.slice(0, 300))
    const adminHtml = await as(U_OWN, "broker_owner")
    check("I6 POSITIVE CONTROL — an admin is sent to the coordinator roster, not asked to ask", /href="\/dashboard\/settings\/team\/tc"/.test(adminHtml) && !/Ask an admin/.test(visible(adminHtml)))
  }

  // ═══ I7. ADMIN USERS ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("I7 · /dashboard/admin/users: a refused office/team read is said, never drawn as \"unplaced\"")
  {
    const PAGE = await load("app/dashboard/admin/users/page.tsx")
    const base = () => ({ users: [person(U_OWN, "Olivia", "Grant", "broker_owner"), person(U_AGENT, "Ava", "Cole", "agent", { location_id: OFFICE, team_id: TEAM })],
      brokerages: [{ id: B1, name: "Larkhaven Realty Group", plan_tier: "brokerage", billing_metadata: null }], agents: [{ user_id: U_AGENT, brokerage_id: B1 }], transaction_coordinators: [] as Row[],
      locations: [{ id: OFFICE, name: "Harbor Office", brokerage_id: B1 }], teams: [{ id: TEAM, name: "Bayside Team", brokerage_id: B1, deleted_at: null }] })
    G.__FP2.authUser = { id: U_OWN }; G.__FP2.seatUsage = { ok: true, seatCount: 2, seatHolderIds: [U_OWN, U_AGENT] }; G.__FP2.vendorSeats = {}
    const drive = async (refuse: string[]) => { G.__FP2.db = fakeDb(base(), new Set(refuse)); return visible(await renderPage(PAGE.default)) }
    const refused = await drive(["locations"])
    check("I7a NEGATIVE (red at base) — a refused offices read says \"Office and team names could not be loaded\", and Ava's row says her placement could not be loaded",
      /Office and team names could not be loaded/.test(refused) && /Ava Cole[\s\S]{0,200}Placement could not be loaded/.test(refused), PAGE.__err ?? refused.slice(0, 400))
    const teamRefused = await drive(["teams"])
    check("I7a …the same for a refused teams read", /Office and team names could not be loaded/.test(teamRefused), teamRefused.slice(0, 300))
    const ok = await drive([])
    check("I7 POSITIVE CONTROL — with both reads succeeding Ava's row names \"Harbor Office · Bayside Team\" and no could-not-load line",
      /Harbor Office · Bayside Team/.test(ok) && !/could not be loaded/.test(ok), ok.slice(0, 400))
    // FP2 residual: a REFUSED read of the caller's own profile is not "you are an agent" — the page says it could not check.
    const profileRefused = await drive(["users"])
    check("I7c NEGATIVE — a refused profile read says it couldn't check access, never \"User administration is not open to your role\"",
      /couldn.t check your access to User administration/.test(profileRefused) && !/is not open to your role/.test(profileRefused) && !/Ava Cole/.test(profileRefused), profileRefused.slice(0, 300))
    G.__FP2.authUser = { id: U_AGENT }
    const agentSeat = await drive([])
    check("I7c POSITIVE CONTROL — a readable AGENT profile still gets the role notice (the gate is unchanged)", /User administration is not open to your role/.test(agentSeat), agentSeat.slice(0, 300))
    G.__FP2.authUser = { id: U_OWN }
  }

  // ═══ I8. FINANCIALS ════════════════════════════════════════════════════════════════════════════════════════════════
  section("I8 · /dashboard/financials: over a refused split read the tiles say Unavailable")
  {
    const PAGE = await load("app/dashboard/financials/page.tsx")
    const drive = async (refuse: string[]) => {
      G.__FP2.ctx = { isAuthenticated: true }; G.__FP2.db = fakeDb({ commission_splits: [], transactions: [] }, new Set(refuse))
      G.__FP2.act = { loadFinancialWorkspaceAction: { success: true, data: { agentId: "ag-1", brokerageId: B1, userType: "agent", accessLevel: "personal", validatedAt: "2026-12-01T00:00:00Z" } },
        loadAgentFinancialSummaryAction: { success: false, error: "x" } }
      const out = visible(await renderPage(PAGE.default)); G.__FP2.act = {}; G.__FP2.ctx = null; return out
    }
    const refused = await drive(["commission_splits"])
    const tile = (t: string, title: string) => t.slice(t.indexOf(title), t.indexOf(title) + 90)
    check("I8a NEGATIVE (red at base) — Avg Commission over a refused split read says \"Unavailable\", never \"No splits yet\"",
      /Commission detail unavailable/.test(refused) && /Unavailable/.test(tile(refused, "Avg Commission")) && !/No splits yet/.test(refused), PAGE.__err ?? tile(refused, "Avg Commission"))
    check("I8b NEGATIVE (red at base) — This Month over the same refused read is \"—\", never \"0 deals\"", !/\b0 deals\b/.test(tile(refused, "This Month")) && /—/.test(tile(refused, "This Month")), tile(refused, "This Month"))
    const empty = await drive([])
    check("I8 POSITIVE CONTROL — over a readable, empty ledger the tiles say \"No splits yet\" and \"0 deals\" (true statements)", /No splits yet/.test(empty) && /\b0 deals\b/.test(tile(empty, "This Month")), tile(empty, "Avg Commission"))
  }

  // ═══ I9. SETTINGS → USERS (regression) ═════════════════════════════════════════════════════════════════════════════
  section("I9 · /settings/users failure heading (ALREADY FIXED by 5ebea2cb8 — regression only)")
  {
    const PAGE = await load("app/settings/users/page.tsx")
    const drive = async (grants: Row[]) => {
      G.__FP2.db = fakeDb({ users: [], user_role_assignments: grants, brokerages: [{ id: B1, name: "Larkhaven Realty Group" }, { id: B2, name: "Coastline Homes" }] }, new Set(["users"]))
      G.__FP2.authUser = { id: U_OWN }; return visible(await renderPage(PAGE.default))
    }
    const two = await drive([{ user_id: U_OWN, brokerage_id: B1 }, { user_id: U_OWN, brokerage_id: B2 }])
    check("I9 a seat with grants in TWO tenants whose own row cannot be read names neither tenant", /couldn't load your people and seats|could not be read/i.test(two) && !/Larkhaven Realty Group|Coastline Homes/.test(two), PAGE.__err ?? two.slice(0, 300))
    const one = await drive([{ user_id: U_OWN, brokerage_id: B2 }])
    check("I9 POSITIVE CONTROL — with grants in ONE tenant the heading names it (Coastline Homes)", /Coastline Homes/.test(one), one.slice(0, 200))
  }

  // ═══ I10. SELLER HOME ══════════════════════════════════════════════════════════════════════════════════════════════
  section("I10 · Seller home: a refused messages / feedback / offers read is said, never \"Nothing new yet\"")
  {
    const RS = await load("lib/portal/resolve-seller-context.ts")
    const readFb = fn(RS, "readRecentFeedback")
    const fbTables = () => ({ showings: [{ id: "s1", listing_id: L1, scheduled_at: "2026-11-20T15:00:00Z", contact: { first_name: "Ben" } }], showing_feedback: [{ id: "f1", showing_id: "s1", created_at: "2026-11-21T00:00:00Z", overall_impression: "Loved it" }] })
    G.__FP2.db = fakeDb(fbTables(), new Set(["showing_feedback"]))
    const fbRefused = readFb ? ((await quiet(() => readFb(G.__FP2.db, L1, 3))) as any) : null
    check("I10a NEGATIVE (red at base) — readRecentFeedback reports a refused feedback read (error set), the feedback list empty", !!fbRefused && typeof fbRefused.error === "string" && fbRefused.feedback?.length === 0, fbRefused ?? absent("readRecentFeedback"))
    G.__FP2.db = fakeDb(fbTables())
    const fbOk = readFb ? ((await quiet(() => readFb(G.__FP2.db, L1, 3))) as any) : null
    check("I10a POSITIVE CONTROL — a readable feedback list comes back with no error and the one row", fbOk?.error === null && fbOk.feedback?.length === 1, { fbOk })
    // The plain-list wrapper that folded a refusal into [] is retired (its last caller, the seller listing page, moved to
    // readRecentFeedback). The RULE, read from stripped source so a tombstone naming it is not a call: no app/ or lib/ file
    // calls getRecentFeedback, and the listing page reads through readRecentFeedback and hands the card its refusal.
    {
      const walk = (d: string): string[] => readdirSync(join(ROOT, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === "node_modules" ? [] : walk(join(d, e.name))) : /\.(ts|tsx)$/.test(e.name) ? [join(d, e.name)] : [])
      const callers = ["app", "lib"].flatMap(walk).filter((f) => /\bgetRecentFeedback\s*\(/.test(blankComments(readFileSync(join(ROOT, f), "utf8"))))
      const LP = blankComments(readFileSync(join(ROOT, "app/portal/[contactId]/listing/page.tsx"), "utf8"))
      check("I10a NEGATIVE — no app/lib surface calls the refusal-swallowing getRecentFeedback (survivor: readRecentFeedback)", callers.length === 0, callers)
      check("I10a POSITIVE — the seller listing page reads feedback through readRecentFeedback and passes the refusal to the card", /readRecentFeedback\s*\(/.test(LP) && /unavailable=\{feedbackUnavailable\}/.test(LP) && /showingsUnavailable=\{showingStats\.unavailable\}/.test(LP), null)
      // POSITIVE CONTROL for the finder: the same regex DOES see a live call in a specimen.
      check("I10a POSITIVE CONTROL — the caller finder recognises a live getRecentFeedback( call", /\bgetRecentFeedback\s*\(/.test(blankComments("const x = await getRecentFeedback(db, id)")) && !/\bgetRecentFeedback\s*\(/.test(blankComments("// getRecentFeedback(db, id) retired")), null)
    }
    // getShowingStats over a refused showings read says unavailable; over a readable list it does not (FP2 residual).
    G.__FP2.db = fakeDb(fbTables(), new Set(["showings"]))
    const stRefused = fn(RS, "getShowingStats") ? ((await quiet(() => RS.getShowingStats(G.__FP2.db, L1))) as any) : null
    G.__FP2.db = fakeDb(fbTables())
    const stOk = fn(RS, "getShowingStats") ? ((await quiet(() => RS.getShowingStats(G.__FP2.db, L1))) as any) : null
    check("I10c NEGATIVE — getShowingStats over a REFUSED showings read says unavailable: true (never a silent 0 showings)", stRefused?.unavailable === true && stRefused.total === 0, stRefused)
    check("I10c POSITIVE CONTROL — over a readable list it counts the showing and says nothing is unavailable", stOk?.unavailable === false && stOk.total === 1, stOk)
    G.__FP2.db = fakeDb({ offers: [] }, new Set(["offers"]))
    const offRefused = fn(RS, "getOfferSummary") ? ((await quiet(() => RS.getOfferSummary(G.__FP2.db, L1))) as any) : null
    G.__FP2.db = fakeDb({ offers: [] })
    const offEmpty = fn(RS, "getOfferSummary") ? ((await quiet(() => RS.getOfferSummary(G.__FP2.db, L1))) as any) : null
    check("I10b NEGATIVE (red at base) — getOfferSummary over a refused offers read says unavailable: true; over a readable empty list it does not", offRefused?.unavailable === true && offRefused.total === 0 && !offEmpty?.unavailable, { offRefused, offEmpty })

    const PS = await load("app/actions/portal-seller.ts", "?drive")
    const dash = fn(PS, "getSellerDashboardData")
    const sellerTables = () => ({ contacts: [{ id: C1, first_name: "Dana", last_name: "Price", agent_id: null }], listings: [{ id: L1, seller_contact_id: C1, address: "12 Gulf Breeze Way", status: "active", listing_date: "2026-10-20", go_live_date: "2026-11-01" }],
      listing_metrics: [], transactions: [], ...fbTables(), offers: [] })
    G.__FP2.db = fakeDb(sellerTables(), new Set(["showing_feedback", "offers"]))
    const d = dash ? ((await quiet(() => dash(C1))) as any) : { threw: absent("getSellerDashboardData") }
    check("I10c NEGATIVE (red at base) — getSellerDashboardData carries the refusals through: feedbackUnavailable and offerSummary.unavailable",
      d?.feedbackUnavailable === true && d?.offerSummary?.unavailable === true && d.accessDenied === false, d)
    G.__FP2.db = fakeDb(sellerTables())
    const dOk = dash ? ((await quiet(() => dash(C1))) as any) : null
    check("I10c POSITIVE CONTROL — readable reads carry no refusal flag and the feedback row", dOk?.feedbackUnavailable === false && !dOk?.offerSummary?.unavailable && dOk?.recentFeedback?.length === 1, dOk)

    const HOME = await load(SELLER_HOME)
    const listing = { id: L1, seller_contact_id: C1, address: "12 Gulf Breeze Way", city: "Destin", state: "FL", list_price: 650000, status: "active", listing_status: "active", listing_date: "2026-10-20",
      go_live_date: "2026-11-01", dom: 30, bedrooms: 3, bathrooms: 2, square_feet: 1800, description: null, primary_photo_url: null }
    const dashboard = (over: Row = {}) => ({ contactId: C1, contactName: "Dana", listing, metrics: null, transactionId: null, agentId: null, showingStats: { thisWeek: 0, total: 0, avgRating: null },
      recentFeedback: [], offerSummary: { total: 0, highest: null, accepted: null, pending: 0 }, accessDenied: false, feedbackUnavailable: false, ...over })
    const drive = async (dashOver: Row, refuse: string[]) => {
      G.__FP2.db = fakeDb({ client_portal_messages: [], learning_assignments: [], transparency_updates: [] }, new Set(refuse))
      // the preview reads through getPortalMessages (gated, service client); a refused read answers as that action does
      G.__FP2.act = { getSellerDashboardData: dashboard(dashOver), getMarketPosition: { report: null, comparison: null }, getSellerVendors: { assignments: [], error: null }, getShowingInsights: null,
        getPortalMessages: refuse.includes("client_portal_messages") ? { success: false, error: "Failed to load messages" } : { success: true, messages: [] } }
      const out = HOME.default ? await renderPage(HOME.default, { contactId: C1 }) : `NOT LOADED ${HOME.__err}`; G.__FP2.act = {}; return out
    }
    const msgHtml = await drive({}, ["client_portal_messages"])
    const msg = visible(msgHtml)
    const quietLine = (t: string) => t.match(/Nothing new yet in [^—]*—/)?.[0] ?? ""
    check("I10d NEGATIVE (red at base) — a refused messages read says \"We couldn't load your messages\" and messages is NOT in the \"Nothing new yet\" line",
      /We couldn't load your messages/.test(msg) && !/messages/.test(quietLine(msg)) && /data-unread-sections/.test(msgHtml), HOME.__err ?? (quietLine(msg) || msg.slice(0, 300)))
    const allHtml = await drive({ feedbackUnavailable: true, offerSummary: { total: 0, highest: null, accepted: null, pending: 0, unavailable: true } }, [])
    const all = visible(allHtml)
    check("I10e NEGATIVE (red at base) — refused feedback and offers reads are said (\"We couldn't load your showing feedback or offers\") and neither is in the quiet line",
      /We couldn't load your showing feedback or offers/.test(all) && !/feedback|offers/.test(quietLine(all)) && /Nothing new yet in messages/.test(all), quietLine(all) || all.slice(0, 300))
    const fine = visible(await drive({}, []))
    check("I10 POSITIVE CONTROL — readable and empty, the quiet line names all three (\"Nothing new yet in showing feedback, offers or messages\") and nothing says couldn't load",
      /Nothing new yet in showing feedback, offers or messages/.test(fine) && !/couldn't load/.test(fine), quietLine(fine) || fine.slice(0, 300))
    check("I10 the empty-message card stays gone (fe-guard C6: no \"No messages yet\" on the seller home)", !/No messages yet/.test(code(SELLER_HOME)))
  }

  // ═══ E. RENDERED EMPTY STATES ═════════════════════════════════════════════════════════════════════════════════════
  section("E · the five list components test:rendered-empty-states named (NO_SENTENCE) — mounted with the census's own props")
  {
    // The census's sentence finder, read from its source (never restated): if the census changes its rule, this follows.
    const censusSrc = raw("scripts/rendered-empty-states-guard.ts")
    const m = /const EMPTY_SENTENCE = \/(.+)\/([a-z]*)\s*$/m.exec(censusSrc)
    const EMPTY = m ? new RegExp(m[1], m[2]) : null
    check("E0 POSITIVE CONTROL — the census's EMPTY_SENTENCE was read and still judges: \"No items yet\" passes, a heading-only text does not, \"no credit card required\" does not",
      !!EMPTY && EMPTY.test("Items\nNo items yet — add your first one.") && !EMPTY.test("Transactions overview\n0 rows") && !EMPTY.test("Start a trial\nno credit card required."))
    const say = (html: string) => censusText(html)
    const judged = (label: string, file: string, exportName: string, props: Row, also?: (text: string) => boolean, alsoWhat?: string) => async () => {
      const mod = await load(file)
      const C = mod?.[exportName]
      const html = typeof C === "function" ? render(h(C, props)) : `NOT LOADED ${mod.__err}`
      const text = say(html)
      check(`${label} NEGATIVE (red at base) — ${file} (${exportName}) on the census's props says it is empty${alsoWhat ? ` · ${alsoWhat}` : ""}`,
        !!EMPTY && !/^THREW|^NOT LOADED/.test(html) && EMPTY.test(text) && (also ? also(text) : true), text.slice(0, 300))
    }
    // Props as the census builds them (scripts/rendered-empty-states-guard.ts placeholderFor): arrays [], a required string its own
    // name, an optional string undefined, a `| null` type null, a capitalised type {}, `any` undefined.
    await judged("E1", "app/dashboard/admin/command-center/manager-activity-feed.tsx", "ManagerActivityFeed", { activity: [], handled: null },
      (t) => /count of what ran is unavailable/.test(t), "and still says the count is unavailable")()
    await judged("E2", "app/dashboard/admin/learning-modules/approvals/approvals-client.tsx", "ApprovalsClient", { initialRows: [], recentDecisions: [] },
      (t) => /waiting for review/.test(t), "through the shared empty state")()
    await judged("E3", "app/embed/[publicId]/embed-widget.tsx", "EmbedWidget", { publicId: "publicId", visitorId: "visitorId", origin: null, originTicket: undefined, referrer: null, pageUrl: null,
      welcomeMessage: "welcomeMessage", enabledModes: [], leadCaptureMode: "immediate", leadCaptureFields: [], label: "label", style: {}, deployment: undefined, onClose: undefined, consentBrandName: undefined },
      (t) => /welcomeMessage/.test(t), "beneath the welcome, before the visitor has written")()
    await judged("E4", "app/settings/billing/current-plan-card.tsx", "CurrentPlanCard", { subscription: undefined, tier: undefined, tiers: [], brokerageId: "brokerageId", plan: null, planError: undefined },
      (t) => /could not be read/.test(t) && !/haven't chosen a plan/.test(t), "and the unread plan is still said to be UNREAD (a failure is never an empty state)")()
    await judged("E5", "app/settings/users/users-management-client.tsx", "UsersManagementClient", { ledger: {}, notCountedIds: [], currentUserId: "currentUserId", tier: "tier", storableUserTypes: [], words: {} },
      (t) => /couldn't load your people and seats/.test(t), "and the failed ledger read is still said to be a failure")()
    const SS = await load("app/components/shared/role-gate-notice.tsx")
    const errState = SS.SurfaceState ? say(render(h(SS.SurfaceState, { kind: "error", title: "We couldn't load this.", next: { label: "Try again", href: "/" } }))) : ""
    check("E POSITIVE CONTROL — the shared ERROR state is not read as an empty sentence (so a failure drawn through it cannot pass as \"empty\")", !!EMPTY && !!errState && !EMPTY.test(errState), errState)
  }

  console.log(`\n${passed} passed, ${failed} failed · ${failed === 0 ? "WAVE159_FP2_PASS" : "WAVE159_FP2_FAIL"}${AT_BASE ? ` (ROOT=${ROOT})` : ""}`)
  console.log("BLIND SPOTS: rendered under react-dom/server — no browser, no click, no effect: the Academy page's and the invitation table's")
  console.log("  state is SEEDED by useState call order from what the driven action returned; the transactions page's deals-lost board and the")
  console.log("  seller home's five async server children are stubbed to null (react-dom/server cannot render an async component); server")
  console.log("  actions are stubbed except the four driven files (academy, admin/invitations, transactions, portal-seller), whose session, ledger,")
  console.log("  seat-release and list-scope doors answer from fixtures; the fake database applies eq / neq / gte / lte / in and the select")
  console.log("  list (or / not / order / contains / ilike ignored); section E mounts with props built by hand to the census's placeholder rule,")
  console.log("  and test:rendered-empty-states is the whole-tree authority on the count.")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed · WAVE159_FP2_FAIL`); process.exit(1) })
