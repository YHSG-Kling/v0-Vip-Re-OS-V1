// ─── COMMISSION-LEAK REAPER (Finance Manager) ────────────────────────────────
// Nothing-falls-through guard for brokerage MONEY: a deal that closed but whose
// commission the agent/broker can't SEE — no row in `agent_commissions`, the table
// the earnings P&L dashboard actually reads. This catches both failure modes: the
// on-close calc failing (stage-progression doesn't block the close on commission
// failure) AND the engine's dashboard-bridge write failing — either way the agent's
// commission would silently show $0. Scans recently-closed transactions and
// escalates ONCE per deal. Pure policy in commission-leak-policy.ts.
//
// WAVE 159 (lane Y3 — owner addendum 2026-12-09 §2A, gates G159-N08 / N09): THE CLOSED-DEAL COMMISSION RECONCILER. Extended
// here, on the survivor (CLAUDE.md §1 LAW 1), rather than built beside it: the reaper asked "does any row exist?" and belled the
// agent alone. It now runs the WHOLE reconciliation (judgeClosedDealCommission, pure, in the policy module) and:
//   · reconcileClosedDealCommission — reads the facts tenant-pinned (every error read; an unreadable fact fails CLOSED), and
//       · RECONCILED / ZERO FEE ATTESTED → one receipt in the action ledger (`finance.commission_reconciliation.record`) carrying
//         every payable's state (lib/commission/ledger-sync.ts deriveCommissionPaymentState) and the receipts; an open exception
//         is RESOLVED by an appended `finance.commission_exception.resolve` row and its task completed — completed_by stays NULL:
//         the reconciler observed the facts, it is never recorded as a human approver;
//       · EXCEPTION → `finance.commission_exception.raise` (COMMISSION_EXCEPTION / CLOSED — PAYOUT REVIEW, once per finding set
//         and cycle — the ledger's UNIQUE idempotency key is the dedupe), a durable resolution task (deadline, re-opened while the
//         exception stands, escalated once when overdue), and ONE alert per person to finance, compliance, the deal coordinator(s)
//         and the responsible agent(s) + the finance → deal coordinator / compliance signals. It never writes an amount.
//   · readClosedDealCommission — the same verdict, READ-ONLY (writes nothing): the deal's exception view and the freeze below.
//   · commissionExceptionHold — the FREEZE every payout door asks (lib/kernel/financial.ts loadPayoutGateInputs and
//     lib/commission/settlement-ledger.ts recordSettlementPayment for brokerage and team legs).
//   · attestZeroFeeClose — the ONLY way a zero / no-commission close stops being an exception: a brokerage finance admin who is
//     NOT an agent on the deal attests it against executed evidence on the deal; the agent cannot self-approve (N09 NEGATIVE).
// Called at the close (lib/commission/reconcile-tracking.ts finalizeCommissionAtClose — both close doors reach it) and by the
// reaper net (lib/intelligence/reaper-net.ts domain commission_unrecorded) as the retry / safety net.

// TOMBSTONE (wave 159, lane Y3): the reaper's single agent-only bell (sentinelWrite of one `commission_unrecorded` notification to
// the responsible agent) is SUPERSEDED by alertOnce below — the same type, now to finance, compliance, the deal coordinator(s) and
// the agent(s), COUNTED (an alert is this reaper's business write, not an echo of one). resolveResponsibleAgentUserId's contact
// lookup is replaced by the deal's own agent ids (transactions.agent_id / buyer_agent_id / seller_agent_id → agents.user_id).
import { createHash } from "node:crypto"
import { createServiceClient } from "@/lib/supabase/service"
import {
  classifyCommissionLeak,
  CLOSED_STATUSES,
  COMMISSION_EXCEPTION_LABEL,
  COMMISSION_EXCEPTION_RESOLUTION_DAYS,
  judgeClosedDealCommission,
  type ClosedDealCommissionFacts,
  type ClosedDealCommissionVerdict,
} from "./commission-leak-policy"

type Svc = ReturnType<typeof createServiceClient>

export interface CommissionLeakReapResult {
  scanned: number
  escalated: number
  /** Deals the reconciler recorded as reconciled / attested on this run, and exceptions it resolved. */
  reconciled?: number
  resolved?: number
  /** Wave 159 round Y review (C10): true when the page cap was reached with more closed deals left in the lookback — the rest are
   *  picked up by the next run only if this run's pages did not already cover them; said, never silent. */
  truncated?: boolean
}

// The exception's ledger vocabulary (domain.entity.action — lib/kernel/action-ledger.ts ACTION_NAME_PATTERN).
const COMMISSION_EXCEPTION_RAISE_ACTION = "finance.commission_exception.raise"
const COMMISSION_EXCEPTION_RESOLVE_ACTION = "finance.commission_exception.resolve"
const COMMISSION_EXCEPTION_ESCALATE_ACTION = "finance.commission_exception.escalate"
const COMMISSION_RECONCILIATION_ACTION = "finance.commission_reconciliation.record"
const COMMISSION_ZERO_FEE_ATTEST_ACTION = "finance.commission_zero_fee.attest"
/** transaction_tasks.category of the durable resolution task (the column carries no CHECK). */
const COMMISSION_EXCEPTION_TASK_CATEGORY = "commission_exception"
/** The reaper net's existing notification type for this domain — one vocabulary, never a second spelling. */
const ALERT_TYPE = "commission_unrecorded"
const ZERO_FEE_STATEMENT_MIN = 20
const ZERO_FEE_EVIDENCE_KINDS = ["transaction_document", "commission_adjustment", "listing_agreement", "buyer_broker_agreement"] as const
type ZeroFeeEvidenceKind = (typeof ZERO_FEE_EVIDENCE_KINDS)[number]
interface ZeroFeeEvidence { kind: ZeroFeeEvidenceKind; id: string }

/**
 * Which deal documents can EXPLAIN a zero commission: an agreement, a waiver or a commission record — never a photo, an inspection,
 * an insurance binder or a closing statement merely because it was approved (review finding C14). transaction_documents.doc_type is
 * free text (no CHECK; tenant classification rules name their own types), so the class is read from its words: a named agreement-class
 * type, or any type carrying one of these words. A document with NO declared type (the deal page files every upload as "upload") is
 * judged by the name its reviewer approved it under; a declared non-agreement type is refused whatever its name claims.
 */
const ZERO_FEE_DOC_TYPES = new Set(["purchase_agreement", "contract", "addendum", "amendment", "listing_agreement", "buyer_representation_agreement",
  "buyer_representation", "counter_offer", "acceptance", "lease_agreement", "cda", "cda_signed_external", "commission_waiver", "commission_agreement", "referral_agreement"])
const ZERO_FEE_DOC_WORDS = new Set(["agreement", "agreements", "waiver", "waivers", "contract", "contracts", "addendum", "amendment", "cda", "commission", "referral", "concession"])
const UNDECLARED_DOC_TYPES = new Set(["", "upload", "other", "unknown", "document", "file"])
const docWords = (v: string) => v.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
function explainsZeroFee(docType: string | null | undefined, label: string | null | undefined): boolean {
  const type = docWords(String(docType ?? "")).join("_")
  if (!UNDECLARED_DOC_TYPES.has(type)) return ZERO_FEE_DOC_TYPES.has(type) || type.split("_").some((w) => ZERO_FEE_DOC_WORDS.has(w))
  return docWords(String(label ?? "")).some((w) => ZERO_FEE_DOC_WORDS.has(w))
}

const DAY_MS = 86_400_000
const ymd = (d: Date) => d.toISOString().slice(0, 10)

interface DealRow {
  id: string; status: string | null; stage: string | null; close_date: string | null
  agent_id: string | null; buyer_agent_id: string | null; seller_agent_id: string | null
  commission_percentage: unknown; commission_final_source: string | null
  listing_id: string | null; buyer_contact_id: string | null; property_address: string | null
}
const DEAL_COLUMNS = "id, status, stage, close_date, agent_id, buyer_agent_id, seller_agent_id, commission_percentage, commission_final_source, listing_id, buyer_contact_id, property_address"

// ─── READ THE FACTS ────────────────────────────────────────────────────────────────────────────────────────────────────────

