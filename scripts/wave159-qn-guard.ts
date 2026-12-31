#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
/**
 * scripts/wave159-qn-guard.ts — test:wave159-qn · WAVE 159 · ROUND QZ · LANE QN (gates QZ18, Z07, Z08).
 *
 * The owner (2026-12-15): "newsletter need a rung" and "those sections if nothing is new, then dont show those sections for
 * that market". DIRECTIVE §7: verified market story + local interpretation, a timely verified event or news item, a real listing
 * when appropriate, an original answer to a recurring concern, an audience CTA; an empty or evidence-less section is OMITTED and
 * the issue reflows (no blank slot, no maintenance filler); evergreen education is deliberate and labeled; an insufficient issue
 * is HELD with the reason and a task to gather facts; an authorized takeover of a compliance-written edition; an unsubscribe on
 * every marketing issue; print, email and mobile renders.
 *
 * WHAT IT PROVES, through the REAL product code (never a copy of it) — the planner (lib/kernel/newsletter/section-planner.ts),
 * the layout (lib/kernel/newsletter/assemble.ts), the writer and the creator (lib/kernel/content-creators.ts), the scheduled
 * sender (GET of app/api/cron/publish-newsletters), the send-now and takeover doors (app/actions/ai-newsletter.ts), the approval
 * door (lib/kernel/approval-queue-aggregator.ts applyMarketingAssetApproval), the email footer (assembleEmail) and the one-click
 * opt-out (POST of app/api/unsubscribe):
 *   QZ18  THE RUNG: the plan and the issue read lead → market facts → local news → event → insight (the reader question, then a
 *         labeled explainer) → listing → next step; a rung with no new, sourced, dated evidence for THAT market is omitted (no
 *         band, no slot, no note) and the reason is kept on the staff record; a market with nothing new gets a short, honest
 *         issue; the Insider Edit runs through the same planner and is HELD with a gathering task when it has nothing local;
 *         a compliance-written edition is taken over only by an authorized seat (lane QA's resolveActingSender), with the
 *         creator kept, the record and an action-ledger receipt, re-approval of the exact revision, and packet m1535 named
 *         while its columns are absent; every issue carries a working unsubscribe.
 *   Z07   send-now re-runs the FINAL compliance gate on the assembled issue (a refusal holds it, nobody mailed); the writer's
 *         brand-voice and compliance calls carry the writer's own role (not "agent" for every writer).
 *   Z08   a COUNT ("42 homes sold") and a small amount written in words ("five hundred dollars") are figures to the rubric.
 *
 * DRIVEN over the in-memory database (scripts/in-memory-supabase.ts). Seams, installed before any product module loads (keyed by
 * the RESOLVED file): server-only, next/headers, next/cache, next/navigation; lib/supabase/{service,server} (the in-memory
 * client); the model (lib/ai/generate generateObject — a fixture writer that reads the REAL prompt's plan and writes SIMULATED
 * copy; lib/ai generateAIResponse — the Insider tone pass, counted, returns nothing so the copy is kept); the dispatcher
 * (captured, never sent); the tenant compliance gate and brand voice (recorded; the gate refuses only when a check asks it to);
 * the de-conflict gate, the kernel bus, the feature and billing gates, the topic bank and local-intel readers (fixtures), the
 * sender-voice reader and the final-phase recorder. SIMULATED: no live database, no row security, no provider, no model.
 * Relative dates from NOW only. Nothing is written inside the repository; renders go ONLY to W159QN_RENDER_DIR, outside it.
 *
 * Red at base:  W159QN_ROOT=<pre-wave tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qn-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-qn-guard.ts
 * Labels:       a check named "… CARRIED — …" or "… CONTROL — …" is expected to hold at base too; every "NEGATIVE" and every
 *               "PACKET-ONLY" check must be red at base.
 * Last lines:   "<n> passed, <m> failed", then WAVE159_QN_PASS | WAVE159_QN_FAIL, then BLIND SPOTS.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, mkdirSync, writeFileSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, resolve, relative } from "node:path"
import { randomBytes } from "node:crypto"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159QN_ROOT || process.cwd()
const AT_BASE = resolve(ROOT) !== resolve(process.cwd())
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 90)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 900)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// Renders go to a SCRATCH path only — never inside the repository tree (a guard never writes into the tree).
const RENDER_DIR = (() => {
  const d = process.env.W159QN_RENDER_DIR
  if (!d) return ""
  const abs = resolve(d), rel = relative(process.cwd(), abs)
  if (!rel.startsWith("..") && !rel.startsWith("/")) { console.log(`(W159QN_RENDER_DIR ${abs} is inside the repository — renders are NOT written)`); return "" }
  mkdirSync(abs, { recursive: true })
  return abs
})()
const renders: string[] = []
function writeRender(name: string, html: string, title = name) {
  if (!RENDER_DIR || !html) return
  const doc = /^\s*<!doctype|^\s*<html/i.test(html) ? html : `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head><body style="margin:0;background:#f4f2ee">${html}</body></html>`
  const f = join(RENDER_DIR, `${AT_BASE ? "base" : "head"}-${name}.html`)
  writeFileSync(f, doc)
  renders.push(f)
}

// ── env (fixture values; no secret leaves the process) ─────────────────────────────────────────────────────────────────
const ORIGIN = "https://app.example.test"
process.env.NEXT_PUBLIC_APP_URL = ORIGIN
process.env.NEWSLETTER_FROM_DOMAIN = "mail.example.test"
process.env.SECRETS_ENCRYPTION_KEY = randomBytes(32).toString("hex")
for (const k of ["AI_GATEWAY_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "RESEND_API_KEY", "SENDGRID_API_KEY", "SECRETS_ENCRYPTION_KEY_PREVIOUS"]) delete process.env[k]
;(globalThis as any).fetch = async () => { throw new Error("no network in the QN guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes — fatal to nothing */ })

