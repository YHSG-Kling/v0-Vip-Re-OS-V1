// lib/video/tv-spot-produce.ts
//
// MAKE AN APPROVED PUBLIC-MARKETING VIDEO TV-READY AND RECORD WHAT WAS MEASURED (wave 143, lane 143F; owner:
// "videos are also created for TV ads").
//
//   approved public-marketing video (lib/video/public-video.ts classifyPublicVideo — the SAME gate YouTube uses: a TV
//   spot is a broadcast, so a client's / personal / unapproved / in-house video is refused by name)
//     → the script scanned ONCE MORE by the public-copy fair-housing gate (surface video_script; a "55+" claim needs the
//       tenant's verified exemption) — broadcast copy is the most public copy there is
//     → bytes fetched from the project's own hosted file
//     → lib/video/tv-spot-master.ts masterForTv (16:9 only; 1920×1080 / 29.97 / −24 LKFS / ≤ −2 dBTP; never trims duration)
//     → a caption SIDECAR (SRT + WebVTT) from the script (lib/video/caption-plan.ts — real alignment when it exists,
//       else an even-distribution ESTIMATE that is reported as an estimate)
//     → lib/video/tv-spot.ts evaluateTvSpot on the MEASURED mastered file
//     → hosted by the ONE media host (lib/remotion/media-host.ts — which runs the playability probe)
//     → recorded on ai_video_projects.video_metadata.tv_spot (the social master in video_url is untouched), under
//       withActionLedger evidence marketing.video.tv_spot_master, tenant-pinned and COUNTED.
//
// `ready` means every measurable check passed — it is not a promise a station will accept the file. A 17-second reel
// masters fine and reads `ready:false` (duration) with the reason: the platform never silently cuts a spot.
//
// Tenant comes from the caller (the server action resolves it from the SESSION). Every collaborator is a seam so
// scripts/tv-spot-guard.ts drives the whole path on an in-memory database with REAL ffmpeg bytes.

import "server-only"
import { classifyPublicVideo } from "./public-video"
import { buildCaptionPlan } from "./caption-plan"
import { captionCuesToSrt, captionCuesToWebVtt, evaluateTvSpot, TV_SPOT_SPEC, type TvSpotEvaluation, type TvSpotFacts, type TvSpotRecord } from "./tv-spot"
import { promises as fs } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { tvTrimGainDb } from "./tv-spot"
import { ffmpegAvailable, measureTvSpotFile, runFfmpeg, type TvMeasuredFacts } from "@/lib/remotion/music-mixer"

// TOMBSTONE: lib/video/tv-spot-master.ts merged here (its one importer); this file is the survivor.
// lib/video/tv-spot-master.ts
//
// THE TV MASTER — RE-MASTER A FINISHED FILE TO lib/video/tv-spot.ts (wave 143, lane 143F).
// ffmpeg-static (already a dependency; the same binary lib/remotion/music-mixer.ts runs) does the pass; the METER it reads before and after
// (container facts from `ffmpeg -i`, EBU R128 loudness with true peak — the SAME meter and parser the social master uses) is
// lib/remotion/music-mixer.ts (measureTvSpotFile).
//
// THE MASTER differs from the social master in exactly the ways the spec differs: 1920×1080 progressive at 29.97 fps
// (letter-boxed only from a 16:9 source — a vertical or square cut is REFUSED, not pillar-boxed), H.264 High / yuv420p /
// BT.709, 48 kHz stereo AAC at −24 LKFS with a −2 dBTP ceiling (loudnorm single pass, then ONE measured linear trim — the
// social master's pattern: single-pass loudnorm lands within ~1 LU on a short programme, the meter reads what it made).
// It NEVER trims duration: a 17-second reel is reported as "not a spot length", it is not silently cut.
//
// Every function takes bytes and returns bytes + facts; hosting and recording are lib/video/tv-spot-produce.ts's job.
// Never throws — a failed pass returns ok:false with the reason, and the input is untouched.

