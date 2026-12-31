#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
/**
 * WAVE 159 ROUND QZ — LANE XF: the five public plans the counsel label holds (scores-p10/score-F07.md, score-F08.md) —
 * public-agent, public-listing (and its /listing/<key> redirect), public-lead-form, open-house-signin. The owner's label
 * The owner's consent label (G159-14; its words moved 2026-12-30 under the ruling to clear the counsel wording) is asserted UNCHANGED
 * here; every other dock is fixed through layout, the form's place, the avatar, the button's words and readability.
 *
 *   XF1  the agent page: no side column at md+ (the listings and the brokerage card are a band across the page, the form takes
 *        the whole width below it), the listings two across, a way to the form in the header (an outline: one filled action
 *        stays), the footer's ground runs under the launcher's clearance
 *   XF2  the agent's form: an email OR a phone, said once above both (the server's rule); the message is a textarea; the fields
 *        two across from md; the consent words 14 px from sm; the error names no consent box; the label unchanged
 *   XF3  the listing page: the similar homes are the last, full-width row, so the request band starts under the details with one
 *        similar home or two; the no-photo cover ≤ 220 px at lg; the office's label on its own line; readable calculator fields;
 *        tight radio rows on a phone; the consent words 14 px from sm on both forms
 *   XF4  the consent component: below sm its choices stand under their legend with no outline (one box less on a phone); the
 *        words, the label, the boxes and the attributes unchanged
 *   XF5  the lead form: its button says what it sends ("Send" + the web_form consent's own noun); below sm the consent panel is
 *        not drawn and the card's padding is p-4
 *   XF6  the open-house kiosk: the brokerage's own color first (the cascade's order), the agent's initials for a missing photo,
 *        the color's readable text, email and phone side by side from sm, phone marked optional, a wider column at lg
 *   XF7  the guard chain runs this guard exactly once
 *
 * Run:  npx tsx scripts/wave159-xf-guard.ts            (judges the tree it is run from: ROOT = process.cwd())
 * The harness is lane WB's / WJ's (scripts/wave159-wj-guard.ts). Every NEGATIVE was red on an export of eaed13409; every
 * POSITIVE CONTROL held there (the proof is in the lane report, 159XF.md).
 */
// No zone is set: nothing here asserts a date or a time (the kiosk's date line is formatted in the event's own zone either way).
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { blankComments, blankStrings, stripComments } from "./strip-comments"

const ROOT = process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── a fake service client (the lane VD harness): whole rows, the filters these pages use, an exact count before the limit,
//    and a planted refusal for one table ────────────────────────────────────────────────────────────────────────────────────
type Row = Record<string, any>
type Op = [string, string, unknown]
type Fail = (table: string, cols: string) => boolean
function fakeDb(tables: Record<string, Row[]>, fail?: Fail) {
  const from = (table: string) => {
    const filters: Op[] = []
    let single: "none" | "maybe" | "one" = "none"
    let lim: number | null = null
    let cols = "*"
    const run = () => {
      if (fail?.(table, cols)) return { data: null, error: { message: "planted refusal", code: "42501" }, count: null }
      const rows = (tables[table] ?? []).filter((r) => filters.every(([op, col, v]) =>
        op === "eq" ? r[col] === v : op === "neq" ? r[col] !== v : op === "is" ? (r[col] ?? null) === v : op === "notis" ? (r[col] ?? null) !== v
          : op === "gte" ? r[col] != null && String(r[col]) >= String(v) : op === "lte" ? r[col] != null && String(r[col]) <= String(v) : (v as unknown[]).includes(r[col])))
      const out = lim === null ? rows : rows.slice(0, lim)
      if (single !== "none") return { data: out[0] ?? null, error: single === "one" && !out[0] ? { message: "no rows", code: "PGRST116" } : null }
      return { data: out, error: null, count: rows.length }
    }
    const b: any = {
      select: (c?: string) => { cols = String(c ?? "*").replace(/\s+/g, " ").trim(); return b },
      order: () => b, or: () => b, range: () => b, filter: () => b, ilike: () => b, contains: () => b, overlaps: () => b, match: () => b,
      limit: (n: number) => { lim = n; return b },
      eq: (c: string, v: unknown) => { filters.push(["eq", c, v]); return b },
      neq: (c: string, v: unknown) => { filters.push(["neq", c, v]); return b },
      is: (c: string, v: unknown) => { filters.push(["is", c, v]); return b },
      not: (c: string, op: string, v: unknown) => { if (op === "is") filters.push(["notis", c, v]); return b },
      gte: (c: string, v: unknown) => { filters.push(["gte", c, v]); return b },
      lte: (c: string, v: unknown) => { filters.push(["lte", c, v]); return b },
      gt: (c: string, v: unknown) => { filters.push(["gte", c, v]); return b },
      lt: (c: string, v: unknown) => { filters.push(["lte", c, v]); return b },
      in: (c: string, v: unknown[]) => { filters.push(["in", c, v]); return b },
      maybeSingle: () => { single = "maybe"; return Promise.resolve(run()) },
      single: () => { single = "one"; return Promise.resolve(run()) },
      insert: () => b, update: () => b, upsert: () => b, delete: () => b,
      then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej),
    }
    return b
  }
  return { from, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: null }, error: null }), getSession: async () => ({ data: { session: null } }) }, storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "" } }) }) } }
}

