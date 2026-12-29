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
// THE assignment gate (pure, client-safe: the assignment-rules page imports it too).
import { evaluateAssignmentEligibility } from "@/lib/lead-assignment/rule-matcher"

/** Days without a logged activity after which a lead's readiness is `stalled_no_response`. */
export const STALE_THRESHOLD_DAYS = 7

const READINESS_LABELS: Record<ReadinessState, string> = {
  ai_qualifying: "AI qualifying",
  ready_for_assignment: "Ready to assign",
  assigned_active: "Being worked",
  stalled_no_response: `No activity ${STALE_THRESHOLD_DAYS}+ days`,
  broker_review_required: "Broker review",
  not_yet_qualified: "Not qualified yet",
  rejected: "Rejected",
}

/** PURE — the readable label for a readiness state; an unknown key is shown as words, never with underscores. */
export function readinessLabel(state: string | null | undefined): string {
  if (!state) return ""
  return (READINESS_LABELS as Record<string, string>)[state] ?? state.replace(/_/g, " ")
}

/** PURE — the same label as words inside a sentence: "ready to assign", "AI qualifying", "not qualified yet". */
export function readinessPhrase(state: string | null | undefined): string {
  const label = readinessLabel(state)
  return /^[A-Z]{2}/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1)
}

/** The three readiness states a lead with NO agent can be in — what a desk seat can do with it now. */
type UnassignedReadinessState = Extract<ReadinessState, "ready_for_assignment" | "ai_qualifying" | "not_yet_qualified">

/**
 * PURE — THE READINESS OF A LEAD WITH NO AGENT (wave 159 round QZ pass 11, lane YC; OI-P10-3, the integrator's ruling under the
 * owner's delegation: "the Lead Desk counts what a desk seat can act on now").
 *   · "Ready to assign" — the assignment gate takes it now (evaluateAssignmentEligibility, the one gate manualAssignLead and
 *     autoAssignLead refuse on: qualified, OR a positive-intent lifecycle_state).
 *   · "AI qualifying" — the gate refuses it and the ISA is working it (lifecycle_state 'isa_qualifying', the column the ISA
 *     Working tile counts).
 *   · "Not qualified yet" — the gate refuses it and the ISA is not working it.
 * Nothing else moves it: not its age (nothing logged for a week is a WARNING on the evaluation, not a state — a lead nobody may
 * assign yet is no assigner's lapse), not its score, not its enrichment. The Lead Desk's counts (app/leads/lead-desk-view.tsx
 * readLeadDeskStats) are the database spelling of exactly this rule, so a row's label and the desk's numbers cannot disagree.
 */
export function unassignedReadinessState(
  leadStage: string | null | undefined,
  lifecycleState: string | null | undefined,
): UnassignedReadinessState {
  if (evaluateAssignmentEligibility(leadStage, lifecycleState).ok) return "ready_for_assignment"
  return lifecycleState === "isa_qualifying" ? "ai_qualifying" : "not_yet_qualified"
}
