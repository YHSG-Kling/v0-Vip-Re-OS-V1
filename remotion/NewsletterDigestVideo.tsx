/**
 * remotion/NewsletterDigestVideo.tsx
 *
 * Cost-bounded newsletter video — rendered ONCE per newsletter_campaigns row
 * and embedded in every recipient's email body. $0.30 per campaign,
 * regardless of recipient count, instead of $0.30 × N.
 *
 * 20 seconds @ 30fps = 600 frames. Vertical 9:16 (1080×1920) so the embedded
 * <video> renders well on mobile email clients (which is where most
 * recipients open).
 *
 *   0–2s   IntroFrame      — brokerage logo + campaign subject line
 *   2–10s  MarketBeat      — "This week in your market" headline strip with
 *                            a key stat (median price / inventory / DOM —
 *                            passed via inputProps.marketBeat)
 *   10–17s SectionHighlights — up to 3 newsletter section titles flashing
 *                              ("Market Update • New Listings • Local News")
 *   17–20s OutroCta        — "Open the email to read this week's digest"
 *
 * Voiceover (ElevenLabs cloned voice) narrates over the entire reel.
 * Composition is pure-data; the render endpoint resolves brand + facts
 * and passes inputProps.
 */
import { useTenantFonts } from "./components/tenant-font"
import React from "react"
import { Audio } from "@remotion/media"
import { AbsoluteFill, interpolate, Sequence, useCurrentFrame, useVideoConfig } from "remotion"
import { SafeImg } from "./components/SafeImg"
import { EndCard } from "./components/EndCard"
import { CaptionLayer } from "./components/CaptionLayer"
import { computeAssemblyTimeline, evenShotSlots, slideFadeRange } from "../lib/video/assembly-timeline"
import { compositionBookends } from "../lib/video/duration-model"
import { cinemaFrame } from "../lib/video/cinema-finish"
import { AdPlacementChrome } from "./components/AdPlacementChrome"
import { cutOr, stressedWordFrame, type CaptionCue } from "../lib/video/caption-plan"

export interface NewsletterDigestVideoProps {
  subject:        string
  marketBeat:     string       // e.g. "Median price up 3.2% vs last month"
  sectionTitles:  string[]     // up to 3 (e.g. "Market Update", "New Listings", "Local News")
  brand: {
    primaryColor:  string
    accentColor:   string
    logoUrl?:      string
    brokerageName: string
    /** Equal Housing Opportunity mark on the outro. Defaults true. This is
     *  MARKET/listing-facing content (median price, inventory, DOM figures)
     *  mailed to every recipient's inbox, so it carries the same fair-housing
     *  mark every other listing/market reel in remotion/** renders (JustListedReel,
     *  MarketUpdateReel, CMAReel, …) — this composition was the one video-shaped
     *  composition in the registry with no showEhoMark prop at all (found in the
     *  wave-48 assembly audit; scripts/video-assembly-simulator.ts §branding
     *  asserts every MARKETING/CHART_REEL composition declares + renders it). */
    showEhoMark?:  boolean
    fontFamily?:   string | null
    agentName?:     string
    agentPhone?:    string
    agentPhotoUrl?: string
  }
  /** Measured market figures with their source. Absent → the text beat. Nothing is computed or invented here. */
  figures?: {
    area: string
    medianPrice?: number | null
    priceLow?: number | null
    priceHigh?: number | null
    daysOnMarket?: number | null
    activeListings?: number | null
    sourceLine: string
  } | null
  voiceoverUrl?:  string
  /** Tracked outro QR PNG data URL (lib/video/video-qr.ts). Optional +
   *  default-off — when absent the outro renders exactly as before. */
  qrCodeDataUrl?: string | null
  /** Caption under the outro QR, e.g. "Scan to read". */
  qrCaption?:     string
  /** SOUND-OFF CAPTIONS (additive + default-off, wave 61). Precomputed word-accurate
   *  cues built upstream from REAL ElevenLabs alignment — preferred. See CaptionLayer. */
  captionsCues?:  CaptionCue[] | null
  /** SOUND-OFF CAPTIONS fallback — the raw VO script text; CaptionLayer estimates
   *  timing in-composition when no cues are supplied. Absent → no captions. */
  captionScript?: string | null
  /** WAVE 83 (lane 83B) — the voiceover explainer (lib/video/custom-video-archetypes.ts
   *  voiceover_explainer) rides this composition for agents with no ready twin: a topic
   *  is not "this week's digest", so the four chrome labels are props. Absent → the
   *  newsletter wording below, unchanged. */
  beatLabel?:     string | null
  sectionsLabel?: string | null
  endHeadline?:   string | null
  endSubline?:    string | null
}

