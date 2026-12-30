"use server"

// app/actions/superadmin/platform-content.ts
// ─────────────────────────────────────────────────────────────────────────────
// The platform's OWN social content pipeline (market VIP Agents on the company
// channels). Marketing-staff-gated (capability map), audited; drafts move
// draft → approved → posted (permalink recorded when it actually goes out).

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { headers } from "next/headers"
import { revalidatePath } from "next/cache"
import { canTransitionDraft, isDraftStatus, composeProductVideoSpec, type ProductVideoFormat } from "@/lib/platform/product-content"
import { loadProductBrand } from "@/lib/platform/product-brand"
import { requireMarketing } from "@/lib/auth/platform-guard"

// TOMBSTONE: local requireMarketing merged onto lib/auth/platform-guard.ts
// requireMarketing (imported above) — §1/§6 SAME BODY census round 3,
// 2026-09-09.

async function audit(actorUserId: string, actorEmail: string, action: string, targetId: string, details: Record<string, unknown>) {
  try {
    const svc = createServiceClient(); const hdrs = await headers()
    await svc.from("superadmin_audit_log").insert({
      actor_user_id: actorUserId, actor_email: actorEmail, action, target_type: "platform_social_draft", target_id: targetId,
      details, ip_address: hdrs.get("x-forwarded-for") ?? hdrs.get("x-real-ip"), user_agent: hdrs.get("user-agent"),
    })
  } catch (err) { console.error("[platform-content audit] failed:", err) }
}

/** Generate a week of product-marketing drafts starting at a date (idempotent per channel+date). */
export async function generateProductCalendarAction(startDateIso: string): Promise<{ ok: true; created: number } | { ok: false; error: string }> {
  const auth = await requireMarketing()
  if (!auth.ok) return auth
  const svc = createServiceClient()
  // Brand-driven (the app name lives in platform settings) + topic-infused: odd
  // days pull from the watched-topic pool (competitor buzz / trends), then those
  // topics are marked used so the pool rotates.
  // The calendar body moved onto lib/platform/product-content-autopilot.ts
  // (2026-09-07) so the Monday cron and this button write the SAME drafts.
  const { writeWeeklyProductCalendar } = await import("@/lib/platform/product-content-autopilot")
  const written = await writeWeeklyProductCalendar(svc, { startDateIso, createdBy: auth.userId })
  if (written.error) return { ok: false, error: written.error }
  const created = written.created
  const topics = new Array(written.topicsUsed).fill("")
  await audit(auth.userId, auth.email, "platform_content.calendar_generated", startDateIso, { created, topicsUsed: topics.length })
  revalidatePath("/dashboard/superadmin/growth")
  return { ok: true, created }
}

export async function listProductDraftsAction(): Promise<{ ok: true; drafts: any[] } | { ok: false; error: string }> {
  const auth = await requireMarketing()
  if (!auth.ok) return auth
  const svc = createServiceClient()
  const { data, error } = await svc.from("platform_social_drafts")
    .select("id, channel, angle, content, hashtags, status, scheduled_for, permalink, media_type, format, script, video_url, created_at")
    .neq("status", "discarded").order("scheduled_for", { ascending: true }).limit(100)
  if (error) return { ok: false, error: error.message }
  return { ok: true, drafts: data ?? [] }
}

export async function transitionProductDraftAction(input: { id: string; to: string; permalink?: string }): Promise<{ ok: boolean; error?: string }> {
  const auth = await requireMarketing()
  if (!auth.ok) return auth
  // BOUNDARY NARROWING (2026-08-31): canTransitionDraft is typed to DraftStatus now, so the
  // request's `to` and the DB row's `status` — both untrusted strings — go through isDraftStatus
  // instead of an `as` cast. A junk `to` was already refused inside the enforcer ("unknown
  // status" — message preserved); a junk stored status used to sail THROUGH it (anything
  // non-terminal was transitionable), which fail-open no longer happens.
  if (!isDraftStatus(input.to)) return { ok: false, error: "unknown status" }
  const svc = createServiceClient()
  const { data: draft } = await svc.from("platform_social_drafts").select("id, status, media_type, video_url").eq("id", input.id).maybeSingle()
  if (!draft) return { ok: false, error: "Draft not found" }
  const fromStatus: unknown = (draft as any).status
  if (!isDraftStatus(fromStatus)) return { ok: false, error: `Draft has unrecognized status '${String(fromStatus)}'` }
  const check = canTransitionDraft(fromStatus, input.to, input.permalink)
  if (!check.ok) return { ok: false, error: check.reason }
  // A VIDEO draft can only be posted once the rendered file is attached.
  if (input.to === "posted" && (draft as any).media_type === "video" && !((draft as any).video_url ?? "").trim()) {
    return { ok: false, error: "Attach the rendered video (video_url) before marking a video posted" }
  }
  const patch: Record<string, unknown> = { status: input.to, updated_at: new Date().toISOString() }
  if (input.to === "posted") patch.permalink = (input.permalink ?? "").trim()
  else patch.permalink = null // releases a publish claim (platform-social.ts publishProductDraftAction) when a person re-works the draft
  const { error } = await svc.from("platform_social_drafts").update(patch).eq("id", input.id)
  if (error) return { ok: false, error: error.message }
  await audit(auth.userId, auth.email, `platform_content.${input.to}`, input.id, { permalink: input.permalink ?? null })
  revalidatePath("/dashboard/superadmin/growth")
  return { ok: true }
}

