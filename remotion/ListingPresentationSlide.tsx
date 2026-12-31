/**
 * remotion/ListingPresentationSlide.tsx
 *
 * Wave 39 — the listing-presentation differentiator. Most real-
 * estate listing presentations today are static PDFs the seller-side
 * agent emails to the homeowner before the appointment. Conversion
 * data across the industry: those PDFs get opened ~38% of the time
 * and read all the way through ~6% of the time.
 *
 * This composition is one SLIDE of a multi-slide presentation video
 * — the agent's avatar narrates each slide via D-ID, the brokerage
 * brand owns the page chrome, and the listing presentation becomes
 * a 5-8 minute personalized video the homeowner actually watches.
 * Conversion-data benchmark for narrated video presentations is
 * 60-75% completion. The shift in attention is the moat.
 *
 * Single-slide format (1920×1080 horizontal — wide enough that the
 * avatar PIP doesn't fight the body content; matches the laptop /
 * tablet / TV the homeowner is watching on):
 *
 *   ┌──────────────────────────────────────────────────────────────┐
 *   │  brand chrome (logo top-L, slide number top-R)               │
 *   │                                                              │
 *   │  SLIDE TITLE                                                 │
 *   │                                                              │
 *   │  [optional hero image / chart]    [avatar PIP — bottom-R]    │
 *   │  Body paragraph(s)                                           │
 *   │                                                              │
 *   │  brokerage attribution (footer)                              │
 *   └──────────────────────────────────────────────────────────────┘
 *
 * Composer flow:
 *   The presentation-video-composer (separate orchestrator, lands
 *   with W40+ work) chains 5–12 of these slides end-to-end. Each
 *   slide gets a different chunk of the avatar video (D-ID stitches
 *   the full narration into one mp4; we play the right slice per
 *   slide via `startFrame`/`endFrame`). One D-ID job, one ffmpeg
 *   concatenation pass — final deliverable is a single mp4 the
 *   agent sends as a portal asset + email attachment.
 *
 * Per-slide duration is the LOG-related field: the composer
 * computes it from the narration length for that slide (passed via
 * `durationInFrames` at chain time), so the slide and the audio
 * stay in sync without a separate sync pass.
 *
 * Slide kinds (visual layouts the body can take):
 *   - "title"     full-bleed title + subhead, avatar centered
 *   - "image"     hero image left ~60% + body text right ~40%
 *   - "chart"     SVG/canvas chart left + body right (W40 will
 *                 supply the chart payload as React content)
 *   - "comps"     side-by-side comparable-properties grid
 *   - "closing"   centered CTA + agent contact info
 *
 * For this composition we render the "image" + "title" + "closing"
 * variants natively; the "chart" + "comps" variants accept arbitrary
 * React children via the `bodyContent` prop so the composer can
 * inject whatever it needs without forking compositions.
 */
import React from "react"
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion"
import { SafeImg } from "./components/SafeImg"
import { AvatarPIP } from "./components/AvatarPIP"
import { AdPlacementChrome } from "./components/AdPlacementChrome"
import { presenterDisclosureOf } from "../lib/remotion/composition-geometry"
import { cinemaDisclosureStyle, cinemaFrame, cinemaSlideFooterStack, deckBandHeight, deckPortraitFit, SLIDE_PRESENTER_PIP, slideDisclosureText } from "../lib/video/cinema-finish"

export type SlideKind = "title" | "image" | "comps" | "chart" | "closing"

