// lib/commission/settlement-ledger.ts — THE SETTLEMENT-RESPONSIBILITY GRAPH'S READS AND ITS ONE WRITER (wave 157, lane 157F; D15).
//
// The rules are PURE in lib/commission/payout-topology.ts; this module does the I/O around them:
//   loadPaymentTopologySetting   brokerage_settings.settings.commission_payment_topology (written only by setPaymentTopology,
//                                through the ONE settings writer mergeBrokerageSettings, versioned as a tenant policy)
//   loadSettlementGraph          the transaction's PERSISTED waterfall lines (commission_distributions — the calculator's output,
//                                lib/commission/waterfall/11-validate-persist.ts) + who is on which team + the executed team
//                                agreements in force on the deal's date + the attested payments already recorded
//   recordSettlementPayment      an ATTESTED EXTERNAL payment (ACH / check / payroll / wire): payer, payee, method, amount, date,
//                                reference, proof, verification status. The platform made no transfer and never says it did.
//   reverseSettlementPayment     a NEW reversal row (append-only, once per payment) that restores exactly what it reverses
//   teamRoutedEntryIds           the waterfall rows the EXISTING payout sweep must not post (payment-tracker.markCommissionPaid):
//                                a team-paid member's line is paid by the team, never by the brokerage's disbursement
//   brokeragePayoutRoute         the gate kernel markCommissionPaid / initiateCommissionPayout ask before the brokerage pays an
//                                agent itself — a team-paid agent is refused by name
//   settlementViewFor            the finance screens' read, scoped by the session's role (finance admin / team lead / agent)
//
// Tenant: every function takes the brokerageId its CALLER resolved from the session (CLAUDE.md §4) and pins every read and
// write to it. Every read destructures and READS its error (§3); a refused read fails CLOSED (a route that cannot be read is
// never "direct by default" for a payout — it is a refusal).

import type { SupabaseClient } from "@supabase/supabase-js"
import { createHash } from "node:crypto"
import {
  COMMISSION_PAYMENT_TOPOLOGY_SETTINGS_KEY,
  parseTopologySetting,
  resolvePayeeRoute,
  commissionPaidByFromFieldValues,
  buildSettlementGraph,
  graphConservationViolations,
  foldSettlementState,
  admitSettlementPayment,
  planSettlementReversal,
  isCommissionPaymentTopology,
  type CommissionPaymentTopologySetting,
  type CommissionPaymentTopology,
  type ExecutedTeamAgreement,
  type SettlementGraph,
  type SettlementPaymentRow,
  type SettlementActor,
  type WaterfallLine,
  type EdgeState,
  type ObligationState,
  type TeamTopologyOverride,
  type Ymd,
} from "./payout-topology"
import { agreementAsOf } from "./agreement-terms"
import { agreementInForce, type AgentAgreementRow } from "@/lib/agreements/agent-agreements"

type Svc = SupabaseClient<any, any, any>
type Fail = { ok: false; error: string }

const SETTLEMENT_PAYMENTS_TABLE = "commission_settlement_payments"

const toCents = (v: unknown) => Math.round(Number(v ?? 0) * 100)
const tableAbsent = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(e.message ?? ""))

// ── The setting ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export async function loadPaymentTopologySetting(svc: Svc, brokerageId: string): Promise<{ ok: true; setting: CommissionPaymentTopologySetting; findings: string[] } | Fail> {
  const { data, error } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, error: `payment_topology_read_refused: ${error.message}` }
  const raw = ((data as { settings?: Record<string, unknown> } | null)?.settings ?? {})[COMMISSION_PAYMENT_TOPOLOGY_SETTINGS_KEY]
  return { ok: true, ...parseTopologySetting(raw) }
}

/**
 * The ONE writer of the setting. The caller has ALREADY gated the session as a brokerage finance admin and passes the session's
 * tenant. Appends to the dated schedule / override list (history is kept, never rewritten) through mergeBrokerageSettings, which
 * versions the key as a tenant policy (`policy:` named). An effective date before `today` is refused: a setting may shape deals
 * dated from now on, never re-route a deal already judged on an earlier date.
 */
