/**
 * lib/remotion/music-filter-graph.ts
 *
 * THE PURE HALF of lib/remotion/music-mixer.ts's ffmpeg filter graph — split
 * out so it can be imported by a proof (scripts/video-assembly-simulator.ts)
 * without dragging in `server-only`, `ffmpeg-static`, `child_process`, or a
 * network fetch. music-mixer.ts re-exports these names unchanged, so every
 * existing caller of `buildMusicTrackFilter`/`buildMusicMixFilterGraph` is
 * unaffected — this is a move, not a new implementation (§6: one filter
 * graph, one place it is built).
 *
 * See music-mixer.ts's header for why the fades exist (wave 48 audit) and what
 * `videoSeconds` is for. PURE — no I/O, no ffmpeg, no server-only.
 */

import { compositionBookends } from "../video/duration-model"

/** Default fade lengths (seconds). Short enough to stay invisible at any
 *  composition length (the shortest music-eligible reel is 12s — ComingSoonReel
 *  — so 1.2s in / 1.5s out never overlaps at typical volumes), long enough that
 *  neither edge reads as a hard cut. */
export const DEFAULT_MUSIC_FADE_IN_SECONDS = 1.2
export const DEFAULT_MUSIC_FADE_OUT_SECONDS = 1.5

/**
 * Music fades DERIVED from the composition's own bookends: the bed swells under
 * the cover card (fade-in ≈ 80 % of the intro, 0.8-2 s) and resolves across the
 * outro card (fade-out = the outro, 1.5-3 s) — the voice ends, the music carries
 * the last picture out (an L-cut on the bed). An unregistered composition keeps
 * the mixer's defaults (the two constants above).
 *
 * WAVE 159 (lane 159P): MOVED here from lib/video/cinema-finish.ts, whose header already named this
 * file as the AUDIO MASTER's home ("MASTER_LOUDNESS + music fades derived from the composition's own
 * intro/outro lengths"). The music pass (lib/remotion/render-coordinator.ts) was the only server caller,
 * and it imported the whole Remotion-side finish layer — grade, cuts, blur windows, the Ken Burns
 * planner — for this one function. Same body, same name, same output for every composition.
 */
export function cinemaMusicFades(compositionId: string, fps = 30): { fadeInSeconds: number; fadeOutSeconds: number } {
  const { introFrames, outroFrames } = compositionBookends(compositionId)
  const f = fps > 0 ? fps : 30
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  return {
    fadeInSeconds: introFrames > 0 ? Number(clamp((introFrames / f) * 0.8, 0.8, 2).toFixed(2)) : DEFAULT_MUSIC_FADE_IN_SECONDS,
    fadeOutSeconds: outroFrames > 0 ? Number(clamp(outroFrames / f, 1.5, 3).toFixed(2)) : DEFAULT_MUSIC_FADE_OUT_SECONDS,
  }
}

export interface MusicFilterGraphInput {
  /** Loop the music to fill the video if the track is shorter. */
  loop: boolean
  /** 0-1, already clamped by the caller. */
  volume: number
  /**
   * Seconds of the video this music is being mixed onto (composition +
   * bookends). Required to time the fade-OUT against the real end of the
   * track; when absent (or non-positive) the graph fades in only — a fade-out
   * timed against an unknown length could as easily clip the middle of the
   * track as the tail, which is worse than no fade-out.
   */
  videoSeconds?: number | null
  fadeInSeconds?: number
  fadeOutSeconds?: number
}

/**
 * The `[1:a] → [a1]` filter chain: loop (optional) → volume → fade-in →
 * fade-out (when `videoSeconds` is known and longer than both fades combined).
 *
 * PURE. No ffmpeg, no I/O — the whole point is that this string can be
 * asserted directly (scripts/video-assembly-simulator.ts) without spawning a
 * binary or fetching a track.
 */
