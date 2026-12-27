import { createServiceClient } from "@/lib/supabase/service"

// Readiness states are DERIVED from existing data, not stored
export type ReadinessState =
  | "ai_qualifying"           // AI ISA is still working
  | "ready_for_assignment"    // Qualified, no agent yet
  | "assigned_active"         // Has agent, activity is fresh
  | "stalled_no_response"     // Has agent but stale (7+ days)
  | "broker_review_required"  // Inconsistent state or flagged
  | "not_yet_qualified"       // No agent, and the assignment gate would refuse it
  | "rejected"                // Closed: the desk rejected it (isLeadRejected) until a reopen

export type ReadinessEvaluation = {
  state: ReadinessState
  explanation: string
  recommendedAction: string
  staleDays?: number
  lastActivityDate?: Date | null
  warnings: string[]
}

// THE ASSIGNMENT GATE decides who is "ready": the same predicate manualAssignLead and autoAssignLead refuse on. A score
// alone read "Ready to assign" on leads the AI ISA was still qualifying, which the gate refuses. It is asked through
// unassignedReadinessState (./readiness-labels.ts, wave 159 round QZ pass 11, lane YC), the ONE rule for a lead with no agent.
// MOVED to ./readiness-labels.ts (wave 159 round QZ, lane FR-C) so the Lead Desk's words and this rule read ONE number.
import { isLeadRejected } from "@/app/types/lead-management"
import { STALE_THRESHOLD_DAYS, unassignedReadinessState } from "./readiness-labels"

/**
 * Evaluates a lead's readiness state by analyzing existing fields.
 * Does NOT modify the lead or assign agents.
 * This is a pure derivation function for UI and decision support.
 */
