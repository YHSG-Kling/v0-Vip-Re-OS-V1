"use server"

/**
 * app/actions/admin/assignment-rules.ts
 *
 * SECURITY FIX: the assignment-rules admin page wrote `assignment_rules` rows
 * DIRECTLY from the browser (supabase.from("assignment_rules").insert/update/
 * delete) with only RLS between a caller and the lead-routing table. Every other
 * admin surface routes privileged writes through a role-gated server action; this
 * one didn't. Lead-routing rules decide WHO RECEIVES WHICH LEADS (i.e. money), so
 * an under-gated write is a real integrity + revenue risk.
 *
 * These actions are the ONE write path for assignment rules: admin-gated
 * (broker / broker_admin / admin / superadmin / team_lead), brokerage-scoped with
 * identity resolved server-side, and every rule pinned to the caller's own
 * brokerage so a rule can never target another tenant's agents. Mirrors the
 * locations.ts pattern exactly (requireAdmin + service client + revalidatePath).
 */

import { revalidatePath } from "next/cache"
import { createServiceClient } from "@/lib/supabase/service"
import { getAgentContext } from "@/lib/identity"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { isRuleType } from "@/lib/lead-assignment/rule-matcher"
import { appendTenantPolicyVersion, assignmentRulePolicyKey, assignmentRulePolicyValue } from "@/lib/kernel/tenant-policy"

// 102D — an assignment rule is TENANT OPERATING POLICY (who receives which leads). Every write
// here appends a version through the ONE appender (lib/kernel/tenant-policy.ts, m696): key
// `assignment_rule:<id>`, value the rule's policy columns, null once deleted. The tenant is the
// session's (requireAdmin above), the actor the session user. A lost version is reported, never silent.
const RULE_POLICY_COLS = "id, brokerage_id, name, rule_type, conditions, agent_ids, team_id, priority, is_active"
async function versionRule(
  svc: ReturnType<typeof createServiceClient>,
  args: { brokerageId: string; ruleId: string; previous: Record<string, unknown> | null; value: Record<string, unknown> | null; userId: string; reason: string; restoredFrom?: { policyKey: string; version: number } | null },
): Promise<void> {
  const v = await appendTenantPolicyVersion(svc, {
    brokerageId: args.brokerageId, policyKey: assignmentRulePolicyKey(args.ruleId),
    value: assignmentRulePolicyValue(args.value),
    // R5 (wave 102.1): a rule RESTORED from a deleted rule's history is a NEW rule (new id) whose v1
    // `previous` names the deleted key and version it came from — never the old id resurrected.
    previous: args.restoredFrom ? { restored_from: args.restoredFrom.policyKey, restored_from_version: args.restoredFrom.version } : assignmentRulePolicyValue(args.previous),
    actor: { type: "user", userId: args.userId, reason: args.reason },
  })
  if (!v.ok) console.error(`[assignment-rules] policy version not recorded for ${args.ruleId}: ${v.error}`)
}

// TOMBSTONE (lane 91D2, §1.1 / §6 one vocabulary). A file-local
// `RULE_TYPES = new Set(["round_robin","load_balance","geo_based","specialization"])`
// stood here — a second spelling of the rule-type vocabulary, one value SHORT:
// it refused `manual`, which the matcher routes ("Assigns nobody. The lead waits
// for a person"), the admin page labels, and the live assignment_rules.rule_type
// CHECK admits (scripts/check-vocabularies.ts). So the ONE write path could not
// save a rule the rest of the system already understood. Survivor:
// lib/lead-assignment/rule-matcher.ts:31 (`RULE_TYPES`) via `isRuleType`.

async function requireAdmin(): Promise<
  | { ok: true; brokerageId: string; userId: string; userType: string }
  | { ok: false; error: string }
> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { ok: false, error: "Unauthorized" }
  if (!isAdminOrBroker({ user_type: ctx.userType })) return { ok: false, error: "Forbidden" }
  return { ok: true, brokerageId: ctx.brokerageId, userId: ctx.userId, userType: ctx.userType }
}

export interface AssignmentRuleInput {
  /** Present → update that rule; absent → create. */
  id?: string | null
  name: string
  ruleType: string
  conditions: Record<string, unknown>
  agentIds: string[]
  teamId?: string | null
  priority: number
  isActive?: boolean
  /** R5 — set by revertPolicy when a DELETED rule is restored: creates a NEW rule whose first
   *  version's `previous` names the deleted key (`assignment_rule:<old id>`) and version. Ignored on an update. */
  restoredFrom?: { policyKey: string; version: number } | null
}

/**
 * WAVE 159 (lane 159A4, reach audit — 3 rows; Q33 "routing configuration tenant-level for the authorized admin, team-specific
 * where delegated"): the roster gate is a list of user types, not a reach. A team lead replaced another team's rule's agents
 * with their own, deactivated it, or created a rule naming another team. A rule is in a seat's reach when it names a team the
 * seat oversees (its lead; the broker of the team's office; the tenant owner) AND every agent it routes to is in that seat's
 * reach; a rule with no team routes the TENANT's leads (leads belong to the brokerage), so only a tenant-wide seat that may
 * write changes one. Judged on the row BEFORE a change and on the row it leaves. The ONE list scope
 * (lib/auth/agent-work-oversight.ts).
 */
