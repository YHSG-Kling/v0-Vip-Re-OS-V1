"use server"

// lib/ads/facebook-audience-sync.ts
// Layer 9.5 — Facebook Custom Audience and Sync Server Actions
// Kernel gates: canAccessFeature, createAudienceSegment, syncAudience, loadAudienceDefinitions
// All audience writes and syncs flow through lib/kernel/ads.ts commands — no direct DB writes here.
//
// Next 16: file is "use server" so client components can import it
// directly. Type exports live in ./facebook-audience-sync-types.

import { incrementFeatureUsage } from "@/lib/kernel/0.1-feature-access"
import { mayUseFeature } from "@/lib/billing/billing-access"
import { createClient } from "@/lib/supabase/server"
import { getStaffAgentContext } from "@/lib/auth/require-caller"
import {
  loadAudienceDefinitions,
  syncAudience as kernelSyncAudience,
  previewAudienceResolution as kernelPreviewAudienceResolution,
  createAudienceSegment,
  type AdsActorContext,
  type AudienceResolutionPreview,
} from "@/lib/kernel/ads"
import type {
  CreateAudienceParams,
  SyncAudienceParams,
} from "@/lib/ads/facebook-audience-sync-types"

// ─── SESSION GATE ─────────────────────────────────────────────────────────────
// Every export in this file is a "use server" action, i.e. a public HTTP endpoint.
// Each one used to take `userId`, `brokerageId` and `agentId` **from the caller**
// and hand them to lib/kernel/ads.ts, which runs on the SERVICE client (RLS
// bypassed) and scopes purely on `ctx.brokerageId`. A caller-supplied brokerage id
// was therefore enough to read, create, sync or delete any tenant's ad audiences —
// including a sync, which uploads that tenant's consented contacts (email + phone)
// to Meta/Google under the caller's chosen audience.
//
// The tenant is now resolved from the session. The `userId` parameter and the
// `brokerageId` / `agentId` fields on the params objects are RETAINED but IGNORED
// so existing call sites keep type-checking (house pattern in this repo).
//
// NOT exported — a "use server" module may only export async functions, and this
// is an internal gate, not an endpoint.
async function resolveAdsActor(): Promise<
  { ok: true; ctx: AdsActorContext } | { ok: false; error: string }
> {
  const session = await getStaffAgentContext()
  if (!session.isAuthenticated) {
    return { ok: false, error: "Not authenticated" }
  }
  if (!session.brokerageId) {
    return { ok: false, error: "No brokerage on this account" }
  }
  // agentId is deliberately OMITTED when the session has none (brokers/admins have
  // no `agents` row). It is never back-filled from users.id — agents.id and users.id
  // are disjoint id spaces — and never coerced to "" (an empty uuid literal raises
  // 22P02). None of the kernel ads commands reached from this file read ctx.agentId.
  const ctx = {
    brokerageId: session.brokerageId,
    userId: session.userId,
    ...(session.agentId ? { agentId: session.agentId } : {}),
  } as AdsActorContext
  return { ok: true, ctx }
}

// ─── createFacebookAudience / syncFacebookAudience — DELETED ─────────────────
//
// TOMBSTONE (orphan doctrine §1.1, CLAUDE.md §4, 2026-09-01).
// SURVIVORS: `createAudience` at lib/ads/facebook-audience-sync.ts:153 and
// `syncAudience` at lib/ads/facebook-audience-sync.ts:197 — the two names this
// file's own header already called "the canonical function names the UI layer
// imports" (app/dashboard/campaigns/ads/ads-dashboard-client.tsx:79-80, called
// at :698 and :744). The FULL BODIES were MOVED onto those survivors, unchanged
// — session gate, feature gate, kernel delegation, usage increment and all.
// Nothing was lost and nothing was re-derived.
//
// WHY THEY HAD TO GO RATHER THAN STAY AS PRIVATE HELPERS: line 1 of this file is
// `"use server"`, so EVERY export here is a public HTTP endpoint (§4) — there is
// no such thing as a private helper in one. These two were a second, separately
// addressable door onto the exact same privileged operation as the canonical
// pair, and `syncFacebookAudience` in particular uploads a tenant's consented
// contact PII (email + phone) to Meta. The file's own note at :~124 below,
// written when `loadFacebookAudiences` was deleted, already made the ruling
// explicit: removing the extra export "closes a public endpoint". Two exports
// for one operation is also the §6 defect — one vocabulary per function.
//
// No external caller existed: a whole-tree grep for both names returned only the
// definitions here and the two aliases that called them.

