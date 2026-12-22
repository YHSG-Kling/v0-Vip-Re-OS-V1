/**
 * lib/video/video-director.ts
 *
 * THE VIDEO DIRECTOR — the Asset Manager becomes the team's creative director.
 *
 * Given a SITUATION (a listing just published, a price dropped, a sphere
 * anniversary came due, the agent wants an explainer …) the Director:
 *
 *   (a) CHOOSES the format most likely to succeed for that situation on that
 *       channel — selectVideoFormat (PURE). The creative-director logic lives
 *       here: new_listing on TikTok/IG wants a SQUARE reel with Remotion B-roll;
 *       the same listing for YouTube wants the HORIZONTAL 16:9 cut; a market
 *       update / CMA wants the chart compositions; an explainer wants the avatar;
 *       a presentation wants the narrated slide section; an anniversary wants the
 *       equity report. Each mapping is documented inline + fully unit-testable.
 *
 *   (b) COMMISSIONS the full assembly — intro → main → outro — reusing the
 *       just-shipped pieces (it does NOT rebuild them):
 *         · assemblySpec (PURE) returns the STRUCTURE of the intro (brand + agent
 *           photo + hook line) and the outro (brand + agent contact + QR
 *           destination kind). The hook COPY is generated at runtime via
 *           generatePersonaCopy with a deterministic fallback; assemblySpec only
 *           describes the shape the build will fill.
 *         · commissionVideo resolves the format, mints the outro QR
 *           (lib/video/video-qr.ts → mintVideoQr), drafts + gates the hook/script
 *           (lib/kernel/ai-copy generatePersonaCopy + lib/kernel/compliance-redraft
 *           runWithComplianceRedraft), and STAGES a real ai_video_projects row
 *           with the selected compositionId + bookend flags + intro/outro/QR input
 *           props. The existing render crons + concatIntroOutro carry it the rest
 *           of the way.
 *
 * Reused (NOT rebuilt) — referenced by ID-string + capability, never hard-deps:
 *   · every registered Remotion composition (remotion/Root.tsx) — by ID string,
 *     read through lib/remotion/registry getComposition so the registry row is the
 *     source of truth for supports_bookends / requires_did_avatar. (The count is
 *     deliberately not written here; a number in prose goes stale on the next
 *     registration, and scripts/remotion-setup-guard.ts derives it. NOT
 *     requires_voiceover: that column is a mirror of the content contract's
 *     VOICEOVER_CONSUMING_COMPOSITIONS and the Director consulted it for nothing
 *     — see the tombstone at commissionVideo step 2.)
 *   · lib/video/composite-attribution concatIntroOutro (intro+main+outro stitch).
 *   · lib/video/video-qr mintVideoQr + qrDestinationForKind (tracked outro QR).
 *   · lib/kernel/video createVideoProject contract (the ai_video_projects shape).
 *   · lib/kernel/ai-copy generatePersonaCopy (+ deterministic fallback).
 *   · lib/kernel/compliance-redraft runWithComplianceRedraft + lib/kernel/compliance
 *     evaluateOutbound (the gate every producer uses before render spend).
 *
 * The Director is invoked by SITUATIONS / plays (a new listing, an anniversary,
 * an agent request) — there is NO new cron. It is compliance-gated and NEVER
 * auto-publishes: the row is staged at approval_status='pending_review' so a
 * human approves before any distribution.
 *
 * NOT server-only: the PURE selectors + assemblySpec are imported by the
 * simulator (tsx is neither a Server Component); commissionVideo uses the service
 * client only when actually invoked.
 */
import type { createServiceClient } from "@/lib/supabase/service"
import type { VideoQrKind } from "@/lib/video/video-qr"
// The learning layer is PURE (no I/O, not server-only) so it is safe to import by
// value here — selectVideoFormatLearned uses recommendFormatAdjustment directly,
// and selectVideoFormat itself never touches it (backward-compat preserved).
import { recommendFormatAdjustment, type ScoredFormats } from "@/lib/video/format-learning"
import { finishForVideo } from "@/lib/video/finish-spec"
import { COMPOSITION_DURATION_RULES, compositionPurposes, type VideoPurpose } from "@/lib/video/duration-model"
import { priceImprovementLabel } from "@/lib/listings/price-improvement-label"
// Wave 81C — THE CUT DIMENSION (lib/video/render-cut.ts): one plan, two
// renders. `mlsClean` stays the flag the compositions read; `cut` derives it.
import {
  CUT_USAGE_INTENT, assertMlsCutClean, compositionHasMlsCut, cutDiscriminator, cutsForComposition, finishForCut, mlsCutProps,
  type RenderCut,
} from "@/lib/video/render-cut"
// Wave 81C — ANY TYPE OF VIDEO: a described video planned by archetype rule.
import { planCustomVideo, type CustomVideoBrief, type CustomVideoPlan } from "@/lib/video/custom-video-archetypes"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
// Wave 92 (lane 92E) — WHEN B-ROLL IS BENEFICIAL: the ONE rule (pure; the Remotion-safe module).
import { assetsFromProps, brollBenefit, type BodyVisualAssets, type BrollBenefit } from "@/lib/video/body-visual-model"

// ============================================================================
// SITUATION + FORMAT CONTRACTS (pure)
// ============================================================================

/** The creative brief the Director reasons over. */
export type SituationKind =
  | "new_listing"
  | "price_drop"
  | "just_sold"
  | "open_house"
  | "coming_soon"
  | "market_update"
  | "cma"
  | "explainer"
  | "presentation"
  | "anniversary"
  | "testimonial"
  | "neighborhood"
  // The listing PREMIERE's day-one asset: Ken Burns walkthrough over the
  // listing's own photos — zero agent effort, every photo-rich listing.
  | "photo_walkthrough"
  // A 1:1 intro reel addressed to a PRE-CONVERSION lead — the AI ISA delegates it to the
  // Asset Manager (video director). Avatar-led + persona-matched; CTA is "book a consult"
  // (book_meeting QR), NOT a listing. Never broadcast — it distributes 1:1 over email only.
  | "lead_intro"
  // The ANIMATED concept explainer — the same teaching job as "explainer", but the
  // concept is DRAWN rather than narrated by an avatar: an equity curve, a rate-buydown
  // payment comparison, a closing timeline, animated from lib/charts/explainer-diagram.ts.
  // Distinct kind rather than a flag on "explainer" because the treatment differs at every
  // layer (no avatar, charts on, no b-roll) — the same reason lead_intro is its own kind.
  | "concept_animation"
  // Wave 81C — ANY TYPE OF VIDEO (owner: "not just the ones we listed"). A
  // DESCRIBED video: situation.facts.customPlan carries the CustomVideoPlan
  // that lib/video/custom-video-archetypes.ts derived by rule (archetype →
  // base purpose → band + body-visual rule → registered composition). The
  // selector reads the plan; a custom situation with no plan FAILS LOUDLY.
  | "custom"

export type CompositionTierLite =
  | "solo_agent" | "team" | "brokerage" | "multi_location" | "platform"

export type TargetChannel =
  | "tiktok" | "instagram" | "youtube" | "facebook" | "email" | "portal"

// Module-private since 2026-09-07 — no importer outside this file (lane Q, re-verified on HEAD).
type VideoAspect = "square" | "vertical" | "horizontal"

export interface VideoSituation {
  kind: SituationKind
  tier: CompositionTierLite
  /** Where the agent intends to post — drives aspect + square-vs-horizontal. */
  targetChannel: TargetChannel
  /** Free-form, situation-specific facts (listing id, contact id, area name …).
   *  The selector reads only `kind`+`targetChannel`; commissionVideo reads facts. */
  facts?: Record<string, unknown>
}

export interface SelectedFormat {
  /** The Remotion composition id (a registry/Root.tsx ID string). */
  compositionId: string
  /** Does the chosen format put a D-ID avatar on screen? (explainer/market). */
  needsAvatar: boolean
  /** Does the chosen format want Remotion B-roll clips composited in? */
  needsBroll: boolean
  /** Does the chosen format render data charts (CMA / market update)? */
  needsCharts: boolean
  /** Is the chosen format a narrated slide section (presentation)? */
  needsSlides: boolean
  /** Canvas aspect the channel reads best. */
  aspect: VideoAspect
  /** The channels this format is sized + cut for. */
  targetChannels: TargetChannel[]
}

// ── Channel → aspect. Vertical feeds (TikTok/IG/Shorts) want 9:16 or 1:1;
//    horizontal placements (YouTube long-form, FB in-stream/CTV) want 16:9;
//    email/portal embed the square cut (plays inline without letterboxing). ──
function aspectForChannel(channel: TargetChannel): VideoAspect {
  switch (channel) {
    case "youtube":   return "horizontal"
    case "facebook":  return "horizontal"
    case "tiktok":    return "vertical"
    case "instagram": return "square"
    case "email":     return "square"
    case "portal":    return "square"
  }
}

/** Vertical-first social channels favor the SQUARE/vertical reel. */
function isVerticalSocial(channel: TargetChannel): boolean {
  return channel === "tiktok" || channel === "instagram"
}

/**
 * selectVideoFormat — PURE creative-director logic. No I/O, no DB.
 *
 * The mapping (each documented). B-ROLL is not part of this table (wave 92):
 * every format's `needsBroll` is THE rule — brollBenefit over the situation's
 * known inventory (directorBrollDecision below).
 *
 *   new_listing
 *     · tiktok / instagram → JustListedReelSquare. The square 1:1 cut is the
 *       organic-feed default for Meta/IG/TikTok; stock cutaways only fill the
 *       beats a photo-scarce listing cannot (the house is the star).
 *     · youtube / facebook → JustListedReelHorizontal — the 16:9 cut sized for
 *       YouTube + FB in-stream / CTV.
 *     · email / portal → JustListedReelSquare (embeds inline without letterbox).
 *   price_drop  → JustListedReelSquare (same listing chrome, neutral pricing copy
 *                 carried by the script; horizontal on youtube/facebook).
 *   just_sold   → JustSoldReelSquare — social-proof companion, square feed cut.
 *   open_house  → OpenHouseAnnounceReel — event headline (date/time/address).
 *   coming_soon → ComingSoonReel — pre-MLS teaser (footage when the gallery is thin).
 *   market_update → MarketUpdateReel — CHART stat-cards + avatar narration.
 *   cma         → CMAReel — the chart flagship (price trend + comps + DOM + donut).
 *   explainer   → AgentExplainerReel — AVATAR-led educational reel.
 *   presentation→ ListingSectionReel — narrated SLIDE section (1920×1080).
 *   anniversary → EquityReportReel — the sphere equity report (by ID string; the
 *                 sibling agent registers the composition — we never hard-dep it).
 *   testimonial → TestimonialReel — 5-star social proof.
 *   neighborhood→ NeighborhoodSpotlightReel — lifestyle B-roll spotlight.
 */
export function selectVideoFormat(situation: VideoSituation): SelectedFormat {
  const format = formatForSituation(situation)
  // WAVE 92 (lane 92E) — needsBroll is no longer a hand table beside the format. It was
  // (vertical social ⇒ the square listing reel, every coming-soon, every neighbourhood, a
  // custom plan's verdict) and it disagreed with both halves it should have agreed with:
  // JustListedReelSquare had no b-roll layer to render what was picked, and a listing with
  // ample photos got stock footage its purpose's verdict refuses. It is now THE rule
  // (brollBenefit, lib/video/body-visual-model.ts) over what the situation already says
  // (facts.photoCount / facts.imageUrls — unknown reads as none on hand), refined at
  // commission time against the staged content (directorBrollDecision in commissionVideo).
  const decision = directorBrollDecision({
    compositionId: format.compositionId,
    purpose: videoPurposeForSituation(situation.kind, format.compositionId, customPlanOf(situation)?.purpose ?? null),
    facts: situation.facts ?? null,
    avatarClip: format.needsAvatar,
    charts: format.needsCharts,
  })
  return { ...format, needsBroll: decision.beneficial && decision.renders }
}

/**
 * WAVE 92 (lane 92E) — THE DIRECTOR'S B-ROLL PICK IS THE RULE. PURE.
 *
 * The Director sources STOCK footage (lib/video/broll-picker.ts pickBrollClips), so it
 * asks brollBenefit with brollSource "stock" over the inventory it knows: the staged
 * content props when they exist (assetsFromProps — the same reader the plan uses), else
 * the situation's facts (a photo count or the photo URLs; stat cards when the format
 * draws charts). It picks only when the rule says the format BENEFITS and the
 * composition RENDERS the layer — both, so a pick can never again be a write with no
 * reader. The MLS cut never takes stock footage (brollBenefit's first clause).
 */
export function directorBrollDecision(args: {
  compositionId: string
  purpose?: VideoPurpose | null
  props?: Record<string, unknown> | null
  facts?: Record<string, unknown> | null
  avatarClip: boolean
  charts?: boolean
  cut?: RenderCut | null
}): BrollBenefit {
  let assets: Partial<BodyVisualAssets>
  if (args.props) {
    assets = { ...assetsFromProps(args.props, { avatarClip: args.avatarClip, compositionId: args.compositionId }), brollSource: "stock" }
  } else {
    const f = args.facts ?? {}
    const listLen = (k: string) => (Array.isArray(f[k]) ? (f[k] as unknown[]).length : 0)
    const counted = typeof f.photoCount === "number" && Number.isFinite(f.photoCount) ? Math.max(0, Math.floor(f.photoCount)) : null
    assets = {
      avatarClip: args.avatarClip,
      brollSource: "stock",
      propertyPhotos: counted ?? Math.max(listLen("imageUrls"), listLen("photos"), listLen("photoUrls")),
      statCards: args.charts ? 1 : 0,
    }
  }
  return brollBenefit({ compositionId: args.compositionId, purpose: args.purpose ?? null, assets, cut: args.cut ?? null })
}

