"use client"

import Link from "next/link"
import { plainLabel, PRIORITY_LABEL } from "@/app/components/layout/plain-label"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Target, CheckCircle2, UserPlus } from "lucide-react"
import { ActionPlanCard } from "@/app/components/shared/ActionPlanCard"

interface AgentNextBestActionsProps {
  briefingActions: Array<{ priority: 'high' | 'medium' | 'low'; action: string; context?: string; entity_id?: string | null }>
  dealsAtRisk: Array<{ transaction_id: string; address: string; reason?: string }>
  upcomingShowings: Array<{
    id: string
    scheduled_at: string
    listing: { address: string } | null
    contact: { first_name: string; last_name: string } | null
  }>
  actionPlans?: Array<{ id: string; title: string; description?: string; priority?: string; contact_id?: string | null; source?: string; sourceDetail?: string }>
  /** Done/Skip transition for AI Autopilot suggestions — see ActionPlanCard.onResolve. */
  onResolveAutopilot?: (planId: string, outcome: 'executed' | 'skipped') => Promise<void> | void
  /**
   * How many autopilot suggestions this agent resolved in the last 24h, read
   * from ai_autopilot_actions.executed_at (§1.2, 2026-09-04 — the column had no
   * reader, so a cleared feed and a feed that never produced anything looked
   * identical). `null` means the count could not be read; `undefined` means the
   * caller does not track it.
   */
  autopilotResolvedToday?: number | null
  /**
   * Titles Today's focus already states (the page passes the brief's priority titles). The same task used to repeat in
   * Today's focus and again here (wave 159, lane FB: "Confirm appraisal appointment" four to five times); an item stated
   * above is left out here.
   */
  excludeTitles?: string[]
  /** The size of the agent's book, so an empty card can tell a new account from a clear day. Omitted = unknown. */
  bookSize?: { contacts: number; activeDeals: number }
}

/** One spelling for comparing two action titles: case, spacing and a trailing period never make a task "different". */
function titleKey(title: string | null | undefined): string {
  return String(title ?? "").trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!]+$/, "")
}

