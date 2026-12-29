"use server"

import { createClient } from "@/lib/supabase/server"
import { bookedGenerateObject } from "@/lib/ai/generate"
import { z } from "zod"
import { isValidUUID } from "@/lib/validations"
import { requireCaller, requireStaffCallerTenant } from "@/lib/auth/require-caller"
import { handleError } from "@/lib/errors"
import { revalidatePath } from "next/cache"
import { AGENT_GOAL_TYPES, isAgentGoalType, type AgentGoalType } from "@/lib/goals/goal-types"

// Wave 98 (98C): every model call in this file is BOOKED to the SESSION tenant (lib/ai/generate.ts::bookedGenerateObject).
const generateObject = bookedGenerateObject("ai_agent_goals")

/**
 * Tenant comes from the SESSION (CLAUDE.md §4). Every export here takes `brokerageId` from its caller;
 * wave 98 found none checked it (the IDOR shape). The parameter is now only accepted when it IS the
 * caller's own brokerage — a mismatch, no session or no brokerage refuses (fail closed).
 */
async function refuseForeignTenant(brokerageId: string): Promise<string | null> {
  const caller = await requireStaffCallerTenant(brokerageId)
  return caller.ok ? null : caller.error
}

/**
 * AI Agent Goals System
 * Goal setting, progress tracking, and AI-coached recommendations.
 * Uses the agent_goals table: id, agent_id, brokerage_id, year, goal_type,
 * target_value, current_value, notes, created_at, updated_at.
 */

// ============================================================================
// GET AGENT GOALS
// ============================================================================

export async function getAgentGoals(params: {
  agentId:    string
  brokerageId: string
  year?:      number
}) {
  if (!isValidUUID(params.agentId) || !isValidUUID(params.brokerageId)) {
    return { success: false, error: "Invalid IDs" }
  }
  const tenantRefusal = await refuseForeignTenant(params.brokerageId)
  if (tenantRefusal) return { success: false, error: tenantRefusal }

  const supabase  = await createClient()
  const year      = params.year ?? new Date().getFullYear()

  try {
    const { data, error } = await supabase
      .from("agent_goals")
      .select("*")
      .eq("agent_id",     params.agentId)
      .eq("brokerage_id", params.brokerageId)
      .eq("year",         year)
      .order("goal_type", { ascending: true })

    if (error) throw error

    return { success: true, data: data ?? [] }
  } catch (error) {
    return handleError(error, "getAgentGoals")
  }
}

// ============================================================================
// UPSERT GOAL
// ============================================================================

