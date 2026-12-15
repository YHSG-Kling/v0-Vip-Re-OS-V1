#!/usr/bin/env tsx
/**
 * scripts/wave159-v-guard.ts — WAVE 159, LANE 159V: THE REAL VIDEO PIPELINE (gate G159-08; G159-21 for media).
 *
 * Owner canaries 29, 36, 37, 38, 39, 40, 41, 42 — each with a POSITIVE and a DENIED case — plus the G159-08 negatives
 * and the G159-21 media cases. Every case drives a REAL product entrypoint:
 *   · the render door                 app/api/internal/remotion/render-composition/route.ts POST (cron auth, claim,
 *                                     registry, tier, content contract, THE VOICE AT THE DOOR)
 *   · the rendition reader            lib/video/playable-video.ts readVideoRendition (a real ranged probe of bytes
 *                                     built here as genuine ISO BMFF containers, served through a Range-honouring fetch)
 *   · THE ONE CALL for another lane   lib/video/playable-video.ts videoForChannels (the reader + per-channel packaging:
 *                                     e-mail / text / social / portal / QR, or the reason and the delivery-safe line)
 *   · the player grant + access rule  lib/storage/signed-doc-url.ts mint/openVideoPlayerGrant (REAL AES-GCM sealing via
 *                                     lib/security/secret-crypto.ts) + decideVideoPlayerAccess
 *   · the full presentation           lib/video/full-presentation-composition.ts planFullPresentation and the door
 *                                     lib/video/playable-video.ts queueFullPresentation (owner-held → queued → replay)
 *   · the speech route                lib/did/speech-route.ts chooseSpeechRoute / decideCloneEligibility (pure, real)
 *   · lease recovery                  lib/remotion/registry.ts recoverStalledRenders
 * on scripts/in-memory-supabase.ts. No network: the global fetch serves only the fixture files below and refuses the
 * rest; D-ID and ElevenLabs are never reached (SIMULATED where a provider would answer).
 *
 * RED AT BASE: W159V_ROOT=<base checkout> runs the same cases against the base tree.
 * Run:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-v-guard.ts
 *       (NOT under --conditions=react-server: the render door imports @remotion/bundler → remotion, which needs
 *       React.createContext, absent from React's server build — the door would not load and C29 would read red.)
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { memSupabase, type MemClient } from "./in-memory-supabase"
import { stripComments } from "./strip-comments"
import { bodyClaimsApplied, schemaCaches, stagedCacheProblems, stagedState, twoStateControl } from "./packet-register"

const ROOT = process.env.W159V_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)?.slice(0, 400)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const code = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? stripComments(readFileSync(p, "utf8")) : "" }

// ═══ seams (installed BEFORE any product module loads) ═══════════════════════════════════════════════════════════════
const G = globalThis as any
G.__V = { mem: null as MemClient | null, gate: [] as any[], gateVerdict: null as any, files: {} as Record<string, { status: number; type: string; bytes: Buffer }>, queued: [] as any[] }
const OVERRIDE: Record<string, string> = {
  "lib/supabase/service.ts": "export function createServiceClient(){ return globalThis.__V.mem }",
  "lib/platform/site-url.ts": "export function siteUrl(){ return 'https://app.example.test' }",
  // The ONE clone gate is recorded and scripted: the door's job is to ASK it (use, tenant, speaker) and obey; the gate's own
  // rule is proved below on the REAL decideCloneEligibility / chooseSpeechRoute (and by 158G's guard).
  "lib/did/speech-route.ts": "export async function gateClonedVoice(svc, a){ globalThis.__V.gate.push(a); const v = globalThis.__V.gateVerdict; if (v === 'throw') throw new Error('SIMULATED: consent store unreachable'); return v ?? { allowed: true, voiceId: a.voiceId, kind: 'clone' } }",
}
const REPLACE: Record<string, string> = {
  // Past the voice gate the door goes to the cache probe — the positive control stops it there, so "rendered" is never claimed here.
  "lib/remotion/render-cache.ts": "export function predictFinishInputs(){ throw new Error('SIMULATED: reached the renderer') }; export async function probeRenderCache(){ return null }; export async function serveFromCache(){ return null }; export async function stampRenderKeys(){ return null }",
  "lib/remotion/render-escalation.ts": "export async function escalateRenderFailure(){ return null }",
  "lib/errors/collect-error.ts": "export async function collectError(){ return null }; export function collectErrorSync(){ return null }",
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
// Fixture files, served with HTTP Range semantics (206 + Content-Range) exactly as storage serves them.
G.fetch = async (url: string, init?: any) => {
  const u = String(url).split("#")[0]
  const f = G.__V.files[u]
  if (!f) throw new Error(`SIMULATED: no network in this proof (${u})`)
  if (f.status !== 200) return new Response("missing", { status: f.status })
  const range = init?.headers?.Range ?? init?.headers?.range
  const m = range ? /bytes=(\d+)-(\d+)/.exec(range) : null
  if (!m) return new Response(f.bytes, { status: 200, headers: { "content-type": f.type, "content-length": String(f.bytes.length) } })
  const s = Number(m[1]), e = Math.min(Number(m[2]), f.bytes.length - 1)
  return new Response(f.bytes.subarray(s, e + 1), { status: 206, headers: { "content-type": f.type, "content-range": `bytes ${s}-${e}/${f.bytes.length}` } })
}
process.env.SECRETS_ENCRYPTION_KEY = "SIMULATED-wave159v-sealing-key"
process.env.CRON_SECRET = "SIMULATED-cron"

const load = async (p: string): Promise<any> => { try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`  (load ${p} failed: ${(e as Error).message.slice(0, 200)})`); return {} } }
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  const w = console.warn, e = console.error, l = console.log, i = console.info
  console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l; console.info = i }
}
async function drive(fn: () => Promise<any>): Promise<{ r: any; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}

// ═══ genuine ISO BMFF containers, built byte by byte ═════════════════════════════════════════════════════════════════
const box = (type: string, ...payload: Buffer[]) => { const body = Buffer.concat(payload); const h = Buffer.alloc(8); h.writeUInt32BE(8 + body.length, 0); h.write(type, 4, "latin1"); return Buffer.concat([h, body]) }
const fullbox = (type: string, ...payload: Buffer[]) => box(type, Buffer.from([0, 0, 0, 0]), ...payload)
function mvhd(durationMs: number) { const b = Buffer.alloc(96); b.writeUInt32BE(1000, 8); b.writeUInt32BE(durationMs, 12); return fullbox("mvhd", b) }
function tkhd(w: number, h: number) { const b = Buffer.alloc(80); b.writeUInt32BE(1, 8); b.writeUInt32BE(w * 65536, 72); b.writeUInt32BE(h * 65536, 76); return fullbox("tkhd", b) }
function trak(handler: "vide" | "soun", w = 0, h = 0) { const hd = Buffer.alloc(20); hd.write(handler, 4, "latin1"); return box("trak", tkhd(w, h), box("mdia", fullbox("hdlr", hd))) }
function mp4(o: { durationMs?: number; video?: [number, number] | null; audio?: boolean; mdatBytes?: number; moovFirst?: boolean } = {}) {
  const ftyp = box("ftyp", Buffer.from("isom\0\0\0\x01isomavc1", "latin1"))
  const traks = [o.video === null ? null : trak("vide", ...(o.video ?? [1920, 1080])), o.audio === false ? null : trak("soun")].filter(Boolean) as Buffer[]
  const moov = box("moov", mvhd(o.durationMs ?? 30000), ...traks)
  const mdat = box("mdat", Buffer.alloc(o.mdatBytes ?? 200_000, 7))
  return o.moovFirst === false ? Buffer.concat([ftyp, mdat, moov]) : Buffer.concat([ftyp, moov, mdat])
}
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
const serve = (url: string, bytes: Buffer, type = "video/mp4", status = 200) => { G.__V.files[url] = { status, type, bytes } }

// ═══ fixtures ════════════════════════════════════════════════════════════════════════════════════════════════════════
const BRK = "b1590000-0000-4000-8000-000000000001", BRK2 = "b1590000-0000-4000-8000-000000000002"
const AGENT_U = "a1590000-0000-4000-8000-0000000000a1", AGENT_REC = "a1590000-0000-4000-8000-0000000000b1", OTHER_U = "a1590000-0000-4000-8000-0000000000a2"
const CONTACT = "c1590000-0000-4000-8000-000000000001"
const STORE = "https://storage.example.test"
const signed = (bucket: string, path: string) => `${STORE}/sign/${bucket}/${path}?token=SIMULATED`
function world(seed: Record<string, any[]>): MemClient {
  const mem = memSupabase(seed) as any
  mem.storage = { from: (bucket: string) => ({ createSignedUrl: async (path: string) => ({ data: { signedUrl: signed(bucket, path) }, error: null }) }) }
  G.__V.mem = mem
  return mem
}
const T = (mins: number) => new Date(Date.now() + mins * 60_000).toISOString()
function personalProject(id: string, extra: Record<string, unknown> = {}) {
  return { id, brokerage_id: BRK, agent_id: AGENT_REC, contact_id: CONTACT, title: "A quick hello from your agent", status: "completed", video_url: `docref://personal-videos/${id}.mp4`, thumbnail_url: `docref://personal-videos/${id}.jpg`, compliance_status: "passed", provider_metadata: {}, completed_at: T(-30), script_content: "Hi Sam, thanks for meeting me yesterday. Here is what I learned about your home.", captions_enabled: true, is_published: false, public_slug: null, ...extra }
}
function sectionRender(id: string, extra: Record<string, unknown> = {}) {
  return { id, brokerage_id: BRK, agent_user_id: AGENT_U, composition_id: "ListingSectionReel", render_status: "succeeded", output_url: `${STORE}/public/video-assets/${id}.mp4`, thumbnail_url: `${STORE}/public/video-assets/${id}.png`, is_published: false, public_slug: null, used_voiceover: true, used_did_avatar: true, completed_at: T(-10), created_at: T(-20), input_props: { title: "Price with evidence", narrationScript: "Six recorded nearby sales put your range between four hundred ten and four hundred forty five thousand.", captionsCues: [{ text: "Six", start: 0, end: 0.3 }], agentName: "Fixture Agent", brand: { primaryColor: "#22313F", accentColor: "#3A7CA5", brokerageName: "Neutral Fixture Realty" } }, ...extra }
}

async function main() {
  const PV = await load("lib/video/playable-video.ts")
  const PO = await load("lib/video/playable-output.ts")
  const SD = await load("lib/storage/signed-doc-url.ts")
  const FP = await load("lib/video/full-presentation-composition.ts")
  const SR = await load("lib/did/speech-route.ts")
  const RV = await load("lib/video/reel-voiceover.ts")
  const MV = await load("lib/video/media-variant-contract.ts")
  const SC = await load("lib/security/secret-crypto.ts")
  const sealer = SC.encryptSecret ? { seal: SC.encryptSecret, open: SC.decryptSecret, isSealed: SC.isEncrypted } : null

  // ═══ THE PROBE ITSELF — positive control for every "not playable" below ═════════════════════════════════════════════
  section("PROBE — the ranged probe reads tracks, size and duration from real container bytes (positive controls)")
  {
    const good = mp4({ durationMs: 31500, video: [1080, 1920], audio: true })
    const whole = PO.probePlayableOutput?.(good, "video/mp4")
    check("PROBE-1 · whole-buffer probe: ok, 31.5 s, one picture + one sound track, 1080×1920", !!whole?.ok && whole.durationSeconds === 31.5 && whole.tracks?.videoTracks === 1 && whole.tracks?.audioTracks === 1 && whole.tracks?.width === 1080 && whole.tracks?.height === 1920, whole?.tracks)
    let reads = 0
    const ranged = PO.probeMp4ByRanges ? await PO.probeMp4ByRanges(good.length, good.subarray(0, 64), async (s: number, e: number) => { reads++; return good.subarray(s, e + 1) }) : null
    check("PROBE-2 · ranged probe from a 64-byte head: the same verdict, by range reads (no whole download)", !!ranged?.ok && ranged.durationSeconds === 31.5 && ranged.tracks?.width === 1080 && reads > 0 && reads < 10, { ok: ranged?.ok, reads })
    const tail = mp4({ moovFirst: false })
    const rTail = PO.probeMp4ByRanges ? await PO.probeMp4ByRanges(tail.length, tail.subarray(0, 64), async (s: number, e: number) => tail.subarray(s, e + 1)) : null
    check("PROBE-3 · a moov-at-the-end file is walked past its 200 kB mdat and still judged playable", !!rTail?.ok, rTail?.reasons)
    const cut = good.subarray(0, good.length - 5000)
    const rCut = PO.probeMp4ByRanges ? await PO.probeMp4ByRanges(cut.length, cut.subarray(0, 64), async (s: number, e: number) => cut.subarray(s, e + 1)) : null
    check("PROBE-4 · DENIED: a truncated upload is refused with the reason", rCut?.ok === false && /truncated/.test(String(rCut?.reasons)), rCut?.reasons)
  }

  // ═══ CANARY 36 — a personal D-ID video renders PLAYABLE ════════════════════════════════════════════════════════════
  section("C36 — a personal D-ID video is playable only after a real probe of the STORED file")
  {
    const P1 = "p1590000-0000-4000-8000-000000000001"
    world({ ai_video_projects: [personalProject(P1)], agents: [{ id: AGENT_REC, user_id: AGENT_U, brokerage_id: BRK }] })
    serve(signed("personal-videos", `${P1}.mp4`), mp4({ durationMs: 42000, video: [1280, 720], audio: true }))
    serve(signed("personal-videos", `${P1}.jpg`), png, "image/jpeg")
    const { r, threw } = await drive(() => PV.readVideoRendition({ videoProjectId: P1 }, { recipientContactId: CONTACT }))
    check("C36-POS · readVideoRendition: playable, video/mp4, 42 s, 1280×720 with sound, private to the contact", r?.playable === true && r.mime === "video/mp4" && r.durationSeconds === 42 && r.width === 1280 && r.hasAudio === true && r.privacy === "private_contact", threw ?? { playable: r?.playable, reason: r?.reason, mime: r?.mime, d: r?.durationSeconds, privacy: r?.privacy })
    check("C36-POS · the player link is the sealed /v/watch page with an expiry; the thumbnail is the contact's share door; the transcript is the script", /^https:\/\/app\.example\.test\/v\/watch\?g=/.test(r?.playerUrl ?? "") && !!r?.expiresAt && /\/api\/documents\/open\?ref=.*&g=/.test(r?.thumbnailUrl ?? "") && /thanks for meeting me/.test(r?.transcript ?? ""), { player: r?.playerUrl?.slice(0, 40), thumb: r?.thumbnailUrl?.slice(0, 60) })

    const P2 = "p1590000-0000-4000-8000-000000000002", P3 = "p1590000-0000-4000-8000-000000000003", P4 = "p1590000-0000-4000-8000-000000000004", P5 = "p1590000-0000-4000-8000-000000000005"
    world({ ai_video_projects: [personalProject(P2), personalProject(P3), personalProject(P4, { status: "failed" }), personalProject(P5, { status: "generating", video_url: null })], agents: [{ id: AGENT_REC, user_id: AGENT_U, brokerage_id: BRK }] })
    serve(signed("personal-videos", `${P2}.mp4`), Buffer.alloc(0), "video/mp4", 404)
    serve(signed("personal-videos", `${P3}.mp4`), mp4({ audio: false }))
    serve(signed("personal-videos", `${P4}.mp4`), mp4())
    const d2 = await drive(() => PV.readVideoRendition({ videoProjectId: P2 }))
    check("C36-NEG · DENIED: status 'completed' but no file at the address (HTTP 404) → never playable", d2.r?.playable === false && /404/.test(d2.r?.reason ?? ""), d2.threw ?? d2.r)
    const d3 = await drive(() => PV.readVideoRendition({ videoProjectId: P3 }))
    check("C36-NEG · DENIED: a narrated D-ID video whose stored file has no sound track → never playable", d3.r?.playable === false && /no sound track/.test(d3.r?.reason ?? ""), d3.threw ?? d3.r)
    const d4 = await drive(() => PV.readVideoRendition({ videoProjectId: P4 }))
    check("G159-08 · DENIED: a provider-reported FAILED render with a URL on the row is not playable", d4.r?.playable === false, d4.threw ?? d4.r)
    const d5 = await drive(() => PV.readVideoRendition({ videoProjectId: P5 }))
    check("C36-NEG · DENIED: a job still in flight is 'in progress', never playable", d5.r?.playable === false && d5.r?.state === "in_progress", d5.threw ?? d5.r)
    const d6 = await drive(() => PV.readVideoRendition({ videoProjectId: P2 }, { recipientContactId: "c1590000-0000-4000-8000-0000000000ff" }))
    check("C36-NEG · DENIED: a personal video asked for on behalf of a different contact is refused", d6.r?.playable === false && /different person/.test(d6.r?.reason ?? ""), d6.r)
  }

  // ═══ G159-08 — the player link: expiry enforced WITHOUT breaking authorized review ═════════════════════════════════════
  section("G159-08 — the player grant: real sealing; expiry closes it for a recipient, not for the tenant's reviewer")
  {
    const now = new Date()
    const minted = sealer && SD.mintVideoPlayerGrant ? SD.mintVideoPlayerGrant(sealer, { source: "ai_video_project", rowId: "row-1", brokerageId: BRK, contactId: CONTACT, ttlSeconds: 3600, now }) : null
    const open = (g: string, at: Date) => SD.openVideoPlayerGrant?.(sealer, g, at) ?? { state: "missing" }
    const later = new Date(now.getTime() + 2 * 3600_000)
    const row = { brokerageId: BRK, contactId: CONTACT, agentUserId: AGENT_U }
    const valid = minted?.ok ? open(minted.grant, now) : { state: "invalid" }
    const expired = minted?.ok ? open(minted.grant, later) : { state: "invalid" }
    const decide = (grant: any, viewer: any) => PV.decideVideoPlayerAccess?.({ grant, row, viewer })
    check("PLAYER-POS · a valid grant opens the page for the person holding the link", decide(valid, null)?.allow === true && valid.state === "valid", valid)
    check("PLAYER-NEG · DENIED: the same grant after its expiry — the recipient is told the link expired", expired.state === "expired" && decide(expired, null)?.allow === false && /expired/.test(decide(expired, null)?.message ?? ""), expired)
    check("PLAYER-POS · …but the video's own agent, signed in to that tenant, still reviews it (as reviewer)", decide(expired, { userId: AGENT_U, brokerageId: BRK, overseesAgent: false })?.as === "reviewer")
    check("PLAYER-POS · …and so does a seat the reach rule admits over the video's agent, in that tenant", decide(expired, { userId: OTHER_U, brokerageId: BRK, overseesAgent: true })?.allow === true)
    check("PLAYER-NEG · DENIED: a seat of that tenant the reach rule does NOT admit over the agent (another team's lead, another office's broker) gets nothing from an expired link", decide(expired, { userId: OTHER_U, brokerageId: BRK, overseesAgent: false })?.allow === false)
    check("PLAYER-NEG · DENIED: an admin of ANOTHER tenant gets nothing from an expired link", decide(expired, { userId: OTHER_U, brokerageId: BRK2, overseesAgent: true })?.allow === false)
    // WHO counts as overseeing the agent (the PR review's finding on 61359bc92, 2026-12-08): the reach rule, asked about THIS
    // video's agent from the SESSION seat — never the user-type roster. The rule's own team / office / owner answers are driven
    // in test:wave159-a0; here: the player asks it, with the right owner and seat, and fails closed on everything it cannot use.
    {
      const asked: any[] = []
      const rule = (answer: { ok: boolean } | "throw") => async (_s: unknown, v: any, owner: string | null, what: string) => { asked.push({ v, owner, what }); if (answer === "throw") throw new Error("reach read failed"); return answer }
      const lead = { userId: OTHER_U, brokerageId: BRK, userType: "team_lead" }
      const vrow = { brokerageId: BRK, agentUserId: AGENT_U }
      const admitted = await PV.playerViewerOversees?.({} as never, lead, vrow, rule({ ok: true }))
      const call = asked[0] ?? {}
      check("PLAYER-REACH · POSITIVE the player asks the ONE reach rule about THIS video's agent (its users.id), with the viewer's session seat, and a yes admits",
        admitted === true && call.owner === AGENT_U && call.v?.userId === OTHER_U && call.v?.brokerageId === BRK && call.v?.userType === "team_lead" && call.what === "video", call)
      check("PLAYER-REACH · NEGATIVE (red at the previous code: any seat on the admin roster was a reviewer) a refusal from the rule — another team's lead, another office's broker — is not a reviewer",
        (await PV.playerViewerOversees?.({} as never, lead, vrow, rule({ ok: false }))) === false)
      const before = asked.length
      check("PLAYER-REACH · NEGATIVE a seat of ANOTHER tenant is refused before the rule is asked; so is a seat with no tenant",
        (await PV.playerViewerOversees?.({} as never, { ...lead, brokerageId: BRK2 }, vrow, rule({ ok: true }))) === false && (await PV.playerViewerOversees?.({} as never, { ...lead, brokerageId: null }, vrow, rule({ ok: true }))) === false && asked.length === before)
      check("PLAYER-REACH · FAIL CLOSED a reach that cannot be read (the rule throws) is not a reviewer",
        (await PV.playerViewerOversees?.({} as never, lead, vrow, rule("throw"))) === false)
      const pageCode = code("app/v/[slug]/page.tsx")
      check("PLAYER-REACH · the /v/watch viewer is judged by playerViewerOversees over the rendition's agent, and the page no longer admits by TENANT_ADMIN_USER_TYPES",
        /playerViewerOversees\(/.test(pageCode) && !/TENANT_ADMIN_USER_TYPES/.test(pageCode) && /playerViewer\(playable \?/.test(pageCode))
    }
    const forged = sealer ? sealer.seal(JSON.stringify({ k: "doc-share-v1", r: "docref://personal-videos/x.mp4", p: "personal_video", b: BRK, i: "row-1", c: CONTACT, e: 9e9 })) : ""
    check("PLAYER-NEG · DENIED: a DOCUMENT share grant is not a player grant; plain JSON is not sealed", open(forged, now)?.state === "invalid" && open(JSON.stringify({ k: "video-player-v1", s: "p", i: "row-1", b: BRK, c: null, e: 9e9 }), now)?.state === "invalid")
    check("PLAYER-NEG · DENIED: a valid grant whose row is now in another tenant (or gone) opens nothing", decide(valid, null)?.allow === true && PV.decideVideoPlayerAccess?.({ grant: valid, row: { ...row, brokerageId: BRK2 }, viewer: null })?.allow === false && PV.decideVideoPlayerAccess?.({ grant: valid, row: null, viewer: null })?.allow === false)
    const page = code("app/v/[slug]/page.tsx")
    check("PLAYER · the /v/watch branch verifies the grant, re-reads the rendition and is never indexed", /openVideoPlayerGrant\(/.test(page) && /readVideoRendition\(/.test(page) && /decideVideoPlayerAccess\(/.test(page) && /index:\s*false,\s*follow:\s*false/.test(page))
  }

  // ═══ CANARIES 40-42 drive THE ONE CALL another lane makes — videoForChannels — on real rows and probed fixture files ══
  // Section renders in the PUBLIC bucket (as live: m1355 notes, LIVE READ 18:36Z) and one contact-addressed personal video.
  const RE = "r1590000-0000-4000-8000-0000000000e1", RVt = "r1590000-0000-4000-8000-0000000000e2", RT = "r1590000-0000-4000-8000-0000000000e3"
  const RX = "r1590000-0000-4000-8000-0000000000e4", RQ = "r1590000-0000-4000-8000-0000000000e5", PP = "p1590000-0000-4000-8000-0000000000e6"
  const PR = "p1590000-0000-4000-8000-0000000000e7"
  const channelsWorld = () => {
    world({
      remotion_composition_renders: [sectionRender(RE), sectionRender(RVt), sectionRender(RT), sectionRender(RX, { input_props: { title: "Price with evidence" } }),
        sectionRender(RQ, { render_status: "rendering", output_url: null, completed_at: null })],
      ai_video_projects: [personalProject(PP), personalProject(PR, { compliance_status: "pending_review" })],
      agents: [{ id: AGENT_REC, user_id: AGENT_U, brokerage_id: BRK }],
    })
    for (const id of [RE, RT, RX]) serve(`${STORE}/public/video-assets/${id}.mp4`, mp4({ durationMs: 31000, video: [1920, 1080], audio: true }))
    serve(`${STORE}/public/video-assets/${RVt}.mp4`, mp4({ durationMs: 31000, video: [1080, 1920], audio: true }))
    for (const id of [RE, RVt, RX]) serve(`${STORE}/public/video-assets/${id}.png`, Buffer.concat([png, Buffer.alloc(80_000 - png.length)]), "image/png")
    serve(`${STORE}/public/video-assets/${RT}.png`, Buffer.alloc(0), "image/png", 404)
    for (const id of [PP, PR]) { serve(signed("personal-videos", `${id}.mp4`), mp4({ durationMs: 42000, video: [1080, 1920], audio: true })); serve(signed("personal-videos", `${id}.jpg`), png, "image/jpeg") }
  }
  const ask = (ref: any, reqs: any[], o: any = {}) => drive(() => PV.videoForChannels(ref, reqs, o))

  section("C40 — every playable e-mail clip carries a thumbnail, a link and a transcript (videoForChannels)")
  {
    channelsWorld()
    const e = await ask({ renderId: RE }, [{ channel: "email" }])
    const ep = e.r?.packages?.[0]
    check("C40-POS · the e-mail clip is a clickable thumbnail FILE to the sealed player page, the link in words, and the transcript", ep?.deliver === true && new RegExp(`<a href="https://app\\.example\\.test/v/watch\\?g=[^"]+"><img src="${STORE.replace(/\./g, "\\.")}/public/video-assets/${RE}\\.png" alt="Play the video: Price with evidence \\(0:31\\)"`).test(ep.html) && /Watch the video \(0:31\)/.test(ep.html) && /Transcript:<\/strong> Six recorded nearby sales/.test(ep.html), e.threw ?? ep)
    const noThumb = (await ask({ renderId: RT }, [{ channel: "email" }])).r?.packages?.[0]
    check("C40-NEG · DENIED: the thumbnail column names a file that does not answer → no clip; the delivery-safe line goes instead", noThumb?.deliver === false && /thumbnail/.test(noThumb.reason) && /Watch it here: https:\/\/app\.example\.test\/v\/watch\?g=/.test(noThumb.fallbackText ?? ""), noThumb)
    const noText = (await ask({ renderId: RX }, [{ channel: "email" }])).r?.packages?.[0]
    check("C40-NEG · DENIED: no transcript → not sent as an accessible clip", noText?.deliver === false && /transcript/.test(noText.reason), noText)
    const review = (await ask({ videoProjectId: PR }, [{ channel: "email" }], { recipientContactId: CONTACT })).r?.packages?.[0]
    check("C40-NEG · DENIED: a personal video whose script is still awaiting review travels as the plain link, never as the clip", review?.deliver === false && /awaiting review/.test(review.reason) && /Watch it here/.test(review.fallbackText ?? ""), review)
    const notReady = await ask({ renderId: RQ }, [{ channel: "email" }, { channel: "sms", carrier: null }, { channel: "social", platform: "tiktok", account: null }])
    check("C40-NEG · NOT READY: a render still being made → rendition in_progress and EVERY package refused with no link to a file that does not exist", notReady.r?.rendition?.playable === false && notReady.r?.rendition?.state === "in_progress" && notReady.r?.packages?.length === 3 && notReady.r.packages.every((p: any) => p.deliver === false && p.fallbackText === null && /still being made/.test(p.reason)), notReady.threw ?? notReady.r)
    const orch = code("lib/orchestrator/internal.ts")
    check("C40 · the per-contact draft rail asks the ONE call for e-mail and text — the raw stored address is no longer pasted", /videoForChannels\(/.test(orch) && /\{ channel: "email" \}, \{ channel: "sms", carrier: null \}/.test(orch) && !/watch it here: \$\{video_url\}/.test(orch))
  }

  // ═══ CANARY 41 — SMS: the link always; the thumbnail only when the carrier takes it ═════════════════════════════════════
  section("C41 — SMS gets the link, and the thumbnail only as media the carrier path accepts (its size is the HOST's word)")
  {
    channelsWorld()
    const [mms, sms, big] = (await ask({ renderId: RE }, [{ channel: "sms", carrier: { mms: true, maxMediaBytes: 600_000 } }, { channel: "sms", carrier: null }, { channel: "sms", carrier: { mms: true, maxMediaBytes: 50_000 } }])).r?.packages ?? []
    check("C41-POS · an MMS-capable carrier and an 80 kB thumbnail file (Content-Range total) inside its limit: link + thumbnail media", mms?.deliver === true && mms.mediaUrl === `${STORE}/public/video-assets/${RE}.png` && /\(0:31 video\): https:\/\/app\.example\.test\/v\/watch\?g=/.test(mms.body), mms)
    check("C41-NEG · DENIED media: an unknown carrier capability → link only, never an attachment nobody asked the carrier about", sms?.deliver === true && sms.mediaUrl === null && /v\/watch\?g=/.test(sms.body), sms)
    check("C41-NEG · DENIED media: the 80 kB thumbnail over a 50 kB carrier limit → link only", big?.deliver === true && big.mediaUrl === null, big)
    const throwing = { seal: () => { throw new Error("SIMULATED: no key") }, open: () => "", isSealed: () => false }
    const unsealed = (await ask({ renderId: RE }, [{ channel: "sms", carrier: null }], { sealer: throwing })).r?.packages?.[0]
    check("C41-NEG · DENIED: no sealed player link (no key) → nothing to text, said plainly", unsealed?.deliver === false && /sealed/.test(unsealed.reason), unsealed)
  }

  // ═══ CANARY 42 — social: the PROBED size decides, the platform contract validates ═══════════════════════════════════════
  section("C42 — social gets a validated size variant (probed dimensions → decidePlatformVariant)")
  {
    channelsWorld()
    const account = { isActive: true, scope: "video.publish video.upload user.info.basic" }
    const v = await ask({ renderId: RVt }, [{ channel: "social", platform: "tiktok", account }])
    const vertical = v.r?.packages?.[0]
    check("C42-POS · a probed 1080×1920 file → TikTok takes the 9:16 variant by API publish, with the granted permission", vertical?.deliver === true && vertical.platform === "tiktok" && vertical.aspect === "9:16" && vertical.route === "api_publish" && vertical.permission === "granted", v.threw ?? vertical)
    const [landscape, qr] = (await ask({ renderId: RE }, [{ channel: "social", platform: "tiktok", account }, { channel: "qr" }])).r?.packages ?? []
    check("C42-NEG · DENIED: a probed 1920×1080 file on TikTok → refused, no crop invented", landscape?.deliver === false && /16:9|no crop|landscape/.test(landscape.reason), landscape)
    const personal = (await ask({ videoProjectId: PP }, [{ channel: "social", platform: "tiktok", account }], { recipientContactId: CONTACT })).r?.packages?.[0]
    check("C42-NEG · DENIED: a video addressed to one person (probed 9:16, so only its privacy refuses it) is never posted to social media", personal?.deliver === false && /one person/.test(personal.reason), personal)
    check("C42-NEG · DENIED: an unlisted video is never printed as a QR (an expiring link on paper)", qr?.deliver === false && /QR/.test(qr.reason), qr)
  }

  // ═══ CANARY 29 — a revoked clone cannot render: THE VOICE AT THE DOOR ═════════════════════════════════════════════════
  section("C29 — the render door re-asks the clone gate for a staged narration, at render time")
  {
    const RC = await load("app/api/internal/remotion/render-composition/route.ts")
    const mk = (id: string) => ({ id, brokerage_id: BRK, agent_user_id: AGENT_U, composition_id: "ListingSectionReel", render_status: "queued", entity_type: null, entity_id: null, scope_type: "agent", scope_id: AGENT_U, retry_count: 0, created_at: T(-5), input_props: { title: "Price with evidence", bullets: ["Six recorded sales"], agentName: "Fixture Agent", voiceoverUrl: `${STORE}/narration/clip.mp3`, narrationVoiceId: "clone-voice-1" } })
    const R1 = "r1590000-0000-4000-8000-000000000001", R2 = "r1590000-0000-4000-8000-000000000002", R3 = "r1590000-0000-4000-8000-000000000003"
    const mem = world({ remotion_composition_renders: [mk(R1), mk(R2), mk(R3)], remotion_compositions: [{ composition_id: "ListingSectionReel", is_active: true, tier_access: ["solo_agent"], duration_frames: 1350, fps: 30, width: 1920, height: 1080, category: "presentation" }] }) as any
    const post = (id: string) => RC.POST?.(new Request("https://app.example.test/api/internal/remotion/render-composition", { method: "POST", headers: { authorization: "Bearer SIMULATED-cron", "content-type": "application/json" }, body: JSON.stringify({ render_id: id }) }))
    const rowOf = (id: string) => (mem.tables?.remotion_composition_renders ?? []).find((r: any) => r.id === id)
    G.__V.gate = []; G.__V.gateVerdict = { allowed: false, code: "voice_consent_revoked", tenantMessage: "The owner of this cloned voice has withdrawn their consent, so it can't be used.", neutralVoiceId: "n", neutralVoiceLabel: "n" }
    const neg = await drive(async () => (await post(R1))?.json())
    check("C29-NEG · DENIED: consent withdrawn after the narration was made → the render is CANCELLED at the door, with the reason", neg.r?.skipped === "voice_consent_refused" && rowOf(R1)?.render_status === "cancelled" && /withdrawn their consent/.test(rowOf(R1)?.error_message ?? ""), neg.threw ?? { res: neg.r, row: rowOf(R1)?.render_status })
    check("C29 · …the door asked the ONE gate for THIS tenant, THIS agent's voice, under the presentation_clips consent", G.__V.gate.length === 1 && G.__V.gate[0].voiceId === "clone-voice-1" && G.__V.gate[0].tenantId === BRK && G.__V.gate[0].speakerUserId === AGENT_U && G.__V.gate[0].use === "presentation_clips", G.__V.gate)
    G.__V.gateVerdict = null
    const pos = await drive(async () => (await post(R2))?.json())
    check("C29-POS · consent live and the use granted → the door passes the voice and goes on to render (stopped at the SIMULATED renderer)", rowOf(R2)?.render_status === "failed" && /SIMULATED: reached the renderer/.test(rowOf(R2)?.error_message ?? ""), pos.threw ?? { res: pos.r, row: rowOf(R2) })
    G.__V.gateVerdict = "throw"
    const unk = await drive(async () => (await post(R3))?.json())
    check("G159-21 · UNKNOWN: the consent store cannot answer → the row FAILS (retryable) with the reason; nothing is rendered", unk.r?.skipped === "voice_consent_unchecked" && rowOf(R3)?.render_status === "failed" && /could not be checked/.test(rowOf(R3)?.error_message ?? ""), unk.threw ?? { res: unk.r, row: rowOf(R3) })
    G.__V.gateVerdict = null
    const none = RV.stagedVoiceoverRefusal ? await RV.stagedVoiceoverRefusal(mem, { brokerage_id: BRK, agent_user_id: AGENT_U, composition_id: "JustListedReel", input_props: { voiceoverUrl: "x", narrationVoiceId: "clone-voice-1" } }) : "missing"
    check("C29 · a marketing reel is judged under marketing_reels, not presentation_clips", none === null && G.__V.gate.at(-1)?.use === "marketing_reels", G.__V.gate.at(-1))
  }

  // ═══ CANARY 37 — narration allowed for presentation clips, synchronized with the circle ═══════════════════════════════
  section("C37 — the avatar circle and the allowed narration share one clock; the clip speaks under presentation_clips")
  {
    const CON = await load("lib/did/contract.ts")
    const req = (CON.VOICE_CLONE_PROVIDER_REQUIREMENTS ?? []).find((r: any) => r.usableInPlatform && r.delegatedCloneAllowed)
    const facts = (uses: string[]) => ({ brokerageId: BRK, agentId: AGENT_REC, voiceOwnerUserId: AGENT_U, consentedByUserId: AGENT_U, allowedUses: uses, expiresAt: null, provider: req?.provider, providerProduct: req?.product, challengeKind: req?.kind, challengeVersion: req?.version, providerVerificationStatus: "verified", providerVerifiedVoiceId: "clone-voice-1", cloneAccount: "voice_owner_own_account", legacy: false })
    const clone = (uses: string[]) => ({ kind: "clone", voiceId: "clone-voice-1", ownerTenantIds: [BRK], ownerUserIds: [AGENT_U], licensed: true, licenceEvidence: "x", resolvedFrom: "named", consent: "live", consentFacts: facts(uses) })
    const route = (uses: string[], use?: string) => SR.chooseSpeechRoute?.({ voice: clone(uses), tenantId: BRK, speakerUserId: AGENT_U, elevenLabsKeyConfigured: true, didConfigured: true, needsAudioFile: false, use })
    const pos = route(["presentation_clips"], "presentation_clips")
    check("C37-POS · a clone consented for presentation clips speaks a presentation chapter", pos?.ok === true, pos)
    const neg = route(["video_narration"], "presentation_clips")
    check("C37-NEG · DENIED: a clone consented ONLY for video narration is refused for a presentation chapter", neg?.ok === false && neg.code === "voice_use_not_granted", neg)
    const did = code("lib/did/index.ts"), ats = code("lib/video/avatar-track-submit.ts")
    check("C37 · the D-ID path now asks under the caller's use (it asked every render as video_narration)", /use:\s*input\.voiceUse\s*\?\?\s*"video_narration"/.test(did) && /voiceUse:\s*args\.videoType === "presentation_chapter" \? "presentation_clips"/.test(ats))
    const reel = code("remotion/ListingSectionReel.tsx")
    check("C37 · one clock: the circle plays the avatar from frame 0 to the end, the narration from frame 0, captions from the SAME script", /avatarStartFrame=\{0\}/.test(reel) && /avatarEndFrame=\{durationInFrames\}/.test(reel) && /<Audio src=\{props\.voiceoverUrl\} \/>/.test(reel) && /script=\{props\.captionScript\}/.test(reel))
    const slide = code("remotion/ListingPresentationSlide.tsx")
    check("C37 · the deck layout seats the circle IN the brand column, inside the safe frame (designed placement, not a corner)", /placement=\{\{ left: circleLeft, top: circleTop \}\}/.test(slide) && /const circleLeft = leftW \+/.test(slide) && /safe\.bottom/.test(slide))
  }

  // ═══ CANARY 38 — no separate ElevenLabs bill for audio D-ID includes ══════════════════════════════════════════════════
  section("C38 — one narration is billed by one TTS product")
  {
    const vendors = (d: any) => (d?.billedOperations ?? []).map((o: any) => `${o.vendor}:${o.operation}:${o.via}`)
    const ttsLines = (d: any) => (d?.billedOperations ?? []).filter((o: any) => o.operation === "tts_characters").length
    const stock = SR.chooseSpeechRoute?.({ voice: { kind: "none" }, tenantId: BRK, speakerUserId: AGENT_U, elevenLabsKeyConfigured: true, didConfigured: true, needsAudioFile: true })
    check("C38-POS · D-ID's included voice → D-ID is billed and ElevenLabs is NOT — even where a hosted audio file was wanted", stock?.ok === true && vendors(stock).every((v: string) => !v.startsWith("elevenlabs")) && stock.callsElevenLabsDirectly === false && stock.sendExternalKey === false, vendors(stock))
    const CON = await load("lib/did/contract.ts")
    const req = (CON.VOICE_CLONE_PROVIDER_REQUIREMENTS ?? []).find((r: any) => r.usableInPlatform && r.delegatedCloneAllowed)
    const clone = { kind: "clone", voiceId: "clone-voice-1", ownerTenantIds: [BRK], ownerUserIds: [AGENT_U], licensed: true, licenceEvidence: "x", resolvedFrom: "named", consent: "live", consentFacts: { brokerageId: BRK, agentId: AGENT_REC, voiceOwnerUserId: AGENT_U, consentedByUserId: AGENT_U, allowedUses: ["video_narration"], expiresAt: null, provider: req?.provider, providerProduct: req?.product, challengeKind: req?.kind, challengeVersion: req?.version, providerVerificationStatus: "verified", providerVerifiedVoiceId: "clone-voice-1", cloneAccount: "voice_owner_own_account", legacy: false } }
    const routes = [false, true].flatMap((needsAudioFile) => [false, true].map((cachedAudio) => SR.chooseSpeechRoute?.({ voice: clone, tenantId: BRK, speakerUserId: AGENT_U, elevenLabsKeyConfigured: true, didConfigured: true, needsAudioFile, cachedAudio })))
    check("C38-POS · every route a clone can take bills AT MOST ONE text-to-speech line for one narration", routes.length === 4 && routes.every((d: any) => d?.ok === true && ttsLines(d) <= 1), routes.map(vendors))
    const direct = routes[2]
    check("C38-CONTROL · the finder is not blind: a clone that needs a hosted audio FILE does call ElevenLabs itself (one TTS line, then D-ID)", direct?.callsElevenLabsDirectly === true && ttsLines(direct) === 1 && vendors(direct).some((v: string) => v.startsWith("did:video_render")), vendors(direct))
    const nar = code("lib/listing-presentation/section-narration-orchestrator.ts")
    check("C38-NEG · DENIED double bill: a section with the avatar never ALSO synthesizes an ElevenLabs voice-over", /synthesizeVoiceover\s*=\s*plan\.voiceover\s*&&\s*!plan\.avatar/.test(nar))
  }

  // ═══ CANARY 39 — the full presentation: deck order, version, approval, front/back, call to action ═══════════════════════
  section("C39 — the full presentation assembles the approved clips in deck order with front/back cards and a call to action")
  {
    const ok = (d: number) => ({ playable: true, durationSeconds: d, storedUrl: `${STORE}/c${d}.mp4` })
    const built = T(-120), approved = T(-100)
    const chapters = [
      { sectionKey: "pricing", order: 3, title: "Price with evidence", renderId: "r3", renderedAt: T(-60), rendition: ok(30) },
      { sectionKey: "intro", order: 1, title: "Welcome", renderId: "r1", renderedAt: T(-60), rendition: ok(20) },
      { sectionKey: "discovery", order: 2, title: "Your goals come first", renderId: "r2", renderedAt: T(-60), rendition: ok(25) },
    ]
    const plan = FP.planFullPresentation?.({ deck: { builtAt: built, approvedAt: approved }, chapters, brandKit: { brokerageName: "Neutral Fixture Realty", logoUrl: null }, frontCard: true, backCard: true, cta: { headline: "Let's prepare for our meeting" } })
    check("C39-POS · chapters come out in DECK order (1, 2, 3) whatever order they were read in", plan?.ok === true && plan.chapters.map((c: any) => c.renderId).join(",") === "r1,r2,r3", plan)
    const tl = FP.fullPresentationTimeline?.({ chapters: plan?.chapters, frontCard: plan?.frontCard, backCard: plan?.backCard }, 30)
    check("C39-POS · front card first, back card then the call to action last; chapter timeline starts after the front card", tl?.parts?.map((p: any) => p.kind).join(",") === "front_card,chapter,chapter,chapter,back_card,cta" && plan.chapterTimeline[0].startSeconds === 3 && plan.chapterTimeline[2].startSeconds === 48 && plan.totalSeconds === 3 + 75 + 3 + 5, { kinds: tl?.parts?.map((p: any) => p.kind), tl: plan?.chapterTimeline, total: plan?.totalSeconds })
    const stale = FP.planFullPresentation?.({ deck: { builtAt: built, approvedAt: approved }, chapters: [{ ...chapters[0], renderedAt: T(-200) }, ...chapters.slice(1)], brandKit: { brokerageName: "N", logoUrl: null }, frontCard: false, backCard: false, cta: { headline: "Next" } })
    check("C39-NEG · DENIED: a chapter made from an EARLIER deck version refuses the whole, naming it", stale?.ok === false && stale.refusals.some((r: string) => /Price with evidence.*earlier version/.test(r)), stale)
    const unapproved = FP.planFullPresentation?.({ deck: { builtAt: built, approvedAt: T(-130) }, chapters, brandKit: null, frontCard: false, backCard: false, cta: { headline: "Next" } })
    check("C39-NEG · DENIED: the deck as rebuilt was never approved → not assembled", unapproved?.ok === false && unapproved.refusals.some((r: string) => /not been approved/.test(r)), unapproved)
    const hole = FP.planFullPresentation?.({ deck: { builtAt: built, approvedAt: approved }, chapters: [chapters[0], { ...chapters[1], rendition: { playable: false, reason: "the stored file answered HTTP 404" } }, chapters[2]], brandKit: null, frontCard: false, backCard: false, cta: { headline: "Next" } })
    check("C39-NEG · DENIED: one unplayable chapter → no full video with a hole in it", hole?.ok === false && hole.refusals.some((r: string) => /Welcome.*not playable/.test(r)), hole)
    const noKit = FP.planFullPresentation?.({ deck: { builtAt: built, approvedAt: approved }, chapters, brandKit: null, frontCard: true, backCard: false, cta: { headline: "Next" } })
    const noCta = FP.planFullPresentation?.({ deck: { builtAt: built, approvedAt: approved }, chapters, brandKit: null, frontCard: false, backCard: false, cta: null })
    const dup = FP.planFullPresentation?.({ deck: { builtAt: built, approvedAt: approved }, chapters: [chapters[0], { ...chapters[1], order: 3 }], brandKit: null, frontCard: false, backCard: false, cta: { headline: "Next" } })
    check("C39-NEG · DENIED: brand cards with no brand kit (no stand-in identity), no call to action, or two chapters in one place", noKit?.ok === false && noCta?.ok === false && dup?.ok === false)

    // THE DOOR — owner-held until m1355, then queued once, then replay-safe.
    const PRES = "f1590000-0000-4000-8000-000000000001"
    const S1 = "r1590000-0000-4000-8000-0000000000c1", S2 = "r1590000-0000-4000-8000-0000000000c2"
    // The first chapter carries the share card its section render staged (VideoCoverThumb's required props, gated by companionCard).
    const CARD = { title: "Welcome", subtitle: "100 Fixture Lane", agentName: "Fixture Agent", seoHint: "pre-listing presentation, 100 Fixture Lane" }
    const seedWorld = (withComposition: boolean, withCard = true) => world({
      listing_presentations: [{ id: PRES, brokerage_id: BRK, agent_user_id: AGENT_U, contact_id: CONTACT, built_at: built, delivery_approved_at: approved, property_address: "100 Fixture Lane" }],
      presentation_sections: [{ id: "s2", presentation_id: PRES, brokerage_id: BRK, section_key: "pricing", section_order: 2, title: "Price with evidence", render_id: S2 }, { id: "s1", presentation_id: PRES, brokerage_id: BRK, section_key: "intro", section_order: 1, title: "Welcome", render_id: S1 }],
      remotion_composition_renders: [sectionRender(S1, withCard ? { input_props: { ...sectionRender(S1).input_props, thumbnail_props: CARD } } : {}), sectionRender(S2)],
      remotion_compositions: withComposition ? [{ composition_id: "FullListingPresentation", is_active: true, tier_access: ["solo_agent"], duration_frames: 16530, fps: 30, width: 1920, height: 1080, category: "presentation", requires_did_avatar: false, requires_voiceover: false }] : [],
    }) as any
    for (const id of [S1, S2]) { serve(`${STORE}/public/video-assets/${id}.mp4`, mp4({ durationMs: 30000 })); serve(`${STORE}/public/video-assets/${id}.png`, png, "image/png") }
    const m1 = seedWorld(false)
    const held = await drive(() => PV.queueFullPresentation(PRES))
    const fullRows = (m: any) => (m.tables?.remotion_composition_renders ?? []).filter((r: any) => r.composition_id === "FullListingPresentation")
    check("C39-NEG · OWNER-HELD: composition not registered (m1355 unapplied) → nothing queued, the reason says so", held.r?.queued === false && held.r?.state === "owner_held" && fullRows(m1).length === 0, held.threw ?? held.r)
    const m2 = seedWorld(true)
    const q1 = await drive(() => PV.queueFullPresentation(PRES))
    const row = fullRows(m2)[0]
    check("C39-POS · registered → ONE render queued by the asset manager, chapters in deck order, brand from the chapters' kit, cards + call to action", q1.r?.queued === true && fullRows(m2).length === 1 && row?.requested_via === "asset_manager" && JSON.stringify(row?.input_props?.chapterRenderIds) === JSON.stringify([S1, S2]) && row?.input_props?.brand?.brokerageName === "Neutral Fixture Realty" && !!row?.input_props?.frontCard && !!row?.input_props?.cta?.headline, q1.threw ?? { r: q1.r, row: row?.input_props })
    // CANARY 38 on the assembly: the whole is cut from chapters whose narration was already bought — it buys none again.
    const REGC = await load("lib/remotion/registry.ts")
    const fullCost = REGC.estimateCompositionCost?.({ composition_id: "FullListingPresentation", requires_did_avatar: false, requires_voiceover: false, duration_frames: 16530, fps: 30 })
    const chapterCost = REGC.estimateCompositionCost?.({ composition_id: "ListingSectionReel", requires_did_avatar: true, requires_voiceover: true, duration_frames: 1350, fps: 30 })
    check("C38-POS · the full presentation re-bills no narration: its render books no D-ID and no voice-over, and its cost prices neither", row?.used_did_avatar === false && row?.used_voiceover === false && fullCost?.didAvatarUsd === 0 && fullCost?.voiceoverUsd === 0, { used: [row?.used_did_avatar, row?.used_voiceover], fullCost })
    check("C38-CONTROL · the estimator is not blind: a narrated avatar chapter does price a D-ID line and a voice line", chapterCost?.didAvatarUsd > 0 && chapterCost?.voiceoverUsd > 0, chapterCost)
    const tp = row?.input_props?.thumbnail_props
    check("C39-POS · the whole gets its own poster for e-mail: the first chapter's share card, retitled for the whole and gated by companionCard (VideoCoverThumb, m1355)", tp?.title === "Your listing presentation" && tp?.eyebrow === "LISTING PRESENTATION" && tp?.agentName === "Fixture Agent" && tp?.seoHint === CARD.seoHint, tp)
    const q2 = await drive(() => PV.queueFullPresentation(PRES))
    check("G159-21 · DUPLICATE: the same chapter set asked twice → 'already', no second render (no second invoice)", q2.r?.queued === false && q2.r?.state === "already" && fullRows(m2).length === 1, q2.threw ?? q2.r)
    const m3 = seedWorld(true, false)
    const q3 = await drive(() => PV.queueFullPresentation(PRES))
    const row3 = fullRows(m3)[0]
    check("C39-NEG · DENIED poster: no chapter staged a share card → the whole is queued with NO thumbnail props (no stand-in poster invented)", q3.r?.queued === true && !!row3 && row3.input_props?.thumbnail_props === undefined, q3.threw ?? row3?.input_props)
  }

  // ═══ G159-21 — media failure modes leave replay-safe evidence, never fake delivery ══════════════════════════════════════
  section("G159-21 — restart, missing media, oversized render, unknown outcome")
  {
    const REG = await load("lib/remotion/registry.ts")
    const now = new Date()
    const mem = world({ remotion_composition_renders: [
      { id: "stall-1", composition_id: "ListingSectionReel", render_status: "rendering", claimed_at: new Date(now.getTime() - 3 * 3600_000).toISOString(), created_at: new Date(now.getTime() - 3 * 3600_000).toISOString() },
      { id: "fresh-1", composition_id: "ListingSectionReel", render_status: "rendering", claimed_at: new Date(now.getTime() - 60_000).toISOString(), created_at: new Date(now.getTime() - 60_000).toISOString() },
    ] }) as any
    const out = REG.recoverStalledRenders ? await quiet(() => REG.recoverStalledRenders(mem, { now })) : null
    const r = (id: string) => mem.tables.remotion_composition_renders.find((x: any) => x.id === id)
    check("G159-21 · FORCED RESTART: a dead worker's claim → failed (requeue-able) with the reason; a live claim is left alone", out?.moved?.some((m: any) => m.id === "stall-1") && r("stall-1").render_status === "failed" && !!r("stall-1").error_message && r("fresh-1").render_status === "rendering", out)
    const R9 = "r1590000-0000-4000-8000-0000000000d9"
    world({ remotion_composition_renders: [sectionRender(R9)] })
    serve(`${STORE}/public/video-assets/${R9}.mp4`, Buffer.alloc(0), "video/mp4", 404)
    const miss = await drive(() => PV.readVideoRendition({ renderId: R9 }))
    check("G159-21 · MISSING MEDIA: render_status 'succeeded' but the file is gone → not playable, reason recorded (no send follows)", miss.r?.playable === false && /404/.test(miss.r?.reason ?? ""), miss.threw ?? miss.r)
    // ftyp (24 bytes) + the first 16 bytes of a 'moov' box that declares 40 MB; the file is exactly that long, so it is not
    // truncated — it is OVERSIZED, and any range read past the head is a download the probe must not make.
    const moovHead = Buffer.alloc(16); moovHead.writeUInt32BE(40 * 1024 * 1024, 0); moovHead.write("moov", 4, "latin1")
    const fake = Buffer.concat([mp4().subarray(0, 24), moovHead])
    let downloads = 0
    const over = PO.probeMp4ByRanges ? await PO.probeMp4ByRanges(24 + 40 * 1024 * 1024, fake, async () => { downloads++; throw new Error("must not download a 40 MB moov") }) : null
    check("G159-21 · OVERSIZED: a 40 MB 'moov' is refused by its declared size, before a byte of it is downloaded", over?.ok === false && /probe limit/.test(String(over?.reasons)) && downloads === 0, { reasons: over?.reasons, downloads })
    const cap = FP.fullPresentationTimeline?.({ chapters: Array.from({ length: 12 }, () => ({ durationSeconds: 45 })), frontCard: {}, backCard: {} }, 30)
    check("G159-21 · OVERSIZED: the longest lawful full presentation (12 × 45 s + cards) fits the registered cap exactly (16530 frames)", cap?.totalFrames === 16530 && /FullListingPresentation: \{ width: 1920, height: 1080, fps: 30, duration_frames: 16530 \}/.test(code("lib/remotion/composition-geometry.ts")), cap?.totalFrames)
    world({ remotion_composition_renders: [sectionRender(R9)] })
    G.__V.files[`${STORE}/public/video-assets/${R9}.mp4`] = undefined
    const unknown = await drive(() => PV.readVideoRendition({ renderId: R9 }))
    check("G159-21 · UNKNOWN OUTCOME: the storage call fails outright → not playable with the reason, never assumed delivered", unknown.r?.playable === false && /could not be reached/.test(unknown.r?.reason ?? ""), unknown.threw ?? unknown.r)
    const sqlPath = join(ROOT, "supabase/migrations/m1355-the-full-presentation-is-a-registered-composition.sql")
    const sqlRaw = existsSync(sqlPath) ? readFileSync(sqlPath, "utf8") : ""
    // Statement STARTS only (a line beginning with the keyword) — the packet's prose may say "update"; a statement may not.
    // By STATE (scripts/packet-register.ts), never pinned to the NOT APPLIED header — the integrator's stamp would turn that pin red
    // because the work finished (CLAUDE.md §2). A data row is recorded by no generated cache, so either state is the admitted head
    // plus this shape.
    const CACHES = schemaCaches(ROOT)
    const stateJudge = (c: string, k: typeof CACHES) => [...stagedCacheProblems(c, k).problems, ...bodyClaimsApplied(c)]
    check(`OWNER SQL · m1355 is an OWNER SQL PACKET in an admitted state (${stagedState(sqlRaw) ?? "neither"}: NOT APPLIED, or the owner's stamp once applied) whose only statement registers the composition row`, !!sqlRaw && stagedState(sqlRaw) !== null && stateJudge(sqlRaw, CACHES).length === 0 && /^insert into public\.remotion_compositions\b/im.test(sqlRaw) && !/^\s*(drop|alter|delete|update|create|truncate|grant|revoke)\b/im.test(sqlRaw), sqlRaw.slice(0, 80))
    const c1355 = sqlRaw ? twoStateControl(sqlRaw, CACHES, stateJudge) : ["m1355 absent"]
    check("OWNER SQL · POSITIVE CONTROL (both states) the head rule admits m1355 headed NOT APPLIED and stamped, and refuses every near-miss head", c1355.length === 0, c1355)
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_V_PASS" : "WAVE159_V_FAIL")
  if (failed > 0) process.exitCode = 1
  console.log([
    "BLIND SPOTS:",
    " · The containers here are built byte by byte (genuine ISO BMFF boxes) — the codec payload is not decoded; the real local render (159V report, PASS—RENDERED) is the frame-and-audio proof.",
    " · The clone gate is SCRIPTED at the render door (its verdict is what the door must obey); the gate's own rule is driven unscripted via chooseSpeechRoute / decideCloneEligibility, and by 158G.",
    " · The render door's positive case stops at the cache probe (SIMULATED renderer) — no bundle, no Chromium here.",
    " · D-ID and ElevenLabs are never called: provider behaviour (real talk, real clone voice) is OWNER-HELD for PASS—PROVIDER.",
    " · A staged voice-over with no narrationVoiceId (a producer that never stamped it) cannot be re-asked at the door.",
    " · The /v/watch page is source-checked, not rendered here; its access rule (decideVideoPlayerAccess) is driven.",
    " · The orchestrator's per-contact draft rail (lib/orchestrator/internal.ts handleVideoGenerated) is source-checked for its call to videoForChannels; the call itself is driven on rows.",
    " · The carrier's MMS capability is an input (no carrier lookup exists yet, so the product passes carrier: null → link only); the thumbnail's size is the file host's Content-Range total.",
    " · A private thumbnail travels as its share-door URL (a 302 to a short signed link); whether a carrier's media fetch follows that redirect is not exercised here.",
  ].join("\n"))
}

main().catch((e) => { console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_V_FAIL"); console.log(`BLIND SPOTS: the run threw — ${(e as Error)?.stack ?? e}`); process.exitCode = 1 })
