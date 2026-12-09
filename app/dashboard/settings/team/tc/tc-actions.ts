"use server"

import { revalidatePath } from "next/cache"
import { requireCallerTenant } from "@/lib/auth/require-caller"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"

interface CreateCoordinatorData {
  userId: string | null
  displayName: string
  maxActiveDeals: number
  brokerageId: string
}

interface UpdateCoordinatorData {
  displayName: string
  maxActiveDeals: number
  isActive: boolean
}

interface AssignTransactionData {
  transactionId: string
  coordinatorId: string
  brokerageId: string
}

export async function createTransactionCoordinator(data: CreateCoordinatorData) {
  const gate = await requireTcAdmin(data.brokerageId)
  // The refusal and the wrapped result are ONE family at the boundary (lib/kernel/action-ledger.ts resultFamily), so the
  // caller (tc-settings-client.tsx) still reads `result.coordinator` without narrowing.
  const { resultFamily: familyOf } = await import("@/lib/kernel/action-ledger")
  return familyOf(!gate.ok ? { success: false, error: gate.error } : await ledgered("session", { action: "transaction.coordinator.create", subject: { type: "transaction_coordinator", ref: "new" }, riskClass: "LOW_RISK_WRITE", detail: { max_active_deals: data.maxActiveDeals, linked_user: !!data.userId } }, async () => {
  const supabase = gate.supabase

  const { data: coordinator, error } = await supabase
    .from("transaction_coordinators")
    .insert({
      user_id: data.userId,
      display_name: data.displayName,
      max_active_deals: data.maxActiveDeals,
      brokerage_id: gate.brokerageId,
      is_active: true,
    })
    .select()
    .single()

  if (error) {
    console.error("Error creating coordinator:", error)
    return { success: false, error: error.message }
  }

  revalidatePath("/dashboard/settings/team/tc")
  return { success: true, coordinator }
  }))
}

export async function updateTransactionCoordinator(coordinatorId: string, data: UpdateCoordinatorData) {
  const gate = await requireTcAdmin()
  if (!gate.ok) return { success: false, error: gate.error }
  // Wave 159 round Y review (C3): the admin roster alone admitted a team lead / office broker to change ANY coordinator. The
  // coordinator must be inside the actor's reach (lib/transactions/tc-pool.ts coordinatorInReach — the same scope the pool and
  // the assign action judge deals by) before anything is written.
  const reach = await requireCoordinatorReach(gate, coordinatorId)
  if (!reach.ok) return { success: false, error: reach.error }
  return ledgered("session", { action: "transaction.coordinator.update", subject: { type: "transaction_coordinator", id: coordinatorId }, riskClass: "LOW_RISK_WRITE", detail: { max_active_deals: data.maxActiveDeals, is_active: data.isActive } }, async () => {
  const supabase = gate.supabase

  const { data: updated, error } = await supabase
    .from("transaction_coordinators")
    .update({
      display_name: data.displayName,
      max_active_deals: data.maxActiveDeals,
      is_active: data.isActive,
    })
    .eq("id", coordinatorId)
    .eq("brokerage_id", gate.brokerageId)
    .select("id")

  if (error) {
    console.error("Error updating coordinator:", error)
    return { success: false, error: error.message }
  }
  // CLAUDE.md §3: an update that matched nothing also resolves — another tenant's coordinator (or a stale id) is not a success.
  if (!updated?.length) return { success: false, error: "Coordinator not found" }

  revalidatePath("/dashboard/settings/team/tc")
  revalidatePath("/dashboard/coordinator")
  return { success: true }
  })
}

