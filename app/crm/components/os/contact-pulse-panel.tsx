"use client"

/**
 * ContactPulsePanel — Consolidated relationship-health card.
 *
 * Replaces the trio of overlapping panels (RelationshipRadar +
 * ContactOSSummary + ReferralLikelihoodPanel — the two files DELETED
 * 2026-10-29, wave 146; they were never mounted). Single source of truth
 * for: engagement, last contact recency, message temperature,
 * referral likelihood, open thread count, and an AI-generated headline.
 *
 * Used at the top of the Contact detail Overview tab.
 */

import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { Loader2, ArrowRight } from "lucide-react"
import { CardHeader, CardTitle } from "@/components/ui/card"
import { TrendingUp, CheckCircle2, FileText, Home, Heart } from "lucide-react"
import { Sparkles, Phone, MessageSquare, Mail, FilePlus } from "lucide-react"

// TOMBSTONE: app/crm/components/os/next-best-action-panel.tsx merged here (its one importer); this file is the survivor.
interface SuggestedAction {
  action: string
  reason: string
  channel?: string
  urgency?: string
}

interface NextBestActionPanelProps {
  suggestedActions: SuggestedAction[]
  contactId: string
  contactPhone?: string | null
  contactEmail?: string | null
  onSendMessage: (channel: string) => void
  onLogActivity: () => void
  onOpenPortal: () => void
  onCreateOffer?: () => void
}

export function NextBestActionPanel({
  suggestedActions,
  contactId,
  contactPhone,
  contactEmail,
  onSendMessage,
  onLogActivity,
  onOpenPortal,
  onCreateOffer,
}: NextBestActionPanelProps) {
  const topAction = suggestedActions[0]
  const remainingActions = suggestedActions.slice(1, 3)

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-600" />
          Next Best Action
        </CardTitle>
      </CardHeader>
      <CardContent>
        {/* Top suggested action */}
        {topAction && (
          <div
            className={`p-3 rounded-lg mb-4 ${
              topAction.urgency === "high"
                ? "bg-amber-50 border border-amber-200"
                : "bg-gray-50 border border-gray-200"
            }`}
          >
            <p className="font-medium text-sm text-gray-900">{topAction.action}</p>
            <p className="text-xs text-muted-foreground mt-1">{topAction.reason}</p>
            {topAction.channel && (
              <Badge variant="outline" className="mt-2 text-xs">
                {topAction.channel}
              </Badge>
            )}
          </div>
        )}

        {/* Action buttons row */}
        <div className="flex flex-wrap gap-2 mb-4">
          {contactPhone && (
            <Button variant="outline" size="sm" asChild>
              <a href={`tel:${contactPhone}`}>
                <Phone className="h-4 w-4 mr-1" />
                Call
              </a>
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => onSendMessage("sms")}>
            <MessageSquare className="h-4 w-4 mr-1" />
            Message
          </Button>
          {contactEmail && (
            <Button variant="outline" size="sm" onClick={() => onSendMessage("email")}>
              <Mail className="h-4 w-4 mr-1" />
              Email
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onOpenPortal}>
            <Home className="h-4 w-4 mr-1" />
            Portal
          </Button>
          <Button variant="outline" size="sm" onClick={onLogActivity}>
            <FileText className="h-4 w-4 mr-1" />
            Log Activity
          </Button>
          {onCreateOffer && (
            <Button variant="outline" size="sm" onClick={onCreateOffer}>
              <FilePlus className="h-4 w-4 mr-1" />
              Create Offer
            </Button>
          )}
        </div>

        {/* Remaining suggestions */}
        {remainingActions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {remainingActions.map((action, idx) => (
              <Badge key={idx} variant="secondary" className="text-xs">
                {action.action}
              </Badge>
            ))}
          </div>
        )}

        {suggestedActions.length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-4">
            AI is analyzing this contact for recommendations...
          </p>
        )}
      </CardContent>
    </Card>
  )
}


// TOMBSTONE: app/crm/components/os/value-delivered-panel.tsx merged here (its one importer); this file is the survivor.
interface ValueMetrics {
  milestonesCompleted?: number
  contentSent?: number
  showingsArranged?: number
  offersSubmitted?: number
  trustCapitalScore?: number
}

interface ValueDeliveredPanelProps {
  contactId: string
  agentId: string
  valueMetrics?: ValueMetrics | null
}