// ─── previewAudienceReach ─────────────────────────────────────────────────────
//
// WHAT THE OPERATOR COULD NOT SEE, AND WHY THAT MATTERED. Until this existed,
// nothing on any surface compared the DELIVERED audience against the PROMISED
// one. An audience named "Investors" that resolved to every consented contact in
// the brokerage looked identical to one that resolved to the three investors —
// the card showed a name, a status and, after the fact, "N records synced". N was
// the whole book and there was no denominator beside it to say so.
//
// This resolves the audience through the SAME kernel path the sync uses, returns
// the count, the DENOMINATOR and the rule label — and uploads NOTHING. It is a
// read, so it is gated on the same session and the same feature as the sync it
// previews, and it is deliberately NOT gated more loosely: it discloses how many
// of a tenant's contacts match a rule.
export async function previewAudienceReach(
  _userId: string,
  params: SyncAudienceParams,
): Promise<{
  success: boolean
  error?: string
  resolution?: AudienceResolutionPreview
}> {
  const actor = await resolveAdsActor()
  if (!actor.ok) return { success: false, error: actor.error }

  const accessCheck = await mayUseFeature(actor.ctx.userId, "ads_audiences")
  if (!accessCheck.allowed) {
    return { success: false, error: accessCheck.reason || "Feature access denied" }
  }

  const result = await kernelPreviewAudienceResolution({
    ctx: actor.ctx,
    audienceId: params.audienceId,
  })
  if (!result.success) return { success: false, error: result.error }
  return { success: true, resolution: result.audience as AudienceResolutionPreview }
}

// ─── loadFacebookAudiences — DELETED (orphan burn-down lane C) ────────────────
//
// FUNCTIONALITY ALREADY ELSEWHERE. The Ads workspace page loads audiences — with
// their sync runs embedded — through lib/kernel/ads.ts:261 (loadAdsWorkspace),
// called at app/dashboard/campaigns/ads/page.tsx:146 and handed to the dashboard
// as its `audiences` prop. This wrapper called the sibling kernel command
// (lib/kernel/ads.ts:679 loadAudienceDefinitions) to fetch the same rows a second
// time.
//
// NOTHING TO MERGE. Its one distinct axis was the optional `campaignId` filter,
// and every workspace audience row carries `ad_campaign_id`, so narrowing to one
// campaign is a filter over data the surface already holds — not another
// round-trip. Removing it also closes a public endpoint: this file is
// "use server", so every export here is a reachable HTTP door.

// ─── CANONICAL NAMED EXPORTS (used by ads-dashboard-client.tsx) ──────────────
// These are the canonical function names the UI layer imports. They delegate
// directly to the underlying implementations above.

/**
 * createAudience — THE audience-creation endpoint (§1.1 survivor; the duplicate
 * export `createFacebookAudience` was deleted 2026-09-01, see the tombstone at
 * the top of this file). Body moved here verbatim; it was never an "alias".
 * Input: userId string (IGNORED — tenant and actor come from the session), params CreateAudienceParams
 * Output: { success, audienceId?, error? }
 * Table written: facebook_custom_audiences
 */
export async function createAudience(
  _userId: string,
  params: CreateAudienceParams
): Promise<{ success: boolean; audienceId?: string; error?: string }> {
  // ── 0. Session gate — tenant comes from the session, never the caller ───────
  const actor = await resolveAdsActor()
  if (!actor.ok) return { success: false, error: actor.error }
  const ctx = actor.ctx
  const userId = ctx.userId

  // ── 1. Feature gate ─────────────────────────────────────────────────────────
  const accessCheck = await mayUseFeature(userId, "ads_audiences")
  if (!accessCheck.allowed) {
    return { success: false, error: accessCheck.reason || "Feature access denied" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "marketing.ad_audience.create", actor: { type: "user", userId: userId }, subject: { type: "facebook_custom_audience", id: null }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { audience_type: params.audienceType } }, async () => {

  // ── 2. Delegate to kernel createAudienceSegment ──────────────────────────────
  const result = await createAudienceSegment({
    ctx,
    audienceName: params.audienceName,
    audienceType: params.audienceType,
    sourceRule: params.sourceRule,
    consentBasis: params.consentBasis,
    adCampaignId: params.adCampaignId,
    lookalikeSeedAudienceId: params.lookalikeSeedAudienceId ?? null,
  })

  if (!result.success) {
    return { success: false, error: result.error }
  }

  // ── 3. Increment usage ──────────────────────────────────────────────────────
  await incrementFeatureUsage(userId, "ads_audiences")

  return { success: true, audienceId: result.audienceId }
  })
}

// ─── syncAudience (the "use server" manual-sync endpoint) — DELETED ───────────
//
// TOMBSTONE (wave 150, lane 150QTV — owner ruling R4, 2026-11-06: "persona custom audiences sync AUTOMATICALLY after approval /
// eligibility — no extra final 'Sync' button"). Its only caller was the ads dashboard's "Sync Now" button, removed with it
// (tombstone in app/dashboard/campaigns/ads/ads-dashboard-client.tsx). FUNCTIONALITY LIVES ELSEWHERE (§1.3):
//   · on approval — approveAudience below calls the kernel command (lib/kernel/ads.ts syncAudience) on the same session actor;
//   · on eligibility changes and revocations — app/api/cron/sync-facebook-audiences, the existing unattended door onto the same
//     kernel command, selecting audiences by evidence (lib/ads/persona-audience.ts audiencesNeedingResync).
// Removing the export also closes a public endpoint (every export of a "use server" file is one, CLAUDE.md §4).

