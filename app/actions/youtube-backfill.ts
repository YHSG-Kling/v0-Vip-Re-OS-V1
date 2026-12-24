"use server"

// app/actions/youtube-backfill.ts — the DOOR for "send my approved videos to the connected YouTube channel now" (wave 143, lane 143F; closes
// the 142K "YouTube connect backfill" item beside the cron net, which is the backup).
// The work is lib/video/youtube-publish.ts backfillYouTubeAutoPublish: the tenant's approved, non-personal public-marketing videos that were
// finished before the channel was connected are queued as YouTube posts (the publish-social-posts cron sends them; privacy is decided at SEND
// time from the file's classification). Every export is a public endpoint: the tenant comes from the SESSION, the caller must be on the tenant
// admin roster (queuing public posts for the brokerage's channel is a brokerage act), and the tenant's own video_auto_publish policy still
// governs — an off or unreadable policy queues nothing and says so.

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { resolveTenantAdmin } from "@/lib/auth/resolve-user-role"

export async function queueApprovedVideosToYouTubeAction(): Promise<
  | { success: true; examined: number; queued: number; alreadyQueued: number; skipped: Array<{ id: string; reason: string }>; note: string | null }
  | { success: false; error: string }
> {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId || !ctx.userId) return { success: false, error: "Not authenticated" }
    const supabase = await createClient()
    const admin = await resolveTenantAdmin(supabase, ctx.userId, { user_type: ctx.userType, brokerage_id: ctx.brokerageId })
    if (!admin.ok) return { success: false, error: `Could not resolve your permissions: ${admin.error}` }
    if (!admin.isTenantAdmin) return { success: false, error: "Only a broker, an admin, a team lead or a compliance officer can queue the brokerage's videos for YouTube." }
    // WAVE 155 (155R17): the receipt — the SESSION's tenant admin and tenant; queuing public posts is a COMMUNICATION act.
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const brokerageId = ctx.brokerageId
    const out = await ledgerSessionAction({ brokerageId, action: "marketing.youtube_backfill.queue", actor: { type: "user", userId: ctx.userId }, subject: { type: "brokerage", id: brokerageId }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED" }, async () => {
    const { backfillYouTubeAutoPublish } = await import("@/lib/video/youtube-publish")
    const r = await backfillYouTubeAutoPublish(createServiceClient(), brokerageId, { limit: 10 })
    return { success: true as const, examined: r.examined, queued: r.queued, alreadyQueued: r.alreadyQueued, skipped: r.skipped, note: r.note ?? null }
    })
    return "examined" in out ? out : { success: false, error: out.error ?? "Failed to queue the videos for YouTube" }
  } catch (e) {
    return { success: false, error: (e as Error)?.message ?? "Failed to queue the videos for YouTube" }
  }
}

/**
 * May this viewer be offered "Send approved videos to YouTube", and is there anything to send? (wave 159 round QZ, lane TC.)
 * The library's button counted approved SCRIPTS and stood enabled beside "No AI video made yet": a script is not a video, and the
 * queue sends only rendered files. This read answers from the SAME reader the queue uses (lib/video/youtube-publish.ts
 * readApprovedFinishedMarketingVideos), behind the SAME session gate — tenant from the session, tenant-admin roster — so the
 * button and the action can never disagree. A pure read: nothing is written, nothing is queued. A refused read is an error,
 * never a 0 ("nobody checked" must not render as "nothing to send").
 */
export type YouTubeQueueStatus =
  | { success: true; canQueue: false; finishedVideos: null; notYetQueued: null }
  | { success: true; canQueue: true; finishedVideos: number; notYetQueued: number }
  | { success: false; error: string }

export async function youtubeQueueStatusAction(): Promise<YouTubeQueueStatus> {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId || !ctx.userId) return { success: false, error: "Not authenticated" }
    const supabase = await createClient()
    const admin = await resolveTenantAdmin(supabase, ctx.userId, { user_type: ctx.userType, brokerage_id: ctx.brokerageId })
    if (!admin.ok) return { success: false, error: `Could not resolve your permissions: ${admin.error}` }
    if (!admin.isTenantAdmin) return { success: true, canQueue: false, finishedVideos: null, notYetQueued: null }
    const { readApprovedFinishedMarketingVideos, isQueuedOrOnYouTube } = await import("@/lib/video/youtube-publish")
    const read = await readApprovedFinishedMarketingVideos(createServiceClient(), ctx.brokerageId)
    if (read.error) return { success: false, error: `Couldn't check your finished videos: ${read.error}` }
    return { success: true, canQueue: true, finishedVideos: read.rows.length, notYetQueued: read.rows.filter((r) => !isQueuedOrOnYouTube(r)).length }
  } catch (e) {
    return { success: false, error: (e as Error)?.message ?? "Couldn't check your finished videos" }
  }
}
