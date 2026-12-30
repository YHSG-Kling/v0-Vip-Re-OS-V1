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
import { teamScopeAllows, pickAgentForRule, decideTerritoryAssignment, territoryZip, type ClientNeeds } from "./rule-matcher"
import { selectAgentByCapacity, resolveBrokerageMaxLoad, type ClientPickReport } from "./capacity-pick"
// TOMBSTONE (orphan doctrine §1.3 — functionality already lives elsewhere).
// `toRoutingProfiles`, `ROUTING_PROFILE_COLUMNS` and the type `AgentProfileForRouting`
// were imported here and read by NOTHING in this file. The one shared profile loader,
// lib/lead-assignment/routing-profiles.ts:19 (loadRoutingProfiles), owns all three and
// is the survivor; this file calls it below. Deleting the leftover binding loses nothing.
import { loadRoutingProfiles, loadTerritoryClaimFacts } from "./routing-profiles"
import { assignByDefaultMethod } from "./default-assignment"
import { resolveSoloAgentOwner } from "./solo-agent"
import { resolvePlanTier } from "@/lib/billing/plan-tier"
import { resolvePayerOwner, type AdPayer, resolvePaidSourceOwner, type PaidSourceRef, type PaidTeam } from "./paid-source-owner"

export interface ResolveAgentForContactInput {
  brokerageId: string
  /** If the row already has an owner (e.g., agent-tagged form), use it. */
  ownerAgentId?: string | null
  /** Team affinity hint (team-tagged form / multi-location office capture). */
  teamId?: string | null
  /** Hints used by rule evaluation. Optional. */
  source?: string | null
  propertyZipCode?: string | null
  /** Wave 159 ZL — THE CLIENT'S OWN NEEDS, read by the them-first pick (never to exclude anybody): the language the client
   *  STATED (contacts.preferred_language — never inferred from a locale or a name), their timeline bucket, what they are
   *  (contacts.contact_type) and their property type. */
  preferredLanguage?: string | null
  timeline?: string | null
  contactType?: string | null
  propertyType?: string | null
  /**
   * Wave 148 (lane 148B — the captureContact injected-client contract): the client every assignment read rides. The door's
   * own gated client (service / session / a proof's in-memory client). Omitted → the service client (unchanged).
   */
  client?: { from: (table: string) => any }
  /** ROUTE TO WHO PAID (OI-W160-2): the paid click this person came from (./paid-source-owner.ts). */
  paidSource?: PaidSourceRef | null
  /** agents.id nobody may be picked from (the idle-lead re-route excludes the agent who did nothing). */
  excludeAgentIds?: string[]
}

export interface ResolveAgentForContactResult {
  agentId: string | null
  method:
    | "owner"
    | "paid_source"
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
  /** Wave 159 ZL — why this agent (or why nobody), in words, for the capture's assignment record. */
  reason?: string
  /** The paying team, when the payer's own routing was applied (the person never leaves it). */
  paidTeamId?: string | null
  /** Why a payer was passed over (the rules decided), for the capture's record. */
  paidNote?: string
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
  if (!input.paidSource) return resolveByRungs(input, null)
  const supabase = (input.client ?? createServiceClient()) as ReturnType<typeof createServiceClient>
  const paid = await resolvePaidSourceOwner(supabase, input.brokerageId, input.paidSource)
  if (paid.kind === "error") throw new Error(`resolveAgentForContact: ${paid.error} (no agent picked on a guess)`)
  // The payer's claim outranks the door's owner hint: they bought this click.
  if (paid.kind === "agent") return { agentId: paid.agentId, method: "paid_source", reason: paid.reason }
  if (paid.kind === "none") {
    const routed = await resolveByRungs(input, null)
    const assignee = routed.agentId ? `assigned: agent ${routed.agentId}` : "nobody assigned — brokerage lead desk"
    return paid.note ? { ...routed, paidNote: paid.note, reason: `${routed.reason ?? routed.method}; ${paid.note}; ${assignee}` } : routed
  }
  const scoped = await resolveByRungs({ ...input, teamId: paid.teamId }, paid)
  return { ...scoped, teamId: paid.teamId, paidTeamId: paid.teamId, reason: `${paid.reason}; ${scoped.reason ?? scoped.method}` }
}

