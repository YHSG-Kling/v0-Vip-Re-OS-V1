/**
 * remotion/MarketUpdateReel.tsx
 *
 * Wave 39 — monthly / weekly market-update explainer reel. Data-
 * driven format the brokerage's content engine fires automatically
 * from the existing market-data-refresh cron: each cycle pulls the
 * latest median price, days-on-market, and inventory trend for the
 * brokerage's farm area, and renders a fresh reel.
 *
 * Format choices:
 *   · 1080×1080 (square) for Meta/IG feed + LinkedIn
 *   · 16s @ 30fps = 480 frames — 3 stat cards × 4s each + cover +
 *     CTA. Long enough to land the data, short enough to retain.
 *   · Each stat card has the same shape: HUGE NUMBER, label, delta
 *     vs prior period with up/down arrow + accent color. The visual
 *     consistency makes the format scannable; the homeowner doesn't
 *     have to re-orient for each stat.
 *   · Persistent avatar PIP top-right so the agent is "narrating
 *     the data" — the differentiator vs the generic Realtor.com /
 *     Redfin market-stat clip embeds competitors share.
 *
 * Timeline:
 *   0–2s   COVER     — area name + period
 *   2–6s   STAT 1    — median sale price + MoM delta
 *   6–10s  STAT 2    — average days on market + delta
 *   10–14s STAT 3    — active listings count + delta
 *   14–16s CTA       — "Want a personalized take?" + agent contact
 *
 * Direction (up/down/flat) and the visual treatment (green/red/
 * neutral) come from the caller — the composer's job is to phrase
 * each metric so "up" is good for the audience. For median price
 * UP is sellers' good news; for days-on-market UP is buyers' good
 * news. The composition trusts the caller's direction choice and
 * just renders.
 *
 * WAVE 159 (round Z, lane ZV) — the ad cut. `hook` (one of the beat
 * sheet's hooks) is the cover's headline; `sourceLine` prints on every
 * stat card ("Source: …, as of …" — the PROOF beat's citation; a figure
 * with no source is held upstream by assessVideoAdBeatSheet); `placement`
 * re-frames to 9:16 / 4:5 / 1:1 / 16:9 and adds the brokerage identity
 * line (AdPlacementChrome); `brand.licenseLine` joins the end-card
 * disclosure.
 */
import React from "react"
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame, useVideoConfig } from "remotion"
import { computeAssemblyTimeline } from "../lib/video/assembly-timeline"
import { compositionBookends } from "../lib/video/duration-model"
import { fitBodyVisualPlan, panelWindowsFromPlan, type BodyVisualPlan } from "../lib/video/body-visual-model"
import { SegmentBackdrop } from "./components/SegmentBackdrop"
import { thirdsPanelSplit } from "../lib/video/pip-panel-split"
import { SafeImg } from "./components/SafeImg"
import { CaptionLayer } from "./components/CaptionLayer"
import { QrOutroBadge } from "./components/QrOutroBadge"
import { AvatarPIP } from "./components/AvatarPIP"
import type { CaptionCue } from "../lib/video/caption-plan"
import { cinemaDisclosureStyle, cinemaFrame } from "../lib/video/cinema-finish"
import { AdPlacementChrome, HookHeadline } from "./components/AdPlacementChrome"
import { adPlacementOf, presenterDisclosureOf } from "../lib/remotion/composition-geometry"

export type StatDirection = "up_good" | "up_bad" | "down_good" | "down_bad" | "flat"

export interface MarketStat {
  /** Big number — pre-formatted by the composer ("$675K", "12 days",
   *  "84 listings"). The composition doesn't do number formatting. */
  value:        string
  /** Short label under the number — "MEDIAN SALE PRICE", "AVG DAYS ON MARKET". */
  label:        string
  /** Delta vs prior period — "+3.2% MoM", "-2 days vs last week".
   *  Optional; some stats don't have a meaningful prior. */
  delta?:       string
  direction:    StatDirection
}

