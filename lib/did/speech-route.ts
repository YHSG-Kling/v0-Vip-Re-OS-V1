// lib/did/speech-route.ts — WHO SPEAKS, WHICH ACCOUNT PAYS FOR IT, AND HOW MANY TIMES (wave 157, lane 157G).
//
// Owner, 2026-11-30: "D-ID I believe uses ElevenLabs within the provider so no need to bill ElevenLabs separately." The
// precise ruling: D-ID offers INTEGRATED ElevenLabs voices on some plans; an ElevenLabs key we hand D-ID is a different
// configuration; a standalone ElevenLabs render followed by a D-ID call is two calls. ONE charge per separately billed
// provider call — never the same speech generation twice, never a hypothetical one.
//
// THE FOUR REAL PATHS (traced from code, 2026-11-30 — every one already existed; this module is where they are CHOSEN):
//
//   did_integrated           D-ID speaks a voice from ITS OWN catalog: `script.type="text"` with `provider.type=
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
//   · a stock voice (an ElevenLabs premade, or an id recorded nowhere here) rides D-ID's own catalog — it never needs,
//     and is never sent, our ElevenLabs key. An unrecorded id therefore cannot borrow our account: if it is a clone we lost
//     track of, D-ID cannot find it in ITS account and refuses — never a stranger's voice;
//   · a clone must belong to THIS tenant (and, when the speaker is named, to THAT agent), carry its license (a ready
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
import {
  providerRequirementFor, DELEGATED_PVC_REFUSAL, twinGrantGap, PRE_LEDGER_CONSENT_DECISION, normalizeGrantDomain,
  type ClonedVoiceUse, type TwinUseContext, type TwinChannel, type TwinRecipientClass, type TwinScriptClass, type TwinUsePhase,
} from "./contract"
import type { VoiceConsentFacts } from "./voice-consent"

/** The DG-02 vocabulary a caller of checkTwinGrant names its request in — re-exported so a door imports ONE module. */
export type { TwinUseContext, TwinChannel, TwinRecipientClass, TwinScriptClass, TwinUsePhase }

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
  // wave 159 (round Y, lane Y8 — DG-02, the twin grant ledger)
  | "twin_grant_not_covering"
  | "twin_grant_missing"
  | "twin_tenant_unresolved"
  | "likeness_not_allowed"

/**
 * WAVE 159 round Z (lane ZRA, A6) — the refusals that mean "a record could not be READ right now" (an ownership read, a consent
 * or grant ledger read refused), never "withdrawn". A render refuses on them exactly as before; a LIVE session speaks nothing on
 * that turn and stays open (app/api/did/custom-llm/route.ts), because a transient read error is not the owner's withdrawal —
 * only a real withdrawal, revocation or loss of scope ends the session. PURE.
 */
const READ_UNAVAILABLE_REFUSALS: ReadonlySet<SpeechRefusalCode> = new Set<SpeechRefusalCode>(["voice_ownership_unreadable", "voice_consent_unverifiable"])
export function isSpeechReadUnavailable(code: SpeechRefusalCode | string): boolean {
  return READ_UNAVAILABLE_REFUSALS.has(code as SpeechRefusalCode)
}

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
  /** Wave 159 (Y8, DG-02): where this render goes, to whom, with whose words. Omitted = the widest reach of the use. */
  context?: TwinUseContext
}

/**
 * What a caller asks a clone to speak FOR. A LIST means every one of those uses must be granted — the form a caller that cannot
 * tell which of several uses its output serves (an unlabelled TTS call, a narration shared by presentation clips and reels)
 * asks with, so an unlabelled call can never pass on a narrower grant than its output may reach.
 */
export type VoiceUseRequest = ClonedVoiceUse | readonly ClonedVoiceUse[] | "self_preview"

const PRE_LEDGER_SITE_REFUSAL = "This twin was consented to before website grants existed, so it can't appear on a website. Its owner names the website(s) in Settings → Twin Studio. Nothing was shown or charged."
const LEDGER_OFF_SITE_REFUSAL = "Twins on websites need a grant that names the site, and that grant record isn't switched on yet (a platform update is pending). Nothing was shown or charged."

/**
 * PURE (wave 159, Y8 — DG-02). The ledger's answer for one live consent at one use: a grant row (m1406 `twin_grant`) is judged
 * by contract.ts twinGrantGap on every dimension; a row with no grant — recorded before the ledger, or the ledger's columns are
 * not applied yet — is honored as it was (PRE_LEDGER_CONSENT_DECISION) except on a named website, which only a grant can reach.
 * null = covered.
 */
function twinGrantRefusal(f: VoiceConsentFacts, uses: readonly ClonedVoiceUse[], ctx: TwinUseContext): { code: SpeechRefusalCode; tenantMessage: string } | null {
  const g = f.grant ?? null
  if (g?.terms) {
    const gap = twinGrantGap(g.terms, uses, ctx, f.voiceOwnerUserId ?? f.consentedByUserId ?? null)
    return gap ? { code: "twin_grant_not_covering", tenantMessage: gap.tenantMessage } : null
  }
  if (PRE_LEDGER_CONSENT_DECISION === "regrant_required") {
    return { code: "twin_grant_missing", tenantMessage: "This twin's owner needs to grant where and how it may be used (Settings → Twin Studio) before it is used again. Until then a standard AI voice is used, labelled as such, or nothing is sent. Nothing was charged." }
  }
  if (ctx.channel === "website_embed" || (ctx.domain ?? "").trim()) {
    return { code: "twin_grant_missing", tenantMessage: g?.ledger === "not_applied" ? LEDGER_OFF_SITE_REFUSAL : PRE_LEDGER_SITE_REFUSAL }
  }
  return null
}

/**
 * PURE (wave 158, lane 158G). May THIS clone speak for THIS tenant, speaker and use — ownership, license, the recorded consent,
 * then (new) its expiry, the use granted, and the provider attestation it was recorded under. The ONE eligibility rule behind
 * chooseSpeechRoute (D-ID) and gateClonedVoice (ElevenLabs direct, the phone, cached narration). null = eligible.
 * `self_preview` is the owner hearing their own voice: any live consent, but only the owner (or, for a tenant voice, the tenant).
 * @proofSeam scripts/wave158-g-guard.ts calls decideCloneEligibility directly on fixture inputs; production caller in this file: chooseSpeechRoute, gateClonedVoice.
 */
