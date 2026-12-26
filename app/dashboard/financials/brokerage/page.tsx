import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { isBrokerageFinanceAdmin, resolveTenantPrincipalTeamLead } from "@/lib/auth/resolve-user-role"
import { PIPELINE_COLUMN_STATUSES, TRANSACTION_STATUSES_OPEN } from "@/lib/transactions/transaction-status"
import {
  brokerageBooksFigures,
  brokerageBooksActions,
  bannerFromActions,
  ledgerProductionByOffice,
  ledgerOfficeTotals,
  sixMonthForecast,
  expenseCell,
  marginTrendPoints,
  marginTrendSentence,
  marginLeftLabel,
  noCapsSetLine,
  booksActionsLayout,
  monthWord,
  monthTick,
  type LedgerOfficeRow,
} from "@/lib/finance/brokerage-books-figures"
import { toPipeline } from "@/lib/kernel/commission-forecaster"
import { pickUserOffice } from "@/lib/kernel/resolve-user-office"
import type { EconomicGraph } from "@/lib/kernel/economic-graph"
import { BrokerageBooksHeader, BrokerageNoClosingsYet, brokerageBooksState } from "../financials-landing"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { Skeleton } from "@/components/ui/skeleton"
import { Suspense } from "react"
import { generateBrokeragePnl } from "@/lib/intelligence/brokerage-pnl"
import { usd as usdFormat, usd2Grouped } from "@/lib/format/money"
import { formatFieldName } from "@/lib/format/strings"
import { Handshake } from "lucide-react"
import {
  DollarSign,
  TrendingUp,
  Users,
  Building2,
  Percent,
  PieChart,
  BarChart3,
  Target,
  AlertTriangle,
  CheckCircle2,
  Award,
} from "lucide-react"
import { PLExpenseChart } from "./pl-expense-chart"
import { PLTrendChart } from "./pl-trend-chart"
import { ForecastChart } from "./forecast-chart"
import { AgentPLTable } from "./agent-pl-table"
import { FinancialCommandStrip, type FinancialPriority } from "@/app/dashboard/financials/components/os/financial-command-strip"
import { MarginBreakdownPanel } from "@/app/dashboard/financials/components/os/margin-breakdown-panel"
import { FinancialActionStack, type FinancialAction } from "@/app/dashboard/financials/components/os/financial-action-stack"
import { ProfitLossReportPanel } from "@/app/dashboard/financials/components/os/profit-loss-report-panel"




import { getAgentPLSummary } from "@/app/actions/pl-truth-engine"
import { ScopedExpenseEntry } from "./scoped-expense-entry"
import { OfficeExpenseRollupSection } from "./office-expense-rollup"

export const dynamic = "force-dynamic"

/** The five headings the books are grouped under, in page order (wave 159 round QZ, lane TC). */
const BOOKS_GROUPS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "books-month", label: "This month" },
  { id: "books-year", label: "This year" },
  { id: "books-offices", label: "Offices" },
  { id: "books-expenses", label: "Expenses" },
  { id: "books-ledger", label: "Ledger checks" },
]

// ─── BROKERAGE P&L DASHBOARD ─────────────────────────────────────────────────
// ROLE GATE: broker + admin + superadmin only
// Tables: brokerage_earnings, brokerage_p_l, team_earnings, agents, commissions

