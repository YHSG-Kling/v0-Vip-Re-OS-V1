// lib/kernel/financial.ts
//
// FINANCIAL CANONICAL MANAGER — Layer 0 ownership
//
// All financial operations: commission approval, payment, cap tracking,
// expense creation, and reporting flow through these commands only.
//
// Kernel Ownership Rules:
//   - NO direct DB writes for financial data outside this file
//   - Every mutation emits a KernelEvent via lifecycle_events
//   - business_expenses HAS a brokerage_id column (and team_id). CORRECTED
//     2026-08-22: this line claimed the opposite. brokerage_id is NOT NULL since
//     m516 and is stamped from the session tenant by the ONE expense writer,
//     app/actions/financials.ts logScopedExpense (this file's createExpenseRecord
//     was retired onto it in wave 152 — tombstone below); trigger
//     business_expenses_derive_tenant is the DB backstop for writers that omit
//     it. Scope reads by tenant AND agent_id.
//   - agent_commissions.status transitions: pending → approved → paid
//   - agent_cap_tracking is source of truth for cap state (not agents.cap_progress)
//   - All functions are pure async — no global state, no module-level DB calls
//
// Explicit Commands:
//   1. loadFinancialWorkspace — read-only workspace baseline
//   2. loadAgentFinancialSummary — agent personal earnings
//   3. loadBrokerageFinancialSummary — brokerage-wide earnings + splits
//   4. loadCommissionQueue — pending + approved commissions for workflow
//   5. loadCommissionDistributions — commission splits by recipient
//   6. recalculateCommissionState — trigger cap recalc + audit trail
//   7. markCommissionApproved — status: pending → approved
//   8. markCommissionPaid — status: approved → paid
//   9. (retired wave 152 — expenses are written by app/actions/financials.ts logScopedExpense)
//   10. exportFinancialReport — CSV/PDF export with audit trail
//   11. emailFinancialReport — send report via email_queue

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
// BROKERAGE-WIDE MONEY GATES: every role check in this file guards commission /
// expense / report surfaces backed by the SERVICE client (RLS bypassed), so the
// app predicate is the only gate. Repointed from inline
// ["broker","admin","superadmin"] literals to THE finance roster
// (admin/broker/broker_owner — mirrors public.is_brokerage_finance_admin, m472):
// 'superadmin' was dead (0 live rows store that user_type; the platform's
// superadmin is user_type='admin' + platform_role='superadmin'), and
// broker_owner — a storable seat that OWNS the brokerage — was wrongly refused.
import { isBrokerageFinanceAdmin, BROKERAGE_FINANCE_ADMIN_USER_TYPES, booksReachUserType } from "@/lib/auth/resolve-user-role"
import { KernelEvent } from "./events"
import { processKernelEvent } from "./notification-engine"
import { syncAgentLedgerToStamp, payoutFundsGate } from "@/lib/commission/ledger-sync"
import { resolvePayoutTiming } from "@/lib/transactions/cda-closing-policy"
import { planCapContributionCorrection, deriveCapPosition, type CapPosition } from "@/lib/commission/cap-resolver"
import { resolveUserOffice, pickUserOffice } from "./resolve-user-office"
import { resolveLedTeamId, resolveUserTeam } from "./resolve-user-team"
import { assertOverseesAgentWork, resolveAgentWorkListScope, agentWorkInListScope, applyAgentWorkListScope, assertOfficeBillingReach, type AgentWorkListScope } from "@/lib/auth/agent-work-oversight"
import { TRANSACTION_STATUSES_OPEN } from "@/lib/transactions/transaction-status"
import { readCapProgress } from "@/lib/finance/cap-progress"
import type { SupabaseClient } from "@supabase/supabase-js"
import { isPlatformSuperadminIdentity } from "@/lib/platform/platform-staff-roster"
import { usd } from "@/lib/format/money"
import {
  planDistributionCorrection, type DistributionCorrectionKind,
  isSummarizedDistributionType, summaryAmountFromDistributions, SUMMARIZED_DISTRIBUTION_TYPES,
  planDistributionVoid,
  planResidualApproval, planResidualReversal, type ResidualReversalRow,
} from "@/lib/commission/distribution-correction"
import { withActionLedger, ledgerToolCall, governanceRecord, type ActionContext } from "@/lib/kernel/action-ledger"
import { mergeBrokerageSettings } from "@/lib/settings/brokerage-settings-merge"


// ─── CONSTANTS & ENUMS ────────────────────────────────────────────────────────

// Mirrors the agent_commissions_status_check DB constraint:
// status ∈ (pending, approved, paid, disputed).
const COMMISSION_STATUS_TRANSITIONS: Record<string, string[]> = {
  pending:    ["approved", "disputed"],
  approved:   ["paid", "disputed"],
  paid:       [],                              // terminal (disburse via payment tracking)
  disputed:   ["approved", "pending"],         // resolve: uphold/correct → approved, or reopen → pending
}

// TOMBSTONE (wave 152, lane 152D): VALID_EXPENSE_CATEGORIES / ExpenseCategory deleted with createExpenseRecord.
// The ONE expense category vocabulary is lib/documents/receipt-rules.ts EXPENSE_CATEGORIES (the P&L fold's buckets).

// ─── INPUT / OUTPUT TYPES ─────────────────────────────────────────────────────

export interface FinancialActorContext {
  userId:      string
  agentId:     string | null
  brokerageId: string
  userType:    "agent" | "team_lead" | "broker" | "admin" | "superadmin"
  /**
   * `users.platform_role` — the OTHER half of staff identity, and the half this
   * shape was missing. Same reason it exists on AuthResult in
   * lib/kernel/api-auth.ts: staff identity is DUAL-COLUMN, and the platform's
   * only superadmin on this database is (user_type='admin',
   * platform_role='superadmin'). A context carrying `userType` alone cannot
   * represent that person, so `ctx.userType === "superadmin"` was a test no live
   * account could ever pass.
   *
   * OPTIONAL AND NULL-BY-DEFAULT ON PURPOSE. Callers that legitimately do not
   * know the column simply omit it; `undefined` means "unknown", and
   * loadFinancialWorkspace then resolves the FACT from `users` rather than
   * assuming one. `null` means "known, and this person is not staff" — every
   * tenant user. Neither value ever grants anything on its own.
   */
  platformRole?: string | null
  /**
   * m526 — IS THIS ACTOR THE PRINCIPAL OF A TEAM-SCALE TENANT?
   *
   * OWNER RULING: on TEAM and SOLO tier the tenant's money IS the team's money,
   * so its lead reads and administers its books; on BROKERAGE tier the same
   * person is one of several leads in a larger office and m472/m473 stand — own
   * team only, never the office's P&L.
   *
   * RESOLVED ONCE, at context build, by
   * `lib/auth/resolve-user-role.ts#resolveTenantPrincipalTeamLead` — the app-side
   * twin of `public.is_tenant_principal_team_lead()`. It is carried here for the
   * same reason `platformRole` is: the eight gates below run on the SERVICE
   * client (RLS bypassed), so the app predicate is the ONLY gate, and they are
   * sync and cannot await a two-query lookup eight times.
   *
   * OPTIONAL AND FAIL-CLOSED. `undefined` means "nobody resolved this" and
   * `null` means "resolved, and no"; only an explicit `true` widens anybody.
   * A caller that cannot run the resolution therefore gets today's behaviour
   * exactly, never a free grant.
   */
  isTenantPrincipal?: boolean | null
}

export interface KernelFinancialResult<T = void> {
  success: boolean
  data?:   T
  error?:  string
}

// ─── READ-ONLY TYPES ──────────────────────────────────────────────────────────
export interface AgentProfitLossSummary {
  agentId: string
  totalIncome: number
  totalExpenses: number
  netProfit: number
  closedTransactions: number
}

export interface AgentFinancialDashboardSummary {
  agentId: string
  mtdEarnings: {
    gross_commission: number
    agent_net: number
  }
  ytdEarnings: {
    gross_commission: number
    agent_net: number
  }
  expenses: Array<{
    id: string
    category: string
    amount: number
    description: string | null
    receipt_url: string | null
    expense_date: string
  }>
  pendingCommissions: any[]
  teamSplits: any[]
  bonusCredits: any[]
  monthlyTrendData: any[]
  ytdTransactionCount: number
  commissionProfile: any | null
  capTracking: {
    capAmount: number
    capPaidToDate: number
    capIsCapped: boolean
    capProgressPct: number
    anniversaryStart: string
    anniversaryEnd: string
  }
  agentData: any | null
  pipelineTransactions: any[]
  earningsHistory: any[]
}
export interface FinancialWorkspace {
  agentId:      string | null
  brokerageId:  string
  userType:     string
  accessLevel:  "personal" | "team" | "brokerage" | "system"
  /**
   * The team this actor LEADS (`teams.team_lead_id = userId`), or null. It is
   * returned because `accessLevel: "team"` is otherwise an unusable answer — it
   * says "scope this to your team" without naming the team, which is what forced
   * every team surface to re-derive it from `users.team_id` and get a different
   * answer. Null for everyone who leads no team, including brokerage/system
   * actors whose wider scope does not come from a team link.
   */
  teamId:       string | null
  validatedAt:  string
}

export interface AgentFinancialSummary {
  agentId:          string
  mtdGCI:           number
  mtdAgentNet:      number
  ytdGCI:           number
  ytdAgentNet:      number
  ytdTransactionCount: number
  capAmount:        number
  capPaidToDate:    number
  capIsCapped:      boolean
  capProgressPct:   number
  anniversaryStart: string
  anniversaryEnd:   string
}

export interface BrokerageFinancialSummary {
  brokerageId:         string
  mtdGrossIncome:      number
  mtdAgentSplits:      number
  mtdBrokerageNet:     number
  ytdGrossIncome:      number
  ytdAgentSplits:      number
  ytdBrokerageNet:     number
  teamCount:           number
  agentCount:          number
  pendingCommissions:  number
  approvedCommissions: number
  /** WHOSE books these figures are (wave 159, Q33) — "The whole brokerage", "Your office", … in plain words. Optional so a
   *  summary built elsewhere (a fixture) still serialises. */
  scopeLabel?:         string
  /** The office-tagged view: each office's share of the figures above. */
  offices?:            OfficeBooksSlice[]
}

/** One office's share of the brokerage's books (wave 159, Q33 "tenant-wide books with office drilldown"). */
export interface OfficeBooksSlice {
  /** null = the agents with no office assigned. */
  locationId:      string | null
  officeName:      string
  agentCount:      number
  mtdGrossIncome:  number
  mtdAgentSplits:  number
  mtdBrokerageNet: number
  ytdGrossIncome:  number
  ytdAgentSplits:  number
  ytdBrokerageNet: number
}

export interface CommissionRecord {
  id:               string
  agentId:          string
  transactionId:    string | null
  grossCommission:  number
  agentCommission:  number
  brokerageCommission: number
  status:           string
  side:             string | null
  closeDate:        string
  createdAt:        string
}

export interface CommissionDistribution {
  id:                 string
  agentId:            string
  recipientId:        string | null
  recipientName:      string | null
  type:               string
  calculatedAmount:   number
  status:             string
  paidAt:             string | null
}

// TOMBSTONE (wave 152, lane 152D): `ExpenseRecord` deleted with createExpenseRecord (its only producer).

export interface FinancialExportResult {
  fileUrl:     string
  format:      "csv" | "pdf"
  generatedAt: string
}

// ─── INPUT CONTRACTS ──────────────────────────────────────────────────────────
/** The deal side a commission was earned on. agent_commissions.side holds it and
 *  loadAgentCommissions returns it; until wave 26 nothing WROTE it. Same three
 *  values the duplicate creator in app/actions/agents.ts offered (§6). */
export type CommissionSide = "listing" | "buying" | "both"

export interface CreateCommissionRecordInput {
  ctx: FinancialActorContext
  agentId: string
  transactionId: string
  grossCommission: number
  splitPercentage: number
  brokerageFee?: number
  franchiseFee?: number
  additionalFees?: Array<{ name: string; amount: number }>
  /** The deal's REAL close date, "YYYY-MM-DD" or an ISO timestamp.
   *
   *  PORTED IN WAVE 26 from app/actions/agents.ts:addAgentCommission, the
   *  never-surfaced duplicate that carried it. This creator used to hardcode
   *  `close_date: new Date()` — "closed today" — for every row it wrote, while
   *  loadAgentCommissions ORDERS BY close_date and returns it to callers. So the
   *  one commission ledger was ordered and reported on a date that was really
   *  "when the button was pressed": a deal filed a week after closing sorted
   *  ahead of one filed the same day it closed, and a backdated close was
   *  unrepresentable.
   *
   *  OPTIONAL, and the fallback is stated rather than hidden: when a caller has
   *  no close date on hand the write still falls back to today's date, which is
   *  what every existing caller was already getting. It is a fallback, not a
   *  fact — pass the real date whenever the deal has one. */
  closeDate?: string | null
  /** Which side of the deal earned this. Optional: null is honest ("not
   *  recorded"), and is what every row carried before this field existed —
   *  never guessed from the transaction. */
  side?: CommissionSide | null
}

export interface CreatedCommissionRecord {
  id: string
  grossCommission: number
  agentSplit: number
  brokerageShare: number
  agentGross: number
  feesTotal: number
  cappedAmount: number
  agentNet: number
  /** Plain words when the stored cap counter or cap amount disagreed with the posted records (R2A-02) — what was applied and
   *  that finance was sent an exception. Null when they agreed. */
  capNote: string | null
  /** The cap position the split was computed on — derived from the posted records, never the counter alone. */
  capPosition: CapPosition
}

export interface LoadFinancialWorkspaceInput {
  ctx: FinancialActorContext
}

export interface LoadAgentFinancialSummaryInput {
  ctx:        FinancialActorContext
  agentId:    string
  periodType?: "mtd" | "ytd" | "custom"
}

export interface LoadBrokerageFinancialSummaryInput {
  ctx:        FinancialActorContext
  brokerageId: string
  periodType?: "mtd" | "ytd"
}

export interface LoadCommissionQueueInput {
  ctx:         FinancialActorContext
  brokerageId: string
  statusFilter?: ("pending" | "approved" | "paid")[]
}

export interface LoadCommissionDistributionsInput {
  ctx:         FinancialActorContext
  brokerageId: string
  agentId?:    string
}

export interface RecalculateCommissionStateInput {
  ctx:         FinancialActorContext
  brokerageId: string
}

export interface MarkCommissionApprovedInput {
  ctx:          FinancialActorContext
  commissionId: string
  brokerageId:  string
  approvedBy:   string
}

export interface MarkCommissionPaidInput {
  ctx:          FinancialActorContext
  commissionId: string
  brokerageId:  string
  paidAt?:      string
  method?:      string
  /** Pay AHEAD of the recorded funds (wave 143): the reason a finance admin states; kept as evidence. See payoutFundsGate. */
  advanceReason?: string | null
}

// TOMBSTONE (wave 152, lane 152D): `CreateExpenseRecordInput` deleted with createExpenseRecord — see the tombstone
// above createCommissionRecord; the survivor's input is app/actions/financials.ts:logScopedExpense's.

export interface ExportFinancialReportInput {
  ctx:         FinancialActorContext
  brokerageId: string
  format:      "csv" | "pdf"
  reportType:  string
  dateFrom?:   string
  dateTo?:     string
}

export interface EmailFinancialReportInput {
  ctx:         FinancialActorContext
  brokerageId: string
  recipients:  string[]
  reportType:  string
  subject?:    string
  message?:    string
}

// ─── THE BOOKS' REACH (wave 159, lane 159A1 — report Q33; reach audit §4.1 and §7.1 item 6) ──────────────────────────────
//
// THE DEFECT. Every money gate in this file asked one question, "is this seat on the finance roster?", and then acted on any
// row of the tenant by id. The roster is a list of user types, not a reach: in a tenant with two offices an office-1 broker
// approved, paid, voided and corrected office-2 agents' commissions. loadBrokerageFinancialSummary asked nothing at all, so any
// signed-in member of the tenant, an agent included, received the brokerage's gross, agent splits and NET — against CLAUDE.md
// §5 ("never the business's net to every agent").
//
// THE RULE (Q33: "owners tenant wide, brokers per location"; CLAUDE.md §5). NOT A NEW RESOLVER — lane 159A0's reach rule
// (lib/auth/agent-work-oversight.ts) asked of a money record:
//   · WHO keeps the books is unchanged: isBrokerageFinanceAdmin (BROKERAGE_FINANCE_ADMIN_USER_TYPES + the m526 principal).
//     The compliance officer READS them (m467) and never keeps them.
//   · WHOSE books: assertOverseesAgentWork for one record, resolveAgentWorkListScope for a list or an aggregate — the tenant
//     owner (a recorded leadership grant, the OWNER OF RECORD even before that grant is written — owner ruling OC-1, wave 159
//     resume: "a broker owner sees and keeps the whole tenant's books across every office"; lib/kernel/resolve-user-office.ts
//     resolveHierarchyScope reads brokerages.billing_metadata.provisioning.owner_user_id, `ownerGrantMissing` — or a tenant with
//     fewer than two active offices) tenant-wide with office tags, an office broker their offices, the compliance officer the
//     tenant read-only, an agent their own, a team lead the teams they lead. A seat merely TYPED broker_owner with no record and
//     no grant is an office broker of their offices — the title is never the reach.
//   · The m526 principal is asked as what the FACT says they are: the lead of the tenant's ONE team (teams.team_lead_id),
//     whatever their user_type label (live, the principal is typed 'agent'). resolveTeamLeadContactScope re-proves the
//     principal fact from the database, so a stale or forged ctx flag widens nobody.
// FAIL CLOSED: a refused read refuses the door, in words (CLAUDE.md §3, §4). The tenant is the SESSION context's, never a body's.

/** The seat the reach rule judges for a money context (see the m526 sentence above). A seat already on the finance roster is
 *  judged as itself (a broker's reach is a broker's, principal flag or not); only a principal whose label is NOT a roster seat
 *  (live: typed 'agent') is judged as the lead of the tenant's one team. */
function booksViewer(ctx: FinancialActorContext): { userId: string; brokerageId: string; userType: string | null | undefined } {
  return { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: booksReachUserType(ctx) }
}

/**
 * May the seat in `ctx` act on money owned by THIS agent (agents.id) — or, for a team's own line with no agent, this team?
 * `pinned: true` says the caller READ the money record pinned to the session tenant (`.eq("brokerage_id", ctx.brokerageId)`), so an
 * agent id on it that does not resolve inside the tenant (an orphaned or anomalous row) is judged as a record with NO agent —
 * only a tenant-wide seat acts on it — exactly as lane 159A0's deal desk asks it. Without `pinned` the agent id is a REQUEST value
 * and an id outside the tenant refuses every seat (the IDOR shape, CLAUDE.md §4).
 */
export async function assertBooksReach(
  svc: SupabaseClient<any, any, any>,
  ctx: FinancialActorContext,
  owner: { agentId?: string | null; teamId?: string | null; pinned?: boolean },
  what: string,
  // WAVE 159 (lane 159X2, X2-04 — 159F2's ask): `act` "deal" on every WRITE to the books (approve, pay, payout, attest, reconcile,
  // dispute, resolve, create, correct, reopen, void, approve a residual). The compliance officer READS the books tenant-wide
  // (m467) and never keeps them: their review reach admits a read and refuses a write, in words. Reads pass nothing ("review").
  opts?: { act?: "review" | "deal" },
): Promise<{ ok: true; basis: string } | { ok: false; error: string }> {
  const viewer = booksViewer(ctx)
  const act: "review" | "deal" = opts?.act ?? "review"
  const byTeam = async (teamId: string) => {
    const r = await resolveAgentWorkListScope(svc, viewer)
    if (!r.ok) return { ok: false as const, error: r.error }
    if (act === "deal" && !r.scope.canWrite) return { ok: false as const, error: `A compliance officer reviews this ${what} but does not keep the books — the brokerage's finance admin does.` }
    return agentWorkInListScope(r.scope, { brokerageId: ctx.brokerageId, teamId })
      ? { ok: true as const, basis: r.scope.basis.join("; ") || r.scope.kind }
      : { ok: false as const, error: `This ${what} belongs to a team outside your reach.` }
  }
  if (!owner.agentId && owner.teamId) return byTeam(owner.teamId)
  const o = await assertOverseesAgentWork(svc, viewer, { agentId: owner.agentId ?? null }, what, { act })
  if (o.ok) return o
  if (owner.pinned === true && o.ownerOutsideTenant === true) {
    if (owner.teamId) return byTeam(owner.teamId)
    const none = await assertOverseesAgentWork(svc, viewer, { agentId: null }, what, { act })
    return none.ok ? none : { ok: false, error: none.error }
  }
  return { ok: false, error: o.error }
}

/** Which agents' money a list or an aggregate of the books may include, for the seat in `ctx`. `ok: false` → refuse. */
export async function resolveBooksListScope(
  svc: SupabaseClient<any, any, any>,
  ctx: FinancialActorContext,
): Promise<{ ok: true; scope: AgentWorkListScope } | { ok: false; error: string }> {
  return resolveAgentWorkListScope(svc, booksViewer(ctx))
}

/** A list scope that admits nobody's money (vendor, contact, the lead desk, a missing user type) is a refusal, not an empty list. */
function booksListRefusal(scope: AgentWorkListScope): string | null {
  return scope.kind === "none" || scope.kind === "lead_desk" ? "Your seat does not see commission records." : null
}

/** May this seat READ the brokerage's own figures (gross, splits, NET)? The finance tier keeps them; the compliance officer
 *  reads them and never keeps them — the circle public.can_read_brokerage_books() draws (m467), spelled as
 *  lib/search/scoped-record-search.ts and app/actions/recruiting-roi.ts already spell it. A team lead (m472: never the office's
 *  P&L) and an agent (CLAUDE.md §5: never the business's net) are outside it. */
function readsBrokerageBooks(ctx: FinancialActorContext): boolean {
  return isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })
    || String(ctx.userType ?? "").toLowerCase() === "compliance_officer"
}

// ─── COMMAND IMPLEMENTATIONS ──────────────────────────────────────────────────

/**
 * `users.platform_role` for one actor — the half of staff identity a caller may
 * not have been able to supply.
 *
 * MODULE-PRIVATE. It exists so a context built by a caller that never read the
 * column (`ctx.platformRole === undefined`) degrades to READING THE FACT rather
 * than to assuming the person is not staff — which is precisely how the live
 * superadmin was being refused. A caller that HAS read the column passes it
 * (including as an explicit `null`) and no second query happens.
 *
 * The error is DESTRUCTURED: supabase-js resolves a refused read, so `const
 * { data }` alone would report "permission denied" as "not staff". A refusal
 * here returns null, which is fail-CLOSED — it can only ever narrow somebody to
 * the scope their user_type already earns them, never widen them — but it is
 * logged, because null is otherwise indistinguishable from a genuine tenant user.
 */
async function resolveActorPlatformRole(
  client: SupabaseClient<any, any, any>,
  userId: string,
): Promise<string | null> {
  const { data, error } = await client
    .from("users")
    .select("platform_role")
    .eq("id", userId)
    .maybeSingle()

  if (error) {
    console.error(`[financial] users.platform_role read REFUSED for ${userId}: ${error.message}`)
    return null
  }
  return (data as { platform_role?: string | null } | null)?.platform_role ?? null
}

/**
 * loadFinancialWorkspace — Verify actor identity + determine access level
 */