export function decideCloneEligibility(
  v: Extract<VoiceOwnership, { kind: "clone" }>,
  a: { tenantId: string | null; speakerUserId?: string | null; use: VoiceUseRequest; now?: Date; context?: TwinUseContext },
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
  // a pre-158 caller that resolved ownership without facts: the m1125 rule (live) is all it can judge — never a named website.
  if (!f) return a.context?.channel === "website_embed" ? no("twin_grant_missing", PRE_LEDGER_SITE_REFUSAL) : null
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
  // WAVE 159 (round Y, lane Y8 — DG-02): THE GRANT'S REACH, read from the ledger at USE time. A grant row is judged on every
  // dimension (channel, website, recipients, who wrote the words) at the widest reach the caller did not narrow; a consent
  // recorded before the ledger keeps its wave-158 meaning (PRE_LEDGER_CONSENT_DECISION) but never reaches a named website.
  if (a.use !== "self_preview") {
    const refusal = twinGrantRefusal(f, Array.isArray(a.use) ? a.use : [a.use as ClonedVoiceUse], a.context ?? {})
    if (refusal) return refusal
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
 * PURE. Pick the speech route for one render. Eligibility first (ownership, license, keys), then the fewest separately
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
        ? `a ${v.catalog === "elevenlabs_premade" ? "premade" : "catalog"} voice — D-ID speaks it from its own integrated catalog, no ElevenLabs key sent or needed`
        : "no voice named and the speaker has no clone — D-ID's default voice",
    }
  }
  // A clone: ownership, then license, then the RECORDED consent (wave 157 round 2, m1125) — and, wave 158, its expiry, the use
  // granted and the provider attestation — all in decideCloneEligibility, the one rule every route shares. Checked before
  // EVERY route a clone can take — the cached-audio route included, so a withdrawal is honored by the very next render even
  // when the narration was already bought. A clone enrolled before consent was recorded is NOT grandfathered.
  const ineligible = decideCloneEligibility(v, { tenantId: input.tenantId, speakerUserId: input.speakerUserId, use: input.use ?? "video_narration", now: input.now, context: input.context })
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
  // THE LICENSE: the agent enrolled the clone themselves and it finished (a READY profile or twin asset), or it is the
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

export type LikenessDecision = { ok: true; evidence: string } | {
  ok: false; tenantMessage: string
  /** WAVE 159 round Z (lane ZRA, A6): set when the refusal is a READ that could not be made (whose face; its grant ledger). */
  unreadable?: "ownership" | "consent"
}

/** Lane MD2d (P1-2): the refusal for a face whose owner withdrew the on-camera consent it was made under — said the same way by the
 *  face judgment (resolveLikenessOwnership) and the Simli requirement (decideLiveAgentSpeech `requireOnCameraConsent`). */
const ON_CAMERA_WITHDRAWN_REFUSAL = "The agent this avatar was made from withdrew their on-camera consent, so their face can't be used. Nothing was rendered or charged."
/** Owner ruling 28 (2026-12-23): a face whose owner has NO on-camera consent on record — refused, with the plain next step. */
const ON_CAMERA_NOT_ON_RECORD_REFUSAL = "The agent this face belongs to has no on-camera consent on record, so their face can't be used yet. To use it, the agent records their on-camera consent in Settings → Twin Studio (/dashboard/settings/twin-studio) — nothing was deleted. Nothing was rendered or charged."

/** PURE. A D-ID public gallery presenter ("public_…" / the platform's listed stock avatars) belongs to nobody here. */
function isPublicPresenter(actorId: string): boolean {
  return /^public_/.test(actorId) || ASSISTANT_EXPRESSIVE_AVATARS.some((a) => a.avatarId === actorId)
}

/**
 * Whose face is this D-ID avatar id? Every tenant's avatars live in the ONE platform D-ID account, so an id a caller hands
 * in could be another tenant's agent. A recorded avatar must be THIS tenant's, READY (a revoked / failed twin is not a
 * license), and — when the speaker is named — that speaker's own (or the tenant's AI identity). An id recorded nowhere
 * (a D-ID gallery presenter) is allowed and said so. A refused read refuses.
 */
