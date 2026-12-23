// lib/kernel/video.ts
// Video Generation Kernel - 8 canonical commands following Kernel OS architecture
// All operations route through this layer with explicit input/output contracts
// No escape paths for direct provider calls
//
// TOMBSTONE (wave 56, lane OC, Task C duplicates sweep): command "1. CREATE
// VIDEO PROJECT" (createVideoProject, CreateVideoProjectInput,
// CreateVideoProjectOutput) was DELETED from here — a raw ai_video_projects
// insert with no tenant gate, no compliance hold, no provider resolution, and
// (verified) ZERO callers anywhere in the repo; not even lib/kernel/index.ts's
// barrel named this file's version (it re-exports a DIFFERENT, same-named
// createVideoProject from lib/kernel/marketing.ts). SURVIVOR:
// app/actions/video/create-video-project.ts:306 createVideoProject — called
// "the CANONICAL creator" throughout the codebase (app/api/internal/ai-chat,
// lib/repurpose/actions.ts,
// lib/wizard-staging/content-staging.ts, app/actions/video-generation.ts,
// app/actions/link-to-video.ts, app/actions/cma-presentation/…) — it holds on
// a Fair Housing red flag, tenant-gates from the session (not a body
// argument), and is the one door app/actions/video.ts:150's own comment
// records an EARLIER duplicate ("createVideoProjectAction") as having been
// collapsed onto. Numbering above renumbered 9→8 canonical commands.

import { createClient } from "@/lib/supabase/server"
import type { SupabaseClient } from "@supabase/supabase-js"
import { dispatchVideo } from "@/lib/providers/dispatch"
import { generateTextRouted } from "@/lib/ai/models"
// TOMBSTONE (dead-import tranche): `callConnector` was imported here and never
// called — and this file's own header (line 4) is the reason it must not be:
// "No escape paths for direct provider calls". Survivor:
// lib/providers/dispatch.ts:1260 / :1310, reached through `dispatchVideo`
// (imported above, used at :816), which is where the ElevenLabs and D-ID
// requests actually go out. Removing the import removes the escape hatch the
// header forbids.
import { buildComplianceSystemBlocks, postcheckScript } from "@/lib/video/script-compliance"
// LANE 77D — the Director gate on EVERY spoken writer. This kernel drafts the
// script the studio's D-ID render actually speaks (generateVideoScript →
// script_content → submitVideoGenerationJob → dispatchVideo) and was the one
// model-authored spoken path that carried neither the SHARED standards in its
// prompt (withSpokenScriptStandards: SCRIPT_QUALITY_CHARTER + the spoken-
// delivery directive) nor the deterministic AI-tell scan on its output. Found
// by test:video-type-matrix's DERIVED writer scan (a routed model call + a
// spoken sink), which is why a roster could not have caught it.
import { withSpokenScriptStandards, scanForAiTells } from "@/lib/video/realism-profile"
import { bestEffort } from "@/lib/db/best-effort"

// ============================================================================
// TYPES & CONTRACTS
// ============================================================================

export interface GenerateVideoScriptInput {
  projectId: string
  contentStrategy: "luxury_showcase" | "walkthrough" | "testimonial" | "market_update"
  tone: "professional" | "friendly" | "energetic"
  duration: 30 | 60 | 90
}

export interface GenerateVideoScriptOutput {
  projectId: string
  scriptText: string
  wordCount: number
  estimatedDuration: number
  aiConfidence: number
  scenes: Array<{ duration: number; description: string }>
  /** Advisory compliance notes from the kernel gate — not a hard block. */
  complianceWarnings?: string[]
}

export interface UpdateVideoGenerationSettingsInput {
  projectId: string
  voiceProfileId: string
  avatarStyle: "professional" | "casual" | "luxury"
  musicTrack?: string
  subtitles: boolean
  watermark: boolean
}

export interface UpdateVideoGenerationSettingsOutput {
  projectId: string
  settingsApplied: boolean
  updatedAt: string
}

export interface SubmitVideoGenerationJobInput {
  projectId: string
  scriptText: string
  voiceProfileId: string
  avatarStyle: string
  avatarId: string
  estimatedDurationSeconds: number
}

