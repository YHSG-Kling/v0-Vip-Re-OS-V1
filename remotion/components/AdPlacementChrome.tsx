/**
 * remotion/components/AdPlacementChrome.tsx — wave 159 (round Z, lane ZV)
 *
 * THE AD FRAME'S IDENTITY LINE. When a render names an ad `placement`
 * (lib/remotion/composition-geometry.ts AD_PLACEMENTS — 9:16, 4:5, 1:1, 16:9), every frame before the
 * end card carries the brokerage's name and the Equal Housing Opportunity line, so a viewer who sees
 * any one second of the ad can tell who is advertising (lib/video/media-variant-contract.ts
 * planPlacementSet refuses a master with no brokerage name or with the line switched off). The end
 * card carries the full disclosure (cinemaDisclosureStyle), so this line stops where the end card
 * starts.
 *
 * It sits on the safe top inset (lib/video/body-visual-model.ts safeInsets via cinemaFrame), on the
 * cinema type scale's caption step — never inside the band the platforms paint their own UI over, and
 * never on the burned-in caption band at the bottom. No placement → nothing renders: an organic render
 * keeps its registered look byte for byte.
 *
 * `sourceLine` (optional) prints beneath it — the PROOF beat's citation ("Source: …, as of …") for a
 * format whose proof is a sourced figure. A figure without its source is held upstream
 * (lib/video/script-structure.ts assessVideoAdBeatSheet); this is where the source is SHOWN.
 */
import React from "react"
import { useCurrentFrame, useVideoConfig, interpolate } from "remotion"
import { adPlacementOf, presenterDisclosureOf } from "../../lib/remotion/composition-geometry"
import { cinemaFrame } from "../../lib/video/cinema-finish"

export interface AdPlacementChromeProps {
  placement?: string | null
  brokerageName: string
  showEhoMark?: boolean
  accentColor: string
  /** The frame the end card starts on — the line hides from here (the end card carries the disclosure). */
  hiddenFromFrame: number
  sourceLine?: string | null
  /** px to push the line down when the composition already owns the top-left corner (e.g. an area chip). */
  offsetTop?: number
  /**
   * THE PRESENTER'S DISCLOSURE, BURNED IN (wave 159 Dec 23, lane MD — Z17 / QZ26): the line an AI presenter (a stock face or the
   * agent's twin) must carry, resolved by lib/remotion/composition-geometry.ts presenterDisclosureOf from the staged props. It is
   * drawn on every frame before the end card, on every ratio — WITH OR WITHOUT an ad placement — so the disclosure is in the
   * pixels a viewer sees, not only in the render's props.
   */
  presenterDisclosure?: string | null; instant?: boolean /* true → on the first frame too (the poster) */
}

/** How far below the safe top this layer reaches (the line, and the lockup of a placed cut): top content starts under it. */
export const presenterLineBand = (width: number, height: number, placed: boolean): number =>
  Math.round(Math.min(width, height) * ((height > width ? 0.105 : 0.065) + (placed ? (height > width ? 0.11 : 0.065) : 0)))

