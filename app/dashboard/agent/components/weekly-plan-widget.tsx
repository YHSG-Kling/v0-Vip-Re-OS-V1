"use client"

import { plainAiOffLine, AI_PLANNING_OFF_EVENT } from "@/lib/ai/ai-error"
import { useEffect, useState, useTransition } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Calendar, Loader2, Sparkles, ChevronLeft, ChevronRight } from "lucide-react"
import { generateWeeklyPlan } from "@/app/actions/ai-calendar-management"
import type { QuietRow } from "@/app/components/shared/role-gate-notice"

interface Props {
  agentId: string
  /** The agent home's "Nothing to show yet" strip (app/components/shared/role-gate-notice.tsx NothingToShowYetStrip). Given,
   *  the card does not draw itself while AI planning is OFF for the brokerage: it hands the strip its one row instead, and that
   *  row is the ONE place the page says AI planning is off (wave 159 round QZ pass 7, lane UA — the review: the notice sat here
   *  in a whole card AND again in This Week Preview). A temporary failure is not quiet: it stays this card, with "Try again". */
  onQuiet?: (key: string, row: QuietRow | null) => void
}

const QUIET_KEY = "weekly-plan"

function startOfWeek(d: Date): Date {
  const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1) // Monday-start
  const r = new Date(d)
  r.setDate(diff)
  r.setHours(0, 0, 0, 0)
  return r
}

function shiftWeek(d: Date, weeks: number): Date {
  const r = new Date(d)
  r.setDate(r.getDate() + weeks * 7)
  return r
}