export async function resolveLikenessOwnership(
  svc: SupabaseClient<any, any, any>,
  a: {
    actorId: string; tenantId: string | null; speakerUserId?: string | null
    /** Wave 159 (Y8, DG-02): what the face is shown FOR, where, to whom — judged against its grant when it has one. */
    use?: ClonedVoiceUse | readonly ClonedVoiceUse[]; context?: TwinUseContext; now?: Date
  },
): Promise<LikenessDecision> {
  const actorId = a.actorId.trim()
  if (isPublicPresenter(actorId)) return { ok: true, evidence: "public D-ID presenter" }
  const unreadable: LikenessDecision = { ok: false, tenantMessage: "We couldn't confirm whose avatar that is, so nothing was rendered or charged. Please try again in a moment.", unreadable: "ownership" }
  const reads = await Promise.all([
    svc.from("agent_avatar_assets").select("agent_id, brokerage_id, status, voice_id").eq("did_avatar_id", actorId),
    svc.from("agent_voice_profiles").select("agent_id, brokerage_id").eq("did_avatar_id", actorId),
    svc.from("ai_identity_profiles").select("brokerage_id").eq("did_expressive_avatar_id", actorId),
  ]) as Read[]
  const bad = reads.find((r) => r.error)
  if (bad) return unreadable
  const [assets, profiles, identities] = reads.map((r) => r.data ?? [])
  // WAVE 159 (Y8 — DG-02): THE FACE'S GRANT, read from the ledger at use time (an unapplied ledger = no grant rows yet).
  const ledger = a.tenantId ? await readLikenessGrant(svc, { tenantId: a.tenantId, likenessId: actorId, use: a.use ?? "video_narration", context: a.context ?? {}, now: a.now }) : null
  if (ledger && !ledger.ok) return ledger
  if (assets.length + profiles.length + identities.length === 0) {
    if (ledger?.ok && ledger.granted) return { ok: true, evidence: ledger.evidence }
    return { ok: true, evidence: "not a recorded tenant avatar (D-ID gallery presenter)" }
  }
  const tenants = new Set([...assets, ...profiles, ...identities].map((r) => r.brokerage_id))
  if (!a.tenantId || tenants.size !== 1 || !tenants.has(a.tenantId)) {
    return { ok: false, tenantMessage: "That avatar belongs to someone outside your account, so it can't be used. Choose your own avatar in Settings → Voice & Avatar." }
  }
  if (assets.length > 0 && !assets.some((x) => x.status === "ready")) {
    return { ok: false, tenantMessage: "That avatar isn't active (it was removed or never finished). Choose a ready avatar in Settings → Voice & Avatar. Nothing was rendered or charged." }
  }
  const agentIds = [...new Set([...assets, ...profiles].map((r) => r.agent_id).filter(Boolean))]
  if (agentIds.length > 0 && identities.length === 0) {
    const ag = (await svc.from("agents").select("id, user_id, is_active").in("id", agentIds)) as Read
    if (ag.error) return unreadable
    const owners = ag.data ?? []
    // AN AGENT WHO LEFT TAKES THEIR FACE (DG-02 "revoke or leave disables all paths"): a twin whose every owning agent is
    // deactivated is refused even with no grant row (a consent recorded before the ledger has none to withdraw).
    if (owners.length > 0 && owners.every((r) => r.is_active === false)) {
      return { ok: false, tenantMessage: "That avatar belongs to an agent who is no longer active here, so it can't be used. Nothing was rendered or charged." }
    }
    if (a.speakerUserId && !owners.some((r) => r.user_id === a.speakerUserId)) {
      return { ok: false, tenantMessage: "That avatar belongs to another agent. A video can only show its own agent — choose that agent's avatar." }
    }
    // WAVE 159 Dec 23 round B (lane MD2d, P1-2 — owner ruling 24: a withdrawal "stops renders and sessions exactly as a twin
    // withdrawal does"). Every D-ID avatar recorded for an agent was minted from THAT agent's own photo or video, under their
    // on-camera consent (app/api/did/create-avatar asks it for both kinds — lib/did/contract.ts consentRequiredFor; the only
    // writers of a D-ID id onto agent_avatar_assets / agent_voice_profiles are that door and its completion). So the consent
    // is what licenses the avatar: once its owner WITHDRAWS it (agent_did_consents.revoked_at, m1597) the avatar is refused
    // here, the ONE face judgment every render, D-ID submit, live door and per-turn check asks — whatever its grant says. A
    // consent that cannot be READ refuses as a read (callers hold). OWNER RULING 28 (2026-12-23, "Require consent for both"): an
    // agent with NO on-camera consent on record is refused too — the pre-gate avatar exception (MD2d kept a never-recorded
    // owner on the old rule, the OI-Y8-1 analog) is RETIRED: no face animates unless its owner's on-camera consent is on record
    // and live. The answer names the next step (record the consent in Twin Studio); nothing is deleted. OWNER RULING 29
    // (2026-12-23, "yes, re-consent re-enables older avatars"): a NEW live, verified consent of the SAME agent (each owning agent
    // is asked for their OWN consent below — a colleague's never counts) licenses the avatars made from their footage again, for
    // NEW renders and sessions only: what the withdrawal cancelled stays cancelled (the cancel writes `cancelled`, which no
    // requeue reads). Read through lib/did/consent.ts readOnCameraConsent, never a second reader.
    const { readOnCameraConsent } = await import("./consent")
    for (const agentId of agentIds as string[]) {
      const c = await readOnCameraConsent(svc, agentId)
      if (c.state === "unreadable") return { ok: false, tenantMessage: "We couldn't confirm the on-camera consent behind that avatar, so nothing was rendered or charged. Please try again in a moment.", unreadable: "consent" }
      if (c.state === "withdrawn") return { ok: false, tenantMessage: ON_CAMERA_WITHDRAWN_REFUSAL }
      if (c.state !== "verified") return { ok: false, tenantMessage: ON_CAMERA_NOT_ON_RECORD_REFUSAL }
    }
  }
  if (ledger?.ok && ledger.granted) return { ok: true, evidence: ledger.evidence }
  // Wave 159 round Y review (B1): a PRE-LEDGER twin face (no grant row names it) used to fall through to "the tenant's own
  // ready avatar" even after its owner withdrew the twin — revokeTwinLikenessEverywhere finds no row to stamp for a face the
  // ledger never recorded, so the face kept speaking once the voice was gone. The twin's face and voice are one twin (one
  // agent_avatar_assets row names both), so a face whose twin's VOICE consent was withdrawn (or has ended) is refused, and a
  // voice consent that cannot be read refuses too. A twin with no voice consent on record at all stays on the pre-ledger GRANT
  // rule (owner item OI-Y8-1: there is no grant recorded to withdraw — see withdrawMyTwinGrant) — but only once its owner's
  // ON-CAMERA consent stood above (owner ruling 28): a face with nothing recorded at all no longer reaches this line.
  const twinVoices = [...new Set(assets.map((x) => (typeof x.voice_id === "string" ? x.voice_id.trim() : "")).filter((v) => v.length > 0 && liveAgentSpeaksThroughOurKey(v)))]
  if (twinVoices.length > 0) {
    const { readVoiceConsent } = await import("./voice-consent")
    for (const voiceId of twinVoices) {
      const c = await readVoiceConsent(svc, voiceId, { brokerageId: a.tenantId, now: a.now })
      if (c.state === "unreadable") return unreadable
      if (c.state === "revoked" || c.state === "expired") {
        return { ok: false, tenantMessage: "The owner of that twin withdrew their consent (or it has ended), so its face can't be used. Nothing was rendered or charged." }
      }
    }
  }
  // No grant row for this face. A named website needs one (DG-02); everywhere else the pre-ledger rule above stands.
  if (a.context?.channel === "website_embed" || (a.context?.domain ?? "").trim()) {
    return { ok: false, tenantMessage: ledger?.ok && ledger.ledger === "not_applied" ? LEDGER_OFF_SITE_REFUSAL : "This twin's face has no grant naming this website, so it can't appear here. Its owner names the website(s) in Settings → Twin Studio. Nothing was shown or charged." }
  }
  if (PRE_LEDGER_CONSENT_DECISION === "regrant_required" && identities.length === 0) {
    return { ok: false, tenantMessage: "This twin's owner needs to grant where and how their face may be used (Settings → Twin Studio) before it is used again. Nothing was rendered or charged." }
  }
  return { ok: true, evidence: identities.length ? "the tenant's AI identity avatar" : "the tenant's own ready avatar" }
}

/**
 * The ledger's answer for one FACE (wave 159, Y8 — DG-02): its live grant in this tenant covers this use → `granted`; rows name
 * it but none is live (withdrawn, ended, or staff evidence still awaiting the person) → refused; no rows / ledger not applied →
 * `granted: false` (the caller's pre-ledger rules decide). A refused read fails closed.
 */
async function readLikenessGrant(
  svc: SupabaseClient<any, any, any>,
  a: { tenantId: string; likenessId: string; use: ClonedVoiceUse | readonly ClonedVoiceUse[]; context: TwinUseContext; now?: Date },
): Promise<{ ok: true; granted: true; evidence: string; grant: { rowId: string; version: string; evidenceSha256: string | null } } | { ok: true; granted: false; ledger: "applied" | "not_applied" } | { ok: false; tenantMessage: string; unreadable?: "consent" }> {
  const { readTwinGrantTerms, grantRowIsLive } = await import("./voice-consent")
  const g = await readTwinGrantTerms(svc, { brokerageId: a.tenantId, likenessId: a.likenessId })
  // ONE phrase for "the consent ledger can't be read", whichever path reached it first (CLAUDE.md §6) — the face's grant lives in
  // the same ledger as the voice's consent (agent_voice_consents), and it is the same person's.
  if (g.ledger === "unreadable") return { ok: false, tenantMessage: "We couldn't confirm the voice owner's consent for this twin's face (its grant record couldn't be read), so nothing was rendered or charged. Please try again in a moment.", unreadable: "consent" }
  if (g.ledger === "not_applied" || g.rows.length === 0) return { ok: true, granted: false, ledger: g.ledger }
  const now = a.now ?? new Date()
  const live = g.rows.filter((r) => grantRowIsLive(r, now))
  if (live.length === 0) {
    const awaiting = g.rows.some((r) => !r.revokedAt && !r.consentedByUserId)
    return { ok: false, tenantMessage: awaiting
      ? "Evidence for this twin's face was recorded by staff, but its owner hasn't confirmed the grant themselves yet — so it can't be used. They confirm it in Settings → Twin Studio. Nothing was rendered or charged."
      : "The owner of this twin's face has withdrawn (or let end) their grant, so it can't be used. Nothing was rendered or charged." }
  }
  const uses = Array.isArray(a.use) ? a.use : [a.use as ClonedVoiceUse]
  let lastGap = "This twin's face isn't granted for this use."
  for (const r of live) {
    if (!uses.every((u) => r.allowedUses.includes(u))) { lastGap = "The owner of this twin hasn't agreed to their face being used for this. They can add it in Settings → Twin Studio. Nothing was rendered or charged."; continue }
    if (!r.terms) {
      // A row with no terms is a pre-ledger consent that happens to list the face — never a website.
      if (a.context.channel === "website_embed" || (a.context.domain ?? "").trim()) { lastGap = PRE_LEDGER_SITE_REFUSAL; continue }
      return { ok: true, granted: true, evidence: `twin grant ${r.id} (recorded before the grant ledger)`, grant: { rowId: r.id, version: "pre-ledger", evidenceSha256: r.evidenceSha256 } }
    }
    const gap = twinGrantGap(r.terms, uses, a.context, r.voiceOwnerUserId ?? r.consentedByUserId)
    if (gap) { lastGap = gap.tenantMessage; continue }
    return { ok: true, granted: true, evidence: `twin grant ${r.id}`, grant: { rowId: r.id, version: r.terms.grantVersion, evidenceSha256: r.evidenceSha256 } }
  }
  return { ok: false, tenantMessage: lastGap }
}

