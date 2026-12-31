#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
/**
 * WAVE 159 ROUND QZ — LANE SE: the PUBLIC pages, as a home buyer meets them (screen pass 5), and the floating launchers.
 *
 *   SE1  the open-house kiosk prints the event's OWN day and 12-hour times, the same in every time zone (no hydration split),
 *        and an open house that is over takes no sign-in and offers a private showing through the listing's own request
 *   SE2  the agent page: every action IS its link (no <button> inside an <a> — the capture's dead "Email"), Email only with a
 *        published address, no reply-time promise, listing covers instead of nothing, the form in the wide column, and the
 *        page's end clears the chat bubble
 *   SE3  the listing page: ONE contact card (a showing or a question) and so ONE consent block, the notice link once, a titled
 *        "Photos coming soon" hero and similar-home covers instead of an icon and a grey box, two-letter agent initials
 *   SE4  the tenant website: titled covers, two-letter initials, a primary action, an empty site that says so and gives a next
 *        step, 12-hour event times, and the footer's links clear of the bubble
 *   SE5  the public lead form says who replies and how to reach them now — and promises no reply time
 *   SE6  nothing of the dashboard shell floats over a page: the mic is the header's at every width
 *
 * Run:  npx tsx scripts/wave159-se-guard.ts            (W159SE_ROOT=<tree> to judge another tree — red-at-base runs)
 * Every NEGATIVE is red at base-qz5 and green on the branch; every POSITIVE CONTROL holds on both.
 */
process.env.TZ = "America/New_York" // a US tablet: the zone that printed the open house one day early
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159SE_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── a fake service client: whole rows (embeds seeded IN the row), eq / neq / in / is / not-is / gte / lte filters ─────────────
type Row = Record<string, any>
type Op = [string, string, unknown]
function fakeDb(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const filters: Op[] = []
    let single: "none" | "maybe" | "one" = "none"
    let lim: number | null = null
    const run = () => {
      const rows = (tables[table] ?? []).filter((r) => filters.every(([op, col, v]) =>
        op === "eq" ? r[col] === v : op === "neq" ? r[col] !== v : op === "is" ? (r[col] ?? null) === v : op === "notis" ? (r[col] ?? null) !== v
          : op === "gte" ? r[col] != null && String(r[col]) >= String(v) : op === "lte" ? r[col] != null && String(r[col]) <= String(v) : (v as unknown[]).includes(r[col])))
      const out = lim === null ? rows : rows.slice(0, lim)
      if (single !== "none") return { data: out[0] ?? null, error: single === "one" && !out[0] ? { message: "no rows", code: "PGRST116" } : null }
      return { data: out, error: null, count: out.length }
    }
    const b: any = {
      select: () => b, order: () => b, or: () => b, range: () => b, filter: () => b, ilike: () => b, contains: () => b, overlaps: () => b, match: () => b,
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
G.__SE = { React: null as any, pathname: "/", db: fakeDb({}), similar: [] as Row[] }
const S = "globalThis.__SE"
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
  // The listing page's actions: the similar homes this guard seeds, nothing else (a stub that returned { ok:false } is not an array).
  "@/app/actions/listing-landing": `export async function getLandingPageBySlug(){ return null }; export async function getNeighborhoodData(){ return null }; export async function getSimilarListings(){ return ${S}.similar }; export async function incrementLandingPageViews(){}; export async function logLandingSession(){}; export async function trackCtaClick(){}; export async function getListingConsentBrand(){ return null }; export async function submitShowingRequest(){ return { success: false, error: 'guard stub' } }; export async function submitListingInquiry(){ return { success: false, error: 'guard stub' } }`,
  "@/lib/ai/models": "const no = async () => { throw new Error('model seam') }; export const generateTextRouted = no; export const generateObjectRouted = no; export function selectModelForTask(){ return { model: 'fixture' } }",
}
for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "RESEND_API_KEY", "STRIPE_SECRET_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "AI_GATEWAY_API_KEY", "SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[k]
G.fetch = async () => { throw new Error("no network in the SE guard") }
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
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}
const threw = (x: any): string | null => (x && typeof x === "object" && "__threw" in x ? String(x.__threw) : null)

