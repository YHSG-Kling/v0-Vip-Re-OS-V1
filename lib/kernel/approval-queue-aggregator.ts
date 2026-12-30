/**
 * Approval Queue Aggregator — single source for the agent's daily review queue.
 *
 * Three approval data sources existed in parallel before this:
 *   1. approval_items table (STALE PARENTHETICAL CORRECTED, w26: it said "empty —
 *      nothing inserts into it", and that has not been true since the content guardian
 *      started filing flagged content there — lib/content-guardian/index.ts:135 inserts
 *      the row and :148 writes its violations into review_notes. Believing the old note
 *      is part of why this queue selected everything on that row EXCEPT the findings.)
 *   2. activities with activity_type='content.approval' (compliance dashboard)
 *   3. per-content tables (newsletter_campaigns.approval_status, etc.)
 *
 * This module unifies #1 + #3 (the #2 path stays on the compliance dashboard
 * for compliance-officer-specific workflows). The agent's /approvals page
 * sees one feed across newsletters, emails, ad creatives, video snippets,
 * and blog drafts.
 *
 * Each row carries a PREFIXED id encoding the source table so the approve/
 * reject endpoints can route the action back to the right column without
 * a schema migration.
 *
 * Prefix legend:
 *   nl:   newsletter_campaigns (approval_status pending / pending_review)
 *   em:   email_campaigns      (approval_status pending)
 *   acv:  ad_creative_variations (approval_status draft — pre-launch review)
 *   vsn:  video_snippets       (approval_status pending_review — 'pending' is
 *         not a value the column admits; the readers had drifted off the
 *         writers and the filter matched nothing, ever)
 *   bp:   blog_posts           (publish_status draft)
 *   pc:   podcast_episodes     (approval_status pending_review — generated
 *         episodes awaiting release before the distributor ships them)
 *   vp:   ai_video_projects    (approval_status pending_review — commissioned
 *         video renders awaiting release before publish/distribution)
 *   of:   offers               (DEAL DECISIONS — NOT marketing content. Only
 *         INBOUND offers received on OUR seller listings (listing_id set,
 *         status pending/submitted, not a counter row) enter the queue; the
 *         full response set is accept / reject / COUNTER. Approve REUSES the
 *         canonical acceptOffer kernel command from /offers, reject reuses
 *         rejectOffer (optional reason), counter reuses issueCounterOffer via
 *         cascadeCounterOffer. Outbound offers — our buyer offering on an
 *         OUTSIDE property (listing_id NULL, property_address set) or our own
 *         counters awaiting the buyer — are the OTHER side's decision and are
 *         never approvable here.)
 *   pa:   property_alerts      (SPOKEN/WRITTEN CRITERIA proposals —
 *         is_active=false, source 'voice_conversation' (calls) or
 *         'text_conversation' (inbound email/SMS), paused_reason
 *         '[VOICE_PROPOSAL]…' / '[TEXT_PROPOSAL]…' carrying the buyer's
 *         literal quotes; approve activates + runs the first search, reject
 *         deletes the proposal. Pinned to is_active=false + these two
 *         sources ONLY — never a live or agent-created alert.)
 *   ai:   approval_items       (legacy table; no prefix when present)
 */

import "server-only"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import {
  BLOG_PENDING_PUBLISH_STATUSES,
  BLOG_REJECTED_PUBLISH_STATUS,
  NEWSLETTER_PENDING_APPROVAL_STATUSES,
  AD_CREATIVE_PENDING_APPROVAL_STATUSES,
  EMAIL_CAMPAIGN_PENDING_APPROVAL_STATUS,
  PODCAST_PENDING_STATUS,
  PODCAST_PENDING_APPROVAL_STATUS,
  VIDEO_SNIPPET_PENDING_APPROVAL_STATUS,
  PIECE_PENDING,
  admitPending,
  type PendingPieceKind,
} from "./approval-pending"
import { newsletterReadableBody, newsletterReadingText, newsletterUnreadHold } from "./newsletter/section-types"

export type ApprovalSource = "newsletter" | "email" | "ad_creative" | "video_snippet" | "blog" | "podcast" | "video" | "offer" | "property_alert" | "legacy"

// ─── Canonical marketing-asset transitions (ONE implementation) ──────────────
// The dedicated /dashboard/admin/marketing-approvals surface and this unified
// queue's cascade both call these — the approve/reject state machine for
// newsletter / blog / podcast / direct-mail / video assets lives HERE, so the
// two surfaces can never drift ("approve" always leaves the asset PUBLISHABLE,
// per the 2026-07 loop audit).

export type MarketingAssetKind = "newsletter" | "blog" | "podcast" | "direct_mail" | "video" | "video_script"

export const MARKETING_TABLE_BY_KIND: Record<MarketingAssetKind, string> = {
  newsletter:   "newsletter_campaigns",
  blog:         "blog_posts",
  podcast:      "podcast_episodes",
  direct_mail:  "direct_mail_campaigns",
  video:        "ai_video_projects",
  video_script: "video_scripts_library",
}

/**
 * Approve (RELEASE) a marketing asset — sets approval_status='approved' and
 * runs the kind-specific cascade so the asset leaves human review PUBLISHABLE:
 *   newsletter — the publish cron only sends status='scheduled' with a
 *     send_date; the stager writes draft/pending with none, so approve-only
 *     stranded every AI newsletter forever.
 *   blog — publishBlogPost keys on publish_status (a separate ladder from
 *     approval_status); approval advances it so the cadence cron can ship.
 *   podcast — the distributor ships approved episodes to publish_channels ∩
 *     enabled channels; the auto-producer stages with NO channels, so default
 *     them to everything the brokerage has enabled.
 * Caller is responsible for auth + tenant/agent scoping.
 */
