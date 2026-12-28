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
  const closingIn = (d: number) => (d === 0 ? "closes today" : d < 0 ? `${-d} ${d === -1 ? "day" : "days"} past that date` : `in ${d} ${d === 1 ? "day" : "days"}`)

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
        {/* ONE place for each figure (wave 159 round QZ pass 9, lane XA — the review, agent home: $13,380 was printed six times).
            TOMBSTONE: the "Pending Commission" and "YTD Gross Income" tiles that opened this card are gone — the operating radar
            above prints the same two figures from the same fold, with the same "—" and reason when nothing is recorded
            (app/dashboard/agent/components/agent-operating-radar.tsx, "Pending Commission" and "YTD Gross"). "Net Pipeline Value"
            is pending commission less this month's expenses, so with no expense it was the pending figure a third time; it is drawn
            only when an expense makes it a different number. The partial-count caveats stay here, on the line below. */}
        <div className={`grid gap-3 ${monthExpenseTotal > 0 && netPipelineValue != null ? "grid-cols-2" : "grid-cols-1"}`} data-bi-tiles="">
          <div className="p-3 bg-muted/50 rounded-lg min-w-0">
            <p className="text-xs text-muted-foreground">Month Expenses</p>
            <p className={`text-lg font-bold ${monthExpenseTotal > 500 ? "text-amber-700" : ""}`}>{usd(monthExpenseTotal)}</p>
          </div>
          {monthExpenseTotal > 0 && netPipelineValue != null && (
            <div className="p-3 bg-muted/50 rounded-lg min-w-0">
              <p className="text-xs text-muted-foreground">Net Pipeline Value</p>
              <p className={`text-lg font-bold flex items-center gap-1 ${netPipelineValue >= 0 ? "text-green-700" : "text-red-600"}`}>
                {netPipelineValue >= 0 ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
                {usd(netPipelineValue)}
              </p>
              <p className="text-xs text-muted-foreground">Pending commission less this month&apos;s expenses</p>
            </div>
          )}
        </div>
        {(ytdGCI != null && ytdNote && ytdGCI > 0) || (pendingGCI != null && pendingNote && pendingGCI > 0) ? (
          <p className="text-xs text-muted-foreground">{[ytdGCI != null && ytdGCI > 0 ? ytdNote : null, pendingGCI != null && pendingGCI > 0 ? pendingNote : null].filter(Boolean).join(" ")}</p>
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
              /* Below 640px the address has its own wrapping line and the date, countdown, amount and View sit under it: the one
                 row cut "157 Tidewater Drive" to "157 Tide…" on a phone, the line that says which deal the money is (wave 159
                 round QZ pass 12, lane AC). From 640px it is one row again. */
              <div key={deal.id ?? idx} className="flex flex-col gap-y-0.5 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-x-2" data-escrow-row="">
                <div className="min-w-0 break-words sm:flex-1 sm:truncate" data-escrow-address="">{deal.address || "Deal"}</div>
                <div className="flex flex-wrap items-center gap-x-2 sm:shrink-0 sm:flex-nowrap">
                  <span className="text-xs text-muted-foreground">
                    {formatCalendarMonthDay(deal.closeDate) ?? "—"}
                    {deal === soonestClose && soonestDays !== null ? ` · ${closingIn(soonestDays)}` : ""}
                  </span>
                  <span className="font-medium">{deal.figure ? usd(deal.figure.amount) : "—"}</span>
                  {deal.id && (
                    <Link href={`/dashboard/transactions/${deal.id}`} className="inline-flex min-h-touch items-center px-1 text-xs text-primary hover:underline">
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

        {/* TOMBSTONE (lane XA): the blue "Soonest expected closing: <address> · <date> · <n> days · est. <figure>" box repeated the
            first escrow row above word for word but the day count; that count now sits on the row itself (closingIn). */}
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
