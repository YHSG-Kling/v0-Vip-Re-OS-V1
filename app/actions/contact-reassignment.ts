"use server"

// app/actions/contact-reassignment.ts
// ─────────────────────────────────────────────────────────────────────────────
// PER-CONTACT REASSIGNMENT — the single-contact sibling of the bulk successor
// flow (app/actions/agent-deactivation.ts → lib/agents/agent-deactivation.ts).
// The bulk flow moves a departing agent's WHOLE book; this moves ONE contact
// between two active agents, reusing the same per-entity move set the bulk
// flow established, filtered to this contact:
//   · the contact row               (contacts.agent_id)
//   · their leads                   (leads.agent_id where leads.contact_id = X)
//   · their IN-FLIGHT deal roles    (transactions agent/buyer_agent/seller_agent
//                                    on ACTIVE_DEAL_STATUSES — closed deals keep
//                                    historical attribution, same rule as bulk)
//   · their OPEN tasks              (tasks assigned to the old agent — closed
//                                    tasks stay as history, same rule as bulk)
//   · their active property alerts  (property_alerts.agent_user_id)
// Portal linkage (invites/access/messages) is CONTACT-scoped, not agent-scoped,
// so it follows the contact automatically — nothing to move, and we say so.
//
// Gated to the tenancy principal (broker/admin; solo agent on solo tier; team
// lead on team tier) or a brokerage manager role — a regular agent can never
// take another agent's contact. Audited in lifecycle_events; counters honest.
//
// contactHelperAssignmentAction (below, wave 159 OC-5) — the contact's transaction
// coordinator / inside-sales seat: the ONE writer of contacts.tc_user_id and
// contacts.isa_user_id (its own gate: the contact's agent or an admin in reach).

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { assertOverseesAgentWork, assertAgentOwnsContact, assignedSeatOf } from "@/lib/auth/agent-work-oversight"
import { ACTIVE_DEAL_STATUSES, CLOSED_TASK_STATUSES } from "@/lib/agents/agent-deactivation"
import { revalidatePath } from "next/cache"

/** Same manager set the bulk deactivation flow admits.
 *  SCOPE LADDER (kept inline — team leads come through the tenancy-principal
 *  branch, not this set): 'superadmin' removed — dead as users.user_type
 *  (0 live rows store it). */
const MANAGER_ROLES = new Set(["broker", "broker_owner", "broker_admin", "admin"])

type Svc = ReturnType<typeof createServiceClient>

/** Sessionless-caller overload shape (voice webhook): the caller supplies its
 *  own verified client + acting users.id; the SAME role/principal guard runs
 *  against the DB through that client. A browser cannot spoof this — a forged
 *  plain-object client has no working .from and fails closed at the guard. */
export interface ReassignCaller {
  client: Svc
  actorUserId: string
}

/** Wave 159 ZL — pin a contact UPDATE to the owner the caller read (null owner → still unowned). Module-private (not exported:
 *  in a "use server" file every export is a public endpoint). */
function stillOwnedBy<Q>(q: Q, ownerAgentId: string | null): Q {
  const b = q as unknown as { eq: (c: string, v: string) => Q; is: (c: string, v: null) => Q }
  return ownerAgentId ? b.eq("agent_id", ownerAgentId) : b.is("agent_id", null)
}

async function requireReassignAuthority(caller?: ReassignCaller): Promise<
  { ok: true; brokerageId: string; actorUserId: string; role: string } | { ok: false; error: string }
