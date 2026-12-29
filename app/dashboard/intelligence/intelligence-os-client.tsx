"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { IntelligenceCommandStrip } from "@/app/dashboard/intelligence/components/os/intelligence-command-strip"
import { PatternRadar } from "@/app/dashboard/intelligence/components/os/pattern-radar"
import { TeamHeatmapPanel } from "@/app/dashboard/intelligence/components/os/team-heatmap-panel"
import { LeaderboardPanel, TopAgentsCard } from "@/app/dashboard/intelligence/components/os/leaderboard-panel"
import { AIQualityPanel } from "@/app/dashboard/intelligence/components/os/ai-quality-panel"
import { BehaviorPatternsPanel } from "@/app/dashboard/intelligence/components/os/behavior-patterns-panel"
import { OperationalInsightsPanel } from "@/app/dashboard/intelligence/components/os/operational-insights-panel"
// TOMBSTONE (wave 159 round QZ, lane TF — CLAUDE.md §1 case 3): ExceptionPatternsPanel no longer renders on this page. Its
// "exceptions" were derived HERE from the same `patterns` BehaviorPatternsPanel lists (confidence ≥ 0.8, first five), typed
// "compliance_risk" whatever they were and stamped `detectedAt: new Date()` — so the overview showed the first "Offer imminent"
// card twice, the copy labelled "0m ago". The survivor is BehaviorPatternsPanel
// (app/dashboard/intelligence/components/os/behavior-patterns-panel.tsx), which now carries the high-priority mark and the
// "checked" evidence (`exceptionsChecked`) the exception card held. The component file stays for its own readers (barrel
// app/dashboard/intelligence/components/os/index.ts; scripts/wave159-r5-s7-guard.ts renders it).
import { MotivationRail } from "@/app/dashboard/intelligence/components/os/motivation-rail"
// TopAgentsCard (the admin's right-rail card) is exported by leaderboard-panel.tsx, beside the panel whose board it summarizes.

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

interface Pattern {
  id: string
  patternName: string
  patternSlug: string
  entityType: string
  entityId: string
  entityName: string
  confidence: number
  status: "active" | "acknowledged" | "dismissed"
  recommendedAction: string
  predictedEvent?: string
  /** The prediction in words (pattern_predictions.prediction_label) — what the card shows; predictedEvent is its internal key. */
  predictionLabel?: string | null
  predictedWithinDays?: number
  probability?: number
  /** The page's one high-priority verdict (page.tsx isHighPriority). */
  highPriority?: boolean
}

interface LeaderboardEntry {
  rank: number
  agentId: string
  agentName: string
  avatarUrl?: string
  points: number
  tier: string
  metricValue: number
  isCurrentUser?: boolean
}

interface TeamMember {
  id: string
  name: string
  points: number
  tier: string
  activityScore: number
  trend: "up" | "down" | "stable"
  alertCount: number
}

interface BadgeProgress {
  id: string
  name: string
  description: string
  icon: string
  requiredPoints: number
  currentProgress: number
  isEarned: boolean
}

interface OperationalInsight {
  id: string
  type: "opportunity" | "risk" | "trend" | "milestone"
  title: string
  description: string
  metric?: string
  trend?: "up" | "down" | "stable"
  actionUrl?: string
  actionLabel?: string
  priority: "high" | "medium" | "low"
}

