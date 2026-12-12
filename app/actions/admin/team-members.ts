"use server"

// Team-member management — the missing WRITE path for team_members. createTeam (multi-persona.ts)
// makes a team; getTeamDashboard + the Finance commission waterfall READ team_members; but nothing
// populated it. These actions let a broker/admin/team-lead build the roster (assign agent → split %
// → source-of-funds), so the Finance Manager's split actually splits. Gated + brokerage-scoped.

import { getAgentContext } from "@/lib/identity"
import { createServiceClient } from "@/lib/supabase/service"
import { revalidatePath } from "next/cache"
import { validateTeamMember, agentFundedTotal, isSourceOfFunds, isTeamRole, type SourceOfFunds, type TeamRole } from "@/lib/teams/membership"
import { isBrokerageFinanceAdmin } from "@/lib/auth/resolve-user-role"
import { resolveLedTeamId } from "@/lib/kernel/resolve-user-team"


export interface TeamMemberRow {
  id: string
  agent_id: string
  role: string | null
  split_percent: number
  source_of_funds: string
  is_active: boolean
  agent_name: string | null
}

/**
 * WAVE 159 (lane 159A4, reach audit — 2 rows + §7.2 listTeamMembers). Two defects, one rule:
 *   · listTeamMembers had NO role gate: any seat of the tenant (an agent, a vendor) read any team's roster with every member's
 *     split and source of funds — another agent's private terms (CLAUDE.md §5).
 *   · add/remove admitted every finance admin on every team: an office-1 broker changed an office-2 team's roster and splits.
 * A team's roster is read and changed by a seat whose reach covers that team — the ONE list scope (lib/auth/agent-work-oversight.ts:
 * the tenant owner; the broker of the team's office; the team's lead; the compliance officer READS the books, m467) — or by the
 * team's recorded lead (teams.team_lead_id, the FACT m473 keys on, which also admits a lead typed 'agent'). An added agent must be
 * in reach too. Fail closed on every refused read.
 */
async function teamInReach(svc: ReturnType<typeof createServiceClient>, ctx: { userId: string | null; brokerageId: string; userType: string | null }, teamId: string, mode: "read" | "write"): Promise<{ ok: true; agentInReach: (agentId: string) => boolean } | { ok: false; error: string }> {
  if (!ctx.userId) return { ok: false, error: "Unauthorized" }
  const { data: team, error: teamErr } = await svc.from("teams").select("id, location_id").eq("id", teamId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (teamErr) return { ok: false, error: "The team could not be read — this is held until it can." }
  if (!team) return { ok: false, error: "Team not found in your brokerage" }
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const ls = await resolveAgentWorkListScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType })
  if (!ls.ok) return { ok: false, error: ls.error }
  const scope = ls.scope
  const scopeCovers = (scope.kind === "tenant" || agentWorkInListScope(scope, { teamId, locationId: (team as { location_id: string | null }).location_id ?? null })) && (mode === "read" || scope.canWrite)
  if (scopeCovers) return { ok: true, agentInReach: (agentId) => scope.kind === "tenant" || scope.agentIds.includes(agentId) }
  const led = await resolveLedTeamId(svc, ctx.userId)
  if (!led.ok) return { ok: false, error: led.error }
  if (led.teamId && led.teamId === teamId) return { ok: true, agentInReach: () => true }
  return { ok: false, error: "Forbidden — only the team's lead, or a broker who oversees its office, can see or manage its members" }
}

/** List a team's active members (with the agent's display name). Brokerage-scoped; the team must be in the caller's reach. */
export async function listTeamMembers(teamId: string): Promise<{ ok: true; rows: TeamMemberRow[] } | { ok: false; error: string }> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { ok: false, error: "Unauthorized" }
  const svc = createServiceClient()
  const reach = await teamInReach(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, teamId, "read")
  if (!reach.ok) return reach
  const { data: team } = await svc.from("teams").select("id").eq("id", teamId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (!team) return { ok: false, error: "Team not found" }
  const { data: members } = await svc.from("team_members")
    .select("id, agent_id, role, split_percent, source_of_funds, is_active")
    .eq("team_id", teamId).eq("brokerage_id", ctx.brokerageId).eq("is_active", true)
  const agentIds = (members ?? []).map((m) => m.agent_id)
  const nameByAgent = new Map<string, string>()
  if (agentIds.length > 0) {
    const { data: agents } = await svc.from("agents").select("id, users(first_name, last_name)").in("id", agentIds)
    for (const a of (agents ?? []) as Array<{ id: string; users?: Array<{ first_name?: string; last_name?: string }> | { first_name?: string; last_name?: string } | null }>) {
      const u = Array.isArray(a.users) ? a.users[0] : a.users
      nameByAgent.set(a.id, [u?.first_name, u?.last_name].filter(Boolean).join(" ") || a.id.slice(0, 8))
    }
  }
  return { ok: true, rows: (members ?? []).map((m) => ({ ...m, agent_name: nameByAgent.get(m.agent_id) ?? null })) as TeamMemberRow[] }
}

