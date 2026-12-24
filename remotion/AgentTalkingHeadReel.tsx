/**
 * remotion/AgentTalkingHeadReel.tsx
 *
 * Wave 39 — the D-ID + ElevenLabs differentiator composition. No
 * competitor (Moxi, Rave, BoldTrail, kvCORE) ships an ad-ready
 * talking-head with the agent's CLONED voice + branded chrome.
 * This is the composition that surfaces the avatar pipeline already
 * built (lib/did/index.ts) as a paid-ad placement.
 *
 * Composition shape (14s @ 30fps = 420 frames, 1080×1080 square so it
 * survives Meta/IG feed crop):
 *
 *   WAVE 87 (lane 87D2 — owner: "hook first"): NO cover. The presenter speaks
 *   from frame 0; the brand badge + hook headline ride OVER the first spoken
 *   words (the hook sting, timed from the real narration), the name strap
 *   follows it, and the brand's card closes the film (OUTRO + logo_outro).
 *   (Was: 0–2s COVER — brand logo + hook label + agent name, silent.)
 *   BODY   AVATAR VIDEO  — embed the D-ID MP4 via Remotion's <Video>;
 *                          persistent caption strip on top with the
 *                          line being spoken (passed in as `caption`)
 *                          so the muted-feed viewer reads it too
 *   12–14s OUTRO         — CTA + phone + EHO mark
 *
 * The D-ID video URL is rendered upstream — lib/did/index.ts queues
 * the D-ID Talks job, the poll-did-videos cron downloads the
 * finished MP4 and composites the logo overlay via Sharp+ffmpeg.
 * By the time this composition renders, props.avatarVideoUrl points
 * at the brokerage's CDN-served logo-stamped MP4.
 *
 * Why a square wrapper around an avatar video:
 *   · D-ID returns a 512×512 talking head by default; we letterbox
 *     it onto a 1080×1080 brand canvas so the agent's face stays
 *     centered and the brokerage chrome owns the edges
 *   · Meta feed crops vertical/portrait to square; designing for
 *     square first avoids the bad crop
 *   · The avatar video is OPTIONAL — when null (D-ID still
 *     rendering, or brokerage hasn't set up an avatar yet), the
 *     composition falls back to a static brand card with the
 *     caption line as the visual centerpiece. Renders ad-ready
 *     either way; the renderer never has to refuse the job.
 *
 * Compliance: the spoken script + caption are pre-gated upstream
 * via the same compliance gate the voicedrop preset path uses (the
 * Fair Housing + Them-First check at preset save). This composition
 * trusts what it's handed and DOES NOT redraft on its own.
 */
import React from "react"
import { Audio, Video } from "@remotion/media"
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame, useVideoConfig } from "remotion"
import { SafeImg } from "./components/SafeImg"
import { QrOutroBadge } from "./components/QrOutroBadge"
import { BrollLayer } from "./_BrollLayer"
import { CaptionLayer } from "./components/CaptionLayer"
import { LowerThird } from "./components/LowerThird"
import { SceneFade } from "./components/SceneFade"
import { avatarFadeOutFrame, hookStingFrames } from "../lib/video/script-structure"
import { computeAssemblyTimeline } from "../lib/video/assembly-timeline"
import { compositionBookends, hostWordsPerMinute } from "../lib/video/duration-model"
import { fitBodyVisualPlan, fullPresenterBox, safeInsets, segmentAtFrame, type BodyTreatment, type BodyVisualPlan } from "../lib/video/body-visual-model"
import type { CaptionCue } from "../lib/video/caption-plan"
import { cinemaFrame, cinemaLowerThirdPlacement } from "../lib/video/cinema-finish"
import { AdPlacementChrome } from "./components/AdPlacementChrome"
import { presenterDisclosureOf } from "../lib/remotion/composition-geometry"

