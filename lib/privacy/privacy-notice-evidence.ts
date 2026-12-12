/**
 * lib/privacy/privacy-notice-evidence.ts — WAVE 157 (lane 157R.2, owner ruling D07).
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * Owner: "Versioned privacy notice / acknowledgment / consent evidence, with correct legal distinction and revocation."
 * Wave 156 §12 item 11: `privacy_acceptances` had NO writer. This is its one writer and its one reader.
 *
 * THE DISTINCTION, kept apart in `evidence_kind` (m1185):
 *   notice_shown  — the approved notice version was SERVED to the subject. It proves only that it was offered.
 *   acknowledged  — the subject confirmed receiving / reading THAT version. Never consent; never inferred from "shown".
 *   consented     — an affirmative, purpose-specific agreement (a CONSENT purpose only: `tcpa_consent`, `cookie_policy`). A notice
 *                   type (privacy_policy, ccpa_notice, gdpr_notice) is acknowledged, never "consented to".
 *   revoked       — withdraws ONE named consent (revokes_acceptance_id). A notice cannot be un-shown; only a consent is revoked.
 *                   Revocation never depends on a notice being active: withdrawing consent is always possible.
 *
 * THE TEXT IS COUNSEL'S. The notice text lives in platform_contract_templates (contract_type 'privacy_notice', m1185) and is
 * authored / approved / activated through the existing template machinery (lib/legal/subscription-agreement.ts: a draft banner is
 * refused, a content hash is required, the approver is named). Until a version is APPROVED and ACTIVE, the notice is
 * `PENDING OWNER / COUNSEL APPROVAL`: nothing is shown as a notice, and no acknowledgment or consent can be recorded. No wording is
 * written here.
 *
 * The VERSION and HASH on every row come from the server's read of the template, never from the browser. Tenant and subject come
 * from the caller's SESSION (app/actions/privacy/privacy-notice.ts); this module takes the service client the caller gated.
 */
import { isDraftMarked } from "@/lib/legal/subscription-agreement"

const PRIVACY_NOTICE_CONTRACT_TYPE = "privacy_notice"
/** The words every surface shows while no approved, active notice exists. */
export const PRIVACY_NOTICE_PENDING_LABEL = "PENDING OWNER / COUNSEL APPROVAL"

export const PRIVACY_EVIDENCE_KINDS = ["notice_shown", "acknowledged", "consented", "revoked"] as const
export type PrivacyEvidenceKind = (typeof PRIVACY_EVIDENCE_KINDS)[number]

/** privacy_acceptances.policy_type (its CHECK, scripts/check-vocabularies.ts). terms_of_service has its own writer (tos-acceptance). */
export const PRIVACY_NOTICE_POLICY_TYPES = ["privacy_policy", "ccpa_notice", "gdpr_notice"] as const
export const PRIVACY_CONSENT_PURPOSES = ["tcpa_consent", "cookie_policy"] as const
export type PrivacyPolicyType = (typeof PRIVACY_NOTICE_POLICY_TYPES)[number] | (typeof PRIVACY_CONSENT_PURPOSES)[number]
const ALL_TYPES: readonly string[] = [...PRIVACY_NOTICE_POLICY_TYPES, ...PRIVACY_CONSENT_PURPOSES]

type Svc = { from: (t: string) => any }

export interface ActivePrivacyNotice { templateId: string; version: string; contentSha256: string; name: string; bodyText: string | null }
export type PrivacyNoticeResolution =
  | { state: "active"; notice: ActivePrivacyNotice }
  | { state: "pending"; label: typeof PRIVACY_NOTICE_PENDING_LABEL; reason: string }
  | { state: "unreadable"; error: string }

/** The ONE approved, active privacy notice version — or PENDING. A draft-bannered or unhashed row is never "active".
 *  Exported (wave 158, 158J) for the public page every consent component links (app/privacy/request/page.tsx #notice). */
