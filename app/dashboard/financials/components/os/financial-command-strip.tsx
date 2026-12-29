"use client"

import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  AlertTriangle,
  TrendingUp,
  ChevronRight,
  Clock,
  CheckCircle2,
} from "lucide-react"
import Link from "next/link"
import { priorityLabel } from "@/lib/kernel/priority-rank"

export type FinancialPriority = {
  id: string
  title: string
  description: string
  urgency: "critical" | "high" | "medium" | "low"
  metric?: string
  metricLabel?: string
  ctaLabel: string
  ctaHref?: string
  ctaAction?: () => void
}

interface FinancialCommandStripProps {
  priority: FinancialPriority | null
  periodSummary?: {
    mtdRevenue?: number
    ytdRevenue?: number
    pendingCommissions?: number
    expensesMTD?: number
    /** What `mtdRevenue` IS on this screen (wave 159 round QZ, lane TC): the brokerage passes its company dollar, which a
     *  bare "MTD Revenue" label read as gross revenue beside a GCI tile showing a different number. Default "MTD Revenue". */
    mtdLabel?: string
    /** What `pendingCommissions` is (the brokerage: commission still owed to its agents). Default "Pending". */
    pendingLabel?: string
  }
  role: "agent" | "team_lead" | "broker" | "admin"
}

export function FinancialCommandStrip({
  priority,
  periodSummary,
  role,
}: FinancialCommandStripProps) {
  const urgencyColors = {
    critical: "bg-red-50 border-red-200 text-red-800",
    high: "bg-amber-50 border-amber-200 text-amber-800",
    medium: "bg-blue-50 border-blue-200 text-blue-800",
    low: "bg-green-50 border-green-200 text-green-800",
  }

  const urgencyIcons = {
    critical: <AlertTriangle className="h-5 w-5 text-red-600" />,
    high: <Clock className="h-5 w-5 text-amber-600" />,
    medium: <TrendingUp className="h-5 w-5 text-blue-600" />,
    low: <CheckCircle2 className="h-5 w-5 text-green-600" />,
  }

  // A figure the caller did not supply is unknown, not zero (wave 159 QZ, lane FG): "—", never an invented "$0".
  const formatCurrency = (val?: number) =>
    val != null
      ? new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: "USD",
          maximumFractionDigits: 0,
        }).format(val)
      : "—"

  return (
    <Card className="border-2 border-violet-200 bg-gradient-to-r from-violet-50 to-white">
      <CardContent className="p-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          {/* Priority Alert Section */}
          {/* At 390 the title, the description and "See it" shared one row: the title truncated to "1 item to re…" and the
              description clamped at "Nothing…" (wave 159 round QZ, lane SC). Below 640px the action now wraps to its own row
              under the text, and neither the title nor the description is cut. */}
          {priority ? (
            <div className="flex flex-wrap sm:flex-nowrap items-start gap-3 flex-1" data-priority-row>
              <div
                className={`p-2 rounded-lg border ${urgencyColors[priority.urgency]}`}
              >
                {urgencyIcons[priority.urgency]}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <h3 className="font-semibold text-foreground break-words">
                    {priority.title}
                  </h3>
                  {/* The rung in words, and only when it asks for more than a look (wave 159 round QZ, lane XD): a bare
                      "medium" chip beside "1 item to review" said nothing the title had not. */}
                  {(priority.urgency === "critical" || priority.urgency === "high") && (
                    <Badge
                      variant="outline"
                      className={`text-xs ${priority.urgency === "critical" ? "border-red-300 text-red-700" : "border-amber-300 text-amber-700"}`}
                      data-urgency={priority.urgency}
                    >
                      {priorityLabel(priority.urgency)}
                    </Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">
                  {priority.description}
                </p>
                {priority.metric && (
                  <div className="mt-1">
                    <span className="text-lg font-bold text-violet-700">
                      {priority.metric}
                    </span>
                    {priority.metricLabel && (
                      <span className="text-xs text-muted-foreground ml-1">
                        {priority.metricLabel}
                      </span>
                    )}
                  </div>
                )}
              </div>
              {priority.ctaHref ? (
                <div className="w-full sm:w-auto shrink-0 pl-12 sm:pl-0">
                  <Link href={priority.ctaHref}>
                    <Button size="sm" className="bg-violet-600 hover:bg-violet-700 whitespace-nowrap">
                      {priority.ctaLabel}
                      <ChevronRight className="h-4 w-4 ml-1" />
                    </Button>
                  </Link>
                </div>
              ) : priority.ctaAction ? (
                <div className="w-full sm:w-auto shrink-0 pl-12 sm:pl-0">
                  <Button
                    size="sm"
                    onClick={priority.ctaAction}
                    className="bg-violet-600 hover:bg-violet-700 whitespace-nowrap"
                  >
                    {priority.ctaLabel}
                    <ChevronRight className="h-4 w-4 ml-1" />
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex items-center gap-3 flex-1">
              <div className="p-2 rounded-lg border bg-green-50 border-green-200">
                <CheckCircle2 className="h-5 w-5 text-green-600" />
              </div>
              <div>
                <h3 className="font-semibold text-foreground">
                  Financials On Track
                </h3>
                <p className="text-sm text-muted-foreground">
                  No urgent financial items requiring attention
                </p>
              </div>
            </div>
          )}

          {/* Period Summary Metrics */}
          {periodSummary && (
            <div className="flex items-center gap-4 border-l pl-4 border-violet-200">
              <div className="text-center">
                <p className="text-xs text-muted-foreground">{periodSummary.mtdLabel ?? "MTD Revenue"}</p>
                <p className="text-sm font-semibold text-green-700">
                  {formatCurrency(periodSummary.mtdRevenue)}
                </p>
              </div>
              {role !== "agent" && (
                <div className="text-center">
                  <p className="text-xs text-muted-foreground">{periodSummary.pendingLabel ?? "Pending"}</p>
                  <p className="text-sm font-semibold text-amber-700">
                    {formatCurrency(periodSummary.pendingCommissions)}
                  </p>
                </div>
              )}
              <div className="text-center">
                <p className="text-xs text-muted-foreground">Expenses MTD</p>
                <p className="text-sm font-semibold text-red-600">
                  {formatCurrency(periodSummary.expensesMTD)}
                </p>
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
