// lib/intelligence/agent-scorecard.ts
//
// AGENT SCORECARD — the agent-management capstone, owned jointly by the Deal Coordinator
// (production + deal health) and the Recruiting Manager (recruiting-source ROI). One row
// per agent that ties together the signals a broker actually manages on:
//   · production   — YTD closed GCI + closings (transactions, m214)
//   · deal health  — active deals + avg health_score (the Deal Coordinator's signal)
//   · education    — assigned vs completed lessons (learning_assignments by agent_user_id)
//   · recruiting   — if the agent was recruited, their ROI (recruiting_roi)
// Pure aggregation over real columns — no model narration; feeds off the Owner's Report.

import { createServiceClient } from "@/lib/supabase/service"
import { foldOwnCommission } from "@/lib/finance/commission-leak-policy"

export interface AgentScorecard {
  agentId: string
  name: string
  /** Production. */
  ytdGci: number
  closings: number
  /** Deal health. */
  activeDeals: number
  avgHealthScore: number | null
  /** Education. */
  lessonsAssigned: number
  lessonsCompleted: number
  educationCompletionPct: number | null
  /** Recruiting source (null when the agent wasn't recruited through the pipeline). */
  recruitingRoiPct: number | null
  recruitingLifetimeNet: number | null
  /** THE KNOWLEDGE GRAPH (wave 105, lane 105D) — the agent's structure edges (relationship_edges, agent =
   *  users id): team, territories, competencies, education completed, opportunities owned, recruited-by,
   *  residuals earned. Null when the graph is unreadable (never a fake zero). */
  graph: { teams: number; territories: number; competencies: number; educationCompleted: number; opportunitiesOwned: number; recruitedBy: number; residuals: number } | null
  /** ADAPTIVE DEVELOPMENT (wave 106, lane 106D) — the loop's last ledgered cycle for this agent
   *  (agent_action_ledger development.competency.update: scores + improved). Null when no cycle has
   *  run or the ledger read was refused (never a fake "no weakness"). */
  development: { overall: number | null; weakest: { skill: string; score: number } | null; improvedLastCycle: string[]; cycleAt: string } | null
}

/** Pure: the development block from the latest development.competency.update ledger detail (lowest scored skill = the focus).
 *  @proofSeam scripts/adaptive-development-guard.ts asserts the block from a ledger detail without a database. */
export function developmentBlock(detail: { scores?: Record<string, number | null>; improved?: Array<{ skill: string }> } | null | undefined, cycleAt: string): NonNullable<AgentScorecard["development"]> {
  const scored = Object.entries(detail?.scores ?? {}).filter((e): e is [string, number] => typeof e[1] === "number").sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
  const overall = scored.length ? Math.round(scored.reduce((a, e) => a + e[1], 0) / scored.length) : null
  return { overall, weakest: scored.length ? { skill: scored[0][0], score: scored[0][1] } : null, improvedLastCycle: (detail?.improved ?? []).map((i) => i.skill), cycleAt }
}

/** Pure: the scorecard's graph block from the per-type counts (agentGraphCounts). */
export function graphBlock(counts: Record<string, number>): NonNullable<AgentScorecard["graph"]> {
  return {
    teams: counts.member_of_team ?? 0, territories: counts.serves_territory ?? 0, competencies: counts.has_competency ?? 0,
    educationCompleted: counts.completed_education ?? 0, opportunitiesOwned: counts.owns_opportunity ?? 0,
    recruitedBy: counts.recruited_by ?? 0, residuals: counts.earns_residual ?? 0,
  }
}

/** Pure: completion % (null when nothing assigned). */
export function completionPct(assigned: number, completed: number): number | null {
  if (assigned <= 0) return null
  return Math.round((completed / assigned) * 100)
}

/** Pure: average of a numeric list (null when empty). */
export function avgOrNull(values: number[]): number | null {
  if (values.length === 0) return null
  return Math.round(values.reduce((a, b) => a + b, 0) / values.length)
}