export async function setPaymentTopology(
  svc: Svc,
  actor: { userId: string; brokerageId: string },
  input: {
    topology: CommissionPaymentTopology
    effectiveFrom: Ymd
    today: Ymd
    team?: { teamId: string; teamPaidAgentIds: string[] | null; agreementSignatureId: string | null } | null
    reason?: string | null
  },
): Promise<{ ok: true; setting: CommissionPaymentTopologySetting; policyVersionRecorded: boolean } | Fail> {
  if (!isCommissionPaymentTopology(input.topology)) return { ok: false, error: "topology_invalid" }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.effectiveFrom)) return { ok: false, error: "effective_date_invalid: YYYY-MM-DD" }
  // A tenant-wide change starts today or later. A TEAM arrangement may start on the date of the executed team agreement it cites —
  // "effective for transactions as of the agreement date" — never earlier. Money already recorded is frozen either way.
  const backdated = input.effectiveFrom < input.today
  if (backdated && !input.team?.agreementSignatureId) return { ok: false, error: "effective_date_in_past: an arrangement starts today or later, or on the date of the executed team agreement it cites — deals already dated keep the arrangement they were judged under" }
  const reason = String(input.reason ?? "").trim().slice(0, 500) || "finance admin set who pays commissions"
  if (input.team) {
    const { data: team, error } = await svc.from("teams").select("id").eq("id", input.team.teamId).eq("brokerage_id", actor.brokerageId).maybeSingle()
    if (error) return { ok: false, error: `team_read_refused: ${error.message}` }
    if (!team) return { ok: false, error: "team_not_found: no such team in this brokerage" }
    const ids = input.team.teamPaidAgentIds
    if (ids && ids.length > 0) {
      const { data: members, error: mErr } = await svc.from("agents").select("id").eq("brokerage_id", actor.brokerageId).eq("team_id", input.team.teamId).in("id", ids)
      if (mErr) return { ok: false, error: `team_members_read_refused: ${mErr.message}` }
      if ((members ?? []).length !== new Set(ids).size) return { ok: false, error: "agent_not_on_team: every team-paid agent must be a member of that team" }
    }
    if (input.team.agreementSignatureId) {
      const { data: sig, error: sErr } = await svc.from("contract_signatures").select("id, esign_status, contract_type, effective_date, fully_signed_at")
        .eq("id", input.team.agreementSignatureId).eq("brokerage_id", actor.brokerageId).eq("team_id", input.team.teamId).maybeSingle()
      if (sErr) return { ok: false, error: `agreement_read_refused: ${sErr.message}` }
      if (!sig || (sig as { esign_status?: string }).esign_status !== "fully_signed" || (sig as { contract_type?: string }).contract_type !== "team_agreement") {
        return { ok: false, error: "agreement_not_executed: the cited team agreement is not a fully signed team agreement of this team" }
      }
      const sg = sig as { effective_date?: string | null; fully_signed_at?: string | null }
      const agreementDate = String(sg.effective_date ?? sg.fully_signed_at ?? "").slice(0, 10)
      if (backdated && (!agreementDate || input.effectiveFrom < agreementDate)) {
        return { ok: false, error: `effective_date_before_agreement: the arrangement cannot start before the executed agreement it rests on (${agreementDate || "undated"})` }
      }
    }
  }
  const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
  let next: CommissionPaymentTopologySetting | null = null
  const merged = await mergeBrokerageSettings(svc, actor.brokerageId, (current) => {
    const { setting } = parseTopologySetting(current[COMMISSION_PAYMENT_TOPOLOGY_SETTINGS_KEY])
    if (input.team) {
      const o: TeamTopologyOverride = {
        team_id: input.team.teamId, topology: input.topology, team_paid_agent_ids: input.team.teamPaidAgentIds && input.team.teamPaidAgentIds.length ? input.team.teamPaidAgentIds : null,
        effective_from: input.effectiveFrom, agreement_signature_id: input.team.agreementSignatureId, set_by: actor.userId,
      }
      setting.team_overrides.push(o)
    } else {
      setting.schedule.push({ topology: input.topology, effective_from: input.effectiveFrom, set_by: actor.userId, reason })
    }
    next = setting
    return { [COMMISSION_PAYMENT_TOPOLOGY_SETTINGS_KEY]: setting }
  }, { policy: { type: "user", userId: actor.userId, reason } })
  if (!merged.ok) return { ok: false, error: merged.error }
  const version = merged.policyVersions.find((v) => v.key === COMMISSION_PAYMENT_TOPOLOGY_SETTINGS_KEY)
  return { ok: true, setting: next!, policyVersionRecorded: !!version && version.version !== null }
}

// ── The graph of one closing ───────────────────────────────────────────────────────────────────────────────────────────

export interface LoadedSettlement {
  ok: true
  transactionId: string
  closingAgentId: string | null
  propertyAddress: string | null
  transactionFound: boolean
  asOf: Ymd
  graph: SettlementGraph
  payments: SettlementPaymentRow[]
  edges: EdgeState[]
  obligations: ObligationState[]
  /** false until m1120 is applied — the graph still reads, nothing can be recorded. */
  paymentsLedgerAvailable: boolean
  findings: string[]
}

