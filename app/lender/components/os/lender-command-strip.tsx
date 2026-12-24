"use client"

import { useEffect, useState } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { AlertTriangle, Clock, CheckCircle, DollarSign, ArrowRight, ExternalLink } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import Link from "next/link"
import { lenderApplicationStage } from "@/app/lender/components/os/lender-pipeline-panel"

interface LenderCommandStripProps {
  lenderId: string
}

export interface PriorityAction {
  id: string
  type: "urgent" | "warning" | "info"
  title: string
  description: string
  cta: string
  href: string
  count?: number
  /** WHO the count is about — the strip used to be a bare number */
  who?: string | null
  /** the lender's own application page, when exactly one row is waiting */
  applicationUrl?: string | null
}

// The strip ran THREE `select("id")` reads and rendered a bare count: "3
// applications need review" — which three, nobody could say. All three
// discarded their error too, so a refused read rendered the green
// "Pipeline clear - no pending actions" banner: a false all-clear.
// One read now covers the same status buckets, its error is READ (§3), and
// borrower identity comes through the FK COLUMN embed so neither
// `contacts.id`/`contacts.contact_id` nor any agents/users id is ever picked
// by hand (§3). lender_applications↔contacts has ONE FK — not the PGRST201 shape.
//
// The read covers the two stages the strip speaks for — needs review and in progress (lender-pipeline-panel.tsx
// lenderApplicationStage) — over the live vocabulary, and the counts come from that SAME function, so the strip and the
// pipeline panel print one number for one stage (wave 159 round QZ, lane SF: "Pending Applications 1" stood beside
// "2 Pending").
const STRIP_STATUSES = ["pending", "active", "docs_needed", "pre_approval", "processing", "underwriting"] as const

export interface StripApplication {
  id: string
  status: string
  applicationUrl: string | null
  borrower: string | null
}

/** PURE — the strip's actions from the lender's application rows, every count through lenderApplicationStage. */
export function lenderStripActions(rows: readonly StripApplication[]): PriorityAction[] {
  const priorityActions: PriorityAction[] = []
  const needsReview = rows.filter((r) => lenderApplicationStage(r.status) === "needs_review")
  const inProgress = rows.filter((r) => lenderApplicationStage(r.status) === "in_progress")
  const docsNeeded = inProgress.filter((r) => r.status === "docs_needed")
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

  if (needsReview.length > 0) {
    priorityActions.push({
      id: "needs-review",
      type: "urgent",
      title: "Needs your review",
      description: `${plural(needsReview.length, "application has", "applications have")} not been reviewed yet`,
      cta: "Review now",
      href: "/lender/approvals?filter=pending",
      count: needsReview.length,
      who: namesOf(needsReview),
      applicationUrl: needsReview.length === 1 ? needsReview[0].applicationUrl : null,
    })
  }
  if (docsNeeded.length > 0) {
    priorityActions.push({
      id: "docs-needed",
      type: "warning",
      title: "Documents needed",
      description: `${plural(docsNeeded.length, "application is", "applications are")} waiting on documents`,
      cta: "View documents",
      href: "/lender/documents?filter=needed",
      count: docsNeeded.length,
      who: namesOf(docsNeeded),
      applicationUrl: docsNeeded.length === 1 ? docsNeeded[0].applicationUrl : null,
    })
  }
  if (inProgress.length > 0) {
    priorityActions.push({
      id: "in-progress",
      type: "info",
      title: "In progress",
      description: `${plural(inProgress.length, "loan is", "loans are")} being worked`,
      cta: "View pipeline",
      href: "/lender/pipeline",
      count: inProgress.length,
      who: namesOf(inProgress),
      applicationUrl: inProgress.length === 1 ? inProgress[0].applicationUrl : null,
    })
  }
  return priorityActions
}

/** "Dana Reed", or "Dana Reed +2 more", or null when no row names a borrower. */
function namesOf(rows: Array<{ borrower: string | null }>): string | null {
  const named = rows.map((r) => r.borrower).filter((n): n is string => !!n)
  if (named.length === 0) return null
  if (named.length === 1) return named[0]
  return `${named[0]} +${named.length - 1} more`
}

