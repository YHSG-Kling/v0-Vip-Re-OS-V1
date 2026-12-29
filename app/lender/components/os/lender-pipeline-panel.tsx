"use client"

import { useEffect, useState } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { DollarSign, TrendingUp, Clock, CheckCircle, XCircle, ExternalLink } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { lenderApplicationStage, type LenderApplicationStage } from "@/lib/intelligence/user-type-briefs/types"

interface LenderPipelinePanelProps {
  lenderId: string
  /**
   * This lender's applications as the dashboard already read them (app/lender/dashboard/page.tsx, the same select as the
   * read below, its error read there). Given, the panel draws THESE rows — the rows Today's focus was drawn from — instead
   * of a second read of the same table (wave 159 round QZ, lane TG: one reader per screen).
   */
  applications?: readonly any[]
}

// WHOSE LOAN IS IT. app/actions/partner-orders.ts:44-51 records contact_id,
// transaction_id AND the lender's own application_url on every row; this panel
// selected `id, status, loan_amount, created_at, approved_at` and rendered a
// list of anonymous status/amount pairs — nothing a lender could act on.
// Borrower identity is resolved through the FK COLUMN (`contact:contact_id(…)`),
// which is what makes it immune to BOTH id-class traps in CLAUDE.md §3:
// PostgREST follows the declared foreign key, so the `contacts.id` vs
// `contacts.contact_id` choice is never ours to get wrong, and no agents/users
// id is crossed at all. lender_applications↔contacts carries exactly ONE FK
// (scripts/schema-fk-map.ts:451), so this is not the PGRST201 shape either.
interface PipelineApplication {
  id: string
  status: string
  loanAmount: number | null
  /** null = the row names no contact, or this session may not read it. Never faked. */
  borrower: string | null
  /** the deal the loan belongs to — address/name only, no deal financials */
  deal: string | null
  /** the lender's OWN application page */
  applicationUrl: string | null
  createdAt: string | null
}

// THE ONE stage of a lender application lives in lib/intelligence/user-type-briefs/types.ts lenderApplicationStage (moved
// there by wave 159 round QZ lane TG, from this file): the lender dashboard — a server component — now asks it too, for
// Today's focus, and a server component cannot call a function out of this "use client" module. Re-exported under its old
// name so this panel's callers and guards keep it.
export { lenderApplicationStage, type LenderApplicationStage }

export interface PipelineMetrics {
  totalApplications: number
  /** stage approved — approved, pre-approved or closed */
  approved: number
  /** stage needs_review — the applications Today's focus asks the lender to review (types.ts withLenderApplicationFocus) */
  pending: number
  /** stage in_progress — being worked (documents, processing, underwriting, pre-approval) */
  inProgress: number
  denied: number
  /** null when no application has been decided yet — 0% would say every decision was a denial. */
  approvalRate: number | null
  /** loan amount of the APPROVED stage only — printed as "Approved volume", never as the whole book */
  totalVolume: number
  /** null when no application has been approved yet — "0.0 days" would be a measurement of nothing. */
  avgProcessingDays: number | null
  applications: PipelineApplication[]
  /** rows whose borrower could not be named — published beside the list, not hidden */
  unnamedBorrowers: number
}

const EMPTY_METRICS: PipelineMetrics = {
  totalApplications: 0,
  approved: 0,
  pending: 0,
  inProgress: 0,
  denied: 0,
  approvalRate: null,
  totalVolume: 0,
  avgProcessingDays: null,
  applications: [],
  unnamedBorrowers: 0,
}

/** PURE — the pipeline figures from this lender's application rows (wave 159 QZ, lane R5: extracted from the panel's loader
 *  so a guard can prove "no decision yet" reads as null, not 0%). An empty list is EMPTY_METRICS. */