// ── seams ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__QN = { mem: null as MemClient | null, session: null as any, sent: [] as any[], compliance: [] as any[], voice: [] as any[], events: [] as any[], usage: 0, prompts: [] as string[], systems: [] as string[], tone: 0, model: null as null | ((a: any) => any), topics: {} as Record<string, any[]>, facts: {} as Record<string, any[]>, refuseContent: null as RegExp | null, ip: "10.159.18.1" }
const Z = G.__QN
const S = "globalThis.__QN"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
type Stub = { code: string; full?: boolean }
const BY_URL: Record<string, Stub> = {
  "lib/supabase/service.ts": { code: `export function createServiceClient(){ return ${S}.mem }` },
  "lib/supabase/server.ts": { code: `export async function createClient(){ return ${S}.mem }; export async function createServerClient(){ return ${S}.mem }` },
  "lib/providers/dispatch.ts": { full: true, code: `export async function dispatchEmail(a){ ${S}.sent.push(a); return { success: true, messageId: "m-" + ${S}.sent.length } }; export async function dispatchSms(){ return { success: false, error: "fixture: no provider" } }` },
  "lib/kernel/deconflict.ts": { full: true, code: "export const evaluateBroadcastDeconflict = async () => ({ allowed: true })" },
  // The tenant compliance gate and brand voice: RECORDED (who was judged, as what role, on what text); the gate refuses only
  // when a check sets refuseContent and the text it is handed matches.
  "lib/kernel/tenant-config-reads.ts": { full: true, code: `export const evaluateTenantOutbound = async (p) => { ${S}.compliance.push(p); const r = ${S}.refuseContent; if (r && r.test(String(p?.content ?? ""))) return { allowed: false, violations: ["fixture_final_gate"] }; return { allowed: true, violations: [] } }; export const applyTenantBrandVoice = async (a) => { ${S}.voice.push(a); return { content: a.content } }` },
  "lib/kernel/events.ts": { full: true, code: "export const KernelEvent = new Proxy({}, { get: (_, k) => String(k) })" },
  "lib/kernel/notification-engine.ts": { full: true, code: `export const processKernelEvent = async (e) => { ${S}.events.push(e); return {} }` },
  "lib/kernel/composition-gate.ts": { full: true, code: "export const ASSET_READINESS_CONFIGS = { newsletter_video: {} }; export const checkAssetReadiness = async () => ({ kind: 'not_staged', reason: 'fixture' })" },
  "lib/kernel/write-sentinel.ts": { full: true, code: "export const sentinelWrite = async (_svc, p) => await p" },
  "lib/cron-auth.ts": { full: true, code: "export const verifyCronAuth = () => null" },
  "lib/notifications/buyer-preferences.ts": { full: true, code: "export const resolveBuyerNotificationPreferences = () => ({}); export const buyerWantsNotification = () => true" },
  "lib/marketing/engagement-rollup.ts": { full: true, code: "export const rollupNewsletterCampaignRates = async () => ({ refusals: [] })" },
  "lib/kernel/manager-signals.ts": { full: true, code: "export const publishManagerSignal = async () => ({})" },
  "lib/kernel/emit.ts": { full: true, code: "export const emitKernelEvent = async () => ({ inserted: false, lifecycleEventId: null, fanOutOk: true, error: null }); export function isKernelEventValue(){ return true }; export function asWriteResult(){ return { data: null, error: null } }" },
  "lib/marketing/humanize-final.ts": { full: true, code: "export const recordDoorPublication = async () => ({ ok: true }); export const resolveTenantBrandForFinal = async () => ({ brand: null, error: null }); export const finalizeForDistribution = async (a) => ({ text: a.html ?? a.text ?? '', summary: '', blockers: [], reviewNotes: [], removed: [], tagline: { applied: 'none', text: null } }); export const stageDistributionFinal = async () => ({ ok: true, finalId: null, notifyError: null })" },
  "lib/kernel/0.1-feature-access.ts": { code: `export async function canAccessFeature(){ return { allowed: true } }; export async function incrementFeatureUsage(){ ${S}.usage++; return { success: true } }` },
  "lib/billing/billing-access.ts": { code: "export async function mayUseFeature(){ return { allowed: true } }" },
  "lib/ai/generate.ts": { code: `export async function generateObject(a){ ${S}.prompts.push(String(a?.prompt ?? "")); ${S}.systems.push(String(a?.system ?? "")); return ${S}.model(a) }` },
  // The Insider tone pass (lib/newsletter/insider-edit.ts enforceInsiderTone): counted; an empty answer keeps the copy as written.
  "lib/ai/index.ts": { code: `export async function generateAIResponse(){ ${S}.tone++; return { text: "" } }` },
  // FIXTURE MOVED (wave 160, union budget): insider-edit imports the door from lib/ai/models, not the barrel.
  "lib/ai/models.ts": { code: `export async function generateAIResponse(){ ${S}.tone++; return { text: "" } }` },
  "lib/ai/resolve-model.ts": { code: "export function resolveModel(){ return 'fixture-model' }" },
  "lib/content-intel/topic-bank.ts": { code: `export async function pickTopics(a){ return (${S}.topics[a?.brokerageId] ?? []).map((t) => ({ ...t })) }` },
  "lib/content-intel/local-intel.ts": { code: `export async function loadLocalFacts(_db, b){ return { facts: (${S}.facts[b] ?? []).map((f) => ({ ...f })), error: null } }` },
  "lib/video/script-compliance.ts": { code: "export async function buildComplianceSystemBlocks(){ return ['FAIR HOUSING (fixture block)'] }; export async function postcheckScript(){ return undefined }" },
  // The sender-voice brief: an EMPTY brief (no voice on file) — the shape resolveActingSender reads (sender, sources, signature).
  "lib/kernel/brand-voice.ts": { code: "export async function loadSenderVoiceBrief(){ return { sender: { teamName: null, brandName: null }, sources: [], signature: { source: null } } }; export function renderSenderVoiceBrief(){ return '' }" },
  "lib/content-intel/performance-aggregator.ts": { code: "export async function logTopicUses(){ return { ok: true } }" },
  "lib/auth/require-caller.ts": { code: `export async function getStaffAgentContext(){ return ${S}.session ?? { userId: "", agentId: null, brokerageId: null, teamId: null, userType: "", role: "", isAuthenticated: false } }` },
  "lib/kernel/brand-compliance.ts": { code: "export async function checkBrandCompliance(){ return { passed: true, violations: [] } }" },
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": `export async function headers(){ return new Map([["x-forwarded-for", ${S}.ip]]) }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }`,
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
  if (process.env.W159QN_DEBUG) { try { return { r: await f(), threw: null } } catch (x) { return { r: undefined, threw: String((x as Error)?.stack ?? x) } } }
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return { r: await f(), threw: null } } catch (x) { return { r: undefined, threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}

// ── the world: three fictional tenants in three markets ────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), BB = id("1", 2), BC = id("1", 3)
const LA1 = id("2", 1), LA2 = id("2", 2), LB1 = id("2", 3), LC1 = id("2", 4)
const U_OWNA = id("a", 1), U_BRKA1 = id("a", 2), U_AGA1 = id("a", 3), U_AGA2 = id("a", 4), U_ISAA = id("a", 5), U_CMPA = id("a", 6), U_CMPD = id("a", 7)
const U_OWNB = id("b", 1), U_AGB1 = id("b", 2), U_AGC1 = id("b", 3)
const AGA1 = id("c", 1), AGA2 = id("c", 2), AGB1 = id("c", 3), AGC1 = id("c", 4)
const M_CMPD = id("9", 4)
const LST_A = id("d", 1)
const MD_A = id("5", 1), MD_B = id("5", 2)
const T_FAQ_A = id("7", 1), T_PUB_B_HANDLE = id("7", 2), T_PUB_B = id("7", 3), T_EVENT_A = id("7", 4), T_EVENT_B = id("7", 5), T_NEWS_B = id("7", 6)
const C = (n: number) => id("e", n)
const TOK = (n: number) => id("4", n)
const NOW = new Date()
const day = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString().slice(0, 10)
const PHOTO_MLS = "https://cdn.example.test/listing/bayview-mls.jpg"
const PHOTO_OWNED = "https://cdn.example.test/listing/bayview-front.jpg"
const ALT_OWNED = "Front of 18 Bayview Court: a two-story home with a covered entry and palms along the walk"
const NEWS_URL = "https://www.sarasota.example.gov/news/updated-flood-zone-maps"

const EVENT_A = { topicId: T_EVENT_A, kind: "local_event", title: "Naples Harbor Arts Fair", url: "https://www.naples.example.gov/events/harbor-arts-fair", publisher: "City of Naples", eventStart: day(9), eventEnd: day(10), publishedAt: null, venue: "Cambier Park", city: "Naples", state: "FL", confidence: 0.85, temporal: "upcoming" }
const EVENT_B_UNSOURCED = { topicId: T_EVENT_B, kind: "local_event", title: "Bayfront evening concert", url: null, publisher: null, eventStart: day(6), eventEnd: null, publishedAt: null, venue: "Bayfront Park", city: "Sarasota", state: "FL", confidence: 0.8, temporal: "upcoming" }
const NEWS_B = { topicId: T_NEWS_B, kind: "local_news", title: "Sarasota County adopts updated flood-zone maps", url: NEWS_URL, publisher: "Sarasota County", eventStart: null, eventEnd: null, publishedAt: day(-6), venue: null, city: "Sarasota", state: "FL", confidence: 0.85, temporal: "current" }
const topic = <T extends Record<string, unknown>>(o: T) => ({ value_angle: null as string | null, source_url: null as string | null, engagement_score: 0, topic_posted_at: null as string | null, is_brokerage_local: true, geo_match: false, ...o })
const TOPICS_A = [topic({ id: T_FAQ_A, topic_title: "Is it better to wait for prices to drop before buying?", value_angle: "what waiting costs and what it saves", categories: ["faq"] })]
const TOPICS_B = [
  topic({ id: T_PUB_B_HANDLE, topic_title: "u/sunnyside_seller asks whether to sell before the new year", categories: ["market_pulse"] }),
  topic({ id: T_PUB_B, topic_title: "Should you downsize before or after you sell?", value_angle: "the order that keeps you from carrying two homes", categories: ["market_pulse"] }),
]
const MARKET_A = { id: MD_A, brokerage_id: BA, market_area: "Naples", city: "Naples", state: "FL", data_date: day(-4), updated_at: `${day(-3)}T09:00:00.000Z`, source_type: "rentcast", median_sale_price: 615000, sold_listings_30d: 42, new_listings_30d: 51, active_listings: 288, avg_days_on_market: 38, months_of_inventory: 4.6, price_trend_pct_1yr: 2.1, list_to_sale_ratio: 0.972 }
const MARKET_B = { id: MD_B, brokerage_id: BB, market_area: "Sarasota", city: "Sarasota", state: "FL", data_date: day(-5), updated_at: `${day(-4)}T09:00:00.000Z`, source_type: "rentcast", median_sale_price: 489000, sold_listings_30d: 30, new_listings_30d: 35, active_listings: 240, avg_days_on_market: 44, months_of_inventory: 5.2, price_trend_pct_1yr: 1.3, list_to_sale_ratio: 0.961 }

// The in-memory client does not resolve PostgREST embeds: the fixtures SEED each embedded object on its row, and this wrapper
// rewrites `alias:table!fk(cols)` / `table(cols)` in a select to the bare key (scripts/wave159-zn-guard.ts, the same rule).
function embedAware(m: MemClient): MemClient {
  const rewrite = (c?: string) => {
    if (typeof c !== "string") return c
    let s = c, prev = ""
    while (s !== prev) { prev = s; s = s.replace(/(?:(\w+):)?(\w+)(?:!\w+)?\([^()]*\)/g, (_x, a: string | undefined, tbl: string) => a ?? tbl) }
    return s
  }
  return new Proxy(m, {
    get(t, k, r) {
      if (k !== "from") return Reflect.get(t, k, r)
      return (table: string) => { const b = (t as any).from(table); const sel = b.select.bind(b); b.select = (c?: string, o?: unknown) => sel(rewrite(c), o); return b }
    },
  }) as MemClient
}
/** A builder that resolves to one refusal whatever is chained on it (the shape supabase-js resolves a refused statement to). */
const refusedBuilder = (error: { code: string; message: string }): any => {
  const b: any = new Proxy(() => b, { get(_t, k) { if (k === "then") return (res: any, rej: any) => Promise.resolve({ data: null, error }).then(res, rej); return () => b } })
  return b
}
/** One statement of newsletter_campaigns refused (the column-level shapes the in-memory client cannot model alone). */
function refuseCampaignStatement(db: MemClient, how: { update?: { code: string; message: string }; selectOwner?: { code: string; message: string } }): MemClient {
  return new Proxy(db, {
    get(t, k, r) {
      if (k !== "from") return Reflect.get(t, k, r)
      return (table: string) => {
        const b = (t as any).from(table)
        if (table !== "newsletter_campaigns") return b
        const upd = b.update.bind(b), sel = b.select.bind(b)
        b.update = (p: Row) => (how.update && p && "edition_owner_user_id" in p ? refusedBuilder(how.update) : upd(p))
        b.select = (c?: string, o?: unknown) => (how.selectOwner && /edition_owner_user_id/.test(String(c ?? "")) ? refusedBuilder(how.selectOwner) : sel(c, o))
        return b
      }
    },
  }) as MemClient
}

function world(o: { noFacts?: boolean; missingColumns?: Record<string, string[]> } = {}): MemClient {
  const usr = (uid: string, b: string, t: string, first: string, last: string, location_id: string | null = null): Row =>
    ({ id: uid, brokerage_id: b, user_type: t, platform_role: null, location_id, team_id: null, first_name: first, last_name: last, email: `${first.toLowerCase()}.${last.toLowerCase()}@example.test` })
  const ag = (aid: string, uid: string, b: string, loc: string, first: string, last: string, lic: string, slug: string): Row =>
    ({ id: aid, user_id: uid, brokerage_id: b, team_id: null, location_id: loc, is_active: true, public_slug: slug, phone_office: "239-555-0142", phone_mobile: null, photo_url: null, license_number: lic, license_state: "FL", users: { first_name: first, last_name: last, location_id: loc } })
  const zipOf: Record<string, string> = { Naples: "34102", Sarasota: "34236", "Fort Myers": "33901" }
  const contact = (n: number, b: string, agentId: string | null, persona: string, city: string): Row =>
    ({ id: C(n), contact_id: C(n), brokerage_id: b, agent_id: agentId, contact_persona: persona, city, state: "FL", zip_code: zipOf[city], email: `reader${String(n).padStart(2, "0")}@example.test`, first_name: "Reader", last_name: String(n), email_opt_out: false, sms_opt_out: false, deleted_at: null, unsubscribe_token: TOK(n) })
  const sub = (sid: string, b: string, agentId: string | null, c: Row): Row =>
    ({ id: sid, brokerage_id: b, agent_id: agentId, contact_id: c.id, email: c.email, first_name: c.first_name, last_name: c.last_name, status: "subscribed", contact: { id: c.id, email: c.email, first_name: c.first_name, last_name: c.last_name, contact_persona: c.contact_persona, city: c.city, state: c.state, zip_code: c.zip_code } })
  const contacts = [
    contact(1, BA, AGA1, "first_time", "Naples"), contact(2, BA, AGA1, "first_time", "Naples"), contact(3, BA, AGA1, "first_time", "Naples"),
    contact(4, BA, AGA1, "downsize", "Naples"), contact(5, BA, AGA1, "downsize", "Naples"), contact(6, BA, AGA2, "upsize", "Naples"), contact(8, BA, null, "first_time", "Naples"),
    contact(11, BB, AGB1, "downsize", "Sarasota"), contact(12, BB, AGB1, "senior", "Sarasota"), contact(13, BB, AGB1, "downsize", "Sarasota"), contact(14, BB, AGB1, "senior", "Sarasota"),
    contact(21, BC, AGC1, "first_time", "Fort Myers"), contact(22, BC, AGC1, "first_time", "Fort Myers"), contact(23, BC, AGC1, "first_time", "Fort Myers"),
  ]
  const byN = (n: number) => contacts.find((c) => c.id === C(n))!
  const m = memSupabase({
    brokerages: [
      { id: BA, name: "Alder Realty", dba: null, address: "410 Harbor Street", address_line2: "Suite 200", city: "Naples", state: "FL", zip: "34102", phone: "239-555-0100", primary_color: "#1f4e5f", logo_url: "https://cdn.example.test/brand/alder-wordmark.png", website: "alder.example.test", license_number: "BK3000001", license_state: "FL", plan_tier: "multi_location", billing_metadata: null },
      { id: BB, name: "Birch Homes", dba: null, address: "88 Willow Avenue", address_line2: null, city: "Sarasota", state: "FL", zip: "34236", phone: "941-555-0100", primary_color: "#5b3a6b", logo_url: "https://cdn.example.test/brand/bb.png", website: null, license_number: "BK3000002", license_state: "FL", plan_tier: "solo", billing_metadata: null },
      { id: BC, name: "Cedar Coast Realty", dba: null, address: "1200 Main Street", address_line2: null, city: "Fort Myers", state: "FL", zip: "33901", phone: "239-555-0300", primary_color: "#3d5a3a", logo_url: "https://cdn.example.test/brand/bc.png", website: null, license_number: "BK3000003", license_state: "FL", plan_tier: "solo", billing_metadata: null },
    ],
    locations: [
      { id: LA1, brokerage_id: BA, status: "active", managing_broker_user_id: U_BRKA1, name: "Harbor", dba: "Alder Realty Harbor Office", legal_name: null, license_number: null, license_state: null, brand_overrides: null },
      { id: LA2, brokerage_id: BA, status: "active", managing_broker_user_id: null, name: "Gulf", dba: "Alder Realty Gulf Office", legal_name: null, license_number: null, license_state: null, brand_overrides: null },
      { id: LB1, brokerage_id: BB, status: "active", managing_broker_user_id: null, name: "Main", dba: null, legal_name: null, license_number: null, license_state: null, brand_overrides: null },
      { id: LC1, brokerage_id: BC, status: "active", managing_broker_user_id: null, name: "Main", dba: null, legal_name: null, license_number: null, license_state: null, brand_overrides: null },
    ],
    teams: [], global_settings: [], brokerage_brand_settings: [], brand_voice_profile: [], brokerage_settings: [], user_role_assignments: [],
    users: [
      usr(U_OWNA, BA, "broker_owner", "Elena", "Marsh"), usr(U_BRKA1, BA, "broker", "Owen", "Hale", LA1), usr(U_AGA1, BA, "agent", "Maya", "Torres", LA1),
      usr(U_AGA2, BA, "agent", "Daniel", "Okafor", LA2), usr(U_ISAA, BA, "isa", "Quinn", "Abbot"), usr(U_CMPA, BA, "compliance_officer", "Iris", "Pell", LA1), usr(U_CMPD, BA, "compliance_officer", "Noel", "Grant"),
      usr(U_OWNB, BB, "broker_owner", "Ruth", "Ellis"), usr(U_AGB1, BB, "agent", "Priya", "Raman", LB1), usr(U_AGC1, BC, "agent", "Sam", "Okoro", LC1),
    ],
    organization_members: [
      { id: id("9", 1), brokerage_id: BA, user_id: U_OWNA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", permissions: null, revoked_at: null },
      { id: id("9", 2), brokerage_id: BB, user_id: U_OWNB, scope_kind: "tenant", location_id: null, team_id: null, access_level: "leadership", permissions: null, revoked_at: null },
      // The compliance officer who WRITES the edition: a tenant membership with NO marketing delegation.
      { id: id("9", 3), brokerage_id: BA, user_id: U_CMPA, scope_kind: "tenant", location_id: null, team_id: null, access_level: "compliance", permissions: null, revoked_at: null },
      // A CAMPAIGN DELEGATE for the brokerage (lane QA's delegation: may "prepare", acting for the brokerage).
      { id: M_CMPD, brokerage_id: BA, user_id: U_CMPD, scope_kind: "tenant", location_id: null, team_id: null, access_level: "compliance", permissions: { marketing_delegation: { may: ["prepare"] } }, revoked_at: null },
    ],
    agents: [
      ag(AGA1, U_AGA1, BA, LA1, "Maya", "Torres", "SL3300001", "maya-torres"), ag(AGA2, U_AGA2, BA, LA2, "Daniel", "Okafor", "SL3300002", "daniel-okafor"),
      ag(AGB1, U_AGB1, BB, LB1, "Priya", "Raman", "SL3300003", "priya-raman"), ag(AGC1, U_AGC1, BC, LC1, "Sam", "Okoro", "SL3300004", "sam-okoro"),
    ],
    contacts,
    newsletter_subscribers: [
      sub(id("f", 1), BA, AGA1, byN(1)), sub(id("f", 2), BA, AGA1, byN(2)), sub(id("f", 3), BA, AGA1, byN(3)), sub(id("f", 4), BA, AGA1, byN(4)), sub(id("f", 5), BA, AGA1, byN(5)),
      sub(id("f", 6), BA, AGA2, byN(6)), sub(id("f", 8), BA, null, byN(8)),
      sub(id("f", 11), BB, AGB1, byN(11)), sub(id("f", 12), BB, AGB1, byN(12)), sub(id("f", 13), BB, AGB1, byN(13)), sub(id("f", 14), BB, AGB1, byN(14)),
      sub(id("f", 21), BC, AGC1, byN(21)), sub(id("f", 22), BC, AGC1, byN(22)), sub(id("f", 23), BC, AGC1, byN(23)),
    ],
    market_data: o.noFacts ? [] : [MARKET_A, MARKET_B],
    listings: o.noFacts ? [] : [{ id: LST_A, brokerage_id: BA, agent_id: AGA1, address: "18 Bayview Court", city: "Naples", state: "FL", list_price: 725000, bedrooms: 3, bathrooms: 2, sqft: 1940, status: "active", deleted_at: null, primary_photo_url: PHOTO_MLS, photos: [], updated_at: day(-1) }],
    listing_media: o.noFacts ? [] : [
      { id: id("8", 1), brokerage_id: BA, listing_id: LST_A, file_url: PHOTO_MLS, photo_source: "idx_mls", usage_intent: "both", ownership_attested_by: null, vendor_booking_id: null, alt_text: "MLS photo", is_primary: true, sort_order: 0, media_type: "photo" },
      { id: id("8", 2), brokerage_id: BA, listing_id: LST_A, file_url: PHOTO_OWNED, photo_source: "owner_upload", usage_intent: "both", ownership_attested_by: U_AGA1, vendor_booking_id: null, alt_text: ALT_OWNED, is_primary: false, sort_order: 1, media_type: "photo" },
    ],
    content_topic_bank: [
      { id: T_EVENT_A, brokerage_id: BA, status: "fresh", topic_title: EVENT_A.title, raw_data: { local_fact: { kind: "local_event", event_start: EVENT_A.eventStart }, local_event: { status: "scheduled", start_date: EVENT_A.eventStart } } },
      { id: T_FAQ_A, brokerage_id: BA, status: "fresh", topic_title: TOPICS_A[0].topic_title, raw_data: {} },
      { id: T_PUB_B, brokerage_id: BB, status: "fresh", topic_title: TOPICS_B[1].topic_title, raw_data: {} },
      { id: T_PUB_B_HANDLE, brokerage_id: BB, status: "fresh", topic_title: TOPICS_B[0].topic_title, raw_data: {} },
      { id: T_NEWS_B, brokerage_id: BB, status: "fresh", topic_title: NEWS_B.title, raw_data: { local_fact: { kind: "local_news" } } },
    ],
    newsletter_campaigns: [], newsletter_sections: [], newsletter_sends: [], newsletter_scheduled_sends: [], newsletter_seo_scores: [], asset_persona_renders: [],
    ai_generated_content: [], qr_codes: [], qr_scan_events: [], agent_action_ledger: [], lifecycle_events: [], marketing_asset_qr_links: [], marketing_campaigns: [],
    tenant_custom_domains: [], leads: [], content_topic_uses: [], tasks: [], contact_suppression_list: [], contact_consent_events: [],
  }, { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]], qr_codes: [["slug"]] }, ...(o.missingColumns ? { missingColumns: o.missingColumns } : {}) }) as MemClient
  const e = embedAware(m)
  Z.mem = e; Z.sent = []; Z.compliance = []; Z.voice = []; Z.events = []; Z.usage = 0; Z.prompts = []; Z.systems = []; Z.tone = 0; Z.refuseContent = null
  Z.topics = o.noFacts ? {} : { [BA]: TOPICS_A, [BB]: TOPICS_B }
  Z.facts = o.noFacts ? {} : { [BA]: [EVENT_A], [BB]: [EVENT_B_UNSOURCED, NEWS_B] }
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
const MARKET_COPY = {
  naples: { title: "What this month's numbers say", content: "<p>Naples recorded 51 new listings against 42 sales over the same 30 days, and supply sits at 4.6 months, the middle of the balanced range. Homes sold for 97.2% of their list price, which means most buyers negotiated a little but not a lot. The median sale price was $615,000.</p>" },
  sarasota: { title: "What Sarasota's numbers say", content: "<p>Sarasota recorded 35 new listings against 30 sales over the same 30 days, and supply sits at 5.2 months. Homes sold for 96.1% of their list price, which means buyers had a little more room to negotiate than sellers would like. The median sale price was $489,000.</p>" },
}
const COPY: Record<string, (prompt: string) => { title: string; content: string }> = {
  market_education: (p) => (/Sarasota/.test(p) ? MARKET_COPY.sarasota : MARKET_COPY.naples),
  local_event: () => ({ title: "Worth a weekend: the Harbor Arts Fair", content: "<p>The Harbor Arts Fair returns to Cambier Park with local painters, ceramicists and photographers over two days. It is free to walk through, and the organizer's page lists the hours and parking.</p>" }),
  active_listing: () => ({ title: "18 Bayview Court", content: "<p>Listed at $725,000, this three-bedroom home has an open kitchen that faces the back garden, a covered entry and a two-car garage. The rooms are bright and the layout is simple, with the primary suite on the main floor.</p>" }),
  community_value: () => ({ title: "Wait for prices to drop, or buy now?", content: "<p>Waiting can make sense, but it is a trade, not a free option. If prices soften, the monthly payment still depends on the rate you lock, and rent paid while waiting builds nothing. The honest answer depends on how long you plan to stay and how steady your income is, which is why it is worth running your own numbers rather than following a forecast.</p>" }),
  local_news: () => ({ title: "New flood-zone maps for Sarasota County", content: "<p>Sarasota County has adopted updated flood-zone maps. If you own a home here or are buying one, the new map can change whether a lender requires flood insurance, which means the monthly cost of owning can move even when the price does not. Look up your address on the county's map before you list or make an offer, and ask an insurance agent for a quote early rather than at the closing table.</p>" }),
  evergreen_education: (p) => (/Subject: the home inspection/.test(p)
    ? { title: "How it works: the home inspection", content: "<p>A home inspection is a walk-through by a licensed inspector who reports on the structure, the roof, the plumbing, the electrical system and the major appliances. Almost every report lists items, and most of them are small; the inspection is not a pass-or-fail test. What matters is the short list of things that are expensive or affect safety, because those are what a buyer usually asks the seller to repair, credit or price in. The purchase contract sets how long you have to ask, so read the summary first, then ask the inspector which items are urgent and which can wait.</p>" }
    : { title: "How it works: reading a market report", content: "<p>A market report is only as useful as the window it covers and the source behind it. Months of inventory tells you how long the current supply would last at the current pace of sales; days on market tells you how long a typical home waited for a buyer. A figure without its date and its source can describe a different month, or a different area, from the one you live in.</p>" }),
  next_action: () => ({ title: "Your next step", content: "<p>If you would like to see how this applies to your home or your search, send a short note and you will get a straight answer.</p>" }),
}
const COPY_B_QA = { title: "Downsize first, or sell first?", content: "<p>Most people sell first so they know exactly what they have to spend, then bridge the gap with a short rent-back or a brief stay elsewhere. Buying first is possible with enough savings or a bridge loan, but it means carrying two homes for a while. The right order depends on how much of the next purchase depends on this sale.</p>" }
let TAMPER: null | "lead_count" | "lead_small_money" | "market_count" | "lead_families" = null
Z.model = (a: { prompt?: string }) => {
  const prompt = String(a?.prompt ?? "")
  const thesis = /^Thesis: (.+)$/m.exec(prompt)?.[1]?.trim() ?? ""
  const planned = [...prompt.matchAll(/^\d+\. section_type="([a-z_]+)"(?: type="([a-z_]+)")? — (.+)$/gm)].map((m) => ({ st: m[1], mod: m[2] ?? null, label: m[3] }))
  const variants = [...prompt.matchAll(/^\s+• persona="([a-z_]+)": (.+?) — (.+)$/gm)].map((m) => ({ persona: m[1], title: m[2].trim() }))
  const sections: any[] = []
  for (const p of planned) {
    const key = p.mod ?? p.st
    if (key === "lead_feature" || p.st === "agent_intro") { sections.push({ type: p.mod ?? "agent_intro", section_type: "agent_intro", title: thesis || "This month", content: leadFor(thesis), target_personas: [] }); continue }
    const c = key === "community_value" && /Asked in public|public conversation|Reddit/i.test(prompt) && /downsize before or after/i.test(prompt) ? COPY_B_QA : (COPY[key] ?? COPY.next_action)(prompt)
    sections.push({ type: p.mod ?? p.st, section_type: p.st, title: c.title, content: c.content, target_personas: [] })
  }
  for (const v of variants) sections.push({ type: "lead_feature", section_type: "agent_intro", title: v.title, content: leadFor(v.title), target_personas: [v.persona] })
  const lead = sections.find((s) => s.section_type === "agent_intro")
  if (TAMPER === "lead_count" && lead) lead.content += "<p>Around here, 42 homes sold last month.</p>"
  if (TAMPER === "lead_small_money" && lead) lead.content += "<p>Set aside about five hundred dollars for the inspection.</p>"
  if (TAMPER === "lead_families" && lead) lead.content += "<p>Forty-two families asked us about this last year.</p>"
  if (TAMPER === "market_count") { const mk = sections.find((s) => s.section_type === "market_update"); if (mk) mk.content = mk.content.replace("42 sales", "57 sales") }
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
/** The rung sequence a reader meets, read from the layout's own markers (the lead and the masthead carry none). */
const rungsOf = (html: string) => [...html.matchAll(/data-rung="([a-z]+)"/g)].map((m) => m[1])
const RUNG_ORDER = ["market", "news", "event", "insight", "listing", "cta"]
const inRungOrder = (seq: string[]) => seq.length > 0 && seq.every((r, i) => RUNG_ORDER.includes(r) && (i === 0 || RUNG_ORDER.indexOf(seq[i - 1]) <= RUNG_ORDER.indexOf(r)))
const APOLOGY = /held this issue|no (?:new )?news this (?:month|week|issue)|nothing new (?:this|to report)|check back|figures? return|when a current reading is recorded|no figures (?:are|were) (?:shown|printed)/i

async function main() {
  console.log(`\nwave159-qn-guard — the newsletter's editorial rung, the honest no-news issue, the Insider Edit, the takeover, the unsubscribe (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const P = await load("lib/kernel/newsletter/section-planner.ts")
  const A = await load("lib/kernel/newsletter/assemble.ts")
  const W = await load("lib/kernel/content-creators.ts")
  const CRON = await load("app/api/cron/publish-newsletters/route.ts")
  const ACT = await load("app/actions/ai-newsletter.ts")
  const INS = await load("lib/newsletter/insider-edit.ts")
  const AQ = await load("lib/kernel/approval-queue-aggregator.ts")
  const AE = await load("lib/kernel/communications/assemble-email.ts")
  const UNSUB = await load("app/api/unsubscribe/route.ts")
  const SUPP = await load("lib/kernel/compliance/check-suppression.ts")
  for (const [n, m] of [["planner", P], ["assembler", A], ["writer/creator", W], ["scheduled sender", CRON], ["newsletter actions", ACT], ["insider edit", INS], ["approval door", AQ], ["email footer", AE], ["unsubscribe route", UNSUB], ["suppression", SUPP]] as const) if (m?.__err) console.log(`  (${n} failed to load: ${m.__err})`)
  const gather = fn(P, "gatherSectionCandidates"), choose = fn(P, "chooseIssueThesis"), select = fn(P, "selectNewsletterSections"), render = fn(P, "renderPlanForPrompt")
  const fromStored = fn(P, "editorialFromStoredIssue"), substance = fn(P, "decideIssueSubstance"), rungIndex = fn(P, "rungIndex")
  const RUNG: readonly string[] | null = Array.isArray(P?.EDITORIAL_RUNG) ? P.EDITORIAL_RUNG : null
  const LOCAL: readonly string[] | null = Array.isArray(P?.LOCAL_EVIDENCE_MODULES) ? P.LOCAL_EVIDENCE_MODULES : null
  const assemble = fn(A, "assembleNewsletterHtml"), frameFor = fn(A, "resolveNewsletterSendFrame"), audienceFor = fn(A, "resolveEditionAudience"), resolveSections = fn(A, "resolveSectionsForRecipient")
  const decideTakeover = fn(A, "decideEditionTakeover"), revisionOf = fn(A, "editionRevision"), TAKEOVER_FORMAT: string | null = typeof A?.EDITION_TAKEOVER_FORMAT === "string" ? A.EDITION_TAKEOVER_FORMAT : null
  const author = fn(W, "authorNewsletterContent"), create = fn(W, "createNewsletterCampaign"), GET = fn(CRON, "GET")
  const sendNow = fn(ACT, "sendNewsletter"), takeOver = fn(ACT, "takeOverNewsletterEdition")
  const insiderDirection = fn(INS, "insiderDirectionForPlan"), INSIDER_MODULES: Record<string, string> | null = INS?.INSIDER_MODULE_SECTIONS ?? null, INSIDER_PROMPTS: Record<string, string> | null = INS?.INSIDER_SECTION_PROMPTS ?? null
  const approve = fn(AQ, "applyMarketingAssetApproval"), assembleEmail = fn(AE, "assembleEmail"), POST = fn(UNSUB, "POST"), checkSuppression = fn(SUPP, "checkSuppression")
  const runCron = async () => GET ? await quiet(async () => (await GET(new Request(`${ORIGIN}/api/cron/publish-newsletters`) as never)).json()) : { r: undefined, threw: absent("publish-newsletters GET") }
  const seat = (userId: string, agentId: string | null, brokerageId: string, userType: string) => ({ userId, agentId, brokerageId, teamId: null, userType, role: userType, isAuthenticated: true })
  const READERS_A = ["reader01", "reader02", "reader03", "reader04", "reader05", "reader06", "reader08"].map((r) => `${r}@example.test`).join(",")

  async function authorAndCreate(db: MemClient, ctx: { userId: string; brokerageId: string }, topicText: string, title: string, template = "modern") {
    Z.mem = db
    const a = author ? await quiet(() => author({ ctx, client: db, topic: topicText, template })) : { r: undefined, threw: absent("authorNewsletterContent") }
    const ar = a.r as any
    if (!ar?.success || !create) return { a: ar, row: null as Row | null, err: ar?.error ?? a.threw }
    const c = await quiet(() => create({ ctx, client: db, title, subjectLine: title, content: ar.sections, scheduledAt: new Date(NOW.getTime() - 3_600_000).toISOString(), authoredContentId: ar.contentId }))
    const row = (c.r as any)?.success ? (db.tables.newsletter_campaigns as Row[]).find((x) => x.id === (c.r as any).newsletter.id) ?? null : null
    if (row) { row.approval_status = "approved"; row.status = "scheduled" }
    return { a: ar, row, err: (c.r as any)?.error ?? c.threw }
  }
  const cloneIssue = (db: MemClient, src: Row, over: Record<string, unknown>) => {
    const nid = id("6", (db.tables.newsletter_campaigns as Row[]).length + 50)
    ;(db.tables.newsletter_campaigns as Row[]).push({ ...src, id: nid, status: "scheduled", approval_status: "approved", defer_reason: null, ...over })
    for (const s of (db.tables.newsletter_sections as Row[]).filter((x) => x.newsletter_id === src.id)) (db.tables.newsletter_sections as Row[]).push({ ...s, id: `${nid}-${s.id}`, newsletter_id: nid })
    return nid
  }
  const campaign = (db: MemClient, nid: string) => (db.tables.newsletter_campaigns as Row[]).find((x) => x.id === nid)
  const ledgerOf = (db: MemClient, nid: string) => (db.tables.agent_action_ledger as Row[]).filter((x) => x.action === "marketing.newsletter.edition_takeover" && x.subject_id === nid)
  const take = async (db: MemClient, nid: string, session: unknown, as: "brokerage" | "agent") => {
    Z.mem = db; Z.session = session
    const r = takeOver ? await quiet(() => takeOver({ newsletterId: nid, as })) : { r: undefined, threw: absent("takeOverNewsletterEdition") }
    return { ...(r.r ?? {}), __threw: r.threw } as any
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("1 · QZ18 — THE RUNG in the ONE planner (pure): the order, what a market with nothing new plans, what the writer is told")
  {
    check("QZ18 POSITIVE EDITORIAL_RUNG is the directive's order: the lead, market facts, local news, the event, insight (the reader question, then the labeled explainer), the listing, the next step",
      JSON.stringify(RUNG) === JSON.stringify(["lead_feature", "market_education", "local_news", "local_event", "community_value", "evergreen_education", "active_listing", "next_action"]) && !!rungIndex && rungIndex("market_education") < rungIndex("active_listing") && rungIndex("unknown_module") === RUNG!.length,
      RUNG ?? absent("EDITORIAL_RUNG"))
    const planFor = async (db: MemClient, b: string, agentId: string | null, facts: unknown[], topics: unknown[], cities: string[], personas: Array<{ persona: string; count: number }>, goal: string | null) => {
      if (!gather || !choose || !select) return null
      const g = (await quiet(() => gather(db, { brokerageId: b, agentId, now: NOW, localFacts: facts, topics, audienceCities: cities }))).r as any
      if (!g) return null
      const t = choose({ personas, cities: cities.map((c) => ({ city: c, state: "FL", count: 3 })), goal, prior: null, hasVoiceBrief: false, edition: "agent", candidates: g.candidates, held: g.held, now: NOW })
      return { g, t, plan: select(g.candidates, { thesis: t, held: g.held, now: NOW }) }
    }
    const a = await planFor(world(), BA, AGA1, [EVENT_A], TOPICS_A, ["Naples"], [{ persona: "first_time", count: 3 }, { persona: "downsize", count: 2 }], "Helping first-time buyers this spring")
    const modsA = (a?.plan?.selected ?? []).map((s: any) => s.module)
    check("QZ18 POSITIVE market A's plan comes out IN RUNG ORDER: lead → market facts → event → the reader question → the listing → the next step",
      JSON.stringify(modsA) === JSON.stringify(["lead_feature", "market_education", "local_event", "community_value", "active_listing", "next_action"]), modsA)
    const c = await planFor(world({ noFacts: true }), BC, AGC1, [], [], ["Fort Myers"], [{ persona: "first_time", count: 3 }], "Monthly newsletter")
    const modsC = (c?.plan?.selected ?? []).map((s: any) => s.module)
    const expl = (c?.plan?.selected ?? []).find((s: any) => s.module === "evergreen_education")
    const omittedC = (c?.plan?.omitted ?? []) as Array<{ module: string; reason: string }>
    check("QZ18 NEGATIVE a market with NO new, sourced, dated evidence plans NO local rung — the lead, ONE explainer labeled as evergreen education, the next step — and every local rung it lacks is OMITTED by name on the staff record (never written as a figures-return note)",
      JSON.stringify(modsC) === JSON.stringify(["lead_feature", "evergreen_education", "next_action"]) && /evergreen education, labeled/.test(expl?.label ?? "") && !(expl?.facts ?? []).some((f: string) => APOLOGY.test(f)) && (LOCAL ?? []).every((m) => omittedC.some((o) => o.module === m)) && omittedC.some((o) => o.module === "market_education" && /^held:none_on_file/.test(o.reason)),
      { modsC, label: expl?.label, facts: expl?.facts, omittedC })
    const prompt = render && c?.plan ? render(c.plan) : ""
    check("QZ18 NEGATIVE the writer is told the omitted rungs are NOT IN THIS ISSUE, to write nothing about them and to hint at no figure — and is never told to say figures return",
      /NOT IN THIS ISSUE \(no new, sourced, dated evidence for this market/.test(prompt) && /do NOT write them, mention that they are missing, or hint at a figure/.test(prompt) && !APOLOGY.test(prompt) && /Evergreen education only: no statistic, count, price, date, business, event or listing may be named/.test(prompt),
      prompt.slice(0, 600) || absent("renderPlanForPrompt"))
    check("QZ18 POSITIVE …and to write the sections in the rung's order", /Write the sections in the order listed \(the editorial rung/.test(prompt), prompt.slice(-500))
    // Local news is VERIFIED news: a public https link and published in the last 21 days, or it is not planned at all.
    const newsOf = async (f: Record<string, unknown>) => gather ? (((await quiet(() => gather(world(), { brokerageId: BB, agentId: AGB1, now: NOW, localFacts: [f], topics: [], audienceCities: ["Sarasota"] }))).r as any)?.candidates ?? []).find((x: any) => x.module === "local_news") ?? null : null
    const withLink = await newsOf(NEWS_B)
    check("QZ18 CONTROL — a local news item with a public https link, published in the last 21 days, is a news-rung candidate with its source stamped on it", !!withLink && withLink.provenance?.sourceUrl === NEWS_URL && withLink.local === true, withLink)
    const noLink = await newsOf({ ...NEWS_B, url: null }), stale = await newsOf({ ...NEWS_B, publishedAt: day(-30) })
    check("QZ18 CONTROL — …with no link, or published more than 21 days ago, it is NOT planned (never named without its source, never old news as new)", !!withLink && noLink === null && stale === null, { noLink, stale })
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("2 · QZ18 — three markets through the REAL door (writer → creator → scheduled sender): the rung drawn, nothing-new omitted, the issue reflows")
  const issues: Record<"A" | "B" | "C", { db: MemClient; row: Row | null; a: any; html: string; text: string; to: string[] }> = {} as any
  {
    const db = world()
    const mA = await authorAndCreate(db, { userId: U_AGA1, brokerageId: BA }, "Helping first-time buyers this spring", "Your first home in Naples")
    const mB = await authorAndCreate(db, { userId: U_AGB1, brokerageId: BB }, "How the supply of homes is shifting in Sarasota", "Sarasota's supply, read plainly")
    const mC = await authorAndCreate(db, { userId: U_AGC1, brokerageId: BC }, "Monthly newsletter", "This month from Cedar Coast Realty")
    await runCron()
    const sent = [...Z.sent] as any[]
    const pick = (re: RegExp) => sent.filter((s) => re.test(String(s.to)))
    for (const [k, m, re] of [["A", mA, /^reader0[1-5]@/], ["B", mB, /^reader1[1-4]@/], ["C", mC, /^reader2[1-3]@/]] as const) {
      const mine = pick(re)
      const first = mine.find((s) => !/^reader0[45]@/.test(String(s.to))) ?? mine[0]
      issues[k] = { db, row: m.row, a: m.a, html: String(first?.html ?? ""), text: String(first?.text ?? ""), to: mine.map((s) => String(s.to)).sort() }
    }
    check("QZ18 CONTROL — each market's issue is written, approved and SENT by the scheduled sender to its own readers (A 5, B 4, C 3)", issues.A.to.length === 5 && issues.B.to.length === 4 && issues.C.to.length === 3,
      { A: issues.A.to.length, B: issues.B.to.length, C: issues.C.to.length, errs: [mA.err, mB.err, mC.err], reasons: (db.tables.newsletter_campaigns as Row[]).map((x) => x.defer_reason) })
    const rA = rungsOf(issues.A.html), rB = rungsOf(issues.B.html), rC = rungsOf(issues.C.html)
    check("QZ18 POSITIVE market A (Naples) reads in rung order: market facts → the event → the reader question → the listing → the next step", JSON.stringify(rA) === JSON.stringify(["market", "event", "insight", "listing", "cta"]) && inRungOrder(rA), rA)
    const vB = visibleText(issues.B.html)
    const newsAt = issues.B.html.indexOf('data-rung="news"')
    check("QZ18 POSITIVE market B (Sarasota — a DIFFERENT market, its own fresh reading and a sourced local news item) reads market → news → the reader question → the next step, the news item's source printed beside it",
      JSON.stringify(rB) === JSON.stringify(["market", "news", "insight", "cta"]) && newsAt >= 0 && issues.B.html.slice(newsAt, newsAt + 4000).includes(`href="${NEWS_URL}"`) && /Source: www\.sarasota\.example\.gov/.test(vB) && vB.includes("$489,000") && !vB.includes("$615,000"),
      { rB, src: newsAt >= 0 ? visibleText(issues.B.html.slice(newsAt, newsAt + 4000)).slice(0, 400) : null })
    const recB = issues.B.row ? fromStored?.(JSON.parse(String(issues.B.row.content))) : null
    check("QZ18 NEGATIVE market B's UNSOURCED event is OMITTED from what readers get — no event block, no held band, no note in its slot; the issue reflows (news → the reader question) and the reason stays on the staff record",
      !!issues.B.html && !rB.includes("event") && !issues.B.html.includes("data-held-module") && !APOLOGY.test(vB) && !vB.includes("Bayfront evening concert") && !/no public source/i.test(vB) && (recB?.held ?? []).some((h: any) => h.module === "local_event" && /no public source/.test(h.sentence)),
      { rB, held: recB?.held, apology: vB.match(APOLOGY)?.[0] })
    const vC = visibleText(issues.C.html), recC = issues.C.row ? fromStored?.(JSON.parse(String(issues.C.row.content))) : null
    const wordsC = vC.split(/\s+/).filter(Boolean).length, wordsA = visibleText(issues.A.html).split(/\s+/).filter(Boolean).length
    check("QZ18 NEGATIVE the NO-NEWS market (Fort Myers: no reading, no news, no event, no listing) gets a SHORT, HONEST issue — the lead, one labeled explainer, the next step; no market, news, event or listing block, no held band, no figure, no apology — and the reasons stay on the staff record",
      JSON.stringify(rC) === JSON.stringify(["insight", "cta"]) && issues.C.html.includes('data-evergreen="true"') && !issues.C.html.includes("data-held-module") && !/[$%]/.test(vC) && !APOLOGY.test(vC) && !APOLOGY.test(issues.C.text) && wordsC <= 520 && wordsC < wordsA && (recC?.held ?? []).some((h: any) => h.module === "market_education"),
      { rC, wordsC, wordsA, figure: vC.match(/[$%][^ ]*/)?.[0], apology: (vC.match(APOLOGY) ?? issues.C.text.match(APOLOGY))?.[0] })
    check("QZ18 POSITIVE the explainer is LABELED as background reading (true in any month, not this month's news)", /Background reading: true in any month, not tied to this month's figures\./.test(vC) && /HOW IT WORKS \(background reading, true in any month\)/.test(issues.C.text), vC.slice(0, 300))
    const vA = visibleText(issues.A.html)
    check("QZ18 CONTROL — each issue is signed with its OWN tenant's brand and carries only its own market's figures", vA.includes("Alder Realty") && vA.includes("$615,000") && !/Birch|Cedar/.test(vA) && vB.includes("Birch Homes") && !/Alder|Cedar/.test(vB) && vC.includes("Cedar Coast Realty") && !/Alder|Birch/.test(vC))
    const leaks = [vA, vB, vC].map((v) => LEAKS(v))
    check("QZ18 CARRIED — nothing machine-shaped reaches any reader (no snake_case, no UUID in the visible text)", leaks.every((l) => l.snake.length === 0 && l.uuid.length === 0), leaks)
    check("QZ18 CONTROL — that leak scanner and the apology scanner still recognise their defects in specimens", LEAKS(`held_module ${BA}`).snake.length === 1 && LEAKS(`x ${BA}`).uuid.length === 1 && APOLOGY.test("Held this issue · Market pulse") && APOLOGY.test("the figures return next month") && !APOLOGY.test("Background reading: true in any month"))

    // RENDERS: the email (with the real footer the dispatcher appends), the print form and — the same email file — the phone.
    const footed: Record<string, string> = {}
    for (const [k, b, contactN, userId] of [["A", BA, 1, U_AGA1], ["B", BB, 11, U_AGB1], ["C", BC, 21, U_AGC1]] as const) {
      const it = issues[k]
      if (!it.html || !assembleEmail) continue
      const fe = (await quiet(() => assembleEmail({ bodyHtml: it.html, bodyText: it.text, userId, brokerageId: b, contactId: C(contactN), commercial: true, channelPurpose: "campaign" }))).r as any
      footed[k] = String(fe?.html ?? "")
      ;(it as any).footer = fe
      writeRender(`market-${k}-email`, footed[k], `Newsletter ${k} — email`)
      if (assemble && frameFor && it.row) {
        const fr = (await quiet(() => frameFor(it.db, it.row))).r as any
        const secs = resolveSections ? ((await quiet(() => resolveSections({ brokerageId: b, newsletterId: it.row!.id, recipientPersona: k === "B" ? "downsize" : "first_time", recipientLocation: null }))).r as any) ?? [] : []
        const stored = JSON.parse(String(it.row.content))
        const pr = fr?.ok ? assemble({ context: { campaignId: it.row.id, brokerageId: b, campaignSubject: it.row.subject_line, campaignBodyHtml: "" }, sections: secs, editorial: fromStored?.(stored), brand: fr.frame, storedSections: stored, recipientPersona: k === "B" ? "downsize" : "first_time", form: "print", issueDate: day(0) }) : null
        ;(it as any).print = String(pr?.html ?? "")
        writeRender(`market-${k}-print`, (it as any).print, `Newsletter ${k} — print`)
      }
    }
    const pC = String((issues.C as any).print ?? "")
    check("QZ18 POSITIVE the PRINT form of the no-news issue is the same short issue (lead, labeled explainer, next step) with the legal imprint, and no held band", JSON.stringify(rungsOf(pC)) === JSON.stringify(["insight", "cta"]) && /This is an advertisement/.test(pC) && pC.includes("1200 Main Street") && !APOLOGY.test(visibleText(pC)), rungsOf(pC))
    // EVERY issue carries a valid unsubscribe (the real footer, the reader's own token, the one-click headers, nothing missing).
    const footOk = (k: "A" | "B" | "C", n: number) => { const f = (issues[k] as any).footer; return !!f && f.footer?.missing?.length === 0 && String(f.footer?.unsubscribeUrl ?? "").includes(`c=${C(n)}`) && String(f.footer?.unsubscribeUrl ?? "").includes(`t=${TOK(n)}`) && /^<https:\/\/[^>]+\/api\/unsubscribe\?[^>]*c=/.test(String(f.headers?.["List-Unsubscribe"] ?? "")) && f.headers?.["List-Unsubscribe-Post"] === "List-Unsubscribe=One-Click" && /\/unsubscribe\?c=/.test(footed[k] ?? "") }
    check("QZ18 CARRIED — EVERY issue (all three markets, the no-news one included) carries a valid unsubscribe: the footer's link with the reader's own token, the one-click headers, nothing missing", footOk("A", 1) && footOk("B", 11) && footOk("C", 21),
      ["A", "B", "C"].map((k) => ({ k, missing: (issues as any)[k].footer?.footer?.missing, url: (issues as any)[k].footer?.footer?.unsubscribeUrl, h: (issues as any)[k].footer?.headers })))
    // FIXTURE MOVED (OI-W160-13) control: the same no-news issue with its brokerage's logo removed is named missing, so it is held.
    Z.mem = issues.C.db
    const firmC = (issues.C.db.tables.brokerages as Row[]).find((r) => r.id === BC)!, keptLogo = firmC.logo_url
    firmC.logo_url = null
    const bareC = assembleEmail && issues.C.row ? (await quiet(() => assembleEmail({ bodyHtml: "<p>Fictional issue.</p>", bodyText: "Fictional issue.", userId: U_AGC1, brokerageId: BC, contactId: C(21), commercial: true, channelPurpose: "campaign" }))).r as any : null
    firmC.logo_url = keptLogo
    check("QZ18 NEGATIVE (OI-W160-13 control) the same tenant with no logo on file: the footer names the logo as missing", !!bareC?.footer?.missing?.some((m: string) => /your logo/.test(m)), bareC?.footer?.missing)
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("3 · QZ18 — the unsubscribe the no-news issue carried WORKS (the one-click POST, read back)")
  {
    const fC = (issues.C as any).footer
    const hdr = String(fC?.headers?.["List-Unsubscribe"] ?? "").replace(/^<|>$/g, "")
    const u = hdr ? new URL(hdr) : null
    const { NextRequest } = await import("next/server")
    const post = (path: string) => new NextRequest(`${ORIGIN}${path}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ "List-Unsubscribe": "One-Click" }).toString() })
    const call = async (path: string) => { Z.ip = `10.159.18.${Math.floor(Math.random() * 200) + 20}`; const r = POST ? await quiet(() => POST(post(path))) : { r: undefined, threw: absent("unsubscribe POST") }; const res = r.r as Response | undefined; return { status: res?.status ?? 0, body: res ? await res.json().catch(() => null) : r.threw } }
    const db = issues.C.db
    Z.mem = db
    const before = (db.tables.contact_suppression_list as Row[]).length
    const one = u ? await call(`/api/unsubscribe${u.search}`) : null
    const rows = (db.tables.contact_suppression_list as Row[]).filter((r) => r.contact_id === C(21))
    const after = checkSuppression ? ((await quiet(() => checkSuppression({ brokerageId: BC, contactId: C(21), channel: "email" }, { client: db }))).r as any) : null
    const other = checkSuppression ? ((await quiet(() => checkSuppression({ brokerageId: BC, contactId: C(22), channel: "email" }, { client: db }))).r as any) : null
    check("QZ18 CARRIED — the no-news issue's OWN one-click link unsubscribes its reader: 200, ONE suppression row (source email_one_click), the reader now suppressed — and the next reader is not",
      one?.status === 200 && rows.length === 1 && rows[0].source === "email_one_click" && after?.suppressed === true && other?.suppressed === false, { one, rows, after, other, hdr })
    const w0 = (db.tables.contact_suppression_list as Row[]).length
    const forged = u ? await call(`/api/unsubscribe?c=${C(22)}&t=${id("3", 99)}&channel=email`) : null
    check("QZ18 CARRIED — the same link with a FORGED token is refused (404) and writes nothing", forged?.status === 404 && (db.tables.contact_suppression_list as Row[]).length === w0 && w0 === before + 1, { forged, w0, before })
    const disp = code("lib/providers/dispatch.ts")
    const FOOT_GATE = /purpose\.commercial\s*&&\s*\(\s*!built\s*\|\|\s*built\.footer\.missing\.length\s*>\s*0\s*\)/
    check("QZ18 CARRIED — the dispatcher refuses a marketing email whose footer is missing any part (stripped source)", FOOT_GATE.test(disp))
    check("QZ18 CONTROL — that footer-gate scan still recognises the rule in a specimen and not its absence", FOOT_GATE.test("if (purpose.commercial && (!built || built.footer.missing.length > 0)) {") && !FOOT_GATE.test("if (purpose.commercial) {"))
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("4 · QZ18 — the Insider Edit runs through the SAME planner: held with a gathering task when nothing local is new; no filler")
  {
    const ctxA = { userId: U_AGA1, brokerageId: BA }
    const dbN = world({ noFacts: true })
    Z.prompts = []; Z.usage = 0
    const h1 = author ? (await quiet(() => author({ ctx: ctxA, client: dbN, topic: "This month around Naples", template: "insider" }))).r as any : null
    const tasks1 = (dbN.tables.tasks as Row[]).filter((t) => t.source === "newsletter_gather_request")
    const h2 = author ? (await quiet(() => author({ ctx: ctxA, client: dbN, topic: "This month around Naples", template: "insider" }))).r as any : null
    const tasks2 = (dbN.tables.tasks as Row[]).filter((t) => t.source === "newsletter_gather_request")
    check("QZ18 NEGATIVE an Insider Edit with NOTHING new and local (no reading, news, event or listing) is HELD before a word is written: the reason in plain words, no model call, nothing kept, usage not counted",
      h1?.success === false && /^insufficient_substance:local_curation/.test(h1?.substanceHold?.reason ?? "") && /^Held: this edition is built from local news, events and listings, and nothing new with a source and a date is on file for /.test(h1?.error ?? "") && Z.prompts.length === 0 && (dbN.tables.ai_generated_content as Row[]).length === 0 && Z.usage === 0 && LEAKS(h1?.error ?? "").snake.length === 0,
      { r: h1, prompts: Z.prompts.length, usage: Z.usage })
    check("QZ18 NEGATIVE …and the agent gets ONE gathering task (read back: their task list, pending, one step per missing rung), which a second draft REUSES (still one row)",
      tasks1.length === 1 && tasks1[0].assigned_to_agent_id === AGA1 && tasks1[0].brokerage_id === BA && tasks1[0].status === "pending" && String(tasks1[0].description ?? "").split("\n").length === 4 && /local news item for /.test(String(tasks1[0].description)) && h1?.substanceHold?.taskId === tasks1[0].id && tasks2.length === 1 && h2?.substanceHold?.taskId === tasks1[0].id && /These steps are on your task list\./.test(h1?.error ?? ""),
      { tasks1, tasks2: tasks2.length, ids: [h1?.substanceHold?.taskId, h2?.substanceHold?.taskId] })
    const dbF = world()
    Z.prompts = []; Z.systems = []; Z.tone = 0
    const ok = author ? (await quiet(() => author({ ctx: ctxA, client: dbF, topic: "This month around Naples", template: "insider" }))).r as any : null
    const pr = Z.prompts[0] ?? "", sys = Z.systems[0] ?? ""
    const planned = (ok?.sectionPlan?.selected ?? []).map((s: any) => s.module)
    check("QZ18 POSITIVE the Insider Edit WITH local facts is planned by the one planner: the prompt carries the plan's own sections (by module type) in the Insider's titles and voice, the draft is kept",
      ok?.success === true && /^\d+\. section_type="agent_intro" type="lead_feature"/m.test(pr) && /═══ THE INSIDER EDIT — VOICE FOR THE PLANNED SECTIONS ═══/.test(pr) && /titled "This Week's Market POV"/.test(pr) && (!planned.includes("local_event") || /titled "Curated Events"/.test(pr)) && (dbF.tables.ai_generated_content as Row[]).length === 1 && sys.length > 0,
      { success: ok?.success, err: ok?.error, planned, head: pr.slice(0, 200) })
    check("QZ18 NEGATIVE …with NO filler: no \"invite readers to ask\" line for an empty slot, no unplanned \"Community & Eats\", at most one listing",
      ok?.success === true && !/invite readers to ask/i.test(pr + sys) && !/Community & Eats/.test(pr) && (pr.match(/type="active_listing"/g) ?? []).length <= 1, { prompt: pr.slice(0, 300) })
    check("QZ18 POSITIVE …and the Insider tone pass ran on the kept sections (counted; an empty answer keeps the copy as written)", Z.tone > 0, Z.tone)
    const dbM = world({ noFacts: true })
    const modern = author ? (await quiet(() => author({ ctx: ctxA, client: dbM, topic: "Monthly newsletter", template: "modern" }))).r as any : null
    check("QZ18 CONTROL — the MODERN template with nothing local is not held: it runs as a deliberate, labeled educational issue", modern?.success === true && !modern?.substanceHold && (modern?.sectionPlan?.selected ?? []).some((s: any) => s.module === "evergreen_education"), modern?.error)
    const dir = insiderDirection ? insiderDirection(["lead_feature", "local_event", "active_listing", "next_action"]) : ""
    check("QZ18 POSITIVE insiderDirectionForPlan voices ONLY the planned local sections (the lead, the event, the listing) and names nothing it was not handed",
      /"lead_feature" — titled "This Week's Market POV"/.test(dir) && /"local_event" — titled "Curated Events"/.test(dir) && /"active_listing" — titled "The Opportunity"/.test(dir) && !/Development Watch|Community & Eats/.test(dir) && !!INSIDER_MODULES && !!INSIDER_PROMPTS && INSIDER_MODULES.local_news === "civic" && typeof INSIDER_PROMPTS.civic === "string",
      dir.slice(0, 400) || absent("insiderDirectionForPlan"))
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("5 · QZ18 — TAKING OVER a compliance-written edition: an authorized seat, the creator kept, a receipt, re-approval of the exact revision")
  {
    const db = world()
    const made = await authorAndCreate(db, { userId: U_OWNA, brokerageId: BA }, "This month in the market", "The Alder Realty monthly")
    const src = made.row
    if (src) src.status = "sent"
    const compliance = (over: Record<string, unknown> = {}) => src ? cloneIssue(db, src, { created_by: U_CMPA, ...over }) : ""
    const n1 = compliance()
    Z.mem = db; Z.sent = []
    await runCron()
    const held = campaign(db, n1)
    check("QZ18 CONTROL — a compliance-written brokerage edition with no taker is HELD by the scheduled sender (never sent in the brokerage's name), 0 mailed", !!held && held.status === "deferred" && /^brokerage_edition:compliance_creator/.test(held.defer_reason ?? "") && Z.sent.length === 0, { status: held?.status, reason: held?.defer_reason, sent: Z.sent.length, err: made.err })

    const r1 = await take(db, n1, seat(U_OWNA, null, BA, "broker_owner"), "brokerage")
    const row1 = campaign(db, n1)
    const rec = row1?.edition_takeover as any
    check("QZ18 POSITIVE the OWNER takes it over AS THE BROKERAGE edition: the creator is KEPT (created_by the compliance seat), the owner is recorded as owner and editor, and the record names the basis, the authority's words, the audience and brand before → after and the revision",
      r1.success === true && row1?.created_by === U_CMPA && row1?.edition_owner_user_id === U_OWNA && !!TAKEOVER_FORMAT && rec?.format === TAKEOVER_FORMAT && rec.by === U_OWNA && rec.creator === U_CMPA && rec.basis === "owner_of_record" && rec.authority === "in-scope brokerage admin" && /written from a compliance account/.test(rec.from) && /every subscriber of the brokerage/.test(rec.to) && /^v1:[0-9a-f]{8}$/.test(rec.revision ?? ""),
      { r1, row: row1 && { created_by: row1.created_by, owner: row1.edition_owner_user_id, rec } })
    const led1 = ledgerOf(db, n1)
    check("QZ18 POSITIVE …with a RECEIPT on the action ledger (read back): who, as what, on whose authority, from → to, the revision in its key — settled executed",
      led1.length === 1 && led1[0].status === "executed" && led1[0].outcome === "edition_taken_over" && led1[0].actor_user_id === U_OWNA && String(led1[0].idempotency_key).includes(rec?.revision ?? "\u0000") && led1[0].detail?.creator === U_CMPA && led1[0].detail?.basis === "owner_of_record" && led1[0].detail?.to === rec?.to && led1[0].detail?.approval_before === "approved",
      led1.map((l) => ({ status: l.status, outcome: l.outcome, key: l.idempotency_key, detail: l.detail && { creator: l.detail.creator, basis: l.detail.basis, to: l.detail.to } })))
    Z.mem = db; Z.sent = []
    await runCron()
    const row1b = campaign(db, n1)
    check("QZ18 NEGATIVE taken over but NOT re-approved: it is back in review (pending, draft) and the scheduled sender mails NOBODY",
      row1b?.approval_status === "pending_review" && row1b.status === "draft" && row1b.edition_owner_user_id === U_OWNA && Z.sent.length === 0, { approval: row1b?.approval_status, status: row1b?.status, sent: Z.sent.length })
    const ap = approve ? await quiet(() => approve("newsletter", n1, { userId: U_OWNA })) : { r: undefined, threw: absent("applyMarketingAssetApproval") }
    Z.mem = db; Z.sent = []; Z.compliance = []
    await runCron()
    const toOwner = (Z.sent as any[]).map((s) => s.to).sort().join(",")
    const act = (Z.compliance as any[]).map((p) => p?.actorContext)
    check("QZ18 POSITIVE re-approved, the SAME revision goes out under the TAKER's seat: every tenant-A reader once (7), signed and gated as the owner (role broker), the creator still the compliance seat",
      (ap.r as any)?.ok === true && toOwner === READERS_A && (Z.sent as any[]).every((s) => s.userId === U_OWNA) && act.some((x) => x?.userId === U_OWNA && x?.role === "broker") && campaign(db, n1)?.status === "sent" && campaign(db, n1)?.created_by === U_CMPA,
      { ap: ap.r ?? ap.threw, to: toOwner, act, reason: campaign(db, n1)?.defer_reason })
    writeRender("takeover-sent-owner", String((Z.sent as any[])[0]?.html ?? ""), "Taken-over edition — sent")

    // The approval binds the EXACT revision taken over.
    const n2 = compliance()
    await take(db, n2, seat(U_OWNA, null, BA, "broker_owner"), "brokerage")
    if (approve) await quiet(() => approve("newsletter", n2, { userId: U_OWNA }))
    const c2 = campaign(db, n2); if (c2) c2.subject_line = "The Alder Realty monthly — edited after approval"
    Z.mem = db; Z.sent = []
    await runCron()
    check("QZ18 NEGATIVE an edit AFTER the takeover's approval (the subject line) HOLDS the issue at send — takeover_revision_changed, 0 mailed",
      campaign(db, n2)?.status === "deferred" && /takeover_revision_changed$/.test(campaign(db, n2)?.defer_reason ?? "") && Z.sent.length === 0, { status: campaign(db, n2)?.status, reason: campaign(db, n2)?.defer_reason, sent: Z.sent.length })

    // A second seat never silently replaces the first.
    const n3 = compliance()
    await take(db, n3, seat(U_OWNA, null, BA, "broker_owner"), "brokerage")
    const r3 = await take(db, n3, seat(U_CMPD, null, BA, "compliance_officer"), "brokerage")
    check("QZ18 NEGATIVE a SECOND seat (the campaign delegate) cannot take over an edition the owner already took: refused in words, the owner and record unchanged, no executed receipt for the second seat",
      r3.success === false && r3.reason === "takeover:owned_by_another" && /Another seat has already taken this edition over/.test(r3.error ?? "") && campaign(db, n3)?.edition_owner_user_id === U_OWNA && (campaign(db, n3)?.edition_takeover as any)?.by === U_OWNA && !ledgerOf(db, n3).some((l) => l.actor_user_id === U_CMPD && l.status === "executed"),
      { r3, owner: campaign(db, n3)?.edition_owner_user_id })

    // The campaign delegate (lane QA's delegation, "prepare", for the brokerage) — and its revocation.
    const n4 = compliance()
    const r4 = await take(db, n4, seat(U_CMPD, null, BA, "compliance_officer"), "brokerage")
    const rec4 = campaign(db, n4)?.edition_takeover as any
    if (approve) await quiet(() => approve("newsletter", n4, { userId: U_OWNA }))
    for (const x of db.tables.newsletter_campaigns as Row[]) if (x.id !== n4 && x.status === "scheduled") x.status = "sent"
    Z.mem = db; Z.sent = []; Z.compliance = []
    await runCron()
    const h4 = String((Z.sent as any[])[0]?.html ?? "")
    check("QZ18 POSITIVE a CAMPAIGN DELEGATE for the brokerage takes it over (basis campaign_delegate, the delegation named as the authority) and it goes to every tenant-A reader, framed as the BROKERAGE (never the delegate's office)",
      r4.success === true && rec4?.basis === "campaign_delegate" && new RegExp(`^delegated marketing grant \\(membership ${M_CMPD}\\)$`).test(rec4?.authority ?? "") && (Z.sent as any[]).map((s) => s.to).sort().join(",") === READERS_A && (Z.sent as any[]).every((s) => s.userId === U_CMPD) && /Brokerage edition · Alder Realty(?! (?:Harbor|Gulf))/.test(h4) && !/Harbor Office|Gulf Office/.test(h4),
      { r4, rec4: rec4 && { basis: rec4.basis, authority: rec4.authority }, to: (Z.sent as any[]).map((s) => s.to), edition: /Brokerage edition · [^<]*/.exec(h4)?.[0] })
    const n5 = compliance()
    await take(db, n5, seat(U_CMPD, null, BA, "compliance_officer"), "brokerage")
    if (approve) await quiet(() => approve("newsletter", n5, { userId: U_OWNA }))
    const mem = (db.tables.organization_members as Row[]).find((x) => x.id === M_CMPD); if (mem) mem.revoked_at = new Date().toISOString()
    Z.mem = db; Z.sent = []
    await runCron()
    check("QZ18 NEGATIVE the delegation is RE-CHECKED at every send: revoked after approval, the edition is held (takeover_delegation_ended), 0 mailed",
      campaign(db, n5)?.status === "deferred" && /takeover_delegation_ended$/.test(campaign(db, n5)?.defer_reason ?? "") && Z.sent.length === 0, { status: campaign(db, n5)?.status, reason: campaign(db, n5)?.defer_reason, sent: Z.sent.length })
    if (mem) mem.revoked_at = null

    // Seats that may NOT take it over (each refused in words; nothing changed).
    const n6 = compliance()
    const refusedBy = async (s: unknown, as: "brokerage" | "agent") => { const before = JSON.stringify(campaign(db, n6)); const r = await take(db, n6, s, as); return { r, unchanged: JSON.stringify(campaign(db, n6)) === before } }
    const byWriter = await refusedBy(seat(U_CMPA, null, BA, "compliance_officer"), "brokerage")
    check("QZ18 NEGATIVE the compliance officer who WROTE it (no delegation) cannot take it over on review reach — refused in words, nothing changed",
      byWriter.r.success === false && ["takeover:compliance_reviews", "takeover:no_brokerage_authority"].includes(byWriter.r.reason) && byWriter.unchanged, byWriter)
    const byIsa = await refusedBy(seat(U_ISAA, null, BA, "isa"), "brokerage"), byIsaAgent = await refusedBy(seat(U_ISAA, null, BA, "isa"), "agent")
    check("QZ18 NEGATIVE an ISA may not take it over as the brokerage (no authority to send in its name) nor as an agent edition (no active agent seat)",
      byIsa.r.reason === "takeover:no_brokerage_authority" && byIsaAgent.r.reason === "takeover:no_active_agent_seat" && byIsa.unchanged && byIsaAgent.unchanged, { byIsa, byIsaAgent })
    const byOffice = await refusedBy(seat(U_BRKA1, null, BA, "broker"), "brokerage")
    check("QZ18 NEGATIVE an OFFICE broker of a multi-office brokerage with no delegation may not take it over as the brokerage — lane QA's rule (an office association alone does not let you send in its name)",
      byOffice.r.reason === "takeover:no_brokerage_authority" && /an office association alone does not let you send in its name/.test(byOffice.r.error ?? "") && byOffice.unchanged, byOffice)
    const byOtherTenant = await refusedBy(seat(U_OWNB, null, BB, "broker_owner"), "brokerage")
    check("QZ18 NEGATIVE another tenant's owner cannot reach it at all (the tenant is the SESSION's) — not found, nothing changed", byOtherTenant.r.success === false && byOtherTenant.r.error === "Newsletter not found" && byOtherTenant.unchanged && !!takeOver, byOtherTenant)
    const r6 = await take(db, n6, seat(U_AGA1, AGA1, BA, "agent"), "agent")
    if (approve) await quiet(() => approve("newsletter", n6, { userId: U_OWNA }))
    for (const x of db.tables.newsletter_campaigns as Row[]) if (x.id !== n6 && x.status === "scheduled") x.status = "sent"
    Z.mem = db; Z.sent = []
    await runCron()
    check("QZ18 POSITIVE an ACTIVE agent takes it over as their OWN edition: the record says so, the edition is the agent's, and it reaches that agent's five readers signed as the agent — the creator still the compliance seat",
      r6.success === true && (campaign(db, n6)?.edition_takeover as any)?.basis === "agent" && campaign(db, n6)?.agent_id === AGA1 && campaign(db, n6)?.created_by === U_CMPA && (Z.sent as any[]).length === 5 && (Z.sent as any[]).every((s) => /^reader0[1-5]@/.test(s.to) && s.userId === U_AGA1),
      { r6, sent: (Z.sent as any[]).map((s) => s.to), reason: campaign(db, n6)?.defer_reason })
    const pureNo = decideTakeover ? decideTakeover({ taker: { userId: U_OWNA, userType: "broker_owner", agentId: null, agentActive: false }, edition: { agentId: AGA1, creatorType: "agent", ownerUserId: null, status: "scheduled" }, as: "brokerage", actingSender: { ok: true, basis: "in-scope brokerage admin" }, audience: null }) : null
    const pureSent = decideTakeover ? decideTakeover({ taker: { userId: U_OWNA, userType: "broker_owner", agentId: null, agentActive: false }, edition: { agentId: null, creatorType: "compliance_officer", ownerUserId: null, status: "sent" }, as: "brokerage", actingSender: { ok: true, basis: "in-scope brokerage admin" }, audience: null }) : null
    check("QZ18 NEGATIVE (pure) an edition that already has its sender, or has gone out, is never taken over", pureNo?.reason === "takeover:not_compliance_written" && pureSent?.reason === "takeover:already_sent", { pureNo, pureSent })
    const revA = revisionOf ? await revisionOf({ content: "[1]", subject_line: "a" }) : null, revB = revisionOf ? await revisionOf({ content: "[1]", subject_line: "b" }) : null
    check("QZ18 POSITIVE the revision is lane QA's ONE fingerprint over the content and the subject (a different subject, a different revision)", /^v1:[0-9a-f]{8}$/.test(revA ?? "") && revA !== revB, { revA, revB })
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("6 · QZ18 — packet m1535 NOT applied (today's live schema): every use of its two columns is refused visibly, nothing sent")
  {
    const MISSING = { newsletter_campaigns: ["edition_owner_user_id", "edition_takeover"] }
    const base = world()
    const made = await authorAndCreate(base, { userId: U_OWNA, brokerageId: BA }, "This month in the market", "The Alder Realty monthly")
    const srcRow = made.row
    const live = world({ missingColumns: MISSING })
    if (srcRow) { (live.tables.newsletter_campaigns as Row[]).push({ ...srcRow, status: "sent" }); for (const s of (base.tables.newsletter_sections as Row[]).filter((x) => x.newsletter_id === srcRow.id)) (live.tables.newsletter_sections as Row[]).push({ ...s }) }
    const nL = srcRow ? cloneIssue(live, srcRow, { created_by: U_CMPA }) : ""
    const beforeL = JSON.stringify(campaign(live, nL))
    const rL = await take(live, nL, seat(U_OWNA, null, BA, "broker_owner"), "brokerage")
    check("QZ18 PACKET-ONLY TAKEOVER READ (m1535 NOT applied) — the owner's takeover reads the absent column (42703) and is REFUSED in words naming the packet; no receipt, the edition unchanged",
      rL.success === false && rL.reason === "takeover:not_recordable" && /owner action pending: packet m1535/.test(rL.error ?? "") && ledgerOf(live, nL).length === 0 && JSON.stringify(campaign(live, nL)) === beforeL, { rL, ledger: ledgerOf(live, nL).length })
    const audL = audienceFor ? (await quiet(() => audienceFor(live, { id: nL, brokerage_id: BA, agent_id: null, created_by: U_CMPA }))).r as any : null
    Z.mem = live; Z.sent = []
    await runCron()
    check("QZ18 PACKET-ONLY AUDIENCE READ (m1535 NOT applied) — a compliance-written edition's audience is refused (compliance_creator_unowned:takeover_not_recordable) and the scheduled sender HOLDS it, 0 mailed",
      audL?.ok === false && audL.reason === "brokerage_edition:compliance_creator_unowned:takeover_not_recordable" && campaign(live, nL)?.status === "deferred" && campaign(live, nL)?.defer_reason === "brokerage_edition:compliance_creator_unowned:takeover_not_recordable" && Z.sent.length === 0,
      { audL, status: campaign(live, nL)?.status, reason: campaign(live, nL)?.defer_reason, sent: Z.sent.length })
    const frL = frameFor ? (await quiet(() => frameFor(live, { id: nL, brokerage_id: BA, agent_id: null, created_by: U_CMPA }))).r as any : null
    const refusedOwnerRead = refuseCampaignStatement(world(), { selectOwner: { code: "42501", message: "permission denied for table newsletter_campaigns" } })
    const frR = frameFor ? (await quiet(() => frameFor(refusedOwnerRead, { id: nL, brokerage_id: BA, agent_id: null, created_by: U_CMPA }))).r as any : null
    check("QZ18 PACKET-ONLY FRAME READ (m1535 NOT applied) — the frame's owner read meets 42703 and keeps the creator's frame (the audience still holds the edition); ANY other refusal of that read is sender_unreadable, never a silent fallback",
      frL?.ok === true && frL.frame?.tenantId === BA && frR?.ok === false && /^sender_unreadable:permission denied/.test(frR.reason ?? ""), { frL: frL && { ok: frL.ok, reason: frL.reason }, frR })
    // The WRITE: the read is answered, the update naming the columns is refused PGRST204 (the post-packet read, a pre-packet write).
    const w = world()
    if (srcRow) { (w.tables.newsletter_campaigns as Row[]).push({ ...srcRow, status: "sent" }); for (const s of (base.tables.newsletter_sections as Row[]).filter((x) => x.newsletter_id === srcRow.id)) (w.tables.newsletter_sections as Row[]).push({ ...s }) }
    const nW = srcRow ? cloneIssue(w, srcRow, { created_by: U_CMPA }) : ""
    const beforeW = JSON.stringify(campaign(w, nW))
    const wr = refuseCampaignStatement(w, { update: { code: "PGRST204", message: "Could not find the 'edition_owner_user_id' column of 'newsletter_campaigns' in the schema cache" } })
    const rW = await take(wr, nW, seat(U_OWNA, null, BA, "broker_owner"), "brokerage")
    const ledW = ledgerOf(w, nW)
    check("QZ18 PACKET-ONLY TAKEOVER WRITE (m1535 NOT applied) — the update naming the two columns is refused PGRST204: the takeover is refused in the m1535 words, its receipt settles FAILED, the edition unchanged (no owner, no record, approval as before)",
      rW.success === false && rW.reason === "takeover:not_recorded" && /owner action pending: packet m1535/.test(rW.error ?? "") && ledW.length === 1 && ledW[0].status === "failed" && ledW[0].outcome === "takeover:not_recorded" && JSON.stringify(campaign(w, nW)) === beforeW,
      { rW, ledger: ledW.map((l) => ({ status: l.status, outcome: l.outcome })) })
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("7 · Z07 — send-now re-runs the FINAL compliance gate; the writer's calls carry the writer's own role")
  {
    const db = world()
    const made = await authorAndCreate(db, { userId: U_AGA1, brokerageId: BA }, "Helping first-time buyers this spring", "Your first home in Naples")
    const drive = async (nid: string, session: unknown) => {
      Z.mem = db; Z.sent = []; Z.compliance = []; Z.session = session
      const r = sendNow ? await quiet(() => sendNow({ newsletterId: nid })) : { r: undefined, threw: absent("sendNewsletter") }
      return { r: (r.r ?? {}) as any, threw: r.threw, sent: [...Z.sent] as any[], gate: [...Z.compliance] as any[], camp: campaign(db, nid) }
    }
    if (made.row) {
      Z.refuseContent = /YOUR NEXT STEP/
      const held = await drive(cloneIssue(db, made.row, {}), seat(U_AGA1, AGA1, BA, "agent"))
      Z.refuseContent = null
      check("Z07 NEGATIVE send-now re-runs the FINAL compliance gate on the ASSEMBLED issue: a refusal there HOLDS it (deferred, back in review, the reason recorded) and mails NOBODY",
        held.r.success === false && /^final_compliance:fixture_final_gate/.test(held.r.reason ?? "") && held.r.held === true && /final compliance check on the assembled issue did not pass, and nothing was mailed/.test(held.r.error ?? "") && held.camp?.status === "deferred" && held.camp?.approval_status === "pending_review" && /^final_compliance:/.test(held.camp?.defer_reason ?? "") && held.sent.length === 0,
        { r: held.r, threw: held.threw, status: held.camp?.status, reason: held.camp?.defer_reason, sent: held.sent.length })
      const finalCall = held.gate.find((p) => /YOUR NEXT STEP/.test(String(p?.content ?? "")))
      check("Z07 POSITIVE the final gate is handed the assembled issue as ONE document (its text part), judged as the edition's actor — the agent's users id and role",
        !!finalCall && finalCall.actorContext?.userId === U_AGA1 && finalCall.actorContext?.role === "agent" && /MARKET PULSE/.test(String(finalCall.content)), finalCall ? { actor: finalCall.actorContext } : held.gate.map((g) => String(g?.content ?? "").slice(0, 60)))
      const passes = await drive(cloneIssue(db, made.row, {}), seat(U_AGA1, AGA1, BA, "agent"))
      check("Z07 CONTROL — the same issue, with the gate passing, sends now to the agent's five readers (so the gate is what held it)", passes.r.success === true && passes.sent.length === 5, { r: passes.r, threw: passes.threw })
    } else check("Z07 the send-now proofs (need the created agent issue)", false, made.err ?? absent("the editorial issue"))
    const dbO = world()
    Z.voice = []; Z.compliance = []
    const byOwner = author ? (await quiet(() => author({ ctx: { userId: U_OWNA, brokerageId: BA }, client: dbO, topic: "This month in the market", template: "modern" }))).r as any : null
    const rolesO = { voice: (Z.voice as any[]).map((v) => v?.actorRole), gate: (Z.compliance as any[]).map((p) => p?.actorContext?.role) }
    check("Z07 NEGATIVE a broker-owner's draft is judged AS A BROKER at the writer's brand-voice and compliance calls (base: role \"agent\" for every writer)",
      byOwner?.success === true && rolesO.voice.length > 0 && rolesO.voice.every((r) => r === "broker") && rolesO.gate.length > 0 && rolesO.gate.every((r) => r === "broker"), { rolesO, err: byOwner?.error })
    Z.voice = []; Z.compliance = []
    const byAgent = author ? (await quiet(() => author({ ctx: { userId: U_AGA1, brokerageId: BA }, client: world(), topic: "Helping first-time buyers this spring", template: "modern" }))).r as any : null
    check("Z07 CONTROL — an agent's draft is still judged as an agent", byAgent?.success === true && (Z.voice as any[]).length > 0 && (Z.voice as any[]).every((v) => v?.actorRole === "agent") && (Z.compliance as any[]).every((p) => p?.actorContext?.role === "agent"), { voice: (Z.voice as any[]).map((v) => v?.actorRole) })
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("8 · Z08 — a COUNT and a small amount in WORDS are figures: unsourced, they fail the review at the real writer")
  {
    const ctxA = { userId: U_AGA1, brokerageId: BA }
    const run = async (t: typeof TAMPER) => { const db = world(); TAMPER = t; Z.usage = 0; const r = author ? (await quiet(() => author({ ctx: ctxA, client: db, topic: "Helping first-time buyers this spring", template: "modern" }))).r as any : null; TAMPER = null; return { r, kept: (db.tables.ai_generated_content as Row[]).length, usage: Z.usage } }
    const count = await run("lead_count")
    check("Z08 NEGATIVE a COUNT in the lead (\"42 homes sold\") has no source: the draft FAILS the editorial review in plain words, nothing kept, usage not counted",
      count.r?.success === false && /The lead story states a figure \(42 homes\) that has no source/.test(count.r?.error ?? "") && count.kept === 0 && count.usage === 0 && LEAKS(count.r?.error ?? "").snake.length === 0, count.r?.error ?? count)
    const money = await run("lead_small_money")
    check("Z08 NEGATIVE a small amount written in WORDS (\"five hundred dollars\") is a figure too: refused as $500 written out in words, nothing kept",
      money.r?.success === false && /\$500 \(written out in words\)\) that has no source/.test(money.r?.error ?? "") && money.kept === 0, money.r?.error ?? money)
    const mkt = await run("market_count")
    check("Z08 NEGATIVE a market COUNT the reading does not hold (\"57 sales\" against a reading of 42) is refused as not in this month's market reading",
      mkt.r?.success === false && /The market section states 57 sales, which is not in this month's market reading/.test(mkt.r?.error ?? "") && mkt.kept === 0, mkt.r?.error ?? mkt)
    const fam = await run("lead_families"), clean = await run(null)
    check("Z08 CONTROL — counts the reading HOLDS (\"51 new listings against 42 sales\" in the market section) and a count of a non-market noun (\"forty-two families\") pass; the draft is kept",
      clean.r?.success === true && clean.kept === 1 && fam.r?.success === true && fam.kept === 1, { clean: clean.r?.error, fam: fam.r?.error })
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("9 · the wiring, read from comment-stripped source (positive controls beside each absence)")
  {
    const asm = code("lib/kernel/newsletter/assemble.ts"), cc = code("lib/kernel/content-creators.ts"), ins = code("lib/newsletter/insider-edit.ts"), act = code("app/actions/ai-newsletter.ts")
    const BAND = /data-held-module|Held this issue|HELD THIS ISSUE/
    check("QZ18 NEGATIVE (structural) the layout draws NO held band for readers — neither in the HTML nor in the text part", !!asm && !BAND.test(asm) && asm.includes('data-rung="market"'), asm ? (asm.match(BAND)?.[0] ?? "") : absent("assemble.ts"))
    check("QZ18 CONTROL — that band scan still recognises a band in a specimen", BAND.test(`<div data-held-module="market_education">Held this issue</div>`))
    // Code tokens are read with the string literals blanked too (a quoted specimen never counts as a call site — CLAUDE.md §2).
    const ccCode = blankStrings(cc)
    const PLANNER_CALLS = (ccCode.match(/planner\.gatherSectionCandidates\(/g) ?? []).length
    check("QZ18 NEGATIVE (structural) ONE planner: the writer plans every template with the one gatherSectionCandidates call (the Insider's bypass is gone) and the Insider's direction is built from the plan",
      PLANNER_CALLS === 1 && !/isInsiderTemplate\s*\?\s*null/.test(ccCode) && /insider\.insiderDirectionForPlan\(/.test(ccCode) && /planner\.decideIssueSubstance\(/.test(ccCode) && !/invite readers to ask/i.test(ins), { PLANNER_CALLS })
    check("QZ18 CONTROL — that bypass scan still recognises the bypass in a specimen", /isInsiderTemplate\s*\?\s*null/.test(blankStrings("const gathered = isInsiderTemplate ? null : await planner.gatherSectionCandidates(db)")))
    const planners = (() => { const out: string[] = []; for (const d of ["lib/kernel/newsletter", "lib/newsletter"]) { const p = join(ROOT, d); if (existsSync(p)) for (const f of readdirSync(p)) if (/planner/i.test(f)) out.push(`${d}/${f}`) } return out })()
    check("QZ18 CONTROL — no second planner file was added (the newsletter planner is lib/kernel/newsletter/section-planner.ts alone)", JSON.stringify(planners) === JSON.stringify(["lib/kernel/newsletter/section-planner.ts"]), planners)
    check("QZ18 NEGATIVE (structural) the takeover action is ledgered and re-checks authority through lane QA's resolveActingSender — never a second authority",
      /withActionLedger/.test(act) && /marketing\.newsletter\.edition_takeover/.test(act) && /resolveActingSender\(/.test(act) && /decideEditionTakeover\(/.test(act) && /\.update\(\{\s*edition_owner_user_id:/.test(act) && /\.eq\("brokerage_id",\s*brokerageId\)\.select\("id"\)/.test(act))
    const cli = code("app/newsletters/newsletters-client.tsx")
    const TAKEOVER_CALL = /takeOverNewsletterEdition\(\{\s*newsletterId:/
    check("QZ18 NEGATIVE (structural) the takeover has a surface: the held card on the newsletter screen offers it for a compliance-written edition and calls the action",
      !!cli && TAKEOVER_CALL.test(blankStrings(cli)) && /data-edition-takeover/.test(cli) && /compliance_creator_unowned/.test(cli), cli ? "" : absent("newsletters-client.tsx"))
    check("QZ18 CONTROL — that surface scan still recognises the call in a specimen", TAKEOVER_CALL.test(blankStrings(`const result = await takeOverNewsletterEdition({ newsletterId: campaignId, as })`)))
    check("QZ18 NEGATIVE (structural) ONE order for the plan and the page: the layout orders a section with no slot of its own by the planner's rungIndex",
      !!asm && /import\s*\{\s*rungIndex\s*\}\s*from\s*"\.\/section-planner"/.test(asm) && /rungIndex\(x\.module\)\s*-\s*rungIndex\(y\.module\)/.test(blankStrings(asm)))
  }

  console.log(`\nfailed: ${fails.length ? fails.join(" | ") : "none"}`)
  if (renders.length) console.log(`renders written (${renders.length}): ${renders.join(", ")}`)
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_QN_PASS" : "WAVE159_QN_FAIL")
  console.log(`BLIND SPOTS: a personal NAME is caught only beside a cue (a bare name reads like a place — open); a COUNT under five, or of a
noun that is not a market noun ("families"), is not a figure; the Insider's "eats" direction is kept but never planned (no module
carries a restaurant); a news item with no link is DROPPED, not held (the staff record does not name it); an AGENT-edition takeover
binds no revision at send (only the brokerage edition re-checks it); an UNLEDGERED claim (a ledger that cannot be written) still
runs the takeover; the approval door (applyMarketingAssetApproval) is driven directly — who may approve is the queue's door, not
proven here; there is no stored monthly goal (the goal is the topic typed); the send-now and takeover sessions are stubbed (no
cookie); no email client, provider or row security is exercised; the renders are rasterized outside this guard.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.log(`\nguard crashed: ${(e as Error)?.stack ?? e}`); console.log("0 passed, 1 failed"); console.log("WAVE159_QN_FAIL"); process.exit(1) })
