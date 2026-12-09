// lib/auth/deal-work-ownership.ts
// ─────────────────────────────────────────────────────────────────────────────
// WHO OWNS WHICH WORK ON A DEAL — STAGE-AWARE, FROM THE ASSIGNMENTS THAT ALREADY EXIST (wave 153, lane 153C; directive §153C C1).
//
// Owner (verbatim, 2026-11-14): "when there is an offer, listing or transaction, the agetn takes charge and a transaction
// coordinator can see and assist active listings and transactions, and compliance can review/make notes etc on listings and
// transactions. when the transaction is closing and goes through a compliance review, they take charge of approving …"
//
// NO NEW USER TYPES, NO NEW ROLES. Every input is an existing fact:
//   · the OWNING AGENT       transactions.agent_id (an agents.id — crossed from the session via agents.user_id, CLAUDE.md §3)
//   · the ASSISTING TC       transactions.coordinator_id / transaction_assignments.coordinator_id → an ACTIVE
//                            transaction_coordinators row's user_id. WAVE 159 RESUME (lane 159A0, owner ruling OC-5, ADDENDUM §E:
//                            "A named transaction coordinator … may read/work the … Deals explicitly assigned to them, no adjacent
//                            team/office"): a bare `tc` seat or grant no longer earns the role on every deal of the tenant — the
//                            explicit assignment is the only basis, as the deal desk (lib/transactions/role-guard.ts) now asks it.
//   · COMPLIANCE             users.user_type / grant `compliance_officer`
//   · TENANT ADMINS          the operational roster TENANT_ADMIN_USER_TYPES by NAMED SUBTRACTION (minus team_lead, minus
//                            compliance_officer — both answered separately), never a retyped list (CLAUDE.md §4)
//   · the TEAM LEAD          teams.team_lead_id of the deal agent's team (a team is a mini brokerage — its own board only)
//   · ACTIVE                 lib/enrichment/deal-vocabulary.ts isTransactionLive (the one active-deal predicate)
//
// WHAT EACH MAY DO (the rule — pure, so a panel, a door and a proof read the same answer):
//   owning agent    representation, negotiation, client response, governing decisions (actAsAgent) on ITS active deal; assists, flags
//   assisting TC    reads; on an ACTIVE deal assists (tasks, documents, follow-ups) and flags — NEVER acts as the agent or broker
//   compliance      inspects and ANNOTATES throughout (closed deals too), flags, verifies lender evidence, controls closing approval —
//                   on the deals inside their compliance grant (wave 159 round Y, lane Y6: office-aware like the tenant admin)
//   tenant admin    reads, assists, annotates, flags, verifies, closing approval — never acts AS the agent (impersonation is the
//                   separate support seam, CLAUDE.md §5)
//   team lead       reads, assists and flags on its own team's deals — no closing approval (a team board, not the brokerage's)
//   anyone else     nothing (vendors, lenders and title reach only their OWN documents through lib/kernel/portal-auth.ts)
// Capabilities are a UNION over every role the person holds on the deal (one person may carry several seats — the solo
// tenant's second seat is the designed case).

import type { SupabaseClient } from "@supabase/supabase-js"
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { isTransactionLive } from "@/lib/enrichment/deal-vocabulary"

type DealWorkRole = "owning_agent" | "compliance_reviewer" | "tenant_admin" | "team_lead" | "assisting_tc" | "none"

interface DealWorkCapabilities {
  read: boolean
  /** tasks, documents, follow-ups, recording what a lender said */
  assist: boolean
  /** raise a problem to the agent / compliance */
  flag: boolean
  /** persisted compliance review notes */
  annotate: boolean
  /** representation, negotiation, client response, governing deal decisions — the agent's alone */
  actAsAgent: boolean
  /** final closing-compliance approve / hold / reject */
  closingApproval: boolean
  /** verify a reported lender fact with the lender's written evidence */
  verifyLenderEvidence: boolean
}

interface DealWorkAccess {
  role: DealWorkRole
  roles: DealWorkRole[]
  capabilities: DealWorkCapabilities
  dealActive: boolean
  /** one plain line naming what this person owns on the deal */
  summary: string
}

