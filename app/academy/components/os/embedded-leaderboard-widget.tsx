"use client"

import { useState, useEffect } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Trophy, Loader2, ArrowRight } from "lucide-react"
import Link from "next/link"
import { getLeaderboardWidget } from "@/app/actions/gamification"

interface EmbeddedLeaderboardWidgetProps {
  agentId: string
}

export function EmbeddedLeaderboardWidget({ agentId }: EmbeddedLeaderboardWidgetProps) {
  const [widgetData, setWidgetData] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    loadWidget()
  }, [agentId])

  async function loadWidget() {
    setLoading(true)
    try {
      const data = await getLeaderboardWidget({ agentId })
      setWidgetData(data)
    } catch (error) {
      console.error("Error loading leaderboard widget:", error)
    } finally {
      setLoading(false)
    }
  }

  // ONE ROW, NOT A COLUMN (wave 159 round QZ, lane FQ6). This card sat alone in a right-hand column at 1440 — a 280 px card
  // saying "Rankings load as activity is logged" over ~1,200 px of blank column. It is now a single row under the hero: the
  // viewer's place, the leader, and the link to the full board; with no ranking yet it says what a ranking counts.
  const name = (r: any) => `${r?.agents?.users?.first_name || ""} ${r?.agents?.users?.last_name || ""}`.trim() || "Agent"
  // ONE UNIT IN THE ROW (lane SA): the row is this month's board, so the leader's points are the month's metric_value — the same
  // unit as "#N this month · X pts" beside it — never the all-time gamification_points the tier is read from.
  const pts = (r: any) => Number(r?.metric_value ?? 0)
  const rankings: any[] = widgetData?.rankings ?? []
  const leader = rankings[0]
  const mine = widgetData?.current_agent ?? null

  return (
    <Card className="gap-0 py-0" data-academy-ranking="">
      <CardContent className="flex flex-col gap-2 p-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="flex items-center gap-2 font-semibold">
            <Trophy className="h-4 w-4 shrink-0 text-amber-600" />
            Your ranking
          </span>
          {loading ? (
            <span className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </span>
          ) : widgetData?.unavailable ? (
            <span className="text-muted-foreground" role="status">We couldn&apos;t load the board just now — open the full leaderboard to try again.</span>
          ) : rankings.length > 0 ? (
            <>
              <span>{mine && mine.rank > 0 ? `#${mine.rank} this month · ${(mine.points || 0).toLocaleString()} pts` : "Not on this month's board yet"}</span>
              {leader && (
                <span className="text-muted-foreground">
                  Leader: {name(leader)} · {pts(leader).toLocaleString()} pts
                </span>
              )}
              {/* No tier chip here: the tier is the all-time ladder, said once in the hero above (academy-command-strip.tsx); beside
                  "#2 this month · 170 pts" an all-time "Unranked" read as a contradiction (the review, Academy). */}
            </>
          ) : (
            <span className="text-muted-foreground">No ranking yet this month — the board ranks the points agents earn this month.</span>
          )}
        </div>
        <Link href="/dashboard/motivation" className="flex shrink-0 items-center gap-1 text-primary hover:underline">
          Full Leaderboard
          <ArrowRight className="h-3 w-3" />
        </Link>
      </CardContent>
    </Card>
  )
}