> {
  let userId: string
  let brokerageId: string
  let role: string
  if (caller) {
    if (typeof caller.client?.from !== "function" || typeof caller.actorUserId !== "string" || !caller.actorUserId) {
      return { ok: false, error: "Not authenticated" }
    }
    const { data: userRow } = await caller.client
      .from("users")
      .select("brokerage_id, user_type")
      .eq("id", caller.actorUserId)
      .maybeSingle()
    if (!(userRow as { brokerage_id?: string | null } | null)?.brokerage_id) return { ok: false, error: "Not authenticated" }
    userId = caller.actorUserId
    brokerageId = (userRow as { brokerage_id: string }).brokerage_id
    role = String((userRow as { user_type?: string | null }).user_type ?? "agent")
  } else {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) return { ok: false, error: "Not authenticated" }
    userId = ctx.userId
    brokerageId = ctx.brokerageId
    role = ctx.role
  }
  if (MANAGER_ROLES.has(role)) return { ok: true, brokerageId, actorUserId: userId, role }
  const { isTenancyPrincipal } = await import("@/lib/kernel/tenancy-principal")
  const svc = createServiceClient()
  const principal = await isTenancyPrincipal(svc, {
    userId,
    brokerageId,
    role,
  })
  if (!principal) return { ok: false, error: "Forbidden — only a broker/manager or tenancy principal can reassign contacts" }
  return { ok: true, brokerageId, actorUserId: userId, role }
}

export interface ReassignTarget {
  agentId: string
  userId: string | null
  name: string
}

/** Active agents in the caller's brokerage the picker can reassign TO. */
export async function listReassignTargetsAction(): Promise<
  { ok: true; targets: ReassignTarget[] } | { ok: false; error: string }
