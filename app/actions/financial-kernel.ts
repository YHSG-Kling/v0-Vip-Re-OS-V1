// app/actions/financial-kernel.ts
// Thin "use server" wrapper for kernel financial commands.
// Resolves actor context (userId → agentId → brokerageId) and delegates to kernel.
// No DB logic here — pure delegation.
// app/actions/financial-kernel.ts
// Thin "use server" wrapper for kernel financial commands.
// Resolves actor context (userId → agentId → brokerageId) and delegates to kernel.
// No DB logic here — pure delegation.

"use server"

import { createClient } from "@/lib/supabase/server"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { isBrokerageFinanceAdmin, resolveTenantPrincipalTeamLead } from "@/lib/auth/resolve-user-role"
import {
  loadFinancialWorkspace,
  loadAgentFinancialSummary,
  loadAgentFinancialDashboardSummary,
  loadAgentProfitLossSummary,
  loadBrokerageFinancialSummary,
  loadCommissionQueue,
  loadCommissionDistributions,
  recalculateCommissionState,
  markCommissionApproved,
  markCommissionPaid,
  initiateCommissionPayout,
  attestCommissionReceived,
  reconcileCommissionPayment,
  type InitiateCommissionPayoutInput,
  type AttestCommissionReceivedInput,
  type ReconcileCommissionPaymentInput,
  markCommissionDisputed,
  resolveCommissionDispute,
  exportFinancialReport,
  emailFinancialReport,
  createCommissionRecord,
  correctCommissionDistribution,
  voidCommissionDistribution,
  approveResidualEntry,
  assertBooksReach,
  resolveBooksListScope,
  type CreateCommissionRecordInput,
  type FinancialActorContext,
  type LoadAgentFinancialSummaryInput,
  type LoadBrokerageFinancialSummaryInput,
  type LoadCommissionQueueInput,
  type LoadCommissionDistributionsInput,
  type RecalculateCommissionStateInput,
  type MarkCommissionApprovedInput,
  type MarkCommissionPaidInput,
  type ExportFinancialReportInput,
  type EmailFinancialReportInput,
  type KernelFinancialResult,
  type AgentFinancialSummary,
  type AgentProfitLossSummary,
  type AgentFinancialDashboardSummary,
} from "@/lib/kernel/financial"

// Get actor context for all commands
async function getFinancialActorContext(): Promise<FinancialActorContext> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) throw new Error("Not authenticated")

  const { agentId, brokerageId, role } = await getAgentContext()

  if (!brokerageId) throw new Error("Missing brokerage context")

  // m526 — THE TIER-CONDITIONED PRINCIPAL FACT, RESOLVED ONCE PER ACTION.
  //
  // Owner ruling: on TEAM/SOLO tier the tenant's money IS the team's money and
  // its lead keeps its books; on BROKERAGE tier that same person is one of
  // several leads in a larger office and m472/m473 stand. The kernel's eight
  // money gates run on the SERVICE client (RLS bypassed) and are sync, so the
  // fact is resolved HERE — once, from the SESSION's own ids, never from a
  // request body (CLAUDE.md §4) — and carried on the context.
  //
  // FAILS CLOSED: `resolveTenantPrincipalTeamLead` returns ok:false when the
  // teams or plan_tier read was REFUSED (supabase-js resolves refusals, §3), and
  // this THROWS rather than degrading — every caller of this builder already
  // treats a throw as "no context, refuse". It does not fall back to `false`,
  // because "we could not check" and "checked, and no" must not be the same
  // value; and it does not fall back to `true` for the obvious reason.
  const principal = await resolveTenantPrincipalTeamLead(supabase, user.id, brokerageId)
  if (!principal.ok) throw new Error(principal.reason)

  return {
    userId: user.id,
    agentId,
    brokerageId,
    userType: (role ?? "agent") as "agent" | "team_lead" | "broker" | "admin" | "superadmin",
    isTenantPrincipal: principal.isPrincipal,
  }
}

type FinancialContextResolution =
  | { success: true; ctx: FinancialActorContext }
  | { success: false; error: string; ctx?: undefined }

