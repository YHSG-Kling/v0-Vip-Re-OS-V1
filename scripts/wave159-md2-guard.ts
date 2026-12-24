#!/usr/bin/env tsx
/**
 * scripts/wave159-md2-guard.ts — WAVE 159 · Dec 23 round B · LANE MD2: a person's face and voice are used only under their
 * grant, and a withdrawal ends EVERY use — the render door, the 9:16 child, a finished avatar clip, the render cancel, the live
 * session doors (portal, website, Simli backup), the teardown and its retry — and the AI presenter is disclosed IN THE FRAME.
 *
 * DRIVES THE REAL exported functions and doors over scripts/in-memory-supabase.ts (evidence tier: code-simulated):
 *   §A lib/video/reel-voiceover.ts stagedLikenessRefusal (the render door's face rule) + the route's door order (read from source)
 *   §B lib/listing-presentation/section-render.ts queueVerticalChapterVersion (the 9:16 child)
 *   §C lib/video/avatar-render-orchestrator.ts enqueueAvatarCompositionForProject (a finished D-ID clip → its render)
 *   §D lib/remotion/registry.ts cancelQueuedRendersForLikeness (the producer keys, both directions, failed rows)
 *   §E lib/did/live-session-metering.ts terminateLiveAgentSession under a concurrent close (counted)
 *   §F lib/did/live-session-metering.ts tearDownLikenessSessions (the twin's other face, the fallback voice and face)
 *   §G lib/did/voice-consent.ts revokeClonedVoiceEverywhere / revokeTwinLikenessEverywhere, retried after a failed teardown
 *   §H lib/providers/simli/faces.ts ensureSimliFaceForAgent(twinId) + lib/live-agent/face-render.ts openSimliFailover(confirm)
 *   §I POST /api/did/agents/session (driven) and app/api/embed/session/route.ts (read from source): re-asked after the row
 *   §J the four explainer compositions mount the burned-in line (composed + read) and the director carries the presenter
 *   §K the social version (action + studio UI) and the session-ended reader in the three players
 *   §L MD2b (the review of the above): a photo / video presenter is asked ITS grant at the render door and every answer that
 *      cannot change is terminal (P1-1); an in-flight stock clip is judged on the stock face (P2-1); a check that could not run
 *      stays retryable (P2-2); the cancel reads each state, every page (P2-3); the withdrawal says what its teardown did
 *      (P2-4, withdrawMyTwinGrant driven); the five avatar compositions burn the presenter line in, composed (P2-5)
 *   §M MD2c (the review of MD2b): the withdrawal's answer accounts for EVERY error it returned — a request to a person that could
 *      not be recorded (the live NOT NULL on tasks.assigned_to_agent_id), the narration purge — and offers a second press only for
 *      the teardown (P1-2, driven); a refused presenter or identity read HOLDS and is never cached (P2-b); a photo clip is judged
 *      on the photo it was made from (P2-d, submit → orchestrator → door); a hold outlasts a 15-minute read outage and a
 *      permanent one ends failed with a named reason (the MD2 P2-2 residual, ticks of the queue cron simulated).
 *      §M CONSENT (owner ruling 2026-12-23): the agent withdraws their own photo-presenter on-camera consent
 *      (withdrawMyOnCameraConsent, driven) — owner only, a counted compare-and-set, the twin withdrawal's teardown, the ledger,
 *      "not available yet" before m1597; ONE rule (readOnCameraConsent) for the gate, the door, the submit and the cancel.
 * SIMULATED AND COUNTED: the D-ID agent and its client key, every fetch (Simli's readiness probe reaches a stub that throws),
 * the vendor ledger, the media-usage counter. No live database, no provider call, nothing sent, nothing charged.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-md2-guard.ts
 * Red at base:  swap the product files for 1737a8a5f's (git show 1737a8a5f:<file> > <file>), run, restore from the commit.
 *               §L (MD2b): the same against e04bc108d, the MD2 commit the review read.
 *               §M (MD2c): the same against f6d8cc5a2, the integration head the MD2c review read — every app/ and lib/ file
 *               the lane changed (14) at f6d8cc5a2: 124 passed, 38 failed (all 38 MD2c, each labelled RED AT BASE).
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159MD2_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 110)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const src = (f: string): string => { const p = join(ROOT, f); return existsSync(p) && !statSync(p).isDirectory() ? readFileSync(p, "utf8") : "" }

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__MD2 = { write: null as Row | null, mem: null as MemClient | null, user: null as Row | null, ensure: 0, clientKey: 0, onKey: null as null | (() => void), vendor: [] as any[], media: 0, fetches: [] as string[], frame: 0, config: { width: 1080, height: 1920, fps: 30, durationInFrames: 900 } }
const S = "globalThis.__MD2"
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/supabase/server.ts": `export async function createClient(){ const s = ${S}.mem; return new Proxy(s, { get(t, p) { if (p === 'auth') return { getUser: async () => ({ data: { user: ${S}.user }, error: null }) }; const v = t[p]; return typeof v === 'function' ? v.bind(t) : v } }) }; export { createClient as createServerClient }`,
  "lib/errors/collect-error.ts": "export async function collectError(){ return null }; export function collectErrorSync(){ return null }",
  // COUNTED: every vendor booking a close makes (§E: a close that closed nothing books nothing).
  "lib/vendor-governance/usage-logger.ts": `export async function logVendorUsage(p){ ${S}.vendor.push(p); return { ok: true, success: true } }`,
  "lib/notifications/platform-staff.ts": "export async function notifyPlatformStaff(){ return { ok: true } }",
}
const OVERRIDE: Record<string, string> = {
  // The D-ID agent and its client key: counted stubs. `onKey` is the moment BETWEEN the door's first grant check and the
  // session row — §I withdraws the grant there (the person clicks "withdraw" while the key is being minted).
  "lib/did/agents.ts": `export async function ensureDIDAgent(){ ${S}.ensure++; return { ok: true, didAgentId: 'SIMULATED-did-agent', presenterType: 'expressive' } }
    export async function issueClientKey(){ ${S}.clientKey++; if (${S}.onKey) await ${S}.onKey(); return { ok: true, clientKey: 'SIMULATED-client-key' } }`,
  "lib/usage/check-cap.ts": "export async function checkUsageCap(){ return { allowed: true } }",
  "lib/usage/log-media-usage.ts": `export async function logMediaUsage(){ ${S}.media++; return }`,
  // §L THE SESSION SEAM for withdrawMyTwinGrant: the tenant, the person and the seat come from here — never from an argument.
  "lib/platform/acting-context.ts": `export async function resolveWriteContextForTenant(){ const w = ${S}.write; return w ? { ok: true, ...w } : { ok: false, error: 'Not authenticated' } }
    export async function resolveActingContext(){ const w = ${S}.write; return w ? { ok: true, readOnly: false, ...w } : { ok: false, error: 'Not authenticated' } }`,
  // No ElevenLabs deletion call is wired here (the provider step is owner-held — a task, never a claimed deletion).
  "lib/providers/elevenlabs/client.ts": "export function elevenLabsVoiceDeleter(){ return null }",
}
// The composition runtime for §J: a `remotion` whose hooks read the frame this proof sets (the same shape test:wave159-md uses).
const REMOTION = `
  import React from "react"
  // A Sequence's children see ITS clock (frame − the sequence's absolute start), as in Remotion — §L composes a card whose
  // presenter line is mounted inside the CTA Sequence.
  const SeqCtx = React.createContext(0)
  export const useCurrentFrame = () => ${S}.frame - React.useContext(SeqCtx)
  export const useVideoConfig = () => ${S}.config
  export function interpolate(x, input, output, o = {}) {
    const a = input[0], b = input[input.length - 1], c = output[0], d = output[output.length - 1]
    let t = b === a ? 1 : (x - a) / (b - a)
    if (o.extrapolateLeft === "clamp" && t < 0) t = 0
    if (o.extrapolateRight === "clamp" && t > 1) t = 1
    return c + (d - c) * t
  }
  export const spring = () => 1
  export const Easing = { bezier: () => (t) => t, inOut: (f) => f, out: (f) => f, in: (f) => f, ease: (t) => t, cubic: (t) => t, linear: (t) => t, quad: (t) => t, sin: (t) => t, exp: (t) => t, back: () => (t) => t, elastic: () => (t) => t, bounce: (t) => t, circle: (t) => t, poly: () => (t) => t }
  export const AbsoluteFill = ({ children, style }) => React.createElement("div", { "data-layer": "fill", style }, children)
  export const Sequence = ({ from = 0, durationInFrames = Infinity, children }) => { const at = React.useContext(SeqCtx) + from; return ${S}.frame >= at && ${S}.frame < at + durationInFrames ? React.createElement(SeqCtx.Provider, { value: at }, React.createElement("section", { "data-seq": from }, children)) : null }
  export const Series = ({ children }) => React.createElement(React.Fragment, null, children)
  Series.Sequence = ({ children }) => React.createElement(React.Fragment, null, children)
  export const Loop = ({ children }) => React.createElement(React.Fragment, null, children)
  export const Img = (p) => React.createElement("img", { src: p.src })
  export const OffthreadVideo = (p) => React.createElement("video", { src: p.src })
  export const Video = OffthreadVideo
  export const Audio = () => null
  export const staticFile = (f) => "/" + f
  export const random = () => 0.5
  export const delayRender = () => 1
  export const continueRender = () => {}
  export const cancelRender = () => {}
  export const getInputProps = () => ({})
  export const Composition = () => null
  export const Still = () => null
  export const Freeze = ({ children }) => React.createElement(React.Fragment, null, children)
  export const useCurrentScale = () => 1
`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@remotion/media": "export const Audio = () => null; export const Video = () => null",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
function aliasPath(rel: string): string | null {
  const bases = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const REACT_URL = pathToFileURL(join(process.cwd(), "node_modules/react/index.js")).href
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (spec === "remotion") return { url: dataUrl(REMOTION.replace('import React from "react"', `import React from ${JSON.stringify(REACT_URL)}`)), shortCircuit: true }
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
G.fetch = async (url: string) => { G.__MD2.fetches.push(String(url)); throw new Error(`SIMULATED: no network in the MD2 guard (${String(url)})`) }
process.env.NEXT_PUBLIC_APP_URL = APP_URL
for (const k of ["ELEVENLABS_API_KEY", "SIMLI_API_KEY", "DID_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "RESEND_API_KEY", "STRIPE_SECRET_KEY"]) delete process.env[k]
// The clone gate asks that the platform's ElevenLabs connection EXISTS; a simulated value says so. Nothing reaches ElevenLabs.
process.env.ELEVENLABS_API_KEY = "SIMULATED-elevenlabs-key"
process.on("unhandledRejection", () => { /* fire-and-forget echoes; fatal to nothing */ })

const load = async (p: string): Promise<any> => { try { return await import(realUrl(p)) } catch (e) { console.log(`  (load ${p} failed: ${(e as Error).message.slice(0, 240)})`); return {} } }
const quiet = async <T,>(fn: () => Promise<T> | T): Promise<Awaited<T>> => {
  if (process.env.W159MD2_DEBUG) return await fn()
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
}
const run = async (fn: () => Promise<any>): Promise<any> => { try { return await quiet(fn) } catch (e) { return { __threw: String((e as Error)?.message ?? e).slice(0, 400) } } }
const fnOf = (m: any, k: string) => (typeof m?.[k] === "function" ? m[k] : null)

/** A client seam over the in-memory one: a table can be made unreadable (every call resolves an error, as RLS does), its UPDATE
 *  can be raced (a hook runs first — another close got there), and its INSERT can be refused. Everything else passes through. */
// §M (MD2c) adds `insertError` (the refusal a failed insert answers — e.g. the live NOT NULL on tasks.assigned_to_agent_id) and
// `downOnce` (the first N .from(table) calls are refused, then the table answers — a transient outage). §M CONSENT adds
// `downError` (the refusal a `down` table answers — e.g. 42703, a select naming a column the live table does not have yet) and
// `updateError` (that table's UPDATE alone is refused with it — e.g. PGRST204, a write naming an absent column).
function seam(m: MemClient, o: { down?: Set<string>; beforeUpdate?: Record<string, () => void>; failInsert?: Set<string>; insertError?: { message: string; code: string }; downOnce?: Record<string, number>; downError?: { message: string; code: string }; updateError?: Record<string, { message: string; code: string }> }): MemClient {
  const refused = (err?: { message: string; code: string }): any => { const b: any = new Proxy(() => b, { get(_t, p) { if (p === "then") return (res: any) => res({ data: null, error: err ?? { message: "SIMULATED: permission denied", code: "42501" } }); return () => b } }); return b }
  return new Proxy(m, { get(t: any, p) {
    if (p === "from") return (tbl: string) => {
      if (o.down?.has(tbl)) return refused(o.downError)
      if (o.downOnce && (o.downOnce[tbl] ?? 0) > 0) { o.downOnce[tbl]--; return refused() }
      const b = t.from(tbl)
      return new Proxy(b, { get(bt: any, bp) {
        if (bp === "update" && o.updateError?.[tbl]) return () => refused(o.updateError![tbl])
        if (bp === "update" && o.beforeUpdate?.[tbl]) return (...args: any[]) => { o.beforeUpdate![tbl](); return bt.update(...args) }
        if (bp === "insert" && o.failInsert?.has(tbl)) return () => refused(o.insertError)
        const v = bt[bp]; return typeof v === "function" ? v.bind(bt) : v
      } })
    }
    const v = t[p]; return typeof v === "function" ? v.bind(t) : v
  } }) as MemClient
}

// ── fixtures (all SIMULATED; every name is fake) ────────────────────────────────────────────────────────────────────────────
const T1 = "11111111-0000-4000-8000-0000000000d1", T2 = "11111111-0000-4000-8000-0000000000d2"
const AGENT = "cccccccc-0000-4000-8000-0000000000d1", AGENT_USER = "aaaaaaaa-0000-4000-8000-0000000000d1"
const AGENT2 = "cccccccc-0000-4000-8000-0000000000d2", AGENT2_USER = "aaaaaaaa-0000-4000-8000-0000000000d2"
const AGENT3 = "cccccccc-0000-4000-8000-0000000000d3", AGENT3_USER = "aaaaaaaa-0000-4000-8000-0000000000d3"
const AGENT4 = "cccccccc-0000-4000-8000-0000000000d4", AGENT4_USER = "aaaaaaaa-0000-4000-8000-0000000000d4"
const AGENT_B = "cccccccc-0000-4000-8000-0000000000e1", AGENT_B_USER = "aaaaaaaa-0000-4000-8000-0000000000e1"
const TWIN = "dddddddd-0000-4000-8000-0000000000d1", TWIN_2 = "dddddddd-0000-4000-8000-0000000000d2"
const C = "f0000000-0000-4000-8000-0000000000d1"
const FACE = `presenter-${TWIN}`, FACE_2 = `presenter-${TWIN_2}`, FACE_P = "presenter-profile-only-d4"
const SIMLI_A = "simli-face-twin-one", SIMLI_B = "simli-face-twin-two"
const STOCK = "21m00Tcm4TlvDq8ikWAM" // an ElevenLabs catalogue voice: no clone consent in play
const CLONE = "clone-voice-md2-0001", CLONE_2 = "clone-voice-md2-0002"
const PRES = "eeeeeeee-0000-4000-8000-0000000000d1", MASTER = "bbbbbbbb-0000-4000-8000-0000000000d1", STAGED = "bbbbbbbb-0000-4000-8000-0000000000d2", PROJ = "bbbbbbbb-0000-4000-8000-0000000000d3"
const HOST = "www.agent-md2.example"
const RUN = Date.now()
const at = (minutes: number) => new Date(RUN + minutes * 60_000).toISOString()
const GRANT_V = /version: "(twin-grant-[^"]+)"/.exec(stripComments(src("lib/did/contract.ts")))?.[1] ?? "twin-grant-absent-at-this-root"
const PVC_V = /provider: "elevenlabs", product: "pvc", version: "([^"]+)"/.exec(stripComments(src("lib/did/contract.ts")))?.[1] ?? "pvc-absent-at-this-root"
const CHANNELS = ["in_app", "client_portal", "email", "text_message", "phone_inbound", "phone_outbound", "website_embed", "social_post", "print_qr_page"]
const USES = ["live_avatar_agent", "video_narration", "presentation_clips", "marketing_reels"]
/** The consent row the ONE writer stores (lib/did/voice-consent.ts) — the same shape test:wave159-zb uses. */
function consent(o: { id: string; tenant?: string; agent?: string; user?: string; face?: string | null; voice?: string | null; revokedAt?: string | null; uses?: string[] }): Row {
  const user = o.user ?? AGENT_USER
  return {
    id: o.id, brokerage_id: o.tenant ?? T1, agent_id: o.agent ?? AGENT, elevenlabs_voice_id: o.voice ?? null, consent_version: o.voice ? "voice-consent-md2" : "voice-consent-face-only",
    wording_status: "pending_owner_counsel_approval", consented_by_user_id: user, consented_at: at(-24 * 60), source: "confirmation",
    revoked_at: o.revokedAt ?? null, revoked_by_user_id: o.revokedAt ? user : null, voice_owner_user_id: user,
    allowed_uses: o.uses ?? USES, expires_at: null,
    twin_grant: { grantVersion: GRANT_V, channels: CHANNELS, domains: [HOST], recipientClasses: ["public"], scriptClasses: ["model_generated"],
      identity: { method: "authenticated_session", userId: user }, recordingMethod: "grantor_in_app_click", recordedByUserId: user,
      device: { ip: "203.0.113.19", userAgent: "SIMULATED-UA/1.0 (wave159-md2 guard)", noticeVersion: GRANT_V }, evidenceNote: null },
    evidence_sha256: "e".repeat(64), likeness_ids: o.face ? [o.face] : [],
    ...(o.voice ? { provider: "elevenlabs", provider_product: "pvc", challenge_kind: "provider_generated_challenge", challenge_version: PVC_V,
      provider_verification_status: "verified", provider_verified_voice_id: o.voice, clone_account: "voice_owner_own_account",
      provider_response: { simulated: "SIMULATED provider verification — no provider was called" } } : {}),
  }
}
const withdrawn = (m: MemClient) => { for (const r of m.tables.agent_voice_consents ?? []) if (!r.revoked_at) { r.revoked_at = new Date().toISOString(); r.revoked_by_user_id = r.voice_owner_user_id } }
function world(o: { consents?: Row[]; renders?: Row[]; sessions?: Row[]; extra?: Record<string, Row[]>; twinVoice?: string } = {}): MemClient {
  // Also the service client the product reaches by createServiceClient() (resolvers that take no client) — the same rows.
  return (G.__MD2.mem = memSupabase({
    brokerages: [{ id: T1, plan_tier: "brokerage", name: "Harbor Homes (sample)" }, { id: T2, plan_tier: "brokerage", name: "Bayview (sample)" }],
    users: [AGENT_USER, AGENT2_USER, AGENT3_USER, AGENT4_USER].map((id) => ({ id, brokerage_id: T1, user_type: "agent", first_name: "Sample", last_name: "Agent" })).concat([{ id: AGENT_B_USER, brokerage_id: T2, user_type: "agent", first_name: "Other", last_name: "Agent" }]).concat([{ id: "u-broker-md2", brokerage_id: T1, user_type: "broker", first_name: "Sample", last_name: "Broker" }]), // TR2c: holds the hand tasks
    agents: [
      { id: "a-broker-md2", user_id: "u-broker-md2", brokerage_id: T1, voice_id: null, is_active: true },
      { id: AGENT, user_id: AGENT_USER, brokerage_id: T1, voice_id: null, is_active: true },
      { id: AGENT2, user_id: AGENT2_USER, brokerage_id: T1, voice_id: null, is_active: true },
      // AGENT3 speaks the clone only through agents.voice_id (no twin, no voice profile) — the portal door's fallback voice.
      { id: AGENT3, user_id: AGENT3_USER, brokerage_id: T1, voice_id: CLONE, is_active: true },
      // AGENT4 shows a face only through agent_voice_profiles.did_avatar_id (no twin) — the portal door's fallback face.
      { id: AGENT4, user_id: AGENT4_USER, brokerage_id: T1, voice_id: null, is_active: true },
      { id: AGENT_B, user_id: AGENT_B_USER, brokerage_id: T2, voice_id: CLONE, is_active: true },
    ],
    contacts: [{ id: C, contact_id: C, brokerage_id: T1, agent_id: AGENT, first_name: "Pat", last_name: "Harbor" }],
    agent_avatar_assets: [
      { id: TWIN, agent_id: AGENT, brokerage_id: T1, did_avatar_id: FACE, simli_face_id: SIMLI_A, voice_id: o.twinVoice ?? STOCK, status: "ready", approval_status: "approved", is_default: true, label: "Agent", personality: null, greeting: null, avatar_url: "https://media.example/twin-one.png", source_url: null },
      { id: TWIN_2, agent_id: AGENT, brokerage_id: T1, did_avatar_id: FACE_2, simli_face_id: SIMLI_B, voice_id: STOCK, status: "ready", approval_status: "approved", is_default: false, label: "Agent (studio)", personality: null, greeting: null, avatar_url: "https://media.example/twin-two.png", source_url: null },
    ],
    agent_voice_profiles: [{ id: "vp-4", agent_id: AGENT4, brokerage_id: T1, elevenlabs_voice_id: null, training_status: "ready", is_default: true, did_avatar_id: FACE_P }],
    agent_did_consents: [{ id: "dc-1", agent_id: AGENT, did_consent_id: "SIMULATED-did-consent", consent_text: "SIMULATED", status: "verified", verified_at: at(-60), language: "en", source_url: null }],
    ai_identity_profiles: [], ai_isa_settings: [], usage_logs: [], vendor_usage_tracking: [], tasks: [], narration_cache: [], embed_sessions: [],
    agent_voice_consents: o.consents ?? [consent({ id: "fg-1", face: FACE })],
    remotion_composition_renders: o.renders ?? [],
    live_agent_sessions: o.sessions ?? [],
    ...(o.extra ?? {}),
  }, { uuidIds: true }))
}
const rr = (m: MemClient, id: string) => (m.tables.remotion_composition_renders ?? []).find((r) => r.id === id)
const ls = (m: MemClient, id: string) => (m.tables.live_agent_sessions ?? []).find((r) => r.id === id)
const session = (id: string, agent: string, metadata: Row, o: { provider?: string; tenant?: string } = {}): Row => ({ id, brokerage_id: o.tenant ?? T1, agent_id: agent, contact_id: null, surface: "embed", provider: o.provider ?? "did", status: "active", started_at: at(-3), last_seen_at: at(0), metadata })

