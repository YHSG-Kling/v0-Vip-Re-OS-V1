"use client"

import { useEffect, useState, useCallback } from "react"
import { createClient } from "@/lib/supabase/client"
// Actions
import { getAgentStats } from "@/app/actions/agents"
import { getPendingFollowups } from "@/app/actions/activities"
import {
  generateDailyGameplan,
  executeCopilotTask,
  suggestNextActions,
  analyzeContactPriority,
  checkOverdueMilestones,
} from "@/app/actions/copilot"
import { getTodaysBriefing, generateBriefing, getUpcomingShowings, getActiveTransactions, getUserTypeBrief } from "@/app/actions/briefing-actions"
import { resolveAutopilotActionStatus } from "@/app/actions/open-house-kernel"
import { TodaysFocusCard } from "@/app/components/shell/todays-focus-card"
import { SurfaceState, NothingToShowYetStrip, NotRunningRow, type QuietRow } from "@/app/components/shared/role-gate-notice"
import { plainLabel } from "@/app/components/layout/plain-label"
import BudgetWarningBanner from "@/app/components/shell/budget-warning-banner"
import AutonomyHaltNotice from "@/app/components/shell/autonomy-halt-notice"
import type { UserTypeBrief } from "@/lib/intelligence/user-type-briefs"
import { getUpcomingAnniversaries } from "@/app/actions/lifetime-customers"
import { getCommissionRecords, getExpenses } from "@/app/actions/ai-financial-management"
import { getHotLeads } from "@/app/actions/ai-auto-response"
import { getMotivatedSellers } from "@/app/actions/lead-intelligence"
import { getRecentLifeChanges } from "@/app/actions/contact-enrichment"
import { initiateWhisperBridge, triggerAiVoiceCall } from "@/app/actions/voice-call-bridge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import Link from "next/link"
import ReactMarkdown from "react-markdown"
// Components
import { AgentNextBestActions } from "./components/agent-next-best-actions"
import { AgentDealIntelligence } from "./components/agent-deal-intelligence"
import { AgentLifetimeCustomersPanel } from "./components/agent-lifetime-customers-panel"
import { AgentSuperpowersPanel } from "./components/agent-superpowers-panel"
import { WeeklyPlanWidget } from "./components/weekly-plan-widget"
import { LicenseComplianceWidget } from "./components/license-compliance-widget"
import { AgentCareerTierCard } from "@/app/components/agent/career-tier-card"
import { OnboardingJourneyCard } from "@/app/components/agent/onboarding-journey-card"
import { SetupReadinessCardClient } from "@/app/components/onboarding/setup-readiness-card-client"
import { CriticalSetupMeterClient } from "@/app/components/onboarding/critical-setup-meter-client"
import { AgentFinancialIntelligence } from "./components/agent-financial-intelligence"
import { AgentSystemReadiness } from "./components/agent-system-readiness"
import { ThisWeekPreview } from "@/app/dashboard/calendar/components/os/this-week-preview"
import { NewlyConvertedContactsPanel } from "@/app/dashboard/agent/components/conversion/newly-converted-contacts-panel"
import { NewContactHandoffPanel } from "@/app/dashboard/agent/components/handoff/new-contact-handoff-panel"
import { PredictiveListingCard } from "./components/predictive-listing-card"
import { getTopPredictiveSellers, listQueuedAutoTouches, type PredictiveSellerRow } from "@/app/actions/predictive-listing"
import { getAgentAtRiskTransactions, type AgentDealRisk } from "@/app/actions/deal-risk-agent"
import { ListingRiskWidget } from "./components/listing-risk-widget"
import { getAgentAtRiskListings, type AgentListingRisk } from "@/app/actions/listing-risk-agent"
import { getAgentUpcomingListingApptPreps, type ListingApptPrepRow } from "@/app/actions/listing-appointment-copilot"
import { RevenueProtectionHero } from "./components/revenue-protection-hero"
import { getAgentRevenueProtection, type AgentRevenueProtection } from "@/app/actions/revenue-protection"
import { IncomeForecastCard } from "./components/income-forecast-card"
import { getAgentIncomeForecast, type AgentIncomeForecast } from "@/app/actions/lifetime-npv"
import { AgentActionQueueCard } from "./components/agent-action-queue-card"
import { ConnectionHealthCard } from "./components/connection-health-card"
import { BrokerSelfHealPanel } from "@/app/dashboard/brokerage/components/command-center/broker-self-heal-panel"; import { BrokerExceptionCenter } from "@/app/dashboard/brokerage/components/command-center/broker-exception-center"
import { ApprovalsBanner } from "@/components/ApprovalsBanner"
import { MarketInsightWidget } from "@/app/components/dashboard/market-insight-widget"
import { SmarterWidget } from "@/app/components/dashboard/smarter-widget/smarter-widget"
import { SphereResonanceCard } from "@/app/components/heartbeat/sphere-resonance-card"
import { WealthAdvisorCard } from "@/app/components/heartbeat/wealth-advisor-card"
import { SmartQueue } from "@/app/components/heartbeat/smart-queue"
import AgentInsightsWidget from "@/app/dashboard/agent/components/agent-insights-widget"
import { AiInsightsFeedCard, type AiInsightRow } from "@/app/dashboard/agent/components/ai-insights-feed-card"
import PresentationReadyBanner from "@/app/dashboard/agent/components/presentation-ready-banner"
import { LearnThisWeekCard } from "@/app/components/learning/learn-this-week-card"
import { NpsSurveyCard } from "./components/nps-survey-card"
import { plainAiOffLine } from "@/lib/ai/ai-error"
import { NegotiationCoPilotCard } from "@/app/components/negotiation/negotiation-copilot-card"
import { getOpenAgentActions, type PortalStreamRow } from "@/app/actions/portal-stream"
import { AgentActionDispositionQueue } from "@/app/components/agent/AgentActionDispositionQueue"
import { formatDistanceToNow } from "date-fns"
import { FileText, Mic } from "lucide-react"
import { listResumableIntakeSessions, type DraftedIntakeSession, type ResumableIntakeSession } from "@/app/actions/voice-assistant/list-resumable-intake-sessions"
import { CalendarClock, ArrowRight, AlertTriangle, CheckCircle2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { ShieldAlert, AlertCircle, Clock } from "lucide-react"
import { ChevronDown } from "lucide-react"
import { getMyTimeToValue } from "@/app/actions/time-to-value"
import type { TimeToValueRead } from "@/lib/intelligence/time-to-value-radar"
import { CardDescription } from "@/components/ui/card"
import { Zap } from "lucide-react"
import { HotLeadCard } from "@/app/components/shared/HotLeadCard"
import { RefreshCw, Loader2 } from "lucide-react"
import { DollarSign, Users, Calendar, TrendingUp } from "lucide-react"
import { compactDollarsMoney, usdOrDash } from "@/lib/format/money"

// TOMBSTONE: app/dashboard/agent/components/agent-operating-radar.tsx merged here (its one importer); this file is the survivor.
interface AgentOperatingRadarProps {
  stats: {
    activeTransactions: number
    /** Null = no figure (no commission estimated on a deal in escrow) — the tile shows "—" and pendingGCINote, never $0. */
    pendingGCI: number | null
    pendingGCINote?: string | null
    /** Null = no figure (this year's closed deals have no commission recorded) — "—" and ytdGCINote, never $0. */
    ytdGCI: number | null
    ytdGCINote?: string | null
    contactCount: number
    /** CONTACTS created for this agent today (a converted lead counts once, as its contact). Agents see no lead KPI. */
    newContactsToday: number
    pendingTasks: number
    upcomingShowings: number
    activeListings?: number
  }
  loading: boolean
}

/**
 * WAVE 159 (lane FB): a money tile. Null is "no figure" — "—", and the tile's hint becomes the reason. Under $100K the exact
 * dollars (the same figure Coaching prints, e.g. "$22,572"); above it, thousands.
 */
function moneyTile(value: number | null | undefined): string {
  if (typeof value === "number" && Number.isFinite(value) && value >= 100_000) return compactDollarsMoney(value)
  return usdOrDash(value)
}

function AgentOperatingRadar({ stats, loading }: AgentOperatingRadarProps) {
  const tiles = [
    {
      icon: FileText,
      color: 'border-l-blue-500',
      iconColor: 'text-blue-600',
      href: '/dashboard/transactions',
      value: stats.activeTransactions,
      label: 'Active Deals',
      hint: 'Across all stages',
    },
    {
      icon: DollarSign,
      color: 'border-l-green-500',
      iconColor: 'text-green-700',
      href: '/dashboard/financials/agent',
      value: moneyTile(stats.pendingGCI),
      label: 'Pending Commission',
      hint: stats.pendingGCI == null ? (stats.pendingGCINote ?? 'No commission estimated yet') : 'Deals in escrow',
    },
    {
      icon: Users,
      color: 'border-l-purple-500',
      iconColor: 'text-purple-600',
      href: '/crm',
      value: stats.contactCount,
      label: 'Active Contacts',
      hint: 'Assigned to you',
    },
    // WAVE 159 QZ09 (lane QM1): this tile read "New Leads Today" and linked to the lead desk, over a number that was already
    // the agent's CONTACTS created today. Leads belong to the brokerage and an agent sees contacts only (CLAUDE.md §5), so
    // the tile says what it counts and opens the agent's own book.
    {
      icon: Zap,
      color: 'border-l-amber-500',
      iconColor: 'text-amber-700',
      href: '/crm',
      value: stats.newContactsToday,
      label: 'New Contacts Today',
      hint: 'Reach out first',
      showBadge: stats.newContactsToday > 0,
    },
    {
      icon: Calendar,
      color: 'border-l-teal-500',
      iconColor: 'text-teal-700',
      href: '/dashboard/listings',
      value: stats.upcomingShowings,
      label: 'Upcoming Showings',
      hint: 'Next 48 hours',
    },
    {
      icon: TrendingUp,
      color: 'border-l-emerald-500',
      iconColor: 'text-emerald-700',
      href: '/dashboard/financials/agent',
      value: moneyTile(stats.ytdGCI),
      label: 'YTD Gross',
      hint: stats.ytdGCI == null ? (stats.ytdGCINote ?? 'No commission recorded yet') : 'Recorded on deals closed this year',
    },
  ]

  if (loading) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {[...Array(6)].map((_, i) => (
          <Card key={i} className="animate-pulse gap-0 py-0">
            <CardContent className="p-4">
              <div className="h-16 bg-muted rounded" />
            </CardContent>
          </Card>
        ))}
      </div>
    )
  }

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
      {tiles.map((tile, idx) => (
        <Link key={idx} href={tile.href}>
          {/* Padded ONCE — the content's p-4. The card's own py-6 + gap-6 sat on top of it: 40 px of blank above the icon and
              below the hint in every tile (wave 159 round QZ pass 8, lane VF — the review's "large blank bands"). */}
          <Card className={`gap-0 py-0 border-l-4 ${tile.color} hover:shadow-md transition-shadow cursor-pointer h-full`}>
            <CardContent className="p-4">
              <div className="flex items-start justify-between">
                <tile.icon className={`h-5 w-5 ${tile.iconColor}`} />
                {tile.showBadge && (
                  <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                    New
                  </Badge>
                )}
              </div>
              <p className="text-2xl font-bold mt-2">{tile.value}</p>
              <p className="text-sm font-medium text-foreground">{tile.label}</p>
              <p className="text-xs text-muted-foreground">{tile.hint}</p>
            </CardContent>
          </Card>
        </Link>
      ))}
    </div>
  )
}


