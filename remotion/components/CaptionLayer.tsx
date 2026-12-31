/**
 * remotion/components/CaptionLayer.tsx
 *
 * SOUND-OFF CAPTION BURN-IN overlay. 85% of social video plays MUTED, so this
 * lower-third layer renders the active caption cue synced to the ElevenLabs
 * voiceover (real word timestamps when available, else an honest even-distribution
 * estimate — lib/video/caption-plan.ts buildCaptionPlan).
 *
 * Two ways to feed it (both OPTIONAL + default-off so a composition with neither
 * prop renders EXACTLY as before):
 *   · cues        — a precomputed CaptionCue[] (the producer/render path built the
 *                   plan upstream from REAL alignment — preferred, word-accurate).
 *   · script      — the raw VO script TEXT; the layer builds an even-distribution
 *                   ESTIMATE in-composition from the composition's own
 *                   durationInFrames + fps. Used when no alignment was stored.
 * `cues` wins when both are supplied.
 *
 * Remotion best-practices honored (.claude/skills/remotion-best-practices):
 *   · Per-cue pop/fade driven by interpolate(useCurrentFrame()) over the cue's
 *     LOCAL frame window — NO CSS transitions, NO Tailwind animation (they don't
 *     render deterministically frame-by-frame).
 *   · Easing.bezier for the enter curve (timing.md), a playful overshoot pop.
 *   · Cue selection is a PURE bounds-checked lookup (activeCueIndex) — out-of-range
 *     frames render nothing.
 *
 * Muted-readability: lower-third, high-contrast — bold white text with a dark
 * stroke + translucent box so it reads over ANY photo/video underneath.
 *
 * Renders NOTHING when there are no cues (empty script / no alignment / no source)
 * — the reel is exactly as it was before captions existed.
 */
import { narratorBoxSize, narratorKeepout } from "../../lib/video/body-visual-model"
import React from "react"
import { AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig } from "remotion"
import {
  buildCaptionPlan,
  activeCueIndex,
  activeWordIndex,
  clipCaptionCuesBeforeFrame,
  clipCaptionCuesFromFrame,
  shiftCaptionCues,
  type CaptionCue,
  type CaptionSource,
  type BuildCaptionPlanOptions,
} from "../../lib/video/caption-plan"
import { cinemaCaptionStyle } from "../../lib/video/cinema-finish"

const FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif"

