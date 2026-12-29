// ─── CDA SIGNING STATE MACHINE (pure) ────────────────────────────────────────
// The CDA disbursement sign-off sequence, as a pure, unit-testable policy so the
// server actions (cda-portal) and the simulator share ONE source of truth:
//
//   agent fills + E-SIGNS  →  submit  →  compliance APPROVES (or sends back)
//      →  BROKER signs (2nd signature)  →  sent to title (disbursement)
//
// Separation of duties: the agent can't approve or broker-sign their own CDA;
// compliance approves but does NOT apply the broker's signature; the signed CDA
// can't reach title until the broker has signed. Roles below mirror the action gates.

// SCOPE LADDER (separation-of-duties rosters, kept inline — the two sets are
// deliberately different and must not collapse into one shared predicate).
// 'superadmin' removed from both: tested against users.user_type (cda-portal
// passes auth.userType) and 0 live rows store it — the platform superadmin is
// user_type='admin' + platform_role='superadmin', admitted via 'admin' already.
// 'broker_owner' added to both: storable, owns the brokerage, and m472 groups it
// with broker for CDA (finance) authority; without it the owner of the brokerage
// could neither approve nor broker-sign their own CDA.
export const CDA_APPROVE_ROLES = new Set(["compliance_officer", "admin", "broker", "broker_owner", "broker_admin"])
export const CDA_BROKER_SIGN_ROLES = new Set(["broker", "broker_owner", "broker_admin", "admin"])

export interface PolicyVerdict {
  ok: boolean
  error?: string
}

/** Compliance approval gate: submitted + agent e-signed + a compliance role. */
export function canApproveCda(input: {
  status: string | null | undefined
  agentSignedOff: boolean
  role: string | null | undefined
}): PolicyVerdict {
  if (!CDA_APPROVE_ROLES.has((input.role ?? "").toLowerCase().trim())) return { ok: false, error: "forbidden" }
  if (input.status !== "submitted") return { ok: false, error: `cannot_approve_from_status:${input.status}` }
  if (!input.agentSignedOff) return { ok: false, error: "agent_signoff_required" }
  return { ok: true }
}

/** Broker-signature gate: an APPROVED CDA, not yet broker-signed, by a broker role. */
export function canBrokerSignCda(input: {
  status: string | null | undefined
  brokerSigned: boolean
  role: string | null | undefined
}): PolicyVerdict {
  if (!CDA_BROKER_SIGN_ROLES.has((input.role ?? "").toLowerCase().trim())) return { ok: false, error: "forbidden_broker_only" }
  if (input.status !== "approved") return { ok: false, error: `cannot_sign_from_status:${input.status}` }
  if (input.brokerSigned) return { ok: false, error: "already_signed" }
  return { ok: true }
}

/**
 * WHO RELEASES THE DISBURSEMENT AUTHORIZATION (wave 159, lane 159A2 — review finding R2A-01): releasing it to the closing agent is
 * the BROKERAGE's act, so the roster is the seats that may APPROVE it or apply the BROKER's signature — the two rosters above,
 * spread, never restated. The deal's agent, its coordinator and a team lead work the deal (the deal desk admits them) but are not
 * this roster. Whether an ASSIGNED transaction coordinator may also release it is an OWNER question — refused until ruled. The
 * door (app/actions/cda-portal.ts sendCdaToTitleAction) adds the office reach; this policy carries the role.
 */
const CDA_RELEASE_ROLES: ReadonlySet<string> = new Set([...CDA_APPROVE_ROLES, ...CDA_BROKER_SIGN_ROLES])

/** Send-to-title gate: an APPROVED CDA that the broker has SIGNED, released by the approve / broker-sign roster. */
export function canSendCdaToTitle(input: {
  status: string | null | undefined
  brokerSigned: boolean
  role: string | null | undefined
}): PolicyVerdict {
  if (!CDA_RELEASE_ROLES.has((input.role ?? "").toLowerCase().trim())) return { ok: false, error: "forbidden_release_roster" }
  if (input.status !== "approved") return { ok: false, error: `cannot_send_from_status:${input.status}` }
  if (!input.brokerSigned) return { ok: false, error: "broker_signature_required" }
  return { ok: true }
}

