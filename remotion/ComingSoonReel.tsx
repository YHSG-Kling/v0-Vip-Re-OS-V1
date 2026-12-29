/**
 * remotion/ComingSoonReel.tsx
 *
 * Wave 39 — pre-listing teaser. Most real-estate marketing fires
 * AFTER the listing is active on the MLS; the agent's window to
 * generate pre-MLS demand (the days when interested buyers haven't
 * been bidding-fatigued by 30 competing listings yet) is wasted. This
 * composition is the agent's pre-listing weapon: a 12-second teaser
 * that announces "coming soon" with the property photo blurred or
 * teased + the agent's CTA to "DM me to be first in line".
 *
 * Format choices:
 *   · 1080×1080 square — paid + organic both
 *   · 12s @ 30fps — same paid-feed sweet spot as JustListedReelSquare
 *   · NO D-ID by default. Pre-listing is brand-tone, not narrative;
 *     we save the D-ID + ElevenLabs cost for live-listing pieces.
 *     If the brokerage opts in via avatarVideoUrl, the avatar plays
 *     in a small bottom-right PIP — but the format works fine
 *     without it.
 *   · B-roll OPTIONAL — when supplied the layer plays under a tint
 *     so the headline stays legible. Falls back to a solid brand
 *     background otherwise. Cheap render.
 *
 * MLS compliance: many MLSes restrict pre-listing marketing under
 * Clear Cooperation rules — public marketing of an off-MLS listing
 * has a 1-day window from first marketing → MLS submission. The
 * CALLER (not this composition) verifies the listing's Clear
 * Cooperation status before queuing the render.
 */
import React from "react"
import { Audio, Video } from "@remotion/media"
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame, useVideoConfig } from "remotion"
import { computeAssemblyTimeline } from "../lib/video/assembly-timeline"
import { compositionBookends } from "../lib/video/duration-model"
import { SafeImg } from "./components/SafeImg"
import { ContextCueRow, PlannedBrollLayer, type BrollClip } from "./_BrollLayer"
import { QrOutroBadge, shouldRenderQrBadge } from "./components/QrOutroBadge"
import { CaptionLayer } from "./components/CaptionLayer"
import { AdPlacementChrome } from "./components/AdPlacementChrome"
import { presenterDisclosureOf } from "../lib/remotion/composition-geometry"
import type { CaptionCue } from "../lib/video/caption-plan"
import { brollMountWindows, fitBodyVisualPlan, type BodyVisualPlan } from "../lib/video/body-visual-model"
import { cinemaDisclosureStyle, cinemaEndCardSideInset } from "../lib/video/cinema-finish"

