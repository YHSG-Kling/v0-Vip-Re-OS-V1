// lib/lead-assignment/tier-routing.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE ONE TIER-AWARE ASSIGNMENT RESOLVER. A LEAD BELONGS TO THE BROKERAGE UNTIL
// THIS FILE DECIDES WHOSE IT IS.
//
// OWNER RULING, verbatim:
//
//   "agents can't claim leads when they can only see contacts. brokerage admins
//    can auto assign to team leads and/or agents manually but agent assignment
//    should be auto assigned when positive feedback is received from the
//    brokerages agent assignment settings. if solo agent, all leads get
//    autoassigned to them. if team lead subscription, team lead has agent
//    assignment settings. in team or solo agent subscription, they can have an
//    admin that sees everything since a brokerage id needs to be created for
//    their subscription."
//
// Four tiers, one function, and the tier decides WHOSE SETTINGS apply:
//
//   solo_agent      the tenant's single agent. No settings are consulted at all —
//                   there is nobody else to route to, and a 'manual' default
//                   would hold the founder's own leads for the founder to place.
//   team            the TEAM LEAD's settings, applied WITHIN the team. Resolved
//                   through teams.team_lead_id (users.id → agents.user_id — the
//                   two id spaces are DISJOINT and this is the only crossing).
//   brokerage       the brokerage admin's settings, across the whole roster.
//   multi_location  ditto. (Office scoping rides assignment_rules.team_id, which
//                   already outranks brokerage-wide rules at equal priority.)
//
// ── WHERE "THE BROKERAGE'S AGENT ASSIGNMENT SETTINGS" LIVE ───────────────────
//
// MEASURED on the live database before writing this: `brokerage_settings` has
// ZERO rows for either brokerage, and its `settings` jsonb carries nothing about
// assignment. The settings that exist and have writers are two COLUMNS with
// VALIDATED CHECKs:
//
//   brokerages.default_assignment_method   (m305) — the policy for every lead no
//                                          rule covers, i.e. most of them
//   assignment_rules (per brokerage, optionally per team) — the exceptions
//
// So no new column and no new jsonb key is introduced here. A tier does not get
// its own settings store; it gets its own POOL and its own decision about who
// may edit the one store. On a team-tier tenant the team lead IS a tenant admin
// (team_lead is in TENANT_ADMIN_USER_TYPES, lib/auth/resolve-user-role.ts), so
// "the team lead has agent assignment settings" is already true of the surfaces —
// what was missing is that the ROUTER ignored the team entirely.
//
// ── WHAT A TIER IS READ FROM, AND WHAT HAPPENS WITH NO SUBSCRIPTION ROW ──────
//
// resolvePlanTier (lib/billing/plan-tier.ts) — `brokerages.plan_tier`, the column
// with writers, CHECK-constrained to exactly the four tier names, defaulting to
// 'solo_agent'. `subscriptions` holds ZERO rows on this database, so a resolver
// that read the subscription would decide nothing for every live tenant. The
// subscription is consulted only to fill a NULL plan_tier, and the floor is
// 'solo_agent' — the TIGHTEST tier, so a mis-tagged tenant is never handed a
// wider pool than it pays for.
//
// ── ONE VOCABULARY IN THE LEDGER ────────────────────────────────────────────
//
// m489 aligned assignment_log.assignment_method to the same five methods
// assignment_rules.rule_type and brokerages.default_assignment_method carry, plus
// two log-only owners (solo_agent, team_lead). It deliberately does NOT admit the
// router's DECORATED strings ('default_load_balance', 'geo_based_no_match',
// 'team_round_robin', '…_coverage'). Before m489 the ledger refused those AND
// 'solo_agent', 'geo_based', 'specialization' outright — and the insert in
// lib/kernel/lead-acquisition-handlers.ts:413 is not destructured, so supabase-js
// resolved the refusal and every such assignment wrote NO ledger row, silently.
// normalizeAssignmentMethod below is the one place the split happens: method into
// `assignment_method`, attribution into `routing_reason`.
//
// ── THE MAILBOX-OWNER RULE (wave 86 lane 86A2; the RULE since wave 87 lane 87A) ─────────────────
//
// A lead that landed RAW from an AGENT's or TEAM LEAD's mailbox (wave 86: "yes all mailboxes should be
// configured the same.") goes back to that mailbox's owner at assignment (wave 87: "since the email was
// from the agents' mailbox, it should lead back to the agent.") — a rung of THIS resolver, ahead of the
// rule pass on the team and brokerage tiers. It FALLS THROUGH to the rules below only when the owner is
// inactive / no longer in this brokerage, off the team's board, or on an open book transfer whose
// covering agent cannot take it (an open transfer with an able covering agent routes to THAT agent), or
// a read is refused, or when the brokerage has switched the rung OFF (wave 88 lane 88A restored the
// Settings → Lead Routing switch as an option, DEFAULT ON). No capacity fall-through (retired in 87A). The decision
// and its facts live in ./mailbox-owner-preference.ts; the ledger method is 'rule_match' (CHECK-legal —
// no migration) with the attribution in routing_reason.