// ── seams: modules load from ROOT; Next-only specifiers, the Supabase clients and every server action are stubbed. The property
//    rail is a RECORDING stub here (every export it has, so any importer links): the page's stored-facts read is observed —
//    which door, which deps, which request — and the facts it gets back are the test's ──────────────────────────────────────
const G = globalThis as any
const STORED = { __sentinel: "STORED_FACTS_ONLY" }
G.__XF = { React: null as any, pathname: "/", db: fakeDb({}), similar: [] as Row[], stored: STORED, railCalls: [] as Array<{ req: any; deps: any }>, rail: async () => ({ found: false, facts: null, rungsTried: [], skipped: [] }) }
const S = "globalThis.__XF"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const railNames = new Set<string>()
for (const m of raw("lib/ai-isa/property-lookup-rail.ts").matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z0-9_$]+)/gm)) railNames.add(m[1])
railNames.delete("lookupPublicPropertyFacts"); railNames.delete("STORED_FACTS_ONLY")
const RAIL_STUB = [
  ...[...railNames].map((n) => `export function ${n}(){ throw new Error("rail stub: ${n}") }`),
  `export const STORED_FACTS_ONLY = ${S}.stored`,
  `export async function lookupPublicPropertyFacts(req, deps){ ${S}.railCalls.push({ req, deps }); return ${S}.rail(req, deps) }`,
].join("\n")
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/image": `export default function Image(p) { return ${S}.React.createElement('img', { src: p.src, alt: p.alt }) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(u){ throw new Error('redirect:' + u) }; export function permanentRedirect(u){ throw new Error('redirect:' + u) }; export function notFound(){ throw new Error('notFound') }`,
  "@/lib/supabase/server": `export async function createClient() { return ${S}.db }; export { createClient as createServerClient }`,
  "@/lib/supabase/service": `export function createServiceClient() { return ${S}.db }`,
  "@/lib/supabase/client": `export function createClient() { return ${S}.db }`,
  "@/app/actions/listing-landing": `export async function getLandingPageBySlug(){ return null }; export async function getNeighborhoodData(){ return null }; export async function getSimilarListings(){ return ${S}.similar }; export async function incrementLandingPageViews(){}; export async function logLandingSession(){}; export async function trackCtaClick(){}; export async function getListingConsentBrand(){ return null }; export async function submitShowingRequest(){ return { success: false, error: 'guard stub' } }; export async function submitListingInquiry(){ return { success: false, error: 'guard stub' } }`,
  "@/lib/ai/models": "const no = async () => { throw new Error('model seam') }; export const generateTextRouted = no; export const generateObjectRouted = no; export function selectModelForTask(){ return { model: 'fixture' } }",
  "@/lib/ai-isa/property-lookup-rail": RAIL_STUB,
}
// Every credential-shaped variable is cleared by its SHAPE, so no provider call can leave this process (fetch is refused below
// too). By shape, not by name: a list of vendor names here would count this file as one that "names" each provider in the
// generated provider-cost-routing census (docs/operations/PROVIDER-CERTIFICATION.md).
for (const k of Object.keys(process.env)) if (/(?:_API_KEY|_AUTH_TOKEN|_ACCOUNT_SID|_SECRET_KEY|_SERVICE_ROLE_KEY|_SECRET)$/.test(k)) delete process.env[k]
G.fetch = async () => { throw new Error("no network in the XF guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes; fatal to nothing */ })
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
const SELF = import.meta.url
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:") || ctx?.parentURL === SELF) return r // the guard's own imports load for real
    const path = String(r.url ?? "").split("?")[0]
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">")
const visible = (html: string) => decode(html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").replace(/\s+([.,])/g, "$1").trim()
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}
const threw = (x: any): string | null => (x && typeof x === "object" && "__threw" in x ? String(x.__threw) : null)
const uuid = (n: number) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`
const occurrences = (text: string, needle: string) => text.split(needle).length - 1
const classOf = (openTag: string) => (/\bclass="([^"]*)"/.exec(openTag)?.[1] ?? "").split(/\s+/).filter(Boolean)
const openTagAt = (html: string, at: number) => (at < 0 ? "" : /^<[^>]*>/.exec(html.slice(at))?.[0] ?? "")

/** The element that starts at `at` (an opening tag), to its balanced closing tag. */
function elementAt(html: string, at: number): string {
  if (at < 0) return ""
  const tag = /^<([a-z0-9]+)/i.exec(html.slice(at))?.[1]
  if (!tag) return ""
  const re = new RegExp(`<${tag}\\b|</${tag}>`, "gi")
  re.lastIndex = at
  let depth = 0
  for (let m = re.exec(html); m; m = re.exec(html)) {
    depth += m[0].startsWith("</") ? -1 : 1
    if (depth === 0) return html.slice(at, m.index + m[0].length)
  }
  return html.slice(at)
}
/** The direct child elements of an element (its opening tag stripped). */
function childrenOf(el: string): string[] {
  const open = openTagAt(el, 0)
  const out: string[] = []
  let pos = open.length
  const end = el.length - (/<\/[a-z0-9]+>$/i.exec(el)?.[0].length ?? 0)
  while (pos < end) {
    const next = el.indexOf("<", pos)
    if (next < 0 || next >= end) break
    if (el.startsWith("<!--", next)) { pos = el.indexOf("-->", next) + 3; continue }
    const child = elementAt(el, next)
    if (!child) break
    out.push(child)
    pos = next + child.length
  }
  return out
}
function consentBlock(html: string): string {
  const attr = html.indexOf("data-consent-component=")
  return attr < 0 ? "" : elementAt(html, html.lastIndexOf("<", attr))
}

/** The classes of every element still open at `at` — its ancestors, outermost first — read from rendered markup. */
function ancestorClasses(html: string, at: number): string[] {
  const open: string[] = []
  for (const m of html.slice(0, at).matchAll(/<(\/?)([a-z][a-z0-9]*)\b([^>]*?)(\/?)>/g)) {
    // HTML's void elements have no closing tag; an SVG child is closed (or self-closed, m[4]) like any other element.
    if (/^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/.test(m[2]) || m[4]) continue
    if (m[1]) open.pop(); else open.push(/class="([^"]*)"/.exec(m[3])?.[1] ?? "")
  }
  return open
}
/** A column narrower than its grid: a span of one or two, or the third column's start, at any breakpoint. */
const NARROW = /(?:^|\s)(?:sm|md|lg|xl):col-span-[12](?:\s|$)|(?:^|\s)(?:sm|md|lg|xl):col-start-3(?:\s|$)/
/** A multi-column grid from some breakpoint up. */
const MULTI = /(?:^|\s)(?:sm|md|lg|xl):grid-cols-([2-9])(?:\s|$)/
/** The largest pixel height an arbitrary `h-[Npx]` class gives at `bp` (or unprefixed when bp is ""). */
const heightAt = (cls: string[], bp: "" | "lg") => {
  const hit = cls.map((c) => (bp ? new RegExp(`^${bp}:h-\\[(\\d+)px\\]$`) : /^h-\[(\d+)px\]$/).exec(c)).find(Boolean)
  return hit ? Number(hit[1]) : null
}

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__XF.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`root: ${ROOT}`)
  const CC = await load("lib/kernel/compliance/consent-component.ts")
  const COUNSEL = String(CC.CONSENT_RULE_LABEL ?? "")
  const HELD = String(CC.CONSENT_WORDING_HELD_LABEL ?? "")
  // Held is the STORE's word, read the way the component reads it — never pinned (a pin would go red the day counsel approves).
  const wordsHeld = typeof CC.consentWordingEntry === "function" && CC.consentWordingEntry("c15_form_consent")?.status !== "live_predates_store"
  const LABEL_TEXT = `${COUNSEL}${wordsHeld ? ` — ${HELD}` : ""}`
  const labelOf = (html: string) => visible(/<p\b[^>]*data-consent-rule="[^"]*"[^>]*>[\s\S]*?<\/p>/.exec(html)?.[0] ?? "")
  // RULE MOVED BY THE OWNER (2026-12-30 clear the counsel wording): WAS "COUNSEL REVIEW REQUIRED" · "DRAFT — HELD FOR OWNER /
  // COUNSEL APPROVAL" (G159-14). The owner's label now names the rule and its citation; the held suffix names who approves.
  check("POSITIVE CONTROL: the owner's two label strings are the contract's exports (the rule with its citation · the held suffix), and neither names counsel",
    COUNSEL === "Prior express written consent for marketing calls and texts (47 CFR 64.1200(a)(2), (f)(9))" && HELD === "DRAFT — HELD UNTIL VIPAgents.ai APPROVES THIS VERSION" && !/counsel/i.test(`${COUNSEL} ${HELD}`), { COUNSEL, HELD })
  check("CONTROL (moved rule): labelOf still reads the label element, and the comparison refuses the retired counsel words and a held suffix on an approved version",
    labelOf(`<p class="font-medium text-foreground" data-consent-rule="v">COUNSEL REVIEW REQUIRED</p>`) === "COUNSEL REVIEW REQUIRED" && "COUNSEL REVIEW REQUIRED" !== LABEL_TEXT
    && labelOf(`<p class="font-medium text-foreground" data-consent-rule="v">${COUNSEL} — ${HELD}</p>`) !== COUNSEL)

  // ═══ XF1 · XF2 — the agent page and its form ═══
  section("XF1 · the agent page: one column of blocks, the listings across the page, a way to the form")
  const agentTables = () => ({
    agents: [{ id: "a1", public_slug: "jordan-reyes", user_id: "u1", brokerage_id: "b1", license_number: "SL3401", license_state: "FL", photo_url: null, bio: null, specializations: null, years_experience: 9, phone_mobile: "(850) 555-0188", phone_office: null, total_sales_lifetime: null, listings_active: 2 }],
    users: [{ id: "u1", first_name: "Jordan", last_name: "Reyes", email: "jordan@larkhaven.example", phone: null }],
    brokerages: [{ id: "b1", name: "Larkhaven Realty", phone: "(850) 555-0142", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, primary_color: "#1d4ed8", slug: "larkhaven", widget_enabled: true, status: "active", deleted_at: null }],
    listings: [
      { id: uuid(6), agent_id: "a1", address: "214 Heron Bay Drive", city: "Port Wren", state: "FL", list_price: 425000, bedrooms: 3, bathrooms: 2, sqft: 1850, status: "active", deleted_at: null, primary_photo_url: null },
      { id: uuid(7), agent_id: "a1", address: "9 Osprey Lane", city: "Port Wren", state: "FL", list_price: 389000, bedrooms: 2, bathrooms: 2, sqft: 1320, status: "active", deleted_at: null, primary_photo_url: null },
    ],
    agent_reviews: [],
  })
  const P = await load("app/p/[agentSlug]/page.tsx")
  G.__XF.db = fakeDb(agentTables())
  const agEl = fn(P, "default") ? await quiet(() => P.default({ params: Promise.resolve({ agentSlug: "jordan-reyes" }) })) : null
  const ag = (agEl && !threw(agEl) ? render(agEl) : `NOT RENDERED ${P?.__err ?? threw(agEl) ?? ""}`)
  const agText = visible(ag)
  G.__XF.db = fakeDb({ ...agentTables(), brokerages: agentTables().brokerages.map((b) => ({ ...b, logo_url: null })) })
  const bareEl = fn(P, "default") ? await quiet(() => P.default({ params: Promise.resolve({ agentSlug: "jordan-reyes" }) })) : null
  const bareAg = visible(bareEl && !threw(bareEl) ? render(bareEl) : "")
  G.__XF.db = fakeDb(agentTables())
  check("OI-W160-13 control — the same agent page with no logo on file is held", /This page is on hold/.test(bareAg) && !bareAg.includes("9 Osprey Lane"))
  check("XF1 POSITIVE CONTROL: the real /p page renders the agent, both listings and the form (no bio, stats or reviews stored — the fixture's agent)",
    agText.includes("Jordan Reyes") && agText.includes("9 Osprey Lane") && ag.includes('id="contact"') && agText.includes("Get in touch with Jordan"), agText.slice(0, 200))
  const contactAt = ag.indexOf('id="contact"')
  const mainTag = /<main\b[^>]*>/.exec(ag)?.[0] ?? ""
  const formCols = contactAt < 0 ? ["NO FORM"] : ancestorClasses(ag, contactAt).filter((c) => NARROW.test(c) || MULTI.test(c))
  check("XF1 POSITIVE CONTROL: the side-column finders flag the base layout's narrow third, its two-thirds column and its three-column grid, and pass a stacked body",
    NARROW.test("space-y-4 md:col-start-3 md:row-start-1") && NARROW.test("md:col-span-2 md:col-start-1 md:row-start-1 space-y-6") && MULTI.test("max-w-5xl mx-auto px-6 py-8 grid grid-cols-1 md:grid-cols-3 gap-6")
      && !NARROW.test("max-w-5xl mx-auto px-6 py-8 space-y-6") && !MULTI.test("max-w-5xl mx-auto px-6 py-8 space-y-6") && !NARROW.test("lg:col-span-3"))
  check("XF1 NEGATIVE (red at base: the form in a two-thirds column beside a listings column that ended ~730 px above it at 1440 — a blank right third) — nothing stands beside the form: no column class and no multi-column grid among its ancestors",
    formCols.length === 0 && !MULTI.test(classOf(mainTag).join(" ")), { formCols, main: mainTag })
  const aside = elementAt(ag, ag.indexOf("<aside"))
  const asideTag = openTagAt(aside, 0)
  const tilesTag = /<div\b[^>]*class="[^"]*\bgrid\b[^"]*"[^>]*>\s*<a\b[^>]*data-home-card/.exec(aside)?.[0] ?? ""
  const tileCols = classOf(tilesTag)
  check("XF1 NEGATIVE (red at base: the listings one across in the narrow third from md) — the listings band spans the page and its homes go two across from sm, never back to one",
    !!aside && !NARROW.test(classOf(asideTag).join(" ")) && tileCols.includes("sm:grid-cols-2") && !tileCols.some((c) => /^(?:md|lg|xl):grid-cols-1$/.test(c)) && aside.includes("9 Osprey Lane") && visible(aside).includes("Brokerage"),
    { aside: asideTag, tiles: tileCols })
  check("XF1 POSITIVE CONTROL (source order unchanged): the listings come before the form, on a phone and to a screen reader", ag.indexOf("<aside") >= 0 && ag.indexOf("</aside>") < contactAt)
  const heroAt = ag.indexOf("<h1"), heroEnd = ag.indexOf("</section>", heroAt)
  const hero = heroAt >= 0 && heroEnd > heroAt ? ag.slice(heroAt, heroEnd) : ""
  const toForm = [...hero.matchAll(/<a\b[^>]*href="#contact"[^>]*>(?:(?!<\/a>)[\s\S])*<\/a>/g)].map((m) => m[0])
  const filledIn = (html: string) => [...html.matchAll(/<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/g)].filter((m) => /style="[^"]*background-color:#1d4ed8/i.test(m[2]) || /class="(?:[^"]*\s)?bg-primary(?=[\s"])/.test(m[2])).map((m) => visible(m[3])).filter(Boolean)
  check("XF1 NEGATIVE (red at base: the header offered no way to the form — at 390 it is the page's last block, below every listing) — the header links to the form by the agent's name",
    toForm.length === 1 && /Send Jordan a message/.test(visible(toForm[0])), toForm)
  check("XF1 NEGATIVE (red at base: no such link) — one filled action stays: the link to the form is an outline; the header's one filled action is still the first direct contact",
    toForm.length === 1 && !/background-color|\bbg-primary\b/.test(openTagAt(toForm[0], 0)) && /\bborder\b/.test(openTagAt(toForm[0], 0)) && JSON.stringify(filledIn(hero)) === JSON.stringify(["Call Jordan"]), { filled: filledIn(hero) })
  const clearAt = ag.indexOf("data-launcher-clearance")
  const clearGround = clearAt < 0 ? [] : ancestorClasses(ag, clearAt)
  const footerAt = ag.indexOf("<footer")
  check("XF1 POSITIVE CONTROL: the launcher renders its clearance after the footer (the fixture's brokerage has the widget on)", clearAt > 0 && footerAt > 0 && clearAt > footerAt, { clearAt, footerAt })
  check("XF1 NEGATIVE (red at base: the clearance sat on the page's grey under the white footer — a ~96 px grey band holding only the bubble) — the footer and the clearance share one white ground",
    clearGround.length > 0 && /(?:^|\s)bg-white(?:\s|$)/.test(clearGround[clearGround.length - 1]) && ancestorClasses(ag, footerAt).length === clearGround.length && ancestorClasses(ag, footerAt).join("|") === clearGround.join("|"),
    { clearGround: clearGround.slice(-2), footerGround: ancestorClasses(ag, footerAt).slice(-2) })

  section("XF2 · the agent's form")
  const FORM = await load("app/p/[agentSlug]/profile-lead-capture-form.tsx")
  const form = fn(FORM, "ProfileLeadCaptureForm") ? render(h(FORM.ProfileLeadCaptureForm, { agentId: "a1", agentUserId: "u1", brokerageId: "b1", agentName: "Jordan Reyes", brand: "#1d4ed8", consentBrandName: "Larkhaven Realty" })) : `NOT RENDERED ${FORM?.__err ?? ""}`
  const serverRule = code("app/actions/agent-public-profile.ts")
  check("XF2 POSITIVE CONTROL (the code that decides it): captureProfileLead refuses only when BOTH the email and the phone are blank",
    /if\s*\(\s*!input\.email\s*&&\s*!input\.phone\s*\)\s*\{\s*return\s*\{\s*success:\s*false,\s*error:\s*"Email or phone required"/.test(serverRule))
  const inputTag = (id: string) => new RegExp(`<(?:input|textarea)\\b[^>]*\\bid="${id}"[^>]*>`).exec(form)?.[0] ?? ""
  const hintId = /aria-describedby="([^"]+)"/.exec(inputTag("profile-email"))?.[1] ?? ""
  const hint = hintId ? visible(/<[a-z]+\b[^>]*>[\s\S]*?<\//.exec(form.slice(form.lastIndexOf("<", form.indexOf(`id="${hintId}"`))))?.[0] ?? "") : ""
  check("XF2 NEGATIVE (red at base: \"Phone\" carried nothing — the visitor could not tell whether it was needed) — one line above both says an email OR a phone number is enough, and both fields are described by it",
    !!hintId && /an email or a phone number/i.test(hint) && /one is enough/i.test(hint) && inputTag("profile-phone").includes(`aria-describedby="${hintId}"`) && !/\brequired=""/.test(inputTag("profile-email")) && !/\brequired=""/.test(inputTag("profile-phone")),
    { hintId, hint, phone: inputTag("profile-phone").slice(0, 160) })
  check("XF2 NEGATIVE (red at base: a one-line input cut a question off) — the message is a textarea of several rows", /^<textarea\b/.test(inputTag("profile-msg")) && /\brows="[3-9]"/.test(inputTag("profile-msg")), inputTag("profile-msg").slice(0, 160))
  const fieldsTag = /<div\b[^>]*data-profile-form-fields[^>]*>/.exec(form)?.[0] ?? ""
  check("XF2 NEGATIVE (red at base: one field per row the page's whole width) — the fields go two across from md, then the situation questions, the consent and the button",
    classOf(fieldsTag).includes("md:grid-cols-2") && form.indexOf("data-profile-form-fields") < form.indexOf("data-situation-fields") && form.indexOf("data-situation-fields") < form.indexOf("data-consent-component") && form.indexOf("data-consent-component") < form.lastIndexOf(">Send Message</button>"),
    fieldsTag)
  const STALE = /consent box/i
  const formCode = code("app/p/[agentSlug]/profile-lead-capture-form.tsx")
  const errLines = [...blankComments(formCode).matchAll(/setError\(\s*"([^"]*)"\s*\)/g)].map((m) => m[1])
  check("XF2 POSITIVE CONTROL: the stale-error finder flags the base sentence", STALE.test("Name, contact info, and the first consent box are required"))
  check("XF2 NEGATIVE (red at base: \"…and the first consent box are required\" — there is no required box since c15:2026-12-07; the service notice is not a box) — the form's own error names no consent box, and asks for what the server asks for",
    errLines.length > 0 && !errLines.some((l) => STALE.test(l)) && errLines.some((l) => /name and an email or a phone number/i.test(l)), errLines)
  const consentRoot = (html: string) => classOf(/<div\b[^>]*data-consent-component="[^"]*"[^>]*>/.exec(html)?.[0] ?? /<div\b[^>]*class="[^"]*"[^>]*data-consent-component[^>]*>/.exec(html)?.[0] ?? "")
  const agentConsent = consentRoot(form)
  // PIN MOVED (wave 159 round QZ, lane YB): WAS 12 px on a phone and 14 px from sm (the compact widget size). Screen pass 10
  // still read the words as small grey type, so these pages drop `compact`: 14 px at every width, never smaller.
  check("XF2 NEGATIVE (red at base: the legal words 12 px at every width on a page that has the room) — the consent words are 14 px at every width",
    agentConsent.includes("text-sm") && agentConsent.includes("leading-relaxed") && !agentConsent.includes("text-xs"), agentConsent)
  check("XF2 POSITIVE CONTROL (OWNER; words moved 2026-12-30): the form shows the owner's label, the same words, leading the consent", labelOf(form) === LABEL_TEXT && form.indexOf("data-consent-rule") < form.indexOf("data-consent-service-notice"), labelOf(form))

  // ═══ XF3 — the listing page ═══
  section("XF3 · the listing page: the requests under the details, the similar homes a row of their own")
  const LP = await load("app/listings/[listingId]/page.tsx")
  const LID = uuid(9)
  const base: Row = { id: LID, address: "342 Lantern Point Road", city: "Port Wren", state: "FL", zip: "34203", list_price: 758000, bedrooms: 3, bathrooms: 3, sqft: 2940, description: "Light-filled coastal home.", property_type: "single_family", year_built: 2010, mls_number: "PW2401038", status: "active", agent_id: "a1", brokerage_id: "b1", created_at: "2026-11-01T00:00:00Z", go_live_date: null, deleted_at: null }
  const sim = (n: number) => ({ id: uuid(n), address: `${n} Tidewater Drive`, city: "Port Wren", state: "FL", zip: "34203", list_price: 450500, bedrooms: 4, bathrooms: 2, sqft: 1890, photo_url: null })
  const listingPage = async (similar: Row[]) => {
    G.__XF.similar = similar
    G.__XF.db = fakeDb({ listings: [{ ...base }], listing_media: [], agents: [{ id: "a1", brokerage_id: "b1", user_id: "u1", profile_image_url: null }],
      users: [{ id: "u1", first_name: "Darius", last_name: "Kemp", email: "darius@larkhaven.example", phone: null }], brokerages: [{ id: "b1", name: "Larkhaven Realty", phone: "(850) 555-0142", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, primary_color: "#1f4e5f" }] })
    const el = fn(LP, "default") ? await quiet(() => LP.default({ params: Promise.resolve({ listingId: LID }), searchParams: Promise.resolve({}) })) : null
    return (el && !threw(el) ? render(el) : `NOT RENDERED ${LP?.__err ?? threw(el) ?? ""}`).replace(/<script\b[\s\S]*?<\/script>/g, "")
  }
  const one = await listingPage([sim(2)]), two = await listingPage([sim(2), sim(3)])
  check("XF3 POSITIVE CONTROL: the real listing page renders the home, the agent card, the request card, the estimate and the similar homes (one and two)",
    [one, two].every((x) => visible(x).includes("342 Lantern Point Road") && /data-listing-agent-card/.test(x) && x.includes('id="schedule"') && /data-listing-estimate/.test(x) && /data-similar-listings/.test(x)), visible(one).slice(0, 200))
  const gridKids = (x: string) => childrenOf(elementAt(x, x.search(/<div\b[^>]*class="[^"]*\bgrid-cols-1 lg:grid-cols-3\b/))).map((k) => ({ cls: classOf(openTagAt(k, 0)), tag: openTagAt(k, 0) }))
  const kidWith = (x: string, attr: string) => gridKids(x).find((k) => k.tag.includes(attr))?.cls ?? []
  const rowOf = (cls: string[]) => Number(/^lg:row-start-(\d+)$/.exec(cls.find((c) => /^lg:row-start-\d+$/.test(c)) ?? "")?.[1] ?? NaN)
  const detailsCls = (x: string) => gridKids(x)[0]?.cls ?? []
  for (const [tag, x] of [["one similar home", one], ["two similar homes", two]] as const) {
    const band = kidWith(x, "data-listing-contact-band"), similar = kidWith(x, "data-similar-listings"), estimate = kidWith(x, "data-listing-estimate")
    check(`XF3 NEGATIVE (${tag}; red at base: the rail of similar homes stretched the details' row, so the band began ~210 px below "About" at 1440, under the first screen) — the band spans the grid on the row right under the details`,
      band.includes("lg:col-span-3") && rowOf(band) === rowOf(detailsCls(x)) + 1 && !detailsCls(x).some((c) => /^lg:row-span-/.test(c)), { band: band.filter((c) => c.startsWith("lg:")), details: detailsCls(x).filter((c) => c.startsWith("lg:")) })
    check(`XF3 NEGATIVE (${tag}; red at base: the similar homes in the third column) — they are the grid's last row, across its width, after the estimate`,
      similar.includes("lg:col-span-3") && !similar.includes("lg:col-start-3") && rowOf(similar) > rowOf(estimate) && rowOf(similar) === Math.max(...gridKids(x).map((k) => rowOf(k.cls))), { similar: similar.filter((c) => c.startsWith("lg:")), estimate: estimate.filter((c) => c.startsWith("lg:")) })
  }
  const gridTag = openTagAt(one, one.search(/<div\b[^>]*class="[^"]*\bgrid-cols-1 lg:grid-cols-3\b/))
  check("XF3 NEGATIVE (red at base: an arbitrary lg:grid-rows-[auto_1fr_auto_auto] whose 1fr row absorbed the rail's height) — the grid sizes its rows by their content", !!gridTag && !/grid-rows-\[/.test(gridTag), gridTag)
  const at = (re: RegExp) => one.search(re)
  const order = [at(/>Bedrooms</), at(/data-listing-agent-card/), at(/id="schedule"/), at(/representing a buyer/), at(/>Calculate</), at(/data-similar-listings/)]
  check("XF3 POSITIVE CONTROL (source order unchanged): details → agent → request → outside agent → estimate → similar homes", order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])), order)
  const heroCls = classOf(openTagAt(one, one.search(/<div\b[^>]*data-listing-hero-frame/)))
  const phoneH = heightAt(heroCls, ""), wideH = heightAt(heroCls, "lg")
  check("XF3 NEGATIVE (red at base: 260 px at lg — ~110 px of bare color above the title at 1440) — the no-photo cover is at most 220 px from lg (its top line and title need ~210), and a phone keeps ≥ 300 px",
    phoneH !== null && wideH !== null && phoneH >= 300 && wideH <= 220 && wideH < phoneH, heroCls)
  const officeLink = elementAt(one, one.lastIndexOf("<a", one.indexOf("data-listing-office-phone")))
  const officeLabel = /<span\b[^>]*>[^<]*Larkhaven Realty office<\/span>/.exec(officeLink)?.[0] ?? ""
  check("XF3 POSITIVE CONTROL: the agent card offers the office line, labelled as the office's (the agent has no number of their own)", /href="tel:\(850\) 555-0142"/.test(officeLink) && visible(officeLink).includes("Larkhaven Realty office"), visible(officeLink))
  check("XF3 NEGATIVE (red at base: \"(850) 555-0142 · Larkhaven Realty office\" wrapped, \"office\" alone on a line) — the label is the number's own second line, with no separator",
    !!officeLabel && !visible(officeLink).includes("·") && /\bflex-col\b/.test(officeLink.slice(officeLink.indexOf(">") + 1)), officeLink.slice(0, 400))
  const LAF = await load("app/components/calculators/LoanAssumptionsFields.tsx")
  const laf = fn(LAF, "LoanAssumptionsFields") ? render(h(LAF.LoanAssumptionsFields, { values: {}, set: () => {}, idPrefix: "xf" })) : `NOT RENDERED ${LAF?.__err ?? ""}`
  const lafInputs = [...laf.matchAll(/<input\b[^>]*>/g)].map((m) => classOf(m[0]))
  check("XF3 NEGATIVE (red at base: the card's hairline border and the browser's half-opacity hint — six faint outlines) — every calculator field wears the input's border and placeholder color",
    lafInputs.length >= 5 && lafInputs.every((c) => c.includes("border-input") && c.includes("placeholder:text-muted-foreground")), lafInputs[0])
  const forms: Array<[string, string, Row]> = [
    ["app/listings/[listingId]/public-showing-form.tsx", "PublicShowingForm", { listingId: LID, sessionToken: "t" }],
    ["app/listings/[listingId]/public-info-form.tsx", "PublicInfoForm", { listingId: LID }],
  ]
  for (const [file, name, props] of forms) {
    const M = await load(file)
    const html = fn(M, name) ? render(h(M[name], props)) : `NOT RENDERED ${M?.__err ?? ""}`
    const root = consentRoot(html)
    // PIN MOVED (lane YB): as XF2 — 14 px at every width now.
    check(`XF3 NEGATIVE (${name}; red at base: 12 px until lg — 1024 px) — the consent words are 14 px, as on the agent page`, root.includes("text-sm") && !root.includes("text-xs") && !root.includes("lg:text-sm"), root.filter((c) => /text-/.test(c)))
    check(`XF3 POSITIVE CONTROL (${name}; OWNER, unchanged): the owner's label leads the consent words`, labelOf(html) === LABEL_TEXT, labelOf(html))
    if (name === "PublicShowingForm") {
      const fs = /<fieldset\b[^>]*>\s*<legend\b[^>]*>\s*Are you currently working/.exec(html)?.[0] ?? ""
      const fsCls = classOf(openTagAt(fs, 0))
      check("XF3 NEGATIVE (red at base: 6 px between 44 px rows — loose at 390) — the representation rows stand together on a phone (each is already a 44 px target)",
        !!fs && fsCls.includes("space-y-0") && fsCls.includes("sm:space-y-1.5") && (html.match(/name="representation"/g) ?? []).length === 3, fsCls)
    }
  }

  // ═══ XF4 — the consent component ═══
  section("XF4 · the consent component: one box less on a phone, the words untouched")
  const CB = await load("app/components/forms/ConsentBoxes.tsx")
  const cb = fn(CB, "ConsentBoxes") ? render(h(CB.ConsentBoxes, { door: "web_form", brandName: "Larkhaven Realty", value: CC.EMPTY_CONSENT_VALUE, onChange: () => {} })) : `NOT RENDERED ${CB?.__err ?? ""}`
  const fsTag = /<fieldset\b[^>]*data-consent-two-box[^>]*>/.exec(cb)?.[0] ?? ""
  const fsCls = classOf(fsTag)
  const BARE_OUTLINE = (c: string[]) => c.some((x) => x === "border" || /^border-(?!0$)[a-z]/.test(x) || /^p-[1-9]/.test(x) || x === "rounded-md")
  check("XF4 POSITIVE CONTROL: the outline finder flags the base fieldset's classes and passes ones drawn only from sm",
    BARE_OUTLINE(["space-y-1", "rounded-md", "border", "border-border", "p-2"]) && !BARE_OUTLINE(["space-y-1", "sm:rounded-md", "sm:border", "sm:border-border", "sm:p-2"]))
  check("XF4 NEGATIVE (red at base: a third outline at 390 inside the lead form's card and panel, the legend astride it) — below sm the choices carry no outline; from sm the outline is as it was",
    !!fsTag && !BARE_OUTLINE(fsCls) && ["sm:border", "sm:border-border", "sm:p-2", "sm:rounded-md"].every((c) => fsCls.includes(c)), fsCls)
  const w = typeof CC.consentComponentWording === "function" ? CC.consentComponentWording({ door: "web_form", brandName: "Larkhaven Realty" }) : null
  const cbText = visible(cb)
  const seq = w ? [w.serviceDelivery, w.marketingLead, w.boxA, w.footer].filter((s: unknown): s is string => typeof s === "string" && s.length > 0).map((s) => s.replace(/\s+/g, " ").trim()) : []
  let pos = -1
  const inOrder = seq.length >= 3 && seq.every((s) => { const i = cbText.indexOf(s, pos + 1); if (i <= pos) return false; pos = i; return true })
  check("XF4 POSITIVE CONTROL (OWNER, unchanged): the label, then the contract's words in the contract's order, the legend inside the fieldset, the links — nothing collapsed or hidden",
    labelOf(cb) === LABEL_TEXT && inOrder && /<fieldset\b[^>]*data-consent-two-box[^>]*>\s*<legend\b/.test(cb) && /data-privacy-notice-link=/.test(cb) && /data-terms-link=/.test(cb) && !/<details\b|\bhidden\b|sr-only/.test(cb.slice(cb.indexOf("data-consent-component"))),
    { label: labelOf(cb), inOrder })

  // ═══ XF5 — the lead form ═══
  section("XF5 · the lead form: the button's words, and room for the words on a phone")
  const FR = await load("app/forms/[slug]/FormRenderer.tsx")
  const lead = fn(FR, "default") ? render(h(FR.default, { form: { id: "f1", slug: "larkhaven-ask", fields: [{ key: "name", label: "Full name", type: "text", required: true }, { key: "email", label: "Email", type: "email", required: true }, { key: "message", label: "How can we help?", type: "textarea" }], tcpa_disclosure_text: null, thank_you_message: null, redirect_url: null }, consentBrandName: "Larkhaven Realty" })) : `NOT RENDERED ${FR?.__err ?? ""}`
  const submit = /<button\b[^>]*type="submit"[^>]*>([\s\S]*?)<\/button>/.exec(lead)
  const noun = String(CC.CONSENT_DOOR_SERVICE?.web_form ?? "")
  check("XF5 POSITIVE CONTROL: the lead form renders its fields, the owner's label and a submit button; the web_form consent names what it sends (CONSENT_DOOR_SERVICE.web_form)",
    !!submit && lead.includes('id="email"') && labelOf(lead) === LABEL_TEXT && /^my [a-z]+$/.test(noun), { noun, submit: submit?.[1]?.slice(0, 80) })
  check(`XF5 NEGATIVE (red at base: "Submit" — the mechanism, not the act) — the button says what it sends, in the consent's own words: "Send ${noun}"`,
    !!submit && visible(submit[1]) === `Send ${noun}` && lead.indexOf("data-consent-rule") < (submit.index ?? -1), submit ? visible(submit[1]) : null)
  const leadRoot = consentRoot(lead)
  check("XF5 NEGATIVE (red at base: a bordered, padded, tinted panel inside the card at every width — the middle of three boxes at 390) — the panel is drawn from sm only",
    leadRoot.length > 0 && !leadRoot.some((c) => c === "border" || c === "p-4" || c === "bg-muted/40" || c === "rounded-md") && ["sm:border", "sm:p-4", "sm:bg-muted/40"].every((c) => leadRoot.includes(c)), leadRoot)
  const cardCls = classOf(/<form\b[^>]*>/.exec(lead)?.[0] ?? "")
  const pageMain = /<main\s+className="([^"]*)"/.exec(code("app/forms/[slug]/page.tsx"))?.[1]?.split(/\s+/) ?? []
  check("XF5 NEGATIVE (red at base: p-6 card in a p-6 page — 48 px of padding a side at 390) — the card and the page pad p-4 on a phone and p-6 from sm",
    cardCls.includes("p-4") && cardCls.includes("sm:p-6") && !cardCls.includes("p-6") && pageMain.includes("p-4") && pageMain.includes("sm:p-6") && !pageMain.includes("p-6"), { cardCls, pageMain })

  // ═══ XF6 — the kiosk ═══
  section("XF6 · the open-house kiosk")
  const OH = await load("app/actions/seller-open-house.ts")
  const KIOSK = await load("app/open-house/[eventId]/signin/sign-in-kiosk.tsx")
  const E1 = uuid(3), L1 = uuid(1)
  const kiosk = async (brokerageColor: string | null, settingsColor: string | null) => {
    G.__XF.db = fakeDb({
      open_house_events: [{ id: E1, event_date: "2099-06-18", start_time: "13:00:00", end_time: "15:00:00", timezone: "America/New_York", status: "scheduled", brokerage_id: "b1", agent_id: "a1", event_type: "public", listing_id: L1,
        listings: { id: L1, address: "214 Heron Bay Drive", city: "Port Wren", state: "FL", status: "active", deleted_at: null, brokerages: { name: "Larkhaven Realty", primary_color: brokerageColor } } }],
      agents: [{ id: "a1", user_id: "u1", photo_url: null }],
      users: [{ id: "u1", first_name: "Darius", last_name: "Kemp" }],
      global_settings: settingsColor ? [{ brokerage_id: "b1", app_name: null, app_logo_url: null, primary_color: settingsColor }] : [],
    })
    const ev = fn(OH, "getOpenHouseEventPublic") ? await quiet(() => OH.getOpenHouseEventPublic(E1)) : null
    const html = ev && !threw(ev) && fn(KIOSK, "SignInKiosk") ? render(h(KIOSK.SignInKiosk, { event: ev })) : `NOT RENDERED ${OH?.__err ?? KIOSK?.__err ?? threw(ev) ?? "no event"}`
    return { ev: ev as any, html, header: /<header\b[^>]*>/.exec(html)?.[0] ?? "" }
  }
  const teal = await kiosk("#1F4E5F", null), both = await kiosk("#1F4E5F", "#7c3aed"), settingsOnly = await kiosk(null, "#7c3aed"), light = await kiosk("#F5D76E", null)
  check("XF6 POSITIVE CONTROL: the kiosk renders from the real loader (getOpenHouseEventPublic → SignInKiosk): the home, Sign In, the owner's label",
    visible(teal.html).includes("214 Heron Bay Drive") && />Sign In</.test(teal.html) && labelOf(teal.html) === LABEL_TEXT, visible(teal.html).slice(0, 200))
  check("XF6 POSITIVE CONTROL (the fallback stands): with no brokerage color the settings color still paints the header", /background-color:#7c3aed/i.test(settingsOnly.header), settingsOnly.header)
  check("XF6 NEGATIVE (red at base: only global_settings was read — the brokerage's teal, which its listing page and agent page wear, got the kiosk's fixed blue) — the brokerage's own color paints the header",
    /background-color:#1F4E5F/i.test(teal.header) && !/#2563eb/i.test(teal.html), teal.header)
  check("XF6 NEGATIVE (red at base: global_settings over the brokerage) — with both set, the cascade's order: the brokerage's color (lib/branding/resolve-brand-context.ts)", /background-color:#1F4E5F/i.test(both.header), both.header)
  check("XF6 NEGATIVE (red at base: white text on any brand) — the header's text is the brand color's readable pair: white on the dark teal, near-black on a light gold",
    /(?:^|[;"])color:#FFFFFF/i.test(/style="([^"]*)"/.exec(teal.header)?.[1] ?? "") && /(?:^|[;"])color:#0F172A/i.test(/style="([^"]*)"/.exec(light.header)?.[1] ?? "") && !/\btext-white\b/.test(light.header),
    { teal: teal.header, light: light.header })
  const headerEl = elementAt(teal.html, teal.html.indexOf("<header"))
  check("XF6 POSITIVE CONTROL: the icon finder sees a lucide person icon", /\blucide-user\b/.test(`<svg class="lucide lucide-user h-4 w-4 text-white">`))
  check("XF6 NEGATIVE (red at base: a blank person icon for an agent with no photo) — the header shows the agent's initials (DK) beside the name, no person icon",
    /data-kiosk-agent-initials/.test(headerEl) && /<span\b[^>]*>DK<\/span>/.test(headerEl) && !/\blucide-user\b/.test(headerEl) && visible(headerEl).includes("Darius Kemp"), headerEl.slice(-500))
  const reach = elementAt(teal.html, teal.html.search(/<div\b[^>]*data-kiosk-reach-row/))
  check("XF6 NEGATIVE (red at base: email and phone each a full row) — they stand side by side from sm, like the name row",
    classOf(openTagAt(reach, 0)).includes("sm:grid-cols-2") && /id="email"/.test(reach) && /id="phone"/.test(reach), openTagAt(reach, 0))
  const submitCode = blankStrings(blankComments(code("app/open-house/[eventId]/signin/sign-in-kiosk.tsx")))
  const guardLine = /if\s*\(\s*!firstName\.trim\(\)[^)]*?\)\s*\{|if\s*\(\s*!firstName\.trim\(\)[\s\S]*?\{/.exec(submitCode)?.[0] ?? ""
  check("XF6 POSITIVE CONTROL (the code that decides it): the sign-in's required check names the names, the email and the agent question — never the phone", !!guardLine && !/phone/.test(guardLine) && /email/.test(guardLine), guardLine)
  check("XF6 NEGATIVE (red at base: \"Phone\" beside starred fields) — the phone is marked optional", /<label\b[^>]*for="phone"[^>]*>Phone \(optional\)<\/label>/.test(teal.html), /<label\b[^>]*for="phone"[^>]*>[^<]*<\/label>/.exec(teal.html)?.[0])
  const kmain = classOf(/<main\b[^>]*>/.exec(teal.html)?.[0] ?? "")
  check("XF6 NEGATIVE (red at base: a 576 px column at 1440 — the consent taller than the screen above Sign In) — the column widens at lg; a tablet keeps 576 px",
    kmain.includes("max-w-xl") && kmain.some((c) => /^lg:max-w-(?:2xl|3xl|4xl)$/.test(c)), kmain)
  const signIn = teal.html.search(/<button\b[^>]*>Sign In<\/button>/)
  check("XF6 POSITIVE CONTROL (OWNER, unchanged): the consent words and the legal links stand between the label and Sign In — nothing moved past the button",
    signIn > 0 && teal.html.indexOf("data-consent-rule") < teal.html.indexOf("data-consent-two-box") && teal.html.indexOf("data-terms-link") < signIn)

  // ═══ XF7 ═══
  section("XF7 · this guard runs in the chain")
  const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return {} } })() as { scripts?: Record<string, string> }
  const steps = (c: string) => c.split("&&").map((s) => s.trim().replace(/^npm run (?:-s )?/, ""))
  const once = (c: string) => steps(c).filter((x) => x === "test:wave159-xf").length === 1
  check("XF7 POSITIVE CONTROL: the rule refuses a missing or doubled step and accepts one", !once("npm run test:wave159-vf") && !once("npm run test:wave159-xf && npm run test:wave159-xf") && once("npm run test:wave159-vf && npm run test:wave159-xf"))
  check("XF7 NEGATIVE (red at base) — test:wave159-xf runs this file, and the chain runs it exactly once", /tsx scripts\/wave159-xf-guard\.ts/.test(pkg.scripts?.["test:wave159-xf"] ?? "") && once(pkg.scripts?.guard ?? ""))

  console.log(`\nWAVE159-XF: ${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => { console.error(e); console.log(`\nWAVE159-XF: ${passed} passed, ${failed + 1} failed`); process.exit(1) })
