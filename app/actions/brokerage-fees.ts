"use server"

/**
 * Brokerage Fee System — server actions.
 *
 * Brokers create fee TYPES (recurring or one-time) and assign them to all
 * agents, specific agents, a role, or a team. The system generates monthly
 * CHARGES (one per agent per fee type per period) which agents pay either
 * via autopay (Stripe) or manual mark-paid by the broker.
 *
 * NOTE: This is separate from agent commissions, which flow via CDA at
 * closing through title/closing-attorney — the brokerage charges agents
 * for tech, desk, and other shared costs here.
 */

import { createServiceClient } from "@/lib/supabase/service"
import { resolveActingContext, resolveWriteContextForTenant } from "@/lib/platform/acting-context"
import { isBrokerageFinanceAdmin } from "@/lib/auth/resolve-user-role"
import { assertOverseesAgentWork, resolveAgentWorkListScope, applyAgentWorkListScope } from "@/lib/auth/agent-work-oversight"

/** WAVE 159 (lane 159A4): a charge is marked paid or waived only by a seat whose reach covers the charged agent (the ONE rule —
 *  an office broker their office's agents, the owner the tenant). Read inside the session tenant first; a refused read refuses. */
async function requireChargeInReach(svc: ReturnType<typeof createServiceClient>, ctx: { userId: string; brokerageId: string; userType: string }, chargeId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data: charge, error } = await svc.from("agent_fee_charges").select("agent_id").eq("id", chargeId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The charge could not be read — nothing was changed" }
  if (!charge) return { ok: false, error: "Charge not found in your brokerage" }
  const reach = await assertOverseesAgentWork(svc, ctx, { agentId: (charge as { agent_id: string | null }).agent_id ?? null }, "charge")
  return reach.ok ? { ok: true } : { ok: false, error: reach.error }
}

/** WAVE 159 (lane 159F1, finding R2A-03): WHOSE fee schedule. A fee type charged to every agent (`all_agents`) or to a role is the
 *  WHOLE brokerage's money policy — the tenant owner's or finance's; one for a team, that team; one for named agents, those agents.
 *  The finance roster alone let an office broker of a multi-office tenant create (and switch on) an `all_agents` fee that the cron
 *  (lib/billing/brokerage-fee-charges.ts generatePeriodicCharges) then charged to EVERY office, and named agents were never checked
 *  against the tenant. Asked of the ONE money-policy rule (lib/auth/agent-work-oversight.ts assertMoneyPolicyReach) before any
 *  write. Fail closed: an unreadable fee or assignment refuses. */
async function requireFeePolicyReach(
  svc: ReturnType<typeof createServiceClient>,
  ctx: { userId: string; brokerageId: string; userType: string },
  fee: { appliesTo: string; teamId: string | null; agentIds: readonly string[] },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { assertMoneyPolicyReach } = await import("@/lib/auth/agent-work-oversight")
  const target = fee.appliesTo === "specific_agents"
    ? { kind: "agents" as const, agentIds: fee.agentIds }
    : fee.appliesTo === "team" && fee.teamId
      ? { kind: "team" as const, teamId: fee.teamId }
      : { kind: "tenant" as const }
  const r = await assertMoneyPolicyReach(svc as never, ctx, target)
  return r.ok ? { ok: true } : { ok: false, error: r.error }
}

const FEE_APPLIES_TO: readonly AppliesTo[] = ["all_agents", "specific_agents", "role", "team"]

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type FeeCadence = "monthly" | "quarterly" | "annual" | "per_transaction" | "one_time"
export type AppliesTo = "all_agents" | "specific_agents" | "role" | "team"
export type ChargeStatus = "open" | "paid" | "overdue" | "waived" | "disputed"

export interface FeeType {
  id: string
  brokerageId: string
  name: string
  description: string | null
  amount: number
  cadence: FeeCadence
  appliesTo: AppliesTo
  appliesToRole: string | null
  isActive: boolean
  startDate: string
  endDate: string | null
  createdAt: string
}