export default async function BrokeragePLPage() {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")

  // Get user profile and enforce role gate
  const { data: profile } = await supabase
    .from("users")
    .select("id, user_type, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()

  // BROKERAGE-WIDE MONEY (m472) — this is the whole brokerage's P&L. The ONE
  // finance roster: excludes team_lead per the owner's ruling, and admits
  // broker_owner, whom the local literal refused from their own books.
  // WAVE 159 · ROUND QZ · LANE FG: and the m526 principal (the lead of a TEAM-tier tenant, whose team's books ARE the
  // tenant's) — the same predicate, with the same resolved fact, the kernel's money gates and its accessLevel use, so
  // /dashboard/financials cannot route a seat here that this gate then bounces. A refused principal read is "no" (§4).
  const principal = profile?.brokerage_id
    ? await resolveTenantPrincipalTeamLead(supabase, user.id, profile.brokerage_id as string)
    : null
  if (!profile || !isBrokerageFinanceAdmin({
    user_type: (profile as { user_type?: string | null }).user_type,
    is_tenant_principal: principal?.ok ? principal.isPrincipal : null,
  })) {
    redirect("/dashboard/financials/agent")
  }

  if (!profile.brokerage_id) redirect("/dashboard/onboarding")

  // pass 12: the P&L report panel needs the broker's agents.id (financial tables
  // key on agents, not users). Brokers who also produce have an agents row.
  const { resolveAgentId } = await import("@/lib/kernel/agent-identity")
  const brokerAgentId = await resolveAgentId(supabase as any, user.id)

  // ─── PARALLEL DATA FETCHING ────────────────────────────────────────────────
  const [
    mtdEarnings,
    ytdEarnings,
    latestPL,
    teamEarnings,
    agents,
  ] = await Promise.all([
    // MTD brokerage earnings
    supabase
      .from("brokerage_earnings")
      .select("*")
      .eq("brokerage_id", profile.brokerage_id)
      .eq("period_type", "monthly")
      .order("computed_at", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(r => r.data),

    // YTD brokerage earnings
    supabase
      .from("brokerage_earnings")
      .select("*")
      .eq("brokerage_id", profile.brokerage_id)
      .eq("period_type", "annual")
      .order("computed_at", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(r => r.data),

    // Latest P&L breakdown
    supabase
      .from("brokerage_p_l")
      .select("*")
      .eq("brokerage_id", profile.brokerage_id)
      .order("computed_at", { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(r => r.data),

    // Team earnings MTD
    supabase
      .from("team_earnings")
      .select(`
        id,
        team_id,
        gross_commission,
        team_net,
        agent_count,
        transaction_count,
        period_label,
        teams:team_id(id, name)
      `)
      .eq("brokerage_id", profile.brokerage_id)
      .eq("period_type", "mtd")
      .order("gross_commission", { ascending: false })
      .then(r => r.data || []),

    // Active agents. `cap_progress` and `cap_amount` are NO LONGER READ from
    // here — they are the copy the commission engine never applied and they are
    // being dropped. Cap state comes from agent_cap_tracking, read below.
    // The agent's NAME lives on users (agents.id and users.id are disjoint — cross via agents.user_id, §3), so the
    // cap card names who hit their cap instead of printing the first eight characters of an id.
    supabase
      .from("agents")
      .select("id, user_id, ytd_gci, users:user_id (first_name, last_name)")
      .eq("brokerage_id", profile.brokerage_id)
      .eq("is_active", true)
      .then(r => r.data || []),

    // TOMBSTONE (§1.3, wave 159 QZ, lane FQ5): two more brokerage_earnings reads stood here — the last 12 monthly rows
    // for the trend chart and the last 6 as a "forecast proxy" (GCI drawn as "projected", net as "actual"). Both
    // functions now read the ONE ledger: the trend is lib/finance/brokerage-books-figures.ts brokerageBooksFigures
    // `.months` (economic-graph byPeriod), the forecast is sixMonthForecast over the open pipeline
    // (lib/kernel/commission-forecaster.ts toPipeline). The nightly summary itself is kept and checked below.
  ])

  // Teams for the scoped expense entry (team-scope option) + the most recent
  // brokerage/team-scoped expense rows (agent_id NULL = not an agent's book).
  // WAVE 153 (lane 153A): on a multi-location tenant an office admin keeps only their office's books, so the office
  // choices AND the recent list follow the ONE books authority (lib/finance/expense-rollup.ts — the C34 hierarchy x the
  // books roster). A refused authority read shows no rows and offers no office (fail closed), never the whole company.
  const { createServiceClient: booksSvc } = await import("@/lib/supabase/service")
  const { resolveBooksAuthority, officeChoicesFor } = await import("@/lib/finance/expense-rollup")
  // WHOSE books (the h1 names the brokerage) and WHETHER any deal has closed (the empty state) — wave 159 QZ, lane FG.
  // Both errors are read: a refused count is "unknown", never "no closed transactions" (brokerageBooksState).
  const [{ data: brokerageRow }, closedRes] = await Promise.all([
    supabase.from("brokerages").select("name").eq("id", profile.brokerage_id).maybeSingle(),
    supabase
      .from("transactions")
      .select("id", { count: "exact", head: true })
      .eq("brokerage_id", profile.brokerage_id)
      .in("status", [...PIPELINE_COLUMN_STATUSES.closed]),
  ])
  const brokerageName = ((brokerageRow as { name?: string | null } | null)?.name ?? null) || null
  const booksState = brokerageBooksState({ count: closedRes.count, error: closedRes.error })
  const [{ data: teamOptions }, { data: recentOpExpenseRows }, { data: officeRows }, booksAuth] = await Promise.all([
    supabase.from("teams").select("id, name, location_id").eq("brokerage_id", profile.brokerage_id).order("name").limit(100),
    supabase
      .from("business_expenses")
      .select("id, category, description, amount, expense_date, team_id, location_id")
      .eq("brokerage_id", profile.brokerage_id)
      .is("agent_id", null)
      .order("expense_date", { ascending: false })
      .limit(25),
    supabase.from("locations").select("id, name, status").eq("brokerage_id", profile.brokerage_id),
    resolveBooksAuthority(booksSvc(), { userId: user.id, brokerageId: profile.brokerage_id, userType: (profile.user_type as string | null) ?? null }),
  ])
  const officeName = new Map(((officeRows ?? []) as Array<{ id: string; name: string | null }>).map((o) => [o.id, o.name ?? "Office"]))
  const teamOfficeOf = new Map(((teamOptions ?? []) as Array<{ id: string; location_id: string | null }>).map((t) => [t.id, t.location_id]))
  const recentOpExpenses = !booksAuth.ok ? [] : ((recentOpExpenseRows ?? []) as Array<{ team_id: string | null; location_id: string | null }>)
    .filter((e) => {
      if (booksAuth.consolidated) return true
      const office = e.location_id ?? (e.team_id ? teamOfficeOf.get(e.team_id) ?? null : null)
      return office !== null && booksAuth.readOffices.includes(office)
    })
    .slice(0, 8)
  // The same office picker the receipt review shows — one implementation (lib/finance/expense-rollup.ts officeChoicesFor).
  const officeChoices = await officeChoicesFor(booksSvc(), { userId: user.id, brokerageId: profile.brokerage_id, userType: (profile.user_type as string | null) ?? null })

  // WAVE 153 (lane 153K — lane 153A outside-lane 7): THE COMPANY-WIDE MONEY FOLLOWS THE SAME BOOKS AUTHORITY. The finance roster
  // admits an office admin pinned to ONE office of a multi-location tenant, and every section below this line is the whole
  // company's (commissions MTD / YTD, production by team and office, the cap card, the P&L, the forecast, agent P&L). Only the
  // consolidated books keeper (resolveBooksAuthority → consolidated; on a single-office tenant that is the finance roster, as
  // before) sees them. An office admin gets their office's expense entry and rollup; a refused authority read shows NEITHER the
  // company figures nor an office (fail closed) and says so.
  if (!booksAuth.ok || !booksAuth.consolidated) {
    return (
      <div className="container mx-auto space-y-6 px-4 py-6 sm:px-6">
        <div>
          <BrokerageBooksHeader brokerageName={brokerageName} scope={booksAuth.ok ? "office" : "unconfirmed"} />
          <p className="mt-2 text-muted-foreground">
            {!booksAuth.ok
              ? "We couldn't confirm which books you keep, so the company-wide figures are not shown and nothing was changed. Reload in a moment; if this keeps happening, ask your account admin."
              : "You keep the books for your office. The company-wide commissions, production by office and cap card belong to the company's books keeper, so they are not shown here. Your office's expenses are below."}
          </p>
        </div>
        {booksAuth.ok && (
          <>
            <div className="grid gap-6 lg:grid-cols-2">
              <ScopedExpenseEntry
                teams={(teamOptions ?? []).filter((t) => booksAuth.readOffices.includes(String((t as { location_id?: string | null }).location_id ?? ""))).map((t) => ({ id: t.id as string, name: (t.name as string) ?? "Team" }))}
                canLogAgentScope={Boolean(brokerAgentId)}
                offices={officeChoices}
              />
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <PieChart className="w-5 h-5 text-orange-600" />
                    Recent office expenses
                  </CardTitle>
                  <CardDescription>The offices whose books you keep or read</CardDescription>
                </CardHeader>
                <CardContent>
                  {recentOpExpenses.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-4">No expenses logged for your office yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {recentOpExpenses.map((e: any) => (
                        <div key={e.id} className="flex items-center justify-between border-b last:border-0 pb-2 last:pb-0">
                          <div className="min-w-0">
                            <p className="text-sm truncate">{e.description || "Expense"}</p>
                            <p className="text-xs text-muted-foreground">
                              {new Date(e.expense_date).toLocaleDateString()} · {e.location_id ? officeName.get(e.location_id) ?? "Office" : "Team"}
                            </p>
                          </div>
                          <p className="text-sm font-semibold text-orange-700 shrink-0 ml-3">{usdFormat(Number(e.amount ?? 0))}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
            <Suspense fallback={<Skeleton className="h-40 w-full" />}>
              <OfficeExpenseRollupSection userId={user.id} brokerageId={profile.brokerage_id} userType={(profile.user_type as string | null) ?? null} />
            </Suspense>
          </>
        )}
      </div>
    )
  }

  // ─── COMPUTE CAP SUMMARY, FROM THE LEDGER THE ENGINE READS ─────────────────
  //
  // This block used to derive every figure on the cap card from
  // `agents.cap_progress` and `agents.cap_amount`. Both were wrong in a way that
  // is worth stating, because the card looked plausible either way:
  //
  //  · `cap_progress` measured THE WRONG SIDE OF THE SPLIT. Its only writer
  //    computed `ytd_gci / cap_amount * 100`, and `ytd_gci` is what the AGENT
  //    KEPT — but a cap is a ceiling on what the BROKERAGE COLLECTS
  //    (lib/commission/waterfall/07-apply-cap.ts: "Cap tracks brokerage's
  //    cumulative earnings, NOT agent's"). On a 70/30 an agent read as capped
  //    when the brokerage had taken roughly 43% of the cap.
  //  · `totalCapRevenue` then multiplied that percentage back out into dollars,
  //    so "Cap Revenue" — a number a broker reads as money collected — was a
  //    reconstruction of a figure that measured the other party's earnings.
  //
  // MEASURED before this change: of four agents carrying `agents.cap_amount`,
  // THREE had no ledger row at all, so the engine never capped them. The screen
  // showed caps that had never been applied to a cheque.
  //
  // Now every figure comes from `agent_cap_tracking` for the window containing
  // today — stage 07's own filter — so this card and the payout agree by
  // construction. `cap_paid_to_date` is already dollars the brokerage collected;
  // nothing is reconstructed.
  const todayIso = new Date().toISOString().slice(0, 10)
  const { data: capRows, error: capRowsError } = await supabase
    .from("agent_cap_tracking")
    .select("agent_id, cap_amount, cap_paid_to_date, is_capped")
    .eq("brokerage_id", profile.brokerage_id)
    .lte("anniversary_start", todayIso)
    .gte("anniversary_end", todayIso)

  const num = (v: unknown): number => {
    const n = Number(v)
    return Number.isFinite(n) ? n : 0
  }
  // A refused read is not "nobody is capped". Reported rather than rendered as
  // a confident zero — the whole defect this replaces was a confident number.
  const capLedgerUnavailable = !!capRowsError
  const capByAgent = new Map<string, { amount: number; paid: number; capped: boolean }>()
  for (const r of (capRows ?? []) as Array<{ agent_id: string; cap_amount: unknown; cap_paid_to_date: unknown; is_capped: unknown }>) {
    // agent_cap_tracking has no uniqueness on (agent, window); if two rows
    // overlap, the one further along is the one the money is actually against.
    const prev = capByAgent.get(r.agent_id)
    const next = { amount: num(r.cap_amount), paid: num(r.cap_paid_to_date), capped: r.is_capped === true }
    if (!prev || next.paid > prev.paid) capByAgent.set(r.agent_id, next)
  }

  const cappedAgents = agents.filter(a => {
    const c = capByAgent.get(a.id)
    return !!c && (c.capped || c.paid >= c.amount)
  })

  const capSummary = {
    // Has a cap and has not reached it.
    belowCap: agents.filter(a => {
      const c = capByAgent.get(a.id)
      return !!c && !(c.capped || c.paid >= c.amount)
    }).length,
    // Has reached it: the brokerage's share is now $0 and the agent is on 100%.
    atCap: cappedAgents.length,
    // NO cap configured at all — uncapped for ever, which is the real revenue
    // exposure the old "Post-Cap" card was gesturing at with a percentage band
    // (`>= 101`) that a value clamped to 100 could never enter, so it always
    // read zero.
    uncapped: agents.filter(a => !capByAgent.has(a.id)).length,
    recentlyCapped: cappedAgents,
    totalAgents: agents.length,
    capLedgerUnavailable,
    // Dollars the brokerage has actually collected toward caps, straight off the
    // ledger. Clamped at the cap because collection stops there.
    totalCapRevenue: agents.reduce((sum, a) => {
      const c = capByAgent.get(a.id)
      return c ? sum + Math.min(c.paid, c.amount) : sum
    }, 0),
    totalCapPotential: agents.reduce((sum, a) => sum + (capByAgent.get(a.id)?.amount ?? 0), 0),
  }

  // Format currency
  // No invented zero (wave 159 QZ, lane FG): a figure with no row behind it — the nightly summary has not run for this
  // period — prints "—", never "$0", which reads as "earned nothing". A stored 0 still prints $0.
  const formatCurrency = (val: number | null | undefined) => {
    if (val == null) return "—"
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(val)
  }

  const formatPercent = (val: number | null | undefined) => {
    if (val == null) return "—"
    return `${val.toFixed(1)}%`
  }

  // THE EMPTY BROKERAGE (wave 159 QZ, lane FG): no closed transaction yet → one intentional empty state with the next
  // steps, and the expense entry (expenses can be logged before the first closing). No KPI tile, no "$0".
  if (booksState === "empty") {
    return (
      <div className="container mx-auto space-y-6 px-4 py-6 sm:px-6">
        <BrokerageBooksHeader brokerageName={brokerageName} scope="whole" activeAgents={capSummary.totalAgents} />
        <BrokerageNoClosingsYet brokerageName={brokerageName} />
        {/* items-start (lane XD): the empty list card stretched to the form's height and stood mostly blank. */}
        <div className="grid gap-6 lg:grid-cols-2 items-start">
          <ScopedExpenseEntry
            teams={(teamOptions ?? []).map((t) => ({ id: t.id as string, name: (t.name as string) ?? "Team" }))}
            canLogAgentScope={Boolean(brokerAgentId)}
            offices={officeChoices}
          />
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <PieChart className="w-5 h-5 text-orange-600" />
                Recent Operating Expenses
              </CardTitle>
              <CardDescription>Brokerage + team scoped (agent expenses live on each agent&apos;s book)</CardDescription>
            </CardHeader>
            <CardContent>
              {(recentOpExpenses ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground py-4">No brokerage or team expenses logged yet.</p>
              ) : (
                <div className="space-y-2">
                  {(recentOpExpenses ?? []).map((e: any) => (
                    <div key={e.id} className="flex items-center justify-between border-b last:border-0 pb-2 last:pb-0">
                      <div className="min-w-0">
                        <p className="text-sm truncate">{e.description || "Expense"}</p>
                        <p className="text-xs text-muted-foreground">{new Date(e.expense_date).toLocaleDateString()}</p>
                      </div>
                      <p className="text-sm font-semibold text-orange-700 shrink-0 ml-3">{formatCurrency(e.amount)}</p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    )
  }

  // ─── ONE LEDGER (wave 159 QZ, lane FQ5) ──────────────────────────────────────
  // Every commission figure below — the banner, the tiles, the P&L lines, Margin by Source, Production by office, the
  // trend, the forecast's "closed" bar and the action list — is a fold of THIS one graph
  // (lib/finance/brokerage-books-figures.ts). Before, the tiles and trend read the nightly summary, the office table and
  // Margin by Source read commission_splits (which these closings never wrote: "Company dollar $0" beside the ledger's
  // $47,051), and the action list called every active agent "pending payouts". Gate first (the finance roster and the
  // consolidated books, above), THEN the service client: the cost ledgers are not readable through the cookie client,
  // and a refused read is published (measured: false), never rendered as $0.
  const { loadEconomicGraph } = await import("@/lib/kernel/economic-graph")
  const ledgerSvc = booksSvc()
  const ledger = await loadEconomicGraph(ledgerSvc, { brokerageId: profile.brokerage_id })
  const figures = brokerageBooksFigures(ledger, new Date())
  const month = monthWord(figures.monthKey)

  // This month's LOGGED operating expenses. The nightly P&L row folds the company's business_expenses into four buckets
  // and leaves a bucket with nothing logged NULL — so NULL reads "Not logged", never "$0 spent". Only a row for THIS
  // month counts; last month's buckets are not this month's.
  const plThisMonth = latestPL && latestPL.period_label === figures.monthKey ? latestPL : null
  const expenseBuckets: Array<{ label: string; value: number | null }> = [
    { label: "Operating expenses", value: plThisMonth?.operating_expenses ?? null },
    { label: "Technology", value: plThisMonth?.tech_expenses ?? null },
    { label: "Marketing", value: plThisMonth?.marketing_expenses ?? null },
    { label: "Office", value: plThisMonth?.office_expenses ?? null },
  ]
  const loggedExpenses = expenseBuckets.filter((e) => e.value != null).map((e) => Number(e.value))
  const expensesLoggedThisMonth = loggedExpenses.length > 0 ? loggedExpenses.reduce((s, v) => s + v, 0) : null

  // THE ACTION LIST, then THE BANNER FROM IT — never two separate tests that can disagree ("On Track" over a "high").
  const brokerActions: FinancialAction[] = brokerageBooksActions({
    figures,
    // Agents who have HIT their cap are on 100% commission until their anniversary (asked of the cap ledger above).
    capExposure: capSummary.atCap > capSummary.totalAgents * 0.3 ? { atCap: capSummary.atCap } : null,
    expensesLoggedThisMonth,
  })
  // One action → the banner says it and links straight to it; the list is drawn only for two or more (lane TC).
  const booksLayout = booksActionsLayout(brokerActions)
  const brokerPriority: FinancialPriority | null = bannerFromActions(brokerActions, booksLayout.anchor)

  // The nightly summary is a PROJECTION of the ledger. It is not a second source for these figures; where it
  // disagrees with the ledger, the page says so plainly (the itemized drifts are in the ledger card).
  const summaryDisagrees =
    (ytdEarnings != null && (Math.abs(Number(ytdEarnings.gross_commission_income ?? 0) - figures.gciYtd) >= 1 || Math.abs(Number(ytdEarnings.brokerage_net ?? 0) - figures.companyDollarYtd) >= 1))
    || (mtdEarnings != null && mtdEarnings.period_label === figures.monthKey && Math.abs(Number(mtdEarnings.gross_commission_income ?? 0) - figures.gciMtd) >= 1)

  // THE FORECAST — the open pipeline, weighted the forecaster's own way, bucketed by expected close month.
  const { data: pipeRows, error: pipeErr } = await supabase
    .from("transactions")
    .select("id, deal_name, property_address, estimated_commission, commission_amount, commission_percentage, purchase_price, win_probability, stage, status, close_date, estimated_close_date")
    .eq("brokerage_id", profile.brokerage_id)
    .in("status", [...TRANSACTION_STATUSES_OPEN])
    .limit(5000)
  const forecast = pipeErr ? null : sixMonthForecast({ figures, pipeline: toPipeline((pipeRows ?? []) as Parameters<typeof toPipeline>[0]) })

  // PRODUCTION BY OFFICE, from the same ledger closings. The office of a closing is the one stamped on its split at
  // close (m427); a closing with no stamp is placed by the producing agent's current office (pickUserOffice — the one
  // precedence rule) and the screen says how many were placed that way. Both reads' errors are read: a refusal shows
  // "could not be read", never a confident "No office assigned".
  const ledgerTxnIds = ledger.transactions.map((t) => t.transactionId)
  const ledgerAgentIds = Array.from(new Set(ledger.transactions.map((t) => t.agentId).filter((a): a is string => !!a)))
  let officeProduction: LedgerOfficeRow[] | null = []
  if (officeName.size > 0 && ledgerTxnIds.length > 0) {
    const [stampRes, producerRes] = await Promise.all([
      ledgerSvc.from("commission_splits").select("transaction_id, agent_id, location_id")
        .eq("brokerage_id", profile.brokerage_id).in("transaction_id", ledgerTxnIds),
      ledgerAgentIds.length > 0
        ? ledgerSvc.from("agents").select("id, location_id, users:user_id (location_id)")
            .eq("brokerage_id", profile.brokerage_id).in("id", ledgerAgentIds)
        : Promise.resolve({ data: [], error: null }),
    ])
    if (stampRes.error || producerRes.error) {
      console.error("[financials/brokerage] office attribution read refused:", (stampRes.error ?? producerRes.error)?.message)
      officeProduction = null
    } else {
      const stampedOffice = new Map<string, string | null>()
      for (const s of (stampRes.data ?? []) as Array<{ transaction_id: string | null; agent_id: string | null; location_id: string | null }>) {
        if (s.transaction_id) stampedOffice.set(`${s.transaction_id}|${s.agent_id ?? ""}`, s.location_id ?? null)
      }
      const currentOffice = new Map<string, string | null>()
      for (const a of (producerRes.data ?? []) as Array<{ id: string; location_id: string | null; users: { location_id: string | null } | Array<{ location_id: string | null }> | null }>) {
        const u = Array.isArray(a.users) ? a.users[0] : a.users
        currentOffice.set(a.id, pickUserOffice(u?.location_id ?? null, a.location_id).locationId)
      }
      officeProduction = ledgerProductionByOffice({ transactions: ledger.transactions, stampedOffice, currentOffice, officeNames: officeName })
    }
  }

  // Margin from gross to what the company keeps, year to date — the ledger's shares and costs.
  const ledgerCosts = (ledger.brokerage.tenantCostCents + ledger.unattributedCosts.tenantCostCents + ledger.brokerage.companyObligationCents) / 100
  const marginDeductions = [
    { label: "Agent payouts", value: figures.agentPayoutsYtd },
    ...(figures.otherSharesYtd > 0 ? [{ label: "Referral, revenue share and fees", value: figures.otherSharesYtd }] : []),
    ...(ledgerCosts > 0 ? [{ label: "Costs and company-books obligations", value: ledgerCosts }] : []),
  ].map((d) => ({ ...d, percentOfGross: figures.gciYtd > 0 ? (d.value / figures.gciYtd) * 100 : 0 }))
  const marginLeftPct = figures.gciYtd > 0
    ? ((figures.gciYtd - marginDeductions.reduce((s, d) => s + d.value, 0)) / figures.gciYtd) * 100
    : 0

  const agentName = (a: { id: string; users?: unknown }) => {
    const u = (Array.isArray(a.users) ? a.users[0] : a.users) as { first_name?: string | null; last_name?: string | null } | null | undefined
    return [u?.first_name, u?.last_name].filter(Boolean).join(" ").trim() || "An agent"
  }

  return (
    <div className="container mx-auto space-y-6 px-4 py-6 pb-24 sm:px-6 sm:pb-24">
      {/* Header — names whose books these are, and the scope (wave 159 QZ, lane FG). */}
      <BrokerageBooksHeader brokerageName={brokerageName} scope="whole" activeAgents={capSummary.totalAgents} />
      {!figures.measured && (
        <p className="rounded-md border border-dashed border-destructive/40 px-3 py-2 text-sm text-destructive">
          Part of the commission ledger couldn&apos;t be read, so the figures below are a floor, not the full picture.
          The ledger card at the bottom names what was refused.
        </p>
      )}
      {summaryDisagrees && (
        <p className="rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground">
          {`Last night's summary doesn't match the commission ledger (it shows ${usdFormat(Number(ytdEarnings?.gross_commission_income ?? 0))} GCI this year; the ledger shows ${usdFormat(figures.gciYtd)}). Every figure here is read from the ledger; the differences are listed in the ledger card at the bottom.`}
        </p>
      )}

      {/* Financial Command Strip — its status FOLLOWS the action list (bannerFromActions). */}
      <FinancialCommandStrip
        priority={brokerPriority}
        periodSummary={{
          mtdRevenue: figures.companyDollarMtd,
          ytdRevenue: figures.companyDollarYtd,
          pendingCommissions: figures.owedToAgents,
          expensesMTD: expensesLoggedThisMonth ?? undefined,
          // The figure is the company dollar (GCI less agent payouts), and says so — "MTD Revenue" read as gross (lane TC).
          mtdLabel: "Company dollar MTD",
          pendingLabel: "Owed to agents",
        }}
        role="broker"
      />
      {booksLayout.showList && (
        <div id="financial-actions" className="scroll-mt-24">
          <FinancialActionStack actions={brokerActions} />
        </div>
      )}

      {/* The page is long (about 5,000px at 1440): its cards sit under five headings, and this row jumps to each (lane TC). */}
      <nav aria-label="On this page" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm" data-books-jump>
        <span className="text-muted-foreground">On this page:</span>
        {BOOKS_GROUPS.map((g) => (
          <a key={g.id} href={`#${g.id}`} className="font-medium text-primary underline-offset-4 hover:underline">{g.label}</a>
        ))}
      </nav>

      {/* ─── SECTION 1: BROKERAGE KPI ROW — the ledger ─────────────────────────── */}
      {/* Two per row on a phone, the fifth across both (lane XD): one per row made five tall cards of one number each. */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-5">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <DollarSign className="h-4 w-4" />
              GCI MTD
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl sm:text-2xl font-bold tabular-nums">{usdFormat(figures.gciMtd)}</div>
            <p className="text-xs text-muted-foreground">Gross commission income, {month}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <TrendingUp className="h-4 w-4" />
              GCI YTD
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl sm:text-2xl font-bold tabular-nums">{usdFormat(figures.gciYtd)}</div>
            <p className="text-xs text-muted-foreground">{`Year to date · ${figures.closingsYtd} closing${figures.closingsYtd === 1 ? "" : "s"}`}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Building2 className="h-4 w-4" />
              Company dollar MTD
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl sm:text-2xl font-bold tabular-nums text-green-600">{usdFormat(figures.companyDollarMtd)}</div>
            <p className="text-xs text-muted-foreground">Kept after agent payouts</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Building2 className="h-4 w-4" />
              Company dollar YTD
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl sm:text-2xl font-bold tabular-nums text-green-600">{usdFormat(figures.companyDollarYtd)}</div>
            <p className="text-xs text-muted-foreground">Year to date</p>
          </CardContent>
        </Card>

        <Card className="col-span-2 md:col-span-1">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Percent className="h-4 w-4" />
              Company dollar share
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-xl sm:text-2xl font-bold tabular-nums">{formatPercent(figures.companyDollarSharePct)}</div>
            <p className="text-xs text-muted-foreground">Of GCI, year to date</p>
          </CardContent>
        </Card>
      </div>

      {/* ─── GROUP: THIS MONTH (wave 159 round QZ, lane TC) ─── */}
      <section aria-labelledby="books-month-heading" className="scroll-mt-24 space-y-6" id="books-month">
        <div className="border-b pb-2">
          <h2 id="books-month-heading" className="text-lg font-semibold">This month</h2>
          <p className="text-sm text-muted-foreground">{`${month}: where the GCI went, the P&L lines, and each team's own book`}</p>
        </div>
        {/* ─── SECTION 2: THIS MONTH — EXPENSE BREAKDOWN + P&L LINE ITEMS ─────────── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <PieChart className="h-5 w-5" />
                Where {month}&apos;s money went
              </CardTitle>
              <CardDescription>{`${month}'s GCI from the commission ledger: what went to agents, to logged expenses, and what the brokerage kept`}</CardDescription>
            </CardHeader>
            <CardContent>
              {/* The ring starts from the month's GCI (lane TC): drawn from payouts and expenses alone it read "Agent Splits
                  100%" on a month the brokerage kept a company dollar. */}
              {figures.gciMtd + figures.agentPayoutsMtd + (expensesLoggedThisMonth ?? 0) > 0 ? (
                <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                  <PLExpenseChart gci={figures.gciMtd} agentPayouts={figures.agentPayoutsMtd} expenses={expenseBuckets} />
                </Suspense>
              ) : (
                <p className="text-sm text-muted-foreground" data-testid="month-breakdown-empty">
                  {`Nothing to break down for ${month} yet — no commission came in this month and no expenses are logged. `}
                  <a href="#log-expense" className="font-medium text-primary underline-offset-4 hover:underline">Log an expense</a>
                  {" and it appears here after tonight's update."}
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>P&amp;L line items — {month}</CardTitle>
              <CardDescription>Revenue from the commission ledger; expenses as logged for {month}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3" data-testid="pl-line-items">
                <div className="flex justify-between items-center gap-3 py-2 border-b">
                  <span className="font-medium">Gross commission income</span>
                  <span className="font-bold tabular-nums">{usdFormat(figures.gciMtd)}</span>
                </div>
                <div className="flex justify-between items-center gap-3 py-2 border-b text-muted-foreground">
                  <span>Agent payouts</span>
                  <span className={`tabular-nums ${figures.agentPayoutsMtd > 0 ? "text-red-600" : ""}`}>{expenseCell(figures.agentPayoutsMtd).text}</span>
                </div>
                {expenseBuckets.map((e) => {
                  const cell = expenseCell(e.value)
                  return (
                    <div key={e.label} className="flex justify-between items-center gap-3 py-2 border-b text-muted-foreground">
                      <span>{e.label}</span>
                      <span className={`tabular-nums ${cell.negative ? "text-red-600" : cell.logged ? "" : "text-xs italic"}`}>{cell.text}</span>
                    </div>
                  )
                })}
                <div className="flex justify-between items-center gap-3 py-3 bg-muted/50 rounded-lg px-3 mt-2">
                  {/* The label never breaks: at 390 the sentence beside it squeezed "Net profit" onto two lines (lane XD). */}
                  <span className="shrink-0 whitespace-nowrap font-bold">Net profit</span>
                  <div className="min-w-0 text-right">
                    {expensesLoggedThisMonth != null ? (
                      <>
                        <span className={`font-bold text-lg tabular-nums ${figures.companyDollarMtd - expensesLoggedThisMonth >= 0 ? "text-green-700" : "text-red-600"}`}>
                          {usdFormat(figures.companyDollarMtd - expensesLoggedThisMonth)}
                        </span>
                        {figures.gciMtd > 0 && (
                          <p className="text-xs text-muted-foreground">
                            {`${formatPercent(((figures.companyDollarMtd - expensesLoggedThisMonth) / figures.gciMtd) * 100)} of GCI`}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="text-sm text-muted-foreground">{`Appears once ${month}'s expenses are logged`}</p>
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* ─── SECTION 3: PER-TEAM REVENUE TABLE ──────────────────────────────────
            The team's own book (owner ruling: team financials do NOT roll up to the brokerage), from the nightly team
            summary — a different book from the company figures above, so it is labelled as such. */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5" />
              Team Revenue (MTD)
            </CardTitle>
            <CardDescription>
              Each team&apos;s own book, from last night&apos;s team summary
            </CardDescription>
          </CardHeader>
          <CardContent>
            {teamEarnings.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b text-left text-sm text-muted-foreground">
                      <th className="pb-3 pr-4">Team Name</th>
                      <th className="pb-3 pr-4 text-right">Gross Commission</th>
                      <th className="pb-3 pr-4 text-right">Team Net</th>
                      <th className="pb-3 pr-4 text-right">Agents</th>
                      <th className="pb-3 text-right">Transactions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {teamEarnings.map((team: any) => (
                      <tr key={team.id} className="border-b hover:bg-muted/50">
                        <td className="py-3 pr-4 font-medium">
                          {team.teams?.name || "Unnamed Team"}
                        </td>
                        <td className="py-3 pr-4 text-right">
                          {formatCurrency(team.gross_commission)}
                        </td>
                        <td className="py-3 pr-4 text-right text-green-700">
                          {formatCurrency(team.team_net)}
                        </td>
                        <td className="py-3 pr-4 text-right">
                          {team.agent_count || 0}
                        </td>
                        <td className="py-3 text-right">
                          {team.transaction_count || 0}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="py-4 text-sm text-muted-foreground">
                {`No team summary for ${month} yet — each team's revenue appears here after tonight's update.`}
              </p>
            )}
          </CardContent>
        </Card>
      </section>

      {/* ─── GROUP: THIS YEAR (wave 159 round QZ, lane TC) ─── */}
      <section aria-labelledby="books-year-heading" className="scroll-mt-24 space-y-6" id="books-year">
        <div className="border-b pb-2">
          <h2 id="books-year-heading" className="text-lg font-semibold">This year</h2>
          <p className="text-sm text-muted-foreground">Month by month, the margin beside recruiting and referral economics, agent caps, and the six-month forecast</p>
        </div>
        {/* ─── SECTION 5: THIS YEAR BY MONTH — the ledger's months, zero-filled ──── */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5" />
              GCI by month this year
            </CardTitle>
            <CardDescription>
              GCI, agent payouts and company dollar by month, from the commission ledger
            </CardDescription>
          </CardHeader>
          <CardContent>
            {figures.monthsWithClosings >= 2 ? (
              <Suspense fallback={<Skeleton className="h-80 w-full" />}>
                <PLTrendChart
                  data={figures.months.map((m) => ({
                    period_label: monthTick(m.period),
                    gross_commission_income: m.gci,
                    brokerage_net: m.companyDollar,
                    agent_splits_paid: m.agentPayouts,
                  }))}
                />
              </Suspense>
            ) : (
              <p className="text-sm text-muted-foreground" data-testid="trend-not-enough">
                {(() => {
                  const only = figures.months.find((m) => m.closings > 0)
                  return only
                    ? `Only ${monthWord(only.period)} has closings so far this year (${usdFormat(only.gci)} GCI from ${only.closings} closing${only.closings === 1 ? "" : "s"}). The chart appears once a second month has a closing.`
                    : "No closings this year yet. The chart appears once two months have closings."
                })()}
              </p>
            )}
          </CardContent>
        </Card>

        {/* ─── SECTION 7: MARGIN BREAKDOWN beside RECRUITING + REFERRAL ECONOMICS (lane TC: the action list moved up under the
            banner it serves). Wave 159 round QZ, lane XD: the caps card stood here, 180px tall beside the 508px margin card —
            a blank half-screen at 1440. The two economics cards stack beside the margin instead (about the same height), and
            the caps card takes the full width under them. */}
        <div className="grid gap-6 lg:grid-cols-2 items-start" data-books-year-pair>
          {/* TOMBSTONE (§1.3, wave 159 QZ, lane FQ5): MarginBreakdownSection streamed this panel from generateBrokeragePnl
              (commission_splits) and the nightly P&L row — "Margin by Source $156,837 at 0.0%". The panel now reads the
              ledger folds above: marginDeductions, marginTrendPoints and officeProduction. */}
          {figures.gciYtd > 0 ? (
            <MarginBreakdownPanel
              grossIncome={figures.gciYtd}
              breakdown={marginDeductions}
              netMargin={marginLeftPct}
              netMarginTrendNote={marginTrendSentence(marginTrendPoints(figures.months))}
              netLabel={marginLeftLabel({ otherShares: figures.otherSharesYtd > 0, ledgerCosts: ledgerCosts > 0 })}
              description="Year to date, from GCI to what is left before operating expenses"
              bySource={(officeProduction ?? []).map((o) => ({
                source: o.name,
                revenue: o.gci,
                margin: o.gci > 0 ? (o.companyDollar / o.gci) * 100 : 0,
              }))}
              // The rows are OFFICES and the dollar figure is each office's GCI (not a margin): the heading and units say so.
              bySourceLabels={{ title: "By office — GCI and the share kept", revenue: "GCI", margin: "kept" }}
            />
          ) : (
            <Card>
              <CardContent className="text-sm text-muted-foreground">
                No closing has posted to the commission ledger this year, so there is no margin to break down yet.
              </CardContent>
            </Card>
          )}

          {/* ─── SECTION 8: RECRUITING & REFERRAL ECONOMICS ────────────────────────
              KEEP-ONE. /dashboard/admin/brokerage-pnl rendered a second "Brokerage P&L"
              — same nav label, same owner audience, a fraction of the depth (134 lines
              against this page's 1,421). It was removed, but NOT before porting the two
              things it had that this page did not: recruiting ROI and referral value.
              A grep for recruit|referral across this directory previously returned
              nothing, so deleting the smaller page without this section would have lost
              the owner's whole recruiting-economics view. Same generateBrokeragePnl
              source, so the numbers agree with what that page showed. */}
          <Suspense fallback={<Skeleton className="h-40 w-full" />}>
            <RecruitingAndReferralEconomics brokerageId={profile.brokerage_id} />
          </Suspense>
        </div>

          {/* ─── SECTION 4: AGENT CAPS SUMMARY — the full width under the pair above (lane XD) ─── */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Target className="h-5 w-5" />
                Agent Caps Summary
              </CardTitle>
              <CardDescription>
                {capSummary.capLedgerUnavailable
                  ? "The cap records couldn't be read — the figures below are not a statement that nobody is capped."
                  : "Where each agent stands against their cap this year — the same cap records the payout uses."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {/* No cap on file for anyone: one line and the place caps are set, not "$0 of $0 potential" and a 0% bar (lane TC). */}
              {noCapsSetLine(capSummary) ? (
                <p className="text-sm text-muted-foreground" data-testid="no-caps-set">
                  {noCapsSetLine(capSummary)}{" "}
                  <a href="/dashboard/settings#commission-caps" className="font-medium text-primary underline-offset-4 hover:underline">Set caps</a>
                </p>
              ) : (
              <>
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-2 gap-4 mb-6">
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    <span className="text-sm text-amber-800">Below Cap</span>
                  </div>
                  <p className="text-2xl font-bold mt-1">{capSummary.belowCap}</p>
                </div>
                <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-blue-600" />
                    <span className="text-sm text-blue-800">At Cap</span>
                  </div>
                  <p className="text-2xl font-bold mt-1">{capSummary.atCap}</p>
                </div>
                {/*
                  Was "Post-Cap", counting cap_progress >= 101 — impossible, because
                  the writer clamped that value to 100. It read 0 for every brokerage
                  for its whole life. The genuinely distinct third state, which
                  nothing surfaced before, is an agent with NO cap configured: they
                  never stop earning the brokerage its full split, and equally the
                  brokerage has never agreed a ceiling with them.
                */}
                <div className="p-4 bg-green-50 border border-green-200 rounded-lg">
                  <div className="flex items-center gap-2">
                    <Award className="h-4 w-4 text-green-600" />
                    <span className="text-sm text-green-800">No Cap Set</span>
                  </div>
                  <p className="text-2xl font-bold mt-1">{capSummary.uncapped}</p>
                </div>
                <div className="p-4 bg-muted rounded-lg">
                  <div className="flex items-center gap-2">
                    <DollarSign className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm text-muted-foreground">Cap Revenue</span>
                  </div>
                  <p className="text-2xl font-bold mt-1">
                    {formatCurrency(capSummary.totalCapRevenue)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    of {formatCurrency(capSummary.totalCapPotential)} potential
                  </p>
                </div>
              </div>

              {/* Cap Progress Bar */}
              <div className="space-y-2">
                <div className="flex justify-between text-sm">
                  <span>Brokerage Cap Revenue Progress</span>
                  <span className="font-medium">
                    {capSummary.totalCapPotential > 0
                      ? ((capSummary.totalCapRevenue / capSummary.totalCapPotential) * 100).toFixed(1)
                      : 0}%
                  </span>
                </div>
                <Progress
                  value={
                    capSummary.totalCapPotential > 0
                      ? (capSummary.totalCapRevenue / capSummary.totalCapPotential) * 100
                      : 0
                  }
                  className="h-3"
                />
              </div>
              </>
              )}

              {/* Recently Capped Agents — by NAME (agents.user_id → users), never an id fragment. */}
              {capSummary.recentlyCapped.length > 0 && (
                <div className="mt-6">
                  <h4 className="text-sm font-medium mb-3">Agents Who Hit Cap This Year</h4>
                  <div className="flex flex-wrap gap-2">
                    {capSummary.recentlyCapped.slice(0, 10).map((agent: any) => (
                      <Badge key={agent.id} variant="secondary" className="flex items-center gap-1">
                        <Award className="h-3 w-3 text-green-600" />
                        {agentName(agent)}
                      </Badge>
                    ))}
                    {capSummary.recentlyCapped.length > 10 && (
                      <Badge variant="outline">+{capSummary.recentlyCapped.length - 10} more</Badge>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

        {/* ─── SECTION 6: 6-MONTH FORECAST — closed (ledger) + projected (weighted pipeline) ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5" />
              6-Month Forecast
            </CardTitle>
            <CardDescription>
              Open deals weighted by their chance of closing, by expected close month
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!forecast ? (
              <p className="text-sm text-muted-foreground">The open deals couldn&apos;t be read, so there is no forecast right now. Reload in a moment.</p>
            ) : forecast.monthsWithValue >= 2 ? (
              <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                <ForecastChart data={forecast.months} />
              </Suspense>
            ) : (
              <p className="text-sm text-muted-foreground" data-testid="forecast-not-enough">
                {forecast.weightedTotal > 0
                  ? `Not enough to chart yet — the open deals are worth ${usdFormat(forecast.weightedTotal)} weighted by their chance of closing${forecast.undatedDeals > 0 ? `, and ${forecast.undatedDeals} of them (${usdFormat(forecast.undatedWeighted)}) have no expected close date in the next six months` : ""}. The chart appears once two months have expected closings.`
                  : "No open deal has an expected commission yet, so there is nothing to forecast. Open deals with a price and commission appear here by their expected close month."}
              </p>
            )}
          </CardContent>
        </Card>
        {/* Recruiting & referral economics moved up beside the margin card (lane XD) — the same component, mounted once. */}
      </section>

      {/* ─── GROUP: OFFICES (wave 159 round QZ, lane TC) ─── */}
      <section aria-labelledby="books-offices-heading" className="scroll-mt-24 space-y-6" id="books-offices">
        <div className="border-b pb-2">
          <h2 id="books-offices-heading" className="text-lg font-semibold">Offices</h2>
          <p className="text-sm text-muted-foreground">Production and expenses by office of record</p>
        </div>
        {/* ─── PRODUCTION BY OFFICE — the ledger's closings, by office of record (wave 159 QZ, lane FQ5) ─── */}
        <ProductionByOffice rows={officeProduction} agentCount={ledgerAgentIds.length} />

        {/* ─── SECTION 7.6: EXPENSES BY OFFICE (wave 153, lane 153A) — renders only on a multi-location tenant ─── */}
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <OfficeExpenseRollupSection userId={user.id} brokerageId={profile.brokerage_id} userType={(profile.user_type as string | null) ?? null} />
        </Suspense>
      </section>

      {/* ─── GROUP: EXPENSES (wave 159 round QZ, lane TC) ─── */}
      <section aria-labelledby="books-expenses-heading" className="scroll-mt-24 space-y-6" id="books-expenses">
        <div className="border-b pb-2">
          <h2 id="books-expenses-heading" className="text-lg font-semibold">Expenses</h2>
          <p className="text-sm text-muted-foreground">Log an expense, see the recent ones, and build a P&L report</p>
        </div>
        {/* ─── SECTION 7.5: SCOPED EXPENSE ENTRY (brokerage / team / agent) ─────── */}
        <div className="grid gap-6 lg:grid-cols-2 items-start">
          <ScopedExpenseEntry
            teams={(teamOptions ?? []).map((t) => ({ id: t.id as string, name: (t.name as string) ?? "Team" }))}
            canLogAgentScope={Boolean(brokerAgentId)}
            offices={officeChoices}
          />
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <PieChart className="w-5 h-5 text-orange-600" />
                Recent Operating Expenses
              </CardTitle>
              <CardDescription>Brokerage + team scoped (agent expenses live on each agent&apos;s book)</CardDescription>
            </CardHeader>
            <CardContent>
              {(recentOpExpenses ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">No brokerage or team expenses logged yet — the P&amp;L expense lines read &ldquo;Not logged&rdquo; until the first entry.</p>
              ) : (
                <div className="space-y-2">
                  {(recentOpExpenses ?? []).map((e: any) => (
                    <div key={e.id} className="flex items-center justify-between border-b last:border-0 pb-2 last:pb-0">
                      <div className="min-w-0">
                        <p className="text-sm truncate">{e.description || "Expense"}</p>
                        <p className="text-xs text-muted-foreground">
                          {new Date(e.expense_date).toLocaleDateString()} · <Badge variant="outline" className="text-[10px]">{formatFieldName(e.category || "other")}</Badge> · {e.location_id ? officeName.get(e.location_id) ?? "Office" : e.team_id ? "Team" : "Main office"}
                        </p>
                      </div>
                      <p className="text-sm font-semibold text-orange-700 shrink-0 ml-3">{formatCurrency(e.amount)}</p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* ─── SECTION 8: P&L REPORT GENERATOR ──────────────────────────────────── */}
        {/* pass 12: the panel's report reads business_expenses.agent_id and inserts
            financial_reports.agent_id — both agents.id FKs. profile.id is users.id,
            which read empty and FK-failed the insert. Resolve the broker's agents
            row; brokers without one get the brokerage-wide truth section below. */}
        {brokerAgentId && <ProfitLossReportPanel agentId={brokerAgentId} />}
      </section>

      {/* ─── GROUP: LEDGER CHECKS (wave 159 round QZ, lane TC) ─── */}
      <section aria-labelledby="books-ledger-heading" className="scroll-mt-24 space-y-6" id="books-ledger">
        <div className="border-b pb-2">
          <h2 id="books-ledger-heading" className="text-lg font-semibold">Ledger checks</h2>
          <p className="text-sm text-muted-foreground">Company-books obligations and the reconciliation of every figure above to the commission ledger</p>
        </div>
        {/* ─── SECTION 9: COMPANY-BOOKS OBLIGATIONS (m577) ──────────────────────
            The READ half of the post-cap company-books ledger. Waterfall stage 11
            writes an obligation here when a brokerage-funded share (revenue share,
            team split) lands on a deal whose company dollar cannot fund it — post-
            cap the brokerage's in-deal final is $0 (owner ruling 2026-08-28: the
            cap ends the brokerage TAKING, not the brokerage PAYING). These are
            payables from the company's own books, deliberately OUTSIDE the deal's
            distribution set, so the deal's disbursement sweeps never mark them
            paid — which is exactly why they need their own surface: an unread
            payables ledger is a bill nobody knows they owe. */}
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <CompanyBooksObligations brokerageId={profile.brokerage_id} />
        </Suspense>

        {/* ─── SECTION 10: LEDGER TRUTH — THE ECONOMIC GRAPH (wave 104, lane 104A) ──
            The SAME graph every figure above folds (loaded once, above), with the
            reconciliation of the nightly summaries back to it: a drift is a finding
            routed to finance, never a silent rewrite. Finance-admin gate above;
            agents never reach this page (CLAUDE.md §5). */}
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <LedgerTruthSection brokerageId={profile.brokerage_id} graph={ledger} />
        </Suspense>

        <AgentPLTruthSection brokerageId={profile.brokerage_id} />
      </section>
    </div>
  )
}

/**
 * PRODUCTION BY OFFICE, from the ledger (wave 159 QZ, lane FQ5). Was rendered from generateBrokeragePnl's
 * commission_splits fold — which these closings never wrote — so every office read "Company dollar $0" beside the
 * ledger's own figure, and every agent read "No office assigned". A stacked card per office below `md` (no table cut
 * at the card edge at 390); the table from `md` up.
 */
function ProductionByOffice({ rows, agentCount }: { rows: LedgerOfficeRow[] | null; agentCount: number }) {
  if (rows !== null && rows.length === 0) return null
  const placed = (rows ?? []).reduce((s, r) => s + r.placedByCurrentOffice, 0)
  // TO THE CENT, WITH A TOTAL (wave 159 round QZ, lane XD). Each row rounded to whole dollars on its own read $29,101 +
  // $17,951 = $47,052 under a tile saying $47,051 (the ledger's $47,051.10). The cells print cents and the total row sums
  // the same cents (ledgerOfficeTotals) — the column adds up, and it is the tiles' figure, not an adjusted one.
  const total = ledgerOfficeTotals(rows ?? [])
  return (
    <Card data-testid="production-by-office">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Building2 className="h-5 w-5" /> Production by office
        </CardTitle>
        <CardDescription>
          {rows === null
            ? "Which office each closing belongs to couldn't be read, so production by office isn't shown. Reload in a moment."
            : `This year's closings by office, from the commission ledger. Offices are set in Admin → Office Locations.${placed > 0 ? ` ${placed} closing${placed === 1 ? " has" : "s have"} no office recorded from when ${placed === 1 ? "it" : "they"} closed, so ${placed === 1 ? "it is" : "they are"} shown under the agent's current office.` : ""}`}
        </CardDescription>
      </CardHeader>
      {rows !== null && (
        <CardContent className="p-0">
          <ul className="divide-y md:hidden" aria-label="Production by office">
            {rows.map((o) => (
              <li key={o.locationId ?? "unassigned"} className="px-4 py-3">
                <p className="font-medium">
                  {o.name}
                  {o.locationId === null && <span className="ml-2 text-xs text-amber-700">needs an office</span>}
                </p>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                  <dt className="text-muted-foreground">GCI</dt><dd className="text-right tabular-nums">{usd2Grouped(o.gci)}</dd>
                  <dt className="text-muted-foreground">Company dollar</dt><dd className="text-right tabular-nums">{usd2Grouped(o.companyDollar)}</dd>
                  <dt className="text-muted-foreground">Agent payouts</dt><dd className="text-right tabular-nums">{usd2Grouped(o.agentPayouts)}</dd>
                  <dt className="text-muted-foreground">Closings · agents</dt><dd className="text-right tabular-nums">{`${o.closings} · ${o.agentCount}`}</dd>
                </dl>
              </li>
            ))}
            {rows.length > 1 && (
              <li className="bg-muted/30 px-4 py-3" data-office-total>
                <p className="font-semibold">All offices</p>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm font-medium">
                  <dt>GCI</dt><dd className="text-right tabular-nums">{usd2Grouped(total.gci)}</dd>
                  <dt>Company dollar</dt><dd className="text-right tabular-nums">{usd2Grouped(total.companyDollar)}</dd>
                  <dt>Agent payouts</dt><dd className="text-right tabular-nums">{usd2Grouped(total.agentPayouts)}</dd>
                  <dt>Closings · agents</dt><dd className="text-right tabular-nums">{`${total.closings} · ${agentCount}`}</dd>
                </dl>
              </li>
            )}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40">
                <tr className="text-left">
                  <th className="px-4 py-2 font-medium">Office</th>
                  <th className="px-4 py-2 font-medium text-right">Agents</th>
                  <th className="px-4 py-2 font-medium text-right">Closings</th>
                  <th className="px-4 py-2 font-medium text-right">GCI</th>
                  <th className="px-4 py-2 font-medium text-right">Company dollar</th>
                  <th className="px-4 py-2 font-medium text-right">Agent payouts</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.locationId ?? "unassigned"} className="border-b last:border-0">
                    <td className="px-4 py-2">
                      {o.name}
                      {o.locationId === null && <span className="ml-2 text-xs text-amber-700">needs an office</span>}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{o.agentCount}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{o.closings}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{usd2Grouped(o.gci)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{usd2Grouped(o.companyDollar)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{usd2Grouped(o.agentPayouts)}</td>
                  </tr>
                ))}
              </tbody>
              {rows.length > 1 && (
                <tfoot className="border-t bg-muted/30 font-semibold" data-office-total>
                  <tr>
                    <td className="px-4 py-2">All offices</td>
                    <td className="px-4 py-2 text-right tabular-nums">{agentCount}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{total.closings}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{usd2Grouped(total.gci)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{usd2Grouped(total.companyDollar)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{usd2Grouped(total.agentPayouts)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </CardContent>
      )}
    </Card>
  )
}

/**
 * Recruiting + referral economics — the owner's two questions this P&L could not
 * answer: did recruiting pay for itself, and what are referral partners worth.
 */
async function RecruitingAndReferralEconomics({ brokerageId }: { brokerageId: string }) {
  const pnl = await generateBrokeragePnl({ brokerageId })
  // TOMBSTONE (§1.1, 2026-09-08): local `usd` lived here; survivor lib/format/money.ts:usd
  const usd = (n: number | null | undefined) => usdFormat(Number(n ?? 0))

  return (
    <div className="space-y-6">
    {/* TOMBSTONE (§1.3, wave 159 QZ, lane FQ5): "Production by office" was rendered here from pnl.byOffice
        (commission_splits). It now reads the ledger — ProductionByOffice above, fed by
        lib/finance/brokerage-books-figures.ts ledgerProductionByOffice. generateBrokeragePnl keeps its byOffice
        rollup for its other callers; this section keeps recruiting and referral economics, which the ledger does not
        carry. */}
    {/* Two side by side from md; stacked again from lg, where the pair sits in the right column beside the margin card. */}
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5" /> Recruiting economics
          </CardTitle>
          <CardDescription>Did recruiting pay for itself</CardDescription>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          <div className="flex justify-between"><span className="text-muted-foreground">Recruited agents</span><span className="font-medium">{pnl.recruiting.recruitedAgentCount}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Total recruiting cost</span><span className="font-medium">{usd(pnl.recruiting.totalRecruitingCost)}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Lifetime brokerage net</span><span className="font-medium">{usd(pnl.recruiting.lifetimeBrokerageNet)}</span></div>
          <div className="flex justify-between border-t pt-1 mt-1">
            <span className="text-muted-foreground">Blended ROI</span>
            <span className={"font-semibold " + ((pnl.recruiting.blendedRoiPct ?? 0) >= 0 ? "text-green-700" : "text-red-700")}>
              {pnl.recruiting.blendedRoiPct === null ? "—" : `${pnl.recruiting.blendedRoiPct}%`}
            </span>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Handshake className="h-5 w-5" /> Referral economics
          </CardTitle>
          <CardDescription>What partner relationships are worth</CardDescription>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          <div className="flex justify-between"><span className="text-muted-foreground">Active partners</span><span className="font-medium">{pnl.referrals.activePartners}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Partner value generated</span><span className="font-medium">{usd(pnl.referrals.partnerValueGenerated)}</span></div>
          <p className="text-xs text-muted-foreground pt-2">Credited automatically by the referral closing loop as deals close.</p>
        </CardContent>
      </Card>
    </div>
    </div>
  )
}

/**
 * THE ECONOMIC GRAPH — ledger-derived contribution margin + the reconciliation
 * of every money summary back to it. Service client AFTER the page's finance-
 * admin gate (the manager-registry pattern: gate first, then the service
 * client), because the cost ledgers (agent_action_ledger, ai_tool_usage) are not
 * readable through the cookie client's policies and a refused read would render
 * as "$0 cost" — the exact lie this card exists to end. A refused read is
 * published as `measured: false`, never hidden.
 */
// The nightly summaries the reconciler checks, in the owner's words — never the column name (wave 159 QZ, lane FQ5).
const SUMMARY_WORDS: Record<string, string> = {
  "agent_commissions.net_to_agent": "An agent's commission record — the agent's share",
  "agent_commissions.net_to_brokerage": "An agent's commission record — the company dollar",
  "transaction_commissions.calculated_amount": "A deal's commission record",
  "agents.ytd_gci": "An agent's year-to-date GCI",
  "brokerage_earnings.gross_commission_income": "Last night's summary — GCI",
  "brokerage_earnings.brokerage_net": "Last night's summary — company dollar",
  "meter_readings.total_cost_cents": "The AI usage meter",
}

async function LedgerTruthSection({ brokerageId, graph }: { brokerageId: string; graph: EconomicGraph }) {
  // The SAME graph the page's figures fold (loaded once, after the gate) — this card cannot disagree with them.
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { reconcileSummariesAgainstLedger } = await import("@/lib/commission/reconcile-tracking")
  const svc = createServiceClient()
  const rec = await reconcileSummariesAgainstLedger(svc, { brokerageId, graph })
  const usd = (cents: number) => usdFormat(cents / 100)
  const b = graph.brokerage
  const conservationFailures = graph.transactions.filter((t) => !t.conservation.ok).length
  const residualFindings = graph.transactions.reduce((s, t) => s + t.residuals.missing.length + t.residuals.unexpected.length, 0)
  const refusedReads = Array.from(new Set([...graph.warnings, ...rec.warnings]))
  if (refusedReads.length > 0) console.error("[financials/brokerage] ledger reads refused:", refusedReads.join(" · "))

  return (
    <Card id="ledger-truth" className="scroll-mt-24">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CheckCircle2 className="h-5 w-5" /> Contribution margin, year to date
        </CardTitle>
        <CardDescription>
          {`The commission ledger for this year — ${graph.transactions.length} closing${graph.transactions.length === 1 ? "" : "s"}. The figures above are read from it. `}
          {rec.drifts.length === 0
            ? `${rec.checked} nightly summar${rec.checked === 1 ? "y was" : "ies were"} checked against it and all agree.`
            : `${rec.checked} nightly summar${rec.checked === 1 ? "y was" : "ies were"} checked against it; ${rec.drifts.length} disagree, listed below.`}
          {!graph.measured || !rec.measured ? " Part of the ledger couldn't be read, so these figures are a floor, not the full picture." : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
          <div className="p-3 rounded-lg bg-muted/50"><div className="text-xs text-muted-foreground">Gross commission (as recorded)</div><div className="text-xl font-semibold tabular-nums">{usd(b.grossCents)}</div></div>
          <div className="p-3 rounded-lg bg-muted/50"><div className="text-xs text-muted-foreground">Company dollar (after corrections)</div><div className="text-xl font-semibold tabular-nums">{usd(b.brokerageShareCents)}</div></div>
          <div className="p-3 rounded-lg bg-muted/50"><div className="text-xs text-muted-foreground">Your costs + company-books obligations</div>{(() => { const c = b.tenantCostCents + graph.unattributedCosts.tenantCostCents + b.companyObligationCents; return <div className={`text-xl font-semibold tabular-nums ${c > 0 ? "text-red-600" : ""}`}>{c > 0 ? `-${usd(c)}` : usd(c)}</div> })()}<div className="text-[11px] text-muted-foreground">AI included in your subscription (never counted as your spend): {usd(b.platformCoveredCostCents + graph.unattributedCosts.platformCoveredCostCents)}</div></div>
          <div className="p-3 rounded-lg bg-muted/50"><div className="text-xs text-muted-foreground">Contribution margin</div><div className={`text-xl font-semibold tabular-nums ${graph.contributionMarginCents >= 0 ? "text-green-700" : "text-red-600"}`}>{usd(graph.contributionMarginCents)}</div><div className="text-[11px] text-muted-foreground">incl. {usd(graph.marketplace.referralPayoutsReceivedCents)} referral payouts received</div></div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-6 gap-2 text-xs text-muted-foreground">
          <div>Agent shares <span className="font-medium text-foreground tabular-nums">{usd(b.agentShareCents)}</span></div>
          <div>Team <span className="font-medium text-foreground tabular-nums">{usd(b.teamShareCents)}</span></div>
          <div>Referral <span className="font-medium text-foreground tabular-nums">{usd(b.referralShareCents)}</span></div>
          <div>Revenue share <span className="font-medium text-foreground tabular-nums">{usd(b.residualShareCents)}</span></div>
          <div>Fees / royalty <span className="font-medium text-foreground tabular-nums">{usd(b.feeShareCents + b.royaltyShareCents)}</span></div>
          <div>Paid / unpaid <span className="font-medium text-foreground tabular-nums">{usd(b.paidCents)} / {usd(b.unpaidCents)}</span></div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant={rec.drifts.length === 0 ? "secondary" : "destructive"}>{`${rec.drifts.length} summar${rec.drifts.length === 1 ? "y" : "ies"} disagreeing`}</Badge>
          <Badge variant={conservationFailures === 0 ? "secondary" : "destructive"}>{`${conservationFailures} closing${conservationFailures === 1 ? "" : "s"} where the shares don't add up`}</Badge>
          <Badge variant={residualFindings === 0 ? "secondary" : "outline"}>{`${residualFindings} revenue-share finding${residualFindings === 1 ? "" : "s"}`}</Badge>
          {b.adjustmentCents !== 0 || b.reversalCents !== 0 ? <Badge variant="outline">corrections {usd(b.adjustmentCents)} · reversals {usd(b.reversalCents)}</Badge> : null}
        </div>
        {rec.drifts.length > 0 && (
          <div className="text-xs space-y-1">
            {rec.drifts.slice(0, 8).map((d) => (
              <div key={`${d.projection}:${d.subjectId}`} className="flex justify-between border-b last:border-0 pb-1">
                <span>{SUMMARY_WORDS[d.projection] ?? "A nightly summary"}</span>
                <span className="tabular-nums">{`summary ${usd(d.projectedCents)} · ledger ${usd(d.ledgerCents)}`}</span>
              </div>
            ))}
            <p className="text-muted-foreground pt-1">Nothing was rewritten. Correct a posted entry through the commission correction screen; the summary re-derives from the new ledger row.</p>
          </div>
        )}
        {/* A refused read is said in words (how many parts, and what to do); the table names and the database's message go to
            the server log, not the owner's screen (lane R3-FQ5: no internal identifiers on screen). */}
        {refusedReads.length > 0 && (
          <p className="text-xs text-destructive">
            {`${refusedReads.length} part${refusedReads.length === 1 ? "" : "s"} of the commission ledger couldn't be read, so the figures on this page are a floor. Reload in a moment; if this keeps happening, contact support.`}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

async function AgentPLTruthSection({ brokerageId }: { brokerageId: string }) {
  const result = await getAgentPLSummary()
  if (!result.ok) return null
  return (
    <div className="space-y-2">
      <AgentPLTable rows={result.rows} monthYear={result.monthYear} />
    </div>
  )
}

/**
 * Company-books obligations — the reader of every column stage 11 writes.
 * Cookie client on purpose: m577's tenant RLS applies to the read itself, so a
 * cross-tenant row cannot render even if a predicate were wrong. A refused read
 * is reported, never rendered as a confidently empty ledger (§4).
 */
async function CompanyBooksObligations({ brokerageId }: { brokerageId: string }) {
  const supabase = await createClient()
  const { data: rows, error } = await supabase
    .from("company_books_obligations")
    .select("id, agent_id, obligation_type, calculation_type, calculation_value, calculated_amount, reason, cap_status, status, calculation_version, created_at")
    .eq("brokerage_id", brokerageId)
    .order("created_at", { ascending: false })
    .limit(100)

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Company-books obligations</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-destructive">
            The obligations ledger could not be read: {error.message}. Nothing here means “unreadable”, not “nothing owed”.
          </p>
        </CardContent>
      </Card>
    )
  }
  const obligations = rows ?? []
  if (obligations.length === 0) return null

  // Recipient names — agents.id keys the ledger, but the NAME lives on users
  // (agents has no name columns; agents.id and users.id are DISJOINT, §3 —
  // cross via agents.user_id, the same embed pl-truth-engine.ts uses).
  const agentIds = Array.from(new Set(obligations.map((o) => o.agent_id).filter(Boolean)))
  const { data: agentRows } = await supabase
    .from("agents").select("id, users:user_id (first_name, last_name)").in("id", agentIds).limit(200)
  const nameOf = new Map((agentRows ?? []).map((a: any) => {
    const u = Array.isArray(a.users) ? a.users[0] : a.users
    return [a.id, `${u?.first_name ?? ""} ${u?.last_name ?? ""}`.trim()]
  }))

  // TOMBSTONE (§1.1, 2026-09-08): local `usd` lived here; survivor lib/format/money.ts:usd2Grouped
  const usd = (n: number | null | undefined) => usd2Grouped(Number(n ?? 0))
  const pendingTotal = obligations.filter((o) => o.status === "pending").reduce((s, o) => s + Number(o.calculated_amount ?? 0), 0)
  // §6 vocabulary rendered, not restated: 'residual' is the revenue-share word,
  // 'team_member' the brokerage-funded team split; 'post_cap_company_books' is
  // the only reason stage 11 writes today.
  const kindLabel = (t: string | null) => (t === "residual" ? "Revenue share" : t === "team_member" ? "Team member share" : t ?? "—")
  const reasonLabel = (r: string | null) => (r === "post_cap_company_books" ? "post-cap — company books" : r ?? "—")
  // The live CHECK vocabularies (scripts/check-vocabularies.ts company_books_obligations), in words — never the token
  // (lane R3-FQ5: "hit_cap" / "n/a" printed as-is in the cap-state badge).
  const CAP_STATE_WORDS: Record<string, string> = { pre_cap: "Before cap", hit_cap: "Reached cap on this deal", post_cap: "After cap", "n/a": "No cap" }
  const STATUS_WORDS: Record<string, string> = { pending: "Pending", approved: "Approved", paid: "Paid", voided: "Voided" }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Handshake className="h-5 w-5" /> Company-books obligations
        </CardTitle>
        <CardDescription>
          Brokerage-funded shares that landed on capped deals — the cap ended the taking, not the paying.
          These are owed from company books, not from any deal&apos;s disbursement. Pending: {usd(pendingTotal)}.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40">
              <tr className="text-left">
                <th className="px-4 py-2 font-medium">Owed to</th>
                <th className="px-4 py-2 font-medium">Kind</th>
                <th className="px-4 py-2 font-medium text-right">Amount</th>
                <th className="px-4 py-2 font-medium">Basis</th>
                <th className="px-4 py-2 font-medium">Why on company books</th>
                <th className="px-4 py-2 font-medium">Deal cap state</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {obligations.map((o) => (
                <tr key={o.id} className="border-b last:border-0">
                  <td className="px-4 py-2">{nameOf.get(o.agent_id) || "Unknown agent"}</td>
                  <td className="px-4 py-2">{kindLabel(o.obligation_type)}</td>
                  <td className="px-4 py-2 text-right tabular-nums font-medium">{usd(o.calculated_amount)}</td>
                  <td className="px-4 py-2 text-xs text-muted-foreground">
                    {o.calculation_type === "percent" && o.calculation_value != null
                      ? `${o.calculation_value}%`
                      : o.calculation_type === "flat"
                        ? "flat"
                        : "—"}
                  </td>
                  <td className="px-4 py-2 text-xs text-muted-foreground">{reasonLabel(o.reason)}</td>
                  <td className="px-4 py-2">
                    {o.cap_status ? <Badge variant="outline" className="text-[11px]">{CAP_STATE_WORDS[o.cap_status] ?? "Not recorded"}</Badge> : "—"}
                  </td>
                  <td className="px-4 py-2">
                    <Badge variant={o.status === "paid" ? "default" : "outline"} className="text-[11px]">{STATUS_WORDS[o.status] ?? "Not recorded"}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  )
}