// ─── THE APPROVER'S RECORD, NOT THE ROW'S SAY-SO (wave 159, lane 159A2 — review findings R2A-13 / R2A-15, P0) ─────────────────
// closing_disclosure_agreement's UPDATE policy admits the deal's own agent, and authenticated holds column UPDATE on status,
// broker_approved_at, compliance_approved_by/at, gross_commission, agent_net and brokerage_net (no trigger) — so "status = approved,
// broker_approved_at set" on the row is something the agent can write. commission_distributions admits INSERT/UPDATE/DELETE by any
// tenant staff seat, and its append-only trigger guards only UPDATE/DELETE of a row already 'paid' — an INSERT may carry any status.
// The database half (m1380, m1382) is OWNER-HELD. This half: before a disbursement authorization leaves, approval and the broker's
// signature are re-derived from evidence the agent CANNOT write — the approving and signing doors' own agent_action_ledger rows
// (RLS admits authenticated to SELECT only; the one writer is lib/kernel/action-ledger.ts on the service client, with action names
// fixed in code). Each row carries the TERMS it approved / signed; the signing row also carries the PAYEES it signed. The figures and
// payee lines the closing agent is told must be exactly those. PURE — the doors read; this decides.

/** The approving door's ledger action (app/actions/cda-portal.ts approveCdaAction — detail.approved_terms). */
export const CDA_APPROVE_EVIDENCE_ACTION = "closing.cda.approve"
/** The broker-signing door's ledger action (app/actions/cda-portal.ts brokerSignCdaAction — detail.signed_terms). */
export const CDA_BROKER_SIGN_EVIDENCE_ACTION = "closing.cda.broker_sign"
/** The distribution types the authorization names as payees beyond agent / brokerage (lib/transactions/cda-payees.ts). */
export const CDA_PAYEE_DISTRIBUTION_TYPES = ["referral", "team_member"] as const

/** The terms an approval / a signature is bound to — money in whole CENTS (no float compare), the CDA revision beside it. */
export interface CdaTerms {
  revision_number: number | null
  gross_cents: number | null
  agent_net_cents: number | null
  brokerage_net_cents: number | null
}
/** One payee line as the broker signed it (a commission_distributions row, in cents). */
export interface CdaSignedPayee {
  id: string
  distribution_type: string
  amount_cents: number
  agent_id: string | null
  referral_partner_id: string | null
}

const toCents = (v: unknown): number | null => {
  if (v == null || v === "") return null
  const n = typeof v === "number" ? v : Number(v)
  return Number.isFinite(n) ? Math.round(n * 100) : null
}
const toIntOrNull = (v: unknown): number | null => {
  if (v == null || v === "") return null
  const n = typeof v === "number" ? v : Number(v)
  return Number.isFinite(n) ? Math.trunc(n) : null
}

/** PURE. The terms of a CDA row as an approval / a signature records them. */
export function cdaTermsOf(row: { revision_number?: unknown; gross_commission?: unknown; agent_net?: unknown; brokerage_net?: unknown }): CdaTerms {
  return {
    revision_number: toIntOrNull(row.revision_number),
    gross_cents: toCents(row.gross_commission),
    agent_net_cents: toCents(row.agent_net),
    brokerage_net_cents: toCents(row.brokerage_net),
  }
}

/** PURE. Recorded terms (untyped ledger JSON) equal the current terms — every field, nulls included; anything malformed is unequal. */
export function sameCdaTerms(recorded: unknown, current: CdaTerms): boolean {
  if (!recorded || typeof recorded !== "object") return false
  const r = recorded as Record<string, unknown>
  return (["revision_number", "gross_cents", "agent_net_cents", "brokerage_net_cents"] as const).every((k) => (r[k] ?? null) === current[k])
}

