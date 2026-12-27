/**
 * lib/kernel/approval-sources.ts
 *
 * Wave 40 — the CONTENT-APPROVAL SOURCE REGISTRY. Every customer-facing content
 * type that needs a human RELEASE before it ships (social posts incl. GBP, email
 * newsletters, direct-mail campaigns) is declared here ONCE: how to find its
 * pending rows, how to render the finished creative for review, and how to
 * approve / reject. The Command Center loads them all into one governed surface,
 * so there is no second approval dashboard to drift from.
 *
 * No new state — each source reuses its native column (social_posts /
 * newsletter_campaigns.approval_status, direct_mail_campaigns.status lifecycle).
 * The send/publish crons already gate on the approved value, so a pending row
 * physically cannot reach a consumer.
 *
 * Governance: managers PRODUCE autonomously; a human RELEASES. Adding a new
 * surface = adding one entry here + a preview in the Command Center client.
 */
import { createServiceClient } from "@/lib/supabase/service"
import { applyTenantScope, type TenantScope } from "@/lib/kernel/tenant-scope"
import { evaluateApprovalSla, type ApprovalSlaLevel } from "./approval-sla"
import {
  BLOG_PENDING_PUBLISH_STATUSES,
  BLOG_REJECTED_PUBLISH_STATUS,
  NEWSLETTER_PENDING_APPROVAL_STATUSES,
  AD_CREATIVE_PENDING_APPROVAL_STATUSES,
  DIRECT_MAIL_PENDING_APPROVAL_STATUS,
  SOCIAL_POST_PENDING_APPROVAL_STATUS,
  PODCAST_PENDING_STATUS,
  PODCAST_PENDING_APPROVAL_STATUS,
} from "./approval-pending"
import { newsletterReadableBody, newsletterReadingText } from "./newsletter/section-types"
import { CONTENT_PIECE_KINDS, type ContentPieceKind } from "@/lib/kernel/approval-authority"

type Svc = ReturnType<typeof createServiceClient>

// TOMBSTONE (wave 159 round QZ pass 11, lane YF — OI-P7-9): NEWSLETTER_READING_CAP moved, with the one hold rule it feeds, to
// lib/kernel/newsletter/section-types.ts (NEWSLETTER_READING_CAP · newsletterReadableBody · newsletterUnreadHold), so the card and
// the approve transition read one cap.

export type ContentQueue = "social" | "newsletter" | "direct_mail" | "ad_creative" | "predictive_listing" | "transaction_task" | "transaction_smart_task" | "agent_followup" | "blog" | "podcast"

/** Mirrors CommandCenterAction (kept structural to avoid a circular import). */
export interface ContentApprovalAction {
  id:          string
  queue:       ContentQueue
  brokerageId: string
  actionType:  string
  rationale:   string | null
  actionInput: Record<string, unknown>
  status:      string
  proposedAt:  string | null
  ageHours:    number
  slaLevel:    ApprovalSlaLevel
}

interface ContentSource {
  queue:     ContentQueue
  table:     "social_posts" | "newsletter_campaigns" | "direct_mail_campaigns" | "ad_creative_variations" | "predictive_listing_actions" | "transaction_pending_actions" | "transaction_tasks" | "ai_autopilot_actions" | "blog_posts" | "podcast_episodes"
  select:    string
  /** Apply the "awaiting a human" filter for this table. */
  pending:   (q: any) => any
  /** Map a pending row → the unified action contract (incl. finished-creative preview). */
  toAction:  (row: any, now: Date) => ContentApprovalAction
  /** Patch that RELEASES the item (the send/publish cron then ships it). */
  approve:   (userId: string) => Record<string, unknown>
  /** Guard the approve write to the still-pending row (idempotent, no double-release). */
  approveGuard: (q: any) => any
  /** Patch that REJECTS the item (held out of every send query). */
  reject:    (userId: string) => Record<string, unknown>
}

const nowIso = () => new Date().toISOString()

