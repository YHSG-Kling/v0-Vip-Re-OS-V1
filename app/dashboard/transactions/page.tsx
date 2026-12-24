import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { getTransactions } from "@/app/actions/transactions"
import { PortfolioRiskScan } from "./portfolio-risk-scan"
import { DealsLostBoard } from "./deals-lost-board"; import { ScoreDealButton } from "./score-deal-button"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  FileText,
  DollarSign,
  Clock,
  AlertTriangle,
  ArrowRight,
  Calendar,
  Plus,
} from "lucide-react"
import { TransactionCommandStrip } from "./components/transaction-command-strip"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { SurfaceState, RoleGateNotice } from "@/app/components/shared/role-gate-notice"
// ONE deal vocabulary (CLAUDE.md §6): which statuses are an open deal (lib/transactions/transaction-status.ts), the label
// every status is shown with (lib/kernel/status-override.ts — a label for EVERY value the CHECK admits), and the closing
// day a deal is expected on (lib/transactions/closing-dates.ts — actual, else anticipated, else the contract's date).
import { isOpenDeal } from "@/lib/transactions/transaction-status"
import { statusLabel } from "@/lib/kernel/status-override"
import { resolveClosingDates } from "@/lib/transactions/closing-dates"
// Whole calendar days to a closing day — the closing war room's ONE day count (lib/kernel/closing-war-room.ts:200).
import { closingCountdown } from "@/lib/kernel/closing-war-room"
// The ONE AI-off notice (it names who can turn AI on) — never "no AI provider is configured" to an agent (lane SC).
import { aiOffNotice } from "@/lib/ai/ai-error"
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { pluralize } from "@/lib/utils"

export const dynamic = "force-dynamic"

// WAVE 159 · ROUND QZ · LANE FH. The chip used to fall back to "Active" for every status this map did not name — so an
// `under_contract` deal was drawn "Active" while the Active Deals tile (which counted active / pending / in_progress, the
// last not even a value of the CHECK) said 0. The label now comes from the ONE registry for every value; this map only
// colours it, and an unknown value is drawn neutral under its own name — never as another status.
const STATUS_TONE: Record<string, string> = {
  lead: "bg-gray-100 text-gray-700",
  qualifying: "bg-gray-100 text-gray-700",
  active: "bg-green-100 text-green-700",
  under_contract: "bg-blue-100 text-blue-700",
  pending: "bg-amber-100 text-amber-700",
  clear_to_close: "bg-emerald-100 text-emerald-700",
  closed: "bg-indigo-100 text-indigo-700",
  funded: "bg-indigo-100 text-indigo-700",
  lost: "bg-red-100 text-red-700",
  archived: "bg-gray-100 text-gray-600",
}
const NEUTRAL_TONE = "bg-gray-100 text-gray-700"

function formatVolume(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `$${(n / 1_000).toFixed(0)}K`
  return `$${n.toLocaleString("en-US")}`
}

/** A YYYY-MM-DD day shown as itself (no timezone shift). */
function formatDay(d: string): string {
  const t = new Date(`${d}T12:00:00Z`)
  return Number.isFinite(t.getTime()) ? t.toLocaleDateString("en-US", { timeZone: "UTC" }) : d
}

type ClosingCell = { day: string; note: string | null } | null
/** The closing day this row shows, from the ONE closing-date model — and whether it is expected rather than recorded. */
function closingOf(tx: Record<string, any>): ClosingCell {
  const c = resolveClosingDates(tx)
  if (c.actual) return { day: c.actual.date, note: null }
  if (c.anticipated) return { day: c.anticipated.date, note: "expected" }
  if (c.contractual) return { day: c.contractual.date, note: "contract" }
  return null
}