// THE BODY IS COMPUTED, NOT TYPED (wave 78, lib/video/duration-model.ts). A
// FRAMES table (INTRO_END 60 … OUTRO_END 600) stood here. Bookends come from
// the ONE registry; the market beat and the section highlights split whatever
// body the render's durationInFrames leaves, in the same 8:7 proportion.
const BOOKENDS = compositionBookends("NewsletterDigestVideo")
const INTRO = BOOKENDS.introFrames
const OUTRO = BOOKENDS.outroFrames
const shortValue = (n: number) => n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(2)}M` : `$${Math.round(n / 1000)}K`
const headline = (s: string) => s.replace(/^discover\s*:\s*/i, "")
const countUp = (frame: number, to: number) => Math.round(interpolate(frame, [0, 15], [0, to], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }))

/** A drawn street grid behind the type: texture only, it carries no data. */
const MapLines: React.FC<{ color: string }> = ({ color }) => {
  const { width, height } = useVideoConfig()
  const step = Math.round(Math.min(width, height) / 7)
  const n = Math.ceil((width + height) / step)
  return (
    <svg width={width} height={height} style={{ position: "absolute", opacity: 0.09 }}>
      {Array.from({ length: n }, (_, i) => (
        <g key={i} stroke={color} strokeWidth={i % 3 === 0 ? 5 : 2}>
          <line x1={i * step} y1={0} x2={i * step - height * 0.35} y2={height} />
          <line x1={0} y1={i * step} x2={width} y2={i * step + width * 0.12} />
        </g>
      ))}
    </svg>
  )
}

/** The measured range with the median marked on it. */
const MedianRule: React.FC<{ low: number; high: number; median: number; accent: string; size: number }> = ({ low, high, median, accent, size }) => {
  const frame = useCurrentFrame()
  const at = Math.max(0, Math.min(1, (median - low) / Math.max(1, high - low)))
  const x = interpolate(frame, [0, 15], [0, at * 100], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
  return (
    <div style={{ width: "100%", marginTop: size }}>
      <div style={{ position: "relative", height: 16, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.22)" }}>
        <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${x}%`, borderRadius: 999, backgroundColor: accent }} />
        <div style={{ position: "absolute", left: `${x}%`, top: -12, width: 40, height: 40, marginLeft: -20, borderRadius: 999, backgroundColor: "#fff" }} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: size, color: "#fff", marginTop: size * 0.7 }}>
        <span>{shortValue(low)}</span><span>{shortValue(high)}</span>
      </div>
    </div>
  )
}

