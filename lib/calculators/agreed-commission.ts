// lib/calculators/agreed-commission.ts
// THE ONE "which listing commission may a net sheet use" reader (wave 157, lane 157R.1, owner ruling D02). Moved verbatim out of
// lib/calculators/artifact.ts (which re-exports it) so the offer / presentation net sheets reach it without the lead-magnet graph.
// A term ON FILE → its rate; nothing configured (a successful, EMPTY read) → null; any other failure — a REFUSED read included,
// which the resolver reports as "could not be read" (CLAUDE.md §3) — is re-thrown and the caller refuses.

import type { AgreedCommission } from "./engine"

/** PURE. The brokerage's default structure → the agreed listing commission the engine prices with (one mapping, two callers). */
export function agreedCommissionFromStructure(s: { grossRateDecimal: number }): AgreedCommission { const pct = Math.round(s.grossRateDecimal * 100 * 10_000) / 10_000; return { listingRatePct: pct, flatAmount: null, label: `${pct}% — the brokerage's default commission structure` } }

/** The two refusals lib/brokerage/get-default-commission-structure.ts throws when NOTHING is configured (its own messages). */
const NO_TERM_ON_FILE = /^\[commission-resolver\] No (default commission structure found|commission rate configured)/

/** The brokerage's verified listing commission, or null when none is ON FILE. Any other failure is re-thrown. */
export async function agreedCommissionOnFile(
  brokerageId: string,
  read?: (brokerageId: string) => Promise<{ grossRateDecimal: number }>,
): Promise<AgreedCommission | null> {
  const reader = read ?? (await import("@/lib/brokerage/get-default-commission-structure")).getDefaultCommissionStructure
  try { return agreedCommissionFromStructure(await reader(brokerageId)) } catch (e) {
    if (NO_TERM_ON_FILE.test((e as Error)?.message ?? "")) return null
    throw e
  }
}