import type { createServiceClient } from "@/lib/supabase/service"
import { resolvePlanTier, FALLBACK_TIER, type PlanTier } from "@/lib/billing/plan-tier"
import { resolveSoloAgentOwner } from "./solo-agent"
import { assignByDefaultMethod } from "./default-assignment"
import { isLeadRejected } from "@/app/types/lead-management"
import { evaluateAssignmentEligibility, assignmentOptOut, LEAD_OPT_OUT_COLUMNS, type LeadRoutingHints, type LeadOptOutFacts } from "./rule-matcher"
import { handleLeadAssigned } from "@/lib/kernel/lead-acquisition-handlers"
import { decideMailboxOwnerPreference, loadMailboxOwnerFacts } from "./mailbox-owner-preference"
import { decideTerritoryAssignment, territoryZip } from "./rule-matcher"
import { loadTerritoryClaimFacts } from "./routing-profiles"
import { resolvePaidSourceOwner, paidSourceFromPageUrl, type PaidSourceDecision } from "./paid-source-owner"

type Svc = ReturnType<typeof createServiceClient>

// ─── LEDGER VOCABULARY ───────────────────────────────────────────────────────

/** EXACTLY the values assignment_log_assignment_method_check admits after m489.
 *  Verified against the live constraint; a value added here without a migration
 *  produces a refused insert that supabase-js resolves, i.e. a silent data loss. */
export const ASSIGNMENT_LOG_METHODS = [
  "round_robin",
  "load_balance",
  "geo_based",
  "specialization",
  "manual",
  "rule_match",
  "ai_recommendation",
  "solo_agent",
  "team_lead",
] as const
export type AssignmentLogMethod = (typeof ASSIGNMENT_LOG_METHODS)[number]

// Module-private since 2026-09-07 — no importer outside this file (lane O / opposite-missing cascade).
function isAssignmentLogMethod(v: string | null | undefined): v is AssignmentLogMethod {
  return !!v && (ASSIGNMENT_LOG_METHODS as readonly string[]).includes(v)
}

/**
 * PURE — split the router's decorated method string into the LEDGER METHOD and
 * the human attribution that goes with it.
 *
 * The decorations, all of which exist in the tree today:
 *   `default_<m>`   the brokerage-wide policy ran, not a rule (default-assignment.ts:97)
 *   `team_<m>`      a team-scoped rule ran (assignment-engine.ts:138)
 *   `<m>_no_match`  the expertise/geo narrow found nobody; the whole pool was used
 *   `<m>_coverage`  coverage mode redirected the pick to a covering agent
 *
 * `team_lead` is a METHOD, not a decorated `lead` — it is checked before the
 * `team_` prefix is stripped, or the team cascade's last rung would be recorded
 * as a method called "lead" that no constraint admits.
 */
// Module-private since 2026-09-07 — no importer outside this file (lane O / opposite-missing cascade).
function normalizeAssignmentMethod(decorated: string): {
  method: AssignmentLogMethod
  detail: string[]
} {
  const detail: string[] = []
  let s = String(decorated ?? "").trim()

  if (s === "team_lead") return { method: "team_lead", detail: [] }

  if (s.startsWith("default_")) {
    s = s.slice("default_".length)
    detail.push("chosen by the brokerage-wide default policy, not by a rule")
  } else if (s.startsWith("team_")) {
    s = s.slice("team_".length)
    detail.push("chosen by a team-scoped rule")
  }

  // Coverage is appended LAST by the engine, so it is stripped FIRST.
  if (s.endsWith("_coverage")) {
    s = s.slice(0, -"_coverage".length)
    detail.push("redirected to a covering agent (coverage mode)")
  }
  if (s.endsWith("_no_match")) {
    s = s.slice(0, -"_no_match".length)
    detail.push("no candidate matched the narrow; the whole pool was used")
  }

  if (isAssignmentLogMethod(s)) return { method: s, detail }

  // An unrecognized method is recorded as a rule match with the raw string kept —
  // losing it in the ledger is exactly the failure m489 exists to end.
  detail.push(`unrecognized router method: ${decorated}`)
  return { method: "rule_match", detail }
}

// ─── THE DECISION ────────────────────────────────────────────────────────────

interface TierRoutingDecision {
  tier: PlanTier
  /** agents.id — NEVER users.id. leads.agent_id and assignment_log.agent_id both FK agents(id). */
  agentId: string | null
  /** CHECK-legal assignment_log.assignment_method. */
  method: AssignmentLogMethod
  /** assignment_log.routing_reason — the attribution the method column cannot carry. */
  routingReason: string
  ruleId: string | null
  /** A policy deliberately assigned nobody. NOT a routing failure. */
  held: boolean
  error?: string
  /** A paying team's board — the coverage hop stays inside it. */
  within?: string[]
  /** A paid click decided it (any payer): the recommender never replaces the pick. */
  paid?: boolean
  /** The paid rule was skipped: the record also names who was assigned. */
  paidNote?: boolean
}

