/**
 * User-type Brief — common types.
 *
 * Every user_type gets a daily AI brief tailored to their daily flow:
 *   - agent          → existing generator (lib/intelligence/daily-briefing-generator.ts)
 *   - broker         → brokerage health + critical items
 *   - TC             → closings + at-risk deals + missing docs
 *   - compliance_officer → triage queue + violations
 *   - lender         → stuck files + closings approaching
 *   - vendor         → open jobs + payment due + overdue deliverables
 *   - contact        → persona-specific (separate per-portal flow)
 *
 * All briefs return the same shape so a single `<TodaysFocusCard>` component
 * renders any of them without per-user-type branching.
 */

export type Severity = "critical" | "high" | "medium" | "low"

/**
 * THE FIVE OUTCOME QUESTIONS a home dashboard leads with (wave 158, lane 158K — directive 158K: "what matters today ·
 * what AI can do · what needs my judgment · where it is stuck · what value it generated"). A producer MAY say which
 * question an item answers; the card (app/components/shell/todays-focus-card.tsx sortBriefIntoOutcomes) otherwise
 * derives it from the item's id and owner. Never used to invent an item: an unanswered question says so.
 */
export type OutcomeLens = "today" | "ai_can_do" | "needs_judgment" | "stuck" | "value"

export interface BriefPriority {
  /** Stable id used for action tracking (e.g., "deal-risk-{transaction_id}") */
  id: string
  title: string
  body: string
  severity: Severity
  /** Which outcome question this item answers (optional — derived from the id when absent). */
  lens?: OutcomeLens
  /** Claude manager (manager-registry ManagerKey) that produced/owns this item —
   *  every egress activity is owned by a named manager (zero orphans). */
  manager?: string
  /** The deal this item is about, when it is about one (wave 159 round QZ pass 9, lane XA): a deal item's own id, or a task's
   *  `transaction_id`. Agent home folds the Action Queue's items on the SAME deal as the next best action under it, so one finding
   *  is not asked for twice (app/dashboard/agent/components/agent-action-queue-card.tsx). Absent = not about a deal, or not read. */
  transactionId?: string | null
  /** Optional CTAs surfaced inline on the priority card */
  ctas?: Array<{
    label: string
    href?: string
    actionType?: string
    actionPayload?: Record<string, unknown>
  }>
}

export interface BriefMetric {
  /** "value" = a measured outcome the work produced (shown under "What value it generated"); otherwise a plain KPI. */
  lens?: OutcomeLens
  label: string
  /** The label beside a count of exactly 1 ("1 Deal at risk", never "1 Deals at risk" — wave 159 round QZ pass 6, lane TA).
   *  `label` stays the metric's name (callers find a metric by it); only the words printed beside the figure change. */
  labelOne?: string
  value: string | number
  trend?: "up" | "down" | "flat"
  /** Optional click-through to drilldown */
  href?: string
}

/**
 * `contacts.market_pulse` (a JSON-array-of-metrics string) → BriefMetric[],
 * or `[]` on anything unparseable / not an array. Survivor for THREE
 * byte-identical private copies (SAME BODY census round 3, 2026-09-09):
 *   lib/intelligence/user-type-briefs/broker.ts:315 parseMarketPulseMetrics
 *   lib/intelligence/user-type-briefs/tc-compliance-lender-vendor.ts:518 parseMarketPulse
 *   lib/intelligence/user-type-briefs/team-lead.ts:249 parseMarketPulse
 */
export function parseMarketPulseMetrics(market_pulse: string): BriefMetric[] {
  try {
    const parsed = JSON.parse(market_pulse)
    if (Array.isArray(parsed)) return parsed
  } catch {}
  return []
}

/**
 * The empty-brief headline's opening words — every role's quiet-day line starts with them
 * (lib/intelligence/user-type-briefs/tc-compliance-lender-vendor.ts QUIET_DAY_LINE and its fallback). TodaysFocusCard reads
 * it so a headline that already says "Quiet day — nothing is waiting…" is not followed by a second "Nothing new in today's
 * brief…" sentence (wave 159 round QZ, lane TC).
 */
export const QUIET_DAY_PREFIX = "Quiet day — "

/** PURE — does this headline already say the day is quiet? */
export function summarySaysQuietDay(summary: string | null | undefined): boolean {
  return typeof summary === "string" && summary.trim().startsWith(QUIET_DAY_PREFIX)
}