/** Keep the first of each (task, deal-or-contact) pair, and drop any whose title is already stated above. */
function distinctBy<T>(rows: T[], keyOf: (row: T) => string, titleOf: (row: T) => string, stated: Set<string>): T[] {
  const seen = new Set<string>()
  return rows.filter((row) => {
    const key = keyOf(row)
    if (stated.has(titleKey(titleOf(row))) || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function AgentNextBestActions({
  briefingActions: briefingActionsIn,
  dealsAtRisk,
  upcomingShowings,
  actionPlans: actionPlansIn,
  onResolveAutopilot,
  autopilotResolvedToday,
  excludeTitles,
  bookSize,
}: AgentNextBestActionsProps) {
  const stated = new Set((excludeTitles ?? []).map(titleKey).filter(Boolean))
  const briefingActions = distinctBy(briefingActionsIn, (a) => `${titleKey(a.action)}|${a.entity_id ?? ""}`, (a) => a.action, stated)
  const actionPlans = actionPlansIn ? distinctBy(actionPlansIn, (p) => `${titleKey(p.title)}|${p.contact_id ?? ""}`, (p) => p.title, stated) : actionPlansIn
  const statedAbove = briefingActionsIn.length + (actionPlansIn?.length ?? 0) > briefingActions.length + (actionPlans?.length ?? 0)
  const highPriorityActions = briefingActions.filter(a => a.priority === 'high')
  const otherActions = briefingActions.filter(a => a.priority !== 'high')

  // Filter showings to next 48 hours
  const now = new Date()
  const in48Hours = new Date(now.getTime() + 48 * 60 * 60 * 1000)
  const upcomingFiltered = upcomingShowings.filter(s => {
    const scheduled = new Date(s.scheduled_at)
    return scheduled >= now && scheduled <= in48Hours
  })

  const hasUrgent = dealsAtRisk.length > 0
  const hasToday = upcomingFiltered.length > 0 || highPriorityActions.length > 0
  const hasRecommendations = otherActions.length > 0
  const hasPlans = actionPlans && actionPlans.length > 0
  const isEmpty = !hasUrgent && !hasToday && !hasRecommendations && !hasPlans

  if (isEmpty) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Target className="h-5 w-5 text-primary" />
            Next Best Actions
          </CardTitle>
        </CardHeader>
        <CardContent>
          {/* An empty card never celebrates (wave 159, lane FB): an account with no contacts got "Your pipeline is clear. Great
              work today." It now says what is true and offers the first step. */}
          {bookSize && bookSize.contacts === 0 ? (
            <div className="space-y-3 py-6 text-center">
              <UserPlus className="mx-auto h-10 w-10 text-muted-foreground" aria-hidden="true" />
              <p className="font-medium text-foreground">No contacts yet.</p>
              <p className="text-sm text-muted-foreground">Your next actions are built from your contacts and deals.</p>
              <Button asChild size="sm" className="w-full sm:w-auto">
                <Link href="/crm/contacts/new">Add your first contact</Link>
              </Button>
            </div>
          ) : (
            // Never "nothing is waiting on you" (wave 159 round QZ, fix lane FQ1): this card reads only today's brief, and the
            // Action Queue above it was full while it said so. It says what IT holds, and where the rest is, in one line.
            <p className="flex items-start gap-2 text-sm text-muted-foreground" data-nba-empty={statedAbove ? "stated-above" : "clear"}>
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>
                {statedAbove
                  ? "Nothing more from today's brief. Your next step is in Today's focus above; the Action Queue lists the rest."
                  : "Nothing from today's brief is waiting on you right now. New tasks, showings and follow-ups appear here; the Action Queue lists the rest."}
              </span>
            </p>
          )}
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Target className="h-5 w-5 text-primary" />
          Next Best Actions
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* URGENT */}
        {hasUrgent && (
          <div className="bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900 border-l-4 border-l-red-500 rounded-lg p-3">
            <p className="text-xs font-semibold text-red-700 dark:text-red-400 uppercase mb-2">Urgent</p>
            {dealsAtRisk.map((deal) => (
              <div key={deal.transaction_id} className="flex items-center justify-between gap-2 py-1">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{deal.address}</p>
                  {deal.reason && <p className="text-xs text-muted-foreground">{deal.reason}</p>}
                </div>
                <Link href={`/dashboard/transactions/${deal.transaction_id}`} className="text-xs text-primary hover:underline">
                  Open Deal
                </Link>
              </div>
            ))}
          </div>
        )}

        {/* TODAY */}
        {hasToday && (
          <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900 border-l-4 border-l-amber-500 rounded-lg p-3">
            <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 uppercase mb-2">Today</p>
            {upcomingFiltered.map((showing) => (
              <div key={showing.id} className="flex items-center justify-between gap-2 py-1">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{showing.listing?.address || 'Showing'}</p>
                  <p className="text-xs text-muted-foreground">
                    {showing.contact ? `${showing.contact.first_name} ${showing.contact.last_name}` : 'Client'} ·{' '}
                    {new Date(showing.scheduled_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                  </p>
                </div>
                <Link href="/dashboard/listings" className="text-xs text-primary hover:underline">
                  View
                </Link>
              </div>
            ))}
            {highPriorityActions.map((action, idx) => (
              <div key={idx} className="py-1">
                <p className="text-sm font-medium">{action.action}</p>
                {action.context && <p className="text-xs text-muted-foreground">{action.context}</p>}
              </div>
            ))}
          </div>
        )}

        {/* AI RECOMMENDS */}
        {hasRecommendations && (
          <div className="bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900 border-l-4 border-l-blue-500 rounded-lg p-3">
            <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 uppercase mb-2">AI Recommends</p>
            {otherActions.map((action, idx) => (
              <div key={idx} className="py-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="text-xs">{plainLabel(PRIORITY_LABEL, action.priority == null ? null : String(action.priority))}</Badge>
                  <p className="text-sm font-medium">{action.action}</p>
                </div>
                {action.context && <p className="text-xs text-muted-foreground mt-0.5">{action.context}</p>}
              </div>
            ))}
          </div>
        )}

        {/* NEW ASSIGNMENT PLANS */}
        {hasPlans && (
          <div className="bg-indigo-50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900 border-l-4 border-l-indigo-500 rounded-lg p-3">
            <p className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 uppercase mb-2">New Assignment Plans</p>
            <div className="space-y-2">
              {actionPlans?.map((plan) => (
                <ActionPlanCard
                  key={plan.id}
                  plan={plan}
                  onResolve={
                    plan.source === 'AI Autopilot' && onResolveAutopilot
                      ? (outcome) => onResolveAutopilot(plan.id, outcome)
                      : undefined
                  }
                />
              ))}
            </div>
          </div>
        )}
        {/* §1.2 — what the agent already cleared today. Without it an empty
            feed says nothing about whether the autopilot is working. */}
        {autopilotResolvedToday !== undefined && (
          <p className="mt-3 text-xs text-muted-foreground">
            {autopilotResolvedToday === null
              ? 'Resolved-today count unavailable — the read was refused.'
              : autopilotResolvedToday === 0
                ? 'No autopilot suggestions resolved in the last 24 hours.'
                : `${autopilotResolvedToday} autopilot suggestion${autopilotResolvedToday === 1 ? '' : 's'} resolved in the last 24 hours.`}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
