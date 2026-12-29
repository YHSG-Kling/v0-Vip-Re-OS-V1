/**
 * remotion/ProductPromoReel.tsx
 *
 * THE PLATFORM'S OWN PROMO — the reel IS the product demo: its visuals echo the
 * OS itself. A command-center grid backdrop, a MANAGER-HANDOFF animation (a pulse
 * traveling between named AI-manager nodes — the bus, visualized), staggered word
 * reveals, and a capability ticker. Fully brand-driven: the app NAME, tagline,
 * colors and CTA domain all come from platform settings via props (the name is
 * still being decided — nothing hardcoded). Text-motion only: no photos, no D-ID
 * cost. 15s @30fps; vertical or square via composition size.
 *
 * Scene math @30fps: hook 0–90 · beats 90–330 (80f each, each with a handoff
 * pulse) · CTA 330–450.
 */
import React from "react"
import { AbsoluteFill, Sequence, cancelRender, continueRender, delayRender, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion"
import { SafeImg } from "./components/SafeImg"
import { QrOutroBadge } from "./components/QrOutroBadge"
import { qrOutroBadgeWidth } from "../lib/video/cinema-finish"
import { CaptionLayer } from "./components/CaptionLayer"
import { DEFAULT_PRODUCT_BRAND } from "../lib/platform/product-brand" // the platform's OWN reel (the one composition allowed it)
import { computeAssemblyTimeline } from "../lib/video/assembly-timeline"
import { compositionBookends } from "../lib/video/duration-model"
import { fitBodyVisualPlan, sceneWindowsFromPlan, type BodyVisualPlan } from "../lib/video/body-visual-model"
import type { CaptionCue } from "../lib/video/caption-plan"

// REPLACES the tombstone that used to sit where `base.fontFamily` is built
// below (lane 73D, wave 73). The tombstone made the declaration truthful
// (system-ui, matching every other composition) after the prior "Inter" name
// was a lie — nothing in the bundle loaded it. This is the real fix the
// tombstone pointed at: `@remotion/google-fonts` (installed at 4.0.521,
// pinned to the same 4.0.x line as `remotion` itself — `npm view
// @remotion/google-fonts version` / `npm view remotion version` both resolve
// 4.0.521 exactly) + `loadFont()` (see .claude/skills/remotion-best-practices
// → remotion-markup/google-fonts.md) blocks rendering until Inter is ready,
// so `fontFamily` below is the REAL Google Font, not a name the renderer
// silently falls through past.
//
// WAVE 143 (lane 143F) — THE FONT LOAD IS LAZY NOW. The real render probe (scripts/remotion-real-render-probe.ts) found the
// recurring failure behind "we keep running into Remotion errors": this call used to run at MODULE scope, and remotion/Root.tsx
// imports this file, so the Inter fetch from fonts.gstatic.com ran in the bundle of EVERY composition — one unreachable font
// host (a locked-down egress, a proxy, a CDN blip) failed `NetworkError: A network error occurred.` on all ~38 compositions,
// including the ones that never use Inter (a lead-magnet card, a postcard, a CMA reel). It is now requested the first time THIS
// composition renders, so only the product promo depends on the font host (render-failure-census bucket `font_load`).
//
// WAVE 153 (lane 153Q) — THE FONT IS BUNDLED NOW, NOT FETCHED. Lane 153J's real-render run: 33 of 34 compositions rendered; the
// one failure was THIS reel, `NetworkError` from @remotion/google-fonts reaching fonts.gstatic.com through a TLS-intercepting
// proxy — and lib/remotion/render-failure-census.ts's own fix line says page-time fetches "must be LOCAL". Inter (SIL OFL 1.1,
// public/fonts/inter/OFL.txt) ships as ONE variable-weight latin WOFF2 (400–800, the Google Fonts v20 latin subset, 48,256 bytes)
// at public/fonts/inter/, loaded through Remotion's documented local-font pattern (FontFace + staticFile + delayRender). This is
// NOT a fallback that masks a missing font: the SAME Inter renders, and a font that fails to load CANCELS the render with its
// error (cancelRender) instead of silently drawing system-ui. Still lazy (requested the first time this composition renders),
// so no other composition depends on it. The render host must ship public/fonts/** with the bundle (Outside-lane, R1 globs).
const INTER_FONT_FILE = "fonts/inter/inter-latin-wght-normal.woff2"
let interFamily: string | null = null
function loadedInter(): string {
  if (interFamily === null) {
    const handle = delayRender(`Loading the bundled Inter font (public/${INTER_FONT_FILE})`)
    const face = new FontFace("Inter", `url('${staticFile(INTER_FONT_FILE)}') format('woff2')`, { weight: "400 800", style: "normal" })
    face.load()
      .then((loaded) => { document.fonts.add(loaded); continueRender(handle) })
      .catch((err: unknown) => cancelRender(err instanceof Error ? err : new Error(`Inter font failed to load: ${String(err)}`)))
    interFamily = "Inter"
  }
  return interFamily
}

export interface ProductPromoReelProps {
  hook: string
  proofs: string[]
  cta: string
  /** Optional platform screenshots — a dimmed Ken Burns slideshow behind the
   *  scenes (one image per scene, cycling). Text-only grid remains the fallback. */
  imageUrls?: string[]
  brand?: { primaryColor?: string; accentColor?: string; name?: string; tagline?: string }
  ctaDomain?: string
  /** WAVE 155 (lane 155E) — the ONE optional QR slot: a PLATFORM-owned tracked code (lib/marketing/tracked-qr.ts
   *  mintTrackedQr with owner "platform") drawn in the CTA scene's badge slot. Null / absent → no badge (default). */
  qrCodeDataUrl?: string | null
  qrCaption?: string | null
  /** SOUND-OFF CAPTIONS (additive + default-off, wave 61 caption-consolidation
   *  audit). Precomputed word-accurate cues built upstream from REAL alignment —
   *  preferred. See CaptionLayer. */
  captionsCues?: CaptionCue[] | null
  /** SOUND-OFF CAPTIONS fallback — the raw VO script text (composeProductVideoSpec's
   *  own `script` — hook + beats + CTA, the SAME text this composition already
   *  renders on screen, §6); CaptionLayer estimates timing in-composition when no
   *  cues are supplied. Absent → no captions. */
  captionScript?: string | null
  /**
   * THE BODY VISUAL (wave 79C, lib/video/body-visual-model.ts): the segment
   * plan composeProductVideoSpec stages — hook / three beats / CTA weighted by
   * their spoken words, each beat's `screenshot` still index, the CTA on the
   * brand tile. Re-fitted to the duration this render actually has. Additive:
   * absent, the scenes split the body as before (hook target + even beats).
   */
  bodyVisualPlan?: BodyVisualPlan | null
}

/** Staggered word-by-word reveal — the "system thinking out loud" feel. */
const WordReveal: React.FC<{ text: string; size: number; weight?: number; delay?: number; color?: string }> = ({ text, size, weight = 800, delay = 0, color = "white" }) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const words = text.split(" ")
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "0.28em", fontSize: size, fontWeight: weight, lineHeight: 1.18, color }}>
      {words.map((w, i) => {
        const t = spring({ frame: frame - delay - i * 3, fps, config: { damping: 200 } })
        return (
          <span key={i} style={{ opacity: t, translate: `0 ${interpolate(t, [0, 1], [26, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })}px`, display: "inline-block" }}>
            {w}
          </span>
        )
      })}
    </div>
  )
}

