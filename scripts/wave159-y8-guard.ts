#!/usr/bin/env tsx
/**
 * scripts/wave159-y8-guard.ts — wave 159, round Y, lane Y8 (DG-02, gate G159-N15). THE DIGITAL-TWIN GRANT LEDGER AND
 * LICENSED STOCK VOICES.
 *
 *   N15 POSITIVE — a licensed stock voice works in chat, the website widget, the live agent and the phone WITHOUT voice cloning
 *                  for an eligible tenant, and says it is an AI assistant.
 *   N15 NEGATIVE — an unauthorized clone grant, or a revoked / departed agent's voice or face, cannot render, call or play; and a
 *                  stock voice never speaks AS the agent.
 *
 * Every scenario DRIVES the product on scripts/in-memory-supabase.ts: lib/did/speech-route.ts (checkTwinGrant — the interface
 * Y7A's widget doors and Y1B's narrated chapters call; decideLiveAgentSpeech; presentsAsAgent / honestPromptForVoice),
 * lib/voice/conversation-relay.ts gatedPhoneVoiceAttrs (call), lib/voice/render-voice-drop.ts (render), lib/did/agents.ts
 * ensureDIDAgent (the live agent's instructions), lib/did/voice-consent.ts (the ledger: readTwinGrantTerms, writeTwinGrantRow,
 * recordTwinGrantEvidence, revokeClonedVoiceEverywhere, revokeAgentLikenessEverywhere), and app/actions/twin-studio.ts
 * (confirmMyTwinGrant, withdrawMyTwinGrant, recordTwinGrantEvidenceForAgent — tenant and person from the SESSION seam).
 * COUNTED stubs stand in for both providers: the ElevenLabs SDK adapter (every synthesis counted with the voice it spoke) and
 * the connector gateway (every D-ID POST counted, its body kept). Every provider answer here is SIMULATED — no provider, no
 * database, no network. No fixture reads the real clock: the gate is judged at FIXED_NOW.
 *
 * §A N15 POSITIVE  §B unauthorized grants  §C revoke / leave  §D a stock voice never spoofs the agent
 * §E staff record evidence, never consent; the person's own grant; the evidence fingerprint
 * §F THE REGISTER — the packet-only columns (m1406) driven to 42703 / PGRST204 through the two exported functions that name them
 * §G THE PACKETS — m1406 / m1407 text, the register rows, and no code naming the packet's functions
 *
 * RED AT BASE: W159Y8_ROOT=<pre-Y8 tree> loads that tree's modules — the grant check, the stock presentation, the ledger
 * columns, the packets and the register rows are absent there.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { createHash } from "node:crypto"
import { memSupabase, type MemClient, type MemOptions, type Row } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"
import {
  APPROVAL, HEADER, MIG_DIR, createdBy, executable, firstLine, judgeRegister, namesInCode, packetOnlySchema, packetRegister, pendingUsesIn, registerIO,
  stagedSqlAdmitted,
} from "./packet-register"

const ROOT = process.env.W159Y8_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string): string => stripComments(raw(f))

// ═══ seams (installed BEFORE any product module loads) ════════════════════════════════════════════════════════════════
const G = globalThis as any
G.__G = { mem: null as MemClient | null, write: null as any, didPosts: [] as any[], el: 0, elVoices: [] as string[], blobs: {} as Record<string, Buffer> }
const OVERRIDE: Record<string, string> = {
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__G.mem }",
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__G.mem }; export async function createServerClient(){ return globalThis.__G.mem }",
  // SIMULATED D-ID: every POST counted with its headers and body; a GET (status) is not a billed call.
  "lib/agentic-os/connector-gateway.ts": `export async function callConnector(req){ const S = globalThis.__G
    if (req.connector === 'did') { if ((req.method ?? 'GET') === 'GET') return { ok: true, status: 200, data: { status: 'done', simulated: 'SIMULATED' }, headers: {}, drift: null, error: null }
      S.didPosts.push({ path: req.path, headers: { ...(req.headers ?? {}) }, body: req.body })
      return { ok: true, status: 201, data: { id: 'agt_sim_' + S.didPosts.length, simulated: 'SIMULATED' }, headers: {}, drift: null, error: null } }
    return { ok: false, status: 599, data: null, headers: {}, drift: null, error: 'SIMULATED: unmodelled connector ' + req.connector } }`,
  // THE SESSION SEAM: the tenant, the person and the seat come from here — never from an argument.
  "lib/platform/acting-context.ts": `export async function resolveWriteContextForTenant(){ const w = globalThis.__G.write; return w ? { ok: true, ...w } : { ok: false, error: 'Not authenticated' } }
    export async function resolveActingContext(){ const a = globalThis.__G.write; return a ? { ok: true, readOnly: false, ...a } : { ok: false, error: 'Not authenticated', userId: '', agentId: null, brokerageId: null, userType: '', isImpersonating: false, impersonatorUserId: null, actorUserId: '', readOnly: true } }`,
  "lib/remotion/media-host.ts": "export async function hostRenderedMedia(_svc, path, bytes, _ct, bucket = 'video-assets'){ globalThis.__G.blobs[bucket + '/' + path] = Buffer.from(bytes); return 'https://public.example.test/' + bucket + '/' + path }",
}
const REPLACE: Record<string, string> = {
  // SIMULATED ElevenLabs SDK adapter: every synthesis counted, with the voice it was asked to speak. No deletion call is wired
  // (elevenLabsVoiceDeleter → null), so a withdrawal writes the human task — the provider step is owner-held.
  "lib/providers/elevenlabs/client.ts": `export async function convertSpeech(_k, p){ globalThis.__G.el++; globalThis.__G.elVoices.push(p?.voiceId); return { ok: true, status: 200, data: new Uint8Array([7,7,7]) } }
    export async function convertSpeechWithTimestamps(_k, p){ globalThis.__G.el++; globalThis.__G.elVoices.push(p?.voiceId); return { ok: true, status: 200, data: { audioBase64: 'BwcH', alignment: { characters: ['a'], character_start_times_seconds: [0], character_end_times_seconds: [1.5] } } } }
    export async function listVoices(){ return { ok: true, status: 200, data: [] } }
    export function elevenLabsVoiceDeleter(){ return null }`,
  "lib/video/verbal-disclosure.ts": "export async function applyBrokerageVerbalDisclosure(_s, a){ return { renderScript: a.script, captionsEnabled: false, stampError: null } }",
  "lib/video/video-render-hold.ts": "export async function evaluateVideoRenderHold(){ return { hold: false } }; export async function stampProjectComplianceHold(){ return { ok: true } }; export function holdErrorMessage(){ return '' }",
  "lib/kernel/brand-compliance.ts": "export async function checkBrandCompliance(){ return { passed: true, violations: [] } }",
  "lib/kernel/notification-engine.ts": "export async function processKernelEvent(){ return {} }",
  "lib/usage/check-cap.ts": "export async function checkUsageCap(){ return { allowed: true } }",
  "lib/usage/log-media-usage.ts": "export async function logMediaUsage(){ return {} }",
}
// The device the grant came from: read by the SERVER from the request headers (TEST-NET-3 address, a labelled user agent).
const DEVICE_IP = "203.0.113.7", DEVICE_UA = "SIMULATED-UA/1.0 (wave159-y8 guard)"
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": `export async function headers(){ return new Map([['x-forwarded-for', '${DEVICE_IP}, 10.0.0.1'], ['user-agent', '${DEVICE_UA}']]) }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }`,
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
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
const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`  (load ${p} failed: ${(e as Error).message.slice(0, 200)})`); return {} } }
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
const sha256Hex = (s: string) => createHash("sha256").update(s, "utf8").digest("hex")

// ═══ the world ════════════════════════════════════════════════════════════════════════════════════════════════════════
const T1 = "t-brokerage-one", T2 = "t-brokerage-two"
const RACHEL = "21m00Tcm4TlvDq8ikWAM" // an ElevenLabs PREMADE voice (lib/video/assistant-options.ts) — licensed stock, nobody's clone
const PUBLIC_FACE = "public_fixture_presenter" // a D-ID public gallery presenter — nobody's likeness
const ALL_USES = ["video_narration", "presentation_clips", "marketing_reels", "standalone_tts", "ai_isa_phone", "live_avatar_agent"]
const ALL_CHANNELS = ["in_app", "client_portal", "email", "text_message", "phone_inbound", "phone_outbound", "website_embed", "social_post", "print_qr_page"]
const WORDING_VERSION = /version: "(voice-consent-[^"]+)"/.exec(code("lib/did/contract.ts"))?.[1] ?? "voice-consent-unregistered-at-this-root"
const PVC_VERSION = /product: "pvc", version: "([^"]+)"/.exec(code("lib/did/contract.ts"))?.[1] ?? "unregistered-at-this-root"
const GV = /version: "(twin-grant-[^"]+)"/.exec(code("lib/did/contract.ts"))?.[1] ?? "twin-grant-absent-at-this-root"
const FIXED_NOW = new Date("2026-06-01T12:00:00.000Z") // the instant the gate judges at — never the real clock
const SIM = { simulated: "SIMULATED provider verification stub — no provider was called" }
const ENV = { ELEVENLABS_API_KEY: "fixture-el-key-y8" }
const AGENTS = ["ada", "ben", "dee", "eve", "fay", "gil", "cal", "hal", "ivy", "jo", "gus"] as const
const CLONED = new Set(["ada", "ben", "dee", "eve", "fay", "gil", "cal", "jo"])
const FACED = new Set(["ada", "ben", "dee", "eve", "fay", "gil", "cal", "hal", "ivy", "jo"])
const voiceOf = (n: string) => (CLONED.has(n) ? `clone-${n}` : n === "gus" ? RACHEL : null)

function pvcFacts(voiceId: string, owner: string): Row {
  return {
    voice_owner_user_id: owner, allowed_uses: ALL_USES, expires_at: null, provider: "elevenlabs", provider_product: "pvc",
    challenge_kind: "provider_generated_challenge", challenge_version: PVC_VERSION, provider_verification_status: "verified",
    provider_verified_voice_id: voiceId, clone_account: "voice_owner_own_account", provider_response: SIM,
  }
}
/** A grant's terms as the one writer stores them (lib/did/contract.ts TwinGrantTerms) — the FULL reach unless narrowed. */
function terms(owner: string, o: Row = {}): Row {
  return {
    grantVersion: GV, channels: ALL_CHANNELS, domains: [`${owner.slice(2)}-homes.example`], recipientClasses: ["public"], scriptClasses: ["model_generated"],
    identity: { method: "authenticated_session", userId: owner }, recordingMethod: "grantor_in_app_click", recordedByUserId: owner,
    device: { ip: DEVICE_IP, userAgent: DEVICE_UA, noticeVersion: GV }, evidenceNote: null, ...o,
  }
}
const NARROW = { channels: ["in_app"], domains: [], recipientClasses: ["known_contacts"], scriptClasses: ["reviewed_by_person"] }
const STAFF_EVIDENCE = { recordingMethod: "staff_recorded_evidence", recordedByUserId: "u-co", evidenceNote: "Signed release witnessed in the office (SIMULATED fixture)" }

