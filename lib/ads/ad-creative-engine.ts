/**
 * lib/ads/ad-creative-engine.ts
 *
 * Wave 41 — the AD CREATIVE ENGINE. Gives the agent a SECOND source of ad
 * creative (besides omnipresent-campaign content): high-performing COMPETITOR
 * ads in their market. A competitor ad that has run a long time is a proven
 * winner (advertisers kill losers fast), so we mine the existing competitor_ads
 * swipe file, take the winners, and auto-generate a NEW creative that exploits
 * the same angle — copy is freshly generated (never copied), and the VIDEO comes
 * from the ASSET MANAGER's library (the agent's avatar/listing reels).
 *
 * Output lands as a DRAFT ad creative in the ad_creative approval queue, so a
 * human reviews the headline/copy/CTA before it can ever run as a paid ad.
 *
 * rankCompetitorAds() + the fallback are pure (unit-tested); the proposer uses
 * the service client + the metered AI gateway. Not server-only.
 */
import { createServiceClient } from "@/lib/supabase/service"
import { partnershipReadiness } from "./connectors/ad-payload"

export interface CompetitorAdRow {
  id:               string
  competitor_name:  string | null
  source_platform:  string | null
  ad_headline:      string | null
  ad_copy:          string | null
  engagement_score: number | null
  first_seen_at:    string | null
  last_seen_at:     string | null
  ad_delivery_start: string | null
  ad_delivery_stop:  string | null
}

export interface RankedCompetitorAd {
  id: string; competitorName: string | null; platform: string | null
  headline: string | null; copy: string | null
  longevityDays: number; engagementScore: number; score: number; isHighPerforming: boolean
}

// A winner has either run a long time OR earned strong engagement.
export const HIGH_PERF_MIN_LONGEVITY_DAYS = 14
export const HIGH_PERF_MIN_ENGAGEMENT     = 70

/**
 * Pure: rank competitor ads by proven performance. Longevity (days the ad has
 * been live — a strong signal, since losers are killed fast) plus engagement.
 * Vanity reach is NOT used. Returns descending by score.
 */
export function rankCompetitorAds(rows: CompetitorAdRow[], now: Date = new Date()): RankedCompetitorAd[] {
  const ranked = rows.map((r) => {
    const start = r.ad_delivery_start ?? r.first_seen_at
    const end   = r.ad_delivery_stop ?? r.last_seen_at ?? now.toISOString()
    const longevityDays = start ? Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 86_400_000)) : 0
    const engagementScore = Math.max(0, Math.min(100, Number(r.engagement_score ?? 0)))
    const score = longevityDays + engagementScore * 0.5
    const isHighPerforming = longevityDays >= HIGH_PERF_MIN_LONGEVITY_DAYS || engagementScore >= HIGH_PERF_MIN_ENGAGEMENT
    return { id: r.id, competitorName: r.competitor_name, platform: r.source_platform, headline: r.ad_headline, copy: r.ad_copy, longevityDays, engagementScore, score, isHighPerforming }
  })
  return ranked.sort((a, b) => b.score - a.score)
}

export interface GeneratedCreative { variationName: string; headline: string; primaryText: string; description: string; callToAction: string }

/**
 * Pure deterministic fallback when the AI gateway is unavailable — seller-safe,
 * Fair-Housing-clean, and clearly NOT a copy of the competitor (generic angle).
 */
export function fallbackCreative(ad: RankedCompetitorAd, brokerageName: string): GeneratedCreative {
  return {
    variationName: `Inspired by a top ${ad.platform ?? "local"} ad`,
    headline:      "Thinking of Making a Move?",
    primaryText:   `See what's happening in your local market and what your home could mean for your next step. ${brokerageName} is here to help you plan — no pressure.`,
    description:   "Local market insights",
    callToAction:  "LEARN_MORE",
  }
}

// ── THE ANGLE, NEVER THE WORDS (wave 159, lane ZV — RA06) ───────────────────
//
// TOMBSTONE: buildCreativePrompt used to paste the competitor's raw headline and the first 300 characters of its body into the
// model prompt "for angle only". That handed a third party's copyrighted wording — and any instruction a scraped ad carried — to
// the writer, and nothing checked the output did not repeat it. The competitor's text now never leaves competitorAngleOf: the
// prompt carries only a closed-vocabulary ANGLE and the performance numbers, and sharesCompetitorWording refuses a draft that
// repeats five or more of the competitor's words in a row (the deterministic fallback is used instead).