export interface ComingSoonReelProps {
  /** Property address line. NULL when the brokerage wants a
   *  silhouette-only teaser (the address is the surprise). */
  address:    string | null
  /** "City, ST" — always shown, even when address is hidden. */
  cityState:  string
  /** Optional teaser detail line — "4 BD · 3 BA · pool" / "rooftop
   *  3-bed in Wynwood". The composition shows it as a small chip.
   *  When null, the format leans on visuals alone. */
  teaser?:    string | null
  /** Optional property photo — usually a SIDE/REAR angle or a
   *  blurred hero; the standard "hero from the curb" is reserved
   *  for the live listing reel. */
  heroImageUrl?: string | null
  /** Date string — "This Friday", "Coming Nov 21", "Coming next week". */
  whenString: string
  /** CTA — defaults to "DM me to be first in line". */
  ctaLabel?:  string
  /** Optional B-roll — neighborhood lifestyle shots are the
   *  go-to here (sunset over the bay, walkable street, café
   *  patio). Helper layer crossfades between clips. */
  brollClips?: BrollClip[]
  /** Wave 92 (lane 92E): "own" = the listing's own footage; anything else is stock — never on the MLS cut. */
  brollSource?: "own" | "stock" | null
  /** Optional content-bank cue chips — "Trending: low inventory",
   *  "Top searched in your zip". Composer pulls these from the
   *  competitor-intel content bank when available. */
  contextCues?: string[]
  /** The staged body-visual plan (lib/video/body-visual-model.ts). Wave 91: its b-roll
   *  verdict decides whether stock footage plays at all (see `hasBroll` below). */
  bodyVisualPlan?: BodyVisualPlan | null
  /** Optional avatar PIP — pre-listing format usually skips it,
   *  but a brokerage with a strong personal brand may want
   *  the agent's face present. */
  avatarVideoUrl?: string | null
  agentPhotoUrl?:  string | null
  agentName:       string
  /** Optional voiceover (TTS) — same opt-in posture as avatar. */
  voiceoverUrl?:   string
  /** Tracked outro QR (lib/video/video-qr → mintVideoQr). Default-off: absent → no badge. */
  qrCodeDataUrl?:  string | null
  qrCaption?:      string
  mlsClean?:       boolean
  /** SOUND-OFF CAPTIONS (additive + default-off, wave 61). Precomputed word-accurate
   *  cues built upstream from REAL alignment — preferred. render-just-listed already
   *  stages both of these into input_props for every promo composition it selects
   *  (buildCaptionPlan against voiceoverAlignment/script); this composition simply
   *  had nowhere to draw them until now. See CaptionLayer. */
  captionsCues?:   CaptionCue[] | null
  /** SOUND-OFF CAPTIONS fallback — the raw VO script text; CaptionLayer estimates
   *  timing in-composition when no cues are supplied. Absent → no captions. */
  captionScript?:  string | null
  brand: {
    primaryColor:    string
    accentColor:     string
    logoUrl?:        string
    brokerageName:   string
    showEhoMark?:    boolean
    licenseLine?:    string
  }
  /** WAVE 159 Dec 23 round B (lane MD2b, P2-5): who presents it, staged by the avatar orchestrator when a D-ID clip joins the
   *  render — an AI presenter's disclosure is printed IN THE FRAME (lib/remotion/composition-geometry.ts presenterDisclosureOf). */
  presenter?: { mode?: string | null; disclosure?: string | null } | null
}

const FPS    = 30
// THE BODY IS COMPUTED, NOT TYPED (wave 78, lib/video/duration-model.ts):
// `BODY = 7 * FPS` stood here. Bookends come from the ONE registry; the body
// is whatever the render's durationInFrames leaves between them.
const BOOKENDS = compositionBookends("ComingSoonReel")
const COVER  = BOOKENDS.introFrames
const CTA    = BOOKENDS.outroFrames
void FPS

