import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { ensureAgentContextInPlace } from "@/lib/identity/ensure-agent-context"
// Financial Command runs the kernel's first two financial commands before it renders money:
//   1. loadFinancialWorkspaceAction — proves the actor's identity against `agents`/`users`
//      and resolves their ACCESS LEVEL (personal | team | brokerage | system).
//   2. loadAgentFinancialSummaryAction — the canonical MTD/YTD GCI + agent net + cap
//      progress, read from `agent_commissions`, which is the same source every other
//      financial surface in this section uses.
// Before this, the page derived its headline "YTD Earnings" privately from
// `commission_splits` while /dashboard/financials/agent derived it from `agent_commissions`
// via the kernel — two numbers for one fact, in one section. The kernel figure wins; see
// lib/kernel/financial.ts:loadAgentFinancialSummary.
import {
  loadFinancialWorkspaceAction,
  loadAgentFinancialSummaryAction,
} from "@/app/actions/financial-kernel"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import Link from "next/link"
import { 
  DollarSign, 
  TrendingUp, 
  PiggyBank, 
  CreditCard,
  ArrowRight,
  Calendar,
  FileText,
  Clock,
  CheckCircle2,
  AlertTriangle
} from "lucide-react"
import { usd } from "@/lib/format/money"
import { resolveFinancialsLanding, ownSplitOf, FinancialsUnavailable, NoAgentRecordNotice } from "./financials-landing"

export const dynamic = "force-dynamic"

/**
 * `brokerageId` IS THE TENANT PREDICATE — it was accepted here and read by NOTHING
 * until 2026-08-24. All three reads below were keyed on `agent_id` alone, so every
 * row an agent id matched came back no matter which brokerage owned it. That is the
 * body-shaped-tenant IDOR shape CLAUDE.md §4 names, wearing a parameter it never
 * asked. Both `commission_splits` and `transactions` carry `brokerage_id`
 * (scripts/schema-snapshot.ts), so the predicate existed the whole time.
 *
 * FAIL CLOSED (§4): with no tenant this refuses rather than running the un-scoped
 * query. `tenantResolved: false` is NOT "you earned nothing" — the caller renders it
 * as unavailable, the same no-invented-zero rule the YTD tile already follows.
 *
 * Errors are DESTRUCTURED AND READ (§3): supabase-js resolves refusals, so an
 * ignored `error` degrades a refused tenant predicate into an empty, confident page.
 */
async function getFinancialOverview(agentId: string, brokerageId: string) {
  const empty = {
    commissionSplits: [] as any[],
    pendingPayouts: 0,
    recentTransactions: [] as any[],
    pendingCount: 0,
  }
  if (!brokerageId) return { ...empty, tenantResolved: false as const }

  const supabase = await createClient()

  // Get commission splits
  const { data: commissionSplits, error: splitsError } = await supabase
    .from("commission_splits")
    .select("*")
    .eq("agent_id", agentId)
    .eq("brokerage_id", brokerageId)
    .order("created_at", { ascending: false })
    .limit(10)

  // Get pending payouts
  const { data: pendingPayouts, error: pendingError } = await supabase
    .from("commission_splits")
    .select("agent_amount")
    .eq("agent_id", agentId)
    .eq("brokerage_id", brokerageId)
    .eq("status", "pending")

  // YTD earnings are NOT computed here any more. They come from
  // loadAgentFinancialSummaryAction (kernel, reading agent_commissions) so this page and
  // /dashboard/financials/agent report the same number. See the import comment above.

  // Get recent transactions with commission data
  const { data: recentTransactions, error: txError } = await supabase
    .from("transactions")
    .select(`
      id,
      property_address,
      sale_price:purchase_price,
      status,
      closing_date:close_date,
      commission_splits (
        agent_id,
        agent_amount,
        status
      )
    `)
    .eq("agent_id", agentId)
    .eq("brokerage_id", brokerageId)
    // The EMBED is filtered to this agent's own split (PostgREST embedded filter — it narrows the child rows, never the
    // deals). A deal carries one split per participant; another agent's payout is never fetched for this page (§5).
    .eq("commission_splits.agent_id", agentId)
    .order("created_at", { ascending: false })
    .limit(5)

  if (splitsError || pendingError || txError) {
    console.error("[financials] tenant-scoped read refused", {
      splitsError: splitsError?.message,
      pendingError: pendingError?.message,
      txError: txError?.message,
    })
    return { ...empty, tenantResolved: false as const }
  }

  const totalPending = pendingPayouts?.reduce((sum, p) => sum + (p.agent_amount || 0), 0) || 0

  return {
    tenantResolved: true as const,
    commissionSplits: commissionSplits || [],
    pendingPayouts: totalPending,
    recentTransactions: recentTransactions || [],
    pendingCount: pendingPayouts?.length || 0,
  }
}

