#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
/**
 * scripts/wave159-yrb-guard.ts - wave 159, round Y REVIEW REPAIR, lane RB (consent / voice / marketing / Reddit).
 *
 *   B1 a PRE-LEDGER twin face does not survive its owner's withdrawal (resolveLikenessOwnership reads the twin's voice consent;
 *      a face-only pre-ledger twin is told honestly nothing is recorded to withdraw - owner item OI-Y8-1)
 *   B2 the email campaign revision includes the template BODY the campaign sends (an edited template is held, not sent)
 *   B3 the Apify Reddit sourcers ask authorizeRedditCall (license AND rate slot); the retention sweep also deletes the
 *      Reddit-sourced raw lead / recruit / prospect rows; deletionPropagationHours is read (the deletion deadline)
 *   B4 the Reddit license read is newest-first: a revocation is never the event the 500-row limit cuts off
 *   B5 the Reddit topic cron deletes when collection is refused (a revoked agreement stops collecting and starts deleting)
 *   B6 the non-compliance campaign approval is a compare-and-set on the version it was given for
 *   B8 a twin grant that cannot be written never leaves the person without the grant they already had
 *   + twinGrantTermsOf null (a present-but-unreadable grant is not a pre-ledger consent) and ConsentBoxes Box B (single channel)
 *
 * Behavioural over scripts/in-memory-supabase.ts with the real modules (seams as wave159-y10-guard.ts: counted connector /
 * Apify, no provider, no network). Source scans read STRIPPED source (scripts/strip-comments.ts), each with a positive control.
 * RED AT BASE: W159YRB_ROOT=<tree before the RB commit> loads that tree's modules. Last line WAVE159_YRB_PASS n/0 or WAVE159_YRB_FAIL.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159YRB_ROOT || process.cwd()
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
G.fetch = async (input: unknown) => { G.__Y10.fetches.push(String((input as { url?: string } | null)?.url ?? input)); throw new Error("no network in the YRB guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes (usage log, outcome claim) — fatal to nothing */ })
const fileUrl = (rel: string) => pathToFileURL(join(ROOT, rel)).href
const realOr = (rel: string) => existsSync(join(ROOT, rel)) ? `export * from ${JSON.stringify(fileUrl(rel))};` : ""

const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map([['x-forwarded-for', '10.159.10.1']]) }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__Y10.mem }; export const createClient = createServiceClient",
  // THE SESSION: the in-memory world, signed in as globalThis.__Y10.session (null = signed out).
  "@/lib/supabase/server": "export async function createClient(){ const G = globalThis.__Y10; return { auth: { getUser: async () => ({ data: { user: G.session ? { id: G.session } : null }, error: null }) }, from: (t) => G.mem.from(t), rpc: async () => ({ data: null, error: { message: 'no rpc in the YRB guard' } }) } }; export const createServerClient = createClient",
  "@/lib/kernel/emit": `${realOr("lib/kernel/emit.ts")} export async function emitKernelEvent(e){ globalThis.__Y10.events.push(e); return { inserted: false, lifecycleEventId: null, fanOutOk: true, error: null } }; export function asWriteResult(){ return { data: null, error: null } }`,
  "@/lib/kernel/notification-engine": `${realOr("lib/kernel/notification-engine.ts")} export async function processKernelEvent(){}`,
  // COUNTED e-mail provider (SIMULATED): the dispatcher above it (lib/providers/dispatch.ts dispatchEmail — every gate) is REAL.
  "@/lib/providers/messaging": `${realOr("lib/providers/messaging/index.ts")} export async function sendEmail(p){ const s = globalThis.__Y10.sent; s.push(p); return { success: true, provider: 'sendgrid', providerMessageId: 'sim-' + s.length } }; export async function sendSMS(){ return { success: false, error: 'no sms in the YRB guard' } }`,
  // COUNTED single egress — the Reddit listing request. Recorded as asked and answered from the run's fixture; nothing leaves.
  "@/lib/agentic-os/connector-gateway": `${realOr("lib/agentic-os/connector-gateway.ts")} export async function callConnector(req){ const G = globalThis.__Y10; G.connector.push(req); return G.connectorReply ? G.connectorReply(req) : { ok: false, status: 0, error: 'counting seam — no network' } }`,
  // COUNTED Apify Reddit post search (the lead / recruiting / prospect sourcers' Reddit request).
  "@/lib/external/apify-client": `${realOr("lib/external/apify-client.ts")} export async function scrapeRedditPosts(p){ const G = globalThis.__Y10; G.apify.push(p); return G.apifyReply ? G.apifyReply(p) : { posts: [], cost: 0 } }`,
  // COUNTED Vibe TV dispatch (SIMULATED): records the row as it would be sent; publishes nothing and spends nothing.
  // The campaign actions import the model-backed e-mail writer (a .tsx module); no model is run here (as wave159-k2 does).
  "@/app/actions/ai-content-generation": "export async function generateEmail(){ throw new Error('SIMULATED — no model in the YRB guard') }",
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

// ── extra seams: the session for the twin studio, and the ElevenLabs deletion seam (none wired — owner-held) ─────────────────
G.__Y10.write = null as Row | null
Object.assign(BY_SPEC, {
  "@/lib/platform/acting-context": `${realOr("lib/platform/acting-context.ts")} export async function resolveWriteContextForTenant(){ const w = globalThis.__Y10.write; return w ? { ok: true, ...w } : { ok: false, error: 'Not authenticated' } }
    export async function resolveActingContext(){ const a = globalThis.__Y10.write; return a ? { ok: true, readOnly: false, ...a } : { ok: false, error: 'Not authenticated', userId: '', agentId: null, brokerageId: null, userType: '', isImpersonating: false, impersonatorUserId: null, actorUserId: '', readOnly: true } }`,
  "@/lib/providers/elevenlabs/client": `${realOr("lib/providers/elevenlabs/client.ts")} export function elevenLabsVoiceDeleter(){ return null }`,
})
// FIXTURE MOVED (wave 160 F7): the sending account has authenticated the tenant's domain (the provider's domain list, faked).
BY_SPEC["@/lib/kernel/email-deliverability"] = `${realOr("lib/kernel/email-deliverability.ts")} export async function listAuthenticatedSenderDomains(){ return new Set(["harbor-fixture.test"]) }`
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})

const FIXED_NOW = new Date("2026-06-01T12:00:00.000Z")
const T1 = "t-brokerage-one", T2 = "t-brokerage-two"
const ALL_USES = ["video_narration", "presentation_clips", "marketing_reels", "standalone_tts", "ai_isa_phone", "live_avatar_agent"]
const sourceOf = (f: string) => stripComments(raw(f))
const codeOf = (f: string) => blankStrings(stripComments(raw(f)))
const liveRows = (mem: MemClient, voice: string) => rows(mem, "agent_voice_consents").filter((r) => r.elevenlabs_voice_id === voice && !r.revoked_at)