function formatForSituation(situation: VideoSituation): Omit<SelectedFormat, "needsBroll"> {
  const { kind, targetChannel } = situation
  const vertical = isVerticalSocial(targetChannel)
  const wantsHorizontal = targetChannel === "youtube" || targetChannel === "facebook"

  // The channels a format ships for: the requested one + its natural siblings.
  const socialFeed: TargetChannel[] = ["tiktok", "instagram"]

  switch (kind) {
    case "new_listing":
    case "price_drop": {
      if (wantsHorizontal) {
        // YouTube / FB in-stream / CTV → 16:9 (b-roll only where brollBenefit says the photos run out).
        return {
          compositionId: "JustListedReelHorizontal",
          needsAvatar: false, needsCharts: false, needsSlides: false,
          aspect: "horizontal",
          targetChannels: ["youtube", "facebook"],
        }
      }
      // TikTok / IG / email / portal → the square reel (b-roll: brollBenefit, in selectVideoFormat).
      return {
        compositionId: "JustListedReelSquare",
        needsAvatar: false,
        needsCharts: false, needsSlides: false,
        aspect: vertical ? aspectForChannel(targetChannel) : "square",
        targetChannels: vertical ? socialFeed : [targetChannel],
      }
    }

    case "just_sold":
      return {
        compositionId: "JustSoldReelSquare",
        needsAvatar: false, needsCharts: false, needsSlides: false,
        aspect: "square",
        targetChannels: socialFeed,
      }

    case "open_house":
      return {
        compositionId: "OpenHouseAnnounceReel",
        needsAvatar: false, needsCharts: false, needsSlides: false,
        aspect: "square",
        targetChannels: socialFeed,
      }

    case "coming_soon":
      return {
        compositionId: "ComingSoonReel",
        needsAvatar: false,
        needsCharts: false, needsSlides: false,
        aspect: "square",
        targetChannels: socialFeed,
      }

    case "market_update":
      return {
        compositionId: "MarketUpdateReel",
        needsAvatar: true,   // avatar narrates the stat cards
        needsCharts: true,   // three big chart stat-cards
        needsSlides: false,
        aspect: "square",
        targetChannels: ["instagram", "email"],
      }

    case "cma":
      return {
        compositionId: "CMAReel",
        needsAvatar: false,
        needsCharts: true,   // price trend + comps + DOM + affordability donut
        needsSlides: false,
        aspect: "square",
        targetChannels: ["email", "portal"],
      }

    case "explainer":
      return {
        compositionId: "AgentExplainerReel",
        needsAvatar: true,   // avatar-led educational reel
        needsCharts: false, needsSlides: false,
        aspect: "square",
        targetChannels: socialFeed,
      }

    case "lead_intro":
      // A pre-conversion lead's 1:1 intro reel reuses the avatar-led explainer
      // composition, but it is cut SQUARE for an EMAIL embed (plays inline) — never
      // a social feed. The single email channel keeps it strictly 1:1 (no broadcast).
      return {
        compositionId: "AgentExplainerReel",
        needsAvatar: true,   // the agent's avatar introduces themselves to the lead
        needsCharts: false, needsSlides: false,
        aspect: "square",
        targetChannels: ["email"],
      }

    case "presentation":
      return {
        compositionId: "ListingSectionReel",
        needsAvatar: false, needsCharts: false,
        needsSlides: true,   // narrated slide section, 1920×1080
        aspect: "horizontal",
        targetChannels: ["email", "portal"],
      }

    case "anniversary":
      // EquityReportReel is registered by the sibling agent — referenced by ID
      // string only so the Director never hard-deps the composition module.
      // needsAvatar:true is a PREFERENCE, not a requirement — the composition's
      // own AvatarPIP is OPTIONAL (m218: requires_did_avatar=false) and renders
      // an honest reel with a photo/monogram fallback when there is none.
      // commissionVideo's resolveAvatarRequirement checks the agent's twin
      // readiness (the SAME resolveAgentPresenterMedia check MarketUpdateReel's
      // mandatory avatar lane uses) before actually requesting a D-ID clip —
      // ready twin → avatar-presented equity reel; no twin → the same reel
      // without one. See resolveAvatarRequirement's header for the full ruling.
      return {
        compositionId: "EquityReportReel",
        needsAvatar: true,
        needsCharts: true,   // equity vs purchase price report
        needsSlides: false,
        aspect: "square",
        targetChannels: ["email", "portal"],
      }

    case "testimonial":
      return {
        compositionId: "TestimonialReel",
        needsAvatar: false, needsCharts: false, needsSlides: false,
        aspect: "square",
        targetChannels: socialFeed,
      }

    case "neighborhood":
      return {
        compositionId: "NeighborhoodSpotlightReel",
        needsAvatar: false,
        needsCharts: false, needsSlides: false,
        aspect: "square",
        targetChannels: socialFeed,
      }

    case "photo_walkthrough":
      return {
        compositionId: "PhotoWalkthroughReel",
        needsAvatar: false,  // the photos ARE the video (finish-spec)
        needsCharts: false, needsSlides: false,
        aspect: "square",
        targetChannels: socialFeed,
      }

    case "concept_animation":
      return {
        compositionId: "ExplainerAnimReel",
        needsAvatar: false,  // the animation IS the visual (finish-spec: CHART_REEL, broll none)
        needsCharts: true, needsSlides: false,
        aspect: "square",
        targetChannels: socialFeed,
      }

    case "custom": {
      // Wave 81C — the format comes from the PLAN the archetype rule derived
      // (lib/video/custom-video-archetypes.ts planCustomVideo), never from a
      // hand table here. No plan → no format: fail loudly rather than pick.
      const customPlan = customPlanOf(situation)
      if (!customPlan) throw new Error("custom situation has no facts.customPlan — customPlan it first with planCustomVideo (lib/video/custom-video-archetypes.ts)")
      return {
        compositionId: customPlan.compositionId,
        needsAvatar: customPlan.host === "avatar",
        needsCharts: customPlan.rule.required.includes("chart"),
        needsSlides: false,
        aspect: aspectForChannel(targetChannel),
        targetChannels: [targetChannel],
      }
    }
  }
}

/** The CustomVideoPlan a custom situation carries (facts.customPlan), or null. */
function customPlanOf(situation: VideoSituation): CustomVideoPlan | null {
  const p = situation.facts?.customPlan
  return p && typeof p === "object" && typeof (p as CustomVideoPlan).compositionId === "string" ? (p as CustomVideoPlan) : null
}

// ============================================================================
// SELF-IMPROVING LAYER (pure, optional, backward-compatible)
// ============================================================================

/**
 * selectVideoFormatLearned — a SEPARATE, OPTIONAL learning layer over the expert
 * default. It NEVER replaces selectVideoFormat (the render-just-listed path + the
 * simulator still call plain selectVideoFormat and get the deterministic choice).
 *
 * Given a scored outcomes map (from lib/video/format-learning loadFormatOutcomes /
 * scoreFormatOutcomes), it resolves the default, then asks recommendFormatAdjustment
 * whether REAL per-brokerage outcomes justify overriding it. The gate is honest:
 * thin or tied data → the default is returned UNCHANGED (so passing an empty
 * ScoredFormats is EXACTLY equivalent to selectVideoFormat — the backward-compat
 * contract the simulator asserts).
 *
 * Returns the (possibly overridden) SelectedFormat — same shape selectVideoFormat
 * returns — PLUS the learning provenance so commissionVideo can stamp
 * video_metadata.format_source + the WHY for auditability.
 */
// Module-private since 2026-09-07 — no importer outside this file (lane Q, re-verified on HEAD).
interface LearnedFormat {
  format: SelectedFormat
  /** "default" = expert rule kept; "learned" = a real, gated per-brokerage win. */
  formatSource: "default" | "learned"
  /** The music mood after any learned override (default's mood unless overridden). */
  mood: MusicMood
  /** Human-readable explanation of the choice — rides video_metadata. */
  why: string
}

export function selectVideoFormatLearned(
  situation: VideoSituation,
  scored: ScoredFormats,
): LearnedFormat {
  // The expert default is ALWAYS the starting point and the fallback.
  const def = selectVideoFormat(situation)
  const defaultMood = musicMoodForSituation(situation.kind)

  const rec = recommendFormatAdjustment(
    { kind: videoTypeForSituation(situation.kind), channel: situation.targetChannel },
    scored,
    { compositionId: def.compositionId, mood: defaultMood },
  )

  if (rec.source !== "learned" || rec.compositionId === def.compositionId) {
    // Default kept — identical to selectVideoFormat (backward-compat contract).
    return { format: def, formatSource: "default", mood: defaultMood, why: rec.why }
  }

  // A gated, real win: swap the composition id (+ learned mood) onto the default's
  // flags/aspect/channels. The capability flags stay the default's — the render
  // path re-reads the registry for the chosen composition anyway (commissionVideo
  // step 2), so swapping the id is sufficient and never fabricates a capability.
  return {
    format: { ...def, compositionId: rec.compositionId },
    formatSource: "learned",
    mood: rec.mood,
    why: rec.why,
  }
}

// ============================================================================
// ASSEMBLY SPEC (pure) — the intro + outro STRUCTURE
// ============================================================================

/** The intro the build assembles: brand + agent photo + a hook line. The hook
 *  COPY is generated at runtime (generatePersonaCopy + fallback); the spec only
 *  declares the slots. */
// Module-private since 2026-09-07 — no importer outside this file (lane Q, re-verified on HEAD).
interface IntroSpec {
  /** Brand band shows the brokerage trade name + colors. */
  brand: true
  /** Agent photo card (agents.avatar_image_url at build time). */
  agentPhoto: true
  /** The hook headline slot — copy filled at runtime. */
  hook: { kind: "headline"; fallback: string }
}

/** The outro the build assembles: brand + agent contact + a tracked QR whose
 *  destination is keyed by the video kind (qrDestinationForKind). */
// Module-private since 2026-09-07 — no importer outside this file (lane Q, re-verified on HEAD).
interface OutroSpec {
  brand: true
  /** Agent contact line (name + phone) shown on the outro card. */
  agentContact: true
  /** The QR destination kind the outro encodes — resolved by mintVideoQr. */
  qr: { kind: VideoQrKind }
}

/** The music MOOD the Director assigns a situation. The render coordinator picks a
 *  licensed track tagged with this mood (video_assets.music_mood), VO stays dominant
 *  (music ducked to ~20%). "none" = informational cut, no music. */
/** SENTIMENT-FROM-CONTENT (finish-spec editorial rule): the situation decides
 *  the avatar's performance — celebratory for wins, steady for analysis, warm
 *  by default. Rides generateVideo's expression input, which lib/did maps to
 *  V2 driver_expressions AND the V4 /expressives sentiment_id. */
export function sentimentForSituation(kind: SituationKind): "happy" | "neutral" | "serious" {
  switch (kind) {
    case "just_sold":
    case "testimonial":
    case "anniversary":   return "happy"
    case "market_update":
    case "cma":           return "serious"
    default:              return "neutral"
  }
}

export type MusicMood = "none" | "energetic" | "sophisticated" | "calm" | "upbeat"

// Module-private since 2026-09-07 — no importer outside this file (lane Q, re-verified on HEAD).
interface AssemblySpec {
  intro: IntroSpec
  outro: OutroSpec
  /** The background-music mood for this situation (the coordinator honors it). */
  music: { mood: MusicMood }
}

/**
 * Map a Director SituationKind → the background-music MOOD. The creative-director call:
 * social-proof/celebration → energetic; luxury/new-listing → sophisticated; data/teaching
 * → calm (subtle, never fights narration); lifestyle/community → upbeat. Informational
 * in-house cuts (CMA, presentation) default to "none" — the numbers carry themselves.
 */
export function musicMoodForSituation(kind: SituationKind): MusicMood {
  switch (kind) {
    case "just_sold":
    case "testimonial":   return "energetic"
    case "new_listing":
    case "price_drop":
    case "coming_soon":   return "sophisticated"
    case "photo_walkthrough": return "sophisticated"
    case "open_house":
    case "neighborhood":  return "upbeat"
    case "market_update":
    case "anniversary":
    case "explainer":
    case "concept_animation":  // teaching cut — music must never fight the narration
    case "lead_intro":    return "calm"
    case "custom":        return "calm" // a described video: the bed must never fight whatever it says
    case "cma":
    case "presentation":  return "none"
  }
}

/**
 * Map a Director SituationKind → the VideoQrKind the OUTRO QR resolves. Reuses
 * the existing qr destination taxonomy (lib/video/video-qr): listing kinds →
 * just_listed/just_sold (listing_detail); open_house → open_house (book_meeting);
 * presentation → presentation_chapter (video_avatar_tour); anniversary →
 * anniversary (anniversary_video). Everything else lands on the listing page or
 * (for non-listing kinds) just_listed as the safe default the resolver edits.
 */
export function qrKindForSituation(kind: SituationKind): VideoQrKind {
  switch (kind) {
    case "just_sold":     return "just_sold"
    case "open_house":    return "open_house"
    case "presentation":  return "presentation_chapter"
    case "anniversary":   return "anniversary"
    case "lead_intro":    return "lead_intro"
    case "coming_soon":   return "coming_soon"
    case "market_update": return "market_update"
    case "cma":           return "cma"
    case "explainer":
    // Same teaching destination as the avatar-led explainer — NOT the listing page
    // the default falls back to.
    case "concept_animation": return "explainer"
    case "testimonial":   return "testimonial"
    case "neighborhood":  return "neighborhood"
    case "photo_walkthrough":
    case "new_listing":
    case "price_drop":
    default:              return "just_listed"
  }
}

/** PURE: the outro-QR caption per situation — a short, on-brand scan prompt that matches where the
 *  QR lands (the agent can re-point the target_url in the UI; the caption stays a generic invite). */
function qrCaptionForSituation(kind: SituationKind): string {
  switch (kind) {
    case "just_sold":      return "Scan to list with me"
    case "open_house":     return "Scan to RSVP"
    case "market_update":  return "Scan for the full market report"
    case "cma":            return "Scan for your home value"
    case "explainer":      return "Scan to book a consult"
    case "concept_animation": return "Scan to book a consult"
    case "lead_intro":     return "Scan to book a consult"
    case "presentation":   return "Scan for the full tour"
    case "anniversary":    return "Scan for your equity report"
    case "testimonial":    return "Scan to work with me"
    case "neighborhood":   return "Scan for the neighborhood guide"
    case "photo_walkthrough": return "Scan to step inside"
    case "coming_soon":    return "Scan to see the listing"
    case "new_listing":
    case "price_drop":
    default:               return "Scan to see the listing"
  }
}

/** A deterministic hook fallback per situation — the safe real copy used when
 *  the persona generator is unavailable (tests, gateway down). Never a stub. */
export function defaultHookForSituation(kind: SituationKind): string {
  switch (kind) {
    case "new_listing":   return "Just Listed"
    // PUBLIC (§6) — this is the reel's cover hook, so it speaks the owner's
    // public word; the `price_drop` SituationKind itself is unchanged.
    case "price_drop":    return priceImprovementLabel("badge")
    case "just_sold":     return "Just Sold"
    case "open_house":    return "Open House This Weekend"
    case "coming_soon":   return "Coming Soon"
    case "market_update": return "Your Market This Month"
    case "photo_walkthrough": return "Step Inside"
    case "cma":           return "What Your Home Is Worth"
    case "explainer":     return "What You Should Know"
    case "concept_animation": return "Let Me Show You"
    case "presentation":  return "Your Listing Strategy"
    case "anniversary":   return "A Year In Your Home"
    case "testimonial":   return "What Clients Say"
    case "neighborhood":  return "Inside The Neighborhood"
    case "lead_intro":    return "A Quick Hello"
    case "custom":        return "A Word From Your Agent"
  }
}