// ─── The LIVE D-ID Agent's voice (wave 157 round 2) ──────────────────────────────────────────────────────────────────

export type LiveAgentSpeechDecision =
  | {
      ok: true; voiceId: string | null; speaksThroughOurKey: boolean
      /** Wave 159 (Y8): how the live agent must present itself — a stock voice discloses automation and never speaks AS the agent. */
      presentation?: TwinPresentation
    }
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
  a: {
    agentId: string | null; tenantId: string; voiceId?: string | null
    /** Wave 159 (Y8, DG-02): where this live agent is speaking (a website widget names its domain). Omitted = in-app / portal. */
    context?: TwinUseContext
    /**
     * The FACE the session will show (the twin's D-ID avatar id), when the caller is about to open one. PR #52 review
     * (2026-12-12): the session doors asked only the voice, so a twin speaking in a STOCK voice still put a face whose grant was
     * withdrawn on a public website in a paid session. Named here, the face is judged by its own survivor
     * (resolveLikenessOwnership: this tenant's, ready, the speaker's own, and its grant's reach for `live_avatar_agent` in this
     * context) after the voice, whichever voice it is. Omitted (and no `faceOfSessionTwin`) = voice only.
     */
    likenessId?: string | null
    /**
     * WAVE 159 round Z (lane ZB, Z16 — "a revoked face or voice grant stops an ongoing live session at its next output
     * boundary"). The PER-TURN check used to name no face, so a withdrawn FACE grant kept a session it was shown in talking
     * (the voice was re-asked every turn, the face only once, at the door). With this set and no `likenessId`, the face judged
     * is the one the portal door puts on screen for this agent — the default twin's D-ID avatar, else the voice profile's
     * (app/api/did/agents/session) — read by the voice half's OWN twin read below, never a second resolver. No face found
     * there refuses: a session whose face can no longer be named cannot be proven allowed (fail closed).
     */
    faceOfSessionTwin?: boolean
    /**
     * WAVE 159 Dec 23 round B (lane MD2d, P1-1) — THE SESSION SHOWS A SIMLI FACE. A Simli face is made from the agent's own photo
     * (lib/providers/simli/faces.ts ensureSimliFaceForAgent, minted only under the agent's VERIFIED on-camera consent), so that
     * consent must still stand: checked at the mint, it was never checked again — a withdrawal landing while the session was minted
     * (the teardown saw no row yet) left the face live until the session ended. With this set the agent's on-camera consent is
     * read (lib/did/consent.ts readOnCameraConsent) and must be "verified": withdrawn or never recorded → likeness_not_allowed
     * (the session ends); a read that cannot be made → voice_consent_unverifiable (held — a read is not a withdrawal). The doors
     * set it on the Simli re-check after the row exists (confirmAfterRow); app/api/did/custom-llm sets it on every turn of a Simli
     * session (its row's provider), so the next output boundary stops. No agent behind the session refuses (fail closed).
     */
    requireOnCameraConsent?: boolean
  },
): Promise<LiveAgentSpeechDecision> {
  const voice = await decideLiveAgentVoice(svc, a)
  if (!voice.ok) return voice
  const { speakerUserId, sessionLikenessId, ...decision } = voice
  // THE ON-CAMERA REQUIREMENT (lane MD2d, P1-1) is asked LAST — after the voice and the face — so a read the face judgment could not
  // make still HOLDS the turn (A6) instead of being overtaken by a terminal refusal; null = it stands (or was not asked).
  const onCameraRefusal = async (): Promise<LiveAgentSpeechDecision | null> => {
    if (!a.requireOnCameraConsent) return null
    if (!a.agentId) return { ok: false, code: "likeness_not_allowed", tenantMessage: "This live face has no agent behind it to confirm their on-camera consent, so the session stopped. Nothing more was spoken or charged." }
    const { readOnCameraConsent } = await import("./consent")
    const onCamera = await readOnCameraConsent(svc, a.agentId)
    if (onCamera.state === "unreadable") return { ok: false, code: "voice_consent_unverifiable", tenantMessage: "The live agent's on-camera consent couldn't be confirmed right now, so it said nothing. Please try again in a moment." }
    if (onCamera.state !== "verified") return { ok: false, code: "likeness_not_allowed", tenantMessage: onCamera.state === "withdrawn" ? ON_CAMERA_WITHDRAWN_REFUSAL : ON_CAMERA_NOT_ON_RECORD_REFUSAL }
    return null
  }
  const named = (a.likenessId ?? "").trim()
  const likenessId = named || (a.faceOfSessionTwin ? (sessionLikenessId ?? "").trim() : "")
  if (!likenessId) {
    if (a.faceOfSessionTwin && !named) return { ok: false, code: "likeness_not_allowed", tenantMessage: LIVE_FACE_UNNAMED_REFUSAL }
    return (await onCameraRefusal()) ?? decision
  }
  const face = await resolveLikenessOwnership(svc, {
    actorId: likenessId, tenantId: a.tenantId, speakerUserId: speakerUserId ?? null,
    use: "live_avatar_agent", context: { scriptClass: "model_generated", phase: "call", ...(a.context ?? {}) },
  })
  // A6 (wave 159 round Z, lane ZRA): a face that could not be READ is said as a read-unavailable refusal (the live session keeps
  // its turn silent and stays open); a face that is not allowed stays likeness_not_allowed (the session ends).
  if (!face.ok) return { ok: false, code: face.unreadable === "ownership" ? "voice_ownership_unreadable" : face.unreadable === "consent" ? "voice_consent_unverifiable" : "likeness_not_allowed", tenantMessage: face.tenantMessage }
  return (await onCameraRefusal()) ?? decision
}

/** Z16 (wave 159 round Z): the per-turn refusal when the session's face can no longer be named (its twin and voice profile are gone). */
const LIVE_FACE_UNNAMED_REFUSAL = "The live agent's face is no longer set up (its twin was removed), so the session stopped. Nothing more was spoken or charged."

/**
 * The voice half of decideLiveAgentSpeech (module-private): which voice, and may it speak. `speakerUserId` is the agent's users.id,
 * for the face; `sessionLikenessId` (Z16) is the face the portal door shows for this agent, read by the SAME twin read as the voice.
 */
