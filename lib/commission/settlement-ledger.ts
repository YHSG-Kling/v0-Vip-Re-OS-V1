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
  taxResponsibilityFor,
  TAX_RESPONSIBILITY_LABEL,
  TAX_RESPONSIBILITY_NOTICE,
  TAX_RESPONSIBILITY_VALUES,
  type TaxResponsibility,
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
import { agentCalculatedDealIds, agreementAsOf, resolveTeamOfRecord } from "./agreement-terms"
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

/**
 * The brokerage RECORDS who issues the 1099 for a team's commission — brokerage / team / not recorded — effective from a date.
 * A record, never inferred from who pays and never a tax conclusion (TAX_RESPONSIBILITY_NOTICE is shown beside it). Same one
 * settings writer, same versioned policy key; history is appended. The caller has gated a finance admin and passes the session tenant.
 */
export async function setTeamTaxResponsibility(
  svc: Svc,
  actor: { userId: string; brokerageId: string },
  input: { teamId: string; value: TaxResponsibility; effectiveFrom: Ymd; reason?: string | null },
): Promise<{ ok: true; policyVersionRecorded: boolean } | Fail> {
  if (!(TAX_RESPONSIBILITY_VALUES as readonly string[]).includes(input.value)) return { ok: false, error: "tax_responsibility_invalid: brokerage, team or not_recorded" }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.effectiveFrom ?? ""))) return { ok: false, error: "effective_date_invalid: YYYY-MM-DD" }
  const { data: team, error } = await svc.from("teams").select("id").eq("id", input.teamId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (error) return { ok: false, error: `team_read_refused: ${error.message}` }
  if (!team) return { ok: false, error: "team_not_found: no such team in this brokerage" }
  const reason = String(input.reason ?? "").trim().slice(0, 500) || "finance admin recorded who issues the team's 1099"
  const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
  const merged = await mergeBrokerageSettings(svc, actor.brokerageId, (current) => {
    const { setting } = parseTopologySetting(current[COMMISSION_PAYMENT_TOPOLOGY_SETTINGS_KEY])
    setting.tax_responsibility.push({ team_id: input.teamId, value: input.value, effective_from: input.effectiveFrom, set_by: actor.userId })
    return { [COMMISSION_PAYMENT_TOPOLOGY_SETTINGS_KEY]: setting }
  }, { policy: { type: "user", userId: actor.userId, reason } })
  if (!merged.ok) return { ok: false, error: merged.error }
  const version = merged.policyVersions.find((v) => v.key === COMMISSION_PAYMENT_TOPOLOGY_SETTINGS_KEY)
  return { ok: true, policyVersionRecorded: !!version && version.version !== null }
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
  /** The tax / 1099 record in force on the deal's date, per team on this deal (RECORDED by the brokerage; 'not_recorded' default). */
  taxByTeam: Record<string, TaxResponsibility>
  findings: string[]
}

