#!/usr/bin/env tsx
/**
 * scripts/wave159-zb-guard.ts — WAVE 159 · ROUND Z · LANE ZB: a withdrawn face or voice grant stops a live session at its next
 * output boundary (Z16), the five residual unbound recovery rows bound and fault-injected (Z18 / RA13), unknown-outcome provider
 * calls never act twice (Z19), "telephone" in displayed words, and the /api/errors/collect reachability record.
 *
 * DRIVES THE REAL exported doors over scripts/in-memory-supabase.ts, loaded from W159ZB_ROOT (default: this tree), so the same
 * file run against the unfixed tree shows which cases were admitted there:
 *   · POST /api/did/custom-llm (every D-ID Agents turn) and POST /api/live-agent/simli-turn (every Simli turn, relayed in-process
 *     to the same brain) — the model and the Simli speech API are counted stubs;
 *   · lib/orchestrator/internal.ts orchestrateEvent (first and duplicate delivery) and lib/kernel/kernel-reaction-replay.ts
 *     replayFailedOrchestratorReactions (the sweep) over the REAL action ledger;
 *   · POST /api/twiml/whisper-bridge and POST /api/webhooks/stripe/vendor, then lib/kernel/ingress-reconciliation.ts
 *     runIngressReconciliation (the dead-letter replay);
 *   · lib/voice/twilio-outbound.ts ledgerVoiceDial, lib/outcomes/reconciliation-ledger.ts recoverOutcomeUnknownSends and
 *     settleUnknownActions, with a SIMULATED provider that accepts and then times out.
 * SIMULATED AND COUNTED: the model, D-ID / Simli speech, the telephone carrier's signature check and credentials, the payment
 * provider's signature check, platform-staff notifications. No live database, no provider call, no message sent, no money moved.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-zb-guard.ts
 * Red at base:  W159ZB_ROOT=<unfixed tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-zb-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, relative } from "node:path"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159ZB_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 90)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const src = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__ZB = {
  mem: null as MemClient | null, user: null as Row | null, model: 0, simliSpeech: 0, relay: 0, react: {} as Record<string, number>,
  throwOn: {} as Record<string, boolean>, realReact: false, staff: 0, stripeEvent: null as any, stripeSigner: { ownerType: "platform", ownerId: "platform" },
}
const S = "globalThis.__ZB"
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/supabase/server.ts": `export async function createClient(){ const s = ${S}.mem; return new Proxy(s, { get(t, p) { if (p === 'auth') return { getUser: async () => ({ data: { user: ${S}.user }, error: null }) }; return t[p] } }) }; export { createClient as createServerClient }`,
  "lib/errors/collect-error.ts": "export async function collectError(){ return null }; export function collectErrorSync(){ return null }",
  "lib/vendor-governance/usage-logger.ts": "export async function logVendorUsage(){ return { ok: true } }",
  "lib/notifications/platform-staff.ts": `export async function notifyPlatformStaff(){ ${S}.staff++; return { ok: true } }`,
}
// A reaction stub: counted, and throws mid-reaction while its fault flag is set (RA13 fault injection). With `realReact` set it runs
// the REAL reaction (its own autonomy decision and egress) — the pause-inside-the-replay-window proof drives that.
const reaction = (name: string, real: string) => `import * as __R_${name} from ${JSON.stringify(pathToFileURL(join(ROOT, real)).href)};
  export async function ${name}(...a){ ${S}.react['${name}'] = (${S}.react['${name}'] ?? 0) + 1; if (${S}.realReact) return __R_${name}.${name}(...a); if (${S}.throwOn['${name}']) throw new Error('SIMULATED mid-reaction failure'); return { success: true } }`
const OVERRIDE: Record<string, string> = {
  "lib/ai/models.ts": `export function selectModelForTask(){ return { model: 'fixture-model' } }
    export async function streamTextRouted(){ ${S}.model++; return { textStream: (async function*(){ yield 'SIMULATED reply' })() } }`,
  "lib/ai-isa/brand-voice-prompt.ts": "export async function loadBrandVoicePrompt(){ return { systemBlock: '' } }",
  "lib/ai-isa/brand-playbook-context.ts": "export async function loadBrandPlaybookContext(){ return null }",
  "lib/kernel/conversation-memory.ts": "export async function loadContactMemoryForPrompt(){ return null }",
  "lib/ai-isa/batchdata-isa-tools.ts": "export async function batchDataIsaTools(){ return {} }",
  "lib/external/rentcast-ai-tools.ts": "export async function rentCastMcpTools(){ return {} }",
  "lib/ai-isa/customer-context-tools.ts": "export async function buildCustomerFreeTools(){ return {} }",
  "lib/managers/autonomy-gate.ts": "export async function resolveAgentAuthorityLevel(){ return 'L1' }",
  "lib/billing/billing-access.ts": "export async function mayUseAndAfford(){ return { allowed: true } }",
  "lib/kernel/immediate-operations.ts": "export async function reportOperationOutcome(){ return { ok: true } }",
  "lib/portal/journey-event-handlers.ts": `${reaction("reactToJourneyStageCompleted", "lib/portal/journey-event-handlers.ts")}; ${reaction("reactToJourneyAllTasksDone", "lib/portal/journey-event-handlers.ts")}`,
  "lib/video/video-event-reactions.ts": reaction("reactToVideoScriptApproved", "lib/video/video-event-reactions.ts"),
  "lib/voice/twilio-tenancy.ts": "export async function resolveTenantTwilioCreds(_s, b){ return b ? { authToken: 'SIMULATED-token-' + b, accountSid: 'AC-SIMULATED' } : null }",
  "lib/voice/twilio-voice.ts": "export function validateTwilioSignature(tok, _u, _p, sig){ return typeof tok === 'string' && sig === 'SIMULATED-VALID-' + tok }",
  "lib/billing/stripe-webhook-secrets.ts": `export async function verifyStripeWebhook(){ const e = ${S}.stripeEvent; return e ? { status: 'verified', event: e, ...${S}.stripeSigner } : { status: 'unverified', message: 'SIMULATED' } }`,
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
function aliasPath(rel: string): string | null {
  const bases = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const rep = Object.keys(REPLACE).find((k) => path === realUrl(k))
    if (rep) return { url: dataUrl(REPLACE[rep]), shortCircuit: true }
    const ov = Object.keys(OVERRIDE).find((k) => path === realUrl(k))
    if (ov) return { url: dataUrl(`export * from ${JSON.stringify(realUrl(ov))}; ${OVERRIDE[ov]}`), shortCircuit: true }
    return r
  },
})
const APP_URL = "https://app.example.test"
let LLM_POST: ((r: any) => Promise<Response>) | null = null
G.fetch = async (url: string, init?: any) => {
  const u = String(url)
  // The Simli relay calls the ONE brain over HTTP; here it reaches the same exported handler in-process.
  if (u === `${APP_URL}/api/did/custom-llm` && LLM_POST) { G.__ZB.relay++; return LLM_POST(new Request(u, init) as any) }
  if (/simli/i.test(u)) { G.__ZB.simliSpeech++; throw new Error("SIMULATED: Simli is never called by this guard") }
  throw new Error(`SIMULATED: no network in the ZB guard (${u})`)
}
process.env.NEXT_PUBLIC_APP_URL = APP_URL
process.env.DID_CUSTOM_LLM_KEY = "SIMULATED-custom-llm-key"
process.env.AI_GATEWAY_API_KEY = "SIMULATED-gateway-key"
for (const k of ["ELEVENLABS_API_KEY", "SIMLI_API_KEY", "DID_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "RESEND_API_KEY", "STRIPE_SECRET_KEY"]) delete process.env[k]
// The clone path asks that the platform's ElevenLabs connection EXISTS (a configured key); a simulated value says so. Nothing can
// reach ElevenLabs: every URL but the in-process brain throws in the fetch stub above.
process.env.ELEVENLABS_API_KEY = "SIMULATED-elevenlabs-key"
process.on("unhandledRejection", () => { /* fire-and-forget echoes; fatal to nothing */ })

const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`  (load ${p} failed: ${(e as Error).message.slice(0, 200)})`); return {} } }
const quiet = async <T,>(fn: () => Promise<T> | T): Promise<Awaited<T>> => {
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; body: any; threw: string | null }> {
  try { const r = await quiet(fn); const body = r && typeof r.json === "function" ? await r.clone().json().catch(() => null) : null; return { r, body, threw: null } }
  catch (e) { return { r: undefined, body: null, threw: (e as Error)?.message ?? String(e) } }
}
const drain = async (res: any) => { if (res instanceof Response && res.body && res.status === 200) await res.clone().text().catch(() => ""); return res }

