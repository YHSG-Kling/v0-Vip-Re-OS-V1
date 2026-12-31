#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
/**
 * WAVE 159 ROUND QZ — LANE WJ: the public listing page, second round (findings scores-p9/score-W3j.md).
 *
 *   WJ1  one layout for the two request forms: fields in two columns at lg, then the consent block and the submit button the
 *        full width of the card; a phone and a screen reader still meet fields → consent → submit
 *   WJ2  "Property Details" lists only facts not shown in the four tiles, from stored columns; with none, no section; the MLS
 *        number is on the page once (the footer's listing line)
 *   WJ3  44 px targets at narrow widths: inputs, radio rows, buttons (both forms, the calculator); the outside-agent form's source
 *   WJ4  the outside-agent disclosure reads left-aligned (it centred and orphaned "buyer" at 390)
 *   WJ5  the requests come before the estimate (phone, keyboard and wide); the estimate spans the grid; every block stays placed
 *   WJ7  (round two) the header is the agent page's brokerage bar; WJ8 labels stand off their inputs; WJ9 one remaining fact is
 *        a tile; WJ10 the page's text links are 44 px; WJ11 no rule across the representation question
 *   WJ6  the guard chain runs this guard exactly once, after test:wave159-vf
 *
 * Run:  npx tsx scripts/wave159-wj-guard.ts
 * The harness is lane WB's (scripts/wave159-wb-guard.ts). Every NEGATIVE was red at be747d300 (round two: at 5f3edabf3); every POSITIVE CONTROL held there.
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
G.__WJ = { React: null as any, pathname: "/", db: fakeDb({}), similar: [] as Row[], stored: STORED, railCalls: [] as Array<{ req: any; deps: any }>, rail: async () => ({ found: false, facts: null, rungsTried: [], skipped: [] }) }
const S = "globalThis.__WJ"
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
G.fetch = async () => { throw new Error("no network in the WJ guard") }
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
  G.__WJ.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  const LID = uuid(9)

  // ═══ WJ1 · WJ3 the forms ═══
  section("WJ1 · one layout for the request forms")
  const forms: Array<[string, string, string, Row, string]> = [
    ["app/listings/[listingId]/public-showing-form.tsx", "PublicShowingForm", "showing request", { listingId: LID, sessionToken: "t" }, 'id="showing-first-name"'],
    ["app/listings/[listingId]/public-info-form.tsx", "PublicInfoForm", "listing question", { listingId: LID }, 'id="info-name"'],
  ]
  const narrowTall = (cls: string[]) => cls.includes("h-11") || cls.includes("min-h-11")
  const tagsOf = (html: string, re: RegExp) => [...html.matchAll(re)].map((m) => m[0])
  const SMALL = `<input class="h-8 text-sm"/>`
  check("WJ3 POSITIVE CONTROL: the target rule refuses h-8 and accepts h-11 / min-h-11", !narrowTall(classOf(SMALL)) && narrowTall(classOf(`<input class="h-11 sm:h-9"/>`)) && narrowTall(classOf(`<label class="min-h-11">`)))
  for (const [file, name, tag, props, field] of forms) {
    const M = await load(file)
    const html = fn(M, name) ? render(h(M[name], props)) : `NOT RENDERED ${M?.__err ?? ""}`
    const form = elementAt(html, html.indexOf("<form"))
    const kids = childrenOf(form)
    const fields = kids.find((k) => k.includes(field)) ?? ""
    const consent = kids.findIndex((k) => /^<div\b[^>]*data-consent-component=/.test(k))
    const submit = kids.findIndex((k) => /^<button\b[^>]*type="submit"/.test(k))
    check(`WJ1 POSITIVE CONTROL (${tag}): the form renders its fields, consent block and submit, met in that order`,
      html.indexOf(field) >= 0 && html.indexOf(field) < html.indexOf("data-consent-component") && html.indexOf("data-consent-component") < html.search(/<button\b[^>]*type="submit"/))
    check(`WJ1 NEGATIVE (red at base: consent and button in a side column, ~450 px empty beside it) (${tag}) — the form is not a grid; consent and submit are its own full-width children, after the fields`,
      !classOf(openTagAt(form, 0)).some((c) => /grid/.test(c)) && consent > kids.indexOf(fields) && submit > consent && !fields.includes("data-consent-component"),
      { form: openTagAt(form, 0), consent, submit })
    check(`WJ1 (${tag}): the fields lay out in two columns at lg`, classOf(openTagAt(fields, 0)).includes("lg:grid-cols-2") && childrenOf(fields).length === 2, openTagAt(fields, 0))
    const inputs = tagsOf(html, /<input\b[^>]*>/g).filter((t) => !/type="(?:checkbox|radio|hidden)"/.test(t))
    check(`WJ3 NEGATIVE (red at base: 32–36 px inputs) (${tag}) — every text input is 44 px on a phone`, inputs.length >= 3 && inputs.every((t) => narrowTall(classOf(t))), inputs.map((t) => classOf(t).filter((c) => /h-/.test(c)).join(" ")))
    const btn = tagsOf(html, /<button\b[^>]*type="submit"[^>]*>/g)[0] ?? ""
    check(`WJ3 NEGATIVE (red at base: a 36 px submit) (${tag}) — the submit is 44 px on a phone`, narrowTall(classOf(btn)), classOf(btn).join(" "))
    const radios = tagsOf(html, /<label\b[^>]*>(?=<input\b[^>]*type="radio")/g)
    if (tag === "showing request") check("WJ3 NEGATIVE (red at base: ~22 px radio rows) — each radio ROW (the label is the target) is 44 px on a phone", radios.length === 3 && radios.every((t) => narrowTall(classOf(t))), radios.map((t) => classOf(t).join(" ")))
    const links = tagsOf(html, /<a\b[^>]*data-(?:privacy-notice|terms)-link=[^>]*>/g)
    check(`WJ3 POSITIVE (${tag}; already true at base, lane WB): the rendered Privacy Notice and Terms links are 44 px`, links.length === 2 && links.every((t) => narrowTall(classOf(t))), links.length)
  }
  const outside = code("app/listings/[listingId]/outside-agent-showing-form.tsx")
  const outInputs = tagsOf(outside, /<Input\b[^>]*\/>/g)
  check("WJ3 NEGATIVE (red at base: h-9) — the outside-agent form's inputs (it opens on a click, so read from source) are 44 px on a phone", outInputs.length >= 8 && outInputs.every((t) => /\bh-11 sm:h-9\b/.test(t)), outInputs.length)

  section("WJ4 · the disclosure reads left-aligned")
  const OUT = await load("app/listings/[listingId]/outside-agent-showing-form.tsx")
  const outHtml = fn(OUT, "OutsideAgentShowingForm") ? render(h(OUT.OutsideAgentShowingForm, { listingId: LID })) : ""
  const disclosure = /<button\b[^>]*>/.exec(outHtml)?.[0] ?? ""
  check("WJ4 POSITIVE CONTROL: the disclosure renders with its words, unchanged", visible(outHtml).includes("I'm a real estate agent representing a buyer"))
  check("WJ4 NEGATIVE (red at base: a button centres its text; \"buyer\" alone on line two) — it is text-left and 44 px", classOf(disclosure).includes("text-left") && narrowTall(classOf(disclosure)), disclosure)

  // ═══ WJ2 · WJ5 the page ═══
  section("WJ2 · each fact once")
  const LP = await load("app/listings/[listingId]/page.tsx")
  const base: Row = { id: LID, address: "342 Lantern Point Road", city: "Port Wren", state: "FL", zip: "34203", list_price: 758000, bedrooms: 3, bathrooms: 3, sqft: 2940, description: "Light-filled coastal home.", property_type: "single_family", year_built: 2010, mls_number: "PW2401038", status: "active", agent_id: "a1", brokerage_id: "b1", created_at: "2026-11-01T00:00:00Z", go_live_date: null, deleted_at: null }
  const sim = (n: number) => ({ id: uuid(n), address: `${n} Tidewater Drive`, city: "Port Wren", state: "FL", zip: "34203", list_price: 450500, bedrooms: 4, bathrooms: 2, sqft: 1890, photo_url: null })
  const listingPage = async (more: Row = {}, similar: Row[] = [sim(2)], brokerageMore: Row = {}) => {
    G.__WJ.similar = similar
    G.__WJ.db = fakeDb({ listings: [{ ...base, ...more }], listing_media: [], agents: [{ id: "a1", brokerage_id: "b1", user_id: "u1", profile_image_url: null }],
      users: [{ id: "u1", first_name: "Darius", last_name: "Kemp", email: "darius@larkhaven.example", phone: null }], brokerages: [{ id: "b1", name: "Larkhaven Realty Group", phone: null, logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, primary_color: "#1f4e5f", ...brokerageMore }] })
    const el = fn(LP, "default") ? await quiet(() => LP.default({ params: Promise.resolve({ listingId: LID }), searchParams: Promise.resolve({}) })) : null
    const html = (el && !threw(el) ? render(el) : `NOT RENDERED ${LP?.__err ?? threw(el) ?? ""}`).replace(/<script\b[\s\S]*?<\/script>/g, "")
    return { html, text: visible(html) }
  }
  const detailsOf = (html: string) => { const at = html.indexOf(">Property Details<"); return at < 0 ? "" : visible(elementAt(html, html.lastIndexOf("<section", at))) }
  const REPEATED = /Bedrooms|Bathrooms|Square Feet|Year Built|MLS/
  const full = await listingPage({ lot_size: 8400, lot_size_unit: "square_feet", hoa_dues: 85, has_pool: true, has_solar: false, has_septic: null })
  const bareLogo = await listingPage({}, [sim(2)], { logo_url: null })
  check("OI-W160-13 control — the same listing page with no logo on file is held", /This page is on hold/.test(bareLogo.text) && !bareLogo.text.includes("342 Lantern Point Road"))
  check("WJ2 POSITIVE CONTROL: the page renders, the four tiles stand, and the repeat finder flags the old table", full.text.includes("342 Lantern Point Road") && ["Bedrooms", "Bathrooms", "Sq Ft", "Year Built"].every((l) => full.text.includes(l)) && REPEATED.test("Property Details Bedrooms 3"))
  check("WJ2 NEGATIVE (red at base: four tile facts and the MLS number repeated in the table) — Property Details repeats none of them", !!detailsOf(full.html) && !REPEATED.test(detailsOf(full.html)), detailsOf(full.html))
  check("WJ2 NEGATIVE (red at base: not read) — it lists what is stored and not shown above: type, lot, monthly HOA dues, pool; nothing for a false or unset flag",
    ["Single Family", "8,400 sq ft", "$85 / month", "Pool Yes"].every((t) => detailsOf(full.html).includes(t)) && !/Solar|Septic/.test(detailsOf(full.html)), detailsOf(full.html))
  check("WJ2 NEGATIVE (red at base: hero, table and footer) — the MLS number is on the page once, in the footer's listing line",
    occurrences(full.text, "PW2401038") === 1 && full.text.includes("MLS Listing #PW2401038"), occurrences(full.text, "PW2401038"))
  const bare = await listingPage({ property_type: null, lot_size: 2, lot_size_unit: null, hoa_dues: 0 })
  check("WJ2 NEGATIVE (red at base) — with nothing left to add (a lot with no unit is not stated) the section does not render", bare.text.includes("342 Lantern Point Road") && !bare.text.includes("Property Details"), detailsOf(bare.html))

  // PIN MOVED (round two, scores-p9/score-W3l.md): WAS estimate → agent → request with the estimate beside the rail. The
  // calculator came before the agent card and the form at 390; the requests now come first and the estimate spans below them.
  section("WJ5 · the requests before the estimate")
  const tagWith = (html: string, attr: string) => classOf(new RegExp(`<[a-z]+\\b[^>]*${attr}[^>]*>`).exec(html)?.[0] ?? "")
  const two = await listingPage({}, [sim(2), sim(3)])
  check("WJ5: the estimate spans the grid, one similar home or two", [full, two].every((p) => tagWith(p.html, "data-listing-estimate").includes("lg:col-span-3")))
  // PIN MOVED (wave 159 round QZ, lane XF): WAS "spans with one similar home, col-span-2 beside a taller rail with two". The
  // similar homes left the third column for a full-width row of their own (wave159-xf XF2), so there is no rail to stand
  // beside: the band spans the grid whatever the count.
  check("WJ5: the request band spans the grid, one similar home or two", [full, two].every((p) => tagWith(p.html, "data-listing-contact-band").includes("lg:col-span-3") && !tagWith(p.html, "data-listing-contact-band").includes("lg:col-span-2")))
  for (const [tag, p] of [["one", full], ["two", two]] as const) {
    const grid = p.html.search(/<div\b[^>]*class="[^"]*\bgrid-cols-1 lg:grid-cols-3\b/)
    const kids = childrenOf(elementAt(p.html, grid)).map((k) => classOf(openTagAt(k, 0)))
    const at = (s: string) => p.html.indexOf(s)
    check(`WJ5 NEGATIVE (red at 5f3edabf3: the calculator before the agent card and form) (${tag}) — every block placed; agent → request → estimate → similar`,
      kids.length >= 5 && kids.every((c) => c.some((x) => /^lg:col-(?:start|span)-/.test(x)) && c.some((x) => /^lg:row-start-/.test(x))) && at("Calculate") >= 0 && at("data-listing-agent-card") < at('id="schedule"') && at('id="schedule"') < at("Calculate") && at("Calculate") < at("data-similar-listings"), kids.map((c) => c.filter((x) => x.startsWith("lg:")).join(" ")))
  }

  section("WJ7 · the header is the agent page's brand bar")
  const barOf = (html: string) => elementAt(html, html.search(/<header\b[^>]*data-listing-brokerage-bar/))
  const sited = await listingPage({}, [sim(2)], { slug: "larkhaven", status: "active", deleted_at: null })
  const gone = await listingPage({}, [sim(2)], { slug: "larkhaven", status: "archived", deleted_at: null })
  check("WJ7 NEGATIVE (red at 5f3edabf3: the bare name) — the header carries the brokerage's mark, name and color, and links to its site", /<img\b[^>]*src="https:\/\/cdn\.example\.test\/logo\.png"/.test(barOf(sited.html)) /* RULE MOVED BY THE OWNER (OI-W160-13): a served page always has a logo, so the mark is the logo image, not the initials tile */ && visible(barOf(sited.html)).includes("Larkhaven Realty Group") && /border-top-color:#1f4e5f/i.test(openTagAt(barOf(sited.html), 0)) && /data-listing-brokerage-site=""/.test(barOf(sited.html)), barOf(sited.html).slice(0, 300))
  check("WJ7 (fail closed): an archived brokerage is named with no link to its site", visible(barOf(gone.html)).includes("Larkhaven Realty Group") && !/data-listing-brokerage-site/.test(barOf(gone.html)))
  check("WJ7: both pages draw it with the one component", ["app/p/[agentSlug]/page.tsx", "app/listings/[listingId]/page.tsx"].every((f) => /<BrokerageBrand\b/.test(code(f))))

  section("WJ9 · one remaining fact is a tile")
  const one = await listingPage()
  check("WJ9 NEGATIVE (red at 5f3edabf3: a one-row section) — the lone fact is a tile and there is no section", /data-listing-lone-fact/.test(one.html) && visible(elementAt(one.html, one.html.search(/<div\b[^>]*data-listing-tiles/))).includes("Single Family") && !one.text.includes("Property Details"), detailsOf(one.html))
  check("WJ9: with two or more the section stands and no tile is added; with none, neither", !!detailsOf(full.html) && !/data-listing-lone-fact/.test(full.html) && !/data-listing-lone-fact/.test(bare.html))

  section("WJ10 · the page's text links")
  const linkWith = (html: string, words: string) => [...html.matchAll(/<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<\/a>/g)].map((m) => m[0]).find((a) => visible(a).includes(words)) ?? ""
  check("WJ10 NEGATIVE (red at 5f3edabf3) — \"Request a showing to see it in person\" is 44 px", narrowTall(classOf(openTagAt(linkWith(one.html, "to see it in person"), 0))))
  check("WJ10 NEGATIVE (red at 5f3edabf3) — \"See the home\" has a 44 px row", /<p class="[^"]*\bmin-h-11\b[^"]*">See the home/.test(one.html))

  section("WJ8 · WJ10 · WJ11 · the forms")
  for (const [file, name, tag, props] of forms) {
    const M = await load(file)
    const html = fn(M, name) ? render(h(M[name], props)) : ""
    const labels = [...html.matchAll(/<label\b[^>]*data-slot="label"[^>]*>/g)].map((m) => m[0])
    check(`WJ8 NEGATIVE (red at 5f3edabf3: labels flush on their inputs) (${tag}) — every field label has a 6 px gap`, labels.length >= 4 && labels.every((l) => classOf(l).includes("mb-1.5")), labels.length)
    const block = classOf(/<div\b[^>]*data-consent-component=[^>]*>/.exec(html)?.[0] ?? "")
    check(`WJ10 NEGATIVE (red at 5f3edabf3) (${tag}) — the legal links are drawn as targets; Terms is at least 44 px wide`, block.includes("[&amp;_[data-terms-link]]:min-w-11") && block.includes("[&amp;_[data-privacy-notice-link]]:border"), block.join(" "))
  }
  const fieldset = /<fieldset\b[^>]*>(?=<legend[^>]*>Are you currently)/.exec(render(h((await load(forms[0][0]))[forms[0][1]], forms[0][3])))?.[0] ?? ""
  check("WJ11 NEGATIVE (red at 5f3edabf3: a rule running out of the question) — the representation group draws no top border", !!fieldset && !classOf(fieldset).includes("border-t"), fieldset)

  const calc = [...full.html.matchAll(/<input\b[^>]*inputMode="decimal"[^>]*>/gi)].map((m) => m[0])
  const calcBtn = /<button\b[^>]*>(?=Calculate<)/.exec(full.html)?.[0] ?? ""
  check("WJ3 NEGATIVE (red at base: ~30 px) — the calculator's inputs and its button are 44 px on a phone", calc.length >= 5 && calc.every((t) => narrowTall(classOf(t))) && narrowTall(classOf(calcBtn)), { inputs: calc.length, btn: classOf(calcBtn).join(" ") })

  // ═══ WJ6 ═══
  section("WJ6 · this guard runs in the chain")
  const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return {} } })() as { scripts?: Record<string, string> }
  const steps = (c: string) => c.split("&&").map((s) => s.trim().replace(/^npm run (?:-s )?/, ""))
  const ok = (c: string) => { const s = steps(c); return s.filter((x) => x === "test:wave159-wj").length === 1 && s.indexOf("test:wave159-vf") >= 0 && s.indexOf("test:wave159-wj") > s.indexOf("test:wave159-vf") }
  check("WJ6 POSITIVE CONTROL: the rule refuses a missing, doubled or early step", !ok("npm run test:wave159-vf") && !ok("npm run test:wave159-wj && npm run test:wave159-vf") && !ok("npm run test:wave159-vf && npm run test:wave159-wj && npm run test:wave159-wj") && ok("npm run test:wave159-vf && npm run test:x && npm run test:wave159-wj"))
  check("WJ6 NEGATIVE (red at base) — test:wave159-wj runs this file; the chain runs it once, after vf", /tsx scripts\/wave159-wj-guard\.ts/.test(pkg.scripts?.["test:wave159-wj"] ?? "") && ok(pkg.scripts?.guard ?? ""))

  console.log(`\nWAVE159-WJ: ${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => { console.error(e); console.log(`\nWAVE159-WJ: ${passed} passed, ${failed + 1} failed`); process.exit(1) })
