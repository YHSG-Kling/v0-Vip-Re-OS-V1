"use server"

import { createClient } from "@/lib/supabase/server"
import { checkBrandCompliance } from "@/lib/kernel/brand-compliance"
import { requireCallerTenant, requireStaffCallerTenant } from "@/lib/auth/require-caller"

/** WAVE 155 (lane 155R12): ONE action-ledger receipt per user-initiated write, through the one helper (lib/kernel/action-ledger.ts
 *  ledgerSessionAction) with NO key — recording only, so a second save runs again and leaves a second receipt. Tenant and actor are
 *  the SESSION's (each caller resolves them). The helper answers `{ success, error }` WITHOUT running only when it refused the
 *  claim; callers here read their own result shape, so only that refusal maps through `refused` — a run's value is returned as is.
 *  A caller with NO tenant (platform staff) has no valid receipt row: never invented (CLAUDE.md §4) — it runs exactly as before. */
async function withReceipt<T, R>(rc: { brokerageId: string | null; userId: string; agentId?: string | null; action: string; subject: { type: string; id?: string | null; ref?: string | null }; riskClass: string; detail?: Record<string, unknown> }, run: () => Promise<T>, refused: (error: string) => R): Promise<T | R> {
  if (!rc.brokerageId) return run()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const out = await ledgerSessionAction({ brokerageId: rc.brokerageId, action: rc.action, actor: { type: "user", userId: rc.userId, agentId: rc.agentId ?? null }, subject: rc.subject, riskClass: rc.riskClass, reasonCode: "HUMAN_REQUESTED", detail: rc.detail ?? null }, () => { ran = true; return run() })
  return ran ? out as T : refused((out as { error?: string }).error ?? "The action was not recorded, so it did not run.")
}
// TOMBSTONE (dead-import tranche): `KernelEvent` / `processKernelEvent` were
// imported here and never called. This file's event rail is the ORCHESTRATOR,
// not the notification engine: the hero-photo fan-out at :113 emits through
// `emitEventFromCron` (lib/orchestrator/internal.ts) with event_type
// "image.generated", which is a dotted orchestrator type and deliberately not a
// KernelEvent member. There is no KernelEvent for listing-media approval either
// — `LISTING_MEDIA_SCHEDULED` (lib/kernel/events.ts:62) is the only media member
// and it belongs to the scheduler, not to this file — so there is no missing
// emission here to build, only a pair of imports naming the wrong rail.

// ─────────────────────────────────────────────────────────────
// LISTING MEDIA
// ─────────────────────────────────────────────────────────────

export async function getListingMedia(listingId: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("listing_media")
    .select("*")
    .eq("listing_id", listingId)
    .order("sort_order", { ascending: true })
  if (error) return { data: null, error: error.message }
  return { data, error: null }
}

