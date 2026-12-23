"use server"

// app/dashboard/marketing/video-staging/actions.ts — the Video Staging screen's doors (wave 146, lane 146F — owner rulings 4 + 9).
// Every export is a public endpoint: the tenant comes from the SESSION, the video is re-read in that tenant by the lib, and the
// approver is the SESSION user — the lib refuses anyone the authority hierarchy did not assign (lib/video/video-staging.ts).

import { createServiceClient } from "@/lib/supabase/service"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { revalidatePath } from "next/cache"
import { getStaffAgentContext } from "@/lib/auth/require-caller"

/** This tenant's non-listing broadcast videos and their stage (the admin roster sees the tenant's; an agent their own). */
export async function listStagedVideosAction() {
  try {
    const ctx = await getAgentContext()
    if (!ctx.brokerageId || !ctx.userId) return { success: false as const, error: "Not authenticated" }
    const svc = createServiceClient()
    const { listStagedVideos } = await import("@/lib/video/video-staging")
    const res = await listStagedVideos(svc, { brokerageId: ctx.brokerageId })
    if (res.error) return { success: false as const, error: res.error }
    let videos = res.videos
    if (isAdminOrBroker({ user_type: ctx.role })) {
      // WAVE 159 (lane 159A4): the roster arm is the ONE list scope (lib/auth/agent-work-oversight.ts), not the tenant — a team
      // lead or an office broker sees the videos of the agents it oversees (and any it was assigned to approve), never every
      // agent's. Unreadable → refused.
      const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
      const listed = await resolveAgentWorkListScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.role })
      if (!listed.ok) return { success: false as const, error: listed.error }
      if (listed.scope.kind !== "tenant") {
        const ids = videos.map((v) => v.id)
        const { data: owners, error: ownersErr } = ids.length
          ? await svc.from("ai_video_projects").select("id, agent_id").eq("brokerage_id", ctx.brokerageId).in("id", ids)
          : { data: [], error: null }
        if (ownersErr) return { success: false as const, error: "Videos could not be read right now." }
        const ownerOf = new Map(((owners ?? []) as Array<{ id: string; agent_id: string | null }>).map((r) => [r.id, r.agent_id]))
        const scope = listed.scope
        videos = videos.filter((v) => v.approverUserIds.includes(ctx.userId) || (ownerOf.get(v.id) ? agentWorkInListScope(scope, { agentId: ownerOf.get(v.id) ?? null }) : false))
      }
    } else {
      if (!ctx.agentId) return { success: true as const, videos: videos.filter((v) => v.approverUserIds.includes(ctx.userId)), userId: ctx.userId, ...(await adCampaignChoices(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, role: ctx.role })) }
      const { data: own, error: ownErr } = await svc.from("ai_video_projects").select("id").eq("brokerage_id", ctx.brokerageId).eq("agent_id", ctx.agentId)
      if (ownErr) return { success: false as const, error: `videos unreadable: ${ownErr.message}` }
      const mine = new Set(((own ?? []) as Array<{ id: string }>).map((r) => r.id))
      videos = videos.filter((v) => mine.has(v.id) || v.approverUserIds.includes(ctx.userId))
    }
    return { success: true as const, videos, userId: ctx.userId, ...(await adCampaignChoices(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, role: ctx.role })) }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to list staged videos" }
  }
}

