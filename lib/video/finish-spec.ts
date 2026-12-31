// lib/video/finish-spec.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE VIDEO FINISH SPEC — the owner's rule made canonical: ONE definition of
// which video category gets which stitching, so every producer, the render
// coordinator, and the registry agree by CONSTRUCTION instead of by memory.
//
//   presenter:  did_talking_head — the person IS the video (D-ID avatar track)
//               circle_pip       — a floating presenter (photo or D-ID clip)
//                                  over cards/content (the report-show pattern)
//               none             — content carries itself (photo/chart reels)
//   bookends:   branded stock intro/outro stitched by the coordinator
//   broll:      cutaway footage behind/between presenter moments
//   music:      licensed bed, mixed UNDER any narration (mood-pickable)
//   qr:         tracked outro QR (scan → listing / booking / portal)
//   thumbnail:  branded VideoCoverThumb companion (share/OG card)
//   captions:   sound-off caption strip (feeds autoplay muted)
//
// RULES OF THUMB the spec encodes:
//   · Client-facing marketing → the works (bookends, music, QR, thumbnail).
//   · Avatar-led personal video → talking head + optional b-roll; music ducks.
//   · Internal report shows → circle PIP + music, NO QR (the audience is
//     already inside the app; a scan target would be noise).
//   · Client-facing report shows (pitch, deal room) → PIP + QR.
//   · Stills (thumbnails/postcards/lead cards) → none of it; they ARE the card.
//   · Selfie/asset-source media (twin studio) is NOT a deliverable — no finish.
//
// The reel simulator asserts the live registry's supports_bookends /
// thumbnail_composition_id flags MATCH this spec — drift fails CI.

export type PresenterStyle = "did_talking_head" | "circle_pip" | "none"

export interface VideoFinish {
  presenter: PresenterStyle
  bookends: boolean
  broll: "required" | "optional" | "none"
  music: boolean
  qr: boolean
  thumbnail: boolean
  captions: boolean
}

// broll "optional" = the ONE rule decides per film (lib/video/body-visual-model.ts brollBenefit:
// a narration gap with no photo left to show) — not every marketing reel wants footage (wave 92 lane 92E).
const MARKETING: VideoFinish = { presenter: "none", bookends: true, broll: "optional", music: true, qr: true, thumbnail: true, captions: true }
const CHART_REEL: VideoFinish = { presenter: "none", bookends: true, broll: "optional", music: true, qr: true, thumbnail: true, captions: true }
const AVATAR_LED: VideoFinish = { presenter: "did_talking_head", bookends: true, broll: "optional", music: true, qr: true, thumbnail: true, captions: true }
const REPORT_INTERNAL: VideoFinish = { presenter: "circle_pip", bookends: true, broll: "none", music: true, qr: false, thumbnail: true, captions: false }
const REPORT_CLIENT: VideoFinish = { presenter: "circle_pip", bookends: true, broll: "none", music: true, qr: true, thumbnail: true, captions: true }
const STILL: VideoFinish = { presenter: "none", bookends: false, broll: "none", music: false, qr: false, thumbnail: false, captions: false }

/** Per-composition finish. PartnersMeetingReel hosts FOUR uses — the reel-use
 *  overrides below refine it; the composition default is the client posture. */
