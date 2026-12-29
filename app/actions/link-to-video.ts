"use server"

import { createServiceClient } from "@/lib/supabase/service"
import { requireCaller, requireStaffCaller } from "@/lib/auth/require-caller"
import { revalidatePath } from "next/cache"
// THE ROUTED LANE (lane 77C, blind spot (3)). This file rode `generateAIResponse`
// from the lib/ai barrel — the pre-routing entry whose model choice is the
// caller's `request.model` cascade rather than AI_TASK_ROUTING, and whose
// system+prompt shape every other video-script writer in this tree left for
// generateTextRouted (app/actions/video/generate-script.ts, lib/video/
// avatar-explainer.ts). Same feature key, same tenant from the SESSION, same
// logAIUsage booking — one lane for one kind of call (§6).
import { generateTextRouted } from "@/lib/ai/models"
import { incrementFeatureUsage } from "@/lib/kernel/0.1-feature-access"
import { mayUseFeature } from "@/lib/billing/billing-access"
// TOMBSTONE (dead-import tranche): `resolveProvider` (lib/kernel/providers.ts:85)
// was imported here and never called. The VIDEO provider for this lane is
// resolved by `resolveVideoProvider` inside the canonical creator this file
// already delegates to — app/actions/video/create-video-project.ts:669 — and the
// render itself goes out through lib/did:generateVideo, which is platform-locked
// to D-ID. Nothing was lost.
//
// TOMBSTONE (dead-import tranche): `KernelEvent` / `processKernelEvent` were
// imported and never called. The lifecycle event for this lane is emitted by the
// same creator: app/actions/video/create-video-project.ts:747 inserts
// lifecycle_events(VIDEO_GENERATION_REQUESTED) and :765 calls processKernelEvent.
// A second emission here would have double-notified on every render.
import {
  buildComplianceSystemBlocks,
  postcheckScript,
  PROHIBITED_PHRASE_RED_FLAG_PREFIX,
  COMPLIANCE_UNKNOWN_PREFIX,
} from "@/lib/video/script-compliance"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"

// Every function in this file used to be unauthenticated. Caller could
// generate AI video scripts attributed to any organization (burning AI
// budget), check/update/delete any video by id, and pull any user's
// video queue. Now: session is required + organization ownership is
// verified.
// TOMBSTONE (§1.1, 2026-09-08): local `requireCaller` lived here; survivor
// lib/auth/require-caller.ts:requireCaller (this lane's fold-in of the
// 2026-09-03 wave-26 survivor)

// Verify the (organizationId, organizationType) refers to caller's brokerage
// (or a team within caller's brokerage). Returns ok on success.
async function verifyOrgAccess(
  organizationId: string,
  organizationType: "brokerage" | "team",
  callerBrokerageId: string,
): Promise<boolean> {
  const svc = createServiceClient()
  if (organizationType === "brokerage") {
    return organizationId === callerBrokerageId
  }
  // team — must belong to caller's brokerage
  const { data: team } = await svc
    .from("teams")
    .select("brokerage_id")
    .eq("id", organizationId)
    .maybeSingle()
  return !!team && team.brokerage_id === callerBrokerageId
}

// Helper: verify the video belongs to caller's brokerage
async function verifyVideoAccess(videoQueueId: string, callerBrokerageId: string): Promise<
  | { ok: true; video: { id: string; organization_id: string; organization_type: string; user_id: string } }
  | { ok: false }
> {
  const svc = createServiceClient()
  const { data: video } = await svc
    .from("video_generation_queue")
    .select("id, organization_id, organization_type, user_id")
    .eq("id", videoQueueId)
    .maybeSingle()
  if (!video) return { ok: false }
  const allowed = await verifyOrgAccess(
    video.organization_id as string,
    video.organization_type as "brokerage" | "team",
    callerBrokerageId,
  )
  if (!allowed) return { ok: false }
  return { ok: true, video: video as any }
}