export async function deleteTransactionCoordinator(coordinatorId: string) {
  const gate = await requireTcAdmin()
  if (!gate.ok) return { success: false, error: gate.error }
  // Wave 159 round Y review (C3): reach first (as update), then tc-pool removeCoordinator — it REFUSES while the coordinator holds
  // a live deal (deleting would orphan work in flight; reassign first), clears transactions.coordinator_id on the finished deals
  // that still name them, then removes their assignment rows and the coordinator, every step counted and tenant-pinned.
  // TOMBSTONE: the inline body (assignment rows deleted, coordinator_id left dangling on the deals) is removeCoordinator.
  const reach = await requireCoordinatorReach(gate, coordinatorId)
  if (!reach.ok) return { success: false, error: reach.error }
  return ledgered("session", { action: "transaction.coordinator.delete", subject: { type: "transaction_coordinator", id: coordinatorId }, riskClass: "IRREVERSIBLE" }, async () => {
  const removed = await reach.tc.removeCoordinator(reach.svc, { brokerageId: gate.brokerageId, coordinatorId })
  if (!removed.ok) return { success: false, error: removed.error }
  revalidatePath("/dashboard/settings/team/tc")
  revalidatePath("/dashboard/coordinator")
  revalidatePath("/dashboard/transactions")
  return { success: true }
  })
}

export async function assignTransactionToCoordinator(data: AssignTransactionData & { reason?: string | null; keepPreviousAsHelper?: boolean }) {
  const gate = await requireTcAdmin(data.brokerageId)
  const { resultFamily: familyOf } = await import("@/lib/kernel/action-ledger")
  // WAVE 159 round Y (lane Y5, G159-N12): gate first — the assigner's own scope must hold the deal (an office broker assigns
  // their office's deals), then THE ONE WRITER. TOMBSTONE: the body that lived here (its own coordinator read, a capacity
  // count over EVERY junction row of every tenant and every closed deal, a `.single()` duplicate check whose error was never
  // read, and a junction insert that never set transactions.coordinator_id) is lib/transactions/tc-pool.ts
  // writeCoordinatorAssignment — the same writer the deal page's "Assign TC" panel (app/actions/multi-persona.ts) calls.
  const reach = gate.ok ? await requireDealAssigner(gate, data.transactionId) : null
  return familyOf(!gate.ok ? { success: false, error: gate.error } : !reach?.ok ? { success: false, error: reach?.error ?? "That deal is not one you assign coordinators for" } : await ledgered("session", { action: "transaction.coordinator.assign", subject: { type: "transaction", id: data.transactionId }, riskClass: "LOW_RISK_WRITE", detail: { coordinator_id: data.coordinatorId, override_reason: reach.overrideReason(data.reason), previous_coordinator: data.keepPreviousAsHelper === true ? "kept_as_named_helper" : "access_ended" } }, async () => {
  const written = await reach.writeCoordinatorAssignment(reach.svc, { brokerageId: gate.brokerageId, transactionId: data.transactionId, coordinatorId: data.coordinatorId, assignedByUserId: gate.userId, enforceCapacity: true, keepPreviousAsHelper: data.keepPreviousAsHelper === true })
  if (!written.ok) return { success: false, error: written.error }
  if (written.alreadyPrimary) return { success: false, error: "Transaction is already assigned to this coordinator" }
  const { data: assignment, error } = await reach.svc
    .from("transaction_assignments")
    .select("id, transaction_id, coordinator_id, is_primary, assigned_at")
    .eq("transaction_id", data.transactionId)
    .eq("coordinator_id", data.coordinatorId)
    .eq("brokerage_id", gate.brokerageId)
    .maybeSingle()
  if (error) return { success: false, error: `The coordinator was assigned, but the assignment could not be read back: ${error.message}` }

  revalidatePath("/dashboard/settings/team/tc")
  revalidatePath("/dashboard/coordinator")
  revalidatePath("/dashboard/transactions")
  return { success: true, assignment: (assignment ?? undefined) as { id: string; transaction_id: string; coordinator_id: string; is_primary: boolean; assigned_at: string } | undefined }
  }))
}