/** @proofSeam called by every door in this file (record / reverse / route / sweep exclusion / view); exported for scripts/wave157-f-guard.ts to read the whole graph. */
export async function loadSettlementGraph(
  svc: Svc,
  args: { brokerageId: string; transactionId: string; today: Ymd },
): Promise<LoadedSettlement | Fail> {
  const { brokerageId, transactionId } = args
  const { data: txn, error: txErr } = await svc.from("transactions")
    .select("id, agent_id, close_date, estimated_close_date, contract_date, property_address")
    .eq("id", transactionId).eq("brokerage_id", brokerageId).maybeSingle()
  if (txErr) return { ok: false, error: `transaction_read_refused: ${txErr.message}` }
  // A commission whose deal row is not in this brokerage has no team route to honour; it still reads (and records nothing).
  const transactionFound = !!txn
  const t = (txn ?? {}) as { agent_id?: string | null; close_date?: string | null; estimated_close_date?: string | null; contract_date?: string | null; property_address?: string | null }
  const asOf = agreementAsOf(t, args.today).date

  const { data: distRows, error: dErr } = await svc.from("commission_distributions")
    .select("id, distribution_type, agent_id, team_id, referral_partner_id, calculated_amount, status, entry_type, adjusts_distribution_id, paid_at")
    .eq("transaction_id", transactionId).eq("brokerage_id", brokerageId)
  if (dErr) return { ok: false, error: `waterfall_read_refused: ${dErr.message}` }
  const lines: WaterfallLine[] = ((distRows ?? []) as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id), distribution_type: String(r.distribution_type ?? ""), agent_id: (r.agent_id as string | null) ?? null, team_id: (r.team_id as string | null) ?? null,
    referral_partner_id: (r.referral_partner_id as string | null) ?? null, amountCents: toCents(r.calculated_amount), status: (r.status as string | null) ?? null,
    entry_type: (r.entry_type as string | null) ?? null, adjusts_distribution_id: (r.adjusts_distribution_id as string | null) ?? null, paid_at: (r.paid_at as string | null) ?? null,
  }))

  const agentIds = [...new Set(lines.map((l) => l.agent_id).filter((x): x is string => !!x))]
  const agentTeam: Record<string, string | null> = {}
  if (agentIds.length) {
    const { data: ags, error } = await svc.from("agents").select("id, team_id").eq("brokerage_id", brokerageId).in("id", agentIds)
    if (error) return { ok: false, error: `agents_read_refused: ${error.message}` }
    for (const a of (ags ?? []) as Array<{ id: string; team_id: string | null }>) agentTeam[a.id] = a.team_id ?? null
  }
  const teamIds = [...new Set([...Object.values(agentTeam), ...lines.map((l) => l.team_id)].filter((x): x is string => !!x))]
  const teamLeadAgent: Record<string, string | null> = {}
  const signedByTeam = new Map<string, AgentAgreementRow[]>()
  if (teamIds.length) {
    const { data: teams, error } = await svc.from("teams").select("id, team_lead_id").eq("brokerage_id", brokerageId).in("id", teamIds)
    if (error) return { ok: false, error: `teams_read_refused: ${error.message}` }
    const leadUsers = (teams ?? []) as Array<{ id: string; team_lead_id: string | null }>
    const userIds = leadUsers.map((x) => x.team_lead_id).filter((x): x is string => !!x)
    if (userIds.length) {
      const { data: leads, error: lErr } = await svc.from("agents").select("id, user_id").eq("brokerage_id", brokerageId).in("user_id", userIds)
      if (lErr) return { ok: false, error: `team_leads_read_refused: ${lErr.message}` }
      for (const tm of leadUsers) teamLeadAgent[tm.id] = ((leads ?? []) as Array<{ id: string; user_id: string }>).find((l) => l.user_id === tm.team_lead_id)?.id ?? null
    }
    const { data: sigs, error: sErr } = await svc.from("contract_signatures")
      .select("id, agent_id, team_id, brokerage_id, contract_type, esign_status, fully_signed_at, effective_date, amends_contract_signature_id, field_values")
      .eq("brokerage_id", brokerageId).eq("contract_type", "team_agreement").eq("esign_status", "fully_signed").in("team_id", teamIds)
    // Executed agreements are AUTHORITY: an unreadable record is not "no agreement" — fail closed.
    if (sErr) return { ok: false, error: `team_agreements_read_refused: ${sErr.message}` }
    for (const s of (sigs ?? []) as AgentAgreementRow[]) signedByTeam.set(String(s.team_id), [...(signedByTeam.get(String(s.team_id)) ?? []), s])
  }

  const settingRes = await loadPaymentTopologySetting(svc, brokerageId)
  if (!settingRes.ok) return settingRes

  const { data: payRows, error: pErr } = await svc.from(SETTLEMENT_PAYMENTS_TABLE).select("*").eq("brokerage_id", brokerageId).eq("transaction_id", transactionId)
  const paymentsLedgerAvailable = !pErr
  if (pErr && !tableAbsent(pErr)) return { ok: false, error: `settlement_payments_read_refused: ${pErr.message}` }
  const payments = ((payRows ?? []) as SettlementPaymentRow[]).slice().sort((a, b) => String(a.recorded_at ?? "").localeCompare(String(b.recorded_at ?? "")))
  const frozen = payments.find((p) => p.entry_type === "payment" && p.routing && Object.keys(p.routing).length > 0)?.routing ?? null

  const { data: escrow } = await svc.from("transaction_title_escrow").select("settlement_agent_kind").eq("transaction_id", transactionId).eq("brokerage_id", brokerageId).maybeSingle()

  const routeFor = (agentId: string, teamId: string | null) => {
    let executed: ExecutedTeamAgreement | null = null
    if (teamId) {
      const rows = (signedByTeam.get(teamId) ?? []).filter((r) => r.agent_id === agentId)
      const pick = agreementInForce(rows, ["team_agreement"], asOf)
      if (pick) executed = { id: (pick.row as AgentAgreementRow).id, commissionPaidBy: commissionPaidByFromFieldValues((pick.row as { field_values?: unknown }).field_values) }
    }
    return resolvePayeeRoute({ setting: settingRes.setting, asOf, teamId, agentId, executedTeamAgreement: executed })
  }
  const graph = buildSettlementGraph({
    transactionId, lines, agentTeam, teamLeadAgent, routeFor, frozenRouting: frozen,
    settlementAgent: { kind: (escrow as { settlement_agent_kind?: string | null } | null)?.settlement_agent_kind ?? null },
  })
  for (const v of graphConservationViolations(graph)) graph.findings.push(`the settlement graph does not conserve: ${v}`)
  const folded = foldSettlementState(graph, payments)
  return {
    ok: true, transactionId, closingAgentId: t.agent_id ?? null, propertyAddress: t.property_address ?? null, transactionFound, asOf, graph, payments,
    edges: folded.edges, obligations: folded.obligations, paymentsLedgerAvailable,
    findings: [...settingRes.findings, ...graph.findings, ...(paymentsLedgerAvailable ? [] : ["the settlement payments ledger (m1120) is not applied — payments cannot be recorded yet"])],
  }
}

// ── What the EXISTING payout paths must respect ─────────────────────────────────────────────────────────────────────────

