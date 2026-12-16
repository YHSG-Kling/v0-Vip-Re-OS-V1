"use server"

/**
 * app/actions/marketing-studio.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * LAYER 9.1 — Marketing Studio Dashboard Server Actions
 *
 * Provides CRUD operations for marketing campaigns, assets, calendar,
 * comments, and tasks. All actions enforce kernel compliance:
 * - canAccessFeature('marketing_studio') gate
 * - applyBrandVoice + evaluateOutbound for AI-generated content
 * - checkBrandCompliance for outbound assets
 * - transitionLifecycle for campaign status changes
 * - processKernelEvent for all creates and status transitions
 *
 * Tables accessed:
 * - Write: marketing_campaigns, marketing_assets, campaign_calendar,
 *          marketing_campaign_comments, marketing_campaign_tasks,
 *          marketing_asset_qr_links
 * - Read:  newsletter_campaigns, direct_mail_campaigns, social_posts,
 *          video_snippets, ai_video_projects, video_scripts_library,
 *          repurposed_content_log, qr_codes
 */

import { generateAIResponse } from "@/lib/ai/models"
import { runComplianceGate } from "@/lib/kernel/marketing/real-estate-compliance-gate"
import { createClient } from "@/lib/supabase/server"
import { recruitCampaignRefusal } from "@/lib/recruiting/stale-recruit-policy"
import { resolveMarketingCampaignType } from "@/lib/kernel/marketing"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import {
  incrementFeatureUsage,
} from "@/lib/kernel/0.1-feature-access"
import { mayUseFeature } from "@/lib/billing/billing-access"
import { evaluateOutbound } from "@/lib/kernel/compliance"
import { applyBrandVoice } from "@/lib/kernel/brand-voice"
import { checkBrandCompliance } from "@/lib/kernel/brand-compliance"
import { transitionLifecycle } from "@/lib/kernel/lifecycle"
import type { ActorRole, Persona, MessageType } from "@/lib/kernel/types"
import { KernelEvent } from "@/lib/kernel/events"
import { processKernelEvent } from "@/lib/kernel/notification-engine"
import { linkQrToAsset, unlinkQrFromAsset, getAssetQrLinks, getQrCodePerformance } from "@/lib/marketing/qr-asset-linker"
// ★ ACT-AS SEAM ★ resolveWriteContext mints QR rows (createQrCodeAction). The
// reader-seam import (resolveActingContext) left with renderQrImageAction —
// see the tombstone below getMarketingStudioDashboard's predecessor block.
import { resolveWriteContext, decideClaimedTenant } from "@/lib/platform/acting-context"
import {
  renderQrPng,
  isQrDestinationType,
  isQrPurpose,
  type QrDestinationType,
  type QrPurpose,
} from "@/lib/marketing/tracked-qr"
// WAVE 152 (152J): the studio's two QR doors mint through lane 152C's GOVERNED mint — destination safety (https, the
// tenant's verified hosts + the allow-list, no loop, no personal data), the session creator, a tenant check on the
// campaign, an idempotency key and ledger evidence (marketing.qr.mint) — instead of the raw registry writer.
import { mintGovernedQr, type QrActor } from "@/lib/marketing/qr-governance"
import { getStaffAgentContext } from "@/lib/auth/require-caller"

// ─── TYPES ────────────────────────────────────────────────────────────────────

export type CampaignStatus = "draft" | "pending_approval" | "approved" | "live" | "paused" | "ended"
export type AssetApprovalStatus = "pending" | "approved" | "rejected"
export type VisibilityScope = "agent" | "team" | "brokerage"

/**
 * THE CAMPAIGN'S AUDIENCE, in the spelling the resolver actually reads.
 *
 * `marketing_campaigns` carries the same idea TWICE and the two halves point in
 * opposite directions:
 *
 *   · `target_audience` (jsonb) — WRITTEN here and at app/crm/page.tsx:2130, and
 *     read by NOTHING that resolves an audience. A free-form blob.
 *   · `audience_personas` / `audience_generations` / `audience_age_segs` /
 *     `audience_lead_source_tags` / `audience_buyer_stages` /
 *     `audience_contact_ids` (scripts/1046-marketing-audience-and-customer-
 *     onboarding.sql:31-38, GIN-indexed at :55-57) — READ by the launch gate
 *     (lib/marketing/campaign-publisher.ts:47-67) and by the touchpoint recorder
 *     (lib/kernel/marketing.ts:1141), and written by NOBODY.
 *
 * The typed set is the SURVIVOR: it has the readers, the index and the resolver
 * (lib/marketing/audience-resolver.ts). `target_audience` is kept because it is
 * still a human-readable note on the row, but it is no longer the only thing a
 * campaign author's audience choice lands in.
 *
 * WHY THIS IS NOT COSMETIC. resolveCampaignAudience treats an EMPTY criteria
 * array as "no filter" (lib/marketing/audience-resolver.ts:64) — so with all six
 * columns writerless, every campaign resolved to EVERY CONTACT IN THE BROKERAGE,
 * capped only by that resolver's `.limit(5000)`. publishMarketingCampaignSafe
 * then measured deliverability against that whole book and flipped the campaign
 * to `live`, and distributeVideoAsset recorded a touchpoint against every one of
 * them. An audience filter nothing can write is not a dormant feature; it is a
 * blast radius.
 */
export interface CampaignAudienceParams {
  /** contacts.contact_persona */
  audiencePersonas?: string[]
  /** generational cohort, post-filtered from contacts.age_range */
  audienceGenerations?: string[]
  /** contacts.age_range */
  audienceAgeSegs?: string[]
  /** contacts.source_family */
  audienceLeadSourceTags?: string[]
  /** contacts.buyer_stage */
  audienceBuyerStages?: string[]
  /** Explicit pinned list — overrides every criterion above in the resolver. */
  audienceContactIds?: string[]
}

export interface CreateCampaignParams extends CampaignAudienceParams {
  campaignName: string
  // WAVE 159 (159I): "recruitment" left this vocabulary — recruiting is not a customer marketing campaign (createCampaign refuses it).
  // 159K2 follow-up 2: one of the live CHECK's words (lib/kernel/marketing.ts MARKETING_CAMPAIGN_TYPES, derived from the generated
  // vocabulary cache) — createCampaign asks resolveMarketingCampaignType before the session and the insert.
  campaignType: string
  listingId?: string
  targetAudience?: Record<string, unknown>
  budgetTotal?: number
  scheduledStartAt?: string
  scheduledEndAt?: string
  visibilityScope?: VisibilityScope
}

export interface UpdateCampaignParams extends CampaignAudienceParams {
  campaignId: string
  campaignName?: string
  targetAudience?: Record<string, unknown>
  budgetTotal?: number
  scheduledStartAt?: string
  scheduledEndAt?: string
}

/**
 * Map the audience params onto the six live columns.
 *
 * `"use server"` files export only async functions (CLAUDE.md §4), so this is a
 * module-local helper and deliberately NOT exported — an exported sync helper
 * here would be a public HTTP endpoint that cannot be one.
 *
 * `mode: "insert"` writes a floor for the five text[] columns, which are
 * `NOT NULL DEFAULT '{}'` — passing `undefined` would be fine, but writing `[]`
 * makes the row say plainly "no criterion", which is what the resolver reads.
 * `mode: "patch"` writes ONLY what the caller named, so an update that touches
 * the budget cannot silently clear the audience.
 */
function audienceColumns(
  params: CampaignAudienceParams,
  mode: "insert" | "patch",
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const put = (column: string, value: string[] | undefined, floor: unknown) => {
    if (value !== undefined) out[column] = value
    else if (mode === "insert") out[column] = floor
  }
  put("audience_personas", params.audiencePersonas, [])
  put("audience_generations", params.audienceGenerations, [])
  put("audience_age_segs", params.audienceAgeSegs, [])
  put("audience_lead_source_tags", params.audienceLeadSourceTags, [])
  put("audience_buyer_stages", params.audienceBuyerStages, [])
  // audience_contact_ids is NULLABLE uuid[] and the resolver reads
  // `?? undefined` — an empty array would read as "pinned to nobody", so the
  // floor for this one is NULL, not [].
  put("audience_contact_ids", params.audienceContactIds, null)
  return out
}

export interface CreateAssetParams {
  campaignId?: string
  assetType: "video" | "snippet" | "script" | "graphic" | "template" | "social_post" | "newsletter" | "blog" | "podcast" | "mailer" | "ad_creative" | "qr"
  assetName: string
  sourceTable?: string
  sourceId?: string
  assetUrl?: string
  thumbnailUrl?: string
  previewText?: string
  tags?: string[]
  visibilityScope?: VisibilityScope
  /** assetType "qr" only: the SEMANTIC destination the code stands for. The
   *  action mints a TRACKED code in the QR registry (qr_codes) for it and
   *  stores that code's PNG as the asset — never a raw-URL QR (wave 81D). */
  qrTargetUrl?: string
  /** WAVE 155 (155D, D4): the piece SPEAKS FOR the brokerage or a team — the actor needs a delegated marketing grant (or the
   *  natural authority: an in-scope admin / the team's lead); the brand, sender and return address are the principal's
   *  (resolveActingSender), never the platform's or another office's. */
  actsFor?: "brokerage" | "team"
  teamId?: string
  /** WAVE 157 (157B, D16/D20): prepare this piece FOR one agent (a users.id) — the session seat needs a LIVE delegated grant
   *  for that agent (lib/kernel/approval-authority.ts resolveAgentMarketingGrant); the piece is the agent's, in the agent's
   *  voice, and carries the preparer, grant and version (lib/marketing/agent-delegated-work.ts prepareDelegatedAsset). */
  forAgentUserId?: string
  listingId?: string
  contactId?: string
}

