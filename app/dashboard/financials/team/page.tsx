import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { resolveLedTeamId } from "@/lib/kernel/resolve-user-team"
import { isBrokerageFinanceAdminGrantRole } from "@/lib/auth/resolve-user-role"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import Link from "next/link"
import { DollarSign, Users, TrendingUp, Award, Target, AlertTriangle } from "lucide-react"
import { TeamRevenueChart } from "./team-revenue-chart"
import { FinancialCommandStrip, type FinancialPriority } from "@/app/dashboard/financials/components/os/financial-command-strip"
import { FinancialActionStack, type FinancialAction } from "@/app/dashboard/financials/components/os/financial-action-stack"
import { SettlementResponsibilityCard } from "@/app/dashboard/financials/components/settlement-responsibility-card"




import { loadBrokerageFinancialSummaryAction } from "@/app/actions/financial-kernel"
import { createServiceClient } from "@/lib/supabase/service"
import { ACCOUNTING_OFFERINGS, readScopedAccounting, type ScopedAccountingStatus } from "@/lib/connections/accounting-scopes"
import { defaultQbReconciliationPeriod, loadTeamQbReconciliation, type ScopeQbReconciliation } from "@/lib/finance/qb-reconciliation"
import { ProviderConnectionCard } from "@/app/settings/accounting/provider-connection-card"
import { QbReconciliationCard } from "@/app/settings/accounting/qb-reconciliation-card"
import { QbScopedExportButton } from "../components/qb-scoped-export-button"
import { pushTeamPnlToQuickBooksAction } from "@/app/actions/accounting-sync"
// Owner ruling 26 (2026-12-23): "team leads can export their teams' numbers only" — the server scopes each export to the deals
// credited to a team the viewer leads (app/actions/financials.ts exportCommissionsCSV); the button only asks.
import { ExportCSVButton } from "@/app/components/features/financial/ExportCSVButton"

export const dynamic = "force-dynamic"

