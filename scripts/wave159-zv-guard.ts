#!/usr/bin/env tsx
/**
 * scripts/wave159-zv-guard.ts — wave 159, round Z, lane ZV (npm key `test:wave159-zv`). Gates Z17 / RA06 / RA08 / RA15.
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * PROFESSIONAL VIDEO POSTS AND ADS. The owner asked for the format and the quality bar of a produced local-interest spot —
 * a hook-first beat sheet, several hooks per creative, one master exported to four ratios, a paid package, a recorded on-camera
 * release, and creative judged by hook rate, hold rate and link CTR. Every door below is the REAL product door, driven over
 * scripts/in-memory-supabase.ts with the receipt or the row read back; every provider, model and network call is a counted stub.
 *
 *   §A  the extended survivors load from ROOT.
 *   §B  Z17 — one master → the placement set: four jobs (9:16 / 4:5 / 1:1 / 16:9) on the ONE safe-zone rule, a thumbnail per
 *       ratio inside the hook beat, brand bookends ≤ 2 s, every one of the seven formats exportable; the composition is
 *       re-framed per placement by the one calculateMetadata; refusals for no Equal Housing Opportunity line, no brokerage, no
 *       captions, a 3 s end card and a 3 s brand intro with no hook.
 *   §C  Z17 — the recorded on-camera release: write (counted, fingerprinted), read, revoke (counted, tenant-pinned, once), and
 *       the HOLD at the render door, the staging door, the package door and the launch door — no release, withdrawn, older
 *       text, a minor without a guardian, organic-only for a paid ad, another tenant's release, the table not switched on.
 *   §C2 Z17 — the on-the-spot door (app/dashboard/marketing/video-staging/actions.ts): the person signs on the Video Staging
 *       screen; the release lands in the SESSION's brokerage, is named on the video, leaves a LEGAL receipt and clears the render
 *       hold; the withdrawal door re-holds it. Refused, writing nothing: another agent's video, another brokerage's video, a
 *       contact's seat (the REAL staff floor), an impersonating session, a minor with no guardian, an out-of-date text.
 *   §C3 Z17 — the paid-ad door on the same screen (packageVideoAdAction): one Director-made video + the person's beat sheet →
 *       one DRAFT creative per hook in the SESSION's brokerage, each with all four placements and the master's own props, a
 *       LOW_RISK_WRITE receipt. Refused, writing nothing: another agent's video, a contact's seat, an impersonating session, a
 *       video with no ad layout, the wrong format, an off-vocabulary format, another brokerage's or another agent's campaign;
 *       a testimonial with no release is HELD.
 *   §D  Z17 — the paid package: each hook a draft creative backed by one asset carrying the placement set, the release and the
 *       partnership READINESS (metadata only); validateAdReadiness refuses a missing / unrendered / unidentified placement; the
 *       launch door re-checks the release for paid use and RE-JUDGES the partnership from the recorded permission (a stored
 *       `ready` flag is never trusted); a packaged video ad meets the SAME audience door, which refuses a
 *       narrowed audience (age, ZIP, a protected-class interest).
 *   §E  RA06 — original creative from patterns: the competitor's words never reach the writer's prompt; a draft that repeats
 *       five of their words in a row is refused; the beat sheet holds an invented statistic, a testimonial with no release, a
 *       result with no record, an unsourced superlative and a pressure ask; Fair Housing is in the writing prompt first and a
 *       hard finding escalates to a person.
 *   §F  RA08 — performance on one channel → the right next step: hook / hold / link CTR / CPL from first-party rows, each
 *       labelled measured, inferred or not measured; m1471 absent → not measured, said; the ingest drops video counts it cannot
 *       store and says so; two tenants with different results get DIFFERENT fatigue refreshes through the real fatigue door.
 *   §G  RA15 — before → after against the base tree: formats exportable to all four ratios, the frame sizes a placement gets,
 *       the testimonial cover's rating claim; the composition-source proofs (each hook-cover composition reads `hook`, each ad
 *       composition draws the identity + Equal Housing line) with positive controls.
 *
 * RED AT BASE: W159ZV_ROOT=<base tree> runs the same checks there. The beat sheet, the placement plan, the release record, the
 * package, the learned rotation and the cover chip do not exist; the render door never asks for a release; the competitor's
 * headline is pasted into the prompt; both tenants get the same stock refresh — every NEGATIVE goes red.
 */
import { registerHooks } from "node:module"
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159ZV_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 100)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const has = (f: string) => existsSync(join(ROOT, f))
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) && !statSync(p).isDirectory() ? readFileSync(p, "utf8") : "" }

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__ZV = { mem: null as MemClient | null, prompts: [] as Array<{ prompt: string; feature: string }>, aiReply: "{}" as string, fetches: 0, signals: 0, completions: 0, ctx: null as any, isStaff: null as any, receipts: [] as any[] }
const S = "globalThis.__ZV"
G.fetch = async (u: unknown) => { G.__ZV.fetches++; throw new Error(`SIMULATED: no network in the ZV guard (${String(u)})`) }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.mem }`,
  "@/lib/ai/generate": `export async function generateAIText(prompt, opts){ ${S}.prompts.push({ prompt: String(prompt), feature: String(opts?.feature ?? '') }); return { text: ${S}.aiReply } }`,
  "@/lib/kernel/missions": "export async function activeMissionsFor(){ return { active: [], readRefused: null } }",
  "@/lib/kernel/manager-signals": `export async function publishManagerSignal(){ ${S}.signals++; return { signalId: 'sig-simulated' } }`,
  "@/lib/kernel/completion-tracking": `export async function openCompletion(){ ${S}.completions++; return { ok: true } }`,
  // The on-the-spot release door (§C2): the SESSION is a seam — getAgentContext returns the fixture's signed-in seat; the staff-seat
  // floor is the REAL lib/auth/crm-contact-staff.ts isCrmContactStaff (loaded in main, called here); receipts are counted.
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.mem }`,
  "@/lib/identity/get-agent-context": `export async function getAgentContext(){ return ${S}.ctx }`,
  "@/lib/auth/require-caller": `export async function getStaffAgentContext(){ const c = ${S}.ctx; if (!c || !c.isAuthenticated) return c; if (${S}.isStaff && ${S}.isStaff(c.userType)) return c; return { userId: "", agentId: null, brokerageId: null, teamId: null, userType: "", role: "", isAuthenticated: false, refusedSeat: true } }`,
  "@/lib/kernel/action-ledger": `export async function ledgerSessionAction(ctx, run){ ${S}.receipts.push(ctx); return run() }`,
  "@/lib/auth/agent-work-oversight": `export async function resolveAgentWorkListScope(){ return { ok: true, scope: { kind: "tenant", canWrite: true } } } export function agentWorkInListScope(){ return true }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){}",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  const bases = rel.startsWith("components/") ? [`app/${rel}`, rel] : [rel]
  for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? next(pathToFileURL(aliased).href, ctx) : next(spec, ctx)
  },
})
const REAL = { warn: console.warn, error: console.error, log: console.log }
let quietDepth = 0
const quiet = async <T = any>(fn: () => Promise<T> | T): Promise<T> => {
  if (process.env.W159ZV_DEBUG) return fn()
  if (quietDepth++ === 0) { console.warn = () => {}; console.error = () => {}; console.log = () => {} }
  try { return await fn() } finally { if (--quietDepth === 0) { console.warn = REAL.warn; console.error = REAL.error; console.log = REAL.log } }
}
async function drive<T = any>(fn: () => Promise<T> | T): Promise<{ r: T | undefined; threw: string | null }> {
  try { return { r: await quiet(fn), threw: null } } catch (e) { return { r: undefined, threw: String((e as Error)?.message ?? e).slice(0, 300) } }
}
const load = async (p: string): Promise<any> => { if (!has(p)) return { __err: `${p} does not exist in ${ROOT}` }; try { return await quiet(() => import(pathToFileURL(join(ROOT, p)).href)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, k: string) => (typeof m?.[k] === "function" ? m[k] : null)

// ── fixtures (all SIMULATED; every name is fake) ────────────────────────────────────────────────────────────────────────────
const U = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`
const T1 = U(0xa1), T2 = U(0xa2)
const USER1 = U(0xa11), USER2 = U(0xa21)
const ACTOR1 = { userId: USER1, brokerageId: T1 }
// Wave 159 round QZ (lane SQ-R2, review finding P2-3): a release pinned to no video counts only on a video whose OWN agent recorded
// it (ai_video_projects.agent_id → agents.user_id = on_camera_releases.recorded_by), so every check below names the video it judges
// and that video belongs to USER1's agent row — the same person releaseInput() records as. agents.id and users.id stay disjoint.
const AG_REL = U(0xab1), REL_VIDEO = "v-rel-check"
const relVideoSeed = () => ({
  ai_video_projects: [{ id: REL_VIDEO, brokerage_id: T1, agent_id: AG_REL, title: "Client story", video_type: "testimonial", video_metadata: {} }],
  agents: [{ id: AG_REL, user_id: USER1, brokerage_id: T1 }],
})
const BRAND = { brokerageName: "Harbor & Pine Realty (fake)", licenseLine: "Licensed real estate broker · License 000000 (sample)", showEhoMark: true }
const CAPTION = "We had lost two offers. She showed us how to write one the seller could say yes to, and we closed three weeks later."
const HOOKS = ["We lost two offers. Then we changed one thing.", "What made the seller say yes?", "Our client's words, three weeks after closing."]
const RATIOS = ["9:16", "4:5", "1:1", "16:9"]
const SIZES: Record<string, [number, number]> = { "9:16": [1080, 1920], "4:5": [1080, 1350], "1:1": [1080, 1080], "16:9": [1920, 1080] }
const brokerages = (): Row[] => [{ id: T1, name: "Harbor & Pine Realty (fake)" }, { id: T2, name: "Cove Street Homes (fake)" }]
// Round QZ (lane SQ-R2, review C-1): a release is recorded FOR a video (the writer refuses one for none), and covers only that
// video — so every release below is recorded for REL_VIDEO, the video the checks judge.
const releaseInput = (over: Record<string, unknown> = {}) => ({
  brokerageId: T1, recordedByUserId: USER1, subjectName: "Sample Client", isMinor: false, signedName: "Sample Client",
  usesOrganic: true, usesPaid: true, signatureMethod: "typed_name", releaseTextVersion: "2026-12-v1", videoProjectId: REL_VIDEO, ...over,
})
// A copy of a recorded release, as it would read had it been recorded for `videoId` instead — the render and staging doors below
// judge their own fixture videos, and a release covers only the video it was signed for.
const pinnedTo = (rows: Row[], releaseId: string | null | undefined, videoId: string): Row[] =>
  rows.map((r) => ({ ...r, ...(r.id === releaseId ? { video_project_id: videoId } : {}) }))
const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString()