function consentRow(o: { id: string; n: string; voice?: string | null; consenter?: string | null; terms?: Row | null; likeness?: string[]; revokedAt?: string | null; ledger: boolean }): Row {
  const owner = `u-${o.n}`
  const voice = o.voice === undefined ? `clone-${o.n}` : o.voice
  const consenter = o.consenter === undefined ? owner : o.consenter
  const r: Row = {
    id: o.id, brokerage_id: T1, agent_id: `a-${o.n}`, elevenlabs_voice_id: voice, consent_version: WORDING_VERSION,
    wording_status: "pending_owner_counsel_approval", consented_by_user_id: consenter, consented_at: "2026-05-01T00:00:00.000Z",
    source: consenter ? "confirmation" : null, revoked_at: o.revokedAt ?? null, revoked_by_user_id: o.revokedAt ? (consenter ?? owner) : null,
    ...(voice ? pvcFacts(voice, owner) : { voice_owner_user_id: owner, allowed_uses: ALL_USES, expires_at: null }),
  }
  // THE PACKET'S COLUMNS exist only in a world where m1406 is applied (SIMULATED) — before it, the rows simply do not carry them.
  if (o.ledger) Object.assign(r, { twin_grant: o.terms ?? null, evidence_sha256: o.terms ? "0".repeat(64) : null, likeness_ids: o.likeness ?? [] })
  return r
}

/** `ledger: true` = m1406 applied (SIMULATED). `ledger: false` = today's live schema: no grant columns, so no staff-evidence
 *  row and no face-only row can exist, and every consent on file was recorded before the ledger. */
function world(o: { ledger: boolean }, mem: MemOptions = {}): MemClient {
  const L = o.ledger
  const consents: Row[] = [
    consentRow({ id: "vc-ada", n: "ada", terms: terms("u-ada"), likeness: ["avt-ada"], ledger: L }),
    consentRow({ id: "vc-ben", n: "ben", terms: terms("u-ben", NARROW), likeness: ["avt-ben"], ledger: L }),
    consentRow({ id: "vc-eve", n: "eve", terms: terms("u-eve"), likeness: ["avt-eve"], revokedAt: "2026-05-10T00:00:00.000Z", ledger: L }),
    consentRow({ id: "vc-fay", n: "fay", terms: terms("u-fay", { recordedByUserId: "u-co" }), likeness: ["avt-fay"], ledger: L }),
    consentRow({ id: "vc-gil", n: "gil", terms: terms("u-gil", { grantVersion: "twin-grant-2000-01-01.retired" }), likeness: ["avt-gil"], ledger: L }),
    consentRow({ id: "vc-cal", n: "cal", terms: terms("u-cal"), likeness: ["avt-cal"], ledger: L }),
    consentRow({ id: "vc-jo", n: "jo", terms: null, ledger: L }), // a consent recorded BEFORE the ledger
  ]
  if (L) consents.push(
    consentRow({ id: "vc-dee", n: "dee", consenter: null, terms: terms("u-dee", STAFF_EVIDENCE), likeness: ["avt-dee"], ledger: L }),
    consentRow({ id: "vc-cal-face", n: "cal", voice: null, terms: terms("u-cal"), likeness: ["avt-cal-2"], ledger: L }),
  )
  const db = memSupabase({
    brokerages: [{ id: T1, plan_tier: "brokerage", name: "Fixture Realty One", default_isa_voice_id: null }, { id: T2, plan_tier: "brokerage", name: "Fixture Realty Two", default_isa_voice_id: null }],
    users: [
      ...AGENTS.map((n) => ({ id: `u-${n}`, brokerage_id: T1, user_type: "agent", location_id: null, team_id: null })),
      { id: "u-broker", brokerage_id: T1, user_type: "broker", location_id: null, team_id: null }, // TR2c: holds the deletion tasks
      { id: "u-co", brokerage_id: T1, user_type: "compliance_officer", location_id: null, team_id: null },
      { id: "u-co2", brokerage_id: T2, user_type: "compliance_officer", location_id: null, team_id: null },
    ],
    agents: AGENTS.map((n) => ({ id: `a-${n}`, user_id: `u-${n}`, brokerage_id: T1, voice_id: voiceOf(n), is_active: n !== "hal", team_id: null, location_id: null })).concat([{ id: "a-broker", user_id: "u-broker", brokerage_id: T1, voice_id: null as never, is_active: true, team_id: null, location_id: null }]),
    agent_voice_profiles: [...CLONED].map((n) => ({ id: `vp-${n}`, agent_id: `a-${n}`, brokerage_id: T1, elevenlabs_voice_id: `clone-${n}`, training_status: "ready", is_default: true, did_agent_id: null })),
    agent_avatar_assets: [...FACED].map((n) => ({
      id: `twin-${n}`, agent_id: `a-${n}`, brokerage_id: T1, did_avatar_id: `avt-${n}`, simli_face_id: null, voice_id: voiceOf(n), status: "ready",
      is_default: true, approval_status: "approved", did_agent_id: null, label: `${n} twin`, source_type: "photo", created_at: "2026-05-01T00:00:00.000Z",
    })),
    agent_voice_consents: consents,
    // OWNER RULING 28 (2026-12-23, "Require consent for both"): no face animates unless its owner's on-camera consent is on record
    // and live. Every face here was minted under its owner's consent (app/api/did/create-avatar asks it), so the world records it.
    agent_did_consents: [...FACED].map((n) => ({ id: `dc-${n}`, agent_id: `a-${n}`, did_consent_id: "SIMULATED", consent_text: "SIMULATED", status: "verified", verified_at: "2026-05-01T00:00:00.000Z", language: "en", source_url: null, revoked_at: null })),
    teams: [], locations: [], ai_identity_profiles: [], ai_isa_settings: [], tasks: [], narration_cache: [], vendor_usage_tracking: [],
    agent_action_ledger: [], ai_video_projects: [], video_render_log: [], contacts: [],
  }, { unique: { agent_action_ledger: [["idempotency_key"]] }, uuidIds: true, stampCreatedAt: true, ...mem })
  ;(db as any).storage = { from: (bucket: string) => ({ upload: async (path: string, bytes: any) => { G.__G.blobs[`${bucket}/${path}`] = Buffer.from(bytes); return { data: { path }, error: null } }, download: async () => ({ data: null, error: { message: "object not found" } }) }) }
  return db
}
function reset(o: { ledger: boolean } = { ledger: true }, mem: MemOptions = {}): MemClient {
  const db = world(o, mem); G.__G.mem = db; G.__G.didPosts = []; G.__G.el = 0; G.__G.elVoices = []; G.__G.blobs = {}; G.__G.write = null; return db
}
function asSession(w: { userId: string; agentId: string | null; brokerageId: string; userType: string; actorUserId?: string; isImpersonating?: boolean }) {
  G.__G.write = { impersonatorUserId: null, readOnly: false, ...w, actorUserId: w.actorUserId ?? w.userId, isImpersonating: w.isImpersonating ?? false }
}
/** A client whose INSERT into agent_voice_consents naming `col` is refused exactly as PostgREST refuses it before the packet:
 *  PGRST204, the whole row, nothing written (SIMULATED — the in-memory fake itself answers 42703). Counts the attempts. */
function pgrst204(db: MemClient, col: string): { client: MemClient; attempts: () => number } {
  let n = 0
  const client = new Proxy(db as any, {
    get(t, k) {
      if (k !== "from") return t[k]
      return (table: string) => {
        const b = t.from(table)
        if (table !== "agent_voice_consents") return b
        const realInsert = b.insert
        b.insert = (rowOrRows: Row | Row[]) => {
          const rows = Array.isArray(rowOrRows) ? rowOrRows : [rowOrRows]
          if (!rows.some((r) => col in r)) return realInsert(rowOrRows)
          n++
          const refused = { data: null, error: { code: "PGRST204", message: `Could not find the '${col}' column of 'agent_voice_consents' in the schema cache` } }
          const rb: any = { select: () => rb, maybeSingle: async () => refused, single: async () => refused, then: (res: any, rej: any) => Promise.resolve(refused).then(res, rej) }
          return rb
        }
        return b
      }
    },
  }) as MemClient
  return { client, attempts: () => n }
}

process.env.DID_API_KEY = "fixture-did"
process.env.NEXT_PUBLIC_APP_URL = "https://app.example.test"
process.env.ELEVENLABS_API_KEY = ENV.ELEVENLABS_API_KEY
process.env.DID_CUSTOM_LLM_KEY = "fixture-custom-llm-key"

