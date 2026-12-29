"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Card, CardContent, CardTitle } from "@/components/ui/card"
import { Sparkles, TrendingUp, TrendingDown, Minus, ArrowRight } from "lucide-react"
import { getSmarterThisWeek, type SmarterDigest, type SmarterMetric } from "@/app/actions/smarter-this-week"

/**
 * Compact widget that surfaces this week's AI-driven improvements.
 * Mounts on agent dashboard. Auto-loads on mount, light footprint.
 */
export function SmarterWidget() {
  const [digest, setDigest] = useState<SmarterDigest | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    getSmarterThisWeek()
      .then(setDigest)
      .finally(() => setLoading(false))
  }, [])

  if (loading) return null
  if (!digest || digest.metrics.length === 0) return null
  const shown = digest.metrics.slice(0, 3)

  // ONE COMPACT ROW, not a tinted card with a blank band (wave 159 round QZ pass 9, lane XA — the review, agent home: a large
  // purple card around one stat). Padded once (py-0 gap-0 on the card, p-3 inside); the title, the highlight, the tiles and
  // "See all" share one row from sm and wrap below it. The tiles keep lane R1's rule: as wide as the tiles the row HAS.
  return (
    <Card className="gap-0 py-0 border-purple-200 bg-purple-50/30" data-smarter-compact="">
      <CardContent className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex min-w-0 items-center gap-2 sm:w-56 sm:shrink-0">
          <Sparkles className="h-4 w-4 shrink-0 text-purple-600" aria-hidden="true" />
          <div className="min-w-0">
            <CardTitle className="text-sm">Smarter This Week</CardTitle>
            {digest.highlight && <p className="text-xs text-foreground">{digest.highlight}</p>}
          </div>
        </div>
        <div className={`grid min-w-0 flex-1 gap-2 ${shown.length >= 3 ? "grid-cols-2 sm:grid-cols-3" : shown.length === 2 ? "grid-cols-2" : ""}`.trim()} data-smarter-tiles={shown.length}>
          {shown.map((m) => (
            <MetricTile key={m.key} metric={m} />
          ))}
        </div>
        <Link href="/dashboard/insights/weekly" className="inline-flex min-h-touch shrink-0 items-center gap-1 self-start text-xs font-medium text-primary underline-offset-2 hover:underline sm:self-center">
          See all <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Link>
      </CardContent>
    </Card>
  )
}

function MetricTile({ metric }: { metric: SmarterMetric }) {
  const TrendIcon = metric.trend === "up" ? TrendingUp : metric.trend === "down" ? TrendingDown : Minus
  const trendColor =
    metric.trend === "up" ? "text-green-600" : metric.trend === "down" ? "text-red-600" : "text-gray-400"

  const formatted =
    metric.unit === "percent" ? `${metric.thisWeek.toFixed(0)}%` :
    metric.unit === "score" ? metric.thisWeek.toFixed(0) :
    String(metric.thisWeek)

  // A count that fell to ZERO says what that means in words, never "0 ↘ -100%" (wave 159 round QZ, lane FR-A — the review:
  // "Call coaching insights 0 ↘ -100%" carries no information).
  if (metric.unit === "count" && metric.thisWeek === 0) {
    return (
      <div className="bg-white/60 rounded p-2 border border-purple-100" data-smarter-zero="">
        <p className="text-xs text-muted-foreground line-clamp-1">{metric.label}</p>
        <p className="mt-0.5 text-sm text-foreground">{metric.insight || "None this week"}</p>
      </div>
    )
  }

  return (
    <div className="bg-white/60 rounded p-2 border border-purple-100">
      <p className="text-xs text-muted-foreground line-clamp-1">{metric.label}</p>
      <div className="flex items-baseline gap-2 mt-0.5">
        <span className="text-lg font-semibold">{formatted}</span>
        {/* No week to compare with is no trend: no arrow and no dash, and a count that started this week says so (wave 159 round
            QZ pass 6, lane TA — the review, agent home: "3" with a trend arrow and a dash). */}
        {metric.deltaPercent != null ? (
          <span className={`text-xs flex items-center gap-0.5 ${trendColor}`}>
            <TrendIcon className="h-3 w-3" aria-hidden="true" />
            {`${metric.deltaPercent > 0 ? "+" : ""}${metric.deltaPercent.toFixed(0)}%`}
          </span>
        ) : metric.priorWeek === 0 ? (
          <span className="text-xs text-muted-foreground" data-smarter-no-trend="">none last week</span>
        ) : null}
      </div>
    </div>
  )
}