async function main() {
  console.log(`wave159-zv-guard — ROOT=${ROOT}`)

  section("§A the extended survivors load from ROOT")
  const ss = await load("lib/video/script-structure.ts")
  const mvc = await load("lib/video/media-variant-contract.ts")
  const geo = await load("lib/remotion/composition-geometry.ts")
  const dm = await load("lib/video/duration-model.ts")
  const bvm = await load("lib/video/body-visual-model.ts")
  const vs = await load("lib/video/video-staging.ts")
  const hold = await load("lib/video/video-render-hold.ts")
  const dir = await load("lib/video/video-director.ts")
  const pay = await load("lib/ads/connectors/ad-payload.ts")
  const la = await load("lib/ads/launch-assembler.ts")
  const eng = await load("lib/ads/ad-creative-engine.ts")
  const fl = await load("lib/video/format-learning.ts")
  const fat = await load("lib/ads/creative-fatigue-runner.ts")
  const ing = await load("lib/ads/ad-performance-ingest.ts")
  const reel = await load("remotion/TestimonialReel.tsx")
  for (const [name, m] of [["script-structure", ss], ["media-variant-contract", mvc], ["composition-geometry", geo], ["duration-model", dm], ["video-staging", vs], ["video-render-hold", hold], ["video-director", dir], ["ad-payload", pay], ["launch-assembler", la], ["ad-creative-engine", eng], ["format-learning", fl], ["creative-fatigue-runner", fat], ["ad-performance-ingest", ing], ["TestimonialReel", reel]] as const) {
    check(`the ${name} module loads`, !m.__err, m.__err)
  }

  // ════ §B Z17 — ONE MASTER → THE PLACEMENT SET ════════════════════════════════════════════════════════════════════════════
  section("§B Z17 — one master → the placement set (layout and the required legal lines in every variant)")
  const plan = fn(mvc, "planPlacementSet")
  const master = (over: Record<string, unknown> = {}, brand: Record<string, unknown> = BRAND, id = "TestimonialReel") =>
    ({ compositionId: id, inputProps: { captionScript: CAPTION, hook: HOOKS[0], stars: null, ...over }, brand })
  const p1 = plan ? plan(master()) : null
  const jobs: any[] = p1?.jobs ?? []
  check("Z17 POSITIVE one testimonial master plans exactly four placement renders — 9:16, 4:5, 1:1, 16:9 — at their real pixel sizes",
    !!p1?.ok && jobs.length === 4 && RATIOS.every((r) => { const j = jobs.find((x) => x.ratio === r); return !!j && j.width === SIZES[r][0] && j.height === SIZES[r][1] }),
    p1 ? { ok: p1.ok, refused: p1.refused, jobs: jobs.map((j) => `${j.ratio} ${j.width}x${j.height}`) } : "planPlacementSet is absent")
  check("Z17 POSITIVE every job renders the SAME master props plus its own placement (one master, never four edits)",
    jobs.length === 4 && jobs.every((j) => j.compositionId === "TestimonialReel" && j.inputProps?.placement === j.placement && j.inputProps?.hook === HOOKS[0] && j.inputProps?.captionScript === CAPTION))
  const safeInsets = fn(bvm, "safeInsets")
  check("Z17 POSITIVE every job's caption / call-to-action / disclosure insets come from the ONE safe-zone rule (body-visual-model safeInsets)",
    !!safeInsets && jobs.length === 4 && jobs.every((j) => JSON.stringify(j.safe) === JSON.stringify(safeInsets(j.width, j.height))))
  const hookWindow = Number(ss.VIDEO_AD_HOOK_WINDOW_SECONDS ?? NaN)
  check("Z17 POSITIVE a thumbnail per ratio, taken INSIDE the 3-second hook beat of that frame",
    hookWindow === 3 && jobs.length === 4 && jobs.every((j) => Number.isFinite(j.thumbnail?.frame) && j.thumbnail.seconds > 0 && j.thumbnail.seconds < hookWindow), jobs.map((j) => j.thumbnail))
  check("Z17 POSITIVE brand bookends: the hook cover replaces the brand intro (0 s) and the end card is 2 s or less; captions are burned in",
    p1?.brandIntroSeconds === 0 && p1?.brandOutroSeconds <= 2 && p1?.captions === "script_estimate", p1 && { intro: p1.brandIntroSeconds, outro: p1.brandOutroSeconds, captions: p1.captions })
  const specs = ss.VIDEO_AD_FORMAT_SPECS as Record<string, any> | undefined
  const formats: string[] = Array.isArray(ss.VIDEO_AD_FORMATS) ? ss.VIDEO_AD_FORMATS : []
  const exportable = plan && specs ? formats.filter((f) => plan(master({}, BRAND, specs[f]?.compositionId)).ok) : []
  check(`Z17 POSITIVE every one of the seven formats exports to all four ratios (${exportable.length}/${formats.length}: ${exportable.join(", ")})`,
    formats.length === 7 && exportable.length === 7 && ["local_voices", "client_testimonial", "market_update", "listing_tour", "myth_or_tip", "neighborhood_spotlight", "just_sold"].every((f) => formats.includes(f)))
  const geometryFor = fn(geo, "geometryFor")
  check("Z17 POSITIVE every format renders through a REGISTERED composition", !!specs && !!geometryFor && formats.length === 7 && formats.every((f) => !!geometryFor(specs[f].compositionId)))
  const noEho = plan ? plan(master({}, { ...BRAND, showEhoMark: false })) : null
  check("Z17 NEGATIVE a master with the Equal Housing Opportunity line switched off is REFUSED, and no render job is planned",
    !!noEho && noEho.ok === false && noEho.jobs.length === 0 && noEho.refused.some((r: string) => /Equal Housing Opportunity/.test(r)), noEho?.refused)
  const noBrk = plan ? plan(master({}, { ...BRAND, brokerageName: "  " })) : null
  check("Z17 NEGATIVE a master with no brokerage name is REFUSED — every ad identifies the brokerage",
    !!noBrk && noBrk.ok === false && noBrk.refused.some((r: string) => /identifies the brokerage/.test(r)), noBrk?.refused)
  const noCap = plan ? plan(master({ captionScript: "" })) : null
  check("Z17 NEGATIVE a master with no burned-in captions is REFUSED (feed video plays muted)",
    !!noCap && noCap.ok === false && noCap.refused.some((r: string) => /captions/.test(r)), noCap?.refused)
  const walk = plan ? plan(master({}, BRAND, "PhotoWalkthroughReel")) : null
  check("Z17 NEGATIVE a composition whose end card runs 3 s is REFUSED as an ad (a brand outro is 2 s at most)",
    !!walk && walk.ok === false && walk.refused.some((r: string) => /end card runs 3s/.test(r)), walk?.refused)
  const nbNoHook = plan ? plan(master({ hook: "" }, BRAND, "NeighborhoodSpotlightReel")) : null
  const nbHook = plan ? plan(master({}, BRAND, "NeighborhoodSpotlightReel")) : null
  check("Z17 NEGATIVE the neighborhood reel's 3 s brand intro is REFUSED without a hook — and passes once the cover IS the hook",
    !!nbNoHook && nbNoHook.ok === false && nbNoHook.refused.some((r: string) => /brand intro runs 3s/.test(r)) && !!nbHook?.ok, { noHook: nbNoHook?.refused, withHook: nbHook?.ok })
  const meta = fn(dm, "durationMetadata")
  const size = (id: string, props: Record<string, unknown>) => { try { const r = meta?.(id)({ props }); return r?.width && r?.height ? `${r.width}x${r.height}` : "registered" } catch (e) { return `threw ${(e as Error).message}` } }
  check("Z17 POSITIVE the ONE calculateMetadata re-frames the composition to the placement (1080x1920 / 1080x1350 / 1920x1080)",
    size("TestimonialReel", { placement: "vertical_9x16" }) === "1080x1920" && size("MarketUpdateReel", { placement: "portrait_4x5" }) === "1080x1350" && size("NeighborhoodSpotlightReel", { placement: "landscape_16x9" }) === "1920x1080",
    { t: size("TestimonialReel", { placement: "vertical_9x16" }), m: size("MarketUpdateReel", { placement: "portrait_4x5" }), n: size("NeighborhoodSpotlightReel", { placement: "landscape_16x9" }) })
  check("Z17 REGRESSION CONTROL no placement, or an unknown one, leaves the registered frame untouched (true before and after this lane)",
    size("TestimonialReel", {}) === "registered" && size("TestimonialReel", { placement: "billboard_3x1" }) === "registered")

  // ════ §C Z17 — THE RECORDED ON-CAMERA RELEASE ════════════════════════════════════════════════════════════════════════════
  section("§C Z17 — the recorded on-camera release (the recipient's permission) at every door")
  const record = fn(vs, "recordOnCameraRelease"), verify = fn(vs, "verifyOnCameraReleases"), revoke = fn(vs, "revokeOnCameraRelease")
  const memR = memSupabase({ on_camera_releases: [], ...relVideoSeed() }, { uuidIds: true })
  const w1 = record ? (await drive(() => record(memR, releaseInput()))).r : null
  const relId: string | null = w1?.ok ? w1.releaseId : null
  const relRow = memR.tables.on_camera_releases?.find((r) => r.id === relId)
  check("Z17 PACKET-ONLY WRITE (m1470 NOT applied) an adult's release signed on the spot is ONE counted row: tenant, version, a 64-hex text fingerprint, both uses, signed_at",
    !!relId && memR.tables.on_camera_releases.length === 1 && relRow?.brokerage_id === T1 && relRow?.release_text_version === "2026-12-v1" && /^[0-9a-f]{64}$/.test(String(relRow?.release_text_sha256)) && relRow?.uses_paid === true && relRow?.uses_organic === true && !!relRow?.signed_at && relRow?.signed_name === "Sample Client",
    w1 ?? "recordOnCameraRelease is absent")
  const refusals = record ? await Promise.all([
    drive(() => record(memR, releaseInput({ releaseTextVersion: "2025-01-v0" }))),
    drive(() => record(memR, releaseInput({ usesOrganic: false, usesPaid: false }))),
    drive(() => record(memR, releaseInput({ signedName: "Someone Else" }))),
    drive(() => record(memR, releaseInput({ isMinor: true, signedName: null, guardianName: null, guardianSignedName: null }))),
    drive(() => record(memR, releaseInput({ isMinor: true, guardianName: "Pat Guardian", guardianSignedName: "Not Pat" }))),
    drive(() => record(memR, releaseInput({ brokerageId: "" }))),
  ]) : []
  check("Z17 NEGATIVE the release refuses — and WRITES NOTHING — for an out-of-date text, no use ticked, a signature that is not the person's, a minor with no guardian, a guardian signature that is not the guardian's, and no session",
    refusals.length === 6 && refusals.every((x) => x.r?.ok === false) && memR.tables.on_camera_releases.length === 1, refusals.map((x) => x.r?.error ?? x.threw))
  const forNoVideo = record ? await Promise.all([drive(() => record(memR, releaseInput({ videoProjectId: null }))), drive(() => record(memR, releaseInput({ videoProjectId: "  " })))]) : []
  check("Z17 NEGATIVE (round QZ, SQ-R2 review C-1) a release for NO video is refused in words and WRITES NOTHING — a release covers only the video it was signed for, so one for none would cover nothing",
    forNoVideo.length === 2 && forNoVideo.every((x) => x.r?.ok === false && /which video is this release for/.test(String(x.r?.error))) && memR.tables.on_camera_releases.length === 1, forNoVideo.map((x) => x.r?.error ?? x.threw))
  const minor = record ? (await drive(() => record(memR, releaseInput({ subjectName: "Sample Minor", isMinor: true, signedName: null, guardianName: "Pat Guardian", guardianRelationship: "parent", guardianSignedName: "pat guardian", usesPaid: false })))).r : null
  check("Z17 POSITIVE a minor's release is recorded only with the guardian's matching signature (the subject's own signature column stays empty)",
    !!minor?.ok && memR.tables.on_camera_releases.some((r) => r.id === minor.releaseId && r.is_minor === true && r.guardian_signed_name === "pat guardian" && r.signed_name === null), minor)
  // Round Z (lane ZRA, B5) named who attached each release (`attachedBy` / `attached_by`), as the record door writes it. Round QZ
  // (lane SQ-R2, P2-3 and its review C-1): coverage now rests on the release's own pin alone — every release here is recorded FOR
  // REL_VIDEO, and every check names that video; `attachedBy` stays on the subjects only as the record door writes it.
  const v = (subjects: any[], use: string, db: any = memR, brk = T1) => verify ? drive(() => verify(db, { brokerageId: brk, subjects, use, videoId: REL_VIDEO })) : Promise.resolve({ r: null as any, threw: "absent" })
  const okPaid = (await v([{ releaseId: relId, name: "Sample Client", attachedBy: USER1 }], "paid")).r
  check("Z17 PACKET-ONLY READ (m1470 NOT applied) the release reads back verified for paid use, in this tenant", okPaid?.ok === true && okPaid?.state === "verified" && okPaid?.checked === 1, okPaid)
  const minorPaid = (await v([{ releaseId: minor?.releaseId ?? "x", name: "Sample Minor", attachedBy: USER1 }], "paid")).r
  const minorOrganic = (await v([{ releaseId: minor?.releaseId ?? "x", name: "Sample Minor", attachedBy: USER1 }], "organic")).r
  check("Z17 NEGATIVE an organic-only release does NOT cover a paid ad (and still covers an organic post)",
    minorPaid?.ok === false && minorPaid.reasons.some((r: string) => /paid advertising/.test(r)) && minorOrganic?.ok === true, { paid: minorPaid?.reasons, organic: minorOrganic?.ok })
  const crossTenant = (await v([{ releaseId: relId, name: "Sample Client" }], "render", memR, T2)).r
  check("Z17 NEGATIVE another brokerage cannot ride this tenant's release (read is tenant-pinned)", crossTenant?.ok === false && crossTenant.reasons.some((r: string) => /in this brokerage/.test(r)), crossTenant)
  const nobody = (await v([], "render")).r
  const unnamed = (await v([{ releaseId: null, name: "Walk-on" }], "render")).r
  check("Z17 NEGATIVE nobody listed, or a person with no release reference, is HELD", nobody?.ok === false && unnamed?.ok === false && /Walk-on/.test(unnamed.reasons.join(" ")), { nobody: nobody?.reasons, unnamed: unnamed?.reasons })
  const memSeeded = memSupabase({ on_camera_releases: [
    { id: "rel-old", brokerage_id: T1, video_project_id: REL_VIDEO, subject_name: "Old Text", is_minor: false, release_text_version: "2025-01-v0", uses_organic: true, uses_paid: true, signed_at: "2026-01-01T00:00:00Z", recorded_by: USER1, revoked_at: null },
    { id: "rel-kid", brokerage_id: T1, video_project_id: REL_VIDEO, subject_name: "Kid", is_minor: true, guardian_name: null, guardian_signed_name: null, release_text_version: "2026-12-v1", uses_organic: true, uses_paid: true, signed_at: "2026-12-01T00:00:00Z", recorded_by: USER1, revoked_at: null },
  ], ...relVideoSeed() })
  const oldText = (await v([{ releaseId: "rel-old", name: null }], "render", memSeeded)).r
  const kid = (await v([{ releaseId: "rel-kid", name: null }], "render", memSeeded)).r
  check("Z17 NEGATIVE a release signed to an older text, or a stored minor's release with no guardian signature, is HELD on read",
    oldText?.ok === false && /earlier release text/.test(oldText.reasons.join(" ")) && kid?.ok === false && /guardian/.test(kid.reasons.join(" ")), { oldText: oldText?.reasons, kid: kid?.reasons })
  // Wave 159 round QZ (integration, test:opposite-missing 1a): the evidence a release is RECORDED with is READ on every check —
  // the fingerprint of the words signed, how it was signed, the adult's own signature, and a withdrawal's reason and maker. Each
  // variant below is the recorded release above with ONE piece of evidence wrong; the untouched copy is the positive control.
  const evidence = (id: string, over: Record<string, unknown> = {}) => ({ ...(relRow ?? {}), id, video_project_id: REL_VIDEO, subject_contact_id: null, ...over })
  const memEv = memSupabase({ on_camera_releases: [
    evidence("rel-whole"), evidence("rel-forged", { release_text_sha256: "0".repeat(64) }), evidence("rel-nomethod", { signature_method: null }),
    evidence("rel-nosig", { signed_name: "Someone Else" }),
    evidence("rel-withdrawn", { revoked_at: "2026-12-10T00:00:00Z", revoked_by: relRow?.recorded_by ?? USER1, revoked_reason: "asked for it to come down" }),
  ], ...relVideoSeed() })
  const ev = async (id: string) => (await v([{ releaseId: id, name: "Sample Client", attachedBy: USER1 }], "paid", memEv)).r
  const [whole, forged, noMethod, noSig, withdrawn] = [await ev("rel-whole"), await ev("rel-forged"), await ev("rel-nomethod"), await ev("rel-nosig"), await ev("rel-withdrawn")]
  check("Z17 POSITIVE CONTROL the recorded release, copied whole, still reads back verified (so each hold below is its one bad field)", !!relRow && whole?.ok === true, whole)
  check("Z17 NEGATIVE a release whose fingerprint is not the text in force is HELD (same version, different words)", forged?.ok === false && /fingerprint/.test(forged.reasons.join(" ")), forged)
  check("Z17 NEGATIVE a release with no signature method on record is HELD", noMethod?.ok === false && /how the release was signed/.test(noMethod.reasons.join(" ")), noMethod)
  check("Z17 NEGATIVE an adult's release whose signature is not their name is HELD", noSig?.ok === false && /own signature/.test(noSig.reasons.join(" ")), noSig)
  check("Z17 NEGATIVE a withdrawn release is HELD and the hold says why and that its recorder withdrew it",
    withdrawn?.ok === false && /withdrawn by the person who recorded it \(asked for it to come down\)/.test(withdrawn.reasons.join(" ")), withdrawn)
  const badMethod = record ? (await drive(() => record(memSupabase({ on_camera_releases: [] }), releaseInput({ signatureMethod: "verbal" })))).r : null
  check("Z17 NEGATIVE the writer refuses a signature method outside the one list (it never stores evidence the check would refuse)", badMethod?.ok === false && /how the release was signed/.test(String(badMethod?.error)), badMethod)
  const memOff = memSupabase({}, { missingTables: ["on_camera_releases"] })
  const off = (await v([{ releaseId: "rel-1", name: "Sample Client" }], "render", memOff)).r
  const offWrite = record ? (await drive(() => record(memOff, releaseInput()))).r : null
  const offRevoke = revoke ? (await drive(() => revoke(memOff, { brokerageId: T1, releaseId: "rel-1", revokedByUserId: USER1 }))).r : null
  check("Z17 PACKET-ONLY READ (m1470 NOT applied) the table absent → not switched on, HELD, naming the owner packet (fail closed)",
    off?.ok === false && off?.state === "not_switched_on" && /m1470/.test(off.reasons.join(" ")), off)
  check("Z17 PACKET-ONLY WRITE (m1470 NOT applied) recording against the absent table refuses in words — never a silent success",
    offWrite?.ok === false && /not switched on/.test(offWrite.error), offWrite)
  check("Z17 PACKET-ONLY REVOKE (m1470 NOT applied) withdrawing against the absent table refuses in words",
    offRevoke?.ok === false && /not switched on/.test(offRevoke.error), offRevoke)
  const attach = fn(vs, "attachOnCameraReleaseToVideo")
  const memOffV = memSupabase({ ai_video_projects: [{ id: "v-off", brokerage_id: T1, video_type: "testimonial", video_metadata: { brand: "kept" } }] }, { missingTables: ["on_camera_releases"] })
  const offAttach = attach ? (await drive(() => attach(memOffV, { brokerageId: T1, videoId: "v-off", releaseId: "rel-1" }))).r : null
  check("Z17 PACKET-ONLY ATTACH (m1470 NOT applied) naming a release on a video against the absent table refuses in words and leaves the video untouched",
    offAttach?.ok === false && /not switched on/.test(String(offAttach?.error)) && JSON.stringify(memOffV.tables.ai_video_projects[0].video_metadata) === JSON.stringify({ brand: "kept" }), offAttach ?? "attachOnCameraReleaseToVideo is absent")

  // THE RENDER DOOR — evaluateVideoRenderHold (every render path passes through it).
  const evalHold = fn(hold, "evaluateVideoRenderHold")
  const memH = memSupabase({
    ai_video_projects: [
      { id: "proj-none", brokerage_id: T1, video_type: "testimonial", video_metadata: {} },
      { id: "proj-ok", brokerage_id: T1, agent_id: AG_REL, video_type: "testimonial", video_metadata: { on_camera_subjects: [{ release_id: relId, name: "Sample Client", attached_by: USER1 }] } },
      { id: "proj-cross", brokerage_id: T1, video_type: "market_update", video_metadata: { on_camera_subjects: [{ release_id: "rel-of-t2", name: "Neighbor" }] } },
    ],
    on_camera_releases: pinnedTo(memR.tables.on_camera_releases, relId, "proj-ok").concat([{ id: "rel-of-t2", brokerage_id: T2, subject_name: "Neighbor", is_minor: false, release_text_version: "2026-12-v1", uses_organic: true, uses_paid: true, signed_at: "2026-12-01T00:00:00Z", revoked_at: null }]),
    agents: relVideoSeed().agents,
  })
  const runHold = (projectId: string) => evalHold ? drive(() => evalHold({ supabase: memH, actor: ACTOR1, script: CAPTION, projectId, fileEscalation: false, catalogue: { state: "loaded", rows: [] } })) : Promise.resolve({ r: null as any, threw: "absent" })
  const onCam = (d: any) => (d?.reasons ?? []).some((r: string) => /on-camera release/.test(r))
  const hNone = (await runHold("proj-none")).r, hOk = (await runHold("proj-ok")).r, hCross = (await runHold("proj-cross")).r
  check("Z17 NEGATIVE the RENDER door holds a testimonial whose subject has no release — before a frame is rendered", hNone?.hold === true && hNone?.state === "red_flag" && onCam(hNone), hNone?.reasons)
  check("Z17 NEGATIVE the render door holds any video listing a person whose release belongs to another brokerage", hCross?.hold === true && onCam(hCross), hCross?.reasons)
  check("Z17 POSITIVE with the subject's recorded release the render door raises NO on-camera hold (other gates still judge the script)", !!hOk && !onCam(hOk), hOk?.reasons)
  const rv = revoke ? (await drive(() => revoke(memH, { brokerageId: T1, releaseId: relId, revokedByUserId: USER1, reason: "asked to come down" }))).r : null
  const revokedRow = memH.tables.on_camera_releases?.find((r) => r.id === relId)
  const hAfter = (await runHold("proj-ok")).r
  check("Z17 PACKET-ONLY REVOKE (m1470 NOT applied) the person withdraws: ONE counted, tenant-pinned stamp — and the same render is now HELD",
    rv?.ok === true && !!revokedRow?.revoked_at && revokedRow?.revoked_by === USER1 && revokedRow?.revoked_reason === "asked to come down" && hAfter?.hold === true && /withdrawn/.test((hAfter?.reasons ?? []).join(" ")), { rv, after: hAfter?.reasons })
  const rvAgain = revoke ? (await drive(() => revoke(memH, { brokerageId: T1, releaseId: relId, revokedByUserId: USER1 }))).r : null
  const rvCross = revoke ? (await drive(() => revoke(memH, { brokerageId: T2, releaseId: minor?.releaseId ?? "x", revokedByUserId: USER2 }))).r : null
  check("Z17 NEGATIVE a second withdrawal, or another brokerage's, matches no row and says so (zero rows is never success); the minor's release is untouched",
    rvAgain?.ok === false && rvCross?.ok === false && /no release with that reference/.test(String(rvAgain?.error)) && !memH.tables.on_camera_releases.find((r) => r.id === minor?.releaseId)?.revoked_at, { rvAgain, rvCross })

  // THE STAGING DOOR — stageVideoForPublication (organic public channels).
  const stage = fn(vs, "stageVideoForPublication")
  const stageRow = (id: string, metadata: Record<string, unknown>) => ({ id, brokerage_id: T1, agent_id: null, title: "Client story", video_type: "testimonial", audience_type: null, usage_intent: "public_marketing", contact_id: null, learning_module_id: null, approval_status: "draft", approved_by: null, status: "completed", compliance_status: "passed", video_url: "https://example.test/v.mp4", video_provider: "remotion", is_published: false, video_metadata: metadata })
  const memS = memSupabase({ ai_video_projects: [stageRow("v-flag", { testimonial_consent: { verified: true } }), { ...stageRow("v-rel", { on_camera_subjects: [{ release_id: minor?.releaseId ?? "x", name: "Sample Minor", attached_by: USER1 }] }), agent_id: AG_REL }], on_camera_releases: pinnedTo(memR.tables.on_camera_releases, minor?.releaseId, "v-rel"), brokerage_settings: [], agents: relVideoSeed().agents })
  const stageDeps = { approverFor: async () => ({ ok: true, userIds: [USER1], primaryUserIds: [USER1], basis: "simulated" }), brand: async () => ({ passed: true, violations: [] }), notify: async () => ({ sent: 0, errors: [] }) }
  const sFlag = stage ? (await drive(() => stage(memS, { brokerageId: T1, videoId: "v-flag" }, stageDeps))).r : null
  const sRel = stage ? (await drive(() => stage(memS, { brokerageId: T1, videoId: "v-rel" }, stageDeps))).r : null
  const blk = (x: any) => (x?.blockers ?? []).join(" | ")
  check("Z17 NEGATIVE a staff-typed `testimonial_consent.verified` flag no longer clears a testimonial for posting — the recorded release is required",
    sFlag?.ok === true && sFlag?.staged === true && /recorded on-camera release/.test(blk(sFlag)), sFlag)
  check("Z17 POSITIVE a recorded release that covers organic use clears the rights check at the staging door",
    sRel?.ok === true && sRel?.staged === true && !/on-camera release/.test(blk(sRel)) && memS.tables.ai_video_projects.find((r) => r.id === "v-rel")?.video_metadata?.staging?.rights?.checks?.some((c: any) => c.key === "on_camera_release" && c.ok === true), sRel)

  // ════ §C2 Z17 — THE ON-THE-SPOT DOOR: the person signs on the Video Staging screen and the release is named on the video ═══
  section("§C2 Z17 — the on-the-spot release door (session tenant, staff seat, the staging door's reach, a receipt)")
  const staffMod = await load("lib/auth/crm-contact-staff.ts")
  G.__ZV.isStaff = fn(staffMod, "isCrmContactStaff")
  check("the REAL staff-seat floor (lib/auth/crm-contact-staff.ts isCrmContactStaff) loads for the door's session seam", !!G.__ZV.isStaff, staffMod.__err)
  const doorMod = await load("app/dashboard/marketing/video-staging/actions.ts")
  const recordAct = fn(doorMod, "recordOnCameraReleaseAction"), withdrawAct = fn(doorMod, "withdrawOnCameraReleaseAction")
  const AGENT_A = U(0xaa1), AGENT_B = U(0xaa2)
  const seat = (over: Record<string, unknown> = {}) => ({ userId: USER1, agentId: AGENT_A, brokerageId: T1, teamId: null, userType: "agent", role: "agent", isAuthenticated: true, isImpersonating: false, ...over })
  const doorVideo = (id: string, brokerage: string, agent: string) => ({ id, brokerage_id: brokerage, agent_id: agent, title: "Client story", video_type: "testimonial", contact_id: null, video_metadata: { brand: "kept" } })
  const memD = memSupabase({ on_camera_releases: [], ai_video_projects: [doorVideo("v-own", T1, AGENT_A), doorVideo("v-other", T1, AGENT_B), doorVideo("v-t2", T2, U(0xbb1))] }, { uuidIds: true })
  G.__ZV.mem = memD
  const form = (over: Record<string, unknown> = {}) => ({ subjectName: "Sample Neighbor", isMinor: false, signedName: "Sample Neighbor", guardianName: "", guardianRelationship: "", guardianSignedName: "", usesOrganic: true, usesPaid: true, releaseTextVersion: "2026-12-v1", ...over })
  const act = async (ctx: any, f: () => Promise<any>) => { G.__ZV.ctx = ctx; G.__ZV.mem = memD; return (await drive(f)).r }
  const receiptsBefore = G.__ZV.receipts.length
  const own = recordAct ? await act(seat(), () => recordAct("v-own", { ...form(), brokerageId: T2 } as any)) : null
  const ownRow = memD.tables.on_camera_releases.find((r) => r.id === own?.releaseId)
  const ownSubjects = memD.tables.ai_video_projects.find((r) => r.id === "v-own")?.video_metadata?.on_camera_subjects ?? []
  const rec = G.__ZV.receipts.slice(receiptsBefore)
  check("Z17 POSITIVE the agent records the person's release ON THE SPOT for their own video: one row in the SESSION's brokerage (a body brokerage is ignored), recorded by the session user, tied to the video — and the release is named on the video",
    own?.success === true && memD.tables.on_camera_releases.length === 1 && ownRow?.brokerage_id === T1 && ownRow?.recorded_by === USER1 && ownRow?.video_project_id === "v-own" && ownSubjects.length === 1 && ownSubjects[0].release_id === own?.releaseId && memD.tables.ai_video_projects.find((r) => r.id === "v-own")?.video_metadata?.brand === "kept",
    { own, ownRow, ownSubjects })
  check("Z17 POSITIVE the door leaves ONE receipt: the session user and tenant, the action named, risk class LEGAL, subject the video",
    rec.length === 1 && rec[0]?.action === "marketing.on_camera_release.record" && rec[0]?.brokerageId === T1 && rec[0]?.actor?.userId === USER1 && rec[0]?.riskClass === "LEGAL" && rec[0]?.subject?.id === "v-own", rec)
  const memHD = memSupabase({ ai_video_projects: memD.tables.ai_video_projects.map((r) => ({ ...r })), on_camera_releases: memD.tables.on_camera_releases.map((r) => ({ ...r })) })
  const hDoor = evalHold ? (await drive(() => evalHold({ supabase: memHD, actor: ACTOR1, script: CAPTION, projectId: "v-own", fileEscalation: false, catalogue: { state: "loaded", rows: [] } }))).r : null
  check("Z17 POSITIVE after the door, the render door raises NO on-camera hold for that video", !!hDoor && !onCam(hDoor), hDoor?.reasons)
  const again = recordAct ? await act(seat(), () => recordAct("v-own", form({ subjectName: "Second Person", signedName: "Second Person", usesPaid: false }))) : null
  check("Z17 POSITIVE a second person on the same video is named beside the first (the list grows; nobody is replaced)",
    again?.success === true && (memD.tables.ai_video_projects.find((r) => r.id === "v-own")?.video_metadata?.on_camera_subjects ?? []).length === 2, again)
  const rowsBefore = memD.tables.on_camera_releases.length
  const metaOther = JSON.stringify(memD.tables.ai_video_projects.find((r) => r.id === "v-other")?.video_metadata)
  const refusedDoor = recordAct ? [
    await act(seat(), () => recordAct("v-other", form())),
    await act(seat(), () => recordAct("v-t2", form())),
    await act(seat({ userType: "contact", role: "contact" }), () => recordAct("v-own", form())),
    await act(seat({ isImpersonating: true }), () => recordAct("v-own", form())),
    await act(seat(), () => recordAct("v-own", form({ isMinor: true, signedName: "", guardianName: "", guardianSignedName: "" }))),
    await act(seat(), () => recordAct("v-own", form({ releaseTextVersion: "2025-01-v0" }))),
  ] : []
  check("Z17 NEGATIVE the door refuses — and WRITES NOTHING — for another agent's video, another brokerage's video, a contact's seat, a session viewing as someone else, a minor with no guardian, and an out-of-date release text",
    refusedDoor.length === 6 && refusedDoor.every((x) => x?.success === false && typeof x?.error === "string") && memD.tables.on_camera_releases.length === rowsBefore && JSON.stringify(memD.tables.ai_video_projects.find((r) => r.id === "v-other")?.video_metadata) === metaOther,
    refusedDoor.map((x) => x?.error))
  const codeLike = /[0-9a-f]{8}-[0-9a-f]{4}|\b[a-z]+_[a-z_]+\b|PGRST|\b23\d{3}\b/
  check("Z17 POSITIVE CONTROL the code finder recognises an id, a snake_case name and a database code in a refusal",
    codeLike.test(`refused ${U(7)}`) && codeLike.test("video_project not found") && codeLike.test("PGRST204") && codeLike.test("error 23514") && !codeLike.test("Only the agent who made this video can record a release for it."))
  check("Z17 NEGATIVE each refusal is said in words a person can act on (no code, no id)",
    refusedDoor.length === 6 && refusedDoor.every((x) => !codeLike.test(String(x?.error ?? ""))), refusedDoor.map((x) => x?.error))
  const wd = withdrawAct && own?.releaseId ? await act(seat(), () => withdrawAct(own.releaseId, "asked to come down")) : null
  const memHW = memSupabase({ ai_video_projects: memD.tables.ai_video_projects.map((r) => ({ ...r })), on_camera_releases: memD.tables.on_camera_releases.map((r) => ({ ...r })) })
  const hWd = evalHold ? (await drive(() => evalHold({ supabase: memHW, actor: ACTOR1, script: CAPTION, projectId: "v-own", fileEscalation: false, catalogue: { state: "loaded", rows: [] } }))).r : null
  check("Z17 POSITIVE the withdrawal door stamps the person's withdrawal (receipted) and the video is HELD again at the render door",
    wd?.success === true && !!memD.tables.on_camera_releases.find((r) => r.id === own?.releaseId)?.revoked_at && G.__ZV.receipts.some((r: any) => r?.action === "marketing.on_camera_release.withdraw" && r?.brokerageId === T1) && hWd?.hold === true && /withdrawn/.test((hWd?.reasons ?? []).join(" ")), { wd, hold: hWd?.reasons })
  const wdCross = withdrawAct && again?.releaseId ? await act(seat({ brokerageId: T2, userId: USER2, agentId: U(0xbb1) }), () => withdrawAct(again.releaseId)) : null
  check("Z17 NEGATIVE another brokerage's staff cannot withdraw this brokerage's release (zero rows is said, the release stays open)",
    wdCross?.success === false && !memD.tables.on_camera_releases.find((r) => r.id === again?.releaseId)?.revoked_at, wdCross)
  const screen = stripComments(raw("app/dashboard/marketing/video-staging/staging-client.tsx"))
  const page = stripComments(raw("app/dashboard/marketing/video-staging/page.tsx"))
  check("Z17 the Video Staging screen offers the release where a video needs one: it calls both doors, shows the release text IN FULL with its version, and passes the version the person was shown",
    /recordOnCameraReleaseAction\(/.test(screen) && /withdrawOnCameraReleaseAction\(/.test(screen) && /\{release\.text\}/.test(screen) && /releaseTextVersion:\s*release\.version/.test(screen) && /ON_CAMERA_RELEASE_TEXT\b/.test(page) && /ON_CAMERA_RELEASE_TEXT_VERSION\b/.test(page),
    "the screen or the page does not wire the release door")

  // ════ §C3 Z17 — THE PAID-AD DOOR: a Director-made video is packaged from the Video Staging screen ═══════════════════════
  section("§C3 Z17 — the paid-ad package door (session tenant, the staging door's reach, the video's own master, a receipt)")
  const packageAct = fn(doorMod, "packageVideoAdAction")
  const mProps = { hook: "Homes here took 3 days longer to sell.", captionScript: "Homes in Cedar Hills took three days longer to sell in November.", stats: [{ label: "Median days on market", value: "24" }], brand: { licenseLine: "Licensed real estate broker · License 000000 (sample)" } }
  const kVideo = (id: string, agent: string, over: Record<string, unknown> = {}) => ({ id, brokerage_id: T1, agent_id: agent, title: "November numbers", video_type: "market_update", contact_id: null, listing_id: null, video_metadata: {}, provider_metadata: { composition_id: "MarketUpdateReel", input_props: mProps }, ...over })
  const memK = memSupabase({
    brokerages: brokerages(),
    ai_video_projects: [kVideo("k-own", AGENT_A), kVideo("k-other", AGENT_B), kVideo("k-noplan", AGENT_A, { provider_metadata: {} }),
      kVideo("k-test", AGENT_A, { video_type: "testimonial", provider_metadata: { composition_id: "TestimonialReel", input_props: { quote: CAPTION, captionScript: CAPTION } } })],
    ad_campaigns: [{ id: "camp-k1", brokerage_id: T1, agent_user_id: USER1, campaign_name: "November numbers", created_at: iso(3) }, { id: "camp-k2", brokerage_id: T1, agent_user_id: U(0xcc2), campaign_name: "Someone else's", created_at: iso(2) }, { id: "camp-kt2", brokerage_id: T2, agent_user_id: USER2, campaign_name: "Not yours", created_at: iso(1) }],
    marketing_assets: [], ad_creative_variations: [], on_camera_releases: [],
  }, { uuidIds: true })
  const adForm = (over: Record<string, unknown> = {}) => ({ campaignId: "camp-k1", format: "market_update", hooks: ["Homes here took 3 days longer to sell.", "Is the market slowing down here?", "The one number that changed this month."], hold: "If you are deciding this season, time on market changes your plan.", proofText: "Median days on market: 24, up 3 days from October.", proofSource: "sample MLS closed sales", proofAsOf: "2026-11-30", ask: "Ask for the full November report.", partnershipMode: "none", ...over })
  const actK = async (ctx: any, f: () => Promise<any>) => { G.__ZV.ctx = ctx; G.__ZV.mem = memK; return (await drive(f)).r }
  const kReceipts = G.__ZV.receipts.length
  const kOk = packageAct ? await actK(seat(), () => packageAct("k-own", { ...adForm(), brokerageId: T2 } as any)) : null
  const kCre = memK.tables.ad_creative_variations ?? [], kAss = memK.tables.marketing_assets ?? []
  const kRec = G.__ZV.receipts.slice(kReceipts)
  check("Z17 POSITIVE the agent packages their own Director-made video from the screen: three DRAFT creatives in the SESSION's brokerage (a body brokerage is ignored), each planned at four placements from the video's OWN master, the brokerage named on it",
    kOk?.success === true && kOk.creatives === 3 && kOk.placementsPerCreative === 4 && kCre.length === 3 && kCre.every((c) => c.brokerage_id === T1 && c.ad_campaign_id === "camp-k1" && c.approval_status === "draft") && kAss.length === 3 && kAss.every((a) => a.brokerage_id === T1 && a.metadata?.video_ad?.composition_id === "MarketUpdateReel" && a.metadata.video_ad.placements.every((p: any) => p.render_props?.captionScript === mProps.captionScript && p.render_props?.brand?.licenseLine === mProps.brand.licenseLine)),
    kOk)
  check("Z17 POSITIVE the package door leaves ONE receipt: the session user and tenant, the action named, risk class LOW_RISK_WRITE (drafts only), subject the video",
    kRec.length === 1 && kRec[0]?.action === "marketing.video_ad.package" && kRec[0]?.brokerageId === T1 && kRec[0]?.actor?.userId === USER1 && kRec[0]?.riskClass === "LOW_RISK_WRITE" && kRec[0]?.subject?.id === "k-own", kRec)
  const kBefore = { a: kAss.length, c: kCre.length }
  const kRefused = packageAct ? [
    await actK(seat(), () => packageAct("k-other", adForm())),
    await actK(seat({ userType: "contact", role: "contact" }), () => packageAct("k-own", adForm())),
    await actK(seat({ isImpersonating: true }), () => packageAct("k-own", adForm())),
    await actK(seat(), () => packageAct("k-noplan", adForm())),
    await actK(seat(), () => packageAct("k-own", adForm({ format: "neighborhood_spotlight" }))),
    await actK(seat(), () => packageAct("k-own", adForm({ format: "market-update" }))),
    await actK(seat(), () => packageAct("k-own", adForm({ campaignId: "camp-kt2" }))),
    await actK(seat(), () => packageAct("k-own", adForm({ campaignId: "camp-k2" }))),
  ] : []
  check("Z17 NEGATIVE the package door refuses — and WRITES NOTHING — for another agent's video, a contact's seat, a session viewing as someone else, a video with no ad layout, a format it was not made as, a second spelling of a format, another brokerage's campaign and another agent's campaign",
    kRefused.length === 8 && kRefused.every((x) => x?.success === false && typeof x?.error === "string") && (memK.tables.marketing_assets ?? []).length === kBefore.a && (memK.tables.ad_creative_variations ?? []).length === kBefore.c,
    kRefused.map((x) => x?.error))
  check("Z17 NEGATIVE each package refusal is said in words a person can act on (no code, no id)", kRefused.length === 8 && kRefused.every((x) => !codeLike.test(String(x?.error ?? ""))), kRefused.map((x) => x?.error))
  const kHeld = packageAct ? await actK(seat(), () => packageAct("k-test", adForm({ format: "client_testimonial", hooks: ["We lost two offers.", "What changed for them?", "One thing made the difference."], proofText: CAPTION, proofSource: null, proofAsOf: null, ask: "Ask how we would write yours." }))) : null
  check("Z17 NEGATIVE a testimonial whose person on camera has no recorded release is HELD at the package door — nothing is written, and the reason is said",
    kHeld?.success === false && /release/.test(String(kHeld?.error)) && (memK.tables.ad_creative_variations ?? []).length === kBefore.c, kHeld)
  check("Z17 the Video Staging screen offers the paid-ad package for a video made from an ad layout: it calls the door, sends three hooks, and the page feeds the seven formats from the one vocabulary",
    /packageVideoAdAction\(/.test(screen) && /hooks:\s*\[form\.hook1,\s*form\.hook2,\s*form\.hook3\]/.test(screen) && /VIDEO_AD_FORMATS\.map\(/.test(page) && /adCampaigns=\{result\.adCampaigns\}/.test(page),
    "the screen or the page does not wire the paid-ad door")

  // ════ §D Z17 — THE PAID PACKAGE, THE LAUNCH DOOR, THE AUDIENCE DOOR ══════════════════════════════════════════════════════
  section("§D Z17 — the paid package (variants keep the layout, the permission and the legal lines) and the audience door")
  const pkg = fn(eng, "packageVideoAdCreative")
  const goodRel = memR.tables.on_camera_releases.find((r) => r.uses_paid === true && !r.revoked_at)
  const memP = memSupabase({ ad_campaigns: [{ id: "camp-1", brokerage_id: T1, campaign_name: "Spring stories", platform: "facebook" }, { id: "camp-t2", brokerage_id: T2, campaign_name: "Not yours" }], on_camera_releases: [{ ...goodRel, revoked_at: null }, ...(minor?.releaseId ? [memR.tables.on_camera_releases.find((r) => r.id === minor.releaseId)!] : [])], marketing_assets: [], ad_creative_variations: [], ...relVideoSeed() }, { uuidIds: true })
  const sheet = { hooks: HOOKS, hold: "They were buying their first home in a market that moved fast.", proof: { kind: "own_words", text: CAPTION, speakerName: "Sample Client", releaseId: goodRel?.id ?? "x" }, ask: "Ask how we would write yours." }
  const pkgInput = (over: Record<string, unknown> = {}) => ({
    brokerageId: T1, userId: USER1, campaignId: "camp-1", format: "client_testimonial", sheet,
    master: { inputProps: { quote: CAPTION, clientName: "Sample Client", captionScript: CAPTION }, brand: BRAND },
    onCameraSubjects: [{ release_id: goodRel?.id ?? "x", name: "Sample Client", attached_by: USER1 }], partnership: { mode: "whitelisted", partnerHandle: "@sample.partner", permissionRecordedAt: "2026-12-10T15:00:00Z" },
    destinationUrl: "https://example.test/stories", videoId: REL_VIDEO, ...over,
  })
  const pk = pkg ? (await drive(() => pkg(memP, pkgInput()))).r : null
  const assets = memP.tables.marketing_assets ?? [], creatives = memP.tables.ad_creative_variations ?? []
  check("Z17 POSITIVE one beat sheet with three hooks → three DRAFT creatives in the existing approval queue, each backed by one asset with four placements",
    pk?.ok === true && pk.creativeIds.length === 3 && pk.assetIds.length === 3 && pk.placementsPerCreative === 4 && creatives.length === 3 && creatives.every((c) => c.approval_status === "draft" && c.generated_from === "video_ad_beat_sheet" && c.brokerage_id === T1) && assets.length === 3,
    pk ?? "packageVideoAdCreative is absent")
  const va = assets.map((a) => a.metadata?.video_ad)
  check("Z17 POSITIVE every variant keeps the layout (same composition, four ratios, placement in the render props), the legal lines (brokerage + Equal Housing in every frame) and NO invented star rating",
    va.length === 3 && va.every((x) => x?.composition_id === "TestimonialReel" && RATIOS.every((r) => x.placements.some((p: any) => p.ratio === r && p.render_props?.placement === p.placement && p.render_props?.stars === null && p.brokerage_identified === true && p.disclosure_shown === true && p.media_url === null))))
  check("Z17 POSITIVE every variant keeps the recipient's permission: the release reference rides each asset, and the partnership is READINESS metadata — no ad-account call",
    va.length === 3 && va.every((x) => x.release_required === true && x.on_camera_subjects?.[0]?.release_id === goodRel?.id && x.partnership?.ready === true && x.partnership?.live_account_call === false) && assets.every((a) => a.rights?.on_camera_release_required === true))
  check("Z17 POSITIVE each variant carries its own hook and its hook angle (what the readback learns from)", new Set(va.map((x) => x?.hook)).size === 3 && va.every((x) => typeof x?.hook_angle === "string"))
  const before = { a: assets.length, c: creatives.length }
  const pkNoRel = pkg ? (await drive(() => pkg(memP, pkgInput({ onCameraSubjects: [] , sheet: { ...sheet, proof: { ...sheet.proof, releaseId: "missing-rel" } } })))).r : null
  const pkOrganic = pkg ? (await drive(() => pkg(memP, pkgInput({ onCameraSubjects: [{ release_id: minor?.releaseId ?? "x", name: "Sample Minor", attached_by: USER1 }] })))).r : null
  const pkCross = pkg ? (await drive(() => pkg(memP, pkgInput({ campaignId: "camp-t2" })))).r : null
  check("Z17 NEGATIVE no release on record → HELD before packaging; an organic-only release → HELD (paid advertising not covered); another tenant's campaign → refused — and NOTHING is written",
    pkNoRel?.ok === false && pkNoRel.status === "held" && pkOrganic?.ok === false && pkOrganic.status === "held" && /paid advertising/.test(pkOrganic.reasons.join(" ")) && pkCross?.ok === false && /no such campaign/.test(pkCross.reasons.join(" ")) && (memP.tables.marketing_assets ?? []).length === before.a && (memP.tables.ad_creative_variations ?? []).length === before.c,
    { pkNoRel, pkOrganic, pkCross })
  const pr = fn(pay, "partnershipReadiness")
  const prNo = pr?.({ mode: "whitelisted", partnerHandle: "@sample.partner" }), prYes = pr?.({ mode: "partnership", partnerHandle: "@sample.partner", permissionRecordedAt: "2026-12-10T15:00:00Z" })
  check("Z17 NEGATIVE a whitelisted ad with no recorded partner permission is NOT ready; with it, it is — and neither calls an account",
    prNo?.ready === false && /permission/.test(prNo.reason) && prYes?.ready === true && prNo?.live_account_call === false && prYes?.live_account_call === false, { prNo, prYes })

  // validateAdReadiness — the paid package at the existing validator.
  const validate = fn(pay, "validateAdReadiness")
  const fullPkg = (over: Record<string, unknown> = {}) => ({ format: "client_testimonial", placements: RATIOS.map((ratio) => ({ ratio, mediaUrl: `https://example.test/${ratio}.mp4`, thumbnailUrl: `https://example.test/${ratio}.jpg`, brokerageIdentified: true, disclosureShown: true })), partnership: { mode: "none", ready: true }, onCameraRelease: { required: true, coversPaid: true }, ...over })
  const adInput = (videoAd: unknown, targeting: Record<string, unknown> = {}) => ({ platform: "facebook", objective: "traffic", campaignName: "Spring stories", dailyBudgetUsd: 20, creative: { headline: "Client story", primaryText: "In their own words.", mediaAssetUrl: "https://example.test/9x16.mp4", destinationUrl: "https://example.test/stories", videoAd }, targeting: { locations: [{ city: "Cedar Hills", state: "OR", radiusMiles: 20 }], ...targeting }, specialAdCategory: "HOUSING" })
  const vOk = validate?.(adInput(fullPkg()))
  check("Z17 POSITIVE a complete package — four rendered, thumbnailed, identified placements and a paid release — is ready", vOk?.ready === true, vOk)
  const vMissing = validate?.(adInput(fullPkg({ placements: fullPkg().placements.filter((p: any) => p.ratio !== "16:9").map((p: any) => (p.ratio === "4:5" ? { ...p, thumbnailUrl: null } : p.ratio === "1:1" ? { ...p, brokerageIdentified: false } : p)) })))
  check("Z17 NEGATIVE a missing 16:9, an unthumbnailed 4:5 and a 1:1 that does not identify the brokerage are each refused by name",
    vMissing?.ready === false && vMissing.missing.includes("creative.videoAd.placement 16:9") && vMissing.missing.includes("creative.videoAd.placement 4:5 thumbnail") && vMissing.violations.some((x: string) => /1:1 placement does not identify the brokerage/.test(x)), vMissing)
  const vNoRel = validate?.(adInput(fullPkg({ onCameraRelease: { required: true, coversPaid: false, reason: "the release was withdrawn" }, partnership: { mode: "whitelisted", ready: false, reason: "no partner account is named" } })))
  check("Z17 NEGATIVE a person on camera without a paid release, and a whitelisted ad that is not ready, are violations — the ad cannot launch",
    vNoRel?.ready === false && vNoRel.violations.some((x: string) => /without a recorded on-camera release that covers paid advertising — the release was withdrawn/.test(x)) && vNoRel.violations.some((x: string) => /whitelisted ad is not ready/.test(x)), vNoRel)

  // THE LAUNCH DOOR — assembleAdFromCampaign re-checks the release for paid use; the packaged ad meets the SAME audience door.
  const assemble = fn(la, "assembleAdFromCampaign")
  const launchDb = (targeting: Record<string, unknown>, subjects: Array<Record<string, unknown>>) => {
  // FIXTURE MOVED (OI-W160-13): a picture ad carries the brokerage's logo, which the one brand resolver reads with the service client.
  const db = memSupabase({
    brokerages: [{ ...brokerages()[0], logo_url: "https://cdn.test/harbor-pine-logo.png" }],
    ad_campaigns: [{ id: "camp-L", brokerage_id: T1, platform: "facebook", objective: "traffic", campaign_name: "Spring stories", daily_budget: 20, targeting_config: targeting, status: "approved" }],
    ad_creative_variations: [{ id: "cr-L", brokerage_id: T1, ad_campaign_id: "camp-L", approval_status: "approved", headline: "Client story", primary_text: "In their own words.", description: "Client story", call_to_action: "LEARN_MORE", media_asset_url: "https://example.test/9x16.mp4", destination_url: "https://example.test/stories", source_marketing_asset_id: "ma-L", updated_at: "2026-12-12T00:00:00Z" }],
    marketing_assets: [{ id: "ma-L", brokerage_id: T1, metadata: { video_ad: { format: "client_testimonial", release_required: true, on_camera_subjects: subjects, video_id: REL_VIDEO, partnership: { mode: "none", ready: true }, placements: RATIOS.map((ratio) => ({ ratio, media_url: `https://example.test/${ratio}.mp4`, thumbnail_url: `https://example.test/${ratio}.jpg`, brokerage_identified: true, disclosure_shown: true })) } } }],
    on_camera_releases: memR.tables.on_camera_releases.map((r) => ({ ...r, revoked_at: null })),
    facebook_custom_audiences: [], ...relVideoSeed(),
  })
  G.__ZV.mem = db
  return db
  }
  const fair = { locations: [{ city: "Cedar Hills", state: "OR", radius_miles: 20 }] }
  const aOk = assemble ? (await drive(() => assemble("camp-L", launchDb(fair, [{ release_id: goodRel?.id, name: "Sample Client", attached_by: USER1 }])))).r : null
  const aOkV = aOk?.input ? validate?.(aOk.input) : null
  const noLogo = launchDb(fair, [{ release_id: goodRel?.id, name: "Sample Client", attached_by: USER1 }]); noLogo.tables.brokerages[0].logo_url = null
  const aBare = assemble ? (await drive(() => assemble("camp-L", noLogo))).r : null
  check("CONTROL the same package with no logo on file is held with the next step (the fixture logo is what lets it assemble)", aBare?.ok === false && /Add your logo/.test(String(aBare.error)), aBare)
  check("Z17 POSITIVE the launch door reads the package back (tenant-pinned), re-checks the release for PAID use, and the assembled ad is ready",
    aOk?.ok === true && aOk.input?.creative?.videoAd?.placements?.length === 4 && aOk.input.creative.videoAd.onCameraRelease?.coversPaid === true && aOkV?.ready === true, { aOk: aOk?.error ?? aOk?.input?.creative?.videoAd, v: aOkV })
  const aOrg = assemble ? (await drive(() => assemble("camp-L", launchDb(fair, [{ release_id: minor?.releaseId, name: "Sample Minor", attached_by: USER1 }])))).r : null
  const aOrgV = aOrg?.input ? validate?.(aOrg.input) : null
  check("Z17 NEGATIVE at launch, an organic-only release on a paid video ad is caught and the ad is NOT ready",
    aOrg?.ok === true && aOrg.input?.creative?.videoAd?.onCameraRelease?.coversPaid === false && aOrgV?.ready === false && aOrgV.violations.some((x: string) => /covers paid advertising/.test(x)), { v: aOrgV, va: aOrg?.input?.creative?.videoAd })
  const narrowed = { locations: [{ zip: "97005" }], age_min: 25, age_max: 45, interests: ["Hispanic culture"] }
  const aNar = assemble ? (await drive(() => assemble("camp-L", launchDb(narrowed, [{ release_id: goodRel?.id, name: "Sample Client", attached_by: USER1 }])))).r : null
  const aNarV = aNar?.input ? validate?.(aNar.input) : null
  const vio = (aNarV?.violations ?? []).join(" | ")
  check("Z17 NEGATIVE a packaged VIDEO ad meets the SAME housing audience door, which REFUSES a narrowed audience — age, a ZIP list, a protected-class interest",
    !!aNar?.input?.creative?.videoAd && aNarV?.ready === false && /cannot narrow by age/.test(vio) && /ZIP/i.test(vio) && /interest/.test(vio), { v: aNarV, video: !!aNar?.input?.creative?.videoAd })
  // The launch door RE-JUDGES the partnership from what is on record — a stored `ready: true` with no permission date is not ready.
  const wlDb = (partnership: Record<string, unknown>) => { const db = launchDb(fair, [{ release_id: goodRel?.id, name: "Sample Client", attached_by: USER1 }]); db.tables.marketing_assets[0].metadata.video_ad.partnership = partnership; return db }
  const aWl = assemble ? (await drive(() => assemble("camp-L", wlDb({ mode: "whitelisted", ready: true, partner_handle: "@sample.partner" })))).r : null
  const aWlOk = assemble ? (await drive(() => assemble("camp-L", wlDb({ mode: "whitelisted", ready: false, partner_handle: "@sample.partner", permission_recorded_at: "2026-12-10T15:00:00Z" })))).r : null
  const aWlV = aWl?.input ? validate?.(aWl.input) : null
  check("Z17 NEGATIVE at launch, a whitelisted package stored as ready with NO recorded permission is re-judged NOT ready (the stored flag is never trusted); with the permission on record it is ready",
    aWl?.input?.creative?.videoAd?.partnership?.ready === false && aWlV?.ready === false && aWlV.violations.some((x: string) => /whitelisted ad is not ready/.test(x)) && aWlOk?.input?.creative?.videoAd?.partnership?.ready === true,
    { stored: aWl?.input?.creative?.videoAd?.partnership, recorded: aWlOk?.input?.creative?.videoAd?.partnership })

  // ════ §E RA06 — ORIGINAL CREATIVE FROM PATTERNS ══════════════════════════════════════════════════════════════════════════
  section("§E RA06 — original creative from patterns, never copied wording; compliance-first beat sheets")
  const propose = fn(eng, "proposeCompetitorInspiredCreative")
  const RIVAL_H = "Thinking about selling this spring?"
  const RIVAL_C = "Our team sold forty seven homes on the east side last year, ask us how we did it and what yours could fetch."
  const rivalDb = () => memSupabase({ competitor_ads: [{ id: "ca-1", brokerage_id: T1, competitor_name: "Rival Realty (fake)", source_platform: "facebook", ad_headline: RIVAL_H, ad_copy: RIVAL_C, engagement_score: 88, first_seen_at: iso(40), last_seen_at: iso(1), ad_delivery_start: null, ad_delivery_stop: null }], brokerages: brokerages(), ad_campaigns: [], ad_creative_variations: [], marketing_assets: [] }, { uuidIds: true })
  const shingles = (t: string) => { const w = t.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter(Boolean); const s: string[] = []; for (let i = 0; i + 5 <= w.length; i++) s.push(w.slice(i, i + 5).join(" ")); return s }
  const sharesFive = (text: string) => { const mine = new Set(shingles(text)); return shingles(`${RIVAL_H} ${RIVAL_C}`).some((s) => mine.has(s)) }
  G.__ZV.prompts = []
  G.__ZV.aiReply = JSON.stringify({ variationName: "Original", headline: "What Could Your Home Sell For?", primaryText: "A calm look at what your home could sell for this season, with no promised number.", description: "No-pressure look", callToAction: "LEARN_MORE" })
  const dbA = rivalDb()
  const rA = propose ? (await drive(() => propose(T1, dbA))).r : null
  const promptA = G.__ZV.prompts.find((p: any) => p.feature === "ad_creative_competitor")?.prompt ?? ""
  check("RA06 POSITIVE the writer's prompt carries the ANGLE and the numbers — never the competitor's headline, body or any five of their words in a row",
    !!promptA && !promptA.includes(RIVAL_H) && !promptA.includes("forty seven") && !sharesFive(promptA) && /angle/.test(promptA), promptA.slice(0, 400))
  check("RA06 POSITIVE an original draft is staged as a DRAFT creative in the approval queue", rA?.proposed === 1 && dbA.tables.ad_creative_variations.some((c) => c.headline === "What Could Your Home Sell For?" && c.approval_status === "draft" && c.brokerage_id === T1), rA)
  G.__ZV.prompts = []
  G.__ZV.aiReply = JSON.stringify({ variationName: "Copy", headline: "Our team sold forty seven homes", primaryText: "Ask us how we did it on the east side last year.", description: "Sold", callToAction: "LEARN_MORE" })
  const dbB = rivalDb()
  const rB = propose ? (await drive(() => propose(T1, dbB))).r : null
  const stagedB = dbB.tables.ad_creative_variations?.find((c) => c.competitor_ad_id === "ca-1")
  check("RA06 NEGATIVE a draft that repeats five of the competitor's words in a row is REFUSED — the deterministic original stands, and the refusal is counted",
    rB?.refusedAsCopy === 1 && !!stagedB && !sharesFive(`${stagedB.headline} ${stagedB.primary_text} ${stagedB.description}`), { rB, staged: stagedB && { h: stagedB.headline, p: stagedB.primary_text } })
  // The copy finder is module-private (lib/ads/ad-creative-engine.ts) — its positive control is driven through the SAME door: a
  // draft sharing only a four-word run with the competitor is staged as written (the five-word NEGATIVE above is refused).
  G.__ZV.prompts = []
  G.__ZV.aiReply = JSON.stringify({ variationName: "Near", headline: "We sold forty seven houses there", primaryText: "A calm look at what your home could sell for this season.", description: "No-pressure look", callToAction: "LEARN_MORE" })
  const dbC = rivalDb()
  const rC = propose ? (await drive(() => propose(T1, dbC))).r : null
  check("RA06 POSITIVE CONTROL the copy finder does not fire on a four-word overlap — that draft is staged as written, while the five-word run above was refused",
    rC?.proposed === 1 && !rC?.refusedAsCopy && dbC.tables.ad_creative_variations.some((c) => c.headline === "We sold forty seven houses there" && c.approval_status === "draft") && rB?.refusedAsCopy === 1, rC)

  const assess = fn(ss, "assessVideoAdBeatSheet")
  const mk = (over: Record<string, unknown>) => ({ format: "market_update", hooks: ["Homes here took 3 days longer to sell.", "Is the market slowing down here?", "The one number that changed this month."], hold: "If you are deciding this season, time on market changes your plan.", proof: { kind: "sourced_figure", text: "Median days on market: 24, up 3 days from October.", source: "sample MLS closed sales", asOf: "2026-11-30" }, ask: "Ask for the full November report.", ...over })
  const good = assess?.(mk({}))
  check("RA06 POSITIVE a sourced market beat sheet is READY: three distinct hooks, Hook → Hold → Proof → Ask in order, the hook beat the first 3 seconds",
    good?.ready === true && good.hooks.length === 3 && good.beats.map((b: any) => b.beat).join(">") === "hook>hold>proof>ask" && good.beats[0].fromSeconds === 0 && good.beats[0].toSeconds === 3, good)
  const stat = assess?.(mk({ hooks: ["Prices jumped 12% here.", "Is the market slowing?", "The number that changed."] }))
  check("RA06 NEGATIVE an invented statistic (a 12% the proof does not carry) HOLDS the sheet", stat?.ready === false && stat.held.some((h: string) => /"12%"/.test(h)), stat?.held)
  const unsourced = assess?.(mk({ proof: { kind: "sourced_figure", text: "Median days on market: 24.", source: "", asOf: null } }))
  check("RA06 NEGATIVE a figure with no source and no as-of date HOLDS the sheet", unsourced?.ready === false && unsourced.held.some((h: string) => /no source/.test(h)) && unsourced.held.some((h: string) => /as-of date/.test(h)), unsourced?.held)
  const testi = assess?.({ format: "client_testimonial", hooks: HOOKS, hold: "They were buying their first home.", proof: { kind: "own_words", text: CAPTION, speakerName: "Sample Client" }, ask: "Ask how we would write yours." })
  check("RA06 NEGATIVE a testimonial with no recorded on-camera release HOLDS the sheet (never a fabricated testimonial)", testi?.ready === false && testi.held.some((h: string) => /on-camera release/.test(h)), testi?.held)
  const sold = assess?.({ format: "just_sold", hooks: ["Sold.", "How did this one go?", "Another one closed."], hold: "Three photos of the home.", proof: { kind: "recorded_result", text: "Closed this month." }, ask: "Thinking about your plans? Ask me." })
  check("RA06 NEGATIVE a result with no closed record behind it HOLDS the sheet (never a fabricated result)", sold?.ready === false && sold.held.some((h: string) => /invented/.test(h)), sold?.held)
  const pressure = assess?.(mk({ hooks: ["The #1 agent in Cedar Hills.", "Is the market slowing?", "The number that changed."], ask: "Act now — only 2 spots left." }))
  check("RA06 NEGATIVE an unsourced superlative and a pressure ask HOLD the sheet", pressure?.ready === false && pressure.held.some((h: string) => /superlative/.test(h)) && pressure.held.some((h: string) => /urgency/.test(h)), pressure?.held)
  const twoHooks = assess?.(mk({ hooks: ["One hook.", "one hook!"] }))
  check("RA06 NEGATIVE fewer than three DIFFERENT hooks (duplicates collapse) HOLDS the sheet", twoHooks?.ready === false && twoHooks.hooks.length === 1, twoHooks?.held)
  const directive: string = fn(ss, "videoAdWritingDirective")?.({ format: "neighborhood_spotlight" }) ?? ""
  check("RA06 POSITIVE the writing prompt is compliance-FIRST: the Fair Housing rule comes before the first beat, and it forbids inventing numbers, results or testimonials",
    directive.indexOf("FAIR HOUSING FIRST") > 0 && directive.indexOf("FAIR HOUSING FIRST") < directive.indexOf("1. HOOK") && /never invent a number, a result or a testimonial/.test(directive), directive.slice(0, 300))
  const planAd = fn(dir, "planVideoAd")
  let escalations = 0
  const esc = async () => { escalations++; return { ok: true } }
  const steer = planAd ? (await drive(() => planAd({ actor: ACTOR1, format: "neighborhood_spotlight", sheet: { hooks: ["Perfect for young families.", "Ten minutes from downtown.", "What is nearby?"], hold: "Parks and the Saturday market.", proof: { kind: "sourced_figure", text: "Median price $612K.", source: "sample MLS", asOf: "2026-11-30" }, ask: "Ask for the Cedar Hills guide." } }, { escalate: esc }))).r : null
  const clean = planAd ? (await drive(() => planAd({ actor: ACTOR1, format: "neighborhood_spotlight", sheet: { hooks: ["Ten minutes from downtown, and still this quiet.", "What is actually nearby?", "Two parks and a Saturday market."], hold: "Parks and the Saturday market.", proof: { kind: "sourced_figure", text: "Median price $612K.", source: "sample MLS", asOf: "2026-11-30" }, ask: "Ask for the Cedar Hills guide." } }, { escalate: esc }))).r : null
  check("RA06 NEGATIVE a hook that steers by family status is a HARD Fair Housing finding: escalated to a person, once — never auto-produced",
    steer?.status === "escalated" && steer.fairHousingFlags.length > 0 && escalations === 1, steer && { status: steer.status, flags: steer.fairHousingFlags })
  check("RA06 POSITIVE the same sheet written about the place (not the people) is ready, with no escalation", clean?.status === "ready" && escalations === 1, clean && { status: clean.status, held: clean.sheet?.held })
  const OWNED_PRODUCT = ["lib/video/script-structure.ts", "lib/video/media-variant-contract.ts", "lib/video/video-staging.ts", "lib/video/video-director.ts", "lib/video/format-learning.ts", "lib/ads/ad-creative-engine.ts", "lib/ads/creative-fatigue-runner.ts", "lib/ads/connectors/ad-payload.ts", "lib/ads/launch-assembler.ts", "remotion/components/AdPlacementChrome.tsx", "remotion/TestimonialReel.tsx", "remotion/MarketUpdateReel.tsx", "remotion/NeighborhoodSpotlightReel.tsx"]
  const REF = new RegExp(["street", "talk"].join("\\s*"), "i")
  const refHits = OWNED_PRODUCT.filter((f) => REF.test(raw(f)))
  check("RA06 the reference brand's name appears in none of the product files this lane wrote — code, strings or comments (POSITIVE CONTROL: the finder sees it in a specimen)",
    REF.test("inspired by Street Talk") && OWNED_PRODUCT.filter(has).length >= 12 && refHits.length === 0, refHits)

  // ════ §F RA08 — PERFORMANCE → THE NEXT STEP ══════════════════════════════════════════════════════════════════════════════
  section("§F RA08 — first-party performance on one channel produces the right next creative")
  const score = fn(fl, "scoreVideoAdOutcomes"), next = fn(fl, "recommendNextVideoAd"), loadOut = fn(fl, "loadVideoAdOutcomes")
  const sc = score?.([
    { format: "market_update", hookAngle: "value", impressions: 5000, clicks: 150, spend: 200, leads: 8, plays3s: 2000, thruplays: 800, linkClicks: 120 },
    { format: "client_testimonial", hookAngle: "social_proof", impressions: 3000, clicks: 60, spend: 90, leads: 0, plays3s: null, thruplays: null, linkClicks: null },
  ]) ?? []
  const mu = sc.find((x: any) => x.format === "market_update"), ct = sc.find((x: any) => x.format === "client_testimonial")
  check("RA08 POSITIVE hook rate (3-s plays ÷ impressions), hold rate (thruplays ÷ 3-s plays), link CTR (link clicks ÷ impressions) and CPL are computed and labelled MEASURED",
    mu?.hookRate?.basis === "measured" && Math.abs(mu.hookRate.value - 0.4) < 1e-9 && Math.abs(mu.holdRate.value - 0.4) < 1e-9 && Math.abs(mu.linkCtr.value - 0.024) < 1e-9 && mu.cpl?.basis === "measured" && mu.cpl.value === 25, mu)
  check("RA08 NEGATIVE absent counts are never zero: no plays → hook / hold NOT MEASURED; no link clicks → link CTR from all clicks, labelled INFERRED; no leads → CPL not measured",
    ct?.hookRate?.basis === "not_measured" && ct.hookRate.value === null && ct.holdRate.basis === "not_measured" && ct.linkCtr.basis === "inferred" && Math.abs(ct.linkCtr.value - 0.02) < 1e-9 && ct.cpl.basis === "not_measured", ct)
  const explore = next?.([]), learned = next?.(sc), tiredOut = next?.(sc, { tired: { format: "market_update", hookAngle: "value" } })
  check("RA08 POSITIVE no sampled data → EXPLORE (said); a sampled, clear winner → LEARNED, with its numbers in the reason",
    explore?.basis === "explore" && learned?.basis === "learned" && learned.format === "market_update" && /link CTR 2\.4% \(measured\)/.test(learned.why), { explore, learned })
  check("RA08 NEGATIVE the tired creative's own format + angle is never the next one", !!tiredOut && !(tiredOut.format === "market_update" && tiredOut.hookAngle === "value"), tiredOut)

  // loadVideoAdOutcomes — before and after the owner packet.
  const outcomeSeed = (): Record<string, Row[]> => ({
    ad_creative_variations: [{ id: "cv-a", brokerage_id: T1, ad_campaign_id: "c-a", approval_status: "approved", source_marketing_asset_id: "ma-a" }],
    marketing_assets: [{ id: "ma-a", brokerage_id: T1, metadata: { video_ad: { format: "market_update", hook_angle: "value", hook: "x" } } }],
    ad_performance: [{ brokerage_id: T1, ad_campaign_id: "c-a", impressions: 5000, clicks: 150, spend: 200, leads: 8, video_plays_3s: 2000, video_thruplays: 800, link_clicks: 120 }],
  })
  const lo1 = loadOut ? (await drive(() => loadOut(memSupabase(outcomeSeed()), T1))).r : null
  const lo2 = loadOut ? (await drive(() => loadOut(memSupabase(outcomeSeed(), { missingColumns: { ad_performance: ["video_plays_3s", "video_thruplays", "link_clicks"] } }), T1))).r : null
  check("RA08 PACKET-ONLY READ (m1471 NOT applied) with the video columns the outcomes read MEASURED counts (tenant-pinned, joined through the creative's asset)",
    lo1?.ok === true && lo1.rows.length === 1 && lo1.rows[0].plays3s === 2000 && lo1.rows[0].linkClicks === 120 && lo1.rows[0].format === "market_update", lo1)
  check("RA08 PACKET-ONLY READ (m1471 NOT applied) without them the read still runs: counts NULL (not measured), and the note names the owner packet",
    lo2?.ok === true && lo2.rows.length === 1 && lo2.rows[0].plays3s === null && lo2.rows[0].linkClicks === null && lo2.rows[0].impressions === 5000 && lo2.notes.some((n: string) => /m1471/.test(n)) && score?.(lo2.rows)?.[0]?.linkCtr?.basis === "inferred", lo2)
  const lo3 = loadOut ? (await drive(() => loadOut(memSupabase(outcomeSeed(), { refuse: { ad_performance: "permission denied" } }), T1))).r : null
  check("RA08 NEGATIVE a refused performance read FAILS in words — never an empty result that reads as \"no data\"", lo3?.ok === false && /ad performance unreadable/.test(String(lo3.error)), lo3)
  // One vocabulary (CLAUDE.md §6): a second spelling of a format is not scored as its own cell, and the skip is said. The
  // same seed with the ONE spelling (lo1 above) is the positive control — it scores.
  const offSeed = outcomeSeed()
  offSeed.ad_creative_variations.push({ id: "cv-b", brokerage_id: T1, ad_campaign_id: "c-b", approval_status: "approved", source_marketing_asset_id: "ma-b" })
  offSeed.marketing_assets.push({ id: "ma-b", brokerage_id: T1, metadata: { video_ad: { format: "market-update", hook_angle: "value", hook: "y" } } })
  offSeed.ad_performance.push({ brokerage_id: T1, ad_campaign_id: "c-b", impressions: 9000, clicks: 400, spend: 100, leads: 9, video_plays_3s: 5000, video_thruplays: 3000, link_clicks: 380 })
  const lo4 = loadOut ? (await drive(() => loadOut(memSupabase(offSeed), T1))).r : null
  check("RA08 NEGATIVE a creative stored under another spelling of a format is NOT scored as a cell of its own, and the skip is SAID (the one spelling still scores)",
    lo4?.ok === true && lo4.rows.length === 1 && lo4.rows[0].format === "market_update" && lo4.notes.some((n: string) => /outside the seven video-ad formats/.test(n)) && lo1?.notes?.length === 0, lo4)

  // ingest — the write path.
  const toRow = fn(ing, "toAdPerformanceRow"), insertReading = fn(ing, "insertAdPerformanceReading")
  const perfRow = (extra: Record<string, unknown>) => ({ impressions: 5000, clicks: 150, spend: 200, leads: 8, conversions: 0, ctr: 0.03, costPerLead: 25, revenue: 0, date: "2026-12-12", ...extra })
  const rowWith = toRow?.(T1, "c-a", perfRow({ videoPlays3s: 2000, videoThruplays: 800, linkClicks: 120 }))
  const rowWithout = toRow?.(T1, "c-a", perfRow({}))
  check("RA08 PACKET-ONLY WRITE (m1471 NOT applied) a reading writes the video counts ONLY when the platform reported them (absent is not zero)",
    rowWith?.video_plays_3s === 2000 && rowWith?.link_clicks === 120 && !!rowWithout && !("video_plays_3s" in rowWithout) && !("link_clicks" in rowWithout), { rowWith, rowWithout })
  const memI = memSupabase({ ad_performance: [] }, { missingColumns: { ad_performance: ["video_plays_3s", "video_thruplays", "link_clicks"] } })
  const ins = insertReading && rowWith ? (await drive(() => insertReading(memI, rowWith))).r : null
  check("RA08 PACKET-ONLY WRITE (m1471 NOT applied) before the packet the reading still lands — WITHOUT the video counts — and the drop is SAID",
    ins?.error === null && ins?.videoCountsDropped === true && memI.tables.ad_performance.length === 1 && !("video_plays_3s" in memI.tables.ad_performance[0]) && memI.tables.ad_performance[0].impressions === 5000, ins)

  // THE CONTRAST PAIR — two tenants, different first-party results, through the REAL fatigue door.
  const detect = fn(fat, "detectCreativeFatigue")
  const decaying = (brk: string, camp: string) => [0.031, 0.026, 0.017, 0.011].map((ctr, i) => ({ id: `h-${camp}-${i}`, brokerage_id: brk, ad_campaign_id: camp, ctr, captured_at: iso(16 - i * 4) }))
  const tenantSeed = (): Record<string, Row[]> => ({
    brokerages: brokerages(),
    ad_campaigns: [
      { id: "c1-win", brokerage_id: T1, campaign_name: "Market numbers" }, { id: "c1-tired", brokerage_id: T1, campaign_name: "Area tour" },
      { id: "c2-win", brokerage_id: T2, campaign_name: "Client stories" }, { id: "c2-tired", brokerage_id: T2, campaign_name: "Market numbers" },
    ],
    marketing_assets: [
      { id: "m1-win", brokerage_id: T1, metadata: { video_ad: { format: "market_update", hook_angle: "value", hook: "The number that changed." } } },
      { id: "m1-tired", brokerage_id: T1, metadata: { video_ad: { format: "neighborhood_spotlight", hook_angle: "curiosity", hook: "What is nearby?" } } },
      { id: "m2-win", brokerage_id: T2, metadata: { video_ad: { format: "client_testimonial", hook_angle: "social_proof", hook: "In our client's words." } } },
      { id: "m2-tired", brokerage_id: T2, metadata: { video_ad: { format: "market_update", hook_angle: "value", hook: "The number that changed." } } },
    ],
    ad_creative_variations: [
      { id: "v1-win", brokerage_id: T1, ad_campaign_id: "c1-win", approval_status: "approved", source_marketing_asset_id: "m1-win", headline: "Market", primary_text: "x", created_at: "2026-11-01T00:00:00Z" },
      { id: "v1-tired", brokerage_id: T1, ad_campaign_id: "c1-tired", approval_status: "approved", source_marketing_asset_id: "m1-tired", headline: "Area", primary_text: "x", created_at: "2026-11-01T00:00:00Z" },
      { id: "v2-win", brokerage_id: T2, ad_campaign_id: "c2-win", approval_status: "approved", source_marketing_asset_id: "m2-win", headline: "Stories", primary_text: "x", created_at: "2026-11-01T00:00:00Z" },
      { id: "v2-tired", brokerage_id: T2, ad_campaign_id: "c2-tired", approval_status: "approved", source_marketing_asset_id: "m2-tired", headline: "Market", primary_text: "x", created_at: "2026-11-01T00:00:00Z" },
    ],
    ad_performance: [
      { brokerage_id: T1, ad_campaign_id: "c1-win", impressions: 6000, clicks: 180, spend: 240, leads: 9, video_plays_3s: 2600, video_thruplays: 1000, link_clicks: 150 },
      { brokerage_id: T1, ad_campaign_id: "c1-tired", impressions: 5000, clicks: 40, spend: 200, leads: 1, video_plays_3s: 900, video_thruplays: 200, link_clicks: 30 },
      { brokerage_id: T2, ad_campaign_id: "c2-win", impressions: 6000, clicks: 200, spend: 240, leads: 10, video_plays_3s: 3000, video_thruplays: 1400, link_clicks: 170 },
      { brokerage_id: T2, ad_campaign_id: "c2-tired", impressions: 5000, clicks: 45, spend: 200, leads: 1, video_plays_3s: 800, video_thruplays: 150, link_clicks: 28 },
    ],
    ad_performance_history: [...decaying(T1, "c1-tired"), ...decaying(T2, "c2-tired")],
  })
  const memF = memSupabase(tenantSeed(), { uuidIds: true })
  G.__ZV.prompts = []
  G.__ZV.aiReply = "{}"
  const f1 = detect ? (await drive(() => detect({ brokerageId: T1, adCampaignId: "c1-tired", campaignName: "Area tour", copyGenerator: async () => null }, memF))).r : null
  const f2 = detect ? (await drive(() => detect({ brokerageId: T2, adCampaignId: "c2-tired", campaignName: "Market numbers", copyGenerator: async () => null }, memF))).r : null
  const ref1 = memF.tables.ad_creative_variations.find((c) => c.brokerage_id === T1 && c.generated_from === "fatigue_refresh")
  const ref2 = memF.tables.ad_creative_variations.find((c) => c.brokerage_id === T2 && c.generated_from === "fatigue_refresh")
  check("RA08 POSITIVE both tired campaigns are flagged by the REAL fatigue door and each stages ONE draft refresh in its own tenant",
    f1?.flagged === true && f2?.flagged === true && ref1?.approval_status === "draft" && ref2?.approval_status === "draft" && ref1?.ad_campaign_id === "c1-tired" && ref2?.ad_campaign_id === "c2-tired", { f1: f1 && { flagged: f1.flagged, risk: f1.decay?.fatigueRisk }, f2: f2 && { flagged: f2.flagged } })
  check("RA08 NEGATIVE CONTRAST PAIR two tenants with different first-party results get DIFFERENT next creatives — T1 a market update, T2 a client testimonial — never the same stock line",
    !!ref1 && !!ref2 && ref1.headline !== ref2.headline && ref1.headline === "The Number That Changed Here" && ref2.headline === "In Our Client's Own Words" && /learned/.test(String(ref1.variation_name)) && /learned/.test(String(ref2.variation_name)),
    { t1: ref1 && [ref1.headline, ref1.variation_name], t2: ref2 && [ref2.headline, ref2.variation_name] })
  const fatPrompts = G.__ZV.prompts.filter((p: any) => p.feature === "ad_creative_fatigue_refresh").map((p: any) => p.prompt)
  check("RA08 POSITIVE the writer is told the learned next step (format + angle + this tenant's own numbers), not only the decay",
    fatPrompts.length === 2 && /market update with a value hook/.test(fatPrompts[0]) && /client testimonial with a social proof hook/.test(fatPrompts[1]), fatPrompts.map((p: string) => p.slice(-260)))

  // ════ §G RA15 — BEFORE → AFTER, AND THE COMPOSITION-SOURCE PROOFS ════════════════════════════════════════════════════════
  section("§G RA15 — before → after against the base tree; composition-source proofs with positive controls")
  console.log(`  · BASELINE → AFTER (this tree): formats exportable to all four ratios = ${exportable.length} of 7 (base: no placement plan, 0); 9:16 request on TestimonialReel → ${size("TestimonialReel", { placement: "vertical_9x16" })} (base: 1080x1080)`)
  check(`RA15 formats exportable to all four ratios: ${exportable.length}/7 (the base tree has no placement plan — 0/7)`, exportable.length === 7)
  check("RA15 a 9:16 / 4:5 / 16:9 request renders at that frame (the base tree rendered every request at the registered 1080x1080)",
    ["vertical_9x16", "portrait_4x5", "landscape_16x9"].every((p) => size("TestimonialReel", { placement: p }) !== "registered"))
  // The cover's label rule is module-private in the composition; it is read from COMMENT-STRIPPED source (the rendered stills in
  // the lane report are the visual proof). The rule: the label says "5-Star Review" only when the rating given IS 5, the cover
  // renders that rule, and no other code in the composition prints the claim.
  const reelSrc = raw("remotion/TestimonialReel.tsx")
  const chipRule = (src: string) => {
    const code = stripComments(src)
    return /stars\s*===\s*5\s*\?\s*"5-Star Review"\s*:\s*"Client story"/.test(code) && (code.match(/5-star review/gi) ?? []).length === 1 && /\{\s*testimonialCoverChip\(\s*stars\s*\)\s*\}/.test(code)
  }
  check("RA15 POSITIVE CONTROL the cover-label reader rejects an unconditional \"5-STAR REVIEW\" beside the rule, and ignores the claim inside a comment",
    !chipRule(`${reelSrc}\nconst X = () => <span>5-STAR REVIEW</span>`) && chipRule(`${reelSrc}\n// a 5-Star Review would be claimed here`))
  check("RA15 NEGATIVE the testimonial cover no longer claims \"5-Star Review\" for a quote that carries no rating (it reads \"Client story\"); a real 5-star rating still shows",
    chipRule(reelSrc), "remotion/TestimonialReel.tsx does not carry the conditional cover label")
  // Composition source: every hook-cover composition READS `hook` (code, not a comment or a string) — the claim planPlacementSet relies on.
  const hookCovers: string[] = Array.isArray(mvc.HOOK_COVER_COMPOSITIONS) ? mvc.HOOK_COVER_COMPOSITIONS : []
  const readsHook = (src: string) => /\bhook\b/.test(blankStrings(stripComments(src)))
  const coverMiss = hookCovers.filter((id) => !readsHook(raw(`remotion/${id}.tsx`)))
  check("RA15 POSITIVE CONTROL the hook reader ignores `hook` in a comment or a string and sees it as code",
    !readsHook(`// hook here\nconst a = "hook"\n`) && readsHook(`const { hook } = props\n`))
  check(`RA15 every hook-cover composition (${hookCovers.join(", ")}) reads the hook prop in code`, hookCovers.length >= 3 && coverMiss.length === 0, coverMiss)
  const chromeSrc = blankStrings(stripComments(raw("remotion/components/AdPlacementChrome.tsx")))
  const chromeRaw = stripComments(raw("remotion/components/AdPlacementChrome.tsx"))
  const AD_REELS = ["remotion/TestimonialReel.tsx", "remotion/MarketUpdateReel.tsx", "remotion/NeighborhoodSpotlightReel.tsx"]
  const drawsChrome = (src: string) => /<AdPlacementChrome\b[^>]*\bplacement=\{/.test(blankStrings(stripComments(src)))
  check("RA15 POSITIVE CONTROL the chrome finder ignores a commented-out mount and sees a live one", !drawsChrome(`// <AdPlacementChrome placement={p} />`) && drawsChrome(`<AdPlacementChrome placement={placement} brokerageName={b} />`))
  check("RA15 every ad composition mounts the identity + disclosure chrome with the placement, and the chrome draws the brokerage name and the Equal Housing Opportunity line",
    AD_REELS.every((f) => drawsChrome(raw(f))) && /brokerageName/.test(chromeSrc) && /Equal Housing Opportunity/.test(chromeRaw), AD_REELS.filter((f) => !drawsChrome(raw(f))))
  console.log("  · RENDERED evidence (outside the guard, one Chromium): real stills of every ratio for the testimonial, market and neighborhood reels, before and after — listed with scores in the lane report.")

  console.log(`\n  · providers: ${G.__ZV.fetches} network attempts (every one refused), ${G.__ZV.signals} manager signals, ${G.__ZV.completions} completions — all counted stubs, nothing sent, posted or spent`)
  check("no door attempted a network request (no ad account, no post, no D-ID / ElevenLabs / Simli)", G.__ZV.fetches === 0, G.__ZV.fetches)

  // The blind spots print BEFORE the totals so the verdict is the last line (the lane contract; GUARD_EXIT-style readers read it).
  console.log(`\nBLIND SPOTS (published):
  · In memory, not the live database: on_camera_releases (m1470) and the ad_performance video columns (m1471) are NOT APPLIED. m1470's
    finality trigger, CHECKs and RLS run only in the owner's packet readback; memSupabase enforces no CHECK, no RLS, no trigger.
  · The render door is judged for the on-camera rule only; its other gates (Fair Housing scan, prohibited phrases, human verdict) are
    other guards' proofs. The staging door runs with simulated approver / brand / bell seams.
  · The placement renders themselves are RENDERED evidence (real stills, one Chromium, outside this guard); the guard proves the plan,
    the frame sizes and the composition source, not the pixels.
  · Partnership / whitelisting is READINESS metadata; no ad account, post, spend or provider is reachable from here (fetch is a counted
    refusal). The weekly per-agent video-post cadence is NOT built (honest shortfall — see the lane report).
  · The fatigue contrast pair uses the deterministic refresh (the model stub returns nothing usable); a model-written refresh is judged
    only by the prompt it is given.`)
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) console.log("FAILED:\n  - " + fails.join("\n  - "))
  console.log(failed === 0 ? "WAVE159_ZV_PASS" : "WAVE159_ZV_FAIL")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed\nWAVE159_ZV_FAIL`); process.exit(1) })
