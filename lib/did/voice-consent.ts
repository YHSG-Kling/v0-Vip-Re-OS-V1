// lib/did/voice-consent.ts — THE RECORDED, REVOCABLE CONSENT BEHIND A CLONED VOICE (wave 157, lane 157G; table m1125).
//
// The ONE reader and writer of agent_voice_consents. Callers gate first (the session) and hand in the service client.
//   readVoiceConsent      ← lib/did/speech-route.ts resolveVoiceOwnership (every D-ID render / live-agent turn) and, wave 158,
//                           gateClonedVoice (the ElevenLabs paid voice door, the phone answer routes, cached narration)
//   readVoiceConsentRecords ← app/actions/twin-studio.ts listMyTwins (the twin card's consent status: when, by whom, door,
//                           wording approval, who withdrew) and, wave 158, app/actions/phone-provisioning.ts
//                           getIsaVoiceConsentStatus (the phone-settings consent card) — the gate's scope rule, consentRowInScope
//   recordVoiceConsent    ← app/api/elevenlabs/voice-clone/route.ts (enrollment), confirmMyVoiceConsent (one-step confirm)
//   withdrawVoiceConsent  ← revokeClonedVoiceEverywhere (wave 158) ← withdrawMyVoiceConsent: the consent row, the narration
//                           cache, the provider-side voice (a task when no verified deletion call is wired), stamped as reach
//
// FAIL CLOSED: a refused read is `unreadable`, and the speech route refuses on it — "nobody could check" never renders as
// "consented" (CLAUDE.md §4). Columns per supabase/migrations/m1125 (applied live 2026-11-30) and, wave 158, m1261 (WRITTEN,
// not applied — readConsentRows reads its columns by name and treats only "undefined column" as "not applied yet").

import type { SupabaseClient } from "@supabase/supabase-js"
import {
  VOICE_CONSENT_WORDING, voiceConsentWordingStatus, grantedVoiceUses, providerRequirementFor, providerStatementFor,
  CLONED_VOICE_USES, LEGACY_CONSENT_USES, DELEGATED_PVC_REFUSAL, type ClonedVoiceUse, type ProviderChallengeKind,
} from "./contract"

type Svc = SupabaseClient<any, any, any>

/** `expired` (wave 158, lane 158G): the live row's expires_at has passed — it no longer lets the voice speak. */
export type VoiceConsentState = "live" | "revoked" | "missing" | "unreadable" | "expired"

/**
 * THE FACTS ON THE LIVE CONSENT the gate judges (wave 158, lane 158G; columns m1261). Read by name (readConsentRows), so a row
 * written before m1261 (no provider columns) still reads — its uses are the legacy reading (contract.ts LEGACY_CONSENT_USES)
 * and its provider attestation is the IVC attestation it stated (contract.ts VOICE_CLONE_PROVIDER_REQUIREMENTS, product ivc).
 */
export interface VoiceConsentFacts {
  brokerageId: string | null
  agentId: string | null
  voiceOwnerUserId: string | null
  consentedByUserId: string | null
  allowedUses: ClonedVoiceUse[]
  expiresAt: string | null
  provider: "did" | "elevenlabs" | null
  providerProduct: string | null
  challengeKind: ProviderChallengeKind | null
  challengeVersion: string | null
  providerVerificationStatus: "verified" | "failed" | "pending" | "not_applicable" | null
  providerVerifiedVoiceId: string | null
  cloneAccount: "voice_owner_own_account" | "platform_account" | null
  /** true when the row predates m1261 (no provider columns written). */
  legacy: boolean
}

/**
 * THE ONE SCOPE RULE (wave 158, lane 158G — W157 §9 #15). A consent row counts for a tenant only when its brokerage_id IS that
 * tenant. The gate (readVoiceConsent, called with the render's / call's tenant) and the status card (readVoiceConsentRecords,
 * the session's tenant) both apply THIS predicate, so the card can no longer say "missing" while a render in the same tenant
 * speaks, or the reverse. A null tenant matches nothing (fail closed).
 * @proofSeam scripts/wave158-g-guard.ts calls consentRowInScope directly on fixture inputs; production caller in this file: readVoiceConsent, readVoiceConsentRecords, recordVoiceConsent.
 */
export function consentRowInScope(row: { brokerage_id?: unknown }, brokerageId: string | null | undefined): boolean {
  return typeof brokerageId === "string" && brokerageId.length > 0 && row.brokerage_id === brokerageId
}