async function ruleReach(svc: ReturnType<typeof createServiceClient>, auth: { userId: string; brokerageId: string; userType: string }) {
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const ls = await resolveAgentWorkListScope(svc, auth)
  if (!ls.ok) return { ok: false as const, error: ls.error }
  const { data: teams, error } = await svc.from("teams").select("id, location_id").eq("brokerage_id", auth.brokerageId)
  if (error) return { ok: false as const, error: "Your brokerage's teams could not be read — routing is held until they can." }
  const office = new Map(((teams ?? []) as Array<{ id: string; location_id: string | null }>).map((t) => [t.id, t.location_id ?? null]))
  const scope = ls.scope
  const allows = (rule: { team_id?: unknown; agent_ids?: unknown }): boolean => {
    if (!scope.canWrite) return false
    if (scope.kind === "tenant") return true
    const teamId = typeof rule.team_id === "string" && rule.team_id ? rule.team_id : null
    if (!teamId || !agentWorkInListScope(scope, { teamId, locationId: office.get(teamId) ?? null })) return false
    const ids = Array.isArray(rule.agent_ids) ? (rule.agent_ids as unknown[]).filter((x): x is string => typeof x === "string") : []
    return ids.every((a) => scope.agentIds.includes(a))
  }
  return { ok: true as const, allows }
}
const RULE_OUT_OF_REACH = "This routing rule reaches a team or agent outside your oversight — the tenant owner can change it"

/** Verify a rule id belongs to the caller's brokerage before mutating it — and return the row it
 *  had (the `previous` of the version the write appends). */
async function ruleBelongsToBrokerage(svc: ReturnType<typeof createServiceClient>, ruleId: string, brokerageId: string): Promise<Record<string, unknown> | null> {
  const { data } = await svc.from("assignment_rules").select(RULE_POLICY_COLS).eq("id", ruleId).maybeSingle()
  return data && (data as { brokerage_id: string }).brokerage_id === brokerageId ? (data as Record<string, unknown>) : null
}

export async function saveAssignmentRuleAction(
  input: AssignmentRuleInput,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const auth = await requireAdmin()
  if (!auth.ok) return auth

  const name = (input.name ?? "").trim()
  if (!name) return { ok: false, error: "Rule name is required" }
  if (!isRuleType(input.ruleType)) return { ok: false, error: `Invalid rule type: ${input.ruleType}` }
  const priority = Number.isFinite(input.priority) ? Math.round(input.priority) : 10
  const agentIds = Array.isArray(input.agentIds) ? input.agentIds.filter((x) => typeof x === "string") : []
  const teamId = input.teamId?.trim() || null

  const svc = createServiceClient()
  const reach = await ruleReach(svc, auth)
  if (!reach.ok) return reach
  if (!reach.allows({ team_id: teamId, agent_ids: agentIds })) return { ok: false, error: RULE_OUT_OF_REACH }

  // brokerage_id is ALWAYS pinned to the caller's own tenant — never trusted from
  // the client — so a rule can't be created/moved onto another brokerage.
  const payload = {
    brokerage_id: auth.brokerageId,
    name,
    rule_type: input.ruleType,
    conditions: input.conditions ?? {},
    agent_ids: agentIds,
    team_id: teamId,
    priority,
    is_active: input.isActive ?? true,
  }

  if (input.id) {
    const previous = await ruleBelongsToBrokerage(svc, input.id, auth.brokerageId)
    if (!previous) {
      return { ok: false, error: "Rule not found for this brokerage" }
    }
    if (!reach.allows(previous)) return { ok: false, error: RULE_OUT_OF_REACH }
    const { error } = await svc.from("assignment_rules").update(payload).eq("id", input.id)
    if (error) return { ok: false, error: error.message }
    await versionRule(svc, { brokerageId: auth.brokerageId, ruleId: input.id, previous, value: payload, userId: auth.userId, reason: "assignment rule saved" })
    revalidatePath("/dashboard/admin/assignment-rules")
    return { ok: true, id: input.id }
  }

  const { data, error } = await svc
    .from("assignment_rules")
    .insert({ ...payload, times_triggered: 0, created_by: auth.userId })
    .select("id")
    .single()
  if (error) return { ok: false, error: error.message }
  const newId = (data as { id: string }).id
  const restoredFrom = input.restoredFrom && /^assignment_rule:/.test(input.restoredFrom.policyKey) && Number.isInteger(input.restoredFrom.version) ? input.restoredFrom : null
  await versionRule(svc, {
    brokerageId: auth.brokerageId, ruleId: newId, previous: null, value: payload, userId: auth.userId,
    reason: restoredFrom ? `assignment rule restored from ${restoredFrom.policyKey} v${restoredFrom.version}` : "assignment rule created",
    restoredFrom,
  })
  revalidatePath("/dashboard/admin/assignment-rules")
  return { ok: true, id: newId }
}