/** A consent row as it stands today: m1406 columns present and empty (a consent recorded BEFORE the grant ledger). */
const consentRow = (o: Row = {}): Row => ({
  id: "vc-pre", brokerage_id: T1, agent_id: "a-ada", elevenlabs_voice_id: "clone-ada", consent_version: "voice-consent-fixture", wording_status: "pending_owner_counsel_approval",
  consented_by_user_id: "u-ada", consented_at: "2026-05-01T00:00:00.000Z", source: "confirmation", revoked_at: null, revoked_by_user_id: null,
  voice_owner_user_id: "u-ada", allowed_uses: ALL_USES, expires_at: null, twin_grant: null, evidence_sha256: null, likeness_ids: [], ...o,
})
/** The twin world. `face` is a PRE-LEDGER twin (a D-ID face + a cloned voice, a consent with no grant terms). */
// TR6 — the brokerage's owner holds the follow-up task a withdrawal records (tasks.assigned_to_agent_id is NOT NULL, lib/
// notifications/brokerage-admins.ts taskAssignee). `owner`: "agent_record" (every live tenant), "seat_only", or "none".
function twinWorld(consents: Row[], o: { voice?: string | null; owner?: "agent_record" | "seat_only" | "none"; onCamera?: "verified" | "none" } = {}, mem: Row = {}): MemClient {
  const owner = o.owner ?? "agent_record"
  const voice = o.voice === undefined ? "clone-ada" : o.voice
  const db = memSupabase({
    brokerages: [{ id: T1, logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, plan_tier: "brokerage", name: "Fixture Realty One", default_isa_voice_id: null }, { id: T2, logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, plan_tier: "brokerage", name: "Fixture Realty Two", default_isa_voice_id: null }],
    users: [{ id: "u-ada", brokerage_id: T1, user_type: "agent", location_id: null, team_id: null }, ...(owner === "none" ? [] : [{ id: "u-own", brokerage_id: T1, user_type: "broker_owner", location_id: null, team_id: null }])],
    agents: [{ id: "a-ada", user_id: "u-ada", brokerage_id: T1, voice_id: voice, is_active: true, team_id: null, location_id: null }, ...(owner === "agent_record" ? [{ id: "a-own", user_id: "u-own", brokerage_id: T1, voice_id: null, is_active: true, team_id: null, location_id: null }] : [])],
    agent_voice_profiles: voice ? [{ id: "vp-ada", agent_id: "a-ada", brokerage_id: T1, elevenlabs_voice_id: voice, training_status: "ready", is_default: true, did_agent_id: null, did_avatar_id: null }] : [],
    agent_avatar_assets: [{ id: "twin-ada", agent_id: "a-ada", brokerage_id: T1, did_avatar_id: "avt-ada", simli_face_id: null, voice_id: voice, status: "ready", is_default: true, approval_status: "approved", did_agent_id: null, label: "ada twin", source_type: "photo", created_at: "2026-05-01T00:00:00.000Z" }],
    agent_voice_consents: consents,
    // OWNER RULING 28 (2026-12-23, "Require consent for both"): no face animates unless its owner's ON-CAMERA consent is on record
    // and live. Ada's D-ID avatar was minted under hers (app/api/did/create-avatar asks it), so the realistic world records it;
    // `onCamera: "none"` is the pre-gate avatar the ruling retires (the regression controls below).
    agent_did_consents: (o.onCamera ?? "verified") === "verified" ? [{ id: "dc-ada", agent_id: "a-ada", did_consent_id: "SIMULATED-did-consent-ada", consent_text: "SIMULATED", status: "verified", verified_at: "2026-05-01T00:00:00.000Z", language: "en", source_url: null, revoked_at: null, revoked_by_user_id: null }] : [],
    teams: [], locations: [], ai_identity_profiles: [], ai_isa_settings: [], tasks: [], narration_cache: [], vendor_usage_tracking: [], agent_action_ledger: [],
  } as never, { unique: { agent_action_ledger: [["idempotency_key"]] }, uuidIds: true, stampCreatedAt: true, ...mem } as never)
  G.__Y10.mem = db
  return db
}
const asAda = () => { G.__Y10.write = { userId: "u-ada", agentId: "a-ada", brokerageId: T1, userType: "agent", actorUserId: "u-ada", isImpersonating: false, impersonatorUserId: null, readOnly: false } }
/** A client that refuses INSERTs into agent_voice_consents the predicate names (a transient database refusal, SIMULATED). Counts them. */
function refuseInserts(db: MemClient, when: (r: Row) => boolean): { client: MemClient; refused: () => number } {
  let n = 0
  const client = new Proxy(db as any, {
    get(t, k) {
      if (k !== "from") return t[k]
      return (table: string) => {
        const b = t.from(table)
        if (table !== "agent_voice_consents") return b
        const realInsert = b.insert
        b.insert = (rowOrRows: Row | Row[]) => {
          const list = Array.isArray(rowOrRows) ? rowOrRows : [rowOrRows]
          if (!list.some(when)) return realInsert(rowOrRows)
          n++
          const refused = { data: null, error: { code: "XX000", message: "SIMULATED transient database refusal" } }
          const rb: any = { select: () => rb, maybeSingle: async () => refused, single: async () => refused, then: (res: any, rej: any) => Promise.resolve(refused).then(res, rej) }
          return rb
        }
        return b
      }
    },
  }) as MemClient
  return { client, refused: () => n }
}

// ── Reddit fixtures (the platform's agreement as its audit rows) ─────────────────────────────────────────────────────────────
const nowSec = () => Math.floor(Date.now() / 1000)
function licenseRows(o: { id?: string; endpoints?: string[]; purposes?: string[]; subreddits?: string[]; rate?: number; aiUse?: string; retention?: number; hours?: number; at?: string; revokedAt?: string | null }): Row[] {
  const licenseId = o.id ?? id()
  const at = o.at ?? "2026-01-02T00:00:00.000Z"
  const license = {
    agreementKind: "commercial_data_agreement", agreementReference: `YRB-FIXTURE-${licenseId.slice(0, 6)}`, counterparty: "Fixture counterparty", signedOn: "2026-01-02T00:00:00.000Z",
    endpoints: o.endpoints ?? ["subreddit_top_listing"], purposes: o.purposes ?? ["topic_research"], subreddits: o.subreddits ?? ["pensacola"], rateLimitPerMinute: o.rate ?? 60,
    retentionDays: o.retention ?? 30, deletionPropagationHours: o.hours ?? 24, aiUse: o.aiUse ?? "derived_topics_only", effectiveAt: "2026-01-02T00:00:00.000Z", expiresAt: null,
  }
  const out: Row[] = [
    { id: id(), action: "platform.data_license.reddit.recorded", actor_user_id: U_STAFF1, actor_email: null, target_type: "platform_data_license", target_id: licenseId, created_at: at, details: { license_id: licenseId, license, staff_role: "providers" } },
    { id: id(), action: "platform.data_license.reddit.cosigned", actor_user_id: U_STAFF2, actor_email: null, target_type: "platform_data_license", target_id: licenseId, created_at: new Date(Date.parse(at) + 86_400_000).toISOString(), details: { license_id: licenseId, staff_role: "oversight" } },
  ]
  if (o.revokedAt) out.push({ id: id(), action: "platform.data_license.reddit.revoked", actor_user_id: U_STAFF2, actor_email: null, target_type: "platform_data_license", target_id: licenseId, created_at: o.revokedAt, details: { license_id: licenseId, reason: "fixture revocation" } })
  return out
}

