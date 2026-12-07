// lib/auth/agent-work-oversight.ts
//
// "May this seat oversee work that belongs to THAT agent?" — for a record that carries its owning agent as a users.id and
// nothing else (a listing appointment: calendar_events.agent_user_id; a listing presentation: listing_presentations.agent_user_id).
//
// WHY THIS EXISTS (PR #52 review, 2026-12-03). The appointment desk's doors (app/actions/listing-appointment-copilot.ts — the
// seller's intake answers, the meeting outcome, the held pre-listing parts) admitted "the appointment's agent, or anyone on the
// tenant admin roster". The roster is a list of user types, not a reach: a team lead read and changed another team's seller
// answers by appointment id, and an office broker another office's. The owner's rule (2026-12-03, verbatim: "owners should be
// tenant wide and brokers should be per location") and CLAUDE.md §4 ("Teams see only their own board") were already applied to
// contacts and deals in this wave; these doors never asked.
//
// NOT A NEW RULE AND NOT A SECOND RESOLVER. It composes the two scopes the record gates already apply, in the same order as
// lib/auth/contact-access.ts assertCanActOnContact:
//   · the work's own agent                → always (own work);
//   · a team lead                         → the agents of the teams they LEAD (lib/auth/lead-visibility.ts
//                                           resolveTeamLeadContactScope: teams.team_lead_id from the SESSION identity, both
//                                           membership sources; the whole tenant only when their team IS the tenant);
//   · broker / broker admin / owner / admin → their office scope (lib/kernel/resolve-user-office.ts resolveRecordGateScope:
//                                           a tenant leadership grant, or a tenant with fewer than two active offices, is
//                                           tenant-wide; otherwise the offices and teams a recorded grant names);
//   · a compliance officer                → tenant-wide, as on the contact gate (oversight is their job);
//   · anyone else                         → refused.
// FAIL CLOSED: every read's error is read, and a refused read refuses the door in words (CLAUDE.md §3, §4). The tenant and the
// viewer come from the caller's SESSION — never from a request.
//
// WAVE 159 (lane 159A0 — the shared reach primitives the security lanes call; directive §3 Lane 159A, report Q33). Two more
// answers from the SAME rule, so a door that names an agent's record by its AGENTS id, or lists many agents' records, asks the
// rule above instead of writing a sixth one:
//   · assertOverseesAgentWork(svc, viewer, { agentId })  — the owner named by agents.id. agents.id and users.id are DISJOINT
//     (CLAUDE.md §3, 23503): the agents row is read inside the session tenant and crossed through agents.user_id for "own work";
//     its office is lib/kernel/resolve-user-office.ts resolveRecordOffice({ agentId }) — the person's office first, then the
//     agents row's — the precedence the contact and deal gates already use. An agents id that does not resolve inside the
//     session tenant REFUSES every seat (`ownerOutsideTenant`): an agents id is often a request value. `{ agentId: null }` is
//     an owner with no office and no team (only a tenant-wide seat oversees it, as the users.id form treats an unknown owner).
//     The RECORD's own tenant pin stays the caller's (read it with .eq("brokerage_id", <session tenant>) first). The users.id
//     form is unchanged for its callers.
//   · resolveAgentWorkListScope(svc, viewer)              — which records an aggregate or a list may include, from the same
//     seat classes and the same scope resolvers, with agentWorkInListScope / applyAgentWorkListScope to apply it.
//     Tenant-wide only where Q33 grants it: the tenant owner (a recorded tenant leadership grant — or, by the record gate's own
//     precondition, a tenant with fewer than two active offices) for the brokerage's books with office tags; the compliance
//     officer READ-ONLY. Every other seat is narrower.

import type { SupabaseClient } from "@supabase/supabase-js"
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { resolveTeamLeadContactScope, resolveLeadVisibility, LEAD_DESK_USER_TYPES, type LeadRowScope } from "@/lib/auth/lead-visibility"
import { resolveRecordGateScope, resolveRecordOffice, recordInScope, pickUserOffice } from "@/lib/kernel/resolve-user-office"
import { toCanonicalRole } from "@/lib/security/types"

