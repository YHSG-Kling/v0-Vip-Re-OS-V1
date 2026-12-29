#!/usr/bin/env tsx
/**
 * scripts/wave159-ue-guard.ts (npm run test:wave159-ue) — WAVE 159 · ROUND QZ · SCREEN PASS 7 · FIX LANE UE.
 *
 * Plan: vendor-portal (scores-p6/score-S6.md: substance 3 — on the data variant the whole dashboard was two "nothing here"
 * cards; it asked the photographer to check its service areas without showing them, and showed none of the vendor's own
 * facts; identity 4 — the h1 read like a system label and most of the 1440 canvas was empty).
 *
 *   A. THE ONE COVERAGE READ, AND WHAT IT MEANS. lib/vendors/vendor-service-area.ts readOwnVendorBench is the one read of a
 *      vendor's own coverage (the portal's service-area panel and the dashboard's strip both state it); a refused read is
 *      never "declared nothing". ownCoverageStanding words it by the booking gate's own rule (vendorGeoVerdict / m551
 *      vendor_bookable_in_state): a LOCAL bench row (no platform profile) is not asked for coverage at all; a platform
 *      company with none, or none active, cannot be booked; a licensed trade needs a current license.
 *   B. THE DASHBOARD shows the vendor's own profile with the brokerage — service areas, portfolio, packages, W-9 — each
 *      linking to its page, through the real readers those pages use (listMyVendorPortfolio, listMyVendorPackageChargesAction
 *      and getMyVendorW9Action are DRIVEN here, not stubbed). A refused read is said, never "none". No amount is printed.
 *      The no-jobs card names the step the gate makes real: "Update service areas" for a platform company; for a local
 *      bench row (the fixture's photographer) it no longer sends the vendor to declare coverage the gate never asks for.
 *      The h1 is the company's name; the line under it names its trade and the brokerage.
 *   C. ONE PATH. Neither page reads vendor_service_areas itself; both call readOwnVendorBench.
 *
 * Every NEGATIVE is red at base-qz6 (4f94162c1). Positive controls prove each finder still sees the defect it looks for.
 *
 * Run WITHOUT --conditions=react-server (this guard renders to HTML with react-dom/server).
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-ue-guard.ts
 * At base:      W159UE_ROOT=<base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-ue-guard.ts
 * Last lines:   N passed, M failed · WAVE159_UE_PASS | WAVE159_UE_FAIL · BLIND SPOTS
 * Writes nothing. No live database, no provider, no model, no network.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159UE_ROOT || process.cwd()
const AT_BASE = !!process.env.W159UE_ROOT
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
/** comments stripped, string literals kept (table names and hrefs are strings) — CLAUDE.md §2: a tombstone is not a call. */
const code = (f: string) => stripComments(raw(f))

