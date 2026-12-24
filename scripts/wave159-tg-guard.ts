#!/usr/bin/env tsx
/**
 * scripts/wave159-tg-guard.ts (npm run test:wave159-tg) — WAVE 159 · ROUND QZ · SCREEN PASS 6 · FIX LANE TG.
 *
 * Plans: vendor-portal, lender-portal, title-portal (scores-p5/score-S6.md). Every check runs the product's own exported
 * function, renders its own component or page (react-dom/server), or calls its own route handler, against a fake database.
 * Only the wiring checks read source, and they read it with comments stripped (scripts/strip-comments.ts).
 *
 *   A. VENDOR   No rate is printed over no finished job ("Not measured yet", never "0%"). A vendor with no job gets ONE
 *               "No jobs yet" card that names a next step it can take ("Update service areas") — no zero strip, no zero tiles,
 *               no $0 earnings. A refused bookings read says so, and the bookings loader can be asked to fail closed. A refused
 *               earnings read is not $0. The quiet line names no control that does not exist ("availability"). All three
 *               strip figures are links, so they line up.
 *   B. LENDER   Today's focus leads with the application waiting on the lender (it said "Quiet day — nothing waiting on your
 *               decision" over one). A refused applications read is not a quiet day. The second strip and the "Quick actions"
 *               card are gone.
 *   C. PANELS   An active file says WHAT it needs ("Accept or decline", "Resolve the title issue"), not "Action". Its open
 *               control is the word "View", not a bare eye icon.
 *   D. TITLE    The sidebar badge counts the files that need action (it counted every assigned file, the closed one
 *               included), through the page's own read and rule. Each file says what it needs. The duplicate button grid and
 *               an empty "Nothing to process" card are gone.
 *
 * Every NEGATIVE is red at base-qz6 (4f94162c1). Every positive control proves the finder still sees the defect it looks for.
 * The rows that are green at base on purpose are labeled "invariant (holds at base too …)".
 *
 * Run WITHOUT --conditions=react-server: that condition resolves React's server build, which has no useState, and this
 * guard renders "use client" components to HTML.
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-tg-guard.ts
 * At base:      W159TG_ROOT=<base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-tg-guard.ts
 * Last lines:   N passed, M failed · WAVE159_TG_PASS | WAVE159_TG_FAIL · BLIND SPOTS
 * Writes nothing. No live database, no provider, no model, no network.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159TG_ROOT || process.cwd()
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
const threw = (v: unknown): v is { __threw: string } => !!v && typeof v === "object" && "__threw" in (v as any)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** comments stripped — for checks on string literals (labels, hrefs). */
const code = (f: string) => stripComments(raw(f))
/** comments AND string contents blanked — for checks on code tokens only. */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))