export async function loadFinancialWorkspace(
  input: LoadFinancialWorkspaceInput
): Promise<KernelFinancialResult<FinancialWorkspace>> {
  const { ctx } = input
  const supabase = createServiceClient()

  try {
    // ── ACCESS LEVEL — resolved from FACTS, not from the `user_type` label ────
    //
    // This block used to read:
    //
    //     if (ctx.userType === "team_lead")  accessLevel = "team"
    //     if (ctx.userType === "superadmin") accessLevel = "system"
    //
    // and both tests were inverted against the live database.
    //
    // TEAM. The owner's ruling is "a team lead is an agent that runs their own
    // team". Measured live, teamlead@vip.demo is user_type='agent' and LEADS one
    // team — so the label test gave the real lead accessLevel="personal" and they
    // never saw their team's numbers — while buyer@yourbrokerage.com is
    // user_type='team_lead' and leads NOTHING, so the label test handed them a
    // team scope for a team that does not exist. The fact is the
    // `teams.team_lead_id` FK, which is what RLS was moved onto in m444 via
    // public.current_user_led_team_id(). resolveLedTeamId() is that function's
    // app-side twin, so the app and the database now give the same answer.
    //
    // SYSTEM. Staff identity is DUAL-COLUMN and the platform's only superadmin is
    // (user_type='admin', platform_role='superadmin') — `ctx.userType ===
    // "superadmin"` alone described nobody. Both columns are read, which is the
    // same shape public.is_platform_admin() uses in RLS and requireSuperadmin()
    // uses in app/actions/superadmin/platform-staff.ts. platform_role='superadmin'
    // is written solely by the superadmin-gated staff CRUD, so this widens to the
    // genuine superadmin and to nobody else.
    //
    // BROKER/ADMIN IS DELIBERATELY UNTOUCHED — 'broker' and 'admin' are real
    // user_type values held by real brokerage users, and brokerage scope is still
    // exactly what they get.
    //
    // ORDER IS PRECEDENCE, WIDEST LAST: a broker who also leads a team keeps
    // brokerage scope (wider), and the superadmin keeps system scope, rather than
    // being narrowed to one team by the lead link.
    const platformRole =
      ctx.platformRole !== undefined
        ? ctx.platformRole
        : await resolveActorPlatformRole(supabase, ctx.userId)
    // ONE DEFINITION (ruling 1) — lib/platform/platform-staff-roster.ts:isPlatformSuperadminIdentity
    const isSuperadmin = isPlatformSuperadminIdentity(ctx.userType, platformRole)

    // resolveLedTeamId returns { ok: false, error } on a REFUSED read (§1 merge,
    // 2026-09-11) — fail CLOSED to "personal" scope on a refusal, same as
    // "leads nothing": a refusal must never be read as permission to widen.
    const ledOf = await resolveLedTeamId(supabase, ctx.userId)
    const ledTeamId = ledOf.ok ? ledOf.teamId : null

    let accessLevel: "personal" | "team" | "brokerage" | "system" = "personal"
    if (ledTeamId) accessLevel = "team"
    // m526 — ON A TEAM-SCALE TENANT THE LEAD'S TEAM SCOPE *IS* THE TENANT SCOPE.
    // Placed above broker/admin and below superadmin, keeping the "ORDER IS
    // PRECEDENCE, WIDEST LAST" rule this block already documents: it can only
    // ever WIDEN a lead from "team" to "brokerage", never narrow a broker who
    // also happens to lead a team. On BROKERAGE tier `isTenantPrincipal` is
    // false and the lead stays on "team" — m472/m473 untouched. `undefined`
    // (unresolved) is not `true`, so a caller that never resolved the fact gets
    // exactly today's answer (§4, fail closed).
    if (ctx.isTenantPrincipal === true) accessLevel = "brokerage"
    // WAVE 159 · ROUND QZ · LANE FG — BROKERAGE SCOPE IS THE BOOKS ROSTER, NOT TWO OF ITS SPELLINGS. This line was the
    // literal `userType === "broker" || userType === "admin"`, so a broker OWNER and a broker admin — the seats that keep
    // the books, admitted by every money gate below (isBrokerageFinanceAdmin) and by /dashboard/financials/brokerage
    // itself — got accessLevel "personal" here. /dashboard/financials routes on this answer, so the owner of an
    // established brokerage was sent to a personal page with no agent row behind it. Same predicate as the gates now.
    if (isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) accessLevel = "brokerage"
    if (isSuperadmin) accessLevel = "system"

    if (ctx.agentId) {
      // Agent path: verify identity via agents table
      const { data: agent } = await supabase
        .from("agents")
        .select("id, user_id, brokerage_id")
        .eq("id", ctx.agentId)
        .eq("user_id", ctx.userId)
        .maybeSingle()

      if (!agent) {
        return { success: false, error: "Agent identity verification failed" }
      }
    } else {
      // Broker/admin path: no agents row — verify they belong to the brokerage.
      // brokerages has no owner_id column; canonical membership is users.brokerage_id.
      const { data: ownerUser } = await supabase
        .from("users")
        .select("id")
        .eq("id", ctx.userId)
        .eq("brokerage_id", ctx.brokerageId)
        .maybeSingle()

      if (!ownerUser) {
        // Also accept admin users with a matching agents row linked to the brokerage
        const { data: adminAgent } = await supabase
          .from("agents")
          .select("id")
          .eq("user_id", ctx.userId)
          .eq("brokerage_id", ctx.brokerageId)
          .maybeSingle()

        if (!adminAgent) {
          return { success: false, error: "Brokerage identity verification failed" }
        }
      }
    }

    return {
      success: true,
      data: {
        agentId:     ctx.agentId,
        brokerageId: ctx.brokerageId,
        userType:    ctx.userType,
        accessLevel,
        teamId:      ledTeamId,
        validatedAt: new Date().toISOString(),
      },
    }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/**
 * loadAgentFinancialSummary — Agent personal earnings snapshot
 */
export async function loadAgentFinancialSummary(
  input: LoadAgentFinancialSummaryInput
): Promise<KernelFinancialResult<AgentFinancialSummary>> {
  const { ctx, agentId } = input
  const supabase = createServiceClient()

  try {
    // Fetch agent_earnings for MTD and YTD
    const { data: earnings } = await supabase
      .from("agent_earnings")
      .select("*")
      .eq("agent_id", agentId)
      .eq("brokerage_id", ctx.brokerageId)
      .in("period_type", ["mtd", "ytd"])

    // Fetch agent_cap_tracking for cap state
    const { data: capData } = await supabase
      .from("agent_cap_tracking")
      .select("*")
      .eq("agent_id", agentId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()

    const mtdEarning = earnings?.find((e) => e.period_type === "mtd")
    const ytdEarning = earnings?.find((e) => e.period_type === "ytd")

    return {
      success: true,
      data: {
        agentId,
        mtdGCI:           mtdEarning?.gross_commission ?? 0,
        mtdAgentNet:      mtdEarning?.agent_net ?? 0,
        ytdGCI:           ytdEarning?.gross_commission ?? 0,
        ytdAgentNet:      ytdEarning?.agent_net ?? 0,
        ytdTransactionCount: ytdEarning?.transaction_count ?? 0,
        capAmount:        capData?.cap_amount ?? 0,
        capPaidToDate:    capData?.cap_paid_to_date ?? 0,
        capIsCapped:      capData?.is_capped ?? false,
        // ONE READING of the cap, shared with the earnings rollup that now
        // stamps agent_earnings.cap_progress_pct — see lib/finance/cap-progress.ts.
        // The inline `(paid / amount) * 100` this replaces divided by zero for an
        // uncapped agent and handed the progress bar NaN, which renders as "NaN%".
        capProgressPct:   readCapProgress(capData).pct ?? 0,
        anniversaryStart: capData?.anniversary_start ?? "",
        anniversaryEnd:   capData?.anniversary_end ?? "",
      },
    }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/**
 * loadBrokerageFinancialSummary — Brokerage-wide earnings + splits
 */
export async function loadBrokerageFinancialSummary(
  input: LoadBrokerageFinancialSummaryInput
): Promise<KernelFinancialResult<BrokerageFinancialSummary>> {
  const { ctx } = input
  // WAVE 159 (lane 159A1 — reach audit §7.1 item 6, the brokerage-net disclosure). This summary used to answer ANY caller: the
  // action resolved the session and asked nothing else, so an agent received the brokerage's gross, agent splits and NET. Now:
  // the SESSION tenant only (a different `brokerageId` is refused, never substituted); the books' readers only
  // (readsBrokerageBooks — refused BEFORE the service client reads a row); and only the agents the seat's reach covers
  // (resolveBooksListScope — the tenant owner and the compliance officer the whole tenant, an office broker their offices), with
  // the figures tagged by office (Q33: "authorized finance leaders see tenant-wide books with office drilldown").
  const brokerageId = ctx.brokerageId
  if (!brokerageId) return { success: false, error: "Missing brokerage context" }
  if (input.brokerageId && input.brokerageId !== brokerageId) return { success: false, error: "These are not your brokerage's books." }
  if (!readsBrokerageBooks(ctx)) {
    return { success: false, error: "The brokerage's books are open to its finance admins and its compliance officer. Your own earnings are on your financials page." }
  }
  const supabase = createServiceClient()

  try {
    const reach = await resolveBooksListScope(supabase, ctx)
    if (!reach.ok) return { success: false, error: reach.error }
    const scope = reach.scope
    const refusal = booksListRefusal(scope)
    if (refusal) return { success: false, error: refusal }
    const inScope = (agentId: string | null | undefined) => agentWorkInListScope(scope, { brokerageId, agentId: agentId ?? null })

    // Every read's error is READ: a refused read is "the books could not be read", never a row of zeros (CLAUDE.md §3).
    // The office NAMES come with the reach scope (scope.officeNames — the same read of the tenant's offices that tagged each agent
    // with its office), so the books never read the offices a second time and the two can never disagree.
    const [earningsRes, agentsRes, teamsRes, commissionsRes] = await Promise.all([
      supabase.from("agent_earnings").select("agent_id, period_type, gross_commission, agent_net").eq("brokerage_id", brokerageId).in("period_type", ["mtd", "ytd"]),
      supabase.from("agents").select("id, team_id").eq("brokerage_id", brokerageId),
      supabase.from("teams").select("id").eq("brokerage_id", brokerageId),
      supabase.from("agent_commissions").select("agent_id, status").eq("brokerage_id", brokerageId).in("status", ["pending", "approved"]),
    ])
    const refused = [earningsRes, agentsRes, teamsRes, commissionsRes].find((r) => r.error)
    if (refused?.error) return { success: false, error: `The brokerage's books could not be read: ${refused.error.message}` }

    type EarningRow = { agent_id: string | null; period_type: string; gross_commission: number | null; agent_net: number | null }
    const earnings = ((earningsRes.data ?? []) as EarningRow[]).filter((e) => inScope(e.agent_id))
    const agents = ((agentsRes.data ?? []) as Array<{ id: string; team_id: string | null }>).filter((a) => inScope(a.id))
    const commissions = ((commissionsRes.data ?? []) as Array<{ agent_id: string | null; status: string }>).filter((c) => inScope(c.agent_id))
    const teamIds = scope.kind === "tenant"
      ? ((teamsRes.data ?? []) as Array<{ id: string }>).map((t) => t.id)
      : [...new Set([...scope.teamIds, ...agents.map((a) => a.team_id).filter((t): t is string => !!t)])]

    const sum = (rows: EarningRow[], period: "mtd" | "ytd", col: "gross_commission" | "agent_net") =>
      rows.filter((e) => e.period_type === period).reduce((s, e) => s + (Number(e[col]) || 0), 0)
    const mtdGross = sum(earnings, "mtd", "gross_commission")
    const mtdAgentSplits = sum(earnings, "mtd", "agent_net")
    const ytdGross = sum(earnings, "ytd", "gross_commission")
    const ytdAgentSplits = sum(earnings, "ytd", "agent_net")

    // THE OFFICE-TAGGED VIEW: each office's share, by the office the reach rule tags each agent with (scope.agentOffice — the
    // person's office, then the agents row's). An agent with no office is shown as such, never folded into an office.
    const officeOf = (agentId: string | null) => (agentId ? scope.agentOffice[agentId] ?? null : null)
    const officeKeys = [...new Set([...agents.map((a) => officeOf(a.id)), ...earnings.map((e) => officeOf(e.agent_id))])]
    const offices: OfficeBooksSlice[] = officeKeys.map((locationId) => {
      const rows = earnings.filter((e) => officeOf(e.agent_id) === locationId)
      const om = sum(rows, "mtd", "gross_commission"), oms = sum(rows, "mtd", "agent_net")
      const oy = sum(rows, "ytd", "gross_commission"), oys = sum(rows, "ytd", "agent_net")
      return {
        locationId, officeName: locationId ? scope.officeNames?.[locationId] ?? "Unnamed office" : "No office assigned",
        agentCount: agents.filter((a) => officeOf(a.id) === locationId).length,
        mtdGrossIncome: om, mtdAgentSplits: oms, mtdBrokerageNet: om - oms,
        ytdGrossIncome: oy, ytdAgentSplits: oys, ytdBrokerageNet: oy - oys,
      }
    }).sort((a, b) => a.officeName.localeCompare(b.officeName))

    return {
      success: true,
      data: {
        brokerageId,
        mtdGrossIncome:      mtdGross,
        mtdAgentSplits:      mtdAgentSplits,
        mtdBrokerageNet:     mtdGross - mtdAgentSplits,
        ytdGrossIncome:      ytdGross,
        ytdAgentSplits:      ytdAgentSplits,
        ytdBrokerageNet:     ytdGross - ytdAgentSplits,
        teamCount:           teamIds.length,
        agentCount:          agents.length,
        pendingCommissions:  commissions.filter((c) => c.status === "pending").length,
        approvedCommissions: commissions.filter((c) => c.status === "approved").length,
        scopeLabel:          booksScopeLabel(scope),
        offices,
      },
    }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/** WHOSE books a summary covers, in words a person reads (never the scope's kind token). */
function booksScopeLabel(scope: AgentWorkListScope): string {
  if (scope.kind === "tenant") return scope.canWrite ? "The whole brokerage" : "The whole brokerage (read only)"
  if (scope.kind === "offices") return scope.locationIds.length <= 1 ? "Your office" : `Your ${scope.locationIds.length} offices`
  if (scope.kind === "teams") return scope.teamIds.length === 1 ? "Your team" : `Your ${scope.teamIds.length} teams`
  return "Your own records"
}

/**
 * loadCommissionQueue — Pending + approved commissions for approval/payout workflow
 */
export async function loadCommissionQueue(
  input: LoadCommissionQueueInput
): Promise<KernelFinancialResult<CommissionRecord[]>> {
  const { ctx, statusFilter } = input
  // WAVE 159 (lane 159A1 — reach audit §7.2): no role check at all — any signed-in member received every agent's commission
  // rows of the tenant. Now the SESSION tenant only, and only the agents the seat's reach covers (resolveBooksListScope: an
  // agent their own, a team lead their led teams' — CLAUDE.md §5 — an office broker their offices, the tenant owner and the
  // compliance officer the tenant). A seat that sees no agent's money is refused, never handed an empty queue.
  const brokerageId = ctx.brokerageId
  if (input.brokerageId && input.brokerageId !== brokerageId) return { success: false, error: "These are not your brokerage's books." }
  const supabase = createServiceClient()

  try {
    const reach = await resolveBooksListScope(supabase, ctx)
    if (!reach.ok) return { success: false, error: reach.error }
    const refusal = booksListRefusal(reach.scope)
    if (refusal) return { success: false, error: refusal }

    let query = applyAgentWorkListScope(supabase.from("agent_commissions").select("*"), reach.scope, { agent: "agent_id" })

    if (statusFilter && statusFilter.length > 0) {
      query = query.in("status", statusFilter)
    } else {
      query = query.in("status", ["pending", "approved"])
    }

    const { data: commissions, error: queueErr } = await query.order("close_date", { ascending: false })
    if (queueErr) return { success: false, error: `The commission queue could not be read: ${queueErr.message}` }

    return {
      success: true,
      data: (commissions ?? []).map((c) => ({
        id:                  c.id,
        agentId:             c.agent_id,
        transactionId:       c.transaction_id,
        grossCommission:     c.gross_commission,
        agentCommission:     c.agent_commission,
        brokerageCommission: c.brokerage_commission,
        status:              c.status,
        side:                c.side,
        closeDate:           c.close_date,
        createdAt:           c.created_at,
      })),
    }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/**
 * loadCommissionDistributions — Commission splits by recipient
 */
export async function loadCommissionDistributions(
  input: LoadCommissionDistributionsInput
): Promise<KernelFinancialResult<CommissionDistribution[]>> {
  const { ctx, agentId } = input
  // WAVE 159 (lane 159A1 — reach audit §7.2): no role check — any member listed every distribution of the tenant, or any one
  // agent's by naming their id. Now the SESSION tenant only; a named agent must be inside the seat's reach (assertBooksReach);
  // and every row must be (resolveBooksListScope — an agent line by its agent, a team's own line by its team). CLAUDE.md §5:
  // an agent sees their own, a team lead their teams', never another agent's private payout.
  const brokerageId = ctx.brokerageId
  if (input.brokerageId && input.brokerageId !== brokerageId) return { success: false, error: "These are not your brokerage's books." }
  const supabase = createServiceClient()

  try {
    const reach = await resolveBooksListScope(supabase, ctx)
    if (!reach.ok) return { success: false, error: reach.error }
    const refusal = booksListRefusal(reach.scope)
    if (refusal) return { success: false, error: refusal }
    if (agentId) {
      const one = await assertBooksReach(supabase, ctx, { agentId }, "agent's commission")
      if (!one.ok) return { success: false, error: one.error }
    }

    let query = supabase
      .from("commission_distributions")
      .select("*")
      .eq("brokerage_id", brokerageId)

    if (agentId) {
      query = query.eq("agent_id", agentId)
    }

    const { data: distributionsRaw, error: distError } = await query
    if (distError) {
      return { success: false, error: distError.message }
    }
    const distributions = ((distributionsRaw ?? []) as Array<Record<string, any>>)
      .filter((d) => agentWorkInListScope(reach.scope, { brokerageId, agentId: d.agent_id ?? null, teamId: d.agent_id ? null : d.team_id ?? null }))

    // ── RESOLVE RECIPIENT NAMES (2026-08-27, lane CB — §1.2 the missing half) ──
    // recipientName was hardcoded null after the recipient_id/recipient_name
    // tombstone below, and the one UI consumer
    // (app/dashboard/financials/agent/agent-financials-client.tsx:639 renders
    // `recipientName ?? recipientId`) therefore showed a RAW UUID in the
    // recipient cell. The recipient the engine stamps is agent_id / team_id, so
    // the name is resolvable: agents.id → agents.user_id → users.first/last name
    // (agents.id and users.id are DISJOINT classes — never fed to each other,
    // CLAUDE.md §3), and teams.id → teams.name. Batched, error-READ, and
    // display-only: a refused name read logs and falls back to null (the UI then
    // shows the id) rather than failing the money list — the amounts are the
    // load-bearing data, the label is not.
    const agentIds = [...new Set((distributions ?? []).map((d) => d.agent_id).filter(Boolean))] as string[]
    const teamIds = [...new Set((distributions ?? []).map((d) => d.team_id).filter(Boolean))] as string[]
    const agentNameById = new Map<string, string>()
    const teamNameById = new Map<string, string>()

    if (agentIds.length > 0) {
      const { data: agentRows, error: agentErr } = await supabase
        .from("agents")
        .select("id, user_id")
        .in("id", agentIds)
        .eq("brokerage_id", brokerageId)
      if (agentErr) {
        console.error("[financial-kernel] distribution agent lookup refused:", agentErr.message)
      } else if (agentRows && agentRows.length > 0) {
        const userIds = [...new Set(agentRows.map((a) => a.user_id).filter(Boolean))] as string[]
        const { data: userRows, error: userErr } = await supabase
          .from("users")
          .select("id, first_name, last_name")
          .in("id", userIds)
        if (userErr) {
          console.error("[financial-kernel] distribution user-name lookup refused:", userErr.message)
        } else {
          const userNameById = new Map(
            (userRows ?? []).map((u) => [u.id, [u.first_name, u.last_name].filter(Boolean).join(" ").trim()]),
          )
          for (const a of agentRows) {
            const name = a.user_id ? userNameById.get(a.user_id) : undefined
            if (name) agentNameById.set(a.id, name)
          }
        }
      }
    }

    if (teamIds.length > 0) {
      const { data: teamRows, error: teamErr } = await supabase
        .from("teams")
        .select("id, name")
        .in("id", teamIds)
        .eq("brokerage_id", brokerageId)
      if (teamErr) {
        console.error("[financial-kernel] distribution team lookup refused:", teamErr.message)
      } else {
        for (const t of teamRows ?? []) {
          if (t.name) teamNameById.set(t.id, t.name)
        }
      }
    }

    return {
      success: true,
      data: (distributions ?? []).map((d) => ({
        id:               d.id,
        agentId:          d.agent_id,
        // TOMBSTONE (2026-08-27, §1.1): this used to read `d.recipient_id` and
        // `d.recipient_name`. recipient_id is writer-less — the engine's ONLY
        // insert (lib/commission/waterfall/11-validate-persist.ts:164
        // distributionRows) writes distribution_type + agent_id / team_id and
        // has never named it; live-verified 2026-08-27 on hrvaqgvukzxfskkcrwbt:
        // 0 rows, no trigger, no pg_proc, no FK, no view touches it (m571
        // retires the column). recipient_name was worse: NOT A COLUMN on
        // commission_distributions at all, so `?? ""` rendered every recipient
        // cell as an empty string and masked the null id behind it. SURVIVORS:
        // agent_id / team_id + distribution_type — the columns the engine
        // actually stamps the recipient with, now resolved to display names above.
        recipientId:      d.agent_id ?? d.team_id ?? null,
        recipientName:    (d.agent_id ? agentNameById.get(d.agent_id) : undefined)
                            ?? (d.team_id ? teamNameById.get(d.team_id) : undefined)
                            ?? null,
        type:             d.distribution_type,
        calculatedAmount: d.calculated_amount,
        status:           d.status,
        paidAt:           d.paid_at,
      })),
    }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/**
 * recalculateCommissionState — Trigger cap recalculation + audit trail
 */
// ── Cap anniversary state (pure, testable) ──────────────────────────────────────
export interface CapRecordLite {
  cap_amount: number | null
  cap_paid_to_date: number | null
  is_capped: boolean | null
  anniversary_start: string
  anniversary_end: string
}
export interface CapState {
  isCapped: boolean
  capPaidToDate: number
  anniversaryStart: string
  anniversaryEnd: string
  /** The cap YEAR elapsed → the window advanced and the cap reset (the anniversary logic). */
  rolledOver: boolean
  /** Anything to persist (rollover or an is_capped flip). */
  changed: boolean
}

/**
 * PURE: the agent-cap state for `now`. A cap applies only while we're inside the anniversary year
 * AND the agent has paid their full cap. When the year has elapsed, the window ROLLS FORWARD by
 * whole years (handling multiple missed years) and the cap RESETS to 0 — the brokerage cap is an
 * annual reset, not a lifetime total. No cap configured (cap_amount ≤ 0) is never "capped".
 */
export function computeCapState(r: CapRecordLite, now: Date = new Date()): CapState {
  let start = new Date(r.anniversary_start)
  let end = new Date(r.anniversary_end)
  let capPaid = Number(r.cap_paid_to_date) || 0
  let rolledOver = false
  while (!isNaN(end.getTime()) && now.getTime() > end.getTime()) {
    start = new Date(start); start.setFullYear(start.getFullYear() + 1)
    end = new Date(end); end.setFullYear(end.getFullYear() + 1)
    capPaid = 0
    rolledOver = true
  }
  const capAmount = Number(r.cap_amount) || 0
  const withinYear = isNaN(end.getTime()) || now.getTime() <= end.getTime()
  const isCapped = capAmount > 0 && capPaid >= capAmount && withinYear
  const changed = rolledOver || isCapped !== !!r.is_capped
  return {
    isCapped, capPaidToDate: capPaid,
    anniversaryStart: isNaN(start.getTime()) ? r.anniversary_start : start.toISOString(),
    anniversaryEnd: isNaN(end.getTime()) ? r.anniversary_end : end.toISOString(),
    rolledOver, changed,
  }
}

export async function recalculateCommissionState(
  input: RecalculateCommissionStateInput
): Promise<KernelFinancialResult<{ recalculated: number; capped: number; updated_at: string }>> {
  const { ctx } = input
  // WAVE 159 (lane 159A1 — reach audit §7.2): no role check — any member rewrote every agent's cap state in the tenant (the
  // rollover resets cap_paid_to_date). agent_cap_tracking is a FINANCE table (m472: is_brokerage_finance_admin writes it), so
  // the finance tier only, the SESSION tenant only, and only the cap rows of agents the seat's reach covers (an office broker
  // their offices). Refused before any row is read.
  const brokerageId = ctx.brokerageId
  if (input.brokerageId && input.brokerageId !== brokerageId) return { success: false, error: "These are not your brokerage's books." }
  if (!isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
    return { success: false, error: "Only the brokerage's finance admins recalculate cap state." }
  }
  const supabase = createServiceClient()

  try {
    const reach = await resolveBooksListScope(supabase, ctx)
    if (!reach.ok) return { success: false, error: reach.error }
    if (!reach.scope.canWrite || booksListRefusal(reach.scope)) return { success: false, error: "Your seat does not keep these books." }

    // Fetch the agent_cap_tracking records in this seat's reach
    const { data: capTrackingRaw, error: capReadErr } = await supabase
      .from("agent_cap_tracking")
      .select("*")
      .eq("brokerage_id", brokerageId)
    if (capReadErr) return { success: false, error: `Cap state could not be read: ${capReadErr.message}` }
    const capTracking = ((capTrackingRaw ?? []) as Array<Record<string, any>>)
      .filter((r) => agentWorkInListScope(reach.scope, { brokerageId, agentId: r.agent_id ?? null }))

    // Anniversary cap logic: capped within the cap year once fully paid; the window rolls forward
    // and the cap RESETS when the anniversary year elapses (computeCapState — pure, tested).
    const now = new Date()
    let capped = 0
    // A refused cap write leaves the agent's cap state (and every split computed
    // from it) stale while this used to report the recalculation done — read each
    // error, and count rows so a write that matched nothing is not "updated".
    const capRefusals: string[] = []

    for (const record of capTracking ?? []) {
      const st = computeCapState(record as CapRecordLite, now)
      if (st.changed) {
        // The patch is built BEFORE the write so the statement is one awaited write with its { error } read in place.
        const capPatch = st.rolledOver
          ? { is_capped: st.isCapped, cap_paid_to_date: st.capPaidToDate, anniversary_start: st.anniversaryStart, anniversary_end: st.anniversaryEnd }
          : { is_capped: st.isCapped }
        const { data: capUpdated, error: capErr } = await supabase
          .from("agent_cap_tracking")
          .update(capPatch)
          .eq("id", record.id)
          .select("id")
        if (capErr) capRefusals.push(`${record.id}: ${capErr.message}`)
        else if ((capUpdated ?? []).length === 0) capRefusals.push(`${record.id}: matched no row`)
      }
      if (st.isCapped) capped++
    }
    if (capRefusals.length > 0) {
      return {
        success: false,
        error: `Cap recalculation incomplete — ${capRefusals.length} agent cap record(s) were not updated: ${capRefusals.slice(0, 3).join("; ")}`,
      }
    }

    // Emit lifecycle event
    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
        brokerageId: brokerageId, // NOT NULL (pass 5)
        entityType: "commission_state",
        entityId:   brokerageId,
        event:  KernelEvent.COMMISSION_STATE_RECALCULATED,
        metadata:    { recalculated: capTracking?.length ?? 0, capped },
        createdAt:  new Date().toISOString(),
        auditOnly: true,
      }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "commission_state_recalculated_echo", brokerageId: brokerageId, reason: "lifecycle echo of a completed recalculation; the cap rows are the record" })

    return {
      success: true,
      data: {
        recalculated: capTracking?.length ?? 0,
        capped,
        updated_at: new Date().toISOString(),
      },
    }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/**
 * markCommissionApproved — Transition status: pending → approved
 */
export async function markCommissionApproved(
  input: MarkCommissionApprovedInput
): Promise<KernelFinancialResult<{ commissionId: string; oldStatus: string; newStatus: string; approvedAt: string }>> {
  const { ctx, commissionId, brokerageId, approvedBy } = input
  const supabase = createServiceClient()

  try {
    // Guard: only brokerage users can approve
    if (!isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
      return { success: false, error: "Insufficient permissions to approve commissions" }
    }
    if (brokerageId !== ctx.brokerageId) return { success: false, error: "Commission not found" }

    // Fetch commission
    const { data: commission, error: commissionReadErr } = await supabase
      .from("agent_commissions")
      .select("*")
      .eq("id", commissionId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (commissionReadErr) return { success: false, error: `The commission could not be read: ${commissionReadErr.message}` }

    if (!commission) {
      return { success: false, error: "Commission not found" }
    }
    // WAVE 159 (lane 159A1, Q33): the commission's agent must be inside this seat's reach — an office broker approves their
    // offices' commissions, never another office's.
    const reach = await assertBooksReach(supabase, ctx, { pinned: true, agentId: (commission as { agent_id?: string | null }).agent_id ?? null }, "commission", { act: "deal" })
    if (!reach.ok) return { success: false, error: reach.error }

    const oldStatus = commission.status
    const newStatus = "approved"

    // Validate transition
    if (!COMMISSION_STATUS_TRANSITIONS[oldStatus]?.includes(newStatus)) {
      return { success: false, error: `Invalid status transition: ${oldStatus} → ${newStatus}` }
    }

    // Update status
    const approvedAt = new Date().toISOString()
    // A refused status transition used to return { success: true } — the caller,
    // the splits mirror and the deal stamp all then proceeded as if the
    // commission had been approved while the row stayed 'pending'.
    const { error: approveError } = await supabase
      .from("agent_commissions")
      .update({ status: newStatus, approved_at: approvedAt, approved_by: approvedBy })
      .eq("id", commissionId)
    if (approveError) {
      return { success: false, error: `Could not approve the commission: ${approveError.message}` }
    }

    // Mirror onto the splits ledger (same lifecycle, keyed by commission_id).
    await sentinelWrite(supabase, supabase.from("commission_splits").update({ status: "approved", updated_at: approvedAt }).eq("commission_id", commissionId), { table: "commission_splits", flow: "commission_splits_mirror_approved", brokerageId: brokerageId, reason: "mirror of agent_commissions (already approved, the source of truth); the tracking-drift reaper heals a single-sided miss — ledgered so the miss is visible" })

    // …and onto the deal stamp, so approval is visible on the retained record too.
    await syncAgentLedgerToStamp(supabase, {
      transaction_id: (commission as { transaction_id?: string | null }).transaction_id ?? null,
      agent_id:       (commission as { agent_id: string }).agent_id,
      status:         newStatus,
    })

    // Emit lifecycle event
    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
        brokerageId: brokerageId, // NOT NULL (pass 5)
        entityType: "agent_commission",
        entityId:   commissionId,
        event:  KernelEvent.COMMISSION_APPROVED,
        metadata:    { oldStatus, newStatus, approvedBy },
        createdAt:  approvedAt,
        // FANS OUT (wave 154, lane 154A3 — was auditOnly, so the reactor never heard an approval): Finance Manager's consumer
        // (lib/kernel/authority-reactions.ts reactToCommissionDecision) records whether the payout is releasable or what holds it.
      }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "commission_approved_echo", brokerageId: brokerageId, reason: "lifecycle echo after the approval landed" })

    return {
      success: true,
      data: { commissionId, oldStatus, newStatus, approvedAt },
    }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/**
 * markCommissionPaid — Transition status: approved → paid
 */
export async function markCommissionPaid(
  input: MarkCommissionPaidInput
): Promise<KernelFinancialResult<{ commissionId: string; paidAt: string; status: string }>> {
  const { ctx, commissionId, brokerageId, paidAt: paidAtInput, method } = input
  const supabase = createServiceClient()

  try {
    // Guard: only brokerage users can mark paid
    if (!isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
      return { success: false, error: "Insufficient permissions to mark commissions as paid" }
    }
    if (brokerageId !== ctx.brokerageId) return { success: false, error: "Commission not found" }

    // Fetch commission
    const { data: commission, error: commissionReadErr } = await supabase
      .from("agent_commissions")
      .select("*")
      .eq("id", commissionId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (commissionReadErr) return { success: false, error: `The commission could not be read: ${commissionReadErr.message}` }

    if (!commission) {
      return { success: false, error: "Commission not found" }
    }
    // WAVE 159 (lane 159A1, Q33): only a commission whose agent is inside this seat's reach.
    const reach = await assertBooksReach(supabase, ctx, { pinned: true, agentId: (commission as { agent_id?: string | null }).agent_id ?? null }, "commission", { act: "deal" })
    if (!reach.ok) return { success: false, error: reach.error }

    const oldStatus = commission.status
    const newStatus = "paid"

    // Validate transition
    if (!COMMISSION_STATUS_TRANSITIONS[oldStatus]?.includes(newStatus)) {
      return { success: false, error: `Invalid status transition: ${oldStatus} → ${newStatus}` }
    }

    const paidAt = paidAtInput ?? new Date().toISOString()

    // WHO SENDS THIS MONEY (wave 157, lane 157F; D15): an agent the TEAM pays on this deal is never marked paid by the brokerage.
    const route = await brokerageMayPayAgent(supabase, brokerageId, commission as Record<string, unknown>)
    if (!route.ok) return { success: false, error: route.error }

    // THE FUNDS-RECEIVED GATE (wave 143, lane 143C): a payout already INITIATED passed this gate when it was
    // initiated; a one-step record (initiation and record coincide) must pass it here. Fail closed, by name.
    // WAVE 144 (lane 144D, owner ruling 8): under the brokerage's PAYOUT SETTING — after receipt (the default) or at
    // closing as the broker-signed, delivered CDA authorizes (payoutReleaseGate).
    let advance: string | null = null
    if (!(commission as { payment_initiated_at?: string | null }).payment_initiated_at) {
      const inputs = await loadPayoutGateInputs(supabase, brokerageId, commission as Record<string, unknown>)
      if (!inputs.ok) return { success: false, error: inputs.error }
      const gate = payoutReleaseGate({ timing: inputs.timing, commission: commission as { deposit_received_at?: string | null }, cda: inputs.cda, closedVerified: inputs.closedVerified, advanceReason: input.advanceReason })
      if (!gate.ok) return { success: false, error: gate.error }
      advance = gate.advance ? gate.reason : null
    }

    // THE ONE PAYOUT TAIL (wave 157, lane 157F): the record + every consequence of it, shared with the settlement ledger's attested
    // door so a commission paid through either door leaves the same downstream state.
    const tail = await recordCommissionPaidTail(supabase, { commission: commission as Record<string, unknown>, commissionId, brokerageId, actorUserId: ctx.userId, paidAt, method: method ?? null, advance })
    if (!tail.ok) return { success: false, error: tail.error }

    return {
      success: true,
      data: { commissionId, paidAt, status: newStatus },
    }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

// ─── THE PAYMENT STATES AFTER APPROVAL (wave 142, lane 142C) ──────────────────────────────────
// Owner (2026-10-18): "payment_initiated · payment_recorded · payment_received/verified ·
// reconciled/settled. Manual agent receipt confirmation = attestation (amount, date, payer, method,
// evidence). QuickBooks match only against the ACTUAL connected integration." The four-value status
// stays the ledger's vocabulary (mirrored onto commission_splits + transaction_commissions); these
// three writers stamp the m787 columns the derived state (lib/commission/ledger-sync.ts
// deriveCommissionPaymentState) reads. Each one READS its refusal; a PGRST204 on an m787 column is
// reported by name (the migration is not applied), never swallowed.

const M787_COLUMNS = /payment_initiated_at|payment_received_at|payment_received_by|payment_received_attestation|reconciled_at|reconciled_by|reconciled_via|reconciled_reference/

function m787Refusal(message: string): string | null {
  return M787_COLUMNS.test(message) ? `m787 (agent_commissions payment-state columns) is not applied: ${message}` : null
}

async function readAgentCommissionRow(supabase: ReturnType<typeof createServiceClient>, commissionId: string, brokerageId: string) {
  const { data, error } = await supabase.from("agent_commissions").select("*").eq("id", commissionId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { row: null, error: `Commission read refused: ${error.message}` }
  if (!data) return { row: null, error: "Commission not found" }
  return { row: data as Record<string, unknown>, error: null }
}

/**
 * THE PAYOUT RELEASE GATE (wave 144, lane 144D; owner ruling 8) — lib/commission/ledger-sync.ts payoutFundsGate, under the
 * brokerage's payout SETTING (lib/transactions/cda-closing-policy.ts resolvePayoutTiming).
 *   after_brokerage_receipt (the default, and every undeclared brokerage): payoutFundsGate, unchanged — received, or an
 *     advance with a stated reason kept as evidence.
 *   at_closing_per_cda: title disburses the agent's share AT CLOSING as the CDA authorizes, so the brokerage's own receipt is
 *     not the trigger — the authorization is: the closing must be VERIFIED (the transaction closed / funded), the CDA
 *     broker-signed (status approved + broker_approved_at) AND delivered to title (sent_to_title_at). Missing any → refused by
 *     name. No advance exists in this mode: a closing-time payout without the CDA is not a closing-time payout.
 * Approval, initiation and verified receipt stay separate states (ledger-sync.ts deriveCommissionPaymentState); this decides
 * only whether a payout may be initiated / recorded. Proved through markCommissionPaid / initiateCommissionPayout
 * (scripts/concession-ledger-guard.ts), so no export exists only for a proof.
 */
/**
 * THE FINANCE MANAGER'S PAYOUT STANDING (wave 154, lane 154A3) — the decision the commission reactions ask
 * (lib/kernel/authority-reactions.ts reactToCommissionDecision, called from lib/kernel/event-reactor.ts on COMMISSION_DISPUTED /
 * COMMISSION_APPROVED / COMMISSION_PAID). Not a second gate: it reads the row tenant-pinned and, for an approved commission, asks
 * the SAME payoutReleaseGate + loadPayoutGateInputs the payout writers ask (no advance reason — an advance is a person's
 * stated choice at initiation, never inferred by a reaction). Read-only. A refused read is ok:false, never "releasable".
 */
export async function commissionPayoutStanding(
  supabase: ReturnType<typeof createServiceClient>,
  brokerageId: string,
  commissionId: string,
): Promise<{ ok: true; status: string; transactionId: string | null; initiated: boolean; paidAt: string | null; releasable: boolean; hold: string | null } | { ok: false; error: string }> {
  const { row, error } = await readAgentCommissionRow(supabase, commissionId, brokerageId)
  if (!row) return { ok: false, error: error ?? "Commission not found" }
  const status = String(row.status ?? "")
  const base = {
    status,
    transactionId: (row.transaction_id as string | null | undefined) ?? null,
    initiated: !!row.payment_initiated_at,
    paidAt: (row.paid_at as string | null | undefined) ?? null,
  }
  if (status !== "approved") {
    return { ok: true, ...base, releasable: false, hold: status === "paid" ? null : status === "disputed" ? "disputed: the payout writers refuse a disputed commission until it is resolved" : `not approved (status ${status})` }
  }
  const inputs = await loadPayoutGateInputs(supabase, brokerageId, row)
  if (!inputs.ok) return { ok: true, ...base, releasable: false, hold: inputs.error }
  const gate = payoutReleaseGate({ timing: inputs.timing, commission: row as { deposit_received_at?: string | null }, cda: inputs.cda, closedVerified: inputs.closedVerified })
  return { ok: true, ...base, releasable: gate.ok && !gate.advance, hold: gate.ok ? null : gate.error }
}

/** PURE (WAVE 157, 157J). The open statement re-verification marker on a CDA (field_values.statement_reverification), or null. */
function cdaStatementReverification(cda: { field_values?: unknown } | null): { document_id?: string | null } | null {
  const fv = cda?.field_values && typeof cda.field_values === "object" ? (cda.field_values as Record<string, unknown>) : null
  const m = fv?.statement_reverification as { required?: unknown; document_id?: string | null } | undefined
  return m && m.required === true ? m : null
}

function payoutReleaseGate(input: {
  timing: "at_closing_per_cda" | "after_brokerage_receipt"
  commission: { deposit_received_at?: string | null }
  cda?: { status?: string | null; broker_approved_at?: string | null; sent_to_title_at?: string | null; field_values?: unknown } | null
  closedVerified?: boolean
  advanceReason?: string | null
}): { ok: true; advance: boolean; reason: string | null } | { ok: false; error: string } {
  if (input.timing === "at_closing_per_cda") {
    if (!input.closedVerified) {
      return { ok: false, error: "closing_not_verified: payouts here are set to happen at closing — the payout follows the VERIFIED closing, which is not recorded on this transaction yet" }
    }
    const cda = input.cda ?? null
    if (!cda || (cda.status ?? "") !== "approved" || !cda.broker_approved_at) {
      return { ok: false, error: "cda_not_authorized: payouts here are set to happen at closing as the CDA authorizes — the CDA is not broker-signed yet" }
    }
    if (!cda.sent_to_title_at) {
      return { ok: false, error: "cda_not_delivered: the broker-signed CDA has not been delivered to title, so title has no authorization to disburse at closing" }
    }
    // WAVE 157 (157J — conflict (d)): a NEWER settlement statement / Closing Disclosure arrived after this CDA was approved
    // (lib/commission/cda-correction.ts holdCdaForChangedStatement). No payout moves on the old numbers until a finance admin or
    // compliance re-confirms the CDA against the new statement (reconfirmCdaAgainstStatement) — never an automatic rewrite of money.
    const rv = cdaStatementReverification(cda)
    if (rv) return { ok: false, error: `cda_reverification_required: the settlement statement changed after the CDA was approved (document ${rv.document_id ?? "unknown"}) — a finance admin or compliance re-confirms the CDA against the new statement before any payout` }
    return { ok: true, advance: false, reason: null }
  }
  return payoutFundsGate(input.commission, input.advanceReason)
}

/**
 * The inputs of the payout release gate (wave 144, lane 144D): the brokerage's payout setting and — only for a closing-time
 * brokerage — the deal's CDA and whether its closing is verified. Every read is tenant-pinned and a refusal is a refusal
 * (never "after receipt" by accident, never "authorized" by accident). select("*") on brokerages so the m850 column is read
 * once applied without naming it before (a 42703 would refuse every payout).
 */
async function loadPayoutGateInputs(
  supabase: ReturnType<typeof createServiceClient>,
  brokerageId: string,
  commission: Record<string, unknown>,
): Promise<
  | { ok: true; timing: "at_closing_per_cda" | "after_brokerage_receipt"; cda: { status?: string | null; broker_approved_at?: string | null; sent_to_title_at?: string | null; field_values?: unknown } | null; closedVerified: boolean }
  | { ok: false; error: string }
> {
  // WAVE 159 (lane Y3 — owner addendum 2026-12-09 §2A: "freeze suspicious payouts pending required authority"): the closed-deal
  // commission reconciler is asked FIRST, by every payout writer that shares this gate (markCommissionPaid,
  // initiateCommissionPayout, commissionPayoutStanding → the settlement ledger's brokerage legs). A deal in CLOSED — PAYOUT REVIEW
  // (missing / zero-unexplained / presumed-rate / conflicting / duplicate / changed obligations / an unreadable fact) pays nothing
  // until finance resolves it. The hold reads; it never writes and never decides an amount. It fails CLOSED.
  const heldTransactionId = (commission.transaction_id as string | null | undefined) ?? null
  if (heldTransactionId) {
    const { commissionExceptionHold } = await import("@/lib/finance/commission-leak-reaper")
    const hold = await commissionExceptionHold(supabase as never, brokerageId, heldTransactionId)
    if (hold.held) return { ok: false, error: hold.reason ?? "commission_exception: the deal's commission is under payout review" }
  }
  const { data: brk, error: brkErr } = await supabase.from("brokerages").select("*").eq("id", brokerageId).maybeSingle()
  if (brkErr) return { ok: false, error: `payout_policy_read_refused: ${brkErr.message}` }
  const b = (brk ?? {}) as { offers_cda?: boolean | null; commission_payout_timing?: unknown }
  const verdict = resolvePayoutTiming({ offersCda: b.offers_cda ?? null, payoutTiming: b.commission_payout_timing })
  if (verdict.finding) console.warn(`[financial] payout gate for brokerage ${brokerageId}: ${verdict.finding}`)
  if (verdict.timing !== "at_closing_per_cda") return { ok: true, timing: verdict.timing, cda: null, closedVerified: false }
  const transactionId = (commission.transaction_id as string | null | undefined) ?? null
  if (!transactionId) return { ok: false, error: "payout_unlinked: a closing-time payout needs the commission's transaction (and its CDA) — this commission has none" }
  const [txRes, cdaRes] = await Promise.all([
    supabase.from("transactions").select("id, status, stage").eq("id", transactionId).eq("brokerage_id", brokerageId).maybeSingle(),
    supabase.from("closing_disclosure_agreement").select("status, broker_approved_at, sent_to_title_at, field_values").eq("transaction_id", transactionId).eq("brokerage_id", brokerageId).maybeSingle(),
  ])
  if (txRes.error) return { ok: false, error: `payout_transaction_read_refused: ${txRes.error.message}` }
  if (cdaRes.error) return { ok: false, error: `payout_cda_read_refused: ${cdaRes.error.message}` }
  const tx = (txRes.data ?? null) as { status?: string | null; stage?: string | null } | null
  const closedVerified = !!tx && (tx.status === "closed" || tx.status === "funded" || tx.stage === "CLOSED")
  return { ok: true, timing: verdict.timing, cda: (cdaRes.data ?? null) as { status?: string | null; broker_approved_at?: string | null; sent_to_title_at?: string | null; field_values?: unknown } | null, closedVerified }
}

/**
 * THE ONE PAYOUT TAIL (wave 157, lane 157F — owner law "one canonical path"). Everything that follows the decision to record a
 * commission as paid: the agent_commissions record (status, paid_at, payment_method, payment_initiated_at), the advance evidence,
 * the commission_splits mirror, the seven-year transaction stamp, the COMMISSION_PAID echo, the disbursement lock over the ledger
 * (reconcileCommissionDisbursement → payment-tracker sweep + YTD), and the lifetime-conversion release. Called by markCommissionPaid
 * (after ITS gates: finance roster, transition, team-paid route, release gate) and by lib/commission/settlement-ledger.ts when an
 * attested payment completes the producing agent's FINAL leg (after ITS gates: the payer's authority + the release gate) — so the
 * paid state, the stamp, YTD and the lifetime release are identical whichever door recorded it.
 */
export async function recordCommissionPaidTail(
  supabase: ReturnType<typeof createServiceClient>,
  args: { commission: Record<string, unknown>; commissionId: string; brokerageId: string; actorUserId: string; paidAt: string; method: string | null; advance: string | null },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { commission, commissionId, brokerageId, actorUserId, paidAt, method, advance } = args
  const oldStatus = commission.status as string
  const newStatus = "paid"
    // Update status. THIS IS THE PAYOUT RECORD. A refused write here previously
    // returned success, and the splits ledger and the seven-year deal stamp were
    // then mirrored to 'paid' against a row still reading 'pending'.
    const { error: payError } = await supabase
      .from("agent_commissions")
      .update({
        status: newStatus, paid_at: paidAt, payment_method: method ?? null,
        // Wave 142 (142C): the payout instruction is INITIATED at latest when it is RECORDED. The stamp is
        // written only when the row carries the column (select("*") above returns every live column), so
        // this never names an absent column before m787 is applied — PGRST204 would refuse the whole payout.
        ...("payment_initiated_at" in (commission as Record<string, unknown>)
          ? { payment_initiated_at: (commission as { payment_initiated_at?: string | null }).payment_initiated_at ?? paidAt }
          : {}),
      })
      .eq("id", commissionId)
    if (payError) {
      return { ok: false, error: `Could not mark the commission paid: ${payError.message}` }
    }

    if (advance) await recordPayoutAdvance(supabase, { commission: commission as Record<string, unknown>, brokerageId, userId: actorUserId, reason: advance })

    // Mirror onto the splits ledger (same lifecycle, keyed by commission_id).
    await sentinelWrite(supabase, supabase.from("commission_splits").update({ status: "paid", paid_at: paidAt, updated_at: paidAt }).eq("commission_id", commissionId), { table: "commission_splits", flow: "commission_splits_mirror_paid", brokerageId: brokerageId, reason: "mirror of agent_commissions (already paid, the source of truth); the tracking-drift reaper heals a single-sided miss — ledgered so the miss is visible" })

    // Mirror onto the DEAL STAMP (transaction_commissions) — the record real-estate
    // retention keeps for seven years. Paying the agent here without stamping the
    // deal leaves that record saying "pending" forever, which is a false record.
    await syncAgentLedgerToStamp(supabase, {
      transaction_id: (commission as { transaction_id?: string | null }).transaction_id ?? null,
      agent_id:       (commission as { agent_id: string }).agent_id,
      status:         newStatus,
      paid_at:        paidAt,
    })

    // Emit lifecycle event
    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
        brokerageId: brokerageId, // NOT NULL (pass 5)
        entityType: "agent_commission",
        entityId:   commissionId,
        event:  KernelEvent.COMMISSION_PAID,
        metadata:    { oldStatus, newStatus, paidAt, method },
        createdAt:  paidAt,
        auditOnly: true,
      }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "commission_paid_echo", brokerageId: brokerageId, reason: "lifecycle echo after the payout record landed" })

    // TOMBSTONE (wave 143, lane 143C) — the payout-time write to agent_cap_tracking.cap_paid_to_date is GONE. It was a
    // SECOND writer of a ledger the calculation already advanced, and a wrong one on three counts: (1) the cap ledger
    // counts what the BROKERAGE collected from the agent (stage 07's amountTowardsCap), and this added the AGENT's
    // commission (agent_commissions.agent_commission, the generated gross x split) — a different quantity; (2) stage 11
    // had ALREADY advanced the ledger at calculation, so every payout counted the deal twice; (3) the update filtered
    // on agent + brokerage only — not on the anniversary window — so it moved EVERY window the agent has ever had.
    // Net effect: a cap reached early, the brokerage collecting less than its agreement, caused by recording a payment.
    // SURVIVOR: lib/commission/waterfall/11-validate-persist.ts:473 (the `Update cap tracking` block, one row by id, window
    // = the deal's, amountTowardsCap). Nothing is merged onto it: the payout-time write held no behaviour the
    // calculation-time write lacks.

    // THE ONE LOCK AT DISBURSEMENT — the earnings record is now paid; lock the LEDGER (commissions +
    // commission_distributions) for the same transaction in the same step, so the two trackings
    // converge on 'paid' at the real disbursement event, never at close. Best-effort — never fails the
    // payout; the tracking-drift reaper heals any single-sided miss.
    try {
      const transactionId = (commission as { transaction_id?: string | null }).transaction_id ?? null
      if (transactionId) {
        const { reconcileCommissionDisbursement } = await import("@/lib/commission/reconcile-tracking")
        await reconcileCommissionDisbursement(supabase, {
          transactionId,
          brokerageId,
          actorUserId: actorUserId,
          paidAt,
        })
      }
    } catch { /* ledger lock is best-effort; the reaper reconciles any miss */ }

    // LIFETIME CONVERSION HELD FOR THIS PAYOUT? (wave 142, lane 142C; owner: "CLOSED / PAYOUT PENDING
    // until payout verified where rules require"). A tenant whose policy holds the customer's lifetime
    // conversion until the agent is paid releases it HERE, through the ONE writer the close path uses
    // (lib/kernel/lifetime-conversion.ts) — idempotent, so a convert-at-close tenant is a no-op.
    try {
      const transactionId = (commission as { transaction_id?: string | null }).transaction_id ?? null
      if (transactionId) {
        const { releaseLifetimeConversionOnPayout } = await import("@/lib/kernel/lifetime-conversion")
        const released = await releaseLifetimeConversionOnPayout(supabase, { brokerageId, transactionId, actorUserId: actorUserId })
        for (const e of released.promotion?.errors ?? []) console.error(`[financial] lifetime release after payout: ${e}`)
      }
    } catch (e) { console.error("[financial] lifetime release after payout failed:", e instanceof Error ? e.message : String(e)) }

  return { ok: true }
}

/**
 * WAVE 157 (lane 157F; D15) — the brokerage pays an agent's commission itself only when that agent is NOT team-paid on the deal
 * (lib/commission/settlement-ledger.ts brokeragePayoutRoute: the executed team agreement, else the tenant's payment topology).
 * A route that cannot be read refuses (fail closed). Module-private: proved through markCommissionPaid / initiateCommissionPayout.
 */
async function brokerageMayPayAgent(
  supabase: ReturnType<typeof createServiceClient>,
  brokerageId: string,
  commission: Record<string, unknown>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { brokeragePayoutRoute } = await import("@/lib/commission/settlement-ledger")
  const r = await brokeragePayoutRoute(supabase as never, {
    brokerageId,
    transactionId: (commission.transaction_id as string | null | undefined) ?? null,
    agentId: String(commission.agent_id ?? ""),
    today: new Date().toISOString().slice(0, 10),
  })
  if (!r.ok) return { ok: false, error: r.error }
  if (r.teamPaid) {
    return { ok: false, error: "team_paid_agent: on this deal the agent's team pays the agent — record the brokerage's payment to the team on the settlement panel; the agent's commission reads paid when the team records paying them" }
  }
  return { ok: true }
}

/** Evidence that a payout went ahead of the recorded funds: WHO stated WHY (an activity on the deal, never silent). */
async function recordPayoutAdvance(
  supabase: ReturnType<typeof createServiceClient>,
  args: { commission: Record<string, unknown>; brokerageId: string; userId: string; reason: string },
): Promise<void> {
  await sentinelWrite(supabase, supabase.from("activities").insert({
    brokerage_id: args.brokerageId,
    transaction_id: (args.commission.transaction_id as string | null) ?? null,
    agent_id: (args.commission.agent_id as string | null) ?? null,
    entity_type: "agent_commission",
    activity_type: "commission_payout_advance",
    title: "Payout released ahead of the recorded funds",
    description: `A finance admin released this payout before the title company's payment was recorded as received. Reason: ${args.reason}`,
    status: "completed",
    completed_at: new Date().toISOString(),
    priority: "high",
    notes: JSON.stringify({ commission_id: args.commission.id ?? null, advanced_by: args.userId, reason: args.reason }),
  }), { table: "activities", flow: "commission_payout_advance_activity", brokerageId: args.brokerageId, reason: "evidence trail of an advance; the payout record itself already landed" })
}

export interface InitiateCommissionPayoutInput {
  ctx:          FinancialActorContext
  commissionId: string
  brokerageId:  string
  /** How the brokerage is paying the agent — the owner's two instruments. */
  method:       "check" | "direct_deposit"
  /** Check number / ACH batch reference, when known. */
  reference?:   string | null
  initiatedAt?: string
  /** Initiate AHEAD of the recorded funds (wave 143): the reason a finance admin states; kept as evidence. See payoutFundsGate. */
  advanceReason?: string | null
  /** WAVE 155 (155R8): who stated this decision when it is NOT the session user's own click (a model / inbound proposal states
   *  `trustClass`; the sink rule then holds it unless a named verification cleared it). Absent = the finance admin's session. */
  origin?: Pick<ActionContext, "trustClass" | "sink" | "cycle"> | null
}

/**
 * initiateCommissionPayout — the brokerage ISSUED the payout instruction (a check cut, a direct deposit
 * submitted) on an APPROVED commission; the ledger has not posted it yet (that is markCommissionPaid).
 * Finance admins only; an already-initiated row is reported as such, not re-stamped.
 */
export async function initiateCommissionPayout(
  input: InitiateCommissionPayoutInput,
): Promise<KernelFinancialResult<{ commissionId: string; initiatedAt: string; alreadyInitiated: boolean }>> {
  const { ctx, commissionId, brokerageId } = input
  const supabase = createServiceClient()
  // WAVE 155 (lane 155R8, directive D 152) — THE ONE DECISION RECORD AT THE PAYOUT SINK: the pure sink rule decides before the
  // finance roster, the release gate and the stamp (an untrusted origin with no recorded verification is HELD — one
  // `commission.decision.wait` row, nothing read, nothing stamped); an allowed call is claimed → run → settled on ONE row whose
  // detail.governance names trust class, risk class, approval basis and the release gate. Round trips: claim + settle (refusal: 1).
  const trustClass = input.origin?.trustClass ?? "authorized_human"
  const approvalBasis = input.origin?.sink?.verification?.kind === "authorized_human" ? "human_approval" : "policy_permitted"
  return ledgerToolCall<KernelFinancialResult<{ commissionId: string; initiatedAt: string; alreadyInitiated: boolean }>>({
    brokerageId, action: "commission.payout.initiate", channel: "payout_sink", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId },
    subject: { type: "agent_commission", id: commissionId }, riskClass: "IRREVERSIBLE", systemSource: "commission_payout", reasonCode: "HUMAN_REQUESTED",
    policyKey: "commission_payout_policy", cycle: input.origin?.cycle ?? null, trustClass, approvalBasis,
    dependencies: [{ type: "agent_commission", id: commissionId, version: null }],
    sink: input.origin?.sink ?? null,
    detail: { method: input.method, advance: !!input.advanceReason, governance: governanceRecord({
      plane: "tool_boundary", verdict: "allow", scope: { brokerageId, userId: ctx.userId }, actor: { type: "user", id: ctx.userId },
      entity: { type: "agent_commission", id: commissionId, version: null }, objective: "commission.payout.initiate",
      policyConstraints: ["sink rule (D 152): irreversible payout", "isBrokerageFinanceAdmin", "payoutReleaseGate (funds received / closing-time CDA)"],
      rationale: `payout instruction at the sink; origin ${trustClass}`, trustClass, approvalBasis, verification: input.origin?.sink?.verification ?? null,
    }) },
  }, async () => {
  try {
    if (!isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
      return { success: false, error: "Insufficient permissions to initiate a payout" }
    }
    if (input.method !== "check" && input.method !== "direct_deposit") return { success: false, error: "payout_method_invalid: check or direct_deposit" }
    if (brokerageId !== ctx.brokerageId) return { success: false, error: "Commission not found" }
    const { row, error } = await readAgentCommissionRow(supabase, commissionId, brokerageId)
    if (!row) return { success: false, error: error ?? "Commission not found" }
    // WAVE 159 (lane 159A1, Q33): only a commission whose agent is inside this seat's reach — before the release gate or a stamp.
    const reach = await assertBooksReach(supabase, ctx, { pinned: true, agentId: (row.agent_id as string | null) ?? null }, "commission", { act: "deal" })
    if (!reach.ok) return { success: false, error: reach.error }
    if (row.status === "paid" || row.payment_initiated_at) {
      return { success: true, data: { commissionId, initiatedAt: String(row.payment_initiated_at ?? row.paid_at ?? ""), alreadyInitiated: true } }
    }
    if (row.status !== "approved") return { success: false, error: `A payout is initiated only on an APPROVED commission (status: ${String(row.status)})` }
    const route = await brokerageMayPayAgent(supabase, brokerageId, row)
    if (!route.ok) return { success: false, error: route.error }
    // THE FUNDS-RECEIVED GATE (wave 143, lane 143C): the brokerage pays the agent from funds it has RECEIVED, or states why not.
    // WAVE 144 (lane 144D, owner ruling 8): or — when the brokerage's setting is closing-time payout — as the broker-signed,
    // delivered CDA authorizes at the verified closing (payoutReleaseGate).
    const inputs = await loadPayoutGateInputs(supabase, brokerageId, row)
    if (!inputs.ok) return { success: false, error: inputs.error }
    const gate = payoutReleaseGate({ timing: inputs.timing, commission: row as { deposit_received_at?: string | null }, cda: inputs.cda, closedVerified: inputs.closedVerified, advanceReason: input.advanceReason })
    if (!gate.ok) return { success: false, error: gate.error }
    const initiatedAt = input.initiatedAt ?? new Date().toISOString()
    const { data: stamped, error: stampErr } = await supabase
      .from("agent_commissions")
      .update({ payment_initiated_at: initiatedAt, payment_method: input.method, updated_at: initiatedAt })
      .eq("id", commissionId)
      .eq("brokerage_id", brokerageId)
      .select("id")
    if (stampErr) return { success: false, error: m787Refusal(stampErr.message) ?? `Could not record the payout initiation: ${stampErr.message}` }
    if (!stamped || stamped.length === 0) return { success: false, error: "Commission not found" }
    if (gate.advance && gate.reason) await recordPayoutAdvance(supabase, { commission: row, brokerageId, userId: ctx.userId, reason: gate.reason })
    await sentinelWrite(supabase, supabase.from("activities").insert({
      brokerage_id: brokerageId,
      transaction_id: (row.transaction_id as string | null) ?? null,
      agent_id: (row.agent_id as string | null) ?? null,
      entity_type: "agent_commission",
      activity_type: "commission_payment_initiated",
      title: `Payout initiated by ${input.method === "check" ? "check" : "direct deposit"}`,
      description: `${input.reference ? `Reference ${input.reference}. ` : ""}Initiated by the brokerage; the ledger posts the payment when it is recorded.`,
      status: "completed",
      completed_at: initiatedAt,
      priority: "medium",
      notes: JSON.stringify({ commission_id: commissionId, method: input.method, reference: input.reference ?? null, initiated_by: ctx.userId }),
    }), { table: "activities", flow: "commission_payment_initiated_activity", brokerageId, reason: "evidence trail of the initiation; the stamp on the row already landed" })
    return { success: true, data: { commissionId, initiatedAt, alreadyInitiated: false } }
  } catch (e) {
    return { success: false, error: String(e) }
  }
  })
}

export interface AttestCommissionReceivedInput {
  ctx:          FinancialActorContext
  commissionId: string
  brokerageId:  string
  attestation: {
    amount:       number
    /** ISO date the money arrived. */
    receivedAt:   string
    payer:        string
    method:       "check" | "direct_deposit" | "wire" | "other"
    reference?:   string | null
    evidenceUrl?: string | null
  }
}

/**
 * attestCommissionReceived — the AGENT's manual receipt confirmation: an ATTESTATION (amount, date,
 * payer, method, reference, evidence) on a PAID commission, by the agent who owns the row or a finance
 * admin on their behalf. The attested amount is compared with the ledger's net (said on the record as
 * amount_matches_ledger, never silently corrected). Idempotent: a second attestation is refused by name.
 */
export async function attestCommissionReceived(
  input: AttestCommissionReceivedInput,
): Promise<KernelFinancialResult<{ commissionId: string; receivedAt: string; amountMatchesLedger: boolean }>> {
  const { ctx, commissionId, brokerageId, attestation } = input
  const supabase = createServiceClient()
  try {
    if (brokerageId !== ctx.brokerageId) return { success: false, error: "Commission not found" }
    const { row, error } = await readAgentCommissionRow(supabase, commissionId, brokerageId)
    if (!row) return { success: false, error: error ?? "Commission not found" }
    const ownRow = !!ctx.agentId && ctx.agentId === row.agent_id
    if (!ownRow && !isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
      return { success: false, error: "Only the agent who owns this commission (or a finance admin on their behalf) can attest its receipt" }
    }
    // WAVE 159 (lane 159A1, Q33): a finance admin attests on behalf of an agent inside their reach only.
    if (!ownRow) {
      const reach = await assertBooksReach(supabase, ctx, { pinned: true, agentId: (row.agent_id as string | null) ?? null }, "commission", { act: "deal" })
      if (!reach.ok) return { success: false, error: reach.error }
    }
    if (row.status !== "paid") return { success: false, error: `Receipt is attested on a PAID commission (status: ${String(row.status)})` }
    if (row.payment_received_at) return { success: false, error: `already_attested at ${String(row.payment_received_at)}` }
    const amount = Number(attestation.amount)
    if (!Number.isFinite(amount) || amount <= 0) return { success: false, error: "attestation.amount must be a positive number" }
    if (!attestation.receivedAt || Number.isNaN(Date.parse(attestation.receivedAt))) return { success: false, error: "attestation.receivedAt must be a date" }
    if (!attestation.payer?.trim()) return { success: false, error: "attestation.payer is required" }
    if (!["check", "direct_deposit", "wire", "other"].includes(attestation.method)) return { success: false, error: "attestation.method invalid" }
    const ledgerNet = Number(row.net_to_agent ?? row.agent_commission ?? NaN)
    const amountMatchesLedger = Number.isFinite(ledgerNet) ? Math.abs(ledgerNet - amount) < 1 : false
    const now = new Date().toISOString()
    const record = {
      amount,
      received_at: attestation.receivedAt,
      payer: attestation.payer.trim(),
      method: attestation.method,
      reference: attestation.reference?.trim() || null,
      evidence_url: attestation.evidenceUrl?.trim() || null,
      attested_by: ctx.userId,
      attested_at: now,
      on_behalf: !ownRow,
      ledger_net: Number.isFinite(ledgerNet) ? ledgerNet : null,
      amount_matches_ledger: amountMatchesLedger,
    }
    const { data: stamped, error: stampErr } = await supabase
      .from("agent_commissions")
      .update({ payment_received_at: attestation.receivedAt, payment_received_by: ctx.userId, payment_received_attestation: record, updated_at: now })
      .eq("id", commissionId)
      .eq("brokerage_id", brokerageId)
      .select("id")
    if (stampErr) return { success: false, error: m787Refusal(stampErr.message) ?? `Could not record the attestation: ${stampErr.message}` }
    if (!stamped || stamped.length === 0) return { success: false, error: "Commission not found" }
    if (!amountMatchesLedger) {
      // The agent says a different amount arrived than the ledger paid — the finance seats hear it now.
      try {
        const { notifyBrokerageAdmins } = await import("@/lib/notifications/brokerage-admins")
        await notifyBrokerageAdmins(supabase as never, brokerageId, {
          type: "commission_receipt_mismatch",
          title: "Agent attested a different payout amount",
          body: `The agent attested receiving $${amount.toLocaleString("en-US")} (${attestation.method}, ${attestation.payer.trim()}); the ledger paid $${Number.isFinite(ledgerNet) ? ledgerNet.toLocaleString("en-US") : "unknown"}. Review before reconciling.`,
          entityType: "agent_commission",
          entityId: commissionId,
          priority: "high",
        })
      } catch (e) { console.error("[financial] receipt-mismatch notice failed:", e instanceof Error ? e.message : String(e)) }
    }
    return { success: true, data: { commissionId, receivedAt: attestation.receivedAt, amountMatchesLedger } }
  } catch (e) {
    return { success: false, error: String(e) }
  }
}

export interface ReconcileCommissionPaymentInput {
  ctx:          FinancialActorContext
  commissionId: string
  brokerageId:  string
  /** quickbooks = matched against the ACTUAL connected integration's confirmed export; manual = a bank / statement reference. */
  via:          "quickbooks" | "manual"
  reference?:   string | null
}

/**
 * reconcileCommissionPayment — the payout is RECONCILED. Via 'quickbooks' only when the row carries
 * quickbooks_synced_at (the export the connected integration confirmed — a bookkeeping entry is never
 * verified funds, and nothing is matched against an integration that is not connected); via 'manual'
 * with a bank / statement reference. Finance admins only, on a PAID row; idempotent by name.
 */
export async function reconcileCommissionPayment(
  input: ReconcileCommissionPaymentInput,
): Promise<KernelFinancialResult<{ commissionId: string; reconciledAt: string; via: "quickbooks" | "manual" }>> {
  const { ctx, commissionId, brokerageId } = input
  const supabase = createServiceClient()
  try {
    if (!isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
      return { success: false, error: "Insufficient permissions to reconcile a payout" }
    }
    if (input.via !== "quickbooks" && input.via !== "manual") return { success: false, error: "via must be quickbooks or manual" }
    if (brokerageId !== ctx.brokerageId) return { success: false, error: "Commission not found" }
    const { row, error } = await readAgentCommissionRow(supabase, commissionId, brokerageId)
    if (!row) return { success: false, error: error ?? "Commission not found" }
    // WAVE 159 (lane 159A1, Q33): only a commission whose agent is inside this seat's reach.
    const reach = await assertBooksReach(supabase, ctx, { pinned: true, agentId: (row.agent_id as string | null) ?? null }, "commission", { act: "deal" })
    if (!reach.ok) return { success: false, error: reach.error }
    if (row.status !== "paid") return { success: false, error: `Only a PAID commission is reconciled (status: ${String(row.status)})` }
    if (row.reconciled_at) return { success: false, error: `already_reconciled at ${String(row.reconciled_at)} via ${String(row.reconciled_via)}` }
    const reference = input.reference?.trim() || null
    if (input.via === "quickbooks") {
      if (!row.quickbooks_synced_at) return { success: false, error: "quickbooks_not_synced: this commission has no confirmed QuickBooks export to match against — reconcile manually with a statement reference, or sync it first" }
    } else if (!reference || reference.length < 3) {
      return { success: false, error: "A manual reconciliation needs a bank / statement reference" }
    }
    const now = new Date().toISOString()
    const { data: stamped, error: stampErr } = await supabase
      .from("agent_commissions")
      .update({ reconciled_at: now, reconciled_by: ctx.userId, reconciled_via: input.via, reconciled_reference: input.via === "quickbooks" ? (reference ?? String(row.quickbooks_export_id ?? "")) || null : reference, updated_at: now })
      .eq("id", commissionId)
      .eq("brokerage_id", brokerageId)
      .select("id")
    if (stampErr) return { success: false, error: m787Refusal(stampErr.message) ?? `Could not record the reconciliation: ${stampErr.message}` }
    if (!stamped || stamped.length === 0) return { success: false, error: "Commission not found" }
    return { success: true, data: { commissionId, reconciledAt: now, via: input.via } }
  } catch (e) {
    return { success: false, error: String(e) }
  }
}

/**
 * markCommissionDisputed — the AGENT (or a broker on their behalf) disputes a commission they believe
 * is wrong (bad split, wrong amount, missing adjustment). Transition pending|approved → disputed with
 * a required reason. Gated: the OWNING agent, or a broker/admin. A paid commission can't be disputed
 * here (money already moved — that's a clawback, out of scope). Emits COMMISSION_DISPUTED.
 */
export async function markCommissionDisputed(input: {
  ctx: FinancialActorContext
  commissionId: string
  brokerageId: string
  reason: string
}): Promise<KernelFinancialResult<{ commissionId: string; status: string }>> {
  const { ctx, commissionId, brokerageId, reason } = input
  const supabase = createServiceClient()
  try {
    const trimmed = (reason ?? "").trim()
    if (trimmed.length < 5) return { success: false, error: "A dispute reason is required" }

    if (brokerageId !== ctx.brokerageId) return { success: false, error: "Commission not found" }
    const { data: commission, error: commissionReadErr } = await supabase
      .from("agent_commissions")
      .select("id, agent_id, status")
      .eq("id", commissionId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (commissionReadErr) return { success: false, error: `The commission could not be read: ${commissionReadErr.message}` }
    if (!commission) return { success: false, error: "Commission not found" }

    // Gate: the owning agent, or a broker/admin.
    const isOwner = ctx.agentId != null && ctx.agentId === commission.agent_id
    const isBroker = isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })
    if (!isOwner && !isBroker) return { success: false, error: "Only the owning agent or a broker can dispute this commission" }
    // WAVE 159 (lane 159A1, Q33): a broker disputes on behalf of an agent inside their reach only.
    if (!isOwner) {
      const reach = await assertBooksReach(supabase, ctx, { pinned: true, agentId: commission.agent_id ?? null }, "commission", { act: "deal" })
      if (!reach.ok) return { success: false, error: reach.error }
    }

    if (!COMMISSION_STATUS_TRANSITIONS[commission.status]?.includes("disputed")) {
      return { success: false, error: `Cannot dispute a ${commission.status} commission` }
    }

    const now = new Date().toISOString()
    // A dispute that reports success without landing leaves the agent believing
    // their objection is on the record when the row is untouched.
    const { error: disputeError } = await supabase
      .from("agent_commissions")
      .update({ status: "disputed", dispute_reason: trimmed, disputed_at: now, disputed_by: ctx.userId, dispute_resolution: null, dispute_resolved_at: null, updated_at: now })
      .eq("id", commissionId)
    if (disputeError) {
      return { success: false, error: `Could not file the dispute: ${disputeError.message}` }
    }

    // Mirror onto the splits ledger (same lifecycle, keyed by commission_id).
    await sentinelWrite(supabase, supabase.from("commission_splits").update({ status: "disputed", updated_at: now }).eq("commission_id", commissionId), { table: "commission_splits", flow: "commission_splits_mirror_disputed", brokerageId: brokerageId, reason: "mirror of agent_commissions (dispute already filed, the source of truth); ledgered so the miss is visible" })

    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      brokerageId: brokerageId, // NOT NULL (pass 5)
      entityType: "agent_commission", entityId: commissionId,
      event: KernelEvent.COMMISSION_DISPUTED, metadata: { reason: trimmed, disputedBy: ctx.userId }, createdAt: now,
      // FANS OUT (wave 154, lane 154A3 — was auditOnly): Finance Manager's consumer verifies the payout hold, opens ONE deal task
      // and escalates a payout already in flight (lib/kernel/authority-reactions.ts reactToCommissionDecision).
    }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "commission_disputed_echo", brokerageId: brokerageId, reason: "lifecycle echo after the dispute landed" })

    return { success: true, data: { commissionId, status: "disputed" } }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/**
 * resolveCommissionDispute — a broker resolves a disputed commission: UPHELD/CORRECTED → approved
 * (the amount stands or was fixed and is now authorized), or REOPENED → pending (send it back through
 * calc/approval). Broker/admin only. Transition disputed → approved|pending.
 */
export async function resolveCommissionDispute(input: {
  ctx: FinancialActorContext
  commissionId: string
  brokerageId: string
  resolution: "upheld" | "corrected" | "reopened"
  notes?: string
}): Promise<KernelFinancialResult<{ commissionId: string; status: string }>> {
  const { ctx, commissionId, brokerageId, resolution, notes } = input
  const supabase = createServiceClient()
  try {
    if (!isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
      return { success: false, error: "Only a broker can resolve a dispute" }
    }
    if (brokerageId !== ctx.brokerageId) return { success: false, error: "Commission not found" }
    const { data: commission, error: commissionReadErr } = await supabase
      .from("agent_commissions")
      .select("id, status, agent_id")
      .eq("id", commissionId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (commissionReadErr) return { success: false, error: `The commission could not be read: ${commissionReadErr.message}` }
    if (!commission) return { success: false, error: "Commission not found" }
    // WAVE 159 (lane 159A1, Q33): only a commission whose agent is inside this seat's reach.
    const reach = await assertBooksReach(supabase, ctx, { pinned: true, agentId: (commission as { agent_id?: string | null }).agent_id ?? null }, "commission", { act: "deal" })
    if (!reach.ok) return { success: false, error: reach.error }
    if (commission.status !== "disputed") return { success: false, error: "Only a disputed commission can be resolved" }

    const nextStatus = resolution === "reopened" ? "pending" : "approved"
    if (!COMMISSION_STATUS_TRANSITIONS["disputed"].includes(nextStatus)) {
      return { success: false, error: `Invalid resolution transition disputed → ${nextStatus}` }
    }

    const now = new Date().toISOString()
    // Resolving a dispute moves money back into the payable lifecycle; a refused
    // write reported as resolved leaves the commission stuck on 'disputed'.
    const { error: resolveError } = await supabase
      .from("agent_commissions")
      .update({
        status: nextStatus,
        dispute_resolution: resolution,
        dispute_resolved_at: now,
        dispute_resolved_by: ctx.userId,
        ...(nextStatus === "approved" ? { approved_at: now, approved_by: ctx.userId } : {}),
        updated_at: now,
      })
      .eq("id", commissionId)
    if (resolveError) {
      return { success: false, error: `Could not resolve the dispute: ${resolveError.message}` }
    }

    // Mirror onto the splits ledger (same lifecycle, keyed by commission_id).
    await sentinelWrite(supabase, supabase.from("commission_splits").update({ status: nextStatus, updated_at: now }).eq("commission_id", commissionId), { table: "commission_splits", flow: "commission_splits_mirror_dispute_resolved", brokerageId: brokerageId, reason: "mirror of agent_commissions (resolution already landed, the source of truth); ledgered so the miss is visible" })

    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      brokerageId: brokerageId, // NOT NULL (pass 5)
      entityType: "agent_commission", entityId: commissionId,
      event: nextStatus === "approved" ? KernelEvent.COMMISSION_APPROVED : KernelEvent.COMMISSION_CALCULATED,
      metadata: { dispute_resolution: resolution, notes: notes ?? null, resolvedBy: ctx.userId }, createdAt: now,
      // An APPROVED resolution fans out (wave 154, lane 154A3) so the consumer records the payout standing and closes the dispute
      // task; a reopen (COMMISSION_CALCULATED) stays an audit echo, as before.
      auditOnly: nextStatus !== "approved",
    }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "commission_dispute_resolved_echo", brokerageId: brokerageId, reason: "lifecycle echo after the resolution landed" })

    return { success: true, data: { commissionId, status: nextStatus } }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

// TOMBSTONE (orphan doctrine §1.1 — merge, then delete; wave 152, lane 152D)
// `createExpenseRecord` deleted — a second business_expenses writer beside the ruled survivor.
// SURVIVOR: app/actions/financials.ts:logScopedExpense (the ONE writer for agent / team / brokerage scope; wave-27 ruling).
// Its only path in was app/actions/financial-kernel.ts createExpenseRecordAction ← app/actions/ai-financial-management.ts
// createExpense ← the expenses-page dialog, which could not save (its Title-case categories were refused by this
// function's own lowercase list). MERGED FIRST onto the survivor: the audit-only EXPENSE_CREATED lifecycle echo. The
// survivor already carried the rest (session actor + tenant, the brokerage-money roster for another agent's ledger, the
// named agent proved inside the caller's tenant, brokerage_id stamped at the insert, team scope, the accounting push).
export async function createCommissionRecord(
  input: CreateCommissionRecordInput
): Promise<KernelFinancialResult<CreatedCommissionRecord>> {
  const { ctx, agentId, transactionId, grossCommission, splitPercentage, brokerageFee, franchiseFee, additionalFees, closeDate, side } = input
  // WAVE 159 (lane 159A1 — reach audit §7.2, reported by two auditors): NO ROLE CHECK. Any signed-in member inserted a
  // commission for ANY agent id with a gross and split of their choosing, and the insert advanced that agent's cap ledger at
  // once. The row-security twin has refused this since m427/m472 ("writes are brokerage-admin only" — an agent who can write
  // their own gross_commission is the worst residue m427 names); this SERVICE-client path bypassed it. Now, BEFORE any read:
  // the finance tier (isBrokerageFinanceAdmin — the roster or the m526 principal); the producing agent inside the seat's reach
  // (assertBooksReach — an office broker their offices; an agents id outside the session tenant refuses); and the deal inside
  // the SESSION tenant (a commission is never filed against another brokerage's transaction).
  if (!ctx.brokerageId) return { success: false, error: "Missing brokerage context" }
  if (!isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
    return { success: false, error: "Commission records are filed by the brokerage's finance admins. Ask your broker to record this commission." }
  }
  if (!agentId || !transactionId) return { success: false, error: "Name the agent and the deal this commission belongs to." }
  const supabase = createServiceClient()

  try {
    const reach = await assertBooksReach(supabase, ctx, { agentId }, "commission", { act: "deal" })
    if (!reach.ok) return { success: false, error: reach.error }
    const { data: deal, error: dealErr } = await supabase.from("transactions").select("id").eq("id", transactionId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (dealErr) return { success: false, error: `The deal could not be read — nothing was recorded: ${dealErr.message}` }
    if (!deal) return { success: false, error: "That deal is not in your brokerage." }

    // THE CAP POSITION (wave 159, lane 159A1 — review finding R2A-02). This read used to be the counter alone, unchecked:
    // agent_cap_tracking.cap_paid_to_date ≥ cap_amount waived the brokerage's whole share — and the agent's own seat and their
    // team lead may write both columns over REST (m1378, owner-held). The position is now DERIVED from what finance posted
    // (lib/commission/cap-resolver.ts deriveCapPosition — this agent's agent_commissions in the cycle containing the deal's
    // close date, against the cap on the agent's recorded terms) and compared with the counter. An unreadable ledger refuses
    // the record (nothing is written); a disagreement is computed on the posted records and sent to finance as an exception.
    // agentId is agents.id (getAgentContext).
    const capAsOf = String(closeDate ?? new Date().toISOString()).slice(0, 10)
    const capRead = await deriveCapPosition(supabase, { brokerageId: ctx.brokerageId, agentId, asOf: capAsOf })
    if (!capRead.ok) return { success: false, error: `Nothing was recorded: ${capRead.error}` }
    const capPosition = capRead.position

    const agentSplit = splitPercentage
    const flatBrokerageFee = brokerageFee || 0
    const franchisePct = franchiseFee || 0

    let additionalFeesTotal = 0
    const feeBreakdown: Array<{ name: string; amount: number; type: string }> = []

    if (flatBrokerageFee > 0) {
      feeBreakdown.push({ name: "Brokerage Fee", amount: flatBrokerageFee, type: "flat" })
      additionalFeesTotal += flatBrokerageFee
    }

    if (franchisePct > 0) {
      const franchiseAmount = grossCommission * (franchisePct / 100)
      feeBreakdown.push({ name: "Franchise Fee", amount: franchiseAmount, type: "percentage" })
      additionalFeesTotal += franchiseAmount
    }

    if (additionalFees?.length) {
      for (const fee of additionalFees) {
        feeBreakdown.push({ name: fee.name, amount: fee.amount, type: "flat" })
        additionalFeesTotal += fee.amount
      }
    }

    const brokerageShare = grossCommission * ((100 - agentSplit) / 100)
    const agentGross = grossCommission * (agentSplit / 100)
    const agentNetBase = agentGross - additionalFeesTotal

    // Waived only when the POSTED records reach the cap the recorded terms state — never on the counter alone.
    const cappedAmount = capPosition.capReached ? brokerageShare : 0

    const agentNet = agentNetBase + cappedAmount

    // A DISAGREEMENT IS AN EXCEPTION FOR FINANCE, recorded BEFORE any money row (law 5: who, why, which rule, both numbers). The
    // split above is computed on the posted records; the exception says so. A ledger that refuses the claim refuses the record
    // (the cycle keys it on this deal and these numbers, so a retry replays rather than raising it twice).
    let capNote: string | null = null
    if (capPosition.discrepancies.length > 0) {
      capNote = `${capPosition.discrepancies.map((d) => d.words).join(" ")} ${capPosition.capReached
        ? "The cap was applied because the posted records reach it."
        : "The brokerage's share was taken as normal — the cap was not applied on the counter alone."} Finance has been sent an exception to review.`
      type Flagged = { ok: boolean; why?: string }
      const flagged = await withActionLedger<Flagged>(
        {
          brokerageId: ctx.brokerageId,
          action: "finance.cap_position.flagged",
          actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null },
          subject: { type: "agent_cap_tracking", id: capPosition.trackingId ?? agentId, ref: transactionId },
          reasonCode: "STAFF_ALERT",
          reasonDetail: capNote.slice(0, 500),
          cycle: `${transactionId}:${capPosition.storedPaidToDate ?? "null"}/${capPosition.derivedPaidToDate}/${capPosition.storedCapAmount ?? "null"}/${capPosition.capAmount ?? "null"}`,
          riskClass: "FINANCIAL",
          systemSource: "create_commission_record",
          detail: {
            severity: "high",
            exception: "cap_position_disagrees_with_posted_commissions",
            owner: "finance_manager",
            agent_id: agentId,
            transaction_id: transactionId,
            stored_paid_to_date: capPosition.storedPaidToDate,
            derived_paid_to_date: capPosition.derivedPaidToDate,
            stored_cap_amount: capPosition.storedCapAmount,
            applied_cap_amount: capPosition.capAmount,
            cap_amount_source: capPosition.capAmountSource,
            commissions_counted: capPosition.commissionsCounted,
            window: capPosition.window,
            discrepancies: capPosition.discrepancies,
            applied: { cap_reached: capPosition.capReached, capped_amount: cappedAmount, brokerage_share: brokerageShare },
            policy: "R2A-02: the cap is decided on the brokerage share finance posted (agent_commissions, commission_splits) and the agent's recorded commission terms — never on agent_cap_tracking alone, which the agent and their team lead can write",
          },
        },
        async (): Promise<Flagged> => ({ ok: true }),
        {
          settle: () => ({ status: "executed", outcome: "exception_raised" }),
          replay: (claim) => claim.kind === "replay"
            ? { ok: true }
            : { ok: false, why: claim.kind === "refused" ? `the exception could not be recorded (${claim.error})` : "an identical exception is already being recorded" },
        },
        { client: supabase },
      )
      if (!flagged.ok) {
        return { success: false, error: `Nothing was recorded: the agent's cap counter disagrees with the posted commission records and ${flagged.why ?? "the exception for finance could not be recorded"}. Please retry.` }
      }
    }

    // Canonical commission table for this module is agent_commissions (the
    // queue/approve/pay/summary commands all read it). Columns: agent_split_percent,
    // agent_commission (agent net), brokerage_commission, status ∈ pending→approved→paid.
    const { data: commission, error } = await supabase
      // agent_commission and brokerage_commission are GENERATED columns
      // (computed from gross_commission + agent_split_percent) — never inserted.
      .from("agent_commissions")
      .insert({
        brokerage_id: ctx.brokerageId,
        agent_id: agentId,
        transaction_id: transactionId,
        gross_commission: grossCommission,
        agent_split_percent: agentSplit,
        // THE DEAL'S CLOSE DATE WHEN THE CALLER HAS ONE. The `?? new Date()`
        // fallback is the OLD behaviour preserved for callers that pass nothing
        // — it means "we were not told when this closed, so we recorded when it
        // was filed". It is not a claim about the deal. See closeDate on
        // CreateCommissionRecordInput.
        close_date: closeDate ?? new Date().toISOString(),
        // Null = not recorded. Never inferred from the transaction.
        side: side ?? null,
        status: "pending",
      })
      .select("id")
      .maybeSingle()

    if (error || !commission) {
      return { success: false, error: error?.message || "Failed to create commission record" }
    }

    // OFFICE OF RECORD for the PRODUCING agent — `agentId`, not `ctx.userId`,
    // because a broker may be creating this record on an agent's behalf and the
    // deal was closed out of the AGENT's office. Resolved through the ONE
    // precedence rule (./resolve-user-office: users.location_id wins over
    // agents.location_id); an agent with no linked user takes the pure form of
    // that same rule rather than a second one written out here. Stamped on the
    // split below so a later office transfer cannot drag closed history with it
    // (owner ruling; see the OfficeProduction comment in
    // lib/intelligence/brokerage-pnl.ts, which reads this stamp).
    const { data: agentRow, error: agentOfficeErr } = await supabase
      .from("agents").select("user_id, location_id").eq("id", agentId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (agentOfficeErr) {
      // Never silently becomes "no office": that would file real money under
      // "No office assigned" on the owner's report and read as a real finding.
      console.error(`[createCommissionRecord] agent office read REFUSED for ${agentId}: ${agentOfficeErr.message}`)
    }
    const agentOffice = (agentRow as { user_id?: string | null; location_id?: string | null } | null) ?? null
    const office = agentOffice?.user_id
      ? await resolveUserOffice(supabase, agentOffice.user_id)
      : pickUserOffice(null, agentOffice?.location_id ?? null)
    // TEAM OF RECORD (wave 159 round QZ, lane QM2 — QZ12: "commission attribution preserved — add team_id attribution if
    // needed"): commission_splits carries no team column, and every team reader re-derived the team from the agent's CURRENT
    // membership, so a later team move dragged closed production onto the new team's board and off the old one's. The team the
    // ONE precedence rule names for the producing agent at this moment is stamped into the split's metadata (team_id +
    // team_source), exactly as the office above is stamped into location_id; lib/finance/team-pl-writer.ts reads it. An agent
    // with no linked user has no precedence answer here: no stamp (the readers fall back to the roster, as before).
    // WAVE 159 Dec 23 round B (lane MN2 — independent review A, P2-1): an agent on NO team at this moment is stamped with an
    // explicit team_id = null (team_source 'none'), so a later move onto a team cannot read this deal as "no record" and pay the
    // new team (lib/commission/agreement-terms.ts resolveTeamOfRecord honours the null). Only when every read behind the answer
    // succeeded: a "no team" a refused read produced is no stamp at all, as before.
    const team = agentOffice?.user_id ? await resolveUserTeam(supabase, agentOffice.user_id, agentId) : null
    const teamStamp: Record<string, unknown> = team?.teamId
      ? { team_id: team.teamId, team_source: team.source }
      : team && team.source === "none" && !agentOfficeErr && !(team.refused && team.refused.length > 0)
        ? { team_id: null, team_source: "none" }
        : {}

    // COMMISSION SPLITS LEDGER (burn-down round 4): the agent financials page
    // and brokerage-P&L intelligence read commission_splits — writer-less until
    // now, so both rendered empty forever. One split row per commission with
    // the SAME numbers the waterfall computed (fees + cap credit in metadata);
    // status mirrors the commission lifecycle (live CHECK: pending/approved/
    // paid/disputed/cancelled). Best-effort: the commission is already the
    // source of truth — a split-ledger failure never blocks the close. But it is
    // never SILENT either: supabase-js resolves a refused write, so an
    // undestructured insert would swallow a real failure — including the one
    // ordering hazard this row now has, a deploy that lands ahead of m427 and so
    // writes `location_id` to a column that does not exist yet.
    const { error: splitErr } = await supabase.from("commission_splits").insert({
      agent_id: agentId,
      brokerage_id: ctx.brokerageId,
      location_id: office.locationId,
      transaction_id: transactionId,
      commission_id: commission.id,
      agent_amount: agentNet,
      brokerage_amount: grossCommission - agentNet,
      status: "pending",
      metadata: { fee_breakdown: feeBreakdown, capped_amount: cappedAmount, agent_split_percent: agentSplit, ...teamStamp },
    })
    if (splitErr) {
      console.error(`[createCommissionRecord] commission_splits ledger write FAILED for commission ${commission.id}: ${splitErr.message}`)
    }

    // The kernel's own increment of the cycle's counter stays (service client). It moves the STORED counter by this deal's share;
    // a counter that disagreed with the posted records was raised to finance above and is not silently rewritten here.
    if (capPosition.trackingId && !cappedAmount) {
      await sentinelWrite(supabase, supabase
        .from("agent_cap_tracking")
        .update({ cap_paid_to_date: (capPosition.storedPaidToDate || 0) + brokerageShare })
        .eq("id", capPosition.trackingId)
        .eq("brokerage_id", ctx.brokerageId), { table: "agent_cap_tracking", flow: "cap_paid_to_date_on_commission", brokerageId: ctx.brokerageId, reason: "cap progress after a landed commission must not unwind it; a refusal is ledgered for the repair digest and recalculateCommissionState re-derives cap state" })
    }

    await processKernelEvent({
      event: KernelEvent.COMMISSION_PAID,
      brokerageId: ctx.brokerageId,
      entityType: "commission",
      entityId: commission.id,
    })

    return {
      success: true,
      data: {
        id: commission.id,
        grossCommission,
        agentSplit,
        brokerageShare,
        agentGross,
        feesTotal: additionalFeesTotal,
        cappedAmount,
        agentNet,
        capNote,
        capPosition,
      },
    }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}
// ── Report serialization (pure, testable) ──────────────────────────────────────
// TOMBSTONE (§1.1, 2026-09-08): local `fmtMoney` lived here; survivor lib/format/money.ts:usd
const fmtMoney = (n: number) => usd(Number(n) || 0)

/** PURE: flatten a brokerage financial summary into labelled rows for CSV/PDF. */
export function financialReportRows(
  s: BrokerageFinancialSummary,
  meta: { reportType: string; dateFrom?: string | null; dateTo?: string | null; generatedAt: string },
): Array<[string, string]> {
  return [
    ["Report Type", meta.reportType],
    ["Period From", meta.dateFrom ?? "—"],
    ["Period To", meta.dateTo ?? "—"],
    ["Generated", meta.generatedAt],
    ["MTD Gross Income", fmtMoney(s.mtdGrossIncome)],
    ["MTD Agent Splits", fmtMoney(s.mtdAgentSplits)],
    ["MTD Brokerage Net", fmtMoney(s.mtdBrokerageNet)],
    ["YTD Gross Income", fmtMoney(s.ytdGrossIncome)],
    ["YTD Agent Splits", fmtMoney(s.ytdAgentSplits)],
    ["YTD Brokerage Net", fmtMoney(s.ytdBrokerageNet)],
    ["Agents", String(s.agentCount)],
    ["Teams", String(s.teamCount)],
    ["Pending Commissions", String(s.pendingCommissions)],
    ["Approved Commissions", String(s.approvedCommissions)],
    // WAVE 159 (Q33): whose books, and each office's share — the office-tagged view an owner drills into and the office-filtered
    // view an office broker is limited to. Absent on a summary that carries neither (a fixture).
    ...(s.scopeLabel ? [["Covers", s.scopeLabel] as [string, string]] : []),
    ...(s.offices ?? []).flatMap((o): Array<[string, string]> => [
      [`${o.officeName} — Agents`, String(o.agentCount)],
      [`${o.officeName} — YTD Gross Income`, fmtMoney(o.ytdGrossIncome)],
      [`${o.officeName} — YTD Agent Splits`, fmtMoney(o.ytdAgentSplits)],
      [`${o.officeName} — YTD Brokerage Net`, fmtMoney(o.ytdBrokerageNet)],
    ]),
  ]
}

/** PURE: RFC-4180 CSV (quote-escaped). */
export function rowsToCsv(header: [string, string], rows: Array<[string, string]>): string {
  const esc = (v: string) => `"${String(v).replace(/"/g, '""')}"`
  return [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n")
}

/**
 * exportFinancialReport — REAL CSV/PDF export with audit trail. Serializes live brokerage financials
 * into a downloadable data-URI (no fake URL, no storage dependency): CSV via rowsToCsv, PDF via pdf-lib.
 */
export async function exportFinancialReport(
  input: ExportFinancialReportInput
): Promise<KernelFinancialResult<FinancialExportResult>> {
  const { ctx, format, reportType, dateFrom, dateTo } = input
  // The SESSION tenant only (wave 159): the summary below is scoped to the seat's reach and refuses a mismatching tenant.
  const brokerageId = ctx.brokerageId
  if (input.brokerageId && input.brokerageId !== brokerageId) return { success: false, error: "These are not your brokerage's books." }
  const supabase = createServiceClient()

  try {
    // Guard: only authorized users can export
    if (!isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
      return { success: false, error: "Insufficient permissions to export reports" }
    }

    const generatedAt = new Date().toISOString()
    const filename = `financial-report-${reportType}-${generatedAt.split("T")[0]}.${format}`

    // Pull the LIVE brokerage financials and serialize them — real data, real downloadable file.
    const summaryRes = await loadBrokerageFinancialSummary({ ctx, brokerageId })
    if (!summaryRes.success || !summaryRes.data) {
      return { success: false, error: summaryRes.error ?? "Could not load financials to export" }
    }
    const rows = financialReportRows(summaryRes.data, { reportType, dateFrom, dateTo, generatedAt })

    let fileUrl: string
    if (format === "csv") {
      const csv = rowsToCsv(["Metric", "Value"], rows)
      fileUrl = `data:text/csv;base64,${Buffer.from(csv, "utf8").toString("base64")}`
    } else {
      const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib")
      const pdf = await PDFDocument.create()
      let page = pdf.addPage([612, 792])
      const font = await pdf.embedFont(StandardFonts.Helvetica)
      const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
      let y = 740
      page.drawText("Financial Report", { x: 50, y, size: 18, font: bold, color: rgb(0.1, 0.1, 0.1) })
      y -= 34
      for (const [k, v] of rows) {
        // Office rows (wave 159) can run past one page — continue on the next rather than drawing below the margin.
        if (y < 50) { page = pdf.addPage([612, 792]); y = 740 }
        page.drawText(`${k}`, { x: 50, y, size: 11, font: bold })
        page.drawText(v, { x: 300, y, size: 11, font })
        y -= 22
      }
      const bytes = await pdf.save()
      fileUrl = `data:application/pdf;base64,${Buffer.from(bytes).toString("base64")}`
    }

    // Emit lifecycle event
    await import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
        brokerageId: brokerageId, // NOT NULL (pass 5)
        entityType: "financial_report",
        entityId:   brokerageId,
        event:  format === "csv" ? KernelEvent.REPORT_EXPORTED_CSV : KernelEvent.REPORT_EXPORTED_PDF,
        metadata:    { reportType, dateFrom, dateTo, filename },
        createdAt:  generatedAt,
        auditOnly: true,
      }).then(k.asWriteResult))

    return {
      success: true,
      data: {
        fileUrl,
        format,
        generatedAt,
      },
    }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

// ─── THE OUTSIDE ACCOUNTANT'S STATEMENT (wave 159 resume, lane 159A1 — owner ruling OC-11, ADDENDUM §E/§K; canaries 34, 35) ───
//
// "The outside accountant gets an e-mailed, scoped statement ONLY after an authorized user explicitly opts in to share, picks and
// confirms the recipient address, with scope/version recorded and future shares revocable; no stored-default recipient, no
// dashboard access." The ONE financial-report e-mail path is emailFinancialReport below; before this it sent only to the
// tenant's own book readers and refused every outside address. An outside address is now admitted by ONE thing: an ACTIVE share
// of the session tenant naming that exact address and covering that report type.
//
// WHERE THE AGREEMENT IS RECORDED — the versioned tenant policy store (lib/kernel/tenant-policy.ts; LAW 1, extend before replacing:
// no new table). The value is brokerage_settings.settings.financial_statement_shares, written ONLY below through the one settings
// writer (lib/settings/brokerage-settings-merge.ts mergeBrokerageSettings) with the SESSION actor, so every grant and every revoke
// is also an immutable tenant_policy_versions row (who, when, the whole value and the value before it). Each share records who
// opted in, when, the address confirmed twice, the scope and its version; revoking flips that share to revoked and ends future
// sends at once. A revert of an older version is refused (app/actions/admin/tenant-policy.ts revertPolicy reads `revertRefused`):
// a revoked share comes back only by a new explicit opt-in. Every grant, revoke and send leaves one agent_action_ledger row
// (withActionLedger); a send to an accountant names the share and the policy version that permitted it (policy_ref).
//
// A share is NOT a default: every send still names its recipients, and an accountant gets no seat, no login and no dashboard.
// Granting, revoking and sending outside the company is the TENANT's authority — a books seat with the tenant scope
// (lib/auth/agent-work-oversight.ts assertOfficeBillingReach on the tenant account): never an office broker of a multi-office
// tenant, never the compliance officer (who reads the books and never keeps them). An address that belongs to a person IN the
// tenant is refused a share: a reader needs none, and anyone else must not receive the books by e-mail (CLAUDE.md §5).

/** The tenant policy key that records the outside accountant's statement shares (TENANT_POLICY_SETTINGS_KEYS). */
export const FINANCIAL_STATEMENT_SHARES_KEY = "financial_statement_shares"
/** The statements that may be shared outside the company. */
export const SHAREABLE_FINANCIAL_REPORT_TYPES: readonly string[] = ["brokerage_financial_summary"]

export interface FinancialReportShareGrant {
  id: string
  recipientEmail: string
  reportTypes: string[]
  scopeVersion: number
  status: "active" | "revoked"
  grantedByUserId: string
  optedInAt: string
  recipientConfirmedAt: string
  revokedAt: string | null
}

/** One share as the policy value stores it (snake_case, like every other stored policy value). */
interface StoredStatementShare {
  id: string
  recipient_email: string
  report_types: string[]
  scope_version: number
  status: "active" | "revoked"
  granted_by_user_id: string
  opted_in_at: string
  recipient_confirmed_at: string
  revoked_at: string | null
  revoked_by_user_id: string | null
}

const normalEmail = (e: unknown): string => String(e ?? "").trim().toLowerCase()
const validEmail = (e: string): boolean => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)

/** PURE — the shares a settings object records. An entry that does not say who agreed, when and to which address is dropped:
 *  it admits nothing (fail closed), and it is never repaired by a guess. */
export function statementSharesOf(settings: unknown): StoredStatementShare[] {
  const value = settings && typeof settings === "object" ? (settings as Record<string, unknown>)[FINANCIAL_STATEMENT_SHARES_KEY] : null
  const list = value && typeof value === "object" && Array.isArray((value as { shares?: unknown }).shares) ? ((value as { shares: unknown[] }).shares) : []
  const out: StoredStatementShare[] = []
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue
    const rawShare = raw as Record<string, unknown>
    const email = normalEmail(rawShare.recipient_email)
    if (typeof rawShare.id !== "string" || !rawShare.id || !validEmail(email) || typeof rawShare.granted_by_user_id !== "string" || !rawShare.granted_by_user_id) continue
    if (typeof rawShare.opted_in_at !== "string" || !rawShare.opted_in_at || (rawShare.status !== "active" && rawShare.status !== "revoked")) continue
    out.push({
      id: rawShare.id, recipient_email: email,
      report_types: Array.isArray(rawShare.report_types) ? (rawShare.report_types as unknown[]).map(String) : [],
      scope_version: Number.isInteger(rawShare.scope_version) ? (rawShare.scope_version as number) : 1,
      status: rawShare.status, granted_by_user_id: rawShare.granted_by_user_id, opted_in_at: rawShare.opted_in_at,
      recipient_confirmed_at: typeof rawShare.recipient_confirmed_at === "string" ? rawShare.recipient_confirmed_at : rawShare.opted_in_at,
      revoked_at: typeof rawShare.revoked_at === "string" ? rawShare.revoked_at : null,
      revoked_by_user_id: typeof rawShare.revoked_by_user_id === "string" ? rawShare.revoked_by_user_id : null,
    })
  }
  return out
}

function toShareGrant(s: StoredStatementShare): FinancialReportShareGrant {
  return {
    id: s.id, recipientEmail: s.recipient_email, reportTypes: [...s.report_types], scopeVersion: s.scope_version, status: s.status,
    grantedByUserId: s.granted_by_user_id, optedInAt: s.opted_in_at, recipientConfirmedAt: s.recipient_confirmed_at, revokedAt: s.revoked_at,
  }
}

/** The tenant's recorded shares, read with its error READ: an unreadable store is "could not be read", never "no share". */
async function readStatementShares(supabase: SupabaseClient<any, any, any>, brokerageId: string): Promise<{ ok: true; shares: StoredStatementShare[] } | { ok: false; error: string }> {
  const { data, error } = await supabase.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The brokerage's statement shares could not be read" }
  return { ok: true, shares: statementSharesOf((data as { settings?: unknown } | null)?.settings) }
}

/** Is the seat in `ctx` the tenant's authority to share the books outside the company? */
async function financialShareAuthority(supabase: SupabaseClient<any, any, any>, ctx: FinancialActorContext, act: "read" | "change_payment"): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
    return { ok: false, error: "Sharing the brokerage's statements outside the company is the tenant owner's or finance's decision." }
  }
  const r = await assertOfficeBillingReach(supabase, booksViewer(ctx), { locationId: null, act })
  if (r.ok) return { ok: true }
  if ("unreadable" in r && r.unreadable) return { ok: false, error: r.error }
  return { ok: false, error: "Sharing the brokerage's statements outside the company is the tenant owner's or finance's decision — an office broker shares nothing outside." }
}

/** Opt in to share a scoped statement with ONE outside address, typed and confirmed. Records who, when, the scope and its version. */
export async function grantFinancialReportShare(input: {
  ctx: FinancialActorContext
  /** The explicit opt-in: true only when the person ticked "I choose to share these statements with this address". */
  optIn: boolean
  recipientEmail: string
  /** The address typed a second time — the confirmation. */
  confirmRecipientEmail: string
  reportTypes: string[]
}): Promise<KernelFinancialResult<{ grant: FinancialReportShareGrant }>> {
  const { ctx } = input
  const supabase = createServiceClient()
  try {
    if (input.optIn !== true) return { success: false, error: "Sharing needs your explicit choice — tick that you are choosing to share these statements with this address." }
    const email = normalEmail(input.recipientEmail)
    if (!validEmail(email)) return { success: false, error: "Enter the accountant's e-mail address." }
    if (normalEmail(input.confirmRecipientEmail) !== email) return { success: false, error: "The two addresses do not match — type the accountant's address the same way twice. Nothing was shared." }
    const types = [...new Set((input.reportTypes ?? []).map(String))]
    if (types.length === 0) return { success: false, error: "Choose which statement to share." }
    if (types.some((t) => !SHAREABLE_FINANCIAL_REPORT_TYPES.includes(t))) return { success: false, error: "That statement cannot be shared outside the company." }
    const auth = await financialShareAuthority(supabase, ctx, "change_payment")
    if (!auth.ok) return { success: false, error: auth.error }
    const { data: people, error: peopleErr } = await supabase.from("users").select("email").eq("brokerage_id", ctx.brokerageId)
    if (peopleErr) return { success: false, error: "Your brokerage's people could not be read — nothing was shared." }
    if (((people ?? []) as Array<{ email: string | null }>).some((u) => normalEmail(u.email) === email)) {
      return { success: false, error: "That address belongs to someone in your brokerage — a share is only for an outside accountant. Nothing was shared." }
    }
    const read = await readStatementShares(supabase, ctx.brokerageId)
    if (!read.ok) return { success: false, error: `${read.error} — nothing was shared.` }
    const liveNow = read.shares.find((share) => share.status === "active" && share.recipient_email === email)
    if (liveNow) return { success: false, error: `This address already has an active share (version ${liveNow.scope_version}) — revoke it first to change what it covers.` }

    const now = new Date().toISOString()
    const shareId = crypto.randomUUID()
    type Outcome = { ok: true; share: StoredStatementShare; policyVersion: number | null } | { ok: false; error: string }
    const outcome = await withActionLedger<Outcome>(
      {
        brokerageId: ctx.brokerageId,
        action: "finance.statement_share.grant",
        actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null },
        subject: { type: "financial_statement_share", id: shareId, ref: email },
        reasonCode: "HUMAN_REQUESTED",
        reasonDetail: `explicit opt-in to e-mail ${types.join(", ")} to ${email}; the address was typed twice`,
        riskClass: "FINANCIAL",
        systemSource: "financial_reports_screen",
        detail: { recipient_email: email, report_types: types, opted_in_at: now, recipient_confirmed_at: now },
      },
      async (): Promise<Outcome> => {
        // The share is computed from the FRESH value the writer read (a concurrent grant to the same address is caught here).
        const got: { refusal: string | null; share: StoredStatementShare | null } = { refusal: null, share: null }
        const w = await mergeBrokerageSettings(supabase, ctx.brokerageId, (current) => {
          const shares = statementSharesOf(current)
          const live = shares.find((share) => share.status === "active" && share.recipient_email === email)
          if (live) { got.refusal = `This address already has an active share (version ${live.scope_version}) — revoke it first to change what it covers.`; got.share = null; return {} }
          const share: StoredStatementShare = {
            id: shareId, recipient_email: email, report_types: types,
            scope_version: shares.filter((s) => s.recipient_email === email).reduce((m, s) => Math.max(m, s.scope_version), 0) + 1,
            status: "active", granted_by_user_id: ctx.userId, opted_in_at: now, recipient_confirmed_at: now, revoked_at: null, revoked_by_user_id: null,
          }
          got.refusal = null; got.share = share
          return { [FINANCIAL_STATEMENT_SHARES_KEY]: { shares: [...shares, share] } }
        }, { policy: { type: "user", userId: ctx.userId, reason: `statement share granted to ${email}` } })
        if (!w.ok) return { ok: false, error: `The share was not recorded: ${w.error}` }
        if (got.refusal) return { ok: false, error: got.refusal }
        if (!got.share) return { ok: false, error: "The share was not recorded — nothing was shared." }
        const pv = w.policyVersions.find((v) => v.key === FINANCIAL_STATEMENT_SHARES_KEY)
        return { ok: true, share: got.share, policyVersion: pv?.version ?? null }
      },
      {
        settle: (r) => (r.ok ? { status: "executed", outcome: `share_granted:${FINANCIAL_STATEMENT_SHARES_KEY}@v${r.policyVersion ?? "unknown"}` } : { status: "failed", outcome: "refused", error: r.error }),
        replay: (claim) => ({ ok: false, error: `The share was not recorded — the action ledger did not admit it${"error" in claim && claim.error ? ` (${claim.error})` : ""}. Nothing was shared.` }),
      },
      { client: supabase },
    )
    if (!outcome.ok) return { success: false, error: outcome.error }
    return { success: true, data: { grant: toShareGrant(outcome.share) } }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/** Revoke a share: no future statement goes to that address. Revoking an already-revoked or unknown share changes nothing and says so. */
export async function revokeFinancialReportShare(input: { ctx: FinancialActorContext; grantId: string }): Promise<KernelFinancialResult<{ revokedAt: string }>> {
  const { ctx } = input
  const supabase = createServiceClient()
  try {
    const auth = await financialShareAuthority(supabase, ctx, "change_payment")
    if (!auth.ok) return { success: false, error: auth.error }
    const read = await readStatementShares(supabase, ctx.brokerageId)
    if (!read.ok) return { success: false, error: `${read.error} — nothing was changed.` }
    const NOT_FOUND = "No active share by that id in your brokerage — nothing was changed."
    const target = read.shares.find((share) => share.id === input.grantId && share.status === "active")
    if (!target) return { success: false, error: NOT_FOUND }

    const now = new Date().toISOString()
    type Outcome = { ok: true; revokedAt: string; policyVersion: number | null } | { ok: false; error: string }
    const outcome = await withActionLedger<Outcome>(
      {
        brokerageId: ctx.brokerageId,
        action: "finance.statement_share.revoke",
        actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null },
        subject: { type: "financial_statement_share", id: target.id, ref: target.recipient_email },
        reasonCode: "HUMAN_REQUESTED",
        reasonDetail: `share version ${target.scope_version} with ${target.recipient_email} revoked`,
        riskClass: "FINANCIAL",
        systemSource: "financial_reports_screen",
        detail: { recipient_email: target.recipient_email, scope_version: target.scope_version, granted_by_user_id: target.granted_by_user_id, opted_in_at: target.opted_in_at },
      },
      async (): Promise<Outcome> => {
        const got: { found: boolean } = { found: false }
        const w = await mergeBrokerageSettings(supabase, ctx.brokerageId, (current) => {
          const shares = statementSharesOf(current)
          got.found = shares.some((share) => share.id === target.id && share.status === "active")
          if (!got.found) return {}
          return { [FINANCIAL_STATEMENT_SHARES_KEY]: { shares: shares.map((share) => (share.id === target.id ? { ...share, status: "revoked", revoked_at: now, revoked_by_user_id: ctx.userId } : share)) } }
        }, { policy: { type: "user", userId: ctx.userId, reason: `statement share with ${target.recipient_email} revoked` } })
        if (!w.ok) return { ok: false, error: `The share was not revoked: ${w.error}` }
        if (!got.found) return { ok: false, error: NOT_FOUND }
        const pv = w.policyVersions.find((v) => v.key === FINANCIAL_STATEMENT_SHARES_KEY)
        return { ok: true, revokedAt: now, policyVersion: pv?.version ?? null }
      },
      {
        settle: (r) => (r.ok ? { status: "executed", outcome: `share_revoked:${FINANCIAL_STATEMENT_SHARES_KEY}@v${r.policyVersion ?? "unknown"}` } : { status: "failed", outcome: "refused", error: r.error }),
        replay: (claim) => ({ ok: false, error: `The share was not revoked — the action ledger did not admit it${"error" in claim && claim.error ? ` (${claim.error})` : ""}.` }),
      },
      { client: supabase },
    )
    if (!outcome.ok) return { success: false, error: outcome.error }
    return { success: true, data: { revokedAt: outcome.revokedAt } }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/** The tenant's statement shares (active and revoked), for the person who may manage them. Never a default recipient list. */
export async function listFinancialReportShares(input: { ctx: FinancialActorContext }): Promise<KernelFinancialResult<{ grants: FinancialReportShareGrant[] }>> {
  const { ctx } = input
  const supabase = createServiceClient()
  try {
    const auth = await financialShareAuthority(supabase, ctx, "read")
    if (!auth.ok) return { success: false, error: auth.error }
    const read = await readStatementShares(supabase, ctx.brokerageId)
    if (!read.ok) return { success: false, error: `${read.error}.` }
    return { success: true, data: { grants: [...read.shares].reverse().map(toShareGrant) } }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}

/**
 * emailFinancialReport — Send report via email_queue
 */
export async function emailFinancialReport(
  input: EmailFinancialReportInput
): Promise<KernelFinancialResult<{ queuedAt: string; recipients: string[] }>> {
  const { ctx, recipients, reportType, subject, message } = input
  // The SESSION tenant is the only tenant (a mismatching input.brokerageId is refused below, never substituted).
  const brokerageId = ctx.brokerageId
  const supabase = createServiceClient()

  try {
    // Guard: only authorized users can email reports
    if (!isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
      return { success: false, error: "Insufficient permissions to email reports" }
    }

    if (input.brokerageId && input.brokerageId !== ctx.brokerageId) return { success: false, error: "These are not your brokerage's books." }

    // WAVE 159 (lane 159A1 — reach audit §7.2, lib/kernel/financial.ts emailFinancialReport). The recipients came from the
    // client and went straight into email_queue, so a finance seat could send the brokerage's "Financial Report" mail — subject
    // and body of its own choosing — to ANY address. A recipient is now a person who may read these books: the sender, or a
    // current user of the SESSION tenant on the books' read circle (the finance tier, or the compliance officer — m467). Any
    // other address refuses the whole send by name; nothing is queued for anyone (no partial send to the permitted half).
    const wanted = [...new Set((recipients ?? []).map((r) => String(r ?? "").trim().toLowerCase()).filter(Boolean))]
    if (wanted.length === 0) return { success: false, error: "Name at least one recipient." }
    if (wanted.length > 25) return { success: false, error: "A report goes to at most 25 people at once." }
    const [meRes, readersRes] = await Promise.all([
      supabase.from("users").select("email").eq("id", ctx.userId).eq("brokerage_id", ctx.brokerageId).maybeSingle(),
      supabase.from("users").select("email, user_type").eq("brokerage_id", ctx.brokerageId).is("deleted_at", null)
        .in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES, "compliance_officer"]),
    ])
    if (meRes.error || readersRes.error) return { success: false, error: "Your brokerage's people could not be read — nothing was sent." }
    const permitted = new Set<string>(
      [String((meRes.data as { email?: string | null } | null)?.email ?? ""), ...((readersRes.data ?? []) as Array<{ email: string | null }>).map((u) => String(u.email ?? ""))]
        .map((e) => e.trim().toLowerCase()).filter(Boolean),
    )
    const outside = wanted.filter((e) => !permitted.has(e))
    // OC-11 (canaries 34/35): an outside address is admitted ONLY by an ACTIVE recorded share of this tenant naming that exact
    // address and covering this report — and only when the sender holds the tenant's share authority. Anything else refuses the
    // WHOLE send by name (no partial send to the permitted half). A share for one address never admits another; a revoked share
    // admits nothing.
    const shareFor = new Map<string, StoredStatementShare>()
    if (outside.length > 0) {
      const auth = await financialShareAuthority(supabase, ctx, "change_payment")
      if (!auth.ok) return { success: false, error: `${outside[0]} is outside your brokerage. ${auth.error} Nothing was sent.` }
      const read = await readStatementShares(supabase, ctx.brokerageId)
      if (!read.ok) return { success: false, error: `${read.error} — nothing was sent.` }
      for (const share of read.shares) {
        if (share.status === "active" && share.report_types.includes(reportType) && outside.includes(share.recipient_email)) shareFor.set(share.recipient_email, share)
      }
      const ungranted = outside.filter((e) => !shareFor.has(e))
      if (ungranted.length > 0) {
        return { success: false, error: `${ungranted[0]}${ungranted.length > 1 ? ` and ${ungranted.length - 1} more` : ""} has no active share for this statement — it goes only to your brokerage's finance admins and compliance officer, or to an outside accountant someone authorized has explicitly chosen to share it with and confirmed. Nothing was sent.` }
      }
    }

    const queuedAt = new Date().toISOString()
    const accountants = [...shareFor.values()].map((s) => ({
      recipient_email: s.recipient_email, share_id: s.id, scope_version: s.scope_version, granted_by_user_id: s.granted_by_user_id, opted_in_at: s.opted_in_at,
    }))

    // LAW 5: ONE ledger row per send — who sent which statement to how many people and, for each outside accountant, the recorded
    // share that permitted it (and, through policy_ref, the policy version that held that share when it was sent).
    type Sent = { ok: true } | { ok: false; error: string }
    const sent = await withActionLedger<Sent>(
      {
        brokerageId,
        action: "finance.financial_report.email",
        actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null },
        subject: { type: "financial_report", ref: reportType },
        reasonCode: "HUMAN_REQUESTED",
        reasonDetail: accountants.length > 0
          ? `statement e-mailed to ${wanted.length} recipient(s), ${accountants.length} of them an outside accountant on a recorded share`
          : `statement e-mailed to ${wanted.length} of the brokerage's own book reader(s)`,
        riskClass: "COMMUNICATION",
        systemSource: "financial_reports_screen",
        ...(accountants.length > 0 ? { policyKey: FINANCIAL_STATEMENT_SHARES_KEY } : {}),
        detail: { report_type: reportType, recipient_count: wanted.length, outside_accountants: accountants },
      },
      async (): Promise<Sent> => {
        // Insert to email_queue (canonical columns: to_email NOT NULL, template, metadata jsonb, status; no
        // recipient_email/template_type/variables/priority/scheduled_for). One row per recipient.
        const { error: queueError } = await supabase
          .from("email_queue")
          .insert(
            wanted.map((to_email: string) => {
              const share = shareFor.get(to_email)
              return {
                brokerage_id: brokerageId,
                to_email,
                subject:    subject ?? `Financial Report - ${reportType}`,
                body:       message ?? null,
                template:   "financial_report",
                metadata:   share
                  ? { reportType, message, brokerageId, priority: "normal", recipient_kind: "outside_accountant", share_id: share.id, share_scope: { report_types: share.report_types }, share_scope_version: share.scope_version, share_granted_by_user_id: share.granted_by_user_id, shared_by_user_id: ctx.userId }
                  : { reportType, message, brokerageId, priority: "normal" },
                status:     "pending",
                created_at: queuedAt,
              }
            }),
          )
        if (queueError) return { ok: false, error: `Queue failed: ${queueError.message}` }
        return { ok: true }
      },
      {
        settle: (r) => (r.ok ? { status: "executed", outcome: "queued" } : { status: "failed", outcome: "refused", error: r.error }),
        replay: (claim) => ({ ok: false, error: `Nothing was sent — the action ledger did not admit the send${"error" in claim && claim.error ? ` (${claim.error})` : ""}.` }),
      },
      { client: supabase },
    )
    if (!sent.ok) return { success: false, error: sent.error }

    // Emit lifecycle event
    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
        brokerageId: brokerageId, // NOT NULL (pass 5)
        entityType: "email_report",
        entityId:   brokerageId,
        event:  KernelEvent.REPORT_EMAILED,
        metadata:    { reportType, recipients: wanted, subject },
        createdAt:  queuedAt,
        auditOnly: true,
      }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "report_emailed_echo", brokerageId: brokerageId, reason: "lifecycle echo after the email_queue rows landed" })

    return {
      success: true,
      data: { queuedAt, recipients: wanted },
    }
  } catch (error) {
    return { success: false, error: String(error) }
  }
}
export async function loadAgentProfitLossSummary(
  input: LoadAgentFinancialSummaryInput
): Promise<KernelFinancialResult<AgentProfitLossSummary>> {
  try {
    const base = await loadAgentFinancialSummary(input)
    if (!base.success || !base.data) {
      return { success: false, error: base.error || "Failed to load agent financial summary" }
    }

    const service = createServiceClient()

    const { data: expenses, error: expensesError } = await service
      .from("business_expenses")
      .select("amount")
      .eq("brokerage_id", input.ctx.brokerageId)
      .eq("agent_id", input.agentId)

    if (expensesError) {
      return { success: false, error: expensesError.message }
    }

    const totalIncome = base.data.ytdAgentNet ?? 0
    const totalExpenses = (expenses ?? []).reduce((sum: number, row: any) => sum + (row.amount || 0), 0)

    return {
      success: true,
      data: {
        agentId: input.agentId,
        totalIncome,
        totalExpenses,
        netProfit: totalIncome - totalExpenses,
        closedTransactions: base.data.ytdTransactionCount ?? 0,
      },
    }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function loadAgentFinancialDashboardSummary(
  input: LoadAgentFinancialSummaryInput
): Promise<KernelFinancialResult<AgentFinancialDashboardSummary>> {
  try {
    const base = await loadAgentFinancialSummary(input)
    if (!base.success || !base.data) {
      return { success: false, error: base.error || "Failed to load agent financial summary" }
    }

    const service = createServiceClient()

    const [
      expensesResult,
      pendingResult,
      splitsResult,
      trendResult,
      profileResult,
      agentResult,
      pipelineResult,
      historyResult,
    ] = await Promise.all([
      service
        .from("business_expenses")
        .select("id, category, amount, description, receipt_url, expense_date")
        .eq("brokerage_id", input.ctx.brokerageId)
        .eq("agent_id", input.agentId),

      service
        .from("agent_commissions")
        .select("*")
        .eq("agent_id", input.agentId)
        .in("status", ["pending", "approved"]),

      service
        .from("commission_distributions")
        .select("*")
        .eq("agent_id", input.agentId),

      service
        .from("agent_commissions")
        .select("gross_commission, agent_commission, close_date, paid_at")
        .eq("agent_id", input.agentId),

      service
        .from("agent_commission_profiles")
        .select("*")
        .eq("agent_id", input.agentId)
        .order("effective_date", { ascending: false })
        .limit(1)
        .maybeSingle(),

      service
        .from("agents")
        .select("*")
        .eq("id", input.agentId)
        .maybeSingle(),

      service
        .from("transactions")
        .select("*")
        .eq("agent_id", input.agentId)
        .in("status", [...TRANSACTION_STATUSES_OPEN]),

      service
        .from("agent_commissions")
        .select("*")
        .eq("agent_id", input.agentId)
        .order("created_at", { ascending: false })
        .limit(50),
    ])

    if (expensesResult.error) return { success: false, error: expensesResult.error.message }
    if (pendingResult.error) return { success: false, error: pendingResult.error.message }
    if (splitsResult.error) return { success: false, error: splitsResult.error.message }
    if (trendResult.error) return { success: false, error: trendResult.error.message }
    if (profileResult.error) return { success: false, error: profileResult.error.message }
    if (agentResult.error) return { success: false, error: agentResult.error.message }
    if (pipelineResult.error) return { success: false, error: pipelineResult.error.message }
    if (historyResult.error) return { success: false, error: historyResult.error.message }

    return {
      success: true,
      data: {
        agentId: input.agentId,
        mtdEarnings: {
          gross_commission: base.data.mtdGCI,
          agent_net: base.data.mtdAgentNet,
        },
        ytdEarnings: {
          gross_commission: base.data.ytdGCI,
          agent_net: base.data.ytdAgentNet,
        },
        expenses: expensesResult.data ?? [],
        pendingCommissions: pendingResult.data ?? [],
        teamSplits: splitsResult.data ?? [],
        bonusCredits: [],
        monthlyTrendData: trendResult.data ?? [],
        ytdTransactionCount: base.data.ytdTransactionCount,
        commissionProfile: profileResult.data ?? null,
        capTracking: {
          capAmount: base.data.capAmount,
          capPaidToDate: base.data.capPaidToDate,
          capIsCapped: base.data.capIsCapped,
          capProgressPct: base.data.capProgressPct,
          anniversaryStart: base.data.anniversaryStart,
          anniversaryEnd: base.data.anniversaryEnd,
        },
        agentData: agentResult.data ?? null,
        pipelineTransactions: pipelineResult.data ?? [],
        earningsHistory: historyResult.data ?? [],
      },
    }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) }
  }
}

// ─── COMMISSION CORRECTION (wave 98 — owner: "yes build commission correction screen") ───────────
//
// m689 made a POSTED (paid) commission_distributions entry append-only; this is the ONE writer of
// its correction: a NEW row (m690 entry_type 'reversal' | 'adjustment', adjusts_distribution_id →
// the original, correction_reason, corrected_by) whose signed amount the pure planner
// (lib/commission/distribution-correction.ts) derives in cents from the original + every earlier
// correction. The paid row is never updated. The row inherits the original's recipient + deal +
// type + commission so every reader that sums calculated_amount (CDA breakdown, referral earnings,
// revenue-share board, CDA template fields) nets the correction in with no special case; it is
// stamped 'paid' (posted at once) so the posting UPDATEs — which skip paid rows — never touch it, and
// m689 makes it append-only in turn.
//
// GATE: the brokerage's books tier (isBrokerageFinanceAdmin — BROKERAGE_FINANCE_ADMIN_USER_TYPES
// plus the m526 tenant principal), the tenant from the SESSION context (ctx.brokerageId — the
// action never accepts one), fail closed on every refused read. The insert is .select()ed and
// COUNTED.

export interface CommissionSummaryRestamp {
  /** agent_commissions rows re-stamped (0 when the type has no summary column or no commission). */
  agentCommissions: number
  /** transaction_commissions stamp rows re-stamped. */
  transactionStamps: number
  /** Why nothing was re-stamped, when that is the correct outcome. */
  skipped?: string
  error?: string
}

/**
 * Wave 100 (lane 100C — 98A open item, gap row 16). Re-derives the summary figures a correction moved:
 * agent_commissions.net_to_agent / net_to_brokerage for the original's commission_id, and the deal
 * stamp transaction_commissions.calculated_amount for (transaction, 'agent' + recipient agent) or
 * (transaction, 'brokerage'). Each is Σ of that type's distribution rows (original + every correction)
 * — re-derived, not incremented, so it is idempotent. Tenant-anchored; every UPDATE .select()ed and
 * COUNTED (§3: an UPDATE that matches nothing also resolves).
 */
async function restampCommissionSummaries(
  supabase: ReturnType<typeof createServiceClient>,
  p: { brokerageId: string; commissionId: string | null; transactionId: string | null; agentId: string | null; distributionType: string | null },
): Promise<CommissionSummaryRestamp> {
  const out: CommissionSummaryRestamp = { agentCommissions: 0, transactionStamps: 0 }
  if (!isSummarizedDistributionType(p.distributionType)) {
    return { ...out, skipped: `distribution_type ${p.distributionType ?? "null"} has no summary column` }
  }
  const type = p.distributionType
  const now = new Date().toISOString()
  const errors: string[] = []

  // ONE figure: the corrected entry's own commission (commission_id) when it has one — a deal recalculated
  // twice carries two commissions, and summing the transaction would count both; the transaction's rows
  // (scoped to the recipient agent) only when the entry was posted without a commission.
  if (!p.commissionId && !p.transactionId) return { ...out, skipped: "entry has neither a commission nor a transaction" }
  // `status` rides along (105E): a VOIDED row carries no money and summaryAmountFromDistributions drops
  // it — the same rule the reconciler (reconcile-tracking.ts detectSummaryAmountDrift) compares with.
  let rowsQ = supabase
    .from("commission_distributions")
    .select("distribution_type, calculated_amount, status")
    .eq("brokerage_id", p.brokerageId)
    .eq("distribution_type", type)
  rowsQ = p.commissionId ? rowsQ.eq("commission_id", p.commissionId) : rowsQ.eq("transaction_id", p.transactionId as string)
  if (!p.commissionId && type === "agent" && p.agentId) rowsQ = rowsQ.eq("agent_id", p.agentId)
  const { data: rows, error: rowsErr } = await rowsQ
  if (rowsErr) return { ...out, error: `distribution rows: ${rowsErr.message}` }
  const amount = summaryAmountFromDistributions((rows ?? []) as Array<{ distribution_type: string | null; calculated_amount: number | null; status: string | null }>, type)
  if (!Number.isFinite(amount)) return { ...out, error: "distribution rows carry a non-numeric amount" }

  if (p.commissionId) {
    const { data: upd, error: updErr } = await supabase
      .from("agent_commissions")
      .update({ [SUMMARIZED_DISTRIBUTION_TYPES[type]]: amount, updated_at: now })
      .eq("id", p.commissionId)
      .eq("brokerage_id", p.brokerageId)
      .select("id")
    if (updErr) errors.push(`agent_commissions: ${updErr.message}`)
    else out.agentCommissions = (upd ?? []).length
  }

  if (p.transactionId) {
    let stampQ = supabase
      .from("transaction_commissions")
      .update({ calculated_amount: amount, updated_at: now })
      .eq("transaction_id", p.transactionId)
      .eq("brokerage_id", p.brokerageId)
      .eq("recipient_type", type)
    if (type === "agent" && p.agentId) stampQ = stampQ.eq("recipient_id", p.agentId)
    const { data: upd, error: updErr } = await stampQ.select("id")
    if (updErr) errors.push(`transaction_commissions: ${updErr.message}`)
    else out.transactionStamps = (upd ?? []).length
  }
  return errors.length > 0 ? { ...out, error: errors.join("; ") } : out
}

export interface CorrectCommissionDistributionInput {
  ctx: FinancialActorContext
  distributionId: string
  kind: DistributionCorrectionKind
  correctedAmount?: number | null
  reason: string
  /**
   * WAVE 157 (lane 157F; owner ruling 5 "a reversal restores unpaid obligations without creating double credits"). A RETURNED
   * PAYMENT (returned ACH, voided check, reversed payroll) is not a change of the amount owed — the plain reversal / adjustment
   * kinds cannot express it: every correction row they write is POSTED ('paid', see the insert below), so a reversal would say
   * "not owed" and an adjustment would say "owed and already paid". This additive branch writes the PAIR the ledger needs: a
   * posted reversal of what was posted (net posted-paid → 0) and an OPEN adjustment of the same amount (status 'pending') — the
   * line is owed again, payable by the existing sweeps, and the summary amount is unchanged. No cap move and no residual cascade
   * (the amount did not change). The producing agent's earnings record re-opens (paid → approved) with its stamp, splits mirror and
   * YTD. Idempotent on `reference` (a replay writes nothing). `payerTeamId`: the lead of the paying team may reverse its own payment.
   */
  returnedPayment?: { reference: string; payerTeamId?: string | null } | null
}

export async function correctCommissionDistribution(
  input: CorrectCommissionDistributionInput,
): Promise<KernelFinancialResult<{ correctionId: string; amount: number; netAfter: number; summaries: CommissionSummaryRestamp; capLedger?: CapLedgerMove }>> {
  const { ctx, distributionId, kind } = input
  if (!ctx.brokerageId) return { success: false, error: "Missing brokerage context" }
  if (input.returnedPayment) return reopenReturnedPayment(input as CorrectCommissionDistributionInput & { returnedPayment: { reference: string; payerTeamId?: string | null } })
  if (!isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
    return { success: false, error: "Only the brokerage's finance admins can correct a posted commission entry." }
  }
  const supabase = createServiceClient()
  try {
    const { data: original, error: readErr } = await supabase
      .from("commission_distributions")
      .select("id, brokerage_id, transaction_id, commission_id, agent_id, team_id, rule_id, distribution_type, source_of_funds, cap_status, status, entry_type, calculated_amount")
      .eq("id", distributionId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()
    if (readErr) return { success: false, error: `Could not read the entry: ${readErr.message}` }
    if (!original) return { success: false, error: "Commission entry not found" }
    // WAVE 159 (lane 159A1, Q33): the line's agent (or, for a team's own line, the team) must be inside this seat's reach.
    const lineReach = await assertBooksReach(supabase, ctx, { pinned: true, agentId: (original as { agent_id?: string | null }).agent_id ?? null, teamId: (original as { team_id?: string | null }).team_id ?? null }, "commission entry", { act: "deal" })
    if (!lineReach.ok) return { success: false, error: lineReach.error }

    const { data: prior, error: priorErr } = await supabase
      .from("commission_distributions")
      .select("calculated_amount")
      .eq("adjusts_distribution_id", distributionId)
      .eq("brokerage_id", ctx.brokerageId)
    if (priorErr) return { success: false, error: `Could not read earlier corrections: ${priorErr.message}` }

    const plan = planDistributionCorrection({
      original: original as { id: string; status: string | null; entry_type?: string | null; calculated_amount: number | null },
      priorCorrections: (prior ?? []) as Array<{ calculated_amount: number | null }>,
      kind,
      correctedAmount: input.correctedAmount ?? null,
      reason: input.reason,
    })
    if (!plan.ok) return { success: false, error: plan.error }

    const o = original as Record<string, unknown>
    const now = new Date().toISOString()
    const { data: inserted, error: insErr } = await supabase
      .from("commission_distributions")
      .insert({
        brokerage_id:            ctx.brokerageId,
        transaction_id:          o.transaction_id ?? null,
        commission_id:           o.commission_id ?? null,
        agent_id:                o.agent_id ?? null,
        team_id:                 o.team_id ?? null,
        rule_id:                 o.rule_id ?? null,
        distribution_type:       o.distribution_type,
        source_of_funds:         o.source_of_funds ?? "brokerage",
        cap_status:              o.cap_status ?? null,
        calculation_type:        "flat",
        calculation_value:       plan.amount,
        calculated_amount:       plan.amount,
        status:                  "paid",
        paid_at:                 now,
        entry_type:              kind,
        adjusts_distribution_id: distributionId,
        correction_reason:       input.reason.trim(),
        corrected_by:            ctx.userId,
      })
      .select("id, calculated_amount")
    if (insErr) return { success: false, error: `Correction refused: ${insErr.message}` }
    if (!inserted || inserted.length !== 1) {
      return { success: false, error: `Correction not recorded (${inserted?.length ?? 0} rows written)` }
    }
    // Wave 100 (lane 100C — 98A open item): the SUMMARY rows re-derived from the distribution rows
    // (lib/commission/distribution-correction.ts SUMMARY RE-STAMP). The correction is already posted
    // (append-only), so a refused re-stamp is REPORTED beside the success, never rolled into a failure.
    const restamp = await restampCommissionSummaries(supabase, {
      brokerageId: ctx.brokerageId,
      commissionId: (o.commission_id as string | null) ?? null,
      transactionId: (o.transaction_id as string | null) ?? null,
      agentId: (o.agent_id as string | null) ?? null,
      distributionType: (o.distribution_type as string | null) ?? null,
    })
    if (restamp.error) console.error("[financial] commission correction posted; summary re-stamp incomplete:", restamp.error)
    // WAVE 144 (lane 144D, owner ruling 9 — refunds / corrections): a correction of a CAP-CONTRIBUTING entry moves the deal's
    // cap cycle by what the contribution actually changed. The correction is posted (append-only), so a refused cap move is
    // REPORTED beside the success, never rolled into a failure.
    const capLedger = await applyCapLedgerForEntryChange(supabase, ctx, {
      distributionId,
      transactionId: (o.transaction_id as string | null) ?? null,
      agentId: (o.agent_id as string | null) ?? null,
      distributionType: (o.distribution_type as string | null) ?? null,
      originalCents: Math.round(Number(o.calculated_amount ?? 0) * 100),
      netBeforeCents: Math.round(plan.netBefore * 100),
      netAfterCents: Math.round(plan.netAfter * 100),
      reason: input.reason.trim(),
    })
    if (capLedger.error) console.error("[financial] commission correction posted; cap ledger not moved:", capLedger.error)
    // WAVE 107 (107A): REVERSING the producing agent's SOURCE entry reverses every residual it funded.
    // (An adjustment changes the amount, not the event — residuals are re-judged by finance, not auto-scaled.)
    if (kind === "reversal" && o.distribution_type === "agent" && o.transaction_id) {
      const cascade = await reverseDerivedResiduals(supabase, {
        ctx, transactionId: o.transaction_id as string, commissionId: (o.commission_id as string | null) ?? null,
        sourceDistributionId: distributionId, trigger: "source_reversed", reason: `source commission entry reversed: ${input.reason.trim()}`,
      })
      if (cascade.errors.length > 0) console.error("[financial] reversal posted; residual reversal incomplete:", cascade.errors.join("; "))
    }
    return {
      success: true,
      data: { correctionId: (inserted[0] as { id: string }).id, amount: plan.amount, netAfter: plan.netAfter, summaries: restamp, capLedger },
    }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** The returned-payment branch of correctCommissionDistribution (see `returnedPayment` on its input). Module-private. */
async function reopenReturnedPayment(
  input: CorrectCommissionDistributionInput & { returnedPayment: { reference: string; payerTeamId?: string | null } },
): Promise<KernelFinancialResult<{ correctionId: string; amount: number; netAfter: number; summaries: CommissionSummaryRestamp; capLedger?: CapLedgerMove }>> {
  const { ctx, distributionId } = input
  const brokerageId = ctx.brokerageId
  const reason = String(input.reason ?? "").trim()
  if (reason.length < 5) return { success: false, error: "reason_required: say why the payment came back" }
  const ref = String(input.returnedPayment.reference ?? "").trim()
  if (!ref) return { success: false, error: "reference_required: name the payment that came back" }
  const supabase = createServiceClient()
  try {
    const { data: original, error: readErr } = await supabase
      .from("commission_distributions")
      .select("id, brokerage_id, transaction_id, commission_id, agent_id, team_id, rule_id, distribution_type, source_of_funds, cap_status, status, entry_type, calculated_amount")
      .eq("id", distributionId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (readErr) return { success: false, error: `Could not read the entry: ${readErr.message}` }
    if (!original) return { success: false, error: "Commission entry not found" }
    const o = original as Record<string, unknown>
    // AUTHORITY: the brokerage's finance roster, or the lead of the team that made the payment (the teams.team_lead_id FACT) for a
    // line of that team (the line's team, or its agent's team).
    // WAVE 159 (lane 159A1, Q33): the finance roster's half asks the line's reach — an office broker re-opens their offices' lines.
    if (isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
      const lineReach = await assertBooksReach(supabase, ctx, { pinned: true, agentId: (o.agent_id as string | null) ?? null, teamId: (o.team_id as string | null) ?? null }, "commission entry", { act: "deal" })
      if (!lineReach.ok) return { success: false, error: lineReach.error }
    } else {
      const teamId = input.returnedPayment.payerTeamId ?? null
      if (!teamId) return { success: false, error: "Only the brokerage's finance admins, or the lead of the team that paid, can record a returned payment." }
      const { data: team, error: tErr } = await supabase.from("teams").select("id").eq("id", teamId).eq("brokerage_id", brokerageId).eq("team_lead_id", ctx.userId).maybeSingle()
      if (tErr) return { success: false, error: `Could not read the team: ${tErr.message}` }
      let onTeam = !!team && o.team_id === teamId
      if (team && !onTeam && o.agent_id) {
        const { data: ag, error: aErr } = await supabase.from("agents").select("team_id").eq("id", o.agent_id as string).eq("brokerage_id", brokerageId).maybeSingle()
        if (aErr) return { success: false, error: `Could not read the agent: ${aErr.message}` }
        onTeam = (ag as { team_id?: string | null } | null)?.team_id === teamId
      }
      if (!onTeam) return { success: false, error: "Only the brokerage's finance admins, or the lead of the team that paid, can record a returned payment." }
    }
    if ((o.entry_type ?? "entry") !== "entry") return { success: false, error: "A returned payment re-opens the original entry, not a correction row." }
    const tag = `returned payment ${ref}`
    const { data: corrections, error: cErr } = await supabase
      .from("commission_distributions")
      .select("id, calculated_amount, status, entry_type, correction_reason")
      .eq("adjusts_distribution_id", distributionId)
      .eq("brokerage_id", brokerageId)
    if (cErr) return { success: false, error: `Could not read earlier corrections: ${cErr.message}` }
    const rows = (corrections ?? []) as Array<{ id: string; calculated_amount: number | null; status: string | null; entry_type: string | null; correction_reason: string | null }>
    const already = rows.find((r) => r.correction_reason === tag && r.entry_type === "adjustment")
    if (already) {
      // IDEMPOTENT: this returned payment was already recorded — nothing new is written.
      return { success: true, data: { correctionId: already.id, amount: Number(already.calculated_amount ?? 0), netAfter: Number(already.calculated_amount ?? 0), summaries: { agentCommissions: 0, transactionStamps: 0, skipped: "already recorded" } } }
    }
    const toC = (v: unknown) => Math.round(Number(v ?? 0) * 100)
    const live = [{ status: o.status as string | null, calculated_amount: o.calculated_amount as number | null }, ...rows].filter((r) => (r.status ?? "") !== "voided")
    const postedCents = live.filter((r) => (r.status ?? "") === "paid").reduce((t, r) => t + toC(r.calculated_amount), 0)
    const openCents = live.filter((r) => (r.status ?? "") !== "paid").reduce((t, r) => t + toC(r.calculated_amount), 0)
    if (postedCents <= 0 || openCents !== 0) return { success: false, error: "not_posted: this line is not paid — there is no payment to return" }
    const amount = postedCents / 100
    const now = new Date().toISOString()
    const base = {
      brokerage_id: brokerageId, transaction_id: o.transaction_id ?? null, commission_id: o.commission_id ?? null, agent_id: o.agent_id ?? null,
      team_id: o.team_id ?? null, rule_id: o.rule_id ?? null, distribution_type: o.distribution_type, source_of_funds: o.source_of_funds ?? "brokerage",
      cap_status: o.cap_status ?? null, calculation_type: "flat", adjusts_distribution_id: distributionId, correction_reason: tag, corrected_by: ctx.userId,
    }
    const { data: inserted, error: insErr } = await supabase
      .from("commission_distributions")
      .insert([
        // The posted money came back: a POSTED reversal of what was posted…
        { ...base, calculation_value: -amount, calculated_amount: -amount, status: "paid", paid_at: now, entry_type: "reversal" },
        // …and the obligation, OWED AGAIN: an OPEN adjustment of the same amount, payable by the existing sweeps.
        { ...base, calculation_value: amount, calculated_amount: amount, status: "pending", paid_at: null, entry_type: "adjustment" },
      ])
      .select("id, entry_type")
    if (insErr) return { success: false, error: `Returned payment refused: ${insErr.message}` }
    if (!inserted || inserted.length !== 2) return { success: false, error: `Returned payment not recorded (${inserted?.length ?? 0} rows written)` }
    const reopenId = (inserted as Array<{ id: string; entry_type: string }>).find((r) => r.entry_type === "adjustment")!.id
    const restamp = await restampCommissionSummaries(supabase, {
      brokerageId, commissionId: (o.commission_id as string | null) ?? null, transactionId: (o.transaction_id as string | null) ?? null,
      agentId: (o.agent_id as string | null) ?? null, distributionType: (o.distribution_type as string | null) ?? null,
    })
    if (restamp.error) console.error("[financial] returned payment posted; summary re-stamp incomplete:", restamp.error)
    // The producing agent's EARNINGS RECORD re-opens with every mirror the payout tail moved (status, splits, stamp, YTD).
    if (o.distribution_type === "agent" && o.commission_id) {
      const { data: ac, error: acErr } = await supabase.from("agent_commissions").select("*").eq("id", o.commission_id as string).eq("brokerage_id", brokerageId).maybeSingle()
      if (acErr) console.error("[financial] returned payment: earnings record unreadable:", acErr.message)
      const acRow = (ac ?? null) as Record<string, unknown> | null
      if (acRow && acRow.status === "paid") {
        const { data: upd, error: updErr } = await supabase.from("agent_commissions")
          .update({ status: "approved", paid_at: null, ...("payment_initiated_at" in acRow ? { payment_initiated_at: null } : {}), updated_at: now })
          .eq("id", o.commission_id as string).eq("brokerage_id", brokerageId).eq("status", "paid")
          .select("id")
        if (updErr || (upd ?? []).length !== 1) console.error("[financial] returned payment: earnings record not re-opened:", updErr?.message ?? "0 rows")
        else {
          await sentinelWrite(supabase, supabase.from("commission_splits").update({ status: "approved", paid_at: null, updated_at: now }).eq("commission_id", o.commission_id as string), { table: "commission_splits", flow: "commission_splits_mirror_reopened", brokerageId, reason: "mirror of agent_commissions re-opened by a returned payment" })
          await syncAgentLedgerToStamp(supabase, { transaction_id: (o.transaction_id as string | null) ?? null, agent_id: String(acRow.agent_id), status: "approved", paid_at: null })
          const { syncAgentYtdStats } = await import("@/lib/commission/payment-tracker")
          await syncAgentYtdStats(supabase, String(acRow.agent_id))
        }
      }
    }
    return { success: true, data: { correctionId: reopenId, amount, netAfter: amount, summaries: restamp } }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) }
  }
}

// ─── VOID (wave 105, lane 105E — owner ruling 1, 2026-10-06) ─────────────────────────────────────

export interface VoidCommissionDistributionInput {
  ctx: FinancialActorContext
  distributionId: string
  reason: string
}

export interface VoidCommissionDistributionResult {
  distributionId: string
  voidedAt: string
  /** The summary rows re-derived without the voided row (same re-stamp the correction uses). */
  summaries: CommissionSummaryRestamp
  /** reconcileSummariesAgainstLedger over the tenant's ledger after the void — drift is REPORTED, never
   *  rolled into a failure (the void is done; a projection that still disagrees is the reaper's finding). */
  reconciliation: { checked: number; drifts: number; measured: boolean; warnings: string[] } | null
  /** WAVE 144 (lane 144D): what the void moved on the deal's cap cycle (absent = not a cap-contributing entry). */
  capLedger?: CapLedgerMove
}

/** What a correction / void moved on the deal's cap cycle (wave 144, lane 144D — owner ruling 9: refunds / corrections). */
export interface CapLedgerMove {
  /** Cents the cap ledger moved (negative = a refund took the contribution back). 0 = nothing to move. */
  capDeltaCents: number
  /** Cents a raise could not add because the cap was already reached — the AGENT is owed it; reported, never absorbed. */
  excessCents: number
  trackingId: string | null
  finding: string | null
  error: string | null
}

/** Which cap contribution type a distribution row is (the agreement's vocabulary, m850). A 'fee' row does not record its kind. */
const CAP_CONTRIBUTION_OF_DISTRIBUTION: Record<string, string> = { brokerage: "brokerage_split", royalty: "royalty" }

/**
 * Move the deal's cap cycle by what a correction / void changed in a CAP-CONTRIBUTING entry (wave 144, lane 144D).
 * Reads the calculation's own record of what it counted (commission_calculations.engine_inputs.cap — written by stage 11)
 * and the cycle row it advanced; the delta is the pure rule lib/commission/cap-resolver.ts planCapContributionCorrection;
 * the write is a COMPARE-AND-SWAP on the paid-to-date read (a concurrent move refuses, by name). Ledgered (LAW 5).
 * Never throws: the entry change is already posted, so every refusal is returned as `error` and logged by the caller.
 */
async function applyCapLedgerForEntryChange(
  supabase: ReturnType<typeof createServiceClient>,
  ctx: FinancialActorContext,
  change: {
    distributionId: string
    transactionId: string | null
    agentId: string | null
    distributionType: string | null
    originalCents: number
    netBeforeCents: number
    netAfterCents: number
    reason: string
  },
): Promise<CapLedgerMove> {
  const none = (finding: string | null = null): CapLedgerMove => ({ capDeltaCents: 0, excessCents: 0, trackingId: null, finding, error: null })
  const fail = (error: string): CapLedgerMove => ({ capDeltaCents: 0, excessCents: 0, trackingId: null, finding: null, error })
  try {
    if (!change.transactionId || change.netAfterCents === change.netBeforeCents) return none()
    const { data: calc, error: calcErr } = await supabase
      .from("commission_calculations")
      .select("engine_inputs, calculated_at")
      .eq("transaction_id", change.transactionId)
      .eq("brokerage_id", ctx.brokerageId)
      .order("calculated_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (calcErr) return fail(`the calculation's cap record could not be read: ${calcErr.message}`)
    const cap = ((calc as { engine_inputs?: Record<string, unknown> | null } | null)?.engine_inputs?.cap ?? null) as
      | { tracking_id?: string | null; contributed_by_type_cents?: Record<string, number> | null; eligible?: string[] | null }
      | null
    if (!cap || !cap.tracking_id) return none()
    const type = CAP_CONTRIBUTION_OF_DISTRIBUTION[String(change.distributionType ?? "")]
    if (!type) {
      const feeCounted = Object.keys(cap.contributed_by_type_cents ?? {}).some((k) => k.endsWith("_fee"))
      return none(change.distributionType === "fee" && feeCounted
        ? "a cap-eligible FEE was corrected; fee rows do not record which fee they are, so the cap ledger was NOT moved — a finance admin adjusts it by hand"
        : null)
    }
    const contributedCents = Number(cap.contributed_by_type_cents?.[type] ?? 0)
    if (!(contributedCents > 0) && change.netAfterCents <= change.netBeforeCents) return none()
    const { data: row, error: rowErr } = await supabase
      .from("agent_cap_tracking")
      .select("id, cap_amount, cap_paid_to_date")
      .eq("id", cap.tracking_id)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()
    if (rowErr) return fail(`the cap ledger row could not be read: ${rowErr.message}`)
    if (!row) return fail(`the cap ledger row ${cap.tracking_id} the calculation advanced no longer exists`)
    const r = row as { id: string; cap_amount: number | string; cap_paid_to_date: number | string | null }
    const paidCents = Math.round(Number(r.cap_paid_to_date ?? 0) * 100)
    const plan = planCapContributionCorrection({
      contributedCents,
      originalEntryCents: change.originalCents,
      netBeforeCents: change.netBeforeCents,
      netAfterCents: change.netAfterCents,
      capAmountCents: Math.round(Number(r.cap_amount) * 100),
      paidToDateCents: paidCents,
    })
    const excessFinding = plan.excessCents > 0
      ? `the correction raises the brokerage's take by $${(plan.excessCents / 100).toFixed(2)} past the cap — the agent is owed it; correct the agent's entry`
      : null
    if (plan.capDeltaCents === 0) return { capDeltaCents: 0, excessCents: plan.excessCents, trackingId: r.id, finding: excessFinding, error: null }
    const after = paidCents + plan.capDeltaCents
    const capCents = Math.round(Number(r.cap_amount) * 100)
    let swapError: string | null = null
    await withActionLedger<{ ok: boolean }>(
      {
        brokerageId: ctx.brokerageId,
        action: "finance.cap_ledger.corrected",
        actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null },
        subject: { type: "agent_cap_tracking", id: r.id, ref: change.transactionId },
        reasonCode: "HUMAN_REQUESTED",
        reasonDetail: `cap cycle moved ${plan.capDeltaCents / 100} by a correction of ${change.distributionType} entry ${change.distributionId}: ${change.reason}`.slice(0, 500),
        riskClass: "FINANCIAL",
        systemSource: "commission_correction_screen",
        detail: { distribution_id: change.distributionId, contribution_type: type, contributed_cents: contributedCents, net_before_cents: change.netBeforeCents, net_after_cents: change.netAfterCents, paid_before_cents: paidCents, paid_after_cents: after, excess_cents: plan.excessCents },
      },
      async () => {
        // One awaited write with its { error } read in place; the compare-and-swap predicate is `IS NULL` when the
        // counter was never written, else `= the value this correction was planned on`.
        const { data: moved, error } = await supabase
          .from("agent_cap_tracking")
          .update({ cap_paid_to_date: after / 100, is_capped: after >= capCents })
          .eq("id", r.id)
          .eq("brokerage_id", ctx.brokerageId)
          .filter("cap_paid_to_date", r.cap_paid_to_date === null ? "is" : "eq", r.cap_paid_to_date === null ? null : r.cap_paid_to_date)
          .select("id")
        if (error) { swapError = `the cap ledger refused the move: ${error.message}`; return { ok: false } }
        if (!moved || moved.length !== 1) { swapError = "the cap ledger moved underneath this correction — re-run the correction's cap move"; return { ok: false } }
        return { ok: true }
      },
      { settle: (x) => (x.ok ? { status: "executed", outcome: "cap_moved" } : { status: "failed", outcome: "refused", error: swapError }), replay: () => ({ ok: false }) },
      { client: supabase },
    )
    if (swapError) return { capDeltaCents: 0, excessCents: plan.excessCents, trackingId: r.id, finding: excessFinding, error: swapError }
    return { capDeltaCents: plan.capDeltaCents, excessCents: plan.excessCents, trackingId: r.id, finding: excessFinding, error: null }
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e))
  }
}

/**
 * VOID an UNPAID commission entry (owner ruling 1, wave 105): finance admins only, tenant from the
 * SESSION context, eligibility by the pure rule (lib/commission/distribution-correction.ts
 * planDistributionVoid — pending | approved, no paid_at, not voided, no posted correction, a reason ≤ 500
 * chars). The SAME row is stamped status 'voided' + voided_at + voided_reason (preserved: amounts
 * untouched, never deleted; the actor rides the ledger row — there is no voided_by column, and none is
 * added). A PAID entry is REFUSED with VOID_REFUSED_PAID: it is corrected through a reversal /
 * adjustment row (correctCommissionDistribution), never voided — m689's trigger would refuse the UPDATE
 * anyway, and the status predicate on the UPDATE keeps this command from ever reaching it.
 *
 * LAW 5 evidence, in order: withActionLedger (FINANCIAL, HUMAN_REQUESTED — the admin's reason rides
 * reason_detail) claims BEFORE the write and settles after it; the UPDATE is .select()ed and COUNTED
 * (§3: an UPDATE matching nothing resolves); then the summary re-stamp (voided row excluded), the
 * COMMISSION_UPDATED audit event (metadata.change 'distribution_voided'), and the read-only reconciler.
 */
export async function voidCommissionDistribution(
  input: VoidCommissionDistributionInput,
): Promise<KernelFinancialResult<VoidCommissionDistributionResult>> {
  const { ctx, distributionId } = input
  if (!isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
    return { success: false, error: "Only the brokerage's finance admins can void a commission entry." }
  }
  if (!ctx.brokerageId) return { success: false, error: "Missing brokerage context" }
  const supabase = createServiceClient()
  try {
    const { data: entry, error: readErr } = await supabase
      .from("commission_distributions")
      .select("id, brokerage_id, transaction_id, commission_id, agent_id, team_id, distribution_type, status, entry_type, calculated_amount, paid_at, voided_at")
      .eq("id", distributionId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()
    if (readErr) return { success: false, error: `Could not read the entry: ${readErr.message}` }
    if (!entry) return { success: false, error: "Commission entry not found" }
    // WAVE 159 (lane 159A1, Q33): the line's agent (or a team's own line's team) must be inside this seat's reach.
    const lineReach = await assertBooksReach(supabase, ctx, { pinned: true, agentId: (entry as { agent_id?: string | null }).agent_id ?? null, teamId: (entry as { team_id?: string | null }).team_id ?? null }, "commission entry", { act: "deal" })
    if (!lineReach.ok) return { success: false, error: lineReach.error }

    const { data: corrections, error: corrErr } = await supabase
      .from("commission_distributions")
      .select("status, paid_at")
      .eq("adjusts_distribution_id", distributionId)
      .eq("brokerage_id", ctx.brokerageId)
    if (corrErr) return { success: false, error: `Could not read the entry's corrections: ${corrErr.message}` }

    const e = entry as Record<string, unknown>
    const plan = planDistributionVoid({
      entry: { id: distributionId, status: (e.status as string | null) ?? null, entry_type: (e.entry_type as string | null) ?? null, paid_at: (e.paid_at as string | null) ?? null, voided_at: (e.voided_at as string | null) ?? null },
      corrections: (corrections ?? []) as Array<{ status: string | null; paid_at: string | null }>,
      reason: input.reason,
    })
    if (!plan.ok) return { success: false, error: plan.error }

    const now = new Date().toISOString()
    type Outcome = { ok: true; voidedAt: string } | { ok: false; error: string }
    const outcome = await withActionLedger<Outcome>(
      {
        brokerageId: ctx.brokerageId,
        action: "finance.commission_distribution.void",
        actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null },
        subject: { type: "commission_distribution", id: distributionId, ref: (e.transaction_id as string | null) ?? null },
        reasonCode: "HUMAN_REQUESTED",
        reasonDetail: plan.reason,
        riskClass: "FINANCIAL",
        systemSource: "commission_correction_screen",
        detail: {
          status_before: e.status ?? null,
          calculated_amount: e.calculated_amount ?? null,
          distribution_type: e.distribution_type ?? null,
          transaction_id: e.transaction_id ?? null,
          commission_id: e.commission_id ?? null,
          agent_id: e.agent_id ?? null,
        },
      },
      async (): Promise<Outcome> => {
        // The status predicate is the m689 guard: a posted / voided row is never matched, so the
        // append-only trigger is never hit; a 0-row match is REFUSED, not reported as success (§3).
        const { data: voided, error: updErr } = await supabase
          .from("commission_distributions")
          .update({ status: "voided", voided_at: now, voided_reason: plan.reason })
          .eq("id", distributionId)
          .eq("brokerage_id", ctx.brokerageId)
          .not("status", "in", '("paid","voided")')
          .is("paid_at", null)
          .select("id, voided_at")
        if (updErr) return { ok: false, error: `Void refused: ${updErr.message}` }
        if (!voided || voided.length !== 1) {
          return { ok: false, error: `Void not recorded (${voided?.length ?? 0} rows matched — already paid / voided, or not in this brokerage)` }
        }
        return { ok: true, voidedAt: ((voided[0] as { voided_at?: string | null }).voided_at as string | null) ?? now }
      },
      {
        settle: (r) => (r.ok ? { status: "executed", outcome: "voided" } : { status: "failed", outcome: "refused", error: r.error }),
        replay: (claim) => ({ ok: false, error: `Void already ${claim.kind === "in_flight" ? "in flight" : "recorded"} for this entry` }),
      },
      { client: supabase },
    )
    if (!outcome.ok) return { success: false, error: outcome.error }

    // The SUMMARY rows re-derived from the LIVE rows (voided excluded) — the void is already stamped, so
    // a refused re-stamp is REPORTED beside the success, never rolled into a failure.
    const restamp = await restampCommissionSummaries(supabase, {
      brokerageId: ctx.brokerageId,
      commissionId: (e.commission_id as string | null) ?? null,
      transactionId: (e.transaction_id as string | null) ?? null,
      agentId: (e.agent_id as string | null) ?? null,
      distributionType: (e.distribution_type as string | null) ?? null,
    })
    if (restamp.error) console.error("[financial] commission entry voided; summary re-stamp incomplete:", restamp.error)

    // WAVE 144 (lane 144D, owner ruling 9): a voided cap-contributing entry no longer counts toward the cap (an unpaid entry
    // has no posted corrections — planDistributionVoid — so its live net was its own amount and is now zero).
    const capLedger = await applyCapLedgerForEntryChange(supabase, ctx, {
      distributionId,
      transactionId: (e.transaction_id as string | null) ?? null,
      agentId: (e.agent_id as string | null) ?? null,
      distributionType: (e.distribution_type as string | null) ?? null,
      originalCents: Math.round(Number(e.calculated_amount ?? 0) * 100),
      netBeforeCents: Math.round(Number(e.calculated_amount ?? 0) * 100),
      netAfterCents: 0,
      reason: plan.reason,
    })
    if (capLedger.error) console.error("[financial] commission entry voided; cap ledger not moved:", capLedger.error)

    // WAVE 107 (107A): voiding the producing agent's SOURCE entry takes every residual it funded with it.
    if (e.distribution_type === "agent" && e.transaction_id) {
      const cascade = await reverseDerivedResiduals(supabase, {
        ctx, transactionId: e.transaction_id as string, commissionId: (e.commission_id as string | null) ?? null,
        sourceDistributionId: distributionId, trigger: "source_voided", reason: `source commission entry voided: ${plan.reason}`,
      })
      if (cascade.errors.length > 0) console.error("[financial] void landed; residual reversal incomplete:", cascade.errors.join("; "))
    }

    // The canonical commission event (KernelEvent vocabulary has no 'voided' — COMMISSION_UPDATED is the
    // distribution-level change event, and the change rides metadata). Audit row with lineage; no fan-out
    // (nobody has been ruled to be notified of a void — the ledger row above is the evidence).
    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      brokerageId: ctx.brokerageId,
      entityType: "commission_distribution",
      entityId: distributionId,
      event: KernelEvent.COMMISSION_UPDATED,
      actorUserId: ctx.userId,
      transactionId: (e.transaction_id as string | null) ?? undefined,
      metadata: {
        change: "distribution_voided",
        statusBefore: e.status ?? null,
        calculatedAmount: e.calculated_amount ?? null,
        distributionType: e.distribution_type ?? null,
        commissionId: e.commission_id ?? null,
        voidedAt: outcome.voidedAt,
        voidedReason: plan.reason,
        voidedBy: ctx.userId,
      },
      createdAt: outcome.voidedAt,
      auditOnly: true,
      client: supabase,
    }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "commission_distribution_void_echo", brokerageId: ctx.brokerageId, reason: "audit echo after the void landed; the action ledger row is the primary evidence" })

    // The read-only reconciler (104A): the projections are expected to agree now; a drift is a FINDING
    // reported with the result (and by the commission_amount_drift reaper), never a rollback.
    let reconciliation: VoidCommissionDistributionResult["reconciliation"] = null
    try {
      const { reconcileSummariesAgainstLedger } = await import("@/lib/commission/reconcile-tracking")
      const rec = await reconcileSummariesAgainstLedger(supabase, { brokerageId: ctx.brokerageId })
      reconciliation = { checked: rec.checked, drifts: rec.drifts.length, measured: rec.measured, warnings: rec.warnings }
      if (rec.drifts.length > 0) console.warn(`[financial] void of ${distributionId}: ${rec.drifts.length} projection(s) still drift from the ledger — see commission_amount_drift`)
    } catch (recErr) {
      reconciliation = { checked: 0, drifts: 0, measured: false, warnings: [`reconciler threw: ${recErr instanceof Error ? recErr.message : String(recErr)}`] }
    }

    return { success: true, data: { distributionId, voidedAt: outcome.voidedAt, summaries: restamp, reconciliation, capLedger } }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) }
  }
}

