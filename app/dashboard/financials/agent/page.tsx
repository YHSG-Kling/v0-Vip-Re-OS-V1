import { documentOpenHref } from "@/lib/storage/signed-doc-url"
import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { ensureAgentContextInPlace } from "@/lib/identity/ensure-agent-context"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { EarningsKPIRow } from "@/app/components/financials/EarningsKPIRow"
import { CapProgressBar } from "@/app/components/financials/CapProgressBar"
import { CommissionBreakdownTable } from "@/app/components/financials/CommissionBreakdownTable"
import { 
  
  PieChart, 
  
  Users, 
  AlertCircle,
  BarChart3,
  Briefcase
} from "lucide-react"
import { ExpensesDonutChart } from "./expenses-chart"
import { EarningsTrendChart } from "./earnings-trend-chart"
import { FinancialCommandStrip, type FinancialPriority } from "@/app/dashboard/financials/components/os/financial-command-strip"
import { ProfitabilityRadar } from "@/app/dashboard/financials/components/os/profitability-radar"
import { FinancialActionStack, type FinancialAction } from "@/app/dashboard/financials/components/os/financial-action-stack"
import { SettlementResponsibilityCard } from "@/app/dashboard/financials/components/settlement-responsibility-card"
import { ProfitLossReportPanel } from "@/app/dashboard/financials/components/os/profit-loss-report-panel"




import { getProviderConnectionStatus } from "@/app/actions/accounting-sync"
import { createServiceClient } from "@/lib/supabase/service"
import { ACCOUNTING_OFFERINGS, readScopedAccounting } from "@/lib/connections/accounting-scopes"
import { connectionScopeForUserType } from "@/lib/connections/field-spec"
import { defaultQbReconciliationPeriod, loadAgentQbReconciliation } from "@/lib/finance/qb-reconciliation"
import { ProviderConnectionCard } from "@/app/settings/accounting/provider-connection-card"
import { QbReconciliationCard } from "@/app/settings/accounting/qb-reconciliation-card"
import { QbScopedExportButton } from "../components/qb-scoped-export-button"
import { pushAgentCommissionToQuickBooksAction } from "@/app/actions/accounting-sync"
import { AgentFinancialsClient } from "./agent-financials-client"
import { getMyOpenCharges } from "@/app/actions/brokerage-fees"
import { loadAgentFinancialDashboardSummaryAction } from "@/app/actions/financial-kernel"
import { CommissionTermsPanel } from "./components/commission-terms-panel"
import { ArrowRight, Scale, TrendingUp, Receipt } from "lucide-react"
import Link from "next/link"
import type { AgentFeeCharge } from "@/app/actions/brokerage-fees"
import { usd } from "@/lib/format/money"

// TOMBSTONE: app/dashboard/financials/agent/agent-net-position-card.tsx merged here (its one importer); this file is the survivor.
/**
 * Net position — owned by finance_manager.
 *
 * Walkthrough [106]: "My fees — Recurring fees + one time fees own brokerage separate
 * from commissions (this should be under one umbrella)."
 *
 * The nav already grouped Earnings and My Fees under one Financials item, but that only
 * put the two screens next to each other. An agent still had to open both and do the
 * subtraction in their head to answer the question they actually care about: what do I
 * clear? This card answers it on the earnings page, reading the SAME source as the fees
 * detail page (agent_fee_charges via getMyOpenCharges) so the two can never disagree.
 *
 * The per-charge ledger stays where it is — this is a summary line with a way through
 * to the detail, not a second copy of it.
 */

// TOMBSTONE (§1.1, 2026-09-08): local `usd` lived here; survivor lib/format/money.ts:usd