/** (Re-)stage one video — rights, branding, audience, channels, approver. */
export async function stageVideoAction(videoId: string) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.brokerageId || !ctx.userId) return { success: false as const, error: "Not authenticated" }
    const svc = createServiceClient()
    if (!isAdminOrBroker({ user_type: ctx.role })) {
      const { data, error } = await svc.from("ai_video_projects").select("agent_id").eq("id", videoId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
      if (error) return { success: false as const, error: `video unreadable: ${error.message}` }
      if (!data || !ctx.agentId || (data as { agent_id?: string | null }).agent_id !== ctx.agentId) return { success: false as const, error: "Forbidden" }
    } else {
      // WAVE 159 (lane 159A4): the roster arm stages only a video whose agent sits in its list scope, with write reach —
      // before the ledger claim and the staging write (which assigns approvers and rings their bell).
      const { data, error } = await svc.from("ai_video_projects").select("agent_id").eq("id", videoId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
      if (error) return { success: false as const, error: `video unreadable: ${error.message}` }
      if (!data) return { success: false as const, error: "Forbidden" }
      const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
      const listed = await resolveAgentWorkListScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.role })
      if (!listed.ok) return { success: false as const, error: listed.error }
      const owner = (data as { agent_id?: string | null }).agent_id ?? null
      if (!listed.scope.canWrite || (listed.scope.kind !== "tenant" && !(owner && agentWorkInListScope(listed.scope, { agentId: owner })))) {
        return { success: false as const, error: "That video belongs to an agent outside the teams or offices you oversee." }
      }
    }
    // WAVE 155 (155R17): the receipt — the SESSION's user and tenant; staging is a draft step (the approver releases).
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const brokerageId = ctx.brokerageId
    const out = await ledgerSessionAction({ brokerageId, action: "marketing.video_project.stage", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null }, subject: { type: "ai_video_project", id: videoId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
    const { stageVideoForPublication } = await import("@/lib/video/video-staging")
    const r = await stageVideoForPublication(svc, { brokerageId, videoId })
    if (!r.ok) return { success: false as const, error: r.error }
    revalidatePath("/dashboard/marketing/video-staging")
    return r.staged
      ? { success: true as const, stage: r.stage, blockers: [...r.blockers, ...r.waitingOn], notified: r.notified }
      : { success: true as const, stage: null, blockers: [r.reason], notified: 0 }
    })
    return "stage" in out ? out : { success: false as const, error: out.error ?? "Failed to stage the video" }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to stage the video" }
  }
}

/** The ASSIGNED approver approves — the session user must be one the authority hierarchy assigned. */
export async function approveStagedVideoAction(videoId: string) {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { success: false as const, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.brokerageId || !ctx.userId) return { success: false as const, error: "Not authenticated" }
    const { approveStagedVideo } = await import("@/lib/video/video-staging")
    const r = await approveStagedVideo(createServiceClient(), { brokerageId: ctx.brokerageId, videoId, approverUserId: ctx.userId })
    if (!r.ok) return { success: false as const, error: r.error }
    revalidatePath("/dashboard/marketing/video-staging")
    return { success: true as const, stage: r.stage }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "Failed to approve the video" }
  }
}

// ── ON-CAMERA RELEASES (wave 159, lane ZV) ────────────────────────────────────────────────────────────────────────────────
// A real person who is not the agent appears in a video only with a RECORDED release (lib/video/video-staging.ts). These doors
// record one on the spot — the person reads the release text in full and signs with their typed name; a minor's parent or
// guardian signs for them — and name it on the video it covers, or record the person's withdrawal. Staff seats only
// (getStaffAgentContext); the tenant and the recorder are the SESSION's, never a body's; a session viewing as someone else is
// refused (a release is the person's own act, signed with the agent present — a support grant never signs one). The video reach
// is the staging door's: an agent reaches their own video, the admin roster a video in its list scope with write reach. Each
// leaves a receipt (lib/kernel/action-ledger.ts ledgerSessionAction, risk class LEGAL).

async function onCameraVideoReach(svc: ReturnType<typeof createServiceClient>, ctx: { userId: string; brokerageId: string; agentId: string | null; role: string }, videoId: string, doing = "record a release for it"): Promise<string | null> {
  const { data, error } = await svc.from("ai_video_projects").select("agent_id").eq("id", videoId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (error) return `The video could not be read right now (${error.message}).`
  if (!data) return "No such video in your brokerage."
  const owner = (data as { agent_id?: string | null }).agent_id ?? null
  if (!isAdminOrBroker({ user_type: ctx.role })) return ctx.agentId && owner === ctx.agentId ? null : `Only the agent who made this video, or a leader who oversees them, can ${doing}.`
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const listed = await resolveAgentWorkListScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.role })
  if (!listed.ok) return listed.error
  if (!listed.scope.canWrite || (listed.scope.kind !== "tenant" && !(owner && agentWorkInListScope(listed.scope, { agentId: owner })))) {
    return "That video belongs to an agent outside the teams or offices you oversee."
  }
  return null
}