export async function uploadListingMedia(params: {
  listingId: string
  brokerageId: string
  // MIRRORS the live listing_media_media_type_check exactly. This union said
  // "floor_plan" — one underscore the column does not have — so a floor plan
  // typed here could never store, and it omitted graphic / reel / story, three
  // types the column accepts and no caller could name. The picker in
  // media-grid.tsx was already corrected to the real vocabulary; this signature
  // was left behind, so the screen and the action disagreed about what a media
  // type is. A value the CHECK rejects fails SILENTLY — supabase-js resolves a
  // refused insert — so the upload would report success and store nothing.
  mediaType: "photo" | "video" | "floorplan" | "virtual_tour" | "graphic" | "reel" | "story" | "document"
  fileUrl: string
  thumbnailUrl?: string
  caption?: string
  altText?: string
  tags?: string[]
  isPrimary?: boolean
  approvalRequired?: boolean
  /**
   * Where this asset will be used:
   *   - 'mls' — submitted to the MLS feed. MLS rules forbid agent/brokerage
   *             branding so this asset must NOT carry attribution. Skips
   *             the marketing fan-out so it doesn't end up auto-drafted
   *             into social posts.
   *   - 'public_marketing' (default) — used on the agent's landing page,
   *             social media, postcards, etc. Brokerage attribution is
   *             REQUIRED by state real-estate advertising law.
   *   - 'both' — agent will hand-curate two cuts (clean MLS + branded
   *             marketing). Treated as public_marketing for the upload row.
   */
  usageIntent?: "mls" | "public_marketing" | "both"
  /**
   * Optional: caller asserts the uploaded file already carries the legal
   * brokerage attribution (logo, license #, EHO) — typical for photographer-
   * produced photos that have the brokerage info embedded in the frame.
   * Ignored when usageIntent='mls'.
   */
  hasEmbeddedAttribution?: boolean
  /**
   * WAVE 150 (lane 150XY — owner ruling 2026-11-06, R9): a listing PHOTO is lawful only from the tenant's IDX / MLS feed or
   * when the uploading user owns it. Every media_type 'photo' goes through lib/listings/owner-photo-upload.ts
   * recordOwnerUploadedListingPhoto, which refuses without this attestation (the statement + its version shown on screen).
   */
  ownershipAttestation?: { accepted: boolean; version: string } | null
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { data: null, error: "Not authenticated" }
  // TENANT FROM THE SESSION (lane 91D2, CLAUDE.md §4): the body brokerageId reached
  // a service-client write further down; it is now asserted, and re-keyed.
  const tenant = await requireStaffCallerTenant(params.brokerageId)
  if (!tenant.ok) return { data: null, error: tenant.error }
  params = { ...params, brokerageId: tenant.brokerageId }

  const usageIntent = params.usageIntent ?? "public_marketing"
  const isMlsBound = usageIntent === "mls"

  // Attribution flags default to false — MLS-bound uploads MUST be false
  // regardless of what the caller asserted (MLS rules override agent intent).
  const attributionAsserted = !isMlsBound && params.hasEmbeddedAttribution === true

  const commonRow = {
    thumbnail_url:      params.thumbnailUrl ?? null,
    alt_text:           params.altText ?? null,
    tags:               params.tags ?? [],
    is_primary:         params.isPrimary ?? false,
    approval_required:  params.approvalRequired ?? true,
    is_approved:        false,
    kernel_compliance_passed: false,
    usage_intent:              usageIntent,
    has_logo_overlay:          attributionAsserted,
    has_brokerage_attribution: attributionAsserted,
    has_eho_mark:              attributionAsserted,
    sort_order:         0,
  }

  let data: { id: string }
  let galleryWarning: string | null = null
  if (params.mediaType === "photo") {
    // THE ONE OWNER-PHOTO WRITER (wave 150, lane 150XY): uploader + listing + ownership attestation on listing_media, and the
    // entry on listings.photos. Session client — RLS applies; the tenant is the session's (re-keyed above).
    const { recordOwnerUploadedListingPhoto } = await import("@/lib/listings/owner-photo-upload")
    const rec = await recordOwnerUploadedListingPhoto(supabase, {
      brokerageId: params.brokerageId, listingId: params.listingId, userId: user.id, fileUrl: params.fileUrl,
      caption: params.caption ?? null, attestation: params.ownershipAttestation ?? null, row: commonRow,
    })
    if (!rec.ok) return { data: null, error: rec.error }
    data = { id: rec.mediaId }
    galleryWarning = rec.galleryWarning
  } else {
    const ins = await supabase
      .from("listing_media")
      .insert({
        listing_id:         params.listingId,
        brokerage_id:       params.brokerageId,
        media_type:         params.mediaType,
        file_url:           params.fileUrl,
        caption:            params.caption ?? null,
        ...commonRow,
        uploaded_by:        user.id,
      })
      .select("id")
      .single()
    if (ins.error) return { data: null, error: ins.error.message }
    data = ins.data as { id: string }
  }

  // Run brand compliance check immediately after upload
  const compliance = await checkBrandCompliance({
    contentType: "listing_media",
    contentId:   data.id,
    brokerageId: params.brokerageId,
  })

  // Hero-photo fan-out — ONLY when the asset is public-marketing-bound.
  // MLS-bound uploads stay attached to the listing only; they would
  // violate MLS rules if they auto-drafted into branded social posts.
  let fanoutWarning: string | null = null
  if (params.mediaType === "photo" && params.isPrimary && !isMlsBound) {
    try {
      const { emitEventFromCron } = await import("@/lib/orchestrator/internal")
      // Result READ (wave 91) — a refused record is no longer reported as a fan-out.
      const emitted = await emitEventFromCron({
        brokerage_id: params.brokerageId,
        user_id:      user.id,
        event_type:   "image.generated",
        source:       "system",
        dedupe_key:   `image.generated:listing_media:${data.id}`,
        payload: {
          image_id:        data.id,
          image_type:      "listing_marketing",
          image_url:       params.fileUrl,
          thumbnail_url:   params.thumbnailUrl ?? null,
          caption:         params.caption ?? null,
          listing_id:      params.listingId,
          agent_user_id:   user.id,
          // Already in listing_media — handler skips the listing-attach branch.
          skip_listing_attach: true,
        },
      })
      if (!emitted.success) {
        console.error(`[uploadListingMedia] image.generated fan-out NOT recorded for listing_media ${data.id}: ${emitted.error}`)
        fanoutWarning = `The hero photo was saved, but it was not sent on to marketing: ${emitted.error ?? "the event was refused"}`
      }
    } catch (eventErr) {
      console.error("[uploadListingMedia] image.generated fan-out failed:", eventErr)
      fanoutWarning = `The hero photo was saved, but it was not sent on to marketing: ${eventErr instanceof Error ? eventErr.message : "the event failed"}`
    }
    // Lane 92A: surfaced, not only logged — the refusal ledger (self_heal_events → repair
    // digest / Exception Center; service client, the session client cannot reach it) and
    // the upload toast that already reports this upload's compliance problems.
    if (fanoutWarning) {
      const { recordBestEffortLoss } = await import("@/lib/kernel/write-sentinel")
      const { createServiceClient } = await import("@/lib/supabase/service")
      await recordBestEffortLoss(createServiceClient(), { table: "lifecycle_events", flow: "image_generated_fanout", brokerageId: params.brokerageId,
        reason: "the image itself is saved; the image.generated fan-out (attach to the listing / campaign, social draft) did not run for it" }, fanoutWarning)
    }
  }

  return { data: { ...data, compliance, fanoutWarning, galleryWarning }, error: null }
}

export async function approveListingMedia(mediaId: string) {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated" }
  // WAVE 155 (lane 155R12): no tenant gate stood here (a public endpoint); the sibling upload's exact gate, session tenant only.
  const tenant = await requireCallerTenant()
  if (!tenant.ok) return { success: false, error: tenant.error }

  return withReceipt({ brokerageId: tenant.brokerageId, userId: tenant.userId, action: "listing.media.approve", subject: { type: "listing_media", id: mediaId }, riskClass: "LOW_RISK_WRITE" }, async () => {
  const { error } = await supabase
    .from("listing_media")
    .update({
      is_approved:  true,
      approved_by:  user.id,
      approved_at:  new Date().toISOString(),
      rejection_notes: null,
    })
    .eq("id", mediaId)

  return error ? { success: false, error: error.message } : { success: true }
  }, (error) => ({ success: false as const, error }))
}

export async function rejectListingMedia(mediaId: string, notes: string) {
  const supabase = await createClient()
  // WAVE 155 (lane 155R12): no tenant gate stood here (a public endpoint); the sibling upload's exact gate, session tenant only.
  const tenant = await requireCallerTenant()
  if (!tenant.ok) return { success: false, error: tenant.error }
  return withReceipt({ brokerageId: tenant.brokerageId, userId: tenant.userId, action: "listing.media.reject", subject: { type: "listing_media", id: mediaId }, riskClass: "LOW_RISK_WRITE" }, async () => {
  const { error } = await supabase
    .from("listing_media")
    .update({ is_approved: false, rejection_notes: notes })
    .eq("id", mediaId)
  return error ? { success: false, error: error.message } : { success: true }
  }, (error) => ({ success: false as const, error }))
}

export async function deleteListingMedia(mediaId: string) {
  const supabase = await createClient()
  // WAVE 155 (lane 155R12): no tenant gate stood here (a public endpoint); the sibling upload's exact gate, session tenant only.
  const tenant = await requireCallerTenant()
  if (!tenant.ok) return { success: false, error: tenant.error }
  return withReceipt({ brokerageId: tenant.brokerageId, userId: tenant.userId, action: "listing.media.delete", subject: { type: "listing_media", id: mediaId }, riskClass: "LOW_RISK_WRITE" }, async () => {
  const { error } = await supabase
    .from("listing_media")
    .delete()
    .eq("id", mediaId)
  return error ? { success: false, error: error.message } : { success: true }
  }, (error) => ({ success: false as const, error }))
}

export async function setPrimaryMedia(mediaId: string, listingId: string) {
  const supabase = await createClient()
  // WAVE 155 (lane 155R12): no tenant gate stood here (a public endpoint); the sibling upload's exact gate, session tenant only.
  const tenant = await requireCallerTenant()
  if (!tenant.ok) return { success: false, error: tenant.error }
  return withReceipt({ brokerageId: tenant.brokerageId, userId: tenant.userId, action: "listing.media.set_primary", subject: { type: "listing", id: listingId }, riskClass: "LOW_RISK_WRITE", detail: { media_id: mediaId } }, async () => {
  // The photo must be ON this listing before anything is cleared: a wrong id used to clear the listing's primary, match
  // nothing on the set below, and report success (CLAUDE.md §3 — a write that matches nothing resolves like one that worked).
  const { data: target, error: findErr } = await supabase
    .from("listing_media")
    .select("id")
    .eq("id", mediaId)
    .eq("listing_id", listingId)
    .maybeSingle()
  if (findErr) return { success: false, error: findErr.message }
  if (!target) return { success: false, error: "That photo is not on this listing." }
  // Clear existing primary — its refusal is READ: a clear that did not land, followed by the set, leaves two primaries.
  const { error: clearErr } = await supabase
    .from("listing_media")
    .update({ is_primary: false })
    .eq("listing_id", listingId)
  if (clearErr) return { success: false, error: clearErr.message }
  // Set new primary — pinned to the listing and COUNTED.
  const { data: set, error } = await supabase
    .from("listing_media")
    .update({ is_primary: true })
    .eq("id", mediaId)
    .eq("listing_id", listingId)
    .select("id")
  if (error) return { success: false, error: error.message }
  if ((set ?? []).length === 0) return { success: false, error: "The primary photo was not saved. Try again." }
  return { success: true }
  }, (error) => ({ success: false as const, error }))
}

export async function runComplianceCheck(mediaId: string, brokerageId: string): Promise<{ passed: boolean; violations: string[] }> {
  // TENANT FROM THE SESSION (wave 155, lane 155R5 — CLAUDE.md §4): the argument brokerageId reached a service-client
  // check-and-stamp for ANY tenant from a public endpoint. Asserted and re-keyed, exactly as uploadListingMedia above does.
  const tenant = await requireStaffCallerTenant(brokerageId)
  if (!tenant.ok) return { passed: false, violations: [tenant.error] }
  const result = await checkBrandCompliance({
    contentType: "listing_media",
    contentId:   mediaId,
    brokerageId: tenant.brokerageId,
  })
  return result
}

// ─────────────────────────────────────────────────────────────
// AI VIDEO PROJECTS
// ─────────────────────────────────────────────────────────────

export async function getVideoProjects(listingId: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("ai_video_projects")
    .select("*")
    .eq("listing_id", listingId)
    .order("created_at", { ascending: false })
  return error ? { data: null, error: error.message } : { data, error: null }
}

export async function getVideoTemplates() {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("video_templates")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
  return error ? { data: null, error: error.message } : { data, error: null }
}

// ── DELETED: createVideoProject (wave 56, orphan doctrine §1.1 — duplicate) ──
//
// SURVIVOR: app/actions/video/create-video-project.ts:305 createVideoProject —
// the CANONICAL creator (session-gated tenant, the fair-housing render hold
// BEFORE the row exists, the scriptPending shell lane, campaign attribution).
// What THIS copy had that the survivor lacked was merged there first:
// templateId → provider_template_id, audienceType → audience_type
// ('customer_facing' for listing videos), and brandComplianceCheck →
// lib/kernel/brand-compliance.ts checkBrandCompliance after insert. This copy
// did a raw ai_video_projects insert with NO compliance/render hold at all.
// Its one caller, app/dashboard/listings/[id]/media/components/video-panel.tsx,
// now calls the survivor with agentUserId = the session user (the survivor
// resolves users→agents itself).

export async function deleteVideoProject(projectId: string) {
  const supabase = await createClient()
  // WAVE 155 (lane 155R12): no tenant gate stood here (a public endpoint); the sibling upload's exact gate, session tenant only.
  const tenant = await requireCallerTenant()
  if (!tenant.ok) return { success: false, error: tenant.error }
  return withReceipt({ brokerageId: tenant.brokerageId, userId: tenant.userId, action: "listing.video_project.delete", subject: { type: "ai_video_project", id: projectId }, riskClass: "LOW_RISK_WRITE" }, async () => {
  const { error } = await supabase
    .from("ai_video_projects")
    .delete()
    .eq("id", projectId)
  return error ? { success: false, error: error.message } : { success: true }
  }, (error) => ({ success: false as const, error }))
}

// ─────────────────────────────────────────────────────────────
// SOCIAL POSTS
// ─────────────────────────────────────────────────────────────

export async function getSocialPosts(listingId: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("social_posts")
    .select("*")
    .eq("listing_id", listingId)
    .order("created_at", { ascending: false })
  return error ? { data: null, error: error.message } : { data, error: null }
}

export async function getSocialAccounts(brokerageId: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("social_media_accounts")
    .select("id, platform, account_name, is_active, scope")
    .eq("brokerage_id", brokerageId)
    .eq("is_active", true)
    .order("platform")
  return error ? { data: null, error: error.message } : { data, error: null }
}

// ── DELETED: createSocialPost (wave 56, lane OC, Task C duplicates sweep) ──
//
// SURVIVOR: app/actions/social-publishing.ts:265 createSocialPost.
//
// This was a SECOND parallel writer to social_posts with no fair-housing /
// real-estate compliance gate at all — it ran checkBrandCompliance (brand
// VOICE compliance) AFTER the insert, best-effort, never blocking the post;
// the survivor runs runComplianceGate (real-estate/fair-housing rules)
// BEFORE the insert and HOLDS the post (approval_status='pending',
// brand_compliance_passed=false) on a violation. Session-derived brokerage
// too: this version took brokerageId directly from the request body (the
// IDOR shape CLAUDE.md §4 names) rather than from resolveCaller().
//
// MERGED ONTO THE SURVIVOR FIRST (this version had it, the survivor didn't):
// agent_id resolution (via resolveAgentIdInBrokerage, same helper this file
// used) and a socialAccountId param writing social_account_id — both now on
// app/actions/social-publishing.ts:265.
//
// ONE real caller — app/dashboard/listings/[id]/media/components/social-panel.tsx
// — repointed to the survivor (param shape: listingId→linkedListingId,
// platform→platforms:[platform], postType→contentType; scheduledFor
// defaults to now since the survivor requires it).
//
// approveSocialPost/deleteSocialPost below are UNTOUCHED — social-publishing.ts
// has its own approve/delete pair for ITS callers; the listing-media panel
// still uses these ones and they were not part of this duplicate (only the
// create verb was examined for wave 56 Task C).

export async function approveSocialPost(postId: string) {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated" }
  // WAVE 155 (lane 155R12): no tenant gate stood here (a public endpoint); the sibling upload's exact gate, session tenant only.
  const tenant = await requireCallerTenant()
  if (!tenant.ok) return { success: false, error: tenant.error }

  return withReceipt({ brokerageId: tenant.brokerageId, userId: tenant.userId, action: "listing.social_post.approve", subject: { type: "social_post", id: postId }, riskClass: "LOW_RISK_WRITE" }, async () => {
  const { error } = await supabase
    .from("social_posts")
    .update({
      approval_status: "approved",
      approved_by:     user.id,
      approved_at:     new Date().toISOString(),
    })
    .eq("id", postId)

  return error ? { success: false, error: error.message } : { success: true }
  }, (error) => ({ success: false as const, error }))
}

export async function deleteSocialPost(postId: string) {
  const supabase = await createClient()
  // WAVE 155 (lane 155R12): no tenant gate stood here (a public endpoint); the sibling upload's exact gate, session tenant only.
  const tenant = await requireCallerTenant()
  if (!tenant.ok) return { success: false, error: tenant.error }
  return withReceipt({ brokerageId: tenant.brokerageId, userId: tenant.userId, action: "listing.social_post.delete", subject: { type: "social_post", id: postId }, riskClass: "LOW_RISK_WRITE" }, async () => {
  const { error } = await supabase
    .from("social_posts")
    .delete()
    .eq("id", postId)
  return error ? { success: false, error: error.message } : { success: true }
  }, (error) => ({ success: false as const, error }))
}
