"use client"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { pluralize } from "@/lib/utils"
import {
  Brain,
  AlertTriangle,
  Filter,
  RefreshCw,
} from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

interface IntelligenceCommandStripProps {
  /** null = not enough data to score yet (or this seat has no agent book) — said in words, never a default 50/100. */
  trustCapitalScore: number | null
  activePatternCount: number
  onRefresh?: () => void
  onFilterChange?: (filter: string) => void
  currentFilter?: string
  /** Does this seat have an agent book? Optional, default true. False (an owner with no agents row): trust is scored per
   *  agent, so the line says that instead of "not enough data yet", which promised a score this seat never gets (lane XD). */
  agentBook?: boolean
}

export function IntelligenceCommandStrip({
  trustCapitalScore,
  activePatternCount,
  onRefresh,
  onFilterChange,
  currentFilter = "all",
  agentBook = true,
}: IntelligenceCommandStripProps) {
  const filterOptions = [
    { value: "all", label: "All Insights" },
    { value: "high_priority", label: "High Priority" },
    { value: "buyer", label: "Buyer Patterns" },
    { value: "seller", label: "Seller Patterns" },
    { value: "team", label: "Team Metrics" },
  ]

  return (
    <div className="flex flex-col gap-4 rounded-lg border bg-card p-4">
      {/* <640 px the header STACKS — title full width, the trust line below it, then the actions — so nothing squeezes
          into a column or runs over the card's edge (wave 159 QZ, lane R5). */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
            <Brain className="h-5 w-5 text-primary" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold">Intelligence</h1>
            <p className="text-sm text-muted-foreground" data-trust-capital={trustCapitalScore ?? "none"}>
              {/* "Client trust" — plain words for "Trust capital" (wave 159 round QZ, lane XD). */}
              Client trust:{" "}
              <span className="font-medium text-foreground">
                {trustCapitalScore !== null ? `${trustCapitalScore}/100` : agentBook ? "not enough data yet" : "scored per agent, on each agent's own book"}
              </span>
              {" · "}
              <span className="text-amber-700">{pluralize(activePatternCount, "active pattern")}</span>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-2 min-h-11 sm:min-h-9">
                <Filter className="h-4 w-4" aria-hidden="true" />
                {filterOptions.find(f => f.value === currentFilter)?.label || "Filter"}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {filterOptions.map((option) => (
                <DropdownMenuItem
                  key={option.value}
                  onClick={() => onFilterChange?.(option.value)}
                  className={currentFilter === option.value ? "bg-accent" : ""}
                >
                  {option.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {onRefresh && (
            <Button variant="outline" size="sm" onClick={onRefresh} aria-label="Refresh intelligence" className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9">
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>

      {/* TOMBSTONE (wave 159 QZ, lane R5): the five-button row (Analytics · Patterns · Leaderboard · AI Quality · Team
          Heatmap) is gone — a third navigation layer over the tabs below and the panels' own footers. Every destination
          survives as a panel footer link: /dashboard/analytics → operational-insights-panel.tsx ("View Full Analytics"),
          /dashboard/patterns → behavior-patterns-panel.tsx ("View All Patterns"), /dashboard/motivation →
          leaderboard-panel.tsx and motivation-rail.tsx, /dashboard/ai-quality → ai-quality-panel.tsx, /dashboard/team →
          team-heatmap-panel.tsx ("View Full Team Heatmap"). */}
      {activePatternCount > 5 && (
        <Badge variant="destructive" className="w-fit gap-1">
          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
          {activePatternCount} patterns need review
        </Badge>
      )}
    </div>
  )
}
