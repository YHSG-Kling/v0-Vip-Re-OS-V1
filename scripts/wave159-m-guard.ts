#!/usr/bin/env tsx
/**
 * scripts/wave159-m-guard.ts — wave 159, lane 159M. SIMLI WORKING, RECEIPTS, PROVIDER BUDGET, A DEPARTED AGENT'S LIKENESS.
 * Acceptance cases 53 ("duplicate send reconciled") and 75 ("fully bounded provider/worker errors").
 *
 * Every scenario DRIVES the product on scripts/in-memory-supabase.ts, through the real entrypoints:
 *   lib/providers/simli/faces.ts ensureSimliFaceForAgent, lib/live-agent/face-render.ts simliFaceRenderAdapter + openSimliFailover,
 *   app/api/live-agent/simli-turn/route.ts POST, app/api/internal/voice-tts/route.ts POST, lib/did/speech-route.ts
 *   (chooseSpeechRoute, decideCloneEligibility), lib/agents/agent-deactivation.ts executeAgentDeactivation, lib/outcomes/
 *   reconciliation.ts, lib/listing-presentation/presell-policy.ts boxKitDeliveryClaim, lib/video/playable-video.ts
 *   resolvePlayableVideo and lib/remotion/render-decision.ts isStalledRender.
 * COUNTED stubs stand in for every provider: the connector gateway (every Simli call counted, typed answers labelled
 * SIMULATED), the paid-egress door (each call recorded with its idempotency key), global fetch (the twin-image download and the
 * same-origin brain relay — anything else throws), the voice door (its input recorded). No provider, database or network is
 * reached. Pure-function instants are fixed; the session heartbeat that resolveOpenSimliSession judges against Date.now() is
 * derived from THIS run's clock (never a hardcoded date).
 *
 * §A the Simli face — default model GSA_2.0 (whitelisted), a cached face is used only when Simli says it is BUILT, a failed or
 *    vanished face is replaced once under a key naming it, an unreadable status fails closed, a 403 is a named plan limit.
 * §B the fail-over door — provider order, configuration, refusal, a REQUIRED metering row, the session counted; the adapter
 *    mints a token only on a ready face. Both session doors call it from BOTH D-ID failure branches.
 * §C the turn relay — bounded per conversation and per tenant (429 + Retry-After), marks the reply as self-spoken; the voice door
 *    receives the session's tenant (the root cause: no tenant → every clone refused); the browser leg's bounded errors.
 * §D billing — D-ID's integrated voice books ONE D-ID operation and no ElevenLabs; the Simli leg skips the phantom D-ID booking;
 *    the live turn is metered on ai_tool_usage (manager ai_isa).
 * §E receipts — a queue row is not a send, a carrier label is not a delivery, a video request is not a playable video, a Stripe
 *    draft is not a paid invoice, outcome-unknown settled from evidence, a duplicate send reconciled (53), worker leases.
 * §F a departed agent's likeness — deactivation withdraws every live voice consent in THIS tenant, deletes and un-caches the Simli
 *    face, and turns every unwired provider deletion into a human task with a plain-English title.
 *
 * RED AT BASE: W159M_ROOT=<pre-wave tree> loads that tree's modules and sources.
 *
 * BLIND SPOTS are printed after the tally.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { createHash } from "node:crypto"
import { memSupabase, type MemClient } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159M_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
/** Comment-stripped source (CLAUDE.md §2 — a tombstone is not a call site). */
const code = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? stripComments(readFileSync(p, "utf8")) : "" }

// ═══ seams (installed BEFORE any product module loads) ════════════════════════════════════════════════════════════════
const G = globalThis as any
G.__M = {
  mem: null as MemClient | null,
  simli: [] as Array<{ method: string; path: string; query?: Record<string, unknown>; body?: unknown }>,
  simliAnswers: {} as Record<string, { ok: boolean; status: number; data?: unknown; error?: string }>,
  paid: [] as Array<Record<string, unknown>>,
  tts: [] as Array<Record<string, unknown>>,
  relay: [] as Array<{ url: string; body: any }>,
}
const SIM = "SIMULATED"
const OVERRIDE: Record<string, string> = {
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__M.mem }",
  // SIMULATED Simli: every call counted; the answer is looked up by "METHOD path" (else a 599 transport failure).
  "lib/agentic-os/connector-gateway.ts": `export async function callConnector(req){ const M = globalThis.__M
    if (req.connector !== 'simli') return { ok: false, status: 599, data: null, headers: {}, drift: null, error: 'SIMULATED: unmodelled connector ' + req.connector }
    const method = req.method ?? 'GET'
    M.simli.push({ method, path: req.path, query: req.query, body: req.bodyType === 'multipart' ? '[multipart]' : req.body })
    const a = M.simliAnswers[method + ' ' + req.path] ?? M.simliAnswers[method + ' *']
    if (!a) return { ok: false, status: 599, data: null, headers: {}, drift: null, error: 'SIMULATED transport failure' }
    return { ok: a.ok, status: a.status, data: a.data ?? null, headers: {}, drift: null, error: a.ok ? null : (a.error ?? 'SIMULATED provider refusal') } }`,
}
const REPLACE: Record<string, string> = {
  // The paid door, recorded (budget + receipt are 156S's proof; here only WHAT was asked to be bought matters).
  "lib/vendor-governance/paid-egress.ts": "export async function runPaidEgress(opts, call){ globalThis.__M.paid.push(opts); const r = await call(); return { ran: true, result: r } }",
  // The voice door, recorded — what the TTS route hands it is the claim under test.
  "lib/voice/elevenlabs-tts.ts": "export const FALLBACK_VOICE_ID = 'fallback-voice'; export async function synthesizeSpeechStream(i){ globalThis.__M.tts.push(i); return { success: true, response: new Response(new Uint8Array([1,2,3])) } }",
  "lib/video/video-identity.ts": "export async function resolveVideoIdentity(){ return { voiceId: 'clone-of-agent' } }",
  "lib/voice/voice-resolver.ts": "export async function resolveSelfVoice(){ return { voiceId: 'self-voice', source: 'agent_clone' } }",
  "lib/errors/collect-error.ts": "export async function collectError(){ return null }; export function collectErrorSync(){ return null }",
  "lib/vendor-governance/usage-logger.ts": "export async function logVendorUsage(){ return { ok: true } }",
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
// Global fetch: the twin image (our own bucket) and the same-origin brain relay are modelled; anything else is refused.
const IMAGE_URL = "https://bucket.example.test/twin.jpg"
const APP_URL = "https://app.example.test"
G.fetch = async (url: string, init?: any) => {
  const u = String(url)
  if (u === IMAGE_URL) return new Response(new Uint8Array([255, 216, 255, 224]), { status: 200, headers: { "content-type": "image/jpeg" } })
  if (u === `${APP_URL}/api/did/custom-llm`) {
    G.__M.relay.push({ url: u, body: JSON.parse(String(init?.body ?? "{}")) })
    const sse = `data: ${JSON.stringify({ choices: [{ delta: { content: "Happy to help" } }] })}\n\ndata: [DONE]\n\n`
    return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } })
  }
  throw new Error(`SIMULATED: no network in this proof (${u})`)
}
process.env.SIMLI_API_KEY = "SIMULATED-simli-key"
process.env.DID_CUSTOM_LLM_KEY = "SIMULATED-custom-llm-key"
process.env.NEXT_PUBLIC_APP_URL = APP_URL
delete process.env.SIMLI_FACE_MODEL
delete process.env.ELEVENLABS_API_KEY

