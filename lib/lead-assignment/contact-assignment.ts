// SYSTEM: Contact Assignment Resolver (Track B + Lane A consent handoff)
// FILE: lib/lead-assignment/contact-assignment.ts
// ─────────────────────────────────────────────────────────────────────────────
// PURPOSE
//   Pick which agent owns a brand-new contact. Used by both:
//     • Lane B imports (forms / FB ads / Zillow / Realtor.com) — at insert time.
//     • Lane A lead→contact conversion (after qualification + consent).
//
// PRECEDENCE (highest → lowest) — the canonical chain across ALL four
// subscription setups (solo_agent | team | brokerage | multi_location; a
// multi-location brokerage models each office as a TEAM):
//   1. Caller-provided ownerAgentId — used when a form is attached to a
//      specific agent (e.g., agent's personal landing page, agent-tagged FB
//      ad). The agent stays with the contact regardless of rules.
//   2. Solo-agent brokerage — every contact goes to the one active agent
//      (plan_tier='solo_agent').
//   3. assignment_rules — evaluated in priority order against the available
//      hints (source, property_zip_code). TEAM-scoped rules (team_id set)
//      outrank brokerage-wide rules at equal priority, never fire for a
//      contact with a DIFFERENT team affinity, and route within the team's
//      members when no explicit agent_ids are listed.
//   4. Team fallback — when the contact has a team affinity (owner's team /
//      team-tagged capture / single-team 'team' tier): load-balance within
//      the team, then the TEAM LEAD.
//   5. Load-balance fallback — pick the active agent with the fewest active
//      contacts in the brokerage. No contact is ever left unrouted.
//
// All callers MUST persist the returned id into contacts.agent_id (which
// stores agents.id, NOT users.id — per migration 111 / RLS helpers).
// ─────────────────────────────────────────────────────────────────────────────

import { createServiceClient } from "@/lib/supabase/service"
import { teamScopeAllows, pickAgentForRule, decideTerritoryAssignment } from "./rule-matcher"
import { selectAgentByCapacity, resolveBrokerageMaxLoad } from "./capacity-pick"
// TOMBSTONE (orphan doctrine §1.3 — functionality already lives elsewhere).
// `toRoutingProfiles`, `ROUTING_PROFILE_COLUMNS` and the type `AgentProfileForRouting`
// were imported here and read by NOTHING in this file. The one shared profile loader,
// lib/lead-assignment/routing-profiles.ts:19 (loadRoutingProfiles), owns all three and
// is the survivor; this file calls it below. Deleting the leftover binding loses nothing.
import { loadRoutingProfiles, loadTerritoryClaimFacts } from "./routing-profiles"
import { assignByDefaultMethod } from "./default-assignment"
import { resolveSoloAgentOwner } from "./solo-agent"
import { resolvePlanTier } from "@/lib/billing/plan-tier"

export interface ResolveAgentForContactInput {
  brokerageId: string
  /** If the row already has an owner (e.g., agent-tagged form), use it. */
  ownerAgentId?: string | null
  /** Team affinity hint (team-tagged form / multi-location office capture). */
  teamId?: string | null
  /** Hints used by rule evaluation. Optional. */
  source?: string | null
  propertyZipCode?: string | null
  /**
   * Wave 148 (lane 148B — the captureContact injected-client contract): the client every assignment read rides. The door's
   * own gated client (service / session / a proof's in-memory client). Omitted → the service client (unchanged).
   */
  client?: { from: (table: string) => any }
}

export interface ResolveAgentForContactResult {
  agentId: string | null
  method:
    | "owner"
    | "solo_agent"
    | "rule"
    /** An admin-approved agent ZIP territory took it (wave 159 Y5, G159-N11). */
    | "territory"
    | "team_load_balance"
    | "team_lead"
    | "load_balance"
    | "manual_hold"
    | "none"
  ruleId?: string | null
  teamId?: string | null
}


/**
 * WAVE 150 (lane 150PU — "the creating USER owns what they create"; CLAUDE.md §3 supabase-js RESOLVES refusals). Every read
 * below used to be `const { data: x } = await …`: a REFUSED owner read looked exactly like "the owner left", a refused
 * rules read like "no rules", a refused team read like "an empty team" — and the contact was silently routed to SOMEBODY
 * ELSE (the load-balance fallback), away from the agent who created it. A refusal is not an answer: it throws with the
 * read's own reason, the door's capture fails loudly (captureContact surfaces it), and nobody is misrouted on a guess.
 */
function assignmentRead<T>(what: string, res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`resolveAgentForContact: ${what} read refused — ${res.error.message} (no agent picked on a guess)`)
  return res.data
}

const RULE_FIELDS =
  "id, brokerage_id, rule_type, conditions, agent_ids, team_id, priority, is_active, times_triggered"

