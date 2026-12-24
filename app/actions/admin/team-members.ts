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


/** A deal whose team of record a membership re-dating changed (correctTeamMembershipDates, MN2b P2-4). */
export interface ChangedDeal { transactionId: string; asOf: string; propertyAddress: string | null; before: string; after: string; paymentRecorded: boolean }

export interface TeamMemberRow {
  id: string
  agent_id: string
  role: string | null
  split_percent: number
  source_of_funds: string
  is_active: boolean
  /** The membership's dated window (team_members.effective_from / effective_to) — what decides a deal's team of record. */
  effective_from: string | null
  effective_to: string | null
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

/** List a team's active members (with the agent's display name). Brokerage-scoped; the team must be in the caller's reach.
 *  `includeEnded` also lists the memberships that have ended (is_active false) — the rows whose END date a finance admin may need
 *  to correct (wave 159 Dec 23 round B, lane MN2 — P1-1). */
export async function listTeamMembers(teamId: string, opts?: { includeEnded?: boolean }): Promise<{ ok: true; rows: TeamMemberRow[] } | { ok: false; error: string }> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { ok: false, error: "Unauthorized" }
  const svc = createServiceClient()
  const reach = await teamInReach(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, teamId, "read")
  if (!reach.ok) return reach
  const { data: team } = await svc.from("teams").select("id").eq("id", teamId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (!team) return { ok: false, error: "Team not found" }
  const memberQuery = svc.from("team_members")
    .select("id, agent_id, role, split_percent, source_of_funds, is_active, effective_from, effective_to")
    .eq("team_id", teamId).eq("brokerage_id", ctx.brokerageId)
  const { data: members, error: membersErr } = await (opts?.includeEnded === true ? memberQuery : memberQuery.eq("is_active", true))
  if (membersErr) return { ok: false, error: "The team's members could not be read — nothing is shown until they can." }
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

/**
 * CORRECT A MEMBERSHIP'S DATES — the door a team-of-record hold names (wave 159 Dec 23 round B, lane MN2 — independent review A,
 * P1-1). lib/commission/agreement-terms.ts resolveTeamOfRecord decides a deal's team from the agent's DATED membership on the
 * deal's date, and HOLDS a final calculation and its payout when two records disagree, when two dated rows overlap, or when an
 * open-ended row names a team the agent has left (a move made before 43ec87b58 never ended the old row). Nothing could edit those
 * dates: removeTeamMember only ends a row TODAY, which still covers every earlier deal. This is the person's door.
 *
 * GATE (the existing door's, narrowed to money): the tenant is the SESSION's; only the brokerage's finance admin (the books'
 * keepers — a team lead is an interested party to its own team's money and is refused); the team must be in the caller's office
 * reach (teamInReach 'write') and so must the agent. Dates are YYYY-MM-DD, the start is required, the end is optional (open) and
 * never before the start; a reason is required. is_active follows the end date (ended on or before today → inactive), the pair
 * removeTeamMember already keeps together. The write is a compare-and-set on the dates as read, scoped to the row's id, tenant
 * and team, and COUNTED (0 rows = someone changed it first — nothing saved). One FINANCIAL receipt on the action ledger
 * (ledgerSessionAction → withActionLedger) carries who, why, and the dates before and after. Recalculate the deal afterwards.
 * MN2b (review B): a correction that would make two of the agent's rows on this team overlap is refused (P1-2 — the split would be
 * paid twice); re-activating an ended row runs addTeamMember's cap check (validateTeamMember); and the answer NAMES every
 * already-calculated deal whose team of record the re-dating changed (P2-4), a deal with a recorded payment marked as keeping the
 * routing frozen at that payment. A finance admin re-saving the dates as they stand CONFIRMS them: resolveTeamOfRecord reads the
 * receipt as a person's decision on a row whose team the agent has since left.
 * MN3 (review FIX2 P2-6): a receipt settles only what it changed. Re-saving only the START says nothing about when the agent left,
 * so it settles no deal a stale end covers; the answer says so. An open end a person set or confirmed speaks for deals up to the
 * day of the receipt, never later ones (resolveTeamOfRecord reads the receipt that way).
 */
export async function correctTeamMembershipDates(input: {
  memberId: string
  effectiveFrom: string
  effectiveTo: string | null
  reason: string
}): Promise<{ ok: true; isActive: boolean; changedDeals: ChangedDeal[]; note: string } | { ok: false; error: string }> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId || !ctx.userId) return { ok: false, error: "Unauthorized" }
  if (!isBrokerageFinanceAdmin({ user_type: ctx.userType })) {
    return { ok: false, error: "Only the brokerage's finance admin corrects a membership's dates — they decide which team is paid on a deal." }
  }
  const YMD = /^\d{4}-\d{2}-\d{2}$/
  const from = String(input.effectiveFrom ?? "").trim()
  const to = input.effectiveTo === null || input.effectiveTo === undefined || String(input.effectiveTo).trim() === "" ? null : String(input.effectiveTo).trim()
  if (!YMD.test(from) || !Number.isFinite(Date.parse(`${from}T00:00:00Z`))) return { ok: false, error: "Give the membership's start date as YYYY-MM-DD — nothing was saved." }
  if (to !== null && (!YMD.test(to) || !Number.isFinite(Date.parse(`${to}T00:00:00Z`)))) return { ok: false, error: "Give the membership's end date as YYYY-MM-DD, or leave it empty — nothing was saved." }
  if (to !== null && to < from) return { ok: false, error: "A membership cannot end before it starts — nothing was saved." }
  const reason = String(input.reason ?? "").trim().slice(0, 500)
  if (reason.length < 5) return { ok: false, error: "Say why the dates are corrected (for example, the date the agent moved teams) — nothing was saved." }