// ============================================================================
// HOOK A/B — the "first-3-seconds" engine (pure)
// ============================================================================

/**
 * The angle a hook variant plays. The scroll is won/lost in the first 3 seconds,
 * so the Director drafts 2-3 OPENING hooks per reel — each a DISTINCT angle — and
 * posts them as an organic A/B so the learning loop can crown the winner.
 *
 *   curiosity    — an open loop the viewer must tap to close ("You won't believe…").
 *   social_proof — the crowd already moved ("Buyers are lining up").
 *   urgency      — the window is closing ("Before it's gone").
 *   value        — the concrete payoff up front ("What your home is worth").
 */
// EXPORTED (wave 58) — was module-private (lane Q, 2026-09-07) until
// lib/video/format-learning.ts recommendPreferredAngleForKind needed to hand a
// crowned cross-entity winner back into CommissionExperimentOpts.preferredAngle
// (app/actions/listing-video.ts) — the FIRST real external consumer. See that
// function's header for why this loop needed closing.
export type HookAngle = "curiosity" | "social_proof" | "urgency" | "value"

/** The fixed angle ORDER the A/B draws from — curiosity first (the strongest
 *  scroll-stopper), then social-proof, urgency, value. hookVariants(…, n) takes the
 *  first n. Deterministic so the simulator + idempotency key are stable. */
export const HOOK_ANGLE_ORDER: HookAngle[] = ["curiosity", "social_proof", "urgency", "value"]

/** One drafted hook variant — the angle + its (deterministic-fallback) copy. */
// Module-private since 2026-09-07 — no importer outside this file (lane Q, re-verified on HEAD).
interface HookVariant {
  /** 0-based position in the experiment (variant_index stamped on the row). */
  index: number
  angle: HookAngle
  /** The hook copy — a deterministic, Fair-Housing-safe fallback ≤ a few words.
   *  commissionVideoExperiment re-drafts each through generatePersonaCopy + the gate. */
  hook: string
}

/**
 * Deterministic per-(situation, angle) hook fallbacks. Each is ≤ a few words and
 * Fair-Housing safe (no protected-class / steering language — never "family",
 * "safe", "perfect for", a demographic, or a religion). These are the SAFE REAL
 * defaults used when the persona generator is unavailable (tests, gateway down) —
 * never a stub. The persona generator may personalize within the same angle, but
 * each variant still clears the compliance gate before any render spend.
 */
function hookForAngle(kind: SituationKind, angle: HookAngle): string {
  // A few situations carry an angle-specific line; everything else composes the
  // angle onto the situation's base headline so the angle is always distinct.
  const base = defaultHookForSituation(kind)
  switch (angle) {
    case "curiosity":
      switch (kind) {
        case "new_listing":   return "You Have To See This"
        case "price_drop":    return "The Price Just Changed"
        case "just_sold":     return "Guess What Just Closed"
        case "cma":           return "Your Home's Real Number"
        case "market_update": return "What The Numbers Show"
        case "neighborhood":  return "What's Really Here"
        default:              return `Take A Look: ${base}`
      }
    case "social_proof":
      // WAVE 159 (lane ZV): social proof only from a RECORD the situation itself carries — a closed sale, a client's own
      // words. "Buyers Are Already Asking", "Everyone Wants In Here", "People Are Talking" asserted a crowd nobody had
      // counted (a fabricated result, CLAUDE.md §5; assessVideoAdBeatSheet holds that shape). The angle stays; the claim went.
      switch (kind) {
        case "new_listing":   return "The Details Buyers Check First"
        case "price_drop":    return "What Changed On This Home"
        case "just_sold":     return "Another One Closed"
        case "open_house":    return "Come See It In Person"
        case "testimonial":   return "In Our Client's Own Words"
        case "neighborhood":  return "The Places Worth Knowing Here"
        default:              return `From The Record: ${base}`
      }
    case "urgency":
      switch (kind) {
        case "new_listing":   return "Just Hit The Market"
        case "price_drop":    return "Priced To Move Now"
        case "open_house":    return "This Weekend Only"
        case "coming_soon":   return "Before It's Listed"
        case "just_sold":     return "Off The Market Fast"
        default:              return `Don't Wait: ${base}`
      }
    case "value":
      switch (kind) {
        case "new_listing":   return "Here's What You Get"
        case "cma":           return "What Your Home Is Worth"
        case "market_update": return "Your Market This Month"
    case "photo_walkthrough": return "Step Inside"
        case "explainer":     return "What You Should Know"
        case "anniversary":   return "Your Equity This Year"
        default:              return base
      }
  }
}

/**
 * hookVariants — PURE. Produce n DISTINCT opening-hook angles for a situation, each
 * with a deterministic, Fair-Housing-safe fallback ≤ a few words. n is clamped to
 * 1..4 (the four angles). Variant 0 is always the strongest scroll-stopper
 * (curiosity); the single-hook commissionVideo path is unaffected.
 *
 * Distinctness is guaranteed: if two angles would collapse to the same fallback
 * copy for a situation, the later one is disambiguated so the A/B always tests
 * genuinely different openings. No I/O.
 */
export function hookVariants(situation: VideoSituation, n = 3): HookVariant[] {
  const count = Math.max(1, Math.min(HOOK_ANGLE_ORDER.length, Math.floor(n) || 1))
  const out: HookVariant[] = []
  const seen = new Set<string>()
  for (let i = 0; i < count; i++) {
    const angle = HOOK_ANGLE_ORDER[i]
    let hook = hookForAngle(situation.kind, angle).trim()
    // Distinctness guard — never test two identical openings against each other.
    if (seen.has(hook.toLowerCase())) {
      hook = `${hook} — ${angle.replace(/_/g, " ")}`
    }
    seen.add(hook.toLowerCase())
    out.push({ index: i, angle, hook })
  }
  return out
}

/**
 * assemblySpec — PURE. Given the situation + the resolved format, return the
 * intro/outro STRUCTURE the build will fill. No I/O.
 */
export function assemblySpec(
  situation: VideoSituation,
  _format: SelectedFormat,
): AssemblySpec {
  return {
    intro: {
      brand: true,
      agentPhoto: true,
      hook: { kind: "headline", fallback: defaultHookForSituation(situation.kind) },
    },
    outro: {
      brand: true,
      agentContact: true,
      qr: { kind: qrKindForSituation(situation.kind) },
    },
    music: { mood: musicMoodForSituation(situation.kind) },
  }
}

// ============================================================================
// COMMISSION (live) — stage the ai_video_projects row through the pipeline
// ============================================================================

type AnyClient = ReturnType<typeof createServiceClient>

/** Map a Director SituationKind → the ai_video_projects.video_type CHECK enum. */
/**
 * THE PURPOSE A SITUATION STAGES (wave 80C — 79C's open item). A composition
 * registered with `alsoServes` (lib/video/duration-model.ts) plans as its
 * DEFAULT purpose unless the producer stages `videoPurpose`; the Director
 * never did, so a lead_intro on AgentExplainerReel planned (word window AND
 * body visual) as an `explainer` instead of a `lead_reel`. PURE: the purpose
 * to stage when the situation's purpose differs from the composition's
 * default and the composition is registered to serve it; null otherwise (the
 * default stands, nothing is staged).
 */
export function videoPurposeForSituation(kind: SituationKind, compositionId: string, customPurpose?: VideoPurpose | null): VideoPurpose | null {
  // Wave 81C — a custom situation's purpose is the archetype's base purpose
  // (facts.customPlan.purpose), staged only when the composition alsoServes it.
  const wanted: VideoPurpose | null = kind === "lead_intro" ? "lead_reel" : kind === "custom" ? (customPurpose ?? null) : null
  if (!wanted) return null
  const served = compositionPurposes(compositionId)
  const spec = COMPOSITION_DURATION_RULES[compositionId]
  return spec && spec.purpose !== wanted && served.includes(wanted) ? wanted : null
}

function videoTypeForSituation(kind: SituationKind, situation?: VideoSituation): string {
  switch (kind) {
    // Wave 81C — the archetype names the storable CHECK value (no new literal).
    case "custom":        return (situation && customPlanOf(situation)?.videoType) ?? "social_reel"
    case "new_listing":   return "just_listed"
    case "price_drop":    return "listing_promo"
    case "just_sold":     return "just_sold"
    case "open_house":    return "open_house_promo"
    case "coming_soon":   return "coming_soon"
    case "market_update": return "market_update"
    case "photo_walkthrough": return "listing_promo"
    case "cma":           return "pre_appointment"
    case "explainer":     return "education"
    // Reuses the SAME video_type CHECK value as the avatar-led explainer — this maps
    // to a DB enum, so a new literal here would be rejected by the constraint.
    case "concept_animation": return "education"
    case "lead_intro":    return "education"
    case "presentation":  return "presentation_chapter"
    // m565 — NOT 'memory_video'. That word names a different product (a
    // seller-dictated family history for a 20-year-plus homeowner —
    // lib/video/memory-video-gate.ts). The anniversary/equity moment got its own
    // CHECK value, spelled the way agent_intro_videos.trigger and
    // contacts.home_anniversary already spell it (§6, one vocabulary).
    case "anniversary":   return "home_anniversary"
    case "testimonial":   return "testimonial"
    case "neighborhood":  return "social_reel"
  }
}

/** ai_video_projects.format CHECK-free text — store the aspect the cut targets. */
function formatForAspect(aspect: VideoAspect): string {
  switch (aspect) {
    case "vertical":   return "9:16"
    case "square":     return "1:1"
    case "horizontal": return "16:9"
  }
}

/**
 * resolveAvatarRequirement — ONE resolver (§6) shared by commissionVideo and
 * commissionVideoExperiment for whether THIS commission should actually
 * request a D-ID avatar clip.
 *
 * TWO REGIMES, because remotion_compositions.requires_did_avatar encodes two
 * different things depending on the composition:
 *
 *   MANDATORY (registry row found, requires_did_avatar=true — MarketUpdateReel,
 *   AgentExplainerReel, the presentation slides, TeammateExplainerReel): the
 *   avatar IS the format. Always request one; readiness is checked at RENDER
 *   time by app/api/cron/director-reel-render (resolveAgentPresenterMedia +
 *   the graceful `awaiting_presenter_setup` park) — unchanged by this
 *   resolver, which just returns true and lets that existing gate do its job.
 *
 *   OPTIONAL (requires_did_avatar=false, e.g. EquityReportReel — m218: "the
 *   avatar PIP is OPTIONAL"): the composition renders a complete, honest video
 *   with NO avatar (remotion/EquityReportReel.tsx's avatarVideoUrl null path
 *   falls back to the agent's photo, then a monogram) — so parking the whole
 *   reel on presenter setup would be WRONG here; an anniversary equity update
 *   is a real deliverable with or without a talking head. When the SITUATION
 *   nonetheless PREFERS one (selectVideoFormat's `anniversary` case sets
 *   needsAvatar:true for exactly this), this resolver checks READINESS NOW —
 *   reusing the SAME resolveAgentPresenterMedia readiness check
 *   director-reel-render already runs for the mandatory lanes — and only
 *   requests the avatar clip when the agent's twin is actually ready. No twin
 *   → no request; the composition's own no-avatar fallback is what "falls
 *   back to presenter:none" means for an optional-avatar composition (there is
 *   no per-commission finish-spec to flip; finish-spec's EquityReportReel entry
 *   is `circle_pip` because the capability genuinely exists, not because every
 *   commission uses it).
 *
 * D-ID CONSENT is untouched by this resolver: whichever path ends up
 * requesting the avatar (director-reel-render → lib/did generateVideo) already
 * enforces the 428 consent gate exactly as it does for every mandatory-avatar
 * situation — nothing here weakens or duplicates it.
 */
async function resolveAvatarRequirement(
  format: SelectedFormat,
  registryRequiresAvatar: boolean,
  agentUserId: string,
  brokerageId: string,
): Promise<boolean> {
  if (registryRequiresAvatar) return true
  if (!format.needsAvatar) return false
  try {
    const { resolveAgentPresenterMedia } = await import("@/lib/video/presenter-media")
    const presenter = await resolveAgentPresenterMedia({ agentUserId, brokerageId })
    return presenter.canRender
  } catch {
    // A readiness-check failure is not a reason to fabricate an avatar
    // request the render step would just park anyway — fall back to no-avatar,
    // which this composition already renders honestly.
    return false
  }
}