export async function resolveActivePrivacyNotice(svc: Svc): Promise<PrivacyNoticeResolution> {
  const { data, error } = await svc.from("platform_contract_templates")
    .select("id, name, version, version_label, content_sha256, approval_status, is_active, body_text")
    .eq("contract_type", PRIVACY_NOTICE_CONTRACT_TYPE).eq("is_active", true).eq("approval_status", "approved")
    .order("updated_at", { ascending: false }).limit(1)
  if (error) return { state: "unreadable", error: error.message }
  const t = ((data ?? []) as Array<{ id: string; name: string | null; version: number | null; version_label: string | null; content_sha256: string | null; body_text: string | null }>)[0]
  if (!t) return { state: "pending", label: PRIVACY_NOTICE_PENDING_LABEL, reason: "No privacy notice version has been approved by the owner and qualified counsel and made active." }
  if (isDraftMarked(t.body_text)) return { state: "pending", label: PRIVACY_NOTICE_PENDING_LABEL, reason: "The active privacy notice still carries the draft banner — it is not approved text." }
  if (!t.content_sha256 || !/^[0-9a-f]{64}$/.test(t.content_sha256)) return { state: "pending", label: PRIVACY_NOTICE_PENDING_LABEL, reason: "The active privacy notice has no content hash, so the text shown could not be proven." }
  return { state: "active", notice: { templateId: t.id, version: t.version_label ?? `v${t.version ?? 1}`, contentSha256: t.content_sha256, name: t.name ?? "Privacy notice", bodyText: t.body_text } }
}

/**
 * WHO the evidence is about. A signed-in person (users.id) records their own; a CONTACT with no login (round 2, integrator item 4) is
 * recorded server-side at the consented capture (lib/contact-pipeline/contact-capture.ts) and revoked through the DSAR opt-out door
 * (app/actions/privacy/data-subject-requests.ts) — `recordedByUserId` is the staff member who fulfilled it, null for a public form.
 * The tenant is always the caller's VERIFIED tenant (the session's, or the capture's form-owner-verified one), never a body value.
 */
export type PrivacySubject = { userId: string; brokerageId: string } | { contactId: string; brokerageId: string; recordedByUserId?: string | null }
const subjectColumn = (s: PrivacySubject): { col: "user_id" | "contact_id"; id: string } => ("userId" in s ? { col: "user_id", id: s.userId } : { col: "contact_id", id: s.contactId })
const subjectRecorder = (s: PrivacySubject): string | null => ("userId" in s ? s.userId : s.recordedByUserId ?? null)
type EvidenceMeta = { ip?: string | null; userAgent?: string | null; note?: string | null }
export type RecordEvidenceInput =
  | ({ kind: "notice_shown" | "acknowledged"; policyType: PrivacyPolicyType } & EvidenceMeta)
  | ({ kind: "consented"; policyType: PrivacyPolicyType; affirmative: boolean } & EvidenceMeta)
  | ({ kind: "revoked"; revokesAcceptanceId: string } & EvidenceMeta)
export type RecordEvidenceResult = { ok: true; id: string; already: boolean; kind: PrivacyEvidenceKind } | { ok: false; error: string }

type EvidenceRow = { id: string; user_id: string | null; contact_id?: string | null; brokerage_id: string | null; policy_type: string; policy_version: string; evidence_kind: string | null; notice_template_id: string | null; revokes_acceptance_id: string | null; content_sha256: string | null; accepted_at: string | null }
const COLS = "id, user_id, contact_id, brokerage_id, policy_type, policy_version, evidence_kind, notice_template_id, revokes_acceptance_id, content_sha256, accepted_at"
const NOT_MIGRATED = "Privacy evidence storage is not migrated yet (m1185) — nothing was recorded."
const absentColumn = (e: { code?: string; message?: string } | null | undefined) => !!e && (e.code === "PGRST204" || e.code === "42703")

