"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import {
  Trophy,
  AlertTriangle,
  Target,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Lightbulb,
  ChevronRight,
  Users,
  Home,
  Clock,
  Loader2,
  TrendingUp,
  Brain,
  Flame,
  Gauge,
} from "lucide-react"
import { toast } from "sonner"
import { generateWeeklyCoachingReport } from "@/app/actions/coaching"
import { respondToCoachingMomentAction } from "@/app/actions/onboarding/mentor-session"
import type { MomentPlan as MomentCard, TeamMomentRow } from "@/lib/kernel/agent-coaching"
import { BUYER_STAGE_LABELS, isBuyerStage } from "@/lib/contacts/buyer-stage"
import { WORDS_ONLY, plainLabel } from "@/app/components/layout/plain-label"
import { resolveInterventionAction } from "@/app/actions/deal-health-actions"
import { aiCoachGoalProgress } from "@/app/actions/ai-agent-goals"
import { getAgentCoachingInsights } from "@/app/actions/ai-predictions"
import { completeSuggestion, dismissSuggestion } from "@/app/actions/assistant"
import { createTask } from "@/app/actions/tasks"

interface WeeklyReport {
  id: string
  overall_score: number | null; score_basis?: string // the score's basis in words (lib/kernel/agent-coaching.ts)
  headline: string
  wins: string[]
  gaps: string[]
  top_recommendation: string
  recommended_actions: string[]
  deal_focus: string
  created_at: string
  /** Why the top recommendation beat the runner-up, and its evidence (lib/kernel/agent-coaching.ts — wave 159 ZD3). */
  why_this_focus?: string | null
  focus_evidence?: string[]
  /** When last week's focus did not move: how the next approach was picked, and the agent's own record behind it. */
  next_plan?: { basis: "learned" | "untried" | "standard" | "ask"; label: string; evidence: string[] } | null
  /** The focus is one of the headline's things to fix: it reads "Fix first", the rest "Also to fix" (lib/kernel/agent-coaching.ts). */
  focus_is_fix?: boolean
  /** Where the focus is learned (a course focus): the Academy. */
  focus_door?: { label: string; href: string } | null
}

/** PURE — the cards that share an earlier card's playbook (the same stage and the same playbook), by the earlier card's name.
 *  A playbook is written per STAGE, so two clients in one stage read the same one; it is shown in full once, and every later card
 *  folds its copy (wave 159 round QZ, lane SA — the review, coaching: buyer cards repeated the same talking points, signals and
 *  "Next:" down a 1,000 px column). */
function playbookFolds<T>(items: readonly T[], keyOf: (item: T) => string, nameOf: (item: T) => string): Array<{ collapsed: boolean; sameAs: string | null }> {
  const firstByKey = new Map<string, string>()
  return items.map((item, i) => {
    const key = keyOf(item)
    const earlier = firstByKey.get(key) ?? null
    if (!earlier) firstByKey.set(key, nameOf(item))
    return { collapsed: i > 0, sameAs: earlier }
  })
}

interface BuyerCoachingItem {
  contact: {
    id: string
    first_name: string
    last_name: string
    buyer_stage: string
    contact_persona: string | null
  }
  coaching: {
    coaching_headline: string
    suggested_talking_points: string[]
    common_objections: { objection: string; response: string }[]
    next_action_prompt: string
    success_signals: string[]
    risk_signals: string[]
  }
}

interface SellerCoachingItem {
  listing: {
    id: string
    property_address: string
    lifecycle_stage: string
    seller_persona: string | null
  }
  coaching: {
    coaching_headline: string
    suggested_talking_points: string[]
    common_objections: { objection: string; response: string }[]
    next_action_prompt: string
    success_signals: string[]
    risk_signals: string[]
  }
}

interface Intervention {
  id: string
  severity: "critical" | "high" | "medium" | "low"
  issue_detected: string
  ai_recommendation: string | null; open_task?: InterventionOpenTask | null // the deal's open task, its tense worked out today (page.tsx)
  created_at: string
}

interface Suggestion {
  id: string
  title: string
  description: string
  priority: number
  status: string
}

interface CallCoachingTip {
  category: string
  priority: string
  tip: string
  improvement_area: string
}

interface CoachingDashboardClientProps {
  agentId: string
  brokerageId: string
  userId: string
  weeklyReport: WeeklyReport | null
  buyerCoaching: BuyerCoachingItem[]
  sellerCoaching: SellerCoachingItem[]
  interventions: Intervention[]
  /** The interventions read (or the read of their deals) was refused: the card says so instead of "No deal needs you". */
  interventionsUnread?: boolean
  suggestions: Suggestion[]
  callCoachingTips: CallCoachingTip[]
  /** Teachable moments for this agent (wave 159 Y4) — the plan shape lib/kernel/agent-coaching.ts returns. */
  moments: MomentCard[]
  /** WAVE 159 round QZ (lane QE, QZ20): the coaching of the agents on the teams this person LEADS (null = they lead no team). */
  teamMoments?: { rows: TeamMomentRow[]; error: string | null } | null
}

/** Person-facing words for a team member's moment (never the stored value). */
const TEAM_MOMENT_STATE: Record<TeamMomentRow["state"], string> = { shown: "New", viewed: "Seen", accepted: "Accepted", ignored: "Set aside", completed: "Course passed" }
const TEAM_MOMENT_LEAD: Record<TeamMomentRow["lead"], string> = { mentor: "Their mentor leads", course: "A course leads", template: "A proven template leads", ask: "Nothing fits yet: they were asked what would help" }
const TEAM_PENDING_COURSE: Record<NonNullable<TeamMomentRow["pendingCourse"]>["state"], string> = { waiting_review: "is waiting for a reviewer", approved: "was approved and opens for them on their next visit", declined: "was declined by a reviewer", unknown: "could not be checked just now" }

// Score dial SVG component
function ScoreDial({ score }: { score: number }) {
  const radius = 60
  const circumference = 2 * Math.PI * radius
  const progress = (score / 100) * circumference
  const color =
    score >= 80 ? "#22c55e" : score >= 60 ? "#f59e0b" : score >= 40 ? "#f97316" : "#ef4444"

  return (
    <div className="relative mx-auto h-36 w-36" role="img" aria-label={`Weekly coaching score: ${score} out of 100`}>
      <svg className="h-full w-full -rotate-90" viewBox="0 0 140 140" aria-hidden="true">
        <circle
          cx="70" cy="70"
          r={radius}
          fill="none"
          stroke="#e5e7eb"
          strokeWidth="12"
        />
        <circle
          cx="70"
          cy="70"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference - progress}
          className="transition-all duration-1000"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-bold text-foreground">{score}</span>
        <span className="text-xs text-muted-foreground">out of 100</span>
      </div>
    </div>
  )
}

