/**
 * lib/remotion/music-mixer.ts
 *
 * Wave 39 — background-music mix layer. Takes a rendered video
 * buffer (the bookend-stitched output) and an mp3 music URL, mixes
 * the music UNDER the existing audio (the agent's voiceover) at a
 * configurable volume, and returns the new buffer.
 *
 * Uses ffmpeg-static (already in deps for the D-ID composite path
 * — no new dependency). The filter graph:
 *   - [0:v] passthrough video
 *   - [1:a] loop the music + apply volume scaling + fade in/out
 *   - amix [0:a][1:a] -> mixed audio with the music sitting at
 *     the configured percentage of the voiceover
 *
 * ── FADES (wave 48, video-assembly audit) ───────────────────────────────────
 * TOMBSTONE — the filter graph used to be a FLAT volume() scale for the whole
 * track: music at (say) 20% from frame 0 straight through to the last frame,
 * cut off exactly where `amix duration=first` ends the mix. finish-spec.ts
 * declares `music: true` for nearly every composition in the registry and the
 * owner's brief for this wave named fades at intro/outro explicitly; a track
 * that snaps to full volume on frame 1 and hard-cuts on the last frame reads as
 * a mixing bug even though the DUCK (constant lower volume under narration) and
 * the NEVER-PAST-END rule (`-shortest` + `duration=first`, unchanged below) were
 * already correct. `buildMusicFilterGraph` is the missing half: two `afade`
 * stages appended to the SAME `[a1]` chain the volume/loop stages already build,
 * fading in from 0 at the start and fading out to 0 over the tail. PURE — no
 * ffmpeg, no I/O — so the graph string can be asserted without spawning a
 * process (`scripts/video-assembly-simulator.ts` §music).
 *
 * `videoSeconds` (the length of the video the music is being mixed onto, i.e.
 * `compositionSeconds(composition) + bookendSeconds` — the same number
 * render-coordinator already derives for the m313 narration pad) is what times
 * the fade-OUT: `afade=t=out:st=(videoSeconds-fadeOutSeconds)`. Optional and
 * honest about it — a caller with no video-length fact (an older call site, a
 * probe that failed) gets fade-IN only, never a fade-out timed against a
 * guessed length that could clip the middle of the track.
 *
 * Compliance note: music tracks attached via video_assets carry
 * license_url + license_attribution columns (m170). The CALLER
 * verifies the brokerage has a paid license for the track before
 * the music_asset row was added; this module trusts the row.
 */
import "server-only"
import { createRequire } from "node:module"
import { spawn } from "node:child_process"
import { promises as fs } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { MASTER_LOUDNESS, MASTER_TRIM_TOLERANCE_LU,
  buildMusicMixFilterGraph, buildMusicDuckFilterGraph, withMasterLoudness, buildMasterLoudnessStage,
  buildLoudnessMeasureStage, parseLoudnessMeasurement, masterTrimGainDb,
} from "./music-filter-graph"
import { MUSIC_SIDECHAIN_DUCK_SETTINGS } from "@/lib/video/realism-profile"
// The two file meters at the end of this file (measurePodcastAudio, measureTvSpotFile) read the probe with these pure parsers.
import { parseAudioInfo, type PodcastAudioFacts } from "@/lib/podcast/episode-audio-spec"
import { parseFfmpegInfo, type TvSpotFacts } from "@/lib/video/tv-spot"

// Re-exported unchanged so every existing caller of these names (including
// this file's own mixBackgroundMusic below) is unaffected by the split —
// lib/remotion/music-filter-graph.ts is the PURE half, moved out so
// scripts/video-assembly-simulator.ts can import it without dragging in
// `server-only` / ffmpeg-static / child_process. See that file's header.
export {
  buildMusicTrackFilter,
  buildMusicMixFilterGraph,
  buildMusicDuckFilterGraph,
  dbToLinearAmplitude,
  DEFAULT_MUSIC_FADE_IN_SECONDS,
  DEFAULT_MUSIC_FADE_OUT_SECONDS,
  type MusicFilterGraphInput,
  type MusicDuckFilterGraphInput,
  type SidechainDuckSettings,
} from "./music-filter-graph"

