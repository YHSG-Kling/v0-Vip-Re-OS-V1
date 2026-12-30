#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
/**
 * WAVE 159 ROUND QZ — LANE WB: the public agent and listing pages (screen pass 9; findings scores-p8/score-U3.md).
 *
 *   WB1  the agent page opens with the brokerage's bar — its mark and name, linking to its own website (tenantWebsitePath);
 *        no link when the brokerage has no slug or is archived / deleted (that address does not serve its site)
 *   WB2  the agent page's header has ONE filled action: the first way to reach the agent directly (Call when a number is on
 *        file, else Email); the home-value link stays an outline; the form's "Send Message" is the only other filled control
 *   WB3  with no bio stored (agents.bio) the header says where the agent works and whom they help — built ONLY from stored facts
 *        (the brokerage, the agent's own active office, the agent's specializations); with a bio, the About card as before
 *   WB4  the agent form's selects wear the text fields' border (border-input), not the fainter card border
 *   WB5  the consent block's two legal links are 44 px tap targets and its words are not the muted grey (STYLING ONLY: the words,
 *        boxes, label and data-consent-* attributes are the owner's — wave159-vd VD6 and the consent guards hold them)
 *   WB6  the listing page: the hero's title, price and top line sit on the page's column edges; the cover with no photo is
 *        shorter from lg than on a phone; the requests band spans the column; the two request forms lay their fields out in two columns at lg (PIN MOVED, lane WJ)
 *   WB7  the listing page on a phone reads THIS home first — details, agent, request, outside agent, then similar homes — and
 *        every block of the grid is placed at lg, so the wide layout does not depend on source order
 *   WB8  "Calculate" is an outline (the showing request is the page's filled action); the Sq Ft tile is not a bare square;
 *        the footer's disclaimer is not the faint grey
 *   WB9  the calculator's intro says what is true for THIS home: the page reads the stored facts through the SAME door the
 *        card's "Calculate" uses for a visitor (lookupPublicPropertyFacts with STORED_FACTS_ONLY — no provider, no spend), the
 *        intro names what is on file and what is not, and the tax-rate field is not asked for when a bill is on file (the
 *        server's rule: app/actions/calculators.ts calculatePropertyPayment → buyerPaymentFor, a bill REPLACES the rate)
 *   WB10 the guard chain runs this guard exactly once
 *
 * Run:  npx tsx scripts/wave159-wb-guard.ts
 * Every NEGATIVE was red at f555f443b; every POSITIVE CONTROL held there.
 */
