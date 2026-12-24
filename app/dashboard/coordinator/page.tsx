import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { getAgentContext } from "@/lib/identity"
import { toCanonicalRoleOrDefault } from "@/lib/security/types"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { CoordinatorTransactionList } from "@/components/coordinator/transaction-list"
import { TodaysFocusCard } from "@/app/components/shell/todays-focus-card"
import { generateUserTypeBrief } from "@/lib/intelligence/user-type-briefs"
import { DeadlineTracking } from "@/components/coordinator/deadline-tracking"
import { MilestoneQueue } from "@/components/coordinator/milestone-queue"
import { HealthOverview } from "@/components/coordinator/health-overview"
import { CoordinatorCommandStrip } from "@/app/dashboard/coordinator/components/os/coordinator-command-strip"
import { DealPipelineRadar } from "@/app/dashboard/coordinator/components/os/deal-pipeline-radar"
import { DeadlineIntelligencePanel } from "@/app/dashboard/coordinator/components/os/deadline-intelligence-panel"
import { DocumentTrackingPanel } from "@/app/dashboard/coordinator/components/os/document-tracking-panel"
import { ComplianceMonitorPanel } from "@/app/dashboard/coordinator/components/os/compliance-monitor-panel"
import { MilestoneOperationsPanel } from "@/app/dashboard/coordinator/components/os/milestone-operations-panel"
import { TaskQueuePanel } from "@/app/dashboard/coordinator/components/os/task-queue-panel"
import { ClosingPrepPanel } from "@/app/dashboard/coordinator/components/os/closing-prep-panel"
import { ExtractedFactsPanel } from "@/app/dashboard/coordinator/components/os/extracted-facts-panel"


import { AlertCircle, AlertTriangle, UserCog, ClipboardList, Clock, CheckCircle2, Calendar } from "lucide-react"
import Link from "next/link"
import { TcFastActionPanel } from "./components/tc-fast-action-panel"
import { createServiceClient } from "@/lib/supabase/service"
import { userTypeLabel } from "@/lib/kernel/tier-role-matrix"
import { ClosingReadinessGate, AskAdminSetupButton } from "./components/closing-readiness-gate"
import { TRANSACTION_STAGES } from "@/lib/transactions/transaction-stages"
import { TRANSACTION_STATUSES_OPEN } from "@/lib/transactions/transaction-status"
import { resolveAssignedWork } from "@/lib/auth/agent-work-oversight"
import { statusLabel } from "@/lib/kernel/status-override"
import { predictDeadlineRisks, getCoordinatorDashboard } from "@/app/actions/multi-persona"
import { LearnThisWeekCard } from "@/app/components/learning/learn-this-week-card"

/** The people the setup request reaches (notifyBrokerageAdmins' roles), named on the card so the coordinator knows who
 *  can fix it. Tenant from the SESSION; a refused read names nobody rather than guessing. */
const SETUP_ADMIN_TYPES = ["broker_owner", "broker", "broker_admin", "admin"] as const
async function readSetupAdmins(brokerageId: string | null, selfId: string): Promise<Array<{ name: string; role: string }>> {
  if (!brokerageId) return []
  const { data, error } = await createServiceClient()
    .from("users")
    .select("id, first_name, last_name, user_type, status")
    .eq("brokerage_id", brokerageId)
    .in("user_type", SETUP_ADMIN_TYPES as unknown as string[])
    .is("deleted_at", null)
    .limit(20)
  if (error) return []
  const rank = (t: string | null) => SETUP_ADMIN_TYPES.indexOf((t ?? "") as (typeof SETUP_ADMIN_TYPES)[number])
  return ((data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; user_type: string | null; status: string | null }>)
    .filter((u) => u.id !== selfId && u.status !== "suspended" && u.status !== "inactive")
    .sort((a, b) => rank(a.user_type) - rank(b.user_type))
    .map((u) => ({ name: [u.first_name, u.last_name].filter(Boolean).join(" ").trim(), role: userTypeLabel(u.user_type) }))
    .filter((u) => u.name)
    .slice(0, 2)
}

/** THE DEALS ASSIGNED TO THIS COORDINATOR, read the one way "assigned" is read (OC-5: lib/auth/agent-work-oversight.ts
 *  resolveAssignedWork — the same scope the Deals list, the approvals queue and the sidebar count use). Tenant and person from
 *  the SESSION. A refused read is `{ ok: false }` and the card says so — never an empty list (fail closed). */