/**
 * The gate kernel markCommissionPaid / initiateCommissionPayout ask before the BROKERAGE pays an agent's commission itself.
 * team_paid → refused by the caller, by name. A route that cannot be read is a refusal (fail closed), never "direct".
 */
export async function brokeragePayoutRoute(
  svc: Svc,
  args: { brokerageId: string; transactionId: string | null; agentId: string; today: Ymd },
): Promise<{ ok: true; teamPaid: boolean; teamId: string | null } | Fail> {
  if (!args.transactionId) return { ok: true, teamPaid: false, teamId: null }
  const s = await loadSettlementGraph(svc, { brokerageId: args.brokerageId, transactionId: args.transactionId, today: args.today })
  if (!s.ok) return { ok: false, error: `payee_route_unreadable: ${s.error}` }
  const o = s.graph.obligations.find((x) => x.distributionType === "agent" && x.payee.type === "agent" && x.payee.id === args.agentId)
  return { ok: true, teamPaid: o?.route === "via_team", teamId: o?.routeTeamId ?? null }
}

/** The waterfall rows the brokerage's payout sweep must NOT post: team-paid members' lines, and any line the settlement ledger
 *  is already tracking (its payments are the truth for that line). */
export async function teamRoutedEntryIds(
  svc: Svc,
  args: { brokerageId: string; transactionId: string; today: Ymd },
): Promise<{ ok: true; ids: string[]; teamPaidUnsettledAgentIds: string[] } | Fail> {
  const s = await loadSettlementGraph(svc, { brokerageId: args.brokerageId, transactionId: args.transactionId, today: args.today })
  if (!s.ok) return s
  // The producing agents whose OWN line the team pays and that the team has not paid yet: their earnings record is not the
  // brokerage's to mark paid.
  const teamPaidUnsettledAgentIds = s.obligations
    .filter((o) => o.distributionType === "agent" && o.route === "via_team" && o.status !== "paid" && o.payee.id)
    .map((o) => String(o.payee.id))
  const tracked = new Set(s.payments.map((p) => p.edge_key))
  const ids: string[] = []
  for (const o of s.graph.obligations) {
    const onLedger = s.graph.edges.some((e) => e.obligationKeys.includes(o.key) && tracked.has(e.key))
    if (o.route === "via_team" || onLedger) ids.push(...o.entryIds)
  }
  return { ok: true, ids, teamPaidUnsettledAgentIds }
}

// ── Recording what was paid ─────────────────────────────────────────────────────────────────────────────────────────────

export interface SettlementWriteActor extends SettlementActor { userId: string; brokerageId: string; agentId: string | null }

export interface RecordSettlementPaymentInput {
  transactionId: string
  edgeKey: string
  amountCents: number
  method: string
  paidOn: Ymd
  reference?: string | null
  proofUrl?: string | null
  note?: string | null
  today: Ymd
}

function settlementIdempotencyKey(i: { transactionId: string; edgeKey: string; amountCents: number; paidOn: string; method: string; reference?: string | null }): string {
  return "settle:" + createHash("sha256").update([i.transactionId, i.edgeKey, i.amountCents, i.paidOn, i.method, (i.reference ?? "").trim()].join("|")).digest("hex").slice(0, 40)
}

/**
 * Record an ATTESTED external payment on one edge of the graph. Brokerage legs pass the brokerage's existing payout release gate
 * (lib/kernel/financial.ts commissionPayoutStanding: approved + funds received, or the broker-signed delivered CDA at a verified
 * closing — the CDA / no-CDA setting is respected, not re-decided). Idempotent: the same payment (deal, line, amount, date, method,
 * reference) recorded twice is ONE row — the replay returns the original. When a payee's FINAL leg is paid in full the waterfall
 * line is posted through the existing writer (payment-tracker.markDistributionPaid); the producing agent's earnings record
 * (agent_commissions) reads paid only then.
 */