export async function applyMarketingAssetApproval(
  kind: MarketingAssetKind, id: string,
  /**
   * WHO APPROVED (wave 146, lane 146Z on lane 146F's Outside-lane 1): the SESSION user of the door that decided. For a video
   * it is written as approved_by / approved_at in the same update — without it a NON-LISTING video approved here stayed off
   * every public channel (lib/video/video-staging.ts: "approved without a recorded approver"). The staging verdict still
   * requires that user to be one the authority hierarchy ASSIGNED (C5), so recording the approver never widens who may
   * publish. The approveStagedVideo cascade passes none (it already wrote its own approver).
   */
  actor?: { userId: string } | null,
  /**
   * ONLY A PIECE STILL AWAITING A PERSON (wave 159 round QZ pass 11, lane YM — the Campaign Center, whose old write read nothing
   * back): the release is held to the row in `brokerageId` whose decision state is still one its writers write before a person
   * decides (lib/kernel/approval-pending.ts PIECE_PENDING), and the rows it changed are COUNTED — none means it was already
   * decided or is not there, and that is said, never reported as an approval. Omitted, the write is the one every other door
   * has always made (a video re-approval stays idempotent).
   */
  onlyPending?: { brokerageId: string } | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const svc = createServiceClient()
  const table = MARKETING_TABLE_BY_KIND[kind]
  const pendingKind: PendingPieceKind | null = onlyPending && kind in PIECE_PENDING ? kind as PendingPieceKind : null
  if (onlyPending && !pendingKind) return { ok: false, error: `A ${kind} is not released through the pending-only path — nothing was approved.` }

  // OI-P7-9 (wave 159 round QZ pass 11, lane YF): NOTHING IS APPROVED UNREAD — the transition itself refuses a newsletter whose
  // readable body is empty or past the reading cap, by the card's own rule (lib/kernel/newsletter/section-types.ts
  // newsletterUnreadHold over newsletterReadableBody — one rule, not a copy). Every door rides this transition: the admin console,
  // the Approvals page (cascade) and the Command Center (approveContentSource). Read BEFORE the write; a refused read refuses.
  if (kind === "newsletter") {
    const { data: issue, error: issueErr } = await svc.from("newsletter_campaigns").select("content").eq("id", id).maybeSingle()
    if (issueErr) return { ok: false, error: "The issue could not be read — nothing was approved." }
    if (!issue) return { ok: false, error: "Not found" }
    const hold = newsletterUnreadHold(newsletterReadableBody(newsletterReadingText((issue as { content?: unknown }).content)))
    if (hold === "no_body") return { ok: false, error: "No body is stored for this issue, so there is nothing to read before it emails your subscribers — nothing was approved. You can still reject it." }
    if (hold === "past_reading_cap") return { ok: false, error: "This issue is longer than an approver can be shown in full, and nothing is approved unread — nothing was approved. You can still reject it." }
  }

  // Some marketing tables (newsletter_campaigns) don't carry updated_at;
  // keep the update minimal to the column we know exists everywhere.
  const patch: Record<string, unknown> = { approval_status: "approved" }
  if (kind === "video" && actor?.userId) { patch.approved_by = actor.userId; patch.approved_at = new Date().toISOString() }
  if (onlyPending && pendingKind) {
    const { data: released, error: releaseErr } = await admitPending(svc.from(table).update(patch).eq("id", id).eq("brokerage_id", onlyPending.brokerageId), pendingKind).select("id")
    if (releaseErr) return { ok: false, error: `The approval was not saved: ${releaseErr.message}` }
    if (!Array.isArray(released) || released.length === 0) return { ok: false, error: "Already decided, or not found — nothing was approved." }
  } else {
    const { error } = await svc.from(table)
      .update(patch)
      .eq("id", id)
    if (error) return { ok: false, error: error.message }
  }

  if (kind === "newsletter") {
    const { data: nl } = await svc.from("newsletter_campaigns")
      .select("status, send_date").eq("id", id).maybeSingle()
    if (nl && (nl.status === "draft" || nl.status === "pending_review")) {
      const { error: nlScheduleErr } = await svc.from("newsletter_campaigns").update({
        status: "scheduled",
        send_date: nl.send_date ?? new Date().toISOString(),
      }).eq("id", id)
      if (nlScheduleErr) console.error(`[approval-queue] approved newsletter NOT scheduled: ${nlScheduleErr.message}`)
    }
  }
  if (kind === "blog") {
    const { data: bp } = await svc.from("blog_posts")
      .select("publish_status").eq("id", id).maybeSingle()
    // Lane YM: EITHER pre-decision spelling advances (approval-pending.ts BLOG_PENDING_PUBLISH_STATUSES). Only 'draft' did, so a
    // post at 'pending_review' (the bench's, the editor's "submit for review") was approved and stranded: the cadence cron ships
    // publish_status 'approved' only.
    if (bp && (BLOG_PENDING_PUBLISH_STATUSES as readonly string[]).includes(String(bp.publish_status ?? ""))) {
      await sentinelWrite(svc, svc.from("blog_posts").update({ publish_status: "approved" }).eq("id", id), { table: "blog_posts", flow: "blog_posts_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
    }
  }
  if (kind === "podcast") {
    const { data: ep } = await svc.from("podcast_episodes")
      .select("publish_channels, brokerage_id").eq("id", id).maybeSingle()
    if (ep && (!Array.isArray(ep.publish_channels) || ep.publish_channels.length === 0)) {
      const { data: channels } = await svc.from("podcast_distribution_channels")
        .select("channel_name").eq("brokerage_id", ep.brokerage_id).eq("is_enabled", true)
      const names = ((channels ?? []) as Array<{ channel_name: string }>).map((c) => c.channel_name)
      if (names.length > 0) {
        await sentinelWrite(svc, svc.from("podcast_episodes").update({ publish_channels: names }).eq("id", id), { table: "podcast_episodes", flow: "podcast_episodes_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
      }
    }
  }
  if (kind === "video") {
    // WAVE 98 (owner 2026-10-03) — AN APPROVED CLIENT-FACING VIDEO IS DELIVERED: one portal card +
    // one governed email to the contact it was made for (lib/video/client-video-delivery.ts; the
    // kinds are its CLIENT_FACING_VIDEO_TYPES). No contact / in-house / marketing kind → library
    // only. Not rendered yet → reactToVideoReady delivers when the render lands. Idempotent per
    // video (ledger cycle + card check), so a re-approval sends nothing twice. The approval stands
    // whatever delivery reports.
    const { deliverApprovedClientVideo } = await import("@/lib/video/client-video-delivery")
    const delivery = await deliverApprovedClientVideo(svc as any, id)
    if (delivery.card === "failed" || delivery.email === "failed") {
      console.error(`[approval-queue] approved video ${id} — delivery incomplete: card=${delivery.card} email=${delivery.email} ${delivery.detail ?? ""}`)
    }
    // WAVE 142 (lane 142F; owner: "all videos that are not personal should also be added to
    // youtube") — THE APPROVAL IS THE HUMAN GATE for a PUBLIC marketing video: the same release
    // queues it onto the existing YouTube rail (social_posts → publish-social-posts →
    // publishToYouTube) under the tenant's video_auto_publish switch. A personal / client /
    // in-house / MLS-only / compliance-failed video is refused with its reason and stays in the
    // library; a video approved before its render finished is queued by handleVideoGenerated
    // when the file lands. Idempotent per video. The approval stands whatever this reports.
    const { queueYouTubeAutoPublish } = await import("@/lib/video/youtube-publish")
    const yt = await queueYouTubeAutoPublish(svc as any, id)
    if (!yt.queued) console.info(`[approval-queue] approved video ${id} — YouTube auto-publish not queued: ${yt.reason}`)
  }
  if (kind === "video_script") {
    // WAVE 87 (lane 87D) — APPROVAL RENDERS. This queue approval is the second
    // writer of video_scripts_library.approval_status (see the tombstone at
    // app/actions/video-generation.ts updateScriptApprovalStatus); like that
    // one it dispatched nothing, so an approved script never rendered. The
    // tenant is the ROW's (every caller tenant-checked it before calling —
    // "Caller is responsible for auth + tenant/agent scoping"), and the event
    // goes through the ONE dispatching core, whose hub reaction renders it
    // (lib/video/render-from-approval.ts). The approval stands either way.
    const { data: vs, error: vsErr } = await svc.from("video_scripts_library")
      .select("brokerage_id").eq("id", id).maybeSingle()
    const scriptTenant = (vs as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
    if (vsErr || !scriptTenant) {
      console.error(`[approval-queue] approved video script ${id} — render event not recorded: ${vsErr?.message ?? "no tenant on the row"}`)
    } else {
      const { recordLifecycleEvent } = await import("@/lib/events/lifecycle-event-core")
      const { EVENT_TYPES } = await import("@/lib/events/types")
      const emitted = await recordLifecycleEvent(svc, scriptTenant, {
        event_type: EVENT_TYPES.VIDEO_SCRIPT_APPROVED,
        source: "ui",
        entity_type: "video_script",
        entity_id: id,
        payload: { script_id: id },
        // A double-click inside the same minute is one event; the core's own
        // (script, approved text) key is what keeps a render single.
        dedupe_key: `video.script_approved:${id}:${Math.floor(Date.now() / 60_000)}`,
      })
      if (!emitted.ok) console.error(`[approval-queue] approved video script ${id} — render event not recorded: ${emitted.error}`)
    }
  }
  if (kind === "direct_mail") {
    // Direct-mail has TWO terminals, and they key on DIFFERENT status values —
    // so approval must branch on whether the piece has a 1:1 recipient:
    //
    //   • 1:1 RECIPIENT pieces (contact_id or lead_id set — welcome kits,
    //     AI-ISA lead-intro / nurture postcards, listing-appt-prep) are MAILED
    //     by runDirectMailCampaignDrain, whose query REQUIRES status STILL
    //     'planning' (+ approval_status 'approved'). Flipping status to
    //     'approved' here would drop them out of the drain and they'd NEVER
    //     mail. Leave status at 'planning' — the base approval_status='approved'
    //     is exactly what the drain waits for.
    //   • AUDIENCE / BATCH pieces (no recipient link — farm / motivated-seller
    //     print runs) key print-eligibility on the STATUS lifecycle
    //     (planning→approved→printed→mailed), so those must advance to
    //     status='approved' or the campaign never prints.
    const { data: dm } = await svc.from("direct_mail_campaigns")
      .select("contact_id, lead_id").eq("id", id).maybeSingle()
    const isOneToOne = !!(dm && ((dm as { contact_id?: string | null }).contact_id
      || (dm as { lead_id?: string | null }).lead_id))
    if (!isOneToOne) {
      const { error: dmApproveErr } = await svc.from("direct_mail_campaigns")
        .update({ status: "approved" })
        .eq("id", id)
        .eq("status", "planning")
      if (dmApproveErr) console.error(`[approval-queue] approved direct-mail campaign NOT marked approved (the drain will not pick it up): ${dmApproveErr.message}`)
    }
  }

  return { ok: true }
}

/**
 * Reject a marketing asset — approval_status='rejected' (+ rejected_reason on
 * tables that have it, with a defensive retry for those that don't). Blog also
 * drops publish_status to 'rejected' so the post leaves BOTH review queues and
 * the publish cron can never ship it.
 */
export async function applyMarketingAssetRejection(
  kind: MarketingAssetKind, id: string, reason: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const svc = createServiceClient()
  const table = MARKETING_TABLE_BY_KIND[kind]

  // rejected_reason exists on direct_mail_campaigns; some tables only have
  // approval_status. Set both defensively — retry without for the rest.
  const { error } = await svc.from(table)
    .update({ approval_status: "rejected", rejected_reason: reason })
    .eq("id", id)
  if (error) {
    const { error: retryErr } = await svc.from(table)
      .update({ approval_status: "rejected" })
      .eq("id", id)
    if (retryErr) return { ok: false, error: retryErr.message }
  }

  if (kind === "blog") {
    await sentinelWrite(svc, svc.from("blog_posts")
      .update({ publish_status: BLOG_REJECTED_PUBLISH_STATUS })
      .eq("id", id), { table: "blog_posts", flow: "blog_posts_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
  }

  return { ok: true }
}

export interface UnifiedApprovalItem {
  /** Prefixed id — nl:<uuid> / em:<uuid> / acv:<uuid> / vsn:<uuid> / bp:<uuid>
   *  or bare uuid for legacy approval_items. */
  id: string
  type: ApprovalSource
  agent_id: string | null
  status: string
  priority: "high" | "medium" | "standard"
  content: string
  created_at: string
  updated_at: string
  /**
   * WAVE 159 RESUME (lane 159A0b, OC-4): the version a decision on this item is checked against, when it is not `status`. A
   * campaign (`em:`) is decided through its own door (app/actions/email-campaigns.ts updateEmailCampaign), which compares the
   * campaign's `updated_at` as the reviewer opened it — so the item carries that raw value here. Unset = `status`.
   */
  version?: string
  /** UI grouping. "deals" = offer responses — DEAL DECISIONS the /approvals
   *  page renders in their own section, never among marketing content.
   *  Unset = the default content/workflow feed. */
  section?: "deals"
  /** Action lanes this item supports. Unset = approve/reject (the default
   *  pair every source has). Offers carry the full negotiation response set:
   *  approve (= accept), reject, counter. */
  actions?: Array<"approve" | "reject" | "counter">
  /**
   * OI-P7-10 (wave 159 round QZ pass 11, lane YF — owner, 2026-12-26: "When the Approvals page shows a seat the queue without
   * decision buttons, one plain sentence says why"). Set exactly when `actions` leaves out a button the item would otherwise
   * carry: the reason, written from the rule (lib/kernel/approval-authority.ts contentPieceDeciderSentence).
   */
  decisionNote?: string
  /**
   * WHY THIS WAS FLAGGED — decoded from approval_items.review_notes, which the
   * content guardian writes as `{ violations, excerpt }` JSON. Present only on
   * `legacy` items whose notes parse as the guardian's shape; a free-text note
   * (what approveOrRejectApproval writes on the way OUT) is carried as `note`
   * instead of being force-fitted into a violation list.
   */
  review?: {
    violations: Array<{ phrase: string; severity: string | null; fix: string | null; reference: string | null }>
    /** The offending copy as the guardian captured it (first 500 chars). */
    excerpt: string | null
    /** A plain-text review note that is not the guardian's JSON. */
    note: string | null
  }
  /** A legacy approval_items row: the id of the record it stands for (approval_items.item_id — a video script, a post), so a
   *  surface that lists that record can find it in this queue (the studio's "waiting for your approval", wave 159 round QZ
   *  pass 6, lane TA). A prefixed id already carries its record's id after the colon. Unset on every other source. */
  linkedId?: string | null
  /** Offer-decision metadata (section='deals' only) — powers the /approvals
   *  counter dialog prefill. */
  deal?: {
    offer_id: string
    offer_price: number | null
    listing_address: string | null
    buyer_name: string | null
    round: number
    response_deadline: string | null
  }
}

const PER_TABLE_LIMIT = 50

/**
 * PURE: decode approval_items.review_notes.
 *
 * TWO WRITERS SHARE THIS COLUMN and only one of them writes JSON:
 *   · lib/content-guardian/index.ts:148 stamps `{ violations, excerpt }` when it flags
 *     content (the pre-review evidence this queue exists to show).
 *   · approveOrRejectApproval below stamps the reviewer's own free-text note on the way
 *     OUT (`ctx.notes`).
 * So parsing must tolerate both, and anything else — a hand-edited row, a truncated
 * string, `null`. Nothing here throws and nothing is invented: an unparseable note is
 * carried through verbatim as `note` rather than being dropped or rendered as zero
 * violations, because "no violations recorded" and "we could not read the record" are
 * different answers to the reviewer.
 *
 * The guardian JSON.stringify's FairHousingPattern objects, whose `pattern` is a RegExp
 * — which serializes to `{}` — so only phrase/severity/fix/reference survive the round
 * trip. That is exactly the human-readable half, and it is what this reads.
 */
function parseReviewNotes(raw: unknown): NonNullable<UnifiedApprovalItem["review"]> {
  const empty = { violations: [] as Array<{ phrase: string; severity: string | null; fix: string | null; reference: string | null }>, excerpt: null as string | null, note: null as string | null }
  if (typeof raw !== "string" || !raw.trim()) return empty

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ...empty, note: raw.slice(0, 1000) }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ...empty, note: raw.slice(0, 1000) }
  }

  const obj = parsed as Record<string, unknown>
  const rawViolations = Array.isArray(obj.violations) ? obj.violations : []
  const violations = rawViolations
    .map((v) => {
      // Brand-voice violations may be plain strings; fair-housing ones are objects.
      if (typeof v === "string") return { phrase: v, severity: null, fix: null, reference: null }
      if (!v || typeof v !== "object") return null
      const o = v as Record<string, unknown>
      const phrase =
        (typeof o.phrase === "string" && o.phrase) ||
        (typeof o.message === "string" && o.message) ||
        (typeof o.rule === "string" && o.rule) ||
        ""
      if (!phrase) return null
      return {
        phrase,
        severity: typeof o.severity === "string" ? o.severity : null,
        fix: typeof o.fix === "string" ? o.fix : null,
        reference: typeof o.reference === "string" ? o.reference : null,
      }
    })
    .filter((v): v is { phrase: string; severity: string | null; fix: string | null; reference: string | null } => v !== null)

  const excerpt = typeof obj.excerpt === "string" && obj.excerpt.trim() ? obj.excerpt : null
  // Parsed as JSON but carrying neither half → not the guardian's shape; keep the text.
  if (violations.length === 0 && excerpt === null) return { ...empty, note: raw.slice(0, 1000) }
  return { violations, excerpt, note: null }
}

export async function aggregatePendingApprovals(
  brokerageId: string,
  agentScopeId: string | null,
  /** WAVE 159 (lane 159A0b, §7.1 item 7): the SESSION viewer's list scope (resolveAgentWorkListScope). Given, the queue holds
   *  only the items whose owner the viewer reaches — the list form of the rule cascade() asks per item — and a refused source
   *  read throws (fail closed) instead of reading as "nothing pending". Absent = a system caller (the SLA sweep). */
  opts?: { listScope?: import("@/lib/auth/agent-work-oversight").AgentWorkListScope },
): Promise<UnifiedApprovalItem[]> {
  const svc = createServiceClient()

  // newsletter_campaigns.agent_id is agents.id (FK); blog_posts uses
  // agent_user_id (users.id). Filter applied conditionally — when the caller
  // is a broker/admin agentScopeId is null so they see brokerage-wide.
  const [newsletters, emails, adCreatives, videoSnippets, blogs, podcasts, videoProjects, pendingOffers, voiceAlerts, legacy] =
    await Promise.all([
      svc
        .from("newsletter_campaigns")
        .select("id, agent_id, campaign_name, subject_line, status, approval_status, created_at")
        .eq("brokerage_id", brokerageId)
        // 'pending' is the legacy manual value; the AI stager (lib/kernel/
        // marketing.ts) writes 'pending_review' — both are awaiting a human.
        // Shared with the Command Center via approval-pending (no drift).
        .in("approval_status", [...NEWSLETTER_PENDING_APPROVAL_STATUSES])
        .order("created_at", { ascending: false })
        .limit(PER_TABLE_LIMIT),
      svc
        .from("email_campaigns")
        .select("id, agent_id, campaign_name, subject_line, status, approval_status, created_at, updated_at")
        .eq("brokerage_id", brokerageId)
        .eq("approval_status", EMAIL_CAMPAIGN_PENDING_APPROVAL_STATUS)
        .order("created_at", { ascending: false })
        .limit(PER_TABLE_LIMIT),
      svc
        .from("ad_creative_variations")
        .select("id, ad_campaign_id, variation_name, headline, primary_text, approval_status, created_at, updated_at, source_marketing_asset_id")
        .eq("brokerage_id", brokerageId)
        // Both pre-spend review states — shared with the Command Center (no drift).
        .in("approval_status", [...AD_CREATIVE_PENDING_APPROVAL_STATUSES])
        .order("created_at", { ascending: false })
        .limit(PER_TABLE_LIMIT),
      svc
        .from("video_snippets")
        .select("id, created_by, snippet_title, caption_text, approval_status, created_at")
        .eq("brokerage_id", brokerageId)
        .eq("approval_status", VIDEO_SNIPPET_PENDING_APPROVAL_STATUS)
        .order("created_at", { ascending: false })
        .limit(PER_TABLE_LIMIT),
      svc
        .from("blog_posts")
        .select("id, agent_user_id, title, excerpt, publish_status, approval_status, created_at, updated_at")
        .eq("brokerage_id", brokerageId)
        // Shared with the Command Center via approval-pending (no drift). Lane YM: BOTH pre-decision spellings its writers write
        // ('draft' and 'pending_review') — the bench's post and the editor's "submit for review" were invisible here.
        .in("publish_status", [...BLOG_PENDING_PUBLISH_STATUSES])
        // A dedicated-surface reject only flips approval_status — keep those
        // out so a rejected draft can't linger in this queue. (NULL-safe: a
        // plain NOT IN would also drop manual drafts with no approval_status.)
        .or("approval_status.is.null,approval_status.neq.rejected")
        .order("created_at", { ascending: false })
        .limit(PER_TABLE_LIMIT),
      svc
        // Podcast episodes staged for review (lib/kernel/marketing.ts writes
        // approval_status='pending_review'); the distribute-podcast-episodes
        // cron only ships 'approved', so a pending episode cannot reach a feed.
        .from("podcast_episodes")
        .select("id, agent_id, title, description, approval_status, created_at, updated_at")
        .eq("brokerage_id", brokerageId)
        // status=completed (generation done) + approval_status=pending_review
        // (awaiting release) — the same two-column predicate the Command Center
        // and the distributor use (approval-pending, no drift).
        .eq("status", PODCAST_PENDING_STATUS)
        .eq("approval_status", PODCAST_PENDING_APPROVAL_STATUS)
        .order("created_at", { ascending: false })
        .limit(PER_TABLE_LIMIT),
      svc
        // Commissioned VIDEO RENDERS (ai_video_projects) awaiting release —
        // migration 1051 gates AI videos on approval_status='pending_review';
        // publishVideo (lib/kernel/marketing.ts) refuses anything not approved.
        .from("ai_video_projects")
        .select("id, agent_id, title, video_type, audience_type, video_provider, approval_status, status, script_content, created_at, updated_at")
        .eq("brokerage_id", brokerageId)
        .eq("approval_status", "pending_review")
        .order("created_at", { ascending: false })
        .limit(PER_TABLE_LIMIT),
      svc
        // INBOUND OFFERS awaiting OUR side's decision (accept / reject /
        // counter) — DEAL DECISIONS, kept apart from the marketing feed.
        // Direction key (round-34 study of the offer rails):
        //   INSIDE  = offer received ON OUR SELLER LISTING → listing_id IS
        //             SET. The intake rails (app/api/offers/upload + lib/
        //             inbound-mail/offer-intake.ts) insert these with
        //             status='submitted' (also the column default); 'pending'
        //             is the legacy/manual value. Our seller side responds —
        //             these are the queue's approvables.
        //   OUTSIDE = our buyer's offer on an EXTERNAL property → listing_id
        //             NULL, property identified by property_address
        //             (app/actions/buyer-offers.ts never fabricates a listing
        //             for an external target). The OTHER side responds — we
        //             WAIT (recordSellerResponse records their answer), so
        //             outside rows must never appear approvable.
        // Exclusions (either would be a dishonest approvable):
        //   - offer_type='counter': every counter row is issued by OUR side
        //     (kernel issueCounterOffer / seller sendCounterOffer) and awaits
        //     the BUYER's response. Null-safe or-filter (offer_type nullable).
        //   - esign_status='sent': an in-house buyer offer on our own listing
        //     mid-signature — status-sync maps buyer.offer.signature.requested
        //     → status='submitted', but it awaits the buyer's SIGNATURE, not
        //     a seller decision.
        .from("offers")
        .select("id, agent_id, contact_id, listing_id, offer_price, status, offer_type, current_round, response_deadline, created_at, updated_at")
        .eq("brokerage_id", brokerageId)
        .in("status", ["pending", "submitted"])
        .not("listing_id", "is", null)
        .or("offer_type.is.null,offer_type.neq.counter")
        .or("esign_status.is.null,esign_status.neq.sent")
        .order("created_at", { ascending: false })
        .limit(PER_TABLE_LIMIT),
      svc
        // SPOKEN + WRITTEN CRITERIA proposals — inactive conversation-sourced
        // alerts ('voice_conversation' from the call sweep, 'text_conversation'
        // from inbound email/SMS) still carrying their proposal marker
        // (approval clears it, so an approved-then-paused alert can never
        // re-enter the queue).
        .from("property_alerts")
        .select("id, contact_id, agent_user_id, alert_name, paused_reason, created_at, updated_at")
        .eq("brokerage_id", brokerageId)
        .eq("is_active", false)
        .in("source", ["voice_conversation", "text_conversation"])
        .or("paused_reason.ilike.[VOICE_PROPOSAL]%,paused_reason.ilike.[TEXT_PROPOSAL]%")
        .order("created_at", { ascending: false })
        .limit(PER_TABLE_LIMIT),
      svc
        .from("approval_items")
        // review_notes IS THE WHOLE REASON THIS ROW EXISTS. lib/content-guardian/index.ts:148
        // writes `{ violations, excerpt }` into it at the moment content is flagged — the fair-
        // housing / brand-voice findings and the offending text — and this queue selected
        // everything BUT that column. The reviewer got "listing_description — <uuid>" and had to
        // approve or reject compliance-flagged copy without ever seeing what was flagged or why.
        // A reviewer deciding without the violations is the defect (w26 lane C8).
        .select("id, agent_id, item_type, item_id, status, submitted_at, reviewed_at, review_notes")
        .eq("brokerage_id", brokerageId)
        .eq("status", "pending")
        .order("submitted_at", { ascending: false })
        .limit(PER_TABLE_LIMIT),
    ])

  const items: UnifiedApprovalItem[] = []

  for (const row of (newsletters.data ?? []) as Array<Record<string, unknown>>) {
    if (agentScopeId && row.agent_id && row.agent_id !== agentScopeId) continue
    items.push({
      id: `nl:${String(row.id)}`,
      type: "newsletter",
      agent_id: (row.agent_id as string | null) ?? null,
      status: String(row.approval_status ?? "pending"),
      priority: "standard",
      content: `${String(row.campaign_name ?? "(untitled)")} — ${String(row.subject_line ?? "")}`.trim(),
      created_at: String(row.created_at ?? new Date().toISOString()),
      updated_at: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
    })
  }

  for (const row of (emails.data ?? []) as Array<Record<string, unknown>>) {
    if (agentScopeId && row.agent_id && row.agent_id !== agentScopeId) continue
    items.push({
      id: `em:${String(row.id)}`,
      type: "email",
      agent_id: (row.agent_id as string | null) ?? null,
      status: String(row.approval_status ?? "pending"),
      priority: "standard",
      content: `${String(row.campaign_name ?? "(untitled)")} — ${String(row.subject_line ?? "")}`.trim(),
      created_at: String(row.created_at ?? new Date().toISOString()),
      updated_at: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
      // The campaign door's version is the RAW updated_at (never the created_at fallback above): a row with none cannot be
      // matched, so its decision is refused as changed rather than applied to a version nobody saw.
      version: String(row.updated_at ?? ""),
    })
  }

  for (const row of (adCreatives.data ?? []) as Array<Record<string, unknown>>) {
    items.push({
      id: `acv:${String(row.id)}`,
      type: "ad_creative",
      agent_id: null, // ad creatives are scoped via ad_campaigns; future: join + check
      status: String(row.approval_status ?? "draft"),
      priority: "medium",
      content: `${String(row.variation_name ?? "(unnamed)")} — ${String(row.headline ?? "")}${row.source_marketing_asset_id ? " (from a brand asset)" : ""}`.trim(),
      created_at: String(row.created_at ?? new Date().toISOString()),
      updated_at: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
    })
  }

  for (const row of (videoSnippets.data ?? []) as Array<Record<string, unknown>>) {
    // video_snippets uses created_by (users.id) — separate scope key.
    // No agent_id, snippet_title (not title), caption_text (not caption),
    // no updated_at column.
    if (agentScopeId && row.created_by && row.created_by !== agentScopeId) continue
    items.push({
      id: `vsn:${String(row.id)}`,
      type: "video_snippet",
      agent_id: (row.created_by as string | null) ?? null,
      status: String(row.approval_status ?? "pending"),
      priority: "standard",
      content: `${String(row.snippet_title ?? "(snippet)")} — ${String(row.caption_text ?? "")}`.trim(),
      created_at: String(row.created_at ?? new Date().toISOString()),
      updated_at: String(row.created_at ?? new Date().toISOString()),
    })
  }

  for (const row of (blogs.data ?? []) as Array<Record<string, unknown>>) {
    // blog uses agent_user_id (users.id) — separate scope key
    items.push({
      id: `bp:${String(row.id)}`,
      type: "blog",
      agent_id: (row.agent_user_id as string | null) ?? null,
      status: String(row.publish_status ?? "draft"),
      priority: "standard",
      content: `${String(row.title ?? "(untitled)")} — ${String(row.excerpt ?? "")}`.trim(),
      created_at: String(row.created_at ?? new Date().toISOString()),
      updated_at: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
    })
  }

  for (const row of (podcasts.data ?? []) as Array<Record<string, unknown>>) {
    // podcast_episodes.agent_id is agents-class since m366 — the SAME key the
    // agent scope uses, so these scope like newsletters/videos now. Listing them
    // brokerage-wide (the old id-class mismatch) put one agent's episodes in
    // another agent's review queue.
    if (agentScopeId && row.agent_id && row.agent_id !== agentScopeId) continue
    items.push({
      id: `pc:${String(row.id)}`,
      type: "podcast",
      agent_id: (row.agent_id as string | null) ?? null,
      status: String(row.approval_status ?? "pending_review"),
      priority: "standard",
      content: `${String(row.title ?? "(untitled episode)")} — ${String(row.description ?? "")}`.trim().replace(/—\s*$/, "").trim(),
      created_at: String(row.created_at ?? new Date().toISOString()),
      updated_at: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
    })
  }

  for (const row of (videoProjects.data ?? []) as Array<Record<string, unknown>>) {
    // ai_video_projects.agent_id IS agents.id (kernel commissionVideo writes
    // ctx.agentId) — the newsletter scope key applies.
    if (agentScopeId && row.agent_id && row.agent_id !== agentScopeId) continue
    const facets = [row.video_type, row.audience_type === "customer_facing" ? "customer-facing" : row.audience_type, row.video_provider]
      .filter(Boolean).join(" · ")
    items.push({
      id: `vp:${String(row.id)}`,
      type: "video",
      agent_id: (row.agent_id as string | null) ?? null,
      status: String(row.approval_status ?? "pending_review"),
      priority: "medium",
      // A script waiting to be rendered shows the words being approved.
      content: `${String(row.title ?? "(untitled video)")}${facets ? ` — ${facets}` : ""}${row.status === "script_ready" && row.script_content ? ` — Script: ${String(row.script_content)}` : ""}`.trim(),
      created_at: String(row.created_at ?? new Date().toISOString()),
      updated_at: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
    })
  }

  // Received offers — enrich with buyer name + listing address (same light
  // lookup idiom the alert proposals below use).
  const offerRows = ((pendingOffers.data ?? []) as Array<Record<string, unknown>>)
    // offers.agent_id is agents.id — same scope key as newsletters.
    .filter((row) => !(agentScopeId && row.agent_id && row.agent_id !== agentScopeId))
  const offerContactNames = new Map<string, string>()
  const offerListingAddresses = new Map<string, string>()
  if (offerRows.length > 0) {
    const contactIds = [...new Set(offerRows.map((r) => r.contact_id).filter(Boolean))] as string[]
    const listingIds = [...new Set(offerRows.map((r) => r.listing_id).filter(Boolean))] as string[]
    const [{ data: offerContacts }, { data: offerListings }] = await Promise.all([
      contactIds.length > 0
        ? svc.from("contacts").select("id, first_name, last_name").in("id", contactIds)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      listingIds.length > 0
        ? svc.from("listings").select("id, address, city").in("id", listingIds)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    ])
    for (const c of (offerContacts ?? []) as Array<Record<string, unknown>>) {
      const name = `${String(c.first_name ?? "").trim()} ${String(c.last_name ?? "").trim()}`.trim()
      if (name) offerContactNames.set(String(c.id), name)
    }
    for (const l of (offerListings ?? []) as Array<Record<string, unknown>>) {
      const addr = [l.address, l.city].filter(Boolean).join(", ")
      if (addr) offerListingAddresses.set(String(l.id), addr)
    }
  }
  for (const row of offerRows) {
    const buyerName = offerContactNames.get(String(row.contact_id)) ?? null
    const who = buyerName ?? "a buyer"
    const addr = offerListingAddresses.get(String(row.listing_id)) ?? null
    const price = typeof row.offer_price === "number" && row.offer_price > 0
      ? `$${Number(row.offer_price).toLocaleString()}`
      : null
    const round = typeof row.current_round === "number" && row.current_round > 0
      ? row.current_round
      : 1
    items.push({
      id: `of:${String(row.id)}`,
      type: "offer",
      agent_id: (row.agent_id as string | null) ?? null,
      status: String(row.status ?? "submitted"),
      priority: "high", // a live offer is deal-critical — jumps the queue
      section: "deals", // deal decision — the UI renders these apart from marketing
      actions: ["approve", "reject", "counter"],
      deal: {
        offer_id: String(row.id),
        offer_price: typeof row.offer_price === "number" && row.offer_price > 0 ? Number(row.offer_price) : null,
        listing_address: addr,
        buyer_name: buyerName,
        round,
        response_deadline: (row.response_deadline as string | null) ?? null,
      },
      content: `Offer from ${who}${addr ? ` on ${addr}` : ""}${price ? ` — ${price}` : ""}${round > 1 ? ` (round ${round})` : ""}. Accept = under contract (competing open offers on the listing are declined); counter = send new terms; reject = decline with optional reason.`,
      created_at: String(row.created_at ?? new Date().toISOString()),
      updated_at: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
    })
  }

  // SPOKEN/WRITTEN CRITERIA → LIVING ALERT proposals. The card leads with
  // the buyer's literal quotes ("They said: …" / "They wrote: …") so the
  // agent approves what was actually SAID — the fair-housing no-steering
  // line: only buyer-stated criteria, evidenced by their own words, ever
  // reach this queue. property_alerts.agent_user_id is users.id while the
  // agent scope key is agents.id — same id-class mismatch as blog_posts, so
  // these list brokerage-wide (like blogs).
  const alertRows = (voiceAlerts.data ?? []) as Array<Record<string, unknown>>
  const alertContactNames = new Map<string, string>()
  if (alertRows.length > 0) {
    const contactIds = [...new Set(alertRows.map((r) => r.contact_id).filter(Boolean))] as string[]
    const { data: contacts } = await svc
      .from("contacts")
      .select("id, first_name, last_name")
      .in("id", contactIds)
    for (const c of (contacts ?? []) as Array<Record<string, unknown>>) {
      const name = `${String(c.first_name ?? "").trim()} ${String(c.last_name ?? "").trim()}`.trim()
      if (name) alertContactNames.set(String(c.id), name)
    }
  }
  for (const row of alertRows) {
    const who = alertContactNames.get(String(row.contact_id)) ?? "a buyer"
    const label = String(row.alert_name ?? "Property alert").replace(/\s*\[(?:call|msg):[^\]]*\]\s*/g, " ").trim()
    const heard = String(row.paused_reason ?? "").replace(/^\[(?:VOICE|TEXT)_PROPOSAL\]\s*/, "")
    items.push({
      id: `pa:${String(row.id)}`,
      type: "property_alert",
      agent_id: (row.agent_user_id as string | null) ?? null,
      status: "proposed",
      priority: "medium",
      content: `Proposed alert for ${who}: ${label}. ${heard}`.trim(),
      created_at: String(row.created_at ?? new Date().toISOString()),
      updated_at: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
    })
  }

  for (const row of (legacy.data ?? []) as Array<Record<string, unknown>>) {
    if (agentScopeId && row.agent_id && row.agent_id !== agentScopeId) continue
    const review = parseReviewNotes(row.review_notes)
    // A fair-housing / brand-voice finding is not "standard" work in a content queue:
    // it is the one item on the page that must not be waved through, so it sorts and
    // colours as high when the guardian recorded a violation.
    const flagged = review.violations.length > 0
    items.push({
      id: String(row.id), // bare uuid — no prefix
      linkedId: row.item_id ? String(row.item_id) : null,
      type: "legacy",
      agent_id: (row.agent_id as string | null) ?? null,
      status: String(row.status ?? "pending"),
      priority: flagged ? "high" : "standard",
      review,
      // `item_id` is the LINK the reviewer opens. It used to be interpolated
      // unconditionally, so a row without one rendered as "video_script — " with a
      // dangling em-dash — a reviewer told something was flagged and given nothing
      // to open. lib/content-guardian now writes it (directly when the entity
      // exists, stamped by attachApprovalSubject when it is created after the
      // scan), and a row that STILL has none says so instead of trailing off.
      // The one-line summary EVERY surface renders (app/approvals/page.tsx:459,
      // app/dashboard/admin/approvals, ApprovalsBanner) now names the findings, so
      // even a caller that ignores the structured `review` above stops showing a
      // compliance flag as a bare uuid.
      content: [
        row.item_id
          ? `${String(row.item_type ?? "approval")} — ${String(row.item_id)}`
          : `${String(row.item_type ?? "approval")} (no linked item)`,
        flagged
          ? `${review.violations.length} compliance flag${review.violations.length === 1 ? "" : "s"}: ` +
            review.violations.map((v) => v.phrase).filter(Boolean).slice(0, 4).join(", ")
          : null,
      ].filter(Boolean).join(" · "),
      created_at: String(row.submitted_at ?? new Date().toISOString()),
      updated_at: String(row.reviewed_at ?? row.submitted_at ?? new Date().toISOString()),
    })
  }

  // WAVE 159 (lane 159A0b, §7.1 item 7): the viewer's list scope. Owners by id class — agents.id for newsletter / email /
  // podcast / video render / offer / legacy item, users.id for video snippet / blog / property alert, and an ad creative's
  // campaign agent (ad_campaigns.agent_user_id). An item with no owner is listed only to a tenant-wide seat.
  if (opts?.listScope) {
    const scope = opts.listScope
    const refused = [newsletters, emails, adCreatives, videoSnippets, blogs, podcasts, videoProjects, pendingOffers, voiceAlerts, legacy].find((r) => r.error)
    if (refused) throw new Error(`approval queue read refused: ${refused.error?.message ?? "unknown"}`)
    if (scope.brokerageId !== brokerageId) return []
    if (scope.kind !== "tenant") {
      const { agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
      const campaignOf = new Map<string, string | null>()
      for (const row of (adCreatives.data ?? []) as Array<Record<string, unknown>>) campaignOf.set(String(row.id), (row.ad_campaign_id as string | null) ?? null)
      const campaignIds = [...new Set([...campaignOf.values()].filter((x): x is string => !!x))]
      const campaignOwner = new Map<string, string | null>()
      if (campaignIds.length) {
        const { data, error } = await svc.from("ad_campaigns").select("id, agent_user_id").eq("brokerage_id", brokerageId).in("id", campaignIds)
        if (error) throw new Error(`approval queue read refused: ${error.message}`)
        for (const c of (data ?? []) as Array<{ id: string; agent_user_id: string | null }>) campaignOwner.set(c.id, c.agent_user_id ?? null)
      }
      const USER_KEYED = new Set(["video_snippet", "blog", "property_alert"])
      const scoped = items.filter((it) => {
        const raw = it.id.includes(":") ? it.id.slice(it.id.indexOf(":") + 1) : it.id
        if (it.type === "ad_creative") {
          const cid = campaignOf.get(raw) ?? null
          const u = cid ? campaignOwner.get(cid) ?? null : null
          return !!u && agentWorkInListScope(scope, { userId: u })
        }
        if (!it.agent_id) return false
        return USER_KEYED.has(it.type) ? agentWorkInListScope(scope, { userId: it.agent_id }) : agentWorkInListScope(scope, { agentId: it.agent_id })
      })
      return scoped.sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    }
  }

  // Sort newest first across all sources
  return items.sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
}

/**
 * THE VIEWER'S PENDING APPROVALS — the ONE read behind every "N items waiting for your approval" (wave 159, lane FB).
 * The agent home showed the banner ("2 items waiting for your approval", app/components/ApprovalsBanner.tsx via
 * /api/approvals/pending) beside Today's focus saying "What needs your judgment: Nothing is waiting" — the brief never asked.
 * Both now read this: the SESSION seat (who and which tenant come from the caller's session, never a parameter it was handed
 * by a client), scoped by resolveAgentWorkListScope exactly as the route scoped it. A scope that cannot be read, or a refused
 * source read, is `{ ok: false }` — never "nothing pending" (fail closed).
 */
export async function pendingApprovalsForViewer(seat: { userId: string; brokerageId: string; userType: string | null | undefined }): Promise<
  { ok: true; items: UnifiedApprovalItem[] } | { ok: false; error: string }
> {
  try {
    const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
    const ls = await resolveAgentWorkListScope(createServiceClient(), { userId: seat.userId, brokerageId: seat.brokerageId, userType: seat.userType })
    if (!ls.ok) return { ok: false, error: "Your approval queue could not be scoped — try again in a moment." }
    return { ok: true, items: await aggregatePendingApprovals(seat.brokerageId, null, { listScope: ls.scope }) }
  } catch (e) {
    console.error("[approval-queue] pending approvals read refused:", e instanceof Error ? e.message : String(e))
    return { ok: false, error: "Your approval queue could not be read — try again in a moment." }
  }
}

/**
 * OI-P7-10 (lane YF): WHICH BUTTONS THIS SEAT GETS on the Approvals page, per marketing piece — asked of THE ONE function the
 * approve and reject paths ask (viewerMayDecide → decideContentPieceApproval), once per outcome, READ ONLY. A button the rule
 * would refuse is not drawn, and the item says why in one sentence (contentPieceDeciderSentence). A check that refuses or throws
 * draws no button for that outcome (fail closed: nothing is offered that the door would refuse). Other kinds keep their own
 * pair. At most 50 pieces are asked; past that, the door still decides each click. The Approvals page's list route asks it
 * (app/api/approvals/pending); a count of the same queue (a badge, a brief) does not.
 */
export async function approvalsPageButtons(
  seat: { userId: string; brokerageId: string; userType: string | null | undefined },
  items: UnifiedApprovalItem[],
): Promise<UnifiedApprovalItem[]> {
  const svc = createServiceClient()
  const ctx: CascadeContext = { brokerageId: seat.brokerageId, agentScopeId: null, reviewerUserId: seat.userId, viewer: { userId: seat.userId, userType: seat.userType } }
  const { contentPieceDeciderSentence } = await import("@/lib/kernel/approval-authority")
  let asked = 0
  const out: UnifiedApprovalItem[] = []
  for (const it of items) {
    const colon = it.id.indexOf(":")
    const prefix = colon > 0 ? it.id.slice(0, colon) : ""
    const targetId = colon > 0 ? it.id.slice(colon + 1) : ""
    if (!APPROVALS_PAGE_KIND[prefix] || !targetId || asked >= 50) { out.push(it); continue }
    asked++
    const ask = async (o: "approved" | "rejected") => {
      try { return await viewerMayDecide(svc, prefix, targetId, ctx, o) } catch { return { ok: false as const, error: "could not be checked" } }
    }
    const [approve, reject] = await Promise.all([ask("approved"), ask("rejected")])
    if (approve.ok && reject.ok) { out.push(it); continue }
    const actions: Array<"approve" | "reject"> = [...(approve.ok ? ["approve" as const] : []), ...(reject.ok ? ["reject" as const] : [])]
    const reserved = !approve.ok && "policyReserved" in approve && approve.policyReserved === true
    out.push({ ...it, actions, decisionNote: await contentPieceDeciderSentence({ policyReserved: reserved, canReject: reject.ok }) })
  }
  return out
}

// ─── Dispatch approve / reject by prefix ─────────────────────────────────────

export type CascadeOutcome =
  | { success: true; type: ApprovalSource; targetId: string }
  | { success: false; error: string }

interface CascadeContext {
  brokerageId: string
  agentScopeId: string | null
  reviewerUserId: string
  notes?: string
  /**
   * WAVE 159 (lane 159A0b, §7.1 item 7 + candidate row marketingCascade). The SESSION seat of a human door. The four
   * /api/approvals routes narrowed only an `agent` seat (agentScopeId); EVERY other seat, a contact and a vendor included, was
   * unscoped and approved or rejected any item of the tenant, and an office broker any office's item. Given, the item's OWNER
   * is read inside the tenant and the ONE reach rule (lib/auth/agent-work-oversight.ts assertOverseesAgentWork) decides,
   * BEFORE any write, release, send or delete. Absent = a system caller (a canary, a cron) that already holds the authority.
   */
  viewer?: { userId: string; userType: string | null | undefined }
  /**
   * WAVE 159 RESUME (lane 159A0b — owner ruling OC-4). The decision state the reviewer SAW (the queue item's `status`) — the
   * version a compliance officer's decision applies to. Required on the compliance officer's path (withComplianceWrite refuses
   * a missing one in words); ignored for every other seat.
   */
  expectedVersion?: string | null
  /**
   * WAVE 159 RESUME (lane 159A0b — integrator item 3). The campaign's own decision door,
   * app/actions/email-campaigns.ts updateEmailCampaign, handed in by the two session routes (approve, reject). It is a
   * cookie-session server action, so this module (also reached from crons) never imports it; see the `em` branch in cascade().
   */
  campaignDoor?: CampaignDecisionDoor
}

/** The shape of app/actions/email-campaigns.ts updateEmailCampaign as the queue calls it (the session routes pass that function). */
export type CampaignDecisionDoor = (
  campaignId: string,
  actorUserId: string,
  updates: { approvalStatus: "approved" | "rejected"; expectedVersion: string | null; reason: string },
) => Promise<unknown>

/**
 * THE COMPLIANCE OFFICER'S QUEUE DECISION (OC-4). For each prefix: the row whose decision state the queue shows as the item's
 * `status` (the same column and fallback the feed above renders), so the version the officer saw and the version read now
 * are one spelling. Offers (`of`) are absent on purpose: a deal decision is a signed-contract / legal-representation act,
 * reserved to the actual parties (COMPLIANCE_RESERVED_ACTS) — refused by name.
 */
const COMPLIANCE_DECISION_STATE: Record<string, { table: string; col: string; fallback: string; version?: (raw: unknown) => string }> = {
  nl: { table: "newsletter_campaigns", col: "approval_status", fallback: "pending" },
  // em: decided by its own door (app/actions/email-campaigns.ts updateEmailCampaign), version = the campaign's updated_at.
  acv: { table: "ad_creative_variations", col: "approval_status", fallback: "draft" },
  vsn: { table: "video_snippets", col: "approval_status", fallback: "pending" },
  bp: { table: "blog_posts", col: "publish_status", fallback: "draft" },
  pc: { table: "podcast_episodes", col: "approval_status", fallback: "pending_review" },
  vp: { table: "ai_video_projects", col: "approval_status", fallback: "pending_review" },
  pa: { table: "property_alerts", col: "is_active", fallback: "proposed", version: (raw) => (raw === false ? "proposed" : "active") },
  "": { table: "approval_items", col: "status", fallback: "pending" },
}

async function isComplianceViewer(userType: string | null | undefined): Promise<boolean> {
  const { toCanonicalRole } = await import("@/lib/security/types")
  return toCanonicalRole(String(userType ?? "")) === "compliance_officer"
}

/**
 * Authorize → audit → compare-and-set → the item's own canonical transition, for a compliance officer (lib/auth/
 * agent-work-oversight.ts withComplianceWrite — the one compliance write, lane 159A0). Authorized on the item's OWNER against
 * the officer's CURRENT grant scope (an item with no owner is a tenant-level act), audited before the write and at most once
 * per (item, version) by the ledger key; the compare-and-set counts the row still in the state the officer saw (0 rows = a
 * conflict, never a success), and only then does `dispatch` — the same transition every other seat runs — decide it.
 */
async function complianceQueueDecision(
  svc: ReturnType<typeof createServiceClient>,
  prefix: string,
  targetId: string,
  outcome: "approved" | "rejected" | "countered",
  ctx: CascadeContext & { viewer: { userId: string; userType: string | null | undefined } },
  owner: string | { agentId: string | null } | null,
  dispatch: () => Promise<CascadeOutcome>,
): Promise<CascadeOutcome> {
  const { authorizeComplianceWrite, withComplianceWrite } = await import("@/lib/auth/agent-work-oversight")
  const viewer = { userId: ctx.viewer.userId, brokerageId: ctx.brokerageId, userType: ctx.viewer.userType }
  const spec = COMPLIANCE_DECISION_STATE[prefix]
  if (prefix === "of" || !spec) {
    const r = await authorizeComplianceWrite(svc, viewer, { act: "signed_contract_change", target: { kind: "tenant" }, record: { table: "offers", id: targetId }, expectedVersion: ctx.expectedVersion, currentVersion: ctx.expectedVersion })
    return { success: false, error: r.ok ? "This decision is not a compliance write." : r.error }
  }
  const { data: row, error } = await svc.from(spec.table).select(spec.col).eq("id", targetId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (error) return { success: false, error: "The item could not be read — nothing was decided" }
  if (!row) return { success: false, error: "Not found" }
  const raw = ((row as unknown as Record<string, unknown>)[spec.col] ?? null) as unknown
  const current = spec.version ? spec.version(raw) : raw === null ? spec.fallback : String(raw)
  const noOwner = owner === null || (typeof owner === "object" && !owner.agentId)
  const w = await withComplianceWrite<CascadeOutcome>(
    svc,
    viewer,
    {
      act: "approve_campaign",
      target: noOwner ? { kind: "tenant" } : { kind: "agent_work", owner },
      record: { table: spec.table, id: targetId },
      expectedVersion: ctx.expectedVersion,
      currentVersion: current,
      reason: `approval queue decision: ${outcome}${ctx.notes?.trim() ? ` — ${ctx.notes.trim().slice(0, 300)}` : ""}`,
    },
    async () => {
      // The compare-and-set: the row is still in the state the officer saw (a self-set of that state, counted).
      let q = svc.from(spec.table).update({ [spec.col]: raw }).eq("id", targetId).eq("brokerage_id", ctx.brokerageId)
      q = raw === null ? q.is(spec.col, null) : q.eq(spec.col, raw as string | boolean)
      const cas = await q.select("id")
      if (cas.error) return { error: cas.error.message }
      const rows = ((cas.data ?? []) as unknown[]).length
      if (rows !== 1) return { rows, result: { success: false, error: "The item changed since you opened it — reload it and decide again." } }
      const out = await dispatch()
      return out.success ? { rows: 1, result: out } : { error: out.error }
    },
  )
  return w.ok ? w.result : { success: false, error: w.error }
}

/** Whose item each prefix names — the owner column and its id class (agents.id vs users.id; CLAUDE.md §3).
 *  TOMBSTONE (wave 159 round QZ pass 11, lane YF — owner ruling OI-P7-3): the newsletter (nl), blog post (bp) and podcast (pc)
 *  rows left this map, and the ad creative's (acv) owner walk left viewerMayDecide: the four marketing pieces both doors list are
 *  decided by THE ONE function, lib/kernel/approval-authority.ts decideContentPieceApproval (CONTENT_PIECE_OWNER holds their owner
 *  columns now), through APPROVALS_PAGE_KIND below. */
const APPROVAL_OWNER_BY_PREFIX: Record<string, { table: string; col: string; form: "agent" | "user" }> = {
  // em: its own door (updateEmailCampaign) decides who may decide a campaign — never this map.
  vsn: { table: "video_snippets", col: "created_by", form: "user" },
  vp: { table: "ai_video_projects", col: "agent_id", form: "agent" },
  of: { table: "offers", col: "agent_id", form: "agent" },
  pa: { table: "property_alerts", col: "agent_user_id", form: "user" },
  "": { table: "approval_items", col: "agent_id", form: "agent" },
}

/**
 * May the SESSION viewer decide this queue item? The item is read inside the tenant (not found = refused; a refused read
 * refuses), its owner crossed to the reach rule in its own id class. An item with no owner is decided only by a tenant-wide
 * seat. A marketing piece both doors list (a newsletter, blog post, podcast episode or ad creative — APPROVALS_PAGE_KIND) is
 * decided by THE ONE function, decideContentPieceApproval (owner ruling OI-P7-3): the reach rule, and to approve, the piece's
 * publishing policy (OI-P7-4). FAILS CLOSED.
 */
async function viewerMayDecide(
  svc: ReturnType<typeof createServiceClient>, prefix: string, targetId: string, ctx: CascadeContext, outcome: "approved" | "rejected" | "countered" = "approved",
): Promise<{ ok: true; owner: string | { agentId: string | null } | null } | { ok: false; error: string; policyReserved?: true }> {
  if (!ctx.viewer) return { ok: true, owner: null }
  if (!ctx.brokerageId || !ctx.viewer.userId) return { ok: false, error: "Forbidden" }
  const pieceKind = APPROVALS_PAGE_KIND[prefix]
  if (pieceKind) {
    const { decideContentPieceApproval } = await import("@/lib/kernel/approval-authority")
    const d = await decideContentPieceApproval({ brokerageId: ctx.brokerageId, viewer: ctx.viewer, kind: pieceKind, id: targetId, decision: outcome === "approved" ? "approve" : "reject", client: svc })
    return d.ok ? { ok: true, owner: d.owner } : d.policyReserved ? { ok: false, error: d.reason, policyReserved: true } : { ok: false, error: d.reason }
  }
  let owner: string | { agentId: string | null } | null = null
  const spec = APPROVAL_OWNER_BY_PREFIX[prefix]
  if (!spec) return { ok: false, error: `Unknown approval id prefix: ${prefix}` }
  const { data, error } = await svc.from(spec.table).select(spec.col).eq("id", targetId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The item could not be read — nothing was decided" }
  if (!data) return { ok: false, error: "Not found" }
  const v = ((data as unknown as Record<string, unknown>)[spec.col] as string | null) ?? null
  owner = spec.form === "agent" ? { agentId: v } : v
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const r = await assertOverseesAgentWork(svc, { userId: ctx.viewer.userId, brokerageId: ctx.brokerageId, userType: ctx.viewer.userType }, owner, "approval item")
  return r.ok ? { ok: true, owner } : { ok: false, error: r.error }
}

/** The Command Center queues whose rows this queue also decides, by their id prefix here. */
const APPROVALS_PAGE_PREFIX: Readonly<Record<string, string>> = { newsletter: "nl", blog: "bp", podcast: "pc", ad_creative: "acv" }
/** The same map read the other way: which marketing piece (decideContentPieceApproval's kind) an id prefix names. */
const APPROVALS_PAGE_KIND: Readonly<Record<string, "newsletter" | "blog" | "podcast" | "ad_creative">> = { nl: "newsletter", bp: "blog", pc: "podcast", acv: "ad_creative" }

/**
 * WHICH OF THESE ITEMS THE SESSION SEAT MAY DECIDE HERE, ON THE APPROVALS PAGE — asked, never decided (wave 159 round QZ pass 8,
 * lane VE — the review, team lead: the Command Center said "Follow only — someone else decides" for a newsletter this page lets
 * the lead decide). READ ONLY and the SAME check the approve path runs before it writes (cascade below): viewerMayDecide, which
 * for these four kinds is THE ONE function (lib/kernel/approval-authority.ts decideContentPieceApproval — owner ruling OI-P7-3):
 * the item read inside the tenant, its owner put to the one reach rule, and the piece's publishing approval (an ad creative's
 * requirePublishApprover; a newsletter's, blog post's or podcast's publication policy — OI-P7-4). Only the four kinds both doors list. A compliance officer's decision here is a recorded compliance
 * write that also needs a current grant (complianceQueueDecision), so the seat is not answered for — never counted as theirs. A
 * check that refuses or throws leaves the item out (fail closed: nothing is claimed that the door might refuse). The seat comes
 * from the caller's SESSION. At most 50 items.
 */
export async function approvalsPageDecidableIds(
  seat: { userId: string; brokerageId: string; userType: string | null | undefined },
  items: ReadonlyArray<{ id: string; queue: string }>,
): Promise<string[]> {
  if (!seat.userId || !seat.brokerageId || (await isComplianceViewer(seat.userType))) return []
  const svc = createServiceClient()
  const ctx: CascadeContext = { brokerageId: seat.brokerageId, agentScopeId: null, reviewerUserId: seat.userId, viewer: { userId: seat.userId, userType: seat.userType } }
  const out: string[] = []
  for (const it of items.slice(0, 50)) {
    const prefix = APPROVALS_PAGE_PREFIX[it.queue]
    if (!prefix || !it.id) continue
    try {
      // OI-P7-3 (lane YF): the ONE function the approve path asks (viewerMayDecide → decideContentPieceApproval) — the reach rule,
      // and for an APPROVAL the piece's publishing approval (an ad's C5 check; a newsletter's, blog post's or podcast's policy).
      const may = await viewerMayDecide(svc, prefix, it.id, ctx, "approved")
      if (!may.ok) continue
      out.push(it.id)
    } catch (e) {
      console.error("[approval-queue] approvals-page check refused:", e instanceof Error ? e.message : String(e))
    }
  }
  return out
}

/** Route an approve action to the right source table based on the prefixed id. */
export async function cascadeApprove(
  prefixedId: string,
  ctx: CascadeContext,
): Promise<CascadeOutcome> {
  return cascade(prefixedId, "approved", ctx)
}

/** Route a reject action to the right source table based on the prefixed id. */
export async function cascadeReject(
  prefixedId: string,
  ctx: CascadeContext,
): Promise<CascadeOutcome> {
  return cascade(prefixedId, "rejected", ctx)
}

async function cascade(
  prefixedId: string,
  outcome: "approved" | "rejected",
  ctx: CascadeContext,
): Promise<CascadeOutcome> {
  const svc = createServiceClient()
  const colonIdx = prefixedId.indexOf(":")
  const prefix = colonIdx > 0 ? prefixedId.slice(0, colonIdx) : ""
  const targetId = colonIdx > 0 ? prefixedId.slice(colonIdx + 1) : prefixedId

  if (!targetId) return { success: false, error: "Invalid id" }

  // A CAMPAIGN'S DECISION HAS ONE DOOR (wave 159 resume, lane 159A0b — owner ruling OC-4; lane 159A3 built the door):
  // app/actions/email-campaigns.ts updateEmailCampaign decides it — the campaign's approver by the C5 tiers and grants narrowed
  // to reach, or a compliance officer through withComplianceWrite (the CURRENT grant against this campaign, the `updated_at` the
  // officer saw, one audit row). The queue used to write email_campaigns.approval_status itself after the reach rule alone — a
  // second, laxer approval implementation (any reachable seat approved, no tier, no grant) — and decided a compliance officer's
  // approval against `approval_status` instead of the campaign's own version. TOMBSTONE: that writer (`updateApprovalStatus`,
  // used only for `em:`) is gone; its survivor is updateEmailCampaign. The session is the door's own (requireCaller), the
  // viewer here is that same seat, and a system caller with no seat decides no campaign.
  //
  // HANDED IN, NOT IMPORTED: the door is a cookie-session server action, and this module is also reached from sessionless
  // paths (the approval-push cron, through approval-sla). The two session routes that decide queue items
  // (app/api/approvals/approve|reject) hand the door in as `campaignDoor`; nothing else can, so no cron path reaches it
  // (scripts/sessionless-use-server-census.ts). Without it — any caller but those routes — a campaign is not decided here.
  if (prefix === "em") {
    if (!ctx.viewer || !ctx.campaignDoor) return { success: false, error: "A campaign's approval is decided by a signed-in approver on the approvals page, at the campaign's own door — nothing was changed." }
    const note = ctx.notes?.trim() ? ` — ${ctx.notes.trim().slice(0, 300)}` : ""
    const r = (await ctx.campaignDoor(targetId, ctx.viewer.userId, {
      approvalStatus: outcome,
      expectedVersion: ctx.expectedVersion ?? null,
      reason: `approval queue decision: ${outcome}${note}`,
    })) as { success?: unknown; error?: unknown } | null | undefined
    return r?.success === true
      ? { success: true, type: "email", targetId }
      : { success: false, error: typeof r?.error === "string" && r.error ? r.error : "The campaign decision was not saved." }
  }

  // WAVE 159 (lane 159A0b): the viewer's reach over the item's owner, BEFORE any write, release, send or delete below. For a
  // newsletter, blog post, podcast episode or ad creative it is THE ONE function (OI-P7-3), asked for THIS outcome.
  const may = await viewerMayDecide(svc, prefix, targetId, ctx, outcome)
  if (!may.ok) return { success: false, error: may.error }

  // Scope pre-check for the sources whose approve/reject rides the shared
  // canonical marketing transition (helpers scope by id only — tenancy is
  // enforced HERE, before the write).
  async function checkMarketingScope(
    kind: MarketingAssetKind,
    scopeKey: "agent_id" | null,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const table = MARKETING_TABLE_BY_KIND[kind]
    const { data: row, error: rowErr } = await svc
      .from(table)
      .select(scopeKey ? `id, brokerage_id, ${scopeKey}` : "id, brokerage_id")
      .eq("id", targetId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()
    // WAVE 159 (lane 159A0b): read inside the tenant, and a refused read refuses (it read as "Not found" by luck before).
    if (rowErr) return { ok: false, error: "The item could not be read — nothing was decided" }
    if (!row) return { ok: false, error: "Not found" }
    const r = row as unknown as Record<string, unknown>
    if (r.brokerage_id !== ctx.brokerageId) return { ok: false, error: "Forbidden" }
    if (scopeKey && ctx.agentScopeId && r[scopeKey] && r[scopeKey] !== ctx.agentScopeId) {
      return { ok: false, error: "Forbidden" }
    }
    return { ok: true }
  }

  async function marketingCascade(
    kind: MarketingAssetKind,
    type: ApprovalSource,
    scopeKey: "agent_id" | null,
  ): Promise<CascadeOutcome> {
    const scope = await checkMarketingScope(kind, scopeKey)
    if (!scope.ok) return { success: false, error: scope.error }
    const res = outcome === "approved"
      ? await applyMarketingAssetApproval(kind, targetId, ctx.reviewerUserId ? { userId: ctx.reviewerUserId } : null)
      : await applyMarketingAssetRejection(kind, targetId, ctx.notes?.trim() || "Rejected in approvals queue")
    if (!res.ok) return { success: false, error: res.error }
    return { success: true, type, targetId }
  }

  // The item's own canonical transition, by prefix — the same for every seat (a compliance officer reaches it only after the
  // recorded compliance write above has authorized, audited and version-checked the decision).
  async function dispatch(): Promise<CascadeOutcome> {
  switch (prefix) {
    case "nl":
      // Canonical newsletter transition — approve also schedules the send
      // (the publish cron only ships status='scheduled' with a send_date).
      // newsletter_campaigns.agent_id is agents.id — scope applies.
      return marketingCascade("newsletter", "newsletter", "agent_id")
    // "em" never reaches here: a campaign is decided by its own door above (updateEmailCampaign).
    case "acv": {
      // ad_creative_variations doesn't have agent_id. CONTRACT C5 (wave 146, lane 146E — owner ruling 9): an APPROVAL is
      // decided by the real authority hierarchy (lib/kernel/approval-authority.ts) — the campaign's owner, their team lead
      // / the brokerage as oversight, the brokerage only where policy or a recorded legal requirement requires it. Before
      // this, any seat in the brokerage could approve any ad creative. A rejection stays brokerage-scoped (it publishes nothing).
      // A SEAT's approval was decided above by THE ONE function (viewerMayDecide → decideContentPieceApproval, which asks this same
      // publish check — OI-P7-3). A caller with no seat (a system caller) still answers to it here, before the write.
      if (outcome === "approved" && !ctx.viewer) {
        const { requirePublishApprover } = await import("@/lib/kernel/approval-authority")
        const authority = await requirePublishApprover({ brokerageId: ctx.brokerageId, assetKind: "ad_creative", assetTable: "ad_creative_variations", assetId: targetId, approverUserId: ctx.reviewerUserId, client: svc })
        if (!authority.ok) return { success: false, error: authority.reason }
      }
      const { error } = await svc
        .from("ad_creative_variations")
        .update({
          approval_status: outcome,
          updated_at: new Date().toISOString(),
        })
        .eq("id", targetId)
        .eq("brokerage_id", ctx.brokerageId)
      if (error) return { success: false, error: error.message }
      return { success: true, type: "ad_creative", targetId }
    }
    case "vsn": {
      // video_snippets uses created_by for scope (no agent_id), no updated_at.
      let q = svc
        .from("video_snippets")
        .update({ approval_status: outcome })
        .eq("id", targetId)
        .eq("brokerage_id", ctx.brokerageId)
      if (ctx.agentScopeId) q = q.eq("created_by", ctx.agentScopeId)
      const { error } = await q
      if (error) return { success: false, error: error.message }
      return { success: true, type: "video_snippet", targetId }
    }
    case "bp":
      // Canonical blog transition — approve advances BOTH ladders
      // (approval_status + publish_status) so neither review queue re-shows
      // it and the cadence cron can publish; reject drops both to rejected.
      // blog_posts.agent_user_id is users.id while the agent scope key is
      // agents.id (id-class mismatch) — blogs list + action brokerage-wide,
      // matching the aggregate view above.
      return marketingCascade("blog", "blog", null)
    case "pc":
      // Podcast episode release — canonical transition (approve also defaults
      // publish_channels to everything the brokerage has enabled, else the
      // distributor would have nothing to ship to). podcast_episodes.agent_id
      // is agents.id since m366 — the same scope key as newsletters/videos.
      return marketingCascade("podcast", "podcast", "agent_id")
    case "vp":
      // Commissioned video render release — canonical transition; the publish
      // rail (publishVideo) refuses anything not 'approved'.
      // ai_video_projects.agent_id is agents.id — scope applies.
      return marketingCascade("video", "video", "agent_id")
    case "of": {
      // Inbound offer DEAL DECISION — REUSE the canonical /offers kernel
      // commands: approve = acceptOffer (declines competing open offers,
      // advances a linked transaction to under_contract, emits
      // OFFER_OS_ACCEPTED); reject = rejectOffer (notes carry the reason,
      // emits OFFER_OS_REJECTED). The counter lane lives in
      // cascadeCounterOffer (same guard, kernel issueCounterOffer).
      const guard = await loadInboundOfferForDecision(svc, targetId, ctx)
      if (!guard.ok) return { success: false, error: guard.error }
      const { acceptOffer, rejectOffer } = await import("@/lib/kernel/offers")
      const res = outcome === "approved"
        ? await acceptOffer({ offerId: targetId, agentId: ctx.reviewerUserId, brokerageId: ctx.brokerageId })
        : await rejectOffer({ offerId: targetId, agentId: ctx.reviewerUserId, brokerageId: ctx.brokerageId, reason: ctx.notes })
      if (!res.success) return { success: false, error: res.error ?? "Offer action failed" }
      return { success: true, type: "offer", targetId }
    }
    case "pa": {
      // SPOKEN/WRITTEN CRITERIA alert proposal. Approve = activate (resume
      // semantics: is_active true, paused_* cleared — which removes the
      // [VOICE_PROPOSAL]/[TEXT_PROPOSAL] marker so the row can never re-enter
      // the queue) + run the first search, exactly like resumePropertyAlert.
      // Reject = DELETE the proposal — it never ran, there is nothing to
      // keep. Both are pinned to the two conversation sources
      // ('voice_conversation' from calls, 'text_conversation' from inbound
      // email/SMS) + is_active=false so this route can never touch a live or
      // agent-created alert.
      if (outcome === "approved") {
        const { data, error } = await svc
          .from("property_alerts")
          .update({ is_active: true, paused_by: null, paused_reason: null, updated_at: new Date().toISOString() })
          .eq("id", targetId)
          .eq("brokerage_id", ctx.brokerageId)
          .in("source", ["voice_conversation", "text_conversation"])
          .eq("is_active", false)
          .select("id")
          .maybeSingle()
        if (error) return { success: false, error: error.message }
        if (!data) return { success: false, error: "Not a pending alert proposal" }
        try {
          const { runAlert } = await import("@/lib/property-alerts/alert-engine")
          await runAlert(targetId) // first search fires on approval; failure doesn't undo it
        } catch { /* alert is active; the alert cron picks it up */ }
        return { success: true, type: "property_alert", targetId }
      }
      const { error } = await svc
        .from("property_alerts")
        .delete()
        .eq("id", targetId)
        .eq("brokerage_id", ctx.brokerageId)
        .in("source", ["voice_conversation", "text_conversation"])
        .eq("is_active", false)
      if (error) return { success: false, error: error.message }
      return { success: true, type: "property_alert", targetId }
    }
    case "": {
      // Bare uuid — legacy approval_items row.
      // CONTRACT C2 + C5 (wave 146, lane 146E): an AI-requested ad re-engagement audience (item_type
      // ad_audience_reengagement) is decided only by a permitted approver of that audience, and an approval moves the
      // draft audience to 'approved' (the state the audience sync reads) — lib/ads/audience-reengagement.ts.
      const { settleReengagementFromQueue } = await import("@/lib/ads/audience-reengagement")
      const before = await settleReengagementFromQueue(svc, { brokerageId: ctx.brokerageId, approvalItemId: targetId, outcome, reviewerUserId: ctx.reviewerUserId, phase: "before" })
      if (!before.ok) return { success: false, error: before.error }
      let q = svc
        .from("approval_items")
        .update({
          status: outcome,
          reviewed_by: ctx.reviewerUserId,
          reviewed_at: new Date().toISOString(),
          review_notes: ctx.notes ?? null,
        })
        .eq("id", targetId)
        .eq("brokerage_id", ctx.brokerageId)
      if (ctx.agentScopeId) q = q.eq("agent_id", ctx.agentScopeId)
      const { error } = await q
      if (error) return { success: false, error: error.message }
      if (before.applies) {
        const after = await settleReengagementFromQueue(svc, { brokerageId: ctx.brokerageId, approvalItemId: targetId, outcome, reviewerUserId: ctx.reviewerUserId, phase: "after" })
        if (!after.ok) return { success: false, error: `decision recorded, but ${after.error}` }
      }
      return { success: true, type: "legacy", targetId }
    }
    default:
      return { success: false, error: `Unknown approval id prefix: ${prefix}` }
  }
  }

  // WAVE 159 RESUME (owner ruling OC-4): a compliance officer approves or rejects campaign items within their GRANTED scope,
  // through the one recorded, version-checked compliance write (complianceQueueDecision) — never on the reach rule's
  // tenant-wide read admission alone. A deal decision (offer) is reserved to the actual parties.
  if (ctx.viewer && (await isComplianceViewer(ctx.viewer.userType))) {
    return complianceQueueDecision(svc, prefix, targetId, outcome, { ...ctx, viewer: ctx.viewer }, may.owner, dispatch)
  }
  return dispatch()
}

// ─── Offer decision guard + COUNTER lane ─────────────────────────────────────

/**
 * Load + guard an offer for a queue decision. Enforces, in order:
 *   - tenant + agent scope (offers.agent_id is agents.id — the newsletter
 *     scope key class)
 *   - INBOUND only: listing_id set (the offer is ON our seller listing —
 *     outside/buyer-side offers with property_address await the OTHER side)
 *     and not a counter row (every counter is OUR side's and awaits the buyer)
 *   - still awaiting a decision (status pending/submitted) — idempotence, so
 *     a double-click or a raced /offers action can't re-run a transition.
 */
async function loadInboundOfferForDecision(
  svc: ReturnType<typeof createServiceClient>,
  targetId: string,
  ctx: CascadeContext,
): Promise<
  | { ok: true; offer: { id: string; agent_id: string | null } }
  | { ok: false; error: string }
> {
  const { data: offer, error: offerErr } = await svc
    .from("offers")
    .select("id, brokerage_id, agent_id, status, listing_id, offer_type")
    .eq("id", targetId)
    .eq("brokerage_id", ctx.brokerageId)
    .maybeSingle()
  if (offerErr) return { ok: false, error: "The offer could not be read — nothing was decided" }
  if (!offer) return { ok: false, error: "Not found" }
  if (offer.brokerage_id !== ctx.brokerageId) return { ok: false, error: "Forbidden" }
  if (ctx.agentScopeId && offer.agent_id && offer.agent_id !== ctx.agentScopeId) {
    return { ok: false, error: "Forbidden" }
  }
  if (!offer.listing_id) {
    return { ok: false, error: "This is our buyer's offer on an outside property — the other side responds; nothing to decide here" }
  }
  if (offer.offer_type === "counter") {
    return { ok: false, error: "This is our counter — it awaits the buyer's response" }
  }
  if (offer.status !== "pending" && offer.status !== "submitted") {
    return { ok: false, error: "Offer is no longer awaiting a decision" }
  }
  return { ok: true, offer: { id: offer.id as string, agent_id: (offer.agent_id as string | null) ?? null } }
}

/**
 * COUNTER lane — routes a queue counter action to the REAL kernel command,
 * issueCounterOffer (the same canonical creator the /offers surfaces delegate
 * to — see app/actions/buyer-offer/record-seller-signed-counter.ts; the
 * seller counter slide-over idiom supplies price + optional notes/terms).
 * Never forks the transition: the kernel command creates the counter row
 * (offer_type='counter', parent_offer_id, round+1), marks the parent
 * status='countered' + has_counter=true, and emits OFFER_OS_COUNTERED.
 * Valid ONLY for of:-prefixed queue ids — marketing content has no counter
 * semantics.
 */
export async function cascadeCounterOffer(
  prefixedId: string,
  ctx: CascadeContext,
  terms: { counterPrice: number; closingDate?: string; notes?: string },
): Promise<CascadeOutcome> {
  const svc = createServiceClient()
  const colonIdx = prefixedId.indexOf(":")
  const prefix = colonIdx > 0 ? prefixedId.slice(0, colonIdx) : ""
  const targetId = colonIdx > 0 ? prefixedId.slice(colonIdx + 1) : ""

  if (prefix !== "of" || !targetId) {
    return { success: false, error: "Counter is only available for offer items" }
  }
  if (!Number.isFinite(terms.counterPrice) || terms.counterPrice <= 0) {
    return { success: false, error: "Counter price must be a positive number" }
  }
  // WAVE 159 (lane 159A0b): the viewer's reach over the offer's agent, BEFORE the counter is issued.
  const may = await viewerMayDecide(svc, prefix, targetId, ctx)
  if (!may.ok) return { success: false, error: may.error }
  // OC-4: a counter is a deal decision — reserved to the actual parties; a compliance officer is refused it by name.
  if (ctx.viewer && (await isComplianceViewer(ctx.viewer.userType))) {
    return complianceQueueDecision(svc, prefix, targetId, "countered", { ...ctx, viewer: ctx.viewer }, may.owner, async () => ({ success: false, error: "not reached" }))
  }

  const guard = await loadInboundOfferForDecision(svc, targetId, ctx)
  if (!guard.ok) return { success: false, error: guard.error }

  const { issueCounterOffer } = await import("@/lib/kernel/offers")
  const res = await issueCounterOffer({
    offerId: targetId,
    // agents.id for the counter row — the offer's own agent when set, else
    // the reviewer (same fallback idiom as record-seller-signed-counter).
    agentId: guard.offer.agent_id ?? ctx.reviewerUserId,
    brokerageId: ctx.brokerageId,
    counterPrice: terms.counterPrice,
    closingDate: terms.closingDate,
    notes: terms.notes ?? ctx.notes,
  })
  if (!res.success || !res.data) {
    return { success: false, error: res.error ?? "Counter failed" }
  }
  return { success: true, type: "offer", targetId }
}