// ─── RESIDUAL ECONOMICS: FINANCE MANAGER REVIEW + REVERSAL (wave 107, lane 107A) ──────────────────
// Owner: "Agent B closes → Economic Event → Commission ledger → Residual relationship lookup → Rule
// evaluation → Residual ledger entry → Finance Manager review." Steps 1–5 are the waterfall (calculateCommission
// → 09 evaluateResidualRules on the close date → 11 posts commission_distributions 'residual' as 'pending' with
// per-entry action-ledger evidence + COMMISSION_DISTRIBUTED). Step 6 is HERE, on the existing correction screen
// (the CDA Commission Breakdown, canCorrectEntries): approve (pending → approved; only then does the deal's
// disbursement pay it — RESIDUAL_PAYABLE_FILTER) or reject (the existing VOID). Finance admins only
// (isBrokerageFinanceAdmin — §5: agents never see others' residuals), tenant from the SESSION context.

/**
 * APPROVE a residual entry (pending → approved). LAW 5: withActionLedger FINANCIAL / HUMAN_REQUESTED, claimed
 * BEFORE the write (idempotent per entry); the UPDATE is predicated on the pending residual shape and COUNTED
 * (§3: an UPDATE matching nothing resolves); then the COMMISSION_APPROVED audit event. Rejection = void.
 */