// Get current period label (e.g., "2026-03")
function getCurrentPeriodLabel() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`
}

export default async function TeamFinancialsPage() {
  const supabase = await createClient()

  // Get agent context
  const { agentId: agentIdRaw, brokerageId: brokerageIdRaw } = await getAgentContext()
  const agentId = agentIdRaw!
  const brokerageId = brokerageIdRaw!

  // Who may see TEAM financials — and it is not a label.
  //
  // Owner ruling: "a team lead is an agent that runs their own team." Leading is
  // a FACT recorded in teams.team_lead_id, and on live data the label is not just
  // a weaker proxy for it, it is UNCORRELATED: teamlead@vip.demo runs a team and
  // carries user_type='agent', while the one account carrying user_type='team_lead'
  // runs no team at all. So the old roster gate bounced the real team lead to
  // /dashboard/financials/agent and would have admitted somebody with no team.
  //
  // m444 fixed exactly this in RLS (public.current_user_led_team_id()). This is
  // the same rule on the same side of the wire: resolveLedTeamId() is that
  // function's app-side twin, so the page and the database cannot disagree about
  // who runs a team.
  //
  // broker / admin keep their seat on the ROLE, because their claim to the team's
  // books is the brokerage's book, not a team they run.
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")

  const { data: profile } = await supabase
    .from("users")
    .select("user_type, platform_role")
    .eq("id", user.id)
    .maybeSingle()

  const userRole = profile?.user_type || "agent"
  const isSuperadmin =
    userRole === "superadmin" ||
    (profile as { platform_role?: string | null } | null)?.platform_role === "superadmin"

  // The FACT first: resolved once here and reused as the team id below, so the
  // gate and the data can never be answered differently. resolveLedTeamId
  // returns { ok: false } on a REFUSED read (§1 merge, 2026-09-11 — the
  // survivor's shape) — fail CLOSED on that too, same as "leads nothing":
  // a refusal must never be read as permission.
  const led = await resolveLedTeamId(supabase, user.id)
  const ledTeamId = led.ok ? led.teamId : null

  // Lane 89D: `["broker", "admin"].includes(userRole)` was two spellings of
  // the brokerage-books roster — broker_owner and broker_admin (the seats that
  // OWN the books) were bounced to their personal ledger. The books roster is
  // BROKERAGE_FINANCE_ADMIN_USER_TYPES (§4: the tenant roster minus team_lead
  // per m472 and minus compliance_officer); team leads keep their seat on the
  // FACT (ledTeamId) exactly as before.
  const isBrokerageBooksAdmin = isBrokerageFinanceAdminGrantRole(userRole)
  if (!ledTeamId && !isSuperadmin && !isBrokerageBooksAdmin) {
    redirect("/dashboard/financials/agent")
  }

  // ── Team books (scope-aware accounting connection) ─────────────────────────
  // The TEAM's own QuickBooks — owner (owner_type='team', owner_id=team_id),
  // exact match, never the brokerage's connection. Only the team lead's login
  // maps to team scope in the OAuth route, so only they get the connect button.
  // The team id comes from the SAME resolution as the gate above — the lead link
  // — not from users.team_id. That column is one of the four places a team can be
  // recorded on this schema and it is NULL for all 23 live users, so reading it
  // here meant the team's own QuickBooks/Zoom panels silently rendered as "not
  // connected" even for the person who runs the team. m431 made resolve_team_id()
  // the one rule; this page now defers to its lead-link entry point rather than
  // holding a fifth answer.
  const teamId = ledTeamId
  let teamBooks: ScopedAccountingStatus | null = null
  let teamLastSyncedAt: string | null = null
  let teamReconciliation: ScopeQbReconciliation | null = null
  let teamZoom: Awaited<ReturnType<typeof import("@/lib/connections/zoom").readScopedZoom>> | null = null

  // ── TEAM CAP LEDGER (m461) — what the TEAM has collected from each agent ────
  // team_cap_tracking is written by the commission waterfall (stage 08 charges
  // against it, stage 11 advances cap_paid_to_date/is_capped after every final
  // calc) and by the settings seeder — and until this card NOTHING rendered it:
  // the team lead's own ceiling ledger was money tracked in the dark. One row
  // per (team, agent, anniversary window); only the window containing TODAY is
  // the live one, exactly the row stage 08 charges against.
  //
  // §3 discipline: supabase-js RESOLVES refusals, so the error is read and kept
  // — a refused read renders as "ledger unreadable", never as "no caps
  // configured". Those are different facts and the team lead must see which
  // one is true.
  type TeamCapLedgerRow = {
    id: string
    agent_id: string
    cap_amount: number
    cap_paid_to_date: number
    is_capped: boolean
    anniversary_start: string
    anniversary_end: string
    agent_name: string
  }
  let teamCapLedger: TeamCapLedgerRow[] = []
  let teamCapError: string | null = null

  // ── TEAM P&L ROLLUP READ-BACK — the columns the nightly rollup computes ─────
  // lib/finance/team-pl-writer.ts has upserted team_earnings.top_agent_id /
  // computed_at and team_performance.avg_days_to_close / conversion_rate /
  // computed_at every night since the rollup was built, and NOTHING rendered
  // them (opposite-missing census, category 1a — written by code, read by
  // nobody). This is their surface: the team lead sees the rollup's own
  // numbers, WITH the freshness stamp, for the period the writer keyed them
  // under (period_label = the writer's own monthLabel, so the read can never
  // pick up a different month's row than the one the cron wrote).
  type TeamPnlRollup = {
    conversionRate: number | null
    avgDaysToClose: number | null
    topAgentName: string | null
    computedAt: string | null
    periodLabel: string
  }
  let teamPnlRollup: TeamPnlRollup | null = null
  // THE TEAM'S MONTH (wave 159 QZ, lane FL): revenue and expenses from the team's OWN books for this month —
  // lib/finance/team-pl-writer.ts readTeamMonthBooks, session tenant + the led team resolved above. Replaces the strip's
  // `pendingCommissions: 0, expensesMTD: 0` literals and the "$0" revenue read from summary fields that do not exist.
  let teamMonth: import("@/lib/finance/team-pl-writer").TeamMonthBooks | null = null
  if (teamId) {
    const svc = createServiceClient()
    teamBooks = await readScopedAccounting(svc, "team", teamId).catch(() => null)
    // TEAM MEETINGS (round 39) — the team's own Zoom (exact owner match): team
    // members' Zoom appointments host here when they have no personal Zoom.
    const { readScopedZoom } = await import("@/lib/connections/zoom")
    teamZoom = await readScopedZoom(svc, "team", teamId).catch(() => null)
    // QuickBooks reconciliation (round 37) — team P&L rows vs the OS-recorded
    // export markers. Best-effort: a failed read renders nothing.
    teamReconciliation = await loadTeamQbReconciliation(svc, {
      teamId,
      ...defaultQbReconciliationPeriod(),
    }).catch(() => null)
    // Last honest export marker (column arrives with the scoped-accounting-export
    // migration; absent column simply reads null → "Not synced yet").
    const { data: lastExport } = await svc
      .from("team_earnings")
      .select("quickbooks_synced_at")
      .eq("team_id", teamId)
      .not("quickbooks_synced_at", "is", null)
      .order("quickbooks_synced_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    teamLastSyncedAt = ((lastExport as { quickbooks_synced_at?: string | null } | null)?.quickbooks_synced_at) ?? null

    // The live cap window: anniversary_start <= today <= anniversary_end — the
    // same inclusive filter stages 08/11 use, so this card and the cheque can
    // never disagree about which row is live. SERVICE CLIENT after the gate
    // above (ledTeamId resolved from teams.team_lead_id — the same rule m444
    // put in RLS), with the team AND tenant pinned in the predicate.
    const svcCap = createServiceClient()
    const todayDate = new Date().toISOString().slice(0, 10)
    const { data: capRows, error: capReadError } = await svcCap
      .from("team_cap_tracking")
      .select("id, agent_id, cap_amount, cap_paid_to_date, is_capped, anniversary_start, anniversary_end")
      .eq("team_id", teamId)
      .eq("brokerage_id", brokerageId)
      .lte("anniversary_start", todayDate)
      .gte("anniversary_end", todayDate)
      .order("cap_paid_to_date", { ascending: false })

    if (capReadError) {
      teamCapError = capReadError.message
    } else if (capRows && capRows.length > 0) {
      // Names in two hops — agents.id and users.id are DISJOINT id classes
      // (§3, 23503); the crossing is agents.user_id.
      const agentIds = capRows.map((r: any) => r.agent_id).filter(Boolean)
      const { data: agentRows } = await svcCap
        .from("agents")
        .select("id, user_id")
        .in("id", agentIds)
      const userIds = (agentRows ?? []).map((a: any) => a.user_id).filter(Boolean)
      const { data: userRows } = userIds.length > 0
        ? await svcCap.from("users").select("id, first_name, last_name").in("id", userIds)
        : { data: [] as any[] }
      const userById = new Map((userRows ?? []).map((u: any) => [u.id, u]))
      const agentById = new Map((agentRows ?? []).map((a: any) => [a.id, a]))
      teamCapLedger = capRows.map((r: any) => {
        const u = userById.get(agentById.get(r.agent_id)?.user_id)
        const name = u ? `${u.first_name ?? ""} ${u.last_name ?? ""}`.trim() : ""
        return {
          id: r.id,
          agent_id: r.agent_id,
          cap_amount: Number(r.cap_amount ?? 0),
          cap_paid_to_date: Number(r.cap_paid_to_date ?? 0),
          is_capped: Boolean(r.is_capped),
          anniversary_start: r.anniversary_start,
          anniversary_end: r.anniversary_end,
          agent_name: name || "Unknown agent",
        }
      })
    }

    // The rollup's own period key — the same monthLabel the writer stamps
    // (lib/finance/team-pl.ts:monthLabel), so reader and writer agree on which
    // row is "this month" by construction.
    const { readTeamMonthBooks } = await import("@/lib/finance/team-pl-writer")
    teamMonth = await readTeamMonthBooks(svcCap, { brokerageId, teamId })
    const { monthLabel } = await import("@/lib/finance/team-pl")
    const rollupPeriod = monthLabel(new Date())
    const [{ data: perfRow }, { data: earnRow }] = await Promise.all([
      svcCap
        .from("team_performance")
        .select("conversion_rate, avg_days_to_close, computed_at")
        .eq("team_id", teamId)
        .eq("brokerage_id", brokerageId)
        .eq("period_label", rollupPeriod)
        .maybeSingle(),
      svcCap
        .from("team_earnings")
        .select("top_agent_id, computed_at")
        .eq("team_id", teamId)
        .eq("brokerage_id", brokerageId)
        .eq("period_type", "mtd")
        .eq("period_label", rollupPeriod)
        .maybeSingle(),
    ])
    if (perfRow || earnRow) {
      // Top agent name — agents.id → agents.user_id → users (§3: the two id
      // classes are disjoint; never compare them directly).
      let topAgentName: string | null = null
      const topAgentId = (earnRow as { top_agent_id?: string | null } | null)?.top_agent_id ?? null
      if (topAgentId) {
        const { data: topAgent } = await svcCap.from("agents").select("user_id").eq("id", topAgentId).maybeSingle()
        if ((topAgent as { user_id?: string | null } | null)?.user_id) {
          const { data: topUser } = await svcCap
            .from("users")
            .select("first_name, last_name")
            .eq("id", (topAgent as { user_id: string }).user_id)
            .maybeSingle()
          if (topUser) {
            topAgentName = `${(topUser as any).first_name ?? ""} ${(topUser as any).last_name ?? ""}`.trim() || null
          }
        }
      }
      teamPnlRollup = {
        conversionRate: (perfRow as any)?.conversion_rate != null ? Number((perfRow as any).conversion_rate) : null,
        avgDaysToClose: (perfRow as any)?.avg_days_to_close != null ? Number((perfRow as any).avg_days_to_close) : null,
        topAgentName,
        computedAt: (perfRow as any)?.computed_at ?? (earnRow as any)?.computed_at ?? null,
        periodLabel: rollupPeriod,
      }
    }
  }

  // WAVE 159 (lane 159A1 — reach audit row 75 and §7.1 item 6). This page asked for the BROKERAGE's summary for every seat
  // it admits, so a team lead's "Agents" card showed the whole tenant's head count under their team's name — and the summary
  // door behind it answered any member with the brokerage's net. The summary is the books now (finance tier or compliance
  // officer, scoped to the seat's offices — lib/kernel/financial.ts loadBrokerageFinancialSummary); only a books reader asks
  // for it here. A team lead's count is THEIR team's roster (the same team id the gate above resolved), tenant-pinned.
  const mayReadBrokerageBooks = isBrokerageBooksAdmin || isSuperadmin
  const brokerageFinancialResult = mayReadBrokerageBooks
    ? await loadBrokerageFinancialSummaryAction({ brokerageId })
    : null

  if (brokerageFinancialResult && !brokerageFinancialResult.success) {
    redirect("/dashboard")
  }

  let ledTeamAgentCount = 0
  if (!mayReadBrokerageBooks && teamId) {
    const { count: teamAgentCount, error: teamCountErr } = await createServiceClient()
      .from("agents").select("id", { count: "exact", head: true }).eq("brokerage_id", brokerageId).eq("team_id", teamId)
    if (teamCountErr) console.error("[team-financials] team roster count refused:", teamCountErr.message)
    ledTeamAgentCount = teamCountErr ? 0 : teamAgentCount ?? 0
  }

  const brokageFinData = (brokerageFinancialResult?.data ?? null) as any

  // Extract data from kernel result
  // The TEAM's revenue this month, from its own books (teamMonth above). `brokageFinData.mtdTotal` / `.ytdTotal` were read here,
  // and loadBrokerageFinancialSummary returns neither (its fields are mtdGrossIncome / ytdGrossIncome, the BROKERAGE's), so every
  // viewer read "$0". Unknown is null and prints "—": no team rollup row yet, a refused read, or no led team. No team-level YEAR
  // summary is written (runTeamPnl writes the month), so the year is not stated rather than invented.
  const teamMtdRevenue: number | null = teamMonth?.grossCommissionMtd ?? null
  const teamExpensesMtd: number | null = teamMonth?.expensesMtd ?? null
  const usdOrDash = (n: number | null) => (n == null ? "—" : `$${n.toLocaleString()}`)
  const mtdTotal = teamMtdRevenue ?? 0
  const ytdTransactions = brokageFinData?.ytdTransactions ?? 0
  const agentCount = brokageFinData?.agentCount ?? ledTeamAgentCount
  const leaderboard = brokageFinData?.leaderboard ?? { data: [] }
  const teamAgents = brokageFinData?.teamAgents ?? { data: [] }
  const agentEarningsData = brokageFinData?.agentEarningsData ?? { data: [] }
  const recruitingROI = brokageFinData?.recruitingROI ?? []
  const earningsHistory = brokageFinData?.earningsHistory ?? { data: [] }

  // Goals data
  const perf = brokageFinData?.teamPerformance
  const goalPct = perf?.goal_pct || 0
  const goalAmount = perf?.goal_amount || 0
  const currentRevenue = perf?.total_revenue || mtdTotal

  // Goal color
  const goalColor = goalPct < 50 ? "bg-red-500" : goalPct < 80 ? "bg-amber-500" : "bg-green-500"

  // Recruiting ROI totals
  const totalRecruitingCost = recruitingROI.reduce((sum: number, r: any) => sum + (r.total_recruiting_cost || 0), 0)
  const totalRecruitingRevenue = recruitingROI.reduce((sum: number, r: any) => sum + (r.lifetime_brokerage_net || 0), 0)

  // Build financial priority for team lead
  const teamFinancialPriority: FinancialPriority | null = (() => {
    if (goalPct < 50 && goalAmount > 0) {
      return {
        id: "below-goal",
        title: "Team Below Revenue Target",
        description: `Currently at ${goalPct.toFixed(1)}% of ${getCurrentPeriodLabel()} goal`,
        urgency: "high",
        metric: `${goalPct.toFixed(1)}%`,
        metricLabel: "of goal",
        ctaLabel: "View Team Details",
        ctaHref: "/dashboard/team",
      }
    }
    
    if (agentCount < 3) {
      return {
        id: "team-size",
        title: "Consider Team Expansion",
        description: "Growing your team can increase revenue capacity",
        urgency: "low",
        ctaLabel: "Recruiting",
        ctaHref: "/dashboard/recruiting",
      }
    }
    
    return null
  })()

  // Build action stack for team lead
  const teamFinancialActions: FinancialAction[] = [
    {
      id: "review-team-performance",
      title: "Review Agent Performance",
      description: `${agentCount} agents contributing to team revenue`,
      priority: "medium",
      type: "review",
      href: "/dashboard/team",
    },
    {
      id: "view-commissions",
      title: "View Team Commissions",
      description: "Track pending and paid commissions",
      priority: "medium",
      type: "commission",
      value: teamMtdRevenue ?? undefined,
      href: "/dashboard/financials/commissions",
    },
  ]
  
  if (goalPct < 80 && goalAmount > 0) {
    teamFinancialActions.unshift({
      id: "review-goal-progress",
      title: "Address Goal Shortfall",
      description: `${(100 - goalPct).toFixed(1)}% remaining to hit target`,
      priority: goalPct < 50 ? "urgent" : "high",
      type: "budget",
      value: goalAmount - currentRevenue,
    })
  }

  return (
    <div className="container mx-auto p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Team Revenue</h1>
          <p className="text-muted-foreground">Financial overview for your team</p>
        </div>
        <Badge variant="outline" className="text-sm">
          {agentCount} Agent{agentCount !== 1 ? "s" : ""}
        </Badge>
      </div>

      {/* Financial Command Strip */}
      <FinancialCommandStrip
        priority={teamFinancialPriority}
        // The team's own month (readTeamMonthBooks). "Pending" is not stated: no team-scoped pending-commission figure exists
        // to read — the brokerage view leaves it unstated too (brokerage/page.tsx, pendingCommissions: undefined), and the
        // kernel commission queue's reach keys on user_type, so a lead whose seat is "agent" would get only their own rows.
        // The strip prints "—" for an absent figure; the line below says why, never a "$0" nobody computed.
        periodSummary={{
          mtdRevenue: teamMtdRevenue ?? undefined,
          ytdRevenue: undefined,
          pendingCommissions: undefined,
          expensesMTD: teamExpensesMtd ?? undefined,
        }}
        role="team_lead"
      />
      <p className="text-xs text-muted-foreground" data-team-month-note>
        {[
          ...(teamMonth?.unread ?? []),
          ...(!teamId ? ["These figures come from a team's own books, and you don't lead a team, so they show “—”."] : []),
          ...(teamId && teamMonth && !teamMonth.unread.length && teamMtdRevenue == null ? ["This month's team revenue is summarized nightly and hasn't run yet, so it shows “—”."] : []),
          "Pending commissions aren't totaled for a team here — open Team Commissions to see each one.",
        ].join(" ")}
      </p>

      {/* Section 1: Team KPI Row */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <DollarSign className="h-4 w-4" />
              Team MTD Revenue
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{usdOrDash(teamMtdRevenue)}</div>
            <p className="text-xs text-muted-foreground">This month</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <TrendingUp className="h-4 w-4" />
              Team YTD Revenue
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">{usdOrDash(null)}</div>
            <p className="text-xs text-muted-foreground">Year to date — no yearly team summary is computed yet</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Award className="h-4 w-4" />
              Total Transactions YTD
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{ytdTransactions}</div>
            <p className="text-xs text-muted-foreground">Closed deals</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Users className="h-4 w-4" />
              Agent Count
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{agentCount}</div>
            <p className="text-xs text-muted-foreground">Active agents</p>
          </CardContent>
        </Card>
      </div>

      {/* Section 2: Goals vs Actuals Bar */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Target className="h-5 w-5" />
            Goals vs Actuals
          </CardTitle>
          <CardDescription>
            {getCurrentPeriodLabel()} performance against target
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between text-sm">
            <span>Current: ${currentRevenue.toLocaleString()}</span>
            <span>Goal: ${goalAmount.toLocaleString()}</span>
          </div>
          <Progress value={Math.min(goalPct, 100)} className={goalColor} />
          <div className="flex items-center justify-between">
            <span className={`text-sm font-medium ${goalPct < 50 ? "text-red-600" : goalPct < 80 ? "text-amber-700" : "text-green-700"}`}>
              {goalPct.toFixed(1)}% of goal
            </span>
            {goalPct < 50 && (
              <span className="text-xs text-red-600 flex items-center gap-1">
                <AlertTriangle className="h-3 w-3" />
                Below target
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Section 3: Top 5 Leaderboard Widget */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Award className="h-5 w-5" />
            Top 5 Leaderboard
          </CardTitle>
          <CardDescription>
            Revenue leaders for {getCurrentPeriodLabel()}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {leaderboard.data && leaderboard.data.length > 0 ? (
            <div className="space-y-3">
              {leaderboard.data.map((entry: any, idx: number) => {
                const agentName = entry.agents?.users
                  ? `${entry.agents.users.first_name || ""} ${entry.agents.users.last_name || ""}`.trim()
                  : "Unknown Agent"
                const isCurrentUser = entry.agent_id === agentId

                return (
                  <div
                    key={entry.id}
                    className={`flex items-center justify-between p-3 rounded-lg ${isCurrentUser ? "bg-blue-50 border border-blue-200" : "bg-muted/50"}`}
                  >
                    <div className="flex items-center gap-3">
                      <span className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${
                        idx === 0 ? "bg-yellow-400 text-yellow-900" :
                        idx === 1 ? "bg-gray-300 text-gray-700" :
                        idx === 2 ? "bg-amber-700 text-white" :
                        "bg-muted text-muted-foreground"
                      }`}>
                        {entry.rank_position}
                      </span>
                      <span className="font-medium">{agentName}</span>
                      {isCurrentUser && <Badge variant="outline" className="text-xs">You</Badge>}
                    </div>
                    <span className="font-semibold">${(entry.metric_value || 0).toLocaleString()}</span>
                  </div>
                )
              })}
            </div>
          ) : (
            <p className="text-muted-foreground text-center py-4">No leaderboard data for this period</p>
          )}
          <div className="mt-4 text-center">
            <Link href="/dashboard/motivation" className="text-blue-600 hover:underline text-sm">
              View Full Leaderboard
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* Section 4: Per-Agent Breakdown Table */}
      <Card>
        <CardHeader>
          <CardTitle>Per-Agent Breakdown</CardTitle>
          <CardDescription>
            Individual agent performance within the team
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b">
                  <th className="text-left py-3 px-2 font-medium">Agent Name</th>
                  <th className="text-right py-3 px-2 font-medium">MTD Net</th>
                  <th className="text-right py-3 px-2 font-medium">YTD Net</th>
                  <th className="text-right py-3 px-2 font-medium">Transactions YTD</th>
                  <th className="text-center py-3 px-2 font-medium">Cap Status</th>
                  <th className="text-right py-3 px-2 font-medium">Points</th>
                  {(ledTeamId || isBrokerageBooksAdmin) && <th className="text-right py-3 px-2 font-medium">Commissions</th>}
                </tr>
              </thead>
              <tbody>
                {teamAgents.data?.map((agent: any) => {
                  const agentName = agent.users
                    ? `${agent.users.first_name || ""} ${agent.users.last_name || ""}`.trim()
                    : "Unknown"

                  // Find MTD and YTD earnings for this agent
                  const agentMTD = agentEarningsData.data?.find(
                    (e: any) => e.agent_id === agent.id && e.period_type === "mtd"
                  )
                  const agentYTD = agentEarningsData.data?.find(
                    (e: any) => e.agent_id === agent.id && e.period_type === "ytd"
                  )

                  const mtdNet = agentMTD?.agent_net || 0
                  const ytdNet = agentYTD?.agent_net || 0
                  const ytdTxns = agentYTD?.transaction_count || 0
                  const capStatus = agentYTD?.cap_status || "active"

                  return (
                    <tr key={agent.id} className="border-b hover:bg-muted/50">
                      <td className="py-3 px-2">
                        {isBrokerageBooksAdmin ? (
                          <Link
                            href={`/dashboard/financials/agent?agentId=${agent.id}`}
                            className="text-blue-600 hover:underline"
                          >
                            {agentName}
                          </Link>
                        ) : (
                          agentName
                        )}
                      </td>
                      <td className="py-3 px-2 text-right">${mtdNet.toLocaleString()}</td>
                      <td className="py-3 px-2 text-right">${ytdNet.toLocaleString()}</td>
                      <td className="py-3 px-2 text-right">{ytdTxns}</td>
                      <td className="py-3 px-2 text-center">
                        <Badge variant={capStatus === "capped" ? "default" : "outline"}>
                          {capStatus}
                        </Badge>
                      </td>
                      <td className="py-3 px-2 text-right">{agent.gamification_points || 0}</td>
                      {(ledTeamId || isBrokerageBooksAdmin) && (
                        <td className="py-3 px-2 text-right"><ExportCSVButton agentId={agent.id} type="commissions" variant="ghost" /></td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {(!teamAgents.data || teamAgents.data.length === 0) && (
            <p className="text-muted-foreground text-center py-4">No agents found in team</p>
          )}
        </CardContent>
      </Card>

      {/* Section 4a: Team P&L rollup read-back — the nightly rollup's own
          numbers (lib/finance/team-pl-writer.ts), rendered for the first time:
          conversion rate, cycle time, top producer, and WHEN they were
          computed. Absent row = the rollup has not run for this period yet —
          shown as "not computed", never as zero. */}
      {teamId && teamPnlRollup && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5" />
              Team P&amp;L Rollup — {teamPnlRollup.periodLabel}
            </CardTitle>
            <CardDescription>
              {teamPnlRollup.computedAt
                ? `Computed ${new Date(teamPnlRollup.computedAt).toLocaleString()} by the nightly rollup`
                : "This period's rollup has not recorded a computation time"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <p className="text-sm text-muted-foreground">Conversion Rate</p>
                <p className="text-xl font-bold">
                  {teamPnlRollup.conversionRate != null
                    ? `${(teamPnlRollup.conversionRate * 100).toFixed(1)}%`
                    : "Not computed"}
                </p>
                <p className="text-xs text-muted-foreground">Closed vs open pipeline</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Avg Days to Close</p>
                <p className="text-xl font-bold">
                  {teamPnlRollup.avgDaysToClose != null
                    ? Math.round(teamPnlRollup.avgDaysToClose)
                    : "Not computed"}
                </p>
                <p className="text-xs text-muted-foreground">Contract to close, this month&apos;s deals</p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Top Producer</p>
                <p className="text-xl font-bold">{teamPnlRollup.topAgentName ?? "—"}</p>
                <p className="text-xs text-muted-foreground">By gross commission this month</p>
              </div>
            </div>
            {/* SCOPED BOOKS EXPORT (wave 26): push THIS period's rollup into the
                TEAM's own QuickBooks company. The lane existed with no caller.
                The period is the rollup's own label, so the button can only
                export the row shown above; the action re-resolves the team from
                the session and refuses anyone who does not lead it. */}
            <div className="mt-4 pt-4 border-t">
              <QbScopedExportButton
                label="Sync this P&L to QuickBooks"
                run={pushTeamPnlToQuickBooksAction.bind(null, teamPnlRollup.periodLabel)}
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Section 4b: Team Cap Ledger — the team's take-ceiling per agent (m461).
          The waterfall writes this ledger (stage 08 charges against it, stage 11
          advances it); this card is where the team lead finally SEES it. */}
      {teamId && (teamCapError || teamCapLedger.length > 0) && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Target className="h-5 w-5" />
              Team Cap Ledger
            </CardTitle>
            <CardDescription>
              What the team has collected from each agent this anniversary year — once an
              agent reaches the team cap, the team stops taking its cut from their deals.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {teamCapError ? (
              // A refused read is NOT "no caps configured" — say which one happened.
              <p className="text-sm text-red-600 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" />
                The cap ledger could not be read ({teamCapError}). Numbers here are
                unavailable, not zero.
              </p>
            ) : (
              <div className="space-y-4">
                {teamCapLedger.map((row) => {
                  const pct = row.cap_amount > 0
                    ? Math.min(100, (row.cap_paid_to_date / row.cap_amount) * 100)
                    : 0
                  const remaining = Math.max(0, row.cap_amount - row.cap_paid_to_date)
                  return (
                    <div key={row.id} className="space-y-1">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium flex items-center gap-2">
                          {row.agent_name}
                          {row.is_capped && (
                            <Badge className="text-xs">Capped — team takes $0</Badge>
                          )}
                        </span>
                        <span className="text-muted-foreground">
                          ${row.cap_paid_to_date.toLocaleString()} of ${row.cap_amount.toLocaleString()}
                          {!row.is_capped && ` · $${remaining.toLocaleString()} to cap`}
                        </span>
                      </div>
                      <Progress value={pct} className={row.is_capped ? "bg-green-200" : undefined} />
                      <p className="text-xs text-muted-foreground">
                        Anniversary window {row.anniversary_start} → {row.anniversary_end}
                      </p>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Section 5: Team Recruiting ROI Summary */}
      <Card>
        <CardHeader>
          <CardTitle>Recruiting ROI Summary</CardTitle>
          <CardDescription>
            Cost to recruit vs revenue generated
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-sm text-muted-foreground">Total Recruiting Cost</p>
              <p className="text-xl font-bold">${totalRecruitingCost.toLocaleString()}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Total Revenue Generated</p>
              <p className="text-xl font-bold text-green-600">${totalRecruitingRevenue.toLocaleString()}</p>
            </div>
          </div>
          <div className="mt-4 text-center">
            <Link href="/dashboard/recruiting-roi" className="text-blue-600 hover:underline text-sm">
              View Full ROI Analysis
            </Link>
          </div>
        </CardContent>
      </Card>

      {/* Section 6: Team Revenue 12-Month Trend */}
      <Card>
        <CardHeader>
          <CardTitle>Team Revenue Trend</CardTitle>
          <CardDescription>
            Last 6 months revenue by agent
          </CardDescription>
        </CardHeader>
        <CardContent className="h-80">
          <TeamRevenueChart
            earningsHistory={earningsHistory.data || []}
            teamAgents={teamAgents.data || []}
          />
        </CardContent>
      </Card>

      {/* Section 7: Team Books — the TEAM's own accounting connections (scope-aware) */}
      {teamId && teamBooks && (
        <div className="space-y-3">
          <div>
            <h2 className="text-xl font-semibold">Team Books</h2>
            <p className="text-sm text-muted-foreground">
              The team&apos;s own accounting — separate from the brokerage&apos;s books. Team P&amp;L rows
              export to the team&apos;s QuickBooks and show &quot;Not synced&quot; until a real export happens.
            </p>
          </div>
          <div className="grid gap-6 md:grid-cols-2">
            <ProviderConnectionCard
              provider="quickbooks"
              scope="team"
              status={teamBooks.quickbooks.offering.status}
              connected={teamBooks.quickbooks.connected}
              companyName={teamBooks.quickbooks.accountName ?? teamBooks.quickbooks.realmId}
              lastSyncedAt={teamLastSyncedAt}
              connectPath={teamBooks.quickbooks.offering.connectPath}
              note={teamBooks.quickbooks.offering.verdict}
              canConnect={Boolean(ledTeamId)}
              connectDisabledReason="Only the team lead's login connects the team's QuickBooks — the connection is owned by the team, and 'team lead' is resolved from teams.team_lead_id, not from a role label."
            />
            <ProviderConnectionCard
              provider="stripe"
              scope="team"
              status={ACCOUNTING_OFFERINGS.team.stripe.status}
              connected={false}
              note={ACCOUNTING_OFFERINGS.team.stripe.verdict}
            />
            {/* MEETINGS (round 39) — the team's Zoom, same card idiom + provider gating. */}
            {teamZoom && (
              <ProviderConnectionCard
                provider="zoom"
                scope="team"
                status={teamZoom.offering.status}
                connected={teamZoom.connected}
                companyName={teamZoom.accountEmail}
                connectPath={teamZoom.offering.connectPath}
                note={teamZoom.offering.verdict}
                canConnect={userRole === "team_lead" && teamZoom.providerGap === null}
                connectDisabledReason={
                  teamZoom.providerGap ??
                  "Only the team lead's login connects the team's Zoom (the connection is owned by the team, resolved from the team lead's role)."
                }
              />
            )}
          </div>
          {/* QuickBooks reconciliation (round 37) — team P&L vs OS-recorded exports. */}
          {teamReconciliation && <QbReconciliationCard recon={teamReconciliation} />}
        </div>
      )}

      {/* Section 8: Financial Action Stack */}
      {/* WAVE 157 (lane 157F, D15): what is owed, who must pay, the status — scoped to this viewer by the server action. */}
      <SettlementResponsibilityCard title="Your team's commission payments" />
      <FinancialActionStack actions={teamFinancialActions} />
    </div>
  )
}