// createRequire, NOT a bare `require(...)` (lane 77D, LANE_RULES "no bare
// require"): package.json is "type":"module", so under an ESM execution
// context (tsx proofs, the smoke drill) the bare identifier does not exist and
// the load silently fell into the catch — FFMPEG_BIN null, every music mix
// "skipped: ffmpeg-static unavailable" with no ffmpeg ever tried. Same shape
// lib/providers/dispatch.ts moved to in wave 75.
let FFMPEG_BIN: string | null = null
try {
  const ffmpegStatic = createRequire(import.meta.url)("ffmpeg-static")
  FFMPEG_BIN = typeof ffmpegStatic === "string" ? ffmpegStatic : null
} catch {
  FFMPEG_BIN = null
}

export interface MixBackgroundMusicInput {
  videoBuffer:    Buffer
  musicUrl:       string
  /** 0-100. Default 20% sits the music well under voice. */
  musicVolumePct: number
  /** Loop the music to fill the video if the track is shorter. */
  loop:           boolean
  /**
   * Seconds of `videoBuffer` — composition seconds + any bookends already
   * stitched onto it. Optional; absent means fade-in only (see
   * buildMusicTrackFilter). Never used to trim or extend the video itself —
   * `amix duration=first` + `-shortest` below are what keep the mix locked to
   * the ACTUAL muxed video length regardless of what this number claims.
   */
  videoSeconds?:  number | null
  fadeInSeconds?: number
  fadeOutSeconds?: number
  /**
   * REAL sidechain ducking (wave 58): true when the caller knows [0:a] on
   * `videoBuffer` carries narration THIS render (render-coordinator's
   * `usedVoiceover` fact, not a guess) — the music then ducks dynamically
   * under the speech (sidechaincompress, MUSIC_SIDECHAIN_DUCK_SETTINGS) and
   * returns to the same bed level in the gaps, instead of sitting at one flat
   * scale for the whole track. Defaults to false — the ORIGINAL constant-level
   * behaviour — so every caller that does not opt in (or a video with no
   * narration to sidechain against) is byte-for-byte unaffected.
   */
  duckToNarration?: boolean
  /** Set the bed by MEASUREMENT: the ducked bed lands this many dB under the voice, whatever the bed file's own level.
   *  Applies on the sidechain path only; `musicVolumePct` is then the starting level of the measurement. */
  bedUnderVoiceDb?: number
  /** Seconds the voice speaks from the start — the window both streams are measured over. Absent = the whole file. */
  speechSeconds?: number
  /**
   * THE MASTER (wave 82C, cinema finish): end the graph with the loudness
   * stage (MASTER_LOUDNESS, -14 LUFS / -1 dBTP). Defaults to true — the music
   * pass is the LAST audio pass of a render, so it is where the finished file
   * is levelled. A mastered attempt that ffmpeg refuses falls back to the same
   * graph unmastered (never a silent render).
   */
  master?: boolean
}

export interface MixBackgroundMusicResult {
  ok:           boolean
  outputBuffer: Buffer
  skippedReason?: string
  error?:       string
  /** true when the SIDECHAIN graph actually rendered (not just requested) —
   *  the caller-visible fact for the audit trail / cache identity. false on
   *  the constant-level path, whether by choice or because the sidechain
   *  attempt fell back after an ffmpeg error (see the retry below). */
  ducked?:      boolean
  /** true when the loudness master stage actually rendered. */
  mastered?:    boolean
  /** Wave 86: the measured trim that followed the master (dB applied; 0 = landed on target). */
  masterTrimDb?: number | null
  /** The ducked bed's measured level under the voice, in dB, when it was set by measurement. */
  bedUnderVoiceDb?: number | null
}