export const VIDEO_FINISH_SPEC: Record<string, VideoFinish> = {
  // ── Listing marketing (the works) — OWNER RULE: the HOUSE is the star.
  // Photos of the property with the status sign (JUST LISTED / SOLD / OPEN
  // HOUSE banner) carried by the agent's cloned-voice narration — no talking
  // head competing with the home. ──
  JustListedReel: MARKETING,
  JustListedReelSquare: MARKETING,
  JustListedReelHorizontal: { ...MARKETING, broll: "optional" },
  JustSoldReelSquare: MARKETING,
  ComingSoonReel: MARKETING,
  OpenHouseAnnounceReel: MARKETING,
  PhotoWalkthroughReel: { ...MARKETING, broll: "none" }, // the photos ARE the video
  TestimonialReel: { ...CHART_REEL, broll: "optional" },
  NeighborhoodSpotlightReel: { ...MARKETING, broll: "required" },
  // ── Chart/data reels ──
  // captions:false (wave 62 — decided with the code, not asserted in prose):
  // CMAReel "holds charts, not narration: no script passes through here"
  // (lib/video/cma-reel-orchestrator.ts's own comment, beside the identical
  // share-card-skip ruling it mirrors) — a genuinely silent data reel, so the
  // idle CaptionLayer mount + never-fed captionsCues/captionScript props were
  // removed from remotion/CMAReel.tsx rather than left as a declared-but-
  // unread promise (scripts/remotion-setup-guard.ts already refuses that
  // shape). CHART_REEL's captions:true stays the default for every OTHER
  // chart/data reel that does carry a real narration script.
  CMAReel: { ...CHART_REEL, captions: false },
  // OWNER RULE: explainers/market updates present with the CIRCLE avatar —
  // the person rides as a floating presenter; the content stays the star.
  MarketUpdateReel: { ...AVATAR_LED, presenter: "circle_pip", broll: "optional" },
  // captions:false (wave 62) — same reasoning as CMAReel above: the only live
  // producer, lib/agents/buyer-match-reel-producer.ts, says so explicitly
  // ("the reel speaks on-screen copy, not a generated script" — also
  // scripts/remotion-setup-guard.ts's own NO_PRODUCER_NOTE for this
  // composition). Idle CaptionLayer mount + props removed from
  // remotion/AffordabilitySnapshotReel.tsx.
  AffordabilitySnapshotReel: { ...CHART_REEL, captions: false },
  // OWNER RULING (wave 61): the anniversary equity reel's AvatarPIP is a real,
  // used capability — video-director.ts's anniversary case now PREFERS the
  // avatar (needsAvatar:true) and requests one only when the agent's D-ID twin
  // is consented/ready (resolveAvatarRequirement); with no twin the SAME
  // composition renders honestly without one (remotion/EquityReportReel.tsx
  // avatarVideoUrl null → photo/monogram fallback). "circle_pip" describes the
  // composition's genuine capability (mirrors MarketUpdateReel), not a
  // per-commission guarantee — requires_did_avatar stays false in the registry
  // (m218: the avatar PIP is OPTIONAL) because a video without one is still a
  // complete, honest deliverable.
  EquityReportReel: { ...CHART_REEL, qr: true, presenter: "circle_pip" }, // anniversary QR + optional avatar PIP
  ExplainerAnimReel: { ...CHART_REEL, broll: "none" }, // the animation IS the visual
  // ── Avatar-led personal video. The talking head is for PERSONAL messages
  // (the agent speaking TO one person); explainers + narrated slide decks use
  // the CIRCLE avatar so the material stays the star (owner rule). ──
  AgentTalkingHeadReel: AVATAR_LED,
  // Round 34 teammate explainer: the composition carries its OWN brand frames
  // (intro card, lower-third, outro CTA + QR baked in) — no stock bookends, no
  // coordinator QR pass; music stays off so nothing fights the avatar's voice.
  TeammateExplainerReel: { ...AVATAR_LED, bookends: false, broll: "none", music: false, qr: false },
  AgentExplainerReel: { ...AVATAR_LED, presenter: "circle_pip" },
  // captions: false override (wave 61 caption-consolidation audit) — AVATAR_LED's
  // captions:true is aspirational here: no producer stages a render naming
  // compositionId="ListingPresentationSlide" today (grep app/+lib/ for the id
  // finds only the content-contract schema, composition-geometry entry, and a
  // comment naming it — never a caller). The composition is REUSED as a React
  // component by the live ListingSectionReel producer (section-render.ts), which
  // now carries its own CaptionLayer/captionScript directly (see
  // remotion/ListingSectionReel.tsx). Never delete — CLAUDE.md §1 "unreferenced
  // is not dead"; wave 60/104 carried this as "ListingPresentationSlide no cron
  // (KEPT)" pending the presentation-video-composer (header comment, W40+).
  ListingPresentationSlide: { ...AVATAR_LED, presenter: "circle_pip", broll: "none", music: false, captions: false }, // music fights the voice
  BuyerConsultationSlide: { ...AVATAR_LED, presenter: "circle_pip", broll: "none", music: false },
  ListingSectionReel: { ...CHART_REEL, broll: "none" },
  // WAVE 159 (159V) — THE FULL PRESENTATION: the approved ListingSectionReel chapters end to end. Every chapter
  // already carries its own finish (above: captions burned in, a bed under its narration), so the whole adds
  // nothing over them — no stock bookends (its own front/back cards are the tenant's brand kit), no second music
  // bed fighting the chapters' voices, no caption strip over captions already burned in, no b-roll, no
  // coordinator QR pass (the call-to-action card carries one when staged). Without this entry the composition
  // fell to SAFE_DEFAULT, which would have stitched stock bookends and a music bed over the chapters' narration.
  // A share card, so the whole has a poster for e-mail (VideoCoverThumb, m1355).
  FullListingPresentation: { presenter: "none", bookends: false, broll: "none", music: false, qr: false, thumbnail: true, captions: false },
  // ── Report shows (PartnersMeetingReel serves 4 uses; see REEL_USE_FINISH) ──
  PartnersMeetingReel: REPORT_INTERNAL,
  // ── The memory video (lane 78D) — a KEEPSAKE, not marketing (memory-video-
  // gate.ts: "the family keeps it"). Voiceover host, no avatar (nobody's face
  // fronts somebody else's memory); no stock bookends and no QR (a family
  // film does not open with a brokerage ad or end in a funnel); a soft music
  // bed ducked under the narration; a share card so the agent can hand it
  // over. captions:false, decided with the code: the seller's words are on
  // screen VERBATIM for every clip (remotion/MemoryVideoReel.tsx ChapterScene),
  // so a caption strip would cover the very text it repeats. ──
  MemoryVideoReel: { presenter: "none", bookends: false, broll: "none", music: true, qr: false, thumbnail: true, captions: false },
  // ── Other ──
  NewsletterDigestVideo: { ...MARKETING, broll: "optional" },
  ProductPromoReel: { ...MARKETING, broll: "optional", qr: true },
  // ── Stills — they ARE the deliverable ──
  ListingFlyer: STILL, // 8.5x11 print — the flyer IS the deliverable
  DoorHanger: STILL, // 4.25x11 print — the door-knock piece IS the deliverable
  CarouselSlide: STILL, // one swipe of a social carousel — the set IS the deliverable
  VideoCoverThumb: STILL,
  NewsletterDigestThumb: STILL,
  LeadMagnetCard: STILL,
  PostcardFront4x6: STILL,
  PostcardBack4x6: STILL,
  PostcardFront6x9: STILL,
  PostcardBack6x9: STILL,
}