async function main() {
  console.log(`wave159-md2-guard — ROOT=${ROOT}`)
  const rv = await load("lib/video/reel-voiceover.ts")
  const refusal = fnOf(rv, "stagedLikenessRefusal")

  // ═══ §A ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A P0-1 — the render door asks the FACE's grant (the existing decision: resolveLikenessOwnership + gateClonedVoice)")
  check("[load] the render door's face rule is exported (lib/video/reel-voiceover.ts stagedLikenessRefusal)", !!refusal, rv?.stagedVoiceoverRefusal ? "the voice rule loads; the face rule is absent" : "module did not load")
  if (refusal) {
    const row = (props: Row, o: Row = {}) => ({ brokerage_id: T1, agent_user_id: AGENT_USER, composition_id: "AgentTalkingHeadReel", input_props: props, used_did_avatar: true, ...o })
    const clip = { avatarVideoUrl: "https://media.example/clip-md2.mp4", likenessId: FACE, likenessUse: "video_narration" }
    const okW = world()
    const a1 = await run(() => refusal(okW, row(clip)))
    check("A POSITIVE an avatar render whose face's grant STANDS (and reaches video narration) is admitted — null, nothing refused", a1 === null, a1)
    const revW = world({ consents: [consent({ id: "fg-1", face: FACE, revokedAt: at(-1) })] })
    const a2 = await run(() => refusal(revW, row(clip)))
    check("A NEGATIVE (RED AT BASE) the same render after the face's grant was WITHDRAWN is refused TERMINALLY (cancelled, never retried) with the reason",
      a2?.terminal === true && /face/i.test(String(a2?.reason)) && /withdr/i.test(String(a2?.reason)), a2)
    const a3 = await run(() => refusal(world({ consents: [consent({ id: "fg-1", face: FACE, uses: ["live_avatar_agent"] })] }), row(clip)))
    check("A NEGATIVE a grant that never reached VIDEO use (live agent only) refuses the render — the use is judged, not just the row's existence",
      a3?.terminal === true, a3)
    const downW = seam(world(), { down: new Set(["agent_voice_consents"]) })
    const a4 = await run(() => refusal(downW, row(clip)))
    check("A NEGATIVE (fail closed) a grant ledger that cannot be READ holds the render (failed → the bounded requeue asks again) — never renders on an unanswered question",
      a4?.terminal === false && /could not be checked/.test(String(a4?.reason)), a4)
    const a5 = await run(() => refusal(revW, row({ presenter: { mode: "twin", faceId: FACE, voiceId: STOCK } }, { used_did_avatar: false })))
    check("A NEGATIVE (RED AT BASE) a STUDIO presenter's face (props.presenter.faceId) whose grant was withdrawn is refused too", a5?.terminal === true, a5)
    const a6 = await run(() => refusal(revW, row({ avatarVideoUrl: "https://media.example/legacy.mp4" })))
    check("A NEGATIVE a legacy avatar render naming NO face is judged on the agent's own recorded face (here: withdrawn) — refused, never waved through",
      a6?.terminal === true, a6)
    const a7 = await run(() => refusal(world({ consents: [consent({ id: "vc-1", voice: CLONE, face: FACE, revokedAt: at(-1) })], twinVoice: CLONE }), row({ ...clip, narrationVoiceId: CLONE })))
    check("A NEGATIVE the avatar clip SPEAKS in a clone whose consent was withdrawn — refused (the clip's own voice, asked with its face)", a7?.terminal === true, a7)
    const a8 = await run(() => refusal(seam(revW, { down: new Set(["agent_voice_consents", "agent_avatar_assets"]) }), row({ title: "A market chapter", bullets: ["one"] }, { used_did_avatar: false })))
    const a9 = await run(() => refusal(revW, row({ presenter: { mode: "ai_stock", faceId: "public_amber_casual@avt_PfMblk", voiceId: STOCK } }, { used_did_avatar: false })))
    check("A POSITIVE CONTROL the rule asks only what the frames show: a render with no avatar and no face is not asked (even with every ledger unreadable), and a public gallery presenter is admitted",
      a8 === null && a9 === null, { a8, a9 })
    const a10 = await run(() => refusal(world({ consents: [consent({ id: "fg-1", face: FACE }), consent({ id: "fg-2", face: FACE_2, revokedAt: at(-1) })] }), row(clip)))
    check("A POSITIVE CONTROL a withdrawal of ANOTHER twin's face does not refuse this one (the rule reads which face, not the agent)", a10 === null, a10)
  }
  {
    const route = stripComments(src("app/api/internal/remotion/render-composition/route.ts"))
    const door = (s: string) => {
      const v = s.indexOf("stagedVoiceoverRefusal(svc, row)"), f = s.indexOf("stagedLikenessRefusal(svc, row)"), r = s.search(/\bselectComposition\(\{/)
      return v > 0 && f > v && r > f && /if \(faceRefusal\) \{[\s\S]{0,300}?status: faceRefusal\.terminal \? "cancelled" : "failed"[\s\S]{0,300}?return NextResponse\.json/.test(s.slice(f, f + 900))
    }
    check("A POSITIVE (RED AT BASE) the render route asks the face AFTER the voice and BEFORE any bundle or render, and a refusal records cancelled/failed and returns",
      door(route), { voice: route.indexOf("stagedVoiceoverRefusal(svc, row)"), face: route.indexOf("stagedLikenessRefusal(svc, row)") })
    check("A POSITIVE CONTROL the door-order finder rejects a route without the face door and one whose face door is commented out",
      !door(route.replace("stagedLikenessRefusal(svc, row)", "stagedNothing(svc, row)")) && !door(stripComments(route.replace("const faceRefusal = await stagedLikenessRefusal(svc, row)", "// const faceRefusal = await stagedLikenessRefusal(svc, row)\nconst faceRefusal = null"))))
    const reg = stripComments(src("lib/remotion/registry.ts"))
    check("A POSITIVE the queue claim hands the door the row's own avatar and voiceover flags (claimQueuedRender selects used_did_avatar, used_voiceover)",
      /\.select\("[^"]*\bused_did_avatar, used_voiceover\b[^"]*"\)/.test(reg.slice(reg.indexOf("claimQueuedRender"), reg.indexOf("claimQueuedRender") + 4000)))
  }

  // ═══ §B ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§B P0-1 — the chapter's 9:16 child is asked again before it is queued, and carries the master's avatar / voiceover truth")
  const sr = await load("lib/listing-presentation/section-render.ts")
  const vertical = fnOf(sr, "queueVerticalChapterVersion")
  check("[load] lib/listing-presentation/section-render.ts queueVerticalChapterVersion", !!vertical)
  if (vertical) {
    const chapter = { title: "What buyers in Pace are doing", bullets: ["Homes near the bay go under contract in about three weeks"], agentName: "Sample Agent", sectionKey: "market", slideNumber: 2, totalSlides: 6,
      brand: { primaryColor: "#1f4e79", accentColor: "#d4a017", brokerageName: "Harbor Homes (sample)" } }
    const master = (props: Row, o: Row = {}): Row => ({ id: MASTER, brokerage_id: T1, composition_id: "ListingSectionReel", agent_user_id: AGENT_USER, entity_type: "listing_presentation", entity_id: PRES, render_status: "succeeded", input_props: props, used_did_avatar: true, used_voiceover: false, ...o })
    const pres = { listing_presentations: [{ id: PRES, brokerage_id: T1, cma_low_value: null, cma_mid_value: null, cma_high_value: null, net_sheet: null }] }
    const avatarProps = { ...chapter, avatarVideoUrl: "https://media.example/chapter-clip.mp4", likenessId: FACE, likenessUse: "presentation_clips" }
    const okW = world({ renders: [master(avatarProps)], extra: pres })
    const b1 = await run(() => vertical(okW, { brokerageId: T1, renderId: MASTER }))
    const child = (okW.tables.remotion_composition_renders ?? []).find((r) => r.id !== MASTER)
    check("B POSITIVE (RED AT BASE) the grant stands: the 9:16 child is queued AND carries the master's used_did_avatar (true) — a withdrawal's render cancel can find it",
      b1?.queued === true && child?.used_did_avatar === true && child?.used_voiceover === false && child?.input_props?.likenessId === FACE && child?.render_status === "queued", { b1, child: child && { used_did_avatar: child.used_did_avatar, used_voiceover: child.used_voiceover } })
    const revW = world({ consents: [consent({ id: "fg-1", face: FACE, revokedAt: at(-1) })], renders: [master(avatarProps)], extra: pres })
    const b2 = await run(() => vertical(revW, { brokerageId: T1, renderId: MASTER }))
    check("B NEGATIVE (RED AT BASE) the face's grant was withdrawn after the master rendered: NO child is queued, and the reason says why",
      b2?.queued === false && /face or voice may no longer be used/.test(String(b2?.reason)) && (revW.tables.remotion_composition_renders ?? []).length === 1, { b2, rows: (revW.tables.remotion_composition_renders ?? []).length })
    const downW = seam(world({ renders: [master(avatarProps)], extra: pres }), { down: new Set(["agent_voice_consents"]) })
    const b3 = await run(() => vertical(downW, { brokerageId: T1, renderId: MASTER }))
    check("B NEGATIVE (fail closed) the grant cannot be read: no child is queued", b3?.queued === false && (downW.tables.remotion_composition_renders ?? []).length === 1, b3)
    const plainW = seam(world({ renders: [master(chapter, { used_did_avatar: false })], extra: pres }), { down: new Set(["agent_voice_consents"]) })
    const b4 = await run(() => vertical(plainW, { brokerageId: T1, renderId: MASTER }))
    const plainChild = (plainW.tables.remotion_composition_renders ?? []).find((r) => r.id !== MASTER)
    check("B POSITIVE CONTROL a chapter that shows no face and speaks no clone is queued without asking (even with the ledger unreadable), stamped false/false",
      b4?.queued === true && plainChild?.used_did_avatar === false && plainChild?.used_voiceover === false, { b4, plainChild: plainChild && { a: plainChild.used_did_avatar, v: plainChild.used_voiceover } })
  }

  // ═══ §C ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§C P0-1 — a COMPLETED D-ID clip is asked before it is queued into an avatar render, and its face is stamped on the render")
  const orch = await load("lib/video/avatar-render-orchestrator.ts")
  const enqueue = fnOf(orch, "enqueueAvatarCompositionForProject")
  check("[load] lib/video/avatar-render-orchestrator.ts enqueueAvatarCompositionForProject", !!enqueue)
  if (enqueue) {
    const staged = (): Row => ({ id: STAGED, brokerage_id: T1, composition_id: "ListingSectionReel", agent_user_id: AGENT_USER, entity_type: "listing_presentation", entity_id: PRES, render_status: "queued", used_did_avatar: false, used_voiceover: false,
      input_props: { title: "Your home's value", bullets: ["Three nearby sales"], agentName: "Sample Agent", brand: { primaryColor: "#1f4e79", accentColor: "#d4a017", brokerageName: "Harbor Homes (sample)" } }, living_kind: null, facts_key: null, facts: null })
    const project = (face: string | null): Row => ({ id: PROJ, brokerage_id: T1, agent_id: AGENT, video_url: "https://media.example/did-clip-md2.mp4", provider_metadata: { target_composition_id: "ListingSectionReel", target_render_id: STAGED },
      provider_avatar_id: face, provider_voice_id: STOCK, video_type: "presentation_chapter", duration_seconds: 12 })
    const revoked = () => [consent({ id: "fg-1", face: FACE, revokedAt: at(-1) })]
    const okW = world({ renders: [staged()], extra: { ai_video_projects: [project(FACE)] } })
    const c1 = await run(() => enqueue(PROJ, okW))
    const s1 = rr(okW, STAGED)
    check("C POSITIVE (RED AT BASE) the grant stands: the clip merges into its staged render AND the render names whose face it shows (likenessId, under presentation_clips) for the door and the cancel",
      c1?.ok === true && c1?.renderId === STAGED && s1?.used_did_avatar === true && s1?.input_props?.likenessId === FACE && s1?.input_props?.likenessUse === "presentation_clips" && s1?.input_props?.narrationVoiceId === STOCK,
      { c1, props: s1?.input_props && { likenessId: s1.input_props.likenessId, likenessUse: s1.input_props.likenessUse, narrationVoiceId: s1.input_props.narrationVoiceId } })
    const revW = world({ consents: revoked(), renders: [staged()], extra: { ai_video_projects: [project(FACE)] } })
    const c2 = await run(() => enqueue(PROJ, revW))
    const s2 = rr(revW, STAGED)
    check("C NEGATIVE (RED AT BASE) the clip finished AFTER its owner withdrew the face: no avatar render is queued — the staged row is untouched (no avatar, photo cut stays the deliverable)",
      c2?.ok === false && /may no longer be used/.test(String(c2?.skipped)) && s2?.used_did_avatar === false && s2?.input_props?.avatarVideoUrl === undefined, { c2, staged: s2 && { a: s2.used_did_avatar, url: s2.input_props?.avatarVideoUrl } })
    const otherW = world({ consents: [consent({ id: "fg-1", face: FACE }), consent({ id: "fg-2", face: FACE_2, revokedAt: at(-1) })], renders: [staged()], extra: { ai_video_projects: [project(FACE)] } })
    const c3 = await run(() => enqueue(PROJ, otherW))
    check("C POSITIVE CONTROL another twin's withdrawal does not stop this clip (the check reads the clip's own recorded face)", c3?.ok === true && rr(otherW, STAGED)?.input_props?.likenessId === FACE, c3)
    const dir = stripComments(src("app/api/cron/director-reel-render/route.ts")), sub = stripComments(src("lib/video/avatar-track-submit.ts"))
    const records = (s: string) => /provider_avatar_id: presenter\.actorId \?\? null/.test(s)
    check("C POSITIVE both D-ID submit paths record WHOSE face the clip is (provider_avatar_id) — the director hand-off and the avatar-track submit",
      records(dir) && records(sub), { director: records(dir), submit: records(sub) })
  }

  // ═══ §D ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§D P2-1 — the render cancel matches the PRODUCER keys (narrationVoiceId, likenessId, presenter.{faceId,voiceId}), both directions")
  const registry = await load("lib/remotion/registry.ts")
  const cancel = fnOf(registry, "cancelQueuedRendersForLikeness")
  check("[load] lib/remotion/registry.ts cancelQueuedRendersForLikeness", !!cancel)
  if (cancel) {
    const r = (id: string, owner: string, props: Row, o: Row = {}): Row => ({ id, brokerage_id: T1, composition_id: "AgentTalkingHeadReel", agent_user_id: owner, render_status: "queued", used_did_avatar: false, used_voiceover: false, input_props: props, ...o })
    const voiced = (v: string) => ({ narrationVoiceId: v, voiceoverUrl: `https://media.example/vo-${v}.mp3` })
    const renders = () => [
      r("r-face", AGENT_USER, { avatarVideoUrl: "https://media.example/a.mp4", likenessId: FACE }, { used_did_avatar: true }),
      r("r-voice", AGENT_USER, voiced(CLONE), { used_voiceover: true }),
      r("r-voice2", AGENT_USER, voiced(CLONE_2), { used_voiceover: true }),
      r("r-other-owner", AGENT2_USER, voiced(CLONE), { used_voiceover: true }),
      r("r-presenter", AGENT2_USER, { presenter: { mode: "twin", faceId: FACE, voiceId: CLONE } }),
      r("r-failed", AGENT2_USER, { avatarVideoUrl: "https://media.example/f.mp4", likenessId: FACE }, { used_did_avatar: true, render_status: "failed" }),
      r("r-retired-key", AGENT2_USER, { avatarVideoUrl: "https://media.example/old.mp4", avatarId: FACE, voiceId: CLONE }, { used_did_avatar: false }),
      r("r-plain", AGENT_USER, { title: "A plain reel" }),
      r("r-t2", AGENT_B_USER, { avatarVideoUrl: "https://media.example/t2.mp4", likenessId: FACE, ...voiced(CLONE) }, { brokerage_id: T2, used_did_avatar: true, used_voiceover: true }),
    ]
    const status = (m: MemClient) => Object.fromEntries((m.tables.remotion_composition_renders ?? []).map((x) => [x.id, x.render_status]))
    const mV = world({ renders: renders() })
    const dV = await run(() => cancel(mV, { brokerageId: T1, ownerUserIds: [AGENT_USER], voiceIds: [CLONE], revokedByUserId: AGENT_USER, reason: "SIMULATED voice withdrawal" }))
    const sV = status(mV)
    check("D NEGATIVE (RED AT BASE) a withdrawn VOICE cancels every render that NAMES it under the producer key — the owner's narration AND another owner's (r-other-owner) and a studio presenter's voice",
      sV["r-voice"] === "cancelled" && sV["r-other-owner"] === "cancelled" && sV["r-presenter"] === "cancelled", { sV, out: dV })
    check("D POSITIVE (RED AT BASE) withdrawing ONE voice does not cancel the owner's OTHER renders: a narration in another voice (r-voice2) and a face-only render stay queued",
      sV["r-voice2"] === "queued" && sV["r-face"] === "queued" && sV["r-plain"] === "queued" && sV["r-t2"] === "queued", sV)
    const mL = world({ renders: renders() })
    const dL = await run(() => cancel(mL, { brokerageId: T1, ownerUserIds: [AGENT_USER], likenessIds: [FACE], revokedByUserId: AGENT_USER, reason: "SIMULATED face withdrawal" }))
    const sL = status(mL)
    check("D NEGATIVE (RED AT BASE) a withdrawn FACE cancels the renders naming it — including a FAILED one (a requeue can no longer revive it) and another owner's presenter",
      sL["r-face"] === "cancelled" && sL["r-failed"] === "cancelled" && sL["r-presenter"] === "cancelled" && (dL?.cancelled ?? []).length === 3, { sL, out: dL })
    check("D POSITIVE the face withdrawal leaves the voice-only renders, another tenant's render and a plain reel alone", sL["r-voice"] === "queued" && sL["r-t2"] === "queued" && sL["r-plain"] === "queued", sL)
    check("D REGRESSION CONTROL (pin moved) the RETIRED keys (avatarId / top-level voiceId — no producer writes them) no longer match by name: that row, another owner's, stays queued under both withdrawals",
      sV["r-retired-key"] === "queued" && sL["r-retired-key"] === "queued", { v: sV["r-retired-key"], l: sL["r-retired-key"] })
    const mR = world({ renders: renders() })
    const raced = seam(mR, { beforeUpdate: { remotion_composition_renders: () => { const x = rr(mR, "r-face"); if (x) x.render_status = "rendering" } } })
    const dR = await run(() => cancel(raced, { brokerageId: T1, ownerUserIds: [AGENT_USER], likenessIds: [FACE], revokedByUserId: AGENT_USER, reason: "SIMULATED race" }))
    check("D NEGATIVE (counted) a render claimed between the read and the write is not reported cancelled — the write is pinned to its state and the shortfall is said",
      !(dR?.cancelled ?? []).includes("r-face") && (dR?.errors ?? []).some((e: string) => /matched, \d+ cancelled/.test(e)) && rr(mR, "r-face")?.render_status === "rendering", dR)
  }

  // ═══ §E ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§E P2-4 — the session close COUNTS its rows: a row another close got to first is not 'terminated' and books no minutes twice")
  const meter = await load("lib/did/live-session-metering.ts")
  const terminate = fnOf(meter, "terminateLiveAgentSession"), tear = fnOf(meter, "tearDownLikenessSessions")
  check("[load] lib/did/live-session-metering.ts terminateLiveAgentSession + tearDownLikenessSessions", !!terminate && !!tear)
  if (terminate) {
    const LS = "a0000000-0000-4000-8000-0000000000d1"
    const okW = world({ sessions: [session(LS, AGENT, { likeness_id: FACE })] })
    G.__MD2.vendor = []
    const e1 = await run(() => terminate(LS, { code: "grant_withdrawn", detail: "SIMULATED" }, okW))
    check("E POSITIVE the close that closes the row says terminated, ends it, and books its minutes ONCE", e1?.terminated === true && ls(okW, LS)?.status === "ended" && G.__MD2.vendor.length === 1, { e1, vendor: G.__MD2.vendor.length })
    const raceM = world({ sessions: [session(LS, AGENT, { likeness_id: FACE })] })
    const raced = seam(raceM, { beforeUpdate: { live_agent_sessions: () => { const x = ls(raceM, LS); if (x && x.status === "active") { x.status = "swept"; x.ended_at = new Date().toISOString() } } } })
    G.__MD2.vendor = []
    const e2 = await run(() => terminate(LS, { code: "grant_withdrawn", detail: "SIMULATED" }, raced))
    check("E NEGATIVE (RED AT BASE) a row the SWEEPER closed between the read and the write: not reported terminated, and NO second vendor booking",
      e2?.ok === true && e2?.terminated === false && G.__MD2.vendor.length === 0, { e2, vendor: G.__MD2.vendor.length })
    check("E POSITIVE CONTROL the race really ran (the sweeper's close stands: swept, not overwritten as ended)", ls(raceM, LS)?.status === "swept", ls(raceM, LS)?.status)
  }

  // ═══ §F ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§F P1-1 / P2-3 — the teardown finds a session by the twin's OTHER face (Simli), and by the fallback voice and face")
  if (tear) {
    const S_SIMLI = "a0000000-0000-4000-8000-0000000000f1", S_TWIN2 = "a0000000-0000-4000-8000-0000000000f2", S_FBV = "a0000000-0000-4000-8000-0000000000f3", S_FBF = "a0000000-0000-4000-8000-0000000000f4", S_T2 = "a0000000-0000-4000-8000-0000000000f5"
    const sessions = () => [
      session(S_SIMLI, AGENT, { likeness_id: SIMLI_A }, { provider: "simli" }),
      session(S_TWIN2, AGENT, { likeness_id: FACE_2, twin_id: TWIN_2 }),
      session(S_FBV, AGENT3, { voice_id: CLONE }),
      session(S_FBF, AGENT4, { likeness_id: FACE_P }),
      session(S_T2, AGENT_B, { voice_id: CLONE }, { tenant: T2 }),
    ]
    const reason = { code: "likeness_withdrawn", detail: "SIMULATED withdrawal" }
    const m1 = world({ sessions: sessions() })
    const f1 = await run(() => tear(m1, { brokerageId: T1, likenessIds: [FACE], revokedByUserId: AGENT_USER, reason }))
    check("F NEGATIVE (RED AT BASE) withdrawing the twin's D-ID face ends its SIMLI backup session too (stamped only with the Simli face)",
      ls(m1, S_SIMLI)?.status === "ended" && (f1?.liveSessionsEnded ?? []).includes(S_SIMLI), { f1, simli: ls(m1, S_SIMLI)?.status })
    check("F POSITIVE the same agent's OTHER twin's session stays open (its face was not withdrawn)", ls(m1, S_TWIN2)?.status === "active", ls(m1, S_TWIN2)?.status)
    const m2 = world({ sessions: sessions() })
    const f2 = await run(() => tear(m2, { brokerageId: T1, voiceIds: [CLONE], revokedByUserId: AGENT3_USER, reason }))
    check("F NEGATIVE (RED AT BASE) a voice spoken only through agents.voice_id (the portal's fallback voice — no twin, no profile) is found and its session ended",
      ls(m2, S_FBV)?.status === "ended", { f2, fbv: ls(m2, S_FBV)?.status })
    check("F POSITIVE the fallback-voice read is tenant-pinned: another tenant's agent speaking the same voice id is untouched", ls(m2, S_T2)?.status === "active", ls(m2, S_T2)?.status)
    const m3 = world({ sessions: sessions() })
    const f3 = await run(() => tear(m3, { brokerageId: T1, likenessIds: [FACE_P], revokedByUserId: AGENT4_USER, reason }))
    check("F NEGATIVE (RED AT BASE) a face shown only through agent_voice_profiles.did_avatar_id (the portal's fallback face) is found and its session ended",
      ls(m3, S_FBF)?.status === "ended", { f3, fbf: ls(m3, S_FBF)?.status })
    const m4 = world({ sessions: sessions() })
    const f4 = await run(() => tear(m4, { brokerageId: T1, likenessIds: [FACE_2], revokedByUserId: AGENT_USER, reason }))
    check("F POSITIVE CONTROL withdrawing the OTHER twin ends only its session — the first twin's Simli session stays open",
      ls(m4, S_TWIN2)?.status === "ended" && ls(m4, S_SIMLI)?.status === "active", { f4, twin2: ls(m4, S_TWIN2)?.status, simli: ls(m4, S_SIMLI)?.status })
  }

  // ═══ §G ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§G P2-2 — the teardown is RETRYABLE: a second withdrawal after a failed teardown ends what the first could not")
  const vc = await load("lib/did/voice-consent.ts")
  const revokeVoice = fnOf(vc, "revokeClonedVoiceEverywhere"), revokeFace = fnOf(vc, "revokeTwinLikenessEverywhere")
  check("[load] lib/did/voice-consent.ts revokeClonedVoiceEverywhere + revokeTwinLikenessEverywhere", !!revokeVoice && !!revokeFace)
  if (revokeVoice && revokeFace) {
    const LSV = "a0000000-0000-4000-8000-0000000000a1"
    const flags = { down: new Set<string>(["live_agent_sessions"]) }
    const mV = world({ consents: [consent({ id: "vc-1", voice: CLONE })], sessions: [session(LSV, AGENT, { voice_id: CLONE })], twinVoice: CLONE })
    const svcV = seam(mV, flags)
    const g1 = await run(() => revokeVoice(svcV, { brokerageId: T1, voiceId: CLONE, revokedByUserId: AGENT_USER }))
    const tasks1 = (mV.tables.tasks ?? []).length
    check("G (setup) the first withdrawal stands but its teardown is refused: the session is still open and a person is asked (a task)",
      g1?.ok === true && g1?.reach?.consentRowsWithdrawn === 1 && ls(mV, LSV)?.status === "active" && tasks1 > 0, { reach: g1?.reach && { w: g1.reach.consentRowsWithdrawn, errors: g1.reach.errors }, tasks1 })
    flags.down.clear()
    const g0 = await run(() => revokeVoice(svcV, { brokerageId: T1, voiceId: CLONE, revokedByUserId: AGENT2_USER }))
    check("G NEGATIVE a second withdrawal by SOMEONE ELSE (not the voice's owner, not who withdrew it) runs nothing", g0?.ok === true && ls(mV, LSV)?.status === "active", { g0: g0?.reach, st: ls(mV, LSV)?.status })
    const g2 = await run(() => revokeVoice(svcV, { brokerageId: T1, voiceId: CLONE, revokedByUserId: AGENT_USER }))
    check("G POSITIVE (RED AT BASE) the owner's second withdrawal re-runs the TEARDOWN: the session is ended now, nothing is withdrawn twice",
      g2?.ok === true && g2?.reach?.consentRowsWithdrawn === 0 && ls(mV, LSV)?.status === "ended", { reach: g2?.reach && { w: g2.reach.consentRowsWithdrawn, live: g2.reach.liveReach?.liveSessionsEnded }, st: ls(mV, LSV)?.status })
    check("G NEGATIVE the retry writes no second task and no second provider-deletion task (only the teardown re-runs)", (mV.tables.tasks ?? []).length === tasks1, { before: tasks1, after: (mV.tables.tasks ?? []).length })
    const LSF = "a0000000-0000-4000-8000-0000000000a2"
    const fflags = { down: new Set<string>(["live_agent_sessions"]) }
    const mF = world({ consents: [consent({ id: "fg-1", face: FACE })], sessions: [session(LSF, AGENT, { likeness_id: FACE, twin_id: TWIN })] })
    const svcF = seam(mF, fflags)
    const h1 = await run(() => revokeFace(svcF, { brokerageId: T1, likenessId: FACE, revokedByUserId: AGENT_USER }))
    fflags.down.clear()
    const h2 = await run(() => revokeFace(svcF, { brokerageId: T1, likenessId: FACE, revokedByUserId: AGENT_USER }))
    check("G POSITIVE (RED AT BASE) the same for a FACE: the first teardown refused, the second withdrawal (nothing left to withdraw) ends the session",
      h1?.ok === true && h1?.withdrawn === 1 && h2?.ok === true && h2?.withdrawn === 0 && ls(mF, LSF)?.status === "ended", { h1: h1 && { w: h1.withdrawn, e: h1.errors }, h2: h2 && { w: h2.withdrawn, live: h2.liveReach?.liveSessionsEnded }, st: ls(mF, LSF)?.status })
    const mN = world({ consents: [consent({ id: "fg-1", face: FACE })], sessions: [session(LSF, AGENT, { likeness_id: FACE, twin_id: TWIN })] })
    const h3 = await run(() => revokeFace(mN, { brokerageId: T1, likenessId: FACE_2, revokedByUserId: AGENT_USER }))
    check("G POSITIVE CONTROL a face with NO grant row at all is not a retry: nothing is torn down (the session showing another face stays open)",
      h3?.ok === true && h3?.withdrawn === 0 && ls(mN, LSF)?.status === "active", { h3, st: ls(mN, LSF)?.status })
  }

  // ═══ §H ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§H P1-1 / P0-2 — the Simli backup shows the SAME twin whose grant was checked, and is re-asked after its row")
  const faces = await load("lib/providers/simli/faces.ts")
  const ensureFace = fnOf(faces, "ensureSimliFaceForAgent")
  check("[load] lib/providers/simli/faces.ts ensureSimliFaceForAgent", !!ensureFace)
  if (ensureFace) {
    process.env.SIMLI_API_KEY = "SIMULATED-simli-key"
    const m = world()
    G.__MD2.mem = m
    const h1 = await run(() => ensureFace(AGENT, m, TWIN_2))
    const h2 = await run(() => ensureFace(AGENT, m))
    delete process.env.SIMLI_API_KEY
    check("H NEGATIVE (RED AT BASE) asked for the twin whose grant was checked (the studio twin), the backup uses THAT twin's Simli face — never the agent's default",
      h1?.ok === true && h1?.faceId === SIMLI_B, h1)
    check("H POSITIVE with no twin named it is the default twin's face (the old behavior, kept)", h2?.ok === true && h2?.faceId === SIMLI_A, h2)
    const fr = stripComments(src("lib/live-agent/face-render.ts"))
    const passes = (s: string) => /ensureSimliFaceForAgent\(params\.agentId, undefined, params\.twinId \?\? null\)/.test(s)
    check("H POSITIVE (RED AT BASE) the Simli adapter hands the twin it was given to the face lookup", passes(fr))
    check("H POSITIVE CONTROL the finder rejects the adapter's old call (agent only) and a commented-out one",
      !passes("const face = await ensureSimliFaceForAgent(params.agentId)") && !passes(stripComments("// ensureSimliFaceForAgent(params.agentId, undefined, params.twinId ?? null)\nensureSimliFaceForAgent(params.agentId)")))
  }
  const frm = await load("lib/live-agent/face-render.ts")
  const failover = fnOf(frm, "openSimliFailover")
  if (failover) {
    let media = 0, rows = 0
    const adapter = { isConfigured: () => true, estimateUsdPerMinute: () => 0, startSession: async () => ({ ok: true, provider: "simli", payload: { sessionToken: "SIMULATED-simli-token", faceId: SIMLI_A } }) }
    const input = { providerOrder: ["did", "simli"], brokerageId: T1, agentId: AGENT, contactId: null, surface: "widget", twinId: TWIN, agentName: "Agent", didFailedAt: "agent", feature: "embed_widget" }
    const deps = (confirm?: (id: string) => Promise<any>) => ({ startLiveAgentSession: async () => { rows++; return { ok: true, id: "SIMULATED-row" } }, logMediaUsage: async () => { media++ }, ...(confirm ? { confirmAfterRow: confirm } : {}) })
    let asked: string | null = null
    const o1 = await run(() => failover(adapter, input, deps(async (id) => { asked = id; return { ok: false, error: "SIMULATED: the grant was withdrawn while the token was minted" } })))
    check("H NEGATIVE (RED AT BASE) the backup is re-asked AFTER its row is written: a refusal returns no token (withdrawn_during_mint) and books no usage",
      o1?.ok === false && o1?.reason === "withdrawn_during_mint" && asked === "SIMULATED-row" && media === 0 && rows === 1, { o1, asked, media })
    media = 0; rows = 0
    const o2 = await run(() => failover(adapter, input, deps(async () => ({ ok: true }))))
    const o3 = await run(() => failover(adapter, input, deps()))
    check("H POSITIVE a grant that still stands after the row: the token is handed over and usage booked; a caller with no re-check (an older seam) still works",
      o2?.ok === true && o2?.sessionToken === "SIMULATED-simli-token" && o3?.ok === true && media === 2, { o2: o2?.ok, o3: o3?.ok, media })
  }

  // ═══ §I ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§I P0-2 — the session doors re-ask the grant AFTER the row is written, and never hand out a key with no row")
  const sdoor = await load("app/api/did/agents/session/route.ts")
  check("[load] POST /api/did/agents/session", typeof sdoor.POST === "function")
  if (typeof sdoor.POST === "function") {
    const mint = async (m: MemClient) => {
      G.__MD2.mem = m; G.__MD2.user = { id: AGENT_USER, email: "agent@harbor.example" }; G.__MD2.ensure = 0; G.__MD2.clientKey = 0; G.__MD2.media = 0
      const res = await run(async () => { const r: Response = await sdoor.POST(new Request(`${APP_URL}/api/did/agents/session`, { method: "POST", body: JSON.stringify({ contactId: C }) }) as any); return { status: r.status, body: await r.json().catch(() => null) } })
      return res as { status?: number; body?: any; __threw?: string }
    }
    const okM = world()
    const i1 = await mint(okM)
    const row1 = (okM.tables.live_agent_sessions ?? [])[0]
    check("I POSITIVE CONTROL an intact grant: 200 with the key, one ACTIVE row stamped with the face it shows",
      i1.status === 200 && i1.body?.clientKey === "SIMULATED-client-key" && row1?.status === "active" && row1?.metadata?.likeness_id === FACE && i1.body?.liveSessionId === row1?.id, { i1, row1 })
    const wdM = world()
    G.__MD2.onKey = () => withdrawn(wdM)
    const i2 = await mint(wdM)
    G.__MD2.onKey = null
    const row2 = (wdM.tables.live_agent_sessions ?? [])[0]
    check("I NEGATIVE (RED AT BASE) the grant is WITHDRAWN while the key is minted (after the first check, before the row): 409, NO key, and the row it opened is closed with the reason",
      i2.status === 409 && i2.body?.clientKey === undefined && row2?.status === "ended" && row2?.metadata?.terminated_reason === "grant_withdrawn_during_mint", { i2, row2: row2 && { status: row2.status, reason: row2.metadata?.terminated_reason } })
    const noRow = seam(world(), { failInsert: new Set(["live_agent_sessions"]) })
    const i3 = await mint(noRow)
    check("I NEGATIVE (RED AT BASE) the live-session row is REFUSED: 503 live_session_row_refused, NO key handed out (a session no withdrawal could find)",
      i3.status === 503 && i3.body?.refused === "live_session_row_refused" && i3.body?.clientKey === undefined, i3)
  }
  {
    const embed = stripComments(src("app/api/embed/session/route.ts"))
    const dGuarded = (s: string) => /const liveSession = await startLiveAgentSession\(\{[\s\S]{0,900}?\bif \(!liveSession\.ok\) \{[\s\S]{0,200}?failClaim\([\s\S]{0,300}?status: 503[\s\S]{0,200}?confirmAfterRow\(liveSession\.id\)[\s\S]{0,200}?status: 409[\s\S]{0,300}?clientKey: keyResult\.clientKey/.test(s)
    const sGuarded = (s: string) => /openSimliFailover\([\s\S]{0,900}?confirmAfterRow(?: \}\)|: \(id\) => confirmAfterRow\(id, \{ simli: true \}\) \}\))[\s\S]{0,400}?"withdrawn_during_mint"\) return NextResponse\.json\([\s\S]{0,200}?status: 409/.test(s)
    const confirmCloses = (s: string) => /const confirmAfterRow = async \(liveSessionId: string(?:, o: \{ simli\?: boolean \} = \{\})?\)[\s\S]{0,300}?await askGrant\((?:o)?\)[\s\S]{0,400}?terminateLiveAgentSession\(liveSessionId, \{ code: "grant_withdrawn_during_mint"/.test(s)
    check("I POSITIVE (RED AT BASE) the WEBSITE door: no row → the claim fails and 503 (no key); then the grant is re-asked → 409; only then the key — and the Simli backup is re-asked the same way",
      dGuarded(embed) && sGuarded(embed) && confirmCloses(embed), { d: dGuarded(embed), s: sGuarded(embed), c: confirmCloses(embed) })
    const base = `const liveSession = await startLiveAgentSession({ brokerageId }, supabase)\n  await bindClaim(ensured.didAgentId, liveSession.ok ? { live_session_id: liveSession.id } : {})\n  return NextResponse.json({ clientKey: keyResult.clientKey })`
    check("I POSITIVE CONTROL the door finder rejects the base shape (key returned whatever the row did) and sees a planted guarded one",
      !dGuarded(base) && dGuarded(`const liveSession = await startLiveAgentSession({ a }, supabase)\n if (!liveSession.ok) { await failClaim("x")\n return NextResponse.json({}, { status: 503 }) }\n const confirmed = await confirmAfterRow(liveSession.id)\n if (!confirmed.ok) return NextResponse.json({}, { status: 409 })\n return NextResponse.json({ clientKey: keyResult.clientKey })`))
  }

  // ═══ §J ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§J P1-2 — the AI presenter is disclosed IN THE FRAME of the four explainer reels, and the director carries the presenter in")
  {
    const geo = await load("lib/remotion/composition-geometry.ts")
    const AI_LINE = String(geo.STUDIO_AI_PRESENTER_DISCLOSURE ?? "AI presenter: a computer-generated face and voice, not a real person and not the agent.")
    const FOUR = ["AgentExplainerReel", "ExplainerAnimReel", "TeammateExplainerReel", "EquityReportReel"]
    const mounts = (s: string) => /<AdPlacementChrome\b[^>]*\bpresenterDisclosure=\{presenterDisclosureOf\(\{ presenter \}\)\}/.test(blankStrings(stripComments(s)))
    const unmounted = FOUR.filter((f) => !mounts(src(`remotion/${f}.tsx`)))
    check("J POSITIVE (RED AT BASE) each of the four explainer reels mounts the burned-in presenter line from its own props", unmounted.length === 0, unmounted)
    check("J POSITIVE CONTROL the mount finder ignores a commented-out mount and sees a live one",
      !mounts(`// <AdPlacementChrome placement={null} presenterDisclosure={presenterDisclosureOf({ presenter })} />`) && mounts(`<AdPlacementChrome placement={null} hiddenFromFrame={COVER + BODY} presenterDisclosure={presenterDisclosureOf({ presenter })} />`))
    let React: any = null, RDS: any = null
    try { React = await import("react"); RDS = await import("react-dom/server") } catch (e) { check("[load] react and react-dom/server", false, String(e)) }
    const burned = (html: string, line: string) => { const m = /<div data-disclosure="presenter"[^>]*>([^<]*)<\/div>/.exec(html); return !!m && m[1].replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&") === line }
    if (React && RDS) {
      const brand = { primaryColor: "#1f4e79", accentColor: "#d4a017", brokerageName: "Harbor Homes (sample)", showEhoMark: true }
      const composed = await Promise.all(FOUR.map(async (id) => {
        const mod = await load(`remotion/${id}.tsx`)
        const C0 = mod?.[id]
        if (typeof C0 !== "function") return { id, on: "absent", off: "absent" }
        const props = { brand, brandColors: brand, agentName: "Sample Agent", title: "How a home sale works", eyebrow: "Explainer", ctaLabel: "Call me", bullets: ["List the home", "Review the offers", "Close the sale"], presenter: { mode: "ai_stock", faceId: "public_amber_casual@avt_PfMblk", voiceId: STOCK, disclosure: AI_LINE } }
        const draw = (p: Row) => { G.__MD2.frame = 45; G.__MD2.config = { width: 1080, height: 1920, fps: 30, durationInFrames: 900 }; try { return RDS.renderToStaticMarkup(React.createElement(C0, p)) } catch (e) { return `RENDER-THREW: ${String((e as Error)?.message ?? e).slice(0, 200)}` } }
        return { id, on: draw(props), off: draw({ ...props, presenter: undefined }) }
      }))
      const bad = composed.filter((c) => !burned(c.on, AI_LINE) || /data-disclosure="presenter"/.test(c.off) || /^(RENDER-THREW|absent)/.test(c.off))
      check("J POSITIVE (RED AT BASE) composed at an early frame, each reel's element tree carries the AI presenter's line as TEXT — and carries none without a presenter",
        bad.length === 0, bad.map((c) => `${c.id}: ${c.on.slice(0, 160)}`))
    }
    const dir = stripComments(src("app/api/cron/director-reel-render/route.ts"))
    const carries = (s: string) => /const stagedPresenter = vmeta\.presenter[\s\S]{0,200}?const inputProps: Record<string, unknown> = \{\s*\.\.\.\(stagedPresenter && typeof stagedPresenter\.mode === "string" \? \{ presenter: stagedPresenter \} : \{\}\),\s*\.\.\.\(\(meta\.input_props \?\? \{\}\)/.test(s)
    check("J POSITIVE (RED AT BASE) the director's render carries the commission's presenter (video_metadata.presenter) into the render props — a props-level presenter still wins",
      carries(dir))
    check("J POSITIVE CONTROL the carry finder rejects the base line (props from provider_metadata only)",
      !carries(`const inputProps: Record<string, unknown> = (meta.input_props ?? {}) as Record<string, unknown>`))
  }

  // ═══ §K ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§K P2-5 — the social version reaches the studio (thumbnail, short link, caption) and the players read the ENDED answer")
  {
    const act = stripComments(src("app/actions/artifact-pdf-actions.ts")), ui = blankComments(src("app/dashboard/marketing/studio/components/artifact-pdf-studio.tsx"), { jsx: true }), prod = stripComments(src("lib/documents/artifact-producer.ts"))
    const action = (s: string) => /export async function getArtifactSocialVariantAction\(/.test(s) && /await artifactSocialVariantFor\(/.test(s.slice(s.indexOf("getArtifactSocialVariantAction")))
    const gated = /export async function getArtifactSocialVariantAction\([\s\S]{0,400}?await writer\(\)/.test(act)
    check("K POSITIVE (RED AT BASE) the server action next to artifactChannelVariantsFor's door answers the social version — async, gated by the same writer check first",
      action(act) && gated, { action: action(act), gated })
    const uiWired = /getArtifactSocialVariantAction\(\{ documentId/.test(ui) && /pieces\??\.thumbnail/.test(ui) && /pieces\??\.shortLink/.test(ui)
    check("K POSITIVE (RED AT BASE) the studio shows it: the button calls the action, and the panel renders the thumbnail and the short link (or why not)", uiWired)
    const pieces = /nonVideoThumbnail\(/.test(prod) && /shortLinkVerdict\(/.test(prod) && /export async function artifactSocialVariantFor\(/.test(prod)
    check("K POSITIVE (RED AT BASE) the producer composes the thumbnail and the short-link verdict into the social version it returns", pieces)
    check("K POSITIVE CONTROL the action finder rejects an unexported, never-called shape", !action(`async function getArtifactSocialVariantAction() { return null }`))
    const players = ["app/components/features/ai-avatar-chat/AgentsWidget.tsx", "app/components/features/ai-avatar-chat/SimliFaceSession.tsx", "app/embed/[publicId]/embed-widget.tsx"]
    const reads = (s: string) => /\.then\(\(j: unknown\) => \{ if \(readLiveSessionEnded\(j\)\) clearInterval\(id\) \}\)/.test(s)
    const unread = players.filter((f) => !reads(blankComments(src(f), { jsx: true })))
    check("K POSITIVE (RED AT BASE) each player's heartbeat reads the ENDED answer through the one reader (readLiveSessionEnded) and stops beating", unread.length === 0, unread)
    check("K POSITIVE CONTROL the heartbeat finder ignores a commented-out reader",
      !reads(blankComments(`// .then((j: unknown) => { if (readLiveSessionEnded(j)) clearInterval(id) })`, { jsx: true })))
    const cm = await load("lib/did/context-markers.ts")
    const read = fnOf(cm, "readLiveSessionEnded")
    check("K POSITIVE the reader says ended only for an ended answer (with its reason) — a plain ok, a probe answer or junk is not ended",
      !!read && read({ ok: true, ended: true, endedReason: "likeness_withdrawn" })?.reason === "likeness_withdrawn" && read({ ok: true }) === null && read(null) === null && read({ ended: "yes" }) === null)
  }

  // ═══ §L ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§L MD2b — the review of MD2: a photo presenter's own grant, the stock face, a retryable check, every page, the teardown said, five frames")
  {
    const AGENT5 = "cccccccc-0000-4000-8000-0000000000d5", AGENT5_USER = "aaaaaaaa-0000-4000-8000-0000000000d5"
    const AGENT6 = "cccccccc-0000-4000-8000-0000000000d6", AGENT6_USER = "aaaaaaaa-0000-4000-8000-0000000000d6"
    const GONE_USER = "aaaaaaaa-0000-4000-8000-0000000000ff"
    const TWIN_5 = "dddddddd-0000-4000-8000-0000000000d5", CLONE_5 = "clone-voice-md2-0005", PHOTO_5 = "https://media.example/agent-five-photo.jpg"
    // AGENT5's presenter is a PHOTO twin: a ready asset with a source photo and NO D-ID avatar id (resolveAgentPresenterMedia →
    // actorId null, avatarImageUrl = the photo — the case lib/video/presenter-media.ts calls renderable). AGENT6 has no avatar.
    const photoWorld = (o: { voiceRevoked?: boolean; didConsent?: boolean; active?: boolean } = {}): MemClient => {
      const m = world({ consents: [consent({ id: "fg-1", face: FACE }), consent({ id: "pv-5", agent: AGENT5, user: AGENT5_USER, voice: CLONE_5, revokedAt: o.voiceRevoked ? at(-1) : null })] })
      m.tables.users.push({ id: AGENT5_USER, brokerage_id: T1, user_type: "agent", first_name: "Photo", last_name: "Agent" }, { id: AGENT6_USER, brokerage_id: T1, user_type: "agent", first_name: "Bare", last_name: "Agent" })
      m.tables.agents.push({ id: AGENT5, user_id: AGENT5_USER, brokerage_id: T1, voice_id: null, is_active: o.active ?? true }, { id: AGENT6, user_id: AGENT6_USER, brokerage_id: T1, voice_id: null, is_active: true })
      m.tables.agent_avatar_assets.push({ id: TWIN_5, agent_id: AGENT5, brokerage_id: T1, did_avatar_id: null, simli_face_id: null, voice_id: CLONE_5, status: "ready", approval_status: "approved", is_default: true, label: "Photo twin", personality: null, greeting: null, avatar_url: PHOTO_5, source_url: `${PHOTO_5}?token=SIMULATED-signed` })
      if (o.didConsent !== false) m.tables.agent_did_consents.push({ id: "dc-5", agent_id: AGENT5, did_consent_id: "SIMULATED-did-consent-5", consent_text: "SIMULATED", status: "verified", verified_at: at(-60), language: "en", source_url: null })
      return m
    }
    const prow = (props: Row, o: Row = {}) => ({ brokerage_id: T1, agent_user_id: AGENT5_USER, composition_id: "AgentTalkingHeadReel", input_props: { avatarVideoUrl: "https://media.example/photo-clip-md2b.mp4", ...props }, used_did_avatar: true, ...o })
    const row = (props: Row, o: Row = {}) => ({ brokerage_id: T1, agent_user_id: AGENT_USER, composition_id: "AgentTalkingHeadReel", input_props: props, used_did_avatar: true, ...o })
    if (refusal) {
      // ── P1-1: the photo presenter ───────────────────────────────────────────────────────────────────────────────────────
      const l1 = await run(() => refusal(photoWorld(), prow({})))
      check("MD2b P1-1 POSITIVE (RED AT BASE) a PHOTO presenter (no D-ID avatar id) with an intact grant — verified on-camera consent, its twin's consent standing — RENDERS (null)",
        l1 === null, l1)
      const l2 = await run(() => refusal(photoWorld({ voiceRevoked: true }), prow({})))
      check("MD2b P1-1 NEGATIVE (RED AT BASE) the same photo twin after its owner WITHDREW the twin's grant is refused TERMINALLY, saying so",
        l2?.terminal === true && /withdr/i.test(String(l2?.reason)), l2)
      const l2b = await run(() => refusal(photoWorld({ voiceRevoked: true }), prow({ narrationVoiceId: STOCK })))
      check("MD2b P1-1 NEGATIVE (RED AT BASE) …even when the clip speaks in a stock voice: the FACE is refused (the twin is one twin), not only its voice",
        l2b?.terminal === true && /face/i.test(String(l2b?.reason)) && /withdr/i.test(String(l2b?.reason)), l2b)
      const l3 = await run(() => refusal(photoWorld({ didConsent: false }), prow({})))
      check("MD2b P1-1 NEGATIVE (RED AT BASE) a photo presenter with NO verified on-camera consent is refused terminally by the gate the D-ID submit asked (requireConsentForVideoAvatarSource), naming what to do",
        l3?.terminal === true && /on-camera consent/i.test(String(l3?.reason)) && /Twin Studio/.test(String(l3?.reason)), l3)
      const l3b = await run(() => refusal(seam(photoWorld({ didConsent: false }), { down: new Set(["agent_did_consents"]) }), prow({})))
      check("MD2b P1-1 NEGATIVE (fail closed) an on-camera consent that cannot be READ holds the render (retryable) — the gate's refusal is not taken as an answer",
        l3b?.terminal === false && /could not be checked/.test(String(l3b?.reason)), l3b)
      const l4 = await run(() => refusal(photoWorld(), prow({}, { agent_user_id: null })))
      check("MD2b P1-1 NEGATIVE (RED AT BASE) an avatar render naming no face AND no agent is refused TERMINALLY with what to do — never held to cycle forever",
        l4?.terminal === true && /no face and no agent/.test(String(l4?.reason)) && /Twin Studio/.test(String(l4?.reason)), l4)
      const l5 = await run(() => refusal(photoWorld({ active: false }), prow({})))
      check("MD2b P1-1 NEGATIVE (RED AT BASE) a photo presenter whose agent LEFT is refused terminally (an agent who left takes their face)",
        l5?.terminal === true && /no longer active/.test(String(l5?.reason)), l5)
      const l6 = await run(() => refusal(photoWorld(), prow({}, { agent_user_id: AGENT6_USER })))
      const l7 = await run(() => refusal(photoWorld(), prow({}, { agent_user_id: GONE_USER })))
      check("MD2b P1-1 NEGATIVE (RED AT BASE) an agent with no avatar at all, and an agent no longer on the account, are refused terminally — each saying what to do",
        l6?.terminal === true && /no avatar set up/.test(String(l6?.reason)) && /Twin Studio/.test(String(l6?.reason)) && l7?.terminal === true && /no longer on this account/.test(String(l7?.reason)), { l6, l7 })
      const l8 = await run(() => refusal(seam(photoWorld(), { down: new Set(["agents"]) }), prow({})))
      const l8b = await run(() => refusal(seam(photoWorld(), { down: new Set(["agent_avatar_assets"]) }), prow({}, { agent_user_id: AGENT6_USER })))
      check("MD2b P1-1 NEGATIVE (fail closed) the agent's record, or their avatar records, unreadable → HELD (retryable), never terminal and never rendered",
        l8?.terminal === false && l8b?.terminal === false, { l8, l8b })
      const l9 = await run(() => refusal(world(), row({ avatarVideoUrl: "https://media.example/legacy.mp4" })))
      const l9b = await run(() => refusal(world({ consents: [consent({ id: "fg-1", face: FACE, revokedAt: at(-1) })] }), row({ avatarVideoUrl: "https://media.example/legacy.mp4" })))
      check("MD2b P1-1 POSITIVE CONTROL an agent whose presenter IS a D-ID avatar id is still judged through resolveLikenessOwnership: intact renders, withdrawn refused",
        l9 === null && l9b?.terminal === true, { l9, l9b })
    }

    // ── P2-1 / P2-2 / P2-5(a): the orchestrator stamps the presenter, and a check that could not run stays retryable ──────────
    if (enqueue && refusal) {
      const staged = (): Row => ({ id: STAGED, brokerage_id: T1, composition_id: "ListingSectionReel", agent_user_id: AGENT_USER, entity_type: "listing_presentation", entity_id: PRES, render_status: "queued", used_did_avatar: false, used_voiceover: false,
        input_props: { title: "Your home's value", bullets: ["Three nearby sales"], agentName: "Sample Agent", brand: { primaryColor: "#1f4e79", accentColor: "#d4a017", brokerageName: "Harbor Homes (sample)" } }, living_kind: null, facts_key: null, facts: null })
      const project = (face: string | null, vmeta: Row = {}): Row => ({ id: PROJ, brokerage_id: T1, agent_id: AGENT, video_url: "https://media.example/did-clip-md2b.mp4", provider_metadata: { target_composition_id: "ListingSectionReel", target_render_id: STAGED },
        video_metadata: vmeta, provider_avatar_id: face, provider_voice_id: face ? STOCK : null, video_type: "presentation_chapter", duration_seconds: 12 })
      const revoked = () => [consent({ id: "fg-1", face: FACE, revokedAt: at(-1) })]
      const sW = world({ consents: revoked(), renders: [staged()], extra: { ai_video_projects: [project(null, { presenter: { mode: "ai_stock" } })] } })
      const p1 = await run(() => enqueue(PROJ, sW))
      const sp = rr(sW, STAGED)
      const d1 = await run(() => refusal(sW, sp ?? {}))
      check("MD2b P2-1 POSITIVE (RED AT BASE) an IN-FLIGHT director STOCK clip (no face recorded, commissioned ai_stock) is staged as the stock presenter and the door admits it — the agent's withdrawn twin is not asked",
        p1?.ok === true && sp?.input_props?.presenter?.mode === "ai_stock" && d1 === null, { p1, presenter: sp?.input_props?.presenter, d1 })
      const tW = world({ consents: revoked(), renders: [staged()], extra: { ai_video_projects: [project(null)] } })
      await run(() => enqueue(PROJ, tW))
      const d2 = await run(() => refusal(tW, rr(tW, STAGED) ?? {}))
      check("MD2b P2-1 POSITIVE CONTROL the same clip NOT commissioned as stock is still judged on the agent's face — withdrawn → refused (the stock rule waves no twin through)",
        d2?.terminal === true, d2)
      check("MD2b P2-5 POSITIVE (RED AT BASE) every D-ID clip the orchestrator merges is staged with its presenter — a twin clip as `twin`, so the frame says it is AI",
        rr(tW, STAGED)?.input_props?.presenter?.mode === "twin", rr(tW, STAGED)?.input_props?.presenter)
      const okW = world({ renders: [staged()], extra: { ai_video_projects: [project(FACE)] } })
      const flags = { down: new Set<string>(["agent_voice_consents"]) }
      const downW = seam(okW, flags)
      const p2 = await run(() => enqueue(PROJ, downW))
      const s2 = rr(okW, STAGED)
      check("MD2b P2-2 POSITIVE (RED AT BASE) a grant check that could NOT RUN when the clip finished does not lose the composite: the clip is merged into its render, named (likenessId)",
        p2?.ok === true && s2?.used_did_avatar === true && s2?.input_props?.likenessId === FACE, { p2, s2: s2 && { a: s2.used_did_avatar, l: s2.input_props?.likenessId } })
      const h1 = await run(() => refusal(downW, s2 ?? {}))
      flags.down.clear()
      const h2 = await run(() => refusal(downW, s2 ?? {}))
      check("MD2b P2-2 NEGATIVE (fail closed) …and the render door still asks before any frame: unreadable → held (failed, the bounded requeue retries); readable and intact → renders",
        h1?.terminal === false && h2 === null, { h1, h2 })
      const xW = world({ consents: revoked(), renders: [staged()], extra: { ai_video_projects: [project(FACE)] } })
      const p3 = await run(() => enqueue(PROJ, xW))
      check("MD2b P2-2 POSITIVE CONTROL a TERMINAL refusal still queues nothing (only the could-not-run case moved)",
        p3?.ok === false && rr(xW, STAGED)?.used_did_avatar === false, p3)
    }

    // ── P2-1 (cancel) / P2-3: the cancel agrees with the door, and reads each state, every page ─────────────────────────────
    if (cancel) {
      const r = (id: string, owner: string, props: Row, o: Row = {}): Row => ({ id, brokerage_id: T1, composition_id: "AgentTalkingHeadReel", agent_user_id: owner, render_status: "queued", used_did_avatar: true, used_voiceover: false, input_props: props, ...o })
      const mS = world({ renders: [r("r-stock", AGENT_USER, { avatarVideoUrl: "https://media.example/s.mp4", presenter: { mode: "ai_stock" } }), r("r-twin", AGENT_USER, { avatarVideoUrl: "https://media.example/t.mp4", presenter: { mode: "twin" } })] })
      await run(() => cancel(mS, { brokerageId: T1, ownerUserIds: [AGENT_USER], likenessIds: [FACE], revokedByUserId: AGENT_USER, reason: "SIMULATED face withdrawal" }))
      const mA = world({ renders: [r("r-stock", AGENT_USER, { avatarVideoUrl: "https://media.example/s.mp4", presenter: { mode: "ai_stock" } })] })
      await run(() => cancel(mA, { brokerageId: T1, ownerUserIds: [AGENT_USER], allOfOwners: true, revokedByUserId: AGENT_USER, reason: "SIMULATED departure" }))
      check("MD2b P2-1 POSITIVE (RED AT BASE) the cancel agrees with the door: the owner's face withdrawal cancels their unlabeled TWIN render and leaves their STOCK-presented one (never their face) — an agent leaving still takes both",
        rr(mS, "r-twin")?.render_status === "cancelled" && rr(mS, "r-stock")?.render_status === "queued" && rr(mA, "r-stock")?.render_status === "cancelled",
        { twin: rr(mS, "r-twin")?.render_status, stock: rr(mS, "r-stock")?.render_status, departed: rr(mA, "r-stock")?.render_status })
      const mV = world({ renders: [r("r-stock-vo", AGENT_USER, { avatarVideoUrl: "https://media.example/s.mp4", presenter: { mode: "ai_stock" } }, { used_voiceover: true }), r("r-stock-silent", AGENT_USER, { avatarVideoUrl: "https://media.example/s2.mp4", presenter: { mode: "ai_stock" } })] })
      await run(() => cancel(mV, { brokerageId: T1, ownerUserIds: [AGENT_USER], voiceIds: [CLONE], revokedByUserId: AGENT_USER, reason: "SIMULATED voice withdrawal" }))
      check("MD2b P2-1 POSITIVE CONTROL the stock exemption is the FACE only: the owner's VOICE withdrawal still cancels their unlabeled stock-presented render that carries a voiceover (the door's voice check asks it) — and not one with no voiceover",
        rr(mV, "r-stock-vo")?.render_status === "cancelled" && rr(mV, "r-stock-silent")?.render_status === "queued",
        { vo: rr(mV, "r-stock-vo")?.render_status, silent: rr(mV, "r-stock-silent")?.render_status })
      const pad = (i: number) => String(i).padStart(5, "0")
      const failedFirst = [...Array.from({ length: 2100 }, (_, i) => r(`f-${pad(i)}`, AGENT2_USER, { title: "A plain reel" }, { render_status: "failed", used_did_avatar: false })), r("q-late", AGENT_USER, { avatarVideoUrl: "https://media.example/late.mp4", likenessId: FACE })]
      const mC = world({ renders: failedFirst })
      const c1 = await run(() => cancel(mC, { brokerageId: T1, ownerUserIds: [AGENT_USER], likenessIds: [FACE], revokedByUserId: AGENT_USER, reason: "SIMULATED face withdrawal" }))
      check("MD2b P2-3 NEGATIVE (RED AT BASE) 2,100 failed renders read first no longer hide the QUEUED render that was about to play the withdrawn face — it is cancelled",
        rr(mC, "q-late")?.render_status === "cancelled" && (c1?.cancelled ?? []).includes("q-late"), { st: rr(mC, "q-late")?.render_status, errors: c1?.errors })
      const many = Array.from({ length: 2500 }, (_, i) => r(`q-${pad(i)}`, AGENT2_USER, { avatarVideoUrl: "https://media.example/m.mp4", likenessId: FACE }))
      const mP = world({ renders: many })
      const c2 = await run(() => cancel(mP, { brokerageId: T1, ownerUserIds: [AGENT_USER], likenessIds: [FACE], revokedByUserId: AGENT_USER, reason: "SIMULATED face withdrawal" }))
      const got = (c2?.cancelled ?? []) as string[]
      check("MD2b P2-3 POSITIVE (RED AT BASE) 2,500 queued renders naming the face — past one page and past the old cap — are ALL cancelled, each once (the page boundary neither drops nor repeats a row), no error",
        got.length === 2500 && new Set(got).size === 2500 && (mP.tables.remotion_composition_renders ?? []).every((x) => x.render_status === "cancelled") && (c2?.errors ?? []).length === 0,
        { n: got.length, uniq: new Set(got).size, errors: c2?.errors })
    }

    // ── P2-4: withdrawMyTwinGrant says what its teardown did ─────────────────────────────────────────────────────────────
    const studio = await load("app/actions/twin-studio.ts")
    const withdrawAction = fnOf(studio, "withdrawMyTwinGrant")
    check("[load] app/actions/twin-studio.ts withdrawMyTwinGrant", !!withdrawAction)
    if (withdrawAction) {
      const LS = "a0000000-0000-4000-8000-0000000000b1"
      const flags = { down: new Set<string>(["live_agent_sessions"]) }
      const m = world({ consents: [consent({ id: "fg-1", face: FACE })], sessions: [session(LS, AGENT, { likeness_id: FACE, twin_id: TWIN })] })
      G.__MD2.mem = seam(m, flags)
      G.__MD2.write = { userId: AGENT_USER, actorUserId: AGENT_USER, agentId: AGENT, brokerageId: T1, userType: "agent", isImpersonating: false, impersonatorUserId: null, readOnly: false }
      const w1 = await run(() => withdrawAction({ twinId: TWIN }))
      check("MD2b P2-4 NEGATIVE (RED AT BASE) the first click withdraws the grant but its teardown is refused: the answer says the grant is withdrawn AND that ending what used it was refused — never 'withdrawn everywhere' with the session still on screen",
        w1?.ok === false && w1?.withdrawn === 1 && /withdrawn/.test(String(w1?.error)) && /refused/.test(String(w1?.error)) && /A task was written/.test(String(w1?.error)) && ls(m, LS)?.status === "active" && !!(m.tables.agent_voice_consents ?? []).find((x) => x.id === "fg-1")?.revoked_at, { w1, st: ls(m, LS)?.status })
      flags.down.clear()
      const w2 = await run(() => withdrawAction({ twinId: TWIN }))
      check("MD2b P2-4 POSITIVE (RED AT BASE) the second click re-runs the teardown and SAYS what it did — the session ended (1), already withdrawn — never 'There was no active grant to withdraw.'",
        w2?.ok === true && w2?.withdrawn === 0 && w2?.ended?.liveSessions === 1 && /already withdrawn/.test(String(w2?.message)) && /1 open session\(s\) ended/.test(String(w2?.message)) && ls(m, LS)?.status === "ended" && !/no active grant/.test(JSON.stringify(w2)),
        { w2, st: ls(m, LS)?.status })
      const mT = world({ consents: [consent({ id: "fg-1", face: FACE })], sessions: [session(LS, AGENT, { likeness_id: FACE, twin_id: TWIN })] })
      G.__MD2.mem = seam(mT, { down: new Set(["live_agent_sessions", "tasks"]) })
      const w4 = await run(() => withdrawAction({ twinId: TWIN }))
      check("MD2b P2-4 NEGATIVE (RED AT BASE) when the task asking a person to finish could not be written either, the answer says so — a refused insert is never claimed as a written task",
        w4?.ok === false && /could not be written either/.test(String(w4?.error)) && !/A task was written/.test(String(w4?.error)), w4)
      const m2 = world({ consents: [consent({ id: "fg-1", face: FACE })] })
      G.__MD2.mem = m2
      const w3 = await run(() => withdrawAction({ twinId: TWIN_2 }))
      check("MD2b P2-4 POSITIVE CONTROL a twin whose face NO grant ever named is not reported as a re-run teardown (the honest pre-ledger answer stands)",
        w3?.ok === false && /before grants were recorded/.test(String(w3?.error)) && !w3?.ended, w3)
      G.__MD2.write = null
    }

    // ── P2-5: the five avatar compositions burn the presenter line into the frame ─────────────────────────────────────────
    let React: any = null, RDS: any = null
    try { React = await import("react"); RDS = await import("react-dom/server") } catch (e) { check("[load] react and react-dom/server", false, String(e)) }
    const geo = await load("lib/remotion/composition-geometry.ts")
    const TWIN_LINE = String(geo.PRESENTER_DISCLOSURE_WHEN_UNSTATED ?? "AI presenter: a computer-generated face and voice.")
    const lineOf = (html: string): string | null => { const mm = /<div data-disclosure="presenter"[^>]*>([^<]*)<\/div>/.exec(html); return mm ? mm[1].replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&") : null }
    check("MD2b P2-5 POSITIVE CONTROL the frame reader finds the line only as the presenter layer's own text (a bare string or another layer is not it)",
      lineOf(`<div data-disclosure="presenter" style="x">${TWIN_LINE}</div>`) === TWIN_LINE && lineOf(`<p>${TWIN_LINE}</p>`) === null && lineOf(`<div data-layer="fill">${TWIN_LINE}</div>`) === null)
    if (React && RDS) {
      const brand = { primaryColor: "#1f4e79", accentColor: "#d4a017", brokerageName: "Harbor Homes (sample)", showEhoMark: true }
      const clip = "https://media.example/did-clip-md2b.mp4"
      const slide = { kind: "title", slideNumber: 1, totalSlides: 3, title: "Your buying plan", body: ["Search", "Offer", "Close"], avatarVideoUrl: clip, avatarStartFrame: 0, avatarEndFrame: 300, agentPhotoUrl: null, agentName: "Sample Agent", brand }
      const durPM = 900
      const cases: Array<{ id: string; file: string; props: Row; frame: number; dur: number; w?: number; h?: number }> = [
        { id: "BuyerConsultationSlide", file: "BuyerConsultationSlide", props: slide, frame: 45, dur: 300, w: 1920, h: 1080 },
        { id: "ListingPresentationSlide", file: "ListingPresentationSlide", props: slide, frame: 45, dur: 300, w: 1920, h: 1080 },
        { id: "ListingPresentationSlide (deck)", file: "ListingPresentationSlide", props: { ...slide, layout: "deck_columns", eyebrow: "Discovery" }, frame: 45, dur: 300, w: 1920, h: 1080 },
        { id: "ListingSectionReel", file: "ListingSectionReel", props: { sectionKey: "intro", title: "Why list with us", bullets: ["Pricing", "Marketing"], agentName: "Sample Agent", avatarVideoUrl: clip, brand }, frame: 45, dur: 300, w: 1920, h: 1080 },
        { id: "ComingSoonReel", file: "ComingSoonReel", props: { address: "12 Harbor Way", cityState: "Destin, FL", whenString: "Next week", agentName: "Sample Agent", avatarVideoUrl: clip, brand }, frame: 350, dur: 360, w: 1080, h: 1080 },
        { id: "PartnersMeetingReel", file: "PartnersMeetingReel", props: { weekLabel: "Week of Dec 21", cards: [{ value: "3", label: "Listings won", kind: "team" }], oneAsk: "Call the two warm sellers", agentName: "Ava (AI assistant)", avatarVideoUrl: clip, agentPhotoUrl: null, brand }, frame: 200, dur: durPM },
      ]
      const drawAt = (C0: any, p: Row, frame: number, dur: number, w = 1080, h = 1920): string => {
        G.__MD2.frame = frame; G.__MD2.config = { width: w, height: h, fps: 30, durationInFrames: dur }
        try { return RDS.renderToStaticMarkup(React.createElement(C0, p)) } catch (e) { return `RENDER-THREW: ${String((e as Error)?.message ?? e).slice(0, 200)}` }
      }
      const composed = await Promise.all(cases.map(async (c) => {
        const mod = await load(`remotion/${c.file}.tsx`)
        const C0 = mod?.[c.file]
        if (typeof C0 !== "function") return { id: c.id, on: "absent", off: "absent", end: "absent" }
        return { id: c.id, on: drawAt(C0, { ...c.props, presenter: { mode: "twin" } }, c.frame, c.dur, c.w, c.h), off: drawAt(C0, c.props, c.frame, c.dur, c.w, c.h),
          end: c.id === "PartnersMeetingReel" ? drawAt(C0, { ...c.props, presenter: { mode: "twin" } }, c.dur - 5, c.dur, c.w, c.h) : "" }
      }))
      const bad = composed.filter((c) => lineOf(c.on) !== TWIN_LINE || lineOf(c.off) !== null || /^(RENDER-THREW|absent)/.test(c.off))
      check("MD2b P2-5 POSITIVE (RED AT BASE) composed, each of the five avatar compositions (both slide layouts) carries the AI presenter's line in the frame as TEXT — and none without a presenter",
        bad.length === 0, bad.map((c) => `${c.id}: on=${c.on.slice(0, 120)} | off=${c.off.slice(0, 80)}`))
      const pmEnd = composed.find((c) => c.id === "PartnersMeetingReel")?.end ?? "absent"
      check("MD2b P2-5 NEGATIVE the line stops at the end card (the end card is the brand's, and carries its own disclosure)",
        !/^(RENDER-THREW|absent)/.test(pmEnd) && lineOf(pmEnd) === null, pmEnd.slice(0, 160))
      const full = await load("remotion/FullListingPresentation.tsx")
      const fullSrc = stripComments(src("remotion/FullListingPresentation.tsx"))
      const fullHtml = typeof full?.FullListingPresentation === "function"
        ? drawAt(full.FullListingPresentation, { chapters: [{ title: "Intro", src: "https://media.example/chapter-1.mp4", durationSeconds: 20 }], frontCard: { title: "12 Harbor Way" }, backCard: null, cta: { headline: "Let's talk" }, agentName: "Sample Agent", agentPhotoUrl: "https://media.example/agent.jpg", brand }, 10, 900, 1920, 1080)
        : "absent"
      check("MD2b P2-5 POSITIVE FullListingPresentation shows NO AI presenter of its own: its cards pass avatarVideoUrl={null} (the agent's real photo) and its chapters are finished chapter files whose own frames carry the line — so it is not labeled AI",
        /avatarVideoUrl=\{null\}/.test(fullSrc) && !/avatarVideoUrl=\{props\./.test(fullSrc) && !/^(RENDER-THREW|absent)/.test(fullHtml) && lineOf(fullHtml) === null, fullHtml.slice(0, 200))
    }
    const pm = stripComments(src("lib/intelligence/partners-meeting.ts"))
    const stages = (x: string) => /props\.presenter = \{ mode: identity\.kind === "agent" \? "twin" : "ai_stock" \}/.test(x) && /if \(identity\.expressiveAvatarId\) props\.likenessId = identity\.expressiveAvatarId/.test(x) && /\.\.\.\(agentFronted \? \{ agentUserId: p\.agentUserId \} : \{\}\)/.test(x)
    check("MD2b P2-5 POSITIVE (RED AT BASE) the Partners' Meeting producer stages its presenter (the AI assistant as ai_stock, the agent as twin), names the assistant's V4 face, and names the agent who fronts it",
      stages(pm))
    check("MD2b P2-5 POSITIVE CONTROL the producer finder rejects the producer without the stamp, and a commented-out stamp",
      !stages(pm.replace(/props\.presenter = /, "props.presenterX = ")) && !stages(stripComments(`// props.presenter = { mode: identity.kind === "agent" ? "twin" : "ai_stock" }`)))
    if (refusal) {
      const a1 = await run(() => refusal(world(), { brokerage_id: T1, agent_user_id: null, composition_id: "PartnersMeetingReel", input_props: { avatarVideoUrl: "https://media.example/pm.mp4", presenter: { mode: "ai_stock" } }, used_did_avatar: true }))
      const a2 = await run(() => refusal(world(), { brokerage_id: T1, agent_user_id: null, composition_id: "PartnersMeetingReel", input_props: { avatarVideoUrl: "https://media.example/pm.mp4", presenter: { mode: "twin" } }, used_did_avatar: true }))
      check("MD2b P2-5 POSITIVE (RED AT BASE) the assistant-presented show (no agent on the row) is admitted at the door — the assistant is nobody's face — while a twin-presented row naming no agent is refused terminally",
        a1 === null && a2?.terminal === true, { a1, a2 })
    }
  }

  // ═══ §M ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§M MD2c — the withdrawal answers every error it returned; a refused read holds; the clip's own photo is judged; a hold outlasts an outage and ends by name")
  {
    // ── P1-2 (the answer half): withdrawMyTwinGrant, driven ──────────────────────────────────────────────────────────────
    // The live refusal (read-only fact, 2026-12-23): public.tasks.assigned_to_agent_id is uuid NOT NULL, and the withdrawal's
    // task inserts name no assignee — so every request to a person is refused live until lane TR2c gives them one.
    const NOT_NULL = { message: 'null value in column "assigned_to_agent_id" of relation "tasks" violates not-null constraint', code: "23502" }
    const studio = await load("app/actions/twin-studio.ts")
    const withdrawAction = fnOf(studio, "withdrawMyTwinGrant")
    check("[load] app/actions/twin-studio.ts withdrawMyTwinGrant (MD2c)", !!withdrawAction)
    const writeCtx = { userId: AGENT_USER, actorUserId: AGENT_USER, agentId: AGENT, brokerageId: T1, userType: "agent", isImpersonating: false, impersonatorUserId: null, readOnly: false }
    const twinWorld = (sessions: Row[] = []) => world({ twinVoice: CLONE_2, consents: [consent({ id: "vc-m", face: FACE, voice: CLONE_2 })], sessions })
    const press = async (svc: MemClient) => { G.__MD2.mem = svc; G.__MD2.write = writeCtx; try { return await run(() => withdrawAction({ twinId: TWIN })) } finally { G.__MD2.write = null } }
    const said = (r: any) => String(r?.error ?? r?.message ?? "")
    // THE FINDER: honest about an unrecorded request = never "withdrawn everywhere", says nobody was asked to delete the voice
    // and face at the provider, says a second press will not do it, and names who must (support).
    const honestUnrecorded = (r: any) => r?.ok === false && !/withdrawn everywhere/.test(said(r)) && /nobody has been asked to delete this twin's voice and face at the provider/.test(said(r))
      && /pressing Withdraw again will not do it/.test(said(r)) && /Contact support/.test(said(r))
    check("MD2c P1-2 POSITIVE CONTROL the answer finder rejects both old answers: 'withdrawn everywhere' over an unrecorded task, and 'press Withdraw again' for a task a second press cannot write",
      !honestUnrecorded({ ok: true, message: "Your twin grant is withdrawn everywhere — 0 open session(s) ended and 0 queued render(s) cancelled." })
      && !honestUnrecorded({ ok: false, error: "Your twin grant was withdrawn, so nothing new may use it — 0 open session(s) ended, but ending the rest was refused (x). The task asking a person to finish it could not be written either — press Withdraw again in a moment." }))
    if (withdrawAction) {
      const m1 = twinWorld()
      const r1 = await press(seam(m1, { failInsert: new Set(["tasks"]), insertError: NOT_NULL }))
      check("MD2c P1-2 NEGATIVE (RED AT BASE) every request to a person refused (the live NOT NULL), teardown clean: never 'withdrawn everywhere' — nobody has been asked to delete the voice and face at the provider, the refusal is quoted, support is named, and no second press is offered",
        honestUnrecorded(r1) && /assigned_to_agent_id/.test(said(r1)) && !/press Withdraw again to try/i.test(said(r1))
        && !!(m1.tables.agent_voice_consents ?? []).find((x) => x.id === "vc-m")?.revoked_at && (m1.tables.tasks ?? []).length === 0, JSON.stringify(r1).slice(0, 800))
      const m2 = twinWorld()
      const r2 = await press(seam(m2, { down: new Set(["narration_cache"]) }))
      check("MD2c P1-2 NEGATIVE (RED AT BASE) a refused narration-cache purge is in the answer — never 'withdrawn everywhere' — as not done by a second press, naming who finishes it (the person its written task asks)",
        r2?.ok === false && /narration cache not purged/.test(said(r2)) && /pressing Withdraw again will not do it/.test(said(r2)) && /A task was written for a person to finish it/.test(said(r2))
        && !/withdrawn everywhere/.test(said(r2)) && (m2.tables.tasks ?? []).length > 0, JSON.stringify(r2).slice(0, 800))
      const LSM = "a0000000-0000-4000-8000-0000000000c3"
      const m3 = twinWorld([session(LSM, AGENT, { likeness_id: FACE, twin_id: TWIN, voice_id: CLONE_2 })])
      const flags3 = { down: new Set<string>(["live_agent_sessions"]), failInsert: new Set(["tasks"]), insertError: NOT_NULL }
      const r3 = await press(seam(m3, flags3))
      check("MD2c P1-2 NEGATIVE (RED AT BASE) the teardown AND its task refused: 'press Withdraw again' is offered ONLY for the teardown, and the unrecorded requests are said as not done by a second press, with who must finish them",
        r3?.ok === false && /press Withdraw again to try that part again/i.test(said(r3)) && honestUnrecorded(r3) && ls(m3, LSM)?.status === "active",
        JSON.stringify({ st: ls(m3, LSM)?.status, honest: honestUnrecorded(r3), tail: said(r3).slice(-420) }))
      flags3.down.clear()
      const r3b = await press(seam(m3, flags3))
      check("MD2c P1-2 POSITIVE the second press does what it was offered for — the session ends — and does not claim 'withdrawn everywhere'",
        ls(m3, LSM)?.status === "ended" && /already withdrawn/.test(said(r3b)) && !/withdrawn everywhere/.test(said(r3b)), JSON.stringify(r3b).slice(0, 400))
      const m4 = twinWorld()
      const r4 = await press(m4)
      check("MD2c P1-2 POSITIVE (RED AT BASE) every step recorded: 'withdrawn everywhere', saying the provider deletion is with a person (its tasks were written)",
        r4?.ok === true && /withdrawn everywhere/.test(said(r4)) && /task\(s\) were written/.test(said(r4)) && (m4.tables.tasks ?? []).length > 0, JSON.stringify(r4).slice(0, 400))
    }

    // ── P2-b / P2-d: the photo presenter's door ──────────────────────────────────────────────────────────────────────────
    const AG5 = "cccccccc-0000-4000-8000-0000000000f5", AG5U = "aaaaaaaa-0000-4000-8000-0000000000f5"
    const P5 = "https://media.example/agent-f5-photo.jpg", P7 = "https://media.example/agent-f5-new-default.jpg"
    const T5 = "dddddddd-0000-4000-8000-0000000000f5", T7 = "dddddddd-0000-4000-8000-0000000000f7", V5 = "clone-voice-md2c-0005"
    const STG = "bbbbbbbb-0000-4000-8000-0000000000f2", PRJ = "bbbbbbbb-0000-4000-8000-0000000000f3"
    const reel = { hook: "Your home, priced right", agentName: "Photo Agent", caption: "Three nearby sales", brand: { primaryColor: "#1f4e79", accentColor: "#d4a017", brokerageName: "Harbor Homes (sample)" } }
    // AG5's photo twin T5 (photo P5, cloned voice V5, no D-ID face). `newDefault`: the agent has since made photo P7 the default.
    const pw = (o: { revoked?: boolean; newDefault?: boolean; dropOld?: boolean; renders?: Row[]; projects?: Row[] } = {}): MemClient => {
      const m = world({ consents: [consent({ id: "fg-1", face: FACE }), consent({ id: "pv-f5", agent: AG5, user: AG5U, voice: V5, revokedAt: o.revoked ? at(-1) : null })], renders: o.renders ?? [], extra: { ai_video_projects: o.projects ?? [] } })
      m.tables.users.push({ id: AG5U, brokerage_id: T1, user_type: "agent", first_name: "Photo", last_name: "Agent" })
      m.tables.agents.push({ id: AG5, user_id: AG5U, brokerage_id: T1, voice_id: null, is_active: true })
      if (!o.dropOld) m.tables.agent_avatar_assets.push({ id: T5, agent_id: AG5, brokerage_id: T1, did_avatar_id: null, simli_face_id: null, voice_id: V5, status: "ready", approval_status: "approved", is_default: !o.newDefault, label: "Photo twin", personality: null, greeting: null, avatar_url: P5, source_url: `${P5}?token=SIMULATED-signed` })
      if (o.newDefault) m.tables.agent_avatar_assets.push({ id: T7, agent_id: AG5, brokerage_id: T1, did_avatar_id: null, simli_face_id: null, voice_id: STOCK, status: "ready", approval_status: "approved", is_default: true, label: "New photo", personality: null, greeting: null, avatar_url: P7, source_url: `${P7}?token=SIMULATED-signed-2` })
      m.tables.agent_did_consents.push({ id: "dc-f5", agent_id: AG5, did_consent_id: "SIMULATED-did-consent-f5", consent_text: "SIMULATED", status: "verified", verified_at: at(-60), language: "en", source_url: null })
      return m
    }
    const prow = (props: Row = {}) => ({ brokerage_id: T1, agent_user_id: AG5U, composition_id: "AgentTalkingHeadReel", input_props: { ...reel, avatarVideoUrl: "https://media.example/photo-clip-md2c.mp4", ...props }, used_did_avatar: true })
    if (refusal) {
      const mb = pw()
      const sb = seam(mb, { downOnce: { agent_avatar_assets: 1 } })
      G.__MD2.mem = sb
      const b1 = await run(() => refusal(sb, prow()))
      check("MD2c P2-b NEGATIVE (RED AT BASE) ONE refused avatar-asset read (the presenter resolver's) HOLDS the photo video (retryable) — never the terminal 'no avatar set up'",
        b1?.terminal === false && /could not be checked/.test(String(b1?.reason)) && !/no avatar set up/.test(String(b1?.reason)), b1)
      const b1b = await run(() => refusal(sb, prow()))
      check("MD2c P2-b POSITIVE the next try, the read answering, renders it (null)", b1b === null, b1b)
      const b2 = await run(() => refusal(pw({ dropOld: true }), prow()))
      check("MD2c P2-b POSITIVE CONTROL an agent who really has no avatar (every read answering) is still terminal, saying what to do", b2?.terminal === true && /no avatar set up/.test(String(b2?.reason)), b2)
    }
    const air = await load("lib/kernel/agent-identity-resolver.ts")
    const resolveAgent = fnOf(air, "resolveUserIdToAgentRecord")
    check("[load] lib/kernel/agent-identity-resolver.ts resolveUserIdToAgentRecord", !!resolveAgent)
    if (resolveAgent) {
      const AG8 = "cccccccc-0000-4000-8000-0000000000f8", AG8U = "aaaaaaaa-0000-4000-8000-0000000000f8", AG9U = "aaaaaaaa-0000-4000-8000-0000000000f9"
      const mr = world()
      mr.tables.agents.push({ id: AG8, user_id: AG8U, brokerage_id: T1, voice_id: null, is_active: true })
      G.__MD2.mem = seam(mr, { downOnce: { agents: 1 } })
      const rep1: { error?: string } = {}
      const a1 = await run(() => resolveAgent(AG8U, T1, rep1))
      const a2 = await run(() => resolveAgent(AG8U, T1))
      check("MD2c P2-b NEGATIVE (RED AT BASE) the identity resolver REPORTS a refused read and does not CACHE it: the next call, the read answering, finds the agent",
        a1 === null && !!rep1.error && a2 === AG8, { a1, rep1, a2 })
      const rep2: { error?: string } = {}
      const a3 = await run(() => resolveAgent(AG9U, T1, rep2))
      check("MD2c P2-b POSITIVE CONTROL a user with no agent row is still null with nothing reported (a real 'no agent', not a refusal)", a3 === null && !rep2.error, { a3, rep2 })
    }
    const geoM = await load("lib/remotion/composition-geometry.ts")
    check("MD2c P2-d POSITIVE (RED AT BASE) the recorded photo is the bare url — the signed token and fragment are never stored or compared",
      geoM.bareMediaUrl?.(`${P5}?token=SIMULATED-signed`) === P5 && geoM.bareMediaUrl?.(`${P5}#x`) === P5 && geoM.bareMediaUrl?.("  ") === null)
    if (refusal) {
      const d1 = await run(() => refusal(pw({ revoked: true, newDefault: true }), prow({ likenessSource: P5 })))
      check("MD2c P2-d NEGATIVE (RED AT BASE) a clip made from the photo twin that was then WITHDRAWN — while the agent's default photo changed — is refused on THAT photo (likenessSource), terminally",
        d1?.terminal === true && /withdr/.test(String(d1?.reason)), d1)
      const d2 = await run(() => refusal(pw({ newDefault: true }), prow({ likenessSource: P5 })))
      check("MD2c P2-d POSITIVE the same recorded photo with its twin's grant intact renders (null): the new default is not what it is judged on", d2 === null, d2)
      const d3 = await run(() => refusal(pw({ newDefault: true, dropOld: true }), prow({ likenessSource: P5 })))
      check("MD2c P2-d NEGATIVE (RED AT BASE) a clip whose photo is no longer one of the agent's avatars (its twin removed) is refused terminally, saying so",
        d3?.terminal === true && /no longer one of the agent's (avatars|face records)/.test(String(d3?.reason)), d3)
      const d4 = await run(() => refusal(pw({ revoked: true, newDefault: true }), prow()))
      check("MD2c P2-d POSITIVE CONTROL a legacy clip with NOTHING recorded is judged as before, on the agent's current photo (the stated blind spot) — it renders here", d4 === null, d4)
    }
    if (enqueue && refusal) {
      const stagedF5 = (): Row => ({ id: STG, brokerage_id: T1, composition_id: "AgentTalkingHeadReel", agent_user_id: AG5U, entity_type: null, entity_id: null, render_status: "queued", used_did_avatar: false, used_voiceover: false, input_props: { ...reel }, living_kind: null, facts_key: null, facts: null })
      const projF5 = (meta: Row): Row => ({ id: PRJ, brokerage_id: T1, agent_id: AG5, video_url: "https://media.example/photo-clip-md2c.mp4", provider_metadata: { target_composition_id: "AgentTalkingHeadReel", target_render_id: STG, ...meta },
        video_metadata: {}, provider_avatar_id: null, provider_voice_id: V5, video_type: "talking_head", duration_seconds: 12 })
      const mo = pw({ revoked: true, newDefault: true, renders: [stagedF5()], projects: [projF5({ presenter_source: P5 })] })
      const o1 = await run(() => enqueue(PRJ, mo))
      check("MD2c P2-d NEGATIVE (RED AT BASE) the orchestrator names a photo clip by the photo its submit recorded (presenter_source) and asks it BEFORE queueing: withdrawn twin + new default photo → no avatar render queued",
        o1?.ok === false && rr(mo, STG)?.used_did_avatar === false, { o1, staged: rr(mo, STG)?.input_props?.likenessSource ?? null })
      const mo2 = pw({ newDefault: true, renders: [stagedF5()], projects: [projF5({ presenter_source: P5 })] })
      const o2 = await run(() => enqueue(PRJ, mo2))
      const o2door = await run(() => refusal(mo2, rr(mo2, STG) ?? {}))
      check("MD2c P2-d POSITIVE (RED AT BASE) an intact photo clip is merged and STAMPED with the photo it was made from (likenessSource), and the door admits it",
        o2?.ok === true && rr(mo2, STG)?.input_props?.likenessSource === P5 && rr(mo2, STG)?.used_did_avatar === true && o2door === null, { o2, src: rr(mo2, STG)?.input_props?.likenessSource, o2door })
    }
    const ats = stripComments(src("lib/video/avatar-track-submit.ts")), drr = stripComments(src("app/api/cron/director-reel-render/route.ts"))
    const recordsPhoto = (x: string) => /!presenter\.actorId && presenter\.avatarImageUrl \?/.test(x) && /presenter_source:[^\n]*?\(await import\("@\/lib\/remotion\/composition-geometry"\)\)\.bareMediaUrl\(presenter\.avatarImageUrl\)/.test(x)
    check("MD2c P2-d POSITIVE (RED AT BASE) both D-ID submits whose clips the orchestrator merges record WHICH photo the clip was made from (presenter_source, the bare url) — read from source",
      recordsPhoto(ats) && recordsPhoto(drr))
    check("MD2c P2-d POSITIVE CONTROL the submit finder rejects a submit that stores the signed url unbared, and one that records only the face id",
      !recordsPhoto(ats.replace(/\.bareMediaUrl\(presenter\.avatarImageUrl\)/g, "")) && !recordsPhoto("provider_avatar_id: presenter.actorId ?? null"))

    // ── CONSENT (owner ruling 2026-12-23): the agent withdraws their own photo-presenter on-camera consent ──────────────────
    // agent_did_consents gains revoked_at / revoked_by_user_id (m1597, applied live 2026-12-23, ledger 20261223180125 — the vocabulary of
    // agent_voice_consents). The in-memory table holds the columns (the after-apply world); the seam's 42703 / PGRST204 is the
    // before-apply world. One rule: lib/did/consent.ts readOnCameraConsent, findVerifiedConsent its "verified" projection.
    const REVOKED_BY = AG5U
    const withdrawOnCamera = (m: MemClient) => { for (const r of m.tables.agent_did_consents ?? []) if (r.agent_id === AG5) { r.revoked_at = at(-1); r.revoked_by_user_id = REVOKED_BY } }
    const NO_COL = { message: 'column agent_did_consents.revoked_at does not exist', code: "42703" }
    const NO_COL_W = { message: "Could not find the 'revoked_at' column of 'agent_did_consents' in the schema cache", code: "PGRST204" }
    if (refusal) {
      const mc = pw(); withdrawOnCamera(mc)
      const c1 = await run(() => refusal(mc, prow({ likenessSource: P5 })))
      check("MD2c CONSENT NEGATIVE (RED AT BASE) a photo video whose agent WITHDREW their on-camera consent is refused at the render door, terminally, saying so",
        c1?.terminal === true && /withdrew their on-camera consent/.test(String(c1?.reason)), c1)
      const mc2 = pw(); withdrawOnCamera(mc2)
      const c2 = await run(() => refusal(mc2, prow()))
      check("MD2c CONSENT NEGATIVE (RED AT BASE) the same for a legacy photo clip that recorded no photo (judged on the agent's current photo)",
        c2?.terminal === true && /withdrew their on-camera consent/.test(String(c2?.reason)), c2)
      const c3 = await run(() => refusal(pw(), prow({ likenessSource: P5 })))
      check("MD2c CONSENT POSITIVE CONTROL the same photo video with the consent standing renders (null) — the door still sees a consent", c3 === null, c3)
      const mh = seam(pw(), { down: new Set(["agent_did_consents"]), downError: NO_COL })
      G.__MD2.mem = mh
      const c4 = await run(() => refusal(mh, prow({ likenessSource: P5 })))
      check("MD2c CONSENT HOLD the consent read refused as the not-yet-applied column (42703) HOLDS the photo video (retryable) and says so — never rendered, never 'consented', never terminal",
        c4 !== null && c4?.terminal === false && /could not be checked/.test(String(c4?.reason)) && /on-camera consent could not be read/.test(String(c4?.reason)), c4)
    }
    const consentM = await load("lib/did/consent.ts"), gateM = await load("lib/did/avatar-consent-gate.ts")
    const findVC = fnOf(consentM, "findVerifiedConsent"), gateFn = fnOf(gateM, "requireConsentForVideoAvatarSource")
    check("[load] lib/did/consent.ts findVerifiedConsent + lib/did/avatar-consent-gate.ts requireConsentForVideoAvatarSource", !!findVC && !!gateFn)
    if (findVC && gateFn) {
      const mw = pw(); withdrawOnCamera(mw)
      const f1 = await run(() => findVC(mw, AG5)), g1 = await run(() => gateFn(mw, AG5, P5, { agentsOwnFace: true }))
      check("MD2c CONSENT NEGATIVE (RED AT BASE) ONE rule: findVerifiedConsent and the avatar gate both read a withdrawn consent as NO consent",
        f1 === null && g1?.ok === false, { f1: f1?.id ?? f1, g1: g1?.ok })
      const ms = pw()
      const f2 = await run(() => findVC(ms, AG5)), g2 = await run(() => gateFn(ms, AG5, P5, { agentsOwnFace: true }))
      check("MD2c CONSENT POSITIVE CONTROL a standing consent is still found by both", f2?.id === "dc-f5" && g2?.ok === true, { f2: f2?.id ?? f2, g2: g2?.ok })
      const mx = seam(pw(), { down: new Set(["agent_did_consents"]), downError: NO_COL })
      const f3 = await run(() => findVC(mx, AG5)), g3 = await run(() => gateFn(mx, AG5, P5, { agentsOwnFace: true })), r3 = await run(() => consentM.readOnCameraConsent?.(mx, AG5))
      check("MD2c CONSENT HOLD (RED AT BASE) a refused consent read (42703) is never consent: findVerifiedConsent null, the gate refuses, and the one read says 'unreadable', naming the absent column",
        f3 === null && g3?.ok === false && r3?.state === "unreadable" && r3?.columnMissing === true, { f3, g3: g3?.ok, r3 })
    }
    const studio2 = await load("app/actions/twin-studio.ts")
    const withdrawConsent = fnOf(studio2, "withdrawMyOnCameraConsent")
    check("[load] (RED AT BASE: absent there) app/actions/twin-studio.ts withdrawMyOnCameraConsent (MD2c CONSENT)", !!withdrawConsent)
    {
      const RC1 = "bbbbbbbb-0000-4000-8000-0000000000c1", RC2 = "bbbbbbbb-0000-4000-8000-0000000000c2", RC3 = "bbbbbbbb-0000-4000-8000-0000000000c3", RC4 = "bbbbbbbb-0000-4000-8000-0000000000c4"
      const LSC = "eeeeeeee-0000-4000-8000-0000000000c1", LSO = "eeeeeeee-0000-4000-8000-0000000000c2", SIMLI_F5 = "simli-face-md2c-f5"
      const cw = (): MemClient => {
        const m = pw({ renders: [
          { id: RC1, ...prow({ likenessSource: P5 }), render_status: "queued", used_voiceover: false, retry_count: 0 },
          { id: RC2, ...prow(), render_status: "failed", used_voiceover: false, retry_count: 1 },
          { id: RC3, brokerage_id: T1, agent_user_id: AGENT_USER, composition_id: "AgentTalkingHeadReel", input_props: { ...reel, avatarVideoUrl: "https://media.example/other.mp4", likenessIds: [FACE] }, used_did_avatar: true, used_voiceover: false, render_status: "queued", retry_count: 0 },
          { id: RC4, ...prow(), render_status: "completed", used_voiceover: false, retry_count: 0 },
        ] })
        const t5 = m.tables.agent_avatar_assets.find((t) => t.id === T5); if (t5) t5.simli_face_id = SIMLI_F5
        m.tables.live_agent_sessions.push(session(LSC, AG5, { likeness_id: SIMLI_F5 }, { provider: "simli" }), session(LSO, AGENT, { likeness_id: SIMLI_A }, { provider: "simli" }))
        return m
      }
      const ownerCtx = { userId: AG5U, actorUserId: AG5U, agentId: AG5, brokerageId: T1, userType: "agent", isImpersonating: false, impersonatorUserId: null, readOnly: false }
      const pressC = async (svc: MemClient, ctx: Row | null = ownerCtx) => { G.__MD2.mem = svc; G.__MD2.write = ctx; try { return withdrawConsent ? await run(() => withdrawConsent()) : { __absent: true } } finally { G.__MD2.write = null } }
      const saidC = (r: any) => String(r?.error ?? r?.message ?? "")
      const dc = (m: MemClient) => (m.tables.agent_did_consents ?? []).find((r) => r.id === "dc-f5")
      const m1 = cw()
      const w1 = await pressC(m1)
      check("MD2c CONSENT POSITIVE (RED AT BASE) the owner withdraws: the row is stamped (revoked_at + revoked_by_user_id = the session's person, counted 1), and the door then refuses",
        w1?.ok === true && w1?.withdrawn === 1 && !!dc(m1)?.revoked_at && dc(m1)?.revoked_by_user_id === AG5U && dc(m1)?.status === "verified", { w1, row: dc(m1) })
      check("MD2c CONSENT POSITIVE (RED AT BASE) the same teardown as a twin withdrawal: the render that recorded the photo and the owner's unlabeled photo render are cancelled, the open session showing the photo-made face ended — another agent's render and session untouched, a finished render untouched",
        rr(m1, RC1)?.render_status === "cancelled" && rr(m1, RC2)?.render_status === "cancelled" && rr(m1, RC3)?.render_status === "queued" && rr(m1, RC4)?.render_status === "completed"
          && ls(m1, LSC)?.status === "ended" && ls(m1, LSO)?.status === "active" && w1?.ended?.renders === 2 && w1?.ended?.liveSessions === 1,
        { RC1: rr(m1, RC1)?.render_status, RC2: rr(m1, RC2)?.render_status, RC3: rr(m1, RC3)?.render_status, LSC: ls(m1, LSC)?.status, LSO: ls(m1, LSO)?.status, ended: w1?.ended })
      // MOVED (lane MD2d, P1-2): the answer used to say a D-ID avatar made from the photo "keeps its own grant". The withdrawal now
      // stops those avatars too (resolveLikenessOwnership reads this consent), so the honest answer says they stop — and the old
      // claim is gone (the regression control below).
      check("MD2c CONSENT POSITIVE (RED AT BASE) it leaves the action-ledger evidence (avatar.on_camera_consent.withdraw) and an honest answer (what stopped, including the avatars made from the photos)",
        (m1.tables.agent_action_ledger ?? []).some((x) => x.action === "avatar.on_camera_consent.withdraw") && /on-camera consent is withdrawn/.test(saidC(w1)) && /2 queued render\(s\) cancelled/.test(saidC(w1)) && /avatars made from them/.test(saidC(w1)),
        { said: saidC(w1).slice(0, 300), ledger: (m1.tables.agent_action_ledger ?? []).map((x) => x.action) })
      check("MD2d P1-2 REGRESSION CONTROL the answer no longer claims an avatar made from the photo 'keeps its own grant' (the old, over-narrow scope)",
        !/keeps its own grant/.test(saidC(w1)), saidC(w1).slice(0, 300))
      const c5 = refusal ? await run(() => refusal(m1, prow({ likenessSource: P5 }))) : null
      check("MD2c CONSENT POSITIVE (RED AT BASE) after the press, a new photo video of the agent is refused at the door (the write and the gate agree)", c5?.terminal === true && /withdrew their on-camera consent/.test(String(c5?.reason)), c5)
      const w1b = await pressC(m1)
      check("MD2c CONSENT POSITIVE (RED AT BASE) a second press on a withdrawn consent stamps nothing more (compare-and-set, counted 0) and re-runs the teardown, saying it was already withdrawn",
        w1b?.withdrawn === 0 && /already withdrawn/.test(saidC(w1b)) && dc(m1)?.revoked_by_user_id === AG5U, { w1b, row: dc(m1) })
      // THE NON-OWNER: impersonated, another agent's seat, a broker seat with no agent row of theirs — nothing stamped.
      const notOwner: Array<[string, Row | null]> = [
        ["impersonated (actor is not the person)", { ...ownerCtx, actorUserId: AGENT_USER, isImpersonating: true, impersonatorUserId: AGENT_USER }],
        ["a session whose agent row belongs to someone else", { ...ownerCtx, userId: AGENT_USER, actorUserId: AGENT_USER }],
        ["a broker seat (no agent row of its own in the session) — no broker override of a likeness", { ...ownerCtx, userId: AGENT2_USER, actorUserId: AGENT2_USER, agentId: null, userType: "broker" }],
        ["no session", null],
      ]
      for (const [label, ctx] of notOwner) {
        const mn = cw()
        const wn = await pressC(mn, ctx)
        check(`MD2c CONSENT NEGATIVE (RED AT BASE: the door is absent there) the non-owner is refused — ${label}: ok false, nothing stamped, nothing cancelled`,
          wn?.ok === false && !wn?.__absent && !dc(mn)?.revoked_at && rr(mn, RC1)?.render_status === "queued" && ls(mn, LSC)?.status === "active", { wn, row: dc(mn) })
      }
      const mtenant = cw()
      const wt = await pressC(mtenant, { ...ownerCtx, brokerageId: T2 })
      check("MD2c CONSENT NEGATIVE (RED AT BASE) another tenant's session naming this agent is refused (the agent row is read in the SESSION tenant) — nothing stamped",
        wt?.ok === false && !wt?.__absent && !dc(mtenant)?.revoked_at, { wt })
      // BEFORE m1597 IS APPLIED: the read names the absent column (42703) → "not available yet", nothing changed.
      const mna = cw()
      const wa = await pressC(seam(mna, { down: new Set(["agent_did_consents"]), downError: NO_COL }))
      // MOVED (lane MD2d — test:ui-capability-surface C1/C1b): m1597 is applied live, so the absent-column answer no longer says the
      // door "isn't available yet" — it says the withdrawal could not be recorded, nothing changed, and names support.
      check("MD2c CONSENT NEGATIVE (RED AT BASE) on a database without the columns (the read refused 42703) the door says the withdrawal could not be recorded, nothing changed, names support — no render cancelled, no session ended",
        wa?.ok === false && /could not be recorded/.test(saidC(wa)) && /nothing was changed/.test(saidC(wa)) && /Contact support/.test(saidC(wa)) && rr(mna, RC1)?.render_status === "queued" && ls(mna, LSC)?.status === "active", { wa })
      check("MD2d REGRESSION CONTROL the absent-column answer no longer claims the withdrawal 'isn't available yet' (the door is built and applied live)", !/isn't available yet/.test(saidC(wa)), saidC(wa))
      const mnw = cw()
      const ww = await pressC(seam(mnw, { updateError: { agent_did_consents: NO_COL_W } }))
      check("MD2c CONSENT NEGATIVE (RED AT BASE) a stamp refused as the absent column (PGRST204) is 'could not be recorded' (never 'not available yet'), and the consent still stands",
        ww?.ok === false && /could not be recorded/.test(saidC(ww)) && !/isn't available yet/.test(saidC(ww)) && !dc(mnw)?.revoked_at && rr(mnw, RC1)?.render_status === "queued", { ww })
      const mnr = cw()
      const wr = await pressC(seam(mnr, { down: new Set(["agent_did_consents"]) }))
      check("MD2c CONSENT NEGATIVE (RED AT BASE) an ordinary refused read (42501) is 'could not be read', never the absent-column answer and never withdrawn",
        wr?.ok === false && /could not be read/.test(saidC(wr)) && !/could not be recorded/.test(saidC(wr)) && !/isn't available yet/.test(saidC(wr)), { wr })
      const mtd = cw()
      const wd = await pressC(seam(mtd, { down: new Set(["remotion_composition_renders"]) }))
      check("MD2c CONSENT POSITIVE (RED AT BASE) a teardown read that is refused is SAID (ok false, 'Press Withdraw again') — the consent is still withdrawn",
        wd?.ok === false && /Press Withdraw again/.test(saidC(wd)) && /could not be read/.test(saidC(wd)) && !!dc(mtd)?.revoked_at, { wd: saidC(wd).slice(0, 300) })
    }
    {
      const regC = await load("lib/remotion/registry.ts")
      const cancelL = fnOf(regC, "cancelQueuedRendersForLikeness")
      if (cancelL) {
        const RP = "bbbbbbbb-0000-4000-8000-0000000000c5"
        const mp = pw({ renders: [{ id: RP, ...prow({ likenessSource: P5 }), agent_user_id: AGENT_USER, render_status: "queued", used_voiceover: false, retry_count: 0 }] })
        // MOVED (lane MD2d, P2-1): "whoever's seat queued it" was the cross-agent cancel the review found — a photo url is any string
        // an agent writes. The photo now matches only the OWNER's renders: here the owner is the seat that queued it.
        const k1 = await run(() => cancelL(mp, { brokerageId: T1, ownerUserIds: [AGENT_USER], photoSources: [`${P5}?token=OTHER-signed`], revokedByUserId: AG5U, reason: "probe" }))
        check("MD2c CONSENT POSITIVE (RED AT BASE) the cancel matches a render by the photo its clip recorded (bare url, the owner's own render)",
          rr(mp, RP)?.render_status === "cancelled" && (k1?.cancelled ?? []).includes(RP), { k1, st: rr(mp, RP)?.render_status })
        const mp2 = pw({ renders: [{ id: RP, ...prow({ likenessSource: P5 }), agent_user_id: AGENT_USER, render_status: "queued", used_voiceover: false, retry_count: 0 }] })
        const k2 = await run(() => cancelL(mp2, { brokerageId: T1, ownerUserIds: [], photoSources: [P7], revokedByUserId: AG5U, reason: "probe" }))
        check("MD2c CONSENT POSITIVE CONTROL a different photo matches nothing", rr(mp2, RP)?.render_status === "queued" && (k2?.cancelled ?? []).length === 0, { k2 })
      }
    }
    // THE UI: a Withdraw control beside the on-camera consent, behind a confirmation that says what stops (read from source).
    const panel = stripComments(src("app/dashboard/settings/twin-studio/components/twin-grant-panel.tsx"))
    const hasConsentControl = (x: string) => /withdrawMyOnCameraConsent\(\)/.test(x) && /<DialogTitle>Withdraw your on-camera consent\?<\/DialogTitle>/.test(x)
      && /What stops:/.test(x) && /cancelled/.test(x) && /end\./.test(x) && /faceConsent !== "verified"/.test(x)
    check("MD2c CONSENT POSITIVE (RED AT BASE) Twin Studio's grant panel offers Withdraw beside the on-camera consent, confirmed by a dialog that says what stops (read from source)", hasConsentControl(panel))
    check("MD2c CONSENT POSITIVE CONTROL the UI finder rejects a panel with the action but no confirmation", !hasConsentControl(panel.replace(/<DialogTitle>Withdraw your on-camera consent\?<\/DialogTitle>/, "")))

    // ── The MD2 P2-2 residual: a hold outlasts a read outage, and a permanent one ends by name ───────────────────────────────
    const regM = await load("lib/remotion/registry.ts")
    const requeue = fnOf(regM, "requeueFailedRenders")
    const rd = await load("lib/remotion/render-decision.ts")
    check("[load] lib/remotion/registry.ts requeueFailedRenders + render-decision.ts", !!requeue && !!rd?.shouldAutoRequeueFailedRender)
    const route = stripComments(src("app/api/internal/remotion/render-composition/route.ts"))
    check("MD2c P2-2r (read from source) the simulated tick writes what the render door writes: a hold → failed, terminal → cancelled, the reason as error_message — for the voice door and the face door",
      /status: faceRefusal\.terminal \? "cancelled" : "failed",\s*errorMessage: faceRefusal\.reason/.test(route) && /status: voiceRefusal\.terminal \? "cancelled" : "failed",\s*errorMessage: voiceRefusal\.reason/.test(route))
    // Run at base too (its absent exports fall back so the simulation still says what the base does): RED AT BASE is a failure
    // printed, never a check skipped.
    check("MD2c P2-2r POSITIVE (RED AT BASE) the hold's own bound and its readers are exported (lib/remotion/render-decision.ts)",
      typeof rd?.MAX_GRANT_HOLD_ATTEMPTS === "number" && typeof rd?.isGrantCheckHold === "function" && typeof rd?.grantHoldSpentMessage === "function" && typeof rd?.autoRequeueBudgetFor === "function")
    const isHold = (x: string): boolean => (typeof rd?.isGrantCheckHold === "function" ? !!rd.isGrantCheckHold(x) : false)
    const spentOf = (x: string, n: number): string => (typeof rd?.grantHoldSpentMessage === "function" ? String(rd.grantHoldSpentMessage(x, n)) : x)
    if (requeue && refusal) {
      const MAXH = Number(rd?.MAX_GRANT_HOLD_ATTEMPTS ?? 36)
      const HR = "bbbbbbbb-0000-4000-8000-0000000000f9"
      const holdRow = (o: Row = {}): Row => ({ id: HR, brokerage_id: T1, composition_id: "AgentTalkingHeadReel", agent_user_id: AGENT_USER, render_status: "queued", retry_count: 0, error_message: null, used_did_avatar: true, used_voiceover: false, created_at: at(-30),
        input_props: { ...reel, agentName: "Sample Agent", avatarVideoUrl: "https://media.example/did-clip-hold.mp4", likenessId: FACE, likenessUse: "video_narration" }, ...o })
      // ONE TICK of app/api/cron/composition-render-queue (every 5 minutes, lib/kernel/cron-dispatch.ts): the bounded requeue, then
      // the queued row through the render door, written as render-composition writes it (read from source above).
      const tick = async (m: MemClient, door: MemClient, renders: { n: number }) => {
        await requeue(m)
        const r = rr(m, HR)
        if (r?.render_status !== "queued") return
        const v = await refusal(door, r)
        if (!v) { r.render_status = "succeeded"; renders.n++; return }
        r.render_status = v.terminal ? "cancelled" : "failed"; r.error_message = v.reason
      }
      const mH = world({ renders: [holdRow()] })
      const fH = { down: new Set<string>(["agent_voice_consents"]) }
      const sH = seam(mH, fH), rH = { n: 0 }, trail: string[] = []
      let firstHold = ""
      for (let t = 1; t <= 8; t++) {
        if (t === 4) fH.down.clear() // the outage covered ticks 1–3: fifteen minutes
        await run(() => tick(mH, sH, rH))
        if (t === 1) firstHold = String(rr(mH, HR)?.error_message ?? "")
        trail.push(`${rr(mH, HR)?.render_status}/${rr(mH, HR)?.retry_count}`)
      }
      check("MD2c P2-2r POSITIVE (RED AT BASE) a 15-minute read outage (three 5-minute ticks held) followed by a clean read RENDERS the composite — exactly once",
        rH.n === 1 && rr(mH, HR)?.render_status === "succeeded", trail.join(" → "))
      const mP = world({ renders: [holdRow()] })
      const sP = seam(mP, { down: new Set(["agent_voice_consents"]) }), rP = { n: 0 }
      for (let t = 1; t <= MAXH + 4; t++) await run(() => tick(mP, sP, rP))
      const fin = rr(mP, HR)
      check(`MD2c P2-2r NEGATIVE (RED AT BASE) a PERMANENT outage still ends: after the hold's own bound (${MAXH} tries) the row is failed with a NAMED reason — no longer 'will be tried again' — never rendered, and no longer requeued`,
        rP.n === 0 && fin?.render_status === "failed" && fin?.retry_count === MAXH && /no longer retried/.test(String(fin?.error_message)) && !/held and will be tried again/.test(String(fin?.error_message)),
        { st: fin?.render_status, rc: fin?.retry_count, msg: String(fin?.error_message).slice(0, 240) })
      const ORD = "SIMULATED: the renderer stopped unexpectedly"
      const mT = world({ renders: [holdRow({ render_status: "failed", error_message: ORD })] })
      const rcs: number[] = []
      for (let t = 1; t <= 5; t++) { await requeue(mT); const r = rr(mT, HR)!; if (r.render_status === "queued") { r.render_status = "failed"; r.error_message = ORD } rcs.push(Number(r.retry_count)) }
      check(`MD2c P2-2r POSITIVE CONTROL an ordinary failure keeps the ordinary bound: requeued ${rd?.MAX_AUTO_REQUEUE_ATTEMPTS} times, then left failed — the hold's bound does not leak to it`,
        rr(mT, HR)?.retry_count === Number(rd?.MAX_AUTO_REQUEUE_ATTEMPTS) && rr(mT, HR)?.render_status === "failed", rcs.join(","))
      const voiceHold = "The narration voice's permission could not be checked, so this video was held and will be tried again. SIMULATED"
      check("MD2c P2-2r POSITIVE CONTROL (RED AT BASE: the reader is absent there) the hold reader matches BOTH doors' hold wording (the face's as the door wrote it above) — and not an ordinary failure, a terminal refusal, or the named end it writes",
        isHold(firstHold) && isHold(voiceHold) && src("lib/video/reel-voiceover.ts").includes("could not be checked, so this video was held and will be tried again")
        && !isHold(ORD) && !isHold("This video shows an avatar, but it belongs to an agent who is no longer active here, so their face can't be used. Nothing was rendered.")
        && !isHold(spentOf(firstHold, MAXH)), firstHold.slice(0, 160))
      const esc = await load("lib/remotion/render-escalation.ts")
      if (typeof esc?.presentRenderFailure === "function") {
        const held5 = esc.presentRenderFailure({ id: HR, render_status: "failed", error_message: firstHold, retry_count: 5 })
        const ord5 = esc.presentRenderFailure({ id: HR, render_status: "failed", error_message: ORD, retry_count: 5 })
        const spent = esc.presentRenderFailure({ id: HR, render_status: "failed", error_message: spentOf(firstHold, MAXH), retry_count: MAXH })
        check("MD2c P2-2r POSITIVE (RED AT BASE) the person is told a HELD video is still being retried past the ordinary two tries, and why (a permission that could not be checked) — and neither an ordinary failure past its two nor a spent hold is said as retrying",
          /few minutes/.test(String(held5?.sentence)) && /permission/.test(String(held5?.sentence)) && /permission/.test(String(spent?.sentence))
          && !/few minutes/.test(String(ord5?.sentence)) && !/permission/.test(String(ord5?.sentence)) && !/few minutes/.test(String(spent?.sentence)),
          JSON.stringify({ held5: held5?.sentence, ord5: ord5?.sentence, spent: spent?.sentence }).slice(0, 700))
      } else check("[load] lib/remotion/render-escalation.ts presentRenderFailure", false)
    }
    // ═══ §N MD2d ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
    section("§N MD2d — the review of MD2c: every photo door asks the one consent rule; the avatars made from the footage stop; Simli asks it; the cancel and the url are honest")
    const srD = await load("lib/did/speech-route.ts")
    const rlo = fnOf(srD, "resolveLikenessOwnership"), dls = fnOf(srD, "decideLiveAgentSpeech")
    check("[load] lib/did/speech-route.ts resolveLikenessOwnership + decideLiveAgentSpeech (MD2d)", !!rlo && !!dls)
    // AGENT's twin FACE (a D-ID avatar, grant fg-1) was minted under AGENT's on-camera consent dc-1 (world()).
    const offCamera = (m: MemClient, agent = AGENT): MemClient => { for (const r of m.tables.agent_did_consents ?? []) if (r.agent_id === agent) { r.revoked_at = at(-1); r.revoked_by_user_id = AGENT_USER } return m }
    const WITHDREW = /withdrew their on-camera consent/
    if (rlo) {
      const ask = (m: MemClient) => run(() => rlo(m, { actorId: FACE, tenantId: T1, speakerUserId: AGENT_USER, use: "video_narration" }))
      const n1 = await ask(offCamera(world()))
      check("MD2d P1-2 NEGATIVE (RED AT BASE) the agent's D-ID avatar is refused once they WITHDRAW the on-camera consent it was minted under — its twin grant still standing",
        n1?.ok === false && WITHDREW.test(String(n1?.tenantMessage)) && !n1?.unreadable, n1)
      const n2 = await ask(seam(world(), { down: new Set(["agent_did_consents"]) }))
      check("MD2d P1-2 HOLD (RED AT BASE) the consent read refused is a READ refusal (unreadable 'consent' — every caller holds), never ok", n2?.ok === false && n2?.unreadable === "consent", n2)
      const p1 = await ask(world())
      check("MD2d P1-2 POSITIVE CONTROL the same avatar with the consent standing is allowed — the judgment still passes a consented face", p1?.ok === true, p1)
      const mMissing = world(); mMissing.tables.agent_did_consents = []
      const p2 = await ask(mMissing)
      // MOVED (owner ruling 28, 2026-12-23, "Require consent for both"): MD2d pinned a never-recorded owner as keeping the old rules
      // (the OI-Y8-1 analog). That exception is RETIRED — the pin now records the old rule as failing.
      check("MD2d P1-2 → R28 REGRESSION CONTROL an agent with NO on-camera consent ever recorded (a pre-gate avatar) is now REFUSED — the old 'keeps the previous rules' fails — with the next step named",
        p2?.ok === false && /no on-camera consent on record/.test(String(p2?.tenantMessage)) && /Twin Studio/.test(String(p2?.tenantMessage)), p2)
    }
    if (refusal) {
      const legacy = (props: Row = {}): Row => ({ brokerage_id: T1, agent_user_id: AGENT_USER, composition_id: "AgentTalkingHeadReel", used_did_avatar: true,
        input_props: { ...reel, agentName: "Sample Agent", avatarVideoUrl: "https://media.example/legacy-did-clip-md2d.mp4", ...props } })
      const l1 = await run(() => refusal(offCamera(world()), legacy()))
      check("MD2d P1-3 NEGATIVE (RED AT BASE) a legacy clip naming no face, whose agent's CURRENT presenter is a D-ID avatar, is refused terminally once the on-camera consent is withdrawn",
        l1?.terminal === true && WITHDREW.test(String(l1?.reason)), l1)
      const l3 = await run(() => refusal(offCamera(world()), legacy({ narrationVoiceId: STOCK })))
      check("MD2d P1-3 NEGATIVE (RED AT BASE) the same when the legacy clip names a narration voice (the voice says nothing about the face)",
        l3?.terminal === true && WITHDREW.test(String(l3?.reason)), l3)
      const l2 = await run(() => refusal(world(), legacy({ narrationVoiceId: STOCK })))
      check("MD2d P1-3 POSITIVE CONTROL the same legacy clip with the consent standing renders (null)", l2 === null, l2)
    }
    if (dls) {
      const live = (m: MemClient, simli: boolean) => run(() => dls(m, { agentId: AGENT, tenantId: T1, voiceId: STOCK, ...(simli ? { requireOnCameraConsent: true } : {}) }))
      const s1 = await live(offCamera(world()), true)
      check("MD2d P1-1 NEGATIVE (RED AT BASE) a SIMLI face (asked with requireOnCameraConsent) is refused once the agent withdrew their on-camera consent — likeness_not_allowed",
        s1?.ok === false && s1?.code === "likeness_not_allowed" && WITHDREW.test(String(s1?.tenantMessage)), s1)
      const s2 = await live(seam(world(), { down: new Set(["agent_did_consents"]) }), true)
      check("MD2d P1-1 HOLD (RED AT BASE) the consent read refused holds the Simli turn (voice_consent_unverifiable — retryable), never ok", s2?.ok === false && s2?.code === "voice_consent_unverifiable", s2)
      const s3 = await live(world(), true)
      check("MD2d P1-1 POSITIVE CONTROL the consent standing, the Simli face speaks (ok)", s3?.ok === true, s3)
      const mNone = world(); mNone.tables.agent_did_consents = []
      const s5 = await live(mNone, true)
      check("MD2d P1-1 NEGATIVE (RED AT BASE) a SIMLI face of an agent with NO on-camera consent recorded is refused too (the coordinator's rule: a Simli face needs it 'verified')",
        s5?.ok === false && s5?.code === "likeness_not_allowed", s5)
      const s4 = await live(offCamera(world()), false)
      check("MD2d P1-1 POSITIVE a caller that shows no Simli face and names no face is judged as before (the flag is what asks)", s4?.ok === true, s4)
    }
    const doorAsks = (x: string) => /confirmAfterRow: \(id\) => confirmAfterRow\(id, \{ simli: true \}\)/.test(x) && /o\.simli \? \{\s*requireOnCameraConsent: true \}/.test(x)
    const portalDoor = stripComments(src("app/api/did/agents/session/route.ts")), embedDoor = stripComments(src("app/api/embed/session/route.ts")), turnDoor = stripComments(src("app/api/did/custom-llm/route.ts"))
    check("MD2d P1-1 POSITIVE (RED AT BASE; read from source) both session doors re-ask the Simli backup AFTER its row with the on-camera requirement", doorAsks(portalDoor) && doorAsks(embedDoor))
    check("MD2d P1-1 POSITIVE (RED AT BASE; read from source) the per-turn check asks it for a Simli face — the session's provider, the embed's face provider, or the relay's self-TTS leg — on both the portal and the embed path",
      /const simliFace = portalSession\?\.provider === "simli" \|\| embedCtx\?\.metadata\?\.face_render_provider === "simli" \|\| body\.speech_leg === "self_tts"/.test(turnDoor)
      && /simliFace \? \{ requireOnCameraConsent: true \}/.test(turnDoor) && /o\.simliFace \? \{ requireOnCameraConsent: true \}/.test(turnDoor))
    check("MD2d P1-1 POSITIVE CONTROL the door finder rejects a door whose Simli confirm drops the flag", doorAsks(portalDoor) && !doorAsks(portalDoor.replace(/confirmAfterRow\(id, \{ simli: true \}\)/, "confirmAfterRow(id)")))

    // ── P0-2: the photo gate judges the TENANT's face records; the photo action requires the session ────────────────────────
    if (gateFn) {
      // The face-owner read goes through the SERVICE client (createServiceClient() → G.__MD2.mem, lane MD2e), so the world under
      // test is installed there too — a refused read is refused for that client as well.
      const g = (m: MemClient, url: string) => { G.__MD2.mem = m; return run(() => gateFn(m, null, url, { speakerNamed: false, tenantId: T1 })) }
      const gw = pw(); withdrawOnCamera(gw)
      const t1 = await g(gw, `${P5}?token=ANOTHER-signed`)
      check("MD2d P0-2 NEGATIVE (RED AT BASE) no speaker named (the 'default' voice): a colleague's stored headshot whose owner WITHDREW is refused — judged against the TENANT's face records", t1?.ok === false, t1)
      const t4 = await g(seam(pw(), { down: new Set(["agent_avatar_assets"]) }), P5)
      check("MD2d P0-2 NEGATIVE (RED AT BASE) the tenant's face records unreadable REFUSES (fail closed), never passes", t4?.ok === false, t4)
      const t2 = await g(pw(), `${P5}?token=ANOTHER-signed`)
      check("MD2d P0-2 POSITIVE CONTROL the same headshot with its owner's consent standing is allowed", t2?.ok === true, t2)
      const t3 = await g(gw, "https://media.example/a-stock-headshot.jpg")
      check("MD2d P0-2 POSITIVE a photo that is nobody's face record here (a stock headshot) is not asked", t3?.ok === true, t3)
    }
    const avc = await load("app/actions/avatar-voice-catalog.ts")
    const ctpv = fnOf(avc, "createTalkingPhotoVideo")
    check("[load] app/actions/avatar-voice-catalog.ts createTalkingPhotoVideo (MD2d)", !!ctpv)
    if (ctpv) {
      const prevKey = process.env.DID_API_KEY
      process.env.DID_API_KEY = "SIMULATED-did-key-md2d"
      try {
        pw(); G.__MD2.user = null
        const f0 = G.__MD2.fetches.length
        const a1 = await run(() => ctpv({ photoUrl: P7, script: "Hello there.", voiceId: "default" }))
        check("MD2d P0-2 NEGATIVE (RED AT BASE) an anonymous call is refused before anything ('Sign in…') — nothing reaches D-ID",
          a1?.success === false && /Sign in/.test(String(a1?.error)) && G.__MD2.fetches.length === f0, { a1, fetched: G.__MD2.fetches.slice(f0) })
        const mA = pw(); withdrawOnCamera(mA); G.__MD2.user = { id: AGENT_USER }
        const f1 = G.__MD2.fetches.length
        const a2 = await run(() => ctpv({ photoUrl: `${P5}?token=PASTED`, script: "Hello there.", voiceId: "default" }))
        check("MD2d P0-2 NEGATIVE (RED AT BASE) a signed-in agent animating a COLLEAGUE's withdrawn headshot in the 'default' voice is refused by the consent gate — nothing reaches D-ID",
          a2?.success === false && /consent/i.test(String(a2?.error)) && G.__MD2.fetches.length === f1, { a2, fetched: G.__MD2.fetches.slice(f1) })
      } finally { G.__MD2.user = null; if (prevKey === undefined) delete process.env.DID_API_KEY; else process.env.DID_API_KEY = prevKey }
    }

    // ── MD2e: the face-owner read reaches a NULL-brokerage colleague row and ANOTHER tenant's withdrawn face ──────────────────
    if (gateFn) {
      const PN = "https://media.example/colleague-null-brokerage.jpg", PX = "https://cdn.other-tenant.example/agent-b-headshot.jpg"
      // AGENT2 (this tenant) keeps a profile photo on a row whose brokerage_id is NULL; AGENT_B (tenant T2) keeps a public headshot.
      const ew = (o: { colleague?: "verified" | "withdrawn" | "none"; other?: "withdrawn" | "verified" | "none" } = {}): MemClient => {
        const m = world()
        m.tables.agent_voice_profiles.push({ id: "vp-n2", agent_id: AGENT2, brokerage_id: null, elevenlabs_voice_id: null, training_status: "ready", is_default: true, did_avatar_id: null, did_photo_url: `${PN}?token=SIMULATED-null-row` })
        m.tables.agent_voice_profiles.push({ id: "vp-xb", agent_id: AGENT_B, brokerage_id: T2, elevenlabs_voice_id: null, training_status: "ready", is_default: true, did_avatar_id: null, did_photo_url: PX })
        const dcRow = (id: string, agent: string, revoked: boolean): Row => ({ id, agent_id: agent, did_consent_id: `SIMULATED-${id}`, consent_text: "SIMULATED", status: "verified", verified_at: at(-60), language: "en", source_url: null, revoked_at: revoked ? at(-1) : null, revoked_by_user_id: revoked ? AGENT_B_USER : null })
        if (o.colleague === "verified" || o.colleague === "withdrawn") m.tables.agent_did_consents.push(dcRow("dc-n2", AGENT2, o.colleague === "withdrawn"))
        if ((o.other ?? "withdrawn") !== "none") m.tables.agent_did_consents.push(dcRow("dc-xb", AGENT_B, (o.other ?? "withdrawn") === "withdrawn"))
        return (G.__MD2.mem = m)
      }
      const said = (x: any) => String(x?.refusal?.message ?? "")
      const OUTSIDE = /face of a person outside this account/
      // Everything the call printed, to prove nothing of the other tenant reaches the caller's logs either.
      const heard = async (fn: () => Promise<any>) => {
        const lines: string[] = [], keep = { log: console.log, error: console.error, warn: console.warn, info: console.info }
        for (const k of ["log", "error", "warn", "info"] as const) (console as any)[k] = (...a: unknown[]) => { lines.push(a.map(String).join(" ")) }
        try { return { r: await fn(), lines } } finally { Object.assign(console, keep) }
      }
      const n1 = await run(() => gateFn(ew(), null, `${PN}?token=PASTED`, { speakerNamed: false, tenantId: T1 }))
      check("MD2e NEGATIVE (RED AT BASE) a COLLEAGUE's photo on a profile row whose brokerage_id is NULL is found through the agent's brokerage (agents.brokerage_id) — no on-camera consent of theirs, refused",
        n1?.ok === false && n1?.refusal?.status === 428, n1)
      // Called directly (not through run(), whose quiet() would swallow the logs this proof must read).
      const n2 = await heard(async () => { try { return await gateFn(ew(), null, `${PX}?token=PASTED`, { speakerNamed: false, tenantId: T1 }) } catch (e) { return { __threw: String(e) } } })
      const leaks = [AGENT_B, AGENT_B_USER, T2, "Bayview", "dc-xb", "vp-xb"]
      // MOVED (lane MD2f): the verdict for another account's face is now ONE answer whatever their consent says — the MD2e answer
      // ("…withdrew their on-camera consent") told the caller what another account's person decided.
      check("MD2e NEGATIVE (RED AT BASE) ANOTHER tenant's agent's public headshot whose owner WITHDREW is refused here too — the verdict only: the answer and the logs carry no id, tenant or name of theirs",
        n2.r?.ok === false && OUTSIDE.test(said(n2.r)) && !leaks.some((x) => said(n2.r).includes(x) || n2.lines.some((l) => l.includes(x))),
        { r: n2.r, lines: n2.lines.slice(0, 5) })
      check("MD2e → MD2f REGRESSION CONTROL that answer no longer says what the other account's person decided (the MD2e 'withdrew their on-camera consent' fails)",
        !/withdrew|not on record/.test(said(n2.r)), said(n2.r))
      const n3 = await run(() => gateFn(ew(), AGENT, PX, { agentsOwnFace: true }))
      check("MD2e NEGATIVE (RED AT BASE) 'must not animate anywhere': a caller that names no tenant (the dispatch / approval callers) is refused the same withdrawn face",
        n3?.ok === false && OUTSIDE.test(said(n3)), n3)
      const n4 = await run(() => { const m = seam(ew(), { down: new Set(["agents"]) }); G.__MD2.mem = m; return gateFn(m, null, PX, { speakerNamed: false, tenantId: T1 }) })
      check("MD2e NEGATIVE the owners' agent rows unreadable (whose tenant a face is cannot be told) REFUSES — never 'nobody's face'", n4?.ok === false, n4)
      const p1 = await run(() => gateFn(ew({ colleague: "verified" }), null, `${PN}?token=PASTED`, { speakerNamed: false, tenantId: T1 }))
      check("MD2e POSITIVE a CONSENTING colleague in the same tenant (the same null-brokerage row, their consent standing) is unaffected — allowed", p1?.ok === true, p1)
      const p2a = await run(() => gateFn(ew(), null, "https://media.example/a-stock-headshot.jpg", { speakerNamed: false, tenantId: T1 }))
      const p2b = await run(() => gateFn(ew(), AGENT, "https://images.example/unknown-person.jpg", { speakerNamed: true, tenantId: T1 }))
      check("MD2e POSITIVE a stock or unknown photo keeps TODAY's behaviour — ALLOWED, not asked (nobody's face record), with no speaker and with a speaker named",
        p2a?.ok === true && p2b?.ok === true, { p2a, p2b })
      const p3 = await run(() => gateFn(ew({ other: "verified" }), null, PX, { speakerNamed: false, tenantId: T1 }))
      const p4 = await run(() => gateFn(ew({ other: "none" }), null, PX, { speakerNamed: false, tenantId: T1 }))
      // MOVED (lane MD2f — owner ruling 24, only the likeness owner): MD2e pinned another tenant's CONSENTING face as allowed. That is
      // impersonation: their consent licenses their face in their own brokerage only. The pin now records the old rule as failing.
      check("MD2e → MD2f REGRESSION CONTROL another tenant's face whose owner's consent STANDS is now REFUSED (the MD2e 'allowed, as today' fails)", p3?.ok === false, { p3 })
      // MOVED (owner ruling 28, then MD2f): a NEVER-recorded consent of another tenant's agent — refused, with the one verdict.
      check("MD2e → R28 REGRESSION CONTROL another tenant's known face whose owner NEVER recorded an on-camera consent is now refused (the MD2e 'allowed' fails), naming nobody",
        p4?.ok === false && OUTSIDE.test(said(p4)) && ![AGENT_B, AGENT_B_USER, T2, "Bayview"].some((x) => said(p4).includes(x)), { p4 })
      const c1 = await run(() => gateFn(ew(), null, "https://cdn.other-tenant.example/a-different-headshot.jpg", { speakerNamed: false, tenantId: T1 }))
      check("MD2e POSITIVE CONTROL the refusal is the URL's, not a blanket one: the same world, another photo on the same host, is allowed — and the finder still sees the withdrawn one",
        c1?.ok === true && n2.r?.ok === false, { c1 })

      // ═══ MD2f — another account's face is refused WHATEVER its consent says (owner ruling 24: only the likeness owner), and a
      // resized copy of a face is that face (bareMediaUrl drops transform parameters) ═══════════════════════════════════════════
      const f1 = await heard(async () => { try { return await gateFn(ew({ other: "verified" }), null, `${PX}?token=PASTED`, { speakerNamed: false, tenantId: T1 }) } catch (e) { return { __threw: String(e) } } })
      check("MD2f NEGATIVE (RED AT BASE) another tenant's agent's CONSENTING face is refused here — one verdict naming nobody: no id, tenant or name of theirs in the answer or the logs, and nothing of their consent state",
        f1.r?.ok === false && f1.r?.refusal?.status === 428 && OUTSIDE.test(said(f1.r)) && !/withdrew|not on record|verified/.test(said(f1.r)) && !leaks.some((x) => said(f1.r).includes(x) || f1.lines.some((l) => l.includes(x))),
        { r: f1.r, lines: f1.lines.slice(0, 5) })
      const f1b = await run(() => gateFn(ew({ other: "verified" }), AGENT, PX, { speakerNamed: true, tenantId: T1 }))
      const f1c = await run(() => gateFn(ew({ other: "verified" }), AGENT, PX, { agentsOwnFace: true }))
      check("MD2f NEGATIVE (RED AT BASE) the same consenting face with THIS tenant's agent named as the speaker, and from a caller that names no tenant (the speaker's own agent row says which account asks), is refused too",
        f1b?.ok === false && OUTSIDE.test(said(f1b)) && f1c?.ok === false && OUTSIDE.test(said(f1c)), { f1b, f1c })
      const f2 = await run(() => gateFn(ew({ other: "verified" }), AGENT_B, PX, { speakerNamed: true, tenantId: T2 }))
      const f2b = await run(() => gateFn(ew({ other: "verified" }), AGENT_B, PX, { agentsOwnFace: true }))
      const f2c = await run(() => gateFn(ew({ other: "withdrawn" }), AGENT_B, PX, { speakerNamed: true, tenantId: T2 }))
      check("MD2f CONTROL the SAME agent's own use in their OWN tenant, under their verified consent, is allowed (named speaker in T2, and a no-tenant caller for that agent) — and withdrawn there still refuses",
        f2?.ok === true && f2b?.ok === true && f2c?.ok === false, { f2, f2b, f2c })
      const f3a = await run(() => gateFn(ew({ other: "verified" }), null, "https://media.example/a-stock-headshot.jpg", { speakerNamed: false, tenantId: T1 }))
      const f3b = await run(() => gateFn(ew({ other: "verified" }), AGENT, "https://images.example/unknown-person.jpg?width=400", { speakerNamed: true, tenantId: T1 }))
      check("MD2f POSITIVE a stock or unknown photo url is unchanged — allowed, not asked (with no speaker, and with a speaker named and a resize parameter)", f3a?.ok === true && f3b?.ok === true, { f3a, f3b })
      const f4n = await run(() => { const m = seam(ew({ other: "verified" }), { down: new Set(["agents"]) }); G.__MD2.mem = m; return gateFn(m, null, PX, { speakerNamed: false, tenantId: T1 }) })
      check("MD2f NEGATIVE whose account a face is cannot be READ (the agents read refused) — refused, never 'allowed'", f4n?.ok === false, f4n)
      // THE RESIZE BYPASS: a withdrawn colleague's headshot asked with transform parameters is the same headshot.
      const r1 = await run(() => gateFn(ew({ colleague: "withdrawn" }), null, `${PN}?width=400&quality=80`, { speakerNamed: false, tenantId: T1 }))
      const r2 = await run(() => gateFn(ew(), null, `${PX}?w=640&h=640&fit=crop&fm=webp&auto=format&dpr=2&token=PASTED`, { speakerNamed: false, tenantId: T1 }))
      check("MD2f NEGATIVE (RED AT BASE) a WITHDRAWN colleague's headshot asked with ?width=400&quality=80 is still recognised and refused (428)", r1?.ok === false && r1?.refusal?.status === 428, r1)
      check("MD2f NEGATIVE (RED AT BASE) another tenant's withdrawn headshot behind an image-CDN transform (w, h, fit, fm, auto, dpr) is still recognised and refused", r2?.ok === false && OUTSIDE.test(said(r2)), r2)
      const ST = "https://proj.supabase.example/storage/v1"
      const mS = ew({ colleague: "withdrawn" }); mS.tables.agent_voice_profiles.push({ id: "vp-st", agent_id: AGENT2, brokerage_id: T1, elevenlabs_voice_id: null, training_status: "ready", is_default: false, did_avatar_id: null, did_photo_url: `${ST}/object/public/avatars/colleague.jpg` })
      const r3 = await run(() => { G.__MD2.mem = mS; return gateFn(mS, null, `${ST}/render/image/public/avatars/colleague.jpg?width=400&height=400&resize=cover&quality=80&format=origin`, { speakerNamed: false, tenantId: T1 }) })
      check("MD2f NEGATIVE (RED AT BASE) the storage RENDER url of a withdrawn colleague's stored object (/render/image/ + its transform family) is that object — refused", r3?.ok === false, r3)
      const geoF = await load("lib/remotion/composition-geometry.ts")
      const bf = (u: string) => geoF?.bareMediaUrl?.(u)
      check("MD2f POSITIVE bareMediaUrl drops the transform parameters (width/height/w/h, quality/q, fit, format/fm, auto, dpr, crop, resize, transform[…]) and keeps the naming ones",
        bf(`${PX}?width=400&quality=80`) === PX && bf(`${PX}?W=1&H=2&Q=3&fit=x&fm=y&auto=z&dpr=2&crop=c&resize=r&transform%5Bwidth%5D=9&transform.height=8`) === PX && bf("https://cdn.example/photo?id=A&width=400") === "https://cdn.example/photo?id=A",
        [bf(`${PX}?width=400&quality=80`), bf("https://cdn.example/photo?id=A&width=400")])
      check("MD2f CONTROL two distinct ?id= photos stay distinct with or without a transform (?id=A&w=400 ≠ ?id=B&w=400), and an id-only photo is untouched",
        bf("https://cdn.example/photo?id=A&w=400") !== bf("https://cdn.example/photo?id=B&w=400") && bf("https://cdn.example/photo?id=B") === "https://cdn.example/photo?id=B", [bf("https://cdn.example/photo?id=A&w=400"), bf("https://cdn.example/photo?id=B&w=400")])
      const mId = ew(); mId.tables.agent_voice_profiles.push({ id: "vp-id", agent_id: AGENT2, brokerage_id: T1, elevenlabs_voice_id: null, training_status: "ready", is_default: false, did_avatar_id: null, did_photo_url: "https://media.example/photo?id=A" })
      const i1 = await run(() => { G.__MD2.mem = mId; return gateFn(mId, null, "https://media.example/photo?id=A&w=400", { speakerNamed: false, tenantId: T1 }) })
      const i2 = await run(() => { G.__MD2.mem = mId; return gateFn(mId, null, "https://media.example/photo?id=B&w=400", { speakerNamed: false, tenantId: T1 }) })
      check("MD2f CONTROL at the gate: the colleague's ?id=A photo (no consent) asked resized is refused, while ?id=B resized — another photo — is allowed", i1?.ok === false && i2?.ok === true, { i1, i2 })
    }

    // ── P0-1: /api/did/generate-video asks the gate for a body-supplied photo / video, and stamps the face it made ────────────
    const gvRoute = stripComments(src("app/api/did/generate-video/route.ts"))
    const gvGated = (x: string) => {
      const gate = x.search(/requireConsentForVideoAvatarSource\(ownershipReader, \(speakerAgent\.data as \{ id\?: string \} \| null\)\?\.id \?\? null, String\(sourceUrl\), \{ speakerNamed: true, tenantId: auth\.brokerageId \?\? null \}\)/)
      const claim = x.search(/\.neq\("status", "generating"\)/), paid = x.search(/runPaidEgress</)
      return gate > 0 && claim > gate && paid > gate && /needs_consent: true, refused: "on_camera_consent_required"/.test(x)
        && /\.eq\("user_id", speakerUserId\)\.eq\("brokerage_id", auth\.brokerageId \?\? ""\)\.maybeSingle\(\)/.test(x) && /if \(speakerAgent\.error\) return/.test(x)
    }
    const gvStamps = (x: string) => /provider_avatar_id: resolvedAvatarId \?\? null/.test(x) && /presenter_source: bareMediaUrl\(String\(sourceUrl\)\)/.test(x)
      && /resolveLikenessOwnership\(ownershipReader, \{ actorId: String\(resolvedAvatarId\)/.test(x)
    check("MD2d P0-1 POSITIVE (RED AT BASE; read from source) the route asks THE consent gate for a body photo / video against the SPEAKER's agent row (session tenant, error read) BEFORE the slot claim and the paid door, refusing 'needs_consent'", gvGated(gvRoute))
    check("MD2d P0-1 POSITIVE (RED AT BASE; read from source) it judges the RESOLVED avatar (the caller's or the agent's default) and stamps the face on the project (provider_avatar_id, else presenter_source, bare)", gvStamps(gvRoute))
    check("MD2d P0-1 POSITIVE CONTROL the finder rejects the route with the gate moved after the slot claim, and with the stamp removed",
      gvGated(gvRoute) && !gvGated(gvRoute.replace(/\.neq\("status", "generating"\)/, "").replace(/(const \{ data: claimed)/, '.neq("status", "generating") $1').replace(/requireConsentForVideoAvatarSource\(ownershipReader/, "X(ownershipReader") + ' requireConsentForVideoAvatarSource(ownershipReader, (speakerAgent.data as { id?: string } | null)?.id ?? null, String(sourceUrl), { speakerNamed: true, tenantId: auth.brokerageId ?? null })')
      && !gvStamps(gvRoute.replace(/presenter_source: bareMediaUrl\(String\(sourceUrl\)\)/, "")))
    // The gate the route asks, DRIVEN as the route calls it (the speaker's own agent row, speakerNamed): withdrawn → refused 428.
    if (gateFn) {
      const gr = pw(); withdrawOnCamera(gr)
      const r1 = await run(() => gateFn(gr, AG5, `${P5}?token=BODY`, { speakerNamed: true, tenantId: T1 }))
      const r2 = await run(() => gateFn(pw(), AG5, `${P5}?token=BODY`, { speakerNamed: true, tenantId: T1 }))
      const r3 = await run(() => gateFn(pw(), null, `${P5}?token=BODY`, { speakerNamed: true, tenantId: T1 }))
      check("MD2d P0-1 NEGATIVE the route's call: the speaker's own withdrawn photo is refused 428; a speaker with no agent row in the tenant is refused — POSITIVE CONTROL: standing, allowed",
        r1?.ok === false && r1?.refusal?.status === 428 && r3?.ok === false && r2?.ok === true, { r1: r1?.refusal?.status ?? r1, r2: r2?.ok, r3: r3?.ok })
    }

    // ── P1-2 (the teardown half): the withdrawal ends the sessions and renders of the D-ID avatars made from the footage ───────
    if (withdrawConsent) {
      const DA = "did-avatar-md2d-f5", LSD = "eeeeeeee-0000-4000-8000-0000000000d7", LSX = "eeeeeeee-0000-4000-8000-0000000000d8"
      const RD = "bbbbbbbb-0000-4000-8000-0000000000d7", RN = "bbbbbbbb-0000-4000-8000-0000000000d8", RS = "bbbbbbbb-0000-4000-8000-0000000000d9", RX = "bbbbbbbb-0000-4000-8000-0000000000da"
      const tw = (): MemClient => {
        const m = pw({ renders: [
          { id: RD, ...prow({ likenessId: DA }), render_status: "queued", used_voiceover: false, retry_count: 0 },
          // P1-3: a legacy row of the owner naming a VOICE and no face — the old owner fallback skipped it.
          { id: RN, brokerage_id: T1, agent_user_id: AG5U, composition_id: "AgentTalkingHeadReel", input_props: { ...reel, avatarVideoUrl: "https://media.example/legacy-f5.mp4", narrationVoiceId: STOCK }, used_did_avatar: true, used_voiceover: false, render_status: "queued", retry_count: 0 },
          // An AI stock presenter's face is never the owner's — not cancelled.
          { id: RS, brokerage_id: T1, agent_user_id: AG5U, composition_id: "AgentTalkingHeadReel", input_props: { ...reel, avatarVideoUrl: "https://media.example/stock-f5.mp4", presenter: { mode: "ai_stock", faceId: "public_stock_face" } }, used_did_avatar: true, used_voiceover: false, render_status: "queued", retry_count: 0 },
          // P2-1: a COLLEAGUE's render whose clip recorded the same photo url — not the withdrawing agent's to cancel.
          { id: RX, brokerage_id: T1, agent_user_id: AGENT_USER, composition_id: "AgentTalkingHeadReel", input_props: { ...reel, avatarVideoUrl: "https://media.example/colleague.mp4", likenessSource: P5 }, used_did_avatar: true, used_voiceover: false, render_status: "queued", retry_count: 0 },
        ] })
        m.tables.agent_voice_profiles.push({ id: "vp-f5", agent_id: AG5, brokerage_id: T1, elevenlabs_voice_id: null, training_status: "ready", is_default: true, did_avatar_id: DA })
        m.tables.live_agent_sessions.push(session(LSD, AG5, { likeness_id: DA }), session(LSX, AGENT, { likeness_id: FACE }))
        return m
      }
      const ctxD = { userId: AG5U, actorUserId: AG5U, agentId: AG5, brokerageId: T1, userType: "agent", isImpersonating: false, impersonatorUserId: null, readOnly: false }
      const mT = tw()
      G.__MD2.mem = mT; G.__MD2.write = ctxD
      let wT: any
      try { wT = await run(() => withdrawConsent()) } finally { G.__MD2.write = null }
      check("MD2d P1-2 NEGATIVE (RED AT BASE) the withdrawal ENDS the open session showing the agent's D-ID avatar (made from their footage) and cancels its queued render — a colleague's session untouched",
        wT?.ok === true && ls(mT, LSD)?.status === "ended" && rr(mT, RD)?.render_status === "cancelled" && ls(mT, LSX)?.status === "active", { wT: JSON.stringify(wT).slice(0, 300), LSD: ls(mT, LSD)?.status, RD: rr(mT, RD)?.render_status, LSX: ls(mT, LSX)?.status })
      check("MD2d P1-3 NEGATIVE (RED AT BASE) it cancels the owner's legacy render that names a narration voice and no face", rr(mT, RN)?.render_status === "cancelled", rr(mT, RN)?.render_status)
      check("MD2d P2-1 NEGATIVE (RED AT BASE) a COLLEAGUE's render whose clip recorded the same photo url is NOT cancelled (the photo matches the owner's renders only)", rr(mT, RX)?.render_status === "queued", rr(mT, RX)?.render_status)
      check("MD2d P1-3 POSITIVE CONTROL an AI stock presenter render of the owner is not cancelled (its face is nobody's)", rr(mT, RS)?.render_status === "queued", rr(mT, RS)?.render_status)
    }
    {
      const regD = await load("lib/remotion/registry.ts")
      const cancelD = fnOf(regD, "cancelQueuedRendersForLikeness")
      if (cancelD) {
        const RN2 = "bbbbbbbb-0000-4000-8000-0000000000db"
        const mk = () => world({ renders: [{ id: RN2, brokerage_id: T1, agent_user_id: AGENT_USER, composition_id: "AgentTalkingHeadReel", input_props: { ...reel, avatarVideoUrl: "https://media.example/legacy-twin.mp4", narrationVoiceId: STOCK }, used_did_avatar: true, used_voiceover: false, render_status: "queued", retry_count: 0 }] })
        const mq = mk()
        await run(() => cancelD(mq, { brokerageId: T1, ownerUserIds: [AGENT_USER], likenessIds: [FACE_2], revokedByUserId: AGENT_USER, reason: "probe" }))
        check("MD2d P1-3 POSITIVE CONTROL a TWIN withdrawal (one face, not every face) still leaves a legacy row naming a voice alone — everyFaceOfOwners is the on-camera withdrawal's, not a widening of every cancel",
          rr(mq, RN2)?.render_status === "queued", rr(mq, RN2)?.render_status)
      }
    }

    // ── P2-2: bareMediaUrl keeps the params that NAME the media, drops only the signing ones ──────────────────────────────────
    {
      const geoD = await load("lib/remotion/composition-geometry.ts")
      const b = (u: string) => geoD?.bareMediaUrl?.(u)
      check("MD2d P2-2 NEGATIVE (RED AT BASE) two photos told apart only by their query (?id=A, ?id=B) stay DISTINCT", b("https://cdn.example/photo?id=A") !== b("https://cdn.example/photo?id=B"), [b("https://cdn.example/photo?id=A"), b("https://cdn.example/photo?id=B")])
      check("MD2d P2-2 POSITIVE the signing params (token, X-Amz-*, Expires, Signature, sig…) are dropped, the naming ones kept in a stable order",
        b("https://cdn.example/photo?id=A&token=1") === b("https://cdn.example/photo?X-Amz-Signature=z&id=A&Expires=9") && b("https://cdn.example/p?b=2&a=1") === b("https://cdn.example/p?a=1&b=2") && b("https://cdn.example/p?a=1") === "https://cdn.example/p?a=1",
        [b("https://cdn.example/photo?id=A&token=1"), b("https://cdn.example/photo?X-Amz-Signature=z&id=A&Expires=9")])
      check("MD2d P2-2 POSITIVE CONTROL a signed url still compares bare to its unsigned self (the MD2c match is kept)", b(`${P5}?token=SIMULATED-signed`) === P5 && b(`${P5}#frag`) === P5, b(`${P5}?token=SIMULATED-signed`))
    }

    // ── P2-3: the withdraw control for an agent with no twin (a profile-photo presenter) ──────────────────────────────────────
    {
      const panelD = stripComments(src("app/dashboard/settings/twin-studio/components/twin-grant-panel.tsx"))
      const clientD = stripComments(src("app/dashboard/settings/twin-studio/twin-studio-client.tsx"))
      const studioD = stripComments(src("app/actions/twin-studio.ts"))
      const standalone = (p: string, c: string) => /export function OnCameraConsentStandalone\(/.test(p) && /<OnCameraConsentControl faceConsent=/.test(p.slice(p.indexOf("export function OnCameraConsentStandalone(")))
        && /twins\.length === 0 \? \([\s\S]{0,200}<OnCameraConsentStandalone onCamera=\{onCamera\} \/>/.test(c)
      check("MD2d P2-3 POSITIVE (RED AT BASE; read from source) with NO twin card, Twin Studio still offers the on-camera Withdraw (OnCameraConsentStandalone, fed by listMyTwins' onCamera)",
        standalone(panelD, clientD) && /onCamera\?: \{ state: "verified" \| "withdrawn" \| "missing" \| "unknown"/.test(studioD) && /readOnCameraConsent\(/.test(studioD.slice(studioD.indexOf("export async function listMyTwins("))))
      check("MD2d P2-3 POSITIVE CONTROL the finder rejects a client that renders the empty state without it", !standalone(panelD, clientD.replace(/<OnCameraConsentStandalone onCamera=\{onCamera\} \/>/, "")))
      check("MD2d P1-2 POSITIVE (RED AT BASE; read from source) the confirmation says the avatars made from the photos stop too — and no longer that they 'keep their own grant' (the UI never claims less or more than the code)",
        /avatars made from/.test(panelD) && !/keep(s)? (its|their) own grant/.test(panelD) && /avatars made from them/.test(studioD) && !/keeps its own grant/.test(studioD))
    }

    // ── P2-4: the verify route answers a withdrawn consent as withdrawn ───────────────────────────────────────────────────────
    {
      const vr = await load("app/api/did/consent/verify/route.ts")
      const POSTv = fnOf(vr, "POST")
      check("[load] app/api/did/consent/verify/route.ts POST (MD2d)", !!POSTv)
      if (POSTv) {
        const verify = async (m: MemClient) => {
          G.__MD2.mem = m; G.__MD2.user = { id: AG5U }
          try {
            const res = await run(() => POSTv({ json: async () => ({ consent_id: "SIMULATED-did-consent-f5", source_url: "https://media.example/consent-f5.mp4" }) }))
            return { status: res?.status, body: res && typeof res.json === "function" ? await res.json().catch(() => null) : res }
          } finally { G.__MD2.user = null }
        }
        const v1m = pw(); withdrawOnCamera(v1m)
        const v1 = await verify(v1m)
        check("MD2d P2-4 NEGATIVE (RED AT BASE) a replayed consent_id of a WITHDRAWN consent is answered withdrawn (409), never 'verified' — and nothing re-verifies it",
          v1.status === 409 && v1.body?.status === "withdrawn" && !!(v1m.tables.agent_did_consents ?? []).find((r) => r.id === "dc-f5")?.revoked_at, v1)
        const v3 = await verify(seam(pw(), { down: new Set(["agent_did_consents"]) }))
        check("MD2d P2-4 NEGATIVE (RED AT BASE) the consent read refused is 503 — never 'not found', never 'verified'", v3.status === 503 && v3.body?.status !== "verified", v3)
        const v2 = await verify(pw())
        check("MD2d P2-4 POSITIVE CONTROL a standing verified consent is still answered verified (idempotent)", v2.status === 200 && v2.body?.status === "verified", v2)
      }
    }

    // ── P2-5: a refused presenter read answers no face (never the profile photo), and its callers hold ────────────────────────
    {
      const pm = await load("lib/video/presenter-media.ts")
      const rap = fnOf(pm, "resolveAgentPresenterMedia")
      check("[load] lib/video/presenter-media.ts resolveAgentPresenterMedia (MD2d)", !!rap)
      if (rap) {
        const q1 = await run(() => rap({ agentUserId: AGENT4_USER, brokerageId: T1 }, seam(world(), { down: new Set(["agent_avatar_assets"]) })))
        check("MD2d P2-5 NEGATIVE (RED AT BASE) the avatar-asset read refused answers NO face (canRender false, unreadable said) — never the profile's avatar in the default twin's place",
          q1?.canRender === false && !q1?.actorId && !q1?.avatarImageUrl && typeof q1?.unreadable === "string" && q1.unreadable.length > 0, q1)
        const q2 = await run(() => rap({ agentUserId: AGENT4_USER, brokerageId: T1 }, world()))
        check("MD2d P2-5 POSITIVE CONTROL the reads answering, the profile's avatar is that agent's presenter (canRender)", q2?.canRender === true && q2?.actorId === FACE_P && !q2?.unreadable, q2)
      }
      const cron = stripComments(src("app/api/cron/director-reel-render/route.ts"))
      const cronHolds = (x: string) => {
        const hold = x.search(/result: "held_presenter_unreadable"/), park = x.search(/awaiting_presenter_setup/)
        return hold > 0 && park > hold && /\.update\(\{ status: "queued", updated_at: new Date\(\)\.toISOString\(\) \}\)\.eq\("id", row\.id\)\.eq\("status", "generating"\)\.select\("id"\)/.test(x)
      }
      check("MD2d P2-5 POSITIVE (RED AT BASE; read from source) the director's reel cron HANDS BACK the claim (generating → queued, counted) on a refused presenter read — before it would park the reel as 'finish your avatar' and notify",
        cronHolds(cron))
      check("MD2d P2-5 POSITIVE CONTROL the finder rejects the cron with the hand-back removed", !cronHolds(cron.replace(/result: "held_presenter_unreadable"/, "")))
      const subm = stripComments(src("lib/video/avatar-track-submit.ts")), stg = stripComments(src("lib/video/video-staging.ts"))
      check("MD2d P2-5 POSITIVE (RED AT BASE; read from source) the avatar-track submit and the Studio staging say a refused read as one — never 'no avatar' / 'no twin on file'",
        /if \(presenter\.unreadable\) return \{ submitted: false, reason: `the agent's presenter could not be read/.test(subm) && /your twin could not be checked right now/.test(stg))
    }

    // ── P2-6: a replaced headshot is refused with a true reason ───────────────────────────────────────────────────────────────
    if (refusal) {
      const e1 = await run(() => refusal(pw({ newDefault: true, dropOld: true }), prow({ likenessSource: P5 })))
      check("MD2d P2-6 NEGATIVE (RED AT BASE) a clip whose photo is no longer a face record of the agent says WHY truly (removed, or the profile photo replaced) — not 'no longer one of the agent's avatars'",
        e1?.terminal === true && /no longer one of the agent's face records/.test(String(e1?.reason)) && /replaced/.test(String(e1?.reason)) && !/no longer one of the agent's avatars/.test(String(e1?.reason)), e1)
      const e2 = await run(() => refusal(pw({ newDefault: true }), prow({ likenessSource: P5 })))
      check("MD2d P2-6 POSITIVE CONTROL the photo still a face record renders (null)", e2 === null, e2)
    }

    // ═══ §O MD2e R28 — owner ruling 28 (2026-12-23, "Require consent for both"): no face animates unless its owner's on-camera
    // consent is on record and live — the pre-gate D-ID avatar exception is retired, at the render door, the live session and Simli.
    section("§O MD2e R28 — no face animates without its owner's on-camera consent on record and live (render, session, Simli)")
    {
      const pre = (): MemClient => { const m = world(); m.tables.agent_did_consents = []; return m } // AGENT's avatar, minted before the gate
      const gone = (): MemClient => offCamera(world())
      const R28 = /no on-camera consent on record/
      const NEXT = /Twin Studio \(\/dashboard\/settings\/twin-studio\)/
      const renderRow = (): Row => ({ brokerage_id: T1, agent_user_id: AGENT_USER, composition_id: "AgentTalkingHeadReel", used_did_avatar: true,
        input_props: { ...reel, agentName: "Sample Agent", avatarVideoUrl: "https://media.example/r28-clip.mp4", likenessId: FACE, likenessUse: "video_narration" } })
      if (refusal) {
        const r1 = await run(() => refusal(pre(), renderRow()))
        check("MD2e R28 NEGATIVE (RED AT BASE) RENDER: a pre-gate D-ID avatar whose owner never recorded an on-camera consent is refused terminally, naming the next step (record it in Twin Studio, with the link) — nothing deleted",
          r1?.terminal === true && R28.test(String(r1?.reason)) && NEXT.test(String(r1?.reason)) && /nothing was deleted/.test(String(r1?.reason)), r1)
        const r2 = await run(() => refusal(world(), renderRow()))
        check("MD2e R28 POSITIVE RENDER: with the owner's verified on-camera consent the same render is allowed (null)", r2 === null, r2)
        const r3 = await run(() => refusal(gone(), renderRow()))
        check("MD2e R28 CONTROL RENDER: a WITHDRAWN consent is refused, unchanged (the withdrawal answer, not the not-on-record one)", r3?.terminal === true && WITHDREW.test(String(r3?.reason)) && !R28.test(String(r3?.reason)), r3)
      }
      if (dls) {
        const sess = (m: MemClient) => run(() => dls(m, { agentId: AGENT, tenantId: T1, voiceId: STOCK, likenessId: FACE }))
        const s1 = await sess(pre())
        check("MD2e R28 NEGATIVE (RED AT BASE) SESSION: the live door asked for that same D-ID face refuses it — likeness_not_allowed, with the next step",
          s1?.ok === false && s1?.code === "likeness_not_allowed" && R28.test(String(s1?.tenantMessage)) && NEXT.test(String(s1?.tenantMessage)), s1)
        const s2 = await sess(world())
        check("MD2e R28 POSITIVE SESSION: with the verified consent the live face is allowed", s2?.ok === true, s2)
        const s3 = await sess(gone())
        check("MD2e R28 CONTROL SESSION: a withdrawn consent is refused, unchanged", s3?.ok === false && s3?.code === "likeness_not_allowed" && WITHDREW.test(String(s3?.tenantMessage)), s3)
        const simli = (m: MemClient) => run(() => dls(m, { agentId: AGENT, tenantId: T1, voiceId: STOCK, requireOnCameraConsent: true }))
        const m1 = await simli(pre())
        check("MD2e R28 NEGATIVE (RED AT BASE: the answer named no next step) SIMLI: a Simli face with no on-camera consent on record is refused, naming the next step",
          m1?.ok === false && m1?.code === "likeness_not_allowed" && R28.test(String(m1?.tenantMessage)) && NEXT.test(String(m1?.tenantMessage)), m1)
        const m2 = await simli(world())
        check("MD2e R28 POSITIVE SIMLI: with the verified consent the Simli face speaks", m2?.ok === true, m2)
        const m3 = await simli(gone())
        check("MD2e R28 CONTROL SIMLI: a withdrawn consent is refused, unchanged", m3?.ok === false && WITHDREW.test(String(m3?.tenantMessage)), m3)
      }
      if (gateFn) {
        // THE PHOTO PRESENTER: the speaker's own stored photo with no consent on record is refused (unchanged since QZ), now with the link.
        const g0 = pw(); g0.tables.agent_did_consents = g0.tables.agent_did_consents.filter((r) => r.agent_id !== AG5)
        const ph = await run(() => gateFn(g0, AG5, P5, { agentsOwnFace: true }))
        check("MD2e R28 NEGATIVE PHOTO: the agent's own photo with no on-camera consent on record is refused, naming the next step with the link", ph?.ok === false && NEXT.test(String(ph?.refusal?.message)), ph)
      }
      // ═══ MD2e R29 — owner ruling 29 (2026-12-23, "yes, re-consent re-enables older avatars"): the OWNER's new live consent
      // re-enables NEW renders and sessions of the avatars made from their footage; what the withdrawal cancelled stays cancelled;
      // another person's consent never re-enables anyone's.
      const reconsent = (m: MemClient, agent: string, id: string): MemClient => {
        m.tables.agent_did_consents.push({ id, agent_id: agent, did_consent_id: `SIMULATED-${id}`, consent_text: "SIMULATED", status: "verified", verified_at: at(0), language: "en", source_url: null, revoked_at: null, revoked_by_user_id: null })
        return m
      }
      if (refusal && dls) {
        const q0 = await run(() => refusal(gone(), renderRow()))
        check("MD2e R29 CONTROL before re-consent the withdrawn owner's avatar is refused (the world sees the withdrawal)", q0?.terminal === true && WITHDREW.test(String(q0?.reason)), q0)
        const back = (): MemClient => reconsent(gone(), AGENT, "dc-1b")
        const q1 = await run(() => refusal(back(), renderRow()))
        const q2 = await run(() => dls(back(), { agentId: AGENT, tenantId: T1, voiceId: STOCK, likenessId: FACE }))
        const q3 = await run(() => dls(back(), { agentId: AGENT, tenantId: T1, voiceId: STOCK, requireOnCameraConsent: true }))
        check("MD2e R29 POSITIVE withdraw, then the SAME agent records a new verified consent: a NEW render of the old avatar is allowed, and a NEW live session (D-ID face and Simli) too",
          q1 === null && q2?.ok === true && q3?.ok === true, { q1, q2, q3 })
        const colleague = (): MemClient => reconsent(gone(), AGENT2, "dc-colleague")
        const q4 = await run(() => refusal(colleague(), renderRow()))
        const q5 = await run(() => dls(colleague(), { agentId: AGENT, tenantId: T1, voiceId: STOCK, likenessId: FACE }))
        check("MD2e R29 NEGATIVE a COLLEAGUE's new verified consent never re-enables this agent's avatar — render and session still refused as withdrawn",
          q4?.terminal === true && WITHDREW.test(String(q4?.reason)) && q5?.ok === false && WITHDREW.test(String(q5?.tenantMessage)), { q4, q5 })
      }
      if (withdrawConsent && requeue && refusal) {
        // DRIVEN through the withdrawal door: AG5's D-ID avatar (minted from AG5's footage, recorded on their profile) has a queued
        // render and an open session; the press cancels and ends them; AG5 then records a new consent.
        const DA9 = "did-avatar-r29-f5", RD9 = "bbbbbbbb-0000-4000-8000-0000000000e9", LS9 = "eeeeeeee-0000-4000-8000-0000000000e9"
        const m9 = pw({ renders: [{ id: RD9, ...prow({ likenessId: DA9 }), render_status: "queued", used_voiceover: false, retry_count: 0 }] })
        m9.tables.agent_voice_profiles.push({ id: "vp-r29", agent_id: AG5, brokerage_id: T1, elevenlabs_voice_id: null, training_status: "ready", is_default: true, did_avatar_id: DA9 })
        m9.tables.live_agent_sessions.push(session(LS9, AG5, { likeness_id: DA9 }))
        G.__MD2.mem = m9; G.__MD2.write = { userId: AG5U, actorUserId: AG5U, agentId: AG5, brokerageId: T1, userType: "agent", isImpersonating: false, impersonatorUserId: null, readOnly: false }
        let w9: any
        try { w9 = await run(() => withdrawConsent()) } finally { G.__MD2.write = null }
        reconsent(m9, AG5, "dc-f5-new")
        for (let t = 0; t < 3; t++) await run(() => requeue(m9)) // three ticks of the requeue cron after the re-consent
        check("MD2e R29 NEGATIVE the render CANCELLED at the withdrawal stays cancelled after the re-consent (three requeue ticks later), and the ended session stays ended — nothing is revived",
          w9?.ok === true && rr(m9, RD9)?.render_status === "cancelled" && ls(m9, LS9)?.status === "ended", { w9: JSON.stringify(w9).slice(0, 200), RD9: rr(m9, RD9)?.render_status, LS9: ls(m9, LS9)?.status })
        const q6 = await run(() => refusal(m9, { ...prow({ likenessId: DA9 }), render_status: "queued" }))
        check("MD2e R29 POSITIVE … while a NEW render of that same avatar, asked after the re-consent, is allowed (null)", q6 === null, q6)
      }
      // ═══ MD2f — WHO withdrew (agent_did_consents.revoked_by_user_id, written by the withdrawal) is READ by the one reader and shown
      // to the person: "You withdrew your on-camera consent on <date>". Only a yes/no reaches the client — never anyone's id.
      const listTwins = fnOf(studio2, "listMyTwins")
      if (withdrawConsent && listTwins) {
        const asAG5 = () => { G.__MD2.write = { userId: AG5U, actorUserId: AG5U, agentId: AG5, brokerageId: T1, userType: "agent", isImpersonating: false, impersonatorUserId: null, readOnly: false } }
        const mW = pw(); G.__MD2.mem = mW; asAG5()
        let wv: any, seen: any
        try { wv = await run(() => withdrawConsent()); seen = await run(() => listTwins()) } finally { G.__MD2.write = null }
        const row = (mW.tables.agent_did_consents ?? []).find((r) => r.agent_id === AG5 && r.revoked_at)
        const oc = seen?.onCamera, card = (seen?.twins ?? [])[0]
        const said = oc?.state === "withdrawn" ? oc : card ? { withdrawnAt: card.faceConsentWithdrawnAt, withdrawnBySelf: card.faceConsentWithdrawnBySelf } : oc
        check("MD2f POSITIVE (RED AT BASE) after the owner withdraws, Twin Studio's read carries the withdrawal's DATE and that it was THEY who withdrew (revoked_by_user_id read through readOnCameraConsent)",
          wv?.ok === true && row?.revoked_by_user_id === AG5U && said?.withdrawnAt === row?.revoked_at && said?.withdrawnBySelf === true, { wv: JSON.stringify(wv).slice(0, 160), said, row: row && { revoked_at: row.revoked_at, by: row.revoked_by_user_id } })
        // CONTROL: the same withdrawal recorded by SOMEONE ELSE (support, acting on a request) is not said to be the person's own —
        // and that other person's id is nowhere in what the client receives.
        const STAFF = "aaaaaaaa-0000-4000-8000-00000000ffff"
        const mO = pw(); for (const r of mO.tables.agent_did_consents ?? []) if (r.agent_id === AG5) { r.revoked_at = at(-2); r.revoked_by_user_id = STAFF }
        G.__MD2.mem = mO; asAG5()
        let other: any
        try { other = await run(() => listTwins()) } finally { G.__MD2.write = null }
        const oc2 = other?.onCamera, card2 = (other?.twins ?? [])[0]
        const self2 = oc2?.state === "withdrawn" ? oc2.withdrawnBySelf : card2?.faceConsentWithdrawnBySelf
        check("MD2f CONTROL a withdrawal stamped by ANOTHER user is not shown as the person's own (withdrawnBySelf false, the date still shown), and that user's id never reaches the client",
          (oc2?.state === "withdrawn" || !!card2?.faceConsentWithdrawnAt) && self2 === false && !JSON.stringify(other ?? {}).includes(STAFF), { oc2, card: card2 && { at: card2.faceConsentWithdrawnAt, self: card2.faceConsentWithdrawnBySelf } })
        const panelF = stripComments(src("app/dashboard/settings/twin-studio/components/twin-grant-panel.tsx"))
        const showsWho = (x: string) => /\{withdrawnBySelf \? "You withdrew your on-camera consent on" : "Your on-camera consent was withdrawn on"\} \{new Date\(withdrawnAt\)\.toLocaleDateString\(\)\}/.test(x)
          && (x.match(/<OnCameraConsentControl [^>]*withdrawnBySelf=\{/g) ?? []).length === 2
        check("MD2f POSITIVE (RED AT BASE; read from source) the panel says \"You withdrew your on-camera consent on <date>\" when it was the person, and both controls are fed the yes/no", showsWho(panelF))
        check("MD2f POSITIVE CONTROL the finder rejects a panel that drops the person's own wording", !showsWho(panelF.replace('"You withdrew your on-camera consent on"', '"On-camera consent withdrawn"')))
      }
      const srcR = stripComments(src("lib/did/speech-route.ts"))
      const fallback = (x: string) => /if \(c\.state === "withdrawn"\) return \{ ok: false, tenantMessage: ON_CAMERA_WITHDRAWN_REFUSAL \}\s*\n\s*if \(c\.state !== "verified"\) return \{ ok: false, tenantMessage: ON_CAMERA_NOT_ON_RECORD_REFUSAL \}/.test(x)
      check("MD2e R28 POSITIVE (read from source) the ONE face judgment refuses every state but 'verified' (the never-recorded branch is gone)", fallback(srcR))
      check("MD2e R28 POSITIVE CONTROL the finder rejects the judgment with the not-on-record refusal removed", !fallback(srcR.replace(/if \(c\.state !== "verified"\) return \{ ok: false, tenantMessage: ON_CAMERA_NOT_ON_RECORD_REFUSAL \}/, "")))
    }
  }

  section("no network, no provider")
  const reached = G.__MD2.fetches as string[]
  check("nothing left the process: the only fetches were Simli readiness probes into the stub that throws (no live call, nothing bought)",
    reached.every((u) => /simli/i.test(u)), reached.slice(0, 5))

  console.log(`\nBLIND SPOTS (published):
  · Evidence tier: code-simulated throughout (in-memory database, counted provider stubs). §A's route order, §I's website door,
    §J's director carry and §K's wiring are READ FROM SOURCE (comment-stripped), each with a positive control; the portal door,
    the 9:16 child, the clip merge, the cancel, the close, the teardown, the retry and the Simli seam are DRIVEN.
  · A legacy avatar render that names no face is judged on the agent's CURRENT recorded face (resolveAgentPresenterMedia): a D-ID
    avatar id through resolveLikenessOwnership, a photo / video url through the on-camera consent gate the submit asked, the
    agent leaving and the photo twin's voice consent (MD2b). A render naming no agent, an agent gone, or no avatar at all is
    TERMINAL with what to do; only a read that could not run holds it (failed, the bounded requeue retries).
  · §M CONSENT (MD2c, owner ruling 2026-12-23 — replaces MD2b's owner item "agent_did_consents records no withdrawal"): the
    on-camera consent is withdrawn by its owner (withdrawMyOnCameraConsent) into revoked_at / revoked_by_user_id, columns m1597
    adds — applied live 2026-12-23 (ledger 20261223180125). The in-memory table holds them (the after-apply world); 42703 / PGRST204 from the seam is the
    before-apply world. Not simulated: the live CHECK and index m1597 adds (proved in one rolled-back live block instead), and
    D-ID's own copy of the consent (account-side, never deleted here — the answer says so). Since MD2d (P1-2) a D-ID avatar minted
    from the agent's footage is stopped by this withdrawal too: resolveLikenessOwnership reads the consent for every avatar
    recorded for an agent, and the press cancels its renders and ends its sessions.
  · The portal door still counts the session in usage_logs (logMediaUsage) before the row is written and re-asked; a refused mint
    leaves that one count. No money moves there; the vendor minutes are booked only by a close that closed a row (§E).
  · No D-ID or Simli session-close API is verified for this repo (P2-6): an ended row stops the browser at its next status poll and
    the provider key lapses on its own — nothing here claims a provider-side close.
  · §L composes the five avatar compositions under a stub runtime (renderToStaticMarkup at chosen frames): it proves the line is
    in the element tree as text, not where it sits against each layout's logo or chips — no screen capture was taken here.
    FullListingPresentation mounts none: its cards show the agent's real photo and its chapters carry the line in their own pixels.
  · The cancel reads at most 50 pages of 1,000 rows per state and says so past that (not driven: 50,000 rows); the render door
    still re-asks every row it claims.
  · The Partners' Meeting producer's stamp is READ FROM SOURCE (with a control); its render row is driven at the door.
  · §M (MD2c): a photo clip is judged on the photo its submit RECORDED (provider_metadata.presenter_source → likenessSource). A
    clip submitted before MD2c, and a Partners' Meeting show the agent fronts, record none and are judged on the agent's CURRENT
    photo, as before. The two submits' recording is READ FROM SOURCE (with a control); the orchestrator and the door are driven.
  · §M: a hold counts in retry_count like any requeue, so a row that later fails for an ORDINARY reason after a long hold has no
    ordinary retries left (it is left failed, said so). The hold's bound is 36 ticks of the 5-minute cron (about 3 hours); the
    held rows are read in their own window of 25, oldest first, so a backlog of more than 25 held rows advances 25 a tick.
  · §M: the task inserts of the withdrawal (lib/did/voice-consent.ts) name no assignee, so live (tasks.assigned_to_agent_id is NOT
    NULL) every request to a person is refused — simulated here with that refusal; the answer now says so and names support.
    revokeTwinLikenessEverywhere keeps its inner voice door's task ids but not its errors, so an unwritten request from THAT
    door is not in the answer (lane TR2c owns the file).
  · §N (MD2e, MD2f, the photo gate): a stored face is matched by its bare url (lib/remotion/composition-geometry.ts bareMediaUrl):
    signing and TRANSFORM parameters dropped, a Supabase /render/image/ path read as its /object/ path, naming parameters kept.
    A transform parameter outside that list (a CDN's own spelling, a path-segment resize such as /w_400/) still defeats the match.
    The platform-wide read is a LIKE on the path prefix (a superset), narrowed in code. Another account's agent's face is refused
    whatever its consent says, with one verdict that names nobody; a stored face whose agent row is gone counts as another's.
  · §O (MD2e R28/R29, owner rulings 28 and 29): no face animates without its owner's on-camera consent on record and live — the
    pre-gate exception MD2d kept is retired (live read 2026-12-23: 0 avatar or profile rows, 0 agents, so nothing pauses). A NEW
    verified consent of the SAME agent re-enables their avatars for new renders and sessions only; what a withdrawal cancelled
    stays cancelled (driven through three requeue ticks). Re-consent is judged per owning agent — a colleague's never counts.`)
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) { console.log(`FAILED:\n  - ${fails.join("\n  - ")}`); process.exitCode = 1 }
}

main().catch((e) => { console.error(e); process.exitCode = 1 })