/** @proofSeam called by every door in this file (record / reverse / route / sweep exclusion / view); exported for scripts/wave157-f-guard.ts to read the whole graph. */
export async function loadSettlementGraph(
  svc: Svc,
  /** purpose "reverse": the reversal door (reverseSettlementPayment) — see the team-of-record hold below. */
  args: { brokerageId: string; transactionId: string; today: Ymd; purpose?: "reverse" },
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

  const LINE_COLS = "id, distribution_type, agent_id, team_id, referral_partner_id, calculated_amount, status, entry_type, adjusts_distribution_id, paid_at"
  let { data: distRows, error: dErr } = await svc.from("commission_distributions")
    .select(`${LINE_COLS}, team_line_role`)
    .eq("transaction_id", transactionId).eq("brokerage_id", brokerageId)
  // Before m1120 adds team_line_role the read is refused by name (42703 / PGRST204): read the same lines without it — the graph
  // then falls back for team_member lines and says so (buildSettlementGraph's finding). Any other refusal fails closed.
  if (dErr && /team_line_role/.test(dErr.message ?? "")) {
    // The fallback read selects fewer columns, so its row type is narrower than the first read's; the lines are mapped field by
    // field below, where an absent team_line_role reads as null.
    const fallback = await svc.from("commission_distributions").select(LINE_COLS).eq("transaction_id", transactionId).eq("brokerage_id", brokerageId)
    distRows = fallback.data as unknown as typeof distRows
    dErr = fallback.error
  }
  if (dErr) return { ok: false, error: `waterfall_read_refused: ${dErr.message}` }
  const lines: WaterfallLine[] = ((distRows ?? []) as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id), distribution_type: String(r.distribution_type ?? ""), agent_id: (r.agent_id as string | null) ?? null, team_id: (r.team_id as string | null) ?? null,
    referral_partner_id: (r.referral_partner_id as string | null) ?? null, amountCents: toCents(r.calculated_amount), status: (r.status as string | null) ?? null,
    entry_type: (r.entry_type as string | null) ?? null, adjusts_distribution_id: (r.adjusts_distribution_id as string | null) ?? null, paid_at: (r.paid_at as string | null) ?? null,
    team_line_role: (r.team_line_role as string | null | undefined) ?? null,
  }))

  const agentIds = [...new Set(lines.map((l) => l.agent_id).filter((x): x is string => !!x))]
  const agentTeam: Record<string, string | null> = {}
  if (agentIds.length) {
    const { data: ags, error } = await svc.from("agents").select("id, team_id").eq("brokerage_id", brokerageId).in("id", agentIds)
    if (error) return { ok: false, error: `agents_read_refused: ${error.message}` }
    for (const a of (ags ?? []) as Array<{ id: string; team_id: string | null }>) agentTeam[a.id] = a.team_id ?? null
  }
  // THE DEAL'S TEAM OF RECORD ROUTES THE AGENT'S OWN LINE (wave 159 Dec 23, lane MN follow-up — QZ12's payout half). WAS: an
  // 'agent' line was routed (team-paid or direct) by agents.team_id read NOW, so after a move an older deal's payout followed the
  // agent's new team. It is routed by the ONE team-of-record resolver the team step uses (agreement-terms.ts resolveTeamOfRecord:
  // the commission record's stamp, the dated roster on the deal's date, the deal's first calculation; agents.team_id only for a
  // deal with no record, said in the findings). A HOLD there — a refused read, or two records naming different teams — refuses the
  // graph by name: no door routes, records or pays a line whose team is unknown. (A 'team_member' line names its own team.)
  // The recorded payments are read FIRST (wave 159 Dec 23 round B, lane MN2 — independent review A, P1-1): once money moved, its
  // routing is frozen at the first payment, and a REVERSAL of a payment already recorded must not be blocked by a team-of-record
  // hold (a soft-deleted team of record, or two records that disagree) — undoing money already moved decides nothing about which
  // team the deal belongs to. Only the reversal door asks for that (purpose "reverse"); it follows the frozen routing and says so.
  // Every other door — record, route, the payout gate, the view — is still refused by name.
  const { data: payRows, error: pErr } = await svc.from(SETTLEMENT_PAYMENTS_TABLE).select("*").eq("brokerage_id", brokerageId).eq("transaction_id", transactionId)
  const paymentsLedgerAvailable = !pErr
  if (pErr && !tableAbsent(pErr)) return { ok: false, error: `settlement_payments_read_refused: ${pErr.message}` }
  const payments = ((payRows ?? []) as SettlementPaymentRow[]).slice().sort((a, b) => String(a.recorded_at ?? "").localeCompare(String(b.recorded_at ?? "")))
  const frozen = payments.find((p) => p.entry_type === "payment" && p.routing && Object.keys(p.routing).length > 0)?.routing ?? null

  const teamOfRecordFindings: string[] = []
  for (const agentId of [...new Set(lines.filter((l) => l.distribution_type === "agent" && l.agent_id).map((l) => String(l.agent_id)))]) {
    const tor = await resolveTeamOfRecord(svc as unknown as Parameters<typeof resolveTeamOfRecord>[0], { brokerageId, transactionId, agentId }, asOf, null)
    if (tor.hold) {
      if (args.purpose === "reverse" && frozen) {
        agentTeam[agentId] = null
        teamOfRecordFindings.push(`the deal's team of record is held (${tor.hold}); this reversal follows the routing frozen at the first payment and decides nothing about the team`)
        continue
      }
      return { ok: false, error: `team_of_record_hold: ${tor.hold}` }
    }
    agentTeam[agentId] = tor.teamId
    for (const f of tor.findings) teamOfRecordFindings.push(`the line of agent ${agentId} is routed by the deal's team of record (${tor.source.replace(/_/g, " ")}): ${f}`)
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
    taxByTeam: Object.fromEntries(teamIds.map((tid) => [tid, taxResponsibilityFor(settingRes.setting, tid, asOf)])),
    findings: [...settingRes.findings, ...teamOfRecordFindings, ...graph.findings, ...(paymentsLedgerAvailable ? [] : ["the settlement payments ledger (m1120) has not reached this database — payments cannot be recorded here yet"])],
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

/** The waterfall rows the brokerage's payout sweep must NOT post: team-paid members' lines and lines the settlement ledger is
 *  tracking — UNTIL their final leg is paid in full (then the one payout tail posts them like any other paid line). */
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
  for (const o of s.obligations) {
    const onLedger = s.graph.edges.some((e) => e.obligationKeys.includes(o.key) && tracked.has(e.key))
    if ((o.route === "via_team" || onLedger) && o.status !== "paid") ids.push(...o.entryIds)
  }
  return { ok: true, ids, teamPaidUnsettledAgentIds }
}

// ── Recording what was paid ─────────────────────────────────────────────────────────────────────────────────────────────