/** Add an agent to a team with a split. Broker/admin/team-lead only; brokerage-scoped; validated. */
export async function addTeamMember(input: {
  teamId: string
  agentId: string
  /** Tightened string → TeamRole (2026-08-31): the UI picker already renders from TEAM_ROLES,
   *  so only a hand-crafted request could send anything else — and this is a public endpoint,
   *  so the isTeamRole runtime check below is the real gate; the type is its compile-time echo. */
  role: TeamRole
  splitPercent: number
  sourceOfFunds: SourceOfFunds
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { ok: false, error: "Unauthorized" }
  if (!isSourceOfFunds(input.sourceOfFunds)) return { ok: false, error: "Invalid source of funds" }
  if (!isTeamRole(input.role)) return { ok: false, error: "Invalid team role" }

  const svc = createServiceClient()
  // ROSTER + MEMBER SPLIT are the team's terms (m473, owner ruling: the lead
  // "set[s] the caps and percentages of their agents"). Finance admins manage
  // any team; the LEAD manages exactly the team whose teams.team_lead_id is
  // them — the FACT, not a user_type, which also admits the live lead whose
  // user_type is 'agent'. The write below is service-client, so this gate is
  // the only gate; it mirrors m473's team_members RLS exactly.
  if (!isBrokerageFinanceAdmin({ user_type: ctx.userType })) {
    if (!ctx.userId) return { ok: false, error: "Unauthorized" }
    const led = await resolveLedTeamId(svc, ctx.userId)
    if (!led.ok) return { ok: false, error: led.error }
    if (!led.teamId || led.teamId !== input.teamId) {
      return { ok: false, error: "Forbidden — only a broker/admin or this team's lead can manage its members" }
    }
    // WAVE 159 (lane 159F3, R2B-05): seating an agent hands the lead reach over that agent's contacts (team basis of
    // assertCanActOnContact), so a lead may seat only an agent of the team's own office who is on no other team. Seating an
    // agent from another office — or poaching one off another team — is the tenant owner's or that agent's broker's call.
    const { data: ledTeam, error: ledTeamErr } = await svc.from("teams").select("location_id").eq("id", input.teamId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (ledTeamErr) return { ok: false, error: "The team could not be read — nobody was seated." }
    if (!ledTeam) return { ok: false, error: "Team not found in your brokerage" }
    const { resolveRecordOffice } = await import("@/lib/kernel/resolve-user-office")
    const agentOffice = await resolveRecordOffice(svc, ctx.brokerageId, { agentId: input.agentId })
    if (!agentOffice.ok) return { ok: false, error: "The agent's office could not be read — nobody was seated." }
    const teamLocationId: string | null = (ledTeam as { location_id: string | null }).location_id ?? null
    if (agentOffice.locationId !== teamLocationId) {
      return { ok: false, error: "That agent works in another office — the tenant owner or the agent's broker can seat them on this team" }
    }
    if (agentOffice.teamId && agentOffice.teamId !== input.teamId) {
      return { ok: false, error: "That agent is on another team — the tenant owner or the agent's broker can move them" }
    }
  } else {
    // WAVE 159 (lane 159A4): a finance admin manages the teams — and seats the agents — their office reach covers.
    const reach = await teamInReach(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, input.teamId, "write")
    if (!reach.ok) return reach
    if (!reach.agentInReach(input.agentId)) return { ok: false, error: "That agent is outside your oversight — the tenant owner can seat them on this team" }
  }
  // Verify the team + agent both belong to the caller's brokerage (no cross-tenant assignment).
  const [{ data: team }, { data: agent }] = await Promise.all([
    svc.from("teams").select("id").eq("id", input.teamId).eq("brokerage_id", ctx.brokerageId).maybeSingle(),
    svc.from("agents").select("id").eq("id", input.agentId).eq("brokerage_id", ctx.brokerageId).maybeSingle(),
  ])
  if (!team) return { ok: false, error: "Team not found in your brokerage" }
  if (!agent) return { ok: false, error: "Agent not found in your brokerage" }

  // Already an active member? (idempotent — update instead)
  const { data: existing } = await svc.from("team_members").select("id")
    .eq("team_id", input.teamId).eq("agent_id", input.agentId).eq("is_active", true).maybeSingle()

  // Cap check against the team's existing agent-funded splits.
  const { data: current } = await svc.from("team_members").select("split_percent, source_of_funds, is_active, agent_id")
    .eq("team_id", input.teamId).eq("is_active", true)
  const existingFunded = agentFundedTotal((current ?? []).filter((m) => m.agent_id !== input.agentId))
  const v = validateTeamMember({ splitPercent: input.splitPercent, sourceOfFunds: input.sourceOfFunds, existingAgentFundedPct: existingFunded })
  if (!v.ok) return { ok: false, error: v.error ?? "Invalid team member" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const sctx = { ...ctx, brokerageId: ctx.brokerageId }
  const lr = await ledgerSessionAction<{ ok: true; id: string } | { ok: false; error: string }>({ brokerageId: ctx.brokerageId, action: "team.member.add", actor: { type: "user", userId: ctx.impersonatorUserId ?? ctx.userId }, subject: { type: "team", id: input.teamId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", detail: { agent_id: input.agentId, role: input.role, split_percent: input.splitPercent, source_of_funds: input.sourceOfFunds, op: existing ? "update" : "insert" } }, async (ctx = sctx) => {

  if (existing) {
    const { error } = await svc.from("team_members")
      .update({ role: input.role, split_percent: input.splitPercent, source_of_funds: input.sourceOfFunds })
      .eq("id", existing.id)
    if (error) return { ok: false, error: error.message }
    revalidatePath("/dashboard/team")
    return { ok: true, id: existing.id }
  }

  const { data, error } = await svc.from("team_members").insert({
    team_id: input.teamId, agent_id: input.agentId, brokerage_id: ctx.brokerageId,
    role: input.role, split_percent: input.splitPercent, source_of_funds: input.sourceOfFunds,
    is_active: true, effective_from: new Date().toISOString().split("T")[0],
  }).select("id").single()
  if (error || !data) return { ok: false, error: error?.message ?? "insert failed" }
  // RELATIONSHIP GRAPH (wave 105, lane 105D): the roster row IS the strongest member_of_team evidence
  // (it carries the terms). agents.id → users.id is crossed inside the derivation (§3).
  try {
    const { deriveTeamMembershipEdge } = await import("@/lib/kernel/relationship-graph")
    const edge = await deriveTeamMembershipEdge(svc, { brokerageId: ctx.brokerageId, teamId: input.teamId, agentsId: input.agentId, source: "team_members", effectiveFrom: new Date().toISOString().split("T")[0], actorUserId: ctx.userId ?? null })
    if (edge.errors.length > 0 && !edge.degraded) console.error(`[team-members] member_of_team edge not derived: ${edge.errors.join("; ")}`)
  } catch (e) {
    console.error("[team-members] relationship edge derivation failed (non-blocking)", e)
  }
  revalidatePath("/dashboard/team")
  return { ok: true, id: (data as { id: string }).id }
  })
  return "ok" in lr ? lr : { ok: false, error: lr.error ?? "This change was not recorded — nothing was saved" }
}

/** Deactivate a team member (soft — preserves commission history). */
export async function removeTeamMember(memberId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { ok: false, error: "Unauthorized" }
  const svc = createServiceClient()
  // Same authority as adding: finance admin, or the lead of the team this
  // member row belongs to. The row is read FIRST so the refusal names the right
  // fact — and a refused read is an outage, not a denial.
  const { data: row, error: readErr } = await svc.from("team_members")
    .select("team_id").eq("id", memberId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (readErr) return { ok: false, error: `Could not read the member row: ${readErr.message}` }
  if (!row) return { ok: false, error: "Member not found in your brokerage" }
  if (!isBrokerageFinanceAdmin({ user_type: ctx.userType })) {
    if (!ctx.userId) return { ok: false, error: "Unauthorized" }
    const led = await resolveLedTeamId(svc, ctx.userId)
    if (!led.ok) return { ok: false, error: led.error }
    if (!led.teamId || led.teamId !== row.team_id) return { ok: false, error: "Forbidden" }
  } else {
    // WAVE 159 (lane 159A4): a finance admin manages the teams their office reach covers.
    const reach = await teamInReach(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, row.team_id as string, "write")
    if (!reach.ok) return reach
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const lr = await ledgerSessionAction<{ ok: true } | { ok: false; error: string }>({ brokerageId: ctx.brokerageId, action: "team.member.remove", actor: { type: "user", userId: ctx.impersonatorUserId ?? ctx.userId }, subject: { type: "team_member", id: memberId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", detail: { team_id: row.team_id } }, async () => {
  const { error } = await svc.from("team_members")
    .update({ is_active: false, effective_to: new Date().toISOString().split("T")[0] })
    .eq("id", memberId).eq("brokerage_id", ctx.brokerageId)
  if (error) return { ok: false, error: error.message }
  revalidatePath("/dashboard/team")
  return { ok: true }
  })
  return "ok" in lr ? lr : { ok: false, error: lr.error ?? "This change was not recorded — nothing was saved" }
}