function factsOf(r: Record<string, any>): VoiceConsentFacts {
  return {
    brokerageId: r.brokerage_id ?? null,
    agentId: r.agent_id ?? null,
    voiceOwnerUserId: r.voice_owner_user_id ?? null,
    consentedByUserId: r.consented_by_user_id ?? null,
    allowedUses: grantedVoiceUses(r.allowed_uses),
    expiresAt: r.expires_at ?? null,
    provider: r.provider === "did" || r.provider === "elevenlabs" ? r.provider : null,
    providerProduct: r.provider_product ?? null,
    challengeKind: r.challenge_kind ?? null,
    challengeVersion: r.challenge_version ?? null,
    providerVerificationStatus: r.provider_verification_status ?? null,
    providerVerifiedVoiceId: r.provider_verified_voice_id ?? null,
    cloneAccount: r.clone_account === "voice_owner_own_account" || r.clone_account === "platform_account" ? r.clone_account : null,
    legacy: r.provider === undefined || r.provider === null,
  }
}

/**
 * THE ONE READ of agent_voice_consents (wave 158). Every column is NAMED (CLAUDE.md §2: a status read by name, never `*`).
 * Two named reads, because m1261 is WRITTEN, not applied: the m1125 columns must read (a refusal → the caller fails closed),
 * and the m1261 columns are merged on when they exist. ONLY Postgres' "undefined column" refusal (42703 — the migration is
 * not applied yet) is read as "no wave-158 facts", which makes every row legacy; any other refusal of that second read is
 * returned as the error, so "unreadable" can never pass as "legacy".
 */
async function readConsentRows(
  svc: Svc, by: { voiceId: string } | { brokerageId: string; voiceIds: string[] },
): Promise<{ rows: Array<Record<string, any>>; error: string | null }> {
  const base = svc.from("agent_voice_consents")
    .select("id, brokerage_id, agent_id, elevenlabs_voice_id, consent_version, wording_status, consented_by_user_id, consented_at, source, revoked_at, revoked_by_user_id")
  const { data, error } = "voiceId" in by
    ? await base.eq("elevenlabs_voice_id", by.voiceId)
    : await base.eq("brokerage_id", by.brokerageId).in("elevenlabs_voice_id", by.voiceIds)
  if (error) return { rows: [], error: error.message }
  const rows = ((data ?? []) as Array<Record<string, any>>).map((r) => ({ ...r }))
  const ids = rows.map((r) => r.id).filter((x) => typeof x === "string")
  if (!ids.length) return { rows, error: null }
  const extra = await svc.from("agent_voice_consents")
    .select("id, voice_owner_user_id, allowed_uses, expires_at, provider, provider_product, challenge_kind, challenge_version, provider_verification_status, provider_verified_voice_id, clone_account")
    .in("id", ids)
  if (extra.error) {
    const e = extra.error as { code?: string; message?: string }
    if (e.code === "42703" || /column .* does not exist/i.test(e.message ?? "")) return { rows, error: null }
    return { rows: [], error: e.message ?? "consent facts unreadable" }
  }
  const byId = new Map(((extra.data ?? []) as Array<Record<string, any>>).map((r) => [r.id, r]))
  return { rows: rows.map((r) => ({ ...r, ...(byId.get(r.id) ?? {}) })), error: null }
}

/**
 * May this voice speak — the recorded consent. `scope.brokerageId` (wave 158): the tenant the speech is FOR (the session's,
 * or the job row's — never a body); when given, only that tenant's rows count (consentRowInScope). A caller that omits the
 * scope keeps the pre-158 voice-only read. `scope.now` is the instant expiry is judged at (defaults to the real clock).
 */
export async function readVoiceConsent(
  svc: Svc, voiceId: string, scope?: { brokerageId?: string | null; now?: Date },
): Promise<{ state: VoiceConsentState; version?: string; detail?: string; facts?: VoiceConsentFacts }> {
  const read = await readConsentRows(svc, { voiceId })
  if (read.error) return { state: "unreadable", detail: read.error }
  let rows = read.rows
  if (scope && "brokerageId" in scope) rows = rows.filter((r) => consentRowInScope(r, scope.brokerageId))
  const live = rows.find((r) => !r.revoked_at)
  if (live) {
    const facts = factsOf(live)
    const now = (scope?.now ?? new Date()).getTime()
    if (facts.expiresAt && Date.parse(facts.expiresAt) <= now) return { state: "expired", version: live.consent_version, facts }
    return { state: "live", version: live.consent_version, facts }
  }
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
  /** `expired` (wave 158): the live row's expires_at has passed — judged by the same rule as the gate. */
  state: "live" | "revoked" | "missing" | "expired"
  /** Wave 158: the uses granted (the legacy reading for a pre-158 row), when there is a row. */
  allowedUses?: ClonedVoiceUse[]
  expiresAt?: string | null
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
  brokerage_id?: string | null
  allowed_uses?: unknown
  expires_at?: string | null
}