/**
 * 🚨 THE TENANT OVERRIDE IS REMOVED.
 *
 * This used to read:
 *
 *     brokerageId: brokerageId ?? ctx.brokerageId
 *
 * i.e. a **caller-supplied brokerage id silently replaced the session's own**. Its two
 * consumers — `loadAgentFinancialDashboardSummaryAction` and
 * `loadAgentProfitLossSummaryAction` — are `"use server"` exports taking
 * `{ agentId, brokerageId? }` straight from the client, so any authenticated user could name
 * another brokerage and have the kernel's one tenant filter
 * (`loadAgentFinancialSummary`'s `.eq("brokerage_id", ctx.brokerageId)`) resolve in their
 * favour. The session's brokerage is now the only brokerage. `brokerageId` is accepted and
 * ignored (house pattern) — every call site already passes the caller's own.
 */
async function resolveFinancialContext(
  _brokerageId?: string
): Promise<FinancialContextResolution> {
  try {
    const ctx = await getFinancialActorContext()
    return { success: true, ctx }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

/**
 * 🚨 SECOND HALF OF THE SAME HOLE — the `agentId` was never checked either.
 *
 * `lib/kernel/financial.ts:loadAgentFinancialDashboardSummary` fans out **eight** queries on
 * the SERVICE client (RLS bypassed) and six of them filter on `agent_id` ALONE, with no
 * brokerage anchor: `business_expenses` (amount, description, **receipt_url**),
 * `agent_commissions` (gross, net, split %), `commission_distributions`,
 * `agent_commission_profiles`, and the whole `agents` row. So removing the brokerage override
 * above is necessary but NOT sufficient — the agent id itself is the key, and it was
 * unvalidated.
 *
 * This gate answers both questions the endpoint needs: is that agent in MY brokerage, and am
 * I allowed to look at their money at all. An agent may read their own; a broker / admin /
 * superadmin may read anyone's in their brokerage; nobody reads across brokerages.
 *
 * `error` is destructured — supabase-js RESOLVES a refused query, and a gate that reads a
 * refusal as "no such agent" must fail CLOSED, which it does.
 */
async function authorizeAgentScope(
  ctx: FinancialActorContext,
  agentId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!agentId) return { ok: false, error: "Missing agent id" }

  // Self is always allowed. agents.id and users.id are DISJOINT id spaces — this compares
  // agents.id to agents.id (ctx.agentId), never to ctx.userId.
  const isSelf = !!ctx.agentId && ctx.agentId === agentId
  // BROKERAGE-WIDE MONEY (m472): the ONE finance roster, which excludes
  // team_lead by the owner's ruling and admits broker_owner — the person who
  // OWNS the brokerage, whom the old literal silently refused.
  //
  // ...plus m526's tier-conditioned principal: on a TEAM/SOLO-tier tenant the
  // lead IS the tenant, so "any agent in my brokerage" is the right scope for
  // them — and on BROKERAGE tier `isTenantPrincipal` is false and this reverts
  // to exactly the roster above. The brokerage pin below still applies to them
  // like everyone else, so this never reaches across tenants.
  const isBrokerLevel = isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })
  if (!isSelf && !isBrokerLevel) {
    return { ok: false, error: "Forbidden — you may only view your own financials" }
  }
  // WAVE 159 (lane 159A1 — reach audit rows 4–6, Q33): the finance roster is a list of user types, not a reach. Another
  // agent's money is read only when that agent is inside this seat's reach — the tenant owner tenant-wide, an office broker
  // their offices (assertBooksReach, the one reach rule; an agents id outside the session tenant refuses there).
  if (!isSelf) {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const reach = await assertBooksReach(createServiceClient(), ctx, { agentId }, "agent's financials")
    if (!reach.ok) return { ok: false, error: reach.error }
  }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from("agents")
    .select("brokerage_id")
    .eq("id", agentId)
    .maybeSingle()
  if (error) return { ok: false, error: "Could not verify the agent" }
  if (!data || data.brokerage_id !== ctx.brokerageId) {
    return { ok: false, error: "Forbidden" }
  }
  return { ok: true }
}

// ─── EXPORTED SERVER ACTIONS ──────────────────────────────────────────────────────

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * WAVE 98 — correct a POSTED commission entry by writing a reversal / adjustment row (never
 * editing the paid one — m689). The tenant and the actor come from the SESSION
 * (getFinancialActorContext throws → refused); the finance-admin gate is the kernel's
 * (lib/kernel/financial.ts correctCommissionDistribution). Only the entry id, the kind, the
 * corrected amount and the reason come from the caller. UI: the "Correct entry" dialog on the
 * CDA Commission Breakdown (app/dashboard/transactions/[id]/cda/cda-workflow-client.tsx).
 */