/** The one non-deleted team a team-tier tenant routes through. */
async function resolveTenantTeam(
  supabase: Svc,
  brokerageId: string,
): Promise<{ id: string; teamLeadUserId: string | null; multiple: boolean } | null> {
  const { data, error } = await supabase
    .from("teams")
    .select("id, team_lead_id, created_at")
    .eq("brokerage_id", brokerageId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true })

  // supabase-js RESOLVES a refused query — a swallowed error here would be
  // indistinguishable from "this tenant has no team", and those must not be
  // the same answer.
  if (error) return null
  const rows = (data ?? []) as Array<{ id: string; team_lead_id: string | null }>
  if (rows.length === 0) return null
  return { id: rows[0].id, teamLeadUserId: rows[0].team_lead_id, multiple: rows.length > 1 }
}

/** teams.team_lead_id is users.id. agents.id and users.id are DISJOINT spaces —
 *  this is the crossing, through agents.user_id, pinned to the tenant. */
async function resolveTeamLeadAgentId(
  supabase: Svc,
  brokerageId: string,
  teamLeadUserId: string | null,
): Promise<string | null> {
  if (!teamLeadUserId) return null
  const { data, error } = await supabase
    .from("agents")
    .select("id")
    .eq("user_id", teamLeadUserId)
    .eq("brokerage_id", brokerageId)
    .eq("is_active", true)
    .maybeSingle()
  if (error) return null
  return (data as { id?: string } | null)?.id ?? null
}

async function activeTeamMembers(supabase: Svc, brokerageId: string, teamId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from("agents")
    .select("id")
    .eq("brokerage_id", brokerageId)
    .eq("team_id", teamId)
    .eq("is_active", true)
  if (error) return []
  return ((data ?? []) as Array<{ id: string }>).map((a) => a.id)
}

/**
 * TERRITORY RUNG (wave 159 round Y, lane Y5, gate G159-N11; manager: data_steward). An admin-APPROVED agent ZIP territory
 * (Settings → Territories: the claim, and its routing terms in the versioned tenant policy `territory_routing`) takes the lead,
 * within the tier's routing pool — after the mailbox-owner rung, ahead of the assignment rules. The decision is the pure
 * decideTerritoryAssignment (./rule-matcher.ts): the lead's ZIP picks the claim and NOTHING else about the lead is read.
 * When it cannot pick (no usable ZIP, no claim, not approved, out of its dates, wrong office, an equal-priority OVERLAP, nobody
 * available) the lead falls through to the rules → the default method → a person, and when the ZIP is claimed the finding is
 * appended to routing_reason (`note`). A refused read HOLDS the lead for a person — never a pick on facts nobody saw.
 */
async function territoryRung(
  supabase: Svc,
  brokerageId: string,
  lead: LeadRoutingHints & { id: string },
  pool: { agentIds?: string[] | null },
): Promise<{ kind: "assign"; agentId: string; reason: string } | { kind: "hold"; reason: string } | { kind: "none"; note: string }> {
  const facts = await loadTerritoryClaimFacts(supabase, brokerageId, lead.property_zip_code, pool)
  if (!facts.ok) return { kind: "hold", reason: `territory: ${facts.error} — held for a person rather than routed on a guess` }
  const d = decideTerritoryAssignment({ zip: lead.property_zip_code, onDate: new Date().toISOString().slice(0, 10), claims: facts.claims })
  if (d.kind === "assign") return { kind: "assign", agentId: d.agentId, reason: d.reason }
  // TERRITORY COLLISION (wave 159, round Z, lane ZL — Z11): two or more agents' approved territories tie on this ZIP. The tie is
  // broken DETERMINISTICALLY by the tenant's own default method applied among ONLY the tied agents (in claim order), and the
  // pick is the them-first one (the client's needs, then load, then claim order) — with the reason in the ledger. A tenant whose
  // default is Manual keeps the round-Y answer: nobody is picked, the lead falls through and is held for a person. A read the
  // tie-break needed that was refused HOLDS (fail closed) — never a guess.
  if (d.why === "overlap" && (d.tiedAgentIds?.length ?? 0) > 1) {
    const tie = await assignByDefaultMethod(supabase, brokerageId, lead, d.tiedAgentIds)
    if (tie.error) return { kind: "hold", reason: `${d.reason}; the tie could not be broken (${tie.error}) — held for a person rather than routed on a guess` }
    if (tie.agentId) {
      const how = tie.method.replace(/^default_/, "").replace(/_/g, " ")
      return {
        kind: "assign", agentId: tie.agentId,
        reason: `territory collision: ZIP ${territoryZip(lead.property_zip_code)} is in ${d.tiedAgentIds!.length} agents' approved territories at the same priority; the brokerage's default method (${how}) broke the tie among only those agents — ${tie.reason ?? "picked by the default method"}`,
      }
    }
  }
  // No claim on the ZIP (or no ZIP): the territory had nothing to say, and every existing reason stays as it was.
  return { kind: "none", note: d.why === "no_zip" || d.why === "no_territory" ? "" : `; ${d.reason}` }
}