export interface UserTypeBrief {
  userId: string
  userType: string
  brokerageId: string | null
  briefingDate: string
  /** 1-2 sentence AI-generated synthesis */
  summary: string
  /** Top 3 priorities the user should tackle today */
  priorities: BriefPriority[]
  /** KPI strip — 3-5 metrics relevant to the user_type */
  metrics: BriefMetric[]
  generatedAt: string
  /** Cache hit flag — true if returned from cache */
  cached?: boolean
}

/**
 * THE ONE count of a vendor's own jobs (wave 159 round QZ, lane SF) — PURE, no I/O. A vendor's job is a `vendor_bookings`
 * row for THAT vendor (the table its Jobs page lists, app/vendor/jobs → getAllVendorBookings), in the live status
 * vocabulary (scripts/check-vocabularies.ts vendor_bookings.status): requested → booked (awaiting the vendor's reply) →
 * confirmed → completed, or cancelled / no_show. `requested` is a procurement request still with the brokerage
 * (lib/kernel/procurement.ts), so it is not yet the vendor's job.
 *
 * Before it, the vendor home said one fact three ways: Today's focus counted EVERY vendor's `vendor_assignments` in the
 * brokerage ("7 Open jobs" — the lender's and the title company's files, shown to a photographer), the tiles filtered the
 * bookings on statuses the table cannot hold ('active', 'scheduled', 'pending' — always 0), and a client strip ran three
 * more reads. The brief (tc-compliance-lender-vendor.ts generateVendorBrief) and the dashboard tiles
 * (app/vendor/dashboard/page.tsx) now both count through here, over the same vendor's rows.
 */
export const VENDOR_JOB_OPEN_STATUSES: readonly string[] = ["booked", "confirmed"]

export interface VendorJobCounts {
  /** booked + confirmed — work the vendor has on its books */
  open: number
  /** booked — waiting on the vendor to accept or decline */
  awaitingReply: number
  confirmed: number
  completed: number
  /** every row, whatever its status */
  total: number
  /** open, scheduled today through 7 days out */
  dueSoon: number
  /** open, scheduled before today */
  overdue: number
}

export function vendorJobCounts(
  rows: ReadonlyArray<{ status?: string | null; scheduled_date?: string | null }>,
  now: Date,
): VendorJobCounts {
  const today = now.toISOString().slice(0, 10)
  const weekOut = new Date(now.getTime() + 7 * 86_400_000).toISOString().slice(0, 10)
  const c: VendorJobCounts = { open: 0, awaitingReply: 0, confirmed: 0, completed: 0, total: rows.length, dueSoon: 0, overdue: 0 }
  for (const r of rows) {
    const s = String(r.status ?? "")
    if (s === "completed") c.completed++
    if (!VENDOR_JOB_OPEN_STATUSES.includes(s)) continue
    c.open++
    if (s === "booked") c.awaitingReply++
    if (s === "confirmed") c.confirmed++
    const day = r.scheduled_date ? String(r.scheduled_date).slice(0, 10) : null
    if (day && day < today) c.overdue++
    else if (day && day <= weekOut) c.dueSoon++
  }
  return c
}

/** The vendor brief's metric strip, from those counts — the brief and the dashboard print the same three numbers. */
export function vendorJobBriefMetrics(c: VendorJobCounts): BriefMetric[] {
  return [
    { label: "Open jobs", value: c.open, href: "/vendor/jobs" },
    // A link like its two neighbours: the focus strip draws a linked figure in a 44 px box and a bare one without, so at
    // 390 "Due 7d" sat out of line with the others (wave 159 round QZ, lane TG).
    { label: "Due 7d", value: c.dueSoon, href: "/vendor/jobs" },
    { label: "Overdue", value: c.overdue, href: "/vendor/jobs?filter=overdue" },
  ]
}

/** A booking that ENDED — the denominator of a vendor's completion rate (vendor_bookings.status, live vocabulary). */
export const VENDOR_JOB_ENDED_STATUSES: readonly string[] = ["completed", "cancelled", "no_show"]

export interface VendorJobPerformance {
  counts: VendorJobCounts
  /** bookings that ended (completed, cancelled or no-show) */
  ended: number
  /** completed ÷ ended, 0–100; NULL when no booking has ended — "0%" over no finished job read as a failing vendor */
  completionRate: number | null
  /** completed bookings with both a completion and a scheduled date — the on-time denominator */
  onTimeMeasured: number
  onTime: number
  /** on time ÷ measured, 0–100; NULL when no completed booking carries both dates */
  onTimeRate: number | null
  bookedThisMonth: number
  bookedLastMonth: number
}

