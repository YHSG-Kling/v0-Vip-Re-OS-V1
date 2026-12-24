"use client"

import Link from "next/link"
import { plainLabel, STATUS_LABEL } from "@/app/components/layout/plain-label"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { DollarSign, TrendingUp, TrendingDown } from "lucide-react"
import { usd } from "@/lib/format/money"
import { formatCalendarMonthDay, calendarDaysUntil } from "@/lib/format/dates"

/** One of the agent's own commission records awaiting payout (the kernel commission queue, own reach only). */
interface AwaitingPayout {
  agentCommission?: number | null
  status: string
  transactionId?: string | null
}

interface Expense {
  amount: number
  category: string
  description: string
}

/** A deal in escrow and its commission figure, from THE ONE FOLD (lib/finance/commission-leak-policy.ts foldOwnCommission). */
interface PendingDealFigure {
  id: string | null
  address: string | null
  closeDate: string | null
  figure: { amount: number; basis: string } | null
}

interface AgentFinancialIntelligenceProps {
  /** Σ the commission figure over the deals in escrow; null = no figure (shown "—" with pendingNote). */
  pendingGCI: number | null
  pendingNote?: string | null
  /** Σ the recorded commission on this year's closed deals; null = no figure (shown "—" with ytdNote). */
  ytdGCI: number | null
  ytdNote?: string | null
  pendingDeals: PendingDealFigure[]
  awaitingPayout?: AwaitingPayout[]
  monthlyExpenses: Expense[]
  loading: boolean
}


/**
 * WAVE 159 (lane FB): every money figure here is the SAME figure the radar tiles show — getAgentStats → foldOwnCommission —
 * so "Pending Commission" and "YTD Gross" cannot disagree between two cards on one page, or with Coaching. The pending total
 * used to be summed from getCommissionRecords' rows, which never loaded on this page (it was called without the tenant), so
 * it read $0 beside a deal in escrow. A figure nobody recorded reads "—" and says why.
 */
