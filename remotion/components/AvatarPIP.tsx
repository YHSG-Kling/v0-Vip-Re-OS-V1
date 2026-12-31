// remotion/components/AvatarPIP.tsx
// Same-body census, round 4 (2026-09-09, lane FC). Survivor for the
// byte-identical private `AvatarPIP` in remotion/EquityReportReel.tsx:207
// and remotion/MarketUpdateReel.tsx:193 — top-right circular avatar picture-
// in-picture: agent video clip if provided, else the agent photo, else a
// colored initial monogram.
//
// Wave 56 — merged the third duplicate onto this survivor:
// remotion/AgentExplainerReel.tsx's own private `AvatarPIP` (top-left, 360px,
// three windows into ONE continuous D-ID clip) is now this component too —
// see AgentExplainerReel.tsx for its tombstone. `position`/`size`/`ringWidth`
// exist so this ONE component can serve both look-and-feel variants instead
// of splitting again on the next caller with different geometry (§6).
//
// Wave 56 (owner ruling: "the video product needs to look and appear real...
// the person viewing the video must not think it was made with ai") — the
// FREEZE-RISK SHAPE. EquityReportReel, MarketUpdateReel, and AgentExplainerReel
// each cut THREE separate Sequence windows into ONE continuous avatar clip,
// passing `startFrame`/`endFrame` offsets as `trimBefore`/`trimAfter`.
// A clip measuring shorter than the composition's fixed geometry does not just
// freeze once — every LATER window whose startFrame is already past the clip's
// real end asks `<Video>` to play a slice that does not exist, holding
// whatever frame `<Video>` resolves to (a visibly frozen face) for the entire
// window. `avatarDurationSeconds` (the D-ID-measured clip length, already
// threaded into every avatar render's input_props by
// lib/video/avatar-render-orchestrator.ts) lets this component ask, PER
// WINDOW: does this slice have any real content left, and if the clip ends
// partway through it, fade to the fallback instead of freezing on the last
// rendered frame. avatarPipWindowFade (lib/video/realism-profile.ts) is the
// pure decision; additive/opt-in — a caller with no measurement (prop absent)
// renders EXACTLY as before.
//
// WAVE 60 REALISM FIX — LEAD-IN, NOT ABSOLUTE. `startFrame`/`endFrame` are
// this window's offsets into the clip's OWN timeline, RELATIVE TO WHEN THE
// AVATAR TRACK ITSELF FIRST BECOMES VISIBLE (0 for the first AvatarPIP
// window, not the composition-absolute frame it happens to mount at). Every
// caller here opens on a silent cover/intro tile with no AvatarPIP mounted
// at all, and D-ID is never asked to pad that tile's length as lead-in
// silence (DID_TALK_REALISM_CONFIG.pad_audio, lib/video/realism-profile.ts,
// is 0.3s of TRAILING silence only) — so passing the composition-absolute
// frame here (the pre-fix shape) fed `<Video trimBefore>` that same value
// and silently skipped that many seconds of REAL narration from the front
// of the clip before it was ever heard. See each caller's own "AVATAR
// LEAD-IN FIX" comment.

// WAVE 79C — SAFE-AREA CORNERS, DERIVED. The ring sat at a typed 32 px from
// the frame edge (64/56 for the bottom-right slide placement) whatever the
// frame was — on a 9:16 feed that is inside the username/audio strip at the
// top and the caption/actions band at the bottom, so the presenter's face was
// covered by the platform's own UI. The corner now comes from the ONE
// safe-area rule (lib/video/body-visual-model.ts pipCornerStyle: vertical
// frames inset 14 % top / 22 % bottom / 6 % sides; square and horizontal
// frames 9 % / 5 %), read against useVideoConfig() — never a literal.