export async function upsertAgentGoal(params: {
  agentId:      string
  brokerageId:  string
  goalType:     string
  targetValue:  number
  year?:        number
  notes?:       string
}) {
  if (!isValidUUID(params.agentId) || !isValidUUID(params.brokerageId)) {
    return { success: false, error: "Invalid IDs" }
  }
  // The same session-tenant rule as refuseForeignTenant, keeping the caller (the mission's created_by).
  const caller = await requireStaffCallerTenant(params.brokerageId)
  if (!caller.ok) return { success: false, error: caller.error }

  // GATE THE VOCABULARY BEFORE THE WRITE. goalType was typed `string` and passed
  // straight through, so a caller — including the shipped goals page — could send
  // a value agent_goals_goal_type_check refuses, turning a saved goal into a
  // 23514 nobody surfaced. Refusing here names the problem instead.
  if (!isAgentGoalType(params.goalType)) {
    return {
      success: false,
      error: `Unknown goal type "${params.goalType}". Valid types: ${AGENT_GOAL_TYPES.join(", ")}`,
    }
  }

  const supabase = await createClient()
  const year     = params.year ?? new Date().getFullYear()

  try {
    // Check if the goal already exists so we can preserve current_value on updates
    const { data: existing } = await supabase
      .from("agent_goals")
      .select("id, current_value")
      .eq("agent_id",     params.agentId)
      .eq("brokerage_id", params.brokerageId)
      .eq("year",         year)
      .eq("goal_type",    params.goalType)
      .maybeSingle()

    const { data, error } = await supabase
      .from("agent_goals")
      .upsert(
        {
          agent_id:     params.agentId,
          brokerage_id: params.brokerageId,
          year,
          goal_type:    params.goalType,
          target_value: params.targetValue,
          // Preserve existing progress; only default to 0 for brand-new goals
          current_value: existing?.current_value ?? 0,
          notes:         params.notes ?? null,
          updated_at:    new Date().toISOString(),
        },
        { onConflict: "agent_id,year,goal_type" }
      )
      .select()
      .single()

    if (error) throw error

    // WAVE 104 (lane 104D): a NEW goal is the OBJECTIVE of a mission the OS owns from here on
    // (lib/kernel/missions.ts; m710 agent_goals.mission_id). Tenant = the session's (checked
    // above); owner manager = the recruiting manager (TABLE_MANAGER agent_goals); the success
    // criterion is the goal itself, measured by syncGoalCurrentValues. Best-effort: a refused
    // mission never un-saves the goal, and the refusal is logged.
    if (!existing && data?.id) {
      try {
        const { createMission } = await import("@/lib/kernel/missions")
        const { createServiceClient } = await import("@/lib/supabase/service")
        const svc = createServiceClient()
        const m = await createMission({
          brokerageId: params.brokerageId,
          objective: `${year} goal: ${params.goalType} → ${params.targetValue}`,
          missionType: "agent_goal", ownerManager: "recruiting_manager", participatingManagers: ["ai_isa", "campaign_orchestrator"],
          subject: { type: "agent_goal", id: data.id as string }, priority: "normal",
          successCriteria: [{ metric: params.goalType, op: ">=", target: params.targetValue }],
          deadline: new Date(Date.UTC(year, 11, 31, 23, 59, 59)).toISOString(),
          createdBy: caller.userId,
          initialState: "ACTIVE",
        }, svc as any)
        if (!m.ok) console.error(`[ai-agent-goals] mission NOT created for goal ${data.id}: ${m.reason}`)
        else {
          const { error: linkErr } = await svc.from("agent_goals").update({ mission_id: m.mission.id }).eq("id", data.id).eq("brokerage_id", params.brokerageId).select("id")
          if (linkErr) console.error(`[ai-agent-goals] goal ${data.id} NOT linked to mission ${m.mission.id}: ${linkErr.message}`)
        }
      } catch (e) { console.error(`[ai-agent-goals] mission wiring failed: ${e instanceof Error ? e.message : String(e)}`) }
    }

    revalidatePath("/dashboard")
    return { success: true, data }
  } catch (error) {
    return handleError(error, "upsertAgentGoal")
  }
}

// ============================================================================
// UPDATE GOAL PROGRESS
// ============================================================================

export async function updateGoalProgress(params: {
  goalId:       string
  agentId:      string
  currentValue: number
}) {
  if (!isValidUUID(params.goalId) || !isValidUUID(params.agentId)) {
    return { success: false, error: "Invalid IDs" }
  }
  const caller = await requireCaller()
  if (!caller.ok) return { success: false, error: caller.error }

  const supabase = await createClient()

  try {
    const { data, error } = await supabase
      .from("agent_goals")
      .update({
        current_value: params.currentValue,
        updated_at:    new Date().toISOString(),
      })
      .eq("id",       params.goalId)
      .eq("agent_id", params.agentId)
      .eq("brokerage_id", caller.brokerageId)
      .select()
      .single()

    if (error) throw error

    // Lane 104F: a hand-updated goal is measured progress for its mission too (reaching the target completes it).
    await recordGoalMissionProgress(caller.brokerageId, [data as { id: string; goal_type: string; current_value: number | null; mission_id: string | null }])

    revalidatePath("/dashboard")
    // MERGED from the retired duplicate (app/actions/agents.ts, wave 144I): the broker's Agent 360 view
    // (app/actions/admin/agent-360.ts reads agent_goals) lives under /dashboard/admin/users/[userId] —
    // revalidate the whole subtree so it shows the new progress.
    revalidatePath("/dashboard/admin/users", "layout")
    return { success: true, data }
  } catch (error) {
    return handleError(error, "updateGoalProgress")
  }
}

