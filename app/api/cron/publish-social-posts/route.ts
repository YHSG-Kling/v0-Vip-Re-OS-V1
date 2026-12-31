// app/api/cron/publish-social-posts/route.ts
// Layer 9.2 Social Media Automation — Cron Publisher
// Tables: social_posts, social_media_accounts, social_publish_log, social_post_analytics

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { NextResponse } from "next/server"
import { KernelEvent } from "@/lib/kernel/events"
import { publishToSocialPlatform } from "@/lib/social/publisher"
import { checkBrandCompliance } from "@/lib/kernel/brand-compliance"
import { assembleSocialDisclosures, appendDisclosures, type DisclosurePlacement } from "@/lib/social/assemble-disclosures"
import {
  createCronRunContextAction,
  recordCronStartAction,
  recordCronSuccessAction,
  recordCronFailureAction,
} from "@/app/actions/cron-kernel"
import { verifyCronAuth } from "@/lib/cron-auth"
import { decryptSecret, decryptSecretFields } from "@/lib/security/secret-crypto"

export const dynamic = "force-dynamic"
// Providers process video after accepting it (lib/social/publisher.ts polls them), so one post can take minutes. No new post is
// started once TICK_BUDGET_MS has passed: it stays 'scheduled' for the next tick.
export const maxDuration = 300
const TICK_BUDGET_MS = 120_000
/** Every wait on a provider in this run ends here (lib/social/publisher.ts PublishParams.deadline) — 60 s before the route's. */
const PROVIDER_WAIT_MS = 240_000
/** A seat that cannot be checked is retried later, not every tick: 15 min doubling to 6 h, then closed. */
const UNVERIFIED_MAX_HOLDS = 8
/** Deferrals (a limit, the run's clock, a disconnected channel) spend no ledger attempt, so the row counts them and closes. */
const MAX_DEFERRALS = 96
const briefOf = (post: { post_brief?: unknown }): Record<string, unknown> => (post.post_brief && typeof post.post_brief === "object" ? (post.post_brief as Record<string, unknown>) : {})

/** Record the exact text of a published social post as the version that went out (wave 145, lane 145Z). Never throws. */
async function recordSocialPostOut(svc: any, post: any, via: string, ref: string | null): Promise<void> {
  try {
    const { recordDoorPublication } = await import("@/lib/marketing/humanize-final")
    const tags = Array.isArray(post.hashtags) && post.hashtags.length ? `\n\n${post.hashtags.map((h: string) => `#${String(h).replace(/^#/, "")}`).join(" ")}` : ""
    const r = await recordDoorPublication(svc, {
      brokerageId: post.brokerage_id, assetKind: "social_post", assetTable: "social_posts", assetId: post.id,
      content: `${String(post.content ?? "")}${tags}`, approvedBy: post.approved_by ?? null, approvedAt: post.approved_at ?? null,
      via: `social:${via}`, ref,
    })
    if (!r.ok) console.error(`[publish-social-posts] post ${post.id} published, but the version that went out was NOT recorded: ${r.error}`)
  } catch (e) {
    console.error(`[publish-social-posts] post ${post.id}: version record threw: ${(e as Error)?.message ?? e}`)
  }
}

/**
 * WAVE 154 (lane 154H): does the post's author still hold a seat in the post's workspace? `admitted` / `revoked` (with why) /
 * `unverified` (a read was refused — the caller holds the post). A post with no author row (a platform / system post that a person
 * approved) is admitted on its approval. Module-private (a route file exports only its handlers).
 */
async function authorStillAdmits(svc: ReturnType<typeof createServiceClient>, post: { user_id?: string | null; brokerage_id?: string | null }): Promise<{ verdict: "admitted" | "revoked" | "unverified"; why: string }> {
  if (!post.user_id) return { verdict: "admitted", why: "no author seat on the post — its approval stands" }
  if (!post.brokerage_id) return { verdict: "revoked", why: "the post names no workspace" }
  const { data: u, error } = await svc.from("users").select("status, deleted_at, brokerage_id").eq("id", post.user_id).maybeSingle()
  if (error) return { verdict: "unverified", why: `seat read refused (${error.message})` }
  const user = u as { status?: string | null; deleted_at?: string | null; brokerage_id?: string | null } | null
  if (!user) return { verdict: "revoked", why: "the author no longer has an account" }
  if (user.deleted_at) return { verdict: "revoked", why: "the author's account was removed" }
  if (user.status != null && user.status !== "active") return { verdict: "revoked", why: `the author's seat is ${user.status}` }
  if (user.brokerage_id !== post.brokerage_id) return { verdict: "revoked", why: "the author no longer belongs to this workspace" }
  const { resolveViewerHierarchy } = await import("@/lib/kernel/resolve-user-office")
  const h = await resolveViewerHierarchy(svc as never, { userId: post.user_id, brokerageId: post.brokerage_id })
  if (!h.ok) return /refused/.test(h.error) ? { verdict: "unverified", why: `membership read refused (${h.error})` } : { verdict: "revoked", why: `membership: ${h.error}` }
  return { verdict: "admitted", why: `seat active; membership ${h.scope.kind}` }
}