export interface SubmitVideoGenerationJobOutput {
  projectId: string
  jobId: string
  status: "queued" | "processing"
  estimatedCompletionMinutes: number
}

export interface LoadVideoGenerationStateInput {
  projectId: string
}

export interface LoadVideoGenerationStateOutput {
  projectId: string
  status: string
  scriptText?: string
  settings?: Record<string, unknown>
  providerStatus?: string
  videoUrl?: string
  createdAt: string
  updatedAt: string
}

export interface PreviewVideoProjectInput {
  projectId: string
}

export interface PreviewVideoProjectOutput {
  streamUrl: string
  duration: number
  thumbnail?: string
}

export interface DistributeVideoProjectInput {
  projectId: string
  channels: Array<"youtube" | "linkedin" | "tiktok" | "instagram">
  title: string
  description: string
  tags?: string[]
}

export interface DistributeVideoProjectOutput {
  projectId: string
  distributions: Array<{
    channel: string
    status: "pending" | "published" | "failed"
    url?: string
    error?: string
  }>
  /**
   * Set when the posts were queued but the project's own status could not be
   * persisted (e.g. an RLS refusal). The distribution still happened — this
   * says the bookkeeping did not, instead of hiding it.
   */
  statusUpdateError?: string
}

export interface RepurposeVideoOutputInput {
  projectId: string
  formats: Array<"shorts" | "clips" | "thumbnail" | "description">
}

export interface RepurposeVideoOutputOutput {
  projectId: string
  artifacts: Array<{
    format: string
    url: string
    duration?: number
  }>
}

export interface LoadVideoPerformanceInput {
  projectId: string
}

export interface LoadVideoPerformanceOutput {
  projectId: string
  views: number
  engagement: number
  comments: number
  shares: number
  generatedAt: string
}

// ============================================================================
// KERNEL COMMANDS (8 total)
// ============================================================================

/**
 * 1. GENERATE VIDEO SCRIPT
 * Input: GenerateVideoScriptInput { projectId, contentStrategy, tone, duration }
 * Output: GenerateVideoScriptOutput { scriptText, scenes, aiConfidence }
 * Database: UPDATE ai_video_projects with script
 */
