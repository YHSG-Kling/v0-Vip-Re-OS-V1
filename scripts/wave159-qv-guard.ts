#!/usr/bin/env tsx
/**
 * scripts/wave159-qv-guard.ts — wave 159, round QZ, lane QV (npm key `test:wave159-qv`). Gates QZ26 / Z17 / RA07.
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * THE VIDEO STUDIO, THE ARTIFACT PREVIEW, AND ROTATION ON VERIFIED RESULTS. The owner: "the level of advancement that you did with
 * the design studio needs to be done for the whole app including the video and marketing studio" · "most videos will be done
 * using ai with stock faces and voices or twin avatar" · "streettalk is not necessary and is just something that we can offer as
 * another option". Every door below is the REAL exported product door, driven over scripts/in-memory-supabase.ts with the row,
 * the receipt or the file read back; every provider, model and network call is a counted stub. Every proof is SIMULATED.
 *
 *   §A  the extended survivors load from ROOT.
 *   §B  QZ26 — the PURE half (lib/video/media-variant-contract.ts planVideoStudio): timeline, storyboard, captions, four frames with
 *       their caption boxes inside the safe zone and thumbnails inside the hook beat, the visual score; the cut validator.
 *   §C  QZ26 — the I/O half (lib/video/video-staging.ts): openVideoStudio (AI-first presenter: stock face + stock voice or the
 *       agent's twin under the grant; the street interview optional, held on releases), saveVideoStudioCut (revision compare-and-set, the
 *       fair-housing screen, the lock), requestStudioFormatRenders (the ONE render queue, idempotent), the frames read back
 *       through the ONE rendition reader (play links, thumbnails, measured sizes), and the ZV attach race.
 *   §D  QZ26 (asked by lane QK) — the vertical 9:16 chapter of the presentation video (lib/listing-presentation/section-render.ts
 *       queueVerticalChapterVersion) and its post-render wiring.
 *   §E  Z17 — the generic artifact's preview image (lib/documents/artifact-producer.ts): written beside the PDF, pinned to its
 *       bytes, carried by the email / portal variants and OPENED through the document door with the recipient's grant.
 *   §F  RA07 — the Ads Manager rotates, learns and moves budget only on readings the ad platform reported: the provider sync
 *       stamps them, a person's imported report is stamped and kept out of the rotation series, the learner and the budget loop
 *       skip imported readings, the fatigue refresh carries its evidence and sample, a refused read claims no winner.
 *
 * RED AT BASE: W159QV_ROOT=<base tree> runs the same checks there; the studio, the preview, the vertical chapter, the reading
 * provenance and the attach compare-and-set do not exist, so every NEGATIVE goes red (each says why when its door is absent).
 */
import { registerHooks } from "node:module"
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments } from "./strip-comments"
import { makeSimulatedPlaybackFetch, simulatedMp4 } from "./simulated-playback-fetch"