interface IntelligenceOSClientProps {
  /** null = not enough data to score (or no agent book for this seat) — never the algorithm's 50-point base. */
  trustCapitalScore: number | null
  /** null = not measured for this seat, or the read was refused — "—", never "$0". */
  totalValueDelivered: number | null
  /** Has a pattern check ever run for this brokerage (see BehaviorPatternsPanel.checked). */
  exceptionsChecked: boolean | null
  activePatternCount: number
  highPriorityPatterns: number
  accuracyStats: {
    correct: number
    incorrect: number
    pending: number
    accuracy_rate: number
  }
  patterns: Pattern[]
  leaderboardRankings: LeaderboardEntry[]
  currentUserRank: LeaderboardEntry | null
  periodLabel: string
  aiQualityMetrics: {
    thisWeekMetrics: {
      totalFeedback: number
      positiveRate: number
      avgRating: number
      editedResponses: number
      rejectedResponses: number
    }
    weekOverWeekChange: {
      positiveRate: number
      avgRating: number
    }
    recentIssues: Array<{
      id: string
      issueType: string
      context: string
      timestamp: string
    }>
  }
  teamMembers: TeamMember[]
  totalAgents: number
  averageActivityScore: number
  /** null for a seat that earns no points (a tenant admin): the rail shows the brokerage's top agents instead. */
  pointsData: {
    points: number
    currentTier: string
    /** Null at the top of the threshold ladder — Diamond is conferred by a broker. */
    nextTier: string | null
    pointsToNextTier: number
    progressPercent: number
    /** Retention radar has this agent under strain — the rail shows support, not a push (wave 103). */
    underStrain?: boolean
  } | null
  recentBadges: Array<{
    id: string
    name: string
    awardedAt: string
    tier: string
  }>
  nextBadgeProgress: BadgeProgress | null
  pointDrivers: Array<{
    action: string
    points: number
    description: string
  }>
  operationalInsights: OperationalInsight[]
  brokerageId: string
  /** Does this seat have an agent book (an agents row)? Optional, default true — see PatternRadar.agentBook (lane XD). */
  agentBook?: boolean
}