export async function GET(request: Request) {
  // Cron auth — see lib/cron-auth.ts
  const unauth = verifyCronAuth(request)
  if (unauth) return unauth

  const runStartedAt = Date.now() // the 300 s route limit counts the sweeps below too

  const contextResult = await createCronRunContextAction({
    cron_name: "publish-social-posts",
    cron_path: "/app/api/cron/publish-social-posts/route.ts",
  })
  if (contextResult.data?.held) return NextResponse.json({ success: true, held: true, decision: contextResult.data.decision }) // cron decision door (155R1): held before any domain write
  if (!contextResult.success || !contextResult.data) {
    return NextResponse.json({ error: "Failed to create cron context" }, { status: 500 })
  }
  const contextId = contextResult.data.context_id
  const startRecordResult = await recordCronStartAction({ context_id: contextId })
  if (!startRecordResult.success) {
    console.error("[PublishSocialPosts] Failed to record cron start:", startRecordResult.error)
  }

  try {
    const supabase = createServiceClient()
    const now = new Date()

    // YOUTUBE CONNECT BACKFILL (wave 143, lane 143F; the 142K open item). A video approved BEFORE its tenant connected a
    // YouTube channel was refused at approval ("no active YouTube account") and never retried. Every tenant with an
    // ACTIVE channel gets its approved public-marketing videos that were never queued staged on the one rail below
    // (bounded per tick; idempotent on the brief key). The approval and render-landed doors stay the primary path —
    // this is the net under them. Best-effort: a refusal is printed, never allowed to hold the posts that are due.
    let youtubeBackfill: Awaited<ReturnType<typeof import("@/lib/video/youtube-publish").sweepYouTubeBackfill>> | null = null
    try {
      const { sweepYouTubeBackfill } = await import("@/lib/video/youtube-publish")
      youtubeBackfill = await sweepYouTubeBackfill(supabase)
      if (youtubeBackfill.queued > 0 || youtubeBackfill.notes.length > 0) console.log(`[cron/publish-social-posts] youtube backfill: ${youtubeBackfill.queued} queued across ${youtubeBackfill.tenants} tenant(s)${youtubeBackfill.notes.length ? `; ${youtubeBackfill.notes.slice(0, 5).join(" | ")}` : ""}`)
    } catch (e) {
      console.error("[cron/publish-social-posts] youtube backfill failed:", (e as Error).message)
    }

    // TOPIC MEDIA JOB (wave 155, lane 155G — wave 154 §14). An APPROVED topic master whose media platforms were left
    // `media_partial` gets ONE educational reel staged through the Director rail by the SERVICE actor (asset_manager) under the
    // creator owner's seat — no session, no impersonation, nothing published here (lib/agents/asset-manager-actions.ts
    // runApprovedTopicMediaJobs). The render, the verified-playable check, each variant's own approval and the egress check
    // below all still stand. Bounded per tick; best-effort — a refusal is printed, never allowed to hold the posts that are due.
    try {
      const { runApprovedTopicMediaJobs } = await import("@/lib/agents/asset-manager-actions")
      const { platformScope } = await import("@/lib/kernel/tenant-scope")
      const mj = await runApprovedTopicMediaJobs(supabase, { max: 3, scope: platformScope("cron-authenticated sweep (verifyCronAuth) of APPROVED topic masters across tenants — each master's own brokerage_id pins every later read, write and commission") })
      if (mj.commissioned || mj.alreadyStaged || mj.held.length || mj.errors.length) console.log(`[cron/publish-social-posts] topic media: ${mj.commissioned} staged, ${mj.alreadyStaged} already staged, ${mj.held.length} held${mj.errors.length ? `; ${mj.errors.slice(0, 3).join(" | ")}` : ""}`)
    } catch (e) {
      console.error("[cron/publish-social-posts] topic media job failed:", (e as Error).message)
    }

    // RECONCILE BEFORE RETRY (wave 157, lane 157C): a coordinated destination whose publish timed out after dispatch is
    // 'unknown' on the ledger. Ask the provider FIRST (lib/social/coordinated-posting.ts reconcileCoordinatedUnknownPublishes):
    // found → the receipt is recorded with the provider's id; proven absent → released for ONE retry under the same key; anything
    // else → held for a person. Never a blind second post. Best-effort: a refusal is printed, never allowed to hold the due posts.
    try {
      const { reconcileCoordinatedUnknownPublishes } = await import("@/lib/social/coordinated-posting")
      const rc = await reconcileCoordinatedUnknownPublishes(supabase, { now })
      if (rc.scanned || rc.errors.length) console.log(`[cron/publish-social-posts] coordinated reconcile: ${rc.found} found, ${rc.released} released, ${rc.held} held${rc.errors.length ? `; ${rc.errors.slice(0, 3).join(" | ")}` : ""}`)
    } catch (e) {
      console.error("[cron/publish-social-posts] coordinated reconcile failed:", (e as Error).message)
    }

    // SELECT social_posts WHERE status='scheduled' AND approval_status='approved'
    // AND scheduled_for <= now() ORDER BY scheduled_for ASC LIMIT 20
    const { data: posts, error } = await supabase
      .from("social_posts")
      .select("*")
      .eq("status", "scheduled")
      .eq("approval_status", "approved")
      .lte("scheduled_for", now.toISOString())
      .order("scheduled_for", { ascending: true })
      .limit(20)

    if (error) {
      console.error("[cron/publish-social-posts] Query error:", error)
      throw error
    }

    const results: {
      postId: string
      status: "published" | "failed" | "skipped"
      platform?: string
      externalPostId?: string
      channels?: Array<{ platform: string; ok: boolean; error?: string }>
      error?: string
    }[] = []

    const startedAt = Date.now()
    for (const post of posts || []) {
      // Nothing is claimed that the run has no time to send: it stays 'scheduled' for the next tick.
      if (Date.now() - startedAt > TICK_BUDGET_MS || Date.now() > runStartedAt + PROVIDER_WAIT_MS - 60_000) break
      // Idempotent check — skip if already published
      if (post.status === "published") {
        results.push({ postId: post.id, status: "skipped" })
        continue
      }

      // Step 0 — WAVE 154 (lane 154H, carried from lane 154A2 P14 example 8): THE AUTHOR MUST STILL HOLD A SEAT. A post approved
      // while its author was a member could publish after the seat was revoked or the person left the workspace. Re-read the seat
      // (users.status / deleted_at / brokerage) and the membership (resolveViewerHierarchy — it refuses a non-member and fails
      // closed on any refused read) at egress. A revoked seat fails the post with the reason; an UNREADABLE check leaves the post
      // scheduled for the next tick (never published on "nobody checked").
      const admit = await authorStillAdmits(supabase, post as { user_id?: string | null; brokerage_id?: string | null })
      if (admit.verdict === "unverified") {
        console.error(`[publish-social-posts] post ${post.id} held: the author's seat could not be verified (${admit.why})`)
        await holdUnverified(supabase, post, admit.why, now)
        results.push({ postId: post.id, status: "skipped", error: admit.why })
        continue
      }
      if (admit.verdict === "revoked") {
        const { error: heldErr } = await supabase.from("social_posts")
          .update({ status: "failed", error_message: `held at egress: ${admit.why}`, updated_at: new Date().toISOString() })
          .eq("id", post.id).eq("status", "scheduled")
        if (heldErr) console.error(`[publish-social-posts] post ${post.id} hold NOT recorded: ${heldErr.message}`)
        results.push({ postId: post.id, status: "skipped", error: admit.why })
        continue
      }

      // Step 0a — WAVE 157 (lane 157B, D16): A POST STAFF QUEUED FOR AN AGENT NEEDS ITS GRANT AND ITS APPROVED VERSION NOW. A removed /
      // suspended / moved staff seat, a revoked or expired grant, or an edit after approval returns the post to the agent (draft +
      // notification) instead of publishing; an unreadable check holds it for the next tick (lib/marketing/agent-delegated-work.ts).
      const { delegatedQueueVerdict } = await import("@/lib/marketing/agent-delegated-work")
      const delegated = await delegatedQueueVerdict(supabase as never, post as { id: string; brokerage_id?: string | null; post_brief?: unknown; social_account_id?: string | null }, now)
      if (delegated.verdict === "unverified" || delegated.verdict === "returned") {
        if (delegated.verdict === "unverified") { console.error(`[publish-social-posts] post ${post.id} held: ${delegated.why}`); await holdUnverified(supabase, post, delegated.why, now) }
        results.push({ postId: post.id, status: "skipped", error: delegated.why })
        continue
      }

      // Step 0b — WAVE 154 (lane 154H2, directive H10.7): A TOPIC-BORN POST IS NEVER PUBLISHED LATE. A post written from a trending
      // pool topic (lib/repurpose/refurbish-run.ts stamps post_brief.source 'topic_refurbish' + topic_expires_at) whose freshness window
      // ended while it waited for approval is CLOSED (cancelled, with the reason) — never posted as stale "breaking" content.
      const topicBrief = (post as { post_brief?: unknown }).post_brief as { source?: string; topic_expires_at?: string | null } | null
      if (topicBrief && typeof topicBrief === "object" && topicBrief.source === "topic_refurbish" && !(Date.parse(String(topicBrief.topic_expires_at ?? "")) > now.getTime())) {
        const { error: closeErr } = await supabase.from("social_posts")
          .update({ status: "cancelled", error_message: `closed: the topic's freshness window ended (${topicBrief.topic_expires_at ?? "no expiry on record"}) before publication — never published late`, updated_at: new Date().toISOString() })
          .eq("id", post.id).eq("brokerage_id", post.brokerage_id).eq("status", "scheduled")
        if (closeErr) console.error(`[publish-social-posts] expired topic post ${post.id} NOT closed (still held — not published): ${closeErr.message}`)
        results.push({ postId: post.id, status: "skipped", error: "topic expired before publication" })
        continue
      }

      // Step 0c — WAVE 157 (lane 157C, owner D17): A COORDINATED ("Post to All") DESTINATION IS RE-AUTHORIZED AT SEND TIME. The
      // tenant switch, the owner's opt-in for THIS account, the provider permission, the token, the owner's seat, the workspace's
      // standing and the approved content version are all re-read (lib/social/coordinated-posting.ts coordinatedEgressVerdict).
      // Anything that no longer holds posts NOTHING (no provider call) and says why in plain words; an unreadable check holds the
      // row for a later tick. A passing check names the receipt key: one publish per destination and content version.
      let coordinatedLedger: { idempotencyKey: string; detail: Record<string, unknown> } | null = null
      const { isCoordinatedPost, coordinatedEgressVerdict } = await import("@/lib/social/coordinated-posting")
      const coordinated = isCoordinatedPost(post)
      if (coordinated) {
        const v = await coordinatedEgressVerdict(supabase, post, now, { seatStanding: (await import("@/lib/kernel/sponsor-conversion")).makeSponsorshipSeatStanding(now) })
        if (!v.ok) {
          const posting = await import("@/lib/social/coordinated-posting")
          if (v.why === posting.HELD_WHY) {
            const h = await posting.holdScheduledPost(supabase, post, v.why, "account")
            if (h.error) console.error(`[publish-social-posts] coordinated post ${post.id} park incomplete (still not posted): ${h.error}`)
          } else if (v.final) {
            const { error: refuseErr } = await supabase.from("social_posts")
              .update({ status: "cancelled", error_message: `Not posted — ${v.why}`, updated_at: new Date().toISOString() })
              .eq("id", post.id).eq("brokerage_id", post.brokerage_id).eq("status", "scheduled")
            if (refuseErr) console.error(`[publish-social-posts] coordinated post ${post.id} refusal NOT recorded (still not posted): ${refuseErr.message}`)
          } else {
            const h = await posting.holdScheduledPost(supabase, post, `Held — ${v.why}`, "check") // bounded (HELD_POST_MAX_HOLDS)
            if (h.error) console.error(`[publish-social-posts] coordinated post ${post.id} hold note NOT recorded (still not posted): ${h.error}`)
          }
          results.push({ postId: post.id, status: "skipped", platform: post.platform, error: v.why })
          continue
        }
        coordinatedLedger = { idempotencyKey: v.idempotencyKey, detail: v.detail }
      }

      // Step 0d — OI-W160-13: THE ONE MARKETING GATE at send time (lib/kernel/marketing/real-estate-compliance-gate.ts). A
      // visual post with no readable team or brokerage logo is held with the gate's reason; so is a gate that could not run.
      // social_posts has no team column: the gate reads the author's team.
      if (post.brokerage_id) {
        let why: string | null
        try {
          const { runComplianceGate } = await import("@/lib/kernel/marketing/real-estate-compliance-gate")
          const gate = await runComplianceGate({ content: String(post.content ?? ""), brokerageId: post.brokerage_id, authorUserId: post.user_id ?? "", contentType: "social_post", listingId: post.listing_id ?? null, platforms: [String(post.platform ?? "")], mediaUrls: post.media_urls ?? [], teamId: null, pieceAgentUserId: post.user_id ?? null })
          why = gate.passed ? null : gate.violations.filter((v) => v.severity === "blocker").map((v) => v.detail).join(" ")
        } catch (e) {
          why = `the marketing check could not run (${(e as Error).message})`
        }
        if (why !== null) {
          const { holdScheduledPost } = await import("@/lib/social/coordinated-posting")
          const h = await holdScheduledPost(supabase, post, `Held, not posted: ${why}`, "check")
          if (h.error) console.error(`[publish-social-posts] post ${post.id} hold NOT recorded (still not posted): ${h.error}`)
          results.push({ postId: post.id, status: "skipped", platform: post.platform, error: why })
          continue
        }
      }

      try {
        // Step 1: UPDATE social_posts SET status='publishing'
        // THE CLAIM (wave 160, lane PUB): only the tick that moves the row off 'scheduled' publishes it. An overlapping tick or a
        // duplicate callback matches nothing and leaves the row alone (it used to publish again, or stamp the row 'failed').
        const { data: claimed, error: publishingFlagErr } = await supabase
          .from("social_posts")
          .update({ status: "publishing", updated_at: new Date().toISOString() })
          .eq("id", post.id).eq("status", "scheduled")
          .select("id")
        if (publishingFlagErr || (Array.isArray(claimed) && claimed.length === 0)) {
          if (publishingFlagErr) console.error(`[publish-social-posts] post ${post.id} not claimed (not published): ${publishingFlagErr.message}`)
          results.push({ postId: post.id, status: "skipped", error: publishingFlagErr ? publishingFlagErr.message : "already being published" })
          continue
        }

        // Step 2: Run brand compliance check before publish
        if (post.brokerage_id) {
          try {
            const complianceResult = await checkBrandCompliance({
              contentType: "social_post",
              contentId: post.id,
              brokerageId: post.brokerage_id,
            })

            if (!complianceResult.passed) {
              // Mark as failed due to compliance
              await sentinelWrite(supabase, supabase
                .from("social_posts")
                .update({
                  status: "failed",
                  brand_compliance_passed: false,
                  compliance_checked_at: new Date().toISOString(),
                  error_message: `Brand compliance failed: ${complianceResult.violations?.join(", ") || "Unknown violation"}`,
                  updated_at: new Date().toISOString(),
                })
                .eq("id", post.id), { table: "social_posts", flow: "social_posts_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })

              // Log to social_publish_log
              await sentinelWrite(supabase, supabase.from("social_publish_log").insert({
                social_post_id: post.id,
                brokerage_id: post.brokerage_id,
                platform: post.platform,
                publish_status: "failed",
                error_message: "Brand compliance check failed",
                created_at: new Date().toISOString(),
              }), { table: "social_publish_log", flow: "social_publish_log_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })

              results.push({
                postId: post.id,
                status: "failed",
                platform: post.platform,
                error: "Brand compliance failed",
              })
              continue
            }

            // Update compliance passed
            await sentinelWrite(supabase, supabase
              .from("social_posts")
              .update({
                brand_compliance_passed: true,
                compliance_checked_at: new Date().toISOString(),
              })
              .eq("id", post.id), { table: "social_posts", flow: "social_posts_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
          } catch (complianceError: any) {
            console.error("[cron/publish-social-posts] Compliance check error:", complianceError)
            // Fail CLOSED — never push content we could not verify for Fair Housing /
            // brand compliance to a public platform. Hold the post for review and skip.
            await sentinelWrite(supabase, supabase
              .from("social_posts")
              .update({
                status: "failed",
                compliance_checked_at: new Date().toISOString(),
                error_message: `Brand compliance check errored — held for review: ${complianceError?.message ?? "unknown error"}`,
                updated_at: new Date().toISOString(),
              })
              .eq("id", post.id), { table: "social_posts", flow: "social_posts_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })

            await sentinelWrite(supabase, supabase.from("social_publish_log").insert({
              social_post_id: post.id,
              brokerage_id: post.brokerage_id,
              platform: post.platform,
              publish_status: "failed",
              error_message: "Brand compliance check errored — held for review",
              created_at: new Date().toISOString(),
            }), { table: "social_publish_log", flow: "social_publish_log_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })

            results.push({
              postId: post.id,
              status: "failed",
              platform: post.platform,
              error: "Compliance check errored",
            })
            continue
          }
        }

        // platform='all' → fan out to EVERY active connected account for the
        // brokerage (the "post to every platform" selection). One source row,
        // N platform publishes, per-platform logging. Content is already
        // compliance-checked above.
        if (post.platform === "all") {
          // WAVE 157 (lane 157C, owner D17): "every platform" means every platform of the AUTHOR'S OWN connected accounts. This read
          // used to take every active account of the brokerage — every other agent's personally connected account included — and
          // posted to all of them with no setting and no owner opt-in. Reaching other agents is the coordinated-posting door
          // (lib/social/coordinated-posting.ts), opt-in per destination and OFF by default. A post with no author fans out nowhere.
          if (!post.user_id) throw new Error("platform=all names no author — whose accounts would it post to? Not posted")
          const { data: accounts, error: allAcctErr } = await supabase
            .from("social_media_accounts")
            .select("id, platform, access_token, account_id, user_id, scope")
            .eq("brokerage_id", post.brokerage_id)
            .eq("user_id", post.user_id)
            .eq("is_active", true)
          if (allAcctErr) throw new Error(`the author's connected accounts could not be read (${allAcctErr.message}) — not posted`)
          // Stored tokens are enc:v1 envelopes (legacy plaintext passes through) — decrypt before use.
          // 157C round 2: only connections that name a REAL provider identity (never the placeholder / a Page not yet chosen).
          const { connectionIdentityVerdict: identityOf } = await import("@/lib/social/coordinated-posting")
          const connected = (accounts ?? []) as Array<{ id: string; platform: string; access_token: string; account_id: string; user_id: string | null; scope: string | null }>
          // LV-COMMS: an account the fan-out may not use is a channel that did not get the post, reported as held. One already
          // sent before the hold was placed keeps its receipt.
          const { postingAccountVerdict: verdictFor, HELD_WHY, holdScheduledPost } = await import("@/lib/social/coordinated-posting")
          const channels: Array<{ platform: string; ok: boolean; error?: string; unknown?: boolean; deferred?: boolean; warning?: string; retryAfterMs?: number; uncounted?: boolean }> = connected.filter((a) => !identityOf(a).ok)
            .map((a) => ({ platform: a.platform, ok: false, error: (identityOf(a) as { why?: string }).why ?? "this connection cannot post" }))
          const open: typeof connected = []
          let held = 0
          for (const a of connected.filter((x) => identityOf(x).ok)) {
            const may = await verdictFor(supabase as never, { brokerageId: post.brokerage_id, account: a, posterUserId: post.user_id, approverUserId: post.approved_by ?? null, postId: post.id })
            if (may.ok) { open.push(a); continue }
            const { data: already, error: alreadyErr } = await supabase.from("social_publish_log").select("id").eq("social_post_id", post.id).eq("account_id", a.id).eq("publish_status", "published").limit(1)
            if (alreadyErr) throw new Error(`the channel ${a.platform} could not be checked (${alreadyErr.message}) — not posted`)
            if (already?.length) { channels.push({ platform: a.platform, ok: true }); continue }
            held++
            const error = `not posted, held: ${may.why}`
            channels.push({ platform: a.platform, ok: false, error })
            await sentinelWrite(supabase, supabase.from("social_publish_log").insert({
              social_post_id: post.id, brokerage_id: post.brokerage_id, platform: a.platform,
              publish_status: "failed", error_message: error, created_at: new Date().toISOString(),
            }), { table: "social_publish_log", flow: "social_publish_log_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
          }
          const targets = open.map((a) => decryptSecretFields(a, ["access_token"]))
          if (held && targets.length === 0 && !channels.some((c) => c.ok)) {
            const why = channels.map((c) => `${c.platform}: ${c.error}`).join("; ")
            const h = await holdScheduledPost(supabase, post, why, channels.every((c) => c.error?.includes(HELD_WHY)) ? "account" : "check")
            if (h.error) console.error(`[publish-social-posts] post ${post.id} park incomplete (still not posted): ${h.error}`)
            results.push({ postId: post.id, status: "skipped", platform: "all", error: why, channels })
            continue
          }
          // THE ROW'S CHANNELS are fixed at its first send and every one is judged, whatever is connected now.
          const { fanChannelsOf, goneNote } = await import("@/lib/social/coordinated-posting")
          const recorded = fanChannelsOf(post.post_brief)
          const same = (a: { id: string; platform: string; account_id: string }, f: { id: string; platform: string; ref: string }) => a.id === f.id || (a.platform === f.platform && a.account_id === f.ref)
          const fanOut = [...recorded, ...connected.filter((a) => !recorded.some((f) => same(a, f))).map((a) => ({ platform: a.platform, id: a.id, ref: a.account_id }))]
          if (fanOut.length !== recorded.length) {
            post.post_brief = { ...briefOf(post), fan_out: fanOut }
            const { error: fanErr } = await supabase.from("social_posts").update({ post_brief: post.post_brief }).eq("id", post.id)
            if (fanErr) throw new Error(`the post's channels could not be recorded (${fanErr.message}) — not posted`)
          }
          const disconnected: string[] = []
          for (const f of recorded.filter((f) => !connected.some((a) => same(a, f)))) {
            const { data: done, error: doneErr } = await supabase.from("agent_action_ledger").select("status, idempotency_key").eq("brokerage_id", post.brokerage_id).eq("action", "marketing.social.publish").eq("subject_id", post.id)
            const { data: logged, error: logErr } = await supabase.from("social_publish_log").select("id").eq("social_post_id", post.id).eq("account_id", f.id).eq("publish_status", "published").limit(1)
            const { data: still, error: stillErr } = await supabase.from("social_media_accounts").select("id").eq("id", f.id).eq("brokerage_id", post.brokerage_id).maybeSingle()
            if (doneErr || logErr || stillErr) throw new Error(`the channel ${f.platform} could not be checked (${(doneErr ?? logErr ?? stillErr)!.message}) — not posted`)
            const status = (done as Array<{ status: string; idempotency_key: string }> | null)?.find((r) => String(r.idempotency_key).endsWith(`:${post.id}:${f.platform}:${f.ref}`))?.status
            if (status === "executed" || logged?.length) channels.push({ platform: f.platform, ok: true })
            else if (status === "unknown") channels.push({ platform: f.platform, ok: false, unknown: true })
            else { disconnected.push(f.platform); channels.push({ platform: f.platform, ok: false, deferred: !!still, uncounted: !!still, retryAfterMs: 60 * 60_000, error: "disconnected" }) }
          }
          if (targets.length === 0 && !recorded.length) {
            await sentinelWrite(supabase, supabase.from("social_posts").update({
              status: "failed", error_message: "platform=all but no connected social accounts", updated_at: new Date().toISOString(),
            }).eq("id", post.id), { table: "social_posts", flow: "social_posts_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
            results.push({ postId: post.id, status: "failed", platform: "all", error: "no connected accounts" })
            continue
          }
          const fanPlacement: DisclosurePlacement = {}
          const fanDisclosures = await assembleSocialDisclosures(supabase, { brokerageId: post.brokerage_id, userId: post.user_id, placement: fanPlacement })
          const fanContent = appendDisclosures(post.content, fanDisclosures, fanPlacement)
          for (const acct of targets) {
            // No time left for another channel: it goes on the next tick (the channels already sent replay, never re-post).
            if (Date.now() > runStartedAt + PROVIDER_WAIT_MS - 30_000) { channels.push({ platform: acct.platform, ok: false, deferred: true, uncounted: true, error: "not reached yet" }); continue }
            try {
              // Wave 143 (lane 143F): the YouTube leg NAMES its privacy (resolved from the file's classification at
              // send time) — the fan-out used to publish with the publisher's default. A refused read throws into this
              // leg's own failure log; the other platforms are unaffected.
              let fanYoutubePrivacy: "public" | "private" | undefined
              if (String(acct.platform ?? "").toLowerCase() === "youtube") {
                const { resolveYouTubePrivacy } = await import("@/lib/video/youtube-publish")
                const priv = await resolveYouTubePrivacy(supabase, post)
                if (!priv.ok) throw new Error(`YouTube privacy could not be resolved — leg held: ${priv.reason}`)
                fanYoutubePrivacy = priv.privacyStatus
              }
              // 155G EGRESS: a media platform never receives a text-only post or the wrong media kind (no provider call).
              const { mediaEgressVerdict } = await import("@/lib/video/media-variant-contract")
              const fanEgress = mediaEgressVerdict(acct.platform, post.media_urls || [])
              if (!fanEgress.ok) throw new Error(`held at egress — ${fanEgress.reason}`)
              const pr = await publishToSocialPlatform(acct.platform, {
                content: fanContent, mediaUrls: post.media_urls || [],
                accessToken: acct.access_token, accountId: acct.account_id, hashtags: post.hashtags || [],
                privacyStatus: fanYoutubePrivacy, deadline: runStartedAt + PROVIDER_WAIT_MS, grantedScope: (acct as { scope?: string | null }).scope ?? null,
              }, { brokerageId: post.brokerage_id, postId: post.id, cycle: `${post.id}:${acct.platform}:${acct.account_id}`, actorUserId: post.user_id ?? null })
              channels.push({ platform: acct.platform, ok: pr.success, unknown: pr.outcomeUnknown, deferred: pr.deferred, uncounted: pr.uncounted, warning: pr.warning, retryAfterMs: pr.retryAfterMs, error: pr.success ? undefined : pr.error ?? "publish failed" })
              // ONE RECEIPT PER (post, channel): a replayed channel already has its own.
              const { data: prior } = pr.success
                ? await supabase.from("social_publish_log").select("id").eq("social_post_id", post.id).eq("platform", acct.platform).eq("account_id", acct.id).eq("publish_status", "published").limit(1)
                : { data: null }
              // Unknown and not-yet-sent are not failures: they get no 'failed' log row.
              if (!prior?.length && !pr.outcomeUnknown && !pr.deferred) await sentinelWrite(supabase, supabase.from("social_publish_log").insert({
                social_post_id: post.id, brokerage_id: post.brokerage_id, platform: acct.platform, account_id: acct.id,
                publish_status: pr.success ? "published" : "failed",
                external_post_id: pr.success ? (pr.externalPostId ?? null) : null,
                error_message: pr.success ? (pr.warning ?? null) : (pr.error ?? "publish failed"),
                published_at: pr.success ? new Date().toISOString() : null,
                created_at: new Date().toISOString(),
              }), { table: "social_publish_log", flow: "social_publish_log_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
              // Wave 142 (lane 142F): the fan-out's YouTube leg records its id on the asset too.
              if (pr.success && String(acct.platform ?? "").toLowerCase() === "youtube") {
                const { recordYouTubePublishOnAsset } = await import("@/lib/video/youtube-publish")
                const rec = await recordYouTubePublishOnAsset(supabase, {
                  id: post.id, brokerage_id: post.brokerage_id, platform: "youtube",
                  external_post_id: pr.externalPostId ?? null, media_urls: post.media_urls ?? null, post_brief: post.post_brief ?? null,
                })
                if (!rec.ok) console.error(`[publish-social-posts] YouTube id not recorded on the asset for post ${post.id} (fan-out): ${rec.reason}`)
              }
            } catch (fanErr) {
              channels.push({ platform: acct.platform, ok: false, error: (fanErr as Error).message })
              await sentinelWrite(supabase, supabase.from("social_publish_log").insert({
                social_post_id: post.id, brokerage_id: post.brokerage_id, platform: acct.platform,
                publish_status: "failed", error_message: (fanErr as Error).message, created_at: new Date().toISOString(),
              }), { table: "social_publish_log", flow: "social_publish_log_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
            }
          }
          // ONE FAILURE NEVER READS AS ALL-SUCCESS: the row is 'published' only when every channel was; otherwise 'failed', naming
          // what went out and what did not. A retry re-runs the fan-out and the ledger replays the channels that already posted.
          const sent = channels.filter((c) => c.ok).map((c) => c.platform)
          const checking = channels.filter((c) => c.unknown).map((c) => c.platform)
          const later = channels.filter((c) => c.deferred).map((c) => c.platform)
          const toSend = later.filter((p) => !disconnected.includes(p))
          const waits = channels.filter((c) => c.deferred && c.error !== "not reached yet" && c.error !== "disconnected").map((c) => `${c.platform}: ${c.error}`)
          const warnings = channels.flatMap((c) => (c.warning ? [c.warning] : []))
          const missed = channels.filter((c) => !c.ok && !c.unknown && !c.deferred && c.error !== "disconnected")
          const allOk = sent.length === channels.length && sent.length > 0
          // Unknown keeps the row 'publishing' for the reconciler; a channel not reached keeps it 'scheduled'.
          let status = allOk ? "published" : checking.length ? "publishing" : later.length ? "scheduled" : "failed"
          // Only a row that waited on a limit, the clock or a reconnection counts a deferral.
          const deferrals = Number(briefOf(post).deferrals ?? 0) + (status === "scheduled" && channels.some((c) => c.uncounted) ? 1 : 0)
          const gaveUp = deferrals >= MAX_DEFERRALS && status === "scheduled"
          if (gaveUp) status = "failed"
          if (sent.length && status !== "scheduled") await recordSocialPostOut(supabase, post, "all", null)
          const note = [
            sent.length ? `Partly published — posted to ${sent.join(", ")}.` : "Not published on any channel.",
            checking.length ? `Outcome unknown, checking: ${checking.join(", ")}.` : "",
            toSend.length ? `Still to send: ${toSend.join(", ")}.${waits.length ? ` ${waits.join("; ")}` : ""}` : "",
            goneNote(disconnected),
            gaveUp ? `Closed after ${deferrals} tries.` : "",
            missed.length ? `Not posted: ${missed.map((c) => `${c.platform} (${c.error})`).join("; ")}` : "",
          ].filter(Boolean).join(" ")
          const { error: fanoutStatusErr } = await supabase.from("social_posts").update({
            status,
            published_at: sent.length ? new Date().toISOString() : null,
            error_message: allOk ? warnings.join(" ") || null : [note, ...warnings].join(" "),
            ...(status === "scheduled" && (waits.length || disconnected.length) ? { scheduled_for: new Date(Date.now() + Math.max(15 * 60_000, ...channels.map((c) => c.retryAfterMs ?? 0))).toISOString() } : {}),
            post_brief: { ...briefOf(post), deferrals },
            updated_at: new Date().toISOString(),
          }).eq("id", post.id)
          // Closed on the bound: the author is told which platforms never got it, and why.
          if (gaveUp) {
            const unsent = later.join(" and ")
            const why = disconnected.length === later.length ? "for the account to be reconnected" : "for a provider limit"
            await tellAuthor(supabase, post, "A scheduled post was not posted", `Not posted to ${unsent}: closed after ${deferrals} waits ${why}.`)
          }
          if (warnings.length) await tellAuthor(supabase, post, "A post went out, not exactly as laid out", warnings.join(" "))
          if (fanoutStatusErr) console.error(`[publish-social-posts] fan-out outcome NOT saved on the post: ${fanoutStatusErr.message}`)
          results.push({ postId: post.id, status: allOk ? "published" : status === "failed" ? "failed" : "skipped", platform: "all", channels })
          continue
        }

        // Step 3: SELECT social_media_accounts WHERE id = post.social_account_id
        const { data: account, error: accountError } = await supabase
          .from("social_media_accounts")
          .select("id, platform, access_token, refresh_token, account_id, user_id, agent_id, scope")
          .eq("id", post.social_account_id).eq("brokerage_id", post.brokerage_id) // wave 156 (156N): only the POST's tenant's token — social_account_id arrives from request bodies
          .eq("is_active", true)
          .maybeSingle()

        // A SUPERVISOR'S HOLD parks the post (a lift re-queues it) — read whether or not the account is still connected.
        {
          const posting = await import("@/lib/social/coordinated-posting")
          const row = await supabase.from("social_media_accounts").select("user_id, platform").eq("id", post.social_account_id).eq("brokerage_id", post.brokerage_id).maybeSingle()
          const owner = row.data as { user_id?: string | null; platform?: string | null } | null
          const holds = owner?.user_id ? await posting.readSocialHolds(supabase, post.brokerage_id) : null
          if (row.error || (holds && !holds.ok)) throw new Error("Held: whether this account is still approved could not be checked — not posted.")
          if (holds?.ok && posting.isSocialHeld(holds.holds[posting.socialHoldKey(owner!.user_id!, String(owner!.platform))])) {
            const h = await posting.holdScheduledPost(supabase, post, posting.HELD_WHY, "account")
            if (h.error) console.error(`[publish-social-posts] post ${post.id} park incomplete (still not posted): ${h.error}`)
            results.push({ postId: post.id, status: "skipped", platform: post.platform, error: posting.HELD_WHY })
            continue
          }
        }

        if (accountError || !account) {
          throw new Error(`No active account found for social_account_id: ${post.social_account_id}`)
        }
        // 157C round 2 — A TENANT CONNECTION MUST NAME A REAL PROVIDER IDENTITY. A row still carrying the connect placeholder (the
        // user's own id), a Facebook login whose Page was never chosen, a personal profile or an unconfirmed identity reaches NO
        // provider: the post fails here with the plain reason and the fix (lib/social/coordinated-posting.ts connectionIdentityVerdict).
        {
          const { connectionIdentityVerdict } = await import("@/lib/social/coordinated-posting")
          const idv = connectionIdentityVerdict(account as { platform: string; account_id: string | null; user_id: string | null })
          if (!idv.ok) throw new Error(`Not posted — ${idv.why}`)
        }
        // TOMBSTONE (wave 160 integration): PUB's own "no borrowed seats" owner check stood here; SURVIVOR
        // lib/social/coordinated-posting.ts:1249 postingAccountVerdict (below), asked for coordinated posts too.
        // LV-COMMS G4 — the one question of whose account may carry this post (its author's, the brokerage channel, an opted-in
        // brokerage page), and never one a supervisor holds.
        {
          const { postingAccountVerdict } = await import("@/lib/social/coordinated-posting")
          const may = await postingAccountVerdict(supabase as never, { brokerageId: post.brokerage_id, account: account as never, posterUserId: post.user_id ?? null, approverUserId: post.approved_by ?? null, postId: post.id })
          if (!may.ok) throw new Error(may.why.startsWith("Held: ") ? may.why : `Not posted — ${may.why}`)
        }

        // Step 4: Append required real-estate disclosures (brokerage name +
        // license # + Equal Housing) resolved from the agent→brokerage settings
        // cascade, then publish. Final chokepoint, so every published post is
        // compliant by construction regardless of how it was created.
        const placement: DisclosurePlacement = {}
        const disclosures = await assembleSocialDisclosures(supabase, {
          brokerageId: post.brokerage_id,
          userId: post.user_id,
          placement,
        })
        const compliantContent = appendDisclosures(post.content, disclosures, placement)

        // Wave 143 (lane 143F; the 142K open item): a YouTube upload NAMES its privacy. It is decided HERE, at send
        // time, from the classification of the file about to leave (lib/video/youtube-publish.ts resolveYouTubePrivacy):
        // public marketing → public; one of our client / personal / unapproved videos → private; a refused read holds
        // the post (the catch below records it) — the publisher no longer has a default to fall back on.
        let youtubePrivacy: "public" | "private" | undefined
        if (String(post.platform ?? "").toLowerCase() === "youtube") {
          const { resolveYouTubePrivacy } = await import("@/lib/video/youtube-publish")
          const priv = await resolveYouTubePrivacy(supabase, post)
          if (!priv.ok) throw new Error(`YouTube privacy could not be resolved — post held: ${priv.reason}`)
          youtubePrivacy = priv.privacyStatus
          if (priv.privacyStatus === "private") console.warn(`[publish-social-posts] post ${post.id}: ${priv.detail}`)
        }

        // 155G EGRESS (lib/video/media-variant-contract.ts mediaEgressVerdict): a text-only post is never handed to a media
        // platform as "the video", and a video is never handed to a publisher here that posts images only — held before any
        // provider call; the catch below records it failed with the reason (never "published").
        const { mediaEgressVerdict } = await import("@/lib/video/media-variant-contract")
        const egress = mediaEgressVerdict(post.platform, post.media_urls || [])
        if (!egress.ok) throw new Error(`held at egress — ${egress.reason}`)

        const publishResult = await publishToSocialPlatform(post.platform, {
          content: compliantContent,
          mediaUrls: post.media_urls || [],
          accessToken: decryptSecret(account.access_token) as string, // enc:v1 envelope (legacy plaintext passes through)
          accountId: account.account_id,
          hashtags: post.hashtags || [],
          privacyStatus: youtubePrivacy, deadline: runStartedAt + PROVIDER_WAIT_MS, grantedScope: (account as { scope?: string | null }).scope ?? null,
        }, {
          // ACTION LEDGER (wave 98): one publish per (post, platform, account) — a post whose
          // 'published' flip failed is replayed on the next run, never re-posted.
          brokerageId: post.brokerage_id, postId: post.id,
          cycle: `${post.id}:${post.platform}:${account.account_id}`, actorUserId: post.user_id ?? null,
          // 157C: a coordinated destination is keyed by destination + content version, and its receipt names owner / campaign.
          ...(coordinatedLedger ? { idempotencyKey: coordinatedLedger.idempotencyKey, detail: coordinatedLedger.detail } : {}),
        })

        if (publishResult.success) {
          // Step 5a: On success
          // UPDATE social_posts SET status='published', published_at, external_post_id
          const { error: publishedStatusErr } = await supabase
            .from("social_posts")
            .update({
              status: "published",
              published_at: new Date().toISOString(),
              external_post_id: publishResult.externalPostId || null,
              error_message: publishResult.warning ?? null,
              updated_at: new Date().toISOString(),
            })
            .eq("id", post.id)
          if (publishedStatusErr) console.error(`[publish-social-posts] post published but NOT marked published (may be re-published): ${publishedStatusErr.message}`)

          if (publishResult.warning) await tellAuthor(supabase, post, "A post went out, not exactly as laid out", publishResult.warning)

          // ONE RECEIPT PER (post, channel) — and, 157C, per coordinated destination and version: a replay (a lost status flip, a
          // duplicate coordinated row, a reconciled post) records no second receipt, catalog version, engagement row or event.
          {
            const { data: own, error: ownErr } = await supabase.from("social_publish_log").select("id")
              .eq("social_post_id", post.id).eq("platform", post.platform).eq("publish_status", "published").limit(1)
            const { data: dest, error: destErr } = coordinated && publishResult.externalPostId
              ? await supabase.from("social_publish_log").select("id")
                .eq("brokerage_id", post.brokerage_id).eq("account_id", post.social_account_id)
                .eq("external_post_id", publishResult.externalPostId).eq("publish_status", "published").limit(1)
              : { data: null, error: null }
            if (ownErr || destErr) console.error(`[publish-social-posts] post ${post.id}: prior receipt check refused (${(ownErr ?? destErr)!.message}) — recording a receipt`)
            if (own?.length || dest?.length) {
              results.push({ postId: post.id, status: "published", platform: post.platform, externalPostId: publishResult.externalPostId })
              continue
            }
          }

          // THE VERSION THAT WENT OUT (owner ruling 20 — wave 145, lane 145Z; lane 145G Outside-lane 4): the exact text is
          // recorded against the post's humanized final (or as its own version), with the post's approval as the evidence.
          await recordSocialPostOut(supabase, post, post.platform, publishResult.externalPostId ?? null)

          // Wave 142 (lane 142F): a YouTube upload's id + url go BACK onto the asset it came from
          // (ai_video_projects.video_metadata.youtube + marketing_assets.metadata.youtube), so
          // campaigns, lead magnets and follow-up can reference the published video. Best-effort.
          if (String(post.platform ?? "").toLowerCase() === "youtube") {
            const { recordYouTubePublishOnAsset } = await import("@/lib/video/youtube-publish")
            const rec = await recordYouTubePublishOnAsset(supabase, {
              id: post.id, brokerage_id: post.brokerage_id, platform: post.platform,
              external_post_id: publishResult.externalPostId ?? null, media_urls: post.media_urls ?? null, post_brief: post.post_brief ?? null,
            })
            if (!rec.ok) console.error(`[publish-social-posts] YouTube id not recorded on the asset for post ${post.id}: ${rec.reason}`)
          }

          // INSERT social_publish_log with publish_status='published'
          await sentinelWrite(supabase, supabase.from("social_publish_log").insert({
            social_post_id: post.id,
            brokerage_id: post.brokerage_id,
            platform: post.platform,
            account_id: post.social_account_id,
            campaign_id: post.marketing_campaign_id ?? null,
            publish_status: "published",
            external_post_id: publishResult.externalPostId,
            error_message: publishResult.warning ?? null,
            published_at: new Date().toISOString(),
            created_at: new Date().toISOString(),
          }), { table: "social_publish_log", flow: "social_publish_log_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })

          // Seed a zeroed engagement-tracking row so the published post surfaces
          // in the social dashboard, which reads social_engagement_tracking.
          // (Previously wrote social_post_analytics, a table nothing reads.)
          await sentinelWrite(supabase, supabase.from("social_engagement_tracking").insert({
            social_post_id: post.id,
            brokerage_id: post.brokerage_id,
            platform: post.platform,
            impressions_count: 0,
            likes_count: 0,
            comments_count: 0,
            shares_count: 0,
            saves_count: 0,
            clicks_count: 0,
            leads_generated: 0,
            captured_at: new Date().toISOString(),
          }), { table: "social_engagement_tracking", flow: "social_engagement_tracking_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })

          // processKernelEvent(KernelEvent.SOCIAL_POST_PUBLISHED)
          // ONE EMIT (wave 101C): this row and its fan-out were two calls (an auditOnly emit, then a bare
          // processKernelEvent). One emitKernelEvent now — the reactor gets the lifecycleEventId. Equivalent:
          // same event/tenant/entity, and the reactor's reader for this event uses no metadata.
          await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
            entityType: "social_post",
            entityId: post.id,
            brokerageId: post.brokerage_id,
            event: KernelEvent.SOCIAL_POST_PUBLISHED,
            metadata: {
              platform: post.platform,
              external_post_id: publishResult.externalPostId,
              listing_id: post.listing_id,
              post_type: post.post_type,
            },
          }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })


          results.push({
            postId: post.id,
            status: "published",
            platform: post.platform,
            externalPostId: publishResult.externalPostId,
            ...(publishResult.warning ? { error: publishResult.warning } : {}),
          })
        } else if (publishResult.held) {
          // Waiting will not fix it: out of the queue, back to the author with the reason.
          const { error: parkErr } = await supabase.from("social_posts")
            .update({ status: "draft", error_message: publishResult.error ?? null, updated_at: new Date().toISOString() })
            .eq("id", post.id).eq("status", "publishing")
          if (parkErr) console.error(`[publish-social-posts] post ${post.id} hold NOT recorded (still not posted): ${parkErr.message}`)
          await tellAuthor(supabase, post, "A scheduled post is held", publishResult.error ?? "It could not be posted as made.")
          results.push({ postId: post.id, status: "skipped", platform: post.platform, error: publishResult.error })
        } else if (publishResult.deferred) {
          // Nothing is live and nothing is wrong with the post: it goes on a later tick. The ledger's failure cap bounds this.
          const deferrals = Number(briefOf(post).deferrals ?? 0) + (publishResult.uncounted ? 1 : 0)
          const gaveUp = deferrals >= MAX_DEFERRALS
          if (gaveUp) await tellAuthor(supabase, post, "A scheduled post was not posted", `Closed after ${deferrals} tries: ${publishResult.error ?? ""}`)
          const { error: deferErr } = await supabase.from("social_posts")
            .update({ status: gaveUp ? "failed" : "scheduled", post_brief: { ...briefOf(post), deferrals }, scheduled_for: new Date(Date.now() + (publishResult.retryAfterMs ?? 15 * 60_000)).toISOString(), error_message: publishResult.error ?? null, updated_at: new Date().toISOString() })
            .eq("id", post.id).eq("status", "publishing")
          if (deferErr) console.error(`[publish-social-posts] post ${post.id} retry NOT scheduled: ${deferErr.message}`)
          results.push({ postId: post.id, status: "skipped", platform: post.platform, error: publishResult.error })
        } else {
          // Step 5b: On failure
          throw new Error(publishResult.error || "Unknown publish error")
        }
      } catch (postError: any) {
        console.error(`[cron/publish-social-posts] Failed to publish post ${post.id}:`, postError.message)

        // Lane LV-COMMS: a HELD post (a check that could not run, a name or approval that could not be read) is not a failure — it
        // stays queued with the reason, and no provider was called.
        if (String(postError?.message).startsWith("Held: ")) {
          const { holdScheduledPost } = await import("@/lib/social/coordinated-posting")
          const h = await holdScheduledPost(supabase, post, postError.message, "check") // bounded (HELD_POST_MAX_HOLDS)
          if (h.error) console.error(`[publish-social-posts] post ${post.id} hold NOT recorded (still not posted): ${h.error}`)
          results.push({ postId: post.id, status: "skipped", platform: post.platform, error: postError.message })
          continue
        }

        // Get current retry count
        const retryCount = (post.error_count || 0) + 1

        // 157C: a coordinated destination whose outcome is UNKNOWN (timed out after dispatch, or the ledger refused to replay an
        // unknown) is NOT "failed" — it may be live. It stays 'publishing' (the cron never re-picks it) until the reconciler above
        // has asked the provider; the ledger row is the truth it reads.
        // Round 2: the same for EVERY post whose ledger row says the outcome is unknown — a person's retry is then reconciled first
        // (app/actions/social-media-automation.ts retryFailedPost → reconcileBeforeResend), never sent blind.
        {
          const { isOutcomeUnknownError } = await import("@/lib/social/coordinated-posting")
          let unknownOnLedger = coordinated
          if (!unknownOnLedger && isOutcomeUnknownError(postError?.message)) {
            const { data: unk, error: unkErr } = await supabase.from("agent_action_ledger").select("id")
              .eq("brokerage_id", post.brokerage_id).eq("action", "marketing.social.publish").eq("subject_id", post.id).eq("status", "unknown").limit(1)
            unknownOnLedger = !unkErr && Array.isArray(unk) && unk.length > 0
          }
          if (unknownOnLedger && isOutcomeUnknownError(postError?.message)) {
            const { error: unknownErr } = await supabase.from("social_posts")
              .update({ status: "publishing", error_message: "Outcome unknown — the provider did not confirm. Checking with the provider before any retry; it will not be posted twice.", error_count: retryCount, updated_at: new Date().toISOString() })
              .eq("id", post.id).eq("brokerage_id", post.brokerage_id)
            if (unknownErr) console.error(`[publish-social-posts] post ${post.id} unknown outcome NOT recorded: ${unknownErr.message}`)
            results.push({ postId: post.id, status: "failed", platform: post.platform, error: "outcome unknown — reconciling" })
            continue
          }
        }

        // UPDATE social_posts SET status='failed', error_message, retry_count+1
        const { error: failedStatusErr } = await supabase
          .from("social_posts")
          .update({
            status: "failed",
            error_message: postError.message,
            error_count: retryCount,
            updated_at: new Date().toISOString(),
          })
          .eq("id", post.id)
        if (failedStatusErr) console.error(`[publish-social-posts] failure NOT recorded on the post: ${failedStatusErr.message}`)

        // INSERT social_publish_log with publish_status='failed', error_message
        await sentinelWrite(supabase, supabase.from("social_publish_log").insert({
          social_post_id: post.id,
          brokerage_id: post.brokerage_id,
          platform: post.platform,
          publish_status: "failed",
          error_message: postError.message,
          created_at: new Date().toISOString(),
        }), { table: "social_publish_log", flow: "social_publish_log_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })

        // Wave 102C: ONE emit (row + fan-out) — the reactor forwards this metadata as the
        // social_post_failed signal payload (was {}), read by named keys.
        await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
          entityType: "social_post",
          entityId: post.id,
          brokerageId: post.brokerage_id,
          event: KernelEvent.SOCIAL_POST_FAILED,
          metadata: {
            platform: post.platform,
            error: postError.message,
            retry_count: retryCount,
            listing_id: post.listing_id,
          },
          agentUserId: null,
        }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

        results.push({
          postId: post.id,
          status: "failed",
          platform: post.platform,
          error: postError.message,
        })
      }
    }

    const published = results.filter((r) => r.status === "published").length
    const failed = results.filter((r) => r.status === "failed").length

    await recordCronSuccessAction({
      context_id: contextId,
      records_processed: results.length,
      output_count: published,
      metadata: { processed: results.length, published, failed, youtube_backfill: youtubeBackfill ? { tenants: youtubeBackfill.tenants, queued: youtubeBackfill.queued } : null },
    })

    return NextResponse.json({
      success: true,
      processed: results.length,
      results,
      timestamp: now.toISOString(),
    })
  } catch (error: any) {
    console.error("[cron/publish-social-posts] Cron error:", error)
    await recordCronFailureAction({ context_id: contextId, error, stage: "main-processing" })
    return NextResponse.json(
      { error: "Social publishing failed", message: error.message, context_id: contextId },
      { status: 500 }
    )
  }
}

/**
 * A held row leaves the head of the queue: its next attempt is moved on (the select takes only due rows), its author is told
 * once, and after UNVERIFIED_MAX_HOLDS it closes as failed. Coordinated holds are bounded by lane LV-COMMS's holdScheduledPost.
 */
async function holdUnverified(svc: ReturnType<typeof createServiceClient>, post: { id: string; brokerage_id?: string | null; user_id?: string | null; error_count?: number | null }, why: string, now: Date): Promise<void> {
  const n = (post.error_count ?? 0) + 1
  const expired = n >= UNVERIFIED_MAX_HOLDS
  const { data, error } = await svc.from("social_posts")
    .update(expired
      ? { status: "failed", error_count: n, error_message: `Not posted — closed after ${n} tries: ${why}`, updated_at: now.toISOString() }
      : { scheduled_for: new Date(now.getTime() + Math.min(15 * 2 ** (n - 1), 360) * 60_000).toISOString(), error_count: n, error_message: `Held — ${why}`, updated_at: now.toISOString() })
    .eq("id", post.id).eq("status", "scheduled").select("id")
  if (error || !data?.length) { if (error) console.error(`[publish-social-posts] post ${post.id} hold NOT recorded (still not posted): ${error.message}`); return }
  if ((n !== 1 && !expired) || !post.user_id || !post.brokerage_id) return
  const { error: toldErr } = await svc.from("notifications").insert({ user_id: post.user_id, brokerage_id: post.brokerage_id, type: "social_post_held", title: expired ? "A scheduled post was not posted" : "A scheduled post is held", body: expired ? `It could not be checked after ${n} tries, so it was closed: ${why}` : `It has not been posted and will be checked again: ${why}`, entity_type: "social_post", entity_id: post.id, priority: "medium", is_read: false, created_at: now.toISOString() })
  if (toldErr) console.error(`[publish-social-posts] post ${post.id}: author not told it is held (${toldErr.message})`)
}

async function tellAuthor(svc: ReturnType<typeof createServiceClient>, post: { id: string; brokerage_id?: string | null; user_id?: string | null }, title: string, body: string): Promise<void> {
  if (!post.user_id || !post.brokerage_id) return
  const { error } = await svc.from("notifications").insert({ user_id: post.user_id, brokerage_id: post.brokerage_id, type: "social_post_held", title, body, entity_type: "social_post", entity_id: post.id, priority: "medium", is_read: false, created_at: new Date().toISOString() })
  if (error) console.error(`[publish-social-posts] post ${post.id}: author not told (${error.message})`)
}
