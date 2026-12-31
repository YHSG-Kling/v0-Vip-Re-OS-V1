"use server"

// app/actions/social-media-automation.ts
// Layer 9.2 Social Media Automation — Server Actions
// Canonical Tables: social_posts, social_media_accounts, social_engagement_tracking, social_publish_log
// DO NOT use social_media_posts or social_accounts

import { bestEffort } from "@/lib/db/best-effort"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { revalidatePath } from "next/cache"
import { generateAIResponse } from "@/lib/ai/models"
import { isValidUUID } from "@/lib/validations"
import { KernelEvent } from "@/lib/kernel/events"
import { incrementFeatureUsage } from "@/lib/kernel/0.1-feature-access"
import { mayUseFeature } from "@/lib/billing/billing-access"
import { applyBrandVoice } from "@/lib/kernel/brand-voice"
import { evaluateOutbound } from "@/lib/kernel/compliance"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { parseAIJsonResponse } from "@/lib/ai/parse-json-response"
// The ONE way a notifications row gets its tenant — the recipient's
// users.brokerage_id, the exact value badge-counts compares against.
import { resolveRecipientBrokerageId } from "@/lib/notifications/recipient-tenant"
import { admitPending, isPendingState } from "@/lib/kernel/approval-pending"

/** The one sentence for a social post that is no longer awaiting a person (lane YN) — the Campaign Center's own words. */
const POST_ALREADY_DECIDED = "Already decided, or not found — nothing was approved."
const POST_NOT_REJECTED = "Already decided, or not found — nothing was rejected."

/**
 * Tenant guard — requires authenticated session with a brokerage.
 * Returns the session's brokerageId/userId/agentId so callers can stop
 * trusting caller-supplied IDs.
 */
async function requireBrokerage(): Promise<
  | { ok: true; brokerageId: string; userId: string; agentId: string | null; userType: string }
  | { ok: false; error: string }
> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { ok: false, error: "Unauthorized" }
  }
  return {
    ok: true,
    brokerageId: ctx.brokerageId,
    userId: ctx.userId,
    agentId: ctx.agentId,
    userType: ctx.userType ?? "agent",
  }
}

/**
 * Roles that see EVERY post in the brokerage. Everyone else (an ordinary agent)
 * sees only their own. Merged in from the retired
 * `app/actions/social-publishing.ts:getSocialAnalytics`, which was the only reader
 * that scoped social analytics per user — this file's reader was brokerage-wide, so
 * an individual agent could read the whole brokerage's social performance.
 * `social_posts.user_id` is a users.id and is reliably populated (both the manual
 * creator and the listing-promo cron resolve and set it), so the filter narrows
 * rather than blanking the view.
 */
const SOCIAL_ANALYTICS_ALL_POSTS_ROLES = [
  "ADMIN", "BROKER", "COMPLIANCE_OFFICER",
  "admin", "broker", "broker_owner", "broker_admin", "compliance_officer", "superadmin",
]
function seesAllBrokeragePosts(userType: string): boolean {
  return SOCIAL_ANALYTICS_ALL_POSTS_ROLES.includes(userType)
}

/** Verify a given agents.id row belongs to brokerageId. Uses service client. */
async function verifyAgentInBrokerage(agentId: string, brokerageId: string): Promise<boolean> {
  const svc = createServiceClient()
  const { data } = await svc
    .from("agents")
    .select("id, brokerage_id")
    .eq("id", agentId)
    .maybeSingle()
  return !!data && (data as any).brokerage_id === brokerageId
}

/** Verify a social_media_accounts row belongs to brokerageId. */
async function verifySocialAccountInBrokerage(
  socialAccountId: string,
  brokerageId: string
): Promise<boolean> {
  const svc = createServiceClient()
  const { data } = await svc
    .from("social_media_accounts")
    .select("id, brokerage_id")
    .eq("id", socialAccountId)
    .maybeSingle()
  return !!data && (data as any).brokerage_id === brokerageId
}

/** Verify a social_posts row belongs to brokerageId. */
async function verifySocialPostInBrokerage(
  postId: string,
  brokerageId: string
): Promise<{ ok: boolean; row?: { brokerage_id: string } }> {
  const svc = createServiceClient()
  const { data } = await svc
    .from("social_posts")
    .select("id, brokerage_id")
    .eq("id", postId)
    .maybeSingle()
  if (!data || (data as any).brokerage_id !== brokerageId) return { ok: false }
  return { ok: true, row: data as any }
}

// TOMBSTONE: local parseAIJsonResponse merged onto
// lib/ai/parse-json-response.ts parseAIJsonResponse (imported above) — §1/§6
// SAME BODY census round 3, 2026-09-09.

// ============================================
// SOCIAL MEDIA ACCOUNT MANAGEMENT
// ============================================

// TOMBSTONE (wave 155, lane 155R29; CLAUDE.md §1 case 2 — the functionality lives elsewhere): connectSocialAccount DELETED here and
// its twin in app/actions/social-publishing.ts with it. Survivor: app/api/social/oauth/[platform]/route.ts:122 GET — the OAuth connect
// the product actually runs (app/dashboard/profile/profile-settings-client.tsx:234 and app/dashboard/onboarding/tech-stack/
// tech-stack-client.tsx:761 send the browser to /api/social/oauth/<platform>), which receives the token FROM THE PLATFORM and upserts
// social_media_accounts on the live (brokerage_id, platform, account_id) unique. Neither twin had an importer; both accepted a
// CALLER-PASTED access token and stored it as the tenant's credential (a credential surface with no proof the token was ever the
// caller's). Nothing merged: a pasted token is the defect, not a capability.

export async function getConnectedAccounts(agentId?: string, _brokerageId?: string) {
  // brokerageId is IGNORED — always derived from session to prevent
  // cross-tenant reads of OAuth metadata.
  const auth = await requireBrokerage()
  if (!auth.ok) return []

  const supabase = await createClient()

  // Wave 140 (lane 140P): the NON-secret projection — this is a "use server" return value, so the
  // rows reach a browser; the sealed access/refresh tokens stay in the store (credential-projection.ts).
  const { publicCredentialSelect, CREDENTIAL_STORES } = await import("@/lib/security/credential-projection")
  let query = supabase
    .from("social_media_accounts")
    .select(publicCredentialSelect("id, brokerage_id, user_id, agent_id, platform, account_id, account_name, scope, token_expires_at, is_active, created_at, updated_at", CREDENTIAL_STORES.social_media_accounts))
    .eq("brokerage_id", auth.brokerageId) // tenant-scoped at the source
    .eq("is_active", true)
    .order("platform")

  // Optional narrowing by agentId — but only after verifying that agent
  // belongs to the caller's brokerage.
  if (agentId) {
    if (!isValidUUID(agentId)) return []
    const ownsAgent = await verifyAgentInBrokerage(agentId, auth.brokerageId)
    if (!ownsAgent) return []
    query = query.eq("agent_id", agentId)
  }

  const { data, error } = await query

  if (error) {
    console.error("[social-media-automation] Get connected accounts error:", error)
    return []
  }

  return data || []
}