export const AdPlacementChrome: React.FC<AdPlacementChromeProps> = ({
  placement, brokerageName, showEhoMark, accentColor, hiddenFromFrame, sourceLine, offsetTop = 0, presenterDisclosure, instant,
}) => {
  const frame = useCurrentFrame()
  const { width, height, props: renderProps } = useVideoConfig()
  const placed = !!adPlacementOf({ placement })
  // The caller's line, else the one the RENDER's own props call for (an avatar clip nobody staged a presenter for).
  const disclosure = String(presenterDisclosure ?? presenterDisclosureOf(renderProps) ?? "").trim()
  if (!placed && !disclosure) return null
  if (frame >= hiddenFromFrame) return null
  const { safe, type } = cinemaFrame(width, height)
  const fade = instant || disclosure ? 1 : interpolate(frame, [0, 8], [0.0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
  const name = String(brokerageName ?? "").trim()
  const eho = showEhoMark ?? true
  // A name a phone viewer can read (at least 2.5% of the frame), and the fair-housing words under it on an upright frame.
  const nameSize = Math.max(Math.round(type.caption * 0.86), Math.ceil(height * 0.025))
  const upright = height > width
  return (
    <div style={{
      position: "absolute", top: safe.top + offsetTop, left: safe.left, right: safe.right,
      display: "flex", flexDirection: "column", alignItems: "flex-start", gap: Math.round(type.caption * 0.35),
      opacity: fade, pointerEvents: "none",
    }}>
      {placed && <div style={{
        display: "inline-flex", flexDirection: upright ? "column" : "row", alignItems: upright ? "flex-start" : "center", gap: upright ? 4 : Math.round(type.caption * 0.45),
        padding: `${Math.round(type.caption * 0.32)}px ${Math.round(type.caption * 0.6)}px`,
        borderRadius: Math.round(type.caption * 0.3),
        backgroundColor: "rgba(10, 16, 24, 0.62)",
        color: "#fff", fontSize: nameSize, fontWeight: 700, letterSpacing: 1.2,
        lineHeight: 1.15,
      }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: Math.round(type.caption * 0.4) }}>
          <span style={{ width: Math.round(type.caption * 0.28), height: Math.round(type.caption * 0.28), borderRadius: 999, backgroundColor: accentColor, display: "inline-block" }} />
          <span>{name}</span>
        </span>
        {eho && <span style={{ fontWeight: 500, opacity: 0.82, fontSize: Math.round(nameSize * 0.68) }}>{upright ? "" : "· "}Equal Housing Opportunity</span>}
      </div>}
      {placed && sourceLine && String(sourceLine).trim() && (
        <div style={{
          padding: `${Math.round(type.caption * 0.22)}px ${Math.round(type.caption * 0.5)}px`,
          borderRadius: Math.round(type.caption * 0.25),
          backgroundColor: "rgba(10, 16, 24, 0.5)",
          color: "rgba(255,255,255,0.9)", fontSize: Math.round(type.caption * 0.6), fontWeight: 500, letterSpacing: 0.5,
          lineHeight: 1.25, maxWidth: width - safe.left - safe.right,
        }}>
          {String(sourceLine).trim()}
        </div>
      )}
      {disclosure && (
        <div data-disclosure="presenter" style={{
          padding: `${Math.round(type.caption * 0.22)}px ${Math.round(type.caption * 0.5)}px`,
          borderRadius: Math.round(type.caption * 0.25),
          backgroundColor: "rgba(10, 16, 24, 0.62)",
          color: "#fff", fontSize: upright ? Math.max(Math.round(type.caption * 0.6), Math.ceil(width * 0.028)) : Math.round(type.caption * 0.6), fontWeight: 600, letterSpacing: 0.4,
          lineHeight: 1.25, maxWidth: width - safe.left - safe.right,
        }}>
          {disclosure}
        </div>
      )}
    </div>
  )
}

/**
 * THE HOOK HEADLINE — the beat sheet's hook as the first frame's headline (lane ZV). Balanced line breaks (no one-word
 * last line), a measure that suits the frame (wider in 16:9), the display step of the cinema type scale, and one accent
 * rule beneath it. Opacity comes from interpolate (no CSS transition — Remotion renders frame by frame).
 */
export const HookHeadline: React.FC<{ text: string; accentColor: string; startFrame?: number; shadow?: boolean }> = ({ text, accentColor, startFrame = 0, shadow }) => {
  const frame = useCurrentFrame()
  const { width, height } = useVideoConfig()
  const { type } = cinemaFrame(width, height)
  const landscape = width > height
  const measure = landscape ? Math.min(width - 256, 1440) : Math.min(width - 128, 960)
  const fontSize = Math.round(type.display * (landscape ? 1.0 : 0.92))
  const appear = interpolate(frame, [startFrame + 2, startFrame + 12], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
  const rule = interpolate(frame, [startFrame + 8, startFrame + 22], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginBottom: Math.round(type.body * 0.6) }}>
      <div style={{
        fontSize, color: "#fff", fontWeight: 800, lineHeight: 1.08, letterSpacing: -0.5,
        maxWidth: measure, opacity: appear, textWrap: "balance",
        textShadow: shadow ? "0 4px 24px rgba(0,0,0,0.45)" : undefined,
      } as React.CSSProperties}>
        {text}
      </div>
      <div style={{ marginTop: Math.round(type.body * 0.7), width: Math.round(type.display * 1.4 * rule), height: Math.max(4, Math.round(type.caption * 0.18)), borderRadius: 999, backgroundColor: accentColor }} />
    </div>
  )
}
