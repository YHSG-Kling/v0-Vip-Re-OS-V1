/**
 * lib/did/avatar-consent-gate.ts
 *
 * THE MISSING HALF OF THE CONSENT GATE (§1.2 — wave 72D avatar/Remotion audit).
 *
 * ── THE GAP ──────────────────────────────────────────────────────────────────
 * `app/api/did/create-avatar/route.ts` refuses (428, `needs_consent: true`) to
 * mint a persistent D-ID avatar from a VIDEO source until the agent has a
 * verified `agent_did_consents` row (lib/did/consent.ts — the passcode-on-
 * camera flow D-ID itself requires for a video-sourced avatar). That row lands
 * on `agent_avatar_assets`, and `lib/video/presenter-media.ts` reads it FIRST.
 *
 * But `agent_avatar_assets` is not the only place an agent's video avatar
 * source can come from. `POST /api/agent/update-video-profile` lets an
 * authenticated agent write `agent_voice_profiles.did_video_url` directly —
 * "public URL of short agent video for D-ID /clips" — with NO consent check
 * at all (that route only validates the field shape). Every one of the
 * following reads that column as a fallback avatar source and hands it
 * straight to D-ID as the face driving a talking-head render:
 *   · lib/video/presenter-media.ts (resolveAgentPresenterMedia — the Director
 *     render worker's presenter resolver, `p?.did_video_url` fallback)
 *   · lib/providers/dispatch.ts (dispatchVideoViaDID — the ISA outreach-email
 *     avatar path, `didProfile.did_video_url ?? didProfile.did_photo_url`)
 *   · lib/kernel/anniversary-equity.ts, lib/repurpose/actions.ts,
 *     lib/video/listing-promo-reactor.ts, lib/video/intro-video-reactor.ts,
 *     lib/video/chapter-video-generator.ts, lib/video/video-identity.ts,
 *     app/actions/creative-playbooks.ts (same column, same fallback pattern).
 *
 * So an agent could set `did_video_url` through the ungated route and every
 * one of those emitters would submit a VIDEO-sourced talking avatar with no
 * passcode verification ever performed — exactly the gap
 * `app/api/did/create-avatar` exists to close, reachable through a side door.
 * The owner's ruling stands across every wave that has touched this file:
 * "the D-ID 428 consent gate is never weakened." A gate reachable through one
 * door and not the other is a weakened gate.
 *
 * ── THE FIX, AND WHY IT DOES NOT TOUCH THE FORBIDDEN FILES ──────────────────
 * This module is NEW and imports only READ functions already exported by
 * lib/did/consent.ts (`findVerifiedConsent`) — it does not modify
 * app/api/did/create-avatar/route.ts or lib/did/consent.ts's write path
 * (mintConsent / uploadConsentVideo), per the standing instruction. The two
 * CALL SITES that actually submit a video-sourced avatar to D-ID
 * (lib/did/index.ts's generateVideo — the Director/autonomous pipeline — and
 * lib/providers/dispatch.ts's dispatchVideoViaDID — the ISA outreach path)
 * call `requireConsentForVideoAvatarSource` before they submit, and refuse
 * (same 428/"needs_consent" shape create-avatar already uses) when no
 * verified consent exists for the agent. A PHOTO source is unaffected HERE —
 * this gate only fires for a VIDEO-shaped source URL (a photo TWIN records
 * consent at its create door since wave 159 round QZ, lane VT —
 * consentRequiredFor is true for both kinds), detected with the ONE
 * extension predicate the repo already trusts for this question
 * (lib/video/broll-url.ts::isVideoUrl — "the most a syntactic check can
 * offer", stated there and true here too).
 *
 * FAIL CLOSED (CLAUDE.md §4): an agent id we cannot resolve is treated as "no
 * consent on file," not "skip the check."
 */
import "server-only"
import { findVerifiedConsent } from "./consent"
import { isVideoUrl } from "@/lib/video/broll-url"
import { consentRequiredFor } from "./contract"

type AnyClient = { from: (t: string) => any }

export interface VideoAvatarConsentRefusal {
  kind: "ConsentRequired"
  status: 428
  needsConsent: true
  message: string
}

export type VideoAvatarConsentCheck =
  | { ok: true }
  | { ok: false; refusal: VideoAvatarConsentRefusal }

const NO_CONSENT_MESSAGE =
  "This agent's face needs a verified on-camera consent statement (the " +
  "three-word passcode read aloud) before a photo or a video of them can drive " +
  "a talking avatar. Record consent in Twin Studio."

