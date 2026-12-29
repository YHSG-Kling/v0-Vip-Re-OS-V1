#!/usr/bin/env tsx
/**
 * scripts/wave159-ya-guard.ts (npm run test:wave159-ya) — WAVE 159 · ROUND QZ · SCREEN PASS 11 · FIX LANE YA.
 *
 * Plans: seller-portal (scores-p10/score-G2.md) and studio (scores-p10/score-G3.md), plus the owner's ruling of 2026-12-26 on
 * OI-P10-2 ("Title issues and the seller should see"), worded by the integrator under the owner's delegation.
 *
 *   A  SELLER PORTAL   the Active Vendor Team prints its categories through THE one vendor-category label map (it printed
 *                      "lender", "title" beside the listing team's "Lender", "Title company"); a count nobody takes is not a
 *                      tile; no blank band under the vendor heading or above Quick links; with an accepted offer the team
 *                      line and the request card follow what the product writes for that status ("pending": "accepted offer,
 *                      off the active market") — no price review offered, one door to the agent.
 *   T  OI-P10-2        the seller sees their OWN deal's open title items about the property or the seller, in plain words with
 *                      a next step, through the ONE title-issue reader the agent's deal page reads through; a buyer's or a
 *                      lender's item, an item that does not say whose it is, and another home's item stay hidden; a refused
 *                      read is said, never "no open items". The title portal's deal page and pipeline read the same TEXT
 *                      column through the same parser (the page crashed on .map over the text the deal editor writes).
 *   S  STUDIO          the decisions line leads with the same total as the chip and step 04 and says how many are the
 *                      viewer's to decide and who decides the rest; the approval rules wait behind "Who can approve?"; plain
 *                      words for "Artifacts (kept apart from channels)", "Not on record yet" and "staff seat"; the delegation
 *                      form is one line that opens, addressed to the agent themself, laid out on a grid.
 *   R  REGISTRATION    the guard chain runs this guard exactly once.
 *
 * Every check is red at base and green after: each NEGATIVE carries its POSITIVE CONTROL in the same check, so an absence the
 * finder cannot see fails as loudly as the defect does.
 *
 * Red at base:  W159YA_ROOT=<an export of 5cb32e82c> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-ya-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-ya-guard.ts
 * Last lines:   N passed, M failed · WAVE159_YA_PASS | WAVE159_YA_FAIL · BLIND SPOTS
 * Harness: scripts/wave159-fp2-guard.ts's (a fake database that honours the select list; react-dom/server; every app/actions/*
 * module stubbed except a file driven with ?drive). Writes nothing, calls no provider, touches no database.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159YA_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** comments removed (strings kept: the copy under test IS strings) — a tombstone naming the old words is not a use. */
const code = (f: string) => stripComments(raw(f))

// ── the fake database (wave159-fp2's): filters applied, the SELECT LIST HONOURED ─────────────────────────────────────────────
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
  const reads: Array<{ table: string; filters: Op[]; sel: () => string | null }> = []
  const refusal = (table: string) => ({ data: null, error: { message: `permission denied for table ${table}`, code: "42501" } })
  const from = (table: string) => {
    const filters: Op[] = []
    let single: "none" | "maybe" | "one" = "none"
    let sel: string | null = null
    reads.push({ table, filters, sel: () => sel })
    const match = (r: Row) => filters.every(([op, col, v]) =>
      op === "eq" ? r[col] === v : op === "neq" ? r[col] !== v : op === "gte" ? String(r[col]) >= String(v) : op === "lte" ? String(r[col]) <= String(v) : (v as unknown[]).includes(r[col]))
    const run = () => {
      if (refuse.has(table)) return refusal(table)
      const rows = (tables[table] ?? []).filter(match).map((r) => project(r, sel))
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
      maybeSingle: () => { single = "maybe"; return Promise.resolve(run()) },
      single: () => { single = "one"; return Promise.resolve(run()) },
      then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej),
    }
    return b
  }
  return { from, reads, tables, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: G.__YA.authUser ?? null }, error: null }) } }
}

