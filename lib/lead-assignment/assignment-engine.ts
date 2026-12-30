import { createServiceClient } from "@/lib/supabase/service"
import { KernelEvent } from "@/lib/kernel/events"

// ─── TYPES ────────────────────────────────────────────────────────────────────

type RuleType = "round_robin" | "load_balance" | "geo_based" | "specialization"

interface AssignmentRule {
  id: string
  brokerage_id: string
  name: string
  rule_type: RuleType
  conditions: Record<string, unknown>
  agent_ids: string[]
  priority: number
  is_active: boolean
  times_triggered: number
}

interface LeadRow {
  id: string
  brokerage_id: string
  lifecycle_state: string
  lead_stage: string | null
  lead_score: number | null
  property_zip_code: string | null
  source: string | null
  urgency_level: string | null
  agent_id: string | null
  motivation_type: string | null
  persona: string | null
  /** Wave 159 ZL — the client's own needs the them-first pick reads (optional: a lead carries timeline / kind / property,
   *  a contact also carries the language the client stated). */
  timeline?: string | null
  contact_type?: string | null
  property_type?: string | null
  preferred_language?: string | null
}

// ─── CONDITION EVALUATOR ──────────────────────────────────────────────────────
// Consolidated into lib/lead-assignment/rule-matcher.ts (pure) — the SAME matcher
// powers this engine, the settings UI's routing preview, and the simulator, so
// what the broker previews is exactly what the engine does.
import { evaluateRuleConditions, pickAgentForRule, clientNeedsOf } from "./rule-matcher"
import { selectAgentByCapacity, resolveBrokerageMaxLoad, type ClientPickReport } from "./capacity-pick"
// TOMBSTONE (orphan doctrine §1.3 — functionality already lives elsewhere).
// `toRoutingProfiles`, `ROUTING_PROFILE_COLUMNS` and the type `AgentProfileForRouting`
// were imported here and read by NOTHING in this file: the profile load they served
// moved into the one shared loader at lib/lead-assignment/routing-profiles.ts:19
// (loadRoutingProfiles), which this file calls at assignment-engine.ts:118. That loader is the
// survivor and still names all three — routing-profiles.ts:17 imports them, :29 uses
// ROUTING_PROFILE_COLUMNS, :65 calls toRoutingProfiles, :23 returns
// Record<string, AgentProfileForRouting>. Nothing was lost; only the leftover binding went.
import { loadRoutingProfiles } from "./routing-profiles"
// The SOLO shortcut and the brokerage-DEFAULT fallback are no longer imported
// here: they are steps of the tier-aware policy and moved with it into
// ./tier-routing, which this file's evaluateAndAssignLead delegates to.


/** What the rule pass decided for a lead. */
export interface RuleResolution {
  agentId: string | null
  ruleId: string | null
  method: string | null
  /** A matched rule chose MANUAL: assign nobody, and do not fall through. */
  held?: boolean
  reason?: string
  error?: string
}

/**
 * THE canonical assignment-rule pass. Engine 2 and the lead-governance rail both
 * call it, so the broker's configured method applies wherever a lead is routed.
 *
 * Governance used to bypass rules entirely: lib/lead-governance/agent-selector.ts
 * sorted active agents by id and took the first, then logged it as
 * "load_balanced". Any brokerage that had configured a round-robin or a ZIP farm
 * saw none of it on that path.
 */
