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

//
// WAVE 159 (round Y, lane Y8 — DG-02): this table is also THE DIGITAL-TWIN GRANT LEDGER. Extended, not replaced (CLAUDE.md §1:
// the survivor). m1406 (an owner packet, NOT APPLIED) adds `twin_grant` (where / to whom / which words — contract.ts
// TwinGrantTerms), `evidence_sha256` (the fingerprint of exactly what was granted) and `likeness_ids` (the faces the grant
// covers); m1407 makes every row append-only (a row is never edited or deleted — a change is a new row, a withdrawal is a
// one-time stamp). A row whose consenter is EMPTY is staff-recorded EVIDENCE awaiting the person's own confirmation: it is never
// live, whoever wrote it (staff record evidence; they never consent for the person).
//   readTwinGrantTerms     ← readVoiceConsent (every gate), readVoiceConsentRecords (the card), lib/did/speech-route.ts
//                            resolveLikenessOwnership (the face), the withdrawal doors below
//   recordTwinGrantEvidence ← app/actions/twin-studio.ts recordTwinGrantEvidenceForAgent (staff, compliance / admin seats)

import type { SupabaseClient } from "@supabase/supabase-js"
import type { LikenessTeardown, ProviderSessionCloser } from "./live-session-metering"
import {
  VOICE_CONSENT_WORDING, voiceConsentWordingStatus, grantedVoiceUses, providerRequirementFor, providerStatementFor,
  CLONED_VOICE_USES, LEGACY_CONSENT_USES, DELEGATED_PVC_REFUSAL, type ClonedVoiceUse, type ProviderChallengeKind,
  TWIN_GRANT_WORDING, TWIN_CHANNELS, TWIN_RECIPIENT_CLASSES, TWIN_SCRIPT_CLASSES, normalizeGrantDomain, twinGrantTermsOf,
  twinGrantEvidenceText, type TwinGrantTerms, type TwinChannel, type TwinRecipientClass, type TwinScriptClass,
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
  /** Wave 159 (Y8, DG-02): the twin grant on this row. `terms: null` = a consent recorded before the grant ledger (or the
   *  ledger's columns are not applied yet — `ledger: "not_applied"`). Absent = a caller that built facts by hand. */
  grant?: TwinGrantFacts | null
}

/** The DG-02 grant facts of one ledger row (m1406 columns), as readTwinGrantTerms returns them. */
export interface TwinGrantFacts {
  ledger: "applied" | "not_applied"
  rowId: string
  terms: TwinGrantTerms | null
  evidenceSha256: string | null
  likenessIds: string[]
}

/** One ledger row as the grant reader returns it: the m1125 / m1261 facts plus the m1406 grant. */
export interface TwinGrantLedgerRow {
  id: string
  brokerageId: string | null
  agentId: string | null
  voiceId: string | null
  /** null = staff-recorded evidence awaiting the person's own confirmation (never live). */
  consentedByUserId: string | null
  voiceOwnerUserId: string | null
  consentedAt: string | null
  revokedAt: string | null
  allowedUses: ClonedVoiceUse[]
  expiresAt: string | null
  terms: TwinGrantTerms | null
  evidenceSha256: string | null
  likenessIds: string[]
}

/** PURE. Is this ledger row the one that lets the twin speak / appear NOW: not withdrawn, given by a person, not ended. */
export function grantRowIsLive(r: Pick<TwinGrantLedgerRow, "revokedAt" | "consentedByUserId" | "expiresAt">, now: Date): boolean {
  return !r.revokedAt && !!r.consentedByUserId && !(r.expiresAt && Date.parse(r.expiresAt) <= now.getTime())
}

/** Wave 159 round Y review: a row whose twin_grant is PRESENT but cannot be read (corrupt, or a shape this code does not know)
 *  is NOT a pre-ledger consent - twinGrantTermsOf's null used to make it one, and a pre-ledger consent is honored everywhere
 *  but a named website, so a grant that was meant to narrow widened. These terms name nothing: every channel is a gap. */
const UNREADABLE_GRANT_TERMS: TwinGrantTerms = {
  grantVersion: "unreadable", channels: [], domains: [], recipientClasses: [], scriptClasses: [],
  identity: { method: "authenticated_session", userId: "" }, recordingMethod: "staff_recorded_evidence", recordedByUserId: "",
  device: { ip: null, userAgent: null, noticeVersion: "" }, evidenceNote: null,
}

/**
 * THE ONE READ of the grant ledger's DG-02 columns (m1406 — an owner packet, NOT APPLIED). Postgres' "undefined column"
 * refusal (42703) is the packet not applied yet and is RELAYED as `ledger: "not_applied"` — every caller says so in words; any
 * other refusal is `unreadable`, and every caller fails closed on it. By row ids (the gate, the card), by a face (likeness id),
 * or by an agent (the leave door), always inside one tenant except the by-id read, whose ids came from a tenant-scoped read.
 */
export async function readTwinGrantTerms(
  svc: Svc, by: { ids: string[] } | { brokerageId: string; likenessId: string } | { brokerageId: string; agentId: string },
): Promise<{ ledger: "applied"; rows: TwinGrantLedgerRow[] } | { ledger: "not_applied"; rows: [] } | { ledger: "unreadable"; error: string }> {
  if ("ids" in by && by.ids.length === 0) return { ledger: "applied", rows: [] }
  let data: unknown[] | null = null
  let error: { code?: string; message?: string } | null = null
  try {
    const q = svc.from("agent_voice_consents")
      .select("id, brokerage_id, agent_id, elevenlabs_voice_id, consented_by_user_id, voice_owner_user_id, consented_at, revoked_at, allowed_uses, expires_at, twin_grant, evidence_sha256, likeness_ids")
    ;({ data, error } = "ids" in by
      ? await q.in("id", by.ids)
      : "likenessId" in by
        ? await q.eq("brokerage_id", by.brokerageId).contains("likeness_ids", [by.likenessId])
        : await q.eq("brokerage_id", by.brokerageId).eq("agent_id", by.agentId))
  } catch (e) {
    // A client that THROWS is a read that could not run — unreadable, and every caller fails closed on it (never a throw out of
    // a gate, which would read as a crash rather than a refusal).
    return { ledger: "unreadable", error: String((e as Error)?.message ?? e) }
  }
  if (error) {
    const e = error as { code?: string; message?: string }
    if (e.code === "42703" || /column .* does not exist/i.test(e.message ?? "")) return { ledger: "not_applied", rows: [] }
    return { ledger: "unreadable", error: e.message ?? "twin grant unreadable" }
  }
  return {
    ledger: "applied",
    rows: ((data ?? []) as Array<Record<string, any>>).map((r) => ({
      id: String(r.id), brokerageId: r.brokerage_id ?? null, agentId: r.agent_id ?? null, voiceId: r.elevenlabs_voice_id ?? null,
      consentedByUserId: r.consented_by_user_id ?? null, voiceOwnerUserId: r.voice_owner_user_id ?? null,
      consentedAt: r.consented_at ?? null, revokedAt: r.revoked_at ?? null, allowedUses: grantedVoiceUses(r.allowed_uses),
      expiresAt: r.expires_at ?? null, terms: r.twin_grant == null ? null : (twinGrantTermsOf(r.twin_grant) ?? UNREADABLE_GRANT_TERMS), evidenceSha256: typeof r.evidence_sha256 === "string" ? r.evidence_sha256 : null,
      likenessIds: Array.isArray(r.likeness_ids) ? r.likeness_ids.filter((x: unknown): x is string => typeof x === "string") : [],
    })),
  }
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
  // Wave 159 (Y8): a row with NO consenter is staff-recorded evidence awaiting the person (m1406) — never the live consent.
  const live = rows.find((r) => !r.revoked_at && r.consented_by_user_id)
  if (live) {
    // THE GRANT, read at use time on every gate (DG-02). A refused read fails closed; an unapplied ledger is said as such.
    const g = await readTwinGrantTerms(svc, { ids: [String(live.id)] })
    if (g.ledger === "unreadable") return { state: "unreadable", detail: g.error }
    const row = g.ledger === "applied" ? g.rows.find((x) => x.id === String(live.id)) : undefined
    const facts: VoiceConsentFacts = {
      ...factsOf(live),
      grant: { ledger: g.ledger, rowId: String(live.id), terms: row?.terms ?? null, evidenceSha256: row?.evidenceSha256 ?? null, likenessIds: row?.likenessIds ?? [] },
    }
    const now = (scope?.now ?? new Date()).getTime()
    if (facts.expiresAt && Date.parse(facts.expiresAt) <= now) return { state: "expired", version: live.consent_version, facts }
    return { state: "live", version: live.consent_version, facts }
  }
  // Withdrawn = a consent a person gave was taken back. Rows that only ever awaited the person are "missing", not "revoked".
  return { state: rows.some((r) => r.revoked_at && r.consented_by_user_id) ? "revoked" : "missing" }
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
  /** Wave 159 (Y8, DG-02): what the live row grants (channels, sites, audiences, script kinds) and its receipt — or why not.
   *  `ledger: "not_applied"` = the grant ledger isn't switched on yet (owner packet m1406). */
  twinGrant?: {
    ledger: "applied" | "not_applied"
    terms: TwinGrantTerms | null
    evidenceSha256: string | null
    likenessIds: string[]
    /** Staff recorded evidence for this voice and the person has not confirmed it themselves yet. */
    awaitingYou: boolean
  }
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
  // Wave 159 (Y8): the same live rule as the gate — a row with no consenter is evidence awaiting the person, never consent.
  const live = rows.find((r) => !r.revoked_at && r.consented_by_user_id)
  const latestRevoked = [...rows].filter((r) => r.revoked_at && r.consented_by_user_id).sort((a, b) => String(b.revoked_at).localeCompare(String(a.revoked_at)))[0]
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
  const rows = (read.rows as Array<ConsentRow & { id?: string }>).filter((r) => consentRowInScope(r, a.brokerageId))
  // Wave 159 (Y8): the grant terms of these rows — the card shows what was granted and the receipt. Fail closed as above.
  const g = await readTwinGrantTerms(svc, { ids: rows.map((r) => String(r.id ?? "")).filter(Boolean) })
  if (g.ledger === "unreadable") return null
  const grantById = new Map(g.ledger === "applied" ? g.rows.map((x) => [x.id, x]) : [])
  for (const v of a.voiceIds) {
    const mine = rows.filter((r) => r.elevenlabs_voice_id === v)
    const rec = describeVoiceConsent(mine, { userId: a.viewerUserId, agentId: a.viewerAgentId })
    const live = mine.find((r) => !r.revoked_at && r.consented_by_user_id)
    const t = live ? grantById.get(String(live.id)) : undefined
    rec.twinGrant = {
      ledger: g.ledger, terms: t?.terms ?? null, evidenceSha256: t?.evidenceSha256 ?? null, likenessIds: t?.likenessIds ?? [],
      awaitingYou: mine.some((r) => !r.revoked_at && !r.consented_by_user_id),
    }
    out.set(v, rec)
  }
  return out
}

/**
 * Record a consent for ONE voice. The version must be the wording the person was actually shown (the current one) —
 * an unknown or stale version is refused, never stored as if it were. Idempotent: a voice that already has a live
 * consent returns ok without a second row (the m1125 partial unique index would refuse one anyway).
 * Wave 159 (Y8): `voiceId` may be null only for a twin grant that covers faces alone (`twinGrant.likenessIds`).
 */
export async function recordVoiceConsent(svc: Svc, a: {
  brokerageId: string
  agentId: string | null
  voiceId: string | null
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
  /** Wave 159 (Y8, DG-02): the twin grant — where, to whom, with which words, and which faces. Given by the person whose voice /
   *  face it is, in their own session (consentedByUserId); the evidence fingerprint is computed HERE, never taken from a caller. */
  twinGrant?: TwinGrantInput
}): Promise<{ ok: true; alreadyLive: boolean; evidenceSha256?: string } | { ok: false; error: string; code?: VoiceConsentRecordRefusal }> {
  if (a.version !== VOICE_CONSENT_WORDING.version) {
    return { ok: false, code: "wording_stale", error: "That consent wording is out of date — reload the page and confirm again." }
  }
  const owner = a.voiceOwnerUserId ?? a.consentedByUserId
  if (owner !== a.consentedByUserId) {
    return { ok: false, code: "not_the_voice_owner", error: "Only the person whose voice it is can give consent for it to be cloned and used. Ask them to sign in and confirm it themselves." }
  }
  if (a.twinGrant) return recordTwinGrant(svc, { ...a, twinGrant: a.twinGrant, owner })
  if (!a.voiceId) return { ok: false, code: "uses_invalid", error: "Choose the cloned voice this consent is for." }
  return recordVoiceOnlyConsent(svc, { ...a, voiceId: a.voiceId, owner })
}

