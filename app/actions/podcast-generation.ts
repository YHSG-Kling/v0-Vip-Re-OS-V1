"use server"

import { bestEffort } from "@/lib/db/best-effort"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
// Was `import { put } from "@vercel/blob"`. Survivor:
// lib/remotion/media-host.ts#hostRenderedMedia → Supabase `media` (published
// audio and cover art are fetched unauthenticated by podcast clients).
import { hostRenderedMedia } from "@/lib/remotion/media-host"
import { getAgentContext } from "@/lib/identity/get-agent-context"
// (wave 156, 156S) the ElevenLabs SDK adapter is no longer called here — synthesizeVoice goes through synthesizeSpeech.
import { resolveScopedConnection } from "@/lib/connections/resolve-scoped"
import { syndicateEpisode, type SyndicateEpisodeResult } from "@/lib/podcast/transistor-client"
import { generateTextRouted } from "@/lib/ai/models"
import { incrementFeatureUsage } from "@/lib/kernel/0.1-feature-access"
import { mayUseFeature } from "@/lib/billing/billing-access"
import { DEFAULT_LANGUAGE } from "@/lib/video/multilingual-reel"
import { resolveProvider } from "@/lib/kernel/providers"
import { applyBrandVoice } from "@/lib/kernel/brand-voice"
import { checkBrandCompliance } from "@/lib/kernel/brand-compliance"
import { KernelEvent } from "@/lib/kernel/events"
import { processKernelEvent } from "@/lib/kernel/notification-engine"
import { VIDEO_FINISHED_STATUSES } from "@/lib/video/video-pipeline-reaper-policy"
import { getStaffAgentContext } from "@/lib/auth/require-caller"

/**
 * AI Podcast Generation Actions
 * Automated podcast creation from keywords/scripts with voice synthesis
 * 
 * Kernel Wiring (Layer 9.8):
 * - canAccessFeature('podcast_generation') before any write
 * - resolveProvider({ providerType: 'video', actorContext }) for voice synthesis via heygen stack
 * - applyBrandVoice() on script/show notes before saving
 * - evaluateOutbound() on script — block if compliance fails (createPodcastEpisode: now inside
 *   lib/kernel/content-creators.ts, wave 85F)
 * - checkBrandCompliance(contentType='podcast') after episode is saved
 * - processKernelEvent(PODCAST_EPISODE_GENERATED) after status='completed'
 * - processKernelEvent(PODCAST_EPISODE_DISTRIBUTED) for each channel success
 * - processKernelEvent(PODCAST_EPISODE_FAILED) for each channel failure
 */

// Create a new podcast episode from script or keywords
export async function createPodcastEpisode(params: {
  title: string
  description?: string
  script?: string
  keywords?: string[]
  templateId?: string
  voiceId?: string
  category?: string
  sourceVideoProjectId?: string
  sourceVideoAssetId?: string
  marketingCampaignId?: string
  publishChannels?: string[]
}): Promise<{
  success: boolean
  episode?: Record<string, any>
  brandVoiceNotes?: string[]
  complianceWarnings?: string[]
  violations?: string[]
  error?: string
}> {
  // TOMBSTONE (wave 85F, §1.1). The feature gate, provider/template/voice resolution, the
  // script writer, brand voice, the outbound compliance gate, the podcast_episodes insert,
  // the template use counter, the usage counter and the post-save brand check MOVED to the one
  // creator, lib/kernel/content-creators.ts createPodcastEpisode. The voice webhook has no
  // cookie session and was refused "Missing agent context" here, then fell back to a raw
  // service-role insert in lib/wizard-staging/content-staging.ts (merged onto the same
  // creator). The unwired lib/kernel/marketing.ts createPodcastEpisodeKernel merged onto it
  // too. Closed in the move: podcast_templates was read by id with no tenant predicate, and
  // the campaign / source-video ids were written unverified. This door keeps the SESSION.
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.userId || !ctx.brokerageId) {
      return { success: false, error: "Not authenticated" }
    }
    const { createPodcastEpisode: fileEpisode } = await import("@/lib/kernel/content-creators")
    return await fileEpisode({
      ctx: { userId: ctx.userId, brokerageId: ctx.brokerageId, agentId: ctx.agentId ?? undefined },
      ...params,
    })
  } catch (error: any) {
    console.error("[podcast] Error creating podcast episode:", error)
    return { success: false, error: error?.message ?? "Failed to create podcast episode" }
  }
}

// TOMBSTONE (wave 85F, §1.1/§5): generateScriptFromKeywords (private) MOVED to
// lib/kernel/content-creators.ts writePodcastScript. It wrote with a bare "podcast script
// writer" system prompt and no post-check; the survivor puts buildComplianceSystemBlocks in
// the system prompt, pre-checks the brief for fair housing, and grades the draft with
// postcheckScript via gradeWrittenCopy (a hard fair-housing or blocking-phrase flag refuses
// it; warnings pass through).

// Public wrapper: generate a draft script from a topic / keywords for the wizard.
// Returns the draft script PLUS a brand-voice compliance summary so the UI can
// surface violations before the user proceeds.
export async function generatePodcastScriptDraft(params: {
  topic?: string
  keywords?: string[]
  category?: string
}): Promise<{
  success: boolean
  script?: string
  brandVoice?: { passed: boolean; violations: string[]; suggestions: string[] }
  error?: string
}> {
  try {
    const ctx = await getAgentContext()
    if (!ctx.userId || !ctx.brokerageId) return { success: false, error: "Not authenticated" }

    const seed: string[] = []
    if (params.topic?.trim()) seed.push(params.topic.trim())
    if (params.keywords?.length) seed.push(...params.keywords)
    if (seed.length === 0) return { success: false, error: "Provide a topic or at least one keyword." }

    // The one compliance-first writer (lib/kernel/content-creators.ts writePodcastScript).
    const { writePodcastScript } = await import("@/lib/kernel/content-creators")
    const written = await writePodcastScript({
      ctx: { userId: ctx.userId, brokerageId: ctx.brokerageId },
      keywords: seed,
      category: params.category,
    })
    if (!written.success) return { success: false, error: written.error }
    const script = written.script

    // Run brand-voice check so the UI can show pass/fail before the user advances.
    const bv = await applyBrandVoice({
      brokerageId:   ctx.brokerageId,
      actorUserId:   ctx.userId,
      actorRole:     "agent",
      journeyType:   "buyer",
      persona:       "first_time",
      messageType:   "social",
      content:       script,
    })
    return {
      success: true,
      script,
      brandVoice: {
        passed:      bv.violations.length === 0,
        violations:  bv.violations,
        suggestions: bv.notes ?? [],
      },
    }
  } catch (error: any) {
    return { success: false, error: error?.message ?? "Failed to generate script" }
  }
}