// Generate AI script from URL
export async function generateVideoScript(params: {
  url: string
  contentCategory: string
  organizationId: string
  organizationType: "brokerage" | "team"
  userId?: string  // ignored — derived from session
}) {
  const auth = await requireStaffCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  if (!(await verifyOrgAccess(params.organizationId, params.organizationType, auth.brokerageId))) {
    return { success: false, error: "Forbidden" }
  }

  // ── THE TIER GATE ──────────────────────────────────────────────────────────
  // BUILT, not tidied. `canAccessFeature` was imported by this file and called
  // by nothing, so this AI-spending entry ran with no entitlement check at all.
  // Key `video_generation` — the spelling already in force at
  // app/dashboard/video/page.tsx:13 and lib/kernel/marketing.ts:904.
  const access = await mayUseFeature(auth.userId, "video_generation")
  if (!access.allowed) {
    return { success: false, error: access.reason ?? "Video generation is not available on your plan" }
  }

  const supabase = createServiceClient()

  try {
    // Fetch organization compliance rules
    const { data: org } = await supabase
      .from(params.organizationType === "brokerage" ? "brokerages" : "teams")
      .select("compliance_rules")
      .eq("id", params.organizationId)
      .single()

    if (!org) throw new Error("Organization not found")

    // Brand voice + ThemFirst + Fair Housing, injected proactively — the same
    // blocks the /dashboard/videos/create wizard uses. This path had the
    // bespoke checkCompliance() pass below but nothing that told the model
    // what the brokerage's voice is, so it generated off-brand copy and then
    // graded it.
    const complianceBlocks = await buildComplianceSystemBlocks(auth.brokerageId)

    // THE SHARED SPOKEN-SCRIPT STANDARDS (lane 76D): this is a VOICEOVER
    // script — SCRIPT_QUALITY_CHARTER + SPOKEN_REALISM_DIRECTIVE through the
    // ONE composer (lib/video/realism-profile.ts), and scanForAiTells on the
    // result below, same as every other narration writer.
    const { scanForAiTells, withSpokenScriptStandards } = await import("@/lib/video/realism-profile")

    // Use AI to generate script from URL content — the ROUTED lane, booked to
    // the session's tenant (feature key from AI_TASK_ROUTING).
    const response = await generateTextRouted({
      feature: "video_script_generation",
      userId: auth.userId,
      brokerageId: auth.brokerageId,
      system: complianceBlocks.join("\n\n"),
      prompt: withSpokenScriptStandards(`Create a 75-word engaging voiceover script for a ${params.contentCategory} video based on this URL: ${params.url}

Requirements:
- Professional yet conversational tone
- Follow real estate compliance: no discriminatory language
- Include required disclaimers: ${org?.compliance_rules?.required_disclaimers?.join(", ") || "Licensed Real Estate Agent"}
- Focus on benefits and features
- Make it compelling for social media

Return ONLY the script text, no formatting or labels.`),
    })

    // Create video queue entry — stamp user_id + organization from session/verified params
    const { data: videoQueue, error } = await supabase
      .from("video_generation_queue")
      .insert({
        user_id: auth.userId,
        organization_id: params.organizationId,
        organization_type: params.organizationType,
        source_url: params.url,
        content_category: params.contentCategory,
        ai_generated_script: response.text,
        edited_script: response.text,
        script_status: "pending",
        compliance_approved: false,
      })
      .select()
      .single()

    if (error) throw error

    // Run compliance check (bespoke AI pass — writes compliance_flags + script_status)
    await checkCompliance(videoQueue.id)

    // Kernel gate, on top of the AI pass. These two are not redundant: the AI
    // check is a judgement call over a prompt, the kernel gate is the
    // deterministic rule array shared with every other outbound surface, and
    // it writes the compliance_events audit row. A deterministic Fair Housing
    // hit is not overridable by the AI's opinion, so it forces the row back to
    // needs_revision even if checkCompliance had just approved it.
    const kernelFindings = await postcheckScript(
      { userId: auth.userId, brokerageId: auth.brokerageId },
      response.text,
      params.contentCategory === "property_listing" ? "seller" : "buyer",
    )
    // REALISM (lane 76D) — ADVISORY, same posture as generate-script.ts and
    // create-video-project.ts's improveScript: an AI-tell finding never
    // starts with the FairHousing:/ProhibitedPhrase(blocking):/Compliance:
    // UNKNOWN prefixes the severity map below grades as a violation, so it
    // lands as a `warning` flag the agent sees and never forces needs_revision.
    const kernelWarnings = [...(kernelFindings ?? []), ...scanForAiTells(response.text)]

    if (kernelWarnings?.length) {
      const { data: current } = await supabase
        .from("video_generation_queue")
        .select("compliance_flags")
        .eq("id", videoQueue.id)
        .maybeSingle()

      const existingFlags = Array.isArray(current?.compliance_flags) ? current.compliance_flags : []
      // THREE THINGS COUNT AS A VIOLATION HERE, not one.
      //   · FairHousing: — the deterministic rule array, as before.
      //   · ProhibitedPhrase(blocking): — a word THIS BROKERAGE marked
      //     `critical` in Settings → Prohibited phrases. The settings screen
      //     tells the broker in so many words that critical is "the only
      //     severity that makes content FAIL the scan"; grading it as a mere
      //     warning on the one lane that HAS a needs_revision lever would make
      //     that sentence false.
      //   · Compliance: UNKNOWN — the gate could not run. This lane has a
      //     `compliance_check_passed` column, and writing "passed" for a check
      //     that never happened is the fail-open in column form.
      const kernelFlags = kernelWarnings.map((issue) => ({
        severity:
          issue.startsWith("FairHousing:") ||
          issue.startsWith(PROHIBITED_PHRASE_RED_FLAG_PREFIX) ||
          issue.startsWith(COMPLIANCE_UNKNOWN_PREFIX)
            ? "violation"
            : "warning",
        issue,
        suggestion: "Regenerate or edit the script to clear this before rendering.",
        source: "kernel_gate",
      }))
      const hasViolation = kernelFlags.some((f) => f.severity === "violation")

      const { error: mergeError } = await supabase
        .from("video_generation_queue")
        .update({
          compliance_flags: [...existingFlags, ...kernelFlags],
          ...(hasViolation
            ? { compliance_check_passed: false, script_status: "needs_revision" }
            : {}),
        })
        .eq("id", videoQueue.id)

      if (mergeError) {
        console.error("[link-to-video] Failed to merge kernel compliance flags:", mergeError)
      }
    }

    revalidatePath("/content-studio")
    return { success: true, videoQueue, complianceWarnings: kernelWarnings }
  } catch (error) {
    console.error("[link-to-video] Generate video script error:", error)
    return { success: false, error: "Failed to generate script" }
  }
}