/** The one rung ladder. `paidTeam` narrows every rung to the team that paid. */
/**
 * THE IDLE-LEAD RE-ROUTE (./paid-lead-watch.ts): the same payer rules and the same rungs as the first routing, minus the agent
 * who did nothing. A team-paid person never leaves the team; nobody left means nobody.
 */
export async function resolvePaidReroute(
  input: ResolveAgentForContactInput & { payer: AdPayer | null; adCampaignId: string; excludeAgentIds: string[] },
): Promise<ResolveAgentForContactResult> {
  const supabase = (input.client ?? createServiceClient()) as ReturnType<typeof createServiceClient>
  const owner = input.payer ? await resolvePayerOwner(supabase, input.brokerageId, input.payer, input.adCampaignId) : null
  if (owner?.kind === "error") throw new Error(`resolvePaidReroute: ${owner.error} (no agent picked on a guess)`)
  // An agent-paid person goes back to who paid, never into a rotation.
  if (owner?.kind === "agent" && !input.excludeAgentIds.includes(owner.agentId)) return { agentId: owner.agentId, method: "paid_source", reason: owner.reason }
  if (owner?.kind !== "team") return resolveByRungs(input, null)
  const scope = { ...owner, memberIds: owner.memberIds.filter((id) => !input.excludeAgentIds.includes(id)) }
  if (scope.memberIds.length === 0) return { agentId: null, method: "none", reason: "nobody else in the paying team" }
  return resolveByRungs({ ...input, teamId: owner.teamId }, scope)
}

