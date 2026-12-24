#!/usr/bin/env tsx
/**
 * scripts/wave159-zn-guard.ts — test:wave159-zn · WAVE 159 · ROUND Z · LANE ZN (gates Z07, Z08, Z09, the email / web part of
 * Z17, and PUNCHLIST P10).
 *
 * WHAT IT PROVES, through the REAL product code (never a copy of it) — the planner (lib/kernel/newsletter/section-planner.ts),
 * the assembler (lib/kernel/newsletter/assemble.ts), the writer and the creator (lib/kernel/content-creators.ts
 * authorNewsletterContent / createNewsletterCampaign), and the scheduled sender (GET of app/api/cron/publish-newsletters):
 *   P10 / Z07  an issue has ONE thesis chosen from the audience (personas, cities), the agent's goal for the issue, the last
 *              issue and the edition — two tenants with no local facts no longer get byte-identical writer prompts; modules
 *              that do not serve the thesis are omitted by name; with nothing to go on it is an approved educational issue and
 *              the agent is ASKED; recipients of different personas read different lead stories.
 *   Z08        the market pulse carries every figure with its window, source, as-of date and the uncertainty said out loud; a
 *              stale, thin or unreadable reading is HELD — omitted from the issue, the reason on the staff record (wave 159
 *              round QZ, lane QN: no band the reader sees, no figure); a chart only with a sourced axis label.
 *   Z17        the event card only with an exact date, a place, a public source and verified availability (else held — never a
 *              seasonal tip in the slot); the spotlight carries the brokerage's representation, the current price and a photo
 *              ONLY with recorded rights; first-party and public questions are labelled distinctly; identifiable consumers are
 *              held; the arbiter's 0–5 rubric blocks a critical failure at the writer (nothing kept) and at the sender
 *              (deferred, back to review, nobody mailed); the editorial layout renders the tenant's brand.
 *   Z09        a brokerage-sponsored edition reaches only its creating staff seat's offices (never another office's or another
 *              tenant's subscribers), a non-staff creator is refused, a cross-tenant sender is refused, a missing business
 *              address blocks, and the dispatcher is handed the signing agent's USERS id (not an agents id).
 *   P10        a refused sections read is no longer "no sections": the sender defers sections_unreadable and mails nobody.
 *
 * DRIVEN over the in-memory database (scripts/in-memory-supabase.ts). Seams, installed before any product module loads (keyed
 * by the RESOLVED file, so a relative import is caught too): server-only, next/headers, next/cache; lib/supabase/{service,server}
 * (the in-memory client); the model (lib/ai/generate generateObject — a fixture writer that reads the REAL prompt and writes
 * SIMULATED copy); the dispatcher (captured, never sent); the compliance gate, the de-conflict gate, the kernel bus, the feature
 * and billing gates, the topic bank and local-intel readers (fixtures), the sender-voice reader and the final-phase recorder.
 * SIMULATED: no live database, no row security, no provider, no model. Relative dates from NOW only. Nothing is written inside
 * the repository; renders go ONLY to W159ZN_RENDER_DIR, a scratch path outside the tree.
 *
 * Red at base:  W159ZN_ROOT=<pre-wave tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-zn-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-zn-guard.ts
 * Labels:       a check named "CARRIED — …" or "CONTROL — …" is expected to hold at base too; every other check is a NEGATIVE
 *               that must be red at base.
 * Last line:    WAVE159_ZN_PASS | WAVE159_ZN_FAIL
 *
 * BLIND SPOTS (published beside the count): the thesis is a scored catalogue of nine real-estate theses, not open-ended insight;
 * there is no stored "monthly goal" setting (the goal is the topic the agent typed, read against the readers on file); a personal
 * NAME is caught only beside a cue (a bare name reads like a place); a COUNT and a worded amount under one thousand are not figures
 * to the rubric; the rubric is deterministic; the send-now door is driven with a stubbed session (the cookie is not); the screens
 * are server-rendered (no click is driven) and the content studio is checked by its stripped source; the real provider, the email
 * client rendering and row security are not exercised.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, resolve, relative } from "node:path"
import { randomBytes } from "node:crypto"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159ZN_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 80)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// Renders go to a SCRATCH path only — never inside the repository tree (CLAUDE.md: a guard never writes into the tree).
const RENDER_DIR = (() => {
  const d = process.env.W159ZN_RENDER_DIR
  if (!d) return ""
  const abs = resolve(d), rel = relative(process.cwd(), abs)
  if (!rel.startsWith("..") && !rel.startsWith("/")) { console.log(`(W159ZN_RENDER_DIR ${abs} is inside the repository — renders are NOT written)`); return "" }
  mkdirSync(abs, { recursive: true })
  return abs
})()
const renders: string[] = []
function writeRender(name: string, html: string) {
  if (!RENDER_DIR) return
  const f = join(RENDER_DIR, `${AT_BASE ? "base" : "head"}-${name}.html`)
  writeFileSync(f, html)
  renders.push(f)
}

// ── env (fixture values; no secret leaves the process) ─────────────────────────────────────────────────────────────────
const ORIGIN = "https://app.example.test"
process.env.NEXT_PUBLIC_APP_URL = ORIGIN
process.env.NEWSLETTER_FROM_DOMAIN = "mail.example.test"
process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString("hex")
for (const k of ["AI_GATEWAY_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "RESEND_API_KEY", "SENDGRID_API_KEY"]) delete process.env[k]

// ── seams ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__ZN = { mem: null as MemClient | null, session: null as any, sent: [] as any[], compliance: [] as any[], events: [] as any[], usage: 0, prompts: [] as string[], model: null as null | ((a: any) => any), topics: {} as Record<string, any[]>, facts: {} as Record<string, any[]> }
const Z = G.__ZN
const S = "globalThis.__ZN"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
type Stub = { code: string; full?: boolean }
const BY_URL: Record<string, Stub> = {
  "lib/supabase/service.ts": { code: `export function createServiceClient(){ return ${S}.mem }` },
  "lib/supabase/server.ts": { code: `export async function createClient(){ return ${S}.mem }; export async function createServerClient(){ return ${S}.mem }` },
  "lib/providers/dispatch.ts": { full: true, code: `export async function dispatchEmail(a){ ${S}.sent.push(a); return { success: true, messageId: "m-" + ${S}.sent.length } }; export async function dispatchSms(){ return { success: false, error: "fixture: no provider" } }` },
  "lib/kernel/deconflict.ts": { full: true, code: "export const evaluateBroadcastDeconflict = async () => ({ allowed: true })" },
  "lib/kernel/tenant-config-reads.ts": { full: true, code: `export const evaluateTenantOutbound = async (p) => { ${S}.compliance.push(p); return { allowed: true, violations: [] } }; export const applyTenantBrandVoice = async (a) => ({ content: a.content })` },
  "lib/kernel/events.ts": { full: true, code: "export const KernelEvent = new Proxy({}, { get: (_, k) => String(k) })" },
  "lib/kernel/notification-engine.ts": { full: true, code: `export const processKernelEvent = async (e) => { ${S}.events.push(e); return {} }` },
  "lib/kernel/composition-gate.ts": { full: true, code: "export const ASSET_READINESS_CONFIGS = { newsletter_video: {} }; export const checkAssetReadiness = async () => ({ kind: 'not_staged', reason: 'fixture' })" },
  "lib/kernel/write-sentinel.ts": { full: true, code: "export const sentinelWrite = async (_svc, p) => await p" },
  "lib/cron-auth.ts": { full: true, code: "export const verifyCronAuth = () => null" },
  "lib/notifications/buyer-preferences.ts": { full: true, code: "export const resolveBuyerNotificationPreferences = () => ({}); export const buyerWantsNotification = () => true" },
  "lib/marketing/engagement-rollup.ts": { full: true, code: "export const rollupNewsletterCampaignRates = async () => ({ refusals: [] })" },
  "lib/kernel/manager-signals.ts": { full: true, code: "export const publishManagerSignal = async () => ({})" },
  "lib/kernel/emit.ts": { full: true, code: "export const emitKernelEvent = async () => ({ inserted: false, lifecycleEventId: null, fanOutOk: true, error: null })" },
  "lib/marketing/humanize-final.ts": { full: true, code: "export const recordDoorPublication = async () => ({ ok: true }); export const resolveTenantBrandForFinal = async () => ({ brand: null, error: null }); export const finalizeForDistribution = async (a) => ({ text: a.html ?? a.text ?? '', summary: '', blockers: [], reviewNotes: [], removed: [], tagline: { applied: 'none', text: null } }); export const stageDistributionFinal = async () => ({ ok: true, finalId: null, notifyError: null })" },
  "lib/kernel/0.1-feature-access.ts": { code: `export async function canAccessFeature(){ return { allowed: true } }; export async function incrementFeatureUsage(){ ${S}.usage++; return { success: true } }` },
  "lib/billing/billing-access.ts": { code: "export async function mayUseFeature(){ return { allowed: true } }" },
  "lib/ai/generate.ts": { code: `export async function generateObject(a){ ${S}.prompts.push(String(a?.prompt ?? "")); return ${S}.model(a) }` },
  "lib/ai/resolve-model.ts": { code: "export function resolveModel(){ return 'fixture-model' }" },
  "lib/content-intel/topic-bank.ts": { code: `export async function pickTopics(a){ return (${S}.topics[a?.brokerageId] ?? []).map((t) => ({ ...t })) }` },
  "lib/content-intel/local-intel.ts": { code: `export async function loadLocalFacts(_db, b){ return { facts: (${S}.facts[b] ?? []).map((f) => ({ ...f })), error: null } }` },
  "lib/video/script-compliance.ts": { code: "export async function buildComplianceSystemBlocks(){ return ['FAIR HOUSING (fixture block)'] }; export async function postcheckScript(){ return undefined }" },
  "lib/kernel/brand-voice.ts": { code: "export async function loadSenderVoiceBrief(){ return null }; export function renderSenderVoiceBrief(){ return '' }" },
  "lib/content-intel/performance-aggregator.ts": { code: "export async function logTopicUses(){ return { ok: true } }" },
  // Send-now and the write action read the SESSION through these two seams (section 10 sets it per call).
  "lib/auth/require-caller.ts": { code: `export async function getStaffAgentContext(){ return ${S}.session ?? { userId: "", agentId: null, brokerageId: null, teamId: null, userType: "", role: "", isAuthenticated: false } }` },
  "lib/kernel/brand-compliance.ts": { code: "export async function checkBrandCompliance(){ return { passed: true, violations: [] } }" },
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
  // The newsletter screen is server-rendered outside the app router (section 10): its router hook gets an inert router.
  "next/navigation": "export function useRouter(){ return { push(){}, replace(){}, refresh(){}, back(){}, forward(){}, prefetch(){} } }; export function usePathname(){ return '/newsletters' }; export function useSearchParams(){ return new URLSearchParams() }; export function useParams(){ return {} }; export function redirect(u){ throw new Error('redirect ' + u) }; export function notFound(){ throw new Error('not found') }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string): string => {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : realUrl(spec.slice(2))
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (!key) return r
    const st = BY_URL[key]
    return { url: dataUrl(st.full ? st.code : `export * from ${JSON.stringify(realUrl(key))}; ${st.code}`), shortCircuit: true }
  },
})
const load = async (p: string): Promise<any> => { try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 400) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
async function quiet<R>(f: () => Promise<R>): Promise<{ r: R | undefined; threw: string | null }> {
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return { r: await f(), threw: null } } catch (x) { return { r: undefined, threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}

// ── the world: two fictional tenants; tenant A has two offices ─────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3)
const U_OWNA = id("a", 1), U_BRKA1 = id("a", 2), U_AGA1 = id("a", 3), U_AGA2 = id("a", 4), U_ISAA = id("a", 5), U_OWNB = id("b", 1), U_AGB1 = id("b", 2)
const AGA1 = id("c", 1), AGA2 = id("c", 2), AGB1 = id("c", 3)
const LST_A = id("d", 1)
const MD_A = id("5", 1), MD_B = id("5", 2)
const T_FAQ_A = id("7", 1), T_PUB_B_HANDLE = id("7", 2), T_PUB_B = id("7", 3), T_EVENT_A = id("7", 4), T_EVENT_B = id("7", 5)
const C = (n: number) => id("e", n)
const NOW = new Date()
const day = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString().slice(0, 10)
const PHOTO_MLS = "https://cdn.example.test/listing/bayview-mls.jpg"
const PHOTO_OWNED = "https://cdn.example.test/listing/bayview-front.jpg"
const PHOTO_OTHER_TENANT = "https://cdn.other.test/listing/not-ours.jpg"
const ALT_OWNED = "Front of 18 Bayview Court: a two-story home with a covered entry and palms along the walk"

const EVENT_A = { topicId: T_EVENT_A, kind: "local_event", title: "Naples Harbor Arts Fair", url: "https://www.naples.example.gov/events/harbor-arts-fair", publisher: "City of Naples", eventStart: day(9), eventEnd: day(10), publishedAt: null, venue: "Cambier Park", city: "Naples", state: "FL", confidence: 0.85, temporal: "upcoming" }
const EVENT_B_UNSOURCED = { topicId: T_EVENT_B, kind: "local_event", title: "Bayfront evening concert", url: null, publisher: null, eventStart: day(6), eventEnd: null, publishedAt: null, venue: "Bayfront Park", city: "Sarasota", state: "FL", confidence: 0.8, temporal: "upcoming" }
const topic = <T extends Record<string, unknown>>(o: T) => ({ value_angle: null as string | null, source_url: null as string | null, engagement_score: 0, topic_posted_at: null as string | null, is_brokerage_local: true, geo_match: false, ...o })
const TOPICS_A = [topic({ id: T_FAQ_A, topic_title: "Is it better to wait for prices to drop before buying?", value_angle: "what waiting costs and what it saves", categories: ["faq"] })]
const TOPICS_B = [
  topic({ id: T_PUB_B_HANDLE, topic_title: "u/sunnyside_seller asks whether to sell before the new year", categories: ["market_pulse"] }),
  topic({ id: T_PUB_B, topic_title: "Should you downsize before or after you sell?", value_angle: "the order that keeps you from carrying two homes", categories: ["market_pulse"] }),
]
const MARKET_A = { id: MD_A, brokerage_id: BA, market_area: "Naples", city: "Naples", state: "FL", data_date: day(-4), updated_at: `${day(-3)}T09:00:00.000Z`, source_type: "rentcast", median_sale_price: 615000, sold_listings_30d: 42, new_listings_30d: 51, active_listings: 288, avg_days_on_market: 38, months_of_inventory: 4.6, price_trend_pct_1yr: 2.1, list_to_sale_ratio: 0.972 }
const MARKET_B_STALE = { id: MD_B, brokerage_id: BB, market_area: "Sarasota", city: "Sarasota", state: "FL", data_date: day(-72), updated_at: `${day(-72)}T09:00:00.000Z`, source_type: "rentcast", median_sale_price: 489000, sold_listings_30d: 30, new_listings_30d: 35, active_listings: 240, avg_days_on_market: 44, months_of_inventory: 5.2, price_trend_pct_1yr: -1.4, list_to_sale_ratio: 0.961 }

// The in-memory client does not resolve PostgREST embeds. The fixtures SEED each embedded object on its row (`contact` on a
// subscriber, `users` on an agent), and this wrapper rewrites `alias:table!fk(cols)` / `table(cols)` in a select to the bare
// key, so the module under test reads exactly the nested object a real embed would return. Nothing else is altered.
function embedAware(m: MemClient): MemClient {
  const rewrite = (c?: string) => {
    if (typeof c !== "string") return c
    let s = c, prev = ""
    while (s !== prev) { prev = s; s = s.replace(/(?:(\w+):)?(\w+)(?:!\w+)?\([^()]*\)/g, (_x, alias: string | undefined, tbl: string) => alias ?? tbl) }
    return s
  }
  return new Proxy(m, {
    get(t, k, r) {
      if (k !== "from") return Reflect.get(t, k, r)
      return (table: string) => {
        const b = (t as any).from(table)
        const sel = b.select.bind(b)
        b.select = (c?: string, o?: unknown) => sel(rewrite(c), o)
        return b
      }
    },
  }) as MemClient
}

function world(o: { noFacts?: boolean; refuse?: Record<string, string> } = {}): MemClient {
  const usr = (uid: string, b: string, t: string, first: string, last: string, location_id: string | null = null): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id: null, first_name: first, last_name: last, email: `${first.toLowerCase()}.${last.toLowerCase()}@example.test` })
  const ag = (aid: string, uid: string, b: string, loc: string, first: string, last: string, lic: string, slug: string): Row =>
    ({ id: aid, user_id: uid, brokerage_id: b, team_id: null, location_id: loc, is_active: true, public_slug: slug, phone_office: "239-555-0142", phone_mobile: null, photo_url: null, license_number: lic, license_state: "FL", users: { first_name: first, last_name: last, location_id: loc } })
  const contact = (cid: string, b: string, agentId: string | null, persona: string, city: string, email: string): Row =>
    ({ id: cid, contact_id: cid, brokerage_id: b, agent_id: agentId, contact_persona: persona, city, state: "FL", zip_code: city === "Naples" ? "34102" : "34236", email, first_name: "Reader", last_name: cid.slice(-2), email_opt_out: false, sms_opt_out: false, deleted_at: null, unsubscribe_token: `tok-${cid.slice(-4)}` })
  const sub = (sid: string, b: string, agentId: string | null, c: Row): Row =>
    ({ id: sid, brokerage_id: b, agent_id: agentId, contact_id: c.id, email: c.email, first_name: c.first_name, last_name: c.last_name, status: "subscribed", contact: { id: c.id, email: c.email, first_name: c.first_name, last_name: c.last_name, contact_persona: c.contact_persona, city: c.city, state: c.state, zip_code: c.zip_code } })
  const contacts = [
    contact(C(1), BA, AGA1, "first_time", "Naples", "reader01@example.test"), contact(C(2), BA, AGA1, "first_time", "Naples", "reader02@example.test"),
    contact(C(3), BA, AGA1, "first_time", "Naples", "reader03@example.test"), contact(C(4), BA, AGA1, "downsize", "Naples", "reader04@example.test"),
    contact(C(5), BA, AGA1, "downsize", "Naples", "reader05@example.test"), contact(C(6), BA, AGA2, "upsize", "Naples", "reader06@example.test"),
    contact(C(8), BA, null, "first_time", "Naples", "reader08@example.test"),
    contact(C(11), BB, AGB1, "downsize", "Sarasota", "reader11@example.test"), contact(C(12), BB, AGB1, "senior", "Sarasota", "reader12@example.test"),
    contact(C(13), BB, AGB1, "downsize", "Sarasota", "reader13@example.test"), contact(C(14), BB, AGB1, "senior", "Sarasota", "reader14@example.test"),
  ]
  const byId = (cid: string) => contacts.find((c) => c.id === cid)!
  const m = memSupabase({
    brokerages: [
      { id: BA, name: "Alder Realty", dba: null, address: "410 Harbor Street", address_line2: "Suite 200", city: "Naples", state: "FL", zip: "34102", phone: "239-555-0100", primary_color: "#1f4e5f", logo_url: "https://cdn.example.test/brand/alder-wordmark.png", website: "alder.example.test", license_number: "BK3000001", license_state: "FL", plan_tier: "multi_location", billing_metadata: null },
      { id: BB, name: "Birch Homes", dba: null, address: "88 Willow Avenue", address_line2: null, city: "Sarasota", state: "FL", zip: "34236", phone: "941-555-0100", primary_color: null, logo_url: null, website: null, license_number: "BK3000002", license_state: "FL", plan_tier: "solo", billing_metadata: null },
    ],
    locations: [
      { id: LA1, brokerage_id: BA, status: "active", managing_broker_user_id: U_BRKA1, name: "Harbor", dba: "Alder Realty Harbor Office", legal_name: null, license_number: null, license_state: null, brand_overrides: null },
      { id: LA2, brokerage_id: BA, status: "active", managing_broker_user_id: null, name: "Gulf", dba: "Alder Realty Gulf Office", legal_name: null, license_number: null, license_state: null, brand_overrides: null },
      { id: LB1, brokerage_id: BB, status: "active", managing_broker_user_id: null, name: "Main", dba: null, legal_name: null, license_number: null, license_state: null, brand_overrides: null },
    ],
    teams: [], global_settings: [], brokerage_brand_settings: [], brand_voice_profile: [],
    users: [
      usr(U_OWNA, BA, "broker_owner", "Elena", "Marsh"), usr(U_BRKA1, BA, "broker", "Owen", "Hale", LA1), usr(U_AGA1, BA, "agent", "Maya", "Torres", LA1),
      usr(U_AGA2, BA, "agent", "Daniel", "Okafor", LA2), usr(U_ISAA, BA, "isa", "Quinn", "Abbot"), usr(U_OWNB, BB, "broker_owner", "Ruth", "Ellis"), usr(U_AGB1, BB, "agent", "Priya", "Raman", LB1),
    ],
    organization_members: [
      { id: id("9", 1), brokerage_id: BA, user_id: U_OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
      { id: id("9", 2), brokerage_id: BB, user_id: U_OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", revoked_at: null },
    ],
    agents: [
      ag(AGA1, U_AGA1, BA, LA1, "Maya", "Torres", "SL3300001", "maya-torres"), ag(AGA2, U_AGA2, BA, LA2, "Daniel", "Okafor", "SL3300002", "daniel-okafor"),
      ag(AGB1, U_AGB1, BB, LB1, "Priya", "Raman", "SL3300003", "priya-raman"),
    ],
    contacts,
    newsletter_subscribers: [
      sub(id("f", 1), BA, AGA1, byId(C(1))), sub(id("f", 2), BA, AGA1, byId(C(2))), sub(id("f", 3), BA, AGA1, byId(C(3))), sub(id("f", 4), BA, AGA1, byId(C(4))), sub(id("f", 5), BA, AGA1, byId(C(5))),
      sub(id("f", 6), BA, AGA2, byId(C(6))),
      { ...sub(id("f", 7), BA, AGA2, byId(C(1))) },
      sub(id("f", 8), BA, null, byId(C(8))),
      sub(id("f", 11), BB, AGB1, byId(C(11))), sub(id("f", 12), BB, AGB1, byId(C(12))), sub(id("f", 13), BB, AGB1, byId(C(13))), sub(id("f", 14), BB, AGB1, byId(C(14))),
    ],
    market_data: o.noFacts ? [] : [MARKET_A, MARKET_B_STALE],
    listings: o.noFacts ? [] : [{ id: LST_A, brokerage_id: BA, agent_id: AGA1, address: "18 Bayview Court", city: "Naples", state: "FL", list_price: 725000, bedrooms: 3, bathrooms: 2, sqft: 1940, status: "active", deleted_at: null, primary_photo_url: PHOTO_MLS, photos: [], updated_at: day(-1) }],
    listing_media: o.noFacts ? [] : [
      { id: id("8", 1), brokerage_id: BA, listing_id: LST_A, file_url: PHOTO_MLS, photo_source: "idx_mls", usage_intent: "both", ownership_attested_by: null, vendor_booking_id: null, alt_text: "MLS photo", is_primary: true, sort_order: 0, media_type: "photo" },
      { id: id("8", 2), brokerage_id: BA, listing_id: LST_A, file_url: PHOTO_OWNED, photo_source: "owner_upload", usage_intent: "both", ownership_attested_by: U_AGA1, vendor_booking_id: null, alt_text: ALT_OWNED, is_primary: false, sort_order: 1, media_type: "photo" },
      { id: id("8", 3), brokerage_id: BB, listing_id: LST_A, file_url: PHOTO_OTHER_TENANT, photo_source: "owner_upload", usage_intent: "both", ownership_attested_by: U_AGB1, vendor_booking_id: null, alt_text: "not ours", is_primary: true, sort_order: 0, media_type: "photo" },
    ],
    content_topic_bank: [
      { id: T_EVENT_A, brokerage_id: BA, status: "fresh", topic_title: EVENT_A.title, raw_data: { local_fact: { kind: "local_event", event_start: EVENT_A.eventStart }, local_event: { status: "scheduled", start_date: EVENT_A.eventStart } } },
      { id: T_FAQ_A, brokerage_id: BA, status: "fresh", topic_title: TOPICS_A[0].topic_title, raw_data: {} },
      { id: T_PUB_B, brokerage_id: BB, status: "fresh", topic_title: TOPICS_B[1].topic_title, raw_data: {} },
      { id: T_PUB_B_HANDLE, brokerage_id: BB, status: "fresh", topic_title: TOPICS_B[0].topic_title, raw_data: {} },
    ],
    newsletter_campaigns: [], newsletter_sections: [], newsletter_sends: [], newsletter_scheduled_sends: [], newsletter_seo_scores: [], asset_persona_renders: [],
    ai_generated_content: [], qr_codes: [], qr_scan_events: [], agent_action_ledger: [], lifecycle_events: [], marketing_asset_qr_links: [], marketing_campaigns: [],
    tenant_custom_domains: [], leads: [], content_topic_uses: [],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]], qr_codes: [["slug"]] }, ...(o.refuse ? { refuse: o.refuse } : {}) }) as MemClient
  const e = embedAware(m)
  Z.mem = e; Z.sent = []; Z.compliance = []; Z.events = []; Z.usage = 0; Z.prompts = []
  Z.topics = o.noFacts ? {} : { [BA]: TOPICS_A, [BB]: TOPICS_B }
  Z.facts = o.noFacts ? {} : { [BA]: [EVENT_A], [BB]: [EVENT_B_UNSOURCED] }
  return e
}

// ── the fixture writer (SIMULATED copy) — reads the REAL prompt's plan and writes one section per planned line ─────────────
const words = (s: string) => s.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length
const LEAD = {
  first_home: "<p>Buying a first home feels like one leap, but it is really a short series of decisions, and each one is easier when you know what comes next. It starts with a conversation about the monthly payment you are comfortable with, because that number, not the list price, decides which homes make sense. Next comes a lender's pre-approval, which means a lender has checked your income and credit instead of taking your word for it; sellers read that letter very differently from a pre-qualification.</p><p>Once you are touring, the inspection and the appraisal do two different jobs: the inspection tells you about the house, and the appraisal tells the lender what it is worth. The costs people forget are the ones after the offer, such as closing costs, insurance and the cash you want left on moving day. Whether the move is a year away or a month away, the order is the same, and the first step is simply a conversation.</p>",
  supply: "<p>If you are thinking about moving to something smaller, the number of homes for sale around you matters more than any headline about prices. When there are more homes on the market than buyers can absorb quickly, buyers have time to compare and negotiate, which means a seller needs a sharper price and a better first impression. When supply is thin, the opposite is true, and the timing of your next purchase becomes the harder part.</p><p>This month's reading sits in the middle, so neither side holds all the cards. For a seller, that is a reason to price from recent sales rather than from hope, and to plan the sale and the next purchase together. For a buyer, it means there is room to ask for repairs or help with costs, as long as the offer is clean. The figures, and exactly what each one measures, are in the market pulse below, with their dates and their source.</p>",
  equity: "<p>Most people think of equity as a single number, but it is really the result of three things: what you paid, what you still owe, and what a buyer would pay today. The first two are on your own paperwork. The third is the one people guess at, usually from an online estimate, and that is where plans go wrong, because an estimate cannot see the condition of your home, the improvements you made, or how the homes nearest to you actually sold.</p><p>Equity matters most when it becomes the down payment on your next move, which means the honest version of the number is worth having before you decide anything. If you are weighing a smaller home, a move closer to people you care about, or simply want to know where you stand, the useful first step is a considered look at recent nearby sales rather than a guess. That conversation costs nothing and commits you to nothing.</p>",
  education: "<p>This issue explains how one part of buying or selling works, plainly, because the questions people ask most often are rarely about headlines. Most decisions in a move come down to a few documents, a few dates and a few conversations, and knowing them in advance takes most of the stress out of the process.</p><p>For example, the records you keep about your home, such as the closing statement and the receipts for improvements, matter again when you sell, which means a folder kept today saves real time later. Timing works the same way: the months before a move are when small preparations count the most. Nothing here depends on this month's figures, so it applies whether you plan to move soon or simply want to be ready. If any part of it raises a question about your own situation, reply and ask; a direct answer is part of what this newsletter is for.</p>",
}
const leadFor = (title: string) => /first home/i.test(title) ? LEAD.first_home : /supply/i.test(title) ? LEAD.supply : /equity/i.test(title) ? LEAD.equity : LEAD.education
const COPY: Record<string, (label: string) => { title: string; content: string }> = {
  market_education: () => ({ title: "What this month's numbers say", content: "<p>Naples recorded 51 new listings against 42 sales over the same 30 days, and supply sits at 4.6 months, the middle of the balanced range. Homes sold for 97.2% of their list price, which means most buyers negotiated a little but not a lot. The median sale price was $615,000, up 2.1% over twelve months.</p>" }),
  market_update: () => COPY.market_education(""),
  local_event: () => ({ title: "Worth a weekend: the Harbor Arts Fair", content: "<p>The Harbor Arts Fair returns to Cambier Park with local painters, ceramicists and photographers over two days. It is free to walk through, and the organizer's page lists the hours and parking.</p>" }),
  active_listing: () => ({ title: "18 Bayview Court", content: "<p>Listed at $725,000, this three-bedroom home has an open kitchen that faces the back garden, a covered entry and a two-car garage. The rooms are bright and the layout is simple, with the primary suite on the main floor.</p>" }),
  property_highlight: () => COPY.active_listing(""),
  community_value: () => ({ title: "Wait for prices to drop, or buy now?", content: "<p>Waiting can make sense, but it is a trade, not a free option. If prices soften, the monthly payment still depends on the rate you lock, and rent paid while waiting builds nothing. The honest answer depends on how long you plan to stay and how steady your income is, which is why it is worth running your own numbers rather than following a forecast.</p>" }),
  explainer_equity: () => ({ title: "What moves a home's value over a year", content: "<p>A home's value moves for reasons outside its walls and inside them. Outside: how many similar homes are for sale nearby, how quickly they sell, and what buyers can borrow, which shifts with mortgage rates. Inside: the condition of the kitchen, the baths and the major systems, and whether recent improvements are the kind buyers pay for. An online estimate sees the first group roughly and the second hardly at all, which is why a considered estimate starts from recent sales of homes like yours and then adjusts for what makes yours different.</p>" }),
  evergreen_education: () => ({ title: "How it works: reading a market report", content: "<p>A market report is only as useful as the window it covers and the source behind it. Months of inventory tells you how long the current supply would last at the current pace of sales; days on market tells you how long a typical home waited for a buyer. A figure without its date and its source can describe a different month, or a different area, from the one you live in.</p>" }),
  tips: () => COPY.evergreen_education(""),
  next_action: () => ({ title: "Your next step", content: "<p>If you would like to see how this applies to your home or your search, send a short note and you will get a straight answer.</p>" }),
  cta: () => COPY.next_action(""),
  local_news: () => ({ title: "In the news", content: "<p>A local update worth knowing about.</p>" }),
}
const COPY_B_QA = { title: "Downsize first, or sell first?", content: "<p>Most people sell first so they know exactly what they have to spend, then bridge the gap with a short rent-back or a brief stay elsewhere. Buying first is possible with enough savings or a bridge loan, but it means carrying two homes for a while. The right order depends on how much of the next purchase depends on this sale.</p>" }
let TAMPER: null | "lead_figure" | "lead_words" | "market_figure" | "no_lead" = null
Z.model = (a: { prompt?: string }) => {
  const prompt = String(a?.prompt ?? "")
  const thesis = /^Thesis: (.+)$/m.exec(prompt)?.[1]?.trim() ?? ""
  const planned = [...prompt.matchAll(/^\d+\. section_type="([a-z_]+)"(?: type="([a-z_]+)")? — (.+)$/gm)].map((m) => ({ st: m[1], mod: m[2] ?? null, label: m[3] }))
  const variants = [...prompt.matchAll(/^\s+• persona="([a-z_]+)": (.+?) — (.+)$/gm)].map((m) => ({ persona: m[1], title: m[2].trim() }))
  const sections: any[] = []
  for (const p of planned) {
    const key = p.mod ?? p.st
    if (key === "lead_feature" || p.st === "agent_intro") { sections.push({ type: p.mod ?? "agent_intro", section_type: "agent_intro", title: thesis || "This month", content: leadFor(thesis), target_personas: [] }); continue }
    const c = key === "community_value" && /Asked in public|public conversation|Reddit/i.test(prompt) && /downsize before or after/i.test(prompt) ? COPY_B_QA
      : key === "evergreen_education" && /Subject: what moves a home's value/.test(prompt) ? COPY.explainer_equity("")
      : (COPY[key] ?? COPY[p.st] ?? COPY.tips)(p.label)
    sections.push({ type: p.mod ?? p.st, section_type: p.st, title: c.title, content: c.content, target_personas: [] })
  }
  for (const v of variants) sections.push({ type: "lead_feature", section_type: "agent_intro", title: v.title, content: leadFor(v.title), target_personas: [v.persona] })
  if (TAMPER === "lead_figure") { const l = sections.find((s) => s.section_type === "agent_intro"); if (l) l.content += "<p>A typical home here sells for about $500,000.</p>" }
  if (TAMPER === "lead_words") { const l = sections.find((s) => s.section_type === "agent_intro"); if (l) l.content += "<p>A typical home here sells for about six hundred fifty thousand dollars.</p>" }
  if (TAMPER === "no_lead") for (let i = sections.length - 1; i >= 0; i--) if (sections[i].section_type === "agent_intro") sections.splice(i, 1)
  if (TAMPER === "market_figure") { const m = sections.find((s) => s.section_type === "market_update"); if (m) m.content = m.content.replace("$615,000", "$650,000") }
  return { object: { sections, estimatedReadTime: 4, wordCount: sections.reduce((n, s) => n + words(s.content), 0) } }
}

// ── reading what a person sees ─────────────────────────────────────────────────────────────────────────────────────────
function visibleText(html: string): string {
  const attrs = [...html.matchAll(/\s(?:aria-label|title|alt|placeholder)="([^"]*)"/g)].map((m) => m[1]).join(" ")
  return (html.replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ") + " " + attrs).replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ")
}
const LEAKS = (t: string) => ({
  snake: [...t.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)].map((m) => m[0]),
  uuid: [...t.matchAll(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g)].map((m) => m[0]),
})
const UI_CSS = `body{margin:0;background:#f7f7f5;font:14px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:#16191c}.space-y-3>*+*{margin-top:.75rem}.space-y-4>*+*{margin-top:1rem}.space-y-1>*+*{margin-top:.25rem}.rounded-md,.rounded{border-radius:6px}.border{border:1px solid #d9dcd8}.border-dashed{border-style:dashed}.p-3{padding:.75rem}.px-2{padding-left:.5rem;padding-right:.5rem}.py-1\\.5{padding-top:.375rem;padding-bottom:.375rem}.mt-1{margin-top:.25rem}.mt-2{margin-top:.5rem}.mt-0\\.5{margin-top:.125rem}.mt-1\\.5{margin-top:.375rem}.text-xs{font-size:12px}.text-sm{font-size:14px}.font-medium{font-weight:600}.uppercase{text-transform:uppercase}.tracking-wide{letter-spacing:.04em}.text-muted-foreground{color:#5f6660}.flex{display:flex}.items-center{align-items:center}.gap-1\\.5{gap:.375rem}.gap-2{gap:.5rem}.bg-red-50{background:#fef2f2}.border-red-300{border-color:#fca5a5}.text-red-900{color:#7f1d1d}.bg-amber-50{background:#fffbeb}.border-amber-300{border-color:#fcd34d}.text-amber-950{color:#451a03}.bg-blue-50{background:#eff6ff}.border-blue-300{border-color:#93c5fd}.text-blue-950{color:#172554}.bg-amber-100{background:#fef3c7}.text-amber-900{color:#78350f}.flex-col{flex-direction:column}.shrink-0{flex-shrink:0}@media (min-width:640px){.sm\\:flex-row{flex-direction:row}}input{border:1px solid #c9ccc8;border-radius:6px;padding:4px 8px;min-width:0;flex:1 1 auto}button{border:0;border-radius:6px;background:#16191c;color:#fff;padding:5px 10px}svg{width:16px;height:16px}h1,h2,h3{font-size:18px}`
const h1Of = (html: string) => (/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").trim()
const count = (s: string, needle: string) => s.split(needle).length - 1

async function main() {
  console.log(`\nwave159-zn-guard — the newsletter editorial contract (thesis, market pulse, cards, rubric, editions) (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const P = await load("lib/kernel/newsletter/section-planner.ts")
  const A = await load("lib/kernel/newsletter/assemble.ts")
  const W = await load("lib/kernel/content-creators.ts")
  const CRON = await load("app/api/cron/publish-newsletters/route.ts")
  for (const [n, m] of [["planner", P], ["assembler", A], ["writer/creator", W], ["scheduled sender", CRON]] as const) if (m?.__err) console.log(`  (${n} failed to load: ${m.__err})`)
  const gather = fn(P, "gatherSectionCandidates"), choose = fn(P, "chooseIssueThesis"), select = fn(P, "selectNewsletterSections"), render = fn(P, "renderPlanForPrompt")
  const score = fn(P, "scoreEditorialIssue"), blockReason = fn(P, "editorialBlockReason")
  const recordFromPlan = fn(P, "editorialRecordFromPlan"), stamp = fn(P, "stampSectionProvenance"), fromStored = fn(P, "editorialFromStoredIssue")
  const assemble = fn(A, "assembleNewsletterHtml"), resolveSections = fn(A, "resolveSectionsForRecipient"), frameFor = fn(A, "resolveNewsletterSendFrame")
  const author = fn(W, "authorNewsletterContent"), create = fn(W, "createNewsletterCampaign"), GET = fn(CRON, "GET")
  const runCron = async () => GET ? await quiet(async () => (await GET(new Request(`${ORIGIN}/api/cron/publish-newsletters`) as never)).json()) : { r: undefined, threw: absent("publish-newsletters GET") }

  // Tenant A's brand frame as resolveNewsletterSendFrame returns it (the rubric and the layout read it; section 6 resolves it).
  const FRAME_A = { tenantId: BA, brandName: "Alder Realty", brokerageName: "Alder Realty", officeName: "Alder Realty Harbor Office", agentName: "Maya Torres", licenseLine: "FL License # SL3300001", brokerageLicenseLine: "FL License # BK3000001", phone: "239-555-0142", postalAddress: "410 Harbor Street, Suite 200, Naples, FL 34102", primaryColor: "#1f4e5f", accentColor: null, logoUrl: null, fairHousingShort: null, origin: ORIGIN }
  // The market pulse is read through the PUBLIC path: one reading on file → gatherSectionCandidates → the market card.
  const pulseOf = async (row: Row | null) => {
    if (!gather || !row) return null
    const db = world(); db.tables.market_data = [row]
    const r = (await quiet(() => gather(db, { brokerageId: BA, agentId: null, now: NOW, localFacts: [], topics: [], audienceCities: ["Naples"] }))).r as any
    return r?.candidates?.find((c: any) => c.module === "market_education")?.card?.pulse ?? null
  }

  // Shared fixtures for the pure sections: tenant A's candidates, with an audience of first-time buyers and downsizers.
  const personasA = [{ persona: "first_time", count: 3 }, { persona: "downsize", count: 2 }]
  const citiesA = [{ city: "Naples", state: "FL", count: 5 }]
  const thesisIn = (o: Record<string, unknown>) => ({ personas: personasA, cities: citiesA, goal: null, prior: null, hasVoiceBrief: false, edition: "agent", candidates: [], held: [], now: NOW, ...o })

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("1 · P10 / Z07 — the issue thesis (chosen from audience, area, goal, last issue, edition); off-thesis modules omitted")
  {
    const db = world()
    const g = gather ? (await quiet(() => gather(db, { brokerageId: BA, agentId: AGA1, now: NOW, localFacts: [EVENT_A], topics: TOPICS_A, audienceCities: ["Naples"] }))).r as any : null
    const cands = g?.candidates ?? []
    const t1 = choose ? choose(thesisIn({ candidates: cands, held: g?.held ?? [] })) : null
    const t1again = choose ? choose(thesisIn({ candidates: cands, held: g?.held ?? [] })) : null
    check("CONTROL — identical inputs choose the identical thesis (deterministic; ties fall to catalogue order)", !!t1 && JSON.stringify(t1) === JSON.stringify(t1again), t1 ? undefined : absent("chooseIssueThesis"))
    check("with verified facts the issue has a REAL thesis (never the educational fallback), with its reasons and the alternatives it beat", !!t1 && t1.key !== "approved_educational" && t1.whyChosen.length >= 3 && t1.considered.length >= 9, t1 ? `${t1.key}` : absent("chooseIssueThesis"))
    const tDown = choose ? choose(thesisIn({ personas: [{ persona: "downsize", count: 3 }, { persona: "senior", count: 3 }], candidates: cands, held: g?.held ?? [] })) : null
    const tFirst = choose ? choose(thesisIn({ personas: [{ persona: "first_time", count: 6 }], candidates: cands, held: g?.held ?? [] })) : null
    check("a different AUDIENCE chooses a different thesis over the same facts (first-time buyers vs downsizers)", !!tDown && !!tFirst && tDown.key !== tFirst.key, `${tFirst?.key} vs ${tDown?.key}`)
    const tGoal = choose ? choose(thesisIn({ goal: "Helping first-time buyers this spring", candidates: cands, held: g?.held ?? [] })) : null
    check("the agent's GOAL for the issue moves the thesis (a first-time-buyer goal → the first-home path)", tGoal?.key === "first_home_path" && tGoal.whyChosen.some((w: string) => /goal/.test(w)), tGoal?.key)
    // THE MONTHLY GOAL, read against the evidence (who it names and where, weighed against the readers on file) — not the typed topic alone.
    const citiesAB = [{ city: "Naples", state: "FL", count: 5 }, { city: "Marco Island", state: "FL", count: 2 }]
    const tGoalEv = choose ? choose(thesisIn({ goal: "Help first-time buyers in Naples get ready for spring", candidates: cands, held: g?.held ?? [] })) : null
    check("POSITIVE — a goal naming first-time buyers in Naples is READ against the readers on file: the reasons say how many of the readers it names are on file and where they live; nothing is asked", tGoalEv?.key === "first_home_path" && tGoalEv.whyChosen.some((w: string) => /first-time buyers \(3 of 5 readers\)/.test(w) && /Naples \(5 readers\)/.test(w)) && tGoalEv.whyChosen.some((w: string) => /serves the readers the goal names \(first-time buyers\), who are on file/.test(w)) && tGoalEv.askAgent === null, tGoalEv ? { key: tGoalEv.key, why: tGoalEv.whyChosen, ask: tGoalEv.askAgent } : absent("chooseIssueThesis"))
    const tPlace = choose ? choose(thesisIn({ goal: "Our first-time buyers on Marco Island", cities: citiesAB, candidates: [], held: [] })) : null
    check("POSITIVE — a goal naming one of the audience's OTHER cities localises the issue there (never just the biggest city)", tPlace?.locality === "Marco Island" && tPlace.whyChosen.some((w: string) => /Marco Island \(2 readers\)/.test(w)), tPlace ? { locality: tPlace.locality, why: tPlace.whyChosen } : null)
    const tNobody = choose ? choose(thesisIn({ goal: "Help first-time buyers get ready for spring", personas: [{ persona: "downsize", count: 4 }, { persona: "senior", count: 2 }], candidates: cands, held: g?.held ?? [] })) : null
    check("NEGATIVE — a goal naming readers NONE of the subscribers are (first-time buyers, to a list of downsizers) is weighed at half and the agent is ASKED, in a plain sentence naming who is on file", !!tNobody && /Your goal names first-time buyers, but none of your subscribers are on file as first-time buyers \(most are downsizers\)/.test(tNobody.askAgent ?? "") && tNobody.whyChosen.some((w: string) => /first-time buyers \(0 of 6 readers\)/.test(w)) && LEAKS(tNobody.askAgent ?? "").snake.length === 0, tNobody ? { key: tNobody.key, ask: tNobody.askAgent, why: tNobody.whyChosen } : null)
    const tElsewhere = choose ? choose(thesisIn({ goal: "Downsizing in Bonita Springs this year", candidates: cands, held: g?.held ?? [] })) : null
    check("NEGATIVE — a goal naming a place NONE of the readers live in keeps the issue on the readers' city and ASKS the agent", !!tElsewhere && tElsewhere.locality === "Naples" && /Your goal names Bonita Springs, but none of your subscribers are on file there \(most are in Naples\)/.test(tElsewhere.askAgent ?? ""), tElsewhere ? { locality: tElsewhere.locality, ask: tElsewhere.askAgent } : null)
    const tSeason = choose ? choose(thesisIn({ goal: "Market update in April for everyone", candidates: cands, held: g?.held ?? [] })) : null
    check("CONTROL — a month, a season or a weekday after 'in' / 'on' is not a place, and a goal naming no readers asks nothing", !!tSeason && tSeason.askAgent === null && !tSeason.whyChosen.some((w: string) => /goal read against/.test(w)), tSeason ? { ask: tSeason.askAgent, why: tSeason.whyChosen } : null)
    const tRepeat = choose && t1 ? choose(thesisIn({ prior: { thesisKey: t1.key, openRate: 0.41, clickRate: 0.06 }, candidates: cands, held: g?.held ?? [] })) : null
    const before = t1?.considered.find((c: any) => c.key === t1.key)?.score, after = tRepeat?.considered.find((c: any) => c.key === t1?.key)?.score
    check("the LAST ISSUE is an input: its thesis is penalised (−0.45) and its engagement is named in the reasons", typeof before === "number" && typeof after === "number" && Math.abs(before - after - 0.45) < 0.001 && tRepeat.whyChosen.some((w: string) => /last issue: .*opened by 41%.*clicked by 6%/.test(w)), { before, after, why: tRepeat?.whyChosen })
    const tNone = choose ? choose({ personas: [], cities: [], goal: "Monthly newsletter", prior: null, hasVoiceBrief: false, edition: "agent", candidates: [], held: [], now: NOW }) : null
    check("NOTHING TO GO ON → an approved educational issue, and the agent is ASKED for the audience and the goal in a plain sentence that names what is missing (never a maintenance dump)", tNone?.key === "approved_educational" && /^This is an approved educational issue\. Missing: who the audience is[^.]*, a goal for this issue and a verified local reading\. Tell me /.test(tNone.askAgent ?? ""), tNone?.askAgent)
    check("persona VARIANTS of the lead: a persona whose best thesis differs from the issue's gets its own lead angle", !!t1 && t1.variants.length >= 1 && t1.variants.every((v: any) => v.key !== t1.key && personasA.some((p) => p.persona === v.persona)), t1?.variants)

    const plan = select && t1 ? select(cands, { thesis: t1, held: g?.held ?? [], now: NOW }) : null
    const offThesis = cands.filter((c: any) => ["market_education", "local_event", "local_news", "active_listing", "community_value"].includes(c.module) && !t1?.relevantModules.includes(c.module))
    check("every verified module that does NOT serve the thesis is OMITTED by name (off_thesis:<key>) — derived from the thesis's own relevance list", !!plan && offThesis.length > 0 && offThesis.every((c: any) => plan.omitted.some((o: any) => o.module === c.module && o.reason === `off_thesis:${t1.key}`)) && !plan.selected.some((s: any) => offThesis.some((c: any) => c.module === s.module)), { off: offThesis.map((c: any) => c.module), omitted: plan?.omitted })
    const legacy = select ? select(cands, { now: NOW }) : null
    check("CONTROL — the same candidates WITHOUT a thesis keep the old score order (the off-thesis module is selected there), so the omission is the thesis's doing", !!legacy && offThesis.length > 0 && offThesis.some((c: any) => legacy.selected.some((s: any) => s.module === c.module)))
    check("the plan opens with the LEAD STORY (agent_intro, 120–220 words, no figure) and ends with one restrained next step", !!plan && plan.selected.some((s: any) => s.module === "lead_feature" && /120–220 words/.test(s.facts.join(" ")) && /No figure/.test(s.facts.join(" "))) && plan.selected.filter((s: any) => s.module === "next_action").length === 1)
    const prompt = render && plan ? render(plan) : ""
    check("the writer's directive carries the THESIS block (title, angle, why), the persona variant lines and each section's module type", /═══ THIS ISSUE'S THESIS/.test(prompt) && prompt.includes(`Thesis: ${t1?.title}`) && /persona="[a-z_]+":/.test(prompt) && /section_type="agent_intro" type="lead_feature"/.test(prompt), prompt.slice(0, 300))
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("2 · Z08 — the market pulse: figure + window + source + as-of + uncertainty; a missing reading is HELD visibly")
  {
    const p = await pulseOf(MARKET_A)
    const fig = (k: string) => p?.figures.find((f: any) => f.key === k)
    check("each figure carries the window its source measured (30 days to / snapshot on / period ending / 12 months to)", fig("sold_30d")?.window === `30 days to ${MARKET_A.data_date}` && fig("active")?.window === `snapshot on ${MARKET_A.data_date}` && fig("median_sale_price")?.window === `period ending ${MARKET_A.data_date}` && fig("price_12m")?.window === `12 months to ${MARKET_A.data_date}`, p ? p.figures : gather ? "no market card" : absent("gatherSectionCandidates"))
    check("the source is named, the as-of and updated timestamps are kept, the list-to-sale ratio reads as a percentage", p?.source === "RentCast market data" && p.asOf === MARKET_A.data_date && p.updatedAt === MARKET_A.updated_at && fig("list_to_sale")?.value === "97.2%")
    check("a market-type label ONLY from measured supply (4.6 months → balanced), with its basis", p?.stance?.label === "Balanced market" && /4\.6 months of inventory/.test(p.stance.basis))
    check("uncertainty is said out loud (the median's unstated period)", !!p && p.uncertainty.some((u: string) => /does not state how long a period/.test(u)))
    const thin = await pulseOf({ ...MARKET_A, sold_listings_30d: 6, months_of_inventory: null, source_type: "cma_aggregate" })
    check("a thin sample, the brokerage's own analyses and unmeasured supply each add a sentence (and no market-type label)", !!thin && thin.stance === null && thin.uncertainty.some((u: string) => /fewer than 10 sales/.test(u)) && thin.uncertainty.some((u: string) => /comparable-sales analyses/.test(u)) && thin.uncertainty.some((u: string) => /Supply was not measured/.test(u)))
    check("CONTROL — a lone figure is no pulse (no market card from it)", !!gather && !!p && (await pulseOf({ ...MARKET_A, sold_listings_30d: 0, new_listings_30d: 0, active_listings: 0, avg_days_on_market: 0, months_of_inventory: 0, price_trend_pct_1yr: 0, list_to_sale_ratio: 0 })) === null)

    const heldOf = async (db: MemClient, b: string) => gather ? ((await quiet(() => gather(db, { brokerageId: b, agentId: null, now: NOW, localFacts: [], topics: [], audienceCities: [] }))).r as any) : null
    const stale = await heldOf(world(), BB)
    const ageB = Math.floor((NOW.getTime() - Date.parse(`${MARKET_B_STALE.data_date}T00:00:00Z`)) / 86_400_000)  // whole days elapsed
    const hs = stale?.held?.find((h: any) => h.module === "market_education")
    check("a STALE reading (older than 45 days) is HELD with its age, a sentence the reader sees, and NO figure in it", !!hs && hs.reason === `stale:${ageB}d` && !/[$%]/.test(hs.sentence) && /too old to describe this month/.test(hs.sentence) && !stale.candidates.some((c: any) => c.module === "market_education"), hs ?? stale)
    const refusedDb = world({ refuse: { market_data: "permission denied for table market_data" } })
    const refused = await heldOf(refusedDb, BA)
    check("an UNREADABLE reading is held as unreadable (and the refusal is returned as an error, never as 'no data')", refused?.held?.some((h: any) => h.module === "market_education" && h.reason === "unreadable") && refused.errors.some((e: string) => /market_data read refused/.test(e)), refused?.held)
    const thinDb = world(); thinDb.tables.market_data = [{ ...MARKET_A, sold_listings_30d: 0, new_listings_30d: 0, active_listings: 0, avg_days_on_market: 0, months_of_inventory: 0, price_trend_pct_1yr: 0 }]
    const thinRes = await heldOf(thinDb, BA)
    check("a reading with ONE measured figure is held as thin (one number out of context is not printed)", thinRes?.held?.some((h: any) => h.module === "market_education" && /^thin:/.test(h.reason)), thinRes?.held)
    const noneDb = world({ noFacts: true })
    check("no reading on file at all is held as none_on_file", (await heldOf(noneDb, BA))?.held?.some((h: any) => h.module === "market_education" && h.reason === "none_on_file"))

    // The chart is read through the LAYOUT (assembleNewsletterHtml with an editorial record and the tenant's frame).
    const layoutWith = (pulse: any) => {
      if (!assemble || !pulse) return ""
      const ed = { format: "newsletter_editorial_v1", edition: "agent", thesis: { key: "supply_shift", title: "What the supply of homes in Naples is telling buyers and sellers", angle: "", cta: { label: "Ask for the reading for your street", outcome: "a short note on this month's supply" }, variants: [] }, pulse, held: [], event: null, spotlight: null, qa: null }
      const secs = [{ id: "s-mkt", section_type: "market_update", title: "Market pulse", content: "<p>Supply is steady.</p>", order_index: 1, plan_module: "market_education" }]
      return String(assemble({ context: { campaignId: "c-chart", brokerageId: BA, campaignSubject: "Chart", campaignBodyHtml: "" }, sections: secs, editorial: ed, brand: FRAME_A, storedSections: secs, recipientPersona: null, issueDate: day(0) })?.html ?? "")
    }
    const withChart = layoutWith(p)
    const chartAt = withChart.indexOf('data-chart="supply_vs_sales"')
    check("the chart is drawn ONLY with a sourced axis label (both counts over the SAME window, the source under it)", chartAt >= 0 && /data-axis-label>Homes, 30 days to /.test(withChart) && /Source: RentCast market data/.test(withChart.slice(chartAt)), chartAt >= 0 ? withChart.slice(chartAt, chartAt + 200) : assemble ? "no chart in the layout" : absent("assembleNewsletterHtml"))
    check("…and no chart without a source, or with only one of the two counts", chartAt >= 0 && !layoutWith({ ...p, source: " " }).includes("data-chart") && !layoutWith({ ...p, figures: p.figures.filter((f: any) => f.key !== "new_30d") }).includes("data-chart"))
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("3 · Z17 — the event card, the property spotlight, the community Q&A (verified or held; labelled distinctly)")
  {
    const db = world()
    const g = gather ? (await quiet(() => gather(db, { brokerageId: BA, agentId: AGA1, now: NOW, localFacts: [EVENT_A], topics: TOPICS_A, audienceCities: ["Naples"] }))).r as any : null
    const ev = g?.candidates?.find((c: any) => c.module === "local_event")?.card?.event
    check("a VERIFIED event becomes a card: exact date, place, public source and its confidence", ev?.date === EVENT_A.eventStart && ev.endDate === EVENT_A.eventEnd && /Cambier Park/.test(ev.place) && ev.sourceUrl === EVENT_A.url && ev.sourceName === "City of Naples", ev ?? g?.candidates?.map((c: any) => c.module))
    for (const [what, f, reason] of [["no public source", EVENT_B_UNSOURCED, "no_source"], ["no place", { ...EVENT_A, venue: null, city: null }, "no_place"], ["unconfirmed details", { ...EVENT_A, confidence: 0.4 }, "low_confidence"]] as const) {
      const r = gather ? (await quiet(() => gather(world(), { brokerageId: BA, agentId: null, now: NOW, localFacts: [f], topics: [], audienceCities: ["Naples"] }))).r as any : null
      check(`an event with ${what} is HELD (${reason}) — no event card and no other module in its slot`, r?.held?.some((h: any) => h.module === "local_event" && h.reason === reason && /Nothing else takes its place/.test(h.sentence)) && !r.candidates.some((c: any) => c.module === "local_event"), r?.held)
    }
    const sp = g?.candidates?.find((c: any) => c.module === "active_listing")?.card?.spotlight
    check("the spotlight carries the brokerage's representation and the current price", sp?.representation === "Listed by Alder Realty" && sp.price === "$725,000" && sp.address === "18 Bayview Court", sp)
    check("…and a photo ONLY with recorded rights: the attested owner upload (not the MLS feed, not another tenant's row), with its alt text and credit", sp?.photo?.url === PHOTO_OWNED && sp.photo.alt === ALT_OWNED && sp.photo.credit === "Photo: Alder Realty" && sp.photoHeld === null, sp?.photo)
    const mlsOnly = world(); mlsOnly.tables.listing_media = mlsOnly.tables.listing_media.filter((m: Row) => m.photo_source === "idx_mls")
    const g2 = gather ? (await quiet(() => gather(mlsOnly, { brokerageId: BA, agentId: AGA1, now: NOW, localFacts: [], topics: [], audienceCities: ["Naples"] }))).r as any : null
    const sp2 = g2?.candidates?.find((c: any) => c.module === "active_listing")?.card?.spotlight
    check("with only an MLS-fed photo, NO photo is shown and the reader is told why (a typographic panel stands in)", !!sp2 && sp2.photo === null && /No photo with recorded rights/.test(sp2.photoHeld ?? ""), sp2)
    const qa = g?.candidates?.find((c: any) => c.module === "community_value")?.card?.qa
    const gB = gather ? (await quiet(() => gather(world(), { brokerageId: BB, agentId: AGB1, now: NOW, localFacts: [], topics: TOPICS_B, audienceCities: ["Sarasota"] }))).r as any : null
    const qaB = gB?.candidates?.find((c: any) => c.module === "community_value")?.card?.qa
    check("a first-party question and a public question carry DISTINCT labels (the public one never reads as our clients')", qa?.source === "first_party" && qa.label === "A question our clients keep asking" && qaB?.source === "public" && qaB.label === "Asked in public conversation, not by our clients", { qa, qaB })
    check("a question carrying a consumer's handle is never the card; the clean question takes the slot (and no contradictory held band)", qaB?.topicId === T_PUB_B && !gB.held.some((h: any) => h.module === "community_value"))
    const gHandle = gather ? (await quiet(() => gather(world(), { brokerageId: BB, agentId: null, now: NOW, localFacts: [], topics: [TOPICS_B[0]], audienceCities: [] }))).r as any : null
    check("with ONLY an identifiable question, the Q&A is HELD (identifiable_detail:handle) and nothing is paraphrased around it", gHandle?.held?.some((h: any) => h.module === "community_value" && h.reason === "identifiable_detail:handle") && !gHandle.candidates.some((c: any) => c.module === "community_value"), gHandle?.held)
    // Each kind of identifiable detail, read through the PUBLIC path: the only question on file carries it → the Q&A is held
    // with that kind named; a clean question becomes the card.
    const qaHeldFor = async (title: string) => {
      if (!gather) return { held: null as string | null, card: false }
      const r = (await quiet(() => gather(world(), { brokerageId: BB, agentId: null, now: NOW, localFacts: [], topics: [topic({ id: T_PUB_B, topic_title: title, categories: ["market_pulse"] })], audienceCities: [] }))).r as any
      return { held: r?.held?.find((h: any) => h.module === "community_value")?.reason ?? null, card: !!r?.candidates?.some((c: any) => c.module === "community_value") }
    }
    const kinds = { email: await qaHeldFor("Write me at ann@example.test about selling"), phone: await qaHeldFor("Call 239-555-0199 about my listing"), handle: await qaHeldFor("@sunny_seller wants to know when to list"), street: await qaHeldFor("We live at 12 Palm Court and want to sell") }
    check("an email, a phone, a handle and a street address in a question each hold the Q&A, the kind named (identifiable_detail:<kind>)", kinds.email.held === "identifiable_detail:email" && kinds.phone.held === "identifiable_detail:phone" && kinds.handle.held === "identifiable_detail:handle" && kinds.street.held === "identifiable_detail:street_address" && !kinds.email.card && !kinds.phone.card && !kinds.handle.card && !kinds.street.card, kinds)
    const clean = await qaHeldFor("Should you downsize before or after you sell?")
    check("CONTROL — …and a clean question becomes the card, nothing held", clean.card && clean.held === null, clean)
    // A personal NAME, carried by each cue (relation, attribution, self-introduction, sign-off), in a PUBLIC question and in a
    // FIRST-PARTY one: the Q&A is held (identifiable_detail:name), never paraphrased around.
    const named = {
      relation: await qaHeldFor("My husband John and I want to downsize — sell first?"),
      attribution: await qaHeldFor("Sarah K. asks: should we wait to list?"),
      introduction: await qaHeldFor("My name is Dana and we're relocating — rent first?"),
      signOff: await qaHeldFor("Should we sell before we buy? — Tom R."),
    }
    check("NEGATIVE — a NAME in a public question (relation, attribution, self-introduction, sign-off) holds the Q&A (identifiable_detail:name), no card", Object.values(named).every((k) => k.held === "identifiable_detail:name" && !k.card), named)
    const firstParty = gather ? (await quiet(() => gather(world(), { brokerageId: BA, agentId: null, now: NOW, localFacts: [], topics: [topic({ id: T_FAQ_A, topic_title: "Is it smarter to rent before buying? Thanks, Sarah", categories: ["faq"] })], audienceCities: [] }))).r as any : null
    const fpHeld = firstParty?.held?.find((h: any) => h.module === "community_value")
    check("NEGATIVE — a NAME in a FIRST-PARTY question (a sign-off) holds the Q&A too, said in words", fpHeld?.reason === "identifiable_detail:name" && /held until it can be asked without one/.test(fpHeld.sentence ?? "") && !firstParty.candidates.some((c: any) => c.module === "community_value"), firstParty?.held)
    const unnamed = { title: await qaHeldFor("Should I Sell Before I Buy?"), place: await qaHeldFor("Is Cambier Park a good place to live?"), relation: await qaHeldFor("My husband and I want to downsize — sell first?"), crowd: await qaHeldFor("Everyone asks whether to wait for spring") }
    check("CONTROL — a Title-Cased question, a place name, a relation with no name and a crowd ('Everyone asks') are NOT names: each becomes the card", Object.values(unnamed).every((k) => k.card && k.held === null), unnamed)
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("4 · Z07 / Z17 — the editorial arbiter's 0–5 rubric; a critical failure blocks")
  {
    const db = world()
    const g = gather ? (await quiet(() => gather(db, { brokerageId: BA, agentId: AGA1, now: NOW, localFacts: [EVENT_A], topics: TOPICS_A, audienceCities: ["Naples"] }))).r as any : null
    const t = choose && g ? choose(thesisIn({ goal: "Helping first-time buyers this spring", candidates: g.candidates, held: g.held })) : null
    const plan = select && t ? select(g.candidates, { thesis: t, held: g.held, now: NOW }) : null
    const rec = recordFromPlan && plan ? recordFromPlan(plan) : null
    const drafted = (Z.model({ prompt: render && plan ? render(plan) : "" }) as any).object.sections
    const good = stamp && plan ? stamp(drafted, plan) : []
    const frame = FRAME_A
    const rv = (o: Record<string, unknown>) => (score ? score({ sections: good, editorial: rec, stage: "send", tenantId: BA, frame, now: NOW, ...o }) : null)
    const ok = rv({})
    check("the good issue passes: 8 categories scored 0–5, no critical failure, the lead inside 120–220 words", !!ok && !ok.blocked && Object.keys(ok.scores).length === 8 && Object.values(ok.scores).every((s: any) => s.score >= 0 && s.score <= 5) && ok.scores.recipient_usefulness.score >= 3, ok ? { total: ok.total, critical: ok.critical, notes: ok.scores.recipient_usefulness.notes } : absent("scoreEditorialIssue"))
    const swap = (pred: (s: any) => boolean, f: (s: any) => any) => good.map((s: any) => (pred(s) ? f(s) : s))
    const leadFig = rv({ sections: swap((s) => s.plan_module === "lead_feature", (s) => ({ ...s, content: s.content + "<p>Homes here sell for about $500,000.</p>" })) })
    check("a figure in the LEAD story is a critical source-fidelity failure (blocked)", !!leadFig?.blocked && leadFig.critical.some((c: any) => c.category === "source_fidelity" && /^unsourced_figure:lead_feature/.test(c.reason)), leadFig?.critical)
    const mktFig = rv({ sections: swap((s) => s.plan_module === "market_education", (s) => ({ ...s, content: s.content.replace("$615,000", "$650,000") })) })
    check("a market figure the READING does not hold is blocked (figure_not_in_reading)", !!mktFig?.blocked && mktFig.critical.some((c: any) => c.reason === "figure_not_in_reading:$650,000"), mktFig?.critical)
    const dump = rv({ sections: swap((s) => s.plan_module === "evergreen_education" || s.plan_module === "community_value", (s) => ({ ...s, content: "<p>Clean the gutters before the rain. Replace the furnace filters. Test the smoke alarms. Mulch the lawn beds. Check the dryer vents. Flush the water heater.</p>" })) })
    check("a maintenance dump is a critical thematic failure (never the issue)", !!dump?.blocked && dump.critical.some((c: any) => /^maintenance_dump:/.test(c.reason)), dump?.critical)
    const aside = rv({ sections: swap((s) => s.plan_module === "evergreen_education" || s.plan_module === "community_value", (s) => ({ ...s, content: `${s.content}<p>While you are at it, the dryer vent is worth a look before winter.</p>` })) })
    check("CONTROL — a home-care line as an aside in a module is allowed (noted, not blocked)", !!aside && !aside.critical.some((c: any) => /^maintenance_dump:/.test(c.reason)) && aside.scores.thematic_coherence.notes.some((n: string) => /home-care line/.test(n)), aside?.critical)
    const noLead = rv({ sections: good.filter((s: any) => s.plan_module !== "lead_feature") })
    check("no lead story → blocked (no_lead_story)", !!noLead?.blocked && noLead.critical.some((c: any) => c.reason === "no_lead_story"))
    const offT = rec ? rv({ editorial: { ...rec, thesis: { ...rec.thesis, key: "investor_numbers" } } }) : null
    check("a module that does not serve the thesis → blocked (off_thesis_module)", !!offT?.blocked && offT.critical.some((c: any) => /^off_thesis_module:/.test(c.reason)), offT?.critical)
    check("send stage with NO brand frame → blocked (no_sender_identity, no_brand_frame)", !!rv({ frame: null })?.critical.some((c: any) => c.reason === "no_sender_identity") && !!rv({ frame: null })?.critical.some((c: any) => c.reason === "no_brand_frame"))
    check("ANOTHER tenant's brand frame → blocked (cross_tenant_brand)", !!rv({ frame: { ...frame, tenantId: BB } })?.critical.some((c: any) => c.reason === "cross_tenant_brand"))
    check("no real business address → blocked (no_business_address)", !!rv({ frame: { ...frame, postalAddress: null } })?.critical.some((c: any) => c.reason === "no_business_address"))
    check("an agent edition with no agent identity → blocked (no_agent_identity)", !!rv({ frame: { ...frame, agentName: null } })?.critical.some((c: any) => c.reason === "no_agent_identity"))
    check("a spotlight photo without alt text → blocked (accessibility)", !!rec?.spotlight?.photo && !!rv({ editorial: { ...rec, spotlight: { ...rec.spotlight, photo: { ...rec.spotlight.photo, alt: "" } } } })?.critical.some((c: any) => c.category === "accessibility" && c.reason === "image_without_alt"))
    check("a hard fair-housing flag → blocked (legal compliance)", !!rv({ fairHousingFlags: ["steering"] })?.critical.some((c: any) => c.reason === "fair_housing:steering"))
    check("the block reason names category and reason, ≤ 300 characters", !!blockReason && !!leadFig && /^editorial_review:source_fidelity:unsourced_figure:lead_feature/.test(blockReason(leadFig)) && blockReason(leadFig).length <= 300)

    // A figure written in WORDS is held to the same rule, read by THE one finder (lib/cma/customer-facing-guard.ts writtenAmounts).
    const crits = (r: any) => (r?.critical ?? []).map((c: any) => c.reason)
    const inLead = (txt: string) => rv({ sections: swap((s) => s.plan_module === "lead_feature", (s) => ({ ...s, content: s.content + `<p>${txt}</p>` })) })
    const inMarket = (from: string, to: string) => rv({ sections: swap((s) => s.plan_module === "market_education", (s) => ({ ...s, content: s.content.replace(from, to) })) })
    const leadWords = inLead("A typical home here sells for about six hundred fifty thousand dollars.")
    check("NEGATIVE — a money figure written in WORDS in the lead is a critical source-fidelity failure (unsourced_figure:lead_feature:words:650000)", !!leadWords?.blocked && crits(leadWords).includes("unsourced_figure:lead_feature:words:650000"), crits(leadWords))
    const mktWordsBad = inMarket("$615,000", "six hundred ninety-nine thousand dollars")
    check("NEGATIVE — a market figure written in words that the READING does not hold is blocked (figure_not_in_reading:words:699000)", !!mktWordsBad?.blocked && crits(mktWordsBad).includes("figure_not_in_reading:words:699000"), crits(mktWordsBad))
    const pctWordsBad = inMarket("up 2.1%", "up three point five percent")
    check("NEGATIVE — a percentage written in words that the reading does not hold is blocked (figure_not_in_reading:words:3.5%)", !!pctWordsBad?.blocked && crits(pctWordsBad).includes("figure_not_in_reading:words:3.5%"), crits(pctWordsBad))
    const pctDigitWord = inMarket("up 2.1%", "up 9.9 percent")
    check("NEGATIVE — a percentage in digits with the WORD 'percent' is a figure too (figure_not_in_reading:9.9 percent)", !!pctDigitWord?.blocked && crits(pctDigitWord).includes("figure_not_in_reading:9.9 percent"), crits(pctDigitWord))
    const spotWordsBad = rv({ sections: swap((s) => s.plan_module === "active_listing", (s) => ({ ...s, content: s.content.replace("$725,000", "seven hundred thousand dollars") })) })
    check("NEGATIVE — a spotlight price written in words that is not the listing's is blocked (figure_not_on_listing:words:700000)", !!spotWordsBad?.blocked && crits(spotWordsBad).includes("figure_not_on_listing:words:700000"), crits(spotWordsBad))
    const mktWordsOk = inMarket("$615,000", "six hundred fifteen thousand dollars")
    const pctWordsOk = inMarket("up 2.1%", "up two point one percent")
    const spotWordsOk = rv({ sections: swap((s) => s.plan_module === "active_listing", (s) => ({ ...s, content: s.content.replace("$725,000", "seven hundred twenty-five thousand dollars") })) })
    check("CONTROL — the reading's own figures written in words (six hundred fifteen thousand; two point one percent) and the listing's price in words pass", !!mktWordsOk && !mktWordsOk.blocked && !!pctWordsOk && !pctWordsOk.blocked && !!spotWordsOk && !spotWordsOk.blocked, { m: crits(mktWordsOk), p: crits(pctWordsOk), s: crits(spotWordsOk) })
    const notFigures = inLead("Since two thousand twenty, forty-two families have asked us the same three questions.")
    check("CONTROL — a year and a count written in words are not money figures (nothing blocked)", !!notFigures && !notFigures.blocked, crits(notFigures))
    const FIN = await load("lib/cma/customer-facing-guard.ts")
    const wa = fn(FIN, "writtenAmounts")
    check("CONTROL — THE one finder (lane ZD2's) still reads a worded amount in a specimen", !!wa && wa("about six hundred fifty thousand").some((a: any) => a.value === 650000), wa ? wa("about six hundred fifty thousand") : absent("writtenAmounts"))
    // The finder used to read "two point one" as TWO amounts (2 and 1), so "two point one percent" could never match a 2.1% reading.
    check("NEGATIVE — that finder reads a worded DECIMAL as one amount ('two point one' is 2.1, never 2 and 1), with a tolerance of half its last digit", !!wa && JSON.stringify(wa("two point one").map((a: any) => [a.value, a.tolerance])) === JSON.stringify([[2.1, 0.05]]), wa ? wa("two point one") : absent("writtenAmounts"))

    // A NAME in the reader question, or in the community answer, is a legal failure (the person is identified either way).
    const qaNamed = rec?.qa ? rv({ editorial: { ...rec, qa: { ...rec.qa, question: "Sarah K. asks: should we wait to list?" } } }) : null
    check("NEGATIVE — a reader question carrying a NAME is a critical legal failure (identifiable_detail:name)", !!qaNamed?.blocked && qaNamed.critical.some((c: any) => c.category === "legal_compliance" && c.reason === "identifiable_detail:name"), crits(qaNamed))
    const answerNamed = rv({ sections: swap((s) => s.plan_module === "community_value", (s) => ({ ...s, content: s.content + "<p>My neighbor Ruth asked the same thing last spring.</p>" })) })
    check("NEGATIVE — a NAME that reaches the community answer is blocked (identifiable_detail_in_answer:name)", !!answerNamed?.blocked && crits(answerNamed).includes("identifiable_detail_in_answer:name"), crits(answerNamed))
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("5 · P10 — the REAL writer: two no-fact tenants no longer get byte-identical prompts; a rubric failure keeps nothing")
  let writerA: any = null
  {
    // Tenant A' and B' with NO local facts (no reading, no listing, no event, no topic) but different audiences.
    const db = world({ noFacts: true })
    db.tables.newsletter_subscribers = db.tables.newsletter_subscribers.filter((s: Row) => !(s.brokerage_id === BB && ["downsize"].includes(s.contact?.contact_persona)))
    const ctxA = { userId: U_AGA1, brokerageId: BA }, ctxB = { userId: U_AGB1, brokerageId: BB }
    Z.prompts = []
    const a = author ? await quiet(() => author({ ctx: ctxA, client: db, topic: "Monthly newsletter", template: "modern" })) : { r: undefined, threw: absent("authorNewsletterContent") }
    const b = author ? await quiet(() => author({ ctx: ctxB, client: db, topic: "Monthly newsletter", template: "modern" })) : { r: undefined, threw: "absent" }
    const [pa, pb] = Z.prompts
    const thesisLine = (p: string) => /^Thesis: .+$/m.exec(p ?? "")?.[0] ?? null
    check("two tenants with NO local facts and different audiences get DIFFERENT writer prompts (base: byte-identical)", !!pa && !!pb && pa !== pb && thesisLine(pa) !== thesisLine(pb) && !!thesisLine(pa) && !!thesisLine(pb), { a: thesisLine(pa), b: thesisLine(pb), threw: a.threw ?? b.threw })
    check("…each written to its own audience's thesis (first-time buyers → the first-home path; seniors → equity)", (a.r as any)?.thesis?.key === "first_home_path" && (b.r as any)?.thesis?.key === "equity_without_a_number", { a: (a.r as any)?.thesis?.key, b: (b.r as any)?.thesis?.key })
    const db0 = world({ noFacts: true }); db0.tables.newsletter_subscribers = []
    Z.prompts = []
    const n1 = author ? await quiet(() => author({ ctx: ctxA, client: db0, topic: "Monthly newsletter", template: "modern" })) : { r: undefined, threw: "absent" }
    await quiet(() => author ? author({ ctx: ctxB, client: db0, topic: "Monthly newsletter", template: "modern" }) : Promise.resolve(null))
    check("CONTROL — with NOTHING to differ on (no audience, no facts, a generic topic) the two prompts are the same", !!Z.prompts[0] && Z.prompts[0] === Z.prompts[1])
    check("…and that issue is the approved educational one, with the agent ASKED for the audience and a goal", (n1.r as any)?.thesis?.key === "approved_educational" && /who the audience is/.test((n1.r as any)?.thesis?.askAgent ?? ""), (n1.r as any)?.thesis?.askAgent ?? n1.threw)

    // Tenant A with its verified facts and a goal: the draft is kept with its thesis and the rubric's verdict.
    const dbA = world()
    const w = author ? await quiet(() => author({ ctx: ctxA, client: dbA, topic: "Helping first-time buyers this spring", template: "modern" })) : { r: undefined, threw: absent("authorNewsletterContent") }
    writerA = { db: dbA, out: w.r }
    const art = dbA.tables.ai_generated_content[0]
    check("the writer keeps a draft with its THESIS and the arbiter's REVIEW (stored on the artifact for the creator and the approver)", (w.r as any)?.success === true && (w.r as any).thesis?.key === "first_home_path" && (w.r as any).editorialReview?.blocked === false && art?.metadata?.editorial_review?.format === "newsletter_editorial_review_v1" && art.metadata.section_plan?.thesis?.key === "first_home_path", (w.r as any)?.error ?? w.threw ?? (w.r as any)?.editorialReview?.critical)
    const lead = ((w.r as any)?.sections ?? []).find((s: any) => s.plan_module === "lead_feature" && !(s.target_personas ?? []).length)
    check("the lead story carries the issue's editorial record (thesis, pulse, cards) — stamped by the server's plan", lead?.editorial?.issue?.format === "newsletter_editorial_v1" && lead.editorial.issue.thesis.key === "first_home_path" && lead.editorial.issue.pulse?.rowId === MD_A && lead.editorial.issue.event?.topicId === T_EVENT_A && lead.editorial.issue.spotlight?.listingId === LST_A && lead.editorial.issue.qa?.topicId === T_FAQ_A, lead?.editorial ?? (w.r as any)?.sections?.map((s: any) => s.plan_module))
    // Tenant B's issue holds its market reading, so its thesis plans the explainer AND the Q&A — two modules that both own
    // section_type "tips" (the case where stamping by type alone gave both sections the first owner's module).
    const wB = author ? await quiet(() => author({ ctx: ctxB, client: world(), topic: "Monthly newsletter", template: "modern" })) : { r: undefined, threw: "absent" }
    const tipsStamped = ((wB.r as any)?.sections ?? []).filter((s: any) => s.section_type === "tips").map((s: any) => s.plan_module).sort()
    const tipsPlanned = ((wB.r as any)?.sectionPlan?.selected ?? []).filter((s: any) => s.sectionType === "tips").map((s: any) => s.module).sort()
    check("the explainer and the Q&A (both `tips`) are stamped to their OWN modules (the writer's type picks between owners)", tipsPlanned.length >= 2 && new Set(tipsStamped).size === tipsStamped.length && tipsStamped.join(",") === tipsPlanned.join(","), { stamped: tipsStamped, planned: tipsPlanned })

    for (const [what, tamper, reason] of [["a figure in the lead", "lead_figure", /lead story states a figure \(\$500,000\) that has no source/], ["a figure written in WORDS in the lead", "lead_words", /lead story states a figure \(\$650,000 \(written out in words\)\) that has no source/], ["a market figure the reading does not hold", "market_figure", /\$650,000, which is not in this month's market reading/]] as const) {
      const dbT = world(); TAMPER = tamper as any
      const wt = author ? await quiet(() => author({ ctx: ctxA, client: dbT, topic: "Helping first-time buyers this spring", template: "modern" })) : { r: undefined, threw: "absent" }
      TAMPER = null
      const said = String((wt.r as any)?.error ?? "")
      check(`a draft with ${what} FAILS the editorial review: refused in PLAIN words (what is wrong, what to do; no code), nothing stored, usage not counted`, (wt.r as any)?.success === false && /editorial review/.test(said) && reason.test(said) && LEAKS(said).snake.length === 0 && !/\b[a-z]+:[a-z$]/.test(said) && dbT.tables.ai_generated_content.length === 0 && Z.usage === 0, said || wt.threw)
    }
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("6 · Z17 / Z09 — the creator and the scheduled sender: the editorial issue, signed with THIS tenant's brand")
  const FORGED = { format: "newsletter_editorial_v1", edition: "agent", thesis: { key: "investor_numbers", title: "Forged", angle: "x", cta: { label: "Click here", outcome: "x" }, variants: [] }, pulse: { rowId: "forged", area: "Elsewhere", source: "made up", asOf: day(0), updatedAt: null, figures: [{ key: "median_sale_price", label: "Median", value: "$999,999", raw: 999999, window: "x" }], stance: null, uncertainty: [] }, held: [], event: null, spotlight: null, qa: null }
  async function authorAndCreate(db: MemClient, ctx: { userId: string; brokerageId: string }, topicText: string, title: string) {
    Z.mem = db
    const a = author ? await quiet(() => author({ ctx, client: db, topic: topicText, template: "modern" })) : { r: undefined, threw: absent("authorNewsletterContent") }
    const ar = a.r as any
    if (!ar?.success || !create) return { a: ar, row: null as Row | null, err: ar?.error ?? a.threw }
    const forged = (ar.sections as any[]).map((s) => (s.section_type === "agent_intro" && !(s.target_personas ?? []).length ? { ...s, plan_module: "market_education", editorial: { format: "newsletter_editorial_v1", thesis: "investor_numbers", module: "lead_feature", issue: FORGED } } : s))
    const c = await quiet(() => create({ ctx, client: db, title, subjectLine: title, content: forged, scheduledAt: new Date(NOW.getTime() - 3_600_000).toISOString(), authoredContentId: ar.contentId }))
    const row = (c.r as any)?.success ? db.tables.newsletter_campaigns.find((x: Row) => x.id === (c.r as any).newsletter.id) ?? null : null
    if (row) { row.approval_status = "approved"; row.status = "scheduled" }
    return { a: ar, row, err: (c.r as any)?.error ?? c.threw }
  }
  const cloneIssue = (db: MemClient, src: Row, over: Record<string, unknown>) => {
    const nid = id("6", db.tables.newsletter_campaigns.length + 50)
    db.tables.newsletter_campaigns.push({ ...src, id: nid, status: "scheduled", approval_status: "approved", defer_reason: null, ...over })
    for (const s of db.tables.newsletter_sections.filter((x: Row) => x.newsletter_id === src.id)) db.tables.newsletter_sections.push({ ...s, id: `${nid}-${s.id}`, newsletter_id: nid })
    return nid
  }
  let agentIssue: { db: MemClient; row: Row | null; a: any } = { db: world(), row: null, a: null }
  {
    const db = world()
    const made = await authorAndCreate(db, { userId: U_AGA1, brokerageId: BA }, "Helping first-time buyers this spring", "April in Naples")
    agentIssue = { db, row: made.row, a: made.a }
    const stored = made.row ? fromStored?.(JSON.parse(String(made.row.content))) : null
    check("the creator STRIPS a forged editorial record and restamps the server's (the browser never supplies the thesis or a figure)", !!stored && stored.thesis.key === made.a?.thesis?.key && stored.pulse?.rowId === MD_A && !String(made.row?.content).includes("$999,999"), stored?.thesis ?? made.err)
    // first-party sections of the campaign: newsletter_sections rows carry the persona variants
    const out = await runCron()
    const sent = [...Z.sent]
    const camp = db.tables.newsletter_campaigns.find((x: Row) => x.id === made.row?.id)
    check("CARRIED — the agent edition SENDS to the agent's five subscribers (and nobody else's), campaign 'sent'", sent.length === 5 && camp?.status === "sent" && sent.every((s) => /^reader0[1-5]@/.test(s.to)), { sent: sent.map((s) => s.to), status: camp?.status, reason: camp?.defer_reason, out: (out.r as any)?.results?.[0] ?? out.threw })
    const html = String(sent.find((s) => s.to === "reader01@example.test")?.html ?? "")
    const htmlDown = String(sent.find((s) => s.to === "reader04@example.test")?.html ?? "")
    check("the email is the EDITORIAL layout (the issue's thesis on its root), never the stacked list", /class="nl-issue" data-editorial-thesis="[a-z_]+" data-edition="agent"/.test(html), html.slice(0, 200))
    check("the masthead is THIS tenant's: its brand colour and its logo (alt = the brand name), never another tenant's or a platform token", html.includes("background:#1f4e5f") && /<img src="https:\/\/cdn\.example\.test\/brand\/alder-wordmark\.png" alt="Alder Realty[^"]*"/.test(html) && !/Birch/.test(html))
    const asRead = new Date(`${MARKET_A.data_date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
    check("the market pulse prints the RECORD's figures with window, source and as-of (dates as a reader writes them, never ISO); the chart has its sourced axis label", html.includes("$615,000") && html.includes(`30 days to ${asRead}`) && html.includes(`Source: RentCast market data · as of ${asRead}`) && /data-axis-label>Homes, 30 days to/.test(html) && html.includes("Balanced market") && !/\b\d{4}-\d{2}-\d{2}\b/.test(visibleText(html)), { asRead, iso: visibleText(html).match(/\b\d{4}-\d{2}-\d{2}\b/g) })
    check("the event card: exact date, place, the source's name and link", html.includes("Naples Harbor Arts Fair") && html.includes("Cambier Park") && html.includes(`href="${EVENT_A.url}"`) && html.includes("City of Naples"))
    check("the spotlight: the licensed photo with its alt text and credit (never the MLS or the other tenant's), the representation, the price, a link to the listing", html.includes(PHOTO_OWNED) && !html.includes(PHOTO_MLS) && !html.includes(PHOTO_OTHER_TENANT) && html.includes(`alt="${ALT_OWNED}"`) && html.includes("Photo: Alder Realty") && html.includes("Listed by Alder Realty") && html.includes("$725,000") && html.includes(`${ORIGIN}/listings/${LST_A}`))
    check("the Q&A is labelled first-party (and not as a public question)", html.includes('data-qa-source="first_party"') && html.includes("A question our clients keep asking") && !html.includes("Asked in public conversation"))
    check("ONE restrained next step, and the sender's identity card (agent, License #, brokerage, office)", count(html, ">Your next step<") === 1 && html.includes("Maya Torres") && html.includes("FL License # SL3300001") && html.includes("Alder Realty Harbor Office"))
    const variant = (made.a?.thesis?.variants ?? []).find((v: any) => v.persona === "downsize")
    check("DIFFERENT RECIPIENTS, DIFFERENT THESES: the downsizer reads the downsize lead story, the first-time buyer the issue's own", !!variant && h1Of(htmlDown) === variant.title && h1Of(html) !== h1Of(htmlDown) && h1Of(html) === made.a?.thesis?.title, { first: h1Of(html), down: h1Of(htmlDown), variant: variant?.title })
    const vis = visibleText(html), leaks = LEAKS(vis)
    check("CARRIED — nothing machine-shaped reaches the reader (no snake_case, no UUID in the visible text)", leaks.snake.length === 0 && leaks.uuid.length === 0, leaks)
    check("CONTROL — the leak scanner still sees a snake_case token and a UUID in a specimen", LEAKS("held_module " + BA).snake.length === 1 && LEAKS("x " + BA).uuid.length === 1)
    check("the dispatcher is handed the signing agent's USERS id (not the agents id) — its signature waterfall reads users", sent.length > 0 && sent.every((s) => s.userId === U_AGA1), sent.map((s) => s.userId).slice(0, 2))
    writeRender("agent-edition-first_time", html)
    writeRender("agent-edition-downsize", htmlDown)

    // CARRIED: the real email footer appended downstream (assembleEmail) — unsubscribe + business address + advertisement.
    const AE = await load("lib/kernel/communications/assemble-email.ts")
    const ae = fn(AE, "assembleEmail")
    const footed = ae && html ? await quiet(() => ae({ bodyHtml: html, bodyText: String(sent[0]?.text ?? ""), userId: U_AGA1, brokerageId: BA, contactId: C(1), commercial: true, channelPurpose: "campaign" })) : null
    const fh = String((footed?.r as any)?.html ?? "")
    check("CARRIED — the email footer (assembleEmail) appends a working unsubscribe link, the brokerage's postal address and the advertisement label", /\/unsubscribe\?c=/.test(fh) && fh.includes("410 Harbor Street") && fh.includes("34102") && fh.includes("Advertisement"), footed?.threw ?? fh.slice(-400))
    if (fh) writeRender("agent-edition-first_time-with-footer", fh)
    const fhDown = ae && htmlDown ? String(((await quiet(() => ae({ bodyHtml: htmlDown, userId: U_AGA1, brokerageId: BA, contactId: C(4), commercial: true, channelPurpose: "campaign" }))).r as any)?.html ?? "") : ""
    if (fhDown) writeRender("agent-edition-downsize-with-footer", fhDown)

    // The PRINT / PDF form of the same issue carries the legal imprint itself.
    if (assemble && made.row && frameFor) {
      const issueSections = JSON.parse(String(made.row.content))
      const fr = (await quiet(() => frameFor(db, made.row))).r as any
      const secs = resolveSections ? ((await quiet(() => resolveSections({ brokerageId: BA, newsletterId: made.row!.id, recipientPersona: "first_time", recipientLocation: null }))).r as any) ?? [] : []
      const print = fr?.ok ? assemble({ context: { campaignId: made.row.id, brokerageId: BA, campaignSubject: "April in Naples", campaignBodyHtml: "" }, sections: secs, editorial: stored, brand: fr.frame, storedSections: issueSections, recipientPersona: "first_time", form: "print", issueDate: day(0) }) : null
      check("the PRINT form carries the postal address, the advertisement line and no email-only reply prompt", !!print && print.html.includes("410 Harbor Street") && /This is an advertisement/.test(print.html) && !/reply to this email/.test(print.html), print?.html?.slice(-300) ?? fr?.reason)
      if (print) writeRender("agent-edition-print", `<!doctype html><html><head><meta charset="utf-8"><title>print</title></head><body style="margin:0">${print.html}</body></html>`)
    }
  }
  {
    // Tenant B: a stale reading, an unsourced event, a public question, no brand colour or logo.
    const db = world()
    const made = await authorAndCreate(db, { userId: U_AGB1, brokerageId: BB }, "Monthly newsletter", "This month at Birch Homes")
    await runCron()
    const sent = [...Z.sent]
    const html = String(sent[0]?.html ?? "")
    check("tenant B sends its own edition to its own four subscribers (no tenant A reader)", sent.length === 4 && sent.every((s) => /^reader1[1-4]@/.test(s.to)), { sent: sent.map((s) => s.to), err: made.err, reason: db.tables.newsletter_campaigns[0]?.defer_reason })
    check("its thesis differs from tenant A's (a different audience, a different issue)", !!made.a?.thesis?.key && made.a.thesis.key !== agentIssue.a?.thesis?.key, `${made.a?.thesis?.key} vs ${agentIssue.a?.thesis?.key}`)
    // WAVE 159 round QZ (lane QN — the owner: "those sections if nothing is new, then dont show those sections for that market"):
    // a held module is OMITTED from what readers get — no band, no slot, no note — and the issue reflows; its reason stays on
    // the STAFF record (editorial.held), where the agent reads it. TOMBSTONE: "a visible held band" (data-held-module +
    // "too old to describe this month" in the reader's html). SURVIVOR: the staff record + the omission asserted below.
    const recB = made.row ? fromStored?.(JSON.parse(String(made.row.content))) : null
    const heldB = (recB?.held ?? []) as Array<{ module: string; sentence: string }>
    check("THE MISSING READING HOLDS THE MODULE: a visible held band, no market figure, no chart — SUPERSEDED (wave 159 round QZ, lane QN): the band is gone; the module is OMITTED (no market block, no held band, no figure, no chart) and the reason is kept on the staff record", !!html && !html.includes('data-rung="market"') && !html.includes("data-held-module") && !/held this issue/i.test(visibleText(html)) && !html.includes("data-chart") && !/\$\d/.test(visibleText(html)) && heldB.some((h) => h.module === "market_education" && /too old to describe this month/.test(h.sentence)), heldB)
    check("the unsourced event is held in words (no event card, no tip in its slot) — SUPERSEDED (wave 159 round QZ, lane QN): the words are on the staff record only; the event is OMITTED from the issue, no note in its place", !!html && !html.includes('data-rung="event"') && !/no public source/.test(html) && !html.includes("Bayfront evening concert") && heldB.some((h) => h.module === "local_event" && /no public source/.test(h.sentence)), heldB)
    check("CONTROL — the same issue still carries the rungs it HAS (its question), so the omission is not an empty issue", html.includes('data-rung="insight"') && html.includes('data-rung="cta"'))
    check("the public question carries the PUBLIC label (never 'our clients')", html.includes('data-qa-source="public"') && html.includes("Asked in public conversation, not by our clients") && !html.includes("A question our clients keep asking"))
    check("no brand colour on file → the neutral masthead (never a platform token), the brand name as a wordmark, never tenant A's", html.includes("background:#2b2f33") && html.includes("Birch Homes") && !/Alder/.test(html))
    writeRender("tenantB-held", html)
    const ae = fn(await load("lib/kernel/communications/assemble-email.ts"), "assembleEmail")
    const fh = ae && html ? String(((await quiet(() => ae({ bodyHtml: html, userId: U_AGB1, brokerageId: BB, contactId: C(11), commercial: true, channelPurpose: "campaign" }))).r as any)?.html ?? "") : ""
    if (fh) writeRender("tenantB-held-with-footer", fh)
  }
  {
    // A figure tampered after approval → the sender's rubric holds it; nobody is mailed.
    const { db, row } = agentIssue
    if (row) {
      // The tamper edits the market SECTION's prose only (in the stored issue and in the section rows the recipients read);
      // the editorial record — the reading the figure is judged against — is left exactly as the server stamped it.
      const editMarket = (v: any): any => Array.isArray(v) ? v.map(editMarket)
        : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "content" && typeof x === "string" && v.plan_module === "market_education" ? x.split("$615,000").join("$699,000") : k === "editorial" ? x : editMarket(x)]))
        : v
      const nid = cloneIssue(db, row, { content: JSON.stringify(editMarket(JSON.parse(String(row.content)))) })
      for (const s of db.tables.newsletter_sections.filter((x: Row) => x.newsletter_id === nid && x.section_type === "market_update")) s.content = String(s.content).split("$615,000").join("$699,000")
      check("CONTROL — the tamper reached the market prose and left the editorial record's reading untouched", String(db.tables.newsletter_campaigns.find((x: Row) => x.id === nid)?.content).includes("$699,000") && fromStored?.(JSON.parse(String(db.tables.newsletter_campaigns.find((x: Row) => x.id === nid)?.content)))?.pulse?.figures?.some((f: any) => f.value === "$615,000"))
      Z.mem = db; Z.sent = []
      await runCron()
      const c = db.tables.newsletter_campaigns.find((x: Row) => x.id === nid)
      check("a market figure changed after approval → HELD by the sender's rubric (deferred, back to review), 0 mailed", c?.status === "deferred" && c.approval_status === "pending_review" && /^editorial_review:source_fidelity:figure_not_in_reading:\$699,000/.test(c.defer_reason ?? "") && Z.sent.length === 0, { status: c?.status, reason: c?.defer_reason, sent: Z.sent.length })
      const nid2 = cloneIssue(db, row, { agent_id: AGB1 })
      Z.sent = []
      await runCron()
      const c2 = db.tables.newsletter_campaigns.find((x: Row) => x.id === nid2)
      check("an issue signed by ANOTHER tenant's agent is refused (sender_identity_unresolved), 0 mailed", c2?.status === "deferred" && /^sender_identity_unresolved:agent_not_in_tenant/.test(c2.defer_reason ?? "") && Z.sent.length === 0, { status: c2?.status, reason: c2?.defer_reason, sent: Z.sent.length })
      const firm = db.tables.brokerages.find((b: Row) => b.id === BA)!; const zip = firm.zip; firm.zip = null
      const nid3 = cloneIssue(db, row, {})
      Z.sent = []
      await runCron()
      firm.zip = zip
      const c3 = db.tables.newsletter_campaigns.find((x: Row) => x.id === nid3)
      check("no real business address on file → HELD (editorial_review:legal_compliance:no_business_address), 0 mailed", c3?.status === "deferred" && /legal_compliance:no_business_address/.test(c3.defer_reason ?? "") && Z.sent.length === 0, { status: c3?.status, reason: c3?.defer_reason })
    } else check("the tampered-figure, cross-tenant-sender and missing-address holds (needs the created agent issue)", false, absent("the editorial issue"))
  }

  {
    // A STRUCTURAL failure is kept for the editor (never refused like unsafe content) and never delivered until it passes.
    const db = world(); TAMPER = "no_lead"
    const made = await authorAndCreate(db, { userId: U_AGA1, brokerageId: BA }, "Helping first-time buyers this spring", "April in Naples, unfinished")
    TAMPER = null
    check("a STRUCTURAL failure (the writer left out the lead story) is KEPT for editing — the review recorded as blocked, the hold said in words — not refused like unsafe content", made.a?.success === true && made.a.editorialReview?.blocked === true && /will not be sent until the editorial review passes/.test(made.a.editorialHold ?? "") && db.tables.ai_generated_content[0]?.metadata?.editorial_review?.blocked === true && !!made.row, made.a?.error ?? made.err)
    let held: Row | undefined
    if (made.row) { Z.mem = db; Z.sent = []; await runCron(); held = db.tables.newsletter_campaigns.find((x: Row) => x.id === made.row!.id) }
    check("…and the scheduled sender HOLDS it (editorial_review:thematic_coherence:no_lead_story, back to review), 0 mailed", held?.status === "deferred" && held.approval_status === "pending_review" && /^editorial_review:thematic_coherence:no_lead_story/.test(held.defer_reason ?? "") && Z.sent.length === 0, { status: held?.status, reason: held?.defer_reason, sent: Z.sent.length })
  }

  {
    // FAIL CLOSED: an issue stamped under the contract whose issue record is gone (an edit stripped it) is never mailed as
    // if it were a manual issue. CONTROL: a manual issue (no contract stamp at all) still goes out on the rails it had.
    const { db, row } = agentIssue
    if (row) {
      const stripped = (JSON.parse(String(row.content)) as Row[]).map((s) => {
        const e = s.editorial as Row | undefined
        if (!e?.issue) return s
        const { issue: _gone, ...rest } = e; void _gone
        return { ...s, editorial: rest }
      })
      const stampedLeft = stripped.filter((s) => (s.editorial as Row | undefined)?.format).length
      for (const x of db.tables.newsletter_campaigns) if (x.status === "scheduled") x.status = "sent"
      const nidR = cloneIssue(db, row, { content: JSON.stringify(stripped) })
      Z.mem = db; Z.sent = []
      await runCron()
      const cR = db.tables.newsletter_campaigns.find((x: Row) => x.id === nidR)
      check("an issue STAMPED under the contract with its record stripped is HELD (editorial_review:record_missing, back to review), 0 mailed — never read as a manual issue", stampedLeft > 0 && cR?.status === "deferred" && cR.approval_status === "pending_review" && cR.defer_reason === "editorial_review:record_missing" && Z.sent.length === 0, { stampedLeft, status: cR?.status, reason: cR?.defer_reason, sent: Z.sent.length })
      const manual = stripped.map((s) => { const { editorial: _e, ...rest } = s; void _e; return rest })
      const nidM = cloneIssue(db, row, { content: JSON.stringify(manual) })
      Z.sent = []
      await runCron()
      const cM = db.tables.newsletter_campaigns.find((x: Row) => x.id === nidM)
      check("CONTROL — a manual issue (no contract stamp anywhere) is not held by that rule", cM?.defer_reason !== "editorial_review:record_missing" && cM?.status === "sent", { status: cM?.status, reason: cM?.defer_reason })
    } else check("the record-missing hold (needs the created agent issue)", false, absent("the editorial issue"))
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("7 · P10 — a REFUSED sections read is not 'no sections': the sender defers and mails nobody")
  {
    const { db, row } = agentIssue
    if (row && resolveSections) {
      const seed = Object.fromEntries(Object.entries(db.tables).map(([k, v]) => [k, (v as Row[]).map((r) => ({ ...r }))]))
      const refusing = embedAware(memSupabase(seed, { uuidIds: true, refuse: { newsletter_sections: "permission denied for table newsletter_sections" } }) as MemClient)
      const camp = refusing.tables.newsletter_campaigns.find((x: Row) => x.id === row.id)!
      for (const x of refusing.tables.newsletter_campaigns) { x.status = x.id === row.id ? "scheduled" : "sent" }
      camp.approval_status = "approved"; camp.defer_reason = null
      Z.mem = refusing; Z.sent = []
      const thrown = await quiet(() => resolveSections({ brokerageId: BA, newsletterId: row.id, recipientPersona: null, recipientLocation: null }))
      check("resolveSectionsForRecipient THROWS a named refusal (sections_unreadable) instead of returning an empty list", !!thrown.threw && /could not be read/.test(thrown.threw), thrown.threw ?? `returned ${JSON.stringify(thrown.r)?.slice(0, 80)}`)
      await runCron()
      check("the scheduled sender DEFERS the campaign (sections_unreadable:…) and mails nobody", camp.status === "deferred" && /^sections_unreadable:/.test(camp.defer_reason ?? "") && Z.sent.length === 0, { status: camp.status, reason: camp.defer_reason, sent: Z.sent.length })
      Z.mem = db
      const okRead = await quiet(() => resolveSections({ brokerageId: BA, newsletterId: row.id, recipientPersona: null, recipientLocation: null }))
      check("CONTROL — the same read on a readable table returns the sections", Array.isArray(okRead.r) && (okRead.r as any[]).length > 0)
    } else check("the sections-unreadable proof (needs the created agent issue)", false, absent("the editorial issue"))
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("8 · Z09 — the brokerage-sponsored edition: staff only, its own offices only, never another tenant")
  {
    const db = world()
    const made = await authorAndCreate(db, { userId: U_OWNA, brokerageId: BA }, "This month in the market", "The Alder Realty monthly")
    check("the owner's issue is a BROKERAGE edition (no agents row: agent_id null, created_by the owner)", !!made.row && made.row.agent_id === null && made.row.created_by === U_OWNA && made.a?.thesis?.edition === "brokerage", made.err ?? made.row)
    if (made.row) {
      const owner = made.row
      Z.compliance = []
      await runCron()
      const toOwner = Z.sent.map((s: any) => s.to).sort()
      check("the OWNER's edition reaches every tenant-A subscriber across both offices — once per address — and no tenant-B reader", toOwner.join(",") === ["reader01", "reader02", "reader03", "reader04", "reader05", "reader06", "reader08"].map((r) => `${r}@example.test`).join(","), { to: toOwner, reason: owner.defer_reason, status: owner.status })
      const html = String(Z.sent[0]?.html ?? "")
      check("the brokerage edition is signed by the brokerage (edition line, identity card), not by an agent", /data-edition="brokerage"/.test(html) && html.includes("Brokerage edition") && html.includes("FL License # BK3000001") && !html.includes("Maya Torres"))
      const actOwner = Z.compliance.map((p: any) => p?.actorContext)
      check("the brokerage edition is gated AS its creating staff seat: the compliance actor is the owner's users id with a staff role (never 'agent')", actOwner.length === 1 && actOwner[0]?.userId === U_OWNA && actOwner[0]?.role === "broker" && actOwner[0]?.brokerageId === BA, actOwner)
      writeRender("brokerage-edition-owner", html)
      const nB = cloneIssue(db, owner, { created_by: U_BRKA1 })
      Z.sent = []
      await runCron()
      const toBroker = Z.sent.map((s: any) => s.to).sort()
      check("an OFFICE broker's edition reaches only that office's agents' subscribers — not the other office's, not the tenant list's", toBroker.join(",") === ["reader01", "reader02", "reader03", "reader04", "reader05"].map((r) => `${r}@example.test`).join(","), { to: toBroker, reason: db.tables.newsletter_campaigns.find((x: Row) => x.id === nB)?.defer_reason })
      const bhtml = String(Z.sent[0]?.html ?? "")
      check("…and is signed as that office's edition", bhtml.includes("Brokerage edition · Alder Realty Harbor Office"))
      if (bhtml) writeRender("brokerage-edition-office1", bhtml)
      const nI = cloneIssue(db, owner, { created_by: U_ISAA })
      Z.sent = []
      await runCron()
      const ci = db.tables.newsletter_campaigns.find((x: Row) => x.id === nI)
      check("a brokerage edition created by a NON-staff seat is refused (brokerage_edition:creator_not_tenant_staff), 0 mailed", ci?.status === "deferred" && ci.defer_reason === "brokerage_edition:creator_not_tenant_staff" && Z.sent.length === 0, { status: ci?.status, reason: ci?.defer_reason, sent: Z.sent.length })
      const nX = cloneIssue(db, owner, { created_by: U_OWNB })
      Z.sent = []
      await runCron()
      const cx = db.tables.newsletter_campaigns.find((x: Row) => x.id === nX)
      check("a tenant-A issue whose creator is ANOTHER tenant's owner is refused before anyone is mailed", cx?.status === "deferred" && Z.sent.length === 0, { status: cx?.status, reason: cx?.defer_reason })
    }
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("8b · CLAUDE.md §3 — the scheduled sender is gated and signed AS a users seat (agents.id and users.id are disjoint)")
  {
    // MANUAL issues (no editorial record) so the brand frame — which reads agents itself — is not what stops a wrong-class id:
    // the only thing between the id and the compliance gate is the actor resolution under test.
    const { db, row } = agentIssue
    if (row) {
      const manual = JSON.stringify((JSON.parse(String(row.content)) as Row[]).map((s) => { const { editorial: _e, ...rest } = s; void _e; return rest }))
      const runOne = async (over: Record<string, unknown>) => {
        for (const x of db.tables.newsletter_campaigns) if (x.status === "scheduled") x.status = "sent"
        const nid = cloneIssue(db, row, { content: manual, ...over })
        Z.mem = db; Z.sent = []; Z.compliance = []
        await runCron()
        return { c: db.tables.newsletter_campaigns.find((x: Row) => x.id === nid), sent: [...Z.sent], actors: Z.compliance.map((p: any) => p?.actorContext ?? null) }
      }
      const usersA = new Set((db.tables.users as Row[]).filter((u) => u.brokerage_id === BA).map((u) => u.id))
      const pos = await runOne({ agent_id: AGA1, created_by: null })
      check("POSITIVE — an agent edition with no creator is gated AS the signing agent's USERS id (crossed via agents.user_id), role 'agent', and the dispatcher is handed the same users id", pos.actors.length === 1 && pos.actors[0]?.userId === U_AGA1 && pos.actors[0]?.role === "agent" && pos.sent.length === 5 && pos.sent.every((s) => s.userId === U_AGA1) && pos.c?.status === "sent", { actors: pos.actors, sent: pos.sent.length, status: pos.c?.status, reason: pos.c?.defer_reason })
      const legacy = await runOne({ agent_id: AGA1, created_by: AGA1 })
      check("POSITIVE — an agents id stored in created_by (the wrong class) is never the actor: the gate still sees the agent's users id", legacy.actors.length === 1 && legacy.actors[0]?.userId === U_AGA1 && legacy.sent.length === 5 && legacy.sent.every((s) => s.userId === U_AGA1), { actors: legacy.actors, sent: legacy.sent.length, reason: legacy.c?.defer_reason })
      const negBrk = await runOne({ agent_id: null, created_by: AGA1 })
      check("NEGATIVE — a brokerage edition whose creator is an AGENTS id DEFERS by name (brokerage_edition:creator_not_tenant_staff), 0 mailed, and the compliance gate is never handed that id", negBrk.c?.status === "deferred" && negBrk.c.defer_reason === "brokerage_edition:creator_not_tenant_staff" && negBrk.sent.length === 0 && negBrk.actors.length === 0, { status: negBrk.c?.status, reason: negBrk.c?.defer_reason, sent: negBrk.sent.length, actors: negBrk.actors })
      const negAg = await runOne({ agent_id: U_AGA1, created_by: null })
      check("NEGATIVE — an agent edition whose agent_id holds a USERS id DEFERS (sender_identity_unresolved:agent_not_in_tenant), 0 mailed, and the compliance gate is never handed it", negAg.c?.status === "deferred" && negAg.c.defer_reason === "sender_identity_unresolved:agent_not_in_tenant" && negAg.sent.length === 0 && negAg.actors.length === 0, { status: negAg.c?.status, reason: negAg.c?.defer_reason, sent: negAg.sent.length, actors: negAg.actors })
      const all = [...pos.actors, ...legacy.actors, ...negBrk.actors, ...negAg.actors]
      check("every actor the gate saw across these runs is a users id of THIS tenant (never an agents id, never the tenant id)", all.length >= 2 && all.every((a) => usersA.has(a?.userId)), all.map((a) => a?.userId))
      check("CONTROL — that users-of-this-tenant test still rejects an agents id and the tenant id", !usersA.has(AGA1) && !usersA.has(BA) && usersA.has(U_AGA1))
    } else check("the actor-class proofs (need the created agent issue)", false, absent("the editorial issue"))
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("8c · SEND NOW is driven: the pure decision, then the action itself (authority, the edition's audience, the sender, holds)")
  {
    const decide = fn(A, "decideNewsletterSendNow")
    const AUD_A1 = { ok: true, edition: "agent", agentId: AGA1, agentLocationId: LA1, agentTeamId: null, actorUserId: U_AGA1, actorRole: "agent" }
    const HELD = [{ module: "market_education", label: "Market pulse", sentence: "The latest market reading on file is 72 days old, too old to describe this month, so no figures are shown." }]
    const BLOCK = { blocked: true, critical: [{ category: "source_fidelity", reason: "figure_not_in_reading:$699,000" }], holdReason: "editorial_review:source_fidelity:figure_not_in_reading:$699,000" }
    const dec = (o: Record<string, unknown>) => decide ? decide({ session: { userId: U_AGA1, agentId: AGA1, reach: null }, audience: AUD_A1, review: null, held: [], ...o }) : null
    const blocked = dec({ review: BLOCK })
    check("PURE — a BLOCKED review refuses and HOLDS (hold: true), in plain words with what to do — never sends", !!blocked && blocked.send === false && blocked.hold === true && /\$699,000, which is not in this month's market reading/.test(blocked.words) && LEAKS(blocked.words).snake.length === 0, blocked ?? absent("decideNewsletterSendNow"))
    // WAVE 159 round Z (ZRB A2): the session carries the ONE oversight rule's REACH answer (assertOverseesAgentWork), not a
    // record scope the pure rule re-judged — that scope read tenant-wide for every seat of a one-office brokerage.
    const broker = dec({ session: { userId: U_BRKA1, agentId: null, reach: { ok: true } }, held: HELD })
    check("PURE — an office broker whose reach (the oversight rule) includes the agent sends AS THE AGENT (actor = the agent's users id) and the held modules are reported", !!broker && broker.send === true && broker.actorUserId === U_AGA1 && broker.held.length === 1 && broker.held[0].label === "Market pulse", broker)
    const otherOffice = dec({ session: { userId: U_BRKA1, agentId: null, reach: { ok: false } } })
    const agentSeatTenantScope = dec({ session: { userId: U_AGA2, agentId: AGA2, reach: { ok: false } } })
    check("PURE — a broker of ANOTHER office, and an agent seat (the oversight rule refuses both any reach over this agent), may not send another agent's edition", !!otherOffice && otherOffice.send === false && otherOffice.reason === "send_now:not_your_edition" && !!agentSeatTenantScope && agentSeatTenantScope.send === false && !otherOffice.hold, { otherOffice, agentSeatTenantScope })
    const unresolved = dec({ audience: { ok: false, reason: "sender_identity_unresolved:agent_not_in_tenant" } })
    check("PURE — an unresolved edition (a wrong-class id) refuses with its reason in words, never a code", !!unresolved && unresolved.send === false && /not on this brokerage's roster/.test(unresolved.words) && !/_/.test(unresolved.words), unresolved)

    const SEND = await load("app/actions/ai-newsletter.ts")
    if (SEND?.__err) console.log(`  (send-now door failed to load: ${SEND.__err})`)
    const sendNow = fn(SEND, "sendNewsletter"), writeAction = fn(SEND, "aiWriteNewsletterContent")
    const seat = (userId: string, agentId: string | null, brokerageId: string, userType: string) => ({ userId, agentId, brokerageId, teamId: null, userType, role: userType, isAuthenticated: true })
    const drive = async (db: MemClient, nid: string, session: unknown) => {
      Z.mem = db; Z.sent = []; Z.session = session
      const r = sendNow ? await quiet(() => sendNow({ newsletterId: nid })) : { r: undefined, threw: absent("sendNewsletter") }
      return { r: (r.r ?? {}) as any, threw: r.threw, sent: [...Z.sent] as any[], camp: db.tables.newsletter_campaigns.find((x: Row) => x.id === nid) }
    }
    const { db, row } = agentIssue
    if (row) {
      const own = await drive(db, cloneIssue(db, row, {}), seat(U_AGA1, AGA1, BA, "agent"))
      check("CARRIED — the agent sends their own edition now: their five readers, signed as their users seat", own.r.success === true && own.sent.length === 5 && own.sent.every((m) => /^reader0[1-5]@/.test(m.to) && m.userId === U_AGA1), { r: own.r, threw: own.threw, to: own.sent.map((m) => m.to) })
      const byBroker = await drive(db, cloneIssue(db, row, {}), seat(U_BRKA1, null, BA, "broker"))
      check("POSITIVE — the office broker (no agents row) sends the agent's edition now: the AGENT's five readers, signed as the AGENT — never the broker's list or the broker's signature", byBroker.r.success === true && byBroker.sent.length === 5 && byBroker.sent.every((m) => /^reader0[1-5]@/.test(m.to) && m.userId === U_AGA1), { r: byBroker.r, threw: byBroker.threw, to: byBroker.sent.map((m) => m.to), as: byBroker.sent.map((m) => m.userId).slice(0, 1) })
      const byOther = await drive(db, cloneIssue(db, row, {}), seat(U_AGA2, AGA2, BA, "agent"))
      check("NEGATIVE — ANOTHER agent's send-now of this edition is refused in words, 0 mailed (it used to mail the session agent's own list)", byOther.r.success === false && /Only the agent this issue is signed by/.test(byOther.r.error ?? "") && byOther.sent.length === 0, { r: byOther.r, sent: byOther.sent.map((m) => m.to) })
      const nid2 = cloneIssue(db, row, { agent_id: AGA2 })
      const wrongOffice = await drive(db, nid2, seat(U_BRKA1, null, BA, "broker"))
      check("NEGATIVE — a broker whose offices do NOT include the signing agent's is refused in words, 0 mailed", wrongOffice.r.success === false && /Only the agent this issue is signed by, or a broker whose offices include that agent/.test(wrongOffice.r.error ?? "") && wrongOffice.sent.length === 0, wrongOffice.r)
      const wrongClass = await drive(db, cloneIssue(db, row, { agent_id: U_AGA1 }), seat(U_AGA1, AGA1, BA, "agent"))
      check("NEGATIVE — an edition whose agent_id holds a USERS id is refused (the signer is not on the roster), 0 mailed", wrongClass.r.success === false && /not on this brokerage's roster/.test(wrongClass.r.error ?? "") && wrongClass.sent.length === 0, wrongClass.r)
      const editMarket = (v: any): any => Array.isArray(v) ? v.map(editMarket)
        : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "content" && typeof x === "string" && v.plan_module === "market_education" ? x.split("$615,000").join("$699,000") : k === "editorial" ? x : editMarket(x)]))
        : v
      const nidT = cloneIssue(db, row, { content: JSON.stringify(editMarket(JSON.parse(String(row.content)))) })
      const tampered = await drive(db, nidT, seat(U_AGA1, AGA1, BA, "agent"))
      check("NEGATIVE — a BLOCKED rubric (a figure changed after approval) refuses send-now in plain words, says it is back in review, HOLDS the campaign (deferred, pending review), 0 mailed", tampered.r.success === false && tampered.r.held === true && /editorial review held this issue, and it is back in review/.test(tampered.r.error ?? "") && /\$699,000, which is not in this month's market reading/.test(tampered.r.error ?? "") && LEAKS(tampered.r.error ?? "").snake.length === 0 && tampered.camp?.status === "deferred" && tampered.camp.approval_status === "pending_review" && /^editorial_review:source_fidelity:figure_not_in_reading:\$699,000/.test(tampered.camp.defer_reason ?? "") && tampered.sent.length === 0, { r: tampered.r, status: tampered.camp?.status, reason: tampered.camp?.defer_reason })
    } else check("the driven send-now proofs (need the created agent issue)", false, absent("the editorial issue"))
    {
      const dbO = world()
      const madeO = await authorAndCreate(dbO, { userId: U_OWNA, brokerageId: BA }, "This month in the market", "The Alder Realty monthly")
      const o = madeO.row ? await drive(dbO, madeO.row.id, seat(U_OWNA, null, BA, "broker_owner")) : null
      check("POSITIVE — the owner (no agents row) sends the BROKERAGE edition now: every tenant reader once, signed as the owner's seat", !!o && o.r.success === true && o.r.edition === "brokerage" && o.sent.map((m) => m.to).sort().join(",") === ["reader01", "reader02", "reader03", "reader04", "reader05", "reader06", "reader08"].map((r) => `${r}@example.test`).join(",") && o.sent.every((m) => m.userId === U_OWNA), o ? { r: o.r, to: o.sent.map((m) => m.to) } : madeO.err)
    }
    {
      const dbB = world()
      const madeB = await authorAndCreate(dbB, { userId: U_AGB1, brokerageId: BB }, "Monthly newsletter", "This month at Birch Homes")
      const b = madeB.row ? await drive(dbB, madeB.row.id, seat(U_AGB1, AGB1, BB, "agent")) : null
      const hm = (b?.r?.heldModules ?? []) as Array<{ label: string; sentence: string }>
      check("POSITIVE — a send with HELD modules reports them in plain words (what is left out of the issue: the market pulse and the event)", !!b && b.r.success === true && hm.some((h) => h.label === "Market pulse" && /too old to describe this month/.test(h.sentence)) && hm.some((h) => h.label === "Local event" && /no public source/.test(h.sentence)) && hm.every((h) => LEAKS(`${h.label} ${h.sentence}`).snake.length === 0), b ? { held: hm, r: b.r } : madeB.err)

      // THE WRITE ACTION carries the review's words to the screen: the idea, the held modules and — when nothing on file points
      // to a subject (no subscriber on file, no verified local fact, no goal typed) — the QUESTION back to the agent.
      Z.mem = world(); Z.session = seat(U_AGB1, AGB1, BB, "agent")
      const wr = writeAction ? (await quiet(() => writeAction({ topic: "Monthly newsletter" }))).r as any : null
      const edB = wr?.editorial
      check("the write action returns the issue's idea and its held modules, in plain words", !!edB && !!edB.title && edB.held.some((h: any) => h.label === "Market pulse" && /too old/.test(h.sentence)) && LEAKS(`${edB.title} ${edB.held.map((h: any) => h.sentence).join(" ")}`).snake.length === 0, edB ?? wr?.error ?? absent("aiWriteNewsletterContent"))
      const bare = world({ noFacts: true }); bare.tables.newsletter_subscribers = []; bare.tables.contacts = []
      Z.mem = bare; Z.session = seat(U_AGA1, AGA1, BA, "agent")
      const wq = writeAction ? (await quiet(() => writeAction({ topic: "Monthly newsletter" }))).r as any : null
      // The screen fixture shows every box at once: the question from this bare world, the held modules from tenant B's (ONE entry
      // per module — two worlds' market-pulse notes side by side would contradict each other, which no single draft can).
      const ed = wq?.editorial ? { ...wq.editorial, held: edB?.held?.length ? edB.held : wq.editorial.held ?? [] } : null
      check("…and the QUESTION back to the agent when nothing on file points to a subject (plain words, what to tell it)", !!wq?.editorial && /Tell me who it is for or what you want it to achieve this month/.test(wq.editorial.askAgent ?? "") && LEAKS(wq.editorial.askAgent ?? "").snake.length === 0, wq?.editorial ?? wq?.error)
      Z.mem = world(); Z.session = seat(U_AGA1, AGA1, BA, "agent"); TAMPER = "no_lead"
      const wh = writeAction ? (await quiet(() => writeAction({ topic: "Helping first-time buyers this spring" }))).r as any : null
      TAMPER = "lead_figure"; Z.mem = world()
      const wf = writeAction ? (await quiet(() => writeAction({ topic: "Helping first-time buyers this spring" }))).r as any : null
      TAMPER = null
      check("…a structural failure comes back as the HOLD in plain words (the lead story is missing, and what to do)", wh?.success === true && /lead story is missing/.test(wh.editorial?.hold ?? "") && LEAKS(wh.editorial?.hold ?? "").snake.length === 0, wh?.editorial ?? wh?.error)
      check("…and an unsafe draft as a REFUSAL the screen can keep (editorialRefusal, its plain-words reason)", wf?.success === false && wf.editorialRefusal === true && /has no source/.test(wf.error ?? ""), wf)

      // THE SCREEN: the agent's newsletter page renders the notice and the held campaign (server-rendered, the page's own code).
      const UI = await load("app/newsletters/newsletters-client.tsx")
      if (UI?.__err) console.log(`  (newsletter screen failed to load: ${UI.__err})`)
      const Notice = UI?.EditorialReviewNotice, Page = UI?.NewslettersClient
      const React = await import("react"), RDS0 = await import("react-dom/server")
      // A render that throws (at base the page's JSX may not compile the same way) is reported as NOTHING RENDERED, never a crash.
      const RDS = { renderToStaticMarkup: (el: any): string => { try { return RDS0.renderToStaticMarkup(el) } catch (e: any) { console.log(`  (screen render failed: ${String(e?.message ?? e).slice(0, 160)})`); return "" } } }
      const noticeHtml = Notice && ed && wh?.editorial ? RDS.renderToStaticMarkup(React.createElement(Notice, { notice: { ...ed, hold: wh.editorial.hold, refusal: null }, goal: "", onGoal: () => {}, onRewrite: () => {}, busy: false })) : ""
      const nv = visibleText(noticeHtml)
      check("the agent's newsletter screen SHOWS the hold and the question back to the agent, each with its next step, and the held modules — plain words, no code", /data-editorial-hold/.test(noticeHtml) && /data-editorial-ask/.test(noticeHtml) && /data-editorial-held/.test(noticeHtml) && /Next step: edit the draft below/.test(nv) && /Rewrite with this goal/.test(nv) && nv.includes(ed?.askAgent ?? "\u0000") && LEAKS(nv).snake.length === 0 && LEAKS(nv).uuid.length === 0, noticeHtml ? nv.slice(0, 400) : absent("EditorialReviewNotice"))
      const refusalHtml = Notice && wf?.error ? RDS.renderToStaticMarkup(React.createElement(Notice, { notice: { title: null, angle: null, askAgent: null, hold: null, held: [], refusal: wf.error }, goal: "", onGoal: () => {}, onRewrite: () => {}, busy: false })) : ""
      check("…and a refused draft stays on the screen with its reason and its next step", /data-editorial-refusal/.test(refusalHtml) && /This draft was not kept/.test(refusalHtml) && /Next step: write it again/.test(refusalHtml))
      const heldReason = agentIssue.row ? (db.tables.newsletter_campaigns as Row[]).find((x) => /^editorial_review:source_fidelity/.test(x.defer_reason ?? ""))?.defer_reason ?? null : null
      const pageHtml = Page && heldReason ? RDS.renderToStaticMarkup(React.createElement(Page, { userId: U_AGA1, agentId: AGA1, brokerageId: BA, stats: { activeCampaigns: 0, totalSubscribers: 5, avgOpenRate: null, totalCampaigns: 1 }, campaigns: [{ id: C(90), status: "deferred", approval_status: "pending_review", defer_reason: heldReason, open_rate: null, campaign_name: "April in Naples", subject_line: "April in Naples", created_at: NOW.toISOString(), send_date: null }] })) : ""
      const hold = visibleText(/<p[^>]*data-campaign-hold[^>]*>([\s\S]*?)<\/p>/.exec(pageHtml)?.[1] ?? "")
      check("the CAMPAIGN LIST shows a held issue as 'Held for review' (one chip — wave 159 QZ lane FQ4 merged the two that said it twice) with its reason in plain words and the next step — never the stored reason code", />Held for review</.test(pageHtml) && /editorial review held this issue/.test(hold) && /\$699,000/.test(hold) && /Use the reading's figure or remove it/.test(hold) && !/editorial_review|source_fidelity|figure_not_in_reading/.test(visibleText(pageHtml)), hold || (pageHtml ? visibleText(pageHtml).slice(0, 300) : absent("NewslettersClient")))
      // The other screen that drafts a newsletter (the content studio) used to toast "Newsletter drafted" over a HELD draft and only
      // toast a refusal. STRUCTURAL (stripped source; the studio is not rendered here): it keeps the write action's editorial word and
      // mounts THE SAME notice component — one set of boxes, never a second copy (CLAUDE.md §6).
      const studio = code("app/content-studio/content-studio-client.tsx")
      check("STRUCTURAL — the content studio, which drafts through the same write action, keeps its editorial word (the hold, the question, a refusal) and mounts the newsletter screen's EditorialReviewNotice with the goal field wired to its title and redraft", /import\s*\{[^}]*\bEditorialReviewNotice\b[^}]*\}\s*from\s*"@\/app\/newsletters\/newsletters-client"/.test(studio) && /<EditorialReviewNotice\b[\s\S]{0,400}?onRewrite=\{handleCreateNewsletter\}/.test(studio) && /contentResult[\s\S]{0,200}?\)\.editorial\b/.test(studio) && /\beditorialRefusal\b/.test(studio))
      const BOX_COPY = /data-editorial-(hold|ask|refusal|thesis|held)\b/
      check("CARRIED — …and draws no second copy of those boxes (no data-editorial-* markup of its own)", !!studio && !BOX_COPY.test(studio))
      check("CONTROL — that copy scan still recognises the boxes in a specimen", BOX_COPY.test(`<div className="rounded-md" data-editorial-ask>`) && !BOX_COPY.test(`<div data-editorial-notice>`))
      const shell = (body: string, title: string) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>${UI_CSS}</style></head><body><main style="max-width:760px;margin:24px auto;padding:0 16px">${body}</main></body></html>`
      if (noticeHtml) writeRender("screen-editorial-notice", shell(noticeHtml, "newsletter editorial notice"))
      if (refusalHtml) writeRender("screen-editorial-refusal", shell(refusalHtml, "newsletter editorial refusal"))
      if (pageHtml) writeRender("screen-campaign-held", shell(pageHtml, "newsletter campaign held"))
    }
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("9 · the wiring, read from comment-stripped source (positive controls beside each absence)")
  {
    const asm = code("lib/kernel/newsletter/assemble.ts"), cron = code("app/api/cron/publish-newsletters/route.ts"), send = code("app/actions/ai-newsletter.ts"), cc = code("lib/kernel/content-creators.ts")
    const READ_NO_ERROR = /const\s*\{\s*data\s*\}\s*=\s*await\s+svc\s*\.from\("newsletter_sections"\)/
    check("P10: the assembler reads the sections with { data, error } (the error-blind read is gone)", /const\s*\{\s*data,\s*error\s*\}\s*=\s*await\s+svc\s*\.from\("newsletter_sections"\)/.test(asm) && !READ_NO_ERROR.test(asm))
    check("CONTROL — the error-blind pattern is still recognised in a specimen", READ_NO_ERROR.test(`const { data } = await svc\n    .from("newsletter_sections")`))
    check("the scheduled sender reads the section gate's error, scores the editorial issue and resolves the edition's audience before the claim", /if\s*\(sectionGate\.error\)/.test(cron) && /scoreEditorialIssue\(/.test(cron) && cron.indexOf("resolveEditionAudience(") > 0 && cron.indexOf("resolveEditionAudience(") < cron.indexOf('.update({ status: "sending"') )
    check("the send-now door scores the editorial issue, reads the subscribers' error and catches a refused sections read", /scoreEditorialIssue\(/.test(send) && /subscribersErr/.test(send) && /resolveNewsletterSendFrame\(/.test(send))
    check("the writer chooses the thesis and refuses a draft the rubric blocks", /chooseIssueThesis\(/.test(cc) && /editorialReview\?\.blocked/.test(cc))
    const FORBIDDEN = /Kling|AXEN|Deborah|Your Home Sold Guaranteed|telephony/
    const mine = ["lib/kernel/newsletter/section-planner.ts", "lib/kernel/newsletter/assemble.ts", "lib/kernel/newsletter/section-types.ts"].map((f) => blankStrings(code(f)) + raw(f))
    check("CARRIED — no hardcoded tenant identity and no 'telephony' in the newsletter modules", mine.every((s) => !FORBIDDEN.test(s)))
    check("CONTROL — that scan still recognises a hardcoded identity in a specimen", FORBIDDEN.test("signed by Deborah"))
  }

  console.log(`\nBLIND SPOTS: the thesis is a scored catalogue (nine theses + the educational fallback), not open-ended insight; the goal is
read for the readers and the place it names against the readers on file (eight persona cues; a place is an audience city, or a
capitalised word after in / around / near / on) — it is the typed topic of this issue, since no stored monthly goal exists; a NAME is caught only beside a cue (my husband John, Sarah K. asks, — Tom R., my name is,
Mrs. Alvarez) — a bare name reads like a place; a COUNT under five, or of a noun that is not a market noun, is not a figure to the
rubric (wave 159 round QZ, QN: a count of five or more homes / listings / sales / buyers…, and a worded amount under one thousand,
are — test:wave159-qn); the rubric is deterministic; the newsletter screen is server-rendered from its own code (no click is driven: the wizard's
step-3 notice is rendered as the component the step mounts, the campaign list as the page renders it); the content studio's hold and
question are checked by its stripped source (STRUCTURAL), not rendered; the send-now session is stubbed (no cookie); no provider,
email client or row security is exercised.`)
  if (renders.length) console.log(`\nrenders written (${renders.length}): ${renders.join(", ")}`)
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) console.log(`failed: ${fails.join(" | ")}`)
  console.log(failed === 0 ? "WAVE159_ZN_PASS" : "WAVE159_ZN_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.log(`\nguard crashed: ${(e as Error)?.stack ?? e}`); console.log("WAVE159_ZN_FAIL"); process.exit(1) })