// Check script compliance — burns paid AI inference
export async function checkCompliance(videoQueueId: string) {
  const auth = await requireStaffCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  const access = await verifyVideoAccess(videoQueueId, auth.brokerageId)
  if (!access.ok) return { success: false, error: "Forbidden" }
  return ledgered(auth, { action: "marketing.video_script.compliance_check", subject: { type: "video_generation_queue", id: videoQueueId }, riskClass: "LOW_RISK_WRITE" }, async () => {

  const supabase = createServiceClient()

  try {
    const { data: video } = await supabase
      .from("video_generation_queue")
      .select("*")  // brokerages has no compliance_rules column — the embed failed the whole query
      .eq("id", videoQueueId)
      .single()

    if (!video) throw new Error("Video not found")

    const script = video.edited_script || video.ai_generated_script
    const complianceRules = video.brokerages?.compliance_rules || {}

    // Use AI to check compliance — ROUTED lane. Booked to the SESSION's
    // brokerage, not `video.organization_id`: that column is a teams.id when
    // organization_type='team', and verifyVideoAccess above already proved the
    // video belongs to the caller's brokerage, so auth.brokerageId is the one
    // tenant the ledger may bill (§4, §5 — a wrong number there is a wrong invoice).
    const complianceResponse = await generateTextRouted({
      feature: "video_script_generation",
      userId: auth.userId,
      brokerageId: auth.brokerageId,
      prompt: `Analyze this real estate video script for compliance violations:

Script: "${script}"

Check for:
1. Fair Housing Act violations (mentions of race, religion, familial status, national origin, sex, disability)
2. Discriminatory language: ${complianceRules.restricted_keywords?.join(", ")}
3. Required disclaimers present: ${complianceRules.required_disclaimers?.join(", ")}
4. Copyright/trademark concerns
5. NAR Code of Ethics adherence

Return JSON: {
  "passed": boolean,
  "flags": [{"severity": "warning"|"violation", "issue": string, "suggestion": string}],
  "score": number 0-100
}`,
    })

    const complianceResult = JSON.parse(complianceResponse.text)

    const { error: complianceSaveErr } = await supabase
      .from("video_generation_queue")
      .update({
        compliance_check_passed: complianceResult.passed && complianceResult.score >= 75,
        compliance_flags: complianceResult.flags,
        script_status: complianceResult.passed ? "approved" : "needs_revision",
      })
      .eq("id", videoQueueId)
    if (complianceSaveErr) return { success: false, error: `Compliance ran but could not be saved: ${complianceSaveErr.message}` }

    revalidatePath("/content-studio")
    return { success: true, compliance: complianceResult }
  } catch (error) {
    console.error("[link-to-video] Check compliance error:", error)
    return { success: false, error: "Failed to check compliance" }
  }
  })
}

