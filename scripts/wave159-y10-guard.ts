#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
/**
 * scripts/wave159-y10-guard.ts — WAVE 159, round Y, lane Y10 (gates G159-N20, G159-N21, G159-N22).
 *
 *   N20 (owner ruling DG-06) — Reddit authorization is PLATFORM-level: no recorded, co-signed data agreement → ZERO automated Reddit
 *        requests (the counted seam reads 0, with a control that it counts); a subreddit moderator's permission alone never opens it;
 *        no Reddit handle is ever resolved to a person; a thread deleted at Reddit is retired at the provenance and derived-topic
 *        level; the compliant alternate topic pipeline is a source that already runs.
 *   N21 (DG-07) — a ZIP-targeted housing TV spot is refused at every dispatch door, kept exactly as it is (never silently stripped);
 *        a city/region VERSION is forked, the housing rule re-runs, and only that version's OWN approval of its CURRENT revision
 *        lets it broadcast (the earlier spot's approval never carries over; an edit after approval re-opens it).
 *   N22 (DG-08) — a scheduler is not an approver: a scheduled send with no recorded person's approval of the current revision and no
 *        standing automation policy covering its exact class is HELD_UNAPPROVED (paused + approval pending), with a notification, an
 *        owner task and a ledger row naming the cron as EXECUTOR only; a standing policy (signed digest, ledger receipt, class,
 *        ceiling, expiry, revocation) releases ONLY the eligible artifact + recipients + channel + ceiling, and each send cites it.
 *
 * Drives the REAL doors on scripts/in-memory-supabase.ts: app/api/cron/content-intel-reddit GET, lib/lead-pipeline/social-sourcer.ts
 * sourceReddit, app/actions/ctv-ads.ts (dispatch / mark-launched / fork / approve, as the signed-in person), lib/ads/ctv-campaign.ts,
 * app/actions/email-campaigns.ts (approve, record / revoke a standing policy, as the signed-in person) and
 * lib/marketing/email-campaign-sender.ts runScheduledEmailCampaigns (the cron's one call). Seams (registerHooks, never a patched
 * product file): the service client → the in-memory world; the SESSION client → that world with a fixed signed-in person; the
 * single egress (callConnector) → a COUNTER answering from a fixture; the Apify Reddit post search → a COUNTER; the Vibe TV dispatch →
 * a COUNTER (SIMULATED — nothing is published, nothing is spent); the e-mail provider → a COUNTER (SIMULATED — nothing is sent);
 * the kernel emitter → a counter; fetch throws (no network, no provider, no model).
 *
 * RED AT BASE: W159Y10_ROOT=<base tree> runs the same checks against the base commit — the Reddit cron called Reddit with no
 * agreement, a moderator's permission alone reached the scraper, the human mark-launched door recorded a ZIP spot as broadcasting,
 * no fork/approval door existed, and the cron sent a campaign nobody approved.
 * Never writes inside the repo. Ends with `N passed, M failed`, WAVE159_Y10_PASS / WAVE159_Y10_FAIL, then BLIND SPOTS.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159Y10_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 900)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => blankStrings(stripComments(raw(f)))

// ── the seams ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
for (const k of ["SENDGRID_API_KEY", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "APIFY_API_TOKEN", "APIFY_TOKEN", "VIBE_API_KEY", "NEXT_PUBLIC_APP_URL"]) delete process.env[k]
const G = globalThis as any
G.__Y10 = {
  mem: null as MemClient | null, session: null as string | null,
  connector: [] as Row[], connectorReply: null as null | ((req: Row) => Row),
  apify: [] as Row[], apifyReply: null as null | ((p: Row) => Row),
  vibe: [] as Row[], sent: [] as Row[], events: [] as Row[], fetches: [] as string[],
}
G.fetch = async (input: unknown) => { G.__Y10.fetches.push(String((input as { url?: string } | null)?.url ?? input)); throw new Error("no network in the Y10 guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes (usage log, outcome claim) — fatal to nothing */ })
const fileUrl = (rel: string) => pathToFileURL(join(ROOT, rel)).href
const realOr = (rel: string) => existsSync(join(ROOT, rel)) ? `export * from ${JSON.stringify(fileUrl(rel))};` : ""

const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map([['x-forwarded-for', '10.159.10.1']]) }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__Y10.mem }; export const createClient = createServiceClient",
  // THE SESSION: the in-memory world, signed in as globalThis.__Y10.session (null = signed out).
  "@/lib/supabase/server": "export async function createClient(){ const G = globalThis.__Y10; return { auth: { getUser: async () => ({ data: { user: G.session ? { id: G.session } : null }, error: null }) }, from: (t) => G.mem.from(t), rpc: async () => ({ data: null, error: { message: 'no rpc in the Y10 guard' } }) } }; export const createServerClient = createClient",
  "@/lib/kernel/emit": `${realOr("lib/kernel/emit.ts")} export async function emitKernelEvent(e){ globalThis.__Y10.events.push(e); return { inserted: false, lifecycleEventId: null, fanOutOk: true, error: null } }; export function asWriteResult(){ return { data: null, error: null } }`,
  "@/lib/kernel/notification-engine": `${realOr("lib/kernel/notification-engine.ts")} export async function processKernelEvent(){}`,
  // COUNTED e-mail provider (SIMULATED): the dispatcher above it (lib/providers/dispatch.ts dispatchEmail — every gate) is REAL.
  "@/lib/providers/messaging": `${realOr("lib/providers/messaging/index.ts")} export async function sendEmail(p){ const s = globalThis.__Y10.sent; s.push(p); return { success: true, provider: 'sendgrid', providerMessageId: 'sim-' + s.length } }; export async function sendSMS(){ return { success: false, error: 'no sms in the Y10 guard' } }`,
  // FIXTURE MOVED (wave 160 F7): the sending account has authenticated the tenant's domain (the provider's domain list, faked).
  "@/lib/kernel/email-deliverability": `${realOr("lib/kernel/email-deliverability.ts")} export async function listAuthenticatedSenderDomains(){ return new Set(["harbor-fixture.test"]) }`,
  // COUNTED single egress — the Reddit listing request. Recorded as asked and answered from the run's fixture; nothing leaves.
  "@/lib/agentic-os/connector-gateway": `${realOr("lib/agentic-os/connector-gateway.ts")} export async function callConnector(req){ const G = globalThis.__Y10; G.connector.push(req); return G.connectorReply ? G.connectorReply(req) : { ok: false, status: 0, error: 'counting seam — no network' } }`,
  // COUNTED Apify Reddit post search (the lead / recruiting / prospect sourcers' Reddit request).
  "@/lib/external/apify-client": `${realOr("lib/external/apify-client.ts")} export async function scrapeRedditPosts(p){ const G = globalThis.__Y10; G.apify.push(p); return G.apifyReply ? G.apifyReply(p) : { posts: [], cost: 0 } }`,
  // COUNTED Vibe TV dispatch (SIMULATED): records the row as it would be sent; publishes nothing and spends nothing.
  // The campaign actions import the model-backed e-mail writer (a .tsx module); no model is run here (as wave159-k2 does).
  "@/app/actions/ai-content-generation": "export async function generateEmail(){ throw new Error('SIMULATED — no model in the Y10 guard') }",
  "@/lib/providers/vibe": `${realOr("lib/providers/vibe.ts")} export async function dispatchCtvCampaign(id){ const G = globalThis.__Y10; const row = ((G.mem && G.mem.tables.ad_campaigns) || []).find((r) => r.id === id); G.vibe.push({ id, targeting: row ? JSON.parse(JSON.stringify(row.targeting_config || {})) : null }); return { dispatched: true, vibeCampaignId: 'vibe-sim-' + G.vibe.length, vibeStrategyId: 'strategy-sim', vibeCreativeId: 'creative-sim', reason: 'SIMULATED — published (counting seam, nothing sent)' } }`,
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) {
    const p = join(ROOT, c)
    if (existsSync(p) && !statSync(p).isDirectory()) return p
  }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { const f = join(ROOT, p); if (!existsSync(f)) return {}; try { return await import(pathToFileURL(f).href) } catch (e) { return { __err: (e as Error)?.message ?? String(e) } } }