export async function recordSettlementPayment(
  svc: Svc,
  actor: SettlementWriteActor,
  input: RecordSettlementPaymentInput,
): Promise<{ ok: true; paymentId: string; replayed: boolean; posted: string[]; edge: EdgeState } | Fail> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.paidOn ?? ""))) return { ok: false, error: "paid_on_invalid: the date the money was sent, YYYY-MM-DD" }
  if (input.paidOn > input.today) return { ok: false, error: "paid_on_in_future: record a payment once it has been sent" }
  const s = await loadSettlementGraph(svc, { brokerageId: actor.brokerageId, transactionId: input.transactionId, today: input.today })
  if (!s.ok) return s
  if (!s.transactionFound) return { ok: false, error: "transaction_not_found: no such transaction in this brokerage" }
  if (!s.paymentsLedgerAvailable) return { ok: false, error: "settlement_ledger_unavailable: m1120 is not applied — nothing was recorded" }
  const reference = (input.reference ?? "").trim() || null
  const idem = settlementIdempotencyKey({ ...input, reference })
  const prior = s.payments.find((p) => (p as { idempotency_key?: string }).idempotency_key === idem)
  if (prior) return { ok: true, paymentId: prior.id, replayed: true, posted: [], edge: s.edges.find((e) => e.key === prior.edge_key)! }

  const admit = admitSettlementPayment({ graph: s.graph, payments: s.payments, edgeKey: input.edgeKey, amountCents: input.amountCents, method: input.method, reference, actor })
  if (!admit.ok) return admit
  const edge = admit.edge

  if (edge.payer.type === "brokerage") {
    // The brokerage pays out of funds the CDA / payout setting has released — the SAME gate the agent payout writers ask.
    const { data: acRows, error: acErr } = await svc.from("agent_commissions").select("id, status, agent_id")
      .eq("transaction_id", input.transactionId).eq("brokerage_id", actor.brokerageId)
    if (acErr) return { ok: false, error: `commission_read_refused: ${acErr.message}` }
    const ac = ((acRows ?? []) as Array<{ id: string; status: string | null; agent_id: string | null }>).find((r) => r.agent_id === s.closingAgentId) ?? (acRows ?? [])[0]
    if (!ac) return { ok: false, error: "commission_not_recorded: the deal's commission is not recorded yet — nothing is releasable" }
    if (ac.status !== "paid") {
      const { commissionPayoutStanding } = await import("@/lib/kernel/financial")
      const standing = await commissionPayoutStanding(svc as never, actor.brokerageId, ac.id)
      if (!standing.ok) return { ok: false, error: standing.error }
      if (!standing.releasable) return { ok: false, error: `payout_not_released: ${standing.hold ?? "the commission is not released for payout"}` }
    }
  }

  const row = {
    brokerage_id: actor.brokerageId, transaction_id: input.transactionId, edge_key: edge.key, leg: edge.leg,
    payer_type: edge.payer.type, payer_id: edge.payer.id, payee_type: edge.payee.type, payee_id: edge.payee.id, team_id: edge.teamId,
    method: input.method, amount_cents: input.amountCents, paid_on: input.paidOn, reference, proof_url: (input.proofUrl ?? "").trim() || null,
    verification_status: "attested", entry_type: "payment", reverses_payment_id: null, origin: "external_attested",
    idempotency_key: idem, routing: s.graph.routing, obligation_keys: edge.obligationKeys, recorded_by: actor.userId,
    note: (input.note ?? "").trim().slice(0, 500) || null,
  }
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  let failure: string | null = null
  const inserted = await withActionLedger<{ id: string | null; replayed: boolean }>(
    {
      brokerageId: actor.brokerageId, action: "finance.settlement_payment.record",
      actor: { type: "user", userId: actor.userId, agentId: actor.agentId }, subject: { type: "transaction", id: input.transactionId },
      reasonCode: "HUMAN_REQUESTED", reasonDetail: `attested ${input.method} payment ${edge.payer.type} → ${edge.payee.type}`.slice(0, 500),
      riskClass: "FINANCIAL", systemSource: "commission_settlement", idempotencyKey: idem, policyKey: COMMISSION_PAYMENT_TOPOLOGY_SETTINGS_KEY,
      detail: { edge_key: edge.key, leg: edge.leg, payer: edge.payer, payee: edge.payee, amount_cents: input.amountCents, method: input.method, reference, proof: !!row.proof_url, origin: "external_attested", provider_call: false },
    },
    async () => {
      const { data, error } = await svc.from(SETTLEMENT_PAYMENTS_TABLE).insert(row).select("id")
      if (error) {
        if ((error as { code?: string }).code === "23505") {
          const { data: again } = await svc.from(SETTLEMENT_PAYMENTS_TABLE).select("id").eq("brokerage_id", actor.brokerageId).eq("idempotency_key", idem).maybeSingle()
          return { id: (again as { id?: string } | null)?.id ?? null, replayed: true }
        }
        failure = `settlement_payment_not_saved: ${error.message}`
        return { id: null, replayed: false }
      }
      const id = Array.isArray(data) ? (data[0] as { id?: string } | undefined)?.id ?? null : null
      if (!id) failure = "settlement_payment_not_saved: the insert returned no row"
      return { id, replayed: false }
    },
    {
      settle: (x) => (x.id ? { status: "executed", outcome: x.replayed ? "replayed" : "attested_payment_recorded" } : { status: "failed", outcome: "refused", error: failure }),
      replay: () => ({ id: null, replayed: true }),
    },
    { client: svc as never },
  )
  if (!inserted.id) {
    if (inserted.replayed) {
      const { data: again } = await svc.from(SETTLEMENT_PAYMENTS_TABLE).select("id").eq("brokerage_id", actor.brokerageId).eq("idempotency_key", idem).maybeSingle()
      const id = (again as { id?: string } | null)?.id
      if (id) return { ok: true, paymentId: id, replayed: true, posted: [], edge }
    }
    return { ok: false, error: failure ?? "settlement_payment_not_saved" }
  }
  const posted = inserted.replayed ? [] : await postCompletedLines(svc, actor, input, s)
  return { ok: true, paymentId: inserted.id, replayed: inserted.replayed, posted, edge }
}