export function WeeklyPlanWidget({ agentId, onQuiet }: Props) {
  const [weekStart, setWeekStart] = useState<Date>(() => startOfWeek(new Date()))
  const [plan, setPlan] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  // WAVE 159 round Z (lane ZP, measured on the running app): a plan the server could not write — a refusal, or a thrown
  // action when the AI service does not answer — used to fall through to "No plan generated for this week yet" (and a throw
  // escaped as an unhandled rejection), so "nobody could write it" read as "nothing was asked for". It is said now, in words.
  const [failed, setFailed] = useState(false)
  // WAVE 159 (lane FB): the action's typed "AI unavailable" result (it used to throw) — its words, shown under the failure line.
  const [unavailableReason, setUnavailableReason] = useState<string | null>(null)
  const [, startTransition] = useTransition()
  // The first answer has come back (a later week's reload keeps the card drawn while it loads).
  const [settled, setSettled] = useState(false)

  async function load(forceRegenerate = false) {
    setLoading(true)
    setFailed(false)
    setUnavailableReason(null)
    try {
      const result = await generateWeeklyPlan({
        agentId,
        weekStartDate: weekStart.toISOString(),
        forceRegenerate,
      })
      if ((result as any).success) {
        setPlan((result as any).weeklyPlan ?? null)
      } else {
        setPlan(null)
        setFailed(true)
        if ((result as any).aiUnavailable) {
          setUnavailableReason((result as any).error ?? null)
          // AI planning off is the brokerage's setting, not a hiccup: tell the page's other plan button (the week preview,
          // app/dashboard/calendar/components/os/this-week-preview.tsx) so it stops offering "Generate AI Weekly Plan" beside
          // this sentence (wave 159 round QZ, lane FR-A).
          const off = plainAiOffLine((result as any).error ?? null)
          if (off && typeof window !== "undefined") window.dispatchEvent(new CustomEvent(AI_PLANNING_OFF_EVENT, { detail: off }))
        }
      }
    } catch {
      setPlan(null)
      setFailed(true)
    } finally {
      setLoading(false)
      setSettled(true)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId, weekStart])

  // AI planning OFF is the brokerage's setting, not a hiccup — the one state with nothing to plan and nothing to retry.
  const offLine = !loading && failed ? plainAiOffLine(unavailableReason) : null
  useEffect(() => {
    onQuiet?.(QUIET_KEY, offLine ? { title: "Weekly plan", line: offLine } : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reported when the state changes, not when the callback's identity does
  }, [offLine])
  if (onQuiet && (!settled || offLine)) return null

  const weekEnd = new Date(weekStart.getTime() + 6 * 24 * 60 * 60 * 1000)
  const weekLabel = `${weekStart.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })} – ${weekEnd.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`

  return (
    <Card className="gap-2 py-4">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-primary" />
            Weekly Plan
          </span>
          <div className="flex items-center gap-1">
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              onClick={() => startTransition(() => setWeekStart((d) => shiftWeek(d, -1)))}
              aria-label="Previous week"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <span className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">{weekLabel}</span>
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              onClick={() => startTransition(() => setWeekStart((d) => shiftWeek(d, 1)))}
              aria-label="Next week"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
            <Loader2 className="h-4 w-4 animate-spin" />
            Building your week…
          </div>
        ) : failed && plainAiOffLine(unavailableReason) ? (
          // AI planning is OFF — said as what it is, with the step that changes it, and no "Try again" (it is not temporary).
          <div role="status" className="text-sm text-muted-foreground text-center py-4 space-y-2" data-ai-off="">
            <p>{plainAiOffLine(unavailableReason)} Nothing was changed.</p>
          </div>
        ) : failed ? (
          <div role="status" className="text-sm text-muted-foreground text-center py-4 space-y-2">
            <p>This week&apos;s plan could not be written right now. Nothing was changed.</p>
            {unavailableReason && unavailableReason !== "This week's plan could not be written right now." && (
              <p className="text-xs" data-ai-off={plainAiOffLine(unavailableReason) ? "" : undefined}>{plainAiOffLine(unavailableReason) ?? unavailableReason}</p>
            )}
            <Button size="sm" variant="outline" onClick={() => load()}>
              Try again
            </Button>
          </div>
        ) : !plan ? (
          <div className="text-sm text-muted-foreground text-center py-4 space-y-2">
            <Sparkles className="h-5 w-5 mx-auto opacity-50" />
            <p>No plan generated for this week yet.</p>
            <Button size="sm" variant="outline" onClick={() => load()}>
              <Sparkles className="h-3.5 w-3.5 mr-1.5" />
              Generate plan
            </Button>
          </div>
        ) : (
          <>
            {plan.summary && (
              <p className="text-xs text-muted-foreground italic">{plan.summary}</p>
            )}
            {plan.priorities && Array.isArray(plan.priorities) && plan.priorities.length > 0 && (
              <div>
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">
                  Top priorities
                </p>
                <ul className="space-y-1">
                  {plan.priorities.slice(0, 5).map((p: any, i: number) => (
                    <li key={i} className="flex items-start gap-2 text-sm">
                      <Badge variant="outline" className="text-[10px] mt-0.5 shrink-0">
                        {i + 1}
                      </Badge>
                      <span>{typeof p === "string" ? p : p.action ?? p.title ?? JSON.stringify(p)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {plan.appointments != null && (
              <div className="grid grid-cols-3 gap-2 text-xs pt-1 border-t">
                <div>
                  <p className="font-semibold tabular-nums">{plan.appointments ?? 0}</p>
                  <p className="text-muted-foreground">Appointments</p>
                </div>
                <div>
                  <p className="font-semibold tabular-nums">{plan.followUps ?? plan.follow_ups ?? 0}</p>
                  <p className="text-muted-foreground">Follow-ups</p>
                </div>
                <div>
                  <p className="font-semibold tabular-nums">{plan.deadlines ?? 0}</p>
                  <p className="text-muted-foreground">Deadlines</p>
                </div>
              </div>
            )}
            <Button size="sm" variant="ghost" className="w-full text-xs" onClick={() => load(true)}>
              <Sparkles className="h-3.5 w-3.5 mr-1.5" />
              Regenerate plan
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  )
}
