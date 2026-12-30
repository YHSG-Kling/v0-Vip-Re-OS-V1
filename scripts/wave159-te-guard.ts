#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
/**
 * WAVE 159 ROUND QZ — LANE TE: the PUBLIC pages a home buyer meets (screen pass 6), and the floating launchers.
 *
 *   TE1  a home card's titled cover is laid out IN FLOW: the "Photos coming soon" note can never sit on the brand line, the
 *        brand's name wraps instead of truncating, the caption keeps a corner clear only for a card that draws overlays —
 *        and ONE photo rule (listingPhotoUrl) decides both the cover and whether the card body repeats the address
 *   TE2  the public chat launcher is a round icon (its name for a screen reader and a pointer), not a ~220 px pill over the
 *        first screen's listing text; the end-of-page clearance still clears it
 *   TE3  the tenant website: the address once per card, and the assistant asked in words in the hero
 *   TE4  the agent page: the license once and named as one, the agent's own number in the brand cascade's order, the address
 *        once per card, and the situation questions labelled like the fields around them
 *   TE5  the listing page: the agent card's padding is its content's, a phone always (the agent's own, else the office's,
 *        labelled), one required/optional convention on both forms, and similar homes two across with the address once
 *   TE6  the onboarding "Setup help" is a button in the page's flow, not a pill floating over the rows
 *
 * Run:  npx tsx scripts/wave159-te-guard.ts            (W159TE_ROOT=<tree> to judge another tree — red-at-base runs)
 * Every NEGATIVE is red at base-qz6 and green on the branch; every POSITIVE CONTROL holds on both.
 */
process.env.TZ = "America/New_York"
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159TE_ROOT || process.cwd()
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
G.__TE = { React: null as any, pathname: "/", db: fakeDb({}), similar: [] as Row[] }
const S = "globalThis.__TE"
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
G.fetch = async () => { throw new Error("no network in the TE guard") }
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


/** The anchor (a home card) that links to /listings/<id>: from its <a …> to its </a> (cards hold no nested link). */
function cardFor(html: string, id: string): string {
  const at = html.search(new RegExp(`<a\\b[^>]*href="/listings/${id}"`))
  if (at < 0) return ""
  const end = html.indexOf("</a>", at)
  return end < 0 ? "" : html.slice(at, end + 4)
}
const occurrences = (text: string, needle: string) => text.split(needle).length - 1

/** What made a titled cover collide or cut its words (lane TE). Each entry names one defect in the rendered markup. */
function coverDefects(html: string, brandName: string): string[] {
  const out: string[] = []
  const root = /<div\b[^>]*data-home-cover="titled"[^>]*>/.exec(html)?.[0] ?? ""
  const rootClass = /class="([^"]*)"/.exec(root)?.[1] ?? ""
  const note = /<p\b[^>]*data-home-cover-note=""[^>]*>/.exec(html)?.[0] ?? /<p\b[^>]*>(?=Photos coming soon)/.exec(html)?.[0] ?? ""
  if (/\babsolute\b/.test(note)) out.push("note-pinned-absolute")
  if (/\bpr-24\b/.test(html)) out.push("corner-reserved-without-overlays")
  if (new RegExp(`class="[^"]*\\btruncate\\b[^"]*"[^>]*>${brandName}<`).test(html)) out.push("brand-truncated")
  if (!root || /\boverflow-hidden\b/.test(rootClass) || !/\bmin-h-fit\b/.test(rootClass)) out.push("cannot-grow-to-content")
  return out
}

/** One required/optional convention: a control the browser requires is never labelled "(optional)", one it does not require
 *  always is, and no label or legend wears a "*" (lane TE). Consent checkboxes (the ONE consent component) are judged elsewhere. */
