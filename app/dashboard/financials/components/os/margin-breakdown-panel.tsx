"use client"

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import {
  PieChart,
  TrendingUp,
  TrendingDown,
  DollarSign,
  Percent,
} from "lucide-react"
import { marginColorClass } from "@/lib/format/style"

interface MarginBreakdownItem {
  label: string
  value: number
  percentOfGross: number
  trend?: number // +/- percent change
}

interface MarginBreakdownPanelProps {
  grossIncome: number
  breakdown: MarginBreakdownItem[]
  netMargin: number
  netMarginTrend?: number
  bySource?: {
    source: string
    revenue: number
    margin: number
  }[]
  /** The last line's label. Optional by design: "Net Profit" for a caller whose deductions include operating
   *  expenses; the brokerage books page passes its own words because its deductions are the ledger's payouts and
   *  costs only, and its P&L card states net profit separately (wave 159 QZ, lane FQ5). */
  netLabel?: string
  /** The card's subtitle. Default "From gross to net"; the brokerage books say "before operating expenses" (lane TC). */
  description?: string
  /** The trend said in words, shown under the header in place of the bare `netMarginTrend` chip (lane TC). */
  netMarginTrendNote?: string | null
  /** What the `bySource` rows ARE, in words (wave 159 round QZ, lane XD). Optional: the default heading is "Margin by
   *  Source" with bare figures. The brokerage books pass offices whose dollar figure is GCI, so "Margin by Source" over an
   *  office's GCI read as a margin it was not; they name the heading and the two units. */
  bySourceLabels?: { title: string; revenue: string; margin: string }
}

export function MarginBreakdownPanel({
  grossIncome,
  breakdown,
  netMargin,
  netMarginTrend,
  bySource,
  netLabel = "Net Profit",
  description = "From gross to net",
  netMarginTrendNote,
  bySourceLabels,
}: MarginBreakdownPanelProps) {
  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0,
    }).format(val)

  const formatPercent = (val: number) => `${val.toFixed(1)}%`

  // `getMarginColor` — same-body census, round 4 (2026-09-09, lane FC):
  // DELETED, byte-identical to lib/format/style.ts `marginColorClass`
  // (imported above).
  const getMarginColor = marginColorClass

  const getTrendIcon = (trend?: number) => {
    if (trend === undefined) return null
    if (trend > 0) return <TrendingUp className="h-3 w-3 text-green-600" />
    if (trend < 0) return <TrendingDown className="h-3 w-3 text-red-600" />
    return null
  }

  // Calculate running total for waterfall
  let runningTotal = grossIncome
  const waterfallItems = breakdown.map((item) => {
    const result = {
      ...item,
      runningTotal: runningTotal - item.value,
    }
    runningTotal -= item.value
    return result
  })

  return (
    <Card className="border-emerald-200">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-emerald-100">
              <PieChart className="h-5 w-5 text-emerald-700" />
            </div>
            <div>
              <CardTitle className="text-base">Margin Breakdown</CardTitle>
              <CardDescription>{description}</CardDescription>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className={`text-xl font-bold ${getMarginColor(netMargin)}`}>
              {formatPercent(netMargin)}
            </span>
            {netMarginTrend !== undefined && netMarginTrendNote === undefined && (
              <Badge
                variant="outline"
                className={`text-xs flex items-center gap-1 ${
                  netMarginTrend >= 0
                    ? "border-green-200 text-green-700"
                    : "border-red-200 text-red-700"
                }`}
              >
                {getTrendIcon(netMarginTrend)}
                {netMarginTrend >= 0 ? "+" : ""}
                {formatPercent(netMarginTrend)}
              </Badge>
            )}
          </div>
        </div>
        {netMarginTrendNote && <p className="text-xs text-muted-foreground" data-margin-trend-note>{netMarginTrendNote}</p>}
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Waterfall Breakdown */}
        <div className="space-y-3">
          {/* Gross Income */}
          <div className="flex items-center justify-between p-3 rounded-lg bg-green-50 border border-green-200">
            <div className="flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-green-600" />
              <span className="font-medium text-green-800">Gross Income</span>
            </div>
            <span className="text-lg font-bold text-green-700">
              {formatCurrency(grossIncome)}
            </span>
          </div>

          {/* Deductions */}
          {waterfallItems.map((item, idx) => (
            <div
              key={item.label}
              className="flex items-center justify-between p-2 rounded-lg bg-muted/50 border-l-4 border-red-300"
            >
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">{item.label}</span>
                  <div className="flex items-center gap-2">
                    {/* A zero deduction is "$0", never "-$0" (wave 159 QZ, lane FQ5). */}
                    <span className={`text-sm ${item.value > 0 ? "text-red-600" : "text-muted-foreground"}`}>
                      {item.value > 0 ? `-${formatCurrency(item.value)}` : formatCurrency(item.value)}
                    </span>
                    {item.trend !== undefined && (
                      <Badge variant="outline" className="text-xs">
                        {getTrendIcon(item.trend)}
                        {item.trend > 0 ? "+" : ""}
                        {formatPercent(item.trend)}
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 mt-1">
                  <Progress
                    value={item.percentOfGross}
                    className="h-1.5 flex-1 [&>div]:bg-red-400"
                  />
                  <span className="text-xs text-muted-foreground w-12 text-right">
                    {formatPercent(item.percentOfGross)}
                  </span>
                </div>
              </div>
            </div>
          ))}

          {/* Net Profit */}
          <div className="flex items-center justify-between p-3 rounded-lg bg-violet-50 border border-violet-200">
            <div className="flex items-center gap-2">
              <Percent className="h-4 w-4 text-violet-600" />
              <span className="font-medium text-violet-800">{netLabel}</span>
            </div>
            <span className={`text-lg font-bold ${runningTotal >= 0 ? "text-violet-600" : "text-red-600"}`}>
              {formatCurrency(runningTotal)}
            </span>
          </div>
        </div>

        {/* Margin by Source */}
        {bySource && bySource.length > 0 && (
          <div>
            <h4 className="text-sm font-medium mb-2">{bySourceLabels?.title ?? "Margin by Source"}</h4>
            <div className="space-y-2">
              {bySource.slice(0, 4).map((source) => (
                <div
                  key={source.source}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 p-2 rounded-lg bg-muted/30"
                >
                  <span className="min-w-0 text-sm">{source.source}</span>
                  <div className="flex items-center gap-3">
                    <span className="text-sm text-muted-foreground tabular-nums">
                      {formatCurrency(source.revenue)}{bySourceLabels ? ` ${bySourceLabels.revenue}` : ""}
                    </span>
                    <Badge
                      variant="outline"
                      className={`text-xs ${
                        source.margin >= 30
                          ? "border-green-200 text-green-700"
                          : source.margin >= 20
                            ? "border-amber-200 text-amber-700"
                            : "border-red-200 text-red-700"
                      }`}
                    >
                      {formatPercent(source.margin)}{bySourceLabels ? ` ${bySourceLabels.margin}` : ""}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