// ── seams: modules load from ROOT; Next-only specifiers and server actions are stubbed, except a file driven with ?drive ──────
const G = globalThis as any
G.__YA = { React: null as any, db: null as any, act: {} as Record<string, unknown>, access: { ok: true }, toolkit: null as any, seed: null as any, authUser: null as any }
G.__YA.db = fakeDb({})
const S = "globalThis.__YA"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export const useParams = () => ({}); export function redirect(to){ throw new Error('redirect ' + to) }; export function notFound(){ throw new Error('notFound') }",
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.db }`,
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/supabase/client": `export function createClient(){ return ${S}.db }`,
}
const SELLER_HOME = "app/portal/[contactId]/seller-home.tsx"
const CCC = "app/dashboard/marketing/studio/components/content-command-center.tsx"
const DELEGATION = "app/dashboard/marketing/studio/components/agent-delegation-panel.tsx"
const CLIENT_ACTION = "app/portal/[contactId]/components/ClientActionCard.tsx"
const STATS = "app/components/portal/ListingStatsCard.tsx"
const FACTS = "app/components/features/portal/portal-facts.ts"
const TITLE = "lib/title-portal/constants.ts"
/** A useState shim (wave159-fp2's): a test seeds the delegation panel's state BY CALL ORDER for one render (its board loads in
 *  an effect, which server rendering never runs). Unseeded, it is plain useState. */
const reactShim = (key: string) => `const G = globalThis; const R = G.__YA.React; export default R;
export const useEffect = R.useEffect, useLayoutEffect = R.useLayoutEffect, useMemo = R.useMemo, useCallback = R.useCallback, useRef = R.useRef, useId = R.useId, useContext = R.useContext, useReducer = R.useReducer, useTransition = R.useTransition, Fragment = R.Fragment, createElement = R.createElement;
export function useState(init) { const s = G.__YA.seed; if (s && s.key === ${JSON.stringify(key)}) { const k = s.i++; if (Object.prototype.hasOwnProperty.call(s.values, k)) return R.useState(s.values[k]) } return R.useState(init) }`
const PARENT_STUBS: Array<{ parent: string; spec: string; code: () => string }> = [
  // the seller home: its async server children are judged by their own guards; the toolkit RECORDS the props it was handed
  ...["./components/seller-mode/ShareMyHomeCard:ShareMyHomeCard", "@/app/components/portal/HomeValueReportCard:HomeValueReportCard",
    "@/app/components/negotiation/negotiation-mirror-panel:NegotiationMirrorPanel", "@/app/components/portal/milestone-education-panel:MilestoneEducationPanel"].map((x) => {
    const [spec, name] = x.split(":"); return { parent: SELLER_HOME, spec, code: () => `export function ${name}(){ return null }; export default ${name}` }
  }),
  { parent: SELLER_HOME, spec: "@/app/components/portal/ContactVendorToolkitCard", code: () => `export function ContactVendorToolkitCard(p){ ${S}.toolkit = p; return null }; export default ContactVendorToolkitCard` },
  { parent: SELLER_HOME, spec: "@/lib/kernel/portal", code: () => "export function selectClientMilestones(rows){ return rows ?? [] }" },
  // the DRIVEN seller dashboard: the gate answers from the fixture; the seller's deal is read through the kernel's deal gate,
  // which here hands back the fixture database pinned to the gate's tenant (scopeToDealTenant is the kernel's own rule)
  { parent: "app/actions/portal-seller.ts?drive", spec: "@/lib/portal/require-contact-access", code: () => `export async function requireContactAccess(){ return ${S}.access }` },
  { parent: "app/actions/portal-seller.ts?drive", spec: "@/lib/kernel/notification-engine", code: () => "export async function processKernelEvent(){ return null }" },
  { parent: "app/actions/portal-seller.ts?drive", spec: "@/lib/kernel/events", code: () => "export const KernelEvent = new Proxy({}, { get: (_t, k) => String(k) })" },
  { parent: "app/actions/portal-seller.ts?drive", spec: "@/lib/storage/signed-doc-url", code: () => "export function documentOpenHref(){ return '#' }" },
  { parent: "lib/portal/resolve-seller-context.ts", spec: "@/lib/kernel/portal",
    code: () => `export async function portalDealClient(db){ return { client: db, brokerageId: ${S}.access.brokerageId ?? null } }; export function clientTransactionFilter(id){ return 'seller_contact_id.eq.' + id }; export function scopeToDealTenant(q, b){ return b ? q.eq('brokerage_id', b) : q }` },
  // the DRIVEN agent deal-page read: its session is the fixture database; nothing else in the file is called
  { parent: "app/actions/multi-persona.ts?drive", spec: "@/lib/portal/require-contact-access", code: () => "export async function requireContactAccess(){ return { ok: false } }" },
  // the DRIVEN title dashboard: the title vendor gate and the seat's own deal list answer from the fixture
  { parent: "app/actions/title-portal.ts?drive", spec: "@/lib/kernel/portal-auth",
    code: () => `export class PortalAuthError extends Error {}; export async function requireTitleVendorActor(){ return { vendorId: "v-title", userId: "u-title", brokerageId: ${JSON.stringify(B1)}, companyName: "Emerald Title", email: "t@example.com", companyPhone: null } }` },
  { parent: "app/actions/title-portal.ts?drive", spec: "@/lib/kernel/lender-linkage", code: () => `export async function titleVendorTransactionIds(){ return { ok: true, ids: ${JSON.stringify([T1, T2])} } }` },
  { parent: "app/actions/title-portal.ts?drive", spec: "@/lib/portal/deal-agent-card", code: () => "export async function readDealAgentCard(){ return null }" },
  { parent: "app/actions/title-portal.ts?drive", spec: "@/lib/storage/signed-doc-url", code: () => "export function documentOpenHref(){ return '#' }" },
  { parent: "app/actions/title-portal.ts?drive", spec: "@/lib/kernel/events", code: () => "export const KernelEvent = new Proxy({}, { get: (_t, k) => String(k) })" },
  // the delegation panel's board door (a "use server" module): stubbed — the panel's state is seeded, its effect never runs
  { parent: DELEGATION, spec: "@/lib/marketing/campaign-registry",
    code: () => ["confirmAgentMarketingDelegation", "getAgentMarketingDelegations", "grantMarketingDelegation", "revokeMarketingDelegation", "setDelegatedMarketingReview"].map((n) => `export async function ${n}(){ return { success: false, error: "guard stub" } }`).join("\n") },
]
function actionStub(file: string | URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async (...a) => { const f = ${S}.act[${JSON.stringify(n)}]; return typeof f === "function" ? f(...a) : f !== undefined ? f : { ok: false, success: false, error: "guard stub" } }`).join("\n") || "export {}"
}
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
    if (spec === "react" && parent === realUrl(DELEGATION)) return { url: dataUrl(reactShim(parent)), shortCircuit: true }
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if (parent.startsWith("data:")) return r
    const url = String(r.url ?? "")
    const path = url.split("?")[0]
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path) && !url.includes("?drive")) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string, query = ""): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p) + query) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim()
const quiet = async <T>(f: () => Promise<T>): Promise<T | { threw: string }> => {
  const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}
  try { return await f() } catch (err) { return { threw: String((err as Error)?.message ?? err).slice(0, 300) } } finally { console.error = e; console.warn = w }
}

