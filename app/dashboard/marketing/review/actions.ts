"use server"

/**
 * /dashboard/marketing/review — server actions.
 *
 * Pulls every "AI prepared this for you to review" item into a single payload
 * so the agent can triage in one place. Sources:
 *
 *   - ai_message_drafts   (status='pending' + trigger_event from media events)
 *   - social_posts        (ai_generated=true, status in scheduled/draft/compliance_review)
 *   - listing_media       (approval_required AND is_approved=false)
 *   - qr_codes            (recently created, listing/open_house/event/general)
 *
 * Inline actions also live here so the client can dismiss/approve without
 * shipping new endpoints — the existing approveListingMedia / rejectListingMedia
 * actions in app/actions/listing-media.ts are reused.
 */

import { createServiceClient } from "@/lib/supabase/service"
import { requireCallerTenant } from "@/lib/auth/require-caller"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"

const MEDIA_TRIGGERS = ["video.generated", "image.generated"]

export interface MarketingReviewSnapshot {
  drafts: Array<{
    id:               string
    channel:          string
    draft_subject:    string | null
    draft_body:       string
    contact_name:     string | null
    contact_id:       string | null
    trigger_event:    string | null
    context_summary:  string | null
    created_at:       string
  }>
  socialPosts: Array<{
    id:             string
    platform:       string
    content:        string | null
    media_urls:     string[]
    listing_id:     string | null
    status:         string
    scheduled_for:  string | null
    created_at:     string
  }>
  pendingMedia: Array<{
    id:            string
    listing_id:    string
    listing_label: string | null
    media_type:    string
    file_url:      string
    thumbnail_url: string | null
    created_at:    string
  }>
  recentQrCodes: Array<{
    id:           string
    label:        string
    slug:         string
    target_url:   string
    purpose:      string
    listing_id:   string | null
    scan_count:   number
    created_at:   string
    /** Server-rendered PNG of the tracked scan link (wave 81D) — null when the render failed. */
    image_data_url: string | null
  }>
}