export const CONTENT_SOURCES: Record<ContentQueue, ContentSource> = {
  // ── Social posts (incl. the agent's avatar/listing reels + GBP auto-posts) ──
  social: {
    queue: "social",
    table: "social_posts",
    select: "id, brokerage_id, content, media_urls, hashtags, platform, post_type, scheduled_for, listing_id, ai_generated, created_at",
    pending: (q) => q.eq("approval_status", SOCIAL_POST_PENDING_APPROVAL_STATUS).not("status", "in", "(published,cancelled,failed)"),
    toAction: (s, now) => {
      const sla = evaluateApprovalSla(s.created_at ?? null, now, { deadlineIso: (s.scheduled_for as string | null) ?? null })
      const platform = String(s.platform ?? "social")
      return {
        id: s.id, queue: "social", brokerageId: s.brokerage_id, actionType: "approve_social_post",
        rationale: `${s.ai_generated ? "AI-drafted" : "Drafted"} ${platform === "all" ? "multi-platform" : platform} post${s.listing_id ? " for a listing" : ""} — review its image and caption before it posts to a public feed.`,
        actionInput: {
          content: s.content ?? null, media_urls: Array.isArray(s.media_urls) ? s.media_urls : [],
          hashtags: Array.isArray(s.hashtags) ? s.hashtags : [], platform, post_type: s.post_type ?? null,
          scheduled_for: s.scheduled_for ?? null, listing_id: s.listing_id ?? null, ai_generated: !!s.ai_generated,
        },
        status: "proposed", proposedAt: s.created_at ?? null, ageHours: sla.ageHours, slaLevel: sla.level,
      }
    },
    approve: (userId) => ({ approval_status: "approved", approved_by: userId, approved_at: nowIso(), updated_at: nowIso() }),
    approveGuard: (q) => q.eq("approval_status", SOCIAL_POST_PENDING_APPROVAL_STATUS),
    reject: () => ({ approval_status: "rejected", status: "cancelled", error_message: "Rejected in Command Center", updated_at: nowIso() }),
  },

  // ── Email newsletters ──────────────────────────────────────────────────────
  newsletter: {
    queue: "newsletter",
    table: "newsletter_campaigns",
    select: "id, brokerage_id, campaign_name, subject_line, content, send_date, is_ai_generated, status, created_at",
    pending: (q) => q.in("approval_status", [...NEWSLETTER_PENDING_APPROVAL_STATUSES]).not("status", "in", "(sent,sending)"),
    toAction: (n, now) => {
      const sla = evaluateApprovalSla(n.created_at ?? null, now, { deadlineIso: (n.send_date as string | null) ?? null })
      const body = String(n.content ?? "")
      // THE WHOLE ISSUE, READABLE (wave 159 round QZ pass 8, lane VE — the review: the card asked the approver to review the body
      // and showed only the subject; a stored issue is a JSON section list, which the 1,200-character `content_preview` cut
      // mid-JSON). `body_text` is the issue as a person reads it (newsletterReadingText, capped by newsletterReadableBody), from the content
      // this read already loads; the card shows an excerpt and the whole of it on request. Past NEWSLETTER_READING_CAP it is cut and flagged, and
      // the card holds Approve — nothing is approved unread. `content_preview` is unchanged: it is what the Fair Housing
      // pre-flight reads (lib/kernel/command-center.ts COPY_KEYS) and what the registry simulator pins.
      const reading = newsletterReadableBody(newsletterReadingText(n.content))
      return {
        id: n.id, queue: "newsletter", brokerageId: n.brokerage_id, actionType: "approve_newsletter",
        rationale: `${n.is_ai_generated ? "AI-drafted" : "Drafted"} newsletter "${n.campaign_name ?? n.subject_line ?? "Untitled"}" — review its subject line and text before it emails your subscribers.`,
        actionInput: {
          campaign_name: n.campaign_name ?? null, subject_line: n.subject_line ?? null,
          content_preview: body.length > 1200 ? body.slice(0, 1200) + "…" : body,
          body_text: reading.text, body_truncated: !reading.whole,
          send_date: n.send_date ?? null, is_ai_generated: !!n.is_ai_generated,
        },
        status: "proposed", proposedAt: n.created_at ?? null, ageHours: sla.ageHours, slaLevel: sla.level,
      }
    },
    approve: () => ({ approval_status: "approved" }),
    approveGuard: (q) => q.in("approval_status", [...NEWSLETTER_PENDING_APPROVAL_STATUSES]),
    reject: () => ({ approval_status: "rejected" }),
  },

  // ── Direct-mail campaigns (one approval per campaign, not per piece) ─────────
  direct_mail: {
    queue: "direct_mail",
    table: "direct_mail_campaigns",
    select: "id, brokerage_id, campaign_name, copy_text, design_url, piece_type, quantity, target_audience, mailing_date, is_ai_generated, status, created_at",
    pending: (q) => q.eq("status", "planning").eq("approval_status", DIRECT_MAIL_PENDING_APPROVAL_STATUS),
    toAction: (d, now) => {
      const sla = evaluateApprovalSla(d.created_at ?? null, now, { deadlineIso: (d.mailing_date as string | null) ?? null })
      return {
        id: d.id, queue: "direct_mail", brokerageId: d.brokerage_id, actionType: "approve_direct_mail",
        rationale: `${d.is_ai_generated ? "AI-drafted" : "Drafted"} ${d.piece_type ?? "mail"} campaign "${d.campaign_name ?? "Untitled"}"${d.quantity ? ` (${d.quantity} pieces)` : ""} — review its design and text before it prints and mails.`,
        actionInput: {
          campaign_name: d.campaign_name ?? null, copy_text: d.copy_text ?? null, design_url: d.design_url ?? null,
          piece_type: d.piece_type ?? null, quantity: d.quantity ?? null, target_audience: d.target_audience ?? null,
          mailing_date: d.mailing_date ?? null, is_ai_generated: !!d.is_ai_generated,
        },
        status: "proposed", proposedAt: d.created_at ?? null, ageHours: sla.ageHours, slaLevel: sla.level,
      }
    },
    approve: () => ({ status: "approved", approval_status: "approved" }),
    approveGuard: (q) => q.eq("status", "planning"),
    reject: () => ({ approval_status: "rejected" }),
  },

  // ── Paid-ad creatives (review the headline/copy/CTA before any spend) ───────
  ad_creative: {
    queue: "ad_creative",
    table: "ad_creative_variations",
    select: "id, brokerage_id, ad_campaign_id, variation_name, headline, primary_text, description, call_to_action, media_asset_url, destination_url, created_at",
    pending: (q) => q.in("approval_status", [...AD_CREATIVE_PENDING_APPROVAL_STATUSES]),
    toAction: (c, now) => {
      const sla = evaluateApprovalSla(c.created_at ?? null, now)
      return {
        id: c.id, queue: "ad_creative", brokerageId: c.brokerage_id, actionType: "approve_ad_creative",
        // round QZ (lane FR-B): named by its HEADLINE, as the studio's catalog names it (one name per creative on every screen)
        // PLAIN WORDS (wave 159 round QZ pass 9f, lane WH — the review, owner: "headline + copy + CTA" on the decision card). The
        // card shows this sentence to a person; every source's rationale says what to review in words ("button", not "CTA").
        rationale: `Paid-ad creative "${c.headline ?? c.variation_name ?? "Untitled"}" — review its headline, text and button before it can run as a paid ad.`,
        actionInput: {
          ad_campaign_id: c.ad_campaign_id ?? null, variation_name: c.variation_name ?? null,
          headline: c.headline ?? null, primary_text: c.primary_text ?? null, description: c.description ?? null,
          call_to_action: c.call_to_action ?? null, media_asset_url: c.media_asset_url ?? null, destination_url: c.destination_url ?? null,
        },
        status: "proposed", proposedAt: c.created_at ?? null, ageHours: sla.ageHours, slaLevel: sla.level,
      }
    },
    approve: () => ({ approval_status: "approved" }),
    approveGuard: (q) => q.in("approval_status", [...AD_CREATIVE_PENDING_APPROVAL_STATUSES]),
    reject: () => ({ approval_status: "rejected" }),
  },

  // ── Predictive-seller auto-touch (PLS) — surfaced into the ONE Command Center.
  // Distinct subsystem (system-generated likely-to-list outreach), but its review
  // belongs on the same surface as every other client-facing approval. Approve →
  // 'queued' (the predictive-listing send cron ships it under compliance);
  // reject → 'cancelled'. (Its own card UI still works; this unifies the review.)
  predictive_listing: {
    queue: "predictive_listing",
    table: "predictive_listing_actions",
    select: "id, brokerage_id, contact_id, action_type, channel, triggering_pls_score, message_subject, message_body, scheduled_send_at, status, created_at",
    pending: (q) => q.eq("status", "pending_review"),
    toAction: (r, now) => {
      const sla = evaluateApprovalSla(r.created_at ?? null, now, { deadlineIso: (r.scheduled_send_at as string | null) ?? null })
      return {
        id: r.id, queue: "predictive_listing", brokerageId: r.brokerage_id, actionType: "approve_predictive_touch",
        // Plain words (lane WH): the score is predictive_listing_scores' rollup — how likely the owner is to list — named so; a row
        // without one says nothing ("PLS ?" did).
        rationale: `Predicted-seller ${r.channel ?? "outreach"}${r.triggering_pls_score != null ? ` (likely-to-list score ${r.triggering_pls_score})` : ""} — review before it reaches the homeowner.`,
        actionInput: {
          contact_id: r.contact_id ?? null, channel: r.channel ?? null, pls_score: r.triggering_pls_score ?? null,
          subject: r.message_subject ?? null, body: r.message_body ?? null, scheduled_send_at: r.scheduled_send_at ?? null,
        },
        status: "proposed", proposedAt: r.created_at ?? null, ageHours: sla.ageHours, slaLevel: sla.level,
      }
    },
    approve: (userId) => ({ status: "queued", reviewed_by_user_id: userId, reviewed_at: nowIso() }),
    approveGuard: (q) => q.eq("status", "pending_review"),
    reject: (userId) => ({ status: "cancelled", cancelled_by_user_id: userId, cancelled_at: nowIso(), cancel_reason: "rejected in Command Center" }),
  },

  // ── Transaction AT-RISK alerts (closing-orchestration cron) — table
  // `transaction_pending_actions`. System-detected deal risks (appraisal not
  // ordered, deadline closing). Approve = "Resolved"; reject = "Dismiss".
  // NOTE: distinct from `transaction_smart_task` below (the agent to-do list,
  // table `transaction_tasks`) — kept separate by design; orthogonal subsystems.
  transaction_task: {
    queue: "transaction_task",
    table: "transaction_pending_actions",
    select: "id, brokerage_id, transaction_id, action_type, severity, due_date, headline, detail, suggested_recipient, status, created_at",
    pending: (q) => q.eq("status", "open"),
    toAction: (r, now) => {
      const sla = evaluateApprovalSla(r.created_at ?? null, now, { deadlineIso: (r.due_date as string | null) ?? null })
      // Severity drives urgency too — urgent/high escalate immediately.
      const level = (r.severity === "urgent" || r.severity === "high") ? "breached" : sla.level
      return {
        id: r.id, queue: "transaction_task", brokerageId: r.brokerage_id, actionType: "resolve_transaction_task",
        rationale: `${r.headline ?? r.action_type ?? "Deal task"}${r.severity ? ` · ${r.severity}` : ""} — at-risk item on a transaction.`,
        actionInput: {
          transaction_id: r.transaction_id ?? null, action_type: r.action_type ?? null, severity: r.severity ?? null,
          headline: r.headline ?? null, detail: r.detail ?? null, suggested_recipient: r.suggested_recipient ?? null, due_date: r.due_date ?? null,
        },
        status: "proposed", proposedAt: r.created_at ?? null, ageHours: sla.ageHours, slaLevel: level as ApprovalSlaLevel,
      }
    },
    approve: (userId) => ({ status: "resolved", resolved_by: userId, resolved_at: nowIso() }),
    approveGuard: (q) => q.eq("status", "open"),
    reject: (userId) => ({ status: "dismissed", resolved_by: userId, resolved_at: nowIso() }),
  },

  // ── Transaction SMART TASKS (deal to-do list) — table `transaction_tasks`.
  // The human-agent to-do list: stage-templated + AI-suggested + contract-review
  // tasks an agent works through a deal. Surfaced here so the ONE Command Center
  // is the single place an agent sees their open deal work, alongside the at-risk
  // alerts above. Approve = "Done" (→ completed); reject = "Cancel" (→ cancelled).
  // Its native UIs (transaction detail, coordinator panel, /overdue) still work —
  // this unifies the action surface, it does not replace them.
  transaction_smart_task: {
    queue: "transaction_smart_task",
    table: "transaction_tasks",
    select: "id, brokerage_id, transaction_id, title, description, priority, category, due_date, assigned_to, ai_generated, status, created_at",
    pending: (q) => q.eq("status", "pending"),
    toAction: (r, now) => {
      const sla = evaluateApprovalSla(r.created_at ?? null, now, { deadlineIso: (r.due_date as string | null) ?? null })
      // Priority escalates urgency: critical/high jump the queue.
      const level = (r.priority === "critical" || r.priority === "high") ? "breached" : sla.level
      return {
        id: r.id, queue: "transaction_smart_task", brokerageId: r.brokerage_id, actionType: "complete_transaction_task",
        rationale: `${r.title ?? "Deal task"}${r.priority ? ` · ${r.priority}` : ""}${r.ai_generated ? " · AI-suggested" : ""} — open to-do on a transaction.`,
        actionInput: {
          transaction_id: r.transaction_id ?? null, title: r.title ?? null, description: r.description ?? null,
          priority: r.priority ?? null, category: r.category ?? null, due_date: r.due_date ?? null,
          assigned_to: r.assigned_to ?? null, ai_generated: !!r.ai_generated,
        },
        status: "proposed", proposedAt: r.created_at ?? null, ageHours: sla.ageHours, slaLevel: level as ApprovalSlaLevel,
      }
    },
    approve: (userId) => ({ status: "completed", completed_by: userId, completed_at: nowIso(), updated_at: nowIso() }),
    approveGuard: (q) => q.eq("status", "pending"),
    reject: () => ({ status: "cancelled", updated_at: nowIso() }),
  },

  // ── Autopilot follow-ups (open-house etc.) — surfaced as a follow-up task queue.
  // Internal reminders that previously had NO UI. Approve = "Done", reject = "Skip".
  agent_followup: {
    queue: "agent_followup",
    table: "ai_autopilot_actions",
    select: "id, brokerage_id, entity_type, entity_id, action_type, title, description, priority, scheduled_for, status, created_at",
    pending: (q) => q.eq("status", "pending"),
    toAction: (r, now) => {
      const sla = evaluateApprovalSla(r.created_at ?? null, now, { deadlineIso: (r.scheduled_for as string | null) ?? null })
      return {
        id: r.id, queue: "agent_followup", brokerageId: r.brokerage_id, actionType: "complete_followup",
        rationale: `${r.title ?? r.action_type ?? "Follow-up"} — a scheduled follow-up reminder.`,
        actionInput: {
          title: r.title ?? null, description: r.description ?? null, action_type: r.action_type ?? null,
          priority: r.priority ?? null, scheduled_for: r.scheduled_for ?? null, entity_type: r.entity_type ?? null,
        },
        status: "proposed", proposedAt: r.created_at ?? null, ageHours: sla.ageHours, slaLevel: sla.level,
      }
    },
    approve: () => ({ status: "executed", executed_at: nowIso() }),
    approveGuard: (q) => q.eq("status", "pending"),
    reject: () => ({ status: "skipped", executed_at: nowIso() }),
  },

  // ── Blog posts — auto-drafted SEO content, deliverable-gated before publish.
  // The publish cron only ships publish_status='approved', so a draft can't go live.
  blog: {
    queue: "blog",
    table: "blog_posts",
    // Canonical: the stagers write publish_status='draft' — the prior 'pending_review'-only filter matched none of them, so B's
    // blog source was dark AND its approve-guard could never fire. Lane YM (wave 159 round QZ pass 11): the bench and the
    // editor's "submit for review" write 'pending_review', so both filters admit BOTH spellings (BLOG_PENDING_PUBLISH_STATUSES).
    select: "id, brokerage_id, title, slug, excerpt, content, featured_image_url, publish_status, created_at",
    pending: (q) => q.in("publish_status", [...BLOG_PENDING_PUBLISH_STATUSES]),
    toAction: (b, now) => {
      const sla = evaluateApprovalSla(b.created_at ?? null, now)
      const body = String(b.content ?? b.excerpt ?? "")
      return {
        id: b.id, queue: "blog", brokerageId: b.brokerage_id, actionType: "approve_blog_post",
        rationale: `Blog post "${b.title ?? "Untitled"}" — review the copy before it publishes to your site.`,
        actionInput: { title: b.title ?? null, excerpt: b.excerpt ?? null, content_preview: body.length > 1200 ? body.slice(0, 1200) + "…" : body, featured_image_url: b.featured_image_url ?? null },
        status: "proposed", proposedAt: b.created_at ?? null, ageHours: sla.ageHours, slaLevel: sla.level,
      }
    },
    approve: () => ({ publish_status: "approved" }),
    approveGuard: (q) => q.in("publish_status", [...BLOG_PENDING_PUBLISH_STATUSES]),
    // ONE REJECTION SPELLING (wave 159 round QZ pass 11, lane YN — §6). TOMBSTONE: this patch wrote publish_status 'archived', a
    // second spelling of the canonical rejection. It was UNREACHABLE: rejectContentSource (below) returns through the canonical
    // transition for every MARKETING_ASSET_QUEUES queue — blog included — before it reaches `src.reject`, so no Command Center
    // rejection ever wrote it. Survivor: lib/kernel/approval-queue-aggregator.ts:280 applyMarketingAssetRejection (publish_status
    // BLOG_REJECTED_PUBLISH_STATUS). The member stays only because ContentSource requires one, and it now names the same value.
    reject: () => ({ publish_status: BLOG_REJECTED_PUBLISH_STATUS }),
  },

  // ── Podcast episodes — generated, then deliverable-gated before distribution.
  // Canonical: the auto-producer stages status='completed' + approval_status=
  // 'pending_review'; the distributor ships status='completed' AND approval_status
  // ='approved'. So the REVIEW gate is approval_status (NOT status). The prior
  // filter (status='completed') matched approved+un-approved alike, and the prior
  // approve (status='scheduled') stranded the episode — it never set approval_status
  // ='approved' and set a status the distributor ignores. Approve/reject now DELEGATE
  // to the ONE canonical marketing transition (see approveContentSource) which sets
  // approval_status + defaults publish_channels; the patches below are the
  // column-correct fallback (approval_status-based, never the status column).
  podcast: {
    queue: "podcast",
    table: "podcast_episodes",
    select: "id, brokerage_id, title, description, audio_url, status, approval_status, created_at",
    pending: (q) => q.eq("status", PODCAST_PENDING_STATUS).eq("approval_status", PODCAST_PENDING_APPROVAL_STATUS),
    toAction: (p, now) => {
      const sla = evaluateApprovalSla(p.created_at ?? null, now)
      return {
        id: p.id, queue: "podcast", brokerageId: p.brokerage_id, actionType: "approve_podcast_episode",
        rationale: `Podcast episode "${p.title ?? "Untitled"}" is generated — review it before it goes out to the podcast apps.`,
        actionInput: { title: p.title ?? null, description: p.description ?? null, audio_url: p.audio_url ?? null },
        status: "proposed", proposedAt: p.created_at ?? null, ageHours: sla.ageHours, slaLevel: sla.level,
      }
    },
    approve: () => ({ approval_status: "approved" }),
    approveGuard: (q) => q.eq("approval_status", PODCAST_PENDING_APPROVAL_STATUS),
    reject: () => ({ approval_status: "rejected" }),
  },
}