export async function approveResidualEntry(input: { ctx: FinancialActorContext; distributionId: string; note?: string | null }): Promise<KernelFinancialResult<{ distributionId: string; status: "approved" }>> {
  const { ctx, distributionId } = input
  if (!isBrokerageFinanceAdmin({ user_type: ctx.userType, is_tenant_principal: ctx.isTenantPrincipal })) {
    return { success: false, error: "Only the brokerage's finance admins approve residual entries." }
  }
  if (!ctx.brokerageId) return { success: false, error: "Missing brokerage context" }
  const supabase = createServiceClient()
  try {
    const { data: entry, error: readErr } = await supabase
      .from("commission_distributions")
      .select("id, transaction_id, commission_id, agent_id, team_id, distribution_type, status, entry_type, paid_at, calculated_amount")
      .eq("id", distributionId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()
    if (readErr) return { success: false, error: `Could not read the entry: ${readErr.message}` }
    if (!entry) return { success: false, error: "Residual entry not found" }
    // WAVE 159 (lane 159A1, Q33): the residual's beneficiary agent (or team) must be inside this seat's reach.
    const lineReach = await assertBooksReach(supabase, ctx, { pinned: true, agentId: (entry as { agent_id?: string | null }).agent_id ?? null, teamId: (entry as { team_id?: string | null }).team_id ?? null }, "residual entry", { act: "deal" })
    if (!lineReach.ok) return { success: false, error: lineReach.error }
    const e = entry as Record<string, unknown>
    const plan = planResidualApproval(e as { id: string; distribution_type: string | null; status: string | null; entry_type?: string | null; paid_at?: string | null })
    if (!plan.ok) return { success: false, error: plan.error }

    type Outcome = { ok: true } | { ok: false; error: string }
    const outcome = await withActionLedger<Outcome>(
      {
        brokerageId: ctx.brokerageId,
        action: "finance.residual.approve",
        actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null },
        subject: { type: "commission_distribution", id: distributionId, ref: (e.transaction_id as string | null) ?? null },
        reasonCode: "HUMAN_REQUESTED",
        reasonDetail: (input.note ?? "").trim() || "finance review approved the residual entry",
        idempotencyKey: `residual-approve:${distributionId}`,
        riskClass: "FINANCIAL",
        systemSource: "commission_correction_screen",
        detail: { transaction_id: e.transaction_id ?? null, commission_id: e.commission_id ?? null, beneficiary_agent_id: e.agent_id ?? null, calculated_amount: e.calculated_amount ?? null, status_before: e.status ?? null },
      },
      async (): Promise<Outcome> => {
        const { data: upd, error: updErr } = await supabase
          .from("commission_distributions")
          .update({ status: "approved" })
          .eq("id", distributionId)
          .eq("brokerage_id", ctx.brokerageId)
          .eq("distribution_type", "residual")
          .eq("status", "pending")
          .is("paid_at", null)
          .select("id")
        if (updErr) return { ok: false, error: `Approval refused: ${updErr.message}` }
        if (!upd || upd.length !== 1) return { ok: false, error: `Approval not recorded (${upd?.length ?? 0} rows matched — no longer pending, or not in this brokerage)` }
        return { ok: true }
      },
      {
        settle: (r) => (r.ok ? { status: "executed", outcome: "approved" } : { status: "failed", outcome: "refused", error: r.error }),
        replay: (claim) => ({ ok: false, error: `Approval already ${claim.kind === "in_flight" ? "in flight" : "recorded"} for this entry` }),
      },
      { client: supabase },
    )
    if (!outcome.ok) return { success: false, error: outcome.error }

    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      brokerageId: ctx.brokerageId,
      entityType: "commission_distribution",
      entityId: distributionId,
      event: KernelEvent.COMMISSION_APPROVED,
      actorUserId: ctx.userId,
      transactionId: (e.transaction_id as string | null) ?? undefined,
      metadata: { change: "residual_approved", calculatedAmount: e.calculated_amount ?? null, beneficiaryAgentId: e.agent_id ?? null, commissionId: e.commission_id ?? null },
      auditOnly: true,
      client: supabase,
    }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "residual_approved_echo", brokerageId: ctx.brokerageId, reason: "audit echo after the residual approval landed; the action ledger row is the primary evidence" })

    return { success: true, data: { distributionId, status: "approved" } }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * The residual consequence of a SOURCE commission void / reversal (planResidualReversal decides): unpaid
 * residuals of the same commission are VOIDED in place, paid ones get a NEW reversal row. Each write is its own
 * withActionLedger FINANCIAL claim keyed per (source, residual) — a re-run replays instead of double-reversing.
 * Called only from voidCommissionDistribution / correctCommissionDistribution after their own gate passed.
 */