export function buildMusicTrackFilter(input: MusicFilterGraphInput): string {
  const volume = Math.max(0, Math.min(1, input.volume))
  const fadeIn = Math.max(0, input.fadeInSeconds ?? DEFAULT_MUSIC_FADE_IN_SECONDS)
  const fadeOut = Math.max(0, input.fadeOutSeconds ?? DEFAULT_MUSIC_FADE_OUT_SECONDS)
  const videoSeconds = Number.isFinite(input.videoSeconds) && (input.videoSeconds as number) > 0
    ? (input.videoSeconds as number)
    : null

  const stages: string[] = []
  stages.push(input.loop ? "aloop=loop=-1:size=2147483647" : null as unknown as string)
  stages.push(`volume=${volume.toFixed(Math.round(volume * 100) / 100 === volume ? 2 : 5)}`)
  if (fadeIn > 0) stages.push(`afade=t=in:st=0:d=${fadeIn.toFixed(2)}`)
  // Only time a fade-out against a REAL video length, and only when there is
  // room for it (a track shorter than both fades combined skips the fade-out
  // rather than emitting a negative start time).
  if (fadeOut > 0 && videoSeconds !== null && videoSeconds > fadeIn + fadeOut) {
    const start = videoSeconds - fadeOut
    stages.push(`afade=t=out:st=${start.toFixed(2)}:d=${fadeOut.toFixed(2)}`)
  }
  return `[1:a]${stages.filter(Boolean).join(",")}[a1]`
}

/** The full `-filter_complex` graph: the track filter above, mixed with the
 *  video's own audio at [0:a]. PURE — same reason as buildMusicTrackFilter. */
export function buildMusicMixFilterGraph(input: MusicFilterGraphInput): string {
  return [
    buildMusicTrackFilter(input),
    `[0:a][a1]amix=inputs=2:duration=first:dropout_transition=0[aout]`,
  ].join(";")
}

// ── SIDECHAIN DUCKING (wave 58, video-realism audit) ────────────────────────
// TOMBSTONE-ADJACENT NOTE (not a tombstone — nothing is deleted here): the
// realism-profile.ts research header (MUSIC / DUCKING section) named this gap
// explicitly: "This repo's mixer applies one constant level for the whole
// track rather than a sidechain... attack/release has no analog here —
// recorded as a real gap." `buildMusicDuckFilterGraph` below is that gap
// closed. It reuses `buildMusicTrackFilter` UNCHANGED (loop/volume/fades — the
// pre-gain "bed" level, the SAME musicVolumePct a caller already resolves, own
// row value or MUSIC_DUCK_VOLUME_PCT fallback) and adds ONE new stage:
// `sidechaincompress` keyed off the NARRATION track at [0:a] — the same
// channel `buildMusicMixFilterGraph` already mixes against, and by the time
// this runs in render-coordinator.ts it already carries the mixed-in
// narration (mixNarrationVoiceover runs before the music pass). The bed
// volume is unchanged; what changes is that the bed now dips FURTHER while
// speech is present and returns to that same bed level in the gaps, instead
// of sitting at one flat scale for the whole track — "ducks under speech"
// becomes a real per-sample decision instead of a constant multiply.
//
// Tuning (lib/video/realism-profile.ts MUSIC_SIDECHAIN_DUCK_SETTINGS,
// research-derived — see that file's header) sits inside ffmpeg's own
// documented `sidechaincompress` ranges (threshold 0.00097563-1 linear,
// ratio 1-20, attack/release in ms, makeup 1-64 linear) — every value below
// is clamped to that filter's actual accepted range so an out-of-range
// constant cannot silently produce a filter ffmpeg refuses to run.

/** dB → linear amplitude (the unit ffmpeg's audio filters — volume=,
 *  sidechaincompress's threshold/makeup — actually take). PURE arithmetic,
 *  no filter-specific clamping (callers clamp to the filter's own range). */
export function dbToLinearAmplitude(db: number): number {
  return Math.pow(10, db / 20)
}

export interface SidechainDuckSettings {
  /** dB (negative). Sidechain (narration) level above which ducking starts. */
  thresholdDb: number
  /** 1-20. Compression ratio applied once the narration crosses threshold. */
  ratio: number
  /** ms. How fast the music dips once speech starts. */
  attackMs: number
  /** ms. How fast the music returns to the bed level once speech stops. */
  releaseMs: number
  /** dB. Gain restored after compression. 0 = no makeup (the default — avoids
   *  the ducked-then-boosted track reading louder than the bed level chosen). */
  makeupDb?: number
}

export interface MusicDuckFilterGraphInput extends MusicFilterGraphInput {
  duck: SidechainDuckSettings
}

/** ffmpeg's own accepted ranges for `sidechaincompress` (libavfilter/
 *  af_sidechaincompress.c) — clamped to here so a bad constant cannot produce
 *  a filter string ffmpeg refuses to run at spawn time. */
