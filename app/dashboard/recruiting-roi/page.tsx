import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { TrendingUp, Clock, Users, DollarSign, Target } from "lucide-react"
import {
  getRecruitingROISummary,
  getRecruitROIByRecruit,
  getRecruitingCostBreakdown,
  getBreakEvenAnalysis,
  getRecruitingAnalyticsByYear,
  listRecruitableAgents,
  getRecruitingNeeds,
  getRecruitingFunnel,
  getRecruitingAccess,
} from "@/app/actions/recruiting-roi"
import { YearlyRevenueChart } from "./yearly-revenue-chart"
import { BreakEvenChart } from "./breakeven-chart"
import { LTVScatterChart } from "./ltv-scatter-chart"
import { RecruitROITable } from "./recruit-roi-table"
import { CostEntryPanel } from "./cost-entry-panel"
import { RecruitingPipelineClient } from "./recruiting-pipeline-client"
import { RecruitingPitchPanel } from "./recruiting-pitch-panel"
import { ensureAgentContextInPlace } from "@/lib/identity/ensure-agent-context"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { RoleGateNotice } from "@/app/components/shared/role-gate-notice"

export const dynamic = "force-dynamic"

export default async function RecruitingROIPage() {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")


  // Self-healing identity: provision a missing brokerage/agents row IN PLACE before
  // reading the profile, so an incomplete account renders this page instead of being
  // bounced away (the "bounce" class in the live walkthrough). The redirect below now
  // only fires for an account that genuinely cannot self-provision — a pending
  // brokerage invite, or a staff user whose brokerage comes from their org.
  await ensureAgentContextInPlace()
  const { data: profile } = await supabase
    .from("users")
    .select("id, user_type, role, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()

  if (!profile?.brokerage_id) redirect("/dashboard/onboarding")

  // Check RBAC — user_type is canonical; role is legacy fallback
  const resolvedType = profile?.user_type ?? profile?.role ?? ""
  if (!isAdminOrBroker({ user_type: resolvedType })) {
    return <RoleGateNotice surface="Recruiting ROI" audience="your broker, brokerage admins, team leads and the compliance officer" />
  }

  // WAVE 156 (156K, round 2): what THIS seat may read, asked first. A seat that may not read the books (a team lead who is not
  // the principal of a team-scale tenant) is TOLD so below — the money is never fetched for it and never drawn as zeros.
  // A role check that could not run is said too, never shown as a figure.
  const access = await getRecruitingAccess().catch((e) => ({
    money: { state: "not_permitted" as const, reason: `Your access to the recruiting figures could not be verified: ${e instanceof Error ? e.message : String(e)}` },
    funnelScope: "team" as const, keepsBooks: false,
  }))
  const moneyOk = access.money.state === "ok"
  const moneyNotice = access.money.state === "ok" ? null : access.money.reason

  // Fetch all data in parallel
  const [
    roiSummary,
    recruitROIs,
    costBreakdown,
    breakEvenAnalysis,
    recruitableAgents,
  ] = await Promise.all([
    // Tenant comes from the SESSION inside each action (§4) — no id is passed.
    moneyOk ? getRecruitingROISummary() : Promise.resolve(null),
    moneyOk ? getRecruitROIByRecruit() : Promise.resolve(null),
    moneyOk ? getRecruitingCostBreakdown() : Promise.resolve(null),
    moneyOk ? getBreakEvenAnalysis() : Promise.resolve(null),
    // The cost-entry picker's agent list (agents.id + name). A refused read
    // leaves the picker empty and SAYS so — it does not become a free-text box.
    listRecruitableAgents().catch(() => [] as Awaited<ReturnType<typeof listRecruitableAgents>>),
  ])

  // ── "Revenue by Agent — Year 1-3": ONE SERIES PER RECRUIT ───────────────────
  //
  // UNTIL 2026-09-03 this called getRecruitingAnalyticsByYear("") — an EMPTY
  // recruit id against a uuid column — so the query threw, the .catch() turned it
  // into [], and the chart rendered "No revenue data available yet" for every
  // tenant forever. The chart (yearly-revenue-chart.tsx) wants one row PER RECRUIT
  // carrying the recruit's name and year1/2/3 revenue; the action returns one row
  // per (recruit, year_number). So: iterate this tenant's RECRUITED agents and
  // pivot. The recruited set is recruitROIs (recruiting_roi has one row per
  // recruited agent, and the writer creates it from the same recruiting_analytics
  // rows this reads) rather than the full roster from listRecruitableAgents — the
  // roster is every agent the brokerage has, most of whom were never recruited
  // through this funnel, and each extra id is a gated round trip for a row that
  // cannot exist. Per-recruit refusals degrade to an empty series for THAT
  // recruit; a bar that cannot be read is absent, never zero.
  type RecruitRoiRow = {
    recruited_agent_id: string | null
    agents?: { users?: { first_name?: string | null; last_name?: string | null } | null } | null
  }
  const recruitedIds = Array.from(
    new Set(
      ((recruitROIs ?? []) as unknown as RecruitRoiRow[])
        .map((r) => r.recruited_agent_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  )
  const namesByAgentId = new Map<string, { first_name: string | null; last_name: string | null }>()
  for (const r of (recruitROIs ?? []) as unknown as RecruitRoiRow[]) {
    if (r.recruited_agent_id && !namesByAgentId.has(r.recruited_agent_id)) {
      namesByAgentId.set(r.recruited_agent_id, {
        first_name: r.agents?.users?.first_name ?? null,
        last_name: r.agents?.users?.last_name ?? null,
      })
    }
  }
  const perRecruitSeries = await Promise.all(
    recruitedIds.map(async (agentId) => {
      const rowsFigure = await (await import("@/lib/recruiting/recruiting-roi-compute")).settleRecruitingFigure(getRecruitingAnalyticsByYear(agentId)); const rows = rowsFigure.state === "ok" ? rowsFigure.value : [] // 156K: settled — an unread series is counted as unread below, never drawn as 0
      const byYear = new Map<number, number>()
      // recruiting_analytics.computed_at — the newest yearly rollup behind this series.
      let seriesComputedAt: string | null = null
      for (const row of rows as Array<{ year_number: number | null; gross_commission_generated: number | null; computed_at: string | null }>) {
        if (typeof row.year_number === "number") {
          byYear.set(row.year_number, (byYear.get(row.year_number) ?? 0) + Number(row.gross_commission_generated ?? 0))
        }
        const at = row.computed_at
        if (typeof at === "string" && at && (!seriesComputedAt || at > seriesComputedAt)) seriesComputedAt = at
      }
      return {
        computedAt: seriesComputedAt,
        recruited_agent_id: agentId,
        agents: namesByAgentId.get(agentId) ?? { first_name: null, last_name: null },
        year1_revenue: byYear.get(1) ?? 0,
        year2_revenue: byYear.get(2) ?? 0,
        year3_revenue: byYear.get(3) ?? 0,
        hasData: byYear.size > 0, unread: rowsFigure.state !== "ok",
      }
    }),
  )
  const yearlyAnalytics = perRecruitSeries.filter((s) => s.hasData); const unreadSeries = perRecruitSeries.filter((s) => s.unread).length
  // The newest recruiting_analytics.computed_at across every series actually drawn.
  const analyticsComputedAt = yearlyAnalytics
    .map((s) => s.computedAt)
    .filter((s): s is string => typeof s === "string" && s.length > 0)
    .sort()
    .pop() ?? null

  const totalInvested = roiSummary?.totalInvested || 0
  const totalGenerated = roiSummary?.totalGenerated || 0
  const avgROI = roiSummary?.avgROI || 0
  const avgBreakEven = breakEvenAnalysis?.avgBreakEvenMonth || 0
  const activeRecruits = roiSummary?.activeRecruits || 0
  const profitableRecruits = roiSummary?.profitableRecruits || 0

  // Recruit pipeline rows (stage advance / provision live here now — the old
  // /admin/recruiting-hub was retired into this canonical recruiting surface).
  const { data: recruitRows } = await supabase
    .from("recruits")
    .select("*")
    .eq("brokerage_id", profile.brokerage_id)
    .order("created_at", { ascending: false })
    .limit(100)

  // Wave 106E — the twin's recruiting NEEDS and the missions they became (app/actions/recruiting-roi.ts
  // getRecruitingNeeds). A refusal renders as a blind spot on the block, never as "no needs".
  const recruitingNeeds = await getRecruitingNeeds().catch((e) => ({
    needs: [], missions: [], workforceLine: null, twinAt: null,
    blindSpots: [`recruiting needs unavailable: ${e instanceof Error ? e.message : String(e)}`],
  }))
  const recruitingFunnel = await getRecruitingFunnel().catch((e) => ({
    stages: [] as Array<{ key: string; label: string; count: number | null; state: "ok" | "unknown" | "not_permitted" }>, declined: null as number | null,
    scope: null as "tenant" | "team" | "office" | null, teamCount: null as number | null,
    blindSpots: [`the recruiting funnel is unavailable: ${e instanceof Error ? e.message : String(e)}`],
  }))

  return (
    <div className="container mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Recruiting ROI</h1>
        <p className="text-muted-foreground mt-1">
          Track recruiting costs, monitor agent profitability, and optimize hiring strategy
        </p>
        {/* FRESHNESS — recruiting_roi.computed_at (and, below the chart,
            recruiting_analytics.computed_at). Every figure on this page is a stored
            rollup, and a recompute can fail silently after a cost entry
            (app/actions/recruiting-roi.ts:addRecruitingCost catches and logs). A money
            number that will not say when it was computed is the defect; the OLDEST
            stamp is shown too, because a sum is only as current as its stalest row. */}
        <p className="text-xs text-muted-foreground mt-1">
          {!moneyOk ? "Money figures are not shown for your seat." : roiSummary?.computedAt
            ? `ROI recomputed ${new Date(roiSummary.computedAt).toLocaleString()}${
                roiSummary.oldestComputedAt && roiSummary.oldestComputedAt !== roiSummary.computedAt
                  ? ` · oldest recruit rollup ${new Date(roiSummary.oldestComputedAt).toLocaleDateString()}`
                  : ""
              }`
            : "No recompute timestamp on record — these figures cannot be dated."}
        </p>
      </div>

      {/* WAVE 157 (157R.2, D09): a seat that may not read the books sees NO money section and no locked card — the money is omitted. */}
      {moneyNotice && access.money.state !== "not_permitted" ? (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Recruiting money is not shown for your seat</CardTitle></CardHeader>
          <CardContent><p className="text-sm text-muted-foreground">{moneyNotice}</p></CardContent>
        </Card>
      ) : null}
      {/* KPI Row */}
      {moneyOk && (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <DollarSign className="h-4 w-4" />
              Total Invested
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">${(totalInvested / 100).toLocaleString()}</div>
            <p className="text-xs text-muted-foreground">All-time recruiting spend</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <TrendingUp className="h-4 w-4" />
              Generated Revenue
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">${(totalGenerated / 100).toLocaleString()}</div>
            <p className="text-xs text-muted-foreground">Brokerage net from recruits</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Target className="h-4 w-4" />
              ROI
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-bold ${avgROI > 100 ? 'text-green-600' : avgROI > 0 ? 'text-blue-600' : 'text-red-600'}`}>
              {avgROI.toFixed(0)}%
            </div>
            <p className="text-xs text-muted-foreground">Average return</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Clock className="h-4 w-4" />
              Avg Breakeven
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{avgBreakEven.toFixed(1)}</div>
            <p className="text-xs text-muted-foreground">Months to breakeven</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Users className="h-4 w-4" />
              Active Recruits
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{activeRecruits}</div>
            <p className="text-xs text-muted-foreground">Currently employed</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <TrendingUp className="h-4 w-4" />
              Profitable
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">{profitableRecruits}</div>
            <p className="text-xs text-muted-foreground">Positive ROI</p>
          </CardContent>
        </Card>
      </div>
      )}

      <Tabs defaultValue={moneyOk ? "analysis" : "pipeline"} className="space-y-6">
        {/* WAVE 157 (157R.2, D09): the four money tabs (analysis, per-recruit ranking, timeline, costs) are OMITTED for a seat that may
            not read the books — no tab that opens onto a "not shown" sentence. */}
        <TabsList className={`grid w-full ${moneyOk ? "grid-cols-5" : "grid-cols-1"}`}>
          <TabsTrigger value="pipeline">Pipeline</TabsTrigger>
          {moneyOk && <TabsTrigger value="analysis">Analysis</TabsTrigger>}
          {moneyOk && <TabsTrigger value="timeline">Timeline</TabsTrigger>}
          {moneyOk && <TabsTrigger value="cohorts">By Recruit</TabsTrigger>}
          {moneyOk && <TabsTrigger value="costs">Costs</TabsTrigger>}
        </TabsList>

        {/* Tab 1: Analysis */}
        <TabsContent value="pipeline" className="space-y-4">
          {/* The pitch is the top of this funnel: it is what the public careers page
              says and what the Recruiting Manager's outreach one-pager is built from.
              It had no editor anywhere in the app until now — see
              app/actions/settings/recruiting-pitch.ts. */}
          <RecruitingPitchPanel />
          {/* Wave 106E — NEEDS: what the brokerage twin says the roster lacks (territory demand ↑ vs
              capacity vs specialist coverage) and the recruiting missions holding those needs for
              your approval. Approve on the Command Center's Missions card; an approved (ACTIVE)
              mission's territory + specialization becomes the sourcer's search criteria. */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Target className="h-5 w-5" />Recruiting needs</CardTitle>
              <CardDescription>
                {recruitingNeeds.workforceLine ?? "No workforce profile yet"}{recruitingNeeds.twinAt ? ` · twin as of ${recruitingNeeds.twinAt.slice(0, 16).replace("T", " ")}` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {recruitingNeeds.needs.length === 0 && recruitingNeeds.missions.length === 0 && (
                <p className="text-sm text-muted-foreground">No territory shows rising seller demand the roster cannot absorb.</p>
              )}
              {recruitingNeeds.needs.map((n) => (
                <div key={`${n.territory}-${n.specialization}`} className="rounded-md border p-3">
                  <div className="text-sm font-medium">{n.count} {n.specialization} listing agent{n.count === 1 ? "" : "s"} needed in {n.territory}</div>
                  <ul className="mt-1 list-disc pl-5 text-xs text-muted-foreground">{n.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
                </div>
              ))}
              {recruitingNeeds.missions.length > 0 && (
                <div className="space-y-1">
                  <div className="text-xs font-medium text-muted-foreground">Recruiting missions</div>
                  {recruitingNeeds.missions.map((m) => (
                    <div key={m.id} className="flex items-center justify-between text-sm">
                      <span>{m.objective}</span>
                      <span className={`text-xs rounded px-2 py-0.5 ${m.state === "ACTIVE" ? "bg-green-50 text-green-700" : m.state === "APPROVAL_REQUIRED" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-700"}`}>
                        {m.state === "APPROVAL_REQUIRED" ? "awaiting your approval" : m.state === "ACTIVE" ? "approved — feeding the sourcer" : m.state.toLowerCase().replace("_", " ")}
                      </span>
                    </div>
                  ))}
                  <p className="text-xs text-muted-foreground">Approve or cancel a mission on the Command Center&apos;s Missions card. Nothing reaches a prospect until a mission is approved.</p>
                </div>
              )}
              {recruitingNeeds.blindSpots.length > 0 && (
                <p className="text-xs text-muted-foreground">Blind spots: {recruitingNeeds.blindSpots.join(" · ")}</p>
              )}
              <p className="text-xs text-muted-foreground">
                What counts as rising demand, an agent&apos;s capacity or a luxury territory is brokerage policy —{" "}
                <a className="underline" href="/dashboard/admin/manager-trust#workforce-thresholds">tune the workforce thresholds</a>.
              </p>
            </CardContent>
          </Card>
          {/* WAVE 156 (156K) — the funnel from persisted events (app/actions/recruiting-roi.ts getRecruitingFunnel). */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Recruiting funnel</CardTitle>
              <CardDescription>
                Counted from recorded events only{recruitingFunnel.scope === "team" ? " — the recruits of the team you lead" : recruitingFunnel.scope === "office" ? " — the recruits of the offices you oversee" : recruitingFunnel.scope === "tenant" ? " — the whole brokerage" : ""}. A stage that could not be read says so and is never shown as zero; a figure your seat may not read is left out.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              {recruitingFunnel.stages.filter((s) => s.state !== "not_permitted").map((s) => (
                <div key={s.key} className="flex justify-between"><span>{s.label}</span><span className="font-medium">{s.state === "not_permitted" ? "Not shown for your seat" : s.state === "unknown" || s.count === null ? "Unknown — could not be read" : s.count}</span></div>
              ))}
              <div className="flex justify-between text-muted-foreground"><span>Declined</span><span>{recruitingFunnel.declined ?? "Unknown — could not be read"}</span></div>
              {recruitingFunnel.blindSpots.map((b) => <p key={b} className="text-xs text-muted-foreground">Not shown: {b}</p>)}
            </CardContent>
          </Card>
          <RecruitingPipelineClient recruits={(recruitRows as any[]) ?? []} brokerageId={profile.brokerage_id} />
        </TabsContent>

        <TabsContent value="analysis" className="space-y-4">{!moneyOk ? null : (<>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader>
                <CardTitle>Revenue by Agent - Year 1-3</CardTitle>
                <CardDescription>
                  Gross commission generated in each year post-hire
                  {/* recruiting_analytics.computed_at — when the yearly rollups behind
                      these bars were last recomputed. Absent rather than guessed. */}
                  {analyticsComputedAt
                    ? ` · rollups computed ${new Date(analyticsComputedAt).toLocaleDateString()}`
                    : " · rollup date not recorded"}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <YearlyRevenueChart data={yearlyAnalytics} />{unreadSeries > 0 ? <p className="text-xs text-muted-foreground mt-2">{unreadSeries} recruit(s): revenue unknown — could not be read (not drawn, never shown as 0).</p> : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>LTV vs Acquisition Cost</CardTitle>
                <CardDescription>Lifetime value against recruitment investment</CardDescription>
              </CardHeader>
              <CardContent>
                <LTVScatterChart data={recruitROIs ?? []} />
              </CardContent>
            </Card>
          </div>
        </>)}</TabsContent>

        {/* Tab 2: Timeline */}
        <TabsContent value="timeline" className="space-y-4">{!moneyOk ? null : (<>
          <Card>
            <CardHeader>
              <CardTitle>Breakeven Timeline</CardTitle>
              <CardDescription>Average months to reach profitability by hire cohort</CardDescription>
            </CardHeader>
            <CardContent>
              <BreakEvenChart data={breakEvenAnalysis!} />
            </CardContent>
          </Card>
        </>)}</TabsContent>

        {/* Tab 3: By Recruit */}
        <TabsContent value="cohorts" className="space-y-4">{!moneyOk ? null : (<>
          <RecruitROITable data={recruitROIs || []} />
        </>)}</TabsContent>

        {/* Tab 4: Cost Management */}
        <TabsContent value="costs" className="space-y-4">{!moneyOk ? null : (<>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2">
              <Card>
                <CardHeader>
                  <CardTitle>Cost Breakdown</CardTitle>
                  <CardDescription>Recruiting expenses by category</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-3">
                    {costBreakdown && Object.entries(costBreakdown).map(([costType, amount]) => (
                      <div key={costType} className="flex justify-between items-center p-3 border rounded-lg">
                        <div>
                          <p className="font-medium capitalize">{costType.replace("_", " ")}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold">${((amount as number) / 100).toLocaleString()}</p>
                          <p className="text-xs text-muted-foreground">
                            {totalInvested > 0 ? (((amount as number) / totalInvested) * 100).toFixed(0) : 0}% of total
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>

            <CostEntryPanel agents={recruitableAgents} />
          </div>
        </>)}</TabsContent>
      </Tabs>
    </div>
  )
}