// ── fixture ids ────────────────────────────────────────────────────────────────────────────────────────────────────────
const B1 = "11111111-1111-4111-8111-111111111111", B2 = "22222222-2222-4222-8222-222222222222"
const C1 = "f0000000-0000-4000-8000-000000000001", L1 = "d0000000-0000-4000-8000-000000000001", L2 = "d0000000-0000-4000-8000-000000000002"
const T1 = "c0000000-0000-4000-8000-000000000001", T2 = "c0000000-0000-4000-8000-000000000002"

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__YA.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { const e = console.error; console.error = () => {}; try { return renderToStaticMarkup(el) } catch (err) { return `THREW ${String((err as Error)?.message ?? err).slice(0, 300)}` } finally { console.error = e } }
  const renderPage = async (Page: any, props: any = {}): Promise<string> => {
    if (typeof Page !== "function") return "NOT LOADED"
    const r = await quiet(async () => render(await Page(props)))
    return typeof r === "string" ? r : `THREW ${r.threw}`
  }
  console.log(`wave159-ya-guard — tree: ${ROOT}${AT_BASE ? " (BASE)" : ""}`)

  // The seller home, rendered on its own code with its data doors answering from a fixture (wave159-fp2 I10's way).
  const HOME = await load(SELLER_HOME)
  const listing = { id: L1, seller_contact_id: C1, address: "12 Gulf Breeze Way", city: "Destin", state: "FL", list_price: 650000, status: "active", listing_status: "active",
    listing_date: "2026-10-20", go_live_date: "2026-11-01", dom: 30, bedrooms: 3, bathrooms: 2, square_feet: 1800, description: null, primary_photo_url: null }
  const dashboard = (over: Row = {}) => ({ contactId: C1, contactName: "Dana", listing, metrics: null, transactionId: null, agentId: null,
    showingStats: { thisWeek: 0, total: 0, avgRating: null }, recentFeedback: [], offerSummary: { total: 0, highest: null, accepted: null, pending: 0 },
    accessDenied: false, feedbackUnavailable: false, dealStatus: null, dealUnavailable: false, ...over })
  const VENDORS = [
    { id: "va1", status: "active", assignment_type: null, vendor: { business_name: "Gulf Coast Lending", vendor_type: "lender" } },
    { id: "va2", status: "active", assignment_type: null, vendor: { business_name: "Emerald Title", vendor_type: "title" } },
  ]
  const home = async (dashOver: Row = {}, vendors: Row[] = VENDORS): Promise<string> => {
    G.__YA.db = fakeDb({ client_portal_messages: [], learning_assignments: [], transparency_updates: [] })
    G.__YA.toolkit = null
    G.__YA.act = { getSellerDashboardData: dashboard(dashOver), getMarketPosition: { report: null, comparison: null }, getSellerVendors: { assignments: vendors, error: null }, getShowingInsights: null, getPortalMessages: { success: true, messages: [] } }
    const out = HOME.default ? await renderPage(HOME.default, { contactId: C1 }) : `NOT LOADED ${HOME.__err}`
    G.__YA.act = {}
    return out
  }
  /** the rendered Card (data-slot="card") that holds `marker`: its class list and its own markup up to the next card */
  const cardAround = (html: string, marker: string) => {
    const at = html.indexOf(marker)
    if (at < 0) return null
    const start = html.lastIndexOf('data-slot="card"', at)
    if (start < 0) return null
    const tagStart = html.lastIndexOf("<div", start)
    const tag = html.slice(tagStart, html.indexOf(">", start) + 1)
    return { cls: (/class="([^"]*)"/.exec(tag)?.[1] ?? "").split(/\s+/), html: html.slice(tagStart, html.indexOf('data-slot="card"', at) > 0 ? html.indexOf('data-slot="card"', at) : html.length) }
  }

  // ═══ A. SELLER PORTAL ═════════════════════════════════════════════════════════════════════════════════════════════
  section("A · seller portal: one category vocabulary; no unmeasured tile; no blank bands; an accepted offer read as one")
  const activeHtml = await home()
  {
    const team = cardAround(activeHtml, "Active Vendor Team")
    const rawCategory = (s: string) => /<p[^>]*>(lender|title|refinance_lender)<\/p>/.test(s)
    const PL = await load("app/components/layout/plain-label.ts"), VC = await load("lib/kernel/vendor-categories.ts")
    const one = fn(PL, "plainLabel") && VC?.VENDOR_CATEGORY_LABELS ? [PL.plainLabel(VC.VENDOR_CATEGORY_LABELS, "lender"), PL.plainLabel(VC.VENDOR_CATEGORY_LABELS, "title")] : null
    check("A1 NEGATIVE — the Active Vendor Team says each category in the listing team's words (\"Lender\", \"Title company\" — THE one label map, lib/kernel/vendor-categories.ts VENDOR_CATEGORY_LABELS), never the stored key; POSITIVE CONTROL: the raw-key finder sees a stored key in a specimen, and the map gives exactly those words",
      !!team && /<p[^>]*>Lender<\/p>/.test(team.html) && /<p[^>]*>Title company<\/p>/.test(team.html) && !rawCategory(team.html)
        && rawCategory(`<p class="text-xs text-muted-foreground">lender</p>`) && one?.join() === "Lender,Title company",
      team ? { html: visible(team.html).slice(0, 300), one } : `${HOME.__err ?? ""} ${visible(activeHtml).slice(0, 300)}`)
    const quick = cardAround(activeHtml, "Quick links")
    check("A2 NEGATIVE — no blank band: the Active Vendor Team card drops its own gap-6 (gap-0, under the header's pb-3) and the Quick links card its own py-6 (py-0, the content's py-4 is the padding); POSITIVE CONTROL: the class reader sees the card's defaults where each card keeps them (the team card's py-6, the Quick links card's gap-6)",
      !!team && team.cls.includes("gap-0") && !team.cls.includes("gap-6") && !!quick && quick.cls.includes("py-0") && !quick.cls.includes("py-6")
        && team.cls.includes("py-6") && quick.cls.includes("gap-6"), { team: team?.cls, quick: quick?.cls })
  }
  {
    const SC = await load(STATS)
    const Stats = SC.ListingStatsCard
    const unmeasured = { views: { state: "not_measured" }, showings: { state: "measured", value: 2 }, inquiries: { state: "not_measured" }, activeLine: "Your listing is live." }
    const measured = { views: { state: "measured", value: 40 }, showings: { state: "measured", value: 2 }, inquiries: { state: "measured", value: 0 }, activeLine: "Your listing is live." }
    const refused = { views: { state: "unavailable" }, showings: { state: "measured", value: 2 }, inquiries: { state: "unavailable" }, activeLine: "" }
    const out = (activity: Row) => (Stats ? visible(render(h(Stats, { listing, metrics: null, activity, stage: "active", contactId: C1 }))) : "NOT LOADED")
    const u = out(unmeasured), m = out(measured), r = out(refused)
    check("A3 NEGATIVE — a count nobody takes is not drawn where a measurement goes: no \"Not measured\" tile, ONE line naming the unmeasured counts (\"Views and inquiries are not measured for this listing yet.\"), the measured count keeps its tile; POSITIVE CONTROL: a measured rollup draws all three tiles (a measured 0 included) and no such line, and a refused read still says \"Unavailable\"",
      !/Not measured/.test(u) && /Views and inquiries are not measured for this listing yet\./.test(u) && /\b2\b[^.]*Showings|Showings[^.]*\b2\b/.test(u)
        && /\b40\b/.test(m) && /Inquiries/.test(m) && !/not measured/i.test(m) && /Unavailable/.test(r) && !/not measured/i.test(r), { u: u.slice(0, 260), m: m.slice(0, 160), r: r.slice(0, 160) })
  }
  {
    const PF = await load(FACTS)
    const team = fn(PF, "sellerVendorTeam")
    const [pend, uc, act] = team ? [team("pending", []), team("under_contract", []), team("active", [])] : [null, null, null]
    check("A4 NEGATIVE — with an accepted offer (the stage the product writes: listing \"pending\", lib/listings/listing-status-sync.ts; the seller's deal in escrow, sellerListingStage \"under_contract\") the listing team never says \"while your home is on the market\" and says the offer is accepted; POSITIVE CONTROL: an active listing keeps the market sentence, both keep the title \"Your Listing Team\"",
      !!pend && !!uc && !!act && [pend, uc].every((t: any) => /accepted offer/.test(t.description) && !/on the market/.test(t.description) && t.title === "Your Listing Team" && t.stage === "sale")
        && /while your home is on the market/.test(act.description) && act.title === "Your Listing Team", { pend, uc, act } )
  }
  {
    const CA = await load(CLIENT_ACTION)
    const Card_ = CA.ClientActionCard
    const sold = Card_ ? render(h(Card_, { contactId: C1, audience: "seller", folded: true, underContract: true })) : "NOT LOADED"
    const live = Card_ ? render(h(Card_, { contactId: C1, audience: "seller", folded: true })) : "NOT LOADED"
    check("A5 NEGATIVE — with an accepted offer the request card offers no price review (the dispatcher would send a price ask to the agent in ANY status, lib/portal/client-action-dispatch.ts) and no free-text form, and gives ONE door that reaches the agent: Messages; POSITIVE CONTROL: the same folded card on an active listing still offers the price review",
      !/price/i.test(visible(sold)) && !/Make a request/.test(visible(sold)) && new RegExp(`href="/portal/${C1}/messages"`).test(sold) && /accepted offer/.test(visible(sold))
        && /Ask for a price review/.test(visible(live)) && /Make a request/.test(visible(live)), { sold: visible(sold).slice(0, 260), live: visible(live).slice(0, 200) })
  }
  {
    const escrowHtml = await home({ transactionId: T1, dealStatus: "under_contract" })
    const escrowToolkit = G.__YA.toolkit
    await home()
    const activeToolkit = G.__YA.toolkit
    check("A6 NEGATIVE — the seller home hands the request card and the vendor toolkit the page's ONE stage: with the seller's deal in escrow (listing row still \"active\") the card is the accepted-offer card and the toolkit is told \"under_contract\"; POSITIVE CONTROL: with no deal the card is the folded request card and the toolkit is told \"active\"",
      /data-client-action-under-contract/.test(escrowHtml) && !/Ask for a price review/.test(visible(escrowHtml)) && escrowToolkit?.listingStatus === "under_contract"
        && /data-client-action-folded/.test(activeHtml) && activeToolkit?.listingStatus === "active",
      { escrow: escrowToolkit?.listingStatus, active: activeToolkit?.listingStatus, html: /data-client-action-[a-z-]+/.exec(escrowHtml)?.[0] ?? visible(escrowHtml).slice(0, 200) })
  }

  // ═══ T. OI-P10-2 — TITLE ITEMS THE SELLER SEES ════════════════════════════════════════════════════════════════════════
  section("T · OI-P10-2: the seller's own open title items about the home or the seller, in plain words; nothing else; a refusal said")
  const TP = await load(TITLE)
  const labelsOf = fn(TP, "sellerTitleIssueLabels")
  {
    const L = (items: Row[]) => (labelsOf ? labelsOf(items) : null)
    const shown = L([{ type: "easement", status: "open" }, { type: "lien", status: "open", text: "$12,400 lien to Acme Bank — see note 7", severity: "critical" }, { type: "judgment", party: "seller", status: "open" }])
    const hidden = L([{ type: "lien", party: "buyer", status: "open" }, { type: "payoff", party: "lender", status: "open" }, { type: "judgment", status: "open" }, { type: "signature", status: "open" },
      { text: "Buyer's lender needs the payoff letter", status: "open" }, { type: "wire_instructions", status: "open" }, { type: "survey", status: "resolved" }])
    check("T1 NEGATIVE — only an OPEN item a stored field says is about the property or the seller is shown, as its plain label (never its text, amount or note); a buyer's or a lender's item, a judgment or signature that does not say whose, plain text, an unknown kind and a resolved item are withheld and counted (fail closed — never guessed from words); POSITIVE CONTROL: the same kinds ARE shown when the field says the seller",
      !!shown && shown.labels.join("|") === "an easement|a lien recorded on the home|a judgment record" && shown.withheld === 0 && !/\$|Acme|note 7/.test(shown.labels.join(" "))
        && !!hidden && hidden.labels.length === 0 && hidden.withheld === 6
        && L([{ type: "lien", party: "seller", status: "open" }, { type: "signature", party: "seller", status: "open" }])?.labels.length === 2, { shown, hidden })
  }
  const PS = await load("app/actions/portal-seller.ts", "?drive")
  const dash = fn(PS, "getSellerDashboardData")
  const escrowRow = (id: string, brokerage: string, issues: Row[]) => ({ id: `te-${id}-${brokerage.slice(0, 2)}`, transaction_id: id, brokerage_id: brokerage, title_issues: JSON.stringify(issues) })
  const sellerTables = (dealListing = L1) => ({
    contacts: [{ id: C1, first_name: "Dana", last_name: "Price", agent_id: null, brokerage_id: B1 }],
    listings: [{ id: L1, seller_contact_id: C1, brokerage_id: B1, address: "12 Gulf Breeze Way", status: "active", listing_date: "2026-10-20", go_live_date: "2026-11-01" }],
    listing_metrics: [], showings: [], showing_feedback: [], offers: [],
    // T1 is THIS seller's deal on THIS home; T2 is another home's deal in the same tenant
    transactions: [{ id: T1, listing_id: dealListing === L1 ? L1 : L2, brokerage_id: B1, status: "under_contract", seller_contact_id: C1, created_at: "2026-12-01T00:00:00Z" },
      { id: T2, listing_id: dealListing === L1 ? L2 : L1, brokerage_id: B1, status: "under_contract", seller_contact_id: null, created_at: "2026-12-02T00:00:00Z" }],
    transaction_title_escrow: [
      escrowRow(T1, B1, [{ type: "easement", status: "open", severity: "moderate" }, { type: "lien", party: "buyer", status: "open", severity: "critical", text: "Buyer's lender lien" }]),
      escrowRow(T2, B1, [{ type: "survey", status: "open", severity: "moderate" }]),
      // the same deal id under ANOTHER tenant: the gate's tenant pins the read
      escrowRow(T1, B2, [{ type: "probate", status: "open", severity: "critical" }]),
    ],
  })
  const drive = async (tables: Row, refuse: string[] = []) => {
    G.__YA.access = { ok: true, brokerageId: B1 }
    G.__YA.db = fakeDb(tables, new Set(refuse))
    const d = dash ? ((await quiet(() => dash(C1))) as any) : { threw: absent("getSellerDashboardData") }
    return { d, reads: G.__YA.db.reads.filter((r: any) => r.table === "transaction_title_escrow").map((r: any) => ({ filters: r.filters, sel: r.sel() })) }
  }
  {
    const own = await drive(sellerTables())
    const other = await drive(sellerTables(L2)) // the fixture with the deals swapped: now the survey row is THIS home's deal
    const ownItems = own.d?.titleItems, otherItems = other.d?.titleItems
    const pinned = own.reads.length === 1 && own.reads[0].sel === "title_issues"
      && own.reads[0].filters.some(([op, c, v]: Op) => op === "eq" && c === "transaction_id" && v === T1) && own.reads[0].filters.some(([op, c, v]: Op) => op === "eq" && c === "brokerage_id" && v === B1)
    check("T2 NEGATIVE — getSellerDashboardData reads the seller's OWN deal's title items (the deal its own scope resolved, pinned to that deal and the gate's tenant, one column) and hands the page only the property-side label: \"an easement\" — never the buyer's lien on the same deal, another home's survey, or another tenant's row on the same deal id",
      ownItems?.unavailable === false && (ownItems?.labels ?? []).join("|") === "an easement" && pinned, { ownItems, reads: own.reads, d: own.d?.threw })
    check("T2 POSITIVE CONTROL (absence of another home's item) — when the survey row IS this home's deal, it is shown (\"the survey\"), and the easement now on the other home's deal is not",
      otherItems?.unavailable === false && (otherItems?.labels ?? []).join("|") === "the survey", { otherItems })
    const flipped = sellerTables()
    flipped.transaction_title_escrow[0] = escrowRow(T1, B1, [{ type: "easement", status: "open" }, { type: "lien", party: "seller", status: "open" }])
    const flip = await drive(flipped)
    check("T2 POSITIVE CONTROL (absence of the buyer-side item) — the same lien row with party \"seller\" IS shown (\"a lien recorded on the home\"): it was hidden for whose it is, not unseen",
      (flip.d?.titleItems?.labels ?? []).join("|") === "an easement|a lien recorded on the home", flip.d?.titleItems)
    const plain = sellerTables()
    plain.transaction_title_escrow = [{ id: "te-plain", transaction_id: T1, brokerage_id: B1, title_issues: "Buyer's lender needs the payoff letter before closing" }]
    const p = await drive(plain)
    check("T2 NEGATIVE (fail closed) — a stored issue with no field saying whose it is (plain text, the only shape the fixture's title notes take) shows the seller nothing, and is not called a refusal",
      p.d?.titleItems?.unavailable === false && (p.d?.titleItems?.labels ?? []).length === 0 && !!labelsOf, p.d?.titleItems ?? absent("titleItems"))
    const refused = await drive(sellerTables(), ["transaction_title_escrow"])
    check("T3 NEGATIVE — a REFUSED title read is unavailable (said), never an empty list that reads as \"no open items\"; POSITIVE CONTROL: the readable read above was not unavailable",
      refused.d?.titleItems?.unavailable === true && (refused.d?.titleItems?.labels ?? []).length === 0 && ownItems?.unavailable === false, refused.d?.titleItems ?? absent("titleItems"))
  }
  {
    const withItem = await home({ transactionId: T1, dealStatus: "under_contract", titleItems: { labels: ["an easement"], unavailable: false } })
    const none = await home({ transactionId: T1, dealStatus: "under_contract", titleItems: { labels: [], unavailable: false } })
    const unread = await home({ transactionId: T1, dealStatus: "under_contract", titleItems: { labels: [], unavailable: true } })
    const card = (html: string) => /data-seller-title-items/.test(html)
    check("T4 NEGATIVE — the seller home says an open item in plain words with the next step (\"Title: 1 item needs attention — an easement.\" · \"Your agent and the title company will tell you what is needed from you.\"), no amount, no code, no alarm word",
      card(withItem) && /Title: 1 item needs attention — an easement\./.test(visible(withItem)) && /Your agent and the title company will tell you what is needed from you\./.test(visible(withItem))
        && !/urgent|warning|problem|\$/i.test(visible(withItem).match(/Title: [^]*?from you\./)?.[0] ?? "x$"), visible(withItem).match(/Title:[^]{0,160}/)?.[0] ?? `${HOME.__err ?? ""} ${visible(withItem).slice(0, 200)}`)
    check("T4 NEGATIVE (fail closed) — a refused read never renders as \"no open items\" or an empty title card: the page names \"title items\" in its \"We couldn't load your …\" sentence; POSITIVE CONTROL: readable and empty, there is no title card, no \"no open items\", and \"title items\" is not in that sentence (the seller home omits an empty section)",
      !card(unread) && !/no open items/i.test(visible(unread)) && /We couldn't load your [^.]*title items/.test(visible(unread))
        && card(withItem) && !card(none) && !/no open items/i.test(visible(none)) && !/title items/.test(visible(none)), visible(unread).match(/We couldn't load[^.]*\./)?.[0] ?? visible(unread).slice(0, 200))
  }
  {
    const MP = await load("app/actions/multi-persona.ts", "?drive")
    const track = fn(MP, "trackTitleIssues")
    const run = async (tables: Row, refuse: string[] = []) => { G.__YA.db = fakeDb(tables, new Set(refuse)); return track ? ((await quiet(() => track(T1))) as any) : { threw: absent("trackTitleIssues") } }
    const tables = { transaction_title_escrow: [escrowRow(T1, B1, [{ text: "Unreleased mortgage", status: "open", severity: "critical" }, { text: "HOA estoppel", status: "open", severity: "moderate" }, { text: "Old lien", status: "resolved", severity: "critical" }])] }
    const refusedTrack = await run(tables, ["transaction_title_escrow"])
    const okTrack = await run(tables)
    const plainTrack = await run({ transaction_title_escrow: [{ transaction_id: T1, title_issues: "Payoff letter outstanding" }] })
    check("T5 NEGATIVE — the agent's deal page reads through the SAME reader: a refused read is null (the page's \"could not run\"), never \"no issues, can close\"; POSITIVE CONTROL: a readable record still counts its open items by severity, and plain text is still one open moderate issue (the parse moved, unchanged)",
      refusedTrack === null && okTrack?.totalUnresolved === 2 && okTrack?.critical?.length === 1 && okTrack?.moderate?.length === 1 && okTrack?.canClose === false
        && plainTrack?.totalUnresolved === 1 && plainTrack?.moderate?.length === 1 && plainTrack?.canClose === true, { refusedTrack, okTrack, plainTrack, err: MP.__err })
    const mp = code("app/actions/multi-persona.ts"), ps = code("app/actions/portal-seller.ts"), tp = blankStrings(code(TITLE))
    const titleSelects = (src: string) => (blankStrings(src).match(/\.from\(\s*"[^"]*"\s*\)\s*\.select\(\s*"[^"]*"\s*\)/g) ?? []).length
    check("T5 NEGATIVE — ONE reader: trackTitleIssues and getSellerDashboardData both read through readTitleIssues (lib/title-portal/constants.ts), and neither file reads transaction_title_escrow itself; POSITIVE CONTROL: the reader's own read is seen by the same finder",
      /readTitleIssues\(supabase, transactionId, null\)/.test(mp) && /readTitleIssues\(createServiceClient\(\), context\.transactionId, access\.brokerageId\)/.test(ps)
        && !/transaction_title_escrow/.test(mp) && !/transaction_title_escrow/.test(ps) && /transaction_title_escrow/.test(code(TITLE)) && titleSelects(code(TITLE)) === 1 && tp.length > 0,
      { mpReads: /transaction_title_escrow/.test(mp), psReads: /transaction_title_escrow/.test(ps) })
  }

  {
    // The title portal reads the same column (owner's addendum: "find where the title portal and the agent read open title issues;
    // extend that reader"): its deal page and its pipeline now parse through the ONE parser. The writer is the deal page's free
    // text editor (app/actions/transactions.ts title_issues: string), so a TEXT value is the shape to render.
    const TPAGE = await load("app/portal/title/[transactionId]/page.tsx")
    const detail = (title_issues: unknown) => ({ transaction: { id: T1, property_address: "12 Gulf Breeze Way", status: "under_contract", close_date: null, closing_date: null, contract_date: null, purchase_price: 650000, contacts: null, agents: null },
      titleCompany: { name: "Emerald Title" }, titleEscrow: { title_status: "title_search", earnest_money_status: "pending", earnest_money_amount: null, title_issues }, milestones: [], documents: [], closingPrep: null, daysUntilClose: null, agent: null })
    const page = async (issues: unknown) => {
      G.__YA.authUser = { id: "u-title", email: "t@example.com" }; G.__YA.db = fakeDb({})
      G.__YA.act = { getTitleTransactionDetail: detail(issues) }
      const out = TPAGE.default ? await renderPage(TPAGE.default, { params: Promise.resolve({ transactionId: T1 }) }) : `NOT LOADED ${TPAGE.__err}`
      G.__YA.act = {}; G.__YA.authUser = null; return out
    }
    const text = await page("Payoff letter outstanding")
    const json = await page(JSON.stringify([{ type: "easement", description: "Utility easement on the east line", status: "open", severity: "moderate" }, { type: "lien", status: "open", severity: "critical" }, { type: "survey", status: "resolved", severity: "moderate" }]))
    check("T6 NEGATIVE — the title portal's deal page parses the TEXT column through the one parser: the free text the deal page's editor writes is ONE issue (\"1 Title Issue\", its words shown), never 25 \"issues\" and a crash on .map; POSITIVE CONTROL: a JSON list draws its OPEN items (2 of 3) with their descriptions",
      !/^THREW|NOT LOADED/.test(text) && /\b1 Title Issue Require Attention/.test(visible(text)) && /Payoff letter outstanding/.test(visible(text))
        && /\b2 Title Issues Require Attention/.test(visible(json)) && /Utility easement on the east line/.test(visible(json)), { text: text.slice(0, 200), json: visible(json).match(/\d+ Title Issues?[^]{0,80}/)?.[0] })
    const TD = await load("app/actions/title-portal.ts", "?drive")
    const board = fn(TD, "getTitleDashboard")
    G.__YA.db = fakeDb({ transaction_title_escrow: [
      { id: "te1", transaction_id: T1, brokerage_id: B1, title_status: "title_search", earnest_money_status: "pending", title_issues: "Payoff letter outstanding", created_at: "2026-12-01", transactions: { id: T1, status: "under_contract", agents: null } },
      { id: "te2", transaction_id: T2, brokerage_id: B1, title_status: "clear", earnest_money_status: "received", title_issues: "[]", created_at: "2026-12-02", transactions: { id: T2, status: "under_contract", agents: null } },
    ] })
    const b = board ? ((await quiet(() => board())) as any) : { threw: absent("getTitleDashboard") }
    const rows = (b?.transactions ?? []) as Row[]
    check("T7 NEGATIVE — the title pipeline counts DEALS with open issues through the one parser: the free-text row is one deal with one issue, an empty \"[]\" is none (it counted string length: 25 \"issue(s)\" and 2 deals); POSITIVE CONTROL: the rows still come back, both of them",
      b?.stats?.titleIssuesCount === 1 && rows.length === 2 && Array.isArray(rows.find((r) => r.id === "te1")?.title_issues) && rows.find((r) => r.id === "te1")?.title_issues.length === 1
        && Array.isArray(rows.find((r) => r.id === "te2")?.title_issues) && rows.find((r) => r.id === "te2")?.title_issues.length === 0, { stats: b?.stats, issues: rows.map((r) => r.title_issues), threw: b?.threw })
  }

  // ═══ S. STUDIO ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("S · studio: one approval total and who decides the rest; the rules one tap away; plain words; the delegation as one line")
  const C = await load(CCC)
  const seam = C?.contentCommandCenterProofSeam ?? {}
  const ccc = code(CCC)
  {
    const line = fn(seam, "decisionsEmptyLine"), decider = fn(seam, "elsewhereDecider")
    const scriptDecider = decider ? decider({ sourceType: "video_scripts_library" }) : null
    const title = "Three costs first-time buyers forget"
    const one = line ? line(3, 2, [{ title, decider: scriptDecider }]) : null
    const two = line ? line(4, 2, [{ title: "A", decider: scriptDecider }, { title: "B", decider: null }]) : null
    const nums = (s: string | null) => (s ?? "").match(/^(\d+) pieces are awaiting approval — (\d+) (?:is|are) yours to decide\./)
    const n1 = nums(one), n2 = nums(two)
    check("S1 NEGATIVE — beside the chip's and step 04's \"3 awaiting approval\", the line leads with the same total, says how many are the viewer's to decide, and calls the named piece the other one with who decides it (never \"2 pieces are waiting for your approval\" alone); with two others, \"Of the other 2:\" names each; the numbers said add up",
      !!one && !!n1 && Number(n1[1]) === 3 && Number(n1[2]) === 2 && one.includes(`The other one, “${title}”, ${scriptDecider}.`) && !/^2 pieces are waiting/.test(one)
        && !!two && !!n2 && Number(n2[1]) === 4 && Number(n2[2]) === 2 && two.includes("Of the other 2: “A” " + scriptDecider + ". “B” is with its approver."), { one, two })
    check("S1 POSITIVE CONTROL — the readings with no full list of the others are unchanged (wave159-ta D4, wave159-fd A1, wave159-va C3/C4), and the old leading words still print where they are the whole truth",
      !!line && line(3, 3) === "3 pieces are waiting for your approval." && line(3, 1) === "1 piece is waiting for your approval. 2 more are with their approver."
        && line(3, null) === "3 pieces are awaiting approval." && line(3, 0) === "Nothing is waiting on your decision — 3 pieces are with their approver." && line(0, 0) === "Nothing is waiting on your decision."
        && line(3, 1, [{ title: "x", decider: null }]) === "1 piece is waiting for your approval. 2 more are with their approver."
        && line(1, 0, [{ title, decider: scriptDecider }]) === `Nothing is waiting on your decision. “${title}” ${scriptDecider}.` && !!n1, line ? [line(3, 3), line(3, 1)] : absent("decisionsEmptyLine"))
  }
  {
    const decisions = ccc.slice(ccc.indexOf('aria-labelledby="ccc-decisions"'), ccc.indexOf("data-ccc-next-row"))
    const bareRule = (s: string) => /\{awaitingShown > 0 \? <p[^>]*data-ccc-approval-rule="">\{APPROVAL_RULE_LINE\}<\/p> : null\}/.test(s)
    const behind = /\{awaitingShown > 0 \? <details[^>]*><summary[^>]*>[^]*?Who can approve\?<\/summary><p[^>]*data-ccc-approval-rule="">\{APPROVAL_RULE_LINE\}<\/p><\/details> : null\}/.test(decisions)
    check("S2 NEGATIVE — the approval rules (not legal text) wait behind \"Who can approve?\" under the decisions line, the same words one tap away, never two paragraphs above the button; POSITIVE CONTROL: the bare-rule finder sees the base shape in a specimen",
      decisions.length > 0 && behind && !bareRule(decisions) && bareRule(`{awaitingShown > 0 ? <p className="mt-1 text-xs text-muted-foreground" data-ccc-approval-rule="">{APPROVAL_RULE_LINE}</p> : null}`)
        && typeof seam.APPROVAL_RULE_LINE === "string" && /first decision counts/.test(seam.APPROVAL_RULE_LINE), decisions.slice(0, 200))
    const internal = (s: string) => /kept apart from channels/.test(s)
    check("S3 NEGATIVE — the list is headed in plain words (\"Pieces\"), not \"Artifacts (kept apart from channels)\"; its line still says made vs. how it reaches people; POSITIVE CONTROL: the finder sees the old heading in a specimen",
      !internal(ccc) && /<h3 id="ccc-artifacts"[^>]*>Pieces<\/h3>/.test(ccc) && /What was made, and separately how it reaches people\./.test(ccc)
        && internal(`<h3 id="ccc-artifacts">Artifacts <span>(kept apart from channels)</span></h3>`), /<h3 id="ccc-artifacts"[^>]*>[^]*?<\/h3>/.exec(ccc)?.[0])
  }
  {
    const facts = fn(seam, "storyFacts")
    const row = {
      key: "newsletter_campaigns:n1", sourceType: "newsletter_campaigns", sourceId: "n1", title: "First-home path — January", artifactLabel: "Newsletter",
      lifecycle: { stage: "awaiting_approval", label: "Awaiting approval", evidence: "" }, blocked: [], actions: [], creatorName: null, visibility: null, rightsVerdict: null, rights: null,
      providerCostVisibility: "shown", providerCostUsd: null, campaign: null, channelLabels: ["Email"], leadLinkVisibility: "shown", leadLink: null, recipientContactId: null, version: null,
      expiresAt: null, topics: [], campaignPurposeLabel: null, audience: null, scheduledAt: null, engagement: null, attributedResults: null, lastDecision: null, arbiterChoice: null, receipts: [], nextAction: null,
    }
    const queued = facts ? facts(row, null, true)?.notRecorded : null
    const elsewhere = facts ? facts(row, null)?.notRecorded : null
    check("S4 NEGATIVE — the missing facts are said in plain words (\"Not recorded for this piece yet: who made it, … usage rights … a linked contact …\"), and for a piece the story already says the viewer decides in Approvals, \"next step\" and \"nothing is promised to follow\" are not said beside \"you decide it there\"; POSITIVE CONTROL: the same piece outside the viewer's queue still names the missing next step and says nothing is promised to follow (wave 159 K2's rule)",
      typeof queued === "string" && /^Not recorded for this piece yet: who made it, /.test(queued) && /usage rights/.test(queued) && /a linked contact/.test(queued) && !/next step|nothing is promised/.test(queued) && !/^Not on record yet/.test(queued)
        && typeof elsewhere === "string" && /next step/.test(elsewhere) && /, so nothing is promised to follow\.$/.test(elsewhere)
        /* PIN MOVED (round QZ pass 12, lane AA): "the story already says the viewer decides it" is now the story's own line
           (storyDecision — the card's decision), no longer queue membership alone; the rule held is unchanged */
        && /const facts = selected \? storyFacts\(selected, budget, !!said && said\.kind !== "elsewhere"\) : null/.test(ccc), { queued, elsewhere })
  }
  {
    const D = await load(DELEGATION)
    const Panel = D.default
    const board = (over: Row = {}) => ({ success: true, selfOnly: true, principals: [{ userId: "u-self", name: "Jordan Lee" }], staff: [{ userId: "u-staff", name: "Max Test", userType: "office_staff" }],
      grants: [], myPublishAccounts: [], delegatedReview: [], canSetReview: false, seatConstraint: null, ...over })
    const draw = (b: Row) => { G.__YA.seed = { key: realUrl(DELEGATION), i: 0, values: { 0: b } }; const out = Panel ? render(h(Panel)) : `NOT LOADED ${D.__err}`; G.__YA.seed = null; return out }
    const self = draw(board()), forAgent = draw(board({ selfOnly: false })), granted = draw(board({ grants: [{ grantId: "g1", staffUserId: "u-staff", staffName: "Max Test", principalName: "Jordan Lee", ops: ["prepare"], publishAccountIds: [], expiresAt: null, revokedAt: null, revokeReason: null, confirmedByAgent: true }] }))
    const noStaff = draw(board({ staff: [], seatConstraint: { staffSeat: { allowed: false, message: "Your plan has no staff seat left." }, producerSeat: { allowed: true, message: "" } } }))
    const details = (html: string) => /<details[^>]*data-delegation-card=""[^>]*>/.exec(html)?.[0] ?? null
    const internalSeat = (s: string) => /staff seat in your workspace|a staff seat prepare|Let a staff seat/.test(s)
    check("S5 NEGATIVE — for the agent themself the delegation is ONE closed line in the second person (\"Let a staff member prepare marketing for you\"), not an open form under \"Delegated authoring for an agent\", and it says \"staff member\", never \"staff seat\"; POSITIVE CONTROL: for a lead or admin it says \"for an agent\" and \"only the agent can add them\", a grant on record keeps it open, and the seat finder sees the old words in a specimen",
      /Let a staff member prepare marketing for you/.test(visible(self)) && !/Delegated authoring for an agent/.test(visible(self)) && !!details(self) && !/\bopen=""/.test(details(self) ?? "")
        && !internalSeat(visible(self)) && !internalSeat(visible(noStaff)) && /No staff member in your workspace can be given access yet\./.test(visible(noStaff)) && /only you can add them, and you always approve the piece\./.test(visible(self))
        && /Let a staff member prepare marketing for an agent/.test(visible(forAgent)) && /only the agent can add them\./.test(visible(forAgent)) && /\bopen=""/.test(details(granted) ?? "")
        && internalSeat("No staff seat in your workspace can be granted yet. Let a staff seat prepare, edit and submit marketing"), { self: visible(self).slice(0, 300), details: details(self), granted: details(granted) })
    const form = /<div[^>]*data-delegation-form=""[^>]*>/.exec(self)?.[0] ?? ""
    check("S6 NEGATIVE — the form lays out on a grid (who and for whom side by side from md, the three extra rights as one fieldset in even columns, then the end date and Grant), not one wrapping row of fixed-width controls; POSITIVE CONTROL: the visible \"Access ends on\" label (wave159-fd C3) and the two selects are still there",
      /\bgrid\b/.test(form) && /md:grid-cols-2/.test(form) && /<fieldset[^>]*>\s*<legend[^>]*>Also allow/.test(self) && /sm:grid-cols-3/.test(self) && !/w-\[200px\]|w-\[220px\]/.test(self)
        && /Access ends on/.test(visible(self)) && (self.match(/role="combobox"/g) ?? []).length === 2, form || visible(self).slice(0, 200))
  }

  // ═══ R. REGISTRATION ══════════════════════════════════════════════════════════════════════════════════════════════
  section("R · registration: the guard chain runs this guard exactly once")
  {
    const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return null } })()
    const chain = String(pkg?.scripts?.guard ?? "")
    const runs = chain.split("&&").map((s) => s.trim()).filter((s) => s === "npm run test:wave159-ya" || s === "npm run -s test:wave159-ya").length
    check("R1 NEGATIVE — package.json has test:wave159-ya → tsx scripts/wave159-ya-guard.ts and the guard chain runs it exactly once; POSITIVE CONTROL: the step counter sees the chain's own test:wave159-xg once",
      pkg?.scripts?.["test:wave159-ya"] === "tsx scripts/wave159-ya-guard.ts" && runs === 1
        && chain.split("&&").map((s) => s.trim()).filter((s) => s === "npm run test:wave159-xg" || s === "npm run -s test:wave159-xg").length === 1, { runs, script: pkg?.scripts?.["test:wave159-ya"] })
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_YA_PASS" : "WAVE159_YA_FAIL")
  console.log("BLIND SPOTS: no browser runs here. Widths are judged on class tokens, not measured pixels (the 1440 delegation grid, the bands).",
    "The Catalog loads its rows in an effect, so the decisions card is read from stripped source and its words from the exported pure helpers;",
    "the delegation panel's board is SEEDED (its effect never runs). The seller home is rendered with its action doors answering from a fixture;",
    "the title read is driven on a fake database that honours filters and the select list. No live title row stores a type or party today,",
    "so on live data every stored item is withheld (fail closed) until the title issue writer stores one.")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_YA_FAIL"); process.exit(1) })