/**
 * Load every pending content-approval item across all sources into the unified
 * action contract. Brokerage-scoped when provided. Best-effort per source — one
 * source erroring never drops the others.
 */
export async function loadContentApprovalActions(
  supabase: Svc,
  // SCOPE, NOT AN OPTIONAL ID. `brokerageId?: string` used to mean "filter when I
  // happen to have one", so an absent id silently loaded every brokerage's pending
  // social posts, newsletters and direct-mail campaigns onto one Command Center —
  // on the service client, where RLS is not there to catch it. A TenantScope makes
  // the platform case something a caller writes down.
  // `owners` (wave 159 round QZ, lane FR-A): a team / office / agent scope's own agents (agents.id + users.id). Given, each
  // table is cut by its owner column (CONTENT_OWNER — the column the decision door's gate reads), and a table whose items carry
  // no agent or user owner (social, ad creatives, a deal's smart task) contributes nothing: an unowned item is the tenant-wide
  // seat's (fail closed). Absent: every pending item in the tenant scope, exactly as before.
  params: { scope: TenantScope; limit: number; now: Date; owners?: { agentIds: readonly string[]; userIds: readonly string[] } | null },
): Promise<ContentApprovalAction[]> {
  const sources = Object.values(CONTENT_SOURCES)
  const results = await Promise.all(sources.map(async (src) => {
    try {
      let q = supabase.from(src.table).select(src.select).order("created_at", { ascending: true }).limit(params.limit)
      if (params.owners) {
        const owner = CONTENT_OWNER[src.queue]
        const ids = !owner || owner.form === "deal" ? [] : owner.form === "agent" ? params.owners.agentIds : params.owners.userIds
        if (!owner || ids.length === 0) return [] as ContentApprovalAction[]
        q = q.in(owner.col, [...ids])
      }
      q = src.pending(q)
      q = applyTenantScope(q, params.scope)
      const { data } = await q
      return (data ?? []).map((row: any) => src.toAction(row, params.now))
    } catch { return [] as ContentApprovalAction[] }
  }))
  return results.flat()
}