/** A <button> inside an <a>: a control with no handler of its own that a keyboard reaches twice (the capture's dead control). */
const BUTTON_IN_LINK = /<a\b[^>]*>(?:(?!<\/a>)[\s\S])*?<button\b/
const uuid = (n: number) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__SE.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`root: ${ROOT}${AT_BASE ? "  (judging ANOTHER tree)" : ""}`)

  // ═══ SE1 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SE1 · the open-house kiosk: the event's own day, 12-hour times, one string in every zone, and an ended state")
  const OH = await load("app/actions/seller-open-house.ts")
  const KIOSK = await load("app/open-house/[eventId]/signin/sign-in-kiosk.tsx")
  const L_PUBLIC = uuid(1), L_DRAFT = uuid(2), E_PAST = uuid(3), E_SOON = uuid(4), E_PAST_DRAFT = uuid(5)
  const home = (id: string, status: string) => ({ id, address: "214 Heron Bay Drive", city: "Port Wren", state: "FL", status, deleted_at: null, brokerages: { name: "Larkhaven Realty" } })
  const event = (id: string, date: string, listings: Row) => ({ id, event_date: date, start_time: "13:00:00", end_time: "15:00:00", timezone: "America/New_York", status: "scheduled", brokerage_id: "b1", agent_id: "a1", event_type: "public", listing_id: listings.id, listings })
  G.__SE.db = fakeDb({
    // 2026-12-17 is the fixture's open house (scripts/preview/fixtures.ts day(3)) — a Thursday, over since that afternoon.
    open_house_events: [event(E_PAST, "2026-12-17", home(L_PUBLIC, "active")), event(E_SOON, "2099-06-18", home(L_PUBLIC, "active")), event(E_PAST_DRAFT, "2026-12-17", home(L_DRAFT, "draft"))],
    agents: [{ id: "a1", user_id: "u1", photo_url: null }],
    users: [{ id: "u1", first_name: "Jordan", last_name: "Reyes" }],
    global_settings: [{ brokerage_id: "b1", app_name: null, app_logo_url: null, primary_color: "#1d4ed8" }],
  })
  const getEvent = fn(OH, "getOpenHouseEventPublic")
  const kiosk = async (id: string): Promise<{ html: string; text: string; ev: any }> => {
    const ev = getEvent ? await quiet(() => getEvent(id)) : null
    const html = ev && !threw(ev) && fn(KIOSK, "SignInKiosk") ? render(h(KIOSK.SignInKiosk, { event: ev })) : `NOT RENDERED ${OH?.__err ?? KIOSK?.__err ?? threw(ev) ?? "no event"}`
    return { html, text: visible(html), ev }
  }
  const past = await kiosk(E_PAST), soon = await kiosk(E_SOON), pastDraft = await kiosk(E_PAST_DRAFT)
  const dateLine = (x: { html: string }) => visible(/<time\b[\s\S]*?<\/p>/.exec(x.html)?.[0] ?? /Larkhaven Realty[\s\S]{0,400}?<\/p>\s*<p[^>]*>([\s\S]*?)<\/p>/.exec(x.html)?.[1] ?? "")
  check("SE1 POSITIVE CONTROL: the kiosk renders from the real loader (getOpenHouseEventPublic → SignInKiosk) and prints the home's street", past.text.includes("214 Heron Bay Drive") && soon.text.includes("214 Heron Bay Drive"), past.text.slice(0, 200))
  check("SE1 NEGATIVE (red at base: \"Wednesday, December 16\" in a US zone) — the kiosk prints the event's own day, Thursday, December 17",
    past.text.includes("Thursday, December 17") && !past.text.includes("December 16"), dateLine(past))
  check("SE1 NEGATIVE (red at base: \"13:00 – 15:00\") — its times are 12-hour, the period once, with the event's zone: 1:00 – 3:00 PM EST",
    past.text.includes("1:00 – 3:00 PM EST") && !/\b13:00\b|\b15:00\b/.test(past.text), dateLine(past))
  // The hydration proof: the same props, rendered in a second zone, print the same date line — nothing on the page asks the
  // browser's zone. (At base the browser formatted `event_date` itself: New York and Auckland disagree by a day.)
  const lineNY = dateLine(soon)
  process.env.TZ = "Pacific/Auckland"
  const lineNZ = soon.ev && !threw(soon.ev) && fn(KIOSK, "SignInKiosk") ? dateLine({ html: render(h(KIOSK.SignInKiosk, { event: soon.ev })) }) : "NOT RENDERED"
  process.env.TZ = "America/New_York"
  check("SE1 NEGATIVE (red at base: the server and a browser in another zone printed different days — the capture's hydration error) — the date line is the same string in New York and in Auckland",
    lineNY !== "" && lineNY === lineNZ && /Thursday, June 18/.test(lineNY), { lineNY, lineNZ })
  const SIGN_IN = /data-consent-component=|>Sign In</
  check("SE1 POSITIVE CONTROL: the sign-in finder sees the live kiosk's form (a future open house still takes sign-ins: the consent block and Sign In)",
    SIGN_IN.test(soon.html) && soon.text.includes("Sign In to Our Open House") && !/data-open-house-ended/.test(soon.html), soon.text.slice(0, 200))
  check(`SE1 NEGATIVE (red at base: an open house a week past still asked for sign-ins) — an ended open house says so and takes no sign-in`,
    /data-open-house-ended=""/.test(past.html) && past.text.includes("This open house has ended") && !SIGN_IN.test(past.html) && past.text.includes("The open house was on Thursday, December 17, 1:00 – 3:00 PM EST"),
    past.text.slice(0, 400))
  check(`SE1 NEGATIVE (red at base) — it offers a private showing through the listing's own showing request (/listings/<id>#schedule)`,
    past.html.includes(`href="/listings/${L_PUBLIC}#schedule"`) && past.text.includes("Request a private showing"), past.html.match(/href="[^"]*"/g))
  check("SE1 NEGATIVE (red at base) — with no PUBLIC listing to point to it links nowhere (a draft home is never named by a link) and says who to contact",
    /data-open-house-ended=""/.test(pastDraft.html) && !/href="\/listings\//.test(pastDraft.html) && !SIGN_IN.test(pastDraft.html) && /please contact/.test(pastDraft.text), pastDraft.text.slice(0, 300))
  const DATES = await load("lib/format/dates.ts")
  const ended = fn(DATES, "eventHasEnded")
  const at = (iso: string) => new Date(iso)
  check("SE1 NEGATIVE (red at base: no such rule) — \"ended\" is the event's own date and END time on its own zone's clock: a 1–3 PM New York open house is running at 2:59 PM, over at 3:00 PM, and an undated one never ends",
    !!ended && ended({ date: "2026-12-17", endTime: "15:00:00", timeZone: "America/New_York" }, at("2026-12-17T20:00:00Z")) === true
      && ended({ date: "2026-12-17", endTime: "15:00:00", timeZone: "America/New_York" }, at("2026-12-17T19:59:00Z")) === false
      && ended({ date: null, endTime: "15:00" }, at("2030-01-01T00:00:00Z")) === false)
  check("SE1 NEGATIVE (red at base) — with no zone of its own an event ends only once its day is over everywhere on earth (UTC−12), never on the reader's guess",
    !!ended && ended({ date: "2026-12-17", endTime: null, timeZone: null }, at("2026-12-18T11:00:00Z")) === false && ended({ date: "2026-12-17", endTime: null, timeZone: null }, at("2026-12-18T12:00:00Z")) === true)

  // ═══ SE2 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SE2 · the agent page: actions that are links, an honest promise, covers, the form in the wide column, the end clear of the bubble")
  check("SE2 POSITIVE CONTROL: the finder flags a <button> inside an <a> (the capture's dead \"Email\") and passes an action that IS its link",
    BUTTON_IN_LINK.test(`<a href="mailto:j@x.example"><button class="inline-flex">Email</button></a>`) && !BUTTON_IN_LINK.test(`<a class="inline-flex" href="mailto:j@x.example">Email Jordan</a><button>Other</button>`))
  const agentTables = (email: string | null) => ({
    agents: [{ id: "a1", public_slug: "jordan-reyes", user_id: "u1", brokerage_id: "b1", license_number: "SL3401", license_state: "FL", photo_url: null, bio: "Port Wren native; I help first-time buyers and downsizers.", specializations: null, years_experience: 9, phone_mobile: "(850) 555-0188", phone_office: null, total_sales_lifetime: null, listings_active: 2 }],
    users: [{ id: "u1", first_name: "Jordan", last_name: "Reyes", email, phone: null }],
    brokerages: [{ id: "b1", name: "Larkhaven Realty", phone: "(850) 555-0142", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, primary_color: "#1d4ed8", slug: "larkhaven", widget_enabled: true }],
    listings: [
      { id: uuid(6), agent_id: "a1", address: "214 Heron Bay Drive", city: "Port Wren", state: "FL", list_price: 425000, bedrooms: 3, bathrooms: 2, sqft: 1850, status: "active", deleted_at: null, primary_photo_url: null },
      { id: uuid(7), agent_id: "a1", address: "9 Osprey Lane", city: "Port Wren", state: "FL", list_price: 389000, bedrooms: 2, bathrooms: 2, sqft: 1320, status: "active", deleted_at: null, primary_photo_url: null },
    ],
    agent_reviews: [],
  })
  const P = await load("app/p/[agentSlug]/page.tsx")
  const agentPage = async (email: string | null) => {
    G.__SE.db = fakeDb(agentTables(email))
    const el = fn(P, "default") ? await quiet(() => P.default({ params: Promise.resolve({ agentSlug: "jordan-reyes" }) })) : null
    const html = el && !threw(el) ? render(el) : `NOT RENDERED ${P?.__err ?? threw(el) ?? ""}`
    return { html, text: visible(html) }
  }
  const ag = await agentPage("jordan@larkhaven.example"), agNoMail = await agentPage(null)
  check("SE2 POSITIVE CONTROL: the real /p page renders for the seeded agent (name, brokerage, both listings)", ag.text.includes("Jordan Reyes") && ag.text.includes("Larkhaven Realty") && ag.text.includes("9 Osprey Lane"), ag.text.slice(0, 200))
  check("SE2 NEGATIVE (red at base: Call / Email / What's My Home Worth were <button>s inside <a>s) — no button sits inside a link anywhere on the page",
    !BUTTON_IN_LINK.test(ag.html), BUTTON_IN_LINK.exec(ag.html)?.[0]?.slice(0, 200))
  check("SE2 NEGATIVE (red at base) — Email is a mailto: link to the agent's published address, named for the agent",
    /<a\b[^>]*href="mailto:jordan@larkhaven\.example"[^>]*>(?:(?!<\/a>)[\s\S])*Email Jordan/.test(ag.html), ag.html.match(/.{0,120}mailto:.{0,120}/)?.[0])
  check("SE2 POSITIVE CONTROL: with no published address there is no Email action at all (nothing to click that goes nowhere)",
    agNoMail.text.includes("Jordan Reyes") && !/mailto:/.test(agNoMail.html) && !/data-agent-email/.test(agNoMail.html), agNoMail.html.match(/.{0,60}mailto:.{0,60}/)?.[0])
  check("SE2 NEGATIVE (red at base: \"will reach out within 24 hours\") — the form promises no reply time it cannot back; it says how the agent replies",
    !/within 24 hours|within one business day/i.test(ag.text) && ag.text.includes("Jordan will reply by email or phone"), ag.text.match(/.{0,60}(24 hours|reply).{0,60}/)?.[0])
  const covers = (ag.html.match(/data-home-cover="titled"/g) ?? []).length
  check("SE2 NEGATIVE (red at base: a listing had no picture area at all) — each listing with no photo yet shows the titled cover saying \"Photos coming soon\"",
    covers === 2 && (ag.text.match(/Photos coming soon/g) ?? []).length === 2, { covers })
  // PIN MOVED (wave 159 round QZ, lane XF): WAS "the form is in the md:col-span-2 column after the aside". That layout left a
  // blank right third at 1440 (the listings ended at y≈870, the form ran to y≈1600 — scores-p10/score-F07.md), so the listings
  // and the brokerage card are now a band ACROSS the page above the form, and the form takes the whole width. The rule this
  // holds is the one SE set: the form is never in a narrow column — no column class narrower than the page sits on the form or
  // any block around it — and the listings come first (wave159-xf XF1 holds the new band).
  const asideAt = ag.html.indexOf("<aside"), formAt = ag.html.indexOf("Get in touch with Jordan"), asideEnd = ag.html.indexOf("</aside>")
  const contactAt = ag.html.indexOf('id="contact"')
  /** The classes of every element that is open at `at` (its ancestors), read from the rendered markup. */
  const ancestorClasses = (html: string, at: number): string[] => {
    const open: string[] = []
    for (const m of html.slice(0, at).matchAll(/<(\/?)([a-z][a-z0-9]*)\b([^>]*?)(\/?)>/g)) {
      if (/^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/.test(m[2]) || m[4]) continue
      if (m[1]) open.pop(); else open.push(/class="([^"]*)"/.exec(m[3])?.[1] ?? "")
    }
    return open
  }
  const NARROW = /(?:^|\s)(?:sm|md|lg|xl):col-span-[12](?:\s|$)|(?:^|\s)(?:sm|md|lg|xl):col-start-3(?:\s|$)/
  const formColumn = contactAt < 0 ? ["NO FORM"] : ancestorClasses(ag.html, contactAt).filter((c) => NARROW.test(c))
  check("SE2 POSITIVE CONTROL: the narrow-column finder flags the base layout's narrow third and its two-thirds column, and passes a full-width block",
    NARROW.test("space-y-4 md:col-start-3 md:row-start-1") && NARROW.test("md:col-span-2 md:col-start-1 md:row-start-1 space-y-6") && !NARROW.test("space-y-6") && !NARROW.test("md:col-span-3"))
  check("SE2 NEGATIVE (red at base: the form filled the narrow right third, its consent text ~1,900 px tall, beside two small cards) — the form is never in a narrow column, the listings come first (listings first on a phone)",
    asideAt >= 0 && asideEnd > asideAt && formAt > asideEnd && formColumn.length === 0 && ag.html.indexOf("9 Osprey Lane") < asideEnd, { asideAt, asideEnd, formAt, formColumn })
  const eho = ag.html.indexOf("Equal Housing Opportunity"), clear = ag.html.indexOf("data-launcher-clearance")
  check("SE2 NEGATIVE (red at base: the bubble sat on the Equal Housing line at 390, nothing left to scroll) — the launcher mounts after the footer and its clearance block ends the page",
    eho >= 0 && clear > eho && ag.html.indexOf("</footer>") < clear, { eho, clear })

  // ═══ SE3 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SE3 · the listing page: one contact card, one consent block, one notice link, a titled hero and covers")
  const LP = await load("app/listings/[listingId]/page.tsx")
  const LID = uuid(8)
  G.__SE.similar = [{ id: uuid(9), address: "40 Sandpiper Court", city: "Port Wren", state: "FL", zip: "32000", list_price: 412000, bedrooms: 3, bathrooms: 2, photo_url: null }]
  G.__SE.db = fakeDb({
    listings: [{ id: LID, address: "214 Heron Bay Drive", city: "Port Wren", state: "FL", zip: "32000", list_price: 425000, bedrooms: 3, bathrooms: 2, sqft: 1850, description: "Light-filled three-bedroom by the bay.", property_type: "single_family", year_built: 2004, mls_number: "PW-1042", status: "active", agent_id: "a1", brokerage_id: "b1", created_at: "2026-11-01T00:00:00Z", go_live_date: null, deleted_at: null }],
    listing_media: [],
    agents: [{ id: "a1", brokerage_id: "b1", user_id: "u1", profile_image_url: null }],
    users: [{ id: "u1", first_name: "Dana", last_name: "Whitfield", email: "dana@larkhaven.example", phone: "(850) 555-0199" }],
    brokerages: [{ id: "b1", name: "Larkhaven Realty", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, primary_color: "#1d4ed8" }],
  })
  const lpEl = fn(LP, "default") ? await quiet(() => LP.default({ params: Promise.resolve({ listingId: LID }), searchParams: Promise.resolve({}) })) : null
  const lpHtml = lpEl && !threw(lpEl) ? render(lpEl) : `NOT RENDERED ${LP?.__err ?? threw(lpEl) ?? ""}`
  const lpText = visible(lpHtml)
  const consentCount = (lpHtml.match(/data-consent-component=/g) ?? []).length
  check("SE3 POSITIVE CONTROL: the real listing page renders the seeded home (street, price, the agent) and its showing request", lpText.includes("214 Heron Bay Drive") && lpText.includes("$425,000") && lpText.includes("Dana Whitfield") && /id="schedule"/.test(lpHtml), lpText.slice(0, 200))
  check("SE3 NEGATIVE (red at base: two forms, two whole consent walls, the counsel marker twice) — the page carries ONE consent block",
    consentCount === 1, { consentCount })
  check("SE3 NEGATIVE (red at base) — that one card offers both requests, a showing (the open one) or a question, as a two-way switch",
    /data-listing-contact="showing"/.test(lpHtml) && /aria-pressed="true"[^>]*>Request a showing</.test(lpHtml) && /aria-pressed="false"[^>]*>Ask a question</.test(lpHtml), lpHtml.match(/.{0,80}Ask a question.{0,20}/)?.[0])
  const CARD = await load("app/listings/[listingId]/public-showing-form.tsx")
  const INFO = await load("app/listings/[listingId]/public-info-form.tsx")
  const infoHtml = fn(INFO, "PublicInfoForm") ? render(h(INFO.PublicInfoForm, { listingId: LID })) : `NOT RENDERED ${INFO?.__err ?? ""}`
  const notices = (infoHtml.match(/href="\/privacy\/request#notice"/g) ?? []).length
  check("SE3 POSITIVE CONTROL: the question form still renders its consent block (its door's own wording) — the notice finder sees that block's link",
    /data-consent-component=/.test(infoHtml) && notices >= 1, { notices })
  check("SE3 NEGATIVE (red at base: \"Privacy notice and requests\" a second time under the consent block's own link) — the question form links the notice once",
    notices === 1, { notices })
  check("SE3 POSITIVE CONTROL: the showing request renders on its own too (the card switches between two unchanged forms)",
    fn(CARD, "PublicShowingForm") ? /data-consent-component=/.test(render(h(CARD.PublicShowingForm, { listingId: LID, sessionToken: "t" }))) : false)
  check("SE3 NEGATIVE (red at base: a 540 px dark box with an empty-square icon and \"No photos available\") — with no photo the hero is the brokerage's titled cover: \"Photos coming soon\" and the way to see it in person",
    /data-listing-hero="titled"/.test(lpHtml) && !/No photos available/.test(lpText) && /Photos coming soon/.test(lpText) && /href="#schedule"[^>]*>Request a showing to see it in person</.test(lpHtml), lpText.match(/.{0,60}(Photos|No photos).{0,60}/)?.[0])
  const simAt = lpHtml.indexOf("data-similar-listings")
  const simBlock = simAt < 0 ? "" : lpHtml.slice(simAt, lpHtml.indexOf("</section>", simAt))
  check("SE3 NEGATIVE (red at base: a blank grey box) — a similar home with no photo shows the titled cover, not an empty box",
    /data-home-cover="titled"/.test(simBlock) && simBlock.includes("40 Sandpiper Court") && !/bg-gray-100/.test(simBlock), simBlock.slice(0, 300))
  check("SE3 NEGATIVE (red at base: the single letter \"D\") — the agent's circle carries two initials", /<span\b[^>]*data-agent-initials="">DW<\/span>/.test(lpHtml), lpHtml.match(/.{0,80}data-agent-initials.{0,20}/)?.[0])
  check("SE3 NEGATIVE (red at base) — one verb for the request on the page: no \"Schedule Showing\", \"Schedule a Showing\" or \"Request Showing\"",
    !/Schedule a Showing|Schedule Showing|Request Showing\b/.test(lpText) && (lpText.match(/Request a showing/g) ?? []).length >= 2, lpText.match(/.{0,20}(Schedule|Request) (a )?Showing.{0,20}/gi))
  check("SE3 NEGATIVE (red at base: the MLS line right-aligned under a left-aligned price at 390) — the price block aligns left on a phone and right from sm",
    /class="text-left sm:text-right shrink-0"/.test(lpHtml))

  // ═══ SE4 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SE4 · the tenant website: covers, initials, a primary action, an empty site with a next step, 12-hour times, the footer clear")
  const SITE = await load("app/site/[slug]/page.tsx")
  const brokerage = (more: Row = {}) => ({ id: "b1", name: "Larkhaven Realty", slug: "larkhaven", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, primary_color: "#1d4ed8", about_text: null, bio_text: null, phone: "(850) 555-0142", email: "hello@larkhaven.example", website: null, license_number: null, license_state: null, city: "Port Wren", state: "FL", recruiting_pitch: null, widget_enabled: true, status: "active", deleted_at: null, ...more })
  const sitePage = async (tables: Record<string, Row[]>) => {
    G.__SE.db = fakeDb(tables)
    const el = fn(SITE, "default") ? await quiet(() => SITE.default({ params: Promise.resolve({ slug: tables.brokerages[0].slug }), searchParams: Promise.resolve({}) })) : null
    const html = el && !threw(el) ? render(el) : `NOT RENDERED ${SITE?.__err ?? threw(el) ?? ""}`
    return { html, text: visible(html) }
  }
  const full = await sitePage({
    brokerages: [brokerage()],
    listings: [{ id: uuid(6), brokerage_id: "b1", mls_number: "PW-1042", address: "214 Heron Bay Drive", city: "Port Wren", state: "FL", list_price: 425000, bedrooms: 3, bathrooms: 2, sqft: 1850, primary_photo_url: null, status: "active", deleted_at: null }],
    agents: [{ brokerage_id: "b1", public_slug: "jordan-reyes", photo_url: null, user_id: "u1", users: { first_name: "Jordan", last_name: "Reyes" } }],
    open_house_events: [{ id: uuid(5), brokerage_id: "b1", title: "First-time buyer workshop", event_type: "seminar", event_date: "2099-06-18", start_time: "18:30:00", property_address: null, is_published: true, registration_required: true, cancelled_at: null }],
  })
  const bareSite = await sitePage({ brokerages: [brokerage({ logo_url: null })] })
  check("OI-W160-13 control — the same site with no logo on file is held", /This page is on hold/.test(bareSite.text) && !bareSite.text.includes("214 Heron Bay Drive"), bareSite.text.slice(0, 200))
  check("SE4 POSITIVE CONTROL: the real site page renders the seeded tenant (name, the listing, the agent)", full.text.includes("Larkhaven Realty") && full.text.includes("214 Heron Bay Drive") && full.text.includes("Jordan Reyes"), full.text.slice(0, 200))
  check("SE4 NEGATIVE (red at base: a blank grey tile) — a listing with no photo shows the titled cover, \"Photos coming soon\"",
    /data-home-cover="titled"/.test(full.html) && full.text.includes("Photos coming soon"), full.html.match(/.{0,80}aspect-\[4\/3\].{0,80}/)?.[0])
  check("SE4 NEGATIVE (red at base: the single letter \"J\") — an agent with no photo carries two initials", /data-agent-initials="">JR</.test(full.html), full.html.match(/.{0,40}w-24 h-24.{0,140}/)?.[0])
  check("SE4 NEGATIVE (red at base: a name, a phone and an email with nothing to do) — the hero has a primary action to the listings and a line from the tenant's own place, no invented tagline",
    /href="#listings"[^>]*>\s*Browse homes/.test(full.html) && /id="listings"/.test(full.html) && full.text.includes("Buying, selling or just starting to look in Port Wren, FL? Start here."), full.text.slice(0, 300))
  const withAbout = await sitePage({ brokerages: [brokerage({ about_text: "Family-owned on the Emerald Coast since 1998." })] })
  check("SE4 POSITIVE CONTROL: the tenant's own words, when it wrote some, are the hero's line (and the generic line steps aside)",
    withAbout.text.includes("Family-owned on the Emerald Coast since 1998.") && !withAbout.text.includes("Start here."))
  check("SE4 NEGATIVE (red at base: \"18:30\") — an event's time reads 12-hour", full.text.includes("Thursday, June 18 · 6:30 PM") && !/\b18:30\b/.test(full.text), full.text.match(/.{0,40}June 18.{0,40}/)?.[0])
  const siteClear = full.html.indexOf("data-launcher-clearance"), siteSoftware = full.html.indexOf("Site software")
  check("SE4 NEGATIVE (red at base: \"Ask us anything\" sat on \"Privacy request\" and \"Site software\" at 360 / 390) — the launcher mounts after the footer and its clearance block ends the page",
    siteSoftware >= 0 && siteClear > siteSoftware && siteClear > full.html.indexOf("</footer>"), { siteSoftware, siteClear })
  const empty = await sitePage({ brokerages: [brokerage({ name: "Quietwater Realty", slug: "quietwater", phone: null, email: null, city: null, state: null })] })
  check("SE4 NEGATIVE (red at base: a name and a legal footer, no next step) — a site with nothing listed says so and asks what the visitor is looking for (the assistant is its door when it has no form)",
    /data-site-empty=""/.test(empty.html) && empty.text.includes("No homes listed right now") && /<button\b[^>]*>Tell us what you(?:'|&#x27;)re looking for<\/button>/.test(empty.html) && !/Browse homes/.test(empty.text), empty.text.slice(0, 300))
  const emptyForm = await sitePage({ brokerages: [brokerage({ phone: "(850) 555-0142", email: "hello@larkhaven.example" })], lead_capture_forms: [{ brokerage_id: "b1", is_active: true, slug: "tell-us", name: "Tell us about your move", magnet_type: "generic_form" }] })
  check("SE4 NEGATIVE (red at base) — with a contact form on file the empty site's next step IS that form, and the phone and email are offered beside it",
    /<a\b[^>]*href="[^"]*tell-us[^"]*"[^>]*>Tell us what you(?:'|&#x27;)re looking for<\/a>/.test(emptyForm.html) && /href="tel:\(850\) 555-0142"/.test(emptyForm.html) && /href="mailto:hello@larkhaven\.example"/.test(emptyForm.html),
    emptyForm.html.match(/.{0,80}Tell us what.{0,80}/)?.[0])
  const LAUNCHER = await load("app/components/public-site/SiteChatLauncher.tsx")
  const launcherHtml = fn(LAUNCHER, "SiteChatLauncher") ? render(h(LAUNCHER.SiteChatLauncher, { brokerageSlug: "larkhaven", accentColor: "#1d4ed8", assistantLabel: null })) : ""
  const launcherH = Number(/data-launcher-clearance=""[^>]*class="h-(\d+)"/.exec(launcherHtml)?.[1] ?? NaN) / 4
  const bubble = code("app/components/public-site/SiteChatLauncher.tsx")
  // The BUBBLE's own offset (the button: fixed, rounded-full) — not the open panel's, which sits higher.
  const bottomRem = (() => { const m = /className="fixed bottom-(\d+(?:\.\d+)?) right-\d+ z-50 flex[^"]*rounded-full/.exec(bubble); return m ? Number(m[1]) / 4 : NaN })()
  check("SE4 NEGATIVE (red at base: no clearance) — the launcher's clearance block is at least its own bottom offset plus a 3.5rem bubble",
    Number.isFinite(launcherH) && Number.isFinite(bottomRem) && launcherH >= bottomRem + 3.5, { launcherH, bottomRem })

  // ═══ SE5 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SE5 · the public lead form says who replies and how to reach them now — no reply-time promise")
  const FORM = await load("app/forms/[slug]/page.tsx")
  const formPage = async (office: Row) => {
    G.__SE.db = fakeDb({
      lead_capture_forms: [{ id: "f1", slug: "tell-us", name: "Tell us about your move", fields: [{ key: "first_name", label: "First name", type: "text", required: true }], tcpa_disclosure_text: null, thank_you_message: null, redirect_url: null, brokerage_id: "b1", agent_id: null, is_active: true }],
      brokerages: [{ id: "b1", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, ...office }],
    })
    const el = fn(FORM, "default") ? await quiet(() => FORM.default({ params: Promise.resolve({ slug: "tell-us" }) })) : null
    const html = el && !threw(el) ? render(el) : `NOT RENDERED ${FORM?.__err ?? threw(el) ?? ""}`
    return { html, text: visible(html) }
  }
  const lf = await formPage({ name: "Larkhaven Realty", phone: "(850) 555-0142", email: "hello@larkhaven.example" })
  const lfBare = await formPage({ name: "Larkhaven Realty", logo_url: null })
  check("OI-W160-13 control — the same form with no logo on file is held", /This page is on hold/.test(lfBare.text) && !lfBare.text.includes("Tell us about your move"))
  check("SE5 POSITIVE CONTROL: the real form page renders the form's name and its consent block", lf.text.includes("Tell us about your move") && /data-consent-component=/.test(lf.html), lf.text.slice(0, 200))
  check("SE5 NEGATIVE (red at base: a bare form) — it names who replies and how", /data-form-reply-line/.test(lf.html) && lf.text.includes("Larkhaven Realty will reply to you by email or phone."), lf.text.slice(0, 300))
  check("SE5 NEGATIVE (red at base) — and offers the brokerage's own phone and email for a visitor who would rather talk now",
    /href="tel:\(850\) 555-0142"/.test(lf.html) && /href="mailto:hello@larkhaven\.example"/.test(lf.html) && lf.text.includes("Prefer to talk now?"))
  check("SE5 POSITIVE CONTROL: no reply-time promise — nothing configured backs one", !/within (one|1|24|a) (business )?(day|hour)/i.test(lf.text))
  const lfNone = await formPage({ name: "Larkhaven Realty", phone: null, email: null })
  check("SE5 POSITIVE CONTROL: with no phone or email on file it offers none (no empty \"Call\" line)", !/Prefer to talk now/.test(lfNone.text) && !/href="tel:|href="mailto:/.test(lfNone.html.replace(/data-consent-component[\s\S]*$/, "")))

  // ═══ SE6 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("SE6 · nothing of the dashboard shell floats over a page: the mic is the header's at every width")
  const shell = code("app/components/layout/app-shell.tsx"), header = code("app/components/layout/header.tsx"), mic = code("app/components/layout/floating-voice-fab.tsx")
  const FLOATS = /\bfixed\b|\blauncher-slot-\d\b|position:\s*"fixed"/
  check("SE6 POSITIVE CONTROL: the float finder recognises the round-QZ mic (launcher-slot-1, fixed in the dock) and passes a header icon button",
    FLOATS.test(`className="launcher-slot-1 z-40 flex lg:hidden h-14 w-14"`) && !FLOATS.test(`className="inline-flex h-10 w-10 shrink-0 items-center"`))
  check("SE6 NEGATIVE (red at base: the shell mounted a floating mic below lg — on Shopping at 390 it sat on the outside-listing card) — the shell mounts no mic of its own",
    shell.length > 0 && !/<FloatingVoiceFAB\b/.test(shell), shell.match(/.{0,40}<FloatingVoiceFAB.{0,40}/)?.[0])
  check("SE6 NEGATIVE (red at base: `hidden lg:inline-flex`, the header's mic showed from lg only) — the mic floats nowhere and the header's shows at every width",
    mic.length > 0 && !FLOATS.test(mic) && !/hidden lg:inline-flex/.test(mic) && /data-voice-launcher="header"/.test(mic) && /\{voiceLauncher && <FloatingVoiceFAB \/>\}/.test(header), { floats: FLOATS.test(mic) })
  check("SE6 POSITIVE CONTROL: the header still mounts it only for a user the shell gives the voice tier (voiceLauncher={showAIAssistant}), and the overlay still mounts",
    /voiceLauncher=\{showAIAssistant\}/.test(shell) && /<VoiceAssistantOverlay \/>/.test(shell))
  const kb = mic.match(/onClick=\{[^}]*detail === 0[^}]*setVoiceOverlayOpen/)
  check("SE6 NEGATIVE (red at base: pointer events only — Enter and Space did nothing) — the header mic answers a keyboard's click (detail 0) with the tap", !!kb)

  console.log(`\nWAVE159-SE: ${passed} passed, ${failed} failed${AT_BASE ? `  (judged ${ROOT})` : ""}`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => { console.error(e); console.log(`\nWAVE159-SE: ${passed} passed, ${failed + 1} failed (threw)`); process.exit(1) })