/** PURE. Fold one voice's consent rows into what its owner is shown. The live row wins; else the most recently withdrawn. */
function describeVoiceConsent(rows: ConsentRow[], viewer: { userId: string; agentId: string | null }, now: Date = new Date()): VoiceConsentRecord {
  const who = (id: string | null): "you" | "someone_else" | null => (id ? (id === viewer.userId ? "you" : "someone_else") : null)
  const live = rows.find((r) => !r.revoked_at)
  const latestRevoked = [...rows].filter((r) => r.revoked_at).sort((a, b) => String(b.revoked_at).localeCompare(String(a.revoked_at)))[0]
  const r = live ?? latestRevoked
  if (!r) return { state: "missing", confirmedAt: null, confirmedBy: null, source: null, wordingApproved: null, forThisAgent: null, revokedAt: null, revokedBy: null }
  const expired = !!live && !!live.expires_at && Date.parse(live.expires_at) <= now.getTime()
  return {
    state: live ? (expired ? "expired" : "live") : "revoked",
    allowedUses: grantedVoiceUses(r.allowed_uses),
    expiresAt: r.expires_at ?? null,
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
  const read = await readConsentRows(svc, { brokerageId: a.brokerageId, voiceIds: a.voiceIds })
  if (read.error) return null
  // THE ONE SCOPE RULE (consentRowInScope) — the same predicate the gate applies.
  const rows = (read.rows as ConsentRow[]).filter((r) => consentRowInScope(r, a.brokerageId))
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
  // ── wave 158 (lane 158G), all optional — a caller that sends none writes the pre-158 row shape ──
  /** The uses the owner ticked. Omitted = the legacy reading of the attestation (videos + live agent). */
  allowedUses?: ClonedVoiceUse[]
  /** When the consent stops letting the voice speak. Must be in the future. */
  expiresAt?: string | null
  /** users.id of the person whose voice it is. Must be the person consenting — a voice owner speaks for themself. */
  voiceOwnerUserId?: string | null
  /** What the PROVIDER required, what was shown, and the provider's own answer (validated by verifyProviderChallenge). */
  providerChallenge?: ProviderChallengeEvidence
}): Promise<{ ok: true; alreadyLive: boolean } | { ok: false; error: string; code?: VoiceConsentRecordRefusal }> {
  if (a.version !== VOICE_CONSENT_WORDING.version) {
    return { ok: false, code: "wording_stale", error: "That consent wording is out of date — reload the page and confirm again." }
  }
  const owner = a.voiceOwnerUserId ?? a.consentedByUserId
  if (owner !== a.consentedByUserId) {
    return { ok: false, code: "not_the_voice_owner", error: "Only the person whose voice it is can give consent for it to be cloned and used. Ask them to sign in and confirm it themselves." }
  }
  const uses = a.allowedUses ?? [...LEGACY_CONSENT_USES]
  if (!uses.length || uses.some((u) => !(CLONED_VOICE_USES as readonly string[]).includes(u))) {
    return { ok: false, code: "uses_invalid", error: "Choose at least one way this voice may be used." }
  }
  if (a.expiresAt != null && !(Date.parse(a.expiresAt) > Date.now())) {
    return { ok: false, code: "expiry_invalid", error: "The consent's end date must be in the future." }
  }
  let providerCols: Record<string, unknown> = {}
  if (a.providerChallenge) {
    const v = verifyProviderChallenge(a.providerChallenge, a.voiceId)
    if (!v.ok) return { ok: false, code: v.code, error: v.error }
    providerCols = v.columns
  }
  const existing = await readVoiceConsent(svc, a.voiceId, { brokerageId: a.brokerageId })
  if (existing.state === "unreadable") return { ok: false, error: "Voice consent can't be recorded right now — please try again shortly." }
  // CARRY-FORWARD of the PROVIDER's verification (never of the owner's will): a re-confirmation after a withdrawal, or a
  // wider grant, has no new provider evidence — but the provider already verified THIS voice for THIS owner in THIS tenant.
  // Those facts are copied from the latest such row, and provider_response names the row they came from (never invented).
  if (!a.providerChallenge) {
    const prior = await readConsentRows(svc, { voiceId: a.voiceId })
    if (prior.error) return { ok: false, error: "Voice consent can't be recorded right now — please try again shortly." }
    const carried = prior.rows
      .filter((r) => consentRowInScope(r, a.brokerageId) && r.provider && r.voice_owner_user_id === owner && r.provider_verified_voice_id === a.voiceId)
      .sort((x, y) => String(y.consented_at ?? "").localeCompare(String(x.consented_at ?? "")))[0]
    if (carried) {
      providerCols = {
        provider: carried.provider, provider_product: carried.provider_product, challenge_kind: carried.challenge_kind,
        challenge_version: carried.challenge_version, provider_verification_status: carried.provider_verification_status,
        provider_verified_voice_id: carried.provider_verified_voice_id, clone_account: carried.clone_account,
        provider_response: { carried_forward_from_consent_id: carried.id },
      }
    }
  }
  // "Extended" = this row carries a wave-158 FACT the m1125 shape cannot hold. voiceOwnerUserId alone is not one (it must
  // equal the consenter, checked above), so a pre-158 confirm keeps writing the m1125 shape — which still inserts while m1261
  // is unapplied (an INSERT naming an absent column is refused ENTIRELY — PGRST204, CLAUDE.md §3).
  const extended = a.allowedUses !== undefined || a.expiresAt !== undefined || Object.keys(providerCols).length > 0
  if (existing.state === "live") {
    const covers = uses.every((u) => existing.facts?.allowedUses.includes(u))
    const asksNew = a.allowedUses !== undefined || a.expiresAt !== undefined || !!a.providerChallenge
    if (!asksNew || (covers && !a.providerChallenge && a.expiresAt === undefined)) return { ok: true, alreadyLive: true }
    // A NEW grant (more uses, a provider attestation, an end date) SUPERSEDES the live row: it is withdrawn by the same
    // person and the new one recorded — one live row per voice (m1125 index), the old one kept as history.
    const w = await withdrawVoiceConsent(svc, { brokerageId: a.brokerageId, voiceId: a.voiceId, revokedByUserId: a.consentedByUserId })
    if (!w.ok) return { ok: false, error: w.error }
  }
  const { data, error } = await svc.from("agent_voice_consents").insert({
    brokerage_id: a.brokerageId,
    agent_id: a.agentId,
    elevenlabs_voice_id: a.voiceId,
    consent_version: a.version,
    wording_status: voiceConsentWordingStatus(),
    consented_by_user_id: a.consentedByUserId,
    source: a.source,
    // m1261 columns — written only when the caller supplied wave-158 facts (a pre-158 caller writes the m1125 shape).
    ...(extended ? { allowed_uses: uses, expires_at: a.expiresAt ?? null, voice_owner_user_id: owner, ...providerCols } : {}),
  }).select("id")
  if (error) {
    // Never retried in the m1125 shape: that would widen the uses the owner ticked to the legacy reading. Said as it is.
    if ((error as { code?: string }).code === "PGRST204") return { ok: false, error: "Choosing separate uses for a cloned voice isn't switched on yet (a platform update is pending). Nothing was recorded — please try again after the update." }
    return { ok: false, error: "Voice consent can't be recorded right now — please try again shortly." }
  }
  if (!data?.length) return { ok: false, error: "Voice consent was not recorded." }
  return { ok: true, alreadyLive: false }
}

