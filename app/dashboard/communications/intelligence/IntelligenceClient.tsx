"use client"

import { useState } from "react"
import { AlertTriangle, Activity, Flag, TrendingUp } from "lucide-react" // for KPIBar, defined at the end of this file (wave 159 QZ lane FK)
import HealthTab from "./components/HealthTab"
import ComplianceTab from "./components/ComplianceTab"
import type { ReviewContact } from "./components/ComplianceTab" // MOVED from ./components/FairHousingReviewCard.tsx (wave 159 QZ lane FK)
import CoachingTab from "./components/CoachingTab"
import VoiceTab from "./components/VoiceTab"

type Tab = "health" | "compliance" | "coaching" | "voice"

interface AuditFlag {
  id: string
  conversation_id: string
  risk_type: string
  risk_score: number
  explanation: string
  flagged_text: string | null
  recommended_action: string | null
  review_status: string
  created_at: string
  conversation?: {
    contact_id: string | null
    agent_id: string | null
    start_time: string | null
    topics_discussed: string[] | null
  } | null
}

interface AgentInsight {
  agent_id: string
  agent_name: string
  avg_sentiment_score: number
  avg_health_score: number
  objections_raised: string[]
  buying_signals: string[]
  pain_points: string[]
  response_time_avg_seconds: number | null
  conversation_count: number
}

/** Mirrors VoiceTab's own VoiceInsight — see the note there for why the three
 *  conversation_insights voice columns are gone and what replaced them. This tab
 *  now reads the dialled-call ledger (voice_calls + call_analyses); the id IS
 *  the voice_calls row, so there is no separate conversation id to carry. */
interface VoiceInsight {
  id: string
  contact_name: string
  agent_name: string
  /** call_analyses.coaching_score, 0-100. */
  coaching_score: number | null
  /** voice_calls.outcome, falling back to voice_calls.status. */
  call_completion_status: string | null
  overall_sentiment: string | null
  voice_call_id: string | null
  recording_url: string | null
  transcript: string | null
  updated_at: string
}

interface IntelligenceClientProps {
  kpi: {
    avgHealthScore: number
    pendingFlagsToday: number
    fairHousingPending: number
    escalationsLast7Days: number
  }
  // null = no readings that day on that series — the chart gaps instead of
  // drawing a fabricated zero. voice_score is avg call_analyses.coaching_score
  // (0-100, the dialled-call ledger); text_score is avg
  // conversation_insights.health_score scaled to 0-100.
  chartData: { date: string; text_score: number | null; voice_score: number | null }[]
  healthInsights: {
    id: string
    contact_name: string
    agent_name: string
    overall_sentiment: string
    trajectory: string
    health_score: number
    response_time_avg: number | null
    unanswered_questions_count: number
    escalation_recommended: boolean
    updated_at: string
  }[]
  auditFlags: AuditFlag[]
  agentInsights: AgentInsight[]
  teamAvgResponseTime: number
  topicFrequency: { topic: string; count: number }[]
  voiceInsights: VoiceInsight[]
  userId: string
  /** Contact picker for the Fair-Housing Review card (Risk & Compliance tab). */
  reviewContacts: ReviewContact[]
}

const TABS: { id: Tab; label: string }[] = [
  { id: "health",     label: "Conversation Health" },
  { id: "compliance", label: "Risk & Compliance" },
  { id: "coaching",   label: "Coaching Insights" },
  { id: "voice",      label: "Voice Call Analysis" },
]