export async function resolveAgentForContact(
  input: ResolveAgentForContactInput
): Promise<ResolveAgentForContactResult> {
  const supabase = (input.client ?? createServiceClient()) as ReturnType<typeof createServiceClient>
  const { brokerageId, ownerAgentId, source, propertyZipCode } = input
  let teamHint: string | null = input.teamId ?? null

  // 1. Caller-specified owner — verify it belongs to the brokerage before honoring.
  if (ownerAgentId) {
    const ownerAgent = assignmentRead("owner agent", await supabase
      .from("agents")
      .select("id, team_id, is_active")
      .eq("id", ownerAgentId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle())
    if (ownerAgent?.id && ownerAgent.is_active) {
      return { agentId: ownerAgent.id, method: "owner", teamId: ownerAgent.team_id ?? null }
    }
    // Owner unavailable (left / deactivated) — the contact stays with the
    // owner's TEAM: keep their team as the affinity for the steps below.
    if (ownerAgent?.team_id && !teamHint) teamHint = ownerAgent.team_id
  }

  // 2. SOLO TENANT — the one agent owns everything, ahead of rules and ahead of
  //    the brokerage default. Shared with Engine 2 so the guarantee holds on the
  //    lead side too; see lib/lead-assignment/solo-agent.ts.
  const soloOwner = await resolveSoloAgentOwner(supabase, brokerageId)
  if (soloOwner) {
    return { agentId: soloOwner, method: "solo_agent" }
  }

  // The tier is still needed below for the single-team shortcut.
  const planTier = await resolvePlanTier(supabase, brokerageId)

  // 2b. Team tier — a single-team brokerage gives every contact that team's
  //     affinity (rules + fallback then stay within the team).
  if (!teamHint && planTier === "team") {
    const onlyTeam = assignmentRead("single-team", await supabase
      .from("teams")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .is("deleted_at", null)
      .limit(2))
    if (onlyTeam?.length === 1) teamHint = onlyTeam[0].id
  }

  // 2c. TERRITORY (wave 159 round Y, lane Y5, G159-N11) — the SAME rung the lead resolver runs (tier-routing.ts territoryRung):
  //     an admin-approved agent ZIP territory, within the contact's team affinity when it has one. One loader, one pure decider
  //     (./routing-profiles.ts loadTerritoryClaimFacts, ./rule-matcher.ts decideTerritoryAssignment), so a lead and a contact
  //     in the same ZIP cannot come to different answers. A refused read throws (assignmentRead's rule: no pick on a guess);
  //     anything the territory cannot decide falls through to the rules below.
  {
    const facts = await loadTerritoryClaimFacts(supabase, brokerageId, propertyZipCode, { teamId: teamHint })
    if (!facts.ok) throw new Error(`resolveAgentForContact: ${facts.error} (no agent picked on a guess)`)
    const territory = decideTerritoryAssignment({ zip: propertyZipCode, onDate: new Date().toISOString().slice(0, 10), claims: facts.claims })
    if (territory.kind === "assign") return { agentId: territory.agentId, method: "territory", teamId: teamHint }
  }

  // 3. Assignment rules — evaluate in priority order. We have limited hints
  //    at contact-creation time (no score / urgency yet), so only condition
  //    types that match against source / zip will fire.
  const rules = assignmentRead("assignment_rules", await supabase
    .from("assignment_rules")
    .select(RULE_FIELDS)
    .eq("brokerage_id", brokerageId)
    .eq("is_active", true)
    .order("priority", { ascending: false }))

  // Team-scoped rules outrank brokerage-wide rules at equal priority and never
  // fire for a contact with a different team affinity (teamScopeAllows). A team
  // rule without explicit agent_ids routes within the team's active members.
  const ruleRows = ((rules ?? []) as Array<{
    id: string
    rule_type: string
    conditions: Record<string, unknown> | null
    agent_ids: string[] | null
    team_id: string | null
    priority: number
    times_triggered: number | null
  }>).sort((a, b) =>
    b.priority - a.priority !== 0
      ? b.priority - a.priority
      : Number(!!b.team_id) - Number(!!a.team_id),
  )

  for (const rule of ruleRows) {
    if (!teamScopeAllows(rule as never, teamHint)) continue
    if (!matchesContactConditions(rule.conditions ?? {}, { source, propertyZipCode })) continue

    let pool = rule.agent_ids ?? []
    if (pool.length === 0 && rule.team_id) {
      const members = assignmentRead("rule team members", await supabase
        .from("agents")
        .select("id")
        .eq("brokerage_id", brokerageId)
        .eq("team_id", rule.team_id)
        .eq("is_active", true))
      pool = ((members ?? []) as Array<{ id: string }>).map((m) => m.id)
    }
    if (pool.length === 0) continue

    // Same fix as Engine 2: every method other than round_robin used to be
    // pool[0]. At contact-creation time the only hints available are source and
    // ZIP (no score or persona yet), so an expertise rule will usually find no
    // match and fall back to capacity — which is the honest outcome, and still
    // far better than always handing the contact to the first agent listed.
    const pick = pickAgentForRule(
      rule as never,
      pool,
      { source, property_zip_code: propertyZipCode },
      await loadRoutingProfiles(supabase, brokerageId, pool),
    )

    if (pick.kind === "manual") {
      return { agentId: null, method: "manual_hold", ruleId: rule.id, teamId: rule.team_id ?? teamHint }
    }

    const candidate = pick.kind === "agent"
      ? pick.agentId
      : await selectAgentByCapacity(
          supabase, brokerageId, pick.candidates,
          await resolveBrokerageMaxLoad(supabase, brokerageId),
        )
    if (!candidate) continue

    // Verify the candidate is an active agent in the brokerage.
    const confirmed = assignmentRead("rule candidate", await supabase
      .from("agents")
      .select("id")
      .eq("id", candidate)
      .eq("brokerage_id", brokerageId)
      .eq("is_active", true)
      .maybeSingle())
    if (confirmed?.id) {
      return { agentId: confirmed.id, method: "rule", ruleId: rule.id, teamId: rule.team_id ?? teamHint }
    }
  }

  // CAPACITY CEILING — derived from the brokerage's active-agent headcount, the SAME tier
  // ceiling the Capacity Guardian enforces, so a fresh contact never piles onto someone
  // already at/over capacity (the guardian becomes PREVENTIVE, not just reactive). It is
  // resolved inside assignByDefaultMethod now, alongside the method itself, rather than
  // read here and passed down — the two belong together.

  // 3b. Team fallback — the contact has a team affinity: stay within the team.
  //     Capacity-aware load-balance among team members; if the team has no routable
  //     members, hand to the TEAM LEAD (teams.team_lead_id is users.id → agents row).
  if (teamHint) {
    const teamAgents = assignmentRead("team members", await supabase
      .from("agents")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .eq("team_id", teamHint)
      .eq("is_active", true)) as Array<{ id: string }> | null

    if (teamAgents?.length) {
      // The brokerage's configured default method, applied WITHIN the team —
      // a brokerage on round-robin rotates inside the team rather than
      // silently switching to load balancing just because the contact has a
      // team affinity.
      const teamPick = await assignByDefaultMethod(
        supabase, brokerageId, { source, property_zip_code: propertyZipCode },
        teamAgents.map((a) => a.id),
      )
      if (teamPick.held) {
        return { agentId: null, method: "manual_hold", teamId: teamHint }
      }
      if (teamPick.agentId) {
        return { agentId: teamPick.agentId, method: "team_load_balance", teamId: teamHint }
      }
    }

    const teamRow = assignmentRead("team lead", await supabase
      .from("teams")
      .select("team_lead_id")
      .eq("id", teamHint)
      .is("deleted_at", null)
      .maybeSingle())
    if (teamRow?.team_lead_id) {
      const leadAgent = assignmentRead("team lead agent", await supabase
        .from("agents")
        .select("id")
        .eq("user_id", teamRow.team_lead_id)
        .eq("brokerage_id", brokerageId)
        .eq("is_active", true)
        .maybeSingle())
      if (leadAgent?.id) {
        return { agentId: leadAgent.id, method: "team_lead", teamId: teamHint }
      }
    }
    // Team has nobody routable — fall through to brokerage-wide load balance.
  }

  // 4. THE DEFAULT — brokerages.default_assignment_method (m305). This step used
  //    to be hardcoded capacity-based load balancing, which meant the method
  //    deciding MOST assignments (every contact no rule matched) was the one the
  //    admin could not configure. It still defaults to load_balance, so
  //    behaviour is unchanged until someone chooses otherwise in Settings.
  const fallback = await assignByDefaultMethod(
    supabase, brokerageId, { source, property_zip_code: propertyZipCode },
  )

  if (fallback.held) {
    // The admin chose 'manual': hold for a person. This deliberately breaks the
    // old "no contact is ever left unrouted" invariant — it is a policy, so it
    // is reported as one rather than as a routing failure.
    return { agentId: null, method: "manual_hold" }
  }

  return fallback.agentId
    ? { agentId: fallback.agentId, method: "load_balance" }
    : { agentId: null, method: "none" }
}

// Only condition types that have useful values at contact-creation time.
// `min_score`, `urgency_levels`, etc. require enrichment that runs later.
function matchesContactConditions(
  conditions: Record<string, unknown>,
  hints: { source?: string | null; propertyZipCode?: string | null }
): boolean {
  for (const [key, value] of Object.entries(conditions)) {
    switch (key) {
      case "sources": {
        const sources = (value as string[]) ?? []
        if (!hints.source || !sources.includes(hints.source)) return false
        break
      }
      case "zip_codes": {
        const zips = (value as string[]) ?? []
        if (!hints.propertyZipCode || !zips.includes(hints.propertyZipCode)) return false
        break
      }
      // Score / urgency / motivation / persona conditions are skipped here —
      // contact-creation time doesn't have those signals yet. Rules that
      // require them simply won't match, which is correct behavior.
      default:
        break
    }
  }
  return true
}
