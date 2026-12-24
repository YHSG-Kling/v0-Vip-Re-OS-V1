// lib/agents/agent-deactivation.ts
// ─────────────────────────────────────────────────────────────────────────────
// AGENT DEACTIVATION — the governed "an agent leaves the brokerage" operation that the
// admin (user management) drives. Deactivating an agent must never ORPHAN their book:
// every contact + lead they held is consciously REASSIGNED to a successor or ARCHIVED.
//
// The crux is OWNERSHIP. A real brokerage distinguishes two kinds of relationship:
//   • SYSTEM-ACQUIRED — the brokerage's AI pipeline scraped/sourced the lead and merely
//     ASSIGNED this agent to work it. The brokerage owns the relationship; on departure it
//     ALWAYS moves to the successor agent (never archived — it's a brokerage asset).
//   • AGENT BOOK — the agent personally SOURCED the relationship (their sphere/referral/
//     past client). OWNER RULING (2026-12-22, verbatim): "Agent keeps them" — asked "when an
//     agent leaves, do their sphere partners and past clients go with them?" with the industry
//     norm "the agent keeps their personal sphere and past clients; the brokerage keeps its
//     leads and the professional bench". So the agent book is AGENT CUSTODY
//     (lib/kernel/sponsor-conversion.ts SPONSOR_CUSTODY_MATRIX sphere_contacts / sphere_partners):
//     it is NEVER reassigned to a successor. It is HELD for the departing agent — the archive
//     write (stop all automation, preserve the brokerage's own history row) — until they export
//     it (exportSponsorOwnItems). The admin's old reassign-or-archive choice for this book is
//     retired by that ruling (AgentBookDisposition below).
//   • SPHERE PARTNERS — referral_partners whose partner_type is 'sphere' (m1591, owner "Add sphere
//     type"; lane SP: a sphere person is a PARTNER until they buy or sell with us), read ONLY by
//     isSpherePartnerRow below, whose agent_id is the departing agent: agent custody too, held
//     the same way (active = false + the hold note). Every other partner (lender, inspector,
//     title, another agent — even one whose agreement is 'informal') is the brokerage's
//     professional bench and is not touched here (classifyPartnerCustody).
// The single, defensible signal for "the agent brought this relationship" is
// contacts.source_agent_id (the system's record of who sourced it).
//
// HARD RULE: a contact with an IN-FLIGHT transaction is NEVER archived — a live deal must
// always land with the successor so the client is never dropped mid-transaction. The deal is
// the brokerage's (pending_deals, former_brokerage custody), so an agent-sourced client WITH an
// open deal is the one agent-book contact that still moves — recorded as
// reassign_inflight_override, and still in the agent's export (the relationship is theirs; the
// deal file is not). The 2026-12-22 ruling does not speak to this case: it is an owner decision.
//
// NOT server-only (the simulator drives it end-to-end); only ever writes through a
// caller-supplied/service client.

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import type { createServiceClient } from "@/lib/supabase/service"
import { TRANSACTION_STATUSES_OPEN } from "@/lib/transactions/transaction-status"
import { LISTING_STAGES_AFTER } from "@/lib/enrichment/deal-vocabulary"
import { isSpherePartner } from "@/lib/contact-types"
import { PRODUCER_SEAT_ROLES, SEAT_OFF_STATUS } from "@/lib/kernel/tier-role-matrix"

type Svc = ReturnType<typeof createServiceClient>

/**
 * THE LIKENESS-REVOCATION CAPABILITY (wave 159, 159V — the integrator's test:provider-adapter finding on 159M's a7b8c228a).
 * Architectural law 3, agents request capabilities, not vendors: this module asks for "withdraw this departed agent's
 * cloned voice and live face" and imports no vendor path. The CALLER binds the door: app/actions/agent-deactivation.ts
 * likenessRevocation, which is the ONE agent-wide door (lib/did/voice-consent.ts revokeAgentLikenessEverywhere) with the
 * provider deleters bound. The outcome is carried back exactly as the door returned it; this module names only the part
 * it reports on (the human tasks and the errors). If no door is handed in, nothing is withdrawn here and the result
 * says so (likenessNotRevoked). It is never a silent pass.
 */
export type RevokeAgentLikeness = (
  svc: Svc,
  a: { brokerageId: string; agentId: string; userId: string | null; revokedByUserId: string },
) => Promise<{ humanTasks: string[]; errors: string[] }>

/** Task statuses that mean the work is DONE and stays as history (same list the
 *  per-contact reassignment uses — one spelling, §6). */
export const CLOSED_TASK_STATUSES = ["completed", "cancelled", "done", "closed"] as const
const OPEN_TASK_EXCLUDE = `(${CLOSED_TASK_STATUSES.join(",")})`

/** The three columns on `transactions` that name an agent's ROLE on the deal. */
export const TRANSACTION_AGENT_ROLE_COLUMNS = ["agent_id", "buyer_agent_id", "seller_agent_id"] as const
export type TransactionAgentRoleColumn = (typeof TRANSACTION_AGENT_ROLE_COLUMNS)[number]

/**
 * What ONE move of an agent's open work touched — row ids per kind, COUNTED from
 * the `.select("id")` of each update (CLAUDE.md §3: an UPDATE that matches
 * nothing resolves with no error; the ids are the proof). The ids are what a
 * TEMPORARY transfer records so it can be reverted (lib/agents/agent-books.ts).
 */
export interface MovedWork {
  leads: string[]
  /** Per role column — a revert must restore the column it moved, not any column. */
  transactions: Record<TransactionAgentRoleColumn, string[]>
  /** Sum of the per-column moves (one deal where two roles moved counts 2). */
  transactionRoleMoves: number
  tasks: string[]
  transactionTasks: string[]
  listings: string[]
  calendarEvents: string[]
  propertyAlerts: string[]
  /** Refusals by kind, verbatim from the database — reported, never swallowed. */
  refused: string[]
}

export function emptyMovedWork(): MovedWork {
  return {
    leads: [], transactions: { agent_id: [], buyer_agent_id: [], seller_agent_id: [] }, transactionRoleMoves: 0,
    tasks: [], transactionTasks: [], listings: [], calendarEvents: [], propertyAlerts: [], refused: [],
  }
}