export function AgentFinancialIntelligence({
  pendingGCI,
  pendingNote,
  ytdGCI,
  ytdNote,
  pendingDeals,
  awaitingPayout = [],
  monthlyExpenses,
  loading,
}: AgentFinancialIntelligenceProps) {
  const monthExpenseTotal = monthlyExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0)
  const netPipelineValue = pendingGCI == null ? null : pendingGCI - monthExpenseTotal

  const expenseByCategory = monthlyExpenses.reduce((acc, exp) => {
    acc[exp.category] = (acc[exp.category] || 0) + (Number(exp.amount) || 0)
    return acc
  }, {} as Record<string, number>)
  const topCategories = Object.entries(expenseByCategory).sort((a, b) => b[1] - a[1]).slice(0, 3)

  const datedDeals = pendingDeals.filter((d) => d.closeDate)
  const soonestClose = datedDeals[0]
  // Pending commission against expenses means nothing with no expenses this month: it read "100%" over $0 (wave 159 round QZ,
  // lane SA — the review, agent home). The bar shows only when there is an expense to set the commission against.
  const pipelineHealth = pendingGCI != null && pendingGCI > 0 && monthExpenseTotal > 0 ? (pendingGCI / (pendingGCI + monthExpenseTotal)) * 100 : null

  const payoutRows = awaitingPayout.filter((c) => c.status === "pending" || c.status === "approved")
  const payoutTotal = payoutRows.reduce((s, c) => s + (Number(c.agentCommission) || 0), 0)

  // A close date is a CALENDAR date (transactions.estimated_close_date): it is printed and counted as the date it is, never as
  // UTC midnight in the browser's zone ("Jan 6" here beside the brief's "set to close Jan 7" — wave 159 round QZ pass 6, lane TA).
  const soonestDays = soonestClose?.closeDate ? calendarDaysUntil(soonestClose.closeDate) : null

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <DollarSign className="h-5 w-5 text-green-600" />
            Business Intelligence
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-12 bg-muted rounded animate-pulse" />
          ))}
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2">
          <DollarSign className="h-5 w-5 text-green-600" />
          Business Intelligence
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="p-3 bg-muted/50 rounded-lg min-w-0">
            <p className="text-xs text-muted-foreground">Pending Commission</p>
            <p className={`text-lg font-bold ${pendingGCI != null && pendingGCI > 0 ? "text-green-700" : ""}`}>
              {pendingGCI == null ? "—" : usd(pendingGCI)}
            </p>
            {pendingGCI == null && pendingNote && <p className="text-[11px] text-muted-foreground">{pendingNote}</p>}
          </div>
          <div className="p-3 bg-muted/50 rounded-lg min-w-0">
            <p className="text-xs text-muted-foreground">YTD Gross Income</p>
            <p className="text-lg font-bold">{ytdGCI == null ? "—" : usd(ytdGCI)}</p>
            {ytdGCI == null && ytdNote && <p className="text-[11px] text-muted-foreground">{ytdNote}</p>}
          </div>
          <div className="p-3 bg-muted/50 rounded-lg min-w-0">
            <p className="text-xs text-muted-foreground">Month Expenses</p>
            <p className={`text-lg font-bold ${monthExpenseTotal > 500 ? "text-amber-700" : ""}`}>{usd(monthExpenseTotal)}</p>
          </div>
          <div className="p-3 bg-muted/50 rounded-lg min-w-0">
            <p className="text-xs text-muted-foreground">Net Pipeline Value</p>
            {netPipelineValue == null ? (
              <>
                <p className="text-lg font-bold">—</p>
                <p className="text-[11px] text-muted-foreground">No commission is estimated on a deal in escrow yet.</p>
              </>
            ) : (
              <p className={`text-lg font-bold flex items-center gap-1 ${netPipelineValue >= 0 ? "text-green-700" : "text-red-600"}`}>
                {netPipelineValue >= 0 ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
                {usd(netPipelineValue)}
              </p>
            )}
          </div>
        </div>
        {(ytdGCI != null && ytdNote && ytdGCI > 0) || (pendingGCI != null && pendingNote && pendingGCI > 0) ? (
          <p className="text-[11px] text-muted-foreground">{[ytdGCI != null && ytdGCI > 0 ? ytdNote : null, pendingGCI != null && pendingGCI > 0 ? pendingNote : null].filter(Boolean).join(" ")}</p>
        ) : null}

        {pipelineHealth != null && (
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-muted-foreground">Pending commission against this month&apos;s expenses</span>
              <span className="font-medium">{Math.round(pipelineHealth)}%</span>
            </div>
            <Progress value={pipelineHealth} className="h-2" />
          </div>
        )}

        {pendingDeals.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Deals in escrow</p>
            {pendingDeals.slice(0, 3).map((deal, idx) => (
              <div key={deal.id ?? idx} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-sm">
                <div className="min-w-0 flex-1 truncate">{deal.address || "Deal"}</div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-xs text-muted-foreground">
                    {formatCalendarMonthDay(deal.closeDate) ?? "—"}
                  </span>
                  <span className="font-medium">{deal.figure ? usd(deal.figure.amount) : "—"}</span>
                  {deal.id && (
                    <Link href={`/dashboard/transactions/${deal.id}`} className="text-xs text-primary hover:underline">
                      View
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {payoutRows.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant="outline" className="text-xs">{plainLabel(STATUS_LABEL, payoutRows[0].status)}</Badge>
            <span>
              {payoutRows.length} commission record{payoutRows.length === 1 ? "" : "s"} awaiting payout
              {payoutTotal > 0 ? ` · your share ${usd(payoutTotal)}` : ""}
            </span>
          </div>
        )}

        {topCategories.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {topCategories.map(([category, amount]) => (
              <Badge key={category} variant="secondary" className="text-xs">
                {category}: {usd(amount)}
              </Badge>
            ))}
          </div>
        )}

        {soonestClose && soonestDays !== null && (
          <div className="p-3 bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900 rounded-lg">
            <p className="text-sm text-blue-800 dark:text-blue-200">
              Soonest expected closing: {soonestClose.address ?? "a deal in escrow"} · {formatCalendarMonthDay(soonestClose.closeDate)} · {soonestDays === 0 ? "today" : soonestDays < 0 ? `${-soonestDays} ${soonestDays === -1 ? "day" : "days"} past that date` : `${soonestDays} ${soonestDays === 1 ? "day" : "days"}`}
              {soonestClose.figure ? ` · est. ${usd(soonestClose.figure.amount)}` : ""}
            </p>
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-2">
          <Link href="/dashboard/financials/agent">
            <Button variant="outline" size="sm">Open Full Financials</Button>
          </Link>
          <Link href="/dashboard/financials/expenses">
            <Button variant="outline" size="sm">Track Expense</Button>
          </Link>
        </div>
      </CardContent>
    </Card>
  )
}