/** The pre-DG-02 consent (no twin grant): the m1125 / m1261 row shape, unchanged since wave 158. Callers: recordVoiceConsent. */
async function recordVoiceOnlyConsent(svc: Svc, a: {
  brokerageId: string; agentId: string | null; voiceId: string; consentedByUserId: string; version: string; source: "enrollment" | "confirmation"
  allowedUses?: ClonedVoiceUse[]; expiresAt?: string | null; providerChallenge?: ProviderChallengeEvidence; owner: string
}): Promise<{ ok: true; alreadyLive: boolean } | { ok: false; error: string; code?: VoiceConsentRecordRefusal }> {
  const owner = a.owner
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
  // wave 159 (Y8, DG-02)
  | "twin_grant_wording_stale" | "twin_grant_scope_invalid" | "twin_grant_domain_invalid" | "twin_grant_not_switched_on"
  | "twin_grant_staff_is_not_consent" | "twin_grant_evidence_missing"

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

// ─── WAVE 159 (round Y, lane Y8 — DG-02): WRITING THE TWIN GRANT ─────────────────────────────────────────────────────────

/** What a grant form sends: the reach the person ticked, the faces it covers, and the device it came from. */
export interface TwinGrantInput {
  grantVersion: string
  channels: TwinChannel[]
  domains?: string[]
  recipientClasses: TwinRecipientClass[]
  scriptClasses: TwinScriptClass[]
  /** D-ID avatar ids / Simli face ids of the twin(s) this grant covers (the person's own — the caller checks). */
  likenessIds?: string[]
  /** Read from the request by the server (never typed by the person): recorded under TWIN_GRANT_WORDING.deviceNotice. */
  device: { ip: string | null; userAgent: string | null }
  recordingMethod?: "grantor_in_app_click" | "grantor_enrollment"
}

type GrantRefusal = { ok: false; code: VoiceConsentRecordRefusal; error: string }

/** PURE. The grant input checked against the vocabulary, its domains normalised. A website channel needs at least one site. */
function validateTwinGrantInput(t: Omit<TwinGrantInput, "device" | "recordingMethod">):
  | { ok: true; channels: TwinChannel[]; domains: string[]; recipientClasses: TwinRecipientClass[]; scriptClasses: TwinScriptClass[]; likenessIds: string[] }
  | GrantRefusal {
  if (t.grantVersion !== TWIN_GRANT_WORDING.version) return { ok: false, code: "twin_grant_wording_stale", error: "The twin grant wording has changed since this page loaded — reload and confirm again. Nothing was recorded." }
  const inVocab = <T extends string>(xs: unknown, vocab: readonly T[]) => Array.isArray(xs) && xs.length > 0 && xs.every((x) => (vocab as readonly string[]).includes(String(x)))
  if (!inVocab(t.channels, TWIN_CHANNELS)) return { ok: false, code: "twin_grant_scope_invalid", error: "Choose at least one place your twin may be used. Nothing was recorded." }
  if (!inVocab(t.recipientClasses, TWIN_RECIPIENT_CLASSES)) return { ok: false, code: "twin_grant_scope_invalid", error: "Choose who your twin may speak to. Nothing was recorded." }
  if (!inVocab(t.scriptClasses, TWIN_SCRIPT_CLASSES)) return { ok: false, code: "twin_grant_scope_invalid", error: "Choose what kind of words your twin may say. Nothing was recorded." }
  const raw = (t.domains ?? []).map((d) => String(d ?? "").trim()).filter(Boolean)
  const domains = raw.map((d) => normalizeGrantDomain(d))
  if (domains.some((d) => d === null)) return { ok: false, code: "twin_grant_domain_invalid", error: "One of the websites isn't a web address we can recognize (for example: example.com). Nothing was recorded." }
  if (t.channels.includes("website_embed") && domains.length === 0) return { ok: false, code: "twin_grant_domain_invalid", error: "Name the website(s) your twin may appear on. Nothing was recorded." }
  if (!t.channels.includes("website_embed") && domains.length > 0) return { ok: false, code: "twin_grant_domain_invalid", error: "Websites are named only when the website widget is ticked. Nothing was recorded." }
  const likenessIds = [...new Set((t.likenessIds ?? []).map((x) => String(x ?? "").trim()).filter(Boolean))]
  return { ok: true, channels: [...new Set(t.channels)], domains: [...new Set(domains as string[])], recipientClasses: [...new Set(t.recipientClasses)], scriptClasses: [...new Set(t.scriptClasses)], likenessIds }
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

/**
 * THE ONE WRITER of the grant ledger's DG-02 columns (m1406 — an owner packet, NOT APPLIED). Two kinds of row, each with its
 * invariants enforced HERE so no caller can write the other:
 *   · `grant`    — the person's own grant: consenter = grantor = the identity it was given under = the hand that recorded it.
 *   · `evidence` — staff-recorded evidence: NO consenter (it is never live, m1406's CHECK holds that too), recorded by someone
 *                  who is NOT the grantor, method `staff_recorded_evidence`.
 * The evidence fingerprint (`evidence_sha256`) is computed here over contract.ts twinGrantEvidenceText. An INSERT naming an
 * absent column is refused ENTIRELY (PGRST204, CLAUDE.md §3) — relayed as "not switched on yet", never retried without the
 * grant (which would record a wider consent than the person gave).
 * @proofSeam scripts/wave159-y8-guard.ts and scripts/wave159-yrb-guard.ts drive the one grant-ledger writer directly (review B8: non-lossy re-grant); recordTwinGrant and recordTwinGrantEvidence in this file are its only product callers.
 */
export async function writeTwinGrantRow(svc: Svc, r: {
  kind: "grant" | "evidence"
  brokerageId: string
  agentId: string | null
  voiceId: string | null
  grantorUserId: string
  /** The grantor (kind grant) or the staff member (kind evidence) — the session user either way. */
  recordedByUserId: string
  source: "enrollment" | "confirmation" | null
  allowedUses: ClonedVoiceUse[]
  expiresAt: string | null
  terms: Omit<TwinGrantTerms, "identity" | "recordedByUserId" | "recordingMethod" | "device" | "grantVersion"> & { device: { ip: string | null; userAgent: string | null } }
  recordingMethod: TwinGrantTerms["recordingMethod"]
  likenessIds: string[]
  /** m1261 provider facts carried onto the row (a grant re-confirmed for a voice the provider already verified). */
  providerCols?: Record<string, unknown>
}): Promise<{ ok: true; rowId: string; evidenceSha256: string } | GrantRefusal> {
  if (!r.voiceId && r.likenessIds.length === 0) return { ok: false, code: "twin_grant_scope_invalid", error: "A twin grant names the voice or the face it covers. Nothing was recorded." }
  if (r.kind === "grant" && (r.recordedByUserId !== r.grantorUserId || r.recordingMethod === "staff_recorded_evidence")) {
    return { ok: false, code: "twin_grant_staff_is_not_consent", error: "Only the person whose voice or face it is can grant its use, from their own account. Staff can record evidence for them to confirm. Nothing was recorded." }
  }
  if (r.kind === "evidence" && (r.recordedByUserId === r.grantorUserId || r.recordingMethod !== "staff_recorded_evidence" || !(r.terms.evidenceNote ?? "").trim())) {
    return { ok: false, code: "twin_grant_evidence_missing", error: "Staff evidence names what was witnessed (for example, a signed release) and is recorded by someone other than the person. Nothing was recorded." }
  }
  const recordedAt = new Date().toISOString()
  const terms: TwinGrantTerms = {
    grantVersion: TWIN_GRANT_WORDING.version,
    channels: r.terms.channels, domains: r.terms.domains, recipientClasses: r.terms.recipientClasses, scriptClasses: r.terms.scriptClasses,
    identity: { method: "authenticated_session", userId: r.grantorUserId },
    recordingMethod: r.recordingMethod,
    recordedByUserId: r.recordedByUserId,
    device: { ip: r.terms.device.ip, userAgent: r.terms.device.userAgent, noticeVersion: TWIN_GRANT_WORDING.version },
    evidenceNote: r.kind === "evidence" ? String(r.terms.evidenceNote ?? "").trim().slice(0, 2000) : null,
  }
  const evidenceSha256 = await sha256Hex(twinGrantEvidenceText({
    brokerageId: r.brokerageId, agentId: r.agentId, voiceId: r.voiceId, likenessIds: r.likenessIds, grantorUserId: r.grantorUserId,
    uses: r.allowedUses, expiresAt: r.expiresAt, consentVersion: VOICE_CONSENT_WORDING.version, terms, recordedAt,
  }))
  const { data, error } = await svc.from("agent_voice_consents").insert({
    brokerage_id: r.brokerageId,
    agent_id: r.agentId,
    elevenlabs_voice_id: r.voiceId,
    consent_version: VOICE_CONSENT_WORDING.version,
    wording_status: voiceConsentWordingStatus(),
    // EVIDENCE IS NOT CONSENT: a staff-recorded row names no consenter and no door — it waits for the person.
    consented_by_user_id: r.kind === "grant" ? r.grantorUserId : null,
    consented_at: recordedAt,
    source: r.kind === "grant" ? r.source : null,
    voice_owner_user_id: r.grantorUserId,
    allowed_uses: r.allowedUses,
    expires_at: r.expiresAt,
    ...(r.providerCols ?? {}),
    twin_grant: terms,
    evidence_sha256: evidenceSha256,
    likeness_ids: r.likenessIds,
  }).select("id")
  if (error) {
    const code = (error as { code?: string }).code
    if (code === "PGRST204" || code === "42703") return { ok: false, code: "twin_grant_not_switched_on", error: "The twin grant record (which channels, websites, audiences and kinds of script your twin may use) isn't switched on yet — a platform update is pending. Nothing was recorded, and your twin is not used anywhere it wasn't already allowed." }
    return { ok: false, code: "twin_grant_not_switched_on", error: "The twin grant can't be recorded right now — please try again shortly. Nothing was recorded." }
  }
  const id = ((data ?? []) as Array<{ id?: string }>)[0]?.id
  if (!id) return { ok: false, code: "twin_grant_not_switched_on", error: "The twin grant was not recorded." }
  return { ok: true, rowId: String(id), evidenceSha256 }
}

/** Revoke these ledger rows (in this tenant, still live) by id — a one-time stamp, counted (CLAUDE.md §3: an UPDATE matching
 *  nothing also resolves). Non-exported: the doors are revokeClonedVoiceEverywhere / revokeTwinLikenessEverywhere. */
async function withdrawRowsById(svc: Svc, a: { brokerageId: string; ids: string[]; revokedByUserId: string }): Promise<{ ok: true; ids: string[] } | { ok: false; error: string }> {
  if (!a.ids.length) return { ok: true, ids: [] }
  const { data, error } = await svc.from("agent_voice_consents")
    .update({ revoked_at: new Date().toISOString(), revoked_by_user_id: a.revokedByUserId })
    .in("id", a.ids).eq("brokerage_id", a.brokerageId).is("revoked_at", null).select("id")
  if (error) return { ok: false, error: "The twin grant could not be withdrawn right now — please try again shortly." }
  return { ok: true, ids: ((data ?? []) as Array<{ id: string }>).map((x) => String(x.id)) }
}

/** The person's own grant: validated, every live row for the same voice or faces superseded (kept as history), then written. */
async function recordTwinGrant(svc: Svc, a: {
  brokerageId: string; agentId: string | null; voiceId: string | null; consentedByUserId: string; owner: string
  source: "enrollment" | "confirmation"; allowedUses?: ClonedVoiceUse[]; expiresAt?: string | null; twinGrant: TwinGrantInput
  providerChallenge?: ProviderChallengeEvidence
}): Promise<{ ok: true; alreadyLive: boolean; evidenceSha256?: string } | GrantRefusal | { ok: false; error: string; code?: VoiceConsentRecordRefusal }> {
  const v = validateTwinGrantInput(a.twinGrant)
  if (!v.ok) return v
  if (!a.voiceId && v.likenessIds.length === 0) return { ok: false, code: "twin_grant_scope_invalid", error: "Choose the voice or the face this grant covers. Nothing was recorded." }
  const uses = a.allowedUses ?? [...LEGACY_CONSENT_USES]
  if (!uses.length || uses.some((u) => !(CLONED_VOICE_USES as readonly string[]).includes(u))) return { ok: false, code: "uses_invalid", error: "Choose at least one way your twin may be used." }
  if (a.expiresAt != null && !(Date.parse(a.expiresAt) > Date.now())) return { ok: false, code: "expiry_invalid", error: "The grant's end date must be in the future." }
  let providerCols: Record<string, unknown> = {}
  if (a.providerChallenge && a.voiceId) {
    const pv = verifyProviderChallenge(a.providerChallenge, a.voiceId)
    if (!pv.ok) return { ok: false, code: pv.code, error: pv.error }
    providerCols = pv.columns
  } else if (a.voiceId) {
    // The same carry-forward of the PROVIDER's verification as a plain consent (never of the person's will).
    const prior = await readConsentRows(svc, { voiceId: a.voiceId })
    if (prior.error) return { ok: false, error: "Your twin grant can't be recorded right now — please try again shortly." }
    const carried = prior.rows
      .filter((r) => consentRowInScope(r, a.brokerageId) && r.provider && r.voice_owner_user_id === a.owner && r.provider_verified_voice_id === a.voiceId)
      .sort((x, y) => String(y.consented_at ?? "").localeCompare(String(x.consented_at ?? "")))[0]
    if (carried) providerCols = {
      provider: carried.provider, provider_product: carried.provider_product, challenge_kind: carried.challenge_kind,
      challenge_version: carried.challenge_version, provider_verification_status: carried.provider_verification_status,
      provider_verified_voice_id: carried.provider_verified_voice_id, clone_account: carried.clone_account,
      provider_response: { carried_forward_from_consent_id: carried.id },
    }
  }
  // SUPERSEDE: every row still standing for this voice (live or awaiting) and every live grant naming one of these faces. The
  // old rows stay as history (m1407: a row is never edited or deleted, only stamped withdrawn).
  const supersede = new Set<string>()
  if (a.voiceId) {
    const rows = await readConsentRows(svc, { brokerageId: a.brokerageId, voiceIds: [a.voiceId] })
    if (rows.error) return { ok: false, error: "Your twin grant can't be recorded right now — please try again shortly." }
    for (const r of rows.rows) if (!r.revoked_at && consentRowInScope(r, a.brokerageId)) supersede.add(String(r.id))
  }
  for (const face of v.likenessIds) {
    const g = await readTwinGrantTerms(svc, { brokerageId: a.brokerageId, likenessId: face })
    if (g.ledger === "unreadable") return { ok: false, error: "Your twin grant can't be recorded right now — please try again shortly." }
    if (g.ledger === "not_applied") return { ok: false, code: "twin_grant_not_switched_on", error: "The twin grant record isn't switched on yet — a platform update is pending. Nothing was recorded." }
    for (const r of g.rows) if (!r.revokedAt) supersede.add(r.id)
  }
  // Never withdraw what stands before the new grant can be written: an unapplied ledger refuses here, with the old consent intact.
  const probe = await readTwinGrantTerms(svc, { ids: [...supersede] })
  if (probe.ledger === "unreadable") return { ok: false, error: "Your twin grant can't be recorded right now — please try again shortly." }
  if (probe.ledger === "not_applied") return { ok: false, code: "twin_grant_not_switched_on", error: "The twin grant record (which channels, websites, audiences and kinds of script your twin may use) isn't switched on yet — a platform update is pending. Nothing was recorded, and your existing consent is unchanged." }
  // Wave 159 round Y review (B8): the grant used to be written AFTER every standing row was withdrawn, so a refused insert left
  // the person with NO grant (their earlier consent gone, the new one never written). The one-live index
  // (agent_voice_consents_one_live, one live row per VOICE) forbids writing a second live row for the same voice first, and a
  // withdrawal is final (m1407 — revoked_at never returns to NULL). So:
  //   · a FACE-ONLY grant (no voice, nothing in the index) is written FIRST, and only then are the earlier rows retired;
  //   · a grant that names a voice withdraws first (the index leaves no other order), but every row it is about to withdraw is
  //     READ first, and when the new row is refused those rows are WRITTEN BACK as new rows (the person's earlier consent,
  //     unchanged) — never left with nothing. A put-back that is refused is said in words, never as success.
  const standingIds = [...supersede]
  const grantRow = {
    kind: "grant" as const, brokerageId: a.brokerageId, agentId: a.agentId, voiceId: a.voiceId, grantorUserId: a.owner, recordedByUserId: a.consentedByUserId,
    source: a.source, allowedUses: uses, expiresAt: a.expiresAt ?? null,
    terms: { channels: v.channels, domains: v.domains, recipientClasses: v.recipientClasses, scriptClasses: v.scriptClasses, device: a.twinGrant.device },
    recordingMethod: a.twinGrant.recordingMethod ?? ("grantor_in_app_click" as const), likenessIds: v.likenessIds, providerCols,
  }
  if (!a.voiceId) {
    const written = await writeTwinGrantRow(svc, grantRow)
    if (!written.ok) return written
    const retired = await withdrawRowsById(svc, { brokerageId: a.brokerageId, ids: standingIds.filter((id) => id !== written.rowId), revokedByUserId: a.consentedByUserId })
    if (!retired.ok) return { ok: false, error: "Your new twin grant was recorded, but the earlier grant could not be retired right now, so both still stand. Confirm again to retire the earlier one." }
    return { ok: true, alreadyLive: false, evidenceSha256: written.evidenceSha256 }
  }
  const snapshot = await snapshotRowsById(svc, { brokerageId: a.brokerageId, ids: standingIds })
  if (!snapshot.ok) return { ok: false, error: "Your twin grant can't be recorded right now — please try again shortly. Nothing was changed." }
  const w = await withdrawRowsById(svc, { brokerageId: a.brokerageId, ids: standingIds, revokedByUserId: a.consentedByUserId })
  if (!w.ok) return { ok: false, error: w.error }
  const written = await writeTwinGrantRow(svc, grantRow)
  if (!written.ok) {
    const back = await restoreWithdrawnRows(svc, snapshot.rows.filter((r) => w.ids.includes(String(r.id))))
    return { ...written, error: back.ok
      ? `${written.error} Your previous consent was kept as it was.`
      : `${written.error} Your previous consent was withdrawn to make room and could not be put back (${back.error}) — confirm your twin's grant again in Twin Studio.` }
  }
  return { ok: true, alreadyLive: false, evidenceSha256: written.evidenceSha256 }
}

/** Every column of a ledger row a put-back must carry (m1125 + m1261 + m1406) — named, never `*`. */
const LEDGER_ROW_COLUMNS = [
  "id", "brokerage_id", "agent_id", "elevenlabs_voice_id", "consent_version", "wording_status", "consented_by_user_id", "consented_at", "source",
  "voice_owner_user_id", "allowed_uses", "expires_at", "provider", "provider_product", "challenge_kind", "challenge_version", "challenge_language",
  "challenge_text_shown", "capture_method", "clone_account", "provider_verification_status", "provider_verification_id", "provider_verified_voice_id",
  "provider_response", "provider_verified_at", "twin_grant", "evidence_sha256", "likeness_ids",
].join(", ")

/** Read these rows (in this tenant) in full BEFORE they are withdrawn, so a refused replacement can put them back. */
async function snapshotRowsById(svc: Svc, a: { brokerageId: string; ids: string[] }): Promise<{ ok: true; rows: Array<Record<string, any>> } | { ok: false; error: string }> {
  if (!a.ids.length) return { ok: true, rows: [] }
  const { data, error } = await svc.from("agent_voice_consents").select(LEDGER_ROW_COLUMNS).in("id", a.ids).eq("brokerage_id", a.brokerageId)
  if (error) return { ok: false, error: error.message }
  return { ok: true, rows: (data ?? []) as unknown as Array<Record<string, any>> }
}

/** Write the earlier rows back as NEW rows (a withdrawal is final — m1407 — so the old row stays as history). Counted. */
async function restoreWithdrawnRows(svc: Svc, rows: Array<Record<string, any>>): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!rows.length) return { ok: true }
  const copies = rows.map(({ id: _id, ...rest }) => ({ ...rest }))
  const { data, error } = await svc.from("agent_voice_consents").insert(copies).select("id")
  if (error) return { ok: false, error: error.message }
  if ((data ?? []).length !== copies.length) return { ok: false, error: `${(data ?? []).length} of ${copies.length} rows written` }
  return { ok: true }
}

