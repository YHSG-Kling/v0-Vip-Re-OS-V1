import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { loadValueDrivenDashboard, calculateTrustCapital } from "@/app/actions/analytics"
import { getActivePatterns, getPatternAccuracyStats } from "@/app/actions/pattern-actions"
import { getLeaderboard, getAgentPointsAndTier, getAgentBadges } from "@/app/actions/gamification"
import { POINT_VALUES } from "@/lib/gamification/award-points"
import { tierLabelForPoints } from "@/lib/gamification/tiers"
import { defaultPeriodLabel, periodWindows } from "@/lib/gamification/leaderboard-vocabulary"
import { getWeeklyMetrics } from "@/lib/intelligence/feedback-aggregator"
import { IntelligenceOSClient } from "./intelligence-os-client"
import { AiCitationVisibilityCard, type CitationObservationRow } from "./components/ai-citation-visibility-card"

export const dynamic = "force-dynamic"

export const metadata = {
  title: "Intelligence Center | Pipeline OS",
  description: "Unified analytics, patterns, and AI quality intelligence",
}

export default async function IntelligencePage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect("/login")
  }

  const agentContext = await getAgentContext()
  if (!agentContext) {
    redirect("/dashboard/onboarding")
  }

  // A tenant admin (the broker owner) has NO agents row: agentId is null, and every agent-scoped read below is skipped
  // rather than handed null (it was `agentContext.agentId!` — a non-null assertion over a value that is null for the
  // very seat this page is built for). Their rail shows the brokerage's top agents, not an agent's points card.
  const agentId: string | null = agentContext.agentId ?? null
  const brokerageId = agentContext.brokerageId!

  // THE PERIOD LABEL COMES FROM THE SHARED VOCABULARY, not from a format string
  // written out again here. This page hand-rolled the same month label the
  // populator writes — the format happened to match, but it was a second copy of a
  // rule that only works while both copies agree.
  const now = new Date()
  const periodLabel = defaultPeriodLabel(now)
  // What the rail PRINTS. The stored label is "2026-08"; a person reads "This month".
  const periodDisplayLabel = periodWindows(now).find((w) => w.value === periodLabel)?.label ?? periodLabel
  
  // Calculate this week's start for AI metrics
  const dayOfWeek = now.getDay()
  const daysToSubtract = dayOfWeek === 0 ? 6 : dayOfWeek - 1
  const thisWeekStart = new Date(now)
  thisWeekStart.setDate(now.getDate() - daysToSubtract)
  thisWeekStart.setHours(0, 0, 0, 0)
  const lastWeekStart = new Date(thisWeekStart)
  lastWeekStart.setDate(lastWeekStart.getDate() - 7)

  // Fetch all intelligence data in parallel
  const [
    valueDashboard,
    trustCapital,
    patterns,
    accuracyStats,
    leaderboardData,
    pointsData,
    badgesData,
    thisWeekAIMetrics,
    lastWeekAIMetrics,
    teamActivity,
    patternCheckEvidence,
  ] = await Promise.all([
    agentId ? loadValueDrivenDashboard(agentId, "month").catch(() => null) : Promise.resolve(null),
    // A refused or unrunnable score is null — NOT { trust_capital_score: 50 }, the algorithm's base shown as a measurement.
    agentId ? calculateTrustCapital(agentId, 30).catch(() => null) : Promise.resolve(null),
    getActivePatterns("all").catch(() => []),
    getPatternAccuracyStats().catch(() => ({ correct: 0, incorrect: 0, pending: 0, accuracy_rate: 0 })),
    // scope was "agent" — a value the populator has never written and the scope
    // CHECK no longer admits, so this board was empty by construction. The
    // comparison group is the BROKERAGE.
    getLeaderboard({
      scope: "brokerage",
      metricType: "points",
      periodLabel,
      limit: 10,
    }).catch(() => ({ ok: false, rankings: [], currentAgentId: null, brokerageId: "", scope: "brokerage", metricType: "points", periodLabel })),
    !agentId ? Promise.resolve(null) : getAgentPointsAndTier(agentId).catch(() => ({
      agentId,
      agentName: "",
      points: 0,
      currentTierId: "unranked" as const,
      currentTier: "Unranked",
      nextTier: "Bronze" as string | null,
      pointsToNextTier: 500,
      progressPercent: 0,
      underStrain: false,
    })),
    agentId ? getAgentBadges(agentId).catch(() => ({ ok: false as const, badges: [] })) : Promise.resolve({ ok: false as const, badges: [] }),
    getWeeklyMetrics(brokerageId, thisWeekStart).catch(() => ({
      totalFeedback: 0,
      positiveCount: 0,
      negativeCount: 0,
      avgRating: 0,
      editedCount: 0,
      rejectedCount: 0,
    })),
    getWeeklyMetrics(brokerageId, lastWeekStart).catch(() => ({
      totalFeedback: 0,
      positiveCount: 0,
      negativeCount: 0,
      avgRating: 0,
      editedCount: 0,
      rejectedCount: 0,
    })),
    // Get team activity data
    supabase
      .from("agents")
      .select("id, gamification_points, profile_image_url, users(first_name, last_name)")
      .eq("brokerage_id", brokerageId)
      .eq("is_active", true)
      .order("gamification_points", { ascending: false })
      .limit(20),
    // EVIDENCE THAT A PATTERN CHECK RAN (wave 159 QZ, lane R5). "Exception Patterns — All clear" rendered for a tenant the
    // detector had never looked at. Any pattern_detections row for this brokerage (any status) proves the detector has
    // reviewed it, so "no active exception" is then a result; none on record → "Not checked yet"; a refusal → unknown.
    supabase
      .from("pattern_detections")
      .select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId),
  ])
  const exceptionsChecked: boolean | null = patternCheckEvidence.error ? null : (patternCheckEvidence.count ?? 0) > 0

  // TRUST CAPITAL ONLY WHEN THERE IS SOMETHING TO SCORE. calculateTrustCapital starts every agent at a 50-point base, so an
  // agent with no value delivered, no closing, no referral and no recipient read "50/100 · Building" — a default midpoint
  // shown as a measurement. With no evidence (or no score at all) the page says "Not enough data yet".
  const trustMetrics = (trustCapital?.metrics ?? {}) as Record<string, number | undefined>
  const trustHasEvidence = ["value_given", "closed_deals", "referral_count", "recipients_helped"].some((k) => (trustMetrics[k] ?? 0) > 0)
  const trustCapitalScore: number | null = trustCapital && trustHasEvidence ? trustCapital.trust_capital_score : null

  // AI-search citation observations — written daily by the citation monitor
  // (lib/kernel/ai-search-citation-monitor.ts) for this brokerage's published
  // reel pages. Last 30 days, newest first.
  const citationSince = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const { data: citationRows, error: citationError } = await supabase
    .from("ai_search_citation_observations")
    // `query` is the prompt the monitor asked — the card shows it under each outcome.
    .select("id, platform, outcome, cited_url, provider, public_slug, observed_at, query")
    .eq("brokerage_id", brokerageId)
    .gte("observed_at", citationSince)
    .order("observed_at", { ascending: false })
    .limit(60)
  const citationObservations: CitationObservationRow[] = citationError
    ? []
    : ((citationRows ?? []) as CitationObservationRow[])

  // Process patterns for component props.
  // THE ONE HIGH-PRIORITY RULE (wave 159 round QZ, lane TF): "2 high priority" said nothing about WHICH two cards. Each pattern
  // now carries the verdict, so the count, the radar, the filter and the mark on the card are all this one line.
  const isHighPriority = (p: { confidence: number }) => p.confidence >= 0.75
  const highPriorityPatterns = patterns.filter(isHighPriority)
  const processedPatterns = patterns.map(p => ({
    id: p.id,
    patternName: p.pattern_name,
    patternSlug: p.pattern_slug,
    entityType: p.entity_type,
    entityId: p.entity_id,
    entityName: p.entity_name || "",
    confidence: p.confidence,
    status: p.status,
    recommendedAction: p.recommended_action,
    predictedEvent: p.predicted_event,
    predictionLabel: p.prediction_label ?? null,
    predictedWithinDays: p.predicted_within_days,
    probability: p.probability,
    highPriority: isHighPriority(p),
  }))

  // The action returns rows already flattened (lib/gamification/leaderboard-vocabulary:
  // LeaderboardRow), so this no longer digs three levels into a PostgREST embed to
  // find a name — the shape is the same one every other board reader consumes.
  const processedRankings = leaderboardData.rankings.map(r => ({
    rank: r.rank,
    agentId: r.agentId,
    agentName: r.agentName,
    avatarUrl: r.avatarUrl ?? undefined,
    points: r.lifetimePoints,
    tier: tierLabelForPoints(r.lifetimePoints),
    metricValue: r.score,
    isCurrentUser: r.isCurrentAgent,
  }))

  // Process AI quality metrics
  type WeeklyMetricsSummary = { totalFeedback: number; positiveCount: number; negativeCount: number; avgRating: number; editedCount: number; rejectedCount: number }
  const thisWeek = thisWeekAIMetrics as WeeklyMetricsSummary
  const lastWeek = lastWeekAIMetrics as WeeklyMetricsSummary
  const thisWeekPositiveRate = thisWeek.totalFeedback > 0
    ? Math.round((thisWeek.positiveCount / thisWeek.totalFeedback) * 100)
    : 0
  const lastWeekPositiveRate = lastWeek.totalFeedback > 0
    ? Math.round((lastWeek.positiveCount / lastWeek.totalFeedback) * 100)
    : 0

  const aiQualityMetrics = {
    thisWeekMetrics: {
      totalFeedback: thisWeek.totalFeedback,
      positiveRate: thisWeekPositiveRate,
      avgRating: thisWeek.avgRating || 0,
      editedResponses: thisWeek.editedCount || 0,
      rejectedResponses: thisWeek.rejectedCount || 0,
    },
    weekOverWeekChange: {
      positiveRate: thisWeekPositiveRate - lastWeekPositiveRate,
      avgRating: (thisWeek.avgRating || 0) - (lastWeek.avgRating || 0),
    },
    recentIssues: [], // Would need a separate query for specific issues
  }

  // Process team activity for heatmap
  const teamMembers = (teamActivity.data || []).map((agent, index) => ({
    id: agent.id,
    name: [(agent.users as any)?.first_name, (agent.users as any)?.last_name].filter(Boolean).join(" ") || "Unnamed agent",
    points: agent.gamification_points || 0,
    tier: tierLabelForPoints(agent.gamification_points || 0),
    activityScore: Math.min(100, Math.round(((agent.gamification_points || 0) / 500) * 100)),
    trend: "stable" as const,
    alertCount: 0,
  }))

  const averageActivityScore = teamMembers.length > 0
    ? Math.round(teamMembers.reduce((sum, m) => sum + m.activityScore, 0) / teamMembers.length)
    : 0

  // getAgentBadges returns ONE list, each row carrying whether it is earned — it
  // used to return { earned, all, earnedBadgeIds } with a Set in it, which is not
  // serialisable across the server-action boundary.
  const allBadges = badgesData.badges ?? []
  const recentBadges = allBadges
    .filter((b) => b.earned)
    .slice(0, 3)
    .map((b) => ({
      id: b.id,
      name: b.name,
      awardedAt: b.earnedAt ?? "",
      tier: b.tier || "bronze",
    }))

  // Next badge to earn — the catalog is ordered by required_points ascending.
  const nextBadge = allBadges.find((b) => !b.earned) ?? null
  const nextBadgeProgress = nextBadge && pointsData ? {
    id: nextBadge.id,
    name: nextBadge.name,
    description: nextBadge.description || "",
    icon: nextBadge.icon || "star",
    requiredPoints: nextBadge.requiredPoints,
    currentProgress: pointsData.points,
    isEarned: false,
  } : null

  // Point drivers from the ONE point table.
  const pointDrivers = [
    { action: "Close a listing", points: POINT_VALUES.LISTING_CLOSED, description: "Earn points for closed deals" },
    { action: "Submit an offer", points: POINT_VALUES.OFFER_SUBMITTED, description: "Earn points for submitted offers" },
    { action: "Create a referral", points: POINT_VALUES.REFERRAL_CREATED, description: "Earn points for referrals" },
    { action: "Write a vendor review", points: POINT_VALUES.VENDOR_REVIEW_WRITTEN, description: "Earn points for reviews" },
  ]

  // Generate operational insights from real data
  const operationalInsights = generateOperationalInsights(
    valueDashboard,
    { score: trustCapitalScore, insights: trustCapital?.insights },
  )

  return (
    <>
    <IntelligenceOSClient
      trustCapitalScore={trustCapitalScore}
      totalValueDelivered={valueDashboard?.valueMetrics ? valueDashboard.valueMetrics.total_value_delivered ?? 0 : null}
      exceptionsChecked={exceptionsChecked}
      activePatternCount={patterns.length}
      highPriorityPatterns={highPriorityPatterns.length}
      accuracyStats={accuracyStats}
      patterns={processedPatterns}
      leaderboardRankings={processedRankings}
      currentUserRank={processedRankings.find(r => r.isCurrentUser) || null}
      periodLabel={periodDisplayLabel}
      aiQualityMetrics={aiQualityMetrics}
      teamMembers={teamMembers}
      totalAgents={teamMembers.length}
      averageActivityScore={averageActivityScore}
      pointsData={pointsData}
      recentBadges={recentBadges}
      nextBadgeProgress={nextBadgeProgress}
      pointDrivers={pointDrivers}
      operationalInsights={operationalInsights}
      brokerageId={brokerageId}
      // A seat with no agents row has no agent book: trust and value given are scored per agent (lane XD).
      agentBook={agentId != null}
    />
    {/* GEO / AI-search visibility — citation outcomes for published pages.
        Hidden when the citation monitor has no observations yet. */}
    {citationObservations.length > 0 && (
      <div className="max-w-7xl mx-auto px-4 pb-6">
        <AiCitationVisibilityCard observations={citationObservations} />
      </div>
    )}
    </>
  )
}