/**
 * THE vendor's performance figures (wave 159 round QZ, lane TG) — PURE, from the SAME rows and the SAME counter as the
 * dashboard tiles and Today's focus (vendorJobCounts above). The panel used to divide by every booking it had: a vendor
 * with no job, or with jobs still ahead of it, printed "Completion Rate 0%" and "On-Time Delivery 0%" — a failing grade
 * for work that had not happened. A rate is now measured over the jobs that can answer it, and is null when none can.
 * On time compares DAYS: completed_at is a timestamp and scheduled_date a day, so a job finished at 3 pm on its scheduled
 * day compared as late against that day's midnight.
 */
export function vendorJobPerformance(
  rows: ReadonlyArray<{ status?: string | null; scheduled_date?: string | null; completed_at?: string | null; created_at?: string | null }>,
  now: Date,
): VendorJobPerformance {
  const counts = vendorJobCounts(rows, now)
  const ended = rows.filter((r) => VENDOR_JOB_ENDED_STATUSES.includes(String(r.status ?? ""))).length
  const measured = rows.filter((r) => r.status === "completed" && !!r.completed_at && !!r.scheduled_date)
  const onTime = measured.filter((r) => String(r.completed_at).slice(0, 10) <= String(r.scheduled_date).slice(0, 10)).length
  const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const created = (r: { created_at?: string | null }) => (r.created_at ? new Date(r.created_at) : null)
  return {
    counts,
    ended,
    completionRate: ended > 0 ? (counts.completed / ended) * 100 : null,
    onTimeMeasured: measured.length,
    onTime,
    onTimeRate: measured.length > 0 ? (onTime / measured.length) * 100 : null,
    bookedThisMonth: rows.filter((r) => { const d = created(r); return !!d && d >= thisMonthStart }).length,
    bookedLastMonth: rows.filter((r) => { const d = created(r); return !!d && d >= lastMonthStart && d < thisMonthStart }).length,
  }
}

/**
 * THE ONE stage of a lender application (wave 159 round QZ, lane SF; moved here by lane TG) — PURE. The lender dashboard
 * printed "Pending Applications 1" in its strip (status = pending) beside "2 Pending" in the pipeline panel: two readers,
 * two meanings of one word. Every count of applications on the lender's screen — the pipeline panel's tiles
 * (app/lender/components/os/lender-pipeline-panel.tsx, which re-exports this), the strip's actions and Today's focus
 * (withLenderApplicationFocus below) — goes through this function. It lives here, not in the client panel, because the
 * dashboard (a server component) now asks it too, and a server component cannot call a function out of a "use client"
 * module.
 *
 * Over the live vocabulary (scripts/check-vocabularies.ts lender_applications.status): pending is an application nobody
 * has acted on yet; approved / pre_approved / closed were approved (a closed loan was approved first); denied; cancelled
 * is withdrawn; everything else is being worked.
 */
export type LenderApplicationStage = "needs_review" | "in_progress" | "approved" | "denied" | "withdrawn"

export function lenderApplicationStage(status: string | null | undefined): LenderApplicationStage {
  switch (String(status ?? "")) {
    case "pending":
      return "needs_review"
    case "approved":
    case "pre_approved":
    case "closed":
      return "approved"
    case "denied":
      return "denied"
    case "cancelled":
      return "withdrawn"
    default:
      return "in_progress"
  }
}

/** One of the lender's own applications as Today's focus needs it (borrower named through the contact FK embed). */
export interface LenderFocusApplication {
  id: string
  status: string | null
  borrower: string | null
  /** the lender's OWN application page */
  applicationUrl: string | null
}

/** Ids of the priorities Today's focus carries for the lender's applications — replaced, never stacked, on every render. */
const LENDER_APPLICATION_PRIORITY_PREFIX = "lender-app-"

/** "Grace Abernathy; Theo Novak and 2 more" — up to three named borrowers, the rest counted; "" when none is named. */
const namedList = (names: ReadonlyArray<string | null>): string => {
  const named = names.filter((n): n is string => !!n)
  if (named.length === 0) return ""
  const shown = named.slice(0, 3).join("; ")
  const rest = names.length - Math.min(named.length, 3)
  return rest > 0 ? `${shown} and ${rest} more` : shown
}

