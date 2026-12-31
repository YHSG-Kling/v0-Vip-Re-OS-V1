/**
 * remotion/components/EndCard.tsx
 *
 * THE ONE end card (lane 78D, §6 — lane 77D named "four private outros with
 * different prop shapes" as the next consolidation). Merged onto this
 * survivor, each with a tombstone at its old declaration:
 *   · remotion/PartnersMeetingReel.tsx   `OutroScene`  (centered, layered background, "Presented by…" line)
 *   · remotion/NewsletterDigestVideo.tsx `OutroCta`    (start-aligned, headline + accent subline, QR)
 *   · remotion/PhotoWalkthroughReel.tsx  `OutroCTA`    (start-aligned, CTA + agent name + phone, no QR)
 *   · remotion/TeammateExplainerReel.tsx `OutroCard`   (centered, CTA + agent name, QR, mlsClean)
 * remotion/MemoryVideoReel.tsx (lane 78D) mounts it too.
 *
 * WHAT IT RENDERS (wave 160 pilot B): one left-aligned grid on an 8 px baseline, in three zones inside the shape's
 * platform-safe area — the brand lockup (logo + the brokerage's licensed name, at least half the largest contact
 * text), the agent and the one action (with the phone, or the QR code when there is none), and the compliance band
 * (Equal Housing mark and words, licence, MLS, the AI image disclosure). At most five elements and three type sizes,
 * entering 133-167 ms apart, then still. `align` and `logoHeight` are accepted from older callers and not used.
 *
 * FAIR HOUSING: the "Equal Housing Opportunity" text is rendered HERE, once,
 * whenever `brand.showEhoMark` is not false and a footer line exists.
 * scripts/video-assembly-simulator.ts §branding recognises an imported-and-
 * rendered <EndCard> as inheritance of the mark (same rule as
 * <EqualHousingMark>), so a composition that mounts this card is not accused
 * of omitting it — and §endCard proves this file renders the literal.
 *
 * Animation is `interpolate(useCurrentFrame())` only (no CSS transitions —
 * they render as a static frame); movement uses `translate`, never a
 * `transform` string (Studio-editable, remotion-setup §5).
 */
import { LogoPlate } from "./LogoPlate"
import React from "react"
import { AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig, Sequence } from "remotion"
import { PhotoStage } from "./PhotoStage"
import { contrastRatio } from "../../lib/kernel/newsletter/section-types"
import { safeInsets } from "../../lib/video/body-visual-model"
import { cinemaDisclosureStyle } from "../../lib/video/cinema-finish"
import { SafeImg } from "./SafeImg"
import { QrOutroBadge, shouldRenderQrBadge } from "./QrOutroBadge"
import { adTrimFrames } from "../../lib/video/duration-model"

export interface EndCardBrand {
  primaryColor: string
  accentColor: string
  logoUrl?: string | null
  brokerageName?: string
  /** The agent's headshot over the headline. */
  agentPhotoUrl?: string | null
  /** Equal Housing Opportunity mark in the compliance band. Defaults true. */
  showEhoMark?: boolean
  /** A recorded likeness consent for the headshot. Without it the photo is not shown. */
  agentPhotoConsent?: boolean
  licenseLine?: string | null
}