// Update script
export async function updateVideoScript(videoQueueId: string, editedScript: string) {
  const auth = await requireStaffCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  const access = await verifyVideoAccess(videoQueueId, auth.brokerageId)
  if (!access.ok) return { success: false, error: "Forbidden" }
  return ledgered(auth, { action: "marketing.video_script.update", subject: { type: "video_generation_queue", id: videoQueueId }, riskClass: "LOW_RISK_WRITE" }, async () => {

  const supabase = createServiceClient()

  try {
    const { error } = await supabase
      .from("video_generation_queue")
      .update({
        edited_script: editedScript,
        script_status: "pending",
      })
      .eq("id", videoQueueId)

    if (error) throw error

    // Re-run compliance check
    await checkCompliance(videoQueueId)

    revalidatePath("/content-studio")
    return { success: true }
  } catch (error) {
    console.error("[link-to-video] Update video script error:", error)
    return { success: false, error: "Failed to update script" }
  }
  })
}

// Start video generation
export async function startVideoGeneration(videoQueueId: string) {
  const auth = await requireStaffCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  const access = await verifyVideoAccess(videoQueueId, auth.brokerageId)
  if (!access.ok) return { success: false, error: "Forbidden" }

  // ── THE TIER GATE, ON THE PAID RENDER ──────────────────────────────────────
  // This is the D-ID spend door. It was gated for TENANCY (verifyVideoAccess
  // above) and for COMPLIANCE (compliance_approved below) but never for
  // ENTITLEMENT — `canAccessFeature` was imported by this file and called by
  // nothing.
  const entitlement = await mayUseFeature(auth.userId, "video_generation")
  if (!entitlement.allowed) {
    return { success: false, error: entitlement.reason ?? "Video generation is not available on your plan" }
  }

  const supabase = createServiceClient()

  try {
    // THIS BUTTON USED TO SET A STATUS AND NOTHING ELSE.
    //
    // It wrote status='generating_audio' and returned "Video generation
    // started" — but no renderer was ever invoked and no row existed for one to
    // find. The Content Studio table then showed "Generating Audio" forever, and
    // its Download control was gated on a 'completed' this path could not reach.
    // The script was real, the compliance check was real, and the middle was
    // missing entirely.
    //
    // The render rail is ai_video_projects: /api/did/generate-video submits the
    // job, poll-did-videos drives it to completed/failed, and
    // video-pipeline-reaper fails anything that stalls. The queue row reaches a
    // terminal state through its project_id via the m365 trigger — so all this
    // has to do is put the work on that rail.
    const { data: queued, error: readError } = await supabase
      .from("video_generation_queue")
      .select("id, project_id, edited_script, ai_generated_script, source_url, content_category, compliance_approved, user_id, organization_id")
      .eq("id", videoQueueId)
      .maybeSingle()

    if (readError) {
      console.error("[link-to-video] Queue read error:", readError)
      return { success: false, error: "Could not load the video" }
    }
    if (!queued) return { success: false, error: "Video not found" }

    const script = (queued.edited_script || queued.ai_generated_script || "").trim()
    if (!script) {
      return { success: false, error: "There is no script to render yet — generate or edit one first." }
    }
    // The compliance check already exists on this table and had no gate reading
    // it. A script that has not cleared it must not reach a paid render.
    if (queued.compliance_approved !== true) {
      return {
        success: false,
        error: "This script has not passed the compliance check yet. Review it before generating the video.",
      }
    }

    // Adopt an existing project on a re-run rather than creating a second one.
    let projectId = queued.project_id as string | null
    if (!projectId) {
      // Through the CANONICAL creator, not a hand-rolled insert — it resolves
      // the video provider and stamps the provider columns too, and it keeps
      // ai_video_projects.agent_id written from one place. That column is
      // mid-migration (FK users(id) today, scheduled to re-point to agents(id);
      // see scripts/agent-id-repoint-guard.ts), so a second writer passing a
      // users id would have grown a backlog that may only shrink.
      const { createVideoProject } = await import("@/app/actions/video/create-video-project")
      const created = await createVideoProject({
        brokerageId:     auth.brokerageId ?? "",
        agentUserId:     queued.user_id ?? auth.userId,
        title:           `Link-to-video: ${queued.source_url ?? "untitled"}`.slice(0, 200),
        script,
        videoType:       "avatar_explainer",
        backgroundType:  "solid",
        format:          "vertical",
        durationSeconds: 60,
        captionsEnabled: true,
      })

      if (!created.success || !created.project) {
        console.error("[link-to-video] Project create error:", created.error)
        return { success: false, error: created.error ?? "Could not start the render" }
      }
      projectId = created.project.id

      const { error: linkError } = await supabase
        .from("video_generation_queue")
        .update({ project_id: projectId })
        .eq("id", videoQueueId)
      if (linkError) {
        console.error("[link-to-video] Queue/project link error:", linkError)
        return { success: false, error: "Could not start the render" }
      }
    }

    // Submit the job. generateVideo resolves the agent's own D-ID twin from
    // agentUserId and REFUSES rather than rendering a stock stranger when the
    // agent has no avatar configured — so a missing twin reaches the agent as an
    // instruction instead of a wrong face.
    const { generateVideo } = await import("@/lib/did")
    const render = await generateVideo({
      script,
      agentUserId: queued.user_id ?? auth.userId,
      brokerageId: auth.brokerageId ?? "",
    })

    if (render.status === "error" || !render.videoId) {
      const reason = render.note ?? "the video provider refused the job"
      await sentinelWrite(supabase, supabase
        .from("ai_video_projects")
        .update({ status: "failed", error_message: `Render not started: ${reason}` })
        .eq("id", projectId), { table: "ai_video_projects", flow: "link_to_video_render_fail", reason: "failure stamp; the caller is told the render did not start" })
      // The queue row follows to 'failed' through the m365 trigger.
      revalidatePath("/content-studio")
      return { success: false, error: reason }
    }

    // Exactly what poll-did-videos selects on: status='generating' AND
    // provider_job_id NOT NULL AND provider_metadata->>provider='did'.
    // mode 'talk' because lib/did/index.ts posts to /talks.
    const { error: stampError } = await supabase
      .from("ai_video_projects")
      .update({
        status:            "generating",
        provider_job_id:   render.videoId,
        provider_status:   "processing",
        provider_metadata: { provider: "did", mode: "talk", talk_id: render.videoId },
        error_message:     null,
        // updated_at moves with provider_metadata (wave 159 round QZ, fix lane FP3 — FP1 note 3): the Video Studio's cut save and
        // every other compare-and-set on ai_video_projects.updated_at (lib/video/video-staging.ts saveVideoStudioCut) see this write.
        updated_at:        new Date().toISOString(),
      })
      .eq("id", projectId)

    if (stampError) {
      console.error("[link-to-video] Provider stamp error:", stampError)
      return { success: false, error: "The render started but could not be tracked — please retry." }
    }

    // Counted AFTER the render is on the rail, never before — one increment per
    // video, at the door that actually spends. `incrementFeatureUsage` was
    // imported by this file and called by nothing, so every link-to-video render
    // left the per-tier usage counter untouched.
    const counted = await incrementFeatureUsage(auth.userId, "video_generation")
    if (!counted.success) {
      console.error("[link-to-video] feature_usage_tracking increment failed:", counted.error)
    }

    revalidatePath("/content-studio")
    return { success: true, message: "Video generation started", projectId }
  } catch (error) {
    console.error("[link-to-video] Start video generation error:", error)
    return { success: false, error: "Failed to start video generation" }
  }
}

