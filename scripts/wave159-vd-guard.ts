#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
/**
 * WAVE 159 ROUND QZ — LANE VD: the public agent and listing pages (screen pass 8; findings scores-p7/score-T4.md).
 *
 *   VD1  the agent page's active-listing count is in the listings heading ("Active Listings (N)", the query's exact count), not in
 *        a card of its own; a refused read prints no number
 *   VD2  the agent page's cards do not stack the Card's own padding on the content's (the empty band above each heading)
 *   VD3  the listing page: the contact card is a full-width band under the two columns (no ~1,300 px blank column at 1440), the
 *        phone order unchanged
 *   VD4  the listing page's buttons and accents take the brokerage's colour (siteBrandColor, the agent page's rule), no fixed blue
 *   VD5  a similar home says "See the home →"
 *   VD6  the owner-held consent block on the three forms of these pages: the same labels and data-consent-* attributes, in order
 *
 * Run:  npx tsx scripts/wave159-vd-guard.ts
 * Every NEGATIVE was red at d98c45103; every POSITIVE CONTROL held there.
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

// ── a fake service client: whole rows (embeds seeded IN the row), the filters these pages use, an exact count before the
//    limit (so a capped read is visibly short), and a planted refusal for one table + column list ─────────────────────────────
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

// ── seams: modules load from ROOT; Next-only specifiers, the Supabase clients and every server action are stubbed ─────────────
const G = globalThis as any
G.__VD = { React: null as any, pathname: "/", db: fakeDb({}), similar: [] as Row[] }
const S = "globalThis.__VD"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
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
}
for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "RESEND_API_KEY", "STRIPE_SECRET_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "AI_GATEWAY_API_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k]
G.fetch = async () => { throw new Error("no network in the VD guard") }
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
const visible = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}
const threw = (x: any): string | null => (x && typeof x === "object" && "__threw" in x ? String(x.__threw) : null)
const uuid = (n: number) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`
const occurrences = (text: string, needle: string) => text.split(needle).length - 1

/** The anchor that links to `href`: from its <a …> to its </a> (cards and tiles hold no nested link). */
function anchorFor(html: string, href: string): string {
  const at = html.search(new RegExp(`<a\\b[^>]*href="${href.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}"`))
  if (at < 0) return ""
  const end = html.indexOf("</a>", at)
  return end < 0 ? "" : html.slice(at, end + 4)
}

