#!/usr/bin/env tsx
/**
 * scripts/wave159-f4-guard.ts — WAVE 159 · LANE 159F4: public, identity and live-avatar doors (review slice C, 159R2-C).
 *
 * DRIVES THE REAL exported doors over scripts/in-memory-supabase.ts, loaded from W159F4_ROOT (default: this tree), so the same
 * file run against the unfixed tree shows which cases were admitted there. Providers are SIMULATED AND COUNTED: the D-ID agent and
 * client-key calls, the Simli fail-over, the usage cap and media meter, the voice door (synthesizeSpeechStream) and global fetch
 * (only the same-origin brain relay is modelled; anything else throws). No live database, no paid call, no outbound message.
 *
 * §P0 R2C-03 + R2C-04 — an anonymous caller made an agent's cloned voice say arbitrary text:
 *   · /api/embed/session judged the origin from the BODY (omitted → no check), had no throttle, and returned liveSessionId.
 *     Now: a signed origin ticket the iframe page seals from the browser's Referer (lib/widget/resolve-widget-tenant.ts), the
 *     tenant's own site or a listed parent only, no domains → no paid live session, per-IP / per-widget throttles and a
 *     per-widget hourly mint bound — every refusal before any D-ID / Simli call.
 *   · /api/internal/voice-tts spoke caller-supplied text with only a live session id. Now: only the reply simli-turn issued for
 *     the session's current turn (sha256 under a turn id, lib/did/live-session-metering.ts), once.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-f4-guard.ts
 * Red at base:  W159F4_ROOT=<unfixed tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-f4-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { createHash } from "node:crypto"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159F4_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 70)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
/** Comment- and string-blanked source (CLAUDE.md §2 — a tombstone or a specimen is not a call site). */
const code = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? blankStrings(stripComments(readFileSync(p, "utf8"))) : "" }

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__F4 = {
  mem: null as MemClient | null, user: null as Row | null,
  did: 0, simli: 0, cap: 0, media: 0, tts: [] as Array<Record<string, unknown>>, relay: [] as Array<Record<string, unknown>>, model: 0, mail: 0,
}
const S = "globalThis.__F4"
const REPLACE: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.mem }`,
  "lib/supabase/server.ts": `export async function createClient(){ const s = ${S}.mem; return new Proxy(s, { get(t, p) { if (p === 'auth') return { getUser: async () => ({ data: { user: ${S}.user }, error: null }) }; return t[p] } }) }; export { createClient as createServerClient }`,
  "lib/did/agents.ts": `export async function ensureDIDAgent(){ ${S}.did++; return { ok: true, didAgentId: 'did-agent-SIMULATED', presenterType: 'expressive' } }; export async function issueClientKey(){ ${S}.did++; return { ok: true, clientKey: 'client-key-SIMULATED' } }`,
  "lib/usage/check-cap.ts": `export async function checkUsageCap(){ ${S}.cap++; return { allowed: true } }`,
  "lib/usage/log-media-usage.ts": `export async function logMediaUsage(){ ${S}.media++; return { ok: true } }`,
  "lib/live-agent/face-render.ts": `export async function resolveFaceRenderProvider(){ return ['did','simli'] }; export const simliFaceRenderAdapter = {}; export async function openSimliFailover(){ ${S}.simli++; return { ok: false, reason: 'not_in_provider_order', error: 'SIMULATED' } }`,
  "lib/voice/elevenlabs-tts.ts": `export const FALLBACK_VOICE_ID = 'fallback-voice'; export async function synthesizeSpeechStream(i){ ${S}.tts.push(i); return { success: true, response: new Response(new Uint8Array([1,2,3])) } }`,
  "lib/video/video-identity.ts": "export async function resolveVideoIdentity(){ return { voiceId: 'clone-of-agent' } }",
  "lib/voice/voice-resolver.ts": "export async function resolveSelfVoice(){ return { voiceId: 'self-voice', source: 'agent_clone' } }",
  "lib/errors/collect-error.ts": "export async function collectError(){ return null }; export function collectErrorSync(){ return null }",
  "lib/vendor-governance/usage-logger.ts": "export async function logVendorUsage(){ return { ok: true } }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": `export async function headers(){ return new Map(Object.entries(${S}.headers ?? {})) }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }`,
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
    return r
  },
})
const APP_URL = "https://app.example.test"
const BRAIN_REPLY = "Happy to help with the house on Elm Street."
G.fetch = async (url: string, init?: any) => {
  const u = String(url)
  if (u === `${APP_URL}/api/did/custom-llm`) {
    G.__F4.relay.push(JSON.parse(String(init?.body ?? "{}")))
    const sse = `data: ${JSON.stringify({ choices: [{ delta: { content: BRAIN_REPLY } }] })}\n\ndata: [DONE]\n\n`
    return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } })
  }
  throw new Error(`SIMULATED: no network in the 159F4 guard (${u})`)
}
process.env.NEXT_PUBLIC_APP_URL = APP_URL
process.env.DID_CUSTOM_LLM_KEY = "SIMULATED-custom-llm-key"
process.env.SECRETS_ENCRYPTION_KEY = "SIMULATED-guard-signing-passphrase"
delete process.env.SECRETS_ENCRYPTION_KEY_PREVIOUS
for (const k of ["ELEVENLABS_API_KEY", "SIMLI_API_KEY", "DID_API_KEY", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "TWILIO_AUTH_TOKEN", "SENDGRID_API_KEY", "RESEND_API_KEY"]) delete process.env[k]
process.on("unhandledRejection", () => { /* fire-and-forget echoes; fatal to nothing */ })

const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`  (load ${p} failed: ${(e as Error).message.slice(0, 200)})`); return {} } }
const quiet = async <T,>(fn: () => Promise<T>): Promise<T> => {
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; body: any; threw: string | null }> {
  try { const r = await quiet(fn); const body = r && typeof r.json === "function" ? await r.clone().json().catch(() => null) : null; return { r, body, threw: null } }
  catch (e) { return { r: undefined, body: null, threw: (e as Error)?.message ?? String(e) } }
}
let ipSeq = 0
const freshIp = () => `203.0.113.${++ipSeq}`
const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(url, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": freshIp(), ...headers }, body: JSON.stringify(body) }) as any
const sha = (t: string) => createHash("sha256").update(t, "utf8").digest("hex")

// ── the world: 2 tenants, a listed widget, a no-domains widget, another tenant's widget ────────────────────────────────────
const T1 = "11111111-0000-4000-8000-000000000001", T2 = "11111111-0000-4000-8000-000000000002"
const AGENT = "cccccccc-0000-4000-8000-000000000001", AGENT_USER = "aaaaaaaa-0000-4000-8000-000000000001"
const AGENT_B = "cccccccc-0000-4000-8000-000000000002", AGENT_B_USER = "aaaaaaaa-0000-4000-8000-000000000002"
const TWIN = "dddddddd-0000-4000-8000-000000000001", TWIN_B = "dddddddd-0000-4000-8000-000000000002"
const SITE_A = "https://agent-a.example", SITE_B = "https://agent-b.example", EVIL = "https://evil.example"
const RUN = Date.now()
function embedWorld(extra: Record<string, Row[]> = {}): MemClient {
  const widget = (id: string, public_id: string, b: string, agent_id: string, twin: string, allowed: string[]): Row =>
    ({ id, public_id, brokerage_id: b, agent_id, default_twin_id: twin, allowed_domains: allowed, is_active: true })
  const twin = (id: string, agent_id: string, b: string): Row =>
    ({ id, agent_id, brokerage_id: b, did_avatar_id: `presenter-${id}`, voice_id: `voice-${id}`, personality: null, status: "ready", approval_status: "approved", label: "Agent", greeting: null, is_default: true })
  return memSupabase({
    brokerages: [{ id: T1, slug: "harbor" }, { id: T2, slug: "bayview" }],
    embed_widgets: [
      widget("w-listed", "pub-listed", T1, AGENT, TWIN, [SITE_A]), widget("w-open", "pub-open", T1, AGENT, TWIN, []),
      widget("w-t2", "pub-t2", T2, AGENT_B, TWIN_B, [SITE_B]), widget("w-flood", "pub-flood", T1, AGENT, TWIN, [SITE_A]),
      widget("w-hour", "pub-hour", T1, AGENT, TWIN, [SITE_A]),
    ],
    agent_avatar_assets: [twin(TWIN, AGENT, T1), twin(TWIN_B, AGENT_B, T2)],
    embed_sessions: [], live_agent_sessions: [],
    ...extra,
  })
}
const resetCounts = () => { G.__F4.did = 0; G.__F4.simli = 0; G.__F4.cap = 0; G.__F4.media = 0; G.__F4.tts = []; G.__F4.relay = [] }

async function main() {
  // ════ §P0-a ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§P0-a R2C-03 /api/embed/session — the origin from the browser, throttled, bounded; refused before any paid call")
  const wt = await load("lib/widget/resolve-widget-tenant.ts")
  const route = await load("app/api/embed/session/route.ts")
  const POST = route.POST as ((r: any) => Promise<Response>) | undefined
  check("[load] the embed session route exports POST", typeof POST === "function")
  const hasTicket = typeof wt.signEmbedOriginTicket === "function" && typeof wt.embedParentFromHeaders === "function"
  const hdr = (h: Record<string, string>) => ({ get: (n: string) => h[n.toLowerCase()] ?? null })
  const ticketFor = (publicId: string, referer: string | null, opts: { host?: string; ttl?: number } = {}): string | null => {
    if (!hasTicket) return null
    const parent = wt.embedParentFromHeaders(hdr({ ...(referer ? { referer } : {}), host: opts.host ?? "app.example.test" }))
    return wt.signEmbedOriginTicket({ publicId, parentOrigin: parent.parentOrigin, ownSite: parent.ownSite, expiresAtMs: RUN + (opts.ttl ?? 60_000) })
  }
  const URL_S = `${APP_URL}/api/embed/session`
  if (POST) {
    // P1 positive — the legitimate iframe: the page judged the Referer, sealed it; the route mints.
    resetCounts(); G.__F4.mem = embedWorld()
    const p1 = await drive(() => POST(post(URL_S, { publicId: "pub-listed", visitorId: "v-1", originTicket: ticketFor("pub-listed", `${SITE_A}/listings/12`) })))
    const row1 = (G.__F4.mem.tables.embed_sessions ?? [])[0]
    check("P1 POSITIVE a listed site's iframe (Referer judged and sealed by the page) mints a live session",
      p1.r?.status === 200 && G.__F4.did === 2 && typeof p1.body?.clientKey === "string", { status: p1.r?.status, body: p1.body, did: G.__F4.did, threw: p1.threw })
    check("P1 the stored origin is the one the browser stated (the ticket), not a body field", row1?.origin === SITE_A, row1)

    // P2 — THE EXPLOIT: anonymous script, no origin, no ticket.
    resetCounts(); G.__F4.mem = embedWorld()
    const p2 = await drive(() => POST(post(URL_S, { publicId: "pub-listed", visitorId: "v-2" })))
    check("P2 NEGATIVE (the R2C-03 exploit) an anonymous POST with no origin and no ticket is refused, no D-ID/Simli call, no liveSessionId",
      p2.r?.status === 403 && G.__F4.did === 0 && G.__F4.simli === 0 && !p2.body?.liveSessionId && !p2.body?.clientKey, { status: p2.r?.status, did: G.__F4.did, body: p2.body })
    check("P2 the refusal is a plain sentence (no id, no code word in the sentence)", typeof p2.body?.error === "string" && !/_|[0-9a-f]{8}-/.test(p2.body.error), p2.body)

    // P3 — a body origin that names the listed site is still not proof.
    resetCounts(); G.__F4.mem = embedWorld()
    const p3 = await drive(() => POST(post(URL_S, { publicId: "pub-listed", visitorId: "v-3", origin: SITE_A })))
    check("P3 NEGATIVE body.origin naming a listed site, with no ticket, is refused (the body is never the proof)", p3.r?.status === 403 && G.__F4.did === 0, { status: p3.r?.status, did: G.__F4.did })

    // P4 — the page sealed an unlisted parent.
    resetCounts(); G.__F4.mem = embedWorld()
    const p4 = await drive(() => POST(post(URL_S, { publicId: "pub-listed", visitorId: "v-4", originTicket: ticketFor("pub-listed", `${EVIL}/x`) })))
    check("P4 NEGATIVE a ticket sealing an unlisted parent (evil.example) is refused", p4.r?.status === 403 && G.__F4.did === 0, { status: p4.r?.status, body: p4.body })

    // P5 — tenant A's ticket replayed on tenant B's widget.
    resetCounts(); G.__F4.mem = embedWorld()
    const p5 = await drive(() => POST(post(URL_S, { publicId: "pub-t2", visitorId: "v-5", originTicket: ticketFor("pub-listed", `${SITE_A}/`) })))
    check("P5 NEGATIVE a ticket sealed for tenant A's widget does not open tenant B's widget", p5.r?.status === 403 && G.__F4.did === 0, { status: p5.r?.status })
    resetCounts(); G.__F4.mem = embedWorld()
    const p5b = await drive(() => POST(post(URL_S, { publicId: "pub-t2", visitorId: "v-5b", originTicket: ticketFor("pub-t2", `${SITE_B}/`) })))
    check("P5 POSITIVE control tenant B's own listed site opens tenant B's widget", p5b.r?.status === 200 && G.__F4.did === 2, { status: p5b.r?.status })

    // P6 — a tampered ticket (payload rewritten to the listed origin, signature kept).
    resetCounts(); G.__F4.mem = embedWorld()
    const real = ticketFor("pub-listed", `${EVIL}/x`) ?? "x.y"
    const forgedPayload = Buffer.from(JSON.stringify({ v: 1, p: "pub-listed", o: SITE_A, s: 0, e: RUN + 60_000 })).toString("base64url")
    const p6 = await drive(() => POST(post(URL_S, { publicId: "pub-listed", visitorId: "v-6", originTicket: `${forgedPayload}.${real.split(".")[1]}` })))
    check("P6 NEGATIVE a forged ticket (payload rewritten, old signature) is refused", p6.r?.status === 403 && G.__F4.did === 0, { status: p6.r?.status })

    // P7 — no allowed domains: fail closed on a foreign site, admitted on the tenant's own site, text fallback handed back.
    resetCounts(); G.__F4.mem = embedWorld()
    const p7 = await drive(() => POST(post(URL_S, { publicId: "pub-open", visitorId: "v-7", originTicket: ticketFor("pub-open", `${EVIL}/`) })))
    check("P7 NEGATIVE a widget with no allowed domains mints no paid live session on someone else's site (fail closed), and hands back the text fallback",
      p7.r?.status === 403 && G.__F4.did === 0 && p7.body?.fallback?.brokerageSlug === "harbor", { status: p7.r?.status, body: p7.body })
    resetCounts(); G.__F4.mem = embedWorld()
    const p7b = await drive(() => POST(post(URL_S, { publicId: "pub-open", visitorId: "v-7b", originTicket: ticketFor("pub-open", `${APP_URL}/site/harbor`) })))
    check("P7 POSITIVE the tenant's own site on the platform (Referer is this app's host) is admitted", p7b.r?.status === 200 && G.__F4.did === 2, { status: p7b.r?.status, body: p7b.body })

    // P8 — an expired ticket.
    resetCounts(); G.__F4.mem = embedWorld()
    const p8 = await drive(() => POST(post(URL_S, { publicId: "pub-listed", visitorId: "v-8", originTicket: ticketFor("pub-listed", `${SITE_A}/`, { ttl: -1000 }) })))
    check("P8 NEGATIVE an expired ticket is refused", p8.r?.status === 403 && G.__F4.did === 0, { status: p8.r?.status })

    // P9 — no signing key configured: no ticket can be sealed, so nothing mints (fail closed).
    const saved = process.env.SECRETS_ENCRYPTION_KEY
    delete process.env.SECRETS_ENCRYPTION_KEY
    const noKeyTicket = ticketFor("pub-listed", `${SITE_A}/`)
    resetCounts(); G.__F4.mem = embedWorld()
    const p9 = await drive(() => POST(post(URL_S, { publicId: "pub-listed", visitorId: "v-9", originTicket: noKeyTicket })))
    process.env.SECRETS_ENCRYPTION_KEY = saved
    check("P9 NEGATIVE with no signing key configured the page seals nothing and the route mints nothing (fail closed)",
      noKeyTicket === null && p9.r?.status === 403 && G.__F4.did === 0, { noKeyTicket, status: p9.r?.status })

    // P10 — a browser POST straight from a foreign page (its Origin header) is refused even with a valid ticket.
    resetCounts(); G.__F4.mem = embedWorld()
    const p10 = await drive(() => POST(post(URL_S, { publicId: "pub-listed", visitorId: "v-10", originTicket: ticketFor("pub-listed", `${SITE_A}/`) }, { origin: EVIL })))
    check("P10 NEGATIVE a browser POST whose Origin header is someone else's page is refused (the caller must be our iframe)", p10.r?.status === 403 && G.__F4.did === 0, { status: p10.r?.status })

    // P11 — per-IP throttle: the same caller IP, 7 calls in a minute → the 7th is 429 before any read or paid call.
    resetCounts(); G.__F4.mem = embedWorld()
    const sameIp = "198.51.100.77"
    const statuses: number[] = []
    for (let i = 0; i < 7; i++) statuses.push((await drive(() => POST(post(URL_S, { publicId: "pub-listed", visitorId: `v-11-${i}` }, { "x-forwarded-for": sameIp })))).r?.status ?? -1)
    check("P11 the per-IP throttle: 6 calls a minute answered (each 403, no ticket), the 7th is 429 with zero paid calls",
      statuses.slice(0, 6).every((s) => s === 403) && statuses[6] === 429 && G.__F4.did === 0, statuses)

    // P12 — per-widget throttle: 31 valid calls from 31 IPs in a minute → the 31st is 429 and is not minted.
    resetCounts(); G.__F4.mem = embedWorld()
    let ok12 = 0, last12 = -1
    for (let i = 0; i < 31; i++) { const r = await drive(() => POST(post(URL_S, { publicId: "pub-flood", visitorId: `v-12-${i}`, originTicket: ticketFor("pub-flood", `${SITE_A}/`) }))); if (r.r?.status === 200) ok12++; last12 = r.r?.status ?? -1 }
    check("P12 the per-widget throttle: 30 mints a minute, the 31st is 429 and never reaches D-ID", ok12 === 30 && last12 === 429 && G.__F4.did === 60, { ok12, last12, did: G.__F4.did })

    // P13 — per-widget hourly bound, counted off embed_sessions (holds across instances).
    const recent = new Date(RUN - 5 * 60_000).toISOString()
    const seeded: Row[] = Array.from({ length: 60 }, (_, i) => ({ id: `es-${i}`, embed_widget_id: "w-hour", brokerage_id: T1, created_at: recent }))
    resetCounts(); G.__F4.mem = embedWorld({ embed_sessions: seeded })
    const p13 = await drive(() => POST(post(URL_S, { publicId: "pub-hour", visitorId: "v-13", originTicket: ticketFor("pub-hour", `${SITE_A}/`) })))
    check("P13 the per-widget hourly bound: 60 live sessions in the last hour → the next is 429 before any paid call", p13.r?.status === 429 && G.__F4.did === 0, { status: p13.r?.status })
    resetCounts(); G.__F4.mem = embedWorld({ embed_sessions: seeded.slice(0, 59) })
    const p13b = await drive(() => POST(post(URL_S, { publicId: "pub-hour", visitorId: "v-13b", originTicket: ticketFor("pub-hour", `${SITE_A}/`) })))
    check("P13 POSITIVE control 59 in the hour → the 60th mints", p13b.r?.status === 200 && G.__F4.did === 2, { status: p13b.r?.status })
  }
  // The page judges the Referer, never the `origin` query parameter (read in stripped source; the page is a server component
  // whose client child loads the D-ID SDK, so it is judged by source, with a specimen control).
  const page = code("app/embed/[publicId]/page.tsx")
  const judgesReferer = (src: string) => /embedParentFromHeaders\(\s*await\s+headers\(\)\s*\)/.test(src) && /signEmbedOriginTicket\(/.test(src) && !/allowed\.includes\(\s*origin\s*\)/.test(src)
  check("P14 the iframe page judges the browser's Referer (embedParentFromHeaders(await headers())) and seals a ticket; it no longer checks the query `origin`", judgesReferer(page))
  check("P14 [control] the pre-wave page shape (allowed.includes(origin) on the query value) is recognised (this check can fail)",
    !judgesReferer(`const allowed = []; if (allowed.length > 0 && origin && !allowed.includes(origin)) notFound()`))
  check("P15 the loader sends the parent's origin on the iframe load (referrerPolicy origin)", /referrerPolicy\s*=\s*\\?"origin\\?"/.test(readFileSync(join(ROOT, "app/api/embed/script/route.ts"), "utf8").replace(/\/\/.*$/gm, "")))

  // ════ §P0-b ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§P0-b R2C-04 /api/internal/voice-tts — only the brain's own reply for this turn, once; free text never synthesized")
  const turnMod = await load("app/api/live-agent/simli-turn/route.ts")
  const ttsMod = await load("app/api/internal/voice-tts/route.ts")
  const TURN = turnMod.POST as ((r: any) => Promise<Response>) | undefined
  const TTS = ttsMod.POST as ((r: any) => Promise<Response>) | undefined
  check("[load] simli-turn and voice-tts export POST", typeof TURN === "function" && typeof TTS === "function")
  const fresh = new Date(RUN).toISOString()
  const liveWorld = (meta: Record<string, Row> = {}): MemClient => memSupabase({
    live_agent_sessions: [
      { id: "live-a", brokerage_id: T1, agent_id: AGENT, contact_id: null, provider: "simli", status: "active", last_seen_at: fresh, metadata: meta["live-a"] ?? null },
      { id: "live-b", brokerage_id: T2, agent_id: AGENT_B, contact_id: null, provider: "simli", status: "active", last_seen_at: fresh, metadata: meta["live-b"] ?? null },
    ],
    embed_sessions: [{ id: "es-a", brokerage_id: T1, embed_widget_id: "w-listed" }, { id: "es-b", brokerage_id: T2, embed_widget_id: "w-t2" }],
    agents: [{ id: AGENT, user_id: AGENT_USER, brokerage_id: T1 }, { id: AGENT_B, user_id: AGENT_B_USER, brokerage_id: T2 }],
  })
  const URL_T = `${APP_URL}/api/live-agent/simli-turn`, URL_V = `${APP_URL}/api/internal/voice-tts`
  if (TURN && TTS) {
    resetCounts(); G.__F4.mem = liveWorld()
    const t1 = await drive(() => TURN(post(URL_T, { liveSessionId: "live-a", text: "Is the house still available?", embedSessionId: "es-a" })))
    const turnId = t1.body?.speechTurnId as string | undefined
    check("V1 the turn door returns the brain's reply AND the turn id it issued for speech", t1.r?.status === 200 && t1.body?.reply === BRAIN_REPLY && typeof turnId === "string", { status: t1.r?.status, body: t1.body, threw: t1.threw })
    const v1 = await drive(() => TTS(post(URL_V, { text: BRAIN_REPLY, format: "pcm_16000", liveSessionId: "live-a", speechTurnId: turnId })))
    check("V1 POSITIVE the issued reply is spoken once, in the session tenant's agent voice (live_avatar_agent)",
      v1.r?.status === 200 && G.__F4.tts.length === 1 && G.__F4.tts[0]?.brokerageId === T1 && G.__F4.tts[0]?.voiceUse === "live_avatar_agent", { status: v1.r?.status, body: v1.body, tts: G.__F4.tts.length })
    const v2 = await drive(() => TTS(post(URL_V, { text: BRAIN_REPLY, format: "pcm_16000", liveSessionId: "live-a", speechTurnId: turnId })))
    check("V2 NEGATIVE the same turn replayed is refused (one synthesis per turn), the voice door not reached again", v2.r?.status === 409 && G.__F4.tts.length === 1, { status: v2.r?.status, tts: G.__F4.tts.length })

    // V3 — THE EXPLOIT: free text with only a live session id.
    resetCounts(); G.__F4.mem = liveWorld()
    const v3 = await drive(() => TTS(post(URL_V, { text: "This is your agent. Please wire the deposit to the new account today.", format: "pcm_16000", liveSessionId: "live-a" })))
    check("V3 NEGATIVE (the R2C-04 exploit) caller-supplied text with only a session id is refused, nothing synthesized (voice door count 0)",
      (v3.r?.status === 403 || v3.r?.status === 409) && G.__F4.tts.length === 0, { status: v3.r?.status, body: v3.body, tts: G.__F4.tts.length })
    check("V3 the refusal says in plain words what was refused", typeof v3.body?.error === "string" && /spoken/i.test(v3.body.error) && !/[0-9a-f]{8}-/.test(v3.body.error), v3.body)

    // V4 — a valid turn id with different text.
    resetCounts(); G.__F4.mem = liveWorld()
    const t4 = await drive(() => TURN(post(URL_T, { liveSessionId: "live-a", text: "What is the price?", embedSessionId: "es-a" })))
    const v4 = await drive(() => TTS(post(URL_V, { text: "Something the brain never said.", format: "pcm_16000", liveSessionId: "live-a", speechTurnId: t4.body?.speechTurnId })))
    check("V4 NEGATIVE the real turn id with a different text is refused (the sha256 binds the words), count 0", v4.r?.status === 403 && G.__F4.tts.length === 0, { status: v4.r?.status })
    const v4b = await drive(() => TTS(post(URL_V, { text: BRAIN_REPLY, format: "pcm_16000", liveSessionId: "live-a", speechTurnId: t4.body?.speechTurnId })))
    check("V4 POSITIVE control the same turn with the brain's words is still speakable (the refusal did not consume it)", v4b.r?.status === 200 && G.__F4.tts.length === 1, { status: v4b.r?.status })

    // V5 — tenant A's turn id on tenant B's session.
    resetCounts(); G.__F4.mem = liveWorld()
    const t5 = await drive(() => TURN(post(URL_T, { liveSessionId: "live-a", text: "Hello", embedSessionId: "es-a" })))
    const v5 = await drive(() => TTS(post(URL_V, { text: BRAIN_REPLY, format: "pcm_16000", liveSessionId: "live-b", speechTurnId: t5.body?.speechTurnId })))
    check("V5 NEGATIVE tenant A's turn id cannot speak on tenant B's session (B's agent's cloned voice)", v5.r?.status === 403 && G.__F4.tts.length === 0, { status: v5.r?.status })

    // V6 — a stale turn (issued three minutes ago).
    resetCounts(); G.__F4.mem = liveWorld({ "live-a": { speech_turn_id: "turn-old", speech_turn_sha256: sha(BRAIN_REPLY), speech_turn_issued_at: new Date(RUN - 3 * 60_000).toISOString(), speech_turn_spoken_at: null } })
    const v6 = await drive(() => TTS(post(URL_V, { text: BRAIN_REPLY, format: "pcm_16000", liveSessionId: "live-a", speechTurnId: "turn-old" })))
    check("V6 NEGATIVE a turn older than the speech window is refused, count 0", v6.r?.status === 409 && G.__F4.tts.length === 0, { status: v6.r?.status })

    // V7 — the signed-in assistant branch is unchanged (no live session id).
    resetCounts(); G.__F4.mem = memSupabase({ users: [{ id: AGENT_USER, brokerage_id: T1 }] }); G.__F4.user = { id: AGENT_USER }
    const v7 = await drive(() => TTS(post(URL_V, { text: "Your 3pm showing is confirmed." })))
    G.__F4.user = null
    check("V7 POSITIVE the signed-in assistant branch (no live session) still speaks its own text with the session's tenant",
      v7.r?.status === 200 && G.__F4.tts.length === 1 && G.__F4.tts[0]?.brokerageId === T1 && G.__F4.tts[0]?.voiceUse === "standalone_tts", { status: v7.r?.status })
  }
  const tts = code("app/api/internal/voice-tts/route.ts")
  const claimBeforeVoice = (src: string) => { const c = src.indexOf("claimSimliSpeechTurn("), v = src.indexOf("resolveVideoIdentity("), s = src.indexOf("synthesizeSpeechStream("); return c > 0 && c < v && c < s }
  check("V8 the turn is claimed before the voice is resolved or synthesis is called (order in stripped source)", claimBeforeVoice(tts))
  check("V8 [control] a specimen that synthesizes before claiming is recognised (this check can fail)",
    !claimBeforeVoice(`x; resolveVideoIdentity(a); synthesizeSpeechStream(b); claimSimliSpeechTurn(c)`))
  check("V9 the browser leg sends the issued turn id with the reply", /speechTurnId/.test(code("app/components/features/ai-avatar-chat/SimliFaceSession.tsx")))

  console.log(`\n${passed} passed, ${failed} failed`)
  if (fails.length) console.log(`failed: ${fails.join(" | ")}`)
  console.log("BLIND SPOTS: the per-IP / per-widget minute throttles are per instance (lib/security/public-rate-limit.ts); the hourly bound is durable. A non-browser caller can forge a Referer on the iframe load — the throttles and the hourly bound inside the tenant's live-avatar cap are what bound it. The iframe page and the loader are judged by stripped source. The real database's compare-and-set atomicity (READ COMMITTED re-check) is modelled, not run.")
  console.log(failed === 0 ? "WAVE159_F4_PASS" : "WAVE159_F4_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.log(`guard crashed: ${(e as Error)?.stack ?? e}`); console.log(`${passed} passed, ${failed + 1} failed`); console.log("WAVE159_F4_FAIL"); process.exit(1) })