async function loadClosedDealCommissionFacts(svc: Svc, brokerageId: string, transactionId: string, now: Date): Promise<{ facts: ClosedDealCommissionFacts; deal: DealRow | null; ledgerRows: Array<Record<string, any>> }> {
  const unreadable: string[] = []
  const empty: ClosedDealCommissionFacts = { now, unreadable, deal: null, payables: [], rateResolvedFrom: null, cda: null, referralObligations: [], referralLinesLive: 0, approvedAdjustments: [], zeroFee: null }
  const { data: dealData, error: dealErr } = await svc.from("transactions").select(DEAL_COLUMNS).eq("id", transactionId).eq("brokerage_id", brokerageId).maybeSingle()
  if (dealErr) { unreadable.push("the deal"); return { facts: empty, deal: null, ledgerRows: [] } }
  const deal = (dealData ?? null) as DealRow | null
  const pin = (t: string, cols: string) => svc.from(t).select(cols).eq("brokerage_id", brokerageId).eq("transaction_id", transactionId)
  const SETTLEMENT_COLS = "id, edge_key, leg, payer_type, amount_cents, entry_type"
  if (!deal) {
    // WAVE 159 Dec 23 (lane MN — Z20): no deal of this brokerage — but a settlement payment may still name it (a payment that
    // matches no deal). Read it, tenant-pinned and error-read, so the judge can raise it rather than call the deal "not closed".
    const settlement = await readDealSettlementFacts(svc, brokerageId, transactionId, now, await pin(SETTLEMENT_PAYMENTS_TABLE, SETTLEMENT_COLS), unreadable)
    return { facts: { ...empty, settlement }, deal: null, ledgerRows: [] }
  }

  const [ac, calc, cda, refs, refLines, adj, att, settled] = await Promise.all([
    pin("agent_commissions", "id, agent_id, side, status, gross_commission, agent_commission, net_to_agent, approved_at, paid_at, deposit_received_at, payment_initiated_at, payment_received_at, reconciled_at"),
    pin("commission_calculations", "id, engine_inputs, calculated_at").order("calculated_at", { ascending: false }).limit(1),
    pin("closing_disclosure_agreement", "id, agent_id, status, gross_commission, broker_approved_at, changes_requested_at, updated_at").order("updated_at", { ascending: false }).limit(1),
    pin("referrals", "id, referral_fee_pct, commission_amount, status"),
    pin("commission_distributions", "id, status, voided_at").eq("distribution_type", "referral"),
    pin("commission_adjustments", "id, approval_status, approval_decided_at, is_active").eq("approval_status", "approved"),
    svc.from("agent_action_ledger").select("id, actor_user_id, detail, created_at").eq("brokerage_id", brokerageId).eq("action", COMMISSION_ZERO_FEE_ATTEST_ACTION)
      .eq("subject_id", transactionId).eq("status", "executed").order("created_at", { ascending: false }).limit(1),
    // WAVE 159 Dec 23 (lane MN — Z20 / RA12): the attested settlement payments (append-only; reversals are negative rows).
    pin(SETTLEMENT_PAYMENTS_TABLE, SETTLEMENT_COLS),
  ])
  if (ac.error) unreadable.push("the commission ledger")
  if (calc.error) unreadable.push("the commission calculation")
  if (cda.error) unreadable.push("the CDA")
  if (refs.error) unreadable.push("the deal's referrals")
  if (refLines.error) unreadable.push("the referral lines")
  if (adj.error) unreadable.push("the approved concessions")
  // An unread attestation is ABSENT, never an excuse — the judge names it only where it could have excused a finding.
  const zeroFeeUnreadable = !!att.error

  const ledgerRows = (ac.data ?? []) as Array<Record<string, any>>
  const payables = ledgerRows.map((r) => ({
    id: String(r.id), agentId: r.agent_id ?? null, side: r.side ?? null, status: r.status ?? null, gross: r.gross_commission,
    payeeAmounts: [r.agent_commission, r.net_to_agent],
    approvedAt: r.approved_at ?? null, paidAt: r.paid_at ?? null, depositReceivedAt: r.deposit_received_at ?? null,
    paymentInitiatedAt: r.payment_initiated_at ?? null, paymentReceivedAt: r.payment_received_at ?? null, reconciledAt: r.reconciled_at ?? null,
  }))
  const calcRow = ((calc.data ?? []) as Array<{ engine_inputs?: any }>)[0]
  const cdaRow = ((cda.data ?? []) as Array<Record<string, any>>)[0]
  const attRow = ((att.data ?? []) as Array<{ id: string; actor_user_id: string | null; detail: any }>)[0]
  const zeroFee = attRow ? await verifyZeroFeeAttestation(svc, brokerageId, deal, payables.map((p) => p.agentId), attRow) : null
  const settlement = await readDealSettlementFacts(svc, brokerageId, transactionId, now, settled, unreadable)

  const facts: ClosedDealCommissionFacts = {
    now, unreadable,
    deal: { status: deal.status, stage: deal.stage, closeDate: deal.close_date, dealRate: deal.commission_percentage, finalSource: deal.commission_final_source },
    payables,
    rateResolvedFrom: (calcRow?.engine_inputs?.applied?.resolved_from as string | undefined) ?? null,
    cda: cdaRow ? { agentId: cdaRow.agent_id ?? null, status: cdaRow.status ?? null, gross: cdaRow.gross_commission, brokerApprovedAt: cdaRow.broker_approved_at ?? null, changesRequestedAt: cdaRow.changes_requested_at ?? null } : null,
    referralObligations: ((refs.data ?? []) as Array<Record<string, any>>).filter((ref) => (ref.status ?? "") !== "lost").map((ref) => ({ id: String(ref.id), feePct: ref.referral_fee_pct, amount: ref.commission_amount })),
    referralLinesLive: ((refLines.data ?? []) as Array<{ status?: string | null; voided_at?: string | null }>).filter((line) => !line.voided_at && (line.status ?? "") !== "voided").length,
    approvedAdjustments: ((adj.data ?? []) as Array<Record<string, any>>).filter((r) => r.is_active !== false).map((r) => ({ id: String(r.id), decidedAt: r.approval_decided_at ?? null })),
    zeroFee,
    zeroFeeUnreadable,
    settlement,
  }
  return { facts, deal, ledgerRows }
}

/** The settlement ledger's own table (m1120) — the name lib/commission/settlement-ledger.ts writes. */
const SETTLEMENT_PAYMENTS_TABLE = "commission_settlement_payments"
const settlementTableAbsent = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "42P01" || e.code === "PGRST205" || /relation .* does not exist|schema cache/i.test(e.message ?? ""))

/**
 * WAVE 159 Dec 23 (lane MN — Z20 / RA12): THE RECONCILER READS THE SETTLEMENT LEDGER. The deal's attested payments (read above,
 * tenant- and deal-pinned, error READ) are netted per payment line — integer cents, a reversal is its own negative row — and,
 * when any line carries money, paired with what the deal's settlement graph says that line owes, read through ITS one reader
 * (lib/commission/settlement-ledger.ts loadSettlementGraph — the same lines the payment doors judge, never a second derivation).
 * A READER only: whether a pairing disagrees, and by how much is tolerated, is the pure judge's (commission-leak-policy.ts).
 * A refused read is named in `unreadable` (the verdict fails CLOSED); only a ledger that is not in this database (m1120 not
 * applied) reads as "no settlement facts", the same reading settlement-ledger.ts gives it.
 */