export interface CommissionOpts {
  brokerageId: string
  /** users.id of the agent. Resolved to the agents.id that
   *  ai_video_projects.agent_id wants before anything is staged. */
  agentUserId: string
  /** Listing this video promotes — drives QR listing_detail + idempotency entity. */
  listingId?: string | null
  /** Contact the video is addressed to (anniversary) — QR + idempotency entity. */
  contactId?: string | null
  /** Pre-conversion LEAD the intro reel is addressed to (lead_intro) — QR +
   *  idempotency entity. A lead has no listing/contact yet, so this keeps each
   *  lead's reel uniquely keyed (without it, lead reels collide on brokerageId).
   *  Also stamped onto video_metadata so the completion publisher routes the
   *  finished reel 1:1 (campaign_orchestrator:lead_outreach_ready) — never social. */
  leadId?: string | null
  /** Campaign id for newsletter-style kinds. */
  campaignId?: string | null
  /** Idempotency DISCRIMINATOR appended to the director_key. By default one commission per
   *  (entity, kind) — but ROTATING content (the ISA's informational follow-up reels, one per
   *  popular keyword/topic) needs each topic to be its own reel for the same contact. Pass the
   *  topic id here → director_key becomes `director:<kind>:<entity>:<discriminator>`, so a new
   *  topic stages a new reel instead of deduping against the prior one. */
  idempotencyDiscriminator?: string | null
  /** Title for the project row (defaults to "<Hook> — <compositionId>"). */
  title?: string | null
  /** Origin for the QR scan/target URLs. */
  origin?: string
  /** Injectable persona-copy generator seam (tests pass () => null for the
   *  deterministic fallback; production routes through the AI gateway). */
  copyGenerator?: import("@/lib/kernel/ai-copy").CopyGenerator
  /** Personalize the hook to a specific person (win-back: their name + situation).
   *  Omitted → the generic "audience" persona (unchanged behavior). */
  persona?: import("@/lib/kernel/ai-copy").CopyPersona
  /** Extra grounded facts the hook copy MAY use (e.g. a win-back's last positive
   *  moment — a home anniversary). Fair-Housing-safe, no fabrication; appended to
   *  the situation facts. Omitted → situation facts only (unchanged behavior). */
  extraFacts?: string[]
  /** MLS-clean cut → the outro carries NO agent QR (mirrors QrOutroBadge).
   *  Wave 81C: DERIVED from `cut` when that is given; kept for the callers
   *  that already pass it (§6 — `mlsClean` is the render flag, `cut` the intent). */
  mlsClean?: boolean
  /**
   * Wave 81C — THE CUT (lib/video/render-cut.ts). "ads" (default) is the
   * posting / ads render with full branding; "mls" is the MLS render of the
   * SAME plan with every branded element stripped, the fair-housing scan
   * required, usage_intent 'mls', its own idempotency row. Refused on a
   * composition with no MLS cut (compositionHasMlsCut).
   */
  cut?: RenderCut
  /**
   * SELF-IMPROVING seam — now ON BY DEFAULT so every Director commission consults the
   * brokerage's REAL video outcomes (qr_scan_events + social engagement). It stays
   * HONEST: selectVideoFormatLearned returns the deterministic expert default unless a
   * competing format clears the sample+margin gate (lib/video/format-learning), so with
   * empty/thin data the choice is byte-identical to the pure default. Pass `false` to
   * FREEZE the expert default (no DB read); pass a ScoredFormats to inject a precomputed
   * map (tests). The chosen source + WHY are stamped onto video_metadata for audit.
   */
  formatLearning?: boolean | ScoredFormats
  /**
   * Wave 86 (lane 86B) — the commission was made by an AUTONOMOUS path (the topic
   * runner, a manager signal, a cron play) rather than a person. Recorded on the
   * video meter's usage_events row; the tier meter never blocks it (only a tier
   * that explicitly excludes video is refused — lib/video/video-metering.ts).
   */
  autonomous?: boolean
  /**
   * Wave 87 (lane 87D) — the FULL narration a human already approved
   * (lib/video/render-from-approval.ts). It becomes the row's script_content,
   * which is what director-reel-render hands D-ID to SPEAK (and what the
   * voiceover path synthesizes). Omitted → the gated hook line, as before (the
   * situational reels speak their hook).
   */
  spokenScript?: string | null
  /** Wave 87 — the meter's feature label (default video_director / video_director_autonomous). */
  meterFeature?: string | null
  /** Wave 87 — advisory compliance findings persisted on the staged row
   *  (compliance_violations), the way the topic runner records them. Warnings
   *  pass through (§5); they never block. */
  complianceWarnings?: string[] | null
  /** Wave 87 — provenance merged UNDER the Director's own video_metadata keys
   *  (never over director_key / composition_id / render_cut). */
  extraMetadata?: Record<string, unknown> | null
}

// Module-private since 2026-09-07 — no importer outside this file (lane Q, re-verified on HEAD).
interface CommissionResult {
  ok: boolean
  status: "staged" | "already_staged" | "blocked" | "failed"
  videoProjectId?: string
  compositionId?: string
  reason?: string
  violations?: string[]
  /** Wave 84A — what the plan wanted, what the buckets had, what was created,
   *  what degraded and why (lib/video/plan-asset-readiness.ts). Also stamped on
   *  the row at video_metadata.asset_readiness. */
  assetReadiness?: import("@/lib/video/plan-asset-readiness").AssetReadinessStamp
}

/**
 * commissionVideo — resolve format → mint outro QR → draft+gate the hook →
 * STAGE a real ai_video_projects row carrying the selected compositionId +
 * bookend flags + intro/outro/QR input props. Idempotent per (entity, kind).
 * Compliance-gated, NEVER auto-publishes (approval_status='pending_review').
 *
 * The existing render crons + concatIntroOutro carry it from here.
 */