const SIDECHAIN_THRESHOLD_RANGE: [number, number] = [0.00097563, 1]
const SIDECHAIN_RATIO_RANGE: [number, number] = [1, 20]
const SIDECHAIN_ATTACK_MS_RANGE: [number, number] = [0.01, 2000]
const SIDECHAIN_RELEASE_MS_RANGE: [number, number] = [0.01, 9000]
const SIDECHAIN_MAKEUP_RANGE: [number, number] = [1, 64]
const clamp = (v: number, [lo, hi]: [number, number]) => Math.max(lo, Math.min(hi, v))

/**
 * The DYNAMIC-ducking `-filter_complex` graph: the same bed-level track chain
 * as `buildMusicMixFilterGraph` (loop/volume/fade-in/fade-out, unchanged), then
 * `sidechaincompress` driven by the NARRATION at [0:a] pulls the bed down
 * further while speech is present, then `amix` mixes it back against [0:a].
 *
 * PURE — no ffmpeg, no I/O. The caller (music-mixer.ts) chooses THIS graph
 * only when it knows [0:a] actually carries narration (the video-buffer-in-
 * hand had a narration mux land on it this render); otherwise it falls back to
 * `buildMusicMixFilterGraph`'s constant level — sidechaining against a silent
 * or non-speech channel would never trigger and would just waste a filter
 * stage, so the caller's `usedVoiceover` fact IS the availability check.
 */
export function buildMusicDuckFilterGraph(input: MusicDuckFilterGraphInput): string {
  const threshold = clamp(dbToLinearAmplitude(input.duck.thresholdDb), SIDECHAIN_THRESHOLD_RANGE)
  const ratio = clamp(input.duck.ratio, SIDECHAIN_RATIO_RANGE)
  const attack = clamp(input.duck.attackMs, SIDECHAIN_ATTACK_MS_RANGE)
  const release = clamp(input.duck.releaseMs, SIDECHAIN_RELEASE_MS_RANGE)
  const makeup = clamp(dbToLinearAmplitude(input.duck.makeupDb ?? 0), SIDECHAIN_MAKEUP_RANGE)
  return [
    buildMusicTrackFilter(input),
    `[a1][0:a]sidechaincompress=threshold=${threshold.toFixed(6)}:ratio=${ratio.toFixed(2)}:` +
      `attack=${attack.toFixed(2)}:release=${release.toFixed(2)}:makeup=${makeup.toFixed(2)}[a1d]`,
    `[0:a][a1d]amix=inputs=2:duration=first:dropout_transition=0[aout]`,
  ].join(";")
}

// ── THE MASTER (wave 82, lane 82C — the cinema finish) ───────────────────────
// Nothing in the audio rail measured LOUDNESS: the narration mux and the music
// pass level voice against bed, but the finished file left at whatever level the
// sources summed to — two reels in the same feed could differ by 6-10 LU, which
// is the "amateur" tell a viewer hears before they see anything. The platforms
// normalise short-form playback around -14 LUFS integrated (EBU R128 s1 short-
// form supplement, tech.ebu.ch/publications/r128s1; the streaming convention);
// a conservative true-peak ceiling below 0 dBTP survives the platform's lossy
// re-encode (bchillmix.com 2026-09 "leave true-peak safety for platform
// processing"). loudnorm up-samples internally (to 192 kHz), so the stage ends
// with an explicit aresample to 48 kHz — the AAC/video convention.
// Single-pass loudnorm (dynamic mode) is used — a two-pass measured normalise
// would need a second spawn per render; recorded as the upgrade path.

export const MASTER_LOUDNESS = {
  integratedLufs: -14,
  truePeakDbtp: -1,
  loudnessRange: 11,
  sampleRate: 48000,
} as const

// ── THE MEASURED TRIM (wave 86, lane 86B) ────────────────────────────────────
// The single-pass (dynamic) loudnorm above does not land ON the target for a
// short programme — loudnorm's own author: "output integrated loudness may be off
// by a small amount if integration time is not sufficient. For precise integrated
// loudness, always use dual-pass mode" (k.ylo.ph/2016/04/04/loudnorm). Measured on
// the lane's real stitched films (EBU R128 ebur128 meter): -12.9, -14.7 and -14.7
// LUFS against a -14 target. So the master is followed by ONE measurement of the
// file it produced and, when it missed by more than MASTER_TRIM_TOLERANCE_LU, ONE
// linear gain — never above what keeps the true peak under the ceiling. (A full
// two-pass loudnorm would re-run the whole mix graph; the trim re-reads the audio
// only.) PURE halves here; music-mixer.ts runs them.