/** After a payment: every obligation whose FINAL leg is now paid in full is posted on the waterfall through the existing writer. */
async function postCompletedLines(svc: Svc, actor: SettlementWriteActor, input: RecordSettlementPaymentInput, before: LoadedSettlement): Promise<string[]> {
  const after = await loadSettlementGraph(svc, { brokerageId: actor.brokerageId, transactionId: input.transactionId, today: input.today })
  if (!after.ok) return []
  const wasPaid = new Set(before.obligations.filter((o) => o.status === "paid").map((o) => o.key))
  const posted: string[] = []
  const { markDistributionPaid, syncAgentYtdStats } = await import("./payment-tracker")
  for (const o of after.obligations) {
    if (o.status !== "paid" || wasPaid.has(o.key) || o.postedPaid) continue
    for (const id of o.entryIds) {
      const r = await markDistributionPaid({ distributionId: id, brokerageId: actor.brokerageId, paidBy: actor.userId, paymentMethod: input.method, paymentReference: input.reference ?? undefined, notes: `settled ${o.payer.type} → ${o.payee.type} (attested external payment)` })
      if (r.success) posted.push(id)
    }
    if (o.distributionType === "agent" && o.payee.id && o.payee.id === after.closingAgentId) {
      // The producing agent's earnings record reads paid only when THEIR final leg is paid — never because a team received.
      const { data: upd, error } = await svc.from("agent_commissions")
        .update({ status: "paid", paid_at: new Date(`${input.paidOn}T12:00:00Z`).toISOString(), payment_method: input.method })
        .eq("transaction_id", input.transactionId).eq("brokerage_id", actor.brokerageId).eq("agent_id", o.payee.id).eq("status", "approved")
        .select("id")
      if (error) console.error("[settlement-ledger] earnings record not marked paid:", error.message)
      if (!error && (upd ?? []).length > 0) await syncAgentYtdStats(svc as never, o.payee.id)
    }
  }
  return posted
}

/** Reverse one recorded payment: a NEW row (entry_type 'reversal', negative amount, reverses_payment_id), once. */
export async function reverseSettlementPayment(
  svc: Svc,
  actor: SettlementWriteActor,
  input: { transactionId: string; paymentId: string; reason: string; today: Ymd },
): Promise<{ ok: true; reversalId: string; findings: string[] } | Fail> {
  const reason = String(input.reason ?? "").trim()
  if (reason.length < 5) return { ok: false, error: "reason_required: say why the payment is reversed (returned ACH, voided check…)" }
  const s = await loadSettlementGraph(svc, { brokerageId: actor.brokerageId, transactionId: input.transactionId, today: input.today })
  if (!s.ok) return s
  if (!s.paymentsLedgerAvailable) return { ok: false, error: "settlement_ledger_unavailable: m1120 is not applied — nothing was recorded" }
  const plan = planSettlementReversal({ payments: s.payments, paymentId: input.paymentId, graph: s.graph, actor })
  if (!plan.ok) return plan
  const original = s.payments.find((p) => p.id === input.paymentId) as SettlementPaymentRow & Record<string, unknown>
  // WAVE 157 (157J — LAW 5): a reversal moves money STATE (the obligation is owed again), so it leaves the same evidence the record
  // door leaves (who, why, which policy, what happened) through the ONE ledger door, keyed once per reversed payment.
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  let failure: string | null = null
  const made = await withActionLedger<{ id: string | null }>(
    {
      brokerageId: actor.brokerageId, action: "finance.settlement_payment.reverse",
      actor: { type: "user", userId: actor.userId, agentId: actor.agentId }, subject: { type: "transaction", id: input.transactionId },
      reasonCode: "HUMAN_REQUESTED", reasonDetail: `reversal of payment ${original.id}: ${reason}`.slice(0, 500),
      riskClass: "FINANCIAL", systemSource: "commission_settlement", idempotencyKey: `settle.reverse:${original.id}`, policyKey: COMMISSION_PAYMENT_TOPOLOGY_SETTINGS_KEY,
      detail: { reverses_payment_id: original.id, edge_key: plan.reversal.edge_key, amount_cents: plan.reversal.amount_cents, origin: "external_attested", provider_call: false },
    },
    async () => {
      const { data, error } = await svc.from(SETTLEMENT_PAYMENTS_TABLE).insert({
        brokerage_id: actor.brokerageId, transaction_id: input.transactionId, edge_key: plan.reversal.edge_key, leg: original.leg,
        payer_type: original.payer_type, payer_id: original.payer_id ?? null, payee_type: original.payee_type, payee_id: original.payee_id, team_id: original.team_id ?? null,
        method: original.method, amount_cents: plan.reversal.amount_cents, paid_on: input.today, reference: original.reference ?? null, proof_url: null,
        verification_status: "attested", entry_type: "reversal", reverses_payment_id: original.id, origin: "external_attested",
        idempotency_key: `reverse:${original.id}`, routing: {}, obligation_keys: (original.obligation_keys as string[] | null) ?? [], recorded_by: actor.userId, note: reason.slice(0, 500),
      }).select("id")
      if (error) {
        failure = (error as { code?: string }).code === "23505" ? "already_reversed: this payment was already reversed" : `reversal_not_saved: ${error.message}`
        return { id: null }
      }
      const got = Array.isArray(data) ? (data[0] as { id?: string } | undefined)?.id ?? null : null
      if (!got) failure = "reversal_not_saved: the insert returned no row"
      return { id: got }
    },
    {
      settle: (x) => (x.id ? { status: "executed", outcome: "reversal_recorded" } : { status: "failed", outcome: "refused", error: failure }),
      replay: (c) => { if (c.kind === "refused") failure = `reversal_not_recorded: the action ledger refused it (${c.error}) — nothing was changed`; else if (c.kind !== "replay") failure = `reversal_${c.kind}: an earlier reversal of this payment has not settled — reload before trying again`; return { id: null } },
    },
    { client: svc as never },
  )
  const id = made.id
  if (!id) return { ok: false, error: failure ?? "already_reversed: this payment was already reversed" }
  const findings: string[] = []
  const edge = s.graph.edges.find((e) => e.key === plan.reversal.edge_key)
  for (const k of edge?.obligationKeys ?? []) {
    const o = s.obligations.find((x) => x.key === k)
    if (o?.status === "paid") findings.push(`waterfall line ${o.distributionId} was already posted paid; posted entries are append-only, so finance posts the reversal on the line through the correction path (lib/kernel/financial.ts correctCommissionDistribution) — the settlement view shows it owed again now`)
  }
  return { ok: true, reversalId: id, findings }
}