function AgentNetPositionCard({
  ytdNet,
  charges,
}: {
  ytdNet: number
  charges: AgentFeeCharge[]
}) {
  const open = charges.filter(c => c.status === "open" || c.status === "overdue")
  const overdue = charges.filter(c => c.status === "overdue")
  const disputed = charges.filter(c => c.status === "disputed")
  const owed = open.reduce((s, c) => s + c.amount, 0)
  const overdueAmount = overdue.reduce((s, c) => s + c.amount, 0)
  const net = ytdNet - owed

  return (
    <Card>
      <CardContent className="p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Scale className="h-4 w-4 text-primary" />
          <span className="font-medium text-sm">Net position</span>
          <Link
            href="/dashboard/financials/agent/fees"
            className="ml-auto text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
          >
            Fee detail <ArrowRight className="h-3 w-3" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <TrendingUp className="h-3.5 w-3.5" />
              Earned YTD
            </div>
            <p className="text-xl font-bold mt-1">{usd(ytdNet)}</p>
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Receipt className="h-3.5 w-3.5" />
              Owed to brokerage
            </div>
            <p className={`text-xl font-bold mt-1 ${owed > 0 ? "text-amber-600" : ""}`}>{usd(owed)}</p>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Net to you</div>
            <p className={`text-xl font-bold mt-1 ${net < 0 ? "text-red-600" : "text-emerald-600"}`}>
              {usd(net)}
            </p>
          </div>
        </div>

        {/* The read — only says something when there is something to say. */}
        {(overdue.length > 0 || disputed.length > 0 || owed > 0) && (
          <div className="border-t pt-3 text-sm text-muted-foreground space-y-1">
            {overdue.length > 0 && (
              <p>
                <Badge className="bg-red-100 text-red-800 text-xs mr-2">Overdue</Badge>
                {overdue.length} {overdue.length === 1 ? "charge is" : "charges are"} past due,
                totalling {usd(overdueAmount)} — settle these before your next disbursement.
              </p>
            )}
            {disputed.length > 0 && (
              <p>
                <Badge className="bg-orange-100 text-orange-800 text-xs mr-2">Disputed</Badge>
                {disputed.length} {disputed.length === 1 ? "charge is" : "charges are"} under dispute
                and excluded from the total above until resolved.
              </p>
            )}
            {overdue.length === 0 && disputed.length === 0 && owed > 0 && (
              <p>{open.length} open {open.length === 1 ? "charge" : "charges"}, none past due.</p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}


export const dynamic = "force-dynamic"

export default async function AgentFinancialsPage() {
  const supabase = await createClient()

  // Heal an incomplete account IN PLACE (provision the agent/brokerage records
  // right here) rather than bouncing the user off the Financials page they're on.
  const context = await ensureAgentContextInPlace()

  // Genuinely signed out → the login page is the correct destination.
  if (!context.isAuthenticated) redirect("/login")

  // Heal genuinely couldn't complete (pending invite / non-agent user type) — show
  // an honest in-place notice instead of a bounce.
  if (!context.agentId || !context.brokerageId) {
    return (
      <div className="max-w-2xl mx-auto p-6 text-sm text-muted-foreground">
        Finishing your account setup — refresh in a moment to view your financials.
      </div>
    )
  }

  const { agentId: agentIdRaw, brokerageId: brokerageIdRaw } = context
  const agentId = agentIdRaw!
  const brokerageId = brokerageIdRaw!
  const currentYear = new Date().getFullYear()

  // Load agent financial summary via kernel command (replaces 16 individual DB queries)
  const financialSummaryResult = await loadAgentFinancialDashboardSummaryAction({
    agentId,
    brokerageId,
  })

  // A DATA failure (context/summary couldn't load) is NOT an auth failure — never
  // bounce a signed-in agent to /login. Show an honest, in-place state instead.
  if (!financialSummaryResult.success) {
    return (
      <div className="max-w-2xl mx-auto p-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <AlertCircle className="h-5 w-5 text-amber-600" />
              Financials aren&rsquo;t available right now
            </CardTitle>
            <CardDescription>
              You&rsquo;re still signed in — this is a data issue, not a sign-in problem.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              {financialSummaryResult.error ??
                "We couldn't load your financial summary. Please try again in a moment."}
            </p>
            <div className="flex gap-3">
              <a href="/dashboard/financials/agent" className="text-blue-600 hover:underline">
                Retry
              </a>
              <a href="/dashboard" className="text-blue-600 hover:underline">
                Back to dashboard
              </a>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  const summary = financialSummaryResult.data!

  // Fetch accounting sync status in parallel (not in kernel scope yet)
  const syncStatus = await getProviderConnectionStatus(brokerageId!).catch(() => null)

  // ── My Books (scope-aware accounting connection) ───────────────────────────
  // The AGENT's own QuickBooks — owner (owner_type='agent', owner_id=<auth user
  // id>), exact match, never the brokerage's connection. The OAuth route derives
  // scope from the user's role, so only an agent-scope login gets the button.
  const svcBooks = createServiceClient()
  const agentBooks = await readScopedAccounting(svcBooks, "agent", context.userId).catch(() => null)
  const agentScopeMatches = connectionScopeForUserType(context.userType).scope === "agent"
  // MY MEETINGS (round 39) — the agent's own Zoom (exact owner match on
  // owner_type='agent', owner_id=<auth user id>): Zoom appointments this agent
  // books host on their account first (then team, then brokerage).
  const { readScopedZoom } = await import("@/lib/connections/zoom")
  const agentZoom = await readScopedZoom(svcBooks, "agent", context.userId).catch(() => null)
  // Last honest export marker. (The earlier note here said the column "arrives
  // with the scoped-accounting-export migration" — that migration IS applied:
  // agent_commissions carries quickbooks_export_id and quickbooks_synced_at on
  // the live schema. Corrected wave 26.)
  let agentBooksLastSyncedAt: string | null = null
  if (agentBooks?.quickbooks.connected && agentId) {
    const { data: lastExport } = await svcBooks
      .from("agent_commissions")
      .select("quickbooks_synced_at")
      .eq("agent_id", agentId)
      .not("quickbooks_synced_at", "is", null)
      .order("quickbooks_synced_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    agentBooksLastSyncedAt = ((lastExport as { quickbooks_synced_at?: string | null } | null)?.quickbooks_synced_at) ?? null
  }

  // THE NEXT COMMISSION AVAILABLE TO EXPORT (wave 26). The scoped export lane
  // (lib/finance/scoped-accounting-export.ts) had no caller at all, so an agent
  // with their own QuickBooks connected could see the reconciliation gap below
  // and had no way to close it. Offer the oldest PAID commission that carries no
  // export marker yet — oldest first so the backlog drains in order.
  // Best-effort: a refused read simply offers no button.
  let nextExportableCommissionId: string | null = null
  if (agentBooks?.quickbooks.connected && agentId) {
    const { data: unexported, error: unexportedErr } = await svcBooks
      .from("agent_commissions")
      .select("id")
      .eq("agent_id", agentId)
      .eq("status", "paid")
      .is("quickbooks_export_id", null)
      .order("close_date", { ascending: true })
      .limit(1)
      .maybeSingle()
    // supabase-js RESOLVES refusals — a refused read is not "nothing to export".
    if (unexportedErr) {
      console.error("[agent-financials] unexported-commission read refused:", unexportedErr.message)
    } else {
      nextExportableCommissionId = (unexported as { id?: string } | null)?.id ?? null
    }
  }

  // QuickBooks reconciliation (round 37) — the agent's closed commissions vs
  // the OS-recorded export markers. Best-effort: a failed read renders nothing.
  const agentReconciliation = agentScopeMatches
    ? await loadAgentQbReconciliation(svcBooks, {
        agentUserId: context.userId,
        ...defaultQbReconciliationPeriod(),
      }).catch(() => null)
    : null

  // Fee charges — the SAME source the fees detail page reads, so the net-position
  // summary and the per-charge ledger can never disagree. Best-effort: a failed read
  // renders an empty fee side rather than breaking the earnings page.
  const feeCharges = await getMyOpenCharges().catch(() => [])

  // Load the agent's saved budget for the current year (latest if regenerated)
  const { data: budgetRow, error: budgetError } = await supabase
    .from("budgets")
    .select("id, income_goal, budget_data")
    .eq("agent_id", agentId)
    .eq("year", currentYear)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  // Extract data from kernel result
  const mtdEarnings = summary.mtdEarnings ?? 0
  const ytdEarnings = summary.ytdEarnings ?? 0
  const businessExpenses = summary.expenses ?? []
  const pendingCommissions = summary.pendingCommissions ?? []
  const teamSplits = summary.teamSplits ?? []
  const bonusCredits = summary.bonusCredits ?? []
  const monthlyTrend = summary.monthlyTrendData ?? []
  const ytdTransactionCount = summary.ytdTransactionCount ?? 0
  const commissionProfile = summary.commissionProfile ?? null
  const capTrackingRaw = summary.capTracking ?? null
  const capTracking = capTrackingRaw ? {
    cap_amount: capTrackingRaw.capAmount,
    cap_paid_to_date: capTrackingRaw.capPaidToDate,
    is_capped: capTrackingRaw.capIsCapped,
    anniversary_start: capTrackingRaw.anniversaryStart,
    anniversary_end: capTrackingRaw.anniversaryEnd,
  } : null
  // `summary.agentData` is no longer read on this page. Its only two consumers
  // were the cap fallbacks below, and both were reading `agents.cap_amount` /
  // `agents.cap_progress` — the copy the commission engine never applies, in
  // units that did not match what they were compared against. The kernel still
  // returns the field; this page simply has nothing left to ask it for.
  const pipelineTransactions = summary.pipelineTransactions ?? []
  const earningsHistory = summary.earningsHistory ?? []

  // Additional derived data
  const currentBilling = null
  const existingBudget = budgetError ? null : budgetRow
  const processedEarningsHistory = earningsHistory ?? []

  // Helper function to process monthly trend data
  function processMonthlyTrend(data: any[]) {
    const monthlyMap = new Map<string, { gross: number; net: number }>()

    data.forEach((record) => {
      const date = new Date(record.paid_date)
      const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
      
      if (!monthlyMap.has(monthKey)) {
        monthlyMap.set(monthKey, { gross: 0, net: 0 })
      }
      
      const current = monthlyMap.get(monthKey)!
      current.gross += record.gross_commission || 0
      current.net += record.agent_net || 0
    })

    // Get last 12 months
    const result = []
    const now = new Date()
    
    for (let i = 11; i >= 0; i--) {
      const date = new Date(now.getFullYear(), now.getMonth() - i, 1)
      const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
      const monthLabel = date.toLocaleDateString("en-US", { month: "short" })
      
      const values = monthlyMap.get(monthKey) || { gross: 0, net: 0 }
      result.push({
        month: monthLabel,
        gross: values.gross,
        net: values.net,
      })
    }
    
    return result
  }

  // Calculate expense totals by category (same logic as before)
  const expensesByCategory = businessExpenses.reduce((acc: Record<string, number>, expense: any) => {
    const category = expense.category || "Other"
    acc[category] = (acc[category] || 0) + (expense.amount || 0)
    return acc
  }, {})

  const totalExpensesMTD = businessExpenses
    .filter((e: any) => {
      const expenseDate = new Date(e.expense_date)
      const now = new Date()
      return expenseDate.getMonth() === now.getMonth() && expenseDate.getFullYear() === now.getFullYear()
    })
    .reduce((sum: number, e: any) => sum + (e.amount || 0), 0)

  const totalExpensesYTD = businessExpenses
    .filter((e: any) => new Date(e.expense_date).getFullYear() === currentYear)
    .reduce((sum: number, e: any) => sum + (e.amount || 0), 0)

  // Filter pending pipeline (not yet paid)
  const pipelineDeals = pendingCommissions.filter(
    (c: any) => c.transactions?.status === "active" || c.transactions?.status === "pending"
  )
  const totalPipelineValue = pipelineDeals.reduce((sum: number, c: any) => sum + (c.total_commission || 0), 0)

  // Team split totals
  const totalTeamSplitsPaid = teamSplits.reduce((sum: number, s: any) => sum + (s.calculated_amount || 0), 0)

  // Process monthly trend data
  const monthlyTrendData = processMonthlyTrend(monthlyTrend)

  // Calculate net income after expenses
  const ytdNetAfterExpenses = (ytdEarnings?.agent_net || 0) - totalExpensesYTD

  // Build financial priority
  const financialPriority: FinancialPriority | null = (() => {
    const pendingAmount = totalPipelineValue
    const pendingCount = pipelineDeals.length
    
    if (pendingCount > 3 && pendingAmount > 50000) {
      return {
        id: "pending-commissions",
        title: "Multiple Pending Commissions",
        description: `${pendingCount} deals worth ${new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(pendingAmount)} in pipeline`,
        urgency: "high",
        metric: new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(pendingAmount),
        metricLabel: "pending",
        ctaLabel: "Review Pipeline",
        ctaHref: "/dashboard/financials/commissions",
      }
    }
    
    if (totalExpensesMTD > (mtdEarnings?.agent_net || 0) * 0.5 && totalExpensesMTD > 1000) {
      return {
        id: "expense-pressure",
        title: "Expense Pressure This Month",
        description: "Expenses are running high relative to income",
        urgency: "medium",
        metric: new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(totalExpensesMTD),
        metricLabel: "MTD expenses",
        ctaLabel: "Track Expenses",
        ctaHref: "/dashboard/financials/expenses",
      }
    }
    
    return null
  })()

  // Build action stack
  const financialActions: FinancialAction[] = []
  
  if (pipelineDeals.length > 0) {
    financialActions.push({
      id: "review-pending",
      title: "Review Pending Commissions",
      description: `${pipelineDeals.length} commission${pipelineDeals.length !== 1 ? "s" : ""} awaiting close`,
      priority: pipelineDeals.length > 3 ? "high" : "medium",
      type: "commission",
      value: totalPipelineValue,
      href: "/dashboard/financials/commissions",
    })
  }
  
  financialActions.push({
    id: "log-expense",
    title: "Log New Expense",
    description: "Track business expenses for tax deductions",
    priority: "low",
    type: "expense",
    href: "/dashboard/financials/expenses",
  })
  
  financialActions.push({
    id: "generate-pl",
    title: "Generate P&L Report",
    description: "AI-powered profit and loss analysis",
    priority: "low",
    type: "report",
  })

  // Format expenses for planning components
  const formattedExpenses = businessExpenses.map((e: any) => ({
    id: e.id,
    category: e.category || "Uncategorized",
    amount: e.amount || 0,
    description: e.description || "",
    receipt_url: documentOpenHref(e.receipt_url) ?? undefined,
    date: e.expense_date,
  }))

  return (
    <div className="container mx-auto p-6 space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold tracking-tight">My Earnings</h1>
        <p className="text-muted-foreground mt-1">
          Track your commissions, cap progress, and financial performance
        </p>
      </div>

      {/* NET POSITION — walkthrough [106]: "my fees ... own brokerage separate from
          commissions (this should be under one umbrella)". Grouping the two pages under
          one nav item was only half of it: an agent still had to visit two screens and
          do the subtraction themselves to learn what they actually clear. What they
          take home is earnings MINUS what they owe the brokerage, so the fees figure
          belongs on the earnings page. The per-charge detail stays on its own page —
          this is the summary line, not a second copy of the ledger. */}
      <AgentNetPositionCard ytdNet={ytdEarnings?.agent_net || 0} charges={feeCharges} />

      <AgentFinancialsClient
        agentId={agentId}
        brokerageId={brokerageId}
        ytdGCI={ytdEarnings?.gross_commission || 0}
        ytdExpenses={totalExpensesYTD}
        ytdTransactionCount={ytdTransactionCount}
        expenses={formattedExpenses}
        syncStatus={syncStatus as any}
        currentBilling={currentBilling ?? null}
        existingBudget={existingBudget ?? null}
        pipelineTransactions={(pipelineTransactions as any[]) ?? []}
        commissionProfile={commissionProfile ?? null}
        capTracking={capTracking ?? null}
      >
        {/* Financial Command Strip */}
        <FinancialCommandStrip
        priority={financialPriority}
        periodSummary={{
          mtdRevenue: mtdEarnings?.agent_net || 0,
          ytdRevenue: ytdEarnings?.agent_net || 0,
          pendingCommissions: totalPipelineValue,
          expensesMTD: totalExpensesMTD,
        }}
        role="agent"
      />

      {/* Section 1: KPI Row */}
      <EarningsKPIRow
        mtdAgentNet={mtdEarnings?.agent_net || 0}
        ytdAgentNet={ytdEarnings?.agent_net || 0}
        ytdGrossCommission={ytdEarnings?.gross_commission || 0}
        ytdTransactionCount={ytdTransactionCount}
      />

      {/*
        Section 2: Cap Progress — agent_cap_tracking ONLY.

        THE FALLBACK WAS A UNITS BUG, not a safety net. It read
        `capTracking?.cap_paid_to_date ?? agentData?.cap_progress` — DOLLARS on
        the left, a 0-100 PERCENTAGE on the right (its writer computed
        `ytd_gci / cap_amount * 100`). So exactly when the ledger was missing —
        the case measured on three of four capped agents — this bar rendered "43"
        as $43 collected against a $100,000 cap. And `cap_progress` measured what
        the AGENT KEPT, while a cap ceilings what the BROKERAGE COLLECTS
        (07-apply-cap.ts), so the two operands were never the same quantity.

        Both `agents` columns are the copy the engine never reads and are dropped
        in m463. No cap window now renders as "no cap", which is the truthful
        statement, and is what the payout engine does with the same absence.
      */}
      <CapProgressBar
        capAmount={capTracking?.cap_amount ?? null}
        capProgress={capTracking?.cap_paid_to_date ?? 0}
        capProgressPct={capTrackingRaw?.capProgressPct || 0}
        bonusCredits={bonusCredits.reduce((sum: number, b: any) => sum + (b.amount || b.credit_amount || 0), 0)}
        isCapped={capTracking?.is_capped ?? false}
        anniversaryStart={capTracking?.anniversary_start ?? undefined}
        anniversaryEnd={capTracking?.anniversary_end ?? undefined}
      />

      {/* Section 3: Commission Breakdown Table */}
      <CommissionBreakdownTable earningsHistory={processedEarningsHistory} />

      {/* Section 4 & 5: Two column layout */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Section 4: Business Expenses Breakdown */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <PieChart className="h-5 w-5 text-purple-600" />
              <div>
                <CardTitle>Business Expenses</CardTitle>
                <CardDescription>Expense breakdown by category</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {Object.keys(expensesByCategory).length > 0 ? (
              <div className="space-y-4">
                <ExpensesDonutChart data={expensesByCategory} />
                <div className="grid grid-cols-2 gap-4 pt-4 border-t">
                  <div className="text-center">
                    <p className="text-lg font-semibold text-purple-600">
                      ${totalExpensesMTD.toLocaleString()}
                    </p>
                    <p className="text-xs text-muted-foreground">MTD Expenses</p>
                  </div>
                  <div className="text-center">
                    <p className="text-lg font-semibold text-purple-600">
                      ${totalExpensesYTD.toLocaleString()}
                    </p>
                    <p className="text-xs text-muted-foreground">YTD Expenses</p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                <PieChart className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>No expenses recorded yet</p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Section 5: Pipeline Earnings */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Briefcase className="h-5 w-5 text-amber-600" />
                <div>
                  <CardTitle>Pipeline Earnings</CardTitle>
                  <CardDescription>Projected — not yet paid</CardDescription>
                </div>
              </div>
              <Badge variant="outline" className="bg-amber-50 text-amber-700">
                Projected
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            {pipelineDeals.length > 0 ? (
              <div className="space-y-3">
                {pipelineDeals.slice(0, 5).map((deal: any) => (
                  <div
                    key={deal.id}
                    className="flex items-center justify-between p-3 bg-muted/50 rounded-lg"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm truncate">
                        {deal.transactions?.property_address || "Pending Deal"}
                      </p>
                      <div className="flex items-center gap-2 mt-1">
                        <Badge variant="secondary" className="text-xs">
                          {deal.transactions?.stage || "In Progress"}
                        </Badge>
                        <a
                          href={`/dashboard/transactions/${deal.transaction_id}#deposits`}
                          className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                        >
                          View Deposits
                        </a>
                        {/* WAVE 153 (lane 153B, owner ruling 4): change this deal's commission before it closes. */}
                        <CommissionTermsPanel transactionId={deal.transaction_id} label={deal.transactions?.property_address ?? null} />
                      </div>
                    </div>
                    <p className="font-semibold text-amber-700 ml-3 shrink-0">
                      ${deal.total_commission?.toLocaleString() || 0}
                    </p>
                  </div>
                ))}
                <div className="pt-3 border-t">
                  <div className="flex items-center justify-between">
                    <p className="text-sm text-muted-foreground">Total Pipeline Value</p>
                    <p className="text-xl font-bold text-amber-600">
                      ${totalPipelineValue.toLocaleString()}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                <Briefcase className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>No pending deals in pipeline</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Section 6: Team Split Detail */}
      {teamSplits.length > 0 && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-blue-600" />
              <div>
                <CardTitle>Team Split Detail</CardTitle>
                <CardDescription>Revenue shared with team</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {teamSplits.slice(0, 5).map((split: any) => (
                <div
                  key={split.id}
                  className="flex items-center justify-between p-3 border rounded-lg"
                >
                  <p className="text-sm">
                    {split.transactions?.property_address || "Transaction"}
                  </p>
                  <p className="font-medium text-blue-600">
                    ${split.calculated_amount?.toLocaleString() || 0}
                  </p>
                </div>
              ))}
              <div className="pt-3 border-t">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-muted-foreground">Total Team Splits Paid</p>
                  <p className="text-lg font-bold text-blue-600">
                    ${totalTeamSplitsPaid.toLocaleString()}
                  </p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Section 7: 12-Month Trend Chart */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-green-600" />
            <div>
              <CardTitle>12-Month Earnings Trend</CardTitle>
              <CardDescription>Monthly agent net and gross commission</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {monthlyTrendData.length > 0 ? (
            <EarningsTrendChart data={monthlyTrendData} />
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              <BarChart3 className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p>No earnings data for trend analysis yet</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Section 8: OS Components - Profitability Radar & Action Stack */}
      <div className="grid gap-6 lg:grid-cols-2">
        <ProfitabilityRadar
          metrics={{
            grossIncome: ytdEarnings?.gross_commission || 0,
            netProfit: ytdNetAfterExpenses,
            profitMargin: (ytdEarnings?.gross_commission || 0) > 0 
              ? (ytdNetAfterExpenses / (ytdEarnings?.gross_commission || 1)) * 100 
              : 0,
            expenseRatio: (ytdEarnings?.agent_net || 0) > 0 
              ? (totalExpensesYTD / (ytdEarnings?.agent_net || 1)) * 100 
              : 0,
            // Percent of cap collected, from the ledger. The branch that used to
            // sit in front of this one preferred `agents.cap_progress` — and
            // that BEAT the ledger whenever `agents.cap_amount` was set, which
            // is precisely the stale copy the engine never applies. Worse, it
            // was `ytd_gci / cap_amount`: the agent's own earnings measured
            // against a ceiling on the BROKERAGE's, so on a 70/30 it read ~43%
            // when the true figure was ~30%. One source now, and it is the one
            // that decides the cheque.
            targetProgress: capTracking?.cap_amount
              ? Math.min(((capTracking.cap_paid_to_date ?? 0) / capTracking.cap_amount) * 100, 100)
              : undefined,
          }}
          period="ytd"
        />
        
        {/* WAVE 157 (lane 157F, D15): what is owed, who must pay, the status — scoped to this viewer by the server action. */}
        <SettlementResponsibilityCard title="Your commission — who pays you" />
        <FinancialActionStack actions={financialActions} />
      </div>

        {/* Section 9: P&L Report Generator */}
        <ProfitLossReportPanel agentId={agentId} />

        {/* Section 10: My Books — the AGENT's own accounting connections (scope-aware) */}
        {agentBooks && (
          <div className="space-y-3">
            <div>
              <h2 className="text-xl font-semibold">My Books</h2>
              <p className="text-sm text-muted-foreground">
                Your personal accounting — separate from the brokerage&apos;s books. Closed
                commissions export to your own QuickBooks and show &quot;Not synced&quot; until a
                real export happens.
              </p>
            </div>
            <div className="grid gap-6 md:grid-cols-2">
              <ProviderConnectionCard
                provider="quickbooks"
                scope="agent"
                status={agentBooks.quickbooks.offering.status}
                connected={agentBooks.quickbooks.connected}
                companyName={agentBooks.quickbooks.accountName ?? agentBooks.quickbooks.realmId}
                lastSyncedAt={agentBooksLastSyncedAt}
                connectPath={agentBooks.quickbooks.offering.connectPath}
                note={agentBooks.quickbooks.offering.verdict}
                canConnect={agentScopeMatches}
                connectDisabledReason="Your login doesn't map to a personal agent scope — this card connects an agent's own QuickBooks."
              />
              <ProviderConnectionCard
                provider="stripe"
                scope="agent"
                status={ACCOUNTING_OFFERINGS.agent.stripe.status}
                connected={false}
                note={ACCOUNTING_OFFERINGS.agent.stripe.verdict}
              />
              {/* MEETINGS (round 39) — the agent's own Zoom, same card idiom + provider gating. */}
              {agentZoom && (
                <ProviderConnectionCard
                  provider="zoom"
                  scope="agent"
                  status={agentZoom.offering.status}
                  connected={agentZoom.connected}
                  companyName={agentZoom.accountEmail}
                  connectPath={agentZoom.offering.connectPath}
                  note={agentZoom.offering.verdict}
                  canConnect={agentScopeMatches && agentZoom.providerGap === null}
                  connectDisabledReason={
                    agentZoom.providerGap ??
                    "Your login doesn't map to a personal agent scope — this card connects an agent's own Zoom."
                  }
                />
              )}
            </div>
            {/* QuickBooks reconciliation (round 37) — commissions vs OS-recorded exports. */}
            {agentReconciliation && <QbReconciliationCard recon={agentReconciliation} />}
            {/* Close the reconciliation gap the card above reports (wave 26). */}
            {nextExportableCommissionId && (
              <QbScopedExportButton
                label="Sync next commission to QuickBooks"
                run={pushAgentCommissionToQuickBooksAction.bind(null, nextExportableCommissionId)}
              />
            )}
          </div>
        )}
      </AgentFinancialsClient>
    </div>
  )
}