export async function commissionVideo(
  situation: VideoSituation,
  opts: CommissionOpts,
  client?: AnyClient,
): Promise<CommissionResult> {
  if (!opts.brokerageId || !opts.agentUserId) {
    return { ok: false, status: "failed", reason: "brokerageId + agentUserId required" }
  }

  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc: AnyClient = client ?? createServiceClient()

  // 0. Identity before spend. ai_video_projects.agent_id is a NOT NULL FK to
  //    agents(id). The CLIENT-AGNOSTIC resolver, not agent-identity-resolver:
  //    this module is deliberately not server-only (the simulator imports the
  //    pure selectors), so it must resolve through whatever client it was handed
  //    — including the injected test client. Refuse before minting QRs or
  //    burning gateway tokens on a hook nobody can own.
  const { resolveAgentIdInBrokerage } = await import("@/lib/kernel/agent-identity")
  const directorAgentId = await resolveAgentIdInBrokerage(svc, opts.agentUserId, opts.brokerageId)
  if (!directorAgentId) {
    return { ok: false, status: "failed", reason: "no agent profile for this user in this brokerage" }
  }

  // THE VIDEO GATE IS A METER (wave 86, owner answer 4 — lib/video/video-metering.ts):
  // refused ONLY when the tier explicitly excludes video (allowance 0), before any
  // spend; everything else — overage included, autonomous included — is served and
  // counted when the row lands (below).
  const { gateVideoCreation, meterVideoCreation } = await import("@/lib/video/video-metering")
  const videoMeter = await gateVideoCreation({ brokerageId: opts.brokerageId, plannedSeconds: null })
  if (!videoMeter.allowed) {
    return { ok: false, status: "blocked", reason: videoMeter.reason, violations: ["video_excluded_by_tier"] }
  }

  // BRAND VOICE (§1/§6, wave 60E — survivor lib/ai-isa/brand-voice-prompt.ts:73
  // loadBrandVoicePrompt). The hook line drafted below ran with NO brand-voice
  // input at all — generatePersonaCopy's persona carried a tone only when a
  // caller happened to pass opts.persona.tone — and the row always wrote
  // brand_voice_context: {}, a column with a writer but no real value. Loaded
  // once here, best-effort: a cascade outage never blocks a commission, the
  // hook simply falls back to the untuned tone it always used.
  const { loadBrandVoicePrompt, brandVoiceContextForVideo } = await import("@/lib/ai-isa/brand-voice-prompt")
  const brandVoice = await loadBrandVoicePrompt({
    brokerageId: opts.brokerageId,
    agentId: directorAgentId,
    managerKey: "asset_manager",
  }).catch(() => null)
  const brandVoiceContext = brandVoice
    ? brandVoiceContextForVideo(brandVoice)
    : { tone: null, formalityLevel: null, prohibitedWords: [], preferredWords: [], tagline: null, assistantName: "Your AI Assistant", source: "loadBrandVoicePrompt" as const }

  // 1. Resolve the format + assembly structure (pure).
  //    Learning is ON BY DEFAULT: we consult the SELF-IMPROVING layer, which still
  //    returns the expert default unless REAL per-brokerage outcomes clear the
  //    sample+margin gate (so empty/thin data === the pure default). Pass
  //    formatLearning:false to FREEZE the default (no DB read). The chosen source +
  //    WHY are stamped onto video_metadata for auditability.
  let format = selectVideoFormat(situation)
  let formatSource: "default" | "learned" = "default"
  let formatWhy = "Expert default (learning consulted; not enough data to override)."
  let learnedMood: MusicMood | null = null
  if (opts.formatLearning !== false) {
    try {
      let scored: ScoredFormats
      if (opts.formatLearning && opts.formatLearning !== true) {
        scored = opts.formatLearning // injected precomputed map (tests)
      } else {
        const { loadFormatOutcomes } = await import("@/lib/video/format-learning")
        scored = await loadFormatOutcomes(opts.brokerageId, svc)
      }
      const learned = selectVideoFormatLearned(situation, scored)
      format = learned.format
      formatSource = learned.formatSource
      formatWhy = learned.why
      if (learned.formatSource === "learned") learnedMood = learned.mood
    } catch (e) {
      // Learning is an enhancement, never a gate — fall back to the expert default.
      formatWhy = "Expert default (format-learning read failed; default kept)."
      console.warn("[video-director] format-learning consult failed; using default:", (e as Error).message)
    }
  } else {
    formatWhy = "Expert default (learning disabled for this commission)."
  }
  const spec = assemblySpec(situation, format)
  // THE FINISH SPEC, CONSULTED (wired 2026-09-03). lib/video/finish-spec.ts is
  // the owner's one definition of which category gets which stitching; until
  // now it was asserted against the registry in CI and read by nothing at
  // runtime, so the QR was minted for compositions the spec says carry none
  // (TeammateExplainerReel bakes its own; internal report shows skip it) and a
  // music mood was staged for narrated slide decks the spec keeps silent.
  // Wave 81C — THE CUT. The finish is refined by the cut (the MLS cut drops
  // the brand bookends, the tracked QR and the branded share card; keeps the
  // licensed music bed, the captions and the b-roll). A composition with no
  // MLS cut refuses one BEFORE any spend — registry-derived, never a list.
  const cut: RenderCut = opts.cut ?? "ads"
  if (cut === "mls" && !compositionHasMlsCut(format.compositionId)) {
    return {
      ok: false, status: "blocked", compositionId: format.compositionId,
      reason: `${format.compositionId} has no MLS cut — only presenter-less property compositions (lib/video/render-cut.ts compositionHasMlsCut) render one`,
      violations: ["mls_cut_unavailable"],
    }
  }
  const mlsClean = cut === "mls" || (opts.mlsClean ?? false)
  const finish = finishForCut(finishForVideo(format.compositionId), cut)

  // 2. Read the composition's capabilities from the registry (source of truth).
  //    When the row is absent (e.g. EquityReportReel mid-registration by the
  //    sibling agent) we fall back to the FINISH SPEC's bookend decision, so
  //    never hard-deps any single composition existing yet.
  //
  // TOMBSTONE (§1.3, 2026-09-03): `requiresVoiceover` DELETED from both this
  // function and commissionVideoExperiment. It was seeded from
  // `format.needsAvatar || format.needsCharts`, overwritten from the row's
  // `requires_voiceover`, and then read by NOTHING — no local, no
  // video_metadata key, no provider_metadata key (the experiment twin had to
  // write `void requiresVoiceover` to keep tsc quiet, which is the shape of a
  // value nobody wants). It was also a read with NO CODE WRITER: the whole tree
  // writes `remotion_compositions.requires_voiceover` only from migration SQL
  // (m168's hand-seeded guess, corrected by m601), so this was the Director
  // consulting a hand-seeded mirror and discarding the answer.
  //
  // THE SURVIVOR, which supplies the same fact and is what every live decision
  // already uses: lib/remotion/content-contract.ts `consumesVoiceover` (does
  // this composition render <Audio src={voiceoverUrl}>?) and `stagesVoiceover`
  // (…and do THESE props carry one?). Read by lib/remotion/render-coordinator.ts
  // and lib/agents/asset-manager-actions.ts to stamp `used_voiceover`; the
  // column is that set's live mirror (m601), never its source. Nothing was
  // ported: the deleted variable held no value the survivor lacks.
  //
  // If the Director ever needs to know, the call is
  // `consumesVoiceover(format.compositionId)` — pure, no registry round-trip.
  let supportsBookends = finish.bookends
  let registryRequiresAvatar = format.needsAvatar
  try {
    const { getComposition } = await import("@/lib/remotion/registry")
    const comp = await getComposition(format.compositionId)
    if (comp) {
      supportsBookends = comp.supports_bookends
      registryRequiresAvatar = comp.requires_did_avatar
    }
  } catch { /* registry read is best-effort — the format flags are the fallback */ }
  // resolveAvatarRequirement (§6, one resolver shared with commissionVideoExperiment):
  // MANDATORY compositions (registry requires_did_avatar=true) always request
  // one — render-time readiness is director-reel-render's job, unchanged.
  // OPTIONAL compositions the SITUATION nonetheless prefers (EquityReportReel
  // via anniversary's needsAvatar:true) only request one when the agent's twin
  // is actually ready right now — reusing the same readiness check.
  let requiresAvatar = await resolveAvatarRequirement(format, registryRequiresAvatar, opts.agentUserId, opts.brokerageId)
  if (stagedPresenterOf(situation).presenter?.mode === "ai_stock") requiresAvatar = registryRequiresAvatar || format.needsAvatar // lane VT: a stock presenter needs no twin

  // 3. Idempotency key — one commission per (entity, situation kind). The entity
  //    is the listing (most kinds), then the contact (anniversary), then the
  //    campaign, then the brokerage. Stamped into video_metadata.director_key so a
  //    re-run for the same situation reuses the staged row instead of duplicating.
  const entity = opts.listingId ?? opts.contactId ?? opts.leadId ?? opts.campaignId ?? opts.brokerageId
  // The MLS cut is its OWN row (cut:mls) beside the ads cut of the same plan.
  const directorKey = `director:${situation.kind}:${entity}${opts.idempotencyDiscriminator ? `:${opts.idempotencyDiscriminator}` : ""}${cut === "mls" ? `:${cutDiscriminator(cut)}` : ""}`

  const { data: existing } = await svc
    .from("ai_video_projects")
    .select("id")
    .eq("brokerage_id", opts.brokerageId)
    .eq("video_metadata->>director_key", directorKey)
    .maybeSingle()
  if (existing?.id) {
    return {
      ok: true, status: "already_staged",
      videoProjectId: (existing as { id: string }).id,
      compositionId: format.compositionId,
      reason: "a commission already exists for this (entity, kind)",
    }
  }

  // 4. Mint the OUTRO QR (idempotent per entity×kind; null = render without QR).
  //    Skipped on MLS-clean cuts (a tracked agent QR is branding) and on
  //    compositions whose finish spec carries no QR — minting one there filed a
  //    qr_codes row the reel never rendered.
  let qr: import("@/lib/video/video-qr").MintedVideoQr | null = null
  if (!mlsClean && finish.qr) {
    try {
      const { mintVideoQr } = await import("@/lib/video/video-qr")
      qr = await mintVideoQr({
        brokerageId: opts.brokerageId,
        agentUserId: opts.agentUserId,
        kind: spec.outro.qr.kind,
        listingId: opts.listingId ?? null,
        contactId: opts.contactId ?? null,
        leadId: opts.leadId ?? null,
        campaignId: opts.campaignId ?? null,
        origin: opts.origin,
      }, svc)
    } catch { /* a video must still render without a QR */ }
  }

  // 5. Draft + GATE the hook line BEFORE any render spend. generatePersonaCopy
  //    (with the deterministic fallback) drafts; runWithComplianceRedraft runs
  //    evaluateOutbound and re-prompts once on violations.
  const fallbackHook = spec.intro.hook.fallback
  let hookLine = fallbackHook
  let complianceStatus: "passed" | "failed" = "passed"
  let violations: string[] = []
  // Declared OUTSIDE the try: the same bounded fact set is stamped onto
  // video_metadata.facts below so the eval harness can ground-check the reel.
  const facts = [...factStrings(situation, fallbackHook), ...(opts.extraFacts ?? [])]
  try {
    const { generatePersonaCopy } = await import("@/lib/kernel/ai-copy")
    const { runWithComplianceRedraft } = await import("@/lib/kernel/compliance-redraft")
    const { evaluateOutbound } = await import("@/lib/kernel/compliance")
    // REALISM (lane 76D): the hook line IS the spoken narration on every
    // avatar-led Director format (script_content: hookLine), so it gets the
    // SAME AI-tell scan every other spoken script gets, folded into the SAME
    // one-redraft gate (§6). Every deterministic fallback hook in
    // VIDEO_FINISH_SPEC was probed tell-free before this was wired, so the
    // fallback path can never be refused by it.
    const { scanForAiTells } = await import("@/lib/video/realism-profile")
    // Wave 91 (lane 91E): the persona is the SITUATION's audience (director-
    // content.ts audienceFor — the survivor the explainer author already reads),
    // never the placeholder "audience"; the hook rule rides as directives.
    const { audienceFor, directorHookDirectives } = await import("@/lib/video/director-content")

    const result = await runWithComplianceRedraft({
      draft: async ({ violations: priorViolations }) => {
        const draft = await generatePersonaCopy(
          {
            goal: `a ${situation.kind.replace(/_/g, " ")} video hook headline${priorViolations.length ? ` (rewrite to clear: ${priorViolations.join("; ")})` : ""}`,
            facts,
            channel: situation.targetChannel,
            // Cascade tone is the default; an explicit opts.persona.tone still wins.
            persona: opts.persona
              ? { ...opts.persona, tone: opts.persona.tone ?? brandVoice?.tone ?? undefined }
              : { audience: audienceFor(situation.kind), tone: brandVoice?.tone ?? undefined },
            words: 8,
            directives: directorHookDirectives(),
            // WAVE 151 (lane 151I): the sender's versioned voice brief the cascade compiled conditions the hook's FIRST draft.
            senderVoice: brandVoice?.voiceBrief ?? null,
          },
          { body: fallbackHook },
          { generator: opts.copyGenerator },
        )
        return (draft.body || fallbackHook).trim()
      },
      gate: async (s) => {
        const r = await evaluateOutbound({
          actorContext: { brokerageId: opts.brokerageId, userId: opts.agentUserId, role: "system" },
          journeyType: "seller",
          persona: "other",
          messageType: "social",
          content: s,
        }, { client: svc }) // 86C: sessionless — the tenant's brand voice + audit row on the service client
        const tells = scanForAiTells(s)
        return { allowed: r.allowed && tells.length === 0, violations: [...r.violations, ...tells] }
      },
    })
    if (result.ok) {
      hookLine = result.script
    } else {
      complianceStatus = "failed"
      violations = result.violations
    }
  } catch {
    // Gate unreachable (no creds / offline) — keep the deterministic fallback
    // hook and mark not-yet-evaluated so the render cron's gate is authoritative.
    complianceStatus = "passed"
  }

  if (complianceStatus === "failed") {
    return {
      ok: false, status: "blocked",
      compositionId: format.compositionId,
      reason: "hook failed the compliance gate on both attempts",
      violations,
    }
  }

  // 5b. TOMBSTONE (wave 92, lane 92E): the b-roll pick that stood here ran on
  //     `format.needsBroll` BEFORE the content was resolved — so it could not know
  //     how many photos the listing had, which is the one fact the listing verdict
  //     turns on. It MOVED to 6e″ below (after resolveDirectorContentProps), where
  //     directorBrollDecision asks THE rule (brollBenefit) over the staged content.
  //     The pick itself — pickBrollClips over the agents.id cascade — is unchanged.
  let brollClips: import("@/lib/video/broll-picker").PickedBrollClip[] = []
  let brollSourcedCount = 0
  let brollSourcedScope: string | null = null
  const pickStockBroll = async (): Promise<void> => {
    try {
      const { pickBrollClips } = await import("@/lib/video/broll-picker")
      const picked = await pickBrollClips(
        {
          brokerageId: opts.brokerageId,
          // The Director renders for the agent's personal brand — agent scope
          // inherits team + brokerage b_roll via the cascade.
          // Wave 84A — agents.id, NOT users.id: video_assets scopes an agent
          // row by agents.id (lib/identity/policy-scope.ts agentScopeId) and
          // the picker resolves the team via agents.id, so the users.id this
          // passed before matched neither tier (CLAUDE.md §3: agents.id and
          // users.id are disjoint) — only brokerage-scoped b-roll was ever found.
          scopeType:   "agent",
          scopeId:     directorAgentId,
        },
        svc,
      )
      brollClips        = picked.clips
      brollSourcedCount = picked.sourcedCount
      brollSourcedScope = picked.sourcedScope
    } catch (e) {
      // B-roll is an enhancement, never a gate — the render still ships without it.
      console.warn("[video-director] b-roll pick failed; staging without B-roll:", (e as Error).message)
    }
  }

  // 6. Build the composition input props carrying the intro + outro + QR.
  const introProps = {
    brand: true,
    hook: hookLine,
    agentPhotoSlot: "agents.avatar_image_url",
  }
  const outroProps = {
    brand: true,
    agentContact: true,
    qrCodeDataUrl: qr?.qrCodeDataUrl ?? null,
    qrDestinationType: qr?.destinationType ?? null,
    qrSlug: qr?.slug ?? null,
    mlsClean,
  }

  // The effective music mood: the learned override when the gate fired, else the
  // expert default from the assembly spec.
  const effectiveMood: MusicMood = learnedMood ?? spec.music.mood

  const videoMetadata = {
    director_key: directorKey,
    // Wave 81C — which cut this row IS (lib/video/render-cut.ts); the ads and
    // MLS rows of one plan share director_key up to the cut discriminator.
    render_cut: cut,
    // The situation that produced this reel — stamped so the autonomous repurpose loop can
    // replay it for platform-short VARIANTS (same kind/tier/entity, a different target channel).
    situation: { kind: situation.kind, tier: situation.tier, target_channel: situation.targetChannel },
    // THE SENTIMENT FLYWHEEL'S DATA FOUNDATION: the performance this video was
    // commissioned with (sentimentForSituation — celebratory/steady/warm). You
    // can't learn what you don't record: outcome-learning reads this to ask
    // "do happy just-solds outperform neutral ones for THIS brokerage?" the
    // same way format-learning reads composition_id today.
    sentiment: sentimentForSituation(situation.kind),
    composition_id: format.compositionId,
    supports_bookends: supportsBookends,
    needs_avatar: requiresAvatar, ...stagedPresenterOf(situation), // lane VT: WHO is on camera (a described video's twin or AI stock presenter)
    needs_charts: format.needsCharts,
    needs_slides: format.needsSlides,
    aspect: format.aspect,
    target_channels: format.targetChannels,
    intro: introProps,
    outro: outroProps,
    // null when the finish spec keeps this composition silent (narrated slide
    // decks, the teammate explainer) — the coordinator then mixes no bed.
    music_mood: finish.music ? effectiveMood : null,
    qr_code_id: qr?.qrCodeId ?? null,
    requested_via: "asset_manager",
    // THE BOUNDED FACT SET (stamped 2026-09-03) — the ONLY facts the hook was
    // allowed to assert. lib/agents/manager-outbound-eval.ts
    // evalBrokerageDirectorReels reads it so the Director eval harness can
    // ground-check a staged reel's numbers/addresses instead of judging
    // superlatives alone.
    facts,
    // Lead-addressed intro reel: stamp the lead + audience so the completion publisher
    // (lib/kernel/video-coordination) routes the finished reel 1:1 to the Campaign
    // Orchestrator (campaign_orchestrator:lead_outreach_ready) instead of a SOCIAL
    // broadcast — a personalized lead reel is never posted publicly.
    ...(opts.leadId ? { lead_id: opts.leadId, audience: "lead" as const } : {}),
    // SELF-IMPROVING provenance — "default" or a gated "learned" pick + the WHY,
    // so the format choice is auditable on the row itself.
    format_source: formatSource,
    format_why: formatWhy,
    // B-roll the Director sourced from the scope cascade — stamped at the insert
    // (wave 92: the pick now runs after the content is known, 6e″ below).
  }

  // 6b. THE CONTENT. Everything above this line is CHROME — the bookends, the
  //     tracked QR, the music mood, the b-roll. None of it is what the video
  //     SAYS. The staged props used to stop there, and Remotion merges input
  //     props over each composition's Studio defaults, so the unsupplied half
  //     did not render blank: the equity reel reported $600,000 against
  //     $500,000 paid, the listing reel advertised 123 Main Street at $625,000,
  //     the testimonial published a five-star review from a client who does not
  //     exist. The callers were already handing over real facts (equity-trigger
  //     passes a RentCast valuation and the closed transaction's basis price;
  //     video-plays passes a real agent_reviews row) — the Director read them
  //     only for the hook's fact list and dropped them here.
  const { resolveDirectorContentProps } = await import("@/lib/video/director-content")
  const contentProps = await resolveDirectorContentProps(svc, situation, format.compositionId, {
    brokerageId: opts.brokerageId,
    agentUserId: opts.agentUserId,
    listingId: opts.listingId ?? null,
    contactId: opts.contactId ?? null,
    hookLine,
  })

  // 6c. REFUSE rather than fabricate. A commission whose composition still has
  //     unsupplied content props would render the Studio sample data as this
  //     client's facts. Blocked here rather than at render time so the manager
  //     sees WHICH facts could not be established, and no queue row, no render
  //     spend and no delivery is created. render-composition enforces the same
  //     contract as the backstop for every producer that does not come through
  //     the Director.
  const { missingContentProps, describeMissingContent } = await import("@/lib/remotion/content-contract")
  const missing = missingContentProps(format.compositionId, contentProps)
  if (missing.length > 0) {
    return {
      ok: false, status: "blocked",
      compositionId: format.compositionId,
      reason: describeMissingContent(format.compositionId, missing),
      violations: missing.map((m) => `content_prop_missing:${m}`),
    }
  }

  // 6d. THE COMPANION SHARE CARD (§1.2 — the other half of the thumbnail
  //     contract). Every composition the Director commissions declares a
  //     thumbnail_composition_id, so render-composition renders a VideoCoverThumb
  //     still beside the video and that PNG becomes thumbnail_url — the og:image
  //     and the player poster on /v/[slug]. The Director staged no
  //     thumbnail_props, so the card was completed from the composition's Studio
  //     fixture: a fabricated address and price as the share image of a real
  //     client's video. The backstop now SKIPS such a card instead of publishing
  //     it, which is correct and leaves the reel with no share image at all —
  //     so the facts are staged HERE, where they already exist. Nothing is
  //     authored: the two lines are re-read from contentProps (resolved from
  //     live rows above) and the seoHint is cut verbatim from the gated hook.
  //     A refusal is a LOG, never a block: a video with no share image is a
  //     degraded preview; a video that cannot be made is a missing deliverable,
  //     and these are not the same failure.
  //
  //     ONE SPELLING of the audience rule (§6) — the row's audience_type below
  //     reads this same const instead of restating the condition.
  const audienceType: "customer_facing" | "in_house" =
    situation.kind === "cma" || situation.kind === "presentation" ? "in_house" : "customer_facing"
  const { directorShareCard } = await import("@/lib/video/director-content")
  const share = directorShareCard(format.compositionId, contentProps, { hookLine, audienceType })
  if (share.skipReason) {
    console.warn(`[video-director] no companion share card for ${format.compositionId} — ${share.skipReason}`)
  }

  // 6e. THE BODY VISUAL (wave 79C — owner: "nowhere do we discuss what to use
  //     in the body if not a full avatar"). What is ON SCREEN per script
  //     segment is a registry rule, not a composition's private habit:
  //     lib/video/body-visual-model.ts cuts the narration into the purpose's
  //     arc, tiles the duration-model body by spoken words, and picks each
  //     segment's treatment (full avatar / PiP / b-roll / photos / screenshots
  //     / kinetic text / chart / brand card) from what the purpose allows, the
  //     composition can render, the host permits and the assets on hand. The
  //     plan rides input_props.bodyVisualPlan; the composition re-fits it to
  //     the duration it renders at. A composition with no rule FAILS LOUDLY —
  //     blocked like a missing content prop, never rendered unplanned.
  // 6d. TOMBSTONE (§1.3, wave 83C — owner verbatim: "zestimate is marketing
  //     campaigns strictly"). The 80D step that staged the tenant's approved
  //     `use:product_video` stills into ANY screenshot-treatment video is
  //     deleted: every tenant still is a Zillow/Zestimate page and a Zestimate
  //     may appear only inside its own marketing campaign. That campaign's
  //     video still gets its approved still — app/actions/creative-playbooks.ts
  //     installCreativePlaybook → createPlaybookVideo({ screenshotUrls }) — so
  //     nothing campaign-bound is lost; the director stages no tenant still.
  //     WAVE 80C — PLAN BEFORE SEND. The plan is cut under the tenant's LIVE
  //     learned rule overrides (lib/video/body-visual-rule-ledger.ts), the
  //     situation's own purpose is staged when the composition alsoServes it
  //     (videoPurposeForSituation — a lead_intro is a lead_reel, not an
  //     explainer), and the ONE dispatch gate (gateVisualPlanForDispatch)
  //     runs BEFORE the row that the render cron and the D-ID poller act on
  //     is written: a segment with no asset behind it, b-roll on a no-b-roll
  //     format, or a treatment the purpose disallows BLOCKS the commission.
  // The plan is staged and gated INSIDE readyVisualPlanForDispatch (6e′ below)
  // through the same stageBodyVisualPlan / gateVisualPlanForDispatch survivors.
  const { bodyVisualStamp } = await import("@/lib/video/body-visual-model")
  const { loadBodyVisualRuleOverrides } = await import("@/lib/video/body-visual-rule-ledger")
  const visualOverrides = await loadBodyVisualRuleOverrides(opts.brokerageId, svc)
  const stagedPurpose = videoPurposeForSituation(situation.kind, format.compositionId, customPlanOf(situation)?.purpose ?? null)
  const narrationForVisual = (["narrationScript", "narration", "captionScript"] as const)
    .map((k) => (contentProps as Record<string, unknown>)[k])
    .find((v): v is string => typeof v === "string" && v.trim().length > 0) ?? hookLine
  // Wave 81C — THE MLS CUT REQUIRES THE FAIR-HOUSING SCAN TO PASS. The ads cut
  // already rides the compliance-first author + evaluateOutbound on the hook;
  // the MLS cut is syndicated listing content (NAR 7.9), so the narration it
  // speaks and captions is scanned here and a RED FLAG blocks the row — the
  // same detector the studio's post-check uses (lib/video/script-compliance.ts),
  // never a second spelling.
  if (cut === "mls") {
    const { detectFairHousingRedFlags } = await import("@/lib/video/script-compliance")
    const redFlags = detectFairHousingRedFlags(narrationForVisual, "seller")
    if (redFlags.length > 0) {
      return {
        ok: false, status: "blocked", compositionId: format.compositionId,
        reason: `the MLS cut's narration failed the fair-housing scan: ${redFlags.join("; ")}`,
        violations: ["mls_cut_fair_housing", ...redFlags],
      }
    }
  }
  // 6e″. B-ROLL WHEN BENEFICIAL (wave 92, lane 92E — owner: "we should be using
  //      broll when appropriate or benefinical"). The pick is THE rule over the
  //      content now staged (directorBrollDecision → brollBenefit): footage only
  //      where it fills a narration gap the composition can actually render, never
  //      stock on the MLS cut. The Director's b-roll comes from the stock library
  //      (pickBrollClips) — the verdict-aware planner is told it is not the home's
  //      own media.
  const brollDecision = directorBrollDecision({
    compositionId: format.compositionId, purpose: stagedPurpose, props: contentProps as Record<string, unknown>,
    avatarClip: requiresAvatar, cut,
  })
  const brollWanted = brollDecision.beneficial && brollDecision.renders
  if (brollWanted) await pickStockBroll()
  const visualProps: Record<string, unknown> = {
    ...contentProps,
    ...(stagedPurpose ? { videoPurpose: stagedPurpose } : {}),
    ...(brollWanted ? { brollClips, brollSource: "stock" } : {}),
  }
  // 6e′. WAVE 84A — READ THE PLAN, CHECK THE BUCKETS, CREATE WHAT IS MISSING
  //      (owner verbatim: "autonomous videos need to read the plan and create
  //      whatever assets that are needed, first check the buckets to see if
  //      assets are there."). lib/video/plan-asset-readiness.ts cuts the plan
  //      the PURPOSE wants, reads each segment's asset need, reuses what the
  //      tenant's buckets already hold (listing_media, the marketing_assets
  //      library, video_assets stock/b-roll/music, the OS stills — and, for a
  //      CAMPAIGN video only, the tenant's approved Zestimate still admitted by
  //      the ONE screenshot use rule — lane 84B, screenshotUseAllowed(
  //      "zillow_zestimate", "campaign_video")), creates only what is honest to
  //      create (booked on ai_tool_usage, captured into the library), re-stages
  //      from the real props, records every segment that had to fall to
  //      another treatment and WHY, and runs the SAME dispatch gate. This is
  //      also the restored 80D still staging, narrowed to campaign videos
  //      (83C's tombstone above stands for every other video).
  const { readyVisualPlanForDispatch } = await import("@/lib/video/plan-asset-readiness")
  const readiness = await readyVisualPlanForDispatch({
    svc,
    compositionId: format.compositionId,
    props: visualProps,
    avatarClip: requiresAvatar,
    script: narrationForVisual,
    overrides: visualOverrides,
    ctx: {
      brokerageId: opts.brokerageId, agentId: directorAgentId, agentUserId: opts.agentUserId,
      listingId: opts.listingId ?? null, campaignId: opts.campaignId ?? null, cut,
      address: stillAddressOf(contentProps),
      subject: (typeof situation.facts?.goal === "string" ? situation.facts.goal : null) ?? hookLine,
      musicMood: finish.music ? effectiveMood : null,
    },
  })
  if (!readiness.ok) {
    return {
      ok: false, status: "blocked",
      compositionId: format.compositionId,
      reason: readiness.reason,
      violations: readiness.violations,
      assetReadiness: readiness.stamp,
    }
  }
  const visual = { ok: true as const, plan: readiness.plan }
  // Everything the readiness pass reused or created rides the staged props
  // under the key the composition reads (imageUrls / screenshotUrls / brollClips).
  const readyPatch = readiness.propsPatch
  const stagedBroll = Array.isArray(readyPatch.brollClips) ? (readyPatch.brollClips as typeof brollClips) : brollClips

  // The ads cut's props — the ONE plan. The MLS cut is DERIVED from these
  // below (mlsCutProps), never staged from a second resolver.
  const providerMetadataAds = {
    composition_id: format.compositionId,
    // music_mood rides input_props so buildRenderIntent threads it to the
    // coordinator's mood-matched music pick. brollClips rides input_props so the
    // render path feeds the composition's brollClips prop the real clips.
    input_props: {
      ...contentProps,
      // Wave 84A — the assets the readiness pass reused / created (6e′).
      ...readyPatch,
      // The per-segment screen plan (6e) — segments, treatments, b-roll /
      // photo / screenshot windows, caption window, music duck, avatar share.
      bodyVisualPlan: visual.plan,
      // Wave 80C — the purpose this reel is planned under (alsoServes), so
      // Root.tsx's calculateMetadata and the composition read the same rule.
      ...(stagedPurpose ? { videoPurpose: stagedPurpose } : {}),
      // Rides under the ONE key render-decision.ts resolveThumbnailProps reads,
      // which is also where lib/geo/video-landing.ts seoHintFromRenderProps
      // reads the hint back for the landing page's og:description. Absent when
      // the card was refused — an absent key is what makes the backstop skip.
      ...(share.card ? { thumbnail_props: share.card } : {}),
      intro: introProps,
      outro: outroProps,
      // FLAT outro-QR props — the compositions read qrCodeDataUrl/qrCaption/mlsClean at the TOP level
      // (QrOutroBadge), not under `outro`. Staging them flat is what makes the tracked QR actually
      // render on a Director-commissioned reel (the nested outro alone never reached the badge).
      qrCodeDataUrl: qr?.qrCodeDataUrl ?? null,
      qrCaption: qrCaptionForSituation(situation.kind),
      mlsClean,
      renderCut: cut,
      music_mood: finish.music ? effectiveMood : null,
      ...(brollWanted || stagedBroll.length > 0 ? { brollClips: stagedBroll, brollSource: readyPatch.brollSource ?? "stock" } : {}),
    },
  }
  // Wave 81C — THE MLS CUT: the same props with every branded element
  // stripped (lib/video/render-cut.ts MLS_CUT_STRIP), then PROVEN clean before
  // the row exists. A branded element that survives the strip is a bug in the
  // strip list, and it blocks — it never reaches the MLS field.
  let providerMetadata: Record<string, unknown> = providerMetadataAds
  if (cut === "mls") {
    const derived = mlsCutProps(providerMetadataAds.input_props as Record<string, unknown>)
    const clean = assertMlsCutClean(derived.props)
    if (!clean.ok) {
      return {
        ok: false, status: "blocked", compositionId: format.compositionId,
        reason: clean.reason,
        violations: ["mls_cut_branded", ...clean.found],
      }
    }
    providerMetadata = { ...providerMetadataAds, input_props: derived.props, render_cut: cut, mls_stripped: derived.stripped }
  }

  // 7. STAGE the row — mirrors createVideoProject's shape, compliance-gated,
  //    NEVER auto-publishes (approval_status stays 'pending_review'; status
  //    'queued' so the existing composition-render cron drains it).
  const now = new Date().toISOString()
  const { data: inserted, error } = await svc
    .from("ai_video_projects")
    .insert({
      brokerage_id: opts.brokerageId,
      agent_id: directorAgentId,
      listing_id: opts.listingId ?? null,
      contact_id: opts.contactId ?? null,
      title: opts.title ?? `${hookLine} — ${format.compositionId}`,
      // The spoken text: an approved full narration when one was handed in
      // (wave 87), else the gated hook — what director-reel-render speaks.
      script_content: opts.spokenScript?.trim() || hookLine,
      status: "queued",
      video_type: videoTypeForSituation(situation.kind, situation),
      format: formatForAspect(format.aspect),
      audience_type: audienceType,
      // Wave 81C — the cut names the intent (scripts/check-vocabularies.ts:
      // mls | public_marketing); verbal-disclosure.ts and brand-compliance.ts
      // read this column to leave the MLS cut unattributed and to expect it so.
      usage_intent: CUT_USAGE_INTENT[cut],
      is_ai_generated: true,
      approval_status: "pending_review", // gated — a human approves before send
      compliance_status: "passed",       // hook pre-cleared the gate above
      // Advisory findings a caller post-checked (wave 87) — recorded, never a block.
      compliance_violations: opts.complianceWarnings?.length ? opts.complianceWarnings : [],
      compliance_evaluated_at: now,
      // The cascade's compact context the hook was actually drafted with (§1,
      // wave 60E) — the render-queue reviewer reads it (see the tombstone at
      // lib/ai-isa/brand-voice-prompt.ts:73).
      brand_voice_context: brandVoiceContext,
      intro_video_url: null,             // assembled by the render coordinator's bookend pass
      outro_video_url: null,
      b_roll_urls: brollWanted || stagedBroll.length > 0 ? stagedBroll.map((c) => c.url) : null,
      // Wave 80C — the audit stamp the learning loop reads back (format-learning.ts).
      // Wave 84A — asset_readiness: wanted vs final treatments, the provenance
      // of every asset (reused | created | missing, source, cost), degradations.
      video_metadata: {
        ...(opts.extraMetadata ?? {}), ...videoMetadata, supports_bookends: finish.bookends && supportsBookends, body_visual: bodyVisualStamp(visual.plan), asset_readiness: readiness.stamp,
        // Wave 92 (lane 92E) — the b-roll decision and its reason (brollBenefit), the clips the
        // stock cascade returned (empty when none uploaded — the composition renders without
        // footage), and the windows the final plan actually put them in.
        needs_broll: brollWanted, broll_why: brollDecision.why, broll_planned_windows: visual.plan.brollWindows.length,
        broll_clips: brollClips, broll_sourced_count: brollSourcedCount, broll_sourced_scope: brollSourcedScope,
      },
      provider_metadata: providerMetadata,
      created_at: now,
      updated_at: now,
    })
    .select("id")
    .maybeSingle()

  if (error || !inserted) {
    return { ok: false, status: "failed", reason: error?.message ?? "insert failed" }
  }

  // COUNT the creation (usage_events + the tier allowance + the billing meter) at
  // the plan's own length. The MLS cut is a DERIVED cut of the same plan (one
  // creation, two deliverables), so only the ads cut spends the allowance.
  if (cut !== "mls") {
    await meterVideoCreation({
      brokerageId: opts.brokerageId, agentId: directorAgentId, userId: opts.autonomous ? null : opts.agentUserId,
      plannedSeconds: visual.plan.durationInFrames / Math.max(1, visual.plan.fps),
      feature: opts.meterFeature || (opts.autonomous ? "video_director_autonomous" : "video_director"),
      projectId: (inserted as { id: string }).id, autonomous: opts.autonomous === true, decision: videoMeter,
    })
  }

  return {
    ok: true, status: "staged",
    videoProjectId: (inserted as { id: string }).id,
    compositionId: format.compositionId,
    assetReadiness: readiness.stamp,
  }
}

