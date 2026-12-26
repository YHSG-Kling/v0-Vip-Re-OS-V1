"use client"

import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts"
import { useState, type FocusEvent } from "react"
import { axisCompactDollars, usd } from "@/lib/format/money"

/**
 * A chart's tooltip shows only while the chart is ENGAGED — pointed at, touched, or holding keyboard focus — and never after
 * (wave 159 round QZ, lane TC). recharts 3 opens the tooltip on the first point when the chart wrapper takes focus
 * (state/keyboardEventsMiddleware.js focusAction) and has no blur handler, so once focus moved on, "Jan 26" and "Dec 26" stayed
 * open over the data for good. The brokerage books' three charts bind this; a disengaged chart forces `active={false}`, an
 * engaged one leaves recharts to decide (`undefined`).
 */
export function useEngagedTooltip(): {
  active: false | undefined
  bind: {
    onMouseEnter: () => void
    onMouseLeave: () => void
    onTouchStart: () => void
    onFocus: () => void
    onBlur: (e: FocusEvent<HTMLDivElement>) => void
  }
} {
  const [engaged, setEngaged] = useState(false)
  return {
    active: engaged ? undefined : false,
    bind: {
      onMouseEnter: () => setEngaged(true),
      onMouseLeave: () => setEngaged(false),
      onTouchStart: () => setEngaged(true),
      onFocus: () => setEngaged(true),
      onBlur: (e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEngaged(false) },
    },
  }
}

interface PLTrendChartProps {
  data: Array<{
    period_label: string
    gross_commission_income: number | null
    brokerage_net: number | null
    agent_splits_paid: number | null
  }>
}

const LEGEND: ReadonlyArray<{ label: string; color: string; line?: boolean }> = [
  { label: "GCI", color: "#3b82f6" },
  { label: "Agent payouts", color: "#f59e0b" },
  { label: "Company dollar", color: "#10b981", line: true },
]

export function PLTrendChart({ data }: PLTrendChartProps) {
  // `formatCurrency`/`formatTooltipCurrency` — same-body census, round 4
  // (2026-09-09, lane FC): DELETED, byte-identical to
  // lib/format/money.ts `axisCompactDollars` and `usd` (both imported above).
  const formatCurrency = axisCompactDollars
  const formatTooltipCurrency = usd
  const engaged = useEngagedTooltip()

  const chartData = data.map(item => ({
    period: item.period_label,
    gci: item.gross_commission_income || 0,
    brokerageNet: item.brokerage_net || 0,
    agentSplits: item.agent_splits_paid || 0,
  }))

  if (chartData.length === 0) {
    return (
      <div className="h-80 flex items-center justify-center text-muted-foreground">
        No trend data available
      </div>
    )
  }

  // The legend is a row of its own above the plot, not recharts' <Legend height={36}>: at 390 that fixed 36px could not hold
  // three wrapped labels, so "GCI" sat on the $60K grid line (wave 159 round QZ, lane SC). A flex row takes the height it needs.
  return (
    <div className="h-80 flex flex-col">
      <ul className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pb-2 text-xs text-muted-foreground" data-chart-legend>
        {LEGEND.map((l) => (
          <li key={l.label} className="flex items-center gap-1.5">
            <span className={l.line ? "h-0.5 w-4 rounded" : "h-2.5 w-2.5 rounded-sm"} style={{ backgroundColor: l.color }} aria-hidden />
            {l.label}
          </li>
        ))}
      </ul>
      <div className="min-h-0 flex-1" {...engaged.bind}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={chartData}>
          <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
          {/* EVERY MONTH LABELLED (wave 159 round QZ, lane XD). At 390 recharts dropped "Jan 26 … Dec 26" ticks that did not fit
              and kept four, so eight bars had no month under them. The axis shows each month's three letters (the card says
              "this year"; the tooltip still names the month and year), every tick, in a narrower axis gutter. */}
          <XAxis
            dataKey="period"
            interval={0}
            tickFormatter={(v: string) => String(v).split(" ")[0]}
            tick={{ fontSize: 11 }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            tickFormatter={formatCurrency}
            tick={{ fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={48}
          />
          <Tooltip
            active={engaged.active}
            formatter={((value: number, name: string) => [
              formatTooltipCurrency(value),
              name === "gci" ? "GCI" : name === "brokerageNet" ? "Company dollar" : "Agent payouts",
            ]) as any}
            contentStyle={{
              backgroundColor: "hsl(var(--background))",
              border: "1px solid hsl(var(--border))",
              borderRadius: "8px",
            }}
          />
          <Bar dataKey="gci" fill="#3b82f6" radius={[4, 4, 0, 0]} />
          <Bar dataKey="agentSplits" fill="#f59e0b" radius={[4, 4, 0, 0]} />
          <Line
            type="monotone"
            dataKey="brokerageNet"
            stroke="#10b981"
            strokeWidth={3}
            dot={{ fill: "#10b981", strokeWidth: 2, r: 4 }}
          />
        </ComposedChart>
      </ResponsiveContainer>
      </div>
    </div>
  )
}
