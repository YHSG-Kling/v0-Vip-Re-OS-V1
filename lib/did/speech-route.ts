// lib/did/speech-route.ts — WHO SPEAKS, WHICH ACCOUNT PAYS FOR IT, AND HOW MANY TIMES (wave 157, lane 157G).
//
// Owner, 2026-11-30: "D-ID I believe uses ElevenLabs within the provider so no need to bill ElevenLabs separately." The
// precise ruling: D-ID offers INTEGRATED ElevenLabs voices on some plans; an ElevenLabs key we hand D-ID is a different
// configuration; a standalone ElevenLabs render followed by a D-ID call is two calls. ONE charge per separately billed
// provider call — never the same speech generation twice, never a hypothetical one.
//
// THE FOUR REAL PATHS (traced from code, 2026-11-30 — every one already existed; this module is where they are CHOSEN):
//
//   did_integrated           D-ID speaks a voice from ITS OWN catalogue: `script.type="text"` with `provider.type=
//                            "elevenlabs"` (a premade voice) or no provider at all (D-ID's default voice), and NO
//                            x-api-key-external header. Calls: 1 (D-ID). Billed: D-ID, in D-ID credits — whether a premium
//                            ElevenLabs voice is included or surcharged is a PLAN TERM nobody here has verified, so the row
//                            says `plan_terms: "unverified"`. Booked: ONE D-ID operation, ZERO ElevenLabs.
//   did_external_key         D-ID speaks an IVC clone that lives in OUR ElevenLabs account: the same text script plus
//                            `x-api-key-external: {"elevenlabs": <our key>}` (lib/did/contract.ts externalKeyHeader). D-ID
//                            calls ElevenLabs WITH OUR KEY ("consuming your ElevenLabs quota" — D-ID reference). Calls we
//                            make: 1 (D-ID). Accounts billed: 2 — D-ID for the render, OUR ElevenLabs account for the
//                            characters. Booked: one D-ID operation + one ElevenLabs operation (`via:
//                            did_x_api_key_external`), each its own row.
//   standalone_tts_then_did  We call ElevenLabs TTS ourselves (lib/voice/elevenlabs-tts.ts, the paid voice door), host the
//                            mp3, then hand D-ID `script.type="audio"`. Calls: 2. Booked: the TTS door books ElevenLabs, the
//                            D-ID door books D-ID — two observed calls, two rows.
//   cached_audio_then_did    The narration was already bought under the same key (the voice door's replay copy): D-ID
//                            gets the SAME audio. Calls: 1 (D-ID). Booked: ONE D-ID operation, ZERO new ElevenLabs.
//
// CHEAPEST VERIFIED: the routes are ranked by the number of separately billed operations (1 < 2) — the only cost fact the
// code can verify. Per-unit prices are PLATFORM_VENDOR_RATES estimates (lib/vendor-governance/meter-vendor.ts) and are not
// invoices; a route is never picked on a price nobody confirmed.
//
// VOICE OWNERSHIP decides what is ELIGIBLE before cost decides what is CHEAPEST:
//   · a stock voice (an ElevenLabs premade, or an id recorded nowhere here) rides D-ID's own catalogue — it never needs,
//     and is never sent, our ElevenLabs key. An unrecorded id therefore cannot borrow our account: if it is a clone we lost
//     track of, D-ID cannot find it in ITS account and refuses — never a stranger's voice;
//   · a clone must belong to THIS tenant (and, when the speaker is named, to THAT agent), carry its licence (a ready
//     voice profile / twin asset, or the tenant's own ISA voice), a RECORDED, un-withdrawn consent (m1125,
//     lib/did/voice-consent.ts — round 2), and needs our ElevenLabs key — a missing key is a
//     refusal, never a silent fall-back to D-ID's stock voice;
//   · no voice named, for a speaker who HAS a clone → the speaker's clone. A generic voice is never substituted for an
//     agent's clone by omission.
//
// The pure half (chooseSpeechRoute, decideLikeness) does no I/O; resolveVoiceOwnership / resolveLikenessOwnership read the
// tenant's own rows and FAIL CLOSED on a refused read.

import type { SupabaseClient } from "@supabase/supabase-js"
import { ASSISTANT_VOICE_OPTIONS, ASSISTANT_EXPRESSIVE_AVATARS } from "@/lib/video/assistant-options"

