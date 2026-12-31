"use client"

import Link from "next/link"
import { Button } from "@/components/ui/button"
import { RefreshCw, Loader2 } from "lucide-react"
import { useEffect, useState } from "react"
import { getOpenAgentActions, type PortalStreamRow } from "@/app/actions/portal-stream"
import { AgentActionDispositionQueue } from "@/app/components/agent/AgentActionDispositionQueue"
import { Card, CardContent } from "@/components/ui/card"
import { Clock, ChevronDown } from "lucide-react"
import { getMyTimeToValue } from "@/app/actions/time-to-value"
import type { TimeToValueRead } from "@/lib/intelligence/time-to-value-radar"
import { formatDistanceToNow } from "date-fns"
import { CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { FileText, Mic } from "lucide-react"
import { listResumableIntakeSessions, type DraftedIntakeSession, type ResumableIntakeSession } from "@/app/actions/voice-assistant/list-resumable-intake-sessions"
import { CalendarClock, ArrowRight, AlertTriangle, CheckCircle2 } from "lucide-react"
import type { ListingApptPrepRow } from "@/app/actions/listing-appointment-copilot"
import { cn } from "@/lib/utils"
import { plainLabel } from "@/app/components/layout/plain-label"
import { ShieldAlert, AlertCircle } from "lucide-react"
import type { AgentDealRisk } from "@/app/actions/deal-risk-agent"
import { Radio } from "lucide-react"
import type { AgentListingRisk } from "@/app/actions/listing-risk-agent"

// TOMBSTONE: app/dashboard/agent/components/listing-risk-widget.tsx merged here (its one importer); this file is the survivor.
/**
 * ListingRiskWidget — agent dashboard surface for the listing-health-scan cron.
 *
 * Mirrors DealRiskWidget. Surfaces active / coming-soon listings where
 * health-radar monitoring detected DOM/showings/feedback/price/activity
 * issues with the top 2 concerns + jump-to-listing-detail.
 */

interface ListingRiskWidgetProps {
  atRisk: AgentListingRisk[]
}

const ListingRiskWidgetRISK_STYLES = {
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
    icon: <Radio className="h-4 w-4 text-amber-600" />,
  },
  healthy: {
    label: "Healthy",
    badge: "bg-green-700 text-white",
    icon: <Radio className="h-4 w-4 text-green-600" />,
  },
} as const

export function ListingRiskWidget({ atRisk }: ListingRiskWidgetProps) {
  if (atRisk.length === 0) return null

  return (
    <Card className="border-amber-200 dark:border-amber-900">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base flex items-center gap-2">
            <Radio className="h-4 w-4 text-amber-600" />
            Listings at Risk
          </CardTitle>
          <Badge variant="outline" className="text-[10px]">
            {atRisk.length} open
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          Active listings the health radar flagged for DOM, showings, feedback,
          price-vs-comps, or activity. Click through to see recommended actions.
        </p>
      </CardHeader>
      <CardContent className="space-y-2">
        {atRisk.map((l) => {
          const style = ListingRiskWidgetRISK_STYLES[l.riskLevel]
          return (
            <Link
              key={l.listingId}
              href={`/dashboard/listings/${l.listingId}/lifecycle`}
              className="block"
            >
              <div className="flex items-start justify-between gap-3 p-3 border rounded-lg bg-card hover:bg-muted/40 transition">
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  {style.icon}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm truncate">
                        {l.propertyAddress ?? "Listing"}
                      </span>
                      <Badge className={`text-[10px] ${style.badge}`}>{style.label}</Badge>
                      {l.scoreDelta != null && l.scoreDelta < 0 && (
                        <Badge variant="outline" className="text-[10px] text-red-600">
                          {l.scoreDelta} pts
                        </Badge>
                      )}
                      {l.openInterventions > 0 && (
                        <Badge variant="outline" className="text-[10px]">
                          {l.openInterventions} action{l.openInterventions === 1 ? "" : "s"}
                        </Badge>
                      )}
                      {l.daysOnMarket != null && (
                        <Badge variant="outline" className="text-[10px]">
                          {l.daysOnMarket}d on market
                        </Badge>
                      )}
                    </div>
                    {(l.city || l.listPrice) && (
                      <p className="text-xs text-muted-foreground mt-0.5 truncate">
                        {l.city}{l.state ? `, ${l.state}` : ""}
                        {l.listPrice ? ` · $${Number(l.listPrice).toLocaleString()}` : ""}
                      </p>
                    )}
                    {l.topConcerns.length > 0 && (
                      <ul className="text-xs text-muted-foreground mt-1 space-y-0.5">
                        {l.topConcerns.slice(0, 2).map((c, idx) => (
                          <li key={idx} className="truncate">
                            • <span className="font-medium">{c.category.toLowerCase()}:</span> {c.message}
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground mt-1">
                      <Clock className="h-3 w-3" />
                      Score: {Math.round(l.healthScore)}/100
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

export function DealRiskWidget({ atRisk }: DealRiskWidgetProps) {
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

export function ListingApptPrepWidget({ preps }: Props) {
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
export function ResumeIntakeCard() {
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

export function TimeToValueCard() {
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
export function OpenActionsCard() {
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
export function AgentCommandStrip({ briefing, onRefreshBriefing, refreshing, bookSize, inFocusCard = false }: AgentCommandStripProps) {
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