export async function unassignTransactionFromCoordinator(assignmentId: string) {
  const gate = await requireTcAdmin()
  if (!gate.ok) return { success: false, error: gate.error }
  // Wave 159 round Y review (C3): the deal must be inside the actor's reach, and the assignment is ENDED (ended_at / ended_by —
  // history kept), never hard-deleted; transactions.coordinator_id is cleared when it names that coordinator (counted,
  // tenant-pinned), so the coordinator does not keep access through the column. The writer is tc-pool endCoordinatorAssignment.
  const reach = await requireCoordinatorReach(gate, null)
  if (!reach.ok) return { success: false, error: reach.error }
  return ledgered("session", { action: "transaction.coordinator.unassign", subject: { type: "transaction_assignment", id: assignmentId }, riskClass: "LOW_RISK_WRITE" }, async () => {
  const ended = await reach.tc.endCoordinatorAssignment(reach.svc, { brokerageId: gate.brokerageId, assignmentId, endedByUserId: gate.userId, scope: reach.scope })
  if (!ended.ok) return { success: false, error: ended.error }
  revalidatePath("/dashboard/settings/team/tc")
  revalidatePath("/dashboard/coordinator")
  revalidatePath("/dashboard/transactions")
  return { success: true }
  })
}

// ─── COORDINATOR POOLS (wave 159 round Y, lane Y5, G159-N12) ─────────────────────────────────────────────────────────────────
// The tenant's TC pool policy (lib/transactions/tc-pool.ts; brokerage_settings.settings.tc_assignment_pools, a VERSIONED tenant
// policy key). Saved by an admin whose writable scope holds the pool's office; every coordinator, agent and office it names
// must be this tenant's (and, for an office pool, that office's). "Half an office" is the roster an admin types here — the
// pool never reads a name.

export async function saveTcAssignmentPool(input: { scope: string; pool: unknown | null; reason?: string | null }): Promise<{ success: boolean; error?: string }> {
  const gate = await requireTcAdmin()
  if (!gate.ok) return { success: false, error: gate.error }
  const tc = await import("@/lib/transactions/tc-pool")
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const assigner = await tc.authorizeTcAssigner(svc, { userId: gate.userId, brokerageId: gate.brokerageId, userType: gate.userType })
  if (!assigner.ok) return { success: false, error: assigner.error }
  const scope = typeof input?.scope === "string" ? input.scope.trim() : ""
  if (!scope) return { success: false, error: "Choose which office the pool is for." }
  if (!tc.poolScopeInReach(assigner.scope, scope)) return { success: false, error: "That office's pool is not yours to set." }
  if (scope !== tc.TC_POOL_TENANT_SCOPE) {
    const { data: office, error: officeError } = await svc.from("locations").select("id").eq("id", scope).eq("brokerage_id", gate.brokerageId).maybeSingle()
    if (officeError) return { success: false, error: `Your offices could not be read: ${officeError.message}` }
    if (!office) return { success: false, error: "That office is not in your brokerage." }
  }
  let pool: import("@/lib/transactions/tc-pool").TcPool | null = null
  if (input.pool !== null && input.pool !== undefined) {
    const parsed = tc.parseTcPool(input.pool)
    if (!parsed.ok) return { success: false, error: parsed.error }
    pool = parsed.pool
    const named = [...new Set([...pool.members.map((m) => m.coordinatorId), ...(pool.fallbackCoordinatorId ? [pool.fallbackCoordinatorId] : [])])]
    const { data: ours, error: oursError } = await svc.from("transaction_coordinators").select("id").eq("brokerage_id", gate.brokerageId).in("id", named)
    if (oursError) return { success: false, error: `Your coordinators could not be read: ${oursError.message}` }
    const known = new Set(((ours ?? []) as Array<{ id: string }>).map((c) => c.id))
    if (named.some((id) => !known.has(id))) return { success: false, error: "The pool names a coordinator who is not in your brokerage." }
    for (const agentId of pool.members.flatMap((m) => m.agentIds)) {
      if (!assigner.scope.agentIds.includes(agentId)) return { success: false, error: "The pool lists an agent outside the offices you manage." }
      if (scope !== tc.TC_POOL_TENANT_SCOPE && assigner.scope.agentOffice[agentId] !== scope) return { success: false, error: "An office's pool lists only that office's agents." }
    }
  }
  const reason = tc.overrideReason(input.reason)
  const saved = pool
  return ledgered("session", { action: "transaction.coordinator_pool.save", subject: { type: "brokerage", ref: scope }, riskClass: "LOW_RISK_WRITE", detail: { pool_scope: scope, method: saved?.method ?? null, members: saved?.members.length ?? 0, removed: saved === null, reason } }, async () => {
    const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
    const merged = await mergeBrokerageSettings(svc, gate.brokerageId, (current) => {
      const pools: Record<string, unknown> = { ...tc.parseTcPoolPolicy(current[tc.TC_POOL_POLICY_KEY]).policy.pools }
      if (saved) pools[scope] = saved
      else delete pools[scope]
      return { [tc.TC_POOL_POLICY_KEY]: { pools } }
    }, { policy: { type: "user", userId: gate.userId, reason } })
    if (!merged.ok) return { success: false, error: merged.error }
    revalidatePath("/dashboard/settings/team/tc")
    return { success: true }
  })
}