export interface CaptionLayerProps {
  /** Precomputed cues (preferred — built upstream from REAL ElevenLabs alignment). */
  cues?: CaptionCue[] | null
  /** Raw VO script text — the layer estimates timing from the composition's own
   *  duration when no precomputed cues are supplied. Even-distribution ESTIMATE. */
  script?: CaptionSource
  /** Vertical position of the caption band's TOP (% from top) — an explicit override.
   *  Absent (the default), the band's BOTTOM sits on the frame's safe-area bottom inset
   *  (lib/video/cinema-finish.ts cinemaCaptionStyle), above the platform UI. */
  bottomPercent?: number
  /** The composition's own font stack; the system stack when absent. */
  fontFamily?: string
  /** Accent color for the underline tick. Defaults to a warm amber. */
  accentColor?: string
  /** Tuning forwarded to buildCaptionPlan when planning from `script`. */
  planOptions?: BuildCaptionPlanOptions
  /**
   * NO CAPTION OVER BRANDING (wave 57 realism audit). The composition-absolute
   * frame its own branding/CTA tile starts — brokerage name, the Equal Housing
   * Opportunity mark, a QR code. When set, no caption cue is shown at or after
   * this frame (a cue straddling the boundary is shortened, never cut mid-cue
   * into the tile). See lib/video/caption-plan.ts clipCaptionCuesBeforeFrame
   * for why this exists. Optional — absent renders EXACTLY as before (additive/
   * opt-in, same posture as every other prop here).
   */
  hiddenFromFrame?: number
  /**
   * NO CAPTION OVER SILENCE (wave 59 realism audit) — the START-side twin of
   * `hiddenFromFrame`. The composition-absolute frame the REAL narration
   * audio actually starts at — e.g. `COVER`/`INTRO` on the avatar-fronted
   * reels that open on a silent title card before the avatar clip (with its
   * own baked-in audio) mounts. When set:
   *   · a `script`-planned (Path B / even-distribution) estimate is planned
   *     against the NARRATION WINDOW's own length, not the whole composition,
   *     then re-anchored onto absolute frames (see caption-plan.ts
   *     `shiftCaptionCues`) — so its first cue lands at/after this frame,
   *     never over the silent cover tile.
   *   · precomputed `cues` (Path A) are defensively clipped the same way
   *     (`clipCaptionCuesFromFrame`) in case they were built against frame 0.
   * Optional — absent renders EXACTLY as before (additive/opt-in, same
   * posture as `hiddenFromFrame`).
   */
  visibleFromFrame?: number
  /**
   * WAVE 90 (lane 90E) — the band's BOTTOM edge, px from the frame's bottom,
   * when a composition stacks something under the captions for the WHOLE
   * timeline (the presentation slides' disclosure footer + nameplate —
   * lib/video/cinema-finish.ts cinemaSlideFooterStack). Absent, the band sits
   * on the safe inset exactly as before (cinemaCaptionStyle.bandBottom).
   */
  bandBottom?: number
  /** True → a cue appears whole on its first frame (no cross-fade, so two lines never ghost over each other). */
  cut?: boolean
  /** Type size as a share of the cinema caption step. Absent → 1. */
  scale?: number
  /**
   * WAVE 90 (lane 90E — the AFTER renders): the band's RIGHT inset, px from the
   * frame's right edge, when a presenter ring stands in the bottom-right corner
   * for the whole timeline (the presentation slides — cinemaSlideFooterStack
   * `presenterRight`). The band centres in what is left of the width, so a wide
   * cue never runs under the agent's face. Absent, the band spans the frame
   * exactly as before.
   */
  bandRight?: number
  /** A narrator circle is on screen: the band keeps to the other side of it (narratorKeepout). */
  narrator?: { size?: number; keyed?: boolean } | null
}

/**
 * Resolve the cue list: explicit cues win; else plan from the script using
 * the REAL NARRATION WINDOW (`visibleFromFrame`..`hiddenFromFrame`, defaulting
 * to the whole composition when unset) rather than always the whole
 * composition. Returns [] when there is nothing to show. `hiddenFromFrame`
 * clips the tail (no cue reaches into the branding/CTA tile —
 * clipCaptionCuesBeforeFrame); `visibleFromFrame` clips/re-anchors the head
 * (no cue reaches BACK into a silent cover tile — see the prop doc above).
 */
function useResolvedCues(props: CaptionLayerProps): CaptionCue[] {
  const { durationInFrames, fps } = useVideoConfig()
  const visibleFrom = typeof props.visibleFromFrame === "number" && Number.isFinite(props.visibleFromFrame)
    ? Math.max(0, Math.floor(props.visibleFromFrame))
    : 0
  const hiddenFrom = typeof props.hiddenFromFrame === "number" && Number.isFinite(props.hiddenFromFrame)
    ? Math.max(visibleFrom, Math.floor(props.hiddenFromFrame))
    : durationInFrames

  if (props.cues && props.cues.length > 0) {
    return clipCaptionCuesBeforeFrame(clipCaptionCuesFromFrame(props.cues, visibleFrom), props.hiddenFromFrame)
  }
  if (props.script != null && props.script !== "") {
    const windowFrames = Math.max(0, hiddenFrom - visibleFrom)
    const planned = buildCaptionPlan(props.script, windowFrames, fps, props.planOptions).cues
    return shiftCaptionCues(planned, visibleFrom)
  }
  return []
}