/** The ledger's table as the live one behaves: idempotency_key UNIQUE, attempts NOT NULL DEFAULT 1 (scripts/kernel-reaction-replay-guard.ts). */
function withLedgerShape(mem: MemClient): MemClient {
  const orig = (mem as any).from.bind(mem)
  ;(mem as any).from = (t: string) => {
    const b: any = orig(t)
    if (t === "agent_action_ledger") { const ins = b.insert.bind(b); b.insert = (p: any, o?: any) => ins(Array.isArray(p) ? p.map((r) => ({ attempts: 1, ...r })) : { attempts: 1, ...p }, o) }
    if (G.__ZB.fail?.[t]) {
      // FAULT INJECTION: every access of this table is refused the way PostgREST refuses (a resolved error, never a throw).
      const refused: any = new Proxy(() => {}, { get: (_x, p) => p === "then" ? (res: any) => res({ data: null, error: { message: `SIMULATED refusal on ${t}`, code: "57014" } }) : () => refused })
      return refused
    }
    return b
  }
  return mem
}
const mkMem = (seed: Record<string, Row[]>, opts: Record<string, unknown> = {}) =>
  withLedgerShape(memSupabase({ agent_action_ledger: [], self_heal_events: [], ingress_dead_letters: [], ...seed },
    { uuidIds: true, stampCreatedAt: true, unique: { agent_action_ledger: [["idempotency_key"]] }, ...opts }))

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const T1 = "11111111-0000-4000-8000-0000000000b1", T2 = "11111111-0000-4000-8000-0000000000b2"
const AGENT = "cccccccc-0000-4000-8000-0000000000b1", AGENT_USER = "aaaaaaaa-0000-4000-8000-0000000000b1"
const AGENT_B = "cccccccc-0000-4000-8000-0000000000b2", AGENT_B_USER = "aaaaaaaa-0000-4000-8000-0000000000b2"
const TWIN = "dddddddd-0000-4000-8000-0000000000b1", TWIN_B = "dddddddd-0000-4000-8000-0000000000b2"
const C = "f0000000-0000-4000-8000-0000000000b1", E = "e0000000-0000-4000-8000-0000000000b1"
const LS_PORTAL = "a0000000-0000-4000-8000-0000000000b1", LS_EMBED = "a0000000-0000-4000-8000-0000000000b2", LS_SIMLI = "a0000000-0000-4000-8000-0000000000b3"
const FACE = `presenter-${TWIN}`, FACE_B = `presenter-${TWIN_B}`
const STOCK = "21m00Tcm4TlvDq8ikWAM" // an ElevenLabs catalogue voice: no clone consent in play
const CLONE = "clone-voice-zb-0001"
const HOST = "www.agent-zb.example"
const RUN = Date.now()
const at = (minutes: number) => new Date(RUN + minutes * 60_000).toISOString()
const GRANT_V = /version: "(twin-grant-[^"]+)"/.exec(stripComments(src("lib/did/contract.ts")))?.[1] ?? "twin-grant-absent-at-this-root"
// The provider path a usable clone consent names (ElevenLabs PVC, verified by the owner in their own account) — read from the table.
const PVC_V = /provider: "elevenlabs", product: "pvc", version: "([^"]+)"/.exec(stripComments(src("lib/did/contract.ts")))?.[1] ?? "pvc-absent-at-this-root"
const CHANNELS = ["in_app", "client_portal", "email", "text_message", "phone_inbound", "phone_outbound", "website_embed", "social_post", "print_qr_page"]
/** The consent row the ONE writer stores (lib/did/voice-consent.ts) — a face-only row (no voice) or a voice row (no face). */
function consent(o: { id: string; tenant?: string; agent?: string; user?: string; face?: string | null; voice?: string | null; revokedAt?: string | null; expiresAt?: string | null; uses?: string[] }): Row {
  const user = o.user ?? AGENT_USER
  return {
    id: o.id, brokerage_id: o.tenant ?? T1, agent_id: o.agent ?? AGENT, elevenlabs_voice_id: o.voice ?? null, consent_version: o.voice ? "voice-consent-zb" : "voice-consent-face-only",
    wording_status: "pending_owner_counsel_approval", consented_by_user_id: user, consented_at: at(-24 * 60), source: "confirmation",
    revoked_at: o.revokedAt ?? null, revoked_by_user_id: o.revokedAt ? user : null, voice_owner_user_id: user,
    allowed_uses: o.uses ?? ["live_avatar_agent"], expires_at: o.expiresAt ?? null,
    twin_grant: { grantVersion: GRANT_V, channels: CHANNELS, domains: [HOST], recipientClasses: ["public", "client", "lead"], scriptClasses: ["model_generated"],
      identity: { method: "authenticated_session", userId: user }, recordingMethod: "grantor_in_app_click", recordedByUserId: user,
      device: { ip: "203.0.113.9", userAgent: "SIMULATED-UA/1.0 (wave159-zb guard)", noticeVersion: GRANT_V }, evidenceNote: null },
    evidence_sha256: "f".repeat(64), likeness_ids: o.face ? [o.face] : [],
    ...(o.voice ? { provider: "elevenlabs", provider_product: "pvc", challenge_kind: "provider_generated_challenge", challenge_version: PVC_V,
      provider_verification_status: "verified", provider_verified_voice_id: o.voice, clone_account: "voice_owner_own_account",
      provider_response: { simulated: "SIMULATED provider verification — no provider was called" } } : {}),
  }
}
function brainWorld(o: { voice?: string; consents?: Row[]; embedMeta?: Row; refuse?: Record<string, string>; extraTwin?: Row[] } = {}): MemClient {
  const voice = o.voice ?? STOCK
  return mkMem({
    brokerages: [{ id: T1, plan_tier: "brokerage", name: "Harbor Homes" }, { id: T2, plan_tier: "brokerage", name: "Bayview" }],
    users: [{ id: AGENT_USER, brokerage_id: T1, user_type: "agent" }, { id: AGENT_B_USER, brokerage_id: T2, user_type: "agent" }],
    agents: [{ id: AGENT, user_id: AGENT_USER, brokerage_id: T1, voice_id: null, is_active: true }, { id: AGENT_B, user_id: AGENT_B_USER, brokerage_id: T2, voice_id: null, is_active: true }],
    contacts: [{ id: C, contact_id: C, brokerage_id: T1, agent_id: AGENT, first_name: "Pat", last_name: "Harbor" }],
    agent_avatar_assets: [
      { id: TWIN, agent_id: AGENT, brokerage_id: T1, did_avatar_id: FACE, voice_id: voice, status: "ready", approval_status: "approved", is_default: true, label: "Agent", personality: null, greeting: null },
      { id: TWIN_B, agent_id: AGENT_B, brokerage_id: T2, did_avatar_id: FACE_B, voice_id: STOCK, status: "ready", approval_status: "approved", is_default: true, label: "Agent B", personality: null, greeting: null },
      ...(o.extraTwin ?? []),
    ],
    agent_voice_profiles: voice === CLONE ? [{ id: "vp-1", agent_id: AGENT, brokerage_id: T1, elevenlabs_voice_id: CLONE, training_status: "ready", is_default: true, did_avatar_id: null }] : [],
    embed_widgets: [{ id: "w-1", public_id: "pub-1", brokerage_id: T1, agent_id: AGENT, team_id: null, default_twin_id: TWIN, allowed_domains: [`https://${HOST}`], is_active: true }],
    embed_sessions: [{ id: E, brokerage_id: T1, embed_widget_id: "w-1", contact_id: null, ended_at: null, origin: `https://${HOST}`,
      metadata: { origin_proof: `verified:${HOST}`, twin_id: TWIN, live_session_id: LS_EMBED, ...(o.embedMeta ?? {}) } }],
    live_agent_sessions: [
      { id: LS_PORTAL, brokerage_id: T1, agent_id: AGENT, contact_id: C, surface: "portal", provider: "did", status: "active", started_at: at(-3), last_seen_at: at(0), metadata: {} },
      { id: LS_EMBED, brokerage_id: T1, agent_id: AGENT, contact_id: null, surface: "embed", provider: "did", status: "active", started_at: at(-3), last_seen_at: at(0), metadata: {} },
      { id: LS_SIMLI, brokerage_id: T1, agent_id: AGENT, contact_id: null, surface: "embed", provider: "simli", status: "active", started_at: at(-3), last_seen_at: at(0), metadata: {} },
    ],
    agent_voice_consents: o.consents ?? [consent({ id: "fg-1", face: FACE })],
    vendor_usage_tracking: [], ai_identity_profiles: [], ai_isa_settings: [], usage_logs: [],
  }, o.refuse ? { refuse: o.refuse } : {})
}
const turn = (content: string) => new Request(`${APP_URL}/api/did/custom-llm`, { method: "POST", headers: { "content-type": "application/json", authorization: `Basic ${Buffer.from("d-id:SIMULATED-custom-llm-key").toString("base64")}` }, body: JSON.stringify({ model: "x", messages: [{ role: "user", content }] }) }) as any
const PORTAL = `[[CTX:contactId=${C}]] when is my next showing?`
const EMBED = `[[CTX:embedSessionId=${E}]] is the Elm house still available?`
const resetBrain = (m: MemClient) => { Object.assign(G.__ZB, { mem: m, model: 0, simliSpeech: 0, relay: 0 }) }
const row = (t: string, id: string) => (G.__ZB.mem as MemClient).tables[t]?.find((r) => r.id === id)