export function ValueDeliveredPanel({
  contactId,
  agentId,
  valueMetrics,
}: ValueDeliveredPanelProps) {
  const metrics = valueMetrics || {}

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-emerald-600" />
          Value Delivered
        </CardTitle>
      </CardHeader>
      <CardContent>
        {/* Metric row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          <div className="text-center p-2 bg-gray-50 rounded-lg">
            <CheckCircle2 className="h-4 w-4 mx-auto text-emerald-600 mb-1" />
            <p className="text-lg font-bold">{metrics.milestonesCompleted || 0}</p>
            <p className="text-xs text-muted-foreground">Milestones</p>
          </div>
          <div className="text-center p-2 bg-gray-50 rounded-lg">
            <FileText className="h-4 w-4 mx-auto text-blue-500 mb-1" />
            <p className="text-lg font-bold">{metrics.contentSent || 0}</p>
            <p className="text-xs text-muted-foreground">Updates Sent</p>
          </div>
          <div className="text-center p-2 bg-gray-50 rounded-lg">
            <Home className="h-4 w-4 mx-auto text-indigo-500 mb-1" />
            <p className="text-lg font-bold">{metrics.showingsArranged || 0}</p>
            <p className="text-xs text-muted-foreground">Showings</p>
          </div>
          <div className="text-center p-2 bg-gray-50 rounded-lg">
            <Heart className="h-4 w-4 mx-auto text-rose-500 mb-1" />
            <p className="text-lg font-bold">{metrics.trustCapitalScore || "--"}</p>
            <p className="text-xs text-muted-foreground">Trust Score</p>
          </div>
        </div>

        {/* Trust Capital progress bar */}
        {metrics.trustCapitalScore !== undefined && metrics.trustCapitalScore !== null && (
          <div className="mb-2">
            <div className="flex justify-between text-xs text-muted-foreground mb-1">
              <span>Trust Capital</span>
              <span>{metrics.trustCapitalScore}/100</span>
            </div>
            <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all duration-500"
                style={{ width: `${metrics.trustCapitalScore}%` }}
              />
            </div>
          </div>
        )}

        {!valueMetrics && (
          <p className="text-xs text-muted-foreground text-center py-2">
            Value tracking builds as you work with this contact
          </p>
        )}
      </CardContent>
    </Card>
  )
}


interface ContactPulsePanelProps {
  /** AI / engagement score 0-100 */
  engagementScore?: number | null
  /** Days since last touch */
  daysSinceContact?: number | null
  /** Sentiment classification */
  messageTemperature?: "hot" | "warm" | "cold" | "unknown" | null
  /** AI-classified referral potential */
  referralPotential?: "high" | "medium" | "low" | null
  /** Number of active comm threads */
  openThreadCount?: number
  /** Optional last-contact ISO string for absolute date display */
  lastContactedAt?: string | null
  /** Onclick for the "Generate referral ask" CTA */
  onGenerateReferralAsk?: () => Promise<void> | void
  /** Whether the referral ask is being generated */
  generatingReferralAsk?: boolean
  /** Onclick for opening the conversation thread */
  onOpenInbox?: () => void
}

