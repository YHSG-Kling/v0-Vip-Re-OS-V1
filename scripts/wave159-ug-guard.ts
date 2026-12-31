#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
/**
 * WAVE 159 ROUND QZ — LANE UG: the PUBLIC pages a brokerage's website shows (screen pass 7; findings scores-p6/score-S5.md).
 *
 *   UG1  the ONE consent component (app/components/forms/ConsentBoxes.tsx): the owner's label LEADS the words it qualifies
 *        ("the label every C15 two-box form shows beside its words", consent-component.ts CONSENT_RULE_LABEL) instead
 *        of being the block's last line, right above every form's submit button, where a visitor read "HELD" as their message
 *        being held. POSITIVE CONTROLS on both trees: for EVERY door the contract defines, in every channel shape, the label
 *        renders — the same element, the same words, the same attribute — whenever the contract says the words carry it, the
 *        held suffix whenever the store says the wording is held; the consent words, their order, the unticked boxes and the
 *        data-consent-* attributes are the contract's.
 *   UG2  the five real C15 forms on the public pages (agent page, showing request, listing question, open-house kiosk, lead form)
 *        render both owner strings (POSITIVE CONTROL) — and their submit control follows the consent words and links, not the
 *        label (NEGATIVE)
 *   UG3  a listing with no photo is a TYPOGRAPHIC card on the site, the agent page and a listing's similar homes: a thin band,
 *        then the price, the city and bd · ba · sqft, the street once, the way in — no tall gradient tile; similar homes read
 *        their square feet
 *   UG4  the site's agent tiles carry the agent's public facts: role (team lead per teams.team_lead_id, this brokerage's live
 *        teams), the count of THEIR active homes in THIS brokerage (same predicate as Featured listings and /p), a link to the
 *        profile; no contact detail; a count that could not be read is no count (fail closed)
 *   UG5  the roster grid never leaves one tile alone on its last row at 1280 / 1440 (derived for 1…12 agents)
 *   UG6  Featured listings says how many homes there are (all of them, or "N of M" with the assistant for the rest)
 *   UG7  the agent page has ONE filled primary ("Send Message"); "What's My Home Worth?" is an outline action like Call / Email
 *
 * Run:  npx tsx scripts/wave159-ug-guard.ts            (W159UG_ROOT=<tree> to judge another tree — red-at-base runs)
 * Every NEGATIVE is red at base-qz6 and green on the branch; every POSITIVE CONTROL holds on both.
 */
process.env.TZ = "America/New_York"
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159UG_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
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
G.__UG = { React: null as any, pathname: "/", db: fakeDb({}), similar: [] as Row[] }
const S = "globalThis.__UG"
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
G.fetch = async () => { throw new Error("no network in the UG guard") }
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
/** The finder (UG1/UG2): does the owner's label LEAD the words — before the service notice, with the block ending on the links? */
function labelLeads(block: string): { leads: boolean; labelAt: number; noticeAt: number; lastP: string } {
  const labelAt = block.search(LABEL_RE)
  const noticeAt = block.indexOf("data-consent-service-notice=")
  const ps = [...block.matchAll(/<p\b[^>]*>[\s\S]*?<\/p>/g)].map((m) => m[0])
  const lastP = ps[ps.length - 1] ?? ""
  return { leads: labelAt >= 0 && noticeAt > labelAt && /data-terms-link=/.test(lastP), labelAt, noticeAt, lastP: lastP.slice(0, 160) }
}