/** PURE. The payee lines of a deal's live distributions as a signature records them: referral / team_member, voided rows excluded, by id. */
export function cdaPayeeSnapshot(rows: ReadonlyArray<{ id?: unknown; distribution_type?: unknown; calculated_amount?: unknown; status?: unknown; agent_id?: unknown; referral_partner_id?: unknown }>): CdaSignedPayee[] {
  return rows
    .filter((r) => (CDA_PAYEE_DISTRIBUTION_TYPES as readonly string[]).includes(String(r.distribution_type ?? "").toLowerCase()) && String(r.status ?? "").toLowerCase() !== "voided")
    .map((r) => ({
      id: String(r.id ?? ""),
      distribution_type: String(r.distribution_type ?? "").toLowerCase(),
      amount_cents: toCents(r.calculated_amount) ?? 0,
      agent_id: r.agent_id ? String(r.agent_id) : null,
      referral_partner_id: r.referral_partner_id ? String(r.referral_partner_id) : null,
    }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

export type CdaPayeeReconciliation =
  | { ok: true }
  | { ok: false; reason: "payee_not_signed" | "payee_changed" | "payee_missing"; ids: string[] }

/** PURE. The live payee lines are EXACTLY the signed ones — a row added since (never signed), changed since, or gone since holds the send. */
export function reconcileCdaPayees(signed: unknown, live: ReadonlyArray<CdaSignedPayee>): CdaPayeeReconciliation {
  if (!Array.isArray(signed)) return { ok: false, reason: "payee_not_signed", ids: live.map((p) => p.id) }
  const byId = new Map<string, Record<string, unknown>>()
  for (const s of signed) if (s && typeof s === "object" && typeof (s as { id?: unknown }).id === "string") byId.set((s as { id: string }).id, s as Record<string, unknown>)
  const added = live.filter((p) => !byId.has(p.id)).map((p) => p.id)
  if (added.length > 0) return { ok: false, reason: "payee_not_signed", ids: added }
  const changed = live.filter((p) => {
    const s = byId.get(p.id) as Record<string, unknown>
    return s.distribution_type !== p.distribution_type || s.amount_cents !== p.amount_cents || (s.agent_id ?? null) !== p.agent_id || (s.referral_partner_id ?? null) !== p.referral_partner_id
  }).map((p) => p.id)
  if (changed.length > 0) return { ok: false, reason: "payee_changed", ids: changed }
  const liveIds = new Set(live.map((p) => p.id))
  const gone = Array.from(byId.keys()).filter((id) => !liveIds.has(id))
  if (gone.length > 0) return { ok: false, reason: "payee_missing", ids: gone }
  return { ok: true }
}

/** One agent_action_ledger row as the doors read it (tenant- and subject-pinned by the reader). */
export interface CdaEvidenceRow {
  id?: string | null
  action?: string | null
  status?: string | null
  actor_type?: string | null
  actor_user_id?: string | null
  created_at?: string | null
  detail?: unknown
}

export type CdaEvidenceReason =
  | "approval_evidence_absent" | "approval_by_deal_agent" | "approval_terms_differ"
  | "signature_evidence_absent" | "signature_by_deal_agent" | "signature_terms_differ"

export type CdaEvidenceVerdict<T> = ({ ok: true } & T) | { ok: false; reason: CdaEvidenceReason }

const detailField = (row: CdaEvidenceRow, key: string): unknown =>
  row.detail && typeof row.detail === "object" ? (row.detail as Record<string, unknown>)[key] : undefined
const newestFirst = (a: CdaEvidenceRow, b: CdaEvidenceRow) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""))

/** PURE. The executed rows of one door, by a person, newest first; split into those by the deal's own agent and the rest. */
function evidenceOf(rows: ReadonlyArray<CdaEvidenceRow>, action: string, dealAgentUserId: string | null) {
  const done = rows.filter((r) => r.action === action && r.status === "executed" && r.actor_type === "user" && !!r.actor_user_id).sort(newestFirst)
  return { any: done.length > 0, others: done.filter((r) => !dealAgentUserId || r.actor_user_id !== dealAgentUserId) }
}

/**
 * PURE. The BROKER'S SIGNATURE as the signing door recorded it: an executed `closing.cda.broker_sign` row by a person who is not the
 * deal's own agent, whose signed terms are the CDA's terms NOW. Returns the newest such row (its payees are what the broker signed).
 */
export function verifyCdaSignatureEvidence(input: { rows: ReadonlyArray<CdaEvidenceRow>; dealAgentUserId: string | null; current: CdaTerms }): CdaEvidenceVerdict<{ signedBy: string; signatureRowId: string | null; signedPayees: unknown }> {
  const sig = evidenceOf(input.rows, CDA_BROKER_SIGN_EVIDENCE_ACTION, input.dealAgentUserId)
  if (!sig.any) return { ok: false, reason: "signature_evidence_absent" }
  if (sig.others.length === 0) return { ok: false, reason: "signature_by_deal_agent" }
  const match = sig.others.find((r) => sameCdaTerms((detailField(r, "signed_terms") as Record<string, unknown> | undefined)?.terms, input.current))
  if (!match) return { ok: false, reason: "signature_terms_differ" }
  return { ok: true, signedBy: String(match.actor_user_id), signatureRowId: match.id ?? null, signedPayees: (detailField(match, "signed_terms") as Record<string, unknown>).payees }
}

/**
 * PURE. COMPLIANCE APPROVAL as the approving door recorded it: an executed `closing.cda.approve` row by a person who is not the deal's
 * own agent, whose approved terms are the CDA's terms NOW.
 */
export function verifyCdaApprovalEvidence(input: { rows: ReadonlyArray<CdaEvidenceRow>; dealAgentUserId: string | null; current: CdaTerms }): CdaEvidenceVerdict<{ approvedBy: string }> {
  const appr = evidenceOf(input.rows, CDA_APPROVE_EVIDENCE_ACTION, input.dealAgentUserId)
  if (!appr.any) return { ok: false, reason: "approval_evidence_absent" }
  if (appr.others.length === 0) return { ok: false, reason: "approval_by_deal_agent" }
  const approval = appr.others.find((r) => sameCdaTerms(detailField(r, "approved_terms"), input.current))
  if (!approval) return { ok: false, reason: "approval_terms_differ" }
  return { ok: true, approvedBy: String(approval.actor_user_id) }
}

/**
 * PURE. APPROVAL + SIGNATURE, both from the approver's record (the two verifiers above). A row that says approved / signed with no
 * such evidence — or evidence naming the deal's own agent, or terms changed since — is refused by the door, and nothing is sent.
 */
export function verifyCdaReleaseEvidence(input: { rows: ReadonlyArray<CdaEvidenceRow>; dealAgentUserId: string | null; current: CdaTerms }): CdaEvidenceVerdict<{ approvedBy: string; signedBy: string; signatureRowId: string | null; signedPayees: unknown }> {
  const appr = verifyCdaApprovalEvidence(input)
  if (!appr.ok) return appr
  const sig = verifyCdaSignatureEvidence(input)
  if (!sig.ok) return sig
  return { ok: true, approvedBy: appr.approvedBy, signedBy: sig.signedBy, signatureRowId: sig.signatureRowId, signedPayees: sig.signedPayees }
}

// ─── THE REFUSAL, IN WORDS (wave 159 round Z, lane ZD3 — integrator request from lane ZA2) ─────────────────────────────────────
// The CDA doors (app/actions/cda-portal.ts) refuse with codes — "forbidden", "not_found", "cannot_approve_from_status:submitted" —
// and the two CDA review screens (app/dashboard/compliance/components/os/cda-review-panel.tsx and
// app/dashboard/transactions/[id]/cda/cda-workflow-client.tsx) put that code in front of a person. This maps every refusal a CDA
// door returns onto what happened and what to do next. It decides NOTHING: the doors refuse and this only says so, so the approval
// logic is untouched. A refusal the door already wrote as a sentence is kept (several are, e.g. CDA_RELEASE_ROSTER_REFUSAL); a
// database's own message, a record id or a code this table does not know is never shown — the step's own words are. PURE, no
// imports, so a client screen can use it.

/** Which screen step was refused — chooses the words when the code itself is unknown. Never rendered. */
export type CdaStep =
  | "approve" | "sign" | "send" | "send_back" | "override" | "signature_check" | "draft" | "submit"
  | "preliminary_review" | "correction" | "upload" | "close" | "payout" | "reconfirm" | "signed_return"

export interface CdaRefusalCopy {
  /** What happened, in plain words. */
  message: string
  /** What the person can do next; null when the refusal's own sentence already says it, or nothing is left to do. */
  next: string | null
}

const CDA_STEP_WORDS: Record<CdaStep, { did: string; next: string }> = {
  approve:            { did: "The CDA was not approved",                     next: "Refresh the page to see where this CDA is now, then try again." },
  sign:               { did: "The CDA was not signed",                       next: "Refresh the page to see where this CDA is now, then try again." },
  send:               { did: "Nothing was sent to the closing agent",        next: "Refresh the page to see where this CDA is now, then try again." },
  send_back:          { did: "The CDA was not sent back to the agent",       next: "Refresh the page to see where this CDA is now, then try again." },
  override:           { did: "The manual override was not recorded",         next: "Refresh the page, then try the override again." },
  signature_check:    { did: "The signature check did not run",              next: "Try the signature check again shortly." },
  draft:              { did: "The CDA could not be opened for drafting",     next: "Refresh the page, then try again." },
  submit:             { did: "The CDA was not submitted",                    next: "Refresh the page, then submit again." },
  preliminary_review: { did: "The statement review was not recorded",        next: "Refresh the page, then record the review again." },
  correction:         { did: "The correction request was not sent",          next: "Refresh the page, then send the correction again." },
  upload:             { did: "The document was not recorded",                next: "Upload the document again." },
  close:              { did: "The CDA was not closed",                       next: "Refresh the page, then try again." },
  payout:             { did: "Your payout preference was not saved",         next: "Try saving it again." },
  reconfirm:          { did: "The CDA was not re-confirmed",                 next: "Refresh the page, then re-confirm it again." },
  signed_return:      { did: "The signed CDA was not recorded",              next: "Upload the signed CDA again." },
}

/** CHECK vocabulary of closing_disclosure_agreement.status, in words (scripts/check-vocabularies.ts). */
const CDA_STATUS_WORDS: Record<string, string> = {
  approved: "already approved",
  awaiting_preliminary_cd: "waiting for the preliminary closing statement",
  cancelled: "cancelled",
  changes_requested: "back with the agent for changes",
  drafting: "still being drafted",
  pending: "not submitted yet",
  rejected: "rejected",
  submitted: "submitted and waiting for compliance",
}

const SUPPORT = "Try again shortly; if it keeps happening, contact platform support."

/** Every refusal code a CDA door returns, in words. `detail: true` keeps a tail the door wrote as a sentence (never an id). */
const CDA_REFUSAL_WORDS: Record<string, { message: string; next: string | null; detail?: true }> = {
  unauthenticated: { message: "Your session has ended, so nothing was done.", next: "Sign in again, then retry." },
  no_tenant: { message: "Your account is not linked to a brokerage, so nothing was done.", next: "Sign in with your brokerage account." },
  not_on_deal_desk: { message: "Only the deal's team, its coordinator, compliance and the broker can act on this CDA, and this deal is not one you work.", next: "Ask the deal's broker or compliance officer to do this step." },
  forbidden: { message: "Your role cannot do this step on a CDA.", next: "Ask a compliance officer, a broker or an admin to do it.", detail: true },
  forbidden_broker_only: { message: "Only a broker or a broker admin can sign the CDA.", next: "Ask the brokerage's broker to sign it." },
  forbidden_release_roster: { message: "Only the brokerage's compliance officer, a broker or an admin can release a disbursement authorization to the closing agent.", next: "Ask one of them to send it." },
  not_found: { message: "This CDA could not be found in your brokerage — it may have been replaced.", next: "Refresh the page." },
  transaction_not_found: { message: "This deal could not be found in your brokerage.", next: "Open the deal again from your transactions list." },
  invalid_transaction: { message: "This deal could not be found in your brokerage.", next: "Open the deal again from your transactions list." },
  handled_via_external_form_platform: { message: "This brokerage signs CDAs on its outside forms platform, so this step is not done here.", next: "Complete it on the forms platform, then upload the signed CDA on this deal." },
  brokerage_on_platform_use_in_app_broker_signature: { message: "This brokerage signs CDAs here in the app, so an outside signed copy is not accepted.", next: "Have the broker sign it from the review queue." },
  agent_signoff_required: { message: "The agent has not signed off on this CDA yet, so it cannot be approved.", next: "Ask the deal's agent to review and sign off, then approve it." },
  signature_check_failed_use_manual_override: { message: "Required signatures are missing on this deal's documents.", next: "Collect the missing signatures, or use Manual Override with a written reason if you still need to approve." },
  contract_check_failed_use_manual_override: { message: "The CDA split does not match the agent's brokerage contract.", next: "Send it back for changes, or use Manual Override with a written reason if the difference is intentional." },
  preliminary_statement_correction_pending: { message: "A correction to the preliminary closing statement is still open, so its figures cannot be approved yet.", next: "Review the corrected statement from title, then approve." },
  closing_file_not_ready: { message: "The closing file is not ready.", next: "Clear what the closing file lists, then try again.", detail: true },
  final_compliance_failed: { message: "The final compliance check found open items on this deal.", next: "Fix the items listed, then submit again." },
  attestation_not_asked: { message: "The closing question could not be added to this deal's checklist, so nothing was submitted.", next: SUPPORT },
  attestation_not_upgraded: { message: "The closing question could not be made a required item on this deal's checklist, so nothing was submitted.", next: SUPPORT },
  attestation_missing: { message: "The closing question could not be found on this deal, so the answer was not saved.", next: "Refresh the page and answer again; if it keeps happening, contact platform support." },
  closing_attestation_required: { message: "The closing question has not been answered: is any executed change (an amendment, an addendum, a fee change) unrecorded?", next: "Answer the closing question on this page, then submit again." },
  broker_signature_required: { message: "The broker has not signed this CDA yet, so it cannot go to the closing agent.", next: "Ask the broker to sign it, then send it." },
  already_signed: { message: "The broker has already signed this CDA.", next: "Refresh the page — it is ready to send to the closing agent." },
  already_delivered: { message: "This CDA has already been delivered to the closing agent.", next: "Refresh the page to see the delivery." },
  cda_already_approved: { message: "This CDA is already approved, so it can no longer be edited.", next: "If a figure is wrong, ask compliance to send it back for changes." },
  cda_already_authorized: { message: "A disbursement authorization has already been released on this deal, so how it closes cannot change.", next: "Ask compliance or the broker if something has to change." },
  only_assigned_agent_can_draft: { message: "Only the deal's assigned agent can draft its CDA.", next: "Ask the assigned agent to draft it." },
  only_assigned_agent_can_submit: { message: "Only the deal's assigned agent can submit its CDA.", next: "Ask the assigned agent to submit it." },
  deal_closes_without_cda: { message: "This deal closes without a CDA.", next: "Use the payout preference on this page instead.", detail: true },
  deal_uses_cda: { message: "This deal closes with a CDA, so a payout preference is not used.", next: "Draft and submit the CDA instead.", detail: true },
  deal_completed: { message: "This deal is already completed, so how it closes cannot change.", next: "Ask compliance if something has to change." },
  mode_invalid: { message: "That closing choice is not one this deal accepts.", next: "Refresh the page and choose again." },
  already_in_mode: { message: "The deal is already set to close that way.", next: null },
  reason_required: { message: "A reason is required.", next: "Write what has to change, then send it." },
  reason_required_min_10_chars: { message: "The override reason must be at least 10 characters.", next: "Write a fuller reason, then try again." },
  description_required: { message: "The unrecorded change was not described.", next: "Add a short description, then answer again." },
  answer_invalid: { message: "That answer is not one of the choices.", next: "Choose an answer, then save it again." },
  no_preliminary_statement_on_file: { message: "No preliminary closing statement is on file for this deal.", next: "Upload the preliminary statement from title first." },
  no_discrepancy_documented: { message: "No discrepancy was described, so no correction was sent.", next: "List what is wrong on the statement, then send the correction." },
  document_not_on_this_deal: { message: "That document is not on this deal.", next: "Choose a document from this deal's file." },
  signed_document_required: { message: "No signed CDA was attached.", next: "Attach the signed CDA, then upload it again." },
  no_signed_cda_pdf: { message: "There is no signed CDA document to send.", next: "Have the broker sign it so the signed document exists, then send it." },
  cda_partner_payee_unnamed: { message: "An outside payee on this CDA has no name on file, so the closing agent could not be told who to pay. Nothing was sent.", next: "Add the referral partner's name on the deal, then send it again." },
  transaction_has_no_agent: { message: "This deal has no agent assigned.", next: "Assign the deal's agent, then try again." },
  agent_user_not_found: { message: "The deal's agent has no sign-in on file, so they could not be told.", next: "Check the agent's account, then try again." },
  statement_hold_unverified: { message: "The statement hold could not be confirmed, so nothing was attached.", next: SUPPORT, detail: true },
  delivery_failed: { message: "The CDA could not be delivered to the closing agent.", next: "Check the closing agent's address on the deal, then send it again; if it keeps happening, contact platform support." },
  delivery_not_recorded: { message: "The CDA may have been delivered, but the delivery could not be recorded.", next: "Do not send it again yet — refresh the page; if it still shows as not sent, contact platform support." },
}

const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i
/** A database's or a provider's own message — accurate, and not something a person can act on. */
const TECHNICAL_RE = /PGRST\d|violates|row-level security|permission denied|duplicate key|does not exist|null value in column|syntax error|JWT|ECONN|fetch failed|\bundefined\b|\bnull\b|matched no row|no row/i

function humanTail(tail: string): string | null {
  const t = tail.trim()
  if (!t || !/\s/.test(t) || UUID_RE.test(t) || TECHNICAL_RE.test(t) || /\b[a-z]+_[a-z_]+\b/.test(t)) return null
  return /[.!?]$/.test(t) ? t : `${t}.`
}

/** PURE — the words a person reads for a CDA door's refusal. Never returns the code, an id or a database message. */
export function explainCdaRefusal(step: CdaStep, error: unknown): CdaRefusalCopy {
  const words = CDA_STEP_WORDS[step]
  const raw = typeof error === "string" ? error.trim() : ""
  const unknown: CdaRefusalCopy = { message: `${words.did}.`, next: words.next }
  if (!raw) return unknown
  const coded = /^([a-z][a-z0-9_]*)(?::\s*([\s\S]*))?$/.exec(raw)
  if (!coded) {
    // Already a sentence: the door's own words are kept — they start with a capital — unless they are a database's message, carry a
    // record id or a snake_case name.
    if (!/^[A-Z"“]/.test(raw) || TECHNICAL_RE.test(raw) || UUID_RE.test(raw) || /\b[a-z]+_[a-z0-9_]+\b/.test(raw)) return { message: `${words.did}: the record could not be saved or read.`, next: SUPPORT }
    return { message: raw, next: null }
  }
  const [, code, tail = ""] = coded
  const status = /^cannot_[a-z_]+_from_status$/.test(code) ? tail.trim() : null
  if (status !== null) {
    const where = CDA_STATUS_WORDS[status]
    return { message: where ? `${words.did}: this CDA is ${where}.` : `${words.did}: this step does not apply to the CDA as it stands now.`, next: "Refresh the page to see where it is now." }
  }
  const known = CDA_REFUSAL_WORDS[code]
  if (known) {
    const kept = known.detail ? humanTail(tail) : null
    return { message: kept ? `${known.message} ${kept}` : known.message, next: known.next }
  }
  if (/_read_refused$|_unreadable$|_unavailable$/.test(code)) return { message: `${words.did}: part of the record this step depends on could not be read.`, next: SUPPORT }
  if (/_not_recorded$|_failed$|_refused$/.test(code)) return { message: `${words.did}: the change could not be saved.`, next: SUPPORT }
  return { message: `${words.did}. The reason given is not one this screen can explain.`, next: `${words.next} If it keeps happening, contact platform support.` }
}

/** The copy as one line, for a screen that shows a single string. */
export function cdaRefusalText(copy: CdaRefusalCopy): string {
  return copy.next ? `${copy.message} Next step: ${copy.next}` : copy.message
}

/**
 * PURE — one missing-document line of the signature check (app/actions/cda-portal.ts runSignatureCheckForCdaAction writes
 * missing_docs as { document_type, reason } with the stored status inside the reason, e.g. `Status="pending_signature" — …`), in
 * words for the review screen. Display only: the check and its verdict are unchanged.
 */
export function cdaMissingDocWords(d: { document_type?: unknown; reason?: unknown }): string {
  const plain = (v: unknown) => String(v ?? "").replace(/_/g, " ").trim()
  const type = plain(d.document_type) || "A document"
  const reason = String(d.reason ?? "")
    .replace(/^(?:Document )?status="([^"]*)"\s*/i, (_m, st: string) => `it is ${plain(st) || "in no status"} `)
    .replace(/not finalized \+ signed/, "not finalized and signed")
    .replace(/\b[a-z]+(?:_[a-z0-9]+)+\b/g, (w) => w.replace(/_/g, " "))
    .trim()
  return `${type.charAt(0).toUpperCase()}${type.slice(1)}: ${reason || "not signed off"}`
}
