/**
 * lib/video/full-presentation-composition.ts — THE FULL PRESENTATION, PLANNED (wave 159, lane 159V; gate G159-08).
 *
 * PURE — no I/O, no React — so remotion/FullListingPresentation.tsx, the duration rule
 * (lib/video/duration-model.ts) and the door (lib/video/playable-video.ts queueFullPresentation) read ONE arithmetic,
 * and the proof drives it directly. The same split as lib/video/memory-video-composition.ts.
 *
 * WHAT IT DECIDES. The owner: "the full video with front and back branding when needed". The whole is assembled from
 * the chapter clips the seller's presentation already delivers, and ONLY from clips that are:
 *   · PLAYABLE — the chapter's stored file was probed (lib/video/playable-video.ts readVideoRendition), never a
 *     status column's word;
 *   · OF THIS VERSION — rendered at or after the deck was built (listing_presentations.built_at). A chapter made from
 *     an earlier build says something the current deck no longer says;
 *   · APPROVED — the deck as built was approved for delivery (delivery_approved_at at or after built_at);
 *   · IN DECK ORDER — presentation_sections.section_order, each position once.
 * A missing, unplayable, stale or duplicated chapter REFUSES the whole with the chapter named — a full video with a
 * hole in it, or a chapter out of its place, is never assembled. The front and back cards come only from the
 * tenant's brand kit (no default identity), and a final call to action is required.
 */

/** Seconds a brand card holds; the call to action holds longer so a viewer can act on it. */
const FULL_PRESENTATION_CARD_SECONDS = 3
const FULL_PRESENTATION_CTA_SECONDS = 5

type TimelineKind = "front_card" | "chapter" | "back_card" | "cta"

/** PURE. The frame plan the composition and its duration rule both read. */
export function fullPresentationTimeline(
  props: { chapters?: Array<{ durationSeconds: number }> | null; frontCard?: unknown; backCard?: unknown },
  fps: number,
): { totalFrames: number; parts: Array<{ kind: TimelineKind; from: number; frames: number; index?: number }> } {
  const parts: Array<{ kind: TimelineKind; from: number; frames: number; index?: number }> = []
  let at = 0
  const push = (kind: TimelineKind, frames: number, index?: number) => { parts.push({ kind, from: at, frames, index }); at += frames }
  if (props.frontCard) push("front_card", FULL_PRESENTATION_CARD_SECONDS * fps)
  ;(props.chapters ?? []).forEach((c, i) => push("chapter", Math.max(1, Math.ceil((Number(c.durationSeconds) || 0) * fps)), i))
  if (props.backCard) push("back_card", FULL_PRESENTATION_CARD_SECONDS * fps)
  push("cta", FULL_PRESENTATION_CTA_SECONDS * fps)
  return { totalFrames: Math.max(1, at), parts }
}

interface ChapterInput {
  sectionKey: string
  order: number
  title: string
  renderId: string | null
  /** The chapter render's completed_at. */
  renderedAt: string | null
  rendition: { playable: true; durationSeconds: number; storedUrl: string } | { playable: false; reason: string }
}

type Card = { eyebrow: string | null; title: string; subtitle: string | null }

/** PURE. Plan the whole from its chapters, or refuse with every reason (chapters named, in plain words). */
export function planFullPresentation(input: {
  deck: { builtAt: string | null; approvedAt: string | null }
  chapters: ChapterInput[]
  brandKit: { brokerageName: string | null; logoUrl: string | null } | null
  frontCard: boolean
  backCard: boolean
  cta: { headline: string; line?: string | null } | null
  propertyLine?: string | null
  fps?: number
}):
  | { ok: true; chapters: Array<{ title: string; src: string; durationSeconds: number; renderId: string; sectionKey: string }>; frontCard: Card | null; backCard: Card | null; cta: { headline: string; line: string | null }; chapterTimeline: Array<{ title: string; renderId: string; startSeconds: number; durationSeconds: number }>; totalSeconds: number }
  | { ok: false; refusals: string[] } {
  const refusals: string[] = []
  const t = (s: string | null) => (s ? Date.parse(s) : NaN)
  const built = t(input.deck.builtAt)
  if (!Number.isFinite(built)) refusals.push("The presentation has not been built yet, so there is nothing to assemble.")
  else if (!(t(input.deck.approvedAt) >= built)) refusals.push("The presentation as it was last built has not been approved for delivery, so the full video was not assembled.")
  const sorted = [...input.chapters].sort((a, b) => a.order - b.order)
  if (sorted.length === 0) refusals.push("The presentation has no chapters yet.")
  const seen = new Set<number>()
  sorted.forEach((c, i) => {
    const name = `Chapter ${i + 1} (“${c.title || c.sectionKey}”)`
    if (seen.has(c.order)) refusals.push(`${name} shares its place in the deck with another chapter — the order is not certain.`)
    seen.add(c.order)
    if (!c.renderId) { refusals.push(`${name} has no video yet.`); return }
    if (!c.rendition.playable) { refusals.push(`${name} is not playable: ${c.rendition.reason}`); return }
    if (Number.isFinite(built) && !(t(c.renderedAt) >= built)) refusals.push(`${name} was made from an earlier version of the presentation.`)
  })
  const kit = input.brandKit
  const hasKit = !!kit && !!(kit.brokerageName?.trim() || kit.logoUrl?.trim())
  if ((input.frontCard || input.backCard) && !hasKit) refusals.push("Brand cards were asked for, but the brand kit has no name or logo to show — no stand-in identity is used.")
  const headline = input.cta?.headline?.trim() ?? ""
  if (!headline) refusals.push("A full presentation ends with a call to action, and none was given.")
  if (refusals.length > 0) return { ok: false, refusals }

  const chapters = sorted.map((c) => {
    const r = c.rendition as { playable: true; durationSeconds: number; storedUrl: string }
    return { title: c.title || c.sectionKey, src: r.storedUrl, durationSeconds: r.durationSeconds, renderId: c.renderId!, sectionKey: c.sectionKey }
  })
  const frontCard: Card | null = input.frontCard ? { eyebrow: "Welcome", title: kit!.brokerageName?.trim() || "Welcome", subtitle: input.propertyLine?.trim() || null } : null
  const backCard: Card | null = input.backCard ? { eyebrow: "Thank you", title: kit!.brokerageName?.trim() || "Thank you", subtitle: null } : null
  const fps = input.fps ?? 30
  const tl = fullPresentationTimeline({ chapters, frontCard, backCard }, fps)
  const chapterTimeline = tl.parts.filter((p) => p.kind === "chapter").map((p) => ({
    title: chapters[p.index!].title, renderId: chapters[p.index!].renderId, startSeconds: p.from / fps, durationSeconds: p.frames / fps,
  }))
  return { ok: true, chapters, frontCard, backCard, cta: { headline, line: input.cta?.line?.trim() || null }, chapterTimeline, totalSeconds: tl.totalFrames / fps }
}