async function main() {
  // ════ Z16 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("Z16 — a withdrawn face or voice grant stops a live session at its next output boundary (custom-LLM, D-ID Agents, Simli)")
  const llm = await load("app/api/did/custom-llm/route.ts")
  LLM_POST = typeof llm.POST === "function" ? llm.POST : null
  check("[load] the custom-llm brain exports POST", !!LLM_POST)
  if (LLM_POST) {
    const LLM = LLM_POST
    const say = async (m: MemClient, content: string) => { resetBrain(m); return drive(async () => drain(await LLM(turn(content)))) }
    const refusedClean = (d: { r: any; body: any }) => d.r?.status === 403 && G.__ZB.model === 0 && d.body?.terminated === true
      && typeof d.body?.error === "string" && !/[a-z]+_[a-z]+/.test(d.body.error) && !/withdr|consent|grant|likeness/i.test(d.body.error)

    // REV-7 positive control: an intact grant proceeds (portal and website).
    const p1 = await say(brainWorld(), PORTAL)
    check("Z16 POSITIVE an INTACT face grant (stock voice) — the portal turn proceeds: 200, the model is reached once",
      p1.r?.status === 200 && G.__ZB.model === 1, { status: p1.r?.status, body: p1.body, model: G.__ZB.model, threw: p1.threw })
    const p2 = await say(brainWorld(), EMBED)
    check("Z16 POSITIVE an INTACT face grant naming the site the session was minted for — the website turn proceeds: 200, model 1",
      p2.r?.status === 200 && G.__ZB.model === 1, { status: p2.r?.status, body: p2.body, model: G.__ZB.model, threw: p2.threw })

    // REV-1: face withdrawn mid-session (portal) — RED AT BASE.
    const m1 = brainWorld({ consents: [consent({ id: "fg-1", face: FACE, revokedAt: at(-1) })] })
    const n1 = await say(m1, PORTAL)
    check("Z16 NEGATIVE (RED AT BASE) the twin's owner WITHDREW the FACE grant mid-session — the next PORTAL turn refuses: 403, zero model calls, nothing spoken",
      n1.r?.status === 403 && G.__ZB.model === 0, { status: n1.r?.status, body: n1.body, model: G.__ZB.model })
    const lsP = row("live_agent_sessions", LS_PORTAL)
    check("Z16 NEGATIVE the refused portal session is TERMINATED with its reason (status ended, terminated_reason on the row, billed to now)",
      lsP?.status === "ended" && lsP?.metadata?.terminated_reason === "likeness_not_allowed" && typeof lsP?.ended_at === "string", lsP)
    check("Z16 NEGATIVE the refusal is neutral and non-portraying: plain English, no internal code, no reason that belongs to the twin's owner, no persona text (REV-8)",
      refusedClean(n1), n1.body)
    // REV-9 sticky: the grant comes back, the session stays ended.
    ;(m1.tables.agent_voice_consents[0] as Row).revoked_at = null
    resetBrain(m1); const n1b = await drive(async () => drain(await LLM(turn(PORTAL))))
    check("Z16 NEGATIVE termination is STICKY: the next turn after the end is refused even if the grant row is restored (no active portal session): 403, model 0",
      n1b.r?.status === 403 && G.__ZB.model === 0, { status: n1b.r?.status, body: n1b.body })

    // Face withdrawn on the WEBSITE — RED AT BASE; the embed session and its metering row are both ended.
    const m2 = brainWorld({ consents: [consent({ id: "fg-1", face: FACE, revokedAt: at(-1) })] })
    const n2 = await say(m2, EMBED)
    check("Z16 NEGATIVE (RED AT BASE) face grant withdrawn — the next WEBSITE turn refuses: 403 terminated, zero model calls",
      refusedClean(n2), { status: n2.r?.status, body: n2.body, model: G.__ZB.model })
    check("Z16 NEGATIVE the website session is ENDED (ended_at + terminated_reason) and the metering row the door recorded on it is closed",
      !!row("embed_sessions", E)?.ended_at && row("embed_sessions", E)?.metadata?.terminated_reason === "likeness_not_allowed" && row("live_agent_sessions", LS_EMBED)?.status === "ended",
      { embed: row("embed_sessions", E), live: row("live_agent_sessions", LS_EMBED) })
    resetBrain(m2); const n2b = await drive(async () => drain(await LLM(turn(EMBED))))
    check("Z16 NEGATIVE an ENDED website session takes no further turn (403 session_ended, model 0)", n2b.r?.status === 403 && G.__ZB.model === 0 && n2b.body?.refused === "session_ended", n2b.body)

    // REV-3 expiry, REV-4 scope loss.
    const n3 = await say(brainWorld({ consents: [consent({ id: "fg-1", face: FACE, expiresAt: at(-5) })] }), PORTAL)
    check("Z16 NEGATIVE (RED AT BASE) a face grant that EXPIRED mid-session stops the next turn: 403 terminated, model 0", refusedClean(n3), { status: n3.r?.status, body: n3.body })
    const n4 = await say(brainWorld({ consents: [consent({ id: "fg-1", face: FACE, uses: ["marketing_video"] })] }), PORTAL)
    check("Z16 NEGATIVE (RED AT BASE) SCOPE LOSS — a face grant that no longer names live_avatar_agent stops the next turn: 403 terminated, model 0", refusedClean(n4), { status: n4.r?.status, body: n4.body })

    // REV-5: another tenant's grant never satisfies (same face id, a LIVE grant recorded in T2). Two shapes: this tenant's own grant
    // was withdrawn (the T2 row must not revive it), and a website (which needs a grant row) whose only grant row is T2's.
    const t2Grant = consent({ id: "fg-x", tenant: T2, agent: AGENT_B, user: AGENT_B_USER, face: FACE })
    const n5 = await say(brainWorld({ consents: [consent({ id: "fg-1", face: FACE, revokedAt: at(-1) }), t2Grant] }), PORTAL)
    check("Z16 NEGATIVE (RED AT BASE) ANOTHER TENANT's live grant for the same face id never revives this tenant's WITHDRAWN one: the portal turn refuses, 403, model 0",
      refusedClean(n5), { status: n5.r?.status, body: n5.body })
    const n5w = await say(brainWorld({ consents: [t2Grant] }), EMBED)
    check("Z16 NEGATIVE (RED AT BASE) a WEBSITE turn whose only grant row for the face is ANOTHER TENANT's is refused (a website needs this tenant's grant naming it): 403, model 0",
      refusedClean(n5w), { status: n5w.r?.status, body: n5w.body })
    const n5b = await say(brainWorld({ embedMeta: { twin_id: TWIN_B } }), EMBED)
    check("Z16 NEGATIVE (Z23) a website session whose record names ANOTHER tenant's twin is refused — the twin is read in the session's tenant only: 403, model 0",
      n5b.r?.status === 403 && G.__ZB.model === 0, { status: n5b.r?.status, body: n5b.body })

    // REV-6: an unreadable grant ledger fails closed.
    const n6 = await say(brainWorld({ refuse: { agent_voice_consents: "SIMULATED: permission denied" } }), PORTAL)
    check("Z16 NEGATIVE an UNREADABLE grant ledger fails CLOSED: the turn refuses (403, model 0), never 'nobody checked → fine'", n6.r?.status === 403 && G.__ZB.model === 0, { status: n6.r?.status, body: n6.body })

    // REV-2 voice-only, and face-only withdrawal with a cloned voice.
    const voiceRow = (revokedAt: string | null) => consent({ id: "vc-1", voice: CLONE, revokedAt })
    const cp = await say(brainWorld({ voice: CLONE, consents: [voiceRow(null), consent({ id: "fg-1", face: FACE })] }), PORTAL)
    check("Z16 POSITIVE a CLONED voice with both its voice consent and its face grant intact proceeds: 200, model 1", cp.r?.status === 200 && G.__ZB.model === 1, { status: cp.r?.status, body: cp.body, threw: cp.threw })
    const vOnly = await say(brainWorld({ voice: CLONE, consents: [voiceRow(at(-1)), consent({ id: "fg-1", face: FACE })] }), PORTAL)
    check("Z16 NEGATIVE VOICE-ONLY withdrawal (face grant intact) stops the next turn: 403 terminated, model 0", refusedClean(vOnly), { status: vOnly.r?.status, body: vOnly.body })
    const fOnly = await say(brainWorld({ voice: CLONE, consents: [voiceRow(null), consent({ id: "fg-1", face: FACE, revokedAt: at(-1) })] }), PORTAL)
    check("Z16 NEGATIVE (RED AT BASE) FACE-ONLY withdrawal (voice consent intact) stops the next turn: 403 terminated, model 0", refusedClean(fOnly), { status: fOnly.r?.status, body: fOnly.body })

    // REV-10: the Simli leg — the relay reaches the same brain; nothing is spoken and the Simli row is closed.
    const st = await load("app/api/live-agent/simli-turn/route.ts")
    const md = await load("lib/did/live-session-metering.ts")
    if (typeof st.POST === "function") {
      // Positive control first: an intact grant — the relay's auth shape (`<key>:`) is accepted, the brain answers, a reply comes back.
      const sp = brainWorld({ embedMeta: { live_session_id: LS_SIMLI, face_render_provider: "simli" } })
      resetBrain(sp)
      const simliOk = () => new Request(`${APP_URL}/api/live-agent/simli-turn`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.76" }, body: JSON.stringify({ liveSessionId: LS_SIMLI, embedSessionId: E, text: "hello?" }) }) as any
      const s0 = await drive(() => st.POST(simliOk()))
      check("Z16 POSITIVE (RED AT BASE) the SIMLI turn with an INTACT grant reaches the brain through the relay's own auth shape and returns a reply: 200, relay 1, model 1, no Simli call",
        s0.r?.status === 200 && typeof s0.body?.reply === "string" && G.__ZB.relay === 1 && G.__ZB.model === 1 && G.__ZB.simliSpeech === 0, { status: s0.r?.status, body: s0.body, relay: G.__ZB.relay, model: G.__ZB.model })
      const sm = brainWorld({ consents: [consent({ id: "fg-1", face: FACE, revokedAt: at(-1) })], embedMeta: { live_session_id: LS_SIMLI, face_render_provider: "simli" } })
      resetBrain(sm)
      const simliPost = () => new Request(`${APP_URL}/api/live-agent/simli-turn`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.77" }, body: JSON.stringify({ liveSessionId: LS_SIMLI, embedSessionId: E, text: "hello?" }) }) as any
      const s1 = await drive(() => st.POST(simliPost()))
      check("Z16 NEGATIVE (RED AT BASE) the SIMLI turn after a face withdrawal is TERMINAL: 403 terminated (not a retried 502), the brain reached once, model 0, no Simli speech issued",
        s1.r?.status === 403 && s1.body?.terminated === true && G.__ZB.relay === 1 && G.__ZB.model === 0 && G.__ZB.simliSpeech === 0, { status: s1.r?.status, body: s1.body, relay: G.__ZB.relay, model: G.__ZB.model })
      const reopened = typeof md.resolveOpenSimliSession === "function" ? await md.resolveOpenSimliSession(sm, LS_SIMLI) : { ok: true }
      check("Z16 NEGATIVE the Simli row is closed, so the voice leg (the one Simli resolver /api/internal/voice-tts shares) refuses it too",
        row("live_agent_sessions", LS_SIMLI)?.status === "ended" && reopened.ok === false, { row: row("live_agent_sessions", LS_SIMLI), reopened })
    } else check("[load] the simli-turn relay exports POST", false)
  }

  // DG-02: the presell send, chapter render and card paths still ask the twin's grant at the moment of use.
  const presell = stripComments(src("lib/listing-presentation/presell-policy.ts")), drip = stripComments(src("lib/listing-presentation/section-drip.ts"))
  const dripCalls = (drip.match(/\bP\.readTwinGrantAtSend\s*\(/g) ?? []).length
  check("Z16 DG-02 the presell send reads the twin grant at send (readTwinGrantAtSend → checkTwinGrant), and the chapter render and card branches of the drip each call it",
    /export\s+async\s+function\s+readTwinGrantAtSend\b[\s\S]{0,1200}?\bcheckTwinGrant\s*\(/.test(presell) && dripCalls >= 2, { dripCalls })
  check("Z16 DG-02 POSITIVE CONTROL the finder sees a call in a specimen and not in a comment",
    (stripComments("// P.readTwinGrantAtSend(x)\nconst a = 1").match(/\bP\.readTwinGrantAtSend\s*\(/g) ?? []).length === 0 && (stripComments("await P.readTwinGrantAtSend(x)").match(/\bP\.readTwinGrantAtSend\s*\(/g) ?? []).length === 1)

  // ════ Z18 / RA13 ══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("Z18 / RA13 — the five residual unbound recovery rows: bound, fault-injected (throw mid-reaction, duplicate, out-of-order), visible")
  const orch = await load("lib/orchestrator/internal.ts")
  const replay = await load("lib/kernel/kernel-reaction-replay.ts")
  const ledger = await load("lib/kernel/action-ledger.ts")
  const NOW_SWEEP = new Date(RUN + 2 * 3_600_000)
  const life = (id: string, type: string, o: Row = {}): Row => ({ id, brokerage_id: T1, event_type: type, entity_type: "contact", entity_id: C, metadata: { contactId: C }, actor_user_id: null, source: "system", created_at: at(-10), ...o })
  const ev = (id: string, type: string): Row => ({ id, brokerage_id: T1, event_type: type, payload: { contactId: C }, source: "system", created_at: at(-10) })
  const ORCH_ROWS: Array<[string, string]> = [["journey.all_tasks_done", "reactToJourneyAllTasksDone"], ["journey.stage_completed", "reactToJourneyStageCompleted"], ["video.script_approved", "reactToVideoScriptApproved"]]
  if (typeof orch.orchestrateEvent === "function") {
    let i = 0
    for (const [type, fn] of ORCH_ROWS) {
      const id = `00000000-0000-4000-8000-00000000${String(++i).padStart(4, "0")}`
      const om = mkMem({ lifecycle_events: [life(id, type)], events: [], event_processing_log: [] })
      Object.assign(G.__ZB, { mem: om, react: {}, throwOn: { [fn]: true } })
      await quiet(() => orch.orchestrateEvent(ev(id, type)))
      const rec = () => om.tables.agent_action_ledger.find((r) => r.idempotency_key === `orchestrator_reaction:${id}`)
      check(`RA13 NEGATIVE (RED AT BASE) ${type}: a THROW mid-reaction leaves a FAILED receipt keyed by the lifecycle event (not a log line that is lost)`,
        G.__ZB.react[fn] === 1 && rec()?.status === "failed" && rec()?.action === `orchestrator.reaction.${type.replace(".", "__")}`, { react: G.__ZB.react[fn], rec: rec() })
      // The sweep re-drives it once the fault clears (age the receipt past the grace window first).
      G.__ZB.throwOn = {}
      if (rec()) { rec()!.updated_at = at(-60); rec()!.created_at = at(-60) }
      const sw = typeof replay.replayFailedOrchestratorReactions === "function" ? await quiet(() => replay.replayFailedOrchestratorReactions(T1, om, { now: NOW_SWEEP })) : null
      check(`RA13 POSITIVE ${type}: the health-lane sweep re-drives the failed reaction with its ORIGINAL event — reacted again once, receipt executed, healed in self_heal_events`,
        !!sw && sw.reaped === 1 && G.__ZB.react[fn] === 2 && rec()?.status === "executed" && om.tables.self_heal_events.some((h) => h.action === "replay_orchestrator_reaction" && h.outcome === "healed"),
        { sw, react: G.__ZB.react[fn], rec: rec() })
      // DUPLICATE delivery of the same event after it landed: replays the first outcome, never reacts a third time.
      await quiet(() => orch.orchestrateEvent(ev(id, type)))
      check(`RA13 NEGATIVE ${type}: a DUPLICATE delivery after it landed replays the receipt — the reaction is not run again`,
        G.__ZB.react[fn] === 2 && rec()?.status === "executed" && om.tables.agent_action_ledger.filter((r) => r.idempotency_key === `orchestrator_reaction:${id}`).length === 1,
        { react: G.__ZB.react[fn], rec: rec() })
    }
    // BOUNDED: a reaction that never succeeds is re-claimed a bounded number of times, then loop-stopped and handed to a person.
    const bid = "00000000-0000-4000-8000-000000000099"
    const bm = mkMem({ lifecycle_events: [life(bid, "journey.stage_completed")], events: [], event_processing_log: [] })
    Object.assign(G.__ZB, { mem: bm, react: {}, throwOn: { reactToJourneyStageCompleted: true } })
    await quiet(() => orch.orchestrateEvent(ev(bid, "journey.stage_completed")))
    const brec = () => bm.tables.agent_action_ledger.find((r) => r.idempotency_key === `orchestrator_reaction:${bid}`)
    for (let k = 0; k < 5 && typeof replay.replayFailedOrchestratorReactions === "function"; k++) {
      if (brec()) { brec()!.updated_at = at(-60); brec()!.created_at = at(-60) }
      await quiet(() => replay.replayFailedOrchestratorReactions(T1, bm, { now: NOW_SWEEP }))
    }
    const cap = Number(ledger.LEDGER_FAILURE_LOOP_CAP ?? 3)
    check(`RA13 NEGATIVE a reaction that fails EVERY time is bounded: it runs at most ${cap} times (the ledger's loop cap), then the receipt is loop_stopped and the sweep escalates it to a person (self_heal_events escalated)`,
      (G.__ZB.react.reactToJourneyStageCompleted ?? 0) === cap && brec()?.outcome === ledger.LEDGER_LOOP_STOPPED && bm.tables.self_heal_events.some((h) => h.action === "replay_orchestrator_reaction" && h.outcome === "escalated"),
      { runs: G.__ZB.react.reactToJourneyStageCompleted, rec: brec(), heals: bm.tables.self_heal_events.map((h) => h.outcome) })
    // OUT OF ORDER: the receipt's lifecycle row now says another event type (re-typed / replaced) — refused, never repaired.
    const oid = "00000000-0000-4000-8000-000000000098"
    const om2 = mkMem({ lifecycle_events: [life(oid, "journey.all_tasks_done")], events: [], event_processing_log: [] })
    Object.assign(G.__ZB, { mem: om2, react: {}, throwOn: { reactToJourneyAllTasksDone: true } })
    await quiet(() => orch.orchestrateEvent(ev(oid, "journey.all_tasks_done")))
    G.__ZB.throwOn = {}
    const orec = om2.tables.agent_action_ledger.find((r) => r.idempotency_key === `orchestrator_reaction:${oid}`)
    if (orec) { orec.updated_at = at(-60); orec.created_at = at(-60) }
    om2.tables.lifecycle_events[0].event_type = "journey.stage_completed"
    const osw = typeof replay.replayFailedOrchestratorReactions === "function" ? await quiet(() => replay.replayFailedOrchestratorReactions(T1, om2, { now: NOW_SWEEP })) : null
    check("RA13 NEGATIVE OUT-OF-ORDER: a failed receipt whose lifecycle row no longer matches its event type is refused (event_type_mismatch) — nothing is re-run on a guess",
      !!osw && osw.skipped.some((s: Row) => s.reason === "event_type_mismatch") && (G.__ZB.react.reactToJourneyAllTasksDone ?? 0) === 1, { osw, react: G.__ZB.react })
    check("RA13 NEGATIVE another tenant's failed receipt is never read by this tenant's sweep",
      !!(typeof replay.replayFailedOrchestratorReactions === "function" && (await quiet(() => replay.replayFailedOrchestratorReactions(T2, om2, { now: NOW_SWEEP }))).scanned === 0))
    // PAUSE INSIDE THE REPLAY WINDOW (punch list P2): the REAL journey reaction — its own autonomy decision and the portal egress.
    // The first delivery's post is REFUSED (a failed receipt); then platform staff PAUSE the tenant's autonomy before the sweep. The
    // replay re-decides at replay time and posts nothing. Positive control: the same failure with no pause — the replay posts ONCE.
    const gate = await load("lib/managers/autonomy-gate.ts")
    for (const paused of [false, true]) {
      const pid = paused ? "00000000-0000-4000-8000-000000000097" : "00000000-0000-4000-8000-000000000096"
      const meta = { contact_id: C, stage_name: "Under Contract" }
      const pm = mkMem({
        lifecycle_events: [life(pid, "journey.stage_completed", { metadata: meta })], events: [], event_processing_log: [],
        contacts: [{ id: C, contact_id: C, brokerage_id: T1, agent_id: AGENT }], agents: [{ id: AGENT, user_id: AGENT_USER, brokerage_id: T1, is_active: true }],
        client_portal_messages: [], feature_access_overrides: [],
      })
      Object.assign(G.__ZB, { mem: pm, react: {}, throwOn: {}, realReact: true, fail: { client_portal_messages: true } })
      gate.__clearAutonomyCache?.()
      await quiet(() => orch.orchestrateEvent({ ...ev(pid, "journey.stage_completed"), payload: meta }))
      const prec = () => pm.tables.agent_action_ledger.find((r) => r.idempotency_key === `orchestrator_reaction:${pid}`)
      const failedFirst = prec()?.status === "failed" && pm.tables.client_portal_messages.length === 0
      G.__ZB.fail = {}
      if (paused) {
        pm.tables.feature_access_overrides.push({ id: "fao-zb-1", brokerage_id: T1, feature_key: "autonomy", user_id: null, team_id: null, override_type: "disable", disabled_reason: "SIMULATED: paused by platform staff", created_at: at(1) })
        gate.__clearAutonomyCache?.()
      }
      if (prec()) { prec()!.updated_at = at(-60); prec()!.created_at = at(-60) }
      const psw = typeof replay.replayFailedOrchestratorReactions === "function" ? await quiet(() => replay.replayFailedOrchestratorReactions(T1, pm, { now: NOW_SWEEP })) : null
      const posted = pm.tables.client_portal_messages.length
      const held = pm.tables.agent_action_ledger.some((r) => r.action === "portal.journey.stage_completed" && r.status === "skipped" && r.outcome === "autonomy_held")
      if (paused) {
        check("RA13 NEGATIVE a PAUSE set inside the replay window (after the failure, before the sweep) is honoured: the REAL reaction re-decides at replay time — held, nothing posted to the client, the receipt settles",
          failedFirst && !!psw && psw.reaped === 1 && posted === 0 && held && prec()?.status === "executed", { failedFirst, psw, posted, held, rec: prec() })
      } else {
        check("RA13 POSITIVE control: the same refused post with NO pause — the sweep's replay of the REAL reaction posts the client message exactly once",
          failedFirst && !!psw && psw.reaped === 1 && posted === 1 && !held, { failedFirst, psw, posted, rec: prec() })
      }
    }
    G.__ZB.realReact = false
  } else check("[load] lib/orchestrator/internal.ts exports orchestrateEvent", false)

  // ── the two webhook rows ────────────────────────────────────────────────────────────────────────────────────────────────
  const recon = await load("lib/kernel/ingress-reconciliation.ts")
  const runRecon = async (m: MemClient, now = new Date()) => typeof recon.runIngressReconciliation === "function" ? quiet(() => recon.runIngressReconciliation(m, now)) : null
  const wb = await load("app/api/twiml/whisper-bridge/route.ts")
  if (typeof wb.POST === "function") {
    const SID = "CA-zb-0001"
    const wm = () => mkMem({ voice_calls: [{ id: "vc-zb-1", brokerage_id: T1, vendor_call_id: SID, status: "ringing", outcome: null, duration_seconds: null }], call_whisper_logs: [{ id: "wl-1", voice_call_id: "vc-zb-1", agent_heard: true }] })
    const statusPost = (status: string, duration?: string, tenant = T1) => {
      const form = new URLSearchParams({ CallSid: SID, CallStatus: status, ...(duration ? { CallDuration: duration } : {}) })
      return new Request(`${APP_URL}/api/twiml/whisper-bridge?step=status&b=${tenant}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": `SIMULATED-VALID-SIMULATED-token-${tenant}` }, body: form.toString() }) as any
    }
    // THROW / REFUSAL mid-write → parked, then replayed.
    const m = wm(); Object.assign(G.__ZB, { mem: m, fail: { voice_calls: true } })
    const w1 = await drive(() => wb.POST(statusPost("completed", "42")))
    G.__ZB.fail = {}
    const letter = () => m.tables.ingress_dead_letters.find((l) => l.event_kind === "whisper_bridge_status")
    check("RA13 NEGATIVE (RED AT BASE) whisper bridge: a status write REFUSED mid-callback is KEPT — one dead letter (tenant + call + status), not just a log line",
      w1.r?.status === 200 && m.tables.ingress_dead_letters.length === 1 && letter()?.external_ref === `${T1}:${SID}:completed`, { status: w1.r?.status, letters: m.tables.ingress_dead_letters })
    await drive(() => { G.__ZB.fail = { voice_calls: true }; return wb.POST(statusPost("completed", "42")) }); G.__ZB.fail = {}
    check("RA13 NEGATIVE whisper bridge: a DUPLICATE delivery of the same failed callback parks nothing new (still one letter)", m.tables.ingress_dead_letters.length === 1, m.tables.ingress_dead_letters.length)
    const rr1 = await runRecon(m)
    check("RA13 POSITIVE whisper bridge: the daily reconciler replays the letter through the same tenant-pinned writes — status completed, the heard flag stamped, the letter reconciled, healed in self_heal_events",
      !!rr1 && rr1.replayed === 1 && row("voice_calls", "vc-zb-1")?.status === "completed" && m.tables.call_whisper_logs[0].agent_heard === true && letter()?.status === "reconciled"
      && m.tables.self_heal_events.some((h) => h.action === "replay_whisper_bridge_status" && h.outcome === "healed"), { rr1, call: row("voice_calls", "vc-zb-1"), letter: letter() })
    // OUT OF ORDER: completed arrives, then a late ringing.
    const m2 = wm(); Object.assign(G.__ZB, { mem: m2, fail: {} })
    await drive(() => wb.POST(statusPost("completed", "42")))
    await drive(() => wb.POST(statusPost("ringing")))
    check("RA13 NEGATIVE (RED AT BASE) whisper bridge OUT-OF-ORDER: a late 'ringing' after 'completed' never moves the final status back", row("voice_calls", "vc-zb-1")?.status === "completed", row("voice_calls", "vc-zb-1"))
    // BOUNDED: a callback whose call never appears ages to abandonment and a person.
    const m3 = mkMem({ voice_calls: [], call_whisper_logs: [] }); Object.assign(G.__ZB, { mem: m3, staff: 0 })
    await drive(() => wb.POST(statusPost("completed", "42")))
    const l3 = m3.tables.ingress_dead_letters[0]
    if (l3) l3.attempts = 29
    const rr3 = await runRecon(m3)
    check("RA13 NEGATIVE whisper bridge BOUNDED: a letter that never lands is abandoned at the attempt cap and reaches a person (self_heal escalated + platform staff), never retried forever",
      !!l3 && !!rr3 && rr3.abandoned === 1 && l3.status === "abandoned" && G.__ZB.staff === 1 && m3.tables.self_heal_events.some((h) => h.outcome === "escalated"), { rr3, l3, staff: G.__ZB.staff })
    const m4 = wm(); Object.assign(G.__ZB, { mem: m4, fail: {} })
    const w4 = await drive(() => wb.POST(statusPost("completed", "42", T2)))
    check("RA13 NEGATIVE (Z23) a callback signed for ANOTHER tenant moves nothing here and parks the other tenant's letter only (the row is tenant-pinned)",
      row("voice_calls", "vc-zb-1")?.status === "ringing" && m4.tables.ingress_dead_letters.every((l) => String(l.external_ref).startsWith(`${T2}:`)), { status: w4.r?.status, call: row("voice_calls", "vc-zb-1") })
  } else check("[load] the whisper-bridge route exports POST", false)

  const sv = await load("app/api/webhooks/stripe/vendor/route.ts")
  if (typeof sv.POST === "function") {
    const PROFILE = "99999999-0000-4000-8000-0000000000b1"
    const vm = () => mkMem({
      vendor_payouts: [{ id: "vp-zb-1", brokerage_id: T1, status: "pending", completed_at: null, stripe_transfer_id: "tr_zb_1", stripe_payout_id: null }],
      vendor_marketplace_profiles: [{ id: PROFILE, user_id: "aaaaaaaa-0000-4000-8000-0000000000c1", status: "approved", subscription_status: "active" }],
      users: [{ id: "aaaaaaaa-0000-4000-8000-0000000000c1", brokerage_id: T1, user_type: "vendor" }],
    })
    const stripePost = () => new Request(`${APP_URL}/api/webhooks/stripe/vendor`, { method: "POST", headers: { "stripe-signature": "SIMULATED" }, body: "{}" }) as any
    const evt = (id: string, type: string, obj: Row, createdSec: number) => ({ id, type, created: createdSec, data: { object: obj } })
    const T0 = Math.floor(RUN / 1000)
    // Payout lane: a refused read answers 500 AND parks; the reconciler replays the same monotonic applier.
    const m = vm(); Object.assign(G.__ZB, { mem: m, fail: { vendor_payouts: true }, stripeSigner: { ownerType: "platform", ownerId: "platform" }, stripeEvent: evt("evt_zb_pay_1", "transfer.created", { id: "tr_zb_1" }, T0) })
    const s1 = await drive(() => sv.POST(stripePost()))
    G.__ZB.fail = {}
    const pl = m.tables.ingress_dead_letters.find((l) => l.external_ref === "evt_zb_pay_1")
    check("RA13 NEGATIVE (RED AT BASE) vendor webhook PAYOUT lane: a refused write answers 500 (provider retries) AND is parked by the verified event id",
      s1.r?.status === 500 && !!pl && pl.payload?.lane === "payout", { status: s1.r?.status, letters: m.tables.ingress_dead_letters })
    const rp = await runRecon(m)
    check("RA13 POSITIVE vendor webhook PAYOUT lane: the reconciler replays the parked event through the same applier — payout paid at the PROVIDER's time, letter reconciled",
      !!rp && rp.replayed === 1 && row("vendor_payouts", "vp-zb-1")?.status === "paid" && row("vendor_payouts", "vp-zb-1")?.completed_at === new Date(T0 * 1000).toISOString() && pl?.status === "reconciled", { rp, payout: row("vendor_payouts", "vp-zb-1"), pl })
    // Subscription lane: a refused write was a 200 at base (lost); now 500 + parked.
    const m2 = vm(); Object.assign(G.__ZB, { mem: m2, fail: { vendor_marketplace_profiles: false }, stripeEvent: evt("evt_zb_sub_del", "customer.subscription.deleted", { id: "sub_1", status: "canceled", metadata: { vendor_profile_id: PROFILE } }, T0 + 200) })
    // inject the refusal only on the UPDATE: wrap the profile table after the reads by flipping the fault inside the write path
    const origFrom = (m2 as any).from.bind(m2)
    let profileReads = 0
    ;(m2 as any).from = (t: string) => {
      if (t === "vendor_marketplace_profiles" && G.__ZB.failProfileUpdate) {
        const b: any = origFrom(t); const upd = b.update.bind(b)
        b.update = () => { const refused: any = new Proxy(() => {}, { get: (_x, p) => p === "then" ? (res: any) => res({ data: null, error: { message: "SIMULATED refusal on update" } }) : () => refused }); void upd; return refused }
        b.select = ((s: any) => { profileReads++; return origFrom(t).select(s) }) as any
        return b
      }
      return origFrom(t)
    }
    G.__ZB.failProfileUpdate = true
    const s2 = await drive(() => sv.POST(stripePost()))
    G.__ZB.failProfileUpdate = false
    check("RA13 NEGATIVE (RED AT BASE) vendor webhook SUBSCRIPTION lane: a REFUSED status write is not a success — 500 (provider redelivers) and parked, never a 200 that loses it",
      s2.r?.status === 500 && m2.tables.ingress_dead_letters.some((l) => l.external_ref === "evt_zb_sub_del" && l.payload?.lane === "subscription"), { status: s2.r?.status, body: s2.body, letters: m2.tables.ingress_dead_letters, profileReads })
    // The provider's redelivery lands; a DUPLICATE afterwards replays; the reconciler closes the letter from the receipt.
    const s3 = await drive(() => sv.POST(stripePost()))
    const s4 = await drive(() => sv.POST(stripePost()))
    const subWrites = m2.writes.filter((w) => w.table === "vendor_marketplace_profiles" && w.op === "update" && w.matched > 0).length
    check("RA13 POSITIVE the redelivery applies it (canceled + suspended); a DUPLICATE delivery after that replays the receipt — exactly one status write",
      s3.r?.status === 200 && s4.r?.status === 200 && row("vendor_marketplace_profiles", PROFILE)?.subscription_status === "canceled" && subWrites === 1, { s3: s3.body, s4: s4.body, subWrites })
    const rs = await runRecon(m2)
    check("RA13 POSITIVE the subscription letter is reconciled from its OWN receipt (stripe_vendor:<event id> executed) — never re-applied blind",
      !!rs && rs.replayed === 1 && m2.tables.ingress_dead_letters.find((l) => l.external_ref === "evt_zb_sub_del")?.status === "reconciled", rs)
    // OUT OF ORDER: an older 'updated (active)' after the 'deleted' already applied.
    G.__ZB.stripeEvent = evt("evt_zb_sub_old", "customer.subscription.updated", { id: "sub_1", status: "active", metadata: { vendor_profile_id: PROFILE } }, T0 + 100)
    const s5 = await drive(() => sv.POST(stripePost()))
    check("RA13 NEGATIVE (RED AT BASE) vendor webhook OUT-OF-ORDER: an OLDER 'subscription active' delivered after the newer cancellation does not reinstate the vendor (skipped, status stays canceled)",
      s5.r?.status === 200 && row("vendor_marketplace_profiles", PROFILE)?.subscription_status === "canceled" && row("vendor_marketplace_profiles", PROFILE)?.status === "suspended", { body: s5.body, profile: row("vendor_marketplace_profiles", PROFILE) })
  } else check("[load] the vendor webhook route exports POST", false)

  // The surface a person sees: every new repair is a FLOW_CONTRACT (the broker repair-autonomy panel lists them).
  const shl = await load("lib/kernel/self-heal-ledger.ts")
  check("RA13 POSITIVE both new dead-letter repairs are ruled flow contracts (probation) on the existing repair-autonomy surface — whisper_bridge_status_orphan, stripe_vendor_event_orphan",
    shl.FLOW_CONTRACTS?.whisper_bridge_status_orphan?.tier === "probation" && shl.FLOW_CONTRACTS?.stripe_vendor_event_orphan?.tier === "probation"
    && shl.FLOW_CONTRACTS?.whisper_bridge_status_orphan?.action === "replay_whisper_bridge_status" && shl.FLOW_CONTRACTS?.stripe_vendor_event_orphan?.action === "replay_stripe_vendor_event")

  // ════ Z19 ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("Z19 — an unknown-outcome provider call is reconciled before any retry: no double send / post / pay / sign / file")
  const tw = await load("lib/voice/twilio-outbound.ts")
  const rl = await load("lib/outcomes/reconciliation-ledger.ts")
  const rc = await load("lib/outcomes/reconciliation.ts")
  if (typeof tw.ledgerVoiceDial === "function" && typeof rl.settleUnknownActions === "function") {
    const zm = mkMem({ outcome_reconciliations: [] })
    G.__ZB.mem = zm
    let accepted = 0
    // THE SIMULATED PROVIDER: it ACCEPTS the call (the person's phone rings) and then the answer is lost (a timeout).
    const acceptsThenTimesOut = async () => { accepted++; return { ok: false, error: "ETIMEDOUT: socket hang up after the provider accepted" } }
    const params = { brokerageId: T1, toNumber: "+15555550123", contactId: C, objective: "follow up on the showing", initiatedBy: AGENT_USER, ledger: { idempotencyKey: "zb-dial-1" } }
    await quiet(() => tw.ledgerVoiceDial(params, acceptsThenTimesOut, { client: zm }))
    const drow = () => zm.tables.agent_action_ledger.find((r) => r.idempotency_key === "zb-dial-1")
    check("Z19 POSITIVE a dial whose answer is lost after the provider accepted settles UNKNOWN (never failed, never executed)", accepted === 1 && drow()?.status === "unknown", drow())
    const again = await quiet(() => tw.ledgerVoiceDial(params, acceptsThenTimesOut, { client: zm }))
    check("Z19 NEGATIVE an immediate retry under the same key is refused — reconcile first (no second ring)", accepted === 1 && again?.blocked === true, again)
    const recovered = typeof rl.recoverOutcomeUnknownSends === "function" ? await quiet(() => rl.recoverOutcomeUnknownSends(T1, zm, { now: new Date(RUN + 60 * 60_000) })) : null
    check("Z19 POSITIVE recovery makes it a person's EXCEPTION (no send intent to replay — never a guess) and escalates it to the Exception Center",
      (recovered?.exceptions ?? 0) === 1 && !!drow()?.detail?.send_recovery?.exception && zm.tables.self_heal_events.some((h) => h.action === "outcome_unknown_send"), { recovered, detail: drow()?.detail })
    const settled = await quiet(() => rl.settleUnknownActions(T1, zm, { now: new Date(RUN + 73 * 3_600_000) }))
    check("Z19 NEGATIVE (RED AT BASE) past the 72h abandon window the unknown dial is NOT relabelled failed (that label is a licence to dial again)", drow()?.status === "unknown", { settled, row: drow() })
    const third = await quiet(() => tw.ledgerVoiceDial(params, acceptsThenTimesOut, { client: zm }))
    check("Z19 NEGATIVE (RED AT BASE) THE DOUBLE SEND: a retry after the window still does not dial a second time — the provider was reached exactly once",
      accepted === 1 && third?.blocked === true, { accepted, third })

    // A non-communication side effect (a signature request) — unknown, held, escalated ONCE.
    const sm = mkMem({ outcome_reconciliations: [] }); G.__ZB.mem = sm
    let envelopes = 0
    const signCtx = { brokerageId: T1, action: "transaction.buyer_agreement.dispatch_for_signature", actor: { type: "user", userId: AGENT_USER }, subject: { type: "buyer_broker_agreement", id: "bba-zb-1" }, idempotencyKey: "buyer_agreement_dispatch:bba-zb-1", riskClass: "LEGAL", systemSource: "buyer-broker-agreements" }
    const sendEnvelope = async () => { envelopes++; throw new Error("504 gateway timeout after the e-sign provider accepted") }
    const hooks = { settle: () => ({ status: "executed", outcome: "sent" }), replay: (c: Row) => ({ ok: false, error: c.kind }) }
    await quiet(() => ledger.withActionLedger(signCtx, sendEnvelope, hooks, { client: sm }).catch(() => null))
    const srow = () => sm.tables.agent_action_ledger.find((r) => r.idempotency_key === "buyer_agreement_dispatch:bba-zb-1")
    await quiet(() => rl.settleUnknownActions(T1, sm, { now: new Date(RUN + 73 * 3_600_000) }))
    await quiet(() => rl.settleUnknownActions(T1, sm, { now: new Date(RUN + 74 * 3_600_000) }))
    await quiet(() => ledger.withActionLedger(signCtx, sendEnvelope, hooks, { client: sm }).catch(() => null))
    check("Z19 NEGATIVE (RED AT BASE) a SIGNATURE REQUEST whose answer was lost stays unknown past the window, is escalated to a person ONCE, and the retry never sends a second envelope",
      envelopes === 1 && srow()?.status === "unknown" && sm.tables.self_heal_events.filter((h) => h.action === "outcome_unknown_side_effect").length === 1 && !!srow()?.detail?.unknown_hold?.escalated_at,
      { envelopes, row: srow(), heals: sm.tables.self_heal_events.map((h) => h.action) })

    // RET-2 / RET-6: a CONFIRMED not-sent retries under the same key, and retries are bounded.
    const fm = mkMem({}); let tries = 0
    const refusedByCarrier = async () => { tries++; return { ok: false, error: "carrier refused the number (400)" } }
    const fp = { ...params, ledger: { idempotencyKey: "zb-dial-2" } }
    for (let k = 0; k < 5; k++) await quiet(() => tw.ledgerVoiceDial(fp, refusedByCarrier, { client: fm }))
    const cap = Number(ledger.LEDGER_FAILURE_LOOP_CAP ?? 3)
    check(`Z19 POSITIVE CONTROL a provider that CONFIRMS nothing left is retried under the same key — and only ${cap} times (the loop cap), then refused`,
      tries === cap && fm.tables.agent_action_ledger.find((r) => r.idempotency_key === "zb-dial-2")?.outcome === ledger.LEDGER_LOOP_STOPPED, { tries })

    // The pure rules.
    const plain = { id: "x", channel: "sms", subject_type: "contact", subject_id: C, provider_ref: null, created_at: at(-73 * 60), detail: null, action: null }
    check("Z19 POSITIVE CONTROL the hold is targeted: a plain message row with no action and no intent still abandons after 72h exactly as before",
      rc.settleUnknownAction?.(plain, [], new Date(RUN))?.outcome === "reconcile_no_evidence")
    const inv: Record<string, Row> = rc.UNKNOWN_OUTCOME_SIDE_EFFECT_ACTIONS ?? {}
    const acts = ["send", "post", "pay", "sign", "file", "order", "render"]
    check("Z19 the side-effect inventory covers every act class (send / post / pay / sign / file / order / render)", acts.every((a) => Object.values(inv).some((d) => d.act === a)), Object.keys(inv))
    const liveCode = walk(["app", "lib"]).filter((f) => !f.endsWith("lib/outcomes/reconciliation.ts")).map((f) => blankComments(readFileSync(f, "utf8"), { jsx: f.endsWith(".tsx") })).join("\n")
    const dead = Object.keys(inv).filter((a) => !liveCode.includes(JSON.stringify(a)))
    check("Z19 every inventoried action is still WRITTEN by a live door (comment-blanked app/ + lib/) — no retired name sits in the list reading as protected", Object.keys(inv).length > 0 && dead.length === 0, dead)
  } else check("[load] ledgerVoiceDial + settleUnknownActions load", false)

  // ════ TELEPHONE ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("TEL — \"telephone\", not \"telephony\", in every displayed word (string literals and JSX text in app/ and lib/)")
  // OWNER-HELD: the integrator's file (its `what` strings are registry prose) — reported, not judged here.
  const TEL_OWNER_HELD = new Set(["lib/kernel/manager-registry.ts"])
  const fixture = [
    "export function P(){ return (<section><h2>Telephony settings</h2><p title=\"x\">", "  Telephony is not connected yet", "</p></section>) }",
    "const label = \"Telephony settings\"",
    "// telephony in a comment", "const telephony = 1; const telephony_cost_cents = 2; const k = \"telephony.number.search\"; const f = (x) => telephony",
  ].join("\n")
  const fx = displayedTelephony(fixture, true)
  check("TEL POSITIVE CONTROL the finder catches \"Telephony settings\" in JSX, multi-line JSX text, and a string literal (3) — and NOT a comment, an identifier, a snake_case field, a dotted action key or an arrow body",
    fx.length === 3, fx)
  const hits: string[] = []; const held: string[] = []
  for (const f of walk(["app", "lib"])) {
    const s = readFileSync(f, "utf8"); if (!/telephony/i.test(s)) continue
    const rel = relative(ROOT, f)
    for (const h of displayedTelephony(s, f.endsWith(".tsx"))) (TEL_OWNER_HELD.has(rel) ? held : hits).push(`${rel}:${h.line} ${h.text}`)
  }
  check("TEL NEGATIVE (RED AT BASE) no displayed \"telephony\" remains in app/ or lib/ (identifiers, env names, provider fields and stored values are left alone)", hits.length === 0, hits)
  console.log(`  · owner-held (integrator's file, reported not judged): ${held.length} — ${held.slice(0, 4).join(" | ")}`)

  // ════ /api/errors/collect ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("ERR — /api/errors/collect: reachability checked, kept, recorded UNRESOLVED")
  const route = src("app/api/errors/collect/route.ts")
  const callers = walk(["app", "lib", "components", "hooks"]).filter((f) => !f.includes("app/api/errors/collect/")).filter((f) => /errors\/collect["'`]/.test(blankComments(readFileSync(f, "utf8"), { jsx: f.endsWith(".tsx") }).replace(/["'`]\s*\+\s*["'`]/g, "")))
  const pub = existsSync(join(ROOT, "public")) ? walk(["public"], /\.(js|mjs|html)$/).filter((f) => readFileSync(f, "utf8").includes("errors/collect")) : []
  const cfg = ["vercel.json", "lib/kernel/cron-dispatch.ts", "next.config.mjs", "next.config.js", "next.config.ts", "instrumentation.ts", "instrumentation-client.ts", "proxy.ts", "middleware.ts"].filter((f) => src(f).includes("errors/collect"))
  console.log(`  · checked: in-tree literal callers ${callers.length}, public/ scripts ${pub.length}, config / cron / instrumentation ${cfg.length}; error boundaries app/error.tsx + app/global-error.tsx reach it: ${/errors\/collect|reportBoundaryError\(/.test(src("app/error.tsx") + src("app/global-error.tsx"))}`)
  check("ERR the door is KEPT (no survivor proven, no caller disproven) and still gated by the non-session credential or a session — the shape of an out-of-process reporter",
    route.length > 0 && /x-internal-api-secret/.test(route) && /INTERNAL_API_SECRET/.test(route))
  check("ERR the record says UNRESOLVED with what was checked (app/actions/error-handler.ts names the door and the CLAUDE.md §1 ruling)", /errors\/collect[\s\S]{0,900}UNRESOLVED/.test(src("app/actions/error-handler.ts")))

  console.log(`\n${failed === 0 ? "WAVE159_ZB_PASS" : "WAVE159_ZB_FAIL"}`)
  if (fails.length) console.log(`FAILURES:\n${fails.map((f) => `  - ${f}`).join("\n")}`)
  console.log(`${passed} passed, ${failed} failed`)
  console.log(`BLIND SPOTS:
  · Z16 the face judged per turn is the session's RECORDED twin (website) or the agent's default twin / voice profile (portal) — a portal
    door that showed a non-default face is judged by the default one; the D-ID face may idle on screen until the visitor's client
    disconnects (nothing more is spoken: every later turn is refused, and the widget's heartbeat is not changed here).
  · Z16 the Simli voice leg is proven through its one resolver (resolveOpenSimliSession), not by driving /api/internal/voice-tts.
  · RA13 a reaction that died MID-RUN is not judged here: since wave 159 QZ (lane QH) the replay sweep promotes its 'proposed' receipt,
    past 15 minutes, to failed / died_mid_run and re-drives it under the same key (test:wave159-qh proves it).
  · RA13 the pause proof drives the REAL journey reaction only; the video render reaction is fault-injected through its stub. A pause is
    read through the autonomy gate's 20-second cache (the sweep's grace is 15 minutes). The client's portal thread is not a
    do-not-contact channel: the portal egress does not read a contact's DNC flag, before or after this change.
  · RA13 a Stripe subscription event for a vendor seat with no tenant is no longer judged here: since wave 159 Dec 23 (lane MN) it is HELD
    (an escalated self_heal_events exception, parked, 500) and never applied unledgered — test:wave159-mn proves it.
  · RA13 the in-memory upsert UPDATES a duplicate dead letter where PostgREST ignoreDuplicates leaves it — the count (one) is what is judged.
  · Z19 the voice provider exposes no status query wired here, so an unknown dial is a person's exception, never auto-reconciled.
  · TEL a JSX attribute value or text built at runtime from variables is invisible; lib/kernel/manager-registry.ts is owner-held.
  · ERR an external monitor holding INTERNAL_API_SECRET cannot be seen from the repository — hence UNRESOLVED, not deleted.`)
}

/** Every .ts/.tsx file under the given roots (node_modules and .next skipped). */
function walk(roots: string[], re = /\.(ts|tsx)$/): string[] {
  const out: string[] = []
  const rec = (d: string) => { for (const f of readdirSync(d)) { if (f === "node_modules" || f === ".next" || f.startsWith(".")) continue; const p = join(d, f); const s = statSync(p); if (s.isDirectory()) rec(p); else if (re.test(f)) out.push(p) } }
  for (const r of roots) { const p = join(ROOT, r); if (existsSync(p)) rec(p) }
  return out
}

/**
 * The DISPLAYED occurrences of the word "telephony" in one source: inside a string literal (not a dotted key) or inside JSX text.
 * Comments are blanked first (blankComments — CLAUDE.md §2); strings are recognised by blankStrings masking them. JSX text is a
 * code-position match whose nearest delimiter before it is a tag close `>` (not `=>`) or `}` and after it a `<` or `{`.
 */
function displayedTelephony(source: string, jsx: boolean): Array<{ line: number; text: string }> {
  const A = blankComments(source, { jsx }), B = blankStrings(source, { jsx })
  const out: Array<{ line: number; text: string }> = []
  const re = /\btelephony\b/gi; let m: RegExpExecArray | null
  while ((m = re.exec(A))) {
    const i = m.index
    const inString = B.slice(i, i + 9).toLowerCase() !== "telephony"
    const before = A[i - 1] ?? "", after = A[i + 9] ?? ""
    const keyish = (after === "." && /\w/.test(A[i + 10] ?? "")) || (before === "." && /\w/.test(A[i - 2] ?? ""))
    let display = inString && !keyish
    if (!inString && jsx) {
      let j = i - 1; while (j >= 0 && !/[<>{}=();]/.test(B[j])) j--
      let k = i + 9; while (k < B.length && !/[<>{}=();]/.test(B[k])) k++
      display = (B[j] === ">" && B[j - 1] !== "=" || B[j] === "}") && (B[k] === "<" || B[k] === "{")
    }
    if (display) { const line = A.slice(0, i).split("\n").length; out.push({ line, text: A.split("\n")[line - 1].trim().slice(0, 120) }) }
  }
  return out
}

main().catch((e) => { console.error(e); console.log("WAVE159_ZB_FAIL"); console.log(`${passed} passed, ${failed + 1} failed`); process.exit(1) }).then(() => process.exit(failed === 0 ? 0 : 1))