/** Wave 84A — the property a campaign video's Zestimate still must show, spelled
 *  the way the still door records it ("street, City, ST" — the playbook install's
 *  resolvePlayAddress join); null when the reel is not about a property. */
function stillAddressOf(props: Record<string, unknown>): string | null {
  const street = typeof props.address === "string" ? props.address.trim() : ""
  if (!street) return null
  const cityState = typeof props.cityState === "string" ? props.cityState.trim() : ""
  return cityState ? `${street}, ${cityState}` : street
}

/** The ONLY facts the hook copy may use — drawn from the situation, no fabrication. */
function factStrings(situation: VideoSituation, fallbackHook: string): string[] {
  const facts: string[] = [`Default hook: ${fallbackHook}`]
  const f = situation.facts ?? {}
  for (const key of ["address", "city_state", "area_name", "neighborhood", "when"]) {
    const v = f[key]
    if (typeof v === "string" && v.trim()) facts.push(`${key}: ${v.trim()}`)
  }
  return facts
}

// ============================================================================
// HOOK A/B EXPERIMENT (live) — stage N variant rows sharing an experiment_id
// ============================================================================

/**
 * draftAndGateHook — the SHARED hook draft+gate (mirrors commissionVideo step 5):
 * generatePersonaCopy (with the deterministic fallback) drafts; runWithComplianceRedraft
 * runs evaluateOutbound and re-prompts once on violations. Returns the gated hook line,
 * or a blocked result when the hook fails the gate on both attempts. When the gate is
 * unreachable (no creds/offline) the deterministic fallback is kept and treated as
 * passed (the render cron's gate stays authoritative).
 */
async function draftAndGateHook(
  situation: VideoSituation,
  opts: {
    brokerageId: string
    agentUserId: string
    copyGenerator?: import("@/lib/kernel/ai-copy").CopyGenerator
    /** Cascade-resolved tone (§1/§6, wave 60E) — the A/B hook variants used to
     *  draft with NO tone at all (persona was hardcoded { audience: "audience" }
     *  below). Optional so a caller that hasn't loaded the cascade is unchanged. */
    brandVoiceTone?: string | null
  },
  fallbackHook: string,
  goalSuffix = "",
): Promise<{ ok: true; hook: string } | { ok: false; violations: string[] }> {
  try {
    const { generatePersonaCopy } = await import("@/lib/kernel/ai-copy")
    const { runWithComplianceRedraft } = await import("@/lib/kernel/compliance-redraft")
    const { evaluateOutbound } = await import("@/lib/kernel/compliance")
    const { audienceFor, directorHookDirectives } = await import("@/lib/video/director-content")

    const facts = factStrings(situation, fallbackHook)
    const result = await runWithComplianceRedraft({
      draft: async ({ violations: priorViolations }) => {
        const draft = await generatePersonaCopy(
          {
            goal: `a ${situation.kind.replace(/_/g, " ")} video hook headline${goalSuffix}${priorViolations.length ? ` (rewrite to clear: ${priorViolations.join("; ")})` : ""}`,
            facts,
            channel: situation.targetChannel,
            // Wave 91 (lane 91E): the situation's audience + the hook rule, as in commissionVideo.
            persona: { audience: audienceFor(situation.kind), tone: opts.brandVoiceTone ?? undefined },
            words: 8,
            directives: directorHookDirectives(),
            // WAVE 151 (lane 151I): the A/B variants are written in the SENDER's voice too — the copy engine compiles the brief.
            sender: { brokerageId: opts.brokerageId, agentUserId: opts.agentUserId },
          },
          { body: fallbackHook },
          { generator: opts.copyGenerator },
        )
        return (draft.body || fallbackHook).trim()
      },
      gate: async (s) => {
        const r = await evaluateOutbound({
          actorContext: { brokerageId: opts.brokerageId, userId: opts.agentUserId, role: "system" },
          journeyType: "seller",
          persona: "other",
          messageType: "social",
          content: s,
        }, { client: (await import("@/lib/supabase/service")).createServiceClient() }) // 86C: sessionless — tenant is the commission's own
        return { allowed: r.allowed, violations: r.violations }
      },
    })
    if (result.ok) return { ok: true, hook: result.script }
    return { ok: false, violations: result.violations }
  } catch {
    // Gate unreachable — keep the deterministic fallback (render cron gate is authoritative).
    return { ok: true, hook: fallbackHook }
  }
}

