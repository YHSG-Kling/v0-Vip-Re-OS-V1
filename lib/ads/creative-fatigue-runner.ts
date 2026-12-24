// lib/ads/creative-fatigue-runner.ts
//
// Live side of the Creative-Fatigue Monitor: persist each ad CTR snapshot into the time-series
// (ad_performance_history), and detect fatigue per campaign — when a creative's CTR has decayed,
// the Ads Manager proposes a GATED refresh (persona-generated recommendation on the inter-manager
// bus). No false alarms on thin data (the pure engine gates that). Read-only on the ad tables.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { computeEngagementDecay, type CtrPoint, type EngagementDecay } from "./ad-engagement-decay"
import { generatePersonaCopy, type CopyGenerator } from "@/lib/kernel/ai-copy"
import type { NextVideoAdChoice } from "@/lib/video/format-learning"

type Svc = ReturnType<typeof createServiceClient>

export interface AdSnapshot {
  brokerageId: string
  adCampaignId?: string | null
  adCreativeId?: string | null
  ctr?: number | null
  impressions?: number | null
  clicks?: number | null
  leads?: number | null
  costPerLead?: number | null
}

/** Append one CTR/cost reading to the time-series (call alongside ingestAdPerformance). */
export async function recordAdPerformanceSnapshot(snap: AdSnapshot, client?: Svc): Promise<boolean> {
  const svc = client ?? createServiceClient()
  try {
    const { error } = await svc.from("ad_performance_history").insert({
      brokerage_id: snap.brokerageId, ad_campaign_id: snap.adCampaignId ?? null, ad_creative_id: snap.adCreativeId ?? null,
      ctr: snap.ctr ?? null, impressions: snap.impressions ?? null, clicks: snap.clicks ?? null,
      leads: snap.leads ?? null, cost_per_lead: snap.costPerLead ?? null,
    })
    // The refusal used to be swallowed into `false` with no message — a PGRST204
    // (absent column) and an RLS refusal were indistinguishable from each other
    // and from a network blip. Name it.
    if (error) console.error("[creative-fatigue-runner] ad_performance_history insert refused:", error.message)
    return !error
  } catch (e) {
    console.error("[creative-fatigue-runner] ad_performance_history insert threw:", (e as Error).message)
    return false
  }
}

async function loadCtrSeries(svc: Svc, brokerageId: string, adCampaignId: string, sinceDays: number): Promise<CtrPoint[]> {
  const since = new Date(Date.now() - sinceDays * 86_400_000).toISOString()
  const { data } = await svc.from("ad_performance_history")
    .select("captured_at, ctr").eq("brokerage_id", brokerageId).eq("ad_campaign_id", adCampaignId)
    .gte("captured_at", since).order("captured_at", { ascending: true }).limit(200)
  return ((data ?? []) as { captured_at: string; ctr: number | null }[])
    .filter((r) => r.ctr != null).map((r) => ({ capturedAt: r.captured_at, ctr: r.ctr as number }))
}

export interface FatigueResult { decay: EngagementDecay; flagged: boolean; signalId?: string; refreshCreativeId?: string }