/** Cheapest first by separately billed operations (`billedOperations.length`): integrated = cached = 1 < external-key =
 *  standalone = 2 — the ONLY verified cost fact; prices are estimates. */
export type SpeechRoute = "did_integrated" | "did_external_key" | "standalone_tts_then_did" | "cached_audio_then_did"

export type VoiceOwnership =
  | { kind: "none" }
  | { kind: "stock"; voiceId: string; catalog: "elevenlabs_premade" | "unrecorded" }
  | {
      kind: "clone"
      voiceId: string
      /** Every tenant a row names as this voice's owner (more than one is itself a refusal). */
      ownerTenantIds: string[]
      /** users.id of the agent(s) who own it; empty when the voice is the TENANT's (ISA / AI identity). */
      ownerUserIds: string[]
      licensed: boolean
      licenceEvidence: string | null
      resolvedFrom: "named" | "speaker_profile"
      /** The RECORDED consent (m1125 agent_voice_consents, lib/did/voice-consent.ts) — the only thing that lets a clone speak. */
      consent: "live" | "revoked" | "missing" | "unreadable"
    }
  | { kind: "unreadable"; detail: string }

export interface BilledOperation {
  vendor: "did" | "elevenlabs"
  operation: "video_render" | "tts_characters"
  /** Which account the invoice lands on. Every key here is the PLATFORM's (owner-held contracts). */
  billedAccount: "platform_did" | "platform_elevenlabs"
  via: "direct" | "did_x_api_key_external"
  /** Who makes the HTTP call. */
  caller: "us" | "did"
}

export type SpeechRefusalCode =
  | "video_provider_not_configured"
  | "voice_not_yours"
  | "voice_licence_missing"
  | "voice_clone_needs_elevenlabs_key"
  | "voice_ownership_unreadable"
  | "voice_consent_missing"
  | "voice_consent_revoked"
  | "voice_consent_unverifiable"

export type SpeechRouteDecision =
  | {
      ok: true
      route: SpeechRoute
      /** The voice D-ID / ElevenLabs is asked for (null = D-ID's default voice). */
      voiceId: string | null
      /** x-api-key-external is sent ONLY on the external-key route. */
      sendExternalKey: boolean
      /** We call ElevenLabs ourselves (the standalone leg) — false on every other route. */
      callsElevenLabsDirectly: boolean
      billedOperations: BilledOperation[]
      planTerms: "unverified"
      reason: string
    }
  | { ok: false; code: SpeechRefusalCode; tenantMessage: string }

export interface SpeechRouteInput {
  voice: VoiceOwnership
  /** The tenant the render is metered to (the session's / the row's — never a body). */
  tenantId: string | null
  /** users.id of the agent the video speaks AS, when known. */
  speakerUserId?: string | null
  elevenLabsKeyConfigured: boolean
  didConfigured: boolean
  /** Narration already bought for this exact (script, voice) — reused, never bought again. */
  cachedAudio?: boolean
  /** The requested effect needs an audio FILE we host (reused across retries / variants, an /clips audio script). */
  needsAudioFile?: boolean
}

const DID: BilledOperation = { vendor: "did", operation: "video_render", billedAccount: "platform_did", via: "direct", caller: "us" }
const EL_DIRECT: BilledOperation = { vendor: "elevenlabs", operation: "tts_characters", billedAccount: "platform_elevenlabs", via: "direct", caller: "us" }
const EL_VIA_DID: BilledOperation = { vendor: "elevenlabs", operation: "tts_characters", billedAccount: "platform_elevenlabs", via: "did_x_api_key_external", caller: "did" }

const refuse = (code: SpeechRefusalCode, tenantMessage: string): SpeechRouteDecision => ({ ok: false, code, tenantMessage })

/**
 * PURE. Pick the speech route for one render. Eligibility first (ownership, licence, keys), then the fewest separately
 * billed operations. Never substitutes a voice: the voice that comes back is the voice that went in (or the speaker's
 * own clone, resolved upstream), or the decision is a refusal the tenant can act on.
 */
