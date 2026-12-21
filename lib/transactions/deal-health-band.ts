/**
 * THE ONE READING OF A DEAL'S HEALTH SCORE (wave 159 round QZ, fix lane FQ1).
 *
 * The agent's home said "0 Deals at risk" in Today's focus while Deal Intelligence, two cards down, drew "157 Tidewater Drive ·
 * At Risk (67)": the count was the AI briefing's own list and the label was the health ring's private thresholds — two rules for
 * one word. Both now read the deal's health score through this band: the ring's label and colour
 * (app/components/shared/HealthScoreRing.tsx) and the agent brief's "Deals at risk" count
 * (lib/intelligence/user-type-briefs/index.ts). The bands are the ring's, unchanged: 70 and above healthy, 50–69 at risk, below
 * 50 critical. A deal with no score is UNKNOWN — never critical, never healthy, and never counted as at risk (fail closed: a
 * missing score is said, not guessed).
 */

export type DealHealthBand = "healthy" | "at_risk" | "critical" | "unknown"

export const DEAL_HEALTH_BAND_WORDS: Readonly<Record<DealHealthBand, string>> = {
  healthy: "Healthy",
  at_risk: "At Risk",
  critical: "Critical",
  unknown: "Unknown",
}

/** PURE — the band one score falls in. */
export function dealHealthBand(score: number | null | undefined): DealHealthBand {
  if (typeof score !== "number" || !Number.isFinite(score)) return "unknown"
  if (score >= 70) return "healthy"
  if (score >= 50) return "at_risk"
  return "critical"
}

/** PURE — whether a deal counts as "at risk" on any screen: at risk or critical. An unscored deal does not. */
export function dealNeedsAttention(score: number | null | undefined): boolean {
  const band = dealHealthBand(score)
  return band === "at_risk" || band === "critical"
}
