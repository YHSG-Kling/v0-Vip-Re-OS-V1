import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { getBrokerageDashboard, forecastBrokerageRevenue, trackLicenseExpirations } from "@/app/actions/multi-persona"
import { getBrokerageStats } from "@/app/actions/agents"
import { getRecruitingROISummary, getRecruitingCostBreakdown, getBreakEvenAnalysis } from "@/app/actions/recruiting-roi"; import { settleRecruitingFigure, recruitingFigureWords } from "@/lib/recruiting/recruiting-roi-compute"
import { getHighFatigueBuyers, getBrokerageFatigueAlerts } from "@/app/actions/buyer-fatigue"
import { getSystemProviderStatus } from "@/app/actions/settings/provider-settings-actions"
import { createClient } from "@/lib/supabase/server"
import { ConnectionHealthCard } from "@/app/dashboard/agent/components/connection-health-card"
import { redirect } from "next/navigation"
import Link from "next/link"
import {
  Building2,
  Users,
  DollarSign,
  TrendingUp,
  AlertTriangle,
  Shield,
  FileText,
  Brain,
  ArrowRight,
  BarChart3,
} from "lucide-react"
import { BrokerageAgentList } from "@/components/brokerage/agent-list"
import { TodaysFocusCard } from "@/app/components/shell/todays-focus-card"
import BudgetWarningBanner from "@/app/components/shell/budget-warning-banner"
import AutonomyHaltNotice from "@/app/components/shell/autonomy-halt-notice"
import { generateUserTypeBrief } from "@/lib/intelligence/user-type-briefs"
import { BrokerageRevenueChart } from "@/app/components/features/dashboard/brokerage/revenue-chart"
import { BrokerageComplianceOverview } from "@/app/components/features/dashboard/brokerage/compliance-overview"
import { BrokerCommandStrip, type BrokerPriority } from "@/app/dashboard/brokerage/components/command-center/broker-command-strip"
import { BrokerRiskRadar } from "@/app/dashboard/brokerage/components/command-center/broker-risk-radar"
import { BrokerPortfolioPanel } from "@/app/dashboard/brokerage/components/command-center/broker-portfolio-panel"
import { BrokerSelfHealPanel } from "@/app/dashboard/brokerage/components/command-center/broker-self-heal-panel"
import { BrokerExceptionCenter } from "@/app/dashboard/brokerage/components/command-center/broker-exception-center"
import { BrokerFinancialPulse } from "@/app/dashboard/brokerage/components/command-center/broker-financial-pulse"
import { BrokerDealHealthPanel } from "@/app/dashboard/brokerage/components/command-center/broker-deal-health-panel"
import { BrokerTeamPerformancePanel } from "@/app/dashboard/brokerage/components/command-center/broker-team-performance-panel"
import { BrokerFatiguePanel } from "@/app/dashboard/brokerage/components/command-center/broker-fatigue-panel"
import { BrokerRecruitingROIPanel } from "@/app/dashboard/brokerage/components/command-center/broker-recruiting-roi-panel"
import { BrokerBreakEvenCard } from "@/app/dashboard/brokerage/components/command-center/broker-break-even-card"
import { BrokerProviderPressurePanel } from "@/app/dashboard/brokerage/components/command-center/broker-provider-pressure-panel"
import { BrokerActionStack, type BrokerAction } from "@/app/dashboard/brokerage/components/command-center/broker-action-stack"




