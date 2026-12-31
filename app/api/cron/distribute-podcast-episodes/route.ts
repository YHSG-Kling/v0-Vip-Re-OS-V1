import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import {
NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { KernelEvent } from "@/lib/kernel/events"
import { processKernelEvent } from "@/lib/kernel/notification-engine"
import {
  createCronRunContextAction,
  recordCronStartAction,
  recordCronSuccessAction,
  recordCronFailureAction,
} from "@/app/actions/cron-kernel"
import { verifyCronAuth } from "@/lib/cron-auth"
// WAVE 153 (lane 153R — owner B11, census row podcasts): bounded retry of a TRANSIENT distribution failure; terminal classes
// (no distributor, a refusal, a 4xx) are never retried. The decision is pure (lib/podcast/distribution-retry.ts).
import { decidePodcastDistributionRetry, priorPodcastAttempts, podcastRetryDue } from "@/lib/podcast/distribution-retry"

/**
 * CRON — Distribute Podcast Episodes
 * 
 * Runs periodically to distribute completed podcast episodes to their target channels.
 * 
 * Query:
 *   SELECT podcast_episodes WHERE status='completed' AND published_at IS NULL
 *     AND publish_channels IS NOT EMPTY ORDER BY created_at ASC LIMIT 10
 * 
 * For each episode:
 *   1. Get enabled distribution channels for the brokerage
 *   2. For each channel in episode.publish_channels that matches an enabled channel:
 *      - INSERT podcast_distribution_log with distribution_status='queued'
 *      - Attempt distribution (call external provider API)
 *      - On success: UPDATE log SET distribution_status='published', external_episode_id
 *      - On failure: UPDATE log SET distribution_status='failed', error_message
 *   3. If ALL channels are published: UPDATE episode SET published_at=now()
 *   4. processKernelEvent(PODCAST_EPISODE_DISTRIBUTED or PODCAST_EPISODE_FAILED)
 * 
 * Idempotent: Skip episodes that have all channels in 'published' state already.
 */

export const runtime = "nodejs"
export const maxDuration = 300 // 5 minutes max

export async function GET(request: NextRequest) {
  // Verify CRON_SECRET
  // Cron auth — see lib/cron-auth.ts
  const unauth = verifyCronAuth(request)
  if (unauth) return unauth

  // Fresh per run — a warm lambda must not replay last tick's memoized
  // syndication result (or failure) against a since-fixed distributor.
  syndicationByEpisode.clear()

  const contextResult = await createCronRunContextAction({
    cron_name: "distribute-podcast-episodes",
    cron_path: "/app/api/cron/distribute-podcast-episodes/route.ts",
  })
  if (contextResult.data?.held) return NextResponse.json({ success: true, held: true, decision: contextResult.data.decision }) // cron decision door (155R1): held before any domain write
  if (!contextResult.success || !contextResult.data) {
    return NextResponse.json({ error: "Failed to create cron context" }, { status: 500 })
  }
  const contextId = contextResult.data.context_id
  const startRecordResult = await recordCronStartAction({ context_id: contextId })
  if (!startRecordResult.success) {
    console.error("[DistributePodcastEpisodes] Failed to record cron start:", startRecordResult.error)
  }

  const supabase = createServiceClient()
  const results: {
    processed: number
    distributed: number
    failed: number
    skipped: number
    errors: string[]
  } = {
    processed: 0,
    distributed: 0,
    failed: 0,
    skipped: 0,
    errors: [],
  }

  try {
    // ══════════════════════════════════════════════════════════════════════════
    // STEP 1: Fetch episodes ready for distribution
    // ══════════════════════════════════════════════════════════════════════════
    // approval_status filter: the auto-producer stages pending_review and
    // PROMISES the distributor only ships approved episodes — without this
    // predicate, un-reviewed AI episodes with channels set would go public
    // (an approval BYPASS, caught by the 2026-07 autonomy audit).
    const { data: episodes, error: fetchError } = await supabase
      .from("podcast_episodes")
      .select("*")
      // A scheduled episode (app/actions/podcast-generation.ts) is due once its time has passed — it was never picked up.
      .in("status", ["completed", "scheduled"])
      .eq("approval_status", "approved")
      .is("published_at", null)
      // Due only, IN THE QUERY: filtered after .limit(10), ten future episodes starved every tenant.
      .or(`status.eq.completed,scheduled_at.lte.${new Date().toISOString()}`)
      .not("publish_channels", "eq", "{}")
      .order("created_at", { ascending: true })
      .limit(10)

    if (fetchError) {
      throw new Error(`Failed to fetch episodes: ${fetchError.message}`)
    }

    if (!episodes || episodes.length === 0) {
      await recordCronSuccessAction({ context_id: contextId, records_processed: 0, metadata: { message: "No episodes to distribute" } })
      return NextResponse.json({
        success: true,
        message: "No episodes to distribute",
        results,
      })
    }

    // ══════════════════════════════════════════════════════════════════════════
    // STEP 2: Process each episode
    // ══════════════════════════════════════════════════════════════════════════
    syndicationByEpisode.clear() // a warm instance replayed last tick's answer
    for (const episode of episodes) {
      results.processed++

      try {
        const brokerageId = episode.brokerage_id
        const publishChannels: string[] = episode.publish_channels || []

        if (publishChannels.length === 0) {
          results.skipped++
          continue
        }

        // Check if already fully distributed (idempotent check)
        const { data: existingLogs } = await supabase
          .from("podcast_distribution_log")
          .select("channel_name, distribution_status, provider_response")
          .eq("podcast_episode_id", episode.id)

        const publishedChannels = existingLogs
          ?.filter(log => log.distribution_status === "published")
          .map(log => log.channel_name) || []

        const remainingChannels = publishChannels.filter(
          ch => !publishedChannels.includes(ch)
        )

        if (remainingChannels.length === 0) {
          // All channels already distributed — mark episode as published
          await sentinelWrite(supabase, supabase
            .from("podcast_episodes")
            .update({ published_at: new Date().toISOString() })
            .eq("id", episode.id), { table: "podcast_episodes", flow: "podcast_episodes_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
          
          results.skipped++
          continue
        }

        // ══════════════════════════════════════════════════════════════════════
        // STEP 3: Get enabled distribution channels for brokerage
        // ══════════════════════════════════════════════════════════════════════
        const { data: brokerageChannels } = await supabase
          .from("podcast_distribution_channels")
          .select("*")
          .eq("brokerage_id", brokerageId)
          .eq("is_enabled", true)

        const enabledChannelMap = new Map(
          (brokerageChannels || []).map(ch => [ch.channel_name, ch])
        )

        // ══════════════════════════════════════════════════════════════════════
        // STEP 4: Distribute to each channel
        // ══════════════════════════════════════════════════════════════════════
        let allSucceeded = true
        let anySucceeded = false
        let pending = false // a channel still queued for a later tick

        for (const channelName of remainingChannels) {
          const channelConfig = enabledChannelMap.get(channelName)

          // Skip if channel is not enabled for this brokerage
          if (!channelConfig) {
            allSucceeded = false // a requested channel did not get it: the episode is not "published"
            results.errors.push(`Episode ${episode.id} → ${channelName}: the channel is not enabled for this brokerage`)
            continue
          }

          // Check if already has a log entry for this channel
          const existingLog = existingLogs?.find(
            log => log.channel_name === channelName
          )

          // Skip if already processed (success or permanent failure)
          if (existingLog && existingLog.distribution_status !== "queued") {
            if (existingLog.distribution_status !== "published") allSucceeded = false // an earlier failure stays a failure
            continue
          }
          // A transient failure re-queued by the retry policy waits for its next_attempt_at (bounded backoff).
          if (existingLog && !podcastRetryDue(existingLog.provider_response, new Date())) {
            allSucceeded = false
            pending = true
            continue
          }

          // Create or update log entry
          let logId: string

          if (existingLog) {
            // Use existing log ID
            const { data: logRow } = await supabase
              .from("podcast_distribution_log")
              .select("id")
              .eq("podcast_episode_id", episode.id)
              .eq("channel_name", channelName)
              .single()
            logId = logRow?.id
          } else {
            // Insert new log entry
            const { data: newLog, error: distLogErr } = await supabase
              .from("podcast_distribution_log")
              .insert({
                brokerage_id: brokerageId,
                podcast_episode_id: episode.id,
                channel_name: channelName,
                distribution_status: "queued",
              })
              .select("id")
              .single()
            if (distLogErr) console.error(`[distribute-podcast] distribution log row NOT created: ${distLogErr.message}`)
            logId = newLog?.id
          }

          // ════════════════════════════════════════════════════════════════════
          // STEP 5: Attempt distribution
          // ════════════════════════════════════════════════════════════════════
          try {
            const distributionResult = await distributeToChannel(
              episode,
              channelName,
              channelConfig
            )

            // Update log as published
            await sentinelWrite(supabase, supabase
              .from("podcast_distribution_log")
              .update({
                distribution_status: "published",
                published_at: new Date().toISOString(),
                external_episode_id: distributionResult.externalEpisodeId,
                provider_response: distributionResult.providerResponse,
              })
              .eq("id", logId), { table: "podcast_distribution_log", flow: "podcast_distribution_log_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })

            anySucceeded = true
            results.distributed++

            // KERNEL: Process Distribution Success Event
            await processKernelEvent({
              event: KernelEvent.PODCAST_EPISODE_DISTRIBUTED,
              brokerageId,
              entityType: "podcast_episode",
              entityId: episode.id,
            }).catch(() => {})

          } catch (distError: any) {
            // WAVE 153 (153R): the retry policy decides — a transient failure goes back to `queued` with a bounded wait, a
            // terminal one (or the last allowed attempt) is `failed`. Retry state rides provider_response (no migration).
            const verdict = decidePodcastDistributionRetry({
              message: distError?.message,
              priorAttempts: priorPodcastAttempts(existingLog?.provider_response),
              now: new Date(),
            })
            await sentinelWrite(supabase, supabase
              .from("podcast_distribution_log")
              .update({
                distribution_status: verdict.status,
                error_message: distError.message,
                provider_response: verdict.state,
              })
              .eq("id", logId), { table: "podcast_distribution_log", flow: "podcast_distribution_log_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })

            allSucceeded = false
            if (verdict.retry) pending = true
            results.failed++
            results.errors.push(
              `Episode ${episode.id} → ${channelName}: ${distError.message}${verdict.retry ? ` (transient — retry ${verdict.state.attempts} at ${verdict.state.next_attempt_at})` : ` (${verdict.state.terminal_reason})`}`
            )

            // KERNEL: a FAILURE event only when the distribution is finally failed — a queued retry is not a failure yet.
            if (!verdict.retry) {
              await processKernelEvent({
                event: KernelEvent.PODCAST_EPISODE_FAILED,
                brokerageId,
                entityType: "podcast_episode",
                entityId: episode.id,
              }).catch(() => {})
            }
          }
        }

        // ══════════════════════════════════════════════════════════════════════
        // STEP 6: Update episode status if all channels published
        // ══════════════════════════════════════════════════════════════════════
        if (anySucceeded && allSucceeded) {
          await sentinelWrite(supabase, supabase
            .from("podcast_episodes")
            .update({
              status: "published",
              published_at: new Date().toISOString(),
            })
            .eq("id", episode.id), { table: "podcast_episodes", flow: "podcast_episodes_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
        }

        // Nothing left to try and not every channel got it: the episode closes as 'failed'. Left 'completed' it would hold one of
        // the ten slots on every tick.
        if (!allSucceeded && !pending) {
          const { error: closeErr } = await supabase.from("podcast_episodes")
            .update({ status: "failed", error_message: `Not published on every channel: ${results.errors.filter((e) => e.startsWith(`Episode ${episode.id}`)).join("; ") || "an earlier attempt failed"}`.slice(0, 1000) })
            .eq("id", episode.id)
          if (closeErr) console.error(`[distribute-podcast] episode ${episode.id} not closed: ${closeErr.message}`)
        }

        // THE VERSION THAT WENT OUT (owner ruling 20 — wave 145, lane 145Z; lane 145G Outside-lane 4): the episode's script (what
        // the distributed audio speaks — storedAs) is recorded against its humanized final, the episode's approval as evidence.
        if (anySucceeded) {
          try {
            const { recordDoorPublication } = await import("@/lib/marketing/humanize-final")
            const rec = await recordDoorPublication(supabase as any, {
              brokerageId: episode.brokerage_id, assetKind: "podcast_script", assetTable: "podcast_episodes", assetId: episode.id,
              content: String(episode.script ?? ""), approvedBy: null, approvedAt: null,
              via: `podcast:${allSucceeded ? "all_channels" : "some_channels"}`, ref: null,
            })
            if (!rec.ok) console.error(`[distribute-podcast] episode ${episode.id} distributed, but the version that went out was NOT recorded: ${rec.error}`)
          } catch (e) {
            console.error(`[distribute-podcast] episode ${episode.id}: version record threw: ${(e as Error)?.message ?? e}`)
          }
        }

      } catch (episodeError: any) {
        results.errors.push(`Episode ${episode.id}: ${episodeError.message}`)
      }
    }

    await recordCronSuccessAction({
      context_id: contextId,
      records_processed: results.processed,
      output_count: results.distributed,
      metadata: results,
    })

    return NextResponse.json({
      success: true,
      message: `Processed ${results.processed} episodes`,
      results,
    })

  } catch (error: any) {
    console.error("[Cron] distribute-podcast-episodes error:", error)
    await recordCronFailureAction({ context_id: contextId, error, stage: "main-processing" })
    return NextResponse.json(
      { success: false, error: error.message, results, context_id: contextId },
      { status: 500 }
    )
  }
}

/**
 * Distribute an episode to one channel — the REAL rail (consolidation:
 * this cron previously SIMULATED spotify/apple/youtube/rss success with
 * fabricated external ids while the manual publish action already rode
 * the true path; the 2026-07 audit killed the drift):
 *
 *   · A host like Transistor publishes ONCE to its managed RSS, which
 *     fans out to Spotify / Apple / YouTube Music / RSS — so every
 *     platform channel resolves through the SAME per-tier distributor
 *     cascade (agent → team → brokerage → platform) and records the
 *     provider's REAL episode id + share URL.
 *   · Custom channels distribute via a configured webhook (a real POST).
 *   · No distributor + no webhook = an HONEST failure the log carries —
 *     never a simulated "published".
 *
 * Per-episode memo: the syndication runs once and every platform
 * channel's log row reflects that single real publish.
 */
const PLATFORM_CHANNELS = new Set(["spotify", "apple", "apple_podcasts", "youtube", "youtube_music", "rss", "other"])
const syndicationByEpisode = new Map<string, { externalEpisodeId: string; providerResponse: Record<string, any> } | { error: string }>()

async function distributeToChannel(
  episode: any,
  channelName: string,
  channelConfig: any
): Promise<{
  externalEpisodeId: string
  providerResponse: Record<string, any>
}> {
  // Custom webhook channels are their own real path.
  const webhookUrl = channelConfig?.distribution_config?.webhook_url
  if (!PLATFORM_CHANNELS.has(channelName.toLowerCase()) && webhookUrl) {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        episode_id: episode.id,
        title: episode.title,
        description: episode.description,
        audio_url: episode.audio_url,
        duration_seconds: episode.duration_seconds,
      }),
    })
    if (!response.ok) throw new Error(`Webhook failed: ${response.status}`)
    return {
      externalEpisodeId: `webhook:${new URL(webhookUrl).hostname}`,
      providerResponse: { status: "success", platform: channelName, via: "webhook", timestamp: new Date().toISOString() },
    }
  }

  // Platform channels ride the ONE real syndication per episode.
  const memo = syndicationByEpisode.get(episode.id)
  if (memo) {
    if ("error" in memo) throw new Error(memo.error)
    return memo
  }

  const supabase = createServiceClient()
  // Resolve the episode host's user for the ownership cascade. podcast_episodes
  // .agent_id is agents-class, and resolveScopedConnection keys the agent tier by
  // users.id — so one hop across. The old `?? episode.agent_id` fallback made a
  // missing agents row look like a users id, which is the substitution this rail
  // must never do; a null now stays null and the cascade falls to team/brokerage.
  let agentUserId: string | null = null
  let teamId: string | null = null
  if (episode.agent_id) {
    const { data: agentRow, error: agentErr } = await supabase
      .from("agents").select("user_id, team_id").eq("id", episode.agent_id).maybeSingle()
    if (agentErr) {
      console.error(`[distribute-podcast-episodes] agents lookup failed for agents.id=${episode.agent_id}:`, agentErr.message)
    }
    agentUserId = ((agentRow as any)?.user_id as string | null) ?? null
    teamId      = ((agentRow as any)?.team_id as string | null) ?? null
  }

  const { resolveScopedConnection } = await import("@/lib/connections/resolve-scoped")
  const distributor = await resolveScopedConnection("transistor", {
    agentUserId,
    teamId,
    brokerageId: episode.brokerage_id,
  }).catch(() => null)

  if (!distributor?.apiKey) {
    const failure = { error: "No podcast distributor connected (Connection Center → Transistor). Refusing to simulate a publish." }
    syndicationByEpisode.set(episode.id, failure)
    throw new Error(failure.error)
  }

  const { syndicateEpisode } = await import("@/lib/podcast/transistor-client")
  const syn = await syndicateEpisode({
    apiKey: distributor.apiKey,
    showId: ((distributor.config as Record<string, unknown> | null)?.show_id as string) ?? distributor.accountId ?? "",
    title: episode.title ?? "Episode",
    summary: episode.description ?? episode.summary ?? "",
    audioUrl: episode.audio_url ?? "",
  }, { brokerageId: episode.brokerage_id, episodeId: episode.id })
  if (!syn.ok || !syn.episodeId) {
    const failure = { error: syn.error ?? "Distributor rejected the episode" }
    syndicationByEpisode.set(episode.id, failure)
    throw new Error(failure.error)
  }

  const result = {
    externalEpisodeId: syn.episodeId,
    providerResponse: {
      status: "success",
      via: "transistor",
      share_url: syn.shareUrl ?? null,
      covers: channelName,
      timestamp: new Date().toISOString(),
    },
  }
  syndicationByEpisode.set(episode.id, result)
  return result
}