interface OnCameraReleaseForm {
  subjectName: string
  isMinor: boolean
  /** An adult signs with their own typed name. */
  signedName?: string | null
  guardianName?: string | null
  guardianRelationship?: string | null
  /** A minor's parent or guardian signs with their own typed name. */
  guardianSignedName?: string | null
  usesOrganic: boolean
  usesPaid: boolean
  /** The version of the release text the person was SHOWN — refused unless it is the text in force. */
  releaseTextVersion: string
}

/** Record a person's on-camera release, signed on the spot, and name it on the video it covers. */
export async function recordOnCameraReleaseAction(videoId: string, form: OnCameraReleaseForm) {
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.brokerageId || !ctx.userId) return { success: false as const, error: "Not authenticated" }
    if (ctx.isImpersonating) return { success: false as const, error: "A release is signed by the person on camera with you present — it cannot be recorded while viewing as someone else." }
    const svc = createServiceClient()
    const brokerageId = ctx.brokerageId
    const userId = ctx.userId
    const refused = await onCameraVideoReach(svc, { userId, brokerageId, agentId: ctx.agentId ?? null, role: ctx.role }, videoId)
    if (refused) return { success: false as const, error: refused }
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const out = await ledgerSessionAction({ brokerageId, action: "marketing.on_camera_release.record", actor: { type: "user", userId, agentId: ctx.agentId ?? null }, subject: { type: "ai_video_project", id: videoId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED" }, async () => {
      const { recordOnCameraRelease, attachOnCameraReleaseToVideo } = await import("@/lib/video/video-staging")
      const rec = await recordOnCameraRelease(svc, {
        brokerageId, recordedByUserId: userId, videoProjectId: videoId,
        subjectName: String(form?.subjectName ?? ""), isMinor: form?.isMinor === true,
        signedName: form?.signedName ?? null, guardianName: form?.guardianName ?? null,
        guardianRelationship: form?.guardianRelationship ?? null, guardianSignedName: form?.guardianSignedName ?? null,
        usesOrganic: form?.usesOrganic === true, usesPaid: form?.usesPaid === true,
        signatureMethod: "typed_name", releaseTextVersion: String(form?.releaseTextVersion ?? ""),
      })
      if (!rec.ok) return { success: false as const, error: rec.error }
      const named = await attachOnCameraReleaseToVideo(svc, { brokerageId, videoId, releaseId: rec.releaseId, attachedByUserId: userId })
      if (!named.ok) return { success: false as const, error: `The release was recorded, but it could not be named on this video: ${named.error}` }
      revalidatePath("/dashboard/marketing/video-staging")
      return { success: true as const, releaseId: rec.releaseId, peopleOnCamera: named.subjects }
    })
    return "releaseId" in out ? out : { success: false as const, error: out.error ?? "The release could not be recorded" }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "The release could not be recorded" }
  }
}

/** A4 (wave 159 round Z, lane ZRA): who may withdraw a release that names no video — its recorder, or a brokerage-wide admin with write. */
async function unpinnedReleaseReach(svc: ReturnType<typeof createServiceClient>, ctx: { userId: string; brokerageId: string; role: string }, recordedBy: string | null): Promise<string | null> {
  if (recordedBy && recordedBy === ctx.userId) return null
  const refusal = "This release names no video, so only the person who recorded it or a brokerage-wide admin can withdraw it."
  if (!isAdminOrBroker({ user_type: ctx.role })) return refusal
  const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  const listed = await resolveAgentWorkListScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.role })
  if (!listed.ok) return listed.error
  return listed.scope.canWrite && listed.scope.kind === "tenant" ? null : refusal
}