/**
 * STAFF RECORD EVIDENCE — THEY NEVER CONSENT FOR THE PERSON (DG-02, owner 2026-12-09). A compliance / admin seat records what it
 * witnessed (a signed release, an in-person recording) against a person's voice or face. The row is written with NO consenter,
 * so it is never live: the person still confirms the grant themselves (Settings → Twin Studio), which supersedes it. Callers
 * gate the seat first (app/actions/twin-studio.ts recordTwinGrantEvidenceForAgent).
 */
export async function recordTwinGrantEvidence(svc: Svc, a: {
  brokerageId: string; agentId: string; voiceId: string | null; grantorUserId: string; recordedByUserId: string
  evidenceNote: string; allowedUses: ClonedVoiceUse[]; expiresAt?: string | null; twinGrant: TwinGrantInput
}): Promise<{ ok: true; rowId: string; evidenceSha256: string } | GrantRefusal> {
  const v = validateTwinGrantInput(a.twinGrant)
  if (!v.ok) return v
  if (!a.allowedUses.length || a.allowedUses.some((u) => !(CLONED_VOICE_USES as readonly string[]).includes(u))) return { ok: false, code: "uses_invalid", error: "Name at least one use the evidence covers." }
  return writeTwinGrantRow(svc, {
    kind: "evidence", brokerageId: a.brokerageId, agentId: a.agentId, voiceId: a.voiceId, grantorUserId: a.grantorUserId,
    recordedByUserId: a.recordedByUserId, source: null, allowedUses: a.allowedUses, expiresAt: a.expiresAt ?? null,
    terms: { channels: v.channels, domains: v.domains, recipientClasses: v.recipientClasses, scriptClasses: v.scriptClasses, device: a.twinGrant.device, evidenceNote: a.evidenceNote },
    recordingMethod: "staff_recorded_evidence", likenessIds: v.likenessIds,
  })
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
  /** Z16 (wave 159 Dec 23, lane MD): what the withdrawal ended NOW — open live sessions, their website sessions, the provider
   *  close answers, and queued renders cancelled (endOpenUsesOfLikeness below). Absent only when nothing was live to withdraw. */
  liveReach?: LiveLikenessReach
}

/** A provider deletion call: the provider's own status and body, never a claimed deletion (wave 159 — named once, shared). */
export type ProviderDeletion = (id: string) => Promise<{ httpStatus: number | null; body: unknown }>

/** Z16: the provider session-close seam, per provider (lib/live-agent/face-render.ts FaceRenderAdapter.closeSession). */
export type ProviderSessionClosers = Partial<Record<"did" | "simli", ProviderSessionCloser>>

export interface LiveLikenessReach {
  liveSessionsEnded: string[]
  embedSessionsEnded: string[]
  providerClose: LikenessTeardown["providerClose"]
  rendersCancelled: string[]
  errors: string[]
}

/**
 * WAVE 159 Dec 23 (lane MD, Z16 — privacy). A WITHDRAWN LIKENESS LEAVES THE SCREEN NOW, NOT AT ITS NEXT TURN. Every withdrawal
 * door below calls this once its rows are stamped: lib/did/live-session-metering.ts tearDownLikenessSessions ends every open
 * live session showing the face or speaking the voice (and its website session, and asks the provider's close seam), then
 * lib/remotion/registry.ts cancelQueuedRendersForLikeness cancels every queued render that would use it. Both are the survivors
 * of their tables (the one session close, the one render-row writer) — this composes them, it writes neither table itself.
 * Loaded lazily (both are server modules; this one stays the lean ledger module its many gate readers import). Anything that
 * could not be done is an error AND a human task — never "nothing was open".
 */