/** The tenant admin seats that answer as "tenant admin" here: the roster MINUS team_lead and compliance_officer (named subtraction). */
const DEAL_ADMIN_USER_TYPES: ReadonlySet<string> = new Set([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead" && t !== "compliance_officer"))

const NONE: DealWorkCapabilities = { read: false, assist: false, flag: false, annotate: false, actAsAgent: false, closingApproval: false, verifyLenderEvidence: false }

const SUMMARY: Record<DealWorkRole, string> = {
  owning_agent: "You lead this deal: representation, negotiation, client responses and the deal's decisions are yours.",
  compliance_reviewer: "You review this deal: inspect documents and terms, add review notes, and decide the closing compliance approval.",
  tenant_admin: "You oversee this deal for the account: review, assist, add notes and decide closing approval. The agent leads the client side.",
  team_lead: "This deal is on your team's board: you can review, assist and flag. The agent leads it.",
  assisting_tc: "You coordinate this deal: tasks, documents and follow-ups, and you can flag problems. The agent leads the client side and its decisions.",
  none: "You do not have access to this deal.",
}

/** PURE — the stage-aware work ownership on ONE deal. */
export function resolveDealWork(input: {
  sameTenant: boolean
  userType: string | null
  grantedRoles: readonly string[]
  isOwningAgent: boolean
  isAssignedTc: boolean
  isTeamLeadOfDealAgent: boolean
  dealStatus: string | null
  dealStage: string | null
  /** wave 158 (lane 158A): the deal sits in an office outside this admin's recorded office scope (owner 2026-12-03, "brokers
   *  should be per location") — the tenant_admin role is then not held on it. Omitted = in scope (single-office tenants). */
  adminOutOfOfficeScope?: boolean
  /** wave 159 round Y (lane Y6, G159-N13 — addendum §2D "under the correct tenant and brokerage jurisdiction … refuse
   *  cross-location access"): the deal sits outside this compliance officer's recorded compliance grant (the same placement
   *  lib/auth/agent-work-oversight.ts placeInGrant makes for a compliance write) — the compliance_reviewer role is then not held
   *  on it, exactly as adminOutOfOfficeScope withholds tenant_admin. Omitted = in scope (single-office tenants, tenant grants). */
  complianceOutOfOfficeScope?: boolean
}): DealWorkAccess {
  const dealActive = isTransactionLive({ status: input.dealStatus, stage: input.dealStage })
  if (!input.sameTenant) return { role: "none", roles: [], capabilities: NONE, dealActive, summary: SUMMARY.none }
  const held = new Set([String(input.userType ?? "").toLowerCase(), ...input.grantedRoles.map((r) => String(r).toLowerCase())].filter(Boolean))
  const roles: DealWorkRole[] = []
  if (input.isOwningAgent) roles.push("owning_agent")
  if (held.has("compliance_officer") && !input.complianceOutOfOfficeScope) roles.push("compliance_reviewer")
  if ([...held].some((r) => DEAL_ADMIN_USER_TYPES.has(r)) && !input.adminOutOfOfficeScope) roles.push("tenant_admin")
  if (input.isTeamLeadOfDealAgent) roles.push("team_lead")
  if (input.isAssignedTc) roles.push("assisting_tc")
  if (roles.length === 0) return { role: "none", roles: [], capabilities: NONE, dealActive, summary: SUMMARY.none }

  const cap: DealWorkCapabilities = { ...NONE }
  for (const r of roles) {
    cap.read = true
    cap.flag = true
    if (r === "owning_agent") { cap.actAsAgent = cap.actAsAgent || dealActive; cap.assist = cap.assist || dealActive }
    if (r === "assisting_tc" || r === "team_lead") cap.assist = cap.assist || dealActive
    if (r === "compliance_reviewer") { cap.annotate = true; cap.closingApproval = true; cap.verifyLenderEvidence = true }
    if (r === "tenant_admin") { cap.annotate = true; cap.closingApproval = true; cap.verifyLenderEvidence = true; cap.assist = cap.assist || dealActive }
  }
  return { role: roles[0], roles, capabilities: cap, dealActive, summary: SUMMARY[roles[0]] }
}

type Svc = SupabaseClient<any, any, any>

/**
 * Read the facts resolveDealWork needs for the SESSION user on one deal — tenant-pinned, every error read. A refused read FAILS
 * CLOSED (ok:false; the caller refuses), and a deal outside the caller's tenant answers `none`, never another tenant's facts.
 */
export async function loadDealWorkAccess(svc: Svc, input: { userId: string; brokerageId: string; userType: string | null; transactionId: string }): Promise<
  // WAVE 157 (lane 157R.1, owner ruling D02): `assignedTc` is the EXPLICIT assignment fact alone (the caller's
  // transaction_coordinators row named by transactions.coordinator_id or a transaction_assignments row). Since wave 159
  // (lane 159A0, OC-5) the `assisting_tc` role rests on this same fact alone — a bare `tc` seat earns neither (proof:
  // scripts/wave159-a0-guard.ts §7 BARE-TC). "Explicitly assigned staff" may prepare the deal's seller net sheet.
  { ok: true; access: DealWorkAccess; deal: { id: string; agentId: string | null; status: string | null; stage: string | null }; assignedTc: boolean } | { ok: false; error: string }
> {
  const { userId, brokerageId, transactionId } = input
  if (!userId || !brokerageId || !transactionId) return { ok: false, error: "the caller and the deal are required" }
  const { data: tx, error: txErr } = await svc.from("transactions").select("id, brokerage_id, agent_id, buyer_agent_id, seller_agent_id, coordinator_id, status, stage").eq("id", transactionId).eq("brokerage_id", brokerageId).maybeSingle()
  if (txErr) return { ok: false, error: `the deal could not be read: ${txErr.message}` }
  if (!tx) {
    const access = resolveDealWork({ sameTenant: false, userType: input.userType, grantedRoles: [], isOwningAgent: false, isAssignedTc: false, isTeamLeadOfDealAgent: false, dealStatus: null, dealStage: null })
    return { ok: true, access, deal: { id: transactionId, agentId: null, status: null, stage: null }, assignedTc: false }
  }
  const t = tx as { id: string; agent_id: string | null; buyer_agent_id?: string | null; seller_agent_id?: string | null; coordinator_id: string | null; status: string | null; stage: string | null }
  // This person's coordinator rows come from the ONE coordinator crossing (agent-work-oversight.ts, the same read
  // resolveAssignedWork makes): tenant-pinned, and an INACTIVE coordinator row assigns nothing.
  const { resolveCoordinatorRecordIdsForUser, readLiveAssignmentRows } = await import("@/lib/auth/agent-work-oversight")
  const [meAgent, meTc, grants, assigned] = await Promise.all([
    svc.from("agents").select("id").eq("user_id", userId).eq("brokerage_id", brokerageId).maybeSingle(),
    resolveCoordinatorRecordIdsForUser(svc, brokerageId, userId),
    svc.from("user_role_assignments").select("role, brokerage_id").eq("user_id", userId),
    // ENDED rows admit nobody (wave 159 round Y follow-up, Y5): the ONE live-assignment read, lib/auth/agent-work-oversight.ts.
    readLiveAssignmentRows(svc, brokerageId, { transactionIds: [transactionId] }),
  ])
  for (const r of [meAgent, grants]) if (r.error) return { ok: false, error: `the deal roles could not be read: ${r.error.message}` }
  if (!assigned.ok) return { ok: false, error: `the deal roles could not be read: ${assigned.error}` }
  if (!meTc.ok) return { ok: false, error: `the deal roles could not be read: ${meTc.error}` }
  const myAgentId = ((meAgent.data ?? null) as { id?: string } | null)?.id ?? null
  const myTcIds = new Set(meTc.coordinatorIds)
  const assignedTcIds = new Set([t.coordinator_id, ...assigned.rows.map((r) => r.coordinator_id)].filter((x): x is string => !!x))
  const grantedRoles = ((grants.data ?? []) as Array<{ role: string | null; brokerage_id: string | null }>).filter((g) => g.brokerage_id === brokerageId && g.role).map((g) => String(g.role))

  // ONE DEAL ROSTER (wave 156, lane 156E). "Is this person an agent ON the deal" is the deal desk's own definition
  // (lib/transactions/role-guard.ts agentsOnDeal — every side: agent_id, buyer_agent_id, seller_agent_id, as decideDealDesk reads
  // them). This file admitted only agent_id, so the buyer-side and seller-side agents the desk lets WORK the deal read "You do
  // not have access" here; and the team lead of the buyer- or seller-side agent's team, whom the desk admits (its "led_team"),
  // was refused too. The team anchor stays this file's (agents.team_id → teams.team_lead_id): the desk's own team step
  // (lib/teams/team-scope.ts) is server-only and this rule is also loaded by pure proofs. test:deal-desk §H round 2 drives the
  // closing concierge against decideDealDesk for 18 seats and fails on any disagreement — that is what holds the two together.
  const { agentsOnDeal } = await import("@/lib/transactions/role-guard")
  const sides = agentsOnDeal(t)
  const isOwningAgent = !!myAgentId && sides.includes(myAgentId)
  let isTeamLeadOfDealAgent = false
  if (!isOwningAgent && sides.length > 0) {
    const { data: sideAgents, error: daErr } = await svc.from("agents").select("team_id").in("id", sides).eq("brokerage_id", brokerageId)
    if (daErr) return { ok: false, error: `the deal agents' teams could not be read: ${daErr.message}` }
    const teamIds = [...new Set(((sideAgents ?? []) as Array<{ team_id?: string | null }>).map((a) => a.team_id).filter((x): x is string => !!x))]
    if (teamIds.length > 0) {
      const { data: teams, error: tErr } = await svc.from("teams").select("team_lead_id").in("id", teamIds).eq("brokerage_id", brokerageId)
      if (tErr) return { ok: false, error: `the deal agents' teams could not be read: ${tErr.message}` }
      isTeamLeadOfDealAgent = ((teams ?? []) as Array<{ team_lead_id?: string | null }>).some((x) => x.team_lead_id === userId)
    }
  }
  const assignedTc = [...myTcIds].some((id) => assignedTcIds.has(id))
  // OFFICE SCOPE (wave 158, lane 158A): a tenant admin's oversight of THIS deal is judged by the one record-gate scope
  // (lib/kernel/resolve-user-office.ts resolveRecordGateScope) against the deal agent's office. Fewer than two offices, or a
  // tenant leadership grant = tenant-wide (today's behaviour). Any refused read fails closed.
  // WAVE 159 ROUND Y (lane Y6, G159-N13): the compliance officer's reviewer role on THIS deal is judged by the SAME record-gate
  // scope against the SAME placement (the deal's primary agent's office) — the rule lib/auth/agent-work-oversight.ts placeInGrant
  // applies to the officer's writes and lib/transactions/role-guard.ts decideDealDesk to their work. It was tenant-wide.
  let adminOutOfOfficeScope = false
  let complianceOutOfOfficeScope = false
  const heldSeats = [String(input.userType ?? "").toLowerCase(), ...grantedRoles.map((r) => r.toLowerCase())]
  const asAdmin = heldSeats.some((r) => DEAL_ADMIN_USER_TYPES.has(r))
  const asCompliance = heldSeats.includes("compliance_officer")
  if (asAdmin || asCompliance) {
    const { resolveRecordGateScope, resolveRecordOffice, recordInScope } = await import("@/lib/kernel/resolve-user-office")
    const gate = await resolveRecordGateScope(svc, { userId, brokerageId })
    if (!gate.ok) return { ok: false, error: `your office assignment could not be read: ${gate.error}` }
    if (gate.scope.kind !== "tenant") {
      const office = await resolveRecordOffice(svc, brokerageId, { agentId: t.agent_id ?? sides[0] ?? null })
      if (!office.ok) return { ok: false, error: `the deal's office could not be read: ${office.error}` }
      const inScope = recordInScope(gate.scope, { locationId: office.locationId, teamId: office.teamId, ownWork: isOwningAgent })
      adminOutOfOfficeScope = asAdmin && !inScope
      complianceOutOfOfficeScope = asCompliance && !inScope
    }
  }
  const access = resolveDealWork({
    sameTenant: true, userType: input.userType, grantedRoles,
    isOwningAgent,
    isAssignedTc: assignedTc,
    isTeamLeadOfDealAgent, dealStatus: t.status, dealStage: t.stage,
    adminOutOfOfficeScope,
    complianceOutOfOfficeScope,
  })
  return { ok: true, access, deal: { id: t.id, agentId: t.agent_id, status: t.status, stage: t.stage }, assignedTc }
}
