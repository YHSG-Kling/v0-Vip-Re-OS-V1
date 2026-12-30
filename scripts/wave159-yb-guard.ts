#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
/**
 * WAVE 159 ROUND QZ, screen pass 11 — LANE YB: the five public plans the counsel label holds (scores-p10/score-G5.md). The
 * label and every disclosure are OWNER-held and asserted unchanged; the other dimensions are fixed here.
 *   YB1  agent page header: two buttons (the first direct contact, the way to the form), the rest text links, all 44 px
 *   YB2  agent page: the listings and the brokerage are one column (no blank space beside a two-line card)
 *   YB3  consent words 14 px at every width in the full foreground; a wrapped legend stays inside its box
 *   YB4  listing page: a shorter photo-less cover; the home-type tile is wider
 *   YB5  lead form: the brokerage's header, its color on the button, a "which home" field that is not a valuation request
 *   YB6  kiosk: "Your host" with a phone, and the home's price and facts (only for a publicly listed home)
 *   YB7  the guard chain runs this guard exactly once
 * Run:  npx tsx scripts/wave159-yb-guard.ts   (judges the tree it is run from). Harness: lane XF's (wave159-xf-guard.ts).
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
G.__YB = { React: null as any, pathname: "/", db: fakeDb({}), similar: [] as Row[], stored: STORED, railCalls: [] as Array<{ req: any; deps: any }>, rail: async () => ({ found: false, facts: null, rungsTried: [], skipped: [] }) }
const S = "globalThis.__YB"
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
  "@/lib/kernel/lead-magnets": "export async function leadMagnetConsentBrand(){ return 'Larkhaven Realty' }",
}
// Every credential-shaped variable is cleared by its SHAPE, so no provider call can leave this process (fetch is refused below
// too). By shape, not by name: a list of vendor names here would count this file as one that "names" each provider in the
// generated provider-cost-routing census (docs/operations/PROVIDER-CERTIFICATION.md).
for (const k of Object.keys(process.env)) if (/(?:_API_KEY|_AUTH_TOKEN|_ACCOUNT_SID|_SECRET_KEY|_SERVICE_ROLE_KEY|_SECRET)$/.test(k)) delete process.env[k]
G.fetch = async () => { throw new Error("no network in the YB guard") }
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
  G.__YB.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`root: ${ROOT}`)
  const CC = await load("lib/kernel/compliance/consent-component.ts")
  const LABEL = String(CC.CONSENT_COUNSEL_REVIEW_LABEL ?? "")
  const BRAND = "#1d4ed8"
  const brokerageRow = { id: "b1", name: "Larkhaven Realty", phone: "(850) 555-0142", email: "hello@larkhaven.example", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, primary_color: BRAND, slug: "larkhaven", widget_enabled: false, status: "active", deleted_at: null }
  const page = async (mod: any, args: any) => {
    const el = fn(mod, "default") ? await quiet(() => mod.default(args)) : null
    return el && !threw(el) ? render(el).replace(/<script\b[\s\S]*?<\/script>/g, "") : `NOT RENDERED ${mod?.__err ?? threw(el) ?? ""}`
  }
  const anchors = (html: string) => [...html.matchAll(/<a\b[^>]*>(?:(?!<\/a>)[\s\S])*<\/a>/g)].map((m) => ({ tag: openTagAt(m[0], 0), text: visible(m[0]) }))
  const isButton = (tag: string) => /data-slot="button"/.test(tag) && !/data-variant="link"/.test(tag)

  section("YB1 · YB2 · the agent page")
  const P = await load("app/p/[agentSlug]/page.tsx")
  const agentPage = async (phone: string | null) => {
    G.__YB.db = fakeDb({
      agents: [{ id: "a1", public_slug: "jordan-reyes", user_id: "u1", brokerage_id: "b1", license_number: null, license_state: null, photo_url: null, bio: null, specializations: null, years_experience: 4, phone_mobile: phone, phone_office: null, total_sales_lifetime: null }],
      users: [{ id: "u1", first_name: "Jordan", last_name: "Reyes", email: "jordan@larkhaven.example", phone: null }], brokerages: [brokerageRow],
      listings: [{ id: uuid(6), agent_id: "a1", address: "9 Osprey Lane", city: "Port Wren", state: "FL", list_price: 389000, bedrooms: 2, bathrooms: 2, sqft: 1320, status: "active", deleted_at: null, primary_photo_url: null }], agent_reviews: [],
    })
    return page(P, { params: Promise.resolve({ agentSlug: "jordan-reyes" }) })
  }
  const ag = await agentPage("(850) 555-0188"), noPhone = await agentPage(null)
  brokerageRow.logo_url = null as never
  const bareAgent = await agentPage(null)
  brokerageRow.logo_url = "https://cdn.example.test/logo.png" as never
  check("OI-W160-13 control — the same agent page with no logo on file is held", /This page is on hold/.test(bareAgent) && !bareAgent.includes("9 Osprey Lane"))
  const header = (x: string) => x.slice(x.indexOf("<h1"), x.indexOf("</section>", x.indexOf("<h1")))
  const acts = anchors(header(ag))
  const buttons = (l: typeof acts) => l.filter((a) => isButton(a.tag)).map((a) => a.text)
  check("YB1 POSITIVE CONTROL: the header offers all four actions", ["Call Jordan", "Email Jordan", "Send Jordan a message", "What's My Home Worth?"].every((t) => acts.some((a) => a.text === t)), acts.map((a) => a.text))
  check("YB1 NEGATIVE (red at base: four equal buttons) — two buttons, Call and Send a message; Email and the home-value page are text links",
    JSON.stringify(buttons(acts)) === JSON.stringify(["Call Jordan", "Send Jordan a message"]) && acts.filter((a) => !isButton(a.tag)).every((a) => classOf(a.tag).includes("underline")), buttons(acts))
  check("YB1 NEGATIVE (red at base: ~32 px) — every header action is at least 44 px tall", acts.length === 4 && acts.every((a) => classOf(a.tag).includes("min-h-11")), acts.map((a) => classOf(a.tag).join(" ").slice(-60)))
  const np = anchors(header(noPhone))
  check("YB1 NEGATIVE (no phone) — Email becomes the filled button, once", JSON.stringify(buttons(np)) === JSON.stringify(["Email Jordan", "Send Jordan a message"]) && np.filter((a) => a.text === "Email Jordan").length === 1, np.map((a) => a.text))
  const asideAt = ag.indexOf("<aside"), aside = elementAt(ag, asideAt)
  check("YB2 POSITIVE CONTROL: the band holds the listing and the brokerage", visible(aside).includes("9 Osprey Lane") && visible(aside).includes("Brokerage"), visible(aside).slice(0, 200))
  check("YB2 NEGATIVE (red at base: a three-column band, blank under the two-line brokerage card) — the band is one column",
    !!aside && !/(?:^|\s)(?:sm|md|lg|xl):(?:grid-cols-\d|col-span-\d)(?=\s|$)/.test([openTagAt(aside, 0), ...childrenOf(aside).map((c) => openTagAt(c, 0))].map((t) => classOf(t).join(" ")).join(" ")), openTagAt(aside, 0))

  section("YB3 · the consent words")
  const forms: Array<[string, string, Row]> = [
    ["app/p/[agentSlug]/profile-lead-capture-form.tsx", "ProfileLeadCaptureForm", { agentId: "a1", agentUserId: "u1", brokerageId: "b1", agentName: "Jordan Reyes", brand: BRAND, consentBrandName: "Larkhaven Realty" }],
    ["app/listings/[listingId]/public-showing-form.tsx", "PublicShowingForm", { listingId: uuid(9), sessionToken: "t" }],
    ["app/listings/[listingId]/public-info-form.tsx", "PublicInfoForm", { listingId: uuid(9) }],
  ]
  for (const [file, name, props] of forms) {
    const M = await load(file)
    const html = fn(M, name) ? render(h(M[name], props)) : `NOT RENDERED ${M?.__err ?? ""}`
    const block = consentBlock(html), cls = classOf(openTagAt(block, 0))
    check(`YB3 POSITIVE CONTROL (${name}; OWNER, unchanged): the label, both links, nothing folded away`, !!LABEL && visible(block).includes(LABEL) && /data-terms-link/.test(block) && !/<details\b/.test(block), visible(block).slice(0, 120))
    check(`YB3 NEGATIVE (${name}; red at base: 12 px on a phone, 80% ink) — 14 px at every width, full foreground`,
      cls.includes("text-sm") && !cls.includes("text-xs") && cls.includes("text-foreground") && !cls.includes("text-foreground/80"), cls)
  }
  const CB = await load("app/components/forms/ConsentBoxes.tsx")
  const cb = fn(CB, "ConsentBoxes") ? render(h(CB.ConsentBoxes, { door: "web_form", brandName: "Larkhaven Realty", value: CC.EMPTY_CONSENT_VALUE, onChange: () => {} })) : ""
  const legend = classOf(/<legend\b[^>]*>/.exec(cb)?.[0] ?? ""), fieldset = classOf(/<fieldset\b[^>]*>/.exec(cb)?.[0] ?? "")
  check("YB3 POSITIVE CONTROL: the boxes and their legend render inside one fieldset", legend.length > 0 && fieldset.length > 0 && /data-consent-box=/.test(cb))
  check("YB3 NEGATIVE (red at base: a two-line legend straddled the border at 1440) — the legend sits inside the box and the choices clear it",
    legend.includes("float-left") && legend.includes("w-full") && fieldset.some((c) => /label\]:clear-left$/.test(c)), { legend, fieldset })

  section("YB4 · the listing page")
  const LP = await load("app/listings/[listingId]/page.tsx")
  G.__YB.db = fakeDb({ listings: [{ id: uuid(9), address: "342 Lantern Point Road", city: "Port Wren", state: "FL", zip: "34203", list_price: 758000, bedrooms: 3, bathrooms: 3, sqft: 2940, description: "A home.", property_type: "single_family", year_built: 2010, mls_number: "PW1", status: "active", agent_id: null, brokerage_id: "b1", go_live_date: null, deleted_at: null }], listing_media: [], brokerages: [brokerageRow] })
  const lp = await page(LP, { params: Promise.resolve({ listingId: uuid(9) }), searchParams: Promise.resolve({}) })
  const hero = classOf(openTagAt(lp, lp.search(/<div\b[^>]*data-listing-hero-frame/)))
  const px = (p: string) => Number(hero.map((c) => new RegExp(`^${p}h-\\[(\\d+)px\\]$`).exec(c)?.[1]).find(Boolean) ?? NaN)
  check("YB4 POSITIVE CONTROL: the listing renders its photo-less cover and the home-type tile", px("") > 0 && /data-listing-lone-fact/.test(lp) && visible(lp).includes("Single Family"), hero)
  check("YB4 NEGATIVE (red at base: 340 px of flat color) — the cover with no photo is at most 300 px, 200 px from lg", px("") <= 300 && px("lg:") <= 200, hero)
  const tiles = classOf(/<div\b[^>]*data-listing-tiles[^>]*>/.exec(lp)?.[0] ?? "")
  check("YB4 NEGATIVE (red at base: five equal columns wrapped \"Single Family\") — the fifth column is wider", tiles.some((c) => /^sm:grid-cols-\[repeat\(4,.*1\.[2-9]fr\)\]$/.test(c)), tiles)

  section("YB5 · the lead form")
  const F = await load("app/forms/[slug]/page.tsx")
  G.__YB.db = fakeDb({ lead_capture_forms: [{ id: "f1", name: "Ask us about a home", slug: "larkhaven-ask", is_active: true, fields: [{ key: "email", label: "Email", type: "email", required: true }], brokerage_id: "b1", agent_id: null }], brokerages: [brokerageRow] })
  const lead = await page(F, { params: Promise.resolve({ slug: "larkhaven-ask" }) })
  check("YB5 POSITIVE CONTROL: the page renders the form and the label", visible(lead).includes("Ask us about a home") && visible(lead).includes(LABEL), visible(lead).slice(0, 160))
  const bar = elementAt(lead, lead.search(/<header\b[^>]*data-form-brand/))
  check("YB5 NEGATIVE (red at base: one grey text line) — the brokerage's header: its mark, its color, its website",
    visible(bar).includes("Larkhaven Realty") && /<img\b[^>]*src="https:\/\/cdn\.example\.test\/logo\.png"/.test(bar) /* RULE MOVED BY THE OWNER (OI-W160-13): a served page always has a logo, so the mark is the logo image, not the initials tile */ && new RegExp(`border-top-color:${BRAND}`, "i").test(bar) && /href="\/site\/larkhaven"/.test(bar), bar.slice(0, 300))
  const submit = /<button\b[^>]*type="submit"[^>]*>/.exec(lead)?.[0] ?? ""
  check("YB5 NEGATIVE (red at base: the platform's color) — the button wears the brokerage's color", new RegExp(`background-color:${BRAND}`, "i").test(submit), submit.slice(0, 200))
  const fx = blankComments(raw("scripts/preview/fixtures.ts"))
  const block = /slug: "larkhaven-ask"[\s\S]*?thank_you_message/.exec(fx)?.[0] ?? ""
  check("YB5 POSITIVE CONTROL (the code that decides it): a submitted property_address is read as a valuation request, and the whole submission is stored",
    /"property_address" in input\.submissionData/.test(code("lib/kernel/lead-magnets.ts")) && /submission_data:\s*input\.submissionData/.test(code("lib/kernel/lead-magnets.ts")))
  check("YB5 NEGATIVE (red at base: no field for which home) — the fixture's form asks it, optionally, under a key that is not property_address",
    /label: "Which home or address\? \(optional\)"/.test(block) && !/key: "(?:property_)?address"/.test(block) && !/Which home[^}]*required: true/.test(block), block.slice(0, 400))

  section("YB6 · the kiosk")
  const OH = await load("app/actions/seller-open-house.ts")
  const K = await load("app/open-house/[eventId]/signin/sign-in-kiosk.tsx")
  const E = uuid(3)
  const kiosk = async (status: string, own: string | null) => {
    G.__YB.db = fakeDb({
      open_house_events: [{ id: E, event_date: "2099-06-18", start_time: "13:00:00", end_time: "15:00:00", timezone: "America/New_York", status: "scheduled", brokerage_id: "b1", agent_id: "a1", event_type: "public",
        listings: { id: uuid(1), address: "214 Heron Bay Drive", city: "Port Wren", state: "FL", status, deleted_at: null, list_price: 758000, bedrooms: 3, bathrooms: 3, sqft: 2940, brokerages: { name: "Larkhaven Realty", primary_color: BRAND, phone: "(850) 555-0142" } } }],
      agents: [{ id: "a1", user_id: "u1", photo_url: null, phone_office: null, phone_mobile: own }], users: [{ id: "u1", first_name: "Darius", last_name: "Kemp", phone: null }], global_settings: [],
    })
    const ev = fn(OH, "getOpenHouseEventPublic") ? await quiet(() => OH.getOpenHouseEventPublic(E)) : null
    const html = ev && !threw(ev) && fn(K, "SignInKiosk") ? render(h(K.SignInKiosk, { event: ev })) : `NOT RENDERED ${threw(ev) ?? ""}`
    return elementAt(html, html.indexOf("<header"))
  }
  const office = await kiosk("active", null), own = await kiosk("active", "(850) 555-0188"), hidden = await kiosk("listing_signed", null)
  check("YB6 POSITIVE CONTROL: the header renders the home and the host", visible(office).includes("214 Heron Bay Drive") && visible(office).includes("Darius Kemp"), visible(office))
  check("YB6 NEGATIVE (red at base: initials and a name only) — \"Your host\" with a number to call: the agent's own, else the office's, said as such",
    visible(office).includes("Your host") && office.includes('href="tel:(850) 555-0142"') && visible(office).includes("(office)") && own.includes('href="tel:(850) 555-0188"') && !visible(own).includes("(office)"), visible(office))
  check("YB6 NEGATIVE (red at base: no price or size) — the header states the home's price, beds, baths and square feet", visible(office).includes("$758,000 · 3 bd · 3 ba · 2,940 sqft"), visible(office))
  check("YB6 POSITIVE (fail closed): a home the public site does not show states none of its facts", visible(hidden).includes("214 Heron Bay Drive") && !/758,000|2,940/.test(hidden), visible(hidden))

  section("YB7 · this guard runs in the chain")
  const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return {} } })() as { scripts?: Record<string, string> }
  const once = (c: string) => c.split("&&").map((s) => s.trim().replace(/^npm run (?:-s )?/, "")).filter((x) => x === "test:wave159-yb").length === 1
  check("YB7 POSITIVE CONTROL: the rule refuses a missing or doubled step", !once("npm run test:wave159-xg") && !once("npm run test:wave159-yb && npm run test:wave159-yb") && once("npm run test:wave159-yb"))
  check("YB7 NEGATIVE (red at base) — test:wave159-yb runs this file, and the chain runs it exactly once", /tsx scripts\/wave159-yb-guard\.ts/.test(pkg.scripts?.["test:wave159-yb"] ?? "") && once(pkg.scripts?.guard ?? ""))

  console.log(`\nWAVE159-YB: ${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => { console.error(e); console.log(`\nWAVE159-YB: ${passed} passed, ${failed + 1} failed`); process.exit(1) })