export async function mixBackgroundMusic(
  input: MixBackgroundMusicInput,
): Promise<MixBackgroundMusicResult> {
  if (!FFMPEG_BIN) {
    return { ok: false, outputBuffer: input.videoBuffer, skippedReason: "ffmpeg-static unavailable" }
  }
  if (input.videoBuffer.length === 0) {
    return { ok: false, outputBuffer: input.videoBuffer, skippedReason: "empty video buffer" }
  }
  const volume = Math.max(0, Math.min(100, input.musicVolumePct)) / 100
  if (volume === 0) {
    return { ok: true, outputBuffer: input.videoBuffer, skippedReason: "music volume 0" }
  }

  const dir       = await fs.mkdtemp(join(tmpdir(), "remotion-mix-"))
  const videoPath = join(dir, "in.mp4")
  const musicPath = join(dir, "music.mp3")
  const outPath   = join(dir, "out.mp4")

  try {
    await fs.writeFile(videoPath, input.videoBuffer)

    // Download the music. Vercel Blob URLs are public; brokerage-
    // hosted CDN URLs are also public. We don't sign here.
    const musicRes = await fetch(input.musicUrl)
    if (!musicRes.ok) {
      return { ok: false, outputBuffer: input.videoBuffer, skippedReason: `music download failed (${musicRes.status})` }
    }
    const musicBuf = Buffer.from(await musicRes.arrayBuffer())
    await fs.writeFile(musicPath, musicBuf)

    const runMix = (filter: string) => new Promise<void>((resolve, reject) => {
      const proc = spawn(FFMPEG_BIN as string, [
        "-y",
        "-i", videoPath,
        "-stream_loop", input.loop ? "-1" : "0",
        "-i", musicPath,
        "-filter_complex", filter,
        "-map", "0:v",
        "-map", "[aout]",
        "-c:v", "copy",
        "-c:a", "aac",
        "-shortest",
        outPath,
      ], { stdio: ["ignore", "ignore", "pipe"] })
      let stderr = ""
      proc.stderr.on("data", (c) => { stderr += c.toString() })
      proc.on("error", reject)
      proc.on("close", (code) => {
        if (code !== 0) reject(new Error(`ffmpeg amix exit ${code}: ${stderr.slice(-512)}`))
        else resolve()
      })
    })

    // Constant-level graph — loop (optional) → volume → fade-in → fade-out
    // (see buildMusicMixFilterGraph header). `amix` with duration=first locks
    // the mixed audio to the VIDEO's length regardless of the music track's
    // own length or the fade math above; the loop on the music stream means
    // short tracks fill long videos without an audible tail-cut. Built
    // unconditionally — it is BOTH the historical default path AND the
    // fallback the sidechain attempt below retries with on failure.
    const constantFilter = buildMusicMixFilterGraph({
      loop: input.loop,
      volume,
      videoSeconds: input.videoSeconds ?? null,
      fadeInSeconds: input.fadeInSeconds,
      fadeOutSeconds: input.fadeOutSeconds,
    })

    let ducked = false
    let bedUnderVoiceDb: number | null = null
    let mastered = false
    const wantMaster = input.master ?? true
    if (input.duckToNarration) {
      // REAL sidechain ducking (wave 58) — the SAME bed-level chain as
      // constantFilter, plus sidechaincompress keyed off the narration at
      // [0:a]. Attempted FIRST when the caller says [0:a] carries narration
      // this render; on ANY ffmpeg failure (an unusual audio layout, a codec
      // ffmpeg-static can't sidechain against) we fall back to the constant
      // level rather than shipping a silent/failed render — "keeping the
      // constant level as the fallback when sidechain unavailable" per the
      // task brief, covering both "no narration to key off" (caller never
      // sets duckToNarration) and "sidechain attempt itself failed" (here).
      let bedVolume = volume
      let bedBoost = 1 // a bed file too quiet for the target even at unity is lifted before the graph
      if (input.bedUnderVoiceDb) {
        // Gain reduction follows the VOICE only, so the bed's level is linear in this gain: one measurement sets it.
        const probe = buildMusicDuckFilterGraph({ loop: input.loop, volume, videoSeconds: null, fadeInSeconds: 0, fadeOutSeconds: 0, duck: MUSIC_SIDECHAIN_DUCK_SETTINGS })
        const window = input.speechSeconds && input.speechSeconds > 0 ? ["-t", input.speechSeconds.toFixed(2)] : []
        const meter = (graph: string) => new Promise<number | null>((resolve) => {
          const proc = spawn(FFMPEG_BIN as string, ["-y", "-i", videoPath, "-stream_loop", input.loop ? "-1" : "0", "-i", musicPath, "-filter_complex", graph, "-map", "[m]", ...window, ...(window.length ? [] : ["-shortest"]), "-f", "null", "-"], { stdio: ["ignore", "ignore", "pipe"] })
          let err = ""
          proc.stderr.on("data", (c) => { err += c.toString() })
          proc.on("error", () => resolve(null))
          proc.on("close", () => resolve(parseLoudnessMeasurement(err)?.integratedLufs ?? null))
        })
        const [voice, bed] = [await meter("[0:a]ebur128=peak=true:framelog=quiet[m]"), await meter(probe.replace(/;\[0:a\]\[a1d\]amix[^;]*\[aout\]$/, ";[a1d]ebur128=peak=true:framelog=quiet[m]"))]
        if (voice !== null && bed !== null && bed > -69 && voice > -69) {
          const need = volume * Math.pow(10, (voice - input.bedUnderVoiceDb - bed) / 20)
          bedVolume = Math.min(1, need)
          bedBoost = Math.min(8, Math.max(1, need))
          bedUnderVoiceDb = Number((voice - (bed + 20 * Math.log10((bedVolume * bedBoost) / volume))).toFixed(1))
        } else console.warn("[music-mixer] the voice or the bed could not be measured; the set level is used")
      }
      const duckFilter = buildMusicDuckFilterGraph({
        loop: input.loop,
        volume: bedVolume,
        videoSeconds: input.videoSeconds ?? null,
        fadeInSeconds: input.fadeInSeconds,
        fadeOutSeconds: input.fadeOutSeconds,
        duck: MUSIC_SIDECHAIN_DUCK_SETTINGS,
      }).replace("[1:a]", bedBoost > 1 ? `[1:a]volume=${bedBoost.toFixed(4)},` : "[1:a]")
      if (wantMaster) {
        try {
          await runMix(withMasterLoudness(duckFilter))
          ducked = true
          mastered = true
        } catch (e) {
          console.warn("[music-mixer] mastered sidechain duck failed; retrying unmastered:", (e as Error).message)
        }
      }
      if (!ducked) {
        try {
          await runMix(duckFilter)
          ducked = true
        } catch (e) {
          console.warn("[music-mixer] sidechain duck failed; falling back to constant level:", (e as Error).message)
        }
      }
    }
    if (!ducked) {
      if (wantMaster) {
        try {
          await runMix(withMasterLoudness(constantFilter))
          mastered = true
        } catch (e) {
          console.warn("[music-mixer] mastered constant mix failed; retrying unmastered:", (e as Error).message)
        }
      }
      if (!mastered) await runMix(constantFilter)
    }

    let outBuf: Buffer = await fs.readFile(outPath)
    // THE MEASURED TRIM (wave 86): single-pass loudnorm misses a short programme's
    // target by up to ~1 LU (measured); one read of what it produced, one linear gain.
    let masterTrimDb: number | null = null
    if (mastered) {
      const trimmed = await trimToMasterTarget(outBuf)
      outBuf = trimmed.buffer
      masterTrimDb = trimmed.gainDb
    }
    return { ok: true, outputBuffer: outBuf, ducked, mastered, masterTrimDb, bedUnderVoiceDb: ducked ? bedUnderVoiceDb : null }
  } catch (e) {
    return { ok: false, outputBuffer: input.videoBuffer, error: (e as Error).message }
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

/**
 * THE MASTER WITHOUT A MUSIC PASS (wave 82C). A render whose finish is
 * music:false (TeammateExplainerReel, the slide compositions — "music fights the
 * voice") or whose stock library had no bed never reaches mixBackgroundMusic, so
 * it would leave unlevelled. This levels the video's own audio to the same
 * MASTER_LOUDNESS target with the video stream copied untouched. Any failure
 * returns the input buffer (ok:false + the reason) — never a silent render.
 */
export async function masterAudioLoudness(input: { videoBuffer: Buffer }): Promise<{ ok: boolean; outputBuffer: Buffer; skippedReason?: string; error?: string }> {
  if (!FFMPEG_BIN) return { ok: false, outputBuffer: input.videoBuffer, skippedReason: "ffmpeg-static unavailable" }
  if (input.videoBuffer.length === 0) return { ok: false, outputBuffer: input.videoBuffer, skippedReason: "empty video buffer" }
  const dir = await fs.mkdtemp(join(tmpdir(), "remotion-master-"))
  const inPath = join(dir, "in.mp4")
  const outPath = join(dir, "out.mp4")
  try {
    await fs.writeFile(inPath, input.videoBuffer)
    await new Promise<void>((resolve, reject) => {
      const proc = spawn(FFMPEG_BIN as string, [
        "-y", "-i", inPath,
        "-filter_complex", buildMasterLoudnessStage("[0:a]", "[aout]"),
        "-map", "0:v", "-map", "[aout]",
        "-c:v", "copy", "-c:a", "aac",
        outPath,
      ], { stdio: ["ignore", "ignore", "pipe"] })
      let stderr = ""
      proc.stderr.on("data", (c) => { stderr += c.toString() })
      proc.on("error", reject)
      proc.on("close", (code) => code === 0 ? resolve() : reject(new Error(`ffmpeg loudnorm exit ${code}: ${stderr.slice(-512)}`)))
    })
    // The same measured trim as the music pass (wave 86) — one loudness for every file.
    return { ok: true, outputBuffer: (await trimToMasterTarget(await fs.readFile(outPath))).buffer }
  } catch (e) {
    return { ok: false, outputBuffer: input.videoBuffer, error: (e as Error).message }
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

/**
 * THE MEASURED TRIM (wave 86, lane 86B). Reads the mastered file's integrated
 * loudness + true peak (the EBU R128 meter, ebur128 — audio only, no output), and when
 * it missed MASTER_LOUDNESS by more than the tolerance applies ONE linear gain
 * (music-filter-graph.ts masterTrimGainDb — capped by the true-peak ceiling), the
 * video stream copied untouched. Never throws: a measurement or a gain pass that
 * fails returns the file it was handed (gainDb null = not measured).
 */
export async function trimToMasterTarget(videoBuffer: Buffer): Promise<{ buffer: Buffer; gainDb: number | null }> {
  if (!FFMPEG_BIN || videoBuffer.length === 0) return { buffer: videoBuffer, gainDb: null }
  const dir = await fs.mkdtemp(join(tmpdir(), "remotion-trim-"))
  const inPath = join(dir, "in.mp4")
  const outPath = join(dir, "out.mp4")
  const run = (args: string[]) => new Promise<string>((resolve, reject) => {
    const proc = spawn(FFMPEG_BIN as string, args, { stdio: ["ignore", "ignore", "pipe"] })
    let stderr = ""
    proc.stderr.on("data", (c) => { stderr += c.toString() })
    proc.on("error", reject)
    proc.on("close", (code) => code === 0 ? resolve(stderr) : reject(new Error(`ffmpeg trim exit ${code}: ${stderr.slice(-400)}`)))
  })
  try {
    await fs.writeFile(inPath, videoBuffer)
    const measured = parseLoudnessMeasurement(await run(["-hide_banner", "-i", inPath, "-vn", "-af", buildLoudnessMeasureStage(), "-f", "null", "-"]))
    if (!measured) return { buffer: videoBuffer, gainDb: null }
    const capped = masterTrimGainDb(measured)
    // A programme whose peaks stop the linear gain short of the target (a music-led stretch inside a narrated film)
    // is lifted the whole way behind a limiter held under the true-peak ceiling.
    const wanted = Number((MASTER_LOUDNESS.integratedLufs - measured.integratedLufs).toFixed(1))
    const limited = measured.integratedLufs > -60 && wanted - capped > MASTER_TRIM_TOLERANCE_LU
    const gainDb = limited ? wanted : capped
    if (gainDb === 0) return { buffer: videoBuffer, gainDb: 0 }
    const filter = limited ? `volume=${gainDb}dB,alimiter=limit=0.84:level=false` : `volume=${gainDb}dB`
    await run(["-y", "-i", inPath, "-map", "0:v", "-map", "0:a", "-c:v", "copy", "-af", filter, "-c:a", "aac", "-b:a", "192k", "-ar", "48000", outPath])
    return { buffer: await fs.readFile(outPath), gainDb }
  } catch (e) {
    console.warn("[music-mixer] loudness trim skipped:", (e as Error).message)
    return { buffer: videoBuffer, gainDb: null }
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE ONE FFMPEG METER — what a media file itself can say: its container and stream facts from `ffmpeg -i`'s own report, and
// its integrated loudness and true peak from the EBU R128 meter (buildLoudnessMeasureStage / parseLoudnessMeasurement — the
// SAME meter trimToMasterTarget above reads). ffmpeg-static ships no ffprobe, so the report IS the probe. Two passes read it:
//   - the podcast assembly pass (lib/podcast/episode-audio.ts) measures an episode's audio: measurePodcastAudio;
//   - the TV mastering pass (lib/video/tv-spot-master.ts) measures a spot against the TV spec: measureTvSpotFile.
// Never throws: a failed read returns ok:false with the reason, and a runtime without the bundled binary says so by name.
//
// MERGED HERE (orphan doctrine §1.1, CLAUDE.md §6, architectural laws 1 "extend before replacing" and 2 "one canonical path";
// wave 159, lane 159P). lib/podcast/episode-audio-measure.ts and lib/video/tv-spot-measure.ts were the same meter written twice
// (wave 143, 143F), and each carried its OWN ffmpeg-static loader — the same createRequire block as FFMPEG_BIN at the top of
// this file, which already loads the binary, spawns it and measures loudness. Both files are deleted; every name they
// exported lives below and reads the one FFMPEG_BIN. Merged over from each, unchanged:
//   - podcast: the probe parser (parseAudioInfo), the refusal when ffmpeg finds no audio stream, the loudness pass on every
//     file, its temp prefix and in.mp3 input name;
//   - TV: the probe parser (parseFfmpegInfo), loudness measured only when the file has audio and with the video dropped (-vn),
//     the TvMeasuredFacts type, its temp prefix and in.mp4 input name;
//   - both: "ffmpeg-static unavailable" and "empty file" refusals, the temp directory removed in every outcome.
// One difference had to be settled: runFfmpeg's error kept the last 500 characters of stderr in the podcast copy and 600 in the
// TV copy. It keeps 600 now, so a podcast failure carries more of ffmpeg's own reason, never less. The mixing passes above keep
// their own spawn calls and messages untouched.
// Parity: scripts/wave159-p-guard.ts §4 drives both measures through this file on real ffmpeg output; the existing
// scripts/podcast-episode-audio-guard.ts and scripts/tv-spot-guard.ts import from here.
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** Is the bundled ffmpeg binary present? (false on a runtime that did not trace it into the function — the caller refuses by name.) */
export function ffmpegAvailable(): boolean {
  return FFMPEG_BIN !== null
}

/** Run the bundled ffmpeg; resolves with stderr (where ffmpeg reports), rejects on a non-zero exit unless `allowNonZero`. */
export function runFfmpeg(args: string[], opts: { allowNonZero?: boolean } = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn(FFMPEG_BIN as string, args, { stdio: ["ignore", "ignore", "pipe"] })
    let stderr = ""
    proc.stderr.on("data", (c) => { stderr += c.toString() })
    proc.on("error", reject)
    proc.on("close", (code) => (code === 0 || opts.allowNonZero ? resolve(stderr) : reject(new Error(`ffmpeg exit ${code}: ${stderr.slice(-600)}`))))
  })
}

type Measured<T> = { ok: true; facts: T } | { ok: false; error: string }

/** The shared pass: refuse without the binary or bytes, write the bytes to a private temp file, read it, always clean up. */
async function measureFile<T>(buffer: Buffer, tempPrefix: string, inputName: string, read: (inPath: string) => Promise<Measured<T>>): Promise<Measured<T>> {
  if (!FFMPEG_BIN) return { ok: false, error: "ffmpeg-static unavailable" }
  if (buffer.length === 0) return { ok: false, error: "empty file" }
  const dir = await fs.mkdtemp(join(tmpdir(), tempPrefix))
  const inPath = join(dir, inputName)
  try {
    await fs.writeFile(inPath, buffer)
    return await read(inPath)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

/** Measure an audio file: duration, codec, rate, channels, bitrate, integrated loudness and true peak. Never throws. */
export async function measurePodcastAudio(buffer: Buffer): Promise<Measured<PodcastAudioFacts>> {
  return measureFile(buffer, "podcast-measure-", "in.mp3", async (inPath) => {
    const info = parseAudioInfo(await runFfmpeg(["-hide_banner", "-i", inPath], { allowNonZero: true }))
    if (info.codec === null) return { ok: false, error: "ffmpeg could not read an audio stream from the file" }
    const m = parseLoudnessMeasurement(await runFfmpeg(["-hide_banner", "-i", inPath, "-af", buildLoudnessMeasureStage(), "-f", "null", "-"]))
    return { ok: true, facts: { ...info, integratedLufs: m?.integratedLufs ?? null, truePeakDbtp: m?.truePeakDbtp ?? null } }
  })
}

/** The facts the file itself can answer (captions are a sidecar the caller attaches). */
export type TvMeasuredFacts = Omit<TvSpotFacts, "captions">

/** Measure a file: container facts + (when it has audio) integrated loudness and true peak. Never throws. */
export async function measureTvSpotFile(buffer: Buffer): Promise<Measured<TvMeasuredFacts>> {
  return measureFile(buffer, "tv-spot-measure-", "in.mp4", async (inPath) => {
    // `ffmpeg -i file` with no output prints the stream report and exits 1 — that is the probe.
    const info = parseFfmpegInfo(await runFfmpeg(["-hide_banner", "-i", inPath], { allowNonZero: true }))
    let integratedLufs: number | null = null, truePeakDbtp: number | null = null
    if (info.hasAudio) {
      const m = parseLoudnessMeasurement(await runFfmpeg(["-hide_banner", "-i", inPath, "-vn", "-af", buildLoudnessMeasureStage(), "-f", "null", "-"]))
      integratedLufs = m?.integratedLufs ?? null
      truePeakDbtp = m?.truePeakDbtp ?? null
    }
    return { ok: true, facts: { ...info, integratedLufs, truePeakDbtp } }
  })
}