// Generate audio from script using voice synthesis
export async function generatePodcastAudio(episodeId: string) {
  // Get agent context for proper FK relationships and kernel calls
  let agentContext: { userId: string; agentId: string; brokerageId: string }
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.agentId) return { success: false, error: "Missing agent context" }
    if (!ctx.brokerageId) return { success: false, error: "Missing agent context" }
    agentContext = {
      userId: ctx.userId,
      agentId: ctx.agentId,
      brokerageId: ctx.brokerageId,
    }
  } catch {
    return { success: false, error: "Not authenticated" }
  }

  const { userId, agentId, brokerageId } = agentContext
  const supabase = await createClient()
  const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
  return resultFamily(await ledgerSessionAction({ brokerageId: brokerageId, action: "podcast.episode_audio.generate", actor: { type: "user", userId: userId, agentId: agentId }, subject: { type: "podcast_episode", id: episodeId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {

  try {
    // ══════════════════════════════════════════════════════════════════════════
    // KERNEL GATE: Feature Access Check
    // ══════════════════════════════════════════════════════════════════════════
    const accessCheck = await mayUseFeature(userId, "podcast_generation")
    if (!accessCheck.allowed) {
      return { success: false, error: accessCheck.reason || "Feature access denied" }
    }

    // Get episode
    const { data: episode, error: episodeError } = await supabase
      .from("podcast_episodes")
      .select("*")
      .eq("id", episodeId)
      .eq("brokerage_id", brokerageId)
      .single()

    if (episodeError) throw episodeError
    if (episode.agent_id !== agentId) {
      return { success: false, error: "Unauthorized" }
    }

    // Require a real ElevenLabs voice id before kicking off generation.
    // "default" is a sentinel value indicating no voice clone was configured —
    // surfacing a clear error here prevents silent empty-buffer failures downstream.
    if (!episode.primary_voice_id || episode.primary_voice_id === "default") {
      return {
        success: false,
        error: "Voice clone not configured. Set up your ElevenLabs voice clone at /dashboard/videos/voice before generating podcast audio.",
      }
    }

    // ══════════════════════════════════════════════════════════════════════════
    // KERNEL: Resolve Provider (video stack for voice synthesis)
    // ══════════════════════════════════════════════════════════════════════════
    const provider = await resolveProvider({
      providerType: "video",
      actorContext: {
        userId,
        brokerageId,
        teamId: undefined,
      },
    })

    // Update status to generating
    await bestEffort(supabase
      .from("podcast_episodes")
      .update({
        status: "generating",
        generation_started_at: new Date().toISOString(),
      })
      .eq("id", episodeId), "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent")

    // Break script into segments
    const segments = parseScriptIntoSegments(episode.script)

    // Generate audio for each segment using voice synthesis
    const audioSegments = await Promise.all(
      segments.map(async (segment: any, index: number) => {
        const audioBuffer = await synthesizeVoice(
          segment.text, 
          episode.primary_voice_id, 
          episode.voice_settings,
          provider.providerKey,
          brokerageId,
        )

        // The old key was a BARE `podcast-…-segment-N.mp3` at the store root,
        // shared by every tenant. Now brokerage-prefixed like every other
        // object we write.
        const segUrl = await hostRenderedMedia(
          createServiceClient(),
          `${brokerageId}/podcast/segments/${episodeId}-${index}.mp3`,
          audioBuffer,
          "audio/mpeg",
          "media",
        )

        // No podcast_segments row: intermediate render artifacts retired —
        // episodes carry the consumable audio (open-loop sweep).
        return { url: segUrl, duration: segment.estimatedDuration, buffer: audioBuffer }
      })
    )

    // WAVE 143 (lane 143F) — THE EPISODE IS THE WHOLE SHOW. This used to read "Combine all audio segments (in production, use FFmpeg or
    // similar). For now, we'll just use the first segment as the full audio" — so a manual episode of intro + main + outro published the
    // INTRO alone while recording the sum of the segments' ESTIMATED durations. The segments are now joined into ONE file, levelled to the
    // podcast target (−16 LUFS / −1 dBTP) and MEASURED (lib/podcast/episode-audio.ts); the recorded duration is the file's own. A segment
    // that is not playable audio (a TTS error body) or an assembly that fails FAILS the generation — an episode is never half a show.
    const { assemblePodcastEpisode } = await import("@/lib/podcast/episode-audio")
    const { probeMp3 } = await import("@/lib/podcast/episode-audio-spec")
    const assembled = await assemblePodcastEpisode(audioSegments.map((s) => s.buffer), { title: episode.title ?? undefined })
    // A ONE-segment script needs no assembly: if ffmpeg is unavailable the lone segment IS the whole show — it still has to PROBE as
    // an MP3 (a TTS error body is never an episode). Two or more segments with no assembler would be half a show: that fails loud.
    const loneProbe = audioSegments.length === 1 ? probeMp3(audioSegments[0].buffer) : null
    if (!assembled.ok && !(loneProbe && loneProbe.ok)) throw new Error(`Podcast audio could not be assembled: ${assembled.ok ? "" : assembled.error}`)
    const episodeBytes = assembled.ok ? assembled.buffer : audioSegments[0].buffer
    if (!assembled.ok) console.warn(`[podcast-generation] episode ${episodeId}: single-segment audio published WITHOUT loudness levelling (${assembled.error})`)
    const finalAudioUrl = await hostRenderedMedia(
      createServiceClient(),
      `${brokerageId}/podcast/episodes/${episodeId}.mp3`,
      episodeBytes,
      "audio/mpeg",
      "media",
    )
    const totalDuration = (assembled.ok ? assembled.facts.durationSeconds : null) ?? audioSegments.reduce((sum, seg) => sum + seg.duration, 0)

    // Update episode with final audio
    const { data: completedEpisode, error: episodeDoneErr } = await supabase
      .from("podcast_episodes")
      .update({
        audio_url: finalAudioUrl,
        duration_seconds: Math.round(totalDuration),
        status: "completed",
        generation_completed_at: new Date().toISOString(),
        segments: audioSegments.map(({ url, duration }) => ({ url, duration })), // the audio buffers never reach the row
      })
      .eq("id", episodeId)
      .select()
      .single()
    if (episodeDoneErr) console.error(`[podcast-generation] episode NOT marked completed: ${episodeDoneErr.message}`)

    // ══════════════════════════════════════════════════════════════════════════
    // KERNEL: Process Episode Generated Event
    // ══════════════════════════════════════════════════════════════════════════
    await processKernelEvent({
      event: KernelEvent.PODCAST_EPISODE_GENERATED,
      brokerageId,
      entityType: "podcast_episode",
      entityId: episodeId,
    }).catch(err => {
      console.error("[Podcast] Kernel event processing failed (non-blocking):", err)
    })

    // ══════════════════════════════════════════════════════════════════════════
    // KERNEL: Increment Feature Usage
    // ══════════════════════════════════════════════════════════════════════════
    await incrementFeatureUsage(userId, "podcast_generation")

    return { success: true, audioUrl: finalAudioUrl, duration: totalDuration, episode: completedEpisode }
  } catch (error: any) {
    console.error("[v0] Error generating podcast audio:", error)

    // Update status to failed
    await bestEffort(supabase
      .from("podcast_episodes")
      .update({
        status: "failed",
        error_message: error.message,
      })
      .eq("id", episodeId), "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent")

    // ══════════════════════════════════════════════════════════════════════════
    // KERNEL: Process Episode Failed Event
    // ══════════════════════════════════════════════════════════════════════════
    await processKernelEvent({
      event: KernelEvent.PODCAST_EPISODE_FAILED,
      brokerageId,
      entityType: "podcast_episode",
      entityId: episodeId,
    }).catch((err) => console.error("[podcast] kernel event PODCAST_EPISODE_FAILED failed:", err))

    return { success: false, error: error.message }
  }
  }))
}

// Parse script into segments (intro, main, outro)
function parseScriptIntoSegments(script: string) {
  const segments = []
  const lines = script.split("\n").filter((line) => line.trim())

  // Simple segmentation logic
  if (lines.length <= 3) {
    segments.push({ type: "main", text: script, estimatedDuration: 60 })
  } else {
    // First paragraph as intro
    segments.push({
      type: "intro",
      text: lines.slice(0, 2).join(" "),
      estimatedDuration: 30,
    })

    // Middle paragraphs as main
    segments.push({
      type: "main",
      text: lines.slice(2, -2).join(" "),
      estimatedDuration: 120,
    })

    // Last paragraph as outro
    segments.push({
      type: "outro",
      text: lines.slice(-2).join(" "),
      estimatedDuration: 30,
    })
  }

  return segments
}

// Synthesize voice using ElevenLabs (the platform voice-clone engine; no HeyGen).
// Throws on failure so callers surface a real error to the user — never returns an empty buffer.
async function synthesizeVoice(
  text: string,
  voiceId: string,
  settings: any,
  providerKey: string = "elevenlabs",
  brokerageId: string | null = null,
): Promise<Buffer> {
  if (!voiceId) {
    throw new Error(
      "Voice not configured. Set up your voice clone in Settings → Voice & Avatar Setup before generating audio."
    )
  }

  // Voice synthesis is ElevenLabs ONLY (no HeyGen). The providerKey arg is retained
  // for caller backward-compat but always resolves to ElevenLabs.
  void providerKey
  // ElevenLabs
  if (!process.env.ELEVENLABS_API_KEY) {
    throw new Error("ELEVENLABS_API_KEY is not configured. Contact your administrator to enable ElevenLabs voice synthesis.")
  }
  // THE PAID VOICE DOOR (wave 156, lane 156S): this called the ElevenLabs SDK adapter directly — no budget, no receipt,
  // no booking. It now goes through lib/voice/elevenlabs-tts.ts synthesizeSpeech (the session tenant's vendor budget
  // before the call, a receipt, the characters booked once on success) — same model, same voice settings as before.
  const { synthesizeSpeech } = await import("@/lib/voice/elevenlabs-tts")
  const response = await synthesizeSpeech({
    voiceId,
    text,
    modelId: "eleven_monolingual_v1",
    voiceSettings: settings,
    brokerageId,
  })

  if (!response.success || !response.audioBuffer) {
    throw new Error(`ElevenLabs voice synthesis failed: ${response.error ?? response.errorCode ?? "unknown"}`)
  }

  return response.audioBuffer
}

// Get all podcast episodes for agent
export async function getPodcastEpisodes(filters?: { status?: string; category?: string }) {
  const { userId, agentId, brokerageId } = await getAgentContext()
  if (!userId || !brokerageId) {
    return { success: false, error: "Missing agent context", episodes: [] }
  }
  // Authenticated but no agent profile ⇒ no episodes are yours. Empty list,
  // not a filter on null.
  if (!agentId) return { success: true, episodes: [] }
  const supabase = await createClient()

  try {
    let query = supabase.from("podcast_episodes").select("*").eq("agent_id", agentId).eq("brokerage_id", brokerageId).order("created_at", { ascending: false })

    if (filters?.status) {
      query = query.eq("status", filters.status)
    }

    if (filters?.category) {
      query = query.eq("category", filters.category)
    }

    const { data: episodes, error } = await query

    if (error) throw error

    return { success: true, episodes: episodes || [] }
  } catch (error: any) {
    console.error("[v0] Error fetching podcast episodes:", error)
    return { success: false, error: error.message, episodes: [] }
  }
}

// Publish podcast episode with kernel wiring.
// Optional `scheduledAt` (ISO string) — if in the future, the episode is set to
// status="scheduled" with `scheduled_at` populated; a separate cron job actually
// fires the distribution at the scheduled time.
async function loadPodcastTeamId(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<string | null> {
  try {
    const { data } = await supabase.from("users").select("team_id").eq("id", userId).maybeSingle()
    return (data?.team_id as string | null) ?? null
  } catch {
    return null
  }
}

export async function publishPodcastEpisode(
  episodeId: string,
  channels: string[],
  scheduledAt?: string | null,
) {
  // Get agent context for proper FK relationships and kernel calls
  let agentContext: { userId: string; agentId: string; brokerageId: string }
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.agentId) return { success: false, error: "Missing agent context" }
    if (!ctx.brokerageId) return { success: false, error: "Missing agent context" }
    agentContext = {
      userId: ctx.userId,
      agentId: ctx.agentId,
      brokerageId: ctx.brokerageId,
    }
  } catch {
    return { success: false, error: "Not authenticated" }
  }

  const { userId, agentId, brokerageId } = agentContext
  const supabase = await createClient()

  try {
    // ══════════════════════════════════════════════════════════════════════════
    // KERNEL GATE: Feature Access Check
    // ══════════════════════════════════════════════════════════════════════════
    const accessCheck = await mayUseFeature(userId, "podcast_generation")
    if (!accessCheck.allowed) {
      return { success: false, error: accessCheck.reason || "Feature access denied" }
    }

    // Get episode to verify ownership and run brand compliance
    const { data: episode, error: episodeError } = await supabase
      .from("podcast_episodes")
      .select("*")
      .eq("id", episodeId)
      .eq("brokerage_id", brokerageId)
      .single()

    if (episodeError) throw episodeError
    if (episode.agent_id !== agentId) {
      return { success: false, error: "Unauthorized" }
    }

    // NOTHING IS DISTRIBUTED UNAPPROVED (wave 159 round QZ pass 11, lane YN — the ruling in force: a podcast episode is published
    // content, approved by a seat THE ONE decision admits before it is distributed; "not yet decided", NULL included, is NOT
    // approved). TOMBSTONE: this door syndicated to the host (or scheduled) whatever approval_status the episode held, so an episode
    // nobody had decided went out the moment its agent clicked Publish. It reads 'approved' alone — the one value the distributor
    // (app/api/cron/distribute-podcast-episodes) ships — and every other state is refused before anything is written or sent.
    if (String((episode as { approval_status?: unknown }).approval_status ?? "") !== "approved") {
      return { success: false, error: "This episode is not approved yet, so nothing was published or scheduled. Once its audio is generated it is approved on the Approvals page by someone allowed to approve it; then publish it here." }
    }

    // ══════════════════════════════════════════════════════════════════════════
    // KERNEL: Check Brand Compliance Before Publishing
    // ══════════════════════════════════════════════════════════════════════════
    const complianceResult = await checkBrandCompliance({
      contentType: "podcast",
      contentId: episodeId,
      brokerageId,
    })

    if (!complianceResult.passed) {
      return {
        success: false,
        error: `Brand compliance failed: ${complianceResult.violations.join(", ")}`,
        violations: complianceResult.violations,
      }
    }

    // Determine if this is a scheduled publish (future) vs immediate.
    const scheduledTimestamp = scheduledAt ? new Date(scheduledAt) : null
    const isScheduled = scheduledTimestamp != null && scheduledTimestamp.getTime() > Date.now()

    // Update episode status and channels. 'published' is written only AFTER the host confirms (below) — it used to be written
    // first, so a refused syndication still read as published.
    const { error } = await supabase
      .from("podcast_episodes")
      .update({
        ...(isScheduled ? { status: "scheduled", published_at: null } : {}),
        scheduled_at: isScheduled ? scheduledTimestamp!.toISOString() : null,
        publish_channels: channels,
      })
      .eq("id", episodeId)
      .eq("agent_id", agentId)
      .eq("brokerage_id", brokerageId)

    if (error) throw error

    // For scheduled publishes, defer kernel distribution event until the cron picks it up.
    if (isScheduled) {
      return {
        success: true,
        scheduled: true,
        scheduledAt: scheduledTimestamp!.toISOString(),
      }
    }

    // Get enabled distribution channels for this brokerage
    const { data: distributionChannels } = await supabase
      .from("podcast_distribution_channels")
      .select("*")
      .eq("brokerage_id", brokerageId)
      .eq("is_enabled", true)

    void distributionChannels // informational; actual channel reach is handled by the host's RSS

    // Resolve the per-tier podcast distributor through the unified ownership cascade
    // (agent → team → brokerage → platform) and syndicate ONCE. A host like Transistor publishes
    // the episode to its managed RSS, which fans out to Spotify / Apple / etc — so a single real
    // publish covers every requested channel (no per-channel API + no simulated success).
    const teamId = await loadPodcastTeamId(supabase, userId)
    const distributor = await resolveScopedConnection("transistor", {
      agentUserId: userId,
      teamId,
      brokerageId,
    }).catch(() => null)

    let syndication: SyndicateEpisodeResult
    if (!distributor?.apiKey) {
      syndication = { ok: false, error: "No podcast distributor connected. Connect one in the Connection Center." }
    } else {
      syndication = await syndicateEpisode({
        apiKey: distributor.apiKey,
        showId: ((distributor.config as Record<string, unknown> | null)?.show_id as string) ?? distributor.accountId ?? "",
        title: episode.title ?? "Episode",
        summary: episode.description ?? episode.summary ?? "",
        audioUrl: episode.audio_url ?? "",
      }, { brokerageId, episodeId })
    }

    // One log row per requested channel, all reflecting the single real syndication result.
    const distributionResults: { channel: string; success: boolean; error?: string }[] = []
    for (const channel of channels) {
      const { data: logEntry, error: distLogErr } = await supabase
        .from("podcast_distribution_log")
        .insert({
          brokerage_id: brokerageId,
          podcast_episode_id: episodeId,
          channel_name: channel,
          distribution_status: "queued",
        })
        .select()
        .single()
      if (distLogErr) console.error(`[podcast-generation] distribution log row NOT created: ${distLogErr.message}`)

      if (syndication.ok) {
        if (logEntry) {
          await bestEffort(supabase
            .from("podcast_distribution_log")
            .update({
              distribution_status: "published",
              published_at: new Date().toISOString(),
              external_episode_id: syndication.episodeId,
              provider_response: { provider: "transistor", share_url: syndication.shareUrl ?? null },
            })
            .eq("id", logEntry.id), "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent")
        }
        distributionResults.push({ channel, success: true })
      } else {
        if (logEntry) {
          await bestEffort(supabase
            .from("podcast_distribution_log")
            .update({ distribution_status: "failed", error_message: syndication.error })
            .eq("id", logEntry.id), "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent")
        }
        distributionResults.push({ channel, success: false, error: syndication.error })
      }
    }

    await processKernelEvent({
      event: syndication.ok ? KernelEvent.PODCAST_EPISODE_DISTRIBUTED : KernelEvent.PODCAST_EPISODE_FAILED,
      brokerageId,
      entityType: "podcast_episode",
      entityId: episodeId,
    }).catch((err) => console.error("[podcast] kernel distribution event failed:", err))

    if (!syndication.ok) return { success: false, error: syndication.error ?? "The distributor did not publish this episode.", distributionResults }

    const { error: publishedErr } = await supabase
      .from("podcast_episodes")
      .update({ status: "published", published_at: new Date().toISOString() })
      .eq("id", episodeId)
      .eq("brokerage_id", brokerageId)
    if (publishedErr) console.error(`[podcast] episode ${episodeId} is live at the host but was not marked published: ${publishedErr.message}`)

    return { success: true, distributionResults }
  } catch (error: any) {
    console.error("[v0] Error publishing podcast:", error)
    return { success: false, error: error.message }
  }
}