/** The bus, visualized: a pulse hands work between named AI-manager nodes. */
const HandoffLane: React.FC<{ from: string; to: string; accent: string; width: number }> = ({ from, to, accent, width }) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const appear = spring({ frame: frame - 8, fps, config: { damping: 200 } })
  const travel = interpolate(frame, [20, 62], [0, 100], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
  const arrived = travel >= 99
  const node: React.CSSProperties = {
    padding: `${width * 0.012}px ${width * 0.024}px`, borderRadius: 999,
    border: `2px solid ${accent}55`, fontSize: width * 0.02, fontWeight: 700, color: "white",
    background: "#ffffff10", whiteSpace: "nowrap",
  }
  return (
    <div style={{ opacity: appear, display: "flex", alignItems: "center", gap: width * 0.018, marginTop: width * 0.05 }}>
      <div style={{ ...node, borderColor: accent }}>{from}</div>
      <div style={{ position: "relative", flex: 1, height: 3, background: "#ffffff22", borderRadius: 2 }}>
        <div style={{ position: "absolute", left: 0, top: 0, height: 3, width: `${travel}%`, background: accent, borderRadius: 2 }} />
        <div style={{
          position: "absolute", top: -7, left: `calc(${travel}% - 8px)`, width: 16, height: 16, borderRadius: 999,
          background: accent, boxShadow: `0 0 ${width * 0.02}px ${accent}`,
        }} />
      </div>
      <div style={{ ...node, borderColor: arrived ? accent : "#ffffff33", background: arrived ? `${accent}22` : "#ffffff10" }}>
        {to} {arrived ? "✓" : ""}
      </div>
    </div>
  )
}