const fn = (mod: any, name: string): any => (mod && typeof mod[name] === "function" ? mod[name] : null)
const REAL = { warn: console.warn, error: console.error, log: console.log, info: console.info }
const quiet = async <T>(f: () => Promise<T> | T): Promise<Awaited<T>> => {
  if (process.env.W159Y10_DEBUG) return await f()
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await f() } finally { console.warn = REAL.warn; console.error = REAL.error; console.log = REAL.log; console.info = REAL.info }
}
async function drive<T>(f: () => Promise<T> | T): Promise<{ r: Awaited<T> | undefined; threw: string | null }> {
  try { return { r: await quiet(f), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
async function withEnv<T>(names: Record<string, string | null>, f: () => Promise<T>): Promise<T> {
  const prev: Record<string, string | undefined> = {}
  for (const [k, v] of Object.entries(names)) { prev[k] = process.env[k]; if (v === null) delete process.env[k]; else process.env[k] = v }
  try { return await f() } finally { for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v } }
}
const as = (userId: string | null) => { G.__Y10.session = userId }
const rows = (mem: MemClient, t: string) => ((mem.tables as Record<string, Row[]>)[t] ?? []) as Row[]
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x))

// ── ids (no tenant's identity — fixtures only) ─────────────────────────────────────────────────────────────────────────────
const id = () => randomUUID()
const B = id(), U_BROKER = id(), U_AGENT = id(), U_OTHER = id(), AG = id(), AG2 = id(), U_STAFF1 = id(), U_STAFF2 = id()
const DB_OPTS = { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] } }
const people = (): Row[] => [
  { id: U_BROKER, brokerage_id: B, user_type: "broker_owner", platform_role: null, status: "active", deleted_at: null, email: "owner@harbor-fixture.test", email_signature: null, location_id: null, team_id: null, first_name: "Olive", last_name: "Owner" },
  { id: U_AGENT, brokerage_id: B, user_type: "agent", platform_role: null, status: "active", deleted_at: null, email: "agent@harbor-fixture.test", email_signature: null, location_id: null, team_id: null, first_name: "Avery", last_name: "Agent" },
  { id: U_OTHER, brokerage_id: B, user_type: "agent", platform_role: null, status: "active", deleted_at: null, email: "other@harbor-fixture.test", email_signature: null, location_id: null, team_id: null, first_name: "Oren", last_name: "Other" },
]
const roster = (): Row[] => [
  { id: AG, user_id: U_AGENT, brokerage_id: B, is_active: true, team_id: null, location_id: null, license_number: null, license_state: null },
  { id: AG2, user_id: U_OTHER, brokerage_id: B, is_active: true, team_id: null, location_id: null, license_number: null, license_state: null },
]
const EXECUTOR = "cron:send-email-campaigns"

async function main() {
  console.log(`  root: ${ROOT}`)
  await n20()
  await n21()
  await n22()

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_Y10_PASS" : "WAVE159_Y10_FAIL")
  if (fails.length) console.log(`  failed: ${fails.map((f) => f.slice(0, 110)).join("\n          ")}`)
  console.log(BLIND_SPOTS)
  process.exit(failed === 0 ? 0 : 1)
}

