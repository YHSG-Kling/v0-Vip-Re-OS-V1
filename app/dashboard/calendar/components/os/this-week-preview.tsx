"use client"

import { useState, useEffect, useTransition } from "react"
import { createClient } from "@/lib/supabase/client"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Calendar, ChevronRight, Clock, Sparkles, AlertTriangle } from "lucide-react"
import Link from "next/link"
import { generateWeeklyPlan } from "@/app/actions/ai-calendar-management"
import { AI_PLANNING_OFF_EVENT, plainAiOffLine } from "@/lib/ai/ai-error"
import type { QuietRow } from "@/app/components/shared/role-gate-notice"

// Stable singleton — createClient() inside a component body creates a new object
// on every render, which breaks useEffect dependency comparisons.
const supabase = createClient()

interface ThisWeekPreviewProps {
  agentId: string
  /** The agent home's "Nothing to show yet" strip (app/components/shared/role-gate-notice.tsx NothingToShowYetStrip). Given,
   *  a week with no showings and no plan is not drawn as a card ("No upcoming events" alone in a box — wave 159 round QZ
   *  pass 7, lane UA): the strip gets its one row, with the calendar as its step. */
  onQuiet?: (key: string, row: QuietRow | null) => void
}

const QUIET_KEY = "this-week"
/** Only showings are read here, so the row says showings — never "no events" for a calendar it did not read. */
const QUIET_ROW: QuietRow = { title: "This week", line: "No showings booked for the rest of the week.", action: { label: "Open calendar", href: "/dashboard/calendar" } }

type WeeklyPlan = {
  weekOverview: {
    focus: string
    keyPriorities: string[]
    expectedOutcomes: string[]
  }
  dailyThemes: Array<{
    day: string
    theme: string
    topPriority: string
  }>
  transactionFocus: Array<{
    transaction: string
    status: string
    thisWeekActions: string[]
    riskLevel: string
  }>
}

type DayEvent = {
  id: string
  title: string
  time: string
  type: string
}

const EVENT_TYPE_COLORS: Record<string, string> = {
  showing: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
  tour: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300",
  closing: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300",
  inspection: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300",
  appointment: "bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-300",
  follow_up: "bg-teal-100 text-teal-700 dark:bg-teal-900/30 dark:text-teal-300",
  default: "bg-slate-100 text-slate-700 dark:bg-slate-900/30 dark:text-slate-300",
}

