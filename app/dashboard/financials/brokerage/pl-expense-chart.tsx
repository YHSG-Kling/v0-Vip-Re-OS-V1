"use client"

import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts"
import { usd } from "@/lib/format/money"
import { useEngagedTooltip } from "./pl-trend-chart"

/**
 * "WHERE THE MONTH'S MONEY WENT" — the month's GCI, split into what went where (wave 159 round QZ, lane TC).
 *
 * The ring was drawn from agent payouts and logged expenses ONLY, so with no expense logged it was one slice — "Agent Splits
 * 100%" — on a month where the brokerage kept a company dollar: it said the agents took everything. The ring now starts from
 * the month's GCI: agent payouts, each logged expense bucket, and what is LEFT (the company dollar before expenses while none
 * are logged; after them once they are). Spending past the GCI is said in words, never drawn as a negative slice. Its labels
 * are a list under the ring with amounts and shares — the in-ring labels overlapped and cut at 390.
 */
export interface MoneyWentSlice { name: string; value: number; pct: number; color: string }

const COLORS = { payouts: "#3b82f6", kept: "#16a34a", Technology: "#8b5cf6", Marketing: "#f59e0b", Office: "#0ea5e9", "Operating expenses": "#6b7280" } as Record<string, string>

/** PURE — the slices of the month's GCI. `expenses` are the LOGGED buckets only (null = not logged, never $0). */
/** @proofSeam scripts/wave159-tc-guard.ts drives it on fixture expenses; production caller: PLExpenseChart (this file). */
export function moneyWentSlices(input: {
  gci: number
  agentPayouts: number
  expenses: Array<{ label: string; value: number | null }>
}): { slices: MoneyWentSlice[]; spentPastGci: number | null; expensesLogged: boolean } {
  const gci = Math.max(0, Number(input.gci) || 0)
  const payouts = Math.max(0, Number(input.agentPayouts) || 0)
  const logged = input.expenses.filter((e) => e.value != null)
  const expensesLogged = logged.length > 0
  const parts: Array<{ name: string; value: number; color: string }> = [{ name: "Agent payouts", value: payouts, color: COLORS.payouts }]
  for (const e of logged) parts.push({ name: e.label, value: Math.max(0, Number(e.value) || 0), color: COLORS[e.label] ?? "#6b7280" })
  const out = parts.reduce((s, p) => s + p.value, 0)
  const left = gci - out
  if (left > 0) parts.push({ name: expensesLogged ? "Kept after expenses" : "Company dollar (before expenses)", value: left, color: COLORS.kept })
  const base = Math.max(gci, out)
  const slices = parts.filter((p) => p.value > 0).map((p) => ({ ...p, pct: base > 0 ? (p.value / base) * 100 : 0 }))
  return { slices, spentPastGci: left < 0 ? -left : null, expensesLogged }
}

const pct = (n: number) => `${n >= 10 || n === 0 ? Math.round(n) : n.toFixed(1)}%`

export function PLExpenseChart({
  gci,
  agentPayouts,
  expenses,
}: {
  gci: number
  agentPayouts: number
  expenses: Array<{ label: string; value: number | null }>
}) {
  const { slices, spentPastGci, expensesLogged } = moneyWentSlices({ gci, agentPayouts, expenses })
  const engaged = useEngagedTooltip()

  if (slices.length === 0) {
    return <p className="text-sm text-muted-foreground">Nothing came in or went out this month yet.</p>
  }

  return (
    <div className="space-y-4" data-money-went>
      <div className="h-48" {...engaged.bind}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={slices} cx="50%" cy="50%" innerRadius={52} outerRadius={80} paddingAngle={slices.length > 1 ? 2 : 0} dataKey="value" isAnimationActive={false}>
              {slices.map((s) => (
                <Cell key={s.name} fill={s.color} />
              ))}
            </Pie>
            <Tooltip
              active={engaged.active}
              formatter={((value: number) => usd(value)) as any}
              contentStyle={{ backgroundColor: "hsl(var(--background))", border: "1px solid hsl(var(--border))", borderRadius: "8px" }}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="space-y-1.5 text-sm" data-money-went-legend>
        {slices.map((s) => (
          <li key={s.name} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} aria-hidden="true" />
              <span className="min-w-0">{s.name}</span>
            </span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {usd(s.value)} · {pct(s.pct)}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        {spentPastGci != null
          ? `Payouts and logged expenses ran ${usd(spentPastGci)} past this month's GCI.`
          : expensesLogged
            ? "Shares of this month's GCI, with the expenses logged so far."
            : "Shares of this month's GCI. No expenses are logged yet, so the company dollar is before expenses."}
      </p>
    </div>
  )
}