export type VoiceConsentRecordRefusal =
  | "wording_stale" | "not_the_voice_owner" | "uses_invalid" | "expiry_invalid"
  | "provider_unknown" | "provider_path_held" | "challenge_version_stale" | "statement_mismatch" | "statement_language_unverified"
  | "provider_response_missing" | "provider_refused" | "verified_voice_mismatch" | "delegated_clone_refused"

/**
 * What a provider required, what the owner was shown, and the provider's OWN answer. `textShown` is the provider's fixed
 * statement / attestation exactly as displayed, or — for a provider-generated challenge — the challenge the provider returned
 * (its sha256 when it is an image). `providerResponse` is the provider's actual reply, stored as received; it is never
 * synthesised here.
 */
export interface ProviderChallengeEvidence {
  provider: "did" | "elevenlabs"
  product: "clone_voice" | "ivc" | "pvc"
  version: string
  language?: string | null
  textShown: string
  captureMethod: "in_app_microphone" | "in_app_camera" | "provider_hosted" | "attestation_click"
  /** WHOSE provider account holds the clone. ElevenLabs PVC: only "voice_owner_own_account" (shared by the owner's link). */
  cloneAccount?: "voice_owner_own_account" | "platform_account"
  providerResponse?: { httpStatus: number; body: unknown; verificationId?: string | null; verifiedVoiceId?: string | null } | null
}

/**
 * PURE. Is this provider evidence acceptable for THIS voice? Refuses: an unregistered provider product, a HELD path (its reason
 * is the error), a version that is not the current one, a fixed statement / attestation that is not the provider's exact words
 * (or a language whose words were not verified), a provider-verified kind with no provider answer, a provider answer that is not
 * a success, and a provider answer naming a DIFFERENT voice. Returns the m1261 columns to store.
 * @proofSeam scripts/wave158-g-guard.ts calls verifyProviderChallenge directly on fixture inputs; production caller in this file: recordVoiceConsent.
 */