export async function getVideoQueue(_userId?: string) {
  const auth = await requireCaller()
  if (!auth.ok) return []

  const supabase = createServiceClient()

  try {
    // Read queue for caller's brokerage (org_id matches brokerage_id when
    // organization_type='brokerage'; we also include team-scoped rows whose
    // team belongs to caller's brokerage via a separate query).
    const { data: brokerageVideos, error } = await supabase
      .from("video_generation_queue")
      // The rendered file lives on the PROJECT, not the queue row — the queue has
      // no output column at all, which is why the Content Studio's Download
      // control was removed as unbackable. Embedding the project restores it.
      .select("*, ai_video_projects(video_url, thumbnail_url, status, error_message)")
      .eq("organization_id", auth.brokerageId)
      .eq("organization_type", "brokerage")
      .order("created_at", { ascending: false })
      .limit(50)

    if (error) {
      if (error.code === "PGRST205" || error.message?.includes("Could not find the table")) {
        return []
      }
      console.error("[link-to-video] Get video queue error:", error)
      return []
    }

    // Add team videos where the team belongs to caller's brokerage
    const { data: teams } = await supabase
      .from("teams")
      .select("id")
      .eq("brokerage_id", auth.brokerageId)
    const teamIds = (teams ?? []).map((t: any) => t.id)
    let teamVideos: any[] = []
    if (teamIds.length > 0) {
      const { data: tv } = await supabase
        .from("video_generation_queue")
        .select("*, ai_video_projects(video_url, thumbnail_url, status, error_message)")
        .in("organization_id", teamIds)
        .eq("organization_type", "team")
        .order("created_at", { ascending: false })
        .limit(50)
      teamVideos = tv ?? []
    }

    return [...(brokerageVideos ?? []), ...teamVideos]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 50)
  } catch (error) {
    console.error("[link-to-video] Get video queue error:", error)
    return []
  }
}