/** The person withdraws their release (the release text promises they may): every later render, post and ad of them is held. */
export async function withdrawOnCameraReleaseAction(releaseId: string, reason?: string | null) {
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.brokerageId || !ctx.userId) return { success: false as const, error: "Not authenticated" }
    if (ctx.isImpersonating) return { success: false as const, error: "A withdrawal is recorded by brokerage staff for the person — not while viewing as someone else." }
    const svc = createServiceClient()
    const brokerageId = ctx.brokerageId
    const userId = ctx.userId
    // WAVE 159 round Z (lane ZRA, A4) — THE SAME REACH AS THE SIBLING DOORS, before the receipt. This door skipped it, so any
    // staff seat of the tenant could withdraw another agent's release (and so hold every render, post and ad of that person).
    // A release signed for a video is withdrawn by whoever reaches that video (onCameraVideoReach: its agent, or a leader who
    // oversees them with write reach). A release that names no video is withdrawn only by the seat that recorded it, or by an
    // admin whose reach is the whole brokerage with write — the narrowest honest owners of a release tied to nothing else.
    const { readOnCameraReleaseOwnership } = await import("@/lib/video/video-staging")
    const owned = await readOnCameraReleaseOwnership(svc, { brokerageId, releaseId: String(releaseId ?? "") })
    if (!owned.ok) return { success: false as const, error: owned.error }
    const reachCtx = { userId, brokerageId, agentId: ctx.agentId ?? null, role: ctx.role }
    const refused = owned.videoProjectId
      ? await onCameraVideoReach(svc, reachCtx, owned.videoProjectId, "withdraw its release")
      : await unpinnedReleaseReach(svc, reachCtx, owned.recordedBy)
    if (refused) return { success: false as const, error: refused }
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const out = await ledgerSessionAction({ brokerageId, action: "marketing.on_camera_release.withdraw", actor: { type: "user", userId, agentId: ctx.agentId ?? null }, subject: { type: "on_camera_release", id: releaseId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED" }, async () => {
      const { revokeOnCameraRelease } = await import("@/lib/video/video-staging")
      const r = await revokeOnCameraRelease(svc, { brokerageId, releaseId, revokedByUserId: userId, reason: reason ?? null })
      if (!r.ok) return { success: false as const, error: r.error }
      revalidatePath("/dashboard/marketing/video-staging")
      return { success: true as const, withdrawn: true as const }
    })
    return "withdrawn" in out ? out : { success: false as const, error: out.error ?? "The withdrawal could not be recorded" }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "The withdrawal could not be recorded" }
  }
}

// ── PAID VIDEO ADS (wave 159, lane ZV) ────────────────────────────────────────────────────────────────────────────────────────
// One Director-made video becomes a paid ad package. The person writes the beat sheet (three hooks, the hold, the proof, the
// ask) for the format the video was made as and picks one of their ad campaigns; lib/ads/ad-creative-engine.ts
// packageVideoAdCreative then judges it compliance-first, checks that every person on camera holds a release covering PAID
// use, plans the master to all four placements and files one DRAFT creative per hook in the existing approval queue — nothing
// runs until a person approves, and nothing here calls an ad account. The master is the video's own staged render settings
// (provider_metadata.composition_id + input_props, written by lib/video/video-director.ts), never a second plan. Same reach as
// the release doors; the tenant and the author are the SESSION's; receipted (risk class LOW_RISK_WRITE — drafts only).