/**
 * THE resolver. Decides WHO gets the lead, from the tenant's TIER and the
 * settings that tier makes authoritative. Pure decision — no writes, no
 * lifecycle, no contact. autoAssignLead below is what commits it.
 *
 * Exported so the assignment-rules settings page and the simulator can ask
 * "who would this go to" without assigning anybody.
 */
// Module-private since 2026-09-07 — no importer outside this file (lane O / opposite-missing cascade).
async function resolveTierRouting(
  supabase: Svc,
  brokerageId: string,
  lead: LeadRoutingHints & { id: string; source_page_url?: string | null; created_at?: string | null },
): Promise<TierRoutingDecision> {
  // ROUTE TO WHO PAID (OI-W160-2) — asked first; a lead nobody paid for is routed exactly as before.
  const tagged = paidSourceFromPageUrl(lead.source_page_url)
  const ref = tagged ? { ...tagged, capturedAt: lead.created_at ?? null } : null
  const paid: PaidSourceDecision = ref ? await resolvePaidSourceOwner(supabase, brokerageId, ref) : { kind: "none", note: "" }
  const tier = await resolvePlanTier(supabase, brokerageId)
  if (paid.kind === "error") return { tier, agentId: null, method: "manual", ruleId: null, held: true, routingReason: `${paid.error} — held for a person rather than routed on a guess` }
  const note = paid.kind === "none" ? paid.note : ""
  if (paid.kind === "agent") return { tier, agentId: paid.agentId, method: "rule_match", ruleId: null, held: false, routingReason: paid.reason, paid: true }
  const decision = await resolveByTier(supabase, brokerageId, lead, paid.kind === "team" ? paid : null)
  if (paid.kind === "team") return { ...decision, paid: true, within: paid.memberIds, routingReason: `${paid.reason}; ${decision.routingReason}` }
  return { ...decision, paid: paid.paid, paidNote: !!note, routingReason: note ? `${decision.routingReason}; ${note}` : decision.routingReason }
}