/**
 * moveAgentWork — THE ONE move set for "an agent's open work goes to another
 * agent" (wave 81A merge, CLAUDE.md §1.1): leads, IN-FLIGHT deal roles, OPEN
 * tasks (general + transaction), ACTIVE listings, FUTURE calendar events and
 * ACTIVE property alerts. Contacts are deliberately NOT here — deactivation
 * classifies them one by one (agent book vs system-acquired, archive vs
 * reassign) while a books transfer moves them in bulk; both call this for the
 * rest. Closed deals, closed tasks, past events and terminal listings are LEFT
 * as history (commission attribution stays with the original agent).
 *
 * agents.id vs users.id (disjoint, §3): leads/transactions/tasks/listings key on
 * agents.id; transaction_tasks.assigned_user_id, calendar_events.agent_user_id
 * and property_alerts.agent_user_id key on users.id and move only when BOTH
 * user ids are known. Every update is `.select("id")`-counted.
 */
export async function moveAgentWork(
  svc: Svc,
  params: {
    brokerageId: string
    fromAgentId: string
    fromUserId: string | null
    toAgentId: string
    toUserId: string | null
    nowIso?: string
  },
): Promise<MovedWork> {
  const { brokerageId, fromAgentId, fromUserId, toAgentId, toUserId } = params
  const nowIso = params.nowIso ?? new Date().toISOString()
  const out = emptyMovedWork()
  const ids = (rows: unknown): string[] => ((rows ?? []) as Array<{ id: string }>).map((r) => r.id)

  // Leads — brokerage-owned, always follow.
  {
    const { data, error } = await svc.from("leads")
      .update({ agent_id: toAgentId, updated_at: nowIso })
      .eq("brokerage_id", brokerageId).eq("agent_id", fromAgentId)
      .select("id")
    if (error) out.refused.push(`leads: ${error.message}`); else out.leads = ids(data)
  }
  // In-flight deal roles — closed deals keep historical attribution.
  for (const roleCol of TRANSACTION_AGENT_ROLE_COLUMNS) {
    const { data, error } = await svc.from("transactions")
      .update({ [roleCol]: toAgentId, updated_at: nowIso })
      .eq("brokerage_id", brokerageId).eq(roleCol, fromAgentId)
      .in("status", ACTIVE_DEAL_STATUSES as unknown as string[])
      .select("id")
    if (error) out.refused.push(`transactions.${roleCol}: ${error.message}`)
    else { out.transactions[roleCol] = ids(data); out.transactionRoleMoves += out.transactions[roleCol].length }
  }
  // Open general tasks.
  {
    const { data, error } = await svc.from("tasks")
      .update({ assigned_to_agent_id: toAgentId })
      .eq("brokerage_id", brokerageId).eq("assigned_to_agent_id", fromAgentId)
      .not("status", "in", OPEN_TASK_EXCLUDE)
      .select("id")
    if (error) out.refused.push(`tasks: ${error.message}`); else out.tasks = ids(data)
  }
  // Open transaction tasks (users.id).
  if (fromUserId && toUserId) {
    const { data, error } = await svc.from("transaction_tasks")
      .update({ assigned_user_id: toUserId })
      .eq("brokerage_id", brokerageId).eq("assigned_user_id", fromUserId)
      .not("status", "in", OPEN_TASK_EXCLUDE)
      .select("id")
    if (error) out.refused.push(`transaction_tasks: ${error.message}`); else out.transactionTasks = ids(data)
  }
  // Active listings — a terminal stage (closed / cancelled / expired / declined /
  // lifetime) stays with the agent who carried it (lib/enrichment/deal-vocabulary.ts).
  {
    const { data, error } = await svc.from("listings")
      .update({ agent_id: toAgentId, updated_at: nowIso })
      .eq("brokerage_id", brokerageId).eq("agent_id", fromAgentId)
      .is("deleted_at", null)
      .not("lifecycle_stage", "in", `(${LISTING_STAGES_AFTER.join(",")})`)
      .select("id")
    if (error) out.refused.push(`listings: ${error.message}`); else out.listings = ids(data)
  }
  // Future calendar events (users.id) — past ones are history.
  if (fromUserId && toUserId) {
    const { data, error } = await svc.from("calendar_events")
      .update({ agent_user_id: toUserId })
      .eq("brokerage_id", brokerageId).eq("agent_user_id", fromUserId)
      .gte("start_at", nowIso)
      .select("id")
    if (error) out.refused.push(`calendar_events: ${error.message}`); else out.calendarEvents = ids(data)
  }
  // Active property alerts (users.id) so alert delivery follows the book.
  if (fromUserId && toUserId) {
    const { data, error } = await svc.from("property_alerts")
      .update({ agent_user_id: toUserId, updated_at: nowIso })
      .eq("brokerage_id", brokerageId).eq("agent_user_id", fromUserId)
      .eq("is_active", true)
      .select("id")
    if (error) out.refused.push(`property_alerts: ${error.message}`); else out.propertyAlerts = ids(data)
  }
  return out
}

/**
 * Transaction statuses that mean a deal is IN FLIGHT — such a contact is always
 * reassigned to the successor, never archived (the client is never dropped mid-deal).
 *
 * THIS IS THE CANONICAL SET, NOT A LOCAL COPY. The hand-written list that used to
 * live here read:
 *
 *     ["active", "under_contract", "pending", "closing", "accepted", "in_escrow"]
 *
 * Three of those six — `closing`, `accepted`, `in_escrow` — are not values
 * transactions.status can hold. The live CHECK admits lead | qualifying | active |
 * under_contract | pending | clear_to_close | closed | funded | lost | archived, so
 * those three matched nothing, ever. Worse, the list MISSED `clear_to_close` — the
 * lender has issued clear-to-close, the deal is days from funding, and this said
 * the deal was not in flight. A deactivating agent's client could be archived
 * instead of handed to their successor at the single most fragile moment in the
 * transaction.
 *
 * `closing` is the tell: lib/transactions/transaction-status.ts records that the
 * column once admitted it and that it was dropped deliberately — "a scheduling
 * word, not a milestone". This copy was written against the old vocabulary and
 * never moved.
 */