/** A titled cover drawn TALL (the gradient tile) rather than as the thin compact band. */
const TALL_COVER = /<div\b(?![^>]*data-home-cover-compact)[^>]*data-home-cover="titled"(?![^>]*data-home-cover-compact)[^>]*>/

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__UG.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`root: ${ROOT}${AT_BASE ? "  (judging ANOTHER tree)" : ""}`)

  const CC = await load("lib/kernel/compliance/consent-component.ts")
  const CB = await load("app/components/forms/ConsentBoxes.tsx")
  const COUNSEL = String(CC.CONSENT_RULE_LABEL ?? "")
  const HELD = String(CC.CONSENT_WORDING_HELD_LABEL ?? "")
  // Held is the STORE's word, read the way the component reads it — never pinned here (a pin would go red the day counsel approves).
  const wordsHeld = typeof CC.consentWordingEntry === "function" && CC.consentWordingEntry("c15_form_consent")?.status !== "live_predates_store"
  const expectedLabelText = `${COUNSEL}${wordsHeld ? ` — ${HELD}` : ""}`

  // ═══ UG1 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("UG1 · the consent block: the owner's label leads the words it qualifies — the same element, the same words, every door")
  // RULE MOVED BY THE OWNER (2026-12-30 clear the counsel wording): WAS "COUNSEL REVIEW REQUIRED" · "DRAFT — HELD FOR OWNER /
  // COUNSEL APPROVAL". The label now names the rule the boxes meet and its citation; the held suffix names who approves.
  check("UG1 POSITIVE CONTROL: the owner's two label strings are the contract's exports (the rule with its citation · DRAFT — HELD UNTIL VIPAgents.ai APPROVES THIS VERSION), and neither names counsel",
    COUNSEL === "Prior express written consent for marketing calls and texts (47 CFR 64.1200(a)(2), (f)(9))" && HELD === "DRAFT — HELD UNTIL VIPAgents.ai APPROVES THIS VERSION" && !/counsel/i.test(`${COUNSEL} ${HELD}`), { COUNSEL, HELD })
  {
    // CONTROL for the moved rule: the element comparison below still refuses the retired counsel label, and a held suffix (the
    // draft banner) on a version the store has approved.
    const el = (v: string, t: string) => `<p class="font-medium text-foreground" data-consent-rule="${v}">${t}</p>`
    check("UG1 CONTROL (moved rule): the per-render comparison refuses the retired counsel words and refuses the draft suffix on an approved version",
      el("v", "COUNSEL REVIEW REQUIRED") !== el("v", expectedLabelText) && el("v", `${COUNSEL} — ${HELD}`) !== el("v", COUNSEL) && el("v", COUNSEL) === el("v", `${COUNSEL}`))
  }
  const doors = Object.keys(CC.CONSENT_DOOR_SERVICE ?? {}) as string[]
  const SHAPES: Array<{ tag: string; offered?: string[]; compact?: boolean }> = [
    { tag: "default channels" }, { tag: "compact, all four channels", compact: true, offered: ["email", "sms", "voice", "direct_mail"] },
    { tag: "email only", offered: ["email"] }, { tag: "texts only", offered: ["sms"] },
  ]
  const KNOWN_ATTRS = new Set(["data-consent-component", "data-consent-sender", "data-consent-rule", "data-consent-service-notice", "data-consent-two-box", "data-consent-box", "data-consent-wording", "data-consent-version"])
  const REQUIRED_ATTRS = ["data-consent-component", "data-consent-sender", "data-consent-rule", "data-consent-service-notice", "data-consent-two-box", "data-consent-box"]
  const missingLabel: string[] = [], wrongLabel: string[] = [], notLeading: string[] = [], wordsOut: string[] = [], attrsOut: string[] = [], boxesOut: string[] = [], sizeOut: string[] = []
  let renders = 0, carrying = 0
  let sample = ""
  for (const door of doors) {
    const brandName = door === "platform_inquiry" ? String(CC.PLATFORM_CONTROLLER_NAME ?? "VIPAgents.ai") : "Larkhaven Realty"
    const w = CC.consentComponentWording({ door, brandName })
    for (const shape of SHAPES) {
      const id = `${door} / ${shape.tag}`
      const html = fn(CB, "ConsentBoxes") ? render(h(CB.ConsentBoxes, { door, brandName, value: CC.EMPTY_CONSENT_VALUE, onChange: () => {}, ...(shape.offered ? { offered: shape.offered } : {}), ...(shape.compact ? { compact: true } : {}) })) : `NOT RENDERED ${CB?.__err ?? ""}`
      renders++
      const block = consentBlock(html)
      if (!sample && door === "listing_inquiry" && shape.compact) sample = block
      if (w.carriesRuleLabel) {
        carrying++
        const label = LABEL_RE.exec(block)?.[0] ?? ""
        if (!label) missingLabel.push(id)
        else if (label !== `<p class="font-medium text-foreground" data-consent-rule="${w.version}">${expectedLabelText}</p>`) wrongLabel.push(`${id}: ${label}`)
        if (!labelLeads(block).leads) notLeading.push(`${id}: ${JSON.stringify(labelLeads(block))}`)
      }
      // The words, in the contract's order (rendered text, the label set aside): the notice, the lead, Box A, the footer, the links.
      const text = visible(block.replace(LABEL_RE, " "))
      const seq = [w.serviceDelivery, w.marketingLead, w.boxA, w.footer, "Privacy Notice and requests", "Terms"].filter((s): s is string => typeof s === "string" && s.length > 0).map((s) => s.replace(/\s+/g, " ").trim())
      let at = -1
      for (const s of seq) { const i = text.indexOf(s, at + 1); if (i <= at) { wordsOut.push(`${id}: "${s.slice(0, 60)}"`); break } at = i }
      const names = new Set([...block.matchAll(/\b(data-consent-[a-z-]+)=/g)].map((m) => m[1]))
      const stray = [...names].filter((n) => !KNOWN_ATTRS.has(n)), absent = REQUIRED_ATTRS.filter((n) => !names.has(n))
      if (stray.length || absent.length) attrsOut.push(`${id}: stray ${stray} absent ${absent}`)
      const offered = shape.offered ?? ["email", "sms", "voice"]
      const want = 1 + (offered.includes("sms") || offered.includes("voice") ? 1 : 0) + (offered.includes("email") ? 1 : 0) + (offered.includes("direct_mail") ? 1 : 0)
      const boxes = [...block.matchAll(/<input\b[^>]*type="checkbox"[^>]*>/g)].map((m) => m[0])
      if (boxes.length !== want || boxes.some((b) => /\schecked(=""|\s|\/|>)/.test(b))) boxesOut.push(`${id}: ${boxes.length} boxes (want ${want})`)
      const rootClass = /^<div\b[^>]*class="([^"]*)"/.exec(block)?.[1] ?? ""
      if (!(shape.compact ? /\btext-xs leading-relaxed\b/ : /\btext-sm leading-relaxed\b/).test(rootClass)) sizeOut.push(`${id}: ${rootClass}`)
    }
  }
  console.log(`  · ${renders} renders (${doors.length} doors × ${SHAPES.length} channel shapes); ${carrying} carry the counsel label by the contract (wording.counselReview); held suffix expected: ${wordsHeld}`)
  check(`UG1 POSITIVE CONTROL (the owner's label never drops): every render whose words carry it shows the label — ${carrying} of ${renders}`, carrying > 0 && missingLabel.length === 0, missingLabel)
  check("UG1 POSITIVE CONTROL (the same element): the label is byte-for-byte the owner's element — its class, its data-consent-rule, its words and the held suffix while the store holds the wording",
    carrying > 0 && wrongLabel.length === 0, wrongLabel)
  check("UG1 POSITIVE CONTROL (the words untouched): every render shows the contract's words in the contract's order — notice, lead, Box A, footer, Privacy Notice, Terms", wordsOut.length === 0, wordsOut)
  check("UG1 POSITIVE CONTROL (the boxes untouched): one unticked native checkbox per offered box, none pre-checked", boxesOut.length === 0, boxesOut)
  check("UG1 POSITIVE CONTROL (the attributes untouched): every render carries the component's data-consent-* attributes and no other", attrsOut.length === 0, attrsOut)
  check("UG1 POSITIVE CONTROL (the legal-text minimum): the block keeps text-sm (text-xs in a compact widget) with relaxed leading", sizeOut.length === 0, sizeOut)
  const SPEC_LAST = sample.replace(LABEL_RE, "").replace(/<\/div>$/, `${LABEL_RE.exec(sample)?.[0] ?? ""}</div>`)
  check("UG1 POSITIVE CONTROL: the position finder flags the pass-6 order (the label last, after Terms, right above the button) and the presence finder flags a block with the label removed",
    !!sample && !labelLeads(SPEC_LAST).leads && LABEL_RE.test(SPEC_LAST) && !LABEL_RE.test(sample.replace(LABEL_RE, "")), { sample: sample.slice(0, 120) })
  check("UG1 NEGATIVE (red at base: the label was the block's LAST line, between the Terms link and every form's submit button — read as \"your message will be held\") — in every render it heads the words it qualifies and the block ends with the legal links",
    carrying > 0 && notLeading.length === 0, notLeading.slice(0, 3))

  // ═══ UG2 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("UG2 · the five public C15 forms: both owner strings render, and the submit control follows the words and links, not the label")
  const LID = uuid(8)
  const FORMS: Array<{ plan: string; file: string; exp: string; props: Row; submit: string }> = [
    { plan: "public-agent", file: "app/p/[agentSlug]/profile-lead-capture-form.tsx", exp: "ProfileLeadCaptureForm", submit: "Send Message", props: { agentId: "a1", agentUserId: "u1", brokerageId: "b1", agentName: "Jordan Reyes", brand: "#1d4ed8", consentBrandName: "Larkhaven Realty" } },
    { plan: "public-listing (showing)", file: "app/listings/[listingId]/public-showing-form.tsx", exp: "PublicShowingForm", submit: "Request a showing", props: { listingId: LID, sessionToken: "t" } },
    { plan: "public-listing (question)", file: "app/listings/[listingId]/public-info-form.tsx", exp: "PublicInfoForm", submit: "Send Message", props: { listingId: LID } },
    { plan: "open-house-signin", file: "app/open-house/[eventId]/signin/sign-in-kiosk.tsx", exp: "SignInKiosk", submit: "Sign In", props: { event: { eventId: "e1", eventDate: "2026-12-27", dateLabel: "Sunday, December 27", timeLabel: "1:00 – 3:00 PM", ended: false, privateShowingHref: null, listing: { address: "214 Heron Bay Drive", city: "Port Wren", state: "FL" }, brokerageName: "Larkhaven Realty", branding: null, agent: { displayName: "Jordan Reyes", photoUrl: null } } } },
    // PIN MOVED (wave 159 round QZ, lane XF): WAS "Submit". The lead form's button says what it sends — "Send my request", the
    // web_form consent's own word for it (consent-component.ts CONSENT_DOOR_SERVICE.web_form). The rule is unchanged.
    { plan: "public-lead-form", file: "app/forms/[slug]/FormRenderer.tsx", exp: "default", submit: "Send my request", props: { form: { id: "f1", slug: "larkhaven-ask", fields: [{ key: "name", label: "Full name", type: "text", required: true }, { key: "email", label: "Email", type: "email", required: true }, { key: "message", label: "How can we help?", type: "textarea" }], tcpa_disclosure_text: null, thank_you_message: null, redirect_url: null }, consentBrandName: "Larkhaven Realty" } },
  ]
  for (const f of FORMS) {
    const mod = await load(f.file)
    const html = fn(mod, f.exp) ? render(h(mod[f.exp], f.props)) : `NOT RENDERED ${mod?.__err ?? ""}`
    const label = LABEL_RE.exec(html)
    const buttons = [...html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].filter((m) => visible(m[1]) === f.submit)
    const buttonAt = buttons.length ? (buttons[buttons.length - 1].index ?? -1) : -1
    check(`UG2 POSITIVE CONTROL (${f.plan}): the form renders its "${f.submit}" control and BOTH owner strings — "${COUNSEL}"${wordsHeld ? ` and "${HELD}"` : ""}`,
      buttonAt >= 0 && !!label && visible(label[0]) === expectedLabelText && html.includes(COUNSEL) && (!wordsHeld || html.includes(HELD)), { buttonAt, label: label?.[0]?.slice(0, 200), err: html.startsWith("NOT") || html.startsWith("THREW") ? html.slice(0, 200) : undefined })
    const between = label && buttonAt > (label.index ?? 0) ? html.slice((label.index ?? 0) + label[0].length, buttonAt) : ""
    check(`UG2 NEGATIVE (${f.plan}; red at base: the label sat directly above "${f.submit}") — between the label and the submit control stand the consent words (the service notice, the boxes) and the Privacy Notice and Terms links`,
      /data-consent-service-notice=/.test(between) && /data-consent-two-box=/.test(between) && /data-terms-link=/.test(between) && /data-privacy-notice-link=/.test(between), visible(between).slice(0, 200))
  }

  // ═══ UG3 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("UG3 · a listing with no photo is a typographic card — site, agent page, similar homes")
  const COVER = await load("app/components/portal/HomeCover.tsx")
  const tallSpecimen = fn(COVER, "HomeCover") ? render(h(COVER.HomeCover, { title: "157 Tidewater Drive", subtitle: "Port Wren, FL", brand: { name: "Larkhaven Realty", logoUrl: null, color: "#1d4ed8" }, note: "Photos coming soon", className: "aspect-[4/3]" })) : ""
  const bandSpecimen = fn(COVER, "HomeCover") ? render(h(COVER.HomeCover, { title: "157 Tidewater Drive", brand: { name: "Larkhaven Realty", logoUrl: null, color: "#1d4ed8" }, compact: { note: "Photos coming soon" } })) : ""
  check("UG3 POSITIVE CONTROL: the tall-tile finder flags HomeCover's tall titled cover and passes its compact band (both trees have both)",
    TALL_COVER.test(tallSpecimen) && !TALL_COVER.test(bandSpecimen) && /data-home-cover-compact/.test(bandSpecimen), { tall: tallSpecimen.slice(0, 120), band: bandSpecimen.slice(0, 160) })
  /** A no-photo card is typographic: the thin band, no tall tile, the price, the city and facts line, the street once, the way in. */
  const typographic = (card: string, street: string, price: string, factsLine: string) => {
    const t = visible(card)
    return { ok: /data-home-cover-compact/.test(card) && !TALL_COVER.test(card) && t.includes(price) && t.includes(factsLine) && occurrences(t, street) === 1 && t.includes("Photos coming soon"), t: t.slice(0, 220) }
  }

  const SITE = await load("app/site/[slug]/page.tsx")
  const brokerage = (more: Row = {}) => ({ id: "b1", name: "Larkhaven Realty", slug: "larkhaven", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, primary_color: "#1d4ed8", about_text: null, bio_text: null, phone: "(850) 555-0142", email: "hello@larkhaven.example", website: null, license_number: null, license_state: null, city: "Port Wren", state: "FL", recruiting_pitch: null, widget_enabled: true, status: "active", deleted_at: null, ...more })
  const L_BARE = uuid(6), L_PHOTO = uuid(7), L_DARIUS = uuid(5)
  const listing = (id: string, agent: string, more: Row = {}) => ({ id, brokerage_id: "b1", agent_id: agent, mls_number: `PW-${id.slice(0, 4)}`, address: "1 Somewhere Road", city: "Port Wren", state: "FL", list_price: 400000, bedrooms: 3, bathrooms: 2, sqft: 1700, primary_photo_url: null, status: "active", deleted_at: null, open_house_event_date: null, ...more })
  const baseListings = [
    listing(L_BARE, "a2", { address: "214 Heron Bay Drive", list_price: 425000, sqft: 1850 }),
    listing(L_PHOTO, "a2", { address: "9 Osprey Lane", list_price: 389000, bedrooms: 2, sqft: 1320, primary_photo_url: "https://cdn.example.test/osprey.jpg" }),
    listing(L_DARIUS, "a3", { address: "40 Sandpiper Court", list_price: 412000 }),
    listing(uuid(1), "a2", { address: "77 Pending Way", status: "pending" }),                       // not active: not counted
    listing(uuid(2), "a2", { address: "5 Archived Row", deleted_at: "2026-12-01T00:00:00Z" }),       // archived: not counted
    listing(uuid(3), "a3", { address: "8 Elsewhere Ave", brokerage_id: "b2" }),                      // ANOTHER tenant's: never counted here
  ]
  const person = (id: string, user: string, slug: string, first: string, last: string) => ({ id, brokerage_id: "b1", public_slug: slug, photo_url: null, user_id: user, location_id: null, users: { first_name: first, last_name: last, email: `${first.toLowerCase()}@private.example`, phone: "(305) 555-0100" } })
  const roster = [person("a1", "u1", "priya-nandakumar", "Priya", "Nandakumar"), person("a2", "u2", "jordan-reyes", "Jordan", "Reyes"), person("a3", "u3", "darius-kemp", "Darius", "Kemp"), person("a4", "u4", "sam-okafor", "Sam", "Okafor")]
  const teams = [
    { id: "t1", brokerage_id: "b1", team_lead_id: "u1", name: "Coastline Collective", deleted_at: null },
    { id: "t2", brokerage_id: "b2", team_lead_id: "u3", name: "Another Tenant's Team", deleted_at: null },     // another tenant's team lead
    { id: "t3", brokerage_id: "b1", team_lead_id: "u4", name: "A Retired Team", deleted_at: "2026-11-01T00:00:00Z" }, // a deleted team
  ]
  const sitePage = async (tables: Record<string, Row[]>, fail?: Fail) => {
    G.__UG.db = fakeDb({ brokerages: [brokerage()], ...tables }, fail)
    const el = fn(SITE, "default") ? await quiet(() => SITE.default({ params: Promise.resolve({ slug: "larkhaven" }), searchParams: Promise.resolve({}) })) : null
    const html = el && !threw(el) ? render(el) : `NOT RENDERED ${SITE?.__err ?? threw(el) ?? ""}`
    return { html, text: visible(html) }
  }
  check("OI-W160-13 control — the same site with no logo on file is held", /This page is on hold/.test((await sitePage({ brokerages: [brokerage({ logo_url: null })], listings: baseListings, agents: roster, teams })).text))
  const site = await sitePage({ listings: baseListings, agents: roster, teams })
  const bare = typographic(anchorFor(site.html, `/listings/${L_BARE}`), "214 Heron Bay Drive", "$425,000", "Port Wren, FL · 3 bd · 2 ba · 1,850 sqft")
  const photoCard = anchorFor(site.html, `/listings/${L_PHOTO}`)
  check("UG3 POSITIVE CONTROL (site): the real site page renders the seeded homes; a home WITH a photo still shows the photo, its price and its street once",
    site.text.includes("214 Heron Bay Drive") && /data-home-cover="photo"/.test(photoCard) && visible(photoCard).includes("$389,000") && occurrences(visible(photoCard), "9 Osprey Lane") === 1, visible(photoCard).slice(0, 160))
  check("UG3 NEGATIVE (site; red at base: the no-photo card was a tall teal gradient tile with \"PHOTOS COMING SOON\" and the street) — it is typographic: a thin band, the price, \"Port Wren, FL · 3 bd · 2 ba · 1,850 sqft\", the street once, \"See the home\"",
    bare.ok && visible(anchorFor(site.html, `/listings/${L_BARE}`)).includes("See the home"), bare.t)

  const P = await load("app/p/[agentSlug]/page.tsx")
  const agentPage = async () => {
    G.__UG.db = fakeDb({
      agents: [{ id: "a1", public_slug: "jordan-reyes", user_id: "u1", brokerage_id: "b1", license_number: "SL3401", license_state: "FL", photo_url: null, bio: null, specializations: null, years_experience: 4, phone_mobile: "(850) 555-0188", phone_office: null, total_sales_lifetime: null, listings_active: null }],
      users: [{ id: "u1", first_name: "Jordan", last_name: "Reyes", email: "jordan@larkhaven.example", phone: null }],
      brokerages: [{ id: "b1", name: "Larkhaven Realty", phone: "(850) 555-0142", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, primary_color: "#1d4ed8", slug: "larkhaven", widget_enabled: true }],
      listings: [listing(L_BARE, "a1", { address: "214 Heron Bay Drive", list_price: 425000, sqft: 1850 })],
      agent_reviews: [],
    })
    const el = fn(P, "default") ? await quiet(() => P.default({ params: Promise.resolve({ agentSlug: "jordan-reyes" }) })) : null
    const html = el && !threw(el) ? render(el) : `NOT RENDERED ${P?.__err ?? threw(el) ?? ""}`
    return { html, text: visible(html) }
  }
  const ag = await agentPage()
  const agBare = typographic(anchorFor(ag.html, `/listings/${L_BARE}`), "214 Heron Bay Drive", "$425,000", "Port Wren, FL · 3 bd · 2 ba · 1,850 sqft")
  check("UG3 POSITIVE CONTROL (agent page): the real /p page renders the agent and the listing card", ag.text.includes("Jordan Reyes") && !!anchorFor(ag.html, `/listings/${L_BARE}`), ag.text.slice(0, 160))
  check("UG3 NEGATIVE (agent page; red at base: both Active Listings cards were \"PHOTOS COMING SOON\" gradients) — the no-photo card is typographic", agBare.ok, agBare.t)

  const LP = await load("app/listings/[listingId]/page.tsx")
  const S_BARE = uuid(9), S_PHOTO = uuid(4)
  G.__UG.similar = [
    { id: S_BARE, address: "40 Sandpiper Court", city: "Port Wren", state: "FL", zip: "32000", list_price: 412000, bedrooms: 3, bathrooms: 2, sqft: 2050, photo_url: null },
    { id: S_PHOTO, address: "12 Tern Way", city: "Port Wren", state: "FL", zip: "32000", list_price: 398000, bedrooms: 3, bathrooms: 2, sqft: 1790, photo_url: "https://cdn.example.test/tern.jpg" },
  ]
  G.__UG.db = fakeDb({
    listings: [{ id: LID, address: "214 Heron Bay Drive", city: "Port Wren", state: "FL", zip: "32000", list_price: 425000, bedrooms: 3, bathrooms: 2, sqft: 1850, description: "Light-filled three-bedroom by the bay.", property_type: "single_family", year_built: 2004, mls_number: "PW-1042", status: "active", agent_id: "a1", brokerage_id: "b1", created_at: "2026-11-01T00:00:00Z", go_live_date: null }],
    listing_media: [],
    agents: [{ id: "a1", brokerage_id: "b1", user_id: "u1", profile_image_url: null, phone_office: null, phone_mobile: null }],
    users: [{ id: "u1", first_name: "Darius", last_name: "Kemp", email: "darius.kemp@larkhaven.example", phone: null }],
    brokerages: [{ id: "b1", name: "Larkhaven Realty", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, primary_color: "#1d4ed8", phone: "(850) 555-0142" }],
  })
  const lpEl = fn(LP, "default") ? await quiet(() => LP.default({ params: Promise.resolve({ listingId: LID }), searchParams: Promise.resolve({}) })) : null
  const lpHtml = lpEl && !threw(lpEl) ? render(lpEl) : `NOT RENDERED ${LP?.__err ?? threw(lpEl) ?? ""}`
  const simBare = typographic(anchorFor(lpHtml, `/listings/${S_BARE}`), "40 Sandpiper Court", "$412,000", "Port Wren, FL · 3 bd · 2 ba · 2,050 sqft")
  const simPhoto = visible(anchorFor(lpHtml, `/listings/${S_PHOTO}`))
  check("UG3 POSITIVE CONTROL (listing page): the similar homes render — the one with a photo shows it, with its street once", simPhoto.includes("12 Tern Way") && occurrences(simPhoto, "12 Tern Way") === 1 && /tern\.jpg/.test(anchorFor(lpHtml, `/listings/${S_PHOTO}`)), simPhoto.slice(0, 160))
  check("UG3 NEGATIVE (listing page; red at base: a tall \"PHOTOS COMING SOON\" tile, and \"4 bd · 2.5 ba\" with no square feet while the homepage showed them) — the no-photo similar home is typographic and reads bd · ba · sqft",
    simBare.ok && simPhoto.includes("1,790 sqft"), { bare: simBare.t, photo: simPhoto })
  const ll = code("app/actions/listing-landing.ts")
  const simSelect = (() => { const at = ll.indexOf("export async function getSimilarListings"); const tail = at < 0 ? "" : ll.slice(at); const s = tail.indexOf(".select(", tail.indexOf('.from("listings")', tail.indexOf('.from("listings")') + 1)); return s < 0 ? "" : tail.slice(s, tail.indexOf(")", s) + 1) })()
  check("UG3 NEGATIVE (red at base: getSimilarListings never read square feet) — the similar-homes reader selects sqft beside bedrooms and bathrooms (the homepage card's facts)",
    /\bbedrooms\b/.test(simSelect) && /\bbathrooms\b/.test(simSelect) && /\bsqft\b/.test(simSelect), simSelect.replace(/\s+/g, " ").slice(0, 200))

  // ═══ UG4 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("UG4 · the site's agent tiles: role, the agent's own active homes in THIS brokerage, the way to the profile — and nothing private")
  const tile = (html: string, slug: string) => visible(anchorFor(html, `/p/${slug}`))
  const want = {
    "priya-nandakumar": ["Team Lead", "No active listings"],
    "jordan-reyes": ["Agent", "2 active listings"],
    "darius-kemp": ["Agent", "1 active listing"],
    "sam-okafor": ["Agent", "No active listings"],
  } as const
  const tileProblems = Object.entries(want).filter(([slug, [role, count]]) => {
    const t = tile(site.html, slug)
    return !(t.includes(role) && t.includes(count) && t.includes("View profile") && (role === "Team Lead" ? true : !t.includes("Team Lead")) && (count === "1 active listing" ? !t.includes("1 active listings") : true))
  }).map(([slug]) => `${slug}: "${tile(site.html, slug)}"`)
  check("UG4 POSITIVE CONTROL: the real site renders a tile for each of the four seeded agents, each linking to /p/<slug>",
    Object.keys(want).every((slug) => anchorFor(site.html, `/p/${slug}`) !== "" && tile(site.html, slug).length > 0), Object.keys(want).map((s) => tile(site.html, s)))
  check("UG4 NEGATIVE (red at base: seven circles of initials and a name, nothing else) — each tile says the role (Team Lead per this brokerage's live teams; a team lead of ANOTHER tenant or of a deleted team is an Agent here), the count of the agent's ACTIVE homes in THIS brokerage (a pending, an archived and another tenant's home are not counted) and \"View profile\"",
    tileProblems.length === 0, tileProblems)
  const rosterAt = site.html.search(/Our agents<\/h2>/)
  const rosterHtml = rosterAt < 0 ? "" : elementAt(site.html, site.html.indexOf("<div", rosterAt))
  check("UG4 POSITIVE CONTROL (nothing private, both trees): the roster carries no e-mail address, no phone number and no tel:/mailto: link — the seeded users' private address and number never reach a tile",
    rosterHtml.length > 0 && !/mailto:|tel:|@private\.example|555-0100/.test(rosterHtml), rosterHtml.slice(0, 200))
  const refused = await sitePage({ listings: baseListings, agents: roster, teams }, (t, cols) => t === "listings" && cols === "agent_id")
  const refusedTiles = Object.keys(want).map((slug) => tile(refused.html, slug))
  check("UG4 NEGATIVE (fail closed; red at base: no role at all) — when the active-listing read is refused the tiles still say the role and \"View profile\", and say NOTHING about listings (never \"No active listings\" for a count nobody read)",
    refusedTiles.every((t) => /Agent|Team Lead/.test(t) && t.includes("View profile") && !/active listing/.test(t)) && !/data-site-listing-total/.test(refused.html), refusedTiles)

  // ═══ UG5 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("UG5 · the roster grid never leaves one tile alone on its last row at 1280 / 1440")
  const BP = ["", "sm", "md", "lg", "xl"] // 1280 and 1440 are both at or above xl (1280 px)
  /** The column count that applies at ≥ 1280 px: the widest breakpoint's grid-cols-N in the roster grid's class. */
  const colsAt1280 = (html: string): number => {
    const at = html.search(/Our agents<\/h2>/)
    const cls = at < 0 ? "" : /^<div\b[^>]*class="([^"]*)"/.exec(html.slice(html.indexOf("<div", at)))?.[1] ?? ""
    let best = -1, cols = 0
    for (const m of cls.matchAll(/(?:^|\s)(?:(sm|md|lg|xl):)?grid-cols-(\d+)(?=\s|$)/g)) { const rank = BP.indexOf(m[1] ?? ""); if (rank > best) { best = rank; cols = Number(m[2]) } }
    return cols
  }
  const lone = (n: number, cols: number) => cols > 0 && n > cols && n % cols === 1
  check("UG5 POSITIVE CONTROL: the rule flags the pass-6 grid (7 agents, six across: Darius Kemp alone) and passes 7 at four across", lone(7, 6) && !lone(7, 4) && !lone(1, 4))
  const loneAt: string[] = []
  for (let n = 1; n <= 12; n++) {
    const many = Array.from({ length: n }, (_, i) => person(`m${i}`, `mu${i}`, `agent-${i}`, `Agent${i}`, `Person${i}`))
    const page = await sitePage({ listings: baseListings.slice(0, 1), agents: many, teams: [] })
    const cols = colsAt1280(page.html)
    if (cols <= 0 || lone(n, cols)) loneAt.push(`${n} agents at ${cols} across`)
  }
  check("UG5 NEGATIVE (red at base: six across, so 7 agents left one on a row of its own at 1280 and 1440) — for every roster of 1…12 agents the last row holds more than one tile", loneAt.length === 0, loneAt)

  // ═══ UG6 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("UG6 · Featured listings says how many homes there are")
  const allShown = visible(/<p\b[^>]*data-site-listing-total=""[^>]*>[\s\S]*?<\/p>/.exec(site.html)?.[0] ?? "")
  const eight = Array.from({ length: 8 }, (_, i) => listing(`gull-${i}`, "a2", { address: `${10 + i} Gull Street` }))
  const more = await sitePage({ listings: eight, agents: roster, teams })
  const someShown = /<p\b[^>]*data-site-listing-total=""[^>]*>[\s\S]*?<\/p>/.exec(more.html)?.[0] ?? ""
  check("UG6 NEGATIVE (red at base: six cards and no word on whether that was every home) — all shown: \"These are all 3 of our homes for sale right now.\"; more than shown: \"Showing 6 of our 8 homes for sale.\" with the assistant asked for the rest",
    allShown === "These are all 3 of our homes for sale right now." && visible(someShown).startsWith("Showing 6 of our 8 homes for sale.") && /<button\b[^>]*>Ask about the others<\/button>/.test(someShown), { allShown, someShown: visible(someShown) })
  check("UG6 POSITIVE CONTROL (fail closed): with the count refused there is no total line at all", !/data-site-listing-total|homes for sale right now|homes for sale\./.test(refused.html))

  // ═══ UG7 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("UG7 · the agent page: one filled primary per view")
  /** Worded controls (links and buttons) painted with a fill — the brand color inline, or the primary token — the page's filled
   *  primaries. The floating chat icon has no words and is not a page action. */
  const filled = (html: string) => [...html.matchAll(/<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/g)]
    .filter((m) => /style="[^"]*background-color:#1d4ed8/.test(m[2]) || /class="(?:[^"]*\s)?bg-primary(?=[\s"])/.test(m[2]))
    .map((m) => visible(m[3])).filter((t) => t.length > 0)
  check("UG7 POSITIVE CONTROL: the counter counts two filled controls on the pass-6 header + form specimen and one on a single-primary specimen",
    filled(`<a style="background-color:#1d4ed8" class="text-white" href="/home-value/x">What's My Home Worth?</a><button style="background-color:#1d4ed8">Send Message</button>`).length === 2 && filled(`<a class="border" href="/home-value/x">What's My Home Worth?</a><button style="background-color:#1d4ed8">Send Message</button>`).length === 1)
  const homeValue = anchorFor(ag.html, "/home-value/jordan-reyes")
  check("UG7 POSITIVE CONTROL: the page still offers \"What's My Home Worth?\" (it moved down a rank, it did not go away)", visible(homeValue).includes("What's My Home Worth?"), homeValue.slice(0, 200))
  // PIN MOVED (wave 159 round QZ, lane WB): WAS "Send Message is the page's ONE filled control". Screen pass 9 found the header
  // with NO primary (Call, Email and the home-value link three equal outlines). The rule this check holds is ONE FILLED PRIMARY
  // PER VIEW: the header's one filled action is the first direct contact (here a number is on file: "Call Jordan"), the form's
  // "Send Message" is the other, ~1,200 px below it at 1440 (further on a phone) — never in the same view — and the home-value
  // link stays an outline (wave159-wb WB2).
  const formAt = ag.html.indexOf("Get in touch with"), h1At = ag.html.indexOf("<h1")
  const header = h1At >= 0 && formAt > h1At ? ag.html.slice(h1At, formAt) : ""
  // PIN MOVED (wave 159 round QZ, lane YB): the home-value action is a text link now, not an outline button; never filled.
  check("UG7 NEGATIVE (red at base: the header's filled \"What's My Home Worth?\" competed with the form's filled \"Send Message\") — one filled control per view: the header's first direct contact, then the form's \"Send Message\"; the home-value link is never filled",
    JSON.stringify(filled(header)) === JSON.stringify(["Call Jordan"]) && JSON.stringify(filled(ag.html.slice(formAt))) === JSON.stringify(["Send Message"]) && JSON.stringify(filled(ag.html)) === JSON.stringify(["Call Jordan", "Send Message"])
      && !/background-color/.test(/<a\b[^>]*>/.exec(homeValue)?.[0] ?? ""), { filled: filled(ag.html), header: filled(header), homeValue: /<a\b[^>]*>/.exec(homeValue)?.[0]?.slice(0, 300) })

  // UG8 (integrator, from this lane's note): agents.listings_active has no writer (live 2026-12-24: 0 of 5 rows set; only the
  // privileged-column trigger names it). Its two readers — the agent page's stat and the goals prompt — count the rows instead.
  {
    const readsDead = (src: string) => /\blistings_active\b/.test(src)
    check("UG8 POSITIVE CONTROL — the finder flags a select naming the writerless column and passes a comment naming it",
      readsDead(stripComments(`await svc.from("agents").select("total_sales_lifetime, listings_active")`)) && !readsDead(stripComments(`// agents.listings_active, which nothing writes\nconst x = 1`)))
    const agentPage = code("app/p/[agentSlug]/page.tsx"), goals = code("app/actions/ai-agent-goals.ts")
    check("UG8 NEGATIVE (red before: both read agents.listings_active, so the stat never showed and the model was always told 0) — neither reads it; the page's count is the active rows' exact count and the prompt says Unknown when the count is refused",
      !readsDead(agentPage) && !readsDead(goals) &&
        /\.from\("listings"\)\s*\.select\([^)]*\{\s*count:\s*"exact"\s*\}\)/.test(agentPage) && /listingsActive:\s*listingsError\s*\?\s*null\s*:/.test(agentPage) &&
        /\.from\("listings"\)\s*\.select\("id",\s*\{\s*count:\s*"exact",\s*head:\s*true\s*\}\)/.test(goals) && /"Unknown"\s*:\s*activeListingCount/.test(goals))
  }

  console.log(`\nWAVE159-UG: ${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => { console.error(e); console.log(`\nWAVE159-UG: ${passed} passed, ${failed + 1} failed`); process.exit(1) })
