// lib/did/voice-consent.ts — THE RECORDED, REVOCABLE CONSENT BEHIND A CLONED VOICE (wave 157, lane 157G; table m1125).
//
// The ONE reader and writer of agent_voice_consents. Callers gate first (the session) and hand in the service client.
//   readVoiceConsent      ← lib/did/speech-route.ts resolveVoiceOwnership (every D-ID render / live-agent turn), listMyTwins
//   recordVoiceConsent    ← app/api/elevenlabs/voice-clone/route.ts (enrollment), confirmMyVoiceConsent (one-step confirm)
//   withdrawVoiceConsent  ← withdrawMyVoiceConsent (revocation — honoured by the very next render / turn, which reads again)
//
// FAIL CLOSED: a refused read is `unreadable`, and the speech route refuses on it — "nobody could check" never renders as
// "consented" (CLAUDE.md §4). Columns per supabase/migrations/m1125 (not yet in scripts/schema-snapshot.ts — the
// integrator regenerates it once the migration is applied).

import type { SupabaseClient } from "@supabase/supabase-js"
import { VOICE_CONSENT_WORDING, voiceConsentWordingStatus } from "./contract"

type Svc = SupabaseClient<any, any, any>

export type VoiceConsentState = "live" | "revoked" | "missing" | "unreadable"

export async function readVoiceConsent(svc: Svc, voiceId: string): Promise<{ state: VoiceConsentState; version?: string; detail?: string }> {
  const { data, error } = await svc
    .from("agent_voice_consents")
    .select("id, consent_version, revoked_at")
    .eq("elevenlabs_voice_id", voiceId)
  if (error) return { state: "unreadable", detail: error.message }
  const rows = (data ?? []) as Array<{ consent_version: string; revoked_at: string | null }>
  const live = rows.find((r) => !r.revoked_at)
  if (live) return { state: "live", version: live.consent_version }
  return { state: rows.length ? "revoked" : "missing" }
}

/**
 * Record a consent for ONE voice. The version must be the wording the person was actually shown (the current one) —
 * an unknown or stale version is refused, never stored as if it were. Idempotent: a voice that already has a live
 * consent returns ok without a second row (the m1125 partial unique index would refuse one anyway).
 */
export async function recordVoiceConsent(svc: Svc, a: {
  brokerageId: string
  agentId: string | null
  voiceId: string
  consentedByUserId: string
  version: string
  source: "enrollment" | "confirmation"
}): Promise<{ ok: true; alreadyLive: boolean } | { ok: false; error: string }> {
  if (a.version !== VOICE_CONSENT_WORDING.version) {
    return { ok: false, error: "That consent wording is out of date — reload the page and confirm again." }
  }
  const existing = await readVoiceConsent(svc, a.voiceId)
  if (existing.state === "unreadable") return { ok: false, error: "Voice consent can't be recorded right now — please try again shortly." }
  if (existing.state === "live") return { ok: true, alreadyLive: true }
  const { data, error } = await svc.from("agent_voice_consents").insert({
    brokerage_id: a.brokerageId,
    agent_id: a.agentId,
    elevenlabs_voice_id: a.voiceId,
    consent_version: a.version,
    wording_status: voiceConsentWordingStatus(),
    consented_by_user_id: a.consentedByUserId,
    source: a.source,
  }).select("id")
  if (error) return { ok: false, error: "Voice consent can't be recorded right now — please try again shortly." }
  if (!data?.length) return { ok: false, error: "Voice consent was not recorded." }
  return { ok: true, alreadyLive: false }
}

/** Withdraw every live consent for this voice. Counts what it changed: 0 rows means there was nothing live to withdraw. */
export async function withdrawVoiceConsent(svc: Svc, a: { brokerageId: string; voiceId: string; revokedByUserId: string }): Promise<{ ok: true; withdrawn: number } | { ok: false; error: string }> {
  const { data, error } = await svc
    .from("agent_voice_consents")
    .update({ revoked_at: new Date().toISOString(), revoked_by_user_id: a.revokedByUserId })
    .eq("elevenlabs_voice_id", a.voiceId)
    .eq("brokerage_id", a.brokerageId)
    .is("revoked_at", null)
    .select("id")
  if (error) return { ok: false, error: "Your voice consent could not be withdrawn right now — please try again shortly." }
  return { ok: true, withdrawn: (data ?? []).length }
}
