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

import type { SupabaseClient } from "@supabase/supabase-js"
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { resolveTeamLeadContactScope } from "@/lib/auth/lead-visibility"
import { resolveRecordGateScope, resolveRecordOffice, recordInScope } from "@/lib/kernel/resolve-user-office"

type Svc = SupabaseClient<any, any, any>

const TEAM_LEAD_USER_TYPES: ReadonlySet<string> = new Set(["team_lead", "team_leader"])
/** The roster's office admins — the roster minus the two seats judged by another rule here (a team lead by their team, a
 *  compliance officer tenant-wide). Derived by subtraction, never restated (CLAUDE.md §4). */
const OFFICE_ADMIN_USER_TYPES: ReadonlySet<string> = new Set([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead" && t !== "compliance_officer"))

type AgentWorkOversight = { ok: true; basis: string } | { ok: false; error: string }

/**
 * Does `viewer` (from the SESSION) have reach over work owned by the user `ownerUserId`, inside `viewer.brokerageId`?
 * `what` names the record in the refusal ("appointment", "presentation").
 */
export async function assertOverseesAgentWork(
  svc: Svc,
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
  ownerUserId: string | null | undefined,
  what = "record",
): Promise<AgentWorkOversight> {
  if (!viewer.userId || !viewer.brokerageId) return { ok: false, error: "Your seat could not be confirmed." }
  if (ownerUserId && ownerUserId === viewer.userId) return { ok: true, basis: "own work" }
  const seat = String(viewer.userType ?? "")
  const isTeamLead = TEAM_LEAD_USER_TYPES.has(seat)
  if (!isTeamLead && !TENANT_ADMIN_USER_TYPES.has(seat)) return { ok: false, error: `Only the ${what}'s agent or a brokerage admin can open it.` }

  // The owning agent, inside the SESSION's tenant: the agents row (the team and office anchor) and the person's own office pin.
  let owner: { agentId: string | null; teamId: string | null; locationId: string | null } | null = null
  if (ownerUserId) {
    const [a, usr] = await Promise.all([
      svc.from("agents").select("id, team_id").eq("user_id", ownerUserId).eq("brokerage_id", viewer.brokerageId).limit(1),
      svc.from("users").select("location_id, team_id").eq("id", ownerUserId).eq("brokerage_id", viewer.brokerageId).maybeSingle(),
    ])
    if (a.error || usr.error) return { ok: false, error: `The ${what}'s agent could not be read — access is held until it can.` }
    const agent = ((a.data ?? []) as Array<{ id: string; team_id: string | null }>)[0] ?? null
    const person = usr.data as { location_id?: string | null; team_id?: string | null } | null
    owner = { agentId: agent?.id ?? null, teamId: agent?.team_id ?? person?.team_id ?? null, locationId: person?.location_id ?? null }
  }

  if (isTeamLead) {
    const res = await resolveTeamLeadContactScope(svc, { userId: viewer.userId, brokerageId: viewer.brokerageId })
    if (!res.ok) return { ok: false, error: `Your team could not be read — access to this ${what} is held until it can.` }
    if (res.scope.kind === "brokerage") return { ok: true, basis: "team lead whose team is the tenant" }
    if (res.scope.kind === "team" && owner && ((!!owner.agentId && res.scope.agentIds.includes(owner.agentId)) || (!!owner.teamId && res.scope.teamIds.includes(owner.teamId)))) {
      return { ok: true, basis: "leads the agent's team" }
    }
    return { ok: false, error: `This ${what} belongs to an agent on another team.` }
  }

  if (OFFICE_ADMIN_USER_TYPES.has(seat)) {
    const gate = await resolveRecordGateScope(svc, { userId: viewer.userId, brokerageId: viewer.brokerageId })
    if (!gate.ok) return { ok: false, error: `Your office assignment could not be read — access to this ${what} is held until it can.` }
    if (gate.scope.kind === "tenant") return { ok: true, basis: gate.scope.basis.join("; ") || "tenant-wide" }
    const office = owner?.agentId
      ? await resolveRecordOffice(svc, viewer.brokerageId, { teamId: owner.teamId, agentId: owner.agentId })
      : ({ ok: true, locationId: owner?.locationId ?? null, teamId: owner?.teamId ?? null } as const)
    if (!office.ok) return { ok: false, error: `This ${what}'s office could not be read — access is held until it can.` }
    if (recordInScope(gate.scope, { locationId: office.locationId, teamId: office.teamId, ownWork: false })) return { ok: true, basis: gate.scope.basis.join("; ") }
    if (!office.locationId && !office.teamId) return { ok: false, error: `This ${what}'s agent is not assigned to any office — the tenant owner, or a broker the owner has given oversight of every office, can open it.` }
    return { ok: false, error: `This ${what} belongs to an office outside your assignment. The tenant owner can extend your oversight in Settings → Offices.` }
  }

  // The compliance officer: tenant-wide oversight, as on the contact gate.
  return { ok: true, basis: "compliance officer — tenant-wide oversight" }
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