/**
 * The goal → mission progress wire (lane 104F; NOT an export — this is a "use server" file, every
 * export is a public door). For each goal linked to a mission (m710 agent_goals.mission_id), record
 * `{ [goal_type]: current_value }` on the mission through lib/kernel/missions.ts recordMissionProgress,
 * which COMPLETES the mission when its criterion (goal_type >= target, written by upsertAgentGoal) is
 * met. brokerageId is the SESSION's (both callers verified it). Best-effort: a refusal is logged.
 */
async function recordGoalMissionProgress(
  brokerageId: string,
  goals: Array<{ id: string; goal_type: string; current_value: number | null; mission_id: string | null }>,
): Promise<void> {
  const linked = goals.filter((g) => g.mission_id && typeof g.current_value === "number")
  if (linked.length === 0) return
  try {
    const { recordMissionProgress } = await import("@/lib/kernel/missions")
    const { createServiceClient } = await import("@/lib/supabase/service")
    const svc = createServiceClient()
    for (const g of linked) {
      const r = await recordMissionProgress({ brokerageId, missionId: g.mission_id as string, progress: { [g.goal_type]: Number(g.current_value) }, actor: { type: "system", id: "agent_goals_sync" } }, svc as any)
      if (!r.ok && !r.reason.startsWith("terminal:")) console.error(`[ai-agent-goals] mission ${g.mission_id} progress NOT recorded for goal ${g.id}: ${r.reason}`)
    }
  } catch (e) { console.error(`[ai-agent-goals] mission progress wiring failed: ${e instanceof Error ? e.message : String(e)}`) }
}

// ============================================================================
// AI GOAL SETTING RECOMMENDATIONS
// ============================================================================

export async function aiRecommendGoals(params: {
  agentId:     string
  brokerageId: string
  year?:       number
}) {
  if (!isValidUUID(params.agentId) || !isValidUUID(params.brokerageId)) {
    return { success: false, error: "Invalid IDs" }
  }
  const tenantRefusal = await refuseForeignTenant(params.brokerageId)
  if (tenantRefusal) return { success: false, error: tenantRefusal }

  const supabase = await createClient()
  const year     = params.year ?? new Date().getFullYear()

  try {
    // Pull prior year performance
    const { data: priorGoals } = await supabase
      .from("agent_goals")
      .select("goal_type, target_value, current_value")
      .eq("agent_id",     params.agentId)
      .eq("brokerage_id", params.brokerageId)
      .eq("year",         year - 1)

    const { data: earningsRow } = await supabase
      .from("agent_earnings")
      .select("gross_commission, transaction_count, cap_status, period_label")
      .eq("agent_id",     params.agentId)
      .eq("brokerage_id", params.brokerageId)
      .order("computed_at", { ascending: false })
      .limit(1)
      .maybeSingle()

    const { data: agent } = await supabase
      .from("agents")
      .select("years_experience, ytd_transactions, ytd_gci")
      .eq("id", params.agentId)
      .maybeSingle()

    // ACTIVE LISTINGS, COUNTED FROM THE ROWS (wave 159 round QZ, integrator): this read agents.listings_active, which nothing
    // writes (live 2026-12-24: 0 of 5 rows set; only the privileged-column trigger names it), so the model was always told
    // "0". Same predicate as the agent's public page (app/p/[agentSlug]/page.tsx): status active, not archived. A refused
    // count is "Unknown", never 0.
    const { count: activeListingCount, error: activeListingError } = await supabase
      .from("listings")
      .select("id", { count: "exact", head: true })
      .eq("agent_id", params.agentId)
      .eq("brokerage_id", params.brokerageId)
      .eq("status", "active")
      .is("deleted_at", null)
    if (activeListingError) console.warn("[ai-agent-goals] active listings not counted:", activeListingError.message)

    const { object: recommendations } = await generateObject({
      model: "openai/gpt-4o",
      schema: z.object({
        goals: z.array(z.object({
          goal_type:    z.string(),
          target_value: z.number(),
          rationale:    z.string(),
          strategy:     z.string(),
          milestones:   z.array(z.object({
            month: z.number().int().min(1).max(12),
            value: z.number(),
          })),
        })),
        overallStrategy: z.string(),
        primaryFocus:    z.string(),
        quickWins:       z.array(z.string()),
        riskFactors:     z.array(z.string()),
      }),
      prompt: `Recommend annual goals for ${year} based on this agent's performance:

Years of experience: ${agent?.years_experience ?? "Unknown"}
YTD transactions: ${agent?.ytd_transactions ?? 0}
YTD GCI: $${agent?.ytd_gci?.toLocaleString() ?? 0}
Active listings: ${activeListingError || activeListingCount == null ? "Unknown" : activeListingCount}
Cap status: ${earningsRow?.cap_status ?? "Unknown"}
Prior year gross commission: $${earningsRow?.gross_commission?.toLocaleString() ?? 0}
Prior year transactions: ${earningsRow?.transaction_count ?? 0}

Prior year goal performance:
${priorGoals?.map((g) => `- ${g.goal_type}: ${g.current_value}/${g.target_value} (${Math.round((g.current_value / g.target_value) * 100)}%)`).join("\n") || "No prior goals set"}

Generate goals for:
- transactions (number of closed deals)
- gci (gross commission income in dollars)  
- listings_taken (listing appointments converted)
- buyer_clients (new buyer clients signed)
- referrals_generated (referrals received)
- reviews_requested (review requests sent)

For each goal:
1. Set a realistic yet ambitious target based on prior performance
2. Provide rationale for the target
3. Suggest a monthly milestone breakdown
4. Outline the strategy to hit it`,
    })

    return { success: true, data: recommendations }
  } catch (error) {
    return handleError(error, "aiRecommendGoals")
  }
}