// TOMBSTONE (wave 155, lane 155R29; CLAUDE.md §1 case 1 — a DUPLICATE): disconnectSocialAccount DELETED. Survivor:
// app/actions/social-publishing.ts:258 disconnectSocialAccount (app/dashboard/profile/profile-settings-client.tsx:13 import, :245
// call; receipt social.account.disconnect). This twin had no importer, ran on an RLS-only client with no session gate, and reported
// success on a zero-row update. MERGED onto the survivor first: the uuid check, the tenant pin, and the counted update (a disconnect
// that matched nothing now refuses instead of reporting success).

// ============================================
// POST SCHEDULING — KERNEL INTEGRATED
// ============================================

/**
 * Schedule a social post with full kernel integration
 * - canAccessFeature('social_automation') check
 * - applyBrandVoice() on content
 * - evaluateOutbound() — blocks if compliance fails
 * - processKernelEvent(SOCIAL_POST_SCHEDULED)
 */
export async function scheduleSocialPost(params: {
  brokerageId?: string // ignored — derived from session
  agentId?: string // verified against session brokerage if provided
  userId?: string // ignored — derived from session
  platform: string
  postType: string
  content: string
  mediaUrls?: string[]
  hashtags?: string[]
  scheduledFor: string
  socialAccountId: string
  listingId?: string
  campaignId?: string
  /** Pass true when the brokerage requires broker approval — the post is
   *  created as a DRAFT with approval_status "pending" (two separate axes). */
  requiresBrokerApproval?: boolean
}) {
  // Auth gate — derive brokerage/user from session
  const auth = await requireBrokerage()
  if (!auth.ok) return { success: false, error: auth.error }

  if (!isValidUUID(params.socialAccountId)) {
    return { success: false, error: "Invalid social account ID" }
  }

  // Verify the social account belongs to caller's brokerage
  const ownsAccount = await verifySocialAccountInBrokerage(params.socialAccountId, auth.brokerageId)
  if (!ownsAccount) return { success: false, error: "Forbidden" }

  // If caller passed an agentId, verify it belongs to caller's brokerage
  let effectiveAgentId: string | null = auth.agentId
  if (params.agentId !== undefined) {
    if (!isValidUUID(params.agentId)) {
      return { success: false, error: "Invalid agent ID" }
    }
    const ownsAgent = await verifyAgentInBrokerage(params.agentId, auth.brokerageId)
    if (!ownsAgent) return { success: false, error: "Forbidden" }
    effectiveAgentId = params.agentId
  }

  const brokerageId = auth.brokerageId
  const userId = auth.userId

  // Feature access check
  const canAccess = await mayUseFeature(userId, "social_automation")

  if (!canAccess.allowed) {
    return { success: false, error: "Feature not available for your subscription tier" }
  }

  const supabase = await createClient()

  try {
    // Apply brand voice — check for violations only; we never rewrite content automatically.
    // BrandVoiceResult.content is the original (unchanged); there is no transformedContent.
    let processedContent = params.content
    try {
      await applyBrandVoice({
        brokerageId,
        actorUserId: userId,
        actorRole: "agent",
        journeyType: "buyer",
        persona: "first_time",
        messageType: "social",
        content: params.content,
      })
      // Brand voice result is advisory only — we log but never block scheduling here.
    } catch (brandError) {
      console.warn("[social-media-automation] Brand voice check failed:", brandError)
      // Continue with original content — brand voice is advisory
    }

    // Evaluate outbound compliance — BLOCK if fails
    // Uses a broadcast stub contact so TCPA/Authority gates pass;
    // Fair Housing (Gate 4) and Them-First (Gate 5) still run on the content.
    try {
      const complianceResult = await evaluateOutbound({
        actorContext: {
          userId,
          role: "agent",
          brokerageId,
        },
        journeyType: "buyer",
        persona: "first_time",
        messageType: "social",
        content: processedContent,
        // Broadcast payload — see lib/video/script-compliance.ts for why the
        // stub contact is omitted rather than faked.
      })

      if (!complianceResult.allowed) {
        return {
          success: false,
          error: `Compliance blocked: ${complianceResult.violations?.[0] || "Content failed compliance check"}`,
          blocked: true,
        }
      }
    } catch (complianceError) {
      console.warn("[social-media-automation] Compliance evaluation failed:", complianceError)
      // LV-COMMS G13: a check that could not run is not a pass.
      return { success: false, error: "The fair-housing and compliance check could not run, so nothing was scheduled. Try again.", blocked: true }
    }

    // status and approval_status are two AXES, not one. status is the
    // publishing lifecycle (draft|scheduled|publishing|published|failed|
    // cancelled); approval_status is the broker gate (pending|approved|
    // rejected). This used to set status:"pending_approval", which the CHECK
    // has never accepted, so EVERY post from a brokerage that requires broker
    // approval failed to insert. A post awaiting approval is not scheduled —
    // it is a draft until the broker releases it.
    //
    // CONTRACT C5 ON THE REQUEST SIDE (wave 146, lane 146E — owner ruling 9; lane 146H Outside-lane 3): whether the post
    // needs someone else's approval is decided HERE, server-side, by the one authority answer (approverFor) — never by a
    // client-supplied flag. The scheduler who is a permitted approver of their own post (the owner agent, or the team
    // lead / brokerage as oversight) approves it by scheduling it, and that approval is RECORDED (approved_by / _at);
    // anyone else — or anyone at all where the tenant's recorded policy or a legal requirement makes the brokerage the
    // approver — files it as a draft awaiting the people approverFor names. `requiresBrokerApproval` can only TIGHTEN
    // (a person may always ask for review), never loosen. No answer = no post (fail closed). The legacy
    // `global_settings.additional_settings.social_requires_broker_approval` key is merged onto the survivor
    // `brokerage_settings.settings.publication_approval.require_brokerage_approval.social_post` (one vocabulary, §6):
    // it has no writer in code and 0 live rows (read 2026-10-29), so there is nothing to migrate.
    const { approverFor } = await import("@/lib/kernel/approval-authority")
    const approver = await approverFor({
      brokerageId,
      assetKind: "social_post",
      scope: effectiveAgentId ? { agentId: effectiveAgentId } : { agentUserId: userId },
      client: createServiceClient(),
    })
    if (!approver.ok) return { success: false, error: `Nobody can approve this post, so it was not created: ${approver.reason}` }
    const selfApproved = approver.permittedUserIds.includes(userId) && params.requiresBrokerApproval !== true
    const needsApproval = !selfApproved
    const initialStatus = needsApproval ? "draft" : "scheduled"
    const nowIso = new Date().toISOString()

    // INSERT social_posts — tenant fields are session-derived
    const { data: post, error: insertError } = await supabase
      .from("social_posts")
      .insert({
        brokerage_id: brokerageId,
        agent_id: effectiveAgentId,
        user_id: userId,
        platform: params.platform,
        post_type: params.postType,
        content: processedContent,
        media_urls: params.mediaUrls || [],
        hashtags: params.hashtags || [],
        scheduled_for: params.scheduledFor,
        social_account_id: params.socialAccountId,
        listing_id: params.listingId || null,
        status: initialStatus,
        approval_status: needsApproval ? "pending" : "approved",
        ...(needsApproval ? {} : { approved_by: userId, approved_at: nowIso }),
        brand_compliance_passed: null,
        ai_generated: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .maybeSingle()

    // Approval needed → tell the people approverFor NAMES (the owner, or whoever the policy names; the oversight chain
    // only when the primary is the scheduler themself) — not a hard-coded broker/admin list.
    if (needsApproval && post) {
      const primary = approver.primaryUserIds.filter((id) => id !== userId)
      const askees = (primary.length > 0 ? primary : approver.permittedUserIds.filter((id) => id !== userId)).slice(0, 5)
      if (askees.length === 0) console.warn("[social-media-automation.ts] post filed for approval but nobody else is permitted to approve it — it waits for the scheduler's own approval")

      for (const askee of askees) {
        const { error: notifyError } = await supabase.from("notifications").insert({
          user_id: askee,
          brokerage_id: brokerageId,
          type: "social_post_pending_approval",
          title: "Social Post Awaiting Approval",
          body: `A new ${params.platform} post is pending your approval.`,
          entity_type: "social_post",
          entity_id: post.id,
          is_read: false,
          created_at: new Date().toISOString(),
        })
        if (notifyError) console.warn("[social-media-automation.ts] notifications insert refused — the bell will not ring:", notifyError.message)
      }
    }

    if (insertError) {
      console.error("[social-media-automation] Insert error:", insertError)
      throw insertError
    }

    // Link to marketing campaign if provided
    if (params.campaignId && isValidUUID(params.campaignId)) {
      await bestEffort(supabase.from("marketing_assets").insert({
        brokerage_id: brokerageId,
        campaign_id: params.campaignId,
        asset_type: "social_post",
        asset_name: `${params.platform} - ${params.postType}`,
        source_table: "social_posts",
        source_id: post.id,
        approval_status: "pending",
        created_at: new Date().toISOString(),
      }), "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent")
    }

    // Increment feature usage
    await incrementFeatureUsage(userId, "social_automation")
      .catch((err) => console.warn("[social-media-automation] Usage increment failed:", err))

    // Fire kernel event
    // ONE EMIT (wave 101C): this row and its fan-out were two calls (an auditOnly emit, then a bare
    // processKernelEvent). One emitKernelEvent now — the reactor gets the lifecycleEventId. Equivalent:
    // same event/tenant/entity, and the reactor's reader for this event uses no metadata.
    await bestEffort(import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      entityType: "social_post",
      entityId: post.id,
      brokerageId: brokerageId,
      event: KernelEvent.SOCIAL_POST_SCHEDULED,
      metadata: {
        platform: params.platform,
        post_type: params.postType,
        scheduled_for: params.scheduledFor,
        listing_id: params.listingId,
        campaign_id: params.campaignId,
      },
    }).then(k.asWriteResult)), "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped")


    revalidatePath("/dashboard/social")
    return { success: true, data: post }
  } catch (error: any) {
    console.error("[social-media-automation] Schedule post error:", error)
    return { success: false, error: error.message || "Failed to schedule post" }
  }
}