export interface SettlementWriteActor extends SettlementActor {
  userId: string; brokerageId: string; agentId: string | null
  /** The session's users.user_type and tenant-principal fact — handed to the kernel's correction path, which gates on them itself. */
  userType?: string | null; isTenantPrincipal?: boolean | null
}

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
  if (!s.paymentsLedgerAvailable) return { ok: false, error: "settlement_ledger_unavailable: the settlement payments ledger (m1120) has not reached this database — nothing was recorded" }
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
  if (edge.payer.type === "team") {
    // WAVE 159 Y3 (G159-N08): a TEAM remittance is money leaving the books too. The brokerage leg above reaches the commission
    // exception freeze through commissionPayoutStanding → loadPayoutGateInputs; the team leg asks the same hold directly, so a
    // deal under CLOSED — PAYOUT REVIEW pays nobody down the graph. Settlement-agent receipts (money ARRIVING) are not frozen.
    const { commissionExceptionHold } = await import("@/lib/finance/commission-leak-reaper")
    const hold = await commissionExceptionHold(svc as never, actor.brokerageId, input.transactionId)
    if (hold.held) return { ok: false, error: hold.reason ?? "commission_exception: the deal's commission is under payout review" }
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
      // A REFUSED claim recorded nothing — it must never read as a replay of a payment (157X1). A replay / in-flight / unknown claim
      // means an attempt under THIS key exists: its row (if it landed) is read back below; if none landed, the words say why.
      replay: (claim) => {
        if (claim.kind === "refused") { failure = `settlement_payment_not_recorded: the action ledger refused it (${claim.error}) — nothing was recorded`; return { id: null, replayed: false } }
        if (claim.kind !== "replay") failure = `settlement_payment_${claim.kind}: an earlier attempt to record this payment has not settled — reload before trying again`
        return { id: null, replayed: true }
      },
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

/**
 * After a payment: every obligation whose FINAL leg is now paid in full is posted. ONE PAYOUT PATH (owner law): the producing
 * agent's own line goes through the kernel's payout tail (lib/kernel/financial.ts recordCommissionPaidTail — the earnings record,
 * the splits mirror, the transaction stamp, the COMMISSION_PAID echo, the disbursement lock with YTD, the lifetime release), exactly
 * as the payout button does; every other payee's line is posted by the existing per-line writer (payment-tracker.markDistributionPaid).
 */
async function postCompletedLines(svc: Svc, actor: SettlementWriteActor, input: RecordSettlementPaymentInput, before: LoadedSettlement): Promise<string[]> {
  const after = await loadSettlementGraph(svc, { brokerageId: actor.brokerageId, transactionId: input.transactionId, today: input.today })
  if (!after.ok) return []
  const wasPaid = new Set(before.obligations.filter((o) => o.status === "paid").map((o) => o.key))
  const paidAt = `${input.paidOn}T12:00:00.000Z`
  const posted: string[] = []
  const { markDistributionPaid } = await import("./payment-tracker")
  const done = after.obligations.filter((o) => o.status === "paid" && !wasPaid.has(o.key) && !o.postedPaid)
  const isOwn = (o: ObligationState) => o.distributionType === "agent" && !!o.payee.id && o.payee.id === after.closingAgentId
  for (const o of done.filter((x) => !isOwn(x))) {
    for (const id of o.entryIds) {
      const r = await markDistributionPaid({ distributionId: id, brokerageId: actor.brokerageId, paidBy: actor.userId, paidAt, paymentMethod: input.method, paymentReference: input.reference ?? undefined, notes: `settled ${o.payer.type} → ${o.payee.type} (attested external payment)` })
      if (r.success) posted.push(id)
    }
  }
  for (const o of done.filter(isOwn)) {
    // The producing agent's earnings record reads paid only when THEIR final leg is paid — never because a team received.
    const { data: ac, error } = await svc.from("agent_commissions").select("*")
      .eq("transaction_id", input.transactionId).eq("brokerage_id", actor.brokerageId).eq("agent_id", String(o.payee.id)).maybeSingle()
    if (error) { console.error("[settlement-ledger] earnings record unreadable:", error.message); continue }
    const row = (ac ?? null) as Record<string, unknown> | null
    if (row && row.status === "approved") {
      const { recordCommissionPaidTail } = await import("@/lib/kernel/financial")
      const tail = await recordCommissionPaidTail(svc as never, { commission: row, commissionId: String(row.id), brokerageId: actor.brokerageId, actorUserId: actor.userId, paidAt, method: input.method, advance: null })
      if (!tail.ok) console.error("[settlement-ledger] payout tail refused:", tail.error)
      else posted.push(...o.entryIds)
    } else {
      for (const id of o.entryIds) {
        const r = await markDistributionPaid({ distributionId: id, brokerageId: actor.brokerageId, paidBy: actor.userId, paidAt, paymentMethod: input.method, paymentReference: input.reference ?? undefined })
        if (r.success) posted.push(id)
      }
    }
  }
  return posted
}

/** One already-calculated deal of an agent and its team of record as the roster reads NOW (agentDealsTeamOfRecord). */
export interface DealTeamOfRecord { transactionId: string; asOf: Ymd; propertyAddress: string | null; teamId: string | null; hold: string | null; paymentRecorded: boolean }

/**
 * THE TEAM OF RECORD OF AN AGENT'S ALREADY-CALCULATED DEALS whose date falls in `window` (wave 159 Dec 23 round B, lane MN2b —
 * review B P2-4). The date door (app/actions/admin/team-members.ts correctTeamMembershipDates) reads this BEFORE and AFTER it
 * re-dates a membership and names every deal whose team changed: a dated membership out-ranks the deal's first calculation, so a
 * re-dating silently moved unstamped deals from one team to another. Read through the ONE resolver (resolveTeamOfRecord), so the
 * answer is exactly what the team step and the payout route will see. `paymentRecorded`: money already moved on the deal — its
 * payout keeps the routing frozen at the first payment (loadSettlementGraph → payout-topology.ts buildSettlementGraph
 * frozenRouting), whatever the re-dating says. Tenant-pinned throughout; a refused read refuses (the door then saves nothing).
 */
export async function agentDealsTeamOfRecord(
  svc: Svc,
  input: { brokerageId: string; agentId: string; window: Array<{ from: Ymd | null; to: Ymd | null }>; today: Ymd; limit?: number },
): Promise<{ ok: true; deals: DealTeamOfRecord[]; more: number } | Fail> {
  // The calculated deals are listed beside the one resolver (agreement-terms.ts agentCalculatedDealIds): this module reads no team
  // record of its own (test:wave159-mn QZ12).
  const calculated = await agentCalculatedDealIds(svc as unknown as Parameters<typeof agentCalculatedDealIds>[0], { brokerageId: input.brokerageId, agentId: input.agentId })
  if (!calculated.ok) return { ok: false, error: calculated.error }
  const ids = calculated.ids
  if (!ids.length) return { ok: true, deals: [], more: 0 }
  // MN3 (review FIX2 P2-8): every calculated deal is read now, so the deals are read in chunks of ids — one `in` over thousands
  // of ids is a request no server takes. A refused chunk refuses the whole answer.
  const txns: Array<Record<string, unknown>> = []
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error: tErr } = await svc.from("transactions").select("id, close_date, estimated_close_date, contract_date, property_address")
      .eq("brokerage_id", input.brokerageId).in("id", ids.slice(i, i + 200))
    if (tErr) return { ok: false, error: `transactions_read_refused: ${tErr.message}` }
    txns.push(...((data ?? []) as Array<Record<string, unknown>>))
  }
  const inWindow = (d: Ymd) => input.window.some((w) => (!w.from || w.from <= d) && (!w.to || d <= w.to))
  const candidates = (txns as Array<{ id: string; close_date?: string | null; estimated_close_date?: string | null; contract_date?: string | null; property_address?: string | null }>)
    .map((t) => ({ id: t.id, asOf: agreementAsOf(t, input.today).date, propertyAddress: t.property_address ?? null }))
    .filter((c) => inWindow(c.asOf)).sort((a, b) => b.asOf.localeCompare(a.asOf) || a.id.localeCompare(b.id))
  const pick = candidates.slice(0, Math.max(1, input.limit ?? 50))
  const paid = new Set<string>()
  if (pick.length) {
    const { data: pays, error: pErr } = await svc.from(SETTLEMENT_PAYMENTS_TABLE).select("transaction_id, entry_type")
      .eq("brokerage_id", input.brokerageId).in("transaction_id", pick.map((c) => c.id))
    if (pErr && !tableAbsent(pErr)) return { ok: false, error: `settlement_payments_read_refused: ${pErr.message}` }
    for (const p of (pays ?? []) as Array<{ transaction_id?: string | null; entry_type?: string | null }>) if (p.transaction_id && p.entry_type === "payment") paid.add(p.transaction_id)
  }
  const deals: DealTeamOfRecord[] = []
  for (const c of pick) {
    const tor = await resolveTeamOfRecord(svc as unknown as Parameters<typeof resolveTeamOfRecord>[0], { brokerageId: input.brokerageId, transactionId: c.id, agentId: input.agentId }, c.asOf, null)
    deals.push({ transactionId: c.id, asOf: c.asOf, propertyAddress: c.propertyAddress, teamId: tor.hold ? null : tor.teamId, hold: tor.hold, paymentRecorded: paid.has(c.id) })
  }
  return { ok: true, deals, more: candidates.length - pick.length }
}