/** Detect creative fatigue for one campaign and, on a high-risk decay, propose a gated refresh. */
export async function detectCreativeFatigue(
  input: { brokerageId: string; adCampaignId: string; campaignName?: string | null; copyGenerator?: CopyGenerator; escalate?: boolean; sinceDays?: number },
  client?: Svc,
): Promise<FatigueResult> {
  const svc = client ?? createServiceClient()
  const series = await loadCtrSeries(svc, input.brokerageId, input.adCampaignId, input.sinceDays ?? 21)
  const decay = computeEngagementDecay(series)

  if (decay.fatigueRisk !== "high" || input.escalate === false) return { decay, flagged: false }

  const fallback = `Ad ${input.campaignName ?? "campaign"} is fatigued — ${decay.reason}. Refresh the hook/visual and test a new variant before more spend.`
  const draft = await generatePersonaCopy(
    {
      goal: "a short note to the agent that this ad campaign's engagement is decaying and to approve a fresh creative variant",
      facts: [decay.reason, `Down ${Math.round(decay.dropPct * 100)}% from its opening CTR over ${decay.daysLive.toFixed(0)} days`],
      channel: "portal", persona: { audience: "agent", situation: "ad creative fatigue" }, words: 50,
    },
    { body: fallback }, { generator: input.copyGenerator },
  )

  // THE REFRESH ITSELF (was a writer with no reader): the feed message told the
  // agent to "approve a fresh creative variant" but nothing ever generated one —
  // the fatigue alert was pure narration with no actionable draft behind it.
  // Stage the replacement creative the same way proposeCompetitorInspiredCreative
  // (lib/ads/ad-creative-engine.ts) does — AI gateway + a Fair-Housing-safe
  // deterministic fallback — landing as a DRAFT in the SAME ad_creative approval
  // queue a human already reviews.
  let refreshCreativeId: string | undefined
  try {
    const refresh = await proposeFatigueRefreshCreative(input.brokerageId, input.adCampaignId, input.campaignName ?? null, decay, svc)
    refreshCreativeId = refresh.creativeId
  } catch (e) {
    console.error("[creative-fatigue-runner] refresh proposal failed:", (e as Error).message)
  }

  // WAVE 107G (106C open loop) — the MISSION IN PLAY: a non-terminal mission whose subject is this ad
  // campaign (lib/kernel/missions.ts activeMissionsFor, the one mission reader). Its id rides the
  // payload so the Campaign Orchestrator's handler (manager-signals.ts campaign_orchestrator:creative_fatigue
  // → requestCreative) asks the Asset Manager through a structured DELEGATION under that mission instead
  // of the bus. No mission (or a refused read — published in the payload) → the bus route, as before.
  let missionId: string | null = null
  let missionLookupRefused: string | null = null
  try {
    const { activeMissionsFor } = await import("@/lib/kernel/missions")
    const ms = await activeMissionsFor(input.brokerageId, { subject: { type: "ad_campaign", id: input.adCampaignId }, limit: 1 }, svc as any)
    missionLookupRefused = ms.readRefused
    missionId = ms.active[0]?.id ?? null
  } catch (e) { missionLookupRefused = (e as Error)?.message ?? String(e) }

  let signalId: string | undefined
  try {
    const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
    const sig = await publishManagerSignal({
      brokerageId: input.brokerageId, fromManager: "ads_manager", toManager: "campaign_orchestrator",
      signalType: "creative_fatigue", message: draft.body,
      entityType: "ad_campaign", entityId: input.adCampaignId,
      payload: { dropPct: decay.dropPct, decayPerDay: decay.decayPerDay, daysLive: decay.daysLive, refresh_creative_id: refreshCreativeId ?? null, mission_id: missionId, ...(missionLookupRefused ? { mission_lookup_refused: missionLookupRefused } : {}),
        // WAVE 159 round QZ (lane QV, RA07) — THE EVIDENCE the refresh rests on, attributed: the series is written by the
        // provider sync only (a person's imported report no longer feeds it — lib/ads/chatgpt-campaign.ts), its sample and its
        // run. No financial return is claimed: a CTR decay is what was measured, and the refresh is a draft a person approves.
        evidence: { source: "provider_api", series: "ad_performance_history", sample: decay.sample, days_live: decay.daysLive, initial_ctr: decay.initialCtr, current_ctr: decay.currentCtr, reason: decay.reason } },
    }, svc)
    signalId = sig.signalId
  } catch { /* best-effort */ }

  return { decay, flagged: true, signalId, refreshCreativeId }
}

interface GeneratedFatigueCreative { variationName: string; headline: string; primaryText: string; description: string; callToAction: string }
interface FatigueRefreshResult { proposed: boolean; creativeId?: string; reason?: string }

/** Pure deterministic fallback when the AI gateway is unavailable — seller-safe and
 *  Fair-Housing-clean, deliberately a different angle than any prior creative. */
// Module-private since 2026-09-08 — no importer outside this file (category B tranche 3).
function fallbackRefreshCreative(campaignName: string | null, next?: NextVideoAdChoice | null): GeneratedFatigueCreative {
  if (next) {
    // THE LEARNED ROTATION (wave 159, lane ZV): the refresh is the format + hook angle THIS brokerage's own ads say to make
    // next (lib/video/format-learning.ts recommendNextVideoAd), never the tired one — so two brokerages with different results
    // get different refreshes instead of the same stock line.
    const copy = REFRESH_COPY[next.format] ?? REFRESH_COPY.market_update
    return {
      variationName: `Next: ${copy.label} · ${next.hookAngle.replace("_", " ")} hook (${next.basis === "learned" ? "learned" : "testing"})`.slice(0, 80),
      headline: copy.headline[next.hookAngle],
      primaryText: copy.primaryText,
      description: copy.label.slice(0, 60),
      callToAction: "LEARN_MORE",
    }
  }
  return {
    variationName: `Fresh angle — ${campaignName ?? "campaign"} refresh`,
    headline: "New Listings Just Hit the Market",
    primaryText: "See what's new in your area this week and what it could mean for your next move — no pressure, just insight.",
    description: "Fresh local market angle",
    callToAction: "LEARN_MORE",
  }
}