export function verifyProviderChallenge(e: ProviderChallengeEvidence, voiceId: string):
  | { ok: true; columns: Record<string, unknown> }
  | { ok: false; code: VoiceConsentRecordRefusal; error: string } {
  const req = providerRequirementFor(e.provider, e.product)
  if (!req) return { ok: false, code: "provider_unknown", error: "That voice provider's consent requirement isn't on record, so no consent was recorded." }
  if (!req.usableInPlatform) return { ok: false, code: "provider_path_held", error: `This cloning path is on hold: ${req.heldReason ?? "the provider's requirement is not verified."} A standard voice can be used instead.` }
  if (e.version !== req.version) return { ok: false, code: "challenge_version_stale", error: "The provider's consent wording has changed since this page loaded — reload and record the consent again." }
  if (!req.delegatedCloneAllowed && e.cloneAccount !== "voice_owner_own_account") {
    return { ok: false, code: "delegated_clone_refused", error: `${DELEGATED_PVC_REFUSAL} (ElevenLabs) The voice owner creates and verifies this clone in their own ElevenLabs account and shares it with a private link.` }
  }
  if (req.kind === "fixed_statement" || req.kind === "provider_attestation") {
    const words = providerStatementFor(req, e.language)
    if (!words) return { ok: false, code: "statement_language_unverified", error: "The provider's consent statement for that language hasn't been verified yet, so consent can't be recorded in it. Choose English." }
    if (e.textShown.trim() !== words) return { ok: false, code: "statement_mismatch", error: "The consent statement shown was not the provider's exact wording, so it was not recorded. Reload and try again." }
  }
  const needsProvider = req.kind === "fixed_statement" || req.kind === "provider_generated_challenge"
  const r = e.providerResponse ?? null
  if (needsProvider && !r) return { ok: false, code: "provider_response_missing", error: "The provider hasn't confirmed this recording, so no consent was recorded." }
  if (r && !(r.httpStatus >= 200 && r.httpStatus < 300)) return { ok: false, code: "provider_refused", error: "The provider did not accept the consent recording. Record it again, saying the provider's words exactly." }
  if (r && needsProvider && (r.verifiedVoiceId ?? null) !== voiceId) return { ok: false, code: "verified_voice_mismatch", error: "The provider verified a different voice than this one, so this voice's consent was not recorded." }
  return {
    ok: true,
    columns: {
      provider: e.provider,
      provider_product: e.product,
      challenge_kind: req.kind,
      challenge_version: req.version,
      challenge_language: (e.language ?? "english").toLowerCase(),
      challenge_text_shown: e.textShown,
      capture_method: e.captureMethod,
      clone_account: e.cloneAccount ?? "platform_account",
      provider_verification_status: needsProvider ? "verified" : "not_applicable",
      provider_verification_id: r?.verificationId ?? null,
      provider_verified_voice_id: needsProvider ? (r?.verifiedVoiceId ?? null) : null,
      provider_response: r ? { http_status: r.httpStatus, body: r.body } : null,
      provider_verified_at: needsProvider ? new Date().toISOString() : null,
    },
  }
}

/** Withdraw every live consent for this voice. Counts what it changed: 0 rows means there was nothing live to withdraw.
 *  NOT EXPORTED (wave 158, integration): the product's one withdrawal door is revokeClonedVoiceEverywhere below, which calls this
 *  and then reaches the provider clone and every queued use. Until 158G the server action called this directly; an exported copy
 *  would be a second door that withdraws the row and leaves the clone speaking. */
async function withdrawVoiceConsent(svc: Svc, a: { brokerageId: string; voiceId: string; revokedByUserId: string }): Promise<{ ok: true; withdrawn: number; ids?: string[] } | { ok: false; error: string }> {
  const { data, error } = await svc
    .from("agent_voice_consents")
    .update({ revoked_at: new Date().toISOString(), revoked_by_user_id: a.revokedByUserId })
    .eq("elevenlabs_voice_id", a.voiceId)
    .eq("brokerage_id", a.brokerageId)
    .is("revoked_at", null)
    .select("id")
  if (error) return { ok: false, error: "Your voice consent could not be withdrawn right now — please try again shortly." }
  return { ok: true, withdrawn: (data ?? []).length, ids: (data ?? []).map((r: { id: string }) => r.id) }
}