export function LenderCommandStrip({ lenderId }: LenderCommandStripProps) {
  const [actions, setActions] = useState<PriorityAction[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function loadPriorityActions() {
      const supabase = createClient()
      const priorityActions: PriorityAction[] = []

      const { data: apps, error: appsError } = await supabase
        .from("lender_applications")
        .select(
          "id, status, application_url, contact:contact_id(first_name, last_name)"
        )
        .eq("lender_id", lenderId)
        .in("status", [...STRIP_STATUSES])
        .order("created_at", { ascending: true })

      if (appsError) {
        // FAIL CLOSED: "nobody checked" must never render as "pipeline clear".
        console.error("[LenderCommandStrip] lender_applications read refused:", appsError.message)
        setLoadError(appsError.message)
        setActions([])
        setLoading(false)
        return
      }

      const one = (v: any) => (Array.isArray(v) ? v[0] ?? null : v ?? null)
      const rows = ((apps ?? []) as any[]).map((a: any) => {
        const c = one(a.contact)
        const name = [c?.first_name, c?.last_name].filter(Boolean).join(" ").trim()
        return {
          id: a.id as string,
          status: a.status as string,
          applicationUrl: (a.application_url as string | null) ?? null,
          borrower: name.length > 0 ? name : null,
        }
      })

      priorityActions.push(...lenderStripActions(rows))

      setActions(priorityActions)
      setLoading(false)
    }

    loadPriorityActions()
  }, [lenderId])

  if (loading) {
    return (
      <Card className="border-primary/20 bg-gradient-to-r from-primary/5 to-transparent">
        <CardContent className="p-4">
          <div className="flex items-center gap-2">
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            <span className="text-sm text-muted-foreground">Loading pipeline status...</span>
          </div>
        </CardContent>
      </Card>
    )
  }

  // An unreadable ledger is not a clear pipeline.
  if (loadError) {
    return (
      <Card className="border-destructive/20 bg-gradient-to-r from-destructive/5 to-transparent">
        <CardContent className="flex items-start gap-3 p-4">
          <AlertTriangle className="h-5 w-5 text-destructive" />
          <div>
            <span className="font-medium">Pipeline status unavailable</span>
            <p className="text-xs text-muted-foreground">
              Your applications could not be read, so this is not an all-clear. {loadError}
            </p>
          </div>
        </CardContent>
      </Card>
    )
  }

  if (actions.length === 0) {
    return (
      <Card className="border-green-500/20 bg-gradient-to-r from-green-500/5 to-transparent">
        <CardContent className="flex items-center gap-3 p-4">
          <CheckCircle className="h-5 w-5 text-green-600" aria-hidden="true" />
          <span className="font-medium text-green-700">No loan application is waiting on you</span>
        </CardContent>
      </Card>
    )
  }

  return <LenderCommandStripView actions={actions} />
}

/**
 * The strip's populated state, PURE (a guard renders it). "Open application" was a <Button> nested inside an <a> — an
 * interactive element inside another, which the capture marked as a dead control; it is now ONE anchor drawn as a button
 * (Button asChild), and so is the primary action's link. The other actions are named with their counts instead of "+1 more".
 */
export function LenderCommandStripView({ actions }: { actions: readonly PriorityAction[] }) {
  if (actions.length === 0) return null
  const primaryAction = actions[0]
  const others = actions.slice(1)

  return (
    <Card className={`border-${primaryAction.type === "urgent" ? "destructive" : primaryAction.type === "warning" ? "yellow-500" : "primary"}/20 bg-gradient-to-r from-${primaryAction.type === "urgent" ? "destructive" : primaryAction.type === "warning" ? "yellow-500" : "primary"}/5 to-transparent`}>
      <CardContent className="p-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            {primaryAction.type === "urgent" && <AlertTriangle className="h-6 w-6 text-destructive" />}
            {primaryAction.type === "warning" && <Clock className="h-6 w-6 text-yellow-700" />}
            {primaryAction.type === "info" && <DollarSign className="h-6 w-6 text-primary" />}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold">{primaryAction.title}</h3>
                {!!primaryAction.count && (
                  <Badge variant={primaryAction.type === "urgent" ? "destructive" : "secondary"}>
                    {primaryAction.count}
                  </Badge>
                )}
              </div>
              <p className="text-sm text-muted-foreground">
                {primaryAction.description}
                {primaryAction.who ? ` — ${primaryAction.who}` : ""}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {primaryAction.applicationUrl && (
              <Button asChild variant="outline" size="sm">
                <a href={primaryAction.applicationUrl} target="_blank" rel="noopener noreferrer" data-control="open-application">
                  Open application
                  <ExternalLink className="ml-2 h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </Button>
            )}
            <Button asChild variant={primaryAction.type === "urgent" ? "destructive" : "default"} size="sm">
              <Link href={primaryAction.href}>
                {primaryAction.cta}
                <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
            {others.map((a) => (
              <Button key={a.id} asChild variant="ghost" size="sm">
                <Link href={a.href}>
                  {a.title}: {a.count}
                </Link>
              </Button>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