// ── the fake database: eq / neq / in / is / not-is / gte / lte / gt / lt / limit / head-count / one level of embeds ──────
type Tables = Record<string, any[]>
const EMBED_TABLE_FK: Record<string, string> = { vendors: "vendor_id", transactions: "transaction_id", contacts: "contact_id", users: "user_id", brokerages: "brokerage_id" }
const FK_TABLE: Record<string, string> = { contact_id: "contacts", transaction_id: "transactions", vendor_id: "vendors", user_id: "users" }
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
const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : String(v).replace(/^\(|\)$/g, "").split(",").map((s) => s.trim()).filter(Boolean))
function fakeDb(tables: Tables, opts: { refuse?: string[]; user?: any } = {}) {
  const refuse = new Set(opts.refuse ?? [])
  const from = (table: string) => {
    const ops: any[] = []
    let single: "single" | "maybe" | null = null, head = false, wantCount = false, write = false
    const exec = () => {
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
      for (const [op, col, a, b] of ops) {
        if (op === "eq") rows = rows.filter((r) => r[col] === a)
        else if (op === "neq") rows = rows.filter((r) => r[col] !== a)
        else if (op === "in") { const set = new Set(listOf(a)); rows = rows.filter((r) => set.has(String(r[col]))) }
        else if (op === "is") rows = rows.filter((r) => (r[col] ?? null) === a)
        else if (op === "not" && a === "is") rows = rows.filter((r) => (r[col] ?? null) !== b)
        else if (op === "not" && a === "in") { const set = new Set(listOf(b)); rows = rows.filter((r) => !set.has(String(r[col]))) }
        else if (op === "gte") rows = rows.filter((r) => r[col] != null && r[col] >= a)
        else if (op === "lte") rows = rows.filter((r) => r[col] != null && r[col] <= a)
        else if (op === "gt") rows = rows.filter((r) => r[col] != null && r[col] > a)
        else if (op === "lt") rows = rows.filter((r) => r[col] != null && r[col] < a)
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
    from,
    rpc: async () => ({ data: null, error: null }),
    auth: { getUser: async () => ({ data: { user: opts.user ?? null }, error: null }) },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) },
  }
}

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__TG = { React: null as any, db: null as any, bookings: [] as any[], bookingsRefused: false, earnings: null as any, vendorJobs: [] as any[], brief: null as any }
const S = "globalThis.__TG"
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const SREF = (name: string, body: string) =>
  `export const ${name} = Object.assign(${body}, { $$typeof: Symbol.for("react.server.reference"), $$id: "guard#${name}" })`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.db } export async function createServerClient(){ return ${S}.db }`,
  "@/lib/supabase/client": `export function createClient(){ return ${S}.db }`,
  "next/headers": `export async function headers(){ return new Map([["user-agent", "wave159-tg-guard"]]) } export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){} } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export function unstable_cache(f){ return f }",
  "next/server": "export const NextResponse = { json: (body, init) => ({ __json: body, status: (init && init.status) || 200 }) }; export class NextRequest {}",
  "next/navigation": `export function redirect(u){ const e = new Error("NEXT_REDIRECT " + u); e.digest = "NEXT_REDIRECT;" + u; throw e } export function notFound(){ throw new Error("NEXT_NOT_FOUND") } export function useRouter(){ return { push(){}, replace(){}, refresh(){}, prefetch(){}, back(){} } } export function usePathname(){ return "/" } export function useSearchParams(){ return new URLSearchParams() }`,
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "@/lib/ai/models": `const no = async () => { throw new Error("model seam") }; export const AI_TASK_ROUTING = {}; export function modelIdentityFor(){ return { provider: "fixture", model: "fixture" } } export function selectModelForTask(){ return "fixture" } export class AIFairUseError extends Error {} export const generateAIResponse = no, generateObjectRouted = no, generateTextRouted = no, streamTextRouted = no, generateSimpleText = no, generatePublicContent = no, generateOutboundMessage = no`,
}
const SCOPED: Array<{ parent: RegExp; spec: string; code: string }> = [
  // The vendor page's loaders are fixtures that keep the REAL loader's contract (section A drives the real
  // getAllVendorBookings for it): a refused read throws only when the caller asked for failClosed, else it is [].
  { parent: /app\/vendor\/dashboard\/page\.tsx$/, spec: "@/app/actions/vendor-marketplace",
    code: SREF("getAllVendorBookings", `async (_limit, opts) => { if (${S}.bookingsRefused) { if (opts && opts.failClosed) throw new Error("vendor bookings could not be read: vendor_bookings read refused"); return [] } return ${S}.bookings }`) },
  { parent: /app\/vendor\/dashboard\/page\.tsx$/, spec: "@/app/actions/vendor-portal", code: SREF("getVendorJobs", `async () => ${S}.vendorJobs`) },
  { parent: /app\/vendor\/dashboard\/page\.tsx$/, spec: "@/app/actions/vendor-payments", code: SREF("getVendorEarningsSummary", `async () => ${S}.earnings`) },
  { parent: /app\/(vendor|lender|title)\/dashboard\/page\.tsx$/, spec: "@/lib/intelligence/user-type-briefs", code: `export async function generateUserTypeBrief(){ return ${S}.brief }` },
]
/** The server action modules this guard DRIVES for real; every other app/actions module is a stub of its exports. */
const DRIVE = ["app/actions/vendor-marketplace.ts"].map((p) => pathToFileURL(join(ROOT, p)).href)
const ACTIONS_DIR = pathToFileURL(join(ROOT, "app/actions/")).href
function actionStub(file: URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => SREF(n, `async () => ({ ok: false, success: false, error: "guard stub" })`)).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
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
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => {
  if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }
  try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } }
}
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim()

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const B1 = id(1), U_V = id(11), U_L = id(12), U_T = id(13)
const V1 = id(21), L1 = id(22), T1 = id(23), T_OTHER = id(24)
const userOf = (uid: string) => ({ id: uid, email: `seat-${uid.slice(-2)}@example.test` })
const DAY = 86_400_000
const isoDay = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10)
const isoAt = (offset: number) => new Date(Date.now() + offset * DAY).toISOString()

