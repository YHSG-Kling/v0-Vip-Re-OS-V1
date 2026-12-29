/**
 * remotion/TestimonialReel.tsx
 *
 * Wave 39 — client testimonial reel. Pure Remotion (no D-ID hit by
 * default — the testimonial QUOTE does the talking; the agent's
 * avatar is an OPTIONAL reaction frame). The most under-used asset
 * in real estate marketing: a 5-star review from a closed client
 * sits in Zillow for life and never makes it into the brokerage's
 * organic + paid mix.
 *
 * Format choices:
 *   · 1080×1080 square — paid + organic
 *   · 14s @ 30fps. Quotes need breathing room — staccato pacing
 *     makes the praise feel canned. Each beat lingers.
 *   · Visual: large pull-quote, then sourced attribution
 *     (client first name + role + date), then optional 5-star
 *     burst, then agent reaction (avatar or static photo) +
 *     CTA. Format is consistent so the brokerage's monthly
 *     "testimonial drop" series is recognizable.
 *
 * Compliance: testimonials advertising real-estate services are
 * subject to state regulation in many U.S. markets (NY, CA, FL
 * specifically). The client's RECORDED on-camera / quote release is
 * checked before any render (lib/video/video-render-hold.ts →
 * lib/video/video-staging.ts verifyOnCameraReleases); the composition
 * never decides consent.
 *
 * WAVE 159 (round Z, lane ZV) — the ad cut. `hook` (one of the beat
 * sheet's three hooks, lib/video/script-structure.ts) becomes the
 * cover's headline, so the first frame of a feed ad says something;
 * `placement` re-frames the render to 9:16 / 4:5 / 1:1 / 16:9
 * (durationMetadata) and adds the brokerage identity line to every
 * frame before the end card (AdPlacementChrome). The cover chip no
 * longer claims "5-Star Review" for a quote that carries no rating:
 * it says so only when `stars` is 5, and "Client story" otherwise
 * (the unconditional claim was a made-up rating on every reel).
 */
import React from "react"
import { Audio, Video } from "@remotion/media"
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame, useVideoConfig } from "remotion"
import { computeAssemblyTimeline } from "../lib/video/assembly-timeline"
import { compositionBookends } from "../lib/video/duration-model"
import { SafeImg } from "./components/SafeImg"
import { ContextCueRow } from "./_BrollLayer"
import { QrOutroBadge } from "./components/QrOutroBadge"
import { CaptionLayer } from "./components/CaptionLayer"
import type { CaptionCue } from "../lib/video/caption-plan"
import { cinemaDisclosureStyle } from "../lib/video/cinema-finish"
import { AdPlacementChrome, HookHeadline } from "./components/AdPlacementChrome"
import { presenterDisclosureOf } from "../lib/remotion/composition-geometry"

export interface TestimonialReelProps {
  /** The testimonial quote — 12-40 words. The composition truncates
   *  with ellipsis after ~280 characters if needed but expects the
   *  caller to pre-trim. */
  quote:        string
  /** Attribution — first name + role (Buyer / Seller / Both) + "in <City>". */
  clientName:   string
  /** "Buyer" | "Seller" | "Buyer & Seller" — surfaced as a chip. */
  clientRole:   string
  /** Optional: "Closed Nov 2026" — date of closing as freshness signal. */
  closingLabel?: string
  /** When non-null, the 5-star burst renders. 1-5 supported but
   *  in practice we only show 5-star testimonials. */
  stars?:       number
  /** Closing CTA — defaults to "Read more reviews". */
  ctaLabel?:    string
  agentName:    string
  /** Optional avatar reaction — when supplied plays during the
   *  agent-reaction beat. Most testimonial reels work fine with
   *  the static photo + animated typography. */
  avatarVideoUrl?: string | null
  agentPhotoUrl?:  string | null
  /** Optional voiceover — when the agent reads the testimonial in
   *  their cloned voice. Costs a small ElevenLabs job. */
  voiceoverUrl?:   string
  /** Tracked outro QR (lib/video/video-qr → mintVideoQr). Default-off: absent → no badge. */
  qrCodeDataUrl?:  string | null
  qrCaption?:      string
  mlsClean?:       boolean
  /** Optional context cues from the content bank. */
  contextCues?:    string[]
  /** SOUND-OFF CAPTIONS (additive + default-off, wave 61). Precomputed word-accurate
   *  cues built upstream from REAL alignment — preferred. director-content.ts stages
   *  captionScript from the SAME `quote` this composition already displays as the
   *  pull-quote (§6 — one text, not two). See CaptionLayer. */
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
  /** WAVE 159 (lane ZV) — the beat sheet's hook for THIS variant. Present → it is the cover's headline. */
  hook?:           string | null
  /** WAVE 159 (lane ZV) — an ad placement id (AD_PLACEMENTS). Present → re-framed + identity line. */
  placement?:      string | null
  /** Who fronts the video and the line it must carry (lib/video/video-staging.ts) — BURNED into the frame (lane MD, Z17/QZ26). */
  presenter?:     { mode?: string | null; disclosure?: string | null } | null
}