export async function generateVideoScript(
  input: GenerateVideoScriptInput
): Promise<GenerateVideoScriptOutput> {
  const supabase = await createClient()

  // Fetch project
  const { data: project, error: projectError } = await supabase
    .from("ai_video_projects")
    .select("*")
    .eq("id", input.projectId)
    .maybeSingle()

  if (projectError || !project) {
    throw new Error(`Video project not found: ${input.projectId}`)
  }

  // Compliance gate — this is the script that actually gets rendered and
  // published, so it is the one that most needs the brokerage's brand voice
  // and the Fair Housing rules. It had neither.
  //
  // The actor is the signed-in caller; the tenant is the project's own
  // brokerage (already verified against the caller by
  // generateVideoScriptAction's assertProjectInCallerBrokerage). Those are
  // distinct id spaces and are resolved separately, never substituted.
  const { data: { user } } = await supabase.auth.getUser()
  const brokerageId = project.brokerage_id as string | null
  const actor = user && brokerageId ? { userId: user.id, brokerageId } : null

  const complianceBlocks = actor ? await buildComplianceSystemBlocks(actor.brokerageId) : []

  // Generate script using AI (using openai provider function)
  const scriptText = await generateScriptViaAI({
    title: project.title,
    description: (project.video_metadata as { description?: string } | null)?.description,
    strategy: input.contentStrategy,
    tone: input.tone,
    durationSeconds: input.duration,
    complianceBlocks,
    brokerageId,
    userId: user?.id ?? null,
  })

  // AI-tell scan on the OUTPUT (the deterministic backstop for what a prompt
  // could not prevent) — ADVISORY, riding beside the kernel findings: §5 says
  // warnings pass through and only a hard fair-housing flag escalates.
  const tells = scanForAiTells(scriptText)
  const kernelFindings = actor ? await postcheckScript(actor, scriptText, "buyer") : undefined
  const complianceWarnings = kernelFindings || tells.length
    ? [...(kernelFindings ?? []), ...tells]
    : undefined

  const scenes = parseSceneBreakpoints(scriptText, input.duration)
  const wordCount = scriptText.split(/\s+/).length

  // Update project with script
  const { error: updateError } = await supabase
    .from("ai_video_projects")
    .update({
      script_content: scriptText,
      status: "scripting",
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.projectId)

  if (updateError) {
    throw new Error(`Failed to save script: ${updateError.message}`)
  }

  return {
    projectId: input.projectId,
    scriptText,
    wordCount,
    estimatedDuration: input.duration,
    aiConfidence: 0.92,
    scenes,
    complianceWarnings,
  }
}

/**
 * 2. UPDATE VIDEO GENERATION SETTINGS
 * Input: UpdateVideoGenerationSettingsInput { projectId, voiceProfileId, ... }
 * Output: UpdateVideoGenerationSettingsOutput { settingsApplied, updatedAt }
 * Database: UPDATE ai_video_projects provider_metadata
 */
export async function updateVideoGenerationSettings(
  input: UpdateVideoGenerationSettingsInput
): Promise<UpdateVideoGenerationSettingsOutput> {
  const supabase = await createClient()

  const settings = {
    voice_profile_id: input.voiceProfileId,
    avatar_style: input.avatarStyle,
    music_track: input.musicTrack,
    subtitles: input.subtitles,
    watermark: input.watermark,
  }

  const { error } = await supabase
    .from("ai_video_projects")
    .update({
      provider_metadata: settings,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.projectId)

  if (error) {
    throw new Error(`Failed to update settings: ${error.message}`)
  }

  return {
    projectId: input.projectId,
    settingsApplied: true,
    updatedAt: new Date().toISOString(),
  }
}

/**
 * 3. SUBMIT VIDEO GENERATION JOB
 * Input: SubmitVideoGenerationJobInput { projectId, scriptText, voiceProfileId, ... }
 * Output: SubmitVideoGenerationJobOutput { jobId, status, estimatedCompletionMinutes }
 * Database: UPDATE ai_video_projects with provider_job_id
 */
export async function submitVideoGenerationJob(
  input: SubmitVideoGenerationJobInput
): Promise<SubmitVideoGenerationJobOutput> {
  const supabase = await createClient()

  if (!input.avatarId) {
    throw new Error("avatarId is required for video generation. Select an avatar from the library.")
  }

  // Fetch project to get tenant attribution for dispatch
  const { data: project, error: projectError } = await supabase
    .from("ai_video_projects")
    .select("brokerage_id")
    .eq("id", input.projectId)
    .maybeSingle()
  if (projectError) {
    throw new Error(`Cannot submit video: failed to load project — ${projectError.message}`)
  }
  if (!project?.brokerage_id) {
    throw new Error("Cannot submit video: project not found or missing tenant context")
  }
  const brokerageId = project.brokerage_id

  // ── THE FAIR HOUSING HOLD ──────────────────────────────────────────────────
  //
  // OWNER RULING (the refinement): "after the script is run then hold up the
  // video creation if still have a big red flag needed for a human."
  //
  // The third door to a render, after createVideoProject and
  // /api/did/generate-video. Same gate, same vocabulary, same release: only a
  // person clearing the script or the project in Marketing Approvals lifts it.
  // ADVISORY PASSES — evaluateVideoRenderHold holds on red_flag and unknown only.
  //
  // BEFORE the slot claim below, so a held project is never left wedged at
  // status='generating' with no provider job for the poller to chase.
  {
    const { data: authData, error: authError } = await supabase.auth.getUser()
    const actorUserId = authData?.user?.id
    // No session id means we cannot even say who is asking. That used to be
    // written as `userId: actorUserId ?? ""` with a note that the gate's own
    // catch would turn the bad shape into a hold — it would not have: an empty
    // string is a perfectly well-formed actor to evaluateVideoRenderHold, which
    // never inspects userId, so the gate ran, and only the ESCALATION refused
    // it (proveActorTenancy: "actor is incomplete"). The hold stood, but every
    // such hold filed no reviewer. Fail closed LITERALLY instead: refuse the
    // render before the gate, and say why. supabase-js RESOLVES an auth
    // failure, so `authError` is read rather than collapsed into "no user".
    if (authError) {
      throw new Error(`Cannot submit video: the session could not be read (${authError.message}) — refusing to render for an unidentified actor.`)
    }
    if (!actorUserId) {
      throw new Error("Cannot submit video: no signed-in user on this session — a render must be attributable to the person who asked for it.")
    }
    const { evaluateVideoRenderHold, stampProjectComplianceHold, holdErrorMessage } =
      await import("@/lib/video/video-render-hold")
    // Owner packet m1580 (wave 159 round QZ, lane SQ-RS): no signed-in role reads on_camera_releases, so the release check reads
    // through the service client — after the session gate above (a signed-in actor, and a project the SESSION client could read,
    // so `brokerageId` is the session's own tenant), pinned to that tenant and this project.
    const { createServiceClient: releaseReaderFor } = await import("@/lib/supabase/service")
    const hold = await evaluateVideoRenderHold({
      supabase,
      actor: { userId: actorUserId, brokerageId },
      script: input.scriptText ?? "",
      projectId: input.projectId,
      title: "Held video script (render blocked)",
      releaseReader: releaseReaderFor(),
    })
    if (hold.hold) {
      const stamped = await stampProjectComplianceHold(supabase, input.projectId, hold)
      if (!stamped.ok) {
        console.error("[kernel/video] compliance hold could not be stamped:", stamped.error)
      }
      throw new Error(holdErrorMessage(hold))
    }
  }

  // Atomically claim the project slot. provider_status is the canonical column;
  // Canonical provider_* columns only (heygen_* columns DROPPED live, l39-s01
  // cron and the dashboard UI still consume it).
  const { data: reserved, error: preMarkError } = await supabase
    .from("ai_video_projects")
    .update({
      status:          "generating",
      provider_status: "submitting",
      updated_at:      new Date().toISOString(),
    })
    .eq("id", input.projectId)
    // One guard, not two: 'submitting' was a status NOTHING ever wrote (it was
    // only ever a provider_status), and it collapses into 'generating' anyway.
    .neq("status", "generating")
    .select("id")
  if (preMarkError) {
    throw new Error(`Cannot submit video: failed to reserve project slot — ${preMarkError.message}`)
  }
  if (!reserved?.length) {
    throw new Error("Video generation is already in progress for this project")
  }

  // Submit via the platform vendor selector — dispatchVideo picks D-ID or
  // D-ID via the platform dispatcher (the only avatar vendor — never HeyGen).
  // Returns the provider's job id.
  let providerJobId: string
  try {
    providerJobId = await submitViaPlatformVendor({
      script:                 input.scriptText,
      voiceProfileId:         input.voiceProfileId,
      avatarId:               input.avatarId,
      estimatedDurationSeconds: input.estimatedDurationSeconds,
      brokerageId,
    })
  } catch (dispatchErr) {
    await bestEffort(supabase
      .from("ai_video_projects")
      .update({
        status:          "draft",
        provider_status: null,
        updated_at:      new Date().toISOString(),
      })
      .eq("id", input.projectId), "restoring the draft status after a dispatch failure; the dispatch error is surfaced to the caller")
    throw dispatchErr
  }

  // Persist on the canonical provider_* columns.
  // The video_provider column is the source of truth for which vendor rendered.
  const { error } = await supabase
    .from("ai_video_projects")
    .update({
      provider_job_id: providerJobId,
      provider_status: "queued",
      status:          "generating",
      updated_at:      new Date().toISOString(),
    })
    .eq("id", input.projectId)

  if (error) {
    console.error(`[VideoKernel] ORPHANED provider job ${providerJobId} — DB update failed:`, error.message)
    throw new Error(`Failed to persist video job: ${error.message}`)
  }

  return {
    projectId: input.projectId,
    jobId:     providerJobId,
    status:    "queued",
    estimatedCompletionMinutes: Math.ceil(input.estimatedDurationSeconds / 6),
  }
}

/**
 * 4. LOAD VIDEO GENERATION STATE
 * Input: LoadVideoGenerationStateInput { projectId }
 * Output: LoadVideoGenerationStateOutput { full project state }
 * Database: SELECT from ai_video_projects
 */
export async function loadVideoGenerationState(
  input: LoadVideoGenerationStateInput
): Promise<LoadVideoGenerationStateOutput> {
  const supabase = await createClient()

  const { data: project, error } = await supabase
    .from("ai_video_projects")
    .select("*")
    .eq("id", input.projectId)
    .maybeSingle()

  if (error || !project) {
    throw new Error(`Video project not found: ${input.projectId}`)
  }

  // In-progress D-ID jobs are completed by the poll-did-videos cron
  // (provider_job_id / provider_status) — no inline vendor poll here.

  return {
    projectId: project.id,
    status: project.status,
    scriptText: project.script_content,
    settings: project.provider_metadata,
    providerStatus: project.provider_status,
    videoUrl: project.video_url,
    createdAt: project.created_at,
    updatedAt: project.updated_at,
  }
}

/**
 * 5. PREVIEW VIDEO PROJECT
 * Input: PreviewVideoProjectInput { projectId }
 * Output: PreviewVideoProjectOutput { streamUrl, duration, thumbnail }
 * Database: SELECT from ai_video_projects
 */
export async function previewVideoProject(
  input: PreviewVideoProjectInput
): Promise<PreviewVideoProjectOutput> {
  const supabase = await createClient()

  const { data: project, error } = await supabase
    .from("ai_video_projects")
    .select("*")
    .eq("id", input.projectId)
    .maybeSingle()

  if (error || !project || !project.video_url) {
    throw new Error(`Video not ready for preview: ${input.projectId}`)
  }

  return {
    streamUrl: project.video_url,
    duration: project.duration_seconds || 60,
    thumbnail: project.thumbnail_url,
  }
}

/**
 * 6. DISTRIBUTE VIDEO PROJECT
 * Input: DistributeVideoProjectInput { projectId, channels, title, description }
 * Output: DistributeVideoProjectOutput { distributions array with status }
 * Database: INSERT into social_posts, UPDATE ai_video_projects
 */
export async function distributeVideoProject(
  input: DistributeVideoProjectInput
): Promise<DistributeVideoProjectOutput> {
  const supabase = await createClient()

  const { data: project, error: projectError } = await supabase
    .from("ai_video_projects")
    .select("*")
    .eq("id", input.projectId)
    .maybeSingle()

  if (projectError || !project || !project.video_url) {
    throw new Error(`Video not ready for distribution: ${input.projectId}`)
  }

  const distributions: { channel: string; status: "pending" | "published" | "failed"; url?: string; error?: string }[] = []

  for (const channel of input.channels) {
    try {
      // Get social account for channel. Destructure the error: a refused read
      // resolves with data null, which reported "No account connected" for an
      // account that is connected — a lie the agent cannot act on.
      const { data: account, error: accountError } = await supabase
        .from("social_media_accounts")
        .select("id") // wave 156 (156N): only the account id is used — the sealed access / refresh tokens are not read here
        .eq("platform", channel)
        .eq("agent_id", project.agent_id)
        .maybeSingle()

      if (accountError) {
        distributions.push({
          channel,
          status: "failed",
          error: `Could not read connected account: ${accountError.message}`,
        })
        continue
      }

      if (!account) {
        distributions.push({
          channel,
          status: "failed",
          error: "No account connected",
        })
        continue
      }

      // Schedule the post for the real publisher cron (publish-social-posts),
      // which performs the actual platform publish via lib/social/publisher.ts
      // and records external_post_id + published_at. We do NOT fabricate a
      // published URL — the post goes out as 'scheduled'/'approved' and the cron
      // owns the live publish + URL.
      // WAVE 153 (lane 153P — lane 153K carried finding): inserted approval_status "approved" with no approver and no
      // public-video verdict. Now gated: classifyPublicVideo → pending insert → released only for a session user that
      // requirePublishApprover names; otherwise the post waits on the approval surface (lib/social/video-post-approval.ts).
      const { insertVideoSocialPostForApproval } = await import("@/lib/social/video-post-approval")
      const { data: sessionUser } = await supabase.auth.getUser()
      const gated = await insertVideoSocialPostForApproval(supabase, {
        brokerageId: project.brokerage_id,
        approverUserId: sessionUser?.user?.id ?? null,
        project: project as Record<string, unknown>,
        post: {
          agent_id: project.agent_id,
          social_account_id: account.id,
          platform: channel,
          post_type: "custom",
          content: input.description,
          media_urls: [project.video_url],
          hashtags: input.tags ?? [],
          listing_id: project.listing_id ?? null,
          scheduled_for: new Date().toISOString(),
          ai_generated: true,
        },
      })

      if (!gated.ok) {
        distributions.push({ channel, status: "failed", error: gated.reason ?? "social post not created" })
        continue
      }
      if (!gated.released) {
        distributions.push({ channel, status: "pending", error: gated.reason ?? "awaiting approval" })
        continue
      }

      // Queued for the publisher cron — not yet live on the platform.
      distributions.push({ channel, status: "pending" })
    } catch (err) {
      distributions.push({
        channel,
        status: "failed",
        error: err instanceof Error ? err.message : "Unknown error",
      })
    }
  }

  // Mark the project published (the posts now carry their own publish
  // lifecycle). 'published' is POST-terminal and still counts as a FINISHED
  // video — the old 'distributed' token did not, so succeeding at distribution
  // removed the video from every gallery and picker that reads the finished set.
  // This was also a bare await: an RLS refusal here resolves, so the project
  // stayed in its old status while the caller was told distribution succeeded.
  const { error: statusError } = await supabase
    .from("ai_video_projects")
    .update({
      status: "published",
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.projectId)

  if (statusError) {
    console.error(
      `[VideoKernel] project ${input.projectId} distributed but status not persisted:`,
      statusError.message,
    )
  }

  return {
    projectId: input.projectId,
    distributions,
    statusUpdateError: statusError?.message,
  }
}

/**
 * 7. REPURPOSE VIDEO OUTPUT
 * Input: RepurposeVideoOutputInput { projectId, formats }
 * Output: RepurposeVideoOutputOutput { artifacts array }
 * Database: UPDATE ai_video_projects with repurposed URLs
 */
export async function repurposeVideoOutput(
  _input: RepurposeVideoOutputInput
): Promise<RepurposeVideoOutputOutput> {
  // No video-processing backend (shorts/clips/thumbnail generation) is wired
  // yet. The prior implementation fabricated artifact URLs by appending
  // ?format=… to the source video, which would surface "clips" that don't
  // exist. Fail honestly until a real processor (e.g. an ffmpeg/Shotstack
  // worker) is connected, rather than returning fake artifacts.
  throw new Error("Video repurposing (shorts/clips/thumbnails) is not yet available")
}

/**
 * 8. LOAD VIDEO PERFORMANCE
 * Input: LoadVideoPerformanceInput { projectId }
 * Output: LoadVideoPerformanceOutput { analytics }
 * Database: SELECT from ai_video_projects, aggregated from social_posts
 */
export async function loadVideoPerformance(
  input: LoadVideoPerformanceInput
): Promise<LoadVideoPerformanceOutput> {
  const supabase = await createClient()

  const { data: project, error } = await supabase
    .from("ai_video_projects")
    .select("*")
    .eq("id", input.projectId)
    .maybeSingle()

  if (error || !project) {
    throw new Error(`Video project not found: ${input.projectId}`)
  }

  // A project with no rendered video has no posts carrying it. Say zero
  // honestly rather than sending `contains("media_urls", [null])` to PostgREST.
  if (!project.video_url) {
    return {
      projectId: input.projectId,
      views: 0,
      engagement: 0,
      comments: 0,
      shares: 0,
      generatedAt: new Date().toISOString(),
    }
  }

  // Aggregate analytics from social posts. social_posts stores media as a
  // media_urls array and metrics in engagement_data (there is no media_url /
  // engagement_metrics column). Destructure the error: a refused read resolves
  // with data null, and every total below would then report a truthful-looking
  // zero for numbers nobody was allowed to see.
  const { data: posts, error: postsError } = await supabase
    .from("social_posts")
    .select("engagement_data")
    .contains("media_urls", [project.video_url])

  if (postsError) {
    throw new Error(`Failed to load video performance: ${postsError.message}`)
  }

  let totalViews = 0
  let totalEngagement = 0
  let totalComments = 0
  let totalShares = 0

  for (const post of posts || []) {
    const metrics = (post.engagement_data || {}) as Record<string, number>
    totalViews += metrics.views || 0
    totalEngagement += metrics.engagement || 0
    totalComments += metrics.comments || 0
    totalShares += metrics.shares || 0
  }

  return {
    projectId: input.projectId,
    views: totalViews,
    engagement: totalEngagement,
    comments: totalComments,
    shares: totalShares,
    generatedAt: new Date().toISOString(),
  }
}

// ============================================================================
// PRIVATE HELPER FUNCTIONS (No contracts - internal only)
// ============================================================================

async function generateScriptViaAI(params: {
  title: string
  description?: string
  strategy: string
  tone: string
  durationSeconds: number
  /** Brand voice + ThemFirst + Fair Housing, prepended to the prompt. */
  complianceBlocks?: string[]
  /** Tenant + actor for the AI cost ledger. The tenant is the PROJECT's own
   *  brokerage (already verified against the caller by
   *  generateVideoScriptAction's assertProjectInCallerBrokerage); the actor is
   *  the signed-in user. Distinct id spaces, resolved separately (§4). */
  brokerageId?: string | null
  userId?: string | null
}): Promise<string> {
  const durationLabel = params.durationSeconds >= 60
    ? `${Math.floor(params.durationSeconds / 60)}-minute`
    : `${params.durationSeconds}-second`

  // generateTextRouted takes a single prompt, so the guidelines lead it rather
  // than riding in a separate system message.
  const guidelines = params.complianceBlocks?.length
    ? `${params.complianceBlocks.join("\n\n")}\n\n`
    : ""

  // withSpokenScriptStandards keeps the caller's ask FIRST, then the charter,
  // then the spoken-delivery directive (the composer's contract) — so the
  // compliance guidelines still lead, and the output-format instruction sits
  // inside the ask the standards are appended to.
  const prompt = withSpokenScriptStandards(`${guidelines}You are an expert real estate video scriptwriter creating a ${durationLabel} property video script.

Title: "${params.title}"${params.description ? `\nContext: ${params.description}` : ""}
Strategy: ${params.strategy}
Tone: ${params.tone}

Write a scene-by-scene script with timestamps, narration, and visual direction.
Format each scene as:
[Scene N - M:SS-M:SS]
<visual direction>
<narration text>

Focus on viewer benefits — what the home means for their life — not feature lists.
Keep narration natural and conversational.
Audience: the buyer this home fits by its features, layout and price — speak to their situation, never to who they are (Fair Housing: no protected characteristics, no "perfect for" anyone).
Scene 1 opens on the hook — the strongest fact about the home in the first spoken line, never a greeting or a self-introduction.
The final scene closes on ONE no-pressure next step (a showing, a question to send) — no urgency, no pitch, no guarantees.`)

  const { text } = await generateTextRouted({
    brokerageId: params.brokerageId ?? null,
    userId: params.userId ?? null,
    prompt,
    feature: "video_script_generation",
    maxTokens: 1200,
    temperature: 0.7,
  })
  return text
}

function parseSceneBreakpoints(
  script: string,
  totalDuration: number
): Array<{ duration: number; description: string }> {
  const scenes: Array<{ duration: number; description: string }> = []
  const lines = script.split("\n").filter((l) => l.trim())

  const durationPerScene = totalDuration / Math.ceil(lines.length / 2)

  for (let i = 0; i < lines.length; i += 2) {
    scenes.push({
      duration: Math.round(durationPerScene),
      description: lines[i + 1] || lines[i],
    })
  }

  return scenes
}

/**
 * Submit a render job via the platform vendor dispatcher. dispatchVideo()
 * routes to D-ID — the platform's ONLY avatar-video vendor (owner rule:
 * D-ID + ElevenLabs, never HeyGen; getPlatformVideoProvider always resolves
 * "did"). Returns the provider's job id; the caller persists provider_job_id.
 *
 * Previously this function was named submitAvatarVideoRender() which falsely implied
 * a HeyGen-only path even though it has gone through dispatchVideo since the
 * D-ID-first refactor. Renamed for clarity.
 */
async function submitViaPlatformVendor(params: {
  script: string
  voiceProfileId: string
  avatarId: string
  estimatedDurationSeconds: number
  brokerageId: string
}): Promise<string> {
  if (!params.avatarId || params.avatarId.trim().length < 1) {
    throw new Error("avatarId is required to submit a video render job")
  }
  const result = await dispatchVideo({
    brokerageId:    params.brokerageId,
    templateId:     params.avatarId,
    recipientEmail: "system@internal",
    scriptVars: {
      script:           params.script,
      voice_profile_id: params.voiceProfileId,
      duration_seconds: String(params.estimatedDurationSeconds),
    },
    systemSource: "video_kernel",
  })
  if (!result.success) throw new Error(result.error ?? "Video provider submission failed")
  const jobId = result.messageId
  if (!jobId) throw new Error("Video provider returned no job id — cannot track job")
  return jobId
}

// ============================================================================
// GATED COORDINATED DISTRIBUTION (inter-manager bus)
// ============================================================================

/**
 * GATED, off-request video distribution proposal — used by the Campaign Orchestrator
 * when it consumes a `video_ready` signal from the Asset Manager.
 *
 * Unlike distributeVideoProject() (the user-initiated publish path, which inserts
 * social_posts as status='scheduled'/approval_status='approved' so the publisher cron
 * sends them), this proposes ONE multi-channel draft (status='draft',
 * approval_status='pending', platform='all') that NEVER auto-publishes — a human must
 * approve it in the Command Center first. It mirrors the gated marketing-bench pattern
 * (no connected social account required at draft time; the account is bound at publish).
 *
 * Idempotent per project: skips if a draft already carries this project's video as media.
 * Takes a caller-supplied service client so it runs from the signal handler (no request).
 */
export async function proposeGatedVideoDistribution(
  input: {
    brokerageId: string
    projectId: string
    title: string
    description: string
    tags?: string[]
  },
  client: SupabaseClient,
): Promise<{ ok: boolean; created: boolean; reason?: string; postId?: string }> {
  const supabase = client

  const { data: project, error: projErr } = await supabase
    .from("ai_video_projects")
    .select("id, brokerage_id, agent_id, listing_id, marketing_campaign_id, video_url, status")
    .eq("id", input.projectId)
    .maybeSingle()
  if (projErr) return { ok: false, created: false, reason: projErr.message }
  if (!project || !(project as any).video_url) {
    return { ok: false, created: false, reason: "video not ready (no video_url)" }
  }
  const videoUrl = (project as any).video_url as string

  // Idempotency — skip if a draft for this project's video already exists.
  const { data: existing } = await supabase
    .from("social_posts")
    .select("id")
    .eq("brokerage_id", input.brokerageId)
    .contains("media_urls", [videoUrl])
    .limit(1)
    .maybeSingle()
  if (existing) {
    return { ok: true, created: false, reason: "draft already exists for this project", postId: (existing as any).id }
  }

  // ONE multi-channel gated draft. platform='all' mirrors marketing-bench's
  // coordinated-stage pattern; a human picks/approves channels at the gate.
  const { data: inserted, error } = await supabase
    .from("social_posts")
    .insert({
      brokerage_id:          input.brokerageId,
      // NOTE: both ai_video_projects.agent_id and social_posts.agent_id FK agents.id
      // (verified against pg_constraint: ai_video_projects_agent_id_fkey REFERENCES
      // agents(id) since m366 — the older comment here claimed users.id and was
      // wrong). Still left null on the gated draft: the agent and the connected
      // social account are bound at approval/publish time, mirroring the gated
      // marketing-bench pattern.
      agent_id:              null,
      listing_id:            (project as any).listing_id ?? null,
      marketing_campaign_id: (project as any).marketing_campaign_id ?? null,
      platform:              "all",
      post_type:             "custom",
      content:               input.description,
      media_urls:            [videoUrl],
      hashtags:              input.tags ?? [],
      status:                "draft",
      approval_status:       "pending",
      ai_generated:          true,
      post_brief:            `Coordinated video distribution proposed by the Campaign Orchestrator from a finished render: ${input.title}`,
      created_at:            new Date().toISOString(),
    })
    .select("id")
    .maybeSingle()
  if (error || !inserted) return { ok: false, created: false, reason: error?.message ?? "insert failed" }
  return { ok: true, created: true, postId: (inserted as any).id }
}