/**
 * approveAudience — sets facebook_custom_audiences.status = 'approved' (the state the audience sync reads; the
 * upload itself writes 'synced' — live on the platform — only when the provider accepted it).
 * Business rule: only audiences in 'pending_review' or 'draft' state can be approved, and only by a permitted
 * approver (contract C5, lib/kernel/approval-authority.ts).
 * Input: userId string, audienceId string, brokerageId string
 * Output: { success, error? }
 * Table written: facebook_custom_audiences
 */
export async function approveAudience(
  _userId: string,
  audienceId: string,
  _brokerageId: string
): Promise<{ success: boolean; error?: string; synced?: boolean; syncError?: string }> {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  // Session gate — approval flips an audience live on Meta. Tenant and actor come
  // from the session; the caller-supplied ids are ignored.
  const actor = await resolveAdsActor()
  if (!actor.ok) return { success: false, error: actor.error }
  const userId = actor.ctx.userId
  const brokerageId = actor.ctx.brokerageId

  // Feature gate
  const accessCheck = await mayUseFeature(userId, "ads_audiences")
  if (!accessCheck.allowed) {
    return { success: false, error: accessCheck.reason || "Feature access denied" }
  }

  const supabase = await createClient()

  // Verify audience exists for this brokerage
  const { data: audience, error: fetchError } = await supabase
    .from("facebook_custom_audiences")
    .select("id, status")
    .eq("id", audienceId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  if (fetchError || !audience) {
    return { success: false, error: "Audience not found" }
  }

  // CHECK vocabulary (pass 6): 'synced' is the live-on-Meta state ('active'
  // was silently rejected — this update never landed). Already approved or
  // already live = nothing to approve (no write).
  if (audience.status === "synced" || audience.status === "approved") {
    return { success: true }
  }

  // CONTRACT C5 (wave 146, lane 146E — owner ruling 9): WHO may approve an audience is the real authority hierarchy
  // (lib/kernel/approval-authority.ts) — its owner, their team lead / the brokerage as oversight, the brokerage only
  // where the tenant's policy or a recorded legal requirement requires it. Before this, any seat could approve any.
  const { requirePublishApprover } = await import("@/lib/kernel/approval-authority")
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const authority = await requirePublishApprover({ brokerageId, assetKind: "ad_audience", assetTable: "facebook_custom_audiences", assetId: audienceId, approverUserId: userId, client: svc })
  if (!authority.ok) return { success: false, error: authority.reason }

  // NO FALSE "SYNCED" (wave 146, lane 146E): approval used to stamp 'synced' — the live-on-Meta state — although nothing
  // was uploaded, and the six-hourly sync (app/api/cron/sync-facebook-audiences selects status 'approved') then never
  // picked the audience up. Approval now records 'approved' — the state the sync reads — and the upload itself writes
  // 'synced' only when the provider accepted it (lib/kernel/ads.ts syncAudience). Counted (§3).
  const { data: flipped, error: updateError } = await supabase
    .from("facebook_custom_audiences")
    .update({ status: "approved", updated_at: new Date().toISOString() })
    .eq("id", audienceId)
    .eq("brokerage_id", brokerageId)
    .select("id")

  if (updateError) {
    return { success: false, error: updateError.message }
  }
  if (!flipped?.length) return { success: false, error: "Audience not approved — no row matched" }

  // An AI-requested re-engagement audience (contract C2) carries its request on approval_items — record the decision
  // there too, so the request is never left pending after a person decided it.
  const { recordReengagementDecision } = await import("@/lib/ads/audience-reengagement")
  const settled = await recordReengagementDecision(svc, { brokerageId, audienceId, outcome: "approved", reviewerUserId: userId })
  if (!settled.ok) console.error("[facebook-audience-sync] approveAudience: the re-engagement request was not settled —", settled.error)

  // ── OWNER RULING R4 (2026-11-06; wave 150, lane 150QTV): "persona custom audiences sync AUTOMATICALLY after approval /
  //    eligibility — no extra final 'Sync' button; revocations sync the same way; the provider's acknowledgment and the campaign
  //    result are read back." The approval IS the go-ahead: the upload runs now, through the SAME kernel command (every gate —
  //    consent basis, fair-housing token gate, persona basis, re-engagement approval, consent + suppression floor — runs inside
  //    it) on the SAME session actor. The provider's acknowledgment rides the sync run (audience_sync_runs.provider_response.
  //    provider_ack). Later eligibility changes and revocations re-sync through the existing unattended door
  //    (app/api/cron/sync-facebook-audiences, evidence-selected by lib/ads/persona-audience.ts audiencesNeedingResync). A refused
  //    upload leaves the audience 'failed' with the reason on the run — the approval itself stands.
  const synced = await kernelSyncAudience({ ctx: actor.ctx, audienceId })
  if (!synced.success) return { success: true, synced: false, syncError: synced.error ?? "the upload was refused" }
  const run = synced.syncRun as { run_status?: string; error_message?: string | null } | undefined
  return { success: true, synced: run?.run_status === "completed", ...(run?.run_status === "completed" ? {} : { syncError: run?.error_message ?? "the provider did not accept the upload" }) }
}

/**
 * deleteAudience — marks facebook_custom_audiences.status = 'deleted' (soft delete).
 * Business rule: cannot delete audiences that are actively attached to live campaigns.
 * Input: userId string, audienceId string, brokerageId string
 * Output: { success, error? }
 * Table written: facebook_custom_audiences
 */
export async function deleteAudience(
  _userId: string,
  audienceId: string,
  _brokerageId: string
): Promise<{ success: boolean; error?: string }> {
  // Session gate — soft-deletes an audience. Tenant and actor come from the
  // session; the caller-supplied ids are ignored.
  const actor = await resolveAdsActor()
  if (!actor.ok) return { success: false, error: actor.error }
  const userId = actor.ctx.userId
  const brokerageId = actor.ctx.brokerageId

  // Feature gate
  const accessCheck = await mayUseFeature(userId, "ads_audiences")
  if (!accessCheck.allowed) {
    return { success: false, error: accessCheck.reason || "Feature access denied" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: brokerageId, action: "marketing.ad_audience.delete", actor: { type: "user", userId: userId }, subject: { type: "facebook_custom_audience", id: audienceId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {

  const supabase = await createClient()

  // Verify audience exists for this brokerage
  const { data: audience, error: fetchError } = await supabase
    .from("facebook_custom_audiences")
    .select("id, status, ad_campaign_id")
    .eq("id", audienceId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  if (fetchError || !audience) {
    return { success: false, error: "Audience not found" }
  }

  // Guard: do not delete if audience is actively synced to a live campaign
  if (audience.status === "synced" && audience.ad_campaign_id) {
    // Check if the linked campaign is live
    const { data: campaign } = await supabase
      .from("ad_campaigns")
      .select("status")
      .eq("id", audience.ad_campaign_id)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()

    if (campaign && (campaign.status === "live" || campaign.status === "launching")) {
      return {
        success: false,
        error: "Cannot delete an audience attached to an active campaign. Pause the campaign first.",
      }
    }
  }

  // Soft delete — set status to 'deleted'
  const { error: updateError } = await supabase
    .from("facebook_custom_audiences")
    .update({ status: "deleted", updated_at: new Date().toISOString() })
    .eq("id", audienceId)
    .eq("brokerage_id", brokerageId)

  if (updateError) {
    return { success: false, error: updateError.message }
  }

  return { success: true }
  })
}

// ─── getAudienceSyncHistory ───────────────────────────────────────────────────
// Returns the sync run history for a specific audience. The sync runs are
// embedded in loadAudienceDefinitions results via the joined audience_sync_runs.

export async function getAudienceSyncHistory(
  _userId: string,
  params: { brokerageId: string; agentId: string; audienceId: string }
): Promise<{ success: boolean; runs?: any[]; error?: string }> {
  // ── 0. Session gate — was an unauthenticated cross-tenant read ──────────────
  const actor = await resolveAdsActor()
  if (!actor.ok) return { success: false, error: actor.error }
  const ctx = actor.ctx
  const userId = ctx.userId

  // ── 1. Feature gate ─────────────────────────────────────────────────────────
  const accessCheck = await mayUseFeature(userId, "ads_audiences")
  if (!accessCheck.allowed) {
    return { success: false, error: accessCheck.reason || "Feature access denied" }
  }

  // ── 2. Load all audiences (includes embedded sync_runs) ──────────────────────
  // The list is brokerage-scoped by the kernel, so the `.find` below IS the
  // ownership check: an audience id from another tenant simply is not in the list
  // and the function returns "Audience not found". Kept deliberately — a direct
  // audience_sync_runs read keyed on audienceId alone would need its own gate.
  const result = await loadAudienceDefinitions({ ctx })

  if (!result.success) {
    return { success: false, error: result.error }
  }

  const audiences = (result.audience as any[]) || []
  const target = audiences.find((a: any) => a.id === params.audienceId)

  if (!target) {
    return { success: false, error: "Audience not found" }
  }

  return { success: true, runs: target.audience_sync_runs || [] }
}