async function resolveByTier(
  supabase: Svc,
  brokerageId: string,
  lead: LeadRoutingHints & { id: string },
  paidTeam: Extract<PaidSourceDecision, { kind: "team" }> | null,
): Promise<TierRoutingDecision> {
  const tier = await resolvePlanTier(supabase, brokerageId)

  const none = (method: AssignmentLogMethod, routingReason: string): TierRoutingDecision => ({
    tier, agentId: null, method, routingReason, ruleId: null, held: false,
  })

  // ── TIER 1: SOLO AGENT ─────────────────────────────────────────────────────
  // "if solo agent, all leads get autoassigned to them." No settings consulted:
  // there is nobody else, and brokerages.default_assignment_method='manual'
  // would otherwise hold the founder's own leads for the founder to place.
  if (tier === "solo_agent" && !paidTeam) {
    // Wave 150 (150PU): the owner read now THROWS on a refusal — said here as a refusal, never as "no agents row yet".
    let owner: string | null
    try { owner = await resolveSoloAgentOwner(supabase, brokerageId) } catch (e) {
      return none("solo_agent", `solo_agent tier but the owner read was refused — nothing assigned on a guess (${e instanceof Error ? e.message : String(e)})`)
    }
    if (owner) {
      return {
        tier, agentId: owner, method: "solo_agent", ruleId: null, held: false,
        routingReason: "solo_agent tier — the tenant's single agent owns every lead; assignment settings are not consulted",
      }
    }
    return none("solo_agent", "solo_agent tier but the brokerage has no active agents row yet (provisioning gap)")
  }

  // The rule pass is shared with Engine 2 and the governance rail so the broker's
  // configured method applies wherever a lead is routed. Imported lazily: this
  // module is what assignment-engine.ts delegates TO, so a static import would
  // close a module cycle at evaluation time.
  const { resolveAgentByRules } = await import("./assignment-engine")

  // ── TIER 2: TEAM ───────────────────────────────────────────────────────────
  // "if team lead subscription, team lead has agent assignment settings."
  // The team lead's settings are the tenant's settings (they are a tenant admin);
  // what the tier changes is the POOL — the team's own board, never the whole
  // agents table. A team-tier tenant that somehow has extra agents rows outside
  // the team must not receive its leads.
  if (tier === "team" || paidTeam) {
    const team = paidTeam ? { id: paidTeam.teamId, teamLeadUserId: paidTeam.teamLeadUserId, multiple: false } : await resolveTenantTeam(supabase, brokerageId)
    if (team) {
      const pool = paidTeam ? paidTeam.memberIds : await activeTeamMembers(supabase, brokerageId, team.id)
      const scopeNote = team.multiple
        ? ` (tenant carries more than one team; the oldest, ${team.id}, is the routing team)`
        : ""

      // MAILBOX-OWNER RULE (wave 86 rung; wave 87 made it the rule — the owner, or the agent covering
      // their book on an open transfer) — ahead of the rules, within the team's board only.
      const teamLeadAgentId = await resolveTeamLeadAgentId(supabase, brokerageId, team.teamLeadUserId)
      const mailboxPref = decideMailboxOwnerPreference(
        await loadMailboxOwnerFacts(supabase, brokerageId, lead.id, { memberIds: pool, teamLeadAgentId }),
      )
      if (mailboxPref.prefer) {
        return {
          tier, agentId: mailboxPref.agentId, method: "rule_match", ruleId: null, held: false,
          routingReason: `team tier${scopeNote} — ${mailboxPref.reason}`,
        }
      }

      // TERRITORY RUNG (wave 159 Y5, G159-N11) — an approved agent ZIP territory, within the team's board only.
      const territory = await territoryRung(supabase, brokerageId, lead, { agentIds: pool })
      if (territory.kind === "assign") {
        return { tier, agentId: territory.agentId, method: "geo_based", ruleId: null, held: false, routingReason: `team tier${scopeNote} — ${territory.reason}` }
      }
      if (territory.kind === "hold") {
        return { tier, agentId: null, method: "manual", ruleId: null, held: true, routingReason: `team tier${scopeNote} — ${territory.reason}` }
      }
      const tNote = territory.note

      // Rules first — a team lead's explicit rule outranks their default policy.
      const ruled = await resolveAgentByRules(supabase, brokerageId, lead as never, paidTeam)
      if (ruled.error) {
        return { ...none("load_balance", `team tier — rule pass failed: ${ruled.error}`), error: ruled.error }
      }
      if (ruled.held) {
        return {
          tier, agentId: null, method: "manual", ruleId: ruled.ruleId, held: true,
          routingReason: `${ruled.reason ?? "a matched rule is set to manual — the lead is held for the team lead to route"}${tNote}`,
        }
      }
      // TEAMS SEE ONLY THEIR OWN BOARD: a rule that picks someone outside the
      // team is ignored rather than obeyed. Obeying it would hand a team-tier
      // tenant's lead to an agents row that is not on the team.
      if (ruled.agentId && pool.includes(ruled.agentId)) {
        const n = normalizeAssignmentMethod(ruled.method ?? "rule_match")
        return {
          tier, agentId: ruled.agentId, method: n.method, ruleId: ruled.ruleId, held: false,
          routingReason: [`team tier${scopeNote} — matched rule, routed within the team${tNote}`, ...n.detail, ...(ruled.reason ? [ruled.reason] : [])].join("; "),
        }
      }
      const rejectedNote = ruled.agentId
        ? "; a matched rule picked an agent outside the team and was ignored"
        : ""

      // The team lead's DEFAULT method, applied WITHIN the team.
      if (pool.length > 0) {
        const pick = await assignByDefaultMethod(supabase, brokerageId, lead, pool)
        if (pick.error) {
          // Wave 159 ZL — a refused settings / workload read is NOT the team lead's Manual policy, and NOT a reason to hand the
          // lead to the team lead either: it stays in the queue, held, and the words say why.
          return {
            tier, agentId: null, method: "manual", ruleId: null, held: true,
            routingReason: `team tier${scopeNote} — ${pick.error}; nobody was assigned on a guess — held for a person${rejectedNote}${tNote}`,
          }
        }
        if (pick.held) {
          return {
            tier, agentId: null, method: "manual", ruleId: null, held: true,
            routingReason: `team tier${scopeNote} — the team lead's default method is Manual; the lead is held for a person${rejectedNote}${tNote}`,
          }
        }
        if (pick.agentId) {
          const n = normalizeAssignmentMethod(pick.method)
          return {
            tier, agentId: pick.agentId, method: n.method, ruleId: null, held: false,
            routingReason: [`team tier${scopeNote} — the team lead's default method, applied within the team${rejectedNote}${tNote}`, ...n.detail, ...(pick.reason ? [pick.reason] : [])].join("; "),
          }
        }
      }

      // Nobody on the team is routable → the TEAM LEAD themselves. Same last
      // rung the contact resolver already uses (contact-assignment.ts:243), so
      // leads and contacts cannot disagree about who catches the overflow.
      const leadAgentId = teamLeadAgentId // resolved once above (the mailbox-owner board check reads it too)
      if (leadAgentId) {
        return {
          tier, agentId: leadAgentId, method: "team_lead", ruleId: null, held: false,
          routingReason: `team tier${scopeNote} — no routable team member; the team lead takes it${rejectedNote}${tNote}`,
        }
      }
      return none(
        "team_lead",
        `team tier${scopeNote} — the team has no routable member and no active agents row for teams.team_lead_id (provisioning gap)`,
      )
    }
    // A team-tier tenant with no teams row is a provisioning gap, not a routing
    // decision. Falling through to the brokerage-wide pool is the safe direction
    // (the lead is still assigned) and it is SAID OUT LOUD in the ledger.
  }

  // ── TIER 3+4: BROKERAGE / MULTI_LOCATION ───────────────────────────────────
  // The brokerage admin's settings across the whole roster. Office scoping rides
  // assignment_rules.team_id, which resolveAgentByRules already sorts above
  // brokerage-wide rules at equal priority.
  const tierNote = tier === "team"
    ? "team tier with NO teams row — fell through to the brokerage-wide pool (provisioning gap)"
    : `${tier} tier — the brokerage admin's assignment settings`

  // MAILBOX-OWNER RULE (wave 86 rung; wave 87 made it the rule — the owner, or the agent covering
  // their book on an open transfer) — ahead of the rules, across the brokerage's roster.
  const mailboxPref = decideMailboxOwnerPreference(await loadMailboxOwnerFacts(supabase, brokerageId, lead.id, null))
  if (mailboxPref.prefer) {
    return {
      tier, agentId: mailboxPref.agentId, method: "rule_match", ruleId: null, held: false,
      routingReason: `${tierNote}; ${mailboxPref.reason}`,
    }
  }

  // TERRITORY RUNG (wave 159 Y5, G159-N11) — an approved agent ZIP territory, across the tenant's active agents; the claim's
  // office (its terms) is what scopes it to an office of a multi-location brokerage.
  const territory = await territoryRung(supabase, brokerageId, lead, {})
  if (territory.kind === "assign") {
    return { tier, agentId: territory.agentId, method: "geo_based", ruleId: null, held: false, routingReason: `${tierNote}; ${territory.reason}` }
  }
  if (territory.kind === "hold") {
    return { tier, agentId: null, method: "manual", ruleId: null, held: true, routingReason: `${tierNote}; ${territory.reason}` }
  }
  const tNote = territory.note

  const ruled = await resolveAgentByRules(supabase, brokerageId, lead as never)
  if (ruled.error) {
    return { ...none("load_balance", `${tierNote}; rule pass failed: ${ruled.error}${tNote}`), error: ruled.error }
  }
  if (ruled.held) {
    return {
      tier, agentId: null, method: "manual", ruleId: ruled.ruleId, held: true,
      routingReason: `${ruled.reason ?? `${tierNote}; a matched rule is set to manual — held for a person to route`}${tNote}`,
    }
  }
  if (ruled.agentId) {
    const n = normalizeAssignmentMethod(ruled.method ?? "rule_match")
    return {
      tier, agentId: ruled.agentId, method: n.method, ruleId: ruled.ruleId, held: false,
      routingReason: [`${tierNote}; matched rule${tNote}`, ...n.detail, ...(ruled.reason ? [ruled.reason] : [])].join("; "),
    }
  }

  const fallback = await assignByDefaultMethod(supabase, brokerageId, lead)
  if (fallback.error) {
    return {
      tier, agentId: null, method: "manual", ruleId: null, held: true,
      routingReason: `${tierNote}; ${fallback.error} — nobody was assigned on a guess; the lead stays in the brokerage's queue, held for a person${tNote}`,
    }
  }
  if (fallback.held) {
    return {
      tier, agentId: null, method: "manual", ruleId: null, held: true,
      routingReason: `${tierNote}; the default method is Manual — the lead is held for a person to route${tNote}`,
    }
  }
  if (!fallback.agentId) {
    return none("load_balance", `${tierNote}; no eligible agent found${tNote}`)
  }
  const n = normalizeAssignmentMethod(fallback.method)
  return {
    tier, agentId: fallback.agentId, method: n.method, ruleId: null, held: false,
    routingReason: [`${tierNote}; default policy${tNote}`, ...n.detail, ...(fallback.reason ? [fallback.reason] : [])].join("; "),
  }
}

