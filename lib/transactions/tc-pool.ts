// lib/transactions/tc-pool.ts
// ─────────────────────────────────────────────────────────────────────────────
// WHO COORDINATES A DEAL — the ONE writer of a transaction-coordinator assignment, the ONE gate on who may make one, and the
// tenant's TC POOL policy (wave 159 round Y, lane Y5, gate G159-N12; manager: deal_coordinator).
//
// OWNER (addendum 2026-12-09 §2C): "TC pool policy (weighted round-robin, explicit roster, transaction type, workload,
// admin-defined half-office split; manual reassign, holidays, capacity, fallback — never infer 'half' from surnames)". And OC-5:
// "transaction coordinators and human isas have access to the contacts, listings and deals they are assigned to."
//
// WHAT WAS WRONG (read at 697aa7fc0, the red-at-base tree):
//   · TWO WRITERS of one assignment. app/actions/multi-persona.ts assignTransactionCoordinator (the deal page's "Assign TC"
//     panel) wrote transactions.coordinator_id AND the junction; app/dashboard/settings/team/tc/tc-actions.ts
//     assignTransactionToCoordinator wrote only the junction, counted capacity over EVERY junction row of every tenant and every
//     closed deal, and read its duplicate check with `.single()` and no error. Two definitions of "assigned" and of "full".
//   · NO SEAT GATE on the deal-page writer. requireCaller() only — any signed-in seat of the tenant could hand any deal to any
//     coordinator, so a coordinator (Jake) could take another coordinator's (Gerald's) unassigned deal by naming himself, which
//     is exactly G159-N12's negative. The panel itself offered the button to `tc` seats.
//   · Its writes ran on the SESSION client, and public.transactions has NO broker/admin UPDATE policy (LR18): an admin's
//     `update coordinator_id` matched zero rows and nobody counted them.
//   · No pool. Every deal waited for a person to pick a coordinator by hand, with no roster, no turns, no holidays.
//
// WHAT IS TRUE NOW:
//   · authorizeTcAssigner — the assignment seat gate. The tenant admin roster (isAdminOrBroker), then the ONE list-scope
//     primitive (lib/auth/agent-work-oversight.ts resolveAgentWorkListScope): a WRITABLE tenant / office / team scope assigns,
//     and only on a deal one of whose agents is in that scope (dealInAssignerReach). A coordinator is kind "assigned" — it works
//     its own deals and assigns nobody's; the compliance officer's tenant-wide scope is read-only. No second seat gate.
//   · writeCoordinatorAssignment — THE writer (the deal page and Settings → Team → TC both call it, gated first, on the service
//     client): tenant-pinned reads with every error read, an inactive or foreign coordinator refused, capacity counted over the
//     coordinator's LIVE deals only, the column update COUNTED, other coordinators demoted (never deleted), the junction upserted.
//   · The pool policy — brokerage_settings.settings.tc_assignment_pools (a registered, VERSIONED tenant policy key,
//     lib/kernel/tenant-policy.ts), keyed "tenant" or by office (locations.id). Four methods, each deterministic:
//       agent_roster          each coordinator works an admin-chosen list of agents — the "half an office" split is THIS list,
//                             typed by an admin; nothing here ever reads a person's name, so it cannot be derived from surnames;
//       weighted_round_robin  the member furthest behind its weighted share takes the next deal (ties: the list order);
//       transaction_type      the members who take the deal's side (buyer / seller / dual), lightest live load first;
//       workload              the lightest live load first.
//     Every method skips a member who is inactive, on leave that day (admin-entered date ranges) or at max_active_deals, then
//     tries the pool's fallback coordinator, then HOLDS the deal and tells the accountable people (the office's broker through
//     lib/notifications/brokerage-admins.ts) — never a guess.
//   · applyTcAssignmentPools — the sweep. Run by an admin ("Apply pools now", the actor is that person). It also takes a SCHEDULE
//     actor (recorded as the deal_coordinator manager, assigned_by null — a schedule is never recorded as a person), but NO cron
//     calls it yet: wiring one is a cron-route change this lane does not own (report 159Y5, CROSS-LANE). Each assignment is one
//     agent_action_ledger receipt naming the policy key it ran under; a held deal is one deduplicated notice.
//
// Every read is tenant-pinned; a refused read refuses (CLAUDE.md §3, §4). Nothing here takes a tenant from a caller's body.

import type { SupabaseClient } from "@supabase/supabase-js"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { isTransactionLive } from "@/lib/enrichment/deal-vocabulary"

type Svc = SupabaseClient<any, any, any>

/** The LIVE transaction_assignments rows (ended ones dropped) — lib/auth/agent-work-oversight.ts readLiveAssignmentRows, imported
 *  lazily like this module's other kernel seams so the pure pool logic stays loadable on its own. */
async function liveAssignmentRows(svc: Svc, brokerageId: string, by: { transactionIds: string[] } | { coordinatorIds: string[] }) {
  const { readLiveAssignmentRows } = await import("@/lib/auth/agent-work-oversight")
  return readLiveAssignmentRows(svc as never, brokerageId, by)
}

/** The registered tenant policy key (lib/kernel/tenant-policy.ts TENANT_POLICY_SETTINGS_KEYS). */
export const TC_POOL_POLICY_KEY = "tc_assignment_pools"
/** The pool every office without its own pool uses. Any other key is an office (locations.id). */
export const TC_POOL_TENANT_SCOPE = "tenant"

export const TC_POOL_METHODS = ["agent_roster", "weighted_round_robin", "transaction_type", "workload"] as const
export type TcPoolMethod = (typeof TC_POOL_METHODS)[number]
export const TC_POOL_METHOD_LABELS: Record<TcPoolMethod, string> = {
  agent_roster: "Each coordinator works the agents an admin lists for them",
  weighted_round_robin: "Take turns (weighted)",
  transaction_type: "By side of the deal",
  workload: "Lightest workload first",
}

/** transactions.deal_type's CHECK vocabulary (scripts/check-vocabularies.ts). */
export const TC_DEAL_TYPES = ["buyer", "seller", "dual"] as const
export type TcDealType = (typeof TC_DEAL_TYPES)[number]
export const TC_DEAL_TYPE_LABELS: Record<TcDealType, string> = { buyer: "buyer-side", seller: "seller-side", dual: "dual-agency" }