/** This subject's evidence rows (tenant-pinned). */
async function subjectRows(svc: Svc, s: PrivacySubject, filter?: { policyType?: string }): Promise<{ rows: EvidenceRow[] } | { error: string }> {
  const sub = subjectColumn(s)
  let q = svc.from("privacy_acceptances").select(COLS).eq(sub.col, sub.id).eq("brokerage_id", s.brokerageId)
  if (filter?.policyType) q = q.eq("policy_type", filter.policyType)
  const { data, error } = await q.order("accepted_at", { ascending: true })
  if (error) return { error: absentColumn(error) ? NOT_MIGRATED : `Privacy evidence could not be read: ${error.message}` }
  return { rows: (data ?? []) as EvidenceRow[] }
}

/**
 * THE ONE WRITER of privacy_acceptances. Each kind has its own precondition (module header). Idempotent per meaning: a second
 * "shown" / "acknowledged" of the same version, or a second consent while one stands, returns the standing row (`already`).
 */
export async function recordPrivacyNoticeEvidence(svc: Svc, subject: PrivacySubject, input: RecordEvidenceInput, now: Date = new Date()): Promise<RecordEvidenceResult> {
  const sub = subjectColumn(subject)
  if (!sub.id || !subject.brokerageId) return { ok: false, error: "No subject — nothing was recorded." }
  const insert = async (row: Record<string, unknown>, kind: PrivacyEvidenceKind): Promise<RecordEvidenceResult> => {
    const { data, error } = await svc.from("privacy_acceptances").insert({
      user_id: sub.col === "user_id" ? sub.id : null, contact_id: sub.col === "contact_id" ? sub.id : null,
      brokerage_id: subject.brokerageId, recorded_by_user_id: subjectRecorder(subject), accepted_at: now.toISOString(),
      accepted_ip: input.ip ?? null, accepted_ua: input.userAgent ?? null, acceptance_text: input.note ?? null, evidence_kind: kind, ...row,
    }).select("id")
    if (error) return { ok: false, error: absentColumn(error) ? NOT_MIGRATED : error.code === "23505" ? "This consent was already revoked." : `Privacy evidence was not recorded: ${error.message}` }
    const id = ((data ?? []) as Array<{ id: string }>)[0]?.id
    return id ? { ok: true, id, already: false, kind } : { ok: false, error: "Privacy evidence insert returned no row — nothing was recorded." }
  }

  // REVOCATION — always possible; names ONE consent of THIS subject in THIS tenant.
  if (input.kind === "revoked") {
    const read = await subjectRows(svc, subject)
    if ("error" in read) return { ok: false, error: read.error }
    const target = read.rows.find((r) => r.id === input.revokesAcceptanceId)
    if (!target) return { ok: false, error: "That consent is not one of yours — nothing was revoked." }
    if (target.evidence_kind !== "consented") return { ok: false, error: "Only a consent can be revoked — a notice that was shown or acknowledged stays a record of what you were shown." }
    const prior = read.rows.find((r) => r.evidence_kind === "revoked" && r.revokes_acceptance_id === target.id)
    if (prior) return { ok: true, id: prior.id, already: true, kind: "revoked" }
    return insert({ policy_type: target.policy_type, policy_version: target.policy_version, notice_template_id: target.notice_template_id, content_sha256: target.content_sha256, revokes_acceptance_id: target.id }, "revoked")
  }

  if (!ALL_TYPES.includes(input.policyType)) return { ok: false, error: "That is not a privacy notice or consent purpose this records." }
  if (input.kind === "consented") {
    if (!(PRIVACY_CONSENT_PURPOSES as readonly string[]).includes(input.policyType)) return { ok: false, error: "A privacy notice is acknowledged, not consented to — consent is recorded only for a specific purpose (texts and calls, cookies)." }
    if (input.affirmative !== true) return { ok: false, error: "Consent must be an affirmative choice — nothing was recorded." }
  }
  const resolved = await resolveActivePrivacyNotice(svc)
  if (resolved.state === "unreadable") return { ok: false, error: `The privacy notice could not be read — nothing was recorded (${resolved.error}).` }
  if (resolved.state === "pending") return { ok: false, error: `The privacy notice is ${PRIVACY_NOTICE_PENDING_LABEL} — nothing can be shown, acknowledged or consented to yet; nothing was recorded.` }
  const n = resolved.notice
  const read = await subjectRows(svc, subject)
  if ("error" in read) return { ok: false, error: read.error }
  const ofVersion = read.rows.filter((r) => r.notice_template_id === n.templateId)
  const version = { policy_type: input.policyType, policy_version: n.version, notice_template_id: n.templateId, content_sha256: n.contentSha256 }

  if (input.kind === "notice_shown") {
    const prior = ofVersion.find((r) => r.evidence_kind === "notice_shown")
    if (prior) return { ok: true, id: prior.id, already: true, kind: "notice_shown" }
    // THE RECEIPT (wave 157, lane 157Q — Law 5), as acknowledgment, consent and revocation already have one: the FIRST showing of a
    // version to a subject (a re-render returns the standing row above and records nothing). Who: the signed-in subject, or the
    // staff member who recorded it, or the system for a public capture form; the tenant is the caller's verified one; the cycle is
    // the notice version, so a retried first showing replays instead of writing a second row. Claimed BEFORE the insert: a ledger
    // that refuses the claim records nothing here either.
    const recorder = subjectRecorder(subject)
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    return withActionLedger<RecordEvidenceResult>(
      { brokerageId: subject.brokerageId, action: "privacy.notice.show", actor: recorder ? { type: "user", userId: recorder } : { type: "system" }, subject: { type: sub.col === "user_id" ? "user" : "contact", id: sub.id },
        reasonCode: "HUMAN_REQUESTED", riskClass: "LEGAL", systemSource: "privacy_notice", ...("userId" in subject ? { trustClass: "authorized_human" } : {}), cycle: `privacy_notice_shown:${n.templateId}:${input.policyType}`,
        detail: { evidence_kind: "notice_shown", policy_type: input.policyType, policy_version: n.version, notice_template_id: n.templateId, content_sha256: n.contentSha256 } },
      () => insert({ ...version, policy_type: input.policyType }, "notice_shown"),
      {
        settle: (r) => (r.ok ? { status: "executed", outcome: "notice_shown", costUsd: null } : { status: "failed", outcome: "refused", error: r.error }),
        replay: (claim) => ({ ok: false, error: claim.kind === "refused" ? `The privacy notice showing could not be recorded (${claim.error}) — nothing was recorded.` : "This showing of the privacy notice is already being recorded — try again in a moment." }),
      },
      { client: svc as never },
    )
  }
  // Acknowledgment and consent rest on the notice of THIS version having been shown to this subject — never inferred from it.
  if (!ofVersion.some((r) => r.evidence_kind === "notice_shown")) return { ok: false, error: "This version of the privacy notice was not shown to you yet — open it first; nothing was recorded." }
  if (input.kind === "acknowledged") {
    const prior = ofVersion.find((r) => r.evidence_kind === "acknowledged" && r.policy_type === input.policyType)
    return prior ? { ok: true, id: prior.id, already: true, kind: "acknowledged" } : insert(version, "acknowledged")
  }
  const standing = consentStanding(read.rows, input.policyType)
  if (standing.state === "consented" && standing.consent.notice_template_id === n.templateId) return { ok: true, id: standing.consent.id, already: true, kind: "consented" }
  return insert(version, "consented")
}