export interface MarketUpdateReelProps {
  /** The market area the data covers — "Brickell", "Coral Gables".
   *  Shows on the cover + as a persistent chip on every stat card. */
  areaName:    string
  /** The period the stats cover — "October 2026", "Week of Nov 4". */
  period:      string
  /** Exactly three stats. The format's rhythm depends on three. */
  stats:       [MarketStat, MarketStat, MarketStat]
  /** Closing CTA — "Want my take on your block?" defaults. */
  ctaLabel?:   string
  agentName:   string
  agentPhone?: string
  /** D-ID narration video for the whole reel. */
  avatarVideoUrl: string | null
  agentPhotoUrl:  string | null
  /**
   * D-ID's OWN measured render duration in seconds for the WHOLE avatar clip
   * the three STAT windows cut into (lib/video/avatar-render-orchestrator.ts,
   * wave 56 realism ruling). Optional + additive — see
   * remotion/components/AvatarPIP.tsx's freeze/fade guard.
   */
  avatarDurationSeconds?: number | null
  brand: {
    primaryColor:   string
    accentColor:    string
    /** Positive-direction color — defaults to a calm green so the
     *  reel doesn't look like a finance ad. */
    upColor?:       string
    /** Negative-direction color — soft red. */
    downColor?:     string
    logoUrl?:       string
    brokerageName:  string
    showEhoMark?:   boolean
    /** WAVE 159 (lane ZV) — the license line many states require on advertising (end-card disclosure). */
    licenseLine?:   string
  }
  /** WAVE 159 (lane ZV) — the beat sheet's hook for THIS variant. Present → it is the cover's headline. */
  hook?:          string | null
  /** WAVE 159 (lane ZV) — where the three figures come from, and as of when. Printed on every stat card. */
  sourceLine?:    string | null
  /** WAVE 159 (lane ZV) — an ad placement id (AD_PLACEMENTS). Present → re-framed + identity line. */
  placement?:     string | null
  /** Who fronts the video and the line it must carry (lib/video/video-staging.ts) — BURNED into the frame (lane MD, Z17/QZ26). */
  presenter?:     { mode?: string | null; disclosure?: string | null } | null
  /** Tracked outro QR (lib/video/video-qr → mintVideoQr). Default-off: absent → no badge. */
  qrCodeDataUrl?: string | null
  qrCaption?:     string
  mlsClean?:      boolean
  /** SOUND-OFF CAPTIONS (additive + default-off). Word-accurate cues from real
   *  ElevenLabs alignment — preferred over captionScript. */
  captionsCues?: CaptionCue[] | null
  /** SOUND-OFF CAPTIONS fallback — raw VO script text; timing estimated in-comp. */
  captionScript?: string | null
  /**
   * THE BODY VISUAL (wave 80C, lib/video/body-visual-model.ts): the three stat
   * cards open on the plan's three beats (panelWindowsFromPlan), so each stat
   * holds the screen for the words spoken about it. Absent → thirds.
   */
  bodyVisualPlan?: BodyVisualPlan | null
  /** The avatar clip is a keyed (transparent webm) presenter — see remotion/components/AvatarPIP.tsx. */
  avatarVideoTransparent?: boolean | null
}

const FPS    = 30
// THE BODY IS COMPUTED, NOT TYPED (wave 78, lib/video/duration-model.ts):
// `STAT = 4 * FPS` stood here. The bookends are read from the ONE registry;
// the three stat windows come from the body-visual plan (wave 80C) or split
// whatever body the render's durationInFrames leaves between them in thirds.
const BOOKENDS = compositionBookends("MarketUpdateReel")
const COVER  = BOOKENDS.introFrames
const CTA    = BOOKENDS.outroFrames

const DIR_TONE: Record<StatDirection, "good" | "bad" | "neutral"> = {
  up_good:    "good",
  up_bad:     "bad",
  down_good:  "good",
  down_bad:   "bad",
  flat:       "neutral",
}

const DIR_ARROW: Record<StatDirection, string> = {
  up_good:    "▲",
  up_bad:     "▲",
  down_good:  "▼",
  down_bad:   "▼",
  flat:       "→",
}