// Stage coaching card component
function StageCoachingCard({
  entityId,
  name,
  stage,
  coaching,
  type,
  collapsed = false,
  sameAs = null,
}: {
  /** After the first card the playbook folds behind one control; the next step stays in view. */
  collapsed?: boolean
  /** An earlier card in this list already shows this exact playbook (playbookFolds). */
  sameAs?: string | null
  /** contacts.id for a buyer, listings.id for a seller — the task is filed against it. */
  entityId: string
  name: string
  stage: string
  coaching: BuyerCoachingItem["coaching"] | SellerCoachingItem["coaching"]
  type: "buyer" | "seller"
}) {
  const stageBadgeColor =
    type === "buyer" ? "bg-blue-100 text-blue-700" : "bg-purple-100 text-purple-700"

  // The next action used to be rendered AS the button label with no handler —
  // a coaching sentence dressed as a control. It is guidance, so it reads as
  // guidance now, and the control beside it turns the guidance into a real task
  // on the agent's task list (tasks table, filed against this contact/listing).
  const [addingTask, setAddingTask] = useState(false)
  const [taskAdded, setTaskAdded] = useState(false)

  async function addNextActionAsTask() {
    setAddingTask(true)
    try {
      const res = await createTask({
        title: coaching.next_action_prompt,
        description: `Coaching next action for ${name} — ${coaching.coaching_headline}`,
        contactId: type === "buyer" ? entityId : undefined,
        listingId: type === "seller" ? entityId : undefined,
        priority: "high",
      })
      if (!res?.success) {
        toast.error((res as any)?.error ?? "The task was not created")
        return
      }
      setTaskAdded(true)
      toast.success("Added to your tasks")
    } catch (err: any) {
      toast.error(err?.message ?? "The task was not created")
    } finally {
      setAddingTask(false)
    }
  }

  return (
    <Card className="mb-4">
      <CardHeader className="pb-2">
        {/* Wraps with a gap (lane UB — the review: at 360 "Grace Abernathy" touched "Ready to offer"). */}
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1" data-playbook-card-header="">
          <CardTitle className="min-w-0 text-base font-medium">{name}</CardTitle>
          {/* The stage in the ladder's own words (lib/contacts/buyer-stage.ts), never the stored key in capitals. */}
          <Badge className={stageBadgeColor}>{type === "buyer" && isBuyerStage(stage) ? BUYER_STAGE_LABELS[stage] : plainLabel(WORDS_ONLY, stage)}</Badge>
        </div>
        <CardDescription>{coaching.coaching_headline}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {(() => {
          const details = (
            <>
            {/* Talking Points */}
            <div>
              <h4 className="mb-2 text-sm font-medium text-foreground">Talking Points</h4>
              <ul className="space-y-1">
                {coaching.suggested_talking_points.map((point, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-muted-foreground">
                    <ChevronRight className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" />
                    {point}
                  </li>
                ))}
              </ul>
            </div>

            {/* Objections Accordion */}
            {coaching.common_objections.length > 0 && (
              <Accordion type="single" collapsible className="w-full">
                <AccordionItem value="objections" className="border-none">
                  <AccordionTrigger className="py-2 text-sm font-medium">
                    Common Objections ({coaching.common_objections.length})
                  </AccordionTrigger>
                  <AccordionContent>
                    <div className="space-y-3">
                      {coaching.common_objections.map((obj, i) => (
                        <div key={i} className="rounded-lg bg-muted/50 p-3">
                          <p className="text-sm font-medium text-foreground">"{obj.objection}"</p>
                          <p className="mt-1 text-sm text-muted-foreground">{obj.response}</p>
                        </div>
                      ))}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            )}

            {/* Success / Risk Signals */}
            <div className="flex gap-4">
              {coaching.success_signals.length > 0 && (
                <div className="flex-1">
                  <h4 className="mb-1 text-xs font-medium text-green-700">Success Signals</h4>
                  <ul className="space-y-1">
                    {coaching.success_signals.slice(0, 2).map((signal, i) => (
                      <li key={i} className="text-xs text-green-700">
                        {signal}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {coaching.risk_signals.length > 0 && (
                <div className="flex-1">
                  <h4 className="mb-1 text-xs font-medium text-red-600">Risk Signals</h4>
                  <ul className="space-y-1">
                    {coaching.risk_signals.slice(0, 2).map((signal, i) => (
                      <li key={i} className="text-xs text-red-600">
                        {signal}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            </>
          )
          return collapsed ? (
            <Accordion type="single" collapsible className="w-full" data-playbook-folded={sameAs ? "same" : "stage"}>
              <AccordionItem value="playbook" className="border-none">
                <AccordionTrigger className="py-2 text-sm font-medium">
                  {sameAs ? `Same playbook as ${sameAs}: show it` : "Show the playbook for this stage"}
                </AccordionTrigger>
                <AccordionContent>
                  <div className="space-y-4">{details}</div>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          ) : details
        })()}

        {/* Next Action */}
        {coaching.next_action_prompt && (
          <div className="space-y-2 rounded-lg border border-primary/20 bg-primary/5 p-3">
            <p className="text-sm text-foreground">
              <span className="font-medium">Next: </span>
              {coaching.next_action_prompt}
            </p>
            {/* A compact text button, not a full-width one (lane UB — the review: five full-width "Add as task" buttons carried
                the same weight as the page's one primary, the Academy fix). */}
            <Button
              variant="ghost"
              size="sm"
              className="-ml-2 h-auto min-h-touch px-2 text-primary hover:text-primary sm:min-h-8"
              onClick={addNextActionAsTask}
              disabled={addingTask || taskAdded}
            >
              {taskAdded ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Added to your tasks
                </>
              ) : addingTask ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Adding…
                </>
              ) : (
                <>
                  <Target className="h-3.5 w-3.5" aria-hidden="true" />
                  Add as task
                </>
              )}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// Severity badge colors
const severityColors: Record<string, string> = {
  critical: "bg-red-100 text-red-700 border-red-200",
  high: "bg-orange-100 text-orange-700 border-orange-200",
  medium: "bg-amber-100 text-amber-700 border-amber-200",
  low: "bg-blue-100 text-blue-700 border-blue-200",
}

export function CoachingDashboardClient({
  agentId,
  brokerageId,
  userId,
  weeklyReport,
  buyerCoaching,
  sellerCoaching,
  interventions,
  interventionsUnread = false,
  suggestions,
  callCoachingTips,
  moments, buyerCoachingUnread = 0, buyerListUnread = false, teamMoments = null, sellerCoachingUnread = 0, aiOff = null,
}: CoachingDashboardClientProps & BuyerReadState) {
  const router = useRouter()
  const [localMoments, setLocalMoments] = useState<MomentCard[]>(moments)
  const [momentBusy, setMomentBusy] = useState<string | null>(null)
  // A moment on screen is VIEWED (first link of the feedback loop). Viewing is recorded, never rewarded.
  useEffect(() => {
    for (const m of moments) if (m.state === "shown") void respondToCoachingMomentAction(m.momentId, "viewed")
  }, [moments])
  async function respondToMoment(id: string, event: "accepted" | "ignored") {
    setMomentBusy(id)
    try {
      const r = await respondToCoachingMomentAction(id, event)
      if (!r.ok) { toast.error(r.error); return }
      setLocalMoments((cur) => cur.map((m) => (m.momentId === id ? { ...m, state: r.state as MomentCard["state"], course: m.course ? { ...m.course, enrolled: r.enrolled || m.course.enrolled } : null } : m)))
      toast.success(event === "accepted" ? "Added to your plan." : "Set aside.")
    } finally { setMomentBusy(null) }
  }
  const [isGenerating, setIsGenerating] = useState(false)
  const [localInterventions, setLocalInterventions] = useState(interventions)
  const [localSuggestions, setLocalSuggestions] = useState(suggestions)
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  const [executingId, setExecutingId] = useState<string | null>(null)

  // Goal Coaching tab state
  const [goalCoaching, setGoalCoaching] = useState<any>(null)
  const [goalCoachingLoading, setGoalCoachingLoading] = useState(false)
  const [goalCoachingLoaded, setGoalCoachingLoaded] = useState(false)
  // Why the analysis produced nothing. The action distinguishes "No goals set for this
  // year" from a genuine failure, and the two need different offers — re-running the
  // analysis cannot help an agent who has no goals yet.
  const [goalCoachingError, setGoalCoachingError] = useState<string | null>(null)

  // AI Insights tab state
  const [aiInsights, setAiInsights] = useState<any>(null)
  const [aiInsightsLoading, setAiInsightsLoading] = useState(false)
  const [aiInsightsLoaded, setAiInsightsLoaded] = useState(false)
  const [aiInsightsUnread, setAiInsightsUnread] = useState(false)

  // `force` lets an explicit retry re-run. Without it the tab click set
  // goalCoachingLoaded=true, so the retry button in the empty state hit the guard on
  // the first line and returned immediately — a button that could never do anything.
  function loadGoalCoaching(force = false) {
    // Goal coaching is a model call (app/actions/ai-agent-goals.ts aiCoachGoalProgress → generateObject), refused with no AI
    // provider: with AI off it is never asked for, and its tab is not offered (lane UB).
    if (aiOff) return
    if (goalCoachingLoaded && !force) return
    setGoalCoachingLoading(true)
    aiCoachGoalProgress({ agentId, brokerageId }).then((res) => {
      const ok = (res as any).success
      setGoalCoaching(ok ? (res as any).data : null)
      setGoalCoachingError(ok ? null : ((res as any).error ?? "Goal analysis failed"))
      setGoalCoachingLoaded(true)
      setGoalCoachingLoading(false)
    })
  }

  // Same `force` escape hatch as loadGoalCoaching — the Refresh button below sets
  // aiInsightsLoaded=false and calls straight back in, but this closure still sees the
  // PREVIOUS render's `true` and would return on the guard, so the button did nothing.
  function loadAiInsights(force = false) {
    if (aiInsightsLoaded && !force) return
    setAiInsightsLoading(true)
    getAgentCoachingInsights(agentId).then((res) => {
      // getAgentCoachingInsights returns a bare [] on a query error and the rollup object
      // on success. `[]` is truthy, so `res ?? null` rendered the populated branch with an
      // undefined score and zero conversations — a failure dressed up as "0 out of 0".
      // A rollup over NO conversation is the same zero (an average of nothing printed as "0/100") — none, not a score (lane UB);
      // a refused read is said as unread, never as "none analyzed".
      const unread = !res || Array.isArray(res)
      const rollup = !unread && ((res as { conversations?: unknown[] }).conversations?.length ?? 0) > 0 ? res : null
      setAiInsightsUnread(unread)
      setAiInsights(rollup)
      setAiInsightsLoaded(true)
      setAiInsightsLoading(false)
    })
  }

  const handleGenerateReport = async () => {
    setIsGenerating(true)
    try {
      await generateWeeklyCoachingReport(agentId, brokerageId)
      toast.success("New coaching report generated")
      router.refresh()
    } catch (error) {
      toast.error("Failed to generate report")
    } finally {
      setIsGenerating(false)
    }
  }

  // THE ONE RESOLVE DOOR (wave 159 round QZ, lane SQ-PI — packet m1598, review P2-5). This was a browser UPDATE wrapped in
  // bestEffort, so a refused or unmatched write (supabase-js resolves both, CLAUDE.md §3) still removed the card and said
  // "Intervention resolved". It now goes through resolveInterventionAction (app/actions/deal-health-actions.ts) — the deal
  // page's and the health page's door: session caller, the deal-work gate, a tenant-pinned and counted write. A refusal is
  // shown and the card stays.
  const handleResolveIntervention = async (id: string) => {
    setResolvingId(id)
    try {
      const r = await resolveInterventionAction({ interventionId: id })
      if (!r.success) {
        toast.error(r.error ?? "Failed to resolve intervention")
        return
      }

      setLocalInterventions((prev) => prev.filter((i) => i.id !== id))
      toast.success("Intervention resolved")
    } catch (error) {
      toast.error("Failed to resolve intervention")
    } finally {
      setResolvingId(null)
    }
  }

  // Suggestion disposition goes through the canonical server actions
  // (app/actions/assistant.ts). This used to be a raw client-side supabase
  // update whose result was never read — supabase-js RESOLVES a failed query, so
  // an RLS-blocked or missing row still fell through to
  // toast.success("Suggestion dismissed") and the card vanished from a list it
  // was never removed from. The actions report the affected row count; a refusal
  // is now shown and the card stays put.
  const handleSuggestionAction = async (id: string, action: "executed" | "ignored") => {
    setExecutingId(id)
    try {
      const res = action === "executed"
        ? await completeSuggestion(id)
        : await dismissSuggestion(id)

      if (!res.success) {
        toast.error(res.error ?? "Failed to update suggestion")
        return
      }

      setLocalSuggestions((prev) => prev.filter((s) => s.id !== id))
      toast.success(action === "executed" ? "Marked done" : "Suggestion dismissed")
    } finally {
      setExecutingId(null)
    }
  }

  const teachesCourses = localMoments.some((m) => m.course) || !!weeklyReport?.focus_door
  const teachesTemplates = localMoments.some((m) => m.template)
  const teachesWith = teachesCourses && teachesTemplates ? "courses and templates" : teachesCourses ? "courses" : teachesTemplates ? "templates" : null

  return (
    // ONE page background (lane SA — the review: a white-to-cream seam cut in above "Your articles"): this panel no longer paints
    // its own white over the page, so the cards after it (app/dashboard/coaching/page.tsx) sit on the same ground.
    <div className="p-4 sm:p-6">
      <div className="mb-6">
        {/* ONE visible title: the header already reads "Training & Coaching" (app/components/layout/header.tsx), so the page's h1
            stays for assistive tech and the document outline only (wave 159 round QZ pass 8, lane VF — the review: the title twice). */}
        <h1 className="sr-only">Training & Coaching</h1>
        <p className="text-muted-foreground">
          {/* The subtitle promises only what this page shows (lane SA — the review: "the courses and templates that teach it" over a
              page with none). Courses when a coaching moment or the focus door carries one; templates ONLY when a moment carries a
              template — a focus door is a course, so it promised templates the page did not show (pass 8, lane VF). */}
          {teachesWith
            ? `What to work on next from your own recent work, the ${teachesWith} that teach it, and a playbook for each client by stage`
            : "What to work on next from your own recent work, and a playbook for each client by stage"}
        </p>
        {/* AI off is said ONCE, in one plain line that names who can turn it on (wave 159 round QZ, lane FR-C). */}
        {/* The icon stays on the sentence's first line (lane UB: at 360 the wrapping row put it on a line of its own). */}
        {aiOff && (
          <p role="status" className="mt-2 flex items-start gap-2 text-sm text-muted-foreground" data-ai-off>
            <Brain className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0">
              {aiOff.line}
              {aiOff.supportHref && <> <Link href={aiOff.supportHref} className="font-medium text-foreground underline underline-offset-2">Ask support</Link></>}
            </span>
          </p>
        )}
      </div>

      {/* The seven ./components/os panels that used to sit here were mounted with every
          prop hardcoded ([] / null / 0) — six permanently blank cards plus a command strip
          that asserted "All systems performing well" without measuring anything. No loader
          in app/actions or lib produces the shapes they read (ConversionMetric,
          ObjectionOpportunity, CallCoachingInsight, HandoffIssue, ShowRateIssue, FocusArea
          exist nowhere else in the codebase), and every job they claimed is already done
          live: the outcome-based Weekly Report below carries the no-show rate, tour→offer
          conversion, cold book and deal-health leaks (lib/kernel/agent-coaching); AI ISA
          handoffs and per-call coaching insights render on /dashboard/voice/isa; call
          performance renders on /dashboard/voice-intelligence. Deleted rather than left
          blank — see the report; do not re-add without a loader. */}

      {/* WAVE 159 (Y4, addendum §2B): the teachable moments the OS saw for YOU — why the help fits, your next step, your
          assigned mentor, the Academy course + quiz and a proven template. Accepting enrolls you and asks your mentor for a
          check-in (no client details travel with it); showing a moment earns nothing — only a passed quiz completes. */}
      {localMoments.length > 0 && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Trophy className="h-5 w-5 text-amber-600" />Coaching for you right now</CardTitle>
            <CardDescription>Spotted from your own recent work. Your choice — nothing is assigned until you accept.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {localMoments.map((m) => (
              <div key={m.momentId} className="rounded-lg border p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium">{m.label}</p>
                  <Badge variant="outline">{m.state === "completed" ? "Completed" : m.state === "accepted" ? "Accepted" : m.state === "ignored" ? "Set aside" : "New"}</Badge>
                </div>
                <ul className="list-disc pl-5 text-sm text-muted-foreground">{m.why.map((w) => <li key={w}>{w}</li>)}</ul>
                <p className="text-sm"><span className="font-medium">Next step:</span> {m.nextAction}</p>
                {/* WAVE 159 round Z (lane ZD3, Z21): which help leads and why (mentor → course → template → ask), and the evidence. */}
                {m.leadReason && <p className="text-sm"><span className="font-medium">Start with:</span> {m.leadReason}</p>}
                {m.ask && <p className="text-sm rounded bg-muted p-2">{m.ask}</p>}
                {(m.evidence?.length ?? 0) > 0 && <ul className="list-disc pl-5 text-xs text-muted-foreground">{m.evidence.map((e) => <li key={e}>{e}</li>)}</ul>}
                {m.outcome && <p className="text-xs text-muted-foreground"><span className="font-medium">Result:</span> {m.outcome}</p>}
                {m.course && <p className="text-sm"><Link className="underline" href={m.course.link}>{m.course.title}</Link> — {m.course.completion}{m.course.enrolled ? " You are enrolled." : ""}</p>}
                {m.mentor && <p className="text-sm">Your mentor: <Link className="underline" href={m.mentor.link}>{m.mentor.name}</Link></p>}
                {m.template && <p className="text-sm">Proven template: {m.template.name} (rated {m.template.rating.toFixed(1)}, used {m.template.uses} times)</p>}
                {/* WAVE 159 round QZ (lane QE, QZ19): no course fit, so the managers wrote one; it is held for a reviewer and this
                    says where it stands (waiting, approved, declined), never a draft id. A course measured as not helping is said once,
                    in "Start with" (coachingHelpLadder's reason carries the count), not again here. */}
                {m.pendingCourse && <p role="status" className="rounded border border-dashed p-2 text-xs text-muted-foreground"><span className="font-medium text-foreground">Course on the way:</span> {m.pendingCourse.sentence}</p>}
                {(m.state === "shown" || m.state === "viewed") && (
                  <div className="flex gap-2 pt-1">
                    <Button size="sm" disabled={momentBusy === m.momentId} onClick={() => respondToMoment(m.momentId, "accepted")}>Accept{m.course ? " and enroll" : ""}</Button>
                    <Button size="sm" variant="outline" disabled={momentBusy === m.momentId} onClick={() => respondToMoment(m.momentId, "ignored")}>Not now</Button>
                  </div>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* WAVE 159 round QZ (lane QE, QZ20): a team lead steps in — each team member's topic, which help leads, the course and its
          progress, a course waiting for a reviewer, the measured result. No client detail is read or shown. */}
      {teamMoments && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Users className="h-5 w-5 text-vip-marine" />Your team&apos;s coaching</CardTitle>
            <CardDescription>What the agents on your team are working on, so you can step in. Topics and progress only, never a client&apos;s details.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm">To step in, talk it through with them (their details are on <Link className="underline" href="/dashboard/team">My Team</Link>) or point them to a course in the <Link className="underline" href="/academy">Academy</Link>. A course waiting for a reviewer is decided on <Link className="underline" href="/dashboard/admin/learning-modules/approvals">Learning Module Approvals</Link>.</p>
            {teamMoments.error ? (
              <p role="status" className="rounded-lg border border-vip-caution/40 bg-vip-caution/10 px-3 py-2 text-sm text-foreground">{teamMoments.error}</p>
            ) : teamMoments.rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">No coaching is open for your team right now.</p>
            ) : teamMoments.rows.map((r) => (
              <div key={r.momentId} className="space-y-1 rounded-lg border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{r.agentName}: {r.label}</p>
                  <Badge variant="outline">{TEAM_MOMENT_STATE[r.state]}</Badge>
                </div>
                <p className="text-sm text-muted-foreground">{TEAM_MOMENT_LEAD[r.lead]}{r.lead === "mentor" && r.mentorName ? ` (${r.mentorName})` : ""}.</p>
                {r.course && <p className="text-sm"><Link className="underline" href={r.course.link}>{r.course.title}</Link>{r.course.completed ? ": passed" : r.course.enrolled ? ": enrolled, not passed yet" : ": not started"}</p>}
                {r.pendingCourse && <p className="text-xs text-muted-foreground">The course written for this, &ldquo;{r.pendingCourse.title}&rdquo;, {TEAM_PENDING_COURSE[r.pendingCourse.state]}.</p>}
                {r.outcome && <p className="text-xs text-muted-foreground"><span className="font-medium">Result:</span> {r.outcome}</p>}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* From 1440 the report column is wider than a quarter (5 : 9 : 4 — about 302 / 544 / 242 px of the 1,136 px row, from
          266 / 556 / 266): at a quarter it was the narrowest, densest column beside the widest (wave 159 round QZ pass 8, lane
          VF — the review). Below 1440 the four-track grid (1 / 2 / 1) is unchanged. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-4 min-[1440px]:grid-cols-[minmax(0,5fr)_minmax(0,9fr)_minmax(0,4fr)]">
        {/* LEFT (1/4 width) — the Weekly Report and the Interventions (lane UB; FQ6's `lg:sticky lg:top-6` is gone: the card was
            taller than a laptop viewport and hid its own bottom — nothing in the grid sticks at any width). A HIGH or CRITICAL deal
            finding LEADS the column (wave 159 round QZ pass 9, lane XA — the review: the appraisal at risk on a Jan 7 closing sat
            below the fold at 1280/1440 and after the whole report at 360–768, under a training fix titled "Fix first"); otherwise
            the card sits under the report. ONE card, drawn in one of the two places (InterventionsCard, end of this file). */}
        <div className="space-y-6 lg:col-span-1" data-coaching-report-column="">
          {interventionLeads(localInterventions) && <InterventionsCard interventions={localInterventions} unread={interventionsUnread} resolvingId={resolvingId} onResolve={handleResolveIntervention} />}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Trophy className="h-5 w-5 text-amber-600" />
                Weekly Report
              </CardTitle>
              {/* Its real source (lane UB): the report is worked out by lib/kernel/agent-coaching.ts from the agent's own rows and
                  calls no model, so AI being off neither stops it nor its button. */}
              <CardDescription className="text-sm" data-weekly-report-source="">
                Worked out from your own deals, showings, calls and training. No AI writes it{aiOff ? ", so it keeps updating while AI is off" : ""}.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {weeklyReport ? (
                <>
                  {/* No activity is NO score (lib/kernel/agent-coaching.ts coachingScore → null); a score says what it measures. */}
                  {weeklyReport.overall_score != null && (<>
                    <ScoreDial score={weeklyReport.overall_score} />
                    {/* The formula sits under the ring behind "How this is scored" (wave 159 round QZ pass 8, lane VF — the review:
                        the scoring logic was printed in full under the dial). Closed by default; the text is still in the page. */}
                    {weeklyReport.score_basis && (
                      <details className="text-center text-xs text-muted-foreground" data-score-basis="">
                        <summary className="cursor-pointer select-none underline-offset-2 hover:underline">How this is scored</summary>
                        <p className="mt-1">{weeklyReport.score_basis}</p>
                      </details>
                    )}</>)}
                  <p className="text-center text-sm font-medium text-foreground">
                    {weeklyReport.headline}
                  </p>

                  {/* Wins — an empty week shows no heading rather than a heading over nothing. */}
                  {(weeklyReport.wins?.length ?? 0) > 0 && <div>
                    <h4 className="mb-2 flex items-center gap-1 text-sm font-medium text-green-700">
                      <CheckCircle2 className="h-4 w-4" />
                      What&apos;s working{/* not "This Week's Wins": the wins (agent-coaching strengths) are 90-day, year-to-date and current measures, not a week's — wave 159 QZ, FQ6 */}
                    </h4>
                    <ul className="space-y-1">
                      {weeklyReport.wins.map((win, i) => (
                        <li key={i} className="text-sm text-muted-foreground">
                          • {win}
                        </li>
                      ))}
                    </ul>
                    {/* What works is what the team can learn from: one link down to "Your articles" (lane UB — the review: the
                        articles form sat at the bottom with no link to the coaching above it). */}
                    <a href="#your-articles" className="mt-1 inline-flex min-h-touch items-center text-xs font-medium text-primary underline-offset-2 hover:underline sm:min-h-0">
                      Write it up for your team
                    </a>
                  </div>}

                  {/* Top Recommendation */}
                  <div className="rounded-lg bg-primary/10 p-3">
                    <h4 className="mb-1 flex items-center gap-1 text-sm font-medium text-primary">
                      <Target className="h-4 w-4" />
                      {weeklyReport.focus_is_fix ? "Coaching focus this week" : "Top Recommendation"}
                    </h4>
                    <p className="text-sm text-foreground">{weeklyReport.top_recommendation}</p>
                    {/* The page's one primary action is the fix itself (wave 159 round QZ pass 6, lane TA — the review: a pale
                        outline button under "Fix first" while three "Mark done" buttons were solid). The label wraps inside its own
                        padding (it filled the button edge to edge at 360, 1280 and 1440). */}
                    {weeklyReport.focus_door && (
                      <Button asChild size="sm" className="mt-2 h-auto min-h-touch w-full whitespace-normal px-3 py-2 leading-snug" data-focus-door="">
                        <Link href={weeklyReport.focus_door.href}>{weeklyReport.focus_door.label}</Link>
                      </Button>
                    )}
                    {weeklyReport.why_this_focus && (
                      // The sentence explains itself ("Chosen over … because …", lib/kernel/agent-coaching.ts whyFirstSentence) — no
                      // "Why this one:" label in front of it (pass 8, lane VF).
                      <p className="mt-2 text-sm text-muted-foreground">{weeklyReport.why_this_focus}</p>
                    )}
                    {(weeklyReport.focus_evidence?.length ?? 0) > 0 && (
                      <ul className="mt-1 list-disc pl-4 text-xs text-muted-foreground">
                        {weeklyReport.focus_evidence!.map((e, i) => (<li key={i}>{e}</li>))}
                      </ul>
                    )}
                    {weeklyReport.next_plan && (
                      <div className={`mt-2 border-l-2 pl-2 ${weeklyReport.next_plan.basis === "learned" ? "border-emerald-500" : "border-amber-500"}`}>
                        <p className="text-xs font-medium text-foreground">Next approach: {weeklyReport.next_plan.label}</p>
                        {weeklyReport.next_plan.evidence.length > 0 && (
                          <ul className="mt-1 list-disc pl-4 text-xs text-muted-foreground">
                            {weeklyReport.next_plan.evidence.map((e, i) => (<li key={i}>{e}</li>))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Gaps — like Wins, no heading over nothing. The focused gap is the recommendation above, said once; when it is one of the
                      headline's things to fix, this list is "Also to fix", so the two add up to the headline's count (lane SA). */}
                  {(weeklyReport.gaps?.length ?? 0) > 0 && <div>
                    <h4 className="mb-2 flex items-center gap-1 text-sm font-medium text-amber-700">
                      <AlertTriangle className="h-4 w-4" />
                      {weeklyReport.focus_is_fix ? "Also to fix" : "Areas to Improve"}
                    </h4>
                    <ul className="space-y-1">
                      {weeklyReport.gaps.map((gap, i) => (
                        <li key={i} className="text-sm text-muted-foreground">
                          • {gap}
                        </li>
                      ))}
                    </ul>
                  </div>}

                  {/* Deal Focus — shown only when it says something the top recommendation above does not. */}
                  {weeklyReport.deal_focus && weeklyReport.deal_focus !== weeklyReport.top_recommendation && (
                    <div className="text-sm text-muted-foreground">
                      <span className="font-medium">Deal Focus:</span> {weeklyReport.deal_focus}
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {new Date(weeklyReport.created_at).toLocaleDateString()}
                    </span>
                  </div>
                </>
              ) : (
                <div className="py-8 text-center">
                  <p className="mb-4 text-sm text-muted-foreground">No report generated yet</p>
                </div>
              )}

              <Button
                onClick={handleGenerateReport}
                disabled={isGenerating}
                className="h-auto min-h-9 w-full whitespace-normal"
                variant="outline"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Generating...
                  </>
                ) : (
                  <>
                    <RefreshCw className="mr-2 h-4 w-4" />
                    Generate New Report
                  </>
                )}
              </Button>
            </CardContent>
          </Card>

          {/* Under the report when no high or critical finding leads the column above (interventionLeads — lane XA). */}
          {!interventionLeads(localInterventions) && <InterventionsCard interventions={localInterventions} unread={interventionsUnread} resolvingId={resolvingId} onResolve={handleResolveIntervention} />}
        </div>

        {/* CENTER — Stage Playbooks (2/4 width). No inner max-height scroll on any tab or side card (wave 159 round QZ, lane FQ6):
            the 600/300 px boxes clipped the third suggestion, a "Mark done" button and the second buyer playbook at 1280/1440. */}
        <div className="lg:col-span-2 min-[1440px]:col-span-1">
          <Card>
            <CardHeader>
              <CardTitle>Stage Playbooks</CardTitle>
              <CardDescription>
                {/* With AI off a playbook is not refreshed: the engines serve the one on file as it stands, or the standard one when
                    none is on file (lib/intelligence/coaching-engine.ts, lib/seller-coaching/coaching-generator.ts — lane FR-C). "A
                    standard playbook" was true only of the second (lane UB). */}
                {aiOff ? "The playbook on file for each client's journey stage, or the standard one where none is on file" : "AI coaching tailored to each client's journey stage"}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Tabs defaultValue="buyers">
                {/* 2×2 below 1440 — four across only from 1440 (wave 159 round QZ pass 8, lane VF — the review: at 1280 the four
                    tabs jammed edge to edge in the 476 px column). The shared TabsList (app/components/ui/tabs.tsx) is untouched. */}
                <TabsList className="mb-4 grid h-auto w-full grid-cols-2 gap-1 min-[1440px]:grid-cols-4">
                  <TabsTrigger value="buyers" className="text-xs gap-1">
                    <Users className="h-3.5 w-3.5" />
                    Buyers ({buyerCoaching.length})
                  </TabsTrigger>
                  <TabsTrigger value="sellers" className="text-xs gap-1">
                    <Home className="h-3.5 w-3.5" />
                    Sellers ({sellerCoaching.length})
                  </TabsTrigger>
                  {/* Arrow, not a bare reference — a bare handler would pass the
                      MouseEvent as `force` (truthy) and refetch on every tab click.
                      With AI off the tab is not offered (lane UB): goal coaching is a model call the missing provider refuses, and
                      the banner above names it among what is off. */}
                  {/* Disabled, it still READS (lane XA — the review: the 50%-opacity tab was barely visible): full-strength muted text
                      that says why, instead of the shared trigger's disabled:opacity-50 (app/components/ui/tabs.tsx, untouched). */}
                  {/* Wraps inside its cell (wave 159 round QZ final capture — the scorer: at 360 "Goal Coaching (AI off)" spilled
                      past the left edge of the tab track, and at 1440 ran into "Past insights"). The shared trigger is nowrap. */}
                  <TabsTrigger value="goals" className="text-xs gap-1 h-auto whitespace-normal text-center leading-tight disabled:opacity-100 disabled:text-muted-foreground" onClick={() => loadGoalCoaching()} disabled={!!aiOff} data-ai-needed={aiOff ? "off" : undefined}>
                    <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                    {aiOff ? "Goal Coaching (AI off)" : "Goal Coaching"}
                  </TabsTrigger>
                  {/* Arrow, not a bare reference — a bare handler passes the MouseEvent as
                      `force` (truthy) and refetches on every tab click.
                      With AI off this tab only READS analyses made while AI was on (app/actions/ai-predictions.ts
                      getAgentCoachingInsights reads conversation_intelligence; no model call), so it says "Past insights" (lane UB). */}
                  <TabsTrigger value="insights" className="text-xs gap-1" onClick={() => loadAiInsights()}>
                    <Brain className="h-3.5 w-3.5" aria-hidden="true" />
                    {aiOff ? "Past insights" : "AI Insights"}
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="buyers">
                  {buyerListUnread || buyerCoachingUnread > 0 ? (
                    <p role="status" className="mb-3 flex items-start gap-2 rounded-lg border border-vip-caution/40 bg-vip-caution/10 px-3 py-2 text-sm text-foreground">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-vip-caution" aria-hidden="true" />
                      <span>{buyerListUnread
                        ? "Your buyers could not be read just now, so no buyer coaching is shown. Refresh in a moment."
                        : `${buyerCoachingUnread} buyer${buyerCoachingUnread === 1 ? "" : "s"} could not be read just now — their coaching card${buyerCoachingUnread === 1 ? " is" : "s are"} not shown.`}</span>
                    </p>
                  ) : null}
                  {buyerCoaching.length === 0 ? (
                    buyerListUnread || buyerCoachingUnread > 0 ? null : (
                      <div className="py-12 text-center">
                        <Users className="mx-auto mb-4 h-12 w-12 text-muted-foreground/50" />
                        <p className="text-muted-foreground">No active buyers in pipeline</p>
                        {/* A first step, not a dead end (wave 159 FB): the contact form opens on the Buyer type. */}
                        <Button asChild size="sm" variant="outline" className="mt-4">
                          <Link href="/crm/contacts/new">
                            <Users className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                            Add a buyer
                          </Link>
                        </Button>
                      </div>
                    )
                  ) : (
                    (() => {
                      const buyerName = (item: BuyerCoachingItem) => `${item.contact.first_name} ${item.contact.last_name}`
                      const folds = playbookFolds(buyerCoaching, (item) => `${item.contact.buyer_stage}|${item.coaching.coaching_headline}`, buyerName)
                      return buyerCoaching.map((item, i) => (
                        <StageCoachingCard
                          key={item.contact.id}
                          entityId={item.contact.id}
                          name={buyerName(item)}
                          stage={item.contact.buyer_stage}
                          coaching={item.coaching}
                          type="buyer"
                          collapsed={folds[i].collapsed}
                          sameAs={folds[i].sameAs}
                        />
                      ))
                    })()
                  )}
                </TabsContent>

                <TabsContent value="sellers">
                  {sellerCoachingUnread > 0 && (
                    <p role="status" className="mb-3 flex items-start gap-2 rounded-lg border border-vip-caution/40 bg-vip-caution/10 px-3 py-2 text-sm text-foreground">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-vip-caution" aria-hidden="true" />
                      <span>{`${sellerCoachingUnread} seller playbook${sellerCoachingUnread === 1 ? "" : "s"} could not be written — ${sellerCoachingUnread === 1 ? "it is" : "they are"} not shown.`}</span>
                    </p>
                  )}
                  {sellerCoaching.length === 0 ? (
                    sellerCoachingUnread > 0 ? null : <div className="py-12 text-center">
                      <Home className="mx-auto mb-4 h-12 w-12 text-muted-foreground/50" />
                      <p className="text-muted-foreground">No active sellers in pipeline</p>
                    </div>
                  ) : (
                    (() => {
                      const folds = playbookFolds(sellerCoaching, (item) => `${item.listing.lifecycle_stage || "pre_listing"}|${item.coaching.coaching_headline}`, (item) => item.listing.property_address)
                      return sellerCoaching.map((item, i) => (
                        <StageCoachingCard
                          key={item.listing.id}
                          entityId={item.listing.id}
                          name={item.listing.property_address}
                          stage={item.listing.lifecycle_stage || "pre_listing"}
                          coaching={item.coaching}
                          type="seller"
                          collapsed={folds[i].collapsed}
                          sameAs={folds[i].sameAs}
                        />
                      ))
                    })()
                  )}
                </TabsContent>

                {/* Goal Coaching Tab */}
                <TabsContent value="goals" className="space-y-4">
                  {goalCoachingLoading ? (
                    <div className="flex items-center gap-2 py-8 justify-center text-muted-foreground text-sm">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Analyzing your goal progress…
                    </div>
                  ) : !goalCoaching ? (
                    <div className="py-12 text-center space-y-3">
                      <TrendingUp className="mx-auto h-12 w-12 text-muted-foreground/40" />
                      {/* Two different dead ends, two different offers. Re-running the
                          analysis is useless when the cause is that no goals exist —
                          the agent has to set them first. */}
                      {/^No goals set/i.test(goalCoachingError ?? "") ? (
                        <>
                          <p className="text-muted-foreground text-sm">
                            No goals set for {new Date().getFullYear()} yet — your coach needs targets
                            before it can tell you how you&apos;re tracking.
                          </p>
                          <Button size="sm" variant="outline" asChild>
                            <Link href="/dashboard/goals">
                              <Target className="h-3.5 w-3.5 mr-1.5" />
                              Set your goals
                            </Link>
                          </Button>
                        </>
                      ) : (
                        <>
                          <p className="text-muted-foreground text-sm">
                            {goalCoachingError
                              ? `Couldn't analyze your goals: ${goalCoachingError}`
                              : "Goal analysis hasn't run yet."}
                          </p>
                          <Button size="sm" variant="outline" onClick={() => loadGoalCoaching(true)}>
                            <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                            Try again
                          </Button>
                        </>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Overall status */}
                      <div className="flex items-center justify-between p-3 rounded-lg border bg-muted/30">
                        <div>
                          <p className="text-xs uppercase tracking-wide text-muted-foreground mb-0.5">Overall Status</p>
                          <p className="font-semibold capitalize text-sm">{goalCoaching.overallStatus?.replace(/_/g, " ")}</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Gauge className="h-4 w-4 text-muted-foreground" />
                          <span className="text-2xl font-bold tabular-nums">{goalCoaching.overallScore}</span>
                          <span className="text-xs text-muted-foreground">/100</span>
                        </div>
                      </div>

                      {/* Per-goal breakdown */}
                      {goalCoaching.byGoal && goalCoaching.byGoal.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">By Goal</p>
                          {goalCoaching.byGoal.map((g: any, i: number) => {
                            const statusColor = g.status === "ahead" ? "text-emerald-700" : g.status === "on_track" ? "text-blue-700" : "text-amber-700"
                            return (
                              <div key={i} className="p-3 rounded-lg border space-y-1">
                                <div className="flex items-center justify-between">
                                  <p className="text-sm font-medium capitalize">{g.goal_type?.replace(/_/g, " ")}</p>
                                  <span className={`text-xs font-medium ${statusColor}`}>{g.status?.replace(/_/g, " ")}</span>
                                </div>
                                <p className="text-xs text-muted-foreground">{g.coaching}</p>
                                {g.paceNeeded > 0 && (
                                  <p className="text-xs text-muted-foreground">Pace needed: <span className="font-medium">{g.paceNeeded}/month</span></p>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )}

                      {/* Weekly actions */}
                      {goalCoaching.weeklyActions && goalCoaching.weeklyActions.length > 0 && (
                        <div>
                          <p className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1.5">This Week's Actions</p>
                          <ul className="space-y-1.5">
                            {goalCoaching.weeklyActions.map((a: string, i: number) => (
                              <li key={i} className="flex items-start gap-2 text-sm">
                                <Badge variant="outline" className="text-[10px] mt-0.5 shrink-0">{i + 1}</Badge>
                                <span>{a}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Motivational message */}
                      {goalCoaching.motivationalMessage && (
                        <div className="p-3 rounded-lg bg-primary/5 border border-primary/20">
                          <p className="text-sm italic text-muted-foreground">{goalCoaching.motivationalMessage}</p>
                        </div>
                      )}

                      {/* force, not setLoaded(false)+call — the state update isn't visible to
                          this closure, so the un-forced call bailed on the guard. */}
                      <Button size="sm" variant="ghost" className="w-full text-xs" onClick={() => loadGoalCoaching(true)}>
                        <RefreshCw className="h-3 w-3 mr-1.5" />
                        Refresh
                      </Button>
                    </>
                  )}
                </TabsContent>

                {/* AI Insights Tab */}
                <TabsContent value="insights" className="space-y-4">
                  {/* Their real source, with AI off (lane UB): every row here was written by the AI analysis of a conversation
                      (app/actions/ai-predictions.ts analyzeConversation), which cannot run without a provider. */}
                  {aiOff && !aiInsightsLoading && aiInsights ? (
                    <p className="text-xs text-muted-foreground" data-insight-source="">
                      From the AI analysis of your conversations, made before it was turned off. New conversations are not analyzed until it is back on.
                    </p>
                  ) : null}
                  {aiInsightsLoading ? (
                    <div className="flex items-center gap-2 py-8 justify-center text-muted-foreground text-sm">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Loading conversation insights…
                    </div>
                  ) : !aiInsights ? (
                    <div className="py-12 text-center space-y-3">
                      <Brain className="mx-auto h-12 w-12 text-muted-foreground/40" />
                      <p className="text-muted-foreground text-sm">{aiInsightsUnread ? "Your conversation insights could not be read just now." : aiOff ? "No conversation was analyzed before AI was turned off, so there is nothing to show." : "No conversation intelligence yet."}</p>
                    </div>
                  ) : (
                    <>
                      {/* Avg them-first score */}
                      <div className="flex items-center justify-between p-3 rounded-lg border bg-muted/30">
                        <div>
                          <p className="text-xs uppercase tracking-wide text-muted-foreground mb-0.5">Avg "Them First" Score</p>
                          <p className="text-xs text-muted-foreground">Across {aiInsights.conversations?.length ?? 0} recent conversations</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Flame className="h-4 w-4 text-orange-600" />
                          <span className="text-2xl font-bold tabular-nums">{aiInsights.averageThemFirstScore ?? "—"}</span>
                          <span className="text-xs text-muted-foreground">/100</span>
                        </div>
                      </div>

                      {/* Improvement areas */}
                      {aiInsights.improvementAreas && aiInsights.improvementAreas.length > 0 && (
                        <div>
                          <p className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1.5">Top Improvement Areas</p>
                          <ul className="space-y-1.5">
                            {aiInsights.improvementAreas.map((area: string, i: number) => (
                              <li key={i} className="flex items-start gap-2 text-sm">
                                <ChevronRight className="h-3.5 w-3.5 mt-0.5 text-primary shrink-0" />
                                <span>{area}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Per-conversation list */}
                      {aiInsights.conversations && aiInsights.conversations.length > 0 && (
                        <div>
                          <p className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1.5">Recent Conversations</p>
                          <ul className="space-y-2">
                            {aiInsights.conversations.map((c: any, i: number) => {
                              const score = c.them_first_score ?? 0
                              const color = score >= 70 ? "text-emerald-700" : score >= 50 ? "text-amber-700" : "text-red-700"
                              return (
                                <li key={i} className="flex items-center justify-between text-sm border rounded-lg px-3 py-2">
                                  <div className="min-w-0">
                                    <p className="text-xs text-muted-foreground capitalize">{c.conversation_type?.replace(/_/g, " ") ?? "Conversation"}</p>
                                    <p className="text-xs text-muted-foreground">{c.analyzed_at ? new Date(c.analyzed_at).toLocaleDateString() : "—"}</p>
                                  </div>
                                  <span className={`font-semibold tabular-nums ${color}`}>{score}</span>
                                </li>
                              )
                            })}
                          </ul>
                        </div>
                      )}

                      <Button size="sm" variant="ghost" className="w-full text-xs" onClick={() => loadAiInsights(true)}>
                        <RefreshCw className="h-3 w-3 mr-1.5" />
                        Refresh
                      </Button>
                    </>
                  )}
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        </div>

        {/* RIGHT — Live Intelligence Feed (1/4 width): Call Behavior and Suggestions. The Interventions card moved under the
            Weekly Report (lane UB; survivor: the card marked data-coaching-interventions in the left column above). */}
        <div className="space-y-6 lg:col-span-1">
          {/* Call Behavior — the notes the analysis of each recorded call wrote (getCoachingTips reads call_coaching_insights, last 7
              days, not dismissed). Their real source (lane UB): lib/voice/call-coaching.ts projects them from a call's AI analysis
              (lib/voice/call-analysis.ts, app/actions/ai-voice-transcription.ts), so they are per-call notes, not "patterns", and
              with AI off nothing new arrives — any shown were made while it was on. The per-call list lives on /dashboard/voice/isa. */}
          {callCoachingTips.length > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Gauge className="h-5 w-5 text-sky-600" aria-hidden="true" />
                  Call Behavior ({callCoachingTips.length})
                </CardTitle>
                <CardDescription className="text-xs" data-call-notes-source="">
                  {aiOff
                    ? "From the AI analysis of your calls in the last 7 days, made before it was turned off. New calls are not analyzed until it is back on."
                    : "From the AI analysis of your calls in the last 7 days"}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {callCoachingTips.map((tip, i) => (
                  <div key={`${tip.category}-${i}`} className="rounded-lg border bg-card p-3">
                    <div className="mb-1 flex flex-wrap items-start justify-between gap-2">
                      {/* WAVE 159 round Z (lane ZP, running app): the stored insight_type ("objection_handling") showed as "Objection_handling" */}
                      <Badge variant="outline" className="max-w-full whitespace-normal text-left capitalize">{String(tip.category ?? "").replace(/_/g, " ")}</Badge>
                      {/* A STRENGTH carries no priority chip (lane XA — the review: "Strength" wore a "Low" chip, as if it were a
                          low-priority problem). A note to work on keeps its priority, and "low" reads low (it was drawn amber, like
                          medium). call_coaching_insights.insight_type "strength" is the live vocabulary (app/actions/assistant.ts). */}
                      {tip.category !== "strength" && (
                        <Badge
                          variant="outline"
                          className={`capitalize ${tip.priority === "high"
                            ? "border-red-200 bg-red-50 text-red-700"
                            : tip.priority === "low" ? "text-muted-foreground" : "border-amber-200 bg-amber-50 text-amber-700"}`}
                          data-tip-priority=""
                        >
                          {tip.priority}
                        </Badge>
                      )}
                    </div>
                    <p className="text-sm font-medium text-foreground">{tip.tip}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{tip.improvement_area}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Smart Suggestions. Empty, one line says so and where they come from, with the next step (lane UB — the review: "(0)"
              over "No pending suggestions" gave none). They are written as the agent works a contact or a message
              (app/actions/contact-details.ts, app/actions/ai-reply-coach.ts, app/api/providers/inbound/route.ts). */}
          <Card data-coaching-suggestions="">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Lightbulb className="h-5 w-5 text-yellow-700" aria-hidden="true" />
                {localSuggestions.length > 0 ? `Suggestions (${localSuggestions.length})` : "Suggestions"}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {localSuggestions.length === 0 ? (
                <p className="text-sm text-muted-foreground" data-empty-next-step="">
                  No suggestion is waiting. Suggestions come in as you work your contacts and their messages.{" "}
                  <Link href="/crm" className="font-medium text-foreground underline underline-offset-2">Open your contacts</Link>
                </p>
              ) : (
                localSuggestions.map((suggestion) => (
                  <div
                    key={suggestion.id}
                    className="rounded-lg border bg-card p-3"
                  >
                    <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                      <p className="min-w-0 break-words text-sm font-medium text-foreground">{suggestion.title}</p>
                      {/* WAVE 159 round Z (lane ZP, running app): priority is the word the CHECK admits (low | medium | high); "P{priority}" printed "Phigh" */}
                      {suggestion.priority ? <Badge variant="secondary" className="capitalize">{String(suggestion.priority).replace(/_/g, " ")}</Badge> : null}
                    </div>
                    {suggestion.description ? <p className="mb-2 text-xs text-muted-foreground">{suggestion.description}</p> : null}
                    <div className="flex items-center justify-between gap-2">
                      {/* A compact text button: the Fix first action above is the page's one filled primary (wave 159 round QZ pass 6,
                          lane TA; pass 7, lane UB — the review: three full-width "Mark done" buttons competed with it). */}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="-ml-2 h-auto min-h-touch px-2 sm:min-h-8"
                        onClick={() => handleSuggestionAction(suggestion.id, "executed")}
                        disabled={executingId === suggestion.id}
                      >
                        {executingId === suggestion.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        Mark done
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-auto min-h-touch px-2 sm:min-h-8"
                        aria-label={`Dismiss: ${suggestion.title}`}
                        onClick={() => handleSuggestionAction(suggestion.id, "ignored")}
                        disabled={executingId === suggestion.id}
                      >
                        <XCircle className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}

/** What the coaching page could NOT read about this agent's buyers (round Z review, C6) — declared here, after the component, so
 *  the props above keep their lines: `buyerCoachingUnread` is how many buyer cards the coaching door refused, a COUNT only (no name,
 *  no id), so the tab says some buyers could not be read instead of leaving them off silently or calling the pipeline empty;
 *  `buyerListUnread` is true when the buyer list itself was refused, and the tab then says so — never "No active buyers". */
type BuyerReadState = { buyerCoachingUnread?: number; buyerListUnread?: boolean } & CoachingPageState

/** Wave 159 round QZ (lane FR-C): `sellerCoachingUnread` counts the seller cards the page could not write (a failed model call —
 *  a COUNT, no address), the seller twin of `buyerCoachingUnread`; `aiOff` is the one plain AI-off line (lib/ai/ai-error.ts
 *  aiOffNotice — it names who can turn AI on) and, for a tenant admin only, where to ask support. Null when AI is configured. */
type CoachingPageState = { sellerCoachingUnread?: number; aiOff?: { line: string; supportHref: string | null } | null }

/** The open task on an intervention's deal (app/dashboard/coaching/page.tsx reads it from tasks for the agent's own deal): its tense
 *  is worked out when the page is read — `due_words` comes from the briefing's one rule (lib/intelligence/daily-briefing-generator.ts
 *  taskDueWords, on the brokerage's own calendar day), never from a sentence stored when the finding was written. */
type InterventionOpenTask = { id: string; title: string; due_words: string; overdue: boolean }

/** PURE — does a deal finding lead the report column? Yes when any open one is HIGH or CRITICAL (wave 159 round QZ pass 9, lane XA):
 *  a deal at risk outranks the week's training focus, so it is read first at every width. */
function interventionLeads(list: readonly Pick<Intervention, "severity">[]): boolean {
  return list.some((i) => i.severity === "high" || i.severity === "critical")
}

/** The Interventions card (lane UB's card, moved here whole so the column can draw it above or under the Weekly Report — lane XA).
 *  A deal lands here when its health check finds it at risk (app/api/cron/deal-health-scan/route.ts writes proactive_interventions
 *  for an at-risk or critical deal). Empty, it is one line that says so and where to look next — no "(0)" over "No active
 *  interventions". Under the finding: the open task on that deal with its tense worked out today ("Overdue — was due Dec 24"), so
 *  the card never reads a stored due date as current (the review: "covers this — due Dec 24" on Dec 25). */
function InterventionsCard({ interventions, unread, resolvingId, onResolve }: {
  interventions: Intervention[]; unread: boolean; resolvingId: string | null; onResolve: (id: string) => void
}) {
  return (
    <Card data-coaching-interventions="">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <AlertTriangle className="h-5 w-5 text-orange-600" aria-hidden="true" />
          {interventions.length > 0 ? `Interventions (${interventions.length})` : "Interventions"}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {interventions.length === 0 && unread ? (
          <p className="text-sm text-muted-foreground" data-interventions-unread="">
            Your deals&apos; health checks could not be read just now, so this card cannot say whether any deal needs you.{" "}
            <Link href="/dashboard/transactions" className="font-medium text-foreground underline underline-offset-2">See your deals</Link>
          </p>
        ) : interventions.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-empty-next-step="">
            No deal needs you to step in. A deal shows here when its health check finds it at risk.{" "}
            <Link href="/dashboard/transactions" className="font-medium text-foreground underline underline-offset-2">See your deals</Link>
          </p>
        ) : (
          interventions.map((intervention) => (
            <div key={intervention.id} className="rounded-lg border bg-card p-3">
              <div className="mb-2 flex items-start justify-between">
                <Badge variant="outline" className={`capitalize ${severityColors[intervention.severity] ?? ""}`}>
                  {intervention.severity}
                </Badge>
              </div>
              <p className="mb-1 text-sm font-medium text-foreground">{intervention.issue_detected}</p>
              {intervention.ai_recommendation ? <p className="mb-2 text-sm text-muted-foreground">{intervention.ai_recommendation}</p> : null}
              {intervention.open_task ? (
                <p className="mb-1 text-sm text-foreground" data-intervention-task="">
                  <span className={intervention.open_task.overdue ? "font-medium text-red-700" : "font-medium"}>{intervention.open_task.due_words}:</span>{" "}
                  <Link href={`/dashboard/tasks/${intervention.open_task.id}`} className="underline underline-offset-2">{intervention.open_task.title}</Link>
                </p>
              ) : null}
              {/* A compact text button (lane UB — the review: full-width outline buttons competed with the one primary). */}
              <Button
                size="sm"
                variant="ghost"
                className="-ml-2 h-auto min-h-touch px-2 sm:min-h-8"
                onClick={() => onResolve(intervention.id)}
                disabled={resolvingId === intervention.id}
              >
                {resolvingId === intervention.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Mark resolved
              </Button>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}