import { BrokerRecruitingActionBar } from "./components/broker-recruiting-action-bar"
import { BrokerProviderHealthActions } from "./components/broker-provider-health-actions"
import { BrokerTeamAssignmentBar } from "./components/broker-team-assignment-bar"
import { SetupReadinessCard } from "@/app/components/onboarding/setup-readiness-card"
import { TenantReadinessCard } from "@/app/components/onboarding/tenant-readiness-card"
import { ensureAgentContextInPlace } from "@/lib/identity/ensure-agent-context"
import { isPlatformStaffIdentity, isTenantAdminOrPlatformStaff } from "@/lib/auth/resolve-user-role"
import { resolveCallerIdentity } from "@/lib/auth/require-caller"
import { RoleGateNotice } from "@/app/components/shared/role-gate-notice"

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function BrokerageDashboard({
  searchParams,
}: {
  searchParams: Promise<{ brokerageId?: string }>
}) {
  const params = await searchParams
  const supabase = await createClient()

  // Self-healing identity: provision a missing brokerage/agents row IN PLACE before
  // reading the profile, so an incomplete account renders this page instead of being
  // bounced away (the "bounce" class in the live walkthrough). The redirect below now
  // only fires for an account that genuinely cannot self-provision — a pending
  // brokerage invite, or a staff user whose brokerage comes from their org.
  await ensureAgentContextInPlace()

  // ── THE TENANT COMES FROM THE SESSION, THE ROLE GATE ALWAYS RUNS (§4) ──────
  //
  // THE SHAPE THIS REPLACES (2026-09-03, lane H4): `brokerageId` was taken from
  // `?brokerageId=` FIRST, and the users-row read + isAdminOrBroker gate ran ONLY
  // when the param was absent. So `?brokerageId=<any other tenant>` skipped the
  // role gate entirely AND set the tenant for every read on this page — including
  // loadPortfolioIntelligence, which runs on the SERVICE client with no RLS
  // underneath, and the brokerageId props handed to the two action bars. Any
  // signed-in seat could open any brokerage's command center by editing the URL.
  //
  // THE SHAPE NOW:
  //   1. identity from the session — ONE users read, all three columns
  //      (brokerage_id, user_type, platform_role), error destructured (§3);
  //   2. the role gate runs UNCONDITIONALLY: tenant admin-class (the one roster)
  //      OR platform staff (platform_role — §4: never user_type='superadmin');
  //   3. `?brokerageId=` is honoured ONLY for platform staff, and must be a uuid.
  //      A tenant caller who supplies one — even their own — is REFUSED, not
  //      quietly corrected: a tenant URL that names a tenant is the IDOR shape,
  //      and correcting it would teach the browser that the parameter works.
  //   4. everything below reads with the resolved `brokerageId` and nothing else.
  //
  // BLIND SPOT, published: the actions this page calls that derive their OWN
  // tenant from the session (getBrokerageDashboard, forecastBrokerageRevenue,
  // trackLicenseExpirations, the recruiting/fatigue reads, getBrokerageStats)
  // ignore the resolved id by design — so for platform staff viewing another
  // tenant via the param, those panels show the STAFF row's own brokerage while
  // the direct reads below show the named one. That is a pre-existing mismatch
  // in app/actions/** (not this lane's files) and is recorded, not hidden.
  const caller = await resolveCallerIdentity()
  if (!caller.ok) {
    if (caller.reason === "unauthenticated") redirect("/login")
    // The gate could not run. Refuse visibly rather than render zeros (§4).
    return (
      <div className="container mx-auto p-6">
        <Card>
          <CardContent className="p-8 text-center">
            <AlertTriangle className="h-12 w-12 mx-auto mb-4 text-red-700" />
            <p className="text-red-700">{caller.error}</p>
          </CardContent>
        </Card>
      </div>
    )
  }
  const user = { id: caller.userId }

  if (!isTenantAdminOrPlatformStaff({ user_type: caller.userType, platform_role: caller.platformRole })) {
    return <RoleGateNotice surface="The brokerage dashboard" audience="brokerage admins and platform staff" />
  }

  const isPlatform = isPlatformStaffIdentity(caller.userType, caller.platformRole)
  const requested = typeof params.brokerageId === "string" ? params.brokerageId.trim() : ""
  let brokerageId: string | null
  if (requested) {
    // Only platform staff may name a tenant, and only a well-formed one.
    if (!isPlatform || !UUID_RE.test(requested)) redirect("/dashboard")
    brokerageId = requested
  } else {
    brokerageId = caller.brokerageId
  }

  if (!brokerageId) {
    return (
      <div className="container mx-auto p-6">
        <Card>
          <CardContent className="p-8 text-center">
            <Building2 className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
            <p className="text-muted-foreground">No brokerage found. Please contact support.</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  // WAVE 159 (lane 159A4): THE ROSTER IS A ROLE, NOT A REACH. A team lead — or one office's broker in a multi-office tenant —
  // passed the roster gate and was handed the BROKER brief (every office's critical deals by address, other agents' expiring
  // licenses by name) and the tenant-wide portfolio read, both built on the service client. The ONE list scope
  // (lib/auth/agent-work-oversight.ts) is resolved before either is built: a tenant-wide seat (and platform staff) gets them;
  // a team lead gets the team-lead brief instead; any other narrower seat gets neither. Unreadable → refused visibly.
  let wholeTenantReach = isPlatform
  let leadsTeams = false
  if (!isPlatform) {
    const { createServiceClient: reachClient } = await import("@/lib/supabase/service")
    const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
    const listed = await resolveAgentWorkListScope(reachClient(), { userId: caller.userId, brokerageId, userType: caller.userType })
    if (!listed.ok) {
      return (
        <div className="container mx-auto p-6">
          <Card>
            <CardContent className="p-8 text-center">
              <AlertTriangle className="h-12 w-12 mx-auto mb-4 text-red-700" />
              <p className="text-red-700">{listed.error}</p>
            </CardContent>
          </Card>
        </div>
      )
    }
    wholeTenantReach = listed.scope.kind === "tenant"
    leadsTeams = listed.scope.kind === "teams"
  }

  // Fetch all data in parallel
  const [
    dashboard,
    forecastData,
    expirations,
    recruitingROIFigure,
    costBreakdownFigure,
    breakEvenFigure,
    fatigueResult,
    fatigueAlertsResult,
    dealHealthResult,
    transactionsResult,
    providerStatusResult,
    unassignedLeadsResult,
    pendingDistributionsResult,
    brokerageStats,
  ] = await Promise.all([
    getBrokerageDashboard(brokerageId),
    forecastBrokerageRevenue(brokerageId, 3),
    trackLicenseExpirations(brokerageId),
    // Recruiting ROI actions take the tenant from the SESSION (§4) — no id passed.
    // WAVE 156 (156K, round 2 addendum): each was `.catch(() => ({ …: 0 }))` — a seat that may not read the books, or a
    // refused read, drew "$0 invested / 0% ROI / 0 months". They are SETTLED now (lib/recruiting/recruiting-roi-compute.ts
    // settleRecruitingFigure): ok → the figure; NOT_PERMITTED → "not shown for your seat"; anything else → "unknown".
    // Below, the three recruiting cards and the action bar are OMITTED for a seat without the figures (one sentence stands in
    // their place — a chart or a correction action over money the seat cannot see would be an empty frame), and the break-even
    // insight / action is raised only from a figure that was read.
    settleRecruitingFigure(getRecruitingROISummary()),
    settleRecruitingFigure(getRecruitingCostBreakdown()),
    settleRecruitingFigure(getBreakEvenAnalysis()),
    getHighFatigueBuyers(brokerageId).catch(() => ({ success: false, buyers: [] })),
    getBrokerageFatigueAlerts(brokerageId).catch(() => ({ success: false, alerts: [] })),
    // Fetch deal health scores - separate queries to avoid ambiguous relationship
    supabase
      .from("deal_health_scores")
      .select(`
        id,
        transaction_id,
        overall_score,
        risk_level,
        ai_narrative
      `)
      .eq("brokerage_id", brokerageId)
      .in("risk_level", ["critical", "at_risk", "watch"])
      .order("overall_score", { ascending: true })
      .limit(10),
    // Then fetch transactions separately
    supabase
      .from("transactions")
      .select("id, property_address, close_date, agent_id, contact_id")
      .eq("brokerage_id", brokerageId)
      // The in-flight stages, in the vocabulary the column admits. The old
      // ["active","pending","contingent"] matched nothing and this metric read 0.
      .in("stage", ["UNDER_CONTRACT", "INSPECTION", "APPRAISAL", "FINANCING_PENDING", "CLOSING_PREP"]),
    // Provider health status
    getSystemProviderStatus().catch(() => ({ directMailEnabled: true, videoEnabled: true })),
    // Unassigned leads count — leads' assignment column is agent_id (assigned_agent_id
    // doesn't exist; filtering on it errored the query and the count silently read 0).
    supabase
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId)
      .is("agent_id", null)
      .eq("is_active", true),
    // Pending brokerage commission distributions
    supabase
      .from("commission_distributions")
      .select("id, calculated_amount, status, created_at, transaction_id")
      .eq("brokerage_id", brokerageId)
      .eq("distribution_type", "brokerage")
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(20),
    // Month-over-month GCI and the compliance-FLAG risk level. Nothing else on
    // this page computes either: getBrokerageDashboard reports headcount, open
    // deal volume and compliance_EVENTS (the gate ledger) — a different table
    // from compliance_flags, and no trend at all. The tenant comes from the
    // session inside the action, not from this page's brokerageId.
    getBrokerageStats(),
  ])
  // The three recruiting money figures, only as READ (round 2 addendum): null when the seat may not read them or they could
  // not be read — and then the words, never a 0.
  const recruitingROI = recruitingROIFigure.state === "ok" ? recruitingROIFigure.value : null
  const costBreakdown = costBreakdownFigure.state === "ok" ? costBreakdownFigure.value : null
  const breakEvenAnalysis = breakEvenFigure.state === "ok" ? breakEvenFigure.value : null
  const recruitingMoneyFigure = [recruitingROIFigure, costBreakdownFigure, breakEvenFigure].find((f) => f.state !== "ok") ?? null

  const agents = (dashboard as any).agents ?? []
  const activeTransactionsRaw = (dashboard as any).activeTransactions ?? []
  const activeTransactions: number = Array.isArray(activeTransactionsRaw) ? activeTransactionsRaw.length : (Number(activeTransactionsRaw) || 0)
  const complianceRate: number = (dashboard as any).complianceRate ?? 0
  const totalGCI: number = (dashboard as any).totalGCI ?? 0
  const pendingCommissions: number = (dashboard as any).pendingCommissions ?? 0

  const pendingDistributions = pendingDistributionsResult.data ?? []
  const totalPendingBrokerageCommission = pendingDistributions.reduce(
    (sum: number, d: { calculated_amount: number | null }) => sum + (d.calculated_amount ?? 0),
    0,
  )
  const now = new Date()
  const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  const expectedThisMonth = pendingDistributions.filter((d: { created_at: string }) => {
    return new Date(d.created_at) >= thisMonthStart
  }).reduce((sum: number, d: { calculated_amount: number | null }) => sum + (d.calculated_amount ?? 0), 0)

  // BrokerageRevenueChart's `data` (hidden-wire census category c, 2026-09-10) — 6 months of
  // real GCI + deal count, same agent_commissions table getBrokerageStats reads above for
  // monthlyGCI/lastMonthGCI. `growthPercent` reuses brokerageStats.gciChange rather than a
  // second MoM computation.
  const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1)
  const { data: monthlyCommissionRows, error: monthlyRevenueError } = await supabase
    .from("agent_commissions")
    .select("gross_commission, close_date")
    .eq("brokerage_id", brokerageId)
    .gte("close_date", sixMonthsAgo.toISOString().split("T")[0])
  if (monthlyRevenueError) {
    console.error("[brokerage dashboard] monthly revenue read failed:", monthlyRevenueError.message)
  }
  const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
  const monthlyRevenueBuckets = new Map<string, { month: string; revenue: number; deals: number }>()
  for (let i = 0; i < 6; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
    monthlyRevenueBuckets.set(key, { month: MONTH_LABELS[d.getMonth()], revenue: 0, deals: 0 })
  }
  for (const row of (monthlyCommissionRows ?? []) as { gross_commission: number | null; close_date: string | null }[]) {
    if (!row.close_date) continue
    const d = new Date(row.close_date)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
    const bucket = monthlyRevenueBuckets.get(key)
    if (bucket) {
      bucket.revenue += Number(row.gross_commission ?? 0)
      bucket.deals += 1
    }
  }
  const monthlyRevenueData = [...monthlyRevenueBuckets.keys()].sort().map((k) => monthlyRevenueBuckets.get(k)!)

  // BrokerageComplianceOverview's `stats` (hidden-wire census category c, 2026-09-10) — real
  // compliance_flags counts (same table + 'flagged' status getBrokerageStats.openComplianceFlags
  // reads above) plus the license-expiration count already computed via trackLicenseExpirations.
  const { data: complianceFlagRows, error: complianceFlagsError } = await supabase
    .from("compliance_flags")
    .select("agent_id, status")
    .eq("brokerage_id", brokerageId)
    .in("status", ["flagged", "reviewed"])
  if (complianceFlagsError) {
    console.error("[brokerage dashboard] compliance_flags read failed:", complianceFlagsError.message)
  }
  const flaggedAgentIds = new Set(
    ((complianceFlagRows ?? []) as { agent_id: string | null; status: string }[])
      .filter((r) => r.status === "flagged" && r.agent_id)
      .map((r) => r.agent_id as string),
  )
  const complianceStats = {
    totalAgents: agents.length,
    compliantAgents: Math.max(agents.length - flaggedAgentIds.size, 0),
    pendingReview: (complianceFlagRows ?? []).filter((r: { status: string }) => r.status === "reviewed").length,
    violations: brokerageStats.openComplianceFlags,
    // `expirations` (trackLicenseExpirations, resolved above in the same Promise.all as
    // `dashboard`) rather than the `licenseStatus` alias — that alias is declared further
    // down this function, after this block runs.
    licenseExpiringCount: ((expirations as any)?.expiringLicenses ?? []).length,
  }

  // Process fatigue data
  const fatigueBuyers = (fatigueResult.success ? (fatigueResult as any).buyers : []) || []
  const fatigueAlerts = (fatigueAlertsResult.success ? (fatigueAlertsResult as any).alerts : []) || []
  const fatigueSummary = {
    critical: fatigueBuyers.filter((b: any) => b.fatigue_score >= 80).length,
    warning: fatigueBuyers.filter((b: any) => b.fatigue_score >= 60 && b.fatigue_score < 80).length,
    watch: fatigueBuyers.filter((b: any) => b.fatigue_score >= 35 && b.fatigue_score < 60).length,
  }

  // Process deal health data
  const dealHealthScores = dealHealthResult.data || []
  const dealHealthSummary = {
    critical: dealHealthScores.filter((d: any) => d.risk_level === "critical").length,
    at_risk: dealHealthScores.filter((d: any) => d.risk_level === "at_risk").length,
    watch: dealHealthScores.filter((d: any) => d.risk_level === "watch").length,
    healthy: activeTransactions - dealHealthScores.length,
    total: activeTransactions,
  }

  // Build broker priority (most urgent issue)
  const brokerPriority: BrokerPriority | null = (() => {
    // Critical deals take highest priority
    if (dealHealthSummary.critical > 0) {
      return {
        id: "critical-deals",
        title: `${dealHealthSummary.critical} Deal${dealHealthSummary.critical !== 1 ? "s" : ""} at Critical Risk`,
        description: "These transactions may miss closing without intervention",
        urgency: "critical",
        metric: String(dealHealthSummary.critical),
        metricLabel: "critical",
        ctaLabel: "Review Deal Health",
        ctaHref: "/dashboard/brokerage/deal-health",
      }
    }

    // High fatigue
    if (fatigueSummary.critical > 0) {
      return {
        id: "fatigue-critical",
        title: `${fatigueSummary.critical} Buyer${fatigueSummary.critical !== 1 ? "s" : ""} at Critical Fatigue`,
        description: "These buyers may disengage without support",
        urgency: "high",
        metric: String(fatigueSummary.critical),
        metricLabel: "critical",
        ctaLabel: "Open Fatigue View",
        ctaHref: "/dashboard/brokerage/fatigue",
      }
    }

    // At-risk deals
    if (dealHealthSummary.at_risk > 2) {
      return {
        id: "at-risk-deals",
        title: `${dealHealthSummary.at_risk} Deals Need Attention`,
        description: "Multiple transactions showing risk signals",
        urgency: "medium",
        metric: String(dealHealthSummary.at_risk),
        metricLabel: "at risk",
        ctaLabel: "Review Deal Health",
        ctaHref: "/dashboard/brokerage/deal-health",
      }
    }

    // Break-even concern
    if (breakEvenAnalysis && breakEvenAnalysis.avgBreakEvenMonth > 18) {
      return {
        id: "break-even-long",
        title: "Recruiting Break-Even is Lengthening",
        description: "New recruits are taking longer to become profitable",
        urgency: "medium",
        metric: `${breakEvenAnalysis.avgBreakEvenMonth.toFixed(1)}mo`,
        metricLabel: "avg break-even",
        ctaLabel: "Review Recruiting ROI",
        ctaHref: "/dashboard/recruiting-roi",
      }
    }

    return null
  })()

  // PORTFOLIO INTELLIGENCE (#7 + #9) — where to deploy, from territory ROI.
  let portfolioRead: Awaited<ReturnType<typeof import("@/lib/intelligence/portfolio-intelligence").loadPortfolioIntelligence>> | null = null
  try {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { loadPortfolioIntelligence } = await import("@/lib/intelligence/portfolio-intelligence")
    // The tenant-wide territory read — for a seat whose reach is the whole tenant (wave 159, 159A4).
    if (brokerageId && wholeTenantReach) portfolioRead = await loadPortfolioIntelligence(createServiceClient(), brokerageId)
  } catch { /* best-effort — the dashboard stands without it */ }

  // Build risk signals
  const riskSignals = [
    {
      category: "deals" as const,
      level: dealHealthSummary.critical > 0 ? "critical" as const :
             dealHealthSummary.at_risk > 2 ? "warning" as const :
             dealHealthSummary.at_risk > 0 ? "watch" as const : "healthy" as const,
      label: "Deal Health",
      value: dealHealthSummary.critical + dealHealthSummary.at_risk,
      description: dealHealthSummary.critical > 0 ? `${dealHealthSummary.critical} critical` : undefined,
    },
    {
      category: "fatigue" as const,
      level: fatigueSummary.critical > 0 ? "critical" as const :
             fatigueSummary.warning > 2 ? "warning" as const :
             fatigueSummary.watch > 0 ? "watch" as const : "healthy" as const,
      label: "Buyer Fatigue",
      value: fatigueSummary.critical + fatigueSummary.warning,
      description: fatigueSummary.critical > 0 ? `${fatigueSummary.critical} critical` : undefined,
    },
    {
      category: "compliance" as const,
      level: complianceRate < 80 ? "warning" as const :
             complianceRate < 95 ? "watch" as const : "healthy" as const,
      label: "Compliance",
      value: Math.round(complianceRate || 0),
      description: complianceRate < 80 ? "Below threshold" : undefined,
    },
    {
      category: "payouts" as const,
      level: (pendingCommissions || 0) > 100000 ? "warning" as const :
             (pendingCommissions || 0) > 50000 ? "watch" as const : "healthy" as const,
      label: "Pending Payouts",
      value: Math.round((pendingCommissions || 0) / 1000),
      description: pendingCommissions > 50000 ? `$${Math.round(pendingCommissions / 1000)}K pending` : undefined,
    },
  ]

  // Build action stack
  const brokerActions: BrokerAction[] = []

  if (dealHealthSummary.critical > 0) {
    brokerActions.push({
      id: "review-critical-deals",
      title: "Review Critical Deals",
      description: `${dealHealthSummary.critical} transaction${dealHealthSummary.critical !== 1 ? "s" : ""} at critical risk`,
      priority: "urgent",
      type: "deal",
      href: "/dashboard/brokerage/deal-health",
    })
  }

  if (fatigueSummary.critical > 0 || fatigueSummary.warning > 2) {
    brokerActions.push({
      id: "review-fatigue",
      title: "Address Fatigue Alerts",
      description: `${fatigueSummary.critical + fatigueSummary.warning} buyers showing fatigue`,
      priority: fatigueSummary.critical > 0 ? "high" : "medium",
      type: "people",
      href: "/dashboard/brokerage/fatigue",
    })
  }

  if (pendingCommissions > 50000) {
    brokerActions.push({
      id: "review-payouts",
      title: "Review Pending Payouts",
      description: "Agent commissions awaiting processing",
      priority: pendingCommissions > 100000 ? "high" : "medium",
      type: "financial",
      value: pendingCommissions,
      href: "/dashboard/financials/payouts",
    })
  }

  if (breakEvenAnalysis && breakEvenAnalysis.avgBreakEvenMonth > 12) {
    brokerActions.push({
      id: "review-recruiting",
      title: "Review Recruiting Break-Even",
      description: `Average ${breakEvenAnalysis.avgBreakEvenMonth.toFixed(1)} months to profitability`,
      priority: breakEvenAnalysis.avgBreakEvenMonth > 18 ? "high" : "medium",
      type: "recruiting",
      href: "/dashboard/recruiting-roi",
    })
  }

  if (dealHealthSummary.at_risk > 0) {
    brokerActions.push({
      id: "review-at-risk",
      title: "Monitor At-Risk Deals",
      description: `${dealHealthSummary.at_risk} deals showing risk signals`,
      priority: "medium",
      type: "deal",
      href: "/dashboard/brokerage/deal-health",
    })
  }

  brokerActions.push({
    id: "view-team",
    title: "View Team Performance",
    description: `${agents?.length || 0} active agents`,
    priority: "low",
    type: "people",
    href: "/dashboard/team",
  })

  // Transform deal health for panel
  const dealHealthItems = dealHealthScores.map((d: any) => ({
    id: d.id,
    transactionId: d.transaction_id,
    propertyAddress: d.transactions?.property_address || "Unknown",
    score: d.overall_score,
    riskLevel: d.risk_level as "critical" | "at_risk" | "watch" | "healthy",
    aiNarrative: d.ai_narrative,
    closeDate: d.transactions?.close_date,
  }))

  // Transform fatigue buyers for panel
  const fatiguePanelBuyers = fatigueBuyers.slice(0, 5).map((b: any) => ({
    id: b.id,
    contactId: b.contact_id,
    firstName: b.contacts?.first_name || "",
    lastName: b.contacts?.last_name || "",
    fatigueScore: b.fatigue_score,
    status: b.fatigue_score >= 80 ? "critical" as const :
            b.fatigue_score >= 60 ? "warning" as const : "watch" as const,
    daysSearching: b.days_searching,
  }))

  // Real provider status from settings
  const providerStatus = [
    { name: "Direct Mail", status: (providerStatusResult.directMailEnabled ? "healthy" : "degraded") as "healthy" | "degraded" | "failing" },
    { name: "Video", status: (providerStatusResult.videoEnabled ? "healthy" : "degraded") as "healthy" | "degraded" | "failing" },
  ]
  const unassignedLeadsCount = unassignedLeadsResult.count ?? 0

  // Alias destructured names to match JSX references
  const licenseStatus = expirations as { expiringLicenses: any[]; expiredLicenses: any[] } ?? { expiringLicenses: [], expiredLicenses: [] }
  const forecast = forecastData as any

  // Agent performance (derived from dashboard agents)
  const agentPerformance = (agents || []).slice(0, 5).map((agent: any) => ({
    id: agent.id,
    name: `${agent.first_name || ""} ${agent.last_name || ""}`.trim() || "Agent",
    ytdGCI: agent.ytd_gci || 0,
    transactions: agent.transaction_count || 0,
    conversionRate: agent.conversion_rate || 0,
    trend: (agent.ytd_gci || 0) > (agent.last_year_gci || 0) ? "up" as const : "down" as const,
    status: (agent.ytd_gci || 0) > 200000 ? "top_performer" as const :
            (agent.ytd_gci || 0) > 100000 ? "on_track" as const :
            (agent.ytd_gci || 0) > 50000 ? "underperforming" as const : "at_risk" as const,
  }))

  const teamSummary = {
    totalAgents: agents?.length || 0,
    topPerformers: agentPerformance.filter((a: any) => a.status === "top_performer").length,
    atRisk: agentPerformance.filter((a: any) => a.status === "at_risk" || a.status === "underperforming").length,
    avgConversionRate: agentPerformance.length > 0
      ? agentPerformance.reduce((sum: number, a: any) => sum + a.conversionRate, 0) / agentPerformance.length
      : 0,
  }

  // Generate today's AI brief for the broker — synthesizes critical deals,
  // license expirations, compliance flags, unassigned leads into 3 priorities
  // Built only for the reach that may read it (wave 159, 159A4): the whole tenant → the broker brief; a team lead → the
  // team-lead brief (the dispatcher's own team-lead branch); any narrower seat → none, said on the page.
  const brokerBrief = wholeTenantReach
    ? await generateUserTypeBrief({ userType: "broker", userId: user.id, brokerageId })
    : leadsTeams
      ? await generateUserTypeBrief({ userType: "agent", userId: user.id, brokerageId })
      : null

  return (
    <div className="container mx-auto p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Broker Command Center</h1>
          <p className="text-muted-foreground">Intelligence-driven brokerage operations</p>
        </div>
        {licenseStatus.expiringLicenses.length > 0 && (
          <Badge variant="destructive" className="flex items-center gap-1">
            <AlertTriangle className="h-3 w-3" />
            {licenseStatus.expiringLicenses.length} License(s) Expiring
          </Badge>
        )}
      </div>

      {/* Staff autonomy halt — honest "your AI team is paused" notice (renders only when halted) */}
      <AutonomyHaltNotice />

      {/* Usage warning — generic, superadmin-gated (no vendor names / amounts) */}
      <BudgetWarningBanner />

      {/* Role-aware setup readiness — what the broker still needs to configure to run the brokerage */}
      <SetupReadinessCard />

      {/* The tenant readiness CONTRACT — is the workspace itself provisioned and ready to operate (wave 140B+K) */}
      <TenantReadinessCard />

      {/* Today's Focus — AI Brief synthesizing what matters today */}
      {brokerBrief ? (
        <TodaysFocusCard brief={brokerBrief} />
      ) : (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            Today&apos;s focus covers the whole brokerage, so it is shown to the seats that oversee every office.
          </CardContent>
        </Card>
      )}

      {/* Command Strip */}
      <BrokerCommandStrip
        priority={brokerPriority}
        summary={{
          criticalDeals: dealHealthSummary.critical,
          fatigueAlerts: fatigueAlerts.length,
          pendingPayouts: pendingCommissions || 0,
          // WAVE 157 (157R.2, D09): omitted (null) for a seat that may not read the books — never a zero, never "not shown" words.
          recruitingROI: recruitingROI ? recruitingROI.avgROI : recruitingROIFigure.state === "not_permitted" ? null : (recruitingFigureWords(recruitingROIFigure) ?? "Unknown — could not be read"),
        }}
      />

      {/* Month-over-month money + compliance-flag risk.
          Anything that could not actually be READ is named rather than shown as
          a zero — a refused query used to render here as "$0 GCI this month" and
          a "Normal" risk level, which is the most dangerous kind of wrong. */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-blue-600" />
            This Month
          </CardTitle>
          <CardDescription>
            Gross commission against last month, deals in contract, and open compliance flags.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {brokerageStats.error ? (
            <p className="text-sm text-red-700">{brokerageStats.error}</p>
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div>
                  <p className="text-xs text-muted-foreground">GCI this month</p>
                  {brokerageStats.degraded.includes("monthlyGCI") ? (
                    <p className="text-sm font-medium text-red-700 mt-1">Could not read</p>
                  ) : (
                    <>
                      <p className="text-2xl font-bold text-green-700 mt-1">
                        ${brokerageStats.monthlyGCI.toLocaleString()}
                      </p>
                      {brokerageStats.gciChange !== 0 && (
                        <p
                          className={`text-xs mt-0.5 ${
                            brokerageStats.gciChange > 0 ? "text-green-700" : "text-red-700"
                          }`}
                        >
                          {brokerageStats.gciChange > 0 ? "+" : ""}
                          {brokerageStats.gciChange}% vs last month
                        </p>
                      )}
                      {/* X2-13 (lane 159X2): the total is recorded commissions only — say what is not in it (the ONE sentence). */}
                      {brokerageStats.closedWithoutCommissionNote && (
                        <p className="text-xs text-amber-700 mt-0.5">{brokerageStats.closedWithoutCommissionNote}</p>
                      )}
                      {brokerageStats.degraded.includes("closedWithoutCommission") && (
                        <p className="text-xs text-red-700 mt-0.5">Could not check this month&apos;s closed deals for missing commissions.</p>
                      )}
                    </>
                  )}
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Deals under contract</p>
                  <p className="text-2xl font-bold mt-1">
                    {brokerageStats.degraded.includes("activeDeals") ? "—" : brokerageStats.activeDeals}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Active agents</p>
                  <p className="text-2xl font-bold mt-1">
                    {brokerageStats.degraded.includes("agentCount") ? "—" : brokerageStats.agentCount}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Compliance risk</p>
                  <p
                    className={`text-2xl font-bold mt-1 ${
                      brokerageStats.riskLevel === "Critical"
                        ? "text-red-700"
                        : brokerageStats.riskLevel === "Elevated"
                          ? "text-amber-700"
                          : brokerageStats.riskLevel === "Normal"
                            ? "text-green-700"
                            : "text-muted-foreground"
                    }`}
                  >
                    {brokerageStats.riskLevel}
                  </p>
                  {!brokerageStats.degraded.includes("openComplianceFlags") && (
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {brokerageStats.openComplianceFlags} open flag
                      {brokerageStats.openComplianceFlags === 1 ? "" : "s"}
                    </p>
                  )}
                </div>
              </div>
              {brokerageStats.degraded.length > 0 && (
                <p className="text-xs text-red-700 mt-3">
                  These figures are incomplete — {brokerageStats.degraded.join(", ")} could not be
                  read. Do not treat the blanks as zeros.
                </p>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* License Alerts */}
      {(licenseStatus.expiringLicenses.length > 0 || licenseStatus.expiredLicenses.length > 0) && (
        <Card className="border-orange-200 bg-orange-50">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2 text-orange-800">
              <AlertTriangle className="h-5 w-5" />
              License Alerts
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex gap-6 text-sm">
              {licenseStatus.expiredLicenses.length > 0 && (
                <div className="text-red-700">
                  <span className="font-bold">{licenseStatus.expiredLicenses.length}</span> Expired
                </div>
              )}
              {licenseStatus.expiringLicenses.length > 0 && (
                <div className="text-orange-700">
                  <span className="font-bold">{licenseStatus.expiringLicenses.length}</span> Expiring within 60 days
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Pending Commission Receivables */}
      {pendingDistributions.length > 0 && (
        <Card className="border-amber-200">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <DollarSign className="h-5 w-5 text-amber-600" />
                Pending Commission Receivables
              </CardTitle>
              <div className="flex items-center gap-4 text-sm text-right">
                <div>
                  <p className="text-xs text-muted-foreground">Total Pending</p>
                  <p className="font-bold text-amber-700">
                    {new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(totalPendingBrokerageCommission)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Expected This Month</p>
                  <p className="font-bold text-green-700">
                    {new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(expectedThisMonth)}
                  </p>
                </div>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-1">
              {pendingDistributions.slice(0, 8).map((d: { id: string; transaction_id: string; calculated_amount: number | null; created_at: string }) => (
                <div key={d.id} className="flex items-center justify-between py-1.5 border-b border-border/50 last:border-0">
                  <Link
                    href={`/dashboard/transactions/${d.transaction_id}/cda`}
                    className="text-sm text-foreground underline-offset-2 hover:underline"
                  >
                    View CDA
                  </Link>
                  <div className="flex items-center gap-4 text-sm">
                    <span className="text-muted-foreground">{new Date(d.created_at).toLocaleDateString()}</span>
                    <span className="font-medium">
                      {new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(d.calculated_amount ?? 0)}
                    </span>
                    <Badge variant="secondary" className="text-xs">Pending</Badge>
                  </div>
                </div>
              ))}
              {pendingDistributions.length > 8 && (
                <p className="text-xs text-muted-foreground text-center pt-1">
                  +{pendingDistributions.length - 8} more pending
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Source Performance CTA */}
      <Link href="/dashboard/analytics/source">
        <Card className="border-foreground/10 bg-muted/30 hover:bg-muted/50 transition-colors cursor-pointer">
          <CardContent className="py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <BarChart3 className="h-5 w-5 text-foreground shrink-0" />
              <div>
                <p className="text-sm font-semibold">Source Performance</p>
                <p className="text-xs text-muted-foreground">
                  Attribution and ROI by acquisition source — raw, lead, and direct contact funnels
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
          </CardContent>
        </Card>
      </Link>

      {/* Intelligence Center CTA */}
      <Link href="/dashboard/brokerage/intelligence">
        <Card className="border-foreground/10 bg-muted/30 hover:bg-muted/50 transition-colors cursor-pointer">
          <CardContent className="py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Brain className="h-5 w-5 text-foreground shrink-0" />
              <div>
                <p className="text-sm font-semibold">Intelligence Center</p>
                <p className="text-xs text-muted-foreground">
                  See your full operational picture — system health, farm, deals, market & more
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
          </CardContent>
        </Card>
      </Link>

      {/* Key Metrics Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Users className="h-4 w-4" />
              Active Agents
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{agents?.length || 0}</div>
            <p className="text-xs text-muted-foreground">Licensed agents</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <FileText className="h-4 w-4" />
              Transactions
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-600">{activeTransactions}</div>
            <p className="text-xs text-muted-foreground">Active deals</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <DollarSign className="h-4 w-4" />
              YTD GCI
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">${((totalGCI || 0) / 1000).toFixed(0)}K</div>
            <p className="text-xs text-muted-foreground">Gross commission</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Shield className="h-4 w-4" />
              Compliance
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{complianceRate?.toFixed(0) || 0}%</div>
            <Progress value={complianceRate || 0} className="mt-2 h-2" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <TrendingUp className="h-4 w-4" />
              Forecast (90d)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">${((forecast?.likely || 0) / 1000).toFixed(0)}K</div>
            <p className="text-xs text-muted-foreground">Projected revenue</p>
          </CardContent>
        </Card>
      </div>

      {/* Intelligence Panels - 3 Column Layout */}
      <div className="grid lg:grid-cols-3 gap-6">
        {/* Left Column: Risk & Financial */}
        <div className="space-y-6">
          <BrokerRiskRadar signals={riskSignals} />
          <ConnectionHealthCard scope="brokerage" />
          <BrokerSelfHealPanel />
          <div id="exception-center"><BrokerExceptionCenter /></div>
          <BrokerPortfolioPanel read={portfolioRead} />
          <BrokerFinancialPulse
            ytdRevenue={totalGCI || 0}
            projectedRevenue={forecast?.likely || 0}
            marginPercent={15} // Would come from brokerage P&L
            pendingPayouts={pendingCommissions || 0}
            trend="up"
            trendPercent={12}
          />
          <BrokerProviderPressurePanel providers={providerStatus as any} />
        </div>

        {/* Middle Column: Deals & Fatigue */}
        <div className="space-y-6">
          <BrokerDealHealthPanel
            deals={dealHealthItems}
            summary={dealHealthSummary}
          />
          <BrokerFatiguePanel
            buyers={fatiguePanelBuyers}
            alertCount={fatigueAlerts.length}
            summary={fatigueSummary}
          />
        </div>

        {/* Right Column: Recruiting & Actions */}
        <div className="space-y-6">
          {recruitingROI && costBreakdown && breakEvenAnalysis ? (<>
          <BrokerBreakEvenCard
            avgBreakEvenMonth={breakEvenAnalysis.avgBreakEvenMonth}
            breakEvenMonths={breakEvenAnalysis.breakEvenMonths}
            trend={breakEvenAnalysis.avgBreakEvenMonth > 12 ? "worsening" : "stable"}
          />
          <BrokerRecruitingROIPanel
            summary={recruitingROI}
            costBreakdown={costBreakdown}
          />
          <BrokerRecruitingActionBar
            breakEvenAnalysis={breakEvenAnalysis as any}
            costBreakdown={costBreakdown}
          />
          </>) : recruitingMoneyFigure?.state === "not_permitted" ? null /* WAVE 157 (157R.2, D09): a seat that may not read the books sees NO recruiting money card — omitted, not a locked card */ : (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm font-semibold">Recruiting ROI — {recruitingMoneyFigure ? recruitingFigureWords(recruitingMoneyFigure) : "Unknown — could not be read"}</CardTitle></CardHeader>
              <CardContent className="pt-0"><p className="text-sm text-muted-foreground">{recruitingMoneyFigure && "reason" in recruitingMoneyFigure ? recruitingMoneyFigure.reason : ""}</p></CardContent>
            </Card>
          )}
          <BrokerActionStack actions={brokerActions} />
        </div>
      </div>

      {/* Provider Health + Team Assignment — full width correction row */}
      <div className="grid lg:grid-cols-2 gap-6">
        <BrokerProviderHealthActions
          providerStatus={providerStatus}
          brokerageId={brokerageId}
        />
        <BrokerTeamAssignmentBar
          unassignedLeadsCount={unassignedLeadsCount}
          brokerageId={brokerageId}
        />
      </div>

      {/* Team Performance Panel */}
      <BrokerTeamPerformancePanel
        agents={agentPerformance}
        summary={teamSummary}
      />

      {/* Main Content Tabs */}
      <Tabs defaultValue="agents" className="space-y-4">
        <TabsList>
          <TabsTrigger value="agents">Agents ({agents?.length || 0})</TabsTrigger>
          <TabsTrigger value="revenue">Revenue</TabsTrigger>
          <TabsTrigger value="compliance">Compliance</TabsTrigger>
        </TabsList>

        <TabsContent value="agents">
          <BrokerageAgentList agents={agents || []} />
        </TabsContent>

        <TabsContent value="revenue">
          <BrokerageRevenueChart totalRevenue={totalGCI || 0} data={monthlyRevenueData} growthPercent={brokerageStats.gciChange} />
        </TabsContent>

        <TabsContent value="compliance">
          <BrokerageComplianceOverview stats={complianceStats} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