async function readDealSettlementFacts(
  svc: Svc, brokerageId: string, transactionId: string, now: Date,
  read: { data: unknown; error: { code?: string; message?: string } | null },
  unreadable: string[],
): Promise<ClosedDealCommissionFacts["settlement"]> {
  if (read.error) {
    if (settlementTableAbsent(read.error)) return null
    unreadable.push("the settlement payments")
    return null
  }
  const rows = (Array.isArray(read.data) ? read.data : []) as Array<{ edge_key?: string | null; leg?: string | null; payer_type?: string | null; amount_cents?: unknown }>
  const net = new Map<string, number>()
  let brokeragePaidOutCents = 0
  for (const r of rows) {
    const cents = Math.round(Number(r.amount_cents ?? 0))
    if (!Number.isFinite(cents)) { unreadable.push("a settlement payment's amount"); return null }
    const key = String(r.edge_key ?? "")
    net.set(key, (net.get(key) ?? 0) + cents)
    if (r.payer_type === "brokerage" || r.leg === "brokerage_to_payee" || r.leg === "brokerage_to_team") brokeragePaidOutCents += cents
  }
  const carrying = [...net.entries()].filter(([, c]) => c !== 0)
  if (carrying.length === 0) return { edges: [], brokeragePaidOutCents }
  const { loadSettlementGraph } = await import("@/lib/commission/settlement-ledger")
  const g = await loadSettlementGraph(svc as never, { brokerageId, transactionId, today: ymd(now) })
  if (!g.ok) {
    // A TEAM-OF-RECORD HOLD KEEPS ITS REASON (wave 159 Dec 23 round B, lane MN2 — independent review A, P2-6): the graph refuses by
    // name (settlement-ledger.ts "team_of_record_hold: <which teams, which dates, who decides>"), and the exception used to read only
    // "facts unreadable: the deal's settlement graph", so the person freezing the deal was not told why or where to fix it.
    const held = /^team_of_record_hold:\s*/.exec(g.error)
    unreadable.push(held ? `the deal's settlement graph — held on its team of record: ${g.error.slice(held[0].length)}` : "the deal's settlement graph")
    return null
  }
  const owed = new Map(g.graph.edges.filter((e) => e.leg !== "settlement_to_brokerage").map((e): [string, number] => [e.key, e.amountCents]))
  return { edges: carrying.map(([key, netCents]) => ({ key, netCents, owedCents: owed.has(key) ? (owed.get(key) as number) : null })), brokeragePaidOutCents }
}

/** The agents rows (agents.id) a user holds in the tenant. agents.id and users.id are DISJOINT (CLAUDE.md §3). */
async function agentIdsOfUser(svc: Svc, brokerageId: string, userId: string): Promise<{ ok: true; ids: string[] } | { ok: false }> {
  const { data, error } = await svc.from("agents").select("id").eq("brokerage_id", brokerageId).eq("user_id", userId)
  if (error) return { ok: false }
  return { ok: true, ids: ((data ?? []) as Array<{ id: string }>).map((r) => r.id) }
}

/** Who may attest a zero-commission close: the brokerage's finance admin (the roster or the m526 principal) — never the
 *  compliance officer (a waiver is a reserved act, lib/auth/agent-work-oversight.ts COMPLIANCE_RESERVED_ACTS). Read from the
 *  users row, tenant-pinned, never from a request value. */
async function attestorSeat(svc: Svc, brokerageId: string, userId: string, isTenantPrincipal: boolean | null | undefined): Promise<{ ok: true; userType: string } | { ok: false; error: string }> {
  const { data, error } = await svc.from("users").select("id, user_type, brokerage_id").eq("id", userId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, error: "Your seat could not be confirmed — nothing was attested." }
  const row = data as { user_type?: string | null } | null
  if (!row) return { ok: false, error: "Your seat is not in this brokerage." }
  const userType = String(row.user_type ?? "")
  const { isBrokerageFinanceAdmin } = await import("@/lib/auth/resolve-user-role")
  if (userType === "compliance_officer") return { ok: false, error: "A compliance officer reviews a zero-commission close but does not approve it — waiving a commission is a finance decision for the brokerage's finance admin." }
  if (!isBrokerageFinanceAdmin({ user_type: userType, is_tenant_principal: isTenantPrincipal === true ? true : null })) {
    return { ok: false, error: "Only the brokerage's finance admin may attest a zero-commission close." }
  }
  return { ok: true, userType }
}

/** Every piece of evidence must be on THIS deal, in THIS tenant, and executed / approved. Returns the problems, in words. */
async function verifyZeroFeeEvidence(svc: Svc, brokerageId: string, deal: DealRow, evidence: ReadonlyArray<{ kind?: unknown; id?: unknown }>): Promise<string[]> {
  const problems: string[] = []
  if (!Array.isArray(evidence) || evidence.length === 0) return ["no executed agreement, concession or waiver is named"]
  for (const e of evidence.slice(0, 10)) {
    const kind = String(e?.kind ?? ""), id = String(e?.id ?? "")
    if (!id) { problems.push("a piece of evidence has no record"); continue }
    if (kind === "transaction_document") {
      const { data, error } = await svc.from("transaction_documents").select("id, transaction_id, status, doc_type, doc_label").eq("id", id).eq("brokerage_id", brokerageId).maybeSingle()
      const r = data as { transaction_id?: string | null; status?: string | null; doc_type?: string | null; doc_label?: string | null } | null
      if (error) problems.push("a document could not be read")
      else if (!r || r.transaction_id !== deal.id) problems.push("a document is not on this deal")
      else if (r.status !== "approved") problems.push("a document has not been reviewed and approved")
      else if (!explainsZeroFee(r.doc_type, r.doc_label)) problems.push("a document is not an agreement, waiver or commission record")
    } else if (kind === "commission_adjustment") {
      const { data, error } = await svc.from("commission_adjustments").select("id, transaction_id, approval_status, evidence_document_id").eq("id", id).eq("brokerage_id", brokerageId).maybeSingle()
      const r = data as { transaction_id?: string | null; approval_status?: string | null; evidence_document_id?: string | null } | null
      if (error) problems.push("a concession could not be read")
      else if (!r || r.transaction_id !== deal.id) problems.push("a concession is not on this deal")
      else if (!["approved", "not_required"].includes(r.approval_status ?? "")) problems.push("a concession has not been approved")
      else if (!r.evidence_document_id) problems.push("an approved concession carries no signed document")
    } else if (kind === "listing_agreement") {
      const { data, error } = await svc.from("listing_agreements").select("id, listing_id, fully_executed_at").eq("id", id).eq("brokerage_id", brokerageId).maybeSingle()
      const r = data as { listing_id?: string | null; fully_executed_at?: string | null } | null
      if (error) problems.push("a listing agreement could not be read")
      else if (!r || !deal.listing_id || r.listing_id !== deal.listing_id) problems.push("a listing agreement is not on this deal")
      else if (!r.fully_executed_at) problems.push("a listing agreement is not fully executed")
    } else if (kind === "buyer_broker_agreement") {
      const { data, error } = await svc.from("buyer_broker_agreements").select("id, buyer_contact_id, status, signed_at").eq("id", id).eq("brokerage_id", brokerageId).maybeSingle()
      const r = data as { buyer_contact_id?: string | null; status?: string | null; signed_at?: string | null } | null
      if (error) problems.push("a buyer agreement could not be read")
      else if (!r || !deal.buyer_contact_id || r.buyer_contact_id !== deal.buyer_contact_id) problems.push("a buyer agreement is not on this deal")
      else if (!r.signed_at || ["draft", "pending_signature", "cancelled"].includes(r.status ?? "")) problems.push("a buyer agreement is not signed")
    } else {
      problems.push("a piece of evidence is not an agreement, concession or document")
    }
  }
  return problems
}

/** Re-verify a recorded attestation at READ time: the attestor is still a finance seat of the tenant, is not an agent on the deal,
 *  and every piece of evidence still stands. A stale or forged-looking attestation explains nothing. */
async function verifyZeroFeeAttestation(svc: Svc, brokerageId: string, deal: DealRow, payableAgentIds: Array<string | null>, row: { id: string; actor_user_id: string | null; detail: any }): Promise<{ valid: boolean; attestationId: string; problems: string[] }> {
  const problems: string[] = []
  const userId = row.actor_user_id
  if (!userId) problems.push("it was not made by a person")
  else {
    // The m526 principal fact is RE-RESOLVED, never taken from the recorded detail (a recorded `true` widens nobody).
    let principal: boolean | null = null
    if (row.detail?.attestor_is_tenant_principal === true) {
      const { resolveTenantPrincipalTeamLead } = await import("@/lib/auth/resolve-user-role")
      const p = await resolveTenantPrincipalTeamLead(svc as never, userId, brokerageId)
      principal = p.ok && p.isPrincipal === true
    }
    const seat = await attestorSeat(svc, brokerageId, userId, principal)
    if (!seat.ok) problems.push("the person who attested it no longer holds a finance seat")
    const mine = await agentIdsOfUser(svc, brokerageId, userId)
    const onDeal = new Set([deal.agent_id, deal.buyer_agent_id, deal.seller_agent_id, ...payableAgentIds].filter((x): x is string => !!x))
    if (!mine.ok) problems.push("the attestor's agent record could not be read")
    else if (mine.ids.some((a) => onDeal.has(a))) problems.push("it was attested by an agent on this deal")
  }
  if (!row.detail?.statement_sha256) problems.push("it carries no recorded statement")
  problems.push(...await verifyZeroFeeEvidence(svc, brokerageId, deal, Array.isArray(row.detail?.evidence) ? row.detail.evidence : []))
  return { valid: problems.length === 0, attestationId: row.id, problems }
}