/**
 * WHERE A WITHDRAWAL REACHES (wave 158, lane 158G). Withdrawing the consent row (withdrawVoiceConsent) is what every FUTURE send,
 * render, call and QUEUED job obeys — each one asks the gate (lib/did/speech-route.ts) when it runs, not when it was queued, and
 * the gate also runs BEFORE the voice door's replay copy is served (lib/voice/elevenlabs-tts.ts). This adds what a read-time gate
 * cannot reach on its own:
 *   · CACHED NARRATION — narration_cache rows for (tenant, voice) are deleted (and counted), so no render reuses audio bought
 *     in the withdrawn voice (lib/video/reel-voiceover.ts also gates before it reads the cache);
 *   · THE PROVIDER-SIDE VOICE — deleted through `deleteProviderVoice` when the caller wires one, and the provider's own answer
 *     recorded; with none wired (the deletion endpoint is not among the provider pages verified for Wave 158), a HUMAN TASK is
 *     returned and recorded instead — never a claimed deletion.
 * The reach is written onto the withdrawn row(s) (m1261 `revocation_reach`); that write failing is reported, not fatal.
 */
export interface VoiceRevocationReach {
  consentRowsWithdrawn: number
  narrationCacheRowsPurged: number | null
  providerVoice: { attempted: false; reason: string } | { attempted: true; httpStatus: number | null; deleted: boolean; body: unknown }
  humanTasks: string[]
  /** tasks.id of each human task written (the same `tasks` table lib/ai-isa/callback-task.ts writes; source 'voice_revocation'). */
  humanTaskIds: string[]
  errors: string[]
}

/** A provider deletion call: the provider's own status and body, never a claimed deletion (wave 159 — named once, shared). */
export type ProviderDeletion = (id: string) => Promise<{ httpStatus: number | null; body: unknown }>

export async function revokeClonedVoiceEverywhere(svc: Svc, a: {
  brokerageId: string
  voiceId: string
  revokedByUserId: string
  deleteProviderVoice?: ProviderDeletion | null
}): Promise<{ ok: true; reach: VoiceRevocationReach } | { ok: false; error: string }> {
  const w = await withdrawVoiceConsent(svc, a)
  if (!w.ok) return w
  const reach: VoiceRevocationReach = { consentRowsWithdrawn: w.withdrawn, narrationCacheRowsPurged: null, providerVoice: { attempted: false, reason: "" }, humanTasks: [], humanTaskIds: [], errors: [] }
  // Nothing was live in THIS tenant: nothing to reach (and no other tenant's cache or tasks are touched).
  if (w.withdrawn === 0) { reach.providerVoice = { attempted: false, reason: "no active consent in this account" }; return { ok: true, reach } }
  const purge = await svc.from("narration_cache").delete().eq("brokerage_id", a.brokerageId).eq("voice_id", a.voiceId).select("id")
  if (purge.error) {
    reach.errors.push(`narration cache not purged: ${purge.error.message}`)
    reach.humanTasks.push(`Delete the cached narration for voice ${a.voiceId} (narration_cache, this account) — the automatic purge was refused. Renders are still refused by the consent gate.`)
  } else reach.narrationCacheRowsPurged = (purge.data ?? []).length
  if (a.deleteProviderVoice) {
    try {
      const r = await a.deleteProviderVoice(a.voiceId)
      const deleted = r.httpStatus !== null && r.httpStatus >= 200 && r.httpStatus < 300
      reach.providerVoice = { attempted: true, httpStatus: r.httpStatus, deleted, body: r.body }
      if (!deleted) reach.humanTasks.push(`The provider did not confirm deleting voice ${a.voiceId} (HTTP ${r.httpStatus ?? "none"}). Delete it in the provider account by hand.`)
    } catch (e) {
      reach.providerVoice = { attempted: true, httpStatus: null, deleted: false, body: String((e as Error)?.message ?? e) }
      reach.humanTasks.push(`Deleting voice ${a.voiceId} at the provider failed before an answer came back. Check the provider account and delete it by hand.`)
    }
  } else {
    reach.providerVoice = { attempted: false, reason: "no verified provider deletion call is wired" }
    reach.humanTasks.push(`Delete voice ${a.voiceId} from the platform's ElevenLabs account (its owner withdrew consent). Until then it cannot speak here: every route asks the consent gate.`)
  }
  // Each human task is a REAL task row a person sees on the brokerage's task board — never only a string in a JSON column.
  for (const title of reach.humanTasks) {
    const t = await svc.from("tasks").insert({
      brokerage_id: a.brokerageId, title: title.slice(0, 200), description: title, status: "pending", priority: "high",
      assignee_type: "agent", source: "voice_revocation", auto_generated: true, due_date: new Date().toISOString(),
    }).select("id").maybeSingle()
    if (t.error) reach.errors.push(`human task not written: ${t.error.message}`)
    else if ((t.data as { id?: string } | null)?.id) reach.humanTaskIds.push((t.data as { id: string }).id)
  }
  if (w.ids?.length) {
    const stamp = await svc.from("agent_voice_consents").update({ revocation_reach: reach })
      .in("id", w.ids).eq("brokerage_id", a.brokerageId).select("id")
    if (stamp.error) reach.errors.push(`revocation reach not stamped on the consent row: ${stamp.error.message}`)
  }
  return { ok: true, reach }
}