export async function evaluateLeadReadiness(leadId: string): Promise<ReadinessEvaluation | null> {
  const supabase = createServiceClient()

  // Fetch lead with relevant fields
  const { data: lead, error } = await supabase
    .from("leads")
    .select("id, agent_id, status, lead_score, lead_stage, lifecycle_state, enrichment_status, enrichment_confidence, motivation_confidence, last_contacted_at, created_at")
    .eq("id", leadId)
    .single()

  if (error || !lead) {
    console.error("[v0] Lead readiness evaluation failed:", error)
    return null
  }

  // Fetch last meaningful activity. A LEAD's activities are filed as entity_type 'lead' / entity_id (activities.contact_id
  // FKs contacts(id), so matching a lead id there never found one). This evaluator's own audit rows are not activity.
  const { data: activities, error: activityError } = await supabase
    .from("activities")
    .select("created_at, activity_type")
    .eq("entity_type", "lead")
    .eq("entity_id", leadId)
    .neq("activity_type", "readiness_evaluation")
    .order("created_at", { ascending: false })
    .limit(1)

  // A refused read is not "nothing logged".
  if (activityError) {
    console.error("[v0] Lead readiness activity read refused:", activityError.message)
    return null
  }

  const lastActivity = activities?.[0]
  const lastActivityDate = lastActivity ? new Date(lastActivity.created_at) : null
  const now = new Date()

  // Calculate days since last contact or creation
  const referenceDate = lastActivityDate || new Date(lead.created_at)
  const staleDays = Math.floor((now.getTime() - referenceDate.getTime()) / (1000 * 60 * 60 * 24))

  const warnings: string[] = []

  // REJECTED (wave 159 QZ pass 11, lane YK): closed, whatever its stage or age says — never "ready", never "stalled".
  if (isLeadRejected(lead.status)) {
    return {
      state: "rejected",
      explanation: "This lead was rejected, so it is closed. Nothing is being sent to it and it cannot be assigned.",
      recommendedAction: "Reopen it on the Lead Desk if it should be worked again.",
      staleDays,
      lastActivityDate,
      warnings
    }
  }

  // NO AGENT YET (wave 159 round QZ pass 11, lane YC — OI-P10-3, "the Lead Desk counts what a desk seat can act on now"): the
  // readiness is what a desk seat can do with the lead NOW, and nothing else — unassignedReadinessState (./readiness-labels.ts),
  // the rule the Lead Desk's counts are the database spelling of (app/leads/lead-desk-view.tsx readLeadDeskStats).
  // TOMBSTONE: RULE 1 ("enrichment pending and a low score → AI qualifying") and RULE 4's no-agent arm ("no agent after 7+ days
  // → No activity 7+ days") stood here. Each let a row's label disagree with the desk: a long-term-nurture lead read "AI
  // qualifying" beside an ISA Working tile that does not count it, and six consented leads with nothing logged for a week read
  // "No activity 7+ days" while the assign button (the same gate) would take them and the Marked stale tile read 0. Their facts
  // are kept, as WARNINGS on the evaluation (the /leads/[leadId] panel lists them).
  if (!lead.agent_id) {
    const state = unassignedReadinessState(lead.lead_stage, lead.lifecycle_state)
    if (lead.enrichment_status === "pending" || lead.enrichment_status === "in_progress") {
      warnings.push(`Enrichment is ${lead.enrichment_status === "pending" ? "still pending" : "in progress"}`)
    }
    const quiet = staleDays >= STALE_THRESHOLD_DAYS
    if (quiet) warnings.push(`Nothing logged on this lead for ${staleDays} days`)
    if (state === "ready_for_assignment") {
      return {
        state,
        explanation: "This lead passes the assignment rule (qualified, or a positive reply) and has no agent yet.",
        recommendedAction: quiet
          ? `Assign an agent now: nothing has been logged on this lead for ${STALE_THRESHOLD_DAYS}+ days.`
          : "Assign an agent to begin human follow-up.",
        staleDays,
        lastActivityDate,
        warnings
      }
    }
    return {
      state,
      explanation: state === "ai_qualifying"
        ? "The AI ISA is still qualifying this lead, so it cannot be assigned yet."
        : "This lead is not qualified and has given no positive reply, so it cannot be assigned yet.",
      recommendedAction: "Wait for qualification or a positive reply before assigning.",
      staleDays,
      lastActivityDate,
      warnings
    }
  }

  // RULE 3: Assigned and active
  // Has agent, activity is recent
  if (lead.agent_id && staleDays < STALE_THRESHOLD_DAYS) {
    return {
      state: "assigned_active",
      explanation: `Lead is assigned to an agent and has recent activity (${staleDays} days ago).`,
      recommendedAction: "Agent is actively working this lead. No intervention needed.",
      staleDays,
      lastActivityDate,
      warnings
    }
  }

  // RULE 4: Stalled - no response
  // Has an agent, but nothing logged for STALE_THRESHOLD_DAYS (a lead with no agent returned above: its age is a warning).
  if (staleDays >= STALE_THRESHOLD_DAYS) {
    warnings.push("Agent has not followed up in 7+ days")
    return {
      state: "stalled_no_response",
      explanation: `Lead was assigned to an agent but has been inactive for ${staleDays} days. Last activity: ${lastActivityDate?.toLocaleDateString() || "unknown"}.`,
      recommendedAction: "Escalate to broker for review. Agent may need support or lead may need reassignment.",
      staleDays,
      lastActivityDate,
      warnings
    }
  }

  // RULE 5: Broker review required (catch-all)
  // Inconsistent state, low confidence, or edge case
  if (
    (lead.enrichment_confidence !== null && lead.enrichment_confidence < 0.5) ||
    (lead.motivation_confidence !== null && lead.motivation_confidence < 0.5)
  ) {
    warnings.push("Low confidence scores detected")
  }

  return {
    state: "broker_review_required",
    explanation: `Lead does not fit standard patterns. Enrichment confidence: ${lead.enrichment_confidence}, motivation confidence: ${lead.motivation_confidence}. Manual review recommended.`,
    recommendedAction: "Broker should review this lead's data quality and qualification status.",
    staleDays,
    lastActivityDate,
    warnings
  }
}

/**
 * Generates a detailed human-readable summary for UI display
 */
export function generateHandoffContext(evaluation: ReadinessEvaluation): string {
  const lines: string[] = []

  lines.push(`**Status:** ${evaluation.state.replace(/_/g, " ").toUpperCase()}`)
  lines.push(`**Explanation:** ${evaluation.explanation}`)
  lines.push(`**Recommended Action:** ${evaluation.recommendedAction}`)

  if (evaluation.staleDays !== undefined) {
    lines.push(`**Days Since Last Activity:** ${evaluation.staleDays}`)
  }

  if (evaluation.lastActivityDate) {
    lines.push(`**Last Activity Date:** ${evaluation.lastActivityDate.toLocaleDateString()}`)
  }

  if (evaluation.warnings.length > 0) {
    lines.push(`**Warnings:**`)
    evaluation.warnings.forEach(w => lines.push(`  - ${w}`))
  }

  return lines.join("\n")
}