/** The ad campaigns a person may package into: the admin roster sees the tenant's, an agent their own. Unreadable → said. */
async function adCampaignChoices(svc: ReturnType<typeof createServiceClient>, ctx: { userId: string; brokerageId: string; role: string }): Promise<{ adCampaigns: Array<{ id: string; name: string }>; adCampaignsNote: string | null }> {
  let q = svc.from("ad_campaigns").select("id, campaign_name, agent_user_id").eq("brokerage_id", ctx.brokerageId)
  if (!isAdminOrBroker({ user_type: ctx.role })) q = q.eq("agent_user_id", ctx.userId)
  const { data, error } = await q.order("created_at", { ascending: false }).limit(50)
  if (error) return { adCampaigns: [], adCampaignsNote: "Your ad campaigns could not be read right now, so a video cannot be packaged as an ad yet." }
  return { adCampaigns: ((data ?? []) as Array<{ id: string; campaign_name: string | null }>).map((c) => ({ id: c.id, name: c.campaign_name?.trim() || "Untitled campaign" })), adCampaignsNote: null }
}

interface VideoAdPackageForm {
  campaignId: string
  /** One of the seven video-ad formats — the one this video was made as. */
  format: string
  hooks: string[]
  hold: string
  proofText: string
  /** A figure's source and as-of date (the market and neighborhood formats). */
  proofSource?: string | null
  proofAsOf?: string | null
  ask: string
  partnershipMode?: "none" | "partnership" | "whitelisted"
  partnerHandle?: string | null
  /** When the partner's permission to run the ad from their account was recorded (a date). */
  partnerPermissionRecordedAt?: string | null
}