export interface ListingPresentationSlideProps {
  kind:           SlideKind
  /** 1-based slide index (e.g. 3 of 8). */
  slideNumber:    number
  totalSlides:    number
  title:          string
  /** Body paragraphs — array so each renders with a paragraph gap. */
  body:           string[]
  /** Optional hero image (used when kind='image'). */
  heroImageUrl?:  string | null
  /** Custom React content for chart/comps slides. The composer
   *  hands in whatever it needs; this composition just frames it. */
  bodyContent?:   React.ReactNode
  /** D-ID avatar narration for THIS slide. The composer passes the
   *  full narration video and the slice that maps to this slide. */
  avatarVideoUrl: string | null
  avatarStartFrame: number
  avatarEndFrame:   number
  /** Agent's static photo fallback. */
  agentPhotoUrl:  string | null
  /** Agent's display name — used in the bottom-right name plate. */
  agentName:      string
  brand: {
    primaryColor:    string
    accentColor:     string
    surfaceColor?:   string   // body background; defaults to #FFFFFF
    logoUrl?:        string
    brokerageName:   string
    licenseLine?:    string
    showEhoMark?:    boolean
    /** WAVE 159 (159V), deck layout only — every value from the TENANT's brand kit at render time, never a default identity. */
    columnColor?:       string   // the dark brand column; defaults to primaryColor
    fontFamily?:        string   // body type
    headingFontFamily?: string   // display type (the reference deck sets titles in an italic serif)
    imprint?:           string   // the footer imprint: agent | team | brokerage, as the tenant spells it
  }
  /**
   * WAVE 159 (159V) — THE DECK LAYOUT the owner's reference presentation uses ("use the uploaded sample as a
   * template" — structure and framing, not identity). Absent / "classic" renders exactly as before.
   *   · a card (kind title / closing): a light content column (~60 %) — logo, letter-spaced eyebrow, display
   *     title, accent rule, subtitle — and a dark brand column (~40 %) holding the presenter CIRCLE, centred
   *     (reference pp. 1, 2, 15);
   *   · a content slide (any other kind): the content column (~72 %) — logo, eyebrow (the section), display
   *     title, accent rule, one to three short points — and a narrow dark column (~28 %) with the chapter
   *     number large in the accent colour, the section label, and the presenter circle under them (pp. 3–14);
   *   · every slide: an accent bar across the top and the imprint line in the footer.
   */
  layout?:         "classic" | "deck_columns"
  /** Deck layout: the letter-spaced line above the title (the section — "Discovery", "Pricing" …). */
  eyebrow?:        string | null
  /** Deck layout, cards: the line under the accent rule (the property, the team, the website). */
  subtitle?:       string | null
  /** Deck layout, content slides: the chapter number shown large in the brand column. */
  chapterNumber?:  number | null
  /** WAVE 159 Dec 23 round B (lane MD2b, P2-5): who presents it, staged by the avatar orchestrator when a D-ID clip joins the
   *  render — an AI presenter's disclosure is printed IN THE FRAME (lib/remotion/composition-geometry.ts presenterDisclosureOf). */
  presenter?: { mode?: string | null; disclosure?: string | null } | null
}

export const ListingPresentationSlide: React.FC<ListingPresentationSlideProps> = (props) => {
  const slide = props.layout === "deck_columns" ? <DeckColumnsSlide {...props} /> : <ClassicSlide {...props} />
  // THE PRESENTER'S DISCLOSURE, BURNED IN (lane MD2b, P2-5) — ONE mount for both layouts (and for ListingSectionReel, which
  // renders this slide and hands it its presenter): an AI presenter narrating the slide is said in the frame on every frame.
  // No presenter → the slide renders exactly as before (FullListingPresentation's cards pass none: they show the agent's photo).
  const line = presenterDisclosureOf({ presenter: props.presenter, avatarVideoUrl: props.avatarVideoUrl })
  if (!line) return slide
  return (
    <AbsoluteFill>
      {slide}
      <SlidePresenterLine line={line} brand={props.brand} deck={props.layout === "deck_columns"} />
    </AbsoluteFill>
  )
}

const SlidePresenterLine: React.FC<{ line: string; brand: ListingPresentationSlideProps["brand"]; deck: boolean }> = ({ line, brand, deck }) => {
  const { width, height, durationInFrames } = useVideoConfig()
  const { safe } = cinemaFrame(width, height)
  // Under the classic layout's 80 px brand bar; the deck layout's accent bar is thin, so its line keeps the safe inset.
  return <AdPlacementChrome placement={null} brokerageName={brand.brokerageName} showEhoMark={brand.showEhoMark ?? true}
    accentColor={brand.accentColor} hiddenFromFrame={durationInFrames} offsetTop={deck ? 0 : Math.max(0, 92 - safe.top)} presenterDisclosure={line} />
}