// TOMBSTONE: app/dashboard/agent/components/agent-command-strip.tsx merged here (its one importer); this file is the survivor.
interface AgentCommandStripProps {
  briefing: {
    market_pulse?: string
  } | null
  onRefreshBriefing: () => void
  refreshing: boolean
  /** The agent's book (the same figures Next Best Actions reads), once known. With no contacts and no deals the strip does not
   *  say the briefing "has your contacts and deals" (wave 159 round QZ, lane SA — the review, empty agent home). */
  bookSize?: { contacts: number; activeDeals: number }
  /** Drawn as Today's focus' last line (wave 159 round QZ pass 9, lane XA — the review: "View full briefing" and a SECOND refresh
   *  icon floated between two cards). The line and the link only: Today's focus' own refresh button refreshes the briefing too
   *  (app/dashboard/agent/page.tsx handleRefreshFocus), so this one is not drawn. */
  inFocusCard?: boolean
}

/**
 * The full-briefing strip: the market pulse line, a link to the whole briefing, and refresh.
 *
 * WAVE 159 (lane FB): it no longer REPEATS Today's focus. It used to print a second greeting under the page's own
 * "Welcome back, …" heading, the briefing's top action again as a headline, the same counts Today's focus already shows
 * ("1 contacts showing strong intent", "All active deals are healthy" — even with no deals at all — and "1 overdue actions"),
 * and the same priorities again as chips. Today's focus (TodaysFocusCard, from the same briefing) is where those live now.
 */