type AssignedDeal = { id: string; address: string; status: string | null; closeDate: string | null }
async function readAssignedDeals(viewer: { userId: string; brokerageId: string | null; userType: string | null | undefined }): Promise<
  { ok: true; deals: AssignedDeal[] } | { ok: false }
> {
  if (!viewer.brokerageId) return { ok: false }
  const svc = createServiceClient()
  const a = await resolveAssignedWork(svc as never, { userId: viewer.userId, brokerageId: viewer.brokerageId, userType: viewer.userType })
  if (!a.ok) return { ok: false }
  if (a.scope.dealIds.length === 0) return { ok: true, deals: [] }
  const { data, error } = await svc
    .from("transactions")
    .select("id, property_address, deal_name, status, close_date, estimated_close_date")
    .eq("brokerage_id", viewer.brokerageId)
    .in("id", a.scope.dealIds)
    .in("status", [...TRANSACTION_STATUSES_OPEN])
    .order("close_date", { ascending: true, nullsFirst: false })
    .limit(25)
  if (error) return { ok: false }
  return {
    ok: true,
    deals: ((data ?? []) as Array<{ id: string; property_address: string | null; deal_name: string | null; status: string | null; close_date: string | null; estimated_close_date: string | null }>).map((t) => ({
      id: t.id,
      address: t.property_address?.trim() || t.deal_name?.trim() || "Deal without an address",
      status: t.status,
      closeDate: t.close_date ?? t.estimated_close_date ?? null,
    })),
  }
}

// The status in the one transaction-status vocabulary's own words (lib/kernel/status-override.ts statusLabel), never the token.
const statusWords = (s: string | null) => (s ? statusLabel("transaction", s) : "Status not set")
// A close date is a calendar day: read it as one (UTC), so a viewer west of Greenwich never sees the day before.
const closeDay = (d: string) =>
  new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })

export default async function CoordinatorDashboard({
  searchParams,
}: {
  searchParams: Promise<{ coordinatorId?: string }>
}) {
  const params = await searchParams
  // Kernel OS: getAgentContext — canonical identity, one DB call
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) redirect("/login")

  const userRole = toCanonicalRoleOrDefault(ctx.userType, "agent")
  const supabase = await createClient()
  // Provide compat alias for downstream code expecting userData shape
  const userData = { brokerage_id: ctx.brokerageId, user_type: ctx.userType }
  const user = { id: ctx.userId }

  // Get coordinator ID from params or lookup by user
  let coordinatorId = params.coordinatorId
  let coordinator: any = null
  // supabase-js RESOLVES a refusal (CLAUDE.md §3): a refused read must never render as "you have no profile".
  let profileReadError: string | null = null

  if (!coordinatorId) {
    const { data: tc, error: tcError } = await supabase
      .from("transaction_coordinators")
      .select("*")
      .eq("user_id", user.id)
      .eq("is_active", true)
      .maybeSingle()
    profileReadError = tcError?.message ?? null
    coordinator = tc
    coordinatorId = tc?.id
  } else {
    const { data: tc, error: tcError } = await supabase.from("transaction_coordinators").select("*").eq("id", coordinatorId).maybeSingle()
    profileReadError = tcError?.message ?? null
    coordinator = tc
  }

  // The profile could not be READ — a different state from "there is no profile", with a different next step.
  if (profileReadError) {
    return (
      <div className="mx-auto max-w-xl p-4 sm:p-6">
        <Card className="border-red-200">
          <CardHeader>
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 shrink-0 rounded-full bg-red-50 flex items-center justify-center">
                <AlertTriangle className="h-5 w-5 text-red-600" aria-hidden />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg font-semibold leading-tight">We couldn&apos;t load your coordinator profile</h1>
                <CardDescription>
                  Your deals and deadlines are not shown, because we couldn&apos;t confirm which profile is yours. Nothing was changed.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <Button asChild>
              <Link href="/dashboard/coordinator">Try again</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  // If no coordinator profile found, show setup card — who can fix it, and what this person can do meanwhile.
  // THREE audiences (wave 159 round QZ, lane FP2 — review C P2-6): an ADMIN sets the profile up from the roster; a TRANSACTION
  // COORDINATOR asks an admin (requestCoordinatorProfileSetup admits only user_type "tc" — app/actions/multi-persona.ts), and
  // meanwhile sees the deals ASSIGNED to them (getTransactions' "assigned" scope, never the brokerage's); ANY OTHER seat (an
  // agent, an ISA) is told this workspace is a coordinator's and sent to its own deals — never offered a request that refuses it.
  if (!coordinatorId || !coordinator) {
    const viewerIsAdmin = isAdminOrBroker({ user_type: userData?.user_type })
    const viewerIsCoordinator = !viewerIsAdmin && ctx.userType === "tc"
    const admins = viewerIsCoordinator ? await readSetupAdmins(ctx.brokerageId, user.id) : []
    const who = admins.length === 0
      ? "An admin in your brokerage"
      : admins.length === 1
        ? `${admins[0].name} (${admins[0].role})`
        : `${admins[0].name} (${admins[0].role}) or ${admins[1].name} (${admins[1].role})`
    // Wave 159 round QZ, lane FQ5 (the review): the gate title is the page's h1 (the page had none); the deals ASSIGNED to the
    // coordinator sit beside it, so the home is useful before setup completes (at 1440 the lone card left ~70% of the page
    // blank); the deals are called "Deals" everywhere (copy, sidebar, tab); and the admin's path names the screen that holds
    // the fix — User Management's "Set up coordinator profile" button.
    const assigned = viewerIsCoordinator ? await readAssignedDeals({ userId: user.id, brokerageId: ctx.brokerageId, userType: ctx.userType }) : null
    // WAVE 159 · ROUND QZ · LANE SC — ONE CARD, ONE STORY. Deals reach a coordinator through their coordinator PROFILE
    // (resolveAssignedWork → transaction_coordinators rows; transactions.coordinator_id FKs that table), so with no profile the
    // assigned list is empty by construction. The card used to promise "Until then, Deals lists the deals assigned to you" and
    // offer "Open your deals" beside a second card saying deals appear only once the profile exists — the screen contradicted
    // itself and the button led to a list that had to be empty. The "meanwhile" line and the Deals link are now offered only
    // when deals ARE assigned (they are listed in this card); otherwise the card says plainly that none can be yet. One centered
    // card holds it all (the two unequal cards left ~450px blank at 1440).
    const assignedDeals = assigned && assigned.ok ? assigned.deals : []
    const offerDeals = !viewerIsCoordinator || assignedDeals.length > 0
    return (
      <div className="mx-auto max-w-2xl p-4 sm:p-6">
        <Card className="border-amber-200">
          <CardHeader>
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 shrink-0 rounded-full bg-amber-100 flex items-center justify-center">
                <UserCog className="h-5 w-5 text-amber-700" aria-hidden />
              </div>
              <div className="min-w-0 space-y-1.5">
                <h1 className="text-lg font-semibold leading-tight">
                  {viewerIsAdmin
                    ? "You don't have a coordinator profile here"
                    : viewerIsCoordinator
                      ? "Your coordinator profile isn't set up yet"
                      : "This workspace is for transaction coordinators"}
                </h1>
                <CardDescription>
                  {viewerIsAdmin
                    ? "This workspace belongs to a transaction coordinator. Add a coordinator profile on the coordinator roster to open it."
                    : viewerIsCoordinator
                      ? "Your coordinator workspace — deadlines, document tracking and the closing-readiness check — opens once your profile exists."
                      : "Deadlines, document tracking and the closing-readiness check here belong to a coordinator's profile. Your own deals are on the Deals page."}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {viewerIsCoordinator && (
              <p className="text-sm text-foreground">
                {`${who} can set it up on the User Management page, with the "Set up coordinator profile" button beside your name.`}
              </p>
            )}
            {assigned && (
              <div data-testid="assigned-deals" className="space-y-2 border-t pt-4">
                <h2 className="text-sm font-semibold leading-tight">Deals assigned to you</h2>
                {!assigned.ok ? (
                  <p className="text-sm text-red-800" role="alert">
                    We couldn&apos;t read the deals assigned to you, so none are shown.{" "}
                    <Link href="/dashboard/coordinator" className="underline underline-offset-2">Try again</Link>
                  </p>
                ) : assigned.deals.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    There are no deals assigned to you yet. Deals are assigned to a coordinator profile, so they appear here —
                    with their address, stage and closing date — once yours is set up.
                  </p>
                ) : (
                  <ul className="divide-y" aria-label="Deals assigned to you">
                    {assigned.deals.map((d) => (
                      <li key={d.id} className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                        <Link href={`/dashboard/transactions/${d.id}`} className="min-w-0 font-medium break-words hover:underline">{d.address}</Link>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {`${statusWords(d.status)} · ${d.closeDate ? `closes ${closeDay(d.closeDate)}` : "no closing date yet"}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              {/* Lane 90A: the roster, not a literal — a broker owner / admin / team lead may set up a TC too */}
              {viewerIsAdmin ? (
                <Button asChild>
                  <Link href="/dashboard/settings/team/tc">Set up a coordinator profile</Link>
                </Button>
              ) : viewerIsCoordinator ? (
                <AskAdminSetupButton />
              ) : null}
              {offerDeals && (
                <Button variant={viewerIsAdmin || viewerIsCoordinator ? "outline" : "default"} asChild>
                  <Link href="/dashboard/transactions">{viewerIsAdmin ? "Open active deals" : "Open your deals"}</Link>
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  // THE ONE WORKLOAD READ. This page used to query transaction_assignments
  // inline, which meant it could not see a TC assigned from the deal page's
  // "Assign TC" panel — that path writes transactions.coordinator_id and nothing
  // else, so those deals were invisible to the very coordinator assigned to them.
  // getCoordinatorDashboard reads BOTH sources, unions them, scopes every
  // statement by brokerage, and reports read failures instead of resolving them
  // to an empty pipeline that looks like "no work today".
  const coordinatorWorkload = await getCoordinatorDashboard(coordinatorId, { deadlineWindowDays: 14 })
  const workloadError = coordinatorWorkload.error
  const transactions = coordinatorWorkload.transactions
  const transactionIds = coordinatorWorkload.transactionIds

  // Fetch deal health scores for assigned transactions
  const { data: healthScores } = transactionIds.length
    ? await supabase
        .from("deal_health_scores")
        .select("*")
        .in("transaction_id", transactionIds)
        .order("scored_at", { ascending: false })
    : { data: [] }

  // Get latest health score per transaction
  const healthScoreMap = new Map<string, any>()
  healthScores?.forEach((hs) => {
    if (!healthScoreMap.has(hs.transaction_id)) {
      healthScoreMap.set(hs.transaction_id, hs)
    }
  })

  // Deadlines (14-day window) and open milestones come from the same scoped read.
  const deadlines = coordinatorWorkload.deadlines
  const incompleteMilestones = coordinatorWorkload.incompleteMilestones

  // Calculate overdue milestones
  const overdueMilestones = incompleteMilestones?.filter((m) => {
    if (!m.target_date) return false
    return new Date(m.target_date) < new Date()
  })

  // Enrich transactions with health scores
  const enrichedTransactions = transactions.map((txn: any) => ({
    ...txn,
    deal_health: healthScoreMap.get(txn.id),
  }))

  // Calculate capacity metrics
  const maxDeals = coordinator.max_active_deals || 25
  const activeCount = transactions.length
  const capacityUsed = Math.min((activeCount / maxDeals) * 100, 100)
  const isAtCapacity = activeCount >= maxDeals

  // Count closing this week
  const weekFromNow = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
  const closingThisWeek = transactions.filter((t: any) => {
    if (!t.close_date) return false
    const closeDate = new Date(t.close_date)
    return closeDate <= weekFromNow && closeDate >= new Date()
  }).length

  const brokerageId = userData?.brokerage_id

  // CLOSING_PREP is reachable from exactly ONE stage — FINANCING_PENDING
  // (see ALLOWED_TRANSITIONS in lib/transactions/transaction-stages). Those are
  // the deals about to attempt the transition, and canProceedToClosingPrep is
  // the same compliance gate that transition runs server-side
  // (lib/transactions/stage-progression). Until now that gate had no UI: the TC
  // could only discover a blocking compliance check by attempting the advance
  // and having it refused. Scoping the list to FINANCING_PENDING keeps the
  // check meaningful — asking it of an UNDER_CONTRACT deal is premature noise.
  const awaitingClosingPrep = transactions.filter(
    (t: any) => t.stage === TRANSACTION_STAGES.FINANCING_PENDING
  )

  // Deadline risk prediction — scoped to the same transaction IDs the dashboard
  // already resolved by getCoordinatorDashboard (the UNION of transaction_assignments
  // and transactions.coordinator_id — neither source alone sees the whole workload)
  const { atRiskTransactions, atRiskCount } = await predictDeadlineRisks(coordinatorId, transactionIds)

  // Pre-compute per-transaction risk details for display
  const atRiskDetails = atRiskTransactions.map((t: any) => {
    const daysToClosing = t.close_date
      ? Math.floor((new Date(t.close_date).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
      : null
    const milestones: any[] = t.transaction_milestones || []
    const completedCount = milestones.filter((m: any) => m.status === "completed").length
    const completionPct =
      milestones.length > 0 ? Math.round((completedCount / milestones.length) * 100) : 0
    return {
      id: t.id,
      property_address: t.property_address ?? "Unknown address",
      daysToClosing,
      completionPct,
    }
  })

  // Today's AI brief — closings, at-risk deals, missing docs, interventions
  const tcBrief = await generateUserTypeBrief({
    // "tc" is the live users.user_type spelling (m036 retired "TC"); the
    // generator's switch tolerates the old casing, but writers name the survivor.
    userType: "tc",
    userId: user.id,
    brokerageId: brokerageId ?? null,
  })

  return (
    <div className="min-h-screen bg-background p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Transaction Coordination Command Center</h1>
          <p className="text-muted-foreground">
            {coordinator.display_name ? `${coordinator.display_name} - ` : ""}Managing {activeCount} active transaction
            {activeCount !== 1 ? "s" : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isAtCapacity && (
            <Badge variant="destructive" className="gap-1">
              <AlertCircle className="h-3 w-3" />
              At Capacity
            </Badge>
          )}
          <Badge variant={capacityUsed > 80 ? "destructive" : capacityUsed > 60 ? "default" : "secondary"}>
            {capacityUsed.toFixed(0)}% Capacity
          </Badge>
        </div>
      </div>

      {/* A refused or failed workload read is NOT "no deals today". Say so. */}
      {workloadError && (
        <Alert className="border-amber-200 bg-amber-50">
          <AlertTriangle className="h-4 w-4 text-amber-600" />
          <AlertDescription className="text-amber-800">
            Your assigned deals could not be loaded, so this page may be incomplete: {workloadError}
          </AlertDescription>
        </Alert>
      )}

      {/* Today's Focus — AI Brief */}
      <TodaysFocusCard brief={tcBrief} />

      {/* Sprint 7 — Learning router for TC: tc_workload_spike,
          tc_closing_backlog, staff_onboarding. Hides when no module qualifies. */}
      <LearnThisWeekCard actorKind="staff" actorId={user.id} />

      {/* Deadline Risk Alert Banner */}
      {atRiskCount > 0 && (
        <div className="space-y-3">
          <Alert className="border-red-200 bg-red-50">
            <AlertTriangle className="h-4 w-4 text-red-600" />
            <AlertDescription className="text-red-800">
              {atRiskCount} transaction{atRiskCount !== 1 ? "s" : ""} at risk: closing within 10
              days with under 70% milestones complete.
            </AlertDescription>
          </Alert>

          {/* At-risk transaction list */}
          <div className="rounded-md border border-red-200 bg-red-50/50 divide-y divide-red-100">
            {atRiskDetails.map((t) => (
              <div key={t.id} className="flex items-center justify-between px-4 py-3 gap-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-sm truncate">{t.property_address}</p>
                  <div className="flex items-center gap-3 mt-1">
                    <span className="text-xs text-red-700 font-medium">
                      {t.daysToClosing !== null
                        ? t.daysToClosing <= 0
                          ? "Closing today or overdue"
                          : `${t.daysToClosing} day${t.daysToClosing !== 1 ? "s" : ""} to closing`
                        : "No close date"}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {t.completionPct}% milestones complete
                    </span>
                  </div>
                </div>
                <Link
                  href={`/dashboard/transactions/${t.id}`}
                  className="shrink-0 text-xs font-medium text-red-700 hover:text-red-900 underline underline-offset-2"
                >
                  View
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* OS Command Strip */}
      <div>
        <CoordinatorCommandStrip brokerageId={brokerageId || ""} />
      </div>

      {/* OS Intelligence Grid - First Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <DealPipelineRadar brokerageId={brokerageId || ""} />
        <DeadlineIntelligencePanel brokerageId={brokerageId || ""} />
        <DocumentTrackingPanel brokerageId={brokerageId || ""} />
      </div>

      {/* OS Intelligence Grid - Second Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <ComplianceMonitorPanel brokerageId={brokerageId || ""} />
        <MilestoneOperationsPanel brokerageId={brokerageId || ""} />
        <TaskQueuePanel brokerageId={brokerageId || ""} />
      </div>

      {/* Document kernel — what the AI read, confirm or correct each fact */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ExtractedFactsPanel />
      </div>

      {/* OS Closing Prep.
          ClosingPrepPanel lists deals ALREADY in CLOSING_PREP. The readiness
          card beside it answers the upstream question for deals one step away:
          will the compliance gate let this deal in, and if not, which checks are
          failing/pending/needs-review. Different question, different data source
          (transaction_compliance_log blocking checks vs. the transactions.status
          string), so this is a companion — not a second copy of the panel. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ClosingPrepPanel brokerageId={brokerageId || ""} />

        {awaitingClosingPrep.length > 0 && (
          <Card className="border-l-4 border-l-sky-500">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-lg">Closing Readiness</CardTitle>
                  <CardDescription>
                    Financing-pending deals — check compliance before advancing to closing prep
                  </CardDescription>
                </div>
                <ClipboardList className="h-5 w-5 text-muted-foreground" />
              </div>
            </CardHeader>
            <CardContent className="space-y-2 max-h-80 overflow-y-auto">
              {awaitingClosingPrep.map((txn: any) => (
                <div key={txn.id} className="rounded-lg border p-3 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/dashboard/transactions/${txn.id}`}
                        className="font-medium text-sm truncate hover:underline block"
                      >
                        {txn.property_address || "Unknown address"}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {txn.close_date
                          ? `Closes ${new Date(txn.close_date).toLocaleDateString()}`
                          : "No close date set"}
                      </p>
                    </div>
                    {/* Runs canProceedToClosingPrep on demand — the check hits
                        transaction_compliance_log, so it is deliberately
                        click-triggered rather than fired for every row on load. */}
                    <ClosingReadinessGate
                      transactionId={txn.id}
                      transactionStage={txn.stage ?? TRANSACTION_STAGES.FINANCING_PENDING}
                      brokerageId={brokerageId || ""}
                    />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>

      {/* TC Fast Actions Panel */}
      {transactions.length > 0 && (
        <TcFastActionPanel
          transactions={transactions.map((t: any) => ({
            id: t.id,
            property_address: t.property_address ?? "",
            stage: t.stage,
            deal_type: t.deal_type,
            // BUILD (wave 54): the buyer/seller contact tied to this transaction row —
            // getCoordinatorDashboard's `select("*")` already reads it, only the map
            // below was narrowing it away before it reached TaskNoteCreator.contactId.
            contact_id: t.buyer_contact_id ?? t.seller_contact_id ?? t.contact_id ?? null,
          }))}
          agentId={user.id}
          brokerageId={brokerageId || ""}
          userRole={userData?.user_type ?? "tc"}
        />
      )}

      {/* Key Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <ClipboardList className="h-4 w-4" />
              Active Transactions
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{activeCount}</div>
            <Progress value={capacityUsed} className="mt-2" />
            <p className="text-xs text-muted-foreground mt-1">of {maxDeals} max capacity</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Clock className="h-4 w-4" />
              Upcoming Deadlines
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-amber-600">{deadlines?.length || 0}</div>
            <p className="text-xs text-muted-foreground">Next 14 days</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4" />
              Pending Milestones
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-blue-600">{incompleteMilestones?.length || 0}</span>
              {(overdueMilestones?.length || 0) > 0 && (
                <Badge variant="destructive" className="text-xs">
                  {overdueMilestones?.length} overdue
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">Requires action</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <Calendar className="h-4 w-4" />
              Closing This Week
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-600">{closingThisWeek}</div>
            <p className="text-xs text-muted-foreground">transaction{closingThisWeek !== 1 ? "s" : ""}</p>
          </CardContent>
        </Card>
      </div>

      {/* Health Overview */}
      <HealthOverview transactions={enrichedTransactions} healthScores={Array.from(healthScoreMap.values())} />

      {/* Main Content */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <CoordinatorTransactionList transactions={enrichedTransactions} />
        </div>
        <div className="space-y-6">
          <DeadlineTracking deadlines={deadlines || []} />
          <MilestoneQueue milestones={incompleteMilestones || []} />
        </div>
      </div>
    </div>
  )
}