> {
  const auth = await requireReassignAuthority()
  if (!auth.ok) return { ok: false, error: auth.error }
  const svc = createServiceClient()
  const { data: agents } = await svc
    .from("agents")
    .select("id, user_id")
    .eq("brokerage_id", auth.brokerageId)
    .eq("is_active", true)
    .limit(300)
  const rows = (agents ?? []) as Array<{ id: string; user_id: string | null }>
  const userIds = rows.map((a) => a.user_id).filter(Boolean) as string[]
  const { data: users } = userIds.length > 0
    ? await svc.from("users").select("id, first_name, last_name, email").in("id", userIds)
    : { data: [] }
  const nameById = new Map(
    ((users ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null }>).map(
      (u) => [u.id, [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || u.email || "Agent"],
    ),
  )
  return {
    ok: true,
    targets: rows.map((a) => ({
      agentId: a.id,
      userId: a.user_id,
      name: (a.user_id && nameById.get(a.user_id)) || "Agent",
    })),
  }
}

export interface ReassignContactResult {
  ok: boolean
  error?: string
  contactMoved: boolean
  leadsMoved: number
  dealRolesMoved: number
  openTasksMoved: number
  alertsMoved: number
  /** Portal invites/messages are contact-scoped — they follow the contact with
   *  no row moves; surfaced so the UI can say so honestly. */
  portalFollowsContact: boolean
}

/**
 * reassignContactAction — move ONE contact (and their open work) from the
 * current agent to another active agent in the same brokerage.
 */
export async function reassignContactAction(input: {
  contactId: string
  toAgentId: string
  /** Wave 159 ZL (Z11 manual override) — the one-line reason the person gives for overriding the assignment. Kept on the
   *  audit row; when blank the row says "no reason given" (never silently empty). */
  reason?: string | null
}, caller?: ReassignCaller): Promise<ReassignContactResult> {
  const empty: ReassignContactResult = {
    ok: false, contactMoved: false, leadsMoved: 0, dealRolesMoved: 0,
    openTasksMoved: 0, alertsMoved: 0, portalFollowsContact: true,
  }
  const auth = await requireReassignAuthority(caller)
  if (!auth.ok) return { ...empty, error: auth.error }
  if (!input.contactId || !input.toAgentId) return { ...empty, error: "contactId and toAgentId are required" }

  const svc: Svc = createServiceClient()
  const nowIso = new Date().toISOString()

  // ── Load + tenancy-check the contact ──
  const { data: contact, error: contactErr } = await svc
    .from("contacts")
    .select("id, agent_id, brokerage_id, first_name, last_name")
    .eq("id", input.contactId)
    .eq("brokerage_id", auth.brokerageId)
    .maybeSingle()
  if (contactErr) return { ...empty, error: "The contact could not be read, so nothing was moved." }
  if (!contact) return { ...empty, error: "Contact not found in your brokerage" }
  const fromAgentId: string | null = (contact as any).agent_id ?? null
  if (fromAgentId === input.toAgentId) return { ...empty, error: "Contact is already assigned to that agent" }

  // ── Validate the target agent (same rule as the bulk successor check) ──
  const { data: target, error: targetErr } = await svc
    .from("agents")
    .select("id, user_id, is_active")
    .eq("id", input.toAgentId)
    .eq("brokerage_id", auth.brokerageId)
    .maybeSingle()
  if (targetErr) return { ...empty, error: "The receiving agent could not be read, so nothing was moved." }
  if (!target) return { ...empty, error: "Target agent not found in this brokerage" }
  if ((target as any).is_active === false) return { ...empty, error: "Target agent is not active" }
  const targetUserId: string | null = (target as any).user_id ?? null

  // WAVE 159 (lane 159A3, audit row reassignContactAction:142 + lib/voice/broker-commands.ts): the role gate above says WHO may
  // reassign; it never asked WHOSE contact. An office broker moved another office's client into their own office, and a team
  // lead admitted as a tenancy principal moved another team's. Now BOTH ends are asked of the ONE reach rule
  // (lib/auth/agent-work-oversight.ts assertOverseesAgentWork): the contact's current agent (an unassigned contact — only a
  // tenant-wide seat) and the receiving agent. Before any write; a refused read refuses (fail closed). The voice door
  // (voiceReassignContact) reaches this same check through the sessionless-caller overload.
  {
    const viewer = { userId: auth.actorUserId, brokerageId: auth.brokerageId, userType: auth.role }
    const fromReach = await assertOverseesAgentWork(svc as never, viewer, { agentId: fromAgentId }, "contact")
    if (!fromReach.ok) return { ...empty, error: fromReach.error }
    const toReach = await assertOverseesAgentWork(svc as never, viewer, { agentId: input.toAgentId }, "receiving agent's book")
    if (!toReach.ok) return { ...empty, error: toReach.error }
  }

  const result: ReassignContactResult = { ...empty, ok: false }
  const refusals: string[] = []

  // ── 1. The contact row ──
  //
  // COUNTED, MERGED IN WAVE 27 from app/actions/agents.ts:assignAgentToContact
  // before that duplicate was retired onto this action. §3: an UPDATE that
  // matches NOTHING also resolves with `error: null` and is byte-identical to
  // one that worked. The tenancy read above has already proved this contact is
  // in `auth.brokerageId`, so zero rows here means the predicate refused between
  // the read and the write — and reporting that as `contactMoved: true` tells an
  // agent a client is theirs when the row never moved. Whether zero rows is a
  // failure is the caller's call, and here it is: this is the ONE move the other
  // five steps are bookkeeping for.
  {
    // Wave 159 ZL (RA04 / Z11) — the move is a compare-and-set on the owner this person READ: if another move (or the
    // automatic assignment) changed the owner in between, zero rows match and nothing is overwritten on a stale picture.
    const { error, count } = await stillOwnedBy(svc
      .from("contacts")
      .update({ agent_id: input.toAgentId, updated_at: nowIso }, { count: "exact" })
      .eq("id", input.contactId)
      .eq("brokerage_id", auth.brokerageId), fromAgentId)
    if (error) return { ...empty, error: `Contact move failed: ${error.message}` }
    if (!count) {
      return { ...empty, error: "That contact was not found in your brokerage — nothing was changed." }
    }
    result.contactMoved = true
    // RELATIONSHIP GRAPH (wave 105, lane 105D): the new agent owns_opportunity (agent user → contact)
    // from today and the old owner's open edge CLOSES (valid_to = today) — the move's own evidence.
    try {
      const { deriveOpportunityOwnership } = await import("@/lib/kernel/relationship-graph")
      const r = await deriveOpportunityOwnership(svc, { brokerageId: auth.brokerageId, opportunity: { type: "contact", id: input.contactId }, toAgentsId: input.toAgentId, fromAgentsId: fromAgentId, source: "contact_reassignment" })
      if (r.errors.length > 0 && !r.degraded) refusals.push(`relationship graph: ${r.errors.join("; ")}`)
    } catch (e) {
      console.error("[contact-reassignment] relationship edge derivation failed (non-blocking)", e)
    }
  }

  // ── 2. Their leads (ownership follows the client — same as the bulk flow,
  //       filtered to this contact's lead rows) ──
  {
    const { count, error: leadsMoveErr } = await svc
      .from("leads")
      .update({ agent_id: input.toAgentId, updated_at: nowIso }, { count: "exact" })
      .eq("brokerage_id", auth.brokerageId)
      .eq("contact_id", input.contactId)
    if (leadsMoveErr) refusals.push(`leads: ${leadsMoveErr.message}`)
    result.leadsMoved = count ?? 0
  }

  // ── 3. In-flight deal roles for THIS contact (closed deals keep historical
  //       attribution — identical rule to the bulk flow) ──
  if (fromAgentId) {
    for (const roleCol of ["agent_id", "buyer_agent_id", "seller_agent_id"] as const) {
      const { count, error: dealRoleErr } = await svc
        .from("transactions")
        .update({ [roleCol]: input.toAgentId, updated_at: nowIso }, { count: "exact" })
        .eq("brokerage_id", auth.brokerageId)
        .eq(roleCol, fromAgentId)
        .or(`contact_id.eq.${input.contactId},buyer_contact_id.eq.${input.contactId},seller_contact_id.eq.${input.contactId}`)
        .in("status", ACTIVE_DEAL_STATUSES as unknown as string[])
      if (dealRoleErr) refusals.push(`deal ${roleCol}: ${dealRoleErr.message}`)
      result.dealRolesMoved += count ?? 0
    }
  }

  // ── 4. This contact's OPEN tasks owed by the old agent (closed/cancelled
  //       stay as history — same exclusion set as the bulk flow) ──
  if (fromAgentId) {
    // ONE spelling of "this task is done" (wave 81A, §6) — the bulk move set's list.
    const OPEN_TASK_EXCLUDE = `(${CLOSED_TASK_STATUSES.join(",")})`
    const { count, error: tasksMoveErr } = await svc
      .from("tasks")
      .update({ assigned_to_agent_id: input.toAgentId }, { count: "exact" })
      .eq("brokerage_id", auth.brokerageId)
      .eq("contact_id", input.contactId)
      .eq("assigned_to_agent_id", fromAgentId)
      .not("status", "in", OPEN_TASK_EXCLUDE)
    if (tasksMoveErr) refusals.push(`open tasks: ${tasksMoveErr.message}`)
    result.openTasksMoved = count ?? 0
  }

  // ── 5. Their ACTIVE property alerts (property_alerts.agent_user_id is a
  //       users.id) — re-pointed to the new agent so alert delivery follows ──
  if (targetUserId) {
    const { count, error: alertsMoveErr } = await svc
      .from("property_alerts")
      .update({ agent_user_id: targetUserId, updated_at: nowIso }, { count: "exact" })
      .eq("brokerage_id", auth.brokerageId)
      .eq("contact_id", input.contactId)
      .eq("is_active", true)
    if (alertsMoveErr) refusals.push(`property alerts: ${alertsMoveErr.message}`)
    result.alertsMoved = count ?? 0
  }

  // ── Audit (same lifecycle_events idiom as the bulk flow) — best-effort ──
  await sentinelWrite(svc, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      brokerageId: auth.brokerageId,
      entityType: "contact",
      entityId: input.contactId,
      event: "CONTACT_REASSIGNED",
      actorUserId: auth.actorUserId,
      metadata: {
        from_agent: fromAgentId,
        to_agent: input.toAgentId,
        by: auth.actorUserId,
        // Z11 manual override — audited with its reason (route-lead standard: a missing reason is logged as such).
        override_reason: (typeof input.reason === "string" && input.reason.trim()) ? input.reason.trim().slice(0, 500) : "no reason given",
        leads_moved: result.leadsMoved,
        deal_roles_moved: result.dealRolesMoved,
        open_tasks_moved: result.openTasksMoved,
        alerts_moved: result.alertsMoved,
      },
      createdAt: nowIso,
    }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "contact_reassigned_audit", reason: "audit echo of a reassignment already made (best-effort by design)" })

  // ── Tell the receiving agent (in-app notification, mirrors the bulk flow) ──
  if (targetUserId) {
    const contactName =
      [(contact as any).first_name, (contact as any).last_name].filter(Boolean).join(" ").trim() || "A contact"
    // Ledgered, not swallowed (lane 76C): the `.then(() => {}, () => {})` tail
    // hid a refused insert; sentinelWrite reads the error and records the loss.
    await sentinelWrite(svc, svc
      .from("notifications")
      .insert({
        user_id: targetUserId,
        brokerage_id: auth.brokerageId,
        type: "contact_reassigned",
        title: "A contact was reassigned to you",
        body: `${contactName} is now yours${result.dealRolesMoved > 0 ? ` — including ${result.dealRolesMoved} in-flight deal role(s), review those first` : ""}.`,
        entity_type: "contact",
        entity_id: input.contactId,
        priority: result.dealRolesMoved > 0 ? "high" : "medium",
        channel: "in_app",
        is_read: false,
      }), { table: "notifications", flow: "contact_reassignment_notify", brokerageId: auth.brokerageId, reason: "in-app notification — a lost row is a missed bell, never the reassignment it follows" })
  }

  // ── GAMIFICATION AWARD, PORTED ONTO THE SURVIVOR (§1 merge, wave 26) ───────
  // The ONE thing app/actions/agents.ts:assignAgentToContact did that this
  // action did not. That function is the never-surfaced duplicate of this one
  // (it only re-pointed contacts.agent_id and left every downstream row with the
  // previous agent); this action is strictly more complete on every other axis,
  // so the award moves HERE rather than the duplicate staying alive to carry it.
  //
  // The receiving agent is credited — `input.toAgentId` is an agents.id, which is
  // the id class awardPoints keys on (agents.id and users.id are DISJOINT).
  //
  // A REFUSED AWARD MUST NOT ROLL BACK THE REASSIGNMENT. The contact and all its
  // downstream work have already moved and are already audited above; points are
  // a motivational ledger, not the record of the move. So this is best-effort —
  // but it is LOGGED, never swallowed: a silently missing award is how a
  // gamification ledger drifts out of agreement with the events it scores.
  // Goes straight to the canonical awarder (the atomic award_agent_points RPC),
  // not through app/actions/agents.ts's module-private wrapper: that wrapper's
  // one extra job is proving the target agent is in the caller's tenant, and
  // this action already proved exactly that above ("Target agent not found in
  // this brokerage" / "Target agent is not active") before moving anything.
  // WAVE 157 (lane 157R.2, owner ruling D23 — "evidence-backed lifecycle awards governed by a deterministic, replay-safe rule"):
  // the award was the ADDITIVE awardAgentPoints, so moving one contact A → B → A → B paid B twice for the same client, and any
  // re-move farmed points. It is now ONCE per (receiving agent, contact) for life — awardAgentPointsOnce keyed on the contact
  // (public.award_agent_points_once, m968): the first time an agent receives a client earns; a re-move of the same client to the
  // same agent earns nothing new. A wrong award is reversed only through the authorized correction door (app/actions/gamification.ts
  // correctAgentPoints, `reversesAwardId`).
  try {
    const { awardAgentPointsOnce, POINT_VALUES } = await import("@/lib/gamification/award-points")
    const awarded = await awardAgentPointsOnce(svc, {
      agentId:       input.toAgentId,
      points:        POINT_VALUES.CONTACT_ASSIGNED,
      reason:        "CONTACT_ASSIGNED",
      referenceType: "contact",
      referenceId:   input.contactId,
      once:          { referenceId: input.contactId },
    })
    if (!awarded.ok) {
      console.error("[reassignContact] CONTACT_ASSIGNED points award refused — the contact DID move; only the award is missing:", awarded.error)
    } else if ("alreadyAwarded" in awarded) {
      // This agent already received this client once — the re-move is recorded above; it earns nothing new.
    } else {
      // Badges are threshold-awarded against the total the database now holds,
      // never against locally-recomputed arithmetic.
      try {
        const { checkAndAwardBadges } = await import("@/app/actions/gamification")
        await checkAndAwardBadges(input.toAgentId, awarded.newTotal)
      } catch (badgeError) {
        console.error(
          "[reassignContact] points landed but the badge check failed:",
          badgeError instanceof Error ? badgeError.message : badgeError,
        )
      }
    }
  } catch (awardError) {
    console.error(
      "[reassignContact] CONTACT_ASSIGNED points award failed — the contact DID move; only the award is missing:",
      awardError instanceof Error ? awardError.message : awardError,
    )
  }

  revalidatePath("/crm")
  revalidatePath(`/crm/contacts/${input.contactId}`)

  // The contact itself moved (checked above). A refused follow-on move used to
  // count as zero moved and report ok — the old agent kept the deal roles / tasks
  // / alerts while the UI said the handoff was complete.
  if (refusals.length > 0) {
    result.ok = false
    result.error = `Contact moved, but some of their work did not: ${refusals.join("; ")}`
    return result
  }
  result.ok = true
  return result
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// WHO HELPS ON THIS CONTACT — the transaction coordinator (contacts.tc_user_id) and the inside-sales seat (contacts.isa_user_id).
// WAVE 159 RESUME (lane 159A0, owner ruling OC-5; integrator — CLAUDE.md §1 rule 2, BUILD the missing half): contacts.tc_user_id
// had five readers and NO writer — lib/auth/agent-work-oversight.ts resolveAssignedWork, lib/kernel/approval-authority.ts,
// lib/kernel/compliance/representation-gate.ts, lib/kernel/notification-engine.ts, app/actions/compliance/representation-review.ts
// — so "a coordinator reaches the contacts ASSIGNED to it" could never become true for a contact. This is the ONE assignment door,
// beside the agent assignment it extends (reassignContactAction above).
//   · WHO MAY: the contact's own agent (assertAgentOwnsContact — keyed on the session's users.id), or a brokerage admin whose reach
//     covers the contact's agent (assertOverseesAgentWork: the owner of record tenant-wide, an office broker for their offices, a
//     team lead for their teams). Never a coordinator or ISA (they work what they are given; they do not hand it out), never the
//     compliance officer (reads every contact, changes none), never a tenant from the request: the SESSION's.
//   · WHOM: a seat of the SAME brokerage — a users.id, never an agents.id (the two are disjoint) — whose seat is a coordinator
//     (tc_user_id) or a human ISA (isa_user_id), by the one spelling (agent-work-oversight.ts assignedSeatOf).
//   · HOW: one counted update (a zero-row update is a refusal, said), under withActionLedger (who, why, which rule admitted them,
//     from → to). The ISA column is OWNER SQL m1350: until it is applied PostgREST refuses the whole write (PGRST204) and this door
//     says so in words; the read reports `isaRecorded: false` so the picker never shows an inert ISA choice.
// Omit `set` to READ the current helpers and the choices (the same gate); give `set` to assign (a users.id) or clear (null).
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export interface ContactHelperChoice {
  userId: string
  name: string
}