function generateOperationalInsights(
  valueDashboard: any,
  trustCapital: { score: number | null; insights?: any },
) {
  const insights = []

  // Trust capital insight — none when there is no score (not enough data, or no agent book for this seat).
  if (trustCapital.score === null) {
    // no claim either way
  } else if (trustCapital.score < 50) {
    insights.push({
      id: "trust-low",
      type: "risk" as const,
      title: "Client trust below target",
      description: trustCapital.insights?.value_given_assessment || "Focus on delivering more value to build trust",
      priority: "high" as const,
      actionUrl: "/dashboard/analytics",
      actionLabel: "View Metrics",
    })
  } else if (trustCapital.score >= 75) {
    insights.push({
      id: "trust-high",
      type: "milestone" as const,
      title: "High client trust",
      description: trustCapital.insights?.strength || "Strong client trust score",
      priority: "low" as const,
    })
  }

  // TOMBSTONE (wave 159 round QZ, lane XD — CLAUDE.md §1 case 3, owner ruling "if there is nothing new, then dont show
  // those sections"): the two PATTERN insights are gone. "N Active Patterns Detected" (patterns-active) and "N High-Priority
  // Patterns" (patterns-urgent) restated counts this page already prints three times. The survivors:
  //   · the count — app/dashboard/intelligence/components/os/pattern-radar.tsx ("Active Patterns" / "High Priority" tiles) and
  //     intelligence-command-strip.tsx ("N active patterns", and "N patterns need review" past five);
  //   · which cards — behavior-patterns-panel.tsx ("N high priority — marked below", each card marked "High priority");
  //   · the way to them — behavior-patterns-panel.tsx "View All Patterns" (/dashboard/patterns).
  // With nothing else to say the insights card is not drawn (intelligence-os-client.tsx showInsights).

  // Value delivery insight. The dashboard's key is total_value_delivered (app/actions/analytics.ts loadValueDrivenDashboard);
  // this read `totalValueDelivered`, a second spelling that is never written, so the insight could not fire (CLAUDE.md §6).
  const totalValueDelivered = Number(valueDashboard?.valueMetrics?.total_value_delivered ?? 0)
  if (totalValueDelivered > 5000) {
    insights.push({
      id: "value-high",
      type: "opportunity" as const,
      title: "Strong Value Delivery",
      description: `$${totalValueDelivered.toLocaleString()} in value delivered this period`,
      metric: `$${(totalValueDelivered / 1000).toFixed(1)}k`,
      trend: "up" as const,
      priority: "low" as const,
    })
  }

  return insights
}
