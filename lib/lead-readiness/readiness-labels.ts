// lib/lead-readiness/readiness-labels.ts
// ─────────────────────────────────────────────────────────────────────────────
// PURE (no client, no env) — safe in a "use client" screen. THE words a person reads for a lead's readiness state
// (lib/lead-readiness/readiness-evaluator.ts derives the state), and the one stale threshold the evaluator measures with.
//
// Wave 159 round QZ (lane FR-C): the Lead Desk printed the raw key with underscores replaced — "stalled no response" — on every
// row, beside a Stale tile reading 0. Stale is a lead STAGE (leads.lead_stage = 'stale', counted by the tile); this readiness
// state is "nothing logged on the lead for STALE_THRESHOLD_DAYS days", a different fact. The words now say that fact, so the
// two cannot be read as one.

import type { ReadinessState } from "./readiness-evaluator"

/** Days without a logged activity after which a lead's readiness is `stalled_no_response`. */
export const STALE_THRESHOLD_DAYS = 7

const READINESS_LABELS: Record<ReadinessState, string> = {
  ai_qualifying: "AI qualifying",
  ready_for_assignment: "Ready to assign",
  assigned_active: "Being worked",
  stalled_no_response: `No activity ${STALE_THRESHOLD_DAYS}+ days`,
  broker_review_required: "Broker review",
  not_yet_qualified: "Not qualified yet",
}

/** PURE — the readable label for a readiness state; an unknown key is shown as words, never with underscores. */
export function readinessLabel(state: string | null | undefined): string {
  if (!state) return ""
  return (READINESS_LABELS as Record<string, string>)[state] ?? state.replace(/_/g, " ")
}