const HANDOFFS: Array<[string, string]> = [
  ["Listing Concierge", "Asset Manager"],
  ["Asset Manager", "Campaign Orchestrator"],
  ["Campaign Orchestrator", "Ads Manager"],
]

const CAPABILITIES = ["Leads", "Deals", "Video", "Social", "Recruiting", "Vendors", "Compliance", "Reporting"]

// The CTA tile is the outro from the ONE registry (lib/video/duration-model.ts);
// the hook shot's design length — the body's proof beats are derived around it.
const BOOKENDS = compositionBookends("ProductPromoReel")
const CTA = BOOKENDS.outroFrames
const HOOK_TARGET = 90

const CapabilityChip: React.FC<{ label: string; index: number; accent: string; width: number; height: number }> = ({ label, index, accent, width, height }) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const t = spring({ frame: frame - 20 - index * 4, fps, config: { damping: 200 } })
  return (
    <span style={{ opacity: t, scale: 0.8 + 0.2 * t, border: `1.5px solid ${accent}66`, color: "#ffffffcc", borderRadius: 999, padding: `${height * 0.006}px ${width * 0.02}px`, fontSize: width * 0.018, fontWeight: 600 }}>
      {label}
    </span>
  )
}

const KenBurnsShot: React.FC<{ src: string; primary: string }> = ({ src, primary }) => {
  const frame = useCurrentFrame()
  const scale = 1.06 + 0.10 * (frame / 120)
  return (
    <AbsoluteFill>
      <SafeImg src={src} style={{ width: "100%", height: "100%", objectFit: "cover", scale, opacity: 0.34 }} />
      <AbsoluteFill style={{ background: `linear-gradient(${primary}d9, ${primary}f0)` }} />
    </AbsoluteFill>
  )
}