// Module-private since 2026-09-07 — no importer outside this file (lane Q, re-verified on HEAD).
interface CommissionExperimentOpts extends CommissionOpts {
  /**
   * OPTIONAL learned-angle seam. When supplied, the winning angle (from a prior
   * crowned hook experiment via recommendHookWinner) is moved to variant 0 so
   * future commissions PREFER it; the row stamps hook_source:"learned" + the why.
   * Omitted → the default angle order (curiosity first), hook_source:"default".
   */
  preferredAngle?: HookAngle | null
  /** The WHY behind a learned preferred angle (rides video_metadata.hook_why). */
  preferredAngleWhy?: string | null
}

// Module-private since 2026-09-07 — no importer outside this file (lane Q, re-verified on HEAD).
interface CommissionExperimentResult {
  ok: boolean
  status: "staged" | "already_staged" | "blocked" | "failed"
  experimentId?: string
  compositionId?: string
  /** One entry per staged variant row. */
  variants?: Array<{
    videoProjectId: string
    variantIndex: number
    hookAngle: HookAngle
    hook: string
    qrCodeId: string | null
  }>
  reason?: string
  violations?: string[]
}

/**
 * commissionVideoExperiment — the HOOK A/B "first-3-seconds" engine.
 *
 * Drafts + GATES n DISTINCT opening-hook variants (hookVariants), then stages N
 * ai_video_projects rows SHARING one experiment_id — each carrying its own
 * variant_index + hook_variant (the gated copy) + hook_angle in video_metadata, and
 * each minting its OWN tracked QR so the learning loop can attribute scans per
 * variant. Idempotent per (entity, kind, experiment): a re-run reuses the staged
 * experiment instead of duplicating. Compliance-gated, NEVER auto-publishes
 * (approval_status='pending_review'). selectVideoFormat / commissionVideo UNCHANGED.
 *
 * The existing render crons + concatIntroOutro carry each variant from here, and
 * distributeVideoProject (or the gated proposal path) posts each as a human-approved
 * social draft so the A/B actually runs.
 */
export async function commissionVideoExperiment(
  situation: VideoSituation,
  opts: CommissionExperimentOpts,
  cfg: { variants?: number } = {},
  client?: AnyClient,
): Promise<CommissionExperimentResult> {
  if (!opts.brokerageId || !opts.agentUserId) {
    return { ok: false, status: "failed", reason: "brokerageId + agentUserId required" }
  }
  // Wave 81C — a hook A/B is a POSTING experiment; the MLS cut has no hook
  // (the opening is the address) so it is never a variant. Refuse, never ignore.
  if (opts.cut === "mls") {
    return { ok: false, status: "blocked", reason: "the MLS cut is not an A/B variant — commission it through commissionListingCuts (ads + mls of one plan)" }
  }

  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc: AnyClient = client ?? createServiceClient()

  // Same identity gate as commissionVideo, and for the same reason — but here it
  // guards N variant rows, so resolving once up front is what keeps a half-staged
  // experiment from happening.
  const { resolveAgentIdInBrokerage } = await import("@/lib/kernel/agent-identity")
  const directorAgentId = await resolveAgentIdInBrokerage(svc, opts.agentUserId, opts.brokerageId)
  if (!directorAgentId) {
    return { ok: false, status: "failed", reason: "no agent profile for this user in this brokerage" }
  }

  // THE VIDEO GATE IS A METER (wave 86, owner answer 4 — lib/video/video-metering.ts):
  // refused ONLY when the tier explicitly excludes video (allowance 0), before any
  // spend; everything else — overage included, autonomous included — is served and
  // counted when the row lands (below).
  const { gateVideoCreation, meterVideoCreation } = await import("@/lib/video/video-metering")
  const videoMeter = await gateVideoCreation({ brokerageId: opts.brokerageId, plannedSeconds: null })
  if (!videoMeter.allowed) {
    return { ok: false, status: "blocked", reason: videoMeter.reason, violations: ["video_excluded_by_tier"] }
  }

  // BRAND VOICE — same cascade + reason as commissionVideo above (§1/§6, wave
  // 60E, survivor lib/ai-isa/brand-voice-prompt.ts:73 loadBrandVoicePrompt).
  const { loadBrandVoicePrompt, brandVoiceContextForVideo } = await import("@/lib/ai-isa/brand-voice-prompt")
  const brandVoice = await loadBrandVoicePrompt({
    brokerageId: opts.brokerageId,
    agentId: directorAgentId,
    managerKey: "asset_manager",
  }).catch(() => null)
  const brandVoiceContext = brandVoice
    ? brandVoiceContextForVideo(brandVoice)
    : { tone: null, formalityLevel: null, prohibitedWords: [], preferredWords: [], tagline: null, assistantName: "Your AI Assistant", source: "loadBrandVoicePrompt" as const }

  const variantCount = Math.max(2, Math.min(HOOK_ANGLE_ORDER.length, Math.floor(cfg.variants ?? 3) || 3))

  // 1. Resolve the format + assembly structure (pure expert default — the A/B is
  //    about the HOOK, not the format; the format stays the deterministic choice).
  const format = selectVideoFormat(situation)
  const spec = assemblySpec(situation, format)
  const finish = finishForVideo(format.compositionId) // same rule as commissionVideo

  // 2. Read composition capabilities (registry is source of truth; finish-spec fallback).
  // TOMBSTONE (2026-09-03): `requiresVoiceover` deleted here too — same read,
  // same reason. See commissionVideo's tombstone above; the survivor is
  // lib/remotion/content-contract.ts consumesVoiceover / stagesVoiceover.
  // This site is the one that PROVED it dead: the value's only remaining use
  // was the `void requiresVoiceover` on the line after the try, written to
  // silence the unused-variable error rather than to do anything.
  let supportsBookends = finish.bookends
  let registryRequiresAvatar = format.needsAvatar
  try {
    const { getComposition } = await import("@/lib/remotion/registry")
    const comp = await getComposition(format.compositionId)
    if (comp) {
      supportsBookends = comp.supports_bookends
      registryRequiresAvatar = comp.requires_did_avatar
    }
  } catch { /* registry read best-effort */ }
  // resolveAvatarRequirement — the SAME resolver commissionVideo uses (§6).
  const requiresAvatar = await resolveAvatarRequirement(format, registryRequiresAvatar, opts.agentUserId, opts.brokerageId)

  // 3. Idempotency — one experiment per (entity, situation kind). Deterministic
  //    experiment_id so a re-run reuses the staged experiment instead of duplicating.
  const entity = opts.listingId ?? opts.contactId ?? opts.campaignId ?? opts.brokerageId
  const experimentId = `hookexp:${situation.kind}:${entity}`

  const { data: existingRows } = await svc
    .from("ai_video_projects")
    .select("id, video_metadata")
    .eq("brokerage_id", opts.brokerageId)
    .eq("video_metadata->>experiment_id", experimentId)
  if (existingRows && existingRows.length > 0) {
    const variants = (existingRows as Array<{ id: string; video_metadata: Record<string, unknown> | null }>)
      .map((r) => {
        const m = r.video_metadata ?? {}
        return {
          videoProjectId: r.id,
          variantIndex: typeof m.variant_index === "number" ? m.variant_index : 0,
          hookAngle: (typeof m.hook_angle === "string" ? m.hook_angle : "curiosity") as HookAngle,
          hook: typeof m.hook_variant === "string" ? m.hook_variant : "",
          qrCodeId: typeof m.qr_code_id === "string" ? m.qr_code_id : null,
        }
      })
      .sort((a, b) => a.variantIndex - b.variantIndex)
    return {
      ok: true, status: "already_staged",
      experimentId, compositionId: format.compositionId, variants,
      reason: "an experiment already exists for this (entity, kind)",
    }
  }

  // 4. Draft the variant angles. When a learned winning angle is supplied, move it
  //    to variant 0 so future commissions PREFER it (hook_source:"learned").
  let variantDefs = hookVariants(situation, variantCount)
  const hookSource: "default" | "learned" = opts.preferredAngle ? "learned" : "default"
  const hookWhy = opts.preferredAngle
    ? (opts.preferredAngleWhy ?? `Preferring the learned winning angle "${opts.preferredAngle}".`)
    : "Default angle order (curiosity-first); no crowned winner yet."
  if (opts.preferredAngle) {
    const idx = variantDefs.findIndex((v) => v.angle === opts.preferredAngle)
    if (idx > 0) {
      const [win] = variantDefs.splice(idx, 1)
      variantDefs.unshift(win)
      variantDefs = variantDefs.map((v, i) => ({ ...v, index: i }))
    } else if (idx === -1) {
      // The winning angle wasn't in the first n — prepend it, drop the last.
      const all = hookVariants(situation, HOOK_ANGLE_ORDER.length)
      const win = all.find((v) => v.angle === opts.preferredAngle)
      if (win) {
        const rest = variantDefs.filter((v) => v.angle !== win.angle).slice(0, variantCount - 1)
        variantDefs = [win, ...rest].map((v, i) => ({ ...v, index: i }))
      }
    }
  }

  // 5. For EACH variant: gate its hook BEFORE any render spend, mint its OWN tracked
  //    QR, and stage a row sharing the experiment_id. A variant that fails the gate
  //    blocks the whole experiment (no half-gated A/B reaches render spend).
  const now = new Date().toISOString()
  const staged: NonNullable<CommissionExperimentResult["variants"]> = []
  const insertedIds: string[] = []
  // All-or-nothing rollback of staged experiment rows — one declared write (lane 88F):
  // the four rollbacks used to drop each delete's refusal inside a try/catch-noop.
  const rollbackStaged = async () => {
    for (const id of insertedIds) {
      try {
        await sentinelWrite(svc, svc.from("ai_video_projects").delete().eq("id", id), { table: "ai_video_projects", flow: "director_experiment_rollback", reason: "rollback of staged experiment rows; a surviving row is ledgered for the repair digest" })
      } catch { /* the sentinel already ledgered it */ }
    }
  }

  for (const v of variantDefs) {
    const gated = await draftAndGateHook(
      situation,
      {
        brokerageId: opts.brokerageId,
        agentUserId: opts.agentUserId,
        copyGenerator: opts.copyGenerator,
        brandVoiceTone: brandVoice?.tone,
      },
      v.hook,
      ` with a ${v.angle.replace(/_/g, " ")} angle`,
    )
    if (!gated.ok) {
      // Roll back any rows already staged for this experiment so it's all-or-nothing.
      await rollbackStaged()
      return {
        ok: false, status: "blocked",
        experimentId, compositionId: format.compositionId,
        reason: `hook variant ${v.index} (${v.angle}) failed the compliance gate on both attempts`,
        violations: gated.violations,
      }
    }
    const hookLine = gated.hook

    // 5b (wave 61, integrator). CONTENT FOR THIS VARIANT — the same resolver and
    //    the same refusal the main commissionVideo path runs (its steps 6b/6c).
    //    The experiment path staged CHROME ONLY (intro/outro/QR/mlsClean/music)
    //    into input_props, so every A/B variant of a real listing, market update
    //    or equity reel would have reached Remotion without one fact about its
    //    subject and rendered the Studio sample data as the client's own. The
    //    render-side contract (render-composition) would have cancelled the
    //    render, but the manager would never have learned WHICH fact was
    //    missing, and the QR + queue rows would already exist. One resolver
    //    (lib/video/director-content.ts) and one contract (§6) for both doors.
    const { resolveDirectorContentProps } = await import("@/lib/video/director-content")
    const contentProps = await resolveDirectorContentProps(svc, situation, format.compositionId, {
      brokerageId: opts.brokerageId,
      agentUserId: opts.agentUserId,
      listingId: opts.listingId ?? null,
      contactId: opts.contactId ?? null,
      hookLine,
    })
    const { missingContentProps, describeMissingContent } = await import("@/lib/remotion/content-contract")
    const missingContent = missingContentProps(format.compositionId, contentProps)
    if (missingContent.length > 0) {
      await rollbackStaged()
      return {
        ok: false, status: "blocked",
        experimentId, compositionId: format.compositionId,
        reason: describeMissingContent(format.compositionId, missingContent),
        violations: missingContent.map((m) => `content_prop_missing:${m}`),
      }
    }

    // Mint this variant's OWN tracked QR (idempotent per (entity, kind, variant) via
    // a variant-suffixed campaignId-free label — distinct QR so scans attribute per variant).
    let qr: import("@/lib/video/video-qr").MintedVideoQr | null = null
    if (!opts.mlsClean && finish.qr) {
      try {
        const { mintVideoQr } = await import("@/lib/video/video-qr")
        qr = await mintVideoQr({
          brokerageId: opts.brokerageId,
          agentUserId: opts.agentUserId,
          kind: spec.outro.qr.kind,
          listingId: opts.listingId ?? null,
          contactId: opts.contactId ?? null,
          // Suffix the campaign ref with the variant so each variant gets a DISTINCT
          // tracked qr_codes row (scans attribute per variant, not pooled).
          campaignId: `${opts.campaignId ?? entity}:hookv${v.index}`,
          origin: opts.origin,
        }, svc)
      } catch { /* a variant must still stage without a QR */ }
    }

    const introProps = { brand: true, hook: hookLine, agentPhotoSlot: "agents.avatar_image_url" }
    const outroProps = {
      brand: true, agentContact: true,
      qrCodeDataUrl: qr?.qrCodeDataUrl ?? null,
      qrDestinationType: qr?.destinationType ?? null,
      qrSlug: qr?.slug ?? null,
      mlsClean: opts.mlsClean ?? false,
    }

    const videoMetadata = {
      director_key: `${experimentId}:v${v.index}`,
      experiment_id: experimentId,
      variant_index: v.index,
      hook_variant: hookLine,
      hook_angle: v.angle,
      hook_source: hookSource,
      hook_why: hookWhy,
      composition_id: format.compositionId,
      supports_bookends: supportsBookends,
      needs_avatar: requiresAvatar,
      needs_broll: format.needsBroll,
      needs_charts: format.needsCharts,
      needs_slides: format.needsSlides,
      aspect: format.aspect,
      target_channels: format.targetChannels,
      intro: introProps,
      outro: outroProps,
      music_mood: finish.music ? spec.music.mood : null,
      qr_code_id: qr?.qrCodeId ?? null,
      requested_via: "asset_manager",
      format_source: "default" as const,
      format_why: "Expert default (hook A/B holds the format constant).",
    }

    // The body-visual plan per variant (see 6e on the main path) — the hook
    // line differs per variant, so the hook segment's words (and its frames)
    // do too. A composition with no rule blocks the experiment like a missing
    // content prop, with the already-staged variants rolled back.
    // Wave 80C — same plan-before-send as the main path: live overrides, the
    // situation's purpose, the ONE dispatch gate before any variant row.
    // Wave 84A — the SAME read-the-plan / check-the-buckets / create-what-is-
    // missing pass as the main path (6e′), which stages and gates the plan
    // through stageBodyVisualPlan / gateVisualPlanForDispatch itself.
    const { bodyVisualStamp } = await import("@/lib/video/body-visual-model")
    const { readyVisualPlanForDispatch } = await import("@/lib/video/plan-asset-readiness")
    const { loadBodyVisualRuleOverrides } = await import("@/lib/video/body-visual-rule-ledger")
    const visualOverrides = await loadBodyVisualRuleOverrides(opts.brokerageId, svc)
    const stagedPurpose = videoPurposeForSituation(situation.kind, format.compositionId)
    const narrationForVisual = (["narrationScript", "narration", "captionScript"] as const)
      .map((k) => (contentProps as Record<string, unknown>)[k])
      .find((x): x is string => typeof x === "string" && x.trim().length > 0) ?? hookLine
    const visualProps: Record<string, unknown> = { ...contentProps, ...(stagedPurpose ? { videoPurpose: stagedPurpose } : {}) }
    const readiness = await readyVisualPlanForDispatch({
      svc, compositionId: format.compositionId, props: visualProps, avatarClip: requiresAvatar, script: narrationForVisual, overrides: visualOverrides,
      ctx: {
        brokerageId: opts.brokerageId, agentId: directorAgentId, agentUserId: opts.agentUserId,
        listingId: opts.listingId ?? null, campaignId: opts.campaignId ?? null, cut: "ads",
        address: stillAddressOf(contentProps),
        subject: hookLine, musicMood: finish.music ? spec.music.mood : null,
      },
    })
    if (!readiness.ok) {
      await rollbackStaged()
      return {
        ok: false, status: "blocked",
        experimentId, compositionId: format.compositionId,
        reason: readiness.reason,
        violations: readiness.violations,
      }
    }
    const visual = { ok: true as const, plan: readiness.plan }

    const providerMetadata = {
      composition_id: format.compositionId,
      input_props: {
        ...contentProps,
        ...readiness.propsPatch,
        bodyVisualPlan: visual.plan,
        ...(stagedPurpose ? { videoPurpose: stagedPurpose } : {}),
        intro: introProps, outro: outroProps,
        // Flat outro-QR props (see the main path) — each A/B variant carries its OWN tracked QR.
        qrCodeDataUrl: qr?.qrCodeDataUrl ?? null,
        qrCaption: qrCaptionForSituation(situation.kind),
        mlsClean: opts.mlsClean ?? false,
        music_mood: finish.music ? spec.music.mood : null,
      },
    }

    const { data: inserted, error } = await svc
      .from("ai_video_projects")
      .insert({
        brokerage_id: opts.brokerageId,
        agent_id: directorAgentId,
        listing_id: opts.listingId ?? null,
        contact_id: opts.contactId ?? null,
        title: opts.title ? `${opts.title} — ${v.angle}` : `${hookLine} — ${format.compositionId} (${v.angle})`,
        script_content: hookLine,
        status: "queued",
        video_type: videoTypeForSituation(situation.kind),
        format: formatForAspect(format.aspect),
        audience_type: situation.kind === "cma" || situation.kind === "presentation" ? "in_house" : "customer_facing",
        is_ai_generated: true,
        approval_status: "pending_review",
        compliance_status: "passed",
        compliance_violations: [],
        compliance_evaluated_at: now,
        // Same cascade context as commissionVideo (§1, wave 60E) — shared
        // across every variant since the experiment holds one brokerage/agent.
        brand_voice_context: brandVoiceContext,
        intro_video_url: null,
        outro_video_url: null,
        b_roll_urls: null,
        video_metadata: { ...videoMetadata, body_visual: bodyVisualStamp(visual.plan), asset_readiness: readiness.stamp },
        provider_metadata: providerMetadata,
        created_at: now,
        updated_at: now,
      })
      .select("id")
      .maybeSingle()

    if (error || !inserted) {
      await rollbackStaged()
      return { ok: false, status: "failed", experimentId, reason: error?.message ?? "insert failed" }
    }
    const id = (inserted as { id: string }).id
    insertedIds.push(id)
    staged.push({ videoProjectId: id, variantIndex: v.index, hookAngle: v.angle, hook: hookLine, qrCodeId: qr?.qrCodeId ?? null })
  }

  // ONE creation, N hook variants of it: the experiment spends the allowance once
  // (the variants are the platform's optimisation, not N videos the tenant asked for).
  if (staged.length > 0) {
    await meterVideoCreation({
      brokerageId: opts.brokerageId, agentId: directorAgentId, userId: opts.autonomous ? null : opts.agentUserId,
      plannedSeconds: null, feature: "video_director_experiment", projectId: staged[0].videoProjectId,
      autonomous: opts.autonomous === true, decision: videoMeter,
    })
  }
  return { ok: true, status: "staged", experimentId, compositionId: format.compositionId, variants: staged }
}

