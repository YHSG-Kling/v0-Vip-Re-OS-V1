// lib/video/presenter-media.ts
// ─────────────────────────────────────────────────────────────────────────────
// Resolve the PRESENTER MEDIA for an agent's avatar reel — the D-ID avatar source (created by the
// agent in Settings → Voice & Avatar, stored in Supabase storage) + their ElevenLabs voice clone.
// The autonomous render worker calls this before submitting a Director-commissioned avatar reel to
// D-ID; if the agent hasn't finished setup we return canRender=false so the worker notifies them to
// finish (graceful degrade) instead of failing silently. No avatar = the reel can't be a talking head.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"

type Svc = ReturnType<typeof createServiceClient>

export interface PresenterMedia {
  /** D-ID actor id (preferred — pre-processed, faster/consistent) OR null. */
  actorId: string | null
  /** Avatar source URL (Supabase storage photo/video) used when no actorId. */
  avatarImageUrl: string | null
  /** ElevenLabs voice clone id (null → D-ID falls back to its default TTS voice). */
  voiceId: string | null
  /** D-ID facial expression default for this agent. */
  expression: "happy" | "neutral" | "surprise" | "serious" | undefined
  /** Whether we have ENOUGH to render a talking head (an actorId OR an avatar source). */
  canRender: boolean
  /** Set when a read this answer depends on was REFUSED (wave 159 Dec 23, lane MD2c — P2-b): the agent lookup, the avatar
   *  asset or the voice profile. No face is then answered (lane MD2d, P2-5 — never the profile photo in the asset's place), so
   *  "no avatar" may only mean "could not ask": a caller that decides on a missing avatar reads this first and holds. */
  unreadable?: string
}

const NONE: PresenterMedia = { actorId: null, avatarImageUrl: null, voiceId: null, expression: undefined, canRender: false }

/**
 * Resolve an agent's avatar + voice. agentUserId is users.id; the avatar/voice tables key on the
 * agents RECORD id, so we resolve through the canonical helper first — unless the caller already read that agents row itself
 * (`agentRecordId`, e.g. the render door, which reads it tenant-pinned and error-checked). Best-effort; never throws; a refused
 * read is said in `unreadable` (lane MD2c, P2-b).
 */
export async function resolveAgentPresenterMedia(
  args: { agentUserId: string; brokerageId: string; agentRecordId?: string | null },
  client?: Svc,
): Promise<PresenterMedia> {
  const svc = client ?? createServiceClient()
  if (!args.agentUserId || !args.brokerageId) return NONE
  try {
    const report: { error?: string } = {}
    let agentRecordId: string | null = args.agentRecordId ?? null
    if (!agentRecordId) {
      const { resolveUserIdToAgentRecord } = await import("@/lib/kernel/agent-identity-resolver")
      agentRecordId = await resolveUserIdToAgentRecord(args.agentUserId, args.brokerageId, report)
    }
    if (report.error) return { ...NONE, unreadable: `the agent's record could not be read: ${report.error}` }
    if (!agentRecordId) return NONE

    // Prefer a READY, default avatar asset (the agent's processed D-ID avatar in storage).
    const { data: asset, error: assetErr } = await svc.from("agent_avatar_assets")
      .select("did_avatar_id, source_url, voice_id, status, is_default")
      .eq("agent_id", agentRecordId).eq("brokerage_id", args.brokerageId).eq("status", "ready")
      .order("is_default", { ascending: false }).limit(1).maybeSingle()

    // The voice profile carries the ElevenLabs clone + expression + a fallback avatar.
    const { data: profile, error: profileErr } = await svc.from("agent_voice_profiles")
      .select("elevenlabs_voice_id, did_avatar_id, did_photo_url, did_video_url, default_expression")
      .eq("agent_id", agentRecordId).order("is_default", { ascending: false }).limit(1).maybeSingle()

    const a = asset as { did_avatar_id: string | null; source_url: string | null; voice_id: string | null } | null
    const p = profile as { elevenlabs_voice_id: string | null; did_avatar_id: string | null; did_photo_url: string | null; did_video_url: string | null; default_expression: string | null } | null

    const actorId = a?.did_avatar_id ?? p?.did_avatar_id ?? null
    const avatarImageUrl = a?.source_url ?? p?.did_video_url ?? p?.did_photo_url ?? null
    const voiceId = p?.elevenlabs_voice_id ?? a?.voice_id ?? null
    const exprRaw = (p?.default_expression ?? "").toLowerCase()
    const expression = (["happy", "neutral", "surprise", "serious"].includes(exprRaw) ? exprRaw : undefined) as PresenterMedia["expression"]

    const unreadable = [assetErr && `the avatar asset could not be read: ${assetErr.message}`, profileErr && `the voice profile could not be read: ${profileErr.message}`].filter(Boolean).join("; ")
    // NO FALL-THROUGH ON A REFUSED READ (lane MD2d, P2-5): with the asset read refused, the "best-effort" answer was the PROFILE
    // photo — another face than the default twin a caller that ignores `unreadable` would then render. A refused read answers no
    // face at all (canRender false, `unreadable` said); a caller that decides on a missing face reads `unreadable` first and holds.
    if (unreadable) return { ...NONE, voiceId, expression, unreadable }
    return {
      actorId,
      avatarImageUrl,
      voiceId,
      expression,
      canRender: !!(actorId || avatarImageUrl),
      ...(unreadable ? { unreadable } : {}),
    }
  } catch (e) {
    return { ...NONE, unreadable: `the presenter could not be read: ${(e as Error)?.message ?? String(e)}` }
  }
}