const ClassicSlide: React.FC<ListingPresentationSlideProps> = ({
  kind, slideNumber, totalSlides, title, body, heroImageUrl,
  bodyContent, avatarVideoUrl, avatarStartFrame, avatarEndFrame,
  agentPhotoUrl, agentName, brand,
}) => {
  const surface = brand.surfaceColor ?? "#FFFFFF"
  // WAVE 90 (lane 90E — the lane's real render): the footer, the nameplate and
  // the body's bottom edge come from the ONE slide stack (lib/video/cinema-
  // finish.ts cinemaSlideFooterStack) — the disclosure ON the safe inset in
  // readable type, the nameplate above it, the caption band above both, the
  // body clear of all three. They were a 40 px bar at the bottom edge in 12 px
  // type, a nameplate 32 px from the edge and a body that ran under the captions.
  // The stack is laid out for THIS disclosure text (a real-length line wraps
  // beside the presenter ring; the rows above stand on all of its lines).
  const { width, height } = useVideoConfig()
  const disclosure = slideDisclosureText(brand)
  const stack = cinemaSlideFooterStack(width, height, disclosure)
  const { safe } = cinemaFrame(width, height)

  return (
    <AbsoluteFill style={{
      backgroundColor: surface,
      fontFamily: "system-ui, -apple-system, sans-serif",
      color: brand.primaryColor,
    }}>
      {/* Brand chrome — top bar */}
      <div style={{
        position: "absolute", top: 0, left: 0, right: 0, height: 80,
        backgroundColor: brand.primaryColor, color: "#fff",
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: `0 ${safe.left}px`,
      }}>
        {brand.logoUrl ? (
          <SafeImg src={brand.logoUrl} style={{ height: 40, objectFit: "contain" }} />
        ) : (
          <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: 2 }}>{brand.brokerageName}</div>
        )}
        <div style={{ fontSize: 16, letterSpacing: 3, color: brand.accentColor, fontWeight: 600 }}>
          {String(slideNumber).padStart(2, "0")} / {String(totalSlides).padStart(2, "0")}
        </div>
      </div>

      {/* Body region — varies by slide kind; its bottom edge clears the footer stack. */}
      <div style={{
        position: "absolute", top: safe.top, left: 0, right: 0, bottom: stack.bodyBottom,
        padding: `24px ${safe.left}px 16px`,
      }}>
        {kind === "title" && (
          <TitleSlideBody title={title} body={body} accentColor={brand.accentColor} />
        )}
        {kind === "image" && (
          <ImageSlideBody title={title} body={body} heroImageUrl={heroImageUrl ?? null} accentColor={brand.accentColor} />
        )}
        {(kind === "chart" || kind === "comps") && (
          <ChartOrCompsSlideBody title={title} body={body} accentColor={brand.accentColor}>
            {bodyContent}
          </ChartOrCompsSlideBody>
        )}
        {kind === "closing" && (
          <ClosingSlideBody title={title} body={body} accentColor={brand.accentColor} brand={brand} />
        )}
      </div>

      {/* Avatar PIP — bottom-right, SLIDE_PRESENTER_PIP (the footer stack reserves
          its column from the same numbers). The slide's avatar slice plays
          underneath; the homeowner sees a continuous narration even as slide
          content cuts. */}
      <AvatarPIP
        avatarVideoUrl={avatarVideoUrl}
        agentPhotoUrl={agentPhotoUrl}
        agentName={agentName}
        startFrame={avatarStartFrame}
        endFrame={avatarEndFrame}
        accentColor={brand.accentColor}
        primaryColor={brand.primaryColor}
        position="bottom-right"
        size={SLIDE_PRESENTER_PIP.size}
        ringWidth={SLIDE_PRESENTER_PIP.ringWidth}
      />

      {/* Bottom-left agent name plate — one line above the disclosure, on the safe side inset. */}
      <div style={{
        position: "absolute", bottom: stack.nameplateBottom, left: safe.left,
        display: "flex", alignItems: "center", gap: 12,
      }}>
        <div style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: brand.accentColor }} />
        <div style={{ fontSize: 22, fontWeight: 600, color: brand.primaryColor }}>{agentName}</div>
      </div>

      {/* Footer: the decorative brand bar fills the unsafe band (no text in it); the
          disclosure line sits ON the safe inset at the caption type step, centred in
          the width LEFT of the presenter ring (stack.presenterRight) — never under it. */}
      <div style={{
        position: "absolute", bottom: 0, left: 0, right: 0, height: stack.footerBarHeight,
        backgroundColor: brand.primaryColor, opacity: 0.9,
      }} />
      <div style={{ position: "absolute", ...cinemaDisclosureStyle(width, height), bottom: stack.disclosureBottom, right: stack.presenterRight, color: brand.primaryColor, opacity: 0.9 }}>
        {disclosure}
      </div>
    </AbsoluteFill>
  )
}