/** A master that lands within this of the target is left alone (LU). */
export const MASTER_TRIM_TOLERANCE_LU = 0.5
/** Headroom kept under the true-peak ceiling when trimming UP (dB). */
const TRIM_TP_MARGIN_DB = 0.1

/**
 * The measuring pass: the EBU R128 meter itself (ebur128, true peak on). Measured
 * with the same meter a platform — and the lane's proof — reads, not loudnorm's own
 * analysis (which read the lane's film 0.8 LU away from the meter). PURE.
 */
export function buildLoudnessMeasureStage(): string {
  return "ebur128=peak=true:framelog=quiet"
}

/** Parse the ebur128 Summary: integrated loudness (I, LUFS) + true peak (Peak, dBFS). PURE. */
export function parseLoudnessMeasurement(stderr: string): { integratedLufs: number; truePeakDbtp: number } | null {
  const at = stderr.lastIndexOf("Summary:")
  if (at < 0) return null
  const tail = stderr.slice(at)
  const i = Number(/\bI:\s*(-?[\d.]+|-inf) LUFS/.exec(tail)?.[1] ?? NaN)
  const tp = Number(/\bPeak:\s*(-?[\d.]+|-inf) dBFS/.exec(tail)?.[1] ?? NaN)
  return Number.isFinite(i) && Number.isFinite(tp) ? { integratedLufs: i, truePeakDbtp: tp } : null
}

/**
 * The linear gain (dB) that moves a measured master onto the target: 0 inside the
 * tolerance (or for silence), and never more than keeps the true peak at least
 * TRIM_TP_MARGIN_DB under MASTER_LOUDNESS.truePeakDbtp. PURE.
 */
export function masterTrimGainDb(measured: { integratedLufs: number; truePeakDbtp: number }): number {
  const m = MASTER_LOUDNESS
  if (!Number.isFinite(measured.integratedLufs) || measured.integratedLufs < -60) return 0 // silence / no programme
  let gain = m.integratedLufs - measured.integratedLufs
  // On target but over the ceiling is not left alone: the file is turned down until its peak is under it.
  if (measured.truePeakDbtp > m.truePeakDbtp) return Number(Math.min(gain, m.truePeakDbtp - TRIM_TP_MARGIN_DB - measured.truePeakDbtp).toFixed(1))
  if (Math.abs(gain) <= MASTER_TRIM_TOLERANCE_LU) return 0
  const peakRoom = m.truePeakDbtp - TRIM_TP_MARGIN_DB - measured.truePeakDbtp
  if (gain > peakRoom) gain = Math.max(0, peakRoom)
  return Number(gain.toFixed(1))
}

/** The master stage alone: `<in>loudnorm=I=-14:TP=-1:LRA=11,aresample=48000<out>`. PURE. */
export function buildMasterLoudnessStage(inputLabel = "[premaster]", outputLabel = "[aout]"): string {
  const m = MASTER_LOUDNESS
  return `${inputLabel}loudnorm=I=${m.integratedLufs}:TP=${m.truePeakDbtp}:LRA=${m.loudnessRange},aresample=${m.sampleRate}${outputLabel}`
}

/**
 * Append the master to a mix graph whose final label is `[aout]` — the label is
 * KEPT (the mixer maps `[aout]`), the pre-master mix is relabelled `[premaster]`.
 * A graph with no trailing `[aout]` is returned unchanged (nothing to master).
 */
export function withMasterLoudness(graph: string): string {
  if (!/\[aout\]$/.test(graph)) return graph
  return `${graph.replace(/\[aout\]$/, "[premaster]")};${buildMasterLoudnessStage("[premaster]", "[aout]")}`
}

/** PURE — the trim's gain and ffmpeg filter. A programme whose peaks stop the linear gain short of the target (a
 *  music-led stretch inside a narrated film) is lifted the whole way behind a limiter held under the ceiling. */
export function masterTrimFilter(measured: { integratedLufs: number; truePeakDbtp: number }, capped: number): { gainDb: number; filter: string | null } {
  const wanted = Number((MASTER_LOUDNESS.integratedLufs - measured.integratedLufs).toFixed(1))
  const limited = measured.integratedLufs > -60 && wanted - capped > MASTER_TRIM_TOLERANCE_LU
  const gainDb = limited ? wanted : capped
  return { gainDb, filter: gainDb === 0 ? null : limited ? `volume=${gainDb}dB,aresample=192000,alimiter=limit=0.79:level=false,aresample=48000` : `volume=${gainDb}dB` }
}