/** @proofSeam scripts/wave159-r5-s7-guard.ts drives this pure measure by name: approval rate and days-to-decision from decided applications only, "—" when none is decided. */
export function lenderPipelineMetrics(applications: any[]): PipelineMetrics {
  if (applications.length === 0) return EMPTY_METRICS
  const totalApplications = applications.length
  const stageOf = (a: any) => lenderApplicationStage(a.status)
  const approved = applications.filter((a: any) => stageOf(a) === "approved").length
  const pending = applications.filter((a: any) => stageOf(a) === "needs_review").length
  const inProgress = applications.filter((a: any) => stageOf(a) === "in_progress").length
  const denied = applications.filter((a: any) => stageOf(a) === "denied").length

  const decisioned = approved + denied
  const approvalRate = decisioned > 0 ? (approved / decisioned) * 100 : null

  const totalVolume = applications
    .filter((a: any) => stageOf(a) === "approved")
    .reduce((sum: any, a: any) => sum + (a.loan_amount || 0), 0)

  // Calculate avg processing time for approved loans
  const processedLoans = applications.filter((a: any) => a.approved_at && a.created_at)
  const avgProcessingDays = processedLoans.length > 0
    ? processedLoans.reduce((sum: any, a: any) => {
        const days = (new Date(a.approved_at).getTime() - new Date(a.created_at).getTime()) / (1000 * 60 * 60 * 24)
        return sum + days
      }, 0) / processedLoans.length
    : null

  // PostgREST returns a to-one embed as an object; a defensive array unwrap
  // keeps this honest if the relationship is ever re-declared to-many.
  const one = (v: any) => (Array.isArray(v) ? v[0] ?? null : v ?? null)
  const rows: PipelineApplication[] = (applications as any[]).map((a: any) => {
    const c = one(a.contact)
    const t = one(a.transaction)
    const name = [c?.first_name, c?.last_name].filter(Boolean).join(" ").trim()
    return {
      id: a.id,
      status: a.status,
      loanAmount: a.loan_amount ?? null,
      borrower: name.length > 0 ? name : null,
      deal: t?.property_address || t?.deal_name || null,
      applicationUrl: a.application_url ?? null,
      createdAt: a.created_at ?? null,
    }
  })

  return {
    totalApplications,
    approved,
    pending,
    inProgress,
    denied,
    approvalRate,
    totalVolume,
    avgProcessingDays,
    applications: rows,
    unnamedBorrowers: rows.filter((r) => !r.borrower).length,
  }
}

export function LenderPipelinePanel({ lenderId, applications: given }: LenderPipelinePanelProps) {
  const [metrics, setMetrics] = useState<PipelineMetrics | null>(() => (given ? lenderPipelineMetrics([...given]) : null))
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(!given)

  useEffect(() => {
    if (given) {
      setMetrics(lenderPipelineMetrics([...given]))
      setLoading(false)
      return
    }
    async function loadMetrics() {
      const supabase = createClient()

      // Get all applications for this lender. §5 boundary: nothing here reaches
      // past THIS lender's own application — loan_amount is the lender's own
      // figure, and the deal is named by address only. No purchase price, no
      // commission, no brokerage financials.
      const { data: applications, error: applicationsError } = await supabase
        .from("lender_applications")
        .select(
          "id, status, loan_amount, created_at, approved_at, application_url, " +
            "contact:contact_id(first_name, last_name), " +
            "transaction:transaction_id(id, deal_name, property_address)"
        )
        .eq("lender_id", lenderId)
        .order("created_at", { ascending: false })

      // §3: supabase-js RESOLVES refusals. A discarded error here rendered a
      // 0% approval rate and a $0 book as FACT — indistinguishable from a
      // lender with no applications. Fail closed and say so.
      if (applicationsError) {
        console.error("[LenderPipelinePanel] lender_applications read refused:", applicationsError.message)
        setLoadError(applicationsError.message)
        setMetrics(null)
        setLoading(false)
        return
      }

      if (!applications || applications.length === 0) {
        setMetrics(EMPTY_METRICS)
        setLoading(false)
        return
      }

      setMetrics(lenderPipelineMetrics(applications as any[]))
      setLoading(false)
    }

    loadMetrics()
  }, [lenderId, given])

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Pipeline Overview</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-center py-8">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        </CardContent>
      </Card>
    )
  }

  // A refused read is NOT an empty pipeline. Say which one this is.
  if (loadError) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-lg">Pipeline Overview</CardTitle>
          <CardDescription>Loan application metrics</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Your applications could not be read, so no pipeline figures are shown — an
            unreadable ledger is not an empty one.
          </p>
          <p className="mt-1 text-xs text-muted-foreground/70">{loadError}</p>
        </CardContent>
      </Card>
    )
  }

  if (!metrics) return null
  return <LenderPipelineMetricsView metrics={metrics} />
}