async function endOpenUsesOfLikeness(svc: Svc, a: {
  brokerageId: string; likenessIds: readonly string[]; voiceIds: readonly string[]; agentIds?: readonly string[]; ownerUserIds?: readonly string[]
  revokedByUserId: string; reason: string; closeProviderSession?: ProviderSessionClosers | null
}): Promise<LiveLikenessReach> {
  const out: LiveLikenessReach = { liveSessionsEnded: [], embedSessionsEnded: [], providerClose: [], rendersCancelled: [], errors: [] }
  try {
    const { tearDownLikenessSessions } = await import("./live-session-metering")
    const t = await tearDownLikenessSessions(svc as never, {
      brokerageId: a.brokerageId, likenessIds: a.likenessIds, voiceIds: a.voiceIds, agentIds: a.agentIds, revokedByUserId: a.revokedByUserId,
      reason: { code: "likeness_withdrawn", detail: a.reason }, closeProviderSession: a.closeProviderSession ?? null,
    })
    out.liveSessionsEnded = t.liveSessionsEnded; out.embedSessionsEnded = t.embedSessionsEnded; out.providerClose = t.providerClose; out.errors.push(...t.errors)
    const { cancelQueuedRendersForLikeness } = await import("@/lib/remotion/registry")
    const r = await cancelQueuedRendersForLikeness(svc as never, {
      brokerageId: a.brokerageId, ownerUserIds: [...new Set([...t.ownerUserIds, ...(a.ownerUserIds ?? [])])], likenessIds: a.likenessIds, voiceIds: a.voiceIds,
      allOfOwners: (a.agentIds ?? []).length > 0, revokedByUserId: a.revokedByUserId, reason: a.reason,
    })
    out.rendersCancelled = r.cancelled; out.errors.push(...r.errors)
  } catch (e) {
    out.errors.push(`the open sessions and queued renders could not be reached: ${String((e as Error)?.message ?? e).slice(0, 200)}`)
  }
  return out
}

/**
 * THE ONE WRITER of a likeness-withdrawal task (lane TR2c). `tasks.assigned_to_agent_id` is NOT NULL (live 2026-12-23), so the
 * task goes to the brokerage's responsible person's agents row; where none exists no task is written, the loss is ledgered and
 * the admins told (lib/notifications/brokerage-admins.ts taskAssignee). Returns the id, or why nothing was written.
 */
async function writeLikenessTask(svc: Svc, brokerageId: string, title: string, detail: string): Promise<{ id: string | null; error: string | null }> {
  const { taskAssignee } = await import("@/lib/notifications/brokerage-admins")
  const who = await taskAssignee(svc, brokerageId, { title: title.slice(0, 200), body: detail, flow: "voice_revocation_task" })
  if (!who.agentId) return { id: null, error: who.error }
  const t = await svc.from("tasks").insert({
    brokerage_id: brokerageId, assigned_to_agent_id: who.agentId, title: title.slice(0, 200), description: detail, status: "pending", priority: "high",
    assignee_type: "agent", source: "voice_revocation", auto_generated: true, due_date: new Date().toISOString(),
  }).select("id").maybeSingle()
  if (t.error) return { id: null, error: t.error.message }
  const id = (t.data as { id?: string } | null)?.id ?? null
  return { id, error: id ? null : "no row returned" }
}

/**
 * DELETION AT A PROVIDER ACCOUNT IS PLATFORM STAFF'S (wave 160 LP2): the tenant cannot open the platform's ElevenLabs, D-ID or
 * Simli account, so the people who can get the staff bell. A bell is not a record (r8): every such deletion ALSO writes a task row
 * in the tenant's own words and a ledger entry, so it stays on a board until someone closes it. A task that cannot be written is
 * said, whether or not the bell rang.
 */
async function platformProviderTask(svc: Svc, brokerageId: string, withdrawal: string[], staffText: string, tenantTitle: string, tenantDetail: string = tenantTitle): Promise<{ told: boolean; id: string | null; error: string | null }> {
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const { createHash } = await import("node:crypto")
  return withActionLedger<{ told: boolean; id: string | null; error: string | null }>(
    { brokerageId, action: "voice.provider_deletion.task", actor: { type: "system" }, subject: { type: "brokerage", id: brokerageId }, riskClass: "LEGAL", reasonCode: "COMPLIANCE_NOTICE",
      reasonDetail: staffText.slice(0, 500),
      // Keyed on the WITHDRAWAL (the grant rows it withdrew): the same event is one task; withdrawing a new grant of the same face is a new one.
      idempotencyKey: `voice_provider_deletion:${brokerageId}:${createHash("sha256").update(`${[...withdrawal].sort().join(",")}|${staffText}`).digest("hex").slice(0, 20)}`, detail: { staff: staffText, withdrawal } },
    async () => {
      let told = 0
      try {
        const { notifyPlatformStaff } = await import("@/lib/notifications/platform-staff")
        told = await notifyPlatformStaff(svc, { type: "compliance_alert", title: "Delete at a provider: platform account", body: `Account ${brokerageId}. ${staffText}`, priority: "high", entityType: "brokerage", entityId: brokerageId })
      } catch (e) { console.error("[voice-consent] platform staff could not be told:", (e as Error)?.message) }
      return { told: told > 0, ...(await writeLikenessTask(svc, brokerageId, tenantTitle, tenantDetail)) }
    },
    {
      settle: (r) => ({ status: r.id ? "executed" : "failed", outcome: r.id ? (r.told ? "task_and_staff_told" : "task_only") : "task_not_written", error: r.error }),
      replay: (claim) => ({ told: false, id: null, error: claim.kind === "refused" ? claim.error : null }),
    },
    { client: svc },
  )
}

const HELD_BY_PLATFORM = "Platform staff hold the provider account: ask VIPAgents.ai support to do this."

export async function revokeClonedVoiceEverywhere(svc: Svc, a: {
  brokerageId: string
  voiceId: string
  revokedByUserId: string
  deleteProviderVoice?: ProviderDeletion | null
  closeProviderSession?: ProviderSessionClosers | null
  /** B-31: the retention schedule calls this door and deletes at the provider ITSELF, under its own ledger key with the ledger's
   *  retry (runLikenessRetentionSweep). The door then neither calls the provider nor writes the provider tasks for the voice or the
   *  faces; it says so in providerVoice. Every other caller leaves it unset. */
  providerDeletionBySchedule?: boolean
}): Promise<{ ok: true; reach: VoiceRevocationReach } | { ok: false; error: string }> {
  const w = await withdrawVoiceConsent(svc, a)
  if (!w.ok) return w
  const reach: VoiceRevocationReach = { consentRowsWithdrawn: w.withdrawn, narrationCacheRowsPurged: null, providerVoice: { attempted: false, reason: "" }, humanTasks: [], humanTaskIds: [], errors: [] }
  // Nothing was live in THIS tenant: nothing to withdraw (and no other tenant's cache or tasks are touched).
  if (w.withdrawn === 0) {
    reach.providerVoice = { attempted: false, reason: "no active consent in this account" }
    // WAVE 159 Dec 23 round B (lane MD2, P2-2) — THE TEARDOWN IS RETRYABLE. Once the rows were stamped, a second click found
    // nothing live and returned before the teardown — so after a transient failure (a refused session read, a render cancel
    // that lost a race) only the human task remained, and the face stayed on screen. A withdrawal of a voice THIS caller already
    // withdrew (or that is theirs) in THIS tenant re-runs ONLY the teardown — open sessions and queued renders — never the purge,
    // the provider deletion or a second task for what the first call already recorded. Someone else's voice: nothing runs.
    const prior = await svc.from("agent_voice_consents").select("id, revoked_by_user_id, voice_owner_user_id")
      .eq("brokerage_id", a.brokerageId).eq("elevenlabs_voice_id", a.voiceId).not("revoked_at", "is", null)
    if (prior.error) { reach.errors.push(`the withdrawn consent rows could not be read to retry the teardown: ${prior.error.message}`); return { ok: true, reach } }
    const mine = ((prior.data ?? []) as Array<{ id: string; revoked_by_user_id: string | null; voice_owner_user_id: string | null }>)
      .filter((r) => r.revoked_by_user_id === a.revokedByUserId || r.voice_owner_user_id === a.revokedByUserId)
    if (!mine.length) return { ok: true, reach }
    const faces = await readTwinGrantTerms(svc, { ids: mine.map((r) => r.id) })
    if (faces.ledger === "unreadable") reach.errors.push(`the faces this grant covered could not be read: ${faces.error}`)
    reach.liveReach = await endOpenUsesOfLikeness(svc, {
      brokerageId: a.brokerageId, likenessIds: faces.ledger === "unreadable" ? [] : [...new Set(faces.rows.flatMap((r) => r.likenessIds))], voiceIds: [a.voiceId],
      revokedByUserId: a.revokedByUserId, reason: `the cloned voice ${a.voiceId} was withdrawn by its owner (teardown retried)`, closeProviderSession: a.closeProviderSession ?? null,
    })
    if (reach.liveReach.errors.length) {
      reach.errors.push(...reach.liveReach.errors)
      const title = `End every open live session and queued render using voice ${a.voiceId} by hand — the retried teardown was refused (${reach.liveReach.errors[0].slice(0, 120)}). Every new turn and render is still refused by the consent gate.`
      const t = await writeLikenessTask(svc, a.brokerageId, title, title)
      if (t.id) reach.humanTaskIds.push(t.id)
      else reach.errors.push(`human task not written: ${t.error}`)
    }
    return { ok: true, reach }
  }
  // Work only platform staff can do (the provider account is the platform's). The tenant words say so; staff get the detail.
  const forPlatform = new Map<string, string>()
  const platformOnly = (tenantWords: string, staffWords: string) => { reach.humanTasks.push(tenantWords); forPlatform.set(tenantWords, staffWords) }
  const purge = await svc.from("narration_cache").delete().eq("brokerage_id", a.brokerageId).eq("voice_id", a.voiceId).select("id")
  if (purge.error) {
    reach.errors.push(`narration cache not purged: ${purge.error.message}`)
    reach.humanTasks.push(`Delete the cached narration for voice ${a.voiceId} (narration_cache, this account) — the automatic purge was refused. Renders are still refused by the consent gate.`)
  } else reach.narrationCacheRowsPurged = (purge.data ?? []).length
  if (a.providerDeletionBySchedule) {
    reach.providerVoice = { attempted: false, reason: "the retention schedule deletes it at the provider and retries a failure (runLikenessRetentionSweep)" }
  } else if (a.deleteProviderVoice) {
    try {
      const r = await a.deleteProviderVoice(a.voiceId)
      const deleted = r.httpStatus !== null && r.httpStatus >= 200 && r.httpStatus < 300
      reach.providerVoice = { attempted: true, httpStatus: r.httpStatus, deleted, body: r.body }
      if (!deleted) platformOnly(`The provider did not confirm deleting voice ${a.voiceId}. ${HELD_BY_PLATFORM}`, `The provider did not confirm deleting voice ${a.voiceId} (HTTP ${r.httpStatus ?? "none"}). Delete it in the platform's provider account by hand.`)
    } catch (e) {
      reach.providerVoice = { attempted: true, httpStatus: null, deleted: false, body: String((e as Error)?.message ?? e) }
      platformOnly(`Deleting voice ${a.voiceId} at the provider failed before an answer came back. ${HELD_BY_PLATFORM}`, `Deleting voice ${a.voiceId} failed before an answer came back. Check the platform's provider account and delete it by hand.`)
    }
  } else {
    reach.providerVoice = { attempted: false, reason: "no verified provider deletion call is wired" }
    platformOnly(`Ask VIPAgents.ai support to delete voice ${a.voiceId} (its owner withdrew consent). Until then it cannot speak here: every route asks the consent gate. ${HELD_BY_PLATFORM}`, `Delete voice ${a.voiceId} from the platform's ElevenLabs account (its owner withdrew consent).`)
  }
  // Wave 159 (Y8, DG-02): the FACES the withdrawn grant covered leave with it — the gate refuses them at once (the row is
  // withdrawn), and the provider-side deletion is a workflow record a person completes (no verified D-ID deletion call).
  const faces = await readTwinGrantTerms(svc, { ids: w.ids ?? [] })
  if (faces.ledger === "unreadable") reach.errors.push(`the faces this grant covered could not be read: ${faces.error}`)
  else if (!a.providerDeletionBySchedule) for (const f of new Set(faces.rows.flatMap((r) => r.likenessIds))) {
    platformOnly(`Ask VIPAgents.ai support to delete the twin's face ${f} (voice clone ${a.voiceId}) at its provider (D-ID / Simli) — its owner withdrew the grant. Until then it cannot appear here: every route asks the grant ledger. ${HELD_BY_PLATFORM}`, `Delete the twin's face ${f} at its provider (D-ID / Simli): its owner withdrew the grant.`)
  }
  // Z16 (lane MD): the sessions open on screen NOW, and the renders queued, end with the grant.
  reach.liveReach = await endOpenUsesOfLikeness(svc, {
    brokerageId: a.brokerageId, likenessIds: faces.ledger === "unreadable" ? [] : [...new Set(faces.rows.flatMap((r) => r.likenessIds))], voiceIds: [a.voiceId],
    revokedByUserId: a.revokedByUserId, reason: `the cloned voice ${a.voiceId} was withdrawn by its owner`, closeProviderSession: a.closeProviderSession ?? null,
  })
  if (reach.liveReach.errors.length) {
    reach.errors.push(...reach.liveReach.errors)
    reach.humanTasks.push(`End every open live session and queued render using voice ${a.voiceId} by hand — the automatic teardown was refused (${reach.liveReach.errors[0].slice(0, 120)}). Every new turn and render is still refused by the consent gate.`)
  }
  // Each human task is a REAL task row a person sees on the brokerage's task board — never only a string in a JSON column.
  for (const title of reach.humanTasks) {
    const staff = forPlatform.get(title)
    const t = staff ? await platformProviderTask(svc, a.brokerageId, w.ids ?? [], staff, title) : { told: false, ...(await writeLikenessTask(svc, a.brokerageId, title, title)) }
    if (t.id) reach.humanTaskIds.push(t.id)
    else if (t.error) reach.errors.push(`human task not written: ${t.error}`)
  }
  if (w.ids?.length) {
    const stamp = await svc.from("agent_voice_consents").update({ revocation_reach: reach })
      .in("id", w.ids).eq("brokerage_id", a.brokerageId).select("id")
    if (stamp.error) reach.errors.push(`revocation reach not stamped on the consent row: ${stamp.error.message}`)
  }
  return { ok: true, reach }
}

