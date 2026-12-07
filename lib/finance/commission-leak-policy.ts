// ─── COMMISSION-LEAK POLICY (Finance Manager reaper) ─────────────────────────
// Pure, import-free policy for the money-leak failure: a deal that CLOSED but has
// no commission recorded. The commission engine (lib/commission) is triggered on
// close, but stage-progression deliberately does NOT block the close if the calc
// fails (so the deal can close even when commission persistence errored) — leaving
// a closed transaction with no row in the canonical `commissions` table. That's
// real revenue the brokerage may never reconcile. This policy decides when a
// commission-less closed deal is past the reconciliation grace and must escalate.
//
// Pure → unit-testable (scripts/commission-leak-reaper-simulator.ts).
//
// Also the ONE reading of "the commission recorded on this deal" for revenue reports
// (recordedCommission + closedWithoutCommissionNote below), so a report and the leak
// reaper agree on what an unrecorded commission is. Proof: scripts/wave159-c-guard.ts.

// The commission calc runs synchronously on close; a couple of days of slack
// covers manual reconciliation before we flag a genuine miss.
export const COMMISSION_LEAK_GRACE_DAYS = 2

export type CommissionLeakAction = "keep" | "escalate"

export interface CommissionLeakInput {
  /** transactions.status — only a CLOSED deal can leak commission. */
  status: string | null | undefined
  /** transactions.close_date. */
  closeDate: string | null | undefined
  /** Whether a canonical `commissions` row exists for this transaction. */
  hasCommissionRow: boolean
  /** Caller passes "now" so the policy stays deterministic/testable. */
  now: Date
}

/**
 * THE COMMISSION RECORDED ON THIS DEAL, for every report that adds revenue up (owner ruling: no
 * figure nobody entered). `transactions.commission_amount` is numeric DEFAULT 0, so 0 is "nothing
 * was recorded", not "a $0 commission". Returns the recorded amount when it is a positive finite
 * number, else null. It NEVER derives a figure from the price: a closed deal with nothing recorded
 * contributes 0 to revenue and is COUNTED by the caller, which shows that count in words
 * (closedWithoutCommissionNote) so the total is never silently low.
 * TOMBSTONE: five report folds priced the missing commission as purchase_price × 0.03 —
 * app/actions/source-analytics.ts (getSourcePerformance, and getSourceDrilldown's timeline and agent
 * rows) and lib/kernel/reporting.ts (generateSourcePerformanceReport,
 * generateTransactionPipelineReport). All five now read this.
 */
export function recordedCommission(amount: unknown): number | null {
  const n = typeof amount === "string" && amount.trim() !== "" ? Number(amount) : amount
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null
}

/**
 * The words a report shows beside a money figure when deals in it have no commission recorded.
 * "closed" (default) sits beside a revenue total; "open" beside a forecast of deals not yet closed.
 * Null when there are none (nothing to say). One wording for every surface.
 */
export function closedWithoutCommissionNote(count: unknown, deals: "closed" | "open" = "closed"): string | null {
  const n = typeof count === "number" && Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
  if (n === 0) return null
  const total = deals === "open" ? "forecast" : "revenue"
  return n === 1
    ? `1 ${deals} deal has no commission recorded, so it is not counted in this ${total}.`
    : `${n} ${deals} deals have no commission recorded, so they are not counted in this ${total}.`
}

export function classifyCommissionLeak(input: CommissionLeakInput): CommissionLeakAction {
  const status = (input.status ?? "").toLowerCase().trim()
  if (status !== "closed") return "keep" // only closed deals owe a commission record
  if (input.hasCommissionRow) return "keep" // commission was recorded — no leak
  if (!input.closeDate) return "keep" // closed but no date → can't age it; don't guess

  const closed = Date.parse(input.closeDate)
  if (Number.isNaN(closed)) return "keep"

  const graceMs = COMMISSION_LEAK_GRACE_DAYS * 24 * 60 * 60 * 1000
  return input.now.getTime() - closed > graceMs ? "escalate" : "keep"
}
