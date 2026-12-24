// lib/gamification/tiers.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE ONE POINTS-TIER LADDER.
//
// There were four copies of it and they did not agree. Three sites carried
// 500 / 2500 / 10000 / 25000 — app/actions/gamification.getAgentPointsAndTier,
// app/actions/admin/agent-360.tierFor and /dashboard/intelligence's own
// getTierFromPoints — and app/dashboard/motivation/motivation-client.tsx carried
// 0 / 1000 / 5000 / 15000. The Motivation page therefore printed a DIFFERENT tier
// in its header than the server had just computed for the same agent: at 3,000
// points the server said Silver and the page said Silver-going-on-Gold at 5,000,
// while at 1,200 the server said Bronze and the page said Silver.
//
// The server-authored ladder wins (3 sites of 4, and it is the one the badge
// catalog is seeded against).
//
// CASING IS SETTLED TOO, and not by taste: `gamification_badges.badge_tier` carries
// a live CHECK constraint admitting exactly bronze | silver | gold | platinum |
// diamond. The database already had a casing, so the canonical id is LOWERCASE and
// display capitalisation is a rendering concern (TIER_LABEL). The three sites that
// returned "Platinum" / "none" / "Rookie" were each inventing a fifth spelling.
//
// NOT THE CAREER LADDER. lib/recruiting/career-tier.ts is a separate, production-
// driven ladder over agents.career_tier (rookie/…); it measures deals closed, not
// engagement points. The two are different facts and neither is a copy of the other.

export const POINTS_TIERS = ["unranked", "bronze", "silver", "gold", "platinum", "diamond"] as const
export type PointsTier = (typeof POINTS_TIERS)[number]

/** Descending, so the first match wins. `diamond` is broker-conferred — no threshold. */
export const TIER_LADDER: ReadonlyArray<{ tier: PointsTier; minPoints: number }> = [
  { tier: "platinum", minPoints: 25000 },
  { tier: "gold", minPoints: 10000 },
  { tier: "silver", minPoints: 2500 },
  { tier: "bronze", minPoints: 500 },
  { tier: "unranked", minPoints: 0 },
]

export const TIER_LABEL: Record<PointsTier, string> = {
  unranked: "Unranked",
  bronze: "Bronze",
  silver: "Silver",
  gold: "Gold",
  platinum: "Platinum",
  diamond: "Diamond",
}

export function tierForPoints(points: number): PointsTier {
  const p = Number.isFinite(points) ? points : 0
  return (TIER_LADDER.find((t) => p >= t.minPoints) ?? TIER_LADDER[TIER_LADDER.length - 1]).tier
}

export function tierLabelForPoints(points: number): string {
  return TIER_LABEL[tierForPoints(points)]
}

/**
 * THE TIER CHIP — a tier label worth a badge, or null below the first rung (wave 159 round QZ, lane SA). "Unranked" is the
 * ladder's floor, not a standing, and as a chip it read as a verdict beside a real rank: "#2 this month · 170 pts" beside
 * "Unranked" (the Academy), and the month's #1 agent tagged "Unranked" (Intelligence). Every tier badge asks this first, so
 * the floor renders as no chip — and the distance to the first rung (nextTierForPoints) is the standing where the page has room.
 */
export function tierChipLabel(label: string | null | undefined): string | null {
  const l = typeof label === "string" ? label.trim() : ""
  return l === "" || l === TIER_LABEL.unranked ? null : l
}

/**
 * The next rung and the distance to it. Null at the top of the THRESHOLD ladder —
 * diamond is conferred by a broker, not earned by a count, so there is no honest
 * "points to Diamond" number to print.
 */
export function nextTierForPoints(
  points: number,
): { tier: PointsTier; label: string; threshold: number; pointsToGo: number } | null {
  const p = Number.isFinite(points) ? points : 0
  const ascending = [...TIER_LADDER].reverse()
  const next = ascending.find((t) => t.minPoints > p)
  if (!next) return null
  return { tier: next.tier, label: TIER_LABEL[next.tier], threshold: next.minPoints, pointsToGo: next.minPoints - p }
}

/**
 * PURE: a roster's tier distribution as one manager-brief line, highest rung first —
 * "2 Gold · 3 Silver · 1 Bronze". Unranked agents are counted only when nobody
 * has reached a rung (so a brand-new team reads "4 Unranked", not ""). The broker
 * and team-lead briefs read this (wave 103, lane 103C); the ladder is the ONE above.
 * @proofSeam PURE — the proof asserts ordering and the unranked rule directly.
 */
export function tierDistributionLine(pointsByAgent: ReadonlyArray<number | null | undefined>): string {
  const counts = new Map<PointsTier, number>()
  for (const p of pointsByAgent) {
    const t = tierForPoints(Number(p) || 0)
    counts.set(t, (counts.get(t) ?? 0) + 1)
  }
  const ranked = TIER_LADDER.filter((t) => t.tier !== "unranked" && (counts.get(t.tier) ?? 0) > 0)
    .map((t) => `${counts.get(t.tier)} ${TIER_LABEL[t.tier]}`)
  if (ranked.length > 0) return ranked.join(" · ")
  const unranked = counts.get("unranked") ?? 0
  return unranked > 0 ? `${unranked} ${TIER_LABEL.unranked}` : "—"
}

/** 0-100 progress from the tier the agent is on to the next rung; 100 at the top. */
export function tierProgressPercent(points: number): number {
  const p = Number.isFinite(points) ? points : 0
  const next = nextTierForPoints(p)
  if (!next) return 100
  const current = TIER_LADDER.find((t) => p >= t.minPoints)?.minPoints ?? 0
  const span = next.threshold - current
  if (span <= 0) return 100
  return Math.max(0, Math.min(100, Math.round(((p - current) / span) * 100)))
}