export default function IntelligenceClient({
  kpi,
  chartData,
  healthInsights,
  auditFlags,
  agentInsights,
  teamAvgResponseTime,
  topicFrequency,
  voiceInsights,
  userId,
  reviewContacts,
}: IntelligenceClientProps) {
  const [activeTab, setActiveTab] = useState<Tab>("health")

  const pendingFlagCount = auditFlags.filter(f => f.review_status === "pending").length

  return (
    <div className="flex flex-col gap-6 p-4 md:p-6 max-w-screen-2xl mx-auto">
      {/* Page header */}
      <div>
        <h1 className="text-2xl font-bold text-foreground">Communication Intelligence</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Health scores, compliance flags, coaching insights, and voice call analysis.
        </p>
      </div>

      {/* KPI Bar */}
      <KPIBar {...kpi} />

      {/* Tab Nav */}
      <div className="flex gap-0 border-b border-border overflow-x-auto">
        {TABS.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px whitespace-nowrap ${
              activeTab === tab.id
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {tab.label}
            {tab.id === "compliance" && pendingFlagCount > 0 && (
              <span className="ml-1.5 inline-flex items-center justify-center h-4 min-w-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-bold">
                {pendingFlagCount}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div>
        {activeTab === "health" && (
          <HealthTab chartData={chartData} insights={healthInsights} />
        )}
        {activeTab === "compliance" && (
          <ComplianceTab flags={auditFlags} reviewerId={userId} reviewContacts={reviewContacts} />
        )}
        {activeTab === "coaching" && (
          <CoachingTab
            agentInsights={agentInsights}
            teamAvgResponseTime={teamAvgResponseTime}
            topicFrequency={topicFrequency}
          />
        )}
        {activeTab === "voice" && (
          <VoiceTab voiceInsights={voiceInsights} />
        )}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// MOVED FROM app/dashboard/communications/intelligence/components/KPIBar.tsx (wave 159 QZ lane FK, import budget) — the
// page's four-number KPI strip (average health score, flags pending today, fair-housing flags, escalations in 7 days).
// Its only importer was this file; it is a local component now (was the file's default export), otherwise byte-for-byte.
// Its icons are imported above.
interface KPIBarProps {
  avgHealthScore: number        // 0-1 float → display ×100
  pendingFlagsToday: number
  fairHousingPending: number
  escalationsLast7Days: number
}

function healthColor(score: number) {
  if (score >= 70) return "text-green-700 bg-green-50 border-green-200"
  if (score >= 50) return "text-yellow-700 bg-yellow-50 border-yellow-200"
  return "text-red-700 bg-red-50 border-red-200"
}

function KPIBar({ avgHealthScore, pendingFlagsToday, fairHousingPending, escalationsLast7Days }: KPIBarProps) {
  const healthPct = Math.round(avgHealthScore * 100)

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {/* 1 — Avg Health Score */}
      <div className={`rounded-lg border p-4 ${healthColor(healthPct)}`}>
        <div className="flex items-center gap-2 mb-1">
          <Activity className="h-4 w-4 shrink-0" />
          <span className="text-xs font-medium uppercase tracking-wide">Avg Health Score</span>
        </div>
        <p className="text-3xl font-bold">{healthPct}<span className="text-base font-normal">%</span></p>
        <p className="text-xs mt-1 opacity-70">
          {healthPct >= 70 ? "Healthy" : healthPct >= 50 ? "Needs attention" : "Critical"}
        </p>
      </div>

      {/* 2 — Pending Flags Today */}
      <div className="rounded-lg border border-border bg-card p-4 text-card-foreground">
        <div className="flex items-center gap-2 mb-1 text-muted-foreground">
          <Flag className="h-4 w-4 shrink-0" />
          <span className="text-xs font-medium uppercase tracking-wide">Pending Flags Today</span>
        </div>
        <p className="text-3xl font-bold text-foreground">{pendingFlagsToday}</p>
        <p className="text-xs mt-1 text-muted-foreground">Awaiting review</p>
      </div>

      {/* 3 — Fair Housing Flags (always red) */}
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-700">
        <div className="flex items-center gap-2 mb-1">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="text-xs font-medium uppercase tracking-wide">Fair Housing Flags</span>
        </div>
        <p className="text-3xl font-bold">{fairHousingPending}</p>
        <p className="text-xs mt-1 opacity-70">Pending review</p>
      </div>

      {/* 4 — Escalations Recommended */}
      <div className="rounded-lg border border-border bg-card p-4 text-card-foreground">
        <div className="flex items-center gap-2 mb-1 text-muted-foreground">
          <TrendingUp className="h-4 w-4 shrink-0" />
          <span className="text-xs font-medium uppercase tracking-wide">Escalations (7d)</span>
        </div>
        <p className="text-3xl font-bold text-foreground">{escalationsLast7Days}</p>
        <p className="text-xs mt-1 text-muted-foreground">Recommended this week</p>
      </div>
    </div>
  )
}
