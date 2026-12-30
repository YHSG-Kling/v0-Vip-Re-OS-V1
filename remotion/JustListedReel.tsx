/**
 * remotion/JustListedReel.tsx
 *
 * Branded property reel composition for the Just Listed / Just Sold /
 * Price Update auto-promo flow (Wave 14). 25 seconds @ 30 fps:
 *
 *   0–2s   CoverFrame      — brokerage logo + "Just Listed" hook + address
 *   2–18s  PropertyImages  — image grid panning ken-burns through up to
 *                            8 property photos (sort_order asc); the 16s
 *                            window is split evenly across however many
 *                            photos arrived (2s each at the full 8), with
 *                            a 0.3s crossfade
 *   18–22s FactCards       — price / beds / baths / sqft in brand colors
 *   22–25s CTAFrame        — agent name + phone + "DM me to tour"
 *
 * Voiceover audio (ElevenLabs cloned voice) plays under the entire reel
 * via the <Audio> primitive — the agent's cloned voice narrates the
 * facts while the visuals show the property.
 *
 * Branding pulls from props.brand (brokerage primary + accent colors,
 * logo URL, EHO mark when set on the brokerage). The composition is
 * pure-data — no DB access; the render endpoint resolves data and
 * passes it in via inputProps.
 */
import { DemoLabel } from "./components/DemoLabel"
import { PhotoStage } from "./components/PhotoStage"
import { safeInsets } from "../lib/video/body-visual-model"
import { LogoPlate } from "./components/LogoPlate"
import { SafeProbe } from "./components/SafeProbe"
import { useTenantFonts } from "./components/tenant-font"
import React from "react"
import { Audio } from "@remotion/media"
import { AbsoluteFill, interpolate, Sequence, useCurrentFrame, useVideoConfig } from "remotion"
import { SafeImg } from "./components/SafeImg"
import { QrOutroBadge } from "./components/QrOutroBadge"
import { CaptionLayer } from "./components/CaptionLayer"
import { EqualHousingMark } from "./components/EqualHousingMark"
import { AdPlacementChrome } from "./components/AdPlacementChrome"
import { computeAssemblyTimeline, slideFadeRange } from "../lib/video/assembly-timeline"
import { brollMountWindows, fitBodyVisualPlan, photoSpansAround, type BodyVisualPlan } from "../lib/video/body-visual-model"
import { PlannedBrollLayer, type BrollClip } from "./_BrollLayer"
import { bodyTailFrames, compositionBookends } from "../lib/video/duration-model"
import { mlsNeutralTitle } from "../lib/video/render-cut"
import { shotCutFrames, cutOr, stressedWordFrame, clipCaptionCuesBeforeFrame, clipCaptionCuesFromFrame, type CaptionCue } from "../lib/video/caption-plan"
import { cinemaDisclosureStyle, cinemaFrame, slideDisclosureText } from "../lib/video/cinema-finish"