type RefreshAngle = NextVideoAdChoice["hookAngle"]
/** Deterministic, claim-free copy per format × angle (no figure, no result, no testimonial is invented). */
const REFRESH_COPY: Record<string, { label: string; primaryText: string; headline: Record<RefreshAngle, string> }> = {
  market_update: { label: "Market update", primaryText: "One local number that changed, what it means for a decision this season, and where it came from.",
    headline: { value: "The Number That Changed Here", curiosity: "What Changed In Our Market?", social_proof: "What The Closed Sales Show", urgency: "This Month's Market, Explained" } },
  client_testimonial: { label: "Client testimonial", primaryText: "A recent client, in their own recorded words, on what the move was actually like.",
    headline: { value: "What The Move Was Really Like", curiosity: "Would They Do It Again?", social_proof: "In Our Client's Own Words", urgency: "A Move That Just Closed" } },
  neighborhood_spotlight: { label: "Neighborhood spotlight", primaryText: "The places worth knowing in the area, and the housing numbers with their source.",
    headline: { value: "Places Worth Knowing Here", curiosity: "What's Actually Nearby?", social_proof: "What The Local Numbers Show", urgency: "This Season In The Area" } },
  myth_or_tip: { label: "Myth or tip explainer", primaryText: "One common real-estate myth, what actually happens, and where the rule comes from.",
    headline: { value: "One Rule Worth Knowing", curiosity: "Is This Real-Estate Myth True?", social_proof: "What The Contract Actually Says", urgency: "Know This Before You List" } },
  just_sold: { label: "Just sold proof", primaryText: "A home that just closed — the facts from the closed record, and a calm next step.",
    headline: { value: "Just Sold — The Facts", curiosity: "How This One Went", social_proof: "Another One Closed", urgency: "Just Closed This Week" } },
  listing_tour: { label: "Listing tour", primaryText: "A walk through one home — three rooms, one detail each, facts from the listing.",
    headline: { value: "Three Rooms, One Detail Each", curiosity: "What's Behind This Door?", social_proof: "The Details Buyers Check First", urgency: "New On The Market" } },
  local_voices: { label: "Local voices interview", primaryText: "A local, in their own recorded words, on one thing about the area.",
    headline: { value: "Ask A Local", curiosity: "What Would You Tell A Newcomer?", social_proof: "In A Neighbor's Own Words", urgency: "A Local's Take This Week" } },
}

/** Pure: the prompt asking for a NEW angle that avoids the fatigued creative's hook. */
// Module-private since 2026-09-08 — no importer outside this file (category B tranche 3).
function buildFatigueRefreshPrompt(
  campaignName: string | null, brokerageName: string,
  priorHeadline: string | null, priorPrimaryText: string | null, decay: EngagementDecay, next?: NextVideoAdChoice | null,
): string {
  return [
    `You are a senior real-estate ad copywriter for the brokerage "${brokerageName}".`,
    `The running ad creative for campaign "${campaignName ?? "this campaign"}" has FATIGUED: ${decay.reason} (down ${Math.round(decay.dropPct * 100)}% from its opening CTR over ${decay.daysLive.toFixed(0)} days live).`,
    priorHeadline ? `The fatigued headline (for contrast only — do NOT reuse it): "${priorHeadline}"` : "",
    priorPrimaryText ? `The fatigued body (for contrast only — do NOT reuse it): "${priorPrimaryText.slice(0, 300)}"` : "",
    `Write ONE fresh ad creative with a DIFFERENT hook/angle than the fatigued one, aimed at the same audience.`,
    next ? `Make it a ${next.format.replace(/_/g, " ")} with a ${next.hookAngle.replace("_", " ")} hook — ${next.why}.` : "",
    `HARD RULES: Fair Housing compliant (no language about protected classes or who "should" live somewhere); no fabricated claims/prices; concise.`,
    `Return STRICT JSON only: {"variationName":string,"headline":string<=40 chars,"primaryText":string<=125 chars,"description":string<=30 chars,"callToAction":one of LEARN_MORE|SIGN_UP|CONTACT_US|GET_OFFER}`,
  ].filter(Boolean).join("\n")
}

/**
 * Stage a fresh, DIFFERENT-angle ad creative for a fatigued campaign as a draft in the
 * ad_creative approval queue. Idempotent — one open (draft/pending_review) refresh per
 * campaign at a time, so a repeated HIGH-risk read on the same fatigue episode doesn't
 * spam the queue.
 */