/** The PAYEE confirms the money arrived (the agent paid, or the lead of the team paid): attested → payee_confirmed, the one change
 *  the append-only ledger admits. A reversed payment cannot be confirmed. */
export async function confirmSettlementPaymentReceived(
  svc: Svc,
  actor: SettlementWriteActor,
  input: { transactionId: string; paymentId: string },
): Promise<{ ok: true } | Fail> {
  const { data: p, error } = await svc.from(SETTLEMENT_PAYMENTS_TABLE).select("id, payee_type, payee_id, entry_type, verification_status")
    .eq("id", input.paymentId).eq("brokerage_id", actor.brokerageId).eq("transaction_id", input.transactionId).maybeSingle()
  if (error) return { ok: false, error: `settlement_payment_read_refused: ${error.message}` }
  const row = p as { payee_type?: string; payee_id?: string; entry_type?: string; verification_status?: string } | null
  if (!row || row.entry_type !== "payment") return { ok: false, error: "payment_not_found: no recorded payment by that id on this deal" }
  const isPayee = (row.payee_type === "agent" && !!actor.agentId && row.payee_id === actor.agentId) || (row.payee_type === "team" && actor.ledTeamIds.includes(String(row.payee_id)))
  if (!isPayee) return { ok: false, error: "forbidden: only the payee confirms that a payment arrived" }
  const { data: rev, error: rErr } = await svc.from(SETTLEMENT_PAYMENTS_TABLE).select("id").eq("brokerage_id", actor.brokerageId).eq("reverses_payment_id", input.paymentId)
  if (rErr) return { ok: false, error: `settlement_payment_read_refused: ${rErr.message}` }
  if ((rev ?? []).length > 0) return { ok: false, error: "reversed: this payment was reversed — there is nothing to confirm" }
  if (row.verification_status === "payee_confirmed") return { ok: true }
  // WAVE 157 (157J — LAW 5): the payee's confirmation is the read-back of a money movement — recorded once per payment.
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  return withActionLedger<{ ok: true } | Fail>(
    {
      brokerageId: actor.brokerageId, action: "finance.settlement_payment.confirm_received",
      actor: { type: "user", userId: actor.userId, agentId: actor.agentId }, subject: { type: "transaction", id: input.transactionId },
      reasonCode: "HUMAN_REQUESTED", reasonDetail: `the payee confirmed payment ${input.paymentId} arrived`, riskClass: "FINANCIAL",
      systemSource: "commission_settlement", idempotencyKey: `settle.confirm:${input.paymentId}`, policyKey: COMMISSION_PAYMENT_TOPOLOGY_SETTINGS_KEY,
      detail: { payment_id: input.paymentId, payee_type: row.payee_type ?? null, verification: "payee_confirmed" },
    },
    async () => {
      const { data: upd, error: uErr } = await svc.from(SETTLEMENT_PAYMENTS_TABLE).update({ verification_status: "payee_confirmed" })
        .eq("id", input.paymentId).eq("brokerage_id", actor.brokerageId).eq("verification_status", "attested").select("id")
      if (uErr) return { ok: false, error: `confirmation_not_saved: ${uErr.message}` }
      if (!upd || upd.length !== 1) return { ok: false, error: "confirmation_not_saved: the payment changed underneath — reload and try again" }
      return { ok: true }
    },
    {
      settle: (r) => (r.ok ? { status: "executed", outcome: "payee_confirmed" } : { status: "failed", outcome: "refused", error: r.error }),
      replay: (c) => (c.kind === "replay" ? { ok: true } : { ok: false, error: c.kind === "refused" ? `confirmation_not_recorded: the action ledger refused it (${c.error}) — nothing was changed` : `confirmation_${c.kind}: an earlier confirmation of this payment has not settled — reload` }),
    },
    { client: svc as never },
  )
}

// ── The finance screens' read ───────────────────────────────────────────────────────────────────────────────────────────

export interface SettlementViewRow {
  transactionId: string
  propertyAddress: string | null
  /** What is owed and to whom — only lines this viewer may see. */
  obligations: Array<{ key: string; payee: string; payeeIsViewer: boolean; amountCents: number; payer: string; route: "direct" | "via_team"; status: string }>
  /** Who must pay whom — only edges this viewer may see. */
  edges: Array<{ key: string; leg: string; payer: string; payee: string; amountCents: number; paidCents: number; outstandingCents: number; status: string; viewerMayRecord: boolean }>
  /** The recorded payments on the visible edges (attested external payments; reversals are their own rows). */
  payments: Array<{ id: string; edgeKey: string; amountCents: number; entryType: string; method: string | null; paidOn: string | null; reference: string | null; verificationStatus: string | null; reversed: boolean }>
  findings: string[]
}

/**
 * Scoped by the SESSION's role (spread from the existing rosters — the caller passes isBrokerageFinanceAdmin's verdict and the
 * teams.team_lead_id fact): finance admin = the brokerage's own accounting; team lead = their team's obligations and payments;
 * agent = their own lines. Another tenant reads nothing (every read is pinned to the session's brokerage).
 */