export interface TcLeave { from: string; to: string }
export interface TcPoolMember {
  /** transaction_coordinators.id — never a users.id. */
  coordinatorId: string
  /** 1–100: the member's share of weighted turns. */
  weight: number
  /** agents.id — the admin-defined roster (agent_roster). An agent sits on at most one member's roster in a pool. */
  agentIds: string[]
  /** The sides this member takes (transaction_type). */
  dealTypes: TcDealType[]
  /** Admin-entered leave, inclusive date ranges (YYYY-MM-DD). */
  unavailable: TcLeave[]
}
export interface TcPool { method: TcPoolMethod; members: TcPoolMember[]; fallbackCoordinatorId: string | null }
export interface TcPoolPolicy { pools: Record<string, TcPool> }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY = /^\d{4}-\d{2}-\d{2}$/
const isDay = (s: unknown): s is string => typeof s === "string" && DAY.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s
const MAX_MEMBERS = 50
const MAX_LEAVES = 50

/** PURE — one pool, validated. Refuses (never repairs) a malformed value: a pool that is half-read must not route deals. */
export function parseTcPool(raw: unknown): { ok: true; pool: TcPool } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "The pool setting is not a pool." }
  const r = raw as Record<string, unknown>
  const method = r.method
  if (typeof method !== "string" || !(TC_POOL_METHODS as readonly string[]).includes(method)) return { ok: false, error: "Choose how the pool assigns deals." }
  if (!Array.isArray(r.members) || r.members.length === 0) return { ok: false, error: "Add at least one coordinator to the pool." }
  if (r.members.length > MAX_MEMBERS) return { ok: false, error: `A pool holds at most ${MAX_MEMBERS} coordinators.` }
  const members: TcPoolMember[] = []
  const seenCoordinators = new Set<string>()
  const rosterOwner = new Map<string, number>()
  for (const [i, m] of r.members.entries()) {
    const n = i + 1
    if (!m || typeof m !== "object") return { ok: false, error: `Coordinator ${n} is not filled in.` }
    const mm = m as Record<string, unknown>
    const coordinatorId = typeof mm.coordinatorId === "string" ? mm.coordinatorId.trim() : ""
    if (!UUID.test(coordinatorId)) return { ok: false, error: `Coordinator ${n} is not one of your coordinators.` }
    if (seenCoordinators.has(coordinatorId)) return { ok: false, error: `Coordinator ${n} is listed twice.` }
    seenCoordinators.add(coordinatorId)
    const weight = mm.weight === undefined || mm.weight === null ? 1 : Number(mm.weight)
    if (!Number.isInteger(weight) || weight < 1 || weight > 100) return { ok: false, error: `Coordinator ${n}'s weight must be a whole number from 1 to 100.` }
    const agentIds = Array.isArray(mm.agentIds) ? mm.agentIds.map((a) => (typeof a === "string" ? a.trim() : "")) : []
    if (agentIds.some((a) => !UUID.test(a))) return { ok: false, error: `Coordinator ${n}'s agent list names someone who is not an agent.` }
    for (const a of agentIds) {
      const other = rosterOwner.get(a)
      if (other !== undefined && other !== i) return { ok: false, error: `An agent is on both coordinator ${other + 1}'s and coordinator ${n}'s list — an agent's deals go to one coordinator.` }
      rosterOwner.set(a, i)
    }
    const dealTypes = Array.isArray(mm.dealTypes) ? mm.dealTypes.map(String) : []
    if (dealTypes.some((t) => !(TC_DEAL_TYPES as readonly string[]).includes(t))) return { ok: false, error: `Coordinator ${n} names a side of the deal that does not exist.` }
    const leaves = Array.isArray(mm.unavailable) ? mm.unavailable : []
    if (leaves.length > MAX_LEAVES) return { ok: false, error: `Coordinator ${n} has more than ${MAX_LEAVES} leave periods.` }
    const unavailable: TcLeave[] = []
    for (const l of leaves) {
      const from = (l as Record<string, unknown> | null)?.from, to = (l as Record<string, unknown> | null)?.to
      if (!isDay(from) || !isDay(to)) return { ok: false, error: `Coordinator ${n}'s leave dates must be real dates.` }
      if (from > to) return { ok: false, error: `Coordinator ${n}'s leave ends before it starts.` }
      unavailable.push({ from, to })
    }
    members.push({ coordinatorId, weight, agentIds: [...new Set(agentIds)], dealTypes: [...new Set(dealTypes)] as TcDealType[], unavailable })
  }
  if (method === "agent_roster" && members.some((m) => m.agentIds.length === 0)) return { ok: false, error: "Every coordinator in a roster pool needs at least one agent." }
  if (method === "transaction_type" && members.some((m) => m.dealTypes.length === 0)) return { ok: false, error: "Every coordinator in a by-side pool needs at least one side of the deal." }
  const fb = r.fallbackCoordinatorId
  const fallbackCoordinatorId = typeof fb === "string" && fb.trim() ? fb.trim() : null
  if (fallbackCoordinatorId && !UUID.test(fallbackCoordinatorId)) return { ok: false, error: "The fallback coordinator is not one of your coordinators." }
  return { ok: true, pool: { method: method as TcPoolMethod, members, fallbackCoordinatorId } }
}

/** PURE — the stored policy. A pool that does not parse is reported in `invalid` and routes nothing (its deals hold, said). */
export function parseTcPoolPolicy(raw: unknown): { policy: TcPoolPolicy; invalid: Array<{ scope: string; error: string }> } {
  const pools: Record<string, TcPool> = {}
  const invalid: Array<{ scope: string; error: string }> = []
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>).pools : null
  if (src && typeof src === "object" && !Array.isArray(src)) {
    for (const [scope, value] of Object.entries(src as Record<string, unknown>)) {
      if (scope !== TC_POOL_TENANT_SCOPE && !UUID.test(scope)) { invalid.push({ scope, error: "not an office of this brokerage" }); continue }
      const p = parseTcPool(value)
      if (p.ok) pools[scope] = p.pool
      else invalid.push({ scope, error: p.error })
    }
  }
  return { policy: { pools }, invalid }
}

/** The pool for a deal's office: the office's own, else the tenant's. */
function poolForOffice(policy: TcPoolPolicy, officeId: string | null): { scope: string; pool: TcPool } | null {
  if (officeId && policy.pools[officeId]) return { scope: officeId, pool: policy.pools[officeId] }
  const t = policy.pools[TC_POOL_TENANT_SCOPE]
  return t ? { scope: TC_POOL_TENANT_SCOPE, pool: t } : null
}

// ─── THE DECISION (pure) ──────────────────────────────────────────────────────