// Get single video details
export async function getVideoDetails(videoQueueId: string) {
  const auth = await requireCaller()
  if (!auth.ok) throw new Error(auth.error)

  const access = await verifyVideoAccess(videoQueueId, auth.brokerageId)
  if (!access.ok) throw new Error("Forbidden")

  const supabase = createServiceClient()

  // THIS FUNCTION HAD NEVER RETURNED — IT ALWAYS THREW.
  //
  // It embedded `video_processing_log(*)` and `video_social_publishes(*)`.
  // NEITHER TABLE EXISTS in the live database, and in fact NOTHING in the schema
  // carries a foreign key to video_generation_queue at all, so no relation of any
  // name could ever have been embedded from this row. PostgREST rejects the whole
  // query on an unresolvable embed, and the `if (error) throw error` below turned
  // that into an exception on every single call.
  //
  // PROCESSING HISTORY IS REAL, ONE HOP AWAY. video_generation_queue.project_id
  // FKs ai_video_projects — the rail that actually renders and reaches a terminal
  // state (see the m365 note in getVideoQueue above) — and video_render_log.project_id
  // FKs the same project. So the render attempts hang off the PROJECT, not off the
  // queue row, and that is how they are read here.
  //
  // SOCIAL PUBLISHES ARE HONESTLY ABSENT. There is no publish ledger reachable
  // from a queued video: social_publish_log keys on social_posts.id, and neither
  // social_posts nor any table between it and ai_video_projects carries a video
  // link. The queue row's own `social_caption` is as far as the schema goes. Do
  // not re-add a `video_social_publishes` embed — it has never existed.
  const { data, error } = await supabase
    .from("video_generation_queue")
    .select(
      "*, ai_video_projects(id, title, status, video_provider, provider_job_id, provider_status, video_url, thumbnail_url, error_message, published_at, completed_at, created_at, " +
        "video_render_log(id, status, provider, provider_job_id, render_duration_seconds, cost_usd, error_message, created_at))",
    )
    .eq("id", videoQueueId)
    .single()

  if (error) throw error
  return data
}

