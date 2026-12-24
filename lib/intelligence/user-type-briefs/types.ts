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