const ROOT = process.env.W159QV_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 110)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const has = (f: string) => existsSync(join(ROOT, f))
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) && !statSync(p).isDirectory() ? readFileSync(p, "utf8") : "" }

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__QV = { mem: null as MemClient | null, fetches: 0, signals: [] as any[], receipts: [] as any[], envelopes: 0, perf: null as any, models: 0 }
const S = "globalThis.__QV"
G.fetch = async (u: unknown) => { G.__QV.fetches++; throw new Error(`SIMULATED: no network in the QV guard (${String(u)})`) }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.mem }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.mem }`,
  "@/lib/ai/generate": `export async function generateAIText(){ ${S}.models++; return { text: "" } }`,
  "@/lib/kernel/missions": "export async function activeMissionsFor(){ return { active: [], readRefused: null } }",
  "@/lib/kernel/manager-signals": `export async function publishManagerSignal(sig){ ${S}.signals.push(sig); return { signalId: 'sig-simulated-' + ${S}.signals.length } }`,
  "@/lib/kernel/action-ledger": `export async function withActionLedger(ctx, body){ ${S}.receipts.push(ctx); return body() } export async function ledgerSessionAction(ctx, run){ ${S}.receipts.push(ctx); return run() }`,
  "@/lib/kernel/autonomy-budgets": `export async function consumeAutonomyEnvelope(){ ${S}.envelopes++; return { allowed: false, reason: "SIMULATED: no envelope in the QV guard" } } export async function releaseAutonomyEnvelope(){ return { ok: true } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){}",
}
// The ad platform's API, for the provider sync (lib/ads/ad-performance-ingest.ts imports ./connectors/registry): a counted,
// SIMULATED connector that answers the reading the proof sets — no ad account, no network.
const CONNECTORS = `export function getConnector(){ return { fetchPerformance: async () => ${S}.perf } } export async function loadConnectorCredential(){ return { token: "SIMULATED" } }`
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  const bases = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (spec === "./connectors/registry" && /\/lib\/ads\//.test(String(ctx?.parentURL ?? ""))) return { url: dataUrl(CONNECTORS), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? next(pathToFileURL(aliased).href, ctx) : next(spec, ctx)
  },
})
const REAL = { warn: console.warn, error: console.error, log: console.log }
let quietDepth = 0
const quiet = async <T = any>(fn: () => Promise<T> | T): Promise<T> => {
  if (process.env.W159QV_DEBUG) return fn()
  if (quietDepth++ === 0) { console.warn = () => {}; console.error = () => {}; console.log = () => {} }
  try { return await fn() } finally { if (--quietDepth === 0) { console.warn = REAL.warn; console.error = REAL.error; console.log = REAL.log } }
}
async function drive<T = any>(f: () => Promise<T> | T): Promise<T | { __threw: string }> {
  try { return await quiet(f) } catch (e) { return { __threw: String((e as Error)?.message ?? e).slice(0, 300) } }
}
const load = async (p: string): Promise<any> => { if (!has(p)) return { __err: `${p} does not exist in ${ROOT}` }; try { return await quiet(() => import(pathToFileURL(join(ROOT, p)).href)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, k: string) => (typeof m?.[k] === "function" ? m[k] : null)
const absent = (what: string) => `${what} does not exist at this tree (absent at base — the capability is new in lane QV)`

// ── fixtures (all SIMULATED; every name is fake) ────────────────────────────────────────────────────────────────────────────
const U = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`
const T1 = U(0xb1), T2 = U(0xb2)
const USER1 = U(0xb11), AGENT1 = U(0xb12), USER2 = U(0xb21), CONTACT1 = U(0xc1)
const V_BROAD = U(0xd1), V_CONTACT = U(0xd2), V_STREET = U(0xd3), V_NOLAYOUT = U(0xd4), V_LOCKED = U(0xd5)
const NOW = new Date("2026-12-10T15:00:00.000Z")
const ORIGIN = "https://app.example.test"
const SCRIPT = "Thinking about selling this spring? Inventory in Pace is up and homes are moving faster. Buyers are back, and pricing right matters more than ever. Call me today for your free home value review."
const STOCK_FACE = "public_amber_casual@avt_PfMblk", STOCK_VOICE = "21m00Tcm4TlvDq8ikWAM"
const RATIO_SIZE: Record<string, [number, number]> = { vertical_9x16: [1080, 1920], portrait_4x5: [1080, 1350], square_1x1: [1080, 1080], landscape_16x9: [1920, 1080] }
const video = (id: string, over: Record<string, unknown> = {}): Row => ({
  id, brokerage_id: T1, agent_id: AGENT1, contact_id: null, learning_module_id: null, title: "Spring market in Pace (sample)", video_type: "market_update",
  audience_type: "public", usage_intent: "organic", script_content: SCRIPT, approval_status: "pending_review", status: "draft", is_published: false,
  provider_metadata: { composition_id: "MarketUpdateReel", input_props: { captionScript: SCRIPT } }, video_metadata: {}, video_url: null, ...over,
})
// A recorded release is complete: the adult's own signature, how it was signed, and the SHA-256 of the exact words signed — the
// check reads all three (wave 159 round QZ, integration). RELEASE_TEXT_SHA is set from the module's own text once it is loaded.
let RELEASE_TEXT_SHA = ""
const releaseRow = (id: string, name: string, over: Record<string, unknown> = {}): Row => ({
  id, brokerage_id: T1, subject_name: name, subject_contact_id: null, video_project_id: V_STREET, is_minor: false, guardian_name: null, guardian_signed_name: null,
  signed_name: name, signature_method: "typed_name", release_text_sha256: RELEASE_TEXT_SHA,
  release_text_version: "2026-12-v1", uses_organic: true, uses_paid: false, signed_at: "2026-12-01T12:00:00.000Z", revoked_at: null, ...over,
})
const studioSeed = (over: Record<string, Row[]> = {}): Record<string, Row[]> => ({
  brokerages: [{ id: T1, name: "Harbor & Pine Realty (sample)", primary_color: "#1f4e79" }, { id: T2, name: "Cove Street Homes (sample)", primary_color: "#7a1f1f" }],
  agents: [{ id: AGENT1, user_id: USER1, brokerage_id: T1, is_active: true }],
  ai_video_projects: [
    video(V_BROAD),
    video(V_CONTACT, { contact_id: CONTACT1, title: "For Morgan: your market (sample)" }),
    video(V_STREET, { video_type: "testimonial", title: "Neighbors on Main Street (sample)", provider_metadata: { composition_id: "TestimonialReel", input_props: { captionScript: SCRIPT } } }),
    video(V_NOLAYOUT, { provider_metadata: {} }),
    video(V_LOCKED, { approval_status: "approved" }),
  ],
  on_camera_releases: [releaseRow(U(0xe1), "Sample Neighbor One"), releaseRow(U(0xe2), "Sample Neighbor Two")],
  remotion_composition_renders: [],
  ...over,
})
type Grant = { allowed: true; voice: { kind: string; voiceId: string | null }; likeness: { likenessId: string | null; evidence: string }; presentation: { mayPresentAsAgent: boolean; disclosure: string } } | { allowed: false; tenantMessage: string }

async function main() {
  console.log(`wave159-qv-guard — ROOT=${ROOT}`)
  process.env.SECRETS_ENCRYPTION_KEY = process.env.SECRETS_ENCRYPTION_KEY || "wave159-qv-guard-test-key-not-a-secret"

  // ═══ §A ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A the extended survivors load from ROOT")
  const mvc = await load("lib/video/media-variant-contract.ts")
  const vs = await load("lib/video/video-staging.ts")
  RELEASE_TEXT_SHA = (await import("node:crypto")).createHash("sha256").update(String(vs.ON_CAMERA_RELEASE_TEXT ?? "")).digest("hex")
  const geo = await load("lib/remotion/composition-geometry.ts")
  const dm = await load("lib/video/duration-model.ts")
  const opts = await load("lib/video/assistant-options.ts")
  const sr = await load("lib/listing-presentation/section-render.ts")
  const ap = await load("lib/documents/artifact-producer.ts")
  const apdf = await load("lib/documents/artifact-pdf.ts")
  const sdu = await load("lib/storage/signed-doc-url.ts")
  const sc = await load("lib/security/secret-crypto.ts")
  const decay = await load("lib/ads/ad-engagement-decay.ts")
  const ing = await load("lib/ads/ad-performance-ingest.ts")
  const gpt = await load("lib/ads/chatgpt-campaign.ts")
  const cfr = await load("lib/ads/creative-fatigue-runner.ts")
  const fl = await load("lib/video/format-learning.ts")
  const loop = await load("lib/ads/ad-outcome-loop.ts")
  const speech = await load("lib/did/speech-route.ts")
  for (const [name, m] of Object.entries({ vs, geo, dm, sr, ap, sdu, decay, ing, gpt, cfr, fl, loop, speech })) {
    check(`§A ${name} loads from ROOT`, !m?.__err, m?.__err)
  }
  const SEALER = sc?.encryptSecret ? { seal: sc.encryptSecret, open: sc.decryptSecret, isSealed: sc.isEncrypted } : null

  // ═══ §B — QZ26, the pure half ═══════════════════════════════════════════════════════════════════════════════════════════
  section("§B QZ26 · the studio plan: timeline, storyboard, captions, four frames, safe zones, thumbnails, the visual score")
  const plan = fn(mvc, "planVideoStudio"), validate = fn(mvc, "validateStudioCut")
  const BRAND = { brokerageName: "Harbor & Pine Realty (sample)", licenseLine: "Licensed real estate broker (sample)", showEhoMark: true }
  const stockReady = { mode: "ai_stock", ready: true, label: "AI presenter", disclosure: String(mvc?.STUDIO_AI_PRESENTER_DISCLOSURE ?? ""), reason: "", faceId: STOCK_FACE, voiceId: STOCK_VOICE }
  if (!plan || !validate) {
    check("QZ26 NEGATIVE a Video Studio plan exists for one master (timeline, storyboard, captions, four frames, a visual score)", false, absent("planVideoStudio / validateStudioCut"))
  } else {
    const comps = [...(Array.isArray(mvc.HOOK_COVER_COMPOSITIONS) ? mvc.HOOK_COVER_COMPOSITIONS : []), "ListingSectionReel"]
    const plans = comps.map((id: string) => ({ id, p: plan({ compositionId: id, inputProps: { captionScript: SCRIPT }, script: SCRIPT, title: "Spring market", brand: BRAND, cut: null, presenter: stockReady }) }))
    const bad = plans.filter(({ p }: any) => !(p.ok && p.score.passed === p.score.total && p.score.total === 10 && p.formats.length === 4))
    check(`QZ26 POSITIVE every hook-cover layout and the presentation chapter plan whole: ok, 10 of 10 checks, four frames (${comps.join(", ")})`, comps.length >= 5 && bad.length === 0, bad.map(({ id, p }: any) => [id, p.refused, p.score?.checks?.filter((c: any) => !c.ok).map((c: any) => c.key)]))
    const p0 = plans[0]?.p
    const sizesOk = p0 && p0.formats.every((f: any) => RATIO_SIZE[f.placement] && f.width === RATIO_SIZE[f.placement][0] && f.height === RATIO_SIZE[f.placement][1])
    check("QZ26 POSITIVE the four frames are 9:16 1080×1920, 4:5 1080×1350, 1:1 1080×1080 and 16:9 1920×1080 — one composition re-framed", !!sizesOk && new Set(p0.formats.map((f: any) => f.placement)).size === 4, p0?.formats?.map((f: any) => [f.placement, f.width, f.height]))
    const inside = (f: any) => f.captionBox.y >= f.safe.top && f.captionBox.y + f.captionBox.h <= f.height - f.safe.bottom && f.captionBox.x >= f.safe.left && f.captionBox.x + f.captionBox.w <= f.width - f.safe.right
    check("QZ26 POSITIVE the burned-in caption box sits inside every frame's safe zone (the platform UI margins)", plans.every(({ p }: any) => p.formats.every(inside)))
    const hookBeat = p0?.storyboard?.[0]
    check("QZ26 POSITIVE the storyboard is hook → points → ask; the hook opens inside 3 s; each frame's thumbnail is taken inside the hook beat and handed to the render as thumbnailFrame",
      hookBeat?.role === "hook" && hookBeat.fromSeconds <= 2 && p0.storyboard.at(-1)?.role === "ask" && p0.formats.every((f: any) => f.thumbnailSeconds >= hookBeat.fromSeconds && f.thumbnailSeconds <= hookBeat.toSeconds && f.inputProps.thumbnailFrame === Math.round(f.thumbnailSeconds * p0.fps)),
      p0?.storyboard?.map((b: any) => [b.role, b.fromSeconds, b.toSeconds]))
    check("QZ26 POSITIVE the timeline names the story and the end card; captions are burned-in cues estimated from the script, labeled so until the voice is timed",
      p0?.timeline?.some((t: any) => t.kind === "story") && p0.timeline.some((t: any) => t.kind === "end_card") && p0.captions.source === "script_estimate" && p0.captions.cues.length > 3 && p0.notes.some((n: string) => /estimated from the script/.test(n)))
    const notReady = plan({ compositionId: "MarketUpdateReel", inputProps: { captionScript: SCRIPT }, script: SCRIPT, title: "x", brand: BRAND, cut: null, presenter: { ...stockReady, ready: false, reason: "no stock face" } })
    check("QZ26 NEGATIVE a presenter that is not ready refuses the plan, in words (nothing renders an unready face or voice)", notReady.ok === false && notReady.refused.some((r: string) => /presenter is not ready/.test(r)) && notReady.score.checks.find((c: any) => c.key === "presenter")?.ok === false)
    const noBrand = plan({ compositionId: "MarketUpdateReel", inputProps: { captionScript: SCRIPT }, script: SCRIPT, title: "x", brand: { ...BRAND, brokerageName: "" }, cut: null, presenter: stockReady })
    const noEho = plan({ compositionId: "MarketUpdateReel", inputProps: { captionScript: SCRIPT }, script: SCRIPT, title: "x", brand: { ...BRAND, showEhoMark: false }, cut: null, presenter: stockReady })
    const noLayout = plan({ compositionId: "NotARealLayout", inputProps: {}, script: SCRIPT, title: "x", brand: BRAND, cut: null, presenter: stockReady })
    check("QZ26 NEGATIVE no brokerage name, the Equal Housing line switched off, or an unregistered layout → refused (no frame planned)", !noBrand.ok && noBrand.formats.length === 0 && !noEho.ok && !noLayout.ok && /not a registered layout/.test(noLayout.refused[0] ?? ""), [noBrand.refused, noEho.refused, noLayout.refused])
    const longEdit = plan({ compositionId: "MarketUpdateReel", inputProps: { captionScript: SCRIPT }, script: SCRIPT, title: "x", brand: BRAND, cut: { revision: 1, presenter: { mode: "ai_stock" }, captionEdits: { "0": "This corrected caption runs far past one readable phone line on purpose" } }, presenter: stockReady })
    check("QZ26 POSITIVE CONTROL the visual score sees a defect: a person's caption correction over 42 characters fails 'readable' (9 of 10), applied and marked edited",
      longEdit.score.passed === 9 && longEdit.score.checks.find((c: any) => c.key === "captions_readable")?.ok === false && longEdit.captions.cues[0]?.edited === true)
    const cutHook = plan({ compositionId: "MarketUpdateReel", inputProps: { captionScript: SCRIPT }, script: SCRIPT, title: "x", brand: BRAND, cut: { revision: 1, presenter: { mode: "ai_stock" }, hook: "Homes in Pace are selling faster", thumbnailSeconds: { vertical_9x16: 0.5, square_1x1: 40 } }, presenter: stockReady })
    const v916 = cutHook.formats.find((f: any) => f.placement === "vertical_9x16"), s11 = cutHook.formats.find((f: any) => f.placement === "square_1x1")
    check("QZ26 POSITIVE a person's hook leads the storyboard and rides every frame's props; a thumbnail asked inside the hook is kept, one asked outside it is pulled back into the hook",
      cutHook.hook === "Homes in Pace are selling faster" && cutHook.formats.every((f: any) => f.inputProps.hook === cutHook.hook) && v916?.thumbnailSeconds === 0.5 && s11 && s11.thumbnailSeconds <= cutHook.storyboard[0].toSeconds)

    const vCut = (c: unknown) => validate(c)
    const refusals = [
      vCut({ presenter: { mode: "deepfake" } }),
      vCut({ presenter: { mode: "ai_stock" }, hook: "one two three four five six seven eight nine ten eleven twelve thirteen" }),
      vCut({ presenter: { mode: "ai_stock" }, captionEdits: { abc: "x" } }),
      vCut({ presenter: { mode: "ai_stock" }, captionEdits: { "1": "y".repeat(121) } }),
      vCut({ presenter: { mode: "ai_stock" }, thumbnailSeconds: { vertical_21x9: 1 } }),
      vCut({ presenter: { mode: "ai_stock" }, thumbnailSeconds: { square_1x1: 601 } }),
    ]
    const good = vCut({ presenter: { mode: "twin" }, hook: "  Homes in Pace   are selling faster ", captionEdits: { "002": " fixed  words " }, thumbnailSeconds: { square_1x1: 1.234 } })
    check("QZ26 NEGATIVE the cut validator refuses (never trims): an unknown presenter, a 13-word hook, a caption that does not exist, a 121-character caption, an unknown frame, a time past the video", refusals.every((r: any) => r.ok === false && typeof r.error === "string" && r.error.length > 10), refusals.map((r: any) => r.ok))
    check("QZ26 POSITIVE CONTROL a valid cut is accepted and normalized (spaces collapsed, cue keys and times canonical)", good.ok === true && good.cut.hook === "Homes in Pace are selling faster" && good.cut.captionEdits["2"] === "fixed words" && good.cut.thumbnailSeconds.square_1x1 === 1.23)
  }

  // ═══ §C — QZ26, the I/O half ════════════════════════════════════════════════════════════════════════════════════════════
  section("§C QZ26 · the studio door: AI-first presenters, the saved cut, the four frames on the ONE queue, read back playable")
  const open = fn(vs, "openVideoStudio"), save = fn(vs, "saveVideoStudioCut"), renderFrames = fn(vs, "requestStudioFormatRenders")
  const realGrant = fn(speech, "checkTwinGrant")
  // The grant seam: a STOCK presenter is asked through the REAL lib/did/speech-route.ts checkTwinGrant (no speaker, a catalogue
  // voice and face — nothing on file is needed); the agent's TWIN is the fixture's recorded grant (granted / refused below).
  let twinGrant: "granted" | "refused" = "granted"
  const grant = async (svc: any, req: any): Promise<Grant> => {
    if (req.speakerUserId) {
      return twinGrant === "granted"
        ? { allowed: true, voice: { kind: "clone", voiceId: req.voiceId }, likeness: { likenessId: req.likenessId, evidence: "twin grant (SIMULATED fixture)" }, presentation: { mayPresentAsAgent: true, disclosure: String(speech?.TWIN_DISCLOSURE ?? "") } }
        : { allowed: false, tenantMessage: "Your recorded permission does not cover public marketing reels, so your twin was not used." }
    }
    const d = await realGrant(svc, req)
    return d.allowed ? { allowed: true, voice: d.voice, likeness: d.likeness, presentation: { mayPresentAsAgent: d.presentation.mayPresentAsAgent, disclosure: d.presentation.disclosure } } : { allowed: false, tenantMessage: d.tenantMessage }
  }
  let twinOnFile = false
  const playback = makeSimulatedPlaybackFetch()
  const deps = () => ({ now: NOW, grant, presenterMedia: async () => (twinOnFile ? { actorId: "twin-actor-sample", voiceId: "twin-voice-sample" } : { actorId: null, voiceId: null }), fetchImpl: playback, sealer: SEALER, origin: ORIGIN })
  const fresh = (over?: Record<string, Row[]>) => { const m = memSupabase(studioSeed(over)); G.__QV.mem = m; return m }
  if (!open || !save || !renderFrames) {
    check("QZ26 NEGATIVE the Video Studio door exists (open a video, save its cut, render its four frames)", false, absent("openVideoStudio / saveVideoStudioCut / requestStudioFormatRenders"))
  } else if (!realGrant) {
    check("QZ26 the grant check (checkTwinGrant) loads", false, speech?.__err)
  } else {
    // AI-first: no twin on file → the stock presenter (catalogue face + catalogue voice), disclosed as an AI presenter.
    let m = fresh()
    const o1 = await drive(() => open(m, { brokerageId: T1, videoId: V_BROAD }, deps())) as any
    const st = o1?.presenterOptions?.find((x: any) => x.mode === "ai_stock"), tw = o1?.presenterOptions?.find((x: any) => x.mode === "twin"), street = o1?.presenterOptions?.find((x: any) => x.mode === "street_talk")
    check("QZ26 POSITIVE AI-FIRST: a broadcast video with no twin on file opens with the AI stock presenter (a licensed stock face and voice), checked by the REAL grant check, disclosed as an AI presenter",
      o1?.ok === true && o1.presenter.mode === "ai_stock" && o1.presenter.ready && o1.presenter.faceId === STOCK_FACE && o1.presenter.voiceId === STOCK_VOICE && o1.presenter.disclosure === mvc.STUDIO_AI_PRESENTER_DISCLOSURE && /Amber/.test(o1.presenter.label), o1?.ok ? o1.presenter : o1)
    check("QZ26 POSITIVE the street interview is OPTIONAL: offered, never the default, and held until the people on camera have releases; the twin says how to set it up",
      street?.ready === false && /optional/.test(street.reason) && o1?.presenter?.mode !== "street_talk" && tw?.ready === false && /Twin Studio/.test(tw.reason))
    check("QZ26 POSITIVE the studio opens whole: the plan scores 10 of 10, four frames not yet rendered, the hook on every frame",
      o1?.ok && o1.plan.ok && o1.plan.score.passed === 10 && o1.renders.length === 4 && o1.renders.every((r: any) => r.state === "not_requested") && o1.plan.formats.every((f: any) => typeof f.inputProps.hook === "string" && f.inputProps.hook.length > 0), o1?.plan?.refused)
    // The twin, under the recorded grant.
    twinOnFile = true
    const o2 = await drive(() => open(fresh(), { brokerageId: T1, videoId: V_BROAD }, deps())) as any
    check("QZ26 POSITIVE the agent's TWIN (face and voice on file, recorded grant covering public marketing reels) is the default when ready, with the twin disclosure",
      o2?.ok && o2.presenter.mode === "twin" && o2.presenter.ready && o2.presenter.disclosure === speech.TWIN_DISCLOSURE && o2.presenter.faceId === "twin-actor-sample", o2?.presenter)
    // Integration (lane VT follow-up): a described video PLANNED with an AI stock presenter is stamped at commission
    // (video_metadata.presenter — lib/video/video-director.ts); the Studio must open it with that presenter, not the twin.
    const stampedAi = studioSeed().ai_video_projects.map((r) => (r.id === V_BROAD ? { ...r, video_metadata: { presenter: { mode: "ai_stock" } } } : r))
    const o2s = await drive(() => open(fresh({ ai_video_projects: stampedAi }), { brokerageId: T1, videoId: V_BROAD }, deps())) as any
    check("QZ26 NEGATIVE (integration) a video stamped at commission for the AI stock presenter opens with THAT presenter, though the twin is ready",
      o2s?.ok && o2s.presenter.mode === "ai_stock" && o2s.presenterOptions.find((x: any) => x.mode === "twin")?.ready === true, o2s?.presenter)
    const stampedJunk = studioSeed().ai_video_projects.map((r) => (r.id === V_BROAD ? { ...r, video_metadata: { presenter: { mode: "hologram" } } } : r))
    const o2j = await drive(() => open(fresh({ ai_video_projects: stampedJunk }), { brokerageId: T1, videoId: V_BROAD }, deps())) as any
    check("QZ26 POSITIVE CONTROL (integration) an unknown stamped mode is ignored — the ready twin stays the default",
      o2j?.ok && o2j.presenter.mode === "twin", o2j?.presenter)
    twinGrant = "refused"
    const o3 = await drive(() => open(fresh(), { brokerageId: T1, videoId: V_BROAD }, deps())) as any
    check("QZ26 NEGATIVE a twin whose recorded grant does not cover public marketing is NOT used (the grant's own words), and the AI stock presenter stands in",
      o3?.ok && o3.presenter.mode === "ai_stock" && o3.presenterOptions.find((x: any) => x.mode === "twin")?.ready === false && /permission/.test(o3.presenterOptions.find((x: any) => x.mode === "twin")?.reason ?? ""), o3?.presenterOptions)
    twinGrant = "granted"; twinOnFile = false
    // A video addressed to a contact is the agent or their twin — never a stock face (video-identity rule).
    const o4 = await drive(() => open(fresh(), { brokerageId: T1, videoId: V_CONTACT }, deps())) as any
    check("QZ26 NEGATIVE a video addressed to a contact never gets a stock face: the stock presenter is refused by rule, and with no twin the plan is refused",
      o4?.ok && o4.presenterOptions.find((x: any) => x.mode === "ai_stock")?.ready === false && /never a stock face/.test(o4.presenterOptions.find((x: any) => x.mode === "ai_stock")?.reason ?? "") && o4.plan.ok === false, o4?.ok ? o4.presenterOptions : o4)
    // A face outside the licensed catalogue is refused.
    m = fresh()
    const cutRow = (m.tables.ai_video_projects ?? []).find((r: Row) => r.id === V_BROAD)!
    cutRow.provider_metadata = { ...cutRow.provider_metadata, studio: { revision: 1, presenter: { mode: "ai_stock", faceId: "someones-real-face-upload", voiceId: STOCK_VOICE } } }
    const o5 = await drive(() => open(m, { brokerageId: T1, videoId: V_BROAD }, deps())) as any
    check("QZ26 NEGATIVE a face that is not in the licensed stock catalogue is never rendered as the AI presenter (a stranger's photo is not a stock face)",
      o5?.ok && o5.presenter.mode === "ai_stock" && o5.presenter.ready === false && /catalog/.test(o5.presenter.reason) && o5.plan.ok === false, o5?.presenter)
    // A street interview with releases on the video → ready; with one release withdrawn → held.
    m = fresh()
    const sv = (m.tables.ai_video_projects ?? []).find((r: Row) => r.id === V_STREET)!
    sv.video_metadata = { on_camera_subjects: [{ release_id: U(0xe1), name: "Sample Neighbor One", attached_by: USER1 }] }
    const o6 = await drive(() => open(m, { brokerageId: T1, videoId: V_STREET }, deps())) as any
    ;(m.tables.on_camera_releases ?? []).find((r: Row) => r.id === U(0xe1))!.revoked_at = "2026-12-05T12:00:00.000Z"
    const o7 = await drive(() => open(m, { brokerageId: T1, videoId: V_STREET }, deps())) as any
    check("QZ26 POSITIVE a street interview is ready once each person on camera has a release on this video (disclosed as real people with releases); a withdrawn release holds it",
      o6?.presenterOptions?.find((x: any) => x.mode === "street_talk")?.ready === true && o6.presenterOptions.find((x: any) => x.mode === "street_talk").disclosure === mvc.STUDIO_STREET_TALK_DISCLOSURE
      && o7?.presenterOptions?.find((x: any) => x.mode === "street_talk")?.ready === false && /withdrawn/.test(o7.presenterOptions.find((x: any) => x.mode === "street_talk").reason), [o6?.presenterOptions?.at(-1), o7?.presenterOptions?.at(-1)])
    const o8 = await drive(() => open(fresh(), { brokerageId: T2, videoId: V_BROAD }, deps())) as any
    const o9 = await drive(() => open(fresh({ brokerages: [] }), { brokerageId: T1, videoId: V_BROAD }, deps())) as any
    const m10 = memSupabase(studioSeed(), { refuse: { brokerages: "permission denied" } }); G.__QV.mem = m10
    const o10 = await drive(() => open(m10, { brokerageId: T1, videoId: V_BROAD }, deps())) as any
    check("QZ26 NEGATIVE TENANT-PINNED and FAIL-CLOSED: another brokerage finds no such video; an unreadable brand refuses (every frame must carry it); no brand on file refuses the plan",
      o8?.ok === false && /no such video/.test(o8.error) && o10?.ok === false && /brokerage name could not be read/.test(o10.error) && o9?.ok === true && o9.plan.ok === false, [o8, o10, o9?.plan?.refused])

    // SAVE — the revision compare-and-set.
    m = fresh()
    const cut = { presenter: { mode: "ai_stock", faceId: STOCK_FACE, voiceId: STOCK_VOICE }, hook: "Homes in Pace are selling faster", captionEdits: { "1": "Inventory in Pace is up" }, thumbnailSeconds: { vertical_9x16: 0.5 } }
    const s1 = await drive(() => save(m, { brokerageId: T1, videoId: V_BROAD, userId: USER1, expectedRevision: 0, cut }, deps())) as any
    const stored = (m.tables.ai_video_projects ?? []).find((r: Row) => r.id === V_BROAD)?.provider_metadata?.studio
    check("QZ26 POSITIVE the cut is saved ON the master (provider_metadata.studio, revision 1, who and when) — the composition and props the Director staged are untouched",
      s1?.ok === true && s1.revision === 1 && stored?.revision === 1 && stored.savedBy === USER1 && stored.hook === cut.hook && (m.tables.ai_video_projects ?? []).find((r: Row) => r.id === V_BROAD)?.provider_metadata?.composition_id === "MarketUpdateReel", s1)
    const [ra, rb] = await Promise.all([
      drive(() => save(m, { brokerageId: T1, videoId: V_BROAD, userId: USER1, expectedRevision: 1, cut: { ...cut, hook: "The first save lands first" } }, deps())),
      drive(() => save(m, { brokerageId: T1, videoId: V_BROAD, userId: USER1, expectedRevision: 1, cut: { ...cut, hook: "The second save comes later" } }, deps())),
    ]) as any[]
    const after = (m.tables.ai_video_projects ?? []).find((r: Row) => r.id === V_BROAD)?.provider_metadata?.studio
    const landed = [ra, rb].filter((r) => r?.ok), lost = [ra, rb].filter((r) => r?.ok === false && r.conflict === true)
    check("QZ26 NEGATIVE TWO RACING SAVES from the same revision: exactly one lands (revision 2), the other writes NOTHING and is told it conflicted",
      landed.length === 1 && lost.length === 1 && after?.revision === 2 && after.hook === (ra?.ok ? "The first save lands first" : "The second save comes later"), [ra, rb, after?.revision])
    const stale = await drive(() => save(m, { brokerageId: T1, videoId: V_BROAD, userId: USER1, expectedRevision: 1, cut }, deps())) as any
    check("QZ26 NEGATIVE a save from a stale revision is refused as a conflict and names both revisions", stale?.ok === false && stale.conflict === true && /now revision 2/.test(stale.error), stale)
    const fh = await drive(() => save(m, { brokerageId: T1, videoId: V_BROAD, userId: USER1, expectedRevision: 2, cut: { ...cut, hook: "Perfect for young families, no kids next door" } }, deps())) as any
    const fhCap = await drive(() => save(m, { brokerageId: T1, videoId: V_BROAD, userId: USER1, expectedRevision: 2, cut: { ...cut, captionEdits: { "0": "An exclusive neighborhood for Christian families" } } }, deps())) as any
    check("QZ26 NEGATIVE FAIR HOUSING FIRST: a hook or a corrected caption that fails the screen (lib/video/script-compliance.ts detectFairHousingRedFlags) is refused and never saved",
      fh?.ok === false && /fair-housing/.test(fh.error) && fhCap?.ok === false && /fair-housing/.test(fhCap.error) && (m.tables.ai_video_projects ?? []).find((r: Row) => r.id === V_BROAD)?.provider_metadata?.studio?.revision === 2, [fh, fhCap])
    const locked = await drive(() => save(m, { brokerageId: T1, videoId: V_LOCKED, userId: USER1, expectedRevision: 0, cut }, deps())) as any
    const other = await drive(() => save(m, { brokerageId: T2, videoId: V_BROAD, userId: USER2, expectedRevision: 2, cut }, deps())) as any
    const noLayout = await drive(() => save(m, { brokerageId: T1, videoId: V_NOLAYOUT, userId: USER1, expectedRevision: 0, cut }, deps())) as any
    check("QZ26 NEGATIVE an approved video's cut is locked; another brokerage's video is not found; a video with no studio layout has no cut to save",
      locked?.ok === false && /locked/.test(locked.error) && other?.ok === false && /no such video/.test(other.error) && noLayout?.ok === false && /not made from a studio layout/.test(noLayout.error), [locked, other, noLayout])

    // RENDER — the four frames on the ONE queue (lib/remotion/registry.ts recordRenderQueued), idempotent per revision.
    const noCut = await drive(() => renderFrames(fresh(), { brokerageId: T1, videoId: V_BROAD, userId: USER1 }, deps())) as any
    check("QZ26 NEGATIVE no saved cut → nothing is queued (the frames render from a cut a person saved)", noCut?.ok === false && /save the cut first/.test(noCut.error) && (G.__QV.mem.tables.remotion_composition_renders ?? []).length === 0, noCut)
    G.__QV.mem = m
    const q1 = await drive(() => renderFrames(m, { brokerageId: T1, videoId: V_BROAD, userId: USER1 }, deps())) as any
    const rows = (m.tables.remotion_composition_renders ?? []) as Row[]
    check("QZ26 POSITIVE the four frames are queued on the ONE render queue: entity video_project_placement (never video_project, so the master is never overwritten), one per frame, from revision 2, each carrying the presenter and its disclosure",
      q1?.ok === true && q1.queued.length === 4 && rows.length === 4 && rows.every((r) => r.entity_type === "video_project_placement" && r.entity_id === V_BROAD && r.render_status === "queued" && r.composition_id === "MarketUpdateReel" && r.input_props.studio_revision === 2 && r.input_props.presenter.disclosure === mvc.STUDIO_AI_PRESENTER_DISCLOSURE && r.agent_user_id === USER1)
      && new Set(rows.map((r) => r.input_props.placement)).size === 4, q1)
    const q2 = await drive(() => renderFrames(m, { brokerageId: T1, videoId: V_BROAD, userId: USER1 }, deps())) as any
    check("QZ26 NEGATIVE asking again queues nothing new (idempotent per frame and revision)", q2?.ok === true && q2.queued.length === 0 && q2.already.length === 4 && (m.tables.remotion_composition_renders ?? []).length === 4, q2)
    // The frames FINISH (a SIMULATED render worker): each stored file is a real MP4 of its frame's size; the reader probes it.
    const outUrl = (p: string) => `https://cdn.example.test/frames/${p}.mp4`, thumbUrl = (p: string) => `https://cdn.example.test/frames/${p}.png`
    for (const r of rows) {
      const [w, h] = RATIO_SIZE[r.input_props.placement]
      Object.assign(r, { render_status: "succeeded", output_url: outUrl(r.input_props.placement), thumbnail_url: thumbUrl(r.input_props.placement) })
      playback.serve(outUrl(r.input_props.placement), { status: 200, type: "video/mp4", bytes: simulatedMp4({ video: [w, h], durationMs: 24_000 }) })
    }
    playback.serve(outUrl("square_1x1"), { status: 404, type: "text/plain", bytes: Buffer.from("") })
    const o11 = await drive(() => open(m, { brokerageId: T1, videoId: V_BROAD }, deps())) as any
    const ready = (o11?.renders ?? []).filter((r: any) => r.state === "ready")
    check("QZ26 POSITIVE the finished frames are read back through the ONE rendition reader: playable, a sealed play link, the thumbnail file found, and the MEASURED size of each stored file matches its frame (SIMULATED files)",
      ready.length === 3 && ready.every((r: any) => /\/v\/watch\?g=/.test(r.playUrl ?? "") && /\.png$/.test(r.thumbnailUrl ?? "") && r.measured.width === RATIO_SIZE[r.placement][0] && r.measured.height === RATIO_SIZE[r.placement][1] && r.measured.seconds === 24 && r.current), o11?.renders)
    const sq = o11?.renders?.find((r: any) => r.placement === "square_1x1")
    check("QZ26 NEGATIVE a frame whose stored file is not there is NOT shown as playable — it is 'unplayable' with the reason, never a dead link", sq?.state === "unplayable" && !sq.playUrl && /HTTP 404/.test(sq.reason ?? ""), sq)
    // A new save makes the old frames NOT current; render again queues four new ones.
    const s3 = await drive(() => save(m, { brokerageId: T1, videoId: V_BROAD, userId: USER1, expectedRevision: 2, cut: { ...cut, hook: "Pace homes are selling faster" } }, deps())) as any
    const o12 = await drive(() => open(m, { brokerageId: T1, videoId: V_BROAD }, deps())) as any
    const q3 = await drive(() => renderFrames(m, { brokerageId: T1, videoId: V_BROAD, userId: USER1 }, deps())) as any
    check("QZ26 NEGATIVE a frame rendered from an older cut is labeled not current, and the next render queues all four from the new revision",
      s3?.ok && o12?.renders?.every((r: any) => r.current === false) && q3?.ok && q3.queued.length === 4 && q3.revision === 3, [o12?.renders?.map((r: any) => r.current), q3])
    const q4 = await drive(() => renderFrames(fresh(), { brokerageId: T1, videoId: V_CONTACT, userId: USER1 }, deps())) as any
    check("QZ26 NEGATIVE a contact-addressed video with no twin cannot be rendered with a stock face (refused before anything is queued)", q4?.ok === false && (G.__QV.mem.tables.remotion_composition_renders ?? []).length === 0, q4)

    // THE ZV ATTACH RACE (attachOnCameraReleaseToVideo was a read-modify-write of the whole video_metadata).
    const attach = fn(vs, "attachOnCameraReleaseToVideo")
    m = fresh(); G.__QV.mem = m
    const [aa, ab] = await Promise.all([
      drive(() => attach(m, { brokerageId: T1, videoId: V_STREET, releaseId: U(0xe1), attachedByUserId: USER1 }, { now: NOW })),
      drive(() => attach(m, { brokerageId: T1, videoId: V_STREET, releaseId: U(0xe2), attachedByUserId: USER1 }, { now: NOW })),
    ]) as any[]
    const subj = (m.tables.ai_video_projects ?? []).find((r: Row) => r.id === V_STREET)?.video_metadata?.on_camera_subjects ?? []
    check("QZ26 NEGATIVE (ZV attach race) two releases attached AT ONCE to one video both stay named on it — the later write re-reads instead of erasing the first",
      aa?.ok === true && ab?.ok === true && subj.length === 2 && new Set(subj.map((s: any) => s.release_id)).size === 2, { aa, ab, subjects: subj.map((s: any) => s.release_id) })
    const m2 = fresh(); G.__QV.mem = m2
    const seq1 = await drive(() => attach(m2, { brokerageId: T1, videoId: V_STREET, releaseId: U(0xe1), attachedByUserId: USER1 }, { now: NOW })) as any
    const seq2 = await drive(() => attach(m2, { brokerageId: T1, videoId: V_STREET, releaseId: U(0xe2), attachedByUserId: USER1 }, { now: NOW })) as any
    const seq3 = await drive(() => attach(m2, { brokerageId: T1, videoId: V_STREET, releaseId: U(0xe2), attachedByUserId: USER1 }, { now: NOW })) as any
    check("QZ26 POSITIVE CONTROL attached one after the other, both are named; attaching the same release again adds nothing", seq1?.ok && seq2?.ok && seq3?.ok && ((m2.tables.ai_video_projects ?? []).find((r: Row) => r.id === V_STREET)?.video_metadata?.on_camera_subjects ?? []).length === 2, [seq1, seq2, seq3])
  }

  // ═══ §D — the vertical chapter ═════════════════════════════════════════════════════════════════════════════════════════
  section("§D QZ26 · the presentation video's chapters get a vertical 9:16 version (asked by lane QK)")
  const vertical = fn(sr, "queueVerticalChapterVersion")
  const PRES = U(0xf1), MASTER = U(0xf2)
  const chapterProps = { sectionKey: "intro", title: "Meet your listing team", bullets: ["A plan built around your home.", "We go through every step together."], narrationScript: "Hi, I'm Dana. Here is how we will sell your home together.", captionScript: "Hi, I'm Dana. Here is how we will sell your home together.", agentName: "Dana Sample", brand: { brokerageName: "Harbor & Pine Realty (sample)", showEhoMark: true }, totalSlides: 6 }
  const chapterSeed = (over: Record<string, unknown> = {}, presOver: Record<string, unknown> = {}) => memSupabase({
    listing_presentations: [{ id: PRES, brokerage_id: T1, agent_user_id: USER1, cma_low_value: 410000, cma_mid_value: 432500, cma_high_value: 455000, net_sheet: null, ...presOver }],
    remotion_composition_renders: [{ id: MASTER, brokerage_id: T1, composition_id: "ListingSectionReel", agent_user_id: USER1, entity_type: "listing_presentation", entity_id: PRES, render_status: "succeeded", input_props: chapterProps, output_url: "https://cdn.example.test/chapter-intro.mp4", ...over }],
  })
  if (!vertical) check("QZ26 NEGATIVE a finished chapter produces its vertical 9:16 version", false, absent("queueVerticalChapterVersion"))
  else {
    const m = chapterSeed()
    const v1 = await drive(() => vertical(m, { brokerageId: T1, renderId: MASTER })) as any
    const sib = (m.tables.remotion_composition_renders ?? []).find((r: Row) => r.id !== MASTER)
    const meta = sib && fn(dm, "durationMetadata") ? dm.durationMetadata("ListingSectionReel")({ props: sib.input_props }) : null
    check("QZ26 POSITIVE a finished 16:9 chapter queues ONE 9:16 sibling from its own props (same words, same brand), and the composition's own metadata frames it 1080×1920",
      v1?.queued === true && !!sib && sib.render_status === "queued" && sib.input_props.placement === "vertical_9x16" && sib.input_props.vertical_of === MASTER && sib.input_props.narrationScript === chapterProps.narrationScript && meta?.width === 1080 && meta?.height === 1920, { v1, meta })
    check("QZ26 POSITIVE the sibling is never narrated again: its entity type keeps it out of the narration orchestrator's queued-chapter read (no second avatar or voice job)",
      sib?.entity_type === "listing_presentation_vertical" && sib.used_did_avatar === false && sib.used_voiceover === false
      && (m.tables.remotion_composition_renders ?? []).filter((r: Row) => r.entity_type === "listing_presentation" && r.entity_id === PRES && r.render_status === "queued").length === 0)
    const v2 = await drive(() => vertical(m, { brokerageId: T1, renderId: MASTER })) as any
    check("QZ26 NEGATIVE asking again queues no second vertical (idempotent per chapter)", v2?.queued === false && v2.already === sib?.id && (m.tables.remotion_composition_renders ?? []).length === 2, v2)
    const leak = chapterSeed({ input_props: { ...chapterProps, bullets: ["Homes like yours are worth about 432,500 right now."] } })
    const v3 = await drive(() => vertical(leak, { brokerageId: T1, renderId: MASTER })) as any
    check("QZ26 NEGATIVE the seller's private figure in a chapter refuses the vertical (screened again, never trusted from the queue)", v3?.queued === false && /private seller figure/.test(v3.reason) && (leak.tables.remotion_composition_renders ?? []).length === 1, v3)
    const v4 = await drive(() => vertical(chapterSeed({ render_status: "rendering" }), { brokerageId: T1, renderId: MASTER })) as any
    const v5 = await drive(() => vertical(chapterSeed(), { brokerageId: T2, renderId: MASTER })) as any
    const v6 = await drive(() => vertical(chapterSeed({ input_props: { ...chapterProps, placement: "vertical_9x16" } }), { brokerageId: T1, renderId: MASTER })) as any
    const pRefused = memSupabase({ listing_presentations: [], remotion_composition_renders: (chapterSeed().tables.remotion_composition_renders ?? []) }, { refuse: { listing_presentations: "permission denied" } })
    const v7 = await drive(() => vertical(pRefused, { brokerageId: T1, renderId: MASTER })) as any
    check("QZ26 NEGATIVE an unfinished chapter, another brokerage's chapter, a re-framed render, and an unreadable figure screen queue nothing (fail closed)",
      v4?.queued === false && /not finished/.test(v4.reason) && v5?.queued === false && /no such chapter/.test(v5.reason) && v6?.queued === false && /re-framed/.test(v6.reason) && v7?.queued === false && /could not be read/.test(v7.reason), [v4, v5, v6, v7])
  }
  const route = stripComments(raw("app/api/internal/remotion/render-composition/route.ts"))
  const wired = (src: string) => /entity_type === "listing_presentation"[\s\S]{0,400}queueVerticalChapterVersion\(svc, \{ brokerageId: row\.brokerage_id, renderId: row\.id \}\)/.test(src)
  check("QZ26 POSITIVE CONTROL the wiring finder ignores a commented-out call and sees a live one", !wired(stripComments(`// if (row.entity_type === "listing_presentation") queueVerticalChapterVersion(svc, { brokerageId: row.brokerage_id, renderId: row.id })`)) && wired(`if (row.entity_type === "listing_presentation" && x) { await queueVerticalChapterVersion(svc, { brokerageId: row.brokerage_id, renderId: row.id }) }`))
  check("QZ26 NEGATIVE the render route's post-render pass queues the vertical when a chapter master finishes (the caller, not only the producer)", wired(route))

  // ═══ §E — Z17, the artifact preview ════════════════════════════════════════════════════════════════════════════════════
  section("§E Z17 · a generic artifact's thumbnail is written, pinned to its bytes, carried by the variants and opened through the door")
  const produce = fn(ap, "produceArtifact"), approve = fn(ap, "approveArtifact"), variantsFor = fn(ap, "artifactChannelVariantsFor"), door = fn(sdu, "openDocumentReference")
  if (!produce || !approve || !variantsFor || !door || !fn(apdf, "renderBookPdf") || !SEALER) check("Z17 the artifact modules load", false, [ap?.__err, apdf?.__err, sdu?.__err])
  else {
    const BOOK = U(0x1b1), C = CONTACT1
    const uploads: Array<{ bucket: string; path: string; bytes: Uint8Array; type: string }> = []
    const host = async (_svc: any, bucket: string, path: string, bytes: Uint8Array, contentType?: string) => { uploads.push({ bucket, path, bytes, type: contentType ?? "application/pdf" }); return sdu.toDocumentRef(bucket, path) }
    const zSeed = () => memSupabase({
      brokerages: [{ id: T1, name: "Harbor & Pine Realty (sample)", primary_color: "#1f4e79", license_number: "BK000000", license_state: "FL", address: "100 Sample Pkwy", city: "Navarre", state: "FL", zip: "32566" }],
      agents: [{ id: AGENT1, user_id: USER1, brokerage_id: T1, is_active: true }],
      contacts: [{ id: C, brokerage_id: T1, agent_id: AGENT1, first_name: "Morgan", mailing_address: "88 Sample Point", mailing_city: "Navarre", mailing_state: "FL", mailing_zip: "32566", email_opt_out: false, sms_opt_out: false, direct_mail_opt_out: false }],
      contact_consent_events: [{ id: U(0x3c1), brokerage_id: T1, contact_id: C, consented: true, channels: ["email", "sms"], purposes: ["requested_information"], consent_type: "email", created_at: "2026-11-20T12:00:00.000Z" }],
      generated_documents: [],
    })
    const bookArgs = (title: string) => ({
      brokerageId: T1, kind: "book_edition", title, source: { table: "book_projects", id: BOOK }, privacyClass: "public_marketing", principalUserId: USER1, principalAgentId: AGENT1, preparedBy: USER1,
      purpose: "guide", audience: "buyers", rights: { sources: [] },
      render: () => apdf.renderBookPdf({ title, brand: { brokerageName: "Harbor & Pine Realty (sample)", agentName: "Dana Sample" }, pageSize: "letter", edition: { version: 1, dateLabel: "December 2026", copyrightYear: 2026 }, disclaimers: ["General information only."], attributions: [], chapters: [{ heading: "Getting ready", body: "Start with what the home needs to do for you, then the budget that fits it." }] }),
    })
    const m = zSeed(); G.__QV.mem = m
    const made = await drive(() => produce(bookArgs("The Calm Buyer's Guide (sample)"), { client: m, now: NOW, host })) as any
    const rec = made?.ok ? made.record : null
    const pdfUp = uploads.find((u) => /\.pdf$/.test(u.path)), pngUp = uploads.find((u) => /\.preview\.png$/.test(u.path))
    const isPng = (b?: Uint8Array) => !!b && b.length > 1000 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
    const { createHash } = await import("node:crypto")
    check("Z17 NEGATIVE the producer WRITES the thumbnail: a real PNG preview card (1200×630) stored beside the PDF in the same document bucket, its checksum and the bytes it describes on the record",
      made?.ok === true && !!pdfUp && !!pngUp && pngUp.bucket === pdfUp.bucket && pngUp.type === "image/png" && isPng(pngUp.bytes) && rec?.detail?.thumbnail_ref === sdu.toDocumentRef(pngUp.bucket, pngUp.path)
      && rec.detail.thumbnail?.source === "preview_card" && rec.detail.thumbnail.of_sha256 === rec.sha256 && rec.detail.thumbnail.width === 1200 && rec.detail.thumbnail.height === 630 && rec.detail.thumbnail.sha256 === createHash("sha256").update(pngUp.bytes).digest("hex"),
      made?.ok ? rec?.detail : made)
    const docId = made?.documentId
    const appr = await drive(() => approve({ brokerageId: T1, documentId: docId, approverUserId: USER1, approverUserType: "agent", expectSha256: rec?.sha256 }, { client: m, now: NOW, authorize: async () => ({ ok: true, basis: "principal", grant: null }), promote: async () => ({ promoted: false, note: "SIMULATED" }) })) as any
    const vr = await drive(() => variantsFor(m, { brokerageId: T1, documentId: docId, contactId: C, origin: ORIGIN, sealer: SEALER, purpose: "book", now: NOW })) as any
    const em = vr?.ok ? vr.variants.find((v: any) => v.channel === "email") : null, po = vr?.ok ? vr.variants.find((v: any) => v.channel === "portal") : null
    check("Z17 POSITIVE the approved file's email and portal variants carry the thumbnail through the document door, and the email says 'a preview' — never 'the first page' of a card",
      appr?.ok === true && /\/api\/documents\/open\?ref=.*preview\.png.*&g=/.test(decodeURIComponent(em?.thumbnail ?? "")) && po?.thumbnail === em?.thumbnail && /A preview is below/.test(em?.text ?? "") && !/first page/.test(em?.text ?? ""), { appr: appr?.ok, em: em?.text, thumb: em?.thumbnail })
    const doorDeps = { db: m, sealer: SEALER, now: () => NOW, actor: async () => ({ ok: false, reason: "unauthenticated" }), rules: {} as any,
      sign: async (bucket: string, path: string, ttl: number) => ({ ok: true, url: `https://storage.example.test/${bucket}/${path}?token=SIMULATED`, ttlSeconds: ttl }) }
    const linkParts = (u: string | null) => { try { const x = new URL(String(u)); return { ref: x.searchParams.get("ref"), g: x.searchParams.get("g") } } catch { return { ref: null, g: null } } }
    const tp = linkParts(em?.thumbnail ?? null)
    const opened = await drive(() => door(doorDeps, tp.ref, tp.g)) as any
    check("Z17 NEGATIVE THE THUMBNAIL LINK WORKS: the recipient's grant opens the preview through the document door (no session) — located on the file's own row, signed for the stored PNG",
      opened?.status === 302 && opened.kind === "generated_document" && opened.opened?.via === "share_grant" && opened.opened.rowId === docId && /\.preview\.png\?token=SIMULATED$/.test(opened.location ?? ""), opened)
    const lp = linkParts(em?.link ?? null)
    const openedPdf = await drive(() => door(doorDeps, lp.ref, lp.g)) as any
    const forged = await drive(() => door(doorDeps, tp.ref, lp.g)) as any
    check("Z17 POSITIVE CONTROL the file's own link opens the PDF, and the FILE's grant does not open the preview (each grant names one object)", openedPdf?.status === 302 && /\.pdf\?token=SIMULATED$/.test(openedPdf.location ?? "") && forged?.status === 404, [openedPdf?.status, forged?.status])
    // A newer version (new bytes, new preview); the old version's preview is never put beside the new file.
    const row = (m.tables.generated_documents ?? []).find((r: Row) => r.id === docId)!
    // The staleness case only means something if the fresh record HAD a preview that was shown;
    // without one (base) "no thumbnail" would pass vacuously.
    const hadFreshPreview = !!row?.metadata?.artifact?.detail?.thumbnail?.ref && row.metadata.artifact.detail.thumbnail.of_sha256 === row.metadata.artifact.sha256 && !!em?.thumbnail
    const staleRec = { ...row.metadata.artifact, detail: { ...row.metadata.artifact.detail, thumbnail: { ...row.metadata.artifact.detail.thumbnail, of_sha256: "f".repeat(64) } } }
    row.metadata = { ...row.metadata, artifact: staleRec }
    const vr2 = await drive(() => variantsFor(m, { brokerageId: T1, documentId: docId, contactId: C, origin: ORIGIN, sealer: SEALER, purpose: "book", now: NOW })) as any
    const em2 = vr2?.ok ? vr2.variants.find((v: any) => v.channel === "email") : null
    check("Z17 NEGATIVE a preview made from OTHER bytes is never shown beside this file: no thumbnail, and the email says only that the link opens it", hadFreshPreview && vr2?.ok && em2?.thumbnail === null && /The link opens the full document/.test(em2?.text ?? ""), [hadFreshPreview, em2])
    // A preview that cannot be drawn never fails the file; the record says why.
    const m3 = zSeed(); G.__QV.mem = m3; uploads.length = 0
    const noPreview = await drive(() => produce(bookArgs("A second sample guide"), { client: m3, now: NOW, host, rasterize: async () => { throw new Error("SIMULATED rasterizer failure") } })) as any
    check("Z17 NEGATIVE a preview that cannot be drawn never fails the file: the PDF is stored and recorded, and the record says why there is no thumbnail",
      noPreview?.ok === true && uploads.filter((u) => /\.pdf$/.test(u.path)).length === 1 && uploads.filter((u) => /\.png$/.test(u.path)).length === 0 && /SIMULATED rasterizer failure/.test(String(noPreview.record?.detail?.thumbnail_unavailable ?? "")) && !noPreview.record?.detail?.thumbnail_ref, noPreview?.record?.detail ?? noPreview)
    // The agent's private meeting copy gets none (never sent by any channel).
    const m4 = zSeed(); G.__QV.mem = m4; uploads.length = 0
    const deck = await drive(() => produce({ ...bookArgs("Meeting deck (sample)"), kind: "presentation_deck", source: { table: "listing_presentations", id: PRES }, privacyClass: "private_client", detail: { deck_audience: "agent_meeting" }, render: () => apdf.renderBookPdf({ title: "Meeting deck", brand: { brokerageName: "Harbor & Pine Realty (sample)", agentName: "Dana Sample" }, pageSize: "letter", edition: { version: 1, dateLabel: "December 2026", copyrightYear: 2026 }, disclaimers: ["x"], attributions: [], chapters: [{ heading: "One", body: "Text." }] }) }, { client: m4, now: NOW, host })) as any
    check("Z17 POSITIVE the agent's private meeting copy gets no preview (it is never sent), and nothing beside it is stored", deck?.ok === true && uploads.length === 1 && !deck.record?.detail?.thumbnail_ref, deck?.ok ? uploads.map((u) => u.path) : deck)
  }

  // ═══ §F — RA07 ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§F RA07 · rotation, learning and budget move only on readings the ad platform reported")
  const provOf = fn(decay, "readingProvenanceOf"), stamp = fn(decay, "stampReadingProvenance")
  const days = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
  if (!provOf || !stamp) check("RA07 NEGATIVE each campaign records where its readings came from (the ad platform, or a report a person imported)", false, absent("readingProvenanceOf / stampReadingProvenance"))
  else {
    const imp = stamp({ keep: 1 }, { source: "report_import", platform: "chatgpt", at: "2026-12-01T12:00:00.000Z" })
    const thenSync = stamp(imp, { source: "provider_api", platform: "chatgpt", at: "2026-12-08T12:00:00.000Z" })
    const pi = provOf(imp), ps = provOf(thenSync), pu = provOf({})
    check("RA07 POSITIVE the stamp keeps every other key; an imported newest reading is not verified; a later provider sync makes the newest verified but the window that holds the import is not",
      imp.keep === 1 && pi.newestVerified === false && /imported/.test(pi.why) && ps.newestVerified === true && ps.verifiedSince("2026-11-20T00:00:00.000Z") === false && ps.verifiedSince("2026-12-05T00:00:00.000Z") === true && pu.source === "unrecorded" && pu.newestVerified === true)
  }
  const ingest = fn(ing, "ingestAdPerformance"), importCsv = fn(gpt, "importChatgptPerformance")
  const CAMP_META = U(0x2a1), CAMP_GPT = U(0x2a2)
  if (!ingest || !importCsv) check("RA07 the ad readers load", false, [ing?.__err, gpt?.__err])
  else {
    const m = memSupabase({
      ad_campaigns: [
        { id: CAMP_META, brokerage_id: T1, platform: "meta", status: "live", campaign_name: "Spring sellers (sample)", targeting_config: { external_campaign_id: "ext-meta-1" } },
        { id: CAMP_GPT, brokerage_id: T1, platform: "chatgpt", status: "draft", campaign_name: "Ask about Pace (sample)", targeting_config: {} },
      ],
      ad_performance: [], ad_performance_history: [], ad_creative_variations: [],
    }, { stampCreatedAt: true })
    G.__QV.mem = m
    G.__QV.perf = { spend: 120, impressions: 6000, clicks: 180, leads: 6, conversions: 6, ctr: 3, costPerLead: 20, revenue: 0 }
    const r1 = await drive(() => ingest(T1, m)) as any
    const metaCfg = (m.tables.ad_campaigns ?? []).find((r: Row) => r.id === CAMP_META)?.targeting_config
    check("RA07 NEGATIVE the provider sync STAMPS its reading as the ad platform's own (performance_provenance: provider_api, the platform, when) — the stamp the rotation reads",
      r1?.ingested === 1 && metaCfg?.performance_provenance?.source === "provider_api" && metaCfg.performance_provenance.platform === "meta" && metaCfg.external_campaign_id === "ext-meta-1" && (m.tables.ad_performance_history ?? []).length === 1, { r1, metaCfg })
    const histBefore = (m.tables.ad_performance_history ?? []).length
    const csv = "Campaign,Impressions,Clicks,Spend,Conversions\nAsk about Pace,4000,90,$75.00,3\nTotal,4000,90,$75.00,3\n"
    const r2 = await drive(() => importCsv({ brokerageId: T1, campaignId: CAMP_GPT, csv, client: m })) as any
    const gptCfg = (m.tables.ad_campaigns ?? []).find((r: Row) => r.id === CAMP_GPT)?.targeting_config
    check("RA07 NEGATIVE a person's imported report lands as a reading the person can see, is STAMPED as imported, and does NOT feed the series the fatigue monitor rotates creative on",
      r2?.success === true && (m.tables.ad_performance ?? []).some((r: Row) => r.ad_campaign_id === CAMP_GPT && r.impressions === 4000) && (m.tables.ad_performance_history ?? []).length === histBefore && gptCfg?.performance_provenance?.source === "report_import" && !!gptCfg.performance_provenance.report_imported_at, { r2, gptCfg, hist: (m.tables.ad_performance_history ?? []).length })
  }
  // The fatigue refresh carries its evidence (series, sample, run) — attributed, no financial return claimed.
  const detect = fn(cfr, "detectCreativeFatigue")
  if (!detect) check("RA07 the fatigue door loads", false, cfr?.__err)
  else {
    const C1 = U(0x2b1)
    const series = [3.2, 3.0, 2.6, 2.1, 1.6, 1.2, 0.9].map((ctr, i) => ({ id: `h${i}`, brokerage_id: T1, ad_campaign_id: C1, ctr, impressions: 2000, clicks: Math.round(ctr * 20), leads: 1, captured_at: days(14 - i * 2) }))
    const m = memSupabase({ ad_performance_history: series, ad_campaigns: [{ id: C1, brokerage_id: T1, campaign_name: "Fall sellers (sample)", platform: "meta" }], ad_creative_variations: [] })
    G.__QV.mem = m; G.__QV.signals = []
    const f = await drive(() => detect({ brokerageId: T1, adCampaignId: C1, campaignName: "Fall sellers (sample)" }, m)) as any
    const sig = G.__QV.signals.find((s: any) => s.signalType === "creative_fatigue")
    const ev = sig?.payload?.evidence
    check("RA07 NEGATIVE a REAL measured decay raises the refresh WITH its evidence attributed: the provider-only series, the sample size, the days live, the opening and current CTR, in words",
      f?.flagged === true && ev?.source === "provider_api" && ev.series === "ad_performance_history" && ev.sample === 7 && ev.days_live >= 11 && ev.initial_ctr === 3.2 && ev.current_ctr === 0.9 && /fatigued/.test(ev.reason), { flagged: f?.flagged, ev })
    check("RA07 POSITIVE no assumed financial return: the refresh claims a measured CTR decay only — no revenue, ROI or return figure rides the signal", !!sig && !/revenue|roi\b|return on|\$\s*\d/i.test(JSON.stringify(sig.payload ?? {})), sig?.payload)
    const thin = memSupabase({ ad_performance_history: series.slice(0, 2), ad_creative_variations: [] }); G.__QV.mem = thin; G.__QV.signals = []
    const f2 = await drive(() => detect({ brokerageId: T1, adCampaignId: C1 }, thin)) as any
    check("RA07 POSITIVE CONTROL absent evidence, no claim: two readings raise nothing", f2?.flagged === false && G.__QV.signals.length === 0, f2)
  }
  // The learner that picks the NEXT creative to rotate in skips campaigns whose newest reading was imported.
  const loadOut = fn(fl, "loadVideoAdOutcomes")
  if (!loadOut || !stamp) check("RA07 NEGATIVE the creative learner skips imported readings", false, loadOut ? absent("stampReadingProvenance") : fl?.__err)
  else {
    const outcomeSeed = (cfg: Record<string, unknown> | null): Record<string, Row[]> => ({
      ad_creative_variations: [{ id: "cv-a", brokerage_id: T1, ad_campaign_id: "c-a", approval_status: "approved", source_marketing_asset_id: "ma-a" }],
      marketing_assets: [{ id: "ma-a", brokerage_id: T1, metadata: { video_ad: { format: "market_update", hook_angle: "value", hook: "x" } } }],
      ad_performance: [{ brokerage_id: T1, ad_campaign_id: "c-a", impressions: 5000, clicks: 150, spend: 200, leads: 8, video_plays_3s: 2000, video_thruplays: 800, link_clicks: 120 }],
      ad_campaigns: cfg ? [{ id: "c-a", brokerage_id: T1, targeting_config: cfg }] : [],
    })
    const imported = await drive(() => loadOut(memSupabase(outcomeSeed(stamp({}, { source: "report_import", platform: "chatgpt", at: days(2) }))), T1)) as any
    const synced = await drive(() => loadOut(memSupabase(outcomeSeed(stamp({}, { source: "provider_api", platform: "meta", at: days(1) }))), T1)) as any
    const refused = await drive(() => loadOut(memSupabase(outcomeSeed(null), { refuse: { ad_campaigns: "permission denied" } }), T1)) as any
    check("RA07 NEGATIVE ABSENT EVIDENCE, NO WINNER CLAIM: a campaign whose newest reading is an imported report is not scored, and the skip is SAID", imported?.ok === true && imported.rows.length === 0 && imported.notes.some((n: string) => /imported/.test(n)), imported)
    check("RA07 POSITIVE CONTROL the same campaign with the platform's own reading IS scored", synced?.ok === true && synced.rows.length === 1, synced)
    check("RA07 NEGATIVE an unreadable source record fails the read in words — never 'no imported reports'", refused?.ok === false && /unreadable/.test(String(refused.error)), refused)
  }
  // The budget loop: money follows only verified readings.
  const runLoop = fn(loop, "runAdOutcomeLoop"), learned = fn(loop, "learnedCreativeEmphasis")
  if (!runLoop || !learned || !stamp) check("RA07 NEGATIVE the budget loop moves money only on verified readings", false, runLoop ? absent("stampReadingProvenance") : loop?.__err)
  else {
    const A = U(0x2c1), B = U(0x2c2)
    const loopSeed = (bCfg: Record<string, unknown>) => memSupabase({
      ad_campaigns: [
        { id: A, brokerage_id: T1, campaign_name: "Producer (sample)", status: "live", daily_budget: 40, targeting_config: stamp({}, { source: "provider_api", platform: "meta", at: days(1) }) },
        { id: B, brokerage_id: T1, campaign_name: "Lagging (sample)", status: "live", daily_budget: 40, targeting_config: bCfg },
      ],
      // PIN MOVED (wave 159 round QZ, lane YE): the readings were 3 days old. A reading older than 48 hours is stale and the
      // rebalance never acts on it (OI-P10-7; test:wave159-xg section ST), so this control — about imported reports, not
      // staleness — reads them a day old.
      ad_performance: [
        { brokerage_id: T1, ad_campaign_id: A, spend: 500, leads: 40, clicks: 400, captured_at: days(1) },
        { brokerage_id: T1, ad_campaign_id: B, spend: 500, leads: 5, clicks: 400, captured_at: days(1) },
      ],
      manager_signals: [],
    })
    G.__QV.signals = []
    const both = await drive(() => runLoop(loopSeed(stamp({}, { source: "provider_api", platform: "meta", at: days(1) })))) as any
    const sigBoth = G.__QV.signals.filter((s: any) => s.signalType === "budget_rebalance").length
    G.__QV.signals = []
    const withImport = await drive(() => runLoop(loopSeed(stamp({}, { source: "report_import", platform: "chatgpt", at: days(5) })))) as any
    const sigImport = G.__QV.signals.filter((s: any) => s.signalType === "budget_rebalance").length
    check("RA07 POSITIVE CONTROL two campaigns with the platform's own readings and an 8× CPL gap → one GATED rebalance proposal (a person approves; nothing moves here)", both?.rebalancesProposed === 1 && sigBoth === 1, { both, sigBoth })
    check("RA07 NEGATIVE the same gap where one campaign's window holds a person's imported report → NO rebalance (money never moves on a CSV)", withImport?.rebalancesProposed === 0 && sigImport === 0, { withImport, sigImport })
    // The learner reads the campaigns INSIDE the tenant; a refused read is no winner.
    const CR1 = U(0x2d1), CR2 = U(0x2d2), K = U(0x2d3)
    const learnSeed = { ad_performance_history: [
        { brokerage_id: T1, ad_creative_id: CR1, ad_campaign_id: K, impressions: 3000, clicks: 150, leads: 12, cost_per_lead: 10, captured_at: days(5) },
        { brokerage_id: T1, ad_creative_id: CR2, ad_campaign_id: K, impressions: 3000, clicks: 45, leads: 2, cost_per_lead: 40, captured_at: days(5) },
      ],
      ad_creative_variations: [{ id: CR1, variation_name: "Ask-first hook", headline: "What is your home worth now?", primary_text: "x" }, { id: CR2, variation_name: "Logo-first", headline: "Harbor & Pine", primary_text: "y" }],
      ad_campaigns: [{ id: K, brokerage_id: T1, agent_user_id: USER1, team_id: null }] }
    const win = await drive(() => learned(memSupabase(learnSeed), T1, { agentUserId: USER1 })) as any
    const noWin = await drive(() => learned(memSupabase(learnSeed, { refuse: { ad_campaigns: "permission denied" } }), T1, { agentUserId: USER1 })) as any
    check("RA07 POSITIVE CONTROL a gated winner on the agent's own campaigns is learned at the AGENT scope (whose evidence is named)", win?.arm === "Ask-first hook" && win.scope === "agent", win)
    check("RA07 NEGATIVE an unreadable campaign record claims NO winner (it fell through to a brokerage-wide claim)", noWin === null, noWin)
  }

  // ═══ no side effects ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("no network, no model, no provider, no spend")
  console.log(`  · ${G.__QV.fetches} network attempts, ${G.__QV.models} model calls, ${G.__QV.envelopes} budget-envelope requests (each refused), ${G.__QV.receipts.length} ledger receipts — all counted stubs`)
  check("nothing reached the network (no D-ID, ElevenLabs, Simli, ad account or post)", G.__QV.fetches === 0, G.__QV.fetches)

  // The verdict, the counts, then the blind spots (the lane contract).
  console.log(`\n${failed === 0 ? "WAVE159_QV_PASS" : "WAVE159_QV_FAIL"}`)
  console.log(`${passed} passed, ${failed} failed`)
  if (fails.length) console.log(`FAILED:\n  - ${fails.join("\n  - ")}`)
  console.log(`BLIND SPOTS (published):
  - SIMULATED throughout: in-memory Supabase (no CHECK, no RLS, no trigger), SIMULATED MP4 / PNG files for the playback probe, a
    SIMULATED render worker (rows marked succeeded by the proof), a SIMULATED ad connector, no D-ID / ElevenLabs / Simli / ad account.
  - The TWIN's grant is a fixture through the studio's grant seam; the STOCK presenter is judged by the REAL checkTwinGrant. The
    twin's own grant rules are other guards' proofs (wave159-y8 / speech-route).
  - The four frames are proven as the plan, the queue rows and the stored files' MEASURED sizes; the pixels are the RENDERED
    evidence in the lane report (one Chromium, outside this guard). No composition burns the AI-presenter disclosure into the frame
    yet: it rides the render props and is shown beside the player (OPEN).
  - The two racing saves / attaches interleave on the in-memory client's promise order; the live database's row lock is not
    exercised (the compare-and-set predicate is what is proven).
  - RA07: a campaign with NO provenance stamp (every reading before this wave) is treated as the provider sync's; a report imported
    before this wave left no stamp, and its old history point ages out of the 21-day fatigue window. ad_performance rows carry no
    source column: the campaign's stamp is the record.
  - The vertical chapter is queued; nothing delivers it yet (lane QK's section drip — OPEN).
  - Z17: the preview is a CARD drawn from the version's record (title, kind, pages, paper, the tenant's name and color), not a raster
    of page one — this runtime has no PDF rasterizer. The SMS and mail variants carry no thumbnail by design.`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\nWAVE159_QV_FAIL\n${passed} passed, ${failed + 1} failed`); process.exit(1) })