/* ─────────── WAVE 159 (159V): the deck layout ─────────── */

/**
 * The deck's column split, shared with the full presentation so its caption band stays clear of the brand column.
 * WAVE 159 (lane ZD2 — gate Z14): on a PORTRAIT frame (9:16) the brand column becomes a band across the TOP (DeckBandPortrait),
 * so there is no right-hand column for the captions to clear — 0. Landscape is unchanged.
 */
export function deckColumnWidth(width: number, isCard: boolean, height?: number): number {
  if (typeof height === "number" && height > width) return 0
  return Math.round(width * (isCard ? 0.4 : 0.28))
}

const DeckColumnsSlide: React.FC<ListingPresentationSlideProps> = ({
  kind, title, body, eyebrow, subtitle, chapterNumber, avatarVideoUrl, avatarStartFrame, avatarEndFrame,
  agentPhotoUrl, agentName, brand,
}) => {
  const { width, height } = useVideoConfig()
  if (height > width) return <DeckBandPortrait {...{ kind, title, body, eyebrow, subtitle, chapterNumber, avatarVideoUrl, avatarStartFrame, avatarEndFrame, agentPhotoUrl, agentName, brand }} />
  const { safe, type } = cinemaFrame(width, height)
  // One design unit, from the ONE type scale (its body step is 40 px on a full-HD short side) — never a literal frame size.
  const u = type.body / 40
  const isCard = kind === "title" || kind === "closing"
  const colW = deckColumnWidth(width, isCard)
  const leftW = width - colW
  const surface = brand.surfaceColor ?? "#FFFFFF"
  const column = brand.columnColor ?? brand.primaryColor
  const bodyFont = brand.fontFamily ?? "system-ui, -apple-system, sans-serif"
  const displayFont = brand.headingFontFamily ?? "Georgia, 'Times New Roman', serif"
  const disclosure = slideDisclosureText(brand)
  const footerLine = [brand.imprint, disclosure].filter((s) => !!s && String(s).trim()).join("  ·  ")
  // The presenter circle sits IN the brand column, inside the frame's safe area.
  const circle = Math.round(Math.min(colW * (isCard ? 0.62 : 0.6), height * (isCard ? 0.5 : 0.3)))
  const circleLeft = leftW + Math.round((colW - circle) / 2)
  const circleTop = isCard ? Math.round((height - circle) / 2) : Math.min(height - safe.bottom - circle - Math.round(48 * u), Math.round(height * 0.56))
  const points = body.filter((b) => b && b.trim()).slice(0, isCard ? 2 : 3)
  return (
    <AbsoluteFill style={{ backgroundColor: surface, fontFamily: bodyFont, color: brand.primaryColor }}>
      <div style={{ position: "absolute", left: leftW, top: 0, width: colW, height, backgroundColor: column }} />
      <div style={{ position: "absolute", left: 0, top: 0, width, height: Math.max(6, Math.round(10 * u)), backgroundColor: brand.accentColor }} />
      <div style={{ position: "absolute", left: safe.left, top: safe.top, width: leftW - safe.left - Math.round(64 * u), bottom: Math.max(safe.bottom + Math.round(64 * u), cinemaSlideFooterStack(width, height, disclosure).bodyBottom), display: "flex", flexDirection: "column" }}>
        {brand.logoUrl
          ? <SafeImg src={brand.logoUrl} style={{ height: Math.round(64 * u), objectFit: "contain", alignSelf: "flex-start" }} />
          : <div style={{ fontSize: Math.round(26 * u), fontWeight: 700, letterSpacing: Math.round(3 * u) }}>{brand.brokerageName}</div>}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center" }}>
          {eyebrow ? <div style={{ fontSize: Math.round(24 * u), letterSpacing: Math.round(8 * u), textTransform: "uppercase", color: brand.accentColor, fontWeight: 600, marginBottom: Math.round(18 * u) }}>{eyebrow}</div> : null}
          <div style={{ fontFamily: displayFont, fontStyle: "italic", fontSize: Math.round((isCard ? 96 : 76) * u), lineHeight: 1.08, color: brand.primaryColor }}>{title}</div>
          <div style={{ width: Math.round(140 * u), height: Math.max(3, Math.round(5 * u)), backgroundColor: brand.accentColor, margin: `${Math.round(28 * u)}px 0` }} />
          {subtitle ? <div style={{ fontSize: Math.round(32 * u), opacity: 0.85, marginBottom: Math.round(12 * u) }}>{subtitle}</div> : null}
          {points.map((p, i) => (
            <div key={i} style={{ display: "flex", gap: Math.round(18 * u), alignItems: "baseline", fontSize: Math.round(34 * u), lineHeight: 1.35, marginTop: Math.round(10 * u) }}>
              {!isCard ? <span style={{ width: Math.round(12 * u), height: Math.round(12 * u), borderRadius: 999, backgroundColor: brand.accentColor, flex: "none", position: "relative", top: -Math.round(4 * u) }} /> : null}
              <span>{p}</span>
            </div>
          ))}
        </div>
      </div>
      {!isCard && chapterNumber != null ? (
        <div style={{ position: "absolute", left: leftW, width: colW, top: safe.top + Math.round(10 * u), textAlign: "center" }}>
          <div style={{ fontFamily: displayFont, fontSize: Math.round(200 * u), lineHeight: 1, color: brand.accentColor }}>{String(chapterNumber).padStart(2, "0")}</div>
          {eyebrow ? <div style={{ marginTop: Math.round(14 * u), fontSize: Math.round(20 * u), letterSpacing: Math.round(7 * u), textTransform: "uppercase", color: surface, opacity: 0.85 }}>{eyebrow}</div> : null}
        </div>
      ) : null}
      <AvatarPIP
        avatarVideoUrl={avatarVideoUrl}
        agentPhotoUrl={agentPhotoUrl}
        agentName={agentName}
        startFrame={avatarStartFrame}
        endFrame={avatarEndFrame}
        accentColor={brand.accentColor}
        primaryColor={column}
        size={circle}
        ringWidth={Math.max(3, Math.round(6 * u))}
        placement={{ left: circleLeft, top: circleTop }}
      />
      <div style={{ position: "absolute", left: leftW, width: colW, top: circleTop + circle + Math.round(18 * u), textAlign: "center", color: surface, fontSize: Math.round(24 * u), fontWeight: 600 }}>{agentName}</div>
      {footerLine ? (
        <div style={{ position: "absolute", left: safe.left, width: leftW - safe.left - Math.round(48 * u), bottom: safe.bottom, fontSize: Math.round(18 * u), letterSpacing: Math.round(3 * u), textTransform: "uppercase", opacity: 0.75 }}>{footerLine}</div>
      ) : null}
    </AbsoluteFill>
  )
}