export interface ContactHelpersResult {
  ok: boolean
  error?: string
  /** users.id of the assigned coordinator / ISA (null = nobody). */
  coordinatorUserId: string | null
  isaUserId: string | null
  /** false until OWNER SQL m1350 adds contacts.isa_user_id — the ISA choice is not offered while it is false. */
  isaRecorded: boolean
  coordinators: ContactHelperChoice[]
  isas: ContactHelperChoice[]
  /** set only: whether the row changed (false = it already said that). */
  changed?: boolean
}

const ISA_NOT_RECORDED = "ISA assignment is not recorded yet in this workspace — owner action pending."
/** PostgREST's "no such column" (a write: PGRST204, the whole row refused) / Postgres's (a read: 42703). */
const isAbsentColumn = (e: { code?: string | null } | null | undefined) => !!e && (e.code === "PGRST204" || e.code === "42703")

export async function contactHelperAssignmentAction(input: {
  contactId: string
  set?: { seat: "tc" | "isa"; assigneeUserId: string | null }
}): Promise<ContactHelpersResult> {
  const none: ContactHelpersResult = { ok: false, coordinatorUserId: null, isaUserId: null, isaRecorded: false, coordinators: [], isas: [] }
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.userId || !ctx.brokerageId) return { ...none, error: "Not authenticated" }
  const B = ctx.brokerageId
  const actorSeat = String(ctx.userType ?? "").trim().toLowerCase()
  if (assignedSeatOf(actorSeat)) {
    return { ...none, error: "A coordinator or ISA works the contacts assigned to them — the contact's agent or a broker assigns them." }
  }
  if (actorSeat === "compliance_officer") return { ...none, error: "The compliance officer reads every contact but assigns no one to it." }
  if (input?.set && ctx.isImpersonating && ctx.impersonationMode !== "full") return { ...none, error: "A read-only impersonation changes nothing." }
  const contactId = typeof input?.contactId === "string" ? input.contactId.trim() : ""
  if (!contactId) return { ...none, error: "Choose a contact." }

  const svc: Svc = createServiceClient()
  const { data: c, error: cErr } = await svc.from("contacts").select("id, agent_id, tc_user_id").eq("id", contactId).eq("brokerage_id", B).maybeSingle()
  if (cErr) return { ...none, error: "The contact could not be read — nothing was changed." }
  if (!c) return { ...none, error: "Contact not found in your brokerage." }
  const contact = c as { id: string; agent_id: string | null; tc_user_id: string | null }

  // WHO MAY — the contact's own agent, else a brokerage admin whose reach covers the contact's agent. Fail closed.
  let admittedBy: string
  const own = await assertAgentOwnsContact(svc as never, { userId: ctx.userId, brokerageId: B }, contactId)
  if (own.ok) admittedBy = "the contact's own agent"
  else if (own.unreadable) return { ...none, error: own.error }
  else {
    const reach = await assertOverseesAgentWork(svc as never, { userId: ctx.userId, brokerageId: B, userType: actorSeat }, { agentId: contact.agent_id }, "contact")
    if (!reach.ok) return { ...none, error: reach.error }
    admittedBy = reach.basis
  }

  // THE ISA COLUMN — one isolated read (m1350 is owner-held): absent → isaRecorded false; any other refusal refuses (fail closed).
  const probe = await svc.from("contacts").select("isa_user_id").eq("id", contactId).eq("brokerage_id", B).maybeSingle()
  if (probe.error && !isAbsentColumn(probe.error)) return { ...none, error: "The contact's ISA could not be read — nothing was changed." }
  const isaRecorded = !probe.error
  const isaUserId = isaRecorded ? ((probe.data as { isa_user_id?: string | null } | null)?.isa_user_id ?? null) : null

  if (!input.set) {
    const { data: seats, error: sErr } = await svc
      .from("users")
      .select("id, user_type, first_name, last_name, email")
      .eq("brokerage_id", B)
      .is("deleted_at", null)
      .limit(1000)
    if (sErr) return { ...none, error: "Your brokerage's coordinators could not be read." }
    const rows = (seats ?? []) as Array<{ id: string; user_type: string | null; first_name: string | null; last_name: string | null; email: string | null }>
    const choice = (u: (typeof rows)[number]): ContactHelperChoice => ({ userId: u.id, name: [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || u.email || "Unnamed seat" })
    return {
      ok: true, coordinatorUserId: contact.tc_user_id ?? null, isaUserId, isaRecorded,
      coordinators: rows.filter((u) => assignedSeatOf(u.user_type) === "tc").map(choice),
      isas: isaRecorded ? rows.filter((u) => assignedSeatOf(u.user_type) === "isa").map(choice) : [],
    }
  }

  const want = input.set.seat === "tc" || input.set.seat === "isa" ? input.set.seat : null
  if (!want) return { ...none, error: "Choose a transaction coordinator or an inside sales (ISA) seat." }
  const raw = input.set.assigneeUserId
  const to = raw === null ? null : typeof raw === "string" && raw.trim() ? raw.trim() : undefined
  if (to === undefined) return { ...none, error: "Choose a person, or clear the assignment." }
  if (to) {
    // A users.id of THIS brokerage whose seat is the one being assigned. An agents.id is not a users.id and is not found here.
    const { data: u, error: uErr } = await svc.from("users").select("id, user_type").eq("id", to).eq("brokerage_id", B).is("deleted_at", null).maybeSingle()
    if (uErr) return { ...none, error: "That person could not be read — nothing was changed." }
    if (!u) return { ...none, error: "That person is not a seat in your brokerage." }
    if (assignedSeatOf((u as { user_type: string | null }).user_type) !== want) {
      return { ...none, error: want === "tc" ? "That person is not a transaction coordinator." : "That person is not an inside sales (ISA) seat." }
    }
  }
  const col = want === "tc" ? "tc_user_id" : "isa_user_id"
  const from = want === "tc" ? contact.tc_user_id ?? null : isaUserId
  const label = want === "tc" ? "transaction coordinator" : "inside sales (ISA)"
  const after = (changed: boolean): ContactHelpersResult => ({
    ok: true, changed, coordinatorUserId: want === "tc" ? to : contact.tc_user_id ?? null, isaUserId: want === "isa" ? to : isaUserId,
    isaRecorded: want === "isa" ? true : isaRecorded, coordinators: [], isas: [],
  })
  // Already so → nothing to write, said. (The ISA column unrecorded: the write below is attempted and its refusal relayed.)
  if ((want === "tc" || isaRecorded) && from === to) return after(false)

  const nowIso = new Date().toISOString()
  const { withActionLedger, doorTrust } = await import("@/lib/kernel/action-ledger")
  const done = await withActionLedger(
    {
      brokerageId: B, action: `contact.assignment.${want === "tc" ? "coordinator" : "isa"}`,
      actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null }, ...doorTrust("authenticated_session"),
      subject: { type: "contact", id: contactId }, reasonCode: "HUMAN_REQUESTED", riskClass: "LOW_RISK_WRITE", systemSource: "contact_header_helpers",
      reasonDetail: `${to ? "assigned" : "cleared"} the contact's ${label} — admitted as ${admittedBy}`,
      approvalBasis: admittedBy, cycle: `contact_assignment:${contactId}:${col}:${nowIso}`,
      detail: { column: col, from, to, admitted_by: admittedBy },
    },
    async () => {
      // Each column is named literally in its own patch, so the write is attributable to this export (the m1350 pending-use register).
      const { data, error } = await svc
        .from("contacts")
        .update(want === "tc" ? { tc_user_id: to, updated_at: nowIso } : { isa_user_id: to, updated_at: nowIso })
        .eq("id", contactId)
        .eq("brokerage_id", B)
        .select("id")
      if (error) return { n: 0, error: want === "isa" && isAbsentColumn(error) ? ISA_NOT_RECORDED : `The assignment was refused: ${error.message}` }
      return { n: Array.isArray(data) ? data.length : 0, error: null as string | null }
    },
    {
      settle: (r) => r.n === 1
        ? { status: "executed", outcome: to ? "contact_helper_assigned" : "contact_helper_cleared" }
        : { status: "failed", outcome: r.error === ISA_NOT_RECORDED ? "isa_column_not_recorded" : "assignment_matched_nothing", error: r.error ?? "0 rows matched" },
      replay: (claim) => ({ n: 0, error: claim.kind === "refused" ? `The assignment could not be recorded on the action ledger (${claim.error}) — nothing was changed.` : "This assignment was already made." }),
    },
    { client: svc as never },
  )
  if (done.n !== 1) return { ...none, error: done.error ?? "That contact was not found in your brokerage — nothing was changed." }
  revalidatePath(`/crm/contacts/${contactId}`)
  return after(true)
}