/** Load ONE content action by id (the same registry select + toAction the full loader uses),
 *  so a decision-time consumer (the compliance ledger) can read its copy without re-deriving
 *  per-queue field maps. Returns null when the row is gone. */
export async function loadOneContentAction(
  queue: ContentQueue, id: string, client?: Svc,
): Promise<ContentApprovalAction | null> {
  const src = CONTENT_SOURCES[queue]
  if (!src) return null
  const svc = client ?? createServiceClient()
  const { data } = await svc.from(src.table).select(src.select).eq("id", id).maybeSingle()
  if (!data) return null
  try { return src.toAction(data, new Date()) } catch { return null }
}

export interface ContentApprovalResult { ok: boolean; status?: string; error?: string }

/** Content queues whose approve/reject ride the ONE canonical marketing-asset
 *  transition (applyMarketingAssetApproval/Rejection). They map 1:1 to
 *  MarketingAssetKind, and each SENDER gates on a kind-specific lifecycle column
 *  (newsletter→status='scheduled'+send_date; blog→publish_status; podcast→
 *  publish_channels; direct_mail→status='approved'). Delegating here is what keeps
 *  the Command Center and /approvals from writing different columns. */
const MARKETING_ASSET_QUEUES = new Set<ContentQueue>(["newsletter", "blog", "podcast", "direct_mail"])