export interface EndCardProps {
  brand: EndCardBrand
  /** A consented presenter clip, shown where the headshot goes. */
  presenterClip?: React.ReactNode
  /** The big line — a CTA, the brokerage name, "Open the email", "Thank you". */
  headline: string
  /** Accent-coloured line under the headline (agent name, "for this week's full digest"). */
  subline?: string | null
  /** Plain secondary line (a phone number, "Presented by your AI management team"). */
  detail?: string | null
  /** An extra line in the compliance band. null → no band at all (the composition renders its own mark elsewhere). */
  footer?: string | null
  /** "center" (default) stacks and centres everything; "start" is the left-aligned padded card. */
  align?: "center" | "start"
  logoHeight?: number
  fontFamily?: string
  qrCodeDataUrl?: string | null
  qrCaption?: string | null
  /** MLS-bound cut — suppresses the agent-branded QR badge (QrOutroBadge's own flag). */
  mlsClean?: boolean
  /** false hides the QR badge even when a data URL is supplied (a keepsake, a photo tour). */
  showQr?: boolean
  /** A caller-supplied background layer (PartnersMeetingReel's layered gradients); default is the flat primary colour. */
  background?: React.ReactNode
  /** Frames the card takes to fade in. Default 15. */
  fadeInFrames?: number
  /** MLS attribution, where the listing carries a number. */
  mlsNumber?: string | null
  /** "ai_generated_demo" or another ai_* source → the AI image disclosure is in the band. */
  photoSource?: string | null
}


// ── The one outro layout, by shape ───────────────────────────────────────────
const grid = (n: number) => Math.round(n / 8) * 8

/** PURE — where words may sit and at what size. 9:16 keeps clear of the platform controls (top 14%, bottom 35%,
 *  right 15%); square uses a 6% margin; wide stays inside the 90% title-safe area. */
function outroZones(width: number, height: number) {
  const upright = height / width >= 1.7
  const m = width > height ? 0.05 : 0.06
  // Upright: the published insets (safeInsets), with the right side widened to clear the platform's action rail.
  const zone = upright
    ? { ...safeInsets(width, height), right: Math.ceil(width * 0.15) }
    : { left: Math.ceil(width * m), right: Math.ceil(width * m), top: Math.ceil(height * m), bottom: Math.ceil(height * m) }
  const short = Math.min(width, height)
  const small = Math.ceil(height * 0.0222)
  return { zone, lead: grid(upright ? height * 0.036 : short * 0.056), contact: grid(upright ? height * 0.028 : short * 0.04), small }
}

/** White on the brand colour when it reads (7:1), else on near-black; the accent is used for words only at 4.5:1.
 *  The ratio is the one in lib/kernel/newsletter/section-types.ts contrastRatio. */
function outroColors(primary: string, accent: string) {
  const background = (contrastRatio("#FFFFFF", primary) ?? 0) >= 7 ? primary : "#0B101C"
  return { background, accentText: (contrastRatio(accent, background) ?? 0) >= 4.5 ? accent : "#FFFFFF" }
}

/** The words of the AI disclosure, or null when no image is AI-made. */
const aiDisclosure = (photoSource?: string | null) =>
  photoSource === "ai_generated_demo" ? "Demo: fictional property. Photos are AI-generated."
    : /^ai(_|$)/i.test(photoSource ?? "") ? "Some photos are AI-generated or AI-altered." : null

const EhoMark: React.FC<{ size: number }> = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Equal Housing Opportunity logo" style={{ flexShrink: 0 }}>
    <path d="M12 2 1 9v2h2v11h18V11h2V9z M6 9.8 12 6l6 3.8V19H6z M8.5 11h7v2h-7z M8.5 14.5h7v2h-7z" fill="#fff" fillRule="evenodd" />
  </svg>
)