function AgentCommandStrip({ briefing, onRefreshBriefing, refreshing, bookSize, inFocusCard = false }: AgentCommandStripProps) {
  const emptyBook = !!bookSize && bookSize.contacts === 0 && bookSize.activeDeals === 0
  if (!briefing) {
    return (
      <div className="flex flex-col gap-3 rounded-2xl bg-muted/60 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p className="text-sm text-muted-foreground">Your full AI briefing is written when you ask for it.</p>
        <Button onClick={onRefreshBriefing} disabled={refreshing} className="w-full sm:w-auto">
          {refreshing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Generate today&apos;s briefing
        </Button>
      </div>
    )
  }

  // A QUIET TEXT ROW, not a banner (wave 159 round QZ pass 8, lane VF — the review: a loud blue gradient bar reading "Today's
  // briefing has your contacts and deals in one place" said nothing). TOMBSTONE: that sentence is gone; the link it framed
  // survives right here as the "View full briefing →" text link (and the briefing's content is Today's focus,
  // app/components/shell/todays-focus-card.tsx). A sentence is shown only when it says something: the market pulse, or —
  // with no contacts and no deals — why the briefing is thin (lane SA).
  const line = briefing.market_pulse
    ? <><span className="font-medium text-foreground">Market pulse: </span>{briefing.market_pulse.slice(0, 140)}{briefing.market_pulse.length > 140 ? "…" : ""}</>
    : emptyBook
      ? "Your briefing fills in once you add your first contact."
      : null
  return (
    <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm ${inFocusCard ? "" : "px-1"}`.trim()} data-briefing-link="" data-in-focus-card={inFocusCard ? "" : undefined}>
      {line && <p className="min-w-0 text-muted-foreground">{line}</p>}
      <div className={`${line ? "ml-auto " : ""}flex shrink-0 items-center gap-1`}>
        <Link href="/dashboard/briefing" className="inline-flex min-h-touch items-center font-medium text-primary underline underline-offset-2 hover:no-underline">
          View full briefing →
        </Link>
        {!inFocusCard && <Button
          variant="ghost"
          size="icon"
          aria-label="Refresh briefing"
          onClick={onRefreshBriefing}
          disabled={refreshing}
          className="text-muted-foreground"
        >
          {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
        </Button>}
      </div>
    </div>
  )
}


// TOMBSTONE: app/dashboard/agent/components/agent-hot-leads-panel.tsx merged here (its one importer); this file is the survivor.
interface HotLead {
  id: string
  score: number
  score_factors: Record<string, any>
  contacts: {
    id: string
    first_name: string
    last_name: string
    phone?: string
    email?: string
    source?: string
  } | null
}

interface AgentHotLeadsPanelProps {
  hotLeads: HotLead[]
  agentId: string
  onWhisperBridge: (contactId: string, context: string) => Promise<void>
  onAiVoiceCall: (contactId: string, triggerEvent: string) => Promise<void>
  callingId: string | null
  loading?: boolean
}

// WAVE 159 QZ09 (lane QM1): every row here is a CONTACT (a contact's score, app/actions/ai-auto-response.ts getHotLeads), and an
// agent works contacts, never leads — so the panel says "Hot Contacts Now". Agents see no lead KPI.
function AgentHotLeadsPanel({
  hotLeads,
  agentId,
  onWhisperBridge,
  onAiVoiceCall,
  callingId,
  loading
}: AgentHotLeadsPanelProps) {
  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Zap className="h-5 w-5 text-amber-600" />
            Hot Contacts Now
          </CardTitle>
          <CardDescription>These contacts are showing real buying signals right now.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-24 bg-muted rounded animate-pulse" />
          ))}
        </CardContent>
      </Card>
    )
  }

  if (hotLeads.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Zap className="h-5 w-5 text-amber-600" />
            Hot Contacts Now
          </CardTitle>
          <CardDescription>These contacts are showing real buying signals right now.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="text-center py-6">
            <CheckCircle2 className="h-10 w-10 text-green-600 mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">All high-intent contacts have been actioned — great work.</p>
            {/* Agents work CONTACTS — /leads is the broker/admin desk. */}
            <Link href="/crm" className="text-sm text-primary hover:underline mt-2 inline-block">
              View your contacts →
            </Link>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Zap className="h-5 w-5 text-amber-600" />
          Hot Contacts Now
        </CardTitle>
        <CardDescription>These contacts are showing real buying signals right now.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {hotLeads.map((lead) => (
          <HotLeadCard
            key={lead.id}
            lead={lead}
            compact={false}
            onWhisperBridge={onWhisperBridge}
            onAiVoiceCall={onAiVoiceCall}
            callingId={callingId}
          />
        ))}
      </CardContent>
    </Card>
  )
}


// TOMBSTONE: app/dashboard/agent/components/time-to-value-card.tsx merged here (its one importer); this file is the survivor.
/**
 * TIME-TO-VALUE CARD (shine #8) — the agent's own "hours your AI team saved
 * you" tile. Adoption story, benchmarked, methodology one tap away. Renders
 * always (a zero shows the fastest win), best-effort.
 */

const TONE: Record<string, string> = {
  ahead: "border-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/20",
  on_track: "border-blue-200 bg-blue-50/60 dark:bg-blue-950/20",
  behind: "border-amber-200 bg-amber-50/60 dark:bg-amber-950/20",
}

function TimeToValueCard() {
  const [data, setData] = useState<{ read: TimeToValueRead; line: string } | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    getMyTimeToValue().then((r) => { if (r.success) setData({ read: r.read, line: r.line }) }).catch(() => {})
  }, [])

  if (!data) return null
  return (
    // Padded once (p-4 inside): the card's py-6 + gap-6 left a blank band above and below the line (wave 159 round QZ pass 8, lane VF).
    <Card className={`gap-0 py-0 ${TONE[data.read.standing] ?? ""}`}>
      <CardContent className="p-4">
        <div className="flex items-start gap-3">
          <Clock className="h-5 w-5 text-primary mt-0.5 flex-shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm">{data.line}</p>
            <button
              onClick={() => setOpen((v) => !v)}
              className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              How this is measured <ChevronDown className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`} />
            </button>
            {open && <p className="mt-2 text-xs text-muted-foreground">{data.read.methodology}</p>}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}


// TOMBSTONE: app/dashboard/agent/components/deal-risk-widget.tsx merged here (its one importer); this file is the survivor.
/**
 * DealRiskWidget — agent dashboard surface for the deal-health-scan cron.
 * Surfaces transactions where the agent's deals have crossed into watch /
 * at_risk / critical risk levels with concise reasons + jump-to-detail.
 */

interface DealRiskWidgetProps {
  atRisk: AgentDealRisk[]
}

// WAVE 159 (159K1, COPY-AUDIT): a deal-health concern's category (deal_health_scores.score_components[].category) in words.
const RISK_CATEGORY_LABEL: Record<string, string> = {
  general: "General", financing: "Financing", inspection: "Inspection", appraisal: "Appraisal", title: "Title", timeline: "Timeline",
  deadline: "Deadline", deadlines: "Deadlines", documents: "Documents", communication: "Communication", contingency: "Contingency",
  contingencies: "Contingencies", closing: "Closing", compliance: "Compliance", engagement: "Client engagement", activity: "Activity",
}

const RISK_STYLES = {
  critical: {
    label: "Critical",
    badge: "bg-red-600 text-white",
    icon: <AlertCircle className="h-4 w-4 text-red-600" />,
  },
  at_risk: {
    label: "At Risk",
    badge: "bg-orange-700 text-white",
    icon: <AlertTriangle className="h-4 w-4 text-orange-600" />,
  },
  watch: {
    label: "Watch",
    badge: "bg-amber-700 text-white",
    icon: <ShieldAlert className="h-4 w-4 text-amber-600" />,
  },
  healthy: {
    label: "Healthy",
    badge: "bg-green-700 text-white",
    icon: <ShieldAlert className="h-4 w-4 text-green-600" />,
  },
} as const

function DealRiskWidget({ atRisk }: DealRiskWidgetProps) {
  if (atRisk.length === 0) return null

  return (
    <Card className="border-orange-200 dark:border-orange-900">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-orange-600" />
            Transactions at Risk
          </CardTitle>
          <Badge variant="outline" className="text-[10px]">
            {atRisk.length} open
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          Active transactions where deal-health monitoring detected issues.
          Click through to see proactive interventions.
        </p>
      </CardHeader>
      <CardContent className="space-y-2">
        {atRisk.map((d) => {
          const style = RISK_STYLES[d.riskLevel]
          return (
            <Link
              key={d.transactionId}
              href={`/dashboard/transactions/${d.transactionId}`}
              className="block"
            >
              <div className="flex items-start justify-between gap-3 p-3 border rounded-lg bg-card hover:bg-muted/40 transition">
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  {style.icon}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm truncate">
                        {d.propertyAddress ?? d.contactName ?? "Transaction"}
                      </span>
                      <Badge className={`text-[10px] ${style.badge}`}>{style.label}</Badge>
                      {d.scoreDelta != null && d.scoreDelta < 0 && (
                        <Badge variant="outline" className="text-[10px] text-red-600">
                          {d.scoreDelta} pts
                        </Badge>
                      )}
                      {d.openInterventions > 0 && (
                        <Badge variant="outline" className="text-[10px]">
                          {d.openInterventions} action{d.openInterventions === 1 ? "" : "s"}
                        </Badge>
                      )}
                    </div>
                    {d.contactName && d.propertyAddress && (
                      <p className="text-xs text-muted-foreground mt-0.5 truncate">
                        {d.contactName}
                      </p>
                    )}
                    {d.topConcerns.length > 0 && (
                      <ul className="text-xs text-muted-foreground mt-1 space-y-0.5">
                        {d.topConcerns.slice(0, 2).map((c, idx) => (
                          <li key={idx} className="truncate">
                            • <span className="font-medium">{plainLabel(RISK_CATEGORY_LABEL, c.category, "Risk")}:</span> {c.message}
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground mt-1">
                      <Clock className="h-3 w-3" />
                      Score: {Math.round(d.healthScore)}/100
                    </div>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0 mt-1" />
              </div>
            </Link>
          )
        })}
      </CardContent>
    </Card>
  )
}


// TOMBSTONE: app/dashboard/agent/components/listing-appt-prep-widget.tsx merged here (its one importer); this file is the survivor.
/**
 * ListingApptPrepWidget — surfaces upcoming listing-appointment-prep runs.
 *
 * Sits on the agent dashboard. Each row shows the prep readiness %, the
 * appointment countdown, and a click-through to the full Co-Pilot panel.
 */

interface Props {
  preps: ListingApptPrepRow[]
}

function ListingApptPrepWidget({ preps }: Props) {
  if (preps.length === 0) return null

  return (
    <Card className="border-indigo-200 dark:border-indigo-900">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-indigo-500" />
            Upcoming Listing Appointments
          </CardTitle>
          <Badge variant="outline" className="text-[10px]">{preps.length}</Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          Auto-prep chain: CMA → presentation → chapter videos → drip. Review and mark ready before each appointment.
        </p>
      </CardHeader>
      <CardContent className="space-y-2">
        {preps.map((p) => {
          const countdown =
            p.daysUntil == null ? null :
            p.daysUntil < 0     ? `${Math.abs(p.daysUntil)}d ago` :
            p.daysUntil === 0   ? "today" :
                                  `${p.daysUntil}d to go`
          const countdownStyle =
            p.daysUntil == null ? "bg-gray-100 text-gray-700" :
            p.daysUntil <= 1    ? "bg-red-100 text-red-700" :
            p.daysUntil <= 3    ? "bg-amber-100 text-amber-700" :
                                  "bg-indigo-100 text-indigo-700"

          return (
            <Link
              key={p.runId}
              href={`/dashboard/listing-appointments/${p.runId}`}
              className="block"
            >
              <div className="flex items-start justify-between gap-3 p-3 border rounded-lg bg-card hover:bg-muted/40 transition">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm truncate">
                      {p.contactName ?? "Contact"}
                    </span>
                    {countdown && (
                      <Badge className={cn("text-[10px]", countdownStyle)}>
                        {countdown}
                      </Badge>
                    )}
                    {p.status === "completed" ? (
                      <Badge variant="outline" className="text-[10px] text-emerald-700 border-emerald-300 gap-0.5">
                        <CheckCircle2 className="h-2.5 w-2.5" /> ready
                      </Badge>
                    ) : p.blockedOn ? (
                      <Badge variant="outline" className="text-[10px] text-amber-700 border-amber-300 gap-0.5">
                        <AlertTriangle className="h-2.5 w-2.5" /> {p.blockedOn}
                      </Badge>
                    ) : null}
                  </div>
                  {p.propertyAddress && (
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">{p.propertyAddress}</p>
                  )}
                  {p.appointmentDate && (
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {new Date(p.appointmentDate).toLocaleString(undefined, {
                        weekday: "short", month: "short", day: "numeric",
                        hour: "numeric", minute: "2-digit",
                      })}
                    </p>
                  )}
                  {/* Readiness bar */}
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden max-w-[160px]">
                      <div
                        className={cn(
                          "h-full transition-all",
                          p.readyPercent >= 100 ? "bg-emerald-500" :
                          p.readyPercent >= 50  ? "bg-indigo-500" :
                                                  "bg-amber-500",
                        )}
                        style={{ width: `${p.readyPercent}%` }}
                      />
                    </div>
                    <span className="text-[11px] text-muted-foreground tabular-nums">{p.readyPercent}%</span>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0 mt-1" />
              </div>
            </Link>
          )
        })}
      </CardContent>
    </Card>
  )
}


// TOMBSTONE: app/dashboard/agent/components/resume-intake-card.tsx merged here (its one importer); this file is the survivor.
/**
 * <ResumeIntakeCard> — the "pick up where you left off" widget for voice
 * intakes. Mirrors open-actions-card.tsx: client component, useEffect → server
 * action, null while loading (no flash), null on empty (the card earns its
 * space only when there is something to resume).
 *
 * Each row deep-links into /mobile/voice with ?resume=<id>&mode=<intake_type>;
 * the page re-verifies ownership server-side before threading the session.
 */
function ResumeIntakeCard() {
  const [sessions, setSessions] = useState<ResumableIntakeSession[] | null>(null)
  /** Finished intakes and the packet each produced — workflow_intake_sessions.document_id. */
  const [drafted, setDrafted] = useState<DraftedIntakeSession[]>([])

  useEffect(() => {
    let cancelled = false
    listResumableIntakeSessions()
      .then((r) => {
        if (cancelled || !r.ok) return
        setSessions(r.sessions ?? [])
        setDrafted(r.drafted ?? [])
      })
      .catch(() => {
        if (!cancelled) setSessions([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (sessions == null) return null                              // initial load — no flash
  if (sessions.length === 0 && drafted.length === 0) return null // nothing to show — hide

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center gap-2">
          <Mic className="h-4 w-4" />
          {sessions.length > 0 ? "Unfinished voice intakes" : "Recent voice intakes"}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {sessions.map((s) => (
          <Link
            key={s.id}
            href={`/mobile/voice?resume=${s.id}&mode=${s.intakeType}`}
            className="flex items-center justify-between gap-3 rounded-lg border p-3 hover:bg-muted/40 transition-colors"
          >
            <div className="min-w-0">
              <p className="text-sm font-medium">
                Unfinished {s.intakeType} intake
              </p>
              <p className="text-xs text-muted-foreground truncate">
                {s.contactName ?? s.propertyAddress ?? "No contact yet"}
                {" · "}
                {formatDistanceToNow(new Date(s.updatedAt), { addSuffix: true })}
              </p>
            </div>
            {s.status === "ready_to_draft" ? (
              <Badge className="shrink-0 bg-emerald-100 text-emerald-800">Ready to finalize</Badge>
            ) : (
              <Badge className="shrink-0 bg-amber-100 text-amber-800">Needs more info</Badge>
            )}
          </Link>
        ))}

        {/* THE FINISHED ONES. workflow_intake_sessions.document_id, read back at
            last: the packet a completed voice intake produced. The spoken response
            promised to open it; before this, navigating away lost the route to it
            entirely. Only sessions that actually carry a document are listed. */}
        {drafted.map((d) => (
          <Link
            key={d.id}
            href={d.documentHref}
            className="flex items-center justify-between gap-3 rounded-lg border p-3 hover:bg-muted/40 transition-colors"
          >
            <div className="min-w-0">
              <p className="text-sm font-medium flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5" /> {d.intakeType === "offer" ? "Offer" : "Listing"} packet ready
              </p>
              <p className="text-xs text-muted-foreground truncate">
                {d.contactName ?? d.propertyAddress ?? "No contact"}
                {" · "}
                {formatDistanceToNow(new Date(d.updatedAt), { addSuffix: true })}
              </p>
            </div>
            <Badge className="shrink-0 bg-blue-100 text-blue-800">Open packet</Badge>
          </Link>
        ))}
      </CardContent>
    </Card>
  )
}


// TOMBSTONE: app/dashboard/agent/components/open-actions-card.tsx merged here (its one importer); this file is the survivor.
/**
 * <OpenActionsCard> — client component that hydrates open agent-action
 * items via the brokerage-wide getOpenAgentActions reader.
 *
 * Mounted near the top of the agent dashboard so the first thing the
 * agent sees on Monday morning is the list of actions the kernel decided
 * need attention — each clearable with one keystroke (Done manually /
 * Do now / Let AI / Dismiss).
 *
 * Hides entirely on inbox-zero.
 */
function OpenActionsCard() {
  const [rows, setRows] = useState<PortalStreamRow[] | null>(null)

  useEffect(() => {
    let cancelled = false
    getOpenAgentActions({ limit: 10 })
      .then((r) => {
        if (!cancelled && r.success) setRows(r.rows ?? [])
      })
      .catch(() => {
        if (!cancelled) setRows([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (rows == null) return null      // initial load — no flash
  if (rows.length === 0) return null // inbox zero — hide

  return (
    <AgentActionDispositionQueue
      rows={rows}
      title="What needs your attention"
    />
  )
}


// WAVE 159 (159K1, COPY-AUDIT): a deal milestone in words — the stored key (transaction_milestones.milestone_name) is never
// shown. A name the map does not know reads as a sentence; a missing one falls through to the description.
const MILESTONE_LABEL: Record<string, string> = {
  earnest_money: "Earnest money", earnest_money_deposited: "Earnest money deposited", inspection: "Inspection",
  inspection_scheduled: "Inspection scheduled", inspection_completed: "Inspection done", inspection_deadline: "Inspection deadline",
  appraisal: "Appraisal", appraisal_ordered: "Appraisal ordered", appraisal_completed: "Appraisal done", appraisal_deadline: "Appraisal deadline",
  financing: "Financing", financing_contingency: "Financing contingency", loan_approval: "Loan approval", clear_to_close: "Clear to close",
  clear_to_close_received: "Clear to close received", title_commitment: "Title commitment", final_walkthrough: "Final walk-through",
  final_walkthrough_scheduled: "Final walk-through scheduled", closing: "Closing", closing_scheduled: "Closing scheduled",
  closing_disclosure: "Closing disclosure", contract_signed: "Contract signed",
}
function milestoneLabel(name: string | null | undefined): string | null {
  if (!name) return null
  if (MILESTONE_LABEL[name]) return MILESTONE_LABEL[name]
  const words = name.replace(/[_-]+/g, " ").trim().toLowerCase()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : null
}

export default function AgentDashboard() {
  const [loading, setLoading] = useState(true)
  const [agentName, setAgentName] = useState("Agent")
  const [agentId, setAgentId] = useState("")
  const [brokerageId, setBrokerageId] = useState("")
  // WAVE 159 (lane FB): the money figures are `number | null` — null is "no figure", shown as "—" with its note, never $0.
  // Both come from getAgentStats, which reads THE ONE FOLD (lib/finance/commission-leak-policy.ts foldOwnCommission) that the
  // coaching brief's production line reads too.
  const [stats, setStats] = useState<{
    activeTransactions: number
    pendingGCI: number | null
    pendingGCINote: string | null
    ytdGCI: number | null
    ytdGCINote: string | null
    contactCount: number
    newContactsToday: number
    pendingTasks: number
    upcomingShowings: number
  }>({
    activeTransactions: 0,
    pendingGCI: null,
    pendingGCINote: null,
    ytdGCI: null,
    ytdGCINote: null,
    contactCount: 0,
    newContactsToday: 0,
    pendingTasks: 0,
    upcomingShowings: 0
  })
  // True once the agent's contact and deal counts were read cleanly — only then may an empty card say "No contacts yet".
  const [bookKnown, setBookKnown] = useState(false)
  const [pendingDeals, setPendingDeals] = useState<Array<{ id: string | null; address: string | null; closeDate: string | null; figure: { amount: number; basis: string } | null }>>([])
  const [briefing, setBriefing] = useState<any>(null)
  const [userTypeBrief, setUserTypeBrief] = useState<UserTypeBrief | null>(null)
  // WAVE 159 (159K1): the brief's own state, so the card's place says "loading" or "could not load" instead of vanishing.
  const [briefError, setBriefError] = useState<string | null>(null)
  const [briefRefreshing, setBriefRefreshing] = useState(false)
  const [showings, setShowings] = useState<any[]>([])
  const [transactions, setTransactions] = useState<any[]>([])
  const [anniversaries, setAnniversaries] = useState<any[]>([])
  const [lifeChanges, setLifeChanges] = useState<any[]>([])
  const [commissions, setCommissions] = useState<any[]>([])
  const [monthlyExpenses, setMonthlyExpenses] = useState<any[]>([])
  const [hotLeads, setHotLeads] = useState<any[]>([])
  const [predictedSellers, setPredictedSellers] = useState<PredictiveSellerRow[]>([])
  const [queuedAutoTouches, setQueuedAutoTouches] = useState<Array<{
    id: string
    contactId: string
    contactName: string
    channel: string | null
    scheduledSendAt: string | null
    triggeringPlsScore: number | null
    triggeringSignals: Array<{ key: string; label: string }> | null
  }>>([])
  const [userId, setUserId] = useState("")
  const [atRiskTxns, setAtRiskTxns] = useState<AgentDealRisk[]>([])
  const [atRiskListings, setAtRiskListings] = useState<AgentListingRisk[]>([])
  const [upcomingListingPreps, setUpcomingListingPreps] = useState<ListingApptPrepRow[]>([])
  // undefined = not read yet (nothing is drawn for it); null = read, nothing there (a row in "Nothing to show yet"); refused = the
  // read failed, and the row says so instead of "not scanned yet" / "not run yet" (wave 159 round QZ pass 7, lane UA).
  const [revenueProtection, setRevenueProtection] = useState<AgentRevenueProtection | null | undefined>(undefined)
  const [revenueProtectionRefused, setRevenueProtectionRefused] = useState(false)
  const [incomeForecast, setIncomeForecast] = useState<AgentIncomeForecast | null | undefined>(undefined)
  const [incomeForecastRefused, setIncomeForecastRefused] = useState(false)
  // THE "NOTHING TO SHOW YET" STRIP (wave 159 round QZ pass 7, lane UA — the review: about 7 of ~20 cards on this page carried no
  // fact). A card with nothing to show hands its one row here (onQuiet) and draws nothing in its own place; the strip below the
  // two-column flow lists them, one line and one step each. Keyed by the card; a card with something again takes its row back.
  const [quietRows, setQuietRows] = useState<Record<string, QuietRow>>({})
  const reportQuiet = useCallback((key: string, row: QuietRow | null) => {
    setQuietRows((prev) => {
      if (!row) {
        if (!(key in prev)) return prev
        const next = { ...prev }
        delete next[key]
        return next
      }
      const had = prev[key]
      if (had && had.title === row.title && had.line === row.line && had.action?.href === row.action?.href) return prev
      return { ...prev, [key]: row }
    })
  }, [])
  const [actionPlans, setActionPlans] = useState<any[]>([])
  /**
   * §1.2 — the reader for ai_autopilot_actions.executed_at. null means the
   * count could not be read (a refusal), which is NOT the same as zero and is
   * rendered differently.
   */
  const [autopilotResolvedToday, setAutopilotResolvedToday] = useState<number | null>(0)
  const [aiInsights, setAiInsights] = useState<AiInsightRow[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const [callingId, setCallingId] = useState<string | null>(null)
  const [motivatedSellers, setMotivatedSellers] = useState<any[]>([])
  const [gameplan, setGameplan] = useState<any>(null)
  const [gameplanLoading, setGameplanLoading] = useState(false)
  // Gameplan rows were read-only text. runCopilotTask turns each one into the
  // action it names, through the single copilot executor (executeCopilotTask ->
  // initiateWhisperBridge / sendPropertyMatches / checkTransactionDeadlines).
  const [copilotTaskId, setCopilotTaskId] = useState<string | null>(null)
  // LOOSE ENDS — suggestNextActions is the deterministic counterpart to the
  // LLM-written briefing: unanswered inbound messages, showings still missing
  // feedback, and clients who have not been contacted in 14+ days, each with the
  // ids behind them. It was complete and had no caller anywhere in the repo.
  const [nextActions, setNextActions] = useState<Array<{
    type: string
    priority: string
    action: string
    contact_ids?: string[]
    showing_ids?: string[]
  }>>([])
  // Per-contact "why is this person on my list" read (analyzeContactPriority).
  const [priorityById, setPriorityById] = useState<Record<string, {
    priority: string
    score: number
    factors: string[]
    recommended_action: string
  }>>({})
  const [priorityLoadingId, setPriorityLoadingId] = useState<string | null>(null)
  const [scanningMilestones, setScanningMilestones] = useState(false)

  useEffect(() => {
    const loadData = async () => {
      try {
        // 1. Get authenticated user
        const supabase = createClient()
        const { data: { user } } = await supabase.auth.getUser()
        
        if (!user) {
          setLoading(false)
          return
        }

        // 2. Get user profile
        const { data: profile } = await supabase
          .from("users")
          .select("first_name, last_name")
          .eq("id", user.id)
          .maybeSingle()

        if (profile?.first_name) {
          setAgentName(profile.first_name)
        }

        // 3. Get agent row
        const { data: agentRow } = await supabase
          .from("agents")
          .select("id, brokerage_id")
          .eq("user_id", user.id)
          .maybeSingle()

        if (agentRow) {
          setAgentId(agentRow.id)
          setBrokerageId(agentRow.brokerage_id)
          setUserId(user.id)

          // Predictive Listing Score — top 5 likely sellers + queued auto-touches
          getTopPredictiveSellers({
            agentId: agentRow.id,
            brokerageId: agentRow.brokerage_id,
            limit: 5,
          })
            .then(setPredictedSellers)
            .catch(() => setPredictedSellers([]))

          listQueuedAutoTouches({
            agentId: agentRow.id,
            brokerageId: agentRow.brokerage_id,
          })
            .then(setQueuedAutoTouches)
            .catch(() => setQueuedAutoTouches([]))

          // Deal Risk Radar — at-risk + critical transactions for this agent
          getAgentAtRiskTransactions({
            agentId: agentRow.id,
            brokerageId: agentRow.brokerage_id,
            limit: 5,
          })
            .then(setAtRiskTxns)
            .catch(() => setAtRiskTxns([]))

          // Listing Risk Radar — at-risk + critical active listings for this agent
          getAgentAtRiskListings({
            agentId: agentRow.id,
            brokerageId: agentRow.brokerage_id,
            limit: 5,
          })
            .then(setAtRiskListings)
            .catch(() => setAtRiskListings([]))

          // Listing Appointment Co-Pilot — upcoming preps (running or completed in last 7d)
          // `agentId` here is the auth user id, since workflow_runs.agent_user_id
          // is the users(id) reference (not agents.id).
          getAgentUpcomingListingApptPreps({
            agentId: user.id,
            limit: 5,
          })
            .then(setUpcomingListingPreps)
            .catch(() => setUpcomingListingPreps([]))

          // Revenue Protection Score — latest quarterly snapshot for this agent
          getAgentRevenueProtection({ agentId: user.id })
            .then((r) => { setRevenueProtectionRefused(!r.success); setRevenueProtection(r.data ?? null) })
            .catch(() => { setRevenueProtectionRefused(true); setRevenueProtection(null) })

          // Income Forecast — latest 30/60/90 projection + sphere referral expected.
          // The action takes the agent seat and the tenant from the SESSION: it has no agent parameter (a users id
          // here never matched its agents(id) column, so the card was always empty).
          getAgentIncomeForecast()
            .then((r) => { setIncomeForecastRefused(!r.success); setIncomeForecast(r.data ?? null) })
            .catch(() => { setIncomeForecastRefused(true); setIncomeForecast(null) })
        }

        // 4. Calculate month start
        const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
          .toISOString().split('T')[0]

        // 5. Load action plans from activities table.
        // This sat OUTSIDE the `if (agentRow)` block above and re-reached for
        // agentRow?.id — with no agents row the filter matched nothing and the
        // agent's "next actions" feed rendered empty, which reads as "you are
        // all caught up" rather than "we could not look this up".
        const { data: plans } = agentRow?.id ? await supabase
          .from("activities")
          .select("id, title, description, priority, contact_id")
          .eq("agent_id", agentRow.id)
          .eq("activity_type", "agent_action_plan")
          .eq("status", "pending")
          .order("created_at", { ascending: false })
          .limit(5) : { data: null }

        // 5b. Merge queued AI Autopilot next-actions (open-house follow-ups from
        // lib/kernel/open-house.ts) into the same suggestions feed — labeled by
        // source. ai_autopilot_actions.agent_id references agents.id.
        let autopilotPlans: any[] = []
        if (agentRow?.id) {
          // ORPHAN DOCTRINE §1.2 (2026-09-04) — `metadata` joined this select.
          // lib/kernel/open-house.ts:558/674 writes the whole substance of an
          // open-house follow-up into it — the AI-DRAFTED MESSAGE
          // (`suggested_message`), the attendee's interest level, the open house
          // it came from — and nothing read any of it. So the agent was shown a
          // one-line "Send follow-up: Dana" while the message the platform had
          // already written for them sat in a column with no reader, and the
          // check-in score that decides how urgent it is was invisible.
          const { data: autopilotActions, error: autopilotError } = await supabase
            .from("ai_autopilot_actions")
            .select("id, title, description, priority, action_type, entity_type, entity_id, scheduled_for, metadata")
            .eq("agent_id", agentRow.id)
            .eq("status", "pending")
            .order("scheduled_for", { ascending: true })
            .limit(5)

          if (!autopilotError && autopilotActions) {
            autopilotPlans = autopilotActions.map((a: any) => {
              const meta = (a.metadata ?? {}) as Record<string, unknown>
              const suggested = typeof meta.suggested_message === "string" ? meta.suggested_message : null
              const interest = typeof meta.interest_level === "number" ? meta.interest_level : null
              return {
                id: a.id,
                title: a.title || plainLabel({}, a.action_type, "Suggested action"),
                // The drafted message IS the description when one exists; the
                // generic description is the fallback, never the other way round.
                description: suggested || a.description || undefined,
                priority: a.priority || undefined,
                contact_id: a.entity_type === "contact" ? a.entity_id : null,
                // `source` stays the EXACT literal "AI Autopilot": the card
                // matches on it to decide whether to offer the executed/skipped
                // buttons (agent-next-best-actions.tsx:146), so decorating it
                // with the interest score would have silently removed the only
                // way to resolve these rows. The score travels beside it.
                source: "AI Autopilot",
                sourceDetail: interest !== null ? `interest ${interest}/5` : undefined,
              }
            })
          }

          // §1.2 — `executed_at`, written by app/actions/open-house-kernel.ts:438
          // when an agent marks a suggestion executed or skipped, was read by
          // nobody: the feed could only ever show what is still PENDING, so an
          // agent who cleared every suggestion saw the same empty list as one
          // whose autopilot never produced any. A refused read is logged, not
          // rendered as "you did nothing" (§4).
          const dayAgo = new Date(Date.now() - 86_400_000).toISOString()
          const { count: resolvedToday, error: resolvedError } = await supabase
            .from("ai_autopilot_actions")
            .select("id", { count: "exact", head: true })
            .eq("agent_id", agentRow.id)
            .gte("executed_at", dayAgo)
          if (resolvedError) {
            console.error("[agent-dashboard] autopilot resolved-count read refused:", resolvedError.message)
            setAutopilotResolvedToday(null)
          } else {
            setAutopilotResolvedToday(resolvedToday ?? 0)
          }
        }

        // 5c. Pending FOLLOW-UPS from the same `activities` table — the half of
        // it this feed had never read. Step 5 above filters
        // activity_type='agent_action_plan'; every followup / callback / reminder
        // / task row that logActivity (app/actions/activities.ts) writes is a
        // DISJOINT activity_type, so those rows were being written and never
        // shown anywhere. An agent who scheduled a callback saw it nowhere.
        //
        // Read through the gated action rather than a fourth inline query: it
        // resolves the agent from the SESSION and refuses a mismatch, and it
        // brings the contact along so the card can say who the callback is with.
        let followupPlans: any[] = []
        // agentRow.id, NOT user.id. `activities.agent_id` is AGENTS-class (the
        // same id steps 5 and 5b filter on) and getPendingFollowups compares the
        // argument against the session's resolved agents.id — handing it a
        // users.id would come back "Forbidden" for the agent's own follow-ups.
        if (agentRow?.id) {
          const followupRes = await getPendingFollowups(agentRow.id, 5)
          if (followupRes.error) {
            // Same posture as the insights feed below: this page has no error
            // surface for its dashboard reads, so a refusal is logged rather
            // than rendered as an empty "you are all caught up".
            console.error("[v0] pending follow-ups read refused:", followupRes.error)
          } else {
            followupPlans = (followupRes.followups || []).map((f: any) => ({
              id: f.id,
              title:
                f.title ||
                [f.activity_type ? plainLabel({}, f.activity_type) : null, f.contacts?.first_name, f.contacts?.last_name]
                  .filter(Boolean)
                  .join(" ") ||
                "Follow-up",
              description: f.description || undefined,
              priority: f.priority || undefined,
              contact_id: f.contact_id ?? null,
              source: "Follow-up",
            }))
          }
        }

        setActionPlans([...(plans || []), ...autopilotPlans, ...followupPlans])

        // 5c. AI Insights feed — writers (app/actions/ai-predictions.ts) insert
        // insight_title/insight_description and almost always leave agent_id
        // null, so unattributed rows are deliberately INCLUDED: an insight about
        // a transaction or a market shift belongs to the desk, not to one agent.
        //
        // THE BROKERAGE PREDICATE IS THIS QUERY'S ONLY TENANT BOUNDARY, and it is
        // stated here rather than assumed of RLS. The policy on ai_insights is
        // `brokerage_id IS NULL OR brokerage_id = current_user_brokerage_id()`,
        // so the database admits every untenanted row from every tenant — the
        // widening above would have widened ACROSS brokerages, not within one.
        // agents.brokerage_id is NOT NULL and is already loaded above, so the
        // filter is `.eq`, which also excludes brokerage_id IS NULL: the 64
        // pre-rollout rows that nothing records a tenant for stay out of the
        // feed rather than being shown to whoever loads the page first.
        //
        // actionable_steps / entity_type / entity_id: every one of the eleven
        // ai_insights writers in app/actions/ai-predictions.ts records WHAT the
        // insight is about and WHAT TO DO about it, and until this select the
        // feed showed only title/description — the "do this next" half of every
        // insight was written and never read. The card turns entity_type +
        // entity_id into a deep link (see insightEntityHref in the card).
        if (agentRow?.id && agentRow?.brokerage_id) {
          const { data: insightRows, error: insightsError } = await supabase
            .from("ai_insights")
            .select("id, insight_type, insight_title, insight_description, priority, estimated_impact, created_at, actionable_steps, entity_type, entity_id")
            .eq("brokerage_id", agentRow.brokerage_id)
            .or(`agent_id.eq.${agentRow.id},agent_id.is.null`)
            .order("created_at", { ascending: false })
            .limit(8)

          // supabase-js RESOLVES a refused read, so `insightsError` is the only
          // thing that tells a refusal apart from an empty feed. This page has no
          // error surface for its dashboard reads (every one of them uses this
          // same `if (!error && data)` shape and the card simply hides when
          // empty), so the shape is left alone and the refusal is logged the way
          // this file logs its other failures — a silently empty feed is at least
          // no longer silent in the console.
          if (insightsError) {
            console.error("[v0] AI insights feed read refused:", insightsError.message)
          } else if (insightRows) {
            setAiInsights(insightRows)
          }
        }

        // 6. Load all data in parallel
        const results = await Promise.allSettled([
          getAgentStats(user.id),
          getTodaysBriefing(),
          getUpcomingShowings(),
          getActiveTransactions(),
          getUpcomingAnniversaries(),
          // WAVE 159 (lane FB): called WITHOUT the tenant, this always answered "Valid brokerageId is required", so the card's
          // pending total read $0. It now names the session's own brokerage (the kernel queue refuses any other) and this agent,
          // and feeds only the "awaiting payout" line — the money totals come from getAgentStats' one fold.
          getCommissionRecords({ brokerageId: agentRow?.brokerage_id ?? undefined, agentId: agentRow?.id ?? undefined, status: 'pending' }),
          // pass 12: scope to this agent's book — business_expenses.agent_id is
          // agents.id; unscoped, the read leaned on RLS breadth instead of intent.
          getExpenses({ agentId: agentRow?.id, startDate: monthStart }),
          getHotLeads(10),
          getRecentLifeChanges(agentRow?.id, 7).catch(() => []),
          getMotivatedSellers({ min_score: 60 }).catch(() => null),
          getUserTypeBrief({ userType: "agent" }),
        ])

        // 7. Unpack results
        if (results[0].status === 'fulfilled' && results[0].value) {
          const agentStats = results[0].value
          setStats(prev => ({
            ...prev,
            activeTransactions: agentStats.activeDeals || 0,
            // No `|| 0`: a null figure is "not recorded" and must reach the tile as null (it shows "—" and the note).
            pendingGCI: agentStats.pendingGCI ?? null,
            pendingGCINote: agentStats.pendingGCINote ?? null,
            ytdGCI: agentStats.ytdGCI ?? null,
            ytdGCINote: agentStats.ytdGCINote ?? null,
            contactCount: agentStats.contactCount || 0,
            newContactsToday: agentStats.newContactsToday || 0,
            pendingTasks: agentStats.pendingTasks || 0
          }))
          setPendingDeals(agentStats.pendingDeals ?? [])
          const degradedReads: string[] = agentStats.degraded ?? []
          setBookKnown(!["contacts", "transactions", "no agent on this session", "not your numbers"].some((d) => degradedReads.includes(d)))
        }

        if (results[1].status === 'fulfilled' && results[1].value) {
          setBriefing(results[1].value.briefing || null)
        }

        if (results[2].status === 'fulfilled' && results[2].value) {
          const showingsData = results[2].value.showings || []
          setShowings(showingsData)
          setStats(prev => ({
            ...prev,
            upcomingShowings: showingsData.length
          }))
        }

        if (results[3].status === 'fulfilled' && results[3].value) {
          setTransactions(results[3].value.transactions || [])
        }

        if (results[4].status === 'fulfilled' && results[4].value) {
          const annivResult = results[4].value as any
          setAnniversaries(annivResult.success ? (annivResult.anniversaries ?? []) : [])
        }

        if (results[5].status === 'fulfilled' && results[5].value) {
          setCommissions(results[5].value.commissions || [])
        }

        if (results[6].status === 'fulfilled' && results[6].value) {
          const expResult = results[6].value as any
          setMonthlyExpenses(expResult.success && expResult.expenses ? expResult.expenses : [])
        }

        if (results[7].status === 'fulfilled' && results[7].value) {
          setHotLeads(results[7].value.leads || [])
        }

        if (results[8].status === 'fulfilled' && results[8].value) {
          setLifeChanges(results[8].value || [])
        }

        if (results[9].status === 'fulfilled' && results[9].value) {
          const sellersResult = results[9].value as any
          setMotivatedSellers(sellersResult?.sellers ?? [])
        }

        // UserTypeBrief — feeds TodaysFocusCard with the play-aloud button.
        // Parallel to the legacy DailyBriefing loaded above.
        if (results[10].status === 'fulfilled' && results[10].value) {
          const briefResult = results[10].value as { brief?: UserTypeBrief | null; error?: string }
          setUserTypeBrief(briefResult.brief ?? null)
          setBriefError(briefResult.brief ? null : (briefResult.error ? "Today's brief could not be built." : "Today's brief is not ready yet."))
        } else {
          setBriefError("Today's brief could not be loaded.")
        }

      } catch (error) {
        console.error("[v0] Error loading agent dashboard:", error)
      } finally {
        setLoading(false)
      }
    }

    loadData()

    // Load gameplan independently — doesn't block main render
    const loadGameplan = async () => {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      setGameplanLoading(true)
      try {
        const result = await generateDailyGameplan(user.id)
        setGameplan(result)
      } catch {
        // non-critical — don't surface error
      } finally {
        setGameplanLoading(false)
      }

      // Loose ends ride alongside the gameplan — same identity, same card.
      try {
        const { suggestions } = await suggestNextActions(user.id)
        setNextActions(suggestions ?? [])
      } catch {
        // non-critical — the gameplan still renders without it
      }
    }
    loadGameplan()
  }, [])

  /**
   * ONE executor for every gameplan row. executeCopilotTask is the copilot's
   * task dispatcher — it delegates to the canonical lanes rather than
   * re-implementing them (call_hot_lead -> initiateWhisperBridge, the single
   * agent->contact calling lane; check_transaction_status -> the milestone
   * deadline reader). The result is READ, so a refusal is shown rather than
   * reported as done.
   *
   * ID CLASSES, verified against generateDailyGameplan's own queries:
   *   people_to_call rows are `contacts` rows      -> contacts.id
   *   deals_to_protect rows are transaction_milestones -> .transaction_id
   */
  const runCopilotTask = useCallback(
    async (key: string, taskType: string, params: Record<string, any>) => {
      setCopilotTaskId(key)
      try {
        const res: any = await executeCopilotTask(key, taskType, params)
        if (res?.success) {
          toast.success(res.message ?? "Done")
        } else {
          toast.error(res?.error ?? "That action did not run")
        }
      } catch (err: any) {
        toast.error(err?.message ?? "That action did not run")
      } finally {
        setCopilotTaskId(null)
      }
    },
    [],
  )

  /**
   * "Why is this person on my call list?" — analyzeContactPriority scores the
   * contact from live signals (recent property activity, recent replies,
   * timeline urgency) and names the factors plus the recommended action. The
   * gameplan listed names with no reason attached; this is the reason.
   */
  const explainContactPriority = useCallback(async (contactId: string) => {
    setPriorityLoadingId(contactId)
    try {
      const result = await analyzeContactPriority(contactId)
      setPriorityById((prev) => ({ ...prev, [contactId]: result }))
    } catch (err: any) {
      toast.error(err?.message ?? "Could not score that contact")
    } finally {
      setPriorityLoadingId(null)
    }
  }, [])

  /**
   * checkOverdueMilestones sweeps this brokerage's pending milestones past their
   * target date and emits milestone_overdue for each — the event the
   * orchestrator turns into an assistant suggestion. Complete, and nothing had
   * ever run it.
   */
  const runOverdueMilestoneScan = useCallback(async () => {
    setScanningMilestones(true)
    try {
      const res = await checkOverdueMilestones()
      toast.success(
        res.count > 0
          ? `${res.count} overdue milestone${res.count === 1 ? "" : "s"} flagged — follow-ups queued`
          : "No overdue milestones",
      )
    } catch (err: any) {
      toast.error(err?.message ?? "Milestone scan did not run")
    } finally {
      setScanningMilestones(false)
    }
  }, [])

  // Done/Skip for AI Autopilot suggestions. The rows are born 'pending'
  // (lib/kernel/open-house.ts) and this feed reads .eq("status","pending") —
  // until this handler existed the ONLY transition writer was the admin
  // Command Center, so an agent's own suggestion feed could never clear.
  // The card is removed from state only after the server confirms the
  // transition; a refusal surfaces as a toast, never as a silent "done".
  const handleResolveAutopilot = useCallback(async (planId: string, outcome: "executed" | "skipped") => {
    const res = await resolveAutopilotActionStatus({ actionId: planId, outcome })
    if (res.success) {
      setActionPlans(prev => prev.filter(p => p.id !== planId))
    } else {
      toast.error(res.error ?? "Could not update the suggestion")
    }
  }, [])

  const handleRefreshBriefing = useCallback(async () => {
    setRefreshing(true)
    try {
      const result = await generateBriefing(true)
      if (result.briefing) {
        setBriefing(result.briefing)
      }
    } catch (error) {
      console.error("[v0] Error refreshing briefing:", error)
    }
    setRefreshing(false)
  }, [])

  // Refresh the UserTypeBrief that drives TodaysFocusCard (play-aloud).
  const handleRefreshUserTypeBrief = useCallback(async () => {
    setBriefRefreshing(true)
    try {
      const result = await getUserTypeBrief({ userType: "agent" })
      if (result.brief) { setUserTypeBrief(result.brief); setBriefError(null) }
    } catch (error) {
      console.error("[v0] Error refreshing user-type brief:", error)
    }
    setBriefRefreshing(false)
  }, [])

  // ONE refresh for Today's focus and the briefing link inside it (wave 159 round QZ pass 9, lane XA — the review: a second refresh
  // icon floated beside "View full briefing" between two cards). It does what the strip's button did — write today's briefing again
  // (generateBriefing(true)) — and then re-reads the brief Today's focus is built from (the same ai_daily_briefings row).
  const handleRefreshFocus = useCallback(async () => {
    await handleRefreshBriefing()
    await handleRefreshUserTypeBrief()
  }, [handleRefreshBriefing, handleRefreshUserTypeBrief])

  const handleWhisperBridge = useCallback(async (contactId: string, context: string) => {
    setCallingId(contactId + 'whisper')
    try {
      // Wave 159 (159E1): the door's answer is shown in words — a refusal is never a silent no-op.
      let res = await initiateWhisperBridge({ contactId, context })
      // Open-deal hand dial after a stop request: the warning is confirmed before anything is dialled.
      if (res && !res.success && res.blockReason === "stop_warning_required" && window.confirm(res.error)) res = await initiateWhisperBridge({ contactId, context, acknowledgedStop: true })
      if (res?.success) toast.success("Calling you now — we'll connect the contact when you answer")
      else toast.error(res?.error ?? "The call was not placed")
    } catch (error: any) {
      toast.error(error?.message ?? "The call was not placed")
    }
    setCallingId(null)
  }, [])

  const handleAiVoiceCall = useCallback(async (contactId: string, triggerEvent: string) => {
    setCallingId(contactId + 'ai-voice')
    try {
      await triggerAiVoiceCall({ contactId, triggerEvent })
    } catch (error) {
      console.error("[v0] Error triggering the AI voice call:", error)
    }
    setCallingId(null)
  }, [])

  return (
    <div className="min-h-screen bg-canvas relative">
      {/* The floating AI assistant is mounted once, globally, by AppShell (the
          typed ask+voice copilot + the gated premium voice tier) — the separate
          VoiceAssistantPanel that used to stack a third FAB here was removed in
          the 2026-07 assistant consolidation. (It still serves the mobile voice
          page, /mobile/voice.) */}

      <div className="max-w-7xl mx-auto px-4 py-6 space-y-6">

        {/* WAVE 159 (159K1): the home answers "what matters to me right now" first — the heading, then today's focus with
            its one next best action, then everything else. The Command Center for a brokerage uses the same look. */}
        <header>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-cyan">Your priorities, in context</p>
          {/* A neutral greeting (wave 159 round QZ pass 12, lane AC): a day-1 agent was greeted "Welcome back". Nothing on this
              page's reads says whether they have signed in before (auth.users.last_sign_in_at is stamped by the sign-in
              itself, and users has no first-login column), so the heading claims neither. */}
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {agentName && agentName !== "Agent" ? `Hello, ${agentName}.` : "Hello."}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">What needs you today, what your AI team is handling, and what it earned.</p>
        </header>

        {/* Today's Focus — the "voice-read brief" card, first. Tap the speaker icon to hear the priorities read aloud in
            the agent's cloned voice. While the brief loads, or when it could not be built, the place says so. */}
        {userTypeBrief ? (
          <TodaysFocusCard
            brief={userTypeBrief}
            onRefresh={briefing ? handleRefreshFocus : handleRefreshUserTypeBrief}
            refreshing={briefRefreshing || refreshing}
            footer={briefing ? (
              <AgentCommandStrip
                briefing={briefing}
                onRefreshBriefing={handleRefreshBriefing}
                refreshing={refreshing}
                bookSize={bookKnown ? { contacts: stats.contactCount, activeDeals: stats.activeTransactions } : undefined}
                inFocusCard
              />
            ) : undefined}
          />
        ) : loading ? (
          <SurfaceState kind="loading" title="Loading today's focus" />
        ) : (
          <SurfaceState
            kind="unknown"
            title={briefError ?? "Today's brief is not ready yet."}
            detail="Nothing is hidden: your deals, contacts and approvals below are read on their own."
            next={{ label: "Open your full briefing", href: "/dashboard/briefing" }}
          />
        )}

        {/* The approvals waiting on this agent are said ONCE (wave 159 round QZ, fix lane FQ1 — "2 items waiting for your approval"
            appeared in Today's focus AND in this orange banner, both read through pendingApprovalsForViewer). The survivor is the
            brief's "What needs your judgment" item (lib/intelligence/user-type-briefs/index.ts agentApprovalsPriority); the banner
            stands in only while the brief is not there to say it. */}
        {!userTypeBrief && <ApprovalsBanner />}

        {/* ONE setup meter (wave 159, lane FB). The personal checklist — what the agent still needs to configure to sell, with
            the next step named — while its required steps are unfinished; once they are done, the compact critical meter
            (round 42: items the OS engines no-op without — license → signature gate, calendar → scheduling, push → field
            alerts, contacts → portal invites) takes over, and hides itself when those are in place. The two used to stack
            with two different percentages ("Critical setup 17% · 1/6" over "Complete your setup 11% · 1 of 9"). */}
        {/* The agent's connections are this card's last line (AgentSystemReadiness, read from the same readiness) — they were a
            "System Readiness" card of their own further down, five hard-coded "Not confirmed" rows repeating this checklist
            (wave 159 round QZ pass 7, lane UA). */}
        <SetupReadinessCardClient
          whenRequiredDone={<CriticalSetupMeterClient variant="compact" />}
          footer={(readiness) => <AgentSystemReadiness readiness={readiness} />}
        />

        {/* Staff autonomy halt — honest "your AI team is paused" notice (renders only when halted) */}
        <AutonomyHaltNotice />

        {/* Usage warning — generic, superadmin-gated (no vendor names / amounts) */}
        <BudgetWarningBanner />

        {/* The briefing strip stands alone only when Today's focus cannot carry it: no brief yet, or no briefing yet (then it is the
            "Generate today's briefing" box). With both, it is Today's focus' last line (lane XA). */}
        {!(userTypeBrief && briefing) && (
          <AgentCommandStrip
            briefing={briefing}
            onRefreshBriefing={handleRefreshBriefing}
            refreshing={refreshing}
            bookSize={bookKnown ? { contacts: stats.contactCount, activeDeals: stats.activeTransactions } : undefined}
          />
        )}

        <AgentOperatingRadar stats={stats} loading={loading} />

        {/* Weekly Plan widget — sits above the gameplan to set the week context. The cards here come and go (onboarding and
            resumable intakes hide when there is nothing to show), so an odd last card takes the whole row instead of leaving the
            right half blank beside it (wave 159 round QZ, lane SC1 — the review at 1440: Career Tier sat alone with an empty
            half-row to its right). */}
        {agentId && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:[&>*:last-child:nth-child(odd)]:col-span-2">
            <WeeklyPlanWidget agentId={agentId} onQuiet={reportQuiet} />
            <LicenseComplianceWidget agentId={agentId} />
            <AgentCareerTierCard agentId={agentId} />
            <OnboardingJourneyCard agentId={agentId} />
            {/* Unfinished voice intakes — identity is session-derived inside the
                action; hides itself when there is nothing to resume. */}
            <ResumeIntakeCard />
          </div>
        )}

        {/* Today's Gameplan */}
        {(gameplan || gameplanLoading || nextActions.length > 0) && (
          <Card>
            <CardHeader className="pb-2">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <CardTitle className="text-sm flex items-center gap-2">
                  Today&apos;s Gameplan
                  {gameplanLoading && (
                    <span className="text-xs text-muted-foreground font-normal">Generating…</span>
                  )}
                </CardTitle>
                <Button
                  size="sm"
                  variant="outline"
                  className="min-h-touch self-start px-2 text-xs lg:min-h-0 lg:h-7"
                  disabled={scanningMilestones}
                  onClick={runOverdueMilestoneScan}
                >
                  {scanningMilestones ? "Scanning…" : "Scan overdue milestones"}
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {gameplanLoading ? (
                <div className="h-16 flex items-center justify-center text-sm text-muted-foreground">
                  Building your daily action plan…
                </div>
              ) : gameplan && !(gameplan.people_to_call?.length > 0) && !(gameplan.deals_to_protect?.length > 0) && !(gameplan.content_to_post?.length > 0) && !gameplan.ai_summary && nextActions.length === 0 ? (
                // AN EMPTY GAMEPLAN SAYS SO, with the first step (wave 159 round QZ pass 6, lane TA — the review, empty agent home: a
                // blank card holding only the footnote "The lists here are read directly from your deals and contacts").
                // TOMBSTONE (wave 159 round QZ pass 8, lane VF — the review: the empty home offered "add a contact" twice): this
                // state's own "Add a contact" button is gone. The ONE add-a-contact button on the page is Next Best Actions'
                // "Add your first contact" (app/dashboard/agent/components/agent-next-best-actions.tsx:111, same /crm/contacts/new).
                <div className="space-y-2" data-gameplan-empty="">
                  <p className="text-sm text-foreground">Nothing on today&apos;s gameplan yet. It fills in from your contacts and deals.</p>
                </div>
              ) : gameplan && (
                // As many columns as lists it HAS (wave 159 round QZ pass 9, lane XA — the review at 768: one list in a three-column
                // grid wrapped "Script ready to post" in a third of the card).
                <div className={`grid grid-cols-1 gap-4 ${({ 3: "md:grid-cols-3", 2: "md:grid-cols-2" } as Record<number, string>)[[gameplan.people_to_call, gameplan.deals_to_protect, gameplan.content_to_post].filter((l) => l?.length > 0).length] ?? ""}`.trim()} data-gameplan-lists="">
                  {gameplan.people_to_call?.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Call Today</p>
                      <ul className="space-y-1">
                        {gameplan.people_to_call.slice(0, 5).map((p: any, i: number) => {
                          const label =
                            p.name ??
                            p.contact_name ??
                            [p.first_name, p.last_name].filter(Boolean).join(" ") ??
                            "Contact"
                          const busy = copilotTaskId === `call-${p.id}` || copilotTaskId === `match-${p.id}`
                          return (
                            <li key={p.id ?? i} className="text-sm text-foreground">
                              <div className="flex items-center gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
                                <span className="truncate">{label}</span>
                              </div>
                              {p.id && (
                                <div className="flex gap-1 mt-1 ml-3">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-xs"
                                    disabled={busy}
                                    onClick={() =>
                                      runCopilotTask(`call-${p.id}`, "call_hot_lead", { contactId: p.id })
                                    }
                                  >
                                    Call
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-6 px-2 text-xs"
                                    disabled={busy}
                                    onClick={() =>
                                      runCopilotTask(`match-${p.id}`, "send_property_alert", { contactId: p.id })
                                    }
                                  >
                                    Send matches
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-6 px-2 text-xs"
                                    disabled={priorityLoadingId === p.id}
                                    onClick={() => explainContactPriority(p.id)}
                                  >
                                    {priorityLoadingId === p.id ? "…" : "Why?"}
                                  </Button>
                                </div>
                              )}
                              {p.id && priorityById[p.id] && (
                                <div className="ml-3 mt-1 rounded border bg-muted/30 p-1.5 text-[11px] text-muted-foreground">
                                  <span className="font-medium text-foreground">
                                    {priorityById[p.id].priority.toUpperCase()} · {priorityById[p.id].score}
                                  </span>
                                  {priorityById[p.id].factors.length > 0 && (
                                    <span> — {priorityById[p.id].factors.join(", ")}</span>
                                  )}
                                  <div className="mt-0.5">{priorityById[p.id].recommended_action}</div>
                                </div>
                              )}
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  )}
                  {gameplan.deals_to_protect?.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Protect Deals</p>
                      <ul className="space-y-1">
                        {gameplan.deals_to_protect.slice(0, 5).map((d: any, i: number) => (
                          <li key={d.id ?? i} className="text-sm text-foreground">
                            <div className="flex items-center gap-1.5">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                              <span className="truncate">
                                {milestoneLabel(d.milestone_name) ?? d.description ?? "Milestone"}
                              </span>
                            </div>
                            {d.transaction_id && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-6 px-2 mt-1 ml-3 text-xs"
                                disabled={copilotTaskId === `deadlines-${d.id}`}
                                onClick={() =>
                                  runCopilotTask(`deadlines-${d.id}`, "check_transaction_status", {
                                    transactionId: d.transaction_id,
                                  })
                                }
                              >
                                Check deadlines
                              </Button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {gameplan.content_to_post?.length > 0 && (
                    <div>
                      {/* What these ARE (approved video scripts — app/actions/copilot.ts content_to_post), not only when: "Post Today: Meet
                          Jordan Reyes, Coastline Collective" did not say it was a script (wave 159 round QZ pass 6, lane TA). */}
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">{gameplan.content_to_post.length === 1 ? "Script ready to post" : "Scripts ready to post"}</p>
                      <ul className="space-y-1">
                        {gameplan.content_to_post.slice(0, 3).map((c: any, i: number) => (
                          <li key={i} className="text-sm text-foreground flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-green-500 shrink-0" />
                            {c.title ?? "Content"}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {gameplan.ai_summary && (
                    <div className="md:col-span-3 pt-2 border-t text-xs text-muted-foreground [&_strong]:font-semibold [&_strong]:text-foreground [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 [&_li]:my-0.5 [&_p]:my-1">
                      <ReactMarkdown>{gameplan.ai_summary}</ReactMarkdown>
                    </div>
                  )}
                  {/* WAVE 159 (lane FB): generateDailyGameplan returns `ai_unavailable` (it used to THROW → a 500 on every load)
                      when the AI could not write the summary; the lists above are plain reads and still current. */}
                  {gameplan.ai_unavailable && (
                    <p role="status" className="md:col-span-3 pt-2 border-t text-xs text-muted-foreground">
                      {/* The reason is said ONCE on this page (wave 159 round QZ, fix lane FQ1): an infrastructure reason is the
                          Weekly Plan's one plain line above, so it is not repeated here; any other reason is shown as given. */}
                      No AI summary today. {plainAiOffLine(gameplan.ai_unavailable_reason) ? "" : (gameplan.ai_unavailable_reason ?? "")} The lists here are read directly from your deals and contacts.
                    </p>
                  )}
                </div>
              )}

              {/* LOOSE ENDS — deterministic, id-backed follow-ups. */}
              {nextActions.length > 0 && (
                <div className="mt-4 pt-3 border-t">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                    Loose Ends
                  </p>
                  <ul className="space-y-1">
                    {nextActions.map((s, i) => (
                      <li key={`${s.type}-${i}`} className="text-sm text-foreground flex items-start gap-1.5">
                        <span
                          className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${
                            s.priority === "high" ? "bg-red-500" : "bg-amber-500"
                          }`}
                        />
                        <span>{s.action}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {brokerageId && userId && (predictedSellers.length > 0 || queuedAutoTouches.length > 0) && (
          <PredictiveListingCard
            brokerageId={brokerageId}
            userId={userId}
            predictedSellers={predictedSellers}
            queuedAutoTouches={queuedAutoTouches}
          />
        )}

        {/* With a snapshot, the card; with none (or a refused read) it is a row in "Nothing to show yet" below. */}
        {brokerageId && userId && revenueProtection && (
          <RevenueProtectionHero
            data={revenueProtection}
            brokerageId={brokerageId}
            agentUserId={userId}
          />
        )}

        {/* Agent OS Action Queue — Sprint 6. THE morning starting point.
            Composes deal-health, listing-health, NPV-due, and portal-event
            actions into one priority-ranked list. Hidden when zero items. */}
        <AgentActionQueueCard coveredDealId={userTypeBrief?.priorities?.[0]?.transactionId ?? null} />

        {/* Connection health — the tenant's own connectivity-fabric view: what
            broke, what it costs, one tap to fix. Renders only when unhealthy. */}
        <ConnectionHealthCard />

        {/* PRINCIPAL seats only (solo agent / team lead — subscriptions with
            no broker above them): the OS's own maintenance surfaces. The
            actions gate on PRINCIPAL_TYPES server-side; for overseen seats
            these render nothing. */}
        <BrokerSelfHealPanel />
        <BrokerExceptionCenter />

        {/* Time-to-Value Radar — hours your AI team saved you (adoption story). */}
        <TimeToValueCard />

        <OpenActionsCard />

        {/* Sprint 8 — Negotiation Co-Pilot: persisted strategy recs per
            open offer with the customer-mirror panel inline. Hides on empty. */}
        <NegotiationCoPilotCard />

        {/* Sprint 7 — Knowledge & Growth Router: surfaces the top
            learning modules picked by the actor's gap_tags + tenure.
            Hides on empty. */}
        {userId && <LearnThisWeekCard actorKind="agent" actorId={userId} />}

        {/* With a forecast, the card; with none (or a refused read) it is a row in "Nothing to show yet" below. */}
        {brokerageId && userId && incomeForecast && (
          <IncomeForecastCard
            data={incomeForecast}
            brokerageId={brokerageId}
            agentUserId={userId}
          />
        )}

        {atRiskTxns.length > 0 && <DealRiskWidget atRisk={atRiskTxns} />}

        {atRiskListings.length > 0 && <ListingRiskWidget atRisk={atRiskListings} />}

        {upcomingListingPreps.length > 0 && <ListingApptPrepWidget preps={upcomingListingPreps} />}

        {/* FIRST-TOUCH ACKNOWLEDGEMENT — owner ruling: "their needs to be an
            agent side first touch acknolegement becaue the agent needs a heads
            up that a new contact has been added and contact welcome package
            sent." Sits ABOVE SmartQueue because it is a HEADS-UP, not a work
            queue: a contact that arrived without the agent asking for it, and
            the verified state of its welcome package. It is the only caller of
            acknowledgeLeadHandoffAction — the sole writer of
            assignment_log.claimed, which daily-briefing-generator,
            isa-overnight (handoffs_unclaimed) and user-type-briefs/team-lead all
            read as "still awaiting first touch". Self-scoping: it resolves the
            caller's own agents row server-side and needs no props. Auto-hides
            (empty state) when nothing is pending. */}
        <NewContactHandoffPanel onQuiet={reportQuiet} />

        {/* Smart Queue — single segmented list (🔥 Hot · ⚠ At-risk · 🆕 New ·
            💎 Likely seller). Aggregates lead_score_history +
            sphere_engagement_scores + contacts.last_contacted_at +
            predictive_listing_scores. Promoted to top of contact area so
            agents see one consolidated view first. */}
        <SmartQueue />

        {/* Hot Leads quick-call panel — kept alongside SmartQueue because it
            has unique whisper-bridge + AI voice-bot actions (one-tap call) that
            SmartQueue's draft_followup doesn't. Future: fold these actions
            into SmartQueue rows and retire this panel. */}
        {(hotLeads.length > 0 || loading) && (
          <AgentHotLeadsPanel
            hotLeads={hotLeads}
            agentId={agentId}
            onWhisperBridge={handleWhisperBridge}
            onAiVoiceCall={handleAiVoiceCall}
            callingId={callingId}
            loading={loading}
          />
        )}

        {/* Conversion Workspace — Qualified Handoffs.
            Distinct concept from SmartQueue's "new" segment: this surfaces
            lead→contact CONVERSION coaching (urgency_level, qualification
            reason, next_action, ai_summary) — not just "created recently". */}
        {agentId && brokerageId && (
          <NewlyConvertedContactsPanel agentId={agentId} brokerageId={brokerageId} onQuiet={reportQuiet} />
        )}

        {/* Smarter-this-week digest — surfaces the AI improvement loop */}
        <SmarterWidget />

        {/* Predictive surfaces — Sphere Resonance + Wealth Advisor */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SphereResonanceCard />
          <WealthAdvisorCard />
        </div>

        {/* Listing presentations prepared by the daily cron — auto-hides when none */}
        <PresentationReadyBanner />

        {/* AI Coaching Insights — auto-hides when agent has fewer than 5 deals */}
        <AgentInsightsWidget />

        {/* AI Insights feed — latest predictions/opportunities/risks written by
            app/actions/ai-predictions.ts. Hidden when empty. */}
        {aiInsights.length > 0 && <AiInsightsFeedCard insights={aiInsights} />}

        {/* ONE balanced flow of cards (wave 159 round QZ pass 6, lane TA — the review at 1280/1440: the narrow right column ended
            far above the wide left one and left a large blank area; three earlier passes moved single cards between the two
            columns, and the balance broke again with the next fixture). The cards now fill two columns from lg, the browser
            balancing their heights (the compliance page's pattern, app/dashboard/compliance/page.tsx); one column below lg, in
            this order. A card that has nothing to show renders nothing, so it leaves no gap. */}
        <div className="columns-1 gap-6 lg:columns-2 [&>*]:mb-6 [&>*]:break-inside-avoid [&>*]:min-w-0" data-agent-home-flow="">
            <AgentNextBestActions
              briefingActions={briefing?.top_priority_actions || []}
              dealsAtRisk={briefing?.deals_at_risk || []}
              upcomingShowings={showings}
              actionPlans={actionPlans}
              onResolveAutopilot={handleResolveAutopilot}
              autopilotResolvedToday={autopilotResolvedToday}
              excludeTitles={(userTypeBrief?.priorities ?? []).map((p) => p.title)}
              bookSize={bookKnown ? { contacts: stats.contactCount, activeDeals: stats.activeTransactions } : undefined}
            />
            <AgentDealIntelligence transactions={transactions} loading={loading} />
            {/* WAVE 159 (lane FB): the money card and the week sit in the wide column beside the deals they describe. At
                1280/1440 the right column ran far longer than this one and left a large empty area under "Lifetime Customer
                Opportunities"; moving these two here balances the columns. */}
            <AgentFinancialIntelligence
              pendingGCI={stats.pendingGCI}
              pendingNote={stats.pendingGCINote}
              ytdGCI={stats.ytdGCI}
              ytdNote={stats.ytdGCINote}
              pendingDeals={pendingDeals}
              awaitingPayout={commissions}
              monthlyExpenses={monthlyExpenses}
              loading={loading}
            />
            <AgentLifetimeCustomersPanel
              anniversaries={anniversaries}
              lifeChanges={lifeChanges}
              loading={loading}
            />
            {agentId && <ThisWeekPreview agentId={agentId} onQuiet={reportQuiet} />}
            {/* "System Readiness" is no longer a card in this flow: it is the last line of "Complete your setup" above
                (SetupReadinessCardClient's footer → AgentSystemReadiness), read from that checklist's own live detections instead
                of five hard-coded "Not confirmed" rows (wave 159 round QZ pass 7, lane UA). */}
            <AgentSuperpowersPanel
              agentId={agentId}
              brokerageId={brokerageId}
              hotLeadName={briefing?.hot_leads?.[0]?.name}
            />

            {/* Market Pulse — AI-generated from agent's pipeline data. When it cannot be built, the briefing strip's market pulse
                line above is the one market module on this page (no second card that only says "unavailable"). */}
            <MarketInsightWidget hideWhenUnavailable />

            {motivatedSellers.length > 0 && (
              <Card>
                <CardHeader className="pb-2">
                  {/* No link out — /leads is a broker/admin desk; agents work contacts.
                      The alerts themselves render right here. */}
                  <CardTitle className="text-sm flex items-center gap-1.5">
                    Motivated Seller Alerts
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {motivatedSellers.slice(0, 4).map((seller: any, i: number) => {
                    const prop = seller.property
                    const address = prop?.address ?? "Unknown"
                    const score = seller.readiness_to_sell_score ?? 0
                    const timeframe = seller.predicted_timeframe ?? ""
                    return (
                      <div key={seller.id ?? i} className="flex items-center justify-between gap-2 text-sm">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-xs">{address}</p>
                          {timeframe && (
                            <p className="text-xs text-muted-foreground capitalize">{timeframe}</p>
                          )}
                        </div>
                        <Badge className="shrink-0 text-xs bg-amber-100 text-amber-700 border-amber-200">
                          {score}
                        </Badge>
                      </div>
                    )
                  })}
                </CardContent>
              </Card>
            )}

            {/* AgentStaleContactsPanel removed — superseded by SmartQueue's
                at_risk segment which now includes the same
                contacts.last_contacted_at >= 21d signal as a fallback when
                sphere_engagement_scores is sparse. Component file kept for
                superseded by SmartQueue at_risk; component deleted. */}

            {/* My Source Performance */}
            <Card className="hover:shadow-md transition-shadow">
              <CardContent className="py-4">
                <Link
                  href="/dashboard/analytics/source"
                  className="flex items-center justify-between gap-3 group"
                >
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-primary/10">
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                      </svg>
                    </div>
                    <div>
                      <p className="text-sm font-semibold">My Source Performance</p>
                      <p className="text-xs text-muted-foreground">ROI by lead source and acquisition channel</p>
                    </div>
                  </div>
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-muted-foreground shrink-0 group-hover:translate-x-0.5 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                  </svg>
                </Link>
              </CardContent>
            </Card>
        </div>

        {/* NOTHING TO SHOW YET — one strip, one row per card that has nothing (see quietRows above). Drawn only when it holds a
            row. The order: the AI-planning-off line first (said here ONCE on the page), then the two first runs the agent can
            start, then the empty lists. */}
        {(() => {
          const seat = !!(brokerageId && userId)
          const revenueRow = seat && revenueProtection === null
          const forecastRow = seat && incomeForecast === null
          const rowsAfter = (["this-week", "handoffs", "conversions"] as const).filter((k) => quietRows[k])
          if (!quietRows["weekly-plan"] && !revenueRow && !forecastRow && rowsAfter.length === 0) return null
          const row = (k: string) => <NotRunningRow key={k} title={quietRows[k].title} line={quietRows[k].line} action={quietRows[k].action} />
          return (
            <NothingToShowYetStrip>
              {quietRows["weekly-plan"] && row("weekly-plan")}
              {revenueRow && <RevenueProtectionHero data={null} brokerageId={brokerageId} agentUserId={userId} asRow refused={revenueProtectionRefused} />}
              {forecastRow && <IncomeForecastCard data={null} brokerageId={brokerageId} agentUserId={userId} asRow refused={incomeForecastRefused} />}
              {rowsAfter.map(row)}
            </NothingToShowYetStrip>
          )
        })()}

        {/* Tenant→platform NPS — renders only when the quarter-eligibility rule says so (app/actions/nps.ts); dismiss hides
            for this session. WAVE 159 (lane FB): moved from third on the page (above the agent's real work) to the end. */}
        <NpsSurveyCard />

      </div>
    </div>
  )
}