/**
 * AN AGENT LEAVES — THEIR LIKENESS LEAVES WITH THEM (wave 159, lane 159M; the cross-lane finding of 159L: deactivating an agent
 * withdrew nothing — only Twin Studio's own button called revokeClonedVoiceEverywhere, so a departed agent's cloned voice and
 * live face stayed usable by the brokerage they left). This is the ONE agent-wide door; it composes the survivors, it does not
 * re-implement them:
 *   · EVERY CLONED VOICE the agent has a live consent for in this tenant (agent_voice_consents by agents.id, and by the voice
 *     owner's users.id — the two identity classes are disjoint, CLAUDE.md §3) goes through revokeClonedVoiceEverywhere: the
 *     consent row is withdrawn (every gate obeys it at once), cached narration purged, the provider voice deleted through
 *     `deleteProviderVoice` when wired, else a human task;
 *   · EVERY SIMLI FACE built from the agent's twin is deleted at Simli through `deleteSimliFace` when wired (else a human task)
 *     and its cached id cleared off agent_avatar_assets — counted, one row each, tenant-pinned;
 *   · THE D-ID AVATAR / AGENT has no deletion call verified for this repo, so each one is a HUMAN TASK naming its ids — never a
 *     claimed deletion.
 * Fail closed on the READS: if the voices or faces cannot be listed, that is returned as an error with a human task, never as
 * "nothing to revoke".
 */
export interface AgentLikenessRevocation {
  voices: Array<{ voiceId: string; reach: VoiceRevocationReach | null; error?: string }>
  simliFaces: Array<{
    assetId: string
    faceId: string
    cacheCleared: boolean
    provider: { attempted: false; reason: string } | { attempted: true; httpStatus: number | null; deleted: boolean; body: unknown }
  }>
  didAssets: Array<{ assetId: string; didAvatarId: string | null; didAgentId: string | null }>
  humanTasks: string[]
  humanTaskIds: string[]
  errors: string[]
}

export interface LikenessDeletionSeams {
  deleteProviderVoice?: ProviderDeletion | null
  deleteSimliFace?: ProviderDeletion | null
}