// ── the fake database (the TG harness's: eq / neq / in / is / not / gte / lte / gt / lt / limit / one level of embeds) ─────
type Tables = Record<string, any[]>
const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : String(v).replace(/^\(|\)$/g, "").split(",").map((s) => s.trim()).filter(Boolean))
function fakeDb(tables: Tables, opts: { refuse?: string[]; user?: any } = {}) {
  const refuse = new Set(opts.refuse ?? [])
  const from = (table: string) => {
    const ops: any[] = []
    let single: "single" | "maybe" | null = null, head = false, write = false
    const exec = () => {
      if (refuse.has(table)) return { data: null, error: { message: `permission denied for table ${table}`, code: "42501" }, count: null }
      if (write) return { data: null, error: null, count: null }
      let rows = (tables[table] ?? []).map((r) => ({ ...r }))
      for (const [op, col, a, b] of ops) {
        if (op === "eq") rows = rows.filter((r) => r[col] === a)
        else if (op === "neq") rows = rows.filter((r) => r[col] !== a)
        else if (op === "in") { const set = new Set(listOf(a)); rows = rows.filter((r) => set.has(String(r[col]))) }
        else if (op === "is") rows = rows.filter((r) => (r[col] ?? null) === a)
        else if (op === "not" && a === "is") rows = rows.filter((r) => (r[col] ?? null) !== b)
        else if (op === "gte") rows = rows.filter((r) => r[col] != null && r[col] >= a)
        else if (op === "lte") rows = rows.filter((r) => r[col] != null && r[col] <= a)
      }
      const lim = ops.find((o) => o[0] === "limit")
      if (lim) rows = rows.slice(0, lim[1])
      if (head) return { data: null, error: null, count: rows.length }
      if (single === "maybe") return rows.length > 1 ? { data: null, error: { message: "multiple rows", code: "PGRST116" } } : { data: rows[0] ?? null, error: null }
      if (single === "single") return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: "not one row", code: "PGRST116" } }
      return { data: rows, error: null, count: null }
    }
    const b: any = new Proxy({}, {
      get(_t, prop: string) {
        if (prop === "then") return (res: any, rej: any) => Promise.resolve().then(exec).then(res, rej)
        if (prop === "maybeSingle") return () => { single = "maybe"; return b }
        if (prop === "single") return () => { single = "single"; return b }
        return (...args: any[]) => {
          ops.push([prop, ...args])
          if (prop === "select" && args[1]?.head) head = true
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
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: { message: "no storage in proof" } }), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
  }
}

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__UE = { React: null as any, db: null as any, bookings: [] as any[], brief: null as any }
const S = "globalThis.__UE"
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const SREF = (name: string, body: string) =>
  `export const ${name} = Object.assign(${body}, { $$typeof: Symbol.for("react.server.reference"), $$id: "guard#${name}" })`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.db } export async function createServerClient(){ return ${S}.db }`,
  "@/lib/supabase/client": `export function createClient(){ return ${S}.db }`,
  "next/headers": `export async function headers(){ return new Map([["user-agent", "wave159-ue-guard"]]) } export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){} } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export function unstable_cache(f){ return f }",
  "next/navigation": `export function redirect(u){ const e = new Error("NEXT_REDIRECT " + u); e.digest = "NEXT_REDIRECT;" + u; throw e } export function notFound(){ throw new Error("NEXT_NOT_FOUND") } export function useRouter(){ return { push(){}, replace(){}, refresh(){}, prefetch(){}, back(){} } } export function usePathname(){ return "/" } export function useSearchParams(){ return new URLSearchParams() }`,
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "@/lib/ai/models": `const no = async () => { throw new Error("model seam") }; export const AI_TASK_ROUTING = {}; export function modelIdentityFor(){ return { provider: "fixture", model: "fixture" } } export function selectModelForTask(){ return "fixture" } export class AIFairUseError extends Error {} export const generateAIResponse = no, generateObjectRouted = no, generateTextRouted = no, streamTextRouted = no, generateSimpleText = no, generatePublicContent = no, generateOutboundMessage = no`,
}
const SCOPED: Array<{ parent: RegExp; spec: string; code: string }> = [
  // The jobs, next-actions and earnings loaders are fixtures keeping their real contracts (lane TG's guard drives
  // getAllVendorBookings for real); the three PROFILE readers this lane mounts are driven for real (DRIVE below).
  { parent: /app\/vendor\/dashboard\/page\.tsx$/, spec: "@/app/actions/vendor-marketplace", code: SREF("getAllVendorBookings", `async () => ${S}.bookings`) },
  { parent: /app\/vendor\/dashboard\/page\.tsx$/, spec: "@/app/actions/vendor-portal", code: SREF("getVendorJobs", `async () => []`) },
  { parent: /app\/vendor\/dashboard\/page\.tsx$/, spec: "@/app/actions/vendor-payments", code: SREF("getVendorEarningsSummary", `async () => ({ invoices: [], paidOutAmount: 0, pendingAmount: 0, availableAmount: 0, grossTotal: 0, netTotal: 0 })`) },
  { parent: /app\/vendor\/dashboard\/page\.tsx$/, spec: "@/lib/intelligence/user-type-briefs", code: `export async function generateUserTypeBrief(){ return ${S}.brief }` },
]
/** The server action modules this guard DRIVES for real; every other app/actions module is a stub of its exports. */
const DRIVE = ["app/actions/vendor-portfolio.ts", "app/actions/vendors/vendor-plan-subscriptions.ts", "app/actions/vendor-w9.ts"].map((p) => pathToFileURL(join(ROOT, p)).href)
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

// ── the fixture world ─────────────────────────────────────────────────────────────────────────────────────────────────────
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const B1 = id(1), U_V = id(11), V1 = id(21), PV1 = id(31)
const userOf = (uid: string) => ({ id: uid, email: `seat-${uid.slice(-2)}@example.test` })
const DAY = 86_400_000
const isoDay = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10)
const isoAt = (offset: number) => new Date(Date.now() + offset * DAY).toISOString()
const PRICE = 149