export interface TcCoordinatorFacts {
  active: boolean
  /** transaction_coordinators.max_active_deals (null: no cap). */
  maxActiveDeals: number | null
  /** LIVE deals this coordinator is on (the deal's coordinator_id or a junction row). */
  activeLoad: number
  /** Every deal this coordinator has been on (the weighted turns' count). */
  assignedTotal: number
}
export type TcSkipReason = "not_on_record" | "inactive" | "on_leave" | "at_capacity"
export type TcAssignBasis = "agent_roster" | "deal_type" | "workload" | "weighted_turn" | "fallback"
export type TcHoldReason = "no_pool" | "deal_has_no_agent" | "agent_on_no_roster" | "no_member_takes_this_side" | "no_eligible_member"
export type TcDecision =
  | { kind: "assign"; coordinatorId: string; basis: TcAssignBasis; skipped: Array<{ coordinatorId: string; why: TcSkipReason }> }
  | { kind: "hold"; why: TcHoldReason; skipped: Array<{ coordinatorId: string; why: TcSkipReason }> }

const onLeave = (m: TcPoolMember | undefined, onDate: string) => !!m && m.unavailable.some((l) => l.from <= onDate && onDate <= l.to)

/**
 * PURE — which coordinator takes ONE deal under ONE pool. Inputs are ids, a side and counts: no person's name, contact detail or
 * protected trait reaches it, so no split can be derived from anything but the admin's own lists. Deterministic: the same facts
 * always give the same coordinator (ties break by the pool's list order).
 * @proofSeam scripts/wave159-y5-guard.ts asserts the pure pool decision (roster, deal type, workload, weighted turn, fallback) directly; applyTcAssignmentPools is its only product caller.
 */
export function decideTcAssignment(input: {
  pool: TcPool | null
  /** agents.id on the deal, the deal's own agent first (lib/transactions/role-guard.ts agentsOnDeal order). */
  dealAgentIds: string[]
  dealType: string | null
  facts: Record<string, TcCoordinatorFacts>
  /** YYYY-MM-DD — the day being decided (leave is judged on it). */
  onDate: string
}): TcDecision {
  const { pool, facts, onDate } = input
  const skipped: Array<{ coordinatorId: string; why: TcSkipReason }> = []
  if (!pool) return { kind: "hold", why: "no_pool", skipped }
  const memberOf = new Map(pool.members.map((m) => [m.coordinatorId, m]))
  const skip = (id: string): TcSkipReason | null => {
    const f = facts[id]
    if (!f) return "not_on_record"
    if (!f.active) return "inactive"
    if (onLeave(memberOf.get(id), onDate)) return "on_leave"
    if (f.maxActiveDeals !== null && f.activeLoad >= f.maxActiveDeals) return "at_capacity"
    return null
  }
  const eligible = (ids: string[]) => ids.filter((id) => { const why = skip(id); if (why) skipped.push({ coordinatorId: id, why }); return !why })
  const fallback = (why: TcHoldReason): TcDecision => {
    const fb = pool.fallbackCoordinatorId
    if (fb && !skipped.some((s) => s.coordinatorId === fb)) {
      const fbWhy = skip(fb)
      if (!fbWhy) return { kind: "assign", coordinatorId: fb, basis: "fallback", skipped }
      skipped.push({ coordinatorId: fb, why: fbWhy })
    }
    return { kind: "hold", why, skipped }
  }
  const order = pool.members.map((m) => m.coordinatorId)
  const lightest = (ids: string[]) => [...ids].sort((a, b) => facts[a].activeLoad - facts[b].activeLoad || order.indexOf(a) - order.indexOf(b))[0]

  if (pool.method === "agent_roster") {
    if (input.dealAgentIds.length === 0) return fallback("deal_has_no_agent")
    let owner: TcPoolMember | undefined
    for (const a of input.dealAgentIds) { owner = pool.members.find((m) => m.agentIds.includes(a)); if (owner) break }
    if (!owner) return fallback("agent_on_no_roster")
    return eligible([owner.coordinatorId]).length ? { kind: "assign", coordinatorId: owner.coordinatorId, basis: "agent_roster", skipped } : fallback("no_eligible_member")
  }
  if (pool.method === "transaction_type") {
    const side = String(input.dealType ?? "")
    const takers = pool.members.filter((m) => (m.dealTypes as string[]).includes(side)).map((m) => m.coordinatorId)
    if (takers.length === 0) return fallback("no_member_takes_this_side")
    const ok = eligible(takers)
    return ok.length ? { kind: "assign", coordinatorId: lightest(ok), basis: "deal_type", skipped } : fallback("no_eligible_member")
  }
  const ok = eligible(order)
  if (ok.length === 0) return fallback("no_eligible_member")
  if (pool.method === "workload") return { kind: "assign", coordinatorId: lightest(ok), basis: "workload", skipped }
  const weightOf = new Map(pool.members.map((m) => [m.coordinatorId, m.weight]))
  const turn = [...ok].sort((a, b) => facts[a].assignedTotal / weightOf.get(a)! - facts[b].assignedTotal / weightOf.get(b)! || order.indexOf(a) - order.indexOf(b))[0]
  return { kind: "assign", coordinatorId: turn, basis: "weighted_turn", skipped }
}

const SKIP_WORDS: Record<TcSkipReason, string> = { not_on_record: "is no longer on the coordinator list", inactive: "is inactive", on_leave: "is on leave that day", at_capacity: "is at their deal limit" }
const HOLD_WORDS: Record<TcHoldReason, string> = {
  no_pool: "No coordinator pool is set up for this office.",
  deal_has_no_agent: "The deal names no agent, and the pool assigns by each coordinator's agents.",
  agent_on_no_roster: "The deal's agent is on no coordinator's list in this pool.",
  no_member_takes_this_side: "No coordinator in this pool takes this side of the deal.",
  no_eligible_member: "Every coordinator who could take it is unavailable.",
}

/** Plain English for a person (no ids): what the pool decided and why. `nameOf` names a coordinator row. */
function describeTcDecision(d: TcDecision, nameOf: (coordinatorId: string) => string, dealType?: string | null): string {
  const unavailable = d.skipped.map((s) => `${nameOf(s.coordinatorId)} ${SKIP_WORDS[s.why]}`)
  const tail = unavailable.length ? ` (${unavailable.join("; ")})` : ""
  if (d.kind === "hold") return `${HOLD_WORDS[d.why]}${tail} The deal waits for a person to assign a coordinator.`
  const who = nameOf(d.coordinatorId)
  const side = dealType && (TC_DEAL_TYPES as readonly string[]).includes(dealType) ? TC_DEAL_TYPE_LABELS[dealType as TcDealType] : "this side of the"
  switch (d.basis) {
    case "agent_roster": return `${who} coordinates this agent's deals on the admin's list${tail}.`
    case "deal_type": return `${who} takes ${side} deals and had the lightest live workload of those who do${tail}.`
    case "workload": return `${who} had the lightest live workload${tail}.`
    case "weighted_turn": return `It was ${who}'s turn (weighted turns)${tail}.`
    case "fallback": return `The pool's usual coordinator could not take it${tail}, so ${who}, the pool's fallback coordinator, takes it.`
  }
}