/**
 * A FACE'S GRANT IS WITHDRAWN (wave 159, Y8 — DG-02). The face-only counterpart of revokeClonedVoiceEverywhere: every live
 * ledger row naming this face in this tenant is stamped withdrawn (every gate obeys it on the next render, call or playback);
 * a row that also covers a cloned voice goes through revokeClonedVoiceEverywhere, so its narration and provider voice are
 * reached too; the provider-side deletion of the face is a HUMAN TASK (the provider step is owner-held — no verified call).
 * An unapplied ledger is said as such (there is no grant row to withdraw); a refused read fails closed.
 */
export async function revokeTwinLikenessEverywhere(svc: Svc, a: { brokerageId: string; likenessId: string; revokedByUserId: string; deleteProviderVoice?: ProviderDeletion | null; closeProviderSession?: ProviderSessionClosers | null }):
  Promise<{ ok: true; withdrawn: number; humanTaskIds: string[]; voices: string[]; errors: string[]; liveReach?: LiveLikenessReach } | { ok: false; error: string }> {
  const g = await readTwinGrantTerms(svc, { brokerageId: a.brokerageId, likenessId: a.likenessId })
  if (g.ledger === "unreadable") return { ok: false, error: "The twin grant couldn't be read, so nothing was withdrawn. Please try again shortly." }
  if (g.ledger === "not_applied") return { ok: false, error: "The twin grant record isn't switched on yet (a platform update is pending), so there is no face grant to withdraw." }
  const standing = g.rows.filter((r) => !r.revokedAt)
  const voices = [...new Set(standing.map((r) => r.voiceId).filter((x): x is string => !!x))]
  let withdrawn = 0
  const humanTaskIds: string[] = []
  const errors: string[] = []
  for (const voiceId of voices) {
    const r = await revokeClonedVoiceEverywhere(svc, { brokerageId: a.brokerageId, voiceId, revokedByUserId: a.revokedByUserId, deleteProviderVoice: a.deleteProviderVoice ?? null, closeProviderSession: a.closeProviderSession ?? null })
    if (!r.ok) return r
    withdrawn += r.reach.consentRowsWithdrawn
    humanTaskIds.push(...r.reach.humanTaskIds)
    errors.push(...r.reach.errors) // lane TR2c: a task the voice door could not write is this answer's error too
  }
  const faceOnly = standing.filter((r) => !r.voiceId).map((r) => r.id)
  const w = await withdrawRowsById(svc, { brokerageId: a.brokerageId, ids: faceOnly, revokedByUserId: a.revokedByUserId })
  if (!w.ok) return w
  withdrawn += w.ids.length
  if (w.ids.length) {
    const why = "its owner withdrew the grant. Until then it cannot appear here: every route asks the grant ledger."
    const t = await platformProviderTask(svc, a.brokerageId, w.ids, `Delete the twin's face ${a.likenessId} at its provider (D-ID / Simli): ${why}`, `Ask VIPAgents.ai support to delete the twin's face ${a.likenessId} at its provider (D-ID / Simli): ${why} ${HELD_BY_PLATFORM}`)
    if (t.id) humanTaskIds.push(t.id)
    else if (t.error) errors.push(`human task not written: ${t.error}`)
  }
  // Z16 (lane MD): a face withdrawn here leaves every open session NOW (its voices were reached by the voice door above).
  // RETRYABLE (lane MD2, P2-2): a face whose every grant row in this tenant was ALREADY withdrawn (a second click after a
  // teardown that failed) re-runs the teardown — the sessions and renders only; nothing is withdrawn or tasked twice. The voices
  // are then every voice the face's rows named (the standing set is empty by then).
  const retry = withdrawn === 0 && g.rows.length > 0 && g.rows.every((r) => !!r.revokedAt)
  const teardownVoices = retry ? [...new Set(g.rows.map((r) => r.voiceId).filter((x): x is string => !!x))] : voices
  let liveReach: LiveLikenessReach | undefined
  if (withdrawn > 0 || retry) {
    liveReach = await endOpenUsesOfLikeness(svc, {
      brokerageId: a.brokerageId, likenessIds: [a.likenessId], voiceIds: teardownVoices, revokedByUserId: a.revokedByUserId,
      reason: `the twin's face ${a.likenessId} was withdrawn by its owner`, closeProviderSession: a.closeProviderSession ?? null,
    })
    if (liveReach.errors.length) {
      errors.push(...liveReach.errors)
      const title = `End every open live session and queued render showing face ${a.likenessId} by hand — the automatic teardown was refused. New sessions are still refused by the grant ledger.`
      const t = await writeLikenessTask(svc, a.brokerageId, title, `${title} (${liveReach.errors.join("; ").slice(0, 400)})`)
      if (t.id) humanTaskIds.push(t.id)
      else errors.push(`human task not written: ${t.error}`)
    }
  }
  return { ok: true, withdrawn, humanTaskIds, voices, errors, liveReach }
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
  /** Z16 (lane MD): the open sessions ended and the queued renders cancelled when the agent left. */
  liveReach?: LiveLikenessReach
}

export interface LikenessDeletionSeams {
  deleteProviderVoice?: ProviderDeletion | null
  deleteSimliFace?: ProviderDeletion | null
  /** Z16: the face-render adapters' session-close seam (lib/live-agent/face-render.ts providerSessionClosers). */
  closeProviderSession?: ProviderSessionClosers | null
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
  const ownTasks: Array<{ title: string; detail: string; staff?: string }> = []
  const task = (title: string, detail: string = title, staff?: string) => ownTasks.push({ title, detail, staff })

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
    const r = await revokeClonedVoiceEverywhere(svc, { brokerageId: a.brokerageId, voiceId, revokedByUserId: a.revokedByUserId, deleteProviderVoice: a.deleteProviderVoice ?? null, closeProviderSession: a.closeProviderSession ?? null })
    if (r.ok) out.voices.push({ voiceId, reach: r.reach })
    else {
      out.voices.push({ voiceId, reach: null, error: r.error })
      out.errors.push(`voice ${voiceId}: ${r.error}`)
      task("Withdraw the departed agent's cloned-voice consent by hand — the automatic withdrawal was refused.",
        `Withdraw consent for cloned voice ${voiceId} by hand (Settings → Twin Studio) — the automatic withdrawal was refused.`)
    }
  }

  // ── Wave 159 (Y8, DG-02): grants that cover only a FACE (no voice) — withdrawn too, so the ledger refuses them at once ──────
  const withdrawnFaceGrants: string[] = []
  const faceGrants = await readTwinGrantTerms(svc, { brokerageId: a.brokerageId, agentId: a.agentId })
  if (faceGrants.ledger === "unreadable") {
    out.errors.push(`face grants could not be listed: ${faceGrants.error}`)
    task("Withdraw the departed agent's face grants by hand (Settings → Twin Studio) — the automatic withdrawal could not read them.")
  } else if (faceGrants.ledger === "applied") {
    const ids = faceGrants.rows.filter((r) => !r.revokedAt && !r.voiceId).map((r) => r.id)
    const w = await withdrawRowsById(svc, { brokerageId: a.brokerageId, ids, revokedByUserId: a.revokedByUserId })
    if (!w.ok) { out.errors.push(`face grants not withdrawn: ${w.error}`); task("Withdraw the departed agent's face grants by hand — the automatic withdrawal was refused.") }
    else if (w.ids.length !== ids.length) out.errors.push(`face grants: ${ids.length} standing, ${w.ids.length} withdrawn`)
    if (w.ok) withdrawnFaceGrants.push(...w.ids)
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
          task("Ask VIPAgents.ai support to delete the departed agent's live face (Simli).",
            `Simli face ${faceId} has to be deleted (its agent left the brokerage). ${HELD_BY_PLATFORM}`,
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
        const ids = [row.did_avatar_id ? `avatar ${row.did_avatar_id}` : null, row.did_agent_id ? `agent ${row.did_agent_id}` : null].filter(Boolean).join(" and ")
        task("Ask VIPAgents.ai support to delete the departed agent's video twin (D-ID).",
          `The departed agent's D-ID ${ids} has to be deleted. ${HELD_BY_PLATFORM}`,
          `Delete the departed agent's D-ID ${ids} in the platform's D-ID account — no verified D-ID deletion call is wired here.`)
      }
    }
  }

  // ── Z16 (wave 159 Dec 23, lane MD): every session the departed agent has OPEN ends now, and every avatar / voiceover render
  //    they queued is cancelled — whichever twin or voice it shows (an agent leaving takes all of them).
  out.liveReach = await endOpenUsesOfLikeness(svc, {
    brokerageId: a.brokerageId, agentIds: [a.agentId], ownerUserIds: a.userId ? [a.userId] : [], voiceIds: [...voiceIds],
    likenessIds: assets.error ? [] : ((assets.data ?? []) as Array<{ simli_face_id: string | null; did_avatar_id: string | null }>).flatMap((r) => [r.did_avatar_id, r.simli_face_id]).filter((x): x is string => !!x),
    revokedByUserId: a.revokedByUserId, reason: "the agent left the brokerage", closeProviderSession: a.closeProviderSession ?? null,
  })
  if (out.liveReach.errors.length) {
    out.errors.push(...out.liveReach.errors)
    task("End the departed agent's open live sessions and queued avatar renders by hand — the automatic teardown was refused.",
      `End the departed agent's open live sessions and queued avatar or voiceover renders by hand — the automatic teardown was refused (${out.liveReach.errors.join("; ").slice(0, 300)}).`)
  }

  // The voice door wrote its own human tasks; these are the ones this door owes. Each is a REAL task row (same table, same shape).
  for (const v of out.voices) if (v.reach) { out.humanTasks.push(...v.reach.humanTasks); out.humanTaskIds.push(...v.reach.humanTaskIds); out.errors.push(...v.reach.errors.map((e) => `voice ${v.voiceId}: ${e}`)) }
  for (const { title, detail, staff } of ownTasks) {
    out.humanTasks.push(detail)
    const t = staff ? await platformProviderTask(svc, a.brokerageId, [...voiceIds, ...withdrawnFaceGrants], staff, title, detail) : { told: false, ...(await writeLikenessTask(svc, a.brokerageId, title, detail)) }
    if (t.id) out.humanTaskIds.push(t.id)
    else if (t.error) out.errors.push(`human task not written: ${t.error}`)
  }
  return out
}

// ── THE LIKENESS RETENTION SCHEDULE (clearance memo string B-31; 03 §4, 07 §6) ─────────────────────────────────────────────────
//
// The owner's "Keep no clock" (OI-W160-6) governs every record EXCEPT a biometric identifier: a voice model, a face model and the
// voice samples behind them are destroyed when the purpose for collecting them ends, and in any case within 3 years of the
// person's last interaction (740 ILCS 14/15(a) — from earlier reading, unverified 2026-12-30; Tex. Bus. & Com. Code § 503.001(c)(3),
// not re-read). This is the one scheduled destruction in the product, and it runs through the doors above — nothing here is a
// second revocation path:
//   · the purpose ends when the release is withdrawn (withdrawMyVoiceConsent → revokeClonedVoiceEverywhere), when the seat ends
//     (agent-deactivation → revokeAgentLikenessEverywhere), or when the release EXPIRES — the expired release is withdrawn here;
//   · 3 years: a release whose person has not interacted for LIKENESS_RETENTION_TRIGGER_DAYS (3 years less the 30-day destruction
//     window, so the window closes on time) is withdrawn here. "Interaction" is the latest of: the release, the provider check,
//     the owner's last visit to the dashboard, and the last use of narration in that voice. Other uses (a face render, a live
//     session) are NOT counted — so a release can be withdrawn EARLIER than the law requires, never later (the safe direction);
//   · within 30 days: a withdrawal whose provider deletion is not confirmed and whose deletion tasks are not completed is escalated
//     ONCE to platform staff LIKENESS_DESTRUCTION_ESCALATE_DAYS after it (the existing provider-deletion task and ledger row).
// Protective only (withdrawing and escalating spend nothing and send nothing to a consumer), idempotent per row and stage (the
// ledger key), fail closed (an unreadable read refuses the tick and says so — it is never "nothing due").