/** Ortega Photo, a photographer on Larkhaven Realty's bench. `platform` gives it a platform profile; the rest are the
 *  vendor's own profile rows, each through the table its real reader reads. */
function worldTables(o: { platform?: boolean; category?: string; areas?: any[]; portfolio?: number; packages?: "active" | "paused" | "none"; w9?: "on_file" | "none"; benchLicense?: any } = {}): Tables {
  const portfolio = Array.from({ length: o.portfolio ?? 3 }, (_, i) => ({ id: `pf${i}`, vendor_id: V1, brokerage_id: B1, status: "published", title: `Shoot ${i + 1}`, description: null, media_kind: "image", media_path: `vendor-portfolio/${V1}/${i}.jpg`, created_at: isoAt(-i - 1) }))
  return {
    users: [{ id: U_V, brokerage_id: B1, user_type: "vendor" }],
    user_role_assignments: [{ user_id: U_V, role: "vendor", vendor_id: V1, brokerage_id: B1, agent_id: null }],
    vendors: [{ id: V1, name: "Ortega Photo", category: o.category ?? "photographer", brokerage_id: B1, platform_vendor_id: o.platform ? PV1 : null,
      compliance_credentials: o.benchLicense ? { license: o.benchLicense } : null }],
    brokerages: [{ id: B1, name: "Larkhaven Realty" }],
    vendor_service_areas: (o.areas ?? []).map((a, i) => ({ id: `sa${i}`, platform_vendor_id: PV1, trade_category: o.category ?? "photographer", license: null, notes: null, ...a })),
    vendor_portfolio_items: portfolio,
    vendor_subscriptions: o.packages === "none" ? [] : [{ id: "sub1", vendor_id: V1, brokerage_id: B1, plan_id: "plan1", status: o.packages === "paused" ? "paused" : "active",
      current_period_start: isoDay(-10), current_period_end: isoDay(20), credits_used_this_period: 0, canceled_at: null }],
    vendor_plans: [{ id: "plan1", name: "Featured placement", price_per_month: PRICE, price_per_credit: null, max_credits_per_month: null, billing_cycle: "monthly" }],
    vendor_tax_documents: o.w9 === "none" ? [] : [{ id: "w9a", vendor_id: V1, brokerage_id: B1, status: "on_file", legal_name: "Ortega Photo LLC", business_type: "llc", tin_type: "ein",
      signature_date: "2026-03-02", document_url: null, client_document_id: null, vendor_name_at_filing: "Ortega Photo", reminder_last_sent_at: null }],
  }
}