export const CaptionLayer: React.FC<CaptionLayerProps> = (props) => {
  const frame = useCurrentFrame()
  const { width, height } = useVideoConfig()
  // THE CINEMA TYPE SCALE (wave 86, lane 86B): size, padding, stroke, tick and the
  // band's place all derive from this frame's short side + safe insets — no literal.
  const cs = cinemaCaptionStyle(width, height)
  const cues = useResolvedCues(props)
  if (cues.length === 0) return null

  const idx = activeCueIndex(cues, frame)
  if (idx < 0) return null

  const cue = cues[idx]
  const accent = props.accentColor ?? "#F59E0B"
  const explicitTop = typeof props.bottomPercent === "number" ? props.bottomPercent : null

  // Local frame within the active cue's window drives the pop/fade.
  const localFrame = frame - cue.fromFrame
  const dur = cue.durationFrames

  // Enter pop (playful overshoot, timing.md curve #3) + fade-in over ~6 frames.
  const enterScale = interpolate(localFrame, [0, 8], [0.86, 1], {
    easing: Easing.bezier(0.34, 1.56, 0.64, 1),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    output: "perceptual-scale",
  })
  const fadeIn = interpolate(localFrame, [0, 6], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  })
  // Fade-out over the cue's trailing ~5 frames so swaps don't hard-cut.
  const fadeOut = interpolate(localFrame, [Math.max(0, dur - 5), dur], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  })
  const opacity = Math.min(fadeIn, fadeOut)

  // KINETIC WORD HIGHLIGHT (lane 77D — the skill's display-captions.md "Word
  // highlighting", on this repo's phrase cues): the word being spoken NOW is
  // drawn in the brand accent, the rest stay white. `cue.words` carries the
  // REAL per-word frame on the alignment path and the same honest estimate
  // the cue itself is on the even path (caption-plan.ts). A cue with no word
  // track (a row staged before this shipped) renders the plain phrase, so the
  // change is additive. Whitespace is a single space between tokens — the
  // same spelling spokenWords splits on — so the join reads as the phrase.
  const activeWord = activeWordIndex(cue, frame)
  const tokens = cue.words && cue.words.length > 0 ? cue.words.map((w) => w.text) : null

  const keep = props.narrator ? narratorKeepout(width, height, narratorBoxSize(props.narrator.size ?? 200, !!props.narrator.keyed)) : null

  return (
    <AbsoluteFill data-caption="" style={{ pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute",
          ...(explicitTop !== null ? { top: `${explicitTop}%` } : { bottom: props.bandBottom ?? cs.bandBottom }),
          left: keep?.left ?? 0,
          right: keep?.right ?? props.bandRight ?? 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          padding: keep ? 0 : `0 ${cs.sidePad}px`,
          opacity: props.cut ? 1 : opacity,
          scale: enterScale,
        }}
      >
        <div
          style={{
            backgroundColor: "rgba(0,0,0,0.62)",
            borderRadius: cs.radius,
            padding: `${cs.padY}px ${cs.padX}px`,
            maxWidth: "92%",
            textAlign: "center",
          }}
        >
          <span
            style={{
              color: "#FFFFFF",
              fontSize: cs.fontSize * (props.scale ?? 1),
              lineHeight: cs.lineHeight,
              fontWeight: 800,
              letterSpacing: -0.5,
              fontFamily: props.fontFamily ?? FONT,
              // High-contrast stroke so the text survives over ANY frame muted.
              WebkitTextStroke: `${cs.strokePx}px rgba(0,0,0,0.85)`,
              paintOrder: "stroke fill",
              textShadow: "0 3px 14px rgba(0,0,0,0.55)",
            }}
          >
            {tokens
              ? tokens.map((t, i) => (
                  <span key={`${cue.fromFrame}-${i}`} style={{ color: i === activeWord ? accent : "#FFFFFF" }}>
                    {i > 0 ? " " : ""}{t}
                  </span>
                ))
              : cue.text}
          </span>
        </div>
        <div
          style={{
            marginTop: cs.tickGap,
            width: cs.tickWidth,
            height: cs.tickHeight,
            borderRadius: cs.tickHeight / 2,
            backgroundColor: accent,
          }}
        />
      </div>
    </AbsoluteFill>
  )
}
