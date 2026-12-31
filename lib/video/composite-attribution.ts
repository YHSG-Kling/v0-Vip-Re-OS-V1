/**
 * lib/video/composite-attribution.ts
 *
 * ffmpeg-based post-render compositor that burns the legally-required
 * brokerage attribution onto a D-ID video:
 *   - Brokerage / team logo composited in the bottom-right corner
 *   - 56px-tall semi-transparent attribution band along the bottom edge
 *     carrying "[Brokerage Name] · Lic #[Number] ([State]) · Agent Lic
 *     #[Number]    [⌂ Equal Housing Opportunity]"
 *
 * Architecture:
 *   1. Render the band as a PNG with Sharp (reuses the SVG approach the
 *      image pipeline already uses — keeps the band visually identical
 *      between video and image outputs).
 *   2. Download the input video + (optional) logo to /tmp.
 *   3. Spawn ffmpeg with a filter_complex that scales the logo, overlays
 *      it bottom-right, then overlays the band along the bottom.
 *   4. Read the output back as a Buffer for the caller to upload.
 *
 * SKIPPED when:
 *   - input.brand.mlsClean === true (MLS feed rules forbid agent /
 *     brokerage branding on listing media — even photos and videos)
 *   - No brokerage trade name, DBA, or team name is configured
 *
 * NEVER throws — the original input URL is always returned on failure
 * so the calling cron can fall back to the un-branded video. The
 * has_visual_brand_overlay boolean on the row tells the compliance
 * gate whether the overlay actually completed.
 */

import { spawn } from "node:child_process"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import sharp from "sharp"
import ffmpegPath from "ffmpeg-static"
import { callConnector } from "@/lib/agentic-os/connector-gateway"
import { logoStorage } from "@/lib/branding/logo-readable"
import { MAX_BRAND_BOOKEND_SECONDS } from "@/lib/video/realism-profile"
import {
  buildStitchPlan, parseFfmpegProbe, stitchCanvasFrom, stitchEncodeArgs,
  type BookendKind, type MediaProbe, type StitchJoin, type StitchRole,
} from "@/lib/video/stitch-graph"

export interface VideoAttributionBrand {
  /** The tenant whose storage folders the logo must sit in (none = the logo is held). */
  brokerageId?: string | null
  brokerageName?: string | null
  brokerageDba?: string | null
  brokerageLicense?: string | null
  brokerageLicenseState?: string | null
  teamName?: string | null
  agentLicense?: string | null
  logoUrl?: string | null
  /**
   * When true, no overlay is applied — MLS rules forbid agent / brokerage
   * branding on listing media submitted to the MLS feed. The function
   * returns the input buffer untouched.
   */
  mlsClean?: boolean
}

export interface CompositeVideoAttributionResult {
  outputBuffer: Buffer
  /** False means we returned the input untouched (skipped or failed) */
  overlayApplied: boolean
  /** Human-readable reason when overlayApplied=false */
  skippedReason?: string
}

const FFMPEG_BIN = ffmpegPath as unknown as string | null