const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`  (load ${p} failed: ${(e as Error).message.slice(0, 200)})`); return {} } }
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
const reset = () => { G.__M.simli = []; G.__M.simliAnswers = {}; G.__M.paid = []; G.__M.tts = []; G.__M.relay = [] }
const req = (url: string, body: unknown) => new Request(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) as any

// ═══ the world ════════════════════════════════════════════════════════════════════════════════════════════════════════
const T1 = "t-brokerage-one", T2 = "t-brokerage-two"
const AGENT = "agent-ada", AGENT_USER = "user-ada", TWIN = "twin-ada"
const FIXED_NOW = new Date("2026-06-01T12:00:00.000Z") // pure checks only — never the real clock
const RUN = Date.now()                                   // the session heartbeat must be fresh against THIS run's clock
function faceWorld(cachedFace: string | null): MemClient {
  return memSupabase({
    users: [{ id: "u-broker-m", brokerage_id: T1, user_type: "broker" }], /* TR2c: the broker holds an agents row (tasks.assigned_to_agent_id is NOT NULL) */
    agents: [{ id: AGENT, brokerage_id: T1, user_id: AGENT_USER, is_active: true }, { id: "a-broker-m", brokerage_id: T1, user_id: "u-broker-m", is_active: true }],
    agent_did_consents: [{ id: "consent-ada", agent_id: AGENT, brokerage_id: T1, status: "verified", did_consent_id: "dc-1", consent_text: "I agree", verified_at: "2026-01-01T00:00:00.000Z", language: "english", source_url: null }],
    agent_avatar_assets: [{ id: TWIN, agent_id: AGENT, brokerage_id: T1, is_default: true, simli_face_id: cachedFace, avatar_url: IMAGE_URL, thumbnail_url: null, source_url: null, source_type: "photo" }],
  })
}