/** The PartnersMeetingReel family by USE (entity_type on the render row):
 *  internal reports skip the QR; client-facing ones carry it. */
export const REEL_USE_FINISH: Record<string, VideoFinish> = {
  partners_meeting_reel: REPORT_INTERNAL,
  board_packet_reel: REPORT_INTERNAL,
  listing_pitch_reel: REPORT_CLIENT,
  deal_room_reel: REPORT_CLIENT,
}

const SAFE_DEFAULT: VideoFinish = { presenter: "none", bookends: true, broll: "none", music: true, qr: false, thumbnail: true, captions: false }

/** Never undefined: composition spec, refined by reel use when provided. */
export function finishForVideo(compositionId: string, entityType?: string | null): VideoFinish {
  if (entityType && REEL_USE_FINISH[entityType]) return REEL_USE_FINISH[entityType]
  return VIDEO_FINISH_SPEC[compositionId] ?? SAFE_DEFAULT
}

/** PURE — WCAG relative-luminance contrast between two #rrggbb colours (1..21); null when either is not a hex colour.
 *  Shared by the layout (which picks the masthead's ink) and the editorial review (which scores accessibility). */
export function contrastRatio(a: string | null | undefined, b: string | null | undefined): number | null {
  const lum = (h: string | null | undefined) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(h ?? "").trim())
    if (!m) return null
    const ch = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
  }
  const x = lum(a), y = lum(b)
  if (x === null || y === null) return null
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