export const ACTIVE_DEAL_STATUSES = TRANSACTION_STATUSES_OPEN

export type ContactOwnership = "agent_book" | "system_acquired"

/** The agent's identifiers a contact's source_agent_id might match (agents.id or users.id). */
export interface AgentIdentity {
  agentId: string
  userId: string | null
}

/**
 * classifyContactOwnership — PURE. The contact is the AGENT'S BOOK only when the agent
 * personally SOURCED it (contacts.source_agent_id matches the agent's id or user id).
 * Everything else is SYSTEM-ACQUIRED — the conservative default, because the dangerous
 * operation (archiving) must require positive proof the agent owns the relationship.
 */
export function classifyContactOwnership(
  contact: { source_agent_id: string | null },
  agent: AgentIdentity,
): ContactOwnership {
  const src = contact.source_agent_id
  if (src && (src === agent.agentId || src === agent.userId)) return "agent_book"
  return "system_acquired"
}

/** Which side of the custody line a referral partner sits on when its agent leaves (owner, 2026-12-22, "Agent keeps them"). */
export type PartnerCustody = "sphere_partner" | "professional_partner"

/**
 * isSpherePartnerRow — THE ONE PLACE this code decides "sphere": referral_partners.partner_type 'sphere' (m1591, applied live;
 * owner, "Add sphere type"). The agreement is NOT the signal — 'informal' is offered to every professional partner too, and an
 * 'informal' lender is the brokerage's. Never compare the type anywhere else.
 */
function isSpherePartnerRow(partner: { partner_type: string | null | undefined }): boolean {
  // The platform's one sphere predicate (lib/contact-types.ts isSpherePartner, lane FX-B) — custody asks it, never a literal.
  return isSpherePartner(partner)
}

/**
 * classifyPartnerCustody — PURE. A partner is the agent's SPHERE only when isSpherePartnerRow says so; every other partner — any
 * professional type, whatever its agreement, and one with no type at all — is the brokerage's professional bench. Same
 * conservative direction as classifyContactOwnership: moving a record to the agent's custody needs positive proof.
 */
export function classifyPartnerCustody(partner: { partner_type: string | null | undefined }): PartnerCustody {
  return isSpherePartnerRow(partner) ? "sphere_partner" : "professional_partner"
}

/** The note a HELD sphere partner carries (referral_partners.active = false + this line): it says why the brokerage no longer
 *  works the partner, and it is how the agent's export tells a held partner from one retired for another reason (lane SP's
 *  carry onto a contact at close). Written only here. */
export const AGENT_CUSTODY_HOLD_NOTE = "Held for the departed agent — agent custody (owner ruling 2026-12-22: the agent keeps their sphere); the brokerage does not work this partner."

/** PURE: is this partner row held for a departed agent (the note above, on an inactive row)? */
export function isHeldForDepartedAgent(partner: { active?: boolean | null; notes?: string | null }): boolean {
  return partner.active === false && typeof partner.notes === "string" && partner.notes.includes(AGENT_CUSTODY_HOLD_NOTE)
}

/**
 * RETIRED for the agent's own book by the owner's 2026-12-22 ruling ("Agent keeps them"). It used to let the admin hand
 * the agent-sourced contacts to the successor ('reassign') or archive them ('archive'). Agent custody is now HELD for the
 * departing agent whatever is passed; the field stays on the wire so existing callers compile, and nothing reads it.
 */
export type AgentBookDisposition = "reassign" | "archive"

interface PlannedContact {
  id: string
  ownership: ContactOwnership
  hasActiveTransaction: boolean
}

interface PlannedPartner {
  id: string
  custody: PartnerCustody
}

export interface DeactivationPlan {
  agentId: string
  contacts: PlannedContact[]
  leadIds: string[]
  /** The departing agent's ACTIVE referral partners, split by custody. Null when the read was refused (never "none"). */
  partners: PlannedPartner[] | null
  partnersUnread?: string
  counts: {
    systemAcquired: number
    /** Agent-sourced contacts — agent custody, held for the departing agent (an in-flight one still moves, see the header). */
    agentBook: number
    leads: number
    activeDeals: number
    /** Agent custody: held for the departing agent. Null = the partner read was refused. */
    spherePartners: number | null
    /** The brokerage's professional bench: stays, untouched. Null = the partner read was refused. */
    professionalPartners: number | null
  }
}

/** The set of contact_ids that currently have an in-flight transaction. */
async function contactsWithActiveDeals(svc: Svc, brokerageId: string, contactIds: string[]): Promise<Set<string>> {
  if (contactIds.length === 0) return new Set()
  const { data } = await svc
    .from("transactions")
    .select("contact_id, status")
    .eq("brokerage_id", brokerageId)
    .in("contact_id", contactIds)
    .in("status", ACTIVE_DEAL_STATUSES as unknown as string[])
  const set = new Set<string>()
  for (const r of (data ?? []) as Array<{ contact_id: string | null }>) {
    if (r.contact_id) set.add(r.contact_id)
  }
  return set
}

/**
 * planAgentDeactivation — READ-ONLY preview the admin UI renders before confirming:
 * how the agent's book splits into system-acquired vs agent-book, how many leads, and
 * how many in-flight deals (which always reassign regardless of disposition).
 */