/** PRESENTATIONAL — the measured states of the panel (no I/O), exported so a guard renders them without a browser. */
/** @proofSeam scripts/wave159-r5-s7-guard.ts renders this view by name to hold the "—" and "No application has been approved or denied yet" empty state. */
export function LenderPipelineMetricsView({ metrics }: { metrics: PipelineMetrics }) {

  // No application at all: ONE line, not a card of zeros ("Approval Rate 0%", "$0", "0.0 days") that reads as a measured,
  // failing book.
  if (metrics.totalApplications === 0) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-lg">Pipeline overview</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            No loan applications yet. When a buyer applies with you through a brokerage referral, the application and its
            approval rate show here.
          </p>
        </CardContent>
      </Card>
    )
  }

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value)

  return (
    <Card className="min-w-0">
      <CardHeader className="pb-2">
        <CardTitle className="text-lg">Pipeline Overview</CardTitle>
        <CardDescription>Loan application metrics</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Approval Rate */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">Approval Rate</span>
            <span className="text-sm font-bold">{metrics.approvalRate === null ? "—" : `${metrics.approvalRate.toFixed(0)}%`}</span>
          </div>
          {metrics.approvalRate === null ? (
            <p className="text-xs text-muted-foreground">No application has been approved or denied yet.</p>
          ) : (
            <Progress value={metrics.approvalRate} className="h-2" />
          )}
        </div>

        {/* Status Breakdown — one tile per lenderApplicationStage, the stages Today's focus counts. */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="flex min-w-0 flex-col items-center rounded-lg bg-yellow-50 p-2 text-center dark:bg-yellow-950/20" data-stage="needs_review">
            <Clock className="h-4 w-4 text-yellow-700" />
            <span className="mt-1 text-lg font-bold text-yellow-700">{metrics.pending}</span>
            <span className="text-xs text-yellow-700">Needs review</span>
          </div>
          <div className="flex min-w-0 flex-col items-center rounded-lg bg-blue-50 p-2 text-center dark:bg-blue-950/20" data-stage="in_progress">
            <TrendingUp className="h-4 w-4 text-blue-600" />
            <span className="mt-1 text-lg font-bold text-blue-700">{metrics.inProgress}</span>
            <span className="text-xs text-blue-700">In progress</span>
          </div>
          <div className="flex min-w-0 flex-col items-center rounded-lg bg-green-50 p-2 text-center dark:bg-green-950/20" data-stage="approved">
            <CheckCircle className="h-4 w-4 text-green-600" />
            <span className="mt-1 text-lg font-bold text-green-700">{metrics.approved}</span>
            <span className="text-xs text-green-700">Approved</span>
          </div>
          <div className="flex min-w-0 flex-col items-center rounded-lg bg-red-50 p-2 text-center dark:bg-red-950/20" data-stage="denied">
            <XCircle className="h-4 w-4 text-red-600" />
            <span className="mt-1 text-lg font-bold text-red-600">{metrics.denied}</span>
            <span className="text-xs text-red-600/70">Denied</span>
          </div>
        </div>

        {/* Volume & Processing */}
        <div className="space-y-2 pt-2">
          <div className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-muted-foreground" />
              {/* "Total Volume" printed the approved loans' amount alone beside a list of every application — it read
                  as the whole book. It is the approved stage's amount, and it says so. */}
              Approved volume
            </span>
            <Badge variant="secondary">{formatCurrency(metrics.totalVolume)}</Badge>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-muted-foreground" />
              Avg Processing
            </span>
            <Badge variant="outline">{metrics.avgProcessingDays === null ? "None approved yet" : `${metrics.avgProcessingDays.toFixed(1)} days`}</Badge>
          </div>
        </div>

        {/* WHOSE LOANS — the rows the panel used to render as anonymous
            status/amount pairs. Borrower + deal + the lender's own application
            link is what makes a row actionable. */}
        {metrics.applications.length > 0 && (
          <div className="space-y-2 border-t pt-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Recent Applications</span>
              {metrics.unnamedBorrowers > 0 && (
                <span className="text-[11px] text-muted-foreground">
                  {metrics.unnamedBorrowers} without a named borrower
                </span>
              )}
            </div>
            {metrics.applications.slice(0, 5).map((a) => (
              <div key={a.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 text-sm">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="break-words font-medium">
                    {a.borrower ?? (
                      <span className="font-normal text-muted-foreground">Borrower not named on this application</span>
                    )}
                  </p>
                  <p className="break-words text-xs text-muted-foreground">
                    {a.deal ?? "No deal linked yet"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge variant="outline" className="text-xs capitalize">
                    {String(a.status ?? "").replace(/_/g, " ")}
                  </Badge>
                  {a.loanAmount != null && (
                    <Badge variant="secondary" className="text-xs">{formatCurrency(a.loanAmount)}</Badge>
                  )}
                  {/* A WORD, not a bare icon (wave 159 round QZ, lane TG): at 390 the external-link glyph was a small control
                      nobody could read as "open the application". */}
                  {a.applicationUrl && (
                    <a
                      href={a.applicationUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-touch items-center gap-1 rounded-md px-2 text-xs font-medium text-primary underline-offset-2 hover:underline md:min-h-0 md:py-1"
                      aria-label={`Open the application${a.borrower ? ` for ${a.borrower}` : ""} on your own site (opens a new tab)`}
                    >
                      Open application
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