export async function resolveAgentByRules(
  supabase: ReturnType<typeof createServiceClient>,
  brokerageId: string,
  lead: LeadRow,
  /** Route to who paid: the paying team's own rules first, every pool narrowed to its members. */
  paidTeam?: { teamId: string; memberIds: string[] } | null,
): Promise<RuleResolution> {
  const { data: rules, error: rulesError } = await supabase
    .from("assignment_rules")
    .select("id, brokerage_id, name, rule_type, conditions, agent_ids, team_id, priority, is_active, times_triggered")
    .eq("brokerage_id", brokerageId)
    .eq("is_active", true)
    .order("priority", { ascending: false })

  if (rulesError) {
    return { agentId: null, ruleId: null, method: null, error: `Failed to load rules: ${rulesError.message}` }
  }

  // Team-scoped rules outrank brokerage-wide rules at equal priority — the
  // canonical precedence: agent → team → brokerage → platform.
  const orderedRules = ((rules ?? []) as Array<AssignmentRule & { team_id: string | null }>)
    .filter((r) => !paidTeam || !r.team_id || r.team_id === paidTeam.teamId)
    .sort((a, b) =>
      paidTeam && !a.team_id !== !b.team_id
        ? Number(!!b.team_id) - Number(!!a.team_id)
        : b.priority - a.priority !== 0
          ? b.priority - a.priority
          : Number(!!b.team_id) - Number(!!a.team_id),
    )

  for (const rule of orderedRules) {
    if (!evaluateRuleConditions(lead, rule.conditions ?? {})) continue

    let pool = rule.agent_ids ?? []
    if (pool.length === 0 && rule.team_id) {
      const { data: members, error: membersError } = await supabase
        .from("agents")
        .select("id")
        .eq("brokerage_id", brokerageId)
        .eq("team_id", rule.team_id)
        .eq("is_active", true)
      // Wave 159 ZL — read, not swallowed: a refused roster is "nobody could see the team", not "the team is empty" (which
      // would quietly fall through to the next rule or the default and route on facts nobody saw). Held.
      if (membersError) return { agentId: null, ruleId: rule.id, method: null, error: `the team for rule "${rule.name}" could not be read (${membersError.message})` }
      pool = (members ?? []).map((m) => m.id)
    } else if (pool.length > 0) {
      // A DEACTIVATED AGENT NEVER COLLECTS A NEW LEAD (wave 81A). The team
      // branch above already filters is_active; an explicit agent_ids pool
      // did not, so a rule naming an agent who has since left the brokerage
      // (agents.is_active=false after executeAgentDeactivation) still routed
      // to them on the round-robin path. Filter the named pool the same way,
      // pinned to the tenant; a refused read empties the pool rather than
      // routing to an agent nobody could verify.
      const { data: live, error: liveError } = await supabase
        .from("agents")
        .select("id")
        .eq("brokerage_id", brokerageId)
        .eq("is_active", true)
        .in("id", pool)
      // Wave 159 ZL — a refused read HOLDS (error) rather than emptying the pool and falling through to another route.
      if (liveError) return { agentId: null, ruleId: rule.id, method: null, error: `the agents named by rule "${rule.name}" could not be verified as active (${liveError.message})` }
      pool = ((live ?? []) as Array<{ id: string }>).map((m) => m.id)
    }
    if (paidTeam) pool = pool.filter((id) => paidTeam.memberIds.includes(id))
    if (pool.length === 0) continue

    // Apply the rule's METHOD. Every branch except round_robin used to be
    // pool[0], so a broker who chose "Load Balance" or "Specialization" sent
    // every matching lead to the same agent, forever.
    let profiles: Awaited<ReturnType<typeof loadRoutingProfiles>>
    try { profiles = await loadRoutingProfiles(supabase, brokerageId, pool) } catch (e) {
      return { agentId: null, ruleId: rule.id, method: null, error: e instanceof Error ? e.message : String(e) }
    }
    const pick = pickAgentForRule(rule as never, pool, lead, profiles)

    if (pick.kind === "manual") {
      // A deliberate hold, not a routing failure. Falling through to
      // load-balance would defeat the whole point of choosing it.
      return {
        agentId: null, ruleId: rule.id, method: "manual", held: true,
        reason: `Rule "${rule.name}" is set to manual assignment — the lead is held for a person to route.`,
      }
    }

    // Wave 159 ZL — the capacity step is the shared picker asked them-first: the client's needs before agent load, with its words.
    const chosen: ClientPickReport & { agentId: string | null } = pick.kind === "agent"
      ? { agentId: pick.agentId, explanation: "round robin — the next agent in the rule's rotation", unreadable: [] }
      : { agentId: null, explanation: "", unreadable: [] }
    if (pick.kind !== "agent") {
      chosen.agentId = await selectAgentByCapacity(
        supabase, brokerageId, pick.candidates,
        await resolveBrokerageMaxLoad(supabase, brokerageId),
        { needs: clientNeedsOf(lead), profiles, report: chosen },
      )
    }
    const agentId = chosen.agentId
    if (!agentId) {
      // Everyone in the pool was unreadable: held, not "try the next rule" on facts nobody saw.
      if (chosen.unreadable.length > 0) return { agentId: null, ruleId: rule.id, method: null, error: `rule "${rule.name}": ${chosen.explanation}` }
      continue   // nobody in this rule's pool is routable
    }

    return {
      agentId,
      ruleId: rule.id,
      method: rule.team_id ? `team_${pick.method}` : pick.method,
      reason: chosen.explanation,
    }
  }

  return { agentId: null, ruleId: null, method: null }
}

// ─── evaluateAndAssignLead ────────────────────────────────────────────────────