type Svc = SupabaseClient<any, any, any>

const TEAM_LEAD_USER_TYPES: ReadonlySet<string> = new Set(["team_lead", "team_leader"])
/** The roster's office admins — the roster minus the two seats judged by another rule here (a team lead by their team, a
 *  compliance officer tenant-wide). Derived by subtraction, never restated (CLAUDE.md §4). */
const OFFICE_ADMIN_USER_TYPES: ReadonlySet<string> = new Set([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead" && t !== "compliance_officer"))

/** `unreadable` marks a refusal because a READ failed (fail closed) — distinct from "out of reach", so a caller that has another
 *  way to admit (the deal desk's own-deal step) never takes a blind read as a plain "no". */
type AgentWorkOversight = { ok: true; basis: string } | { ok: false; error: string; unreadable?: true; ownerOutsideTenant?: true }

/** WHOSE work: the owner's users.id (the original form — an appointment's agent_user_id) or `{ agentId }`, the owner's agents.id. */
export type AgentWorkOwner = string | null | undefined | { agentId: string | null | undefined }

/**
 * Does `viewer` (from the SESSION) have reach over work owned by `owner`, inside `viewer.brokerageId`?
 * `owner` is the owning user's users.id, or `{ agentId }` — the owning agent's agents.id (wave 159). `what` names the record in
 * the refusal ("appointment", "presentation", "deal").
 */
export async function assertOverseesAgentWork(
  svc: Svc,
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
  owner: AgentWorkOwner,
  what = "record",
): Promise<AgentWorkOversight> {
  if (!viewer.userId || !viewer.brokerageId) return { ok: false, error: "Your seat could not be confirmed." }
  const blind = (error: string): AgentWorkOversight => ({ ok: false, error, unreadable: true })

  // ── THE AGENTS.ID FORM (wave 159) — the agents row inside the SESSION tenant, crossed through agents.user_id. ──────────────
  let byAgent: { agentId: string; teamId: string | null } | null = null
  if (owner !== null && typeof owner === "object") {
    const agentId = owner.agentId ?? null
    if (agentId) {
      const { data, error } = await svc.from("agents").select("id, user_id, team_id").eq("id", agentId).eq("brokerage_id", viewer.brokerageId).maybeSingle()
      if (error) return blind(`The ${what}'s agent could not be read — access is held until it can.`)
      const row = data as { id: string; user_id: string | null; team_id: string | null } | null
      // An agents id is often a REQUEST value: one that does not resolve inside the SESSION tenant refuses every seat (fail
      // closed — the IDOR shape, CLAUDE.md §4). A caller that has already pinned the RECORD to the tenant and wants such a row
      // judged as "no agent" asks again with { agentId: null } (the deal desk does, to agree with loadDealWorkAccess).
      if (!row) return { ok: false, error: `This ${what}'s agent is not in your brokerage.`, ownerOutsideTenant: true }
      if (row.user_id && row.user_id === viewer.userId) return { ok: true, basis: "own work" }
      byAgent = { agentId: row.id, teamId: row.team_id ?? null }
    }
  }
  const ownerUserId = typeof owner === "string" ? owner : null
  if (ownerUserId && ownerUserId === viewer.userId) return { ok: true, basis: "own work" }
  const seat = String(viewer.userType ?? "")
  const isTeamLead = TEAM_LEAD_USER_TYPES.has(seat)
  if (!isTeamLead && !TENANT_ADMIN_USER_TYPES.has(seat)) return { ok: false, error: `Only the ${what}'s agent or a brokerage admin can open it.` }

  // The owning agent, inside the SESSION's tenant: the agents row (the team and office anchor) and the person's own office pin.
  let ownerFacts: { agentId: string | null; teamId: string | null; locationId: string | null } | null = byAgent ? { ...byAgent, locationId: null } : null
  if (ownerUserId) {
    const [a, usr] = await Promise.all([
      svc.from("agents").select("id, team_id").eq("user_id", ownerUserId).eq("brokerage_id", viewer.brokerageId).limit(1),
      svc.from("users").select("location_id, team_id").eq("id", ownerUserId).eq("brokerage_id", viewer.brokerageId).maybeSingle(),
    ])
    if (a.error || usr.error) return blind(`The ${what}'s agent could not be read — access is held until it can.`)
    const agent = ((a.data ?? []) as Array<{ id: string; team_id: string | null }>)[0] ?? null
    const person = usr.data as { location_id?: string | null; team_id?: string | null } | null
    ownerFacts = { agentId: agent?.id ?? null, teamId: agent?.team_id ?? person?.team_id ?? null, locationId: person?.location_id ?? null }
  }

  if (isTeamLead) {
    const res = await resolveTeamLeadContactScope(svc, { userId: viewer.userId, brokerageId: viewer.brokerageId })
    if (!res.ok) return blind(`Your team could not be read — access to this ${what} is held until it can.`)
    if (res.scope.kind === "brokerage") return { ok: true, basis: "team lead whose team is the tenant" }
    if (res.scope.kind === "team" && ownerFacts && ((!!ownerFacts.agentId && res.scope.agentIds.includes(ownerFacts.agentId)) || (!!ownerFacts.teamId && res.scope.teamIds.includes(ownerFacts.teamId)))) {
      return { ok: true, basis: "leads the agent's team" }
    }
    return { ok: false, error: `This ${what} belongs to an agent on another team.` }
  }

  if (OFFICE_ADMIN_USER_TYPES.has(seat)) {
    const gate = await resolveRecordGateScope(svc, { userId: viewer.userId, brokerageId: viewer.brokerageId })
    if (!gate.ok) return blind(`Your office assignment could not be read — access to this ${what} is held until it can.`)
    if (gate.scope.kind === "tenant") return { ok: true, basis: gate.scope.basis.join("; ") || "tenant-wide" }
    // The users.id form keeps its own precedence (the team's office first, for its current callers); the agents.id form asks
    // the record gates' (the person's office, then the agents row's — resolveRecordOffice({ agentId })).
    const office = byAgent
      ? await resolveRecordOffice(svc, viewer.brokerageId, { agentId: byAgent.agentId })
      : ownerFacts?.agentId
        ? await resolveRecordOffice(svc, viewer.brokerageId, { teamId: ownerFacts.teamId, agentId: ownerFacts.agentId })
        : ({ ok: true, locationId: ownerFacts?.locationId ?? null, teamId: ownerFacts?.teamId ?? null } as const)
    if (!office.ok) return blind(`This ${what}'s office could not be read — access is held until it can.`)
    if (recordInScope(gate.scope, { locationId: office.locationId, teamId: office.teamId, ownWork: false })) return { ok: true, basis: gate.scope.basis.join("; ") }
    if (!office.locationId && !office.teamId) return { ok: false, error: `This ${what}'s agent is not assigned to any office — the tenant owner, or a broker the owner has given oversight of every office, can open it.` }
    return { ok: false, error: `This ${what} belongs to an office outside your assignment. The tenant owner can extend your oversight in Settings → Offices.` }
  }

  // The compliance officer: tenant-wide oversight, as on the contact gate.
  return { ok: true, basis: "compliance officer — tenant-wide oversight" }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// WHICH RECORDS MAY A LIST INCLUDE? (wave 159, lane 159A0)
//
// The single-record rule above, answered for a whole list at once, so an aggregate (a commission report, an agent roster, a
// pipeline count) is filtered by the SAME reach the record's own door asks — never by user type alone. One seat class per
// user_type, and every set DERIVED from the survivors:
//   · compliance officer          → the whole tenant, READ ONLY (m467: reads the books, never keeps them; Q33).
//   · office admin                → lib/kernel/resolve-user-office.ts resolveRecordGateScope: a tenant leadership grant (the
//     (roster minus team_lead and   tenant owner) or a tenant with fewer than two active offices is tenant-wide; otherwise the
//      compliance_officer)          offices / teams a recorded grant names — "owners tenant wide, brokers per location".
//   · team lead                   → lib/auth/lead-visibility.ts resolveTeamLeadContactScope: the teams they LEAD (both
//                                   membership sources); the tenant only when their team IS the tenant; their own work when
//                                   they lead none.
//   · agent, coordinator (tc)     → their own work (the coordinator's deals are the deal desk's question, not an agent list).
//   · the lead desk's other seats → leads only (lib/auth/lead-visibility.ts resolveLeadVisibility) — no agent's records.
//     (the AI ISA seat)
//   · anyone else                 → nothing (vendor, contact, support, system, a missing user type).
// The id sets agree with assertOverseesAgentWork EXACTLY, form by form: `agentIds` are the agents the { agentId } form admits,
// `userIds` the users the users.id form admits (the two forms differ only where an agent's own office and their team's office
// are both set and differ — each list follows its own form). FAIL CLOSED: any refused read is { ok: false }, never an empty
// or a tenant-wide list. A record's OWN team / office columns are judged only when it names no owner (team configuration).
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** A syntactically valid uuid no row carries — the impossible filter (an empty list is "no rows", never "no filter"). */
const NIL_UUID = "00000000-0000-0000-0000-000000000000"

export interface AgentWorkListScope {
  /** The SESSION tenant every list is pinned to. */
  brokerageId: string
  kind: "tenant" | "offices" | "teams" | "own" | "lead_desk" | "none"
  /** false for the compliance officer's tenant-wide READ, the lead desk and none — a write door must refuse on it. */
  canWrite: boolean
  /** The offices / teams in scope (kind tenant: every active office and every team of the tenant). */
  locationIds: string[]
  teamIds: string[]
  /** agents.id in scope — for kind tenant, every agent of the tenant (the office-tagged roster, not a filter). */
  agentIds: string[]
  /** users.id in scope — the users the users.id form admits, and the viewer. */
  userIds: string[]
  /** The office tag of every agent in `agentIds` (agents.id → its office by the record gates' precedence) — the tenant-wide
   *  books' office-tagged view, and an office filter's evidence. */
  agentOffice: Record<string, string | null>
  /** kind lead_desk only: the `leads` row scope (lib/auth/lead-visibility.ts applyLeadRowScope applies it). */
  leads: LeadRowScope | null
  /** Why — one entry per fact or grant that decided it. */
  basis: string[]
}

type ListSeat = "office_admin" | "team_lead" | "compliance" | "own" | "lead_desk" | "none"
function listSeatOf(userType: string | null | undefined): ListSeat {
  const seat = String(userType ?? "")
  if (TEAM_LEAD_USER_TYPES.has(seat)) return "team_lead"
  if (OFFICE_ADMIN_USER_TYPES.has(seat)) return "office_admin"
  if (TENANT_ADMIN_USER_TYPES.has(seat)) return "compliance" // the roster's one remaining seat (named above)
  const canonical = toCanonicalRole(seat)
  if (canonical === "agent" || canonical === "tc") return "own"
  if (LEAD_DESK_USER_TYPES.has(seat)) return "lead_desk"
  return "none"
}

/**
 * THE LIST SCOPE for the SESSION viewer (`viewer` comes from the session — getAgentContext / requireCaller — never a body).
 * `{ ok: false }` = a read failed or the viewer does not sit in the tenant: the caller REFUSES the surface (fail closed).
 */
export async function resolveAgentWorkListScope(
  svc: Svc,
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
): Promise<{ ok: true; scope: AgentWorkListScope } | { ok: false; error: string }> {
  const { userId, brokerageId } = viewer
  if (!userId || !brokerageId) return { ok: false, error: "Your seat could not be confirmed." }
  const seat = listSeatOf(viewer.userType)
  const base = (kind: AgentWorkListScope["kind"], basis: string[]): AgentWorkListScope =>
    ({ brokerageId, kind, canWrite: false, locationIds: [], teamIds: [], agentIds: [], userIds: [], agentOffice: {}, leads: null, basis })
  if (seat === "none") return { ok: true, scope: base("none", ["this seat oversees no agent's records"]) }

  // The viewer must sit in THIS tenant — a seat of another tenant never gets a list of this one.
  const me = await svc.from("users").select("id").eq("id", userId).eq("brokerage_id", brokerageId).maybeSingle()
  if (me.error) return { ok: false, error: "Your seat could not be read — this list is held until it can." }
  if (!me.data) return { ok: false, error: "Your seat is not in this brokerage." }

  if (seat === "lead_desk") {
    const lv = await resolveLeadVisibility(svc, { userId, userType: viewer.userType, platformRole: null, brokerageId })
    if (!lv.allowed) {
      if (lv.status === "unresolved") return { ok: false, error: "The lead desk could not be read — this list is held until it can." }
      return { ok: true, scope: base("none", [lv.reason]) }
    }
    return { ok: true, scope: { ...base("lead_desk", ["the lead desk — leads only, no agent's records"]), leads: lv.scope } }
  }

  // The tenant's roster, read once — every agent, the people with an office or team pin, every team's office, the offices.
  const [agentsRes, pinnedRes, teamsRes, officesRes] = await Promise.all([
    svc.from("agents").select("id, user_id, team_id, location_id").eq("brokerage_id", brokerageId),
    svc.from("users").select("id, location_id, team_id").eq("brokerage_id", brokerageId).or("location_id.not.is.null,team_id.not.is.null"),
    svc.from("teams").select("id, location_id").eq("brokerage_id", brokerageId),
    svc.from("locations").select("id, status").eq("brokerage_id", brokerageId),
  ])
  if (agentsRes.error || pinnedRes.error || teamsRes.error || officesRes.error) return { ok: false, error: "Your brokerage's roster could not be read — this list is held until it can." }
  const agents = (agentsRes.data ?? []) as Array<{ id: string; user_id: string | null; team_id: string | null; location_id: string | null }>
  const person = new Map(((pinnedRes.data ?? []) as Array<{ id: string; location_id: string | null; team_id: string | null }>).map((u) => [u.id, u]))
  const teamOffice = new Map(((teamsRes.data ?? []) as Array<{ id: string; location_id: string | null }>).map((t) => [t.id, t.location_id ?? null]))
  const activeOffices = ((officesRes.data ?? []) as Array<{ id: string; status: string | null }>).filter((o) => (o.status ?? "active") === "active").map((o) => o.id)
  const officeOfAgent = (a: { user_id: string | null; location_id: string | null }) => pickUserOffice(a.user_id ? person.get(a.user_id)?.location_id ?? null : null, a.location_id).locationId
  const firstAgentOf = new Map<string, (typeof agents)[number]>()
  for (const a of agents) if (a.user_id && !firstAgentOf.has(a.user_id)) firstAgentOf.set(a.user_id, a)
  const userIdsKnown = [...new Set([...firstAgentOf.keys(), ...person.keys()])]

  // Build a scope from two membership tests — one per id space, each the matching form of assertOverseesAgentWork.
  const build = (kind: AgentWorkListScope["kind"], canWrite: boolean, basis: string[], locationIds: string[], teamIds: string[],
    agentIn: (a: (typeof agents)[number]) => boolean, userIn: (u: string) => boolean): AgentWorkListScope => {
    const inAgents = agents.filter((a) => a.user_id === userId || agentIn(a))
    return {
      brokerageId, kind, canWrite, basis, locationIds: [...new Set(locationIds)], teamIds: [...new Set(teamIds)],
      agentIds: inAgents.map((a) => a.id),
      userIds: [...new Set([userId, ...userIdsKnown.filter((u) => userIn(u))])],
      agentOffice: Object.fromEntries(inAgents.map((a) => [a.id, officeOfAgent(a)])),
      leads: null,
    }
  }
  const everyone = () => true
  const tenantWide = (canWrite: boolean, basis: string[]) =>
    ({ ok: true as const, scope: build("tenant", canWrite, basis, activeOffices, [...teamOffice.keys()], everyone, everyone) })
  const ownWork = (basis: string[]) => ({ ok: true as const, scope: build("own", true, basis, [], [], () => false, () => false) })

  if (seat === "compliance") return tenantWide(false, ["compliance officer — tenant-wide, read only"])
  if (seat === "own") return ownWork(["own work"])

  if (seat === "team_lead") {
    const res = await resolveTeamLeadContactScope(svc, { userId, brokerageId })
    if (!res.ok) return { ok: false, error: "Your team could not be read — this list is held until it can." }
    if (res.scope.kind === "brokerage") return tenantWide(true, ["team lead whose team is the tenant"])
    if (res.scope.kind === "none") return ownWork(["team lead who leads no team — own work"])
    const ledAgents = new Set(res.scope.agentIds), ledTeams = new Set(res.scope.teamIds)
    return {
      ok: true,
      scope: build("teams", true, ["leads " + res.scope.teamIds.length + " team(s)"], [], res.scope.teamIds,
        (a) => ledAgents.has(a.id) || (!!a.team_id && ledTeams.has(a.team_id)),
        (u) => {
          const a = firstAgentOf.get(u), t = a?.team_id ?? person.get(u)?.team_id ?? null
          return (!!a && ledAgents.has(a.id)) || (!!t && ledTeams.has(t))
        }),
    }
  }

  // The office admin — the ONE record-gate scope.
  const gate = await resolveRecordGateScope(svc, { userId, brokerageId })
  if (!gate.ok) return { ok: false, error: "Your office assignment could not be read — this list is held until it can." }
  if (gate.scope.kind === "tenant") return tenantWide(true, gate.scope.basis.length ? gate.scope.basis : ["tenant-wide"])
  const scope = gate.scope
  const inScope = (locationId: string | null, teamId: string | null) => recordInScope(scope, { locationId, teamId, ownWork: false })
  return {
    ok: true,
    scope: build(scope.kind === "own" ? "own" : scope.kind, true, scope.basis, scope.locationIds, scope.teamIds,
      // the { agentId } form: resolveRecordOffice({ agentId }) — the person's office, then the agents row's; the agents row's team
      (a) => inScope(officeOfAgent(a), a.team_id ?? null),
      // the users.id form: the person's first agents row and team (else their own), the team's office first
      (u) => {
        const a = firstAgentOf.get(u), p = person.get(u)
        const teamId = a?.team_id ?? p?.team_id ?? null
        const locationId = a ? (teamId ? teamOffice.get(teamId) ?? null : null) ?? officeOfAgent(a) : p?.location_id ?? null
        return inScope(locationId, teamId)
      }),
  }
}

/**
 * PURE — may this list include ONE record? Judged by its OWNER (`agentId` = agents.id, `userId` = users.id); a record that
 * names no owner (a team's or an office's configuration row) by its own `teamId` / `locationId`. The tenant must match when
 * the row carries one. Same answer as applyAgentWorkListScope for the same row.
 */
export function agentWorkInListScope(
  scope: AgentWorkListScope,
  row: { brokerageId?: string | null; agentId?: string | null; userId?: string | null; teamId?: string | null; locationId?: string | null },
): boolean {
  if (scope.kind === "none" || scope.kind === "lead_desk") return false
  if (row.brokerageId !== undefined && row.brokerageId !== scope.brokerageId) return false
  if (scope.kind === "tenant") return true
  // Each id is judged only against the set of ITS OWN class (agents.id vs users.id are disjoint) — never one for the other.
  const ownerAgentsId = row.agentId ? row.agentId : null
  const ownerUsersId = row.userId ? row.userId : null
  if (ownerAgentsId !== null || ownerUsersId !== null) {
    const agentInScope = ownerAgentsId !== null && scope.agentIds.includes(ownerAgentsId)
    const userInScope = ownerUsersId !== null && scope.userIds.includes(ownerUsersId)
    return agentInScope || userInScope
  }
  return (!!row.teamId && scope.teamIds.includes(row.teamId)) || (!!row.locationId && scope.locationIds.includes(row.locationId))
}

/**
 * Apply a list scope to a PostgREST query over an agent-work table — the one sanctioned spelling (as applyLeadRowScope is for
 * leads). Name the owner columns the table carries (`agent` = an agents.id column, `user` = a users.id column). Tenant: the
 * tenant only. Narrower: the tenant AND the owner in scope. None / lead desk, or a narrower scope over a table that names no
 * owner column: an impossible filter — no rows, never "no filter".
 */
export function applyAgentWorkListScope<Q>(
  query: Q,
  scope: AgentWorkListScope,
  columns: { brokerage?: string; agent?: string; user?: string },
): Q {
  const q = query as any
  const brokerageCol = columns.brokerage ?? "brokerage_id"
  if (scope.kind === "none" || scope.kind === "lead_desk") return q.eq(brokerageCol, NIL_UUID) as Q
  const scoped = q.eq(brokerageCol, scope.brokerageId)
  if (scope.kind === "tenant") return scoped as Q
  const terms: string[] = []
  if (columns.agent && scope.agentIds.length) terms.push(`${columns.agent}.in.(${scope.agentIds.join(",")})`)
  if (columns.user && scope.userIds.length) terms.push(`${columns.user}.in.(${scope.userIds.join(",")})`)
  if (terms.length === 0) return scoped.eq(brokerageCol, NIL_UUID) as Q
  return (terms.length === 1 ? scoped.or(terms[0]) : scoped.or(terms.join(","))) as Q
}

/**
 * WHOSE BOOKING IS IT? The booking's agent as a USERS id, proven inside the tenant. `agent_user_id` is the column most writers
 * fill with one; `metadata.agent_id` / `metadata.agentId` is a users.id on some paths and an AGENTS id on others (home-value,
 * the calendar scheduler), so it is tested as each — never substituted (listing_presentations.agent_user_id FKs users).
 *
 * THE ONE RESOLVER (moved here from lib/workflow-orchestrator/chains/listing-appt-prep.ts, PR #52 second review, 2026-12-03).
 * The prep chain asks it when a booking starts the presentation; the appointment desk asks it at its gate
 * (app/actions/listing-appointment-copilot.ts). The finding: a listing appointment booked without a listing (the CRM's
 * consultation scheduler, the seller's own booking) carries no agent_user_id column, so the desk — which compared the column
 * alone — refused the appointment's own agent while the chain had already named that agent on the presentation.
 * A refused read yields null (unknown owner): the desk then refuses the agent and admits only a tenant-wide seat — fail closed.
 */
export async function resolveBookingAgentUserId(
  svc: Svc,
  args: { brokerageId: string; agentUserIdColumn: string | null; metadataAgentId: string | null },
): Promise<string | null> {
  for (const candidate of [args.agentUserIdColumn, args.metadataAgentId]) {
    if (!candidate) continue
    const { data: user, error: userErr } = await svc
      .from("users").select("id").eq("id", candidate).eq("brokerage_id", args.brokerageId).maybeSingle()
    if (userErr) { console.error(`[booking-agent] users check for ${candidate} refused: ${userErr.message}`); continue }
    if (user) return candidate
    const { data: agent, error: agentErr } = await svc
      .from("agents").select("user_id").eq("id", candidate).eq("brokerage_id", args.brokerageId).maybeSingle()
    if (agentErr) { console.error(`[booking-agent] agents check for ${candidate} refused: ${agentErr.message}`); continue }
    const uid = (agent as { user_id?: string | null } | null)?.user_id ?? null
    if (uid) return uid
  }
  return null
}