async function decideLiveAgentVoice(
  svc: SupabaseClient<any, any, any>,
  a: { agentId: string | null; tenantId: string; voiceId?: string | null; context?: TwinUseContext; faceOfSessionTwin?: boolean },
): Promise<LiveAgentSpeechDecision & { speakerUserId?: string | null; sessionLikenessId?: string | null }> {
  if (!a.agentId) {
    // No agent behind it (the platform's own agent): a clone cannot be judged, so only a stock voice is presented — as an AI.
    return { ok: true, voiceId: a.voiceId ?? null, speaksThroughOurKey: liveAgentSpeaksThroughOurKey(a.voiceId), presentation: stockPresentation() }
  }
  const unreadable = (): LiveAgentSpeechDecision => ({ ok: false, code: "voice_ownership_unreadable", tenantMessage: "The live agent's voice couldn't be confirmed right now. Please try again in a moment." })
  const ag = (await svc.from("agents").select("id, user_id, voice_id").eq("id", a.agentId)) as Read
  if (ag.error) return unreadable()
  const agentRow = (ag.data ?? [])[0] as { user_id?: string | null; voice_id?: string | null } | undefined
  let voiceId: string | null | undefined = a.voiceId
  let sessionLikenessId: string | null = null
  if (voiceId === undefined || a.faceOfSessionTwin) {
    // The door's own order (app/api/did/agents/session): the default twin (look + voice), else the voice profile. Z16 reads the
    // face from the same rows, so the per-turn face is the one the door showed — and a caller-held voice is never overridden.
    const twin = (await svc.from("agent_avatar_assets").select("voice_id, did_avatar_id").eq("agent_id", a.agentId).eq("is_default", true)) as Read
    if (twin.error) return unreadable()
    if ((twin.data ?? []).length) {
      if (voiceId === undefined) voiceId = (twin.data ?? [])[0].voice_id ?? null
      sessionLikenessId = (twin.data ?? [])[0].did_avatar_id ?? null
    } else {
      const prof = (await svc.from("agent_voice_profiles").select("elevenlabs_voice_id, did_avatar_id").eq("agent_id", a.agentId)) as Read
      if (prof.error) return unreadable()
      if (voiceId === undefined) voiceId = (prof.data ?? [])[0]?.elevenlabs_voice_id ?? agentRow?.voice_id ?? null
      sessionLikenessId = (prof.data ?? [])[0]?.did_avatar_id ?? null
    }
  }
  const speaksThroughOurKey = liveAgentSpeaksThroughOurKey(voiceId)
  // A STOCK voice (a premade, or D-ID's default): no clone consent is needed for an eligible tenant — and it speaks as the
  // agent's AI assistant, never as the agent (DG-02). A website widget still needs a named site.
  if (!speaksThroughOurKey) {
    if (a.context?.channel === "website_embed" && !normalizeGrantDomain(a.context.domain)) {
      return { ok: false, code: "twin_grant_not_covering", tenantMessage: "A website widget names the website it is shown on; this one didn't, so the live agent did not start." }
    }
    return { ok: true, voiceId: voiceId ?? null, speaksThroughOurKey, presentation: stockPresentation(), speakerUserId: agentRow?.user_id ?? null, sessionLikenessId }
  }
  const speakerUserId = agentRow?.user_id ?? null
  const owned = await resolveVoiceOwnership(svc, { voiceId, speakerUserId, tenantId: a.tenantId })
  const d = chooseSpeechRoute({
    voice: owned, tenantId: a.tenantId, speakerUserId,
    elevenLabsKeyConfigured: !!(process.env.ELEVENLABS_API_KEY ?? "").trim(), didConfigured: true,
    use: "live_avatar_agent", context: { scriptClass: "model_generated", phase: "call", ...(a.context ?? {}) },
  })
  if (!d.ok) return { ok: false, code: d.code, tenantMessage: d.tenantMessage }
  return {
    ok: true, voiceId: voiceId ?? null, speaksThroughOurKey, speakerUserId, sessionLikenessId,
    presentation: { discloseAutomation: true, mayPresentAsAgent: true, persona: "agents_digital_twin", voiceLabel: "the agent's own voice (an AI digital twin, used with their permission)", disclosure: TWIN_DISCLOSURE },
  }
}

// ─── THE CLONED-VOICE GATE at the provider boundary (wave 158, lane 158G) ────────────────────────────────────────────

/** The permitted NEUTRAL voice: an ElevenLabs premade voice (Rachel, lib/video/assistant-options.ts) — nobody's clone. */
export const NEUTRAL_STOCK_VOICE_ID = "21m00Tcm4TlvDq8ikWAM"
/** How the neutral voice is described wherever it replaces a refused clone — never presented as the agent's own voice. */
export const NEUTRAL_STOCK_VOICE_LABEL = "a standard AI voice (not the agent's own voice)"

export type ClonedVoiceGateDecision =
  | {
      allowed: true; voiceId: string | null; kind: "none" | "stock" | "clone"
      /** Wave 159 (Y8): the ledger row that let a clone speak — its id, grant version and evidence fingerprint (null = none). */
      grant?: { rowId: string; version: string; evidenceSha256: string | null } | null
    }
  | { allowed: false; code: SpeechRefusalCode; tenantMessage: string; neutralVoiceId: string; neutralVoiceLabel: string }

/**
 * THE GATE every route that asks a provider to SPEAK in a voice reaches (wave 158, lane 158G) — the ElevenLabs paid voice door
 * (lib/voice/elevenlabs-tts.ts: buffered, timestamped and streaming legs, so briefs, podcasts, reels, presentation clips, voice
 * drops, mailers, the live assistant and previews), the phone (lib/voice/conversation-relay.ts gatedPhoneVoiceAttrs), and cached
 * narration (lib/video/reel-voiceover.ts). D-ID renders reach the same rule through chooseSpeechRoute.
 *
 * `direct: true` — the caller will speak the id through OUR ElevenLabs key. Then an id recorded nowhere here is REFUSED: every
 * tenant's clones live in that one account, so an unrecorded id could be anyone's clone (D-ID's integrated catalog, by
 * contrast, cannot find our clones without our key, which is why chooseSpeechRoute may let an unrecorded id through).
 * A refusal names the permitted neutral voice; the caller either speaks THAT, labelled as such, or holds — never the clone.
 */
export async function gateClonedVoice(
  svc: SupabaseClient<any, any, any>,
  a: { voiceId: string | null | undefined; tenantId: string | null; speakerUserId?: string | null; use: VoiceUseRequest; direct?: boolean; now?: Date; context?: TwinUseContext },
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
  const ineligible = decideCloneEligibility(owned, { tenantId: a.tenantId, speakerUserId: a.speakerUserId ?? null, use: a.use, now: a.now, context: a.context })
  if (ineligible) return refuse(ineligible.code, ineligible.tenantMessage)
  const g = owned.consentFacts?.grant ?? null
  return { allowed: true, voiceId, kind: "clone", grant: g ? { rowId: g.rowId, version: g.terms?.grantVersion ?? "pre-ledger", evidenceSha256: g.evidenceSha256 } : null }
}

// ─── THE TWIN GRANT CHECK — THE ONE INTERFACE EVERY RENDER, CALL AND PLAYBACK DOOR ASKS (wave 159, round Y, lane Y8 — DG-02) ─

/** How the output must present itself. Every twin or stock voice DISCLOSES that it is automated; only a clone or face its
 *  owner granted for this exact reach may speak AS the agent. A stock voice never does (it is "<agent>'s AI assistant"). */