export async function planAgentDeactivation(
  svc: Svc,
  params: { brokerageId: string; agentId: string; userId: string | null },
): Promise<DeactivationPlan> {
  const { brokerageId, agentId, userId } = params
  const agent: AgentIdentity = { agentId, userId }

  const { data: contactRows } = await svc
    .from("contacts")
    .select("id, source_agent_id")
    .eq("brokerage_id", brokerageId)
    .eq("agent_id", agentId)
    .is("deleted_at", null)
  const contacts = (contactRows ?? []) as Array<{ id: string; source_agent_id: string | null }>

  const activeDealSet = await contactsWithActiveDeals(svc, brokerageId, contacts.map((c) => c.id))

  const planned: PlannedContact[] = contacts.map((c) => ({
    id: c.id,
    ownership: classifyContactOwnership(c, agent),
    hasActiveTransaction: activeDealSet.has(c.id),
  }))

  const { data: leadRows } = await svc
    .from("leads")
    .select("id")
    .eq("brokerage_id", brokerageId)
    .eq("agent_id", agentId)
  const leadIds = ((leadRows ?? []) as Array<{ id: string }>).map((r) => r.id)

  // The departing agent's active partners (referral_partners.agent_id is agents.id). A refused read is SAID (null), never 0.
  const { data: partnerRows, error: partnerErr } = await svc
    .from("referral_partners")
    .select("id, partner_type")
    .eq("brokerage_id", brokerageId)
    .eq("agent_id", agentId)
    .eq("active", true)
  const partners: PlannedPartner[] | null = partnerErr
    ? null
    : ((partnerRows ?? []) as Array<{ id: string; partner_type: string | null }>).map((p) => ({ id: p.id, custody: classifyPartnerCustody(p) }))

  return {
    agentId,
    contacts: planned,
    leadIds,
    partners,
    ...(partnerErr ? { partnersUnread: `the partner read was refused (${partnerErr.message})` } : {}),
    counts: {
      systemAcquired: planned.filter((c) => c.ownership === "system_acquired").length,
      agentBook: planned.filter((c) => c.ownership === "agent_book").length,
      leads: leadIds.length,
      activeDeals: planned.filter((c) => c.hasActiveTransaction).length,
      spherePartners: partners ? partners.filter((p) => p.custody === "sphere_partner").length : null,
      professionalPartners: partners ? partners.filter((p) => p.custody === "professional_partner").length : null,
    },
  }
}

export interface DeactivationResult {
  ok: boolean
  reason?: string
  reassignedContacts: number
  /** Agent-custody contacts HELD for the departing agent (owner, 2026-12-22): the archive write — status archived, automation
   *  off, agent_id left on the departing agent, never a successor. Counted from the write's `.select("id")`. */
  archivedContacts: number
  /** Sphere partners (classifyPartnerCustody) HELD for the departing agent: active = false + AGENT_CUSTODY_HOLD_NOTE. Counted. */
  heldSpherePartners: number
  /** Professional partners (any other agreement) — the brokerage's bench, left exactly as they were. */
  professionalPartnersKept: number
  reassignedLeads: number
  inFlightForcedReassign: number
  agentDeactivated: boolean
  /** Gated client re-introductions proposed for the inherited book (warm hand-off). */
  reintroductionsProposed: number
  /** In-flight transaction ownership rows moved to the successor (closed deals untouched). */
  reassignedDealRoles: number
  /** Open tasks (general + transaction) the departed agent owed, moved to the successor. */
  reassignedOpenTasks: number
  /** Wave 81A (merged move set): ACTIVE listings, FUTURE calendar events and
   *  ACTIVE property alerts that followed the book. */
  reassignedListings: number
  reassignedCalendarEvents: number
  reassignedPropertyAlerts: number
  /** Database refusals inside the move set — reported, never swallowed. */
  moveRefusals: string[]
  /** Wave 159 (159M): the departed agent's cloned voices and faces, withdrawn through the injected capability
   *  (RevokeAgentLikeness, above). Null when the agent was not deactivated, no actor was recorded to sign the withdrawal, or
   *  no door was handed in (`likenessNotRevoked` says which). */
  likenessRevocation: Awaited<ReturnType<RevokeAgentLikeness>> | null
  likenessNotRevoked?: string
  /** Wave 159 round QZ (lane QM2): the person's SEAT was switched off with the agent row (users.status → SEAT_OFF_STATUS), so it
   *  stops signing in, counting and billing in the same step. False when the agent has no seat in this tenant, or the step was
   *  refused (then `seatNotEnded` says why, and the agent row was left — or put back — active). */
  seatEnded?: boolean
  seatNotEnded?: string
  /** The person keeps their seat because they hold another standing in the tenant (these user types / roles): only the agent
   *  row ended. */
  seatKeptFor?: string[]
  /** …and the memberships that went with it: office / team / tenant placements revoked, roster rows ENDED (split terms kept). */
  membershipsRevoked?: number
  rosterRowsEnded?: number
}

// SEAT_OFF_STATUS — the ONE seat-off status — lives with the seat vocabulary: lib/kernel/tier-role-matrix.ts SEAT_OFF_STATUS (moved
// wave 159 round QZ, lane QM2, so the conversion that lifts it reads the same spelling this deactivation writes).

/**
 * executeAgentDeactivation — the governed operation. Reassigns system-acquired contacts +
 * leads to the successor; HOLDS the agent's own custody for them (owner, 2026-12-22, "Agent
 * keeps them": their sourced contacts and their sphere partners are never handed to the
 * successor) EXCEPT an agent-sourced client with an in-flight deal, which still moves with
 * the deal; leaves the professional partners as the brokerage's; deactivates the agent;
 * notifies the successor; audits every move and every hold; and signals the Deal Coordinator
 * to realign the transaction team for any in-flight deal that changed hands.
 *
 * Idempotent: a re-run finds the agent already inactive + the book already moved / held and no-ops.
 */