export function chooseSpeechRoute(input: SpeechRouteInput): SpeechRouteDecision {
  if (!input.didConfigured) {
    return refuse("video_provider_not_configured", "Avatar video isn't available yet — the video provider is not connected for this platform. Nothing was rendered or charged.")
  }
  const v = input.voice
  if (v.kind === "unreadable") {
    return refuse("voice_ownership_unreadable", "We couldn't confirm who owns that voice, so nothing was rendered or charged. Please try again in a moment.")
  }
  if (v.kind === "none" || v.kind === "stock") {
    return {
      ok: true, route: "did_integrated", voiceId: v.kind === "stock" ? v.voiceId : null,
      sendExternalKey: false, callsElevenLabsDirectly: false, billedOperations: [DID], planTerms: "unverified",
      reason: v.kind === "stock"
        ? `a ${v.catalog === "elevenlabs_premade" ? "premade" : "catalogue"} voice — D-ID speaks it from its own integrated catalogue, no ElevenLabs key sent or needed`
        : "no voice named and the speaker has no clone — D-ID's default voice",
    }
  }
  // A clone: ownership, then licence, then the key.
  const tenants = [...new Set(v.ownerTenantIds)]
  if (!input.tenantId || tenants.length !== 1 || tenants[0] !== input.tenantId) {
    return refuse("voice_not_yours", "That voice belongs to someone outside your account, so it can't be used. Choose your own cloned voice or a stock voice in Settings → Voice & Avatar.")
  }
  if (input.speakerUserId && v.ownerUserIds.length > 0 && !v.ownerUserIds.includes(input.speakerUserId)) {
    return refuse("voice_not_yours", "That cloned voice belongs to another agent. A video can only speak in its own agent's voice — choose that agent's voice or a stock voice.")
  }
  if (!v.licensed) {
    return refuse("voice_licence_missing", "This cloned voice is no longer active (it was removed or never finished). Re-record it in Settings → Voice & Avatar, or choose a stock voice. Nothing was rendered or charged.")
  }
  // CONSENT IS A RECORDED FACT (wave 157 round 2, m1125). Checked before EVERY route a clone can take — the cached-audio
  // route included, so a withdrawal is honoured by the very next render even when the narration was already bought. A
  // clone enrolled before consent was recorded is NOT grandfathered: it gets the one-step confirm, not a silent pass.
  if (v.consent === "unreadable") {
    return refuse("voice_consent_unverifiable", "We couldn't confirm the voice owner's consent right now, so nothing was rendered or charged. Please try again shortly.")
  }
  if (v.consent === "revoked") {
    return refuse("voice_consent_revoked", "The owner of this cloned voice has withdrawn their consent, so it can't be used. Choose a stock voice, or the owner can confirm consent again in Settings → Twin Studio. Nothing was rendered or charged.")
  }
  if (v.consent !== "live") {
    return refuse("voice_consent_missing", "Please confirm your voice consent before this cloned voice is used — one click (\"Confirm voice consent\") on your twin's card in Settings → Twin Studio. Nothing was rendered or charged.")
  }
  if (input.cachedAudio) {
    return {
      ok: true, route: "cached_audio_then_did", voiceId: v.voiceId, sendExternalKey: false, callsElevenLabsDirectly: false,
      billedOperations: [DID], planTerms: "unverified", reason: "the narration in this voice was already bought — D-ID gets the same audio",
    }
  }
  if (!input.elevenLabsKeyConfigured) {
    return refuse("voice_clone_needs_elevenlabs_key", "Your cloned voice needs the platform's ElevenLabs connection, which isn't configured right now — so the video was not rendered in a different voice, and nothing was charged.")
  }
  if (input.needsAudioFile) {
    return {
      ok: true, route: "standalone_tts_then_did", voiceId: v.voiceId, sendExternalKey: false, callsElevenLabsDirectly: true,
      billedOperations: [EL_DIRECT, DID], planTerms: "unverified",
      reason: "the effect needs a hosted narration file (reused across retries) — ElevenLabs once, then D-ID with the audio",
    }
  }
  return {
    ok: true, route: "did_external_key", voiceId: v.voiceId, sendExternalKey: true, callsElevenLabsDirectly: false,
    billedOperations: [DID, EL_VIA_DID], planTerms: "unverified",
    reason: "an IVC clone in our ElevenLabs account — D-ID speaks it with our key (x-api-key-external); two accounts bill",
  }
}

/**
 * PURE. Does a LIVE D-ID Agent configured with this voice speak through OUR ElevenLabs key? lib/did/agents.ts sends
 * x-api-key-external at agent create / update exactly when this is true (an ElevenLabs voice that is not a premade one —
 * i.e. an IVC clone in our account), and app/api/did/custom-llm books the spoken reply's characters exactly when this is
 * true. One predicate for "the key was handed over" and "the characters are booked", so the two can never disagree.
 */