export default async function FinancialsPage() {
  // Heal an incomplete account IN PLACE — don't bounce the user off Financials.
  const context = await ensureAgentContextInPlace()
  if (!context.isAuthenticated) redirect("/login")

  // Kernel command 1 FIRST — identity verification + access level — and only then decide what this seat sees.
  // WAVE 159 · ROUND QZ · LANE FG: a missing `agents` row used to end the page here with "Finishing your account
  // setup — refresh in a moment", before the workspace was asked anything. A broker owner has no agents row by design,
  // so the owner of an established brokerage got that line on every refresh. The decision is now
  // resolveFinancialsLanding (./financials-landing.tsx): books seats go to the brokerage view, a team lead to the team
  // view, a refused read is an honest could-not-load, and only a personal seat with no agent record is told so.
  const workspaceResult = await loadFinancialWorkspaceAction()
  const workspace = (workspaceResult as { success: boolean; data?: {
    agentId: string | null; brokerageId: string; userType: string
    accessLevel: "personal" | "team" | "brokerage" | "system"; validatedAt: string
  }; error?: string })
  const landing = resolveFinancialsLanding(workspace)
  if (landing.kind === "redirect") redirect(landing.to)
  if (landing.kind === "unavailable") return <FinancialsUnavailable reason={landing.reason} />
  if (landing.kind === "no_agent_record") return <NoAgentRecordNotice />
  // The kernel-VERIFIED agent id (loadFinancialWorkspace checked it against agents.user_id) and the kernel-validated
  // tenant (CLAUDE.md §4 — tenant comes from the session, never from a parameter the page invented).
  const { agentId, brokerageId } = landing

  const [financials, summaryResult] = await Promise.all([
    getFinancialOverview(agentId, brokerageId),
    // Kernel command 2 — the canonical earnings figures for THIS agent.
    loadAgentFinancialSummaryAction({ agentId }),
  ])
  const summary = summaryResult.success ? summaryResult.data ?? null : null

  // `formatCurrency` — same-body census, round 4 (2026-09-09, lane FC):
  // DELETED, byte-identical (in effect) to lib/format/money.ts `usd`
  // (imported above).
  const formatCurrency = usd

  return (
    <div className="container mx-auto space-y-6 px-4 py-6 sm:px-6">
      {/* Command Strip — wraps below sm so the actions never push off a phone screen. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">My financials</h1>
          <p className="text-muted-foreground">Your own commissions, splits and payouts — no other agent&rsquo;s figures</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/financials/commissions">
            <Button variant="outline">
              <FileText className="w-4 h-4 mr-2" />
              Commission History
            </Button>
          </Link>
          <Link href="/dashboard/financials/payouts">
            <Button>
              <DollarSign className="w-4 h-4 mr-2" />
              View Payouts
            </Button>
          </Link>
        </div>
      </div>

      {/* The tenant predicate could not be asked, so nothing below it was read.
          Reported as unavailable, never as $0 — same rule as the YTD tile. */}
      {!financials.tenantResolved && (
        <Card className="border-amber-500/40">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              Commission detail unavailable
            </CardTitle>
            <CardDescription>
              We couldn&rsquo;t confirm which brokerage owns these records, so the
              splits, payouts and recent-deal lists below are empty on purpose
              rather than showing figures we could not attribute.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {/* Financial Radar - Key Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">YTD Earnings</CardTitle>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            {summary ? (
              <>
                <div className="text-2xl font-bold text-emerald-600">
                  {formatCurrency(summary.ytdAgentNet)}
                </div>
                <p className="text-xs text-muted-foreground">
                  Your net across {summary.ytdTransactionCount} closed{" "}
                  {summary.ytdTransactionCount === 1 ? "deal" : "deals"} · GCI{" "}
                  {formatCurrency(summary.ytdGCI)}
                </p>
              </>
            ) : (
              // No invented zero. A figure we could not load is reported as unavailable,
              // never as $0 — a zero here reads as "you have earned nothing this year".
              <>
                <div className="text-2xl font-bold text-muted-foreground">—</div>
                <p className="text-xs text-muted-foreground">
                  Earnings unavailable right now
                </p>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Pending Payouts</CardTitle>
            <Clock className="h-4 w-4 text-amber-600" />
          </CardHeader>
          <CardContent>
            {financials.tenantResolved ? (
              <>
                <div className="text-2xl font-bold text-amber-600">
                  {formatCurrency(financials.pendingPayouts)}
                </div>
                <p className="text-xs text-muted-foreground">
                  {financials.pendingCount} {financials.pendingCount === 1 ? "transaction" : "transactions"} awaiting payout
                </p>
              </>
            ) : (
              <>
                <div className="text-2xl font-bold text-muted-foreground">—</div>
                <p className="text-xs text-muted-foreground">Payouts unavailable right now</p>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Avg Commission</CardTitle>
            <PiggyBank className="h-4 w-4 text-blue-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {/* No invented zero: with no split yet there is no average to state. */}
              {financials.commissionSplits.length > 0
                ? formatCurrency(
                    financials.commissionSplits.reduce((sum, c) => sum + (c.agent_amount || 0), 0) /
                    financials.commissionSplits.length
                  )
                : "—"
              }
            </div>
            <p className="text-xs text-muted-foreground">
              {/* A refused read is not "no splits" (wave 159 QZ, lane FP2 — review C P2-8). */}
              {!financials.tenantResolved ? "Unavailable" : financials.commissionSplits.length > 0 ? "Per transaction average" : "No splits yet"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">This Month</CardTitle>
            <Calendar className="h-4 w-4 text-purple-500" />
          </CardHeader>
          <CardContent>
            {/* …nor is it "0 deals": over a refused read the count is unknown (review C P2-8). */}
            {financials.tenantResolved ? (
              <>
                <div className="text-2xl font-bold">
                  {financials.recentTransactions.filter(t =>
                    t.closing_date && new Date(t.closing_date).getMonth() === new Date().getMonth()
                  ).length} deals
                </div>
                <p className="text-xs text-muted-foreground">
                  Closed this month
                </p>
              </>
            ) : (
              <>
                <div className="text-2xl font-bold text-muted-foreground">—</div>
                <p className="text-xs text-muted-foreground">Unavailable</p>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent Transactions Panel */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Recent Transactions</CardTitle>
              <CardDescription>Your latest deals and commission status</CardDescription>
            </div>
            <Link href="/dashboard/transactions">
              <Button variant="ghost" size="sm">
                View All <ArrowRight className="w-4 h-4 ml-1" />
              </Button>
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          {financials.recentTransactions.length > 0 ? (
            <div className="space-y-4">
              {financials.recentTransactions.map((tx) => {
                // The caller's OWN split on this deal (ownSplitOf, ./financials-landing.tsx) — never `commission_splits[0]`,
                // which on a co-listed or team deal is whichever participant's payout the database returned first.
                const mine = ownSplitOf(tx.commission_splits as Array<{ agent_id: string | null; agent_amount: number | null; status: string | null }> | null, agentId)
                return (
                <div key={tx.id} className="flex flex-col gap-2 p-4 border rounded-lg sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <p className="font-medium">{tx.property_address || "Property Address"}</p>
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <span>{formatCurrency(tx.sale_price || 0)}</span>
                      {tx.closing_date && (
                        <>
                          <span>•</span>
                          <span>{new Date(tx.closing_date).toLocaleDateString()}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {mine && (
                      <span className="font-semibold text-emerald-700">
                        {formatCurrency(mine.agent_amount || 0)}
                      </span>
                    )}
                    <Badge variant={
                      mine?.status === "paid" ? "default" :
                      mine?.status === "pending" ? "secondary" : "outline"
                    }>
                      {mine?.status === "paid" && <CheckCircle2 className="w-3 h-3 mr-1" />}
                      {mine?.status === "pending" && <Clock className="w-3 h-3 mr-1" />}
                      {mine?.status || tx.status || "pending"}
                    </Badge>
                  </div>
                </div>
                )
              })}
            </div>
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              <DollarSign className="w-12 h-12 mx-auto mb-4 opacity-20" />
              <p>No recent transactions</p>
              <p className="text-sm">Commissions will appear here as deals close</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Link href="/dashboard/financials/commissions">
          <Card className="hover:border-primary/50 transition-colors cursor-pointer h-full">
            <CardContent className="pt-6">
              <div className="flex items-center gap-4">
                <div className="p-3 rounded-lg bg-blue-500/10">
                  <FileText className="w-6 h-6 text-blue-500" />
                </div>
                <div>
                  <h3 className="font-semibold">Commission History</h3>
                  <p className="text-sm text-muted-foreground">View all commission splits</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/dashboard/financials/payouts">
          <Card className="hover:border-primary/50 transition-colors cursor-pointer h-full">
            <CardContent className="pt-6">
              <div className="flex items-center gap-4">
                <div className="p-3 rounded-lg bg-emerald-500/10">
                  <CreditCard className="w-6 h-6 text-emerald-600" />
                </div>
                <div>
                  <h3 className="font-semibold">Payout Settings</h3>
                  <p className="text-sm text-muted-foreground">Manage payment preferences</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/dashboard/financials/reports">
          <Card className="hover:border-primary/50 transition-colors cursor-pointer h-full">
            <CardContent className="pt-6">
              <div className="flex items-center gap-4">
                <div className="p-3 rounded-lg bg-purple-500/10">
                  <TrendingUp className="w-6 h-6 text-purple-500" />
                </div>
                <div>
                  <h3 className="font-semibold">Financial Reports</h3>
                  <p className="text-sm text-muted-foreground">Download statements & 1099s</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </Link>
      </div>

      {/*
        TOMBSTONE (wave 159 · round QZ · lane FG): the "Team Financials" / "Brokerage Financials" link cards that stood here
        were gated on accessLevel team/brokerage/system — and those seats no longer land on this page at all: the router
        (resolveFinancialsLanding, ./financials-landing.tsx) sends them straight to /dashboard/financials/team and
        /dashboard/financials/brokerage. This view is personal access only, so the block could never render.
      */}
    </div>
  )
}