/** One mark per day on the market, seven to a row. */
const WeekScale: React.FC<{ days: number; accent: string; size: number }> = ({ days, accent, size }) => {
  const frame = useCurrentFrame()
  const shown = countUp(frame, days)
  const cells = Math.ceil(days / 7) * 7
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(7, ${size}px)`, gap: Math.round(size * 0.3), marginTop: size }}>
      {Array.from({ length: cells }, (_, i) => (
        <div key={i} style={{ height: size, borderRadius: 6, backgroundColor: i < shown ? accent : "rgba(255,255,255,0.18)" }} />
      ))}
    </div>
  )
}

const Figure: React.FC<{ label: string; value: string; valueHidden?: boolean; source: string; children?: React.ReactNode }> = ({ label, value, valueHidden, source, children }) => {
  const { width, height } = useVideoConfig()
  const { safe, type } = cinemaFrame(width, height)
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "flex-start", paddingLeft: safe.left + 24, paddingRight: safe.right + 24, paddingBottom: height > width ? Math.round(height * 0.14) : 0, color: "#fff" }}>
      <div style={{ fontSize: type.body, fontWeight: 700, letterSpacing: 5, textTransform: "uppercase" }}>{label}</div>
      <div style={{ fontFamily: "var(--display)", fontSize: type.display * 2.2, fontWeight: 800, lineHeight: 1.05, fontVariantNumeric: "tabular-nums", visibility: valueHidden ? "hidden" : "visible" }}>{value}</div>
      <div style={{ width: Math.min(width - safe.left - safe.right - 48, 1100) }}>{children}</div>
      <div style={{ fontSize: Math.max(type.caption, Math.ceil(height * 0.017)), opacity: 0.8, marginTop: type.body }}>{source}</div>
    </AbsoluteFill>
  )
}

/** The figure beats share the market window evenly; each states one measure and draws it. */
const FigureBeats: React.FC<NewsletterDigestVideoProps & { windowFrames: number }> = ({ figures, brand, windowFrames, captionsCues }) => {
  const f = figures!
  const { width, height } = useVideoConfig()
  const { type } = cinemaFrame(width, height)
  const beats = [
    f.medianPrice ? "price" : null, f.daysOnMarket ? "days" : null, f.activeListings ? "active" : null,
  ].filter(Boolean) as string[]
  // Each measure arrives on its stressed word (price, days, homes listed); untimed narration shares the window evenly.
  const spoken: Record<string, number | null> = {
    price: stressedWordFrame(captionsCues, /^price$/i),
    days: stressedWordFrame(captionsCues, /^days$/i, { numberLed: true }),
    active: stressedWordFrame(captionsCues, /^(homes|listings)$/i, { numberLed: true }),
  }
  const starts = beats.map((b, i) => (i === 0 ? 0 : (spoken[b] ?? -1) - INTRO))
  const timed = starts.every((f, i) => i === 0 || (f >= starts[i - 1] + 30 && f <= windowFrames - 30))
  const slots = timed
    ? starts.map((from, i) => ({ from, durationInFrames: (starts[i + 1] ?? windowFrames) - from }))
    : evenShotSlots(windowFrames, Math.max(1, beats.length))
  const revealAt = beats[0] === "price" && spoken.price !== null ? Math.max(0, spoken.price - INTRO) : 0
  return (
    <>
      {beats.map((b, i) => (
        <Sequence key={b} from={slots[i].from} durationInFrames={slots[i].durationInFrames}>
          <FigureBeat kind={b} figures={f} accent={brand.accentColor} size={type.body} revealAt={i === 0 ? revealAt : 0} />
        </Sequence>
      ))}
    </>
  )
}

const FigureBeat: React.FC<{ kind: string; figures: NonNullable<NewsletterDigestVideoProps["figures"]>; accent: string; size: number; revealAt: number }> = ({ kind, figures: f, accent, size, revealAt }) => {
  const now = useCurrentFrame()
  const frame = Math.max(0, now - revealAt)
  if (kind === "price") {
    return (
      <Figure label={`${f.area} median price`} value={shortValue(f.medianPrice!)} valueHidden={now < revealAt} source={f.sourceLine}>
        {f.priceLow && f.priceHigh ? <MedianRule low={f.priceLow} high={f.priceHigh} median={f.medianPrice!} accent={accent} size={size} /> : null}
      </Figure>
    )
  }
  if (kind === "days") {
    return (
      <Figure label="Median days on market" value={String(countUp(frame, f.daysOnMarket!))} source={f.sourceLine}>
        <WeekScale days={f.daysOnMarket!} accent={accent} size={size} />
      </Figure>
    )
  }
  return <Figure label="Homes listed now" value={String(countUp(frame, f.activeListings!))} source={f.sourceLine} />
}

/** Who to call, under the content on upright frames. */
const AgentCard: React.FC<{ brand: NewsletterDigestVideoProps["brand"]; hiddenFromFrame: number }> = ({ brand, hiddenFromFrame }) => {
  const frame = useCurrentFrame()
  const { width, height } = useVideoConfig()
  if (height <= width || frame < INTRO || frame >= hiddenFromFrame || !brand.agentName) return null
  const { safe, type } = cinemaFrame(width, height)
  return (
    <div style={{ position: "absolute", left: safe.left + 24, bottom: safe.bottom + Math.round(height * 0.11), display: "flex", alignItems: "center", gap: 20, color: "#fff" }}>
      {brand.agentPhotoUrl && <SafeImg src={brand.agentPhotoUrl} style={{ width: 112, height: 112, borderRadius: 999, objectFit: "cover", objectPosition: "50% 20%" }} />}
      <div style={{ fontSize: type.caption }}>
        <div style={{ fontWeight: 800, fontSize: type.body }}>{brand.agentName}</div>
        <div>{brand.agentPhone || brand.brokerageName}</div>
      </div>
    </div>
  )
}

export const NewsletterDigestVideo: React.FC<NewsletterDigestVideoProps> = (props) => {
  const { durationInFrames } = useVideoConfig()
  const fonts = useTenantFonts(props.brand.fontFamily)
  const timeline = computeAssemblyTimeline({ durationInFrames, introFrames: INTRO, outroFrames: OUTRO })
  const BODY     = timeline.body.durationInFrames
  // The sections open on the narration's own call to read; without word timings the body splits 8:7.
  const readAt = stressedWordFrame(props.captionsCues, /^(open|read)$/i, { after: INTRO + 90 })
  const readSplit = readAt !== null && readAt < INTRO + BODY - 30 ? readAt - INTRO : null
  const MARKET   = cutOr(Math.round(BODY * 8 / 15), readSplit)
  const SECTIONS = BODY - MARKET
  return (
    <AbsoluteFill style={{ backgroundColor: props.brand.primaryColor, fontFamily: fonts.body, "--display": fonts.display } as React.CSSProperties}>
      <MapLines color={props.brand.accentColor} />
      {props.voiceoverUrl && <Audio src={props.voiceoverUrl} />}

      <Sequence from={0} durationInFrames={INTRO}>
        <IntroFrame {...props} />
      </Sequence>

      <Sequence from={INTRO} durationInFrames={MARKET}>
        {props.figures ? <FigureBeats {...props} windowFrames={MARKET} /> : <MarketBeat {...props} />}
      </Sequence>

      <Sequence from={INTRO + MARKET} durationInFrames={SECTIONS}>
        <SectionHighlights titles={props.sectionTitles.slice(0, 3)} brand={props.brand} windowFrames={SECTIONS} label={props.sectionsLabel} />
      </Sequence>

      <Sequence from={INTRO + BODY} durationInFrames={OUTRO}>
        <OutroCta {...props} />
      </Sequence>

      <AgentCard brand={props.brand} hiddenFromFrame={INTRO + BODY} />
      <AdPlacementChrome
        instant
        placement={(props as { placement?: string }).placement}
        brokerageName={props.brand.brokerageName}
        showEhoMark={props.brand.showEhoMark}
        accentColor={props.brand.accentColor}
        hiddenFromFrame={INTRO + BODY}
      />

      {/* NO CAPTION OVER THE OUTRO CTA/QR TILE (wave 61, mirrors JustListedReel.tsx) —
          clip before the outro at INTRO + BODY. */}
      <CaptionLayer
        cues={props.captionsCues}
        script={props.captionScript}
        accentColor={props.brand.accentColor}
        hiddenFromFrame={INTRO + BODY}
        cut
        scale={0.72}
        fontFamily={fonts.body}
      />
    </AbsoluteFill>
  )
}

const IntroFrame: React.FC<NewsletterDigestVideoProps> = ({ subject, brand, figures }) => {
  const { width, height } = useVideoConfig()
  const { safe, type } = cinemaFrame(width, height)
  // The first frame is the poster: it is complete, and leads with the measured figure when there is one.
  return (
    <AbsoluteFill style={{ paddingLeft: safe.left + 24, paddingRight: safe.right + 24, justifyContent: "center", color: "#fff" }}>
      {brand.logoUrl && <SafeImg src={brand.logoUrl} style={{ width: 200, height: "auto", marginBottom: 32 }} />}
      {figures?.medianPrice ? <div style={{ fontFamily: "var(--display)", fontSize: type.display * 2.2, fontWeight: 800, lineHeight: 1 }}>{shortValue(figures.medianPrice)}</div> : null}
      <div style={{ width: type.display * 1.2, height: 8, backgroundColor: brand.accentColor, margin: "24px 0" }} />
      <h1 style={{ fontFamily: "var(--display)", fontSize: type.display, margin: 0, fontWeight: 800, lineHeight: 1.08, textWrap: "balance" }}>{headline(subject)}</h1>
      <p style={{ fontSize: type.body, fontWeight: 600, marginTop: 16 }}>{brand.brokerageName}</p>
    </AbsoluteFill>
  )
}

const MarketBeat: React.FC<NewsletterDigestVideoProps> = ({ marketBeat, brand, beatLabel }) => {
  const frame = useCurrentFrame()
  const enter = interpolate(frame, [0, 20], [60, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
  const opacity = interpolate(frame, [0, 20], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
  return (
    <AbsoluteFill style={{ backgroundColor: brand.primaryColor, padding: 80, justifyContent: "center" }}>
      <MapLines color={brand.accentColor} />
      <div style={{
        backgroundColor: brand.primaryColor,
        padding: 64,
        borderRadius: 24,
        position: "relative",
        border: `3px solid ${brand.accentColor}`,
        translate: `0 ${enter}px`,
        opacity,
      }}>
        <p style={{ color: brand.accentColor, fontSize: 32, fontWeight: 700, marginBottom: 24, textTransform: "uppercase", letterSpacing: 2 }}>
          {beatLabel || "This week in your market"}
        </p>
        <h2 style={{ color: "white", fontSize: 72, margin: 0, fontWeight: 800, lineHeight: 1.15 }}>
          {marketBeat}
        </h2>
      </div>
    </AbsoluteFill>
  )
}

const SectionHighlights: React.FC<{ titles: string[]; brand: NewsletterDigestVideoProps["brand"]; windowFrames: number; label?: string | null }> = ({ titles, brand, windowFrames, label }) => {
  const frame = useCurrentFrame()
  // The SECTIONS window is divided across however many titles actually
  // arrived — the same idiom remotion/JustListedReel.tsx's PropertyImages
  // already uses (lib/video/assembly-timeline.ts evenShotSlots, §6, wave
  // 48's finding replicated here). This used to be a fixed 70 frames
  // (~2.3s/title), sized for exactly 3 titles (`sectionTitles.slice(0, 3)`
  // above): with fewer than 3, `idx` clamped at `titles.length - 1` while
  // `localFrame` kept climbing past `slideFrames`, so the interpolate's
  // `extrapolateRight: "clamp"` held opacity at its LAST breakpoint value —
  // 0 — for the remainder of the 210-frame window. A 1- or 2-title digest
  // (the common case) faded the last title out by frame 70 and then showed
  // BLANK for the rest of SectionHighlights while the voiceover kept
  // narrating over it. `windowFrames` is the COMPUTED sections window the
  // parent derived from the render's own durationInFrames (wave 78).
  const slots = evenShotSlots(windowFrames, Math.max(1, titles.length))
  const idxFound = slots.findIndex((s) => frame < s.from + s.durationInFrames)
  const idx = idxFound >= 0 ? idxFound : Math.max(0, slots.length - 1)
  const activeSlot = slots[idx] ?? { from: 0, durationInFrames: windowFrames }
  const slideFrames = activeSlot.durationInFrames
  const localFrame = frame - activeSlot.from
  // Proportional fades for a short slot (slideFadeRange, lane 85E): the literal
  // [0, 10, slideFrames − 10, slideFrames] threw inside interpolate for any
  // section slot under 21 frames and failed the whole render.
  const fade = slideFadeRange(slideFrames, 10)
  const opacity = fade ? interpolate(localFrame, fade, [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 1
  const t = titles[idx] ?? ""
  return (
    <AbsoluteFill style={{ padding: 80, justifyContent: "center" }}>
      <p style={{ color: brand.accentColor, fontSize: 36, fontWeight: 600, marginBottom: 16, opacity: 0.9 }}>
        {label || "Inside this week's digest"}
      </p>
      <h1 style={{ color: "white", fontSize: 104, fontWeight: 800, lineHeight: 1.05, margin: 0, opacity }}>
        {t}
      </h1>
    </AbsoluteFill>
  )
}

// TOMBSTONE (lane 78D, §1.1): the private `OutroCta` ("Open the email" /
// "for this week's full digest" + brokerage/EHO footer + QrOutroBadge) was
// MERGED onto remotion/components/EndCard.tsx — the ONE end card the four
// outros in this fleet now share. FRAMES.OUTRO_START..OUTRO_END is unchanged.
const OutroCta: React.FC<NewsletterDigestVideoProps> = ({ brand, qrCodeDataUrl, qrCaption, endHeadline, endSubline }) => (
  <EndCard
    brand={brand}
    headline={endHeadline || "Open the email"}
    subline={endSubline || "for this week's full digest"}
    align="start"
    logoHeight={64}
    qrCodeDataUrl={qrCodeDataUrl}
    qrCaption={qrCaption ?? "Scan to read"}
    fadeInFrames={15}
  />
)
