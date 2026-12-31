/**
 * remotion/EquityReportReel.tsx
 *
 * The ANNIVERSARY EQUITY REEL — the video face of lib/kernel/anniversary-equity.ts.
 *
 * On a past client's yearly closing anniversary, the Sphere Manager already pushes
 * a portal value card + one gated agent note with the REAL equity story (estimated
 * current value vs what they paid, and equity when the original loan is on file —
 * otherwise appreciation-only and the copy SAYS so). When the agent has a voice +
 * avatar profile configured, this composition is the optional personalized reel
 * that rides the same numbers.
 *
 * Format choices (mirrors MarketUpdateReel so the library reads consistently):
 *   · 1080×1080 (square) — Meta/IG feed + portal embed.
 *   · 18s @ 30fps = 540 frames: cover (2s) + value stat (4s) + appreciation stat
 *     (4s) + equity-OR-appreciation-only stat (4s) + outro (4s).
 *   · Each stat is the SAME shape as MarketUpdateReel's StatCard: huge number,
 *     label, supporting delta chip. Visual consistency makes the format scannable.
 *   · Optional avatar PIP top-right (D-ID + ElevenLabs render — NEVER HeyGen),
 *     exactly the AvatarPIP pattern MarketUpdateReel uses. Falls back to the
 *     agent photo, then an initial monogram.
 *   · The appreciation magnitude gets a deterministic SVG bar (lib/charts/geometry
 *     horizontalBars) — purchase basis vs estimated value — so the growth reads
 *     visually, not just as a number. No hand-rolled geometry.
 *   · Outro carries the tracked QrOutroBadge (mintVideoQr kind "anniversary" →
 *     destination_type anniversary_video → the portal equity card).
 *
 * HONESTY (the same non-negotiables the play enforces — kept consistent on-screen):
 *   · Every figure is labeled an "estimate" and the reel says "not an appraisal".
 *   · When estimatedEquity is null the equity stat NEVER invents a number — it
 *     renders the honest "appreciation only — no loan details on file" treatment.
 *   · No financial-advice language, no protected-class / Fair-Housing-unsafe copy.
 *
 * Remotion best-practices: useCurrentFrame/interpolate only, Sequence bookends,
 * <Img>/<Video> from "remotion", deterministic — NO CSS transitions / Tailwind
 * animation. The pure formatters + the equity-mode decision are exported so the
 * simulator can assert the prop contract without a render context.
 */
import { narratorBoxSize, narratorKeepout, narratorReserve } from "../lib/video/body-visual-model"
import { EndCard } from "./components/EndCard"
import React from "react"
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame, useVideoConfig } from "remotion"
import { computeAssemblyTimeline } from "../lib/video/assembly-timeline"
import { compositionBookends } from "../lib/video/duration-model"
import { fitBodyVisualPlan, panelWindowsFromPlan, type BodyVisualPlan } from "../lib/video/body-visual-model"
import { SegmentBackdrop } from "./components/SegmentBackdrop"
// The ONE thirds split (§6) — shared with MarketUpdateReel, not a second copy.
import { thirdsPanelSplit } from "../lib/video/pip-panel-split"
import { SafeImg } from "./components/SafeImg"
import { horizontalBars } from "../lib/charts/geometry"
import { ordinal } from "../lib/format/ordinal"
import { AvatarPIP } from "./components/AvatarPIP"
import { cinemaFrame } from "../lib/video/cinema-finish"
import { CaptionLayer } from "./components/CaptionLayer"
import { AdPlacementChrome } from "./components/AdPlacementChrome"
import { presenterDisclosureOf } from "../lib/remotion/composition-geometry"
import type { CaptionCue } from "../lib/video/caption-plan"

export interface EquityReportReelBrand {
  primaryColor:   string
  accentColor:    string
  /** Positive-appreciation color — defaults to a calm green. */
  upColor?:       string
  /** Negative-appreciation color — soft red (honesty over flattery). */
  downColor?:     string
  logoUrl?:       string
  brokerageName?: string
  showEhoMark?:   boolean
}

