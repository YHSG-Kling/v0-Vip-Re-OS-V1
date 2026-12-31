import { documentOpenHref } from "@/lib/storage/signed-doc-url"
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Receipt, ArrowLeft, TrendingDown } from 'lucide-react'
import Link from 'next/link'
import { ExportCSVButton } from '@/app/components/features/financial/ExportCSVButton'
import { ExpenseIntelligencePanel } from '@/app/dashboard/financials/components/os/expense-intelligence-panel'
import { FinancialActionStack, type FinancialAction } from '@/app/dashboard/financials/components/os/financial-action-stack'



import { AddExpenseDialog } from './components/add-expense-dialog'
import { DeleteExpenseButton } from './components/delete-expense-button'
import { ScanReceiptButton } from './components/scan-receipt-button'
import { listReceiptReviewQueue } from "@/app/actions/financials"

// TOMBSTONE: app/dashboard/financials/expenses/components/receipt-review-queue.tsx merged here (its one importer); this file is the survivor.
// RECEIPTS WAITING FOR REVIEW (wave 152, lane 152D) — server component. The caller's own uploads, or every receipt in
// the account for an admin who keeps the books (lib/documents/receipt-intake.ts listReceiptReviews). A refused read is
// said, never rendered as "nothing waiting".

async function ReceiptReviewQueue() {
  const result = await listReceiptReviewQueue()
  if (!result.ok) {
    return (
      <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
        {result.error} Receipts you scanned are saved; nothing has been recorded from them.
      </div>
    )
  }
  if (result.rows.length === 0) return null
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Receipts waiting for review ({result.rows.length})</CardTitle>
        <CardDescription>These were read for you but are not on your books until someone confirms them.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {result.rows.map((r) => (
          <Link key={r.documentId} href={`/dashboard/financials/expenses/receipts/${r.documentId}`} className="flex items-center justify-between rounded border p-2 text-sm hover:bg-muted/50">
            <span className="truncate">{r.summary ?? r.fileName ?? "Scanned receipt"}</span>
            <span className="flex items-center gap-2 shrink-0">
              <Badge variant="outline" className="text-xs">{r.kindLabel}</Badge>
              <span className="text-xs text-muted-foreground">{r.createdAt ? new Date(r.createdAt).toLocaleDateString("en-US") : ""}</span>
            </span>
          </Link>
        ))}
      </CardContent>
    </Card>
  )
}


export const dynamic = 'force-dynamic'

