/**
 * remotion/FullListingPresentation.tsx — THE FULL PRESENTATION (wave 159, lane 159V; gate G159-08).
 *
 * The owner: "the full video with front and back branding when needed". The seller's pre-listing presentation is
 * delivered as chapters (one ListingSectionReel render per section, each its own playable video); this composition
 * is the WHOLE: the approved chapter clips in the deck's order, an optional front and back brand card drawn from the
 * TENANT's brand kit, and a final call to action. It renders nothing it was not handed — the chapter list, the
 * order, the cards and the call to action are planned upstream by lib/video/playable-video.ts planFullPresentation,
 * which admits a chapter only when its stored file PROBED playable, it was rendered from the deck version the agent
 * approved, and it sits at its deck position. Each chapter keeps its own burned-in captions and narration (the
 * chapter clip carries them); the cards here are the deck layout's title and closing cards
 * (ListingPresentationSlide layout "deck_columns" — reference pp. 1 and 15), with the presenter circle in the
 * brand column showing the agent's photo (no narration is invented for a card).
 *
 * Identity is never a default: colours, type, logo, imprint and names all come in through props.
 */
import React from "react"
import { Video } from "@remotion/media"
import { AbsoluteFill, Sequence, useVideoConfig } from "remotion"
import { ListingPresentationSlide, type ListingPresentationSlideProps } from "./ListingPresentationSlide"
import { QrOutroBadge } from "./components/QrOutroBadge"
import { fullPresentationTimeline } from "../lib/video/full-presentation-composition"

export interface FullListingPresentationProps {
  /** The approved chapter clips, IN DECK ORDER (the planner's output). */
  chapters: Array<{ title: string; src: string; durationSeconds: number }>
  frontCard?: { eyebrow?: string | null; title: string; subtitle?: string | null } | null
  backCard?: { eyebrow?: string | null; title: string; subtitle?: string | null } | null
  cta: { headline: string; line?: string | null; qrCodeDataUrl?: string | null; qrCaption?: string | null }
  agentName: string
  agentPhotoUrl?: string | null
  /** The slide's ONE brand shape — the cards ARE ListingPresentationSlide, whose footer carries the Equal Housing mark
   *  (slideDisclosureText); the switch is named here because it passes straight through from the tenant's kit. */
  brand: ListingPresentationSlideProps["brand"] & { showEhoMark?: boolean }
}

export const FullListingPresentation: React.FC<FullListingPresentationProps> = (props) => {
  const { fps } = useVideoConfig()
  const { parts } = fullPresentationTimeline(props, fps)
  const card = (c: { eyebrow?: string | null; title: string; subtitle?: string | null }, kind: "title" | "closing", frames: number) => (
    <ListingPresentationSlide
      layout="deck_columns" kind={kind} slideNumber={1} totalSlides={1}
      title={c.title} body={[]} eyebrow={c.eyebrow ?? null} subtitle={c.subtitle ?? null}
      avatarVideoUrl={null} avatarStartFrame={0} avatarEndFrame={frames}
      agentPhotoUrl={props.agentPhotoUrl ?? null} agentName={props.agentName} brand={props.brand}
    />
  )
  return (
    <AbsoluteFill style={{ backgroundColor: props.brand.columnColor ?? props.brand.primaryColor }}>
      {parts.map((p) => (
        <Sequence key={`${p.kind}-${p.from}`} from={p.from} durationInFrames={p.frames} name={p.kind === "chapter" ? props.chapters[p.index!]?.title : p.kind}>
          {p.kind === "front_card" && props.frontCard ? card(props.frontCard, "title", p.frames) : null}
          {p.kind === "back_card" && props.backCard ? card(props.backCard, "closing", p.frames) : null}
          {p.kind === "chapter" ? <Video src={props.chapters[p.index!].src} style={{ width: "100%", height: "100%" }} objectFit="contain" /> : null}
          {p.kind === "cta" ? (
            <AbsoluteFill>
              {card({ eyebrow: props.cta.line ?? null, title: props.cta.headline, subtitle: null }, "closing", p.frames)}
              {props.cta.qrCodeDataUrl ? (
                <QrOutroBadge qrCodeDataUrl={props.cta.qrCodeDataUrl} caption={props.cta.qrCaption ?? "Scan to start"}
                  primaryColor={props.brand.primaryColor} accentColor={props.brand.accentColor} />
              ) : null}
            </AbsoluteFill>
          ) : null}
        </Sequence>
      ))}
    </AbsoluteFill>
  )
}