export interface TwinPresentation {
  discloseAutomation: true
  mayPresentAsAgent: boolean
  persona: "agents_ai_assistant" | "agents_digital_twin"
  /** What the voice is called wherever it is named (never the agent's own voice for a stock voice). */
  voiceLabel: string
  /** The sentence the output opens with (phone / live) or shows beside the player (widget, page). */
  disclosure: string
}

export const STOCK_VOICE_DISCLOSURE = "You're speaking with an AI assistant, not a person."
export const TWIN_DISCLOSURE = "You're hearing an AI digital twin, made and used with this person's permission."

/** PURE. The presentation of a stock (licensed catalog) voice: discloses automation, never the agent. @proofSeam scripts/wave159-y8-guard.ts asserts that a stock voice discloses automation and never names the agent; decideLiveAgentSpeech and checkTwinGrant in this file are its only product callers. */
export function stockPresentation(): TwinPresentation {
  return { discloseAutomation: true, mayPresentAsAgent: false, persona: "agents_ai_assistant", voiceLabel: NEUTRAL_STOCK_VOICE_LABEL, disclosure: STOCK_VOICE_DISCLOSURE }
}

export interface TwinGrantRequest extends TwinUseContext {
  /** The tenant the output is FOR — the session's, or the job / embed row's. Never a request body. */
  tenantId: string | null
  /** users.id of the agent the output speaks or appears AS (agents.id and users.id are disjoint — CLAUDE.md §3). */
  speakerUserId?: string | null
  /** The voice asked for: a clone, a licensed stock voice, or none (the speaker's own clone is never substituted by omission). */
  voiceId?: string | null
  /** The face asked for: a D-ID avatar id (a public presenter, the tenant's avatar, or an agent's twin). */
  likenessId?: string | null
  /** WHAT FOR — the grant's purposes (contract.ts CLONED_VOICE_USES; DG02_PURPOSES groups them). A list = every one must be granted. */
  use: ClonedVoiceUse | readonly ClonedVoiceUse[]
  /** The caller will speak the voice through OUR ElevenLabs key (an unrecorded id is then refused). */
  direct?: boolean
  now?: Date
}

export type TwinGrantDecision =
  | {
      allowed: true
      voice: { kind: "none" | "stock" | "clone"; voiceId: string | null }
      likeness: { likenessId: string | null; evidence: string }
      /** The ledger row(s) that permitted the clone / face (null for stock and pre-ledger consents with no row). */
      grant: { rowId: string; version: string; evidenceSha256: string | null } | null
      presentation: TwinPresentation
      phase: TwinUsePhase | null
    }
  | {
      allowed: false
      code: SpeechRefusalCode
      tenantMessage: string
      /** The permitted fallback: a licensed stock voice, spoken AS an AI assistant (stockPresentation) — or hold. */
      neutralVoiceId: string
      neutralVoiceLabel: string
      presentation: TwinPresentation
      phase: TwinUsePhase | null
    }

/**
 * THE GRANT CHECK (DG-02). Every door that renders, calls with, or plays back a twin's voice or face asks this AT USE TIME —
 * never "it was allowed when it was queued". Composes the survivors, never a second gate: the voice through gateClonedVoice
 * (ownership → license → the person's own live consent → uses → provider attestation → the grant's reach), the face through
 * resolveLikenessOwnership (tenant → ready → agent still active → its grant's reach). A licensed stock voice needs no clone
 * consent — only a resolved tenant — and is presented as an AI assistant, never as the agent. A refusal names the permitted
 * neutral stock voice; the caller speaks THAT (labelled) or holds — never the refused clone, never the refused face.
 * @proofSeam scripts/wave159-y8-guard.ts drives checkTwinGrant through its callers (gatedPhoneVoiceAttrs, renderVoiceDrop, decideLiveAgentSpeech) and directly for the widget / playback shapes Y7A and Y1B call.
 */
export async function checkTwinGrant(svc: SupabaseClient<any, any, any>, req: TwinGrantRequest): Promise<TwinGrantDecision> {
  const phase = req.phase ?? null
  const refuse = (code: SpeechRefusalCode, tenantMessage: string): TwinGrantDecision =>
    ({ allowed: false, code, tenantMessage, neutralVoiceId: NEUTRAL_STOCK_VOICE_ID, neutralVoiceLabel: NEUTRAL_STOCK_VOICE_LABEL, presentation: stockPresentation(), phase })
  // ELIGIBLE TENANT: the stock catalog is licensed to the PLATFORM for its tenants — an output with no resolved tenant is
  // nobody's, and is refused (fail closed), stock voice included.
  if (!req.tenantId) return refuse("twin_tenant_unresolved", "We couldn't tell which account this is for, so nothing was rendered, played or charged.")
  if (req.channel === "website_embed" && !normalizeGrantDomain(req.domain)) {
    return refuse("twin_grant_not_covering", "A website widget names the website it is shown on; this one didn't, so nothing was shown or charged.")
  }
  const context: TwinUseContext = { channel: req.channel ?? null, domain: req.domain ?? null, recipientClass: req.recipientClass ?? null, scriptClass: req.scriptClass ?? null, phase }
  const voice = await gateClonedVoice(svc, { voiceId: req.voiceId, tenantId: req.tenantId, speakerUserId: req.speakerUserId ?? null, use: req.use, direct: req.direct, now: req.now, context })
  if (!voice.allowed) return { ...refuse(voice.code, voice.tenantMessage) }
  let likeness: { likenessId: string | null; evidence: string } = { likenessId: null, evidence: "no face" }
  let faceGranted = false
  if ((req.likenessId ?? "").trim()) {
    const face = await resolveLikenessOwnership(svc, { actorId: String(req.likenessId), tenantId: req.tenantId, speakerUserId: req.speakerUserId ?? null, use: req.use, context, now: req.now })
    if (!face.ok) return refuse("likeness_not_allowed", face.tenantMessage)
    likeness = { likenessId: String(req.likenessId).trim(), evidence: face.evidence }
    faceGranted = /^twin grant /.test(face.evidence) || face.evidence === "the tenant's own ready avatar"
  }
  const isClone = voice.kind === "clone"
  const presentation: TwinPresentation = isClone
    ? { discloseAutomation: true, mayPresentAsAgent: likeness.likenessId === null || faceGranted, persona: "agents_digital_twin", voiceLabel: "the agent's own voice (an AI digital twin, used with their permission)", disclosure: TWIN_DISCLOSURE }
    : stockPresentation()
  return { allowed: true, voice: { kind: voice.kind, voiceId: voice.voiceId }, likeness, grant: voice.grant ?? null, presentation, phase }
}

// ─── A STOCK VOICE NEVER SPOOFS THE AGENT (wave 159, Y8 — DG-02) ─────────────────────────────────────────────────────────

/**
 * PURE. Does this line present a stock-voiced assistant AS the agent — a first-person claim to be the named agent, or a denial
 * of being an AI? The detector the live / phone / widget prompts are held to; a positive control lives in the guard.
 * "You are the agent's AI assistant" (a possessive) is NOT a claim to be the agent — the honesty lines themselves say it.
 * @proofSeam scripts/wave159-y8-guard.ts asserts the agent-impersonation test directly on specimen scripts; honestPromptForVoice is its only product caller.
 */