// ─── THE RECONCILER ────────────────────────────────────────────────────────────────────────────────────────────────────────

interface ReconcileClosedDealInput {
  brokerageId: string
  transactionId: string
  /** What asked: the close, the reaper net's retry, or an attestation. (A payout door's freeze check only READS —
   *  readClosedDealCommission — and never reaches this recorder.) */
  trigger: "close" | "reaper" | "attestation"
  now?: Date
}

interface ClosedDealReconciliation {
  verdict: ClosedDealCommissionVerdict
  payableStates: Array<{ payableId: string; state: string; label: string; held: boolean }>
  receiptId: string | null
  exceptionId: string | null
  resolvedId: string | null
  taskId: string | null
  notified: number
  escalated: boolean
  /** Plain-English problems recording the outcome (never hidden; the verdict above still stands). */
  problems: string[]
}

/** READ-ONLY: the facts, the verdict and each payable's payment state (derived from the earnings row AS READ by the one
 *  derivation, lib/commission/ledger-sync.ts). Writes nothing — the payout freeze and the read door use this alone. */
async function readDealCommission(svc: Svc, brokerageId: string, transactionId: string, now: Date) {
  const { facts, deal, ledgerRows } = await loadClosedDealCommissionFacts(svc, brokerageId, transactionId, now)
  const verdict = judgeClosedDealCommission(facts)
  const { deriveCommissionPaymentState, COMMISSION_PAYMENT_STATE_LABELS } = await import("@/lib/commission/ledger-sync")
  const payableStates = ledgerRows.map((row) => {
    const s = deriveCommissionPaymentState(row as never)
    return { payableId: String(row.id), state: s.state, label: COMMISSION_PAYMENT_STATE_LABELS[s.state], held: s.held || verdict.freeze }
  })
  return { facts, deal, verdict, payableStates }
}

/** Where a closed deal's commission stands — judged, never recorded (the read door and the payout freeze). */
export async function readClosedDealCommission(svc: Svc, brokerageId: string, transactionId: string, now: Date = new Date()): Promise<{ verdict: ClosedDealCommissionVerdict; payableStates: ClosedDealReconciliation["payableStates"] }> {
  const { verdict, payableStates } = await readDealCommission(svc, brokerageId, transactionId, now)
  return { verdict, payableStates }
}

interface LedgerHistory { ok: boolean; openRaise: { id: string; key: string; signature: string; deadline: string | null } | null; resolves: number; escalatedRaiseIds: Set<string> }

async function readExceptionHistory(svc: Svc, brokerageId: string, transactionId: string): Promise<LedgerHistory> {
  const { data, error } = await svc.from("agent_action_ledger").select("id, action, idempotency_key, detail, created_at, status")
    .eq("brokerage_id", brokerageId).eq("subject_id", transactionId)
    .in("action", [COMMISSION_EXCEPTION_RAISE_ACTION, COMMISSION_EXCEPTION_RESOLVE_ACTION, COMMISSION_EXCEPTION_ESCALATE_ACTION])
    .order("created_at", { ascending: true })
  if (error) return { ok: false, openRaise: null, resolves: 0, escalatedRaiseIds: new Set() }
  let openRaise: LedgerHistory["openRaise"] = null
  let resolves = 0
  const escalatedRaiseIds = new Set<string>()
  for (const r of (data ?? []) as Array<{ id: string; action: string; idempotency_key: string | null; detail: any; status: string | null }>) {
    if (r.status !== "executed") continue
    if (r.action === COMMISSION_EXCEPTION_RAISE_ACTION) openRaise = { id: r.id, key: r.idempotency_key ?? "", signature: String(r.detail?.signature ?? ""), deadline: typeof r.detail?.deadline === "string" ? r.detail.deadline : null }
    else if (r.action === COMMISSION_EXCEPTION_RESOLVE_ACTION) { resolves++; openRaise = null }
    else if (r.action === COMMISSION_EXCEPTION_ESCALATE_ACTION && r.detail?.raise_id) escalatedRaiseIds.add(String(r.detail.raise_id))
  }
  return { ok: true, openRaise, resolves, escalatedRaiseIds }
}

/** The people an exception reaches: finance (the books tier — the solo owner when no staff seat exists), compliance, the deal's
 *  coordinator(s) and its responsible agent(s). Deduped; a refused read is named, never silently skipped. */