/**
 * WAVE 159 (lane ZD2 — gate Z14). THE DECK LAYOUT ON A 9:16 FRAME. At base the deck layout was landscape-only: on a portrait
 * reel the 28 % brand column was ~300 px wide, the presenter circle shrank to a thumbnail and the content column's display
 * title ran under the platform UI. Here the brand column becomes a band across the top (the presenter CIRCLE centred in it —
 * with the chapter number beside it on content slides), the content runs full width beneath it, and the bottom of the frame
 * is left to the captions and the platform's own UI (safe.bottom + the caption reserve). Same props, same brand fields.
 */
const DeckBandPortrait: React.FC<Pick<ListingPresentationSlideProps, "kind" | "title" | "body" | "eyebrow" | "subtitle" | "chapterNumber" | "avatarVideoUrl" | "avatarStartFrame" | "avatarEndFrame" | "agentPhotoUrl" | "agentName" | "brand">> = ({
  kind, title, body, eyebrow, subtitle, chapterNumber, avatarVideoUrl, avatarStartFrame, avatarEndFrame,
  agentPhotoUrl, agentName, brand,
}) => {
  const { width, height } = useVideoConfig()
  const { safe, type } = cinemaFrame(width, height)
  const u = type.body / 40
  const isCard = kind === "title" || kind === "closing"
  const bandH = deckBandHeight(height, isCard)
  const surface = brand.surfaceColor ?? "#FFFFFF"
  const column = brand.columnColor ?? brand.primaryColor
  const bodyFont = brand.fontFamily ?? "system-ui, -apple-system, sans-serif"
  const displayFont = brand.headingFontFamily ?? "Georgia, 'Times New Roman', serif"
  const disclosure = slideDisclosureText(brand)
  const footerLine = [brand.imprint, disclosure].filter((s) => !!s && String(s).trim()).join("  ·  ")
  // The circle and the name under it live INSIDE the band, below the platform's top inset (safe.top) — never spilling onto the
  // light surface, where the name (set in the surface colour) would vanish.
  const nameH = Math.round(40 * u)
  const circle = Math.round(Math.max(0, Math.min(width * (isCard ? 0.46 : 0.34), bandH - safe.top - nameH - Math.round(44 * u))))
  const circleLeft = isCard || chapterNumber == null ? Math.round((width - circle) / 2) : width - safe.right - circle
  const circleTop = safe.top + Math.max(0, Math.round((bandH - safe.top - circle - nameH) / 2))
  // The caption band (CaptionLayer — the reel lays it on THIS stack, for the same disclosure) sits under the content: the
  // content ends at the stack's bodyBottom, so a two-line caption never lands on a point.
  const contentTop = bandH + Math.round(48 * u)
  const contentBottom = cinemaSlideFooterStack(width, height, disclosure).bodyBottom
  const showEyebrow = !!eyebrow && (isCard || chapterNumber == null)
  const fit = deckPortraitFit({ width, height, isCard, title, subtitle, points: body.filter((b) => b && b.trim()).slice(0, isCard ? 2 : 3), eyebrow: showEyebrow, logo: !!brand.logoUrl, disclosure })
  const k = fit.scale
  const points = fit.points
  return (
    <AbsoluteFill style={{ backgroundColor: surface, fontFamily: bodyFont, color: brand.primaryColor }}>
      <div style={{ position: "absolute", left: 0, top: 0, width, height: bandH, backgroundColor: column }} />
      <div style={{ position: "absolute", left: 0, top: 0, width, height: Math.max(6, Math.round(10 * u)), backgroundColor: brand.accentColor }} />
      {!isCard && chapterNumber != null ? (
        <div style={{ position: "absolute", left: safe.left, top: circleTop, height: circle, display: "flex", flexDirection: "column", justifyContent: "center" }}>
          <div style={{ fontFamily: displayFont, fontSize: Math.round(170 * u), lineHeight: 1, color: brand.accentColor }}>{String(chapterNumber).padStart(2, "0")}</div>
          {eyebrow ? <div style={{ marginTop: Math.round(10 * u), fontSize: Math.round(22 * u), letterSpacing: Math.round(6 * u), textTransform: "uppercase", color: surface, opacity: 0.85, maxWidth: width - safe.left - safe.right - circle - Math.round(40 * u) }}>{eyebrow}</div> : null}
        </div>
      ) : null}
      <AvatarPIP
        avatarVideoUrl={avatarVideoUrl}
        agentPhotoUrl={agentPhotoUrl}
        agentName={agentName}
        startFrame={avatarStartFrame}
        endFrame={avatarEndFrame}
        accentColor={brand.accentColor}
        primaryColor={column}
        size={circle}
        ringWidth={Math.max(3, Math.round(6 * u))}
        placement={{ left: circleLeft, top: circleTop }}
      />
      <div style={{ position: "absolute", left: circleLeft - Math.round(80 * u), width: circle + Math.round(160 * u), top: circleTop + circle + Math.round(12 * u), textAlign: "center", color: surface, fontSize: Math.round(26 * u), fontWeight: 600 }}>{agentName}</div>
      <div style={{ position: "absolute", left: safe.left, right: safe.right, top: contentTop, bottom: contentBottom, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {brand.logoUrl
          ? <SafeImg src={brand.logoUrl} style={{ height: Math.round(60 * u * k), objectFit: "contain", alignSelf: "flex-start" }} />
          : <div style={{ fontSize: Math.round(26 * u * k), fontWeight: 700, letterSpacing: Math.round(3 * u) }}>{brand.brokerageName}</div>}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center" }}>
          {showEyebrow ? <div style={{ fontSize: Math.round(24 * u * k), letterSpacing: Math.round(7 * u * k), textTransform: "uppercase", color: brand.accentColor, fontWeight: 600, marginBottom: Math.round(16 * u * k) }}>{eyebrow}</div> : null}
          <div style={{ fontFamily: displayFont, fontStyle: "italic", fontSize: Math.round((isCard ? 84 : 68) * u * k), lineHeight: 1.08, color: brand.primaryColor }}>{title}</div>
          <div style={{ width: Math.round(140 * u), height: Math.max(3, Math.round(5 * u)), backgroundColor: brand.accentColor, margin: `${Math.round(26 * u * k)}px 0` }} />
          {subtitle ? <div style={{ fontSize: Math.round(32 * u * k), opacity: 0.85, marginBottom: Math.round(12 * u * k) }}>{subtitle}</div> : null}
          {points.map((p, i) => (
            <div key={i} style={{ display: "flex", gap: Math.round(18 * u), alignItems: "baseline", fontSize: Math.round(36 * u * k), lineHeight: 1.35, marginTop: Math.round(12 * u * k) }}>
              {!isCard ? <span style={{ width: Math.round(12 * u), height: Math.round(12 * u), borderRadius: 999, backgroundColor: brand.accentColor, flex: "none", position: "relative", top: -Math.round(4 * u) }} /> : null}
              <span>{p}</span>
            </div>
          ))}
        </div>
      </div>
      {footerLine ? (
        <div style={{ position: "absolute", left: safe.left, right: safe.right, bottom: safe.bottom, fontSize: Math.round(18 * u), letterSpacing: Math.round(3 * u), textTransform: "uppercase", opacity: 0.75, textAlign: "center" }}>{footerLine}</div>
      ) : null}
    </AbsoluteFill>
  )
}

/* ─────────── slide body kinds ─────────── */

const TitleSlideBody: React.FC<{ title: string; body: string[]; accentColor: string }> = ({ title, body, accentColor }) => {
  const frame = useCurrentFrame()
  return (
    <div style={{
      height: "100%", display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center", textAlign: "center",
    }}>
      <div style={{
        width: 64, height: 4, backgroundColor: accentColor, marginBottom: 32,
        opacity: interpolate(frame, [0, 12], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
      }} />
      <div style={{
        fontSize: 84, fontWeight: 800, lineHeight: 1.05, marginBottom: 24,
        opacity: interpolate(frame, [6, 24], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
      }}>
        {title}
      </div>
      {body.map((p, i) => (
        <div key={i} style={{
          fontSize: 28, opacity: interpolate(frame, [18 + i * 6, 36 + i * 6], [0, 0.8], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          maxWidth: 1200, lineHeight: 1.45,
        }}>{p}</div>
      ))}
    </div>
  )
}

// WAVE 91 (lane 91E — the first real render of the hero-image kind): with no hero
// image the 58 % photo box printed the words "Photo placeholder" on a grey panel —
// shipped to a client — and the text column kept its 42 % beside an empty box.
// No photo → no box: the copy takes the whole body width (the title kind's
// reading measure). The photo box, when there is a photo, is unchanged.
const ImageSlideBody: React.FC<{
  title: string; body: string[]; heroImageUrl: string | null; accentColor: string
}> = ({ title, body, heroImageUrl, accentColor }) => {
  return (
    <div style={{ height: "100%", display: "flex", gap: 48 }}>
      {heroImageUrl && (
        <div style={{ width: "58%", height: "100%", borderRadius: 12, overflow: "hidden", backgroundColor: "#E5E7EB" }}>
          <SafeImg src={heroImageUrl} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        </div>
      )}
      <div style={{ width: heroImageUrl ? "42%" : "100%", maxWidth: heroImageUrl ? undefined : 1200, display: "flex", flexDirection: "column", justifyContent: "center" }}>
        <div style={{ width: 48, height: 4, backgroundColor: accentColor, marginBottom: 20 }} />
        <div style={{ fontSize: 48, fontWeight: 800, lineHeight: 1.1, marginBottom: 24 }}>
          {title}
        </div>
        {body.map((p, i) => (
          <div key={i} style={{ fontSize: 22, lineHeight: 1.5, marginBottom: 16, opacity: 0.85 }}>{p}</div>
        ))}
      </div>
    </div>
  )
}

const ChartOrCompsSlideBody: React.FC<{
  title: string; body: string[]; accentColor: string; children?: React.ReactNode
}> = ({ title, body, accentColor, children }) => {
  return (
    <div style={{ height: "100%", display: "flex", gap: 48 }}>
      <div style={{ width: "62%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}>
        {children ?? (
          <div style={{ color: "#9CA3AF", fontSize: 22, fontStyle: "italic" }}>
            Chart / comp grid loaded by the composer
          </div>
        )}
      </div>
      <div style={{ width: "38%", display: "flex", flexDirection: "column", justifyContent: "center" }}>
        <div style={{ width: 48, height: 4, backgroundColor: accentColor, marginBottom: 20 }} />
        <div style={{ fontSize: 42, fontWeight: 800, lineHeight: 1.1, marginBottom: 24 }}>
          {title}
        </div>
        {body.map((p, i) => (
          <div key={i} style={{ fontSize: 20, lineHeight: 1.5, marginBottom: 14, opacity: 0.85 }}>{p}</div>
        ))}
      </div>
    </div>
  )
}

const ClosingSlideBody: React.FC<{
  title: string; body: string[]; accentColor: string
  brand: ListingPresentationSlideProps["brand"]
}> = ({ title, body, accentColor, brand }) => {
  return (
    <div style={{
      height: "100%", display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center", textAlign: "center",
    }}>
      <div style={{
        display: "inline-block", padding: "10px 24px", borderRadius: 6,
        backgroundColor: accentColor, color: brand.primaryColor,
        fontSize: 16, fontWeight: 700, letterSpacing: 4, textTransform: "uppercase",
        marginBottom: 28,
      }}>
        Next step
      </div>
      <div style={{ fontSize: 64, fontWeight: 800, lineHeight: 1.05, marginBottom: 24 }}>
        {title}
      </div>
      {body.map((p, i) => (
        <div key={i} style={{ fontSize: 24, lineHeight: 1.45, opacity: 0.8, maxWidth: 1100, marginBottom: 8 }}>{p}</div>
      ))}
    </div>
  )
}

// TOMBSTONE (§1 orphan doctrine — duplicate exists, merge onto survivor
// first): the private `AvatarPIP` that stood here (bottom-right, 280×280,
// `trimBefore={startFrame} trimAfter={endFrame}` with NO freeze/fade guard)
// was byte-identical to BuyerConsultationSlide.tsx's own private duplicate
// and a `position`-less subset of the shared survivor. Wave 61 re-audit:
// merged its "bottom-right" geometry onto remotion/components/AvatarPIP.tsx
// (position="bottom-right" | size=280 | ringWidth=5), which also gives this
// slide the avatarPipWindowFade freeze guard the private copy never had.
// Survivor: remotion/components/AvatarPIP.tsx:52.
