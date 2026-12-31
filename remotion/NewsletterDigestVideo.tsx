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
import { DemoLabel } from "./components/DemoLabel"
import { PhotoStage } from "./components/PhotoStage"
import { clipCaptionCuesBeforeFrame } from "../lib/video/caption-plan"
import { LogoPlate } from "./components/LogoPlate"
import { SafeProbe } from "./components/SafeProbe"
import { useTenantFonts } from "./components/tenant-font"
import React from "react"
import { Audio } from "@remotion/media"
import { AbsoluteFill, interpolate, Sequence, useCurrentFrame, useVideoConfig } from "remotion"
import { SafeImg } from "./components/SafeImg"
import { EndCard, OfferStatCard } from "./components/EndCard"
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
    source: string
    asOf: string
    figures: Array<{ key: string; label: string; value: string; raw: number; window: string }>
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
  /** A photo to stand, darkened, behind each figure, by figure key. Absent → the brand colour. */
  backdrops?:     Record<string, string> | null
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
const headline = (s: string) => s.replace(/^discover\s*:\s*/i, "")
/** The display size at which a figure fits the safe width on one line (never wrapped, never cropped). */
const fitFigure = (value: string, width: number, max: number) => Math.min(max, Math.floor(width / (Math.max(1, value.length) * 0.66)))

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