const StatCard: React.FC<{
  stat:         MarketStat
  index:        1 | 2 | 3
  accentColor:  string
  upColor:      string
  downColor:    string
}> = ({ stat, index, accentColor, upColor, downColor }) => {
  const frame    = useCurrentFrame()
  const tone     = DIR_TONE[stat.direction]
  const dirColor = tone === "good" ? upColor : tone === "bad" ? downColor : "#9CA3AF"

  return (
    <div style={{
      // WAVE 91 (lane 91E — the first real render of this reel): the panel sat IN FLOW after the
      // positioned SegmentBackdrop (an AbsoluteFill), and CSS paints positioned boxes OVER in-flow
      // ones whatever the DOM order — so the headline figure vanished the frame its fade-in reached
      // opacity 1 (an element below opacity 1 is its own stacking layer and briefly showed through).
      // `position: "relative"` puts the panel in the positioned layer, painted after the backdrop.
      position: "relative",
      height: "100%", display: "flex", flexDirection: "column",
      justifyContent: "center", alignItems: "flex-start",
      padding: "0 88px 0 88px",
    }}>
      {/* Stat index chip */}
      <div style={{
        display: "inline-block", padding: "6px 16px", borderRadius: 4,
        backgroundColor: accentColor, color: "#0F172A",
        fontSize: 18, fontWeight: 700, letterSpacing: 4, marginBottom: 24,
        opacity: interpolate(frame, [0, 12], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
      }}>
        STAT {index}
      </div>

      {/* Huge number */}
      <div style={{
        fontSize: 168, fontWeight: 900, lineHeight: 0.95, color: "#fff",
        opacity: interpolate(frame, [6, 24], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
        marginBottom: 16,
      }}>
        {stat.value}
      </div>

      {/* Label */}
      <div style={{
        fontSize: 28, letterSpacing: 4, color: "#fff", opacity: 0.7,
        textTransform: "uppercase", marginBottom: 28,
      }}>
        {stat.label}
      </div>

      {/* Delta with arrow */}
      {stat.delta && (
        <div style={{
          display: "inline-flex", alignItems: "center", gap: 12,
          padding: "10px 20px", borderRadius: 8,
          backgroundColor: `${dirColor}33`,  // 20% alpha
          color: dirColor, fontSize: 28, fontWeight: 700,
          opacity: interpolate(frame, [18, 36], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
        }}>
          <span style={{ fontSize: 32 }}>{DIR_ARROW[stat.direction]}</span>
          <span>{stat.delta}</span>
        </div>
      )}
    </div>
  )
}

/** WAVE 159 (lane ZV) — the figures' citation, under the area chip, on the caption step. */
const SourceNote: React.FC<{ text: string; top: number; left: number; right: number; fontSize: number }> = ({ text, top, left, right, fontSize }) => (
  <div style={{
    position: "absolute", top, left, right,
    color: "rgba(255,255,255,0.86)", fontSize, fontWeight: 500, letterSpacing: 0.5, lineHeight: 1.3,
  }}>
    <span style={{ padding: "4px 10px", borderRadius: 4, backgroundColor: "rgba(0,0,0,0.45)" }}>{text}</span>
  </div>
)

const AreaChip: React.FC<{ areaName: string; period: string; accentColor: string; top: number; left: number }> = ({
  areaName, period, accentColor, top, left,
}) => (
  // Wave 89 — the chip sits inside the frame's safe insets (it was a typed
  // 32 px corner, inside the platform's top UI band).
  <div style={{
    position: "absolute", top, left,
    padding: "8px 16px", borderRadius: 6,
    backgroundColor: "rgba(0,0,0,0.55)", color: "#fff",
    fontSize: 16, fontWeight: 600, letterSpacing: 2,
  }}>
    <span style={{ color: accentColor }}>●</span>{" "}
    {areaName.toUpperCase()} · {period.toUpperCase()}
  </div>
)

// `AvatarPIP` — same-body census, round 4 (2026-09-09, lane FC): DELETED,
// byte-identical to remotion/components/AvatarPIP.tsx (imported below).

export const MarketUpdateReel: React.FC<MarketUpdateReelProps> = ({
  areaName, period, stats, ctaLabel, agentName, agentPhone,
  avatarVideoUrl, agentPhotoUrl, brand, captionsCues, captionScript,
  qrCodeDataUrl, qrCaption, mlsClean, avatarDurationSeconds, bodyVisualPlan, avatarVideoTransparent,
  hook, sourceLine, placement, presenter,
}) => {
  const frame     = useCurrentFrame()
  const upColor   = brand.upColor   ?? "#22C55E"
  const downColor = brand.downColor ?? "#EF4444"
  const showEho   = brand.showEhoMark ?? true
  const finalCta  = ctaLabel ?? "Want my take on your block?"
  const { durationInFrames, width, height } = useVideoConfig()
  const { safe, type } = cinemaFrame(width, height)
  const hookLine = typeof hook === "string" && hook.trim() ? hook.trim() : null
  const source   = typeof sourceLine === "string" && sourceLine.trim() ? sourceLine.trim() : null
  // With a placement the identity line takes the safe top inset; the area chip and the citation sit below it.
  const chromeH  = adPlacementOf({ placement }) ? Math.round(type.caption * 1.5) + 12 : 0
  // With a placement the presenter ring drops below that stack: in its top-right corner it sat on the identity
  // line and the citation in every ratio (lane ZV renders, 9:16 / 4:5 / 1:1). The box widens for a keyed clip.
  const pipBox   = avatarVideoTransparent === true && !!avatarVideoUrl ? 320 : 200
  const adPip    = chromeH > 0
    ? { left: width - safe.right - pipBox, top: safe.top + chromeH + (source ? 48 + Math.round(type.caption * 0.62 * 1.3) + 24 : 64) }
    : null
  const timeline = computeAssemblyTimeline({ durationInFrames, introFrames: COVER, outroFrames: CTA })
  const BODY  = timeline.body.durationInFrames
  // THE THREE STAT WINDOWS — BODY-relative, which is also the avatar track's
  // own timeline (see the AVATAR LEAD-IN FIX below): from the plan's beats, else thirds.
  const plan = fitBodyVisualPlan(bodyVisualPlan, "MarketUpdateReel", durationInFrames)
  const panels = panelWindowsFromPlan(plan, BODY, 3) ?? thirdsPanelSplit(BODY)

  return (
    <AbsoluteFill style={{
      backgroundColor: brand.primaryColor,
      fontFamily: "system-ui, -apple-system, sans-serif",
    }}>
      {/* COVER — 0-2s */}
      <Sequence from={0} durationInFrames={COVER}>
        <AbsoluteFill style={{
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          padding: 64, textAlign: "center",
        }}>
          {brand.logoUrl && !(hookLine && placement) && (
            <SafeImg src={brand.logoUrl} style={{
              height: 64, objectFit: "contain", marginBottom: 36,
              opacity: interpolate(frame, [0, 12], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
            }} />
          )}
          <div style={{
            display: "inline-block", padding: "10px 24px", borderRadius: 6,
            backgroundColor: brand.accentColor, color: brand.primaryColor,
            fontSize: 18, fontWeight: 700, letterSpacing: 5, textTransform: "uppercase",
            marginBottom: 28, opacity: interpolate(frame, hookLine ? [0, 8] : [6, 22], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          }}>
            {hookLine ? `Market update · ${areaName}` : "Market update"}
          </div>
          {/* Lane ZV: with a hook, the hook is the headline (the ad's first frame says something);
              the area and period ride beneath it. */}
          {hookLine ? <HookHeadline text={hookLine} accentColor={brand.accentColor} /> : (
            <div style={{
              fontSize: 80, fontWeight: 800, color: "#fff", lineHeight: 1.05,
              opacity: interpolate(frame, [12, 30], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
            }}>
              {areaName}
            </div>
          )}
          <div style={{
            fontSize: 32, color: "#fff", opacity: interpolate(frame, [18, 36], [0, 0.7], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
            marginTop: 16,
          }}>
            {period}
          </div>
        </AbsoluteFill>
      </Sequence>

      {/* STAT 1 — 2-6s.
          AVATAR LEAD-IN FIX (wave 60 realism audit). The D-ID clip is ONE
          continuous render for the whole reel; AvatarPIP is not mounted at
          all during the COVER tile (0..COVER) and D-ID is never asked to pad
          COVER seconds of silence at the head (DID_TALK_REALISM_CONFIG.pad_audio
          is 0.3s of TRAILING silence only — lib/video/realism-profile.ts).
          Passing the composition-ABSOLUTE frame (COVER) as `<Video trimBefore>`
          (the pre-fix shape) skipped the clip's first COVER seconds of REAL
          narration outright — for the single short compliance-gated hook line
          this narration actually is, that can be most of what the avatar says.
          The clip's own timeline must start at 0 the moment it first becomes
          visible, so each window is fed frames RELATIVE to the avatar track's
          own start (0, STAT, STAT*2) rather than absolute composition frames —
          no real narration is discarded, and avatarPipWindowFade's
          `localActualSeconds` math now measures against the correct
          remaining length instead of over-penalizing every later window by
          COVER seconds it never actually lost. */}
      {panels.map((p, i) => (
        <Sequence key={`stat-${i}`} from={COVER + p.from} durationInFrames={p.durationInFrames}>
          <AbsoluteFill style={{ backgroundColor: brand.primaryColor }}>
            {/* Wave 81C — the plan's background per segment (solid / gradient / drift). */}
            <SegmentBackdrop plan={plan} primaryColor={brand.primaryColor} accentColor={brand.accentColor} frameOffset={COVER + p.from} />
            <AreaChip areaName={areaName} period={period} accentColor={brand.accentColor} top={safe.top + chromeH} left={safe.left} />
            {source && <SourceNote text={source} top={safe.top + chromeH + 48} left={safe.left} right={safe.right} fontSize={Math.round(type.caption * 0.62)} />}
            {/* `startFrame`/`endFrame` are relative to the avatar track's own
                start, not the composition's — the panel's BODY-relative window. */}
            <AvatarPIP {...{ avatarVideoUrl, agentPhotoUrl, agentName,
              accentColor: brand.accentColor, primaryColor: brand.primaryColor, placement: adPip,
              avatarDurationSeconds, avatarVideoTransparent, fps: FPS,
              startFrame: p.from, endFrame: p.from + p.durationInFrames }} />
            <StatCard stat={stats[i]} index={(i + 1) as 1 | 2 | 3} accentColor={brand.accentColor}
              upColor={upColor} downColor={downColor} />
          </AbsoluteFill>
        </Sequence>
      ))}

      {/* CTA — 14-16s */}
      <Sequence from={COVER + BODY} durationInFrames={CTA}>
        <AbsoluteFill style={{
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          padding: 64, textAlign: "center", backgroundColor: brand.primaryColor, color: "#fff",
        }}>
          <div style={{ fontSize: 56, fontWeight: 800, lineHeight: 1.1, marginBottom: 28 }}>
            {finalCta}
          </div>
          <div style={{ fontSize: 36, color: brand.accentColor, fontWeight: 700 }}>{agentName}</div>
          {agentPhone && (
            <div style={{ fontSize: 28, color: "#fff", opacity: 0.85, marginTop: 12 }}>{agentPhone}</div>
          )}
          {/* Wave 89 — the disclosure on the safe bottom inset at the caption
              step (cinemaDisclosureStyle); it was 24 px from the edge in 14 px type. */}
          <div style={{ position: "absolute", ...cinemaDisclosureStyle(width, height) }}>
            {brand.brokerageName}{showEho && " · Equal Housing Opportunity"}
            {brand.licenseLine && (
              <>
                <br/>
                {brand.licenseLine}
              </>
            )}
          </div>
          <QrOutroBadge qrCodeDataUrl={qrCodeDataUrl} caption={qrCaption ?? "Scan for the full market report"}
            primaryColor={brand.primaryColor} accentColor={brand.accentColor} mlsClean={mlsClean} />
        </AbsoluteFill>
      </Sequence>

      <Sequence from={durationInFrames - 1} durationInFrames={1}>
        <AbsoluteFill />
      </Sequence>

      {/* THE AD IDENTITY LINE (lane ZV) — only when a placement is named; hidden on the end card. THE PRESENTER'S DISCLOSURE
          (lane MD) rides the same layer on every frame before the end card, placement or not. */}
      <AdPlacementChrome placement={placement} brokerageName={brand.brokerageName} showEhoMark={showEho}
        accentColor={brand.accentColor} hiddenFromFrame={COVER + BODY} presenterDisclosure={presenterDisclosureOf({ presenter })} />

      {/* NO CAPTION OVER BRANDING (wave 57): clip the track before the CTA
          tile's EHO mark + QR code — see CaptionLayer.hiddenFromFrame.
          NO CAPTION OVER SILENCE (wave 59): the avatar's own baked-in audio
          does not start until the COVER tile ends — see visibleFromFrame. */}
      <CaptionLayer cues={captionsCues} script={captionScript} accentColor={brand.accentColor}
        visibleFromFrame={COVER} hiddenFromFrame={COVER + BODY} />
    </AbsoluteFill>
  )
}
