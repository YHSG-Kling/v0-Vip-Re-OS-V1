"use client"

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts"
import { axisCompactDollars, usd } from "@/lib/format/money"
import { monthTick } from "@/lib/finance/brokerage-books-figures"
import { useEngagedTooltip } from "./pl-trend-chart"

interface ForecastChartProps {
  data: Array<{
    forecast_month: string
    projected_revenue: number | null
    actual_revenue?: number | null
  }>
}

export function ForecastChart({ data }: ForecastChartProps) {
  // `formatCurrency`/`formatTooltipCurrency` — same-body census, round 4
  // (2026-09-09, lane FC): DELETED, byte-identical to
  // lib/format/money.ts `axisCompactDollars` and `usd` (both imported above).
  const formatCurrency = axisCompactDollars
  const formatTooltipCurrency = usd
  // The tooltip shows only while the chart is engaged — it stayed open on "Dec 26" after keyboard focus left (lane TC).
  const engaged = useEngagedTooltip()

  // A "YYYY-MM" key is a calendar month, not an instant: `new Date("2026-12")` is midnight UTC, which a viewer west of
  // Greenwich read as "Nov 26" (wave 159 QZ, lane FQ5). monthTick parses the month itself.
  const chartData = data.map(item => {
    const month = /^\d{4}-\d{2}$/.test(item.forecast_month)
      ? monthTick(item.forecast_month)
      : new Date(item.forecast_month).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" })
    return {
      month,
      projected: item.projected_revenue || 0,
      actual: item.actual_revenue || 0,
    }
  })

  if (chartData.length === 0) {
    return (
      <div className="h-64 flex items-center justify-center text-muted-foreground">
        No forecast data available
      </div>
    )
  }

  return (
    <div className="h-64" {...engaged.bind}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} barCategoryGap="20%">
          <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
          <XAxis
            dataKey="month"
            tick={{ fontSize: 12 }}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            tickFormatter={formatCurrency}
            tick={{ fontSize: 12 }}
            tickLine={false}
            axisLine={false}
          />
          {/* Recharts hands the formatter each series' NAME ("Projected" / "Closed"), not its dataKey — the old test against
              "projected" never matched, so both rows read "Actual" (wave 159 QZ, lane FQ5). The name is printed as given. */}
          <Tooltip
            active={engaged.active}
            formatter={((value: number, name: string) => [
              formatTooltipCurrency(value),
              name,
            ]) as any}
            contentStyle={{
              backgroundColor: "hsl(var(--background))",
              border: "1px solid hsl(var(--border))",
              borderRadius: "8px",
            }}
          />
          <Legend verticalAlign="top" height={36} />
          <Bar
            dataKey="projected"
            name="Projected"
            fill="#94a3b8"
            radius={[4, 4, 0, 0]}
          />
          <Bar
            dataKey="actual"
            name="Closed"
            fill="#3b82f6"
            radius={[4, 4, 0, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