/** Days on a ruled scale: one tick a week, so the figure is read against a length of time. */
const DayRuler: React.FC<{ days: number; accent: string; size: number }> = ({ days, accent, size }) => {
  const frame = useCurrentFrame()
  const weeks = Math.max(1, Math.ceil(days / 7) + 1)
  const fill = interpolate(frame, [0, 15], [0, (days / (weeks * 7)) * 100], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
  return (
    <div style={{ width: "100%", marginTop: Math.round(size * 0.3) }}>
      <div style={{ position: "relative", height: size, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.22)" }}>
        <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${fill}%`, borderRadius: 999, backgroundColor: accent }} />
      </div>
      <div style={{ position: "relative", height: size * 1.8, fontSize: Math.round(size * 0.8) }}>
        {Array.from({ length: weeks }, (_, i) => (
          <span key={i} style={{ position: "absolute", left: `${((i + 1) / weeks) * 100}%`, translate: "-100% 0", paddingTop: size * 0.4, whiteSpace: "nowrap" }}>{`${i + 1} wk`}</span>
        ))}
      </div>
    </div>
  )
}

/** Two counts the source measured, as bars on one scale, each labelled with its own string. */
const CountBars: React.FC<{ rows: Array<{ label: string; value: string; raw: number }>; accent: string; size: number }> = ({ rows, accent, size }) => {
  const frame = useCurrentFrame()
  const top = Math.max(...rows.map((r) => r.raw), 1)
  const grow = interpolate(frame, [0, 15], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
  return (
    <div style={{ width: "100%", marginTop: size }}>
      {rows.map((r, i) => (
        <div key={r.label} style={{ marginTop: size * 0.6, fontSize: size }}>
          <div>{`${r.label}: ${r.value}`}</div>
          <div style={{ height: size * 0.7, width: `${(r.raw / top) * 100 * grow}%`, borderRadius: 999, backgroundColor: i === 0 ? accent : "rgba(255,255,255,0.55)" }} />
        </div>
      ))}
    </div>
  )
}

const Figure: React.FC<{ label: string; value: string; revealAt: number; source: string; backdrop?: string | null; children?: React.ReactNode }> = ({ label, value, revealAt, source, backdrop, children }) => {
  const frame = useCurrentFrame()
  // The figure is revealed (rise and fade): only the measured value is ever on screen.
  const rise = interpolate(frame, [revealAt, revealAt + 12], [40, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
  const { width, height } = useVideoConfig()
  const { safe, type } = cinemaFrame(width, height)
  return (
    <>
    {backdrop && <PhotoStage src={backdrop} progress={frame / 180} filter="brightness(0.34) saturate(0.9)" />}
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "flex-start", paddingLeft: safe.left + 24, paddingRight: safe.right + 24, paddingTop: height > width ? safe.top + Math.round(height * 0.095) : 0, paddingBottom: height > width ? safe.bottom + Math.round(height * 0.145) : 0, color: "#fff" }}>
      <div style={{ fontSize: Math.round(type.body * 0.82), fontWeight: 700, letterSpacing: 1, textTransform: "uppercase" }}>{label}</div>
      <div style={{ fontFamily: "var(--display)", fontSize: fitFigure(value, width - safe.left - safe.right - 48, type.display * (height > width ? 1.65 : 2.2)), whiteSpace: "nowrap", fontWeight: 800, lineHeight: 1.05, fontVariantNumeric: "tabular-nums", translate: `0 ${rise}px` }}>{value}</div>
      <div style={{ width: Math.min(width - safe.left - safe.right - 48, 1100) }}>{children}</div>
      <div style={{ fontSize: Math.max(type.caption, Math.ceil(height * 0.017)), opacity: 0.8, marginTop: Math.round(type.body * 0.3) }}>{source}</div>
    </AbsoluteFill>
    </>
  )
}

/** The measures a video shows, in the order it says them. */
const VIDEO_MEASURES = ["median_sale_price", "dom", "active", "sold_30d", "new_30d", "moi"]
const videoMeasures = (f: NonNullable<NewsletterDigestVideoProps["figures"]>) =>
  VIDEO_MEASURES.flatMap((k) => f.figures.filter((x) => x.key === k)).slice(0, 3)

/** The figure beats share the market window; each states one measure exactly as the email prints it, and draws it. */
const FigureBeats: React.FC<NewsletterDigestVideoProps & { windowFrames: number }> = ({ figures, brand, windowFrames, captionsCues, backdrops }) => {
  const f = figures!
  const { width, height } = useVideoConfig()
  const { type } = cinemaFrame(width, height)
  const beats = videoMeasures(f)
  const slots0 = evenShotSlots(windowFrames, Math.max(1, beats.length))
  // Each measure arrives on its stressed word (price, days, homes listed); untimed narration shares the window evenly.
  const spoken: Record<string, number | null> = {
    median_sale_price: stressedWordFrame(captionsCues, /^price$/i),
    dom: stressedWordFrame(captionsCues, /^days$/i, { numberLed: true }),
    active: stressedWordFrame(captionsCues, /^(homes|listings)$/i, { numberLed: true }),
  }
  const starts = beats.map((b, i) => (i === 0 ? 0 : (spoken[b.key] ?? -1) - INTRO))
  const timed = starts.every((from, i) => i === 0 || (from >= starts[i - 1] + 30 && from <= windowFrames - 30))
  const slots = timed ? starts.map((from, i) => ({ from, durationInFrames: (starts[i + 1] ?? windowFrames) - from })) : slots0
  const change = f.figures.find((x) => x.key === "price_12m")
  const fresh = f.figures.find((x) => x.key === "new_30d")
  return (
    <>
      {beats.map((b, i) => (
        <Sequence key={b.key} from={slots[i].from} durationInFrames={slots[i].durationInFrames}>
          <Figure label={`${f.area} · ${b.label}`} value={b.value} backdrop={backdrops?.[b.key]} revealAt={0} source={`Source: ${f.source} · ${b.window}`}>
            {/* A change is shown only when the source measured a prior period; otherwise there is no chip. */}
            {b.key === "median_sale_price" && change ? <div style={{ fontSize: type.body, marginTop: Math.round(type.body * 0.4), color: brand.accentColor, fontWeight: 700 }}>{`${change.value} vs a year earlier · ${change.window}`}</div> : null}
            {b.key === "dom" ? <DayRuler days={b.raw} accent={brand.accentColor} size={type.body} /> : null}
            {b.key === "active" && fresh ? <CountBars rows={[b, fresh]} accent={brand.accentColor} size={type.body} /> : null}
          </Figure>
        </Sequence>
      ))}
    </>
  )
}

/** Who to call, under the content on upright frames. */
const AgentCard: React.FC<{ brand: NewsletterDigestVideoProps["brand"]; hiddenFromFrame: number }> = ({ brand, hiddenFromFrame }) => {
  const frame = useCurrentFrame()
  const { width, height } = useVideoConfig()
  if (height <= width || frame < INTRO || frame >= hiddenFromFrame || !brand.agentName) return null
  const { safe, type } = cinemaFrame(width, height)
  return (
    <div style={{ position: "absolute", left: safe.left, right: safe.right, bottom: safe.bottom + Math.round(height * 0.07), display: "flex", alignItems: "center", gap: 20, color: "#fff", padding: "16px 24px", background: "rgba(8,14,28,0.82)", borderLeft: `10px solid ${brand.accentColor}` }}>
      {brand.agentPhotoUrl && <SafeImg src={brand.agentPhotoUrl} style={{ width: 112, height: 112, borderRadius: 999, objectFit: "cover", objectPosition: "50% 20%" }} />}
      <div style={{ fontSize: type.caption }}>
        <div style={{ fontWeight: 800, fontSize: type.body }}>{brand.agentName}</div>
        <div>{[brand.brokerageName, brand.agentPhone].filter(Boolean).join(" · ")}</div>
      </div>
    </div>
  )
}

export const NewsletterDigestVideo: React.FC<NewsletterDigestVideoProps> = (props) => {
  const { durationInFrames } = useVideoConfig()
  const frame = useCurrentFrame()
  const fonts = useTenantFonts(props.brand.fontFamily)
  const timeline = computeAssemblyTimeline({ durationInFrames, introFrames: INTRO, outroFrames: OUTRO })
  const BODY     = timeline.body.durationInFrames
  // The sections open on the narration's own call to read; without word timings the body splits 8:7.
  const readAt = stressedWordFrame(props.captionsCues, /^(open|read)$/i, { after: INTRO + 90 })
  const readSplit = readAt !== null && readAt < INTRO + BODY - 30 ? readAt - INTRO : null
  const MARKET   = cutOr(Math.round(BODY * 8 / 15), readSplit)
  const SECTIONS = BODY - MARKET
  // The offer beat takes the narration's close; the digest titles play first only when there is room for both.
  const OFFER = SECTIONS >= 75 + 45 ? 75 : SECTIONS
  return (
    <AbsoluteFill style={{ backgroundColor: props.brand.primaryColor, fontFamily: fonts.body, "--display": fonts.display } as React.CSSProperties}>
      <MapLines color={props.brand.accentColor} />
      {props.voiceoverUrl && <Audio src={props.voiceoverUrl} />}

      <Sequence from={0} durationInFrames={INTRO}>
        <IntroFrame {...props} />
      </Sequence>

      <Sequence from={INTRO} durationInFrames={MARKET}>
        {props.figures && videoMeasures(props.figures).length > 0 ? <FigureBeats {...props} windowFrames={MARKET} /> : <MarketBeat {...props} />}
      </Sequence>

      <Sequence from={INTRO + MARKET} durationInFrames={SECTIONS}>
        <Close {...props} sections={SECTIONS - OFFER} offer={OFFER} />
      </Sequence>

      <Sequence from={INTRO + BODY} durationInFrames={OUTRO}>
        <OutroCta {...props} />
      </Sequence>

      <AgentCard brand={props.brand} hiddenFromFrame={INTRO + BODY - OFFER} />
      <DemoLabel photoSource={(props as { photoSource?: string | null }).photoSource} brokerageName={props.brand.brokerageName} hiddenFromFrame={INTRO + BODY} />
      <SafeProbe on={(props as { measureSafeArea?: boolean }).measureSafeArea} />
      {/* A demo render carries the brokerage name in its one header line instead. */}
      {(props as { photoSource?: string | null }).photoSource !== "ai_generated_demo" && (
      <AdPlacementChrome
        instant
        placement={(props as { placement?: string }).placement}
        brokerageName={props.brand.brokerageName}
        showEhoMark={props.brand.showEhoMark}
        accentColor={props.brand.accentColor}
        hiddenFromFrame={INTRO + BODY - OFFER}
      />
      )}

      {/* NO CAPTION OVER THE OUTRO CTA/QR TILE (wave 61, mirrors JustListedReel.tsx) —
          clip before the outro at INTRO + BODY. */}
      <CaptionLayer
        cues={props.captionsCues ? clipCaptionCuesBeforeFrame(props.captionsCues, INTRO + BODY) : props.captionsCues}
        script={props.captionScript}
        accentColor={props.brand.accentColor}
        hiddenFromFrame={INTRO + BODY}
        bottomPercent={frame >= INTRO + BODY - OFFER ? 10 : undefined}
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
  const lead = figures?.figures.find((f) => f.key === "median_sale_price")
  // The first frame is the poster: it is complete, and leads with the measured figure when there is one.
  return (
    <AbsoluteFill style={{ paddingLeft: safe.left + 24, paddingRight: safe.right + 24, paddingTop: safe.top + Math.round(Math.min(width, height) * 0.15), paddingBottom: safe.bottom + Math.round(height * 0.08), justifyContent: "center", color: "#fff" }}>
      <LogoPlate src={brand.logoUrl} marginBottom={32} />
      {lead ? <div style={{ fontFamily: "var(--display)", fontSize: fitFigure(lead.value, width - safe.left - safe.right - 48, type.display * 1.7), whiteSpace: "nowrap", fontWeight: 800, lineHeight: 1 }}>{lead.value}</div> : null}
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

/** The body's close: the digest titles when there is room, then the offer beat. */
const Close: React.FC<NewsletterDigestVideoProps & { sections: number; offer: number }> = (props) => {
  const frame = useCurrentFrame()
  if (frame < props.sections) return <SectionHighlights titles={props.sectionTitles.slice(0, 3)} brand={props.brand} windowFrames={props.sections} label={props.sectionsLabel} figures={props.figures} backdrop={props.backdrops?.median_sale_price} />
  return (
    <Sequence from={props.sections} durationInFrames={props.offer} layout="none">
      <OfferStatCard photo={props.backdrops?.dom} action="Get your home's value" qrCodeDataUrl={props.qrCodeDataUrl} qrCaption={props.qrCaption} primaryColor={props.brand.primaryColor} accentColor={props.brand.accentColor} frames={props.offer} />
    </Sequence>
  )
}

const SectionHighlights: React.FC<{ titles: string[]; brand: NewsletterDigestVideoProps["brand"]; windowFrames: number; label?: string | null; figures?: NewsletterDigestVideoProps["figures"]; backdrop?: string | null }> = ({ titles, brand, windowFrames, label, figures, backdrop }) => {
  const frame = useCurrentFrame()
  const { width, height } = useVideoConfig()
  const { safe } = cinemaFrame(width, height)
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
  const recap = (figures?.figures ?? []).filter((f) => ["median_sale_price", "dom", "active"].includes(f.key))
  return (
    <>
    {backdrop && <PhotoStage src={backdrop} progress={frame / Math.max(1, windowFrames)} filter="brightness(0.3) saturate(0.9)" />}
    <AbsoluteFill style={{ paddingLeft: 80, paddingRight: 80, paddingTop: safe.top + Math.round(height * 0.08), paddingBottom: safe.bottom + Math.round(height * 0.08), justifyContent: "center", color: "#fff" }}>
      <p style={{ color: brand.accentColor, fontSize: 36, fontWeight: 600, margin: "0 0 20px" }}>
        {label || "Inside this week's digest"}
      </p>
      {titles.map((t, i) => (
        <div key={t} style={{ fontSize: i === idx ? 76 : 52, fontWeight: 800, lineHeight: 1.25, opacity: i === idx ? 0.4 + 0.6 * opacity : 0.45, borderLeft: `8px solid ${i === idx ? brand.accentColor : "transparent"}`, paddingLeft: 24 }}>{t}</div>
      ))}
      {recap.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 40, marginTop: 36 }}>
          {recap.map((f) => (
            <div key={f.key}>
              <div style={{ fontSize: 48, fontWeight: 800 }}>{f.value}</div>
              <div style={{ fontSize: 26, opacity: 0.8 }}>{f.label}</div>
            </div>
          ))}
        </div>
      )}
    </AbsoluteFill>
    </>
  )
}

// TOMBSTONE (lane 78D, §1.1): the private `OutroCta` ("Open the email" /
// "for this week's full digest" + brokerage/EHO footer + QrOutroBadge) was
// MERGED onto remotion/components/EndCard.tsx — the ONE end card the four
// outros in this fleet now share. FRAMES.OUTRO_START..OUTRO_END is unchanged.
const OutroCta: React.FC<NewsletterDigestVideoProps & { photoSource?: string | null }> = ({ brand, qrCodeDataUrl, qrCaption, endHeadline, endSubline, photoSource }) => (
  <EndCard
    brand={brand}
    headline={endHeadline || "Get your home's value"}
    subline={endSubline || brand.agentName}
    detail={brand.agentPhone}
    align="start"
    logoHeight={64}
    qrCodeDataUrl={qrCodeDataUrl}
    qrCaption={qrCaption ?? "Scan for your value"}
    photoSource={photoSource}
    fadeInFrames={0}
  />
)