export interface CreateCalendarEventParams {
  campaignId?: string
  /** campaign_calendar.event_type — exactly the column's CHECK. This used to
   *  include "meeting" and "go_live", which the column has never accepted, so
   *  the type vouched for an INSERT that could only fail. */
  eventType: "publish" | "send" | "launch" | "review" | "deadline" | "podcast_release" | "mail_drop"
  channel?: string
  title: string
  scheduledAt: string
  relatedTable?: string
  relatedId?: string
  notes?: string
}

export interface CreateCommentParams {
  campaignId: string
  commentBody: string
}

export interface CreateTaskParams {
  campaignId: string
  title: string
  description?: string
  assignedUserId?: string
  dueAt?: string
}

// ─── FEATURE GATE HELPER ──────────────────────────────────────────────────────

async function assertMarketingStudioAccess(userId: string): Promise<{ allowed: boolean; reason?: string }> {
  const access = await mayUseFeature(userId, "marketing_studio")
  if (!access.allowed) {
    const reason = access.reason === "Feature does not exist"
      ? "Marketing Studio is not yet enabled for your account. Contact your administrator to enable it."
      : access.reason
    return { allowed: false, reason }
  }
  return { allowed: true }
}

// ─── CAMPAIGN ACTIONS ─────────────────────────────────────────────────────────

