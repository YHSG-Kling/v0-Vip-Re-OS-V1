"use client"

import Link from "next/link"
import { plainLabel, STATUS_LABEL } from "@/app/components/layout/plain-label"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Activity, FileText } from "lucide-react"
import { HealthScoreRing } from "@/app/components/shared/HealthScoreRing"

interface Transaction {
  id: string
  deal_name: string
  property_address: string
  property_state: string | null
  stage: string
  close_date: string | null
  health_score: number | null
  contact: { id: string; first_name: string; last_name: string } | null
}

interface AgentDealIntelligenceProps {
  transactions: Transaction[]
  loading: boolean
}

export function AgentDealIntelligence({ transactions, loading }: AgentDealIntelligenceProps) {
  // Lowest health first; an UNSCORED deal sorts after the scored ones and reads "Unknown" — it used to be drawn as a score of 0
  // ("Critical") (wave 159 round QZ, fix lane FQ1: one reading of the score, lib/transactions/transaction-status.ts dealHealthBand).
  const sortedTransactions = [...transactions].sort((a, b) => {
    const scoreA = a.health_score ?? Number.POSITIVE_INFINITY
    const scoreB = b.health_score ?? Number.POSITIVE_INFINITY
    return scoreA - scoreB
  })

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-5 w-5" />
            Deal Intelligence
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-16 bg-muted rounded animate-pulse" />
          ))}
        </CardContent>
      </Card>
    )
  }

  if (transactions.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-5 w-5" />
            Deal Intelligence
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center py-8">
            <FileText className="h-10 w-10 text-muted-foreground mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">No active transactions</p>
          </div>
        </CardContent>
      </Card>
    )
  }

  const formatCloseDate = (dateStr: string | null) => {
    if (!dateStr) return null
    const date = new Date(dateStr)
    const now = new Date()
    const diffDays = Math.ceil((date.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
    const formatted = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    return { formatted, isUrgent: diffDays < 30 && diffDays > 0 }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Activity className="h-5 w-5" />
          Deal Intelligence
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-0">
        {sortedTransactions.map((tx, idx) => {
          const closeInfo = formatCloseDate(tx.close_date)
          return (
            // WAVE 159 (lane FB): at 360/390 px the three parts shared one row, the status badge was drawn over the client's name
            // and the address vanished. Below `sm` the row stacks (address and badges, then client and date, then health); the
            // address and name truncate inside min-w-0 boxes instead of pushing the row wider than the card.
            <div
              key={tx.id}
              className={`flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between ${idx < sortedTransactions.length - 1 ? 'border-b' : ''}`}
            >
              {/* LEFT */}
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <p className="min-w-0 max-w-full truncate text-sm font-medium sm:max-w-[200px]">{tx.property_address}</p>
                {tx.property_state && (
                  <Badge variant="outline" className="text-xs shrink-0">{tx.property_state}</Badge>
                )}
                <Badge variant="secondary" className="text-xs shrink-0">{plainLabel(STATUS_LABEL, tx.stage)}</Badge>
              </div>

              {/* CENTER */}
              <div className="min-w-0 sm:min-w-[120px] sm:px-4 sm:text-center">
                <p className="truncate text-xs text-muted-foreground">
                  {tx.contact ? `${tx.contact.first_name} ${tx.contact.last_name}` : '—'}
                </p>
                {closeInfo && (
                  <p className={`text-xs ${closeInfo.isUrgent ? 'text-amber-700 font-medium' : 'text-muted-foreground'}`}>
                    {closeInfo.isUrgent ? 'Closes ' : ''}{closeInfo.formatted}
                  </p>
                )}
              </div>

              {/* RIGHT */}
              <div className="flex shrink-0 items-center gap-3">
                <HealthScoreRing score={tx.health_score ?? null} size="sm" showLabel />
                <Link href={`/dashboard/transactions/${tx.id}`} className="inline-flex min-h-touch items-center px-1 text-xs text-primary hover:underline">
                  Open Deal
                </Link>
              </div>
            </div>
          )
        })}

        <div className="pt-3">
          <Link href="/dashboard/transactions" className="text-sm text-primary hover:underline">
            View All Transactions →
          </Link>
        </div>
      </CardContent>
    </Card>
  )
}