export interface JustListedReelProps {
  /** Hook label — "Just Listed" / "Just Sold" / "Price Update". */
  hook: string
  /** Property address line. */
  address: string
  /** "City, ST". */
  cityState: string
  /** USD-formatted price string, e.g. "$625,000". */
  price: string
  bedrooms: string
  bathrooms: string
  sqft: string
  /** Property images in display order. 1-8 images supported. */
  imageUrls: string[]
  /** "ai_generated_demo" on a demo render only: every frame then says so. Real listings never carry AI images. */
  photoSource?: string | null
  /** Brokerage + agent branding. */
  brand: {
    primaryColor: string
    accentColor:  string
    logoUrl?:     string
    agentName?:   string
    agentPhone?:  string
    showEhoMark?: boolean
    /** Wave 91: the brokerage attribution printed on the end card (every producer stages it). */
    brokerageName?: string
    licenseLine?:   string
    fontFamily?:    string | null
    /** The agent's headshot on the end card. */
    agentPhotoUrl?: string
  }
  /** Where each photo is looked at, 0-1 per axis, keyed by URL. Absent → centre. */
  photoFocus?: Record<string, { x: number; y: number }> | null
  /** What each photo shows, keyed by URL: the tour cuts to the narration naming it. */
  photoLabels?: Record<string, string> | null
  /** Voiceover MP3 URL (our Supabase storage). Optional — composition
   *  works silent if the TTS step failed. */
  voiceoverUrl?: string
  /** Tracked outro QR PNG data URL (lib/video/video-qr.ts). Optional +
   *  default-off — when absent the outro renders exactly as before. */
  qrCodeDataUrl?: string | null
  /** Caption under the outro QR, e.g. "Scan to tour". */
  qrCaption?: string
  /** SOUND-OFF CAPTIONS (additive + default-off). Precomputed word-accurate cues
   *  built upstream from REAL ElevenLabs alignment — preferred. */
  captionsCues?: CaptionCue[] | null
  /** SOUND-OFF CAPTIONS fallback — the raw VO script text; the CaptionLayer
   *  estimates timing in-composition when no cues are supplied. Absent → no captions. */
  captionScript?: string | null
  /** Wave 81C — THE MLS CUT (lib/video/render-cut.ts). True → the cover prints
   *  the address instead of the hook and no logo, the outro prints the address
   *  and the fair-housing mark instead of "DM me to tour" + name + phone, and
   *  the QR badge renders nothing. The staged props are already stripped by
   *  mlsCutProps; this flag is the composition's own guard so a branded prop
   *  that somehow rode along still cannot paint. */
  mlsClean?: boolean
  /** WAVE 92 (lane 92E) — cutaway footage for the narration gaps a photo-scarce listing leaves
   *  (brollBenefit, lib/video/body-visual-model.ts); it plays inside the image tour, only where
   *  the staged plan cut it — never over the fact cards or the end card. */
  brollClips?: BrollClip[]
  /** "own" = the listing's own footage; anything else is stock — never on the MLS cut. */
  brollSource?: "own" | "stock" | null
  bodyVisualPlan?: BodyVisualPlan | null
}

// THE BODY IS COMPUTED, NOT TYPED (wave 78, lib/video/duration-model.ts). A
// FRAMES table (COVER_END 60 … CTA_END 750, "25 seconds") stood here. The
// bookends are read from the ONE registry; the facts tile is a fixed design
// beat INSIDE the body; the image tour is whatever the render's
// durationInFrames leaves (calculateMetadata sizes it to the fitted narration).
const BOOKENDS = compositionBookends("JustListedReel")
const COVER = BOOKENDS.introFrames
// The facts tile's length is REGISTERED (lane 93A): duration-model bodyTail /
// bodyTailFrames — the same number the visual plan carves out, so no planned
// b-roll beat lands on the fact cards.
const CTA   = BOOKENDS.outroFrames
const PHOTO_GRADE = "url(#w160-warm) saturate(1.08)"

