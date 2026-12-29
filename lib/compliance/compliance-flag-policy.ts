// ─── COMPLIANCE-FLAG SLA POLICY (Compliance Officer reaper) ──────────────────
// Pure, import-free policy for the Compliance Officer's "a raised flag sat
// unreviewed" failure: a compliance_flags row in the 'flagged' state (detected by
// the Fair-Housing / consent / content gates but never reviewed) that has aged
// past a SEVERITY-WEIGHTED SLA. Fair-Housing and consent issues are the highest-
// stakes thing the OS can drop on the floor, so the net must guarantee a human
// looks. Pure → unit-testable (scripts/compliance-flag-reaper-simulator.ts).

// compliance_flags.status CHECK = flagged | reviewed | resolved | overridden.
// Only 'flagged' is genuinely stuck — nobody has looked yet. 'reviewed' means a
// human is on it; resolved/overridden are terminal.
const UNREVIEWED_STATUS = "flagged"

// Hours a flag may sit unreviewed before escalation, by severity. Higher stakes →
// shorter fuse. Unknown severity defaults to the 'medium' fuse (never ignored).
export const COMPLIANCE_SLA_HOURS: Record<string, number> = {
  critical: 4,
  blocker: 4,
  high: 12,
  medium: 48,
  warning: 48,
  low: 120,
}
export const DEFAULT_COMPLIANCE_SLA_HOURS = 48

export type ComplianceFlagAction = "keep" | "escalate"

export interface ComplianceFlagInput {
  status: string | null | undefined
  severity: string | null | undefined
  /** detected_at (preferred) or created_at. */
  detectedAt: string | null | undefined
  /** Caller passes "now" so the policy stays deterministic/testable. */
  now: Date
}

export function slaHoursForSeverity(severity: string | null | undefined): number {
  const s = (severity ?? "").toLowerCase().trim()
  return COMPLIANCE_SLA_HOURS[s] ?? DEFAULT_COMPLIANCE_SLA_HOURS
}

export function classifyStuckComplianceFlag(input: ComplianceFlagInput): ComplianceFlagAction {
  const status = (input.status ?? "").toLowerCase().trim()
  if (status !== UNREVIEWED_STATUS) return "keep" // reviewed / resolved / overridden → handled
  if (!input.detectedAt) return "keep"

  const detected = Date.parse(input.detectedAt)
  if (Number.isNaN(detected)) return "keep"

  const ageHours = (input.now.getTime() - detected) / (60 * 60 * 1000)
  return ageHours >= slaHoursForSeverity(input.severity) ? "escalate" : "keep"
}

// ─── REVIEW COVERAGE — folded from lib/compliance/review-coverage.ts, wave 159 round QZ: one module per domain / import cap ─────
// TOMBSTONE: lib/compliance/review-coverage.ts is gone. Its whole body (the header below, ReviewWindowCounts,
// complianceWindowReviewed, NOTHING_REVIEWED_SENTENCE) moved here unchanged — the same domain as the policy above: whether a
// raised flag, or anything at all, was reviewed. Its one reader, app/dashboard/compliance/page.tsx, imports it from this file.
/**
 * WHETHER ANYTHING WAS REVIEWED IN THE COMPLIANCE WINDOW (wave 159 round QZ, lane FQ5).
 *
 * The compliance home said "Not measured — Nothing checked yet this month" in its banner and, on the same screen, scored the
 * brokerage a green "100 out of 100 · Low Risk", called its radar "Stable" and offered to Export a report whose rate was "Not
 * measured". Every one of those greens was computed from ZERO inputs: no communication reviewed, no conversation analyzed, no
 * flag raised, nothing pending. That is "nobody checked" rendered as "checked and fine" (CLAUDE.md §4, fail closed).
 *
 * One rule decides it for every surface on the page, so the banner, the score card, the radar and the report cannot disagree:
 * the window was REVIEWED when at least one of the score's inputs holds a record. A raised flag or a piece of content waiting
 * for approval is evidence that checking happened (and found something), so either makes the window measured; zero of
 * everything is not a clean bill of health, it is an unmeasured month.
 *
 * PURE — no I/O. The page passes the counts it already read.
 */
export interface ReviewWindowCounts {
  /** Communications the monthly report reviewed in the window (generateComplianceReport.totalCommunications). */
  communicationsReviewed: number
  /** Conversations with a health score in the window (calculateComplianceRiskScore.commMeasuredCount). */
  conversationsAnalyzed: number
  /** Compliance flags raised in the window (calculateComplianceRiskScore.violationsCount). */
  flagsRaised: number
  /** Content waiting for a compliance decision (calculateComplianceRiskScore.unapprovedContentCount). */
  contentPending: number
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0)

export function complianceWindowReviewed(c: ReviewWindowCounts): boolean {
  return n(c.communicationsReviewed) + n(c.conversationsAnalyzed) + n(c.flagsRaised) + n(c.contentPending) > 0
}

/** The sentence every unmeasured surface uses, so the page says it one way. */
export const NOTHING_REVIEWED_SENTENCE = "Not scored — nothing was reviewed in the last 30 days."