export const EndCard: React.FC<EndCardProps> = ({
  brand, headline, subline, detail, footer, fontFamily, qrCodeDataUrl, qrCaption, mlsClean, showQr = true,
  background, fadeInFrames = 15, mlsNumber, photoSource, presenterClip,
}) => {
  const frame = useCurrentFrame()
  const { width, height, props: videoProps } = useVideoConfig()
  // The paid-ad variant (2 s): lockup and band only. The platform's own button is the call to action.
  const ad = (videoProps as { adCut?: boolean } | undefined)?.adCut === true
  const { zone, lead, contact, small } = outroZones(width, height)
  const colors = outroColors(brand.primaryColor, brand.accentColor)
  const font = fontFamily ?? "system-ui, -apple-system, sans-serif"
  // fadeInFrames 0 = the lockup is complete on the first frame; the rest follow it in.
  const enter = (at: number): React.CSSProperties => {
    const t = ad || (fadeInFrames <= 0 && at === 0) ? 1 : interpolate(frame, [at, at + 10], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) })
    return { opacity: t, translate: `0 ${Math.round((1 - t) * 24)}px` }
  }
  const eho = brand.showEhoMark ?? true
  const ai = aiDisclosure(photoSource)
  const extra = footer && footer !== brand.brokerageName ? footer : null
  const band = [mlsClean ? null : brand.licenseLine, mlsNumber ? `MLS# ${mlsNumber}` : null, mlsClean ? null : extra].filter(Boolean).join(" · ")
  const who = subline && subline !== brand.brokerageName ? subline : null
  const face = brand.agentPhotoUrl && brand.agentPhotoConsent ? brand.agentPhotoUrl : null
  const badge = showQr && !detail && shouldRenderQrBadge({ qrCodeDataUrl, mlsClean })
  // The band is the frame's disclosure footer: on the safe bottom inset, with room for four lines kept above it.
  const foot = cinemaDisclosureStyle(width, height)
  const banded = footer !== null && (eho || !!band || !!ai)

  return (
    <AbsoluteFill data-bg={colors.background} style={{ backgroundColor: colors.background, fontFamily: font, color: "#fff" }}>
      {background}
      <div style={{ position: "absolute", left: zone.left, right: zone.right, top: zone.top, bottom: banded && !mlsClean ? foot.bottom + Math.ceil(small * 1.3 * 4) + 32 : zone.bottom, display: "flex", flexDirection: "column", justifyContent: mlsClean ? "center" : "space-between", alignItems: "flex-start", textAlign: "left" }}>
        {mlsClean ? (
          <div data-el="cta" style={{ fontSize: lead, fontWeight: 800, lineHeight: 1.15 }}>{headline}</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
            {brand.logoUrl && <div data-el="logo" style={enter(0)}><LogoPlate src={brand.logoUrl} /></div>}
            {brand.brokerageName && <div data-el="brokerage" style={{ ...enter(brand.logoUrl ? 4 : 0), fontSize: lead, fontWeight: 800, lineHeight: 1.12, maxWidth: "100%" }}>{brand.brokerageName}</div>}
          </div>
        )}
        {!mlsClean && !ad && (
          <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>
            {(who || face || presenterClip) && (
              <div data-el="agent" style={{ ...enter(8), display: "flex", alignItems: "center", gap: 24 }}>
                {presenterClip ? <div style={{ width: contact * 3, height: contact * 3, borderRadius: 999, overflow: "hidden" }}>{presenterClip}</div> : face && <SafeImg src={face} style={{ width: contact * 3, height: contact * 3, borderRadius: 999, objectFit: "cover", objectPosition: "50% 20%" }} />}
                {who && <div style={{ fontSize: contact, fontWeight: 600 }}>{who}</div>}
              </div>
            )}
            <div data-el="cta" style={{ ...enter(13), display: "flex", flexDirection: "column", gap: 16, borderLeft: `8px solid ${brand.accentColor}`, paddingLeft: 24 }}>
              <div style={{ fontSize: contact, fontWeight: 800, color: colors.accentText }}>{headline}</div>
              {detail && <div style={{ fontSize: contact, fontWeight: 600 }}>{detail}</div>}
              {badge && <QrOutroBadge inline qrCodeDataUrl={qrCodeDataUrl} caption={qrCaption ?? "Scan to connect"} primaryColor={brand.primaryColor} accentColor={brand.accentColor} />}
            </div>
          </div>
        )}
      </div>
      {banded && (
          <div data-el="compliance" style={{ ...cinemaDisclosureStyle(width, height), ...enter(mlsClean ? 0 : 18), position: "absolute", left: zone.left, right: zone.right, textAlign: "left", letterSpacing: 0, opacity: mlsClean ? 1 : enter(18).opacity, display: "flex", alignItems: "flex-start", gap: 16, fontSize: Math.max(foot.fontSize, small), lineHeight: 1.3 }}>
            {eho && <EhoMark size={small * 2} />}
            <div>
              {eho && <div>Equal Housing Opportunity</div>}
              {band && <div>{band}</div>}
              {ai && <div data-safe={photoSource === "ai_generated_demo" ? "demo" : undefined} data-ai="">{ai}</div>}
            </div>
          </div>
        )}
    </AbsoluteFill>
  )
}