import React from "react"
import { Video } from "@remotion/media"
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion"
import { SafeImg } from "./SafeImg"
import { SafeProbe } from "./SafeProbe"
import { avatarPipWindowFade } from "../../lib/video/realism-profile"
import { narratorBoxSize, narratorCorner, pipCornerStyle, type PipCorner } from "../../lib/video/body-visual-model"

// UPGRADE NOTE: newer Remotion deprecates `trimAfter` on @remotion/media <Video> for `durationInFrames` (remotion PR
// #11685). The installed 4.0.521 still types trimAfter, so it stays until the next upgrade.

export const AvatarPIP: React.FC<{
  avatarVideoUrl: string | null
  agentPhotoUrl: string | null
  agentName: string
  startFrame: number
  endFrame: number
  accentColor: string
  primaryColor: string
  /**
   * D-ID's OWN measured render duration in seconds for the WHOLE continuous
   * clip this window is a slice of (ai_video_projects.duration_seconds).
   * Optional + additive: absent renders EXACTLY as before — no fade, no
   * fallback swap, the raw hold on whatever `<Video>` does past its own end.
   */
  avatarDurationSeconds?: number | null
  /** Frames per second of the enclosing composition. Defaults to 30 — every
   *  current caller (AgentExplainerReel, EquityReportReel, MarketUpdateReel)
   *  renders at 30fps; a future 60fps caller must pass its own value or the
   *  fade math would be computed against the wrong clock. */
  fps?: number
  /** Ring diameter in px. Defaults to 200 — the original EquityReportReel/
   *  MarketUpdateReel size. AgentExplainerReel's larger top-left PIP passes
   *  360 rather than forking a second component. */
  size?: number
  /** Raise a bottom corner above a lower third or a chip row (px from the frame's bottom). */
  lift?: number
  /** A full-frame talking head: this box instead of the circle, under the same rules. */
  box?: React.CSSProperties | null
  /** The clip is silenced when a separate narration track plays. */
  muted?: boolean
  /** A name tag on the circle. */
  label?: string | null
  /** Corner the ring sits in. Defaults to the narrator corner (bottom; see narratorCorner). "bottom-right" is the
   *  ListingPresentationSlide/BuyerConsultationSlide placement — see the
   *  tombstones on their former private duplicates. */
  position?: PipCorner
  /** Ring boxShadow width in px. Defaults to 4. */
  ringWidth?: number
  /**
   * WAVE 80C — the clip is a KEYED presenter (transparent webm from D-ID:
   * `background.color:false` on /clips, `TransparentBackground` on V4 —
   * lib/did/contract.ts transparentPresenterConfig; merged as
   * input_props.avatarVideoTransparent by lib/video/avatar-render-
   * orchestrator.ts). The person is composited straight over the content —
   * no ring, no crop, no backdrop — in the same safe corner, at KEYED_SCALE ×
   * the ring size so head and shoulders read. @remotion/media's <Video>
   * decodes VP9 alpha natively (remotion.dev/docs/videos/transparency: "No
   * transparent prop is needed when the video is decoded by @remotion/media").
   * Absent/false renders EXACTLY as before (the ring-cropped card) — the
   * opaque fallback when the engine could not key (a photo-sourced /talks).
   */
  avatarVideoTransparent?: boolean | null
  /**
   * WAVE 159 (159V) — a DESIGNED placement instead of a corner: the reference deck (the owner's 15-page
   * pre-listing video presentation) sets the presenter circle INSIDE the dark brand column — centred on the
   * title / team / closing cards, under the chapter number on a content slide. The slide computes that point
   * from its own column geometry (inside the frame's safe area) and passes the circle's top-left here.
   * Absent = the corner placement exactly as before.
   */
  placement?: { left: number; top: number } | null
}> = ({
  avatarVideoUrl, agentPhotoUrl, agentName, startFrame, endFrame, accentColor, primaryColor,
  avatarDurationSeconds, fps = 30, size = 200, position, ringWidth = 4, avatarVideoTransparent, placement, lift, box, muted, label,
}) => {
  const frame = useCurrentFrame()
  const { width, height, props: videoProps } = useVideoConfig()
  // The placement proof's measurement (scripts/wave160-pilot-b-narrator-proof.ts); inert unless it is staged.
  const probe = <SafeProbe on={(videoProps as { measureSafeArea?: boolean } | undefined)?.measureSafeArea} />
  const keyed = avatarVideoTransparent === true && !!avatarVideoUrl
  const boxSize = narratorBoxSize(size, keyed)
  // The corner offsets are the frame's safe insets (wave 79C header note),
  // clamped so the ring never leaves the frame on a tiny composition.
  const corner: React.CSSProperties = placement ? { left: placement.left, top: placement.top } : pipCornerStyle(width, height, position ?? narratorCorner(width, height), boxSize)
  if (lift && typeof corner.bottom === "number") corner.bottom = Math.max(corner.bottom, lift)
  const ring: React.CSSProperties = box ? { position: "absolute", overflow: "hidden", ...box } : {
    position: "absolute", ...corner,
    width: size, height: size, borderRadius: size / 2,
    boxShadow: `0 0 0 ${ringWidth}px ${accentColor}, 0 18px 36px rgba(0,0,0,0.25)`,
    overflow: "hidden", backgroundColor: primaryColor,
  }

  // Wave 56 realism — see the file-header note. hasRealContent === false means
  // this window's slice starts entirely past the clip's measured end: there is
  // nothing to fade FROM, so treat it exactly like "no avatar video" (fall
  // through to the photo/monogram) rather than freeze on the last real frame
  // for the whole window.
  const { hasRealContent, fadeFrame } = avatarPipWindowFade(avatarDurationSeconds, startFrame, endFrame, fps)
  const opacity = fadeFrame != null
    ? interpolate(frame, [fadeFrame, fadeFrame + 12], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
    : 1

  if (avatarVideoUrl && hasRealContent && keyed) {
    // The keyed presenter: the alpha IS the crop. `contain` keeps the whole
    // figure; nothing is painted behind it, so the body's background, b-roll
    // or photos show through around the person.
    return (
      <div data-el="narrator" style={{ position: "absolute", ...(box ?? { ...corner, width: boxSize, height: boxSize }), overflow: "visible" }}>
        {probe}
        <Video src={avatarVideoUrl} muted={muted} objectFit="contain" trimBefore={startFrame} trimAfter={endFrame}
          style={{ width: "100%", height: "100%", opacity }} />
      </div>
    )
  }
  // The name tag rides the circle's lower edge; it is a sibling, so the ring's crop never clips it.
  const tag = label && !box ? (
    <div style={{ position: "absolute", ...corner, width: size, height: size, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div style={{ padding: "6px 18px", borderRadius: 999, backgroundColor: "rgba(0,0,0,0.65)", color: "#fff", fontSize: 22, fontWeight: 700, whiteSpace: "nowrap" }}>{label}</div>
    </div>
  ) : null
  if (avatarVideoUrl && hasRealContent) {
    return (
      <>
      <div data-el="narrator" style={ring}>
        <Video src={avatarVideoUrl} muted={muted} objectFit="cover" trimBefore={startFrame} trimAfter={endFrame}
          style={{ width: "100%", height: "100%", opacity }} />
      </div>
      {tag}
      {probe}
      </>
    )
  }
  if (agentPhotoUrl) {
    return (
      <>
      <div data-el="narrator" style={ring}>
        <SafeImg src={agentPhotoUrl} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      </div>
      {tag}
      {probe}
      </>
    )
  }
  return (
    <>
    <div data-el="narrator" style={{
      ...ring, backgroundColor: accentColor,
      display: "flex", alignItems: "center", justifyContent: "center",
      fontSize: Math.round(size * 0.4), color: primaryColor, fontWeight: 800,
    }}>
      {(agentName[0] ?? "A").toUpperCase()}
    </div>
    {tag}
    {probe}
    </>
  )
}