/** Run the saved pools now, as the person pressing the button (their offices only). */
export async function applyTcAssignmentPool(): Promise<{ success: boolean; error?: string; assigned?: string[]; held?: string[]; failed?: string[] }> {
  const gate = await requireTcAdmin()
  if (!gate.ok) return { success: false, error: gate.error }
  const tc = await import("@/lib/transactions/tc-pool")
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const assigner = await tc.authorizeTcAssigner(svc, { userId: gate.userId, brokerageId: gate.brokerageId, userType: gate.userType })
  if (!assigner.ok) return { success: false, error: assigner.error }
  const onlyScopes = assigner.scope.kind === "tenant" ? null : [...assigner.scope.locationIds]
  return ledgered("session", { action: "transaction.coordinator_pool.apply", subject: { type: "brokerage", id: gate.brokerageId }, riskClass: "LOW_RISK_WRITE", detail: { offices: onlyScopes ? onlyScopes.length : "all" } }, async () => {
    const r = await tc.applyTcAssignmentPools(svc, gate.brokerageId, { onDate: new Date().toISOString().slice(0, 10), actor: { kind: "person", userId: gate.userId }, onlyScopes })
    if (!r.ok) return { success: false, error: r.error }
    revalidatePath("/dashboard/settings/team/tc")
    revalidatePath("/dashboard/coordinator")
    return { success: true, assigned: r.assigned.map((a) => a.words), held: r.held.map((h) => h.words), failed: r.failed.map((f) => f.words) }
  })
}

/** The actor's assigner scope (gate first); when a coordinator id is named, that coordinator must be inside it. Not exported. */
async function requireCoordinatorReach(gate: { brokerageId: string; userId: string; userType: string | null }, coordinatorId: string | null) {
  const tc = await import("@/lib/transactions/tc-pool")
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const assigner = await tc.authorizeTcAssigner(svc, { userId: gate.userId, brokerageId: gate.brokerageId, userType: gate.userType })
  if (!assigner.ok) return { ok: false as const, error: assigner.error }
  if (coordinatorId) {
    const inReach = await tc.coordinatorInReach(svc, gate.brokerageId, assigner.scope, coordinatorId)
    if (!inReach.ok) return { ok: false as const, error: inReach.error }
  }
  return { ok: true as const, svc, tc, scope: assigner.scope }
}