export interface AgentScorecardParams {
  brokerageId: string
  /** Production window on close_date. Defaults to year-to-date. */
  sinceIso?: string
}

export async function generateAgentScorecards(
  params: AgentScorecardParams,
  client?: ReturnType<typeof createServiceClient>,
): Promise<AgentScorecard[]> {
  const supabase = client ?? createServiceClient()
  const since = (params.sinceIso ?? new Date(new Date().getFullYear(), 0, 1).toISOString()).slice(0, 10)

  // Roster.
  const { data: agentRows } = await supabase
    .from("agents").select("id, user_id").eq("brokerage_id", params.brokerageId).limit(2000)
  const agents = (agentRows ?? []) as Array<{ id: string; user_id: string | null }>
  if (agents.length === 0) return []
  const agentIds = agents.map((a) => a.id)
  const userIds = agents.map((a) => a.user_id).filter(Boolean) as string[]

  // Names.
  const nameByUser = new Map<string, string>()
  if (userIds.length > 0) {
    const { data: users } = await supabase.from("users").select("id, first_name, last_name").in("id", userIds)
    for (const u of (users ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>) {
      nameByUser.set(u.id, [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || "Agent")
    }
  }

  // Production (closed) + deal health (active) — one transactions pull.
  const { data: txns } = await supabase
    .from("transactions")
    .select("agent_id, status, commission_amount, close_date, health_score")
    .eq("brokerage_id", params.brokerageId)
    .in("agent_id", agentIds)
    .limit(10000)
  // WAVE 159 (lane FB): production is THE ONE FOLD the agent home's money tiles read (lib/finance/commission-leak-policy.ts
  // foldOwnCommission): the canonical CLOSED column (closed + funded) since `since`, the RECORDED commission only. This summed
  // `Number(commission_amount ?? 0)` over status === "closed" alone, so a funded deal was missing and Coaching's "GCI
  // year-to-date" could not match the home's "YTD Gross" for the same agent.
  const rowsByAgent = new Map<string, Array<{ status: string | null; close_date: string | null; commission_amount: unknown }>>()
  const health = new Map<string, number[]>()
  for (const t of (txns ?? []) as Array<{ agent_id: string | null; status: string | null; commission_amount: number | null; close_date: string | null; health_score: number | null }>) {
    if (!t.agent_id) continue
    const own = rowsByAgent.get(t.agent_id) ?? []
    own.push({ status: t.status, close_date: t.close_date, commission_amount: t.commission_amount })
    rowsByAgent.set(t.agent_id, own)
    if (t.status && ["active", "under_contract", "closing"].includes(t.status) && t.health_score != null) {
      const h = health.get(t.agent_id) ?? []
      h.push(Number(t.health_score)); health.set(t.agent_id, h)
    }
  }

  // Education (by agent_user_id).
  const eduByUser = new Map<string, { assigned: number; completed: number }>()
  if (userIds.length > 0) {
    const { data: la } = await supabase
      .from("learning_assignments")
      .select("agent_user_id, status")
      .eq("brokerage_id", params.brokerageId)
      .in("agent_user_id", userIds)
      .limit(20000)
    for (const a of (la ?? []) as Array<{ agent_user_id: string | null; status: string | null }>) {
      if (!a.agent_user_id) continue
      const e = eduByUser.get(a.agent_user_id) ?? { assigned: 0, completed: 0 }
      e.assigned += 1
      if (a.status === "completed") e.completed += 1
      eduByUser.set(a.agent_user_id, e)
    }
  }

  // Recruiting ROI (recruited_agent_id = agents.id).
  const roiByAgent = new Map<string, { roiPct: number | null; net: number | null }>()
  const { data: roi } = await supabase
    .from("recruiting_roi")
    .select("recruited_agent_id, roi_pct, lifetime_brokerage_net")
    .eq("brokerage_id", params.brokerageId)
    .in("recruited_agent_id", agentIds)
  for (const r of (roi ?? []) as Array<{ recruited_agent_id: string; roi_pct: number | null; lifetime_brokerage_net: number | null }>) {
    roiByAgent.set(r.recruited_agent_id, { roiPct: r.roi_pct != null ? Number(r.roi_pct) : null, net: r.lifetime_brokerage_net != null ? Number(r.lifetime_brokerage_net) : null })
  }

  // THE KNOWLEDGE GRAPH (wave 105, lane 105D) — one read of the roster's structure edges; a refused or
  // absent graph leaves `graph: null` on every card (published, never a fake zero).
  let graphEdges: import("@/lib/kernel/relationship-graph").RelationshipEdge[] | null = null
  let agentGraphCounts: ((edges: readonly import("@/lib/kernel/relationship-graph").RelationshipEdge[], agentUserId: string) => Record<string, number>) | null = null
  if (userIds.length > 0) {
    try {
      const graph = await import("@/lib/kernel/relationship-graph")
      const r = await graph.agentStructureEdges(supabase as any, { brokerageId: params.brokerageId, agentUserIds: userIds })
      if (r.ok && !r.degraded) { graphEdges = r.edges; agentGraphCounts = graph.agentGraphCounts }
      else if (r.error) console.warn("[agent-scorecard] relationship graph read refused:", r.error)
    } catch (e) { console.warn("[agent-scorecard] relationship graph unavailable:", (e as Error).message) }
  }

  // ADAPTIVE DEVELOPMENT (wave 106, lane 106D) — the latest ledgered cycle per agent, one read.
  const devByAgent = new Map<string, NonNullable<AgentScorecard["development"]>>()
  let devReadable = false
  {
    const { data: devRows, error: devErr } = await supabase
      .from("agent_action_ledger").select("subject_id, detail, created_at")
      .eq("brokerage_id", params.brokerageId).eq("action", "development.competency.update").eq("subject_type", "agent").eq("status", "executed")
      .in("subject_id", agentIds).order("created_at", { ascending: false }).limit(5000)
    if (devErr) console.warn("[agent-scorecard] development ledger read refused:", devErr.message)
    else {
      devReadable = true
      for (const r of (devRows ?? []) as Array<{ subject_id: string | null; detail: any; created_at: string }>) {
        if (r.subject_id && !devByAgent.has(r.subject_id)) devByAgent.set(r.subject_id, developmentBlock(r.detail, r.created_at))
      }
    }
  }

  const cards: AgentScorecard[] = agents.map((a) => {
    const own = foldOwnCommission(rowsByAgent.get(a.id) ?? [], since)
    // ytdGci stays a number on the card (leadership tables sum and sort it): the RECORDED sum; an unrecorded closing adds 0.
    const p = { gci: own.ytdGross ?? 0, closings: own.ytdClosings }
    const edu = (a.user_id && eduByUser.get(a.user_id)) || { assigned: 0, completed: 0 }
    const rr = roiByAgent.get(a.id) ?? { roiPct: null, net: null }
    const graph = graphEdges && agentGraphCounts && a.user_id ? graphBlock(agentGraphCounts(graphEdges, a.user_id)) : null
    return {
      graph,
      development: devReadable ? (devByAgent.get(a.id) ?? null) : null,
      agentId: a.id,
      name: (a.user_id && nameByUser.get(a.user_id)) || "Agent",
      ytdGci: p.gci,
      closings: p.closings,
      activeDeals: (health.get(a.id) ?? []).length,
      avgHealthScore: avgOrNull(health.get(a.id) ?? []),
      lessonsAssigned: edu.assigned,
      lessonsCompleted: edu.completed,
      educationCompletionPct: completionPct(edu.assigned, edu.completed),
      recruitingRoiPct: rr.roiPct,
      recruitingLifetimeNet: rr.net,
    }
  })

  // Most productive first; agents with no signal at all sink to the bottom.
  return cards.sort((a, b) => b.ytdGci - a.ytdGci || b.closings - a.closings)
}