/** Package one Director-made video as a paid ad: one draft creative per hook, every placement planned, nothing launched. */
export async function packageVideoAdAction(videoId: string, form: VideoAdPackageForm) {
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.brokerageId || !ctx.userId) return { success: false as const, error: "Not authenticated" }
    if (ctx.isImpersonating) return { success: false as const, error: "A paid ad is packaged by the agent themselves — not while viewing as someone else." }
    const svc = createServiceClient()
    const brokerageId = ctx.brokerageId
    const userId = ctx.userId
    const refused = await onCameraVideoReach(svc, { userId, brokerageId, agentId: ctx.agentId ?? null, role: ctx.role }, videoId, "package it as an ad")
    if (refused) return { success: false as const, error: refused }
    const { isVideoAdFormat, VIDEO_AD_FORMAT_SPECS } = await import("@/lib/video/script-structure")
    if (!isVideoAdFormat(form?.format)) return { success: false as const, error: "Choose the video-ad format this video was made as." }
    const spec = VIDEO_AD_FORMAT_SPECS[form.format]
    const { data: video, error: vErr } = await svc.from("ai_video_projects").select("id, listing_id, provider_metadata, video_metadata, video_type").eq("id", videoId).eq("brokerage_id", brokerageId).maybeSingle()
    if (vErr) return { success: false as const, error: "The video could not be read right now — try again." }
    if (!video) return { success: false as const, error: "No such video in your brokerage." }
    const pm = ((video as { provider_metadata?: Record<string, unknown> | null }).provider_metadata ?? {}) as { composition_id?: unknown; input_props?: unknown }
    if (typeof pm.composition_id !== "string" || !pm.input_props || typeof pm.input_props !== "object") return { success: false as const, error: "This video was not made from a video-ad layout, so it cannot be packaged as an ad. Make it with the Video Director first." }
    if (pm.composition_id !== spec.compositionId) return { success: false as const, error: `This video was not made as a ${spec.label.toLowerCase()} — choose the format it was made as.` }
    const { data: camp, error: cErr } = await svc.from("ad_campaigns").select("id, agent_user_id").eq("id", String(form?.campaignId ?? "")).eq("brokerage_id", brokerageId).maybeSingle()
    if (cErr) return { success: false as const, error: "The ad campaign could not be read right now — try again." }
    if (!camp) return { success: false as const, error: "Choose one of your brokerage's ad campaigns." }
    if (!isAdminOrBroker({ user_type: ctx.role }) && (camp as { agent_user_id?: string | null }).agent_user_id !== userId) return { success: false as const, error: "That ad campaign is not one of yours." }
    const { data: brk, error: bErr } = await svc.from("brokerages").select("name").eq("id", brokerageId).maybeSingle()
    if (bErr) return { success: false as const, error: "The brokerage name could not be read, and every ad must carry it — try again." }
    const { onCameraSubjectsOf } = await import("@/lib/video/video-staging")
    const subjects = onCameraSubjectsOf(video as { video_type?: string | null; video_metadata?: Record<string, unknown> | null }).subjects
    const props = pm.input_props as Record<string, unknown>
    const licenseLine = ((props.brand ?? {}) as { licenseLine?: string | null }).licenseLine ?? null
    const kind = spec.proofKinds[0]
    const listingId = (video as { listing_id?: string | null }).listing_id ?? null
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const out = await ledgerSessionAction({ brokerageId, action: "marketing.video_ad.package", actor: { type: "user", userId, agentId: ctx.agentId ?? null }, subject: { type: "ai_video_project", id: videoId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
      const { packageVideoAdCreative } = await import("@/lib/ads/ad-creative-engine")
      const r = await packageVideoAdCreative(svc, {
        brokerageId, userId, campaignId: (camp as { id: string }).id, format: spec.format,
        sheet: {
          hooks: Array.isArray(form?.hooks) ? form.hooks.map((h) => String(h ?? "")) : [],
          hold: String(form?.hold ?? ""), ask: String(form?.ask ?? ""),
          proof: {
            kind, text: String(form?.proofText ?? ""), source: form?.proofSource ?? null, asOf: form?.proofAsOf ?? null,
            recordId: kind === "listing_record" || kind === "recorded_result" ? listingId : null,
            releaseId: kind === "own_words" ? subjects[0]?.releaseId ?? null : null,
            speakerName: kind === "own_words" ? subjects[0]?.name ?? null : null,
          },
        },
        master: { inputProps: props, brand: { brokerageName: (brk as { name?: string | null } | null)?.name ?? null, licenseLine, showEhoMark: true } },
        // B5 (wave 159 round Z, lane ZRA): who attached each release and the person it names travel with the package, and the
        // package names its video — a release signed for another video does not cover this ad.
        onCameraSubjects: subjects.map((s) => ({ release_id: s.releaseId ?? "", name: s.name, contact_id: s.contactId ?? null, attached_by: s.attachedBy ?? null })),
        videoId,
        partnership: { mode: form?.partnershipMode ?? "none", partnerHandle: form?.partnerHandle ?? null, permissionRecordedAt: form?.partnerPermissionRecordedAt ?? null },
      })
      if (!r.ok) return { success: false as const, error: r.status === "escalated" ? `A person must review this ad before it can be made: ${r.reasons.join("; ")}` : `${r.status === "held" ? "Held" : "Not packaged"}: ${r.reasons.join("; ")}` }
      revalidatePath("/dashboard/marketing/video-staging")
      return { success: true as const, creatives: r.creativeIds.length, placementsPerCreative: r.placementsPerCreative, notes: r.notes }
    })
    return "creatives" in out ? out : { success: false as const, error: out.error ?? "The ad could not be packaged" }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "The ad could not be packaged" }
  }
}

// ── THE VIDEO STUDIO (wave 159 round QZ, lane QV — gate QZ26) ─────────────────────────────────────────────────────────────────
// One staged video, edited like the Design Studio edits a page: its storyboard, timeline, captions, the four frames with their
// safe zones and thumbnails, who presents it (AI-first: the agent's twin under their recorded grant, else a disclosed AI stock
// presenter; a street interview is optional) and the visual score — lib/video/video-staging.ts openVideoStudio /
// saveVideoStudioCut / requestStudioFormatRenders, the PURE plan lib/video/media-variant-contract.ts planVideoStudio. Same reach
// as the release and ad doors (an agent their own video; a leader a video in its list scope, with write reach). The tenant, the
// editor and the requester are the SESSION's. A cut and a render request leave a receipt (risk class LOW_RISK_WRITE — a cut is
// a draft, a frame is a file the person reviews: nothing posts, no ad runs, no provider is paid here).