/** The assigner's scope must hold the deal (gate first), then the one writer on the service client. Not exported. */
async function requireDealAssigner(gate: { brokerageId: string; userId: string; userType: string | null }, transactionId: string) {
  const tc = await import("@/lib/transactions/tc-pool")
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const assigner = await tc.authorizeTcAssigner(svc, { userId: gate.userId, brokerageId: gate.brokerageId, userType: gate.userType })
  if (!assigner.ok) return { ok: false as const, error: assigner.error }
  const { data: deal, error } = await svc.from("transactions").select("id, agent_id, buyer_agent_id, seller_agent_id").eq("id", transactionId).eq("brokerage_id", gate.brokerageId).maybeSingle()
  if (error) return { ok: false as const, error: `The transaction could not be read: ${error.message}` }
  if (!deal) return { ok: false as const, error: "Transaction not found" }
  if (!(await tc.dealInAssignerReach(assigner.scope, deal))) return { ok: false as const, error: "That deal is not one you assign coordinators for" }
  return { ok: true as const, svc, writeCoordinatorAssignment: tc.writeCoordinatorAssignment, overrideReason: tc.overrideReason }
}

/**
 * WAVE 155 (lane 155S2): THE GATE every export here runs FIRST. Each one is a public endpoint ("use server") and until
 * this lane none read the session: brokerageId came from the body and update / delete / unassign were keyed on an id
 * alone (RLS the only fence). Now: the SESSION's tenant (requireCallerTenant — a body brokerageId naming another tenant is
 * refused through decideClaimedTenant), the page's own roster (app/dashboard/settings/team/tc/page.tsx isAdminOrBroker →
 * TENANT_ADMIN_USER_TYPES), and every id-keyed write carries the session tenant's predicate and counts its rows (§3).
 * @proofSeam scripts/wave155-ungated-deal-guard.ts
 */
async function requireTcAdmin(claimedBrokerageId?: string | null) {
  const caller = await requireCallerTenant(claimedBrokerageId)
  if (!caller.ok) return { ok: false as const, error: caller.error }
  if (!isAdminOrBroker({ user_type: caller.userType })) {
    return { ok: false as const, error: "Only brokers and admins can manage transaction coordinators" }
  }
  return { ok: true as const, brokerageId: caller.brokerageId, userId: caller.userId, userType: caller.userType ?? null, supabase: caller.supabase }
}

/**
 * WAVE 155 (lane 155R9, G12): ONE agent_action_ledger receipt per session write — ledgerSessionAction
 * (lib/kernel/action-ledger.ts) does the claim → run → settle. Who and which tenant come from the SESSION (CLAUDE.md §4);
 * "session" resolves them through getAgentContext. NO idempotency key: a person's second save runs again and leaves a
 * second receipt. The export's value comes back unchanged; a refused claim (only a malformed action name, caught by
 * test:action-ledger §14) throws instead of returning a value of another shape. No session tenant → the write runs exactly
 * as before, unrecorded (agent_action_ledger.brokerage_id is NOT NULL — there is no valid row to write).
 * @proofSeam scripts/ledger-receipts-transaction2-guard.ts
 */
async function ledgered<T>(
  who: { userId?: string | null; brokerageId?: string | null; agentId?: string | null } | null | undefined | "session",
  what: { action: string; subject: { type: string; id?: string | null; ref?: string | null }; riskClass: string; detail?: Record<string, unknown> },
  run: () => Promise<T>,
): Promise<T> {
  const seat = who === "session" ? await (await import("@/lib/identity/get-agent-context")).getAgentContext() : who
  if (!seat?.userId || !seat.brokerageId) return run()
  const id = what.subject.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(what.subject.id) ? what.subject.id : null
  const subject = { type: what.subject.type, id, ref: id ? what.subject.ref ?? null : what.subject.ref ?? what.subject.id ?? null }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const r = await ledgerSessionAction({ brokerageId: seat.brokerageId, action: what.action, actor: { type: "user", userId: seat.userId, agentId: seat.agentId ?? null }, subject, riskClass: what.riskClass, reasonCode: "HUMAN_REQUESTED", detail: what.detail ?? null }, async () => { ran = true; return run() })
  if (!ran) throw new Error((r as { error?: string }).error ?? "action ledger refused the claim")
  return r as T
}