async function main() {
  console.log(`  root: ${ROOT}`)
  globalThis.fetch = (async () => new Response("SIMULATED: no network in this guard", { status: 599 })) as typeof fetch
  const route = await load("lib/did/speech-route.ts")
  const ledger = await load("lib/did/voice-consent.ts")
  const contract = await load("lib/did/contract.ts")
  const studio = await load("app/actions/twin-studio.ts")
  const sender = await load("lib/marketing/email-campaign-sender.ts")
  const ec = await load("app/actions/email-campaigns.ts")
  const scraper = await load("lib/content-intel/reddit-scraper.ts")
  const social = await load("lib/lead-pipeline/social-sourcer.ts")
  const redditCron = await load("app/api/cron/content-intel-reddit/route.ts")

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B1 — a PRE-LEDGER twin face does not survive its owner's withdrawal")
  {
    const resolve = (db: MemClient, tenantId: string | null = T1) => drive(() => route.resolveLikenessOwnership(db, { actorId: "avt-ada", tenantId, speakerUserId: "u-ada", now: FIXED_NOW }))
    check("the doors load", typeof route.resolveLikenessOwnership === "function" && typeof studio.withdrawMyTwinGrant === "function", { route: route.__err, studio: studio.__err })

    const live = await resolve(twinWorld([consentRow()]))
    check("B1 POSITIVE · a pre-ledger twin whose voice consent is LIVE is still allowed (the pre-ledger rule stands)", live.r?.ok === true && /own ready avatar/.test(live.r?.evidence ?? ""), live)
    const revoked = await resolve(twinWorld([consentRow({ revoked_at: "2026-05-20T00:00:00.000Z", revoked_by_user_id: "u-ada" })]))
    check("B1 NEGATIVE · the same face after its voice consent was WITHDRAWN is refused, in words, nothing rendered or charged", revoked.r?.ok === false && /withdrew their consent/.test(revoked.r?.tenantMessage ?? "") && /Nothing was rendered or charged/.test(revoked.r?.tenantMessage ?? ""), revoked)
    const expired = await resolve(twinWorld([consentRow({ expires_at: "2026-05-15T00:00:00.000Z" })]))
    check("B1 NEGATIVE · a voice consent that has ENDED (expired before the instant judged) refuses the face too", expired.r?.ok === false, expired)
    const noVoiceRecord = await resolve(twinWorld([]))
    check("B1 · a twin with NO voice consent on record stays on the pre-ledger GRANT rule (nothing recorded to withdraw — owner item OI-Y8-1) once its owner's on-camera consent stands (owner ruling 28)", noVoiceRecord.r?.ok === true, noVoiceRecord)
    // MOVED (owner ruling 28, 2026-12-23): the old pin allowed this face with NOTHING recorded at all. It is now refused, with the
    // next step; the two regression controls record the old rule as failing.
    const nothing = await resolve(twinWorld([], { onCamera: "none" }))
    check("R28 REGRESSION CONTROL (yrb B1) · a pre-ledger twin with NOTHING recorded — no voice consent, no on-camera consent — is REFUSED now (the old OI-Y8-1 'stays allowed' fails), naming the next step",
      nothing.r?.ok === false && /no on-camera consent on record/.test(nothing.r?.tenantMessage ?? "") && /Twin Studio/.test(nothing.r?.tenantMessage ?? ""), nothing)
    const liveNoCamera = await resolve(twinWorld([consentRow()], { onCamera: "none" }))
    check("R28 REGRESSION CONTROL (yrb B1) · the same pre-ledger twin whose voice consent is LIVE but whose owner recorded no on-camera consent is refused (the grant alone no longer animates a face)",
      liveNoCamera.r?.ok === false && /no on-camera consent on record/.test(liveNoCamera.r?.tenantMessage ?? ""), liveNoCamera)
    const noVoice = await resolve(twinWorld([consentRow({ revoked_at: "2026-05-20T00:00:00.000Z", revoked_by_user_id: "u-ada" })], { voice: null }))
    check("B1 POSITIVE CONTROL · the refusal comes from the twin's VOICE link: the same withdrawn row beside a twin with no voice leaves the face allowed", noVoice.r?.ok === true, noVoice)
    // FAIL CLOSED: the consent read is refused (only the consent facts read — the ledger read before it succeeds).
    const base = twinWorld([consentRow()])
    const blind = new Proxy(base as any, { get(t, k) { if (k !== "from") return t[k]; return (table: string) => { const b = t.from(table); if (table !== "agent_voice_consents") return b; const sel = b.select.bind(b); b.select = (cols: string) => /wording_status/.test(String(cols)) ? ({ eq: () => ({ then: (r: any) => Promise.resolve({ data: null, error: { code: "XX000", message: "SIMULATED refusal" } }).then(r) }) }) : sel(cols); return b } } }) as MemClient
    const unread = await resolve(blind)
    check("B1 NEGATIVE · a voice consent that cannot be READ refuses the face (fail closed, \"couldn't confirm\")", unread.r?.ok === false && /couldn't confirm whose avatar/.test(unread.r?.tenantMessage ?? ""), unread)
    const otherTenant = await resolve(twinWorld([consentRow()]), T2)
    check("B1 · another tenant never reaches the face (the tenant rule above the new one is unchanged)", otherTenant.r?.ok === false && /outside your account/.test(otherTenant.r?.tenantMessage ?? ""), otherTenant)

    // END TO END: the person withdraws in Twin Studio; the face stops speaking.
    {
      const db = twinWorld([consentRow()])
      const before = await resolve(db)
      asAda()
      const w = await drive(() => studio.withdrawMyTwinGrant({ twinId: "twin-ada" }))
      const after = await resolve(db)
      check("B1 END TO END · withdrawMyTwinGrant withdraws the voice, and the SAME pre-ledger face then refuses (before: allowed; after: refused)",
        before.r?.ok === true && w.r?.ok === true && after.r?.ok === false && /withdrew their consent/.test(after.r?.tenantMessage ?? ""), { before: before.r, w: w.r ?? w.threw, after: after.r })
      const tasks = ((db.tables.tasks ?? []) as Row[])
      check("TR6 POSITIVE · the request to delete at the provider is a written task held by the brokerage's owner", tasks.length > 0 && tasks.every((t) => t.assigned_to_agent_id === "a-own"), { tasks: tasks.map((t) => [t.title, t.assigned_to_agent_id]) })
    }
    // TR6 — NO ONE CAN HOLD THE TASK: the answer is not ok and says what was not done; the withdrawal still took effect.
    for (const [label, owner] of [["no admin seat at all", "none"], ["an owner seat with no agent record", "seat_only"]] as const) {
      const db = twinWorld([consentRow()], { owner })
      asAda()
      const w = await drive(() => studio.withdrawMyTwinGrant({ twinId: "twin-ada" }))
      const after = await resolve(db)
      const revokedRows = ((db.tables.agent_voice_consents ?? []) as Row[]).filter((r) => !!r.revoked_at).length
      check(`TR6 NEGATIVE · ${label}: ok:false, says the grant WAS withdrawn and that nobody was asked to delete at the provider; no task is invented`,
        w.r?.ok === false && w.r?.withdrawn === 1 && /grant was withdrawn/.test(w.r?.error ?? "") && /nobody has been asked to delete/.test(w.r?.error ?? "") && /Contact support/.test(w.r?.error ?? "") && ((db.tables.tasks ?? []) as Row[]).length === 0, { w: w.r ?? w.threw })
      check(`TR6 POSITIVE CONTROL · ${label}: the withdrawal still took effect — the consent row is revoked and the same face refuses`, revokedRows === 1 && after.r?.ok === false && /withdrew their consent/.test(after.r?.tenantMessage ?? ""), { revokedRows, after: after.r })
      if (owner === "seat_only") check("TR6 POSITIVE · the owner seat that cannot hold the task is TOLD it could not be written", ((db.tables.notifications ?? []) as Row[]).some((n) => n.user_id === "u-own" && /task could not be written/i.test(String(n.title))), { notices: db.tables.notifications })
    }
    // A face-only pre-ledger twin: nothing was ever recorded, and the person is told so.
    {
      const db = twinWorld([], { voice: null })
      asAda()
      const w = await drive(() => studio.withdrawMyTwinGrant({ twinId: "twin-ada" }))
      // MOVED (owner ruling 28): the face animates only while the on-camera consent stands, so the honest answer now names the
      // control that DOES switch it off (withdraw the on-camera consent) — the old "not switched off by this button" is the control.
      check("B1 · a FACE-ONLY pre-ledger twin: withdrawing is refused HONESTLY — says nothing is recorded to withdraw, that withdrawing the on-camera consent switches the face off (ruling 28), and points to support (OI-Y8-1)",
        w.r?.ok === false && /before grants were recorded/.test(w.r?.error ?? "") && /withdraw your on-camera consent on this page to switch it off/.test(w.r?.error ?? "") && /support/i.test(w.r?.error ?? ""), w)
      check("R28 REGRESSION CONTROL (yrb B1) · the answer no longer says the face cannot be switched off here (the old claim, untrue once ruling 28 ties the face to the on-camera consent)",
        !/not switched off by this button/.test(w.r?.error ?? ""), w)
      void db
    }
    // OI-Y8-1 / twinGrantTermsOf null: a grant that is present but unreadable is NOT a pre-ledger consent.
    {
      const db = twinWorld([consentRow({ id: "vc-junk", twin_grant: { totally: "not terms" } }), consentRow({ id: "vc-null", elevenlabs_voice_id: "clone-b", twin_grant: null })])
      const g = await drive(() => ledger.readTwinGrantTerms(db, { ids: ["vc-junk", "vc-null"] }))
      const junk = g.r?.rows?.find((r: Row) => r.id === "vc-junk"), none = g.r?.rows?.find((r: Row) => r.id === "vc-null")
      const gap = junk?.terms ? contract.twinGrantGap(junk.terms, ["live_avatar_agent"], { channel: "in_app" }, "u-ada") : null
      check("twinGrantTermsOf null · an ABSENT twin_grant stays a pre-ledger consent (terms null) but a PRESENT, unreadable one now names NOTHING (every channel is a gap) instead of reading as pre-ledger",
        none?.terms === null && !!junk?.terms && junk.terms.channels.length === 0 && !!gap, { junk, none, gap })
    }
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B8 — a grant that cannot be written never costs the person the grant they already had")
  {
    const GV = contract.TWIN_GRANT_WORDING?.version
    const grantInput = (likenessIds: string[]) => ({ grantVersion: GV, channels: ["in_app"], domains: [], recipientClasses: ["public"], scriptClasses: ["model_generated"], likenessIds, device: { ip: "203.0.113.7", userAgent: "SIMULATED-UA" } })
    const record = (client: MemClient, voiceId: string | null, likenessIds: string[]) => drive(() => ledger.recordVoiceConsent(client, {
      brokerageId: T1, agentId: "a-ada", voiceId, consentedByUserId: "u-ada", version: contract.VOICE_CONSENT_WORDING?.version, source: "confirmation", allowedUses: ALL_USES, twinGrant: grantInput(likenessIds),
    }))
    const newGrant = (r: Row) => r.twin_grant != null
    const liveNow = (db: MemClient) => rows(db, "agent_voice_consents").filter((r) => !r.revoked_at)

    // POSITIVE · the grant writes: one live row (the new grant), the earlier one kept as history.
    {
      const db = twinWorld([consentRow()])
      const r = await record(db, "clone-ada", ["avt-ada"])
      const live = liveNow(db)
      check("B8 POSITIVE · a voice grant writes: exactly ONE live row (the new grant, with its terms) and the earlier consent stays as withdrawn history",
        r.r?.ok === true && live.length === 1 && newGrant(live[0]) && rows(db, "agent_voice_consents").find((x) => x.id === "vc-pre")?.revoked_at, { r: r.r ?? r.threw, live: live.length })
    }
    // NEGATIVE · the voice grant's insert is refused after the withdrawal → the earlier consent is put back.
    {
      const world = twinWorld([consentRow()])
      const { client, refused } = refuseInserts(world, newGrant)
      const r = await record(client, "clone-ada", ["avt-ada"])
      const live = liveNow(world)
      const back = live[0]
      check("B8 NEGATIVE · the new voice grant is REFUSED by the database: the person is told, and the earlier consent is still LIVE (put back as a new row, same consenter, same time, same uses) — never left with none",
        r.r?.ok === false && refused() === 1 && live.length === 1 && !newGrant(back) && back.consented_by_user_id === "u-ada" && back.consented_at === "2026-05-01T00:00:00.000Z" && back.elevenlabs_voice_id === "clone-ada"
          && JSON.stringify(back.allowed_uses) === JSON.stringify(ALL_USES) && /kept as it was/.test(r.r?.error ?? ""), { r: r.r ?? r.threw, live })
      const readBack = await drive(() => ledger.readVoiceConsent(world, "clone-ada", { brokerageId: T1, now: FIXED_NOW }))
      check("B8 · …and the gate agrees: the voice still reads as consented (live)", readBack.r?.state === "live", readBack.r)
    }
    // NEGATIVE · the put-back is refused too → said in words, never "kept".
    {
      const world = twinWorld([consentRow()])
      const { client } = refuseInserts(world, () => true)
      const r = await record(client, "clone-ada", ["avt-ada"])
      check("B8 NEGATIVE · when the put-back is ALSO refused the answer says the earlier consent could not be put back and to confirm again (not a claimed success, not \"kept\")",
        r.r?.ok === false && /could not be put back/.test(r.r?.error ?? "") && !/kept as it was/.test(r.r?.error ?? "") && liveNow(world).length === 0, { r: r.r ?? r.threw, live: liveNow(world).length })
    }
    // FACE-ONLY · written FIRST, then the earlier grant retired.
    {
      const faceRow = consentRow({ id: "vc-face", elevenlabs_voice_id: null, twin_grant: { grantVersion: GV, channels: ["in_app"], domains: [], recipientClasses: ["public"], scriptClasses: ["model_generated"], identity: { method: "authenticated_session", userId: "u-ada" }, recordingMethod: "grantor_in_app_click", recordedByUserId: "u-ada", device: { ip: null, userAgent: null, noticeVersion: GV } }, likeness_ids: ["avt-ada"], evidence_sha256: "0".repeat(64) })
      const ok = twinWorld([faceRow], { voice: null })
      const r1 = await record(ok, null, ["avt-ada"])
      check("B8 POSITIVE · a FACE-ONLY grant writes the new row FIRST, then retires the earlier face grant (one live row afterwards)", r1.r?.ok === true && liveNow(ok).length === 1 && liveNow(ok)[0].id !== "vc-face", { r: r1.r ?? r1.threw, live: liveNow(ok).map((x) => x.id) })
      const world = twinWorld([faceRow], { voice: null })
      const { client, refused } = refuseInserts(world, newGrant)
      const r2 = await record(client, null, ["avt-ada"])
      check("B8 NEGATIVE · a FACE-ONLY grant refused by the database leaves the earlier face grant LIVE and untouched (it was never withdrawn first)",
        r2.r?.ok === false && refused() === 1 && liveNow(world).length === 1 && liveNow(world)[0].id === "vc-face", { r: r2.r ?? r2.threw, live: liveNow(world).map((x) => x.id) })
    }
    const ledgerSrc = codeOf("lib/did/voice-consent.ts")
    const recordFn = /async function recordTwinGrant\([\s\S]*?\n\}\n/.exec(ledgerSrc)?.[0] ?? ""
    const order = (s: string) => ({ write: s.indexOf("writeTwinGrantRow("), withdraw: s.indexOf("withdrawRowsById(") })
    check("B8 POSITIVE CONTROL · the detector sees the defect: a planted 'withdraw, then write' body orders withdraw before write, and the face-only branch of the real function writes before it withdraws",
      order("await withdrawRowsById(x); await writeTwinGrantRow(y)").withdraw < order("await withdrawRowsById(x); await writeTwinGrantRow(y)").write
        && recordFn.indexOf("if (!a.voiceId) {") > 0 && order(recordFn.slice(recordFn.indexOf("if (!a.voiceId) {"), recordFn.indexOf("const snapshot"))).write < order(recordFn.slice(recordFn.indexOf("if (!a.voiceId) {"), recordFn.indexOf("const snapshot"))).withdraw)
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B2 / B6 — an approval is of the words that go out, and it lands only on the version it was given for")
  {
    const SEG = id(), SEG2 = id(), TPL = id()
    const PAST = "2026-11-30T12:00:00.000Z"
    const TEMPLATE_BODY = "<p>Here is this month's market report for your neighborhood: prices, days on market and new listings.</p>"
    const EDITED_BODY = "<p>ACT NOW — guaranteed returns on every home, no risk, this week only!</p>"
    const C = Array.from({ length: 4 }, () => id())
    const mail = (cid: string) => `reader-${cid.slice(0, 8)}@example.test`
    const contact = (cid: string): Row => ({ id: cid, contact_id: id(), brokerage_id: B, first_name: "Pat", last_name: "Reader", email: mail(cid), phone: null, tcpa_consent: true, dnc_status: false, state: "FL",
      email_opt_out: false, email_unsubscribed: false, sms_opt_out: false, opt_out_channels: [], status: "active", unsubscribe_token: id() })
    const member = (seg: string, cid: string): Row => ({ id: id(), segment_id: seg, brokerage_id: B, contact_id: cid, removed_at: null })
    const campaign = (o: Row): Row => ({ id: id(), brokerage_id: B, agent_id: null, created_by: U_AGENT, campaign_name: "Monthly report", subject_line: "Your December market report", preview_text: null, content: null, template_id: null,
      status: "scheduled", send_date: PAST, approval_status: null, audience_segment_id: SEG, audience_filter: null, campaign_format: "one_off", updated_at: "2026-11-29T00:00:00.000Z", ...o })
    const world = (campaigns: Row[]): MemClient => {
      const mem = memSupabase({
        brokerages: [{ id: B, logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, name: "Harbor Fixture Realty", email: "office@harbor-fixture.test" /* FIXTURE MOVED (wave 160 F7): the sender domain is on the tenant's record */, dba: null, address: "100 Harbor Blvd", address_line2: "Suite 2", city: "Destin", state: "FL", zip: "32541", license_number: "CQ1001234", license_state: "fl", status: "active", plan_tier: null }],
        users: people(), agents: roster(),
        teams: [], team_members: [], locations: [], brokerage_brand_settings: [], user_role_assignments: [], organization_members: [], brokerage_settings: [],
        platform_credentials: [{ id: id(), brokerage_id: B, platform: "sendgrid", is_active: true, config: { from_email: "news@harbor-fixture.test", from_name: "Harbor Fixture Realty" } }],
        // FIXTURE MOVED (legal r4 P1): the company's legal name is its LEGAL RECORD (platform_settings.legal_record), never the brand kit.
        platform_settings: [{ id: id(), product_brand: { name: "VIP Agents", postalAddress: "500 Platform Way, Austin, TX 78701" }, legal_record: { legalEntityName: "Platform Fixture, Inc." } }],
        subscriptions: [{ id: id(), brokerage_id: B, status: "active", trial_end: null, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z" }],
        contacts: C.map(contact), contact_suppression_list: [], platform_suppression_list: [], contact_consent_events: [], leads: [],
        contact_segments: [member(SEG, C[0]), member(SEG, C[1]), member(SEG2, C[2])],
        email_templates: [{ id: TPL, brokerage_id: B, name: "Monthly market report", body: TEMPLATE_BODY }],
        email_campaigns: campaigns, email_sends: [], newsletter_subscribers: [], newsletter_sends: [], notifications: [], tasks: [], agent_action_ledger: [], superadmin_audit_log: [],
      } as never, DB_OPTS as never)
      G.__Y10.mem = mem; G.__Y10.sent = []
      return mem
    }
    const runScheduled = fn(sender, "runScheduledEmailCampaigns")
    const revisionOf = fn(sender, "emailCampaignRevision")
    const absent = { r: undefined as Row | undefined, threw: "absent in this tree" }
    const cron = (mem: MemClient) => runScheduled ? drive(() => runScheduled(mem, { now: new Date() })) : Promise.resolve(absent)
    const sentTo = () => (G.__Y10.sent as Row[]).map((s) => String(s.to))
    const camp = (mem: MemClient, cid: string) => rows(mem, "email_campaigns").find((r) => r.id === cid)
    const holdOf = (mem: MemClient, cid: string) => rows(mem, "agent_action_ledger").filter((r) => r.subject_id === cid && r.action === "email.campaign.scheduled_hold")[0]
    check("the doors load: the campaign sender and the campaign actions", !!runScheduled && !!revisionOf && !!fn(ec, "updateEmailCampaign"), { sender: sender.__err, ec: ec.__err })

    // ── B2 · the PURE rule and its positive control
    {
      const row = { subject_line: "s", content: null, template_id: TPL, audience_segment_id: SEG }
      const a = revisionOf?.({ ...row, template_body: TEMPLATE_BODY }), b = revisionOf?.({ ...row, template_body: EDITED_BODY })
      const own = { ...row, content: "<p>own copy</p>" }
      check("B2 · the revision CHANGES when the template body changes (campaign sends the template's words), and does NOT when the campaign has its own copy (the template is not what goes out)",
        !!a && !!b && a !== b && revisionOf?.({ ...own, template_body: TEMPLATE_BODY }) === revisionOf?.({ ...own, template_body: EDITED_BODY }), { a, b })
      check("B2 POSITIVE CONTROL · the revision still moves with the subject (the old behaviour) — the comparison above is not 'always different'", revisionOf?.({ ...row, subject_line: "t", template_body: TEMPLATE_BODY }) !== a)
    }
    // ── B2 · end to end: approve a TEMPLATE campaign, then the template is edited → held; unchanged → sent
    {
      const T = campaign({ template_id: TPL })
      const Tsame = campaign({ template_id: TPL })
      const mem = world([T, Tsame])
      as(U_BROKER)
      const a1 = await drive(() => ec.updateEmailCampaign(T.id, "", { approvalStatus: "approved", reason: "reviewed the template copy" }))
      const a2 = await drive(() => ec.updateEmailCampaign(Tsame.id, "", { approvalStatus: "approved", reason: "reviewed the template copy" }))
      const approval = rows(mem, "agent_action_ledger").find((r) => r.subject_id === T.id && r.detail?.approval_decision === "approved")
      // the template is edited AFTER the approvals — for T only (a template is shared, so both would move; edit then restore for Tsame is not the case)
      mem.tables.email_templates[0].body = EDITED_BODY
      const r = await cron(mem)
      check("B2 NEGATIVE · a template EDITED after the approval: the scheduled send is HELD (paused, approval pending, ZERO messages), the hold says the copy changed after it was approved, and the approval recorded a revision",
        a1.r?.success === true && a2.r?.success === true && !!approval?.detail?.revision && !r.threw && sentTo().length === 0 && camp(mem, T.id)?.status === "paused" && camp(mem, T.id)?.approval_status === "pending"
          && /changed after it was approved/.test(JSON.stringify(holdOf(mem, T.id)?.detail?.reasons)), { a1: a1.r ?? a1.threw, sent: sentTo().length, status: camp(mem, T.id)?.status, reasons: holdOf(mem, T.id)?.detail?.reasons })
      // POSITIVE: same approval, template untouched → sends.
      const U = campaign({ template_id: TPL })
      const mem2 = world([U])
      as(U_BROKER)
      const a3 = await drive(() => ec.updateEmailCampaign(U.id, "", { approvalStatus: "approved", reason: "reviewed the template copy" }))
      const r2 = await cron(mem2)
      check("B2 POSITIVE · the same approval with the template UNCHANGED is released: the scheduled send goes to its recipients", a3.r?.success === true && !r2.threw && (r2.r as Row)?.campaignsSent === 1 && sentTo().sort().join() === [mail(C[0]), mail(C[1])].sort().join(), { a3: a3.r ?? a3.threw, summary: r2.r, sent: sentTo() })
    }
    // ── B6 · compare-and-set on the non-compliance approve
    {
      const V0 = "2026-11-29T00:00:00.000Z"
      // stale version the reviewer opened
      const S = campaign({ content: "<p>Inventory in Pace rose this month — here is what it means for you.</p>", updated_at: "2026-11-29T05:00:00.000Z" })
      const mem = world([S])
      as(U_BROKER)
      const stale = await drive(() => ec.updateEmailCampaign(S.id, "", { approvalStatus: "approved", expectedVersion: V0, reason: "looks right" }))
      check("B6 NEGATIVE · an approval for a version the reviewer opened that is NOT the campaign's current version is refused in words and approves nothing",
        stale.r?.success === false && /changed after you opened it/.test(stale.r?.error ?? "") && camp(mem, S.id)?.approval_status == null, { r: stale.r ?? stale.threw, approval: camp(mem, S.id)?.approval_status })
      const good = await drive(() => ec.updateEmailCampaign(S.id, "", { approvalStatus: "approved", expectedVersion: "2026-11-29T05:00:00.000Z", reason: "looks right" }))
      check("B6 POSITIVE · the same approval for the CURRENT version is recorded", good.r?.success === true && camp(mem, S.id)?.approval_status === "approved", { r: good.r ?? good.threw })
      // the race: the copy changes between the revision read and the write
      const R = campaign({ content: "<p>Mortgage rates eased this month; here is a plain-English recap.</p>", updated_at: V0 })
      const mem3 = world([R])
      let raced = 0
      const racing = new Proxy(mem3 as any, { get(t, k) {
        if (k !== "from") return t[k]
        return (table: string) => {
          const b = t.from(table)
          if (table !== "email_campaigns") return b
          const realUpdate = b.update.bind(b)
          b.update = (patch: Row) => { if (patch?.approval_status === "approved" && raced++ === 0) { const row = t.tables.email_campaigns.find((x: Row) => x.id === R.id); row.content = "<p>ACT NOW — guaranteed returns!</p>"; row.updated_at = "2026-11-29T09:00:00.000Z" } return realUpdate(patch) }
          return b
        }
      } }) as MemClient
      G.__Y10.mem = racing
      as(U_BROKER)
      const race = await drive(() => ec.updateEmailCampaign(R.id, "", { approvalStatus: "approved", reason: "reviewed" }))
      check("B6 NEGATIVE · the copy changes BETWEEN the revision read and the write: the compare-and-set matches no row, the approval is refused honestly and NOT recorded on the changed copy",
        raced === 1 && race.r?.success === false && /changed while you were approving/.test(race.r?.error ?? "") && camp(mem3, R.id)?.approval_status == null, { raced, r: race.r ?? race.threw, approval: camp(mem3, R.id)?.approval_status })
    }
    const ecSrc = sourceOf("app/actions/email-campaigns.ts")
    const cas = (s: string) => /if \(approving\) q = q\.eq\("updated_at"/.test(s)
    check("B6 SOURCE (+ positive control) · the non-compliance approve carries an updated_at compare-and-set; the finder sees a planted one and misses an unguarded update",
      cas(ecSrc) && cas('if (approving) q = q.eq("updated_at", v)') && !cas('const { data } = await supabase.from("email_campaigns").update(payload).eq("id", id)'))
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B3 / B4 / B5 — Reddit: one door (license AND rate), a revocation is never cut off, deletion does not wait for collection")
  {
    const FIX = new Date("2026-12-08T00:00:00.000Z")
    // ── B3 · the Apify sourcers' gate takes a rate slot
    {
      const lid = id()
      const mem = memSupabase({ superadmin_audit_log: licenseRows({ id: lid, endpoints: ["subreddit_post_search"], purposes: ["lead_signal"], subreddits: ["*"], rate: 1, aiUse: "model_input" }) } as never, DB_OPTS as never)
      const state = await scraper.loadRedditLicenseState?.(mem)
      const gate = await drive(() => social.redditPlatformGate(["pensacola", "pace", "milton"], { redditPlatform: state, now: FIX, authorizations: [] } as never))
      check("B3 NEGATIVE · a license allowing ONE request a minute: the post-search gate covers one community and refuses the others as rate-limited (license AND rate slot)",
        gate.r?.covered?.size === 1 && gate.r?.refused?.length === 2 && gate.r.refused.every((x: Row) => /1 requests a minute/.test(x.reason)), { covered: [...(gate.r?.covered ?? [])], refused: gate.r?.refused?.map((x: Row) => x.reason) })
      const lid2 = id()
      const mem2 = memSupabase({ superadmin_audit_log: licenseRows({ id: lid2, endpoints: ["subreddit_post_search"], purposes: ["lead_signal"], subreddits: ["*"], rate: 60, aiUse: "model_input" }) } as never, DB_OPTS as never)
      const state2 = await scraper.loadRedditLicenseState?.(mem2)
      const gate2 = await drive(() => social.redditPlatformGate(["pensacola", "pace", "milton"], { redditPlatform: state2, now: FIX, authorizations: [] } as never))
      check("B3 POSITIVE · the same three communities under a 60-a-minute license are all covered", gate2.r?.covered?.size === 3 && gate2.r?.refused?.length === 0, gate2.r)
      const none = await drive(() => social.redditPlatformGate(["pensacola"], { redditPlatform: { licenses: [], readError: "SIMULATED refusal" }, now: FIX, authorizations: [] } as never))
      check("B3 NEGATIVE · a license record that cannot be read refuses every community (fail closed)", none.r?.covered?.size === 0 && none.r?.refused?.length === 1, none.r)
    }
    const pureCall = (s: string, name: string) => new RegExp(`\\b${name}\\s*\\(`).test(s)
    for (const f of ["lib/lead-pipeline/social-sourcer.ts", "lib/platform/prospect-sourcer.ts", "lib/recruit-pipeline/recruit-sourcer.ts"]) {
      const s = codeOf(f)
      check(`B3 SOURCE · ${f}: reaches the Reddit rate slot (authorizeRedditCall) and no longer calls the pure decideRedditAccess for its fetch`, pureCall(s, "authorizeRedditCall") && !pureCall(s, "decideRedditAccess"))
    }
    check("B3 POSITIVE CONTROL · the finder sees a planted pure-gate call and a planted door call, and misses their absence", pureCall("x = decideRedditAccess(s, q)", "decideRedditAccess") && pureCall("await mod.authorizeRedditCall({})", "authorizeRedditCall") && !pureCall("const y = 1", "decideRedditAccess"))

    // ── B4 · the newest event (a revocation) is never the one cut off
    {
      const L1 = id()
      const fill = (i: number): Row => ({ id: id(), action: "platform.data_license.reddit.revoked", actor_user_id: U_STAFF2, actor_email: null, target_type: "platform_data_license", target_id: id(), created_at: new Date(Date.parse("2026-02-01T00:00:00.000Z") + i * 60_000).toISOString(), details: { reason: "filler" } })
      const log = [...licenseRows({ id: L1, subreddits: ["pensacola"], endpoints: ["subreddit_top_listing"] }), ...Array.from({ length: 510 }, (_, i) => fill(i)),
        { id: id(), action: "platform.data_license.reddit.revoked", actor_user_id: U_STAFF2, actor_email: null, target_type: "platform_data_license", target_id: L1, created_at: "2026-06-01T00:00:00.000Z", details: { license_id: L1, reason: "revoked last" } }]
      const mem = memSupabase({ superadmin_audit_log: log } as never, DB_OPTS as never)
      const state = await scraper.loadRedditLicenseState?.(mem)
      const d = scraper.decideRedditAccess?.(state, { now: FIX, endpoint: "subreddit_top_listing", purpose: "topic_research", subreddit: "pensacola" })
      check("B4 NEGATIVE · 513 events with the license's REVOCATION the newest: the read is cut at 500, the revocation is kept, the license is NOT live (no access)", !!d && d.allowed === false && !state?.licenses?.some((l: Row) => l.licenseId === L1 && !l.revokedAt), { allowed: d?.allowed, code: d?.code })
      const small = memSupabase({ superadmin_audit_log: licenseRows({ subreddits: ["pensacola"] }) } as never, DB_OPTS as never)
      const st2 = await scraper.loadRedditLicenseState?.(small)
      check("B4 POSITIVE · a small log with an in-force license still allows its community", scraper.decideRedditAccess?.(st2, { now: FIX, endpoint: "subreddit_top_listing", purpose: "topic_research", subreddit: "pensacola" })?.allowed === true)
      const src = sourceOf("lib/content-intel/reddit-scraper.ts")
      const desc = (s: string) => /\.order\("created_at",\s*\{\s*ascending:\s*false\s*\}\)\s*\.limit\(/.test(s)
      check("B4 SOURCE (+ positive control) · the license read orders newest first; the finder sees that and misses the old ascending read", desc(src) && !desc('.order("created_at", { ascending: true }).limit(500)'))
    }

    // ── B3 retention + B5 · the sweep runs when collection is refused
    {
      const pol = scraper.redditRetentionPolicy
      const stateOf = async (audit: Row[]) => scraper.loadRedditLicenseState(memSupabase({ superadmin_audit_log: audit } as never, DB_OPTS as never))
      const live = pol?.(await stateOf(licenseRows({ retention: 30 })), FIX)
      const rev = pol?.(await stateOf(licenseRows({ revokedAt: "2026-12-01T00:00:00.000Z", hours: 48 })), FIX)
      check("deletionPropagationHours · a revoked agreement's policy deletes everything now and is DUE revokedAt + deletionPropagationHours; an in-force one keeps its retention window; no record or an unreadable one yields no policy (the sweep says so)",
        live?.basis === "retention_window" && live.cutoffIso === new Date(FIX.getTime() - 30 * 86_400_000).toISOString() && rev?.basis === "revoked" && rev.cutoffIso === FIX.toISOString() && rev.deletionDueBy === "2026-12-03T00:00:00.000Z"
          && pol?.({ licenses: [], readError: null }, FIX) === null && pol?.({ licenses: [], readError: "x" }, FIX) === null, { live, rev })
      const L = id()
      const mem = memSupabase({
        brokerages: [{ id: B, logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, status: "active", state: "fl", name: "Harbor Fixture Realty" }], subscriptions: [{ id: id(), brokerage_id: B, status: "active" }],
        lead_scraping_markets: [{ id: id(), brokerage_id: B, is_active: true, city: "Pace", state: "FL", zip_codes: ["32571"] }], users: people(), agents: roster(),
        content_topic_sources: [{ id: id(), brokerage_id: B, source_type: "reddit", is_active: true, label: "r/Pensacola", source_config: { subreddit: "Pensacola", window: "week" }, last_run_at: null }],
        content_topic_bank: [], content_topic_uses: [], agent_action_ledger: [], leads: [], contacts: [],
        raw_scraped_leads: [], raw_recruit_prospects: [], platform_prospects: [],
        superadmin_audit_log: licenseRows({ id: L, retention: 30 }),
      } as never, DB_OPTS as never)
      G.__Y10.mem = mem; G.__Y10.connector = []
      const child = { data: { id: "yrb1", title: "First-time buyers: what should we ask about flood insurance before making an offer in Pace?", selftext: "We keep hearing different things about flood zones and insurance quotes near the river.", ups: 412, num_comments: 96, permalink: "/r/Pensacola/comments/yrb1/flood/", over_18: false, stickied: false, url: "https://www.reddit.com/r/Pensacola", created_utc: nowSec() - 2 * 86_400, subreddit: "Pensacola", author: "someone" } }
      G.__Y10.connectorReply = () => ({ ok: true, status: 200, data: { data: { children: [child] } } })
      const GET = fn(redditCron, "GET")
      const run = async () => !GET ? { r: undefined as Row | undefined, threw: `cron absent: ${redditCron.__err ?? ""}` } : drive(async () => withEnv({ CRON_SECRET: "yrb-seam" }, async () => (await GET(new Request("https://guard.invalid/api/cron/content-intel-reddit", { headers: { authorization: "Bearer yrb-seam" } }) as never) as Response).json() as Promise<Row>))
      const old = "2026-01-10T00:00:00.000Z", young = new Date(Date.now() - 3_600_000).toISOString()
      const seed = (created: string, tag: string) => {
        rows(mem, "raw_scraped_leads").push({ id: `rl-${tag}`, source: "reddit_intent", created_at: created }, { id: `rl-fb-${tag}`, source: "facebook_intent", created_at: created })
        rows(mem, "raw_recruit_prospects").push({ id: `rr-${tag}`, source: "reddit_agent_switch", created_at: created })
        rows(mem, "platform_prospects").push({ id: `pp-${tag}`, source: "reddit_os_intent", status: "new", converted_brokerage_id: null, created_at: created }, { id: `pp-contacted-${tag}`, source: "reddit_os_intent", status: "contacted", converted_brokerage_id: null, created_at: created })
      }
      seed(old, "old"); seed(young, "young")
      const first = await run()
      const ids = (t: string) => rows(mem, t).map((r) => r.id)
      const topicsAfterFirst = rows(mem, "content_topic_bank").filter((t) => t.raw_data?.intake?.source_kind === "reddit_thread" && t.status !== "rejected").length
      check("B3 RETENTION · an IN-FORCE agreement: the run stores its topics and the sweep deletes the Reddit-sourced raw rows PAST the window (lead, recruit, prospect) — and only those (a fresh row, another source, a contacted prospect all stay)",
        !first.threw && topicsAfterFirst >= 1 && !ids("raw_scraped_leads").includes("rl-old") && ids("raw_scraped_leads").includes("rl-young") && ids("raw_scraped_leads").includes("rl-fb-old")
          && !ids("raw_recruit_prospects").includes("rr-old") && ids("raw_recruit_prospects").includes("rr-young") && !ids("platform_prospects").includes("pp-old") && ids("platform_prospects").includes("pp-contacted-old") && ids("platform_prospects").includes("pp-young"),
        { threw: first.threw, topics: topicsAfterFirst, leads: ids("raw_scraped_leads"), recruits: ids("raw_recruit_prospects"), prospects: ids("platform_prospects"), retention: first.r?.retention })
      // revoke, then run again: collection stops, deletion does not
      mem.tables.superadmin_audit_log.push({ id: id(), action: "platform.data_license.reddit.revoked", actor_user_id: U_STAFF2, actor_email: null, target_type: "platform_data_license", target_id: L, created_at: "2026-12-07T00:00:00.000Z", details: { license_id: L, reason: "fixture revocation" } })
      G.__Y10.connector = []
      const second = await run()
      G.__Y10.connectorReply = null
      const remainingTopics = rows(mem, "content_topic_bank").filter((t) => t.raw_data?.intake?.source_kind === "reddit_thread" && t.status !== "rejected").length
      check("B5 · a REVOKED agreement: the run still makes ZERO Reddit requests (held) but the retention sweep RUNS — every Reddit-derived topic is retired and the young Reddit rows are deleted too; other sources and contacted prospects stay; the answer says the deletion deadline (revokedAt + deletionPropagationHours)",
        !second.threw && second.r?.held === true && second.r?.requests === 0 && (G.__Y10.connector as Row[]).length === 0 && second.r?.retention?.basis === "revoked" && remainingTopics === 0
          && !ids("raw_scraped_leads").includes("rl-young") && ids("raw_scraped_leads").includes("rl-fb-young") && !ids("raw_recruit_prospects").includes("rr-young") && !ids("platform_prospects").includes("pp-young") && ids("platform_prospects").includes("pp-contacted-young")
          && second.r?.retention?.deletion_due_by === "2026-12-08T00:00:00.000Z" && second.r?.retention?.deletion_overdue === false,
        { threw: second.threw, held: second.r?.held, requests: second.r?.requests, asked: (G.__Y10.connector as Row[]).length, retention: second.r?.retention, remainingTopics, leads: ids("raw_scraped_leads"), prospects: ids("platform_prospects") })
      // no record at all: nothing is deleted and the answer says why
      const bare = memSupabase({ content_topic_sources: [], content_topic_bank: [], raw_scraped_leads: [{ id: "keep", source: "reddit_intent", created_at: old }], raw_recruit_prospects: [], platform_prospects: [], superadmin_audit_log: [], agent_action_ledger: [], brokerages: [], subscriptions: [], lead_scraping_markets: [], users: [], agents: [] } as never, DB_OPTS as never)
      G.__Y10.mem = bare
      const third = await run()
      check("B5 NEGATIVE CONTROL · with NO agreement on record the sweep does not guess a window: it deletes nothing and says so", third.r?.held === true && /nothing was deleted/.test(third.r?.retention?.skipped ?? "") && rows(bare, "raw_scraped_leads").length === 1, { r: third.r ?? third.threw })
    }
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("Reported, trivial fix applied — Box B on a form that offers only one phone channel")
  {
    const cb = sourceOf("app/components/forms/ConsentBoxes.tsx")
    const fixed = (s: string) => /const boxB = phoneBox && \(!offered\.includes\("sms"\) \|\| value\.marketing\.sms === true\) && \(!offered\.includes\("voice"\) \|\| value\.marketing\.voice === true\)/.test(s)
    check("ConsentBoxes · Box B is checked when every OFFERED phone channel is ticked (a texts-only form could never show it checked); the finder sees the fix and misses the old both-required line", fixed(cb) && !fixed("const boxB = value.marketing.sms === true && value.marketing.voice === true"))
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  if (fails.length) console.log(`  failed:\n    ${fails.map((f) => f.slice(0, 140)).join("\n    ")}`)
  console.log(failed === 0 ? `WAVE159_YRB_PASS ${passed}/0` : "WAVE159_YRB_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.log(`  ✗ the guard itself threw — ${(e as Error)?.stack ?? e}`); console.log("WAVE159_YRB_FAIL"); process.exit(1) })