export const LIKENESS_RETENTION_LIMIT_DAYS = 3 * 365
export const LIKENESS_DESTRUCTION_WINDOW_DAYS = 30
export const LIKENESS_RETENTION_TRIGGER_DAYS = LIKENESS_RETENTION_LIMIT_DAYS - LIKENESS_DESTRUCTION_WINDOW_DAYS
export const LIKENESS_DESTRUCTION_ESCALATE_DAYS = 20
const DAY_MS = 86_400_000

export interface LikenessRetentionRow {
  id: string
  brokerage_id: string | null
  agent_id?: string | null
  elevenlabs_voice_id?: string | null
  voice_owner_user_id?: string | null
  consented_by_user_id?: string | null
  consented_at?: string | null
  created_at?: string | null
  provider_verified_at?: string | null
  expires_at?: string | null
  likeness_ids?: string[] | null
}

/** PURE: the latest interaction among the given times (unparseable times ignored); null when none parses.
 *
 *  @proofSeam scripts/wave159-l-guard.ts O5 drives a set with an unreadable time; the production caller is runLikenessRetentionSweep below. */
export function latestInteraction(times: ReadonlyArray<string | null | undefined>): string | null {
  let best = -Infinity
  for (const t of times) { const ms = Date.parse(String(t ?? "")); if (Number.isFinite(ms) && ms > best) best = ms }
  return Number.isFinite(best) ? new Date(best).toISOString() : null
}

/** PURE — IS THIS LIVE RELEASE DUE FOR DESTRUCTION? `expired` when its release has ended; `inactive` when the person's last
 *  interaction is LIKENESS_RETENTION_TRIGGER_DAYS old or more; null when it is not due. A row with no readable interaction time
 *  at all is due (fail closed: a biometric identifier nobody can date is not kept on an open clock).
 *
 *  @proofSeam scripts/wave159-l-guard.ts drives expired, inactive, recent and undated rows; the production caller is runLikenessRetentionSweep below. */
export function likenessRetentionDue(row: Pick<LikenessRetentionRow, "expires_at">, lastInteractionIso: string | null, now: Date): "expired" | "inactive" | null {
  const exp = Date.parse(String(row.expires_at ?? ""))
  if (Number.isFinite(exp) && exp <= now.getTime()) return "expired"
  const last = Date.parse(String(lastInteractionIso ?? ""))
  if (!Number.isFinite(last)) return "inactive"
  return now.getTime() - last >= LIKENESS_RETENTION_TRIGGER_DAYS * DAY_MS ? "inactive" : null
}

/** PURE — IS THIS WITHDRAWAL'S DESTRUCTION OVERDUE? True when it was withdrawn LIKENESS_DESTRUCTION_ESCALATE_DAYS ago or more
 *  (and less than a year ago — older rows were escalated in their time), its provider deletion was not confirmed, and not every
 *  deletion task it wrote is completed.
 *
 *  @proofSeam scripts/wave159-l-guard.ts O5 drives a recent, an overdue, a confirmed and a completed withdrawal; the production caller is runLikenessRetentionSweep below. */
export function likenessDestructionOverdue(revokedAt: string | null | undefined, reach: { providerVoice?: { deleted?: boolean } | null; humanTaskIds?: string[] | null; retentionSchedule?: { scope?: string; pending?: Array<{ kind: string; deleted: boolean; taskId?: string | null }> } | null } | null | undefined, taskStatus: ReadonlyMap<string, string>, now: Date): boolean {
  const at = Date.parse(String(revokedAt ?? ""))
  if (!Number.isFinite(at)) return false
  const age = now.getTime() - at
  if (age < LIKENESS_DESTRUCTION_ESCALATE_DAYS * DAY_MS || age > 365 * DAY_MS) return false
  const done = (id: string | null | undefined) => !!id && ["completed", "done"].includes(String(taskStatus.get(id) ?? ""))
  const ids = reach?.humanTaskIds ?? []
  const sched = reach?.retentionSchedule
  // The schedule closed only this row (the model stays with another live grant): nothing of it is owed a destruction.
  if (sched?.scope === "close_own_row") return false
  // The schedule destroyed it: finished when every deletion it owes is confirmed (a D-ID face: its task completed) and every task
  // the withdrawal door wrote is completed.
  if (sched?.scope === "destroy") return !((sched.pending ?? []).every((p) => p.deleted || done(p.taskId)) && ids.every(done))
  // Any other withdrawal: every deletion task it wrote is completed, or (no task was needed) the provider confirmed the deletion.
  const tasksDone = ids.length > 0 && ids.every(done)
  const finished = tasksDone || (ids.length === 0 && reach?.providerVoice?.deleted === true)
  return !finished
}

export interface LikenessRetentionResult {
  ok: boolean
  error?: string
  examined: number
  /** `closedOnly`: the row was closed and nothing destroyed (not the person's own grant, or another live grant names the model). */
  withdrawn: Array<{ rowId: string; brokerageId: string; reason: "expired" | "inactive"; samplesDeleted: number | null; closedOnly?: true }>
  escalated: string[]
  errors: string[]
}

/** PURE: the person's own grant — given by a person (staff-recorded evidence names no consenter, so it is never one) who is the
 *  voice's owner wherever an owner is named. Only an own grant reaching its limit destroys the model. */
function isOwnGrant(row: Pick<LikenessRetentionRow, "consented_by_user_id" | "voice_owner_user_id">): boolean {
  return !!row.consented_by_user_id && (!row.voice_owner_user_id || row.consented_by_user_id === row.voice_owner_user_id)
}

/** Every OTHER live grant naming this release's voice or any of its faces, in any tenant: the provider account is the platform's
 *  one, so a deletion there reaches every tenant that holds the same model. A refused read is an error (fail closed: nothing is
 *  destroyed on a read that could not see). */
async function otherLiveGrants(svc: Svc, row: Pick<LikenessRetentionRow, "id" | "elevenlabs_voice_id" | "likeness_ids">, now: Date): Promise<{ error: string | null; ids: string[] }> {
  const ids = new Set<string>()
  const cols = "id, brokerage_id, consented_by_user_id, expires_at, revoked_at"
  const keep = (rs: Array<{ id: string; consented_by_user_id: string | null; expires_at: string | null; revoked_at: string | null }>) => {
    for (const r of rs) if (r.id !== row.id && grantRowIsLive({ revokedAt: r.revoked_at, consentedByUserId: r.consented_by_user_id, expiresAt: r.expires_at }, now)) ids.add(r.id)
  }
  if (row.elevenlabs_voice_id) {
    const v = await svc.from("agent_voice_consents").select(cols).eq("elevenlabs_voice_id", row.elevenlabs_voice_id).is("revoked_at", null)
    if (v.error) return { error: `the other grants of this voice could not be read: ${v.error.message}`, ids: [] }
    keep(v.data ?? [])
  }
  for (const f of row.likeness_ids ?? []) {
    const g = await svc.from("agent_voice_consents").select(cols).contains("likeness_ids", [f]).is("revoked_at", null)
    if (g.error) return { error: `the other grants of face ${f} could not be read: ${g.error.message}`, ids: [] }
    keep(g.data ?? [])
  }
  return { error: null, ids: [...ids] }
}

/** One provider deletion the schedule owes for a release it destroyed. `did_face`: no verified deletion call exists, so it is a
 *  platform-staff task, done when that task is completed. */
interface ScheduledDeletion { kind: "voice" | "simli_face" | "did_face"; providerId: string; deleted: boolean; attempted?: boolean; httpStatus?: number | null; error?: string | null; assetId?: string | null; taskId?: string | null; loopStopped?: boolean }
/** What the schedule did to a release, kept on the row (revocation_reach.retentionSchedule): the row names its own history. */
interface ScheduleStamp {
  by: "likeness_retention"; reason: "expired" | "inactive"; at: string; scope: "destroy" | "close_own_row"; revokedBy: string; pending: ScheduledDeletion[]
  /** ONE ESCALATION PER RELEASE: set when the release is handed to a person — by the ledger's loop stop (the OS health supervisor's
   *  `ledger_loop_stops` incident) or by the overdue task below. Once set, the schedule neither retries nor escalates it again. */
  escalated?: "ledger_loop_stop" | "overdue_task"
}

/** Merge the schedule's stamp (and, after a provider attempt, the voice's provider answer) onto the row's revocation_reach,
 *  counted: an update that matched nothing is said. Returns the error, or null. */
async function stampSchedule(svc: Svc, brokerageId: string, rowId: string, stamp: ScheduleStamp, providerVoice?: VoiceRevocationReach["providerVoice"]): Promise<string | null> {
  const cur = await svc.from("agent_voice_consents").select("revocation_reach").eq("id", rowId).eq("brokerage_id", brokerageId).maybeSingle()
  if (cur.error) return `the schedule's record could not be read: ${cur.error.message}`
  const reach = ((cur.data as { revocation_reach?: Record<string, unknown> | null } | null)?.revocation_reach ?? {}) as Record<string, unknown>
  // A deletion another run already confirmed stays confirmed (two runs at once: the later write never un-confirms the earlier).
  const was = (reach.retentionSchedule as ScheduleStamp | undefined)?.pending ?? []
  const pending = stamp.pending.map((p) => was.some((w) => w.kind === p.kind && w.providerId === p.providerId && w.deleted) && !p.deleted ? { ...was.find((w) => w.kind === p.kind && w.providerId === p.providerId)! } : p)
  const keepVoice = !!(reach.providerVoice as { deleted?: boolean } | undefined)?.deleted && providerVoice && !(providerVoice as { deleted?: boolean }).deleted
  const up = await svc.from("agent_voice_consents").update({ revocation_reach: { ...reach, retentionSchedule: { ...stamp, pending, ...((reach.retentionSchedule as ScheduleStamp | undefined)?.escalated && !stamp.escalated ? { escalated: (reach.retentionSchedule as ScheduleStamp).escalated } : {}) }, ...(providerVoice && !keepVoice ? { providerVoice } : {}) } })
    .eq("id", rowId).eq("brokerage_id", brokerageId).select("id")
  if (up.error) return `the schedule's record was not written: ${up.error.message}`
  return (up.data ?? []).length === 1 ? null : `the schedule's record matched ${(up.data ?? []).length} rows`
}

/** The deletions a destroyed release owes: its voice, each face that is a Simli face of this tenant (agent_avatar_assets), and any
 *  other face (D-ID: no verified deletion call — scheduledProviderDelete makes it a platform task). A refused read counts the face
 *  as one with no deletion call (fail closed: a person deletes it). */
async function scheduledDeletionsFor(svc: Svc, brokerageId: string, row: LikenessRetentionRow): Promise<{ items: ScheduledDeletion[]; error: string | null }> {
  const items: ScheduledDeletion[] = []
  let error: string | null = null
  if (row.elevenlabs_voice_id) items.push({ kind: "voice", providerId: row.elevenlabs_voice_id, deleted: false })
  for (const f of row.likeness_ids ?? []) {
    const a = await svc.from("agent_avatar_assets").select("id").eq("brokerage_id", brokerageId).eq("simli_face_id", f).limit(1)
    if (!a.error && (a.data ?? []).length) { items.push({ kind: "simli_face", providerId: f, deleted: false, assetId: String((a.data as Array<{ id: string }>)[0].id) }); continue }
    if (a.error) error = `face ${f} could not be matched to a Simli face (${a.error.message}); it is a platform task`
    items.push({ kind: "did_face", providerId: f, deleted: false })
  }
  return { items, error }
}

/** ONE provider deletion, under its own ledger key: executed on the provider's 2xx; a refusal or an unreachable provider is
 *  `failed`, which the next tick's claim re-claims (the ledger's retry), until LEDGER_FAILURE_LOOP_CAP identical failures stop it and
 *  the OS health supervisor hands it to a person. A replay of an executed key is "already deleted" — the provider is never called
 *  twice. A provider that is not configured (no key: nothing was sent) is `skipped` and becomes ONE platform-staff task, as the
 *  withdrawal doors do; so is a face with no verified deletion call (D-ID). Such an item is done when its task is completed. */