/** PURE — the newest consent for a purpose counts only if no revocation names it. */
function consentStanding(rows: readonly EvidenceRow[], policyType: string): { state: "consented"; consent: EvidenceRow } | { state: "revoked"; consent: EvidenceRow; revokedAt: string | null } | { state: "none" } {
  const revoked = new Map(rows.filter((r) => r.evidence_kind === "revoked" && r.revokes_acceptance_id).map((r) => [String(r.revokes_acceptance_id), r]))
  const consents = rows.filter((r) => r.evidence_kind === "consented" && r.policy_type === policyType)
    .sort((a, b) => String(a.accepted_at ?? "").localeCompare(String(b.accepted_at ?? "")))
  const last = consents.at(-1)
  if (!last) return { state: "none" }
  const rev = revoked.get(last.id)
  return rev ? { state: "revoked", consent: last, revokedAt: rev.accepted_at } : { state: "consented", consent: last }
}

export type PrivacyConsentState =
  | { state: "consented"; consentId: string; version: string; noticeTemplateId: string | null; at: string | null }
  | { state: "revoked"; consentId: string; revokedAt: string | null }
  | { state: "none" }
  | { state: "unreadable"; error: string }

/**
 * THE READER every later decision asks: does this subject's consent for this purpose STAND? A revoked consent reads `revoked`, an
 * acknowledgment or a shown notice never reads as consent, and an unreadable store reads `unreadable` — which a caller must treat
 * as NOT consented (fail closed).
 */