export const JustListedReel: React.FC<JustListedReelProps> = (props) => {
  const { durationInFrames } = useVideoConfig()
  const fonts = useTenantFonts(props.brand.fontFamily)
  const timeline = computeAssemblyTimeline({ durationInFrames, introFrames: COVER, outroFrames: CTA })
  const BODY = timeline.body.durationInFrames
  // The price reveal lands on the word the narration stresses; without word timings the registered tail stands.
  const priceAt = stressedWordFrame(props.captionsCues, /^(offered|priced)$/i, { after: COVER + 60 })
  const priceTail = priceAt !== null && priceAt < COVER + BODY - 45 ? COVER + BODY - priceAt : null
  const FACTS_FRAMES = cutOr(bodyTailFrames("JustListedReel", BODY), priceTail)
  const IMAGES = BODY - FACTS_FRAMES
  // WAVE 92 (lane 92E): footage only in the plan's narration gaps inside the image tour; the
  // photos tile the frames the footage leaves (photoSpansAround — no photo repeats).
  const all = props.imageUrls.slice(0, 12)
  // The cover is the first photo; the tour never shows it again. A large set also keeps its last photo back to stand
  // behind the price, so no photo is seen twice.
  const images = all.length > 1 ? all.slice(1) : all
  // Every photo of the set is toured, in order; the price card stands on the brand colour, so none is seen twice.
  const tour = images
  const footage = props.mlsClean && props.brollSource !== "own" ? [] : (props.brollClips ?? [])
  const brollWins = footage.length > 0 ? brollMountWindows(fitBodyVisualPlan(props.bodyVisualPlan, "JustListedReel", durationInFrames), { within: { from: COVER, durationInFrames: IMAGES } }) : []
  const even = photoSpansAround(IMAGES, brollWins.map((w) => ({ from: w.from - COVER, durationInFrames: w.durationInFrames })), tour.length)
  // Shots change on the stressed words (bedrooms, square feet, pool) when the narration is timed and no footage is planned.
  const cuts = [/^bedrooms?$/i, /^square$/i, /^pool$/i]
    .map((k) => stressedWordFrame(props.captionsCues, k, { after: COVER }))
    .filter((f): f is number => f !== null)
    .map((f) => f - COVER)
    .filter((f, i, all) => f >= 30 && f <= IMAGES - 30 && (i === 0 || f - all[i - 1] >= 30))
    .slice(0, Math.max(0, tour.length - 1))
  // Every photo of the set is shown: the longest stretch between stressed words is halved until there is a shot each.
  const marks = [0, ...cuts, IMAGES]
  while (marks.length - 1 < tour.length) {
    let at = 0
    for (let i = 1; i < marks.length - 1; i++) if (marks[i + 1] - marks[i] > marks[at + 1] - marks[at]) at = i
    if (marks[at + 1] - marks[at] < 60) break
    marks.splice(at + 1, 0, Math.round((marks[at] + marks[at + 1]) / 2))
  }
  // When the narration names every shot after the first, each shot cuts on the words that name it.
  const named = shotCutFrames(props.captionsCues, tour.slice(1).map((u) => props.photoLabels?.[u] ?? ""))?.map((f) => f - COVER)
  const onWords = named && brollWins.length === 0 && named.every((f, i) => f >= (i ? named[i - 1] : 0) + 15 && f <= IMAGES - 15) ? [0, ...named, IMAGES] : null
  const spans = onWords
    ? onWords.slice(0, -1).map((from, i) => ({ from, durationInFrames: onWords[i + 1] - from, photoIndex: i }))
    : cuts.length > 0 && brollWins.length === 0
    ? marks.slice(0, -1).map((from, i) => ({ from, durationInFrames: marks[i + 1] - from, photoIndex: i }))
    : even
  return (
    <AbsoluteFill style={{ backgroundColor: "#111", fontFamily: fonts.body, "--display": fonts.display } as React.CSSProperties}>
      {/* Warm grade: a gamma lift on red, a small cut on blue. */}
      <svg width="0" height="0" style={{ position: "absolute" }}>
        <filter id="w160-warm" colorInterpolationFilters="sRGB">
          <feComponentTransfer>
            <feFuncR type="gamma" exponent="0.94" />
            <feFuncG type="gamma" exponent="0.98" />
            <feFuncB type="gamma" exponent="1.05" />
          </feComponentTransfer>
        </filter>
      </svg>
      {props.voiceoverUrl && <Audio src={props.voiceoverUrl} />}

      <Sequence from={0} durationInFrames={COVER}>
        <CoverFrame {...props} />
      </Sequence>

      <Sequence from={COVER} durationInFrames={IMAGES}>
        <PropertyImages images={tour} spans={spans} focus={props.photoFocus} />
        <PlannedBrollLayer clips={footage} windows={brollWins} offset={COVER}
          overlayColor={`${props.brand.primaryColor}59`} clipCaptions={false} filmGrain />
      </Sequence>

      <Sequence from={COVER + IMAGES} durationInFrames={FACTS_FRAMES}>
        <FactCards {...props} />
      </Sequence>

      <Sequence from={COVER + BODY} durationInFrames={CTA}>
        <CTAFrame {...props} />
      </Sequence>

      <DemoLabel photoSource={props.photoSource} brokerageName={props.brand.brokerageName} />
      <SafeProbe on={(props as { measureSafeArea?: boolean }).measureSafeArea} />
      {/* A demo render carries the brokerage name in its one header line instead. */}
      {props.photoSource !== "ai_generated_demo" && (
      <AdPlacementChrome
        instant
        placement={(props as { placement?: string }).placement}
        brokerageName={props.mlsClean ? "" : (props.brand.brokerageName ?? "")}
        showEhoMark={props.brand.showEhoMark}
        accentColor={props.brand.accentColor}
        hiddenFromFrame={props.mlsClean ? 0 : COVER + BODY}
      />
      )}
      {/* A placed (ad-framed) cut carries the line in the chrome and on the end card instead of the corner badge. */}
      {props.brand.showEhoMark && !(props as { placement?: string }).placement && <EqualHousingMark variant="badge" />}

      {/* NO CAPTION OVER BRANDING (wave 57) — clip before the CTA/QR tile; spoken lines only over the photo tour. */}
      <CaptionLayer
        // Every spoken line after the cover is captioned at its own word timings, up to the end card.
        cues={props.captionsCues ? clipCaptionCuesBeforeFrame(clipCaptionCuesFromFrame(props.captionsCues, COVER), COVER + BODY) : props.captionsCues}
        script={props.captionScript}
        accentColor={props.brand.accentColor}
        hiddenFromFrame={COVER + BODY}
        cut
        scale={0.72}
        fontFamily={fonts.body}
      />
    </AbsoluteFill>
  )
}