// Track podcast analytics event
export async function trackPodcastEvent(episodeId: string, eventType: string, data?: any) {
  const { brokerageId } = await getAgentContext()
  const supabase = await createClient()

  try {
    await supabase.from("podcast_analytics_events").insert({
      brokerage_id: brokerageId,
      episode_id: episodeId,
      event_type: eventType,
      timestamp_seconds: data?.timestamp || 0,
      duration_listened_seconds: data?.duration || 0,
      platform: data?.platform || "web",
      listener_contact_id: data?.contactId || null,
    })

    return { success: true }
  } catch (error: any) {
    console.error("[v0] Error tracking podcast event:", error)
    return { success: false, error: error.message }
  }
}

// Get podcast templates
export async function getPodcastTemplates() {
  const { agentId, brokerageId } = await getAgentContext()
  // Templates are owned by an agents row; without one the honest answer is none.
  if (!agentId) return { success: true, templates: [] }
  const supabase = await createClient()

  try {
    const { data: templates, error } = await supabase
      .from("podcast_templates")
      .select("*")
      .eq("agent_id", agentId)
      .eq("brokerage_id", brokerageId)
      .eq("is_active", true)
      .order("use_count", { ascending: false })

    if (error) throw error

    return { success: true, templates: templates || [] }
  } catch (error: any) {
    console.error("[v0] Error fetching podcast templates:", error)
    return { success: false, error: error.message, templates: [] }
  }
}