async function resolveByRungs(
  input: ResolveAgentForContactInput, paidTeam: PaidTeam | null,
): Promise<ResolveAgentForContactResult> {
  const supabase = (input.client ?? createServiceClient()) as ReturnType<typeof createServiceClient>
  const { brokerageId, ownerAgentId, source, propertyZipCode } = input
  let teamHint: string | null = input.teamId ?? null
  const needs: ClientNeeds = {
    property_zip_code: propertyZipCode ?? null,
    preferred_language: input.preferredLanguage ?? null,
    timeline: input.timeline ?? null,
    contact_type: input.contactType ?? null,
    property_type: input.propertyType ?? null,
  }
  const hints = { source, ...needs }
  const excluded = (id: string) => !!input.excludeAgentIds?.includes(id)
  /** A refusal inside a default-method pick is a refusal here too (the wave-150 contract above): thrown, never a guess. */
  const refusedPick = (error: string): never => { throw new Error(`resolveAgentForContact: ${error} (no agent picked on a guess)`) }

  // 1. Caller-specified owner — verify it belongs to the brokerage before honoring.
  if (ownerAgentId) {
    const ownerAgent = assignmentRead("owner agent", await supabase
      .from("agents")
      .select("id, team_id, is_active")
      .eq("id", ownerAgentId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle())
    if (ownerAgent?.id && ownerAgent.is_active && (!paidTeam || paidTeam.memberIds.includes(ownerAgent.id))) {
      return { agentId: ownerAgent.id, method: "owner", teamId: ownerAgent.team_id ?? null, reason: "the agent who already owns this person keeps them" }
    }
    // Owner unavailable (left / deactivated) — the contact stays with the
    // owner's TEAM: keep their team as the affinity for the steps below.
    if (ownerAgent?.team_id && !teamHint && !paidTeam) teamHint = ownerAgent.team_id
  }

  // 2. SOLO TENANT — the one agent owns everything, ahead of rules and ahead of
  //    the brokerage default. Shared with Engine 2 so the guarantee holds on the
  //    lead side too; see lib/lead-assignment/solo-agent.ts.
  const soloOwner = await resolveSoloAgentOwner(supabase, brokerageId)
  if (soloOwner && !paidTeam && !excluded(soloOwner)) {
    return { agentId: soloOwner, method: "solo_agent", reason: "the brokerage's single agent owns every contact" }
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
    const facts = await loadTerritoryClaimFacts(supabase, brokerageId, propertyZipCode, { teamId: teamHint, ...(paidTeam ? { agentIds: paidTeam.memberIds } : {}) })
    if (!facts.ok) throw new Error(`resolveAgentForContact: ${facts.error} (no agent picked on a guess)`)
    const territory = decideTerritoryAssignment({ zip: propertyZipCode, onDate: new Date().toISOString().slice(0, 10), claims: facts.claims })
    if (territory.kind === "assign" && !excluded(territory.agentId) && (!paidTeam || paidTeam.memberIds.includes(territory.agentId))) return { agentId: territory.agentId, method: "territory", teamId: teamHint, reason: territory.reason }
    // Wave 159 ZL (Z11 territory collision) — the same deterministic tie-break the lead resolver uses (tier-routing territoryRung):
    // the tenant's default method among ONLY the tied agents, them-first; a Manual default keeps the fall-through.
    if (territory.kind === "fall_through" && territory.why === "overlap" && (territory.tiedAgentIds?.length ?? 0) > 1) {
      const tie = await assignByDefaultMethod(supabase, brokerageId, hints, territory.tiedAgentIds)
      if (tie.error) refusedPick(tie.error)
      if (tie.agentId && !excluded(tie.agentId) && (!paidTeam || paidTeam.memberIds.includes(tie.agentId))) {
        return {
          agentId: await coveredBy(supabase, tie.agentId, paidTeam?.memberIds), method: "territory", teamId: teamHint,
          reason: `territory collision: ZIP ${territoryZip(propertyZipCode)} is in ${territory.tiedAgentIds!.length} agents' approved territories at the same priority; the brokerage's default method broke the tie among only those agents — ${tie.reason ?? "picked by the default method"}`,
        }
      }
    }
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
    // A paying team's OWN rules decide before any brokerage rule, whatever its priority.
    paidTeam && !a.team_id !== !b.team_id
      ? Number(!!b.team_id) - Number(!!a.team_id)
      : b.priority - a.priority !== 0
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
    // Filtered, never widened: a brokerage rule naming nobody of the paying team does not turn into "the whole team".
    if (paidTeam) pool = pool.filter((id) => paidTeam.memberIds.includes(id))
    pool = pool.filter((id) => !excluded(id))
    if (pool.length === 0) continue

    // Same fix as Engine 2: every method other than round_robin used to be
    // pool[0]. At contact-creation time the only hints available are source and
    // ZIP (no score or persona yet), so an expertise rule will usually find no
    // match and fall back to capacity — which is the honest outcome, and still
    // far better than always handing the contact to the first agent listed.
    const profiles = await loadRoutingProfiles(supabase, brokerageId, pool)
    const pick = pickAgentForRule(rule as never, pool, hints, profiles)

    if (pick.kind === "manual") {
      return { agentId: null, method: "manual_hold", ruleId: rule.id, teamId: rule.team_id ?? teamHint }
    }

    // Wave 159 ZL — the shared capacity picker asked them-first (the client's needs before agent load), with its words.
    const chosen: ClientPickReport & { agentId: string | null } = pick.kind === "agent"
      ? { agentId: pick.agentId, explanation: "round robin — the next agent in the rule's rotation", unreadable: [] }
      : { agentId: null, explanation: "", unreadable: [] }
    if (pick.kind !== "agent") {
      chosen.agentId = await selectAgentByCapacity(
        supabase, brokerageId, pick.candidates,
        await resolveBrokerageMaxLoad(supabase, brokerageId),
        { needs, profiles, report: chosen },
      )
    }
    if (!chosen.agentId && chosen.unreadable.length > 0) refusedPick(chosen.explanation)
    const candidate = chosen.agentId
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
      return { agentId: await coveredBy(supabase, confirmed.id, paidTeam?.memberIds), method: "rule", ruleId: rule.id, teamId: rule.team_id ?? teamHint, reason: `matched an assignment rule — ${chosen.explanation}` }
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
    const teamAgents = (assignmentRead("team members", await supabase
      .from("agents")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .eq("team_id", teamHint)
      .eq("is_active", true)) as Array<{ id: string }> | null)?.filter((a) => !excluded(a.id))

    if (teamAgents?.length) {
      // The brokerage's configured default method, applied WITHIN the team —
      // a brokerage on round-robin rotates inside the team rather than
      // silently switching to load balancing just because the contact has a
      // team affinity.
      const teamPick = await assignByDefaultMethod(
        supabase, brokerageId, hints,
        teamAgents.map((a) => a.id),
      )
      if (teamPick.error) refusedPick(teamPick.error)
      if (teamPick.held) {
        return { agentId: null, method: "manual_hold", teamId: teamHint, reason: "the default method is Manual — held for a person to place" }
      }
      if (teamPick.agentId) {
        return { agentId: await coveredBy(supabase, teamPick.agentId, paidTeam?.memberIds), method: "team_load_balance", teamId: teamHint, reason: `the default method, within the team — ${teamPick.reason ?? ""}`.trim() }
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
      if (leadAgent?.id && !excluded(leadAgent.id)) {
        return { agentId: leadAgent.id, method: "team_lead", teamId: teamHint, reason: "no routable team member — the team lead takes it" }
      }
    }
    // Team has nobody routable — fall through to brokerage-wide load balance.
  }

  // A paid team's person never leaves the team: nobody to take them means they are parked for a person, not widened.
  if (paidTeam) return { agentId: null, method: "manual_hold", teamId: teamHint, reason: "nobody in the paying team could take this person — parked with the brokerage" }

  // 4. THE DEFAULT — brokerages.default_assignment_method (m305). This step used
  //    to be hardcoded capacity-based load balancing, which meant the method
  //    deciding MOST assignments (every contact no rule matched) was the one the
  //    admin could not configure. It still defaults to load_balance, so
  //    behaviour is unchanged until someone chooses otherwise in Settings.
  let others: string[] | undefined
  if (input.excludeAgentIds?.length) {
    const rows = assignmentRead("the agents left to pick from", await supabase.from("agents").select("id").eq("brokerage_id", brokerageId).eq("is_active", true)) as Array<{ id: string }> | null
    others = (rows ?? []).map((a) => a.id).filter((id) => !excluded(id))
    if (others.length === 0) return { agentId: null, method: "none", reason: "no other active agent" }
  }
  const fallback = await assignByDefaultMethod(supabase, brokerageId, hints, others)
  if (fallback.error) refusedPick(fallback.error)

  if (fallback.held) {
    // The admin chose 'manual': hold for a person. This deliberately breaks the
    // old "no contact is ever left unrouted" invariant — it is a policy, so it
    // is reported as one rather than as a routing failure.
    return { agentId: null, method: "manual_hold", reason: "the default method is Manual — held for a person to place" }
  }

  return fallback.agentId
    ? { agentId: await coveredBy(supabase, fallback.agentId), method: "load_balance", reason: fallback.reason ?? "the brokerage's default method" }
    : { agentId: null, method: "none", reason: "no active agent could take this person" }
}

/**
 * AVAILABILITY (wave 159, round Z, lane ZL — Z10 "… round-robin and availability"). An agent on leave never silently collects a
 * new contact: the same one-hop coverage redirect the lead path applies (lib/agents/coverage-mode.ts redirectForCoverage — an
 * ACTIVE cover in the SAME brokerage, else the original pick). Not applied to the owner rung: a person's existing agent keeps them.
 */
async function coveredBy(supabase: { from: (table: string) => any }, agentId: string, within?: string[]): Promise<string> {
  const { redirectForCoverage } = await import("@/lib/agents/coverage-mode")
  const redirected = await redirectForCoverage(supabase as never, agentId)
  // The coverage hop never leaves a paying team.
  return redirected && (!within || within.includes(redirected)) ? redirected : agentId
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
