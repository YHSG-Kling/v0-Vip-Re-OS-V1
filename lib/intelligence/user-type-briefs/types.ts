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
    { label: "Due 7d", value: c.dueSoon },
    { label: "Overdue", value: c.overdue, href: "/vendor/jobs?filter=overdue" },
  ]
}