// Generate social caption — paid AI
export async function generateSocialCaption(videoQueueId: string) {
  const auth = await requireStaffCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  const access = await verifyVideoAccess(videoQueueId, auth.brokerageId)
  if (!access.ok) return { success: false, error: "Forbidden" }
  return ledgered(auth, { action: "marketing.video_caption.generate", subject: { type: "video_generation_queue", id: videoQueueId }, riskClass: "LOW_RISK_WRITE" }, async () => {

  const supabase = createServiceClient()

  try {
    const { data: video } = await supabase.from("video_generation_queue").select("*").eq("id", videoQueueId).single()

    if (!video) throw new Error("Video not found")

    const captionResponse = await generateTextRouted({
      feature: "video_script_generation",
      userId: auth.userId,
      brokerageId: auth.brokerageId,
      prompt: `Create an engaging social media caption for this video:

Category: ${video.content_category}
Script: ${video.edited_script || video.ai_generated_script}

Requirements:
- Attention-grabbing hook
- 3-5 relevant hashtags
- Clear call-to-action
- Compliant with real estate advertising rules
- Maximum 200 characters

Return only the caption text.`,
    })

    const { error: captionSaveErr } = await supabase.from("video_generation_queue").update({ social_caption: captionResponse.text }).eq("id", videoQueueId)
    if (captionSaveErr) return { success: false, error: `Caption generated but not saved: ${captionSaveErr.message}` }

    revalidatePath("/content-studio")
    return { success: true, caption: captionResponse.text }
  } catch (error) {
    console.error("[link-to-video] Generate social caption error:", error)
    return { success: false, error: "Failed to generate caption" }
  }
  })
}

// Delete video
export async function deleteVideo(videoQueueId: string) {
  const auth = await requireStaffCaller()
  if (!auth.ok) return { success: false, error: auth.error }

  const access = await verifyVideoAccess(videoQueueId, auth.brokerageId)
  if (!access.ok) return { success: false, error: "Forbidden" }
  return ledgered(auth, { action: "marketing.video.delete", subject: { type: "video_generation_queue", id: videoQueueId }, riskClass: "IRREVERSIBLE" }, async () => {

  const supabase = createServiceClient()

  try {
    const { error } = await supabase.from("video_generation_queue").delete().eq("id", videoQueueId)

    if (error) throw error

    revalidatePath("/content-studio")
    return { success: true }
  } catch (error) {
    console.error("[link-to-video] Delete video error:", error)
    return { success: false, error: "Failed to delete video" }
  }
  })
}