export async function privacyConsentState(svc: Svc, subject: PrivacySubject, policyType: string): Promise<PrivacyConsentState> {
  const read = await subjectRows(svc, subject)
  if ("error" in read) return { state: "unreadable", error: read.error }
  const s = consentStanding(read.rows, policyType)
  if (s.state === "none") return { state: "none" }
  if (s.state === "revoked") return { state: "revoked", consentId: s.consent.id, revokedAt: s.revokedAt }
  return { state: "consented", consentId: s.consent.id, version: s.consent.policy_version, noticeTemplateId: s.consent.notice_template_id, at: s.consent.accepted_at }
}

export interface PrivacyNoticeStatus {
  notice: PrivacyNoticeResolution
  /** For the ACTIVE version only: shown / acknowledged — two different facts. */
  shown: boolean
  acknowledged: boolean
  consents: Record<string, PrivacyConsentState>
}

/** What the subject's own privacy card shows: the notice (or PENDING), shown vs acknowledged, and each consent purpose's standing. */
export async function privacyNoticeStatus(svc: Svc, subject: PrivacySubject): Promise<PrivacyNoticeStatus | { error: string }> {
  const notice = await resolveActivePrivacyNotice(svc)
  const read = await subjectRows(svc, subject)
  if ("error" in read) return { error: read.error }
  const tid = notice.state === "active" ? notice.notice.templateId : null
  const consents: Record<string, PrivacyConsentState> = {}
  for (const p of PRIVACY_CONSENT_PURPOSES) {
    const s = consentStanding(read.rows, p)
    consents[p] = s.state === "none" ? { state: "none" } : s.state === "revoked" ? { state: "revoked", consentId: s.consent.id, revokedAt: s.revokedAt }
      : { state: "consented", consentId: s.consent.id, version: s.consent.policy_version, noticeTemplateId: s.consent.notice_template_id, at: s.consent.accepted_at }
  }
  return {
    notice,
    shown: !!tid && read.rows.some((r) => r.notice_template_id === tid && r.evidence_kind === "notice_shown"),
    acknowledged: !!tid && read.rows.some((r) => r.notice_template_id === tid && r.evidence_kind === "acknowledged"),
    consents,
  }
}

// ─── A CONTACT WITH NO LOGIN (wave 157, 157R.2 round 2 — integrator item 4) ─────────────────────────────────────────────────────────
// Called server-side by the ONE consented contact creator (lib/contact-pipeline/contact-capture.ts captureConsentedContact) after
// the capture landed, with the capture's VERIFIED tenant (form owner re-read) and the contact id the capture itself resolved — never
// a body value. WHEN AN APPROVED, ACTIVE NOTICE EXISTS: one `notice_shown` row (the version and hash of that template, the door named
// in `acceptance_text`) and one `consented` row per consent purpose the person affirmatively gave at that door that maps to a privacy
// consent purpose (a given phone / text consent → `tcpa_consent`). WHEN THERE IS NONE (PENDING): nothing is written here — no row
// claims a notice was shown — and the capture is never blocked; the existing consent fields (contacts.tcpa_*, contact_consent_events)
// are written by the capture exactly as before. Best-effort: a failure is returned as warnings, never thrown into the capture.