export async function createCampaign(params: CreateCampaignParams) {
  // WAVE 159 (159I): the word "recruit" never makes a customer sales campaign — its audience is the consumer contact book.
  const recruitRefusal = recruitCampaignRefusal(params.campaignType)
  if (recruitRefusal) return { success: false, error: recruitRefusal }
  // ONE VOCABULARY (CLAUDE.md §6, 159K2 follow-up 2): a type the live CHECK refuses is refused HERE, in words with the list,
  // before the session is asked and before the insert — the database used to refuse it whole with a constraint message.
  const type = resolveMarketingCampaignType(params.campaignType)
  if (!type.ok) return { success: false, error: type.error }
  try {
    const { userId, agentId, brokerageId } = await getAgentContext()
    const access = await assertMarketingStudioAccess(userId)
    if (!access.allowed) {
      return { success: false, error: access.reason ?? "Access to Marketing Studio denied" }
    }
    const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
    return resultFamily(await ledgerSessionAction({ brokerageId: brokerageId ?? "", action: "marketing.campaign.create", actor: { type: "user", userId: userId }, subject: { type: "marketing_campaign" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { campaign_type: params.campaignType, listing_id: params.listingId ?? null } }, async () => {

    const supabase = await createClient()

    const { data: campaign, error } = await supabase
      .from("marketing_campaigns")
      .insert({
        brokerage_id: brokerageId,
        agent_user_id: userId,
        created_by: userId,
        campaign_name: params.campaignName,
        campaign_type: type.campaignType,
        listing_id: params.listingId ?? null,
        target_audience: params.targetAudience ?? {},
        ...audienceColumns(params, "insert"),
        budget_total: params.budgetTotal ?? 0,
        budget_spent: 0,
        scheduled_start_at: params.scheduledStartAt || null,
        scheduled_end_at: params.scheduledEndAt || null,
        visibility_scope: params.visibilityScope ?? "agent",
        status: "draft",
      })
      .select("id, status")
      .maybeSingle()

    if (error) {
      console.error("[v0] Error creating campaign:", error)
      return { success: false, error: error.message }
    }
    // A resolved insert with no row back is a refusal (CLAUDE.md §3) — never a created campaign.
    if (!campaign) return { success: false, error: "Campaign not created — the database returned no row for it." }

    // Emit kernel event
    await processKernelEvent({
      event: KernelEvent.MARKETING_CAMPAIGN_CREATED,
      brokerageId: brokerageId!,
      entityType: "marketing_campaign",
      entityId: campaign.id,
    }).catch((err) => console.error("[MarketingStudio] Kernel event failed:", err))

    await incrementFeatureUsage(userId, "marketing_studio")

    return { success: true, campaign }
    }))
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create campaign"
    console.error("[MarketingStudio] createCampaign error:", message)
    return { success: false, error: message }
  }
}

export async function getCampaigns(filters?: {
  status?: CampaignStatus
  campaignType?: string
  listingId?: string
}) {
  const { userId, brokerageId } = await getAgentContext()
  const supabase = await createClient()

  // If no brokerageId, return empty campaigns
  if (!brokerageId) {
    return { success: true, campaigns: [] }
  }

  let query = supabase
    .from("marketing_campaigns")
    .select(`
      *,
      listing:listings(id, address, city, state, list_price),
      assets:marketing_assets(count),
      tasks:marketing_campaign_tasks(count)
    `)
    .eq("brokerage_id", brokerageId)
    .order("created_at", { ascending: false })

  // Visibility filter — agent sees own + team + brokerage level
  // Filter on agent_user_id (stores userId/auth-user-id, not agents.id)
  if (userId) {
    query = query.or(`agent_user_id.eq.${userId},visibility_scope.eq.brokerage`)
  } else {
    // If no userId, only show brokerage-wide campaigns
    query = query.eq("visibility_scope", "brokerage")
  }

  if (filters?.status) {
    query = query.eq("status", filters.status)
  }
  if (filters?.campaignType) {
    query = query.eq("campaign_type", filters.campaignType)
  }
  if (filters?.listingId) {
    query = query.eq("listing_id", filters.listingId)
  }

  const { data: campaigns, error } = await query

  if (error) {
    console.error("[v0] Error fetching campaigns:", error)
    return { success: false, error: error.message, campaigns: [] }
  }

  return { success: true, campaigns: campaigns ?? [] }
}

export async function getCampaignById(campaignId: string) {
  const { brokerageId } = await getAgentContext()
  const supabase = await createClient()

  const { data: campaign, error } = await supabase
    .from("marketing_campaigns")
    .select(`
      *,
      listing:listings(id, address, city, state, list_price, mls_number),
      assets:marketing_assets(*),
      tasks:marketing_campaign_tasks(id, campaign_id, title, description, status, assigned_user_id, due_at, created_at, updated_at),
      comments:marketing_campaign_comments(id, campaign_id, comment_body, author_user_id, created_at, author:users(id, first_name, last_name)),
      calendar_events:campaign_calendar(*)
    `)
    .eq("id", campaignId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  if (error) {
    console.error("[v0] Error fetching campaign:", error)
    return { success: false, error: error.message }
  }

  return { success: true, campaign }
}

export async function updateCampaign(params: UpdateCampaignParams) {
  const { userId, brokerageId } = await getAgentContext()
  const access = await assertMarketingStudioAccess(userId)
  if (!access.allowed) {
    return { success: false, error: access.reason ?? "Access to Marketing Studio denied" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: brokerageId ?? "", action: "marketing.campaign.update", actor: { type: "user", userId: userId }, subject: { type: "marketing_campaign", id: params.campaignId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {

  const supabase = await createClient()

  const updateData: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (params.campaignName !== undefined) updateData.campaign_name = params.campaignName
  if (params.targetAudience !== undefined) updateData.target_audience = params.targetAudience
  if (params.budgetTotal !== undefined) updateData.budget_total = params.budgetTotal
  if (params.scheduledStartAt !== undefined) updateData.scheduled_start_at = params.scheduledStartAt || null
  if (params.scheduledEndAt !== undefined) updateData.scheduled_end_at = params.scheduledEndAt || null
  Object.assign(updateData, audienceColumns(params, "patch"))

  const { error } = await supabase
    .from("marketing_campaigns")
    .update(updateData)
    .eq("id", params.campaignId)
    .eq("brokerage_id", brokerageId)

  if (error) {
    console.error("[v0] Error updating campaign:", error)
    return { success: false, error: error.message }
  }

  return { success: true }
  })
}

export async function transitionCampaignStatus(
  campaignId: string,
  toStatus: CampaignStatus
) {
  const { userId, brokerageId } = await getAgentContext()
  const access = await assertMarketingStudioAccess(userId)
  if (!access.allowed) {
    return { success: false, error: access.reason ?? "Access to Marketing Studio denied" }
  }

  const supabase = await createClient()

  // Get current status
  const { data: campaign, error: fetchError } = await supabase
    .from("marketing_campaigns")
    .select("id, status")
    .eq("id", campaignId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  if (fetchError || !campaign) {
    return { success: false, error: "Campaign not found" }
  }

  const fromStatus = campaign.status

  // ── DNC & COMPLIANCE CHECK BEFORE LAUNCH ────────────────────────────────────
  if (toStatus === "live") {
    // Get campaign details including content and channel
    const { data: fullCampaign } = await supabase
      .from("marketing_campaigns")
      .select("*, assets:marketing_assets(*)")
      .eq("id", campaignId)
      .single()

    if (fullCampaign) {
      // Extract actual copy text from campaign assets — never use URLs as compliance content
      const campaignContent = fullCampaign.assets
        ?.map((asset: any) =>
          asset.copy_text || asset.content_text || asset.preview_text || asset.description || asset.headline || asset.asset_name
        )
        .filter(Boolean)
        .join(" ") || fullCampaign.campaign_name

      // Determine channel and message type
      const campaignType = fullCampaign.campaign_type || "email"
      const channel = campaignType.includes("email") ? "email" : 
                     campaignType.includes("sms") ? "sms" :
                     campaignType.includes("social") ? "social_media" : "email"
      
      const messageType: MessageType = campaignType.includes("email") ? "email" :
                                       campaignType.includes("sms") ? "sms" :
                                       "social"

      // Fair-housing + misleading-claim compliance gate (broadcast — no specific contact)
      const complianceResult = await evaluateOutbound({
        actorContext: { brokerageId: brokerageId!, userId: userId!, role: "agent" as any },
        journeyType: "seller" as any,
        persona: "homeowner" as any,
        messageType,
        content: campaignContent,
        contact: undefined,
      })
      if (!complianceResult.allowed) {
        return {
          success: false,
          error: `Campaign failed compliance review: ${complianceResult.violations?.join(", ") ?? "Unknown violation"}`,
        }
      }

      // Apply brand voice to campaign content.
      // Brand voice violation checking is already performed inside evaluateOutbound (Gate 1)
      // above — do NOT call applyBrandVoice a second time for violation checking.
      // This single call transforms the content with the correct tone/style.
      const brandVoiceResult = await applyBrandVoice({
        brokerageId: brokerageId!,
        actorUserId: userId!,
        actorRole: "agent" as ActorRole,
        journeyType: "seller",
        persona: "homeowner" as Persona,
        messageType,
        content: campaignContent,
      })

      console.log("[v0] Campaign passed compliance and brand voice checks")
    }
  }

  // Use kernel lifecycle transition
  const result = await transitionLifecycle({
    brokerageId: brokerageId!,
    entityType: "marketing_campaign_machine" as any,
    entityId: campaignId,
    fromState: fromStatus,
    toState: toStatus,
    actorUserId: userId,
    eventType: `marketing_campaign_${toStatus}`,
    metadata: { from: fromStatus, to: toStatus },
  })

  if (!result.ok) {
    return { success: false, error: result.error }
  }

  // Update launched_at / completed_at timestamps
  const updateData: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (toStatus === "live") updateData.launched_at = new Date().toISOString()
  if (toStatus === "ended") updateData.completed_at = new Date().toISOString()

  const { error: campaignStatusErr } = await supabase
    .from("marketing_campaigns")
    .update(updateData)
    .eq("id", campaignId)
  if (campaignStatusErr) return { success: false, error: `Could not update the campaign status: ${campaignStatusErr.message}` }

  return { success: true, activityId: result.activityId }
}

// ─── ASSET ACTIONS ────────────────────────────────────────────────────────────

export async function createAsset(params: CreateAssetParams) {
  try {
    const { userId, agentId, brokerageId, userType: ctxUserType } = await getStaffAgentContext()
    const access = await assertMarketingStudioAccess(userId)
    if (!access.allowed) {
      return { success: false, error: access.reason ?? "Access to Marketing Studio denied" }
    }

    // WAVE 157 (157B): PREPARED FOR ONE AGENT — the grant is checked server-side at this write; the service client is used
    // only AFTER that gate (the row belongs to the agent, not to the session seat).
    if (params.forAgentUserId) {
      if (!brokerageId || !userId) return { success: false, error: "Your workspace couldn't be confirmed. Sign in again." }
      if (params.actsFor || (params.visibilityScope && params.visibilityScope !== "agent")) return { success: false, error: "A piece prepared for one agent speaks for that agent only — not for a team or the brokerage." }
      const { createServiceClient } = await import("@/lib/supabase/service")
      const svc = createServiceClient()
      const { prepareDelegatedAsset } = await import("@/lib/marketing/agent-delegated-work")
      // QR ART FOR THE AGENT (ruling 6 — QR ownership): the grant first, then the ONE governed mint files the code to THE AGENT
      // (actor.agentId = the agent: qr_codes.agent_id, so scans attribute to the agent); the preparer is the minting seat on the
      // record (created_by_user_id) and the mint's own scope rule still decides whether this seat may file to that agent.
      let qrAssetUrl: string | null = null, qrId: string | null = null
      if (params.assetType === "qr") {
        const target = (params.qrTargetUrl ?? "").trim()
        if (!target) return { success: false, error: "A QR asset needs the page it should open. Paste the destination link, then create it again." }
        const { resolveAgentMarketingGrant } = await import("@/lib/kernel/approval-authority")
        const g = await resolveAgentMarketingGrant(svc as never, { brokerageId, staffUserId: userId, principalUserId: params.forAgentUserId, op: "prepare", kind: "qr" })
        if (!g.ok) return { success: false, error: `You can't prepare a QR code for this agent: ${g.reason}.` }
        const label = params.assetName.trim().replace(/\s+/g, " ").slice(0, 120)
        const minted = await mintStudioQr({
          idempotencyKey: `studio_asset.${studioKeyDigest(`${g.principal.agentId}|${label.toLowerCase()}`)}`,
          label, targetUrl: target, destinationType: "other", purpose: "general",
          marketingCampaignId: params.campaignId ?? null, channel: "marketing_studio", source: "studio_asset",
        }, { brokerageId, userId, agentId: g.principal.agentId, userType: ctxUserType })
        if (!minted.ok) return { success: false, error: minted.message }
        qrAssetUrl = minted.imageDataUrl; qrId = minted.id
      }
      const r = await prepareDelegatedAsset(svc as never, { userId, brokerageId, userType: ctxUserType ?? null }, {
        principalUserId: params.forAgentUserId, assetType: params.assetType, assetName: params.assetName, previewText: params.previewText ?? null,
        assetUrl: qrAssetUrl ?? params.assetUrl ?? null, thumbnailUrl: params.thumbnailUrl ?? null, campaignId: params.campaignId ?? null,
        listingId: params.listingId ?? null, contactId: params.contactId ?? null, tags: params.tags ?? [],
        ...(qrId ? { sourceTable: "qr_codes", sourceId: qrId } : {}),
      })
      if (r.success && qrId) {
        const { error: linkError } = await svc.from("marketing_asset_qr_links").insert({ brokerage_id: brokerageId, marketing_asset_id: r.assetId, qr_code_id: qrId, placement_type: "flyer" })
        if (linkError) console.error("[MarketingStudio] delegated QR registered but the asset link was refused:", linkError.message)
      }
      return r.success ? { success: true, asset: { id: r.assetId }, qrCodeId: qrId } : { success: false, error: r.error }
    }

    const supabase = await createClient()

    // D4 (wave 155, lane 155D): a brokerage-voice piece (or an explicit team-voice one) needs authority to speak for that
    // principal and carries the principal's brand — at 9d9626b9 any seat could stamp visibility_scope 'brokerage' from the
    // request body and publish in the brokerage's name.
    const actsFor: "brokerage" | "team" | null = params.actsFor ?? (params.visibilityScope === "brokerage" ? "brokerage" : null)
    let actingBrand: Record<string, unknown> | null = null
    if (actsFor) {
      if (!brokerageId || !userId) return { success: false, error: "Your workspace couldn't be confirmed. Sign in again." }
      const { resolveActingSender } = await import("@/lib/kernel/approval-authority")
      const sender = await resolveActingSender(undefined, { brokerageId, actorUserId: userId, actorUserType: ctxUserType ?? null, actsFor, teamId: params.teamId ?? null })
      if (!sender.ok) return { success: false, error: sender.reason }
      actingBrand = { level: sender.level, team_id: sender.teamId, brand_name: sender.brandName, return_address: sender.returnAddress, voice_sources: sender.voiceSources, signature_source: sender.signatureSource, acted_by: userId, basis: sender.basis }
    }

    // A QR ASSET IS A REGISTERED CODE (wave 81D — owner: "any qrcode that gets
    // created for assets are added to the qrcode management"). The studio used
    // to encode the typed URL straight into a PNG on the client, so the asset's
    // QR existed nowhere but the image: no slug, no scan tracking, invisible to
    // both QR boards. Now the ONE minter records it (idempotent per asset name
    // within the tenant, purpose 'general', destination 'other'), the PNG stored
    // on the asset encodes the TRACKED scan URL, and the code is linked to the
    // asset row through marketing_asset_qr_links so the board can name it.
    let assetUrl = params.assetUrl ?? null
    let mintedQrId: string | null = null
    if (params.assetType === "qr") {
      const target = (params.qrTargetUrl ?? "").trim()
      if (!target) return { success: false, error: "A QR asset needs the page it should open. Paste the destination link, then create it again." }
      if (!brokerageId || !userId) return { success: false, error: "QR codes are registered to an account, and yours couldn't be confirmed. Sign in again, then create the asset." }
      const assetName = params.assetName.trim().replace(/\s+/g, " ").slice(0, 120)
      // One asset name = one code in this account (the earlier per-name idempotency, now a ledger key — the person's
      // label is the asset's name, never a `studio_asset:` system namespace, which the governed mint reserves).
      const minted = await mintStudioQr({
        idempotencyKey: `studio_asset.${studioKeyDigest(assetName.toLowerCase())}`,
        label: assetName,
        targetUrl: target,
        destinationType: "other",
        purpose: "general",
        marketingCampaignId: params.campaignId ?? null,
        channel: "marketing_studio",
        source: "studio_asset",
      }, { brokerageId, userId, agentId: agentId ?? null, userType: ctxUserType })
      if (!minted.ok) return { success: false, error: minted.message }
      assetUrl = minted.imageDataUrl
      mintedQrId = minted.id
    }

    const { data: asset, error } = await supabase
      .from("marketing_assets")
      .insert({
        brokerage_id: brokerageId,
        agent_user_id: userId,
        created_by: userId,
        campaign_id: params.campaignId ?? null,
        asset_type: params.assetType,
        asset_name: params.assetName,
        source_table: params.sourceTable ?? null,
        source_id: params.sourceId ?? null,
        asset_url: assetUrl,
        thumbnail_url: params.thumbnailUrl ?? null,
        preview_text: params.previewText ?? null,
        tags: params.tags ?? [],
        visibility_scope: actsFor === "brokerage" ? "brokerage" : actsFor === "team" ? "team" : params.visibilityScope ?? "agent",
        ...(actsFor === "team" ? { team_id: params.teamId ?? null } : {}),
        ...(actingBrand ? { brand: actingBrand } : {}),
        approval_status: "pending",
      })
      .select("id")
      .maybeSingle()

    if (error) {
      console.error("[v0] Error creating asset:", error)
      return { success: false, error: error.message }
    }

    // Link the registered code to its asset (the board resolves the asset name
    // through this row). Read the error: a refused link is reported, not lost.
    // placement_type is the LIVE CHECK vocabulary (scripts/check-vocabularies.ts
    // marketing_asset_qr_links: flyer | listing_asset | mailer | podcast_landing |
    // social_landing | video_endcard) — a studio QR asset is print material, so
    // 'flyer'. (qr-asset-linker's QrPlacementType now IS this vocabulary — wave 82D.)
    if (mintedQrId && asset?.id) {
      const { error: linkError } = await supabase
        .from("marketing_asset_qr_links")
        .insert({ brokerage_id: brokerageId, marketing_asset_id: asset.id, qr_code_id: mintedQrId, placement_type: "flyer" })
      if (linkError) console.error("[MarketingStudio] QR asset registered but the asset link was refused:", linkError.message)
    }

    return { success: true, asset, qrCodeId: mintedQrId }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create asset"
    console.error("[MarketingStudio] createAsset error:", message)
    return { success: false, error: message }
  }
}

export async function getAssets(filters?: {
  campaignId?: string
  assetType?: string
  approvalStatus?: AssetApprovalStatus
}) {
  const { userId, brokerageId } = await getAgentContext()
  const supabase = await createClient()

  // If no brokerageId, return empty assets
  if (!brokerageId) {
    return { success: true, assets: [] }
  }

  let query = supabase
    .from("marketing_assets")
    .select("*, qr_links:marketing_asset_qr_links(id, qr_code_id, placement_type)")
    .eq("brokerage_id", brokerageId)
    .order("created_at", { ascending: false })

  // Filter on agent_user_id (stores userId/auth-user-id, not agents.id)
  if (userId) {
    query = query.or(`agent_user_id.eq.${userId},visibility_scope.eq.brokerage`)
  } else {
    query = query.eq("visibility_scope", "brokerage")
  }

  if (filters?.campaignId) {
    query = query.eq("campaign_id", filters.campaignId)
  }
  if (filters?.assetType) {
    query = query.eq("asset_type", filters.assetType)
  }
  if (filters?.approvalStatus) {
    query = query.eq("approval_status", filters.approvalStatus)
  }

  const { data: assets, error } = await query

  if (error) {
    console.error("[v0] Error fetching assets:", error)
    return { success: false, error: error.message, assets: [] }
  }

  // Wave 106 (106C integration): the studio is an AGENT-FACING surface — cost_usd / generation_model /
  // performance cost never reach it (CLAUDE.md §5); admins read cost on the Command Center allocation card.
  const { redactForAudience } = await import("@/lib/kernel/media-intelligence")
  return { success: true, assets: (assets ?? []).map((a: any) => redactForAudience(a, "agent")) }
}

export async function approveAsset(assetId: string) {
  const { userId, brokerageId, userType } = await getStaffAgentContext()
  const access = await assertMarketingStudioAccess(userId)
  if (!access.allowed) {
    return { success: false, error: access.reason ?? "Access to Marketing Studio denied" }
  }
  if (!brokerageId || !userId) return { success: false, error: "No workspace on your session; nothing was approved." }

  // WAVE 157 (157B, D20): a piece PREPARED FOR AN AGENT is approved through the delegated rule — the agent's own
  // authorization plus the tenant's configured review, never by its preparer, only at the submitted version. The same
  // brand + real-estate (fair-housing) gates below run first, after the approver is decided.
  const delegated = await delegatedAssetOf(brokerageId, assetId)
  if (!delegated.ok) return { success: false, error: delegated.error }
  if (delegated.delegated) {
    const { approveDelegatedAsset } = await import("@/lib/marketing/agent-delegated-work")
    const r = await approveDelegatedAsset(delegated.svc as never, { userId, brokerageId, userType: userType ?? null }, assetId, new Date(), () => approvalContentGates(assetId, brokerageId, userId))
    return r.success ? { success: true, approved: r.approved, missingReviews: r.missing } : { success: false, error: r.error, violations: r.violations }
  }

  // WHO MAY APPROVE (wave 155, lane 155D — owner R7): the ONE marketing rule (lib/kernel/approval-authority.ts
  // decideMarketingApproval) — owner, team lead, assigned compliance / TC, an in-scope admin, a delegated office. At
  // 9d9626b9 any seat with the studio feature approved any asset in the tenant (another office's included).
  const { requireMarketingApprover, marketingAssetFingerprint, marketingScopeKey } = await import("@/lib/kernel/approval-authority")
  const authority = await requireMarketingApprover({ brokerageId, approverUserId: userId, approverUserType: userType ?? null, table: "marketing_assets", id: assetId, authority: "content_brand" })
  if (!authority.ok) return { success: false, error: authority.reason }

  const supabase = await createClient()

  const gates = await approvalContentGates(assetId, brokerageId, userId)
  if (!gates.ok) return { success: false, error: gates.error, violations: gates.violations }

  // COUNTED (CLAUDE.md §3): an update that matches nothing resolves exactly like one that
  // worked, so a wrong-tenant or already-gone asset would report "approved". .select() the
  // update and treat zero rows as the refusal it is.
  // THE APPROVAL STAMP: the version approved (fingerprint of the substantive fields) + its scope. A later substantive edit
  // changes the fingerprint and the catalog re-opens the approval (inheritance only on identical scope AND version).
  const row = authority.row as Record<string, unknown>
  const priorMeta = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata) ? (row.metadata as Record<string, unknown>) : {}
  const nowIso = new Date().toISOString()
  // THE ONE WRITE LOCK ON A DESIGN ROW (lib/design-studio/design-store.ts designWriteLock — integrator, 2026-12-08): this
  // writes back the metadata it READ, so on a Design Studio row an autosave that landed after that read would be undone (the
  // document and its revision rolled back). The update matches only while the design's write seq is still the one read; a
  // row with no design matches as before and its metadata is written byte-identical.
  const { designWriteLock, DESIGN_WRITE_LOCK } = await import("@/lib/design-studio/design-store")
  const lock = designWriteLock(priorMeta, { ...priorMeta, approval: { fingerprint: marketingAssetFingerprint(row), scope_key: marketingScopeKey(authority.scope), approved_by: userId, approved_at: nowIso, authority: "content_brand", basis: authority.decision.basis } })
  const { data: approved, error } = await supabase
    .from("marketing_assets")
    .update({
      approval_status: "approved",
      metadata: lock.metadata,
      updated_at: nowIso,
    })
    .eq("id", assetId)
    .filter(DESIGN_WRITE_LOCK, lock.op, lock.value)
    .eq("brokerage_id", brokerageId)
    .select("id")

  if (error) {
    console.error("[v0] Error approving asset:", error)
    return { success: false, error: error.message }
  }
  if (!approved || approved.length === 0) {
    return { success: false, error: "That asset is not in your brokerage, no longer exists, or changed while you were approving it; nothing was approved. Reload it and look again." }
  }

  return { success: true }
}

/** The approval's content gates (brand compliance + the real-estate / fair-housing gate) — ONE body for the owner path and
 *  the delegated path. Module-private (a "use server" file's exports are public endpoints, §4). */
async function approvalContentGates(assetId: string, brokerageId: string, userId: string): Promise<{ ok: true } | { ok: false; error: string; violations: string[] }> {
  const complianceResult = await checkBrandCompliance({ contentType: "listing_media", contentId: assetId, brokerageId })
  if (!complianceResult.passed) return { ok: false, error: `Brand compliance failed: ${complianceResult.violations.join(", ")}`, violations: complianceResult.violations }
  const supabase = await createClient()
  const { data: asset } = await supabase.from("marketing_assets").select("asset_type, preview_text").eq("id", assetId).eq("brokerage_id", brokerageId).maybeSingle()
  if (asset?.preview_text) {
    const contentType = asset.asset_type === "ad" ? "ad" : "social_post"
    const reGate = await runComplianceGate({ content: asset.preview_text, brokerageId, authorUserId: userId, contentType })
    if (!reGate.passed) {
      const blockers = reGate.violations.filter((v) => v.severity === "blocker").map((v) => v.detail)
      return { ok: false, error: `Real-estate compliance failed: ${blockers.join("; ")}`, violations: blockers }
    }
  }
  return { ok: true }
}

/** WAVE 157 (157B): is this tenant asset a piece prepared FOR an agent? Tenant-pinned read on the service client (the
 *  session gate already ran); a refused read refuses (never "not delegated"). Module-private. */
async function delegatedAssetOf(brokerageId: string, assetId: string): Promise<{ ok: true; delegated: boolean; svc: unknown } | { ok: false; error: string }> {
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { data, error } = await svc.from("marketing_assets").select("metadata").eq("id", assetId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, error: `That piece could not be read (${error.message}); nothing was changed.` }
  const { readDelegation } = await import("@/lib/marketing/agent-delegated-work")
  return { ok: true, delegated: !!readDelegation((data as { metadata?: unknown } | null)?.metadata), svc }
}

export async function rejectAsset(assetId: string, reason?: string) {
  const { userId, brokerageId, userType } = await getAgentContext()
  const access = await assertMarketingStudioAccess(userId)
  if (!access.allowed) {
    return { success: false, error: access.reason ?? "Access to Marketing Studio denied" }
  }

  if (!brokerageId) {
    return { success: false, error: "No brokerage on your session; nothing was rejected." }
  }
  // WAVE 157 (157B): a delegated piece is rejected WITH a reason the preparer sees, never by its preparer.
  if (userId) {
    const delegated = await delegatedAssetOf(brokerageId, assetId)
    if (!delegated.ok) return { success: false, error: delegated.error }
    if (delegated.delegated) {
      const { reviewDelegatedAsset } = await import("@/lib/marketing/agent-delegated-work")
      const r = await reviewDelegatedAsset(delegated.svc as never, { userId, brokerageId, userType: userType ?? null }, assetId, { decision: "reject", reason: reason ?? "" })
      return r.success ? { success: true } : { success: false, error: r.error }
    }
  }
  // the same authority decides a rejection (a rejection is an approval decision — wave 155, lane 155D)
  const { requireMarketingApprover } = await import("@/lib/kernel/approval-authority")
  const authority = await requireMarketingApprover({ brokerageId, approverUserId: userId, approverUserType: userType ?? null, table: "marketing_assets", id: assetId, authority: "content_brand" })
  if (!authority.ok) return { success: false, error: authority.reason }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: brokerageId, action: "marketing.asset.reject", actor: { type: "user", userId: userId }, subject: { type: "marketing_asset", id: assetId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {

  const supabase = await createClient()

  // MERGE, NEVER REPLACE. marketing_assets.metadata carries the row's provenance — asset_kind,
  // estimate_source, address, source_url, captured_at, customer_facing_value:false — written by
  // lib/assets/screenshot-capture.ts, the estimate-comparison composer and the web-searched
  // estimate stager. Replacing the jsonb with { rejection_reason } erased the audit trail of every
  // rejected third-party capture and hid the row from asset_kind-scoped reads (including the
  // URL+day screenshot cache). Read it under the SAME tenant predicate, then merge.
  const { data: current, error: readErr } = await supabase
    .from("marketing_assets")
    .select("metadata")
    .eq("id", assetId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  if (readErr) {
    console.error("[v0] Error reading asset before rejection:", readErr)
    return { success: false, error: readErr.message }
  }
  if (!current) {
    return { success: false, error: "That asset is not in your brokerage (or no longer exists); nothing was rejected." }
  }

  const existing =
    current.metadata && typeof current.metadata === "object" && !Array.isArray(current.metadata)
      ? (current.metadata as Record<string, unknown>)
      : {}
  const nowIso = new Date().toISOString()
  // THE ONE WRITE LOCK ON A DESIGN ROW (designWriteLock, lib/design-studio/design-store.ts): the merge below writes back the
  // metadata read above, so it matches only while a Design Studio row's write seq is still the one read — an autosave that
  // landed in between is never undone. A row with no design matches as before, its metadata merged exactly as before.
  const { designWriteLock, DESIGN_WRITE_LOCK } = await import("@/lib/design-studio/design-store")
  const lock = designWriteLock(existing, {
    ...existing,
    rejection_reason: reason ?? "Not specified",
    rejected_by: userId ?? null,
    rejected_at: nowIso,
  })
  const merged = lock.metadata

  // COUNTED (CLAUDE.md §3): zero rows back is a refusal, not a success.
  const { data: rejected, error } = await supabase
    .from("marketing_assets")
    .update({
      approval_status: "rejected",
      metadata: merged,
      updated_at: nowIso,
    })
    .eq("id", assetId)
    .filter(DESIGN_WRITE_LOCK, lock.op, lock.value)
    .eq("brokerage_id", brokerageId)
    .select("id")

  if (error) {
    console.error("[v0] Error rejecting asset:", error)
    return { success: false, error: error.message }
  }
  if (!rejected || rejected.length === 0) {
    return { success: false, error: "That asset is not in your brokerage, no longer exists, or changed while you were rejecting it; nothing was rejected. Reload it and look again." }
  }

  return { success: true }
  })
}

// ─── PREPARED FOR ONE AGENT (wave 157, lane 157B — D16 / D20) ─────────────────
// The doors of the delegated path (lib/marketing/agent-delegated-work.ts). Each one: session → studio feature gate → the
// verified actor (tenant from the session, never a body) → the service client only AFTER that gate; the grant itself is
// re-checked inside every call (resolveAgentMarketingGrant), so a revoked / expired / out-of-scope grant refuses here too.

async function delegatedDoor(): Promise<{ ok: true; svc: never; actor: { userId: string; brokerageId: string; userType: string | null } } | { ok: false; error: string }> {
  const { userId, brokerageId, userType } = await getStaffAgentContext()
  if (!userId || !brokerageId) return { ok: false, error: "Your workspace couldn't be confirmed. Sign in again." }
  const access = await assertMarketingStudioAccess(userId)
  if (!access.allowed) return { ok: false, error: access.reason ?? "Access to Marketing Studio denied" }
  const { createServiceClient } = await import("@/lib/supabase/service")
  return { ok: true, svc: createServiceClient() as never, actor: { userId, brokerageId, userType: userType ?? null } }
}

export async function getDelegatedMarketingWork(filters?: { agentUserId?: string | null; kind?: string | null; state?: string | null; listingId?: string | null; campaignId?: string | null; q?: string | null }) {
  const door = await delegatedDoor()
  if (!door.ok) return { success: false as const, error: door.error }
  const { listDelegatedWork } = await import("@/lib/marketing/agent-delegated-work")
  return listDelegatedWork(door.svc, door.actor, new Date(), filters ?? {})
}

/** The agent's separate `send` authorization, on the existing newsletter rail (wave 157B). */
export async function queueDelegatedNewsletterSendAction(assetId: string, input: { sendAt: string }) {
  const door = await delegatedDoor()
  if (!door.ok) return { success: false as const, error: door.error }
  const { queueDelegatedNewsletterSend } = await import("@/lib/marketing/agent-delegated-work")
  return queueDelegatedNewsletterSend(door.svc, door.actor, assetId, input)
}

export async function editDelegatedMarketingAsset(assetId: string, patch: { assetName?: string; previewText?: string | null; assetUrl?: string | null; thumbnailUrl?: string | null }) {
  const door = await delegatedDoor()
  if (!door.ok) return { success: false as const, error: door.error }
  const { editDelegatedAsset } = await import("@/lib/marketing/agent-delegated-work")
  return editDelegatedAsset(door.svc, door.actor, assetId, patch)
}

export async function submitDelegatedMarketingAsset(assetId: string) {
  const door = await delegatedDoor()
  if (!door.ok) return { success: false as const, error: door.error }
  const { submitDelegatedAsset } = await import("@/lib/marketing/agent-delegated-work")
  return submitDelegatedAsset(door.svc, door.actor, assetId)
}

export async function requestDelegatedMarketingEdits(assetId: string, reason: string) {
  const door = await delegatedDoor()
  if (!door.ok) return { success: false as const, error: door.error }
  const { reviewDelegatedAsset } = await import("@/lib/marketing/agent-delegated-work")
  return reviewDelegatedAsset(door.svc, door.actor, assetId, { decision: "request_edits", reason })
}

export async function scheduleDelegatedMarketingPost(assetId: string, input: { platform: string; scheduledFor: string; socialAccountId?: string | null }) {
  const door = await delegatedDoor()
  if (!door.ok) return { success: false as const, error: door.error }
  const { scheduleDelegatedSocialPost } = await import("@/lib/marketing/agent-delegated-work")
  return scheduleDelegatedSocialPost(door.svc, door.actor, assetId, input)
}

// ─── DESIGN STUDIO (wave 159, lane 159S — OC-29, G159-11) ─────────────────────
// The editor's doors (lib/design-studio/design-store.ts). Each one: session → studio feature gate → the verified actor (tenant
// from the session, never a body) → the service client only AFTER that gate. A design is a marketing_assets row, so its
// approval is the EXISTING approveAsset door above — there is no second approver here.

async function designDoor(): Promise<{ ok: true; deps: import("@/lib/design-studio/design-store").DesignDeps; actor: import("@/lib/design-studio/design-store").DesignActor } | { ok: false; error: string }> {
  const { userId, brokerageId, userType, agentId } = await getAgentContext()
  if (!userId || !brokerageId) return { ok: false, error: "Your workspace couldn't be confirmed. Sign in again." }
  const access = await assertMarketingStudioAccess(userId)
  if (!access.allowed) return { ok: false, error: access.reason ?? "Access to Marketing Studio denied" }
  const { createServiceClient } = await import("@/lib/supabase/service")
  return { ok: true, deps: { client: createServiceClient() as never }, actor: { userId, brokerageId, userType: userType ?? null, agentId: agentId ?? null } }
}

/** `listingId` (round QZ, lane QT): the listing the gallery was opened for — read through the actor's listing scope by the store,
 *  refused when it is not one the actor may design for (the tenant is the session's, never this argument's). */
export async function loadDesignStudioAction(listingId?: string | null) {
  const door = await designDoor()
  if (!door.ok) return { ok: false as const, error: door.error }
  const { loadDesignStudio } = await import("@/lib/design-studio/design-store")
  return loadDesignStudio(door.actor, door.deps, { listingId: listingId ?? null })
}

export async function createDesignAction(templateId: string, listingId?: string | null) {
  const door = await designDoor()
  if (!door.ok) return { ok: false as const, error: door.error }
  const { createDesign } = await import("@/lib/design-studio/design-store")
  return createDesign(door.actor, { templateId, listingId: listingId ?? null }, door.deps)
}

export async function readDesignAction(designId: string) {
  const door = await designDoor()
  if (!door.ok) return { ok: false as const, error: door.error }
  const { readDesign } = await import("@/lib/design-studio/design-store")
  return readDesign(door.actor, designId, door.deps)
}

/** `merge` (round Z, lane ZS) is sent only by the save that resolves a conflict — the store checks its shape and ledgers it. */
export async function saveDesignAction(designId: string, doc: unknown, baseRevision: number, merge?: unknown) {
  const door = await designDoor()
  if (!door.ok) return { ok: false as const, error: door.error }
  const { saveDesign } = await import("@/lib/design-studio/design-store")
  return saveDesign(door.actor, { id: designId, doc, baseRevision, merge }, door.deps)
}

export async function saveDesignVersionAction(designId: string, name: string) {
  const door = await designDoor()
  if (!door.ok) return { ok: false as const, error: door.error }
  const { saveDesignVersion } = await import("@/lib/design-studio/design-store")
  return saveDesignVersion(door.actor, { id: designId, name }, door.deps)
}

export async function readDesignVersionAction(designId: string, n: number) {
  const door = await designDoor()
  if (!door.ok) return { ok: false as const, error: door.error }
  const { readDesignVersion } = await import("@/lib/design-studio/design-store")
  return readDesignVersion(door.actor, { id: designId, n }, door.deps)
}

/** Restore a named version as a new revision (round Z, lane ZS) — the replaced document is kept as a version in the same write. */
export async function restoreDesignVersionAction(designId: string, n: number, baseRevision: number) {
  const door = await designDoor()
  if (!door.ok) return { ok: false as const, error: door.error }
  const { restoreDesignVersion } = await import("@/lib/design-studio/design-store")
  return restoreDesignVersion(door.actor, { id: designId, n, baseRevision }, door.deps)
}

export async function requestDesignApprovalAction(designId: string, note?: string) {
  const door = await designDoor()
  if (!door.ok) return { ok: false as const, error: door.error }
  const { requestDesignApproval } = await import("@/lib/design-studio/design-store")
  return requestDesignApproval(door.actor, { id: designId, note }, door.deps)
}

export async function saveDesignAsTemplateAction(designId: string, name: string) {
  const door = await designDoor()
  if (!door.ok) return { ok: false as const, error: door.error }
  const { saveDesignAsTemplate } = await import("@/lib/design-studio/design-store")
  return saveDesignAsTemplate(door.actor, { id: designId, name }, door.deps)
}

export async function placeDesignQrAction(designId: string, pageIndex: number, layerId: string, destinationUrl: string) {
  const door = await designDoor()
  if (!door.ok) return { ok: false as const, error: door.error }
  const { placeDesignQr } = await import("@/lib/design-studio/design-store")
  return placeDesignQr(door.actor, { id: designId, pageIndex, layerId, destinationUrl }, door.deps)
}

/** Export the SAVED design. Bytes come back as base64 for an immediate download; the stored copy is recorded on the row. */
export async function exportDesignAction(designId: string, format: "pdf" | "png", expectRevision: number, pageIndex?: number) {
  const door = await designDoor()
  if (!door.ok) return { ok: false as const, error: door.error }
  const { exportDesign } = await import("@/lib/design-studio/design-store")
  const r = await exportDesign(door.actor, { id: designId, format, expectRevision, pageIndex }, door.deps)
  if (!r.ok) return r
  const { bytes, ...rest } = r
  return { ...rest, base64: Buffer.from(bytes).toString("base64") }
}

// ─── QR LINKING (delegated to qr-asset-linker) ────────────────────────────────

// getQrCodePerformance was an ORPHAN EXPORT: the only reader of qr_scan_events' per-code detail
// (unique scans + the recent-scan list) with nothing calling it. Its capability is not
// represented anywhere else — listAvailableQrCodes returns only the rolled-up counters — so it
// was WIRED, not deleted. The studio's QR tab now opens it per code.
export { linkQrToAsset, unlinkQrFromAsset, getAssetQrLinks, getQrCodePerformance }

// ─── CALENDAR ACTIONS ─────────────────────────────────────────────────────────

export async function createCalendarEvent(params: CreateCalendarEventParams) {
  try {
    const { userId, agentId, brokerageId } = await getAgentContext()
    const access = await assertMarketingStudioAccess(userId)
    if (!access.allowed) {
      return { success: false, error: access.reason ?? "Access to Marketing Studio denied" }
    }
    const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
    return resultFamily(await ledgerSessionAction({ brokerageId: brokerageId ?? "", action: "marketing.calendar_event.create", actor: { type: "user", userId: userId }, subject: { type: "marketing_campaign", id: params.campaignId ?? null }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { event_type: params.eventType } }, async () => {

    const supabase = await createClient()

    const { data: event, error } = await supabase
      .from("campaign_calendar")
      .insert({
        brokerage_id: brokerageId,
        agent_user_id: userId,
        campaign_id: params.campaignId ?? null,
        event_type: params.eventType,
        channel: params.channel ?? null,
        title: params.title,
        scheduled_at: params.scheduledAt,
        related_table: params.relatedTable ?? null,
        related_id: params.relatedId ?? null,
        notes: params.notes ?? null,
        status: "scheduled",
      })
      .select("id")
      .maybeSingle()

    if (error) {
      console.error("[v0] Error creating calendar event:", error)
      return { success: false, error: error.message }
    }

    return { success: true, event }
    }))
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create calendar event"
    console.error("[MarketingStudio] createCalendarEvent error:", message)
    return { success: false, error: message }
  }
}

export async function getCalendarEvents(filters?: {
  campaignId?: string
  startDate?: string
  endDate?: string
}) {
  const { userId, brokerageId } = await getAgentContext()
  const supabase = await createClient()

  // If no brokerageId, return empty events
  if (!brokerageId) {
    return { success: true, events: [] }
  }

  let query = supabase
    .from("campaign_calendar")
    .select("*, campaign:marketing_campaigns(id, campaign_name)")
    .eq("brokerage_id", brokerageId)
    .order("scheduled_at", { ascending: true })

  // agent_user_id stores the auth user_id (users.id), not agents.id
  if (userId) {
    query = query.or(`agent_user_id.eq.${userId},agent_user_id.is.null`)
  }

  if (filters?.campaignId) {
    query = query.eq("campaign_id", filters.campaignId)
  }
  if (filters?.startDate) {
    query = query.gte("scheduled_at", filters.startDate)
  }
  if (filters?.endDate) {
    query = query.lte("scheduled_at", filters.endDate)
  }

  const { data: events, error } = await query

  if (error) {
    console.error("[v0] Error fetching calendar events:", error)
    return { success: false, error: error.message, events: [] }
  }

  return { success: true, events: events ?? [] }
}

export async function updateCalendarEventStatus(
  eventId: string,
  status: "scheduled" | "completed" | "cancelled"
) {
  const { userId, brokerageId } = await getAgentContext()
  const access = await assertMarketingStudioAccess(userId)
  if (!access.allowed) {
    return { success: false, error: access.reason ?? "Access to Marketing Studio denied" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: brokerageId ?? "", action: "marketing.calendar_event.update_status", actor: { type: "user", userId: userId }, subject: { type: "campaign_calendar", id: eventId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { status } }, async () => {

  const supabase = await createClient()

  const { error } = await supabase
    .from("campaign_calendar")
    .update({ status })
    .eq("id", eventId)
    .eq("brokerage_id", brokerageId)

  if (error) {
    console.error("[v0] Error updating calendar event:", error)
    return { success: false, error: error.message }
  }

  return { success: true }
  })
}

// ─── COMMENT ACTIONS ──────────────────────────────────────────────────────────

export async function addCampaignComment(params: CreateCommentParams) {
  const { userId, brokerageId } = await getAgentContext()
  const access = await assertMarketingStudioAccess(userId)
  if (!access.allowed) {
    return { success: false, error: access.reason ?? "Access to Marketing Studio denied" }
  }
  const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
  return resultFamily(await ledgerSessionAction({ brokerageId: brokerageId ?? "", action: "marketing.campaign_comment.add", actor: { type: "user", userId: userId }, subject: { type: "marketing_campaign", id: params.campaignId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {

  const supabase = await createClient()

  const { data: comment, error } = await supabase
    .from("marketing_campaign_comments")
    .insert({
      brokerage_id: brokerageId,
      campaign_id: params.campaignId,
      author_user_id: userId,
      comment_body: params.commentBody,
    })
    .select("id")
    .maybeSingle()

  if (error) {
    console.error("[v0] Error adding comment:", error)
    return { success: false, error: error.message }
  }

  return { success: true, comment }
  }))
}

// getCampaignComments REMOVED — TOMBSTONE.
// SURVIVOR: `getCampaignById` in this file, whose bundle already carries the
// campaign's comments, which is why the studio client reads them from there.
// This was a "use server" export, so it was a PUBLIC HTTP ENDPOINT with no
// caller — an unreferenced server action is reachable by anyone who knows its
// id, not dead code. Its last importer went in the dead-import tranche; the
// endpoint is going with it rather than being left addressable.

// ─── TASK ACTIONS ─────────────────────────────────────────────────────────────

export async function createCampaignTask(params: CreateTaskParams) {
  const { userId, brokerageId } = await getAgentContext()
  const access = await assertMarketingStudioAccess(userId)
  if (!access.allowed) {
    return { success: false, error: access.reason ?? "Access to Marketing Studio denied" }
  }
  const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
  return resultFamily(await ledgerSessionAction({ brokerageId: brokerageId ?? "", action: "marketing.campaign_task.create", actor: { type: "user", userId: userId }, subject: { type: "marketing_campaign", id: params.campaignId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {

  const supabase = await createClient()

  const { data: task, error } = await supabase
    .from("marketing_campaign_tasks")
    .insert({
      brokerage_id: brokerageId,
      campaign_id: params.campaignId,
      title: params.title,
      description: params.description ?? null,
      assigned_user_id: params.assignedUserId ?? null,
      due_at: params.dueAt ?? null,
      status: "pending",
    })
    .select("id")
    .maybeSingle()

  if (error) {
    console.error("[v0] Error creating task:", error)
    return { success: false, error: error.message }
  }

  return { success: true, task }
  }))
}

// getCampaignTasks REMOVED — TOMBSTONE.
// SURVIVOR: `getCampaignById` in this file, whose bundle already carries the
// campaign's tasks. Same reasoning as getCampaignComments above: a "use server"
// export with no caller is still a live public endpoint.

export async function updateTaskStatus(
  taskId: string,
  status: "pending" | "in_progress" | "completed" | "cancelled"
) {
  const { userId, brokerageId } = await getAgentContext()
  const access = await assertMarketingStudioAccess(userId)
  if (!access.allowed) {
    return { success: false, error: access.reason ?? "Access to Marketing Studio denied" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: brokerageId ?? "", action: "marketing.campaign_task.update_status", actor: { type: "user", userId: userId }, subject: { type: "marketing_campaign_task", id: taskId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { status } }, async () => {

  const supabase = await createClient()

  const { error } = await supabase
    .from("marketing_campaign_tasks")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", taskId)
    .eq("brokerage_id", brokerageId)

  if (error) {
    console.error("[v0] Error updating task:", error)
    return { success: false, error: error.message }
  }

  return { success: true }
  })
}

// TOMBSTONE (hidden-wire census, category b — orphan doctrine §1.3) — this file
// used to re-export getCampaignRegistry and registerCampaignSource, importing
// them from lib/marketing/campaign-registry.ts for the sole purpose of passing
// them back through. Nothing imported this door: every caller (measured —
// app/dashboard/marketing/studio/marketing-studio-client.tsx) already imports
// both directly `from "@/lib/marketing/campaign-registry"`, which is ITSELF a
// `"use server"` file and so was already a public server action on its own —
// this re-export was a second, unused public HTTP door onto the identical
// function (CLAUDE.md §4). Survivor: lib/marketing/campaign-registry.ts
// (getCampaignRegistry, registerCampaignSource) — import from there.

// ─── AI CONTENT GENERATION WITH BRAND VOICE ──────────────────────────────────

export async function generateCampaignContent(params: {
  campaignId: string
  contentType: "social_caption" | "email_subject" | "email_body" | "ad_copy"
  prompt: string
  persona?: Persona
}) {
  const { userId, agentId, brokerageId } = await getStaffAgentContext()
  const access = await assertMarketingStudioAccess(userId)
  if (!access.allowed) {
    return { success: false, error: access.reason ?? "Access to Marketing Studio denied" }
  }
  const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
  return resultFamily(await ledgerSessionAction({ brokerageId: brokerageId ?? "", action: "marketing.campaign_content.generate", actor: { type: "user", userId: userId }, subject: { type: "marketing_campaign", id: params.campaignId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { content_type: params.contentType } }, async () => {

  const supabase = await createClient()

  // Get campaign context
  const { data: campaign, error: campaignError } = await supabase
    .from("marketing_campaigns")
    .select("campaign_name, campaign_type, audience_personas, listing:listings(address, city)")
    .eq("id", params.campaignId)
    .maybeSingle()

  // WAVE 153 (lane 153R — owner B11, census row email): THE READER'S PERSONA BEFORE THE FIRST DRAFT. The campaign's own
  // audience_personas (the column the audience resolver reads) is the recipient persona; params.persona is used only when the
  // campaign names none. lib/marketing/them-first-draft-brief.ts turns it into the them-first brief through the authored arc's ONE
  // CRM bridge — a mixed, absent, un-authored or unreadable persona is written GENERIC-SAFE, never guessed.
  const { themFirstDraftBrief, renderThemFirstDraftBrief, complianceGatePersona, themFirstBasisRecord } = await import("@/lib/marketing/them-first-draft-brief")
  const campaignPersonas = Array.isArray((campaign as any)?.audience_personas) ? ((campaign as any).audience_personas as string[]) : []
  const readerBrief = themFirstDraftBrief({
    personas: campaignPersonas.length > 0 ? campaignPersonas : params.persona ?? null,
    side: null, // a broadcast's side is not known (a listing campaign markets the home TO buyers) — the arc's own default applies
    readError: campaignError ? campaignError.message : !campaign ? "the campaign was not readable in this tenant" : null,
    source: campaignPersonas.length > 0 ? "marketing_campaigns.audience_personas" : params.persona ? "the requested persona" : "none",
  })

  // WAVE 151 (lane 151I, integrator fold — LAW 2): THE ONE sender-voice reader compiles the signed-in agent's VERSIONED brief
  // (words, tagline, tone, formality, mission, key messages, signature, their own sentences) at agent → team → brokerage scope
  // and LEADS the system prompt, so the first draft is written in the sender's voice. TOMBSTONE: the private
  // brokerage-scope `.from("brand_voice_profile")` read that lived here is DELETED — SURVIVOR: lib/kernel/brand-voice.ts
  // loadSenderVoiceBrief (rendered by renderSenderVoiceBrief). The session client keeps the read inside the caller's tenant.
  let senderVoiceBlock = ""
  try {
    const { loadSenderVoiceBrief, renderSenderVoiceBrief } = await import("@/lib/kernel/brand-voice")
    const brief = await loadSenderVoiceBrief(supabase as never, { brokerageId: brokerageId ?? "", agentUserId: userId ?? null, agentId: agentId ?? null })
    senderVoiceBlock = renderSenderVoiceBrief(brief)
  } catch (e) {
    console.error("[marketing-studio] sender-voice brief unavailable — the copy is written without it:", e instanceof Error ? e.message : String(e))
  }
  const systemPrompt = [senderVoiceBlock, "You are the sender's real estate marketing writer: write AS the sender described above, in their words and tone, from the first line.", renderThemFirstDraftBrief(readerBrief)]
    .filter(Boolean)
    .join("\n\n")

  const listing = (campaign as any)?.listing
  const contentPrompt = [
    `Campaign: ${campaign?.campaign_name ?? "real estate campaign"}`,
    `Type: ${params.contentType.replace(/_/g, " ")} (${campaign?.campaign_type ?? "general"})`,
    listing ? `Property: ${listing.address}, ${listing.city}` : "",
    `Task: ${params.prompt}`,
    `Requirements: Write compelling ${params.contentType.replace(/_/g, " ")} content. Be specific, local, and emotionally resonant. Include a clear call to action.`,
  ]
    .filter(Boolean)
    .join("\n")

  // Map contentType to AI_TASK_ROUTING feature key so governance cascade
  // (resolveAIModel → tier caps → brokerage overrides) picks the right model.
  // Per routing table: all content generation tasks resolve to claude-sonnet
  // (Anthropic) with gpt-4o as fallback — no hardcoding required.
  const featureMap: Record<typeof params.contentType, string> = {
    social_caption: "social_post_generation",
    email_subject:  "email_generation",
    email_body:     "email_generation",
    ad_copy:        "direct_mail_copy",
  }
  const feature = featureMap[params.contentType] ?? "social_post_generation"

  const aiResponse = await generateAIResponse({
    system: systemPrompt,
    prompt: contentPrompt,
    maxTokens: 800,
    metadata: {
      userId,
      brokerageId,
      agentId: agentId ?? null,
      feature,
    },
    compliance: {
      requiresFairHousingCheck: true,
      requiresThemFirstCheck: true,
      requiresTCPACheck: false,
      userId,
      brokerageId,
      contentType:
        params.contentType === "email_body" || params.contentType === "email_subject"
          ? "email"
          : "social",
    },
  })
  const generatedContent = aiResponse.text

  // Apply brand voice check
  const brandVoiceResult = await applyBrandVoice({
    brokerageId: brokerageId ?? "",
    actorUserId: userId,
    actorRole: "agent" as ActorRole,
    journeyType: campaign?.campaign_type === "listing" ? "seller" : "buyer",
    persona: complianceGatePersona(readerBrief),
    messageType: params.contentType === "email_body" ? "email" : "social",
    content: generatedContent,
  })

  return {
    success: true,
    content: generatedContent,
    brandVoiceViolations: brandVoiceResult.violations,
    brandVoiceNotes: brandVoiceResult.notes,
    /** What conditioned the draft on its reader, or why nothing did (wave 153, 153R). */
    readerPersona: themFirstBasisRecord(readerBrief),
  }
  }))
}

// ─── DASHBOARD AGGREGATIONS ───────────────────────────────────────────────────

// ─── QR CODE CREATION ────────────────────────────────────────────────────────

/**
 * createQrCodeAction — the SESSION-GATED browser door to the one QR minter.
 *
 * MERGED-THEN-DELETED: this function's own `qr_codes` insert is gone. It was one of nine rival
 * creation paths — NOT idempotent (every click of "Create QR Code" minted another row), and it
 * never set destination_type, so its codes were invisible to every destination-bucketed analytic.
 * The write now goes through lib/marketing/tracked-qr.ts:mintTrackedQr, which is idempotent per
 * label, stamps destination_type / listing_id / marketing_campaign_id / expires_at, and is the
 * single writer of the table. The slug recipe this function owned lives on in the survivor.
 *
 * GATE-THEN-SERVICE: mintTrackedQr writes with the SERVICE client, so this action's own gate is
 * the ONLY gate. `brokerageId` / `agentId` used to be taken from the caller's params and written
 * verbatim — and a "use server" export is reachable by any browser, so that let a caller mint
 * into ANY brokerage. The tenant now comes from the session; a supplied brokerageId is only ever
 * checked against it, never trusted.
 *
 * NOT CALLABLE WITHOUT A SESSION. Server-side/cron minters (workflow adapters, orchestrator
 * handlers, kernel commands) must call mintTrackedQr directly with their own resolved tenant —
 * see lib/workflow/qr-modifier.ts for the pattern.
 *
 * WAVE 152 (152J — QR across assets): THE GOVERNED MINT. This door used to write the person's typed URL
 * through the raw writer: no destination check (http, a loop through another code, personal data in the
 * link were all saved), no creator, no evidence, a BODY-supplied agentId written as the code's agent, and
 * one code per LABEL (two different codes a person named alike collapsed into one). It now mints through
 * lib/marketing/qr-governance.ts mintGovernedQr — the same door as the QR board (app/api/admin/qr-codes):
 * the tenant, creator and agent from the SESSION; the destination validated; the campaign checked against
 * the tenant; ONE code per request key (the studio form draws one; a double click returns the same code);
 * ledgered as marketing.qr.mint. Refusals are the governed mint's own sentences (what to do, nothing saved).
 *
 * Output contract (unchanged for existing callers, plus the tracked fields):
 *   { success: true, qrCode: { id, slug, label, target_url, purpose, destination_type,
 *                             scan_url, image_url }, replayed }
 *   { success: false, error: string }
 */
export async function createQrCodeAction(params: {
  brokerageId?: string
  /** IGNORED — the code's agent is the session's (a body-supplied agents.id is never trusted). Kept for callers. */
  agentId?: string
  label: string
  /** SEMANTIC destination. Omit → the code's own public /qr/<slug> landing. */
  targetUrl?: string
  purpose: QrPurpose
  listingId?: string
  destinationType?: QrDestinationType
  /** ★ TRACKING LINKED TO CAMPAIGN ★ marketing_campaigns.id — stamps qr_codes.marketing_campaign_id. */
  campaignId?: string
  /** qr_codes.expires_at (ISO timestamptz). */
  expiresAt?: string
  /** The request's idempotency key: the studio form draws one per create; an automated installer passes a deterministic
   *  one (same key → the same code, never a second). Required — a create without one is refused, nothing written. */
  idempotencyKey?: string
}) {
  try {
    if (!params.label?.trim()) {
      return { success: false, error: "Give the code a name so you can find it later." }
    }
    if (params.purpose && !isQrPurpose(params.purpose)) {
      return { success: false, error: "Choose what this code is for." }
    }
    if (params.destinationType && !isQrDestinationType(params.destinationType)) {
      return { success: false, error: "Choose where scanners should land." }
    }

    const ctx = await resolveWriteContext()
    if (!ctx.ok) return { success: false, error: ctx.error }
    if (!ctx.brokerageId) return { success: false, error: "QR codes are registered to an account, and yours couldn't be confirmed. Sign in again, then create the code." }
    if (!decideClaimedTenant({ actingBrokerageId: ctx.brokerageId, claimedBrokerageId: params.brokerageId }).ok) { // The claimed-tenant rule is the ONE decision table (lane 93A, §6) — not a hand-rolled copy.
      return { success: false, error: "That QR code belongs to another account." }
    }

    const minted = await mintStudioQr({
      idempotencyKey: (params.idempotencyKey ?? "").trim(),
      label: params.label.trim(),
      purpose: params.purpose,
      destinationType: params.destinationType ?? null,
      targetUrl: params.targetUrl?.trim() || null,
      listingId: params.listingId ?? null,
      marketingCampaignId: params.campaignId ?? null,
      expiresAt: params.expiresAt ?? null,
      channel: "marketing_studio",
      source: "studio_create",
    }, { brokerageId: ctx.brokerageId, userId: ctx.userId, agentId: ctx.agentId ?? null, userType: ctx.userType })
    if (!minted.ok) return { success: false, error: minted.message }

    return {
      success: true,
      replayed: minted.replayed,
      qrCode: {
        id: minted.id,
        slug: minted.slug,
        label: minted.label,
        target_url: minted.targetUrl,
        purpose: params.purpose,
        destination_type: minted.destinationType,
        scan_url: minted.scanUrl,
        image_url: minted.imageDataUrl,
      },
    }
  } catch (err) {
    console.error("[marketing-studio] createQrCodeAction failed:", err)
    return { success: false, error: "The QR code wasn't created because of a problem on our side. Nothing was saved; try again, and contact support if it keeps happening." }
  }
}

/**
 * Module-private (a "use server" file's exports are endpoints): the studio's ONE way to mint — lane 152C's governed
 * mint, plus the print image on a REPLAY (the governed mint re-reads the record; the PNG of the same tracked link is
 * rendered by the ONE image source, renderQrPng). The input is the governed mint's own instruction shape.
 */
async function mintStudioQr(
  input: Parameters<typeof mintGovernedQr>[0],
  actor: QrActor,
): Promise<
  | { ok: true; replayed: boolean; id: string; slug: string; label: string; scanUrl: string; targetUrl: string; destinationType: string | null; imageDataUrl: string | null }
  | { ok: false; message: string }
> {
  const r = await mintGovernedQr(input, actor)
  if (!r.ok) return { ok: false, message: r.message }
  const imageDataUrl = r.code.imageDataUrl ?? (await renderQrPng(r.code.scanUrl).catch(() => null))
  return { ok: true, replayed: r.replayed, id: r.code.id, slug: r.code.slug, label: r.code.label, scanUrl: r.code.scanUrl, targetUrl: r.code.targetUrl, destinationType: r.code.destinationType, imageDataUrl }
}

/** PURE, module-private — a short stable digest for a deterministic studio key (FNV-1a; a grouping key, not a secret). */
function studioKeyDigest(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0
  return `${h.toString(16).padStart(8, "0")}${text.length.toString(16)}`
}

// TOMBSTONE (§1.3, wave 81D, 2026-09-24): `renderQrImageAction(url, size)` lived here — a
// "use server" endpoint that rendered a PNG for ANY typed URL. It existed so the studio's
// asset-create dialog could preview a QR without api.qrserver.com, but the image it produced was
// a QR that existed nowhere but the picture: no qr_codes row, no slug, no scan tracking, invisible
// to both QR boards — the exact "created for an asset but not in the QR management" the owner
// ruled out. Survivor: createAsset above (assetType "qr" → lib/marketing/tracked-qr.ts
// mintTrackedQr, the ONE minter, then marketing_asset_qr_links). The only QR image source in the
// tree remains lib/marketing/tracked-qr.ts renderQrPng, and every caller of it now encodes a
// REGISTERED code's /api/qr/scan?slug= link (scripts/qr-registry-guard.ts is the sweep).

export async function getMarketingStudioDashboard() {
  try {
    // pass 12: marketing_campaigns/marketing_assets.agent_user_id stores the auth
    // users.id (that's how every insert in this file stamps it) — filter with
    // userId, not agents.id, or the "yours" buckets come back empty.
    const { userId, brokerageId } = await getAgentContext()
    const supabase = await createClient()

    // Run two separate campaign queries (agent-owned + brokerage-visible) to
    // avoid Supabase OR-filter ambiguity that can silently return 0 rows.
    const now = new Date().toISOString()
    const weekOut = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()

    const [
      agentCampaignsResult,
      brokerageCampaignsResult,
      agentAssetsResult,
      brokerageAssetsResult,
      upcomingEventsResult,
      pendingTasksResult,
    ] = await Promise.all([
      // Campaigns owned by this agent
      supabase
        .from("marketing_campaigns")
        .select("status")
        .eq("brokerage_id", brokerageId)
        .eq("agent_user_id", userId),
      // Brokerage-scoped campaigns (visible to all agents in brokerage)
      supabase
        .from("marketing_campaigns")
        .select("status")
        .eq("brokerage_id", brokerageId)
        .eq("visibility_scope", "brokerage")
        .or(`agent_user_id.neq.${userId},agent_user_id.is.null`), // exclude agent's own brokerage campaigns; include null-owner brokerage assets
      // Assets owned by this agent
      supabase
        .from("marketing_assets")
        .select("approval_status")
        .eq("brokerage_id", brokerageId)
        .eq("agent_user_id", userId),
      // Brokerage-scoped assets
      supabase
        .from("marketing_assets")
        .select("approval_status")
        .eq("brokerage_id", brokerageId)
        .eq("visibility_scope", "brokerage")
        .or(`agent_user_id.neq.${userId},agent_user_id.is.null`),
      // Upcoming calendar events (next 7 days)
      supabase
        .from("campaign_calendar")
        .select("id, title, scheduled_at, event_type")
        .eq("brokerage_id", brokerageId)
        .eq("status", "scheduled")
        .gte("scheduled_at", now)
        .lte("scheduled_at", weekOut)
        .order("scheduled_at", { ascending: true })
        .limit(10),
      // Pending tasks
      supabase
        .from("marketing_campaign_tasks")
        .select("id, title, due_at, campaign:marketing_campaigns(campaign_name)")
        .eq("brokerage_id", brokerageId)
        .eq("status", "pending")
        .order("due_at", { ascending: true, nullsFirst: false })
        .limit(10),
    ])

    // Campaign or asset query failures yield incomplete KPIs — surface as error
    const criticalError =
      agentCampaignsResult.error ??
      brokerageCampaignsResult.error ??
      agentAssetsResult.error ??
      brokerageAssetsResult.error
    if (criticalError) {
      console.error("[marketing-studio] critical query failure:", criticalError.message)
      return { success: false, error: criticalError.message }
    }

    if (upcomingEventsResult.error) {
      console.error("[marketing-studio] upcomingEventsResult error:", upcomingEventsResult.error.message)
    }
    if (pendingTasksResult.error) {
      console.error("[marketing-studio] pendingTasksResult error:", pendingTasksResult.error.message)
    }

    // Merge the two campaign sets
    const allCampaigns = [
      ...(agentCampaignsResult.data ?? []),
      ...(brokerageCampaignsResult.data ?? []),
    ]

    // Aggregate campaign status counts
    const campaignsByStatus: Record<string, number> = {}
    for (const c of allCampaigns) {
      const status = c.status ?? "unknown"
      campaignsByStatus[status] = (campaignsByStatus[status] ?? 0) + 1
    }

    // Merge the two asset sets
    const allAssets = [
      ...(agentAssetsResult.data ?? []),
      ...(brokerageAssetsResult.data ?? []),
    ]

    // Aggregate asset approval counts
    const assetsByApproval: Record<string, number> = {}
    for (const a of allAssets) {
      const status = a.approval_status ?? "unknown"
      assetsByApproval[status] = (assetsByApproval[status] ?? 0) + 1
    }

    return {
      success: true,
      dashboard: {
        campaignsByStatus,
        totalCampaigns: allCampaigns.length,
        assetsByApproval,
        totalAssets: allAssets.length,
        upcomingEvents: upcomingEventsResult.data ?? [],
        pendingTasks: pendingTasksResult.data ?? [],
      },
    }
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Failed to load dashboard"
    console.error("[marketing-studio] getMarketingStudioDashboard error:", message)
    return { success: false, error: message }
  }
}