export interface AgentFeeCharge {
  id: string
  agentId: string
  agentName: string
  feeTypeId: string
  feeTypeName: string
  periodStart: string
  periodEnd: string | null
  amount: number
  /** ISO currency of `amount` (generatePeriodicCharges stamps it from the fee
   *  type). Was written on every charge and read by nobody, so both fee UIs
   *  hardcoded USD — a wrong number the moment a fee type carries anything else. */
  currency: string
  status: ChargeStatus
  dueDate: string | null
  paidAt: string | null
  paymentMethod: string | null
  /** Broker's waive reason (waiveCharge writes it). Written since the fee system
   *  shipped, displayed nowhere — a waived charge showed WITH NO WHY to either
   *  side of the money. */
  notes: string | null
}

// ---------------------------------------------------------------------------
// CREATE / UPDATE FEE TYPES (broker only)
// ---------------------------------------------------------------------------

interface CreateFeeTypeInput {
  name: string
  description?: string
  amount: number
  cadence: FeeCadence
  appliesTo: AppliesTo
  appliesToRole?: string
  appliesToTeam?: string
  startDate?: string
  endDate?: string
  agentIds?: string[]   // when appliesTo='specific_agents'
}

export async function createFeeType(input: CreateFeeTypeInput): Promise<{
  success: boolean
  feeTypeId?: string
  error?: string
}> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }
  if (!isBrokerRole(ctx.userType)) {
    return { success: false, error: "Only broker / admin / superadmin can create fees" }
  }
  if (!FEE_APPLIES_TO.includes(input?.appliesTo)) return { success: false, error: "Choose who the fee applies to: all agents, specific agents, a role or a team." }
  if (!(Number(input.amount) > 0) || !Number.isFinite(Number(input.amount))) return { success: false, error: "Amount must be positive" }
  if (input.appliesTo === "team" && !input.appliesToTeam) return { success: false, error: "Choose the team this fee applies to." }
  if (input.appliesTo === "specific_agents" && !(input.agentIds?.length)) return { success: false, error: "Choose the agents this fee applies to." }
  {
    const reach = await requireFeePolicyReach(createServiceClient(), { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, { appliesTo: input.appliesTo, teamId: input.appliesToTeam ?? null, agentIds: input.agentIds ?? [] })
    if (!reach.ok) return { success: false, error: reach.error }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async (): ReturnType<typeof createFeeType> => {
  const svc = createServiceClient()

  const { data: feeType, error } = await svc
    .from("brokerage_fee_types")
    .insert({
      brokerage_id: ctx.brokerageId,
      name: input.name,
      description: input.description ?? null,
      amount: input.amount,
      cadence: input.cadence,
      applies_to: input.appliesTo,
      applies_to_role: input.appliesToRole ?? null,
      applies_to_team: input.appliesToTeam ?? null,
      is_active: true,
      start_date: input.startDate ?? new Date().toISOString().slice(0, 10),
      end_date: input.endDate ?? null,
    })
    .select("id")
    .single()

  if (error || !feeType) {
    return { success: false, error: error?.message ?? "Failed to create fee" }
  }

  // Specific-agent assignments
  if (input.appliesTo === "specific_agents" && input.agentIds?.length) {
    const rows = input.agentIds.map((agentId) => ({
      fee_type_id: feeType.id,
      agent_id: agentId,
      brokerage_id: ctx.brokerageId,
      is_active: true,
    }))
    // The fee type landed; a refused assignment means the named agents are NOT
    // charged while this used to report success. Say so — the fee type exists and
    // the assignment can be retried from the fee's edit screen.
    const { error: assignErr } = await svc.from("agent_fee_assignments").insert(rows)
    if (assignErr) {
      return { success: false, feeTypeId: feeType.id, error: `Fee created, but assigning it to the selected agents was refused: ${assignErr.message}` }
    }
  }

  return { success: true, feeTypeId: feeType.id }
  }; return (await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "finance.fee_type.create", actor: { type: "user", userId: ctx.actorUserId }, subject: { type: "brokerage", id: ctx.brokerageId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>>
}

export async function toggleFeeType(params: {
  feeTypeId: string
  isActive: boolean
}): Promise<{ success: boolean; error?: string }> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !ctx.brokerageId || !isBrokerRole(ctx.userType)) {
    return { success: false, error: "Unauthorized" }
  }
  {
    // The fee as stored (inside the session tenant) decides whose policy this is — never the caller's description of it.
    const svc = createServiceClient()
    const { data: fee, error: feeErr } = await svc.from("brokerage_fee_types").select("id, applies_to, applies_to_team").eq("id", params.feeTypeId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (feeErr) return { success: false, error: "The fee could not be read — nothing was changed." }
    if (!fee) return { success: false, error: "Fee not found in your brokerage" }
    const f = fee as { applies_to: string | null; applies_to_team: string | null }
    let agentIds: string[] = []
    if (f.applies_to === "specific_agents") {
      const { data: asg, error: asgErr } = await svc.from("agent_fee_assignments").select("agent_id").eq("fee_type_id", params.feeTypeId).eq("brokerage_id", ctx.brokerageId)
      if (asgErr) return { success: false, error: "The fee's agents could not be read — nothing was changed." }
      agentIds = ((asg ?? []) as Array<{ agent_id: string | null }>).map((a) => String(a.agent_id ?? "")).filter(Boolean)
    }
    const reach = await requireFeePolicyReach(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, { appliesTo: String(f.applies_to ?? ""), teamId: f.applies_to_team ?? null, agentIds })
    if (!reach.ok) return { success: false, error: reach.error }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async (): ReturnType<typeof toggleFeeType> => {
  const svc = createServiceClient()
  const { data: written, error } = await svc
    .from("brokerage_fee_types")
    .update({ is_active: params.isActive })
    .eq("id", params.feeTypeId)
    .eq("brokerage_id", ctx.brokerageId!)
    .select("id")
  if (error) return { success: false, error: error.message }
  // CLAUDE.md §3: an UPDATE that matched nothing also resolves — counted, never reported as a change.
  return (written ?? []).length === 1 ? { success: true } : { success: false, error: "The fee was not changed — it is no longer in your brokerage." }
  }; return (await ledgerSessionAction({ brokerageId: ctx.brokerageId!, action: "finance.fee_type.toggle", actor: { type: "user", userId: ctx.actorUserId }, subject: { type: "brokerage_fee_type", id: params.feeTypeId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>>
}

// ---------------------------------------------------------------------------
// READ
// ---------------------------------------------------------------------------

export async function listFeeTypes(): Promise<FeeType[]> {
  const ctx = await resolveActingContext()
  if (!ctx.ok || !ctx.brokerageId) return []
  // The fee schedule is broker-level financial config — gate the read to the
  // same roles that create/toggle fees (createFeeType / setFeeTypeActive). This
  // uses the service client (RLS-bypassing), so a brokerage_id check alone let
  // any plain agent enumerate the whole fee structure.
  if (!isBrokerRole(ctx.userType)) return []

  const svc = createServiceClient()
  const { data } = await svc
    .from("brokerage_fee_types")
    .select("*")
    .eq("brokerage_id", ctx.brokerageId)
    .order("created_at", { ascending: false })

  return (data ?? []).map((r: any) => ({
    id: r.id,
    brokerageId: r.brokerage_id,
    name: r.name,
    description: r.description,
    amount: r.amount,
    cadence: r.cadence,
    appliesTo: r.applies_to,
    appliesToRole: r.applies_to_role,
    isActive: r.is_active,
    startDate: r.start_date,
    endDate: r.end_date,
    createdAt: r.created_at,
  }))
}

export async function getMyOpenCharges(): Promise<AgentFeeCharge[]> {
  const ctx = await resolveActingContext()
  if (!ctx.ok || !ctx.agentId) return []

  const svc = createServiceClient()
  const { data: charges } = await svc
    .from("agent_fee_charges")
    .select(`
      id, agent_id, fee_type_id, period_start, period_end,
      amount, currency, status, due_date, paid_at, payment_method, notes,
      brokerage_fee_types(name)
    `)
    .eq("agent_id", ctx.agentId)
    .order("period_start", { ascending: false })
    .limit(60)

  return (charges ?? []).map((c: any) => ({
    id: c.id,
    agentId: c.agent_id,
    agentName: "",
    feeTypeId: c.fee_type_id,
    feeTypeName: c.brokerage_fee_types?.name ?? "Fee",
    periodStart: c.period_start,
    periodEnd: c.period_end,
    amount: c.amount,
    currency: c.currency ?? "USD",
    status: c.status,
    dueDate: c.due_date,
    paidAt: c.paid_at,
    paymentMethod: c.payment_method,
    notes: c.notes ?? null,
  }))
}

export async function listBrokerageCharges(filter?: {
  status?: ChargeStatus
  agentId?: string
}): Promise<AgentFeeCharge[]> {
  const ctx = await resolveActingContext()
  if (!ctx.ok || !ctx.brokerageId || !isBrokerRole(ctx.userType)) return []

  const svc = createServiceClient()
  // WAVE 159 (lane 159A4, reach audit; Q33 "books tenant-wide to the owner, office-filtered for the office broker"): the finance
  // roster is a list of user types, not a reach — an office-1 broker listed every office's agents' charges. The ONE list scope
  // (lib/auth/agent-work-oversight.ts) filters the query; a refused scope read refuses the list.
  const ls = await resolveAgentWorkListScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType })
  if (!ls.ok) return []
  let q = applyAgentWorkListScope(svc
    .from("agent_fee_charges")
    .select(`
      id, agent_id, fee_type_id, period_start, period_end,
      amount, currency, status, due_date, paid_at, payment_method, notes,
      brokerage_fee_types(name)
    `)
    .eq("brokerage_id", ctx.brokerageId), ls.scope, { agent: "agent_id" })

  if (filter?.status) q = q.eq("status", filter.status)
  if (filter?.agentId) q = q.eq("agent_id", filter.agentId)

  const { data: charges } = await q.order("period_start", { ascending: false }).limit(500)

  // Hydrate agent names
  const agentIds = Array.from(new Set((charges ?? []).map((c) => c.agent_id)))
  const { data: agents } = agentIds.length
    ? await svc
        .from("agents")
        .select("id, user_id")
        .in("id", agentIds)
    : { data: [] as any[] }

  const userIds = (agents ?? []).map((a) => a.user_id)
  const { data: users } = userIds.length
    ? await svc.from("users").select("id, first_name, last_name").in("id", userIds)
    : { data: [] as any[] }

  const agentNameById = new Map<string, string>()
  for (const a of agents ?? []) {
    const u = (users ?? []).find((x) => x.id === a.user_id)
    agentNameById.set(a.id, [u?.first_name, u?.last_name].filter(Boolean).join(" ") || "Unknown")
  }

  return (charges ?? []).map((c: any) => ({
    id: c.id,
    agentId: c.agent_id,
    agentName: agentNameById.get(c.agent_id) ?? "Unknown",
    feeTypeId: c.fee_type_id,
    feeTypeName: c.brokerage_fee_types?.name ?? "Fee",
    periodStart: c.period_start,
    periodEnd: c.period_end,
    amount: c.amount,
    currency: c.currency ?? "USD",
    status: c.status,
    dueDate: c.due_date,
    paidAt: c.paid_at,
    paymentMethod: c.payment_method,
    notes: c.notes ?? null,
  }))
}

// ---------------------------------------------------------------------------
// MARK PAID / WAIVE (broker action)
// ---------------------------------------------------------------------------

export async function markChargePaid(params: {
  chargeId: string
  paymentMethod?: string
}): Promise<{ success: boolean; error?: string }> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !isBrokerRole(ctx.userType)) {
    return { success: false, error: "Unauthorized" }
  }
  {
    const inReach = await requireChargeInReach(createServiceClient(), { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, params.chargeId)
    if (!inReach.ok) return { success: false, error: inReach.error }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async (): ReturnType<typeof markChargePaid> => {
  const svc = createServiceClient()
  const { error } = await svc
    .from("agent_fee_charges")
    .update({
      status: "paid",
      paid_at: new Date().toISOString(),
      payment_method: params.paymentMethod ?? "manual",
    })
    .eq("id", params.chargeId)
    .eq("brokerage_id", ctx.brokerageId!)
  return error ? { success: false, error: error.message } : { success: true }
  }; return (await ledgerSessionAction({ brokerageId: ctx.brokerageId!, action: "finance.fee_charge.mark_paid", actor: { type: "user", userId: ctx.actorUserId }, subject: { type: "agent_fee_charge", id: params.chargeId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>>
}

export async function waiveCharge(params: {
  chargeId: string
  reason?: string
}): Promise<{ success: boolean; error?: string }> {
  const ctx = await resolveWriteContextForTenant()
  if (!ctx.ok || !isBrokerRole(ctx.userType)) {
    return { success: false, error: "Unauthorized" }
  }
  {
    const inReach = await requireChargeInReach(createServiceClient(), { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, params.chargeId)
    if (!inReach.ok) return { success: false, error: inReach.error }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async (): ReturnType<typeof waiveCharge> => {
  const svc = createServiceClient()
  const { error } = await svc
    .from("agent_fee_charges")
    .update({
      status: "waived",
      notes: params.reason ?? "Waived by broker",
    })
    .eq("id", params.chargeId)
    .eq("brokerage_id", ctx.brokerageId!)
  return error ? { success: false, error: error.message } : { success: true }
  }; return (await ledgerSessionAction({ brokerageId: ctx.brokerageId!, action: "finance.fee_charge.waive", actor: { type: "user", userId: ctx.actorUserId }, subject: { type: "agent_fee_charge", id: params.chargeId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>>
}

// ---------------------------------------------------------------------------
// GENERATE CHARGES — called by a cron each cadence period
// ---------------------------------------------------------------------------

// TOMBSTONE (wave 154 — security, coverage-ledger finding 154A3 request 4): generatePeriodicCharges lived HERE, exported from a
// "use server" file. Every export of such a file is a public HTTP endpoint (CLAUDE.md §4), and this one took no session, ran a
// SERVICE client and wrote fee charges for EVERY tenant — anyone could post to it. Its body, with the four helpers only it
// used (computePeriodStart, computePeriodEnd, computeDueDate, resolveAgentsForFeeType), moved unchanged to the server-only
// module. SURVIVOR: lib/billing/brokerage-fee-charges.ts generatePeriodicCharges — its ONE caller is the cron route
// app/api/cron/generate-brokerage-fee-charges/route.ts, behind verifyCronAuth.

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

// BROKERAGE-WIDE MONEY (m472). The fee schedule IS the brokerage charging its
// agents, and brokerage_fee_types / agent_fee_assignments / agent_fee_charges are
// all FINANCE tables under public.is_brokerage_finance_admin(). This function is
// kept as the local NAME its six call sites already read, but its ANSWER now
// comes from the ONE shared roster instead of a literal written here — so the app
// and RLS cannot disagree, which matters because these paths write through the
// SERVICE client and have no RLS backstop.
//
// The old literal refused broker_owner — the person who owns the brokerage could
// not set their own brokerage's fees. The shared roster admits them. It carries
// 'broker_admin' forward as an input spelling and drops 'superadmin', which is
// MEASURED dead as a user_type (zero live rows; the platform's one superadmin is
// user_type='admin' with platform_role='superadmin', admitted through 'admin').
function isBrokerRole(t?: string | null) {
  return isBrokerageFinanceAdmin({ user_type: t })
}