export async function executeAgentDeactivation(
  svc: Svc,
  params: {
    brokerageId: string
    agentId: string
    userId: string | null
    successorAgentId: string | null
    /** RETIRED (owner, 2026-12-22) — accepted so existing callers compile; agent custody is held whatever it says. */
    agentBookDisposition?: AgentBookDisposition
    actorUserId?: string | null
    /** Wave 159 (159M; 159V): the likeness-revocation door, bound by the server action with the provider deletion calls
     *  (law 3: this module imports no vendor path). Absent → nothing is withdrawn and likenessNotRevoked says so. */
    revokeLikeness?: RevokeAgentLikeness | null
  },
): Promise<DeactivationResult> {
  const { brokerageId, agentId, userId, successorAgentId, actorUserId } = params
  const result: DeactivationResult = {
    ok: false, reassignedContacts: 0, archivedContacts: 0, heldSpherePartners: 0, professionalPartnersKept: 0, reassignedLeads: 0,
    inFlightForcedReassign: 0, agentDeactivated: false, reintroductionsProposed: 0, reassignedDealRoles: 0,
    reassignedOpenTasks: 0, reassignedListings: 0, reassignedCalendarEvents: 0, reassignedPropertyAlerts: 0, moveRefusals: [],
    likenessRevocation: null, seatEnded: false, membershipsRevoked: 0, rosterRowsEnded: 0,
  }
  const reassignedContactIds: string[] = []
  if (!brokerageId || !agentId) return { ...result, reason: "brokerageId + agentId required" }
  if (agentId === successorAgentId) return { ...result, reason: "successor must differ from the deactivated agent" }

  const plan = await planAgentDeactivation(svc, { brokerageId, agentId, userId })

  // A successor is REQUIRED whenever anything must be reassigned (system-acquired contacts,
  // leads, in-flight deals). The agent's own custody (sourced contacts, sphere partners) never
  // needs one — it is held for the departing agent, never handed over (owner, 2026-12-22).
  const needsSuccessor =
    plan.counts.systemAcquired > 0 ||
    plan.counts.leads > 0 ||
    plan.counts.activeDeals > 0
  if (needsSuccessor && !successorAgentId) {
    return { ...result, reason: "a successor agent is required to reassign this agent's system book / leads / in-flight deals" }
  }

  // Validate the successor is a real, active agent in the brokerage.
  let successorUserId: string | null = null
  if (successorAgentId) {
    const { data: succ } = await svc.from("agents")
      .select("id, user_id, is_active").eq("id", successorAgentId).eq("brokerage_id", brokerageId).maybeSingle()
    if (!succ) return { ...result, reason: "successor agent not found in this brokerage" }
    if ((succ as any).is_active === false) return { ...result, reason: "successor agent is not active" }
    successorUserId = (succ as any).user_id ?? null
  }

  const nowIso = new Date().toISOString()
  const audit = async (entityId: string, action: string, meta: Record<string, unknown>, entityType: "contact" | "referral_partner" = "contact") => {
    // THE ONE EMITTER (wave 101C): emitKernelEvent's client seam writes the echo on the injected
    // client (with lineage), audit-only; sentinelWrite still ledgers a loss via asWriteResult.
    const kernelEmit = await import("@/lib/kernel/emit")
    await sentinelWrite(svc, kernelEmit.emitKernelEvent({
      client: svc, auditOnly: true,
      event: "AGENT_DEACTIVATION_REASSIGN", brokerageId, entityType, entityId,
      metadata: { action, from_agent: agentId, to_agent: successorAgentId, by: actorUserId ?? null, ...meta },
      createdAt: nowIso,
    }).then(kernelEmit.asWriteResult), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })
  }

  // ── Contacts ──
  for (const c of plan.contacts) {
    // The brokerage's contacts move to the successor; so does an agent-sourced client with a deal IN FLIGHT (the deal is the
    // brokerage's — the HARD RULE in the header). Every other agent-sourced contact is the agent's and is HELD for them.
    const mustReassign = c.ownership === "system_acquired" || c.hasActiveTransaction
    if (mustReassign) {
      if (!successorAgentId) continue // guarded above; defensive
      const { data: moved, error } = await svc.from("contacts")
        .update({ agent_id: successorAgentId, updated_at: nowIso })
        .eq("id", c.id).eq("brokerage_id", brokerageId)
        .select("id")
      if (error || (moved ?? []).length !== 1) {
        result.moveRefusals.push(`contacts ${c.id}: not reassigned (${error?.message ?? "it matched no row"})`)
        continue
      }
      result.reassignedContacts += 1
      reassignedContactIds.push(c.id)
      if (c.ownership === "agent_book") {
        result.inFlightForcedReassign += 1
        await audit(c.id, "reassign_inflight_override", { ownership: c.ownership, custody: "agent", note: "in-flight deal — the deal is the brokerage's; the relationship stays in the agent's export" })
      } else {
        await audit(c.id, "reassign", { ownership: c.ownership })
      }
    } else {
      // AGENT CUSTODY, no deal in flight → HELD for the departing agent (owner, 2026-12-22, "Agent keeps them"): the archive
      // write stops every automation and keeps the brokerage's own history row; agent_id stays on the departing agent (whose
      // seat ends below, so their read access ends too) — never a successor. Idempotent: an already-held row is not counted.
      const { data: held, error } = await svc.from("contacts")
        .update({ status: "archived", ai_outreach_paused: true, isa_reengage_allowed: false, updated_at: nowIso })
        .eq("id", c.id).eq("brokerage_id", brokerageId).eq("agent_id", agentId)
        .or("status.is.null,status.neq.archived")
        .select("id")
      if (error) { result.moveRefusals.push(`contacts ${c.id}: not held (${error.message})`); continue }
      if ((held ?? []).length === 1) {
        result.archivedContacts += 1
        await audit(c.id, "hold_for_departing_agent", { ownership: c.ownership, custody: "agent", to_agent: null })
      }
    }
  }

  // ── Partners (owner, 2026-12-22): a SPHERE partner (classifyPartnerCustody) is the agent's and is HELD for them — active = false
  //    with the hold note, so no brokerage list or nurture works it — and a PROFESSIONAL partner is the brokerage's bench and is
  //    left exactly as it is. No partner is ever handed to a successor here. Every hold is counted and audited. ──
  if (plan.partners === null) {
    result.moveRefusals.push(`referral_partners: ${plan.partnersUnread ?? "the partner read was refused"} — no sphere partner was held`)
  } else {
    result.professionalPartnersKept = plan.partners.filter((p) => p.custody === "professional_partner").length
    for (const p of plan.partners.filter((x) => x.custody === "sphere_partner")) {
      const { data: cur, error: readErr } = await svc.from("referral_partners").select("id, notes")
        .eq("id", p.id).eq("brokerage_id", brokerageId).eq("agent_id", agentId).maybeSingle()
      if (readErr || !cur) { result.moveRefusals.push(`referral_partners ${p.id}: not held (${readErr?.message ?? "it matched no row"})`); continue }
      const notes = [(cur as { notes?: string | null }).notes, `${nowIso.slice(0, 10)}: ${AGENT_CUSTODY_HOLD_NOTE}`].filter(Boolean).join("\n")
      const { data: held, error } = await svc.from("referral_partners")
        .update({ active: false, notes, updated_at: nowIso })
        .eq("id", p.id).eq("brokerage_id", brokerageId).eq("agent_id", agentId).eq("active", true)
        .select("id")
      if (error) { result.moveRefusals.push(`referral_partners ${p.id}: not held (${error.message})`); continue }
      if ((held ?? []).length === 1) {
        result.heldSpherePartners += 1
        await audit(p.id, "hold_for_departing_agent", { custody: "agent", partner: "sphere", to_agent: null }, "referral_partner")
      }
    }
  }

  // ── OPEN WORK FOLLOWS THE BOOK — leads (always brokerage-owned), IN-FLIGHT deal
  //    roles (closed deals keep historical attribution + commission credit),
  //    OPEN tasks (general + transaction), ACTIVE listings, FUTURE calendar
  //    events and ACTIVE property alerts. ONE move set, shared with the
  //    temporary/permanent books transfer (wave 81A): moveAgentWork above. ──
  if (successorAgentId) {
    const moved = await moveAgentWork(svc, {
      brokerageId, fromAgentId: agentId, fromUserId: userId, toAgentId: successorAgentId, toUserId: successorUserId, nowIso,
    })
    result.reassignedLeads = moved.leads.length
    result.reassignedDealRoles = moved.transactionRoleMoves
    result.reassignedOpenTasks = moved.tasks.length + moved.transactionTasks.length
    result.reassignedListings = moved.listings.length
    result.reassignedCalendarEvents = moved.calendarEvents.length
    result.reassignedPropertyAlerts = moved.propertyAlerts.length
    // APPEND, never assign: the contact and partner refusals above are already in this list (an assignment erased them).
    result.moveRefusals.push(...moved.refused)
  }

  // ── Deactivate the agent — THE SEAT AND THE MEMBERSHIP END IN ONE STEP (wave 159 round QZ, lane QM2; CROSS-LANE from lane QC1,
  //    owner: "only active memberships or seats have access"). This switched off the agents row alone: users.status stayed
  //    'active', so the departed person could still sign in, still counted in the canonical seat count and was still BILLED,
  //    and their office / team placements and roster row still answered "member" to every reader. Now both-or-neither: the seat
  //    is switched off (SEAT_OFF_STATUS) and the agents row with it; a refused agents write puts the seat back exactly as it was,
  //    so the two never disagree. Every write is pinned to this tenant and counted. Closed deals and their commission records
  //    are not touched here or above — only in-flight work moved (moveAgentWork). ──
  {
    let seatBefore: string | null | undefined
    let seatRefused: string | null = null
    if (userId) {
      // Only a seat that exists BECAUSE the person produces ends with the agent row. A person who keeps another standing in this
      // tenant — an owner, broker or admin by user type, or any non-producing role assignment — loses the agent row (they stop
      // producing) and keeps their seat, their sign-in and their placements: switching that seat off would lock a working admin
      // out. Both reads must answer; a refused one ends nothing (below).
      const [{ data: seat, error: seatErr }, { data: grants, error: grantsErr }] = await Promise.all([
        svc.from("users").select("status, user_type").eq("id", userId).eq("brokerage_id", brokerageId).maybeSingle(),
        svc.from("user_role_assignments").select("role").eq("brokerage_id", brokerageId).eq("user_id", userId),
      ])
      if (seatErr || grantsErr) seatRefused = `the seat could not be read (${(seatErr ?? grantsErr)?.message})`
      else if (seat) {
        const s = seat as { status?: string | null; user_type?: string | null }
        const standing = [s.user_type ?? "", ...((grants ?? []) as Array<{ role: string | null }>).map((g) => g.role ?? "")]
          .filter((r) => r && !(PRODUCER_SEAT_ROLES as readonly string[]).includes(r))
        if (standing.length) result.seatKeptFor = [...new Set(standing)]
        else seatBefore = s.status ?? null
        if (seatBefore !== undefined && seatBefore !== SEAT_OFF_STATUS) {
          const { data: off, error: offErr } = await svc.from("users").update({ status: SEAT_OFF_STATUS, updated_at: nowIso }).eq("id", userId).eq("brokerage_id", brokerageId).select("id")
          if (offErr || (off ?? []).length !== 1) seatRefused = `the seat could not be switched off (${offErr?.message ?? "it matched no row"})`
        }
      }
    }
    if (seatRefused) {
      // FAIL CLOSED on the pair: a seat that is still on keeps an active agent row, never an inactive agent that is still billed.
      result.seatNotEnded = `${seatRefused} — the agent was NOT deactivated; the work above stays with the successor. Deactivate again to finish.`
      result.moveRefusals.push(`users: ${seatRefused}`)
    } else {
      const { data: deact, error } = await svc.from("agents")
        .update({ is_active: false }).eq("id", agentId).eq("brokerage_id", brokerageId).select("id")
      result.agentDeactivated = !error && (deact ?? []).length === 1
      if (result.agentDeactivated) result.seatEnded = seatBefore !== undefined
      else {
        const why = error?.message ?? "it matched no row"
        result.moveRefusals.push(`agents: the agent could not be deactivated (${why})`)
        if (userId && seatBefore !== undefined && seatBefore !== SEAT_OFF_STATUS) {
          const { data: back, error: backErr } = await svc.from("users").update({ status: seatBefore, updated_at: nowIso }).eq("id", userId).eq("brokerage_id", brokerageId).eq("status", SEAT_OFF_STATUS).select("id")
          result.seatNotEnded = backErr || (back ?? []).length !== 1
            ? `the agent could not be deactivated (${why}) and the seat could not be switched back on (${backErr?.message ?? "it matched no row"}) — an admin must reactivate it under Users`
            : `the agent could not be deactivated (${why}) — the seat was left on. Deactivate again to finish.`
        } else result.seatNotEnded = `the agent could not be deactivated (${why})`
      }
    }
    // The memberships that went with the seat: every placement in this tenant revoked (the office / team move's own path, the
    // actor as evidence) and the commission-roster rows ENDED (is_active false, effective_to today — the split terms stay as
    // history, as removeTeamMember ends one). Refusals are reported with the moves, never swallowed.
    if (result.agentDeactivated) {
      if (userId && result.seatEnded) {
        const { revokeScopeMemberships } = await import("@/lib/kernel/tenant-creation")
        const rv = await revokeScopeMemberships(svc, { brokerageId, userId, actorUserId: actorUserId ?? null, scopes: ["tenant", "location", "team"], evidence: { reason: "agent_deactivated", agent_id: agentId, successor_agent_id: successorAgentId } })
        if (rv.ok) result.membershipsRevoked = rv.revoked
        else result.moveRefusals.push(`organization_members: ${rv.error}`)
      }
      const { data: ended, error: endErr } = await svc.from("team_members").update({ is_active: false, effective_to: nowIso.slice(0, 10) })
        .eq("brokerage_id", brokerageId).eq("agent_id", agentId).eq("is_active", true).select("id")
      if (endErr) result.moveRefusals.push(`team_members: ${endErr.message}`)
      else result.rosterRowsEnded = (ended ?? []).length
    }
  }

  // ── WAVE 159 (159M): THE LIKENESS LEAVES WITH THE AGENT. A departed agent's cloned voice and live face must not keep
  //    speaking for the brokerage they left: every live voice consent is withdrawn (each gate obeys it on the next use),
  //    each Simli face deleted and un-cached, and every provider deletion that is not wired becomes a human task — through
  //    the ONE agent-wide door, which the caller binds and hands in (params.revokeLikeness; law 3). Only once the agent is
  //    actually inactive. ──
  if (result.agentDeactivated) {
    if (!actorUserId) {
      result.likenessNotRevoked = "no acting user was recorded to sign the consent withdrawal — withdraw it in Twin Studio"
    } else if (!params.revokeLikeness) {
      result.likenessNotRevoked = "this path was not given the likeness withdrawal — withdraw the cloned voice and face in Twin Studio"
    } else {
      try {
        result.likenessRevocation = await params.revokeLikeness(svc, { brokerageId, agentId, userId, revokedByUserId: actorUserId })
      } catch (e) {
        // The agent is already inactive: report the failed withdrawal, never a thrown deactivation that reads as "nothing happened".
        result.likenessNotRevoked = `the likeness withdrawal failed (${(e as Error)?.message ?? "error"}) — withdraw the cloned voice and face in Twin Studio`
      }
    }
  }

  // ── WARM HAND-OFF: re-INTRODUCE the successor to every inherited client. A reassigned
  //    relationship must be RE-ESTABLISHED, not silently re-pointed — the client hears
  //    "you have a new point of contact" from the successor, gated (a human approves before
  //    it sends). Archived contacts are excluded (automation is off). Idempotent per contact.
  if (successorAgentId && reassignedContactIds.length > 0) {
    result.reintroductionsProposed = await proposeSuccessorReintroductions(
      svc, { brokerageId, successorAgentId, contactIds: reassignedContactIds },
    )
  }

  // ── Notify the successor of the inherited book (one summary notification) ──
  if (successorUserId && (result.reassignedContacts > 0 || result.reassignedLeads > 0)) {
    await sentinelWrite(svc, svc.from("notifications").insert({
      user_id: successorUserId, brokerage_id: brokerageId, type: "book_reassigned",
      title: "You've inherited a departing agent's book",
      body: `${result.reassignedContacts} contact(s) and ${result.reassignedLeads} lead(s) were reassigned to you${result.inFlightForcedReassign > 0 ? `, including ${result.inFlightForcedReassign} with an in-flight deal — review those first` : ""}.`,
      entity_type: "agent", entity_id: agentId, priority: result.inFlightForcedReassign > 0 ? "high" : "medium", is_read: false,
    }), { table: "notifications", flow: "agent_deactivation_notify", brokerageId: brokerageId, reason: "in-app notification — a lost row is a missed bell, never the business write it follows" })
  }

  // ── Managers working together: the Deal Coordinator realigns the transaction team for
  //    any in-flight deal that just changed hands (the client is never dropped mid-deal). ──
  if (successorAgentId && plan.counts.activeDeals > 0) {
    const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
    await publishManagerSignal({
      brokerageId,
      fromManager: "recruiting_manager", // user-management / roster is the recruiting manager's domain
      toManager: "deal_coordinator",
      signalType: "agent_book_reassigned",
      message: `A departing agent's ${plan.counts.activeDeals} in-flight deal(s) moved to the successor — realign the transaction team so nothing slips.`,
      entityType: "agent",
      entityId: agentId,
      payload: { successor_agent_id: successorAgentId, active_deals: plan.counts.activeDeals },
    }, svc)
  }

  result.ok = true
  return result
}

