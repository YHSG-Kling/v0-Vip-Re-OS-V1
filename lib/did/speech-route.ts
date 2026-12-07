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
import { providerRequirementFor, DELEGATED_PVC_REFUSAL, type ClonedVoiceUse } from "./contract"
import type { VoiceConsentFacts } from "./voice-consent"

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
      /** The RECORDED consent (m1125 agent_voice_consents, lib/did/voice-consent.ts) — the only thing that lets a clone speak.
       *  Read in the REQUESTING tenant only (wave 158: lib/did/voice-consent.ts consentRowInScope). */
      consent: "live" | "revoked" | "missing" | "unreadable" | "expired"
      /** Wave 158 (158G): the live consent's uses, expiry and provider attestation — what decideCloneEligibility judges. */
      consentFacts?: VoiceConsentFacts | null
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
  // wave 158 (lane 158G)
  | "voice_consent_expired"
  | "voice_use_not_granted"
  | "voice_provider_path_held"
  | "voice_provider_attestation_stale"
  | "voice_verification_mismatch"
  | "voice_unrecorded_for_direct_synthesis"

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
  /** Wave 158 (158G): what this speech is FOR — a clone speaks only for a use its owner granted. Omitted = a video render
   *  (`video_narration`), which is what every render caller of this chooser is. */
  use?: ClonedVoiceUse
  /** The instant a consent's expiry is judged at (defaults to the real clock). */
  now?: Date
}

/**
 * What a caller asks a clone to speak FOR. A LIST means every one of those uses must be granted — the form a caller that cannot
 * tell which of several uses its output serves (an unlabelled TTS call, a narration shared by presentation clips and reels)
 * asks with, so an unlabelled call can never pass on a narrower grant than its output may reach.
 */
export type VoiceUseRequest = ClonedVoiceUse | readonly ClonedVoiceUse[] | "self_preview"

/**
 * PURE (wave 158, lane 158G). May THIS clone speak for THIS tenant, speaker and use — ownership, licence, the recorded consent,
 * then (new) its expiry, the use granted, and the provider attestation it was recorded under. The ONE eligibility rule behind
 * chooseSpeechRoute (D-ID) and gateClonedVoice (ElevenLabs direct, the phone, cached narration). null = eligible.
 * `self_preview` is the owner hearing their own voice: any live consent, but only the owner (or, for a tenant voice, the tenant).
 * @proofSeam scripts/wave158-g-guard.ts calls decideCloneEligibility directly on fixture inputs; production caller in this file: chooseSpeechRoute, gateClonedVoice.
 */