export const ProductPromoReel: React.FC<ProductPromoReelProps> = ({
  hook, proofs, cta, brand, ctaDomain, imageUrls, captionsCues, captionScript, bodyVisualPlan, qrCodeDataUrl, qrCaption,
}) => {
  const primary = brand?.primaryColor ?? "#0F172A"
  const accent = brand?.accentColor ?? "#F59E0B"
  // WAVE 159 (159I, owner OC-27): the product by its ONE configurable name — the renderer passes the stored brand; with none, the
  // neutral default (lib/platform/product-brand.ts), never the retired "VIP Agents".
  const name = (brand?.name ?? DEFAULT_PRODUCT_BRAND.name).toUpperCase()
  const tagline = brand?.tagline ?? "The AI team that runs the whole business"
  const domain = ctaDomain ?? "vipagents.ai/get-started"
  const frame = useCurrentFrame()
  const { width, height } = useVideoConfig()
  const pad = Math.round(width * 0.09)
  // FONT: `loadedInter()` (above) registers the BUNDLED Inter face and holds the
  // frame (delayRender) until it has loaded — so "Inter" here names a face that
  // is really present, never the unloaded-name lie this line used to tell; a
  // load failure cancels the render rather than drawing the tail. The
  // system-ui chain stays appended only to keep the SAME fallback vocabulary
  // the other compositions in remotion/ use (§6); it is never reached by a
  // render that completes.
  const base: React.CSSProperties = {
    backgroundColor: primary, color: "white",
    fontFamily: `${loadedInter()}, system-ui, -apple-system, sans-serif`, padding: pad, justifyContent: "center",
  }
  const beats = (proofs ?? []).slice(0, 3)
  const grid = Math.round(width / 14)
  // THE BODY IS COMPUTED, NOT TYPED (wave 78, lib/video/duration-model.ts).
  // Literal shot frames (0/90/170/250/330, CTA at 330 for 120) stood here.
  // The CTA tile is the outro from the ONE registry; the narrated hook + three
  // proof beats fill whatever body the render's durationInFrames leaves — the
  // proofs split evenly and the hook absorbs the rounding so the three keyed
  // beats stay an exact repeat.
  const { durationInFrames } = useVideoConfig()
  const timeline = computeAssemblyTimeline({ durationInFrames, introFrames: 0, outroFrames: CTA })
  const BODY  = timeline.body.durationInFrames
  const PROOF = Math.floor(Math.max(0, BODY - HOOK_TARGET) / 3)
  const HOOK  = BODY - PROOF * 3
  // THE SCENE WINDOWS FOLLOW THE PLAN (wave 79C): the hook and each beat get
  // the frames their WORDS take (weightedShotSlots in the plan), the last beat
  // running to the end of the body so the CTA line lands on the CTA tile. No
  // plan (or a plan short of beats) → the hook-target + even split above.
  // The ONE helper (sceneWindowsFromPlan) is what the proofs tile with, so
  // the chain is verified by the same arithmetic that renders it — this
  // composition is a derived split (scripts/composition-segments.ts
  // NON_CHAIN_COMPOSITIONS), like PhotoWalkthroughReel and MemoryVideoReel.
  const plan = fitBodyVisualPlan(bodyVisualPlan, "ProductPromoReel", durationInFrames)
  const scenes = sceneWindowsFromPlan(plan, BODY, beats.length) ?? {
    hook: { from: 0, durationInFrames: HOOK },
    beats: beats.map((_, i) => ({ from: HOOK + i * PROOF, durationInFrames: PROOF })),
  }
  // The Ken Burns still slots: the plan's `screenshot` segments (each carrying
  // the still index it starts on) plus the CTA tile; else one per scene.
  const stillShots: Array<{ from: number; len: number; idx: number }> = plan && plan.screenshotSlots.length > 0
    ? [
        ...plan.segments.filter((s) => s.treatment === "screenshot").map((s) => ({ from: s.from, len: s.durationInFrames, idx: s.assetIndex ?? s.index })),
        { from: BODY, len: CTA, idx: plan.segments.length },
      ]
    : [
        { from: 0, len: HOOK, idx: 0 }, { from: HOOK, len: PROOF, idx: 1 }, { from: HOOK + PROOF, len: PROOF, idx: 2 },
        { from: HOOK + PROOF * 2, len: PROOF, idx: 3 }, { from: BODY, len: CTA, idx: 4 },
      ]
  // Scene fills stay TRANSPARENT so the command-center grid + brand eyebrow show through.
  const scene: React.CSSProperties = { ...base, backgroundColor: "transparent" }

  return (
    <AbsoluteFill style={base}>
      {/* command-center grid backdrop, slowly drifting — the OS texture */}
      <AbsoluteFill
        style={{
          backgroundImage: `linear-gradient(#ffffff08 1px, transparent 1px), linear-gradient(90deg, #ffffff08 1px, transparent 1px)`,
          backgroundSize: `${grid}px ${grid}px`,
          backgroundPosition: `0px ${-(frame * 0.35) % grid}px`,
        }}
      />
      {/* optional platform-screenshot slideshow (dimmed, Ken Burns) — one per scene */}
      {(imageUrls ?? []).length > 0 && stillShots.map((shot, i) => (
        <Sequence key={`shot-${i}`} from={shot.from} durationInFrames={Math.max(1, shot.len)}>
          <KenBurnsShot src={imageUrls![shot.idx % imageUrls!.length]} primary={primary} />
        </Sequence>
      ))}
      <AbsoluteFill style={{ background: `radial-gradient(circle at ${interpolate(frame, [0, durationInFrames], [15, 85], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })}% 12%, ${accent}26, transparent 55%)` }} />

      {/* persistent brand eyebrow + live-status dot */}
      <div style={{ position: "absolute", top: pad, left: pad, right: pad, display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ width: 12, height: 12, borderRadius: 999, background: accent, opacity: 0.5 + 0.5 * Math.sin(frame / 6) }} />
        <span style={{ fontSize: width * 0.022, letterSpacing: 5, fontWeight: 800, color: accent }}>{name}</span>
        <span style={{ fontSize: width * 0.016, color: "#ffffff88", marginLeft: "auto" }}>COMMAND CENTER · LIVE</span>
      </div>

      <Sequence from={scenes.hook.from} durationInFrames={scenes.hook.durationInFrames}>
        <AbsoluteFill style={{ ...scene, alignItems: "flex-start" }}>
          <WordReveal text={hook} size={width * 0.06} />
          <div style={{ marginTop: 24, opacity: interpolate(frame, [40, 70], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }), fontSize: width * 0.024, color: "#ffffffaa" }}>
            {tagline}
          </div>
        </AbsoluteFill>
      </Sequence>

      {beats.map((p, i) => (
        <Sequence key={i} from={scenes.beats[i].from} durationInFrames={scenes.beats[i].durationInFrames}>
          <AbsoluteFill style={{ ...scene, alignItems: "flex-start" }}>
            <div style={{ fontSize: width * 0.026, color: accent, fontWeight: 800 }}>{`0${i + 1}`}</div>
            <div style={{ marginTop: 14 }}>
              <WordReveal text={p} size={width * 0.042} weight={700} />
            </div>
            <HandoffLane from={HANDOFFS[i][0]} to={HANDOFFS[i][1]} accent={accent} width={width} />
          </AbsoluteFill>
        </Sequence>
      ))}

      <Sequence from={BODY} durationInFrames={CTA}>
        <AbsoluteFill style={{ ...scene, alignItems: "flex-start" }}>
          <WordReveal text={cta} size={width * 0.052} />
          <div style={{ marginTop: 30, display: "inline-block", backgroundColor: accent, color: primary, fontWeight: 800, fontSize: width * 0.03, padding: "18px 36px", borderRadius: 14 }}>
            {domain}
          </div>
          {/* capability ticker — the whole-business breadth, chip by chip */}
          {/* With a QR the chips stop short of the badge column, so the code never covers readable text. */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 34, maxWidth: width - pad * 2 - (qrCodeDataUrl ? qrOutroBadgeWidth() + pad : 0) }}>
            {CAPABILITIES.map((c, i) => (
              <CapabilityChip key={c} label={c} index={i} accent={accent} width={width} height={height} />
            ))}
          </div>
        </AbsoluteFill>
        {/* The CTA scene is the end card: the badge fades in by frame (interpolate) and holds for the scene. */}
        <QrOutroBadge qrCodeDataUrl={qrCodeDataUrl ?? null} caption={qrCaption ?? "Scan to get started"} primaryColor={primary} accentColor={accent} />
      </Sequence>

      {/* NO CAPTION OVER THE CTA/DOMAIN TILE (wave 61, mirrors JustListedReel.tsx) —
          clip before the CTA scene at BODY. */}
      <CaptionLayer
        cues={captionsCues}
        script={captionScript}
        accentColor={accent}
        hiddenFromFrame={BODY}
      />
    </AbsoluteFill>
  )
}