// ============================================================================
// AI GOAL COACHING
// ============================================================================

export async function aiCoachGoalProgress(params: {
  agentId:     string
  brokerageId: string
  year?:       number
}) {
  if (!isValidUUID(params.agentId) || !isValidUUID(params.brokerageId)) {
    return { success: false, error: "Invalid IDs" }
  }
  const tenantRefusal = await refuseForeignTenant(params.brokerageId)
  if (tenantRefusal) return { success: false, error: tenantRefusal }

  const supabase = await createClient()
  const year     = params.year ?? new Date().getFullYear()
  const month    = new Date().getMonth() + 1

  try {
    const { data: goals } = await supabase
      .from("agent_goals")
      .select("*")
      .eq("agent_id",     params.agentId)
      .eq("brokerage_id", params.brokerageId)
      .eq("year",         year)

    if (!goals || goals.length === 0) {
      return { success: false, error: "No goals set for this year" }
    }

    const { object: coaching } = await generateObject({
      model: "openai/gpt-4o-mini",
      schema: z.object({
        overallStatus:   z.enum(["on_track", "slightly_behind", "behind", "at_risk", "ahead"]),
        overallScore:    z.number().min(0).max(100),
        byGoal: z.array(z.object({
          goal_type:   z.string(),
          status:      z.enum(["on_track", "slightly_behind", "behind", "at_risk", "ahead"]),
          paceNeeded:  z.number().describe("Units needed per remaining month to hit goal"),
          coaching:    z.string(),
        })),
        topPriority:        z.string(),
        weeklyActions:      z.array(z.string()),
        motivationalMessage: z.string(),
      }),
      prompt: `Coach this agent on their ${year} goal progress (currently month ${month}):

${goals.map((g) => {
  const pct   = g.target_value > 0 ? Math.round((g.current_value / g.target_value) * 100) : 0
  const expectedPct = Math.round((month / 12) * 100)
  return `- ${g.goal_type}: ${g.current_value}/${g.target_value} (${pct}% actual vs ${expectedPct}% expected pace)`
}).join("\n")}

Provide:
1. Overall performance status
2. Per-goal coaching with specific actions
3. The single highest-priority focus area
4. 3-5 concrete weekly actions to get back on track or accelerate
5. An encouraging but honest motivational message`,
    })

    return { success: true, data: coaching }
  } catch (error) {
    return handleError(error, "aiCoachGoalProgress")
  }
}

// ============================================================================
// SYNC GOAL CURRENT VALUES FROM LIVE DATA
// ============================================================================