export function presentsAsAgent(text: string, agentName: string | null | undefined): boolean {
  const t = ` ${String(text ?? "").toLowerCase().replace(/[’']/g, "'")} `
  const denies = /\b(i'?m|i am) (not|never) (an? )?(ai|bot|robot|automated|virtual)\b|\bnever (say|admit|reveal|mention) (that )?you('| a)re an? (ai|bot)\b|\bnever refer to yourself as an? ai\b|\byou are (speaking )?as the agent\b(?!')|\byou are the agent\b(?!')|\byou are not an ai\b/.test(t)
  const name = String(agentName ?? "").trim().toLowerCase()
  const first = name.split(/\s+/)[0] ?? ""
  const claims = !!name && [name, first].filter((n) => n.length >= 2).some((n) =>
    new RegExp(`\\b(i'?m|i am|this is|my name is|it'?s)\\s+${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b(?!'s)(?!\\s*'s)`).test(t))
  return denies || claims
}

/** The honest lines a stock-voiced assistant is given in place of any "you ARE the agent / never say you are an AI" rule. */
export function stockVoiceHonestyLines(agentName: string | null | undefined): string {
  const who = String(agentName ?? "").trim() || "the agent"
  return [
    `You are ${who}'s AI assistant, speaking in a standard AI voice — not ${who}'s own voice.`,
    `If asked, say plainly that you are an AI assistant working for ${who}. Never claim to be ${who}, and never deny being an AI.`,
    `Open the conversation by saying you are ${who}'s AI assistant.`,
  ].join("\n")
}

/**
 * PURE. A live / chat / phone system prompt made honest for a STOCK voice: every line that tells the model to deny being an AI or
 * to BE the agent is removed (the platform agent's precedent, app/api/did/custom-llm PLATFORM_SPOKEN_DELIVERY, drops rule 3), and
 * the honesty lines are added. A granted clone's prompt is returned unchanged (its disclosure is the owner-held decision).
 */
export function honestPromptForVoice(prompt: string, a: { mayPresentAsAgent: boolean; agentName?: string | null }): string {
  if (a.mayPresentAsAgent) return prompt
  const kept = prompt.split("\n").filter((line) => !presentsAsAgent(line, null))
  return `${kept.join("\n")}\n\n${stockVoiceHonestyLines(a.agentName)}`
}

// ─── WAVE 159 (lane ZD2 — gate Z15): ONE receipt plan per avatar path ────────────────────────────────────────────────

/**
 * The three ways an agent's twin speaks — each leaves its OWN receipt, and the voice is billed once at most:
 *   did_personal_video     — a one-to-one avatar video (lib/did/index.ts, `video.did.render`). The route (chooseSpeechRoute)
 *                            decides the voice: integrated / cached audio → no separate voice charge; an IVC clone through our
 *                            key → ONE ElevenLabs charge booked by D-ID's render (voice_tts_via_did); a hosted narration file →
 *                            ONE direct ElevenLabs synthesis (voice.tts.synthesize) and the render reuses it.
 *   slide_narrated_chapter — a presentation chapter (section-narration-orchestrator): with an avatar the avatar CARRIES the
 *                            speech ("ONE VOICE, NOT TWO" — no separate synthesis); voice-only → one cached synthesis
 *                            (voice.tts.synthesize, the brokerage/voice/script-hash cache) and the slide composition plays it.
 *   live_avatar_did_agent  — a live D-ID Agent session (`live_avatar_sessions` meter); a clone through our key books each spoken
 *                            reply once (voice.live_agent.speak); a premade voice is D-ID's own and books no voice charge.
 *   live_avatar_simli      — the Simli face backup (video.simli_session.open + streaming minutes); Simli is a FACE only, so the
 *                            reply is synthesized once by our own voice door (voice.tts.synthesize) — never also booked as a
 *                            D-ID turn (custom-llm `speech_leg: "self_tts"`, wave 159M).
 * PURE. The voice-source label is vendor-neutral (Settings never names a vendor).
 */
export type AvatarSpeechPath = "did_personal_video" | "slide_narrated_chapter" | "live_avatar_did_agent" | "live_avatar_simli"

export interface SpeechReceipt {
  /** The receipt's action key, exactly as the booking door writes it. */
  action: string
  vendor: "did" | "elevenlabs" | "simli"
  what: string
}

export interface SpeechReceiptPlan {
  path: AvatarSpeechPath
  receipts: SpeechReceipt[]
  /** Who produces the speech. */
  voiceProvider: "video_provider_builtin" | "elevenlabs_via_video_provider" | "elevenlabs_direct" | "reused_narration"
  /** Separately billed voice charges for ONE render / ONE spoken turn — never more than one. */
  voiceCharges: number
  /** For Settings: where the voice comes from, in plain words — no vendor name. */
  voiceSourceLabel: string
  why: string
}

const R_DID_RENDER: SpeechReceipt = { action: "video.did.render", vendor: "did", what: "the avatar video render" }
const R_EL_VIA_DID: SpeechReceipt = { action: "video.did.render", vendor: "elevenlabs", what: "the voice characters D-ID spoke with our key (voice_tts_via_did, on the render's receipt)" }
const R_TTS: SpeechReceipt = { action: "voice.tts.synthesize", vendor: "elevenlabs", what: "one narration synthesis (cached by voice and script)" }
const R_LIVE_SPEAK: SpeechReceipt = { action: "voice.live_agent.speak", vendor: "elevenlabs", what: "the spoken reply's characters, once per turn" }
const R_SIMLI: SpeechReceipt = { action: "video.simli_session.open", vendor: "simli", what: "the live face session (streaming minutes)" }

/** @proofSeam scripts/wave159-zd2-guard.ts (wave 159 round Z) drives speechReceiptPlan directly on fixture inputs. Production callers
 *  (round QZ, lane QK): lib/did/index.ts generateVideo (personal video and presentation chapter), lib/did/live-session-metering.ts
 *  bookLiveAgentSpokenReply (live D-ID turn), lib/providers/simli/client.ts mintSimliSessionToken (live backup face), and
 *  voiceSourceRows in this file (Settings). */
