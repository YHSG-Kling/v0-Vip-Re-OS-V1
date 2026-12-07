"use server"

/**
 * app/actions/commission-policy/payout-topology.ts — WHO SENDS THE COMMISSION MONEY: the tenant's payment-topology setting, the
 * settlement-responsibility view, and the attested-payment doors (wave 157, lane 157F; owner ruling D15, 2026-11-30).
 *
 * Every export is a public endpoint (CLAUDE.md §4): async, tenant from the SESSION (resolveSessionActor → requireAuth), never from
 * a body. Roles are the EXISTING facts, never restated: a brokerage finance admin is isBrokerageFinanceAdmin (the m472 roster); a
 * team lead is the teams.team_lead_id fact in this tenant; an agent is the session's agents.id. Gate first, then the service
 * client. The rules live in lib/commission/payout-topology.ts (pure) and the I/O in lib/commission/settlement-ledger.ts; nothing
 * here computes money — the waterfall did, and its persisted lines are read.
 */

import { revalidatePath } from "next/cache"
import { isBrokerageFinanceAdmin, booksReachUserType } from "@/lib/auth/resolve-user-role"
import { resolveSessionActor } from "@/lib/agreements/session-actor"
import type { SettlementViewRow } from "@/lib/commission/settlement-ledger"

