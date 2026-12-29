#!/usr/bin/env tsx
/**
 * scripts/wave158-g-guard.ts — wave 158, lane 158G. VOICE CLONING: a cloned voice speaks only under a provider-verified,
 * owner-given consent for THIS use, in THIS tenant, until it is withdrawn — on every route — and a withdrawal reaches
 * future sends, queued jobs, cached audio and the provider-side voice. Acceptance cases T14–T17.
 *
 * Every scenario DRIVES the product on scripts/in-memory-supabase.ts: lib/voice/elevenlabs-tts.ts (the paid voice door),
 * app/api/elevenlabs/tts/route.ts POST, lib/video/reel-voiceover.ts (cached narration), lib/voice/render-voice-drop.ts,
 * lib/voice/conversation-relay.ts gatedPhoneVoiceAttrs (the phone), app/actions/phone-provisioning.ts
 * getIsaVoiceConsentStatus (the phone-settings card), lib/did/voice-consent.ts revokeClonedVoiceEverywhere, and
 * lib/did/index.ts generateVideo (D-ID). COUNTED stubs stand in for both providers: the ElevenLabs SDK adapter (every
 * synthesis counted with the voice it was asked to speak) and the connector gateway (every D-ID POST counted). Every
 * provider answer in this file is a typed stub labelled SIMULATED — no provider, no database, no network is reached.
 * No fixture reads the real clock: expiry is judged at a fixed instant, and an "expired" row ends in the year 2000.
 *
 * §A the registry and the ONE eligibility rule (pure): D-ID's fixed phrase verbatim, ElevenLabs PVC's provider challenge,
 *    IVC HELD, the delegated-PVC sentence, a stale version, a verified-voice mismatch — with positive rows.
 * §B T14 — the gate through the real doors: foreign tenant, another agent, an ungranted use, an expired consent, a held IVC,
 *    a delegated PVC and an unrecorded id are refused BEFORE the provider (0 calls, 0 bookings); neutral substitution is
 *    labelled; the TTS route answers 422; the status card and the gate agree (#15, one scope rule).
 * §C T15 — the phone: gatedPhoneVoiceAttrs (clone vs neutral), renderVoiceDrop (neutral, labelled), both Twilio answer
 *    routes reach the gate, four consent kinds typed apart, the phone-settings card shows the real state and the provider's
 *    words, "License", and no client file imports the server wording as a value.
 * §D revocation — the row withdrawn, the cache purged, a human task written, the reach stamped, the next send refused, the
 *    cached clone clip never replayed, a SIMULATED provider deletion recorded (200) or turned into a human task (500).
 * §E T16/T17 metering — D-ID integrated = exactly ONE D-ID charge; ElevenLabs is charged only when speech is generated,
 *    exactly once (replay 0, refusal 0, cache hit 0, unreadable consent 0, neutral substitution 1).
 *
 * RED AT BASE: W158G_ROOT=<pre-wave tree> loads that tree's modules — the gate, the uses, the provider registry, the phone
 * gate and the revocation reach are absent there, so §A–§D are red; §E's D-ID single-charge positive is green at base (157G).
 *
 * BLIND SPOTS (published): the use a caller declares is the caller's word (a route that labels a reel as standalone audio is
 * judged as standalone audio); provider-side deletion is never called for real (no verified deletion endpoint) — the seam is
 * exercised with SIMULATED answers; D-ID-account clones (D-ID clone_voice) are judged by the registry rule only, no D-ID
 * clone route exists to drive; concurrency is not modelled (one process).
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient, type MemOptions } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W158G_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const code = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? stripComments(readFileSync(p, "utf8")) : "" }

// ═══ seams (installed BEFORE any product module loads) ════════════════════════════════════════════════════════════════
const G = globalThis as any
G.__G = { mem: null as MemClient | null, auth: null as any, write: null as any, didPosts: [] as any[], el: 0, elVoices: [] as string[], blobs: {} as Record<string, Buffer> }
const OVERRIDE: Record<string, string> = {
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__G.mem }",
  "lib/supabase/server.ts": "export async function createClient(){ return globalThis.__G.mem }; export async function createServerClient(){ return globalThis.__G.mem }",
  // SIMULATED D-ID: every POST counted; a GET (status) is not a billed call.
  "lib/agentic-os/connector-gateway.ts": `export async function callConnector(req){ const S = globalThis.__G
    if (req.connector === 'did') { if ((req.method ?? 'GET') === 'GET') return { ok: true, status: 200, data: { status: 'done', result_url: 'https://d-id.example.test/r.mp4', simulated: 'SIMULATED' }, headers: {}, drift: null, error: null }
      S.didPosts.push({ path: req.path, headers: { ...(req.headers ?? {}) }, body: req.body })
      return { ok: true, status: 201, data: { id: 'tlk_' + S.didPosts.length, simulated: 'SIMULATED' }, headers: {}, drift: null, error: null } }
    return { ok: false, status: 599, data: null, headers: {}, drift: null, error: 'SIMULATED: unmodelled connector ' + req.connector } }`,
  "lib/platform/acting-context.ts": `export async function resolveWriteContextForTenant(){ const w = globalThis.__G.write; return w ? { ok: true, ...w } : { ok: false } }
    export async function resolveActingContext(){ const a = globalThis.__G.write; return a ? { ok: true, userType: 'broker', isImpersonating: false, impersonatorUserId: null, readOnly: false, actorUserId: a.userId, ...a } : { ok: false, error: 'Not authenticated', userId: '', agentId: null, brokerageId: null, userType: '', isImpersonating: false, impersonatorUserId: null, actorUserId: '', readOnly: true } }`,
  "lib/remotion/media-host.ts": "export async function hostRenderedMedia(_svc, path, bytes, _ct, bucket = 'video-assets'){ globalThis.__G.blobs[bucket + '/' + path] = Buffer.from(bytes); return 'https://public.example.test/' + bucket + '/' + path }",
}
const REPLACE: Record<string, string> = {
  // SIMULATED ElevenLabs SDK adapter: every synthesis counted, with the voice it was asked to speak.
  "lib/providers/elevenlabs/client.ts": `export async function convertSpeech(_k, p){ globalThis.__G.el++; globalThis.__G.elVoices.push(p?.voiceId); return { ok: true, status: 200, data: new Uint8Array([7,7,7]) } }
    export async function convertSpeechWithTimestamps(_k, p){ globalThis.__G.el++; globalThis.__G.elVoices.push(p?.voiceId); return { ok: true, status: 200, data: { audioBase64: 'BwcH', alignment: { characters: ['a'], character_start_times_seconds: [0], character_end_times_seconds: [1.5] } } } }
    export async function listVoices(){ return { ok: true, status: 200, data: [] } }`,
  "lib/kernel/api-auth.ts": "export async function requireAuth(){ const a = globalThis.__G.auth; return a ? { ok: true, ...a } : { ok: false, response: new Response('no session', { status: 401 }) } }",
  "lib/video/verbal-disclosure.ts": "export async function applyBrokerageVerbalDisclosure(_s, a){ return { renderScript: a.script, captionsEnabled: false, stampError: null } }",
  "lib/video/video-render-hold.ts": "export async function evaluateVideoRenderHold(){ return { hold: false } }; export async function stampProjectComplianceHold(){ return { ok: true } }; export function holdErrorMessage(){ return '' }",
  "lib/kernel/brand-compliance.ts": "export async function checkBrandCompliance(){ return { passed: true, violations: [] } }",
  "lib/kernel/notification-engine.ts": "export async function processKernelEvent(){ return {} }",
  "lib/usage/check-cap.ts": "export async function checkUsageCap(){ return { allowed: true } }",
  "lib/usage/log-media-usage.ts": "export async function logMediaUsage(){ return {} }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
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

// ═══ the world ════════════════════════════════════════════════════════════════════════════════════════════════════════
const T1 = "t-brokerage-one", T2 = "t-brokerage-two"
const RACHEL = "21m00Tcm4TlvDq8ikWAM" // an ElevenLabs PREMADE voice (lib/video/assistant-options.ts) — nobody's clone
const ALL_USES = ["video_narration", "presentation_clips", "marketing_reels", "standalone_tts", "ai_isa_phone", "live_avatar_agent"]
const WORDING_VERSION = /version: "(voice-consent-[^"]+)"/.exec(code("lib/did/contract.ts"))?.[1] ?? "voice-consent-2026-11-30.pending"
const PVC_VERSION = /product: "pvc", version: "([^"]+)"/.exec(code("lib/did/contract.ts"))?.[1] ?? "unregistered-at-this-root"
const FIXED_NOW = new Date("2026-06-01T12:00:00.000Z") // the instant expiry is judged at in the pure checks — never the real clock
const SIM = { simulated: "SIMULATED provider verification stub — no provider was called" }
function pvc(voiceId: string, owner: string, o: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    voice_owner_user_id: owner, allowed_uses: ALL_USES, expires_at: null, provider: "elevenlabs", provider_product: "pvc",
    challenge_kind: "provider_generated_challenge", challenge_version: PVC_VERSION, provider_verification_status: "verified",
    provider_verified_voice_id: voiceId, clone_account: "voice_owner_own_account", provider_response: SIM, ...o,
  }
}
// Agents in T1 (one clone each, one consent shape each) — the clone's id names what its consent carries.
const T1_CLONES: Array<[string, Record<string, unknown> | null]> = [
  ["clone-ada", {}],                                                         // the permitted path: own-account PVC, all uses
  ["clone-ben", { allowed_uses: ["video_narration"] }],                      // one use granted
  ["clone-exp", { expires_at: "2000-01-01T00:00:00.000Z" }],                // ended long ago (no real-clock fixture)
  ["clone-ivc", null],                                                       // a pre-158 row: no provider facts → IVC, HELD
  ["clone-del", { clone_account: "platform_account" }],                     // a PVC made on the owner's behalf → refused
  ["clone-stale", { challenge_version: "elevenlabs-pvc-captcha-0000-00-00" }],
  ["clone-mis", { provider_verified_voice_id: "clone-someone-else" }],
  ["clone-rev", {}],                                                         // revoked in §D
]
const userOf = (v: string) => `u-${v}`, agentOf = (v: string) => `a-${v}`
function world(opts: MemOptions = {}): MemClient {
  const consent = (id: string, brokerage: string, agent: string | null, voice: string, by: string, extra: Record<string, unknown> | null) => ({
    id, brokerage_id: brokerage, agent_id: agent, elevenlabs_voice_id: voice, consent_version: WORDING_VERSION, wording_status: "pending_owner_counsel_approval",
    consented_by_user_id: by, consented_at: "2026-05-01T00:00:00.000Z", source: "enrollment", revoked_at: null, revoked_by_user_id: null,
    ...(extra === null ? {} : pvc(voice, by, extra)),
  })
  const w = memSupabase({
    brokerages: [{ id: T1, plan_tier: "brokerage", default_isa_voice_id: "clone-isa" }, { id: T2, plan_tier: "brokerage", default_isa_voice_id: "clone-isa2" }],
    users: [...T1_CLONES.map(([v]) => ({ id: userOf(v), brokerage_id: T1 })), { id: userOf("clone-cal"), brokerage_id: T2 }, { id: "u-broker", brokerage_id: T1, user_type: "broker" }], /* TR2c: the broker holds an agents row — tasks.assigned_to_agent_id is NOT NULL */
    agents: [...T1_CLONES.map(([v]) => ({ id: agentOf(v), user_id: userOf(v), brokerage_id: T1, voice_id: v })), { id: agentOf("clone-cal"), user_id: userOf("clone-cal"), brokerage_id: T2, voice_id: "clone-cal" }, { id: "a-broker", user_id: "u-broker", brokerage_id: T1, voice_id: null, is_active: true }],
    agent_voice_profiles: [...T1_CLONES.map(([v]) => v), "clone-cal"].map((v) => ({ id: `vp-${v}`, agent_id: agentOf(v), brokerage_id: v === "clone-cal" ? T2 : T1, elevenlabs_voice_id: v, training_status: "ready", is_default: true })),
    agent_voice_consents: [
      ...T1_CLONES.map(([v, extra]) => consent(`vc-${v}`, T1, agentOf(v), v, userOf(v), extra)),
      consent("vc-clone-cal", T2, agentOf("clone-cal"), "clone-cal", userOf("clone-cal"), {}),
      // The TENANT's ISA voices (no agent owner): T1's grants the phone; T2's grants video narration only.
      consent("vc-clone-isa", T1, null, "clone-isa", "u-broker", { allowed_uses: ["ai_isa_phone"] }),
      consent("vc-clone-isa2", T2, null, "clone-isa2", userOf("clone-cal"), { allowed_uses: ["video_narration"] }),
    ],
    agent_avatar_assets: [{ id: "twin-ada", agent_id: agentOf("clone-ada"), brokerage_id: T1, did_avatar_id: "avt-ada", status: "ready", is_default: true }],
    // OWNER RULING 28 (2026-12-23, "Require consent for both"): no face animates unless its owner's on-camera consent is on record
    // and live. Ada's D-ID avatar was minted under hers (app/api/did/create-avatar asks it), so the world records it.
    agent_did_consents: [{ id: "dc-ada", agent_id: agentOf("clone-ada"), did_consent_id: "SIMULATED", consent_text: "SIMULATED", status: "verified", verified_at: "2026-05-01T00:00:00.000Z", language: "en", source_url: null, revoked_at: null }],
    ai_video_projects: [], vendor_usage_tracking: [], agent_action_ledger: [], video_render_log: [], ai_identity_profiles: [], ai_isa_settings: [],
    narration_cache: [], tasks: [], contacts: [],
  }, { unique: { agent_action_ledger: [["idempotency_key"]] }, uuidIds: true, stampCreatedAt: true, ...opts })
  ;(w as any).storage = { from: (bucket: string) => ({ download: async (path: string) => { const b = G.__G.blobs[`${bucket}/${path}`]; return b ? { data: new Blob([b]), error: null } : { data: null, error: { message: "object not found" } } }, upload: async (path: string, bytes: any) => { G.__G.blobs[`${bucket}/${path}`] = Buffer.from(bytes); return { data: { path }, error: null } } }) }
  return w
}
function reset(opts: MemOptions = {}): MemClient { const db = world(opts); G.__G.mem = db; G.__G.didPosts = []; G.__G.el = 0; G.__G.elVoices = []; G.__G.blobs = {}; return db }
const elRows = (db: MemClient, tenant = T1) => db.tables.vendor_usage_tracking.filter((r) => r.vendor_name === "elevenlabs" && r.brokerage_id === tenant)
const didRows = (db: MemClient, tenant = T1) => db.tables.vendor_usage_tracking.filter((r) => r.vendor_name === "did" && r.brokerage_id === tenant)
const asUser = (userId: string, brokerageId: string, agentId: string | null) => { G.__G.auth = { userId, brokerageId, agentId, userType: "agent", user: { id: userId } } }

