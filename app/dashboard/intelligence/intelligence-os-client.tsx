"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { IntelligenceCommandStrip } from "@/app/dashboard/intelligence/components/os/intelligence-command-strip"
import { PatternRadar } from "@/app/dashboard/intelligence/components/os/pattern-radar"
import { TeamHeatmapPanel } from "@/app/dashboard/intelligence/components/os/team-heatmap-panel"
import { LeaderboardPanel, TopAgentsCard } from "@/app/dashboard/intelligence/components/os/leaderboard-panel"
import { AIQualityPanel } from "@/app/dashboard/intelligence/components/os/ai-quality-panel"
import { BehaviorPatternsPanel } from "@/app/dashboard/intelligence/components/os/behavior-patterns-panel"
import { OperationalInsightsPanel } from "@/app/dashboard/intelligence/components/os/operational-insights-panel"
import { ExceptionPatternsPanel } from "@/app/dashboard/intelligence/components/os/exception-patterns-panel"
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
  /** Has a pattern check ever run for this brokerage (see ExceptionPatternsPanel.checked). */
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
    if (currentFilter === "high_priority") return p.confidence >= 0.75
    if (currentFilter === "buyer") return p.entityType === "contact"
    if (currentFilter === "seller") return p.entityType === "listing"
    return true
  })

  // Generate exception patterns from high-confidence patterns with warnings
  const exceptionPatterns = patterns
    .filter(p => p.confidence >= 0.8 && p.status === "active")
    .slice(0, 5)
    .map(p => ({
      id: p.id,
      type: "compliance_risk" as const,
      title: p.patternName,
      description: p.recommendedAction,
      severity: p.confidence >= 0.9 ? "critical" as const : "warning" as const,
      detectedAt: new Date().toISOString(),
      // A name, never the raw entity id (wave 159 QZ, lane R5 — no raw IDs on screen).
      affectedEntity: p.entityName || "Unnamed record",
      affectedEntityId: p.entityId,
      entityType: p.entityType,
      status: p.status,
    }))

  // "0%" with no scored prediction reads as "every prediction was wrong": no outcome yet → "—".
  const accuracyRate = accuracyStats.correct + accuracyStats.incorrect > 0 ? Math.round(accuracyStats.accuracy_rate) : null

  return (
    // TOMBSTONE (wave 159 round QZ, lane SH — SH4): the page's own pb-24 for the floating launcher is gone; the clearance is the
    // shell's, once, equal to the dock (app/components/layout/app-shell.tsx data-launcher-clearance).
    <div className="flex flex-col gap-6 p-4 sm:p-6">
      {/* Command Strip */}
      <IntelligenceCommandStrip
        trustCapitalScore={trustCapitalScore}
        activePatternCount={activePatternCount}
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
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 [&>*]:min-w-0">
            {/* Left Column - Radar & Insights */}
            <div className="space-y-6">
              <PatternRadar
                trustCapitalScore={trustCapitalScore}
                totalValueDelivered={totalValueDelivered}
                activePatterns={activePatternCount}
                highPriorityPatterns={highPriorityPatterns}
                accuracyRate={accuracyRate}
                pendingPredictions={accuracyStats.pending}
              />
              <OperationalInsightsPanel
                insights={operationalInsights}
                periodLabel={periodLabel}
              />
            </div>

            {/* Center Column - Patterns & Exceptions */}
            <div className="space-y-6">
              <BehaviorPatternsPanel patterns={filteredPatterns} />
              <ExceptionPatternsPanel exceptions={exceptionPatterns} checked={exceptionsChecked} />
            </div>

            {/* Right Column - Motivation & Leaderboard */}
            <div className="space-y-6">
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
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 [&>*]:min-w-0">
            <BehaviorPatternsPanel patterns={filteredPatterns} />
            <ExceptionPatternsPanel exceptions={exceptionPatterns} checked={exceptionsChecked} />
          </div>
          <OperationalInsightsPanel
            insights={operationalInsights}
            periodLabel={periodLabel}
          />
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
            />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