async function main() {
  console.log(`wave159-y8-guard — ROOT=${ROOT}`)
  const contract = await load("lib/did/contract.ts")
  const route = await load("lib/did/speech-route.ts")
  const ledger = await load("lib/did/voice-consent.ts")
  const relay = await load("lib/voice/conversation-relay.ts")
  const drop = await load("lib/voice/render-voice-drop.ts")
  const agents = await load("lib/did/agents.ts")
  const realism = await load("lib/video/realism-profile.ts")
  const roles = await load("lib/auth/resolve-user-role.ts")
  const studio = await load("app/actions/twin-studio.ts")
  globalThis.fetch = (async () => new Response("SIMULATED: no network in this guard", { status: 599 })) as typeof fetch

  const check2 = (db: MemClient, req: Row) => drive(() => route.checkTwinGrant(db, { tenantId: T1, now: FIXED_NOW, ...req }))
  const phone = (db: MemClient, voiceId: string, direction?: "inbound" | "outbound", tenantId: string = T1) => drive(() => relay.gatedPhoneVoiceAttrs(db, { voiceId, tenantId, ...(direction ? { direction } : {}) }, ENV))
  const render = (voiceId: string, tenant: string = T1) => drive(() => drop.renderVoiceDrop({ script: "Hi, it's the team at the brokerage — call us back when you can.", voiceId, brokerageId: tenant, storageKeyHint: `y8-${voiceId}` }))
  const voiceOn = (attrs: any) => String(attrs?.voice ?? "")
  const STOCK_DISCLOSURE = route.STOCK_VOICE_DISCLOSURE
  const NEUTRAL_LABEL = route.NEUTRAL_STOCK_VOICE_LABEL
  const haveGate = typeof route.checkTwinGrant === "function" && typeof route.stockPresentation === "function"

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§0 the grant-check interface (committed first, for Y7A and Y1B)")
  check("lib/did/speech-route.ts exports checkTwinGrant, stockPresentation, presentsAsAgent, honestPromptForVoice, stockVoiceHonestyLines (ABSENT AT BASE)",
    haveGate && typeof route.presentsAsAgent === "function" && typeof route.honestPromptForVoice === "function" && typeof route.stockVoiceHonestyLines === "function")
  check("lib/did/voice-consent.ts exports the ledger: readTwinGrantTerms, writeTwinGrantRow, recordTwinGrantEvidence, revokeTwinLikenessEverywhere (ABSENT AT BASE)",
    ["readTwinGrantTerms", "writeTwinGrantRow", "recordTwinGrantEvidence", "revokeTwinLikenessEverywhere", "grantRowIsLive"].every((f) => typeof ledger[f] === "function"))
  check("lib/did/contract.ts holds ONE DG-02 vocabulary: channels, recipient classes (narrowest first), script classes, the three phases, the four purposes as uses, a versioned grant wording",
    Array.isArray(contract.TWIN_CHANNELS) && contract.TWIN_CHANNELS.includes("website_embed") && contract.TWIN_RECIPIENT_CLASSES?.[0] === "self" && contract.TWIN_RECIPIENT_CLASSES?.at(-1) === "public"
      && contract.TWIN_SCRIPT_CLASSES?.[0] === "reviewed_by_person" && JSON.stringify(contract.TWIN_USE_PHASES) === JSON.stringify(["render", "call", "playback"])
      && Object.keys(contract.DG02_PURPOSES ?? {}).sort().join() === "customer_service,outbound_calls,personal_clip,presentation_narration"
      && Object.values(contract.DG02_PURPOSES ?? {}).every((p: any) => p.uses.every((u: string) => ALL_USES.includes(u)))
      && contract.TWIN_GRANT_WORDING?.version === GV && ["PENDING APPROVAL BY VIPAgents.ai", "APPROVED"].includes(contract.TWIN_GRANT_WORDING?.approval) /* WORDING MOVED 2026-12-30 (owner ruling "clear the counsel wording"): was "PENDING OWNER / COUNSEL APPROVAL"; the retired label is refused below */
      && Array.isArray(contract.TWIN_GRANT_VERSIONS) && contract.TWIN_GRANT_VERSIONS.includes(GV)
      && ["honoured_within_wording", "regrant_required"].includes(contract.PRE_LEDGER_CONSENT_DECISION),
    { channels: contract.TWIN_CHANNELS, gv: GV, approval: contract.TWIN_GRANT_WORDING?.approval, preLedger: contract.PRE_LEDGER_CONSENT_DECISION })
  // WORDING MOVED 2026-12-30 — CONTROL: the label set above accepts only the two current values, so the retired counsel label is refused.
  const grantLabelOk = (v: unknown) => ["PENDING APPROVAL BY VIPAgents.ai", "APPROVED"].includes(String(v))
  check("CONTROL: the grant wording's label check refuses the retired \"PENDING OWNER / COUNSEL APPROVAL\" and any counsel label, and the twin and voice wordings carry the current one",
    !grantLabelOk("PENDING OWNER / COUNSEL APPROVAL") && !grantLabelOk("PENDING COUNSEL REVIEW") && grantLabelOk(contract.TWIN_GRANT_WORDING?.approval) && grantLabelOk(contract.VOICE_CONSENT_WORDING?.approval),
    { twin: contract.TWIN_GRANT_WORDING?.approval, voice: contract.VOICE_CONSENT_WORDING?.approval })

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A N15 POSITIVE — a licensed stock voice works in chat, widget, live and phone without cloning, and says it is an AI")
  if (!haveGate) check("§A needs checkTwinGrant (ABSENT AT BASE)", false)
  else {
    {
      const db = reset()
      const gusRows = db.tables.agent_voice_consents.filter((r) => r.agent_id === "a-gus").length
      const widget = await check2(db, { voiceId: RACHEL, likenessId: PUBLIC_FACE, use: "live_avatar_agent", channel: "website_embed", domain: "https://www.gus-realty.example/homes?x=1", phase: "playback" })
      const w = widget.r
      check("WIDGET · a stock voice + a public presenter on a named website → allowed with NO clone consent on file (the agent has 0 consent rows), presented as an AI assistant",
        gusRows === 0 && w?.allowed === true && w.voice?.kind === "stock" && w.voice?.voiceId === RACHEL && w.grant === null
          && w.presentation?.mayPresentAsAgent === false && w.presentation?.persona === "agents_ai_assistant" && w.presentation?.disclosure === STOCK_DISCLOSURE && w.phase === "playback",
        { w, threw: widget.threw, gusRows })
      const chat = await check2(db, { voiceId: RACHEL, use: "live_avatar_agent", channel: "in_app", phase: "call" })
      check("CHAT · the same stock voice in the app's chat → allowed, discloses automation, never the agent", chat.r?.allowed === true && chat.r?.presentation?.discloseAutomation === true && chat.r?.presentation?.mayPresentAsAgent === false, chat.r)
      const live = await drive(() => route.decideLiveAgentSpeech(db, { agentId: "a-gus", tenantId: T1, voiceId: RACHEL, context: { channel: "website_embed", domain: "gus-realty.example" } }))
      check("LIVE · decideLiveAgentSpeech for an agent with no clone, a stock voice, on a named website → ok, NOT through our ElevenLabs key, stock presentation",
        live.r?.ok === true && live.r?.speaksThroughOurKey === false && live.r?.presentation?.mayPresentAsAgent === false && live.r?.presentation?.disclosure === STOCK_DISCLOSURE, live.r)
      const call = await phone(db, RACHEL, "inbound")
      check("PHONE · gatedPhoneVoiceAttrs with the stock voice on an inbound call → that voice answers, no refusal, discloses automation, never the agent",
        voiceOn(call.r?.attrs).startsWith(`${RACHEL}-`) && !call.r?.refusedCode && !call.r?.neutralVoiceLabel && call.r?.presentation?.mayPresentAsAgent === false && call.r?.presentation?.disclosure === STOCK_DISCLOSURE, call.r)
      check("…and the stock positive wrote nothing and synthesised nothing (a gate is a read)", db.writes.length === 0 && G.__G.el === 0, { writes: db.writes.length, el: G.__G.el })
      const own = await check2(db, { voiceId: RACHEL, likenessId: "avt-ivy", speakerUserId: "u-ivy", use: "live_avatar_agent", channel: "website_embed", domain: "ivy-homes.example", phase: "playback" })
      check("NEG · a stock voice does not let the AGENT'S OWN FACE onto a website it has no grant for (likeness_not_allowed)", own.r?.allowed === false && own.r?.code === "likeness_not_allowed", own.r)
    }
    {
      const db = reset()
      const none = await check2(db, { tenantId: null, voiceId: RACHEL, use: "live_avatar_agent", channel: "in_app", phase: "playback" })
      check("ELIGIBLE TENANT · no resolved tenant → refused twin_tenant_unresolved, said in words (the stock licence is the platform's, for its tenants)",
        none.r?.allowed === false && none.r?.code === "twin_tenant_unresolved" && /couldn't tell which account/i.test(none.r?.tenantMessage ?? ""), none.r)
      const noSite = await check2(db, { voiceId: RACHEL, use: "live_avatar_agent", channel: "website_embed", domain: "not a host", phase: "playback" })
      check("WIDGET · a website widget that names no recognisable website → refused (twin_grant_not_covering)", noSite.r?.allowed === false && noSite.r?.code === "twin_grant_not_covering", noSite.r)
      const ctl = await check2(db, { voiceId: "clone-ada", likenessId: "avt-ada", speakerUserId: "u-ada", use: "live_avatar_agent", channel: "website_embed", domain: "ada-homes.example", phase: "playback" })
      const c = ctl.r
      check("POSITIVE CONTROL · a clone + face granted for EXACTLY this website → allowed as the agent's digital twin, citing its ledger row and version (the stock result above is not the gate always saying \"stock\")",
        c?.allowed === true && c.voice?.kind === "clone" && c.grant?.rowId === "vc-ada" && c.grant?.version === GV && c.presentation?.mayPresentAsAgent === true
          && c.presentation?.persona === "agents_digital_twin" && c.presentation?.disclosure === route.TWIN_DISCLOSURE && /^twin grant vc-ada/.test(c.likeness?.evidence ?? ""), c)
      // R28 REGRESSION CONTROL: the same granted twin with its owner's on-camera consent NOT on record is refused — a grant alone
      // no longer animates a face (owner ruling 28).
      const kept = db.tables.agent_did_consents; db.tables.agent_did_consents = []
      const r28 = await check2(db, { voiceId: "clone-ada", likenessId: "avt-ada", speakerUserId: "u-ada", use: "live_avatar_agent", channel: "website_embed", domain: "ada-homes.example", phase: "playback" })
      db.tables.agent_did_consents = kept
      check("R28 REGRESSION CONTROL · the same twin, granted for this website, with no on-camera consent on record → refused likeness_not_allowed, naming the next step",
        r28.r?.allowed === false && r28.r?.code === "likeness_not_allowed" && /no on-camera consent on record/.test(r28.r?.tenantMessage ?? ""), r28.r)
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§B N15 NEGATIVE — an unauthorized grant cannot render, call or play")
  if (typeof contract.twinGrantGap !== "function" || typeof contract.twinGrantTermsOf !== "function") check("§B the pure rule twinGrantGap / twinGrantTermsOf (ABSENT AT BASE)", false)
  else {
    // THE PURE RULE (lib/did/contract.ts twinGrantGap — its @proofSeam), on fixture terms, before any door.
    const gap = (t: Row, uses: string[], ctx: Row, who: string | null) => contract.twinGrantGap(contract.twinGrantTermsOf(t), uses, ctx, who)?.gap ?? null
    const full = terms("u-ada"), mid = terms("u-ada", { recipientClasses: ["leads"], scriptClasses: ["approved_template"] })
    check("RULE · POSITIVE CONTROL: a full grant covers an outbound call, a named website (scheme, \"www.\", path and case ignored) and an unlabelled use",
      gap(full, ["ai_isa_phone"], { channel: "phone_outbound" }, "u-ada") === null && gap(full, ["live_avatar_agent"], { channel: "website_embed", domain: "HTTPS://WWW.Ada-Homes.example/listings?x=1" }, "u-ada") === null
        && gap(full, ALL_USES, {}, "u-ada") === null)
    check("RULE · the grantor must be the person: no person, another person, a staff hand, or an unknown recording method (read as staff evidence) → \"grantor\"",
      gap(full, ["ai_isa_phone"], {}, null) === "grantor" && gap(full, ["ai_isa_phone"], {}, "u-ben") === "grantor" && gap(terms("u-ada", { recordedByUserId: "u-co" }), ["ai_isa_phone"], {}, "u-ada") === "grantor"
        && gap(terms("u-ada", { recordingMethod: "forged_by_hand" }), ["ai_isa_phone"], {}, "u-ada") === "grantor" && contract.twinGrantTermsOf({ ...full, recordingMethod: "forged_by_hand" })?.recordingMethod === "staff_recorded_evidence")
    check("RULE · reach is ordered: a grant to new leads covers known contacts but not the public; approved templates cover reviewed words but not words the AI writes; an unnamed website is refused",
      gap(mid, ["presentation_clips"], { channel: "in_app", recipientClass: "known_contacts", scriptClass: "reviewed_by_person" }, "u-ada") === null
        && gap(mid, ["presentation_clips"], { channel: "in_app", recipientClass: "public", scriptClass: "reviewed_by_person" }, "u-ada") === "recipient_class"
        && gap(mid, ["presentation_clips"], { channel: "in_app", recipientClass: "known_contacts", scriptClass: "model_generated" }, "u-ada") === "script_class"
        && gap(full, ["live_avatar_agent"], { channel: "website_embed", domain: "evil.example" }, "u-ada") === "domain"
        && gap(terms("u-ada", { grantVersion: "twin-grant-2000-01-01.retired" }), ["ai_isa_phone"], {}, "u-ada") === "grant_version")
  }
  if (!haveGate) check("§B needs checkTwinGrant (ABSENT AT BASE)", false)
  else {
    {
      // Staff-recorded evidence ONLY (dee): never a consent.
      const db = reset()
      const r = await render("clone-dee")
      check("RENDER · staff evidence only → the voicemail renders in the NEUTRAL stock voice, labelled; the clone is never synthesised",
        r.r?.ok === true && r.r?.neutralVoiceLabel === NEUTRAL_LABEL && G.__G.elVoices.join() === RACHEL, { r: r.r, voices: G.__G.elVoices, threw: r.threw })
      const c = await phone(db, "clone-dee", "outbound")
      check("CALL · staff evidence only → the neutral voice answers, refusedCode voice_consent_missing, presented as an AI assistant",
        voiceOn(c.r?.attrs).startsWith(`${RACHEL}-`) && c.r?.refusedCode === "voice_consent_missing" && c.r?.presentation?.mayPresentAsAgent === false, c.r)
      const p = await check2(db, { voiceId: "clone-dee", speakerUserId: "u-dee", use: "presentation_clips", channel: "client_portal", phase: "playback" })
      check("PLAYBACK · staff evidence only → refused voice_consent_missing, the permitted fallback named (the neutral voice)", p.r?.allowed === false && p.r?.code === "voice_consent_missing" && p.r?.neutralVoiceId === RACHEL, p.r)
      const f = await check2(db, { likenessId: "avt-dee", speakerUserId: "u-dee", use: "presentation_clips", channel: "in_app", phase: "render" })
      check("FACE · staff evidence only → refused, in words: recorded by staff, not yet confirmed by the person", f.r?.allowed === false && f.r?.code === "likeness_not_allowed" && /recorded by staff/i.test(f.r?.tenantMessage ?? ""), f.r)
    }
    {
      const db = reset()
      const forged = await check2(db, { voiceId: "clone-fay", speakerUserId: "u-fay", use: "live_avatar_agent", channel: "in_app", phase: "call" })
      check("FORGED GRANTOR · a row whose terms were recorded by another hand (recordedBy ≠ the person) is not the person's grant → twin_grant_not_covering, \"not given by the person\"",
        forged.r?.allowed === false && forged.r?.code === "twin_grant_not_covering" && /not given by the person/.test(forged.r?.tenantMessage ?? ""), forged.r)
      const stale = await check2(db, { voiceId: "clone-gil", speakerUserId: "u-gil", use: "live_avatar_agent", channel: "in_app", phase: "call" })
      check("STALE WORDING · a grant recorded under a retired wording version → refused, \"wording that has since changed\"",
        stale.r?.allowed === false && stale.r?.code === "twin_grant_not_covering" && /wording that has since changed/.test(stale.r?.tenantMessage ?? ""), stale.r)
      const ben = (req: Row) => check2(db, { voiceId: "clone-ben", speakerUserId: "u-ben", use: "presentation_clips", phase: "render", ...req })
      const okBen = await ben({ channel: "in_app", recipientClass: "known_contacts", scriptClass: "reviewed_by_person" })
      check("POSITIVE CONTROL · a NARROW grant used exactly within it (in the app, to known contacts, words a person reviewed) → allowed", okBen.r?.allowed === true && okBen.r?.grant?.rowId === "vc-ben", okBen.r)
      const cases: Array<[string, Row, RegExp]> = [
        ["a channel it was not granted (outbound calls)", { channel: "phone_outbound", recipientClass: "known_contacts", scriptClass: "reviewed_by_person" }, /hasn't allowed it on: phone calls placed to people/],
        ["an audience wider than granted (new leads)", { channel: "in_app", recipientClass: "leads", scriptClass: "reviewed_by_person" }, /hasn't allowed it to reach new leads/],
        ["words the AI writes when only reviewed words were granted", { channel: "in_app", recipientClass: "known_contacts", scriptClass: "model_generated" }, /hasn't allowed it to say words the ai writes/i],
        ["an UNLABELLED use (judged at the widest reach of the use — omission never stretches a grant)", {}, /hasn't allowed it on/],
      ]
      for (const [label, req, words] of cases) {
        const r = await ben(req)
        check(`NEG · ${label} → twin_grant_not_covering, said in words`, r.r?.allowed === false && r.r?.code === "twin_grant_not_covering" && words.test(r.r?.tenantMessage ?? ""), r.r)
      }
      const site = await check2(db, { voiceId: "clone-ada", speakerUserId: "u-ada", use: "live_avatar_agent", channel: "website_embed", domain: "someone-else.example", phase: "playback" })
      check("NEG · a website the owner did not name → refused, naming the website", site.r?.allowed === false && site.r?.code === "twin_grant_not_covering" && /the website someone-else\.example/.test(site.r?.tenantMessage ?? ""), site.r)
      const foreign = await check2(db, { tenantId: T2, voiceId: "clone-ada", use: "live_avatar_agent", channel: "in_app", phase: "call" })
      check("NEG · another tenant asking for the clone → voice_not_yours", foreign.r?.allowed === false && foreign.r?.code === "voice_not_yours", foreign.r)
      const otherAgent = await check2(db, { voiceId: "clone-ada", speakerUserId: "u-ben", use: "live_avatar_agent", channel: "in_app", phase: "call" })
      check("NEG · another agent speaking in the clone → voice_not_yours", otherAgent.r?.allowed === false && otherAgent.r?.code === "voice_not_yours", otherAgent.r)
    }
    {
      // The real doors, a narrow grant vs a full one.
      const db = reset()
      const narrow = await render("clone-ben")
      check("RENDER (door) · a voicemail drop in a clone whose grant does not reach outbound calls → neutral voice, labelled; 0 syntheses in the clone",
        narrow.r?.ok === true && narrow.r?.neutralVoiceLabel === NEUTRAL_LABEL && !G.__G.elVoices.includes("clone-ben"), { r: narrow.r, voices: G.__G.elVoices })
      G.__G.elVoices = []
      const full = await render("clone-ada")
      check("POSITIVE CONTROL (door) · the same drop in a clone granted for outbound calls → speaks in that clone, unlabelled", full.r?.ok === true && !full.r?.neutralVoiceLabel && G.__G.elVoices.join() === "clone-ada", { r: full.r, voices: G.__G.elVoices })
      const cBen = await phone(db, "clone-ben", "outbound")
      const cAda = await phone(db, "clone-ada", "outbound")
      check("CALL (door) · narrow grant → the neutral voice answers (twin_grant_not_covering); the full grant → the clone answers and may speak as the agent",
        voiceOn(cBen.r?.attrs).startsWith(`${RACHEL}-`) && cBen.r?.refusedCode === "twin_grant_not_covering" && voiceOn(cAda.r?.attrs).startsWith("clone-ada-") && cAda.r?.presentation?.mayPresentAsAgent === true,
        { ben: cBen.r, ada: cAda.r })
      const lBen = await drive(() => route.decideLiveAgentSpeech(db, { agentId: "a-ben", tenantId: T1, voiceId: "clone-ben", context: { channel: "website_embed", domain: "ben-homes.example" } }))
      const lAda = await drive(() => route.decideLiveAgentSpeech(db, { agentId: "a-ada", tenantId: T1, voiceId: "clone-ada", context: { channel: "website_embed", domain: "ada-homes.example" } }))
      check("LIVE (door) · the live agent on a website: the narrow grant is refused; the clone granted for that site is allowed through our key, as the agent's twin",
        lBen.r?.ok === false && lBen.r?.code === "twin_grant_not_covering" && lAda.r?.ok === true && lAda.r?.speaksThroughOurKey === true && lAda.r?.presentation?.mayPresentAsAgent === true, { ben: lBen.r, ada: lAda.r })
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§C revoke or leave disables every path at once; the provider deletion is a recorded human task")
  if (!haveGate || typeof studio.withdrawMyTwinGrant !== "function") check("§C needs checkTwinGrant and withdrawMyTwinGrant (ABSENT AT BASE)", false)
  else {
    {
      const db = reset()
      const r = await render("clone-eve")
      const c = await phone(db, "clone-eve", "inbound")
      const p = await check2(db, { voiceId: "clone-eve", speakerUserId: "u-eve", use: "presentation_clips", channel: "in_app", phase: "playback" })
      const f = await check2(db, { likenessId: "avt-eve", speakerUserId: "u-eve", use: "presentation_clips", channel: "in_app", phase: "playback" })
      check("WITHDRAWN · render (neutral, labelled), call (neutral, voice_consent_revoked), playback (voice_consent_revoked) and the face (withdrawn) are all refused",
        r.r?.neutralVoiceLabel === NEUTRAL_LABEL && !G.__G.elVoices.includes("clone-eve") && c.r?.refusedCode === "voice_consent_revoked" && voiceOn(c.r?.attrs).startsWith(`${RACHEL}-`)
          && p.r?.allowed === false && p.r?.code === "voice_consent_revoked" && f.r?.allowed === false && /withdrawn/.test(f.r?.tenantMessage ?? ""),
        { render: r.r, call: c.r, play: p.r, face: f.r })
    }
    {
      const db = reset()
      const before = { render: await render("clone-ada"), call: await phone(db, "clone-ada", "outbound"), play: await check2(db, { voiceId: "clone-ada", speakerUserId: "u-ada", use: "presentation_clips", channel: "email", phase: "playback" }), face: await check2(db, { likenessId: "avt-ada", speakerUserId: "u-ada", use: "presentation_clips", channel: "email", phase: "playback" }) }
      check("BEFORE (positive control) · the granted twin renders, calls, plays and shows its face",
        before.render.r?.ok === true && !before.render.r?.neutralVoiceLabel && voiceOn(before.call.r?.attrs).startsWith("clone-ada-") && before.play.r?.allowed === true && before.face.r?.allowed === true,
        { render: before.render.r, call: before.call.r, play: before.play.r, face: before.face.r })
      asSession({ userId: "u-ada", agentId: "a-ada", brokerageId: T1, userType: "agent" })
      const w = await drive(() => studio.withdrawMyTwinGrant({ twinId: "twin-ada" }))
      G.__G.elVoices = []
      const after = { render: await render("clone-ada"), call: await phone(db, "clone-ada", "outbound"), play: await check2(db, { voiceId: "clone-ada", speakerUserId: "u-ada", use: "presentation_clips", channel: "email", phase: "playback" }), face: await check2(db, { likenessId: "avt-ada", speakerUserId: "u-ada", use: "presentation_clips", channel: "email", phase: "playback" }) }
      const row = db.tables.agent_voice_consents.find((x) => x.id === "vc-ada")
      check("WITHDRAW (the person, Twin Studio) · one action withdraws the grant row (kept, stamped) and leaves a receipt avatar.twin_grant.withdraw",
        w.r?.ok === true && w.r?.withdrawn >= 1 && !!row?.revoked_at && row?.revoked_by_user_id === "u-ada" && db.tables.agent_action_ledger.some((x) => x.action === "avatar.twin_grant.withdraw"),
        { w: w.r, threw: w.threw, row })
      check("AFTER · render → neutral, labelled, 0 clone syntheses; call → neutral (voice_consent_revoked); playback → refused; the face → refused — all at once",
        after.render.r?.neutralVoiceLabel === NEUTRAL_LABEL && !G.__G.elVoices.includes("clone-ada") && after.call.r?.refusedCode === "voice_consent_revoked"
          && after.play.r?.allowed === false && after.play.r?.code === "voice_consent_revoked" && after.face.r?.allowed === false,
        { render: after.render.r, call: after.call.r, play: after.play.r, face: after.face.r })
      const tasks = db.tables.tasks.filter((t) => t.source === "voice_revocation").map((t) => String(t.description))
      check("PROVIDER DELETION · no verified deletion call is wired → a HUMAN TASK row for the voice AND one for the face (never a claimed deletion); the reach is stamped on the row",
        tasks.some((t) => /voice clone-ada/.test(t)) && tasks.some((t) => /face avt-ada/.test(t)) && row?.revocation_reach?.providerVoice?.attempted === false, { tasks, reach: row?.revocation_reach })
    }
    {
      // A FACE WHOSE GRANT CANNOT BE WITHDRAWN (integrator, 2026-12-09): the voice withdraws, the face's ledger read is refused.
      // "Revoke disables all paths at once" — the answer must be a REFUSAL that says what was withdrawn, never ok while the face's
      // grant still stands (the first version returned ok: true here).
      const db = reset()
      const refuseWhenArg = (client: MemClient, table: string, needle: string): MemClient => new Proxy(client, { get(t, k) {
        if (k !== "from") return Reflect.get(t, k)
        return (name: string) => {
          const b = (t as any).from(name)
          if (name !== table) return b
          let hit = false
          const wrap = (obj: any): any => new Proxy(obj, { get(o, m) {
            const v = Reflect.get(o, m)
            if (m === "then") return hit ? (res: any, rej: any) => Promise.resolve({ data: null, error: { message: "permission denied (planted)", code: "42501" } }).then(res, rej) : (typeof v === "function" ? v.bind(o) : v)
            if (typeof v !== "function") return v
            return (...args: unknown[]) => { if (JSON.stringify(args).includes(needle)) hit = true; const r = v.apply(o, args); return r && typeof r === "object" ? wrap(r) : r }
          } })
          return wrap(b)
        }
      } }) as MemClient
      G.__G.mem = refuseWhenArg(db, "agent_voice_consents", "avt-ada")
      asSession({ userId: "u-ada", agentId: "a-ada", brokerageId: T1, userType: "agent" })
      const w = await drive(() => studio.withdrawMyTwinGrant({ twinId: "twin-ada" }))
      const row = db.tables.agent_voice_consents.find((x) => x.id === "vc-ada")
      check("WITHDRAW · PARTIAL — the voice withdraws but the face's grant cannot be read: the answer is a refusal that says what was withdrawn and that the face's grant still stands (never ok)",
        w.r?.ok === false && (w.r?.withdrawn ?? 0) >= 1 && /could not be withdrawn/.test(String(w.r?.error ?? "")) && !!row?.revoked_at, { w: w.r, threw: w.threw, row })
    }
    {
      // AN AGENT LEAVES (159M's door, extended to face-only grants).
      const db = reset()
      const b1 = await check2(db, { voiceId: "clone-cal", speakerUserId: "u-cal", use: "presentation_clips", channel: "in_app", phase: "render" })
      const b2 = await check2(db, { likenessId: "avt-cal-2", use: "presentation_clips", channel: "in_app", phase: "render" })
      check("LEAVE · before (positive control): the departing agent's voice and a face-only grant are both usable", b1.r?.allowed === true && b2.r?.allowed === true && /^twin grant vc-cal-face/.test(b2.r?.likeness?.evidence ?? ""), { b1: b1.r, b2: b2.r })
      db.tables.agents.find((a) => a.id === "a-cal")!.is_active = false
      const out = await drive(() => ledger.revokeAgentLikenessEverywhere(db, { brokerageId: T1, agentId: "a-cal", userId: "u-cal", revokedByUserId: "u-co" }))
      const a1 = await check2(db, { voiceId: "clone-cal", speakerUserId: "u-cal", use: "presentation_clips", channel: "in_app", phase: "render" })
      const a2 = await check2(db, { likenessId: "avt-cal-2", use: "presentation_clips", channel: "in_app", phase: "render" })
      const a3 = await check2(db, { likenessId: "avt-cal", use: "presentation_clips", channel: "in_app", phase: "render" })
      const faceRow = db.tables.agent_voice_consents.find((x) => x.id === "vc-cal-face")
      check("LEAVE · after: the voice (voice_consent_revoked), the face-only grant (withdrawn row) and the twin's face are all refused; the face-only row is stamped, not deleted",
        a1.r?.code === "voice_consent_revoked" && a2.r?.allowed === false && a3.r?.allowed === false && !!faceRow?.revoked_at && (out.r?.errors ?? []).length === 0,
        { a1: a1.r, a2: a2.r, a3: a3.r, out: out.r, threw: out.threw })
      const hal = await check2(db, { likenessId: "avt-hal", use: "presentation_clips", channel: "in_app", phase: "render" })
      check("LEAVE · a deactivated agent's face with NO ledger row (recorded before the ledger) → refused, \"no longer active\"", hal.r?.allowed === false && /no longer active/.test(hal.r?.tenantMessage ?? ""), hal.r)
      const ivyApp = await check2(db, { likenessId: "avt-ivy", speakerUserId: "u-ivy", use: "presentation_clips", channel: "in_app", phase: "render" })
      const ivySite = await check2(db, { likenessId: "avt-ivy", speakerUserId: "u-ivy", use: "live_avatar_agent", channel: "website_embed", domain: "ivy-homes.example", phase: "playback" })
      // THE OWNER'S SWITCH (contract.ts PRE_LEDGER_CONSENT_DECISION) decides the in-app answer; a website is refused either way.
      const honoured = contract.PRE_LEDGER_CONSENT_DECISION === "honoured_within_wording"
      check(`POSITIVE CONTROL · an ACTIVE agent's pre-ledger face follows the owner's switch in the app (${contract.PRE_LEDGER_CONSENT_DECISION}: ${honoured ? "shown" : "refused until re-granted"}), and is refused on a website it has no grant for`,
        (honoured ? ivyApp.r?.allowed === true : ivyApp.r?.allowed === false) && ivySite.r?.allowed === false && /no grant naming this website/.test(ivySite.r?.tenantMessage ?? ""), { app: ivyApp.r, site: ivySite.r })
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§D a stock voice never speaks AS the agent")
  if (typeof route.presentsAsAgent !== "function" || typeof route.honestPromptForVoice !== "function") check("§D needs presentsAsAgent / honestPromptForVoice (ABSENT AT BASE)", false)
  else {
    const P = route.presentsAsAgent
    const liveLine = /"(Never say you are an AI[^"]*)"/.exec(raw("lib/did/agents.ts"))?.[1] ?? ""
    const rule3 = String(realism.SPOKEN_REALISM_DIRECTIVE ?? "").split("\n").find((l: string) => /^3\./.test(l)) ?? ""
    check("POSITIVE CONTROL · the detector flags the live realism line, the spoken-realism rule 3, \"Hi, I'm Jordan\" and \"This is Jordan Lee\" for an agent named Jordan Lee",
      liveLine.length > 0 && P(liveLine, null) && rule3.length > 0 && P(rule3, null) && P("Hi, I'm Jordan, your agent.", "Jordan Lee") && P("This is Jordan Lee calling back.", "Jordan Lee"), { liveLine, rule3 })
    const honest = String(route.stockVoiceHonestyLines("Jordan Lee")).split("\n")
    check("…and does NOT flag the honesty lines themselves (\"You are Jordan Lee's AI assistant\"), \"I'm Jordan's assistant\", or the stock disclosure",
      honest.length === 3 && honest.every((l: string) => !P(l, "Jordan Lee")) && String(route.stockVoiceHonestyLines(null)).split("\n").every((l: string) => !P(l, null))
        && !P("I'm Jordan's assistant.", "Jordan Lee") && !P(STOCK_DISCLOSURE, "Jordan Lee"), honest)
    const prompt = String(realism.SPOKEN_REALISM_DIRECTIVE ?? "")
    const made = String(route.honestPromptForVoice(prompt, { mayPresentAsAgent: false, agentName: null }))
    const lines = made.split("\n")
    check("PROMPT · a stock voice's live prompt (the spoken-realism charter the custom LLM folds in every turn) loses \"you are speaking AS the agent / never refer to yourself as an AI\" and gains the honesty lines — no line left presents as the agent",
      prompt.length > 0 && lines.every((l) => !P(l, null)) && !made.includes(rule3) && /AI assistant/.test(made) && made.includes(prompt.split("\n")[1] ?? "\u0000"), { lines: lines.length })
    check("PROMPT · a clone granted to speak as the agent keeps its prompt unchanged (its live disclosure is the owner-held wording)", route.honestPromptForVoice(prompt, { mayPresentAsAgent: true }) === prompt)
    if (typeof agents.ensureDIDAgent === "function") {
      reset()
      const stock = await drive(() => agents.ensureDIDAgent({ agentId: "a-gus", presenterId: "avt_fixture_gus", elevenLabsVoiceId: RACHEL, agentName: "Gus Moreno" }))
      const post = G.__G.didPosts[0]
      const ins = String(post?.body?.llm?.instructions ?? "")
      check("LIVE AGENT · a stock-voiced D-ID agent is created with instructions that say it is the agent's AI assistant and never present as the agent; our ElevenLabs key is not handed over",
        stock.r?.ok === true && G.__G.didPosts.length === 1 && ins.length > 0 && !P(ins, "Gus Moreno") && /AI assistant/.test(ins) && !Object.keys(post?.headers ?? {}).some((k) => /external/i.test(k)),
        { r: stock.r, threw: stock.threw, ins })
      reset()
      const clone = await drive(() => agents.ensureDIDAgent({ agentId: "a-ada", presenterId: "avt_fixture_ada", elevenLabsVoiceId: "clone-ada", agentName: "Ada Park" }))
      const cpost = G.__G.didPosts[0]
      check("POSITIVE CONTROL · the same scan DOES see a clone-voiced agent's realism instructions (\"you ARE the agent\") and the external key — so the stock result above is a finding, not a blind scan",
        clone.r?.ok === true && P(String(cpost?.body?.llm?.instructions ?? ""), "Ada Park") && Object.keys(cpost?.headers ?? {}).some((k) => /external/i.test(k)), { r: clone.r, ins: cpost?.body?.llm?.instructions })
    } else check("lib/did/agents.ts ensureDIDAgent loads", false)
    {
      const llm = blankStrings(code("app/api/did/custom-llm/route.ts"))
      check("WIRING · app/api/did/custom-llm runs every turn's prompt through honestPromptForVoice and sends THAT prompt (system: turnSystemPrompt)",
        /\bhonestPromptForVoice\s*\(/.test(llm) && /\bsystem:\s*turnSystemPrompt\b/.test(llm), llm.length)
      check("POSITIVE CONTROL · the same call pattern finds honestPromptForVoice( where it is defined (speech-route.ts)", /\bhonestPromptForVoice\s*\(/.test(blankStrings(code("lib/did/speech-route.ts"))))
      const agentsSrc = blankStrings(code("lib/did/agents.ts"))
      check("WIRING · lib/did/agents.ts builds a stock voice's instructions from stockVoiceHonestyLines (the one honesty text)", /\bstockVoiceHonestyLines\s*\(/.test(agentsSrc))
      const inbound = code("app/api/voice/twilio/inbound/route.ts"), outbound = code("app/api/voice/twilio/outbound/route.ts")
      check("WIRING · the Twilio inbound and outbound answer routes tell the phone gate their direction (a grant names the two apart)",
        /gatedPhoneVoiceAttrs\s*\([^)]*direction:\s*"inbound"/.test(inbound) && /gatedPhoneVoiceAttrs\s*\([^)]*direction:\s*"outbound"/.test(outbound))
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§E staff RECORD evidence, they never consent; the person's own grant; the evidence fingerprint")
  if (typeof ledger.writeTwinGrantRow !== "function" || typeof studio.recordTwinGrantEvidenceForAgent !== "function" || typeof studio.confirmMyTwinGrant !== "function") check("§E needs the ledger writer and the Twin Studio actions (ABSENT AT BASE)", false)
  else {
    {
      const db = reset()
      const n0 = db.tables.agent_voice_consents.length
      const base = { brokerageId: T1, agentId: "a-jo", voiceId: "clone-jo", grantorUserId: "u-jo", source: "confirmation", allowedUses: ["presentation_clips"], expiresAt: null, likenessIds: ["avt-jo"],
        terms: { channels: ["in_app"], domains: [], recipientClasses: ["known_contacts"], scriptClasses: ["reviewed_by_person"], device: { ip: null, userAgent: null } } }
      const staffGrant = await drive(() => ledger.writeTwinGrantRow(db, { ...base, kind: "grant", recordedByUserId: "u-co", recordingMethod: "grantor_in_app_click" }))
      const staffMethod = await drive(() => ledger.writeTwinGrantRow(db, { ...base, kind: "grant", recordedByUserId: "u-jo", recordingMethod: "staff_recorded_evidence" }))
      const selfEvidence = await drive(() => ledger.writeTwinGrantRow(db, { ...base, kind: "evidence", source: null, recordedByUserId: "u-jo", recordingMethod: "staff_recorded_evidence", terms: { ...base.terms, evidenceNote: "x" } }))
      const noNote = await drive(() => ledger.writeTwinGrantRow(db, { ...base, kind: "evidence", source: null, recordedByUserId: "u-co", recordingMethod: "staff_recorded_evidence" }))
      check("WRITER · a \"grant\" recorded by a staff hand, or by the method staff_recorded_evidence, is refused twin_grant_staff_is_not_consent; evidence recorded by the person themself, or with no note, is refused — 0 rows written",
        staffGrant.r?.code === "twin_grant_staff_is_not_consent" && staffMethod.r?.code === "twin_grant_staff_is_not_consent" && selfEvidence.r?.code === "twin_grant_evidence_missing" && noNote.r?.code === "twin_grant_evidence_missing"
          && db.tables.agent_voice_consents.length === n0, { staffGrant: staffGrant.r, staffMethod: staffMethod.r, selfEvidence: selfEvidence.r, noNote: noNote.r })
    }
    {
      const db = reset()
      const choice = { grantVersion: GV, uses: ["presentation_clips", "live_avatar_agent"], channels: ["in_app", "client_portal", "website_embed"], domains: ["https://www.jo-homes.example/"], recipientClasses: ["leads"], scriptClasses: ["model_generated"] }
      asSession({ userId: "u-ben", agentId: "a-ben", brokerageId: T1, userType: "agent" })
      const agentSeat = await drive(() => studio.recordTwinGrantEvidenceForAgent({ ...choice, twinId: "twin-jo", evidenceNote: "Signed release (SIMULATED fixture)" }))
      asSession({ userId: "u-co", actorUserId: "u-support", isImpersonating: true, agentId: null, brokerageId: T1, userType: "compliance_officer" })
      const acting = await drive(() => studio.recordTwinGrantEvidenceForAgent({ ...choice, twinId: "twin-jo", evidenceNote: "Signed release (SIMULATED fixture)" }))
      asSession({ userId: "u-co2", agentId: null, brokerageId: T2, userType: "compliance_officer" })
      const otherTenant = await drive(() => studio.recordTwinGrantEvidenceForAgent({ ...choice, twinId: "twin-jo", evidenceNote: "Signed release (SIMULATED fixture)" }))
      check("STAFF ACTION · refused for an agent seat, for a staff seat acting as someone else, and for another tenant's staff (the twin is looked up in the SESSION's tenant) — 0 rows",
        agentSeat.r?.ok === false && /Only brokerage staff/.test(agentSeat.r?.error ?? "") && acting.r?.ok === false && /acting as someone else/.test(acting.r?.error ?? "")
          && otherTenant.r?.ok === false && /Twin not found/.test(otherTenant.r?.error ?? "") && db.tables.agent_voice_consents.length === 9,
        { agentSeat: agentSeat.r, acting: acting.r, otherTenant: otherTenant.r })
      asSession({ userId: "u-co", agentId: null, brokerageId: T1, userType: "compliance_officer" })
      const ev = await drive(() => studio.recordTwinGrantEvidenceForAgent({ ...choice, twinId: "twin-jo", evidenceNote: "Signed likeness release, witnessed in person (SIMULATED fixture)" }))
      const evRow = db.tables.agent_voice_consents.find((x) => x.agent_id === "a-jo" && x.consented_by_user_id === null)
      check("STAFF EVIDENCE · the compliance officer of the tenant records evidence: a row with NO consenter and NO door, method staff_recorded_evidence, recorded by them for the person, device read by the server, a receipt avatar.twin_grant.evidence",
        ev.r?.ok === true && /^[0-9a-f]{64}$/.test(ev.r?.evidenceSha256 ?? "") && !!evRow && evRow.source === null && evRow.twin_grant?.recordingMethod === "staff_recorded_evidence"
          && evRow.twin_grant?.recordedByUserId === "u-co" && evRow.twin_grant?.identity?.userId === "u-jo" && evRow.twin_grant?.device?.ip === DEVICE_IP && evRow.evidence_sha256 === ev.r?.evidenceSha256
          && db.tables.agent_action_ledger.some((x) => x.action === "avatar.twin_grant.evidence"), { ev: ev.r, threw: ev.threw, evRow })
      const siteAfterEvidence = await check2(db, { voiceId: "clone-jo", speakerUserId: "u-jo", use: "live_avatar_agent", channel: "website_embed", domain: "jo-homes.example", phase: "playback" })
      const faceAfterEvidence = await check2(db, { likenessId: "avt-jo", speakerUserId: "u-jo", use: "presentation_clips", channel: "in_app", phase: "render" })
      check("EVIDENCE IS NOT CONSENT · evidence naming a website does not open it (the voice's live consent is still the pre-ledger one: refused on the site), and the face waits for the person (\"recorded by staff\")",
        siteAfterEvidence.r?.allowed === false && siteAfterEvidence.r?.code === "twin_grant_missing" && faceAfterEvidence.r?.allowed === false && /recorded by staff/.test(faceAfterEvidence.r?.tenantMessage ?? ""),
        { site: siteAfterEvidence.r, face: faceAfterEvidence.r })
      asSession({ userId: "u-jo", actorUserId: "u-support", isImpersonating: true, agentId: "a-jo", brokerageId: T1, userType: "agent" })
      const onBehalf = await drive(() => studio.confirmMyTwinGrant({ ...choice, twinId: "twin-jo", version: WORDING_VERSION }))
      check("THE PERSON ONLY · a support session acting as the agent cannot confirm the grant for them", onBehalf.r?.ok === false && /on their behalf/.test(onBehalf.r?.error ?? ""), onBehalf.r)
      asSession({ userId: "u-jo", agentId: "a-jo", brokerageId: T1, userType: "agent" })
      const mine = await drive(() => studio.confirmMyTwinGrant({ ...choice, twinId: "twin-jo", version: WORDING_VERSION }))
      const joRows = db.tables.agent_voice_consents.filter((x) => x.agent_id === "a-jo")
      const live = joRows.filter((x) => !x.revoked_at)
      const g = live[0]
      check("THE PERSON'S GRANT · confirmMyTwinGrant records ONE live row: consenter = grantor = recorder = the session person, method grantor_in_app_click, the website normalised, the face, the device from the request, and a receipt avatar.twin_grant.confirm",
        mine.r?.ok === true && live.length === 1 && g?.consented_by_user_id === "u-jo" && g?.source === "confirmation" && g?.twin_grant?.recordingMethod === "grantor_in_app_click"
          && g?.twin_grant?.identity?.userId === "u-jo" && g?.twin_grant?.recordedByUserId === "u-jo" && JSON.stringify(g?.twin_grant?.domains) === JSON.stringify(["jo-homes.example"])
          && JSON.stringify(g?.likeness_ids) === JSON.stringify(["avt-jo"]) && g?.twin_grant?.device?.ip === DEVICE_IP && g?.twin_grant?.device?.userAgent === DEVICE_UA
          && g?.provider_response?.carried_forward_from_consent_id === "vc-jo" && db.tables.agent_action_ledger.some((x) => x.action === "avatar.twin_grant.confirm"),
        { mine: mine.r, threw: mine.threw, live })
      check("HISTORY · the pre-ledger consent and the staff evidence are SUPERSEDED — stamped withdrawn and kept (3 rows for the agent), and no row of the ledger was ever deleted",
        joRows.length === 3 && joRows.filter((x) => x.revoked_at).length === 2 && !db.writes.some((x) => x.table === "agent_voice_consents" && x.op === "delete"), joRows.map((x) => ({ id: x.id, revoked: !!x.revoked_at, by: x.consented_by_user_id })))
      const site = await check2(db, { voiceId: "clone-jo", likenessId: "avt-jo", speakerUserId: "u-jo", use: "live_avatar_agent", channel: "website_embed", domain: "jo-homes.example", phase: "playback" })
      const email = await check2(db, { voiceId: "clone-jo", speakerUserId: "u-jo", use: "presentation_clips", channel: "email", phase: "render" })
      check("THE GATE OBEYS IT · the named website now plays voice and face as the agent's twin (citing the new row); a channel the person did not tick (email) is refused",
        site.r?.allowed === true && site.r?.grant?.rowId === g?.id && site.r?.presentation?.mayPresentAsAgent === true && email.r?.allowed === false && /hasn't allowed it on: email/.test(email.r?.tenantMessage ?? ""),
        { site: site.r, email: email.r })
      if (g && typeof contract.twinGrantEvidenceText === "function") {
        const text = (t: Row) => contract.twinGrantEvidenceText({ brokerageId: g.brokerage_id, agentId: g.agent_id, voiceId: g.elevenlabs_voice_id, likenessIds: g.likeness_ids, grantorUserId: g.voice_owner_user_id, uses: g.allowed_uses, expiresAt: g.expires_at, consentVersion: g.consent_version, terms: t, recordedAt: g.consented_at })
        const tampered = { ...g.twin_grant, channels: [...g.twin_grant.channels, "phone_outbound"] }
        check("FINGERPRINT · evidence_sha256 recomputes from the stored row (who, whose, what, where, until, which wording, when); widening one channel changes it",
          sha256Hex(text(g.twin_grant)) === g.evidence_sha256 && sha256Hex(text(tampered)) !== g.evidence_sha256, { stored: g.evidence_sha256 })
      } else check("FINGERPRINT · the confirmed row and twinGrantEvidenceText exist", false)
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§F THE REGISTER — m1406's packet-only columns, driven to 42703 (read) and PGRST204 (write) through the two exported functions")
  const PACKET_COLS = ["twin_grant", "evidence_sha256", "likeness_ids"] as const
  const READ_IDS: Record<string, string> = { twin_grant: "REGISTER READ twin_grant", evidence_sha256: "REGISTER READ evidence_sha256", likeness_ids: "REGISTER READ likeness_ids" }
  const WRITE_IDS: Record<string, string> = { twin_grant: "REGISTER WRITE twin_grant", evidence_sha256: "REGISTER WRITE evidence_sha256", likeness_ids: "REGISTER WRITE likeness_ids" }
  if (typeof ledger.readTwinGrantTerms !== "function" || typeof ledger.writeTwinGrantRow !== "function" || !haveGate) check("§F needs readTwinGrantTerms / writeTwinGrantRow (ABSENT AT BASE)", false)
  else {
    {
      const db = reset({ ledger: true })
      const r = await drive(() => ledger.readTwinGrantTerms(db, { ids: ["vc-ada"] }))
      const w = await drive(() => ledger.writeTwinGrantRow(db, { kind: "grant", brokerageId: T1, agentId: "a-ivy", voiceId: null, grantorUserId: "u-ivy", recordedByUserId: "u-ivy", source: "confirmation", allowedUses: ["presentation_clips"], expiresAt: null, likenessIds: ["avt-ivy"], recordingMethod: "grantor_in_app_click", terms: { channels: ["in_app"], domains: [], recipientClasses: ["self"], scriptClasses: ["reviewed_by_person"], device: { ip: null, userAgent: null } } }))
      const wrote = db.tables.agent_voice_consents.find((x) => x.id === w.r?.rowId)
      check("POSITIVE CONTROL · with the columns present (m1406 SIMULATED applied) the reader returns the terms and the writer records a face-only grant with its fingerprint",
        r.r?.ledger === "applied" && r.r?.rows?.[0]?.terms?.grantVersion === GV && w.r?.ok === true && /^[0-9a-f]{64}$/.test(w.r?.evidenceSha256 ?? "") && wrote?.elevenlabs_voice_id === null && JSON.stringify(wrote?.likeness_ids) === JSON.stringify(["avt-ivy"]),
        { r: r.r, w: w.r })
    }
    for (const col of PACKET_COLS) {
      const db = reset({ ledger: false }, { missingColumns: { agent_voice_consents: [col] } })
      const direct = await db.from("agent_voice_consents").select(`id, ${col}`)
      const byId = await drive(() => ledger.readTwinGrantTerms(db, { ids: ["vc-jo"] }))
      const byFace = await drive(() => ledger.readTwinGrantTerms(db, { brokerageId: T1, likenessId: "avt-jo" }))
      const card = await drive(() => ledger.readVoiceConsentRecords(db, { brokerageId: T1, voiceIds: ["clone-jo"], viewerUserId: "u-jo", viewerAgentId: "a-jo" }))
      const rec = card.r?.get?.("clone-jo")
      const n0 = db.tables.agent_voice_consents.length
      const grant = await drive(() => ledger.recordVoiceConsent(db, {
        brokerageId: T1, agentId: "a-jo", voiceId: "clone-jo", consentedByUserId: "u-jo", voiceOwnerUserId: "u-jo", version: WORDING_VERSION, source: "confirmation", allowedUses: ["presentation_clips"],
        twinGrant: { grantVersion: GV, channels: ["in_app"], recipientClasses: ["known_contacts"], scriptClasses: ["reviewed_by_person"], likenessIds: [], device: { ip: null, userAgent: null } },
      }))
      const site = await check2(db, { voiceId: "clone-jo", speakerUserId: "u-jo", use: "live_avatar_agent", channel: "website_embed", domain: "jo-homes.example", phase: "playback" })
      const app = await check2(db, { voiceId: "clone-jo", speakerUserId: "u-jo", use: "live_avatar_agent", channel: "in_app", phase: "playback" })
      asSession({ userId: "u-jo", agentId: "a-jo", brokerageId: T1, userType: "agent" })
      const twins = await drive(() => studio.listMyTwins())
      const jo = (twins.r?.twins ?? []).find((t: any) => t.id === "twin-jo")
      const vcJo = db.tables.agent_voice_consents.find((x) => x.id === "vc-jo")
      const honoured = contract.PRE_LEDGER_CONSENT_DECISION === "honoured_within_wording"
      check(`${READ_IDS[col]} · today's schema (no ${col}): the read gets 42703 and is relayed — ledger "not_applied" (by row and by face, no throw), the card says so, the person's grant is refused "isn't switched on yet … your existing consent is unchanged" with 0 rows written and the consent still live, a website is refused "that grant record isn't switched on yet", and in-app the pre-ledger consent follows the owner's switch (${contract.PRE_LEDGER_CONSENT_DECISION})`,
        direct.error?.code === "42703" && byId.r?.ledger === "not_applied" && byId.r?.rows?.length === 0 && byFace.r?.ledger === "not_applied"
          && rec?.state === "live" && rec?.twinGrant?.ledger === "not_applied" && jo?.likenessGrant?.state === "not_switched_on"
          && grant.r?.ok === false && grant.r?.code === "twin_grant_not_switched_on" && /isn't switched on yet/.test(grant.r?.error ?? "") && /existing consent is unchanged/.test(grant.r?.error ?? "")
          && db.tables.agent_voice_consents.length === n0 && !vcJo?.revoked_at
          && site.r?.allowed === false && (honoured ? /that grant record isn't switched on yet/.test(site.r?.tenantMessage ?? "") : site.r?.code === "twin_grant_missing")
          && (honoured ? app.r?.allowed === true : app.r?.code === "twin_grant_missing"),
        { direct: direct.error, byId: byId.r, rec, jo: jo?.likenessGrant, grant: grant.r, site: site.r, app: app.r, threw: [byId.threw, grant.threw, twins.threw] })
    }
    for (const col of PACKET_COLS) {
      const db = reset({ ledger: true })
      const { client, attempts } = pgrst204(db, col)
      const n0 = db.tables.agent_voice_consents.length
      const w = await drive(() => ledger.writeTwinGrantRow(client, { kind: "grant", brokerageId: T1, agentId: "a-jo", voiceId: "clone-jo", grantorUserId: "u-jo", recordedByUserId: "u-jo", source: "confirmation", allowedUses: ["presentation_clips"], expiresAt: null, likenessIds: ["avt-jo"], recordingMethod: "grantor_in_app_click", terms: { channels: ["in_app"], domains: [], recipientClasses: ["known_contacts"], scriptClasses: ["reviewed_by_person"], device: { ip: null, userAgent: null } } }))
      const e = await drive(() => ledger.recordTwinGrantEvidence(client, { brokerageId: T1, agentId: "a-ivy", voiceId: null, grantorUserId: "u-ivy", recordedByUserId: "u-co", evidenceNote: "Signed release (SIMULATED fixture)", allowedUses: ["presentation_clips"], twinGrant: { grantVersion: GV, channels: ["in_app"], recipientClasses: ["self"], scriptClasses: ["reviewed_by_person"], likenessIds: ["avt-ivy"], device: { ip: null, userAgent: null } } }))
      const said = (x: any) => x?.ok === false && x?.code === "twin_grant_not_switched_on" && /isn't switched on yet/.test(x?.error ?? "") && /Nothing was recorded/.test(x?.error ?? "")
      check(`${WRITE_IDS[col]} · an INSERT naming ${col} refused PGRST204 (SIMULATED) is relayed by writeTwinGrantRow and through recordTwinGrantEvidence: twin_grant_not_switched_on, "isn't switched on yet" + "Nothing was recorded", 2 attempts reached (none skipped, none retried without the column), 0 rows`,
        said(w.r) && said(e.r) && attempts() === 2 && db.tables.agent_voice_consents.length === n0, { w: w.r, e: e.r, attempts: attempts(), threw: [w.threw, e.threw] })
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§G THE PACKETS (m1406, m1407) and the register rows")
  {
    const dir = join(ROOT, MIG_DIR)
    const fileOf = (n: number) => (existsSync(dir) ? readdirSync(dir).find((f) => new RegExp(`^m${n}-.*\\.sql$`).test(f)) : undefined)
    const f6 = fileOf(1406), f7 = fileOf(1407)
    const s6 = f6 ? readFileSync(join(dir, f6), "utf8") : "", s7 = f7 ? readFileSync(join(dir, f7), "utf8") : ""
    // THE RULE, not the waypoint: line 1 is the packet header while the owner has not applied it, or the owner's stamp after.
    // A tree with no m1406 at all is judged as pending (so a missing packet cannot read as "applied, no rows owed").
    const pending6 = !f6 || firstLine(s6) === HEADER
    check(`m1406 and m1407 exist, and line 1 of each is the owner-packet header or the owner's applied stamp (m1406 now: ${pending6 ? "NOT APPLIED" : "APPLIED"})`,
      !!f6 && !!f7 && stagedSqlAdmitted(s6) && stagedSqlAdmitted(s7), { f6, f7, l6: firstLine(s6), l7: firstLine(s7) })
    check("POSITIVE CONTROL · the header rule refuses a packet whose line 1 is the lane note", !stagedSqlAdmitted(`-- (round Y, lane Y8) m1406\n${HEADER}`) && !APPROVAL.test("-- (round Y, lane Y8) m1406"))
    const c6 = createdBy(s6), c7 = createdBy(s7)
    check("m1406 creates exactly three columns on the survivor table — agent_voice_consents.twin_grant / evidence_sha256 / likeness_ids — and no table, function or trigger",
      c6.columns.map((c) => `${c.table}.${c.column}`).sort().join() === "agent_voice_consents.evidence_sha256,agent_voice_consents.likeness_ids,agent_voice_consents.twin_grant" && !c6.tables.length && !c6.functions.length && !c6.triggers.length, c6)
    const x6 = executable(s6), x7 = executable(s7)
    const CONSTRAINTS = ["evidence_sha256_shape", "twin_grant_terms", "staff_evidence_is_not_consent", "grant_names_its_grantor", "source_only_for_consent", "names_voice_or_face"]
    check("m1406 holds the shape in the database: six CHECKs (staff evidence is not consent; the grant names its grantor; …), the three NOT NULLs dropped, one live CONSENT per voice",
      CONSTRAINTS.every((c) => new RegExp(`ADD CONSTRAINT agent_voice_consents_${c}\\b`).test(x6))
        && /\(consented_by_user_id IS NULL\) = \(coalesce\(twin_grant ->> 'recordingMethod', ''\) = 'staff_recorded_evidence'\)/.test(x6)
        && ["elevenlabs_voice_id", "consented_by_user_id", "source"].every((c) => new RegExp(`ALTER COLUMN ${c} DROP NOT NULL`).test(x6))
        && /CREATE UNIQUE INDEX agent_voice_consents_one_live[\s\S]*?WHERE revoked_at IS NULL AND consented_by_user_id IS NOT NULL/.test(x6) && /^BEGIN;$/m.test(x6) && /^COMMIT;$/m.test(x6))
    check("m1406 and m1407 each carry a BEFORE readback, an AFTER readback with a POSITIVE and a NEGATIVE result, and a ROLLBACK (comments of the packet)",
      [s6, s7].every((s) => /BEFORE readback/.test(s) && /AFTER readback/.test(s) && /POSITIVE/.test(s) && /NEGATIVE/.test(s) && /-- ROLLBACK/.test(s)))
    check("m1407 creates the history trigger function and its two triggers (UPDATE OR DELETE; TRUNCATE) and no column",
      c7.functions.join() === "agent_voice_consents_history_is_kept" && c7.triggers.sort().join() === "agent_voice_consents_history_is_kept,agent_voice_consents_never_truncated" && !c7.columns.length
        && /BEFORE UPDATE OR DELETE ON public\.agent_voice_consents/.test(x7) && /BEFORE TRUNCATE ON public\.agent_voice_consents/.test(x7)
        && /ARRAY\['revoked_at', 'revoked_by_user_id', 'revocation_reach'\]/.test(x7) && /pg_trigger_depth\(\) > 1/.test(x7), c7)
    const roster = /current_user_type\(\), ''\) IN \(([^)]*)\)/.exec(x7)?.[1] ?? ""
    const inPolicy = new Set([...roster.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]))
    const admin: Set<string> = roles.TENANT_ADMIN_USER_TYPES instanceof Set ? roles.TENANT_ADMIN_USER_TYPES : new Set()
    const same = (a: Set<string>, b: Set<string>) => a.size > 0 && a.size === b.size && [...a].every((x) => b.has(x))
    check("m1407's read policy admits the row's own person or EXACTLY the tenant admin roster (derived from TENANT_ADMIN_USER_TYPES, not restated), inside the tenant; anon / authenticated lose writes",
      same(inPolicy, admin) && /brokerage_id IN \(SELECT user_brokerage_ids\(\)\)/.test(x7) && /voice_owner_user_id = auth\.uid\(\)/.test(x7) && /REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public\.agent_voice_consents FROM anon, authenticated;/.test(x7),
      { inPolicy: [...inPolicy], admin: [...admin] })
    check("POSITIVE CONTROL · the roster comparison refuses a policy list missing one seat", !same(new Set([...admin].slice(1)), admin))
    // The register (scripts/packet-register.ts — the one reader the integrator's guards use).
    const reg = packetRegister(ROOT)
    const mine = reg.rows.filter((r) => (r.packet ?? "").startsWith("m1406-"))
    const want = PACKET_COLS.flatMap((c) => [
      `lib/did/voice-consent.ts|readTwinGrantTerms|read|agent_voice_consents.${c}|test:wave159-y8|${READ_IDS[c]}`,
      `lib/did/voice-consent.ts|writeTwinGrantRow|write|agent_voice_consents.${c}|test:wave159-y8|${WRITE_IDS[c]}`,
    ]).sort()
    const got = mine.map((r) => [r.file, r.fn, r.access, r.schema, r.key, r.assertion].join("|")).sort()
    // While m1406 is a packet the six uses wait on it and each has its row; once the owner applies it (stamp + regenerated cache)
    // the rows are STALE and must go — the rule holds at both ends, never at one waypoint.
    check(pending6
      ? "REGISTER · m1406's own section lists exactly six rows: readTwinGrantTerms (read) and writeTwinGrantRow (write) × the three columns, each with its guard key and assertion id"
      : "REGISTER · m1406 is applied: its section lists no rows any more",
    (pending6 ? JSON.stringify(got) === JSON.stringify(want) : got.length === 0) && reg.malformed.filter((m) => /m1406|m1407/.test(m)).length === 0, { got, malformed: reg.malformed })
    const self = stripComments(readFileSync(process.argv[1] ?? join(ROOT, "scripts/wave159-y8-guard.ts"), "utf8"))
    check("REGISTER · every assertion id is in this guard's comment-STRIPPED source", Object.values({ ...READ_IDS, ...WRITE_IDS }).every((id) => self.includes(id)))
    const schema = packetOnlySchema(ROOT)
    const TOUCHED = [
      "lib/did/voice-consent.ts", "lib/did/speech-route.ts", "lib/did/contract.ts", "lib/did/agents.ts", "lib/voice/conversation-relay.ts", "lib/voice/render-voice-drop.ts",
      "app/actions/twin-studio.ts", "app/actions/video-voice.ts", "app/api/did/custom-llm/route.ts", "app/api/voice/twilio/inbound/route.ts", "app/api/voice/twilio/outbound/route.ts",
      "app/dashboard/settings/twin-studio/components/twin-grant-panel.tsx", "app/dashboard/settings/twin-studio/page.tsx",
    ]
    let unresolved = 0
    const uses = TOUCHED.flatMap((f) => { const src = raw(f); if (!src) return []; const u = pendingUsesIn(f, src, schema.packetCols, schema.packetNames, schema.createdIn); unresolved += u.unresolved; return u.uses })
      .filter((u) => (u.packet ?? "").startsWith("m1406-") || (u.packet ?? "").startsWith("m1407-"))
    const v = judgeRegister(uses, mine, registerIO(ROOT, schema.snap))
    const proofOnlyPending = v.badProof.every((b) => /guard key "test:wave159-y8" is not a script in package\.json/.test(b))
    check("REGISTER RULES · every use of the packet's schema in the touched files sits in an exported function with exactly one row (rule 1), no row is stale (2), the packet's line 1 is still its header (4)",
      (pending6 ? uses.length > 0 && v.distinct.length === want.length : uses.length === 0) && v.unregistered.length === 0 && v.stale.length === 0 && v.badPacket.length === 0,
      { distinct: v.distinct.map((d) => `${d.fn}·${d.access}·${d.schema}`), v })
    check(`REGISTER RULE 3 · the only shortfall is the integrator's package.json line for test:wave159-y8 (${v.badProof.length} row(s) waiting on it)`, proofOnlyPending, v.badProof)
    G.__Y8_UNRESOLVED = unresolved
    const names = ["agent_voice_consents_history_is_kept", "agent_voice_consents_never_truncated"]
    const named = TOUCHED.filter((f) => names.some((n) => namesInCode(raw(f), n)))
    const pending7 = !f7 || firstLine(s7) === HEADER
    check(`NO CODE NAMES the packet's trigger or function outside a comment while m1407 is not applied (now: ${pending7 ? "NOT APPLIED" : "APPLIED — names allowed"})`, !pending7 || named.length === 0, named)
    check("POSITIVE CONTROL · the same finder sees a name in code and ignores it in a comment",
      namesInCode(`await svc.rpc("agent_voice_consents_history_is_kept")`, names[0]) && !namesInCode(`// agent_voice_consents_history_is_kept keeps the history`, names[0]))
  }

  console.log(`\n${failed ? "WAVE159_Y8_FAIL" : "WAVE159_Y8_PASS"}`)
  if (failed) { console.log("FAILED:"); for (const f of fails) console.log(`  - ${f}`) }
  console.log(`${passed} passed, ${failed} failed`)
  console.log([
    "BLIND SPOTS (published):",
    "  - The Twilio inbound/outbound routes and app/api/did/custom-llm are judged by wiring scans of their source; their whole handlers are not driven here (each reaches ~1,191 first-party files).",
    "  - m1406's CHECKs and m1407's trigger and policy are read as TEXT — no database runs them. The in-memory fake enforces none of them; the writer's own refusals (staff ≠ consent, evidence needs a note) are driven instead.",
    "  - PGRST204 is SIMULATED by a wrapper around the fake (the fake answers 42703 for an absent column); 42703 is the fake's own answer.",
    "  - Provider-side deletion (ElevenLabs voice, D-ID avatar / agent, Simli face) is never called: no verified deletion call is wired, so the record is a human task row. The provider step is owner-held.",
    "  - The channel, audience and script kind a caller declares are the caller's word (an unlabelled call is judged at the use's widest reach).",
    "  - Y7A's widget / embed doors and Y1B's narrated chapters do not call checkTwinGrant in this tree (cross-lane); the shapes they will send are driven directly.",
    "  - A GRANTED clone's live instructions still say \"you ARE the agent\" (the twin's own disclosure wording is owner-held); only a stock voice is held to presentsAsAgent = false.",
    `  - pendingUsesIn could not resolve the table of ${G.__Y8_UNRESOLVED ?? "?"} packet-column mention(s) in the touched files (e.g. a filter on a builder held in a variable); they are counted, not guessed.`,
    "  - Concurrency is not modelled (one process); the real clock is never read by a fixture (the gate is judged at FIXED_NOW).",
  ].join("\n"))
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); console.log("WAVE159_Y8_FAIL"); process.exit(1) })