export default async function ExpensesPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const currentYear = new Date().getFullYear()
  const currentMonth = new Date().getMonth() + 1

  // pass 11: business_expenses.agent_id FKs agents(id), not users(id) — the
  // old user.id filter returned zero for every agent. Resolve the agents.id.
  const { resolveAgentId } = await import("@/lib/kernel/agent-identity")
  // NOT `?? user.id` (m353) — same self-cancelling shape as the comment above:
  // it says the user.id filter "returned zero for every agent", then restores it.
  const expenseAgentId = await resolveAgentId(supabase as any, user.id)
  if (!expenseAgentId) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        Finishing your account setup — refresh in a moment to view your expenses.
      </div>
    )
  }
  // KEEP-ONE (§1, lane E6 2026-08-28): the table read goes through
  // app/actions/agents.ts:getAgentExpenses — the survivor the dashboard-data
  // lane recorded for the `expenses` type (lib/dashboard/data-survivors.ts),
  // already sitting next to getExpenseSummary below. It re-derives the caller
  // from the session (requireAgentLedgerAccess), pins the tenant, and reports a
  // refused read instead of the dropped-error empty table this replaces.
  const { getAgentExpenses } = await import("@/app/actions/agents")
  const expensesResult = await getAgentExpenses(expenseAgentId, currentYear, { limit: 100 })
  const expensesError = expensesResult.ok ? null : (expensesResult.error ?? "Could not read your expenses.")

  const expenseData = expensesResult.expenses || []
  const mtdExpenses = expenseData.filter((e: any) => {
    const expenseMonth = new Date(e.expense_date).getMonth() + 1
    return expenseMonth === currentMonth
  }).reduce((sum: number, e: any) => sum + (e.amount || 0), 0)

  // The category breakdown and the YTD total come from getExpenseSummary, which
  // aggregates EVERY row in the tax year. They used to be computed inline from
  // the same `.limit(100)` page this table renders — so an agent past a hundred
  // receipts was shown a chart that silently omitted the rest of their year, a
  // category count that was wrong, and a "total YTD" that was really "total of
  // the hundred most recent". It also reports a refused read instead of folding
  // it into a zero.
  const { getExpenseSummary } = await import("@/app/actions/agents")
  const summaryResult = await getExpenseSummary(expenseAgentId, currentYear)
  const byCategory = summaryResult.summary
  const totalExpenses = summaryResult.total
  const summaryError = summaryResult.ok ? null : (summaryResult.error ?? "Could not read your expense totals.")
  const truncatedTable = expenseData.length >= 100

  // Build action stack
  const expenseActions: FinancialAction[] = [
    {
      id: "add-expense",
      title: "Log New Expense",
      description: "Track business expenses for tax deductions",
      priority: "high",
      type: "expense",
    },
    {
      id: "review-deductions",
      title: "Review Tax Deductions",
      description: `${totalExpenses > 0 ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(totalExpenses) : "$0"} in deductions this year`,
      priority: "medium",
      type: "report",
      value: totalExpenses,
      href: "/dashboard/financials/agent",
    },
  ]

  if (mtdExpenses > 500) {
    expenseActions.unshift({
      id: "high-mtd-expenses",
      title: "MTD Expenses Above Typical",
      description: `${new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(mtdExpenses)} this month - review spending`,
      priority: "medium",
      type: "budget",
      value: mtdExpenses,
    })
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link href="/dashboard/financials/agent"><Button variant="ghost" size="sm"><ArrowLeft className="w-4 h-4" /></Button></Link>
          <div>
            <h1 className="text-3xl font-bold flex items-center gap-2">
              <Receipt className="w-7 h-7 text-orange-600" />
              Business Expenses — {currentYear}
            </h1>
            <p className="text-muted-foreground">Track and categorize your business expenses for tax purposes</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {/* pass 12: both take agents.id — the CSV export filters
              business_expenses.agent_id and the dialog's kernel write is
              permission-gated on ctx.agentId; raw user.id broke both. */}
          <ExportCSVButton agentId={expenseAgentId} type="expenses" />
          <ScanReceiptButton />
          <AddExpenseDialog agentId={expenseAgentId} />
        </div>
      </div>

      {/* Receipts read by the AI and waiting for a person (wave 152, lane 152D). Nothing in this list is on the books yet. */}
      <ReceiptReviewQueue />

      {/* KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Total YTD</p>
            <p className="text-2xl font-bold text-orange-600 mt-1">{new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(totalExpenses)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">MTD</p>
            <p className="text-2xl font-bold text-yellow-700 mt-1">{new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(mtdExpenses)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Total Records</p>
            <p className="text-2xl font-bold text-blue-600 mt-1">{summaryResult.count}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Categories</p>
            <p className="text-2xl font-bold text-purple-600 mt-1">{Object.keys(byCategory).length}</p>
          </CardContent>
        </Card>
      </div>

      {/* An unread total must say so rather than render as $0 spent. */}
      {summaryError && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          Your year-to-date totals could not be read: {summaryError}. The figures above and the
          category breakdown below are not complete.
        </div>
      )}

      {/* Same rule for the table itself — a refused read is not an empty year. */}
      {expensesError && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          Your expense records could not be read: {expensesError}. The table below is not complete.
        </div>
      )}

      {/* Expense Intelligence Panel */}
      {(() => { const Panel = ExpenseIntelligencePanel as any; return <Panel expenses={expenseData} userId={user.id} /> })()}

      {/* Category Breakdown */}
      {Object.keys(byCategory).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingDown className="w-5 h-5 text-orange-600" />
              Expenses by Category
            </CardTitle>
            <CardDescription>
              YTD breakdown showing where you&apos;re spending — every expense in {currentYear},
              not just the most recent page.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {Object.entries(byCategory)
                .sort(([, a], [, b]) => b.total - a.total)
                .map(([cat, data]) => (
                  <div key={cat} className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium">{cat}</span>
                      <div className="text-right">
                        <p className="text-sm font-semibold text-orange-700">{new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(data.total)}</p>
                        <p className="text-xs text-muted-foreground">{data.count} transaction{data.count !== 1 ? 's' : ''}</p>
                      </div>
                    </div>
                    <div className="w-full bg-muted rounded-full h-2">
                      <div
                        className="bg-orange-500 h-2 rounded-full"
                        style={{ width: `${(data.total / totalExpenses) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Expense Records */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Receipt className="w-5 h-5 text-orange-600" />
            All Expense Records
          </CardTitle>
          <CardDescription>
            Sorted by date (newest first)
            {truncatedTable
              ? ` — showing the 100 most recent of ${summaryResult.count}; the totals above cover all of them.`
              : ""}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {expenseData.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Receipt className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p>No expenses recorded for {currentYear}</p>
              <p className="text-xs mt-2">Start tracking your business expenses to see them here</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b">
                  <tr>
                    <th className="text-left py-2 px-2 font-semibold">Date</th>
                    <th className="text-left py-2 px-2 font-semibold">Description</th>
                    <th className="text-left py-2 px-2 font-semibold">Category</th>
                    <th className="text-right py-2 px-2 font-semibold">Amount</th>
                    <th className="text-center py-2 px-2 font-semibold">Receipt</th>
                    <th className="w-10 py-2 px-2"><span className="sr-only">Delete</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {expenseData.map((e: any) => (
                    <tr key={e.id} className="hover:bg-muted/50">
                      <td className="py-3 px-2 text-muted-foreground">{new Date(e.expense_date ?? e.date).toLocaleDateString()}</td>
                      <td className="py-3 px-2">{e.description || 'Business Expense'}</td>
                      <td className="py-3 px-2">
                        <Badge variant="outline" className="text-xs">{e.category}</Badge>
                      </td>
                      <td className="py-3 px-2 text-right font-semibold text-orange-700">{new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(e.amount || 0)}</td>
                      <td className="py-3 px-2 text-center">
                        {e.receipt_url ? (
                          <a href={documentOpenHref(e.receipt_url) ?? undefined} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline text-xs">View</a>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                      {/* deleteExpense was unreachable before this: a wrong or
                          duplicated receipt could not be removed, and kept
                          inflating the YTD deduction total above. */}
                      <td className="py-3 px-2 text-right">
                        <DeleteExpenseButton
                          expenseId={e.id}
                          description={e.description || 'Business Expense'}
                          amount={e.amount || 0}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Action Stack */}
      <FinancialActionStack actions={expenseActions} />
    </div>
  )
}
