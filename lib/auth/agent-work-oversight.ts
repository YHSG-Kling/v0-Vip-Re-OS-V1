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
//                                           resolveTeamLeadContactScope: teams.team_lead_id from the SESSION identity, each
//                                           agent's team by the precedence rule; the whole tenant only when their team IS the tenant);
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
import { TENANT_ADMIN_USER_TYPES, BROKERAGE_FINANCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { resolveTeamLeadContactScope, resolveLeadVisibility, LEAD_DESK_USER_TYPES, type LeadRowScope } from "@/lib/auth/lead-visibility"
import { resolveRecordGateScope, resolveRecordOffice, resolveAssignedRecordOffice, recordInScope, pickUserOffice } from "@/lib/kernel/resolve-user-office"
import { toCanonicalRole } from "@/lib/security/types"
import { ticketAnsweredBy } from "@/lib/support/ticket-constants"

type Svc = SupabaseClient<any, any, any>

const TEAM_LEAD_USER_TYPES: ReadonlySet<string> = new Set(["team_lead", "team_leader"])
/** The roster's office admins — the roster minus the two seats judged by another rule here (a team lead by their team, a
 *  compliance officer tenant-wide). Derived by subtraction, never restated (CLAUDE.md §4). */
export const OFFICE_ADMIN_USER_TYPES: ReadonlySet<string> = new Set([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead" && t !== "compliance_officer"))

/** `unreadable` marks a refusal because a READ failed (fail closed) — distinct from "out of reach", so a caller that has another
 *  way to admit (the deal desk's own-deal step) never takes a blind read as a plain "no". */
type AgentWorkOversight =
  | { ok: true; basis: string; complianceReview?: true }
  | { ok: false; error: string; unreadable?: true; ownerOutsideTenant?: true; complianceReview?: true }

/**
 * WAVE 159 (lane 159F2 — R2A-06, owner OC-4: "compliance needs to also have write capabilities to fix" and "compliance officers
 * should be able to approve and send the campaigns" — never a deal act). WHAT the door does with the work, so the ONE rule splits
 * the compliance officer's tenant-wide basis into its read half and its write half:
 *   · "review" (the default — every existing caller's behaviour, unchanged): a read, a review, a compliance correction or a
 *     campaign approval / send. The compliance officer is admitted tenant-wide and the answer says so (`complianceReview: true`),
 *     so a door that writes can route the officer to withComplianceWrite instead of its ordinary path.
 *   · "deal": the door ACTS on the agent's work as a party to it — accept, counter or reject an offer; record or send a contract,
 *     an amendment or a signature; move a listing through its lifecycle; submit an offer. The compliance basis REFUSES
 *     (`complianceReview: true` on the refusal), in words naming who can. Every other seat is judged exactly as under "review".
 * Mirrors lib/auth/contact-access.ts assertCanActOnContact, whose `basis: "compliance_review"` the contact edit door refuses.
 */
export type AgentWorkAct = "review" | "deal"

/** WHOSE work: the owner's users.id (the original form — an appointment's agent_user_id) or `{ agentId }`, the owner's agents.id. */
export type AgentWorkOwner = string | null | undefined | { agentId: string | null | undefined }

/**
 * THE ONE agents.id → users.id CROSSING (agents.id and users.id are DISJOINT — CLAUDE.md §3): the agents row with this id INSIDE
 * the session tenant, or null. Never compares an agents.id to a users.id — a same-string collision across the two classes
 * (an agents.id that happens to equal some person's users.id) cannot admit that person. Error read; a refusal is `error`.
 */
async function readAgentInTenant(svc: Svc, brokerageId: string, agentId: string): Promise<{ ok: true; row: { id: string; user_id: string | null; team_id: string | null } | null } | { ok: false }> {
  const { data, error } = await svc.from("agents").select("id, user_id, team_id").eq("id", agentId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false }
  return { ok: true, row: (data as { id: string; user_id: string | null; team_id: string | null } | null) ?? null }
}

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
  opts?: { act?: AgentWorkAct },
): Promise<AgentWorkOversight> {
  if (!viewer.userId || !viewer.brokerageId) return { ok: false, error: "Your seat could not be confirmed." }
  const blind = (error: string): AgentWorkOversight => ({ ok: false, error, unreadable: true })

  // ── THE AGENTS.ID FORM (wave 159) — the agents row inside the SESSION tenant, crossed through agents.user_id. ──────────────
  let byAgent: { agentId: string; teamId: string | null } | null = null
  if (owner !== null && typeof owner === "object") {
    const agentId = owner.agentId ?? null
    if (agentId) {
      const read = await readAgentInTenant(svc, viewer.brokerageId, agentId)
      if (!read.ok) return blind(`The ${what}'s agent could not be read — access is held until it can.`)
      const row = read.row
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
    // An owner with an agents row is judged by the roster alone — the led teams' agents NOW by the precedence rule (wave 159,
    // round Z, lane ZA2: agents.team_id beside it was a second answer, which a transfer or a stale roster row can contradict).
    // A person with no agents row has no roster entry; their own users.team_id places them.
    if (res.scope.kind === "team" && ownerFacts && (ownerFacts.agentId ? res.scope.agentIds.includes(ownerFacts.agentId) : (!!ownerFacts.teamId && res.scope.teamIds.includes(ownerFacts.teamId)))) {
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

  // The compliance officer: tenant-wide oversight, as on the contact gate — read, review and the compliance correction. A deal
  // act is never theirs (OC-4, R2A-06): refused in words, before the door reads or writes anything further.
  if (opts?.act === "deal") {
    return { ok: false, complianceReview: true, error: `A compliance officer reviews this ${what} and corrects its compliance record, but does not act on it as a party — the ${what}'s agent, their team lead or the office's broker does.` }
  }
  return { ok: true, basis: "compliance officer — tenant-wide oversight", complianceReview: true }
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
//   · team lead                   → lib/auth/lead-visibility.ts resolveTeamLeadContactScope: the teams they LEAD (each
//                                   agent's team by the precedence rule); the tenant only when their team IS the tenant; their own work when
//                                   they lead none.
//   · agent                       → their own work.
//   · coordinator (tc), human ISA → kind "assigned" (OC-5, wave 159 resume — owner 2026-12-07: "only the Contacts, Listings and
//                                   Deals explicitly assigned to them; not tenant-wide, not refused outright"): their own work
//                                   by owner, plus the records resolveAssignedWork names (judged by RECORD id). The ISA keeps the
//                                   lead desk's `leads` scope beside it (leads are the brokerage's — lead-visibility).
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
  kind: "tenant" | "offices" | "teams" | "own" | "assigned" | "lead_desk" | "none"
  /** false for the compliance officer's tenant-wide READ, the lead desk and none — a write door must refuse on it. (The
   *  compliance officer's WRITES go through authorizeComplianceWrite / withComplianceWrite, judged on the record — OC-4.) */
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
  /** The NAME of every office of the tenant (locations.id → name; "Unnamed office" when blank), read with the roster — the label
   *  of an office tag, so a caller that shows office-tagged figures (the books) never reads the offices a second time. */
  officeNames: Record<string, string>
  /** kind lead_desk / assigned (an ISA): the `leads` row scope (lib/auth/lead-visibility.ts applyLeadRowScope applies it). */
  leads: LeadRowScope | null
  /** kind assigned only: the record ids explicitly assigned to the viewer (resolveAssignedWork) — judged by RECORD id. */
  assigned: { contactIds: string[]; listingIds: string[]; dealIds: string[] } | null
  /** Why — one entry per fact or grant that decided it. */
  basis: string[]
}

type ListSeat = "office_admin" | "team_lead" | "compliance" | "own" | "assigned" | "lead_desk" | "none"
function listSeatOf(userType: string | null | undefined): ListSeat {
  const seat = String(userType ?? "")
  if (TEAM_LEAD_USER_TYPES.has(seat)) return "team_lead"
  if (OFFICE_ADMIN_USER_TYPES.has(seat)) return "office_admin"
  if (TENANT_ADMIN_USER_TYPES.has(seat)) return "compliance" // the roster's one remaining seat (named above)
  if (assignedSeatOf(seat)) return "assigned"
  if (toCanonicalRole(seat) === "agent") return "own"
  if (LEAD_DESK_USER_TYPES.has(seat)) return "lead_desk"
  return "none"
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// ASSIGNED TO ME (wave 159 resume, lane 159A0 — owner ruling OC-5, ADDENDUM §E: "A named transaction coordinator and human ISA
// may read/work the Contacts, Listings and Deals explicitly assigned to them, no adjacent team/office"). The ONE resolver of a
// coordinator's / human ISA's assignments, from the live assignment facts (LIVE READ 2026-12-07):
//   · coordinator → Contacts: contacts.tc_user_id = their users.id. Deals: transactions.coordinator_id or a
//     transaction_assignments row naming one of THEIR transaction_coordinators rows (crossed through
//     transaction_coordinators.user_id — the coordinator id is not a users.id). Listings: the listing an assigned deal names
//     (transactions.listing_id) — the live schema records no other coordinator-to-listing assignment.
//   · human ISA (user_type 'isa'; the AI ISA is a `system` seat) → Contacts: contacts.isa_user_id (OWNER SQL m1350 — NOT
//     APPLIED: until it is, the read names a column the database lacks and the ISA is REFUSED, never shown a tenant list).
//     Listings / Deals: none — no explicit ISA assignment exists for them (owner-held, stated, not inferred).
// THE WRITER of both contact columns is ONE door: app/actions/contact-reassignment.ts contactHelperAssignmentAction (the contact's
// own agent, or a brokerage admin whose reach covers the contact's agent, assigns or clears them).
// Every read is pinned to the SESSION tenant and its error read; any refusal is { ok: false } (fail closed), never an empty
// "nothing assigned".
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export type AssignedRecordKind = "contact" | "listing" | "deal"
export interface AssignedWorkScope {
  brokerageId: string
  seat: "tc" | "isa"
  contactIds: string[]
  listingIds: string[]
  dealIds: string[]
  basis: string[]
}

/** PURE: which assignment seat a user_type is — a coordinator (any spelling toCanonicalRole maps to `tc`) or a HUMAN ISA.
 *  Exported (wave 159 resume, lane 159A3) so the people doors ask THIS test rather than each spelling its own (CLAUDE.md §6):
 *  lib/auth/contact-access.ts, lib/search/scoped-record-search.ts and app/api/agent-assistant/tool-call/route.ts. The assignment
 *  door (app/actions/contact-reassignment.ts contactHelperAssignmentAction, lane 159A0) asks it of the assignee and of the session
 *  seat, so "who may be assigned" and "who works by assignment" cannot disagree. */
export function assignedSeatOf(userType: string | null | undefined): "tc" | "isa" | null {
  const seat = String(userType ?? "")
  if (seat === "isa") return "isa"
  return toCanonicalRole(seat) === "tc" ? "tc" : null
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// THE COORDINATOR CROSSING — the ONE crossing between a transaction_coordinators row and a PERSON, from either end (wave 159).
//
// transactions.coordinator_id and transaction_assignments.coordinator_id FK transaction_coordinators.id (scripts/schema-fk-map.ts).
// That id is NOT a users.id and NOT an agents.id — the three classes are disjoint (CLAUDE.md §3) — so neither column is ever
// compared to a person's id, nor written where one is expected. The PERSON is transaction_coordinators.user_id, read INSIDE the
// tenant, and only a row whose is_active is not false counts: an inactive coordinator row assigns nothing and names nobody.
// resolveAssignedWork (below) asks this from the person's end. The three answers here are the same rule for a caller that holds
// another end of it, so no reader spells the crossing — or its "active" test — a second time (CLAUDE.md §6):
//   · resolveCoordinatorRecordIdsForUser   a person → their ACTIVE coordinator rows (where resolveAssignedWork starts);
//   · resolveUserIdsForCoordinatorRecords  coordinator ids → the people (a caller already holding a deal's coordinator_id) — the
//                                          sibling of lib/kernel/agent-identity.ts resolveUserIdsForAgentRecords, same shape;
//   · resolveDealCoordinatorUserIds        deals → the people assigned to each, by BOTH facts resolveAssignedWork reads (the
//                                          deal's own coordinator_id and its transaction_assignments rows), so "this deal is in
//                                          that coordinator's assigned work" and "that coordinator is on this deal" are one answer.
// WHAT IT REPLACED: readers that took the column for another id class — lib/kernel/deal-save-huddle.ts crossed it as an agents.id
// or else a users.id, the delivery-failure and CDA-deadline bells and the title / preliminary-statement bells wrote it into a
// users.id recipient, the workflow task step into an assignee, the preliminary-statement gate compared it to the session's
// users.id, and the coordinator's own brief filtered it by the viewer's users.id — none of which can match a real assignment — and
// the doors that crossed it correctly but each in their own words, most without the "active" test (the closing question's gates,
// the governing-terms and representation-review notices, the portal answer's deal context, the deal-parties packet, the
// commission-term and addendum deal teams, deal-work ownership, the marketing approver's facts, the staff learning context).
// NOT HERE, by design: the surfaces that manage or show the roster ROW itself and never cross it to a person — Settings → Team →
// TC, seat provisioning (lib/kernel/users.ts), the deal page's "Assign TC" picker and its writer (app/actions/multi-persona.ts),
// and the coordinator dashboard's own profile read.
// Every read is tenant-pinned and its error is read: a refused read is { ok: false }, never an empty answer that would read as
// "no coordinator" (CLAUDE.md §3, §4).
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Any client that can read a table — the session's, the service client, or a door's own narrowed `{ from }` view of one. */
type TableReader = { from: (table: string) => any }
type CoordinatorRecord = { id: string; user_id: string | null }
const COORDINATOR_ID_CHUNK = 200

/** THE ONE READ: this tenant's ACTIVE transaction_coordinators rows — a person's, or the rows these ids name. */
async function readActiveCoordinatorRecords(
  svc: TableReader,
  brokerageId: string,
  by: { userId: string } | { ids: string[] },
): Promise<{ ok: true; rows: CoordinatorRecord[] } | { ok: false; error: string }> {
  const rows: CoordinatorRecord[] = []
  const take = (res: { data: unknown; error: { message?: string } | null }): string | null => {
    if (res.error) return `transaction_coordinators read refused: ${res.error.message ?? "unknown error"}`
    for (const r of (res.data ?? []) as Array<{ id: string; user_id: string | null; is_active?: boolean | null }>) {
      if (r.is_active !== false) rows.push({ id: r.id, user_id: r.user_id ?? null })
    }
    return null
  }
  const read = () => svc.from("transaction_coordinators").select("id, user_id, is_active").eq("brokerage_id", brokerageId)
  if ("userId" in by) {
    const refused = take(await read().eq("user_id", by.userId))
    if (refused) return { ok: false, error: refused }
    return { ok: true, rows }
  }
  for (let i = 0; i < by.ids.length; i += COORDINATOR_ID_CHUNK) {
    const refused = take(await read().in("id", by.ids.slice(i, i + COORDINATOR_ID_CHUNK)))
    if (refused) return { ok: false, error: refused }
  }
  return { ok: true, rows }
}

/** A person → the ids of their ACTIVE coordinator rows in this tenant (empty: they coordinate nothing here). */
export async function resolveCoordinatorRecordIdsForUser(
  svc: TableReader,
  brokerageId: string,
  userId: string,
): Promise<{ ok: true; coordinatorIds: string[] } | { ok: false; error: string }> {
  if (!brokerageId || !userId) return { ok: true, coordinatorIds: [] }
  const read = await readActiveCoordinatorRecords(svc, brokerageId, { userId })
  if (!read.ok) return read
  return { ok: true, coordinatorIds: read.rows.map((r) => r.id) }
}

/**
 * transaction_coordinators.id → users.id, batched and tenant-pinned. A coordinator id missing from the map is a row that is
 * inactive, gone, without a person, or another tenant's — callers must NOT substitute the coordinator id for it.
 */
export async function resolveUserIdsForCoordinatorRecords(
  svc: TableReader,
  brokerageId: string,
  coordinatorRecordIds: ReadonlyArray<string | null | undefined>,
): Promise<{ ok: true; userIdByCoordinatorId: Map<string, string> } | { ok: false; error: string }> {
  const userIdByCoordinatorId = new Map<string, string>()
  const ids = [...new Set(coordinatorRecordIds.filter((x): x is string => typeof x === "string" && !!x))]
  if (!brokerageId || ids.length === 0) return { ok: true, userIdByCoordinatorId }
  const read = await readActiveCoordinatorRecords(svc, brokerageId, { ids })
  if (!read.ok) return read
  for (const r of read.rows) if (r.user_id) userIdByCoordinatorId.set(r.id, r.user_id)
  return { ok: true, userIdByCoordinatorId }
}

// ─── ASSIGNMENT ROWS THAT ARE STILL LIVE (wave 159 round Y follow-up, lane Y5, owner ruling §2C) ─────────────────────────────────
// "Assigned human ISA and TC see only records/deals/listings actually assigned": when a deal's primary coordinator is REASSIGNED
// the previous coordinator's transaction_assignments row is ENDED (ended_at / ended_by — never deleted, so the history stays) and
// admits nobody, unless the admin kept them as a NAMED HELPER (is_primary=false, ended_at null — recorded on the same receipt,
// lib/transactions/tc-pool.ts writeCoordinatorAssignment). THE ONE READ every access reader uses, so "ended" has one spelling.
// Before m1415 (owner-held) the ended_at column does not exist: there a helper concept cannot exist either, so a row that is not
// the primary admits nobody — fail CLOSED, never "the previous coordinator keeps seeing the deal".
export interface LiveAssignmentRow { transaction_id: string | null; coordinator_id: string | null; is_primary: boolean | null; assigned_at: string | null }

/** A refused select that names the absent ended_at column (PostgREST 42703 / PGRST204), as against any other refusal. */
function isEndedAtColumnAbsent(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false
  return /ended_at/i.test(String(error.message ?? "")) && (error.code === "42703" || error.code === "PGRST204" || /does not exist|could not find/i.test(String(error.message ?? "")))
}

export async function readLiveAssignmentRows(
  svc: TableReader,
  brokerageId: string,
  by: { transactionIds: string[] } | { coordinatorIds: string[] },
): Promise<{ ok: true; rows: LiveAssignmentRow[]; endedAtColumn: boolean } | { ok: false; error: string }> {
  const run = (columns: string) => {
    let q = svc.from("transaction_assignments").select(columns).eq("brokerage_id", brokerageId)
    q = "transactionIds" in by ? q.in("transaction_id", by.transactionIds) : q.in("coordinator_id", by.coordinatorIds)
    return q
  }
  const first = await run("transaction_id, coordinator_id, is_primary, assigned_at, ended_at")
  if (!first.error) {
    return { ok: true, rows: ((first.data ?? []) as Array<LiveAssignmentRow & { ended_at?: string | null }>).filter((r) => !r.ended_at), endedAtColumn: true }
  }
  if (!isEndedAtColumnAbsent(first.error)) return { ok: false, error: `transaction_assignments read refused: ${first.error.message ?? "unknown error"}` }
  const bare = await run("transaction_id, coordinator_id, is_primary, assigned_at")
  if (bare.error) return { ok: false, error: `transaction_assignments read refused: ${bare.error.message ?? "unknown error"}` }
  return { ok: true, rows: ((bare.data ?? []) as LiveAssignmentRow[]).filter((r) => r.is_primary === true), endedAtColumn: false }
}

/**
 * WHO COORDINATES THESE DEALS — each deal's ACTIVE assigned coordinators as users.id, the deal's own coordinator_id first, then
 * its transaction_assignments rows (primary first, then oldest). A deal that is not this tenant's has no entry; a deal with no
 * active coordinator has an empty one. The assignment row is tenant-pinned and the deal it names must be this tenant's too.
 */
export async function resolveDealCoordinatorUserIds(
  svc: TableReader,
  brokerageId: string,
  transactionIds: ReadonlyArray<string | null | undefined>,
): Promise<{ ok: true; userIdsByDeal: Map<string, string[]> } | { ok: false; error: string }> {
  const userIdsByDeal = new Map<string, string[]>()
  const dealIds = [...new Set(transactionIds.filter((x): x is string => typeof x === "string" && !!x))]
  if (!brokerageId || dealIds.length === 0) return { ok: true, userIdsByDeal }
  const coordinatorIdsByDeal = new Map<string, string[]>()
  for (let i = 0; i < dealIds.length; i += COORDINATOR_ID_CHUNK) {
    const chunk = dealIds.slice(i, i + COORDINATOR_ID_CHUNK)
    const [named, asg] = await Promise.all([
      svc.from("transactions").select("id, coordinator_id").eq("brokerage_id", brokerageId).in("id", chunk),
      readLiveAssignmentRows(svc, brokerageId, { transactionIds: chunk }),
    ])
    if (named.error) return { ok: false, error: `transactions (the deal's coordinator) read refused: ${named.error.message}` }
    if (!asg.ok) return { ok: false, error: asg.error }
    for (const t of (named.data ?? []) as Array<{ id: string; coordinator_id: string | null }>) coordinatorIdsByDeal.set(t.id, t.coordinator_id ? [t.coordinator_id] : [])
    const assignments = asg.rows
      .slice().sort((a, b) => Number(b.is_primary === true) - Number(a.is_primary === true) || String(a.assigned_at ?? "").localeCompare(String(b.assigned_at ?? "")))
    for (const a of assignments) {
      const onDeal = a.transaction_id ? coordinatorIdsByDeal.get(a.transaction_id) : undefined
      if (onDeal && a.coordinator_id && !onDeal.includes(a.coordinator_id)) onDeal.push(a.coordinator_id)
    }
  }
  const crossed = await resolveUserIdsForCoordinatorRecords(svc, brokerageId, [...coordinatorIdsByDeal.values()].flat())
  if (!crossed.ok) return crossed
  for (const [dealId, coordinatorIds] of coordinatorIdsByDeal) {
    userIdsByDeal.set(dealId, [...new Set(coordinatorIds.map((id) => crossed.userIdByCoordinatorId.get(id)).filter((x): x is string => !!x))])
  }
  return { ok: true, userIdsByDeal }
}

/** The records explicitly assigned to the SESSION's coordinator / human ISA in their own tenant. */
export async function resolveAssignedWork(
  svc: Svc,
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
): Promise<{ ok: true; scope: AssignedWorkScope } | { ok: false; error: string; unreadable?: true; notAssignedSeat?: true }> {
  const { userId, brokerageId } = viewer
  if (!userId || !brokerageId) return { ok: false, error: "Your seat could not be confirmed." }
  const seat = assignedSeatOf(viewer.userType)
  if (!seat) return { ok: false, error: "Only a transaction coordinator or an ISA works records assigned to them.", notAssignedSeat: true }
  const blind = (what: string) => ({ ok: false as const, error: `Your assigned ${what} could not be read — they are held until they can.`, unreadable: true as const })
  const me = await svc.from("users").select("id").eq("id", userId).eq("brokerage_id", brokerageId).maybeSingle()
  if (me.error) return blind("records")
  if (!me.data) return { ok: false, error: "Your seat is not in this brokerage." }

  if (seat === "isa") {
    const c = await svc.from("contacts").select("id").eq("brokerage_id", brokerageId).eq("isa_user_id", userId)
    if (c.error) return { ok: false, error: "ISA contact assignment is not recorded yet in this workspace (owner action pending) — no contact is shown until it is.", unreadable: true }
    const contactIds = ((c.data ?? []) as Array<{ id: string }>).map((r) => r.id)
    return { ok: true, scope: { brokerageId, seat, contactIds, listingIds: [], dealIds: [], basis: [`${contactIds.length} contact(s) assigned to this ISA`] } }
  }

  const [coordRes, contactRes] = await Promise.all([
    readCoordinatorAssignedDeals(svc, brokerageId, userId),
    svc.from("contacts").select("id").eq("brokerage_id", brokerageId).eq("tc_user_id", userId),
  ])
  if (!coordRes.ok) return blind(coordRes.what)
  if (contactRes.error) return blind("contacts")
  const contactIds = ((contactRes.data ?? []) as Array<{ id: string }>).map((r) => r.id)
  const { dealIds, listingIds } = coordRes
  return {
    ok: true,
    scope: { brokerageId, seat, contactIds, listingIds, dealIds, basis: [`${dealIds.length} deal(s), ${contactIds.length} contact(s), ${listingIds.length} listing(s) assigned to this coordinator`] },
  }
}

/**
 * THE COORDINATOR HALF of resolveAssignedWork, for ANY person (wave 159 round QZ, lane QQ — EV-SCOPE-07, directive §5: "A person
 * can carry multiple authorized memberships or responsibilities … Resolve the effective active scope for each operation rather
 * than unioning unrelated privileges into unrestricted access"). The deals a person coordinates through their ACTIVE
 * transaction_coordinators rows — transactions.coordinator_id, or a LIVE transaction_assignments row (readLiveAssignmentRows: an
 * ended row admits nobody) — and the listings those deals name. Asked by resolveAssignedWork for a coordinator seat, and by
 * resolveAgentWorkListScope for a person whose seat is something else (an agent who also coordinates team B's deals): the
 * assignment is a fact about the person's coordinator ROW, never about their user_type. No row: empty (they coordinate nothing).
 * Tenant-pinned; any refused read is { ok: false } naming what could not be read (fail closed — never "nothing assigned").
 */
async function readCoordinatorAssignedDeals(
  svc: TableReader,
  brokerageId: string,
  userId: string,
): Promise<{ ok: true; coordinatorIds: string[]; dealIds: string[]; listingIds: string[] } | { ok: false; what: string }> {
  const coordRes = await resolveCoordinatorRecordIdsForUser(svc, brokerageId, userId)
  if (!coordRes.ok) return { ok: false, what: "deals" }
  const coordIds = coordRes.coordinatorIds
  const deals = new Map<string, string | null>()
  if (coordIds.length) {
    const [named, asg] = await Promise.all([
      svc.from("transactions").select("id, listing_id").eq("brokerage_id", brokerageId).in("coordinator_id", coordIds),
      readLiveAssignmentRows(svc, brokerageId, { coordinatorIds: coordIds }),
    ])
    if (named.error || !asg.ok) return { ok: false, what: "deals" }
    for (const t of (named.data ?? []) as Array<{ id: string; listing_id: string | null }>) deals.set(t.id, t.listing_id ?? null)
    const extra = [...new Set(asg.rows.map((r) => r.transaction_id).filter((x): x is string => !!x && !deals.has(x)))]
    if (extra.length) {
      // The assignment row is tenant-pinned; the deal it names must be THIS tenant's too.
      const more = await svc.from("transactions").select("id, listing_id").eq("brokerage_id", brokerageId).in("id", extra)
      if (more.error) return { ok: false, what: "deals" }
      for (const t of (more.data ?? []) as Array<{ id: string; listing_id: string | null }>) deals.set(t.id, t.listing_id ?? null)
    }
  }
  const listingCandidates = [...new Set([...deals.values()].filter((x): x is string => !!x))]
  let listingIds: string[] = []
  if (listingCandidates.length) {
    const l = await svc.from("listings").select("id").eq("brokerage_id", brokerageId).in("id", listingCandidates)
    if (l.error) return { ok: false, what: "listings" }
    listingIds = ((l.data ?? []) as Array<{ id: string }>).map((r) => r.id)
  }
  return { ok: true, coordinatorIds: coordIds, dealIds: [...deals.keys()], listingIds }
}

/** PURE: is this record in an assignment scope? */
export function assignedWorkIncludes(scope: AssignedWorkScope, record: { kind: AssignedRecordKind; id: string | null | undefined; brokerageId?: string | null }): boolean {
  if (!record.id) return false
  if (record.brokerageId !== undefined && record.brokerageId !== scope.brokerageId) return false
  const ids = record.kind === "contact" ? scope.contactIds : record.kind === "listing" ? scope.listingIds : scope.dealIds
  return ids.includes(record.id)
}

/** The single-record door: may the SESSION's coordinator / human ISA work THIS contact, listing or deal? Fail closed. */
export async function assertAssignedWork(
  svc: Svc,
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
  record: { kind: AssignedRecordKind; id: string },
): Promise<{ ok: true; basis: string } | { ok: false; error: string; unreadable?: true }> {
  const r = await resolveAssignedWork(svc, viewer)
  if (!r.ok) return { ok: false, error: r.error, ...(r.unreadable ? { unreadable: true as const } : {}) }
  if (assignedWorkIncludes(r.scope, record)) return { ok: true, basis: `assigned ${record.kind}` }
  return { ok: false, error: `This ${record.kind} is not assigned to you — a coordinator or ISA works only the records assigned to them.` }
}

/**
 * WAVE 159 resume (lane 159A3 — OC-5 at the people doors). ONE record, the two answers above composed and nothing else: reach
 * over the record's OWNING agent (assertOverseesAgentWork, `{ agentId }` — own work, led teams, the office scope, the tenant,
 * compliance) or, for a coordinator / human ISA seat only, the record EXPLICITLY assigned to them (assertAssignedWork —
 * contacts.tc_user_id; the ISA's contacts.isa_user_id is OWNER SQL m1350, NOT APPLIED, so an ISA is refused in words until it
 * is). Nothing adjacent: an assigned seat's office, team or tenant never admits. The caller has already read the record INSIDE
 * the session tenant (its id and its agent_id). A refused read refuses (fail closed); every other seat keeps the owner refusal.
 */
export async function assertWorksAgentRecord(
  svc: Svc,
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
  record: { kind: AssignedRecordKind; id: string; agentId: string | null | undefined },
  what: string = record.kind,
  opts?: { act?: AgentWorkAct },
): Promise<{ ok: true; basis: string } | { ok: false; error: string; unreadable?: true }> {
  const owner = await assertOverseesAgentWork(svc, viewer, { agentId: record.agentId ?? null }, what, opts)
  if (owner.ok) return { ok: true, basis: owner.basis }
  if (owner.unreadable || !assignedSeatOf(viewer.userType)) return { ok: false, error: owner.error, ...(owner.unreadable ? { unreadable: true as const } : {}) }
  return assertAssignedWork(svc, viewer, { kind: record.kind, id: record.id })
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// AN AGENT'S OWN CONTACT (wave 159 resume, lane 159A0 — owner ruling OC-6, ADDENDUM §E: "An agent linked to their own users.id
// has full ordinary CRUD authority over their Contacts … An agent is never a superuser for other agents' records").
// Keyed on the SESSION's users.id. contacts.agent_id is an agents.id: it is crossed to a person ONLY through the one crossing
// above (readAgentInTenant: the agents row of the session tenant, its user_id) — never compared to a users.id, so an agents.id
// that equals another person's users.id (a same-string cross-class collision) admits nobody but the agents row's own person.
// The contact is read by its PRIMARY KEY contacts.id (never the secondary contacts.contact_id) and pinned to the session tenant.
// Lawful retention, privacy / suppression, contract custody and compliance safeguards stay the doors' own rules on top.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
export async function assertAgentOwnsContact(
  svc: Svc,
  viewer: { userId: string; brokerageId: string },
  contactId: string,
): Promise<{ ok: true; agentId: string } | { ok: false; error: string; unreadable?: true }> {
  if (!viewer.userId || !viewer.brokerageId || !contactId) return { ok: false, error: "Your seat or the contact could not be confirmed." }
  const { data, error } = await svc.from("contacts").select("id, agent_id").eq("id", contactId).eq("brokerage_id", viewer.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The contact could not be read — access is held until it can.", unreadable: true }
  const c = data as { id: string; agent_id: string | null } | null
  if (!c) return { ok: false, error: "Contact not found in your brokerage." }
  if (!c.agent_id) return { ok: false, error: "This contact is not assigned to an agent." }
  const read = await readAgentInTenant(svc, viewer.brokerageId, c.agent_id)
  if (!read.ok) return { ok: false, error: "The contact's agent could not be read — access is held until it can.", unreadable: true }
  if (read.row && read.row.user_id && read.row.user_id === viewer.userId) return { ok: true, agentId: read.row.id }
  return { ok: false, error: "Forbidden — not your contact." }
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
    ({ brokerageId, kind, canWrite: false, locationIds: [], teamIds: [], agentIds: [], userIds: [], agentOffice: {}, officeNames: {}, leads: null, assigned: null, basis })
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

  // OC-5: a coordinator / human ISA — their own work by owner, and the records explicitly assigned to them by record id.
  if (seat === "assigned") {
    const a = await resolveAssignedWork(svc, viewer)
    if (!a.ok) return { ok: false, error: a.error }
    let leads: LeadRowScope | null = null
    if (a.scope.seat === "isa") {
      const lv = await resolveLeadVisibility(svc, { userId, userType: viewer.userType, platformRole: null, brokerageId })
      if (!lv.allowed && lv.status === "unresolved") return { ok: false, error: "The lead desk could not be read — this list is held until it can." }
      leads = lv.allowed ? lv.scope : null
    }
    const own = await svc.from("agents").select("id").eq("user_id", userId).eq("brokerage_id", brokerageId)
    if (own.error) return { ok: false, error: "Your seat could not be read — this list is held until it can." }
    return {
      ok: true,
      scope: {
        ...base("assigned", a.scope.basis), canWrite: true, leads,
        agentIds: ((own.data ?? []) as Array<{ id: string }>).map((r) => r.id), userIds: [userId],
        assigned: { contactIds: a.scope.contactIds, listingIds: a.scope.listingIds, dealIds: a.scope.dealIds },
      },
    }
  }

  // The tenant's roster, read once — every agent, the people with an office or team pin, every team's office, the offices.
  const [agentsRes, pinnedRes, teamsRes, officesRes] = await Promise.all([
    svc.from("agents").select("id, user_id, team_id, location_id").eq("brokerage_id", brokerageId),
    svc.from("users").select("id, location_id, team_id").eq("brokerage_id", brokerageId).or("location_id.not.is.null,team_id.not.is.null"),
    svc.from("teams").select("id, location_id").eq("brokerage_id", brokerageId),
    svc.from("locations").select("id, status, name").eq("brokerage_id", brokerageId),
  ])
  if (agentsRes.error || pinnedRes.error || teamsRes.error || officesRes.error) return { ok: false, error: "Your brokerage's roster could not be read — this list is held until it can." }
  const agents = (agentsRes.data ?? []) as Array<{ id: string; user_id: string | null; team_id: string | null; location_id: string | null }>
  const person = new Map(((pinnedRes.data ?? []) as Array<{ id: string; location_id: string | null; team_id: string | null }>).map((u) => [u.id, u]))
  const teamOffice = new Map(((teamsRes.data ?? []) as Array<{ id: string; location_id: string | null }>).map((t) => [t.id, t.location_id ?? null]))
  const activeOffices = ((officesRes.data ?? []) as Array<{ id: string; status: string | null }>).filter((o) => (o.status ?? "active") === "active").map((o) => o.id)
  const officeNames: Record<string, string> = Object.fromEntries(((officesRes.data ?? []) as Array<{ id: string; name?: string | null }>).map((o) => [o.id, String(o.name ?? "").trim() || "Unnamed office"]))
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
      officeNames,
      leads: null, assigned: null,
    }
  }
  const everyone = () => true
  const tenantWide = (canWrite: boolean, basis: string[]) =>
    ({ ok: true as const, scope: build("tenant", canWrite, basis, activeOffices, [...teamOffice.keys()], everyone, everyone) })
  const ownWork = (basis: string[]) => ({ ok: true as const, scope: build("own", true, basis, [], [], () => false, () => false) })

  // EV-SCOPE-07 (wave 159 round QZ, lane QQ): a narrower seat whose PERSON also holds an active coordinator row works the deals
  // assigned to that row as well — the UNION of the two scoped sets (their seat's, and the explicit assignments), never the
  // tenant. readCoordinatorAssignedDeals is the coordinator half of resolveAssignedWork, so "assigned to them" has one meaning.
  // No coordinator row: the scope is returned unchanged (`assigned` stays null). A refused read refuses the list (fail closed).
  const withCoordination = async (r: { ok: true; scope: AgentWorkListScope }): Promise<{ ok: true; scope: AgentWorkListScope } | { ok: false; error: string }> => {
    if (r.scope.kind === "tenant") return r
    const c = await readCoordinatorAssignedDeals(svc, brokerageId, userId)
    if (!c.ok) return { ok: false, error: `Your assigned ${c.what} could not be read — this list is held until they can.` }
    if (c.coordinatorIds.length === 0) return r
    return {
      ok: true,
      scope: { ...r.scope, assigned: { contactIds: [], listingIds: c.listingIds, dealIds: c.dealIds }, basis: [...r.scope.basis, `also coordinates ${c.dealIds.length} assigned deal(s)`] },
    }
  }

  if (seat === "compliance") return tenantWide(false, ["compliance officer — tenant-wide, read only"])
  if (seat === "own") return withCoordination(ownWork(["own work"]))

  if (seat === "team_lead") {
    const res = await resolveTeamLeadContactScope(svc, { userId, brokerageId })
    if (!res.ok) return { ok: false, error: "Your team could not be read — this list is held until it can." }
    if (res.scope.kind === "brokerage") return tenantWide(true, ["team lead whose team is the tenant"])
    if (res.scope.kind === "none") return withCoordination(ownWork(["team lead who leads no team — own work"]))
    // The roster alone for anyone with an agents row (the precedence rule — ZA2, as assertOverseesAgentWork above); a person
    // with no agents row by their own users.team_id.
    const ledAgents = new Set(res.scope.agentIds), ledTeams = new Set(res.scope.teamIds)
    return withCoordination({
      ok: true,
      scope: build("teams", true, ["leads " + res.scope.teamIds.length + " team(s)"], [], res.scope.teamIds,
        (a) => ledAgents.has(a.id),
        (u) => {
          const a = firstAgentOf.get(u), t = person.get(u)?.team_id ?? null
          return a ? ledAgents.has(a.id) : (!!t && ledTeams.has(t))
        }),
    })
  }

  // The office admin — the ONE record-gate scope.
  const gate = await resolveRecordGateScope(svc, { userId, brokerageId })
  if (!gate.ok) return { ok: false, error: "Your office assignment could not be read — this list is held until it can." }
  if (gate.scope.kind === "tenant") return tenantWide(true, gate.scope.basis.length ? gate.scope.basis : ["tenant-wide"])
  const scope = gate.scope
  const inScope = (locationId: string | null, teamId: string | null) => recordInScope(scope, { locationId, teamId, ownWork: false })
  return withCoordination({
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
  })
}

/**
 * PURE — may this list include ONE record? Judged by its OWNER (`agentId` = agents.id, `userId` = users.id); a record that
 * names no owner (a team's or an office's configuration row) by its own `teamId` / `locationId`. The tenant must match when
 * the row carries one. Same answer as applyAgentWorkListScope for the same row. Kind `assigned` (a coordinator / human ISA,
 * OC-5): a row that names its `record` ({ kind: contact | listing | deal, id }) is judged by the assignment; one that does not
 * is judged by its owner (their own work). Any other narrower scope that carries `assigned` (EV-SCOPE-07 — a person whose seat
 * also holds a coordinator row, lane QQ) admits those records the same way: the union of the two sets, never more.
 */
export function agentWorkInListScope(
  scope: AgentWorkListScope,
  row: { brokerageId?: string | null; agentId?: string | null; userId?: string | null; teamId?: string | null; locationId?: string | null; record?: { kind: AssignedRecordKind; id: string | null | undefined } | null },
): boolean {
  if (scope.kind === "none" || scope.kind === "lead_desk") return false
  if (row.brokerageId !== undefined && row.brokerageId !== scope.brokerageId) return false
  if (scope.kind === "tenant") return true
  if (row.record && scope.assigned) {
    if (assignedWorkIncludes({ brokerageId: scope.brokerageId, seat: "tc", basis: [], ...scope.assigned }, { kind: row.record.kind, id: row.record.id })) return true
  }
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
 * owner column: an impossible filter — no rows, never "no filter". Kind `assigned` (OC-5): name the table's record kind and id
 * column (`record: "contact" | "listing" | "deal"`, `id` default "id") and the assigned ids are admitted beside the viewer's own.
 * WAVE 159 round QZ (lane QQ): `agents` names SEVERAL agents.id columns (a deal's agent_id / buyer_agent_id / seller_agent_id —
 * role-guard.ts agentsOnDeal's sides), and `records` names a table's columns that POINT AT an assignable record (a task's
 * transaction_id / contact_id / listing_id) so assigned work reaches the rows hanging off it. A narrower scope that carries
 * `assigned` (EV-SCOPE-07) admits those ids exactly as kind `assigned` does.
 */
export function applyAgentWorkListScope<Q>(
  query: Q,
  scope: AgentWorkListScope,
  columns: { brokerage?: string; agent?: string; agents?: string[]; user?: string; team?: string; record?: AssignedRecordKind; id?: string; records?: Array<{ kind: AssignedRecordKind; column: string }> },
): Q {
  const q = query as any
  const brokerageCol = columns.brokerage ?? "brokerage_id"
  if (scope.kind === "none" || scope.kind === "lead_desk") return q.eq(brokerageCol, NIL_UUID) as Q
  const scoped = q.eq(brokerageCol, scope.brokerageId)
  if (scope.kind === "tenant") return scoped as Q
  const terms: string[] = []
  const assignedIds = (kind: AssignedRecordKind): string[] =>
    !scope.assigned ? [] : kind === "contact" ? scope.assigned.contactIds : kind === "listing" ? scope.assigned.listingIds : scope.assigned.dealIds
  if (columns.record) {
    const ids = assignedIds(columns.record)
    if (ids.length) terms.push(`${columns.id ?? "id"}.in.(${ids.join(",")})`)
  }
  for (const r of columns.records ?? []) {
    const ids = assignedIds(r.kind)
    if (ids.length) terms.push(`${r.column}.in.(${ids.join(",")})`)
  }
  for (const col of [...(columns.agent ? [columns.agent] : []), ...(columns.agents ?? [])]) {
    if (scope.agentIds.length) terms.push(`${col}.in.(${scope.agentIds.join(",")})`)
  }
  if (columns.user && scope.userIds.length) terms.push(`${columns.user}.in.(${scope.userIds.join(",")})`)
  if (columns.team && scope.teamIds.length) terms.push(`${columns.team}.in.(${scope.teamIds.join(",")})`)
  if (terms.length === 0) return scoped.eq(brokerageCol, NIL_UUID) as Q
  return (terms.length === 1 ? scoped.or(terms[0]) : scoped.or(terms.join(","))) as Q
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE WORK BOARD (wave 159 round QZ, lane QQ — directive §2: "Team leads see their agents' deals, transactions, listings,
// shopping, Academy, support, tasks and marketing; assist through scoped assignment/oversight rights, not ownership theft or
// cross-team visibility. Single team is not a reason for tenant-wide reach.")
//
// The seven areas a person who oversees agents steps in on, each read through THE list scope above — never a role list, never
// `.eq("brokerage_id")` alone. A team lead gets the agents of the teams they LEAD (their own work included); an office broker their
// office; an agent their own work plus any deal their coordinator row is assigned (EV-SCOPE-07); a coordinator their assigned
// deals; the tenant owner / compliance officer the tenant. The owner columns are each table's own (scripts/schema-fk-map.ts):
//   deals       transactions.agent_id / buyer_agent_id / seller_agent_id (agents), the deal id for assigned work
//   listings    listings.agent_id (agents), the listing id for assigned work
//   shopping    showing_requests of the CONTACTS in scope (contacts.agent_id — agents; showing_requests names no agent)
//   academy     learning_assignments.agent_user_id (users)
//   support     support_tickets.agent_id (agents) or submitted_by_user_id (users)
//   tasks       tasks.assigned_to_agent_id (agents), or a task on an assigned deal / contact / listing
//   marketing   marketing_assets.agent_user_id (users) or team_id (teams in scope)
// FAIL CLOSED PER AREA: a refused read is that area `{ ok: false }` with words ("could not be read"), never an empty list that
// would read as "nothing to do" — and the other areas still show. The scope itself refusing refuses the whole board. Reads only.
// Runs on the client the caller hands in AFTER the session gate (the tenant and the viewer come from the session).
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export type AgentWorkBoardArea = "deals" | "listings" | "shopping" | "academy" | "support" | "tasks" | "marketing"
export const AGENT_WORK_BOARD_AREAS: ReadonlyArray<{ key: AgentWorkBoardArea; label: string; href: string }> = [
  { key: "deals", label: "Deals and transactions", href: "/dashboard/transactions" },
  { key: "listings", label: "Listings", href: "/dashboard/listings" },
  { key: "shopping", label: "Buyer shopping", href: "/crm" },
  { key: "academy", label: "Academy progress", href: "/academy" },
  { key: "support", label: "Support tickets", href: "/dashboard/support" },
  { key: "tasks", label: "Open tasks", href: "/dashboard/tasks" },
  { key: "marketing", label: "Marketing", href: "/dashboard/marketing" },
]
export interface AgentWorkBoardItem {
  id: string
  title: string
  /** Plain words (never a raw status code) — the caller shows it as is. */
  status: string | null
  when: string | null
  /** Whose work it is, as a person's name (null when the row names nobody the board can place). */
  owner: string | null
  href: string | null
}
export type AgentWorkBoardSection = { ok: true; items: AgentWorkBoardItem[] } | { ok: false; error: string }
export interface AgentWorkBoard {
  kind: AgentWorkListScope["kind"]
  basis: string[]
  /** How many agents' work the board covers (the viewer's own included when they have an agents row). */
  agentCount: number
  areas: Record<AgentWorkBoardArea, AgentWorkBoardSection>
}

/**
 * WHOSE COMMISSION BOARD (wave 159 round QZ, lane QQ). The team page's leaderboard tier, read off the viewer's LIST SCOPE. CLAUDE.md
 * §5: commission amounts are shown to the team lead for THEIR teams — never the brokerage's. The page's own tier answers "brokerage"
 * for a team lead (TENANT_ADMIN_USER_TYPES holds team_lead), so the board said "brokerage-wide" to a lead and asked the tenant's
 * whole ledger, leaving row security to narrow it. Here a scope of led teams gives those teams' agents (agents.id — the class
 * agent_commissions.agent_id holds) and their team ids; a scope that could not be read HOLDS the board (never the brokerage's in its
 * place); every other scope keeps the page's tier. Platform staff keep the page's tier (their reach is the support grant, judged
 * elsewhere). Pure: the scope was resolved by resolveAgentWorkListScope.
 */
export type CommissionBoardTier = "brokerage" | "team" | "self" | "none"
export function commissionBoardReach(input: { tier: CommissionBoardTier; scope: AgentWorkListScope | null; platformStaff: boolean }):
  { tier: CommissionBoardTier | "held"; agentIds: string[] | null; teamIds: string[] } {
  const unchanged = { tier: input.tier, agentIds: null, teamIds: [] as string[] }
  if (input.platformStaff || input.tier === "self" || input.tier === "none") return unchanged
  if (!input.scope) return { tier: "held", agentIds: [], teamIds: [] }
  if (input.scope.kind === "teams") return { tier: "team", agentIds: [...input.scope.agentIds], teamIds: [...input.scope.teamIds] }
  return unchanged
}

/** "under_contract" → "Under contract"; null stays null. A status is a word on the board, never a code. */
const boardWords = (s: unknown): string | null => {
  const t = String(s ?? "").trim()
  if (!t) return null
  const w = t.replace(/[_-]+/g, " ").toLowerCase()
  return w.charAt(0).toUpperCase() + w.slice(1)
}

export async function loadAgentWorkBoard(
  svc: Svc,
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
  opts?: { limit?: number },
): Promise<{ ok: true; board: AgentWorkBoard } | { ok: false; error: string }> {
  const listed = await resolveAgentWorkListScope(svc, viewer)
  if (!listed.ok) return { ok: false, error: listed.error }
  const scope = listed.scope
  if (scope.kind === "none" || scope.kind === "lead_desk") return { ok: false, error: "Your seat does not oversee any agent's work." }
  const limit = Math.min(Math.max(opts?.limit ?? 8, 1), 50)
  const brokerageId = scope.brokerageId
  const refused = (what: string): AgentWorkBoardSection => ({ ok: false, error: `${what} could not be read right now — this part of the board is held until it can.` })
  type R = Record<string, any>
  const ownerAgent: Array<string | null> = [], ownerUser: Array<string | null> = []
  const rowsOf = (res: { data: unknown; error: unknown }): R[] | null => (res.error ? null : ((res.data ?? []) as R[]))

  const [dealsRes, listingsRes, academyRes, supportRes, tasksRes, marketingRes, contactsRes] = await Promise.all([
    applyAgentWorkListScope(svc.from("transactions").select("id, property_address, deal_name, status, stage, agent_id, estimated_close_date, updated_at").eq("brokerage_id", brokerageId).is("deleted_at", null),
      scope, { agents: ["agent_id", "buyer_agent_id", "seller_agent_id"], record: "deal" }).order("updated_at", { ascending: false }).limit(limit),
    applyAgentWorkListScope(svc.from("listings").select("id, address, city, status, agent_id, list_price, updated_at").eq("brokerage_id", brokerageId).is("deleted_at", null),
      scope, { agent: "agent_id", record: "listing" }).order("updated_at", { ascending: false }).limit(limit),
    applyAgentWorkListScope(svc.from("learning_assignments").select("id, agent_user_id, module_id, status, due_at, completed_at, created_at, learning_modules ( title )").eq("brokerage_id", brokerageId).is("dismissed_at", null),
      scope, { user: "agent_user_id" }).order("created_at", { ascending: false }).limit(limit),
    applyAgentWorkListScope(svc.from("support_tickets").select("id, subject, status, priority, lane, agent_id, submitted_by_user_id, created_at").eq("brokerage_id", brokerageId),
      scope, { agent: "agent_id", user: "submitted_by_user_id" }).order("created_at", { ascending: false }).limit(limit),
    applyAgentWorkListScope(svc.from("tasks").select("id, title, status, priority, due_date, assigned_to_agent_id, transaction_id, contact_id, listing_id").eq("brokerage_id", brokerageId).is("completed_at", null),
      scope, { agent: "assigned_to_agent_id", records: [{ kind: "deal", column: "transaction_id" }, { kind: "contact", column: "contact_id" }, { kind: "listing", column: "listing_id" }] })
      .order("due_date", { ascending: true }).limit(limit),
    applyAgentWorkListScope(svc.from("marketing_assets").select("id, asset_name, asset_type, approval_status, agent_user_id, team_id, created_at").eq("brokerage_id", brokerageId),
      scope, { user: "agent_user_id", team: "team_id" }).order("created_at", { ascending: false }).limit(limit),
    applyAgentWorkListScope(svc.from("contacts").select("id, first_name, last_name, agent_id").eq("brokerage_id", brokerageId).is("deleted_at", null),
      scope, { agent: "agent_id", record: "contact" }).limit(500),
  ])

  const areas = {} as Record<AgentWorkBoardArea, AgentWorkBoardSection>
  const deals = rowsOf(dealsRes)
  areas.deals = deals ? { ok: true, items: deals.map((d) => { ownerAgent.push(d.agent_id ?? null); return { id: d.id, title: String(d.property_address ?? d.deal_name ?? "Untitled deal"), status: boardWords(d.stage ?? d.status), when: d.estimated_close_date ?? null, owner: d.agent_id ?? null, href: `/dashboard/transactions/${d.id}` } }) } : refused("Deals")
  const listings = rowsOf(listingsRes)
  areas.listings = listings ? { ok: true, items: listings.map((l) => { ownerAgent.push(l.agent_id ?? null); return { id: l.id, title: [l.address, l.city].filter(Boolean).join(", ") || "Untitled listing", status: boardWords(l.status), when: l.updated_at ?? null, owner: l.agent_id ?? null, href: `/dashboard/listings/${l.id}` } }) } : refused("Listings")
  const support = rowsOf(supportRes)
  // The two support conversations have different answerers (lib/support/ticket-constants.ts ticketAnsweredBy): a ticket to
  // the brokerage office is this office's to answer; a ticket to platform support waits on the platform. The board says
  // which, instead of listing both as one pile; an unknown lane says so rather than guessing.
  areas.support = support ? { ok: true, items: support.map((t) => { ownerAgent.push(t.agent_id ?? null); ownerUser.push(t.submitted_by_user_id ?? null)
    const answerer = ticketAnsweredBy(t.lane)
    const waitsOn = answerer === "brokerage_office" ? "for your office" : answerer === "platform_support" ? "with platform support" : "lane unknown"
    return { id: t.id, title: String(t.subject ?? "Support ticket"), status: [boardWords(t.status), waitsOn].filter(Boolean).join(" · "), when: t.created_at ?? null, owner: t.agent_id ?? (t.submitted_by_user_id ? `u:${t.submitted_by_user_id}` : null), href: "/dashboard/support" } }) } : refused("Support tickets")
  const tasks = rowsOf(tasksRes)
  areas.tasks = tasks ? { ok: true, items: tasks.map((t) => { ownerAgent.push(t.assigned_to_agent_id ?? null); return { id: t.id, title: String(t.title ?? "Task"), status: boardWords(t.priority ? `${t.priority} priority` : t.status), when: t.due_date ?? null, owner: t.assigned_to_agent_id ?? null, href: t.transaction_id ? `/dashboard/transactions/${t.transaction_id}` : "/dashboard/tasks" } }) } : refused("Tasks")
  const marketing = rowsOf(marketingRes)
  areas.marketing = marketing ? { ok: true, items: marketing.map((m) => { ownerUser.push(m.agent_user_id ?? null); return { id: m.id, title: String(m.asset_name ?? boardWords(m.asset_type) ?? "Marketing piece"), status: boardWords(m.approval_status), when: m.created_at ?? null, owner: m.agent_user_id ? `u:${m.agent_user_id}` : null, href: "/dashboard/marketing" } }) } : refused("Marketing")

  // Academy: the module's title rides the tenant-pinned assignment read as its embed (learning_assignments.module_id → learning_modules,
  // the one FK — the same read app/actions/admin/staff-360.ts makes). A module row with no tenant is the platform's and is
  // still reached that way; a second, unpinned read of the catalog by id is not made.
  const academy = rowsOf(academyRes)
  if (!academy) areas.academy = refused("Academy progress")
  else {
    const titleOf = (a: R): string | null => { const m = Array.isArray(a.learning_modules) ? a.learning_modules[0] : a.learning_modules; return m && typeof m.title === "string" && m.title.trim() ? m.title : null }
    areas.academy = { ok: true, items: academy.map((a) => { ownerUser.push(a.agent_user_id ?? null); return { id: a.id, title: titleOf(a) ?? "An assigned Academy module", status: a.completed_at ? "Completed" : boardWords(a.status), when: a.due_at ?? a.created_at ?? null, owner: a.agent_user_id ? `u:${a.agent_user_id}` : null, href: "/academy" } }) }
  }

  // Buyer shopping: the showing requests of the contacts in scope (a showing request names its contact, never an agent).
  const contacts = rowsOf(contactsRes)
  if (!contacts) areas.shopping = refused("Buyer shopping")
  else if (contacts.length === 0) areas.shopping = { ok: true, items: [] }
  else {
    const byContact = new Map(contacts.map((c) => [c.id, c]))
    const sr = await svc.from("showing_requests").select("id, contact_id, property_address, property_city, status, requested_date, created_at").eq("brokerage_id", brokerageId)
      .in("contact_id", [...byContact.keys()]).order("created_at", { ascending: false }).limit(limit)
    const shown = rowsOf(sr)
    areas.shopping = shown ? { ok: true, items: shown.map((s) => {
      const c = byContact.get(s.contact_id)
      ownerAgent.push(c?.agent_id ?? null)
      const who = [c?.first_name, c?.last_name].filter(Boolean).join(" ") || "A buyer"
      return { id: s.id, title: `${who} — ${[s.property_address, s.property_city].filter(Boolean).join(", ") || "a home"}`, status: boardWords(s.status), when: s.requested_date ?? s.created_at ?? null, owner: c?.agent_id ?? null, href: `/crm/contacts/${s.contact_id}` }
    }) } : refused("Buyer shopping")
  }

  // Owners as NAMES (agents.id → their person; users.id directly) — never an id on the board. A refused name read leaves the
  // owner blank ("names could not be read" is cosmetic; the rows themselves were scoped above).
  const agentIds = [...new Set(ownerAgent.filter((x): x is string => !!x))]
  const agentRows = agentIds.length ? await svc.from("agents").select("id, user_id").eq("brokerage_id", brokerageId).in("id", agentIds) : { data: [], error: null }
  const agentUser = new Map(((agentRows.error ? [] : agentRows.data ?? []) as R[]).map((a) => [a.id, a.user_id as string | null]))
  const userIds = [...new Set([...agentUser.values(), ...ownerUser].filter((x): x is string => !!x))]
  const userRows = userIds.length ? await svc.from("users").select("id, first_name, last_name").eq("brokerage_id", brokerageId).in("id", userIds) : { data: [], error: null }
  const nameOf = new Map(((userRows.error ? [] : userRows.data ?? []) as R[]).map((u) => [u.id, [u.first_name, u.last_name].filter(Boolean).join(" ") || null]))
  for (const key of Object.keys(areas) as AgentWorkBoardArea[]) {
    const section = areas[key]
    if (!section.ok) continue
    for (const item of section.items) {
      const o = item.owner
      item.owner = !o ? null : o.startsWith("u:") ? nameOf.get(o.slice(2)) ?? null : nameOf.get(agentUser.get(o) ?? "") ?? null
    }
  }
  return { ok: true, board: { kind: scope.kind, basis: scope.basis, agentCount: scope.agentIds.length, areas } }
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

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// AN OFFICE'S BILLING (wave 159 resume, lane 159A0 — owner ruling OC-2, ADDENDUM §E/§K: "Office brokers are scoped to their own
// office/location, with access to their office's billing page (read/appropriate scoped action); no other office's invoices or
// payouts … billing write/refund/payment changes still use proper finance/owner authority").
//   · WHO: the books' seats — BROKERAGE_FINANCE_ADMIN_USER_TYPES (m472: never a team lead) — and the compliance officer, who
//     READS the books tenant-wide and never keeps them (m467; CLAUDE.md §4). Every other seat is refused.
//   · WHICH OFFICE: lib/kernel/resolve-user-office.ts resolveRecordGateScope, read on this call — the ONE record-gate scope. A
//     tenant scope (a tenant leadership grant, the owner of record, or a tenant with fewer than two active offices) reads every
//     office and the tenant's own account (`locationId: null` — the subscription, the plan, the payment method); an office
//     scope reads ONLY its own offices, never the tenant account.
//   · CHANGE A PAYMENT (payment method, refund, payment change): a books seat with the TENANT scope only — an office broker of a
//     multi-office tenant reads their office's billing and changes nothing; the compliance officer never.
//   · The office is read INSIDE the session tenant (another tenant's office id is "not in your brokerage"). Fail closed.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export type OfficeBillingAct = "read" | "change_payment"

/** May the SESSION's seat open THIS office's billing (`locationId`), or the tenant's own account (`locationId: null`)? */
export async function assertOfficeBillingReach(
  svc: Svc,
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
  req: { locationId: string | null; act: OfficeBillingAct },
): Promise<{ ok: true; basis: string; tenantWide: boolean } | { ok: false; error: string; unreadable?: true }> {
  if (!viewer.userId || !viewer.brokerageId) return { ok: false, error: "Your seat could not be confirmed." }
  const seat = String(viewer.userType ?? "").toLowerCase()
  const books = BROKERAGE_FINANCE_ADMIN_USER_TYPES.has(seat)
  const compliance = toCanonicalRole(seat) === "compliance_officer"
  if (!books && !compliance) return { ok: false, error: "Billing is opened by the tenant owner, finance or an office's broker." }
  if (req.act !== "read" && req.act !== "change_payment") return { ok: false, error: "That is not a billing action." }
  const blind = (what: string) => ({ ok: false as const, error: `${what} could not be read — billing is held until it can.`, unreadable: true as const })
  const me = await svc.from("users").select("id").eq("id", viewer.userId).eq("brokerage_id", viewer.brokerageId).maybeSingle()
  if (me.error) return blind("Your seat")
  if (!me.data) return { ok: false, error: "Your seat is not in this brokerage." }
  if (req.locationId) {
    const o = await svc.from("locations").select("id").eq("id", req.locationId).eq("brokerage_id", viewer.brokerageId).maybeSingle()
    if (o.error) return blind("The office")
    if (!o.data) return { ok: false, error: "That office is not in your brokerage." }
  }
  if (compliance) {
    if (req.act === "read") return { ok: true, basis: "compliance officer — reads the books tenant-wide, never keeps them", tenantWide: true }
    return { ok: false, error: "A compliance officer reads the books and never changes a payment — the tenant owner or finance does." }
  }
  const gate = await resolveRecordGateScope(svc, { userId: viewer.userId, brokerageId: viewer.brokerageId })
  if (!gate.ok) return blind("Your office assignment")
  const basis = gate.scope.basis.join("; ") || gate.scope.kind
  if (gate.scope.kind === "tenant") return { ok: true, basis, tenantWide: true }
  if (req.act === "change_payment") return { ok: false, error: "Payment-method, refund and payment changes need the tenant owner's or finance's authority — an office broker reads their office's billing." }
  if (!req.locationId) return { ok: false, error: "The workspace's own account is opened by the tenant owner or finance — an office broker opens their office's billing." }
  if (gate.scope.locationIds.includes(req.locationId)) return { ok: true, basis, tenantWide: false }
  return { ok: false, error: "This office's billing belongs to an office outside your assignment." }
}

/**
 * WHO MAY CANCEL THE TENANT'S SUBSCRIPTION ONLINE (wave 160 LP2): the tenant's OWNER OF RECORD whatever their seat type (a solo
 * agent who bought the plan is not on the finance roster), else exactly who assertOfficeBillingReach lets change a payment. The
 * cancel door and the billing emails ask this ONE question, so an email never sends a person to a button that refuses them.
 */
export async function assertSubscriptionCancelReach(
  svc: Svc,
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
): Promise<{ ok: true; basis: string } | { ok: false; error: string; unreadable?: true }> {
  if (!viewer.userId || !viewer.brokerageId) return { ok: false, error: "Your seat could not be confirmed." }
  const { resolveOwnerOfRecordSeat } = await import("@/lib/kernel/resolve-user-office")
  const { data: b, error } = await svc.from("brokerages").select("plan_tier, billing_metadata").eq("id", viewer.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The tenant record could not be read — billing is held until it can.", unreadable: true }
  const owner = await resolveOwnerOfRecordSeat(svc, viewer.brokerageId, { roster: ["agent", ...TENANT_ADMIN_USER_TYPES], billingMetadata: (b as { billing_metadata?: unknown } | null)?.billing_metadata ?? null })
  if (!owner.ok) return { ok: false, error: "The owner of record could not be read — billing is held until it can.", unreadable: true }
  if (owner.seat?.id === viewer.userId && (owner.basis === "owner_of_record" || (b as { plan_tier?: string | null } | null)?.plan_tier === "solo_agent")) return { ok: true, basis: "owner of record" }
  const r = await assertOfficeBillingReach(svc, viewer, { locationId: null, act: "change_payment" })
  return r.ok ? { ok: true, basis: r.basis } : { ok: false, error: r.error, ...(r.unreadable ? { unreadable: true as const } : {}) }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE BROKERAGE'S MONEY POLICY (wave 159, lane 159F1 — review finding R2A-03; owner, verbatim: "owners should be tenant wide and
// brokers should be per location"; tenant-wide money POLICY is the tenant owner of record's / the tenant finance tier's). A fee
// schedule, the payout timing, who sends the commission money and who issues a team's 1099 were set by any seat on the finance
// roster — a list of user types, not a reach — so an office broker of a multi-office tenant set them for EVERY office (and the
// cron charged an `all_agents` fee to every office's agents). The SAME rule the office billing above asks, applied to a policy:
//   · WHO: a books seat (BROKERAGE_FINANCE_ADMIN_USER_TYPES), or the tenant's principal judged as the books doors judge it
//     (resolve-user-role.ts booksReachUserType: a team lead whose team IS the tenant). A compliance officer reads money policy and
//     never sets it (m467). Everyone else is refused.
//   · WHAT: `{ kind: "tenant" }` (the whole brokerage) needs the TENANT scope (lib/kernel/resolve-user-office.ts
//     resolveRecordGateScope — a tenant leadership grant, the owner of record, or a tenant with fewer than two active offices);
//     `{ kind: "team" }` a team inside the seat's scope; `{ kind: "agents" }` every named agent inside the seat's reach
//     (assertOverseesAgentWork — the ONE rule). Every named team or agent is first read INSIDE the session tenant: an id from
//     another tenant, or one that does not exist, refuses (a request value is never trusted).
//   · Fail closed: a read that cannot run refuses (`unreadable`). The refusal names who can, never a figure or an id.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export type MoneyPolicyTarget = { kind: "tenant" } | { kind: "team"; teamId: string } | { kind: "agents"; agentIds: readonly string[] }

/** May the SESSION's seat set money policy for THIS target? (`isTenantPrincipal` from the session's own principal fact.) */
export async function assertMoneyPolicyReach(
  svc: Svc,
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined; isTenantPrincipal?: boolean | null },
  target: MoneyPolicyTarget,
): Promise<{ ok: true; basis: string; tenantWide: boolean } | { ok: false; error: string; unreadable?: true }> {
  if (!viewer.userId || !viewer.brokerageId) return { ok: false, error: "Your seat could not be confirmed." }
  const seat = String(viewer.userType ?? "").toLowerCase()
  const books = BROKERAGE_FINANCE_ADMIN_USER_TYPES.has(seat)
  const principal = !books && viewer.isTenantPrincipal === true
  if (toCanonicalRole(seat) === "compliance_officer") return { ok: false, error: "A compliance officer reads the brokerage's money policy and never sets it — the tenant owner or finance does." }
  if (!books && !principal) return { ok: false, error: "Money policy is set by the tenant owner or finance, or by an office's broker for their own office." }
  const blind = (what: string) => ({ ok: false as const, error: `${what} could not be read — nothing was changed.`, unreadable: true as const })
  const me = await svc.from("users").select("id").eq("id", viewer.userId).eq("brokerage_id", viewer.brokerageId).maybeSingle()
  if (me.error) return blind("Your seat")
  if (!me.data) return { ok: false, error: "Your seat is not in this brokerage." }
  if (target.kind === "team") {
    const t = await svc.from("teams").select("id").eq("id", target.teamId).eq("brokerage_id", viewer.brokerageId).maybeSingle()
    if (t.error) return blind("The team")
    if (!t.data) return { ok: false, error: "That team is not in your brokerage." }
  }
  let agentIds: string[] = []
  if (target.kind === "agents") {
    agentIds = [...new Set(target.agentIds.map(String))]
    if (agentIds.length === 0) return { ok: false, error: "No agents were named — nothing was changed." }
    const a = await svc.from("agents").select("id").eq("brokerage_id", viewer.brokerageId).in("id", agentIds)
    if (a.error) return blind("The named agents")
    if (((a.data ?? []) as Array<{ id: string }>).length !== agentIds.length) return { ok: false, error: "One or more of the named agents is not in your brokerage — nothing was changed." }
  }
  const officeWords = "Money policy for the whole brokerage is set by the tenant owner or finance — an office broker sets it only for their own office's teams or agents."
  if (principal) {
    // The principal of a solo / team tenant: tenant-wide exactly when their team IS the tenant (booksReachUserType's reading).
    const res = await resolveTeamLeadContactScope(svc, { userId: viewer.userId, brokerageId: viewer.brokerageId })
    if (!res.ok) return blind("Your team")
    if (res.scope.kind === "brokerage") return { ok: true, basis: "tenant principal whose team is the tenant", tenantWide: true }
    return { ok: false, error: officeWords }
  }
  const gate = await resolveRecordGateScope(svc, { userId: viewer.userId, brokerageId: viewer.brokerageId })
  if (!gate.ok) return blind("Your office assignment")
  const basis = gate.scope.basis.join("; ") || gate.scope.kind
  if (gate.scope.kind === "tenant") return { ok: true, basis, tenantWide: true }
  if (target.kind === "tenant") return { ok: false, error: officeWords }
  if (target.kind === "team") {
    return gate.scope.teamIds.includes(target.teamId) ? { ok: true, basis, tenantWide: false } : { ok: false, error: "That team belongs to an office outside your assignment — its money policy is set by that office's broker or the tenant owner." }
  }
  for (const agentId of agentIds) {
    const reach = await assertOverseesAgentWork(svc, { userId: viewer.userId, brokerageId: viewer.brokerageId, userType: seat }, { agentId }, "agent")
    if (!reach.ok) return reach.unreadable ? blind("An agent's office") : { ok: false, error: "One or more of the named agents works in an office outside your assignment — their money policy is set by that office's broker or the tenant owner." }
  }
  return { ok: true, basis, tenantWide: false }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE COMPLIANCE OFFICER'S WRITE (wave 159 resume, lane 159A0 — owner ruling OC-4, ADDENDUM §E: "Compliance officers may inspect,
// correct, approve and send campaigns and amend authorized compliance documents within their granted tenant/office/deal scope,
// through recorded role-based writes with version checks, immutable audit and human/legal signature restrictions. They are not
// read-only … signed contract changes, legal representations, regulated waivers and funds still retain actual-party authority").
// GATES G159-02: "permissions are checked against the target record and current grant at the moment of write".
//   · WHO: a compliance officer seat (toCanonicalRole — compliance_manager is the same seat). No other seat writes through this.
//   · WHAT: correct a document, amend a compliance document, approve a campaign, send a campaign; and the two CORRECTION acts —
//     correct a contact record, move a deal's controlled stage — which change only their named fields, need a written reason,
//     never pass a gate of the record's own, and leave their audit row even when refused (COMPLIANCE_CORRECTION_FIELDS). The four reserved acts
//     (COMPLIANCE_RESERVED_ACTS) are refused BY NAME, always — they need the real party. An unnamed act is refused.
//   · WHERE: the record is placed INSIDE the session tenant (a pinned read: a deal by its primary agent's office, an agent's
//     work by the agent's office, an office, a team) and must sit in the officer's CURRENT grant scope
//     (lib/kernel/resolve-user-office.ts resolveRecordGateScope, read on this call): a tenant leadership grant or a tenant
//     with one office = the tenant; an office / team grant or office pin = those. A tenant-level act needs the tenant scope.
//   · VERSION: the caller's expected version must equal the row's current one (read by the door), and the write itself is a
//     compare-and-set on it — withComplianceWrite counts the rows and a 0-row write is a conflict, never a success.
//   · AUDIT: withComplianceWrite claims an action-ledger row (domain.entity.action, the officer, the record, the reason, the
//     version, the grant basis) BEFORE the write, keyed on (act, record, version) — at most once — and settles it with the
//     outcome. A ledger that refuses the claim refuses the write (the key makes the claim fail-closed).
// CLAUDE.md §4/§5 money rules stand: the compliance officer reads the books and never keeps them (`funds` is reserved).
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export type ComplianceWriteAct =
  | "correct_document" | "amend_compliance_document" | "approve_campaign" | "send_campaign"
  | "correct_contact_record" | "move_controlled_stage" | "correct_deal_record"
/** The compliance writes that are MARKETING — the brokerage's whole marketing is the compliance officer role's (owner, 2026-12-28;
 *  placeInGrant). Every other act is judged by the officer's grant. */
const COMPLIANCE_MARKETING_ACTS: ReadonlySet<string> = new Set<ComplianceWriteAct>(["approve_campaign", "send_campaign"])

const COMPLIANCE_WRITE_ACTIONS: Readonly<Record<ComplianceWriteAct, string>> = {
  correct_document: "compliance.document.correct",
  amend_compliance_document: "compliance.document.amend",
  approve_campaign: "compliance.campaign.approve",
  send_campaign: "compliance.campaign.send",
  // OC-4 (owner, wave 159 resume: "compliance needs to also have write capabilities to fix"): a CONTACT record corrected
  // (app/actions/contacts.ts updateContact, the compliance seat's branch) and a deal's controlled STAGE moved as a correction
  // (app/actions/transaction-stage-machine.ts advanceTransactionStage, the compliance seat's override branch).
  correct_contact_record: "compliance.contact.correct",
  move_controlled_stage: "compliance.stage.move",
  // WAVE 159 round Y (lane Y6, G159-N13 — addendum §2D: "read, create permitted corrective data, edit, save … from intake through
  // post-closing"): a deal's own descriptive record (its property address and client name) corrected by the officer through
  // app/actions/transactions.ts updateTransaction — in active, closing and closed states; after closing it is an appended
  // correction entry, never a silent overwrite. The contract, the signed originals, commission and money keep their own doors.
  correct_deal_record: "compliance.deal.correct",
}
/**
 * THE CORRECTION ACTS — what each may change, and nothing else. A correction also needs a written reason, and its refusal is
 * recorded on the action ledger like its success (withComplianceWrite). NEVER in a list: the record's agent or any assignment
 * (agent_id, tc_user_id, isa_user_id, team_id, location_id, brokerage_id), a consent or opt-out flag (a correction never grants
 * consent — tcpa_consent*, *_opt_out, dnc_status, call_stop_flag), a commission term or the books (`funds` is reserved).
 */
const COMPLIANCE_CORRECTION_FIELDS: Readonly<Partial<Record<ComplianceWriteAct, readonly string[]>>> = {
  correct_contact_record: [
    "first_name", "last_name", "legal_first_name", "legal_middle_name", "legal_last_name", "preferred_name",
    "email", "phone", "phone_secondary", "mailing_address", "mailing_city", "mailing_state", "mailing_zip", "preferred_language",
  ],
  move_controlled_stage: ["stage", "status"],
  // The deal's descriptive fields only — app/actions/transactions.ts DEAL_DETAIL_FIELDS, the deal detail editor's own list.
  correct_deal_record: ["property_address", "property_city", "property_state", "property_zip", "client_name"],
}
/** Never a compliance officer's act — each keeps the actual party's authority (owner ruling OC-4). */
export const COMPLIANCE_RESERVED_ACTS: readonly string[] = ["signed_contract_change", "legal_representation", "regulated_waiver", "funds"]

export type ComplianceWriteTarget =
  | { kind: "tenant" }
  | { kind: "office"; locationId: string }
  | { kind: "team"; teamId: string }
  | { kind: "deal"; transactionId: string }
  | { kind: "agent_work"; owner: AgentWorkOwner }
  /** A contact, placed by its own office / team, else its agent's (the contact gate's placement — lib/auth/contact-access.ts). */
  | { kind: "contact"; contactId: string }

export interface ComplianceWriteRequest {
  act: string
  target: ComplianceWriteTarget
  /** The row the door will write (its table and primary key) — named on the audit row. */
  record: { table: string; id: string }
  /** The version the officer edited (the door's optimistic token: a version number or updated_at). */
  expectedVersion: string | number | null | undefined
  /** The row's CURRENT version, read by the door on this call. */
  currentVersion: string | number | null | undefined
  reason?: string | null
  /** The columns the door will write — required for a correction act and judged against its list. */
  fields?: readonly string[]
  /** The record's OWN gates that hold this change now (the door ran them): a correction never passes one. */
  blockedBy?: readonly string[]
  /** What the audit row should carry beside the act (e.g. a stage's from → to). */
  detail?: Record<string, unknown>
}

export type ComplianceWriteRefusal =
  | "not_compliance_seat" | "reserved_act" | "unknown_act" | "version_missing" | "version_conflict"
  | "not_found" | "outside_scope" | "unreadable" | "write_refused" | "not_recorded"
  | "reason_missing" | "field_not_correctable" | "blocked"

type ComplianceRefused = { ok: false; code: ComplianceWriteRefusal; error: string }

/** May the SESSION's compliance officer make THIS write, on THIS record, under their CURRENT grant? (No write happens here.) */
export async function authorizeComplianceWrite(
  svc: Svc,
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
  req: ComplianceWriteRequest,
): Promise<{ ok: true; basis: string; action: string; expectedVersion: string } | ComplianceRefused> {
  const no = (code: ComplianceWriteRefusal, error: string): ComplianceRefused => ({ ok: false, code, error })
  if (!viewer.userId || !viewer.brokerageId) return no("not_compliance_seat", "Your seat could not be confirmed.")
  if (toCanonicalRole(String(viewer.userType ?? "")) !== "compliance_officer") return no("not_compliance_seat", "Only a compliance officer makes a compliance correction, approval or send.")
  if (COMPLIANCE_RESERVED_ACTS.includes(req.act)) return no("reserved_act", "This change needs the authority of the actual party to it (a signed contract, a legal representation, a regulated waiver or funds) — a compliance officer cannot make it.")
  const action = (COMPLIANCE_WRITE_ACTIONS as Record<string, string>)[req.act]
  if (!action) return no("unknown_act", "That is not a compliance write this seat can make.")
  const correctable = (COMPLIANCE_CORRECTION_FIELDS as Record<string, readonly string[] | undefined>)[req.act]
  if (correctable) {
    if (!String(req.reason ?? "").trim()) return no("reason_missing", "A compliance correction needs a written reason — it is kept with the change.")
    const fields = [...new Set((req.fields ?? []).map(String))]
    if (fields.length === 0) return no("field_not_correctable", "The correction does not say what it changes — nothing was changed.")
    const outside = fields.filter((f) => !correctable.includes(f))
    // (The fields refused ride the audit row's detail — the words stay plain.)
    if (outside.length > 0) return no("field_not_correctable", "This correction asks to change something a compliance correction cannot — the record's agent and assignments, consent and opt-out choices, its stage and commission terms stay with the people who own them. Nothing was changed.")
  }
  if (req.expectedVersion === null || req.expectedVersion === undefined || String(req.expectedVersion) === "") return no("version_missing", "The version you edited was not sent — reload the record and make the change again.")
  // (The version is compared once the record is placed: another tenant's record is "not in your brokerage", never "changed".)
  const placed = await placeInGrant(svc, viewer, req.target, COMPLIANCE_MARKETING_ACTS.has(req.act))
  if (!placed.ok) return placed
  if (String(req.expectedVersion) !== String(req.currentVersion ?? "")) return no("version_conflict", "The record changed since you opened it — reload it and make the change again.")
  // In scope: the record's OWN gates last (an out-of-scope officer never learns them). A correction never passes one — a failed
  // blocking compliance check holds a stage move however the reason is worded.
  const held = (req.blockedBy ?? []).map((x) => String(x ?? "").trim()).filter(Boolean)
  if (held.length > 0) return no("blocked", `This change is held by the record's own checks — clear them first: ${held.join("; ")}`)
  return { ok: true, basis: placed.basis, action, expectedVersion: String(req.expectedVersion) }
}

/**
 * PROBE — no write, no audit row (wave 159 resume follow-up, lane 159A0). May the SESSION's compliance officer make this
 * CORRECTION act on this record under their CURRENT grant, and which fields may it change? The contact screen shows its Correct
 * control only on a yes (no inert control). The same seat test and the same placement-and-grant rule (placeInGrant) that
 * authorizeComplianceWrite asks; the reason, the version and the record's own gates stay the write's to judge.
 */
export async function complianceCorrectionReach(
  svc: Svc,
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
  act: ComplianceWriteAct,
  target: ComplianceWriteTarget,
): Promise<{ ok: true; basis: string; fields: readonly string[] } | ComplianceRefused> {
  if (!viewer.userId || !viewer.brokerageId) return { ok: false, code: "not_compliance_seat", error: "Your seat could not be confirmed." }
  if (toCanonicalRole(String(viewer.userType ?? "")) !== "compliance_officer") return { ok: false, code: "not_compliance_seat", error: "Only a compliance officer makes a compliance correction." }
  const fields = (COMPLIANCE_CORRECTION_FIELDS as Record<string, readonly string[] | undefined>)[act]
  if (!fields) return { ok: false, code: "unknown_act", error: "That is not a compliance correction." }
  const placed = await placeInGrant(svc, viewer, target)
  return placed.ok ? { ok: true, basis: placed.basis, fields } : placed
}

/**
 * PROBE — no act, no write, no audit row (wave 159 round Y, lane Y6 — G159-N13, addendum §2D: "under the correct tenant and
 * brokerage jurisdiction … refuse cross-tenant/cross-location access"). Is this record inside the SESSION compliance officer's
 * CURRENT grant? The ONE placement-and-grant rule of a compliance write (placeInGrant), asked by the gates that ADMIT the officer
 * to work a record before any write path is chosen: the deal desk (lib/transactions/role-guard.ts decideDealDesk) and the listing
 * branch of app/actions/deal-review-notes.ts. A tenant with fewer than two active offices, or a tenant-wide compliance grant, is
 * the whole tenant (today's behaviour); otherwise the record's office or team must be one the officer's grant names. Fail closed:
 * a refused read refuses (`unreadable`).
 */
export async function complianceGrantReach(
  svc: Svc,
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
  target: ComplianceWriteTarget,
): Promise<{ ok: true; basis: string } | ComplianceRefused> {
  if (!viewer.userId || !viewer.brokerageId) return { ok: false, code: "not_compliance_seat", error: "Your seat could not be confirmed." }
  if (toCanonicalRole(String(viewer.userType ?? "")) !== "compliance_officer") return { ok: false, code: "not_compliance_seat", error: "Only a compliance officer is placed by a compliance grant." }
  return placeInGrant(svc, viewer, target)
}

/** THE ONE placement-and-grant rule of a compliance write: the record placed INSIDE the session tenant, judged against the
 *  officer's CURRENT grant scope (read on this call). Asked by authorizeComplianceWrite (before the version) and by the probe. */
async function placeInGrant(
  svc: Svc,
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
  t: ComplianceWriteTarget,
  marketingAct = false,
): Promise<{ ok: true; basis: string } | ComplianceRefused> {
  const no = (code: ComplianceWriteRefusal, error: string): ComplianceRefused => ({ ok: false, code, error })
  const b = viewer.brokerageId
  const me = await svc.from("users").select("id").eq("id", viewer.userId).eq("brokerage_id", b).maybeSingle()
  if (me.error) return no("unreadable", "Your seat could not be read — the change is held until it can.")
  if (!me.data) return no("not_compliance_seat", "Your seat is not in this brokerage.")

  // Place the record INSIDE the session tenant (every read pinned; a record of another tenant is "not found").
  let place: { locationId: string | null; teamId: string | null } | null = null
  if (t.kind === "office") {
    const { data, error } = await svc.from("locations").select("id").eq("id", t.locationId).eq("brokerage_id", b).maybeSingle()
    if (error) return no("unreadable", "The office could not be read — the change is held until it can.")
    if (!data) return no("not_found", "That office is not in your brokerage.")
    place = { locationId: t.locationId, teamId: null }
  } else if (t.kind === "team") {
    const { data, error } = await svc.from("teams").select("id, location_id").eq("id", t.teamId).eq("brokerage_id", b).maybeSingle()
    if (error) return no("unreadable", "The team could not be read — the change is held until it can.")
    if (!data) return no("not_found", "That team is not in your brokerage.")
    place = { locationId: (data as { location_id?: string | null }).location_id ?? null, teamId: t.teamId }
  } else if (t.kind === "deal") {
    const { data, error } = await svc.from("transactions").select("id, agent_id, buyer_agent_id, seller_agent_id").eq("id", t.transactionId).eq("brokerage_id", b).maybeSingle()
    if (error) return no("unreadable", "The deal could not be read — the change is held until it can.")
    if (!data) return no("not_found", "That deal is not in your brokerage.")
    const d = data as { agent_id: string | null; buyer_agent_id: string | null; seller_agent_id: string | null }
    // The deal's PRIMARY agent places it (agent_id, else the first side) — the placement the deal desk and loadDealWorkAccess use.
    const primary = d.agent_id ?? d.buyer_agent_id ?? d.seller_agent_id ?? null
    const office = primary ? await resolveRecordOffice(svc, b, { agentId: primary }) : ({ ok: true, locationId: null, teamId: null } as const)
    if (!office.ok) return no("unreadable", "The deal's office could not be read — the change is held until it can.")
    place = { locationId: office.locationId, teamId: office.teamId }
  } else if (t.kind === "contact") {
    const { data, error } = await svc.from("contacts").select("id, agent_id, team_id, location_id").eq("id", t.contactId).eq("brokerage_id", b).is("deleted_at", null).maybeSingle()
    if (error) return no("unreadable", "The contact could not be read — the change is held until it can.")
    if (!data) return no("not_found", "That contact is not in your brokerage.")
    const c = data as { agent_id: string | null; team_id?: string | null; location_id?: string | null }
    const office = await resolveRecordOffice(svc, b, { locationId: c.location_id ?? null, teamId: c.team_id ?? null, agentId: c.agent_id })
    if (!office.ok) return no("unreadable", "The contact's office could not be read — the change is held until it can.")
    place = { locationId: office.locationId, teamId: office.teamId }
  } else if (t.kind === "agent_work") {
    const owner = t.owner
    if (owner !== null && typeof owner === "object") {
      if (!owner.agentId) return no("not_found", "The record names no agent.")
      const read = await readAgentInTenant(svc, b, owner.agentId)
      if (!read.ok) return no("unreadable", "The record's agent could not be read — the change is held until it can.")
      if (!read.row) return no("not_found", "The record's agent is not in your brokerage.")
      const office = await resolveRecordOffice(svc, b, { agentId: read.row.id })
      if (!office.ok) return no("unreadable", "The record's office could not be read — the change is held until it can.")
      place = { locationId: office.locationId, teamId: office.teamId }
    } else if (typeof owner === "string" && owner) {
      const [u, a] = await Promise.all([
        svc.from("users").select("id, location_id, team_id").eq("id", owner).eq("brokerage_id", b).maybeSingle(),
        svc.from("agents").select("id, team_id").eq("user_id", owner).eq("brokerage_id", b).limit(1),
      ])
      if (u.error || a.error) return no("unreadable", "The record's agent could not be read — the change is held until it can.")
      if (!u.data) return no("not_found", "The record's agent is not in your brokerage.")
      const agent = ((a.data ?? []) as Array<{ id: string; team_id: string | null }>)[0] ?? null
      const person = u.data as { location_id: string | null; team_id: string | null }
      const office = agent
        ? await resolveRecordOffice(svc, b, { teamId: agent.team_id ?? person.team_id ?? null, agentId: agent.id })
        : ({ ok: true, locationId: person.location_id ?? null, teamId: person.team_id ?? null } as const)
      if (!office.ok) return no("unreadable", "The record's office could not be read — the change is held until it can.")
      place = { locationId: office.locationId, teamId: office.teamId }
    } else return no("not_found", "The record names no agent.")
  }

  // The officer's CURRENT grant scope, read on this call (never a cached flag).
  const gate = await resolveRecordGateScope(svc, { userId: viewer.userId, brokerageId: b })
  if (!gate.ok) return no("unreadable", "Your compliance assignment could not be read — the change is held until it can.")
  const basis = gate.scope.basis.join("; ") || gate.scope.kind
  const inScope = gate.scope.kind === "tenant" || (!!place && recordInScope(gate.scope, { locationId: place.locationId, teamId: place.teamId, ownWork: false }))
  // THE COMPLIANCE OFFICER HOLDS THE BROKERAGE'S MARKETING (owner, 2026-12-28: "a compliance officer role should have grants to the
  // brokerages marketing studio"). A MARKETING act (COMPLIANCE_MARKETING_ACTS — approving a campaign, sending an approved one) is
  // the role's across the whole brokerage, as a tenant-wide grant would make it; the video library's script door already admitted
  // the role tenant-wide. A grant that covers the record stays the recorded basis; the role is the basis only where none does. The
  // record was placed INSIDE the session tenant above, so another workspace's record is still "not found". A correction of a
  // contact or a deal (every other act) keeps the grant rule below — addendum §2D's office jurisdiction.
  if (!inScope && marketingAct) return { ok: true, basis: "compliance officer — the brokerage's marketing (owner, 2026-12-28)" }
  if (!inScope && !place) return no("outside_scope", "A tenant-wide compliance change needs a tenant-wide compliance grant — the tenant owner can record it in Settings → Offices.")
  if (!inScope) return no("outside_scope", "This record sits outside the offices and teams your compliance grant covers — the tenant owner can extend it in Settings → Offices.")
  return { ok: true, basis }
}

/** The action ledger's subject is the ENTITY, never the table a door writes (CLAUDE.md §6: 163 writers spell a contact "contact"
 *  and 89 a deal "transaction"; the flight recorder — the record's audit trail — reads them so). A correction recorded under
 *  "contacts" was invisible on its own contact's trail. Other tables keep their name. */
const LEDGER_SUBJECT_OF_TABLE: Readonly<Record<string, string>> = { contacts: "contact", transactions: "transaction" }
const ledgerSubjectOf = (r: { table: string; id: string }) => ({ type: LEDGER_SUBJECT_OF_TABLE[r.table] ?? r.table, id: r.id })
/** Which rule permitted the write, in plain words — kept on its audit row so the trail says it without a lookup. */
const COMPLIANCE_ACT_POLICY: Readonly<Record<ComplianceWriteAct, string>> = {
  correct_document: "Compliance correction of a document",
  amend_compliance_document: "Compliance amendment of a compliance document",
  approve_campaign: "Compliance approval of a campaign",
  send_campaign: "Compliance send of an approved campaign",
  correct_contact_record: "Compliance correction of a contact record",
  move_controlled_stage: "Compliance correction of a deal's stage",
  correct_deal_record: "Compliance correction of a deal's record",
}

/**
 * Authorize → claim the audit row → run the door's OWN compare-and-set write → count it → settle the audit row. `write` receives
 * the version to compare on and returns how many rows it changed (or its error). Anything but exactly one row is not a success.
 */
export async function withComplianceWrite<T>(
  svc: Svc,
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
  req: ComplianceWriteRequest,
  write: (guard: { expectedVersion: string }) => Promise<{ rows: number; result: T } | { error: string }>,
): Promise<{ ok: true; result: T; basis: string } | ComplianceRefused> {
  const auth = await authorizeComplianceWrite(svc, viewer, req)
  const correction = !!(COMPLIANCE_CORRECTION_FIELDS as Record<string, readonly string[] | undefined>)[req.act]
  if (!auth.ok) {
    // A CORRECTION leaves its audit row even when it is refused (OC-4 "immutable audit"): who tried, on what, why, and why it was
    // refused — settled failed, never executed. No idempotency key: every refused attempt is its own row, and a refusal never
    // occupies the success key. The refusal stands whether or not the row could be written.
    if (correction && viewer.userId && viewer.brokerageId) {
      // WAVE 159 (lane 159F2): the audit row's own loss is never silent. It is written only when the claim is settled; a claim the
      // ledger REFUSED (the replay hook, read by kind) or could not record at all (an unledgered degrade — no settle) leaves no row,
      // and that loss is logged ONCE where an operator sees it. The caller's refusal is the same either way.
      let audited = false
      let lossLogged = false
      const auditLost = (why: string): void => {
        if (lossLogged) return
        lossLogged = true
        console.error(`[compliance-write] a REFUSED ${req.act} on ${req.record.table}:${req.record.id} by ${viewer.userId} left NO audit row — ${why}. The refusal (${auth.code}) stands; nothing was changed.`)
      }
      const { withActionLedger } = await import("@/lib/kernel/action-ledger")
      await withActionLedger<ComplianceRefused>(
        {
          brokerageId: viewer.brokerageId, action: COMPLIANCE_WRITE_ACTIONS[req.act as ComplianceWriteAct], actor: { type: "user", userId: viewer.userId },
          subject: ledgerSubjectOf(req.record), reasonCode: "HUMAN_REQUESTED",
          reasonDetail: String(req.reason ?? "").trim().slice(0, 500) || null,
          idempotencyKey: null,
          riskClass: "LOW_RISK_WRITE",
          detail: { compliance_act: req.act, policy: COMPLIANCE_ACT_POLICY[req.act as ComplianceWriteAct], target: req.target.kind, fields: req.fields ?? [], refused: auth.code, ...(req.detail ?? {}) },
        },
        async () => auth,
        {
          settle: (r) => { audited = true; return { status: "failed", outcome: r.code, error: r.error } },
          replay: (claim) => {
            auditLost(claim.kind === "refused" ? `the action ledger refused the row: ${claim.error}` : `the action ledger answered "${claim.kind}" instead of recording it`)
            return auth
          },
        },
        { client: svc },
      )
      if (!audited) auditLost("the action ledger could not record it (the claim was not written)")
    }
    return auth
  }
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  type Out = { ok: true; result: T; basis: string } | ComplianceRefused
  return withActionLedger<Out>(
    {
      brokerageId: viewer.brokerageId, action: auth.action, actor: { type: "user", userId: viewer.userId },
      subject: ledgerSubjectOf(req.record), reasonCode: "HUMAN_REQUESTED",
      reasonDetail: (req.reason ?? "").trim().slice(0, 500) || null,
      idempotencyKey: `compliance:${req.act}:${req.record.table}:${req.record.id}:v${auth.expectedVersion}`,
      riskClass: req.act === "send_campaign" ? "COMMUNICATION" : "LOW_RISK_WRITE", approvalBasis: auth.basis,
      dependencies: [{ type: req.record.table, id: req.record.id, version: auth.expectedVersion }],
      // The receipt the record's audit trail shows: who (the actor), why (reason_detail), what changed (fields), which rule
      // permitted it (policy) under which grant (grant_basis — the officer's scope as read on this call).
      detail: { compliance_act: req.act, policy: COMPLIANCE_ACT_POLICY[req.act as ComplianceWriteAct], grant_basis: auth.basis, target: req.target.kind, ...(correction ? { fields: req.fields ?? [] } : {}), ...(req.detail ?? {}) },
    },
    async () => {
      const w = await write({ expectedVersion: auth.expectedVersion })
      if ("error" in w) return { ok: false, code: "write_refused", error: w.error }
      if (w.rows !== 1) return { ok: false, code: "version_conflict", error: "The record changed since you opened it — reload it and make the change again." }
      return { ok: true, result: w.result, basis: auth.basis }
    },
    {
      settle: (r) => (r.ok ? { status: "executed", outcome: "applied" } : { status: "failed", outcome: r.code, error: r.error }),
      replay: (claim) => ({
        ok: false, code: "not_recorded",
        error: claim.kind === "replay" ? "This exact change was already recorded — nothing was written twice." : `The change was not made: its compliance record could not be written (${claim.kind === "refused" ? claim.error : claim.kind}).`,
      }),
    },
    { client: svc },
  )
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// A LISTING'S PRIVATE TERMS — THE READ DOOR ON THE SERVICE PATH (wave 159 round QZ, lane QR — finding R2E-04, OWNER SQL m1388).
//
// m1388 Part B takes SELECT on commission_rate, seller_walkaway_price and showing_instructions away from the end-user roles; every
// other column stays readable (lib/constants/index.ts LISTING_PUBLIC_COLUMNS). A page or action that needs a term asks HERE, with
// the service client, after its own gate — never a session-client select of the column. The rule is the packet's
// listing_private_terms_reachable(), arm for arm, through the survivors that already answer each arm:
//   (1) the listing's own agent — listings.agent_id is one of the viewer's agents rows (crossed through agents.user_id), any seat;
//   (2) a team lead — resolveTeamLeadContactScope: the tenant when their team IS the tenant, else the listing's team or its
//       agent among the led teams' agents;
//   (3) a broker / broker_owner — m1375's office arm (`me.user_type IN ('broker', 'broker_owner')`): resolveRecordGateScope and
//       recordInScope over resolveAssignedRecordOffice — the office and team the listing's agent works out of NOW, the stamp
//       (listings.location_id / team_id) deciding only a listing whose agent has no office and no team on record (the Z11 rule
//       the contact gate and this file's list scope apply; round QZ, lane SQ-R2 — owner packet m1587 moves the database's
//       `rec` to it; until m1587 runs, listing_private_terms_reachable() still reads the stamp first);
//   (4) a compliance officer — tenant-wide (OC-4 review);
//   (5) a coordinator — ONLY a listing assigned to it (OC-5: resolveAssignedWork's listingIds). A human ISA has no listing
//       assignment and reads no term.
// NOT here, by design: (6) platform staff — the packet admits is_platform_admin() in any tenant; this door is pinned to the
// SESSION tenant and admits no platform arm (narrower, never wider). An admin / broker_admin seat is NOT in m1375's office arm,
// so it reads a term only of its own listing — exactly what the database door will answer once m1388 runs.
// The viewer's seat is READ here (users.user_type inside the session tenant), never taken from the caller. FAIL CLOSED: any refused
// read is { ok: false } and the caller holds the term in words; a listing out of reach is in `withheld`, never a silent null.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
export interface ListingPrivateTerms { commission_rate: number | null; seller_walkaway_price: number | null; showing_instructions: string | null }
export type ListingPrivateTermsRead =
  | { ok: true; terms: Map<string, ListingPrivateTerms>; withheld: string[]; basis: Map<string, string> }
  | { ok: false; error: string }

/** m1375 broker_office_reaches_contact's seat list — the office arm of the packet's rule (scripts/wave159-qr-guard.ts holds the two
 *  equal). A subset of OFFICE_ADMIN_USER_TYPES: admin and broker_admin are office admins elsewhere but not in this arm. */
const PRIVATE_TERMS_OFFICE_SEATS: ReadonlySet<string> = new Set([...OFFICE_ADMIN_USER_TYPES].filter((t) => t === "broker" || t === "broker_owner"))

export async function readListingPrivateTerms(
  svc: Svc,
  viewer: { userId: string; brokerageId: string },
  listingIds: ReadonlyArray<string | null | undefined>,
): Promise<ListingPrivateTermsRead> {
  const { userId, brokerageId } = viewer
  if (!userId || !brokerageId) return { ok: false, error: "Your seat could not be confirmed — the listing's private terms are held." }
  const terms = new Map<string, ListingPrivateTerms>()
  const basis = new Map<string, string>()
  const ids = [...new Set(listingIds.filter((x): x is string => typeof x === "string" && x.length > 0))]
  if (ids.length === 0) return { ok: true, terms, withheld: [], basis }
  const held = (what: string): ListingPrivateTermsRead => ({ ok: false, error: `${what} could not be read — the listing's private terms are held until it can.` })

  const me = await svc.from("users").select("id, user_type").eq("id", userId).eq("brokerage_id", brokerageId).maybeSingle()
  if (me.error) return held("Your seat")
  if (!me.data) return { ok: false, error: "Your seat is not in this brokerage — the listing's private terms are held." }
  const seatType = String((me.data as { user_type?: string | null }).user_type ?? "")

  const [rowsRes, ownRes] = await Promise.all([
    svc.from("listings").select("id, agent_id, team_id, location_id").eq("brokerage_id", brokerageId).in("id", ids),
    svc.from("agents").select("id").eq("user_id", userId).eq("brokerage_id", brokerageId),
  ])
  if (rowsRes.error) return held("The listing")
  if (ownRes.error) return held("Your agent profile")
  const own = new Set(((ownRes.data ?? []) as Array<{ id: string }>).map((r) => r.id))
  type Row = { id: string; agent_id: string | null; team_id: string | null; location_id: string | null }
  const pending: Row[] = []
  const admit = (id: string, why: string) => { if (!basis.has(id)) basis.set(id, why) }
  for (const l of (rowsRes.data ?? []) as Row[]) {
    if (l.agent_id && own.has(l.agent_id)) admit(l.id, "own listing")
    else pending.push(l)
  }

  const seat = listSeatOf(seatType)
  if (pending.length && seat === "compliance") {
    for (const l of pending) admit(l.id, "compliance officer — tenant-wide review")
  } else if (pending.length && seat === "team_lead") {
    const res = await resolveTeamLeadContactScope(svc, { userId, brokerageId })
    if (!res.ok) return held("Your team")
    if (res.scope.kind === "brokerage") for (const l of pending) admit(l.id, "team lead whose team is the tenant")
    else if (res.scope.kind === "team") {
      const teams = new Set(res.scope.teamIds), agents = new Set(res.scope.agentIds)
      for (const l of pending) if ((l.team_id && teams.has(l.team_id)) || (l.agent_id && agents.has(l.agent_id))) admit(l.id, "leads the listing's team")
    }
  } else if (pending.length && seat === "office_admin" && PRIVATE_TERMS_OFFICE_SEATS.has(seatType)) {
    const gate = await resolveRecordGateScope(svc, { userId, brokerageId })
    if (!gate.ok) return held("Your office assignment")
    for (const l of pending) {
      if (gate.scope.kind === "tenant") { admit(l.id, gate.scope.basis.join("; ") || "tenant-wide"); continue }
      const office = await resolveAssignedRecordOffice(svc, brokerageId, { locationId: l.location_id, teamId: l.team_id, agentId: l.agent_id })
      if (!office.ok) return held("The listing's office")
      if (recordInScope(gate.scope, { locationId: office.locationId, teamId: office.teamId, ownWork: false })) admit(l.id, gate.scope.basis.join("; ") || "the listing's office")
    }
  } else if (pending.length && assignedSeatOf(seatType) === "tc") {
    const a = await resolveAssignedWork(svc, { userId, brokerageId, userType: seatType })
    if (!a.ok) return held("Your assigned work")
    for (const l of pending) if (a.scope.listingIds.includes(l.id)) admit(l.id, "assigned coordinator")
  }

  const admitted = [...basis.keys()]
  if (admitted.length) {
    const t = await readListingPrivateTermsAsSystem(svc, brokerageId, admitted)
    if (!t.ok) return held("The listing's private terms")
    for (const [id, v] of t.terms) terms.set(id, v)
  }
  for (const id of [...basis.keys()]) if (!terms.has(id)) basis.delete(id)
  return { ok: true, terms, withheld: ids.filter((id) => !terms.has(id)), basis }
}

/**
 * THE ONE READER of the three private columns on the service path, pinned to the tenant. The door above calls it for the
 * listings its rule admitted. A SYSTEM step calls it directly — a check that compares or tests a term and runs on whatever client
 * its caller holds, after that client has read the listing row itself inside the same tenant (the activation readiness check, the
 * compliance comparison of an executed agreement against the record): it is not a viewer, so it has no seat to admit, and a
 * session client could not read the column once m1388 Part B runs. Never call it to SHOW a term to a person — that is the door.
 * Fail closed: a refused read is { ok: false }; a listing outside the tenant is simply absent from `terms`.
 */
export async function readListingPrivateTermsAsSystem(
  svc: Svc,
  brokerageId: string,
  listingIds: ReadonlyArray<string | null | undefined>,
): Promise<{ ok: true; terms: Map<string, ListingPrivateTerms> } | { ok: false; error: string }> {
  const terms = new Map<string, ListingPrivateTerms>()
  if (!brokerageId) return { ok: false, error: "no tenant — the listing's private terms are not read without one" }
  const ids = [...new Set(listingIds.filter((x): x is string => typeof x === "string" && x.length > 0))]
  if (ids.length === 0) return { ok: true, terms }
  const t = await svc.from("listings").select("id, commission_rate, seller_walkaway_price, showing_instructions").eq("brokerage_id", brokerageId).in("id", ids)
  if (t.error) return { ok: false, error: `the listing's private terms could not be read: ${t.error.message}` }
  for (const r of (t.data ?? []) as Array<{ id: string } & Partial<ListingPrivateTerms>>) {
    terms.set(r.id, {
      commission_rate: r.commission_rate == null ? null : Number(r.commission_rate),
      seller_walkaway_price: r.seller_walkaway_price == null ? null : Number(r.seller_walkaway_price),
      showing_instructions: r.showing_instructions ?? null,
    })
  }
  return { ok: true, terms }
}