export function liveAgentSpeaksThroughOurKey(voiceId: string | null | undefined): boolean {
  return !!voiceId && voiceId.trim().length > 0 && !isPremadeVoice(voiceId)
}

/** PURE. ElevenLabs premade voices this platform already lists (lib/video/assistant-options.ts). */
function isPremadeVoice(voiceId: string | null | undefined): boolean {
  return !!voiceId && ASSISTANT_VOICE_OPTIONS.some((o) => o.voiceId === voiceId)
}

// ─── Ownership reads (fail closed) ───────────────────────────────────────────────────────────────────────────────────

type Read = { data: any[] | null; error: { message: string } | null }

/**
 * Who owns this voice. Reads the six places a voice id is recorded — agent_voice_profiles (the twin pipeline's source of
 * truth), agent_avatar_assets.voice_id, agents.voice_id / prospect_voice_id (promoted copies), brokerages.default_isa_voice_id,
 * ai_identity_profiles and ai_isa_settings (the tenant's own ISA voices). A refused read is `unreadable` (refusal).
 *
 * No voice named + a known speaker → the speaker's own READY clone, if there is one (never a stock voice by omission).
 */
export async function resolveVoiceOwnership(
  svc: SupabaseClient<any, any, any>,
  a: { voiceId: string | null | undefined; speakerUserId?: string | null; tenantId?: string | null },
): Promise<VoiceOwnership> {
  const voiceId = (a.voiceId ?? "").trim()
  if (!voiceId) {
    if (!a.speakerUserId) return { kind: "none" }
    const ag = (await svc.from("agents").select("id, brokerage_id").eq("user_id", a.speakerUserId)) as Read
    if (ag.error) return { kind: "unreadable", detail: ag.error.message }
    const agentIds = (ag.data ?? []).map((r) => r.id)
    if (agentIds.length === 0) return { kind: "none" }
    const prof = (await svc.from("agent_voice_profiles").select("agent_id, brokerage_id, elevenlabs_voice_id, training_status, is_default").in("agent_id", agentIds)) as Read
    if (prof.error) return { kind: "unreadable", detail: prof.error.message }
    const ready = (prof.data ?? []).filter((p) => p.training_status === "ready" && typeof p.elevenlabs_voice_id === "string" && p.elevenlabs_voice_id.trim())
    const pick = ready.find((p) => p.is_default === true) ?? ready[0]
    if (!pick) return { kind: "none" }
    const owned = await resolveVoiceOwnership(svc, { voiceId: pick.elevenlabs_voice_id, speakerUserId: a.speakerUserId, tenantId: a.tenantId })
    return owned.kind === "clone" ? { ...owned, resolvedFrom: "speaker_profile" } : owned
  }
  if (isPremadeVoice(voiceId)) return { kind: "stock", voiceId, catalog: "elevenlabs_premade" }

  const reads = await Promise.all([
    svc.from("agent_voice_profiles").select("agent_id, brokerage_id, training_status").eq("elevenlabs_voice_id", voiceId),
    svc.from("agent_avatar_assets").select("agent_id, brokerage_id, status").eq("voice_id", voiceId),
    svc.from("agents").select("id, user_id, brokerage_id").eq("voice_id", voiceId),
    svc.from("agents").select("id, user_id, brokerage_id").eq("prospect_voice_id", voiceId),
    svc.from("brokerages").select("id").eq("default_isa_voice_id", voiceId),
    svc.from("ai_identity_profiles").select("brokerage_id").eq("elevenlabs_voice_id", voiceId),
    svc.from("ai_isa_settings").select("brokerage_id, agent_id").eq("elevenlabs_voice_id", voiceId),
  ]) as Read[]
  const bad = reads.find((r) => r.error)
  if (bad) return { kind: "unreadable", detail: bad.error!.message }
  const [profiles, assets, agentCopies, prospectCopies, isaBrokerages, identities, isaSettings] = reads.map((r) => r.data ?? [])
  const total = profiles.length + assets.length + agentCopies.length + prospectCopies.length + isaBrokerages.length + identities.length + isaSettings.length
  if (total === 0) return { kind: "stock", voiceId, catalog: "unrecorded" }

  // Agent-owned rows name agents.id — cross to users.id through agents.user_id (CLAUDE.md §3: the two are disjoint).
  const agentIds = [...new Set([...profiles, ...assets, ...isaSettings].map((r) => r.agent_id).filter(Boolean))]
  let agentRows: any[] = [...agentCopies, ...prospectCopies]
  if (agentIds.length) {
    const ag = (await svc.from("agents").select("id, user_id, brokerage_id").in("id", agentIds)) as Read
    if (ag.error) return { kind: "unreadable", detail: ag.error.message }
    agentRows = [...agentRows, ...(ag.data ?? [])]
  }
  const ownerTenantIds = [
    ...profiles.map((r) => r.brokerage_id), ...assets.map((r) => r.brokerage_id), ...agentRows.map((r) => r.brokerage_id),
    ...isaBrokerages.map((r) => r.id), ...identities.map((r) => r.brokerage_id), ...isaSettings.map((r) => r.brokerage_id),
  ].filter((x): x is string => typeof x === "string" && x.length > 0)
  const ownerUserIds = [...new Set(agentRows.map((r) => r.user_id).filter((x): x is string => typeof x === "string"))]
  // THE LICENCE: the agent enrolled the clone themselves and it finished (a READY profile or twin asset), or it is the
  // tenant's own ISA voice. A bare promoted copy (agents.voice_id) whose profile was cleared is a REVOKED voice.
  const evidence =
    profiles.some((p) => p.training_status === "ready") ? "agent_voice_profiles.training_status=ready"
    : assets.some((x) => x.status === "ready") ? "agent_avatar_assets.status=ready"
    : isaBrokerages.length ? "brokerages.default_isa_voice_id"
    : identities.length ? "ai_identity_profiles.elevenlabs_voice_id"
    : isaSettings.length ? "ai_isa_settings.elevenlabs_voice_id"
    : null
  const { readVoiceConsent } = await import("./voice-consent")
  const consent = await readVoiceConsent(svc, voiceId)
  return { kind: "clone", voiceId, ownerTenantIds, ownerUserIds, licensed: evidence !== null, licenceEvidence: evidence, resolvedFrom: "named", consent: consent.state }
}

