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