// ─── THE SEAM ────────────────────────────────────────────────────────────────

/**
 * WHY a lead is being assigned. Recorded in routing_reason so a brokerage can
 * tell an ISA qualification apart from a positive-feedback conversion apart from
 * an admin pressing Assign All.
 */
export type AssignmentTrigger =
  /** Lane 1: inbound intent came back POSITIVE and the lead converted. The
   *  owner's rule — "agent assignment should be auto assigned when positive
   *  feedback is received" — is this trigger. */
  | "positive_feedback"
  | "ai_isa_qualified"
  | "admin_auto"
  | "import"
  | "escalation"

export interface AutoAssignResult {
  assigned: boolean
  /** agents.id. */
  agentId?: string
  tier: PlanTier
  method?: AssignmentLogMethod
  reason: string
  /** A policy assigned nobody on purpose (rule or default method = manual). */
  held?: boolean
  /** The lead already had an owner. Idempotent no-op, not a failure. */
  alreadyAssigned?: boolean
  /** Wave 159 ZL — the person opted out of all outreach: nobody is assigned, the lead stays with the brokerage. */
  optedOut?: boolean
}

/**
 * ASSIGN A QUALIFIED LEAD TO AN AGENT, BY THE TENANT'S TIER POLICY.
 *
 * THE call for every automatic path — Lane 1's positive-feedback conversion, the
 * AI ISA's qualification hook, the admin's Assign All, an import. It gates,
 * resolves, commits and logs; callers do not reimplement any of that.
 *
 * ── THE CONTRACT A CALLER MUST MEET ─────────────────────────────────────────
 *
 * OWNER RULING: "The only way to assign a lead to an agent is if the lead has
 * been qualified OR positive intent." So the gate is an OR, not an AND:
 *
 *   leads.lead_stage      = 'qualified'                     ← the ISA's verdict
 *                        OR
 *   leads.lifecycle_state ∈ POSITIVE_INTENT_LIFECYCLE_STATES ← the person's own
 *
 * It WAS an AND (`qualified` AND `consented|assigned`), which meant a lead who
 * replied "yes, I'm interested" — stamped `consented` by handleConsentReceived —
 * was refused assignment until something else also stamped lead_stage, and a lead
 * the ISA had qualified was refused until a lifecycle stamp caught up. The
 * predicate is PURE and lives in ONE place (rule-matcher.ts
 * evaluateAssignmentEligibility) so this automatic path and manualAssignLead
 * cannot disagree about the same lead.
 *
 * There is deliberately NO bypass parameter. Assignment converts the lead into a
 * contact owned by a named agent and starts their clock; a caller that could skip
 * the gate could start that clock on someone who never said anything at all. A
 * caller that has just decided the lead is qualified must STAMP it, then call.
 *
 * IDEMPOTENT. A second positive signal on the same lead is a no-op, not a second
 * assignment — without this the same lead would be handed out twice and
 * converted into two contacts.
 */