/** A manual reassignment's reason, as recorded: trimmed, bounded, and never blank (the route-lead standard: "no reason given"). */
export function overrideReason(reason: unknown): string {
  const r = typeof reason === "string" ? reason.replace(/\s+/g, " ").trim().slice(0, 500) : ""
  return r || "no reason given"
}

// ─── THE SEAT GATE ────────────────────────────────────────────────────────────

export type TcAssignerScope = import("@/lib/auth/agent-work-oversight").AgentWorkListScope

/**
 * May this SESSION seat assign coordinators — and over which deals? The tenant admin roster first (isAdminOrBroker,
 * TENANT_ADMIN_USER_TYPES), then the ONE list-scope primitive: a writable tenant / offices / teams scope. Refused: a coordinator
 * (kind "assigned" — it works its own deals, it does not hand them out), an agent, the compliance officer (read-only scope), a
 * seat of another tenant, and any seat whose scope could not be read.
 */
export async function authorizeTcAssigner(
  svc: Svc,
  seat: { userId: string; brokerageId: string; userType: string | null | undefined },
): Promise<{ ok: true; scope: TcAssignerScope } | { ok: false; error: string }> {
  if (!seat.userId || !seat.brokerageId) return { ok: false, error: "Your seat could not be confirmed." }
  if (!isAdminOrBroker({ user_type: seat.userType ?? null })) return { ok: false, error: "Only your brokerage's admins assign transaction coordinators." }
  const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  const r = await resolveAgentWorkListScope(svc as never, { userId: seat.userId, brokerageId: seat.brokerageId, userType: seat.userType ?? null })
  if (!r.ok) return { ok: false, error: r.error }
  if (!r.scope.canWrite || !(["tenant", "offices", "teams"] as string[]).includes(r.scope.kind)) {
    return { ok: false, error: "Your seat reviews deals but does not assign their coordinators." }
  }
  return { ok: true, scope: r.scope }
}

/** Is this deal inside the assigner's scope? Judged by the deal's agents (every side); a deal with no agent only tenant-wide. */
export async function dealInAssignerReach(scope: TcAssignerScope, deal: { agent_id?: string | null; buyer_agent_id?: string | null; seller_agent_id?: string | null }): Promise<boolean> {
  if (scope.kind === "tenant") return true
  const [{ agentsOnDeal }, { agentWorkInListScope }] = await Promise.all([import("@/lib/transactions/role-guard"), import("@/lib/auth/agent-work-oversight")])
  return agentsOnDeal(deal).some((agentId) => agentWorkInListScope(scope, { agentId }))
}

/** May this scope set the pool of `poolScope` ("tenant" or an office id)? */
export function poolScopeInReach(scope: TcAssignerScope, poolScope: string): boolean {
  if (scope.kind === "tenant") return true
  return poolScope !== TC_POOL_TENANT_SCOPE && scope.locationIds.includes(poolScope)
}

// ─── THE WRITER ───────────────────────────────────────────────────────────────

export type CoordinatorWrite =
  | { ok: true; alreadyPrimary: boolean; previousCoordinatorId: string | null; endedCoordinatorIds: string[]; keptHelperIds: string[] }
  | { ok: false; code: "read_refused" | "deal_not_found" | "coordinator_not_found" | "coordinator_inactive" | "at_capacity" | "write_refused" | "zero_rows" | "helper_needs_migration"; error: string }

/**
 * THE ONE WRITER of "this coordinator coordinates this deal". The caller has ALREADY gated the seat (authorizeTcAssigner +
 * dealInAssignerReach) or is the pool sweep acting under the tenant's saved policy; `svc` is the service client, so every
 * statement carries the tenant predicate itself. `assignedByUserId` is the PERSON who asked (users.id) — null when a schedule
 * acted, never a stand-in person.
 *
 * REASSIGNMENT ENDS ACCESS (wave 159 round Y follow-up, owner ruling §2C: assigned ISA and TC see only what is actually assigned):
 * the previous primary coordinator's transaction_assignments row is ENDED (ended_at / ended_by, never deleted) and
 * lib/auth/deal-work-ownership.ts no longer admits them — unless the admin names them a helper (`keepPreviousAsHelper`, recorded
 * by the caller on the same receipt), in which case the row stays live as a non-primary helper. Helpers already on the deal are
 * untouched. A helper needs the ended_at column (m1415, owner-held): without it the request is REFUSED, never quietly ended.
 */