// ============================================================================
// WAVE 81C — ONE PLAN, TWO CUTS (listing videos) + THE "DESCRIBE A VIDEO" DOOR
// ============================================================================

export interface ListingCutsResult {
  ok: boolean
  /** The posting / ads cut (always attempted). */
  ads: CommissionResult
  /** The MLS cut — null when the composition has none (compositionHasMlsCut). */
  mls: CommissionResult | null
  compositionId?: string
  /** The cuts the composition renders, from the registry. */
  cuts: RenderCut[]
}

/**
 * commissionListingCuts — OWNER (2026-09-24): "the listing videos have to be
 * mls compliant. you can create one for mls and one for posting/ads."
 *
 * ONE call, TWO rows of ONE plan: the ads cut first (full branding), then the
 * MLS cut of the same situation when the selected composition has one
 * (lib/video/render-cut.ts — presenter-less property compositions whose
 * content contract needs no branded key). The MLS cut carries its own
 * idempotency discriminator, usage_intent 'mls', the strip proven clean and
 * the fair-housing scan passed — all inside commissionVideo, so a caller that
 * only ever wanted the ads cut is byte-identical to before. `ok` is the ADS
 * cut's verdict; an MLS refusal is reported beside it, never hidden.
 */
export async function commissionListingCuts(
  situation: VideoSituation,
  opts: Omit<CommissionOpts, "cut" | "mlsClean">,
  client?: AnyClient,
): Promise<ListingCutsResult> {
  const ads = await commissionVideo(situation, { ...opts, cut: "ads" }, client)
  const compositionId = ads.compositionId ?? selectVideoFormat(situation).compositionId
  const cuts = cutsForComposition(compositionId)
  if (!cuts.includes("mls")) return { ok: ads.ok, ads, mls: null, compositionId, cuts }
  const mls = await commissionVideo(situation, { ...opts, cut: "mls" }, client)
  return { ok: ads.ok, ads, mls, compositionId, cuts }
}

export interface CustomVideoCommissionOpts extends Omit<CommissionOpts, "cut" | "mlsClean" | "idempotencyDiscriminator"> {
  tier?: CompositionTierLite
  targetChannel?: TargetChannel
}

export interface CustomVideoCommissionResult extends CommissionResult {
  plan?: CustomVideoPlan
  /** The MLS cut, when the plan named a listing and the composition has one. */
  mls?: CommissionResult | null
}

/**
 * commissionCustomVideo — THE "DESCRIBE A VIDEO" DOOR (owner: "make sure user
 * can create any type of video to use with real estate not just the ones we
 * listed"). A person in the studio or an AI manager hands in a CustomVideoBrief;
 * the archetype rule (lib/video/custom-video-archetypes.ts) derives the
 * purpose band, the body-visual rule and the composition; a brief that maps
 * to no archetype is REFUSED with the reason. The commission then rides the
 * ONE Director rail (hook gate, content contract, plan-before-send gate,
 * pending_review) exactly like every listed kind — and, when the brief names
 * a listing and the composition has an MLS cut, the MLS cut too.
 */
export async function commissionCustomVideo(
  brief: CustomVideoBrief,
  opts: CustomVideoCommissionOpts,
  client?: AnyClient,
): Promise<CustomVideoCommissionResult> {
  if (!opts.brokerageId || !opts.agentUserId) {
    return { ok: false, status: "failed", reason: "brokerageId + agentUserId required" }
  }
  let overrides: import("@/lib/video/body-visual-model").BodyVisualRuleOverride[] | null = null
  try {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { loadBodyVisualRuleOverrides } = await import("@/lib/video/body-visual-rule-ledger")
    overrides = await loadBodyVisualRuleOverrides(opts.brokerageId, client ?? createServiceClient())
  } catch { overrides = null }
  const planned = planCustomVideo(brief, { overrides })
  if (!planned.ok) {
    return { ok: false, status: "blocked", reason: planned.reason, violations: ["custom_video_unplanned"] }
  }
  const plan = planned.plan
  const situation: VideoSituation = {
    kind: "custom",
    tier: opts.tier ?? "solo_agent",
    targetChannel: opts.targetChannel ?? "instagram",
    facts: { customPlan: plan, goal: brief.goal, audience: brief.audience, ...(brief.content ?? {}) },
  }
  const { tier: _t, targetChannel: _c, ...rest } = opts
  void _t; void _c
  const base: CommissionOpts = { ...rest, listingId: brief.listingId ?? rest.listingId ?? null, idempotencyDiscriminator: plan.key }
  const ads = await commissionVideo(situation, { ...base, cut: "ads" }, client)
  let mls: CommissionResult | null = null
  if (ads.ok && plan.cuts.includes("mls")) {
    mls = await commissionVideo(situation, { ...base, cut: "mls" }, client)
  }
  return { ...ads, plan, mls }
}


// ─────────────────────────────────────────────────────────────────────────────
// § VIDEO ADS — the beat sheet, judged compliance-first (wave 159, lane ZV)
// ─────────────────────────────────────────────────────────────────────────────

export interface VideoAdPlan {
  /** ready → produce; held → a provenance / structure rule refused it (fix the sheet); escalated → a person owns it. */
  status: "ready" | "held" | "escalated"
  spec: import("@/lib/video/script-structure").VideoAdFormatSpec
  sheet: import("@/lib/video/script-structure").VideoAdBeatSheet
  /** HARD Fair Housing findings — never auto-cleared; a person reviews them. */
  fairHousingFlags: string[]
  /** Advisory — passed through, never a hold (CLAUDE.md §5). */
  warnings: string[]
  /** The escalation row filed for a person, when one was. */
  escalation: { ok: boolean; reason?: string } | null
  /** The writing prompt block the writer was (or will be) given — compliance first. */
  writingDirective: string
}

/**
 * Judge one video ad's beat sheet the way every script in this product is judged: the deterministic Fair Housing pass over
 * EVERY word the ad says or shows (all hooks, the hold, the proof, the ask); a hard finding escalates to a person through the
 * ONE escalation door (escalateScriptToHumanReview) and the ad is not produced; advisory findings pass through. The beat
 * sheet's own provenance rules (no invented figure, result or testimonial; three hooks; one calm ask) HOLD it.
 */
export async function planVideoAd(input: {
  actor: import("@/lib/video/script-compliance").ScriptComplianceActor
  format: import("@/lib/video/script-structure").VideoAdFormat
  sheet: Omit<import("@/lib/video/script-structure").VideoAdBeatSheetInput, "format">
  journeyType?: "buyer" | "seller"
  title?: string
  /** The caller's client (a service-client caller files the escalation under it; the tenancy is then proven, never trusted). */
  client?: import("@/lib/video/script-compliance").QueryableClient
}, deps: {
  escalate?: (p: Parameters<typeof import("@/lib/video/script-compliance").escalateScriptToHumanReview>[0]) => Promise<{ ok: boolean; reason?: string; error?: string }>
} = {}): Promise<VideoAdPlan> {
  const { assessVideoAdBeatSheet, videoAdWritingDirective, VIDEO_AD_FORMAT_SPECS } = await import("@/lib/video/script-structure")
  const { detectFairHousingRedFlags, escalateScriptToHumanReview } = await import("@/lib/video/script-compliance")
  const spec = VIDEO_AD_FORMAT_SPECS[input.format]
  const sheet = assessVideoAdBeatSheet({ ...input.sheet, format: input.format })
  const spoken = [...sheet.hooks, input.sheet.hold ?? "", input.sheet.proof?.text ?? "", input.sheet.ask ?? ""].filter((x) => x.trim()).join("\n")
  const fairHousingFlags = detectFairHousingRedFlags(spoken, input.journeyType ?? (spec?.situation === "just_sold" ? "seller" : "buyer"))
  const writingDirective = spec ? videoAdWritingDirective({ format: input.format, durationSeconds: sheet.durationSeconds }) : ""
  if (fairHousingFlags.length > 0) {
    const escalate = deps.escalate ?? (escalateScriptToHumanReview as unknown as NonNullable<typeof deps.escalate>)
    const r = await escalate({
      actor: input.actor, script: spoken, videoType: spec?.situation ?? "custom", title: input.title ?? `Video ad — ${spec?.label ?? input.format}`,
      redFlags: fairHousingFlags, warnings: sheet.warnings, durationTargetSeconds: sheet.durationSeconds,
      ...(input.client ? { client: input.client as never } : {}),
    }).catch((e: unknown) => ({ ok: false, reason: e instanceof Error ? e.message : String(e) }))
    return { status: "escalated", spec, sheet, fairHousingFlags, warnings: sheet.warnings, escalation: { ok: !!r.ok, reason: (r as { reason?: string; error?: string }).reason ?? (r as { error?: string }).error }, writingDirective }
  }
  return { status: sheet.ready ? "ready" : "held", spec, sheet, fairHousingFlags, warnings: sheet.warnings, escalation: null, writingDirective }
}

/** Wave 159 round QZ (lane VT): the presenter a described video's plan chose, stamped as video_metadata.presenter for the render
 *  worker (app/api/cron/director-reel-render) — `{}` for every other video, so their rows are unchanged. */
function stagedPresenterOf(situation: VideoSituation): { presenter?: import("./media-variant-contract").StagedPresenter } {
  const mode = situation.kind === "custom" ? customPlanOf(situation)?.presenter ?? null : null
  return mode ? { presenter: { mode } } : {}
}