async function scheduledProviderDelete(svc: Svc, brokerageId: string, rowId: string, item: ScheduledDeletion, seams: LikenessDeletionSeams): Promise<ScheduledDeletion> {
  const viaTask = async (why: string): Promise<ScheduledDeletion> => {
    if (item.taskId) {
      const t = await svc.from("tasks").select("status").eq("id", item.taskId).maybeSingle()
      return { ...item, deleted: !t.error && ["completed", "done"].includes(String((t.data as { status?: string } | null)?.status ?? "")) }
    }
    const what = item.kind === "voice" ? `the cloned voice ${item.providerId} at ElevenLabs` : `the face ${item.providerId} at ${item.kind === "simli_face" ? "Simli" : "its provider (D-ID or Simli)"}`
    const t = await platformProviderTask(svc, brokerageId, [rowId], `Retention schedule: delete ${what} — its release reached its retention limit and ${why}.`,
      "Ask VIPAgents.ai support to delete a voice or face model at its provider: its release reached the retention limit.")
    return { ...item, deleted: false, taskId: t.id ?? null, error: t.id ? `${why}; a platform-staff task was written` : (t.error ?? "the task was not written") }
  }
  if (item.kind === "did_face") return viaTask("no verified deletion call reaches it")
  const deleter = item.kind === "voice" ? seams.deleteProviderVoice : seams.deleteSimliFace
  if (!deleter) return viaTask("no provider deleter is configured (its key is not set)")
  if (item.taskId) return viaTask("the provider is not configured")
  const provider = item.kind === "voice" ? "elevenlabs" : "simli"
  const { withActionLedger, LEDGER_LOOP_STOPPED } = await import("@/lib/kernel/action-ledger")
  type Try = { deleted: boolean; attempted: boolean; sent: boolean; httpStatus: number | null; error: string | null; loopStopped?: boolean }
  const r = await withActionLedger<Try>(
    { brokerageId, action: "voice.retention.provider_delete", actor: { type: "system" }, subject: { type: "voice_consent", id: rowId }, riskClass: "LEGAL", reasonCode: "COMPLIANCE_NOTICE",
      reasonDetail: `retention schedule: delete the ${item.kind === "voice" ? "voice" : "face"} at ${provider}`, idempotencyKey: `likeness_retention_provider:${brokerageId}:${item.kind}:${item.providerId}`,
      detail: { kind: item.kind, provider_id: item.providerId } },
    async () => {
      try {
        const d = await deleter(item.providerId)
        const ok = d.httpStatus !== null && d.httpStatus >= 200 && d.httpStatus < 300
        if (d.httpStatus === null) return { deleted: false, attempted: true, sent: false, httpStatus: null, error: `${provider} is not configured; nothing was sent` }
        return { deleted: ok, attempted: true, sent: true, httpStatus: d.httpStatus, error: ok ? null : `${provider} did not confirm the deletion (HTTP ${d.httpStatus})` }
      } catch (e) {
        return { deleted: false, attempted: true, sent: true, httpStatus: null, error: `${provider} could not be reached: ${String((e as Error)?.message ?? e).slice(0, 160)}` }
      }
    },
    {
      settle: (x) => ({ status: x.deleted ? "executed" : x.sent ? "failed" : "skipped", outcome: x.deleted ? "provider_deleted" : x.sent ? `provider_not_deleted_http_${x.httpStatus ?? "none"}` : "provider_not_configured",
        provider, providerRef: item.providerId, error: x.error }),
      replay: (claim) => claim.kind === "replay"
        ? { deleted: true, attempted: false, sent: false, httpStatus: null, error: null }
        : { deleted: false, attempted: false, sent: false, httpStatus: null, loopStopped: claim.kind === "refused" && claim.error.startsWith(LEDGER_LOOP_STOPPED),
            error: claim.kind === "refused" ? claim.error : claim.kind === "in_flight" ? "another run is deleting it now" : "an earlier attempt's answer is unknown; a person reconciles it" },
    },
    { client: svc },
  )
  if (r.attempted && !r.sent) return viaTask("the provider is not configured (nothing was sent)")
  if (r.deleted && item.kind === "simli_face" && item.assetId) {
    const clear = await svc.from("agent_avatar_assets").update({ simli_face_id: null, updated_at: new Date().toISOString() })
      .eq("id", item.assetId).eq("brokerage_id", brokerageId).eq("simli_face_id", item.providerId).select("id")
    if (clear.error) return { ...item, deleted: true, attempted: true, error: `deleted at Simli; the cached face id was not cleared: ${clear.error.message}` }
  }
  return { ...item, deleted: r.deleted, attempted: r.attempted || !!item.attempted, httpStatus: r.attempted ? r.httpStatus : item.httpStatus ?? null, error: r.error, ...(r.loopStopped ? { loopStopped: true } : {}) }
}

/** Delete the voice samples behind a withdrawn voice (bucket twin-voice-samples, `<tenant>/<agent or "isa">/`), only when no other
 *  live release of the same person in the same tenant still uses that folder; otherwise, or on any refusal, a task says so. */
async function deleteVoiceSamples(svc: Svc, row: LikenessRetentionRow): Promise<{ deleted: number | null; error: string | null }> {
  const brokerageId = String(row.brokerage_id ?? "")
  const scope = row.agent_id ? String(row.agent_id) : "isa"
  const base = svc.from("agent_voice_consents").select("id").eq("brokerage_id", brokerageId).is("revoked_at", null).neq("id", row.id)
  const others = await (row.agent_id ? base.eq("agent_id", row.agent_id) : base.is("agent_id", null)).limit(1)
  if (others.error) return { deleted: null, error: `other releases could not be read: ${others.error.message}` }
  if ((others.data ?? []).length) return { deleted: null, error: "another live release still uses this voice-sample folder" }
  try {
    const bucket = (svc as any).storage.from("twin-voice-samples")
    const listed = await bucket.list(`${brokerageId}/${scope}`, { limit: 1000 })
    if (listed.error) return { deleted: null, error: `the voice samples could not be listed: ${listed.error.message}` }
    const paths = ((listed.data ?? []) as Array<{ name: string }>).map((f) => `${brokerageId}/${scope}/${f.name}`)
    if (!paths.length) return { deleted: 0, error: null }
    const removed = await bucket.remove(paths)
    if (removed.error) return { deleted: null, error: `the voice samples could not be deleted: ${removed.error.message}` }
    return { deleted: ((removed.data ?? []) as unknown[]).length, error: null }
  } catch (e) {
    return { deleted: null, error: `the voice samples could not be reached: ${String((e as Error)?.message ?? e).slice(0, 160)}` }
  }
}

/**
 * THE RETENTION SWEEP (B-31). One tick: withdraw every live release that is due (expired, or 3 years less the destruction window
 * since the person's last interaction) through the existing withdrawal doors, delete its voice samples, and escalate once every
 * withdrawal whose provider deletion is still not done LIKENESS_DESTRUCTION_ESCALATE_DAYS after it. Called by the cron route
 * app/api/cron/likeness-retention (lib/kernel/cron-dispatch.ts). `seams` are the provider deleters the cron binds; without them
 * the doors write the platform-staff deletion task instead of claiming a deletion.
 */