async function main() {
  console.log(`WAVE 159 ROUND QZ — SCREEN PASS 6 · FIX LANE TG GUARD  root: ${AT_BASE ? ROOT : "worktree"}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__TG.React = React
  G.React = React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  const runPage = async (f: any, db: any): Promise<{ html: string; threw: string | null }> => {
    if (!f) return { html: "NOT LOADED", threw: "not loaded" }
    G.__TG.db = db
    const el = await quiet(() => f({ searchParams: Promise.resolve({}), params: Promise.resolve({}) }))
    if (threw(el)) return { html: `THREW ${el.__threw}`, threw: el.__threw }
    const html = await quiet(async () => render(h("main", null, el as any)))
    return { html: typeof html === "string" ? html : `THREW ${(html as any).__threw}`, threw: null }
  }

  // ═══ A. VENDOR ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · vendor-portal: no rate over no job, one honest empty state with a next step, fail closed")
  {
    const TY = await load("lib/intelligence/user-type-briefs/types.ts")
    const perfOf = fn(TY, "vendorJobPerformance")
    const none = perfOf ? perfOf([], new Date()) : null
    check("NEGATIVE (red at base) — no finished job → completion and on-time rates are NULL (\"0%\" read as a failing vendor)",
      !!none && none.completionRate === null && none.onTimeRate === null && none.counts.total === 0, none ?? absent("vendorJobPerformance"))
    const mixed = perfOf ? perfOf([
      { status: "completed", scheduled_date: isoDay(-5), completed_at: isoAt(-5), created_at: isoAt(-10) },
      { status: "completed", scheduled_date: isoDay(-9), completed_at: isoAt(-7), created_at: isoAt(-12) },
      { status: "cancelled", scheduled_date: isoDay(-3), created_at: isoAt(-4) },
      { status: "booked", scheduled_date: isoDay(2), created_at: isoAt(-1) },
    ], new Date()) : null
    check("NEGATIVE (red at base) — and with finished jobs the rates ARE measured: 2 completed of 3 ended = 67%; completed ON the scheduled day is on time (1 of 2 = 50%)",
      !!mixed && Math.round(mixed.completionRate) === 67 && mixed.onTimeRate === 50 && mixed.onTimeMeasured === 2, mixed ?? absent("vendorJobPerformance"))

    // The panel as the page mounts it: handed the page's rows, it draws on its FIRST render (server-side — no spinner).
    const JP = await load("app/vendor/components/os/job-performance-panel.tsx")
    const Panel = JP.JobPerformancePanel
    G.__TG.db = fakeDb({})
    const emptyView = Panel ? visible(render(h(Panel, { vendorId: V1, bookings: [] }))) : ""
    check("NEGATIVE (red at base) — the performance card says \"Not measured yet\" for both rates and prints no \"0%\"",
      (emptyView.match(/Not measured yet/g) ?? []).length === 2 && !/\b0%/.test(emptyView), emptyView.slice(0, 300) || absent("JobPerformancePanel"))
    const rows = [
      { status: "completed", scheduled_date: isoDay(-5), completed_at: isoAt(-5), created_at: isoAt(-10) },
      { status: "completed", scheduled_date: isoDay(-9), completed_at: isoAt(-7), created_at: isoAt(-12) },
      { status: "cancelled", scheduled_date: isoDay(-3), created_at: isoAt(-4) },
    ]
    const fullView = Panel ? visible(render(h(Panel, { vendorId: V1, bookings: rows }))) : ""
    check("NEGATIVE (red at base) — with finished jobs the card prints the rates and what they are over (\"2 of 3 finished jobs completed\")",
      /67%/.test(fullView) && /50%/.test(fullView) && /2 of 3 finished jobs completed/.test(fullView), fullView.slice(0, 300) || absent("JobPerformancePanel"))

    const metricsOf = fn(TY, "vendorJobBriefMetrics"), countsOf = fn(TY, "vendorJobCounts")
    const strip = metricsOf && countsOf ? metricsOf(countsOf([{ status: "booked", scheduled_date: isoDay(1) }], new Date())) : null
    check("NEGATIVE (red at base) — every focus-strip figure is a link (\"Due 7d\" had none, so it sat out of line with the two beside it)",
      Array.isArray(strip) && strip.length === 3 && strip.every((m: any) => typeof m.href === "string" && m.href.startsWith("/vendor/")), strip ?? absent("vendorJobBriefMetrics"))
    check("invariant (holds at base too — kept so it cannot regress): the strip labels are the ones lane SF's guard pins",
      Array.isArray(strip) && strip.map((m: any) => m.label).join("|") === "Open jobs|Due 7d|Overdue", strip)

    // The quiet line, from the vendor's own brief over a world with no booking.
    const BR = await load("lib/intelligence/user-type-briefs/tc-compliance-lender-vendor.ts")
    const vendorBrief = fn(BR, "generateVendorBrief")
    G.__TG.db = fakeDb({
      user_role_assignments: [{ user_id: U_V, role: "vendor", vendor_id: V1, brokerage_id: B1, agent_id: null }],
      vendors: [{ id: V1, name: "Ortega Photo", category: "photographer", brokerage_id: B1 }], vendor_bookings: [], ai_daily_briefings: [],
    })
    const quietBrief: any = vendorBrief ? await quiet(() => vendorBrief({ userId: U_V, brokerageId: B1, forceRegenerate: true })) : null
    check("NEGATIVE (red at base) — the quiet day names no control that does not exist (it said \"update your availability\"; no screen edits it)",
      !!quietBrief && !threw(quietBrief) && /^Quiet day/.test(quietBrief.summary ?? "") && !/availability/i.test(quietBrief.summary ?? ""), quietBrief?.summary ?? quietBrief ?? absent("generateVendorBrief"))

    // The bookings loader itself: asked to fail closed, a refused read THROWS; otherwise its old [] contract stands.
    const VM = await load("app/actions/vendor-marketplace.ts")
    const getAll = fn(VM, "getAllVendorBookings")
    const vendorTables = (): Tables => ({
      users: [{ id: U_V, brokerage_id: B1, user_type: "vendor" }],
      user_role_assignments: [{ user_id: U_V, role: "vendor", vendor_id: V1, brokerage_id: B1, agent_id: null }],
      vendors: [{ id: V1, name: "Ortega Photo", category: "photographer", brokerage_id: B1 }],
      vendor_bookings: [{ id: "bk1", vendor_id: V1, brokerage_id: B1, status: "booked", service_type: "photography", created_at: isoAt(-1) }],
    })
    G.__TG.db = fakeDb(vendorTables(), { user: userOf(U_V), refuse: ["vendor_bookings"] })
    const closed = getAll ? await quiet(() => getAll(50, { failClosed: true })) : null
    check("NEGATIVE (red at base) — getAllVendorBookings(…, { failClosed: true }) THROWS on a refused bookings read (it returned [], which the dashboard printed as \"no jobs\")",
      threw(closed) && /could not be read/i.test(closed.__threw), closed ?? absent(VM.__err ?? "getAllVendorBookings"))
    G.__TG.db = fakeDb(vendorTables(), { user: userOf(U_V), refuse: ["vendor_bookings"] })
    const open = getAll ? await quiet(() => getAll(50)) : null
    check("invariant (holds at base too — kept so it cannot regress): without the option a refused read is still [] (the vendor directory degrades in place)",
      Array.isArray(open) && open.length === 0, open)
    G.__TG.db = fakeDb(vendorTables(), { user: userOf(U_V) })
    const ok = getAll ? await quiet(() => getAll(50, { failClosed: true })) : null
    check("POSITIVE CONTROL — a read that succeeds returns this vendor's booking under failClosed too", Array.isArray(ok) && ok.length === 1 && ok[0].id === "bk1", ok)

    // The page.
    const page = await load("app/vendor/dashboard/page.tsx")
    // platform_vendor_id (wave 159 round QZ, lane UE): the "Update service areas" next step below is the booking gate's
    // step for a PLATFORM company with no coverage (m551 vendor_bookable_in_state refuses it everywhere). A local bench row
    // (no platform profile) is not asked for coverage at all, and its card now says so — scripts/wave159-ue-guard.ts B3/B6.
    const world = () => fakeDb({
      user_role_assignments: [{ user_id: U_V, role: "vendor", vendor_id: V1, brokerage_id: B1, agent_id: null }],
      vendors: [{ id: V1, name: "Ortega Photo", category: "photographer", brokerage_id: B1, platform_vendor_id: "00000000-0000-4000-8000-000000000031" }],
      users: [{ id: U_V, brokerage_id: B1, user_type: "vendor" }],
    }, { user: userOf(U_V) })
    const zeroEarnings = { invoices: [], paidOutAmount: 0, pendingAmount: 0, availableAmount: 0, grossTotal: 0, netTotal: 0 }
    const quietVendorBrief = { userId: U_V, userType: "vendor", brokerageId: B1, briefingDate: isoDay(0), summary: "Quiet day — no job or request needs you right now.",
      priorities: [], metrics: [{ label: "Open jobs", value: 0 }, { label: "Due 7d", value: 0 }, { label: "Overdue", value: 0 }], generatedAt: isoAt(0) }
    G.__TG.brief = quietVendorBrief
    G.__TG.bookings = []; G.__TG.bookingsRefused = false; G.__TG.earnings = zeroEarnings; G.__TG.vendorJobs = []
    const empty = await runPage(page.default, world())
    const te = visible(empty.html)
    check("the vendor page renders with no job", !empty.threw && /Ortega Photo/.test(te), empty.threw ?? te.slice(0, 200))
    check("NEGATIVE (red at base) — no job yet is ONE card that says so and names a next step: \"Update service areas\" → the vendor's own coverage panel",
      /No jobs yet/.test(te) && /Update service areas/.test(te) && /href="\/portal\/vendor#service-areas"/.test(empty.html), te.slice(0, 600))
    check("NEGATIVE (red at base) — and nothing else on the page is a zero: no \"0%\", no \"$0\", no zero tiles, no zero strip, no \"(0)\" panels",
      /No jobs yet/.test(te) && !/\b0%/.test(te) && !/\$0\b/.test(te) && !/Completion Rate/i.test(te) && !/Due 7d/.test(te) && !/\(0\)/.test(te) && !/Active Files/i.test(te),
      te.slice(0, 900))
    const coverage = code("app/portal/vendor/vendor-coverage-panel.tsx")
    check("NEGATIVE (red at base) — the anchor the card links to exists on the coverage panel (id=\"service-areas\")", /id="service-areas"/.test(coverage))

    G.__TG.bookingsRefused = true
    const refused = await runPage(page.default, world())
    const tr = visible(refused.html)
    check("NEGATIVE (red at base) — a REFUSED bookings read says the jobs could not be read — never \"No jobs yet\", never a zero",
      /jobs could not be read/i.test(tr) && !/No jobs yet/.test(tr) && !/\b0%/.test(tr) && !/Due 7d/.test(tr), tr.slice(0, 600))
    G.__TG.bookingsRefused = false

    G.__TG.bookings = [
      { id: "bk1", vendor_id: V1, status: "booked", service_type: "photography", scheduled_date: isoDay(2), created_at: isoAt(-1), transactions: { property_address: "12 Elm St" } },
      { id: "bk2", vendor_id: V1, status: "completed", service_type: "drone", scheduled_date: isoDay(-6), completed_at: isoAt(-6), created_at: isoAt(-9) },
    ]
    G.__TG.earnings = { ...zeroEarnings, error: "vendor_earnings read refused" }
    const withJobs = await runPage(page.default, world())
    const tj = visible(withJobs.html)
    check("NEGATIVE (red at base) — a refused earnings read is said, not shown as $0",
      /earnings could not be read/i.test(tj) && !/\$0\b/.test(tj), tj.slice(0, 800))
    check("NEGATIVE (red at base) — with jobs, the tiles split \"Open jobs\" instead of repeating it, and the booked job says what it needs (\"Accept or decline\")",
      /Waiting on your reply/.test(tj) && /All jobs/.test(tj) && /Accept or decline/.test(tj) && /12 Elm St/.test(tj), tj.slice(0, 800))
    check("NEGATIVE (red at base) — with no next action there is no \"Next Actions (0) · All caught up!\" card (a card of one line collapses)",
      /12 Elm St/.test(tj) && !/Next Actions \(0\)/.test(tj) && !/All caught up/i.test(tj), tj.slice(0, 800))
    check("POSITIVE CONTROL — the zero finder fires on the page that has the defect (a specimen with a \"0%\" rate and a $0 box)",
      /\b0%/.test("Completion Rate 0%") && /\$0\b/.test("Paid $0"))

    const unlinked = await runPage(page.default, fakeDb({ user_role_assignments: [], users: [{ id: U_V, brokerage_id: B1, user_type: "vendor" }] }, { user: userOf(U_V) }))
    check("invariant (holds at base too — kept so it cannot regress): a login with no vendor link is told so, with no panel",
      /not linked to a vendor company yet/i.test(visible(unlinked.html)) && !/No jobs yet/.test(visible(unlinked.html)), visible(unlinked.html).slice(0, 300))
  }

  // ═══ B. LENDER ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · lender-portal: the focus card leads with the application waiting on the lender; one strip, no Quick actions")
  {
    const TY = await load("lib/intelligence/user-type-briefs/types.ts")
    const focus = fn(TY, "withLenderApplicationFocus")
    const quietLender = { userId: U_L, userType: "lender", brokerageId: B1, briefingDate: isoDay(0), summary: "Quiet day — nothing waiting on your decision.",
      priorities: [], metrics: [{ label: "Active loans", value: 1 }], generatedAt: isoAt(0) }
    const apps = [
      { id: "a1", status: "pending", borrower: "Grace Abernathy", applicationUrl: "https://lender.example.test/apps/a1" },
      { id: "a2", status: "processing", borrower: "Ben Ortiz", applicationUrl: null },
    ]
    const led: any = focus ? focus(quietLender, { ok: true, rows: apps }) : null
    check("NEGATIVE (red at base) — an unreviewed application is the first priority (\"Review Grace Abernathy's application\") and the quiet line is gone",
      !!led && led.priorities?.[0]?.title === "Review Grace Abernathy's application" && !/Quiet day/.test(led.summary) && /waiting on your review/.test(led.summary),
      led ?? absent("withLenderApplicationFocus"))
    check("NEGATIVE (red at base) — its links are the review queue and the application itself",
      !!led && (led.priorities?.[0]?.ctas ?? []).some((c: any) => c.href === "/lender/approvals?filter=pending") &&
        (led.priorities?.[0]?.ctas ?? []).some((c: any) => c.href === "https://lender.example.test/apps/a1"), led?.priorities?.[0])
    const refusedFocus: any = focus ? focus(quietLender, { ok: false, error: "permission denied" }) : null
    check("NEGATIVE (red at base) — a refused applications read is said (\"could not be read\"), never a quiet day",
      !!refusedFocus && /could not be read/.test(refusedFocus.summary) && !/Quiet day/.test(refusedFocus.summary), refusedFocus ?? absent("withLenderApplicationFocus"))
    const untouched: any = focus ? focus(quietLender, { ok: true, rows: [{ id: "a3", status: "processing", borrower: "C", applicationUrl: null }] }) : null
    check("NEGATIVE (red at base) — with nothing waiting on the lender, the brief is left as it was (the rule does not invent a priority)",
      !!untouched && untouched.summary === quietLender.summary && untouched.priorities.length === 0, untouched)

    const page = await load("app/lender/dashboard/page.tsx")
    G.__TG.brief = quietLender
    const r = await runPage(page.default, fakeDb({
      user_role_assignments: [{ user_id: U_L, role: "vendor", vendor_id: L1, brokerage_id: B1 }],
      vendors: [{ id: L1, name: "Harborline Lending", category: "lender", brokerage_id: B1 }],
      users: [{ id: U_L, brokerage_id: B1, user_type: "vendor" }], brokerages: [{ id: B1, name: "Larkhaven Realty" }],
      vendor_assignments: [{ id: id(601), vendor_id: L1, transaction_id: id(100), brokerage_id: B1 }],
      transactions: [{ id: id(100), brokerage_id: B1, status: "under_contract", property_address: "100 Harbor Way", closing_date: isoDay(20), created_at: isoAt(-5), transaction_type: "purchase" }],
      contacts: [{ id: id(700), first_name: "Grace", last_name: "Abernathy" }],
      lender_applications: [{ id: "a1", lender_id: L1, brokerage_id: B1, status: "pending", contact_id: id(700), transaction_id: id(100), application_url: null, created_at: isoAt(-2) }],
    }, { user: userOf(U_L) }))
    const t = visible(r.html)
    check("the lender page renders with a shared deal", !r.threw && /Harborline Lending/.test(t), r.threw ?? t.slice(0, 200))
    check("NEGATIVE (red at base) — the page's Today's focus names the application waiting on the lender (the strip said it below a \"Quiet day\")",
      /Review Grace Abernathy's application/.test(t) && !/Quiet day — nothing waiting on your decision/.test(t), t.slice(0, 700))
    check("NEGATIVE (red at base) — no \"Quick actions\" card (four links the lender sidebar and the header already carry)", !/Quick actions/i.test(t), t.slice(0, 400))
    const pageTok = tokens("app/lender/dashboard/page.tsx")
    check("NEGATIVE (red at base) — LenderCommandStrip is not mounted (one focus surface, not a second strip under it)", !/<LenderCommandStrip\b/.test(pageTok))
    check("POSITIVE CONTROL — the mount finder sees a strip in a specimen, and not in a tombstone comment",
      /<LenderCommandStrip\b/.test(blankStrings(stripComments("<LenderCommandStrip lenderId={x} />"))) && !/<LenderCommandStrip\b/.test(blankStrings(stripComments("// <LenderCommandStrip /> sat here"))))
  }

  // ═══ C. SHARED PORTAL PANEL ════════════════════════════════════════════════════════════════════════════════════════════
  section("C · Active Files: what each file needs, and a \"View\" word for its open control")
  {
    const files = await load("app/(external-portal)/components/os/external-active-files-panel.tsx")
    const Panel = files.ExternalActiveFilesPanel
    const html = Panel ? render(h(Panel, { partnerType: "title", partnerId: T1, files: [
      { id: "f1", transactionId: id(101), propertyAddress: "1 Main St", status: "attention_needed", urgency: "high", actionRequired: true, actionLabel: "Resolve the title issue" },
      { id: "f2", transactionId: id(102), propertyAddress: "2 Oak Ave", status: "pending", urgency: "high", actionRequired: true },
    ] })) : ""
    const t = visible(html)
    check("NEGATIVE (red at base) — a file's tag says what it needs (\"Resolve the title issue\"), not \"Action\"",
      /Resolve the title issue/.test(t) && !/\bAction\b/.test(t), t.slice(0, 400) || absent("ExternalActiveFilesPanel"))
    check("NEGATIVE (red at base) — the open control is the word \"View\" with the address in its name (it was a bare eye icon)",
      /<a[^>]*aria-label="View 1 Main St"[^>]*>View<\/a>/.test(html), html.slice(0, 600))
    check("POSITIVE CONTROL — the link finder matches a worded link and refuses an icon-only one",
      /<a[^>]*aria-label="View 1 Main St"[^>]*>View<\/a>/.test('<a class="x" href="/title/orders/1" aria-label="View 1 Main St">View</a>') &&
        !/<a[^>]*aria-label="View 1 Main St"[^>]*>View<\/a>/.test('<a href="/title/orders/1"><button aria-label="View 1 Main St"><svg></svg></button></a>'))
    check("NEGATIVE (red at base) — a file with no stated need reads \"Needs action\" (not \"Action\"), and its status prints as words (\"Attention needed\")",
      /Needs action/.test(t) && /Attention needed/.test(t), t.slice(0, 400))
  }

  // ═══ D. TITLE ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · title-portal: the badge counts what needs action, the files say what, no duplicate buttons")
  {
    const P = await load("app/title/components/os/title-operations-panel.tsx")
    const needs = fn(P, "titleFileNeedsAction"), what = fn(P, "titleNeededAction"), desk = fn(P, "readTitleDesk"), buckets = fn(P, "titleFileBuckets")
    const sample = [
      { status: "under_contract", hasTitleIssue: true }, { status: "pending", hasTitleIssue: false }, { status: "clear_to_close", hasTitleIssue: false },
      { status: "under_contract", hasTitleIssue: false }, { status: "closed", hasTitleIssue: false },
    ]
    const b = buckets ? buckets(sample) : null
    const expected = b ? b.issue + b.pending : -1 // the two buckets the banner asks the company to act on — derived, never hardcoded
    check("POSITIVE CONTROL — the sample holds one file in each live bucket (issue, pending, ready, in progress, closed)",
      !!b && b.issue === 1 && b.pending === 1 && b.ready === 1 && b.inProgress === 1 && b.closed === 1, b ?? absent("titleFileBuckets"))
    check("NEGATIVE (red at base) — THE rule: a file needs action when its title order is at issue, or the deal is pending — the banner's two buckets",
      !!needs && sample.filter((f) => needs(f)).length === expected && expected === 2, needs ? sample.map((f) => needs(f)) : absent("titleFileNeedsAction"))
    check("NEGATIVE (red at base) — and it says what each needs: \"Resolve the title issue\" / \"Confirm the title work\"; nothing for the others",
      !!what && what(sample[0]) === "Resolve the title issue" && what(sample[1]) === "Confirm the title work" && what(sample[2]) === null && what(sample[4]) === null,
      what ? sample.map((f) => what(f)) : absent("titleNeededAction"))

    const titleTables = (): Tables => ({
      users: [{ id: U_T, brokerage_id: B1, user_type: "vendor", platform_role: null }],
      user_role_assignments: [{ user_id: U_T, role: "vendor", vendor_id: T1, brokerage_id: B1, agent_id: null }],
      vendors: [{ id: T1, name: "Keystone Title & Escrow", category: "title", brokerage_id: B1, phone: null }, { id: T_OTHER, name: "Other Title", category: "title", brokerage_id: B1 }],
      brokerages: [{ id: B1, name: "Larkhaven Realty" }],
      vendor_assignments: [101, 102, 103, 104, 105].map((n) => ({ id: id(600 + n), vendor_id: T1, transaction_id: id(n), brokerage_id: B1 }))
        .concat([{ id: id(699), vendor_id: T_OTHER, transaction_id: id(106), brokerage_id: B1 }]),
      transactions: [
        { id: id(101), brokerage_id: B1, status: "under_contract", property_address: "101 Issue Ln", close_date: isoDay(30) },
        { id: id(102), brokerage_id: B1, status: "pending", property_address: "102 Pending Rd", close_date: isoDay(40) },
        { id: id(103), brokerage_id: B1, status: "clear_to_close", property_address: "103 Ready Ct", close_date: isoDay(50) },
        { id: id(104), brokerage_id: B1, status: "under_contract", property_address: "104 Working Way", close_date: isoDay(60) },
        { id: id(105), brokerage_id: B1, status: "closed", property_address: "105 Closed Pl", close_date: isoDay(-10) },
        { id: id(106), brokerage_id: B1, status: "pending", property_address: "106 Not Yours St", close_date: isoDay(20) },
      ],
      title_orders: [{ id: id(801), vendor_id: T1, brokerage_id: B1, transaction_id: id(101), status: "issue" }, { id: id(802), vendor_id: T_OTHER, brokerage_id: B1, transaction_id: id(106), status: "issue" }],
    })
    const probe = fakeDb(titleTables())
    const bait = await probe.from("vendor_assignments").select("id", { count: "exact", head: true }).eq("vendor_id", T1)
    check("POSITIVE CONTROL — the world assigns this title company 5 files (one closed) and holds another company's pending file with an issue as bait",
      bait.count === 5)

    const read: any = desk ? await quiet(() => desk(fakeDb(titleTables()), T1, B1)) : null
    check("NEGATIVE (red at base) — readTitleDesk (the page's read, lifted so the badge can share it) returns this company's 5 files, the issue flagged",
      !!read && read.ok === true && read.files.length === 5 && read.files.filter((f: any) => f.hasTitleIssue).map((f: any) => f.id).join() === id(101) && read.issuesChecked === true,
      read ?? absent("readTitleDesk"))
    const refusedDesk: any = desk ? await quiet(() => desk(fakeDb(titleTables(), { refuse: ["vendor_assignments"] }), T1, B1)) : null
    check("NEGATIVE (red at base) — fail closed: a refused assignment read is ok:false, not an empty desk", !!refusedDesk && refusedDesk.ok === false, refusedDesk ?? absent("readTitleDesk"))
    const blindIssues: any = desk ? await quiet(() => desk(fakeDb(titleTables(), { refuse: ["title_orders"] }), T1, B1)) : null
    check("NEGATIVE (red at base) — a refused title-order read keeps the files and says issuesChecked:false (\"no issue\" is never a check that did not run)",
      !!blindIssues && blindIssues.ok === true && blindIssues.files.length === 5 && blindIssues.issuesChecked === false, blindIssues ?? absent("readTitleDesk"))

    // The badge, through the route handler itself.
    const route = await load("app/api/dashboard/badge-counts/route.ts")
    G.__TG.db = fakeDb(titleTables(), { user: userOf(U_T) })
    const res: any = route.GET ? await quiet(() => route.GET()) : null
    const body = res?.__json ?? {}
    check("NEGATIVE (red at base) — the sidebar badge counts the files that need action (2), not every assigned file (5, the closed one included)",
      body.title_files_need_action === expected && expected === 2 && body.title_open_orders === undefined, threw(res) ? res : { title_files_need_action: body.title_files_need_action, title_open_orders: body.title_open_orders, err: route.__err })
    const nav = code("app/config/navigation-config.ts")
    const navTypes = code("app/types/navigation.ts")
    check("NEGATIVE (red at base) — the Title Orders item reads that key, and the BadgeCounts type names it (one spelling, CLAUDE.md §6)",
      /label: 'Title Orders'[^}]*badgeKey: 'title_files_need_action'/.test(nav) && /\btitle_files_need_action: number/.test(navTypes) && !/title_open_orders/.test(nav + navTypes))
    const routeTok = tokens("app/api/dashboard/badge-counts/route.ts")
    check("NEGATIVE (red at base) — the route counts through the page's own read and rule (readTitleDesk + titleFileNeedsAction), not a second query",
      /\breadTitleDesk\(/.test(routeTok) && /\btitleFileNeedsAction\(/.test(routeTok))
    G.__TG.db = fakeDb({ ...titleTables(), user_role_assignments: [{ user_id: U_T, role: "vendor", vendor_id: V1, brokerage_id: B1, agent_id: null }],
      vendors: [{ id: V1, name: "Ortega Photo", category: "photographer", brokerage_id: B1 }] }, { user: userOf(U_T) })
    const notTitle: any = route.GET ? await quiet(() => route.GET()) : null
    check("invariant (holds at base too — kept so it cannot regress): a vendor seat that is not a title company counts 0",
      (notTitle?.__json?.title_files_need_action ?? notTitle?.__json?.title_open_orders) === 0, notTitle?.__json ?? notTitle)

    // The page.
    const page = await load("app/title/dashboard/page.tsx")
    G.__TG.brief = { userId: U_T, userType: "vendor", brokerageId: B1, briefingDate: isoDay(0), summary: "", priorities: [], metrics: [], generatedAt: isoAt(0) }
    const r = await runPage(page.default, fakeDb(titleTables(), { user: userOf(U_T) }))
    const t = visible(r.html)
    check("the title page renders", !r.threw && /Keystone Title/.test(t), r.threw ?? t.slice(0, 200))
    check("NEGATIVE (red at base) — each file that needs action says what: \"Resolve the title issue\" on the issue file, \"Confirm the title work\" on the pending one",
      /101 Issue Ln[^]*?Resolve the title issue/.test(t) && /102 Pending Rd[^]*?Confirm the title work/.test(t) && !/\bAction\b/.test(t), t.slice(0, 900))
    check("NEGATIVE (red at base) — no second set of navigation buttons under the page (\"Title & escrow portal\", \"Closing schedule\" … repeated the sidebar)",
      !/Title & escrow portal/i.test(t) && !/Closing schedule/.test(t), t.slice(-500))
    check("NEGATIVE (red at base) — no \"Nothing to process\" card beside \"2 need action\" (the batch card shows when a milestone waits)",
      !/Nothing to process/i.test(t), t.slice(-600))
    check("invariant (holds at base too — kept so it cannot regress): another company's file never reaches the screen", !/106 Not Yours St/.test(t) && !/Other Title/.test(t), t.slice(0, 300))
    check("POSITIVE CONTROL — the duplicate-button finder sees the grid in a specimen", /Title & escrow portal/i.test("Title & escrow portal") && /Closing schedule/.test("Closing schedule"))
  }

  section("E · the vendor's Jobs badge counts the vendor's OWN jobs (integrator, from this lane's cross-lane note)")
  {
    // vendor_jobs' only policy (vendor_jobs_tenant) admits the whole brokerage and rows with no brokerage, so a bare
    // `.from("vendor_jobs").eq("status","pending")` counted every vendor's jobs on one vendor's badge. Read on tokens (strings
    // kept) of comment-stripped source, so the tombstone describing the old query cannot count as the query.
    const tok = stripComments(raw("app/api/dashboard/badge-counts/route.ts"))
    const vendorBranch = tok.slice(tok.indexOf('userType === "vendor"'), tok.indexOf('userType === "vendor"') + 200)
    const helperAt = tok.indexOf("vendorOwnAwaitingReply = async")
    const helper = helperAt >= 0 ? tok.slice(helperAt, tok.indexOf("\n    }\n", helperAt)) : ""
    const bare = '.from("vendor_jobs").select("id").eq("status", "pending")'
    check("POSITIVE CONTROL — the unfiltered-count finder flags a vendor_jobs count with no vendor filter",
      /from\("vendor_jobs"\)/.test(bare) && !/vendor_id/.test(bare))
    check("E1 NEGATIVE (red at base) — the vendor branch no longer counts vendor_jobs with no vendor filter",
      tok.includes('userType === "vendor"') && !/from\("vendor_jobs"\)/.test(vendorBranch), vendorBranch.slice(0, 160))
    check("E2 NEGATIVE (red at base) — it counts the vendor's own vendor_bookings (vendor_id from the one vendor grant, the brokerage, status booked)",
      /selectVendorGrant/.test(helper) && /from\("vendor_bookings"\)/.test(helper) && /\.eq\("vendor_id", vendorId\)/.test(helper) &&
      /\.eq\("brokerage_id", brokerageId\)/.test(helper) && /\.eq\("status", "booked"\)/.test(helper) && /if \(!vendorId\) return \{ count: 0 \}/.test(helper),
      helper.slice(0, 200))
  }

  console.log(`\n─────────────────────────────────────────────`)
  console.log(`${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_TG_PASS" : "WAVE159_TG_FAIL")
  console.log("BLIND SPOTS: the fake database resolves one level of embeds and ignores .or()/.order(); rendering is react-dom/server " +
    "(no effects run, so a client panel that loads in useEffect shows its loading state); layout (equal heights at 1440, the 390 " +
    "wrap) is not measured here — it is in the screenshots; the vendor page's three loaders are fixtures that keep the real " +
    "getAllVendorBookings contract, which section A drives for real.")
  if (failed > 0) process.exit(1)
}

main().catch((e) => { console.error(e); console.log("WAVE159_TG_FAIL"); process.exit(1) })