// ─── Frames ─────────────────────────────────────────────────────────────────

const CoverFrame: React.FC<JustListedReelProps> = ({ hook, address, cityState, price, brand, imageUrls, photoFocus, mlsClean }) => {
  const frame = useCurrentFrame()
  const { width, height } = useVideoConfig()
  const { safe, type } = cinemaFrame(width, height)
  const cover = imageUrls[0]
  // The first frame is complete (it is the poster): only the photo moves.
  return (
    <AbsoluteFill style={{ backgroundColor: brand.primaryColor }}>
      {cover && <PhotoStage src={cover} focus={photoFocus?.[cover]} progress={frame / COVER} filter={PHOTO_GRADE} />}
      <AbsoluteFill style={{ background: "linear-gradient(to top, rgba(8,12,20,0.88) 8%, rgba(8,12,20,0.55) 34%, transparent 60%)" }} />
      <div style={{ position: "absolute", left: safe.left + 16, right: safe.right + 16, bottom: safe.bottom, color: "#fff" }}>
        {/* The MLS cut stays unbranded; every other cover carries the logo. */}
        {!mlsClean && <LogoPlate src={brand.logoUrl} />}
        <div style={{ width: type.display * 1.2, height: 8, backgroundColor: brand.accentColor, marginBottom: 24 }} />
        {!mlsClean && <div style={{ fontSize: type.body, fontWeight: 700, letterSpacing: 6, textTransform: "uppercase" }}>{hook}</div>}
        <h1 style={{ fontFamily: "var(--display)", fontSize: type.display, margin: "8px 0 0", fontWeight: 800, lineHeight: 1.04, textWrap: "balance" }}>
          {mlsClean ? mlsNeutralTitle(address) : address}
        </h1>
        <p style={{ fontSize: type.body, margin: "14px 0 0" }}>{[cityState, price].filter(Boolean).join("  ·  ")}</p>
      </div>
    </AbsoluteFill>
  )
}