/** Subject the warm hand-off re-introduction uses (also the idempotency key per contact). */
const SUCCESSOR_REINTRO_SUBJECT = "A quick introduction from your new point of contact"

/** Subject the TEMPORARY cover introduction uses (wave 82E) — its own idempotency
 *  key, so a cover intro never suppresses a later permanent re-introduction and
 *  the revert can withdraw exactly the cover intros still unapproved. */
export const COVER_INTRO_SUBJECT = "Your point of contact while your agent is away"

/**
 * proposeSuccessorReintroductions — for every CONTACT inherited by the successor, propose a
 * GATED warm re-introduction so the relationship is RE-ESTABLISHED, not silently re-pointed.
 * Side-aware (buyer → Shopping Agent, seller → Listing Concierge), brand-named, them-first,
 * Fair-Housing safe; nothing sends until the successor approves it. Idempotent per contact
 * (one open/approved re-intro). Returns how many were proposed.
 */
async function proposeSuccessorReintroductions(
  svc: Svc,
  params: { brokerageId: string; successorAgentId: string; contactIds: string[] },
): Promise<number> {
  return proposeSuccessorIntroductions(svc, params)
}

/** The same successor re-introduction, for the books door's permanent-but-agent-stays
 *  path (lib/agents/agent-books.ts, wave 82E) — one wording, one idempotency key. */
