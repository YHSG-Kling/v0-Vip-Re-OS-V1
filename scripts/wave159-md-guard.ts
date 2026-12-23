#!/usr/bin/env tsx
/**
 * scripts/wave159-md-guard.ts — wave 159 (Dec 23), lane MD (npm key `test:wave159-md`). Gates Z14 / QZ24 and Z17 / QZ26.
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * MEDIA, DRIVEN. Every door below is the REAL exported product door over scripts/in-memory-supabase.ts; the renderer, the bundle,
 * Chromium, ffmpeg and the media host are counted stubs (no Lambda, no Chromium, no storage write, no post). Evidence tier:
 * code-simulated. Nothing here calls a provider.
 *
 *   §A  Z14 / QZ24 — a presentation chapter's 16:9 master and its queued 9:16 rendition run through the CANONICAL render path
 *       (app/api/internal/remotion/render-composition/route.ts POST: claim → registry → tier → content contract → voice gate →
 *       cache probe → bundle → selectComposition/renderMedia → lib/remotion/render-coordinator.ts finalize → the library capture),
 *       with an injected renderer whose selectComposition asks the composition's OWN calculateMetadata (lib/video/duration-model.ts
 *       durationMetadata — what remotion/Root.tsx mounts) for the frame. The master's success queues the vertical; the vertical's
 *       success stores its library row with the frame it was rendered to and registers it on the master's `variants`.
 *   §B  Z17 / QZ26 — the non-video variants: the thumbnail, the short link and the SOCIAL variant of an image, a PDF and a carousel
 *       (lib/video/media-variant-contract.ts planNonVideoSocialVariant, and the PDF door lib/documents/artifact-producer.ts
 *       artifactSocialVariantFor DRIVEN over the database, its preview opened through the document door's own grant).
 *   §C  Z17 / QZ26 — the AI presenter's disclosure BURNED INTO THE FRAME: the composition is rendered to its element tree
 *       (react-dom/server over a counted `remotion` stub) and the disclosure is read out of the composed overlay layer, not a prop.
 *
 * RED AT BASE: W159MD_ROOT=<base tree> runs the same checks there; the rendition link, the social variant and the burned-in line do
 * not exist, so the NEGATIVES and the (RED AT BASE) POSITIVES go red with the reason.
 */
import { registerHooks } from "node:module"
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159MD_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 120)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const has = (f: string) => existsSync(join(ROOT, f))
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) && !statSync(p).isDirectory() ? readFileSync(p, "utf8") : "" }

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__MD = {
  mem: null as MemClient | null, fetches: 0, signals: [] as any[], hosted: [] as Array<{ path: string; bytes: number; type: string; bucket: string }>,
  selected: [] as Array<{ id: string; width: number; height: number; placement: unknown }>, rendered: [] as Array<{ id: string; width: number; height: number }>,
  stills: [] as Array<{ id: string; width: number; height: number }>, durationMetadata: null as any,
  frame: 0, config: { width: 1080, height: 1920, fps: 30, durationInFrames: 900 },
}
const S = "globalThis.__MD"
G.fetch = async (u: unknown) => { G.__MD.fetches++; throw new Error(`SIMULATED: no network in the MD guard (${String(u)})`) }
// The renderer: selectComposition asks the composition's OWN calculateMetadata (durationMetadata, set below from ROOT) for its
// frame — the hook remotion/Root.tsx mounts — so the geometry the stub hands renderMedia is the geometry the real renderer picks.
const RENDERER = `
  export async function selectComposition({ id, inputProps }) {
    const g = (${S}.geometry ?? {})[id] ?? { width: 1920, height: 1080, fps: 30, duration_frames: 300 }
    const meta = ${S}.durationMetadata ? ${S}.durationMetadata(id)({ props: inputProps ?? {} }) : {}
    const c = { id, width: meta.width ?? g.width, height: meta.height ?? g.height, fps: g.fps, durationInFrames: meta.durationInFrames ?? g.duration_frames }
    ${S}.selected.push({ id, width: c.width, height: c.height, placement: (inputProps ?? {}).placement ?? null })
    return c
  }
  export async function renderMedia({ composition, outputLocation }) {
    ${S}.rendered.push({ id: composition.id, width: composition.width, height: composition.height })
    const fs = await import("node:fs"); fs.writeFileSync(outputLocation, Buffer.from("SIMULATED-MP4-" + composition.id + "-" + composition.width + "x" + composition.height))
  }
  export async function renderStill({ composition, output }) {
    ${S}.stills.push({ id: composition.id, width: composition.width, height: composition.height })
    const fs = await import("node:fs"); fs.writeFileSync(output, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  }`