/** Reverse one recorded payment: a NEW row (entry_type 'reversal', negative amount, reverses_payment_id), once. */
export async function reverseSettlementPayment(
  svc: Svc,
  actor: SettlementWriteActor,
  input: { transactionId: string; paymentId: string; reason: string; today: Ymd },
): Promise<{ ok: true; reversalId: string; findings: string[] } | Fail> {
  const reason = String(input.reason ?? "").trim()
  if (reason.length < 5) return { ok: false, error: "reason_required: say why the payment is reversed (returned ACH, voided check…)" }
  const s = await loadSettlementGraph(svc, { brokerageId: actor.brokerageId, transactionId: input.transactionId, today: input.today, purpose: "reverse" })
  if (!s.ok) return s
  if (!s.paymentsLedgerAvailable) return { ok: false, error: "settlement_ledger_unavailable: the settlement payments ledger (m1120) has not reached this database — nothing was recorded" }
  const plan = planSettlementReversal({ payments: s.payments, paymentId: input.paymentId, graph: s.graph, actor })
  if (!plan.ok) return plan
  const original = s.payments.find((p) => p.id === input.paymentId) as SettlementPaymentRow & Record<string, unknown>
  // Lane MN2 (review A, P1-1): a reversal made while the deal's team of record is held says so — on its receipt and in its result.
  const heldTeamOfRecord = s.findings.filter((f) => f.startsWith("the deal's team of record is held"))
  // WAVE 157 (157J — LAW 5): the reversal DOOR (the canonical re-open below + the one reversal row) runs ONCE under one FINANCIAL ledger
  // receipt, keyed per reversed payment — who, why, which policy, what happened. It adds no second write of its own.
  const reopened: string[] = []
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const made = await withActionLedger<{ id: string | null; error: string | null }>(
    {
      brokerageId: actor.brokerageId, action: "finance.settlement_payment.reverse",
      actor: { type: "user", userId: actor.userId, agentId: actor.agentId }, subject: { type: "transaction", id: input.transactionId },
      reasonCode: "HUMAN_REQUESTED", reasonDetail: `reversal of payment ${original.id}: ${reason}`.slice(0, 500),
      riskClass: "FINANCIAL", systemSource: "commission_settlement", idempotencyKey: `settle.reverse:${original.id}`, policyKey: COMMISSION_PAYMENT_TOPOLOGY_SETTINGS_KEY,
      detail: { reverses_payment_id: original.id, edge_key: plan.reversal.edge_key, amount_cents: plan.reversal.amount_cents, origin: "external_attested", provider_call: false, ...(heldTeamOfRecord.length ? { team_of_record_held: heldTeamOfRecord } : {}) },
    },
    async () => {
      // THE CANONICAL STATE FIRST (ruling 5): every line this payment had completed and that is posted paid is re-opened through the
      // kernel's correction path (correctCommissionDistribution, returnedPayment — a posted reversal + an OPEN adjustment, idempotent
      // on the payment id), so the agent's commission page, the payout sweep, YTD and the brokerage's books read it owed again. Done
      // before the reversal row: a failure leaves nothing half-recorded, and a retry re-runs idempotently.
      const edge = s.graph.edges.find((e) => e.key === plan.reversal.edge_key)
      const finalHere = (o: ObligationState) => (edge?.leg === "team_to_member" || edge?.leg === "brokerage_to_payee" || (edge?.leg === "brokerage_to_team" && o.payee.type === "team"))
      for (const k of edge?.obligationKeys ?? []) {
        const o = s.obligations.find((x) => x.key === k)
        if (!o || !o.postedPaid || !finalHere(o)) continue
        const { correctCommissionDistribution } = await import("@/lib/kernel/financial")
        const r = await correctCommissionDistribution({
          ctx: { userId: actor.userId, agentId: actor.agentId, brokerageId: actor.brokerageId, userType: (actor.userType ?? "agent") as never, isTenantPrincipal: actor.isTenantPrincipal ?? null } as never,
          distributionId: o.distributionId, kind: "reversal", reason,
          returnedPayment: { reference: original.id, payerTeamId: edge?.payer.type === "team" ? edge.payer.id : null },
        })
        if (!r.success) return { id: null, error: `reversal_not_recorded: the commission line could not be re-opened (${r.error}) — nothing was reversed` }
        reopened.push(o.distributionId)
      }
      const { data, error } = await svc.from(SETTLEMENT_PAYMENTS_TABLE).insert({
        brokerage_id: actor.brokerageId, transaction_id: input.transactionId, edge_key: plan.reversal.edge_key, leg: original.leg,
        payer_type: original.payer_type, payer_id: original.payer_id ?? null, payee_type: original.payee_type, payee_id: original.payee_id, team_id: original.team_id ?? null,
        method: original.method, amount_cents: plan.reversal.amount_cents, paid_on: input.today, reference: original.reference ?? null, proof_url: null,
        verification_status: "attested", entry_type: "reversal", reverses_payment_id: original.id, origin: "external_attested",
        idempotency_key: `reverse:${original.id}`, routing: {}, obligation_keys: (original.obligation_keys as string[] | null) ?? [], recorded_by: actor.userId, note: reason.slice(0, 500),
      }).select("id")
      if (error) {
        if ((error as { code?: string }).code === "23505") return { id: null, error: "already_reversed: this payment was already reversed" }
        return { id: null, error: `reversal_not_saved: ${error.message}` }
      }
      const id = Array.isArray(data) ? (data[0] as { id?: string } | undefined)?.id : undefined
      if (!id) return { id: null, error: "reversal_not_saved: the insert returned no row" }
      return { id, error: null }
    },
    {
      settle: (x) => (x.id ? { status: "executed", outcome: "reversal_recorded" } : { status: "failed", outcome: "refused", error: x.error }),
      replay: (c) => ({ id: null, error: c.kind === "replay" ? "already_reversed: this payment was already reversed" : c.kind === "refused" ? `reversal_not_recorded: the action ledger refused it (${c.error}) — nothing was changed` : `reversal_${c.kind}: an earlier reversal of this payment has not settled — reload before trying again` }),
    },
    { client: svc as never },
  )
  if (!made.id) return { ok: false, error: made.error ?? "reversal_not_saved" }
  const id = made.id
  const findings = [...heldTeamOfRecord, ...reopened.map((d) => `commission line ${d} re-opened as owed (a posted reversal and an open adjustment on the waterfall ledger)`)]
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

/**
 * Display names for graph parties, resolved INSIDE the tenant: agents → users through agents.user_id, or — for a seat that converted
 * away and left its agents row here unlinked — lane 157E's departure snapshot (lib/kernel/sponsor-conversion.ts agentOfRecordIdentity),
 * marked "no longer with this brokerage"; teams by teams.name; referral partners by partner_name / company_name. A refused read
 * leaves the party unnamed (said as "name not on record"), never named from anywhere else.
 */
async function partyNames(svc: Svc, brokerageId: string, parties: ReadonlyArray<{ type: string; id: string | null }>, cache: Map<string, string>): Promise<Map<string, string>> {
  const want = (t: string) => [...new Set(parties.filter((p) => p.type === t && p.id && !cache.has(`${t}:${p.id}`)).map((p) => String(p.id)))]
  const teams = want("team"), partners = want("referral_partner"), agents = want("agent")
  if (teams.length) {
    const { data } = await svc.from("teams").select("id, name").eq("brokerage_id", brokerageId).in("id", teams)
    for (const t of (data ?? []) as Array<{ id: string; name: string | null }>) if (t.name) cache.set(`team:${t.id}`, t.name)
  }
  if (partners.length) {
    const { data } = await svc.from("referral_partners").select("id, partner_name, company_name").eq("brokerage_id", brokerageId).in("id", partners)
    for (const r of (data ?? []) as Array<{ id: string; partner_name: string | null; company_name: string | null }>) {
      const n = r.partner_name || r.company_name
      if (n) cache.set(`referral_partner:${r.id}`, n)
    }
  }
  if (agents.length) {
    const { agentOfRecordIdentity } = await import("@/lib/kernel/sponsor-conversion")
    for (const a of agents) {
      const who = await agentOfRecordIdentity(svc as never, brokerageId, a)
      if (who?.name) cache.set(`agent:${a}`, who.departed ? `${who.name} (no longer with this brokerage)` : who.name)
      else if (who?.departed) cache.set(`agent:${a}`, "A former agent (no longer with this brokerage)")
    }
  }
  return cache
}

// ── The finance screens' read ───────────────────────────────────────────────────────────────────────────────────────────

export interface SettlementViewRow {
  transactionId: string
  propertyAddress: string | null
  /** What is owed and to whom — only lines this viewer may see. */
  obligations: Array<{ key: string; payee: string; payeeIsViewer: boolean; amountCents: number; payer: string; route: "direct" | "via_team"; status: string; taxRecord: string }>
  /** Who must pay whom — only edges this viewer may see. */
  /** `heldCents` is the part of a line that is a residual awaiting the finance review; `payableCents` is what may be recorded now. */
  edges: Array<{ key: string; leg: string; payer: string; payee: string; amountCents: number; paidCents: number; outstandingCents: number; heldCents: number; payableCents: number; status: string; viewerMayRecord: boolean }>
  /** The recorded payments on the visible edges (attested external payments; reversals are their own rows). */
  payments: Array<{ id: string; edgeKey: string; amountCents: number; entryType: string; method: string | null; paidOn: string | null; reference: string | null; verificationStatus: string | null; reversed: boolean }>
  findings: string[]
}

/**
 * WAVE 159 (lane 159A1, rows 61–63 — report Q33, verbatim owner rule 2026-12-03 "owners should be tenant wide and brokers should be
 * per location"): WHICH DEALS a finance seat's books reach. The finance roster (isBrokerageFinanceAdmin) is WHO keeps the books,
 * not WHOSE: an office broker of a multi-office tenant read, recorded and reversed another office's settlement money. A deal is in
 * reach when its PRIMARY agent (transactions.agent_id, else the buyer's, else the seller's — the deal desk's anchor,
 * lib/transactions/role-guard.ts) is one of `agentIds` — the agents the caller's list scope covers (lib/auth/agent-work-oversight.ts
 * resolveAgentWorkListScope; the caller passes null for a tenant-wide seat and never asks). Read in chunks, pinned to the session
 * tenant, every error read: a refused read refuses (fail closed).
 */
export async function financeDealsInReach(svc: Svc, brokerageId: string, transactionIds: string[], agentIds: ReadonlySet<string>): Promise<{ ok: true; inReach: Set<string> } | Fail> {
  const inReach = new Set<string>()
  for (let i = 0; i < transactionIds.length; i += 200) {
    const { data, error } = await svc.from("transactions").select("id, agent_id, buyer_agent_id, seller_agent_id").eq("brokerage_id", brokerageId).in("id", transactionIds.slice(i, i + 200))
    if (error) return { ok: false, error: `The deals inside your reach could not be read, so nothing is shown or recorded until they can: ${error.message}` }
    for (const t of (data ?? []) as Array<{ id: string; agent_id: string | null; buyer_agent_id: string | null; seller_agent_id: string | null }>) {
      const primary = t.agent_id ?? t.buyer_agent_id ?? t.seller_agent_id ?? null
      if (primary && agentIds.has(primary)) inReach.add(t.id)
    }
  }
  return { ok: true, inReach }
}

/**
 * Scoped by the SESSION's role (spread from the existing rosters — the caller passes isBrokerageFinanceAdmin's verdict and the
 * teams.team_lead_id fact): finance admin = the brokerage's own accounting; team lead = their team's obligations and payments;
 * agent = their own lines. Another tenant reads nothing (every read is pinned to the session's brokerage).
 * WAVE 159 (159A1): `financeAgentIds` — the agents a NARROWER finance seat reaches (null/absent = tenant-wide). The finance view then
 * holds only on the deals financeDealsInReach admits; on any other deal the seat is judged by its own facts (own lines, a led team).
 */
export async function settlementViewFor(
  svc: Svc,
  actor: SettlementWriteActor,
  args: { today: Ymd; transactionId?: string | null; page?: number; pageSize?: number; financeAgentIds?: ReadonlySet<string> | null },
): Promise<{ ok: true; rows: SettlementViewRow[]; total: number; page: number; pageSize: number } | Fail> {
  const pageSize = Math.min(100, Math.max(1, Math.floor(args.pageSize ?? 25)))
  const page = Math.max(0, Math.floor(args.page ?? 0))
  let txIds: string[] = []
  // NO SILENT CAP: every matching line is read, in pages of 1000 rows, so the total is the real count of closings.
  const CHUNK = 1000
  const collect = async (build: () => any, into: string[]): Promise<string | null> => {
    for (let from = 0; ; from += CHUNK) {
      const { data, error } = await build().range(from, from + CHUNK - 1)
      if (error) return `settlement_view_read_refused: ${error.message}`
      const got = (data ?? []) as Array<{ transaction_id: string | null }>
      for (const r of got) if (r.transaction_id && !into.includes(r.transaction_id)) into.push(r.transaction_id)
      if (got.length < CHUNK) return null
    }
  }
  // The deals with lines this seat may see — as the finance seat (every deal of the tenant) or by its own facts (own lines, the
  // lines of the teams it leads and of their members).
  const enumerate = async (asFinance: boolean, into: string[]): Promise<string | null> => {
    const ors = [...actor.ledTeamIds.map((t) => `team_id.eq.${t}`), ...(actor.agentId ? [`agent_id.eq.${actor.agentId}`] : [])]
    if (!asFinance && ors.length === 0) return null
    const err = await collect(() => {
      const q = svc.from("commission_distributions").select("transaction_id").eq("brokerage_id", actor.brokerageId)
      return asFinance ? q.order("transaction_id") : q.or(ors.join(",")).order("transaction_id")
    }, into)
    if (err) return err
    if (actor.ledTeamIds.length && !asFinance) {
      // A team-paid member's own line carries no team_id — reach it through the team's members.
      const { data: members, error: mErr } = await svc.from("agents").select("id").eq("brokerage_id", actor.brokerageId).in("team_id", [...actor.ledTeamIds])
      if (mErr) return `team_members_read_refused: ${mErr.message}`
      const ids = ((members ?? []) as Array<{ id: string }>).map((m) => m.id)
      if (ids.length) {
        const e2 = await collect(() => svc.from("commission_distributions").select("transaction_id").eq("brokerage_id", actor.brokerageId).in("agent_id", ids).order("transaction_id"), into)
        if (e2) return e2
      }
    }
    return null
  }
  if (args.transactionId) txIds = [args.transactionId]
  else {
    if (!actor.financeAdmin && actor.ledTeamIds.length === 0 && !actor.agentId) return { ok: true, rows: [], total: 0, page, pageSize }
    const err = await enumerate(actor.financeAdmin, txIds)
    if (err) return { ok: false, error: err }
    txIds.sort()
  }
  // WAVE 159 (159A1): a narrower finance seat keeps the brokerage's view only on the deals its reach covers.
  let financeTx: Set<string> | null = null
  if (actor.financeAdmin && args.financeAgentIds) {
    const r = await financeDealsInReach(svc, actor.brokerageId, txIds, args.financeAgentIds)
    if (!r.ok) return r
    financeTx = r.inReach
    if (!args.transactionId) {
      const own: string[] = []
      const e3 = await enumerate(false, own)
      if (e3) return { ok: false, error: e3 }
      txIds = txIds.filter((t) => financeTx!.has(t) || own.includes(t))
    }
  }
  const total = txIds.length
  const rows: SettlementViewRow[] = []
  const cache = new Map<string, string>()
  for (const txId of txIds.slice(page * pageSize, page * pageSize + pageSize)) {
    const fin = actor.financeAdmin && (!financeTx || financeTx.has(txId))
    const s = await loadSettlementGraph(svc, { brokerageId: actor.brokerageId, transactionId: txId, today: args.today })
    if (!s.ok) return s
    if (!s.transactionFound) continue
    let teamMembers = new Set<string>()
    if (actor.ledTeamIds.length && !fin) {
      const { data: m, error } = await svc.from("agents").select("id").eq("brokerage_id", actor.brokerageId).in("team_id", [...actor.ledTeamIds])
      if (error) return { ok: false, error: `team_members_read_refused: ${error.message}` }
      teamMembers = new Set(((m ?? []) as Array<{ id: string }>).map((x) => x.id))
    }
    const seesObligation = (o: ObligationState) => fin
      || (o.payee.type === "agent" && o.payee.id === actor.agentId)
      || (actor.ledTeamIds.length > 0 && ((o.payee.type === "team" && actor.ledTeamIds.includes(String(o.payee.id))) || (o.routeTeamId && actor.ledTeamIds.includes(o.routeTeamId)) || (o.payee.type === "agent" && teamMembers.has(String(o.payee.id)))))
    const obligations = s.obligations.filter(seesObligation)
    const visibleKeys = new Set(obligations.map((o) => o.key))
    const edges = s.edges.filter((e) => fin
      ? true
      : e.leg !== "settlement_to_brokerage" && e.obligationKeys.length > 0 && e.obligationKeys.every((k) => visibleKeys.has(k)))
    if (obligations.length === 0 && edges.length === 0) continue
    // WHO IS OWED, BY NAME (round 3, ruling 6). Names are resolved server-side, pinned to the session's tenant, ONLY for the parties
    // on the lines this viewer may see (so an agent never receives a teammate's name beside an amount). Never from a request.
    const parties = [...obligations.flatMap((o) => [o.payee, o.payer]), ...edges.flatMap((e) => [e.payer, e.payee])]
    const names = await partyNames(svc, actor.brokerageId, parties, cache)
    const label = (p: { type: string; id: string | null; kind?: string | null }) =>
      p.type === "brokerage" ? "Brokerage" : p.type === "settlement_agent" ? (p.kind === "attorney" ? "Closing attorney" : "Title / settlement agent")
        : p.type === "agent" && p.id === actor.agentId ? "You"
        : names.get(`${p.type}:${p.id}`) ?? (p.type === "team" ? "A team" : p.type === "referral_partner" ? "A referral partner" : "An agent (name not on record)")
    rows.push({
      transactionId: txId, propertyAddress: s.propertyAddress,
      obligations: obligations.map((o) => ({
        key: o.key, payee: label(o.payee), payeeIsViewer: o.payee.type === "agent" && o.payee.id === actor.agentId, amountCents: o.amountCents, payer: label(o.payer), route: o.route, status: o.status,
        taxRecord: TAX_RESPONSIBILITY_LABEL[o.taxTeamId ? (s.taxByTeam[o.taxTeamId] ?? "not_recorded") : "not_recorded"],
      })),
      edges: edges.map((e) => ({
        key: e.key, leg: e.leg, payer: label(e.payer), payee: label(e.payee), amountCents: e.amountCents, paidCents: e.paidCents, outstandingCents: e.outstandingCents, heldCents: e.heldCents, payableCents: e.payableCents, status: e.status,
        // Nothing to record while all that is left on the line is held for the finance review (the door refuses it; the button would only lead there).
        viewerMayRecord: e.leg !== "settlement_to_brokerage" && e.status !== "paid" && e.payableCents > 0 && (e.payer.type === "brokerage" ? fin : !!e.payer.id && actor.ledTeamIds.includes(e.payer.id)),
      })),
      payments: s.payments.filter((p) => edges.some((e) => e.key === p.edge_key)).map((p) => {
        const r = p as SettlementPaymentRow & { method?: string | null; paid_on?: string | null; verification_status?: string | null }
        return { id: r.id, edgeKey: r.edge_key, amountCents: Number(r.amount_cents), entryType: r.entry_type, method: r.method ?? null, paidOn: r.paid_on ?? null, reference: r.reference ?? null, verificationStatus: r.verification_status ?? null, reversed: s.payments.some((x) => x.reverses_payment_id === r.id) }
      }),
      findings: fin ? [...s.findings, TAX_RESPONSIBILITY_NOTICE] : [TAX_RESPONSIBILITY_NOTICE],
    })
  }
  return { ok: true, rows, total, page, pageSize }
}