export function decideCloneEligibility(
  v: Extract<VoiceOwnership, { kind: "clone" }>,
  a: { tenantId: string | null; speakerUserId?: string | null; use: VoiceUseRequest; now?: Date },
): { code: SpeechRefusalCode; tenantMessage: string } | null {
  const no = (code: SpeechRefusalCode, tenantMessage: string) => ({ code, tenantMessage })
  const tenants = [...new Set(v.ownerTenantIds)]
  if (!a.tenantId || tenants.length !== 1 || tenants[0] !== a.tenantId) {
    return no("voice_not_yours", "That voice belongs to someone outside your account, so it can't be used. Choose your own cloned voice or a stock voice in Settings → Voice & Avatar.")
  }
  if (a.speakerUserId && v.ownerUserIds.length > 0 && !v.ownerUserIds.includes(a.speakerUserId)) {
    return no("voice_not_yours", "That cloned voice belongs to another agent. A video can only speak in its own agent's voice — choose that agent's voice or a stock voice.")
  }
  if (a.use === "self_preview" && v.ownerUserIds.length > 0 && (!a.speakerUserId || !v.ownerUserIds.includes(a.speakerUserId))) {
    return no("voice_not_yours", "Only the owner of this cloned voice can preview it.")
  }
  if (!v.licensed) {
    return no("voice_licence_missing", "This cloned voice is no longer active (it was removed or never finished). Re-record it in Settings → Voice & Avatar, or choose a stock voice. Nothing was rendered or charged.")
  }
  if (v.consent === "unreadable") {
    return no("voice_consent_unverifiable", "We couldn't confirm the voice owner's consent right now, so nothing was rendered or charged. Please try again shortly.")
  }
  if (v.consent === "revoked") {
    return no("voice_consent_revoked", "The owner of this cloned voice has withdrawn their consent, so it can't be used. Choose a stock voice, or the owner can confirm consent again in Settings → Twin Studio. Nothing was rendered or charged.")
  }
  if (v.consent === "expired") {
    return no("voice_consent_expired", "The voice owner's consent for this cloned voice has reached its end date, so it can't be used. The owner can confirm consent again in Settings → Twin Studio. Nothing was rendered or charged.")
  }
  if (v.consent !== "live") {
    return no("voice_consent_missing", "Please confirm your voice consent before this cloned voice is used — one click (\"Confirm voice consent\") on your twin's card in Settings → Twin Studio. Nothing was rendered or charged.")
  }
  const f = v.consentFacts ?? null
  if (!f) return null // a pre-158 caller that resolved ownership without facts: the m1125 rule (live) is all it can judge
  // WAVE 159 (159F4 — R3-02): THE CONSENT MUST BE THE VOICE OWNER'S OWN. readVoiceConsent finds the row by voice id and tenant,
  // and nothing compared the person on that row with the agent(s) the clone belongs to — so a clone one agent made and pinned
  // onto another agent's profile spoke as that agent on the strength of the first agent's consent. A row naming someone else
  // (its voice owner, else its consenter) is not this voice's consent; staff recording on a person's behalf is never theirs.
  {
    const consenter = f.voiceOwnerUserId ?? f.consentedByUserId ?? null
    if (consenter && v.ownerUserIds.length > 0 && !v.ownerUserIds.includes(consenter)) {
      return no("voice_not_yours", "The consent on record for this cloned voice was given by someone other than the person whose voice it is, so it can't be used. The voice's owner can record their own voice and consent in Settings → Twin Studio. Nothing was rendered or charged.")
    }
  }
  if (a.use !== "self_preview" && !(Array.isArray(a.use) ? a.use : [a.use]).every((u) => f.allowedUses.includes(u))) {
    return no("voice_use_not_granted", "The voice owner hasn't agreed to this cloned voice being used for this. They can add it in Settings → Twin Studio; until then a standard voice is used, or nothing is sent. Nothing was charged.")
  }
  {
    // A consent recorded before wave 158 names no provider: every clone then was an ElevenLabs INSTANT clone made in the
    // platform account (app/api/elevenlabs/voice-clone → /v1/voices/add), so it is judged as that class — which is HELD until
    // the owner lifts it (contract.ts IVC_OWNER_DECISION).
    const req = f.legacy ? providerRequirementFor("elevenlabs", "ivc") : providerRequirementFor(f.provider, f.providerProduct)
    if (!req || !req.usableInPlatform) {
      return no("voice_provider_path_held", `This cloned voice can't be used yet: ${req?.heldReason ?? "its provider's consent requirement isn't on record"}. A standard voice is used instead, or nothing is sent. Nothing was charged.`)
    }
    if (!req.delegatedCloneAllowed && f.cloneAccount !== "voice_owner_own_account") {
      return no("voice_provider_path_held", `${DELEGATED_PVC_REFUSAL} (ElevenLabs) This clone must be created and verified by the voice owner in their own ElevenLabs account and shared by them. A standard voice is used instead. Nothing was charged.`)
    }
    if (!f.legacy && f.challengeVersion !== req.version) {
      return no("voice_provider_attestation_stale", "The voice provider's consent wording has changed since this consent was recorded. The owner records it again in Settings → Twin Studio. Nothing was charged.")
    }
    if ((req.kind === "fixed_statement" || req.kind === "provider_generated_challenge")
      && (f.providerVerificationStatus !== "verified" || f.providerVerifiedVoiceId !== v.voiceId)) {
      return no("voice_verification_mismatch", "The provider's verification on file is for a different (or an older) voice than this one, so it can't be used. The owner records consent for this voice in Settings → Twin Studio. Nothing was charged.")
    }
  }
  return null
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
  // A clone: ownership, then licence, then the RECORDED consent (wave 157 round 2, m1125) — and, wave 158, its expiry, the use
  // granted and the provider attestation — all in decideCloneEligibility, the one rule every route shares. Checked before
  // EVERY route a clone can take — the cached-audio route included, so a withdrawal is honoured by the very next render even
  // when the narration was already bought. A clone enrolled before consent was recorded is NOT grandfathered.
  const ineligible = decideCloneEligibility(v, { tenantId: input.tenantId, speakerUserId: input.speakerUserId, use: input.use ?? "video_narration", now: input.now })
  if (ineligible) return refuse(ineligible.code, ineligible.tenantMessage)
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
  a: { voiceId: string | null | undefined; speakerUserId?: string | null; tenantId?: string | null; now?: Date },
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
    const owned = await resolveVoiceOwnership(svc, { voiceId: pick.elevenlabs_voice_id, speakerUserId: a.speakerUserId, tenantId: a.tenantId, now: a.now })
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
  // THE ONE SCOPE RULE (wave 158, W157 §9 #15): the consent is read IN THE REQUESTING TENANT — the same predicate the status
  // card applies (lib/did/voice-consent.ts consentRowInScope). A null tenant matches no row (fail closed).
  const { readVoiceConsent } = await import("./voice-consent")
  const consent = await readVoiceConsent(svc, voiceId, { brokerageId: a.tenantId ?? null, now: a.now })
  return { kind: "clone", voiceId, ownerTenantIds, ownerUserIds, licensed: evidence !== null, licenceEvidence: evidence, resolvedFrom: "named", consent: consent.state, consentFacts: consent.facts ?? null }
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
    use: "live_avatar_agent",
  })
  if (!d.ok) return { ok: false, code: d.code, tenantMessage: d.tenantMessage }
  return { ok: true, voiceId: voiceId ?? null, speaksThroughOurKey }
}