// Module-private since 2026-09-08 — no importer outside this file (category B tranche 3).
async function proposeFatigueRefreshCreative(
  brokerageId: string, adCampaignId: string, campaignName: string | null, decay: EngagementDecay, client?: Svc,
): Promise<FatigueRefreshResult> {
  const svc = client ?? createServiceClient()
  // Every read's refusal is READ (CLAUDE.md §3): an unread dupe-check error used to read as "no refresh staged yet".
  const { data: dupe, error: dupeErr } = await svc.from("ad_creative_variations").select("id")
    .eq("ad_campaign_id", adCampaignId).eq("brokerage_id", brokerageId).eq("generated_from", "fatigue_refresh")
    .in("approval_status", ["draft", "pending_review"]).limit(1).maybeSingle()
  if (dupeErr) return { proposed: false, reason: `open refreshes unreadable: ${dupeErr.message}` }
  if (dupe) return { proposed: false, reason: "a refresh is already staged for this campaign" }

  const { data: prior, error: priorErr } = await svc.from("ad_creative_variations")
    .select("headline, primary_text, source_marketing_asset_id").eq("ad_campaign_id", adCampaignId).eq("brokerage_id", brokerageId).eq("approval_status", "approved")
    .order("created_at", { ascending: false }).limit(1).maybeSingle()
  if (priorErr) return { proposed: false, reason: `the running creative is unreadable: ${priorErr.message}` }
  const priorRow = prior as { headline: string | null; primary_text: string | null; source_marketing_asset_id?: string | null } | null

  const { data: brk, error: brkErr } = await svc.from("brokerages").select("name").eq("id", brokerageId).maybeSingle()
  if (brkErr) return { proposed: false, reason: `brokerage unreadable: ${brkErr.message}` }
  const brokerageName = (brk as { name?: string } | null)?.name ?? "Your Brokerage"

  // THE LEARNED NEXT CREATIVE (wave 159, lane ZV). The tired creative's own format + hook angle (its marketing asset's
  // metadata.video_ad) are excluded; the rest is this tenant's first-party results. A learning read that fails leaves `next`
  // null — the refresh still stages, on the generic angle, and says why.
  let next: NextVideoAdChoice | null = null
  let learningNote: string | null = null
  try {
    const { loadVideoAdOutcomes, scoreVideoAdOutcomes, recommendNextVideoAd, hookAngleOfText } = await import("@/lib/video/format-learning")
    let tired: { format: string | null; hookAngle: string | null } | null = null
    if (priorRow?.source_marketing_asset_id) {
      const { data: a, error: aErr } = await svc.from("marketing_assets").select("metadata").eq("id", priorRow.source_marketing_asset_id).eq("brokerage_id", brokerageId).maybeSingle()
      if (!aErr) {
        const v = ((a as { metadata?: Record<string, any> | null } | null)?.metadata ?? {}).video_ad as Record<string, any> | undefined
        if (v && typeof v.format === "string") tired = { format: v.format, hookAngle: typeof v.hook_angle === "string" ? v.hook_angle : hookAngleOfText(String(v.hook ?? "")) }
      }
    }
    const outcomes = await loadVideoAdOutcomes(svc, brokerageId)
    if (outcomes.ok) next = recommendNextVideoAd(scoreVideoAdOutcomes(outcomes.rows), { tired })
    else learningNote = outcomes.error ?? "video-ad outcomes unreadable"
  } catch (e) { learningNote = (e as Error).message }
  if (learningNote) console.error("[creative-fatigue-runner] learned rotation unavailable:", learningNote)

  let creative: GeneratedFatigueCreative = fallbackRefreshCreative(campaignName, next)
  try {
    const { generateAIText } = await import("@/lib/ai/generate")
    const { text } = await generateAIText(
      buildFatigueRefreshPrompt(campaignName, brokerageName, priorRow?.headline ?? null, priorRow?.primary_text ?? null, decay, next),
      { feature: "ad_creative_fatigue_refresh", temperature: 0.7, maxTokens: 400 },
    )
    const parsed = JSON.parse((text.match(/\{[\s\S]*\}/)?.[0]) ?? "{}")
    if (parsed.headline && parsed.primaryText) {
      creative = {
        variationName: String(parsed.variationName ?? creative.variationName).slice(0, 80),
        headline: String(parsed.headline).slice(0, 60),
        primaryText: String(parsed.primaryText).slice(0, 300),
        description: String(parsed.description ?? "").slice(0, 60),
        callToAction: ["LEARN_MORE", "SIGN_UP", "CONTACT_US", "GET_OFFER"].includes(parsed.callToAction) ? parsed.callToAction : "LEARN_MORE",
      }
    }
  } catch { /* fall back to the deterministic creative */ }

  const { data, error } = await svc.from("ad_creative_variations").insert({
    brokerage_id: brokerageId, ad_campaign_id: adCampaignId, variation_name: creative.variationName,
    headline: creative.headline, primary_text: creative.primaryText, description: creative.description,
    call_to_action: creative.callToAction, generated_from: "fatigue_refresh", approval_status: "draft",
  }).select("id").maybeSingle()
  if (error) {
    console.error("[creative-fatigue-runner] refresh creative insert refused:", error.message)
    return { proposed: false, reason: error.message }
  }
  return { proposed: true, creativeId: (data as { id: string } | null)?.id }
}