export interface AgentTalkingHeadReelProps {
  /** Top hook label — short eyebrow (e.g. "MARKET UPDATE", "JUST LISTED",
   *  "MEET YOUR AGENT"). 1-3 words. */
  hook:        string
  /** Agent's display name — shows in cover + outro. */
  agentName:   string
  /** The line the avatar is "saying" right now. Surfaced as a
   *  caption strip on top of the avatar video so muted viewers see
   *  the message. Capped to ~12 words for readability at 1080px. */
  caption:     string
  /** Final CTA — what the viewer should do after watching. 2-5 words. */
  ctaLabel:    string
  /** D-ID-rendered + logo-composited MP4 URL. NULL when no avatar
   *  is available; composition falls back to a static brand card. */
  avatarVideoUrl: string | null
  /** Agent photo URL — used as the cover image when no avatar
   *  video is available, and as the small chip in the outro. */
  agentPhotoUrl:  string | null
  /** Optional voiceover MP3 URL. When the avatar video already
   *  contains the agent's voice (the normal D-ID path), leave this
   *  null. When the brokerage opted into a separate ElevenLabs TTS
   *  layer (e.g. multi-language), point at the synthesized track. */
  voiceoverUrl?:  string
  /** Tracked outro QR PNG data URL (lib/video/video-qr.ts). Optional +
   *  default-off — when absent the outro renders exactly as before. */
  qrCodeDataUrl?: string | null
  /** Caption under the outro QR, e.g. "Scan to connect". */
  qrCaption?:     string
  /** Optional B-roll (owner rule: TikTok-style avatar videos carry cutaway
   *  footage). When present, the clips fill the BODY background (brand-tinted
   *  for caption legibility) and the avatar shrinks to a floating card —
   *  the scroll-stopping pattern. Absent → the original solid-brand layout. */
  brollClips?: Array<{ url: string; caption?: string }>
  /**
   * D-ID's OWN measured render duration in seconds (lib/video/
   * avatar-render-orchestrator.ts, wave 55 realism ruling). When the avatar
   * clip is SHORTER than the BODY window — the common case, since
   * NARRATION_HEADROOM deliberately under-claims the window — the avatar
   * fades out at its real end instead of Remotion holding a frozen last
   * frame for the remainder. Optional + additive: absent renders EXACTLY as
   * before (the raw hold), so an older render row with no measurement is
   * unaffected.
   */
  avatarDurationSeconds?: number | null
  /** SOUND-OFF CAPTIONS (additive + default-off, wave 61). Precomputed word-accurate
   *  cues built upstream from REAL alignment — preferred. Distinct from the
   *  static `caption` strip above (a single hand-picked line); these sync to the
   *  FULL spoken narration across the BODY window. See CaptionLayer. */
  captionsCues?: CaptionCue[] | null
  /** SOUND-OFF CAPTIONS fallback — the raw narration script text; CaptionLayer
   *  estimates timing in-composition when no cues are supplied. Absent → no captions. */
  captionScript?: string | null
  /**
   * THE BODY VISUAL (wave 79C, lib/video/body-visual-model.ts): the director's
   * per-segment screen plan — which stretch of the body is the presenter full
   * frame (`full_avatar`), the presenter as a floating card over cutaway
   * footage (`avatar_pip`), or pure cutaway with the presenter off screen
   * (`broll`). Re-fitted here to the duration this render actually has.
   * Additive: absent renders EXACTLY as before (b-roll present → card over
   * footage for the whole body; none → the near-full-bleed presenter).
   */
  bodyVisualPlan?: BodyVisualPlan | null
  /**
   * WAVE 80C — the avatar clip is a KEYED (transparent webm) presenter
   * (lib/did/contract.ts transparentPresenterConfig; merged by lib/video/
   * avatar-render-orchestrator.ts). The floating card loses its frame, ring
   * and fill so the person is composited straight over the footage / brand
   * background; absent/false renders the opaque card exactly as before.
   */
  avatarVideoTransparent?: boolean | null
  /** The ad frame this render is re-framed to (lib/remotion/composition-geometry.ts AD_PLACEMENTS), when one is named. */
  placement?: string | null
  /** Who fronts the video and the line it must carry (lib/video/video-staging.ts) — BURNED into the frame (lane MD, Z17/QZ26). */
  presenter?: { mode?: string | null; disclosure?: string | null } | null
  brand: {
    primaryColor:    string
    accentColor:     string
    logoUrl?:        string
    brokerageName:   string
    agentPhone?:     string
    showEhoMark?:    boolean
    licenseLine?:    string
  }
}

/** The lower-third's band under the floating card, in px — the strap needs a
 *  strip of its own above the platform UI (see safeInsets). */
const LOWER_THIRD_BAND = 120