export async function revokeAgentLikenessEverywhere(svc: Svc, a: {
  brokerageId: string
  agentId: string
  /** users.id behind agents.id — the voice-owner side of the consent rows. */
  userId: string | null
  revokedByUserId: string
} & LikenessDeletionSeams): Promise<AgentLikenessRevocation> {
  const out: AgentLikenessRevocation = { voices: [], simliFaces: [], didAssets: [], humanTasks: [], humanTaskIds: [], errors: [] }
  // Each task's TITLE is plain English with no provider id (it is what the task board shows); the DESCRIPTION carries the ids
  // a person needs to act in the provider's own console.
  const ownTasks: Array<{ title: string; detail: string }> = []
  const task = (title: string, detail: string = title) => ownTasks.push({ title, detail })

  // ── Cloned voices: live consents for this agent, in this tenant ────────────────────────────────────────────────────────
  const voiceIds = new Set<string>()
  const byAgent = await svc.from("agent_voice_consents").select("elevenlabs_voice_id")
    .eq("brokerage_id", a.brokerageId).eq("agent_id", a.agentId).is("revoked_at", null)
  if (byAgent.error) {
    out.errors.push(`cloned voices could not be listed by agent: ${byAgent.error.message}`)
    task(`Withdraw the departed agent's cloned-voice consent by hand (Settings → Twin Studio) — the automatic withdrawal could not read it.`)
  } else for (const r of (byAgent.data ?? []) as Array<{ elevenlabs_voice_id: string | null }>) if (r.elevenlabs_voice_id) voiceIds.add(r.elevenlabs_voice_id)
  if (a.userId) {
    const byOwner = await svc.from("agent_voice_consents").select("elevenlabs_voice_id")
      .eq("brokerage_id", a.brokerageId).eq("voice_owner_user_id", a.userId).is("revoked_at", null)
    if (byOwner.error) {
      out.errors.push(`cloned voices could not be listed by voice owner: ${byOwner.error.message}`)
      if (!byAgent.error) task(`Withdraw the departed agent's cloned-voice consent by hand (Settings → Twin Studio) — the automatic withdrawal could not read every voice.`)
    } else for (const r of (byOwner.data ?? []) as Array<{ elevenlabs_voice_id: string | null }>) if (r.elevenlabs_voice_id) voiceIds.add(r.elevenlabs_voice_id)
  }
  for (const voiceId of voiceIds) {
    const r = await revokeClonedVoiceEverywhere(svc, { brokerageId: a.brokerageId, voiceId, revokedByUserId: a.revokedByUserId, deleteProviderVoice: a.deleteProviderVoice ?? null })
    if (r.ok) out.voices.push({ voiceId, reach: r.reach })
    else {
      out.voices.push({ voiceId, reach: null, error: r.error })
      out.errors.push(`voice ${voiceId}: ${r.error}`)
      task("Withdraw the departed agent's cloned-voice consent by hand — the automatic withdrawal was refused.",
        `Withdraw consent for cloned voice ${voiceId} by hand (Settings → Twin Studio) — the automatic withdrawal was refused.`)
    }
  }

  // ── Faces: the agent's twins in this tenant ────────────────────────────────────────────────────────────────────────────
  const assets = await svc.from("agent_avatar_assets").select("id, simli_face_id, did_avatar_id, did_agent_id")
    .eq("brokerage_id", a.brokerageId).eq("agent_id", a.agentId)
  if (assets.error) {
    out.errors.push(`avatar twins could not be listed: ${assets.error.message}`)
    task(`Delete the departed agent's avatar twins (D-ID avatar, D-ID agent, Simli face) by hand — the automatic step could not read them.`)
  } else {
    for (const row of (assets.data ?? []) as Array<{ id: string; simli_face_id: string | null; did_avatar_id: string | null; did_agent_id: string | null }>) {
      if (row.simli_face_id) {
        const faceId = row.simli_face_id
        let provider: AgentLikenessRevocation["simliFaces"][number]["provider"] = { attempted: false, reason: "no verified Simli deletion call is wired" }
        if (a.deleteSimliFace) {
          try {
            const d = await a.deleteSimliFace(faceId)
            provider = { attempted: true, httpStatus: d.httpStatus, deleted: d.httpStatus !== null && d.httpStatus >= 200 && d.httpStatus < 300, body: d.body }
          } catch (e) {
            provider = { attempted: true, httpStatus: null, deleted: false, body: String((e as Error)?.message ?? e) }
          }
        }
        if (!(provider.attempted && provider.deleted)) {
          task("Delete the departed agent's live face from the platform's Simli account.",
            `Delete Simli face ${faceId} from the platform's Simli account (its agent left the brokerage)${provider.attempted ? ` — Simli did not confirm the deletion (HTTP ${provider.httpStatus ?? "none"})` : ""}.`)
        }
        // §3: an UPDATE matching nothing also resolves — count it. Pinned to the face it read, so a concurrent rebuild survives.
        const clear = await svc.from("agent_avatar_assets").update({ simli_face_id: null, updated_at: new Date().toISOString() })
          .eq("id", row.id).eq("brokerage_id", a.brokerageId).eq("simli_face_id", faceId).select("id")
        const cacheCleared = !clear.error && (clear.data ?? []).length === 1
        if (!cacheCleared) out.errors.push(`Simli face ${faceId} id not cleared from twin ${row.id}: ${clear.error?.message ?? `${(clear.data ?? []).length} rows matched`}`)
        out.simliFaces.push({ assetId: row.id, faceId, cacheCleared, provider })
      }
      if (row.did_avatar_id || row.did_agent_id) {
        out.didAssets.push({ assetId: row.id, didAvatarId: row.did_avatar_id, didAgentId: row.did_agent_id })
        task("Delete the departed agent's video twin from the platform's D-ID account.",
          `Delete the departed agent's D-ID ${[row.did_avatar_id ? `avatar ${row.did_avatar_id}` : null, row.did_agent_id ? `agent ${row.did_agent_id}` : null].filter(Boolean).join(" and ")} in the platform's D-ID account — no verified D-ID deletion call is wired here.`)
      }
    }
  }

  // The voice door wrote its own human tasks; these are the ones this door owes. Each is a REAL task row (same table, same shape).
  for (const v of out.voices) if (v.reach) { out.humanTasks.push(...v.reach.humanTasks); out.humanTaskIds.push(...v.reach.humanTaskIds) }
  for (const { title, detail } of ownTasks) {
    out.humanTasks.push(detail)
    const t = await svc.from("tasks").insert({
      brokerage_id: a.brokerageId, title: title.slice(0, 200), description: detail, status: "pending", priority: "high",
      assignee_type: "agent", source: "voice_revocation", auto_generated: true, due_date: new Date().toISOString(),
    }).select("id").maybeSingle()
    if (t.error) out.errors.push(`human task not written: ${t.error.message}`)
    else if ((t.data as { id?: string } | null)?.id) out.humanTaskIds.push((t.data as { id: string }).id)
  }
  return out
}