  const svc = createServiceClient()
  const { data: row, error: readErr } = await svc.from("team_members")
    .select("id, team_id, agent_id, effective_from, effective_to, is_active, split_percent, source_of_funds").eq("id", input.memberId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (readErr) return { ok: false, error: "The membership could not be read — nothing was saved." }
  if (!row) return { ok: false, error: "Member not found in your brokerage" }
  const before = row as { id: string; team_id: string; agent_id: string; effective_from: string | null; effective_to: string | null; is_active: boolean | null; split_percent: number | null; source_of_funds: string | null }
  const reach = await teamInReach(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, before.team_id, "write")
  if (!reach.ok) return reach
  if (!reach.agentInReach(before.agent_id)) return { ok: false, error: "That agent is outside your oversight — the tenant owner corrects this membership" }

  const today = new Date().toISOString().slice(0, 10)
  const isActive = !(to !== null && to <= today)
  const asRead = (v: string | null) => (typeof v === "string" && v.length >= 10 ? v.slice(0, 10) : null)

  // MN2b (review B P1-2): ONE membership of an agent on a team per day. Two rows of the same agent on the same team in force on
  // one deal date pay the member split twice (lib/commission/waterfall/08-team-split.ts pays each row; agreement-terms.ts
  // resolveTeamOfRecord now holds such a pair by name) — so a correction that makes this row overlap another of the agent's rows
  // on this team is refused. (Live, team_members_unique (agent_id, team_id) allows one row per pair; this holds without it.)
  const { data: siblings, error: sibErr } = await svc.from("team_members").select("id, effective_from, effective_to")
    .eq("brokerage_id", ctx.brokerageId).eq("agent_id", before.agent_id).eq("team_id", before.team_id).neq("id", before.id)
  if (sibErr) return { ok: false, error: "The agent's other memberships on this team could not be read — nothing was saved." }
  const overlap = ((siblings ?? []) as Array<{ id: string; effective_from: string | null; effective_to: string | null }>).find((o) => {
    const of = asRead(o.effective_from), ot = asRead(o.effective_to)
    return (ot === null || from <= ot) && (to === null || (of ?? "0000-00-00") <= to)
  })
  if (overlap) return { ok: false, error: `These dates overlap the agent's other membership on this team (${asRead(overlap.effective_from) ?? "no start"} to ${asRead(overlap.effective_to) ?? "open"}) — two memberships on one day would pay the member's split twice. End or re-date that one first. Nothing was saved.` }
  // MN2b (review B P1-2): RE-ACTIVATING a row (clearing or moving its end date past today) seats the agent's split again, so it
  // runs the same cap check addTeamMember runs (lib/teams/membership.ts validateTeamMember over agentFundedTotal) — one rule.
  if (before.is_active === false && isActive) {
    const { data: active, error: actErr } = await svc.from("team_members").select("split_percent, source_of_funds, is_active, agent_id")
      .eq("brokerage_id", ctx.brokerageId).eq("team_id", before.team_id).eq("is_active", true)
    if (actErr) return { ok: false, error: "The team's current splits could not be read — nothing was saved." }
    const existingFunded = agentFundedTotal(((active ?? []) as Array<{ split_percent: number; source_of_funds: string; is_active: boolean; agent_id: string }>).filter((m) => m.agent_id !== before.agent_id))
    if (!isSourceOfFunds(before.source_of_funds)) return { ok: false, error: "This membership's source of funds is not one the team can pay — nothing was saved." }
    const v = validateTeamMember({ splitPercent: Number(before.split_percent ?? 0), sourceOfFunds: before.source_of_funds, existingAgentFundedPct: existingFunded })
    if (!v.ok) return { ok: false, error: `Re-activating this membership would break the team's split cap: ${v.error ?? "invalid split"}. Nothing was saved.` }
  }

  // MN2b (review B P2-4): the deals this re-dating changes are NAMED. A dated membership out-ranks a deal's first calculation, so
  // the team of record of every already-calculated deal dated inside the old or the new dates is read BEFORE the write and again
  // AFTER it, through the one resolver (lib/commission/settlement-ledger.ts agentDealsTeamOfRecord). A refused read saves nothing.
  const { agentDealsTeamOfRecord } = await import("@/lib/commission/settlement-ledger")
  const dateWindow = [{ from: asRead(before.effective_from), to: asRead(before.effective_to) }, { from, to }]
  const dealsBefore = await agentDealsTeamOfRecord(svc, { brokerageId: ctx.brokerageId, agentId: before.agent_id, window: dateWindow, today })
  if (!dealsBefore.ok) return { ok: false, error: `The agent's calculated deals could not be read, so the deals this change would move cannot be named (${dealsBefore.error}) — nothing was saved.` }

  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const lr = await ledgerSessionAction<{ ok: true; isActive: boolean } | { ok: false; error: string }>({
    brokerageId: ctx.brokerageId, action: "team.member.correct_dates", actor: { type: "user", userId: ctx.impersonatorUserId ?? ctx.userId },
    subject: { type: "team_member", id: before.id }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", reasonDetail: reason,
    detail: {
      team_id: before.team_id, agent_id: before.agent_id, reason,
      before: { effective_from: asRead(before.effective_from), effective_to: asRead(before.effective_to), is_active: before.is_active !== false },
      after: { effective_from: from, effective_to: to, is_active: isActive },
      deals_in_window: dealsBefore.deals.map((d) => ({ transaction_id: d.transactionId, as_of: d.asOf, team_id: d.teamId, held: !!d.hold, payment_recorded: d.paymentRecorded })),
    },
  }, async () => {
    let q = svc.from("team_members").update({ effective_from: from, effective_to: to, is_active: isActive })
      .eq("id", before.id).eq("brokerage_id", ctx.brokerageId as string).eq("team_id", before.team_id)
    q = before.effective_from === null ? q.is("effective_from", null) : q.eq("effective_from", before.effective_from)
    q = before.effective_to === null ? q.is("effective_to", null) : q.eq("effective_to", before.effective_to)
    const { data: changed, error } = await q.select("id")
    if (error) return { ok: false, error: `The dates were not saved: ${error.message}` }
    if (!Array.isArray(changed) || changed.length !== 1) return { ok: false, error: "The membership changed while you were editing it — reload and try again. Nothing was saved." }
    revalidatePath("/dashboard/team/members")
    revalidatePath("/dashboard/team")
    return { ok: true, isActive }
  })
  if (!("ok" in lr)) return { ok: false, error: lr.error ?? "This change was not recorded — nothing was saved" }
  if (!lr.ok) return lr
  const dealsAfter = await agentDealsTeamOfRecord(svc, { brokerageId: ctx.brokerageId, agentId: before.agent_id, window: dateWindow, today })
  if (!dealsAfter.ok) return { ok: true, isActive: lr.isActive, changedDeals: [], note: `The dates were saved, but the deals they move could not be listed (${dealsAfter.error}). Recalculate and review this agent's deals dated ${from} to ${to ?? "today"}.` }
  const teamIds = [...new Set([...dealsBefore.deals, ...dealsAfter.deals].map((d) => d.teamId).filter((x): x is string => !!x))]
  // Names only make the answer readable: a refused read names each team by its id instead (the change itself is already saved).
  const { data: teamRows, error: namesErr } = teamIds.length ? await svc.from("teams").select("id, name").eq("brokerage_id", ctx.brokerageId).in("id", teamIds) : { data: [], error: null }
  const teamName = new Map((namesErr ? [] : ((teamRows ?? []) as Array<{ id: string; name: string | null }>)).map((t) => [t.id, t.name ?? t.id]))
  const said = (d: { teamId: string | null; hold: string | null }) => (d.hold ? "held for a person" : d.teamId ? `team ${teamName.get(d.teamId) ?? d.teamId}` : "no team")
  const was = new Map(dealsBefore.deals.map((d) => [d.transactionId, d]))
  const changedDeals: ChangedDeal[] = []
  for (const d of dealsAfter.deals) {
    const b = was.get(d.transactionId)
    if (!b || (b.teamId === d.teamId && !!b.hold === !!d.hold)) continue
    changedDeals.push({ transactionId: d.transactionId, asOf: d.asOf, propertyAddress: d.propertyAddress, before: said(b), after: said(d), paymentRecorded: d.paymentRecorded })
  }
  const more = Math.max(dealsBefore.more, dealsAfter.more)
  // MN3 (review FIX2 P2-6): what this receipt settles, in words — only what it changed.
  const endChanged = asRead(before.effective_to) !== to, startChanged = asRead(before.effective_from) !== from
  const settles = !endChanged && startChanged
    ? ` Only the start date changed, so this settles nothing about when the agent left the team — a deal held for a stale end stays held until the end date is set or confirmed.`
    : !endChanged && !startChanged ? ` You confirmed both dates as they stand${to === null ? " (an open end speaks for deals up to today, never later ones)" : ""}.` : ""
  const listed = changedDeals.length === 0
    ? `No already-calculated deal changes team${more ? ` among the ${dealsAfter.deals.length} most recent in these dates (${more} older not checked)` : ""}.`
    : `${changedDeals.length} already-calculated deal${changedDeals.length === 1 ? "" : "s"} change team: ${changedDeals.map((c) => `${c.propertyAddress ?? c.transactionId} (${c.asOf}): ${c.before} → ${c.after}${c.paymentRecorded ? " — a payment is already recorded, so its payout keeps the routing frozen at that first payment" : " — recalculate it"}`).join("; ")}${more ? ` (${more} older deals in these dates not checked)` : ""}.`
  const note = `${listed}${settles}`
  return { ok: true, isActive: lr.isActive, changedDeals, note }
}