export interface EquityReportReelProps {
  agentName:      string
  agentPhotoUrl?: string | null
  /** D-ID + ElevenLabs narration for the whole reel. Null → photo/monogram PIP. */
  avatarVideoUrl?: string | null
  /**
   * D-ID's OWN measured render duration in seconds for the WHOLE avatar clip
   * the three STAT windows cut into (lib/video/avatar-render-orchestrator.ts,
   * wave 56 realism ruling). Optional + additive — see
   * remotion/components/AvatarPIP.tsx's freeze/fade guard.
   */
  avatarDurationSeconds?: number | null
  brandColors:    EquityReportReelBrand
  /** The past client's home — shown on the cover. Falls back to "your home". */
  address?:       string | null
  /** REAL estimated current value (from computeEquityLine's source). */
  estimatedValue: number
  /** What they paid — the basis (computeEquityLine basisPrice). */
  purchasePrice:  number
  /** est. value − basis. Can be negative — the reel renders it honestly. */
  appreciation:   number
  /** appreciation / basis × 100. */
  appreciationPct: number
  /** est. value − est. remaining balance; NULL → appreciation-only mode. */
  estimatedEquity: number | null
  /** The anniversary number (whole years since closing). */
  yearsHeld:      number
  /** Tracked outro QR PNG data URL (mintVideoQr kind "anniversary"). Optional. */
  qrCodeDataUrl?: string | null
  /** Caption under the outro QR. Defaults to "Scan for your equity update". */
  qrCaption?:     string
  /**
   * SOUND-OFF CAPTIONS (additive + default-off, wave 60 — carried from wave 59
   * where this reel was flagged as the one sibling with no CaptionLayer at
   * all). Word-accurate cues from real ElevenLabs alignment — preferred over
   * captionScript. Same contract as MarketUpdateReel.captionsCues.
   */
  captionsCues?: CaptionCue[] | null
  /** SOUND-OFF CAPTIONS fallback — raw VO script text; timing estimated in-comp. */
  captionScript?: string | null
  /**
   * THE BODY VISUAL (wave 80C, lib/video/body-visual-model.ts): the three stat
   * windows open on the plan's three beats (panelWindowsFromPlan). Absent → thirds.
   */
  bodyVisualPlan?: BodyVisualPlan | null
  /** The avatar clip is a keyed (transparent webm) presenter — see remotion/components/AvatarPIP.tsx. */
  avatarVideoTransparent?: boolean | null
  /** WHO is on camera (wave 159 Dec 23 round B, lane MD2 — P1-2): an AI presenter's disclosure is printed IN THE FRAME
   *  (lib/remotion/composition-geometry.ts presenterDisclosureOf). */
  presenter?: { mode?: string | null; disclosure?: string | null } | null
}

const FPS    = 30
// THE BODY IS COMPUTED, NOT TYPED (wave 78, lib/video/duration-model.ts):
// `STAT = 4 * FPS` stood here. Bookends come from the ONE registry; the three
// stat windows split whatever body the render's durationInFrames leaves.
const BOOKENDS = compositionBookends("EquityReportReel")
const COVER  = BOOKENDS.introFrames
const OUTRO  = BOOKENDS.outroFrames

/** USD with no cents — the same Intl shape the play's copy uses. */
export function fmtUsd(n: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(n)
}

/** Signed percent, 1 decimal — "+20%", "-10%". */
function fmtPct(n: number): string {
  const sign = n > 0 ? "+" : ""
  return `${sign}${n}%`
}

// TOMBSTONE (§6 ordinal consolidation): a private `ordinal(n)` lived here,
// byte-identical to the copy in lib/kernel/anniversary-equity.ts. Survivor:
// lib/format/ordinal.ts:32 `ordinal` — a pure leaf (zero imports), so pulling
// it into the Remotion bundle adds nothing server-side.

/**
 * PURE — which equity treatment the reel renders. Exported so the simulator can
 * assert the null-equity appreciation-only branch without a Remotion context.
 * estimatedEquity null → "appreciation_only" (NEVER a fabricated equity number).
 */
// Module-private since 2026-09-08 — no importer outside this file (category B tranche).
function equityDisplayMode(
  estimatedEquity: number | null,
): "value_minus_balance" | "appreciation_only" {
  return estimatedEquity == null ? "appreciation_only" : "value_minus_balance"
}