const MEDIA_HOST = `
  export const RENDER_MEDIA_BUCKET = "video-assets"
  export const PRIVATE_PRESENTATION_COMPOSITIONS = Object.freeze(["CMAReel"])
  export function renderHostBucketFor(p){ return p && p.contact_id ? "personal-videos" : "video-assets" }
  export function renderHostBucketForPresentation(entityType, compositionId, fallback){ return compositionId === "CMAReel" && entityType === "listing_presentation" ? "personal-videos" : fallback }
  export async function hostRenderedMedia(svc, path, bytes, type, bucket){ ${S}.hosted.push({ path, bytes: bytes.length, type, bucket: bucket ?? "video-assets" }); return "https://media.example.test/" + (bucket ?? "video-assets") + "/" + path }`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.mem }`,
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.mem }`,
  "@remotion/renderer": RENDERER,
  "@/lib/remotion/bundle-cache": `export async function getBundle(){ return "SIMULATED-bundle" }`,
  "@/lib/remotion/chromium-executable": "export async function resolveChromiumExecutable(){ return undefined }",
  // The delivery spec is ffmpeg / encoder options only; the voice gate at the door is proven by test:wave159-v (this chapter stages no voice).
  "@/lib/video/stitch-graph": "export const DELIVERY_RENDER_OPTIONS = {}",
  // Lane MD2: + the face door beside the voice door (this chapter shows no avatar; test:wave159-md2 drives the real one).
  "@/lib/video/reel-voiceover": "export async function stagedVoiceoverRefusal(){ return null }\nexport async function stagedLikenessRefusal(){ return null }",
  "@/lib/kernel/manager-signals": `export async function publishManagerSignal(sig){ ${S}.signals.push(sig); return { signalId: "sig-" + ${S}.signals.length } }`,
  "@/lib/video/composite-attribution": `export async function concatIntroOutro(){ throw new Error("SIMULATED: no bookend in the MD guard") }`,
  "@/lib/remotion/media-host": MEDIA_HOST,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){}",
}
// Leaves reached by RELATIVE specifier inside lib/remotion (ffmpeg, the stock library, storage) — matched on the resolved path.
const BY_PATH: Record<string, string> = {
  "/lib/remotion/media-host.ts": MEDIA_HOST,
  "/lib/remotion/stock-pick.ts": "export async function pickStockAsset(){ return null }",
  "/lib/remotion/music-mixer.ts": `export async function mixBackgroundMusic(i){ return { ok: false, outputBuffer: i.videoBuffer, ducked: false, error: "SIMULATED" } }
    export async function masterAudioLoudness(i){ return { ok: true, outputBuffer: i.videoBuffer } }
    export function ffmpegAvailable(){ return false } export async function runFfmpeg(){ throw new Error("SIMULATED") }
    export async function measurePodcastAudio(){ return { ok: false } } export async function measureTvSpotFile(){ return { ok: false } }`,
  "/lib/remotion/voiceover-mixer.ts": `export async function mixNarrationVoiceover(i){ return { ok: false, outputBuffer: i.videoBuffer, error: "SIMULATED" } }`,
}
// The composition runtime for §C: a counted `remotion` whose hooks read the frame and the frame size this proof sets.
const REMOTION = `
  import React from "react"
  export const useCurrentFrame = () => ${S}.frame
  export const useVideoConfig = () => ${S}.config
  export function interpolate(x, input, output, o = {}) {
    const [a, b] = input, [c, d] = output
    let t = b === a ? 1 : (x - a) / (b - a)
    if ((o.extrapolateLeft === "clamp" && t < 0)) t = 0
    if ((o.extrapolateRight === "clamp" && t > 1)) t = 1
    return c + (d - c) * t
  }
  export const spring = () => 1
  export const Easing = { bezier: () => (t) => t, inOut: (f) => f, out: (f) => f, in: (f) => f, ease: (t) => t, cubic: (t) => t, linear: (t) => t }
  export const AbsoluteFill = ({ children, style }) => React.createElement("div", { "data-layer": "fill", style }, children)
  export const Sequence = ({ from = 0, durationInFrames = Infinity, children }) => (${S}.frame >= from && ${S}.frame < from + durationInFrames ? React.createElement("section", { "data-seq": from }, children) : null)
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
const REMOTION_MEDIA = `export const Audio = () => null; export const Video = (p) => null`
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  const bases = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (spec === "remotion") return { url: dataUrl(REMOTION.replace('import React from "react"', `import React from ${JSON.stringify(pathToFileURL(join(process.cwd(), "node_modules/react/index.js")).href)}`)), shortCircuit: true }
    if (spec === "@remotion/media") return { url: dataUrl(REMOTION_MEDIA), shortCircuit: true }
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    const r = aliased ? next(pathToFileURL(aliased).href, ctx) : next(spec, ctx)
    const u = String(r?.url ?? "")
    for (const [suffix, code] of Object.entries(BY_PATH)) if (u.startsWith("file:") && u.endsWith(suffix)) return { url: dataUrl(code), shortCircuit: true }
    return r
  },
})
const REAL = { warn: console.warn, error: console.error, log: console.log, info: console.info }
let quietDepth = 0
const quiet = async <T = any>(fn: () => Promise<T> | T): Promise<T> => {
  if (process.env.W159MD_DEBUG) return fn()
  if (quietDepth++ === 0) { console.warn = () => {}; console.error = () => {}; console.log = () => {}; console.info = () => {} }
  try { return await fn() } finally { if (--quietDepth === 0) { console.warn = REAL.warn; console.error = REAL.error; console.log = REAL.log; console.info = REAL.info } }
}
async function drive<T = any>(f: () => Promise<T> | T): Promise<T | { __threw: string }> {
  try { return await quiet(f) } catch (e) { return { __threw: String((e as Error)?.stack ?? (e as Error)?.message ?? e).slice(0, 500) } }
}
const load = async (p: string): Promise<any> => { if (!has(p)) return { __err: `${p} does not exist in ${ROOT}` }; try { return await quiet(() => import(pathToFileURL(join(ROOT, p)).href)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 400) } } }
const fn = (m: any, k: string) => (typeof m?.[k] === "function" ? m[k] : null)

// ── fixtures (all SIMULATED; every name is fake) ────────────────────────────────────────────────────────────────────────────
const U = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`
const T1 = U(0xa1), T2 = U(0xa2), AGENT_USER = U(0xa11), PRES = U(0xa21), MASTER = U(0xa31)
const ORIGIN = "https://app.example.test"
const NOW = new Date("2026-12-23T15:00:00.000Z")