export async function syncGoalCurrentValues(params: {
  agentId:     string
  brokerageId: string
  year?:       number
}) {
  if (!isValidUUID(params.agentId) || !isValidUUID(params.brokerageId)) {
    return { success: false, error: "Invalid IDs" }
  }
  const tenantRefusal = await refuseForeignTenant(params.brokerageId)
  if (tenantRefusal) return { success: false, error: tenantRefusal }

  const supabase = await createClient()
  const year     = params.year ?? new Date().getFullYear()
  const yearStart = `${year}-01-01`
  const yearEnd   = `${year}-12-31`

  try {
    // params.agentId is an AGENTS id (every caller passes ctx.agentId) and all
    // five counters below are now agents-class, review_requests included — so
    // the reverse users lookup this count used to need is gone.
    const [
      { count: transactionCount },
      { data: commissionData },
      { count: listingCount },
      { count: referralCount },
      { count: reviewCount },
    ] = await Promise.all([
      supabase
        .from("transactions")
        .select("id", { count: "exact", head: true })
        .eq("agent_id",     params.agentId)
        .eq("brokerage_id", params.brokerageId)
        .eq("status",       "closed")
        .gte("close_date",  yearStart)
        .lte("close_date",  yearEnd),
      supabase
        .from("agent_commissions")
        .select("agent_commission")
        .eq("agent_id",     params.agentId)
        .eq("brokerage_id", params.brokerageId)
        .gte("close_date",  yearStart)
        .lte("close_date",  yearEnd),
      supabase
        .from("listings")
        .select("id", { count: "exact", head: true })
        .eq("agent_id",     params.agentId)
        .eq("brokerage_id", params.brokerageId)
        .gte("created_at",  yearStart)
        .lte("created_at",  yearEnd),
      supabase
        .from("referrals")
        .select("id", { count: "exact", head: true })
        .eq("agent_id",     params.agentId)
        .eq("brokerage_id", params.brokerageId)
        .gte("created_at",  yearStart)
        .lte("created_at",  yearEnd),
      supabase
        .from("review_requests")
        .select("id", { count: "exact", head: true })
        .eq("agent_id",     params.agentId)
        .eq("brokerage_id", params.brokerageId)
        .gte("created_at",  yearStart)
        .lte("created_at",  yearEnd),
    ])

    const totalGCI = commissionData?.reduce((sum, r) => sum + (r.agent_commission ?? 0), 0) ?? 0

    // KEYED ON THE CANONICAL VOCABULARY. Two of these five used to be spelled
    // `transactions` and `gci`, which agent_goals_goal_type_check does not
    // admit — so those two updates matched zero rows on every run and the
    // corresponding goals sat frozen at their initial value forever, looking
    // like an agent who had closed nothing all year.
    const liveValues: Partial<Record<AgentGoalType, number>> = {
      transactions_closed: transactionCount ?? 0,
      gross_commission:    totalGCI,
      listings_taken:      listingCount     ?? 0,
      referrals_generated: referralCount    ?? 0,
      reviews_requested:   reviewCount      ?? 0,
    }

    // Batch update current_value for each goal type that has live data
    const updates = await Promise.all(
      Object.entries(liveValues).map(([goalType, currentValue]) =>
        supabase
          .from("agent_goals")
          .update({ current_value: currentValue, updated_at: new Date().toISOString() })
          .eq("agent_id",     params.agentId)
          .eq("brokerage_id", params.brokerageId)
          .eq("year",         year)
          .eq("goal_type",    goalType)
      )
    )

    const errors = updates.filter((r) => r.error)
    if (errors.length > 0) {
      console.error("[v0] syncGoalCurrentValues partial errors:", errors)
    }

    // Lane 104F: the goal's mission learns the measured value (lib/kernel/missions.ts
    // recordMissionProgress keyed on the goal type — the criterion upsertAgentGoal wrote). A goal
    // that reaches its target COMPLETES its mission there, deterministically. Tenant = the session's
    // (refuseForeignTenant above); the service client carries the write.
    await recordGoalMissionProgress(params.brokerageId, (await supabase
      .from("agent_goals").select("id, goal_type, current_value, mission_id")
      .eq("agent_id", params.agentId).eq("brokerage_id", params.brokerageId).eq("year", year)
      .not("mission_id", "is", null)).data ?? [])

    revalidatePath("/dashboard")
    return { success: true, data: liveValues }
  } catch (error) {
    return handleError(error, "syncGoalCurrentValues")
  }
}