async function exceptionRecipients(svc: Svc, brokerageId: string, deal: DealRow): Promise<{ finance: string[]; compliance: string[]; coordinators: string[]; agents: string[]; problems: string[] }> {
  const problems: string[] = []
  const { resolveOrgRecipients } = await import("@/lib/kernel/org-recipients")
  const { BROKERAGE_FINANCE_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  const record = { agentId: deal.agent_id }
  const finance = await resolveOrgRecipients(svc, brokerageId, { roles: [...BROKERAGE_FINANCE_ADMIN_USER_TYPES], record })
  const compliance = await resolveOrgRecipients(svc, brokerageId, { roles: ["compliance_officer"], record, soloFallback: false })
  const { resolveDealCoordinatorUserIds } = await import("@/lib/auth/agent-work-oversight")
  const dc = await resolveDealCoordinatorUserIds(svc as never, brokerageId, [deal.id])
  const coordinators = dc.ok ? dc.userIdsByDeal.get(deal.id) ?? [] : []
  if (!dc.ok) problems.push("the deal's coordinator could not be read")
  const agentIds = [...new Set([deal.agent_id, deal.buyer_agent_id, deal.seller_agent_id].filter((x): x is string => !!x))]
  let agents: string[] = []
  if (agentIds.length > 0) {
    const { data, error } = await svc.from("agents").select("id, user_id").eq("brokerage_id", brokerageId).in("id", agentIds)
    if (error) problems.push("the deal's agents could not be read")
    else agents = [...new Set(((data ?? []) as Array<{ user_id: string | null }>).map((a) => a.user_id).filter((x): x is string => !!x))]
  }
  return { finance, compliance, coordinators, agents, problems }
}

/** ONE alert per person per open exception: an unread alert of this type on this deal already reaches them. */
async function alertOnce(svc: Svc, brokerageId: string, userIds: string[], n: { title: string; body: string; priority: "critical" | "high"; dedupe: boolean; transactionId: string }): Promise<{ sent: number; problems: string[] }> {
  let sent = 0
  const problems: string[] = []
  for (const userId of [...new Set(userIds)]) {
    if (n.dedupe) {
      const { data: prior, error } = await svc.from("notifications").select("id").eq("brokerage_id", brokerageId).eq("user_id", userId)
        .eq("type", ALERT_TYPE).eq("entity_id", n.transactionId).eq("is_read", false).limit(1)
      if (error) { problems.push("an earlier alert could not be checked — that person was not alerted twice blind"); continue }
      if ((prior ?? []).length > 0) continue
    }
    const { data, error } = await svc.from("notifications").insert({
      user_id: userId, brokerage_id: brokerageId, type: ALERT_TYPE, title: n.title, body: n.body,
      entity_type: "transaction", entity_id: n.transactionId, priority: n.priority, is_read: false, channel: "in_app",
    }).select("id")
    if (error || !Array.isArray(data) || data.length !== 1) problems.push(`an alert was not saved${error ? `: ${error.message}` : ""}`)
    else sent++
  }
  return { sent, problems }
}

/** The durable resolution task: one OPEN task per deal; re-opened (a NEW row, history kept) while the exception stands. */
async function ensureExceptionTask(svc: Svc, brokerageId: string, deal: DealRow, t: { title: string; description: string; dueDate: string; assignee: string | null }): Promise<{ id: string | null; created: boolean; reopened: boolean; dueDate: string | null; problem?: string }> {
  const { data: tasks, error } = await svc.from("transaction_tasks").select("id, status, due_date, created_at")
    .eq("brokerage_id", brokerageId).eq("transaction_id", deal.id).eq("category", COMMISSION_EXCEPTION_TASK_CATEGORY).order("created_at", { ascending: true })
  if (error) return { id: null, created: false, reopened: false, dueDate: null, problem: `the resolution task could not be read: ${error.message}` }
  const rows = (tasks ?? []) as Array<{ id: string; status: string | null; due_date: string | null }>
  const open = rows.find((r) => r.status === "pending" || r.status === "in_progress")
  if (open) return { id: open.id, created: false, reopened: false, dueDate: open.due_date }
  const reopened = rows.length > 0
  const { data, error: insErr } = await svc.from("transaction_tasks").insert({
    brokerage_id: brokerageId, transaction_id: deal.id, category: COMMISSION_EXCEPTION_TASK_CATEGORY,
    title: (reopened ? `${t.title} (re-opened — the exception still stands)` : t.title).slice(0, 180),
    description: t.description.slice(0, 2000), priority: "critical", status: "pending", due_date: t.dueDate,
    assigned_user_id: t.assignee, ai_generated: false, automatable: false,
  }).select("id")
  const id = Array.isArray(data) ? (data[0] as { id?: string } | undefined)?.id ?? null : null
  if (insErr || !id) return { id: null, created: false, reopened, dueDate: null, problem: `the resolution task was not saved${insErr ? `: ${insErr.message}` : ""}` }
  return { id, created: true, reopened, dueDate: t.dueDate }
}

export async function reconcileClosedDealCommission(svc: Svc, input: ReconcileClosedDealInput): Promise<ClosedDealReconciliation> {
  const now = input.now ?? new Date()
  const { facts, deal: dealOfTenant, verdict, payableStates } = await readDealCommission(svc, input.brokerageId, input.transactionId, now)
  const result: ClosedDealReconciliation = { verdict, payableStates, receiptId: null, exceptionId: null, resolvedId: null, taskId: null, notified: 0, escalated: false, problems: [] }
  if (verdict.verdict === "not_closed") return result
  // WAVE 159 Dec 23 (lane MN — Z20): a settlement payment recorded against a deal this brokerage does not have is RAISED like any
  // other exception (the ledger record, the finance alert, the freeze) — without a task, which needs the tenant's own deal row.
  const paymentWithoutDeal = !dealOfTenant && verdict.verdict === "exception" && verdict.findings.some((x) => x.kind === "settlement_unmatched")
  if (!dealOfTenant && !paymentWithoutDeal) return result
  const deal: DealRow = dealOfTenant ?? {
    id: input.transactionId, status: null, stage: null, close_date: null, agent_id: null, buyer_agent_id: null, seller_agent_id: null,
    commission_percentage: null, commission_final_source: null, listing_id: null, buyer_contact_id: null, property_address: null,
  }
  const exceptionTask = (t: { title: string; description: string; dueDate: string; assignee: string | null }) => dealOfTenant
    ? ensureExceptionTask(svc, input.brokerageId, deal, t)
    : Promise.resolve({ id: null, created: false, reopened: false, dueDate: null, problem: "no deal of this brokerage carries the payment, so no task could be attached — the exception and its alert stand" })

  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const history = await readExceptionHistory(svc, input.brokerageId, input.transactionId)
  if (!history.ok) result.problems.push("the exception history could not be read")
  const finance = { type: "manager" as const, managerKey: "finance_manager" }
  const subject = { type: "transaction", id: input.transactionId }
  const where = deal.property_address ? deal.property_address : "a closed deal"

  if (verdict.verdict !== "exception") {
    // RESOLVE an open exception — appended, never an edit of the raise; the task completes with NO human named.
    if (history.openRaise) {
      const raiseId = history.openRaise.id
      const r = await withActionLedger<{ id: string | null }>(
        { brokerageId: input.brokerageId, action: COMMISSION_EXCEPTION_RESOLVE_ACTION, actor: finance, subject, reasonCode: "TRANSACTION_MILESTONE",
          reasonDetail: `${verdict.label} — the commission now reconciles`, idempotencyKey: `commission_exception_resolve:${raiseId}`, riskClass: "FINANCIAL", systemSource: "commission_reconciler",
          detail: { raise_id: raiseId, verdict: verdict.verdict, state: verdict.state, trigger: input.trigger, resolved_by: "the facts reconciled", attestation_id: facts.zeroFee?.attestationId ?? null, human_approver: null } },
        async () => {
          const { data, error } = await svc.from("transaction_tasks").update({ status: "completed", completed_at: now.toISOString(), completed_by: null, updated_at: now.toISOString() })
            .eq("brokerage_id", input.brokerageId).eq("transaction_id", input.transactionId).eq("category", COMMISSION_EXCEPTION_TASK_CATEGORY).in("status", ["pending", "in_progress"]).select("id")
          if (error) result.problems.push(`the resolution task was not completed: ${error.message}`)
          return { id: Array.isArray(data) && data.length > 0 ? String((data[0] as { id: string }).id) : null }
        },
        { settle: () => ({ status: "executed", outcome: "exception_resolved" }), replay: (c) => { if (c.kind === "refused") result.problems.push(`the resolution could not be recorded: ${c.error}`); return { id: null } } },
        { client: svc as never },
      )
      result.resolvedId = raiseId
      result.taskId = r.id
    }
    // ONE receipt per distinct position: the verdict, each payable's state, and the money-movement receipts (a deposit arriving
    // from title days after the close is a NEW position and a new receipt; the same position re-run is the same key — no duplicate).
    const digest = createHash("sha256").update(JSON.stringify([verdict.verdict, payableStates.map((p) => [p.payableId, p.state]), verdict.receipts])).digest("hex").slice(0, 32)
    const receipt = await withActionLedger<{ recorded: boolean }>(
      { brokerageId: input.brokerageId, action: COMMISSION_RECONCILIATION_ACTION, actor: finance, subject, reasonCode: "TRANSACTION_MILESTONE",
        reasonDetail: verdict.label, idempotencyKey: `commission_reconciled:${input.transactionId}:${digest}`, riskClass: "FINANCIAL", systemSource: "commission_reconciler",
        detail: { verdict: verdict.verdict, state: verdict.state, label: verdict.label, trigger: input.trigger, payable_states: payableStates.map((p) => ({ payable_id: p.payableId, state: p.state })), receipts: verdict.receipts, attestation_id: facts.zeroFee?.valid ? facts.zeroFee.attestationId : null } },
      async () => ({ recorded: true }),
      { settle: () => ({ status: "executed", outcome: "commission_reconciled" }), replay: (c) => { if (c.kind === "refused") result.problems.push(`the reconciliation receipt could not be recorded: ${c.error}`); return { recorded: false } } },
      { client: svc as never },
    )
    if (receipt.recorded) {
      const { data } = await svc.from("agent_action_ledger").select("id").eq("idempotency_key", `commission_reconciled:${input.transactionId}:${digest}`).maybeSingle()
      result.receiptId = (data as { id?: string } | null)?.id ?? null
    }
    return result
  }

  // ── EXCEPTION ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  // The DEADLINE belongs to the exception, not to a task: set once when it is raised and carried by every re-opened task, so an
  // exception someone keeps closing without resolving still reaches its deadline and escalates.
  const sameOpen = !!history.openRaise && history.openRaise.signature === verdict.signature
  // Wave 159 round Y review (C10): the deadline anchors on the FIRST detection of the open exception, not on the latest
  // signature. A signature that flaps (a finding comes and goes) raises a new record each time; each used to take a fresh
  // deadline, so an exception that was never resolved never became overdue and never escalated. The open exception's deadline
  // is inherited by its successors until it is RESOLVED (resolve clears openRaise — the next exception starts a new clock).
  const deadline = history.openRaise?.deadline ? history.openRaise.deadline : ymd(new Date(now.getTime() + COMMISSION_EXCEPTION_RESOLUTION_DAYS * DAY_MS))
  const sentences = verdict.findings.map((x) => x.sentence)
  const frozenWords = verdict.freeze ? " Every payout on this deal is frozen until finance resolves it." : ""
  const recipients = await exceptionRecipients(svc, input.brokerageId, deal)
  result.problems.push(...recipients.problems)
  const taskText = {
    title: `${COMMISSION_EXCEPTION_LABEL}: ${where}`,
    description: `${sentences.join(" ")}${frozenWords} Record the commission from the executed agreement and the CDA / closing statement, or — for a genuine zero-commission close — have the brokerage's finance admin attest it against the signed agreement, concession or waiver. Nothing is filled in from a presumed percentage.`,
    dueDate: deadline, assignee: recipients.finance[0] ?? null,
  }
  if (!sameOpen) {
    const key = `commission_exception:${input.transactionId}:c${history.ok ? history.resolves : "x"}:${verdict.signature}`
    const raised = await withActionLedger<{ raised: boolean; taskId: string | null; notified: number }>(
      { brokerageId: input.brokerageId, action: COMMISSION_EXCEPTION_RAISE_ACTION, actor: finance, subject, reasonCode: "STAFF_ALERT",
        reasonDetail: `${COMMISSION_EXCEPTION_LABEL}: ${verdict.findings.map((x) => x.kind).join(", ")}`.slice(0, 500), idempotencyKey: key, riskClass: "FINANCIAL", systemSource: "commission_reconciler",
        detail: { state: verdict.state, label: verdict.label, signature: verdict.signature, kinds: verdict.findings.map((x) => x.kind), findings: sentences, freeze: verdict.freeze, trigger: input.trigger, deadline, supersedes: history.openRaise?.id ?? null, amounts_written: false } },
      async () => {
        const task = await exceptionTask(taskText)
        if (task.problem) result.problems.push(task.problem)
        const body = `${sentences.join(" ")}${frozenWords} Resolve by ${deadline}.`
        const people = [...recipients.finance, ...recipients.compliance, ...recipients.coordinators, ...recipients.agents]
        const sent = await alertOnce(svc, input.brokerageId, people, { title: `${COMMISSION_EXCEPTION_LABEL}: ${where}`, body, priority: verdict.freeze ? "critical" : "high", dedupe: true, transactionId: input.transactionId })
        result.problems.push(...sent.problems)
        const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
        for (const toManager of ["deal_coordinator", "compliance_officer"] as const) {
          const s = await publishManagerSignal({ brokerageId: input.brokerageId, fromManager: "finance_manager", toManager, signalType: "commission_exception_escalated",
            message: `${COMMISSION_EXCEPTION_LABEL}: ${where} — ${sentences.join(" ")}`.slice(0, 500), entityType: "transaction", entityId: input.transactionId,
            payload: { kinds: verdict.findings.map((x) => x.kind), freeze: verdict.freeze, deadline } }, svc as never)
          if (!s.ok) result.problems.push(`the ${toManager === "deal_coordinator" ? "deal coordinator" : "compliance"} signal was not published`)
        }
        return { raised: true, taskId: task.id, notified: sent.sent }
      },
      { settle: (r) => ({ status: "executed", outcome: r.taskId ? "exception_raised" : "exception_raised_task_missing" }), replay: (c) => { if (c.kind === "refused") result.problems.push(`the exception could not be recorded: ${c.error}`); return { raised: false, taskId: null, notified: 0 } } },
      { client: svc as never },
    )
    result.taskId = raised.taskId
    result.notified = raised.notified
    const { data } = await svc.from("agent_action_ledger").select("id").eq("idempotency_key", key).maybeSingle()
    result.exceptionId = (data as { id?: string } | null)?.id ?? null
    if (raised.raised) return result
  } else {
    result.exceptionId = history.openRaise!.id
  }

  // ── RETRY: the exception still stands — the task is re-opened if someone closed it, and an overdue task escalates ONCE. ──
  const task = await exceptionTask(taskText)
  if (task.problem) result.problems.push(task.problem)
  result.taskId = task.id
  const raiseId = result.exceptionId
  if (raiseId && deadline < ymd(now) && !history.escalatedRaiseIds.has(raiseId)) {
    const esc = await withActionLedger<{ notified: number }>(
      { brokerageId: input.brokerageId, action: COMMISSION_EXCEPTION_ESCALATE_ACTION, actor: finance, subject, reasonCode: "STAFF_ALERT",
        reasonDetail: `${COMMISSION_EXCEPTION_LABEL} is overdue`, idempotencyKey: `commission_exception_escalate:${raiseId}`, riskClass: "FINANCIAL", systemSource: "commission_reconciler",
        detail: { raise_id: raiseId, task_id: task.id, deadline, kinds: verdict.findings.map((x) => x.kind) } },
      async () => {
        const sent = await alertOnce(svc, input.brokerageId, [...recipients.finance, ...recipients.compliance], { title: `Overdue — ${COMMISSION_EXCEPTION_LABEL}: ${where}`, body: `This commission exception passed its ${deadline} deadline unresolved. ${sentences.join(" ")}${frozenWords}`, priority: "critical", dedupe: false, transactionId: input.transactionId })
        result.problems.push(...sent.problems)
        return { notified: sent.sent }
      },
      { settle: () => ({ status: "executed", outcome: "exception_escalated" }), replay: (c) => { if (c.kind === "refused") result.problems.push(`the overdue escalation could not be recorded: ${c.error}`); return { notified: 0 } } },
      { client: svc as never },
    )
    result.escalated = esc.notified > 0
    result.notified += esc.notified
  }
  return result
}

/** THE FREEZE every payout door asks. Never throws; anything it cannot establish HOLDS (fail closed). */
export async function commissionExceptionHold(svc: Svc, brokerageId: string, transactionId: string | null | undefined): Promise<{ held: boolean; reason: string | null }> {
  if (!transactionId) return { held: false, reason: null }
  try {
    const r = await readClosedDealCommission(svc, brokerageId, transactionId)
    if (!r.verdict.freeze) return { held: false, reason: null }
    return { held: true, reason: `commission_exception: ${COMMISSION_EXCEPTION_LABEL} — ${r.verdict.findings.filter((x) => x.freezes).map((x) => x.sentence).join(" ")} No payout moves until finance resolves it.` }
  } catch (e) {
    return { held: true, reason: `commission_exception_unchecked: the deal's commission could not be reconciled (${e instanceof Error ? e.message : String(e)}) — no payout moves until it can be` }
  }
}

/** The findings a zero-commission attestation is OFFERED for: the deal's only problem is that its commission is zero or absent
 *  (the overdue-receipt note follows from a zero and rides along). Anything else — a conflict, a duplicate, a changed obligation,
 *  an unreadable record — is finance's to fix on the facts, not to attest away. */
const ATTESTATION_OFFERED_FOR: ReadonlySet<string> = new Set(["commission_missing", "commission_zero_unexplained", "receipt_overdue"])

interface OpenCommissionException {
  transactionId: string
  /** The deal's address, or "A closed deal" — never an id. */
  where: string
  label: string
  findings: string[]
  payoutsFrozen: boolean
  /** The resolution task's due date (YYYY-MM-DD) and id — the person's work item. With no open task (its write was refused at the
   *  close, or a person closed it without resolving the exception) the deadline is the exception's own and the task is null. */
  deadline: string | null
  taskId: string | null
  attestable: boolean
  /** The deal's APPROVED documents — the only evidence the attestation form offers (empty unless attestable). */
  documents: Array<{ id: string; label: string }>
}

/** READ-ONLY: the tenant's open CLOSED — PAYOUT REVIEW exceptions, from their open resolution tasks AND from the exception
 *  record itself, each re-judged now (a deal that no longer judges as an exception is left for the reaper to resolve and is not
 *  listed). Never an amount.
 *  WAVE 159 · ROUND Z · LANE ZA2 (punch list P6 / Z20 / RA12 — the 159Y3 F7 blind spot): the queue used to be read from open TASKS
 *  only, so a deal whose exception was raised at the close but whose task was not saved, or whose task a person closed without
 *  resolving the exception, was missing from the panel until the reaper's next sweep re-opened a task. The exception's own record —
 *  the newest `finance.commission_exception.raise` / `.resolve` row of each deal on the action ledger, raise = open — now lists it
 *  on the SAME request as the close, with the exception's deadline and no task. A ledger that cannot be read refuses the whole
 *  queue (a list missing deals is never shown as the list).
 *  `admit` is the caller's BOOKS REACH, asked of each deal's agent (agents.id) BEFORE anything else about that deal is read — its
 *  findings and its approved documents are the books of whoever keeps that agent's books (an office broker their offices, the
 *  tenant owner every office: lib/kernel/financial.ts resolveBooksListScope). It is required: a caller that has not resolved a
 *  reach has no queue to show (fail closed, CLAUDE.md §4). */
export async function listOpenCommissionExceptions(svc: Svc, brokerageId: string, admit: (deal: { agentId: string | null }) => boolean, now: Date = new Date()): Promise<{ ok: true; exceptions: OpenCommissionException[] } | { ok: false; error: string }> {
  const { data: taskRows, error: taskErr } = await svc.from("transaction_tasks").select("id, transaction_id, due_date, created_at")
    .eq("brokerage_id", brokerageId).eq("category", COMMISSION_EXCEPTION_TASK_CATEGORY).in("status", ["pending", "in_progress"])
    .order("created_at", { ascending: true }).limit(100)
  if (taskErr) return { ok: false, error: "The payout review queue could not be read." }
  const byDeal = new Map<string, { id: string | null; due_date: string | null }>()
  for (const t of (taskRows ?? []) as Array<{ id: string; transaction_id: string | null; due_date: string | null }>) {
    if (t.transaction_id && !byDeal.has(t.transaction_id)) byDeal.set(t.transaction_id, { id: t.id, due_date: t.due_date })
  }
  // The exception record (P6): newest first, the first raise / resolve row seen per deal decides — a raise is an open exception.
  const { data: recordRows, error: recordErr } = await svc.from("agent_action_ledger").select("subject_id, action, status, detail, created_at")
    .eq("brokerage_id", brokerageId).in("action", [COMMISSION_EXCEPTION_RAISE_ACTION, COMMISSION_EXCEPTION_RESOLVE_ACTION]).eq("status", "executed")
    .order("created_at", { ascending: false }).limit(500)
  if (recordErr) return { ok: false, error: "The payout review queue could not be read." }
  const decided = new Set<string>()
  for (const r of (recordRows ?? []) as Array<{ subject_id: string | null; action: string; detail: { deadline?: unknown } | null }>) {
    if (!r.subject_id || decided.has(r.subject_id)) continue
    decided.add(r.subject_id)
    if (r.action !== COMMISSION_EXCEPTION_RAISE_ACTION || byDeal.has(r.subject_id)) continue
    byDeal.set(r.subject_id, { id: null, due_date: typeof r.detail?.deadline === "string" ? r.detail.deadline : null })
  }
  const exceptions: OpenCommissionException[] = []
  for (const [transactionId, task] of byDeal.entries()) {
    if (exceptions.length >= 50) break
    const { deal, verdict } = await readDealCommission(svc, brokerageId, transactionId, now)
    // Outside the seat's reach: not listed, and its documents are never read. A deal that cannot be read (no row) names no agent,
    // so only a tenant-wide seat's reach admits it.
    if (!admit({ agentId: deal?.agent_id ?? null })) continue
    if (verdict.verdict !== "exception") continue
    const kinds = verdict.findings.map((x) => x.kind)
    const attestable = kinds.some((k) => k === "commission_missing" || k === "commission_zero_unexplained") && kinds.every((k) => ATTESTATION_OFFERED_FOR.has(k))
    let documents: Array<{ id: string; label: string }> = []
    if (attestable) {
      const { data: docs, error: docErr } = await svc.from("transaction_documents").select("id, doc_label, doc_type")
        .eq("brokerage_id", brokerageId).eq("transaction_id", transactionId).eq("status", "approved").limit(200)
      // A refused read offers NO evidence (the form then has nothing to submit) — never a guessed list.
      // Only documents that CAN explain a zero are offered (the same rule the attestation re-checks) — never every approved file.
      if (!docErr) documents = ((docs ?? []) as Array<{ id: string; doc_label: string | null; doc_type: string | null }>).filter((d) => explainsZeroFee(d.doc_type, d.doc_label))
        .map((d) => ({ id: d.id, label: d.doc_label || (d.doc_type ? d.doc_type.replace(/_/g, " ") : "Approved document") }))
    }
    exceptions.push({ transactionId, where: deal?.property_address || "A closed deal", label: verdict.label, findings: verdict.findings.map((x) => x.sentence),
      payoutsFrozen: verdict.freeze, deadline: task.due_date, taskId: task.id, attestable, documents })
  }
  return { ok: true, exceptions }
}

// ─── THE ZERO-COMMISSION ATTESTATION (N09) ─────────────────────────────────────────────────────────────────────────────────

interface AttestZeroFeeInput {
  /** The SESSION's actor — tenant from the session (CLAUDE.md §4), never a request value. */
  actor: { userId: string; agentId: string | null; brokerageId: string; userType: string; isTenantPrincipal?: boolean | null; platformRole?: string | null }
  transactionId: string
  evidence: ZeroFeeEvidence[]
  statement: string
  now?: Date
}

export async function attestZeroFeeClose(svc: Svc, input: AttestZeroFeeInput): Promise<{ ok: true; attestationId: string; verdict: ClosedDealCommissionVerdict } | { ok: false; error: string }> {
  const { actor } = input
  const statement = String(input.statement ?? "").trim()
  if (statement.length < ZERO_FEE_STATEMENT_MIN) return { ok: false, error: `Explain in your own words why this deal closed with no commission (at least ${ZERO_FEE_STATEMENT_MIN} characters).` }
  const evidence = (Array.isArray(input.evidence) ? input.evidence : []).slice(0, 10)
    .map((e) => ({ kind: String(e?.kind ?? "") as ZeroFeeEvidenceKind, id: String(e?.id ?? "") }))
  if (evidence.length === 0) return { ok: false, error: "Name the executed agreement, approved concession or signed waiver this zero commission rests on." }
  if (evidence.some((e) => !(ZERO_FEE_EVIDENCE_KINDS as readonly string[]).includes(e.kind) || !e.id)) return { ok: false, error: "Evidence must be an executed agreement, an approved concession or a reviewed document on this deal." }

  const seat = await attestorSeat(svc, actor.brokerageId, actor.userId, actor.isTenantPrincipal)
  if (!seat.ok) return { ok: false, error: seat.error }
  const { data: dealData, error: dealErr } = await svc.from("transactions").select(DEAL_COLUMNS).eq("id", input.transactionId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (dealErr) return { ok: false, error: "The deal could not be read — nothing was attested." }
  const deal = dealData as DealRow | null
  if (!deal) return { ok: false, error: "That deal is not in your brokerage." }

  // SELF-APPROVAL REFUSED: a seat that is an agent on this deal (any side, or the earnings record's agent) cannot attest its own zero.
  const mine = await agentIdsOfUser(svc, actor.brokerageId, actor.userId)
  if (!mine.ok) return { ok: false, error: "Your agent record could not be read — nothing was attested." }
  const { data: acRows, error: acErr } = await svc.from("agent_commissions").select("agent_id").eq("brokerage_id", actor.brokerageId).eq("transaction_id", deal.id)
  if (acErr) return { ok: false, error: "The deal's commission records could not be read — nothing was attested." }
  const onDeal = new Set([deal.agent_id, deal.buyer_agent_id, deal.seller_agent_id, ...((acRows ?? []) as Array<{ agent_id: string | null }>).map((r) => r.agent_id)].filter((x): x is string => !!x))
  if (mine.ids.some((a) => onDeal.has(a))) return { ok: false, error: "You are an agent on this deal, so you cannot approve its zero commission — another finance admin must attest it." }

  const { assertBooksReach } = await import("@/lib/kernel/financial")
  const reach = await assertBooksReach(svc as never, { userId: actor.userId, agentId: actor.agentId, brokerageId: actor.brokerageId, userType: seat.userType as never, isTenantPrincipal: actor.isTenantPrincipal ?? null, platformRole: actor.platformRole ?? null }, { pinned: true, agentId: deal.agent_id }, "deal", { act: "deal" })
  if (!reach.ok) return { ok: false, error: reach.error }

  const now = input.now ?? new Date()
  const before = await readClosedDealCommission(svc, actor.brokerageId, deal.id, now)
  if (before.verdict.verdict === "not_closed") return { ok: false, error: "This deal has not closed — a zero-commission attestation is for a closed deal." }
  if (!before.verdict.findings.some((x) => x.kind === "commission_missing" || x.kind === "commission_zero_unexplained")) {
    return { ok: false, error: "This deal's commission is not zero or missing — there is nothing to attest." }
  }
  const problems = await verifyZeroFeeEvidence(svc, actor.brokerageId, deal, evidence)
  if (problems.length > 0) return { ok: false, error: `The evidence does not support a zero commission: ${problems.join("; ")}.` }

  const statementSha = createHash("sha256").update(statement).digest("hex")
  const key = `commission_zero_fee:${deal.id}:${createHash("sha256").update(JSON.stringify([statementSha, evidence])).digest("hex").slice(0, 32)}`
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  let refusal: string | null = null
  const att = await withActionLedger<{ ok: boolean }>(
    { brokerageId: actor.brokerageId, action: COMMISSION_ZERO_FEE_ATTEST_ACTION, actor: { type: "user", userId: actor.userId, agentId: actor.agentId }, subject: { type: "transaction", id: deal.id },
      reasonCode: "HUMAN_REQUESTED", reasonDetail: "zero-commission close attested by the brokerage's finance admin", idempotencyKey: key, riskClass: "FINANCIAL", systemSource: "commission_reconciler",
      detail: { evidence, statement: statement.slice(0, 1000), statement_sha256: statementSha, attestor_user_type: seat.userType, attestor_is_tenant_principal: actor.isTenantPrincipal === true, findings_attested: before.verdict.findings.map((x) => x.kind) } },
    async () => {
      const recipients = await exceptionRecipients(svc, actor.brokerageId, deal)
      await alertOnce(svc, actor.brokerageId, recipients.compliance, { title: `Zero-commission close attested: ${deal.property_address ?? "a closed deal"}`, body: "The brokerage's finance admin attested that this deal closed with no commission, against the executed agreement, concession or waiver on file. The attestation is in the audit record for your review.", priority: "high", dedupe: false, transactionId: deal.id })
      return { ok: true }
    },
    { settle: () => ({ status: "executed", outcome: "zero_fee_attested" }), replay: (c) => { if (c.kind === "refused") refusal = c.error; return { ok: c.kind === "replay" } } },
    { client: svc as never },
  )
  if (!att.ok) return { ok: false, error: refusal ? `The attestation was not recorded: ${refusal}` : "The attestation was not recorded — reload and try again." }
  const { data: row, error: rowErr } = await svc.from("agent_action_ledger").select("id").eq("idempotency_key", key).maybeSingle()
  if (rowErr) return { ok: false, error: "The attestation could not be read back — reload before relying on it." }
  const attestationId = (row as { id?: string } | null)?.id
  if (!attestationId) return { ok: false, error: "The attestation was not recorded — nothing changed." }
  const after = await reconcileClosedDealCommission(svc, { brokerageId: actor.brokerageId, transactionId: deal.id, trigger: "attestation", now })
  return { ok: true, attestationId, verdict: after.verdict }
}

// ─── THE REAPER (the retry / safety net) ───────────────────────────────────────────────────────────────────────────────────

export async function reapCommissionLeaks(
  brokerageId: string,
  client?: Svc,
  opts?: { now?: Date; limit?: number; maxPages?: number },
): Promise<CommissionLeakReapResult> {
  const svc = client ?? createServiceClient()
  const now = opts?.now ?? new Date()
  const result: CommissionLeakReapResult = { scanned: 0, escalated: 0, reconciled: 0, resolved: 0 }

  // Recently-closed deals (within a reasonable lookback so we don't rescan ancient history every run).
  const lookbackIso = new Date(now.getTime() - 120 * DAY_MS).toISOString()
  // Wave 159 round Y review (C10): the read used to be status='closed' only (a funded or stage-CLOSED deal was never re-evaluated),
  // unordered, with one page of 200 (every deal past the first 200 was never reached). Now: the closed-equivalent vocabulary the
  // judge itself uses (CLOSED_STATUSES — closed / funded — plus stage CLOSED), a deterministic order (newest close first, id as
  // the tie-break) and PAGES of `limit` up to `maxPages` (default 10); a run that hits the cap says `truncated`.
  const pageSize = Math.max(1, opts?.limit ?? 200)
  const maxPages = Math.max(1, opts?.maxPages ?? 10)
  const found = new Map<string, { id: string; status: string | null; close_date: string | null }>()
  for (const leg of ["status", "stage"] as const) {
    for (let page = 0; ; page++) {
      if (page >= maxPages) { result.truncated = true; break }
      const base = svc.from("transactions").select("id, status, stage, close_date").eq("brokerage_id", brokerageId).not("close_date", "is", null).gte("close_date", lookbackIso)
      const { data: rows, error } = await (leg === "status" ? base.in("status", [...CLOSED_STATUSES]) : base.eq("stage", "CLOSED"))
        .order("close_date", { ascending: false }).order("id", { ascending: true }).range(page * pageSize, page * pageSize + pageSize - 1)
      if (error) { console.error(`[commission-leak-reaper] closed deals unreadable for ${brokerageId}: ${error.message}`); return result }
      const got = (rows ?? []) as Array<{ id: string; status: string | null; close_date: string | null }>
      for (const r of got) if (!found.has(r.id)) found.set(r.id, r)
      if (got.length < pageSize) break
    }
  }
  const rows = [...found.values()].sort((a, b) => String(b.close_date ?? "").localeCompare(String(a.close_date ?? "")) || a.id.localeCompare(b.id))

  // WAVE 159 Dec 23 (lane MN — Z20 / RA12): a SETTLEMENT PAYMENT names its deal, and the closed-deal scan above does not reach a
  // deal that has not closed (or closed before the lookback). Every deal the tenant's recent settlement payments name is
  // reconciled too, so a payment that matches no closed deal is raised, never invisible. Tenant-pinned, error READ: a refused
  // read is said (the closed deals above still reconcile — each reads its own payments); an absent ledger (m1120) has no payments.
  const settledDeals: string[] = []
  {
    const { data: payDeals, error: payErr } = await svc.from(SETTLEMENT_PAYMENTS_TABLE).select("transaction_id")
      .eq("brokerage_id", brokerageId).gte("recorded_at", lookbackIso).order("recorded_at", { ascending: false }).limit(pageSize * maxPages)
    if (payErr && !settlementTableAbsent(payErr)) console.error(`[commission-leak-reaper] settlement payments unreadable for ${brokerageId}: ${payErr.message} — deals named only by a payment were not reconciled this run`)
    for (const p of (payErr ? [] : (payDeals ?? [])) as Array<{ transaction_id: string | null }>) {
      if (p.transaction_id && !found.has(p.transaction_id) && !settledDeals.includes(p.transaction_id)) settledDeals.push(p.transaction_id)
    }
  }
  for (const transactionId of settledDeals) {
    result.scanned++
    const r = await reconcileClosedDealCommission(svc, { brokerageId, transactionId, trigger: "reaper", now })
    if (r.verdict.verdict === "exception" && (r.notified > 0 || r.escalated)) result.escalated++
    if (r.verdict.verdict === "reconciled" || r.verdict.verdict === "zero_fee_attested") result.reconciled = (result.reconciled ?? 0) + 1
    if (r.resolvedId) result.resolved = (result.resolved ?? 0) + 1
    for (const p of r.problems) console.error(`[commission-leak-reaper] ${transactionId}: ${p}`)
  }

  for (const row of rows) {
    result.scanned++
    // A deal closed by a path that bypasses the close hook (a provider sync) may still be mid-calculation: a commission-LESS deal
    // inside the grace window waits for the next run (classifyCommissionLeak — the reaper's original rule, unchanged).
    const { data: comm, error: commErr } = await svc.from("agent_commissions").select("id").eq("brokerage_id", brokerageId).eq("transaction_id", row.id).limit(1)
    const hasCommissionRow = !commErr && !!comm && comm.length > 0
    if (!commErr && !hasCommissionRow && classifyCommissionLeak({ status: "closed", closeDate: row.close_date, hasCommissionRow, now }) !== "escalate") continue

    const r = await reconcileClosedDealCommission(svc, { brokerageId, transactionId: row.id, trigger: "reaper", now })
    if (r.verdict.verdict === "exception" && (r.notified > 0 || r.escalated)) result.escalated++
    if (r.verdict.verdict === "reconciled" || r.verdict.verdict === "zero_fee_attested") result.reconciled = (result.reconciled ?? 0) + 1
    if (r.resolvedId) result.resolved = (result.resolved ?? 0) + 1
    for (const p of r.problems) console.error(`[commission-leak-reaper] ${row.id}: ${p}`)
  }

  return result
}