export async function writeCoordinatorAssignment(
  svc: Svc,
  input: { brokerageId: string; transactionId: string; coordinatorId: string; assignedByUserId: string | null; enforceCapacity: boolean; keepPreviousAsHelper?: boolean },
): Promise<CoordinatorWrite> {
  const { brokerageId, transactionId, coordinatorId } = input
  const { data: deal, error: dealError } = await svc
    .from("transactions").select("id, coordinator_id").eq("id", transactionId).eq("brokerage_id", brokerageId).maybeSingle()
  if (dealError) return { ok: false, code: "read_refused", error: `The transaction could not be read: ${dealError.message}` }
  if (!deal) return { ok: false, code: "deal_not_found", error: "Transaction not found" }
  const { data: coordinator, error: coordError } = await svc
    .from("transaction_coordinators").select("id, is_active, max_active_deals").eq("id", coordinatorId).eq("brokerage_id", brokerageId).maybeSingle()
  if (coordError) return { ok: false, code: "read_refused", error: `The coordinator could not be read: ${coordError.message}` }
  if (!coordinator) return { ok: false, code: "coordinator_not_found", error: "Coordinator not found in your brokerage" }
  const c = coordinator as { id: string; is_active: boolean | null; max_active_deals: number | null }
  if (c.is_active === false) return { ok: false, code: "coordinator_inactive", error: "Coordinator is inactive" }
  const live = await liveAssignmentRows(svc, brokerageId, { transactionIds: [transactionId] })
  if (!live.ok) return { ok: false, code: "read_refused", error: `The deal's assignments could not be read: ${live.error}` }
  const previous = (deal as { coordinator_id: string | null }).coordinator_id ?? null
  const onDeal = live.rows
  // The coordinators who are PRIMARY on the deal and are not the one being assigned lose it (ended, or kept as a named helper).
  const outgoing = [...new Set(onDeal.filter((r) => r.is_primary === true && r.coordinator_id && r.coordinator_id !== coordinatorId).map((r) => r.coordinator_id as string))]
  // Wave 159 round Y review (C4): "already primary" is true only when no OTHER live primary remains. A retry after a refused
  // end-of-previous step used to return here and leave the previous coordinator's row live for good.
  if (previous === coordinatorId && outgoing.length === 0 && onDeal.some((r) => r.coordinator_id === coordinatorId && r.is_primary === true)) {
    return { ok: true, alreadyPrimary: true, previousCoordinatorId: previous, endedCoordinatorIds: [], keptHelperIds: [] }
  }
  const keep = input.keepPreviousAsHelper === true
  // The live read above already learned whether ended_at exists (tenant-pinned); no second, untenanted probe.
  if (keep && !live.endedAtColumn) {
    return { ok: false, code: "helper_needs_migration", error: "Keeping the previous coordinator as a helper needs the owner's m1415 (the assignment's ended_at column); until it is applied, reassigning ends their access." }
  }
  if (input.enforceCapacity && typeof c.max_active_deals === "number") {
    const load = await liveDealIdsOf(svc, brokerageId, [coordinatorId])
    if (!load.ok) return { ok: false, code: "read_refused", error: load.error }
    const others = (load.live.get(coordinatorId) ?? []).filter((id) => id !== transactionId)
    if (others.length >= c.max_active_deals) return { ok: false, code: "at_capacity", error: `Coordinator has reached maximum capacity of ${c.max_active_deals} deals` }
  }

  // Wave 159 round Y review (C4): THE ORDER OF THE THREE WRITES. It used to move transactions.coordinator_id first, then end the
  // old rows, then upsert the new row — a refusal in the middle left the column on the new coordinator with no live row for them
  // (or the old coordinator still live). Now the ADDITIVE steps go first and access is only taken away last: (1) the new
  // coordinator's live primary row, (2) the deal's coordinator_id, (3) the previous primaries ended. A refusal at (1) or (2)
  // changes nothing the old coordinator relied on; a refusal at (3) leaves the old row live but is REPORTED, and the retry is
  // not "already primary" (outgoing is non-empty) so it finishes the end.
  // A coordinator who was ended on this deal and is assigned again is live again (ended_at cleared); before m1415 there is none.
  // The packet-only columns stay in the statement's own text so scripts/packet-register.ts sees this registered pending use.
  const row = { transaction_id: transactionId, coordinator_id: coordinatorId, brokerage_id: brokerageId, assigned_by: input.assignedByUserId, is_primary: true }
  const { data: junction, error: junctionError } = await svc
    .from("transaction_assignments")
    .upsert({ ...row, ...(live.endedAtColumn ? { ended_at: null, ended_by: null } : {}) }, { onConflict: "transaction_id,coordinator_id" })
    .select("id")
  if (junctionError) return { ok: false, code: "write_refused", error: `The assignment was not recorded: ${junctionError.message}` }
  if (!Array.isArray(junction) || junction.length === 0) return { ok: false, code: "zero_rows", error: "The assignment wrote no row." }

  const { data: moved, error: txnError } = await svc
    .from("transactions")
    .update({ coordinator_id: coordinatorId })
    .eq("id", transactionId)
    .eq("brokerage_id", brokerageId)
    .select("id")
  if (txnError) return { ok: false, code: "write_refused", error: `The transaction was not changed: ${txnError.message}` }
  if (!Array.isArray(moved) || moved.length === 0) return { ok: false, code: "zero_rows", error: "The transaction changed no rows — nothing was assigned." }

  // One primary, many possible helpers. The coordinators who were PRIMARY on the deal lose it: ENDED (never deleted), or kept as a
  // named helper when the admin said so. Helpers already on the deal are untouched. Zero rows is the usual answer.
  const keptHelperIds: string[] = [], endedCoordinatorIds: string[] = []
  if (outgoing.length > 0) {
    const base = svc.from("transaction_assignments")
    if (keep) {
      const { error: keepError } = await base.update({ is_primary: false }).eq("transaction_id", transactionId).eq("brokerage_id", brokerageId).in("coordinator_id", outgoing).select("id")
      if (keepError) return { ok: false, code: "write_refused", error: `The previous coordinator could not be kept as a helper: ${keepError.message}` }
      keptHelperIds.push(...outgoing)
    } else {
      // Before m1415 there is no ended_at: demote alone — the live read treats a non-primary row as ended there (fail closed).
      const ended = await svc.from("transaction_assignments").update(live.endedAtColumn ? { is_primary: false, ended_at: new Date().toISOString(), ended_by: input.assignedByUserId } : { is_primary: false }).eq("transaction_id", transactionId).eq("brokerage_id", brokerageId).in("coordinator_id", outgoing).select("id")
      if (ended.error) return { ok: false, code: "write_refused", error: `The previous coordinator's assignment could not be ended: ${ended.error.message}` }
      endedCoordinatorIds.push(...outgoing)
    }
  }
  return { ok: true, alreadyPrimary: false, previousCoordinatorId: previous, endedCoordinatorIds, keptHelperIds }
}

/** Each coordinator's LIVE deals (the deal's coordinator_id or a junction row), tenant-pinned. */
async function liveDealIdsOf(svc: Svc, brokerageId: string, coordinatorIds: string[]): Promise<{ ok: true; live: Map<string, string[]>; total: Map<string, number>; all: Map<string, string[]> } | { ok: false; error: string }> {
  const live = new Map<string, string[]>(), total = new Map<string, number>(), all = new Map<string, string[]>()
  if (coordinatorIds.length === 0) return { ok: true, live, total, all }
  const [named, junction] = await Promise.all([
    svc.from("transactions").select("id, coordinator_id, status, stage").eq("brokerage_id", brokerageId).in("coordinator_id", coordinatorIds),
    // Wave 159 round Y review (C4): LIVE rows only — an ENDED assignment (ended_at set, or a demoted row before m1415) is not a deal
    // the coordinator holds, so it must not count against max_active_deals. readLiveAssignmentRows is the ONE read the access
    // readers use (lib/auth/agent-work-oversight.ts), so "live" has one spelling here too.
    liveAssignmentRows(svc, brokerageId, { coordinatorIds }),
  ])
  if (named.error) return { ok: false, error: `The coordinators' deals could not be read: ${named.error.message}` }
  if (!junction.ok) return { ok: false, error: `The coordinators' assignments could not be read: ${junction.error}` }
  const dealsOf = new Map<string, Set<string>>()
  const add = (c: string | null, d: string | null) => { if (!c || !d) return; const s = dealsOf.get(c) ?? new Set<string>(); s.add(d); dealsOf.set(c, s) }
  const stateOf = new Map<string, { status: string | null; stage: string | null }>()
  for (const t of (named.data ?? []) as Array<{ id: string; coordinator_id: string | null; status: string | null; stage: string | null }>) { add(t.coordinator_id, t.id); stateOf.set(t.id, t) }
  for (const a of junction.rows) add(a.coordinator_id, a.transaction_id)
  const unknown = [...new Set([...dealsOf.values()].flatMap((s) => [...s]))].filter((d) => !stateOf.has(d))
  for (let i = 0; i < unknown.length; i += 200) {
    const { data, error } = await svc.from("transactions").select("id, status, stage").eq("brokerage_id", brokerageId).in("id", unknown.slice(i, i + 200))
    if (error) return { ok: false, error: `The coordinators' deals could not be read: ${error.message}` }
    for (const t of (data ?? []) as Array<{ id: string; status: string | null; stage: string | null }>) stateOf.set(t.id, t)
  }
  for (const [c, deals] of dealsOf) {
    total.set(c, deals.size)
    all.set(c, [...deals])
    live.set(c, [...deals].filter((d) => { const s = stateOf.get(d); return !!s && isTransactionLive(s) }))
  }
  return { ok: true, live, total, all }
}

