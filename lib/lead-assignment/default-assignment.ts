// lib/lead-assignment/default-assignment.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE FALLBACK — which is to say, how MOST leads actually get assigned.
//
// assignment_rules let an admin choose a method per rule, but a rule only fires
// when its conditions match. The ordinary case is a new contact, or a newly
// CONVERTED lead, that no rule covers — and for that lead both routers did the
// same hardcoded thing: capacity-aware load balancing, with no way to change it.
// A brokerage running a strict round-robin floor rotation, the most common
// convention in the business, could not have one. The method deciding the
// majority of assignments was the one nobody could configure.
//
// brokerages.default_assignment_method (m305) is that decision, made by the
// broker or admin in Settings. This resolver applies it through the SAME
// pickByMethod the per-rule path uses, so "round robin" cannot come to mean two
// different things depending on which code path a lead happens to take.

import type { createServiceClient } from "@/lib/supabase/service"
import { pickByMethod, isRuleType, clientNeedsOf, hasStatedNeeds, type LeadRoutingHints } from "./rule-matcher"
import { loadRoutingProfiles } from "./routing-profiles"
import { selectAgentByCapacity, resolveBrokerageMaxLoad, type ClientPickReport } from "./capacity-pick"

export interface DefaultAssignmentResult {
  agentId: string | null
  /** The method that ran, prefixed 'default_' so a ledger entry says WHERE the
   *  decision came from — a matched rule or the brokerage-wide policy. */
  method: string
  /** The admin chose 'manual': assign nobody. Not a failure — a policy. */
  held: boolean
  /** Wave 159 ZL — a read the decision needed was REFUSED (or the tenant row is missing): nobody is assigned and the work
   *  stays in the brokerage's queue. Fail closed: an unknown setting never becomes a random agent. Callers say THIS, not "Manual". */
  error?: string
  /** Wave 159 ZL — why this agent, in words (the them-first pick's explanation), for routing_reason. */
  reason?: string
}

/** The configured default, or 'load_balance' — which is what the code did before
 *  m305, so an unset or unrecognised value preserves the old behaviour rather
 *  than inventing a new one. Wave 159 ZL: a REFUSED read, or no brokerages row for the tenant at all, is not "unset" — it
 *  is "nobody could read the setting", and the caller holds the work (fail closed). */
// Module-private since 2026-09-08 — no importer outside this file (category B tranche).
async function resolveDefaultMethod(
  supabase: ReturnType<typeof createServiceClient>,
  brokerageId: string,
): Promise<{ ok: true; method: string } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("brokerages")
    .select("default_assignment_method")
    .eq("id", brokerageId)
    .maybeSingle()
  if (error) return { ok: false, error: `the assignment settings could not be read (${error.message})` }
  if (!data) return { ok: false, error: "the assignment settings could not be found for this brokerage" }
  const m = (data as { default_assignment_method?: string } | null)?.default_assignment_method
  return { ok: true, method: isRuleType(m) ? m : "load_balance" }
}

/**
 * Assign by the brokerage's configured default. `pool` lets a caller narrow the
 * candidates first — the team fallback passes a team's members so the default
 * method applies WITHIN the team rather than across the whole brokerage.
 *
 * Wave 159 (round Z, lane ZL): every read is error-read and a refusal HOLDS (error set, nobody assigned); the capacity step is
 * the them-first pick (the shared selectAgentByCapacity, asked with the client's language, ZIP, kind and timeline before agent
 * load), and its words
 * come back in `reason`.
 */
export async function assignByDefaultMethod(
  supabase: ReturnType<typeof createServiceClient>,
  brokerageId: string,
  hints: LeadRoutingHints,
  pool?: string[],
): Promise<DefaultAssignmentResult> {
  const hold = (error: string): DefaultAssignmentResult => ({ agentId: null, method: "default_held", held: true, error })
  let candidates = pool
  if (!candidates) {
    const { data: agents, error: agentsError } = await supabase
      .from("agents")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .eq("is_active", true)
    if (agentsError) return hold(`the active agents could not be read (${agentsError.message})`)
    candidates = ((agents ?? []) as Array<{ id: string }>).map((a) => a.id)
  }
  if (candidates.length === 0) return { agentId: null, method: "none", held: false }

  const resolved = await resolveDefaultMethod(supabase, brokerageId)
  if (!resolved.ok) return hold(resolved.error)
  const method = resolved.method

  // A default round-robin has no rule row to count against, so the rotation
  // advances on the brokerage's own assignment history: one already-assigned
  // contact = one step. Deterministic, and it genuinely rotates rather than
  // handing every lead to the same agent (which is what "load balance" did when
  // capacity data was flat).
  let rotation = 0
  if (method === "round_robin") {
    const { count, error: countError } = await supabase
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId)
      .not("agent_id", "is", null)
    // A refused count would read as 0 — the first agent, every time. Held instead (Wave 159 ZL).
    if (countError) return hold(`the round-robin position could not be read (${countError.message})`)
    rotation = count ?? 0
  }

  if (method === "manual") return { agentId: null, method: "default_manual", held: true }

  // The profile query is paid for only when something reads it: specialization / geo filter the pool on it, and the capacity
  // step ranks a client's STATED needs against it (Wave 159 ZL). Round robin, or a load balance for a client who stated
  // nothing, never reads a profile and so never pays for one. A refused profile read holds.
  const needs = clientNeedsOf(hints)
  let profiles: Awaited<ReturnType<typeof loadRoutingProfiles>> | undefined
  if (method === "specialization" || method === "geo_based" || (method !== "round_robin" && hasStatedNeeds(needs))) {
    try {
      profiles = await loadRoutingProfiles(supabase, brokerageId, candidates)
    } catch (e) {
      return hold(e instanceof Error ? e.message : String(e))
    }
  }

  const pick = pickByMethod(method, candidates, hints, profiles, rotation)

  if (pick.kind === "manual") {
    return { agentId: null, method: "default_manual", held: true }
  }
  if (pick.kind === "agent") {
    return { agentId: pick.agentId, method: `default_${pick.method}`, held: false, reason: "round robin — the next agent in the rotation" }
  }

  // The ONE shared capacity picker, asked them-first; its words come back as the reason a person reads in the ledger.
  const maxLoad = await resolveBrokerageMaxLoad(supabase, brokerageId)
  const report: ClientPickReport = { explanation: "", unreadable: [] }
  const agentId = await selectAgentByCapacity(supabase, brokerageId, pick.candidates, maxLoad, { needs, profiles, report })
  if (!agentId && pick.candidates.length > 0) return hold(report.explanation)
  return { agentId, method: `default_${pick.method}`, held: false, reason: report.explanation }
}