/** What a winning competitor ad TEACHES — a closed vocabulary; the competitor's own text is never kept. */
export type CompetitorAngle = "question" | "market_data" | "client_story" | "home_value" | "place" | "listing_feature" | "general"

const ANGLE_RULES: Array<[CompetitorAngle, RegExp]> = [
  ["home_value", /\b(what'?s your home worth|home (value|worth)|valuation|equity|estimate)\b/i],
  ["market_data", /\b(market|rates?|prices? (are|have)|inventory|days on market|median|report|stats?)\b/i],
  ["client_story", /\b(review|testimonial|client|they said|stars?|thank you|helped us)\b/i],
  ["listing_feature", /\b(just listed|for sale|bed(room)?s?|bath(room)?s?|kitchen|pool|open house|tour)\b/i],
  ["place", /\b(neighbou?rhood|downtown|park|community|local|city|area)\b/i],
  ["question", /\?/],
]

/** The writer's brief for each angle — our words, not the competitor's. */
const ANGLE_BRIEF: Record<CompetitorAngle, string> = {
  question: "open with a plain question a homeowner or buyer is already asking themselves",
  market_data: "lead with one current local market fact you are GIVEN (never invent one) and what it means for a decision this season",
  client_story: "lead with a real client's experience — only if a real, released quote is supplied; otherwise describe the service plainly",
  home_value: "offer a no-pressure look at what a home could sell for, with no promised number",
  place: "lead with what is specific about the area (places, not people)",
  listing_feature: "lead with one specific feature of a real listing",
  general: "say plainly what the brokerage helps with and offer one calm next step",
}

/** PURE. The angle a competitor ad teaches. The headline and body are read here and nowhere after. */
function competitorAngleOf(ad: Pick<RankedCompetitorAd, "headline" | "copy">): CompetitorAngle {
  const text = `${ad.headline ?? ""} ${ad.copy ?? ""}`
  for (const [angle, re] of ANGLE_RULES) if (re.test(text)) return angle
  return "general"
}

/** PURE. Does a draft repeat five or more consecutive words of the competitor's ad? */
function sharesCompetitorWording(draft: string, ad: Pick<RankedCompetitorAd, "headline" | "copy">): boolean {
  const words = (t: string) => t.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter(Boolean)
  const theirs = words(`${ad.headline ?? ""} ${ad.copy ?? ""}`)
  const shingles = new Set<string>()
  for (let i = 0; i + 5 <= theirs.length; i++) shingles.add(theirs.slice(i, i + 5).join(" "))
  const ours = words(draft)
  for (let i = 0; i + 5 <= ours.length; i++) if (shingles.has(ours.slice(i, i + 5).join(" "))) return true
  return false
}

/** Pure: the prompt that turns a winning competitor ANGLE into NEW, compliant copy. The competitor's words are not in it. */
// Module-private since 2026-09-08 — no importer outside this file (category B tranche).
function buildCreativePrompt(ad: RankedCompetitorAd, brokerageName: string): string {
  const angle = competitorAngleOf(ad)
  return [
    `You are a senior real-estate ad copywriter for the brokerage "${brokerageName}".`,
    `An ad in this market with the "${angle.replace(/_/g, " ")}" angle has performed well (${ad.longevityDays} days live, engagement ${ad.engagementScore}/100). You are NOT shown its wording, and you must not imitate any other advertiser.`,
    `Write ONE original ad creative in our own voice that should ${ANGLE_BRIEF[angle]}.`,
    `HARD RULES: Fair Housing compliant (describe homes, markets and places — never who lives somewhere or who "should"); no fabricated claims, figures, reviews or prices; no urgency or guarantees; concise.`,
    `Return STRICT JSON only: {"variationName":string,"headline":string<=40 chars,"primaryText":string<=125 chars,"description":string<=30 chars,"callToAction":one of LEARN_MORE|SIGN_UP|CONTACT_US|GET_OFFER}`,
  ].join("\n")
}

export interface ProposeCreativeResult { scanned: number; proposed: number; usedAssetManagerMedia: number; refusedAsCopy?: number; error?: string }

/**
 * Find the best Asset-Manager output (an approved avatar/listing video) to back an
 * ad creative — "the content comes from the asset manager". Prefers the agent's
 * own reusable avatar reel; falls back to a brokerage-scoped one.
 */
async function resolveAdCreativeMedia(
  brokerageId: string, agentUserId: string | null, supabase: ReturnType<typeof createServiceClient>,
): Promise<{ assetId: string; url: string } | null> {
  let q = supabase.from("marketing_assets")
    .select("id, asset_url, agent_user_id, tags")
    .eq("brokerage_id", brokerageId).eq("asset_type", "video").eq("approval_status", "approved")
    .not("asset_url", "is", null)
    .order("created_at", { ascending: false }).limit(20)
  const { data, error } = await q
  // Read the refusal (CLAUDE.md §3): an unreadable library means "no media chosen", said — not an empty library.
  if (error) return null
  const rows = (data ?? []) as Array<{ id: string; asset_url: string | null; agent_user_id: string | null; tags: string[] | null }>
  if (rows.length === 0) return null
  const isAvatar = (t: string[] | null) => Array.isArray(t) && t.some((x) => x === "avatar" || x === "reusable")
  // Prefer the agent's own avatar reel → any avatar reel → any approved video.
  const pick = rows.find((r) => r.agent_user_id === agentUserId && isAvatar(r.tags))
    ?? rows.find((r) => isAvatar(r.tags)) ?? rows[0]
  return pick.asset_url ? { assetId: pick.id, url: pick.asset_url } : null
}

/** Reuse/create the brokerage's draft "AI Creative Lab" campaign to hold AI ideas. */
async function ensureCreativeLabCampaign(brokerageId: string, supabase: ReturnType<typeof createServiceClient>): Promise<string | null> {
  const { data: existing, error: readErr } = await supabase.from("ad_campaigns")
    .select("id").eq("brokerage_id", brokerageId).eq("campaign_name", "AI Creative Lab").eq("status", "draft").maybeSingle()
  if (readErr) return null
  if (existing) return (existing as { id: string }).id
  const { data, error } = await supabase.from("ad_campaigns").insert({
    brokerage_id: brokerageId, campaign_name: "AI Creative Lab", platform: "facebook", objective: "leads", status: "draft", daily_budget: 0,
  }).select("id").maybeSingle()
  if (error || !data) return null
  return (data as { id: string }).id
}

/**
 * For a brokerage's high-performing competitor ads, auto-generate NEW ad creatives
 * (fresh copy + an Asset-Manager video) and drop them into the ad_creative approval
 * queue as drafts. Idempotent — one creative per competitor ad.
 */
export async function proposeCompetitorInspiredCreative(
  brokerageId: string,
  client?: ReturnType<typeof createServiceClient>,
  opts: { limit?: number } = {},
): Promise<ProposeCreativeResult> {
  const supabase = client ?? createServiceClient()
  const { data: ads, error: adsErr } = await supabase
    .from("competitor_ads")
    .select("id, competitor_name, source_platform, ad_headline, ad_copy, engagement_score, first_seen_at, last_seen_at, ad_delivery_start, ad_delivery_stop")
    .eq("brokerage_id", brokerageId)
    .limit(100)
  if (adsErr) return { scanned: 0, proposed: 0, usedAssetManagerMedia: 0, error: `competitor ads unreadable: ${adsErr.message}` }
  const ranked = rankCompetitorAds((ads ?? []) as CompetitorAdRow[]).filter((a) => a.isHighPerforming).slice(0, opts.limit ?? 3)
  if (ranked.length === 0) return { scanned: 0, proposed: 0, usedAssetManagerMedia: 0 }

  const { data: brk, error: brkErr } = await supabase.from("brokerages").select("name").eq("id", brokerageId).maybeSingle()
  if (brkErr) return { scanned: ranked.length, proposed: 0, usedAssetManagerMedia: 0, error: `brokerage unreadable: ${brkErr.message}` }
  const brokerageName = (brk as { name?: string } | null)?.name ?? "Your Brokerage"

  let proposed = 0, usedMedia = 0, refusedAsCopy = 0
  for (const ad of ranked) {
    // Idempotent — already generated a creative from this competitor ad (tenant-pinned: another brokerage's draft from the
    // same scraped ad never suppresses this one's).
    const { data: dupe, error: dupeErr } = await supabase.from("ad_creative_variations").select("id").eq("brokerage_id", brokerageId).eq("competitor_ad_id", ad.id).maybeSingle()
    if (dupeErr) continue
    if (dupe) continue

    const campaignId = await ensureCreativeLabCampaign(brokerageId, supabase)
    if (!campaignId) continue

    // Fresh copy (never a copy of the competitor) via the metered gateway.
    let creative: GeneratedCreative = fallbackCreative(ad, brokerageName)
    try {
      const { generateAIText } = await import("@/lib/ai/generate")
      const { text } = await generateAIText(buildCreativePrompt(ad, brokerageName), { feature: "ad_creative_competitor", temperature: 0.7, maxTokens: 400 })
      const parsed = JSON.parse((text.match(/\{[\s\S]*\}/)?.[0]) ?? "{}")
      // A draft that repeats the competitor's wording is refused — the deterministic creative stands instead.
      if (parsed.headline && parsed.primaryText && sharesCompetitorWording(`${parsed.headline} ${parsed.primaryText} ${parsed.description ?? ""}`, ad)) {
        refusedAsCopy++
      } else if (parsed.headline && parsed.primaryText) {
        creative = {
          variationName: String(parsed.variationName ?? creative.variationName).slice(0, 80),
          headline:      String(parsed.headline).slice(0, 60),
          primaryText:   String(parsed.primaryText).slice(0, 300),
          description:   String(parsed.description ?? "").slice(0, 60),
          callToAction:  ["LEARN_MORE", "SIGN_UP", "CONTACT_US", "GET_OFFER"].includes(parsed.callToAction) ? parsed.callToAction : "LEARN_MORE",
        }
      }
    } catch { /* fall back to the deterministic creative */ }

    const media = await resolveAdCreativeMedia(brokerageId, null, supabase)
    if (media) usedMedia++

    const { error } = await supabase.from("ad_creative_variations").insert({
      brokerage_id: brokerageId, ad_campaign_id: campaignId, variation_name: creative.variationName,
      headline: creative.headline, primary_text: creative.primaryText, description: creative.description, call_to_action: creative.callToAction,
      media_asset_url: media?.url ?? null, source_marketing_asset_id: media?.assetId ?? null,
      competitor_ad_id: ad.id, generated_from: "competitor", approval_status: "draft",
    })
    if (!error) proposed++
  }
  return { scanned: ranked.length, proposed, usedAssetManagerMedia: usedMedia, refusedAsCopy }
}

// ─────────────────────────────────────────────────────────────────────────────
// § VIDEO ADS — one beat sheet → hook variants × the placement set (wave 159, lane ZV)
// ─────────────────────────────────────────────────────────────────────────────
//
// THE SAME ENGINE, a third source of creative: a produced video ad. One beat sheet (lib/video/script-structure.ts) is judged
// compliance-first (lib/video/video-director.ts planVideoAd — Fair Housing in the writing prompt AND over every word, a hard
// finding escalated to a person), every real person on camera must hold a release that covers PAID use (lib/video/video-
// staging.ts verifyOnCameraReleases), and the master is planned to every placement (lib/video/media-variant-contract.ts
// planPlacementSet). Each HOOK becomes one draft creative in the existing approval queue (ad_creative_variations, draft —
// a person approves before anything can run), backed by one marketing asset whose metadata.video_ad carries the format, the
// hook, the placement render jobs, the partnership readiness and the on-camera subjects. lib/ads/launch-assembler.ts reads it
// back and validateAdReadiness refuses a placement that is unrendered, unthumbnailed or unidentified. NOTHING here calls an
// ad account, renders a frame, or spends — partnership / whitelisting is recorded as READINESS metadata only.

export interface VideoAdPackageInput {
  /** From the SESSION — never a body field. */
  brokerageId: string
  userId: string
  campaignId: string
  format: import("@/lib/video/script-structure").VideoAdFormat
  sheet: Omit<import("@/lib/video/script-structure").VideoAdBeatSheetInput, "format">
  master: { inputProps: Record<string, unknown>; brand: { brokerageName?: string | null; licenseLine?: string | null; showEhoMark?: boolean | null } }
  onCameraSubjects?: Array<{ release_id: string; name?: string | null; contact_id?: string | null; attached_by?: string | null }>
  /** WAVE 159 round Z (lane ZRA, B5): the video this package is cut from — a release signed for another video does not cover it. */
  videoId?: string | null
  partnership?: { mode: "none" | "partnership" | "whitelisted"; partnerHandle?: string | null; permissionRecordedAt?: string | null }
  destinationUrl?: string | null
  callToAction?: "LEARN_MORE" | "SIGN_UP" | "CONTACT_US" | "GET_OFFER"
}

export type VideoAdPackageResult =
  | { ok: true; creativeIds: string[]; assetIds: string[]; placementsPerCreative: number; notes: string[] }
  | { ok: false; status: "held" | "escalated" | "refused"; reasons: string[] }

// TOMBSTONE (wave 159, lane ZV) — partnershipReadiness MOVED. SURVIVOR: lib/ads/connectors/ad-payload.ts partnershipReadiness
// (beside validateAdReadiness, which judges its answer), so the launch path re-judges a partnership without loading this engine.

export async function packageVideoAdCreative(svc: ReturnType<typeof createServiceClient>, input: VideoAdPackageInput, deps: {
  planVideoAd?: typeof import("@/lib/video/video-director").planVideoAd
} = {}): Promise<VideoAdPackageResult> {
  if (!input.brokerageId || !input.userId) return { ok: false, status: "refused", reasons: ["not signed in"] }
  // The campaign is THIS tenant's (a bare campaign id never reaches another brokerage's queue).
  const { data: camp, error: campErr } = await svc.from("ad_campaigns").select("id, brokerage_id").eq("id", input.campaignId).eq("brokerage_id", input.brokerageId).maybeSingle()
  if (campErr) return { ok: false, status: "refused", reasons: [`the campaign could not be read: ${campErr.message}`] }
  if (!camp) return { ok: false, status: "refused", reasons: ["no such campaign in this brokerage"] }

  // 1. The beat sheet, compliance-first.
  const planVideoAd = deps.planVideoAd ?? (await import("@/lib/video/video-director")).planVideoAd
  const plan = await planVideoAd({ actor: { userId: input.userId, brokerageId: input.brokerageId } as never, format: input.format, sheet: input.sheet, client: svc })
  if (plan.status === "escalated") return { ok: false, status: "escalated", reasons: [...plan.fairHousingFlags, plan.escalation?.ok ? "a person now reviews it in the approval queue" : `the review row could not be filed: ${plan.escalation?.reason ?? "unknown"}`] }
  if (plan.status === "held") return { ok: false, status: "held", reasons: plan.sheet.held }

  // 2. A real person on camera → a release that covers PAID use, before anything is packaged.
  //    B5 (wave 159 round Z, lane ZRA): the subjects are read by the one parser (onCameraSubjectsOf — who attached each release,
  //    the person it names) and judged against THIS video, so another video's release does not cover it.
  const { verifyOnCameraReleases, onCameraSubjectsOf } = await import("@/lib/video/video-staging")
  const subjects = onCameraSubjectsOf({ video_metadata: { on_camera_subjects: input.onCameraSubjects ?? [] } }).subjects
  const releaseRequired = plan.spec.onCamera === "third_party" || subjects.length > 0
  if (releaseRequired) {
    const v = await verifyOnCameraReleases(svc, { brokerageId: input.brokerageId, subjects, use: "paid", videoId: input.videoId ?? null })
    if (!v.ok) return { ok: false, status: "held", reasons: v.reasons }
  }

  // 3. One master per hook → the placement set.
  const { planPlacementSet } = await import("@/lib/video/media-variant-contract")
  const { hookAngleOfText } = await import("@/lib/video/format-learning")
  const partnership = partnershipReadiness(input.partnership)
  const notes: string[] = [...plan.warnings]
  const creativeIds: string[] = []
  const assetIds: string[] = []
  let placementsPerCreative = 0
  // A star rating is shown only when the producer supplied one. The registered TestimonialReel defaults to five stars
  // (remotion/Root.tsx defaultProps), so a master that just leaves `stars` out would claim a rating no client gave.
  const masterProps: Record<string, unknown> = plan.spec.compositionId === "TestimonialReel"
    ? { ...input.master.inputProps, stars: typeof input.master.inputProps.stars === "number" ? input.master.inputProps.stars : null }
    : { ...input.master.inputProps }
  for (const [i, hook] of plan.sheet.hooks.entries()) {
    const placementPlan = planPlacementSet({ compositionId: plan.spec.compositionId, inputProps: { ...masterProps, hook }, brand: input.master.brand })
    if (!placementPlan.ok) return { ok: false, status: "refused", reasons: placementPlan.refused }
    if (i === 0) notes.push(...placementPlan.notes)
    placementsPerCreative = placementPlan.jobs.length
    const videoAd = {
      version: 1, format: input.format, hook, hook_index: i, hook_angle: hookAngleOfText(hook), beat_sheet: plan.sheet.beats,
      proof: { kind: input.sheet.proof.kind, source: input.sheet.proof.source ?? null, as_of: input.sheet.proof.asOf ?? null, record_id: input.sheet.proof.recordId ?? null },
      composition_id: plan.spec.compositionId,
      placements: placementPlan.jobs.map((j) => ({
        placement: j.placement, ratio: j.ratio, width: j.width, height: j.height, surfaces: j.surfaces,
        render_props: j.inputProps, thumbnail_frame: j.thumbnail.frame,
        // Filled by the render, never invented here — validateAdReadiness refuses the ad until they are.
        media_url: null, thumbnail_url: null,
        // The composition draws the brokerage tag and the Equal Housing Opportunity line in every ad frame (planPlacementSet
        // refused the master otherwise).
        brokerage_identified: true, disclosure_shown: true,
      })),
      captions: placementPlan.captions, brand_intro_seconds: placementPlan.brandIntroSeconds, brand_outro_seconds: placementPlan.brandOutroSeconds,
      partnership, release_required: releaseRequired, on_camera_subjects: input.onCameraSubjects ?? [], video_id: input.videoId ?? null,
    }
    const { data: asset, error: assetErr } = await svc.from("marketing_assets").insert({
      brokerage_id: input.brokerageId, created_by: input.userId, agent_user_id: input.userId,
      asset_name: `${plan.spec.label} — hook ${i + 1}`, asset_type: "video", purpose: "ad", approval_status: "pending",
      visibility_scope: "agent", metadata: { video_ad: videoAd }, variants: { placements: videoAd.placements.map((p) => ({ ratio: p.ratio, width: p.width, height: p.height })) },
      rights: { on_camera_release_required: releaseRequired, on_camera_subjects: input.onCameraSubjects ?? [] },
    }).select("id")
    if (assetErr) return { ok: false, status: "refused", reasons: [`the media asset was refused: ${assetErr.message}`] }
    if (!Array.isArray(asset) || asset.length !== 1) return { ok: false, status: "refused", reasons: ["the media asset write matched no row"] }
    const assetId = String((asset[0] as { id: string }).id)
    assetIds.push(assetId)
    const { data: cr, error: crErr } = await svc.from("ad_creative_variations").insert({
      brokerage_id: input.brokerageId, ad_campaign_id: input.campaignId,
      variation_name: `${plan.spec.label} · hook ${i + 1}`.slice(0, 80),
      headline: hook.slice(0, 60), primary_text: [input.sheet.hold, input.sheet.proof.text].filter((x) => x?.trim()).join(" ").slice(0, 300),
      description: plan.spec.label.slice(0, 60), call_to_action: input.callToAction ?? "LEARN_MORE",
      destination_url: input.destinationUrl ?? null, media_asset_url: null, source_marketing_asset_id: assetId,
      generated_from: "video_ad_beat_sheet", approval_status: "draft",
    }).select("id")
    if (crErr) return { ok: false, status: "refused", reasons: [`the creative was refused: ${crErr.message}`] }
    if (!Array.isArray(cr) || cr.length !== 1) return { ok: false, status: "refused", reasons: ["the creative write matched no row"] }
    creativeIds.push(String((cr[0] as { id: string }).id))
  }
  if (!partnership.ready) notes.push(`partnership / whitelisting is not ready (${partnership.reason}) — the ad cannot launch in that mode until the partner's permission is on record`)
  return { ok: true, creativeIds, assetIds, placementsPerCreative, notes }
}