// ══ N20 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function n20() {
  section("G159-N20 — Reddit: platform authorization before ANY automated call; no handle → person; deletion propagates")
  const scraper = await load("lib/content-intel/reddit-scraper.ts")
  const cron = await load("app/api/cron/content-intel-reddit/route.ts")
  const social = await load("lib/lead-pipeline/social-sourcer.ts")
  const identity = await load("lib/lead-pipeline/social-identity-resolve.ts")
  const themes = await load("lib/content-intel/topic-themes.ts")
  const RS = id(), RS_MIAMI = id()
  const LICENSE_REF = "Y10-FIXTURE-REDDIT-0001"
  /** The platform's Reddit agreement as its two audit rows (recorded by the licensing owner; co-signed by an oversight seat). Fixed
   *  past dates — the cron reads the wall clock, and a past effective date with no expiry is in force whenever this runs. */
  const licenseRows = (o: { subreddits: string[]; cosign: "other" | "same" | "none"; revoked?: boolean; licenseId?: string }): Row[] => {
    const licenseId = o.licenseId ?? id()
    const license = {
      agreementKind: "commercial_data_agreement", agreementReference: LICENSE_REF, counterparty: "Fixture counterparty", signedOn: "2026-01-02T00:00:00.000Z",
      endpoints: ["subreddit_top_listing"], purposes: ["topic_research"], subreddits: o.subreddits, rateLimitPerMinute: 60, retentionDays: 30, deletionPropagationHours: 24,
      aiUse: "derived_topics_only", effectiveAt: "2026-01-02T00:00:00.000Z", expiresAt: null,
    }
    const out: Row[] = [{ id: id(), action: "platform.data_license.reddit.recorded", actor_user_id: U_STAFF1, actor_email: null, target_type: "platform_data_license", target_id: licenseId, created_at: "2026-01-02T00:00:00.000Z", details: { license_id: licenseId, license, staff_role: "providers" } }]
    if (o.cosign !== "none") out.push({ id: id(), action: "platform.data_license.reddit.cosigned", actor_user_id: o.cosign === "same" ? U_STAFF1 : U_STAFF2, actor_email: null, target_type: "platform_data_license", target_id: licenseId, created_at: "2026-01-03T00:00:00.000Z", details: { license_id: licenseId, staff_role: "sentinel" } })
    if (o.revoked) out.push({ id: id(), action: "platform.data_license.reddit.revoked", actor_user_id: U_STAFF2, actor_email: null, target_type: "platform_data_license", target_id: licenseId, created_at: "2026-01-04T00:00:00.000Z", details: { license_id: licenseId, reason: "fixture revocation" } })
    return out
  }
  const world = (audit: Row[]): MemClient => {
    const mem = memSupabase({
      brokerages: [{ id: B, logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, status: "active", state: "fl", name: "Harbor Fixture Realty", email: "office@harbor-fixture.test" /* FIXTURE MOVED (wave 160 F7): the sender domain is on the tenant's record */ }],
      subscriptions: [{ id: id(), brokerage_id: B, status: "active" }],
      lead_scraping_markets: [{ id: id(), brokerage_id: B, is_active: true, city: "Pace", state: "FL", zip_codes: ["32571"] }],
      users: people(), agents: roster(),
      content_topic_sources: [
        { id: RS, brokerage_id: B, source_type: "reddit", is_active: true, label: "r/Pensacola", source_config: { subreddit: "Pensacola", window: "week" }, last_run_at: null },
        { id: RS_MIAMI, brokerage_id: B, source_type: "reddit", is_active: true, label: "r/Miami", source_config: { subreddit: "Miami", window: "week" }, last_run_at: null },
      ],
      content_topic_bank: [], content_topic_uses: [], agent_action_ledger: [], raw_scraped_leads: [], leads: [], contacts: [],
      superadmin_audit_log: audit,
    } as never, DB_OPTS as never)
    G.__Y10.mem = mem
    G.__Y10.connector = []; G.__Y10.apify = []
    return mem
  }
  const nowSec = () => Math.floor(Date.now() / 1000)
  const SELF = "We keep hearing different things about flood zones and insurance quotes near the river."
  const PERMALINK = "/r/Pensacola/comments/y10a/flood/"
  const child = (d: Row) => ({ data: { over_18: false, stickied: false, url: "https://www.reddit.com/r/Pensacola", created_utc: nowSec() - 2 * 86_400, subreddit: "Pensacola", author: "pace_homebuyer_77", ...d } })
  const listing = (deleted: boolean) => () => ({ ok: true, status: 200, data: { data: { children: [
    child(deleted
      ? { id: "y10a", title: "First-time buyers: what should we ask about flood insurance before making an offer in Pace?", selftext: "[deleted]", author: "[deleted]", removed_by_category: "deleted", ups: 412, num_comments: 96, permalink: PERMALINK }
      : { id: "y10a", title: "First-time buyers: what should we ask about flood insurance before making an offer in Pace?", selftext: SELF, ups: 412, num_comments: 96, permalink: PERMALINK }),
  ] } } })
  const runCron = async () => {
    const GET = fn(cron, "GET")
    if (!GET) return { r: undefined as Row | undefined, threw: `the Reddit topic cron did not load: ${cron.__err ?? "absent"}` }
    return drive(async () => withEnv({ CRON_SECRET: "y10-seam" }, async () => (await (GET(new Request("https://guard.invalid/api/cron/content-intel-reddit", { headers: { authorization: "Bearer y10-seam" } }) as never)) as Response).json() as Promise<Row>))
  }

  // ── N20 NEGATIVE · no agreement recorded → zero requests (with the workspace's communities chosen and the fixture ready to answer)
  {
    const mem = world([])
    G.__Y10.connectorReply = listing(false)
    const { r, threw } = await runCron()
    G.__Y10.connectorReply = null
    const asked = (G.__Y10.connector as Row[]).length
    check("G159-N20 NEGATIVE · NO platform Reddit agreement → the Reddit topic cron makes ZERO automated requests (counted seam = 0), stores nothing, and names the source that runs instead",
      !threw && asked === 0 && r?.requests === 0 && r?.held === true && rows(mem, "content_topic_bank").length === 0 && /Questions your own visitors and clients ask/.test(String(r?.runs_instead?.source ?? "")),
      { threw, asked, requests: r?.requests, held: r?.held, runs_instead: r?.runs_instead, stored: rows(mem, "content_topic_bank").length })
    check("G159-N20 · the refusal is said in plain English (no key, no code word) and names the agreement it waits for",
      /No Reddit data agreement is recorded/.test(String(r?.authorization?.reason ?? "")) && !/[a-z]+_[a-z_]+/.test(String(r?.authorization?.reason ?? "")), r?.authorization)
  }
  // ── a recorded but NOT co-signed agreement, one "co-signed" by its own recorder, and a revoked one: still zero
  for (const [label, audit, wantCode] of [
    ["recorded but never co-signed", licenseRows({ subreddits: ["pensacola"], cosign: "none" }), "not_cosigned"],
    ["co-signed by the SAME staff member who recorded it", licenseRows({ subreddits: ["pensacola"], cosign: "same" }), "not_cosigned"],
    ["co-signed and then REVOKED", licenseRows({ subreddits: ["pensacola"], cosign: "other", revoked: true }), "revoked"],
  ] as Array<[string, Row[], string]>) {
    world(audit)
    G.__Y10.connectorReply = listing(false)
    const { r, threw } = await runCron()
    G.__Y10.connectorReply = null
    check(`G159-N20 NEGATIVE · an agreement ${label} → ZERO requests (refused: ${wantCode.replace(/_/g, " ")})`,
      !threw && (G.__Y10.connector as Row[]).length === 0 && r?.authorization?.code === wantCode, { threw, asked: (G.__Y10.connector as Row[]).length, authorization: r?.authorization })
  }

  // ── N20 NEGATIVE · a subreddit MODERATOR's written permission alone (recorded by the tenant) never opens the post search
  const market = { city: "Pensacola", state: "FL" }
  const FIXED_NOW = new Date("2026-12-02T00:00:00.000Z")
  const modPermission = {
    id: "auth-y10-mod", sourceKey: "reddit_intent", scope: "https://www.reddit.com/r/pensacola", basis: "group_admin_written_permission", reference: "moderator's written permission (fixture)",
    visibility: "public_logged_out", visibilityCheckedAt: "2026-12-01T00:00:00.000Z", audienceLabel: "Pensacola", recordedBy: { userId: U_BROKER, seat: "broker_owner", via: "session" },
    recordedAt: "2026-12-01T00:00:00.000Z", revokedAt: null,
  }
  const platformLicense = {
    licenseId: "lic-y10-post-search", agreement: { kind: "commercial_data_agreement", reference: "Y10-FIXTURE-REDDIT-0002", counterparty: "Fixture counterparty", signedOn: "2026-11-01T00:00:00.000Z" },
    endpoints: ["subreddit_post_search"], purposes: ["lead_signal"], subreddits: ["pensacola"], rateLimitPerMinute: 10, retentionDays: 30, deletionPropagationHours: 24,
    aiUse: "model_input", effectiveAt: "2026-11-01T00:00:00.000Z", expiresAt: null,
    recordedBy: { userId: U_STAFF1, email: null, role: "providers" }, recordedAt: "2026-11-01T00:00:00.000Z",
    cosignedBy: { userId: U_STAFF2, email: null, role: "sentinel" }, cosignedAt: "2026-11-02T00:00:00.000Z", revokedAt: null, revokedBy: null, revokeReason: null,
  }
  const sourceReddit = fn(social, "sourceReddit")
  {
    world([])
    G.__Y10.apifyReply = () => ({ cost: 0.5, posts: [{ id: "p1", subreddit: "pensacola", author: "adult_mover", url: "https://www.reddit.com/r/pensacola/p1", title: "Looking to buy a house", selftext: "We are moving to Pensacola next spring and I'm looking to buy a 3 bedroom house." }] })
    const { r, threw } = sourceReddit ? await drive(() => sourceReddit(["pensacola"], ["buy"], market, { authorizations: [modPermission], now: FIXED_NOW, redditPlatform: { licenses: [], readError: null } })) : { r: undefined as Row | undefined, threw: "sourceReddit absent" }
    const calls = (G.__Y10.apify as Row[]).length
    check("G159-N20 NEGATIVE · a subreddit moderator's written permission ALONE (no platform agreement) → the post search is NEVER called; the refusal says the permission is supplementary",
      !threw && calls === 0 && (r as Row)?.called === false && ((r as Row)?.refused ?? []).some((x: Row) => /supplementary/i.test(String(x.reason))),
      { threw, calls, called: (r as Row)?.called, refused: (r as Row)?.refused })
    // POSITIVE CONTROL: the SAME door, the same permission, WITH the platform agreement → exactly one call (the counter counts).
    G.__Y10.apify = []
    const ok = sourceReddit ? await drive(() => sourceReddit(["pensacola"], ["buy"], market, { authorizations: [modPermission], now: FIXED_NOW, redditPlatform: { licenses: [platformLicense], readError: null } })) : { r: undefined as Row | undefined, threw: "absent" }
    const recs = (((ok.r as Row)?.records ?? []) as Row[])
    check("G159-N20 POSITIVE CONTROL · with the platform agreement the same door reaches the post search exactly once (the seam counts)",
      !ok.threw && (G.__Y10.apify as Row[]).length === 1 && (ok.r as Row)?.called === true, { threw: ok.threw, calls: (G.__Y10.apify as Row[]).length })
    check("G159-N20 · no handle → person: what the authorized read keeps carries NO author / username field at all",
      recs.length >= 1 && !recs.some((x) => /"(author\w*|username|user_?name)"\s*:/.test(JSON.stringify(x))) && !JSON.stringify(recs).includes("adult_mover"), recs.map((x) => x.rawPayload))
    G.__Y10.apifyReply = null
  }
  // ── no handle → person (the one resolver): a Reddit handle and a pasted Reddit profile link build NO profile; Instagram still does
  {
    const derive = fn(identity, "deriveSocialProfileUrl")
    const redditNone = derive ? [derive("reddit_intent", "eglin_bound"), derive("reddit_relocation", "u/eglin_bound"), derive("instagram_intent", "https://www.reddit.com/user/eglin_bound")].every((v: unknown) => v === null) : false
    check("G159-N20 NEGATIVE · no handle → identity: a Reddit handle (and a pasted Reddit profile link) resolves to NO profile URL — nothing to look a person up by",
      redditNone, derive ? { reddit: derive("reddit_intent", "eglin_bound"), link: derive("instagram_intent", "https://www.reddit.com/user/eglin_bound") } : "deriveSocialProfileUrl absent")
    check("G159-N20 POSITIVE CONTROL · the same resolver still builds a profile for an Instagram handle (the refusal is Reddit's, not a dead function)",
      !!derive && typeof derive("instagram_intent", "pace_homes") === "string")
  }

  // ── N20 POSITIVE · a recorded, co-signed agreement covering r/pensacola → the door reads it ONCE; the topic carries the agreement
  const LIC = id()
  const mem = world(licenseRows({ subreddits: ["pensacola"], cosign: "other", licenseId: LIC }))
  G.__Y10.connectorReply = listing(false)
  const first = await runCron()
  G.__Y10.connectorReply = null
  const asked = G.__Y10.connector as Row[]
  const topics = rows(mem, "content_topic_bank").filter((t) => t.raw_data?.intake?.source_kind === "reddit_thread")
  const miami = ((first.r?.results ?? []) as Row[]).find((x) => x.source_id === RS_MIAMI)
  check("G159-N20 POSITIVE · with the co-signed agreement the topic door reads the covered community exactly ONCE and files a reworded topic whose provenance names the agreement (license id + reference)",
    !first.threw && asked.length === 1 && /r\/pensacola\/top\.json$/i.test(String(asked[0]?.path)) && topics.length === 1 && JSON.stringify(topics[0]).includes(LIC) && JSON.stringify(topics[0]).includes(LICENSE_REF),
    { threw: first.threw, asked: asked.map((q) => q.path), topics: topics.length, raw: topics[0]?.raw_data ? Object.keys(topics[0].raw_data) : null })
  check("G159-N20 · the workspace chooses communities INSIDE the agreement: r/Miami (not covered) is held by name with no request",
    !!miami && /does not cover r\/miami/i.test(String(miami.not_covered ?? "")) && !asked.some((q) => /miami/i.test(String(q.path))), miami)
  const stored = JSON.stringify(rows(mem, "content_topic_bank"))
  check("G159-N20 · the stored topic keeps no author handle and none of the thread's own words; it expires no later than the agreement's retention (30 days)",
    topics.length === 1 && !stored.includes("pace_homebuyer_77") && !stored.includes(SELF) && Date.parse(String(topics[0].expires_at)) <= Date.now() + 30 * 86_400_000 + 60_000,
    { expires_at: topics[0]?.expires_at })
  check("G159-N20 · permitted access only: the one request is the public listing, no credential, no cookie, no login",
    asked.length === 1 && asked[0]?.auth?.style === "none" && !Object.keys(asked[0]?.headers ?? {}).some((h) => /^(authorization|cookie)$/i.test(h)), asked.map((q) => ({ auth: q.auth, headers: Object.keys(q.headers ?? {}) })))

  // ── DELETION · Reddit reports the thread deleted → the topic citing it is retired (provenance + the derived, reworded topic)
  G.__Y10.connector = []
  G.__Y10.connectorReply = listing(true)
  const second = await runCron()
  G.__Y10.connectorReply = null
  const after = rows(mem, "content_topic_bank").find((t) => t.id === topics[0]?.id)
  const r1 = ((second.r?.results ?? []) as Row[]).find((x) => x.source_id === RS)
  check("G159-N20 · DELETION PROPAGATES: a thread Reddit reports deleted is never stored again, and the topic derived from it is retired (status rejected) at the next run",
    !second.threw && !!after && after.status === "rejected" && (r1?.deleted_at_source ?? 0) >= 1 && rows(mem, "content_topic_bank").filter((t) => t.raw_data?.intake?.source_kind === "reddit_thread" && t.status !== "rejected").length === 0,
    { threw: second.threw, status: after?.status, result: r1 })
  const prop = fn(scraper, "propagateRedditDeletion")
  check("G159-N20 POSITIVE CONTROL · the deletion step refuses a link that is not a Reddit thread (it retires only what it was told about)",
    !!prop && (await quiet(() => prop(mem, { permalink: "https://example.test/not-reddit" }))).ok === false)

  // ── THE ALTERNATE PIPELINE is a source that already runs (no new producer), and the gate's alternate names it
  {
    const next = fn(themes, "nextLegalTopicSource")?.("reddit_public") as Row | null | undefined
    const ladder = ((themes.TOPIC_DISCOVERY_LADDER ?? []) as Row[])
    const reddit = ladder.find((x) => x.key === "reddit_public")
    const cronListed = !!next?.cron && raw("lib/kernel/cron-dispatch.ts").includes(`"${String(next.cron)}"`) && existsSync(join(ROOT, `app${String(next.cron)}/route.ts`))
    check("G159-N20 · the compliant alternate is ALREADY wired: Reddit's ladder row is held (not live), its next source is live, scheduled in cron-dispatch and its route exists",
      !!reddit && reddit.status !== "live" && next?.status === "live" && cronListed, { reddit: reddit?.status, next: next ? { key: next.key, status: next.status, cron: next.cron } : null })
    check("G159-N20 · the gate's refusal names THAT source (REDDIT_ALTERNATE_SOURCE begins with the live row's own label — the two never drift)",
      !!next && typeof scraper.REDDIT_ALTERNATE_SOURCE === "string" && String(scraper.REDDIT_ALTERNATE_SOURCE).startsWith(String(next.label)), { alt: scraper.REDDIT_ALTERNATE_SOURCE, label: next?.label })
    const heldRows = ladder.filter((x) => x.status !== "live")
    check("G159-N20 · every held source names a running alternate (others stay dormant, owner-held — never a new producer)",
      heldRows.length > 0 && heldRows.every((x) => (fn(themes, "nextLegalTopicSource")?.(x.key) as Row | null)?.status === "live"), heldRows.map((x) => [x.key, (fn(themes, "nextLegalTopicSource")?.(x.key) as Row | null)?.key]))
  }

  // ── SOURCE CENSUS (stripped source, strings blanked): every automated Reddit request site asks the platform gate first
  {
    const GATE = /\b(decideRedditAccess|redditPlatformGate|authorizeRedditCall|readRedditTopThreads)\s*\(/
    const ungated = (src: string): string[] => {
      const out: string[] = []
      const re = /(?<!function\s)\b(scrapeRedditPosts|redditListingCall)\s*\(/g
      let m: RegExpExecArray | null
      while ((m = re.exec(src))) {
        const before = src.slice(0, m.index)
        if (/\b(async\s+)?function\s+$/.test(before)) continue
        if (!GATE.test(before)) out.push(m[1])
      }
      return out
    }
    const files: string[] = []
    const walk = (dir: string) => {
      const abs = join(ROOT, dir)
      if (!existsSync(abs)) return
      for (const e of readdirSync(abs, { withFileTypes: true })) {
        const rel = `${dir}/${e.name}`
        if (e.isDirectory()) { if (e.name !== "node_modules" && !e.name.startsWith(".")) walk(rel) }
        else if (/\.(ts|tsx)$/.test(e.name)) files.push(rel)
      }
    }
    walk("lib"); walk("app")
    const sites: Array<{ file: string; ungated: string[] }> = []
    for (const f of files) {
      const t = raw(f)
      if (!/scrapeRedditPosts|redditListingCall/.test(t)) continue
      const c = blankStrings(stripComments(t))
      if (!/\b(scrapeRedditPosts|redditListingCall)\s*\(/.test(c)) continue
      sites.push({ file: f, ungated: ungated(c) })
    }
    const callers = sites.filter((s) => !/lib\/external\/apify-client\.ts$/.test(s.file))
    check(`G159-N20 · CENSUS: every automated Reddit request site (${callers.length} files under lib/ and app/) asks the platform gate before its request`,
      callers.length >= 4 && callers.every((s) => s.ungated.length === 0), sites)
    check("G159-N20 CENSUS POSITIVE CONTROL · the finder flags a planted ungated post search and passes a gated one",
      ungated("const r = await scrapeRedditPosts({ subreddits })").length === 1 && ungated("const d = decideRedditAccess(s, q); if (!d.allowed) return; const r = await scrapeRedditPosts({})").length === 0)
  }
}

// ══ N21 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function n21() {
  section("G159-N21 — CTV: a ZIP housing spot is refused and kept; a city/region version is forked, re-checked, approved on its own, then broadcast")
  const actions = await load("app/actions/ctv-ads.ts")
  const ctv = await load("lib/ads/ctv-campaign.ts")
  const revisionOf = fn(ctv, "ctvCampaignRevision")
  const ORIG = id(), V1 = id()
  const MASTER = "https://cdn.fixture.test/tv-master.mp4"
  const origConfig = { play: "just_listed", zips: ["32571", "32583"], dmas: [], cities: [], video_project_id: V1, creative_video_url: MASTER, creative_source: "tv_master", tv_spot_spec_version: "fixture-1", version: 1 }
  const origRow = { id: ORIG, brokerage_id: B, agent_user_id: U_AGENT, team_id: null, visibility_scope: "agent", created_by: U_AGENT, campaign_name: "Spring listing spot", platform: "vibe_ctv", objective: "awareness", status: "draft", daily_budget: 25, lifetime_budget: null, start_date: null, end_date: null, marketing_campaign_id: null, targeting_config: origConfig }
  const mem = memSupabase({
    brokerages: [{ id: B, logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, name: "Harbor Fixture Realty", email: "office@harbor-fixture.test" /* FIXTURE MOVED (wave 160 F7): the sender domain is on the tenant's record */, status: "active", plan_tier: null }],
    users: people(), agents: roster(),
    teams: [], team_members: [], locations: [], user_role_assignments: [], organization_members: [], brokerage_settings: [],
    ai_video_projects: [{ id: V1, brokerage_id: B, title: "Spring listing", status: "completed", video_url: "https://cdn.fixture.test/social.mp4", duration_seconds: 30, format: "16:9", listing_id: null,
      video_type: "just_listed", audience_type: "customer_facing", usage_intent: "public_marketing", contact_id: null, learning_module_id: null, approval_status: "approved", compliance_status: "passed",
      video_metadata: { tv_spot: { url: MASTER, ready: true, checks: [], spec_version: "fixture-1", warnings: [] } } }],
    ad_campaigns: [clone(origRow)],
    // A STALE approval of the ORIGINAL spot (its own revision) — a corrected version must never ride it.
    approval_items: [{ id: id(), brokerage_id: B, agent_id: null, item_type: "ctv_campaign_version", item_id: ORIG, status: "approved", submitted_at: "2026-11-01T00:00:00.000Z", reviewed_at: "2026-11-01T00:00:00.000Z", reviewed_by: U_BROKER,
      review_notes: JSON.stringify({ revision: revisionOf ? revisionOf(origRow) : "stale" }) }],
    agent_action_ledger: [],
  } as never, DB_OPTS as never)
  G.__Y10.mem = mem; G.__Y10.vibe = []; G.__Y10.events = []
  const row = (cid: string) => rows(mem, "ad_campaigns").find((r) => r.id === cid)
  const kept = () => { const o = row(ORIG); return !!o && o.status === "draft" && JSON.stringify(o.targeting_config) === JSON.stringify(origConfig) && o.daily_budget === 25 }
  const dispatch = fn(actions, "dispatchCtvCampaignAction"), markLaunched = fn(actions, "markCtvCampaignLaunchedAction")
  const forkAction = fn(actions, "forkCtvCampaignAction"), approveAction = fn(actions, "approveCtvCampaignVersionAction")
  const absent = { r: undefined as Row | undefined, threw: "the door is absent in this tree" }

  // ── STAGE: a ZIP is refused before any write (the stage door)
  {
    const stage = fn(ctv, "stageCtvCampaign")
    const before = rows(mem, "ad_campaigns").length
    const s = stage ? await drive(() => stage({ brokerageId: B, agentUserId: U_AGENT, videoProjectId: V1, dailyBudgetCents: 2500, targeting: { zips: ["32571"], cities: ["Pace"] } })) : absent
    check("G159-N21 · STAGE: a housing TV spot targeting a ZIP is refused before any row is written",
      (s.r as Row)?.success === false && /zip/i.test(String((s.r as Row)?.error)) && rows(mem, "ad_campaigns").length === before, s)
  }

  // ── N21 NEGATIVE · the legacy ZIP draft refuses at dispatch (the provider door AND the human mark-launched door); nothing stripped
  as(U_AGENT)
  const d0 = dispatch ? await drive(() => dispatch(ORIG)) : absent
  const m0 = markLaunched ? await drive(() => markLaunched(ORIG)) : absent
  check("G159-N21 NEGATIVE · the original LEGACY ZIP draft refuses at dispatch: the provider door AND the human 'mark launched' door refuse it, ZERO provider calls, and it is kept exactly as it was (its ZIPs intact — no silent stripping)",
    (d0.r as Row)?.dispatched === false && /zip/i.test(String((d0.r as Row)?.reason)) && (m0.r as Row)?.success === false && (G.__Y10.vibe as Row[]).length === 0 && kept(),
    { dispatch: d0, mark: m0, vibe: (G.__Y10.vibe as Row[]).length, orig: row(ORIG) && { status: row(ORIG)!.status, zips: row(ORIG)!.targeting_config?.zips } })
  check("G159-N21 · the refusal tells the person what to do in plain English (make a city or region version and approve it)",
    /city or region version/i.test(String((d0.r as Row)?.reason)) && /city or region version/i.test(String((m0.r as Row)?.error)), { dispatch: (d0.r as Row)?.reason, mark: (m0.r as Row)?.error })

  // ── never silent stripping: a correction that still carries a ZIP is REFUSED, not quietly dropped
  {
    const forkLib = fn(ctv, "forkCtvCampaignToCompliantGeography")
    const before = rows(mem, "ad_campaigns").length
    const z = forkLib ? await drive(() => forkLib({ campaignId: ORIG, brokerageId: B, actorUserId: U_AGENT, targeting: { cities: ["Pace"], zips: ["32571"] } })) : absent
    check("G159-N21 · never silent stripping: a new version asked WITH a ZIP is refused (not dropped) and nothing is written",
      (z.r as Row)?.ok === false && /zip/i.test(String((z.r as Row)?.reason)) && rows(mem, "ad_campaigns").length === before, z)
  }

  // ── FORK: duplicate → a compliant city/region draft → the housing rule re-run; the original untouched
  const f = forkAction ? await drive(() => forkAction({ campaignId: ORIG, dmas: ["Mobile-Pensacola-Fort Walton Beach"], cities: ["Pace", "Milton"] })) : absent
  const F = String((f.r as Row)?.campaignId ?? "")
  const fork = row(F)
  check("G159-N21 POSITIVE (1/3) · FORK: a NEW draft carries the region and cities, no ZIP, the housing rule's passed check, a link to the original and version 2 — and the original is kept as it was",
    (f.r as Row)?.success === true && !!fork && fork.status === "draft" && JSON.stringify(fork.targeting_config?.zips) === "[]" && (fork.targeting_config?.cities ?? []).join() === "Pace,Milton"
      && fork.targeting_config?.forked_from_campaign_id === ORIG && fork.targeting_config?.fork?.rule_check?.passed === true && fork.targeting_config?.version === 2 && kept(),
    { r: f.r, threw: f.threw, fork: fork?.targeting_config })

  // ── N21 NEGATIVE · NO inherited approval: the original's approval does not carry; nobody approved this version → refused
  const d1 = F && dispatch ? await drive(() => dispatch(F)) : absent
  const m1 = F && markLaunched ? await drive(() => markLaunched(F)) : absent
  check("G159-N21 NEGATIVE · NO INHERITED APPROVAL: the corrected version, with the original's approval on file and none of its own, is refused at the provider door and the mark-launched door — zero provider calls",
    (d1.r as Row)?.dispatched === false && /not been approved/i.test(String((d1.r as Row)?.reason)) && (m1.r as Row)?.success === false && (G.__Y10.vibe as Row[]).length === 0 && row(F)?.status === "draft",
    { dispatch: d1, mark: m1, vibe: (G.__Y10.vibe as Row[]).length })

  // ── who may approve: another agent (not the owner, not the roster) is refused
  as(U_OTHER)
  const a0 = F && approveAction ? await drive(() => approveAction(F)) : absent
  check("G159-N21 · a person who may not approve this spot (another agent) is refused, and nothing is recorded",
    (a0.r as Row)?.success === false && !rows(mem, "approval_items").some((x) => x.item_id === F), a0)

  // ── the authorized approval of THIS revision; then an edit after approval re-opens it
  as(U_BROKER)
  const a1 = F && approveAction ? await drive(() => approveAction(F)) : absent
  const appr1 = rows(mem, "approval_items").find((x) => x.item_id === F && x.status === "approved")
  check("G159-N21 POSITIVE (2/3) · NEW AUTHORIZED APPROVAL: the brokerage's approver approves THIS version; the record names the person and the revision approved",
    (a1.r as Row)?.success === true && !!appr1 && appr1.reviewed_by === U_BROKER && !!revisionOf && JSON.parse(String(appr1.review_notes ?? "{}")).revision === revisionOf(row(F)), { r: a1.r, appr1 })
  if (row(F)) row(F)!.daily_budget = 40 // an edit after approval (spend) — by any writer
  const d2 = F && dispatch ? await drive(() => dispatch(F)) : absent
  check("G159-N21 NEGATIVE · NO STALE APPROVAL: the version edited after its approval (its budget) is refused — the change needs a new decision; zero provider calls",
    (d2.r as Row)?.dispatched === false && /changed after it was approved/i.test(String((d2.r as Row)?.reason)) && (G.__Y10.vibe as Row[]).length === 0, d2)

  // ── re-approved at the new revision → broadcast once
  const a2 = F && approveAction ? await drive(() => approveAction(F)) : absent
  as(U_AGENT)
  const d3 = F && dispatch ? await drive(() => dispatch(F)) : absent
  const sentToProvider = (G.__Y10.vibe as Row[])
  check("G159-N21 POSITIVE (3/3) · BROADCAST: re-approved at its new revision, the corrected version is dispatched exactly ONCE (SIMULATED provider), with no ZIP on what was sent, and flips to live with the provider's id",
    (a2.r as Row)?.success === true && (d3.r as Row)?.dispatched === true && sentToProvider.length === 1 && sentToProvider[0].id === F && JSON.stringify(sentToProvider[0].targeting?.zips ?? []) === "[]"
      && row(F)?.status === "live" && String(row(F)?.targeting_config?.external_campaign_id ?? "").startsWith("vibe-sim-") && (G.__Y10.events as Row[]).some((e) => e.event === "ad_campaign_launched" && e.entityId === F),
    { a2: a2.r, d3, vibe: sentToProvider, status: row(F)?.status })
  check("G159-N21 · the OLD version is kept: the original is still the same draft with its ZIPs, and was never sent",
    kept() && !sentToProvider.some((x) => x.id === ORIG), row(ORIG))

  // ── the schedule door and the lane UI (stripped source; driven elsewhere — ads-manager-simulator)
  {
    const asks = (src: string) => /\bproposeAdLaunches\b[\s\S]*\bctvLaunchPolicyCheck\s*\(/.test(src)
    check("G159-N21 · SCHEDULE: the Ads Manager's launch proposal asks the same launch policy before it proposes a TV launch (stripped source)",
      asks(code("lib/ads/ad-manager.ts")))
    check("G159-N21 POSITIVE CONTROL · the finder sees a planted policy call and misses its absence", asks("function proposeAdLaunches(){ const p = await ctvLaunchPolicyCheck({}) }") && !asks("function proposeAdLaunches(){ return [] }"))
    const lane = code("app/dashboard/campaigns/ads/ctv-lane.tsx")
    check("G159-N21 · the TV lane offers the fork and the version approval (the doors a person uses)", /\bforkCtvCampaignAction\s*\(/.test(lane) && /\bapproveCtvCampaignVersionAction\s*\(/.test(lane))
  }
}

// ══ N22 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function n22() {
  section("G159-N22 — a scheduler is not an approver: held without a recorded authority; a standing policy releases only its exact class")
  const sender = await load("lib/marketing/email-campaign-sender.ts")
  const ec = await load("app/actions/email-campaigns.ts")
  const runScheduled = fn(sender, "runScheduledEmailCampaigns")
  const revisionOf = fn(sender, "emailCampaignRevision")
  check("G159-N22 · the doors load: the campaign sender and the campaign actions (approve, record / revoke a standing policy)",
    !!runScheduled && !!fn(ec, "updateEmailCampaign") && !!fn(ec, "recordStandingEmailAutomationPolicy") && !!fn(ec, "revokeStandingEmailAutomationPolicy"),
    { sender: sender.__err ?? null, actions: ec.__err ?? null, record: !!fn(ec, "recordStandingEmailAutomationPolicy") })
  const SEG = id(), SEG2 = id(), SEG_BIG = id(), TPL = id()
  const TEMPLATE_BODY = "<p>Here is this month's market report for your neighborhood: prices, days on market and new listings.</p>"
  const PAST = "2026-11-30T12:00:00.000Z"
  const C = Array.from({ length: 10 }, () => id())
  const mail = (cid: string) => `reader-${cid.slice(0, 8)}@example.test`
  const contact = (cid: string): Row => ({ id: cid, contact_id: id(), brokerage_id: B, first_name: "Pat", last_name: "Reader", email: mail(cid), phone: null, tcpa_consent: true, dnc_status: false, state: "FL",
    email_opt_out: false, email_unsubscribed: false, sms_opt_out: false, opt_out_channels: [], status: "active", unsubscribe_token: id() })
  const member = (seg: string, cid: string): Row => ({ id: id(), segment_id: seg, brokerage_id: B, contact_id: cid, removed_at: null })
  const campaign = (o: Row): Row => ({ id: id(), brokerage_id: B, agent_id: null, created_by: U_AGENT, campaign_name: "Monthly report", subject_line: "Your December market report", preview_text: null, content: null, template_id: null,
    status: "scheduled", send_date: PAST, approval_status: null, audience_segment_id: SEG, audience_filter: null, campaign_format: "one_off", updated_at: "2026-11-29T00:00:00.000Z", ...o })
  const world = (campaigns: Row[], ledger: Row[] = []): MemClient => {
    const mem = memSupabase({
      brokerages: [{ id: B, logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, name: "Harbor Fixture Realty", email: "office@harbor-fixture.test" /* FIXTURE MOVED (wave 160 F7): the sender domain is on the tenant's record */, dba: null, address: "100 Harbor Blvd", address_line2: "Suite 2", city: "Destin", state: "FL", zip: "32541", license_number: "CQ1001234", license_state: "fl", status: "active", plan_tier: null }],
      users: people(), agents: roster(),
      teams: [], team_members: [], locations: [], brokerage_brand_settings: [], user_role_assignments: [], organization_members: [], brokerage_settings: [],
      platform_credentials: [{ id: id(), brokerage_id: B, platform: "sendgrid", is_active: true, config: { from_email: "news@harbor-fixture.test", from_name: "Harbor Fixture Realty" } }],
      // FIXTURE MOVED (legal r4 P1): the company's legal name is its LEGAL RECORD (platform_settings.legal_record), never the brand kit.
      platform_settings: [{ id: id(), product_brand: { name: "VIP Agents", postalAddress: "500 Platform Way, Austin, TX 78701" }, legal_record: { legalEntityName: "Platform Fixture, Inc." } }],
      subscriptions: [{ id: id(), brokerage_id: B, status: "active", trial_end: null, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" }],
      contacts: C.map(contact),
      // C[2] unsubscribed: consent and suppression are checked per recipient at the send, whatever authorized it.
      contact_suppression_list: [{ id: id(), brokerage_id: B, contact_id: C[2], email: mail(C[2]), channel: "email", reason: "unsubscribed" }],
      platform_suppression_list: [], contact_consent_events: [], leads: [],
      contact_segments: [member(SEG, C[0]), member(SEG, C[1]), member(SEG, C[2]), member(SEG2, C[3]), ...C.slice(4, 9).map((c) => member(SEG_BIG, c))],
      email_templates: [{ id: TPL, brokerage_id: B, name: "Monthly market report", body: TEMPLATE_BODY }],
      email_campaigns: campaigns, email_sends: [], newsletter_subscribers: [], newsletter_sends: [], notifications: [], tasks: [], agent_action_ledger: ledger,
      superadmin_audit_log: [],
    } as never, DB_OPTS as never)
    G.__Y10.mem = mem; G.__Y10.sent = []
    return mem
  }
  const absent = { r: undefined as Row | undefined, threw: "absent in this tree" }
  const cron = (mem: MemClient) => runScheduled ? drive(() => runScheduled(mem, { now: new Date() })) : Promise.resolve(absent)
  const sentTo = () => (G.__Y10.sent as Row[]).map((s) => String(s.to))
  const camp = (mem: MemClient, cid: string) => rows(mem, "email_campaigns").find((r) => r.id === cid)
  const ledgerOf = (mem: MemClient, cid: string, action: string) => rows(mem, "agent_action_ledger").filter((r) => r.subject_id === cid && r.action === action)
  /** Any row of any table where the executor (the cron) or a model stands in an APPROVER's place. */
  const executorAsApprover = (mem: MemClient): string[] => {
    const hits: string[] = []
    const walk = (v: unknown, path: string) => {
      if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`))
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v as Row)) {
        if (/approv|review|signed_by|signer|actor_user_id|consent/i.test(k) && typeof x === "string" && /cron|scheduler|executor|system/i.test(x)) hits.push(`${path}.${k}=${x}`)
        walk(x, `${path}.${k}`)
      }
    }
    for (const [t, list] of Object.entries(mem.tables as Record<string, Row[]>)) walk(list, t)
    return hits
  }
  check("G159-N22 POSITIVE CONTROL · the approver-slot finder flags a planted cron approver and passes the executor in its own slot",
    executorAsApprover({ tables: { x: [{ approved_by: EXECUTOR }] } } as never).length === 1 && executorAsApprover({ tables: { x: [{ system_source: EXECUTOR, detail: { executor: EXECUTOR, executor_role: "executor_only" } }] } } as never).length === 0)

  // ── N22 NEGATIVE · no recorded permission (and a "system" approval, and an approval of an earlier revision) → held, nothing sent
  {
    const U = campaign({ agent_id: AG, content: "<p>Inventory in Pace rose this month — here is what it means for you.</p>" })
    const S = campaign({ content: "<p>Three things to check before you list this winter.</p>", approval_status: "approved" })
    const E = campaign({ content: "<p>Mortgage rates eased this month; here is a plain-English recap.</p>" })
    const ledger: Row[] = [
      // the person who merely SCHEDULED U (the old fallback named them the approver)
      { id: id(), brokerage_id: B, action: "email.campaign.schedule", actor_type: "user", actor_user_id: U_AGENT, subject_type: "email_campaign", subject_id: U.id, status: "executed", detail: {}, created_at: "2026-11-29T01:00:00.000Z", idempotency_key: id() },
      // a "system" approval of S at its current revision — a scheduler / job / model never approves
      { id: id(), brokerage_id: B, action: "email.campaign.update", actor_type: "system", actor_user_id: null, subject_type: "email_campaign", subject_id: S.id, status: "executed", detail: { approval_decision: "approved", revision: revisionOf ? revisionOf(S) : null }, created_at: "2026-11-29T02:00:00.000Z", idempotency_key: id() },
    ]
    const mem = world([U, S, E], ledger)
    // E is approved by a PERSON through the real door — then its recipients change (a new segment) after the approval.
    as(U_BROKER)
    const appr = fn(ec, "updateEmailCampaign") ? await drive(() => ec.updateEmailCampaign(E.id, "", { approvalStatus: "approved", reason: "reviewed the copy" })) : absent
    const eRow = camp(mem, E.id)
    if (eRow) eRow.audience_segment_id = SEG2
    const r = await cron(mem)
    const notes = rows(mem, "notifications").filter((n) => n.entity_id === U.id)
    const task = rows(mem, "tasks").find((t) => (t.tags ?? []).includes(`email_campaign:${U.id}`))
    const holds = [U, S, E].map((c) => ledgerOf(mem, c.id, "email.campaign.scheduled_hold")[0])
    const allHeld = [U, S, E].every((c) => camp(mem, c.id)?.status === "paused" && camp(mem, c.id)?.approval_status === "pending")
    check("G159-N22 NEGATIVE · NO RECORDED PERMISSION: the cron cannot masquerade as the approver — the unapproved campaign is HELD (paused, approval pending), ZERO messages go to the provider, the approvers are notified and the campaign's agent gets a task",
      !r.threw && sentTo().length === 0 && (r.r as Row)?.campaignsSent === 0 && (r.r as Row)?.campaignsHeld === 3 && allHeld
        && notes.some((n) => n.user_id === U_BROKER && n.type === "scheduled_campaign_held") && !!task && task.assigned_to_agent_id === AG && task.status === "pending",
      { threw: r.threw, summary: r.r, sent: sentTo().length, statuses: [U, S, E].map((c) => [camp(mem, c.id)?.status, camp(mem, c.id)?.approval_status]), notes: notes.length, task: task && { to: task.assigned_to_agent_id, tags: task.tags } })
    check("G159-N22 · the hold is on the ledger with the cron as EXECUTOR ONLY (actor system, no person, systemSource = the cron, decision HELD_UNAPPROVED) and every reason in words",
      holds.every((h) => !!h && h.actor_type === "system" && !h.actor_user_id && h.system_source === EXECUTOR && h.detail?.executor_role === "executor_only" && h.detail?.decision === "HELD_UNAPPROVED")
        && /no person has approved/.test(JSON.stringify(holds[0]?.detail?.reasons)),
      holds.map((h) => h && { actor: h.actor_type, who: h.actor_user_id, src: h.system_source, decision: h.detail?.decision, reasons: h.detail?.reasons }))
    check("G159-N22 NEGATIVE · a 'system' approval names no person and releases nothing; the person who merely SCHEDULED it is not its approver",
      /names no person/.test(JSON.stringify(holds[1]?.detail?.reasons)) && ledgerOf(mem, U.id, "email.campaign.scheduled_send").length === 0, { s: holds[1]?.detail?.reasons })
    check("G159-N22 NEGATIVE · CHANGED RECIPIENTS → A NEW DECISION: a person's approval of an earlier revision (the audience changed after it) releases nothing",
      (appr.r as Row)?.success === true && /changed after it was approved/.test(JSON.stringify(holds[2]?.detail?.reasons)) && !sentTo().includes(mail(C[3])), { appr: appr.r ?? appr.threw, reasons: holds[2]?.detail?.reasons })
    check("G159-N22 · no row anywhere names the cron, a scheduler or a system job in an approver's place", executorAsApprover(mem).length === 0, executorAsApprover(mem))
    const notesBefore = rows(mem, "notifications").length, tasksBefore = rows(mem, "tasks").length
    const again = await cron(mem)
    check("G159-N22 · a held campaign is not re-judged every tick (it left the schedule): the next run sends nothing and raises no second notice or task",
      !again.threw && sentTo().length === 0 && rows(mem, "notifications").length === notesBefore && rows(mem, "tasks").length === tasksBefore, { summary: again.r })
  }

  // ── N22 POSITIVE · a PERSON's approval of the CURRENT revision → the scheduled send goes, citing the approver and the revision
  {
    const H = campaign({ content: "<p>Inventory in Pace rose this month — here is what it means for you.</p>" })
    const mem = world([H])
    as(U_BROKER)
    const appr = fn(ec, "updateEmailCampaign") ? await drive(() => ec.updateEmailCampaign(H.id, "", { approvalStatus: "approved", reason: "approved" })) : absent
    const r = await cron(mem)
    const send = ledgerOf(mem, H.id, "email.campaign.scheduled_send")[0]
    check("G159-N22 POSITIVE · a person's approval of THIS revision: the scheduled send goes to its eligible recipients only (the unsubscribed reader is not mailed) and cites the approver and the revision, the cron as executor only",
      (appr.r as Row)?.success === true && !r.threw && (r.r as Row)?.campaignsSent === 1 && sentTo().sort().join() === [mail(C[0]), mail(C[1])].sort().join()
        && !!send && send.actor_type === "system" && !send.actor_user_id && send.system_source === EXECUTOR && send.detail?.executor_role === "executor_only"
        && send.detail?.authorized_by?.basis === "human_approval" && send.detail?.authorized_by?.approver_user_id === U_BROKER && !!revisionOf && send.detail?.revision === revisionOf(H),
      { appr: appr.r ?? appr.threw, threw: r.threw, summary: r.r, sent: sentTo(), send: send && { actor: send.actor_type, src: send.system_source, detail: send.detail } })
    check("G159-N22 · the approver on every record of that send is the person, never the cron", executorAsApprover(mem).length === 0, executorAsApprover(mem))
  }

  // ── N22 POSITIVE · a STANDING automation policy releases ONLY its exact class (template, segment, sender, ceiling); siblings held
  {
    const P = campaign({ template_id: TPL })
    const FREE = campaign({ template_id: TPL, content: "<p>Our team is the best in town — call us today!</p>" })
    const BIG = campaign({ template_id: TPL, audience_segment_id: SEG_BIG })
    const AGENT = campaign({ template_id: TPL, agent_id: AG })
    const mem = world([P, FREE, BIG, AGENT])
    const record = fn(ec, "recordStandingEmailAutomationPolicy"), revoke = fn(ec, "revokeStandingEmailAutomationPolicy")
    const window = { effectiveFrom: new Date(Date.now() - 86_400_000).toISOString(), expiresAt: new Date(Date.now() + 90 * 86_400_000).toISOString() }
    const cls = { purposes: ["one_off"], segmentIds: [SEG, SEG_BIG], templateIds: [TPL], senders: ["brokerage"], maxRecipients: 3, ...window }
    as(U_AGENT)
    const byAgent = record ? await drive(() => record(cls)) : absent
    check("G159-N22 · a standing policy is SIGNED by a brokerage approver seat: an agent's attempt is refused and nothing is stored",
      (byAgent.r as Row)?.success === false && rows(mem, "brokerage_settings").length === 0, byAgent)
    as(U_BROKER)
    const rec = record ? await drive(() => record(cls)) : absent
    const policyId = String((rec.r as Row)?.policyId ?? ""), digest = String((rec.r as Row)?.digest ?? "")
    const receipt = rows(mem, "agent_action_ledger").find((x) => x.action === "marketing.standing_automation.record")
    check("G159-N22 · the policy is recorded with a SHA-256 digest, its class bounds and the fixed consent rule, and receipted on the ledger under the signer's session",
      (rec.r as Row)?.success === true && /^sha256:[0-9a-f]{64}$/.test(digest) && !!receipt && receipt.actor_user_id === U_BROKER && receipt.detail?.policy_id === policyId && receipt.detail?.digest === digest,
      { rec: rec.r ?? rec.threw, receipt: receipt && { who: receipt.actor_user_id, detail: receipt.detail } })
    const r = await cron(mem)
    const send = ledgerOf(mem, P.id, "email.campaign.scheduled_send")[0]
    const heldReasons = (c: Row) => JSON.stringify(ledgerOf(mem, c.id, "email.campaign.scheduled_hold")[0]?.detail?.reasons ?? null)
    check("G159-N22 POSITIVE · UNDER A VALID STANDING POLICY the scheduled send delivers ONLY the eligible artifact + recipients + channel + ceiling: the template campaign to its segment (the unsubscribed reader excluded), citing the policy id, its digest, the signer and the revision — the cron as executor only",
      !r.threw && sentTo().sort().join() === [mail(C[0]), mail(C[1])].sort().join() && camp(mem, P.id)?.status === "sent"
        && !!send && send.actor_type === "system" && !send.actor_user_id && send.system_source === EXECUTOR && send.detail?.executor_role === "executor_only"
        && send.detail?.authorized_by?.basis === "standing_policy" && send.detail?.authorized_by?.policy_id === policyId && send.detail?.authorized_by?.policy_digest === digest
        && send.detail?.authorized_by?.signed_by === U_BROKER && !!revisionOf && send.detail?.revision === revisionOf({ ...P, template_body: TEMPLATE_BODY }),
      // Wave 159 round Y review (B2): a template campaign's revision now includes the template BODY, so the expected value is
      // computed with the body the sender reads from email_templates (it was revisionOf(P), which had no body to count).
      { threw: r.threw, summary: r.r, sent: sentTo(), send: send && send.detail })
    check("G159-N22 NEGATIVE · outside the class nothing goes: free-written copy, an audience above the ceiling and an uncovered sender are each HELD with the reason, and none of their recipients is mailed",
      [FREE, BIG, AGENT].every((c) => camp(mem, c.id)?.status === "paused" && camp(mem, c.id)?.approval_status === "pending")
        && /free-written copy/.test(heldReasons(FREE)) && /ceiling/.test(heldReasons(BIG)) && /does not cover this sender/.test(heldReasons(AGENT))
        && !C.slice(4, 9).some((c) => sentTo().includes(mail(c))) && (G.__Y10.sent as Row[]).length === 2,
      { free: heldReasons(FREE), big: heldReasons(BIG), agent: heldReasons(AGENT), sent: sentTo().length })
    // REVOCATION ends it: the same class, scheduled after the revocation, is held.
    const rv = revoke && policyId ? await drive(() => revoke(policyId, "no longer wanted")) : absent
    const LATER = campaign({ template_id: TPL })
    rows(mem, "email_campaigns").push(LATER)
    const r2 = await cron(mem)
    check("G159-N22 · a REVOKED policy authorizes nothing: the same class scheduled after revocation is held ('it was revoked') and nothing more is sent",
      (rv.r as Row)?.success === true && !r2.threw && camp(mem, LATER.id)?.status === "paused" && /revoked/.test(heldReasons(LATER)) && (G.__Y10.sent as Row[]).length === 2,
      { rv: rv.r ?? rv.threw, status: camp(mem, LATER.id)?.status, reasons: heldReasons(LATER) })
    check("G159-N22 · no row anywhere names the cron in an approver's or signer's place", executorAsApprover(mem).length === 0, executorAsApprover(mem))
  }

  // ── WIRING (stripped source): every send-now call names a person (sentBy) or the executor; the cron passes no approver
  {
    /** The argument text of every CALL of the sender (balanced parentheses; the declaration itself is skipped). */
    const unnamed = (src: string): string[] => {
      const out: string[] = []
      const re = /\bsendCampaignNow\s*\(/g
      let m: RegExpExecArray | null
      while ((m = re.exec(src))) {
        if (/\bfunction\s+$/.test(src.slice(Math.max(0, m.index - 20), m.index))) continue
        let depth = 1, i = m.index + m[0].length
        while (i < src.length && depth > 0) { if (src[i] === "(") depth++; else if (src[i] === ")") depth--; i++ }
        const args = src.slice(m.index + m[0].length, i - 1)
        if (!/\b(sentBy|executor)\s*:/.test(args)) out.push(`sendCampaignNow(${args})`)
      }
      return out
    }
    const sites = ["app/actions/email-campaigns.ts", "lib/marketing/email-campaign-sender.ts"].map((f) => ({ f, calls: (code(f).match(/\bsendCampaignNow\s*\(/g) ?? []).length, bad: unnamed(code(f)) }))
    check("G159-N22 · WIRING: every production call of the campaign sender names who releases it (a person) or the executor (the cron) — none is anonymous",
      sites.reduce((n, s) => n + s.calls, 0) >= 4 && sites.every((s) => s.bad.length === 0) && /\bexecutor\s*:\s*SCHEDULED_SEND_EXECUTOR\b/.test(code("lib/marketing/email-campaign-sender.ts")), sites)
    check("G159-N22 WIRING POSITIVE CONTROL · the finder flags a planted anonymous call and passes a named one",
      unnamed("await sendCampaignNow(createServiceClient(), id)").length === 1 && unnamed("await sendCampaignNow(createServiceClient(), id, { sentBy: me })").length === 0
        && unnamed("export async function sendCampaignNow(svc, campaignId, opts) {}").length === 0)
  }
}

const BLIND_SPOTS = `BLIND SPOTS
  · SIMULATED providers: the Reddit listing request, the Apify post search, the Vibe TV dispatch and the e-mail provider are COUNTERS —
    nothing leaves the process; a live provider's own refusal is not exercised. fetch throws for the whole run.
  · N20: the topic cron reads the wall clock (no injectable now) — its fixture thread is dated relative to it and the agreement's dates
    are fixed in the past. The rate limit is per process (an in-memory window): two serverless instances each hold their own.
  · N20: the lead / recruiting / prospect sourcers' post search is DRIVEN through sourceReddit only; recruit-sourcer and prospect-sourcer
    are covered by the stripped-source CENSUS (every request site asks the gate first), not driven here.
  · N20: the license RECORDING doors (app/actions/scrape-social-media.ts — platform staff record / co-sign / revoke) are not driven here;
    the record is seeded as the two superadmin_audit_log rows those doors write.
  · N21: groundtruth / stackadapt dispatch rides the same ensureCtvBroadcastReady gate through the connector registry — driven here for
    vibe_ctv only. A spot that is not a fork keeps its existing gates (topic approval, ready master); its own staging approval is not
    re-read at dispatch by this lane. The 'edit after approval' is a direct write (any writer), not a specific edit door.
  · N21 SCHEDULE: the Ads Manager proposal's policy call is checked in stripped source here; it is driven by ads-manager-simulator.
  · N22: the cron ROUTE (app/api/cron/send-email-campaigns) is not driven — its one call, runScheduledEmailCampaigns, is. A held campaign
    must be approved and scheduled again by a person (it never re-enters the schedule on its own).
  · N22: the standing policy is enforced on the scheduled-send door only; the manual send doors are a person's act (sentBy) and are
    governed by the 159A3 / 159F5 rules. campaign-publisher / marketing-campaign-scheduler launch marketing_campaigns drafts and send
    nothing — not covered by this gate.`

main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_Y10_FAIL\n${BLIND_SPOTS}`); process.exit(1) })