export async function runLikenessRetentionSweep(svc: Svc, now: Date = new Date(), seams: LikenessDeletionSeams = {}): Promise<LikenessRetentionResult> {
  const out: LikenessRetentionResult = { ok: true, examined: 0, withdrawn: [], escalated: [], errors: [] }
  const refuse = (error: string): LikenessRetentionResult => ({ ...out, ok: false, error })
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")

  // ── 1. live releases (and staff-recorded evidence awaiting confirmation: it holds biometric data too) ────────────────────
  const live = await svc.from("agent_voice_consents")
    .select("id, brokerage_id, agent_id, elevenlabs_voice_id, voice_owner_user_id, consented_by_user_id, consented_at, created_at, provider_verified_at, expires_at, likeness_ids")
    .is("revoked_at", null).limit(5000)
  if (live.error) return refuse(`the releases could not be read, so nothing was checked: ${live.error.message}`)
  const rows = (live.data ?? []) as LikenessRetentionRow[]
  out.examined = rows.length
  const owners = [...new Set(rows.map((r) => r.voice_owner_user_id).filter((x): x is string => !!x))]
  const voices = [...new Set(rows.map((r) => r.elevenlabs_voice_id).filter((x): x is string => !!x))]
  const visit = new Map<string, string | null>(), lastUse = new Map<string, string>()
  if (owners.length) {
    const u = await svc.from("users").select("id, last_dashboard_visit_at").in("id", owners)
    if (u.error) return refuse(`the owners' last visits could not be read, so nothing was checked: ${u.error.message}`)
    for (const r of (u.data ?? []) as Array<{ id: string; last_dashboard_visit_at: string | null }>) visit.set(r.id, r.last_dashboard_visit_at)
  }
  if (voices.length) {
    const n = await svc.from("narration_cache").select("voice_id, last_used_at, brokerage_id").in("voice_id", voices)
    if (n.error) return refuse(`the narration use could not be read, so nothing was checked: ${n.error.message}`)
    for (const r of (n.data ?? []) as Array<{ voice_id: string; last_used_at: string | null; brokerage_id: string | null }>) {
      const k = `${r.brokerage_id}|${r.voice_id}`, t = latestInteraction([lastUse.get(k), r.last_used_at])
      if (t) lastUse.set(k, t)
    }
  }
  // The stamp is the SCHEDULE's (review of db4715171, P3): the tenant's system actor (the users row every brokerage's ISA system
  // identity has), never the person whose release it was. Only a tenant with no provisioned system actor falls back to the
  // person's id, because the CHECK needs a user; the row's revocation_reach and the ledger say the schedule acted either way.
  const actedNow = new Set<string>() // releases whose provider deletion was tried in step 1 of THIS tick (1b does not try them twice)
  const { getIsaSystemUserId } = await import("@/lib/auth/isa-actor")
  const actorFor = async (brokerageId: string, person: string | null) => {
    let system: string | null = null
    try { system = await getIsaSystemUserId(svc as never, brokerageId) } catch { system = null }
    return { id: system ?? person, stamp: system ? "the tenant's system actor (retention schedule)" : "the person's id (no system actor is provisioned in this account); the retention schedule acted" }
  }
  for (const row of rows) {
    const brokerageId = String(row.brokerage_id ?? "")
    if (!brokerageId) { out.errors.push(`release ${row.id} names no account; a person must review it`); continue }
    const last = latestInteraction([row.consented_at, row.created_at, row.provider_verified_at, row.voice_owner_user_id ? visit.get(row.voice_owner_user_id) : null,
      row.elevenlabs_voice_id ? lastUse.get(`${brokerageId}|${row.elevenlabs_voice_id}`) : null])
    const reason = likenessRetentionDue(row, last, now)
    if (!reason) continue
    // DESTROY ONLY WHAT IS THIS RELEASE'S ALONE (review of db4715171, P1): the model is destroyed only when the due row is the
    // person's own grant AND no other live grant names its voice or any of its faces — in this tenant or any other (the provider
    // account is the platform's one, lib/providers/tenancy-matrix.ts, so a deletion there reaches every tenant). Otherwise the
    // schedule closes this row and nothing else: a staff evidence row, or a grant beside a live one, never takes the model with it.
    const others = await otherLiveGrants(svc, row, now)
    if (others.error) { out.errors.push(`release ${row.id}: ${others.error}; nothing was withdrawn`); continue }
    const destroy = isOwnGrant(row) && others.ids.length === 0
    const actor = await actorFor(brokerageId, row.voice_owner_user_id ?? row.consented_by_user_id ?? null)
    if (!actor.id) {
      const t = await platformProviderTask(svc, brokerageId, [row.id], `Retention schedule: release ${row.id} is due for destruction (${reason}) but names no person and the account has no system actor to stamp the withdrawal. Withdraw it and delete its voice and face models by hand.`,
        "A voice or face release is due for destruction under the retention schedule and needs VIPAgents.ai support to withdraw it.")
      if (t.id) out.escalated.push(row.id); else if (t.error) out.errors.push(`release ${row.id}: task not written: ${t.error}`)
      continue
    }
    const by = actor.id
    const r = await withActionLedger<{ ok: boolean; samplesDeleted: number | null; error: string | null; closedOnly: boolean; provider?: ScheduledDeletion[] }>(
      { brokerageId, action: "voice.retention.withdraw", actor: { type: "system" }, subject: { type: "voice_consent", id: row.id }, riskClass: "LEGAL", reasonCode: "COMPLIANCE_NOTICE",
        reasonDetail: reason === "expired" ? "the release expired: its purpose ended" : `no interaction since ${last ?? "an unknown time"}: the 3-year retention limit (740 ILCS 14/15(a))`,
        idempotencyKey: `likeness_retention:${row.id}`,
        detail: { reason, last_interaction: last, voice_id: row.elevenlabs_voice_id ?? null, likeness_ids: row.likeness_ids ?? [], scope: destroy ? "destroy" : "close_own_row",
          ...(destroy ? {} : { kept_because: isOwnGrant(row) ? `other live grants: ${others.ids.join(", ")}` : "not the person's own grant (staff evidence or another's)" }), revoked_by: actor.stamp } },
      async () => {
        if (!destroy) {
          const w = await withdrawRowsById(svc, { brokerageId, ids: [row.id], revokedByUserId: by })
          if (!w.ok) return { ok: false, samplesDeleted: null, error: w.error, closedOnly: true }
          const st = await stampSchedule(svc, brokerageId, row.id, { by: "likeness_retention", reason, at: now.toISOString(), scope: "close_own_row", revokedBy: actor.stamp, pending: [] })
          if (st) out.errors.push(`release ${row.id}: ${st}`)
          return { ok: true, samplesDeleted: null, error: null, closedOnly: true }
        }
        let samplesDeleted: number | null = null
        if (row.elevenlabs_voice_id) {
          const v = await revokeClonedVoiceEverywhere(svc, { brokerageId, voiceId: row.elevenlabs_voice_id, revokedByUserId: by, deleteProviderVoice: null, closeProviderSession: seams.closeProviderSession ?? null, providerDeletionBySchedule: true })
          if (!v.ok) return { ok: false, samplesDeleted: null, error: v.error, closedOnly: false }
          const sd = await deleteVoiceSamples(svc, row)
          samplesDeleted = sd.deleted
          if (sd.error) {
            const t = await writeLikenessTask(svc, brokerageId, "Delete the voice samples of a withdrawn voice by hand (retention schedule).", `Voice ${row.elevenlabs_voice_id}: ${sd.error}. Delete its samples in the twin-voice-samples storage folder.`)
            if (!t.id) out.errors.push(`release ${row.id}: samples: ${sd.error}; task not written: ${t.error}`)
          }
        } else {
          const w = await withdrawRowsById(svc, { brokerageId, ids: [row.id], revokedByUserId: by })
          if (!w.ok) return { ok: false, samplesDeleted: null, error: w.error, closedOnly: false }
          const live = await endOpenUsesOfLikeness(svc, { brokerageId, likenessIds: row.likeness_ids ?? [], voiceIds: [], revokedByUserId: by, reason: "the release reached its retention limit", closeProviderSession: seams.closeProviderSession ?? null })
          if (live.errors.length) out.errors.push(`release ${row.id}: teardown: ${live.errors[0]}`)
        }
        // The provider deletions, each its own ledger action (retried by the ledger's re-claim of a failed key): the voice at
        // ElevenLabs, every face that is a Simli face at Simli; a face with no verified deletion call (D-ID) is a platform task.
        const pending = await scheduledDeletionsFor(svc, brokerageId, row)
        if (pending.error) out.errors.push(`release ${row.id}: ${pending.error}`)
        // Stamped BEFORE the first provider call, so a crash after it still leaves the owed deletions on the row for the next tick.
        const stamp: ScheduleStamp = { by: "likeness_retention", reason, at: now.toISOString(), scope: "destroy", revokedBy: actor.stamp, pending: pending.items }
        const st0 = await stampSchedule(svc, brokerageId, row.id, stamp)
        if (st0) out.errors.push(`release ${row.id}: ${st0}`)
        const tried: ScheduledDeletion[] = []
        for (const p of pending.items) tried.push(await scheduledProviderDelete(svc, brokerageId, row.id, p, seams))
        for (const p of tried) if (!p.deleted && p.error) out.errors.push(`release ${row.id}: ${p.kind} ${p.providerId}: ${p.error}`)
        const voice = tried.find((p) => p.kind === "voice")
        const st = await stampSchedule(svc, brokerageId, row.id, { ...stamp, pending: tried },
          voice?.attempted ? { attempted: true, httpStatus: voice.httpStatus ?? null, deleted: voice.deleted, body: voice.error ?? null } : undefined)
        if (st) out.errors.push(`release ${row.id}: ${st}`)
        actedNow.add(row.id)
        return { ok: true, samplesDeleted, error: null, closedOnly: false, provider: tried }
      },
      {
        // The ledger row records the provider's answer (review of db4715171, P3): the provider, the model id, and — when it did not
        // confirm — its HTTP status. The deletion's own row (voice.retention.provider_delete) carries the retry.
        settle: (x) => {
          const v = (x.provider ?? []).find((p) => p.kind === "voice") ?? (x.provider ?? []).find((p) => p.kind === "simli_face")
          const notDone = (x.provider ?? []).filter((p) => !p.deleted)
          return { status: x.ok ? "executed" : "failed",
            outcome: !x.ok ? "withdrawal_refused" : x.closedOnly ? "closed_own_row_for_retention" : notDone.length ? "withdrawn_for_retention_provider_deletion_pending" : "withdrawn_for_retention_provider_deleted",
            provider: v ? (v.kind === "voice" ? "elevenlabs" : "simli") : null, providerRef: v?.providerId ?? null,
            error: x.error ?? (notDone.length ? notDone.map((p) => `${p.kind} ${p.providerId}: ${p.error ?? "not confirmed"}${p.httpStatus != null ? ` (HTTP ${p.httpStatus})` : ""}`).join("; ").slice(0, 500) : null) }
        },
        // A replay means an earlier tick already settled this release and it is STILL live (a withdrawal that matched nothing):
        // never reported as withdrawn — a person reviews it.
        replay: (claim) => ({ ok: false, samplesDeleted: null, closedOnly: false, error: claim.kind === "refused" ? claim.error : claim.kind === "in_flight" ? "another run is withdrawing this release now; nothing was done twice" : "an earlier tick already acted on this release and it is still live; a person must review it" }),
      },
      { client: svc },
    )
    if (r.ok) out.withdrawn.push({ rowId: row.id, brokerageId, reason, samplesDeleted: r.samplesDeleted, ...(r.closedOnly ? { closedOnly: true } : {}) })
    if (r.error) out.errors.push(`release ${row.id}: ${r.error}`)
  }

  // ── 1b. the provider deletions the schedule still owes from an EARLIER tick, tried again on every tick until the provider
  //    confirms (the ledger re-claims a failed key; after LEDGER_FAILURE_LOOP_CAP identical failures it stops and the OS
  //    health supervisor hands it to a person). A duplicate run replays the executed key: nothing is deleted twice. ─────────────
  const owed = await svc.from("agent_voice_consents").select("id, brokerage_id, elevenlabs_voice_id, likeness_ids, revoked_at, revocation_reach, consented_by_user_id, voice_owner_user_id, expires_at")
    .not("revoked_at", "is", null).gte("revoked_at", new Date(now.getTime() - 365 * DAY_MS).toISOString()).limit(5000)
  if (owed.error) return refuse(`the withdrawn releases could not be read, so no provider deletion was tried: ${owed.error.message}`)
  for (const g of (owed.data ?? []) as Array<LikenessRetentionRow & { revoked_at: string; revocation_reach: Record<string, any> | null }>) {
    const sched = g.revocation_reach?.retentionSchedule as ScheduleStamp | undefined
    const due = (sched?.pending ?? []).filter((p) => !p.deleted)
    if (!g.brokerage_id || sched?.scope !== "destroy" || !due.length || sched.escalated || actedNow.has(g.id)) continue
    const others = await otherLiveGrants(svc, g, now)
    if (others.error || others.ids.length) { out.errors.push(`release ${g.id}: provider deletion not tried — ${others.error ?? `a live grant now names the same model (${others.ids.join(", ")})`}`); continue }
    const results: ScheduledDeletion[] = []
    for (const p of sched.pending) results.push(p.deleted ? p : await scheduledProviderDelete(svc, g.brokerage_id, g.id, p, seams))
    for (const p of results) if (!p.deleted && p.error) out.errors.push(`release ${g.id}: ${p.kind} ${p.providerId}: ${p.error}`)
    const voice = results.find((p) => p.kind === "voice")
    const stopped = results.some((p) => p.loopStopped)
    const st = await stampSchedule(svc, g.brokerage_id, g.id, { ...sched, pending: results, ...(stopped ? { escalated: "ledger_loop_stop" as const } : {}) },
      voice?.attempted ? { attempted: true, httpStatus: voice.httpStatus ?? null, deleted: voice.deleted, body: voice.error ?? null } : undefined)
    if (st) out.errors.push(`release ${g.id}: ${st}`)
  }

  // ── 2. withdrawals whose destruction is not yet confirmed: escalate ONCE, LIKENESS_DESTRUCTION_ESCALATE_DAYS after ──────────
  const since = new Date(now.getTime() - 365 * DAY_MS).toISOString(), until = new Date(now.getTime() - LIKENESS_DESTRUCTION_ESCALATE_DAYS * DAY_MS).toISOString()
  const gone = await svc.from("agent_voice_consents").select("id, brokerage_id, elevenlabs_voice_id, likeness_ids, revoked_at, revocation_reach")
    .not("revoked_at", "is", null).gte("revoked_at", since).lte("revoked_at", until).limit(5000)
  if (gone.error) return refuse(`the withdrawn releases could not be read, so no overdue destruction was checked: ${gone.error.message}`)
  const goneRows = (gone.data ?? []) as Array<{ id: string; brokerage_id: string | null; elevenlabs_voice_id: string | null; likeness_ids: string[] | null; revoked_at: string; revocation_reach: { providerVoice?: { deleted?: boolean }; humanTaskIds?: string[] } | null }>
  const taskIds = [...new Set(goneRows.flatMap((r) => [...(r.revocation_reach?.humanTaskIds ?? []), ...((r.revocation_reach as any)?.retentionSchedule?.pending ?? []).map((p: { taskId?: string | null }) => p.taskId).filter((x: unknown): x is string => !!x)]))]
  const status = new Map<string, string>()
  if (taskIds.length) {
    const t = await svc.from("tasks").select("id, status").in("id", taskIds)
    if (t.error) return refuse(`the deletion tasks could not be read, so no overdue destruction was checked: ${t.error.message}`)
    for (const x of (t.data ?? []) as Array<{ id: string; status: string | null }>) status.set(x.id, String(x.status ?? ""))
  }
  for (const g of goneRows) {
    const sched = (g.revocation_reach as { retentionSchedule?: ScheduleStamp } | null)?.retentionSchedule
    if (!g.brokerage_id || sched?.escalated || !likenessDestructionOverdue(g.revoked_at, g.revocation_reach, status, now)) continue
    // Legal r4 (P3): this task tells a person to DELETE the model at the provider, whose account is the platform's one, so a deletion
    // there ends every grant of it in every tenant. Like 1b above and step 1, it re-checks first: a live grant of the same voice or
    // face anywhere (a person who consented again after the withdrawal) holds the task back, and so does a read that failed.
    const others = await otherLiveGrants(svc, g, now)
    if (others.error || others.ids.length) {
      out.errors.push(`release ${g.id}: overdue destruction not escalated — ${others.error ?? `a live grant now names the same model (${others.ids.join(", ")}); deleting it at the provider would end that grant`}`)
      continue
    }
    const what = [g.elevenlabs_voice_id ? `voice ${g.elevenlabs_voice_id}` : null, ...(g.likeness_ids ?? []).map((f) => `face ${f}`)].filter(Boolean).join(", ") || `release ${g.id}`
    const t = await platformProviderTask(svc, g.brokerage_id, [g.id],
      `OVERDUE destruction (withdrawn ${g.revoked_at.slice(0, 10)}): ${what} must be deleted at its provider within 30 days of the withdrawal, and no deletion is confirmed yet. Delete it now and close the task.`,
      "A withdrawn voice or face model is close to its 30-day destruction deadline: VIPAgents.ai support must confirm its deletion at the provider.")
    if (t.id) {
      out.escalated.push(g.id)
      if (sched?.scope === "destroy") { const st = await stampSchedule(svc, g.brokerage_id, g.id, { ...sched, escalated: "overdue_task" }); if (st) out.errors.push(`release ${g.id}: ${st}`) }
    } else if (t.error) out.errors.push(`release ${g.id}: escalation not written: ${t.error}`)
  }
  return out
}