export async function proposeSuccessorIntroductions(
  svc: Svc,
  params: { brokerageId: string; successorAgentId: string; contactIds: string[] },
): Promise<number> {
  return proposeBookIntroductions(svc, {
    brokerageId: params.brokerageId, introducingAgentId: params.successorAgentId, contactIds: params.contactIds, cover: null,
  })
}

/**
 * proposeCoverIntroductions — the TEMPORARY half (wave 82E; lane 81A left it open:
 * "temporary covers queue no re-introductions"). A client whose agent is away for
 * weeks and who writes in hears from a stranger unless someone says who is covering.
 * Same gated rail as the permanent hand-off (proposeClientMessage → the approval
 * queue → evaluateOutbound again at dispatch): the covering agent approves before
 * anything sends. The wording is the TEMPORARY one — the away agent is named as
 * coming back, with the return date — so a cover never reads as a hand-off.
 * Idempotent per contact on COVER_INTRO_SUBJECT. Returns how many were proposed.
 */
export async function proposeCoverIntroductions(
  svc: Svc,
  params: { brokerageId: string; coveringAgentId: string; awayAgentId: string; untilIso: string | null; contactIds: string[] },
): Promise<number> {
  return proposeBookIntroductions(svc, {
    brokerageId: params.brokerageId, introducingAgentId: params.coveringAgentId, contactIds: params.contactIds,
    cover: { awayAgentId: params.awayAgentId, untilIso: params.untilIso },
  })
}