// ─── THE CLONED-VOICE GATE at the provider boundary (wave 158, lane 158G) ────────────────────────────────────────────

/** The permitted NEUTRAL voice: an ElevenLabs premade voice (Rachel, lib/video/assistant-options.ts) — nobody's clone. */
export const NEUTRAL_STOCK_VOICE_ID = "21m00Tcm4TlvDq8ikWAM"
/** How the neutral voice is described wherever it replaces a refused clone — never presented as the agent's own voice. */
export const NEUTRAL_STOCK_VOICE_LABEL = "a standard AI voice (not the agent's own voice)"

export type ClonedVoiceGateDecision =
  | { allowed: true; voiceId: string | null; kind: "none" | "stock" | "clone" }
  | { allowed: false; code: SpeechRefusalCode; tenantMessage: string; neutralVoiceId: string; neutralVoiceLabel: string }

/**
 * THE GATE every route that asks a provider to SPEAK in a voice reaches (wave 158, lane 158G) — the ElevenLabs paid voice door
 * (lib/voice/elevenlabs-tts.ts: buffered, timestamped and streaming legs, so briefs, podcasts, reels, presentation clips, voice
 * drops, mailers, the live assistant and previews), the phone (lib/voice/conversation-relay.ts gatedPhoneVoiceAttrs), and cached
 * narration (lib/video/reel-voiceover.ts). D-ID renders reach the same rule through chooseSpeechRoute.
 *
 * `direct: true` — the caller will speak the id through OUR ElevenLabs key. Then an id recorded nowhere here is REFUSED: every
 * tenant's clones live in that one account, so an unrecorded id could be anyone's clone (D-ID's integrated catalogue, by
 * contrast, cannot find our clones without our key, which is why chooseSpeechRoute may let an unrecorded id through).
 * A refusal names the permitted neutral voice; the caller either speaks THAT, labelled as such, or holds — never the clone.
 */
export async function gateClonedVoice(
  svc: SupabaseClient<any, any, any>,
  a: { voiceId: string | null | undefined; tenantId: string | null; speakerUserId?: string | null; use: VoiceUseRequest; direct?: boolean; now?: Date },
): Promise<ClonedVoiceGateDecision> {
  const voiceId = (a.voiceId ?? "").trim()
  const refuse = (code: SpeechRefusalCode, tenantMessage: string): ClonedVoiceGateDecision =>
    ({ allowed: false, code, tenantMessage, neutralVoiceId: NEUTRAL_STOCK_VOICE_ID, neutralVoiceLabel: NEUTRAL_STOCK_VOICE_LABEL })
  if (!voiceId) return { allowed: true, voiceId: null, kind: "none" }
  if (isPremadeVoice(voiceId)) return { allowed: true, voiceId, kind: "stock" }
  const owned = await resolveVoiceOwnership(svc, { voiceId, speakerUserId: null, tenantId: a.tenantId, now: a.now })
  if (owned.kind === "unreadable") return refuse("voice_ownership_unreadable", "We couldn't confirm who owns that voice, so it wasn't used. Please try again in a moment.")
  if (owned.kind === "none") return { allowed: true, voiceId: null, kind: "none" }
  if (owned.kind === "stock") {
    if (a.direct) return refuse("voice_unrecorded_for_direct_synthesis", "That voice isn't one of the standard voices or a cloned voice recorded in your account, so it wasn't used.")
    return { allowed: true, voiceId, kind: "stock" }
  }
  const ineligible = decideCloneEligibility(owned, { tenantId: a.tenantId, speakerUserId: a.speakerUserId ?? null, use: a.use, now: a.now })
  if (ineligible) return refuse(ineligible.code, ineligible.tenantMessage)
  return { allowed: true, voiceId, kind: "clone" }
}