// The meter (ffmpeg -i report + EBU R128) is lib/remotion/music-mixer.ts:428 (measureTvSpotFile) — extracted so this pass imports it.
// TOMBSTONE (wave 159, lane 159P): lib/video/tv-spot-measure.ts was deleted. It and lib/podcast/episode-audio-measure.ts were the same
// meter written twice, each with its own copy of music-mixer.ts's ffmpeg-static loader; both merged onto lib/remotion/music-mixer.ts:356,
// which now also holds ffmpegAvailable, runFfmpeg, TvMeasuredFacts and measureTvSpotFile.

export type TvMasterOutcome =
  | { ok: true; buffer: Buffer; facts: TvMeasuredFacts; trimDb: number | null }
  | { ok: false; error: string }

/**
 * Re-master a finished 16:9 file to the TV spec. Refuses a source that is not 16:9 landscape or has no audio track.
 * Output is always 1920×1080 / 29.97 / H.264 / 48 kHz stereo AAC at −24 LKFS, ≤ −2 dBTP after the measured trim.
 */
export async function masterForTv(buffer: Buffer): Promise<TvMasterOutcome> {
  if (!ffmpegAvailable()) return { ok: false, error: "ffmpeg-static unavailable" }
  const before = await measureTvSpotFile(buffer)
  if (!before.ok) return { ok: false, error: `source could not be read: ${before.error}` }
  const s = before.facts
  if (s.width === null || s.height === null || s.height <= 0) return { ok: false, error: "source frame size could not be read" }
  const ratio = s.width / s.height
  if (Math.abs(ratio - TV_SPOT_SPEC.aspectRatio) / TV_SPOT_SPEC.aspectRatio > TV_SPOT_SPEC.aspectTolerance) {
    return { ok: false, error: `source is ${s.width}×${s.height} — not 16:9 landscape. A TV master is never made by pillar-boxing a vertical or square cut; render the 16:9 composition.` }
  }
  if (!s.hasAudio) return { ok: false, error: "source has no audio track — a spot with no sound is not a TV master" }

  const dir = await fs.mkdtemp(join(tmpdir(), "tv-spot-master-"))
  const inPath = join(dir, "in.mp4"), outPath = join(dir, "out.mp4"), trimPath = join(dir, "trim.mp4")
  try {
    await fs.writeFile(inPath, buffer)
    const t = TV_SPOT_SPEC.loudness
    await runFfmpeg([
      "-y", "-i", inPath,
      "-vf", `scale=${TV_SPOT_SPEC.width}:${TV_SPOT_SPEC.height}:force_original_aspect_ratio=decrease,pad=${TV_SPOT_SPEC.width}:${TV_SPOT_SPEC.height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30000/1001,format=yuv420p`,
      "-af", `loudnorm=I=${t.targetLkfs}:TP=${t.maxTruePeakDbtp}:LRA=7,aresample=${TV_SPOT_SPEC.audio.sampleRate}`,
      "-ac", String(TV_SPOT_SPEC.audio.channels), "-ar", String(TV_SPOT_SPEC.audio.sampleRate),
      "-c:v", "libx264", "-profile:v", "high", "-level:v", "4.0", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p",
      "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
      "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart",
      outPath,
    ])
    let out = await fs.readFile(outPath)
    let measured = await measureTvSpotFile(out)
    if (!measured.ok) return { ok: false, error: `mastered file could not be re-measured: ${measured.error}` }
    // THE MEASURED TRIM — single-pass loudnorm misses a short programme by up to ~1 LU; one read, one linear gain, the video copied.
    let trimDb: number | null = null
    if (measured.facts.integratedLufs !== null && measured.facts.truePeakDbtp !== null) {
      const gain = tvTrimGainDb({ integratedLufs: measured.facts.integratedLufs, truePeakDbtp: measured.facts.truePeakDbtp })
      trimDb = gain
      if (gain !== 0) {
        await runFfmpeg(["-y", "-i", outPath, "-map", "0:v", "-map", "0:a", "-c:v", "copy", "-af", `volume=${gain}dB`, "-c:a", "aac", "-b:a", "256k", "-ar", String(TV_SPOT_SPEC.audio.sampleRate), "-ac", String(TV_SPOT_SPEC.audio.channels), "-movflags", "+faststart", trimPath])
        out = await fs.readFile(trimPath)
        measured = await measureTvSpotFile(out)
        if (!measured.ok) return { ok: false, error: `trimmed file could not be re-measured: ${measured.error}` }
      }
    }
    return { ok: true, buffer: out, facts: measured.facts, trimDb }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}


type Svc = { from: (t: string) => any; storage?: unknown }

// TvSpotRecord + tvSpotOf moved to lib/video/tv-spot.ts (the pure judge) so the CTV provider path reads them without
// ffmpeg; re-exported here unchanged for this file's callers (app/actions/tv-spot.ts, scripts/tv-spot-guard.ts).
export { tvSpotOf, type TvSpotRecord } from "./tv-spot"

export interface ProduceTvSpotDeps {
  fetchBytes?: (url: string) => Promise<Buffer>
  master?: (buffer: Buffer) => Promise<TvMasterOutcome>
  host?: (svc: Svc, path: string, bytes: Buffer, contentType: string) => Promise<string>
  /** The tenant's recorded older-persons exemptions (default: loadOlderPersonsVerifications on svc). */
  olderPersons?: Awaited<ReturnType<typeof import("@/lib/compliance/fair-housing-older-persons-store").loadOlderPersonsVerifications>>
  now?: Date
}

const MAX_SOURCE_BYTES = 300 * 1024 * 1024

async function defaultFetch(url: string): Promise<Buffer> {
  if (!/^https:\/\//i.test(url)) throw new Error("the project's video file is not an https URL")
  const res = await fetch(url)
  if (!res.ok) throw new Error(`could not fetch the video file (${res.status})`)
  const len = Number(res.headers.get("content-length") ?? 0)
  if (len > MAX_SOURCE_BYTES) throw new Error(`the video file is ${Math.round(len / 1048576)} MB — over the ${MAX_SOURCE_BYTES / 1048576} MB master limit`)
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length > MAX_SOURCE_BYTES) throw new Error("the video file is over the master size limit")
  return buf
}

export type ProduceTvSpotResult =
  | { ok: true; ready: boolean; url: string; evaluation: TvSpotEvaluation; record: TvSpotRecord }
  | { ok: false; error: string }

export async function produceTvSpotMaster(
  svc: Svc,
  args: { brokerageId: string; videoId: string; actorUserId: string },
  deps: ProduceTvSpotDeps = {},
): Promise<ProduceTvSpotResult> {
  if (!args.brokerageId || !args.videoId || !args.actorUserId) return { ok: false, error: "Missing tenant, video or actor." }
  const { data: row, error: readErr } = await svc.from("ai_video_projects")
    .select("id, brokerage_id, title, video_type, audience_type, usage_intent, contact_id, learning_module_id, approval_status, status, compliance_status, video_url, script_content, video_metadata")
    .eq("id", args.videoId).eq("brokerage_id", args.brokerageId).maybeSingle()
  if (readErr) return { ok: false, error: `Could not read the video: ${readErr.message}` }
  if (!row) return { ok: false, error: "Video not found for this brokerage." }
  const p = row as { id: string; title: string | null; script_content: string | null; video_url: string | null; video_metadata: Record<string, unknown> | null } & Record<string, unknown>

  // A TV spot is a broadcast: the same classification YouTube rides.
  const verdict = classifyPublicVideo(p as never)
  if (!verdict.public) return { ok: false, error: `Not a public marketing video (${verdict.reason}) — a TV spot is broadcast, so client, personal, unapproved or in-house videos are refused.` }

  // The script is public copy: the fair-housing gate once more (a "55+" claim passes only against a verified exemption).
  const script = (p.script_content ?? "").trim()
  if (script) {
    const { scanPublicCopy } = await import("@/lib/kernel/marketing/public-copy-rewrite")
    const { loadOlderPersonsVerifications } = await import("@/lib/compliance/fair-housing-older-persons-store")
    const olderPersons = deps.olderPersons ?? (await loadOlderPersonsVerifications(svc, args.brokerageId))
    const scan = await scanPublicCopy(script, "video_script", { olderPersons })
    if (!scan.ok) return { ok: false, error: `Fair-housing review: the script still says ${scan.findings.map((f) => `"${f.phrase}"`).join(", ")} — resolve it before a TV master is made.` }
  }

  let source: Buffer
  try { source = await (deps.fetchBytes ?? defaultFetch)(String(p.video_url)) } catch (e) { return { ok: false, error: (e as Error).message } }
  const mastered = await (deps.master ?? masterForTv)(source)
  if (!mastered.ok) return { ok: false, error: mastered.error }

  // Captions: a sidecar from the script. Alignment is not stored on the project, so the timing is an honest ESTIMATE.
  const f = mastered.facts
  const fps = f.fps && f.fps > 0 ? f.fps : 30000 / 1001
  const totalFrames = Math.round((f.durationSeconds ?? 0) * fps)
  const plan = script && totalFrames > 0 ? buildCaptionPlan(script, totalFrames, fps, { maxWordsPerCue: 6 }) : { cues: [], timingSource: "empty" as const }
  const timing: TvSpotFacts["captions"]["timing"] = plan.cues.length === 0 ? "none" : plan.timingSource === "alignment" ? "alignment" : "even"
  const srt = captionCuesToSrt(plan.cues, fps), vtt = captionCuesToWebVtt(plan.cues, fps)
  const evaluation = evaluateTvSpot({ ...f, captions: { present: plan.cues.length > 0, timing } })

  const host = deps.host ?? (async (s: Svc, path: string, bytes: Buffer, contentType: string) => (await import("@/lib/remotion/media-host")).hostRenderedMedia(s, path, bytes, contentType))
  let url: string
  try { url = await host(svc, `${args.brokerageId}/tv-spots/${args.videoId}.mp4`, mastered.buffer, "video/mp4") } catch (e) { return { ok: false, error: (e as Error).message } }

  const now = (deps.now ?? new Date()).toISOString()
  const record: TvSpotRecord = {
    url, spec_version: TV_SPOT_SPEC.version, ready: evaluation.ready,
    checks: evaluation.checks.map((c) => ({ id: c.id, ok: c.ok, required: c.required, measured: c.measured })),
    warnings: evaluation.warnings, mastered_at: now, trim_db: mastered.trimDb,
    captions: { timing, srt, vtt }, authority: TV_SPOT_SPEC.authority,
  }
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const stamped = await withActionLedger<{ ok: true } | { ok: false; error: string }>(
    {
      brokerageId: args.brokerageId,
      action: "marketing.video.tv_spot_master",
      actor: { type: "user", userId: args.actorUserId },
      subject: { type: "ai_video_project", id: args.videoId },
      reasonCode: "HUMAN_REQUESTED",
      reasonDetail: `human request: TV master of video ${args.videoId} (${evaluation.ready ? "ready" : `not ready: ${evaluation.failed.map((c) => c.id).join(", ")}`})`,
      riskClass: "LOW_RISK_WRITE",
      systemSource: "video_tv_spot",
      detail: { spec_version: TV_SPOT_SPEC.version, ready: evaluation.ready, failed: evaluation.failed.map((c) => c.id), url },
    },
    async () => {
      const { data, error } = await svc.from("ai_video_projects")
        .update({ video_metadata: { ...(p.video_metadata ?? {}), tv_spot: record }, updated_at: now })
        .eq("id", args.videoId).eq("brokerage_id", args.brokerageId).select("id")
      if (error) return { ok: false as const, error: `Could not record the TV master: ${error.message}` }
      if ((data ?? []).length !== 1) return { ok: false as const, error: "Could not record the TV master: no row matched this brokerage + id." }
      return { ok: true as const }
    },
    {
      settle: (r) => r.ok ? { status: "executed", outcome: evaluation.ready ? "ready" : "not_ready", providerRef: url } : { status: "failed", outcome: "stamp_refused", error: r.error },
      replay: (claim) => ({ ok: false as const, error: `ledger refused the TV master record: ${claim.kind}` }),
    },
    { client: svc as never },
  )
  if (!stamped.ok) return { ok: false, error: stamped.error }
  return { ok: true, ready: evaluation.ready, url, evaluation, record }
}