/**
 * Approve (RELEASE) a content item from the Command Center. Brokerage-scoped
 * unless superadmin; idempotent via the source's pending guard. Returns the new
 * logical status. Social is handled by its own self-scoping action elsewhere —
 * this covers newsletter + direct_mail.
 */
/** WAVE 159 (lane 159A0b): whose item each content table holds — the owner column and its id class (agents.id / users.id). A
 *  smart task is a deal's (transaction_tasks.transaction_id → transactions.agent_id); an ad creative is decided by its own
 *  authority hierarchy (requirePublishApprover) and the social queue by its own action. */
const CONTENT_OWNER: Partial<Record<ContentQueue, { col: string; form: "agent" | "user" | "deal" }>> = {
  newsletter: { col: "agent_id", form: "agent" }, direct_mail: { col: "agent_id", form: "agent" }, podcast: { col: "agent_id", form: "agent" },
  predictive_listing: { col: "agent_id", form: "agent" }, transaction_task: { col: "agent_id", form: "agent" }, agent_followup: { col: "agent_id", form: "agent" },
  blog: { col: "agent_user_id", form: "user" }, transaction_smart_task: { col: "transaction_id", form: "deal" },
}

/**
 * WAVE 159 (lane 159A0b, §7.1 item 8 + candidate row approveContentSource :389). THE GATE both decisions ask first.
 *   · The tenant check read `!ctx.isSuperadmin && ctx.brokerageId && row.brokerage_id !== ctx.brokerageId` — a caller whose
 *     brokerage was null SKIPPED it and released or rejected any tenant's item (fail open, :398 / :438). A non-superadmin with
 *     no brokerage is now refused, and the row is read INSIDE the session tenant (a refused read refuses).
 *   · Any approver of the tenant released any office's item. With `ctx.userType` (the SESSION seat — the Command Center passes
 *     it), the item's owner is crossed to the ONE reach rule (lib/auth/agent-work-oversight.ts assertOverseesAgentWork): an
 *     office broker decides their offices' agents' items, the tenant owner (or a one-office tenant) every item; an item with
 *     no owner only a tenant-wide seat. Absent userType = a system caller.
 */