export async function loadMarketingReview(params: {
  brokerageId: string
  agentUserId: string | null
  isAgentScope: boolean
}): Promise<MarketingReviewSnapshot> {
  // SESSION GATE (lane 91D2, CLAUDE.md §4). This "use server" export had NO gate:
  // any caller naming a brokerage id read its pending AI drafts (with contact
  // names), social posts, media and QR codes on the service client. The tenant is
  // now the session's (a different body brokerage is refused), the scoped user is
  // the signed-in one, and only a tenant admin (the one roster) may widen to the
  // whole brokerage — a caller can no longer pass isAgentScope:false for itself.
  const caller = await requireCallerTenant(params.brokerageId)
  if (!caller.ok) throw new Error(caller.error)
  params = {
    brokerageId: caller.brokerageId,
    agentUserId: caller.userId,
    isAgentScope: params.isAgentScope || !isAdminOrBroker({ user_type: caller.userType }),
  }
  const svc = createServiceClient()
  const since7d = new Date(Date.now() - 7 * 86_400_000).toISOString()
  // THE ADMIN VIEW IS THE LIST SCOPE, NOT THE TENANT (wave 159, lane 159A4 — "teams see only their own board"; "owners tenant
  // wide, brokers per location"). isAdminOrBroker widened a team lead or an office broker to every agent's pending drafts
  // (bodies and contact names), posts, media and QR codes. The widened view is now the ONE list scope
  // (lib/auth/agent-work-oversight.ts): each section keeps only rows whose agent it holds. Unreadable → refused.
  const oversight = await import("@/lib/auth/agent-work-oversight")
  let adminScope: import("@/lib/auth/agent-work-oversight").AgentWorkListScope | null = null
  if (!params.isAgentScope) {
    const listed = await oversight.resolveAgentWorkListScope(svc, { userId: caller.userId, brokerageId: caller.brokerageId, userType: caller.userType })
    if (!listed.ok) throw new Error(listed.error)
    adminScope = listed.scope.kind === "tenant" ? null : listed.scope
  }

  // 1. AI message drafts from media events
  let draftsQuery = svc
    .from("ai_message_drafts")
    .select(`
      id, channel, draft_subject, draft_body, context_summary,
      trigger_event, created_at, contact_id, agent_user_id,
      contacts!contact_id(first_name, last_name)
    `)
    .eq("brokerage_id", params.brokerageId)
    .eq("status", "pending")
    .in("trigger_event", MEDIA_TRIGGERS)
    .order("created_at", { ascending: false })
    .limit(30)
  if (params.isAgentScope && params.agentUserId) {
    draftsQuery = draftsQuery.eq("agent_user_id", params.agentUserId)
  } else if (adminScope) {
    draftsQuery = oversight.applyAgentWorkListScope(draftsQuery, adminScope, { user: "agent_user_id" })
  }

  // 2. Social posts: AI-generated + unfinalised. social_posts.status CHECK
  // only allows {draft, scheduled, publishing, published, failed, cancelled},
  // so we filter to the two states the agent can still act on.
  let socialQuery = svc
    .from("social_posts")
    .select(`
      id, platform, content, media_urls, listing_id, status,
      scheduled_for, created_at, user_id, ai_generated
    `)
    .eq("brokerage_id", params.brokerageId)
    .eq("ai_generated", true)
    .in("status", ["scheduled", "draft"])
    .order("created_at", { ascending: false })
    .limit(30)
  if (params.isAgentScope && params.agentUserId) {
    socialQuery = socialQuery.eq("user_id", params.agentUserId)
  } else if (adminScope) {
    socialQuery = oversight.applyAgentWorkListScope(socialQuery, adminScope, { user: "user_id" })
  }

  // 3. Listing media awaiting approval — joined to listings for the address
  let mediaQuery = svc
    .from("listing_media")
    .select(`
      id, listing_id, media_type, file_url, thumbnail_url, created_at,
      listings!listing_id(address, agent_id)
    `)
    .eq("brokerage_id", params.brokerageId)
    .eq("approval_required", true)
    .eq("is_approved", false)
    .order("created_at", { ascending: false })
    .limit(30)

  // 4. Recently minted QR codes (listings, opens, events). agent scope handled below
  let qrQuery = svc
    .from("qr_codes")
    .select("id, label, slug, target_url, purpose, listing_id, scan_count, created_at, agent_id")
    .eq("brokerage_id", params.brokerageId)
    .gte("created_at", since7d)
    .order("created_at", { ascending: false })
    .limit(20)

  const [draftsRes, socialRes, mediaRes, qrRes, agentRowRes] = await Promise.all([
    draftsQuery,
    socialQuery,
    mediaQuery,
    qrQuery,
    // resolve agents.id once for QR scoping (qr_codes.agent_id references agents.id, not users.id)
    params.isAgentScope && params.agentUserId
      ? svc.from("agents").select("id").eq("user_id", params.agentUserId).maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  const agentRowId = (agentRowRes as { data: { id: string } | null }).data?.id ?? null

  const drafts = (draftsRes.data ?? []).map((d: any) => ({
    id:              d.id,
    channel:         d.channel,
    draft_subject:   d.draft_subject ?? null,
    draft_body:      d.draft_body ?? "",
    trigger_event:   d.trigger_event ?? null,
    context_summary: d.context_summary ?? null,
    created_at:      d.created_at,
    contact_id:      d.contact_id ?? null,
    contact_name: d.contacts
      ? `${d.contacts.first_name ?? ""} ${d.contacts.last_name ?? ""}`.trim() || null
      : null,
  }))

  const socialPosts = (socialRes.data ?? []).map((p: any) => ({
    id:            p.id,
    platform:      p.platform,
    content:       p.content ?? null,
    media_urls:    (p.media_urls ?? []) as string[],
    listing_id:    p.listing_id ?? null,
    status:        p.status,
    scheduled_for: p.scheduled_for ?? null,
    created_at:    p.created_at,
  }))

  const pendingMedia = (mediaRes.data ?? [])
    .filter((m: any) => {
      // Agent scope: only listing media for listings owned by this agent's
      // agents.id row. listings.agent_id FKs agents(id), so match against agentRowId.
      if (!params.isAgentScope) return !adminScope || oversight.agentWorkInListScope(adminScope, { agentId: m.listings?.agent_id ?? null })
      return agentRowId !== null && m.listings?.agent_id === agentRowId
    })
    .map((m: any) => ({
      id:            m.id,
      listing_id:    m.listing_id,
      listing_label: m.listings?.address ?? null,
      media_type:    m.media_type,
      file_url:      m.file_url,
      thumbnail_url: m.thumbnail_url ?? null,
      created_at:    m.created_at,
    }))

  // The PNG is rendered here by the ONE QR image source (renderQrPng) and encodes
  // the tracked scan URL. The review board used to point an <img> at
  // api.qrserver.com with that URL in the query string — the lead-bearing scan
  // link handed to a third party on every page view (wave 81D).
  const { renderQrPng, normalizeOrigin } = await import("@/lib/marketing/tracked-qr")
  const scanOrigin = normalizeOrigin()
  const recentQrCodes = await Promise.all((qrRes.data ?? [])
    .filter((q: any) => params.isAgentScope ? q.agent_id === agentRowId : (!adminScope || oversight.agentWorkInListScope(adminScope, { agentId: q.agent_id ?? null })))
    .map(async (q: any) => ({
      id:         q.id,
      label:      q.label,
      slug:       q.slug,
      target_url: q.target_url,
      purpose:    q.purpose,
      listing_id: q.listing_id ?? null,
      scan_count: q.scan_count ?? 0,
      created_at: q.created_at,
      image_data_url: await renderQrPng(`${scanOrigin}/api/qr/scan?slug=${q.slug}`, 240).catch(() => null),
    })))

  return { drafts, socialPosts, pendingMedia, recentQrCodes }
}

/**
 * THE ADMIN ARM OF THE TWO WRITE DOORS BELOW (wave 159, lane 159A4): the row's owner (a users.id column) must sit in the
 * caller's list scope with canWrite — the roster no longer reaches every agent's draft or post by id. Read tenant-pinned,
 * errors read, before the ledger claim and the update. Not exported (a "use server" export is a public endpoint).
 */
async function reviewOwnerInScope(
  caller: { userId: string; brokerageId: string; userType?: string | null },
  table: "ai_message_drafts" | "social_posts",
  ownerColumn: "agent_user_id" | "user_id",
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const svc = createServiceClient()
  const { data, error } = await svc.from(table).select(ownerColumn).eq("id", id).eq("brokerage_id", caller.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "That item could not be read right now." }
  if (!data) return { ok: false, error: table === "social_posts" ? "Post not found or already handled" : "Draft not found or already handled" }
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const listed = await resolveAgentWorkListScope(svc, { userId: caller.userId, brokerageId: caller.brokerageId, userType: caller.userType ?? null })
  if (!listed.ok) return { ok: false, error: listed.error }
  const owner = (data as Record<string, string | null>)[ownerColumn] ?? null
  if (!listed.scope.canWrite || !agentWorkInListScope(listed.scope, { userId: owner })) {
    return { ok: false, error: "That item belongs to an agent outside the teams or offices you oversee." }
  }
  return { ok: true }
}

/**
 * Mark an AI message draft as dismissed. The CHECK constraint on
 * ai_message_drafts.status only allows {pending, accepted, edited, dismissed,
 * sent}, so we always use 'dismissed' here — not 'rejected'.
 */
export async function dismissDraft(draftId: string): Promise<{ success: boolean; error?: string }> {
  // WAVE 155 (155R17 — CLAUDE.md §4): this door updated ANY tenant's draft on the service client (no tenant predicate). The
  // tenant and the scope are now the SESSION's, exactly as loadMarketingReview reads them (requireCallerTenant; an agent acts
  // only on drafts addressed to them, the tenant admin roster on the tenant's), and a zero-row update is not a success (§3).
  const caller = await requireCallerTenant(null)
  if (!caller.ok) return { success: false, error: caller.error }
  const agentScope = !isAdminOrBroker({ user_type: caller.userType })
  if (!agentScope) {
    const reach = await reviewOwnerInScope(caller, "ai_message_drafts", "agent_user_id", draftId)
    if (!reach.ok) return { success: false, error: reach.error }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: caller.brokerageId, action: "marketing.message_draft.dismiss", actor: { type: "user", userId: caller.userId }, subject: { type: "ai_message_draft", id: draftId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ success: boolean; error?: string }> => {
  const svc = createServiceClient()
  let q = svc
    .from("ai_message_drafts")
    .update({ status: "dismissed", acted_at: new Date().toISOString() })
    .eq("id", draftId)
    .eq("brokerage_id", caller.brokerageId)
    .eq("status", "pending")
  if (agentScope) q = q.eq("agent_user_id", caller.userId)
  const { data, error } = await q.select("id")
  if (error) return { success: false, error: error.message }
  if (!data || data.length === 0) return { success: false, error: "Draft not found or already handled" }
  return { success: true }
  })
}

/**
 * Cancel an auto-drafted social post the agent decided not to publish.
 * social_posts.status CHECK allows: scheduled/publishing/published/failed/
 * cancelled/draft (or similar — verified against the live schema). We use
 * 'cancelled' which is the canonical "agent chose not to send" state.
 */
export async function cancelSocialPost(postId: string): Promise<{ success: boolean; error?: string }> {
  // WAVE 155 (155R17 — CLAUDE.md §4): same defect and same fix as dismissDraft above — the SESSION's tenant and scope
  // (loadMarketingReview's social query: an agent's own posts, the admin roster the tenant's), and zero rows is not success.
  const caller = await requireCallerTenant(null)
  if (!caller.ok) return { success: false, error: caller.error }
  const agentScope = !isAdminOrBroker({ user_type: caller.userType })
  if (!agentScope) {
    const reach = await reviewOwnerInScope(caller, "social_posts", "user_id", postId)
    if (!reach.ok) return { success: false, error: reach.error }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: caller.brokerageId, action: "marketing.social_post.cancel", actor: { type: "user", userId: caller.userId }, subject: { type: "social_post", id: postId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ success: boolean; error?: string }> => {
  const svc = createServiceClient()
  let q = svc
    .from("social_posts")
    .update({ status: "cancelled" })
    .eq("id", postId)
    .eq("brokerage_id", caller.brokerageId)
    .in("status", ["scheduled", "draft"])
  if (agentScope) q = q.eq("user_id", caller.userId)
  const { data, error } = await q.select("id")
  if (error) return { success: false, error: error.message }
  if (!data || data.length === 0) return { success: false, error: "Post not found or already handled" }
  return { success: true }
  })
}