async function reverseDerivedResiduals(
  supabase: ReturnType<typeof createServiceClient>,
  input: { ctx: FinancialActorContext; transactionId: string; commissionId: string | null; sourceDistributionId: string; trigger: "source_voided" | "source_reversed"; reason: string },
): Promise<{ voided: number; reversed: number; errors: string[] }> {
  const { ctx } = input
  const out = { voided: 0, reversed: 0, errors: [] as string[] }
  let q = supabase
    .from("commission_distributions")
    .select("id, transaction_id, commission_id, agent_id, team_id, distribution_type, source_of_funds, cap_status, status, entry_type, paid_at, voided_at, calculated_amount, adjusts_distribution_id")
    .eq("brokerage_id", ctx.brokerageId)
    .eq("transaction_id", input.transactionId)
    .eq("distribution_type", "residual")
  if (input.commissionId) q = q.eq("commission_id", input.commissionId)
  const { data: rows, error: readErr } = await q
  if (readErr) { out.errors.push(`residual read refused: ${readErr.message}`); return out }
  const all = (rows ?? []) as Array<ResidualReversalRow & Record<string, unknown>>
  const entries = all.filter((r) => (r.entry_type ?? "entry") === "entry")
  const correctionsByEntry = new Map<string, Array<{ calculated_amount: number | string | null; status?: string | null; paid_at?: string | null }>>()
  for (const c of all.filter((r) => (r.entry_type ?? "entry") !== "entry" && r.adjusts_distribution_id)) {
    const k = String(c.adjusts_distribution_id)
    correctionsByEntry.set(k, [...(correctionsByEntry.get(k) ?? []), c])
  }
  const reason = input.reason.slice(0, 500)
  const plan = planResidualReversal({ residuals: entries, correctionsByEntry, reason })
  const byId = new Map(entries.map((r) => [r.id, r]))

  type Outcome = { ok: true } | { ok: false; error: string }
  const ledgered = (action: string, residualId: string, run: () => Promise<Outcome>) => withActionLedger<Outcome>(
    {
      brokerageId: ctx.brokerageId,
      action,
      actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null },
      subject: { type: "commission_distribution", id: residualId, ref: input.transactionId },
      reasonCode: "HUMAN_REQUESTED",
      reasonDetail: reason,
      idempotencyKey: `${action}:${input.sourceDistributionId}:${residualId}`,
      riskClass: "FINANCIAL",
      systemSource: "commission_correction_screen",
      detail: { trigger: input.trigger, source_distribution_id: input.sourceDistributionId, transaction_id: input.transactionId, residual_id: residualId },
    },
    run,
    {
      settle: (r) => (r.ok ? { status: "executed", outcome: action.endsWith("void") ? "voided" : "reversed" } : { status: "failed", outcome: "refused", error: r.error }),
      replay: () => ({ ok: true }),
    },
    { client: supabase },
  )

  for (const id of plan.void) {
    const r = await ledgered("finance.residual.void", id, async () => {
      const { data: upd, error } = await supabase
        .from("commission_distributions")
        .update({ status: "voided", voided_at: new Date().toISOString(), voided_reason: reason })
        .eq("id", id).eq("brokerage_id", ctx.brokerageId)
        .not("status", "in", '("paid","voided")').is("paid_at", null)
        .select("id")
      if (error) return { ok: false, error: error.message }
      return (upd ?? []).length === 1 ? { ok: true } : { ok: false, error: `${(upd ?? []).length} rows matched` }
    })
    if (r.ok) out.voided++; else out.errors.push(`void ${id}: ${r.error}`)
  }
  for (const rev of plan.reverse) {
    const o = byId.get(rev.id) as Record<string, unknown>
    const r = await ledgered("finance.residual.reverse", rev.id, async () => {
      const now = new Date().toISOString()
      const { data: ins, error } = await supabase
        .from("commission_distributions")
        .insert({
          brokerage_id: ctx.brokerageId, transaction_id: input.transactionId, commission_id: o.commission_id ?? null,
          agent_id: o.agent_id ?? null, team_id: o.team_id ?? null, distribution_type: "residual",
          source_of_funds: o.source_of_funds ?? "brokerage", cap_status: o.cap_status ?? null,
          calculation_type: "flat", calculation_value: rev.amount, calculated_amount: rev.amount,
          status: "paid", paid_at: now, entry_type: "reversal", adjusts_distribution_id: rev.id,
          correction_reason: reason, corrected_by: ctx.userId,
        })
        .select("id")
      if (error) return { ok: false, error: error.message }
      return (ins ?? []).length === 1 ? { ok: true } : { ok: false, error: `${(ins ?? []).length} rows written` }
    })
    if (r.ok) out.reversed++; else out.errors.push(`reverse ${rev.id}: ${r.error}`)
  }

  if (out.voided + out.reversed > 0) {
    await sentinelWrite(supabase, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      brokerageId: ctx.brokerageId,
      entityType: "commission_distribution",
      entityId: input.sourceDistributionId,
      event: KernelEvent.COMMISSION_UPDATED,
      actorUserId: ctx.userId,
      transactionId: input.transactionId,
      metadata: { change: "residual_reversed", trigger: input.trigger, voided: plan.void, reversed: plan.reverse, untouched: plan.untouched },
      auditOnly: true,
      client: supabase,
    }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "residual_reversed_echo", brokerageId: ctx.brokerageId, reason: "audit echo after the residual reversal landed; each residual's action ledger row is the primary evidence" })
  }
  return out
}