async function gateContentRow(
  svc: ReturnType<typeof createServiceClient>, queue: ContentQueue, src: ContentSource, id: string,
  ctx: { userId: string; brokerageId: string | null; isSuperadmin: boolean; userType?: string | null },
): Promise<{ ok: true; row: { id: string; brokerage_id: string } & Record<string, unknown> } | { ok: false; error: string }> {
  if (!ctx.isSuperadmin && !ctx.brokerageId) return { ok: false, error: "no brokerage on your account — nothing to decide" }
  const owner = CONTENT_OWNER[queue]
  let q = svc.from(src.table).select(owner ? `id, brokerage_id, ${owner.col}` : "id, brokerage_id").eq("id", id)
  if (!ctx.isSuperadmin) q = q.eq("brokerage_id", ctx.brokerageId as string)
  const { data: row, error } = await q.maybeSingle()
  if (error) return { ok: false, error: "the item could not be read — nothing was decided" }
  if (!row) return { ok: false, error: "not found" }
  const r = row as unknown as { id: string; brokerage_id: string } & Record<string, unknown>
  if (!ctx.isSuperadmin && r.brokerage_id !== ctx.brokerageId) return { ok: false, error: "outside your brokerage" }
  if (ctx.userType === undefined || !owner || ctx.isSuperadmin) return { ok: true, row: r }
  let who: string | { agentId: string | null } | null
  const v = (r[owner.col] as string | null) ?? null
  if (owner.form === "deal") {
    if (!v) who = { agentId: null }
    else {
      const { data: t, error: tErr } = await svc.from("transactions").select("agent_id").eq("id", v).eq("brokerage_id", r.brokerage_id).maybeSingle()
      if (tErr) return { ok: false, error: "the item's deal could not be read — nothing was decided" }
      who = { agentId: ((t as { agent_id: string | null } | null)?.agent_id) ?? null }
    }
  } else who = owner.form === "agent" ? { agentId: v } : v
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertOverseesAgentWork(svc, { userId: ctx.userId, brokerageId: r.brokerage_id, userType: ctx.userType }, who, "item")
  return reach.ok ? { ok: true, row: r } : { ok: false, error: reach.error }
}

