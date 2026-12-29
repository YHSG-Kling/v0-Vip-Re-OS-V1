"use client"

/**
 * <AgentActionQueueCard> — Sprint 6.
 *
 * THE morning starting point. One ranked list composed of every
 * actionable signal across the system (portal events, deal-health
 * interventions, listing-health interventions, NPV-due touchpoints).
 *
 * Each row shows:
 *   - title + source attribution (chip)
 *   - contact / property context
 *   - $ impact + priority pill
 *   - severity stripe
 *   - 1-click disposition (3-way) OR deep-link to resolve, depending
 *     on the source's hasInlineDisposition flag
 *
 * Hides on inbox-zero (no flash).
 */

import { useEffect, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import {
  Loader2,
  Sparkles,
  CheckSquare,
  PlayCircle,
  X,
  ArrowRight,
  TrendingUp,
  AlertCircle,
  Activity,
  Crown,
  Radio,
  ShieldAlert,
  ChevronDown,
} from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import {
  getAgentActionQueue,
} from "@/app/actions/agent-action-queue"
import type {
  AgentActionItem,
  ActionSource,
} from "@/lib/agent-action-queue/composer"
import { dispositionPortalEventAction, type DispositionMode } from "@/app/actions/portal-stream"

const SOURCE_META: Record<ActionSource, { label: string; color: string; icon: typeof Activity }> = {
  portal_event:         { label: "Live event",      color: "bg-blue-100 text-blue-800",     icon: Activity     },
  deal_health:          { label: "Deal Health",     color: "bg-orange-100 text-orange-800", icon: ShieldAlert  },
  listing_health:       { label: "Listing Health",  color: "bg-amber-100 text-amber-800",   icon: Radio        },
  lifetime_npv:         { label: "Lifetime NPV",    color: "bg-violet-100 text-violet-800", icon: Crown        },
  negotiation_strategy: { label: "Negotiation",     color: "bg-emerald-100 text-emerald-800", icon: Sparkles   },
  income_gap:           { label: "Income Truth",    color: "bg-rose-100 text-rose-800",     icon: Sparkles    },
  // The trust-latency rail — a client said yes/asked and it's waiting on you.
  client_decision:      { label: "Client decision", color: "bg-green-100 text-green-800",   icon: AlertCircle },
}

const SEVERITY_STRIPE: Record<string, string> = {
  critical:    "bg-red-500",
  high:        "bg-orange-500",
  medium:      "bg-amber-400",
  low:         "bg-gray-300",
  celebration: "bg-emerald-500",
}

function formatUsd(n: number | null | undefined): string {
  if (!n || n <= 0) return ""
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000)     return `$${Math.round(n / 1_000)}k`
  return `$${Math.round(n)}`
}

/** PURE — the queue split by the next best action's deal (wave 159 round QZ pass 9, lane XA — the review, agent home: the overdue
 *  appraisal on 157 Tidewater Drive was asked for in "Next best action", again here, and again in Deal Intelligence). An item on
 *  the SAME deal as Today's focus' next best action is folded, not deleted: it stays one tap away under "Covered by your next best
 *  action above". No deal on the next best action (or none read) → nothing is folded.
 *  @proofSeam scripts/wave159-xa-guard.ts (A2) calls this rule by name; its production caller is AgentActionQueueCard below. */
export function splitCoveredItems<T extends { transactionId?: string | null }>(items: readonly T[], coveredDealId: string | null | undefined): { shown: T[]; covered: T[] } {
  if (!coveredDealId) return { shown: [...items], covered: [] }
  return { shown: items.filter((i) => i.transactionId !== coveredDealId), covered: items.filter((i) => i.transactionId === coveredDealId) }
}