// Create podcast template
export async function createPodcastTemplate(params: {
  name: string
  description?: string
  templateType: string
  voiceId?: string
  showName?: string
  hostName?: string
}) {
  const { agentId, brokerageId, userId } = await getAgentContext()
  if (!agentId) return { success: false, error: "No agent profile for this user — the template was not created." }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {
  const supabase = await createClient()

  try {
    const { data: template, error } = await supabase
      .from("podcast_templates")
      .insert({
        brokerage_id: brokerageId,
        agent_id: agentId,
        name: params.name,
        description: params.description || "",
        template_type: params.templateType,
        default_voice_id: params.voiceId || "default",
        show_name: params.showName || "My Podcast",
        host_name: params.hostName || "Host",
      })
      .select()
      .single()

    if (error) throw error

    return { success: true, template }
  } catch (error: any) {
    console.error("[v0] Error creating podcast template:", error)
    return { success: false, error: error.message }
  }
  }
  return brokerageId ? ledgerSessionAction({ brokerageId: brokerageId, action: "podcast.template.create", actor: { type: "user", userId: userId, agentId: agentId }, subject: { type: "agent", id: agentId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>) : ledgered()
}

// Update podcast template
export async function updatePodcastTemplate(
  templateId: string,
  params: {
    name?: string
    description?: string
    templateType?: string
    voiceId?: string
    showName?: string
    hostName?: string
    isActive?: boolean
  }
) {
  const { agentId, brokerageId, userId } = await getAgentContext()
  if (!agentId) return { success: false, error: "No agent profile for this user — nothing to update." }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {
  const supabase = await createClient()

  try {
    const { data: template, error } = await supabase
      .from("podcast_templates")
      .update({
        name: params.name,
        description: params.description,
        template_type: params.templateType,
        default_voice_id: params.voiceId,
        show_name: params.showName,
        host_name: params.hostName,
        is_active: params.isActive,
        updated_at: new Date().toISOString(),
      })
      .eq("id", templateId)
      .eq("agent_id", agentId)
      .eq("brokerage_id", brokerageId)
      .select()
      .single()

    if (error) throw error

    return { success: true, template }
  } catch (error: any) {
    console.error("[v0] Error updating podcast template:", error)
    return { success: false, error: error.message }
  }
  }
  return brokerageId ? ledgerSessionAction({ brokerageId: brokerageId, action: "podcast.template.update", actor: { type: "user", userId: userId, agentId: agentId }, subject: { type: "podcast_template", id: templateId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>) : ledgered()
}

// Get distribution channels for brokerage
export async function getDistributionChannels() {
  const { brokerageId } = await getAgentContext()
  const supabase = await createClient()

  try {
    const { data: channels, error } = await supabase
      .from("podcast_distribution_channels")
      .select("*")
      .eq("brokerage_id", brokerageId)
      .order("channel_name", { ascending: true })

    if (error) throw error

    return { success: true, channels: channels || [] }
  } catch (error: any) {
    console.error("[v0] Error fetching distribution channels:", error)
    return { success: false, error: error.message, channels: [] }
  }
}

// Update distribution channel
export async function updateDistributionChannel(
  channelId: string,
  params: {
    isEnabled?: boolean
    externalShowId?: string
    distributionConfig?: Record<string, any>
  }
) {
  // WAVE 155 (lane 155S3): SESSION GATE FIRST (the sibling createDistributionChannel's refusal). It had none: the update ran for
  // any caller and the no-tenant branch skipped the receipt. The settings page edits only PERSONAL rows (agent_user_id = the
  // session user); a BROKERAGE row (agent_user_id NULL, inherited by every agent) stays with the tenant roster.
  const { brokerageId, userId, isAuthenticated, userType } = await getAgentContext()
  if (!isAuthenticated || !userId || !brokerageId) return { success: false, error: "Unauthorized" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {
  const supabase = await createClient()

  try {
    const { data: lane, error: laneError } = await supabase
      .from("podcast_distribution_channels")
      .select("id, agent_user_id")
      .eq("id", channelId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (laneError) throw laneError
    if (!lane) return { success: false, error: "Channel not found" }
    const laneOwner = (lane as { agent_user_id?: string | null }).agent_user_id ?? null
    const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
    if (laneOwner !== userId && !(laneOwner === null && TENANT_ADMIN_USER_TYPES.has(String(userType ?? "")))) {
      return { success: false, error: "Forbidden — you can edit only your own channel" }
    }
    const { data: channel, error } = await supabase
      .from("podcast_distribution_channels")
      .update({
        is_enabled: params.isEnabled,
        external_show_id: params.externalShowId,
        distribution_config: params.distributionConfig,
        updated_at: new Date().toISOString(),
      })
      .eq("id", channelId)
      .eq("brokerage_id", brokerageId)
      .select()
      .single()

    if (error) throw error

    return { success: true, channel }
  } catch (error: any) {
    console.error("[v0] Error updating distribution channel:", error)
    return { success: false, error: error.message }
  }
  }
  return ledgerSessionAction({ brokerageId: brokerageId, action: "podcast.distribution_channel.update", actor: { type: "user", userId: userId }, subject: { type: "podcast_distribution_channel", id: channelId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>)
}

// Create a PERSONAL distribution channel for the calling agent.
//
// Lane fix (2026-09-01): the only caller is the settings page's
// "Set Up My Channels" button (app/dashboard/settings/podcast-channels/
// podcast-channels-client.tsx:127), whose whole purpose is the personal
// override lane — yet this insert never stamped agent_user_id, so every
// "personal" channel landed in the brokerage lane (agent_user_id NULL) and
// the page's my-channels query (.eq("agent_user_id", user.id)) was
// structurally empty forever. Worse, the duplicate check was lane-blind:
// an existing BROKERAGE spotify channel made the personal setup return
// alreadyExists and create nothing. Both now speak the personal lane;
// agent_user_id FKs users(id) and getAgentContext().userId is that class.
export async function createDistributionChannel(channelName: string) {
  const { userId, brokerageId } = await getAgentContext()
  if (!userId || !brokerageId) {
    return { success: false, error: "Unauthorized" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {
  const supabase = await createClient()

  try {
    // Check if a PERSONAL channel already exists to prevent duplicates —
    // a brokerage-level channel of the same name is the inherited default,
    // not a duplicate of the caller's own.
    const { data: existing } = await supabase
      .from("podcast_distribution_channels")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .eq("agent_user_id", userId)
      .eq("channel_name", channelName)
      .maybeSingle()

    if (existing) {
      return { success: true, channel: existing, alreadyExists: true }
    }

    const { data: channel, error } = await supabase
      .from("podcast_distribution_channels")
      .insert({
        brokerage_id: brokerageId,
        agent_user_id: userId,
        channel_name: channelName,
        is_enabled: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .select()
      .single()

    if (error) throw error

    return { success: true, channel }
  } catch (error: any) {
    console.error("[v0] Error creating distribution channel:", error)
    return { success: false, error: error.message }
  }
  }
  return ledgerSessionAction({ brokerageId: brokerageId, action: "podcast.distribution_channel.create", actor: { type: "user", userId: userId }, subject: { type: "podcast_distribution_channel", id: null }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { channel_name: channelName } }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>)
}

// Get video scripts library for episode sourcing
export async function getVideoScriptsLibrary() {
  // `getAgentContext()` never throws: an unauthenticated caller gets the safe
  // default, whose `brokerageId` is NULL. `.eq("brokerage_id", null)` is not the
  // no-op it looks like — postgrest renders it as `brokerage_id=eq.null`, which
  // Postgres tries to cast to uuid and rejects with 22P02. The error was then
  // routed into the `catch` and reported as a generic failure, so an
  // unauthenticated call and a real database problem looked identical. Refuse
  // explicitly instead.
  const { isAuthenticated, brokerageId } = await getAgentContext()
  if (!isAuthenticated || !brokerageId) {
    return { success: false, error: "Unauthorized", scripts: [] }
  }
  const supabase = await createClient()

  try {
    const { data: scripts, error } = await supabase
      .from("video_scripts_library")
      .select("id, title, script_content, script_type, duration_target_seconds, created_at")
      .eq("brokerage_id", brokerageId)
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .limit(50)

    if (error) throw error

    return { success: true, scripts: scripts || [] }
  } catch (error: any) {
    console.error("[v0] Error fetching video scripts:", error)
    return { success: false, error: error.message, scripts: [] }
  }
}

// Get video projects for episode sourcing
export async function getVideoProjects() {
  const { agentId, brokerageId } = await getAgentContext()
  if (!agentId) return { success: true, projects: [] }
  const supabase = await createClient()

  try {
    const { data: projects, error } = await supabase
      .from("ai_video_projects")
      .select("id, title, script_content, video_type, duration_seconds, status, created_at")
      .eq("brokerage_id", brokerageId)
      .eq("agent_id", agentId)
      .in("status", VIDEO_FINISHED_STATUSES as unknown as string[])
      .order("created_at", { ascending: false })
      .limit(50)

    if (error) throw error

    return { success: true, projects: projects || [] }
  } catch (error: any) {
    console.error("[v0] Error fetching video projects:", error)
    return { success: false, error: error.message, projects: [] }
  }
}

// Get single podcast episode
export async function getPodcastEpisode(episodeId: string) {
  const { brokerageId } = await getAgentContext()
  const supabase = await createClient()

  try {
    const { data: episode, error } = await supabase
      .from("podcast_episodes")
      .select("*, podcast_templates(*)")
      .eq("id", episodeId)
      .eq("brokerage_id", brokerageId)
      .single()

    if (error) throw error

    return { success: true, episode }
  } catch (error: any) {
    console.error("[v0] Error fetching podcast episode:", error)
    return { success: false, error: error.message }
  }
}

// ─── getPodcastAnalytics — MERGED-THEN-DELETED (orphan burn-down lane C) ──────
//
// SURVIVOR: getPodcastAdvancedAnalytics at app/actions/podcast-generation.ts:1443
// — the read the Podcast dashboard's Analytics tab actually calls
// (app/dashboard/marketing/podcast/components/analytics-tab.tsx:71). It computes
// this one's whole result set (totalPlays, totalListenMinutes, per-episode plays)
// from a SINGLE podcast_analytics_events read instead of three, and adds the
// per-channel breakdown, the daily trend, subscriber growth and the platform deep
// links on top.
//
// MERGED FIRST, then deleted. Two axes this had and the survivor did not:
//   · per-episode rows SORTED by plays descending — an episode list in arbitrary
//     Postgres order is not a leaderboard;
//   · the ability to tell a published episode from a draft — this filtered
//     status='published'; the survivor already SELECTED `status` and dropped it,
//     so the column is now returned and the caller can filter or label.
// Both now live on getPodcastAdvancedAnalytics.
//
// NOT merged (deliberately): this one's `.select("*", { head: true, count })` for
// totalPlays. A head-count destructured without `error` resolves to count: null on
// a refusal, and `?? 0` renders that as a confident "0 plays". The survivor counts
// rows it actually read, so there is no count it can fail to compute silently.

// Delete podcast episode
export async function deletePodcastEpisode(episodeId: string) {
  const { agentId, brokerageId, userId } = await getAgentContext()
  // The ownership filter is agents-class; with no agent profile there is no row
  // this caller owns, so refuse rather than issue a delete that matches nothing.
  if (!agentId) return { success: false, error: "No agent profile for this user." }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {
  const supabase = await createClient()

  try {
    // No podcast_segments cascade: intermediate render artifacts retired —
    // episodes carry the consumable audio (open-loop sweep).

    // Delete episode
    const { error } = await supabase
      .from("podcast_episodes")
      .delete()
      .eq("id", episodeId)
      .eq("agent_id", agentId)
      .eq("brokerage_id", brokerageId)

    if (error) throw error

    return { success: true }
  } catch (error: any) {
    console.error("[v0] Error deleting podcast episode:", error)
    return { success: false, error: error.message }
  }
  }
  return brokerageId ? ledgerSessionAction({ brokerageId: brokerageId, action: "podcast.episode.delete", actor: { type: "user", userId: userId, agentId: agentId }, subject: { type: "podcast_episode", id: episodeId }, riskClass: "IRREVERSIBLE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>) : ledgered()
}

export async function generatePodcastEpisodeDescription(params: {
  title: string
  keywords?: string[]
  targetAudience?: string
}): Promise<{ success: boolean; description?: string; error?: string }> {
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.isAuthenticated) return { success: false, error: "Unauthorized" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async (): Promise<Awaited<ReturnType<typeof generatePodcastEpisodeDescription>>> => {

    const { text } = await generateTextRouted({
      brokerageId: ctx.brokerageId,
      userId: ctx.userId,
      agentId: ctx.agentId,
      feature: "podcast_description_generation",
      maxTokens: 200,
      temperature: 0.7,
      prompt: `Write a compelling 2-3 sentence podcast episode description for a real estate professional.
Title: "${params.title}"
${params.keywords?.length ? `Keywords: ${params.keywords.join(", ")}` : ""}
Audience: ${params.targetAudience ?? "real estate agents and clients"}
Focus on what the listener gains — lead with the value, not the host.`,
    })

    return { success: true, description: text.trim() }
  }
  return await (ctx.brokerageId ? ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "podcast.episode_description.generate", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId }, subject: { type: "agent", id: ctx.agentId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, ledgered) : ledgered())
  } catch (error: any) {
    return { success: false, error: error.message }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// J5A — My Show settings (per-agent show branding)
// ─────────────────────────────────────────────────────────────────────────────

export async function getPodcastShowSettings() {
  const { agentId, brokerageId } = await getAgentContext()
  if (!agentId || !brokerageId) return { success: false, error: "Missing agent context", settings: null }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("podcast_show_settings")
    .select("*")
    .eq("agent_id", agentId)
    .maybeSingle()
  if (error) return { success: false, error: error.message, settings: null }
  return { success: true, settings: data }
}

export async function savePodcastShowSettings(params: {
  showName?: string
  hostName?: string
  description?: string
  category?: string
  language?: string
  coverArtUrl?: string
  websiteUrl?: string
}) {
  const { agentId, brokerageId, userId } = await getAgentContext()
  if (!agentId || !brokerageId) return { success: false, error: "Missing agent context" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {
  const supabase = await createClient()
  const { error } = await supabase
    .from("podcast_show_settings")
    .upsert(
      {
        agent_id: agentId,
        brokerage_id: brokerageId,
        show_name: params.showName ?? null,
        host_name: params.hostName ?? null,
        description: params.description ?? null,
        category: params.category ?? "Real Estate",
        language: params.language ?? DEFAULT_LANGUAGE,
        cover_art_url: params.coverArtUrl ?? null,
        website_url: params.websiteUrl ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "agent_id" }
    )
  if (error) return { success: false, error: error.message }
  return { success: true }
  }
  return ledgerSessionAction({ brokerageId: brokerageId, action: "podcast.show_settings.save", actor: { type: "user", userId: userId, agentId: agentId }, subject: { type: "agent", id: agentId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>)
}

export async function uploadPodcastCoverArt(formData: FormData) {
  const { agentId, brokerageId, userId } = await getAgentContext()
  if (!agentId || !brokerageId) return { success: false, error: "Missing agent context" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {
  const file = formData.get("file") as File | null
  if (!file) return { success: false, error: "No file provided" }
  if (!file.type.startsWith("image/")) return { success: false, error: "File must be an image" }
  try {
    // THE SIZE GATE. This is a Server Action taking the File in the request
    // body, so the bytes DO cross a Vercel Function and the 4.5 MB body cap
    // applies — `server_action`, not `direct_to_storage`. Without this the
    // upload 413s at the edge with no message this code chose.
    const { checkUpload } = await import("@/lib/storage/file-limits")
    const gate = checkUpload({
      bucket: "media",
      transport: "server_action",
      bytes: file.size,
      contentType: file.type,
    })
    if (!gate.ok) return { success: false, error: gate.reason }

    const ext = file.name.split(".").pop() ?? "png"
    const url = await hostRenderedMedia(
      createServiceClient(),
      `${brokerageId}/podcast/cover-art/${agentId}-${Date.now()}.${ext}`,
      Buffer.from(await file.arrayBuffer()),
      file.type,
      "media",
    )
    return { success: true, url }
  } catch (error: any) {
    return { success: false, error: error.message }
  }
  }
  return ledgerSessionAction({ brokerageId: brokerageId, action: "podcast.cover_art.upload", actor: { type: "user", userId: userId, agentId: agentId }, subject: { type: "agent", id: agentId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>)
}

// ─────────────────────────────────────────────────────────────────────────────
// J5A — Distribution channel test connection
// ─────────────────────────────────────────────────────────────────────────────

export async function testDistributionChannelConnection(channelId: string): Promise<{
  success: boolean
  ok?: boolean
  message?: string
  error?: string
}> {
  const { brokerageId } = await getAgentContext()
  if (!brokerageId) return { success: false, error: "Missing agent context" }
  const supabase = await createClient()
  const { data: ch, error } = await supabase
    .from("podcast_distribution_channels")
    .select("id, channel_name, external_show_id, distribution_config, is_enabled")
    .eq("id", channelId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (error || !ch) return { success: false, error: error?.message ?? "Channel not found" }
  if (!ch.is_enabled) return { success: true, ok: false, message: "Channel disabled" }
  if (!ch.external_show_id) return { success: true, ok: false, message: "External show ID missing" }

  // Lightweight reachability check per platform — read-only, never writes.
  const name = (ch.channel_name ?? "").toLowerCase()
  const showId = ch.external_show_id
  try {
    let url: string | null = null
    if (name === "spotify") url = `https://open.spotify.com/show/${showId}`
    else if (name === "apple" || name === "apple_podcasts") url = `https://podcasts.apple.com/podcast/id${showId}`
    else if (name === "youtube") url = `https://www.youtube.com/channel/${showId}`
    else if (name === "rss") url = showId.startsWith("http") ? showId : null

    if (!url) {
      return { success: true, ok: false, message: `No reachability check available for ${name}` }
    }
    const res = await fetch(url, { method: "HEAD", redirect: "follow" })
    return {
      success: true,
      ok: res.ok,
      message: res.ok ? `Reachable (${res.status})` : `Unreachable (${res.status})`,
    }
  } catch (err: any) {
    return { success: true, ok: false, message: err?.message ?? "Connection failed" }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// J5A — Repurpose: snippet suggestions, blog post, newsletter teaser
// ─────────────────────────────────────────────────────────────────────────────

export async function generatePodcastSnippetSuggestions(params: { episodeId: string }) {
  const { userId, agentId, brokerageId } = await getStaffAgentContext()
  if (!agentId || !brokerageId) return { success: false, error: "Missing agent context", snippets: [] }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {
  const supabase = await createClient()
  const { data: episode } = await supabase
    .from("podcast_episodes")
    .select("id, title, script, category")
    .eq("id", params.episodeId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (!episode) return { success: false, error: "Episode not found", snippets: [] }
  if (!episode.script) return { success: false, error: "Episode has no script to extract from", snippets: [] }
  try {
    const { text } = await generateTextRouted({
      brokerageId,
      userId,
      agentId,
      feature: "podcast_snippet_suggestions",
      maxTokens: 800,
      temperature: 0.7,
      prompt: `Extract 3-5 short, social-ready snippet suggestions from this real estate podcast episode.
Lead with the listener's value, not the host. Each snippet should be 30-60 seconds when read aloud.

Title: ${episode.title}
Category: ${episode.category ?? "general"}
Script:
${episode.script.slice(0, 4000)}

Return as JSON array of {hook: string, body: string, suggested_caption: string, estimated_duration_seconds: number}.`,
    })
    let snippets: any[] = []
    try {
      const match = text.match(/\[[\s\S]*\]/)
      snippets = match ? JSON.parse(match[0]) : []
    } catch {
      snippets = []
    }
    return { success: true, snippets }
  } catch (error: any) {
    return { success: false, error: error.message, snippets: [] }
  }
  }
  return ledgerSessionAction({ brokerageId: brokerageId, action: "podcast.snippet.suggest", actor: { type: "user", userId: userId, agentId: agentId }, subject: { type: "podcast_episode", id: params.episodeId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>)
}

export async function generatePodcastBlogPost(params: { episodeId: string }) {
  const { userId, agentId, brokerageId } = await getStaffAgentContext()
  if (!userId || !agentId || !brokerageId) return { success: false, error: "Missing agent context" }
  const supabase = await createClient()
  const { data: episode, error: episodeErr } = await supabase
    .from("podcast_episodes")
    .select("id, title, description, script, category")
    .eq("id", params.episodeId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (episodeErr) return { success: false, error: `Could not read that episode: ${episodeErr.message}` }
  if (!episode) return { success: false, error: "Episode not found" }
  if (!episode.script) return { success: false, error: "Episode has no script" }

  // MERGED (lane 86C, §1.1): this was a THIRD AI blog writer — a bare "turn this transcript into
  // a blog post" prompt with no fair-housing block, no gate and no post-check, and a blog_posts
  // insert whose refusal was swallowed (`catch { savedId = null }`, success reported anyway).
  // The one writer, lib/kernel/content-creators.ts writeBlogPost, already writes FROM source
  // material (sourceContent); this door now hands it the episode, for the SESSION's actor.
  const { writeBlogPost } = await import("@/lib/kernel/content-creators")
  const written = await writeBlogPost({
    ctx: { userId, brokerageId },
    agentUserId: userId,
    title: episode.title ?? undefined,
    keywords: episode.category ? [String(episode.category)] : [],
    sourceContent: [episode.description ?? "", episode.script].filter(Boolean).join("\n\n"),
  })
  if (!written.success) return { success: false, error: written.error }
  return {
    success: true,
    blogPostId: written.postId,
    content: written.content,
    title: written.title,
    complianceWarnings: written.complianceWarnings,
  }
}

export async function generatePodcastNewsletterTeaser(params: { episodeId: string }) {
  const { userId, agentId, brokerageId } = await getStaffAgentContext()
  if (!agentId || !brokerageId) return { success: false, error: "Missing agent context" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {
  const supabase = await createClient()
  const { data: episode } = await supabase
    .from("podcast_episodes")
    .select("id, title, description, script")
    .eq("id", params.episodeId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (!episode) return { success: false, error: "Episode not found" }
  try {
    const { text } = await generateTextRouted({
      brokerageId,
      userId,
      agentId,
      feature: "podcast_newsletter_teaser",
      maxTokens: 220,
      temperature: 0.65,
      prompt: `Write a 1-paragraph newsletter teaser (4-5 sentences) promoting this podcast episode.
Lead with what the reader gains. End with a CTA to listen.

Title: ${episode.title}
Description: ${episode.description ?? ""}
Transcript excerpt:
${(episode.script ?? "").slice(0, 1500)}`,
    })
    let teaserId: string | null = null
    try {
      const { data: row, error: teaserErr } = await supabase
        .from("newsletter_teasers")
        .insert({
          brokerage_id: brokerageId,
          agent_id: agentId,
          source_type: "podcast",
          source_id: episode.id,
          content: text,
          status: "draft",
        })
        .select("id")
        .single()
      if (teaserErr) console.error(`[podcast-generation] newsletter teaser NOT recorded: ${teaserErr.message}`)
      teaserId = row?.id ?? null
    } catch {
      teaserId = null
    }
    return { success: true, teaserId, content: text }
  } catch (error: any) {
    return { success: false, error: error.message }
  }
  }
  return ledgerSessionAction({ brokerageId: brokerageId, action: "podcast.newsletter_teaser.generate", actor: { type: "user", userId: userId, agentId: agentId }, subject: { type: "podcast_episode", id: params.episodeId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>)
}

// ─────────────────────────────────────────────────────────────────────────────
// J5A — Analytics: per-channel breakdown, daily trend, completion rate, subscribers
// ─────────────────────────────────────────────────────────────────────────────

export async function getPodcastAdvancedAnalytics(params?: { trendDays?: number }) {
  const { brokerageId } = await getAgentContext()
  if (!brokerageId) return { success: false, error: "Missing agent context" }
  const supabase = await createClient()
  const trendDays = params?.trendDays ?? 30
  const sinceTrend = new Date(Date.now() - trendDays * 24 * 60 * 60 * 1000).toISOString()
  const since30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
  const since60 = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString()

  try {
    const { data: events, error: eventsError } = await supabase
      .from("podcast_analytics_events")
      .select("event_type, episode_id, platform, duration_listened_seconds, timestamp_seconds, listener_contact_id, created_at")
      .eq("brokerage_id", brokerageId)
    if (eventsError) {
      // §3 — a refused read used to fall through as "no events" and the tab
      // rendered zeros over a refusal.
      return { success: false, error: `podcast_analytics_events read refused: ${eventsError.message}` }
    }

    const rows = events ?? []

    // ── Per-contact listening — THE CRM SIGNAL (wave 26 columns) ─────────────
    // trackPodcastEvent (:832) stamps listener_contact_id and timestamp_seconds
    // on every event, and nothing read either: the tab could say "412 plays"
    // and never WHO — so a past client who listened to every episode this
    // quarter was indistinguishable from an anonymous RSS hit, and the one
    // fact an agent can act on (this named person is engaging with my show)
    // never reached them. Collapsed per contact, named from the contacts
    // table (tenant-scoped), ranked by minutes. `anonymousEvents` is the
    // denominator's blind spot published beside it: events with no
    // listener_contact_id (RSS / directory plays) cannot be attributed.
    type Listener = {
      plays: number; seconds: number; ctaClicks: number
      episodes: Set<string>; lastListenedAt: string | null
    }
    const byContact = new Map<string, Listener>()
    let anonymousEvents = 0
    for (const r of rows) {
      const cid = (r as { listener_contact_id?: string | null }).listener_contact_id ?? null
      if (!cid) { anonymousEvents++; continue }
      const l = byContact.get(cid) ?? { plays: 0, seconds: 0, ctaClicks: 0, episodes: new Set<string>(), lastListenedAt: null }
      if (r.event_type === "play") l.plays++
      if (r.event_type === "cta_click") l.ctaClicks++
      l.seconds += r.duration_listened_seconds ?? 0
      if (r.episode_id) l.episodes.add(r.episode_id)
      const ts = (r.created_at as string | null) ?? null
      if (ts && (!l.lastListenedAt || ts > l.lastListenedAt)) l.lastListenedAt = ts
      byContact.set(cid, l)
    }
    const listenerIds = Array.from(byContact.keys())
    const listenerName = new Map<string, string | null>()
    let listenerNameLookupError: string | null = null
    if (listenerIds.length > 0) {
      const { data: contactRows, error: contactErr } = await supabase
        .from("contacts")
        .select("id, first_name, last_name")
        .eq("brokerage_id", brokerageId)
        .in("id", listenerIds)
      if (contactErr) {
        listenerNameLookupError = contactErr.message
      } else {
        for (const c of (contactRows ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>) {
          const name = [c.first_name, c.last_name].filter(Boolean).join(" ").trim()
          listenerName.set(c.id, name || null)
        }
      }
    }
    const topListeners = Array.from(byContact.entries())
      .map(([contactId, l]) => ({
        contactId,
        name: listenerName.get(contactId) ?? null,
        plays: l.plays,
        minutes: Math.round(l.seconds / 60),
        episodesHeard: l.episodes.size,
        ctaClicks: l.ctaClicks,
        lastListenedAt: l.lastListenedAt,
      }))
      .sort((a, b) => b.minutes - a.minutes || b.plays - a.plays)
      .slice(0, 25)

    // ── Drop-off point (timestamp_seconds) ───────────────────────────────────
    // A `pause` event's timestamp_seconds is where the listener stopped. The
    // median of those per episode is the drop-off point; with no pause events
    // it is null ("not measured"), never 0. `play` events carry a 0 timestamp
    // by construction and are excluded so they cannot drag the median down.
    const pauseByEpisode = new Map<string, number[]>()
    const allPauses: number[] = []
    for (const r of rows) {
      if (r.event_type !== "pause") continue
      const t = Number((r as { timestamp_seconds?: number | null }).timestamp_seconds ?? 0)
      if (!Number.isFinite(t) || t <= 0) continue
      const arr = pauseByEpisode.get(r.episode_id) ?? []
      arr.push(t); pauseByEpisode.set(r.episode_id, arr)
      allPauses.push(t)
    }
    const median = (xs: number[]): number | null => {
      if (xs.length === 0) return null
      const s = [...xs].sort((a, b) => a - b)
      const mid = Math.floor(s.length / 2)
      return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2)
    }
    const medianDropOffSeconds = median(allPauses)

    // Total plays
    const totalPlays = rows.filter((r: any) => r.event_type === "play").length

    // Total listen minutes
    const totalListenMinutes = Math.round(
      rows.reduce((s: number, r: any) => s + (r.duration_listened_seconds ?? 0), 0) / 60
    )

    // Avg completion rate — HONESTLY ABSENT, not zero.
    //
    // This filtered `typeof r.completion_pct === "number"`, but there is no
    // completion_pct column on podcast_analytics_events (live-verified: id,
    // brokerage_id, episode_id, event_type, timestamp_seconds,
    // duration_listened_seconds, platform, listener_contact_id, created_at) and it
    // was not in the select either. The filter was false for every row that will
    // ever exist, so the branch always fell through to 0 and the Analytics tab
    // rendered a confident "0%" for a number nobody had computed. Null says
    // "not measured" — the tab renders a dash.
    const avgCompletionRate: number | null = null

    // Subscriber growth: new subscribe events over last 30 days vs prior 30 days
    const subs30 = rows.filter(
      (r: any) => r.event_type === "subscribe" && (r.occurred_at ?? r.created_at) >= since30
    ).length
    const subs60 = rows.filter(
      (r: any) =>
        r.event_type === "subscribe" &&
        (r.occurred_at ?? r.created_at) >= since60 &&
        (r.occurred_at ?? r.created_at) < since30
    ).length
    const subscriberGrowthPct = subs60 > 0 ? Math.round(((subs30 - subs60) / subs60) * 100) : null

    // Per-channel breakdown
    const byChannel: Record<string, { plays: number; minutes: number }> = {}
    for (const r of rows) {
      if (r.event_type !== "play") continue
      const k = (r.platform ?? "unknown").toString()
      if (!byChannel[k]) byChannel[k] = { plays: 0, minutes: 0 }
      byChannel[k].plays += 1
      byChannel[k].minutes += Math.round((r.duration_listened_seconds ?? 0) / 60)
    }
    const channelBreakdown = Object.entries(byChannel).map(([channel, v]) => ({
      channel,
      plays: v.plays,
      minutes: v.minutes,
    }))

    // Daily trend (plays per day, last `trendDays` days)
    const trendMap: Record<string, number> = {}
    for (let i = 0; i < trendDays; i++) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000)
      const key = d.toISOString().slice(0, 10)
      trendMap[key] = 0
    }
    for (const r of rows) {
      if (r.event_type !== "play") continue
      const ts = r.created_at as string | null
      if (!ts || ts < sinceTrend) continue
      const key = ts.slice(0, 10)
      if (key in trendMap) trendMap[key] += 1
    }
    const dailyTrend = Object.entries(trendMap)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([date, plays]) => ({ date, plays }))

    // Per-episode with platform deep links
    const { data: episodeRows } = await supabase
      .from("podcast_episodes")
      .select("id, title, audio_url, publish_channels, status")
      .eq("brokerage_id", brokerageId)

    const playsByEpisode: Record<string, number> = {}
    for (const r of rows) {
      if (r.event_type !== "play") continue
      playsByEpisode[r.episode_id] = (playsByEpisode[r.episode_id] ?? 0) + 1
    }

    // Build per-channel deep link map from distribution channels (we use external_show_id)
    const { data: channels } = await supabase
      .from("podcast_distribution_channels")
      .select("channel_name, external_show_id, is_enabled")
      .eq("brokerage_id", brokerageId)

    const platformLinks: Record<string, string | null> = {}
    for (const ch of channels ?? []) {
      if (!ch.is_enabled || !ch.external_show_id) continue
      const n = ch.channel_name.toLowerCase()
      if (n === "spotify") platformLinks.spotify = `https://open.spotify.com/show/${ch.external_show_id}`
      else if (n === "apple" || n === "apple_podcasts")
        platformLinks.apple = `https://podcasts.apple.com/podcast/id${ch.external_show_id}`
      else if (n === "youtube") platformLinks.youtube = `https://www.youtube.com/channel/${ch.external_show_id}`
      else if (n === "rss") platformLinks.rss = ch.external_show_id
    }

    // MERGED from getPodcastAnalytics (see its tombstone above): `status` is
    // returned rather than selected-and-dropped, so a caller can tell a published
    // episode from a draft, and the list is SORTED by plays descending so it reads
    // as a leaderboard instead of whatever order Postgres returned.
    const perEpisode = (episodeRows ?? []).map((ep: any) => ({
      id: ep.id,
      title: ep.title,
      status: ep.status as string | null,
      plays: playsByEpisode[ep.id] ?? 0,
      /** Median pause position in seconds, or null when no listener paused. */
      dropOffSeconds: median(pauseByEpisode.get(ep.id) ?? []),
      audioUrl: ep.audio_url,
      publishedChannels: ep.publish_channels ?? [],
      platformLinks,
    })).sort((a, b) => b.plays - a.plays)

    return {
      success: true,
      totalPlays,
      totalListenMinutes,
      avgCompletionRate,
      subscriberGrowthPct,
      subscribersLast30: subs30,
      channelBreakdown,
      dailyTrend,
      perEpisode,
      /** Named listeners ranked by minutes — the per-contact CRM signal. */
      topListeners,
      identifiedListeners: byContact.size,
      anonymousEvents,
      listenerNameLookupError,
      medianDropOffSeconds,
    }
  } catch (error: any) {
    return { success: false, error: error.message }
  }
}