const PropertyImages: React.FC<{ images: string[]; spans: Array<{ from: number; durationInFrames: number; photoIndex: number }>; focus?: JustListedReelProps["photoFocus"] }> = ({ images, spans, focus }) => {
  const frame = useCurrentFrame()
  // The window is divided across however many images actually arrived — the
  // same idiom as JustListedReelSquare/Horizontal's `perPhoto`, now the ONE
  // shared implementation (lib/video/assembly-timeline.ts evenShotSlots, §6)
  // rather than a fifth inline copy of "window / count". This used to be a
  // fixed 60 frames (2s), sized for the full 8 images: with fewer, the last
  // slide's crossfade-out clamped opacity to 0 and the remaining seconds of the
  // 16s window rendered EMPTY (gradient over the #111 background) while the
  // voiceover kept narrating. `windowFrames` is the COMPUTED image window the
  // parent derived from the render's own durationInFrames (wave 78).
  //
  // WAVE 92 (lane 92E): the slots are the parent's photoSpansAround — the same even tiler with
  // no footage, and the frames the plan's b-roll leaves when there is footage.
  const idxFound = spans.findIndex((s) => frame < s.from + s.durationInFrames)
  const idx = idxFound >= 0 ? idxFound : Math.max(0, spans.length - 1)
  const activeSlot = spans[idx] ?? { from: 0, durationInFrames: 1, photoIndex: 0 }
  const slideFrames = activeSlot.durationInFrames
  const localFrame = frame - activeSlot.from
  // The next photo wipes in over the one before it, so no frame is dim or empty.
  const fade = slideFadeRange(slideFrames, 8)
  const wipe = fade && idx > 0 ? interpolate(localFrame, [0, fade[1] - fade[0]], [100, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 0
  const before = idx > 0 ? images[spans[idx - 1].photoIndex] : undefined
  const url = spans.length > 0 ? images[activeSlot.photoIndex] : undefined
  // HONEST EMPTY (found in the wave-48 assembly audit). Zero images used to
  // fall through this `!url` guard into a bare-null render — no message, no
  // card, just the root #111 background showing through for the whole 16s
  // window while the voiceover kept narrating over nothing. Every sibling
  // that shares this "divide the window by however many photos arrived"
  // idiom (JustListedReelSquare/Horizontal, JustSoldReelSquare) already
  // shows this exact card on the zero-image path; this was the one that did
  // not. §6 — one message, not a fourth wording of it.
  if (!url) {
    return (
      <AbsoluteFill style={{
        display: "flex", alignItems: "center", justifyContent: "center",
        color: "#fff", fontSize: 36, opacity: 0.55,
      }}>
        Photos coming soon
      </AbsoluteFill>
    )
  }
  return (
    <AbsoluteFill>
      {before && wipe > 0 && <PhotoStage src={before} focus={focus?.[before]} progress={1} direction={(idx - 1) % 2 ? -1 : 1} filter={PHOTO_GRADE} />}
      <PhotoStage src={url} focus={focus?.[url]} progress={localFrame / Math.max(1, slideFrames)} direction={idx % 2 ? -1 : 1} filter={PHOTO_GRADE} wipe={wipe} />
      {/* A soft shade behind the captions only. */}
      <AbsoluteFill style={{ background: "linear-gradient(to bottom, transparent 46%, rgba(0,0,0,0.34) 60%, transparent 74%)" }} />
    </AbsoluteFill>
  )
}

const FactCards: React.FC<JustListedReelProps> = ({ price, bedrooms, bathrooms, sqft, brand }) => {
  const frame = useCurrentFrame()
  const { width, height } = useVideoConfig()
  const { type } = cinemaFrame(width, height)
  const rise = (at: number) => interpolate(frame, [at, at + 12], [28, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
  const show = (at: number) => interpolate(frame, [at, at + 12], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
  const cards = [
    { label: "Beds",  value: bedrooms },
    { label: "Baths", value: bathrooms },
    { label: "Sq ft", value: sqft },
  ].filter((c) => c.value)
  return (
    <AbsoluteFill style={{ backgroundColor: brand.primaryColor, color: "#fff", justifyContent: "center", alignItems: "center" }}>
      <div style={{ position: "relative", textAlign: "center", marginBottom: height > width ? Math.round(height * 0.16) : 0 }}>
        {price && <div style={{ fontFamily: "var(--display)", fontSize: type.display * 1.5, fontWeight: 800, translate: `0 ${rise(0)}px` }}>{price}</div>}
        <div style={{ width: type.display * 1.2, height: 8, backgroundColor: brand.accentColor, margin: `${type.body}px auto` }} />
        <div style={{ display: "flex", justifyContent: "center", gap: type.body * 1.8 }}>
          {cards.map((c, i) => (
            <div key={c.label} style={{ opacity: show(6 + i * 4), translate: `0 ${rise(6 + i * 4)}px` }}>
              <div style={{ fontSize: type.display, fontWeight: 800 }}>{c.value}</div>
              <div style={{ fontSize: type.caption, letterSpacing: 4, textTransform: "uppercase", opacity: 0.8 }}>{c.label}</div>
            </div>
          ))}
        </div>
        {brand.brokerageName && <div style={{ fontSize: type.caption, marginTop: type.body * 1.2, opacity: 0.75 }}>Listing details: {brand.brokerageName}</div>}
      </div>
    </AbsoluteFill>
  )
}

const CTAFrame: React.FC<JustListedReelProps> = (props) => {
  const { brand, address, cityState, mlsClean, qrCodeDataUrl, qrCaption } = props
  const framed = !!(props as { placement?: string }).placement && !!brand.showEhoMark
  const frame = useCurrentFrame()
  const { width, height } = useVideoConfig()
  const { type } = cinemaFrame(width, height)
  const wide = width > height
  // The persistent EqualHousingMark badge already carries the mark — the line adds the attribution.
  const attribution = slideDisclosureText({ brokerageName: brand.brokerageName, showEhoMark: framed, licenseLine: brand.licenseLine })
  // The end card is complete on its first frame and stays to the last.
  const opacity = 1
  // THE MLS CUT'S END CARD is neutral: the address (descriptive of the
  // property — IRMLS §1.19 f) and the fair-housing mark. No CTA, no name, no
  // phone, no logo — the unbranded end card the MLS field allows.
  if (mlsClean) {
    return (
      <AbsoluteFill style={{ backgroundColor: brand.primaryColor, padding: 80, justifyContent: "center", opacity }}>
        <h1 style={{ color: "white", fontSize: 72, margin: 0, fontWeight: 800 }}>{mlsNeutralTitle(address, cityState)}</h1>
        {brand.showEhoMark !== false && (
          <p style={{ color: "white", fontSize: 28, opacity: 0.7, marginTop: 32, letterSpacing: 1 }}>Equal Housing Opportunity</p>
        )}
      </AbsoluteFill>
    )
  }
  const face = Math.round(Math.min(width, height) * (wide ? 0.22 : 0.2))
  return (
    <AbsoluteFill style={{ backgroundColor: "#0B101C", color: "#fff", justifyContent: "center", alignItems: "center", opacity, paddingTop: safeInsets(width, height).top + Math.round(Math.min(width, height) * 0.15), paddingBottom: safeInsets(width, height).bottom + type.body * 2 }}>
      {/* Upright frames: the headshot and the code share the first row, the words the second. */}
      <div style={{ display: "flex", flexDirection: "row", flexWrap: wide ? "nowrap" : "wrap", justifyContent: "center", alignItems: "center", gap: type.body, textAlign: wide ? "left" : "center" }}>
        {brand.agentPhotoUrl && (
          <SafeImg src={brand.agentPhotoUrl} style={{ width: face, height: face, borderRadius: 999, objectFit: "cover", objectPosition: "50% 20%", border: `6px solid ${brand.accentColor}` }} />
        )}
        <div style={wide ? undefined : { order: 3, flexBasis: "100%" }}>
          <LogoPlate src={brand.logoUrl} center={!wide} />
          <h1 style={{ fontFamily: "var(--display)", fontSize: type.title, margin: 0, fontWeight: 800 }}>DM me to tour.</h1>
          {brand.agentName && <p style={{ color: brand.accentColor, fontSize: type.body * 1.2, margin: "16px 0 0", fontWeight: 700 }}>{brand.agentName}</p>}
          {brand.agentPhone && brand.brokerageName && <p style={{ fontSize: type.body, margin: "6px 0 0", fontWeight: 700 }}>{brand.brokerageName}</p>}
          {brand.agentPhone && <p style={{ fontSize: type.body, margin: "6px 0 0" }}>{brand.agentPhone}</p>}
        </div>
        <QrOutroBadge
          qrCodeDataUrl={qrCodeDataUrl}
          caption={qrCaption ?? "Scan to tour"}
          primaryColor={brand.primaryColor}
          accentColor={brand.accentColor}
          mlsClean={mlsClean}
          inline
        />
      </div>
      {/* Wave 91 — the brokerage's name on the listing ad's end card (lane 91E — the producers staged brand.brokerageName and nothing read it; lib/video/cinema-finish.ts slideDisclosureText), on the safe bottom inset at the caption step. */}
      {attribution && (
        <div style={{ position: "absolute", ...cinemaDisclosureStyle(width, height), color: "#fff" }}>{attribution}</div>
      )}
    </AbsoluteFill>
  )
}

// EhoBadge MERGED onto the survivor remotion/components/EqualHousingMark.tsx:58
// (variant="badge" reproduces this exact positioning/style). Tombstone — do not
// reintroduce a third local copy of the Equal Housing Opportunity mark (§6).