// Get user organizations — derives from session, not from caller param
export async function getUserOrganizations(_userId?: string) {
  const auth = await requireCaller()
  if (!auth.ok) return []

  const supabase = createServiceClient()

  try {
    // organization_members was a writer-less legacy table (burn-down round 6 repoint) — orgs are
    // rebuilt from users.brokerage_id (brokerage org) + team_members via the user's agents row (team orgs).
    const orgs: Array<{ id: string; name: string; type: "brokerage" | "team" }> = []

    const { data: brokerage } = await supabase
      .from("brokerages")
      .select("id, name")
      .eq("id", auth.brokerageId)
      .maybeSingle()
    if (brokerage) orgs.push({ id: brokerage.id as string, name: (brokerage.name as string) ?? "Unknown", type: "brokerage" })

    const { data: agentRow } = await supabase
      .from("agents")
      .select("id")
      .eq("user_id", auth.userId)
      .maybeSingle()
    if (agentRow?.id) {
      const { data: memberships } = await supabase
        .from("team_members")
        .select("team_id")
        .eq("agent_id", agentRow.id)
        .eq("is_active", true)
      const teamIds = [...new Set((memberships ?? []).map((m: any) => m.team_id).filter(Boolean))]
      if (teamIds.length) {
        const { data: teams } = await supabase
          .from("teams")
          .select("id, name")
          .in("id", teamIds)
          .is("deleted_at", null)
        for (const t of teams ?? []) {
          orgs.push({ id: t.id as string, name: (t.name as string) ?? "Unknown", type: "team" })
        }
      }
    }

    return orgs
  } catch (error) {
    console.error("[link-to-video] Get user organizations error:", error)
    return []
  }
}

/**
 * WAVE 155 (lane 155R9, G12): ONE agent_action_ledger receipt per session write — ledgerSessionAction
 * (lib/kernel/action-ledger.ts) does the claim → run → settle. Who and which tenant come from the SESSION (CLAUDE.md §4);
 * "session" resolves them through getAgentContext. NO idempotency key: a person's second save runs again and leaves a
 * second receipt. The export's value comes back unchanged; a refused claim (only a malformed action name, caught by
 * test:action-ledger §14) throws instead of returning a value of another shape. No session tenant → the write runs exactly
 * as before, unrecorded (agent_action_ledger.brokerage_id is NOT NULL — there is no valid row to write).
 * @proofSeam scripts/ledger-receipts-transaction2-guard.ts
 */
async function ledgered<T>(
  who: { userId?: string | null; brokerageId?: string | null; agentId?: string | null } | null | undefined | "session",
  what: { action: string; subject: { type: string; id?: string | null; ref?: string | null }; riskClass: string; detail?: Record<string, unknown> },
  run: () => Promise<T>,
): Promise<T> {
  const seat = who === "session" ? await (await import("@/lib/identity/get-agent-context")).getAgentContext() : who
  if (!seat?.userId || !seat.brokerageId) return run()
  const id = what.subject.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(what.subject.id) ? what.subject.id : null
  const subject = { type: what.subject.type, id, ref: id ? what.subject.ref ?? null : what.subject.ref ?? what.subject.id ?? null }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const r = await ledgerSessionAction({ brokerageId: seat.brokerageId, action: what.action, actor: { type: "user", userId: seat.userId, agentId: seat.agentId ?? null }, subject, riskClass: what.riskClass, reasonCode: "HUMAN_REQUESTED", detail: what.detail ?? null }, async () => { ran = true; return run() })
  if (!ran) throw new Error((r as { error?: string }).error ?? "action ledger refused the claim")
  return r as T
}