// ─── WAVE 159 ROUND Y REVIEW (C3): CHANGING OR REMOVING A COORDINATOR / AN ASSIGNMENT, WITHIN THE ACTOR'S REACH ───────────────
// tc-actions update / delete / unassign used to gate on the admin roster alone, so a team lead or an office broker could change
// any coordinator or end any deal's assignment tenant-wide; unassign hard-DELETED the junction row and left
// transactions.coordinator_id set (the coordinator kept access through the column); delete left coordinator_id dangling.

export type CoordinatorChange = { ok: true } | { ok: false; code: "read_refused" | "not_found" | "out_of_reach" | "holds_live_deals" | "write_refused" | "zero_rows"; error: string }

/**
 * May this scope change the coordinator row itself (name, limit, active flag, removal)? A coordinator is a tenant-level roster
 * row: a tenant-wide scope may; an office/team scope only when the coordinator holds at least one deal and EVERY deal it holds is
 * inside that scope (a coordinator holding nothing, or deals outside the scope, is not theirs to change).
 */
export async function coordinatorInReach(svc: Svc, brokerageId: string, scope: TcAssignerScope, coordinatorId: string): Promise<CoordinatorChange> {
  if (scope.kind === "tenant") return { ok: true }
  const held = await liveDealIdsOf(svc, brokerageId, [coordinatorId])
  if (!held.ok) return { ok: false, code: "read_refused", error: held.error }
  const ids = held.all.get(coordinatorId) ?? []
  if (ids.length === 0) return { ok: false, code: "out_of_reach", error: "That coordinator holds no deal in your offices, so changing them is not yours to do." }
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await svc.from("transactions").select("id, agent_id, buyer_agent_id, seller_agent_id").eq("brokerage_id", brokerageId).in("id", ids.slice(i, i + 200))
    if (error) return { ok: false, code: "read_refused", error: `The coordinator's deals could not be read: ${error.message}` }
    const rows = (data ?? []) as Array<{ id: string; agent_id: string | null; buyer_agent_id: string | null; seller_agent_id: string | null }>
    if (rows.length !== ids.slice(i, i + 200).length) return { ok: false, code: "read_refused", error: "Some of the coordinator's deals could not be read." }
    for (const d of rows) if (!(await dealInAssignerReach(scope, d))) return { ok: false, code: "out_of_reach", error: "That coordinator also holds deals outside your offices, so changing them is not yours to do." }
  }
  return { ok: true }
}

/**
 * The ACTIVE coordinators in one tenant whose display name starts with `name`'s first word — the roster read a caller that is not
 * the roster (the assistant's "assign this deal to …") asks here rather than naming the table itself (wave159-a0 §10 S1: one
 * roster surface). `%`, `_`, `,` and parentheses are stripped so a spoken name cannot widen the pattern; an empty name matches
 * nobody rather than everybody. A refused read is returned, never read as "no coordinator".
 */
export async function activeCoordinatorsNamed(
  svc: Svc,
  brokerageId: string,
  name: string,
  limit = 2,
): Promise<{ ok: true; rows: Array<{ id: string; display_name: string | null }> } | { ok: false; error: string }> {
  const first = name.replace(/[%_,()]/g, "").trim().split(/\s+/)[0] ?? ""
  if (!first) return { ok: true, rows: [] }
  const { data, error } = await svc.from("transaction_coordinators").select("id, display_name")
    .eq("brokerage_id", brokerageId).eq("is_active", true).ilike("display_name", `${first}%`).limit(limit)
  if (error) return { ok: false, error: error.message }
  return { ok: true, rows: (data ?? []) as Array<{ id: string; display_name: string | null }> }
}

/**
 * END one assignment (never delete it) and release the deal's column when it names that coordinator. The caller's scope must
 * hold the DEAL (dealInAssignerReach — the test the pool and the assign action use). Order: the column first (counted,
 * tenant-pinned, only where it still names this coordinator), then the row — a refusal in between leaves the row live and said,
 * so a retry finishes it; the coordinator never keeps access through a column the row no longer backs.
 */
export async function endCoordinatorAssignment(svc: Svc, input: { brokerageId: string; assignmentId: string; endedByUserId: string | null; scope: TcAssignerScope }): Promise<CoordinatorChange> {
  const { brokerageId, assignmentId } = input
  const { data: a, error: aErr } = await svc.from("transaction_assignments").select("id, transaction_id, coordinator_id").eq("id", assignmentId).eq("brokerage_id", brokerageId).maybeSingle()
  if (aErr) return { ok: false, code: "read_refused", error: `The assignment could not be read: ${aErr.message}` }
  if (!a) return { ok: false, code: "not_found", error: "Assignment not found" }
  const row = a as { id: string; transaction_id: string | null; coordinator_id: string | null }
  if (!row.transaction_id || !row.coordinator_id) return { ok: false, code: "not_found", error: "Assignment not found" }
  const { data: deal, error: dErr } = await svc.from("transactions").select("id, agent_id, buyer_agent_id, seller_agent_id, coordinator_id").eq("id", row.transaction_id).eq("brokerage_id", brokerageId).maybeSingle()
  if (dErr) return { ok: false, code: "read_refused", error: `The transaction could not be read: ${dErr.message}` }
  if (!deal) return { ok: false, code: "not_found", error: "Assignment not found" }
  if (!(await dealInAssignerReach(input.scope, deal as { agent_id: string | null; buyer_agent_id: string | null; seller_agent_id: string | null }))) return { ok: false, code: "out_of_reach", error: "That deal is not one you assign coordinators for" }
  const live = await liveAssignmentRows(svc, brokerageId, { transactionIds: [row.transaction_id] })
  if (!live.ok) return { ok: false, code: "read_refused", error: `The deal's assignments could not be read: ${live.error}` }
  if (!live.rows.some((r) => r.coordinator_id === row.coordinator_id)) return { ok: false, code: "not_found", error: "That assignment has already ended" }
  if ((deal as { coordinator_id: string | null }).coordinator_id === row.coordinator_id) {
    const { error: cErr } = await svc.from("transactions").update({ coordinator_id: null }).eq("id", row.transaction_id).eq("brokerage_id", brokerageId).eq("coordinator_id", row.coordinator_id).select("id")
    if (cErr) return { ok: false, code: "write_refused", error: `The deal's coordinator was not cleared: ${cErr.message}` }
  }
  // Before m1415 there is no ended_at: demote alone (the live read keeps primaries only there). The columns stay in the statement.
  const { data: ended, error: eErr } = await svc.from("transaction_assignments").update(live.endedAtColumn ? { is_primary: false, ended_at: new Date().toISOString(), ended_by: input.endedByUserId } : { is_primary: false }).eq("id", assignmentId).eq("brokerage_id", brokerageId).select("id")
  if (eErr) return { ok: false, code: "write_refused", error: `The assignment could not be ended: ${eErr.message}` }
  if (!Array.isArray(ended) || ended.length === 0) return { ok: false, code: "zero_rows", error: "Assignment not found" }
  return { ok: true }
}