/**
 * Approve a social post
 */
export async function approveSocialPost(postId: string, _approverUserId?: string) {
  { const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // a machine never approves (MN2 P2-3)
  // The result family is restored at the export's boundary (lib/kernel/action-ledger.ts resultFamily): this export's refusals come
  // from two scopes, so its callers could no longer read the fields of its result. The body below is unchanged.
  const { resultFamily: familyOf } = await import("@/lib/kernel/action-ledger")
  return familyOf(await (async () => {
  if (!isValidUUID(postId)) {
    return { success: false, error: "Invalid post ID" }
  }

  // approverUserId is IGNORED — always derived from session so callers can't
  // forge approvals on behalf of another user.
  const auth = await requireBrokerage()
  if (!auth.ok) return { success: false, error: auth.error }

  const ownsPost = await verifySocialPostInBrokerage(postId, auth.brokerageId)
  if (!ownsPost.ok) return { success: false, error: "Forbidden" }

  // CONTRACT C5 (wave 146, lane 146E — owner ruling 9: "the tenants approve their own ads/posts"): the approver is
  // chosen from the real authority hierarchy — the post's owner, their team lead / the brokerage as oversight, and the
  // brokerage ONLY where the tenant's policy (or a recorded legal requirement) requires it. Session user + session
  // tenant only; a refused read refuses the approval (fail closed).
  const { requirePublishApprover } = await import("@/lib/kernel/approval-authority")
  const authority = await requirePublishApprover({ brokerageId: auth.brokerageId, assetKind: "social_post", assetTable: "social_posts", assetId: postId, approverUserId: auth.userId, client: createServiceClient() })
  if (!authority.ok) return { success: false, error: authority.reason }

  const supabase = await createClient()

  try {
    // Approval is the LAST HUMAN STOP — a draft/pending post must leave here
    // publishable, or the loop dead-ends: the publisher only picks up
    // status='scheduled' AND scheduled_for <= now, so approving without
    // scheduling silently strands the post forever.
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {
    const { data: current, error: currentError } = await supabase
      .from("social_posts")
      .select("status, scheduled_for, user_id, approval_status")
      .eq("id", postId)
      .eq("brokerage_id", auth.brokerageId)
      .maybeSingle()
    if (currentError) throw currentError
    // ONLY A POST STILL AWAITING A PERSON (wave 159 round QZ pass 11, lane YN). TOMBSTONE: this door had no pending guard of its
    // own — it re-approved an approved post (a second approver and time over the first), approved a REJECTED one back to life,
    // and a write that matched nothing (CLAUDE.md §3) read as an approval. It now reads the post at its pending spelling
    // (lib/kernel/approval-pending.ts PIECE_PENDING.social), holds the write to that state, and COUNTS the rows it changed.
    if (!isPendingState("social", current as Record<string, unknown> | null)) return { success: false, error: POST_ALREADY_DECIDED }
    // "pending_approval" was never a valid status, so this arm could never
    // match. Approval-pending posts are drafts; the gate is approval_status.
    const needsScheduling = current?.status === "draft"

    const { data: released, error } = await admitPending(supabase
      .from("social_posts")
      .update({
        approval_status: "approved",
        approved_by: auth.userId,
        approved_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...(needsScheduling && {
          status: "scheduled",
          scheduled_for: current?.scheduled_for ?? new Date().toISOString(),
        }),
      })
      .eq("id", postId)
      .eq("brokerage_id", auth.brokerageId), "social")
      .select()

    if (error) throw error
    if (!Array.isArray(released) || released.length !== 1) return { success: false, error: POST_ALREADY_DECIDED }
    const post = released[0]

    // TELL THE AUTHOR — ported 2026-09-03 from the deleted duplicate
    // app/actions/social-publishing.ts handleContentApproved (orphan doctrine
    // §1.1: the survivor gets what the duplicate had first). The recipient's
    // tenant is resolved from the RECIPIENT's users row, not copied from the
    // post: badge-counts computes the brokerage from the session user's row, so
    // a row stamped with any other value is filtered out as surely as an
    // unstamped one. Best-effort — the approval already landed.
    const recipientUserId = (current as { user_id?: string | null } | null)?.user_id ?? null
    if (recipientUserId) {
      const svc = createServiceClient()
      const approvalTenant = await resolveRecipientBrokerageId(svc, recipientUserId)
      if (!approvalTenant.ok) {
        console.error(`[social-media-automation] approveSocialPost: ${approvalTenant.reason} — approval notification NOT written`)
      } else if (!approvalTenant.brokerageId) {
        console.error(`[social-media-automation] approveSocialPost: post ${postId}'s author has no brokerage — approval notification NOT written rather than written where the bell cannot count it`)
      } else {
        const { error: approvalNotifyError } = await svc.from("notifications").insert({
          user_id: recipientUserId,
          brokerage_id: approvalTenant.brokerageId,
          type: "content_approved",
          title: "Content Approved",
          body: "Your social media content has been approved and is ready to publish.",
          entity_type: "social_post",
          entity_id: postId,
          created_at: new Date().toISOString(),
        })
        if (approvalNotifyError) {
          console.error("[social-media-automation] content_approved notification insert refused:", approvalNotifyError.message)
        }
      }
    }

    revalidatePath("/dashboard/social")
    return { success: true, data: post }
  }
  return await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "social.post.approve", actor: { type: "user", userId: auth.userId, agentId: auth.agentId }, subject: { type: "social_post", id: postId }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED" }, ledgered).then(async (r) => (await import("@/lib/kernel/action-ledger")).resultFamily(r as Awaited<ReturnType<typeof ledgered>>))
  } catch (error: any) {
    console.error("[social-media-automation] Approve post error:", error)
    return { success: false, error: error.message || "Failed to approve post" }
  }
  })())
}

/**
 * Reject a social post
 */
export async function rejectSocialPost(postId: string, _rejectorUserId?: string, reason?: string) {
  if (!isValidUUID(postId)) {
    return { success: false, error: "Invalid post ID" }
  }

  // rejectorUserId is IGNORED — always derived from session.
  const auth = await requireBrokerage()
  if (!auth.ok) return { success: false, error: auth.error }

  const ownsPost = await verifySocialPostInBrokerage(postId, auth.brokerageId)
  if (!ownsPost.ok) return { success: false, error: "Forbidden" }

  // A REJECT IS A DECISION (wave 159 round QZ, integration after lane YN; OI-P7-3 "one approver list at every door"). TOMBSTONE:
  // this door asked only that the caller hold a seat in the post's brokerage, so any seat (an ISA, another agent) could reject any
  // post, and it rewrote an APPROVED or already-published post to rejected/cancelled. It now asks the same authority as
  // approveSocialPost above (requirePublishApprover, contract C5), reads the post at its pending spelling
  // (lib/kernel/approval-pending.ts PIECE_PENDING.social), holds the write to that state, and COUNTS the rows it changed.
  const { requirePublishApprover } = await import("@/lib/kernel/approval-authority")
  const authority = await requirePublishApprover({ brokerageId: auth.brokerageId, assetKind: "social_post", assetTable: "social_posts", assetId: postId, approverUserId: auth.userId, client: createServiceClient() })
  if (!authority.ok) return { success: false, error: authority.reason }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {

  const supabase = await createClient()

  try {
    const { data: current, error: currentError } = await supabase
      .from("social_posts")
      .select("approval_status")
      .eq("id", postId)
      .eq("brokerage_id", auth.brokerageId)
      .maybeSingle()
    if (currentError) throw currentError
    if (!isPendingState("social", current as Record<string, unknown> | null)) return { success: false, error: POST_NOT_REJECTED }

    const { data: rejected, error } = await admitPending(supabase
      .from("social_posts")
      .update({
        approval_status: "rejected",
        status: "cancelled",
        error_message: reason || "Rejected by approver",
        updated_at: new Date().toISOString(),
      })
      .eq("id", postId)
      .eq("brokerage_id", auth.brokerageId), "social")
      .select()

    if (error) throw error
    if (!Array.isArray(rejected) || rejected.length !== 1) return { success: false, error: POST_NOT_REJECTED }
    const post = rejected[0]

    revalidatePath("/dashboard/social")
    return { success: true, data: post }
  } catch (error: any) {
    console.error("[social-media-automation] Reject post error:", error)
    return { success: false, error: error.message || "Failed to reject post" }
  }
  }
  return ledgerSessionAction({ brokerageId: auth.brokerageId, action: "social.post.reject", actor: { type: "user", userId: auth.userId, agentId: auth.agentId }, subject: { type: "social_post", id: postId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>)
}

// ============================================
// QUEUE / DELIVERY READS
// ============================================
//
// LIVE VOCABULARIES (verified against project hrvaqgvukzxfskkcrwbt).
// These are the CHECK constraints on social_posts. A filter value outside them
// can never match a row, so a caller passing one used to get a silent empty
// list that reads as "you have no posts". They are rejected explicitly instead.
//   social_posts_status_check          → draft|scheduled|publishing|published|failed|cancelled
//   social_posts_approval_status_check → pending|approved|rejected
//   social_posts_platform_check        → facebook|instagram|linkedin|twitter|tiktok|
//                                        youtube|pinterest|google_business|all
// NOTE there is NO 'pending_approval' STATUS. Approval lives in its own column.
const SOCIAL_POST_STATUSES = [
  "draft", "scheduled", "publishing", "published", "failed", "cancelled",
] as const
const SOCIAL_APPROVAL_STATUSES = ["pending", "approved", "rejected"] as const
const SOCIAL_PLATFORMS = [
  "facebook", "instagram", "linkedin", "twitter", "tiktok",
  "youtube", "pinterest", "google_business", "all",
] as const

/**
 * Get social queue with filters.
 *
 * The brokerage is resolved FROM THE SESSION. It used to be the first
 * positional argument, which made this a "use server" action that would read
 * whatever tenant the browser named.
 *
 * Returns a verdict, not a bare array: `[]` is indistinguishable from an RLS
 * denial, and rendering a refused read as "you have nothing scheduled" is the
 * failure mode this rail is most prone to.
 */
export async function getSocialQueue(filters?: {
  platform?: string
  status?: string
  agentId?: string
  approvalStatus?: string
  limit?: number
}): Promise<
  | { ok: true; posts: any[] }
  | { ok: false; error: string }
> {
  const ctx = await requireBrokerage()
  if (!ctx.ok) return { ok: false, error: ctx.error }

  if (filters?.platform && !(SOCIAL_PLATFORMS as readonly string[]).includes(filters.platform)) {
    return { ok: false, error: `Unsupported platform filter: ${filters.platform}` }
  }
  if (filters?.status && !(SOCIAL_POST_STATUSES as readonly string[]).includes(filters.status)) {
    return { ok: false, error: `Unsupported status filter: ${filters.status}` }
  }
  if (
    filters?.approvalStatus &&
    !(SOCIAL_APPROVAL_STATUSES as readonly string[]).includes(filters.approvalStatus)
  ) {
    return { ok: false, error: `Unsupported approval filter: ${filters.approvalStatus}` }
  }
  if (filters?.agentId) {
    if (!isValidUUID(filters.agentId)) return { ok: false, error: "Invalid agent id" }
    if (!(await verifyAgentInBrokerage(filters.agentId, ctx.brokerageId))) {
      return { ok: false, error: "That agent is not in this brokerage" }
    }
  }

  const supabase = await createClient()

  let query = supabase
    .from("social_posts")
    .select(
      `
      *,
      social_media_accounts (id, platform, account_name),
      social_engagement_tracking (*)
    `
    )
    .eq("brokerage_id", ctx.brokerageId)
    .order("scheduled_for", { ascending: true })
    .limit(Math.min(Math.max(filters?.limit ?? 200, 1), 500))

  if (filters?.platform) query = query.eq("platform", filters.platform)
  if (filters?.status) query = query.eq("status", filters.status)
  if (filters?.agentId) query = query.eq("agent_id", filters.agentId)
  if (filters?.approvalStatus) query = query.eq("approval_status", filters.approvalStatus)

  const { data, error } = await query

  if (error) {
    console.error("[social-media-automation] Get social queue error:", error)
    return { ok: false, error: error.message }
  }

  return { ok: true, posts: data ?? [] }
}

/**
 * Get the engagement measurement history for one post.
 * The post is confirmed to belong to the caller's brokerage first — a bare
 * postId over a user client leans on RLS, and social_engagement_tracking rows
 * are only reachable through their post.
 */
export async function getSocialEngagement(postId: string): Promise<
  | { ok: true; measurements: any[] }
  | { ok: false; error: string }
> {
  const ctx = await requireBrokerage()
  if (!ctx.ok) return { ok: false, error: ctx.error }
  if (!isValidUUID(postId)) return { ok: false, error: "Invalid post id" }

  const owned = await verifySocialPostInBrokerage(postId, ctx.brokerageId)
  if (!owned.ok) return { ok: false, error: "Post not found" }

  const supabase = await createClient()

  const { data, error } = await supabase
    .from("social_engagement_tracking")
    .select("*")
    .eq("social_post_id", postId)
    .eq("brokerage_id", ctx.brokerageId)
    .order("captured_at", { ascending: false })

  if (error) {
    console.error("[social-media-automation] Get engagement error:", error)
    return { ok: false, error: error.message }
  }

  return { ok: true, measurements: data ?? [] }
}

/**
 * Get the full publish-attempt log for one post.
 *
 * The dashboard page preloads logs for FAILED posts only; this is the
 * on-demand per-post history (every queue/publish/fail attempt, provider
 * response and error), for any post in the caller's brokerage.
 */
export async function getPublishLog(postId: string): Promise<
  | { ok: true; attempts: any[] }
  | { ok: false; error: string }
> {
  const ctx = await requireBrokerage()
  if (!ctx.ok) return { ok: false, error: ctx.error }
  if (!isValidUUID(postId)) return { ok: false, error: "Invalid post id" }

  const owned = await verifySocialPostInBrokerage(postId, ctx.brokerageId)
  if (!owned.ok) return { ok: false, error: "Post not found" }

  const supabase = await createClient()

  const { data, error } = await supabase
    .from("social_publish_log")
    .select("*")
    .eq("social_post_id", postId)
    .eq("brokerage_id", ctx.brokerageId)
    .order("created_at", { ascending: false })

  if (error) {
    console.error("[social-media-automation] Get publish log error:", error)
    return { ok: false, error: error.message }
  }

  return { ok: true, attempts: data ?? [] }
}

// ============================================
// AUTOMATED LISTING POSTS
// ============================================

export async function createListingPosts(params: {
  propertyId: string
  agentId: string
  brokerageId: string
  platforms: string[]
  /**
   * Wave 142 (lane 142H): the Coming-Soon card shows the AI post as an editable textarea ("edit before
   * publishing") and then called this action WITHOUT the edit — every platform got a fresh generation and
   * the agent's review went nowhere. When the reviewed copy is passed it is what ships (no second LLM
   * call); scheduleSocialPost still runs the outbound compliance gate on it, exactly as on generated text.
   */
  contentOverride?: string
}) {
  if (!isValidUUID(params.agentId) || !isValidUUID(params.propertyId) || !isValidUUID(params.brokerageId)) {
    return { success: false, error: "Invalid IDs" }
  }

  const supabase = await createClient()

  try {
    // Fetch listing + first photo from listing_media for media_urls
    const { data: property } = await supabase
      .from("listings")
      .select("id, brokerage_id, address, city, state, zip, status, lifecycle_stage, list_price, bedrooms, bathrooms, sqft")
      .eq("id", params.propertyId)
      .maybeSingle()

    // Get primary photo for the listing
    const { data: primaryMedia } = await supabase
      .from("listing_media")
      .select("file_url")
      .eq("listing_id", params.propertyId)
      .eq("is_primary", true)
      .eq("media_type", "photo")
      .maybeSingle()

    if (!property) {
      return { success: false, error: "Property not found" }
    }

    // OWNER RULING 1 (wave 145, lane 145Z — lane 145B Outside-lane 3): a Coming Soon listing's public posts print only
    // the line the address rule allows. A person's reviewed copy is checked in REFUSE mode (they are told what to
    // change); generated copy is prompted with the public line and scrubbed in REDACT mode. Fail closed inside the rule.
    const listingRow = property as { id: string; brokerage_id: string; address: string | null; city: string | null; state: string | null; zip: string | null; status?: string | null; lifecycle_stage?: string | null }
    const { isPublicComingSoonListing, resolveComingSoonCreativeAddress, guardComingSoonCreativeText } = await import("@/lib/marketing/listing-public-address")
    const comingSoon = isPublicComingSoonListing(listingRow)
      ? await resolveComingSoonCreativeAddress({ policyClient: createServiceClient() as any, termsClient: createServiceClient() as any, listing: listingRow })
      : null
    if (comingSoon && params.contentOverride?.trim()) {
      const g = guardComingSoonCreativeText(params.contentOverride, listingRow, comingSoon, "refuse")
      if (!g.ok) return { success: false, error: g.findings.join(" ") }
    }
    const promptProperty = comingSoon ? { ...property, address: comingSoon.addressLine } : property

    const results = []

    for (const platform of params.platforms) {
      // Get connected account for this platform
      const { data: account } = await supabase
        .from("social_media_accounts")
        .select("id")
        .eq("agent_id", params.agentId)
        .eq("platform", platform)
        .eq("is_active", true)
        .maybeSingle()

      if (!account) {
        results.push({ platform, success: false, error: `No connected ${platform} account` })
        continue
      }

      // The agent-reviewed copy wins; otherwise generate platform-optimized content
      const reviewed = params.contentOverride?.trim()
      const content: { text: string; hashtags: string[] } = reviewed
        ? { text: reviewed, hashtags: [] }
        : await generatePlatformContent({
            platform,
            property: promptProperty,
            agentId: params.agentId,
          })
      if (comingSoon && !reviewed) content.text = guardComingSoonCreativeText(content.text, listingRow, comingSoon, "redact").text

      // Schedule post for optimal time
      const optimalTime = getOptimalPostingTime(platform)

      const result = await scheduleSocialPost({
        brokerageId: params.brokerageId,
        agentId: params.agentId,
        userId: params.agentId,
        platform,
        postType: "new_listing",
        content: content.text,
        mediaUrls: primaryMedia?.file_url ? [primaryMedia.file_url] : [],
        hashtags: content.hashtags,
        scheduledFor: optimalTime,
        socialAccountId: account.id,
        listingId: params.propertyId,
      })

      results.push({ platform, success: result.success, postId: result.data?.id })
    }

    return { success: true, data: results }
  } catch (error) {
    console.error("[social-media-automation] Create listing posts error:", error)
    return { success: false, error: "Failed to create listing posts" }
  }
}

async function generatePlatformContent(params: { platform: string; property: any; agentId: string }) {
  const platformSpecs: Record<string, any> = {
    facebook: { maxLength: 500, style: "conversational", hashtagCount: 3 },
    instagram: { maxLength: 2200, style: "visual-first", hashtagCount: 20 },
    linkedin: { maxLength: 1300, style: "professional", hashtagCount: 5 },
    twitter: { maxLength: 280, style: "concise", hashtagCount: 2 },
    tiktok: { maxLength: 150, style: "casual", hashtagCount: 5 },
    youtube: { maxLength: 5000, style: "detailed", hashtagCount: 10 },
    pinterest: { maxLength: 500, style: "descriptive", hashtagCount: 5 },
  }

  const spec = platformSpecs[params.platform] || platformSpecs.facebook

  const prompt = `Create ${params.platform} post for this property listing:

Address: ${params.property.address}
Price: $${params.property.list_price?.toLocaleString() || params.property.price?.toLocaleString()}
Beds: ${params.property.bedrooms} | Baths: ${params.property.bathrooms}
SqFt: ${params.property.sqft || params.property.square_feet}

PLATFORM: ${params.platform}
Max Length: ${spec.maxLength} characters
Style: ${spec.style}
Hashtags: ${spec.hashtagCount}

OUTPUT FORMAT (JSON):
{
  "text": "engaging post text",
  "hashtags": ["RealEstate", "HomesForSale"]
}`

  try {
    const response = await generateAIResponse({
      prompt,
      metadata: {
        userId: params.agentId,
        brokerageId: "system",
        agentId: params.agentId,
        feature: "social_post_generation",
      },
    })

    return parseAIJsonResponse(response.text)
  } catch (error) {
    // Fallback content
    return {
      text: `Just Listed! Beautiful ${params.property.bedrooms}BR/${params.property.bathrooms}BA home in ${params.property.city || "your area"}. Contact me for a showing!`,
      hashtags: ["RealEstate", "JustListed", "HomesForSale"],
    }
  }
}

function getOptimalPostingTime(platform: string): string {
  const optimalTimes: Record<string, { hour: number; day: string }> = {
    facebook: { hour: 13, day: "wednesday" },
    instagram: { hour: 11, day: "tuesday" },
    linkedin: { hour: 9, day: "tuesday" },
    twitter: { hour: 12, day: "wednesday" },
    tiktok: { hour: 19, day: "thursday" },
    youtube: { hour: 14, day: "friday" },
    pinterest: { hour: 20, day: "saturday" },
  }

  const time = optimalTimes[platform] || { hour: 14, day: "tuesday" }
  const today = new Date()
  const daysUntilOptimal = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].indexOf(time.day)
  const daysToAdd = (daysUntilOptimal - today.getDay() + 7) % 7 || 7

  const scheduledDate = new Date(today)
  scheduledDate.setDate(today.getDate() + daysToAdd)
  scheduledDate.setHours(time.hour, 0, 0, 0)

  return scheduledDate.toISOString()
}

// ============================================
// PERFORMANCE ANALYTICS
// ============================================

/** A measured engagement snapshot. Every field is optional: an unsupplied
 *  metric is LEFT ALONE, never written as 0. Zeroing an unknown is how a
 *  platform that does not expose "saves" ends up asserting there were none. */
export interface PostEngagementMetrics {
  impressions?: number | null
  likes?: number | null
  comments?: number | null
  shares?: number | null
  saves?: number | null
  clicks?: number | null
  leads?: number | null
}

const METRIC_COLUMNS: Array<[keyof PostEngagementMetrics, string]> = [
  ["impressions", "impressions_count"],
  ["likes", "likes_count"],
  ["comments", "comments_count"],
  ["shares", "shares_count"],
  ["saves", "saves_count"],
  ["clicks", "clicks_count"],
  ["leads", "leads_generated"],
]

/**
 * Record a measured engagement snapshot for one post.
 *
 * THREE THINGS WERE WRONG HERE AND ARE FIXED:
 *  1. brokerageId came from the caller. social_engagement_tracking.brokerage_id
 *     is NOT NULL and its RLS policy is a strict equality, but a "use server"
 *     action must not take the tenant from the browser at all. Session now.
 *  2. `.upsert(...)` with no onConflict. social_engagement_tracking's only
 *     unique constraint is its PRIMARY KEY on `id` (verified live) and `id` is
 *     never supplied, so every "upsert" INSERTED A NEW ROW. The dashboard reads
 *     social_engagement_tracking[0] — an arbitrary one of those duplicates.
 *     There is one current-state row per (post, platform) now, kept by an
 *     explicit read-then-update-or-insert. No DDL required.
 *  3. The write result was discarded and `{ success: true }` returned
 *     unconditionally, so an RLS refusal reported as a save.
 */
export async function trackPostPerformance(
  postId: string,
  metrics: PostEngagementMetrics
): Promise<{ success: boolean; error?: string; measurement?: any }> {
  const ctx = await requireBrokerage()
  if (!ctx.ok) return { success: false, error: ctx.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof trackPostPerformance>>>({ brokerageId: ctx.brokerageId, action: "social.post_performance.record", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId }, subject: { type: "social_post", id: postId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
  if (!isValidUUID(postId)) return { success: false, error: "Invalid post id" }

  const supabase = await createClient()

  // Resolve platform from the post, and confirm the post is this tenant's.
  const { data: post, error: postError } = await supabase
    .from("social_posts")
    .select("id, platform, brokerage_id")
    .eq("id", postId)
    .eq("brokerage_id", ctx.brokerageId)
    .maybeSingle()

  if (postError) {
    console.error("[social-media-automation] Track performance post read error:", postError)
    return { success: false, error: postError.message }
  }
  // platform is NOT NULL on both tables; there is no honest "unknown" fallback.
  if (!post?.platform) return { success: false, error: "Post not found" }

  const patch: Record<string, unknown> = { captured_at: new Date().toISOString() }
  for (const [key, column] of METRIC_COLUMNS) {
    const value = metrics[key]
    if (value === undefined || value === null) continue
    const n = Number(value)
    if (!Number.isFinite(n) || n < 0) {
      return { success: false, error: `Invalid value for ${String(key)}` }
    }
    patch[column] = Math.round(n)
  }
  if (Object.keys(patch).length === 1) {
    return { success: false, error: "No metrics supplied" }
  }

  const { data: existing, error: existingError } = await supabase
    .from("social_engagement_tracking")
    .select("id")
    .eq("social_post_id", postId)
    .eq("brokerage_id", ctx.brokerageId)
    .eq("platform", post.platform)
    .order("captured_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (existingError) {
    console.error("[social-media-automation] Track performance read error:", existingError)
    return { success: false, error: existingError.message }
  }

  const written = existing
    ? await supabase
        .from("social_engagement_tracking")
        .update(patch)
        .eq("id", (existing as { id: string }).id)
        .eq("brokerage_id", ctx.brokerageId)
        .select()
        .maybeSingle()
    : await supabase
        .from("social_engagement_tracking")
        .insert({
          social_post_id: postId,
          brokerage_id: ctx.brokerageId,
          platform: post.platform,
          ...patch,
        })
        .select()
        .maybeSingle()

  if (written.error) {
    console.error("[social-media-automation] Track performance write error:", written.error)
    return { success: false, error: written.error.message }
  }
  // A filtered update that matched nothing is not an error to PostgREST.
  if (!written.data) return { success: false, error: "Measurement was not saved" }

  revalidatePath("/dashboard/social")
  return { success: true, measurement: written.data }
  })
}

/**
 * Pull the latest REAL platform measurement for one post into the engagement
 * table the social dashboard renders.
 *
 * PROVENANCE: the numbers come from social_media_analytics, which is written
 * ONLY by lib/social/analytics-sync.ts:syncSocialAnalytics — the nightly cron
 * (/api/cron/social-analytics-sync, 07:45 UTC) that calls each platform's own
 * API with the tenant's stored token. Nothing here contacts a platform, invents
 * a number, or substitutes a zero for a metric a platform did not report.
 *
 * Why this exists: social_engagement_tracking is what the dashboard post cards
 * read, and its only other writer is the publish cron's initial all-zero row —
 * so those cards showed a permanent 0/0/0/0. This projects the measured row
 * across. `engagements` has no column of its own here and is returned for
 * display rather than being split into fabricated likes/comments/shares.
 */
export async function refreshPostEngagementFromSync(postId: string): Promise<{
  success: boolean
  error?: string
  reason?: "no_measurement"
  measuredAt?: string
  engagements?: number | null
  measurement?: any
}> {
  const ctx = await requireBrokerage()
  if (!ctx.ok) return { success: false, error: ctx.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof refreshPostEngagementFromSync>>>({ brokerageId: ctx.brokerageId, action: "social.post_performance.refresh", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId }, subject: { type: "social_post", id: postId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
  if (!isValidUUID(postId)) return { success: false, error: "Invalid post id" }

  const supabase = await createClient()

  const { data: synced, error: syncedError } = await supabase
    .from("social_media_analytics")
    .select("impressions, engagements, clicks, measured_at")
    .eq("post_id", postId)
    .eq("brokerage_id", ctx.brokerageId)
    .order("measured_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (syncedError) {
    console.error("[social-media-automation] Synced metric read error:", syncedError)
    return { success: false, error: syncedError.message }
  }
  if (!synced) {
    return {
      success: false,
      reason: "no_measurement",
      error:
        "No platform measurement recorded for this post yet. The analytics sync runs nightly and only covers posts published with a real platform post id.",
    }
  }

  const result = await trackPostPerformance(postId, {
    impressions: synced.impressions,
    clicks: synced.clicks,
  })
  if (!result.success) return { success: false, error: result.error }

  return {
    success: true,
    measuredAt: synced.measured_at as string,
    engagements: (synced.engagements as number | null) ?? null,
    measurement: result.measurement,
  }
  })
}

export async function getSocialMediaAnalytics(
  _brokerageId?: string, // ignored — a "use server" action must not take its tenant from the browser
  dateRange?: { start: string; end: string }
) {
  const ctx = await requireBrokerage()
  if (!ctx.ok) return null
  const brokerageId = ctx.brokerageId

  const supabase = await createClient()

  try {
    let query = supabase
      .from("social_posts")
      .select("*, engagement:social_engagement_tracking(*)")
      .eq("brokerage_id", brokerageId)
      .eq("status", "published")

    // Per-user scoping merged in from the retired social-publishing reader: an
    // ordinary agent sees their own posts' performance, leadership sees the
    // brokerage's.
    if (!seesAllBrokeragePosts(ctx.userType)) {
      query = query.eq("user_id", ctx.userId)
    }

    if (dateRange?.start) {
      query = query.gte("published_at", dateRange.start)
    }
    if (dateRange?.end) {
      query = query.lte("published_at", dateRange.end)
    }

    const { data: posts } = await query

    const totalPosts = posts?.length || 0

    // REAL synced platform metrics (lib/social/analytics-sync.ts writes
    // social_media_analytics, keyed on post_id). The legacy
    // social_engagement_tracking rows are often empty — when a synced
    // measurement exists for a post it WINS for impressions/engagement/clicks,
    // so the tenant dashboard shows what the platforms actually reported.
    const syncedByPost = new Map<string, { impressions: number; engagements: number; clicks: number }>()
    if (totalPosts > 0) {
      const { data: syncedRows } = await supabase
        .from("social_media_analytics")
        .select("post_id, impressions, engagements, clicks")
        .eq("brokerage_id", brokerageId)
        .in("post_id", (posts ?? []).map((p) => p.id))
      for (const r of (syncedRows ?? []) as Array<{ post_id: string; impressions: number | null; engagements: number | null; clicks: number | null }>) {
        syncedByPost.set(r.post_id, {
          impressions: r.impressions ?? 0,
          engagements: r.engagements ?? 0,
          clicks: r.clicks ?? 0,
        })
      }
    }

    // Aggregate engagement metrics
    let totalImpressions = 0
    let totalLikes = 0
    let totalComments = 0
    let totalShares = 0
    let totalClicks = 0
    let totalLeads = 0
    let totalEngagement = 0

    const platformBreakdown: Record<string, { posts: number; impressions: number; engagement: number }> = {}

    posts?.forEach((post) => {
      const engagement = Array.isArray(post.engagement) ? post.engagement[0] : post.engagement
      const synced = syncedByPost.get(post.id)

      const trackedEngagement =
        (engagement?.likes_count || 0) +
        (engagement?.comments_count || 0) +
        (engagement?.shares_count || 0)
      const postImpressions = synced ? synced.impressions : engagement?.impressions_count || 0
      const postEngagement = synced && synced.engagements > 0 ? synced.engagements : trackedEngagement
      const postClicks = synced && synced.clicks > 0 ? synced.clicks : engagement?.clicks_count || 0

      totalImpressions += postImpressions
      totalLikes += engagement?.likes_count || 0
      totalComments += engagement?.comments_count || 0
      totalShares += engagement?.shares_count || 0
      totalClicks += postClicks
      totalLeads += engagement?.leads_generated || 0
      totalEngagement += postEngagement

      if (!platformBreakdown[post.platform]) {
        platformBreakdown[post.platform] = { posts: 0, impressions: 0, engagement: 0 }
      }
      platformBreakdown[post.platform].posts++
      platformBreakdown[post.platform].impressions += postImpressions
      platformBreakdown[post.platform].engagement += postEngagement
    })
    const avgEngagementRate = totalImpressions > 0 ? (totalEngagement / totalImpressions) * 100 : 0

    const topPosts =
      posts
        ?.sort((a, b) => {
          const aEng = Array.isArray(a.engagement) ? a.engagement[0] : a.engagement
          const bEng = Array.isArray(b.engagement) ? b.engagement[0] : b.engagement
          return ((bEng?.likes_count || 0) + (bEng?.comments_count || 0)) -
                 ((aEng?.likes_count || 0) + (aEng?.comments_count || 0))
        })
        .slice(0, 5) || []

    return {
      totalPosts,
      totalImpressions,
      totalEngagement,
      totalLikes,
      totalComments,
      totalShares,
      totalClicks,
      totalLeads,
      avgEngagementRate,
      topPosts,
      platformBreakdown,
    }
  } catch (error) {
    console.error("[social-media-automation] Get analytics error:", error)
    return null
  }
}

// ============================================
// POST LIFECYCLE — RETRY, DELETE, RESCHEDULE, EDIT
// ============================================

/**
 * Retry a failed post — resets status to 'scheduled' and clears error_message.
 * Increments an error_count column (added via migration) for circuit-breaker tracking.
 */
export async function retryFailedPost(postId: string, userId: string) {
  if (!isValidUUID(postId)) {
    return { success: false, error: "Invalid IDs" }
  }
  // WAVE 155 (lane 155S3): the sibling gate (requireBrokerage, as updateSocialPost uses) FIRST. This public endpoint had none and
  // stamped the BODY `userId` as the actor of the retry event; the actor and tenant are now the session's, and a body id naming
  // another user is refused.
  const auth = await requireBrokerage()
  if (!auth.ok) return { success: false, error: auth.error }
  if (userId && userId !== auth.userId) return { success: false, error: "Forbidden" }

  { const gate = await (await import("@/lib/social/coordinated-posting")).reconcileBeforeResend(createServiceClient(), auth.brokerageId, postId); if (!gate.resend) { revalidatePath("/dashboard/social"); return { success: false, error: gate.why } } } // WAVE 157 (157C, D17 ruling 4): an UNKNOWN publish outcome is reconciled with the provider BEFORE a person's retry — already live → recorded, not re-sent; unaskable → held for a person; proven absent → retried once (lib/social/coordinated-posting.ts reconcileBeforeResend). One line: the file:line pins below stay true.
  const supabase = await createClient()
  try {
    const { data: post, error } = await supabase
      .from("social_posts")
      .update({
        status: "scheduled",
        error_message: null,
        approval_status: "pending",
        updated_at: new Date().toISOString(),
      })
      .eq("id", postId)
      .eq("brokerage_id", auth.brokerageId)
      .eq("status", "failed") // only retry truly failed posts
      .select()
      .maybeSingle()

    if (error) throw error
    if (!post) return { success: false, error: "Post not found or not in failed state" }

    // Log the retry attempt
    await bestEffort(supabase.from("social_publish_log").insert({
      social_post_id: postId,
      brokerage_id: post.brokerage_id,
      platform: post.platform,
      account_id: post.social_account_id,
      publish_status: "queued",
      created_at: new Date().toISOString(),
    }), "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent")

    await bestEffort(import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      entityType: "social_post",
      entityId: postId,
      brokerageId: post.brokerage_id,
      event: "social_post_retry_queued",
      actorUserId: auth.userId,
      metadata: { retried_at: new Date().toISOString() },
    }).then(k.asWriteResult)), "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped")

    revalidatePath("/dashboard/social")
    return { success: true, data: post }
  } catch (error: any) {
    console.error("[social-media-automation] Retry post error:", error)
    return { success: false, error: error.message || "Failed to retry post" }
  }
}

/**
 * Soft-delete a social post — sets status to 'cancelled' and records actor.
 * Does NOT hard-delete the row so publish logs are preserved.
 */
export async function deleteSocialPost(postId: string, userId: string) {
  if (!isValidUUID(postId)) {
    return { success: false, error: "Invalid IDs" }
  }
  // WAVE 155 (lane 155S3): sibling gate first — see retryFailedPost.
  const auth = await requireBrokerage()
  if (!auth.ok) return { success: false, error: auth.error }
  if (userId && userId !== auth.userId) return { success: false, error: "Forbidden" }

  const supabase = await createClient()

  try {
    // MERGED (wave 155, lane 155R29) from the retired app/actions/social-publishing.ts deleteSocialPost twin: an ordinary agent
    // cancels only their OWN post; leadership (seesAllBrokeragePosts) any post in the tenant. Same rule the analytics reader keeps.
    let cancelQuery = supabase
      .from("social_posts")
      .update({
        status: "cancelled",
        updated_at: new Date().toISOString(),
      })
      .eq("id", postId)
      .eq("brokerage_id", auth.brokerageId)
      .in("status", ["draft", "scheduled", "failed", "cancelled"])
    if (!seesAllBrokeragePosts(auth.userType)) cancelQuery = cancelQuery.eq("user_id", auth.userId)
    const { data: post, error } = await cancelQuery
      .select("id, brokerage_id, platform, status")
      .maybeSingle()

    if (error) throw error
    if (!post) return { success: false, error: "Post not found or already published — cannot delete" }

    await bestEffort(import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      entityType: "social_post",
      entityId: postId,
      brokerageId: post.brokerage_id,
      event: "social_post_deleted",
      actorUserId: auth.userId,
      metadata: { deleted_at: new Date().toISOString() },
    }).then(k.asWriteResult)), "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped")

    revalidatePath("/dashboard/social")
    return { success: true }
  } catch (error: any) {
    console.error("[social-media-automation] Delete post error:", error)
    return { success: false, error: error.message || "Failed to delete post" }
  }
}