export async function correctCommissionDistributionAction(input: {
  distributionId: string
  kind: "reversal" | "adjustment"
  correctedAmount?: number | null
  reason: string
}) {
  try {
    if (!input || typeof input.distributionId !== "string" || !UUID_SHAPE.test(input.distributionId)) {
      return { success: false, error: "Invalid entry id" }
    }
    if (input.kind !== "reversal" && input.kind !== "adjustment") return { success: false, error: "Invalid correction kind" }
    const ctx = await getFinancialActorContext()
    return await correctCommissionDistribution({
      ctx,
      distributionId: input.distributionId,
      kind: input.kind,
      correctedAmount: typeof input.correctedAmount === "number" ? input.correctedAmount : null,
      reason: String(input.reason ?? ""),
    })
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * WAVE 105 (lane 105E, owner ruling 1) — VOID an UNPAID commission entry on the same correction screen.
 * The tenant and the actor come from the SESSION (getFinancialActorContext — the session's own
 * brokerage, never a body value; a throw → refused), the finance-admin gate is the kernel's
 * (lib/kernel/financial.ts voidCommissionDistribution, BROKERAGE_FINANCE_ADMIN_USER_TYPES via
 * isBrokerageFinanceAdmin, checked BEFORE the service client is built). Only the entry id and the
 * reason come from the caller. A PAID entry is refused there ("paid distributions are corrected
 * through reversal/adjustment"). UI: the "Void entry" dialog beside "Correct entry" on the CDA
 * Commission Breakdown (app/dashboard/transactions/[id]/cda/correct-entry-dialog.tsx VoidEntryDialog).
 */
export async function voidCommissionDistributionAction(input: { distributionId: string; reason: string }) {
  try {
    if (!input || typeof input.distributionId !== "string" || !UUID_SHAPE.test(input.distributionId)) {
      return { success: false, error: "Invalid entry id" }
    }
    const ctx = await getFinancialActorContext()
    return await voidCommissionDistribution({ ctx, distributionId: input.distributionId, reason: String(input.reason ?? "") })
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * WAVE 107 (lane 107A) — the FINANCE MANAGER REVIEW of a residual ledger entry (owner: "… → Residual ledger
 * entry → Finance Manager review"). Tenant + actor from the SESSION (getFinancialActorContext); the
 * finance-admin gate is the kernel's (lib/kernel/financial.ts approveResidualEntry — isBrokerageFinanceAdmin).
 * Only the entry id comes from the caller. Rejection is the existing Void. UI: "Approve residual" beside
 * "Void entry" on the CDA Commission Breakdown (app/dashboard/transactions/[id]/cda/correct-entry-dialog.tsx).
 */
export async function approveResidualEntryAction(input: { distributionId: string }) {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  try {
    if (!input || typeof input.distributionId !== "string" || !UUID_SHAPE.test(input.distributionId)) {
      return { success: false, error: "Invalid entry id" }
    }
    const ctx = await getFinancialActorContext()
    return await approveResidualEntry({ ctx, distributionId: input.distributionId })
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function loadFinancialWorkspaceAction() {
  try {
    const ctx = await getFinancialActorContext()
    return await loadFinancialWorkspace({ ctx })
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/**
 * Kernel-canonical MTD/YTD GCI, agent net, transaction count and cap progress for one agent.
 * Same `authorizeAgentScope` gate as the dashboard/P&L actions — it takes an `agentId` from
 * the caller, so without it any authenticated user could name any agent.
 */
export async function loadAgentFinancialSummaryAction(
  input: Omit<LoadAgentFinancialSummaryInput, "ctx">
): Promise<KernelFinancialResult<AgentFinancialSummary>> {
  try {
    const ctx = await getFinancialActorContext()
    const scope = await authorizeAgentScope(ctx, input.agentId)
    if (!scope.ok) return { success: false, error: scope.error }
    return await loadAgentFinancialSummary({ ...input, ctx })
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

export async function loadAgentFinancialDashboardSummaryAction(params: {
  agentId: string
  brokerageId?: string
}): Promise<KernelFinancialResult<AgentFinancialDashboardSummary>> {
  const ctx = await resolveFinancialContext(params.brokerageId)

  if (!ctx.success || !ctx.ctx) {
    return {
      success: false,
      error: ctx.error || "Failed to resolve financial context",
    }
  }

  const scope = await authorizeAgentScope(ctx.ctx, params.agentId)
  if (!scope.ok) return { success: false, error: scope.error }

  return await loadAgentFinancialDashboardSummary({
    ctx: ctx.ctx,
    agentId: params.agentId,
    periodType: "ytd",
  })
}

export async function loadAgentProfitLossSummaryAction(params: {
  agentId: string
  brokerageId?: string
}): Promise<KernelFinancialResult<AgentProfitLossSummary>> {
  const ctx = await resolveFinancialContext(params.brokerageId)

  if (!ctx.success || !ctx.ctx) {
    return {
      success: false,
      error: ctx.error || "Failed to resolve financial context",
    }
  }

  const scope = await authorizeAgentScope(ctx.ctx, params.agentId)
  if (!scope.ok) return { success: false, error: scope.error }

  return await loadAgentProfitLossSummary({
    ctx: ctx.ctx,
    agentId: params.agentId,
    periodType: "ytd",
  })
}

export async function loadBrokerageFinancialSummaryAction(
  input: Omit<LoadBrokerageFinancialSummaryInput, "ctx">
) {
  try {
    const ctx = await getFinancialActorContext()
    // TENANT OVERRIDE REMOVED (§4) — same shape as markCommissionPaidAction below:
    // a client-supplied brokerageId forwarded unchanged into a SERVICE-role query
    // would let any authenticated finance user read another brokerage's books.
    return await loadBrokerageFinancialSummary({ ...input, brokerageId: ctx.brokerageId, ctx })
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

export async function loadCommissionQueueAction(
  input: Omit<LoadCommissionQueueInput, "ctx">
) {
  try {
    const ctx = await getFinancialActorContext()
    // TENANT OVERRIDE REMOVED (§4) — see loadBrokerageFinancialSummaryAction above.
    return await loadCommissionQueue({ ...input, brokerageId: ctx.brokerageId, ctx })
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

export async function loadCommissionDistributionsAction(
  input: Omit<LoadCommissionDistributionsInput, "ctx">
) {
  try {
    const ctx = await getFinancialActorContext()
    // TENANT OVERRIDE REMOVED (§4) — see loadBrokerageFinancialSummaryAction above.
    return await loadCommissionDistributions({ ...input, brokerageId: ctx.brokerageId, ctx })
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

export async function recalculateCommissionStateAction(
  input: Omit<RecalculateCommissionStateInput, "ctx">
) {
  try {
    const ctx = await getFinancialActorContext()
    // TENANT OVERRIDE REMOVED (§4) — see loadBrokerageFinancialSummaryAction above.
    return await recalculateCommissionState({ ...input, brokerageId: ctx.brokerageId, ctx })
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/**
 * Broker approval of a commission: pending → approved, the step the kernel REQUIRES
 * before markCommissionPaid will disburse (COMMISSION_STATUS_TRANSITIONS rejects
 * pending → paid outright). approvedBy IS the authenticated caller (lane MN2: a body value is ignored) — the
 * approver on a money record is who the session says it is, never a value the client
 * chose. (It was overridable from the body; that let a caller record another seat — a
 * machine's included — as the approver, so the field is now accepted and ignored. A
 * server-side caller that attributes an approval calls the kernel's markCommissionApproved.)
 */
export async function markCommissionApprovedAction(
  input: Omit<MarkCommissionApprovedInput, "ctx" | "approvedBy"> & { approvedBy?: string }
) {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  try {
    const ctx = await getFinancialActorContext()
    // TENANT OVERRIDE REMOVED (same hole as resolveFinancialContext above, §4): a
    // client-supplied brokerageId on a money-status-transition action, forwarded
    // unchanged into the kernel's SERVICE-role `.eq("brokerage_id", brokerageId)`
    // filter, let any authenticated finance admin approve a commission belonging
    // to a brokerage they merely knew the id of. House pattern: accepted and
    // ignored — the session's brokerage is the only brokerage.
    // The APPROVER is the session's seat, too (wave 159 Dec 23 round B, lane MN2 — P2-3): a body-supplied approvedBy recorded
    // someone else — a machine seat included — as the person who approved, past the door check above. Accepted and ignored.
    return await markCommissionApproved({ ...input, brokerageId: ctx.brokerageId, approvedBy: ctx.userId, ctx })
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

export async function markCommissionPaidAction(
  input: Omit<MarkCommissionPaidInput, "ctx">
) {
  try {
    const ctx = await getFinancialActorContext()
    // TENANT OVERRIDE REMOVED (§4 — same IDOR shape as resolveFinancialContext's
    // comment above): input.brokerageId used to flow straight through to
    // markCommissionPaid's `.eq("brokerage_id", brokerageId)` lookup AND its
    // lifecycle_events insert, both on the service client (RLS bypassed). A
    // caller who knew (or enumerated) another brokerage's id and one of its
    // commissionIds could mark THAT brokerage's commission paid — real money,
    // real audit trail, wrong tenant. The session's brokerage is the only one
    // this action will ever act against.
    return await markCommissionPaid({ ...input, brokerageId: ctx.brokerageId, ctx })
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

// ── THE PAYMENT STATES AFTER APPROVAL (wave 142, lane 142C) — session tenant only (§4), same shape
// as markCommissionPaidAction: a body-supplied brokerageId is accepted and ignored.

/** The brokerage issued the payout instruction (check cut / direct deposit submitted) on an approved commission. */
export async function initiateCommissionPayoutAction(input: Omit<InitiateCommissionPayoutInput, "ctx" | "brokerageId"> & { brokerageId?: string }) {
  try {
    const ctx = await getFinancialActorContext()
    return await initiateCommissionPayout({ ...input, brokerageId: ctx.brokerageId, ctx })
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/** The agent's receipt attestation (amount, date, payer, method, reference, evidence) on a paid commission. */
export async function attestCommissionReceivedAction(input: Omit<AttestCommissionReceivedInput, "ctx" | "brokerageId"> & { brokerageId?: string }) {
  try {
    const ctx = await getFinancialActorContext()
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {
    return await attestCommissionReceived({ ...input, brokerageId: ctx.brokerageId, ctx })
    }; return (await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "finance.commission.attest_received", actor: { type: "user", userId: ctx.userId }, subject: { type: "agent_commission", id: input.commissionId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>> | { success: false; error: string }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/** A finance admin reconciles a paid commission against the connected accounting integration or a statement reference. */
export async function reconcileCommissionPaymentAction(input: Omit<ReconcileCommissionPaymentInput, "ctx" | "brokerageId"> & { brokerageId?: string }) {
  try {
    const ctx = await getFinancialActorContext()
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {
    return await reconcileCommissionPayment({ ...input, brokerageId: ctx.brokerageId, ctx })
    }; return (await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "finance.commission.reconcile_payment", actor: { type: "user", userId: ctx.userId }, subject: { type: "agent_commission", id: input.commissionId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>> | { success: false; error: string }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/** The agent (or a broker on their behalf) disputes a commission they believe is wrong. */
export async function fileCommissionDisputeAction(input: { commissionId: string; brokerageId: string; reason: string }) {
  try {
    const ctx = await getFinancialActorContext()
    // TENANT OVERRIDE REMOVED (§4) — same shape as markCommissionPaidAction above.
    return await markCommissionDisputed({ ctx, commissionId: input.commissionId, brokerageId: ctx.brokerageId, reason: input.reason })
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/** A broker resolves a disputed commission: uphold/correct → approved, or reopen → pending. */
export async function resolveCommissionDisputeAction(input: { commissionId: string; brokerageId: string; resolution: "upheld" | "corrected" | "reopened"; notes?: string }) {
  try {
    const ctx = await getFinancialActorContext()
    // TENANT OVERRIDE REMOVED (§4) — same shape as markCommissionPaidAction above.
    return await resolveCommissionDispute({ ctx, commissionId: input.commissionId, brokerageId: ctx.brokerageId, resolution: input.resolution, notes: input.notes })
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/** The agent's own commissions they can dispute (pending/approved) or that are already disputed. */
export async function loadMyDisputableCommissionsAction() {
  try {
    const ctx = await getFinancialActorContext()
    if (!ctx.agentId) return { success: false as const, error: "no_agent_context" }
    const { createServiceClient } = await import("@/lib/supabase/service")
    const svc = createServiceClient()
    const { data, error } = await svc
      .from("agent_commissions")
      .select("id, transaction_id, gross_commission, agent_commission, agent_split_percent, status, close_date, dispute_reason, dispute_resolution, dispute_resolved_at")
      .eq("brokerage_id", ctx.brokerageId)
      .eq("agent_id", ctx.agentId)
      .in("status", ["pending", "approved", "disputed"])
      .order("close_date", { ascending: false, nullsFirst: false })
      .limit(50)
    if (error) return { success: false as const, error: error.message }
    return { success: true as const, brokerageId: ctx.brokerageId, commissions: data ?? [] }
  } catch (error) {
    return { success: false as const, error: String(error) }
  }
}

/** Broker dispute queue — the disputed agent_commissions awaiting resolution. */
export async function loadCommissionDisputesAction() {
  try {
    const ctx = await getFinancialActorContext()
    if (!isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
      return { success: false as const, error: "forbidden" }
    }
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { applyAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
    const svc = createServiceClient()
    // WAVE 159 (lane 159A1 — reach audit row 14, Q33): the queue is the seat's reach of the books — an office broker resolves
    // their offices' disputes, the tenant owner every office's — never every dispute of the tenant by user type alone.
    const reach = await resolveBooksListScope(svc, ctx)
    if (!reach.ok) return { success: false as const, error: reach.error }
    const { data, error } = await applyAgentWorkListScope(svc
      .from("agent_commissions")
      .select("id, agent_id, transaction_id, gross_commission, agent_commission, agent_split_percent, status, dispute_reason, disputed_at, disputed_by"), reach.scope, { agent: "agent_id" })
      .eq("status", "disputed")
      .order("disputed_at", { ascending: true })
      .limit(100)
    if (error) return { success: false as const, error: error.message }
    return { success: true as const, disputes: data ?? [] }
  } catch (error) {
    return { success: false as const, error: String(error) }
  }
}

/**
 * Record that the brokerage RECEIVED the commission deposit at closing — the ledger's money-tracking
 * step between close and disbursement (close freezes the amount; the deposit is the money arriving;
 * disbursement pays the agent). Broker-gated; stamps deposit_received_at on the transaction's ledger.
 */
export async function recordCommissionDepositReceivedAction(
  input: { transactionId: string }
) {
  try {
    const ctx = await getFinancialActorContext()
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {
    if (!isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
      return { success: false as const, error: "Insufficient permissions to record a deposit" }
    }
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { recordCommissionDepositReceived } = await import("@/lib/commission/reconcile-tracking")
    const svc = createServiceClient()
    // WAVE 159 (lane 159A1 — reach audit row 15, Q33): the deal must be this tenant's, and its agent inside this seat's reach
    // (the primary agent — the placement the deal desk and loadDealWorkAccess use), before the ledger is stamped.
    const { data: deal, error: dealErr } = await svc.from("transactions").select("id, agent_id").eq("id", input.transactionId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (dealErr) return { success: false as const, error: "The deal could not be read — nothing was recorded." }
    if (!deal) return { success: false as const, error: "That deal is not in your brokerage." }
    const reach = await assertBooksReach(svc, ctx, { pinned: true, agentId: (deal as { agent_id?: string | null }).agent_id ?? null }, "deal", { act: "deal" })
    if (!reach.ok) return { success: false as const, error: reach.error }
    const res = await recordCommissionDepositReceived(svc, {
      transactionId: input.transactionId,
      brokerageId: ctx.brokerageId,
      actorUserId: ctx.userId,
    })
    return { success: true as const, stamped: res.stamped }
    }; return (await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "finance.commission_deposit.record_received", actor: { type: "user", userId: ctx.userId }, subject: { type: "transaction", id: input.transactionId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>> | { success: false; error: string }
  } catch (error) {
    return { success: false as const, error: String(error) }
  }
}

/**
 * WAVE 159 (lane Y3, G159-N09) — attest that a CLOSED deal genuinely carried NO commission. The seat and the tenant are the
 * SESSION's (getFinancialActorContext; a body brokerage id is not even accepted). The kernel decides everything else
 * (lib/finance/commission-leak-reaper.ts attestZeroFeeClose): only the brokerage's finance admin, never the compliance officer,
 * never an agent on the deal (no self-approval), against executed evidence on THIS deal, with a written statement. A refused
 * attempt is still a ledger receipt (ledgerSessionAction settles the refusal), so who tried is on the record.
 */
export async function attestZeroFeeCloseAction(input: { transactionId: string; evidence: Array<{ kind: string; id: string }>; statement: string }) {
  try {
    const ctx = await getFinancialActorContext()
    if (!UUID_SHAPE.test(String(input?.transactionId ?? ""))) return { success: false as const, error: "Choose the closed deal to attest." }
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const act = async () => {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const { attestZeroFeeClose } = await import("@/lib/finance/commission-leak-reaper")
      const r = await attestZeroFeeClose(createServiceClient(), {
        actor: { userId: ctx.userId, agentId: ctx.agentId ?? null, brokerageId: ctx.brokerageId, userType: String(ctx.userType), isTenantPrincipal: ctx.isTenantPrincipal ?? null },
        transactionId: input.transactionId,
        evidence: (Array.isArray(input.evidence) ? input.evidence : []) as never,
        statement: String(input.statement ?? ""),
      })
      if (!r.ok) return { success: false as const, error: r.error }
      return { success: true as const, attestationId: r.attestationId, label: r.verdict.label, findings: r.verdict.findings.map((f) => f.sentence) }
    }
    return (await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "finance.commission_zero_fee.submit", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null }, subject: { type: "transaction", id: input.transactionId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>> | { success: false; error: string }
  } catch (error) {
    return { success: false as const, error: String(error) }
  }
}

/**
 * WAVE 159 (lane Y3, G159-N08) — where a closed deal's commission stands: reconciled, zero fee attested, or CLOSED — PAYOUT
 * REVIEW with every finding in plain English and each payable's state. Read-only (it records nothing). Reach: the deal's own
 * agent, or a seat whose books reach covers the deal's agent (the finance admin; the compliance officer reads). No amount is
 * returned — the agent sees their own figures on the earnings ledger, never here.
 * With NO deal named it is the payout review QUEUE (the payouts page's panel): the open exceptions, each with its findings,
 * deadline, task and — where the only problem is a zero commission — the deal's approved documents for the attestation form.
 * Who keeps the books is the finance tier (isBrokerageFinanceAdmin, from the session), checked before the service client is
 * built. WHOSE books is the seat's reach (PR #52 review, 2026-12-12: an office broker read every office's exceptions and their
 * waiver documents): the queue lists only deals whose agent the seat's books reach covers — an office broker their offices, the
 * tenant owner every office — the same rule loadCommissionDisputesAction applies (resolveBooksListScope, lane 159A1).
 */
export async function getCommissionExceptionAction(transactionId?: string) {
  try {
    const ctx = await getFinancialActorContext()
    if (transactionId === undefined || transactionId === null || transactionId === "") {
      if (!isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
        return { success: false as const, error: "Only the brokerage's finance admin sees the payout review queue." }
      }
      const { createServiceClient } = await import("@/lib/supabase/service")
      const { listOpenCommissionExceptions } = await import("@/lib/finance/commission-leak-reaper")
      const { agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
      const svc = createServiceClient()
      const reach = await resolveBooksListScope(svc, ctx)
      if (!reach.ok) return { success: false as const, error: reach.error }
      const scope = reach.scope
      const q = await listOpenCommissionExceptions(svc, ctx.brokerageId, (deal) => agentWorkInListScope(scope, { brokerageId: ctx.brokerageId, agentId: deal.agentId }))
      if (!q.ok) return { success: false as const, error: q.error }
      return { success: true as const, exceptions: q.exceptions }
    }
    if (!UUID_SHAPE.test(String(transactionId ?? ""))) return { success: false as const, error: "Choose a deal." }
    const { createServiceClient } = await import("@/lib/supabase/service")
    const svc = createServiceClient()
    const { data: deal, error: dealErr } = await svc.from("transactions").select("id, agent_id, buyer_agent_id, seller_agent_id").eq("id", transactionId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (dealErr) return { success: false as const, error: "The deal could not be read." }
    if (!deal) return { success: false as const, error: "That deal is not in your brokerage." }
    const d = deal as { agent_id?: string | null; buyer_agent_id?: string | null; seller_agent_id?: string | null }
    const ownDeal = !!ctx.agentId && [d.agent_id, d.buyer_agent_id, d.seller_agent_id].includes(ctx.agentId)
    if (!ownDeal) {
      const reach = await assertBooksReach(svc, ctx, { pinned: true, agentId: d.agent_id ?? null }, "deal")
      if (!reach.ok) return { success: false as const, error: reach.error }
    }
    const { readClosedDealCommission } = await import("@/lib/finance/commission-leak-reaper")
    const r = await readClosedDealCommission(svc, ctx.brokerageId, transactionId)
    return {
      success: true as const,
      verdict: r.verdict.verdict,
      label: r.verdict.label,
      payoutsFrozen: r.verdict.freeze,
      findings: r.verdict.findings.map((f) => f.sentence),
      payables: r.payableStates.map((p) => ({ state: p.label, held: p.held })),
    }
  } catch (error) {
    return { success: false as const, error: String(error) }
  }
}

// TOMBSTONE (orphan doctrine §1.1 — wave 152, lane 152D)
// `createExpenseRecordAction` deleted. SURVIVOR: app/actions/financials.ts:logScopedExpense — the ONE business_expenses
// writer for all three scopes. This action's only caller was app/actions/ai-financial-management.ts createExpense
// (tombstoned there), whose only caller was the expenses-page dialog that could not save. The tenant half of the gate
// this action added (authorizeAgentScope: a named agent must be in the caller's brokerage) already lives in the survivor's
// agent branch ("agent_not_in_brokerage", behind the brokerage-money roster — test:people-vendor-education-wiring A8).

export async function createCommissionRecordAction(
  input: Omit<CreateCommissionRecordInput, "ctx">
) {
  try {
    const ctx = await getFinancialActorContext()
    return await createCommissionRecord({ ...input, ctx })
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

export async function exportFinancialReportAction(
  input: Omit<ExportFinancialReportInput, "ctx">
) {
  try {
    const ctx = await getFinancialActorContext()
    // TENANT OVERRIDE REMOVED (§4) — see loadBrokerageFinancialSummaryAction above.
    return await exportFinancialReport({ ...input, brokerageId: ctx.brokerageId, ctx })
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

export async function emailFinancialReportAction(
  input: Omit<EmailFinancialReportInput, "ctx">
) {
  try {
    const ctx = await getFinancialActorContext()
    // TENANT OVERRIDE REMOVED (§4) — see loadBrokerageFinancialSummaryAction above.
    return await emailFinancialReport({ ...input, brokerageId: ctx.brokerageId, ctx })
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

// WAVE 159 resume (lane 159A1 — owner ruling OC-11, canaries 34/35): the outside accountant's statement share. The person is the
// SESSION's (getFinancialActorContext); the kernel decides the authority (lib/kernel/financial.ts grantFinancialReportShare /
// revokeFinancialReportShare / listFinancialReportShares). A share records the explicit opt-in, the address typed twice, the
// scope and its version; revoking it ends future sends. There is no default recipient: every send still names its recipients.
export async function grantFinancialReportShareAction(input: { optIn: boolean; recipientEmail: string; confirmRecipientEmail: string; reportTypes: string[] }) {
  try {
    const ctx = await getFinancialActorContext()
    const { grantFinancialReportShare } = await import("@/lib/kernel/financial")
    return await grantFinancialReportShare({ ...input, ctx })
  } catch (error) {
    return { success: false as const, error: String(error) }
  }
}

export async function revokeFinancialReportShareAction(grantId: string) {
  try {
    const ctx = await getFinancialActorContext()
    const { revokeFinancialReportShare } = await import("@/lib/kernel/financial")
    return await revokeFinancialReportShare({ ctx, grantId })
  } catch (error) {
    return { success: false as const, error: String(error) }
  }
}

export async function listFinancialReportSharesAction() {
  try {
    const ctx = await getFinancialActorContext()
    const { listFinancialReportShares } = await import("@/lib/kernel/financial")
    return await listFinancialReportShares({ ctx })
  } catch (error) {
    return { success: false as const, error: String(error) }
  }
}