/** Create a product VIDEO draft — the same angle story, video-shaped. The spec
 *  targets the real ProductPromoReel composition; render with the Remotion CLI
 *  and attach the file URL before posting. */
export async function generateProductVideoDraftAction(input: { angle: string; format?: ProductVideoFormat; topicId?: string }): Promise<{ ok: true; id: string; script: string } | { ok: false; error: string }> {
  const auth = await requireMarketing()
  if (!auth.ok) return auth
  const svc = createServiceClient()
  const brand = await loadProductBrand(svc)
  let topicText: string | null = null
  if (input.topicId) {
    const { data: t } = await svc.from("platform_content_topics").select("id, topic").eq("id", input.topicId).maybeSingle()
    topicText = (t as any)?.topic ?? null
    if (topicText) await sentinelWrite(svc, svc.from("platform_content_topics").update({ status: "used", used_at: new Date().toISOString() }).eq("id", input.topicId), { table: "platform_content_topics", flow: "platform_content_topics_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
  }
  // Lane 78B — the reel's image slot (imageUrls) is filled from the demo
  // stills the screenshot seam keeps fresh (same source the autopilot uses).
  const { demoStillImageUrls } = await import("@/lib/assets/screenshot-capture")
  const spec = composeProductVideoSpec(input.angle, input.format ?? "vertical", brand, topicText, await demoStillImageUrls(svc, input.angle))
  const { data, error } = await svc.from("platform_social_drafts").insert({
    channel: spec.channel, angle: spec.angle, content: spec.caption,
    hashtags: null, status: "draft", created_by: auth.userId,
    media_type: "video", format: spec.format, script: spec.script,
  }).select("id").single()
  if (error) return { ok: false, error: error.message }
  // The render is queued here, through the one registry, instead of waiting
  // for a CLI render + pasted URL (2026-09-07): the post-render hook attaches
  // video_url when the file lands. A refusal is reported, not hidden.
  const { queueProductVideoRender } = await import("@/lib/platform/product-content-autopilot")
  const queued = await queueProductVideoRender(svc, { draftId: (data as any).id, requestedVia: "manual" })
  if (!queued.queued && !queued.alreadyQueued) console.error("[platform-content] product video render not queued:", queued.reason)
  await audit(auth.userId, auth.email, "platform_content.video_draft", (data as any).id, { angle: spec.angle, format: spec.format, compositionId: spec.compositionId, renderQueued: queued.queued, renderReason: queued.reason ?? null })
  revalidatePath("/dashboard/superadmin/growth")
  return { ok: true, id: (data as any).id, script: spec.script }
}

/** Attach the rendered video file URL to a video draft (from the Remotion render). */
export async function attachProductVideoAction(input: { id: string; videoUrl: string }): Promise<{ ok: boolean; error?: string }> {
  const auth = await requireMarketing()
  if (!auth.ok) return auth
  const url = (input.videoUrl ?? "").trim()
  if (!url) return { ok: false, error: "videoUrl required" }
  const svc = createServiceClient()
  const { error } = await svc.from("platform_social_drafts").update({ video_url: url, updated_at: new Date().toISOString() })
    .eq("id", input.id).eq("media_type", "video")
  if (error) return { ok: false, error: error.message }
  await audit(auth.userId, auth.email, "platform_content.video_attached", input.id, { videoUrl: url })
  revalidatePath("/dashboard/superadmin/growth")
  return { ok: true }
}