/**
 * REMOVE a coordinator. SAFER CHOICE: it REFUSES while the coordinator holds any LIVE deal — deleting would orphan work in
 * flight, and ending those deals' access silently is the admin's decision (reassign first). With none live, the column is
 * cleared on every deal that names them (counted, tenant-pinned), their assignment rows go (history of deals that are over), and
 * only then the coordinator row. A refusal at any step leaves the coordinator in place.
 */
export async function removeCoordinator(svc: Svc, input: { brokerageId: string; coordinatorId: string }): Promise<CoordinatorChange> {
  const { brokerageId, coordinatorId } = input
  const { data: owned, error: oErr } = await svc.from("transaction_coordinators").select("id").eq("id", coordinatorId).eq("brokerage_id", brokerageId).maybeSingle()
  if (oErr) return { ok: false, code: "read_refused", error: oErr.message }
  if (!owned) return { ok: false, code: "not_found", error: "Coordinator not found" }
  const held = await liveDealIdsOf(svc, brokerageId, [coordinatorId])
  if (!held.ok) return { ok: false, code: "read_refused", error: held.error }
  const liveIds = held.live.get(coordinatorId) ?? []
  if (liveIds.length > 0) return { ok: false, code: "holds_live_deals", error: `This coordinator still holds ${liveIds.length} live deal${liveIds.length === 1 ? "" : "s"}. Reassign them first, then remove the coordinator.` }
  const { error: cErr } = await svc.from("transactions").update({ coordinator_id: null }).eq("brokerage_id", brokerageId).eq("coordinator_id", coordinatorId).select("id")
  if (cErr) return { ok: false, code: "write_refused", error: `The coordinator's finished deals could not be released: ${cErr.message}` }
  const { error: aErr } = await svc.from("transaction_assignments").delete().eq("coordinator_id", coordinatorId).eq("brokerage_id", brokerageId).select("id")
  if (aErr) return { ok: false, code: "write_refused", error: aErr.message }
  const { data: removed, error: rErr } = await svc.from("transaction_coordinators").delete().eq("id", coordinatorId).eq("brokerage_id", brokerageId).select("id")
  if (rErr) return { ok: false, code: "write_refused", error: rErr.message }
  if (!Array.isArray(removed) || removed.length === 0) return { ok: false, code: "not_found", error: "Coordinator not found" }
  return { ok: true }
}

// ─── THE POLICY, READ ─────────────────────────────────────────────────────────

export async function readTcPoolPolicy(svc: Svc, brokerageId: string): Promise<{ ok: true; policy: TcPoolPolicy; invalid: Array<{ scope: string; error: string }> } | { ok: false; error: string }> {
  const { data, error } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, error: `The coordinator pools could not be read: ${error.message}` }
  const settings = ((data as { settings?: unknown } | null)?.settings ?? {}) as Record<string, unknown>
  return { ok: true, ...parseTcPoolPolicy(settings[TC_POOL_POLICY_KEY]) }
}

// ─── THE SWEEP ────────────────────────────────────────────────────────────────

export type TcPoolActor = { kind: "person"; userId: string } | { kind: "schedule" }
export interface TcSweepResult {
  ok: boolean
  error?: string
  considered: number
  assigned: Array<{ transactionId: string; coordinatorId: string; words: string }>
  held: Array<{ transactionId: string; words: string; told: boolean }>
  failed: Array<{ transactionId: string; words: string }>
}

/**
 * Assign every LIVE deal of this tenant that has no coordinator, by the tenant's saved pools. `onDate` (YYYY-MM-DD) is the day
 * leave is judged on. `onlyScopes` limits the sweep to pools the caller may set (an office broker's offices). Nothing is
 * assigned when no pool is saved.
 */