function markerViolations(html: string, skipPrefix: string): string[] {
  const out: string[] = []
  for (const m of html.matchAll(/<label\b[^>]*\bfor="([^"]+)"[^>]*>([\s\S]*?)<\/label>/g)) {
    const [, id, inner] = m
    if (id.startsWith(skipPrefix)) continue
    const ctl = new RegExp(`<(?:input|textarea|select)\\b[^>]*\\bid="${id}"[^>]*>`).exec(html)?.[0]
    if (!ctl) continue
    const required = /\brequired=""/.test(ctl)
    const optional = /\(optional\)/.test(visible(inner))
    if (required === optional) out.push(`${id}: required=${required} label="${visible(inner)}"`)
    if (/\*/.test(visible(inner))) out.push(`${id}: "*" marker`)
  }
  for (const m of html.matchAll(/<legend\b[^>]*>([\s\S]*?)<\/legend>/g)) if (/\*/.test(visible(m[1]))) out.push(`legend "${visible(m[1])}": "*" marker`)
  return out
}

/** A launcher that FLOATS (fixed, or a dock slot) — the shape that sits over a page's rows mid-scroll. */
const FLOATS = /\bfixed\b|\blauncher-slot-\d\b|position:\s*"fixed"/

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__TE.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`root: ${ROOT}${AT_BASE ? "  (judging ANOTHER tree)" : ""}`)
  const BRAND = { name: "Larkhaven Realty Group", logoUrl: null, color: "#1d4ed8" }

  // ═══ TE1 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("TE1 · the titled cover lays out in flow: no collision, no cut brand, a corner kept only for overlays, one photo rule")
  const COVER = await load("app/components/portal/HomeCover.tsx")
  const BASE_SPECIMEN = `<div class="relative overflow-hidden aspect-[4/3]" data-home-cover="titled" role="img"><p class="absolute left-4 top-4 rounded-full px-2.5 py-1" data-home-cover-note="">Photos coming soon</p><div class="absolute inset-x-0 bottom-0 space-y-1 p-4 pr-24"><div class="flex items-center gap-2"><span data-tenant-initials="">LR</span><span class="truncate">Larkhaven Realty Group</span></div><p data-home-cover-title="">157 Tidewater Drive</p></div></div>`
  check("TE1 POSITIVE CONTROL: the cover finder flags all four defects in the pass-5 markup (note pinned absolute, a corner reserved with no overlay, the brand truncated, a clipped box that cannot grow)",
    coverDefects(BASE_SPECIMEN, BRAND.name).length === 4, coverDefects(BASE_SPECIMEN, BRAND.name))
  const coverProps = { title: "157 Tidewater Drive", subtitle: "Port Wren, FL", brand: BRAND, note: "Photos coming soon", className: "aspect-[4/3]" }
  const plain = fn(COVER, "HomeCover") ? render(h(COVER.HomeCover, coverProps)) : `NOT RENDERED ${COVER?.__err ?? ""}`
  check("TE1 POSITIVE CONTROL: the real HomeCover renders a titled cover with the note, the brand and the street", /data-home-cover="titled"/.test(plain) && visible(plain).includes("Photos coming soon") && visible(plain).includes("157 Tidewater Drive") && plain.includes(BRAND.name), plain.slice(0, 200))
  check("TE1 NEGATIVE (red at base: at 1440 \"PHOTOS COMING SOON\" sat on the LR mark and \"LARKHAVEN …\"; at 360 the brand read \"LARKHAVEN REALTY GRO…\"; \"157 Tidewater / Drive\" beside free width) — a public card's cover has none of the four defects",
    coverDefects(plain, BRAND.name).length === 0, coverDefects(plain, BRAND.name))
  const withOverlay = fn(COVER, "HomeCover") ? render(h(COVER.HomeCover, { ...coverProps, note: undefined }, h("span", { className: "absolute top-2 right-2" }, "Saved"))) : ""
  check("TE1 POSITIVE CONTROL: a portal card that DOES draw an overlay over the cover still keeps the caption clear of its corner (pr-24)",
    /data-home-cover-title=""/.test(withOverlay) && /\bpr-24\b/.test(withOverlay), withOverlay.slice(0, 300))
  const PB = await load("lib/platform/product-brand.ts")
  const photoRule = fn(PB, "listingPhotoUrl")
  check("TE1 NEGATIVE (red at base: no shared rule — the card bodies could not know what the cover drew) — ONE photo rule: a stock \"/placeholder…\" or a blank is no photo, a real URL is",
    !!photoRule && photoRule("/placeholder.svg?height=200") === null && photoRule("   ") === null && photoRule(null) === null && photoRule(" https://cdn.example.test/a.jpg ") === "https://cdn.example.test/a.jpg",
    photoRule ? [photoRule("/placeholder.svg"), photoRule("https://cdn.example.test/a.jpg")] : "absent")
  const stock = fn(COVER, "HomeCover") ? render(h(COVER.HomeCover, { ...coverProps, photoUrl: "/placeholder.svg?height=200" })) : ""
  const real = fn(COVER, "HomeCover") ? render(h(COVER.HomeCover, { ...coverProps, photoUrl: "https://cdn.example.test/a.jpg" })) : ""
  check("TE1 POSITIVE CONTROL: the cover follows that rule — the stock placeholder draws the titled cover, a real URL draws the photo",
    /data-home-cover="titled"/.test(stock) && /data-home-cover="photo"/.test(real))

  // ═══ TE2 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("TE2 · the public chat launcher is a round icon; the end of the page still clears it")
  const LAUNCH = await load("app/components/public-site/SiteChatLauncher.tsx")
  const launcherButton = (html: string) => /<button\b[^>]*data-chat-launcher[^>]*>([\s\S]*?)<\/button>/.exec(html)
  const PILL = (html: string) => { const b = launcherButton(html); return !!b && visible(b[1]).length > 0 }
  check("TE2 POSITIVE CONTROL: the pill finder flags a launcher with visible words and passes an icon-only one",
    PILL(`<button data-chat-launcher="shown" class="fixed"><svg></svg><span>Ask us anything</span></button>`) && !PILL(`<button data-chat-launcher="shown" aria-label="Chat with us"><svg aria-hidden="true"><path d="M1"></path></svg></button>`))
  const lHtml = fn(LAUNCH, "SiteChatLauncher") ? render(h(LAUNCH.SiteChatLauncher, { brokerageSlug: "larkhaven", accentColor: "#1d4ed8", assistantLabel: null })) : `NOT RENDERED ${LAUNCH?.__err ?? ""}`
  const btn = launcherButton(lHtml)?.[0] ?? ""
  const btnClass = /class="([^"]*)"/.exec(btn)?.[1] ?? ""
  const rem = (cls: string, prefix: string) => { const m = new RegExp(`(?:^|\\s)${prefix}-(\\d+(?:\\.\\d+)?)(?=\\s|$)`).exec(cls); return m ? Number(m[1]) / 4 : NaN }
  const clearanceClass = /data-launcher-clearance=""[^>]*class="([^"]*)"|class="([^"]*)"[^>]*data-launcher-clearance=""/.exec(lHtml)
  const clearRem = rem(clearanceClass?.[1] ?? clearanceClass?.[2] ?? "", "h")
  const geometry = { bottom: rem(btnClass, "bottom"), height: rem(btnClass, "h"), width: rem(btnClass, "w"), clearance: clearRem }
  check("TE2 POSITIVE CONTROL: the real launcher renders its button, named for a screen reader (\"Chat with our AI assistant\")", /aria-label="Chat with our AI assistant"/.test(btn), btn.slice(0, 200))
  check("TE2 NEGATIVE (red at base: the \"Ask us anything\" pill, ~220 px wide, sat on the first listing's price and street at 390, on a street and its facts at 768, on a facts line at 1280) — the launcher is a round icon with no visible words; its words are its title",
    !!btn && !PILL(lHtml) && /\brounded-full\b/.test(btnClass) && geometry.height === geometry.width && geometry.height <= 3.5 && /title="Ask us anything"/.test(btn), { btnClass, geometry })
  check("TE2 NEGATIVE (red at base: the pill had no fixed size to measure) — the end-of-page clearance is at least the icon's top (bottom offset + height)",
    Number.isFinite(geometry.clearance) && Number.isFinite(geometry.bottom) && Number.isFinite(geometry.height) && geometry.clearance >= geometry.bottom + geometry.height, geometry)

  // ═══ TE3 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("TE3 · the tenant website: the address once per card, the assistant asked in words in the hero")
  const SITE = await load("app/site/[slug]/page.tsx")
  const L_BARE = uuid(6), L_PHOTO = uuid(7)
  const brokerage = (more: Row = {}) => ({ id: "b1", name: "Larkhaven Realty", slug: "larkhaven", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, primary_color: "#1d4ed8", about_text: null, bio_text: null, phone: "(850) 555-0142", email: "hello@larkhaven.example", website: null, license_number: null, license_state: null, city: "Port Wren", state: "FL", recruiting_pitch: null, widget_enabled: true, status: "active", deleted_at: null, ...more })
  const siteListings = [
    { id: L_BARE, brokerage_id: "b1", mls_number: "PW-1042", address: "214 Heron Bay Drive", city: "Port Wren", state: "FL", list_price: 425000, bedrooms: 3, bathrooms: 2, sqft: 1850, primary_photo_url: null, status: "active", deleted_at: null },
    { id: L_PHOTO, brokerage_id: "b1", mls_number: "PW-1043", address: "9 Osprey Lane", city: "Port Wren", state: "FL", list_price: 389000, bedrooms: 2, bathrooms: 2, sqft: 1320, primary_photo_url: "https://cdn.example.test/osprey.jpg", status: "active", deleted_at: null },
  ]
  const sitePage = async (more: Row = {}) => {
    G.__TE.db = fakeDb({ brokerages: [brokerage(more)], listings: siteListings })
    const el = fn(SITE, "default") ? await quiet(() => SITE.default({ params: Promise.resolve({ slug: "larkhaven" }), searchParams: Promise.resolve({}) })) : null
    const html = el && !threw(el) ? render(el) : `NOT RENDERED ${SITE?.__err ?? threw(el) ?? ""}`
    return { html, text: visible(html) }
  }
  const site = await sitePage(), siteNoChat = await sitePage({ widget_enabled: false })
  check("OI-W160-13 control — the same site with no logo on file is held, no homes rendered", /This page is on hold/.test((await sitePage({ logo_url: null })).text))
  const bareCard = visible(cardFor(site.html, L_BARE)), photoCard = visible(cardFor(site.html, L_PHOTO))
  check("TE3 POSITIVE CONTROL: the real site page renders both seeded homes as cards (a titled cover and a photo)",
    bareCard.includes("214 Heron Bay Drive") && photoCard.includes("$389,000") && /data-home-cover="photo"/.test(cardFor(site.html, L_PHOTO)), { bareCard, photoCard })
  check("TE3 NEGATIVE (red at base: every card printed the street on the cover and again under the price) — a card with no photo names its street once (the cover's title)",
    occurrences(bareCard, "214 Heron Bay Drive") === 1 && bareCard.includes("$425,000") && bareCard.includes("3 bd · 2 ba · 1,850 sqft"), bareCard)
  check("TE3 POSITIVE CONTROL: under a PHOTO the body still names the home (once) and its city", occurrences(photoCard, "9 Osprey Lane") === 1 && photoCard.includes("Port Wren, FL · 2 bd"), photoCard)
  const ASK = /<button\b[^>]*>\s*Ask us a question\s*<\/button>/
  check("TE3 NEGATIVE (red at base: the only invitation to ask was the floating pill) — with the assistant on, the hero asks in words and opens the same launcher",
    ASK.test(site.html) && site.html.indexOf("Ask us a question") < site.html.indexOf('id="listings"'), site.text.slice(0, 300))
  check("TE3 POSITIVE CONTROL: with the site's assistant off there is no such button (and no launcher)", !/Ask us a question/.test(siteNoChat.text) && !/data-chat-launcher/.test(siteNoChat.html) && siteNoChat.text.includes("214 Heron Bay Drive"))

  // ═══ TE4 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("TE4 · the agent page: the license once, the agent's own number in the cascade's order, the address once, labels alike")
  const P = await load("app/p/[agentSlug]/page.tsx")
  const agentPage = async (agentMore: Row, userPhone: string | null) => {
    G.__TE.db = fakeDb({
      agents: [{ id: "a1", public_slug: "jordan-reyes", user_id: "u1", brokerage_id: "b1", license_number: "SL3401", license_state: "FL", photo_url: null, bio: null, specializations: null, years_experience: 4, phone_mobile: null, phone_office: null, total_sales_lifetime: null, listings_active: null, ...agentMore }],
      users: [{ id: "u1", first_name: "Jordan", last_name: "Reyes", email: "jordan@larkhaven.example", phone: userPhone }],
      brokerages: [{ id: "b1", name: "Larkhaven Realty", phone: "(850) 555-0142", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, primary_color: "#1d4ed8", slug: "larkhaven", widget_enabled: true }],
      listings: [{ id: L_BARE, agent_id: "a1", address: "214 Heron Bay Drive", city: "Port Wren", state: "FL", list_price: 425000, bedrooms: 3, bathrooms: 2, sqft: 1850, status: "active", deleted_at: null, primary_photo_url: null }],
      agent_reviews: [],
    })
    const el = fn(P, "default") ? await quiet(() => P.default({ params: Promise.resolve({ agentSlug: "jordan-reyes" }) })) : null
    const html = el && !threw(el) ? render(el) : `NOT RENDERED ${P?.__err ?? threw(el) ?? ""}`
    return { html, text: visible(html) }
  }
  const seatOnly = await agentPage({}, "(850) 555-0177")
  const both = await agentPage({ phone_office: "(850) 555-0100", phone_mobile: "(850) 555-0188" }, "(850) 555-0177")
  const mobileOnly = await agentPage({ phone_mobile: "(850) 555-0188" }, null)
  check("TE4 POSITIVE CONTROL: the real /p page renders the seeded agent, the brokerage card and the listing", seatOnly.text.includes("Jordan Reyes") && seatOnly.text.includes("Brokerage") && seatOnly.text.includes("$425,000"), seatOnly.text.slice(0, 200))
  check("TE4 NEGATIVE (red at base: \"FL · #SL3401\" beside a map pin, and \"License: SL3401 · FL\" again under BROKERAGE) — the agent's license appears once, named as a license",
    occurrences(seatOnly.text, "SL3401") === 1 && seatOnly.text.includes("FL license #SL3401") && !/License:/.test(seatOnly.text), seatOnly.text.match(/.{0,40}SL3401.{0,40}/g))
  const telOf = (html: string) => (/<a\b[^>]*href="tel:([^"]+)"[^>]*>(?:(?!<\/a>)[\s\S])*Call Jordan/.exec(html) ?? [])[1] ?? null
  check("TE4 POSITIVE CONTROL: an agent with a mobile number gets \"Call Jordan\" on that number (both trees read agents.phone_mobile)", telOf(mobileOnly.html) === "(850) 555-0188", telOf(mobileOnly.html))
  check("TE4 NEGATIVE (red at base: users.phone was selected and dropped — no Call action, while the listing page printed that number) — the seat's own number calls the agent when the agent row has none",
    telOf(seatOnly.html) === "(850) 555-0177", telOf(seatOnly.html))
  check("TE4 NEGATIVE (red at base: mobile before office) — the brand cascade's order: the office line first (lib/branding/resolve-brand-context.ts, SH13)",
    telOf(both.html) === "(850) 555-0100", telOf(both.html))
  const agentCard = visible(cardFor(seatOnly.html, L_BARE))
  check("TE4 NEGATIVE (red at base: the cover's street, then the same street under the price) — the agent's listing card names its street once",
    occurrences(agentCard, "214 Heron Bay Drive") === 1 && agentCard.includes("3 bd · 2 ba · 1,850 sqft"), agentCard)
  const FORM = await load("app/p/[agentSlug]/profile-lead-capture-form.tsx")
  const formHtml = fn(FORM, "ProfileLeadCaptureForm") ? render(h(FORM.ProfileLeadCaptureForm, { agentId: "a1", agentUserId: "u1", brokerageId: "b1", agentName: "Jordan Reyes", brand: "#1d4ed8", consentBrandName: "Larkhaven Realty" })) : `NOT RENDERED ${FORM?.__err ?? ""}`
  const nameLabel = /<label\b[^>]*for="profile-name"[^>]*>/.exec(formHtml)?.[0] ?? ""
  const sizeOf = (tag: string) => /\btext-(xs|sm|base|\[\d+px\])\b/.exec(/class="([^"]*)"/.exec(tag)?.[1] ?? "")?.[1] ?? null
  const situation = /<div\b[^>]*class="([^"]*)"[^>]*>\s*<label\b[^>]*for="profile-situation-intent"/.exec(formHtml)?.[1] ?? ""
  check("TE4 POSITIVE CONTROL: the real agent form renders its name field and its two situation questions", !!nameLabel && formHtml.includes("I&#x27;m looking to (optional)") && formHtml.includes("When (optional)"), formHtml.slice(0, 200))
  check("TE4 NEGATIVE (red at base: \"I'm looking to (optional)\" and \"When (optional)\" at 11 px, grey and regular, under 12 px medium labels) — the questions wear the form's own label: the same size, medium weight, no fine print",
    sizeOf(nameLabel) === "xs" && /\btext-xs\b/.test(situation) && /\bfont-medium\b/.test(situation) && !/text-\[11px\]/.test(formHtml), { name: sizeOf(nameLabel), situation })

  // ═══ TE5 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("TE5 · the listing page: the agent card's padding, a phone always, one required/optional convention, similar homes two across")
  const LP = await load("app/listings/[listingId]/page.tsx")
  const LID = uuid(8), S_BARE = uuid(9), S_PHOTO = uuid(5)
  G.__TE.similar = [
    { id: S_BARE, address: "40 Sandpiper Court", city: "Port Wren", state: "FL", zip: "32000", list_price: 412000, bedrooms: 3, bathrooms: 2, photo_url: null },
    { id: S_PHOTO, address: "12 Tern Way", city: "Port Wren", state: "FL", zip: "32000", list_price: 398000, bedrooms: 3, bathrooms: 2, photo_url: "https://cdn.example.test/tern.jpg" },
  ]
  const listingPage = async (agentMore: Row, userPhone: string | null) => {
    G.__TE.db = fakeDb({
      listings: [{ id: LID, address: "214 Heron Bay Drive", city: "Port Wren", state: "FL", zip: "32000", list_price: 425000, bedrooms: 3, bathrooms: 2, sqft: 1850, description: "Light-filled three-bedroom by the bay.", property_type: "single_family", year_built: 2004, mls_number: "PW-1042", status: "active", agent_id: "a1", brokerage_id: "b1", created_at: "2026-11-01T00:00:00Z", go_live_date: null }],
      listing_media: [],
      agents: [{ id: "a1", brokerage_id: "b1", user_id: "u1", profile_image_url: null, phone_office: null, phone_mobile: null, ...agentMore }],
      users: [{ id: "u1", first_name: "Darius", last_name: "Kemp", email: "darius.kemp@larkhaven.example", phone: userPhone }],
      brokerages: [{ id: "b1", name: "Larkhaven Realty", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, primary_color: "#1d4ed8", phone: "(850) 555-0142" }],
    })
    const el = fn(LP, "default") ? await quiet(() => LP.default({ params: Promise.resolve({ listingId: LID }), searchParams: Promise.resolve({}) })) : null
    const html = el && !threw(el) ? render(el) : `NOT RENDERED ${LP?.__err ?? threw(el) ?? ""}`
    return { html, text: visible(html) }
  }
  const noPhone = await listingPage({}, null), seatPhone = await listingPage({}, "(850) 555-0199"), mobile = await listingPage({ phone_mobile: "(850) 555-0123" }, null)
  const agentCardOf = (html: string) => { const at = html.indexOf(">Darius Kemp<"); const start = html.lastIndexOf('data-slot="card"', at); return start < 0 ? "" : html.slice(html.lastIndexOf("<div", start), html.indexOf('data-slot="card"', at) > 0 ? html.indexOf('data-slot="card"', at) : at + 1500) }
  const telsIn = (html: string) => [...agentCardOf(html).matchAll(/href="tel:([^"]+)"/g)].map((m) => m[1])
  check("TE5 POSITIVE CONTROL: the real listing page renders the home, the agent's card and the email; a seat number is offered as the agent's own (both trees read users.phone)",
    noPhone.text.includes("214 Heron Bay Drive") && /darius\.kemp@larkhaven\.example/.test(agentCardOf(noPhone.html)) && telsIn(seatPhone.html).join() === "(850) 555-0199", telsIn(seatPhone.html))
  const cardOpen = /<div\b[^>]*data-slot="card"[^>]*>/.exec(agentCardOf(noPhone.html))?.[0] ?? ""
  check("TE5 NEGATIVE (red at base: the Card's own py-6 sat on the content's p-5, plus a trailing mb-4 — ~45 px above two lines, ~60 px below) — the agent card's padding is its content's",
    /\bpy-0\b/.test(cardOpen) && !/\bmb-4\b/.test(agentCardOf(noPhone.html)), cardOpen)
  // PIN MOVED (wave 159 round QZ, lane XF): WAS "(850) 555-0142 · Larkhaven Realty office" on one line. In the third-width card
  // "office" wrapped onto a line of its own, so the label is the number's second line now and the separator went with it. The
  // rule is unchanged: the office number, labelled as the office's, straight after it.
  check("TE5 NEGATIVE (red at base: an email and no phone for an agent whose only number is the office's) — the card offers the office line, labelled as the office's",
    telsIn(noPhone.html).join() === "(850) 555-0142" && /\(850\) 555-0142\s*·?\s*Larkhaven Realty office/.test(visible(agentCardOf(noPhone.html))), visible(agentCardOf(noPhone.html)))
  check("TE5 NEGATIVE (red at base: users.phone alone — an agent with a mobile line showed none here while /p offered \"Call\") — the agent's own number in the cascade's order, and then no office line",
    telsIn(mobile.html).join() === "(850) 555-0123", telsIn(mobile.html))
  const CARD = await load("app/listings/[listingId]/public-showing-form.tsx")
  const INFO = await load("app/listings/[listingId]/public-info-form.tsx")
  const showHtml = fn(CARD, "PublicShowingForm") ? render(h(CARD.PublicShowingForm, { listingId: LID, sessionToken: "t" })) : `NOT RENDERED ${CARD?.__err ?? ""}`
  const infoHtml = fn(INFO, "PublicInfoForm") ? render(h(INFO.PublicInfoForm, { listingId: LID })) : `NOT RENDERED ${INFO?.__err ?? ""}`
  check("TE5 POSITIVE CONTROL: the marker rule flags an unmarked optional field and a \"*\", and passes \"(optional)\" on an optional field and nothing on a required one",
    markerViolations(`<label for="a">Phone</label><input id="a"/>`, "x").length === 1 && markerViolations(`<legend>Agent? *</legend>`, "x").length === 1
      && markerViolations(`<label for="a">Phone (optional)</label><input id="a"/><label for="b">Email</label><input id="b" required=""/>`, "x").length === 0)
  check("TE5 POSITIVE CONTROL: both real forms render their fields (the showing request's name, phone and date; the question's name and message)",
    /id="showing-first-name"/.test(showHtml) && /id="showing-phone"/.test(showHtml) && /id="showing-date"/.test(showHtml) && /id="info-name"/.test(infoHtml) && /id="info-message"/.test(infoHtml))
  check("TE5 NEGATIVE (red at base: only \"Are you currently working with another real estate agent? *\" was marked; the optional Phone carried nothing) — the showing request marks the optional fields and nothing else",
    markerViolations(showHtml, "public-showing-consent").length === 0 && (showHtml.match(/name="representation"[^>]*required=""|required=""[^>]*name="representation"/g) ?? []).length === 3, markerViolations(showHtml, "public-showing-consent"))
  check("TE5 NEGATIVE (red at base: the optional Message carried nothing) — the question form follows the same convention", markerViolations(infoHtml, "public-info-consent").length === 0, markerViolations(infoHtml, "public-info-consent"))
  const simAt = noPhone.html.indexOf("data-similar-listings")
  const simBlock = simAt < 0 ? "" : noPhone.html.slice(simAt, noPhone.html.indexOf("</section>", simAt))
  const gridClass = /<div\b[^>]*class="([^"]*\bgrid\b[^"]*)"/.exec(simBlock)?.[1] ?? ""
  const maxCols = Math.max(0, ...[...gridClass.matchAll(/grid-cols-(\d+)/g)].map((m) => Number(m[1])))
  check("TE5 POSITIVE CONTROL: the similar homes render, one titled cover and one photo", /data-home-cover="titled"/.test(simBlock) && simBlock.includes("40 Sandpiper Court") && simBlock.includes("tern.jpg"), simBlock.slice(0, 200))
  check("TE5 NEGATIVE (red at base: three across — a ~230 px card at 1440 where the pill met the brand and the street broke over three lines) — at most two across",
    maxCols === 2, { gridClass })
  const simBare = visible(cardFor(noPhone.html, S_BARE)), simPhoto = visible(cardFor(noPhone.html, S_PHOTO))
  check("TE5 NEGATIVE (red at base: the cover's street and again, truncated, under the price) — a similar home names its street once; under a photo, in the body",
    occurrences(simBare, "40 Sandpiper Court") === 1 && occurrences(simPhoto, "12 Tern Way") === 1 && !/class="[^"]*\btruncate\b[^"]*">12 Tern Way</.test(noPhone.html), { simBare, simPhoto })

  // ═══ TE6 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("TE6 · the onboarding \"Setup help\" is in the page's flow, not a pill floating over the rows")
  check("TE6 POSITIVE CONTROL: the float finder flags the pass-5 setup pill (launcher-slot-3, the dock) and passes an in-flow outline button",
    FLOATS.test(`class="launcher-slot-3 z-50 flex items-center gap-2 rounded-full"`) && !FLOATS.test(`class="inline-flex items-center gap-2 h-8 rounded-md border"`))
  const SETUP = await load("app/components/features/onboarding/AISetupAssistant.tsx")
  const setupHtml = fn(SETUP, "AISetupAssistant") ? render(h(SETUP.AISetupAssistant, { brokerageId: "b1", agentId: "a1" })) : `NOT RENDERED ${SETUP?.__err ?? ""}`
  const trigger = /<button\b[^>]*>(?:(?!<\/button>)[\s\S])*Setup [Hh]elp(?:(?!<\/button>)[\s\S])*<\/button>/.exec(setupHtml)?.[0] ?? ""
  check("TE6 POSITIVE CONTROL: the real setup assistant renders its closed trigger (\"Setup help\")", !!trigger, setupHtml.slice(0, 200))
  check("TE6 NEGATIVE (red at base: the pill floated in dock slot 3 — at 390 it sat on the \"100% complete · day 30\" rows above the tab bar) — the trigger floats nowhere and says whether its panel is open",
    !!trigger && !FLOATS.test(/<button\b[^>]*>/.exec(trigger)?.[0] ?? "") && /aria-expanded="false"/.test(trigger) && /data-setup-help=""/.test(setupHtml), /<button\b[^>]*>/.exec(trigger)?.[0])
  const layout = code("app/dashboard/onboarding/layout.tsx")
  check("TE6 NEGATIVE (red at base: mounted after the page) — the onboarding layout mounts it FIRST, so the button sits above the page",
    layout.indexOf("<AISetupAssistant") >= 0 && layout.indexOf("<AISetupAssistant") < layout.indexOf("{children}"), { at: layout.indexOf("<AISetupAssistant"), children: layout.indexOf("{children}") })
  const setupSrc = code("app/components/features/onboarding/AISetupAssistant.tsx")
  const panelTag = /<motion\.div\b[^>]*launcher-slot-1[^>]*>/.exec(setupSrc)?.[0] ?? ""
  check("TE6 NEGATIVE (red at base: the marker sat on the pill, the floating panel had none) — the panel it opens still floats (slot 1) and steps behind a modal like every floating layer",
    /data-floating-launcher=""/.test(panelTag) && /launcher-slot-1/.test(panelTag) && /aria-label="Close the setup assistant"/.test(setupSrc), panelTag.slice(0, 300))

  console.log(`\nWAVE159-TE: ${passed} passed, ${failed} failed${AT_BASE ? `  (judged ${ROOT})` : ""}`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => { console.error(e); console.log(`\nWAVE159-TE: ${passed} passed, ${failed + 1} failed (threw)`); process.exit(1) })