export function speechReceiptPlan(path: AvatarSpeechPath, a: { route?: SpeechRoute | null; ownVoice?: boolean; avatar?: boolean; cachedNarration?: boolean } = {}): SpeechReceiptPlan {
  const own = a.ownVoice === true
  if (path === "did_personal_video") {
    const route: SpeechRoute = a.route ?? (own ? "did_external_key" : "did_integrated")
    if (route === "did_integrated") return { path, receipts: [R_DID_RENDER], voiceProvider: "video_provider_builtin", voiceCharges: 0, voiceSourceLabel: "A standard voice built into the video — speech is included in the render, with no separate voice charge", why: "speech is bundled in the render — no ElevenLabs charge is booked" }
    if (route === "cached_audio_then_did") return { path, receipts: [R_DID_RENDER], voiceProvider: "reused_narration", voiceCharges: 0, voiceSourceLabel: "Your own voice, from narration already recorded for this script — reused, not bought again", why: "the narration was already bought — the render reuses it" }
    if (route === "standalone_tts_then_did") return { path, receipts: [R_TTS, R_DID_RENDER], voiceProvider: "elevenlabs_direct", voiceCharges: 1, voiceSourceLabel: "Your own voice, recorded once as a narration file and then given to the video", why: "one direct synthesis; the render reuses the file" }
    return { path, receipts: [R_DID_RENDER, R_EL_VIA_DID], voiceProvider: "elevenlabs_via_video_provider", voiceCharges: 1, voiceSourceLabel: "Your own voice, spoken inside the video render — one voice charge, on the render", why: "the clone is spoken by the video provider with our key — booked once, on the render's receipt; we never synthesize it ourselves too" }
  }
  if (path === "slide_narrated_chapter") {
    if (a.avatar) {
      const inner = speechReceiptPlan("did_personal_video", { route: a.route ?? (own ? "did_external_key" : "did_integrated"), ownVoice: own })
      return { ...inner, path, why: `the chapter's avatar carries the speech (one voice, not two) — ${inner.why}` }
    }
    if (a.cachedNarration) return { path, receipts: [], voiceProvider: "reused_narration", voiceCharges: 0, voiceSourceLabel: "Your chapter narration, already recorded for this script — reused", why: "the (voice, script) narration cache already holds it — nothing is bought" }
    return { path, receipts: [R_TTS], voiceProvider: "elevenlabs_direct", voiceCharges: 1, voiceSourceLabel: own ? "Your own voice, recorded once for each chapter's script and played over the slides" : "A standard voice, recorded once for each chapter's script and played over the slides", why: "voice-only chapter: one cached synthesis; the slide composition plays it (no avatar render)" }
  }
  if (path === "live_avatar_did_agent") {
    return own
      ? { path, receipts: [R_LIVE_SPEAK], voiceProvider: "elevenlabs_via_video_provider", voiceCharges: 1, voiceSourceLabel: "Your own voice, spoken live by your twin — each reply counted once", why: "the live agent speaks the clone through our key — each spoken reply booked once (voice.live_agent.speak); the session itself is metered as live_avatar_sessions" }
      : { path, receipts: [], voiceProvider: "video_provider_builtin", voiceCharges: 0, voiceSourceLabel: "A standard voice built into the live conversation — included, with no separate voice charge; it says it is an AI assistant", why: "a premade voice is the live provider's own — no voice charge; the session is metered as live_avatar_sessions" }
  }
  return { path, receipts: [R_SIMLI, R_TTS], voiceProvider: "elevenlabs_direct", voiceCharges: 1, voiceSourceLabel: own ? "Your own voice, recorded for each reply while the backup face is on — each reply counted once" : "A standard voice, recorded for each reply while the backup face is on — each reply counted once", why: "the backup face carries no voice — our own voice door synthesizes each reply once; the D-ID turn booking is skipped on this leg" }
}

/**
 * WAVE 159 round QZ (lane QK — gates Z15 / QZ25): THE PLAN IS WHAT THE BOOKING DOOR WRITES. speechReceiptPlan had no production
 * caller (round-Z inventory): each door booked from its own local reasoning and nothing tied the receipt to the path. Now every
 * avatar booking door computes the plan for its path, stamps it on the receipt it writes (stampSpeechPlan), and books a second
 * voice row ONLY when the plan names it (planBooks) — so a personal video, a presentation chapter, a live D-ID turn and a live
 * backup-face turn each leave a receipt that says which path it was, and the voice is never booked twice.
 */
/** PURE. The path a D-ID render speaks for, from the use its voice is spoken under: a presentation chapter is `presentation_clips`. */
export function avatarRenderPath(use: ClonedVoiceUse | null | undefined): Extract<AvatarSpeechPath, "did_personal_video" | "slide_narrated_chapter"> {
  return use === "presentation_clips" ? "slide_narrated_chapter" : "did_personal_video"
}
/** PURE. The fields a booking door writes on its receipt for ONE plan (metadata/detail) — the path and every receipt it plans. */
export function stampSpeechPlan(plan: SpeechReceiptPlan): { avatar_path: AvatarSpeechPath; speech_plan: { receipts: string[]; voice_provider: SpeechReceiptPlan["voiceProvider"]; voice_charges: number } } {
  return { avatar_path: plan.path, speech_plan: { receipts: plan.receipts.map((r) => `${r.action}:${r.vendor}`), voice_provider: plan.voiceProvider, voice_charges: plan.voiceCharges } }
}
/** PURE. Does the plan name a receipt of THIS action for THIS vendor? A booking door books a row only when it does. */
export function planBooks(plan: SpeechReceiptPlan, action: string, vendor: SpeechReceipt["vendor"]): boolean {
  return plan.receipts.some((r) => r.action === action && r.vendor === vendor)
}

/** PURE. The Settings rows: where the twin's voice comes from on each path, for this agent's state — no vendor names. */
export function voiceSourceRows(a: { ownVoice: boolean; backupFaceOn: boolean }): Array<{ key: AvatarSpeechPath; title: string; label: string }> {
  const rows: Array<{ key: AvatarSpeechPath; title: string; label: string }> = [
    { key: "did_personal_video", title: "Personal videos", label: speechReceiptPlan("did_personal_video", { ownVoice: a.ownVoice }).voiceSourceLabel },
    { key: "slide_narrated_chapter", title: "Presentation chapters", label: speechReceiptPlan("slide_narrated_chapter", { ownVoice: a.ownVoice, avatar: false }).voiceSourceLabel },
    { key: "live_avatar_did_agent", title: "Live conversations", label: speechReceiptPlan("live_avatar_did_agent", { ownVoice: a.ownVoice }).voiceSourceLabel },
  ]
  if (a.backupFaceOn) rows.push({ key: "live_avatar_simli", title: "Live conversations on the backup face", label: speechReceiptPlan("live_avatar_simli", { ownVoice: a.ownVoice }).voiceSourceLabel })
  return rows
}

/** PURE (wave 159, lane R4). The one sentence above the Settings rows: which voice the twin uses NOW, and why. It reads the
 *  same facts as the rows (a clone counts only with a LIVE recorded consent), so the list and the sentence cannot disagree.
 *  `null` = the twins could not be read — said as such, never rendered as "no clone". */
export function twinVoiceNow(
  twins: ReadonlyArray<{ voiceId: string | null; voiceConsent?: string; voiceConsentRecord?: { confirmedAt: string | null } }> | null,
): { ownVoice: boolean; label: string } {
  if (twins === null) return { ownVoice: false, label: "Your twins could not be checked right now, so every path below uses a stock voice until they can." }
  const clones = twins.filter((t) => liveAgentSpeaksThroughOurKey(t.voiceId))
  const live = clones.find((t) => t.voiceConsent === "live")
  if (live) {
    const at = live.voiceConsentRecord?.confirmedAt ? new Date(live.voiceConsentRecord.confirmedAt) : null
    const when = at && !Number.isNaN(at.getTime()) ? at.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : null
    return { ownVoice: true, label: when ? `Your cloned voice — your spoken consent was recorded ${when}.` : "Your cloned voice — your spoken consent is on file." }
  }
  if (clones.some((t) => t.voiceConsent === "unknown")) return { ownVoice: false, label: "A stock voice for now — your recorded consent could not be checked, so your clone stays off until it can be." }
  if (clones.length > 0) return { ownVoice: false, label: "A stock voice for now — your cloned voice stays off until you record your spoken consent." }
  return { ownVoice: false, label: "A stock voice — you have no cloned voice yet." }
}