/** The privacy consent purpose a C8 consent family maps to (only the families that have one). */
const FAMILY_PURPOSE: Readonly<Record<string, PrivacyPolicyType>> = { phone: "tcpa_consent" }

export async function recordContactCaptureEvidence(
  svc: Svc,
  input: { brokerageId: string; contactId: string; givenFamilies: readonly string[]; door: string; ip?: string | null; userAgent?: string | null; now?: Date },
): Promise<{ notice: "recorded" | "pending" | "unreadable"; shownId: string | null; consentIds: string[]; warnings: string[] }> {
  const out = { notice: "pending" as "recorded" | "pending" | "unreadable", shownId: null as string | null, consentIds: [] as string[], warnings: [] as string[] }
  if (!input.brokerageId || !input.contactId) { out.warnings.push("privacy evidence: no tenant or contact — nothing recorded"); return out }
  const resolved = await resolveActivePrivacyNotice(svc)
  if (resolved.state === "pending") return out
  if (resolved.state === "unreadable") { out.notice = "unreadable"; out.warnings.push(`privacy evidence: the notice could not be read (${resolved.error}) — nothing recorded`); return out }
  const subject: PrivacySubject = { contactId: input.contactId, brokerageId: input.brokerageId, recordedByUserId: null }
  const meta = { ip: input.ip ?? null, userAgent: input.userAgent ?? null, note: `notice version ${resolved.notice.version} presented with the consent form at ${input.door}`.slice(0, 500) }
  const shown = await recordPrivacyNoticeEvidence(svc, subject, { kind: "notice_shown", policyType: "privacy_policy", ...meta }, input.now)
  if (!shown.ok) { out.warnings.push(`privacy evidence: ${shown.error}`); return out }
  out.notice = "recorded"; out.shownId = shown.id
  for (const purpose of [...new Set(input.givenFamilies.map((f) => FAMILY_PURPOSE[f]).filter(Boolean))]) {
    const c = await recordPrivacyNoticeEvidence(svc, subject, { kind: "consented", policyType: purpose, affirmative: true, ...meta, note: `${purpose} given at ${input.door} under notice ${resolved.notice.version}` }, input.now)
    if (c.ok) out.consentIds.push(c.id); else out.warnings.push(`privacy evidence (${purpose}): ${c.error}`)
  }
  return out
}

/**
 * The DSAR OPT-OUT's half of the record (round 2, integrator item 4): when an opt-out of sale / sharing is fulfilled, every standing
 * consent of the matched CONTACTS for the purposes it covers is revoked — one `revoked` row naming each consent, recorded by the staff
 * member who fulfilled the request, the request named in `acceptance_text`. Idempotent (an already-revoked consent adds nothing).
 * Refused reads / writes are returned, so the caller keeps the request OPEN rather than closing it with half a record.
 */
export async function revokeContactPrivacyConsents(
  svc: Svc,
  input: { brokerageId: string; contactIds: readonly string[]; purposes: readonly string[]; byUserId: string; requestId: string; now?: Date },
): Promise<{ ok: true; revoked: number } | { ok: false; error: string; revoked: number }> {
  let revoked = 0
  for (const contactId of input.contactIds) {
    const subject: PrivacySubject = { contactId, brokerageId: input.brokerageId, recordedByUserId: input.byUserId }
    const read = await subjectRows(svc, subject)
    if ("error" in read) {
      if (read.error === NOT_MIGRATED) continue // before m1185 no consent evidence can exist to revoke
      return { ok: false, error: read.error, revoked }
    }
    for (const purpose of input.purposes) {
      const s = consentStanding(read.rows, purpose)
      if (s.state !== "consented") continue
      const r = await recordPrivacyNoticeEvidence(svc, subject, { kind: "revoked", revokesAcceptanceId: s.consent.id, note: `revoked by data subject request ${input.requestId}` }, input.now)
      if (!r.ok) return { ok: false, error: r.error, revoked }
      if (!r.already) revoked++
    }
  }
  return { ok: true, revoked }
}