function TransactionsHeader({ brokerageInfo }: { brokerageInfo: { name?: string | null; logo_url?: string | null } | null }) {
  return (
    /* Stacks below sm: the brokerage mark beside the title squeezed the subtitle onto two lines at 390 (lane FQ4). */
    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0">
        {/* One name for the screen — the nav item, the top bar and the H1 all say "Transactions". */}
        <h1 className="text-xl sm:text-2xl font-bold text-foreground text-balance">Transactions</h1>
        <p className="text-muted-foreground text-sm">Your deals in progress and closed</p>
      </div>
      {(brokerageInfo?.name || brokerageInfo?.logo_url) && (
        <div className="flex items-center gap-2 shrink-0">
          {brokerageInfo.logo_url ? (
            <img src={brokerageInfo.logo_url} alt={brokerageInfo.name ?? "Brokerage"} className="h-8 w-auto max-w-[120px] object-contain" />
          ) : (
            <span className="text-sm font-medium text-muted-foreground">{brokerageInfo.name}</span>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * WAVE 159 · ROUND QZ · LANE FH — THE FAILED READ IS SAID, NEVER DRAWN AS AN EMPTY PIPELINE.
 * `getTransactions` answers `{ success: false, error }` on a refused read; this page used to coerce that to `[]` and draw the
 * empty tenant — four zero tiles, "0 total", "No active transactions" with two create buttons (an invitation to open
 * duplicate deals during an outage) and "0 autopsied". On any refused read the page now renders ONLY this card.
 */
function TransactionsLoadFailure({ reason, brokerageInfo }: { reason: string | null; brokerageInfo: { name?: string | null; logo_url?: string | null } | null }) {
  return (
    <div className="px-4 sm:px-6 py-6 space-y-6">
      <TransactionsHeader brokerageInfo={brokerageInfo} />
      <SurfaceState
        kind="error"
        title="We couldn't load your transactions just now."
        detail={`Nothing has been changed — your deals are still on file.${reason ? ` ${reason}` : ""}`}
        next={{ label: "Try again", href: "/dashboard/transactions" }}
      />
    </div>
  )
}

/** The action's own plain-language refusal, when it is one a person can act on (never raw database text). */
const GENERIC_READ_FAILURE = "Your transactions could not be read right now. Try again in a moment."

export default async function TransactionsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect("/login")
  }

  // Look up agent record — transactions.agent_id = agents.id, not users.id. The ERROR is read: a refused read used to
  // land on "Finishing your account setup", a failure drawn as an onboarding state.
  const { data: agentRecord, error: agentError } = await supabase
    .from("agents")
    .select("id, brokerage_id")
    .eq("user_id", user.id)
    .maybeSingle()
  if (agentError) return <TransactionsLoadFailure reason={null} brokerageInfo={null} />

  // NOT `?? user.id` (m348). transactions.agent_id FKs agents, so the users id
  // matched nothing and this page rendered "no transactions" — indistinguishable
  // from a genuinely empty pipeline. Say what is actually true instead. The
  // notice mirrors app/dashboard/goals/page.tsx rather than inventing a new one.
  const agentId = agentRecord?.id ?? ""
  const brokerageId = agentRecord?.brokerage_id ?? null

  // The brokerage's name (identity). A refused read omits the label — it is a name, never a number.
  const { data: brokerageRow, error: brokerageError } = brokerageId
    ? await supabase.from("brokerages").select("name, logo_url").eq("id", brokerageId).maybeSingle()
    : { data: null, error: null }
  const brokerageInfo = brokerageError ? null : (brokerageRow as { name?: string | null; logo_url?: string | null } | null)

  // Fetch transactions using server action (proper architecture pattern)
  // getTransactions returns { success, data } or { success: false, error }.
  // Agent and tenant are resolved from the SESSION inside the action now — this
  // page no longer hands them in, because an argument the action ignores reads
  // as though it were honoured.
  const txResult = await getTransactions()
  // A seat that does not work deals (the lead desk, a seat with no deal scope) is told the page is not open to its role — a role
  // answer, never the failure card ("we couldn't load your transactions … Your seat does not work on transactions").
  if (txResult && txResult.success !== true && "seatRefused" in txResult && txResult.seatRefused) {
    return <RoleGateNotice surface="Transactions" audience="agents, team leads, transaction coordinators, compliance officers and brokerage admins" fallbackHref="/dashboard" fallbackLabel="dashboard" />
  }
  if (!txResult || txResult.success !== true) {
    const reason = txResult && "error" in txResult && typeof txResult.error === "string" ? txResult.error : null
    return <TransactionsLoadFailure reason={reason && reason !== GENERIC_READ_FAILURE ? reason : null} brokerageInfo={brokerageInfo} />
  }
  // WAVE 159 ROUND QZ · LANE FP2 (review C P2-3). No agents row is "Finishing your account setup" only for a seat whose list IS
  // its own agents row (scope "own" — the m348 rule). A coordinator has no agents row by design: getTransactions serves them the
  // deals ASSIGNED to them (scope "assigned", from the SESSION's seat), so they see those deals — or that none are assigned yet —
  // never an onboarding state they cannot leave. An answer that does not name its scope keeps the old, closed behavior.
  const scopeKind = "scopeKind" in txResult ? txResult.scopeKind : undefined
  if (!agentId && (scopeKind === "own" || scopeKind === undefined)) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        Finishing your account setup — refresh in a moment to view your transactions.
      </div>
    )
  }
  const assignedOnly = scopeKind === "assigned" && !agentId
  const transactions = (txResult.data ?? []) as any[]

  // Fetch deal_health_scores separately — no FK join supported from transactions. The ERROR is read: a refused read is a
  // PARTIAL failure — the deals render, the health column says "unavailable" and the At Risk tile reads "—", never 0.
  const txIds = transactions.map((t: any) => t.id)
  const { data: healthScores, error: healthError } = txIds.length > 0
    ? await supabase
        .from("deal_health_scores")
        .select("transaction_id, overall_score, risk_level")
        .in("transaction_id", txIds)
        .order("scored_at", { ascending: false })
    : { data: [], error: null }
  const healthUnavailable = !!healthError

  // Key health scores by transaction_id (most recent per tx wins due to ordering)
  type HealthRow = { transaction_id: string; overall_score: number; risk_level: string }
  const healthRows: HealthRow[] = healthUnavailable ? [] : ((healthScores ?? []) as HealthRow[])
  const healthByTxId = healthRows.reduce((acc, h) => {
    if (!acc[h.transaction_id]) acc[h.transaction_id] = h
    return acc
  }, {} as Record<string, { overall_score: number; risk_level: string }>)

  // Calculate stats — "open" is the ONE definition (active through clear-to-close), the same set the chip names.
  const openDeals = transactions.filter((t) => isOpenDeal((t.status ?? "").toLowerCase()))
  const totalOpenVolume = openDeals.reduce((sum, t) => sum + (t.purchase_price || 0), 0)
  const atRiskDeals = openDeals.filter(t => {
    const health = healthByTxId[t.id]
    if (!health) return false
    const rl = (health.risk_level ?? "").toLowerCase()
    return rl === "high" || rl === "critical" || rl === "medium" || rl === "at_risk" || health.overall_score < 60
  })

  // WAVE 159 · ROUND QZ · LANE FQ4 — "Not scored" is not "0 at risk". An open deal with no health score has not been
  // checked; counting it as not-at-risk drew "At Risk 0" beside rows that each said "Not scored yet". The tile counts only
  // SCORED open deals and says how many were scored; with none scored it says so instead of a number.
  const scoredOpenDeals = openDeals.filter(t => !!healthByTxId[t.id])
  const unscoredOpen = openDeals.length - scoredOpenDeals.length
  const atRiskValue: string | number = healthUnavailable ? "—" : openDeals.length > 0 && scoredOpenDeals.length === 0 ? "Not scored" : atRiskDeals.length
  const atRiskNote: string | null = healthUnavailable
    ? "Health scores unavailable"
    : unscoredOpen > 0
      ? scoredOpenDeals.length === 0
        ? `${pluralize(unscoredOpen, "open deal")} not scored yet`
        : `of ${scoredOpenDeals.length} scored · ${unscoredOpen} not scored yet`
      : null

  // Days to the expected closing day for open deals (the ONE closing-date model — an open deal's day is its anticipated
  // or contractual date; close_date alone is empty on a deal that has not closed). The count is WHOLE CALENDAR DAYS from
  // today (the war room's daysToClose): 12/16 → 12/28 is 12 days. It used to ceil the hours to 23:59:59 on the closing
  // day, which said 13 (wave 159 round QZ, lane FQ4).
  // An open deal whose day has PASSED is OVERDUE (wave 159 round QZ, lane SC): it used to fall off this line (days < 0 were
  // filtered out) and its row kept printing the date as if it were ahead. The countdown is the war room's closingCountdown.
  const today = new Date()
  const datedOpenDeals = openDeals
    .map(t => ({ ...t, closing: closingOf(t) }))
    .filter(t => t.closing && t.closing.note !== null)
    .map(t => ({ ...t, countdown: closingCountdown(t.closing!.day, today) }))
    .filter((t): t is typeof t & { countdown: NonNullable<ReturnType<typeof closingCountdown>> } => !!t.countdown)
  const upcomingClosings = datedOpenDeals
    .filter(t => !t.countdown.overdue && t.countdown.days <= 30)
    .sort((a, b) => a.countdown.days - b.countdown.days)
  const overdueClosings = datedOpenDeals
    .filter(t => t.countdown.overdue)
    .sort((a, b) => a.countdown.days - b.countdown.days)
  /** A row's closing day has passed while the deal is still open (an actual closing date is history, never overdue). */
  const closingOverdue = (status: string, closing: ClosingCell): boolean =>
    isOpenDeal(status) && !!closing && closing.note !== null && !!closingCountdown(closing.day, today)?.overdue

  const hasDeals = transactions.length > 0
  const aiConfigured = !!process.env.AI_GATEWAY_API_KEY
  // WHO can turn AI on: an agent asks their broker, a tenant admin asks support (the listings page's rule). The seat is the
  // session's own users row; a refused read words it for the agent ("ask your broker"), which never points at a closed page.
  const { data: viewerRow, error: viewerError } = await supabase.from("users").select("user_type").eq("id", user.id).maybeSingle()
  if (viewerError) console.warn("[transactions] seat read refused; the AI-off line names the broker:", viewerError.message)
  const viewerIsTenantAdmin = !viewerError && TENANT_ADMIN_USER_TYPES.has(String((viewerRow as { user_type?: string | null } | null)?.user_type ?? "").toLowerCase())

  return (
    <div className="space-y-6">
      {/* Page Header FIRST — the screen's name leads, then its actions (the strip used to sit above the H1). */}
      <div className="px-4 sm:px-6 pt-6">
        <TransactionsHeader brokerageInfo={brokerageInfo} />
      </div>

      {/* Command Strip */}
      <TransactionCommandStrip />

      <div className="px-4 sm:px-6 space-y-6">

        {/* Status Radar */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card className="border-l-4 border-l-green-500">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Open Deals</p>
                  <p className="text-2xl font-bold text-foreground" data-open-deals>{openDeals.length}</p>
                </div>
                <FileText className="h-8 w-8 text-green-600 opacity-50" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-l-4 border-l-blue-500">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Pipeline Volume</p>
                  <p className="text-2xl font-bold text-foreground" data-pipeline-volume>{formatVolume(totalOpenVolume)}</p>
                </div>
                <DollarSign className="h-8 w-8 text-blue-500 opacity-50" />
              </div>
            </CardContent>
          </Card>

          <Card className="border-l-4 border-l-amber-500">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">Closing in 30 Days</p>
                  <p className="text-2xl font-bold text-foreground">{upcomingClosings.length}</p>
                </div>
                <Clock className="h-8 w-8 text-amber-600 opacity-50" />
              </div>
            </CardContent>
          </Card>

          <Card className={`border-l-4 ${atRiskDeals.length > 0 ? "border-l-red-500" : "border-l-purple-500"}`}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-muted-foreground">At Risk</p>
                  <p className={`${typeof atRiskValue === "number" ? "text-2xl" : "text-lg"} font-bold text-foreground`} data-at-risk>{atRiskValue}</p>
                  {atRiskNote && <p className="text-xs text-muted-foreground" data-at-risk-note>{atRiskNote}</p>}
                </div>
                <AlertTriangle className={`h-8 w-8 opacity-50 ${atRiskDeals.length > 0 ? "text-red-500" : "text-purple-500"}`} />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Past their closing day — open deals whose expected or contract day has gone by, oldest first. */}
        {overdueClosings.length > 0 && (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-red-200 bg-red-50/60 px-3 py-2 text-sm text-red-900" data-overdue-closings>
            <span className="inline-flex items-center gap-1.5 font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {overdueClosings.length === 1 ? "Closing date passed — update it or close the deal:" : "Closing dates passed — update them or close the deals:"}
            </span>
            {overdueClosings.slice(0, 5).map(tx => (
              <Link key={tx.id} href={`/dashboard/transactions/${tx.id}`} className="underline-offset-2 hover:underline">
                {tx.property_address?.split(",")[0] || "Address not set"} {tx.countdown.label}
              </Link>
            ))}
          </p>
        )}

        {/* Upcoming closings — one line, the days written out ("in 12 days"), each address a link to its deal. */}
        {upcomingClosings.length > 0 && (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-amber-200 bg-amber-50/50 px-3 py-2 text-sm text-amber-900" data-upcoming-closings>
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Calendar className="h-4 w-4 shrink-0" aria-hidden="true" />
              {upcomingClosings.length === 1 ? "Next closing:" : "Next closings:"}
            </span>
            {upcomingClosings.slice(0, 5).map(tx => (
              <Link key={tx.id} href={`/dashboard/transactions/${tx.id}`} className="underline-offset-2 hover:underline">
                {tx.property_address?.split(",")[0] || "Address not set"} {tx.countdown.label}
              </Link>
            ))}
          </p>
        )}

        {/* Transactions Table */}
        <Card>
          <CardHeader className="border-b border-border">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-lg">All Transactions</CardTitle>
              <Badge variant="secondary">{transactions.length} total</Badge>
            </div>
            {healthUnavailable && (
              <p role="status" className="flex items-center gap-1.5 text-xs text-amber-700">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Health scores unavailable right now — a deal may be at risk without it showing here.
              </p>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {!hasDeals && assignedOnly ? (
              /* A coordinator's empty list (review C P2-3): nothing is assigned to them yet — they open no deals, so no create button. */
              <div className="px-4 py-12 text-center">
                <FileText className="h-12 w-12 mx-auto text-muted-foreground/40 mb-4" />
                <p className="text-base font-medium text-foreground mb-1">No deals are assigned to you yet</p>
                <p className="text-sm text-muted-foreground">A deal appears here once an agent or an admin assigns you to it as its coordinator.</p>
              </div>
            ) : !hasDeals ? (
              /* The TRUE empty pipeline — reached only after a read that SUCCEEDED and returned nothing. One block for every
                 width, and no table header drawn over nothing. */
              <div className="px-4 py-12 text-center">
                <FileText className="h-12 w-12 mx-auto text-muted-foreground/40 mb-4" />
                <p className="text-base font-medium text-foreground mb-1">No transactions yet</p>
                <p className="text-sm text-muted-foreground mb-6">
                  Use New transaction above, or open a contact you are working with and start the deal from there.
                </p>
                <div className="flex flex-col items-center gap-3">
                  {/* The toolbar's "New transaction" is the one primary action; this is the secondary route through a contact. */}
                  <Link href="/crm">
                    <Button variant="outline">
                      <Plus className="h-4 w-4 mr-2" />
                      Create from Contact
                    </Button>
                  </Link>
                  {/* offers live under /crm/contacts/[id]/offers */}
                  <Link href="/crm?contact_type=buyer" className="text-sm text-primary underline underline-offset-2 min-h-touch inline-flex items-center">
                    Or convert an accepted offer
                  </Link>
                </div>
              </div>
            ) : (
              <>
                {/* MOBILE ADAPTS, never merely shrinks (owner, wave 141; lane 141I): below md each transaction is a
                    tappable card (address → detail, type · price · status · health · closing); the seven-column
                    table renders from md up. Same rows, same status vocabulary, same health map. */}
                <div className="md:hidden divide-y">
                  {transactions.map((tx) => {
                    const status = (tx.status ?? "").toLowerCase()
                    const health = healthByTxId[tx.id]
                    const healthScore = health?.overall_score
                    const riskLevel = health?.risk_level?.toLowerCase()
                    const closing = closingOf(tx)
                    return (
                      <Link key={tx.id} href={`/dashboard/transactions/${tx.id}`} className="block px-4 py-3 hover:bg-muted/50">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <p className="text-sm font-medium text-foreground break-words">{tx.property_address || "Pending Address"}</p>
                            <p className="text-xs text-muted-foreground">
                              <span className="capitalize">{tx.deal_type || "purchase"}</span> · {tx.purchase_price != null ? `$${tx.purchase_price.toLocaleString()}` : "Price TBD"} · {closing ? (closingOverdue(status, closing) ? `closing date ${formatDay(closing.day)} passed` : `closes ${formatDay(closing.day)}${closing.note === "expected" ? " (expected)" : ""}`) : "closing TBD"}
                            </p>
                            <div className="flex items-center gap-2 flex-wrap">
                              <Badge className={STATUS_TONE[status] ?? NEUTRAL_TONE}>{statusLabel("transaction", status)}</Badge>
                              <span className="text-xs text-muted-foreground">
                                {healthUnavailable ? "Health unavailable" : healthScore !== undefined ? `Health ${healthScore}/100${riskLevel ? ` · ${riskLevel.replace(/_/g, " ")}` : ""}` : isOpenDeal(status) ? "Health not scored yet" : null}
                              </span>
                            </div>
                          </div>
                          <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0 mt-1" />
                        </div>
                      </Link>
                    )
                  })}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">Property</th>
                        <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">Type</th>
                        <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">Purchase price</th>
                        <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">Status</th>
                        <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">Health</th>
                        <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">Closing</th>
                        <th className="px-4 py-3"><span className="sr-only">Open</span></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {transactions.map((tx) => {
                        const status = (tx.status ?? "").toLowerCase()
                        // Health scores fetched separately above and keyed by transaction_id
                        const health = healthByTxId[tx.id]
                        const healthScore = health?.overall_score
                        const riskLevel = health?.risk_level
                        const normalizedRisk = riskLevel?.toLowerCase()
                        const isAtRisk = normalizedRisk === "high" || normalizedRisk === "critical" || normalizedRisk === "medium" || normalizedRisk === "at_risk"
                        const closing = closingOf(tx)

                        return (
                          <tr key={tx.id} className="hover:bg-muted/50 group">
                            <td className="px-4 py-3">
                              <Link
                                href={`/dashboard/transactions/${tx.id}`}
                                className="text-sm font-medium text-foreground hover:text-primary"
                              >
                                {tx.property_address || "Pending Address"}
                              </Link>
                            </td>
                            <td className="px-4 py-3 text-sm text-muted-foreground capitalize">
                              {/* Live schema column is deal_type, not transaction_type */}
                              {tx.deal_type || "purchase"}
                            </td>
                            <td className="px-4 py-3 text-sm font-medium text-foreground">
                              {/* Live schema column is purchase_price, not contract_price */}
                              {tx.purchase_price != null ? `$${tx.purchase_price.toLocaleString()}` : "TBD"}
                            </td>
                            <td className="px-4 py-3">
                              <Badge className={STATUS_TONE[status] ?? NEUTRAL_TONE}>
                                {statusLabel("transaction", status)}
                              </Badge>
                            </td>
                            <td className="px-4 py-3">
                              {healthUnavailable ? (
                                <span className="text-xs text-muted-foreground">Unavailable</span>
                              ) : healthScore !== undefined ? (
                                <TooltipProvider>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <div className="flex items-center gap-1.5 cursor-help w-fit">
                                        <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold ${
                                          normalizedRisk === "low" || normalizedRisk === "healthy" ? "bg-green-100 text-green-700" :
                                          isAtRisk && !(normalizedRisk === "critical" || normalizedRisk === "high") ? "bg-amber-100 text-amber-700" :
                                          (normalizedRisk === "critical" || normalizedRisk === "high") ? "bg-red-100 text-red-700" :
                                          "bg-gray-100 text-gray-600"
                                        }`}>
                                          {healthScore}
                                        </div>
                                        {isAtRisk && (
                                          <AlertTriangle className={`h-3 w-3 ${(normalizedRisk === "critical" || normalizedRisk === "high") ? "text-red-500" : "text-amber-600"}`} />
                                        )}
                                      </div>
                                    </TooltipTrigger>
                                    <TooltipContent side="top" className="max-w-xs text-xs">
                                      <p className="font-semibold mb-1">
                                        Health Score: {healthScore}/100 · {riskLevel?.replace(/_/g, " ") ?? "unknown"}
                                      </p>
                                      {isAtRisk && (
                                        <p className="text-muted-foreground">
                                          This deal has risk factors. Open to view full report.
                                        </p>
                                      )}
                                    </TooltipContent>
                                  </Tooltip>
                                </TooltipProvider>
                              ) : isOpenDeal(status) ? (
                                <ScoreDealButton transactionId={tx.id} />
                              ) : (
                                /* A closed or lost deal is not scored — nothing to act on, so no "Score now". */
                                <span className="text-xs text-muted-foreground">—<span className="sr-only">No health score for a deal that is not open</span></span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-sm text-muted-foreground">
                              {closing ? (
                                <>
                                  {formatDay(closing.day)}
                                  {closingOverdue((tx.status ?? "").toLowerCase(), closing)
                                    ? <span className="block text-xs font-medium text-red-700" data-closing-overdue>passed — update the date</span>
                                    : closing.note === "expected" && <span className="block text-xs">expected</span>}
                                </>
                              ) : "TBD"}
                            </td>
                            <td className="px-4 py-3">
                              <Link href={`/dashboard/transactions/${tx.id}`} aria-label={`Open ${tx.property_address || "this transaction"}`}>
                                <ArrowRight className="h-4 w-4 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
                              </Link>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* AI portfolio risk scan — reads the whole in-escrow book at once and writes ai_risk_level / ai_primary_risk
            back onto each deal. Below the deals it reads (the deals are the page's subject), and only when there is an
            open deal to scan and an agents row whose book it scans (a coordinator has none — review C P2-3); it says plainly
            when no AI provider is configured. */}
        {openDeals.length > 0 && !!agentId && <PortfolioRiskScan agentId={agentId} aiConfigured={aiConfigured} aiOffLine={aiOffNotice("The AI risk scan", { brokerageName: brokerageInfo?.name ?? null, viewerIsTenantAdmin })} />}

        {/* Deals Lost — the read half of the deal-autopsy learning lane
            (deal_autopsy_observations). The writer runs on every lost deal;
            until this board its only reader was its own idempotency check. */}
        <DealsLostBoard />
      </div>
    </div>
  )
}