/** Open one video in the studio. */
export async function openVideoStudioAction(videoId: string) {
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.brokerageId || !ctx.userId) return { success: false as const, error: "Not authenticated" }
    const svc = createServiceClient()
    const refused = await onCameraVideoReach(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, agentId: ctx.agentId ?? null, role: ctx.role }, String(videoId ?? ""), "open it in the studio")
    if (refused) return { success: false as const, error: refused }
    const { openVideoStudio } = await import("@/lib/video/video-staging")
    const r = await openVideoStudio(svc, { brokerageId: ctx.brokerageId, videoId: String(videoId) })
    if (!r.ok) return { success: false as const, error: r.error }
    return { success: true as const, studio: r }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "The studio could not open this video" }
  }
}

/** Save the person's cut (presenter, hook, caption corrections, thumbnails) on the video, under a revision. */
export async function saveVideoStudioCutAction(videoId: string, expectedRevision: number, cut: unknown) {
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.brokerageId || !ctx.userId) return { success: false as const, error: "Not authenticated" }
    if (ctx.isImpersonating) return { success: false as const, error: "A video's cut is edited by the agent or their leader — not while viewing as someone else." }
    const svc = createServiceClient()
    const brokerageId = ctx.brokerageId
    const userId = ctx.userId
    const refused = await onCameraVideoReach(svc, { userId, brokerageId, agentId: ctx.agentId ?? null, role: ctx.role }, String(videoId ?? ""), "edit it")
    if (refused) return { success: false as const, error: refused }
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const out = await ledgerSessionAction({ brokerageId, action: "marketing.video_studio.save_cut", actor: { type: "user", userId, agentId: ctx.agentId ?? null }, subject: { type: "ai_video_project", id: String(videoId) }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
      const { saveVideoStudioCut } = await import("@/lib/video/video-staging")
      const r = await saveVideoStudioCut(svc, { brokerageId, videoId: String(videoId), userId, expectedRevision: Number(expectedRevision), cut })
      if (!r.ok) return { success: false as const, error: r.error, conflict: r.conflict === true }
      revalidatePath("/dashboard/marketing/video-staging")
      return { success: true as const, revision: r.revision }
    })
    return "revision" in out ? out : { success: false as const, error: out.error ?? "The cut could not be saved", conflict: (out as { conflict?: boolean }).conflict === true }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "The cut could not be saved" }
  }
}

/** Queue the four frames (9:16, 4:5, 1:1, 16:9) of the saved cut for rendering — files to review, never a post. */
export async function requestStudioFormatRendersAction(videoId: string) {
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.brokerageId || !ctx.userId) return { success: false as const, error: "Not authenticated" }
    if (ctx.isImpersonating) return { success: false as const, error: "Frames are rendered by the agent or their leader — not while viewing as someone else." }
    const svc = createServiceClient()
    const brokerageId = ctx.brokerageId
    const userId = ctx.userId
    const refused = await onCameraVideoReach(svc, { userId, brokerageId, agentId: ctx.agentId ?? null, role: ctx.role }, String(videoId ?? ""), "render its frames")
    if (refused) return { success: false as const, error: refused }
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const out = await ledgerSessionAction({ brokerageId, action: "marketing.video_studio.render_frames", actor: { type: "user", userId, agentId: ctx.agentId ?? null }, subject: { type: "ai_video_project", id: String(videoId) }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
      const { requestStudioFormatRenders } = await import("@/lib/video/video-staging")
      const r = await requestStudioFormatRenders(svc, { brokerageId, videoId: String(videoId), userId })
      if (!r.ok) return { success: false as const, error: `${r.error}: ${r.reasons.join("; ")}` }
      revalidatePath("/dashboard/marketing/video-staging")
      return { success: true as const, queued: r.queued.length, already: r.already.length, revision: r.revision }
    })
    return "queued" in out ? out : { success: false as const, error: out.error ?? "The frames could not be queued" }
  } catch (err: any) {
    return { success: false as const, error: err?.message ?? "The frames could not be queued" }
  }
}
