#!/usr/bin/env tsx
/**
 * scripts/wave157-g-guard.ts — wave 157, lane 157G. D-ID / ElevenLabs SPEECH-SOURCE TRUTH: one charge per separately
 * billed provider call, never the same speech generation twice.
 *
 * Every scenario DRIVES the product: lib/did/index.ts generateVideo, app/api/did/generate-video/route.ts POST (whose
 * narration self-call is routed into the REAL app/api/elevenlabs/tts/route.ts POST → lib/voice/elevenlabs-tts.ts, the paid
 * voice door), and lib/video/playable-video.ts resolvePlayableVideo — on scripts/in-memory-supabase.ts, with COUNTED stubs
 * for both providers: the connector gateway (every D-ID POST is counted and its x-api-key-external header and script
 * recorded) and the ElevenLabs SDK adapter (every synthesis counted). No provider, no database, no network is reached.
 *
 * §A the chooser (lib/did/speech-route.ts chooseSpeechRoute) — pure: eligibility before cost, fewest billed operations.
 * §B W157-17 — D-ID integrated premium voice = ONE evidenced provider charge (generateVideo AND the route).
 *    NEGATIVE: a hypothetical standalone ElevenLabs charge, or our ElevenLabs key handed to D-ID, on that route.
 * §C W157-18 — D-ID with OUR ElevenLabs key (x-api-key-external) books the calls actually made: one D-ID row + one
 *    ElevenLabs row under the same tenant; a replay books neither again. NEGATIVE: another agent's / another tenant's /
 *    a revoked clone is refused with 0 calls; a missing key is refused, never silently rendered in a stock voice; a
 *    speaker with a clone who names no voice is not given a generic one.
 * §D standalone TTS + D-ID (the route, a clone) → two observed calls, two rows; a failed render is NOT playable and books
 *    no D-ID spend; the retry REUSES the bought narration (0 new ElevenLabs calls, 0 new charge, the tenant meter not
 *    counted twice).
 * §E likeness never crosses tenants (generateVideo + the route); a public presenter is allowed (control).
 * §G ROUND 2 — VOICE-CLONE CONSENT IS A RECORDED FACT (m1125, lib/did/voice-consent.ts): a clone with no consent row, or a
 *    withdrawn one, is refused before any provider call (generateVideo, and the route even with narration already bought);
 *    the enrollment door (app/api/elevenlabs/voice-clone) records the consent shown (version, wording status, who) and
 *    refuses a stale version before any spend; the one-step confirm / withdraw actions (app/actions/twin-studio.ts) refuse
 *    a support session acting as the owner; a withdrawal is honoured by the next render.
 * §H ROUND 2 — THE LIVE D-ID AGENT'S SPOKEN REPLY (app/api/did/custom-llm POST, driven with a counted model stream): a clone
 *    voice (our key) books exactly ONE elevenlabs/voice_tts_via_did row per turn, derived from the text returned,
 *    invoice_verified:false; a replayed turn books no second row; a premade voice books zero; a withdrawn consent refuses
 *    the turn before the model is asked; an over-budget tenant is refused before the model is asked. lib/did/agents.ts hands
 *    our key to D-ID under the same predicate.
 *
 * RED AT BASE: W157G_ROOT=<pre-wave tree> loads that tree's modules — §B/§C/§D/§E negatives are red there; §A is absent at
 * base (the chooser did not exist).
 *
 * BLIND SPOTS (published): the ElevenLabs characters on the external-key route are booked at SUBMIT acceptance from the
 * script length we sent — D-ID's own per-render ElevenLabs consumption is not observable to us and no invoice was read
 * (`invoice_verified: false` on the row). Whether D-ID's plan INCLUDES premium ElevenLabs voices is not verified here
 * (`plan_terms: "unverified"`); a plan without them answers 403, which the route classifies. Prices are
 * PLATFORM_VENDOR_RATES estimates. The live D-ID Agents surface (lib/did/agents.ts) speaks with our key per turn and is
 * metered in minutes only — not driven here (named in the lane report). Concurrency is not modelled (one process).
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient } from "./in-memory-supabase"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W157G_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const code = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? stripComments(readFileSync(p, "utf8")) : "" }
// Wave 158 (158G): the PVC requirement's version is DERIVED from the registry (never pinned here — CLAUDE.md §2 waypoints).
// At a base without the registry it is "" and pvcFacts adds nothing, so the m1125 fixture shape is unchanged there.
const PVC_VERSION = /product: "pvc", version: "([^"]+)"/.exec(code("lib/did/contract.ts"))?.[1] ?? ""
function pvcFacts(voiceId: string, ownerUserId: string): Record<string, unknown> {
  if (!PVC_VERSION) return {}
  return {
    voice_owner_user_id: ownerUserId, allowed_uses: ["video_narration", "presentation_clips", "marketing_reels", "standalone_tts", "ai_isa_phone", "live_avatar_agent"],
    expires_at: null, provider: "elevenlabs", provider_product: "pvc", challenge_kind: "provider_generated_challenge", challenge_version: PVC_VERSION,
    provider_verification_status: "verified", provider_verified_voice_id: voiceId, clone_account: "voice_owner_own_account",
    provider_response: { simulated: "SIMULATED provider verification stub (no provider was called)" },
  }
}

// ═══ seams (installed BEFORE any product module loads) ════════════════════════════════════════════════════════════════
const G = globalThis as any
G.__G = { mem: null as MemClient | null, auth: null as any, write: null as any, failDid: false, didPosts: [] as any[], el: 0, mediaLogs: [] as any[], blobs: {} as Record<string, Buffer>, llm: 0, reply: [] as string[] }
const OVERRIDE: Record<string, string> = {
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__G.mem }",
  "lib/supabase/server.ts": "export async function createClient(){ const m = globalThis.__G.mem; return new Proxy(m, { get(t, p) { if (p === 'auth' && !t.auth) return { getUser: async () => ({ data: { user: globalThis.__G.auth ? { id: globalThis.__G.auth.userId } : null }, error: null }) }; return t[p] } }) }; export async function createServerClient(){ return globalThis.__G.mem }",
  // EVERY D-ID call is counted, with the header and the script it carried. A GET (status) is not a billed call.
  "lib/agentic-os/connector-gateway.ts": `export async function callConnector(req){ const S = globalThis.__G
    if (req.connector === 'did') { if ((req.method ?? 'GET') === 'GET') return { ok: true, status: 200, data: { status: 'done', result_url: 'https://d-id.example.test/r.mp4' }, headers: {}, drift: null, error: null }
      S.didPosts.push({ path: req.path, headers: { ...(req.headers ?? {}) }, body: req.body })
      if (S.failDid) return { ok: false, status: 500, data: { kind: 'ProviderError', description: 'fixture: D-ID down' }, headers: {}, drift: null, error: 'fixture: D-ID down' }
      return { ok: true, status: 201, data: { id: 'tlk_' + S.didPosts.length }, headers: {}, drift: null, error: null } }
    if (req.connector === 'elevenlabs') { S.el++; return { ok: true, status: 200, data: { voice_id: 'voice-new-' + S.el }, headers: {}, drift: null, error: null } }
    return { ok: false, status: 599, data: null, headers: {}, drift: null, error: 'fixture: unmodelled connector ' + req.connector } }`,
  // ROUND 2 seams: the session write context (twin-studio consent actions) and the live agent brain's non-paid helpers.
  // …and the READ context Twin Studio's listMyTwins resolves (157X3: the consent status surface is driven through it).
  "lib/platform/acting-context.ts": `export async function resolveWriteContextForTenant(){ const w = globalThis.__G.write; return w ? { ok: true, ...w } : { ok: false } }
    export async function resolveActingContext(){ const a = globalThis.__G.write; return a ? { ok: true, userType: 'agent', isImpersonating: false, impersonatorUserId: null, readOnly: false, ...a } : { ok: false, error: 'Not authenticated', userId: '', agentId: null, brokerageId: null, userType: '', isImpersonating: false, impersonatorUserId: null, actorUserId: '', readOnly: true } }`,
  "lib/ai/models.ts": `export function selectModelForTask(){ return { model: 'fixture-model' } }
    export async function streamTextRouted(){ const S = globalThis.__G; S.llm++; const parts = S.reply; return { textStream: (async function*(){ for (const p of parts) yield p })() } }`,
  "lib/ai-isa/brand-voice-prompt.ts": "export async function loadBrandVoicePrompt(){ return { systemBlock: '' } }",
  "lib/ai-isa/brand-playbook-context.ts": "export async function loadBrandPlaybookContext(){ return null }",
  "lib/kernel/conversation-memory.ts": "export async function loadContactMemoryForPrompt(){ return null }",
  "lib/ai-isa/batchdata-isa-tools.ts": "export async function batchDataIsaTools(){ return {} }",
  "lib/external/rentcast-ai-tools.ts": "export async function rentCastMcpTools(){ return {} }",
  "lib/ai-isa/customer-context-tools.ts": "export async function buildCustomerFreeTools(){ return {} }",
  "lib/managers/autonomy-gate.ts": "export async function resolveAgentAuthorityLevel(){ return 'L1' }",
  "lib/remotion/media-host.ts": "export async function hostRenderedMedia(_svc, path, bytes, _ct, bucket = 'video-assets'){ globalThis.__G.blobs[bucket + '/' + path] = Buffer.from(bytes); return bucket === 'documents' ? 'docref://documents/' + path : bucket === 'personal-videos' ? 'docref://personal-videos/' + path : 'https://public.example.test/' + bucket + '/' + path }",
}
const REPLACE: Record<string, string> = {
  "lib/providers/elevenlabs/client.ts": `export async function convertSpeech(){ globalThis.__G.el++; return { ok: true, status: 200, data: new Uint8Array([7,7,7]) } }
    export async function convertSpeechWithTimestamps(){ globalThis.__G.el++; return { ok: true, status: 200, data: { audioBase64: 'BwcH', alignment: null } } }
    export async function listVoices(){ return { ok: true, status: 200, data: [] } }
    export function elevenLabsVoiceDeleter(){ return null }`,
  "lib/kernel/api-auth.ts": "export async function requireAuth(){ const a = globalThis.__G.auth; return a ? { ok: true, ...a } : { ok: false, response: new Response('no session', { status: 401 }) } }",
  "lib/video/verbal-disclosure.ts": "export async function applyBrokerageVerbalDisclosure(_s, a){ return { renderScript: a.script, captionsEnabled: false, stampError: null } }",
  "lib/video/video-render-hold.ts": "export async function evaluateVideoRenderHold(){ return { hold: false } }; export async function stampProjectComplianceHold(){ return { ok: true } }; export function holdErrorMessage(){ return '' }",
  "lib/kernel/brand-compliance.ts": "export async function checkBrandCompliance(){ return { passed: true, violations: [] } }",
  "lib/kernel/notification-engine.ts": "export async function processKernelEvent(){ return {} }",
  "lib/usage/check-cap.ts": "export async function checkUsageCap(){ return { allowed: true } }",
  // The tenant's own media meter (usage_events) — COUNTED: a replayed narration must not be counted twice.
  "lib/usage/log-media-usage.ts": "export async function logMediaUsage(e){ globalThis.__G.mediaLogs.push(e); return {} }",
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

// ═══ the world: two tenants, three agents, their clones and twins ═════════════════════════════════════════════════════
const T1 = "t-brokerage-one", T2 = "t-brokerage-two"
const U1 = "u-ada", U2 = "u-ben", UB = "u-cal", URV = "u-dee"
const A1 = "a-ada", A2 = "a-ben", AB = "a-cal", ARV = "a-dee"
const RACHEL = "21m00Tcm4TlvDq8ikWAM" // an ElevenLabs PREMADE voice (lib/video/assistant-options.ts)
const C_ADA = "11111111-1111-4111-8111-111111111111", C_BEN = "22222222-2222-4222-8222-222222222222"
const EL_KEY = "fixture-el-key-157g"
function world(): MemClient {
  const w = memSupabase({
    brokerages: [{ id: T1, plan_tier: "brokerage" }, { id: T2, plan_tier: "brokerage" }],
    users: [{ id: U1, brokerage_id: T1, user_type: "agent" }, { id: U2, brokerage_id: T1, user_type: "agent" }, { id: UB, brokerage_id: T2, user_type: "agent" }, { id: URV, brokerage_id: T1, user_type: "agent" }],
    agents: [
      { id: A1, user_id: U1, brokerage_id: T1, voice_id: "clone-ada" }, { id: A2, user_id: U2, brokerage_id: T1, voice_id: "clone-ben" },
      { id: AB, user_id: UB, brokerage_id: T2, voice_id: "clone-cal" }, { id: ARV, user_id: URV, brokerage_id: T1, voice_id: "clone-revoked" },
    ],
    agent_voice_profiles: [
      { id: "vp-ada", agent_id: A1, brokerage_id: T1, elevenlabs_voice_id: "clone-ada", training_status: "ready", is_default: true },
      { id: "vp-ben", agent_id: A2, brokerage_id: T1, elevenlabs_voice_id: "clone-ben", training_status: "ready", is_default: true },
      { id: "vp-cal", agent_id: AB, brokerage_id: T2, elevenlabs_voice_id: "clone-cal", training_status: "ready", is_default: true },
      // REVOKED: the profile no longer carries the clone; only the promoted copy on agents.voice_id is left.
      { id: "vp-dee", agent_id: ARV, brokerage_id: T1, elevenlabs_voice_id: null, training_status: "not_started", is_default: true },
    ],
    agent_avatar_assets: [
      { id: "twin-ada", agent_id: A1, brokerage_id: T1, did_avatar_id: "avt-ada", status: "ready", is_default: true },
      { id: "twin-cal", agent_id: AB, brokerage_id: T2, did_avatar_id: "avt-cal", status: "ready", is_default: true },
    ],
    ai_video_projects: [{ id: "vp-1", brokerage_id: T1, agent_id: A1, status: "draft" }],
    // OWNER RULING 28 (2026-12-23, "Require consent for both"): no face animates unless its owner's on-camera consent is on record
    // and live. Each D-ID avatar here was minted under its owner's consent (app/api/did/create-avatar asks it), so the world records it.
    agent_did_consents: [A1, AB].map((a) => ({ id: `dc-${a.slice(0, 4)}`, agent_id: a, did_consent_id: "SIMULATED", consent_text: "SIMULATED", status: "verified", verified_at: "2026-05-01T00:00:00.000Z", language: "en", source_url: null, revoked_at: null })),
    // ROUND 2: the RECORDED consents (m1125). clone-revoked has none (its licence is gone anyway).
    // WAVE 158 (158G, owner ruling — PROVIDER-EVIDENCE §6): a consent row with no provider facts is judged as the ElevenLabs
    // INSTANT-clone attestation, which is HELD by default. The clone that SPEAKS in these scenarios therefore carries the
    // permitted path's facts: an ElevenLabs PVC the owner created and verified in their own account (pvcFacts below).
    agent_voice_consents: [
      { id: "vc-ada", brokerage_id: T1, agent_id: A1, elevenlabs_voice_id: "clone-ada", consent_version: "voice-consent-2026-11-30.pending", wording_status: "pending_owner_counsel_approval", consented_by_user_id: U1, source: "enrollment", revoked_at: null, revoked_by_user_id: null, ...pvcFacts("clone-ada", U1) },
      { id: "vc-ben", brokerage_id: T1, agent_id: A2, elevenlabs_voice_id: "clone-ben", consent_version: "voice-consent-2026-11-30.pending", wording_status: "pending_owner_counsel_approval", consented_by_user_id: U2, source: "enrollment", revoked_at: null, revoked_by_user_id: null, ...pvcFacts("clone-ben", U2) },
      { id: "vc-cal", brokerage_id: T2, agent_id: AB, elevenlabs_voice_id: "clone-cal", consent_version: "voice-consent-2026-11-30.pending", wording_status: "pending_owner_counsel_approval", consented_by_user_id: UB, source: "enrollment", revoked_at: null, revoked_by_user_id: null, ...pvcFacts("clone-cal", UB) },
    ],
    contacts: [
      { id: C_ADA, contact_id: C_ADA, brokerage_id: T1, agent_id: A1, first_name: "Pat" },
      { id: C_BEN, contact_id: C_BEN, brokerage_id: T1, agent_id: A2, first_name: "Sam" },
    ],
    vendor_usage_tracking: [], agent_action_ledger: [], video_render_log: [], ai_identity_profiles: [], ai_isa_settings: [],
  }, { unique: { agent_action_ledger: [["idempotency_key"]] }, uuidIds: true, stampCreatedAt: true })
  ;(w as any).storage = { from: (bucket: string) => ({ download: async (path: string) => { const b = G.__G.blobs[`${bucket}/${path}`]; return b ? { data: new Blob([b]), error: null } : { data: null, error: { message: "object not found" } } } }) }
  return w
}
function reset(): MemClient { const db = world(); G.__G.mem = db; G.__G.didPosts = []; G.__G.el = 0; G.__G.failDid = false; G.__G.mediaLogs = []; G.__G.blobs = {}; G.__G.llm = 0; return db }
const rows = (db: MemClient, vendor: string, tenant = T1) => db.tables.vendor_usage_tracking.filter((r) => r.vendor_name === vendor && r.brokerage_id === tenant)
const extKey = (p: any) => p?.headers?.["x-api-key-external"] ?? null
const asUser = (userId: string, brokerageId: string, agentId: string) => { G.__G.auth = { userId, brokerageId, agentId, userType: "agent", user: { id: userId } } }
const post = (body: Record<string, unknown>) => new Request("https://app.example.test/api/did/generate-video", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
const settleAttempts = (db: MemClient) => { for (const r of db.tables.agent_action_ledger ?? []) r.attempts ??= 1 }

process.env.DID_API_KEY = "fixture-did"
process.env.DID_CUSTOM_LLM_KEY = "fixture-llm-key"
process.env.AI_GATEWAY_API_KEY = "fixture-gw"
process.env.NEXT_PUBLIC_APP_URL = "https://app.example.test"

async function main() {
  console.log(`wave157-g-guard — ROOT=${ROOT}`)
  const did = await load("lib/did/index.ts")
  const route = await load("app/api/did/generate-video/route.ts")
  const ttsRoute = await load("app/api/elevenlabs/tts/route.ts")
  const playable = await load("lib/video/playable-video.ts")
  const chooser = await load("lib/did/speech-route.ts")
  // The route's narration self-call goes to the REAL TTS route (the paid voice door), never the network.
  let ttsFetches = 0
  globalThis.fetch = (async (url: any, init?: any) => {
    if (/\/api\/elevenlabs\/tts/.test(String(url))) { ttsFetches++; return ttsRoute.POST(new Request(String(url), init)) }
    if (/sample\.example\.test/.test(String(url))) return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { "content-type": "audio/mpeg" } })
    return new Response("fixture: no network", { status: 599 })
  }) as typeof fetch
  const gen = (o: Record<string, unknown>) => drive(() => did.generateVideo({ script: "Hi, this is a short market update for you.", submitOnly: true, ...o }))

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A the chooser — eligibility first, then the fewest separately billed operations (pure)")
  if (typeof chooser.chooseSpeechRoute !== "function") {
    check("lib/did/speech-route.ts chooseSpeechRoute exists (ABSENT AT BASE)", false)
  } else {
    const C = chooser.chooseSpeechRoute
    const clone = (o: Record<string, unknown> = {}) => ({ kind: "clone", voiceId: "clone-ada", ownerTenantIds: [T1], ownerUserIds: [U1], licensed: true, licenceEvidence: "ready", resolvedFrom: "named", consent: "live", ...o })
    const base = { tenantId: T1, speakerUserId: U1, elevenLabsKeyConfigured: true, didConfigured: true }
    const stock = C({ ...base, voice: { kind: "stock", voiceId: RACHEL, catalog: "elevenlabs_premade" }, elevenLabsKeyConfigured: false })
    check("a premade voice → did_integrated, ONE billed op (D-ID), no key sent — even with NO ElevenLabs key configured", stock.ok && stock.route === "did_integrated" && stock.billedOperations.length === 1 && stock.billedOperations[0].vendor === "did" && stock.sendExternalKey === false && stock.callsElevenLabsDirectly === false, stock)
    const ext = C({ ...base, voice: clone() })
    check("an owned, licensed clone → did_external_key: D-ID + ElevenLabs(via D-ID, our key) — two billed ops", ext.ok && ext.route === "did_external_key" && ext.sendExternalKey === true && ext.billedOperations.map((o: any) => `${o.vendor}:${o.via}`).join(",") === "did:direct,elevenlabs:did_x_api_key_external", ext)
    const sa = C({ ...base, voice: clone(), needsAudioFile: true })
    check("…the same clone when the effect needs a hosted narration → standalone_tts_then_did (we call ElevenLabs once, D-ID gets audio, the key is NOT sent)", sa.ok && sa.route === "standalone_tts_then_did" && sa.callsElevenLabsDirectly === true && sa.sendExternalKey === false && sa.billedOperations.length === 2, sa)
    const cached = C({ ...base, voice: clone(), needsAudioFile: true, cachedAudio: true, elevenLabsKeyConfigured: false })
    check("…narration already bought → cached_audio_then_did: ONE billed op, no ElevenLabs call (needs no key)", cached.ok && cached.route === "cached_audio_then_did" && cached.billedOperations.length === 1 && cached.callsElevenLabsDirectly === false, cached)
    check("the ranking is by billed operations (integrated = cached = 1 < external = standalone = 2)", [stock, cached].every((d: any) => d.billedOperations.length === 1) && [ext, sa].every((d: any) => d.billedOperations.length === 2))
    const noKey = C({ ...base, voice: clone(), elevenLabsKeyConfigured: false })
    check("NEG · a clone with NO ElevenLabs key is REFUSED with a tenant reason — never routed to D-ID's stock voice", !noKey.ok && noKey.code === "voice_clone_needs_elevenlabs_key" && /ElevenLabs/.test(noKey.tenantMessage), noKey)
    const other = C({ ...base, voice: clone({ ownerUserIds: [U2] }) })
    const foreign = C({ ...base, voice: clone({ ownerTenantIds: [T2] }) })
    const revoked = C({ ...base, voice: clone({ licensed: false, licenceEvidence: null }) })
    check("NEG · another agent's clone, another tenant's clone, an unlicensed clone → refused (voice_not_yours ×2, voice_licence_missing)", !other.ok && other.code === "voice_not_yours" && !foreign.ok && foreign.code === "voice_not_yours" && !revoked.ok && revoked.code === "voice_licence_missing", { other, foreign, revoked })
    const unread = C({ ...base, voice: { kind: "unreadable", detail: "x" } })
    const noDid = C({ ...base, didConfigured: false, voice: { kind: "none" } })
    check("NEG · an unreadable ownership read and an unconfigured D-ID both refuse (fail closed)", !unread.ok && unread.code === "voice_ownership_unreadable" && !noDid.ok && noDid.code === "video_provider_not_configured")
    const noConsent = C({ ...base, voice: clone({ consent: "missing" }) })
    const withdrawn = C({ ...base, voice: clone({ consent: "revoked" }), cachedAudio: true })
    const unverifiable = C({ ...base, voice: clone({ consent: "unreadable" }) })
    check("ROUND 2 NEG · a clone with NO recorded consent, a WITHDRAWN one (even with narration already bought), and an unreadable one are refused with plain reasons", !noConsent.ok && noConsent.code === "voice_consent_missing" && /Confirm voice consent/.test(noConsent.tenantMessage) && !withdrawn.ok && withdrawn.code === "voice_consent_revoked" && !unverifiable.ok && unverifiable.code === "voice_consent_unverifiable", { noConsent, withdrawn, unverifiable })
    const tenantVoice = C({ ...base, voice: clone({ ownerUserIds: [] }) })
    check("POSITIVE CONTROL · the TENANT's own clone (an ISA voice, no agent owner) is allowed for a speaker of that tenant", tenantVoice.ok && tenantVoice.route === "did_external_key", tenantVoice)
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§B W157-17 — D-ID integrated premium voice = ONE evidenced provider charge")
  {
    process.env.ELEVENLABS_API_KEY = EL_KEY
    const db = reset()
    const g = await gen({ voiceId: RACHEL, actorId: "avt-ada", agentUserId: U1, brokerageId: T1, idempotencyKey: "w157-17:gen" })
    const p = G.__G.didPosts[0]
    check("W157-17 POSITIVE (generateVideo) · one D-ID render submitted, speaking the premade voice through D-ID's ElevenLabs integration", g.r?.videoId === "tlk_1" && G.__G.didPosts.length === 1 && p?.body?.script?.type === "text" && p?.body?.script?.provider?.type === "elevenlabs" && p?.body?.script?.provider?.voice_id === RACHEL, { g, posts: G.__G.didPosts.length, script: p?.body?.script })
    check("W157-17 POSITIVE (generateVideo) · exactly ONE spend row (D-ID) with an executed receipt naming the job and the route", rows(db, "did").length === 1 && db.tables.agent_action_ledger.filter((r) => r.brokerage_id === T1 && r.status === "executed" && r.provider_ref === "tlk_1").length === 1, { did: rows(db, "did").length, receipts: db.tables.agent_action_ledger.map((r) => [r.status, r.provider_ref]) })
    check("W157-17 NEGATIVE (generateVideo) · ZERO ElevenLabs calls, ZERO ElevenLabs rows, and our ElevenLabs key NOT handed to D-ID", G.__G.el === 0 && rows(db, "elevenlabs").length === 0 && extKey(p) === null, { el: G.__G.el, elRows: rows(db, "elevenlabs").length, header: extKey(p) })
    {
      // R28 REGRESSION CONTROL: the same render with Ada's on-camera consent NOT on record is refused before D-ID — the pre-gate
      // avatar exception (OI-Y8-1 analog) no longer animates a face.
      const db0 = reset(); db0.tables.agent_did_consents = []
      const g0 = await gen({ voiceId: RACHEL, actorId: "avt-ada", agentUserId: U1, brokerageId: T1, idempotencyKey: "w157-17:gen:r28" })
      check("R28 REGRESSION CONTROL (generateVideo) · with no on-camera consent on record the same face is refused before D-ID: no post, no spend row", g0.r?.status === "error" && /no on-camera consent on record/.test(String(g0.r?.note)) && G.__G.didPosts.length === 0 && rows(db0, "did").length === 0, { g0: g0.r ?? g0.threw })
    }
  }
  {
    delete process.env.ELEVENLABS_API_KEY
    const db = reset(); asUser(U1, T1, A1); ttsFetches = 0
    const res = await drive(() => route.POST(post({ video_project_id: "vp-1", script: "Hi from Ada with a quick market note.", elevenlabs_voice_id: RACHEL, agent_photo_url: "https://bucket.example.test/ada.jpg" })))
    const body = res.r instanceof Response ? await res.r.clone().json().catch(() => null) : null
    const p = G.__G.didPosts[0]
    check("W157-17 POSITIVE (route) · a stock voice renders WITHOUT an ElevenLabs key (it was refused 503 for a missing ElevenLabs key)", res.r?.status === 200 && body?.success === true && G.__G.didPosts.length === 1, { status: res.r?.status, body, threw: res.threw })
    check("W157-17 NEGATIVE (route) · 0 narration self-calls, 0 ElevenLabs calls, 0 ElevenLabs rows, 1 D-ID row, no key header", ttsFetches === 0 && G.__G.el === 0 && rows(db, "elevenlabs").length === 0 && rows(db, "did").length === 1 && extKey(p) === null, { ttsFetches, el: G.__G.el, elRows: rows(db, "elevenlabs").length, didRows: rows(db, "did").length, header: extKey(p) })
    const proj = db.tables.ai_video_projects.find((r) => r.id === "vp-1")
    check("W157-17 EVIDENCE · the project records the speech route and its ONE billed operation", proj?.provider_metadata?.speech_route === "did_integrated" && JSON.stringify(proj?.provider_metadata?.speech_billed_operations) === JSON.stringify(["did:direct"]), proj?.provider_metadata)
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§C W157-18 — D-ID with OUR ElevenLabs key (x-api-key-external) books the calls actually made")
  {
    process.env.ELEVENLABS_API_KEY = EL_KEY
    const db = reset()
    const a = await gen({ voiceId: "clone-ada", actorId: "avt-ada", agentUserId: U1, brokerageId: T1, idempotencyKey: "w157-18:gen" })
    settleAttempts(db)
    const p = G.__G.didPosts[0]
    const hdr = extKey(p)
    check("W157-18 POSITIVE · one D-ID submit carrying OUR ElevenLabs key (the documented JSON shape) and the agent's own clone", a.r?.videoId === "tlk_1" && G.__G.didPosts.length === 1 && !!hdr && JSON.parse(hdr).elevenlabs === EL_KEY && p?.body?.script?.provider?.voice_id === "clone-ada", { a, header: hdr, script: p?.body?.script })
    const el = rows(db, "elevenlabs"), d = rows(db, "did")
    check("W157-18 POSITIVE · TWO rows for the TWO billed accounts, same tenant: D-ID render + ElevenLabs characters (via D-ID, evidence attached, invoice not claimed)", d.length === 1 && el.length === 1 && el[0].usage_type === "voice_tts_via_did" && el[0].request_metadata?.via === "did_x_api_key_external" && el[0].request_metadata?.invoice_verified === false && Number(el[0].units_used) > 0, { d: d.map((r) => [r.usage_type, r.total_cost]), el: el.map((r) => [r.usage_type, r.units_used, r.request_metadata?.via]) })
    check("W157-18 POSITIVE · we made NO ElevenLabs call ourselves on this route (D-ID made it with our key)", G.__G.el === 0, { el: G.__G.el })
    const b = await gen({ voiceId: "clone-ada", actorId: "avt-ada", agentUserId: U1, brokerageId: T1, idempotencyKey: "w157-18:gen" })
    check("W157-18 · a replay under the same key → the SAME job, still 1 D-ID call, still 2 rows (neither leg booked again)", b.r?.videoId === "tlk_1" && G.__G.didPosts.length === 1 && rows(db, "did").length === 1 && rows(db, "elevenlabs").length === 1, { b, posts: G.__G.didPosts.length })
  }
  for (const [label, o, re] of [
    ["another agent's clone in the SAME tenant", { voiceId: "clone-ben", agentUserId: U1, brokerageId: T1 }, /another agent/],
    ["another TENANT's clone", { voiceId: "clone-cal", agentUserId: U1, brokerageId: T1 }, /outside your account/],
    ["a REVOKED clone (only a stale promoted copy remains)", { voiceId: "clone-revoked", agentUserId: URV, brokerageId: T1 }, /no longer active/],
  ] as Array<[string, Record<string, unknown>, RegExp]>) {
    process.env.ELEVENLABS_API_KEY = EL_KEY
    const db = reset()
    const r = await gen({ ...o, avatarImageUrl: "https://bucket.example.test/face.jpg" })
    check(`W157-18 NEGATIVE · ${label} is refused with a tenant reason — 0 D-ID calls, 0 ElevenLabs calls, 0 rows`, r.r?.status === "error" && re.test(String(r.r?.note ?? "")) && G.__G.didPosts.length === 0 && G.__G.el === 0 && db.tables.vendor_usage_tracking.length === 0, { r: r.r, threw: r.threw, posts: G.__G.didPosts.length })
  }
  {
    delete process.env.ELEVENLABS_API_KEY
    const db = reset()
    const r = await gen({ voiceId: "clone-ada", actorId: "avt-ada", agentUserId: U1, brokerageId: T1 })
    check("W157-18 NEGATIVE · a MISSING ElevenLabs key is not silently ignored — the clone is refused, nothing rendered in D-ID's stock voice, 0 rows", r.r?.status === "error" && /ElevenLabs/.test(String(r.r?.note ?? "")) && G.__G.didPosts.length === 0 && db.tables.vendor_usage_tracking.length === 0, { r: r.r, threw: r.threw, posts: G.__G.didPosts.map((x: any) => x.body?.script) })
    process.env.ELEVENLABS_API_KEY = EL_KEY
    reset()
    const n = await gen({ actorId: "avt-ada", agentUserId: U1, brokerageId: T1 })
    const p = G.__G.didPosts[0]
    check("W157-18 NEGATIVE · a speaker WITH a clone who names no voice gets THEIR clone, never D-ID's generic default", n.r?.videoId === "tlk_1" && p?.body?.script?.provider?.voice_id === "clone-ada" && !!extKey(p), { n: n.r, threw: n.threw, script: p?.body?.script })
    reset()
    const s = await gen({ actorId: "public_amber_casual@avt_PfMblk", brokerageId: T1 })
    const ps = G.__G.didPosts[0]
    check("POSITIVE CONTROL · with no speaker and no voice, D-ID's default voice is used honestly (no provider, no key)", s.r?.videoId === "tlk_1" && !ps?.body?.script?.provider && extKey(ps) === null, { s: s.r, threw: s.threw, script: ps?.body?.script })
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§D standalone TTS + D-ID (the route, a clone): two observed calls; a failed render is not playable; cached speech is reused")
  {
    process.env.ELEVENLABS_API_KEY = EL_KEY
    const db = reset(); asUser(U1, T1, A1); ttsFetches = 0
    const body = { video_project_id: "vp-1", script: "Hi, it's Ada. Here is this week's market in one minute.", elevenlabs_voice_id: "clone-ada", agent_photo_url: "https://bucket.example.test/ada.jpg" }
    G.__G.failDid = true
    const first = await drive(() => route.POST(post(body)))
    settleAttempts(db)
    const proj1 = { ...db.tables.ai_video_projects.find((r) => r.id === "vp-1") }
    check("STANDALONE · the narration was bought ONCE from ElevenLabs (1 call, 1 ElevenLabs row) and D-ID was asked with an AUDIO script, no key header", G.__G.el === 1 && rows(db, "elevenlabs").length === 1 && G.__G.didPosts[0]?.body?.script?.type === "audio" && extKey(G.__G.didPosts[0]) === null, { el: G.__G.el, elRows: rows(db, "elevenlabs").length, script: G.__G.didPosts[0]?.body?.script, header: extKey(G.__G.didPosts[0]) })
    check("FAILED RENDER · the D-ID failure books NO D-ID spend and the project is 'failed' with no job id", first.r?.status >= 400 && rows(db, "did").length === 0 && proj1.status === "failed" && !proj1.provider_job_id, { status: first.r?.status, didRows: rows(db, "did").length, proj: [proj1.status, proj1.provider_job_id] })
    const pv = typeof playable.resolvePlayableVideo === "function" ? await quiet(() => playable.resolvePlayableVideo({ videoProjectId: "vp-1" }, db)) : null
    check("FAILED RENDER · the ONE playable resolver answers NOT playable (state none, with the reason) — nothing can send it", pv?.state === "none" && /failed/.test(String(pv?.reason ?? "")), pv)
    G.__G.failDid = false
    const second = await drive(() => route.POST(post(body)))
    settleAttempts(db)
    const proj2 = db.tables.ai_video_projects.find((r) => r.id === "vp-1")
    const meter = G.__G.mediaLogs.filter((e: any) => e?.metric === "tts_characters")
    check("CACHED SPEECH · the retry REUSES the bought narration: still 1 ElevenLabs call, still 1 ElevenLabs row", second.r?.status === 200 && G.__G.el === 1 && rows(db, "elevenlabs").length === 1 && ttsFetches === 2, { status: second.r?.status, el: G.__G.el, elRows: rows(db, "elevenlabs").length, ttsFetches })
    check("CACHED SPEECH · the tenant's tts_characters meter counted the narration ONCE (a replay is not new usage)", meter.length === 1, { meterLogs: meter.length })
    check("STANDALONE · after the retry: ElevenLabs 1 row + D-ID 1 row = the two calls that actually billed; the project records cached_audio_then_did", rows(db, "did").length === 1 && rows(db, "elevenlabs").length === 1 && proj2?.provider_metadata?.speech_route === "cached_audio_then_did" && proj2?.status === "generating", { did: rows(db, "did").length, el: rows(db, "elevenlabs").length, meta: proj2?.provider_metadata })
    const pv2 = typeof playable.resolvePlayableVideo === "function" ? await quiet(() => playable.resolvePlayableVideo({ videoProjectId: "vp-1" }, db)) : null
    check("POSITIVE CONTROL · a render in flight is 'in_progress', not playable either — only a hosted, finished video is 'ready'", pv2?.state === "in_progress", pv2)
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§E agent likeness and private assets never cross tenants")
  {
    process.env.ELEVENLABS_API_KEY = EL_KEY
    let db = reset()
    const r = await gen({ voiceId: RACHEL, actorId: "avt-cal", agentUserId: U1, brokerageId: T1 })
    check("NEG (generateVideo) · another TENANT's avatar id is refused before any call — 0 D-ID calls, 0 rows", r.r?.status === "error" && /outside your account/.test(String(r.r?.note ?? "")) && G.__G.didPosts.length === 0 && db.tables.vendor_usage_tracking.length === 0, { r: r.r, threw: r.threw })
    db = reset()
    const pub = await gen({ voiceId: RACHEL, actorId: "public_amber_casual@avt_PfMblk", brokerageId: T1 })
    check("POSITIVE CONTROL · a public D-ID presenter is allowed (one render)", pub.r?.videoId === "tlk_1" && G.__G.didPosts.length === 1, { pub: pub.r, threw: pub.threw })
    db = reset(); asUser(U1, T1, A1)
    const rr = await drive(() => route.POST(post({ video_project_id: "vp-1", script: "Hi.", elevenlabs_voice_id: RACHEL, did_avatar_id: "avt-cal" })))
    check("NEG (route) · a body naming another tenant's avatar → 403, 0 D-ID calls, the project not claimed", rr.r?.status === 403 && G.__G.didPosts.length === 0 && db.tables.ai_video_projects.find((x) => x.id === "vp-1")?.status === "draft", { status: rr.r?.status, posts: G.__G.didPosts.length })
    db = reset(); asUser(U1, T1, A1)
    const rv = await drive(() => route.POST(post({ video_project_id: "vp-1", script: "Hi.", elevenlabs_voice_id: "clone-cal", agent_photo_url: "https://bucket.example.test/ada.jpg" })))
    check("NEG (route) · a body naming another tenant's VOICE clone → 403, 0 ElevenLabs calls, 0 D-ID calls", rv.r?.status === 403 && G.__G.el === 0 && G.__G.didPosts.length === 0, { status: rv.r?.status, el: G.__G.el, posts: G.__G.didPosts.length })
    // WAVE 159 round QZ (lane SQ-R2, review C-1) — WHOSE VIDEO: a seat's own render names a video; it must be the seat's own.
    db = reset(); asUser(U2, T1, A2)
    const notMine = await drive(() => route.POST(post({ video_project_id: "vp-1", script: "Hi.", elevenlabs_voice_id: RACHEL, agent_photo_url: "https://bucket.example.test/ben.jpg" })))
    const notMineBody = notMine.r instanceof Response ? await notMine.r.clone().json().catch(() => null) : null
    check("NEG (route) · a seat naming ANOTHER agent's video of its own tenant on its own render → 403 video_not_yours, 0 ElevenLabs calls, 0 D-ID calls, the project not claimed",
      notMine.r?.status === 403 && notMineBody?.refused === "video_not_yours" && G.__G.el === 0 && G.__G.didPosts.length === 0 && db.tables.ai_video_projects.find((x) => x.id === "vp-1")?.status === "draft",
      { status: notMine.r?.status, body: notMineBody, el: G.__G.el, posts: G.__G.didPosts.length })
    db = reset(); asUser(U1, T1, A1)
    const ok = await drive(() => route.POST(post({ video_project_id: "vp-1", script: "Hi.", elevenlabs_voice_id: RACHEL, did_avatar_id: "avt-ada" })))
    check("POSITIVE CONTROL (route) · the agent's OWN ready avatar renders", ok.r?.status === 200 && G.__G.didPosts.length === 1 && G.__G.didPosts[0]?.body?.avatar_id === "avt-ada", { status: ok.r?.status, threw: ok.threw })
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§G ROUND 2 — voice-clone consent is a recorded, revocable fact")
  const cloneRoute = await load("app/api/elevenlabs/voice-clone/route.ts")
  const twinActions = await load("app/actions/twin-studio.ts")
  const contract = await load("lib/did/contract.ts")
  const VERSION: string | undefined = contract.VOICE_CONSENT_WORDING?.version
  process.env.ELEVENLABS_API_KEY = EL_KEY
  {
    const db = reset()
    db.tables.agent_voice_consents = db.tables.agent_voice_consents.filter((r) => r.elevenlabs_voice_id !== "clone-ada")
    const r = await gen({ voiceId: "clone-ada", actorId: "avt-ada", agentUserId: U1, brokerageId: T1 })
    check("CONSENT NEG · a clone enrolled with NO recorded consent (not grandfathered) is refused with the one-step fix — 0 D-ID calls, 0 rows", r.r?.status === "error" && /Confirm voice consent/.test(String(r.r?.note ?? "")) && G.__G.didPosts.length === 0 && db.tables.vendor_usage_tracking.length === 0, { r: r.r, threw: r.threw, posts: G.__G.didPosts.length })
  }
  {
    const db = reset()
    for (const c of db.tables.agent_voice_consents) if (c.elevenlabs_voice_id === "clone-ada") { c.revoked_at = new Date().toISOString(); c.revoked_by_user_id = U1 }
    const r = await gen({ voiceId: "clone-ada", actorId: "avt-ada", agentUserId: U1, brokerageId: T1 })
    check("CONSENT NEG · a WITHDRAWN consent is refused (\"withdrawn\") — 0 D-ID calls, 0 rows", r.r?.status === "error" && /withdrawn/.test(String(r.r?.note ?? "")) && G.__G.didPosts.length === 0 && db.tables.vendor_usage_tracking.length === 0, { r: r.r, threw: r.threw })
  }
  {
    const db = reset()
    ;(db as any).__refuseConsents = true
    const origFrom = (db as any).from.bind(db)
    ;(db as any).from = (t: string) => t === "agent_voice_consents" ? { select: () => ({ eq: async () => ({ data: null, error: { message: "fixture: consent table unreadable" } }) }) } : origFrom(t)
    const r = await gen({ voiceId: "clone-ada", actorId: "avt-ada", agentUserId: U1, brokerageId: T1 })
    check("CONSENT NEG · an UNREADABLE consent table refuses (fail closed) — 0 D-ID calls", r.r?.status === "error" && /couldn't confirm the voice owner's consent/i.test(String(r.r?.note ?? "")) && G.__G.didPosts.length === 0, { r: r.r, threw: r.threw })
  }
  {
    // Revocation honoured by the NEXT render, even when the narration was already bought (the cached-audio route).
    const db = reset(); asUser(U1, T1, A1); ttsFetches = 0
    const body = { video_project_id: "vp-1", script: "Hi, it's Ada with a market note.", elevenlabs_voice_id: "clone-ada", agent_photo_url: "https://bucket.example.test/ada.jpg" }
    G.__G.failDid = true
    await drive(() => route.POST(post(body)))
    settleAttempts(db)
    G.__G.failDid = false
    for (const c of db.tables.agent_voice_consents) if (c.elevenlabs_voice_id === "clone-ada") { c.revoked_at = new Date().toISOString(); c.revoked_by_user_id = U1 }
    const postsBefore = G.__G.didPosts.length, fetchesBefore = ttsFetches
    const second = await drive(() => route.POST(post(body)))
    check("CONSENT NEG (route) · after a withdrawal the next render is refused even though the narration was already bought — no narration reuse, no D-ID call", second.r?.status >= 400 && G.__G.didPosts.length === postsBefore && ttsFetches === fetchesBefore, { status: second.r?.status, posts: G.__G.didPosts.length - postsBefore, ttsFetches: ttsFetches - fetchesBefore })
  }
  {
    const db = reset(); asUser(U1, T1, A1)
    // Re-pointed by lane 159F4 (R3-02, wave 159): the clone door now fetches samples only from the tenant's own voice-sample
    // storage under the caller's folder (an arbitrary URL was an SSRF shape and could be another person's recording). The
    // consent rules asserted below are unchanged.
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://sample.example.test"
    const OWN_SAMPLE = `https://sample.example.test/storage/v1/object/public/twin-voice-samples/${T1}/${A1}/a.mp3`
    const stale = await drive(() => cloneRoute.POST(post({ name: "Twin: Ada", sample_audio_urls: [OWN_SAMPLE], twin_id: "twin-ada", voice_consent: { version: "voice-consent-OLD", confirmed: true } })))
    check("ENROLLMENT NEG · a stale consent version is refused BEFORE any spend — 400, 0 ElevenLabs calls, no consent row", stale.r?.status === 400 && G.__G.el === 0 && db.tables.agent_voice_consents.length === 3, { status: stale.r?.status, el: G.__G.el })
    const ok = await drive(() => cloneRoute.POST(post({ name: "Twin: Ada", sample_audio_urls: [OWN_SAMPLE], twin_id: "twin-ada", voice_consent: { version: VERSION, confirmed: true } })))
    const okBody = ok.r instanceof Response ? await ok.r.clone().json().catch(() => null) : null
    const row = db.tables.agent_voice_consents.find((r) => r.elevenlabs_voice_id === okBody?.elevenlabs_voice_id)
    check("ENROLLMENT POSITIVE · the clone door records the consent shown: the voice, the wording VERSION, wording_status pending owner/counsel, WHO (the session user), source enrollment", okBody?.voice_consent === "recorded" && !!row && row.consent_version === VERSION && row.wording_status === "pending_owner_counsel_approval" && row.consented_by_user_id === U1 && row.agent_id === A1 && row.source === "enrollment" && !row.revoked_at, { body: okBody, row })
    const without = await drive(() => cloneRoute.POST(post({ name: "Twin: Ada", sample_audio_urls: [OWN_SAMPLE], twin_id: "twin-ada" })))
    const wBody = without.r instanceof Response ? await without.r.clone().json().catch(() => null) : null
    check("ENROLLMENT CONTROL · an existing page that sends no consent still clones (nothing breaks) but records NO consent", wBody?.success === true && wBody?.voice_consent === "not_given" && !db.tables.agent_voice_consents.some((r) => r.elevenlabs_voice_id === wBody?.elevenlabs_voice_id), wBody)
    db.tables.agent_avatar_assets.push({ id: "twin-ada-2", agent_id: A1, brokerage_id: T1, did_avatar_id: null, status: "ready", voice_id: wBody?.elevenlabs_voice_id, is_default: false })
    const r = await gen({ voiceId: wBody?.elevenlabs_voice_id, actorId: "avt-ada", agentUserId: U1, brokerageId: T1 })
    check("ENROLLMENT CONTROL · …and that unconsented clone is refused at render with the one-step fix", r.r?.status === "error" && /Confirm voice consent/.test(String(r.r?.note ?? "")), r.r)
  }
  {
    const db = reset()
    // Wave 158: the earlier consent is WITHDRAWN (not erased) — the provider's verification of this voice stays on record and
    // a re-confirmation carries it forward (lib/did/voice-consent.ts recordVoiceConsent). No live row remains.
    for (const c of db.tables.agent_voice_consents) if (c.elevenlabs_voice_id === "clone-ada") { c.revoked_at = "2026-11-01T00:00:00.000Z"; c.revoked_by_user_id = U1 }
    G.__G.write = { userId: U1, actorUserId: "u-support-staff", brokerageId: T1, agentId: A1 }
    const imp = await drive(() => twinActions.confirmMyVoiceConsent({ voiceId: "clone-ada", version: VERSION }))
    check("CONFIRM NEG · a support session ACTING AS the agent cannot give their voice consent — refused, no row", imp.r?.ok === false && !db.tables.agent_voice_consents.some((r) => r.elevenlabs_voice_id === "clone-ada" && !r.revoked_at), imp)
    G.__G.write = { userId: U1, actorUserId: U1, brokerageId: T1, agentId: A1 }
    const other = await drive(() => twinActions.confirmMyVoiceConsent({ voiceId: "clone-ben", version: VERSION }))
    check("CONFIRM NEG · an agent cannot consent for ANOTHER agent's clone", other.r?.ok === false && /isn't yours/.test(String(other.r?.error ?? "")), other)
    const mine = await drive(() => twinActions.confirmMyVoiceConsent({ voiceId: "clone-ada", version: VERSION }))
    const row = db.tables.agent_voice_consents.find((r) => r.elevenlabs_voice_id === "clone-ada" && !r.revoked_at)
    check("CONFIRM POSITIVE · the owner's one click records it (source confirmation, current version), and a receipt is written", mine.r?.ok === true && row?.source === "confirmation" && row?.consent_version === VERSION && db.tables.agent_action_ledger.some((x) => x.action === "avatar.voice_consent.confirm"), { mine, row })
    reset_keep: {
      const g1 = await gen({ voiceId: "clone-ada", actorId: "avt-ada", agentUserId: U1, brokerageId: T1 })
      check("CONFIRM POSITIVE · …and the same clone now renders (1 D-ID call)", g1.r?.videoId === "tlk_1" && G.__G.didPosts.length === 1, g1)
      const w = await drive(() => twinActions.withdrawMyVoiceConsent({ voiceId: "clone-ada" }))
      const before = G.__G.didPosts.length
      const g2 = await gen({ voiceId: "clone-ada", actorId: "avt-ada", agentUserId: U1, brokerageId: T1 })
      check("WITHDRAW · the owner withdraws; the NEXT render is refused (0 new D-ID calls) and the row keeps who/when", w.r?.ok === true && g2.r?.status === "error" && G.__G.didPosts.length === before && db.tables.agent_voice_consents.some((r) => r.elevenlabs_voice_id === "clone-ada" && r.revoked_at && r.revoked_by_user_id === U1), { w, g2: g2.r })
      break reset_keep
    }
    G.__G.write = null
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§G2 (157X3) — the consent's own status surface: when, by whom, which door, wording approval, who withdrew")
  {
    // The census (test:opposite-missing) found agent_id, consented_by_user_id, revoked_by_user_id, source and wording_status
    // written by lib/did/voice-consent.ts and read by NOTHING. The reader they were written for is the person looking at their
    // own voice in Twin Studio — driven here through listMyTwins (app/actions/twin-studio.ts) → readVoiceConsentRecords.
    const CONSENTED_AT = new Date(Date.now() - 3 * 86_400_000).toISOString()
    const twinFor = async () => {
      const res = await drive(() => twinActions.listMyTwins())
      return { res, t: (res.r?.twins ?? []).find((x: any) => x.id === "twin-ada") }
    }
    const setup = () => {
      const db = reset()
      db.tables.agent_avatar_assets.find((x) => x.id === "twin-ada")!.voice_id = "clone-ada"
      for (const c of db.tables.agent_voice_consents) c.consented_at = CONSENTED_AT
      G.__G.write = { userId: U1, actorUserId: U1, brokerageId: T1, agentId: A1 }
      return db
    }
    if (typeof twinActions.listMyTwins !== "function") {
      check("app/actions/twin-studio.ts listMyTwins loads", false)
    } else {
      let db = setup()
      let { res, t } = await twinFor()
      const r = t?.voiceConsentRecord
      check("STATUS POSITIVE · a live consent shows WHEN (consented_at), BY WHOM (\"you\"), WHICH DOOR (enrollment), the wording PENDING, and that it is for this agent",
        t?.voiceConsent === "live" && r?.state === "live" && r?.confirmedAt === CONSENTED_AT && r?.confirmedBy === "you" && r?.source === "enrollment" && r?.wordingApproved === false && r?.forThisAgent === true && r?.revokedAt === null,
        { r: res.r, threw: res.threw })

      db = setup()
      db.tables.agent_voice_consents.find((c) => c.id === "vc-ada")!.wording_status = "approved"
      ;({ t } = await twinFor())
      check("STATUS POSITIVE CONTROL · the same row under APPROVED wording reads wordingApproved true (the false above is read, not defaulted)", t?.voiceConsentRecord?.wordingApproved === true, t?.voiceConsentRecord)

      db = setup()
      const vc = db.tables.agent_voice_consents.find((c) => c.id === "vc-ada")!
      vc.source = "confirmation"; vc.consented_by_user_id = "u-broker-admin"; vc.agent_id = A2
      ;({ t } = await twinFor())
      check("STATUS · a consent confirmed by SOMEONE ELSE, through the one-step confirm, recorded for a DIFFERENT agent says all three (no other person's id reaches the card)",
        t?.voiceConsentRecord?.confirmedBy === "someone_else" && t?.voiceConsentRecord?.source === "confirmation" && t?.voiceConsentRecord?.forThisAgent === false && !JSON.stringify(t?.voiceConsentRecord).includes("u-broker-admin"),
        t?.voiceConsentRecord)

      db = setup()
      const REVOKED_AT = new Date(Date.now() - 86_400_000).toISOString()
      Object.assign(db.tables.agent_voice_consents.find((c) => c.id === "vc-ada")!, { revoked_at: REVOKED_AT, revoked_by_user_id: "u-broker-admin" })
      ;({ t } = await twinFor())
      check("STATUS · a withdrawal says WHO withdrew it (someone else) and WHEN", t?.voiceConsent === "revoked" && t?.voiceConsentRecord?.revokedBy === "someone_else" && t?.voiceConsentRecord?.revokedAt === REVOKED_AT, t?.voiceConsentRecord)
      Object.assign(db.tables.agent_voice_consents.find((c) => c.id === "vc-ada")!, { revoked_by_user_id: U1 })
      ;({ t } = await twinFor())
      check("STATUS POSITIVE CONTROL · the owner's own withdrawal reads \"you\"", t?.voiceConsentRecord?.revokedBy === "you", t?.voiceConsentRecord)

      // TENANT: another tenant's LIVE row for the same voice id is not read (the status read is pinned to the session tenant).
      db.tables.agent_voice_consents.push({ id: "vc-ada-foreign", brokerage_id: T2, agent_id: AB, elevenlabs_voice_id: "clone-ada", consent_version: "v", wording_status: "approved", consented_by_user_id: UB, consented_at: CONSENTED_AT, source: "enrollment", revoked_at: null, revoked_by_user_id: null })
      ;({ t } = await twinFor())
      check("STATUS NEG · another TENANT's live row for the same voice id does not make this voice read as consented", t?.voiceConsent === "revoked", t)
      db.tables.agent_voice_consents.find((c) => c.id === "vc-ada-foreign")!.brokerage_id = T1
      ;({ t } = await twinFor())
      check("STATUS POSITIVE CONTROL · the same row in THIS tenant does read as live", t?.voiceConsent === "live", t)

      db = setup()
      const origFrom = (db as any).from.bind(db)
      ;(db as any).from = (tb: string) => tb === "agent_voice_consents" ? { select: () => ({ eq: () => ({ in: async () => ({ data: null, error: { message: "fixture: consent table unreadable" } }) }) }) } : origFrom(tb)
      ;({ t } = await twinFor())
      check("STATUS NEG · an UNREADABLE consent table shows \"unknown\" with no record — never \"consented\" (fail closed)", t?.voiceConsent === "unknown" && !t?.voiceConsentRecord, t)
    }
    const tw = code("app/actions/twin-studio.ts"), vcSrc = code("lib/did/voice-consent.ts")
    check("ONE READER · Twin Studio no longer reads agent_voice_consents itself; the status columns are read by name in lib/did/voice-consent.ts (positive control: that module does read the table)",
      !/\.from\(\s*["']agent_voice_consents["']/.test(tw) && /\.from\(\s*["']agent_voice_consents["']/.test(vcSrc) &&
      ["agent_id", "consented_by_user_id", "revoked_by_user_id", "source", "wording_status", "consented_at"].every((c) => new RegExp(`select\\([^)]*\\b${c}\\b`).test(vcSrc)) && !/select\(\s*["']\*["']\s*\)/.test(vcSrc))
    G.__G.write = null
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§H ROUND 2 — the live D-ID Agent's spoken reply: one ElevenLabs row per turn through our key")
  const llm = await load("app/api/did/custom-llm/route.ts")
  const turn = (contactId: string, text: string) => new Request("https://app.example.test/api/did/custom-llm", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer fixture-llm-key" }, body: JSON.stringify({ model: "x", messages: [{ role: "user", content: `[[CTX:contactId=${contactId}]] ${text}` }] }) })
  const drain = async (res: any) => { if (res instanceof Response && res.body) { await res.text().catch(() => "") } return res }
  // Re-pointed by lane 159F4 (R2C-02, wave 159): custom-llm honours a bare contact marker only beside the open, fresh PORTAL
  // live session the authenticated portal door (app/api/did/agents/session) mints for that contact, and takes the tenant from
  // that row. Each world below opens that row for both fixture contacts, as the door would; the metering rules are unchanged.
  const resetLive = (): MemClient => {
    const db = reset()
    db.tables.live_agent_sessions = db.tables.live_agent_sessions ?? []
    for (const c of [C_ADA, C_BEN]) db.tables.live_agent_sessions.push({ id: `live-${c}`, brokerage_id: T1, contact_id: c, surface: "portal", provider: "did", status: "active", last_seen_at: new Date().toISOString(), metadata: {} })
    return db
  }
  const liveRows = (db: MemClient) => db.tables.vendor_usage_tracking.filter((r) => r.vendor_name === "elevenlabs" && r.usage_type === "voice_tts_via_did" && r.request_metadata?.surface === "tenant")
  G.__G.reply = ["Happy to help. ", "The home on Elm is still available."]
  const replyText = G.__G.reply.join("")
  {
    const db = resetLive()
    db.tables.agent_avatar_assets.find((x) => x.id === "twin-ada")!.voice_id = "clone-ada"
    const a = await drive(async () => drain(await llm.POST(turn(C_ADA, "Is the Elm house available?"))))
    const rows = liveRows(db)
    check("LIVE POSITIVE · a clone (our key) turn → the model answered once and EXACTLY ONE elevenlabs/voice_tts_via_did row, units = the characters returned, derived_from the reply text, invoice_verified:false", a.r?.status === 200 && G.__G.llm === 1 && rows.length === 1 && Number(rows[0].units_used) === replyText.length && rows[0].request_metadata?.derived_from === "reply_text_returned_to_did" && rows[0].request_metadata?.invoice_verified === false, { status: a.r?.status, threw: a.threw, llm: G.__G.llm, rows: rows.map((r) => [r.units_used, r.request_metadata?.derived_from]) })
    settleAttempts(db)
    const b = await drive(async () => drain(await llm.POST(turn(C_ADA, "Is the Elm house available?"))))
    check("LIVE REPLAY · the same turn retried → no second row (one receipt per turn key)", b.r?.status === 200 && liveRows(db).length === 1, { status: b.r?.status, rows: liveRows(db).length })
    const c = await drive(async () => drain(await llm.POST(turn(C_ADA, "And what about the one on Oak?"))))
    check("LIVE CONTROL · a NEW turn books its own row (2 rows after two distinct turns)", c.r?.status === 200 && liveRows(db).length === 2, { rows: liveRows(db).length })
  }
  {
    const db = resetLive()
    db.tables.agent_avatar_assets.push({ id: "twin-ben", agent_id: A2, brokerage_id: T1, did_avatar_id: "avt-ben", status: "ready", voice_id: RACHEL, is_default: true })
    // OWNER RULING 28: Ben's face animates only with his on-camera consent on record (it was minted under it).
    ;(db.tables.agent_did_consents ??= []).push({ id: "dc-ben", agent_id: A2, did_consent_id: "SIMULATED", consent_text: "SIMULATED", status: "verified", verified_at: "2026-05-01T00:00:00.000Z", language: "en", source_url: null, revoked_at: null })
    const r = await drive(async () => drain(await llm.POST(turn(C_BEN, "Hello?"))))
    check("LIVE NEG · a premade (D-ID catalogue) voice turn books ZERO ElevenLabs rows — the model still answers", r.r?.status === 200 && G.__G.llm === 1 && db.tables.vendor_usage_tracking.filter((x) => x.vendor_name === "elevenlabs").length === 0, { status: r.r?.status, threw: r.threw, llm: G.__G.llm })
  }
  {
    const db = resetLive()
    db.tables.agent_avatar_assets.find((x) => x.id === "twin-ada")!.voice_id = "clone-ada"
    for (const c of db.tables.agent_voice_consents) if (c.elevenlabs_voice_id === "clone-ada") { c.revoked_at = new Date().toISOString(); c.revoked_by_user_id = U1 }
    const r = await drive(async () => drain(await llm.POST(turn(C_ADA, "Hello?"))))
    check("LIVE NEG · a WITHDRAWN voice consent silences the live agent on the next turn — refused before the model is asked, 0 rows", r.r?.status === 403 && G.__G.llm === 0 && liveRows(db).length === 0, { status: r.r?.status, llm: G.__G.llm })
  }
  {
    const db = resetLive()
    db.tables.agent_avatar_assets.find((x) => x.id === "twin-ada")!.voice_id = "clone-ada"
    db.tables.brokerages.find((b) => b.id === T1)!.plan_tier = "solo_agent"
    db.tables.vendor_usage_tracking.push({ id: "spent-1", brokerage_id: T1, vendor_name: "did", total_cost: 100000, request_metadata: {}, created_at: new Date().toISOString() })
    const r = await drive(async () => drain(await llm.POST(turn(C_ADA, "Hello?"))))
    check("LIVE NEG · over the vendor budget → refused BEFORE the model is asked (402), no row", r.r?.status === 402 && G.__G.llm === 0 && liveRows(db).length === 0, { status: r.r?.status, llm: G.__G.llm })
  }
  {
    const chooser2 = await load("lib/did/speech-route.ts")
    const P = chooser2.liveAgentSpeaksThroughOurKey
    check("LIVE PREDICATE · our key is handed to a live D-ID Agent for a clone and never for a premade voice or none", typeof P === "function" && P("clone-ada") === true && P(RACHEL) === false && P(null) === false)
    const agentsSrc = code("lib/did/agents.ts")
    const handsKeyByPredicate = (src: string) => (src.match(/withExternalKey:\s*liveAgentSpeaksThroughOurKey\(params\.elevenLabsVoiceId\)/g) ?? []).length === 2
    check("LIVE SOURCE · lib/did/agents.ts create AND update hand our key over under that predicate", handsKeyByPredicate(agentsSrc))
    check("POSITIVE CONTROL · the finder sees both calls in a planted body", handsKeyByPredicate(`a({ withExternalKey: liveAgentSpeaksThroughOurKey(params.elevenLabsVoiceId) }); b({ withExternalKey: liveAgentSpeaksThroughOurKey(params.elevenLabsVoiceId) })`) && !handsKeyByPredicate(`a({ method: "POST", body })`))
  }

  // ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§F source rules (comment-stripped)")
  {
    const r = code("app/api/did/generate-video/route.ts")
    const demandsBoth = (s: string) => /!\s*didApiKey\s*\|\|\s*!\s*elApiKey/.test(s)
    check("the route no longer demands an ElevenLabs key for every render", r.length > 0 && !demandsBoth(r))
    check("POSITIVE CONTROL · the finder sees the old both-keys demand", demandsBoth(`if (!didApiKey || !elApiKey) { return }`))
    const idx = code("lib/did/index.ts")
    const alwaysSends = (s: string) => /headers:\s*externalKeyHeader\(\)/.test(s)
    check("generateVideo no longer hands D-ID our ElevenLabs key on every submit", idx.length > 0 && !alwaysSends(idx))
    check("POSITIVE CONTROL · the finder sees an unconditional key header", alwaysSends(`headers: externalKeyHeader(),`))
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed ? "WAVE157_G_FAIL" : "WAVE157_G_PASS")
  console.log("BLIND SPOTS: external-key ElevenLabs characters (renders AND live-agent replies) are DERIVED from the text we sent / returned — D-ID's actual consumption and the invoices are not read (invoice_verified:false); D-ID plan inclusion of premium ElevenLabs voices is unverified (plan_terms:unverified); prices are PLATFORM_VENDOR_RATES estimates; the consent table (m1125) was applied to the live project on 2026-11-30 and read back by the integrator, but nothing here executes against it — the in-memory client stands in for it; the platform live agent's booking and the embed session door are read, not driven; one process, no concurrency.")
  if (failed) { console.log(`FAILED:\n  - ${fails.join("\n  - ")}`); process.exit(1) }
}
main().catch((e) => { console.error(e); process.exit(1) })