process.env.TZ = "America/New_York"
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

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
G.__WB = { React: null as any, pathname: "/", db: fakeDb({}), similar: [] as Row[], stored: STORED, railCalls: [] as Array<{ req: any; deps: any }>, rail: async () => ({ found: false, facts: null, rungsTried: [], skipped: [] }) }
const S = "globalThis.__WB"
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
for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "RESEND_API_KEY", "STRIPE_SECRET_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "AI_GATEWAY_API_KEY", "SUPABASE_SERVICE_ROLE_KEY", "RENTCAST_API_KEY"]) delete process.env[k]
G.fetch = async () => { throw new Error("no network in the WB guard") }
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

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__WB.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  const page = async (mod: any, props: any) => {
    const el = fn(mod, "default") ? await quiet(() => mod.default(props)) : null
    const html = el && !threw(el) ? render(el) : `NOT RENDERED ${mod?.__err ?? threw(el) ?? ""}`
    return { html, text: visible(html) }
  }
  const BRAND = "#1f4e5f"
  const BROKERAGE = "Larkhaven Realty Group"
  const brokerage = (more: Row = {}) => ({ id: "b1", name: BROKERAGE, phone: "(555) 010-2200", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, primary_color: BRAND, slug: "larkhaven", widget_enabled: true, status: "active", deleted_at: null, ...more })
  const locations = [
    { id: "loc-harbor", brokerage_id: "b1", name: "Harbor Office", city: "Port Wren", state: "FL", status: "active" },
    { id: "loc-closed", brokerage_id: "b1", name: "Bayside Office", city: "Gull Point", state: "FL", status: "inactive" },
    { id: "loc-rival", brokerage_id: "b2", name: "Rival Office", city: "Gulf Haven", state: "FL", status: "active" },
  ]
  const home = (n: number) => ({ id: uuid(n), agent_id: "a1", brokerage_id: "b1", address: `${n} Osprey Lane`, city: "Port Wren", state: "FL", list_price: 400000 + n, bedrooms: 3, bathrooms: 2, sqft: 1500, status: "active", deleted_at: null, primary_photo_url: null })
  const P = await load("app/p/[agentSlug]/page.tsx")
  const TC = await load("lib/kernel/tenant-creation.ts")
  const agentPage = async (o: { agent?: Row; user?: Row; brokerage?: Row | null; fail?: Fail } = {}) => {
    G.__WB.db = fakeDb({
      agents: [{ id: "a1", public_slug: "jordan-reyes", user_id: "u1", brokerage_id: "b1", license_number: "SL-000004", license_state: "FL", photo_url: null, bio: null, specializations: ["coastal homes", "first-time buyers"], years_experience: 4, phone_mobile: "(850) 555-0188", phone_office: null, total_sales_lifetime: null, location_id: "loc-harbor", ...(o.agent ?? {}) }],
      users: [{ id: "u1", first_name: "Jordan", last_name: "Reyes", email: "jordan@larkhaven.example", phone: null, ...(o.user ?? {}) }],
      brokerages: o.brokerage === null ? [] : [brokerage(o.brokerage ?? {})], locations, listings: [1, 2].map(home), agent_reviews: [],
    }, o.fail)
    return page(P, { params: Promise.resolve({ agentSlug: "jordan-reyes" }) })
  }
  const ag = await agentPage()
  const bareAgent = await agentPage({ brokerage: { logo_url: null } })
  check("OI-W160-13 control — the same agent page with no logo on file is held", /This page is on hold/.test(bareAgent.text) && !bareAgent.text.includes("Jordan Reyes"))
  /** The header: the element (a <section>, or the <header> it was at base) that holds the agent's name — not the brokerage bar
   *  above it, and not the listings / brokerage cards below it. */
  const heroOf = (html: string) => { const a = html.indexOf("<h1"); if (a < 0) return ""; const s = Math.max(html.lastIndexOf("<section", a), html.lastIndexOf("<header", a)); return s < 0 ? "" : elementAt(html, s) }

  // ═══ WB1 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("WB1 · the agent page: the brokerage's bar, and the way back to its website")
  const siteHref = fn(TC, "tenantWebsitePath") ? TC.tenantWebsitePath("larkhaven") : null
  const barOf = (html: string) => { const at = html.search(/<header\b[^>]*data-agent-brokerage-bar/); return at < 0 ? "" : elementAt(html, at) }
  const siteLinkOf = (bar: string) => (/<a\b[^>]*href="([^"]+)"[^>]*data-agent-brokerage-site/.exec(bar) ?? /<a\b[^>]*data-agent-brokerage-site[^>]*href="([^"]+)"/.exec(bar))?.[1] ?? null
  check("WB1 POSITIVE CONTROL: the real /p page renders the seeded agent, and the link finder reads a bar specimen's link",
    ag.text.includes("Jordan Reyes") && typeof siteHref === "string" && siteLinkOf(`<header data-agent-brokerage-bar=""><a href="${siteHref}" data-agent-brokerage-site="">x</a></header>`) === siteHref, { text: ag.text.slice(0, 160), siteHref })
  const bar = barOf(ag.html)
  check("WB1 NEGATIVE (red at base: the brand a small grey line under the name, no way back) — a bar above the agent's name names the brokerage and links to its website (tenantWebsitePath, the one spelling)",
    !!bar && ag.html.indexOf(bar) < ag.html.indexOf("<h1") && visible(bar).includes(BROKERAGE) && siteLinkOf(bar) === siteHref, { bar: bar.slice(0, 300), siteHref })
  check("WB1 NEGATIVE (red at base) — the bar carries the brokerage's mark and its color (the same sanitizer as the listing page)",
    /<img\b[^>]*src="https:\/\/cdn\.example\.test\/logo\.png"/.test(bar) /* RULE MOVED BY THE OWNER (OI-W160-13): a served page always has a logo, so the mark is the logo image, not the initials tile */ && new RegExp(`border-top-color:${BRAND}`, "i").test(openTagAt(bar, 0)), openTagAt(bar, 0))
  const archived = await agentPage({ brokerage: { status: "archived" } }), deleted = await agentPage({ brokerage: { deleted_at: "2026-12-01T00:00:00Z" } }), noSlug = await agentPage({ brokerage: { slug: null } })
  check("WB1 POSITIVE (fail closed): archived, deleted or slug-less — the bar still names the brokerage, with NO link to a site that is not served",
    [archived, deleted, noSlug].every((p) => visible(barOf(p.html)).includes(BROKERAGE) && siteLinkOf(barOf(p.html)) === null && !/href="\/site\//.test(p.html)),
    [archived, deleted, noSlug].map((p) => siteLinkOf(barOf(p.html))))

  // ═══ WB2 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("WB2 · the agent page's header: one filled action")
  /** Worded controls painted with a fill — the brand color inline, or the primary token. */
  const filled = (html: string) => [...html.matchAll(/<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/g)]
    .filter((m) => new RegExp(`style="[^"]*background-color:${BRAND}`, "i").test(m[2]) || /class="(?:[^"]*\s)?bg-primary(?=[\s"])/.test(m[2]))
    .map((m) => visible(m[3])).filter((t) => t.length > 0)
  check("WB2 POSITIVE CONTROL: the counter counts the filled controls of a specimen (inline brand, the primary token) and skips an outline",
    JSON.stringify(filled(`<a style="background-color:${BRAND}" href="tel:1">Call Jordan</a><a class="border bg-background" href="mailto:x">Email Jordan</a><button class="bg-primary">Send Message</button>`)) === JSON.stringify(["Call Jordan", "Send Message"]))
  const hero = heroOf(ag.html)
  const homeValueTag = /<a\b[^>]*href="\/home-value\/jordan-reyes"[^>]*>/.exec(ag.html)?.[0] ?? ""
  check("WB2 POSITIVE CONTROL: the header renders Call, Email and the home-value link", /Call Jordan/.test(visible(hero)) && /Email Jordan/.test(visible(hero)) && !!homeValueTag, visible(hero).slice(0, 300))
  check("WB2 NEGATIVE (red at base: Call / Email / What's My Home Worth were three equal outlines) — the header has exactly ONE filled action, the first way to reach the agent (a number is on file: Call)",
    JSON.stringify(filled(hero)) === JSON.stringify(["Call Jordan"]), filled(hero))
  // PIN MOVED (wave 159 round QZ, lane YB): WAS "stays an outline". Screen pass 10 found four equal buttons; the home-value
  // link is a text link now. The rule kept: it is never filled.
  check("WB2 POSITIVE: the home-value link is never filled, and the rest of the page fills only \"Send Message\" (far below the header — never in its view)",
    !/background-color|\bbg-primary\b/.test(homeValueTag) && JSON.stringify(filled(ag.html.slice(ag.html.indexOf("Get in touch with")))) === JSON.stringify(["Send Message"]),
    { homeValueTag: homeValueTag.slice(0, 200), rest: filled(ag.html.slice(ag.html.indexOf("Get in touch with"))) })
  const mailOnly = await agentPage({ agent: { phone_mobile: null, phone_office: null }, user: { phone: null } })
  const neither = await agentPage({ agent: { phone_mobile: null, phone_office: null }, user: { phone: null, email: null } })
  check("WB2 NEGATIVE (red at base) — with no number on file, Email is the filled action; with neither, nothing is promoted (the home-value link stays an outline)",
    JSON.stringify(filled(heroOf(mailOnly.html))) === JSON.stringify(["Email Jordan"]) && filled(heroOf(neither.html)).length === 0 && /What's My Home Worth/.test(visible(heroOf(neither.html))),
    { mailOnly: filled(heroOf(mailOnly.html)), neither: filled(heroOf(neither.html)) })

  // ═══ WB3 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("WB3 · no bio stored: a line from stored facts only")
  const aboutOf = (html: string) => visible(/<p\b[^>]*data-agent-about-line[^>]*>[\s\S]*?<\/p>/.exec(html)?.[0] ?? "")
  const words = (s: string) => (s.toLowerCase().replace(/'s\b/g, " ").match(/[a-z0-9]+(?:-[a-z0-9]+)*/g) ?? [])
  /** The facts the line may draw on, each of which it must state; and how many OTHER words it uses to join them (no numbers). */
  const factsRule = (line: string, facts: string[]) => {
    const data = new Set(facts.flatMap(words))
    const other = words(line).filter((w) => !data.has(w))
    return { missing: facts.filter((f) => !line.includes(f)), other, ok: !!line && facts.every((f) => line.includes(f)) && other.length <= 10 && !other.some((w) => /\d/.test(w)) }
  }
  const FACTS = ["Jordan Reyes", BROKERAGE, "Harbor Office", "Port Wren, FL", "coastal homes", "first-time buyers"]
  check("WB3 POSITIVE CONTROL: the rule passes a line of the stored facts and refuses an invented bio (a number and words of its own)",
    factsRule("Jordan Reyes is a real estate agent with Larkhaven Realty Group's Harbor Office in Port Wren, FL, focused on coastal homes and first-time buyers.", FACTS).ok &&
      !factsRule("Jordan Reyes is a top-producing agent with Larkhaven Realty Group's Harbor Office in Port Wren, FL, who has closed 120 sales of coastal homes and first-time buyers, loved by clients.", FACTS).ok)
  const line = aboutOf(ag.html)
  check("WB3 NEGATIVE (red at base: no bio and no line — years, license and two tags) — the header states where the agent works and whom they help, from the stored facts only",
    factsRule(line, FACTS).ok, { line, ...factsRule(line, FACTS) })
  check("WB3 NEGATIVE (red at base) — the line replaces what it restates: the brokerage and each specialization appear once in the header, not again as a grey line and a tag row",
    !!line && occurrences(visible(hero), BROKERAGE) === 1 && occurrences(visible(hero), "coastal homes") === 1, { brokerage: occurrences(visible(hero), BROKERAGE), tag: occurrences(visible(hero), "coastal homes") })
  const rival = await agentPage({ agent: { location_id: "loc-rival" } }), closed = await agentPage({ agent: { location_id: "loc-closed" } }), refusedOffice = await agentPage({ fail: (t) => t === "locations" })
  check("WB3 POSITIVE (tenant-pinned, fail closed): another brokerage's office, an inactive office or a refused read names NO office — the line keeps the brokerage",
    [rival, closed, refusedOffice].every((p) => aboutOf(p.html).includes(BROKERAGE) && !/Rival Office|Gulf Haven|Bayside Office|Gull Point|Harbor Office/.test(aboutOf(p.html))),
    [rival, closed, refusedOffice].map((p) => aboutOf(p.html)))
  const BIO = "Port Wren native; I help first-time buyers and downsizers."
  const withBio = await agentPage({ agent: { bio: BIO } })
  check("WB3 POSITIVE: with a bio stored (agents.bio) there is no built line — the About card prints the bio, and the brokerage line and the tags show as before",
    !/data-agent-about-line/.test(withBio.html) && withBio.text.includes(BIO) && /<h2\b[^>]*>About<\/h2>/.test(withBio.html) && occurrences(visible(heroOf(withBio.html)), BROKERAGE) === 1 && /data-slot="badge"[^>]*>coastal homes</.test(withBio.html),
    visible(heroOf(withBio.html)).slice(0, 300))
  const bare = await agentPage({ agent: { specializations: null, location_id: null }, brokerage: null })
  check("WB3 POSITIVE: with none of the facts (no brokerage, no office, no specializations) there is no line at all", bare.text.includes("Jordan Reyes") && !/data-agent-about-line/.test(bare.html), bare.text.slice(0, 200))

  // ═══ WB4 / WB5 · the forms ═════════════════════════════════════════════════════════════════════════════════════════════
  section("WB4 · the agent form's selects wear the text fields' border")
  const LID = uuid(9)
  const FORM = await load("app/p/[agentSlug]/profile-lead-capture-form.tsx")
  const formHtml = fn(FORM, "ProfileLeadCaptureForm") ? render(h(FORM.ProfileLeadCaptureForm, { agentId: "a1", agentUserId: "u1", brokerageId: "b1", agentName: "Jordan Reyes", brand: BRAND, consentBrandName: BROKERAGE })) : `NOT RENDERED ${FORM?.__err ?? ""}`
  const selects = [...formHtml.matchAll(/<select\b[^>]*>/g)].map((m) => classOf(m[0]))
  const inputs = [...formHtml.matchAll(/<input\b[^>]*data-slot="input"[^>]*>/g)].map((m) => classOf(m[0]))
  check("WB4 POSITIVE CONTROL: the form renders its text fields (each wearing border-input, the Input's token) and two selects", inputs.length >= 3 && inputs.every((c) => c.includes("border-input")) && selects.length === 2, { inputs: inputs.length, selects: selects.length })
  check("WB4 NEGATIVE (red at base: border-border, a fainter edge than the fields above) — every select wears border-input",
    selects.length === 2 && selects.every((c) => c.includes("border-input") && !c.includes("border-border")), selects.map((c) => c.join(" ")))

  section("WB5 · the consent block: 44 px legal links, words not in the muted grey (styling only — the owner's words, boxes and attributes untouched)")
  const tall = (cls: string[]) => cls.some((c) => /^(?:min-h|h)-(?:1[1-9]|[2-9]\d|\[(?:4[4-9]|[5-9]\d|\d{3,})px\])$/.test(c))
  check("WB5 POSITIVE CONTROL: the tap-target rule passes min-h-11 / h-[48px] and refuses an inline text link", tall(["min-h-11"]) && tall(["h-[48px]"]) && !tall(["underline", "min-h-6"]))
  const SHOW = await load("app/listings/[listingId]/public-showing-form.tsx")
  const INFO = await load("app/listings/[listingId]/public-info-form.tsx")
  const showHtml = fn(SHOW, "PublicShowingForm") ? render(h(SHOW.PublicShowingForm, { listingId: LID, sessionToken: "t" })) : `NOT RENDERED ${SHOW?.__err ?? ""}`
  const infoHtml = fn(INFO, "PublicInfoForm") ? render(h(INFO.PublicInfoForm, { listingId: LID })) : `NOT RENDERED ${INFO?.__err ?? ""}`
  for (const [tag, html] of [["agent page", formHtml], ["showing request", showHtml], ["listing question", infoHtml]] as const) {
    const block = consentBlock(html)
    const links = [...block.matchAll(/<a\b[^>]*data-(?:privacy-notice|terms)-link=[^>]*>/g)].map((m) => classOf(m[0]))
    check(`WB5 NEGATIVE (${tag}; red at base: ~18 px tall text links) — the Privacy Notice and Terms links are each a 44 px target`, links.length === 2 && links.every(tall), links.map((c) => c.join(" ")))
    check(`WB5 NEGATIVE (${tag}; red at base: the whole block in text-muted-foreground) — the block's words are not the muted grey`, !!block && !classOf(openTagAt(block, 0)).includes("text-muted-foreground"), classOf(openTagAt(block, 0)).join(" "))
  }

  // ═══ WB6–WB9 · the listing page ═══════════════════════════════════════════════════════════════════════════════════════
  section("WB6 · the listing page on the page's column")
  const LP = await load("app/listings/[listingId]/page.tsx")
  G.__WB.similar = [{ id: uuid(2), address: "157 Tidewater Drive", city: "Port Wren", state: "FL", zip: "34203", list_price: 450500, bedrooms: 4, bathrooms: 2.5, sqft: 1890, photo_url: null }]
  const listingRow = { id: LID, address: "342 Lantern Point Road", city: "Port Wren", state: "FL", zip: "34203", list_price: 758000, bedrooms: 3, bathrooms: 3, sqft: 2940, description: "Light-filled coastal home.", property_type: "single_family", year_built: 2010, mls_number: "PW2401038", status: "active", agent_id: "a1", brokerage_id: "b1", created_at: "2026-11-01T00:00:00Z", go_live_date: null, deleted_at: null }
  const listingPage = async () => {
    G.__WB.db = fakeDb({
      listings: [listingRow], listing_media: [], agents: [{ id: "a1", brokerage_id: "b1", user_id: "u1", profile_image_url: null }],
      users: [{ id: "u1", first_name: "Darius", last_name: "Kemp", email: "darius@larkhaven.example", phone: null }], brokerages: [brokerage()],
    })
    G.__WB.railCalls = []
    return page(LP, { params: Promise.resolve({ listingId: LID }), searchParams: Promise.resolve({}) })
  }
  G.__WB.rail = async () => ({ found: true, facts: { listPrice: 758000, annualPropertyTax: null, propertyTaxYear: null, hoaMonthly: 85 }, rungsTried: ["cache", "rentcast"], skipped: [] })
  const lp = await listingPage()
  const pad = (cls: string[]) => cls.filter((c) => /^(?:sm:|md:|lg:)?px-/.test(c)).sort().join(" ")
  const gridAt = lp.html.search(/<div\b[^>]*class="[^"]*\bgrid-cols-1 lg:grid-cols-3\b/)
  const body = classOf(openTagAt(lp.html, gridAt))
  const h1At = lp.html.indexOf("<h1")
  const colAt = lp.html.lastIndexOf("<div", lp.html.lastIndexOf("max-w-6xl", h1At))
  const overlayAt = lp.html.lastIndexOf("<div", colAt - 1)
  const col = classOf(openTagAt(lp.html, colAt)), overlay = classOf(openTagAt(lp.html, overlayAt))
  const coverAt = lp.html.search(/data-listing-hero="titled"/)
  const topRow = classOf(openTagAt(lp.html, coverAt < 0 ? -1 : lp.html.indexOf("<div", coverAt)))
  check("WB6 POSITIVE CONTROL: the real listing page renders the home's title in the hero, the body grid and the titled cover (no photo)",
    gridAt >= 0 && h1At >= 0 && visible(elementAt(lp.html, h1At)).includes("342 Lantern Point Road") && coverAt >= 0 && body.includes("max-w-6xl") && pad(body) !== "", { body: body.join(" "), h1At, coverAt })
  check("WB6 NEGATIVE (red at base: the padding sat OUTSIDE the max-w-6xl box — title at x≈144, price ending at x≈1296 at 1440) — the title and price box has the body's width and padding, and nothing pads it from outside",
    col.includes("max-w-6xl") && pad(col) === pad(body) && pad(overlay) === "" && /\babsolute\b/.test(overlay.join(" ")), { col: col.join(" "), overlay: overlay.join(" "), body: pad(body) })
  check("WB6 NEGATIVE (red at base: sm:px-8) — the cover's top line (the mark, \"Photos coming soon\") is on the same edges", topRow.includes("max-w-6xl") && pad(topRow) === pad(body), topRow.join(" "))
  const frameAt = lp.html.lastIndexOf("<div", lp.html.lastIndexOf("relative w-full bg-gray-900", coverAt))
  const frame = openTagAt(lp.html, frameAt)
  const heightPx = (cls: string[], prefix: string) => { const m = cls.map((c) => new RegExp(`^${prefix}h-\\[(\\d+)px\\]$`).exec(c)).find(Boolean); return m ? Number(m[1]) : null }
  const phoneH = heightPx(classOf(frame), "") ?? Number(/height:min\(\d+vh, ?(\d+)px\)/.exec(frame)?.[1] ?? NaN), wideH = heightPx(classOf(frame), "lg:")
  check("WB6 NEGATIVE (red at base: 340 px of mostly empty gradient at 1440) — with no photo the cover is shorter from lg than on a phone, where the price can wrap under the title",
    Number.isFinite(phoneH) && wideH !== null && wideH < phoneH && phoneH >= 300, { frame: frame.slice(0, 240), phoneH, wideH })
  const band = elementAt(lp.html, lp.html.search(/<div\b[^>]*data-listing-contact-band/))
  check("WB6 NEGATIVE (red at base: a centred max-w-3xl strip, 336–1104 at 1440, blank on both sides) — the requests band spans the column",
    classOf(openTagAt(band, 0)).includes("lg:col-span-3") && !classOf(openTagAt(band, 0)).some((c) => /^max-w-/.test(c)) && band.includes('id="schedule"'), openTagAt(band, 0))
  for (const [tag, html, field] of [["showing request", showHtml, 'id="showing-first-name"'], ["listing question", infoHtml, 'id="info-name"']] as const) {
    const form = elementAt(html, html.indexOf("<form"))
    const kids = childrenOf(form)
    const fieldsAt = kids.findIndex((k) => k.includes(field)), consentAt = kids.findIndex((k) => /^<div\b[^>]*data-consent-component=/.test(k)), submitAt = kids.findIndex((k) => /^<button\b[^>]*type="submit"/.test(k))
    // PIN MOVED (wave 159 round QZ, lane WJ): WAS two side-by-side panels at lg (fields │ consent + submit). Screen pass 9 found
    // ~450 px empty beside the consent column and the button away from the fields. The rule held: one readable layout at lg, not
    // one column of stretched fields — the fields in two columns, then the consent and the submit full width (wave159-wj WJ1).
    check(`WB6 NEGATIVE (${tag}; red at base: one ~1,100 px column of fields and consent) — two columns of fields at lg, then the consent and the submit`,
      fieldsAt >= 0 && classOf(openTagAt(kids[fieldsAt], 0)).includes("lg:grid-cols-2") && !kids[fieldsAt].includes("data-consent-component") && consentAt > fieldsAt && submitAt > consentAt,
      { form: openTagAt(form, 0).slice(0, 200), kids: kids.map((p) => openTagAt(p, 0).slice(0, 80)) })
    check(`WB6 POSITIVE (${tag}): the order a phone and a screen reader meet is unchanged — fields, consent, submit`,
      html.indexOf(field) < html.indexOf("data-consent-component") && html.indexOf("data-consent-component") < html.search(/<button\b[^>]*type="submit"/))
  }

  section("WB7 · on a phone, this home first; at lg, every block placed")
  const at = (re: RegExp) => lp.html.search(re)
  // PIN MOVED (wave 159 round QZ, lane WJ): WAS the "Property Details" heading; a single remaining fact is now a tile and the
  // section is absent for this fixture. The home's details are anchored on its tiles.
  const order = { details: at(/>Bedrooms</), agent: at(/data-listing-agent-card/), request: at(/id="schedule"/), outside: at(/representing a buyer/), similar: at(/data-similar-listings/) }
  check("WB7 POSITIVE CONTROL: all five blocks render", Object.values(order).every((v) => v >= 0), order)
  check("WB7 NEGATIVE (red at base: another home's card came before this home's agent and request at 390) — details → agent → request → outside agent → similar homes",
    order.details < order.agent && order.agent < order.request && order.request < order.outside && order.outside < order.similar, order)
  const gridKids = childrenOf(elementAt(lp.html, gridAt)).map((k) => classOf(openTagAt(k, 0)))
  check("WB7 NEGATIVE (red at base: the band was placed by source order) — every block of the grid names its lg column and row, so the wide layout is the same whatever the phone order",
    gridKids.length >= 4 && gridKids.every((c) => c.some((x) => /^lg:col-(?:start|span)-/.test(x)) && c.some((x) => /^lg:row-start-/.test(x))), gridKids.map((c) => c.filter((x) => x.startsWith("lg:")).join(" ")))

  section("WB8 · one filled action; the area icon; a readable footer")
  const calc = [...lp.html.matchAll(/<button\b[^>]*>(?:(?!<\/button>)[\s\S])*<\/button>/g)].map((m) => m[0]).find((b) => visible(b) === "Calculate") ?? ""
  const calcWrapper = (() => { const i = lp.html.indexOf(calc); let j = lp.html.lastIndexOf("[data-slot=button]", i); return j < 0 ? "" : openTagAt(lp.html, lp.html.lastIndexOf("<div", j)) })()
  check("WB8 POSITIVE CONTROL: the calculator renders its \"Calculate\" button", !!calc, lp.text.match(/.{0,40}Calculate.{0,40}/)?.[0])
  check("WB8 NEGATIVE (red at base: a filled button competing with the showing request) — \"Calculate\" is an outline, and no wrapper fills it",
    !!calc && !classOf(openTagAt(calc, 0)).includes("bg-primary") && classOf(openTagAt(calc, 0)).includes("border") && !/\[data-slot=button\]\]:bg-/.test(calcWrapper), { calc: openTagAt(calc, 0).slice(0, 240), calcWrapper: calcWrapper.slice(0, 240) })
  const tile = (label: string) => { const i = lp.html.indexOf(`>${label}<`); return i < 0 ? "" : elementAt(lp.html, lp.html.lastIndexOf("<div", lp.html.lastIndexOf("<svg", i))) }
  const svgClass = (el: string) => classOf(/<svg\b[^>]*>/.exec(el)?.[0] ?? "")
  check("WB8 POSITIVE CONTROL: the icon finder reads the Bedrooms tile's icon", svgClass(tile("Bedrooms")).some((c) => /^lucide-bed/.test(c)), svgClass(tile("Bedrooms")))
  check("WB8 NEGATIVE (red at base: a bare empty square, read as an unticked box) — the Sq Ft tile's icon is not the plain square",
    svgClass(tile("Sq Ft")).length > 0 && !svgClass(tile("Sq Ft")).some((c) => /^lucide-square(?:-icon)?$/.test(c)), svgClass(tile("Sq Ft")))
  const FAINT = /(?:^|\s)text-gray-[1-4]00(?=\s|$)/
  const footer = elementAt(lp.html, lp.html.lastIndexOf("<footer"))
  check("WB8 POSITIVE CONTROL: the faint finder flags text-gray-400; the footer renders the disclaimer", FAINT.test("text-xs text-gray-400") && /deemed reliable but not guaranteed/.test(visible(footer)))
  check("WB8 NEGATIVE (red at base: the disclaimer and MLS line in gray-400 on gray-50) — nothing in the footer is the faint grey",
    !!footer && ![...footer.matchAll(/\bclass="([^"]*)"/g)].some((m) => FAINT.test(m[1])), [...footer.matchAll(/\bclass="([^"]*)"/g)].map((m) => m[1]).filter((c) => FAINT.test(c)))

  section("WB9 · the calculator's intro says what is true for THIS home")
  const CARD = await load("app/components/listing-landing/PropertyPaymentCard.tsx")
  const card = (onFile: Row | null) => fn(CARD, "PropertyPaymentCard") ? render(h(CARD.PropertyPaymentCard, { listingSlug: "L", onFile })) : `NOT RENDERED ${CARD?.__err ?? ""}`
  const introOf = (html: string) => visible(/<div\b[^>]*data-slot="card-description"[^>]*>[\s\S]*?<\/div>/.exec(html)?.[0] ?? "")
  const taxField = (html: string) => /id="(?:pp-[^"]*-)?propertyTaxRatePct"/.test(html), hoaField = (html: string) => /id="(?:pp-[^"]*-)?hoaMonthly"/.test(html)
  const NO_TAX = /no property-tax bill[^.]*on file/i, NO_HOA = /no (?:property-tax bill or )?HOA dues[^.]*on file/i
  const base = { listPrice: 758000, annualPropertyTax: null, propertyTaxYear: null, hoaMonthly: null }
  const none = card(base), tax = card({ ...base, annualPropertyTax: 9120, propertyTaxYear: 2025 }), both = card({ ...base, annualPropertyTax: 9120, propertyTaxYear: 2025, hoaMonthly: 85 }), unread = card(null)
  check("WB9 POSITIVE CONTROL: the card renders its intro and its loan fields (the tax-rate and HOA fields among them, with nothing on file)", !!introOf(none) && taxField(none) && hoaField(none), introOf(none))
  check("WB9 NEGATIVE (red at base: \"where they are already on file\", never saying whether) — nothing on file: the intro names the list price and says neither a tax bill nor HOA dues is on file, and the tax rate is asked for",
    introOf(none).includes("$758,000") && NO_TAX.test(introOf(none)) && NO_HOA.test(introOf(none)) && taxField(none), introOf(none))
  check("WB9 NEGATIVE (red at base: asked for a tax rate the server ignores once a bill is on file) — a bill on file: the intro names it (amount and year), says no HOA dues are on file, and the tax-rate field is NOT asked for",
    introOf(tax).includes("$9,120") && introOf(tax).includes("2025") && !NO_TAX.test(introOf(tax)) && NO_HOA.test(introOf(tax)) && !taxField(tax) && hoaField(tax), { intro: introOf(tax), taxField: taxField(tax) })
  check("WB9 NEGATIVE (red at base) — both on file: the intro names both, says nothing is missing, hides the tax rate and keeps the HOA field (dues typed by the visitor replace the record — calculatePropertyPayment's recordHoa)",
    introOf(both).includes("$9,120") && introOf(both).includes("$85") && !NO_TAX.test(introOf(both)) && !NO_HOA.test(introOf(both)) && !taxField(both) && hoaField(both), introOf(both))
  check("WB9 POSITIVE (fail closed): not read, the intro claims nothing either way — no amount, no \"not on file\" — and every field is asked for",
    !/\$\d/.test(introOf(unread)) && !NO_TAX.test(introOf(unread)) && !NO_HOA.test(introOf(unread)) && taxField(unread) && hoaField(unread) && /data-payment-on-file="unread"/.test(unread), introOf(unread))
  check("WB9 POSITIVE (no contradiction, every case): an intro that names a tax bill on file never shows the rate field; one that says none is on file always does",
    [none, tax, both, unread].every((c) => (/county tax bill on file/i.test(introOf(c)) ? !taxField(c) : true) && (NO_TAX.test(introOf(c)) ? taxField(c) : true)))
  const call = G.__WB.railCalls[0]
  check("WB9 NEGATIVE (red at base: the page read nothing) — the page asks the SAME door as the card's click, once, with STORED_FACTS_ONLY, for THIS listing's brokerage and street",
    G.__WB.railCalls.length === 1 && call?.deps === STORED && call?.req?.brokerageId === "b1" && call?.req?.address?.street === "342 Lantern Point Road", { calls: G.__WB.railCalls.length, req: call?.req, stored: call?.deps === STORED })
  const pageIntro = introOf(lp.html)
  check("WB9 NEGATIVE (red at base) — the page's intro says what that read found: the HOA dues on file, and no tax bill on file (so the rate is asked for)",
    pageIntro.includes("$85") && NO_TAX.test(pageIntro) && taxField(lp.html) && /data-payment-on-file="read"/.test(lp.html), pageIntro)
  G.__WB.rail = async () => { throw new Error("planted rail failure") }
  const lpThrow = await listingPage()
  G.__WB.rail = async () => ({ found: false, facts: null, rungsTried: [], skipped: [] })
  const lpNone = await listingPage()
  check("WB9 POSITIVE (fail closed): a failed read or one that tried nothing leaves the page rendered and the intro claiming nothing",
    [lpThrow, lpNone].every((p) => /Calculate/.test(p.text) && /data-payment-on-file="unread"/.test(p.html) && !NO_TAX.test(introOf(p.html))), [lpThrow, lpNone].map((p) => introOf(p.html).slice(0, 120)))
  const SPEND = /\b(?:getPublicPropertyFacts|calculatePropertyPayment)\s*\(/
  const lpCode = code("app/listings/[listingId]/page.tsx")
  check("WB9 POSITIVE CONTROL: the spend finder flags a render-time click-door call; the deps finder reads a STORED_FACTS_ONLY call",
    SPEND.test("const r = await calculatePropertyPayment({ listingSlug })") && /lookupPublicPropertyFacts\([\s\S]*?,\s*STORED_FACTS_ONLY\s*\)/.test("await lookupPublicPropertyFacts({ a: 1 }, STORED_FACTS_ONLY)"))
  check("WB9 NEGATIVE (red at base) — in the page's code (comments stripped): every rail read passes STORED_FACTS_ONLY, and the click doors (they rate-limit and may spend for staff) are never called on render",
    !SPEND.test(lpCode) && (lpCode.match(/lookupPublicPropertyFacts\(/g) ?? []).length >= 1 && (lpCode.match(/lookupPublicPropertyFacts\(/g) ?? []).length === (lpCode.match(/lookupPublicPropertyFacts\([^;]*?,\s*STORED_FACTS_ONLY\s*\)/g) ?? []).length,
    { reads: (lpCode.match(/lookupPublicPropertyFacts\(/g) ?? []).length, spend: SPEND.exec(lpCode)?.[0] })

  // ═══ WB10 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("WB10 · this guard runs in the chain, exactly once")
  const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return {} } })() as { scripts?: Record<string, string> }
  const once = (chain: string) => chain.split("&&").map((s) => s.trim().replace(/^npm run (?:-s )?/, "")).filter((s) => s === "test:wave159-wb").length === 1
  check("WB10 POSITIVE CONTROL: the rule refuses a chain without it or with it twice, and accepts it once", !once("npm run test:a") && !once("npm run test:wave159-wb && npm run test:wave159-wb") && once("npm run test:a && npm run test:wave159-wb"))
  check("WB10 NEGATIVE (red at base) — test:wave159-wb runs this file, and the guard chain runs it exactly once",
    /tsx scripts\/wave159-wb-guard\.ts/.test(pkg.scripts?.["test:wave159-wb"] ?? "") && once(pkg.scripts?.guard ?? ""))

  console.log(`\nWAVE159-WB: ${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => { console.error(e); console.log(`\nWAVE159-WB: ${passed} passed, ${failed + 1} failed`); process.exit(1) })