/**
 * PURE — the lender's application priorities for Today's focus, counted through lenderApplicationStage: an application
 * nobody has reviewed is a decision waiting on the lender ("What needs your judgment"), and one waiting on documents is
 * stuck. The focus used to say "Quiet day — nothing … waiting on your decision" over a strip that said "Needs your
 * review 1 — Grace Abernathy" (wave 159 round QZ, lane TG): the brief never read the applications at all.
 */
function lenderApplicationPriorities(rows: readonly LenderFocusApplication[]): BriefPriority[] {
  const out: BriefPriority[] = []
  const review = rows.filter((r) => lenderApplicationStage(r.status) === "needs_review")
  if (review.length > 0) {
    const one = review.length === 1 ? review[0] : null
    out.push({
      id: `${LENDER_APPLICATION_PRIORITY_PREFIX}review`,
      lens: "needs_judgment",
      severity: "high",
      title: one ? (one.borrower ? `Review ${one.borrower}'s application` : "Review 1 loan application") : `Review ${review.length} loan applications`,
      body: one
        ? "It has not been reviewed yet — approve it, deny it or ask for documents."
        : `Not reviewed yet: ${namedList(review.map((r) => r.borrower)) || `${review.length} applications with no named borrower`}.`,
      ctas: [
        { label: "Review now", href: "/lender/approvals?filter=pending" },
        ...(one?.applicationUrl ? [{ label: "Open application", href: one.applicationUrl }] : []),
      ],
    })
  }
  const docs = rows.filter((r) => lenderApplicationStage(r.status) === "in_progress" && r.status === "docs_needed")
  if (docs.length > 0) {
    out.push({
      id: `${LENDER_APPLICATION_PRIORITY_PREFIX}docs`,
      lens: "stuck",
      severity: "medium",
      title: `${docs.length} application${docs.length === 1 ? " is" : "s are"} waiting on documents`,
      body: namedList(docs.map((r) => r.borrower)) || "The borrower has not sent what the file needs yet.",
      ctas: [{ label: "View documents", href: "/lender/documents?filter=needed" }],
    })
  }
  return out
}

const SEVERITY_RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 }

/**
 * PURE — Today's focus for the lender, with its applications read LIVE by the dashboard (the brief itself is cached for
 * the day, so an application that arrived after it was written would otherwise sit under a "quiet day"). Any application
 * priority the brief carried is replaced by the live ones; the most urgent item leads. When the brief had nothing else,
 * its quiet-day headline is replaced: a headline that says nothing waits on you cannot stand over an application that
 * does. A refused application read is said, never shown as a quiet day.
 */
export function withLenderApplicationFocus(
  brief: UserTypeBrief,
  read: { ok: true; rows: readonly LenderFocusApplication[] } | { ok: false; error: string },
): UserTypeBrief {
  const kept = brief.priorities.filter((p) => !p.id.startsWith(LENDER_APPLICATION_PRIORITY_PREFIX))
  if (!read.ok) {
    const unread = "Your loan applications could not be read just now, so this is not a quiet day — refresh in a moment."
    return { ...brief, priorities: kept, summary: kept.length === 0 ? unread : `${brief.summary} ${unread}` }
  }
  const live = lenderApplicationPriorities(read.rows)
  if (live.length === 0) return { ...brief, priorities: kept }
  const priorities = [...live, ...kept]
    .map((p, i) => ({ p, i }))
    .sort((a, b) => SEVERITY_RANK[a.p.severity] - SEVERITY_RANK[b.p.severity] || a.i - b.i)
    .map(({ p }) => p)
  if (kept.length > 0) return { ...brief, priorities }
  const review = read.rows.filter((r) => lenderApplicationStage(r.status) === "needs_review").length
  const docs = read.rows.filter((r) => r.status === "docs_needed").length
  const parts = [
    review > 0 ? `${review === 1 ? "A loan application is" : `${review} loan applications are`} waiting on your review` : null,
    docs > 0 ? `${docs === 1 ? "one application is" : `${docs} applications are`} waiting on the borrower's documents` : null,
  ].filter(Boolean)
  const summary = `${parts.join(", and ")}.`
  return { ...brief, priorities, summary: summary[0].toUpperCase() + summary.slice(1) }
}