const StatCard: React.FC<{
  value:    string
  label:    string
  delta?:   string
  deltaColor?: string
  accentColor: string
  note?:    string
  /** Where the panel sits so no line runs under the narrator circle. */
  clear:    React.CSSProperties
}> = ({ value, label, delta, deltaColor, accentColor, note, clear }) => {
  const frame = useCurrentFrame()
  return (
    <div style={{
      // WAVE 91 (lane 91E — the first real render of this reel): the panel sat IN FLOW after the
      // positioned SegmentBackdrop (an AbsoluteFill), and CSS paints positioned boxes OVER in-flow
      // ones whatever the DOM order — so the headline figure vanished the frame its fade-in reached
      // opacity 1 (an element below opacity 1 is its own stacking layer and briefly showed through).
      // `position: "relative"` puts the panel in the positioned layer, painted after the backdrop.
      position: "relative",
      height: "100%", display: "flex", flexDirection: "column",
      justifyContent: "center", alignItems: "flex-start", padding: "0 88px", ...clear,
    }}>
      <div style={{
        display: "inline-block", padding: "6px 16px", borderRadius: 4,
        backgroundColor: accentColor, color: "#0F172A",
        fontSize: 18, fontWeight: 700, letterSpacing: 4, marginBottom: 24,
        opacity: interpolate(frame, [0, 12], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
      }}>
        {label}
      </div>

      <div style={{
        fontSize: 152, fontWeight: 900, lineHeight: 0.95, color: "#fff",
        opacity: interpolate(frame, [6, 24], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
        marginBottom: 18,
      }}>
        {value}
      </div>

      {delta && (
        <div style={{
          display: "inline-flex", alignItems: "center", gap: 12,
          padding: "10px 20px", borderRadius: 8,
          backgroundColor: `${deltaColor ?? accentColor}33`,
          color: deltaColor ?? accentColor, fontSize: 28, fontWeight: 700,
          opacity: interpolate(frame, [18, 36], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
        }}>
          {delta}
        </div>
      )}

      {note && (
        <div style={{
          marginTop: 24, maxWidth: 760, color: "#fff", opacity: 0.7,
          fontSize: 24, lineHeight: 1.3,
        }}>
          {note}
        </div>
      )}
    </div>
  )
}

/** Deterministic SVG basis→value bars (lib/charts/geometry). Purchase basis vs
 *  estimated value, the longer track = current value. Grows in over ~24 frames. */
const AppreciationBars: React.FC<{
  purchasePrice: number
  estimatedValue: number
  upColor: string
  accentColor: string
}> = ({ purchasePrice, estimatedValue, upColor, accentColor }) => {
  const frame = useCurrentFrame()
  const W = 760, H = 180
  const domainMax = Math.max(purchasePrice, estimatedValue, 1)
  const bars = horizontalBars([purchasePrice, estimatedValue], { width: W, height: H, padY: 16, gap: 0.4 }, { min: 0, max: domainMax })
  const grow = interpolate(frame, [4, 28], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
  const fills = [accentColor, upColor]
  const labels = ["YOU PAID", "EST. VALUE"]
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
      {bars.map((b, i) => (
        <g key={i}>
          <rect x={0} y={b.y} width={Math.max(2, b.w * grow)} height={b.h} rx={6} fill={fills[i]} />
          <text x={12} y={b.y + b.h / 2 + 6} fontSize={20} fontWeight={700} fill="#0F172A" fontFamily="system-ui">
            {labels[i]}
          </text>
        </g>
      ))}
    </svg>
  )
}

// `AvatarPIP` — same-body census, round 4 (2026-09-09, lane FC): DELETED,
// byte-identical to remotion/components/AvatarPIP.tsx (imported above).

// Wave 89 — the chip sits inside the frame's safe insets (it was a typed 32 px
// corner, inside the platform's top UI band).
const SceneChip: React.FC<{ label: string; accentColor: string; top: number; left: number }> = ({ label, accentColor, top, left }) => (
  <div style={{
    position: "absolute", top, left,
    padding: "8px 16px", borderRadius: 6,
    backgroundColor: "rgba(0,0,0,0.55)", color: "#fff",
    fontSize: 16, fontWeight: 600, letterSpacing: 2,
  }}>
    <span style={{ color: accentColor }}>●</span>{" "}{label}
  </div>
)

export const EquityReportReel: React.FC<EquityReportReelProps> = ({
  agentName, agentPhotoUrl, avatarVideoUrl, brandColors,
  address, estimatedValue, purchasePrice, appreciation, appreciationPct,
  estimatedEquity, yearsHeld, qrCodeDataUrl, qrCaption, avatarDurationSeconds,
  captionsCues, captionScript, bodyVisualPlan, avatarVideoTransparent, presenter,
}) => {
  const frame     = useCurrentFrame()
  const upColor   = brandColors.upColor   ?? "#22C55E"
  const downColor = brandColors.downColor ?? "#EF4444"
  const showEho   = brandColors.showEhoMark ?? true
  const gained    = appreciation >= 0
  const apprColor = gained ? upColor : downColor
  const home      = address?.trim() ? address.trim() : "your home"
  const mode      = equityDisplayMode(estimatedEquity)
  const chip      = `${ordinal(yearsHeld)} HOME ANNIVERSARY · ESTIMATE`
  const { durationInFrames, width, height } = useVideoConfig()
  const { safe } = cinemaFrame(width, height)
  const timeline = computeAssemblyTimeline({ durationInFrames, introFrames: COVER, outroFrames: OUTRO })
  const BODY  = timeline.body.durationInFrames
  // THE THREE STAT WINDOWS (wave 80C) — BODY-relative: from the plan's beats,
  // else thirds (the ONE split, MarketUpdateReel's).
  const plan = fitBodyVisualPlan(bodyVisualPlan, "EquityReportReel", durationInFrames)
  const panels = panelWindowsFromPlan(plan, BODY, 3) ?? thirdsPanelSplit(BODY)

  // AVATAR LEAD-IN FIX (wave 60 realism audit — see MarketUpdateReel's twin
  // comment on its own AvatarPIP calls). `p.from` is this stat window's frame
  // offset into the D-ID clip's OWN timeline, RELATIVE TO WHEN THE AVATAR
  // TRACK ITSELF FIRST BECOMES VISIBLE (0 for the first window, by construction
  // of panelWindowsFromPlan / thirdsPanelSplit). Before this fix the call
  // sites passed the composition-ABSOLUTE frame (COVER, COVER+STAT, …)
  // instead: the clip is D-ID's ONE continuous render for the whole reel,
  // AvatarPIP never mounts during the silent COVER tile, and D-ID is never
  // asked to pad COVER seconds of lead-in silence at the head
  // (DID_TALK_REALISM_CONFIG.pad_audio is 0.3s of TRAILING silence only —
  // lib/video/realism-profile.ts), so that absolute value fed straight to
  // `<Video trimBefore>` silently skipped the clip's first COVER seconds of
  // REAL narration. Starting the first window's own trim at 0 means no real
  // narration is discarded, and avatarPipWindowFade's `localActualSeconds`
  // math measures against the correct remaining length.
  // Tall frame: the panel centres between the scene chip (top fifth) and the circle; otherwise it stops short of it.
  const pipBox = narratorBoxSize(200, avatarVideoTransparent === true && !!avatarVideoUrl)
  const clear: React.CSSProperties = height / width >= 1.7
    ? { top: "20%", height: `calc(80% - ${narratorReserve(width, height, pipBox)}px)` }
    : { paddingRight: narratorKeepout(width, height, pipBox).right }
  const pipFor = (p: { from: number; durationInFrames: number }) => ({
    avatarVideoUrl: avatarVideoUrl ?? null,
    agentPhotoUrl:  agentPhotoUrl ?? null,
    agentName,
    accentColor: brandColors.accentColor,
    primaryColor: brandColors.primaryColor,
    avatarDurationSeconds,
    avatarVideoTransparent,
    fps: FPS,
    startFrame: p.from,
    endFrame:   p.from + p.durationInFrames,
  })

  return (
    <AbsoluteFill style={{
      backgroundColor: brandColors.primaryColor,
      fontFamily: "system-ui, -apple-system, sans-serif",
    }}>
      {/* COVER — 0-2s */}
      <Sequence from={0} durationInFrames={COVER}>
        <AbsoluteFill style={{
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          padding: 64, textAlign: "center",
        }}>
          {brandColors.logoUrl && (
            <SafeImg src={brandColors.logoUrl} style={{
              height: 64, objectFit: "contain", marginBottom: 36,
              opacity: interpolate(frame, [0, 12], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
            }} />
          )}
          <div style={{
            display: "inline-block", padding: "10px 24px", borderRadius: 6,
            backgroundColor: brandColors.accentColor, color: brandColors.primaryColor,
            fontSize: 18, fontWeight: 700, letterSpacing: 5, textTransform: "uppercase",
            marginBottom: 28, opacity: interpolate(frame, [6, 22], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          }}>
            Annual equity update
          </div>
          <div style={{
            fontSize: 64, fontWeight: 800, color: "#fff", lineHeight: 1.05,
            opacity: interpolate(frame, [12, 30], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          }}>
            Happy {ordinal(yearsHeld)} home anniversary
          </div>
          <div style={{
            fontSize: 30, color: "#fff", marginTop: 16,
            opacity: interpolate(frame, [18, 36], [0, 0.7], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          }}>
            {home}
          </div>
        </AbsoluteFill>
      </Sequence>

      {/* STAT 1 — estimated current value + the basis bars. */}
      <Sequence from={COVER + panels[0].from} durationInFrames={panels[0].durationInFrames}>
        <AbsoluteFill style={{ backgroundColor: brandColors.primaryColor }}>
          {/* Wave 81C — the plan's background per segment (solid / gradient / drift). */}
          <SegmentBackdrop plan={plan} primaryColor={brandColors.primaryColor} accentColor={brandColors.accentColor} frameOffset={COVER + panels[0].from} />
          <SceneChip label={chip} accentColor={brandColors.accentColor} top={safe.top} left={safe.left} />
          <AvatarPIP {...pipFor(panels[0])} />
          {/* Wave 91 (lane 91E): positioned, so it paints OVER the SegmentBackdrop (see StatCard). */}
          <div style={{
            position: "relative",
            height: "100%", display: "flex", flexDirection: "column",
            justifyContent: "center", alignItems: "flex-start", padding: "0 88px", ...clear,
          }}>
            <div style={{
              display: "inline-block", padding: "6px 16px", borderRadius: 4,
              backgroundColor: brandColors.accentColor, color: "#0F172A",
              fontSize: 18, fontWeight: 700, letterSpacing: 4, marginBottom: 24,
            }}>
              ESTIMATED CURRENT VALUE
            </div>
            <div style={{ fontSize: 152, fontWeight: 900, lineHeight: 0.95, color: "#fff", marginBottom: 28 }}>
              {fmtUsd(estimatedValue)}
            </div>
            <AppreciationBars
              purchasePrice={purchasePrice}
              estimatedValue={estimatedValue}
              upColor={upColor}
              accentColor={brandColors.accentColor}
            />
          </div>
        </AbsoluteFill>
      </Sequence>

      {/* STAT 2 — appreciation since purchase (honest about negative). */}
      <Sequence from={COVER + panels[1].from} durationInFrames={panels[1].durationInFrames}>
        <AbsoluteFill style={{ backgroundColor: brandColors.primaryColor }}>
          {/* Wave 81C — the plan's background per segment (solid / gradient / drift). */}
          <SegmentBackdrop plan={plan} primaryColor={brandColors.primaryColor} accentColor={brandColors.accentColor} frameOffset={COVER + panels[1].from} />
          <SceneChip label={chip} accentColor={brandColors.accentColor} top={safe.top} left={safe.left} />
          <AvatarPIP {...pipFor(panels[1])} />
          <StatCard
              clear={clear}
            label={gained ? "ESTIMATED VALUE GROWTH" : "ESTIMATED VALUE CHANGE"}
            value={fmtUsd(appreciation)}
            delta={`${fmtPct(appreciationPct)} vs the ${fmtUsd(purchasePrice)} you paid`}
            deltaColor={apprColor}
            accentColor={brandColors.accentColor}
            note="An estimate, not an appraisal. Markets move both ways."
          />
        </AbsoluteFill>
      </Sequence>

      {/* STAT 3 — equity OR the honest appreciation-only treatment. The third
          panel ends at the body's end by construction (panelWindowsFromPlan /
          thirdsPanelSplit), so no endFrame override is needed. */}
      <Sequence from={COVER + panels[2].from} durationInFrames={panels[2].durationInFrames}>
        <AbsoluteFill style={{ backgroundColor: brandColors.primaryColor }}>
          {/* Wave 81C — the plan's background per segment (solid / gradient / drift). */}
          <SegmentBackdrop plan={plan} primaryColor={brandColors.primaryColor} accentColor={brandColors.accentColor} frameOffset={COVER + panels[2].from} />
          <SceneChip label={chip} accentColor={brandColors.accentColor} top={safe.top} left={safe.left} />
          <AvatarPIP {...pipFor(panels[2])} />
          {mode === "value_minus_balance" && estimatedEquity != null ? (
            <StatCard
              clear={clear}
              label="ESTIMATED EQUITY"
              value={fmtUsd(estimatedEquity)}
              delta="Est. value − est. remaining loan balance"
              deltaColor={upColor}
              accentColor={brandColors.accentColor}
              note="An estimate based on your original loan amount — not an appraisal, not financial advice."
            />
          ) : (
            <StatCard
              clear={clear}
              label="APPRECIATION ONLY"
              value={fmtUsd(appreciation)}
              accentColor={brandColors.accentColor}
              note="We don't have your loan details on file, so this update shows estimated value growth only — not your loan balance or true equity. An estimate, not an appraisal."
            />
          )}
        </AbsoluteFill>
      </Sequence>

      {/* OUTRO — agent + EHO + tracked QR. 14-18s */}
      <Sequence from={COVER + BODY} durationInFrames={OUTRO}>
        {/* The one brand end card (remotion/components/EndCard.tsx), wave 160: the outro this file typed itself is gone. */}
        <EndCard
          brand={{ ...brandColors, showEhoMark: showEho }}
          headline={"Want a precise picture? Let's talk."}
          subline={agentName}
          footer={"Estimates only · not an appraisal"}
          qrCodeDataUrl={qrCodeDataUrl}
          qrCaption={qrCaption ?? "Scan for your equity update"}
        />
      </Sequence>

      {/* Duration anchor — guarantees the renderer knows the full length. */}
      <Sequence from={durationInFrames - 1} durationInFrames={1}>
        <AbsoluteFill />
      </Sequence>

      {/* SOUND-OFF CAPTIONS (wave 60 — carried from wave 59: this reel was the
          one sibling with no CaptionLayer at all). Same rules as
          MarketUpdateReel: NO CAPTION OVER SILENCE — the avatar's narration
          (when present) does not start until the COVER tile ends, so
          visibleFromFrame clips/re-anchors the head; NO CAPTION OVER BRANDING
          — hiddenFromFrame clips the tail before the OUTRO tile's CTA copy,
          agent name, EHO mark and tracked QR. */}
      <CaptionLayer narrator={{ keyed: avatarVideoTransparent === true && !!avatarVideoUrl }} cues={captionsCues} script={captionScript} accentColor={brandColors.accentColor}
        visibleFromFrame={COVER} hiddenFromFrame={COVER + BODY} />

      {/* THE PRESENTER'S DISCLOSURE, BURNED IN (lane MD2, P1-2): an AI presenter says what it is in the frame, on every frame
          before the outro card (remotion/components/AdPlacementChrome.tsx — the one layer), below the anniversary chip. */}
      <AdPlacementChrome placement={null} brokerageName={brandColors.brokerageName ?? ""} showEhoMark={showEho}
        accentColor={brandColors.accentColor} hiddenFromFrame={COVER + BODY} offsetTop={84} presenterDisclosure={presenterDisclosureOf({ presenter })} />
    </AbsoluteFill>
  )
}
