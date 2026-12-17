"use server"

/**
 * Coordination dashboard doors — the GATED half of lib/intelligence/multi-agent-router.ts.
 *
 * WHY THIS FILE EXISTS (integrator, 2026-09-03, CLAUDE.md §4). The router module
 * carried a module-level "use server", which made every export a public HTTP
 * endpoint onto a service client with the tenant taken from the PARAMETER:
 * `getActiveSessions(brokerageId)` and `getAgentMetrics(brokerageId, days)`
 * answered any brokerage's agent sessions to any signed-in caller, and
 * `endAgentSession` / `clearHumanOverride` ended or resumed any tenant's
 * sessions. The coordination dashboard client imported those exports directly.
 *
 * The router is now `server-only` (its other callers — the agent-health-check
 * cron and the INTERNAL_API_SECRET-gated coordinate route — resolve their own
 * tenant and stay in-process). This file is the only door a browser reaches:
 * every export resolves the tenant from the SESSION (lib/auth/require-caller.ts),
 * proves the session row belongs to it before mutating, and only then calls
 * the router with the session-derived brokerage.
 */

import { createServiceClient } from "@/lib/supabase/service"
import { requireCaller } from "@/lib/auth/require-caller"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { resolveAgentWorkListScope, agentWorkInListScope, type AgentWorkListScope } from "@/lib/auth/agent-work-oversight"
import { tenantScope } from "@/lib/kernel/tenant-scope"
import {
  getActiveSessions as routerActiveSessions,
  getAgentMetrics as routerAgentMetrics,
  endAgentSession as routerEndAgentSession,
  clearHumanOverride as routerClearHumanOverride,
} from "@/lib/intelligence/multi-agent-router"

type Gate =
  | { ok: true; brokerageId: string; userId: string; scope: AgentWorkListScope }
  | { ok: false; error: string }

/**
 * Brokers/admins/team leads of the session's tenant (the page's own gate, one roster) — and, wave 159 (lane 159A4), WHICH
 * agents' AI sessions they oversee. The roster alone admitted a team lead and an office broker to every agent's sessions in
 * the tenant; the list scope (lib/auth/agent-work-oversight.ts) narrows them to their teams / offices, the owner and the
 * compliance officer stay tenant-wide (the compliance officer read-only). A refused scope read refuses the surface.
 */
async function requireCoordinationCaller(): Promise<Gate> {
  const caller = await requireCaller()
  if (!caller.ok) return { ok: false, error: caller.error }
  if (!isAdminOrBroker({ user_type: caller.userType })) {
    return { ok: false, error: "Forbidden: the coordination dashboard is a broker/admin surface" }
  }
  const listed = await resolveAgentWorkListScope(createServiceClient(), { userId: caller.userId, brokerageId: caller.brokerageId, userType: caller.userType })
  if (!listed.ok) return { ok: false, error: listed.error }
  return { ok: true, brokerageId: caller.brokerageId, userId: caller.userId, scope: listed.scope }
}

/** The agents (agents.id) a narrower-than-tenant seat oversees; null = the whole tenant. */
function sessionOwners(scope: AgentWorkListScope): string[] | null {
  return scope.kind === "tenant" ? null : scope.kind === "none" || scope.kind === "lead_desk" ? [] : scope.agentIds
}

export async function getActiveSessions(): Promise<
  Awaited<ReturnType<typeof routerActiveSessions>> & { error?: string }
> {
  const gate = await requireCoordinationCaller()
  if (!gate.ok) return { sessions: [], error: gate.error }
  return routerActiveSessions(gate.brokerageId, { assignedAgentIds: sessionOwners(gate.scope) })
}

export async function getAgentMetrics(daysBack: number = 7): Promise<
  Awaited<ReturnType<typeof routerAgentMetrics>> & { error?: string }
> {
  const gate = await requireCoordinationCaller()
  // A refusal keeps the metrics SHAPE (the page renders it directly) and
  // carries the reason — zeros with an error beside them, never silent zeros.
  if (!gate.ok) {
    return {
      byAgentType: {} as Awaited<ReturnType<typeof routerAgentMetrics>>["byAgentType"],
      totalSessions: 0,
      escalationRate: 0,
      error: gate.error,
    }
  }
  const days = Number.isFinite(daysBack) ? Math.min(Math.max(Math.trunc(daysBack), 1), 90) : 7
  return routerAgentMetrics(gate.brokerageId, days, { assignedAgentIds: sessionOwners(gate.scope) })
}

/**
 * The session row(s) must belong to the caller's tenant — a tenant-pinned read — AND (wave 159, lane 159A4) every one of them
 * must be the work of an agent the caller may CHANGE: the list scope with `canWrite` (the compliance officer reads, never
 * ends or resumes), the session's assigned agent in it. A session with no assigned agent is tenant work — a tenant-wide seat's.
 */
async function sessionBelongsToTenant(
  gate: Extract<Gate, { ok: true }>,
  where: { sessionId?: string; entityType?: string; entityId?: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const svc = createServiceClient()
  let q = svc.from("agent_state_machine").select("id, brokerage_id, assigned_agent_id").eq("brokerage_id", gate.brokerageId)
  if (where.sessionId) q = q.eq("id", where.sessionId)
  if (where.entityType) q = q.eq("entity_type", where.entityType)
  if (where.entityId) q = q.eq("entity_id", where.entityId)
  const { data, error } = await q.limit(where.sessionId ? 1 : 200)
  if (error) return { ok: false, error: error.message }
  if (!data || data.length === 0) return { ok: false, error: "Session not found in your brokerage" }
  if (!gate.scope.canWrite) return { ok: false, error: "Your seat can review AI sessions but not change them." }
  const rows = data as Array<{ assigned_agent_id: string | null }>
  const outOfReach = rows.some((r) => !agentWorkInListScope(gate.scope, { agentId: r.assigned_agent_id ?? null }))
  if (outOfReach) return { ok: false, error: "That AI session belongs to an agent outside the teams or offices you oversee." }
  return { ok: true }
}

export async function endAgentSession(params: {
  sessionId: string
  outcome: "completed" | "failed" | "cancelled"
  summary?: string
}): Promise<{ success: boolean; message: string }> {
  const gate = await requireCoordinationCaller()
  if (!gate.ok) return { success: false, message: gate.error }
  const owned = await sessionBelongsToTenant(gate, { sessionId: params.sessionId })
  if (!owned.ok) return { success: false, message: owned.error }
  return routerEndAgentSession(params)
}

export async function clearHumanOverride(params: {
  entityType: string
  entityId: string
}): Promise<{ success: boolean; message: string }> {
  const gate = await requireCoordinationCaller()
  if (!gate.ok) return { success: false, message: gate.error }
  const owned = await sessionBelongsToTenant(gate, {
    entityType: params.entityType,
    entityId: params.entityId,
  })
  if (!owned.ok) return { success: false, message: owned.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  // The router's update named entity_type + entity_id only — the SESSION tenant now pins it (an entity id another tenant's
  // session also carried was cleared there too).
  const lr = await ledgerSessionAction({ brokerageId: gate.brokerageId, action: "coordination.human_override.clear", actor: { type: "user", userId: gate.userId }, subject: { type: "coordination_entity", ref: `${params.entityType}:${params.entityId}` }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { entity_type: params.entityType } }, () =>
  routerClearHumanOverride({ entityType: params.entityType, entityId: params.entityId, scope: tenantScope(gate.brokerageId, "clearHumanOverride") }))
  return "message" in lr ? lr : { success: false, message: lr.error ?? "This change was not recorded — nothing was changed" }
}