/** An agent's display name through agents.user_id → users (the two ids are disjoint, §3). */
async function agentDisplayName(svc: Svc, agentId: string): Promise<string | null> {
  const { data: a } = await svc.from("agents").select("user_id").eq("id", agentId).maybeSingle()
  const uid = (a as { user_id: string | null } | null)?.user_id ?? null
  if (!uid) return null
  const { data: u } = await svc.from("users").select("first_name, last_name").eq("id", uid).maybeSingle()
  const nm = [(u as any)?.first_name, (u as any)?.last_name].filter(Boolean).join(" ").trim()
  return nm || null
}

/** ONE introduction engine for both hand-offs (permanent successor, temporary cover). */
async function proposeBookIntroductions(
  svc: Svc,
  params: {
    brokerageId: string
    introducingAgentId: string
    contactIds: string[]
    cover: { awayAgentId: string; untilIso: string | null } | null
  },
): Promise<number> {
  const { brokerageId, introducingAgentId, contactIds, cover } = params
  if (contactIds.length === 0) return 0

  // Introducer's display name + the brokerage trade name (best-effort; the message still
  // reads cleanly without them).
  const introducerName = (await agentDisplayName(svc, introducingAgentId)) ?? (cover ? "a colleague on the team" : "your new agent")
  const awayName = cover ? ((await agentDisplayName(svc, cover.awayAgentId))?.split(" ")[0] ?? "your agent") : null
  const { data: brk } = await svc.from("brokerages").select("name").eq("id", brokerageId).maybeSingle()
  const brokerageName = (brk as { name: string | null } | null)?.name?.trim() || "our team"
  const subject = cover ? COVER_INTRO_SUBJECT : SUCCESSOR_REINTRO_SUBJECT
  const back = cover?.untilIso ? ` until ${new Date(cover.untilIso).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}` : " for a little while"

  const { data: contactRows } = await svc.from("contacts")
    .select("id, first_name, contact_type").in("id", contactIds).eq("brokerage_id", brokerageId)
  const contacts = (contactRows ?? []) as Array<{ id: string; first_name: string | null; contact_type: string | null }>

  const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
  let proposed = 0
  for (const c of contacts) {
    // Idempotency — skip a contact that already has an open/approved intro of THIS kind.
    const { data: dup } = await svc.from("agent_client_messages").select("id")
      .eq("brokerage_id", brokerageId).eq("recipient_contact_id", c.id)
      .eq("subject", subject).in("status", ["proposed", "approved"]).limit(1).maybeSingle()
    if (dup) continue

    const isSeller = c.contact_type === "seller"
    const audience: "seller" | "buyer" = isSeller ? "seller" : "buyer"
    const agentKind = isSeller ? "listing_concierge" : "shopping_agent"
    const firstName = c.first_name || "there"
    const body = cover
      ? `Hi ${firstName}, I'm ${introducerName} with ${brokerageName}. ${awayName} is away${back} and asked me to look after you in the meantime. ` +
        `Nothing about your plans changes, and ${awayName} will pick things back up when they return. ` +
        `If anything comes up before then, reply here and I'll take care of it.`
      : `Hi ${firstName}, I'm ${introducerName} with ${brokerageName} — I'll be your point of contact going forward. ` +
        `Nothing about your plans changes; you've still got the whole team behind you, and I'm here for anything you need. ` +
        `Reply anytime and I'll take it from there.`
    const res = await proposeClientMessage({
      brokerageId, agentKind, entityType: "contact", entityId: c.id,
      recipientContactId: c.id, audience, subject, body,
      rationale: cover
        ? "Temporary cover — the covering agent introduces themselves to the away agent's client for the cover window (agent books transfer)."
        : "Warm hand-off — the successor re-introduces themselves to an inherited client (agent off-boarding).",
      channel: "portal",
    }, svc)
    if (res.ok) proposed += 1
  }
  return proposed
}

/**
 * withdrawCoverIntroductions — the revert's other half: a cover intro still
 * waiting for approval when the away agent returns would tell the client
 * someone else is covering AFTER the cover ended. Withdrawn (status 'rejected',
 * the CHECK's closed-without-sending value) for exactly the contacts handed
 * back; approved/sent ones are history and stay. COUNTED from `.select("id")`
 * (§3 — an update matching nothing resolves like one that worked).
 */
export async function withdrawCoverIntroductions(
  svc: Svc,
  params: { brokerageId: string; contactIds: string[] },
): Promise<{ withdrawn: number; error: string | null }> {
  let withdrawn = 0
  for (let i = 0; i < params.contactIds.length; i += 200) {
    const { data, error } = await svc.from("agent_client_messages")
      .update({ status: "rejected" })
      .eq("brokerage_id", params.brokerageId).eq("subject", COVER_INTRO_SUBJECT).eq("status", "proposed")
      .in("recipient_contact_id", params.contactIds.slice(i, i + 200))
      .select("id")
    if (error) return { withdrawn, error: error.message }
    withdrawn += ((data ?? []) as unknown[]).length
  }
  return { withdrawn, error: null }
}