export function AgentActionQueueCard({ coveredDealId = null }: {
  /** The deal Today's focus' next best action is about (lib/intelligence/user-type-briefs BriefPriority.transactionId). */
  coveredDealId?: string | null
} = {}) {
  const router = useRouter()
  const [items, setItems] = useState<AgentActionItem[] | null>(null)
  const [totalImpact, setTotalImpact] = useState(0)
  // Items whose impact is not estimated (no commission recorded) — left out of the total, and said so beside it.
  const [unestimated, setUnestimated] = useState(0)
  const [, startTransition] = useTransition()
  const [busyId, setBusyId] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    getAgentActionQueue({ limit: 12 })
      .then((r) => {
        if (cancelled || !r.success) return
        setItems(r.queue?.items ?? [])
        setTotalImpact(r.queue?.totalImpactSum ?? 0)
        setUnestimated(r.queue?.unestimatedCount ?? 0)
      })
      .catch(() => { if (!cancelled) setItems([]) })
    return () => { cancelled = true }
  }, [])

  async function handleDisposition(item: AgentActionItem, mode: DispositionMode) {
    if (!item.hasInlineDisposition) {
      // Non-portal sources go to their resolution surface — should never hit
      // this path. Defensive fallback.
      if (item.resolveHref) router.push(item.resolveHref)
      return
    }
    setBusyId(item.id)
    startTransition(async () => {
      try {
        const r = await dispositionPortalEventAction({ eventId: item.id, mode })
        if (r.success) {
          const msg: Record<DispositionMode, string> = {
            manual:      "Marked done",
            execute:     "Marked executed",
            ai_delegate: "Delegated to AI",
            dismiss:     "Dismissed",
          }
          toast.success(msg[mode])
          // Optimistic remove
          setItems((prev) => (prev ?? []).filter((x) => x.id !== item.id))
        } else {
          toast.error(r.error ?? "Could not record disposition")
        }
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Disposition failed")
      } finally {
        setBusyId(null)
      }
    })
  }

  if (items === null) return null      // initial load, no flash
  if (items.length === 0) return null  // inbox zero, hide

  const { shown, covered } = splitCoveredItems(items, coveredDealId)
  const shownImpact = shown.reduce((sum, i) => sum + (i.impactDollars != null && i.impactDollars > 0 ? i.impactDollars : 0), 0)
  // The header speaks for what is SHOWN: with items folded, the impact and the "not estimated" count are the shown items' own, so
  // a figure never sits over rows that are not on screen. Nothing folded → the composer's totals, unchanged.
  const headImpact = covered.length > 0 ? shownImpact : totalImpact
  const headUnestimated = covered.length > 0 ? shown.filter((i) => i.impactDollars == null).length : unestimated

  const renderItem = (item: AgentActionItem, idx: number) => {
    const meta = SOURCE_META[item.source]
    const SourceIcon = meta.icon
    const stripe = SEVERITY_STRIPE[item.severity] ?? SEVERITY_STRIPE.low
    return (
      <div
        key={`${item.source}:${item.id}`}
        className="rounded-md border bg-card overflow-hidden flex"
      >
        <div className={cn("w-1 shrink-0", stripe)} />
        <div className="flex-1 p-2.5 space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                {/* THE RANK is the priority a person reads (wave 159 round QZ, lane SC1 — the review: "Priority: 66" in
                    10 px metadata). The composer's 0–100 score (lib/agent-action-queue/composer.ts computePriority) ranks
                    the list; printed bare it was a number with no scale. It stays in the tooltip, with its scale. */}
                <span className="text-xs font-bold text-indigo-900 tabular-nums" title={`Ranked by impact, urgency, confidence and effort — score ${item.priority} of 100`}>
                  #{idx + 1}
                </span>
                <span className={cn("text-xs uppercase font-medium px-1.5 py-0.5 rounded-full flex items-center gap-0.5", meta.color)}>
                  <SourceIcon className="h-2.5 w-2.5" />
                  {meta.label}
                </span>
                {item.impactDollars != null && item.impactDollars > 0 && (
                  <span className="text-xs uppercase font-medium text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-full">
                    {formatUsd(item.impactDollars)}
                  </span>
                )}
                {/* Where the figure came from ("based on your 4 closed deals"), or "Impact not estimated — no
                    commission recorded" — never a silent blank where money was expected. */}
                {item.impactNote && (
                  <span className={cn("text-xs", item.impactDollars != null ? "text-muted-foreground" : "text-amber-700")}>
                    {item.impactNote}
                  </span>
                )}
              </div>
              <p className="text-sm font-medium leading-snug mt-1">{item.title}</p>
              {item.contactName && (
                <p className="text-xs text-muted-foreground">
                  {item.contactName}
                </p>
              )}
              {item.detail && item.detail !== item.title && (
                <p className="text-xs text-muted-foreground leading-snug mt-0.5">
                  {item.detail}
                </p>
              )}
            </div>
          </div>

          {/* Action row */}
          {item.hasInlineDisposition ? (
            <div className="flex items-center gap-1.5 flex-wrap">
              <Button size="sm" variant="outline" className="min-h-touch text-xs gap-1"
                disabled={busyId === item.id}
                onClick={() => handleDisposition(item, "manual")}
                title="I already handled this outside the system"
              >
                {busyId === item.id ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <CheckSquare className="h-2.5 w-2.5" />}
                Done manually
              </Button>
              <Button size="sm" variant="default" className="min-h-touch text-xs gap-1"
                disabled={busyId === item.id}
                onClick={() => handleDisposition(item, "execute")}
              >
                <PlayCircle className="h-2.5 w-2.5" />
                Do now
              </Button>
              <Button size="sm" variant="secondary" className="min-h-touch text-xs gap-1 bg-violet-100 hover:bg-violet-200 text-violet-900"
                disabled={busyId === item.id}
                onClick={() => handleDisposition(item, "ai_delegate")}
              >
                <Sparkles className="h-2.5 w-2.5" />
                Let AI do it
              </Button>
              <Button size="sm" variant="ghost" className="min-h-touch text-xs gap-1 text-muted-foreground"
                disabled={busyId === item.id}
                onClick={() => handleDisposition(item, "dismiss")}
                aria-label="Dismiss"
              >
                <X className="h-2.5 w-2.5" />
              </Button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <Link
                href={item.resolveHref ?? "#"}
                className="min-h-touch text-xs text-indigo-700 hover:underline inline-flex items-center gap-1"
              >
                Open to resolve <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          )}
        </div>
      </div>
    )
  }

  // The items on the next best action's deal, one tap away (folded, not deleted — lane XA). With nothing else ranked the whole
  // card is this one line, which names how many items it folds.
  const coveredFold = covered.length > 0 ? (
    <details className="group" data-queue-covered={covered.length}>
      <summary className="flex min-h-touch cursor-pointer list-none items-center gap-2 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
        {/* The count in both cases (pass 12 rescore: "Covered by your next best action above." alone was a card that said nothing
            a reader could act on). */}
        {`${covered.length === 1 ? "1 more item" : `${covered.length} more items`} on the same deal as your next best action above`}
      </summary>
      <div className="mt-1.5 space-y-1.5">{covered.map((item, i) => renderItem(item, shown.length + i))}</div>
    </details>
  ) : null

  if (shown.length === 0) {
    return (
      <Card className="gap-0 py-0 border-indigo-200" data-action-queue="">
        <CardContent className="p-3">
          <div className="flex flex-wrap items-center gap-x-2">
            <Sparkles className="h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" />
            <span className="text-sm font-semibold">Today&apos;s Action Queue</span>
          </div>
          {coveredFold}
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="gap-2 py-4 border-indigo-200 bg-gradient-to-br from-indigo-50 via-white to-white">
      <CardHeader className="pb-2">
        {/* Below sm the impact block sits on its own line under the title (wave 159 round QZ, lane FR-A — at 360/390 the title
            and its "1 RANKED" pill wrapped beside it). */}
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base flex flex-wrap items-center gap-2">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            <span className="whitespace-nowrap">Today&apos;s Action Queue</span>
            <span className="whitespace-nowrap text-xs uppercase font-medium text-indigo-700 bg-indigo-100 px-1.5 py-0.5 rounded-full">
              {shown.length} ranked
            </span>
          </CardTitle>
          {(headImpact > 0 || headUnestimated > 0) && (
            <div className="sm:text-right">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Pipeline impact</p>
              {headImpact > 0 && (
                <p className="text-sm font-bold tabular-nums text-indigo-900">
                  <TrendingUp className="h-3 w-3 inline mr-0.5" />
                  {formatUsd(headImpact)}
                </p>
              )}
              {headUnestimated > 0 && (
                <p className="text-xs text-amber-700">
                  {headUnestimated === 1 ? "1 item has" : `${headUnestimated} items have`} no impact estimate — no commission recorded
                </p>
              )}
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-1.5">
        {shown.map((item, idx) => renderItem(item, idx))}
        {coveredFold}
      </CardContent>
    </Card>
  )
}