/**
 * THE MARKETING PIECES THIS DOOR DECIDES BY THE ONE RULE (wave 159 round QZ pass 11, lane YF — owner ruling OI-P7-3: "The Command
 * Center card, /approvals, and the Studio story's Approve button decide through ONE function in the existing approval-authority
 * kernel … No door keeps its own role list"). For these queues the SESSION seat (ctx.userType — the Command Center passes it) is
 * put to lib/kernel/approval-authority.ts decideContentPieceApproval, the same function the Approvals page asks: the piece's
 * owner read inside the tenant and crossed to the ONE reach rule, and to approve, the piece's publishing approval (an ad's C5
 * check; a newsletter's, blog post's or podcast episode's publication policy — OI-P7-4). The ad creative's own
 * requirePublishApprover call that stood here moved INTO that function (TOMBSTONE — survivor: decideContentPieceApproval).
 * A compliance officer's decision of a piece is the recorded, version-checked compliance write, which carries the version the
 * officer saw — the Approvals page runs it; this card has no version to hand in, so it sends the officer there, in words.
 */
// Lane YM (item 4): derived from the kernel's ONE list (lib/kernel/approval-authority.ts CONTENT_PIECE_KINDS) — no copy of it here.
export const CONTENT_PIECE_QUEUES: ReadonlySet<ContentQueue> = new Set<ContentQueue>(CONTENT_PIECE_KINDS)

// TOMBSTONE (lane YL): the card's own copy of the compliance officer's pointer (COMPLIANCE_WRITE_ELSEWHERE — "…on the Approvals
// page…", said for a mailer too, which that page does not list) merged onto the one sentence, lib/kernel/approval-authority.ts
// complianceDecisionPointer, true per kind.

async function decidePieceAtCard(
  svc: ReturnType<typeof createServiceClient>, queue: ContentQueue, id: string, decision: "approve" | "reject",
  ctx: { userId: string; brokerageId: string | null; isSuperadmin: boolean; userType?: string | null },
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (ctx.userType === undefined) return { ok: true } // a system caller (no session seat) — gateContentRow's tenant check stands alone
  if (!ctx.brokerageId) return { ok: false, error: "no brokerage on your account — nothing to decide" }
  const { decideContentPieceApproval, complianceDecisionPointer } = await import("@/lib/kernel/approval-authority")
  const d = await decideContentPieceApproval({ brokerageId: ctx.brokerageId, viewer: { userId: ctx.userId, userType: ctx.userType }, kind: queue as ContentPieceKind, id, decision, client: svc })
  if (!d.ok) return { ok: false, error: d.reason }
  if (d.via === "compliance_write") return { ok: false, error: complianceDecisionPointer(queue as ContentPieceKind) }
  return { ok: true }
}

/** One card's answer: which outcomes its door admits for this seat, the door's own words when Approve is closed, and `unread`
 *  when the check could not run (both outcomes closed — fail closed). */
type PieceCardDecision = { approve: boolean; reject: boolean; approveWhy: string | null; unread?: true }
/** The most piece cards one Command Center load asks about (each asks twice: approve, reject). */
const PIECE_CARD_DECISION_CAP = 50

/**
 * WHAT THE CARD'S DOOR WOULD ADMIT, PER OUTCOME — asked, never decided (wave 159 round QZ pass 11, lane YL — the integrator's ruling:
 * the Command Center rail must agree with its door; "each card draws Approve/Reject exactly when the one decision admits the
 * viewer"). READ ONLY: for each marketing piece card (CONTENT_PIECE_QUEUES) the SAME check the card's door runs before it writes
 * (decidePieceAtCard → decideContentPieceApproval), once to approve and once to reject, with the SESSION seat. An outcome is open
 * only when the door would admit it; a compliance officer's decision is the Approvals page's recorded write, never the card's, so
 * the door refuses it here and the outcome is closed. FAIL CLOSED: a check that refuses closes that outcome, with the door's own
 * words for Approve; a check that throws, and a card past the cap (PIECE_CARD_DECISION_CAP — not asked), close both and are
 * marked `unread`, so the rail says they could not be checked rather than that someone else decides them.
 */