export async function applyTcAssignmentPools(
  svc: Svc,
  brokerageId: string,
  opts: { onDate: string; actor: TcPoolActor; onlyScopes?: string[] | null; limit?: number },
): Promise<TcSweepResult> {
  const out: TcSweepResult = { ok: true, considered: 0, assigned: [], held: [], failed: [] }
  if (!brokerageId || !isDay(opts.onDate)) return { ...out, ok: false, error: "The sweep needs a brokerage and a day." }
  const read = await readTcPoolPolicy(svc, brokerageId)
  if (!read.ok) return { ...out, ok: false, error: read.error }
  if (Object.keys(read.policy.pools).length === 0 && read.invalid.length === 0) return out

  const [roster, deals] = await Promise.all([
    svc.from("transaction_coordinators").select("id, display_name, is_active, max_active_deals").eq("brokerage_id", brokerageId),
    svc.from("transactions").select("id, agent_id, buyer_agent_id, seller_agent_id, coordinator_id, deal_type, status, stage, property_address").eq("brokerage_id", brokerageId).is("deleted_at", null),
  ])
  if (roster.error || deals.error) return { ...out, ok: false, error: `The deals and coordinators could not be read: ${(roster.error ?? deals.error)!.message}` }
  const coordinators = (roster.data ?? []) as Array<{ id: string; display_name: string | null; is_active: boolean | null; max_active_deals: number | null }>
  // Wave 159 round Y review (C4): LIVE assignment rows only (see liveDealIdsOf) — an ended row neither counts toward a
  // coordinator's load nor makes a deal look already covered.
  const liveRows = await liveAssignmentRows(svc, brokerageId, { coordinatorIds: coordinators.map((c) => c.id) })
  if (!liveRows.ok) return { ...out, ok: false, error: `The deals and coordinators could not be read: ${liveRows.error}` }
  const nameOf = (id: string) => coordinators.find((c) => c.id === id)?.display_name?.trim() || "A coordinator"
  const allDeals = (deals.data ?? []) as Array<{ id: string; agent_id: string | null; buyer_agent_id: string | null; seller_agent_id: string | null; coordinator_id: string | null; deal_type: string | null; status: string | null; stage: string | null; property_address: string | null }>
  const rows = liveRows.rows
  const live = new Map(allDeals.map((d) => [d.id, isTransactionLive(d)]))
  const facts: Record<string, TcCoordinatorFacts> = {}
  for (const c of coordinators) facts[c.id] = { active: c.is_active !== false, maxActiveDeals: typeof c.max_active_deals === "number" ? c.max_active_deals : null, activeLoad: 0, assignedTotal: 0 }
  const onDealOf = new Map<string, Set<string>>()
  const note = (dealId: string | null, c: string | null) => { if (!dealId || !c) return; const s = onDealOf.get(dealId) ?? new Set<string>(); s.add(c); onDealOf.set(dealId, s) }
  for (const d of allDeals) note(d.id, d.coordinator_id)
  for (const r of rows) note(r.transaction_id, r.coordinator_id)
  for (const [dealId, cs] of onDealOf) for (const c of cs) { const f = facts[c]; if (!f) continue; f.assignedTotal++; if (live.get(dealId)) f.activeLoad++ }

  const waiting = allDeals.filter((d) => live.get(d.id) && !onDealOf.has(d.id)).sort((a, b) => a.id.localeCompare(b.id)).slice(0, Math.max(1, opts.limit ?? 200))
  const { resolveRecordOffice } = await import("@/lib/kernel/resolve-user-office")
  const { agentsOnDeal } = await import("@/lib/transactions/role-guard")
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  for (const d of waiting) {
    const sides = agentsOnDeal(d)
    const office = await resolveRecordOffice(svc as never, brokerageId, { agentId: sides[0] ?? null })
    if (!office.ok) { out.failed.push({ transactionId: d.id, words: `The deal's office could not be read (${office.error}); it was left for a person.` }); continue }
    // An office's OWN pool that does not parse holds its deals (never a silent fall back to the tenant's pool); a deal no pool
    // covers is not this sweep's — it is assigned by hand, as before.
    const ownBroken = office.locationId ? read.invalid.find((i) => i.scope === office.locationId) : undefined
    const picked = ownBroken ? null : poolForOffice(read.policy, office.locationId)
    const broken = ownBroken ?? (!picked ? read.invalid.find((i) => i.scope === TC_POOL_TENANT_SCOPE) : undefined)
    if (!picked && !broken) continue
    const scope = picked?.scope ?? broken!.scope
    if (opts.onlyScopes && !opts.onlyScopes.includes(scope)) continue
    out.considered++
    const decision = decideTcAssignment({ pool: picked?.pool ?? null, dealAgentIds: sides, dealType: d.deal_type, facts, onDate: opts.onDate })
    const words = broken ? `This office's coordinator pool could not be read: ${broken.error} The deal waits for a person to assign a coordinator.` : describeTcDecision(decision, nameOf, d.deal_type)
    if (decision.kind === "hold") {
      out.held.push({ transactionId: d.id, words, told: await tellHeld(svc, brokerageId, d, words) })
      continue
    }
    const person = opts.actor.kind === "person" ? opts.actor.userId : null
    const written = await withActionLedger<CoordinatorWrite>(
      {
        brokerageId,
        action: "transaction.coordinator.pool_assign",
        actor: person ? { type: "user", userId: person } : { type: "manager", managerKey: "deal_coordinator" },
        subject: { type: "transaction", id: d.id },
        reasonCode: person ? "HUMAN_REQUESTED" : "TRANSACTION_MILESTONE",
        reasonDetail: words,
        riskClass: "LOW_RISK_WRITE",
        policyKey: TC_POOL_POLICY_KEY,
        detail: { coordinator_id: decision.coordinatorId, pool_scope: scope, method: picked!.pool.method, basis: decision.basis, skipped: decision.skipped, on_date: opts.onDate, run_by: person ? "person" : "schedule", ...(person ? {} : { executed_by: "cron_manager", accountable_manager: "deal_coordinator" }) },
      },
      () => writeCoordinatorAssignment(svc, { brokerageId, transactionId: d.id, coordinatorId: decision.coordinatorId, assignedByUserId: person, enforceCapacity: true }),
      {
        settle: (r) => (r.ok ? { status: "executed", outcome: "assigned" } : { status: "failed", outcome: r.code, error: r.error }),
        replay: (claim) => ({ ok: false, code: "write_refused", error: claim.kind === "refused" ? claim.error : "an earlier run of this assignment is still recorded as in progress" }),
      },
    )
    if (written.ok) {
      out.assigned.push({ transactionId: d.id, coordinatorId: decision.coordinatorId, words })
      const f = facts[decision.coordinatorId]
      if (f) { f.activeLoad++; f.assignedTotal++ }
      note(d.id, decision.coordinatorId)
    } else {
      out.failed.push({ transactionId: d.id, words: `${nameOf(decision.coordinatorId)} could not be assigned: ${written.error}` })
    }
  }
  return out
}

/** Tell the accountable people (the deal's office broker, else the tenant's admins) ONCE per held deal; unread notice = told. */
async function tellHeld(svc: Svc, brokerageId: string, deal: { id: string; property_address: string | null }, words: string): Promise<boolean> {
  const { data: open, error } = await svc.from("notifications").select("id").eq("brokerage_id", brokerageId).eq("type", "tc_assignment_held").eq("entity_id", deal.id).eq("is_read", false).limit(1)
  if (error) return false
  if (Array.isArray(open) && open.length > 0) return true
  const { notifyBrokerageAdmins } = await import("@/lib/notifications/brokerage-admins")
  const where = deal.property_address?.trim() ? `the deal at ${deal.property_address.trim()}` : "a deal"
  const sent = await notifyBrokerageAdmins(svc as never, brokerageId, {
    type: "tc_assignment_held",
    title: `A coordinator is needed for ${where}`.slice(0, 200),
    body: `${words} Open Settings → Team → Transaction Coordinators to assign one or adjust the pool.`,
    entityType: "transaction",
    entityId: deal.id,
    priority: "high",
  })
  return sent > 0
}