async function main() {
  // ════ §A ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A the Simli face — model, readiness, replacement, plan limit (SIMULATED Simli)")
  const faces = await load("lib/providers/simli/faces.ts")
  const ensure = faces.ensureSimliFaceForAgent as ((a: string, s: MemClient) => Promise<any>) | undefined
  check("[load] ensureSimliFaceForAgent is exported", typeof ensure === "function")
  if (ensure) {
    // A1 — no cached face: created with the provider's default model.
    reset(); G.__M.mem = faceWorld(null)
    G.__M.simliAnswers["POST /faces/trinity"] = { ok: true, status: 200, data: { face_id: "face-new", message: SIM } }
    const a1 = await drive(() => ensure(AGENT, G.__M.mem))
    const post1 = G.__M.simli.find((c: any) => c.method === "POST" && c.path === "/faces/trinity")
    check("A1 POSITIVE a new face is requested with gsVersion GSA_2.0 (Simli's default; GSA_1.0 is refused for accounts created on or after 2026-10-26)",
      post1?.query?.gsVersion === "GSA_2.0", post1?.query)
    check("A1 the new face is reported as created and NOT ready (it is still generating)", a1.r?.ok === true && a1.r?.created === true && a1.r?.ready === false, a1)
    check("A1 the cached id is written onto the twin", G.__M.mem.tables.agent_avatar_assets[0].simli_face_id === "face-new")
    // A2 — the model is whitelisted.
    for (const [env, want] of [["GSA_1.0", "GSA_1.0"], ["GSA_9.9-unknown", "GSA_2.0"]] as const) {
      reset(); G.__M.mem = faceWorld(null); process.env.SIMLI_FACE_MODEL = env
      G.__M.simliAnswers["POST /faces/trinity"] = { ok: true, status: 200, data: { face_id: "face-m" } }
      await drive(() => ensure(AGENT, G.__M.mem))
      const q = G.__M.simli.find((c: any) => c.path === "/faces/trinity")?.query
      check(`A2 SIMLI_FACE_MODEL=${env} → gsVersion ${want} (an unrecognised value is never forwarded)`, q?.gsVersion === want, q)
    }
    delete process.env.SIMLI_FACE_MODEL
    // A3 — cached + completed → ready, nothing bought.
    reset(); G.__M.mem = faceWorld("face-old")
    G.__M.simliAnswers["GET /faces/trinity/generation_status"] = { ok: true, status: 200, data: { status: "completed", generations: [{ face_id: "face-old", status: "completed" }] } }
    const a3 = await drive(() => ensure(AGENT, G.__M.mem))
    check("A3 POSITIVE a cached face Simli reports completed is READY and nothing is bought", a3.r?.ready === true && a3.r?.created === false && !G.__M.simli.some((c: any) => c.method === "POST"), { r: a3.r, calls: G.__M.simli })
    // A4 — cached + pending → not ready, nothing bought.
    reset(); G.__M.mem = faceWorld("face-old")
    G.__M.simliAnswers["GET /faces/trinity/generation_status"] = { ok: true, status: 200, data: { status: "processing", generations: [{ face_id: "face-old", status: "pending" }] } }
    const a4 = await drive(() => ensure(AGENT, G.__M.mem))
    check("A4 NEGATIVE a cached face still generating is NOT ready (its own generations[] entry wins over the top-level status)", a4.r?.ok === true && a4.r?.ready === false && !G.__M.simli.some((c: any) => c.method === "POST"), a4.r)
    // A5 — cached + not_found + GET /face 404 → replaced once, key names the replaced face.
    reset(); G.__M.mem = faceWorld("face-gone")
    G.__M.simliAnswers["GET /faces/trinity/generation_status"] = { ok: true, status: 200, data: { status: "not_found", generations: [] } }
    G.__M.simliAnswers["GET /face/face-gone"] = { ok: false, status: 404, error: "SIMULATED no such face" }
    G.__M.simliAnswers["POST /faces/trinity"] = { ok: true, status: 200, data: { face_id: "face-replacement" } }
    const a5 = await drive(() => ensure(AGENT, G.__M.mem))
    const key5 = G.__M.paid.find((p: any) => p.usageType === "face_create")?.idempotencyKey
    check("A5 POSITIVE a vanished cached face is re-created once, under an idempotency key naming the face it replaces",
      a5.r?.created === true && a5.r?.faceId === "face-replacement" && String(key5).endsWith(":after:face-gone"), { r: a5.r, key5 })
    // A6 — unreadable readiness → fail closed (not ready, nothing bought). acceptance 75 NEGATIVE.
    reset(); G.__M.mem = faceWorld("face-old")
    const a6 = await drive(() => ensure(AGENT, G.__M.mem))
    check("A6 acceptance 75 NEGATIVE — a transport failure on the readiness read is NOT ready and buys nothing (fail closed to text chat)",
      a6.r?.ok === true && a6.r?.ready === false && !G.__M.simli.some((c: any) => c.method === "POST"), a6.r)
    // A7 — 403 on creation → named plan limit. acceptance 75 POSITIVE.
    reset(); G.__M.mem = faceWorld(null)
    G.__M.simliAnswers["POST /faces/trinity"] = { ok: false, status: 403, error: "SIMULATED out of avatars" }
    const a7 = await drive(() => ensure(AGENT, G.__M.mem))
    check("A7 acceptance 75 POSITIVE — Simli's 403 on face creation is a named PlanLimit refusal (bounded; the owner's plan, not a retry)",
      a7.r?.ok === false && a7.r?.kind === "PlanLimit" && /plan/i.test(a7.r?.error ?? ""), a7.r)
  }

  // ════ §B ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§B the fail-over door and the adapter")
  const fr = await load("lib/live-agent/face-render.ts")
  const openSimliFailover = fr.openSimliFailover as ((a: any, i: any, d: any) => Promise<any>) | undefined
  check("[load] openSimliFailover is exported", typeof openSimliFailover === "function")
  if (openSimliFailover) {
    const input = { providerOrder: ["did", "simli"], brokerageId: T1, agentId: AGENT, contactId: null, surface: "widget", twinId: TWIN, agentName: "Ada", didFailedAt: "client_key", feature: "embed_widget" }
    const mkAdapter = (o: { configured?: boolean; result?: any }) => {
      const calls: any[] = []
      return { calls, adapter: { isConfigured: () => o.configured !== false, estimateUsdPerMinute: () => 0, startSession: async (p: any) => { calls.push(p); return o.result ?? { ok: true, provider: "simli", payload: { sessionToken: "tok-1", faceId: "face-1" } } } } }
    }
    const mkDeps = (row: any) => {
      const rows: any[] = [], usage: any[] = []
      return { rows, usage, deps: { startLiveAgentSession: async (p: any) => { rows.push(p); return row }, logMediaUsage: async (p: any) => { usage.push(p) } } }
    }
    const b1a = mkAdapter({}), b1d = mkDeps({ ok: true, id: "live-1" })
    const b1 = await drive(() => openSimliFailover(b1a.adapter, { ...input, providerOrder: ["did"] }, b1d.deps))
    check("B1 NEGATIVE Simli not in the tenant's provider order → no session attempted", b1.r?.ok === false && b1.r?.reason === "not_in_provider_order" && b1a.calls.length === 0, b1.r)
    const b2a = mkAdapter({ configured: false }), b2d = mkDeps({ ok: true, id: "live-2" })
    const b2 = await drive(() => openSimliFailover(b2a.adapter, input, b2d.deps))
    check("B2 NEGATIVE Simli not configured → refused before any provider call", b2.r?.reason === "not_configured" && b2a.calls.length === 0, b2.r)
    const b3a = mkAdapter({ result: { ok: false, provider: "simli", error: "face not built" } }), b3d = mkDeps({ ok: true, id: "live-3" })
    const b3 = await drive(() => openSimliFailover(b3a.adapter, input, b3d.deps))
    check("B3 NEGATIVE the adapter's refusal opens NO metering row", b3.r?.reason === "refused" && b3d.rows.length === 0, b3.r)
    const b4a = mkAdapter({}), b4d = mkDeps({ ok: false, error: "SIMULATED insert refused" })
    const b4 = await drive(() => openSimliFailover(b4a.adapter, input, b4d.deps))
    check("B4 NEGATIVE no metering row → NO face handed out (a face with no live session id can never answer)", b4.r?.ok === false && b4.r?.reason === "metering_row_refused" && !b4.r?.sessionToken, b4.r)
    const b5a = mkAdapter({}), b5d = mkDeps({ ok: true, id: "live-5" })
    const b5 = await drive(() => openSimliFailover(b5a.adapter, input, b5d.deps))
    check("B5 POSITIVE the face, its token and the REQUIRED live session id come back together", b5.r?.ok === true && b5.r?.sessionToken === "tok-1" && b5.r?.liveSessionId === "live-5", b5.r)
    check("B5 the metering row is opened as provider simli for the session's tenant", b5d.rows[0]?.provider === "simli" && b5d.rows[0]?.brokerageId === T1, b5d.rows)
    check("B5 the session is COUNTED on live_avatar_sessions (the per-tenant hard cap the D-ID leg already books)",
      b5d.usage.length === 1 && b5d.usage[0]?.metric === "live_avatar_sessions" && b5d.usage[0]?.quantity === 1 && b5d.usage[0]?.sessionRef === "live-5", b5d.usage)
  }
  const adapter = fr.simliFaceRenderAdapter
  if (adapter && ensure) {
    reset(); G.__M.mem = faceWorld("face-old")
    G.__M.simliAnswers["GET /faces/trinity/generation_status"] = { ok: true, status: 200, data: { status: "pending" } }
    const b6 = await drive(() => adapter.startSession({ agentId: AGENT, twinId: TWIN, agentName: "Ada" }))
    check("B6 NEGATIVE the adapter mints NO token on a face that is not built (it would only give the browser a startup_error)",
      b6.r?.ok === false && !G.__M.simli.some((c: any) => c.path === "/compose/token"), { r: b6.r, calls: G.__M.simli.map((c: any) => c.path) })
    reset(); G.__M.mem = faceWorld("face-old")
    G.__M.simliAnswers["GET /faces/trinity/generation_status"] = { ok: true, status: 200, data: { status: "completed" } }
    G.__M.simliAnswers["POST /compose/token"] = { ok: true, status: 200, data: { session_token: "SIMULATED-token" } }
    const b7 = await drive(() => adapter.startSession({ agentId: AGENT, twinId: TWIN, agentName: "Ada" }))
    const tokenCall = G.__M.simli.find((c: any) => c.path === "/compose/token")
    check("B7 POSITIVE on a ready face the adapter mints exactly one token for that face", b7.r?.ok === true && b7.r?.payload?.sessionToken === "SIMULATED-token" && tokenCall?.body?.faceId === "face-old", { r: b7.r, tokenCall })
  }
  for (const door of ["app/api/did/agents/session/route.ts", "app/api/embed/session/route.ts"]) {
    const src = code(door)
    const keyFail = src.indexOf("issueClientKey({")
    const afterKey = keyFail >= 0 ? src.slice(keyFail) : ""
    const ensureBranch = src.slice(src.indexOf("if (!ensured.ok)"), keyFail >= 0 ? keyFail : undefined)
    check(`B8 ${door}: the fail-over door runs on the ensure-agent failure branch before its 502`,
      /trySimli\(/.test(ensureBranch) && ensureBranch.indexOf("trySimli(") < ensureBranch.indexOf("status: 502"))
    check(`B8 ${door}: …AND on the client-key failure branch (where a returning agent's D-ID outage lands)`,
      /trySimli\(/.test(afterKey) && afterKey.indexOf("trySimli(") < afterKey.indexOf("status: 502"))
    check(`B8 ${door}: the closure goes through openSimliFailover (one door, not a per-route copy)`, /openSimliFailover\(simliFaceRenderAdapter/.test(src))
  }
  check("B8 [control] a door specimen whose key-failure branch returns 502 with no fail-over is recognised (this check can fail)",
    !/trySimli\(/.test(`issueClientKey({ x }); if (!keyResult.ok) return NextResponse.json({ error }, { status: 502 })`))
  check("B9 the embed door ends the metering row when its required embed_sessions row is refused (no orphan live minute)",
    /endLiveAgentSession\(simliResult\.liveSessionId, 0/.test(code("app/api/embed/session/route.ts")))

  // ════ §C ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§C the turn relay (bounded, self-spoken) and the voice leg (the session's tenant)")
  const turn = await load("app/api/live-agent/simli-turn/route.ts")
  const T = turn.POST as ((r: any) => Promise<Response>) | undefined
  check("[load] the Simli turn route exports POST", typeof T === "function")
  const fresh = new Date(RUN).toISOString()
  const sessions: any[] = []
  for (let i = 0; i < 22; i++) sessions.push({ id: `live-t1-${i}`, brokerage_id: T1, agent_id: AGENT, contact_id: `contact-${i}`, provider: "simli", status: "active", last_seen_at: fresh })
  sessions.push({ id: "live-t2-0", brokerage_id: T2, agent_id: "agent-t2", contact_id: "contact-t2", provider: "simli", status: "active", last_seen_at: fresh })
  sessions.push({ id: "live-stale", brokerage_id: T1, agent_id: AGENT, contact_id: "contact-s", provider: "simli", status: "active", last_seen_at: "2000-01-01T00:00:00.000Z" })
  if (T) {
    reset(); G.__M.mem = memSupabase({ live_agent_sessions: sessions, agents: [{ id: AGENT, user_id: AGENT_USER, brokerage_id: T1 }] })
    const say = (id: string) => drive(() => T(req(`${APP_URL}/api/live-agent/simli-turn`, { liveSessionId: id, text: "Is the house still available?" })))
    const c1 = await say("live-t1-0")
    const c1Body = c1.r ? await c1.r.json().catch(() => null) : null
    check("C1 POSITIVE a turn on an open session relays to the one brain and returns its reply", c1.r?.status === 200 && c1Body?.reply === "Happy to help", { status: c1.r?.status, c1Body, threw: c1.threw })
    check("C1 the relay marks the reply as spoken by our own voice door (speech_leg self_tts) — so custom-llm never books a D-ID speech that never happens",
      G.__M.relay[0]?.body?.speech_leg === "self_tts", G.__M.relay[0]?.body)
    const statuses: number[] = []
    for (let i = 0; i < 12; i++) statuses.push((await say("live-t1-1")).r?.status ?? -1)
    const over = await say("live-t1-1")
    check("C2 acceptance 75 POSITIVE — one conversation is bounded: 12 turns a minute pass, the 13th is 429 with Retry-After",
      statuses.every((s) => s === 200) && over.r?.status === 429 && Number(over.r?.headers?.get("Retry-After")) >= 1, { statuses, over: over.r?.status })
    const overBody = over.r ? await over.r.json().catch(() => null) : null
    check("C2 the 429 speaks plain English (no code, no id)", typeof overBody?.error === "string" && !/_|\bid\b/.test(overBody.error), overBody)
    // The tenant ceiling: 240 a minute across its open faces. 1 (C1) + 12 (C2) already counted; fill with 12 per session.
    let tenantTurns = 13
    for (let s = 2; s < 21 && tenantTurns < 240; s++) for (let i = 0; i < 12 && tenantTurns < 240; i++) { await say(`live-t1-${s}`); tenantTurns++ }
    const tenantOver = await say("live-t1-21")
    check("C3 acceptance 75 POSITIVE — one tenant is bounded across all its live faces: the 241st turn in a minute is 429 even on a fresh conversation",
      tenantTurns === 240 && tenantOver.r?.status === 429, { tenantTurns, status: tenantOver.r?.status })
    const otherTenant = await say("live-t2-0")
    check("C3 NEGATIVE control — another tenant is not throttled by this tenant's traffic", otherTenant.r?.status === 200, otherTenant.r?.status)
    const stale = await say("live-stale")
    check("C4 NEGATIVE a stale session is refused 409 (session gone), not rate-limited and not relayed", stale.r?.status === 409, stale.r?.status)
  }
  const tts = await load("app/api/internal/voice-tts/route.ts")
  const V = tts.POST as ((r: any) => Promise<Response>) | undefined
  check("[load] the voice route exports POST", typeof V === "function")
  if (V) {
    // Re-pointed by lane 159F4 (R2C-04, wave 159): the voice leg now speaks only the reply simli-turn issued for the session's
    // current turn (lib/did/live-session-metering.ts claimSimliSpeechTurn), so the positive case carries that issued turn — the
    // rule asserted here (the SESSION's tenant reaches the voice door) is unchanged. Free text is test:wave159-f4's V3.
    const turnSessions = sessions.map((s) => s.id === "live-t1-0"
      ? { ...s, metadata: { speech_turn_id: "turn-c5", speech_turn_sha256: createHash("sha256").update("Happy to help", "utf8").digest("hex"), speech_turn_issued_at: new Date(RUN).toISOString(), speech_turn_spoken_at: null } }
      : s)
    reset(); G.__M.mem = memSupabase({ live_agent_sessions: turnSessions, agents: [{ id: AGENT, user_id: AGENT_USER, brokerage_id: T1 }] })
    const v1 = await drive(() => V(req(`${APP_URL}/api/internal/voice-tts`, { text: "Happy to help", format: "pcm_16000", liveSessionId: "live-t1-0", speechTurnId: "turn-c5" })))
    check("C5 POSITIVE the Simli voice leg hands the voice door the SESSION's tenant (the root cause: with none, the clone gate refused every agent's clone and every turn was a 502)",
      v1.r?.status === 200 && G.__M.tts[0]?.brokerageId === T1 && G.__M.tts[0]?.voiceUse === "live_avatar_agent", { status: v1.r?.status, tts: G.__M.tts[0], threw: v1.threw })
    reset()
    const v2 = await drive(() => V(req(`${APP_URL}/api/internal/voice-tts`, { text: "Hi", format: "pcm_16000", liveSessionId: "live-nope" })))
    check("C5 NEGATIVE an unknown session is 404 and the voice door is never reached", v2.r?.status === 404 && G.__M.tts.length === 0, v2.r?.status)
  }
  const sr = await load("lib/did/speech-route.ts")
  if (typeof sr.decideCloneEligibility === "function") {
    const clone = { kind: "clone", voiceId: "clone-of-agent", ownerTenantIds: [T1], ownerUserIds: [AGENT_USER], licensed: true, licenceEvidence: "x", resolvedFrom: "named", consent: "live", consentFacts: null }
    const noTenant = sr.decideCloneEligibility(clone, { tenantId: null, use: "live_avatar_agent", now: FIXED_NOW })
    const withTenant = sr.decideCloneEligibility(clone, { tenantId: T1, use: "live_avatar_agent", now: FIXED_NOW })
    check("C6 the mechanism, shown on the ONE rule: no tenant → voice_not_yours; the session's tenant → eligible", noTenant?.code === "voice_not_yours" && withTenant === null, { noTenant, withTenant })
  }
  {
    const s = code("app/components/features/ai-avatar-chat/SimliFaceSession.tsx")
    check("C7 acceptance 75 — the browser leg ends the face on a refusal that cannot change (403/404/409/503) and after a bounded run of failures",
      /TERMINAL_TURN_STATUSES[^\n]*new Set\(\[403, 404, 409, 503\]\)/.test(s) && /consecutiveFailuresRef\.current >= MAX_CONSECUTIVE_TURN_FAILURES/.test(s))
    check("C7 a 429 asks the visitor to slow down and is not counted as a failure", /turnRes\.status === 429/.test(s))
    check("C8 the usage clock starts at the face's first frame (Simli's start event), not at mount — a face that never started reports nothing",
      /useRef<number \| null>\(null\)/.test(s) && /start: \(\) => \{\s*if \(startedAtRef\.current === null\) startedAtRef\.current = Date\.now\(\)/.test(s) && /if \(startedAtRef\.current === null\) return/.test(s))
    check("C9 no live session id → straight to text chat (a face that could never answer is not shown)", /if \(!liveSessionId\) \{\s*fail\(/.test(s))
    check("C10 the existing pins hold: 6000-byte PCM chunks, pcm_16000, liveSessionId to voice-tts, the deep simli-client import",
      /PCM_CHUNK_BYTES = 6000/.test(s) && /format:\s*"pcm_16000"/.test(s) && /voice-tts["'][\s\S]{0,200}?body:\s*JSON\.stringify\(\{[^}]*liveSessionId/.test(s) && /await import\("simli-client\/dist\/client"\)/.test(s))
  }

  // ════ §D ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§D billing — one charge per thing that happened")
  if (typeof sr.chooseSpeechRoute === "function") {
    const integrated = sr.chooseSpeechRoute({ voice: { kind: "stock", voiceId: "21m00Tcm4TlvDq8ikWAM", catalog: "elevenlabs_premade" }, tenantId: T1, elevenLabsKeyConfigured: true, didConfigured: true, now: FIXED_NOW })
    check("D1 POSITIVE a D-ID video in D-ID's own voice books exactly ONE operation (D-ID) and calls ElevenLabs never — the unused TTS path is not charged",
      integrated.ok === true && integrated.billedOperations?.length === 1 && integrated.billedOperations[0]?.vendor === "did" && integrated.callsElevenLabsDirectly === false, integrated)
    const clone = { kind: "clone", voiceId: "clone-of-agent", ownerTenantIds: [T1], ownerUserIds: [AGENT_USER], licensed: true, licenceEvidence: "x", resolvedFrom: "named", consent: "live", consentFacts: null }
    const external = sr.chooseSpeechRoute({ voice: clone, tenantId: T1, speakerUserId: AGENT_USER, elevenLabsKeyConfigured: true, didConfigured: true, now: FIXED_NOW })
    check("D1 [control] a cloned voice through D-ID books D-ID AND ElevenLabs — the check tells the two apart", external.ok === true && external.billedOperations?.length === 2, external)
  }
  {
    const llm = blankStrings(code("app/api/did/custom-llm/route.ts"))
    const raw = code("app/api/did/custom-llm/route.ts")
    check("D2 the Simli leg's reply is never booked as D-ID speech: the D-ID booking branch requires speech_leg !== self_tts",
      /const speaksThroughDid = body\.speech_leg !== "self_tts"/.test(raw) && /if \(speech\.speaksThroughOurKey && speaksThroughDid\)/.test(llm))
    check("D2 [control] the unguarded pre-wave shape is recognised as unguarded (this check can fail)",
      !/&& speaksThroughDid\)/.test("if (speech.speaksThroughOurKey) {"))
    check("D3 the live turn is metered on ai_tool_usage under the AI ISA manager (streamTextRouted, manager ai_isa — CLAUDE.md §5)",
      /streamTextRouted\(\{/.test(raw) && /manager: "ai_isa"/.test(raw))
  }

  // ════ §E ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§E receipts — a request is not a result")
  const rec = await load("lib/outcomes/reconciliation.ts")
  if (typeof rec.reconcile === "function") {
    const claim = { channel: "sms", providerRef: "SM1", claimedStatus: "sent", claimedAt: FIXED_NOW.toISOString() }
    const queued = rec.reconcile(claim, null)
    const handed = rec.reconcile(claim, { status: "sent", at: FIXED_NOW.toISOString() })
    const delivered = rec.reconcile(claim, { status: "delivered", at: FIXED_NOW.toISOString() })
    check("E1 NEGATIVE a queue row / a carrier hand-off is not a send: no callback → pending, Twilio 'sent' → NOT confirmed", queued.verdict === "pending" && handed.verdict !== "confirmed", { queued: queued.verdict, handed: handed.verdict })
    check("E1 POSITIVE only the provider's 'delivered' confirms", delivered.verdict === "confirmed", delivered.verdict)
  }
  const presell = await load("lib/listing-presentation/presell-policy.ts")
  if (typeof presell.boxKitDeliveryClaim === "function") {
    const labelled = presell.boxKitDeliveryClaim({ orderId: "ord-1", carrierReceipt: "LBL-1", deliveryScanAt: null })
    const scanned = presell.boxKitDeliveryClaim({ orderId: "ord-1", carrierReceipt: "LBL-1", deliveryScanAt: FIXED_NOW.toISOString() })
    check("E2 NEGATIVE a carrier label is not a delivery (shipped, delivery not confirmed)", labelled.state === "shipped", labelled)
    check("E2 POSITIVE only the carrier's delivery scan says delivered", scanned.state === "delivered", scanned)
  }
  const pv = await load("lib/video/playable-video.ts")
  if (typeof pv.resolvePlayableVideo === "function") {
    const mem = memSupabase({ ai_video_projects: [
      { id: "vp-req", status: "generating", video_url: null, thumbnail_url: null, compliance_status: "passed", provider_metadata: { provider: "did" }, completed_at: null },
      { id: "vp-done", status: "completed", video_url: "https://bucket.example.test/v.mp4", thumbnail_url: null, compliance_status: "passed", provider_metadata: { provider: "did" }, completed_at: "2026-05-01T00:00:00.000Z" },
    ], remotion_composition_renders: [] })
    const reqd = await drive(() => pv.resolvePlayableVideo({ videoProjectId: "vp-req" }, mem))
    const done = await drive(() => pv.resolvePlayableVideo({ videoProjectId: "vp-done" }, mem))
    check("E3 NEGATIVE a video request (submitted, generating) is not a playable video", reqd.r?.state === "in_progress", reqd)
    check("E3 POSITIVE a finished project with a hosted URL is playable", done.r?.state === "ready" && done.r?.videoUrl === "https://bucket.example.test/v.mp4", done)
  }
  {
    const hook = code("app/api/billing/webhook/route.ts")
    const paidAt = [...hook.matchAll(/status: "paid"/g)].map((m) => m.index ?? -1)
    const caseAt = (needle: string) => hook.indexOf(needle)
    const inPaidCase = (i: number) => {
      const c = hook.lastIndexOf("case \"", i)
      return c >= 0 && hook.startsWith("case \"invoice.paid\"", c)
    }
    check("E4 a Stripe draft is not a paid invoice: the billing webhook writes status paid ONLY inside case \"invoice.paid\"", paidAt.length >= 1 && paidAt.every(inPaidCase) && caseAt("case \"invoice.paid\"") >= 0, paidAt)
    const spec = `switch (t) { case "invoice.created": { upsert({ status: "paid" }) } }`
    const specAt = spec.indexOf("status: \"paid\"")
    check("E4 [control] a specimen writing paid under invoice.created is caught (this check can fail)", !spec.startsWith("case \"invoice.paid\"", spec.lastIndexOf("case \"", specAt)))
  }
  if (typeof rec.settleUnknownAction === "function" && typeof rec.decideSendRecovery === "function") {
    const startedAt = FIXED_NOW.toISOString()
    const claims = [{ id: "cl-1", channel: "sms", provider_ref: "SM-dup", contact_id: "c-1", lead_id: null, claimed_at: startedAt, verdict: "confirmed" }]
    const settled = rec.settleUnknownAction({ id: "led-1", channel: "sms", subject_type: "contact", subject_id: "c-1", provider_ref: "SM-dup", created_at: startedAt, detail: null }, claims, new Date(FIXED_NOW.getTime() + 60_000))
    check("E5 acceptance 53 POSITIVE — duplicate send reconciled: an outcome-unknown send the provider already took settles as executed from its evidence (no second send)",
      settled?.status === "executed" && settled?.outcome === "reconciled_confirmed" && settled?.providerRef === "SM-dup", settled)
    const cap = rec.SEND_RECOVERY_CAPABILITIES?.twilio_sms
    const accepted = rec.decideSendRecovery({ capability: cap, probe: { kind: "accepted", providerRef: "SM-dup" }, relevance: { cancel: null, unreadable: null }, attempts: 0, ageHours: 1, hasReplay: true })
    check("E5 acceptance 53 POSITIVE — when the provider says it accepted, recovery records it and NEVER re-sends", accepted.action === "settle_accepted", accepted)
    const social = rec.SEND_RECOVERY_CAPABILITIES?.social
    const unprovable = rec.decideSendRecovery({ capability: social, probe: { kind: "indeterminate", why: "no query" }, relevance: { cancel: null, unreadable: null }, attempts: 0, ageHours: 1, hasReplay: true })
    check("E5 acceptance 53 NEGATIVE — when nobody can prove whether it landed, there is NO automatic second send (a visible exception)", unprovable.action === "exception", unprovable)
    const young = rec.settleUnknownAction({ id: "led-2", channel: "sms", subject_type: "contact", subject_id: "c-9", provider_ref: null, created_at: startedAt, detail: null }, [], new Date(FIXED_NOW.getTime() + 60_000))
    check("E6 outcome-unknown with no evidence yet stays unknown (neither failed nor delivered)", young === null, young)
    const unavailable = rec.decideSendRecovery({ capability: cap, probe: { kind: "unavailable", why: "SIMULATED 503" }, relevance: { cancel: null, unreadable: null }, attempts: rec.MAX_RECOVERY_ATTEMPTS, ageHours: 1, hasReplay: true })
    check("E7 acceptance 75 POSITIVE — worker errors are bounded: a provider that cannot be asked becomes an exception after the attempt ceiling", unavailable.action === "exception", unavailable)
    const early = rec.decideSendRecovery({ capability: cap, probe: { kind: "unavailable", why: "SIMULATED 503" }, relevance: { cancel: null, unreadable: null }, attempts: 0, ageHours: 1, hasReplay: true })
    check("E7 [control] the same unanswerable probe BELOW the ceiling backs off (the ceiling, not the probe, makes it an exception)",
      typeof rec.MAX_RECOVERY_ATTEMPTS === "number" && rec.MAX_RECOVERY_ATTEMPTS > 0 && early.action === "backoff", { early, ceiling: rec.MAX_RECOVERY_ATTEMPTS })
  }
  const rd = await load("lib/remotion/render-decision.ts")
  if (typeof rd.isStalledRender === "function") {
    const live = rd.isStalledRender({ claimed_at: new Date(FIXED_NOW.getTime() - 5_000).toISOString() }, FIXED_NOW)
    const dead = rd.isStalledRender({ claimed_at: new Date(FIXED_NOW.getTime() - 24 * 3_600_000).toISOString() }, FIXED_NOW)
    check("E8 worker lease: a render claimed seconds ago is alive; one claimed a day ago is a dead claim to recover", live === false && dead === true, { live, dead })
  }

  // ════ §F ═══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§F a departed agent's likeness leaves with them")
  const dea = await load("lib/agents/agent-deactivation.ts")
  if (typeof dea.executeAgentDeactivation === "function") {
    const world = () => memSupabase({
      users: [{ id: "u-broker-f", brokerage_id: T1, user_type: "broker" }], // TR2c: holds the deletion tasks (tasks.assigned_to_agent_id is NOT NULL)
      agents: [{ id: AGENT, brokerage_id: T1, user_id: AGENT_USER, is_active: true }, { id: "a-broker-f", brokerage_id: T1, user_id: "u-broker-f", is_active: true }],
      contacts: [], leads: [], transactions: [],
      agent_voice_consents: [
        { id: "vc-1", brokerage_id: T1, agent_id: AGENT, voice_owner_user_id: AGENT_USER, elevenlabs_voice_id: "clone-of-agent", revoked_at: null },
        { id: "vc-other-tenant", brokerage_id: T2, agent_id: AGENT, voice_owner_user_id: AGENT_USER, elevenlabs_voice_id: "clone-in-t2", revoked_at: null },
      ],
      narration_cache: [{ id: "nc-1", brokerage_id: T1, voice_id: "clone-of-agent" }],
      agent_avatar_assets: [{ id: TWIN, brokerage_id: T1, agent_id: AGENT, simli_face_id: "face-ada", did_avatar_id: "avt_ada", did_agent_id: "agt_ada", is_default: true }],
      tasks: [],
    })
    const deleted: string[] = [], faceDeleted: string[] = []
    const seams = {
      deleteProviderVoice: async (id: string) => { deleted.push(id); return { httpStatus: 200, body: { status: "ok", simulated: SIM } } },
      deleteSimliFace: async (id: string) => { faceDeleted.push(id); return { httpStatus: 204, body: null } },
    }
    // Wave 159 (159V): the kernel asks for the likeness-revocation CAPABILITY (law 3) and the caller binds it — here, as
    // the server action does, the REAL door (lib/did/voice-consent.ts revokeAgentLikenessEverywhere) with the seams bound.
    const vcm = await load("lib/did/voice-consent.ts")
    const door = (bound: Record<string, unknown>) => (svc: unknown, a: Record<string, unknown>) => vcm.revokeAgentLikenessEverywhere(svc, { ...a, ...bound })
    const m1 = world()
    const f1 = await drive(() => dea.executeAgentDeactivation(m1, { brokerageId: T1, agentId: AGENT, userId: AGENT_USER, successorAgentId: null, agentBookDisposition: "archive", actorUserId: "user-broker", revokeLikeness: door(seams) }))
    const vc = (id: string) => m1.tables.agent_voice_consents.find((r: any) => r.id === id)
    check("F1 POSITIVE deactivation withdraws the agent's live cloned-voice consent in THIS tenant", f1.r?.agentDeactivated === true && !!vc("vc-1")?.revoked_at, { r: f1.r?.likenessRevocation ?? f1.r, threw: f1.threw })
    check("F1 NEGATIVE control — the same agent's consent in ANOTHER tenant is untouched", vc("vc-other-tenant")?.revoked_at === null)
    check("F2 the provider voice is deleted through the wired seam (SIMULATED 200) and the cached narration purged",
      deleted.length === 1 && deleted[0] === "clone-of-agent" && (m1.tables.narration_cache ?? []).length === 0, { deleted, cache: m1.tables.narration_cache })
    check("F3 the Simli face is deleted at Simli (SIMULATED 204) and its cached id cleared off the twin (counted, one row)",
      faceDeleted[0] === "face-ada" && m1.tables.agent_avatar_assets[0].simli_face_id === null && f1.r?.likenessRevocation?.simliFaces?.[0]?.cacheCleared === true, f1.r?.likenessRevocation?.simliFaces)
    const didTask = (m1.tables.tasks ?? []).find((t: any) => /D-ID/.test(String(t.title)))
    check("F4 the D-ID twin (no verified deletion call) becomes a REAL human task — plain-English title, the provider ids only in the description",
      !!didTask && !/avt_|agt_/.test(String(didTask.title)) && /avt_ada/.test(String(didTask.description)) && /agt_ada/.test(String(didTask.description)), didTask)
    const m2 = world()
    const f2 = await drive(() => dea.executeAgentDeactivation(m2, { brokerageId: T1, agentId: AGENT, userId: AGENT_USER, successorAgentId: null, agentBookDisposition: "archive", actorUserId: "user-broker", revokeLikeness: door({}) }))
    const simliTask = (m2.tables.tasks ?? []).find((t: any) => /Simli/.test(String(t.title)))
    check("F5 with NO provider deletion wired the consent is still withdrawn and each provider deletion is a human task — never a claimed deletion",
      !!m2.tables.agent_voice_consents.find((r: any) => r.id === "vc-1")?.revoked_at && !!simliTask && f2.r?.likenessRevocation?.simliFaces?.[0]?.provider?.attempted === false, { tasks: m2.tables.tasks?.map((t: any) => t.title), threw: f2.threw })
    const m3 = world()
    const f3 = await drive(() => dea.executeAgentDeactivation(m3, { brokerageId: T1, agentId: AGENT, userId: AGENT_USER, successorAgentId: null, agentBookDisposition: "archive", actorUserId: null, revokeLikeness: door(seams) }))
    check("F6 NEGATIVE no acting user → nothing is withdrawn unsigned, and the result says so",
      f3.r?.agentDeactivated === true && m3.tables.agent_voice_consents.find((r: any) => r.id === "vc-1")?.revoked_at === null && typeof f3.r?.likenessNotRevoked === "string", f3.r)
    // Wave 159 (159V): a path handed no door withdraws nothing here — and SAYS so, never a silent pass (positive control: F1).
    const m4 = world()
    const f4 = await drive(() => dea.executeAgentDeactivation(m4, { brokerageId: T1, agentId: AGENT, userId: AGENT_USER, successorAgentId: null, agentBookDisposition: "archive", actorUserId: "user-broker" }))
    check("F6b NEGATIVE no likeness door handed in → the agent is deactivated, nothing is withdrawn, and the result says so",
      f4.r?.agentDeactivated === true && m4.tables.agent_voice_consents.find((r: any) => r.id === "vc-1")?.revoked_at === null && f4.r?.likenessRevocation === null && /not given the likeness withdrawal/.test(String(f4.r?.likenessNotRevoked)), f4.r)
  }
  {
    const act = code("app/actions/agent-deactivation.ts")
    // Wave 159 (159V): the action binds the door (revokeAgentLikenessEverywhere + the deleters) and hands it to BOTH paths.
    check("F7 the server action wires the provider deletion calls into BOTH deactivating paths (deactivate, permanent books move)",
      (act.match(/revokeLikeness: /g) ?? []).length >= 2 && /elevenLabsVoiceDeleter\(\)/.test(act) && /deleteSimliFace/.test(act)
      && /revokeAgentLikenessEverywhere\(svc, \{ \.\.\.a, \.\.\.seams \}\)/.test(act))
    // Law 3: the agent modules name the capability, never the vendor. Stripped source; a planted import is the positive control.
    const VENDOR_PATH = /(?:from\s+|import\s*\(\s*)["']@\/lib\/(?:did|elevenlabs|providers)\//
    check("F9 law 3: lib/agents/agent-deactivation.ts and agent-books.ts import no vendor path (the door is handed in)",
      !VENDOR_PATH.test(code("lib/agents/agent-deactivation.ts")) && !VENDOR_PATH.test(code("lib/agents/agent-books.ts"))
      && VENDOR_PATH.test(`import type { X } from "@/lib/did/voice-consent"`) && !VENDOR_PATH.test(stripComments(`// was: import("@/lib/did/voice-consent")`)))
    const el = await load("lib/providers/elevenlabs/client.ts")
    check("F8 with no platform ElevenLabs key there is no deleter (the revocation then writes a human task) — and a key yields one (never called here)",
      typeof el.elevenLabsVoiceDeleter === "function" && el.elevenLabsVoiceDeleter(undefined) === null && typeof el.elevenLabsVoiceDeleter("SIMULATED-key") === "function")
  }

  // ════ tally ════════════════════════════════════════════════════════════════════════════════════════════════════════
  console.log(`\n${"═".repeat(100)}`)
  if (fails.length) { console.log("FAILURES:"); for (const f of fails) console.log(`  · ${f}`) }
  console.log(`${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_M_PASS" : "WAVE159_M_FAIL")
  console.log(`BLIND SPOTS:
  · No Simli, ElevenLabs, D-ID or Stripe endpoint is called: every provider answer is a typed SIMULATED stub, so a provider that
    changes its response shape is not caught here (the gateway's drift reporting is the live net).
  · The two session doors are judged by SOURCE (comment-stripped) for the fail-over call order — driving them needs the D-ID
    agent, key and cap stack; openSimliFailover, the door they both call, is driven.
  · The rate limit is per server instance (lib/security/public-rate-limit.ts): the proof drives one instance; the real ceiling is
    the limit times the warm instances.
  · The browser leg (SimliFaceSession.tsx) is judged by source: no DOM, no simli-client, no LiveKit.
  · The voice door is stubbed in §C (its own gate is 158G's proof); C6 shows the refusal mechanism on the pure rule.
  · custom-llm is judged by source for the speech_leg skip; its consent gate and streaming are not driven here.
  · Remotion renders are not metered or license-counted in code — see the report (owner/finance item), nothing here proves them.
  · Concurrency (two deactivations at once, a face rebuilt mid-revocation) is not modelled beyond the pinned UPDATE.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.log(`guard crashed: ${(e as Error)?.stack ?? e}`); console.log(`${passed} passed, ${failed + 1} failed`); console.log("WAVE159_M_FAIL"); process.exit(1) })