export async function pieceDecisionsAtCard(
  seat: { userId: string; brokerageId: string; userType: string | null },
  items: ReadonlyArray<{ id: string; queue: string }>,
): Promise<Record<string, PieceCardDecision>> {
  const out: Record<string, PieceCardDecision> = {}
  const asked = items.filter((x) => CONTENT_PIECE_QUEUES.has(x.queue as ContentQueue) && !!x.id)
  const UNREAD = "who may decide this could not be checked — nothing is offered until it can"
  const none = () => { for (const it of asked) out[it.id] = { approve: false, reject: false, approveWhy: UNREAD, unread: true }; return out }
  if (!seat.userId || !seat.brokerageId) return none()
  let svc: Svc
  try { svc = createServiceClient() } catch (e) {
    console.error("[approval-sources] card decision check could not start:", e instanceof Error ? e.message : String(e))
    return none()
  }
  const ctx = { userId: seat.userId, brokerageId: seat.brokerageId, isSuperadmin: false, userType: seat.userType }
  const ask = async (queue: ContentQueue, id: string, decision: "approve" | "reject"): Promise<{ ok: true } | { ok: false; error: string; unread?: true }> => {
    try { return await decidePieceAtCard(svc, queue, id, decision, ctx) } catch (e) {
      console.error("[approval-sources] card decision check refused:", e instanceof Error ? e.message : String(e))
      return { ok: false, error: UNREAD, unread: true }
    }
  }
  for (let n = 0; n < asked.length; n++) {
    const it = asked[n]
    if (n >= PIECE_CARD_DECISION_CAP) { out[it.id] = { approve: false, reject: false, approveWhy: UNREAD, unread: true }; continue }
    const q = it.queue as ContentQueue
    const [approve, reject] = await Promise.all([ask(q, it.id, "approve"), ask(q, it.id, "reject")])
    const unread = (!approve.ok && !!approve.unread) || (!reject.ok && !!reject.unread)
    out[it.id] = unread
      ? { approve: false, reject: false, approveWhy: UNREAD, unread: true }
      : { approve: approve.ok, reject: reject.ok, approveWhy: approve.ok ? null : approve.error }
  }
  return out
}

export async function approveContentSource(
  queue: ContentQueue, id: string, ctx: { userId: string; brokerageId: string | null; isSuperadmin: boolean; userType?: string | null },
): Promise<ContentApprovalResult> {
  const src = CONTENT_SOURCES[queue]
  if (!src) return { ok: false, error: "unknown queue" }
  const svc = createServiceClient()

  const piece = CONTENT_PIECE_QUEUES.has(queue)
  const gate = await gateContentRow(svc, queue, src, id, piece ? { ...ctx, userType: undefined } : ctx)
  if (!gate.ok) return { ok: false, error: gate.error }
  const row = gate.row

  // OI-P7-3 (lane YF): a marketing piece — newsletter, blog post, podcast episode, mailer, ad creative — is decided by THE ONE
  // function (decidePieceAtCard → decideContentPieceApproval), BEFORE any write below.
  if (piece) {
    const decided = await decidePieceAtCard(svc, queue, id, "approve", ctx)
    if (!decided.ok) return decided
  }

  // Marketing-asset releases (newsletter/blog/podcast/direct_mail) ride the ONE
  // canonical transition (applyMarketingAssetApproval) — the SAME function A's
  // /approvals cascade and the marketing-approvals surface use. It sets
  // approval_status AND the kind-specific lifecycle each SENDER actually gates on
  // (newsletter→status='scheduled'+send_date; blog→publish_status='approved';
  // podcast→publish_channels defaulted; direct_mail→status='approved'). A bare
  // approval_status patch strands the asset — nothing ships. Tenant scope is
  // already enforced above.
  if (MARKETING_ASSET_QUEUES.has(queue)) {
    const { applyMarketingAssetApproval } = await import("./approval-queue-aggregator")
    const res = await applyMarketingAssetApproval(queue as any, id, ctx.userId ? { userId: ctx.userId } : null)
    return res.ok ? { ok: true, status: "approved" } : { ok: false, error: res.error }
  }

  let q = svc.from(src.table).update(src.approve(ctx.userId)).eq("id", id).eq("brokerage_id", row.brokerage_id)
  q = src.approveGuard(q)
  const { data: updated, error } = await q.select("id").maybeSingle()
  if (error) return { ok: false, error: error.message }
  if (!updated) return { ok: false, error: "already actioned" }
  return { ok: true, status: "approved" }
}

export async function rejectContentSource(
  queue: ContentQueue, id: string, ctx: { userId: string; brokerageId: string | null; isSuperadmin: boolean; userType?: string | null },
): Promise<ContentApprovalResult> {
  const src = CONTENT_SOURCES[queue]
  if (!src) return { ok: false, error: "unknown queue" }
  const svc = createServiceClient()

  const piece = CONTENT_PIECE_QUEUES.has(queue)
  const gate = await gateContentRow(svc, queue, src, id, piece ? { ...ctx, userType: undefined } : ctx)
  if (!gate.ok) return { ok: false, error: gate.error }
  // OI-P7-3 (lane YF): the same ONE function decides a rejection (the reach rule alone — a rejection publishes nothing).
  if (piece) {
    const decided = await decidePieceAtCard(svc, queue, id, "reject", ctx)
    if (!decided.ok) return decided
  }

  // Marketing-asset rejections ride the same canonical transition, so the two
  // surfaces can't write different columns.
  if (MARKETING_ASSET_QUEUES.has(queue)) {
    const { applyMarketingAssetRejection } = await import("./approval-queue-aggregator")
    const res = await applyMarketingAssetRejection(queue as any, id, "Rejected in Command Center")
    return res.ok ? { ok: true, status: "rejected" } : { ok: false, error: res.error }
  }

  const { data: rejected, error } = await svc.from(src.table).update(src.reject(ctx.userId)).eq("id", id).eq("brokerage_id", gate.row.brokerage_id).select("id")
  if (error) return { ok: false, error: error.message }
  if (((rejected ?? []) as unknown[]).length === 0) return { ok: false, error: "not found" }
  return { ok: true, status: "rejected" }
}