export function ThisWeekPreview({ agentId, onQuiet }: ThisWeekPreviewProps) {

  const [isPending, startTransition] = useTransition()
  const [weeklyPlan, setWeeklyPlan] = useState<WeeklyPlan | null>(null)
  // WAVE 159 (lane FB): a plan that could not be written (the action's typed aiUnavailable result, or a refusal) is said in
  // words under the button — it used to do nothing at all, so the click read as ignored.
  const [planError, setPlanError] = useState<string | null>(null)
  // AI planning is OFF for the brokerage (wave 159 round QZ, lane FR-A — the review: "AI planning is off for your brokerage"
  // sat above a "Generate AI Weekly Plan" button). While off, the button is not offered. The sentence is said ONCE on the page
  // (wave 159 round QZ pass 7, lane UA — it appeared in the Weekly Plan card AND here): learned from the Weekly Plan card
  // (its event), that card has already said it, so this one only drops the button (`aiOffSaidElsewhere`); learned from this
  // card's own attempt, nobody else has, so the line is shown here (`aiOff`).
  const [aiOff, setAiOff] = useState<string | null>(null)
  const [aiOffSaidElsewhere, setAiOffSaidElsewhere] = useState(false)
  useEffect(() => {
    const onOff = () => setAiOffSaidElsewhere(true)
    window.addEventListener(AI_PLANNING_OFF_EVENT, onOff)
    return () => window.removeEventListener(AI_PLANNING_OFF_EVENT, onOff)
  }, [])
  const [upcomingEvents, setUpcomingEvents] = useState<DayEvent[]>([])
  const [loading, setLoading] = useState(true)
  // A refused read is said as one — it never reads as "no showings" (CLAUDE.md §3: supabase-js RESOLVES refusals).
  const [readError, setReadError] = useState(false)

  useEffect(() => {
    async function loadWeekData() {
      setLoading(true)
      const now = new Date()
      const weekStart = new Date(now)
      weekStart.setDate(weekStart.getDate() - weekStart.getDay())
      const weekEnd = new Date(weekStart)
      weekEnd.setDate(weekEnd.getDate() + 7)

      // Fetch upcoming events for preview
      const { data: showings, error: showingsError } = await supabase
        .from("showings")
        .select("id, scheduled_at, notes, listing_id")
        .eq("agent_id", agentId)
        .gte("scheduled_at", now.toISOString())
        .lt("scheduled_at", weekEnd.toISOString())
        .neq("status", "cancelled")
        .order("scheduled_at")
        .limit(5)

      const events: DayEvent[] = (showings || []).map((s: any) => ({
        id: s.id,
        title: s.notes || "Showing",
        time: new Date(s.scheduled_at).toLocaleString([], {
          weekday: "short",
          hour: "numeric",
          minute: "2-digit",
        }),
        type: "showing",
      }))

      setReadError(!!showingsError)
      setUpcomingEvents(events)
      // No persistent plan store — plan is generated on-demand and held in local state only
      setLoading(false)
    }
    loadWeekData()
  }, [agentId])

  const handleGeneratePlan = () => {
    const weekStart = new Date()
    weekStart.setDate(weekStart.getDate() - weekStart.getDay())

    setPlanError(null)
    startTransition(async () => {
      try {
        const res = await generateWeeklyPlan({
          agentId,
          weekStartDate: weekStart.toISOString().split("T")[0],
        })
        if (res.success && res.weeklyPlan) {
          setWeeklyPlan(res.weeklyPlan as WeeklyPlan)
        } else {
          const off = plainAiOffLine(res.error ?? null)
          if (off) setAiOff(off)
          else setPlanError(res.error ?? "This week's plan could not be written right now.")
        }
      } catch {
        setPlanError("This week's plan could not be written right now.")
      }
    })
  }

  // Nothing this week and nothing planned: one row in the strip instead of a card (only where the page has the strip).
  const quiet = !loading && !readError && upcomingEvents.length === 0 && !weeklyPlan && !planError && !aiOff && !isPending
  useEffect(() => {
    onQuiet?.(QUIET_KEY, quiet ? QUIET_ROW : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reported when the state changes, not when the callback's identity does
  }, [quiet])
  if (onQuiet && (loading || quiet)) return null

  if (loading) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <Calendar className="h-4 w-4" />
            This Week Preview
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground text-center py-4">Loading...</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-sm flex items-center gap-2">
            <Calendar className="h-4 w-4" />
            This Week Preview
          </CardTitle>
          <Link href="/dashboard/calendar">
            <Button variant="ghost" size="sm" className="text-xs h-7">
              Open Calendar
              <ChevronRight className="h-3 w-3 ml-1" />
            </Button>
          </Link>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Upcoming Events */}
        {upcomingEvents.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Upcoming</h4>
            <ScrollArea className="h-[120px]">
              <div className="space-y-1.5">
                {upcomingEvents.map((event) => (
                  <div
                    key={event.id}
                    className="flex items-center justify-between p-2 rounded-lg bg-muted/50"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Badge
                        className={`text-[10px] px-1.5 ${EVENT_TYPE_COLORS[event.type] || EVENT_TYPE_COLORS.default}`}
                      >
                        {event.type}
                      </Badge>
                      <span className="text-xs text-foreground truncate">{event.title}</span>
                    </div>
                    <span className="text-xs text-muted-foreground flex-shrink-0 flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {event.time}
                    </span>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </div>
        )}

        {readError ? (
          <p role="status" className="text-sm text-muted-foreground text-center py-2">This week&apos;s showings could not be read just now.</p>
        ) : upcomingEvents.length === 0 && !weeklyPlan && (
          <p className="text-sm text-muted-foreground text-center py-2">{QUIET_ROW.line}</p>
        )}

        {/* Weekly Plan */}
        {weeklyPlan ? (
          <div className="space-y-2">
            <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-1">
              <Sparkles className="h-3 w-3" />
              AI Week Focus
            </h4>
            <div className="p-2 bg-primary/5 rounded-lg">
              <p className="text-xs font-medium text-foreground">{weeklyPlan.weekOverview.focus}</p>
              {weeklyPlan.weekOverview.keyPriorities.slice(0, 2).map((p, i) => (
                <p key={i} className="text-xs text-muted-foreground mt-0.5">- {p}</p>
              ))}
            </div>

            {/* Transaction Alerts */}
            {weeklyPlan.transactionFocus.filter((t) => t.riskLevel === "high").length > 0 && (
              <div className="p-2 bg-destructive/10 rounded-lg">
                <div className="flex items-center gap-1 text-xs font-medium text-destructive">
                  <AlertTriangle className="h-3 w-3" />
                  High-Risk Transactions
                </div>
                {weeklyPlan.transactionFocus
                  .filter((t) => t.riskLevel === "high")
                  .slice(0, 2)
                  .map((t, i) => (
                    <p key={i} className="text-xs text-muted-foreground mt-0.5">{t.transaction}</p>
                  ))}
              </div>
            )}
          </div>
        ) : aiOff ? (
          <p role="status" className="text-xs text-muted-foreground" data-ai-off="">{aiOff}</p>
        ) : aiOffSaidElsewhere ? null : (
          <Button
            variant="outline"
            size="sm"
            className="w-full text-xs"
            onClick={handleGeneratePlan}
            disabled={isPending}
          >
            <Sparkles className="h-3 w-3 mr-1.5" />
            {isPending ? "Generating..." : "Generate AI Weekly Plan"}
          </Button>
        )}
        {planError && !weeklyPlan && (
          <p role="status" className="mt-2 text-xs text-muted-foreground">{planError} Nothing was changed.</p>
        )}
      </CardContent>
    </Card>
  )
}