export function IntelligenceOSClient({
  trustCapitalScore,
  totalValueDelivered,
  exceptionsChecked,
  activePatternCount,
  highPriorityPatterns,
  accuracyStats,
  patterns,
  leaderboardRankings,
  currentUserRank,
  periodLabel,
  aiQualityMetrics,
  teamMembers,
  totalAgents,
  averageActivityScore,
  pointsData,
  recentBadges,
  nextBadgeProgress,
  pointDrivers,
  operationalInsights,
  brokerageId,
  agentBook = true,
}: IntelligenceOSClientProps) {
  const router = useRouter()
  const [currentFilter, setCurrentFilter] = useState("all")

  const handleRefresh = () => {
    router.refresh()
  }

  const handleFilterChange = (filter: string) => {
    setCurrentFilter(filter)
  }

  // Filter patterns based on current filter
  const filteredPatterns = patterns.filter(p => {
    if (currentFilter === "all") return true
    if (currentFilter === "high_priority") return p.highPriority === true
    if (currentFilter === "buyer") return p.entityType === "contact"
    if (currentFilter === "seller") return p.entityType === "listing"
    return true
  })

  // "0%" with no scored prediction reads as "every prediction was wrong": no outcome yet → "—".
  const accuracyRate = accuracyStats.correct + accuracyStats.incorrect > 0 ? Math.round(accuracyStats.accuracy_rate) : null

  // NOTHING NEW, NO CARD (owner ruling: "if there is nothing new, then dont show those sections"; wave 159 round QZ, lane XD).
  // The insights card held one line, "4 Active Patterns Detected", the count the strip and the radar already print; that
  // repeat is gone (page.tsx generateOperationalInsights tombstone), and a card with no insight is not drawn. Its footer was
  // the page's way to the full analytics, so that link stays reachable beside the radar while the card is hidden.
  const showInsights = operationalInsights.length > 0
  const analyticsLink = showInsights ? null : (
    <Link href="/dashboard/analytics" className="block text-sm font-medium text-primary underline-offset-4 hover:underline" data-analytics-link>
      Full analytics: leads, sources and conversions →
    </Link>
  )

  return (
    // TOMBSTONE (wave 159 round QZ, lane SH — SH4): the page's own pb-24 for the floating launcher is gone; the clearance is the
    // shell's, once, equal to the dock (app/components/layout/app-shell.tsx data-launcher-clearance).
    <div className="flex flex-col gap-6 p-4 sm:p-6">
      {/* Command Strip */}
      <IntelligenceCommandStrip
        trustCapitalScore={trustCapitalScore}
        activePatternCount={activePatternCount}
        agentBook={agentBook}
        onRefresh={handleRefresh}
        onFilterChange={handleFilterChange}
        currentFilter={currentFilter}
      />

      {/* Main Content Grid */}
      <Tabs defaultValue="overview" className="w-full">
        <TabsList className="mb-4">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="patterns">Patterns</TabsTrigger>
          <TabsTrigger value="team">Team</TabsTrigger>
          <TabsTrigger value="quality">AI Quality</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6">
          {/* TWO COLUMNS (wave 159 round QZ, lane TF): three columns ended at ~540, ~985 and the tall middle, leaving blank areas
              beside it. The patterns — the page's work — take the wide left column; the radar, the insights and the people (top
              agents, or the agent's own progress and board) stack on the right. */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start [&>*]:min-w-0">
            <div className="space-y-6">
              <BehaviorPatternsPanel patterns={filteredPatterns} checked={exceptionsChecked} />
            </div>

            <div className="space-y-6">
              <PatternRadar
                trustCapitalScore={trustCapitalScore}
                totalValueDelivered={totalValueDelivered}
                activePatterns={activePatternCount}
                highPriorityPatterns={highPriorityPatterns}
                accuracyRate={accuracyRate}
                pendingPredictions={accuracyStats.pending}
                agentBook={agentBook}
              />
              {showInsights ? (
                <OperationalInsightsPanel
                  insights={operationalInsights}
                  periodLabel={periodLabel}
                />
              ) : analyticsLink}
              {pointsData ? (
              <MotivationRail
                currentPoints={pointsData.points}
                currentTier={pointsData.currentTier}
                nextTier={pointsData.nextTier}
                pointsToNextTier={pointsData.pointsToNextTier}
                tierProgress={pointsData.progressPercent}
                underStrain={pointsData.underStrain === true}
                recentBadges={recentBadges}
                nextBadgeProgress={nextBadgeProgress}
                pointDrivers={pointDrivers}
              />
              ) : (
                <TopAgentsCard rankings={leaderboardRankings} periodLabel={periodLabel} />
              )}
              {/* ONE BOARD PER VIEW (wave 159 round QZ, lane SA — the review: "Top agents this month" and "Leaderboard" listed the
                  same agents one above the other). A seat with no points reads the brokerage's top agents (TopAgentsCard) and the full
                  board is on the Team tab; an agent's rail is their own progress, so the board beside it is not a repeat. */}
              {pointsData ? (
                <LeaderboardPanel
                  rankings={leaderboardRankings}
                  currentUserRank={currentUserRank}
                  metricType="points"
                  periodLabel={periodLabel}
                />
              ) : null}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="patterns" className="space-y-6">
          {/* With no insight the patterns take the whole width, and the analytics link sits under them (lane XD). */}
          <div className={showInsights ? "grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start [&>*]:min-w-0" : "space-y-4"}>
            <BehaviorPatternsPanel patterns={filteredPatterns} checked={exceptionsChecked} />
            {showInsights ? (
              <OperationalInsightsPanel
                insights={operationalInsights}
                periodLabel={periodLabel}
              />
            ) : analyticsLink}
          </div>
        </TabsContent>

        <TabsContent value="team" className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 [&>*]:min-w-0">
            <TeamHeatmapPanel
              teamMembers={teamMembers}
              totalAgents={totalAgents}
              averageActivityScore={averageActivityScore}
            />
            <LeaderboardPanel
              rankings={leaderboardRankings}
              currentUserRank={currentUserRank}
              metricType="points"
              periodLabel={periodLabel}
            />
          </div>
        </TabsContent>

        <TabsContent value="quality" className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 [&>*]:min-w-0">
            <AIQualityPanel
              thisWeekMetrics={aiQualityMetrics.thisWeekMetrics}
              weekOverWeekChange={aiQualityMetrics.weekOverWeekChange}
              recentIssues={aiQualityMetrics.recentIssues}
            />
            <PatternRadar
              trustCapitalScore={trustCapitalScore}
              totalValueDelivered={totalValueDelivered}
              activePatterns={activePatternCount}
              highPriorityPatterns={highPriorityPatterns}
              accuracyRate={accuracyRate}
              pendingPredictions={accuracyStats.pending}
              agentBook={agentBook}
            />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