export async function settlementViewFor(
  svc: Svc,
  actor: SettlementWriteActor,
  args: { today: Ymd; transactionId?: string | null; limit?: number },
): Promise<{ ok: true; rows: SettlementViewRow[] } | Fail> {
  let txIds: string[] = []
  if (args.transactionId) txIds = [args.transactionId]
  else {
    let q = svc.from("commission_distributions").select("transaction_id, agent_id, team_id").eq("brokerage_id", actor.brokerageId)
    if (!actor.financeAdmin) {
      if (actor.ledTeamIds.length === 0 && !actor.agentId) return { ok: true, rows: [] }
      const ors = [...actor.ledTeamIds.map((t) => `team_id.eq.${t}`), ...(actor.agentId ? [`agent_id.eq.${actor.agentId}`] : [])]
      q = q.or(ors.join(","))
    }
    const { data, error } = await q.limit(500)
    if (error) return { ok: false, error: `settlement_view_read_refused: ${error.message}` }
    txIds = [...new Set(((data ?? []) as Array<{ transaction_id: string | null }>).map((r) => r.transaction_id).filter((x): x is string => !!x))]
    if (actor.ledTeamIds.length && !actor.financeAdmin) {
      // A team-paid member's own line carries no team_id — reach it through the team's members.
      const { data: members, error: mErr } = await svc.from("agents").select("id").eq("brokerage_id", actor.brokerageId).in("team_id", [...actor.ledTeamIds])
      if (mErr) return { ok: false, error: `team_members_read_refused: ${mErr.message}` }
      const ids = ((members ?? []) as Array<{ id: string }>).map((m) => m.id)
      if (ids.length) {
        const { data: more, error: e2 } = await svc.from("commission_distributions").select("transaction_id").eq("brokerage_id", actor.brokerageId).in("agent_id", ids).limit(500)
        if (e2) return { ok: false, error: `settlement_view_read_refused: ${e2.message}` }
        for (const r of (more ?? []) as Array<{ transaction_id: string | null }>) if (r.transaction_id && !txIds.includes(r.transaction_id)) txIds.push(r.transaction_id)
      }
    }
  }
  const rows: SettlementViewRow[] = []
  for (const txId of txIds.slice(0, args.limit ?? 25)) {
    const s = await loadSettlementGraph(svc, { brokerageId: actor.brokerageId, transactionId: txId, today: args.today })
    if (!s.ok) return s
    if (!s.transactionFound) continue
    let teamMembers = new Set<string>()
    if (actor.ledTeamIds.length && !actor.financeAdmin) {
      const { data: m, error } = await svc.from("agents").select("id").eq("brokerage_id", actor.brokerageId).in("team_id", [...actor.ledTeamIds])
      if (error) return { ok: false, error: `team_members_read_refused: ${error.message}` }
      teamMembers = new Set(((m ?? []) as Array<{ id: string }>).map((x) => x.id))
    }
    const label = (p: { type: string; id: string | null; kind?: string | null }) =>
      p.type === "brokerage" ? "Brokerage" : p.type === "team" ? `Team ${String(p.id ?? "").slice(0, 8)}` : p.type === "settlement_agent" ? (p.kind === "attorney" ? "Closing attorney" : "Title / settlement agent")
        : p.type === "referral_partner" ? "Referral partner" : p.id === actor.agentId ? "You" : `Agent ${String(p.id ?? "").slice(0, 8)}`
    const seesObligation = (o: ObligationState) => actor.financeAdmin
      || (o.payee.type === "agent" && o.payee.id === actor.agentId)
      || (actor.ledTeamIds.length > 0 && ((o.payee.type === "team" && actor.ledTeamIds.includes(String(o.payee.id))) || (o.routeTeamId && actor.ledTeamIds.includes(o.routeTeamId)) || (o.payee.type === "agent" && teamMembers.has(String(o.payee.id)))))
    const obligations = s.obligations.filter(seesObligation)
    const visibleKeys = new Set(obligations.map((o) => o.key))
    const edges = s.edges.filter((e) => actor.financeAdmin
      ? true
      : e.leg !== "settlement_to_brokerage" && e.obligationKeys.length > 0 && e.obligationKeys.every((k) => visibleKeys.has(k)))
    if (obligations.length === 0 && edges.length === 0) continue
    rows.push({
      transactionId: txId, propertyAddress: s.propertyAddress,
      obligations: obligations.map((o) => ({ key: o.key, payee: label(o.payee), payeeIsViewer: o.payee.type === "agent" && o.payee.id === actor.agentId, amountCents: o.amountCents, payer: label(o.payer), route: o.route, status: o.status })),
      edges: edges.map((e) => ({
        key: e.key, leg: e.leg, payer: label(e.payer), payee: label(e.payee), amountCents: e.amountCents, paidCents: e.paidCents, outstandingCents: e.outstandingCents, status: e.status,
        viewerMayRecord: e.leg !== "settlement_to_brokerage" && e.status !== "paid" && (e.payer.type === "brokerage" ? actor.financeAdmin : !!e.payer.id && actor.ledTeamIds.includes(e.payer.id)),
      })),
      payments: s.payments.filter((p) => edges.some((e) => e.key === p.edge_key)).map((p) => {
        const r = p as SettlementPaymentRow & { method?: string | null; paid_on?: string | null; verification_status?: string | null }
        return { id: r.id, edgeKey: r.edge_key, amountCents: Number(r.amount_cents), entryType: r.entry_type, method: r.method ?? null, paidOn: r.paid_on ?? null, reference: r.reference ?? null, verificationStatus: r.verification_status ?? null, reversed: s.payments.some((x) => x.reverses_payment_id === r.id) }
      }),
      findings: actor.financeAdmin ? s.findings : [],
    })
  }
  return { ok: true, rows }
}