/** The cover chip's words: a rating claim only when the review carries that rating. */
function testimonialCoverChip(stars: number | null | undefined): string {
  return stars === 5 ? "5-Star Review" : "Client story"
}

const FPS    = 30
// THE BODY IS COMPUTED, NOT TYPED (wave 78, lib/video/duration-model.ts):
// `QUOTE = 7 * FPS / REACT = 3 * FPS` stood here. Bookends come from the ONE
// registry; the quote and the reaction split the computed body 7:3.
const BOOKENDS = compositionBookends("TestimonialReel")
const COVER  = BOOKENDS.introFrames
const CTA    = BOOKENDS.outroFrames
void FPS

const StarRow: React.FC<{ stars: number; accentColor: string }> = ({ stars, accentColor }) => {
  const frame = useCurrentFrame()
  const safe  = Math.max(0, Math.min(5, Math.floor(stars)))
  return (
    <div style={{ display: "flex", gap: 8, marginBottom: 24 }}>
      {Array.from({ length: 5 }).map((_, i) => {
        const filled = i < safe
        const fade   = interpolate(frame, [i * 4, i * 4 + 14], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
        return (
          <span key={i} style={{
            fontSize: 36, lineHeight: 1, opacity: fade,
            color: filled ? accentColor : "rgba(255,255,255,0.25)",
          }}>★</span>
        )
      })}
    </div>
  )
}

export const TestimonialReel: React.FC<TestimonialReelProps> = ({
  quote, clientName, clientRole, closingLabel, stars, ctaLabel,
  agentName, avatarVideoUrl, agentPhotoUrl, voiceoverUrl, contextCues, brand,
  qrCodeDataUrl, qrCaption, mlsClean, captionsCues, captionScript, hook, placement, presenter,
}) => {
  const frame    = useCurrentFrame()
  const showEho  = brand.showEhoMark ?? true
  const finalCta = ctaLabel ?? "Read more reviews"
  const cues     = contextCues ?? []
  const showStars = (stars ?? 0) > 0
  const { durationInFrames, width, height } = useVideoConfig()
  const hookLine = typeof hook === "string" && hook.trim() ? hook.trim() : null
  const timeline = computeAssemblyTimeline({ durationInFrames, introFrames: COVER, outroFrames: CTA })
  const BODY  = timeline.body.durationInFrames
  const QUOTE = Math.round(BODY * 7 / 10)
  const REACT = BODY - QUOTE

  return (
    <AbsoluteFill style={{
      backgroundColor: brand.primaryColor,
      fontFamily: "system-ui, -apple-system, sans-serif",
    }}>
      {/* NARRATION STARTS WITH THE QUOTE, NOT UNDER THE COVER (lane 77D). The
          CaptionLayer below declares the cover tile silent (visibleFromFrame=
          COVER) and clips its cues to [COVER, COVER+QUOTE+REACT) — but this
          <Audio> was mounted at the ROOT, so a supplied voiceover played from
          frame 0 under the "silent" brand cover: two seconds of speech with no
          caption, then captions that ended two seconds before the words did.
          Delaying the track to COVER (audio.md "Delaying" — a <Sequence>
          around <Audio>) makes the audio and its own declared window the same
          fact; test:video-type-matrix proves the fitted words all land inside
          it on both caption paths. */}
      {voiceoverUrl && (
        <Sequence from={COVER}>
          <Audio src={voiceoverUrl} />
        </Sequence>
      )}

      {/* COVER — 0-2s. The chip (a rating only when there is one) + client role; with a hook, the
          hook is the headline — the ad's first frame says something (lane ZV). */}
      <Sequence from={0} durationInFrames={COVER}>
        <AbsoluteFill style={{
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          padding: 64, textAlign: "center",
        }}>
          {brand.logoUrl && !(hookLine && placement) && (
            <SafeImg src={brand.logoUrl} style={{
              height: 56, objectFit: "contain", marginBottom: 32,
              opacity: interpolate(frame, [0, 12], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
            }} />
          )}
          <div style={{
            display: "inline-block", padding: "10px 24px", borderRadius: 6,
            backgroundColor: brand.accentColor, color: brand.primaryColor,
            fontSize: 26, fontWeight: 900, letterSpacing: 6, textTransform: "uppercase",
            marginBottom: 24, opacity: interpolate(frame, [hookLine ? 0 : 4, hookLine ? 8 : 18], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          }}>
            {testimonialCoverChip(stars)}
          </div>
          {hookLine && <HookHeadline text={hookLine} accentColor={brand.accentColor} />}
          <div style={{
            fontSize: 36, color: "#fff", opacity: interpolate(frame, [12, 32], [0, 0.85], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
            letterSpacing: 2, fontWeight: 600,
          }}>
            {clientRole}
          </div>
        </AbsoluteFill>
      </Sequence>

      {/* QUOTE — 2-9s. Large pull-quote with typographic weight. */}
      <Sequence from={COVER} durationInFrames={QUOTE}>
        <AbsoluteFill style={{
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          padding: 72, textAlign: "center", color: "#fff",
        }}>
          {showStars && <StarRow stars={stars ?? 5} accentColor={brand.accentColor} />}
          {/* The opening mark sits ABOVE the quote, centered. Absolutely placed at the first line's
              corner it covered the first word in every ratio (lane ZV renders). */}
          <div aria-hidden style={{
            fontSize: 144, lineHeight: 0.62, height: 72, marginBottom: 8,
            color: brand.accentColor, fontStyle: "normal", fontWeight: 800,
            fontFamily: "Georgia, 'Times New Roman', serif",
            opacity: interpolate(frame, [6, 24], [0, 0.55], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          }}>{"\u201C"}</div>
          <div style={{
            fontSize: 48, lineHeight: 1.25, fontWeight: 700, fontStyle: "italic",
            opacity: interpolate(frame, [12, 30], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
            maxWidth: 920, textWrap: "balance",
          }}>
            {quote}
          </div>
          <div style={{
            marginTop: 36, fontSize: 24, color: brand.accentColor, fontWeight: 700, letterSpacing: 2,
            opacity: interpolate(frame, [40, 60], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          }}>
            — {clientName}
            {closingLabel && <span style={{ opacity: 0.7, marginLeft: 12 }}> · {closingLabel}</span>}
          </div>
        </AbsoluteFill>
      </Sequence>

      {/* AGENT REACTION — 9-12s. Avatar or static photo + agent name. */}
      <Sequence from={COVER + QUOTE} durationInFrames={REACT}>
        <AbsoluteFill style={{
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          padding: 64, textAlign: "center",
        }}>
          {(avatarVideoUrl || agentPhotoUrl) && (
            <div style={{
              width: 240, height: 240, borderRadius: 120,
              boxShadow: `0 0 0 5px ${brand.accentColor}`,
              overflow: "hidden", backgroundColor: brand.primaryColor,
              marginBottom: 28,
            }}>
              {avatarVideoUrl ? (
                // trimBefore counts SOURCE frames, and the enclosing
                // <Sequence from={COVER + QUOTE}> already offsets this child's
                // clock — trimBefore={COVER + QUOTE} therefore skipped 9s of a
                // reaction clip that is itself only ~3s. The avatar prop is a
                // short reaction CLIP whose content starts at source frame 0
                // (the D-ID convention AgentTalkingHeadReel.tsx models with
                // trimBefore={0}); no producer authors a full-reel-spanning
                // avatar for this composition (requires_did_avatar=false in the
                // registry). MarketUpdateReel / ExplainerAnimReel differ on
                // purpose — they slice one continuous narration track across
                // consecutive sequences by absolute ranges.
                <Video
                  objectFit="cover"
                  src={avatarVideoUrl}
                  trimBefore={0}
                  trimAfter={REACT}
                  style={{ width: "100%", height: "100%" }}
                />
              ) : (
                <SafeImg
                  src={agentPhotoUrl as string}
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              )}
            </div>
          )}
          <div style={{
            fontSize: 32, color: "#fff", opacity: 0.8, letterSpacing: 3, textTransform: "uppercase",
            marginBottom: 8,
          }}>Your agent</div>
          <div style={{
            fontSize: 48, color: brand.accentColor, fontWeight: 800,
          }}>{agentName}</div>
        </AbsoluteFill>
      </Sequence>

      {/* CTA — 12-14s. */}
      <Sequence from={COVER + BODY} durationInFrames={CTA}>
        <AbsoluteFill style={{
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          padding: 64, textAlign: "center", backgroundColor: brand.primaryColor, color: "#fff",
        }}>
          <div style={{ fontSize: 64, fontWeight: 800, lineHeight: 1.05, marginBottom: 24 }}>
            {finalCta}
          </div>
          <div style={{ fontSize: 28, color: brand.accentColor, fontWeight: 700 }}>{agentName}</div>
          <ContextCueRow cues={cues} accentColor={brand.accentColor} position="bottom" />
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
          <QrOutroBadge qrCodeDataUrl={qrCodeDataUrl} caption={qrCaption ?? "Scan to work with me"}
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

      {/* NO CAPTION OVER BRANDING/CTA (wave 61, mirrors JustListedReel.tsx) —
          the COVER tile is a silent 2s brand intro; clip before the CTA tile
          at COVER + BODY. */}
      <CaptionLayer
        cues={captionsCues}
        script={captionScript}
        accentColor={brand.accentColor}
        visibleFromFrame={COVER}
        hiddenFromFrame={COVER + BODY}
      />
    </AbsoluteFill>
  )
}