/** The element that starts at `at` (an opening tag), to its balanced closing tag. */
function elementAt(html: string, at: number): string {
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

/** The consent block (the element that carries data-consent-component) inside a rendered page or form. */
function consentBlock(html: string): string {
  const attr = html.indexOf("data-consent-component=")
  if (attr < 0) return ""
  return elementAt(html, html.lastIndexOf("<", attr))
}

const LABEL_RE = /<p\b[^>]*data-consent-rule="[^"]*"[^>]*>[\s\S]*?<\/p>/
async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__VD.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  const page = async (mod: any, props: any) => {
    const el = fn(mod, "default") ? await quiet(() => mod.default(props)) : null
    const html = el && !threw(el) ? render(el) : `NOT RENDERED ${mod?.__err ?? threw(el) ?? ""}`
    return { html, text: visible(html) }
  }
  const BRAND = "#1f4e5f"
  const brokerages = [{ id: "b1", name: "Larkhaven Realty", phone: "(555) 010-2200", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, primary_color: BRAND, slug: "larkhaven", widget_enabled: true }]

  // ═══ VD1 / VD2 · the agent page ═══
  section("VD1 · the agent page: the active count lives in the listings heading")
  const home = (n: number) => ({ id: uuid(n), agent_id: "a1", brokerage_id: "b1", address: `${n} Osprey Lane`, city: "Port Wren", state: "FL", list_price: 400000 + n, bedrooms: 3, bathrooms: 2, sqft: 1500, status: "active", deleted_at: null, primary_photo_url: null })
  const P = await load("app/p/[agentSlug]/page.tsx")
  const agent = async (more: Row, fail?: Fail) => {
    G.__VD.db = fakeDb({
      agents: [{ id: "a1", public_slug: "jordan-reyes", user_id: "u1", brokerage_id: "b1", license_number: "SL-4", license_state: "FL", photo_url: null, bio: null, specializations: null, years_experience: 4, phone_mobile: null, phone_office: null, total_sales_lifetime: null, ...more }],
      users: [{ id: "u1", first_name: "Jordan", last_name: "Reyes", email: "jordan@larkhaven.example", phone: null }],
      brokerages, listings: [1, 2, 3, 4, 5, 6, 7, 8].map(home), agent_reviews: [],
    }, fail)
    return page(P, { params: Promise.resolve({ agentSlug: "jordan-reyes" }) })
  }
  const ag = await agent({})
  brokerages[0].logo_url = null as never
  const bareAgent = await agent({})
  brokerages[0].logo_url = "https://cdn.example.test/logo.png" as never
  check("OI-W160-13 control — the same agent page with no logo on file is held", /This page is on hold/.test(bareAgent.text) && !bareAgent.text.includes("Jordan Reyes"))
  const stat = (html: string) => />Active Listings<\/p>/.test(html)
  check("VD1 POSITIVE CONTROL: the real /p page renders the seeded agent and six of the eight homes; the finder flags the old stat tile", ag.text.includes("Jordan Reyes") && (ag.html.match(/data-home-card=""/g) ?? []).length === 6 && stat(`<p class="text-xs text-gray-500 mt-0.5">Active Listings</p>`), ag.text.slice(0, 200))
  check("VD1 NEGATIVE (red at base: no number in the heading) — the heading reads \"Active Listings (8)\", the exact count, not the six shown", /<h2\b[^>]*>(?:(?!<\/h2>)[\s\S])*Active Listings \(8\)/.test(ag.html.replace(/<!-- -->/g, "")), ag.text.match(/.{0,40}Active Listings.{0,20}/)?.[0])
  check("VD1 NEGATIVE (red at base: a card holding only \"8 / Active Listings\") — no single-stat card repeats the count", !stat(ag.html) && occurrences(ag.text, "Active Listings") === 1, occurrences(ag.text, "Active Listings"))
  const sold = await agent({ total_sales_lifetime: 4_200_000 })
  check("VD1 POSITIVE CONTROL: lifetime sales still shows when it is on file", sold.text.includes("$4.2M") && sold.text.includes("Lifetime Sales"))
  const refused = await agent({}, (t) => t === "listings")
  check("VD1 POSITIVE (fail closed): a refused listings read prints no count", refused.text.includes("Jordan Reyes") && !/Active Listings\s*\(?\d|\d\s+Active Listings/.test(refused.text), refused.text.slice(0, 200))

  section("VD2 · no doubled card padding")
  const doubled = (html: string) => [...html.matchAll(/<div\b[^>]*data-slot="card"[^>]*>/g)].map((m) => m[0]).filter((t) => !/\bpy-0\b/.test(t))
  const cards = (ag.html.match(/data-slot="card"/g) ?? []).length
  check("VD2 POSITIVE CONTROL: the finder flags a card keeping the Card's py-6", doubled(`<div data-slot="card" class="py-6">`).length === 1 && cards >= 3, { cards })
  check("VD2 NEGATIVE (red at base: py-6 above the content's own padding) — every card on the agent page leaves the padding to its content", cards >= 3 && doubled(ag.html).length === 0, doubled(ag.html).length)

  // ═══ VD3–VD5 · the listing page ═══
  section("VD3 · the listing page's columns")
  const LP = await load("app/listings/[listingId]/page.tsx")
  const LID = uuid(9)
  G.__VD.similar = [{ id: uuid(2), address: "157 Tidewater Drive", city: "Port Wren", state: "FL", zip: "34203", list_price: 450500, bedrooms: 4, bathrooms: 2.5, sqft: 1890, photo_url: null }]
  G.__VD.db = fakeDb({
    listings: [{ id: LID, address: "342 Lantern Point Road", city: "Port Wren", state: "FL", zip: "34203", list_price: 758000, bedrooms: 3, bathrooms: 3, sqft: 2940, description: "Light-filled coastal home.", property_type: "single_family", year_built: 2010, mls_number: "PW2401038", status: "active", agent_id: "a1", brokerage_id: "b1", created_at: "2026-11-01T00:00:00Z", go_live_date: null, deleted_at: null }],
    listing_media: [], agents: [{ id: "a1", brokerage_id: "b1", user_id: "u1", profile_image_url: null }],
    users: [{ id: "u1", first_name: "Darius", last_name: "Kemp", email: "darius@larkhaven.example", phone: null }], brokerages,
  })
  const lp = await page(LP, { params: Promise.resolve({ listingId: LID }), searchParams: Promise.resolve({}) })
  const at = (re: RegExp) => lp.html.search(re)
  // PIN MOVED (wave 159 round QZ, lane WB): WAS details → similar homes → agent → request → outside agent. Screen pass 9 found
  // another home's card before THIS home's agent and request at 390; the phone order is now details → agent → request →
  // outside agent → similar homes (wave159-wb WB7), and every block is placed at lg, so the wide layout below is unchanged.
  // PIN MOVED (wave 159 round QZ, lane WJ): WAS the "Property Details" heading; a single remaining fact is now a tile and the
  // section is absent for this fixture. The home's details are anchored on its tiles.
  const order = [at(/>Bedrooms</), at(/data-listing-agent-card/), at(/id="schedule"/), at(/representing a buyer/), at(/data-similar-listings/)]
  check("VD3 POSITIVE CONTROL: the real listing page renders, and a phone reads details → agent → request → outside agent → similar homes", order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])), order)
  const bandAt = at(/<div\b[^>]*data-listing-contact-band/)
  const band = bandAt < 0 ? "" : elementAt(lp.html, bandAt)
  check("VD3 NEGATIVE (red at base: the form in a third-width column ran ~1,300 px past the other) — the contact card and the outside-agent form are a full-width band under the two columns", /^<div\b[^>]*class="[^"]*\blg:col-span-3\b/.test(band) && band.includes('id="schedule"') && band.includes("representing a buyer") && !band.includes("data-similar-listings"), band.slice(0, 200))
  // PIN MOVED (wave 159 round QZ, lane XF): WAS "the similar homes at lg:col-start-3 lg:row-start-2, under the agent card". That
  // rail set the details' row height, so at 1440 the request band began after a ~210 px blank under "About This Property"
  // (scores-p10/score-F07.md). The rule VD set — the third column holds the agent card beside the details, and nothing else
  // stretches that row — now reads: the agent card is the only block in the third column, and the similar homes are a
  // full-width row placed after the band (wave159-xf XF2).
  const simTag = /<section\b[^>]*data-similar-listings[^>]*>/.exec(lp.html)?.[0] ?? ""
  const agentTag = /<div\b[^>]*class="[^"]*"[^>]*>\s*<div\b[^>]*data-listing-agent-card/.exec(lp.html)?.[0] ?? ""
  check("VD3 NEGATIVE (red at base) — beside the home's details at lg: the agent card alone in the third column; the similar homes a full-width row below",
    /\blg:col-start-3\b/.test(agentTag) && /\blg:col-span-3\b/.test(simTag) && !/\blg:col-start-3\b/.test(simTag), { agentTag: agentTag.slice(0, 160), simTag })

  section("VD4 · the brokerage's colour")
  const BLUE = /\b(?:bg|text|border|ring|border-t)-blue-\d+/g
  check("VD4 POSITIVE CONTROL: the finder sees a fixed blue", ("class=\"bg-blue-600 hover:bg-blue-700\"".match(BLUE) ?? []).length === 2)
  check("VD4 NEGATIVE (red at base: blue buttons beside the tenant's teal) — no fixed blue on the page", !lp.html.match(BLUE), [...new Set(lp.html.match(BLUE) ?? [])])
  check("VD4 NEGATIVE (red at base) — the page sets --tenant to the brokerage's colour, with a readable --on-tenant", new RegExp(`style="[^"]*--tenant:${BRAND};--on-tenant:#FFFFFF`).test(lp.html))
  const button = (label: string) => [...lp.html.matchAll(/<(a|button)\b[^>]*>(?:(?!<\/\1>)[\s\S])*<\/\1>/g)].map((m) => m[0]).filter((b) => visible(b) === label).map((b) => /^<[^>]*>/.exec(b)![0])
  const requests = button("Request a showing")
  check("VD4 NEGATIVE (red at base) — the header link, the toggle and the submit are filled from --tenant", requests.length === 3 && requests.every((t) => /(^|[\s"])bg-\[var\(--tenant\)\](\s|")/.test(t) && !/\bbg-primary\b/.test(t)), requests.map((t) => t.slice(0, 200)))
  // PIN MOVED (wave 159 round QZ, lane WB): WAS a wrapper that FILLS the button from --tenant. Filled, "Calculate" competed with
  // the page's one filled action, the showing request; it is now an outline in the brokerage's colour (wave159-wb WB8). The rule
  // held here is unchanged: its colour is the brokerage's (--tenant), never the fixed navy.
  const calcAt = lp.html.search(/<div class="\[&amp;_\[data-slot=button\]\]:(?:bg|border|text)-\[var\(--tenant\)\]/)
  check("VD4 NEGATIVE (red at base: dark navy) — \"Calculate\" is inside the wrapper that colours its button from --tenant", calcAt >= 0 && visible(elementAt(lp.html, calcAt)).includes("Calculate"), calcAt)

  section("VD5 · the similar home's way in")
  const sim = anchorFor(lp.html, `/listings/${uuid(2)}`)
  check("VD5 POSITIVE CONTROL: the similar home's card links to it", visible(sim).includes("157 Tidewater Drive"), sim.slice(0, 200))
  check("VD5 NEGATIVE (red at base: no cue) — it says \"See the home →\"", visible(sim).includes("See the home →"), visible(sim))

  // ═══ VD6 · the owner-held consent block ═══
  section("VD6 · consent: labels and data-consent-* as at d98c45103 (the owner's; only the owner's recorded approval lifts them)")
  const CC = await load("lib/kernel/compliance/consent-component.ts")
  const held = CC.consentWordingEntry("c15_form_consent")?.status !== "live_predates_store" // the store's word, never pinned
  const label = `${CC.CONSENT_RULE_LABEL}${held ? ` — ${CC.CONSENT_WORDING_HELD_LABEL}` : ""}`
  // WORDING MOVED (2026-12-30, owner ruling "clear the counsel wording"): the label's attribute was data-consent-counsel-review; it
  // is data-consent-rule, the block carries the rule it meets. The order and every other attribute are unchanged (control below).
  const ATTRS = "component sender rule service-notice two-box box box box".split(" ").map((a) => `data-consent-${a}`)
  const attrs = (html: string) => [...html.matchAll(/\b(data-consent-[a-z-]+)=/g)].map((m) => m[1])
  const forms: Array<[string, string, string, Row]> = [
    ["app/p/[agentSlug]/profile-lead-capture-form.tsx", "ProfileLeadCaptureForm", "agent page", { agentId: "a1", agentUserId: "u1", brokerageId: "b1", agentName: "Jordan Reyes", brand: BRAND, consentBrandName: "Larkhaven Realty" }],
    ["app/listings/[listingId]/public-showing-form.tsx", "PublicShowingForm", "showing request", { listingId: LID, sessionToken: "t" }],
    ["app/listings/[listingId]/public-info-form.tsx", "PublicInfoForm", "listing question", { listingId: LID }],
  ]
  for (const [file, name, tag, props] of forms) {
    const M = await load(file)
    const html = fn(M, name) ? render(h(M[name], props)) : `NOT RENDERED ${M?.__err ?? ""}`
    const block = consentBlock(html)
    const found = attrs(block)
    check(`VD6 POSITIVE (${tag}): the owner's label is shown, word for word`, visible(block).includes(label), visible(block).slice(0, 200))
    check(`VD6 POSITIVE (${tag}): the same data-consent-* attributes in the same order, three unticked boxes, nothing hiding the block`,
      JSON.stringify(found.filter((a) => a !== "data-consent-wording" && a !== "data-consent-version")) === JSON.stringify(ATTRS) &&
        (block.match(/type="checkbox"/g) ?? []).length === 3 && !/\schecked=/.test(block) && !/<details\b|\bhidden\b|\bsr-only\b/.test(html.slice(0, html.indexOf(block) + block.length).replace(/type="hidden"|aria-hidden="true"/g, "")), found)
  }
  check("VD6 POSITIVE CONTROL: a block with its label removed is seen", !visible(`<div data-consent-component="x"></div>`).includes(label))
  check("VD6 CONTROL: the attribute order check refuses the retired data-consent-counsel-review in the label's place",
    JSON.stringify(attrs(ATTRS.map((a) => (a === "data-consent-rule" ? "data-consent-counsel-review" : a)).map((a) => `<i ${a}="1">`).join(""))) !== JSON.stringify(ATTRS)
      && JSON.stringify(attrs(ATTRS.map((a) => `<i ${a}="1">`).join(""))) === JSON.stringify(ATTRS))

  console.log(`\nWAVE159-VD: ${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => { console.error(e); console.log(`\nWAVE159-VD: ${passed} passed, ${failed + 1} failed`); process.exit(1) })