type ActionResult<T> = ({ success: true } & T) | { success: false; error: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const today = () => new Date().toISOString().slice(0, 10)

async function settlementActor() {
  const s = await resolveSessionActor()
  if (!s.ok) return { ok: false as const, error: s.error }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  // The team-lead FACT (teams.team_lead_id), pinned to the session's tenant. A refused read is a refusal, never "leads nothing".
  const { data: led, error } = await svc.from("teams").select("id").eq("brokerage_id", s.actor.brokerageId).eq("team_lead_id", s.actor.userId)
  if (error) return { ok: false as const, error: `team_lead_unresolved: ${error.message}` }
  return {
    ok: true as const,
    svc,
    actor: {
      userId: s.actor.userId,
      brokerageId: s.actor.brokerageId,
      agentId: s.actor.agentId ?? null,
      userType: s.actor.userType ?? null,
      isTenantPrincipal: s.actor.isTenantPrincipal ?? null,
      financeAdmin: isBrokerageFinanceAdmin({ user_type: s.actor.userType, is_tenant_principal: s.actor.isTenantPrincipal }),
      ledTeamIds: ((led ?? []) as Array<{ id: string }>).map((t) => t.id),
    },
  }
}

type SettlementSeat = Extract<Awaited<ReturnType<typeof settlementActor>>, { ok: true }>

/**
 * WAVE 159 (lane 159F1, finding R2A-03): WHO SENDS THE MONEY and WHO ISSUES THE 1099 are the brokerage's money POLICY. Any finance
 * seat set them for the whole brokerage — an office broker of a multi-office tenant re-routed every office's commissions. The ONE
 * money-policy rule (lib/auth/agent-work-oversight.ts assertMoneyPolicyReach) decides: the whole brokerage needs the tenant scope
 * (the owner of record, a tenant grant, or a tenant with fewer than two offices); a team needs that team inside the seat's scope.
 * Then the write runs inside one action-ledger row (LAW 5). Fail closed: an unreadable scope refuses.
 */
async function moneyPolicyWrite<T extends { ok: boolean }>(
  a: SettlementSeat,
  target: { kind: "tenant" } | { kind: "team"; teamId: string },
  ledger: { action: string; detail: Record<string, unknown> },
  run: () => Promise<T>,
): Promise<T | { ok: false; error: string }> {
  const { assertMoneyPolicyReach } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertMoneyPolicyReach(a.svc as never, { userId: a.actor.userId, brokerageId: a.actor.brokerageId, userType: a.actor.userType, isTenantPrincipal: a.actor.isTenantPrincipal }, target)
  if (!reach.ok) return { ok: false, error: reach.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const out = await ledgerSessionAction({ brokerageId: a.actor.brokerageId, action: ledger.action, actor: { type: "user", userId: a.actor.userId, agentId: a.actor.agentId }, subject: target.kind === "team" ? { type: "team", id: target.teamId } : { type: "brokerage", id: a.actor.brokerageId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", detail: { ...ledger.detail, reach: reach.basis } }, () => { ran = true; return run() })
  return ran ? (out as T) : { ok: false, error: String((out as { error?: string }).error ?? "The change was not recorded, so it was not made.") }
}

/**
 * WAVE 159 (lane 159A1, rows 61–63 — report Q33 "owners tenant wide, brokers per location"): the finance roster is WHO keeps the
 * brokerage's settlement books, not WHOSE. A finance seat's agents come from the one list rule (lib/auth/agent-work-oversight.ts
 * resolveAgentWorkListScope, the seat judged through booksReachUserType as every books door judges it): null = tenant-wide, else
 * the agents of its offices. A blind read refuses (fail closed). A non-finance seat is unchanged — its own facts decide.
 */
async function financeAgentScope(a: SettlementSeat): Promise<{ ok: true; agentIds: ReadonlySet<string> | null } | { ok: false; error: string }> {
  if (!a.actor.financeAdmin) return { ok: true, agentIds: null }
  const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  const ls = await resolveAgentWorkListScope(a.svc as never, { userId: a.actor.userId, brokerageId: a.actor.brokerageId, userType: booksReachUserType({ userType: a.actor.userType, isTenantPrincipal: a.actor.isTenantPrincipal }) })
  if (!ls.ok) return { ok: false, error: ls.error }
  return { ok: true, agentIds: ls.scope.kind === "tenant" ? null : new Set(ls.scope.agentIds) }
}

/** The settlement actor for ONE deal: a finance seat whose reach does not cover the deal is judged by its own facts there (it
 *  records no brokerage leg on another office's deal — the rule's own refusal says so). */
async function settlementActorOnDeal(a: SettlementSeat, transactionId: string): Promise<{ ok: true; actor: SettlementSeat["actor"] } | { ok: false; error: string }> {
  const scope = await financeAgentScope(a)
  if (!scope.ok) return scope
  if (!scope.agentIds) return { ok: true, actor: a.actor }
  const { financeDealsInReach } = await import("@/lib/commission/settlement-ledger")
  const r = await financeDealsInReach(a.svc as never, a.actor.brokerageId, [transactionId], scope.agentIds)
  if (!r.ok) return r
  return { ok: true, actor: r.inReach.has(transactionId) ? a.actor : { ...a.actor, financeAdmin: false } }
}

/** The setting in plain language, for the payouts page. Anyone in the tenant may read it; only a finance admin may change it. */
export async function getCommissionPaymentTopologyAction(): Promise<ActionResult<{
  current: { topology: string; label: string; effectiveFrom: string | null; source: "tenant_setting" | "platform_default" }
  options: Array<{ value: string; label: string }>
  teamOverrides: Array<{ teamId: string; teamName: string | null; label: string; teamPaidAgentIds: string[] | null; effectiveFrom: string; agreementSignatureId: string | null }>
  teams: Array<{ id: string; name: string | null }>
  /** Who issues the 1099, per team, as RECORDED by the brokerage (never inferred). */
  taxRecords: Array<{ teamId: string; teamName: string | null; value: string; label: string; effectiveFrom: string }>
  taxOptions: Array<{ value: string; label: string }>
  taxNotice: string
  findings: string[]
  canEdit: boolean
  /** Who pays, in the presenter's words for this tenant ("your brokerage" / "your team" / "your account"). */
  payerNoun: string
}>> {
  const a = await settlementActor()
  if (!a.ok) return { success: false, error: a.error }
  const { loadPaymentTopologySetting } = await import("@/lib/commission/settlement-ledger")
  const { COMMISSION_PAYMENT_TOPOLOGIES, commissionPaymentTopologyLabel, DEFAULT_COMMISSION_PAYMENT_TOPOLOGY, TAX_RESPONSIBILITY_VALUES, TAX_RESPONSIBILITY_LABEL, TAX_RESPONSIBILITY_NOTICE } = await import("@/lib/commission/payout-topology")
  const r = await loadPaymentTopologySetting(a.svc as never, a.actor.brokerageId)
  if (!r.ok) return { success: false, error: r.error }
  // WHO pays, in the ONE presenter's words for THIS tenant's shape (owner, 2026-11-11): a solo or team tenant never reads "the
  // brokerage pays". An unreadable tier resolves to the actor-neutral payer ("your account"), never to brokerage.
  const { resolveTenantPayer, tenantPayerWords } = await import("@/lib/errors")
  const words = tenantPayerWords(await resolveTenantPayer(a.svc as never, a.actor.brokerageId))
  const COMMISSION_PAYMENT_TOPOLOGY_LABEL = Object.fromEntries(COMMISSION_PAYMENT_TOPOLOGIES.map((t) => [t, commissionPaymentTopologyLabel(t, words)])) as Record<(typeof COMMISSION_PAYMENT_TOPOLOGIES)[number], string>
  const now = today()
  const inForce = r.setting.schedule.filter((e) => e.effective_from <= now).sort((x, y) => x.effective_from.localeCompare(y.effective_from)).pop() ?? null
  const { data: teams, error } = await a.svc.from("teams").select("id, name").eq("brokerage_id", a.actor.brokerageId)
  if (error) return { success: false, error: `teams_read_refused: ${error.message}` }
  const teamName = new Map(((teams ?? []) as Array<{ id: string; name: string | null }>).map((t): [string, string | null] => [t.id, t.name]))
  const topology = inForce?.topology ?? DEFAULT_COMMISSION_PAYMENT_TOPOLOGY
  return {
    success: true,
    current: { topology, label: COMMISSION_PAYMENT_TOPOLOGY_LABEL[topology], effectiveFrom: inForce?.effective_from ?? null, source: inForce ? "tenant_setting" : "platform_default" },
    options: COMMISSION_PAYMENT_TOPOLOGIES.map((value) => ({ value, label: COMMISSION_PAYMENT_TOPOLOGY_LABEL[value] })),
    teamOverrides: r.setting.team_overrides.map((o) => ({
      teamId: o.team_id, teamName: teamName.get(o.team_id) ?? null, label: COMMISSION_PAYMENT_TOPOLOGY_LABEL[o.topology],
      teamPaidAgentIds: o.team_paid_agent_ids, effectiveFrom: o.effective_from, agreementSignatureId: o.agreement_signature_id,
    })),
    teams: ((teams ?? []) as Array<{ id: string; name: string | null }>).map((t) => ({ id: t.id, name: t.name })),
    taxRecords: r.setting.tax_responsibility.map((t) => ({ teamId: t.team_id, teamName: teamName.get(t.team_id) ?? null, value: t.value, label: TAX_RESPONSIBILITY_LABEL[t.value], effectiveFrom: t.effective_from })),
    taxOptions: TAX_RESPONSIBILITY_VALUES.map((value) => ({ value, label: TAX_RESPONSIBILITY_LABEL[value] })),
    taxNotice: TAX_RESPONSIBILITY_NOTICE,
    findings: r.findings,
    canEdit: a.actor.financeAdmin,
    payerNoun: words.payer,
  }
}

/** A finance admin sets who pays commissions — for the whole brokerage, or for one team (optionally only named agents). */
export async function setCommissionPaymentTopologyAction(input: {
  topology: string
  effectiveFrom?: string | null
  teamId?: string | null
  teamPaidAgentIds?: string[] | null
  agreementSignatureId?: string | null
  reason?: string | null
}): Promise<ActionResult<{ policyVersionRecorded: boolean }>> {
  const a = await settlementActor()
  if (!a.ok) return { success: false, error: a.error }
  if (!a.actor.financeAdmin) return { success: false, error: "forbidden: only the brokerage's finance admins decide who pays commissions" }
  const { isCommissionPaymentTopology } = await import("@/lib/commission/payout-topology")
  const topology = input?.topology
  if (!isCommissionPaymentTopology(topology)) return { success: false, error: "topology_invalid" }
  if (input.teamId && !UUID.test(String(input.teamId))) return { success: false, error: "team_invalid" }
  if (input.agreementSignatureId && !UUID.test(String(input.agreementSignatureId))) return { success: false, error: "agreement_invalid" }
  const ids = Array.isArray(input.teamPaidAgentIds) ? input.teamPaidAgentIds.map(String) : null
  if (ids && ids.some((x) => !UUID.test(x))) return { success: false, error: "agent_invalid" }
  const { setPaymentTopology } = await import("@/lib/commission/settlement-ledger")
  const now = today()
  const target = input.teamId ? { kind: "team" as const, teamId: String(input.teamId) } : { kind: "tenant" as const }
  const r = await moneyPolicyWrite(a, target, { action: "finance.payment_topology.set", detail: { topology, team_id: input.teamId ?? null } }, () => setPaymentTopology(a.svc as never, { userId: a.actor.userId, brokerageId: a.actor.brokerageId }, {
    topology,
    effectiveFrom: String(input.effectiveFrom ?? "").trim() || now,
    today: now,
    team: input.teamId ? { teamId: String(input.teamId), teamPaidAgentIds: ids, agreementSignatureId: input.agreementSignatureId ? String(input.agreementSignatureId) : null } : null,
    reason: input.reason ?? null,
  }))
  if (!r.ok) return { success: false, error: r.error }
  revalidatePath("/dashboard/financials/payouts")
  return { success: true, policyVersionRecorded: r.policyVersionRecorded }
}

/** A finance admin RECORDS who issues a team's 1099 (brokerage / team / not recorded), effective from a date. A record, not a tax conclusion. */
export async function setCommissionTaxResponsibilityAction(input: { teamId: string; value: string; effectiveFrom?: string | null; reason?: string | null }): Promise<ActionResult<{ policyVersionRecorded: boolean }>> {
  if (!UUID.test(String(input?.teamId ?? ""))) return { success: false, error: "team_invalid" }
  const a = await settlementActor()
  if (!a.ok) return { success: false, error: a.error }
  if (!a.actor.financeAdmin) return { success: false, error: "forbidden: only the brokerage's finance admins record who issues the 1099" }
  const { TAX_RESPONSIBILITY_VALUES } = await import("@/lib/commission/payout-topology")
  const value = String(input.value ?? "")
  if (!(TAX_RESPONSIBILITY_VALUES as readonly string[]).includes(value)) return { success: false, error: "tax_responsibility_invalid" }
  const { setTeamTaxResponsibility } = await import("@/lib/commission/settlement-ledger")
  const r = await moneyPolicyWrite(a, { kind: "team", teamId: String(input.teamId) }, { action: "finance.tax_responsibility.set", detail: { value } }, () => setTeamTaxResponsibility(a.svc as never, { userId: a.actor.userId, brokerageId: a.actor.brokerageId }, {
    teamId: String(input.teamId), value: value as (typeof TAX_RESPONSIBILITY_VALUES)[number], effectiveFrom: String(input.effectiveFrom ?? "").trim() || today(), reason: input.reason ?? null,
  }))
  if (!r.ok) return { success: false, error: r.error }
  revalidatePath("/dashboard/financials/payouts")
  return { success: true, policyVersionRecorded: r.policyVersionRecorded }
}

/** What is owed, who must pay, and the status — scoped to the session's role, one page at a time, with the true total. */
export async function getCommissionSettlementViewAction(input?: { transactionId?: string | null; page?: number | null }): Promise<ActionResult<{
  rows: SettlementViewRow[]
  total: number
  page: number
  pageSize: number
  role: "brokerage" | "team_lead" | "agent"
}>> {
  const a = await settlementActor()
  if (!a.ok) return { success: false, error: a.error }
  const tx = input?.transactionId ? String(input.transactionId) : null
  if (tx && !UUID.test(tx)) return { success: false, error: "invalid_transaction" }
  const scope = await financeAgentScope(a)
  if (!scope.ok) return { success: false, error: scope.error }
  const { settlementViewFor } = await import("@/lib/commission/settlement-ledger")
  const r = await settlementViewFor(a.svc as never, a.actor, { today: today(), transactionId: tx, page: Number(input?.page ?? 0) || 0, financeAgentIds: scope.agentIds })
  if (!r.ok) return { success: false, error: r.error }
  return { success: true, rows: r.rows, total: r.total, page: r.page, pageSize: r.pageSize, role: a.actor.financeAdmin ? "brokerage" : a.actor.ledTeamIds.length ? "team_lead" : "agent" }
}

/** Record a payment made OUTSIDE the platform (ACH, check, payroll, wire) — attested by the payer, never a platform transfer. */
export async function recordCommissionSettlementPaymentAction(input: {
  transactionId: string
  edgeKey: string
  amountCents: number
  method: string
  paidOn: string
  reference?: string | null
  proofUrl?: string | null
  note?: string | null
}): Promise<ActionResult<{ paymentId: string; replayed: boolean; posted: number }>> {
  if (!UUID.test(String(input?.transactionId ?? ""))) return { success: false, error: "invalid_transaction" }
  const a = await settlementActor()
  if (!a.ok) return { success: false, error: a.error }
  const onDeal = await settlementActorOnDeal(a, input.transactionId)
  if (!onDeal.ok) return { success: false, error: onDeal.error }
  const { recordSettlementPayment } = await import("@/lib/commission/settlement-ledger")
  const r = await recordSettlementPayment(a.svc as never, onDeal.actor, {
    transactionId: input.transactionId, edgeKey: String(input.edgeKey ?? ""), amountCents: Number(input.amountCents), method: String(input.method ?? ""),
    paidOn: String(input.paidOn ?? ""), reference: input.reference ?? null, proofUrl: input.proofUrl ?? null, note: input.note ?? null, today: today(),
  })
  if (!r.ok) return { success: false, error: r.error }
  revalidatePath("/dashboard/financials/payouts")
  return { success: true, paymentId: r.paymentId, replayed: r.replayed, posted: r.posted.length }
}

/** Reverse a recorded payment (returned ACH, voided check): a new reversal row that restores what is owed — once. */
export async function reverseCommissionSettlementPaymentAction(input: { transactionId: string; paymentId: string; reason: string }): Promise<ActionResult<{ reversalId: string; findings: string[] }>> {
  if (!UUID.test(String(input?.transactionId ?? "")) || !UUID.test(String(input?.paymentId ?? ""))) return { success: false, error: "invalid_payment" }
  const a = await settlementActor()
  if (!a.ok) return { success: false, error: a.error }
  const onDeal = await settlementActorOnDeal(a, input.transactionId)
  if (!onDeal.ok) return { success: false, error: onDeal.error }
  const { reverseSettlementPayment } = await import("@/lib/commission/settlement-ledger")
  const r = await reverseSettlementPayment(a.svc as never, onDeal.actor, { transactionId: input.transactionId, paymentId: input.paymentId, reason: String(input.reason ?? ""), today: today() })
  if (!r.ok) return { success: false, error: r.error }
  revalidatePath("/dashboard/financials/payouts")
  return { success: true, reversalId: r.reversalId, findings: r.findings }
}

/** The payee (the agent, or the lead of the team paid) confirms the money arrived — attested → payee_confirmed. */
export async function confirmCommissionSettlementPaymentAction(input: { transactionId: string; paymentId: string }): Promise<ActionResult<Record<never, never>>> {
  if (!UUID.test(String(input?.transactionId ?? "")) || !UUID.test(String(input?.paymentId ?? ""))) return { success: false, error: "invalid_payment" }
  const a = await settlementActor()
  if (!a.ok) return { success: false, error: a.error }
  const { confirmSettlementPaymentReceived } = await import("@/lib/commission/settlement-ledger")
  const r = await confirmSettlementPaymentReceived(a.svc as never, a.actor, { transactionId: input.transactionId, paymentId: input.paymentId })
  if (!r.ok) return { success: false, error: r.error }
  return { success: true }
}