async function main() {
  console.log(`wave159-md-guard — ROOT=${ROOT}`)
  process.env.SECRETS_ENCRYPTION_KEY = process.env.SECRETS_ENCRYPTION_KEY || "wave159-md-guard-test-key-not-a-secret"
  process.env.CRON_SECRET = "wave159-md-guard-cron-secret-not-a-secret"

  // ═══ §A ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§A Z14 / QZ24 — the chapter's 9:16 rendition completes through the canonical render path and is stored as the master's variant")
  const geo = await load("lib/remotion/composition-geometry.ts"), dm = await load("lib/video/duration-model.ts")
  G.__MD.geometry = geo.COMPOSITION_GEOMETRY ?? {}
  G.__MD.durationMetadata = fn(dm, "durationMetadata")
  const route = await load("app/api/internal/remotion/render-composition/route.ts")
  const capture = await load("lib/marketing/capture-render-asset.ts")
  check("[load] the render route, the composition geometry, the duration model and the library capture load from ROOT",
    typeof route.POST === "function" && !!geo.COMPOSITION_GEOMETRY && typeof G.__MD.durationMetadata === "function" && typeof capture.captureRenderAsMarketingAsset === "function",
    { route: route.__err ?? typeof route.POST, dm: dm.__err, capture: capture.__err })
  const reg = (id: string, over: Row = {}): Row => ({ composition_id: id, ...(geo.COMPOSITION_GEOMETRY?.[id] ?? {}), is_active: true, tier_access: ["solo_agent", "team", "brokerage", "multi_location", "platform"], requires_did_avatar: false, requires_voiceover: false, supports_bookends: false, stock_intro_category: null, stock_outro_category: null, thumbnail_composition_id: null, orientation: "landscape", category: "presentation", ...over })
  const CHAPTER_PROPS = {
    title: "What buyers in Pace are doing", bullets: ["Homes near the bay are going under contract in about three weeks", "Buyers are asking for move-in ready homes", "Spring brings the most showings"],
    agentName: "Sample Agent", sectionKey: "market", slideNumber: 2, totalSlides: 6,
    brand: { primaryColor: "#1f4e79", accentColor: "#d4a017", brokerageName: "Harbor & Pine Realty (sample)" },
    thumbnail_props: { title: "What buyers in Pace are doing", subtitle: "Your market, chapter 2", agentName: "Sample Agent", seoHint: "A short chapter on how buyers in Pace are moving this season." },
  }
  const worldA = (over: Record<string, Row[]> = {}) => memSupabase({
    remotion_compositions: [reg("ListingSectionReel", { thumbnail_composition_id: "VideoCoverThumb" }), reg("VideoCoverThumb", { category: "thumbnail" })],
    brokerages: [{ id: T1, name: "Harbor & Pine Realty (sample)", plan_tier: "brokerage" }, { id: T2, name: "Cove Street Homes (sample)", plan_tier: "brokerage" }],
    listing_presentations: [{ id: PRES, brokerage_id: T1, cma_low_value: 401000, cma_mid_value: 427500, cma_high_value: 452000, net_sheet: { net_to_seller: 318250 } }],
    remotion_composition_renders: [{ id: MASTER, brokerage_id: T1, composition_id: "ListingSectionReel", agent_user_id: AGENT_USER, entity_type: "listing_presentation", entity_id: PRES, render_status: "queued", input_props: CHAPTER_PROPS, used_did_avatar: false, used_voiceover: false, scope_type: "agent", scope_id: AGENT_USER, requested_via: "cron", is_published: false, retry_count: 0 }],
    marketing_assets: [], narration_cache: [], stock_assets: [],
    ...over,
  }, { uuidIds: true })
  const post = (renderId: string) => drive(async () => {
    const r: Response = await route.POST(new Request(`${ORIGIN}/api/internal/remotion/render-composition`, { method: "POST", headers: { authorization: `Bearer ${process.env.CRON_SECRET}`, "content-type": "application/json" }, body: JSON.stringify({ render_id: renderId }) }) as any)
    return { status: r.status, body: await r.json() }
  })
  const rr = (m: MemClient, id: string) => (m.tables.remotion_composition_renders ?? []).find((r) => r.id === id)
  // POSITIVE CONTROL — the geometry reader the injected renderer consults is the composition's own calculateMetadata, and it tells
  // the registered 16:9 frame from the 9:16 one (a reader that ignored the placement would report 1920×1080 for both).
  const meta16 = G.__MD.durationMetadata?.("ListingSectionReel")({ props: CHAPTER_PROPS }) ?? {}
  const meta916 = G.__MD.durationMetadata?.("ListingSectionReel")({ props: { ...CHAPTER_PROPS, placement: "vertical_9x16" } }) ?? {}
  check("Z14 POSITIVE CONTROL the renderer's frame comes from ListingSectionReel's own calculateMetadata: no placement keeps the registered 1920×1080, the vertical placement re-frames to 1080×1920",
    meta16.width === undefined && geo.COMPOSITION_GEOMETRY?.ListingSectionReel?.width === 1920 && meta916.width === 1080 && meta916.height === 1920 && /calculateMetadata=\{durationMetadata\("ListingSectionReel"\)\}/.test(raw("remotion/Root.tsx")),
    { meta16, meta916 })

  if (typeof route.POST === "function") {
    const mA = worldA(); G.__MD.mem = mA; G.__MD.selected = []; G.__MD.rendered = []; G.__MD.hosted = []; G.__MD.stills = []
    const r1 = await post(MASTER) as any
    const master = rr(mA, MASTER)
    const vrow = (mA.tables.remotion_composition_renders ?? []).find((r) => r.entity_type === "listing_presentation_vertical")
    check("Z14 POSITIVE the 16:9 MASTER renders through the canonical route (claimed, rendered 1920×1080, finalized, hosted) and its success QUEUES the 9:16 rendition from its own props",
      r1?.status === 200 && r1.body?.ok === true && master?.render_status === "succeeded" && /^https:\/\/media\.example\.test\//.test(String(master?.output_url ?? ""))
        && G.__MD.rendered[0]?.width === 1920 && G.__MD.rendered[0]?.height === 1080
        && vrow?.render_status === "queued" && vrow?.input_props?.placement === "vertical_9x16" && vrow?.input_props?.vertical_of === MASTER && vrow?.composition_id === "ListingSectionReel",
      { r1, master: master && { status: master.render_status, err: master.error_message, url: master.output_url }, rendered: G.__MD.rendered, vrow: vrow && { status: vrow.render_status, props: Object.keys(vrow.input_props ?? {}) } })
    const masterAsset = (mA.tables.marketing_assets ?? []).find((a) => a.source_id === MASTER)
    check("Z14 POSITIVE the master's library row is stored (marketing_assets, a video, approved, at its tenant)",
      masterAsset?.asset_type === "video" && masterAsset?.brokerage_id === T1 && masterAsset?.approval_status === "approved", masterAsset)
    G.__MD.selected = []; G.__MD.rendered = []
    const VID = String(vrow?.id ?? "")
    const r2 = VID ? await post(VID) as any : null
    const vert = rr(mA, VID)
    check("Z14 POSITIVE the QUEUED 9:16 rendition COMPLETES through the same canonical route (already true at base — the path the rendition rides): the injected renderer is handed the 1080×1920 frame the composition picks, and the row is succeeded with its hosted file and card",
      r2?.status === 200 && r2.body?.ok === true && vert?.render_status === "succeeded" && G.__MD.selected[0]?.placement === "vertical_9x16" && G.__MD.rendered[0]?.width === 1080 && G.__MD.rendered[0]?.height === 1920
        && /ListingSectionReel\/.+\.mp4$/.test(String(vert?.output_url ?? "")) && !!vert?.thumbnail_url,
      { r2, vert: vert && { status: vert.render_status, err: vert.error_message, url: vert.output_url, thumb: vert.thumbnail_url }, selected: G.__MD.selected, rendered: G.__MD.rendered })
    const vAsset = (mA.tables.marketing_assets ?? []).find((a) => a.source_id === VID)
    check("Z14 POSITIVE (RED AT BASE) the rendition's STORED VARIANT ROW names its frame from the one placement table: 9:16, 1080×1920, and the master it is a version of",
      vAsset?.asset_type === "video" && vAsset?.metadata?.placement === "vertical_9x16" && vAsset?.metadata?.ratio === "9:16" && vAsset?.metadata?.width === 1080 && vAsset?.metadata?.height === 1920
        && vAsset?.metadata?.variant_of_render_id === MASTER && (vAsset?.tags ?? []).includes("vertical_9x16"), vAsset)
    const linked = (mA.tables.marketing_assets ?? []).find((a) => a.source_id === MASTER)
    const entry = (Array.isArray(linked?.variants) ? linked!.variants : [])[0]
    check("Z14 POSITIVE (RED AT BASE) the rendition is REGISTERED on the master's library row: one `variants` entry with its frame, its render, its asset and its file",
      Array.isArray(linked?.variants) && linked!.variants.length === 1 && entry?.placement === "vertical_9x16" && entry?.width === 1080 && entry?.height === 1920 && entry?.render_id === VID && entry?.asset_id === vAsset?.id && entry?.url === vert?.output_url && entry?.thumbnail_url === (vAsset?.thumbnail_url ?? null),
      linked?.variants)
    check("Z14 NEGATIVE the rendition's success queues NOTHING further (a re-framed version is never the master of another), and the master is never re-rendered",
      (mA.tables.remotion_composition_renders ?? []).length === 2 && G.__MD.rendered.length === 1, (mA.tables.remotion_composition_renders ?? []).map((r) => `${r.entity_type}:${r.render_status}`))
    const again = await drive(() => capture.captureRenderAsMarketingAsset(VID, mA)) as any
    check("Z14 NEGATIVE capturing the rendition AGAIN is idempotent: the same library row, and the master still lists it once",
      again?.ok === true && again.assetId === vAsset?.id && (mA.tables.marketing_assets ?? []).filter((a) => a.source_id === VID).length === 1 && linked!.variants.length === 1, again)

    // The master has no library row at this tenant — another tenant's row with the same source is not it.
    const mB = worldA({
      remotion_composition_renders: [{ id: "vr-orphan", brokerage_id: T1, composition_id: "ListingSectionReel", agent_user_id: AGENT_USER, entity_type: "listing_presentation_vertical", entity_id: PRES, render_status: "succeeded", output_url: "https://media.example.test/video-assets/v.mp4", thumbnail_url: "https://media.example.test/video-assets/v-thumb.png", input_props: { ...CHAPTER_PROPS, placement: "vertical_9x16", vertical_of: MASTER }, used_did_avatar: false, scope_type: "agent" }],
      marketing_assets: [{ id: "ma-other-tenant", brokerage_id: T2, source_table: "remotion_composition_renders", source_id: MASTER, asset_type: "video", variants: [] }],
    })
    const orphan = await drive(() => capture.captureRenderAsMarketingAsset("vr-orphan", mB)) as any
    check("Z14 NEGATIVE a rendition whose master has NO library row at THIS tenant is stored but says it is NOT registered (another tenant's row with the same source is never written)",
      orphan?.ok === true && orphan.variant?.linked === false && /no library row at this brokerage/.test(orphan.variant?.reason ?? "") && (mB.tables.marketing_assets.find((a) => a.id === "ma-other-tenant")?.variants ?? []).length === 0, orphan)
    const plain = await drive(() => capture.captureRenderAsMarketingAsset(MASTER, worldA({ remotion_composition_renders: [{ ...rr(mA, MASTER)! }], marketing_assets: [] }))) as any
    check("Z14 NEGATIVE a render that names no placement (the 16:9 master itself) records no frame and registers nothing",
      plain?.ok === true && plain.variant === undefined, plain)
  } else check("Z14 the render route exports POST", false, route.__err)

  // ═══ §B ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§B Z17 / QZ26 — thumbnails, short links and the SOCIAL variant of an image, a PDF and a carousel")
  const mvc = await load("lib/video/media-variant-contract.ts")
  const plan = fn(mvc, "planNonVideoSocialVariant"), short = fn(mvc, "shortLinkVerdict"), thumbOf = fn(mvc, "nonVideoThumbnail")
  if (!plan || !short || !thumbOf) check("Z17 NEGATIVE (RED AT BASE) the non-video social variant, its thumbnail and its short link exist (absent at base: a non-video artifact had no social variant, no thumbnail rule and no short link)", false, mvc.__err ?? "absent")
  else {
    const LEGAL = { brokerageName: "Harbor & Pine Realty (sample)", licenseLine: "License #BK3012345 (FL)" }
    const QR = { slug: "pace-spring-guide", scanUrl: `${ORIGIN}/qr/pace-spring-guide`, targetUrl: `${ORIGIN}/l/pace-spring-guide`, active: true }
    const img = (n: number, w = 1080, h = 1350) => ({ url: `https://media.example.test/video-assets/compositions/${T1}/CarouselSlide/slide-${n}.png`, width: w, height: h })
    const IMAGE = { kind: "image", title: "Spring in Pace", privacyClass: "public_marketing", released: true, media: [img(1, 2625, 3375)] }
    const CAROUSEL = { kind: "carousel", title: "Five things buyers ask in Pace", privacyClass: "public_marketing", released: true, media: [img(1), img(2), img(3)] }
    const PDF = { kind: "pdf", title: "The Pace spring buyer's guide", privacyClass: "public_marketing", released: true, sha256: "a".repeat(64), media: [{ url: "docref://generated-documents/x.pdf", mime: "application/pdf" }], preview: { url: `${ORIGIN}/api/documents/open?ref=x&g=sealed`, mime: "image/png", width: 1200, height: 630, ofSha256: "a".repeat(64) } }
    const go = (artifact: any, o: Record<string, unknown> = {}) => plan({ artifact, origin: ORIGIN, shortLink: QR, legal: LEGAL, ...o })
    const pi = go(IMAGE), pc = go(CAROUSEL), pp = go(PDF)
    check("Z17 POSITIVE (RED AT BASE) an IMAGE, a CAROUSEL and a PDF each get a SOCIAL variant: an export handoff carrying the picture(s), the thumbnail, the short link and the legal lines",
      [pi, pc, pp].every((p: any) => p.ok && p.variant.channel === "social" && p.variant.route === "export_handoff" && p.variant.shortLink === `${ORIGIN}/qr/pace-spring-guide` && p.variant.legal.every((l: string) => p.variant.caption.includes(l)) && /License #BK3012345 \(FL\)/.test(p.variant.caption) && /Equal Housing Opportunity/.test(p.variant.caption)),
      [pi, pc, pp].map((p: any) => (p.ok ? p.variant.caption : p.refused)))
    check("Z17 POSITIVE THUMBNAILS for every non-video kind: the image is its own, the carousel's is its first slide (all three slides ride), the PDF's is its PNG preview pinned to its bytes (the PDF itself never rides)",
      pi.ok && pi.variant.thumbnail === IMAGE.media[0].url && pi.variant.thumbnailSource === "the_image" && pc.ok && pc.variant.thumbnail === CAROUSEL.media[0].url && pc.variant.media.length === 3 && pc.variant.thumbnailSource === "first_slide"
        && pp.ok && pp.variant.thumbnail === PDF.preview.url && pp.variant.media.join() === PDF.preview.url && pp.variant.thumbnailSource === "preview_image" && /Read it here: https:\/\/app\.example\.test\/qr\/pace-spring-guide/.test(pp.variant.caption),
      { pi: pi.ok && pi.variant, pc: pc.ok && pc.variant.media, pp: pp.ok && pp.variant.media })
    const priv = go({ ...PDF, privacyClass: "private_client" }), draft = go({ ...IMAGE, released: false })
    check("Z17 NEGATIVE a PRIVATE file (addressed to a person) and an UNRELEASED one are never posted — refused with the reason",
      !priv.ok && priv.refused.some((r: string) => /only a public marketing file/.test(r)) && !draft.ok && draft.refused.some((r: string) => /not released/.test(r)), [priv, draft])
    const noLink = go(PDF, { shortLink: null }), imgNoLink = go(IMAGE, { shortLink: null })
    check("Z17 NEGATIVE a PDF with NO short link is refused (a PDF cannot ride a post); an image may go without one",
      !noLink.ok && noLink.refused.some((r: string) => /needs its short link/.test(r)) && imgNoLink.ok && imgNoLink.variant.shortLink === null, [noLink, imgNoLink.ok])
    const door = go(IMAGE, { shortLink: { ...QR, scanUrl: `${ORIGIN}/api/documents/open?ref=x&g=sealed` } }), storage = go(IMAGE, { shortLink: { ...QR, scanUrl: "https://hrv.example.supabase.co/storage/v1/object/public/video-assets/x.png" } })
    const foreign = go(IMAGE, { shortLink: { ...QR, scanUrl: `https://elsewhere.example.test/qr/${QR.slug}` } }), retired = go(IMAGE, { shortLink: { ...QR, active: false } }), wrongSlug = go(IMAGE, { shortLink: { ...QR, scanUrl: `${ORIGIN}/qr/another-code` } })
    check("Z17 NEGATIVE the SHORT LINK of a public post is never a person's door link, a raw storage address, another site, a retired code or another code's landing",
      [door, storage, foreign, retired, wrongSlug].every((p: any) => !p.ok) && /names one recipient/.test(door.refused.join()) && /raw storage/.test(storage.refused.join()) && /own address/.test(foreign.refused.join()) && /retired/.test(retired.refused.join()) && /not this file's QR landing/.test(wrongSlug.refused.join()),
      [door, storage, foreign, retired, wrongSlug].map((p: any) => p.refused))
    check("Z17 POSITIVE CONTROL the short-link finder accepts the file's own landing and still sees a door link when the grant rides a different path",
      short(ORIGIN, QR).ok === true && short(ORIGIN, { ...QR, scanUrl: `${ORIGIN}/qr/pace-spring-guide?g=sealed` }).ok === false)
    const mixed = go({ ...CAROUSEL, media: [img(1), img(2, 1080, 1080), img(3)] }), one = go({ ...CAROUSEL, media: [img(1)] }), svg = go({ ...IMAGE, media: [{ url: "https://media.example.test/x.svg" }] }), stale = go({ ...PDF, preview: { ...PDF.preview, ofSha256: "b".repeat(64) } }), vecPrev = go({ ...PDF, preview: { ...PDF.preview, mime: "image/svg+xml" } })
    check("Z17 NEGATIVE a thumbnail is never guessed: slides of two shapes, a one-slide carousel, a vector image, a preview of ANOTHER version and a vector preview are each refused",
      [mixed, one, svg, stale, vecPrev].every((p: any) => !p.ok) && /one shape/.test(mixed.refused.join()) && /2 to 10 slides/.test(one.refused.join()) && /PNG, JPEG or WebP/.test(svg.refused.join()) && /another version/.test(stale.refused.join()) && /not a PNG/.test(vecPrev.refused.join()),
      [mixed, one, svg, stale, vecPrev].map((p: any) => p.refused))
    const noLic = go(IMAGE, { legal: { ...LEGAL, licenseLine: null } }), noName = go(IMAGE, { legal: { brokerageName: "", licenseLine: LEGAL.licenseLine } }), long = go(IMAGE, { caption: "x".repeat(2300) })
    check("Z17 NEGATIVE LEGAL LINES: no license line, no brokerage name, or a caption long enough to push them off → refused",
      !noLic.ok && /license line/.test(noLic.refused.join()) && !noName.ok && /who is advertising/.test(noName.refused.join()) && !long.ok && /2200 characters/.test(long.refused.join()), [noLic, noName, long].map((p: any) => p.refused))

    // THE PDF DOOR, DRIVEN: a released public-marketing artifact over the database — its QR row read back, its preview handed
    // through the document door with the door's own sealed grant, its brokerage's legal lines.
    const ap = await load("lib/documents/artifact-producer.ts"), sdu = await load("lib/storage/signed-doc-url.ts"), sc = await load("lib/security/secret-crypto.ts")
    if (!fn(ap, "artifactSocialVariantFor")) check("Z17 NEGATIVE (RED AT BASE) the PDF's social variant door exists (lib/documents/artifact-producer.ts artifactSocialVariantFor)", false, ap.__err ?? "absent")
    else {
      const SEALER = { seal: sc.encryptSecret, open: sc.decryptSecret, isSealed: sc.isEncrypted }
      const DOC = U(0xd17), QRID = U(0xd18), sha = "c".repeat(64)
      const ref = sdu.toDocumentRef("generated-documents", `${T1}/book/pace-guide-v1.pdf`), thumbRef = sdu.toDocumentRef("generated-documents", `${T1}/book/pace-guide-v1.preview.png`)
      const REC = { kind: "book_edition", title: "The Pace spring buyer's guide", producer: "artifact_pdf", producer_version: "1", version: 1, source: { table: "books", id: U(0xd19) }, sha256: sha, page_count: 24, byte_size: 2_400_000, page_size: { name: "6x9", width: 432, height: 648 }, fonts_embedded: true, print_ready: true, privacy_class: "public_marketing", purpose: "lead_magnet", audience: "public", principal_user_id: AGENT_USER, prepared_by: AGENT_USER, prepared_at: "2026-12-20T12:00:00.000Z", verification: { ok: true, sha256: sha, page_count: 24 }, approval: { by: AGENT_USER, at: "2026-12-21T12:00:00.000Z", sha256: sha, version: 1 }, deliveries: [], qr: { qr_code_id: QRID, slug: "pace-spring-guide", scan_url: `${ORIGIN}/qr/pace-spring-guide`, target_url: `${ORIGIN}/l/pace-spring-guide` }, toc: [], superseded_by: null, storage: { bucket: "generated-documents", path: `${T1}/book/pace-guide-v1.pdf`, ref }, rights: { sources: [], refused: [] }, detail: { thumbnail_ref: thumbRef, thumbnail: { ref: thumbRef, sha256: "d".repeat(64), width: 1200, height: 630, bytes: 40_000, source: "preview_card", of_sha256: sha } } }
      const worldB = (o: { rec?: Record<string, unknown>; qr?: Record<string, unknown>; refuse?: Record<string, string>; brokerage?: Record<string, unknown> } = {}) => memSupabase({
        generated_documents: [{ id: DOC, brokerage_id: T1, contact_id: null, document_type: "book_edition", blob_url: ref, metadata: { artifact: { ...REC, ...(o.rec ?? {}) } } }],
        qr_codes: [{ id: QRID, brokerage_id: T1, slug: "pace-spring-guide", is_active: true, retired_at: null, target_url: `${ORIGIN}/l/pace-spring-guide`, ...(o.qr ?? {}) }],
        brokerages: [{ id: T1, name: "Harbor & Pine Realty (sample)", license_number: "BK3012345", license_state: "FL", ...(o.brokerage ?? {}) }],
      }, { refuse: o.refuse ?? {} })
      const social = (o: Parameters<typeof worldB>[0] = {}, brokerageId = T1) => drive(() => ap.artifactSocialVariantFor(worldB(o), { brokerageId, documentId: DOC, origin: ORIGIN, sealer: SEALER, now: NOW })) as Promise<any>
      const s1 = await social()
      const grant = (() => { try { const g = new URL(String(s1?.variant?.thumbnail)).searchParams.get("g"); return g ? JSON.parse(SEALER.open(g)) : null } catch { return null } })()
      check("Z17 POSITIVE (RED AT BASE) THE PDF DOOR, DRIVEN: a released public book gets its social variant — the preview card through the document door (a grant naming the preview, this tenant and row), its QR short link read back from its row, the legal lines in the caption",
        s1?.ok === true && s1.variant.kind === "pdf" && s1.variant.shortLink === `${ORIGIN}/qr/pace-spring-guide` && /\/api\/documents\/open\?ref=/.test(s1.variant.thumbnail) && grant?.r === thumbRef && grant?.b === T1 && grant?.i === DOC && s1.variant.media.length === 1 && /License #BK3012345 \(FL\)/.test(s1.variant.caption),
        s1?.ok ? { ...s1.variant, caption: s1.variant.caption.slice(0, 200) } : s1)
      const sRetired = await social({ qr: { is_active: false, retired_at: "2026-12-22T00:00:00.000Z" } }), sPriv = await social({ rec: { privacy_class: "private_client" } }), sStale = await social({ rec: { approval: { ...REC.approval, sha256: "e".repeat(64) } } })
      check("Z17 NEGATIVE THE PDF DOOR refuses a RETIRED short link (read from its row), a PRIVATE file and a STALE approval — each with its reason, nothing planned",
        sRetired?.ok === false && /retired/.test(sRetired.reason) && sPriv?.ok === false && /only a public marketing file/.test(sPriv.reason) && sStale?.ok === false && /not released/.test(sStale.reason), [sRetired?.reason, sPriv?.reason, sStale?.reason])
      const sOther = await social({}, T2), sUnread = await social({ refuse: { qr_codes: "SIMULATED: permission denied" } })
      check("Z17 NEGATIVE THE PDF DOOR is TENANT-PINNED and FAILS CLOSED: another workspace finds no artifact; an unreadable short-link row plans nothing",
        sOther?.ok === false && /no artifact with that id in this workspace/.test(sOther.reason) && sUnread?.ok === false && /short link could not be read/.test(sUnread.reason), [sOther?.reason, sUnread?.reason])
    }
  }

  // ═══ §C ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§C Z17 / QZ26 — the AI presenter's disclosure is BURNED INTO THE FRAME (read out of the composed element tree)")
  {
    let React: any = null, RDS: any = null
    try { React = await import("react"); RDS = await import("react-dom/server") } catch (e) { check("[load] react and react-dom/server load", false, String(e)) }
    const chromeMod = await load("remotion/components/AdPlacementChrome.tsx"), reel = await load("remotion/MarketUpdateReel.tsx"), talk = await load("remotion/AgentTalkingHeadReel.tsx")
    const AI_LINE = String(geo.STUDIO_AI_PRESENTER_DISCLOSURE ?? mvc.STUDIO_AI_PRESENTER_DISCLOSURE ?? "AI presenter: a computer-generated face and voice, not a real person and not the agent.")
    const render = (el: any, frame: number, config: { width: number; height: number; durationInFrames: number }): string => {
      G.__MD.frame = frame; G.__MD.config = { fps: 30, ...config }
      try { return RDS.renderToStaticMarkup(el) } catch (e) { return `RENDER-THREW: ${String((e as Error)?.message ?? e).slice(0, 300)}` }
    }
    // The finder: the disclosure is in the composed tree as TEXT inside the overlay layer — never an attribute or a prop echo.
    const burned = (html: string, line: string) => { const m = /<div data-disclosure="presenter"[^>]*>([^<]*)<\/div>/.exec(html); return !!m && m[1].replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&") === line }
    check("Z17 POSITIVE CONTROL the burned-line finder sees the line as text in the overlay layer and not as an attribute, a prop echo or a different line",
      burned(`<div><div data-disclosure="presenter" style="x">${AI_LINE}</div></div>`, AI_LINE) && !burned(`<div title="${AI_LINE}"></div>`, AI_LINE) && !burned(`<div data-props="${AI_LINE}"></div>`, AI_LINE) && !burned(`<div data-disclosure="presenter">Another line</div>`, AI_LINE))
    const Chrome = chromeMod?.AdPlacementChrome
    if (!React || !RDS || typeof Chrome !== "function") check("Z17 NEGATIVE the identity / disclosure layer loads (remotion/components/AdPlacementChrome.tsx)", false, chromeMod?.__err)
    else {
      const base = { brokerageName: "Harbor & Pine Realty (sample)", accentColor: "#d4a017", hiddenFromFrame: 600 }
      const all = (["vertical_9x16", "portrait_4x5", "square_1x1", "landscape_16x9"] as const).map((p) => {
        const g = geo.AD_PLACEMENTS?.[p] ?? { width: 1080, height: 1920 }
        return { p, html: render(React.createElement(Chrome, { ...base, placement: p, presenterDisclosure: geo.presenterDisclosureOf?.({ presenter: { mode: "ai_stock", disclosure: AI_LINE } }) }), 120, { width: g.width, height: g.height, durationInFrames: 900 }) }
      })
      check("Z17 POSITIVE (RED AT BASE) on EVERY frame size (9:16, 4:5, 1:1, 16:9) the composed identity layer carries the AI presenter's line as TEXT, beside the brokerage name and the Equal Housing line",
        all.every(({ html }) => burned(html, AI_LINE) && /Harbor &amp; Pine Realty \(sample\)/.test(html) && /Equal Housing Opportunity/.test(html)), all.map(({ p, html }) => `${p}: ${html.slice(0, 160)}`))
      const organic = render(React.createElement(Chrome, { ...base, placement: null, presenterDisclosure: geo.presenterDisclosureOf?.({ presenter: { mode: "twin", disclosure: "You're hearing an AI digital twin, made and used with this person's permission." } }) }), 120, { width: 1080, height: 1080, durationInFrames: 900 })
      check("Z17 POSITIVE (RED AT BASE) with NO ad placement (an organic render) the twin's line is STILL burned in — the disclosure does not depend on the ad frame",
        burned(organic, "You're hearing an AI digital twin, made and used with this person's permission.") && !/Equal Housing Opportunity/.test(organic), organic.slice(0, 300))
      const endCard = render(React.createElement(Chrome, { ...base, placement: "square_1x1", presenterDisclosure: AI_LINE }), 650, { width: 1080, height: 1080, durationInFrames: 900 })
      const nobody = render(React.createElement(Chrome, { ...base, placement: null, presenterDisclosure: geo.presenterDisclosureOf?.({}) ?? null }), 120, { width: 1080, height: 1080, durationInFrames: 900 })
      check("Z17 NEGATIVE the line stops at the END CARD (which carries the full disclosure), and a render with NO presenter draws no layer at all", endCard === "" && nobody === "", { endCard, nobody })
      check("Z17 NEGATIVE an AI presenter whose props state NO line still carries one (fail closed): a stock face gets the stock line, a twin gets the AI line; a presenter that is not AI states nothing unless it says so",
        geo.presenterDisclosureOf?.({ presenter: { mode: "ai_stock" } }) === AI_LINE && geo.presenterDisclosureOf?.({ presenter: { mode: "twin", disclosure: "  " } }) === geo.PRESENTER_DISCLOSURE_WHEN_UNSTATED && geo.presenterDisclosureOf?.({ presenter: { mode: "street_talk" } }) === null && mvc.STUDIO_AI_PRESENTER_DISCLOSURE === geo.STUDIO_AI_PRESENTER_DISCLOSURE,
        { stock: geo.presenterDisclosureOf?.({ presenter: { mode: "ai_stock" } }), twin: geo.presenterDisclosureOf?.({ presenter: { mode: "twin" } }) })
      // THE WHOLE COMPOSITION, composed: the studio's staged props (lib/video/video-staging.ts requestStudioFormatRenders writes
      // `presenter`) → the reel's element tree at a body frame → the line is in it. Not the chrome alone: the reel must MOUNT it.
      const studioProps = { areaName: "Pace", period: "This spring", stats: [{ label: "Days to contract", value: "21" }, { label: "Homes for sale", value: "143" }, { label: "Showings per home", value: "9" }], ctaLabel: "Call for your home's value", agentName: "Sample Agent", agentPhone: "(850) 555-0100", brand: { primaryColor: "#1f4e79", accentColor: "#d4a017", brokerageName: "Harbor & Pine Realty (sample)", showEhoMark: true, licenseLine: "License #BK3012345 (FL)" }, captionScript: "Homes in Pace are moving faster this spring.", hook: "Pace is moving faster", placement: "vertical_9x16", presenter: { mode: "ai_stock", faceId: "public_amber_casual@avt_PfMblk", voiceId: "21m00Tcm4TlvDq8ikWAM", disclosure: AI_LINE } }
      const reelHtml = typeof reel?.MarketUpdateReel === "function" ? render(React.createElement(reel.MarketUpdateReel, studioProps), 150, { width: 1080, height: 1920, durationInFrames: 900 }) : `absent: ${reel?.__err}`
      const reelNoPresenter = typeof reel?.MarketUpdateReel === "function" ? render(React.createElement(reel.MarketUpdateReel, { ...studioProps, presenter: undefined }), 150, { width: 1080, height: 1920, durationInFrames: 900 }) : ""
      check("Z17 POSITIVE (RED AT BASE) the WHOLE market reel, composed from the studio's staged props at a body frame, carries the AI presenter's line in its frame tree — and does not without a presenter",
        burned(reelHtml, AI_LINE) && !/data-disclosure="presenter"/.test(reelNoPresenter), { reel: reelHtml.slice(0, 200), threw: /RENDER-THREW|absent/.test(reelHtml) ? reelHtml : null })
      const talkProps = { hook: "Pace is moving faster", agentName: "Sample Agent", caption: "Spring in Pace", ctaLabel: "Call me", brand: { primaryColor: "#1f4e79", accentColor: "#d4a017", brokerageName: "Harbor & Pine Realty (sample)", showEhoMark: true }, captionScript: "Homes in Pace are moving faster this spring.", presenter: { mode: "twin", disclosure: "You're hearing an AI digital twin, made and used with this person's permission." } }
      const talkHtml = typeof talk?.AgentTalkingHeadReel === "function" ? render(React.createElement(talk.AgentTalkingHeadReel, talkProps), 150, { width: 1080, height: 1080, durationInFrames: 900 }) : `absent: ${talk?.__err}`
      check("Z17 POSITIVE (RED AT BASE) the talking-head reel (the twin speaking) carries the twin's line in its frame tree too",
        burned(talkHtml, "You're hearing an AI digital twin, made and used with this person's permission."), { talk: talkHtml.slice(0, 200), threw: /RENDER-THREW|absent/.test(talkHtml) ? talkHtml : null })
      const MOUNTS = ["remotion/MarketUpdateReel.tsx", "remotion/TestimonialReel.tsx", "remotion/NeighborhoodSpotlightReel.tsx", "remotion/AgentTalkingHeadReel.tsx"]
      const mounts = (src: string) => /<AdPlacementChrome\b[^>]*\bpresenterDisclosure=\{presenterDisclosureOf\(\{ presenter \}\)\}/.test(blankStrings(stripComments(src)))
      check("Z17 POSITIVE every studio composition (the four hook-cover reels) mounts the burned-in line from its staged presenter",
        MOUNTS.every((f) => mounts(raw(f))) && (mvc.HOOK_COVER_COMPOSITIONS ?? []).every((id: string) => MOUNTS.includes(`remotion/${id}.tsx`)), MOUNTS.filter((f) => !mounts(raw(f))))
      check("Z17 POSITIVE CONTROL the mount finder ignores a commented-out mount and sees a live one",
        !mounts(`// <AdPlacementChrome placement={p} presenterDisclosure={presenterDisclosureOf({ presenter })} />`) && mounts(`<AdPlacementChrome placement={placement} presenterDisclosure={presenterDisclosureOf({ presenter })} />`))
    }
  }

  section("no network, no provider")
  check("nothing reached the network (no renderer service, no storage, no social platform, no provider)", G.__MD.fetches === 0, G.__MD.fetches)

  console.log(`\nBLIND SPOTS (published):
  · SIMULATED (code-simulated): the renderer is a counted stub. Its selectComposition asks the composition's REAL calculateMetadata for
    the frame, so the 1080×1920 handed to renderMedia is the geometry the real renderer picks — but no pixel was drawn, no MP4 was
    encoded, no Lambda or Chromium ran, and ffmpeg, the stock library and the media host are stubs (the host returns a fake URL).
  · The remotion_compositions row stays the 16:9 master's, by design (lib/remotion/composition-geometry.ts: one composition renders
    every ratio, no second registry row per ratio). The 9:16 rendition is registered on the LIBRARY: its own marketing_assets row
    names its frame, and the master's row lists it in \`variants\`. The drip that would OFFER the vertical link to the seller is not
    wired (lib/listing-presentation/section-drip.ts) — open.
  · The voice gate at the render door (stagedVoiceoverRefusal) is stubbed here: this chapter stages no voice; test:wave159-v drives it.
  · §B's PDF door is driven over memSupabase (no CHECK, no RLS). The social variant is an EXPORT HANDOFF: nothing is posted (the
    social provider is simulated in this repo); the preview grant is the door's, not a public CDN link.
  · §C renders the element tree with react-dom/server over a counted \`remotion\` stub (frame and size set by the proof): it proves the
    line is COMPOSED into the frame's overlay layer at a body frame on every ratio, not how it rasterizes — no still was captured.`)
  console.log(`\n${failed === 0 ? "WAVE159_MD_PASS" : "WAVE159_MD_FAIL"}`)
  if (fails.length) console.log(`failed:\n  - ${fails.join("\n  - ")}`)
  console.log(`${passed} passed, ${failed} failed`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log("WAVE159_MD_FAIL"); console.log(`${passed} passed, ${failed + 1} failed`); process.exit(1) })
