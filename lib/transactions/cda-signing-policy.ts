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