export async function toggleAssignmentRuleAction(
  ruleId: string,
  isActive: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await requireAdmin()
  if (!auth.ok) return auth
  const svc = createServiceClient()
  const previous = await ruleBelongsToBrokerage(svc, ruleId, auth.brokerageId)
  if (!previous) {
    return { ok: false, error: "Rule not found for this brokerage" }
  }
  const reach = await ruleReach(svc, auth)
  if (!reach.ok) return reach
  if (!reach.allows(previous)) return { ok: false, error: RULE_OUT_OF_REACH }
  const { error } = await svc.from("assignment_rules").update({ is_active: isActive }).eq("id", ruleId)
  if (error) return { ok: false, error: error.message }
  await versionRule(svc, { brokerageId: auth.brokerageId, ruleId, previous, value: { ...previous, is_active: isActive }, userId: auth.userId, reason: `assignment rule ${isActive ? "activated" : "deactivated"}` })
  revalidatePath("/dashboard/admin/assignment-rules")
  return { ok: true }
}

export async function deleteAssignmentRuleAction(
  ruleId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const auth = await requireAdmin()
  if (!auth.ok) return auth
  const svc = createServiceClient()
  const previous = await ruleBelongsToBrokerage(svc, ruleId, auth.brokerageId)
  if (!previous) {
    return { ok: false, error: "Rule not found for this brokerage" }
  }
  const reach = await ruleReach(svc, auth)
  if (!reach.ok) return reach
  if (!reach.allows(previous)) return { ok: false, error: RULE_OUT_OF_REACH }
  // .select() + count: a DELETE matching nothing also resolves (CLAUDE.md §3).
  const { data: deleted, error } = await svc.from("assignment_rules").delete().eq("id", ruleId).eq("brokerage_id", auth.brokerageId).select("id")
  if (error) return { ok: false, error: error.message }
  if (!Array.isArray(deleted) || deleted.length !== 1) return { ok: false, error: "Rule not found for this brokerage" }
  await versionRule(svc, { brokerageId: auth.brokerageId, ruleId, previous, value: null, userId: auth.userId, reason: "assignment rule deleted" })
  revalidatePath("/dashboard/admin/assignment-rules")
  return { ok: true }
}

/**
 * THE PREVIEW'S "NO RULE MATCHED" ANSWER, NAMED (wave 159 round QZ, lane FQ5 — the review: "Preview routing does not name the
 * agent who would receive the test contact"). Asks the SAME resolver the assignment engine runs when no rule fires —
 * lib/lead-assignment/default-assignment.ts assignByDefaultMethod (step 5 of resolveAgentForContact, over the tenant's active
 * agents) — with the test contact's hints, and returns the agent it would pick, by name, with the resolver's own reason.
 * READ ONLY: assignByDefaultMethod and the capacity pick it calls read the roster, the setting and the workload and write
 * nothing. Tenant from the SESSION (requireAdmin); nothing about the tenant is taken from the caller.
 */
export async function previewFallbackAssigneeAction(input: {
  leadScore?: number | null
  zip?: string | null
  source?: string | null
  urgency?: string | null
}): Promise<
  | { ok: true; agentName: string | null; method: string; reason: string | null; held: boolean }
  | { ok: false; error: string }
> {
  const auth = await requireAdmin()
  if (!auth.ok) return auth
  const svc = createServiceClient()
  const clean = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 64) : null)
  const { assignByDefaultMethod } = await import("@/lib/lead-assignment/default-assignment")
  const r = await assignByDefaultMethod(svc, auth.brokerageId, {
    lead_score: typeof input?.leadScore === "number" && Number.isFinite(input.leadScore) ? input.leadScore : null,
    property_zip_code: clean(input?.zip),
    source: clean(input?.source),
    urgency_level: clean(input?.urgency),
  })
  if (r.error) return { ok: false, error: `The default assignment could not be worked out: ${r.error}` }
  if (!r.agentId) return { ok: true, agentName: null, method: r.method, reason: r.reason ?? null, held: r.held }
  // The agent's person, tenant-pinned (agents.id is not a users.id — CLAUDE.md §3: cross via agents.user_id).
  const { data, error } = await svc
    .from("agents")
    .select("id, users!user_id ( first_name, last_name )")
    .eq("id", r.agentId)
    .eq("brokerage_id", auth.brokerageId)
    .maybeSingle()
  if (error) return { ok: false, error: "The chosen agent's name could not be read." }
  const u = (data as { users?: { first_name?: string | null; last_name?: string | null } | null } | null)?.users
  const name = [u?.first_name, u?.last_name].filter(Boolean).join(" ").trim()
  return { ok: true, agentName: name || "an unnamed agent", method: r.method, reason: r.reason ?? null, held: r.held }
}