async function main() {
  console.log(`WAVE 159 ROUND QZ — SCREEN PASS 7 · FIX LANE UE GUARD  root: ${AT_BASE ? ROOT : "worktree"}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__UE.React = React
  G.React = React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  const runPage = async (f: any, db: any): Promise<{ html: string; threw: string | null }> => {
    if (!f) return { html: "NOT LOADED", threw: "not loaded" }
    G.__UE.db = db
    const el = await quiet(() => f({ searchParams: Promise.resolve({}), params: Promise.resolve({}) }))
    if (threw(el)) return { html: `THREW ${el.__threw}`, threw: el.__threw }
    const html = await quiet(async () => render(h("main", null, el as any)))
    return { html: typeof html === "string" ? html : `THREW ${(html as any).__threw}`, threw: null }
  }
  /** The profile strip's own markup (the card carrying data-vendor-profile), or "" when there is none. */
  const stripOf = (html: string) => { const at = html.indexOf("data-vendor-profile"); return at < 0 ? "" : html.slice(html.lastIndexOf("<div", at), html.indexOf("</ul>", at) + 5) }
  const tileOf = (html: string, key: string) => { const at = html.indexOf(`data-profile-fact="${key}"`); return at < 0 ? "" : html.slice(at, html.indexOf("</li>", at)) }
  const noJobsCardOf = (html: string) => { const at = html.indexOf("data-vendor-no-jobs"); return at < 0 ? "" : html.slice(at, html.indexOf("</a>", at) + 4) }

  // ═══ A. THE ONE COVERAGE READ, AND WHAT IT MEANS ══════════════════════════════════════════════════════════════════════════
  section("A · readOwnVendorBench is the one coverage read; ownCoverageStanding words it by the booking gate's rule")
  const SA = await load("lib/vendors/vendor-service-area.ts")
  const read = fn(SA, "readOwnVendorBench"), standingOf = fn(SA, "ownCoverageStanding"), verdict = fn(SA, "vendorGeoVerdict")
  {
    const refusedRow: any = read ? await quiet(() => read(fakeDb(worldTables(), { refuse: ["vendors"] }), V1)) : null
    check("A1 NEGATIVE (red at base) — a REFUSED vendors-row read is ok:false, never a vendor with \"no platform profile\" (the portal drew that panel from a read nobody checked)",
      !!refusedRow && !threw(refusedRow) && refusedRow.ok === false && /refused/.test(refusedRow.error), refusedRow ?? absent("readOwnVendorBench"))
    const refusedCov: any = read ? await quiet(() => read(fakeDb(worldTables({ platform: true }), { refuse: ["vendor_service_areas"] }), V1)) : null
    const refusedStanding = standingOf && refusedCov && !threw(refusedCov) ? standingOf(refusedCov) : null
    check("A2 NEGATIVE (red at base) — a REFUSED coverage read keeps the vendor row but is coverage.ok:false, and its standing is \"unknown\" — never \"none declared\"",
      !!refusedCov && refusedCov.ok === true && refusedCov.vendorName === "Ortega Photo" && refusedCov.coverage?.ok === false && refusedStanding?.kind === "unknown",
      { refusedCov, refusedStanding } )
    const at = Date.now()
    const local = read ? await quiet(() => read(fakeDb(worldTables()), V1)) : null
    const sLocal = standingOf && local && !threw(local) ? standingOf(local, at) : null
    const sAttorneyNone = standingOf && read ? standingOf(await read(fakeDb(worldTables({ category: "attorney" })), V1), at) : null
    const sAttorneyOld = standingOf && read ? standingOf(await read(fakeDb(worldTables({ category: "attorney", benchLicense: { expiry: isoDay(-3) } })), V1), at) : null
    const sAttorneyOk = standingOf && read ? standingOf(await read(fakeDb(worldTables({ category: "attorney", benchLicense: { expiry: isoDay(200) } })), V1), at) : null
    check("A3 NEGATIVE (red at base) — a LOCAL bench row (no platform profile) is not asked for coverage: photographer → not_required; a licensed trade is asked for the bench license (missing / expired / current)",
      sLocal?.kind === "local_bench_row" && sLocal.licence === "not_required" && sAttorneyNone?.licence === "missing" && sAttorneyOld?.licence === "expired" && sAttorneyOk?.licence === "current",
      { sLocal, sAttorneyNone, sAttorneyOld, sAttorneyOk })
    const none = standingOf && read ? standingOf(await read(fakeDb(worldTables({ platform: true })), V1), at) : null
    const withdrawn = standingOf && read ? standingOf(await read(fakeDb(worldTables({ platform: true, areas: [{ state: "FL", zip_code: null, status: "withdrawn" }] })), V1), at) : null
    const declared = standingOf && read ? standingOf(await read(fakeDb(worldTables({ platform: true, areas: [{ state: "fl", zip_code: null, status: "active" }, { state: "FL", zip_code: "32541", status: "active" }, { state: "AL", zip_code: null, status: "suspended" }] })), V1), at) : null
    const licensedGap = standingOf && read ? standingOf(await read(fakeDb(worldTables({ platform: true, category: "appraiser", areas: [{ state: "FL", zip_code: null, status: "active", license: null }, { state: "GA", zip_code: null, status: "active", license: { policy_number: "AP-1", expiry: isoDay(90) } }] })), V1), at) : null
    const otherTrade = standingOf && read ? standingOf(await read(fakeDb(worldTables({ platform: true, areas: [{ state: "FL", zip_code: null, status: "active", trade_category: "videographer" }] })), V1), at) : null
    check("A4 NEGATIVE (red at base) — a platform company: no row → none_declared; only withdrawn → none_active; active rows listed as \"FL statewide\", \"FL 32541\" (the suspended one counted apart); a licensed trade's unlicensed active row is counted; a row for ANOTHER trade admits none of this trade's bookings (the gate's trade filter)",
      none?.kind === "none_declared" && withdrawn?.kind === "none_active" && withdrawn.inactive === 1 &&
        declared?.kind === "declared" && declared.areas.join("|") === "FL statewide|FL 32541" && declared.inactive === 1 && declared.unlicensed === 0 &&
        licensedGap?.kind === "declared" && licensedGap.licenceRequired === true && licensedGap.unlicensed === 1 && otherTrade?.kind === "none_declared",
      { none, withdrawn, declared, licensedGap, otherTrade })
    // The standing is the gate's: the same facts through vendorGeoVerdict (the TS mirror of m551 vendor_bookable_in_state,
    // held to the SQL by vendor-service-area-simulator) admit the local bench row with no coverage and refuse the platform
    // company with none. A standing that told a local bench row to declare coverage would contradict this.
    const gateLocal = verdict ? verdict({ resolved: true, tradeCategory: "photographer", jobState: "FL", jobZip: null, localBenchRow: true, coverage: [], tenantAreas: [] }) : null
    const gatePlatform = verdict ? verdict({ resolved: true, tradeCategory: "photographer", jobState: "FL", jobZip: null, localBenchRow: false, coverage: [], tenantAreas: [{ state: "FL", zipCode: null }] }) : null
    check("POSITIVE CONTROL — the booking gate itself: a local bench photographer with NO coverage is bookable (local_bench_row); a platform photographer with none is refused (vendor_coverage_unknown)",
      gateLocal?.ok === true && gateLocal.reason === "local_bench_row" && gatePlatform?.ok === false && gatePlatform.reason === "vendor_coverage_unknown", { gateLocal, gatePlatform })
  }

  // ═══ B. THE DASHBOARD ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · vendor-portal: the vendor's own profile, each fact linking to its page, through the real readers")
  {
    const page = await load("app/vendor/dashboard/page.tsx")
    const quietBrief = { userId: U_V, userType: "vendor", brokerageId: B1, briefingDate: isoDay(0), summary: "Quiet day — no job or request needs you right now.",
      priorities: [], metrics: [{ label: "Open jobs", value: 0 }, { label: "Due 7d", value: 0 }, { label: "Overdue", value: 0 }], generatedAt: isoAt(0) }
    G.__UE.brief = quietBrief
    G.__UE.bookings = []
    const run = (t: Tables, refuse: string[] = []) => runPage(page.default, fakeDb(t, { user: userOf(U_V), refuse }))

    // The fixture's state: a photographer the brokerage added by hand (no platform profile), no job yet.
    const local = await run(worldTables())
    const tl = visible(local.html), strip = stripOf(local.html), ts = visible(strip)
    check("the vendor page renders with no job", !local.threw && /Ortega Photo/.test(tl) && /No jobs yet/.test(tl), local.threw ?? tl.slice(0, 300))
    check("B1 NEGATIVE (red at base) — the page shows the vendor's OWN profile with the brokerage: \"Your profile with Larkhaven Realty\" and four facts — service areas, portfolio (3 work samples), packages (Featured placement), documents (W-9 on file)",
      /Your profile with Larkhaven Realty/.test(ts) && /Service areas/.test(visible(tileOf(local.html, "service-areas"))) &&
        /3 work samples/.test(visible(tileOf(local.html, "portfolio"))) && /Featured placement/.test(visible(tileOf(local.html, "packages"))) &&
        /W-9 on file/.test(visible(tileOf(local.html, "documents"))) && /Signed Mar 2, 2026/.test(visible(tileOf(local.html, "documents"))),
      ts.slice(0, 700) || tl.slice(0, 700))
    const hrefs = ["service-areas", "portfolio", "packages", "documents"].map((k) => (tileOf(local.html, k).match(/href="([^"]+)"/) ?? [])[1] ?? null)
    check("B2 NEGATIVE (red at base) — each fact links to its own page: the coverage panel, the portfolio, the packages, the documents",
      hrefs.join("|") === "/portal/vendor#service-areas|/vendor/portfolio|/vendor/plans|/vendor/documents", hrefs)
    const card = visible(noJobsCardOf(local.html))
    const tellsLocalToDeclare = (t: string) => /only in the service areas you have declared/.test(t) || /Update service areas/.test(t)
    check("B3 NEGATIVE (red at base) — for the LOCAL bench row the booking gate never asks for coverage, so the card no longer sends it to declare any: it says its agents can book it without service areas and offers the portfolio",
      !!card && !tellsLocalToDeclare(card) && /No service area is needed for Larkhaven Realty's agents to book you/.test(card) && /Open your portfolio/.test(card) &&
        /Not needed with Larkhaven Realty/.test(visible(tileOf(local.html, "service-areas"))), card || tl.slice(0, 600))
    check("POSITIVE CONTROL — the dead-end finder flags the pass-6 card on a local bench row (\"Agents can book you only in the service areas you have declared … Update service areas\")",
      tellsLocalToDeclare("No jobs yet — Agents can book you only in the service areas you have declared. Check yours … Update service areas"))
    check("B4 NEGATIVE (red at base) — no amount is printed on the profile strip (the package is named, its $149 price stays on the vendor's own Packages page)",
      /Featured placement/.test(ts) && !/\$\s?\d/.test(ts) && !new RegExp(`\\b${PRICE}\\b`).test(ts), ts.slice(0, 500))
    check("POSITIVE CONTROL — the amount finder sees a price in a specimen", /\$\s?\d/.test(`Featured placement · $${PRICE}/mo`))
    const h1 = (local.html.match(/<h1[^>]*>([^]*?)<\/h1>/) ?? [])[1] ?? ""
    check("B5 NEGATIVE (red at base) — the h1 is the company's name, not a system label (\"Ortega Photo — vendor dashboard\"), and the line under it names its trade and the brokerage",
      visible(h1) === "Ortega Photo" && /Photographer · working with Larkhaven Realty/.test(tl), { h1: visible(h1), sub: tl.slice(0, 160) })

    // A platform company with no coverage: the gate refuses it everywhere, so "Update service areas" IS its next step.
    const platformNone = await run(worldTables({ platform: true }))
    const cardP = visible(noJobsCardOf(platformNone.html))
    check("B6 NEGATIVE (red at base) — a platform company with no service area: the strip says \"None declared\" and the card's primary action is \"Update service areas\" → the coverage panel",
      /None declared/.test(visible(tileOf(platformNone.html, "service-areas"))) && /Update service areas/.test(cardP) &&
        /you have none yet/.test(cardP) && /href="\/portal\/vendor#service-areas"/.test(noJobsCardOf(platformNone.html)), cardP || visible(platformNone.html).slice(0, 600))
    const platformSome = await run(worldTables({ platform: true, areas: [{ state: "FL", zip_code: null, status: "active" }, { state: "FL", zip_code: "32541", status: "active" }] }))
    check("B7 NEGATIVE (red at base) — declared service areas are SHOWN (the card asked the vendor to check them and never showed them): \"FL statewide, FL 32541\"",
      /FL statewide, FL 32541/.test(visible(tileOf(platformSome.html, "service-areas"))) && /Check yours below/.test(visible(noJobsCardOf(platformSome.html))),
      visible(tileOf(platformSome.html, "service-areas")) || visible(platformSome.html).slice(0, 600))

    // Refusals are said, never shown as "none".
    const refusedCov = await run(worldTables({ platform: true }), ["vendor_service_areas"])
    const rc = visible(tileOf(refusedCov.html, "service-areas")), rcCard = visible(noJobsCardOf(refusedCov.html))
    check("B8 NEGATIVE (red at base) — a REFUSED coverage read: the tile says it could not be read and the card cannot say whether they limit bookings — never \"None declared\" / \"you have none\"",
      /Could not be read just now/.test(rc) && !/None declared/.test(rc) && /could not be read/.test(rcCard) && !/you have none/.test(rcCard), { rc, rcCard })
    const refusedReaders = await run(worldTables(), ["vendor_portfolio_items", "vendor_subscriptions"])
    const rp = visible(tileOf(refusedReaders.html, "portfolio")), rk = visible(tileOf(refusedReaders.html, "packages"))
    check("B9 NEGATIVE (red at base) — a REFUSED portfolio read and a REFUSED packages read each say so — never \"No work samples yet\", never \"None\"",
      /Could not be read just now/.test(rp) && !/No work samples/.test(rp) && /Could not be read just now/.test(rk) && !/\bNone\b/.test(rk), { rp, rk })

    // The empty states of each fact name what they mean and the next step.
    const bare = await run(worldTables({ portfolio: 0, packages: "none", w9: "none" }))
    const bp = visible(tileOf(bare.html, "portfolio")), bk = visible(tileOf(bare.html, "packages")), bd = visible(tileOf(bare.html, "documents"))
    check("B10 NEGATIVE (red at base) — a vendor with nothing on file is told what each gap means: no work samples (\"Add work\" → upload), no package, \"W-9 not on file\" (\"Upload your W-9\"), and the card's action becomes the first work sample",
      /No work samples yet/.test(bp) && /href="\/vendor\/portfolio\/upload"/.test(tileOf(bare.html, "portfolio")) && /None/.test(bk) && /has not enrolled you/.test(bk) &&
        /W-9 not on file/.test(bd) && /Upload your W-9/.test(bd) && /Add work to your portfolio/.test(visible(noJobsCardOf(bare.html))), { bp, bk, bd })

    // With jobs, the strip still stands (standing facts, not news), and the no-jobs card is gone.
    G.__UE.bookings = [{ id: "bk1", vendor_id: V1, status: "booked", service_type: "photography", scheduled_date: isoDay(2), created_at: isoAt(-1), transactions: { property_address: "12 Elm St" } }]
    const withJobs = await run(worldTables())
    G.__UE.bookings = []
    check("B11 NEGATIVE (red at base) — with a job, the profile strip still shows (and the no-jobs card does not)",
      /Your profile with Larkhaven Realty/.test(visible(stripOf(withJobs.html))) && !/No jobs yet/.test(visible(withJobs.html)), visible(withJobs.html).slice(0, 500))

    const unlinked = await runPage(page.default, fakeDb({ user_role_assignments: [], users: [{ id: U_V, brokerage_id: B1, user_type: "vendor" }] }, { user: userOf(U_V) }))
    check("invariant (holds at base too — kept so it cannot regress): a login with no vendor link is told so, with no profile strip",
      /not linked to a vendor company yet/i.test(visible(unlinked.html)) && !/Your profile/.test(visible(unlinked.html)), visible(unlinked.html).slice(0, 300))
  }

  // ═══ C. ONE PATH ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · one coverage read: both screens that state a vendor's service areas read them through readOwnVendorBench")
  {
    const dash = code("app/vendor/dashboard/page.tsx"), portal = code("app/portal/vendor/page.tsx")
    const readsCoverageItself = (src: string) => /from\(\s*["']vendor_service_areas["']\s*\)/.test(src)
    check("POSITIVE CONTROL — the direct-read finder sees a page that reads vendor_service_areas itself",
      readsCoverageItself(`await supabase.from("vendor_service_areas").select("id")`) &&
        !readsCoverageItself(stripComments(`// TOMBSTONE: .from("vendor_service_areas") moved to readOwnVendorBench\nconst bench = 1\n`)))
    check("C1 NEGATIVE (red at base) — the vendor portal reads coverage only through readOwnVendorBench (it read vendors + vendor_service_areas inline, the vendors error only logged)",
      /\breadOwnVendorBench\(/.test(portal) && !readsCoverageItself(portal) && !/from\(\s*["']vendors["']\s*\)\s*\.select\(\s*["']platform_vendor_id/.test(portal), portal ? "portal still reads inline" : absent("app/portal/vendor/page.tsx"))
    check("C2 NEGATIVE (red at base) — the dashboard reads its vendor row and coverage through the same readOwnVendorBench (it ran a bare .from('vendors').select('name') whose error nobody read)",
      /\breadOwnVendorBench\(/.test(dash) && !readsCoverageItself(dash) && !/from\(\s*["']vendors["']\s*\)/.test(dash), "dashboard reads vendors/coverage itself")
  }

  console.log(`\n─────────────────────────────────────────────`)
  console.log(`${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_UE_PASS" : "WAVE159_UE_FAIL")
  console.log("BLIND SPOTS: the fake database ignores .order()/.or() and resolves no embeds; rendering is react-dom/server (no " +
    "effects run); layout (the four tiles' columns at 390 / 1440) is not measured here — it is in the screenshots; the jobs, " +
    "next-actions and earnings loaders are fixtures keeping their contracts (lane TG's guard drives the bookings loader for " +
    "real); readVendorW9 reads a refused vendor_tax_documents read as 'missing' (its own fail-soft contract, shared with the " +
    "Documents page), so a refused W-9 read is not proven to say 'could not be read' here.")
  if (failed > 0) process.exit(1)
}

main().catch((e) => { console.error(e); console.log("WAVE159_UE_FAIL"); process.exit(1) })