/**
 * Update an existing draft or scheduled post's content, hashtags, or platform.
 * Cannot edit published or failed posts.
 */
export async function updateSocialPost(params: {
  postId: string
  userId: string
  content?: string
  hashtags?: string[]
  mediaUrls?: string[]
  platform?: string
  postType?: string
  scheduledFor?: string
}) {
  if (!isValidUUID(params.postId) || !isValidUUID(params.userId)) {
    return { success: false, error: "Invalid IDs" }
  }

  const auth = await requireBrokerage()
  if (!auth.ok) return { success: false, error: auth.error }
  const supabase = await createClient()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {

  try {
    const updatePayload: Record<string, any> = { updated_at: new Date().toISOString() }
    if (params.content    !== undefined) updatePayload.content      = params.content
    if (params.hashtags   !== undefined) updatePayload.hashtags     = params.hashtags
    if (params.mediaUrls  !== undefined) updatePayload.media_urls   = params.mediaUrls
    if (params.platform   !== undefined) updatePayload.platform     = params.platform
    if (params.postType   !== undefined) updatePayload.post_type    = params.postType
    if (params.scheduledFor !== undefined) updatePayload.scheduled_for = params.scheduledFor

    // MERGED (wave 155, lane 155R29) from the retired app/actions/social-publishing.ts updateSocialPost twin: the edit is pinned to
    // the SESSION tenant (it rode RLS alone), and an ordinary agent edits only their OWN post (leadership: any in the tenant). The
    // twin's caller-supplied `status` was NOT merged — a post's status moves only through approveSocialPost / rejectSocialPost
    // (the approver roster) and the publish cron, never through an author's edit.
    let editQuery = supabase
      .from("social_posts")
      .update(updatePayload)
      .eq("id", params.postId)
      .eq("brokerage_id", auth.brokerageId)
      .in("status", ["draft", "scheduled"]) // only editable statuses
    if (!seesAllBrokeragePosts(auth.userType)) editQuery = editQuery.eq("user_id", auth.userId)
    const { data: post, error } = await editQuery
      .select()
      .maybeSingle()

    if (error) throw error
    if (!post) return { success: false, error: "Post not found or not editable" }

    revalidatePath("/dashboard/social")
    return { success: true, data: post }
  } catch (error: any) {
    console.error("[social-media-automation] Update post error:", error)
    return { success: false, error: error.message || "Failed to update post" }
  }
  }
  return ledgerSessionAction({ brokerageId: auth.brokerageId, action: "social.post.update", actor: { type: "user", userId: auth.userId, agentId: auth.agentId }, subject: { type: "social_post", id: params.postId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { rescheduled: params.scheduledFor !== undefined } }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>)
}

/**
 * Reschedule an existing post to a new datetime.
 */
export async function rescheduleSocialPost(postId: string, userId: string, newScheduledFor: string) {
  return updateSocialPost({ postId, userId, scheduledFor: newScheduledFor })
}