// ─── Likeness (the face) never crosses tenants ───────────────────────────────────────────────────────────────────────

export type LikenessDecision = { ok: true; evidence: string } | { ok: false; tenantMessage: string }

/** PURE. A D-ID public gallery presenter ("public_…" / the platform's listed stock avatars) belongs to nobody here. */
function isPublicPresenter(actorId: string): boolean {
  return /^public_/.test(actorId) || ASSISTANT_EXPRESSIVE_AVATARS.some((a) => a.avatarId === actorId)
}

/**
 * Whose face is this D-ID avatar id? Every tenant's avatars live in the ONE platform D-ID account, so an id a caller hands
 * in could be another tenant's agent. A recorded avatar must be THIS tenant's, READY (a revoked / failed twin is not a
 * licence), and — when the speaker is named — that speaker's own (or the tenant's AI identity). An id recorded nowhere
 * (a D-ID gallery presenter) is allowed and said so. A refused read refuses.
 */
export async function resolveLikenessOwnership(
  svc: SupabaseClient<any, any, any>,
  a: { actorId: string; tenantId: string | null; speakerUserId?: string | null },
): Promise<LikenessDecision> {
  const actorId = a.actorId.trim()
  if (isPublicPresenter(actorId)) return { ok: true, evidence: "public D-ID presenter" }
  const reads = await Promise.all([
    svc.from("agent_avatar_assets").select("agent_id, brokerage_id, status").eq("did_avatar_id", actorId),
    svc.from("agent_voice_profiles").select("agent_id, brokerage_id").eq("did_avatar_id", actorId),
    svc.from("ai_identity_profiles").select("brokerage_id").eq("did_expressive_avatar_id", actorId),
  ]) as Read[]
  const bad = reads.find((r) => r.error)
  if (bad) return { ok: false, tenantMessage: "We couldn't confirm whose avatar that is, so nothing was rendered or charged. Please try again in a moment." }
  const [assets, profiles, identities] = reads.map((r) => r.data ?? [])
  if (assets.length + profiles.length + identities.length === 0) return { ok: true, evidence: "not a recorded tenant avatar (D-ID gallery presenter)" }
  const tenants = new Set([...assets, ...profiles, ...identities].map((r) => r.brokerage_id))
  if (!a.tenantId || tenants.size !== 1 || !tenants.has(a.tenantId)) {
    return { ok: false, tenantMessage: "That avatar belongs to someone outside your account, so it can't be used. Choose your own avatar in Settings → Voice & Avatar." }
  }
  if (assets.length > 0 && !assets.some((x) => x.status === "ready")) {
    return { ok: false, tenantMessage: "That avatar isn't active (it was removed or never finished). Choose a ready avatar in Settings → Voice & Avatar. Nothing was rendered or charged." }
  }
  const agentIds = [...new Set([...assets, ...profiles].map((r) => r.agent_id).filter(Boolean))]
  if (a.speakerUserId && agentIds.length > 0 && identities.length === 0) {
    const ag = (await svc.from("agents").select("id, user_id").in("id", agentIds)) as Read
    if (ag.error) return { ok: false, tenantMessage: "We couldn't confirm whose avatar that is, so nothing was rendered or charged. Please try again in a moment." }
    if (!(ag.data ?? []).some((r) => r.user_id === a.speakerUserId)) {
      return { ok: false, tenantMessage: "That avatar belongs to another agent. A video can only show its own agent — choose that agent's avatar." }
    }
  }
  return { ok: true, evidence: identities.length ? "the tenant's AI identity avatar" : "the tenant's own ready avatar" }
}

