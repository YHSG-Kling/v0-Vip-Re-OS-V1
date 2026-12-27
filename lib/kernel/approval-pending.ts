/**
 * lib/kernel/approval-pending.ts
 *
 * THE SINGLE SOURCE OF TRUTH for "which status means awaiting-a-human" on the
 * content types that appear in BOTH approval surfaces:
 *   - Aggregator A — lib/kernel/approval-queue-aggregator.ts  (/approvals, agent view)
 *   - Aggregator B — lib/kernel/approval-sources.ts CONTENT_SOURCES (Command Center)
 *
 * The two surfaces are kept separate on purpose (different audiences + different
 * source sets), but they overlap on a handful of content types — and their
 * pending-status filters had drifted, so the SAME item could appear in one queue
 * and not the other. These constants exist so a pending filter can never diverge
 * again: both aggregators import the same predicate values from here.
 *
 * Verified against the producers (lib/kernel/marketing.ts) + live data (2026-07):
 *   - blog:        the stager writes publish_status='draft' (marketing.ts:724);
 *                  the publish cron ships 'published'. 'draft' is pending.
 *   - newsletter:  the AI stager writes approval_status='pending_review'
 *                  (marketing.ts:218); 'pending' is the legacy manual value.
 *                  Both are awaiting a human.
 *   - ad_creative: creatives sit at 'draft' or 'pending_review' before any spend.
 *   - podcast:     the auto-producer stages status='completed' (generation done)
 *                  + approval_status='pending_review' (auto-producer.ts:152-154);
 *                  the DISTRIBUTOR ships only status='completed' AND
 *                  approval_status='approved' (distribute-podcast-episodes cron).
 *                  So the review gate is approval_status; status='completed' is
 *                  the ready gate. Both surfaces now use the same two-column
 *                  predicate, and both approve via the ONE canonical transition
 *                  (applyMarketingAssetApproval) that also defaults
 *                  publish_channels — a bare approval_status patch would leave
 *                  channels empty and the distributor would never ship it.
 */

/** blog_posts.publish_status value that means "awaiting a human". */
export const BLOG_PENDING_PUBLISH_STATUS = "draft" as const

/**
 * newsletter_campaigns.approval_status values that mean "awaiting a human".
 *
 * This carried a second value, 'pending', described here as "the legacy manual
 * value". It is not legacy — the column's CHECK is
 * (draft | pending_review | approved | rejected), so 'pending' is a value the
 * column has never been able to hold and no row has ever carried. Every use of
 * this constant is a read filter, so the dead literal cost nothing at runtime;
 * it was documentation asserting a state that cannot exist, which is how the
 * next reader gets it wrong. Removed.
 */
export const NEWSLETTER_PENDING_APPROVAL_STATUSES = ["pending_review"] as const

/** ad_creative_variations.approval_status values that mean "awaiting a human"
 *  (a creative under review before any paid spend). */
export const AD_CREATIVE_PENDING_APPROVAL_STATUSES = ["draft", "pending_review"] as const

/**
 * video_snippets.approval_status value that means "awaiting a human".
 *
 * The column's CHECK is (draft | pending_review | approved | rejected) — there
 * is no 'pending'. video-repurposing.ts fixed its WRITERS onto 'pending_review'
 * and documented 'pending' as schema drift, but every READER was left behind:
 * the /approvals aggregator and the manager stale-item sweep both filtered
 * 'pending', which the column can never hold. The filter returned zero rows
 * forever, so no generated snippet ever reached the approval rail and the queue
 * read as "nothing to review". Pinned here so the readers and the writers share
 * one value.
 */
export const VIDEO_SNIPPET_PENDING_APPROVAL_STATUS = "pending_review" as const

/**
 * blog_posts.publish_status after a human REJECTS the post (m296 — the column
 * did not admit this value, so rejection silently left the post at 'draft',
 * which is BLOG_PENDING_PUBLISH_STATUS: still queued and still publishable).
 */
export const BLOG_REJECTED_PUBLISH_STATUS = "rejected" as const

/** podcast_episodes: the READY gate (generation complete). */
export const PODCAST_PENDING_STATUS = "completed" as const
/** podcast_episodes: the REVIEW gate (awaiting a human release). The distributor
 *  ships only when this is 'approved', so this — not status — is the approval
 *  column both surfaces must key on. */
export const PODCAST_PENDING_APPROVAL_STATUS = "pending_review" as const

// ─── ONE PENDING SPELLING PER PIECE (wave 159 round QZ pass 11, lane YM — §6) ─────────────────────────────────────────────────
// The writer census of 2026-12-27 (code, .rpc(), triggers and migration backfills; the live database has no trigger and no
// public function that writes any of these columns). Each value below is what a writer writes BEFORE a person decides, and every
// approval desk reads it from here: the Command Center (approval-sources.ts), the Approvals page (approval-queue-aggregator.ts),
// the SLA mirror (lib/managers/cross-referral.ts), the admin console (app/actions/marketing-ai-approvals.ts) and the Campaign
// Center (lib/kernel/campaign-center.ts). Before this the Campaign Center read a blog post at 'pending_review' only and the console
// read blog posts and mailers at approval_status 'pending_review', a value no writer of either writes — so the console listed none.