process.env.DID_API_KEY = "fixture-did"
process.env.NEXT_PUBLIC_APP_URL = "https://app.example.test"
process.env.ELEVENLABS_API_KEY = "fixture-el-key-158g"

async function main() {
  console.log(`wave158-g-guard — ROOT=${ROOT}`)
  const contract = await load("lib/did/contract.ts")
  const route = await load("lib/did/speech-route.ts")
  const consentMod = await load("lib/did/voice-consent.ts")
  const tts = await load("lib/voice/elevenlabs-tts.ts")
  const ttsRoute = await load("app/api/elevenlabs/tts/route.ts")
  const reel = await load("lib/video/reel-voiceover.ts")
  const drop = await load("lib/voice/render-voice-drop.ts")
  const relay = await load("lib/voice/conversation-relay.ts")
  const did = await load("lib/did/index.ts")
  globalThis.fetch = (async () => new Response("SIMULATED: no network in this guard", { status: 599 })) as typeof fetch
  const say = (o: Record<string, unknown>) => drive(() => tts.synthesizeSpeech({ text: "A short market note for you.", brokerageId: T1, ...o }))

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A the provider registry and the ONE eligibility rule (pure)")
  {
    const reqFor = contract.providerRequirementFor
    if (typeof reqFor !== "function" || typeof consentMod.verifyProviderChallenge !== "function" || typeof route.decideCloneEligibility !== "function") {
      check("providerRequirementFor / verifyProviderChallenge / decideCloneEligibility exist (ABSENT AT BASE)", false)
    } else {
      const V = consentMod.verifyProviderChallenge
      const didReq = reqFor("did", "clone_voice"), pvcReq = reqFor("elevenlabs", "pvc"), ivcReq = reqFor("elevenlabs", "ivc")
      const didWords = contract.providerStatementFor(didReq, "english")
      check("D-ID clone_voice is a FIXED phrase, versioned, English verified verbatim (starts with D-ID's own words)", didReq?.kind === "fixed_statement" && /^did-clone-voice-consent-/.test(didReq.version) && typeof didWords === "string" && didWords.startsWith("I hereby confirm that the voice recorded is mine"), didReq)
      check("…a language whose phrase was not verified is HELD (no statement, never a translation)", contract.providerStatementFor(didReq, "spanish") === null)
      const okDid = V({ provider: "did", product: "clone_voice", version: didReq.version, language: "english", textShown: didWords, captureMethod: "in_app_microphone", providerResponse: { httpStatus: 201, body: SIM, verifiedVoiceId: "v-did-1" } }, "v-did-1")
      check("POSITIVE · D-ID evidence with the exact phrase and a SIMULATED 201 naming this voice is accepted, storing what was shown", okDid.ok === true && okDid.columns?.challenge_text_shown === didWords && okDid.columns?.provider_verification_status === "verified", okDid)
      const para = V({ provider: "did", product: "clone_voice", version: didReq.version, language: "english", textShown: didWords.replace("hereby ", ""), captureMethod: "in_app_microphone", providerResponse: { httpStatus: 201, body: SIM, verifiedVoiceId: "v-did-1" } }, "v-did-1")
      check("NEG · a PARAPHRASE of D-ID's phrase is refused (statement_mismatch)", para.ok === false && para.code === "statement_mismatch", para)
      check("PVC is a provider_generated_challenge with NO stored statement (the provider's captcha is shown at capture) and no invented time window", pvcReq?.kind === "provider_generated_challenge" && Object.keys(pvcReq.statements).length === 0 && !/window|minutes|seconds/i.test(JSON.stringify(pvcReq)), pvcReq)
      const pvcEv = (o: Record<string, unknown> = {}) => ({ provider: "elevenlabs", product: "pvc", version: pvcReq.version, textShown: "sha256:SIMULATED-captcha-image", captureMethod: "provider_hosted", cloneAccount: "voice_owner_own_account", providerResponse: { httpStatus: 200, body: SIM, verificationId: "ver-sim-1", verifiedVoiceId: "v-pvc-1" }, ...o })
      const okPvc = V(pvcEv(), "v-pvc-1")
      check("POSITIVE · an own-account PVC with the provider's SIMULATED 200 for this voice is accepted; the challenge shown and the provider's answer are stored", okPvc.ok === true && okPvc.columns?.challenge_text_shown === "sha256:SIMULATED-captcha-image" && okPvc.columns?.provider_response?.http_status === 200 && okPvc.columns?.clone_account === "voice_owner_own_account", okPvc)
      const del = V(pvcEv({ cloneAccount: "platform_account" }), "v-pvc-1")
      check("NEG · a DELEGATED PVC is refused with ElevenLabs' own sentence", del.ok === false && del.code === "delegated_clone_refused" && del.error.includes("Even with their consent, you cannot clone someone else's voice."), del)
      const stale = V(pvcEv({ version: "elevenlabs-pvc-captcha-0000-00-00" }), "v-pvc-1")
      const mis = V(pvcEv(), "v-other")
      const noResp = V(pvcEv({ providerResponse: null }), "v-pvc-1")
      const refusedByProvider = V(pvcEv({ providerResponse: { httpStatus: 400, body: SIM, verifiedVoiceId: "v-pvc-1" } }), "v-pvc-1")
      check("NEG · a stale version, a provider answer for a different voice, no provider answer, and a provider refusal are each refused", stale.code === "challenge_version_stale" && mis.code === "verified_voice_mismatch" && noResp.code === "provider_response_missing" && refusedByProvider.code === "provider_refused", { stale, mis, noResp, refusedByProvider })
      const ivc = V({ provider: "elevenlabs", product: "ivc", version: ivcReq.version, textShown: contract.providerStatementFor(ivcReq, "english"), captureMethod: "attestation_click" }, "v-ivc")
      check("IVC is HELD by default (owner-liftable): the registry says not usable, evidence for it is refused with the held reason", contract.IVC_OWNER_DECISION === "held" && ivcReq.usableInPlatform === false && ivc.ok === false && ivc.code === "provider_path_held", { ivc, decision: contract.IVC_OWNER_DECISION })
      const D = route.decideCloneEligibility
      const facts = (o: Record<string, unknown> = {}) => ({ brokerageId: T1, agentId: "a", voiceOwnerUserId: "u", consentedByUserId: "u", allowedUses: ALL_USES, expiresAt: null, provider: "elevenlabs", providerProduct: "pvc", challengeKind: "provider_generated_challenge", challengeVersion: pvcReq.version, providerVerificationStatus: "verified", providerVerifiedVoiceId: "v1", cloneAccount: "voice_owner_own_account", legacy: false, ...o })
      const clone = (f: Record<string, unknown>, o: Record<string, unknown> = {}) => ({ kind: "clone", voiceId: "v1", ownerTenantIds: [T1], ownerUserIds: ["u"], licensed: true, licenceEvidence: "ready", resolvedFrom: "named", consent: "live", consentFacts: facts(f), ...o })
      const at = { tenantId: T1, speakerUserId: "u", now: FIXED_NOW }
      check("POSITIVE · the rule passes an own-account PVC, granted use, in its tenant", D(clone({}), { ...at, use: "ai_isa_phone" }) === null)
      const cases: Array<[string, any, any, string]> = [
        ["an ungranted use", clone({ allowedUses: ["video_narration"] }), "ai_isa_phone", "voice_use_not_granted"],
        ["a pre-158 (IVC) row", clone({ legacy: true, provider: null }), "video_narration", "voice_provider_path_held"],
        ["a delegated PVC", clone({ cloneAccount: "platform_account" }), "video_narration", "voice_provider_path_held"],
        ["a stale provider version", clone({ challengeVersion: "old" }), "video_narration", "voice_provider_attestation_stale"],
        ["a verification for another voice", clone({ providerVerifiedVoiceId: "v2" }), "video_narration", "voice_verification_mismatch"],
        ["another tenant", clone({}, { ownerTenantIds: [T2] }), "video_narration", "voice_not_yours"],
        ["an expired consent", clone({}, { consent: "expired" }), "video_narration", "voice_consent_expired"],
      ]
      for (const [label, v, use, want] of cases) { const r = D(v, { ...at, use }); check(`NEG · the rule refuses ${label} (${want})`, r?.code === want, r) }
      check("…the delegated refusal carries ElevenLabs' sentence verbatim", /Even with their consent, you cannot clone someone else's voice\./.test(D(clone({ cloneAccount: "platform_account" }), { ...at, use: "video_narration" })?.tenantMessage ?? ""))
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§B T14 — the gate through the real doors: refused BEFORE the provider, labelled when substituted")
  if (typeof tts.synthesizeSpeech !== "function") check("lib/voice/elevenlabs-tts.ts synthesizeSpeech loads", false)
  else {
    {
      const db = reset()
      const ok = await say({ voiceId: "clone-ada", speakerUserId: userOf("clone-ada"), voiceUse: "standalone_tts" })
      check("POSITIVE CONTROL · the owner's own clone, own-account PVC, granted use → speaks: 1 call in THAT voice, 1 booking", ok.r?.success === true && ok.r?.voiceGate?.decision === "clone_permitted" && G.__G.el === 1 && G.__G.elVoices[0] === "clone-ada" && elRows(db).length === 1, { r: ok.r, el: G.__G.el, rows: elRows(db).length })
    }
    const refusals: Array<[string, Record<string, unknown>, RegExp]> = [
      ["another TENANT's clone", { voiceId: "clone-cal", voiceUse: "standalone_tts" }, /voice_not_yours/],
      ["another AGENT's clone (speaker named)", { voiceId: "clone-ada", speakerUserId: userOf("clone-ben"), voiceUse: "standalone_tts" }, /voice_not_yours/],
      ["a use the owner did NOT grant", { voiceId: "clone-ben", speakerUserId: userOf("clone-ben"), voiceUse: "standalone_tts" }, /voice_use_not_granted/],
      ["an EXPIRED consent", { voiceId: "clone-exp", speakerUserId: userOf("clone-exp"), voiceUse: "standalone_tts" }, /voice_consent_expired/],
      ["a pre-158 instant clone (IVC HELD)", { voiceId: "clone-ivc", speakerUserId: userOf("clone-ivc"), voiceUse: "video_narration" }, /voice_provider_path_held/],
      ["a DELEGATED PVC", { voiceId: "clone-del", speakerUserId: userOf("clone-del"), voiceUse: "standalone_tts" }, /voice_provider_path_held/],
      ["a stale provider version", { voiceId: "clone-stale", speakerUserId: userOf("clone-stale"), voiceUse: "standalone_tts" }, /voice_provider_attestation_stale/],
      ["a provider verification for another voice", { voiceId: "clone-mis", speakerUserId: userOf("clone-mis"), voiceUse: "standalone_tts" }, /voice_verification_mismatch/],
      ["an UNRECORDED non-premade id (could be anyone's clone in our account)", { voiceId: "clone-nobody-knows", voiceUse: "standalone_tts" }, /voice_unrecorded_for_direct_synthesis/],
      ["an unlabelled call on a clone that does not grant EVERY use", { voiceId: "clone-ben", speakerUserId: userOf("clone-ben") }, /voice_use_not_granted/],
    ]
    for (const [label, o, want] of refusals) {
      const db = reset()
      const r = await say(o)
      check(`NEG · ${label} → refused before the provider: 0 calls, 0 bookings, code ${want.source}`, r.r?.success === false && r.r?.errorCode === "voice_consent_refused" && want.test(r.r?.voiceGate?.code ?? "") && G.__G.el === 0 && elRows(db).length === 0, { r: r.r, el: G.__G.el })
    }
    {
      const db = reset()
      const r = await say({ voiceId: "clone-ben", speakerUserId: userOf("clone-ben"), voiceUse: "standalone_tts", onCloneRefused: "neutral" })
      check("FAIL SAFE · onCloneRefused 'neutral' → the NEUTRAL premade voice speaks (never the clone), labelled as such, 1 booking", r.r?.success === true && r.r?.voiceGate?.decision === "neutral_substituted" && r.r?.voiceGate?.label === route.NEUTRAL_STOCK_VOICE_LABEL && /not the agent's own voice/.test(r.r?.voiceGate?.label ?? "") && G.__G.elVoices.join() === RACHEL && elRows(db).length === 1, { r: r.r, voices: G.__G.elVoices })
    }
    {
      reset()
      const s = await drive(() => tts.synthesizeSpeechStream({ text: "Live line.", voiceId: "clone-cal", brokerageId: T1, voiceUse: "live_avatar_agent" }))
      check("NEG · the STREAMING leg refuses a foreign clone too (no stream opened)", s.r?.success === false || s.r?.ok === false || s.r?.stream == null, s.r)
      const t = await drive(() => tts.synthesizeSpeechWithTimestamps({ text: "Caption line.", voiceId: "clone-cal", brokerageId: T1, voiceUse: "marketing_reels" }))
      check("NEG · the TIMESTAMPED leg refuses a foreign clone (0 calls)", t.r?.success === false && t.r?.errorCode === "voice_consent_refused" && G.__G.el === 0, { r: t.r, el: G.__G.el })
    }
    if (typeof ttsRoute.POST !== "function") check("app/api/elevenlabs/tts/route.ts POST loads", false)
    else {
      const db = reset(); asUser(userOf("clone-ada"), T1, agentOf("clone-ada"))
      const req = (b: Record<string, unknown>) => new Request("https://app.example.test/api/elevenlabs/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })
      const foreign = await drive(() => ttsRoute.POST(req({ text: "Hello there.", voice_id: "clone-cal", voice_use: "standalone_tts" })))
      const fb = foreign.r instanceof Response ? await foreign.r.clone().json().catch(() => null) : null
      check("NEG (route) · POST /api/elevenlabs/tts with another tenant's clone → 422 voice_consent_refused, 0 calls, 0 bookings", foreign.r?.status === 422 && fb?.errorCode === "voice_consent_refused" && G.__G.el === 0 && elRows(db).length === 0, { status: foreign.r?.status, fb, threw: foreign.threw })
      const own = await drive(() => ttsRoute.POST(req({ text: "Hello there.", voice_id: "clone-ada", voice_use: "standalone_tts" })))
      check("POSITIVE (route) · the session user's own clone for a granted use → 200, 1 call", own.r?.status === 200 && G.__G.el === 1, { status: own.r?.status, el: G.__G.el, threw: own.threw })
      const bodyVoice = await drive(() => ttsRoute.POST(req({ text: "Hello there.", voice_id: "clone-ben", voice_use: "video_narration" })))
      check("NEG (route) · the speaker is the SESSION user, never the body: a colleague's clone is refused even for a use it grants", bodyVoice.r?.status === 422 && G.__G.el === 1, { status: bodyVoice.r?.status, el: G.__G.el })
    }
    {
      // #15 — ONE scope rule: the card and the gate read the same rows through the same predicate.
      const db = reset()
      db.tables.agent_voice_consents.push({ id: "vc-cross", brokerage_id: T2, agent_id: null, elevenlabs_voice_id: "clone-ben", consent_version: WORDING_VERSION, wording_status: "pending_owner_counsel_approval", consented_by_user_id: userOf("clone-cal"), consented_at: "2026-05-02T00:00:00.000Z", source: "enrollment", revoked_at: null, revoked_by_user_id: null, ...pvc("clone-ben", userOf("clone-cal")) })
      const card = await drive(() => consentMod.readVoiceConsentRecords(db, { brokerageId: T1, voiceIds: ["clone-ben"], viewerUserId: userOf("clone-ben"), viewerAgentId: agentOf("clone-ben") }))
      const gate = await drive(() => route.gateClonedVoice(db, { voiceId: "clone-ben", tenantId: T1, speakerUserId: userOf("clone-ben"), use: "standalone_tts", direct: true, now: FIXED_NOW }))
      const cardUses = card.r?.get?.("clone-ben")?.allowedUses ?? null
      check("#15 · with ANOTHER tenant's wider row for the same voice id, the card (T1) and the gate (T1) both read only T1's row: uses = [video_narration], standalone refused", JSON.stringify(cardUses) === JSON.stringify(["video_narration"]) && gate.r?.allowed === false && gate.r?.code === "voice_use_not_granted", { cardUses, gate: gate.r })
      check("#15 · consentRowInScope: a null tenant matches nothing (fail closed); the same tenant matches", consentMod.consentRowInScope?.({ brokerage_id: T1 }, null) === false && consentMod.consentRowInScope?.({ brokerage_id: T1 }, T1) === true)
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§C T15 — the phone: the clone owner's consent AND the contact's TCPA consent; the phone-settings card")
  if (typeof relay.gatedPhoneVoiceAttrs !== "function") check("lib/voice/conversation-relay.ts gatedPhoneVoiceAttrs exists (ABSENT AT BASE — the phone voice was not gated)", false)
  else {
    const env = { ELEVENLABS_API_KEY: "fixture" }
    const db = reset()
    const t1 = await drive(() => relay.gatedPhoneVoiceAttrs(db, { voiceId: "clone-isa", tenantId: T1 }, env))
    check("POSITIVE · T1's ISA clone (consent grants ai_isa_phone) answers the call in that voice, no neutral label", String(t1.r?.attrs?.voice ?? "").startsWith("clone-isa-") && !t1.r?.neutralVoiceLabel, t1.r)
    const t2 = await drive(() => relay.gatedPhoneVoiceAttrs(db, { voiceId: "clone-isa2", tenantId: T2 }, env))
    check("NEG · T2's ISA clone (consent grants video only) → the NEUTRAL voice answers, labelled, refused code voice_use_not_granted", String(t2.r?.attrs?.voice ?? "").startsWith(`${RACHEL}-`) && /not the agent's own voice/.test(t2.r?.neutralVoiceLabel ?? "") && t2.r?.refusedCode === "voice_use_not_granted", t2.r)
    const cross = await drive(() => relay.gatedPhoneVoiceAttrs(db, { voiceId: "clone-isa", tenantId: T2 }, env))
    check("NEG · T1's ISA clone asked for on a T2 call → neutral (voice_not_yours)", String(cross.r?.attrs?.voice ?? "").startsWith(`${RACHEL}-`) && cross.r?.refusedCode === "voice_not_yours", cross.r)
    G.__G.mem = reset({ refuse: { agent_voice_consents: "SIMULATED: permission denied for table agent_voice_consents" } })
    const unread = await drive(() => relay.gatedPhoneVoiceAttrs(G.__G.mem, { voiceId: "clone-isa", tenantId: T1 }, env))
    check("FAIL CLOSED · an unreadable consent table → the neutral voice, never the clone", String(unread.r?.attrs?.voice ?? "").startsWith(`${RACHEL}-`) && !!unread.r?.neutralVoiceLabel, unread.r)
  }
  if (typeof drop.renderVoiceDrop === "function") {
    const db = reset()
    const r = await drive(() => drop.renderVoiceDrop({ script: "Hi, it's the team at the brokerage — call us back.", voiceId: "clone-isa2", brokerageId: T2, storageKeyHint: "CA-sim" }))
    check("VOICEMAIL · renderVoiceDrop with a clone not granted for the phone → hosted in the NEUTRAL voice, labelled; 1 booking", r.r?.ok === true && /not the agent's own voice/.test(r.r?.neutralVoiceLabel ?? "") && G.__G.elVoices.join() === RACHEL && elRows(db, T2).length === 1, { r: r.r, voices: G.__G.elVoices })
    reset()
    const ok = await drive(() => drop.renderVoiceDrop({ script: "Hi, it's the team — call us back.", voiceId: "clone-isa", brokerageId: T1, storageKeyHint: "CA-sim2" }))
    check("POSITIVE · renderVoiceDrop with T1's phone-granted clone speaks in it, no label", ok.r?.ok === true && !ok.r?.neutralVoiceLabel && G.__G.elVoices.join() === "clone-isa", { r: ok.r, voices: G.__G.elVoices })
  } else check("lib/voice/render-voice-drop.ts loads", false)
  {
    const routes = ["app/api/voice/twilio/inbound/route.ts", "app/api/voice/twilio/outbound/route.ts"]
    for (const f of routes) {
      const src = blankStrings(code(f))
      check(`WIRING · ${f} calls gatedPhoneVoiceAttrs and never hands conversationRelayTtsAttrs a raw id`, /\bgatedPhoneVoiceAttrs\s*\(/.test(src) && !/\bconversationRelayTtsAttrs\s*\(/.test(src))
    }
    const self = blankStrings(code("lib/voice/conversation-relay.ts"))
    check("POSITIVE CONTROL · the same scan finds conversationRelayTtsAttrs( where it IS called (conversation-relay.ts)", /\bconversationRelayTtsAttrs\s*\(/.test(self))
    const gates = code("lib/voice/outbound-call-gates.ts")
    check("FCC 24-17 · the outbound dial still passes the contact's TCPA gate (outbound-call-gates.ts names the tcpa step) — the clone speaks only when BOTH consents hold", /"tcpa"/.test(gates), gates.length)
  }
  {
    const K = contract.CONSENT_KINDS as string[] | undefined
    // The predicate that answered 16 tautologies is retired (lib/did/contract.ts tombstone): no product path called it. What is
    // held here is what the product reads — four DISTINCT kinds, and the clone gate reading the owner's store and nothing else.
    const distinct = Array.isArray(K) && new Set(K).size === K.length
    const gateSrc = blankStrings(code("lib/did/speech-route.ts"))
    const ownerStoreOnly = /\breadVoiceConsent(?:Records)?\s*\(/.test(gateSrc) && !/\b(?:privacyConsentState|readPromotionalContactDecision|decidePromotionalContact)\s*\(/.test(gateSrc)
    check("FOUR CONSENTS TYPED APART · voice_clone_owner, contact_opt_in, marketing_call_tcpa, site_privacy — four distinct kinds, and the clone gate reads the owner's consent store and never the contact's", Array.isArray(K) && K.length === 4 && ["voice_clone_owner", "contact_opt_in", "marketing_call_tcpa", "site_privacy"].every((k) => K.includes(k)) && distinct && ownerStoreOnly, { K, distinct, ownerStoreOnly })
    const contactGateSrc = blankStrings(code("lib/kernel/compliance/require-contact-consent.ts"))
    check("POSITIVE CONTROL · the same scan finds the contact's consent read where it IS made (require-contact-consent.ts)", /\bprivacyConsentState\s*\(/.test(contactGateSrc))
  }
  {
    const action = await load("app/actions/phone-provisioning.ts")
    if (typeof action.getIsaVoiceConsentStatus !== "function") check("app/actions/phone-provisioning.ts getIsaVoiceConsentStatus exists (ABSENT AT BASE — the page had no consent box)", false)
    else {
      reset(); G.__G.write = { userId: "u-broker", brokerageId: T1, agentId: null, userType: "broker" }
      const s1 = await drive(() => action.getIsaVoiceConsentStatus())
      const st = s1.r?.status
      check("CARD · T1 (session tenant): clone, live, speaks on calls, uses = [ai_isa_phone], the consent wording and ElevenLabs' OWN words (IVC held) shown", s1.r?.ok === true && st?.voiceKind === "clone" && st?.consentState === "live" && st?.speaksOnCalls === true && JSON.stringify(st?.allowedUses) === JSON.stringify(["ai_isa_phone"]) && st?.wording?.version === WORDING_VERSION && st?.provider?.statement === "confirm that you have the right and consent to clone the voice" && st?.provider?.usable === false && !!st?.provider?.heldReason, st)
      G.__G.write = { userId: userOf("clone-cal"), brokerageId: T2, agentId: agentOf("clone-cal"), userType: "broker" }
      const s2 = await drive(() => action.getIsaVoiceConsentStatus())
      check("CARD · T2: the card says the clone does NOT speak on calls and names the neutral voice — the same answer the phone gate gives", s2.r?.ok === true && s2.r?.status?.speaksOnCalls === false && /not the agent's own voice/.test(s2.r?.status?.neutralVoiceLabel ?? ""), s2.r?.status)
      G.__G.write = null
      const s3 = await drive(() => action.getIsaVoiceConsentStatus())
      check("CARD · no session → refused (tenant from the session, never a parameter)", s3.r?.ok === false, s3.r)
    }
    const client = code("app/dashboard/admin/phone-settings/phone-settings-client.tsx")
    check("COPY · the phone-settings consent box says \"License\" (spelled so), shows the provider wording, and gates the recorder behind it", /\bLicense\b/.test(client) && !/\bLicence\b/.test(client) && /data-testid="isa-voice-consent"/.test(client) && /consentStatus\.wording\.attestation/.test(client), client.length)
    // No "use client" file imports the server wording/consent module as a VALUE (type imports are fine).
    const dirs = ["app/dashboard/admin/phone-settings", "app/dashboard/settings/twin-studio", "app/dashboard/videos/voice"]
    // One import statement only: the clause may not cross a quote, so an earlier `import … from "react"` cannot join a later type import.
    const valueImport = /\bimport\s+(?!type\b)[^;'"]*?\bfrom\s+["']@\/lib\/did\/(contract|voice-consent)["']/
    const offenders: string[] = []
    const walk = (d: string) => { const p = join(ROOT, d); if (!existsSync(p)) return; for (const e of readdirSync(p, { withFileTypes: true })) { const rel = `${d}/${e.name}`; if (e.isDirectory()) walk(rel); else if (/\.tsx?$/.test(e.name)) { const raw = readFileSync(join(ROOT, rel), "utf8"); if (/^\s*["']use client["']/.test(raw) && valueImport.test(stripComments(raw))) offenders.push(rel) } } }
    for (const d of dirs) walk(d)
    check("NO CLIENT IMPORTS SERVER-ONLY WORDING · 0 \"use client\" files under the phone-settings / twin-studio / voice dirs import lib/did/contract or voice-consent as a value", offenders.length === 0, offenders)
    check("POSITIVE CONTROL · the same pattern recognises a value import (and ignores `import type`)", valueImport.test(`import { VOICE_CONSENT_WORDING } from "@/lib/did/contract"`) && !valueImport.test(`import type { ClonedVoiceUse } from "@/lib/did/contract"`) && !valueImport.test(`import { useState } from "react"\nimport type { VoiceConsentWording } from "@/lib/did/contract"`))
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§D revocation reaches future sends, queued jobs, cached audio and the provider-side voice")
  if (typeof consentMod.revokeClonedVoiceEverywhere !== "function") check("lib/did/voice-consent.ts revokeClonedVoiceEverywhere exists (ABSENT AT BASE)", false)
  else {
    const db = reset()
    const narr = { brokerageId: T1, narration: "Three bedrooms on a quiet street.", voiceId: "clone-rev", renderKey: "rk-1", voiceUse: "marketing_reels" }
    const first = await drive(() => reel.prepareReelVoiceover(narr))
    const cachedRows = db.tables.narration_cache.filter((r) => r.voice_id === "clone-rev").length
    check("SETUP · while consent is live, the clone narrates once (1 call) and the clip is cached", first.r?.url && first.r?.reused === false && G.__G.elVoices.join() === "clone-rev" && cachedRows === 1, { r: first.r, cachedRows, voices: G.__G.elVoices })
    const again = await drive(() => reel.prepareReelVoiceover(narr))
    check("POSITIVE CONTROL · a second identical narration while live is a cache hit: 0 new calls", again.r?.reused === true && G.__G.el === 1, { r: again.r, el: G.__G.el })
    // A withdrawal recorded directly on the row (as an older client or the database would) — the cached clip must not replay.
    const row = db.tables.agent_voice_consents.find((r) => r.id === "vc-clone-rev")!
    row.revoked_at = "2026-05-20T00:00:00.000Z"
    const afterRevoke = await drive(() => reel.prepareReelVoiceover(narr))
    check("CACHED AUDIO · after the withdrawal the clone's cached clip is NOT replayed: the narration is re-made in the neutral voice, labelled", afterRevoke.r?.reused === false && /not the agent's own voice/.test(afterRevoke.r?.neutralVoiceLabel ?? "") && G.__G.elVoices.slice(1).join() === RACHEL, { r: afterRevoke.r, voices: G.__G.elVoices })
    row.revoked_at = null
    const task0 = db.tables.tasks.length
    const rev = await drive(() => consentMod.revokeClonedVoiceEverywhere(db, { brokerageId: T1, voiceId: "clone-rev", revokedByUserId: userOf("clone-rev") }))
    const reach = rev.r?.reach
    check("REVOKE · the consent row is withdrawn (1), its cached narration purged (count reported)", rev.r?.ok === true && reach?.consentRowsWithdrawn === 1 && reach?.narrationCacheRowsPurged === 1 && db.tables.narration_cache.filter((r) => r.voice_id === "clone-rev").length === 0 && !!row.revoked_at, { reach, cache: db.tables.narration_cache })
    check("REVOKE · no provider deletion is wired → a HUMAN TASK row is written (source voice_revocation), never a claimed deletion", reach?.providerVoice?.attempted === false && db.tables.tasks.length === task0 + 1 && db.tables.tasks.at(-1)?.source === "voice_revocation" && reach?.humanTaskIds?.length === 1, { reach, tasks: db.tables.tasks })
    check("REVOKE · the reach is stamped on the withdrawn row (revocation_reach)", row.revocation_reach?.consentRowsWithdrawn === 1, row.revocation_reach)
    const next = await say({ voiceId: "clone-rev", speakerUserId: userOf("clone-rev"), voiceUse: "standalone_tts" })
    check("FUTURE SENDS / QUEUED JOBS · the next synthesis (a job asks the gate when it RUNS) is refused: voice_consent_revoked, 0 new calls", next.r?.success === false && next.r?.voiceGate?.code === "voice_consent_revoked" && G.__G.el === 2, { r: next.r, el: G.__G.el })
    const again2 = await drive(() => consentMod.revokeClonedVoiceEverywhere(db, { brokerageId: T1, voiceId: "clone-rev", revokedByUserId: userOf("clone-rev") }))
    check("REVOKE · a second withdrawal reaches nothing (0 rows) and writes no second task", again2.r?.ok === true && again2.r?.reach?.consentRowsWithdrawn === 0 && db.tables.tasks.length === task0 + 1, again2.r)
    // The provider-deletion seam, with SIMULATED provider answers.
    for (const [status, deleted] of [[200, true], [500, false]] as const) {
      const db2 = reset()
      const r = await drive(() => consentMod.revokeClonedVoiceEverywhere(db2, { brokerageId: T1, voiceId: "clone-ada", revokedByUserId: userOf("clone-ada"), deleteProviderVoice: async () => ({ httpStatus: status, body: { simulated: `SIMULATED provider deletion answer ${status}` } }) }))
      const pv = r.r?.reach?.providerVoice
      check(`PROVIDER VOICE · a SIMULATED ${status} is recorded as received (deleted=${deleted})${deleted ? ", no human task" : " and a human task is written"}`, pv?.attempted === true && pv?.httpStatus === status && pv?.deleted === deleted && (db2.tables.tasks.length === (deleted ? 0 : 1)) && /SIMULATED/.test(JSON.stringify(pv?.body)), { pv, tasks: db2.tables.tasks.length })
    }
    const db3 = reset()
    const other = await drive(() => consentMod.revokeClonedVoiceEverywhere(db3, { brokerageId: T2, voiceId: "clone-ada", revokedByUserId: userOf("clone-cal") }))
    check("TENANCY · a withdrawal from ANOTHER tenant reaches nothing of T1's (0 rows, the row still live, no task)", other.r?.reach?.consentRowsWithdrawn === 0 && !db3.tables.agent_voice_consents.find((r) => r.id === "vc-clone-ada")?.revoked_at && db3.tables.tasks.length === 0, other.r)
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§E T16/T17 — metering: one charge per provider op that actually ran")
  if (typeof did.generateVideo === "function") {
    const db = reset()
    const g = await drive(() => did.generateVideo({ script: "Hi, a quick market update.", submitOnly: true, voiceId: RACHEL, actorId: "avt-ada", agentUserId: userOf("clone-ada"), brokerageId: T1, idempotencyKey: "w158g:t16" }))
    check("T16 · a D-ID-integrated render (premade voice) → exactly ONE D-ID charge, ZERO ElevenLabs calls and charges", G.__G.didPosts.length === 1 && didRows(db).length === 1 && G.__G.el === 0 && elRows(db).length === 0, { g: g.r, threw: g.threw, posts: G.__G.didPosts.length, did: didRows(db).length, el: elRows(db).length })
    const again = await drive(() => did.generateVideo({ script: "Hi, a quick market update.", submitOnly: true, voiceId: RACHEL, actorId: "avt-ada", agentUserId: userOf("clone-ada"), brokerageId: T1, idempotencyKey: "w158g:t16" }))
    check("T16 · its replay under the same key → still ONE D-ID charge", G.__G.didPosts.length === 1 && didRows(db).length === 1, { again: again.r, did: didRows(db).length })
    const refused = await drive(() => did.generateVideo({ script: "Hi.", submitOnly: true, voiceId: "clone-ivc", actorId: "avt-ada", agentUserId: userOf("clone-ivc"), brokerageId: T1, idempotencyKey: "w158g:t16-held" }))
    check("T16 NEG · a D-ID render in a HELD (IVC) clone is refused before D-ID: no new D-ID post, no new charge", G.__G.didPosts.length === 1 && didRows(db).length === 1, { refused: refused.r, threw: refused.threw })
    // R28 REGRESSION CONTROL: with Ada's on-camera consent not on record the same render is refused before D-ID (no charge).
    db.tables.agent_did_consents = []
    const r28 = await drive(() => did.generateVideo({ script: "Hi.", submitOnly: true, voiceId: RACHEL, actorId: "avt-ada", agentUserId: userOf("clone-ada"), brokerageId: T1, idempotencyKey: "w158g:t16-r28" }))
    check("R28 REGRESSION CONTROL · the same face with no on-camera consent on record is refused before D-ID: no new post, no new charge", G.__G.didPosts.length === 1 && didRows(db).length === 1 && /no on-camera consent on record/.test(String(r28.r?.note)), { r28: r28.r ?? r28.threw })
  } else check("lib/did/index.ts generateVideo loads", false)
  if (typeof tts.synthesizeSpeech === "function") {
    {
      const db = reset()
      await say({ voiceId: RACHEL, voiceUse: "standalone_tts", idempotencyKey: "w158g:t17" })
      const r2 = await say({ voiceId: RACHEL, voiceUse: "standalone_tts", idempotencyKey: "w158g:t17" })
      check("T17 · speech generated once → ONE ElevenLabs call, ONE booking; the keyed repeat makes no call and books nothing", G.__G.el === 1 && elRows(db).length === 1 && r2.r?.success !== undefined, { el: G.__G.el, rows: elRows(db).length, r2: r2.r })
    }
    {
      const db = reset()
      await say({ voiceId: "clone-ben", speakerUserId: userOf("clone-ben"), voiceUse: "standalone_tts" })
      check("T17 NEG · a refused clone generates no speech → 0 calls, 0 bookings", G.__G.el === 0 && elRows(db).length === 0)
      await say({ voiceId: "clone-ben", speakerUserId: userOf("clone-ben"), voiceUse: "standalone_tts", onCloneRefused: "neutral" })
      check("T17 · a neutral substitution DOES generate speech → exactly 1 call, 1 booking", G.__G.el === 1 && elRows(db).length === 1)
    }
    {
      const db = reset({ refuse: { agent_voice_consents: "SIMULATED: permission denied for table agent_voice_consents" } })
      const r = await say({ voiceId: "clone-ada", speakerUserId: userOf("clone-ada"), voiceUse: "standalone_tts" })
      check("T17 FAIL CLOSED · an unreadable consent table → refused (voice_consent_unverifiable), 0 calls, 0 bookings", r.r?.success === false && r.r?.voiceGate?.code === "voice_consent_unverifiable" && G.__G.el === 0 && elRows(db).length === 0, r.r)
    }
    {
      const db = reset()
      const narr = { brokerageId: T1, narration: "A bright corner unit.", voiceId: RACHEL, renderKey: "rk-2", voiceUse: "marketing_reels" }
      await drive(() => reel.prepareReelVoiceover(narr))
      await drive(() => reel.prepareReelVoiceover(narr))
      check("T17 · cached narration: the second identical clip is a cache hit → 1 call, 1 booking in total", G.__G.el === 1 && elRows(db).length === 1, { el: G.__G.el, rows: elRows(db).length })
    }
    {
      const ledgerFiles = code("lib/vendor-governance/paid-egress.ts")
      check("ONE LEDGER · the paid voice door books through 157G/156S's paid egress (runPaidEgress) into vendor_usage_tracking — no second ledger", /runPaidEgress/.test(ledgerFiles) && /\brunTtsDoor\b/.test(code("lib/voice/elevenlabs-tts.ts")), ledgerFiles.length)
    }
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) { console.log("FAILED:"); for (const f of fails) console.log(`  - ${f}`) }
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