// ─── The LIVE D-ID Agent's voice (wave 157 round 2) ──────────────────────────────────────────────────────────────────

export type LiveAgentSpeechDecision =
  | { ok: true; voiceId: string | null; speaksThroughOurKey: boolean }
  | { ok: false; code: SpeechRefusalCode; tenantMessage: string }

/**
 * Which voice a tenant's live D-ID Agent speaks in, and whether it may. The voice is resolved the way the session doors
 * resolve it (app/api/did/agents/session: the default twin's voice, else the voice profile's clone, else agents.voice_id)
 * unless the caller already holds it. A clone goes through the SAME ownership + recorded-consent + key rules as a render
 * (chooseSpeechRoute) — so a withdrawn consent silences the live agent on its very next turn. Read at session start and
 * on every turn by app/api/did/custom-llm, whose booking is keyed on `speaksThroughOurKey`.
 */
export async function decideLiveAgentSpeech(
  svc: SupabaseClient<any, any, any>,
  a: { agentId: string | null; tenantId: string; voiceId?: string | null },
): Promise<LiveAgentSpeechDecision> {
  if (!a.agentId) return { ok: true, voiceId: a.voiceId ?? null, speaksThroughOurKey: liveAgentSpeaksThroughOurKey(a.voiceId) }
  const unreadable = (): LiveAgentSpeechDecision => ({ ok: false, code: "voice_ownership_unreadable", tenantMessage: "The live agent's voice couldn't be confirmed right now. Please try again in a moment." })
  const ag = (await svc.from("agents").select("id, user_id, voice_id").eq("id", a.agentId)) as Read
  if (ag.error) return unreadable()
  const agentRow = (ag.data ?? [])[0] as { user_id?: string | null; voice_id?: string | null } | undefined
  let voiceId: string | null | undefined = a.voiceId
  if (voiceId === undefined) {
    const twin = (await svc.from("agent_avatar_assets").select("voice_id").eq("agent_id", a.agentId).eq("is_default", true)) as Read
    if (twin.error) return unreadable()
    if ((twin.data ?? []).length) voiceId = (twin.data ?? [])[0].voice_id ?? null
    else {
      const prof = (await svc.from("agent_voice_profiles").select("elevenlabs_voice_id").eq("agent_id", a.agentId)) as Read
      if (prof.error) return unreadable()
      voiceId = (prof.data ?? [])[0]?.elevenlabs_voice_id ?? agentRow?.voice_id ?? null
    }
  }
  const speaksThroughOurKey = liveAgentSpeaksThroughOurKey(voiceId)
  if (!speaksThroughOurKey) return { ok: true, voiceId: voiceId ?? null, speaksThroughOurKey }
  const speakerUserId = agentRow?.user_id ?? null
  const owned = await resolveVoiceOwnership(svc, { voiceId, speakerUserId, tenantId: a.tenantId })
  const d = chooseSpeechRoute({
    voice: owned, tenantId: a.tenantId, speakerUserId,
    elevenLabsKeyConfigured: !!(process.env.ELEVENLABS_API_KEY ?? "").trim(), didConfigured: true,
  })
  if (!d.ok) return { ok: false, code: d.code, tenantMessage: d.tenantMessage }
  return { ok: true, voiceId: voiceId ?? null, speaksThroughOurKey }
}