const NO_IDENTITY_MESSAGE =
  "Avatar render refused — the agent's identity or face records could not be " +
  "read to check consent against. Fail-closed: an unverifiable consent state " +
  "is treated as unconsented, never as consented."

/** Is this PHOTO one of the agent's own STORED faces — the twin source (agent_avatar_assets.source_url) or the profile
 *  photo (agent_voice_profiles.did_photo_url)? Compared without the query string (a signed url and its object are one face).
 *  `null` = the read failed (the caller then cannot tell whose face it is, and refuses). */
async function isAgentsStoredFace(svc: AnyClient, agentId: string, url: string): Promise<boolean | null> {
  const bare = (u: string | null | undefined) => (u ?? "").split("?")[0]
  try {
    const [assets, profiles] = await Promise.all([
      svc.from("agent_avatar_assets").select("source_url").eq("agent_id", agentId),
      svc.from("agent_voice_profiles").select("did_photo_url").eq("agent_id", agentId),
    ])
    if (assets?.error || profiles?.error) return null
    const mine = [...(assets?.data ?? []).map((r: any) => r.source_url), ...(profiles?.data ?? []).map((r: any) => r.did_photo_url)]
    return mine.some((u) => !!u && bare(u) === bare(url))
  } catch { return null }
}

/**
 * Gate a talking-avatar submission whose source is a raw PHOTO or VIDEO url (the name predates photo coverage; kept so its
 * callers do not move). Returns `{ok:true}` immediately with no source url, or for a resolved D-ID `actorId`/V4 `avatar_id`
 * path (those went through app/api/did/create-avatar's own gate, which refuses either kind without consent, when the
 * avatar was minted) — an AI stock presenter is such a path and is never the agent.
 *
 * WHICH sources need the agent's on-camera consent (lib/did/contract.ts consentRequiredFor — wave 159 round QZ, owner: "a
 * twin needs consent first"):
 *   · a VIDEO — always (it drives a real person's motion); with no agent identity it is refused (fail closed).
 *   · a PHOTO that is the agent's OWN face — the caller says so (`agentsOwnFace`: it read the agent's face records itself,
 *     lib/providers/dispatch.ts, lib/video/render-from-approval.ts), or it is one of the agent's stored faces
 *     (isAgentsStoredFace — so every path that pulls agent_voice_profiles.did_photo_url through lib/video/presenter-media.ts
 *     or lib/video/video-identity.ts into lib/did generateVideo is asked at that one door). Before, a photo passed unchecked.
 *   · a PHOTO that is NOT the agent's — a generated or stock headshot (lib/kernel/assistant-starter.ts renders the AI
 *     assistant's generated face with no agent) — is nobody's likeness to consent for, and is not asked.
 *   · a photo with a speaking agent named whose identity cannot be resolved, or whose faces cannot be read: refused —
 *     "nobody could check" is never "not their face".
 * Live held 0 avatar assets, 0 voice profiles and 0 consents when the photo arm landed, so no agent's existing videos pause.
 */
export async function requireConsentForVideoAvatarSource(
  svc: AnyClient,
  agentId: string | null,
  sourceUrl: string | null | undefined,
  opts: { agentsOwnFace?: boolean; speakerNamed?: boolean } = {},
): Promise<VideoAvatarConsentCheck> {
  if (!sourceUrl) return { ok: true }
  const kind = isVideoUrl(sourceUrl) ? "video" : "photo"
  if (!consentRequiredFor(kind)) return { ok: true }
  const refuse = (message: string): VideoAvatarConsentCheck => ({
    ok: false,
    refusal: { kind: "ConsentRequired", status: 428, needsConsent: true, message },
  })

  if (kind === "photo" && !opts.agentsOwnFace) {
    if (!agentId) return opts.speakerNamed ? refuse(NO_IDENTITY_MESSAGE) : { ok: true }
    const own = await isAgentsStoredFace(svc, agentId, sourceUrl)
    if (own === null) return refuse(NO_IDENTITY_MESSAGE)
    if (!own) return { ok: true }
  }

  if (!agentId) return refuse(NO_IDENTITY_MESSAGE)
  // A consent its owner WITHDREW (revoked_at, lane MD2c) is no consent: findVerifiedConsent is the "verified" projection of the
  // one read (lib/did/consent.ts readOnCameraConsent) — a refused read is no consent too (fail closed).
  const consent = await findVerifiedConsent(svc, agentId)
  if (!consent) return refuse(NO_CONSENT_MESSAGE)
  return { ok: true }
}