export async function autoAssignLead(params: {
  leadId: string
  brokerageId: string
  trigger: AssignmentTrigger
}): Promise<AutoAssignResult> {
  const { leadId, brokerageId, trigger } = params
  const { createServiceClient: makeService } = await import("@/lib/supabase/service")
  const supabase = makeService()

  const { data: leadData, error: leadError } = await supabase
    .from("leads")
    .select(
      "id, brokerage_id, status, lifecycle_state, lead_stage, lead_score, property_zip_code, " +
        "source, urgency_level, agent_id, motivation_type, persona, timeline, property_type, lead_type, source_page_url, created_at, " +
        LEAD_OPT_OUT_COLUMNS,
    )
    .eq("id", leadId)
    .eq("brokerage_id", brokerageId) // explicit tenant predicate — the service client bypasses RLS
    .maybeSingle()

  // supabase-js RESOLVES a refused query: a swallowed error would be
  // indistinguishable from "no such lead", and both must refuse.
  // FALLBACK_TIER on these two branches is not a claim about the tenant — the
  // lead could not be read, so no tier was resolved. It is the tightest tier,
  // the same fail-safe direction resolvePlanTier uses.
  if (leadError) {
    return { assigned: false, tier: FALLBACK_TIER, reason: `Lead read failed: ${leadError.message}` }
  }
  if (!leadData) {
    return { assigned: false, tier: FALLBACK_TIER, reason: "Lead not found in this brokerage" }
  }

  const lead = leadData as unknown as LeadRoutingHints & LeadOptOutFacts & {
    id: string
    agent_id: string | null
    status?: string | null
    lead_stage: string | null
    lifecycle_state: string | null
    lead_score: number | null
    lead_type?: string | null
  }
  // The client's own kind (buyer / seller / investor …) for the them-first pick — a lead carries it as lead_type.
  if (!lead.contact_type && lead.lead_type) lead.contact_type = lead.lead_type

  // IDEMPOTENCY. Leads belong to the BROKERAGE until assignment happens; once it
  // has happened, a repeat signal must not re-run it.
  if (lead.agent_id) {
    const tier = await resolvePlanTier(supabase, brokerageId)
    return {
      assigned: false, alreadyAssigned: true, agentId: lead.agent_id, tier,
      reason: "Lead already has an assigned agent — no second assignment",
    }
  }

  // THE OPT-OUT GATE (wave 159, round Z, lane ZL — Z11 "opt-out: no outreach assignment"). A person who stopped everything is
  // never handed to an agent for outreach; the lead stays with the brokerage (assignment converts it into an agent's Contact and
  // starts their clock). Asked BEFORE the routing decision, so no rule, territory or default can override it.
  const optOut = assignmentOptOut(lead)
  if (optOut) {
    const tier = await resolvePlanTier(supabase, brokerageId)
    return { assigned: false, optedOut: true, tier, reason: `Not assigned — ${optOut}. No agent is given this person for outreach; the lead stays with the brokerage.` }
  }

  // THE GATE — qualified OR positive intent (owner ruling), one pure predicate
  // shared with manualAssignLead so the automatic and the by-hand path can never
  // disagree about whether the same lead may reach an agent.
  const eligibility = evaluateAssignmentEligibility(lead.lead_stage, lead.lifecycle_state, lead.status)
  if (!eligibility.ok) {
    const tier = await resolvePlanTier(supabase, brokerageId)
    return {
      assigned: false, tier,
      reason: isLeadRejected(lead.status) ? eligibility.reason : `${eligibility.reason} Stamp the lead before calling — there is no bypass.`,
    }
  }

  const decision = await resolveTierRouting(supabase, brokerageId, lead)

  // WAVE 106 (lane 106A) — THE ALLOCATION RECOMMENDER'S CONSULT. "Not automatically at first.
  // Recommendation mode first." (owner). The owner's chain (opportunity → territory → eligible →
  // capacity → competency → conversion → fatigue → SLA → relationship) runs beside this resolver,
  // never instead of it: under the DEFAULT policy (resource_allocation.lead_assignment_mode =
  // recommend) a held lead or a recommendation that differs from the rules' pick becomes a proposal a
  // human decides on the Manager Trust page and the rules' pick stands; only the tenant's explicit
  // `consume` lets the recommendation replace the pick (method ai_recommendation, CHECK-legal). Solo
  // tier is skipped (one agent, nothing to rank). Best-effort: it never blocks or fails the handoff.
  let allocationNote = ""
  // A PAID lead is never re-picked: whoever paid decides who gets the person (integrator ruling 2026-12-30).
  if (decision.paid) allocationNote = "; paid lead — the payer's pick stands, the allocation recommender is not consulted"
  else if (decision.tier !== "solo_agent") {
    try {
      const { consultLeadAssignmentRecommendation } = await import("@/lib/kernel/resource-allocation")
      const consult = await consultLeadAssignmentRecommendation(supabase as any, { brokerageId, leadId, rulesAgentId: decision.agentId, held: decision.held })
      if (consult.mode !== "off") allocationNote = `; ${consult.note}`
      if (consult.consumeAgentId && consult.consumeAgentId !== decision.agentId) {
        decision.agentId = consult.consumeAgentId
        decision.method = "ai_recommendation"
        decision.ruleId = null
      }
    } catch (err) {
      console.warn("[tier-routing] allocation consult failed (rules' pick stands):", err instanceof Error ? err.message : String(err))
    }
  }

  if (decision.held) {
    return { assigned: false, held: true, tier: decision.tier, reason: `${decision.routingReason}${allocationNote}` }
  }
  if (!decision.agentId) {
    return { assigned: false, tier: decision.tier, reason: `${decision.routingReason}${allocationNote}` }
  }

  // COVERAGE MODE — an agent on leave never silently collects new work. One hop,
  // never chained; the away agent's existing book is untouched.
  let agentId = decision.agentId
  let coverageNote = allocationNote
  {
    const { redirectForCoverage } = await import("@/lib/agents/coverage-mode")
    const redirected = await redirectForCoverage(supabase, agentId)
    if (redirected && redirected !== agentId && (!decision.within || decision.within.includes(redirected))) {
      agentId = redirected
      coverageNote += `; redirected to a covering agent (coverage mode): ${redirected}`
    }
  }

  // WHICH ARM OF THE OR opened the gate is part of the attribution: a brokerage
  // auditing "why did this person reach an agent" must be able to tell an ISA
  // qualification apart from the lead's own positive reply.
  const assignee = decision.paidNote ? `; assigned: agent ${agentId}` : ""
  const routingReason = `[${trigger}][gate:${eligibility.via}] ${decision.routingReason}${coverageNote}${assignee}`

  // Commits the whole handoff: leads.agent_id + handed_to_agent_at, lifecycle
  // advance, assignment_log row, SLA close, contact conversion, agent notify.
  try {
    await handleLeadAssigned({
      leadId,
      brokerageId,
      agentId,
      ruleId: decision.ruleId ?? undefined,
      method: decision.method,
      scoreAtAssignment: lead.lead_score ?? 0,
    })
  } catch (e) {
    // RA04 (wave 159, round Z, lane ZL): two runs on the same lead both read agent_id null above; handleLeadAssigned's claim is a
    // compare-and-set, so exactly one wins and the loser is told BEFORE any assignment row or contact is written. The loser is
    // the idempotent no-op this function already promises — never a second assignment, never a second contact.
    if ((e as { code?: string } | null)?.code === "LEAD_CLAIM_LOST") {
      return { assigned: false, alreadyAssigned: true, tier: decision.tier, reason: "Another run assigned this lead first — no second assignment and no second contact" }
    }
    throw e
  }

  // ATTRIBUTION. handleLeadAssigned does not take a routing reason, and m489
  // deliberately keeps the DECORATIONS out of assignment_method, so the "why"
  // has to land here or it is lost. Scoped to this lead, this tenant, and only
  // the row that has no reason yet.
  const { error: reasonError } = await supabase
    .from("assignment_log")
    .update({ routing_reason: routingReason.slice(0, 2000) })
    .eq("lead_id", leadId)
    .eq("brokerage_id", brokerageId)
    .is("routing_reason", null)
  if (reasonError) {
    // Bookkeeping only — the lead HAS moved. Reported, never thrown: throwing
    // here would tell the caller the assignment failed when it did not.
    console.warn("[tier-routing] routing_reason not recorded:", reasonError.message)
  }

  if (decision.ruleId) {
    await supabase.rpc("increment_rule_triggered", { rule_id: decision.ruleId })
  }

  return {
    assigned: true,
    agentId,
    tier: decision.tier,
    method: decision.method,
    reason: routingReason,
  }
}