export function ContactPulsePanel({
  engagementScore,
  daysSinceContact,
  messageTemperature,
  referralPotential,
  openThreadCount = 0,
  lastContactedAt,
  onGenerateReferralAsk,
  generatingReferralAsk = false,
  onOpenInbox,
}: ContactPulsePanelProps) {
  // --- Derive the headline + tone ----------------------------------
  const headline = deriveHeadline({
    engagementScore,
    daysSinceContact,
    messageTemperature,
    openThreadCount,
    referralPotential,
  })

  // --- Color helpers -----------------------------------------------
  const recencyTone = getRecencyTone(daysSinceContact)
  const tempTone = getTempTone(messageTemperature)
  const refTone = getReferralTone(referralPotential)
  const engTone = getEngagementTone(engagementScore)

  return (
    <Card className="border-l-4 border-l-primary">
      <CardContent className="p-4 space-y-3">
        {/* AI Headline */}
        <p className="text-sm font-medium text-foreground">{headline}</p>

        {/* 4 KPI tiles */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <Kpi
            label="Engagement"
            value={engagementScore != null ? `${engagementScore}` : "—"}
            sublabel={engagementScore != null ? scoreBand(engagementScore) : null}
            tone={engTone}
          />
          <Kpi
            label="Last Touch"
            value={daysSinceContact != null ? `${daysSinceContact}d` : "Never"}
            sublabel={
              lastContactedAt
                ? new Date(lastContactedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })
                : daysSinceContact == null
                ? "no contact yet"
                : daysSinceContact < 7
                ? "recent"
                : daysSinceContact < 30
                ? "warming"
                : "stale"
            }
            tone={recencyTone}
          />
          <Kpi
            label="Temperature"
            value={messageTemperature ? cap(messageTemperature) : "—"}
            sublabel={tempSubtitle(messageTemperature)}
            tone={tempTone}
          />
          <Kpi
            label="Referral"
            value={referralPotential ? cap(referralPotential) : "—"}
            sublabel={referralSubtitle(referralPotential)}
            tone={refTone}
          />
        </div>

        {/* Action row */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t">
          <Badge variant="outline" className="font-normal text-xs">
            {openThreadCount} {openThreadCount === 1 ? "open thread" : "open threads"}
          </Badge>
          {openThreadCount > 0 && onOpenInbox && (
            <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={onOpenInbox}>
              View inbox
              <ArrowRight className="h-3 w-3" />
            </Button>
          )}
          <div className="ml-auto" />
          {referralPotential === "high" && onGenerateReferralAsk && (
            <Button
              size="sm"
              variant="default"
              className="h-7 gap-1 text-xs"
              onClick={() => onGenerateReferralAsk()}
              disabled={generatingReferralAsk}
            >
              {generatingReferralAsk ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
              {generatingReferralAsk ? "Drafting…" : "Draft referral ask"}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

type Tone = "good" | "warning" | "bad" | "neutral"

function Kpi({
  label,
  value,
  sublabel,
  tone,
}: {
  label: string
  value: string
  sublabel?: string | null
  tone: Tone
}) {
  return (
    <div
      className={cn(
        "rounded-lg border p-2.5 space-y-0.5",
        tone === "good" && "bg-emerald-50/40 border-emerald-200",
        tone === "warning" && "bg-amber-50/40 border-amber-200",
        tone === "bad" && "bg-red-50/40 border-red-200",
        tone === "neutral" && "bg-muted/20"
      )}
    >
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">{label}</p>
      <p className="text-lg font-bold leading-none">{value}</p>
      {sublabel && <p className="text-[10px] text-muted-foreground">{sublabel}</p>}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tone derivers
// ---------------------------------------------------------------------------

function getEngagementTone(score?: number | null): Tone {
  if (score == null) return "neutral"
  if (score >= 70) return "good"
  if (score >= 40) return "warning"
  return "bad"
}

function getRecencyTone(days?: number | null): Tone {
  if (days == null) return "neutral"
  if (days < 7) return "good"
  if (days < 30) return "warning"
  return "bad"
}

function getTempTone(temp?: "hot" | "warm" | "cold" | "unknown" | null): Tone {
  if (temp === "hot") return "good"
  if (temp === "warm") return "warning"
  if (temp === "cold") return "bad"
  return "neutral"
}

function getReferralTone(potential?: "high" | "medium" | "low" | null): Tone {
  if (potential === "high") return "good"
  if (potential === "medium") return "warning"
  return "neutral"
}

function scoreBand(s: number): string {
  if (s >= 70) return "strong"
  if (s >= 40) return "moderate"
  return "weak"
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function tempSubtitle(t?: "hot" | "warm" | "cold" | "unknown" | null): string | null {
  if (t === "hot") return "buy signals"
  if (t === "warm") return "interested"
  if (t === "cold") return "low signal"
  return null
}

function referralSubtitle(p?: "high" | "medium" | "low" | null): string | null {
  if (p === "high") return "ask now"
  if (p === "medium") return "build rapport"
  if (p === "low") return "keep nurturing"
  return null
}

// ---------------------------------------------------------------------------
// AI Headline (rule-based; future: server-generated)
// ---------------------------------------------------------------------------

function deriveHeadline(input: {
  engagementScore?: number | null
  daysSinceContact?: number | null
  messageTemperature?: "hot" | "warm" | "cold" | "unknown" | null
  openThreadCount: number
  referralPotential?: "high" | "medium" | "low" | null
}): string {
  const { engagementScore, daysSinceContact, messageTemperature, openThreadCount, referralPotential } = input

  // 1. Hot + recent → urgent
  if (messageTemperature === "hot" && (daysSinceContact ?? 0) < 7) {
    return openThreadCount > 0
      ? "🔥 Hot signal — reply to the open thread today."
      : "🔥 Hot signal — reach out today while interest is high."
  }

  // 2. Stale (>30d)
  if (daysSinceContact != null && daysSinceContact >= 30) {
    return `Cooling — ${daysSinceContact} days since last touch. Re-engage with a personalized message.`
  }

  // 3. High referral potential
  if (referralPotential === "high") {
    return "Strong referral candidate — ask for an introduction."
  }

  // 4. Open thread waiting
  if (openThreadCount > 0) {
    return `${openThreadCount} ${openThreadCount === 1 ? "thread is" : "threads are"} open — respond to keep momentum.`
  }

  // 5. High engagement
  if ((engagementScore ?? 0) >= 70) {
    return "Strong engagement — schedule the next touchpoint."
  }

  // 6. Cold
  if (messageTemperature === "cold") {
    return "Quiet relationship — try a value-first re-engagement."
  }

  // 7. Default
  return "Relationship steady — maintain regular cadence."
}