// THE AD VARIANT'S TIMELINE: an `adCut` render is shorter by the end card's extra seconds. The composition is handed
// the organic length (a Sequence reports its own), so nothing inside it moves and the card simply ends at 2 s.
const AD_CUTS = new Map<string, React.FC<Record<string, unknown>>>()
export function withAdCut(Inner: React.ComponentType<Record<string, unknown>>, compositionId: string): React.FC<Record<string, unknown>> {
  const hit = AD_CUTS.get(compositionId)
  if (hit) return hit
  const AdAware: React.FC<Record<string, unknown>> = (props) => {
    const { durationInFrames, fps } = useVideoConfig()
    const trim = adTrimFrames(compositionId, props, fps)
    return trim ? <Sequence durationInFrames={durationInFrames + trim} layout="none"><Inner {...props} /></Sequence> : <Inner {...props} />
  }
  AD_CUTS.set(compositionId, AdAware)
  return AdAware
}

/** THE OFFER BEAT: the hero photo keeps moving; the price (a listing) and one action sit left over a soft shade,
 *  with the QR code beside them. Nothing else. */
export const OfferStatCard: React.FC<{ photo?: string | null; focus?: { x: number; y: number } | null; price?: string | null; action?: string | null; qrCodeDataUrl?: string | null; qrCaption?: string | null; primaryColor: string; accentColor: string; frames: number }> = ({ photo, focus, price, action, qrCodeDataUrl, qrCaption, primaryColor, accentColor, frames }) => {
  const frame = useCurrentFrame()
  const { width, height } = useVideoConfig()
  const { zone, lead, contact } = outroZones(width, height)
  const t = interpolate(frame, [0, 10], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) })
  return (
    <AbsoluteFill data-bg="#000000" style={{ backgroundColor: primaryColor, color: "#fff" }}>
      {photo && <PhotoStage src={photo} focus={focus} progress={frame / Math.max(1, frames)} />}
      <AbsoluteFill style={{ background: "linear-gradient(to right, rgba(0,0,0,0.72), rgba(0,0,0,0.45) 55%, rgba(0,0,0,0.05))" }} />
      <div style={{ position: "absolute", left: zone.left, right: zone.right, bottom: zone.bottom + 48, display: "flex", alignItems: "flex-end", justifyContent: "space-between", flexWrap: "nowrap", gap: 40, opacity: t, translate: `0 ${Math.round((1 - t) * 24)}px` }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0, borderLeft: `8px solid ${accentColor}`, paddingLeft: 24 }}>
          {price && <div data-el="price" style={{ fontFamily: "var(--display)", fontSize: grid(lead * 1.5), fontWeight: 800, lineHeight: 1 }}>{price}</div>}
          {action && <div data-el="cta" style={{ fontSize: contact, fontWeight: 700 }}>{action}</div>}
        </div>
        {qrCodeDataUrl && action && (
          <div data-el="qr" style={{ flexShrink: 0 }}><QrOutroBadge inline codeSize={Math.round(Math.min(width, height) * 0.18)} qrCodeDataUrl={qrCodeDataUrl} caption={qrCaption ?? "Scan to book"} primaryColor={primaryColor} accentColor={accentColor} /></div>
        )}
      </div>
    </AbsoluteFill>
  )
}