export async function compositeVideoAttribution(opts: {
  inputVideoUrl: string
  /** When provided, used as the input bytes instead of downloading the URL —
   *  lets an upstream compositing step (b-roll cutaways) feed its buffer in
   *  so the attribution band lands ON TOP of the cutaways (compliance: the
   *  band must stay visible through the whole timeline). */
  inputVideoBuffer?: Buffer | null
  brand: VideoAttributionBrand
}): Promise<CompositeVideoAttributionResult> {
  if (!FFMPEG_BIN) {
    return await passthrough(opts.inputVideoUrl, "ffmpeg-static binary unavailable", opts.inputVideoBuffer)
  }
  if (opts.brand.mlsClean) {
    return await passthrough(opts.inputVideoUrl, "mls_clean", opts.inputVideoBuffer)
  }
  const tradeName = opts.brand.brokerageDba ?? opts.brand.brokerageName ?? opts.brand.teamName
  if (!tradeName) {
    return await passthrough(opts.inputVideoUrl, "no brokerage trade name configured", opts.inputVideoBuffer)
  }

  let workDir: string | null = null
  try {
    workDir = await mkdtemp(path.join(tmpdir(), "vip-vid-"))
    const inputPath  = path.join(workDir, "in.mp4")
    const bandPath   = path.join(workDir, "band.png")
    const logoPath   = path.join(workDir, "logo.png")
    const outputPath = path.join(workDir, "out.mp4")

    // ── 1. Input bytes: upstream buffer wins; otherwise download the URL ────
    if (opts.inputVideoBuffer && opts.inputVideoBuffer.length > 0) {
      await writeFile(inputPath, opts.inputVideoBuffer)
    } else {
      const videoRes = await downloadVideoBytes(opts.inputVideoUrl)
      if (!videoRes.ok || !videoRes.bytes) {
        return await passthrough(opts.inputVideoUrl, `Input fetch failed: ${videoRes.status}`)
      }
      await writeFile(inputPath, videoRes.bytes)
    }

    // ── 2. Probe input dimensions so the band is sized correctly ───────────
    const dims = await probeDimensions(inputPath)
    const videoWidth  = dims.width  ?? 1280
    const videoHeight = dims.height ?? 720

    // ── 3. Render the attribution band PNG ──────────────────────────────────
    const bandPng = await renderAttributionBand({
      width:  videoWidth,
      videoHeight,
      brand:  opts.brand,
      tradeName,
    })
    await writeFile(bandPath, bandPng)

    // ── 4. Optionally fetch logo ───────────────────────────────────────────
    let hasLogo = false
    if (opts.brand.logoUrl) {
      try {
        // THE ONE logo read (lib/branding/logo-readable.ts logoStorage): our bucket, the tenant's own folders, never a fetched URL.
        const logoBuf = await logoStorage.read(opts.brand.logoUrl, opts.brand.brokerageId ?? null)
        if (logoBuf) {
          // Normalize to PNG so ffmpeg's overlay filter always works
          const logoPng = await sharp(logoBuf).png().toBuffer()
          await writeFile(logoPath, logoPng)
          hasLogo = true
        }
      } catch {
        // logo is best-effort — band alone still satisfies attribution
      }
    }

    // ── 5. Run ffmpeg ───────────────────────────────────────────────────────
    const bandHeight = bandPngHeight(videoHeight)
    const targetLogoWidth = Math.max(60, Math.min(180, Math.round(videoWidth * 0.12)))
    const logoPad = Math.round(videoWidth * 0.02)
    const logoYOffset = bandHeight + logoPad  // sit just above the band

    // Build filter_complex string. When no logo, just overlay the band.
    let filter: string
    if (hasLogo) {
      filter =
        `[2:v]scale=${targetLogoWidth}:-1[lg];` +
        `[0:v][1:v]overlay=0:H-h[base];` +
        `[base][lg]overlay=W-w-${logoPad}:H-h-${logoYOffset}`
    } else {
      filter = `[0:v][1:v]overlay=0:H-h`
    }

    const args = [
      "-y",
      "-i", inputPath,
      "-i", bandPath,
      ...(hasLogo ? ["-i", logoPath] : []),
      "-filter_complex", filter,
      "-c:a", "copy",       // pass audio through untouched
      "-preset", "fast",
      "-movflags", "+faststart",
      outputPath,
    ]

    await runFfmpeg(args)

    const outputBuffer = await readFile(outputPath)
    return { outputBuffer, overlayApplied: true }
  } catch (err: any) {
    return await passthrough(opts.inputVideoUrl, err?.message ?? "ffmpeg failed")
  } finally {
    if (workDir) {
      await rm(workDir, { recursive: true, force: true }).catch(() => {})
    }
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Internals
// ────────────────────────────────────────────────────────────────────────────

/** Download video/asset bytes through the connector-gateway (absolute-url override). */
async function downloadVideoBytes(url: string): Promise<{ ok: boolean; status: number | null; bytes: Buffer | null }> {
  const res = await callConnector<Buffer>({
    connector: "asset-download", baseUrl: "", path: "", url, method: "GET",
    auth: { style: "none" }, responseType: "arraybuffer", timeoutMs: 120_000,
  })
  return { ok: res.ok && !!res.data, status: res.status, bytes: res.data }
}

async function passthrough(inputUrl: string, reason: string, inputBuffer?: Buffer | null): Promise<CompositeVideoAttributionResult> {
  try {
    // Upstream buffer wins — a b-roll-composited buffer must survive an
    // attribution skip (e.g. mls_clean) instead of re-downloading the raw URL.
    if (inputBuffer && inputBuffer.length > 0) {
      return { outputBuffer: inputBuffer, overlayApplied: false, skippedReason: reason }
    }
    const res = await downloadVideoBytes(inputUrl)
    if (!res.ok || !res.bytes) {
      throw new Error(`Input fetch failed: ${res.status}`)
    }
    return {
      outputBuffer:   res.bytes,
      overlayApplied: false,
      skippedReason:  reason,
    }
  } catch (err: any) {
    // If even the passthrough fetch fails, surface as an empty buffer with
    // the original reason so the caller decides what to do. The cron always
    // checks overlayApplied before swapping the video URL.
    return {
      outputBuffer:   Buffer.alloc(0),
      overlayApplied: false,
      skippedReason:  `${reason}; passthrough fetch failed: ${err?.message ?? "unknown"}`,
    }
  }
}

function bandPngHeight(videoHeight: number): number {
  return Math.max(48, Math.round(videoHeight * 0.07))
}

async function renderAttributionBand(opts: {
  width: number
  videoHeight: number
  brand: VideoAttributionBrand
  tradeName: string
}): Promise<Buffer> {
  const { width, videoHeight, brand, tradeName } = opts
  const height = bandPngHeight(videoHeight)
  const fontSize = Math.max(14, Math.round(height * 0.4))
  const pad      = Math.round(height * 0.4)

  const licenseParts: string[] = []
  if (brand.brokerageLicense) {
    const state = brand.brokerageLicenseState ? ` (${brand.brokerageLicenseState})` : ""
    licenseParts.push(`Lic #${brand.brokerageLicense}${state}`)
  }
  if (brand.agentLicense && brand.agentLicense !== brand.brokerageLicense) {
    licenseParts.push(`Agent #${brand.agentLicense}`)
  }
  const attributionTextParts: string[] = [tradeName]
  if (brand.teamName && brand.teamName !== tradeName) attributionTextParts.push(brand.teamName)
  attributionTextParts.push(...licenseParts)
  const attributionText = attributionTextParts.join(" · ")

  const xmlEscape = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

  const svg = `
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="${width}" height="${height}" fill="black" fill-opacity="0.55"/>
      <text x="${pad}" y="${height / 2}"
            font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}"
            fill="white" dominant-baseline="middle">
        ${xmlEscape(attributionText)}
      </text>
      <text x="${width - pad - 200}" y="${height / 2}"
            font-family="Arial, Helvetica, sans-serif" font-size="${Math.round(fontSize * 0.85)}"
            fill="white" dominant-baseline="middle">
        ⌂ Equal Housing Opportunity
      </text>
    </svg>
  `

  return await sharp(Buffer.from(svg)).png().toBuffer()
}

async function probeDimensions(filePath: string): Promise<{ width: number | null; height: number | null }> {
  if (!FFMPEG_BIN) return { width: null, height: null }
  // ffmpeg-static ships ffprobe-equivalent capability via ffmpeg -i; we parse
  // the stderr stream. Avoids a second binary dep.
  return new Promise((resolve) => {
    const proc = spawn(FFMPEG_BIN!, ["-i", filePath, "-hide_banner"])
    let stderr = ""
    proc.stderr.on("data", (chunk) => { stderr += chunk.toString() })
    proc.on("close", () => {
      const match = stderr.match(/, (\d+)x(\d+)[,\s]/)
      if (match) {
        resolve({ width: parseInt(match[1], 10), height: parseInt(match[2], 10) })
      } else {
        resolve({ width: null, height: null })
      }
    })
    proc.on("error", () => resolve({ width: null, height: null }))
  })
}

async function runFfmpeg(args: string[]): Promise<void> {
  if (!FFMPEG_BIN) throw new Error("ffmpeg-static binary unavailable")
  return new Promise((resolve, reject) => {
    const proc = spawn(FFMPEG_BIN!, args)
    let stderr = ""
    proc.stderr.on("data", (chunk) => { stderr += chunk.toString() })
    proc.on("close", (code) => {
      if (code === 0) resolve()
      else reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-400)}`))
    })
    proc.on("error", reject)
  })
}

// ============================================================================
// INTRO + OUTRO CONCAT — brokerage-curated bookend clips
// ============================================================================
//
// After the brand-overlay step has finished and the agent's branded talking
// head (or explainer) is in hand, optionally prepend an intro clip and
// append an outro clip from the brokerage's stock library
// (video_assets). The result is one seamless video the agent can post to
// any channel.
//
// THE STITCH (wave 86, lane 86B — owner: "professionally completed especially
// when stiching the full video together without any hiccups"). The graph is
// built by the PURE half, lib/video/stitch-graph.ts buildStitchPlan (proven by
// scripts/video-stitching-simulator.ts and a real render); this half probes the
// files, runs it and reports what it applied:
//   1. every segment is CONFORMED to the main render: its frame size (a
//      different shape gets a blurred cover fill, never bars), SAR 1, its fps
//      (probed — no literal 30), yuv420p, BT.709; audio 48 kHz stereo fltp;
//   2. a segment with NO audio stream gets an in-graph silent track of its
//      exact length — the old `[i:a]` on a silent sting failed the WHOLE stitch;
//   3. each segment is cut to an EXACT length (picture and sound the same
//      number), so a join can never drift;
//   4. every join is a 0.4 s DISSOLVE taken from held-frame + silence HANDLES —
//      no programme frame and no syllable is consumed or faded;
//   5. a brand sting is capped at MAX_BRAND_BOOKEND_SECONDS with its trimmed
//      sound faded (no click); a SPOKEN bookend (bookendKind "spoken" — the
//      listing-promo hybrid's D-ID hook + CTA) is NEVER trimmed.
//
// SKIPPED (returns the main bytes untouched, with the reason):
//   - no intro or outro URL; ffmpeg missing; a download or probe failure; a
//     length the plan needs could not be measured (a join timed against a
//     guess is the desync this exists to remove).

export interface ConcatIntroOutroInput {
  /** The branded main video buffer produced by the prior overlay step. */
  mainVideoBuffer: Buffer
  introVideoUrl?: string | null
  outroVideoUrl?: string | null
  /**
   * What the bookends ARE. "brand_sting" (default): a brokerage stock clip,
   * capped at MAX_BRAND_BOOKEND_SECONDS. "spoken": a presenter talking (the
   * hybrid D-ID hook/CTA) — never trimmed, a person is not cut off mid-sentence.
   */
  bookendKind?: BookendKind
}

/**
 * concatIntroOutro's result says how much OUTPUT TIME each applied bookend adds
 * around the main programme (lane 85E asked for the applied, not the recorded,
 * length; lane 86B makes it the exact plan number): `introSeconds` is where the
 * main programme's first frame now plays (intro + its dissolve), `outroSeconds`
 * is what follows the main's last frame (dissolve + outro). The render
 * coordinator places the narration and times the music fade-out against these.
 * null when that side was not stitched.
 */
export interface ConcatIntroOutroResult extends CompositeVideoAttributionResult {
  introSeconds?: number | null
  outroSeconds?: number | null
  /** The joins actually dissolved (output offsets) — the audit + the proof read them. */
  joins?: StitchJoin[]
  /** Exact length of the stitched output (the music pass times its fade-out against it). */
  totalSeconds?: number | null
}

async function probeMedia(filePath: string): Promise<MediaProbe> {
  const empty: MediaProbe = { durationSeconds: null, width: null, height: null, fps: null, hasAudio: false, colorMatrix: null }
  if (!FFMPEG_BIN) return empty
  return new Promise((resolve) => {
    const proc = spawn(FFMPEG_BIN!, ["-hide_banner", "-i", filePath])
    let stderr = ""
    proc.stderr.on("data", (chunk) => { stderr += chunk.toString() })
    proc.on("close", () => resolve(parseFfmpegProbe(stderr)))
    proc.on("error", () => resolve(empty))
  })
}

export async function concatIntroOutro(opts: ConcatIntroOutroInput): Promise<ConcatIntroOutroResult> {
  if (!FFMPEG_BIN) {
    return { outputBuffer: opts.mainVideoBuffer, overlayApplied: false, skippedReason: "ffmpeg-static binary unavailable" }
  }
  if (!opts.introVideoUrl && !opts.outroVideoUrl) {
    return { outputBuffer: opts.mainVideoBuffer, overlayApplied: false, skippedReason: "no intro or outro selected" }
  }
  const kind: BookendKind = opts.bookendKind ?? "brand_sting"

  let workDir: string | null = null
  try {
    workDir = await mkdtemp(path.join(tmpdir(), "vip-bookend-"))
    const mainPath  = path.join(workDir, "main.mp4")
    const outputPath = path.join(workDir, "out.mp4")
    await writeFile(mainPath, opts.mainVideoBuffer)

    // Download bookends in parallel (when present)
    const introPath = opts.introVideoUrl ? path.join(workDir, "intro.mp4") : null
    const outroPath = opts.outroVideoUrl ? path.join(workDir, "outro.mp4") : null
    const downloads: Promise<void>[] = []
    if (opts.introVideoUrl && introPath) {
      downloads.push((async () => {
        const r = await downloadVideoBytes(opts.introVideoUrl!)
        if (!r.ok || !r.bytes) throw new Error(`intro fetch ${r.status}`)
        await writeFile(introPath, r.bytes)
      })())
    }
    if (opts.outroVideoUrl && outroPath) {
      downloads.push((async () => {
        const r = await downloadVideoBytes(opts.outroVideoUrl!)
        if (!r.ok || !r.bytes) throw new Error(`outro fetch ${r.status}`)
        await writeFile(outroPath, r.bytes)
      })())
    }
    await Promise.all(downloads)

    // Input order intro? → main → outro?, each PROBED once (length, shape, fps, audio).
    const files: Array<{ role: StitchRole; path: string }> = []
    if (introPath) files.push({ role: "intro", path: introPath })
    files.push({ role: "main", path: mainPath })
    if (outroPath) files.push({ role: "outro", path: outroPath })
    const probes = await Promise.all(files.map((f) => probeMedia(f.path)))
    const mainProbe = probes[files.findIndex((f) => f.role === "main")]
    const plan = buildStitchPlan({
      canvas: stitchCanvasFrom(mainProbe),
      segments: files.map((f, i) => ({
        inputIndex: i,
        role: f.role,
        probe: probes[i],
        // The main programme is never capped; a spoken bookend is never capped (wave 86).
        capSeconds: f.role === "main" || kind === "spoken" ? null : MAX_BRAND_BOOKEND_SECONDS,
      })),
    })
    if (!plan.ok) {
      return { outputBuffer: opts.mainVideoBuffer, overlayApplied: false, skippedReason: plan.reason }
    }

    await runFfmpeg([
      "-y",
      ...files.flatMap((f) => ["-i", f.path]),
      "-filter_complex", plan.filter,
      "-map", "[outv]",
      "-map", "[outa]",
      ...stitchEncodeArgs(plan.canvas),
      outputPath,
    ])
    const outputBuffer = await readFile(outputPath)
    return {
      outputBuffer, overlayApplied: true,
      introSeconds: introPath ? plan.mainStartSeconds : null,
      outroSeconds: outroPath ? plan.afterMainSeconds : null,
      joins: plan.joins,
      totalSeconds: plan.totalSeconds,
    }
  } catch (err: any) {
    // Bookends are best-effort. Always return the main video so the agent
    // still gets a working file when an intro/outro URL is broken.
    return { outputBuffer: opts.mainVideoBuffer, overlayApplied: false, skippedReason: err?.message ?? "concat failed" }
  } finally {
    if (workDir) {
      await rm(workDir, { recursive: true, force: true }).catch(() => {})
    }
  }
}

// ============================================================================
// EXPLAINER MODE — talking head PIP over a background video
// ============================================================================
//
// Property walkthrough explainer, market-update explainer, etc.:
//   Background video (drone footage, screen recording, property tour) plays
//   full-frame. The D-ID talking head is placed in the bottom-right corner
//   as a picture-in-picture. Logo goes top-left (instead of bottom-right
//   where the talking-head-only renderer puts it). Attribution band still
//   runs along the bottom edge.
//
// Layout (positions are relative to background W×H):
//   ┌─────────────────────────────────────────────────────────┐
//   │ [Logo top-left]                                         │
//   │                                                         │
//   │                                                         │
//   │            BACKGROUND VIDEO (full canvas)               │
//   │                                                         │
//   │                                                         │
//   │                                          ┌────────────┐ │
//   │                                          │  Talking   │ │
//   │                                          │   head     │ │
//   │                                          │   PIP      │ │
//   │                                          └────────────┘ │
//   │ [Brokerage · Lic # · Equal Housing Opportunity]         │
//   └─────────────────────────────────────────────────────────┘
//
// Audio: pulled from the talking-head track (D-ID has the voice + ElevenLabs
// TTS). The background video's audio is dropped — most property walkthroughs
// are silent or have wind/footsteps that would clash with the voice-over.
//
// MLS-bound: the WHOLE explainer is forbidden on the MLS feed (the talking
// head is itself agent branding). When mlsClean=true the function returns
// the BACKGROUND video untouched and reports overlayApplied=false. Callers
// should not invoke this function for mls intent in the first place.

export async function compositeExplainerVideo(opts: {
  backgroundVideoUrl: string
  talkingHeadVideoUrl: string
  brand: VideoAttributionBrand
}): Promise<CompositeVideoAttributionResult> {
  if (!FFMPEG_BIN) {
    return await passthrough(opts.backgroundVideoUrl, "ffmpeg-static binary unavailable")
  }
  if (opts.brand.mlsClean) {
    return await passthrough(opts.backgroundVideoUrl, "mls_clean")
  }
  const tradeName = opts.brand.brokerageDba ?? opts.brand.brokerageName ?? opts.brand.teamName
  if (!tradeName) {
    return await passthrough(opts.backgroundVideoUrl, "no brokerage trade name configured")
  }

  let workDir: string | null = null
  try {
    workDir = await mkdtemp(path.join(tmpdir(), "vip-explainer-"))
    const bgPath     = path.join(workDir, "bg.mp4")
    const headPath   = path.join(workDir, "head.mp4")
    const bandPath   = path.join(workDir, "band.png")
    const logoPath   = path.join(workDir, "logo.png")
    const outputPath = path.join(workDir, "out.mp4")

    // 1. Download both videos in parallel
    const [bgRes, headRes] = await Promise.all([
      downloadVideoBytes(opts.backgroundVideoUrl),
      downloadVideoBytes(opts.talkingHeadVideoUrl),
    ])
    if (!bgRes.ok || !bgRes.bytes) {
      return await passthrough(opts.backgroundVideoUrl, `Background fetch failed: ${bgRes.status}`)
    }
    if (!headRes.ok || !headRes.bytes) {
      // Background-only fallback — still apply standard branding so the agent
      // gets something usable. Run the regular compositor on just the bg.
      return await compositeVideoAttribution({ inputVideoUrl: opts.backgroundVideoUrl, brand: opts.brand })
    }
    await Promise.all([
      writeFile(bgPath, bgRes.bytes),
      writeFile(headPath, headRes.bytes),
    ])

    // 2. Probe background dimensions so band + PIP scale correctly
    const bgDims = await probeDimensions(bgPath)
    const videoWidth  = bgDims.width  ?? 1280
    const videoHeight = bgDims.height ?? 720

    // 3. Render attribution band PNG
    const bandPng = await renderAttributionBand({
      width:  videoWidth,
      videoHeight,
      brand:  opts.brand,
      tradeName,
    })
    await writeFile(bandPath, bandPng)

    // 4. Optional logo fetch
    let hasLogo = false
    if (opts.brand.logoUrl) {
      try {
        // THE ONE logo read (lib/branding/logo-readable.ts logoStorage): our bucket, the tenant's own folders, never a fetched URL.
        const logoBuf = await logoStorage.read(opts.brand.logoUrl, opts.brand.brokerageId ?? null)
        if (logoBuf) {
          const logoPng = await sharp(logoBuf).png().toBuffer()
          await writeFile(logoPath, logoPng)
          hasLogo = true
        }
      } catch {
        // logo is best-effort
      }
    }

    // 5. ffmpeg filter graph
    //    - Inputs: [0]=background  [1]=head  [2]=band  [3]=logo (optional)
    //    - scale head to ~25% of background width preserving aspect
    //    - overlay band along bottom edge
    //    - overlay head bottom-right, positioned ABOVE the band so they don't collide
    //    - overlay logo top-left (when present)
    //    - copy audio from input 1 (the talking head) — D-ID has the voice
    const bandHeight     = bandPngHeight(videoHeight)
    const targetHeadWidth = Math.max(160, Math.round(videoWidth * 0.25))
    const pad             = Math.round(videoWidth * 0.015)
    const headBottomOffset = bandHeight + pad      // PIP sits this far above the bottom

    const targetLogoWidth = Math.max(60, Math.min(220, Math.round(videoWidth * 0.12)))
    const logoTopOffset = pad
    const logoLeftOffset = pad

    let filter: string
    if (hasLogo) {
      filter =
        `[1:v]scale=${targetHeadWidth}:-1[head];` +
        `[3:v]scale=${targetLogoWidth}:-1[lg];` +
        `[0:v][2:v]overlay=0:H-h[withband];` +
        `[withband][head]overlay=W-w-${pad}:H-h-${headBottomOffset}[withhead];` +
        `[withhead][lg]overlay=${logoLeftOffset}:${logoTopOffset}`
    } else {
      filter =
        `[1:v]scale=${targetHeadWidth}:-1[head];` +
        `[0:v][2:v]overlay=0:H-h[withband];` +
        `[withband][head]overlay=W-w-${pad}:H-h-${headBottomOffset}`
    }

    // -filter_complex's last unlabelled output is auto-mapped as the video
    // track; we only need to map the audio (from input 1, the talking head).
    // -shortest caps the output at the talking-head duration so a longer
    // background video doesn't loop silent.
    const args = [
      "-y",
      "-i", bgPath,
      "-i", headPath,
      "-i", bandPath,
      ...(hasLogo ? ["-i", logoPath] : []),
      "-filter_complex", filter,
      "-map", "1:a?",
      "-shortest",
      "-c:v", "libx264",
      "-pix_fmt", "yuv420p",
      "-preset", "fast",
      "-movflags", "+faststart",
      outputPath,
    ]

    await runFfmpeg(args)
    const outputBuffer = await readFile(outputPath)
    return { outputBuffer, overlayApplied: true }
  } catch (err: any) {
    return await passthrough(opts.backgroundVideoUrl, err?.message ?? "explainer ffmpeg failed")
  } finally {
    if (workDir) {
      await rm(workDir, { recursive: true, force: true }).catch(() => {})
    }
  }
}

// ============================================================================
// B-ROLL CUTAWAYS — timed full-frame inserts while the voice-over continues
// ============================================================================
//
// The classic listing-video pattern: the agent's talking head (D-ID render)
// carries the narration, and property b-roll clips (drone pass, kitchen pan,
// backyard) CUT AWAY full-frame at intervals while the voice keeps playing.
// This was the last "pending (ffmpeg filter graph not yet wired)" note in
// lib/did — it now rides the same ffmpeg-static rail as the attribution
// band and the intro/outro concat.
//
// Plan (pure, exported for the simulator):
//   - The first ~20% (min 3s) and last ~15% (min 2s) of the timeline are
//     PROTECTED — the viewer always sees the agent open and close.
//   - Up to MAX_BROLL_CLIPS cutaway windows of ~BROLL_SECONDS each are
//     spaced evenly across the unprotected middle.
//   - Videos shorter than MIN_MAIN_SECONDS get NO cutaways (a 10s clip is
//     all agent).
//
// Graph: each b-roll input is normalised to the main canvas (scale+pad,
// fps, yuv420p), trimmed to its window length, PTS-shifted to its slot, and
// overlaid with enable='between(t,start,end)'. Audio is ALWAYS the main
// track — b-roll audio (wind, footsteps) is dropped.
//
// NEVER throws — returns the input untouched on any failure so the agent
// always gets a working video.

const MAX_BROLL_CLIPS = 4
const BROLL_SECONDS = 4
const MIN_MAIN_SECONDS = 12

export interface BrollWindow { start: number; end: number }

/** PURE: plan the cutaway windows for a main video of `duration` seconds. */
export function planBrollCutaways(duration: number, clipCount: number): BrollWindow[] {
  if (!Number.isFinite(duration) || duration < MIN_MAIN_SECONDS || clipCount <= 0) return []
  const n = Math.min(clipCount, MAX_BROLL_CLIPS)
  const lead = Math.max(3, duration * 0.2)
  const tail = Math.max(2, duration * 0.15)
  const span = duration - lead - tail
  if (span <= BROLL_SECONDS) return []
  // Center one window per equal slice of the allowed span.
  const windows: BrollWindow[] = []
  const slice = span / n
  const len = Math.min(BROLL_SECONDS, Math.max(2, slice * 0.6))
  for (let i = 0; i < n; i++) {
    const center = lead + slice * i + slice / 2
    const start = Math.max(lead, center - len / 2)
    windows.push({ start: round1(start), end: round1(start + len) })
  }
  return windows
}

function round1(n: number): number { return Math.round(n * 10) / 10 }

async function probeDuration(filePath: string): Promise<number | null> {
  if (!FFMPEG_BIN) return null
  return new Promise((resolve) => {
    const proc = spawn(FFMPEG_BIN!, ["-i", filePath, "-hide_banner"])
    let stderr = ""
    proc.stderr.on("data", (chunk) => { stderr += chunk.toString() })
    proc.on("close", () => {
      const m = stderr.match(/Duration:\s*(\d+):(\d+):(\d+\.?\d*)/)
      if (m) resolve(parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseFloat(m[3]))
      else resolve(null)
    })
    proc.on("error", () => resolve(null))
  })
}

/**
 * PUBLIC — the same ffmpeg-stderr Duration probe `compositeBrollCutaways` uses
 * on its downloaded main-video buffer, exported so a caller OUTSIDE this file
 * can measure a rehosted D-ID clip's real length (wave 62 — PartnersMeetingReel
 * `avatarDurationSeconds` plumbing: lib/intelligence/partners-meeting.ts has no
 * ffmpeg dependency of its own and must not grow one — this is the one probe
 * the render coordinator already trusts). Downloads via the same
 * `downloadVideoBytes` connector path every compositor in this file uses.
 * Best-effort: null on any failure (no ffmpeg binary, a 4xx, a corrupt file) —
 * the caller's contract (avatarPipWindowFade / avatarFadeOutFrame) already
 * treats "no measurement" as "render exactly as before", never as "empty".
 */
export async function probeRemoteVideoDurationSeconds(url: string): Promise<number | null> {
  if (!FFMPEG_BIN) return null
  let workDir: string | null = null
  try {
    const dl = await downloadVideoBytes(url)
    if (!dl.ok || !dl.bytes) return null
    workDir = await mkdtemp(path.join(tmpdir(), "vip-dur-"))
    const filePath = path.join(workDir, "clip.mp4")
    await writeFile(filePath, dl.bytes)
    return await probeDuration(filePath)
  } catch {
    return null
  } finally {
    if (workDir) { try { await rm(workDir, { recursive: true, force: true }) } catch { /* best-effort cleanup */ } }
  }
}

export async function compositeBrollCutaways(opts: {
  mainVideoBuffer: Buffer
  brollUrls: string[]
}): Promise<CompositeVideoAttributionResult> {
  if (!FFMPEG_BIN) {
    return { outputBuffer: opts.mainVideoBuffer, overlayApplied: false, skippedReason: "ffmpeg-static binary unavailable" }
  }
  const urls = (opts.brollUrls ?? []).filter(Boolean).slice(0, MAX_BROLL_CLIPS)
  if (urls.length === 0) {
    return { outputBuffer: opts.mainVideoBuffer, overlayApplied: false, skippedReason: "no b-roll clips" }
  }

  let workDir: string | null = null
  try {
    workDir = await mkdtemp(path.join(tmpdir(), "vip-broll-"))
    const mainPath = path.join(workDir, "main.mp4")
    const outputPath = path.join(workDir, "out.mp4")
    await writeFile(mainPath, opts.mainVideoBuffer)

    const [dims, duration] = await Promise.all([probeDimensions(mainPath), probeDuration(mainPath)])
    const W = dims.width ?? 1280
    const H = dims.height ?? 720
    if (!duration) {
      return { outputBuffer: opts.mainVideoBuffer, overlayApplied: false, skippedReason: "could not probe main duration" }
    }
    const windows = planBrollCutaways(duration, urls.length)
    if (windows.length === 0) {
      return { outputBuffer: opts.mainVideoBuffer, overlayApplied: false, skippedReason: `main too short for cutaways (${Math.round(duration)}s)` }
    }

    // Download the clips that actually got a window.
    const clipPaths: string[] = []
    for (let i = 0; i < windows.length; i++) {
      const r = await downloadVideoBytes(urls[i])
      if (!r.ok || !r.bytes) throw new Error(`b-roll ${i} fetch ${r.status}`)
      const p = path.join(workDir, `broll${i}.mp4`)
      await writeFile(p, r.bytes)
      clipPaths.push(p)
    }

    // Filter graph: normalise each clip, trim to its window, shift PTS to the
    // slot, then chain overlays gated by enable=between(t,...). Main audio only.
    const parts: string[] = []
    windows.forEach((w, i) => {
      const len = round1(w.end - w.start)
      parts.push(
        `[${i + 1}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,` +
        `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p,` +
        `trim=duration=${len},setpts=PTS-STARTPTS+${w.start}/TB[b${i}]`
      )
    })
    let base = "[0:v]"
    windows.forEach((w, i) => {
      const out = i === windows.length - 1 ? "[outv]" : `[m${i}]`
      parts.push(`${base}[b${i}]overlay=enable='between(t,${w.start},${w.end})':eof_action=pass${out}`)
      base = `[m${i}]`
    })
    const filter = parts.join(";")

    const args = [
      "-y",
      "-i", mainPath,
      ...clipPaths.flatMap((p) => ["-i", p]),
      "-filter_complex", filter,
      "-map", "[outv]",
      "-map", "0:a?",
      "-c:v", "libx264",
      "-pix_fmt", "yuv420p",
      "-preset", "fast",
      "-c:a", "aac",
      "-b:a", "128k",
      "-movflags", "+faststart",
      outputPath,
    ]
    await runFfmpeg(args)
    const outputBuffer = await readFile(outputPath)
    return { outputBuffer, overlayApplied: true }
  } catch (err: any) {
    return { outputBuffer: opts.mainVideoBuffer, overlayApplied: false, skippedReason: err?.message ?? "b-roll compositing failed" }
  } finally {
    if (workDir) {
      await rm(workDir, { recursive: true, force: true }).catch(() => {})
    }
  }
}