export const ComingSoonReel: React.FC<ComingSoonReelProps> = ({
  address, cityState, teaser, heroImageUrl, whenString, ctaLabel,
  brollClips, brollSource, contextCues, avatarVideoUrl, agentPhotoUrl, agentName,
  voiceoverUrl, brand, qrCodeDataUrl, qrCaption, mlsClean,
  captionsCues, captionScript, bodyVisualPlan, presenter,
}) => {
  const frame    = useCurrentFrame()
  const showEho  = brand.showEhoMark ?? true
  const finalCta = ctaLabel ?? "DM me to be first in line"
  const cues     = contextCues ?? []
  const clips    = mlsClean && brollSource !== "own" ? [] : (brollClips ?? [])
  const overlay  = `${brand.primaryColor}B3`  // ~70% alpha tint
  const { durationInFrames, width, height } = useVideoConfig()
  // WAVE 91 (lane 91E — the real render of this reel): the Director stages stock b-roll for
  // every coming-soon commission (needsBroll), and this layer played it under EVERY frame,
  // whatever the plan said. The listing_promo rule is "the HOUSE is the star — stock cutaways
  // only when the home has fewer than BROLL_PHOTO_SCARCITY photos" (body-visual-model.ts), and
  // the staged plan with four photos cut NO b-roll segment — so footage the plan refused ran
  // behind the photos, and the cinema finish's photo-push blur wrapped a <Video>, re-extracting
  // the clip once per blur sample (the 315-frame render was stopped at 24 min). The plan's
  // verdict now decides: footage plays only when the plan cut a b-roll segment (no plan staged
  // keeps the pre-91 behaviour — a Studio / legacy render).
  //
  // WAVE 92 (lane 92E): and only WHERE the plan cut it. The layer ran the whole film
  // (totalFrames = durationInFrames) whenever any segment was footage — under the CTA end card
  // that carries the disclosure and the QR too. It now mounts in the plan's footage windows
  // (brollMountWindows — the ONE derivation every b-roll composition uses), riding back under
  // the cover when the first window opens the body (the teaser opens on footage); no plan keeps
  // footage under the cover + body only, never the end card.
  const plan     = fitBodyVisualPlan(bodyVisualPlan, "ComingSoonReel", durationInFrames)
  const timeline = computeAssemblyTimeline({ durationInFrames, introFrames: COVER, outroFrames: CTA })
  const BODY     = timeline.body.durationInFrames
  const brollWins = clips.length > 0 ? brollMountWindows(plan, { within: { from: 0, durationInFrames: COVER + BODY }, fallback: "within", leadIn: true }) : []

  return (
    <AbsoluteFill style={{
      backgroundColor: brand.primaryColor,
      fontFamily: "system-ui, -apple-system, sans-serif",
    }}>
      {voiceoverUrl && <Audio src={voiceoverUrl} />}

      {/* B-roll in the plan's narration gaps (and under the cover it opens), never the end card. */}
      <PlannedBrollLayer
        clips={clips}
        windows={brollWins}
        overlayColor={overlay}
        loop
        filmGrain
        handheldDrift
        clipCaptions={false}
      />

      {/* COVER — 0-3s. "COMING SOON" badge with accent burst. */}
      <Sequence from={0} durationInFrames={COVER}>
        <AbsoluteFill style={{
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          padding: 64, textAlign: "center",
        }}>
          {brand.logoUrl && (
            <SafeImg src={brand.logoUrl} style={{
              height: 56, objectFit: "contain", marginBottom: 32,
              opacity: interpolate(frame, [0, 12], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
            }} />
          )}
          <div style={{
            display: "inline-block",
            padding: "14px 36px", borderRadius: 6,
            backgroundColor: brand.accentColor, color: brand.primaryColor,
            fontSize: 36, fontWeight: 900, letterSpacing: 8, textTransform: "uppercase",
            scale: interpolate(frame, [0, 18], [0.85, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", output: "perceptual-scale" }),
            opacity: interpolate(frame, [0, 14], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          }}>
            Coming Soon
          </div>
          <div style={{
            fontSize: 64, fontWeight: 800, color: "#fff", lineHeight: 1.05,
            marginTop: 32, opacity: interpolate(frame, [14, 36], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          }}>
            {whenString}
          </div>
          <div style={{
            fontSize: 28, color: "#fff", opacity: interpolate(frame, [24, 48], [0, 0.7], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
            marginTop: 12, letterSpacing: 3,
          }}>
            {cityState}
          </div>
        </AbsoluteFill>
      </Sequence>

      {/* BODY — 3-10s. Optional hero teaser + address reveal */}
      <Sequence from={COVER} durationInFrames={BODY}>
        <AbsoluteFill style={{
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          padding: 64, textAlign: "center",
        }}>
          {heroImageUrl && (
            <div style={{
              width: 720, height: 480, borderRadius: 16,
              overflow: "hidden", marginBottom: 36,
              boxShadow: `0 0 0 6px ${brand.accentColor}, 0 32px 64px rgba(0,0,0,0.45)`,
              filter: "blur(2px) saturate(1.05)",
            }}>
              <SafeImg src={heroImageUrl} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            </div>
          )}
          {address ? (
            <div style={{
              fontSize: 56, fontWeight: 800, color: "#fff", lineHeight: 1.05,
            }}>{address}</div>
          ) : (
            <div style={{
              fontSize: 48, fontWeight: 700, color: brand.accentColor, letterSpacing: 4,
              textTransform: "uppercase",
            }}>The address drops soon</div>
          )}
          {teaser && (
            <div style={{
              marginTop: 20,
              padding: "8px 20px", borderRadius: 6,
              backgroundColor: "rgba(0,0,0,0.55)", color: "#fff",
              fontSize: 24, fontWeight: 600, letterSpacing: 2,
            }}>
              {teaser}
            </div>
          )}
          {/* Wave 91 (lane 91E — the real render): in the BODY the bottom band belongs to the
              captions and the badge slot above it to this scene's own title block, so the cue
              chips stand on the safe TOP inset (as NeighborhoodSpotlightReel's do). */}
          <ContextCueRow cues={cues} accentColor={brand.accentColor} position="top" />
        </AbsoluteFill>
      </Sequence>

      {/* CTA — 10-12s. Agent + DM CTA. Small avatar PIP optional.
          Wave 91 (lane 91E — the real render, before-ComingSoonReel-outro.png): the centred
          headline ran UNDER the tracked QR badge; with a QR on the card the copy is padded out
          of the badge's column (cinemaEndCardSideInset). */}
      <Sequence from={COVER + BODY} durationInFrames={CTA}>
        <AbsoluteFill style={{
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          padding: shouldRenderQrBadge({ qrCodeDataUrl, mlsClean }) ? `64px ${cinemaEndCardSideInset(width, height)}px` : 64,
          textAlign: "center", backgroundColor: brand.primaryColor, color: "#fff",
        }}>
          {(avatarVideoUrl || agentPhotoUrl) && (
            <div style={{
              width: 140, height: 140, borderRadius: 70, marginBottom: 20,
              boxShadow: `0 0 0 4px ${brand.accentColor}`,
              overflow: "hidden", backgroundColor: brand.primaryColor,
            }}>
              {avatarVideoUrl ? (
                // trimBefore counts SOURCE frames, and the enclosing
                // <Sequence from={COVER + BODY}> already offsets this child's
                // clock — trimBefore={COVER + BODY} therefore skipped 10s of an
                // opt-in PIP clip whose content starts at source frame 0 (the
                // D-ID convention AgentTalkingHeadReel.tsx models with
                // trimBefore={0}); no producer authors a full-reel-spanning
                // avatar for this composition (requires_did_avatar=false in the
                // registry; promo-composition stages avatarVideoUrl:null).
                // MarketUpdateReel / ExplainerAnimReel differ on purpose — they
                // slice one continuous narration track across consecutive
                // sequences by absolute frame ranges.
                <Video src={avatarVideoUrl} objectFit="cover"
                  trimBefore={0} trimAfter={CTA}
                  style={{ width: "100%", height: "100%" }} />
              ) : (
                <SafeImg src={agentPhotoUrl as string} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              )}
            </div>
          )}
          <div style={{ fontSize: 52, fontWeight: 800, lineHeight: 1.05, marginBottom: 16 }}>
            {finalCta}
          </div>
          <div style={{ fontSize: 28, color: brand.accentColor, fontWeight: 700 }}>{agentName}</div>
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
          <QrOutroBadge qrCodeDataUrl={qrCodeDataUrl} caption={qrCaption ?? "Scan to see the listing"}
            primaryColor={brand.primaryColor} accentColor={brand.accentColor} mlsClean={mlsClean} />
          {/* THE PRESENTER'S DISCLOSURE, BURNED IN (lane MD2b, P2-5): this reel's avatar appears ON the CTA card, so the line
              rides the card it appears on — every frame of it (the Sequence's own clock; remotion/components/AdPlacementChrome.tsx). */}
          <AdPlacementChrome placement={null} brokerageName={brand.brokerageName} showEhoMark={showEho}
            accentColor={brand.accentColor} hiddenFromFrame={CTA} presenterDisclosure={presenterDisclosureOf({ presenter })} />
        </AbsoluteFill>
      </Sequence>

      <Sequence from={durationInFrames - 1} durationInFrames={1}>
        <AbsoluteFill />
      </Sequence>

      {/* NO CAPTION OVER BRANDING/CTA (wave 61, mirrors JustListedReel.tsx) —
          clip before the CTA tile at COVER + BODY. */}
      <CaptionLayer
        cues={captionsCues}
        script={captionScript}
        accentColor={brand.accentColor}
        hiddenFromFrame={COVER + BODY}
      />
    </AbsoluteFill>
  )
}