const FPS    = 30
// THE BODY IS COMPUTED, NOT TYPED (wave 78 — owner: "the video needs to be long
// enough to achieve the reason for making the video"). `const BODY = 10 * FPS`
// stood here; the bookends are the composition's design chrome, read from the
// ONE registry (lib/video/duration-model.ts COMPOSITION_DURATION_RULES), and
// the BODY is whatever the render's durationInFrames leaves between them —
// Root.tsx's calculateMetadata sizes that duration to the fitted narration.
const BOOKENDS = compositionBookends("AgentTalkingHeadReel")
const COVER  = BOOKENDS.introFrames
const OUTRO  = BOOKENDS.outroFrames

export const AgentTalkingHeadReel: React.FC<AgentTalkingHeadReelProps> = ({
  hook, agentName, caption, ctaLabel, avatarVideoUrl, agentPhotoUrl,
  voiceoverUrl, qrCodeDataUrl, qrCaption, brand, brollClips, avatarDurationSeconds,
  captionsCues, captionScript, bodyVisualPlan, avatarVideoTransparent, placement, presenter,
}) => {
  const frame   = useCurrentFrame()
  const { durationInFrames, width, height } = useVideoConfig()
  const timeline = computeAssemblyTimeline({ durationInFrames, introFrames: COVER, outroFrames: OUTRO })
  const BODY = timeline.body.durationInFrames
  const showEho = brand.showEhoMark ?? true
  const hasBroll = (brollClips?.length ?? 0) > 0
  // THE TREATMENT AT THIS FRAME (wave 79C). The plan is re-fitted to the
  // render's own duration; the segment under the playhead says what the body
  // shows. A `broll` treatment with no clips on hand degrades to the full
  // presenter (never a black frame); an avatar treatment with clips keeps the
  // footage behind the card. No plan → the pre-79C behaviour, unchanged.
  const plan = fitBodyVisualPlan(bodyVisualPlan, "AgentTalkingHeadReel", durationInFrames)
  const planned: BodyTreatment | null = plan ? segmentAtFrame(plan, frame)?.treatment ?? null : null
  const treatment: "full_avatar" | "avatar_pip" | "broll" =
    planned === "broll" && hasBroll ? "broll"
    : planned === "avatar_pip" && hasBroll ? "avatar_pip"
    : planned === "full_avatar" || planned === "broll" || planned === "avatar_pip" ? "full_avatar"
    : hasBroll ? "avatar_pip" : "full_avatar"
  const showBroll = hasBroll && treatment !== "full_avatar"
  const safe = safeInsets(width, height)
  // WAVE 87 (lane 87D) — the frame's type scale and the lower-third's place and
  // time, from the ONE cinema frame (lib/video/cinema-finish.ts). The lane's
  // real render found the strap parked under the caption band for the whole
  // body, the topic strip and the EHO/license footer inside the platform-UI
  // bands, and the cover's hook set in 28 px caps beneath the agent's name.
  const { type } = cinemaFrame(width, height)
  const strap = cinemaLowerThirdPlacement(width, height, FPS)
  // WAVE 87 (lane 87D2) — the hook sting's length, from the REAL media: the
  // word-timed cues, else the measured D-ID clip, else the avatar pace. The
  // sting is the ONLY place the hook headline and the brand open the film.
  const stingFrames = hookStingFrames({ script: captionScript ?? hook, cues: captionsCues ?? null, avatarDurationSeconds: avatarDurationSeconds ?? null, bodyFrames: BODY, fps: FPS, wordsPerMinute: hostWordsPerMinute("avatar") }).frames
  // REALISM (wave 55) — null when no measurement or the clip fills the
  // window; a real frame otherwise. `frame` is GLOBAL (called at the
  // composition root, not inside the BODY <Sequence>), and BODY starts at
  // COVER, so the local frame within BODY is `frame - COVER`.
  const avatarFadeStart = avatarFadeOutFrame(avatarDurationSeconds, BODY, FPS)
  const avatarOpacity = avatarFadeStart != null
    ? interpolate(frame - COVER, [avatarFadeStart, avatarFadeStart + 12], [1, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    : 1
  // With B-roll behind, the avatar floats as a card (bottom-left, INSIDE the
  // frame's safe insets with a band left under it for the lower-third — wave
  // 79C; it sat at a typed bottom:130 before) so the footage reads; full
  // frame, the original near-full-bleed layout stands. On a pure cutaway
  // (`broll`) the presenter is off screen: the voice continues, the footage
  // carries the beat.
  const avatarBox: React.CSSProperties = treatment !== "full_avatar"
    ? { position: "absolute", bottom: safe.bottom + LOWER_THIRD_BAND, left: safe.left, width: 560, height: 560, opacity: treatment === "broll" ? 0 : 1 }
    : { position: "absolute", ...fullPresenterBox(width, height) }
  // The keyed presenter (wave 80C) — no frame, no ring, no fill: the alpha is
  // the crop and the footage / brand background shows through around the person.
  const keyed = avatarVideoTransparent === true && !!avatarVideoUrl
  const avatarChrome: React.CSSProperties = keyed
    ? {}
    : { borderRadius: 12, boxShadow: `0 0 0 6px ${brand.accentColor}, 0 18px 44px rgba(0,0,0,0.4)` }

  return (
    <AbsoluteFill style={{ backgroundColor: brand.primaryColor, fontFamily: "system-ui, -apple-system, sans-serif" }}>
      {/* THE SEPARATE NARRATION TRACK the `voiceoverUrl` prop has always
          promised. It was DECLARED and documented above and read by nothing:
          buildAvatarRenderRow (lib/video/avatar-render-orchestrator.ts) writes
          input_props.voiceoverUrl on every avatar render and stamps
          used_voiceover, and the coordinator only muxes the DIFFERENT key
          input_props.voiceover_url (lib/remotion/render-coordinator.ts) — so a
          brokerage on the separate-TTS path (multi-language) got a ledger row
          saying "narrated" over a video with no narration. §1: the capability
          is wanted and documented, so the missing half is BUILT rather than the
          prop deleted. Guarded, and null on the normal D-ID path, so the
          avatar's own lip-synced audio is never doubled — exactly as the prop
          doc says. Same shape as the 13 sibling compositions that already do
          this (TestimonialReel, ComingSoonReel, NeighborhoodSpotlightReel, …). */}
      {/* THE SEPARATE NARRATION STARTS WITH THE PRESENTER (lane 85E, the video
          timing audit). It was mounted at the ROOT, so it spoke from frame 0
          under the silent cover while the avatar clip — lip-synced to the
          same words — only mounts at COVER, and the CaptionLayer below is
          declared visibleFromFrame={COVER}: the voice ran a whole cover ahead
          of the lips and the captions. Delayed to COVER (audio.md
          "Delaying" — a <Sequence> around <Audio>), exactly as
          TestimonialReel does, and the avatar <Video> is MUTED whenever this
          track plays, so the presenter's own baked-in voice is never doubled
          under it. */}
      {voiceoverUrl && (
        <Sequence from={COVER} layout="none">
          <Audio src={voiceoverUrl} />
        </Sequence>
      )}
      {/* TOMBSTONE (wave 87, lane 87D2 — owner: "hook first"): the COVER tile
          (brand logo + hook display line + agent name on a silent brand card,
          a 60-frame Sequence at frame 0) is DELETED. The
          registry now gives this composition a zero-frame cover
          (lib/video/duration-model.ts AgentTalkingHeadReel hookFirst), so the
          presenter speaks from frame 0. Where each piece went: the brand badge
          and the hook headline → THE HOOK STING over the first spoken words in
          the BODY below (timed by hookStingFrames from the real narration); the
          agent's name → the LowerThird strap that follows the sting; the
          brand's own card → the OUTRO tile + the stitched logo_outro. */}

      {/* BODY — 2-12s. Avatar video centered in a brand letterbox,
          caption strip on top, brokerage chrome at corners. */}
      <Sequence from={COVER} durationInFrames={BODY}>
        <SceneFade>
        <AbsoluteFill style={{ backgroundColor: brand.primaryColor }}>
          {/* B-roll background (TikTok pattern): cutaway footage behind the
              floating avatar, brand-tinted so the caption strip stays legible. */}
          {hasBroll && (
            /* Mounted for the WHOLE body so the clip chain keeps its cadence
               (brollSlots tiles [0, BODY) once); a full-frame presenter
               segment hides it rather than remounting it mid-chain. */
            <div style={{ position: "absolute", inset: 0, opacity: showBroll ? 1 : 0 }}>
              <BrollLayer
                clips={brollClips!}
                totalFrames={BODY}
                overlayColor={`${brand.primaryColor}59`}
                filmGrain
                handheldDrift
              />
            </div>
          )}
          {avatarVideoUrl ? (
            /* ONE continuous <Video> for the body (trimBefore 0 → BODY): the
               plan changes its BOX per segment, never remounts the player. */
            <Video
              objectFit={keyed ? "contain" : "cover"}
              src={avatarVideoUrl}
              trimBefore={0}
              trimAfter={BODY}
              muted={!!voiceoverUrl}
              style={{
                ...avatarBox,
                ...avatarChrome,
                // Wave 55 — fades to the branded/broll background at the
                // avatar's REAL end instead of holding a frozen last frame;
                // wave 79C — a `broll` cutaway segment takes the presenter
                // off screen (the box's own opacity 0).
                opacity: Math.min(avatarOpacity, typeof avatarBox.opacity === "number" ? avatarBox.opacity : 1),
              }}
            />
          ) : agentPhotoUrl ? (
            <SafeImg
              src={agentPhotoUrl}
              style={{
                ...avatarBox,
                objectFit: "cover",
                borderRadius: 12,
                boxShadow: `0 0 0 6px ${brand.accentColor}, 0 18px 44px rgba(0,0,0,0.4)`,
              }}
            />
          ) : (
            <div style={{
              ...avatarBox,
              backgroundColor: brand.accentColor, borderRadius: 12,
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: hasBroll ? 200 : 320, color: brand.primaryColor, fontWeight: 800,
            }}>
              {(agentName[0] ?? "A").toUpperCase()}
            </div>
          )}

          {/* THE HOOK STING (wave 87, lane 87D2 — owner: "hook first"). With no
              cover card the presenter speaks from frame 0; the brand badge and
              the hook headline ride OVER those first words, for exactly as long
              as the hook is being said (hookStingFrames: the word-timed cues,
              else the measured clip, else the host pace), then give the top of
              the frame to the topic strip. */}
          {stingFrames > 0 && (
            <div style={{
              position: "absolute", top: safe.top, left: safe.left, right: safe.right,
              padding: `${Math.round(type.body * 0.5)}px ${Math.round(type.body * 0.7)}px`,
              backgroundColor: `${brand.primaryColor}E0`, borderRadius: 12, textAlign: "center",
              boxShadow: `inset 0 -${Math.max(3, Math.round(type.body * 0.12))}px 0 ${brand.accentColor}`,
              opacity: interpolate(frame - COVER, [stingFrames - 10, stingFrames], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
            }}>
              {brand.logoUrl ? (
                <SafeImg src={brand.logoUrl} style={{ height: Math.round(type.body * 1.1), objectFit: "contain", marginBottom: Math.round(type.body * 0.3) }} />
              ) : (
                <div style={{ fontSize: type.caption, letterSpacing: 3, textTransform: "uppercase", color: "#fff", opacity: 0.75, marginBottom: Math.round(type.body * 0.25) }}>{brand.brokerageName}</div>
              )}
              {/* One step under the cover's display size: the real render showed
                  a display-size two-line headline reaching the presenter's brow;
                  at this step the band ends above a head-and-shoulders face. */}
              <div style={{ fontSize: Math.round(type.title * 1.15), fontWeight: 800, color: "#fff", lineHeight: 1.05 }}>{hook}</div>
            </div>
          )}

          {/* Caption strip — top, brand-accent background. Sits above
              the avatar so a muted viewer reads the message even when
              the audio is off. */}
          <div style={{
            // Wave 87 — inside the safe insets (it sat at a typed 24 px, under
            // the platforms' top UI band) and on the frame's body type step.
            // 87D2: it takes the top of the frame once the hook sting leaves.
            opacity: stingFrames > 0 ? interpolate(frame - COVER, [stingFrames - 4, stingFrames + 8], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 1,
            position: "absolute", top: safe.top, left: safe.left, right: safe.right,
            padding: `${Math.round(type.body * 0.4)}px ${Math.round(type.body * 0.7)}px`,
            backgroundColor: brand.accentColor,
            color: brand.primaryColor,
            fontSize: type.body, fontWeight: 700, lineHeight: 1.25,
            borderRadius: 8, textAlign: "center",
          }}>
            {caption}
          </div>

          {/* Lower-third — agent name + brokerage, persistent so any frame
              screenshot stays attributable. Lane 77D: this was a brokerage-only
              chip; the PERSONAL reel never named the person speaking. The ONE
              lower-third (remotion/components/LowerThird.tsx) replaces it —
              wave 79C: at the frame's safe bottom inset (it sat at a typed
              24 px, inside a feed's caption/actions band), in the band the
              floating card leaves under itself. */}
          {/* 87D2: the name strap identifies the speaker as the hook sting
              leaves (never two brand chips at once). */}
          <Sequence from={stingFrames} layout="none">
            <LowerThird
              agentName={agentName}
              brokerageName={brand.brokerageName}
              primaryColor={brand.primaryColor}
              accentColor={brand.accentColor}
              bottom={strap.bottom}
              holdFrames={strap.holdFrames}
              exitFrames={strap.exitFrames}
            />
          </Sequence>
        </AbsoluteFill>
        </SceneFade>
      </Sequence>

      {/* OUTRO — 12-14s. CTA + phone + EHO mark. Solid brand
          background so the avatar-to-card transition is clean. */}
      <Sequence from={COVER + BODY} durationInFrames={OUTRO}>
        <SceneFade>
        <AbsoluteFill style={{
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          padding: 64, textAlign: "center", backgroundColor: brand.primaryColor, color: "#fff",
        }}>
          <div style={{ fontSize: 72, fontWeight: 800, lineHeight: 1.05, marginBottom: 32 }}>
            {ctaLabel}
          </div>
          {brand.agentPhone && (
            <div style={{ fontSize: 36, color: brand.accentColor, fontWeight: 700 }}>
              {brand.agentPhone}
            </div>
          )}
          <div style={{
            // Wave 87 — the Equal Housing / license line is a DISCLOSURE: it
            // sat 24 px from the edge in 14 px type at 55 % — inside the
            // platform UI band and unreadable on a phone. Now on the safe
            // bottom inset, at the scale's caption step, at readable contrast.
            position: "absolute", bottom: safe.bottom, left: safe.left, right: safe.right,
            textAlign: "center", fontSize: type.caption, opacity: 0.8, letterSpacing: 1, lineHeight: 1.5,
          }}>
            {brand.brokerageName}
            {showEho && " · Equal Housing Opportunity"}
            {brand.licenseLine && (
              <>
                <br/>
                {brand.licenseLine}
              </>
            )}
          </div>
          <QrOutroBadge
            qrCodeDataUrl={qrCodeDataUrl}
            caption={qrCaption ?? "Scan to connect"}
            primaryColor={brand.primaryColor}
            accentColor={brand.accentColor}
          />
        </AbsoluteFill>
        </SceneFade>
      </Sequence>

      {/* Total duration sanity sentinel. */}
      <Sequence from={durationInFrames - 1} durationInFrames={1}>
        <AbsoluteFill />
      </Sequence>

      {/* NO CAPTION OVER SILENCE/BRANDING (wave 61, mirrors MarketUpdateReel.tsx):
          the COVER tile is silent (no avatar/voiceover audio plays until BODY),
          and the OUTRO CTA/QR tile must stay clean. Distinct from the static
          `caption` strip above, which shows one hand-picked line for the whole
          BODY — this syncs the FULL spoken narration when a script/cues are supplied. */}
      <CaptionLayer
        cues={captionsCues}
        script={captionScript}
        accentColor={brand.accentColor}
        visibleFromFrame={COVER}
        hiddenFromFrame={COVER + BODY}
      />

      {/* THE PRESENTER'S DISCLOSURE, BURNED IN (wave 159 Dec 23, lane MD — Z17/QZ26): an AI presenter (stock face or the agent's
          twin) says what it is in the frame itself, on every frame before the end card; with an ad placement the identity line
          rides the same layer (remotion/components/AdPlacementChrome.tsx). */}
      <AdPlacementChrome placement={placement} brokerageName={brand.brokerageName} showEhoMark={showEho}
        accentColor={brand.accentColor} hiddenFromFrame={COVER + BODY} presenterDisclosure={presenterDisclosureOf({ presenter })} />
    </AbsoluteFill>
  )
}