/**
 * blog_posts.publish_status values that mean "not decided yet" — EVERY spelling a writer writes before a person decides:
 *   'draft'          — the stagers (app/actions/campaign-presets.ts, lib/kernel/content-creators.ts createBlogPostDraft's
 *                      default and the AI post) and the editor's new post (saveBlogPost → createBlogPostDraft);
 *   'pending_review' — the marketing bench's post when no grant auto-approves it (lib/kernel/marketing-bench.ts) and the
 *                      editor's "submit for review" (app/actions/blog.ts updateBlogPost).
 * The two are ONE idea at an approval desk and TWO in the editor (still being written / submitted for review), so merging the
 * writers onto one is a product decision that is not made here (report 159YM, owner item). Until it is, every reader admits
 * both, and the canonical transition (applyMarketingAssetApproval) advances either one to 'approved'. Live rows need no move:
 * both values are admitted.
 */
export const BLOG_PENDING_PUBLISH_STATUSES = [BLOG_PENDING_PUBLISH_STATUS, "pending_review"] as const

/** direct_mail_campaigns.approval_status value that means "awaiting a person" — the one value every staging writer writes
 *  (farm play, the marketing bench, manager signals, lead nurture, and a reopened piece). The column has no CHECK; the
 *  automatic arms write 'auto_approved' / 'fell_back', which are decided. */
export const DIRECT_MAIL_PENDING_APPROVAL_STATUS = "pending" as const

/** social_posts.approval_status value that means "awaiting a person" (CHECK: pending | approved | rejected; column default). */
export const SOCIAL_POST_PENDING_APPROVAL_STATUS = "pending" as const

/** email_campaigns.approval_status value that means "awaiting a person" (CHECK: pending | approved | rejected; column default). */
export const EMAIL_CAMPAIGN_PENDING_APPROVAL_STATUS = "pending" as const

/** A piece an approval desk lists, by the column (and values) that hold its "not decided yet" state. */
export type PendingPieceKind = "newsletter" | "blog" | "podcast" | "direct_mail" | "social" | "email"

interface PiecePending {
  table: string
  /** The column that holds the piece's decision state. */
  column: string
  /** Every value of `column` that means "not decided yet" — derived from the constants above, never restated. */
  values: readonly string[]
  /** A second gate the piece must also be at before it is decidable (a podcast's generation must be complete). */
  ready?: { column: string; value: string }
}

/** THE ONE PLACE that names each piece's pending spelling. Every value is one of the constants above. */
export const PIECE_PENDING: Readonly<Record<PendingPieceKind, PiecePending>> = {
  newsletter:  { table: "newsletter_campaigns",  column: "approval_status", values: NEWSLETTER_PENDING_APPROVAL_STATUSES },
  blog:        { table: "blog_posts",            column: "publish_status",  values: BLOG_PENDING_PUBLISH_STATUSES },
  podcast:     { table: "podcast_episodes",      column: "approval_status", values: [PODCAST_PENDING_APPROVAL_STATUS], ready: { column: "status", value: PODCAST_PENDING_STATUS } },
  direct_mail: { table: "direct_mail_campaigns", column: "approval_status", values: [DIRECT_MAIL_PENDING_APPROVAL_STATUS] },
  social:      { table: "social_posts",          column: "approval_status", values: [SOCIAL_POST_PENDING_APPROVAL_STATUS] },
  email:       { table: "email_campaigns",       column: "approval_status", values: [EMAIL_CAMPAIGN_PENDING_APPROVAL_STATUS] },
}

/** Narrow a query on a piece's table to the rows still awaiting a person — the one predicate, applied the same way everywhere. */
export function admitPending<Q>(q: Q, kind: PendingPieceKind): Q {
  type Narrowable = { in(column: string, values: string[]): Narrowable; eq(column: string, value: string): Narrowable }
  const p = PIECE_PENDING[kind]
  const narrowed = (q as unknown as Narrowable).in(p.column, [...p.values])
  return (p.ready ? narrowed.eq(p.ready.column, p.ready.value) : narrowed) as unknown as Q
}

/** True when a row's decision state (as read) is one the piece's writers write before a person decides. */
export function isPendingState(kind: PendingPieceKind, row: Record<string, unknown> | null | undefined): boolean {
  if (!row) return false
  const p = PIECE_PENDING[kind]
  if (!p.values.includes(String(row[p.column] ?? ""))) return false
  return p.ready ? String(row[p.ready.column] ?? "") === p.ready.value : true
}