/**
 * ENGINE 2 — the qualified lead → owned contact handoff. Kept as the name every
 * caller already imports (the AI ISA qualification hook, the ISA handoff
 * acceptance action, the voice broker command, the admin Assign action), and it
 * now DELEGATES rather than deciding.
 *
 * WHAT MOVED, AND WHY IT HAD TO. The body used to be the whole policy: a solo
 * shortcut, a rule pass, a brokerage default, coverage, then the write. It knew
 * about exactly ONE tier (solo_agent) and treated the other three identically —
 * so a `team` tenant's lead was routed across the whole agents table, ignoring
 * the team and ignoring teams.team_lead_id, and the owner's rule that "if team
 * lead subscription, team lead has agent assignment settings" had no code.
 *
 * The tier-aware policy now lives in ONE place, lib/lead-assignment/tier-routing.ts,
 * which every automatic path calls — including Lane 1's positive-feedback
 * conversion. Two implementations of "whose lead is this" is exactly the drift a
 * single resolver exists to prevent, so this function is a thin adapter that
 * preserves the historical return shape and names its trigger.
 *
 * The two behaviours the old body had that the new one keeps, unchanged: the
 * qualification+consent gate (it is stricter there, not looser) and the coverage
 * redirect. The one it drops is writing a DECORATED method string into
 * assignment_log.assignment_method — m489 proved those were refused outright by
 * assignment_log_assignment_method_check, and the insert is not destructured, so
 * every such assignment wrote no ledger row at all.
 */
export async function evaluateAndAssignLead(params: {
  leadId: string
  brokerageId: string
}): Promise<{ assigned: boolean; agentId?: string; reason: string }> {
  const { autoAssignLead } = await import("./tier-routing")
  const out = await autoAssignLead({
    leadId: params.leadId,
    brokerageId: params.brokerageId,
    trigger: "ai_isa_qualified",
  })
  // An already-assigned lead reports as assigned to this caller: the historical
  // contract is "does the lead now have an owner", and it does. The distinction
  // is preserved on autoAssignLead's own result for callers that need it.
  const assigned = out.assigned || !!out.alreadyAssigned

  // LEAD_ASSIGNMENT_FAILED — a live notification_rules trigger_event with no
  // emitter anywhere in the tree. This is the SOLE agent-assignment path
  // (per the header above), so wiring it here covers every caller —
  // ai-isa qualification, lead-acquisition-handlers, voice commands, signal
  // ingest — rather than repeating the emit at each call site. void/catch so
  // a fan-out hiccup never blocks the caller's own handoff chain.
  if (!assigned) {
    const { emitKernelEvent } = await import("@/lib/kernel/emit")
    void emitKernelEvent({
      event:       KernelEvent.LEAD_ASSIGNMENT_FAILED,
      brokerageId: params.brokerageId,
      entityType:  "lead",
      entityId:    params.leadId,
      source:      "system",
      metadata:    { reason: out.reason, trigger: "ai_isa_qualified" },
    }).catch((err) => console.error("[evaluateAndAssignLead] LEAD_ASSIGNMENT_FAILED emit failed:", err))
  }

  return {
    assigned,
    agentId: out.agentId,
    reason: out.reason,
  }
}

// ─── claimLead (race-condition safe) ─────────────────────────────────────────

export async function claimLead(params: {
  leadId: string
  agentUserId: string
  brokerageId: string
}): Promise<{ success: boolean; reason?: string }> {
  const { leadId, agentUserId, brokerageId } = params
  const supabase = createServiceClient()

  // Step 1: Check current claimed state
  const { data: logRow, error: logError } = await supabase
    .from("assignment_log")
    .select("id, claimed, agent_id")
    .eq("lead_id", leadId)
    .eq("claimed", false)
    .maybeSingle()

  if (logError) {
    return { success: false, reason: `Failed to check claim status: ${logError.message}` }
  }

  // Step 2: Already claimed
  if (!logRow) {
    return { success: false, reason: "already_claimed" }
  }

  // Step 3: Atomically mark as claimed
  const { error: updateError } = await supabase
    .from("assignment_log")
    .update({ claimed: true, claimed_at: new Date().toISOString() })
    .eq("id", logRow.id)
    .eq("claimed", false) // optimistic lock — only update if still unclaimed

  if (updateError) {
    return { success: false, reason: `Claim update failed: ${updateError.message}` }
  }

  // TOMBSTONE (owner ruling, wave 49, 2026-09-10, verbatim: "there should be no
  // kernel event for agent claiming a lead — agents can't see leads until the
  // lead gets converted to a contact and the agent is assigned that contact").
  // Step 4 used to emit KernelEvent.LEAD_CLAIMED here (retired from lib/kernel/
  // events.ts — see the tombstone there). The three live readers of this flag
  // (lib/intelligence/daily-briefing-generator.ts, isa-overnight.ts
  // handoffs_unclaimed, user-type-briefs/team-lead.ts) all read
  // `assignment_log.claimed` / `claimed_at` DIRECTLY, never the kernel event — the
  // UPDATE two steps above already IS the durable, auditable record they consult.
  // The event's only other live effects (checked against notification_rules,
  // PORTAL_UPDATE_TEMPLATES and campaign_sequences on the production database) were
  // NONE: no trigger_event row, no portal template and no sequence trigger was ever
  // configured for lead_claimed, so nothing downstream loses a channel by this
  // removing it. agentUserId stays on the function's signature: it is still who
  // acknowledged, for any caller that wants it, even with no event to attribute it to.

  // Step 5: Return success
  return { success: true }
}
