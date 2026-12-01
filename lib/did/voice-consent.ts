// lib/did/voice-consent.ts — THE RECORDED, REVOCABLE CONSENT BEHIND A CLONED VOICE (wave 157, lane 157G; table m1125).
//
// The ONE reader and writer of agent_voice_consents. Callers gate first (the session) and hand in the service client.
//   readVoiceConsent      ← lib/did/speech-route.ts resolveVoiceOwnership (every D-ID render / live-agent turn)
//   readVoiceConsentRecords ← app/actions/twin-studio.ts listMyTwins (the twin card's consent status: when, by whom, door,
//                           wording approval, who withdrew)
//   recordVoiceConsent    ← app/api/elevenlabs/voice-clone/route.ts (enrollment), confirmMyVoiceConsent (one-step confirm)
//   withdrawVoiceConsent  ← withdrawMyVoiceConsent (revocation — honoured by the very next render / turn, which reads again)
//
// FAIL CLOSED: a refused read is `unreadable`, and the speech route refuses on it — "nobody could check" never renders as
// "consented" (CLAUDE.md §4). Columns per supabase/migrations/m1125 (applied live 2026-11-30).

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
 * THE CONSENT'S OWN STATUS SURFACE (wave 157, lane 157X3). readVoiceConsent answers "may this voice speak"; a person looking at
 * their voice in Twin Studio is also owed the record behind that answer: WHEN it was confirmed, BY WHOM, from WHICH door
 * (`source` — the enrollment form or the one-step confirm), whether the wording they agreed to is the APPROVED one
 * (`wording_status` — counsel's text is still pending), which agent it was recorded FOR, and — for a withdrawal — who withdrew it.
 * Every column m1125 writes is read here, by name. "By whom" is told relative to the viewer ("you" / "someone else on your
 * account"); no other person's id or name leaves the server.
 */
export type VoiceConsentRecord = {
  state: "live" | "revoked" | "missing"
  /** consented_at of the live row (or of the latest withdrawn one when none is live). */
  confirmedAt: string | null
  confirmedBy: "you" | "someone_else" | null
  source: "enrollment" | "confirmation" | null
  /** wording_status === 'approved'. false while counsel's wording is pending — the card says so. */
  wordingApproved: boolean | null
  /** agent_id on the row matches the twin's agent; null when the row names no agent or there is no row. */
  forThisAgent: boolean | null
  revokedAt: string | null
  revokedBy: "you" | "someone_else" | null
}

type ConsentRow = {
  elevenlabs_voice_id: string
  agent_id: string | null
  consent_version: string
  wording_status: string
  consented_by_user_id: string
  consented_at: string
  source: string
  revoked_at: string | null
  revoked_by_user_id: string | null
}

/** PURE. Fold one voice's consent rows into what its owner is shown. The live row wins; else the most recently withdrawn. */
function describeVoiceConsent(rows: ConsentRow[], viewer: { userId: string; agentId: string | null }): VoiceConsentRecord {
  const who = (id: string | null): "you" | "someone_else" | null => (id ? (id === viewer.userId ? "you" : "someone_else") : null)
  const live = rows.find((r) => !r.revoked_at)
  const latestRevoked = [...rows].filter((r) => r.revoked_at).sort((a, b) => String(b.revoked_at).localeCompare(String(a.revoked_at)))[0]
  const r = live ?? latestRevoked
  if (!r) return { state: "missing", confirmedAt: null, confirmedBy: null, source: null, wordingApproved: null, forThisAgent: null, revokedAt: null, revokedBy: null }
  return {
    state: live ? "live" : "revoked",
    confirmedAt: r.consented_at ?? null,
    confirmedBy: who(r.consented_by_user_id),
    source: r.source === "enrollment" || r.source === "confirmation" ? r.source : null,
    wordingApproved: r.wording_status === "approved",
    forThisAgent: r.agent_id && viewer.agentId ? r.agent_id === viewer.agentId : null,
    revokedAt: live ? null : r.revoked_at,
    revokedBy: live ? null : who(r.revoked_by_user_id),
  }
}

/**
 * The status records for the given voices, in the caller's (session) tenant. null = the read was refused — the caller shows
 * "can't be read right now", never "consented" (fail closed, as readVoiceConsent).
 */
export async function readVoiceConsentRecords(svc: Svc, a: { brokerageId: string; voiceIds: string[]; viewerUserId: string; viewerAgentId: string | null }): Promise<Map<string, VoiceConsentRecord> | null> {
  const out = new Map<string, VoiceConsentRecord>()
  if (!a.voiceIds.length) return out
  const { data, error } = await svc
    .from("agent_voice_consents")
    .select("elevenlabs_voice_id, agent_id, consent_version, wording_status, consented_by_user_id, consented_at, source, revoked_at, revoked_by_user_id")
    .eq("brokerage_id", a.brokerageId)
    .in("elevenlabs_voice_id", a.voiceIds)
  if (error) return null
  const rows = (data ?? []) as ConsentRow[]
  for (const v of a.voiceIds) {
    out.set(v, describeVoiceConsent(rows.filter((r) => r.elevenlabs_voice_id === v), { userId: a.viewerUserId, agentId: a.viewerAgentId }))
  }
  return out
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
