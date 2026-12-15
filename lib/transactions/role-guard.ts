import { createServiceClient } from "@/lib/supabase/service"
import type { UserRole } from "@/lib/security"
// Imported from the defining modules, not the barrel (wave 144, lane 144Z — test:proxy-graph-budget: the barrel pulls every
// sibling module into app/crm/page.tsx's graph; the same symbols, nothing else).
import { toCanonicalRoleOrDefault, toCanonicalRole } from "@/lib/security/types"
import { stageTransitionTier, TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"

export type { UserRole }

export interface RoleContext {
  userId: string
  /**
   * The user's role.  Pass either a canonical role string ('tc', 'admin', …)
   * or a legacy string ('TC', 'transaction_coordinator', …) — both are
   * normalised internally via toCanonicalRoleOrDefault().
   */
  role: UserRole | string
  brokerageId: string
  transactionId?: string
  /**
   * WAVE 159 (lane 159X2, X2-05 — 159F2 OPEN 1): what the door is about to DO on the deal. "review" (the default) admits the
   * compliance officer's tenant-wide reviewer reach (via "compliance_review"); "deal" — signing, amending, committing a party, moving
   * money — refuses it with code "compliance_review" (owner OC-4: a compliance officer reviews and corrects, never acts as a party).
   */
  act?: "review" | "deal"
}

// Resolve a raw role string from RoleContext to a canonical UserRole.
function resolveRole(ctx: RoleContext): UserRole {
  return toCanonicalRoleOrDefault(ctx.role, 'contact')
}

/** Why the deal desk refused — a CODE, so each caller can word the refusal for its own act (a stage move, a milestone, an edit). */
export type DealDeskRefusal =
  | "role_none" | "no_transaction" | "no_session_tenant" | "deal_unreadable" | "deal_not_found"
  | "no_assigned_agent" | "agent_unreadable" | "team_unreadable" | "not_your_deal"
  // wave 159 (lane 159A0): an office admin whose office scope does not hold the deal, or whose scope could not be read.
  | "outside_office" | "office_unreadable"
  // wave 159 resume (lane 159A0, owner ruling OC-5): a coordinator the deal is not assigned to, or whose assignment could not be read.
  | "not_assigned" | "assignment_unreadable"
  // wave 159 (lane 159X2, X2-05): the compliance officer's review reach asked for a party act (context.act "deal").
  | "compliance_review"

export type DealDeskDecision =
  | { allowed: true; tier: "brokerage" | "deal"; via: "seat" | "own_deal" | "led_team" | "assigned" | "compliance_review" }
  | { allowed: false; code: DealDeskRefusal; reason: string }

/**
 * THE DEAL DESK — who may WORK one deal (move its stage, complete or schedule a milestone, edit its details). ONE gate.
 *
 * It was written as the stage-transition gate (lane 93A: `canTransitionStage` below, which now only words this decision for a
 * stage move) and is generalised here (wave 155) because two other deal gates had drifted from it:
 *   · app/actions/transaction-milestones.ts took the tenant from the request BODY and proved the deal with a read on the
 *     caller's row-security client. Any seat that could READ the deal passed — and the transactions SELECT policies admit a
 *     vendor seat assigned to it, so an assigned lender / title / inspector seat could complete or reschedule its milestones.
 *   · app/actions/transactions.ts requireTransactionActor admitted the agent on the deal or the tenant-admin roster. It refused
 *     the coordinator (`tc`) who normally enters title, escrow and deadline details, and it admitted a team lead on every deal
 *     of the brokerage rather than their own and their team's.
 * Both now ask this. `context.role` is the caller's users.user_type from the SESSION, never a body value; the tenant is the
 * session's and the deal must be in it.
 *
 * THE RULE (unchanged from lane 93A; the tiers are lib/auth/resolve-user-role.ts stageTransitionTier, derived from
 * TENANT_ADMIN_USER_TYPES — never a retyped list):
 *   "brokerage" — broker / broker_owner / broker_admin / admin / compliance_officer: any deal of the tenant (office-aware
 *                 since wave 159, below). The coordinator (`tc`) is graded here but works only the deals ASSIGNED to it (OC-5).
 *   "deal"      — an agent on the deal (any side — agents.id through agents.user_id, never users.id), and a team lead for their
 *                 own deals and the deals of the team they LEAD (teams.team_lead_id).
 *   refused     — every other seat (vendor, contact, isa, support, system) and a missing user_type. FAILS CLOSED.
 *
 * WAVE 159 (lane 159A0 — the office-aware desk; audit rule 3, report Q33 (c): "the rule that asks the office, everywhere").
 * The "brokerage" tier admitted every broker, admin, broker admin and broker owner on every deal of the tenant, while
 * lib/auth/deal-work-ownership.ts loadDealWorkAccess (lane 158A) asks their office scope — so an office-1 broker worked an
 * office-2 deal through the ~45 doors that ask this desk. The roster's office admins are now judged by the ONE reach rule,
 * lib/auth/agent-work-oversight.ts assertOverseesAgentWork({ agentId }), against the deal's primary agent (agent_id, else the
 * first side — the agent loadDealWorkAccess places the deal by): a tenant leadership grant (the tenant owner) or a tenant with
 * fewer than two active offices stays tenant-wide; otherwise the deal must sit in an office / team their recorded grant names.
 * Outside it, they may still work it as its agent or as its agent's team lead (the deal tier below); a scope that cannot be
 * read REFUSES. The signature is unchanged — no caller is edited.
 *
 * WAVE 159 ROUND Y (lane Y6, G159-N13 — addendum §2D). The compliance officer was kept TENANT-WIDE here ("the reviewer of the
 * whole tenant"), so in a multi-office tenant an office-1 officer edited, completed and moved office 2's deals through every door
 * that asks this desk, while the officer's own write rail (withComplianceWrite) already placed each record in their grant. The
 * officer is now admitted (via "compliance_review") only on a deal inside their CURRENT compliance grant — the same placement
 * rule, complianceGrantReach — and is refused `outside_office` otherwise (unless the deal is their own or their led team's).
 * A tenant with fewer than two active offices, or an officer with a tenant-wide grant, is unchanged.
 *
 * WAVE 159 RESUME (lane 159A0 — owner ruling OC-5, ADDENDUM §E: "A named transaction coordinator … may read/work the Contacts,
 * Listings and Deals explicitly assigned to them, no adjacent team/office"; GATES G159-02 negative control "TC off deal").
 * The coordinator (`tc`, any legacy spelling) was admitted on EVERY deal of the tenant by seat alone. It now works only a deal
 * ASSIGNED to it — transactions.coordinator_id or a transaction_assignments row naming one of its ACTIVE
 * transaction_coordinators rows — through the ONE assignment primitive, lib/auth/agent-work-oversight.ts assertAssignedWork
 * (via "assigned", tier "deal"). Not assigned: it may still work the deal as its agent or its agent's team lead (the deal tier
 * below), else `not_assigned`. An assignment that cannot be read REFUSES (`assignment_unreadable`).
 *
 * Every read is error-checked and a refused read REFUSES (§3/§4). Runs on the service client AFTER the session is known.
 */
export async function decideDealDesk(context: RoleContext): Promise<DealDeskDecision> {
  const no = (code: DealDeskRefusal, reason: string): DealDeskDecision => ({ allowed: false, code, reason })
  const tier = stageTransitionTier(context.role)
  if (tier === "none") return no("role_none", "Your seat cannot work on transactions")
  if (!context.transactionId) return no("no_transaction", "Transaction ID required")
  if (!context.brokerageId || !context.userId) return no("no_session_tenant", "No session tenant")

  const supabase = createServiceClient()
  const { data: transaction, error: txError } = await supabase
    .from('transactions')
    .select('agent_id, buyer_agent_id, seller_agent_id')
    .eq('id', context.transactionId)
    .eq('brokerage_id', context.brokerageId)
    .maybeSingle()
  if (txError) return no("deal_unreadable", `Could not read the transaction: ${txError.message}`)
  if (!transaction) return no("deal_not_found", "Transaction not found in your brokerage")

  const t = transaction as { agent_id: string | null; buyer_agent_id: string | null; seller_agent_id: string | null }
  const dealAgentIds = agentsOnDeal(t)

  // "brokerage" tier — the coordinator on the deals ASSIGNED to it (OC-5); the roster's seats through the ONE reach rule
  // (office-aware, wave 159).
  let outsideOffice: string | null = null
  let notAssigned: string | null = null
  if (tier === "brokerage" && toCanonicalRole(String(context.role ?? "").trim().toLowerCase()) === "tc") {
    const { assertAssignedWork } = await import("@/lib/auth/agent-work-oversight")
    const assigned = await assertAssignedWork(supabase, { userId: context.userId, brokerageId: context.brokerageId, userType: String(context.role ?? "").trim().toLowerCase() }, { kind: "deal", id: context.transactionId })
    if (assigned.ok) return { allowed: true, tier: "deal", via: "assigned" }
    if (assigned.unreadable) return no("assignment_unreadable", assigned.error)
    notAssigned = assigned.error
  } else if (tier === "brokerage") {
    const raw = String(context.role ?? "").trim().toLowerCase()
    const canonical = toCanonicalRole(raw)
    const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
    const seat = TENANT_ADMIN_USER_TYPES.has(raw) ? raw : (canonical ?? raw)
    const viewer = { userId: context.userId, brokerageId: context.brokerageId, userType: seat }
    // WAVE 159 (lane 159X2, X2-05): the ONE reach rule is asked with the door's act. The compliance officer's tenant-wide reach is
    // a REVIEWER's (assertOverseesAgentWork complianceReview): admitted as via "compliance_review" for a review / correction door,
    // refused (code "compliance_review") for a party act — before the deal tier, so an officer who also sits on the deal as an
    // agent is not a reviewer here (their own deal is judged below only when the seat tier did not refuse them as a reviewer).
    const deskAct: "review" | "deal" = context.act === "deal" ? "deal" : "review"
    let reach = await assertOverseesAgentWork(supabase, viewer, { agentId: t.agent_id ?? dealAgentIds[0] ?? null }, "deal", { act: deskAct })
    // The deal itself is pinned to the session tenant above; an agent row outside it places the deal in NO office (as
    // loadDealWorkAccess's resolveRecordOffice does) — judged as a deal with no agent, never as another tenant's agent.
    if (!reach.ok && reach.ownerOutsideTenant) reach = await assertOverseesAgentWork(supabase, viewer, { agentId: null }, "deal", { act: deskAct })
    if (reach.ok && reach.complianceReview) {
      // WAVE 159 round Y (lane Y6, G159-N13 — addendum §2D: the compliance officer works deals "under the correct tenant and
      // brokerage jurisdiction … refuse cross-tenant/cross-location access"). The reviewer reach above is tenant-wide by seat;
      // WORKING a deal (this desk) is judged by the officer's CURRENT compliance grant, through the ONE placement rule of a
      // compliance write (lib/auth/agent-work-oversight.ts complianceGrantReach → placeInGrant: the deal placed by its primary
      // agent's office, a tenant with fewer than two active offices or a tenant-wide grant = the whole tenant). Outside it the
      // officer may still work the deal as its agent or its agent's team lead (the deal tier below); a grant or an office that
      // cannot be read REFUSES. Single-office tenants are unchanged.
      const { complianceGrantReach } = await import("@/lib/auth/agent-work-oversight")
      const placed = await complianceGrantReach(supabase, viewer, { kind: "deal", transactionId: context.transactionId })
      if (placed.ok) return { allowed: true, tier, via: "compliance_review" }
      if (placed.code === "unreadable") return no("office_unreadable", placed.error)
      outsideOffice = placed.error
    } else if (reach.ok) {
      return { allowed: true, tier, via: "seat" }
    } else if (reach.complianceReview) {
      return no("compliance_review", reach.error)
    } else if (reach.unreadable) {
      return no("office_unreadable", reach.error)
    } else {
      outsideOffice = reach.error
    }
  }

  // WAVE 159 ROUND QZ (lane QQ — EV-SCOPE-07, directive §5 "a person can carry multiple … responsibilities"; resolve the
  // effective scope per operation, never a union into unrestricted access). A person whose SEAT is not the coordinator seat (an
  // agent, a team lead, a broker outside the deal's office) may still hold an ACTIVE transaction_coordinators row that this
  // deal is explicitly assigned to. That assignment admits them on THIS deal (via "assigned", tier "deal") — the same fact
  // lib/auth/deal-work-ownership.ts loadDealWorkAccess counts (isAssignedTc, regardless of seat) and the list scope unions
  // (resolveAgentWorkListScope). Asked only on the way to a refusal, and never for the coordinator seat (assertAssignedWork
  // above already asked it). A refused read REFUSES (`assignment_unreadable`).
  const isCoordinatorSeat = toCanonicalRole(String(context.role ?? "").trim().toLowerCase()) === "tc"
  const coordinatesThisDeal = async (): Promise<DealDeskDecision | null> => {
    if (isCoordinatorSeat) return null
    const { resolveDealCoordinatorUserIds } = await import("@/lib/auth/agent-work-oversight")
    const c = await resolveDealCoordinatorUserIds(supabase, context.brokerageId, [context.transactionId as string])
    if (!c.ok) return no("assignment_unreadable", "This deal's coordinator assignment could not be read — access is held until it can.")
    return (c.userIdsByDeal.get(context.transactionId as string) ?? []).includes(context.userId) ? { allowed: true, tier: "deal", via: "assigned" } : null
  }

  // "deal" tier — own deal first (agents.id via agents.user_id, never users.id).
  if (dealAgentIds.length === 0) {
    const coordinated = await coordinatesThisDeal()
    if (coordinated) return coordinated
    if (notAssigned) return no("not_assigned", notAssigned)
    return outsideOffice ? no("outside_office", outsideOffice) : no("no_assigned_agent", "This transaction has no assigned agent — a broker or coordinator works it")
  }
  const { data: ownAgents, error: agentError } = await supabase
    .from('agents')
    .select('id')
    .eq('user_id', context.userId)
    .eq('brokerage_id', context.brokerageId)
  if (agentError) return no("agent_unreadable", `Could not resolve your agent record: ${agentError.message}`)
  const own = new Set(((ownAgents ?? []) as Array<{ id: string }>).map((a) => a.id))
  if (dealAgentIds.some((id) => own.has(id))) return { allowed: true, tier: "deal", via: "own_deal" }

  // Team deal — the team the caller LEADS (teams.team_lead_id), resolved by the
  // one team-scope survivor. A refused read refuses. (Imported lazily: that
  // module is `server-only`, and this one is also loaded by pure proofs for
  // stageTransitionTier.)
  const { leadsAgentsTeam } = await import("@/lib/teams/team-scope")
  for (const agentId of dealAgentIds) {
    const led = await leadsAgentsTeam(supabase, context.userId, agentId)
    if (!led.ok) return no("team_unreadable", led.error)
    if (!led.ledTeamId) break // leads no team: no later agent can match
    if (led.leads) return { allowed: true, tier: "deal", via: "led_team" }
  }
  const coordinated = await coordinatesThisDeal()
  if (coordinated) return coordinated
  if (notAssigned) return no("not_assigned", notAssigned)
  if (outsideOffice) return no("outside_office", outsideOffice)
  return no("not_your_deal", "Not your deal — you can work on your own transactions and your team's")
}

/** The stage machine's own wording for the refusals a person can act on; every other refusal is relayed as decided. */
const STAGE_REFUSAL: Partial<Record<DealDeskRefusal, string>> = {
  role_none: "Your role cannot move transaction stages",
  no_assigned_agent: "This transaction has no assigned agent — a broker or coordinator moves it",
  not_your_deal: "Not your deal — you can move your own transactions and your team's",
  not_assigned: "This transaction is not assigned to you — a coordinator moves only the transactions assigned to them",
}

/**
 * THE stage-transition gate — the one TransactionOrchestrator asks before it
 * moves (or checks moving) a deal. `context.role` is the caller's users.user_type
 * from the SESSION (requireCallerTenant), never a body value.
 *
 * Lane 93A merged the orchestrator's hard-coded `["admin","broker","tc","agent"]`
 * list ONTO this survivor (see transaction-orchestrator.ts). That list dropped
 * team_lead and compliance_officer, and — fed by the stage machine's private
 * `role ?? user_type ?? "agent"` — graded broker_owner/broker_admin by the
 * legacy free-form users.role column. This function, in turn, carried a
 * DISJOINT-ID defect from its first day: it compared transactions.agent_id (an
 * agents.id) to context.userId (a users.id), so no agent ever matched (§3,
 * 23503). The own-deal check now crosses through agents.user_id.
 *
 * The decision itself is decideDealDesk above (wave 155) — the same rule, now also asked by the milestone doors and the
 * deal-detail edits. This function words it for a stage move.
 */
export async function canTransitionStage(
  context: RoleContext,
): Promise<{ allowed: boolean; reason?: string }> {
  const d = await decideDealDesk(context)
  if (d.allowed) return { allowed: true }
  return { allowed: false, reason: STAGE_REFUSAL[d.code] ?? d.reason }
}

// TOMBSTONE (wave 155 — CLAUDE.md §1 case 2 and §6, one vocabulary): canOverrideMilestone and canEditMilestoneDate are DELETED.
// Both answered "may this seat touch a milestone?" from the ROLE STRING ALONE — no session, no tenant, no deal — and neither had
// a caller (their one reference was the barrel re-export in lib/transactions/index.ts). They were two more spellings of the deal
// desk, and each disagreed with the gate that actually runs:
//   · canEditMilestoneDate (admin / broker / tc / agent / team_lead) → SURVIVOR decideDealDesk in THIS file — the same seats, with
//     the deal proven in the session's tenant and an agent or team lead held to their own / led team's deals. Called by
//     app/actions/transaction-milestones.ts (dealDeskFor) and app/actions/transactions.ts (requireTransactionActor).
//   · canOverrideMilestone (admin / broker / tc) → SURVIVOR lib/kernel/portal-auth.ts:474 requireOverrideActor, called by
//     app/actions/transaction-milestones.ts overrideMilestoneAction: broker / admin / compliance seats WITH a written reason. The
//     coordinator is not on the override roster there, and this deletion does not add them.

/**
 * Check if user can view financial details (CDA, commissions, etc.).
 */
export function canViewFinancials(
  context: RoleContext,
): { allowed: boolean; reason?: string } {
  const role = resolveRole(context)

  if (role === 'contact') {
    return { allowed: false, reason: 'Contacts cannot view internal financial details' }
  }

  // A lender or title company is a VENDOR CATEGORY on a user_type='vendor' seat (CLAUDE.md §4), so the
  // stored role of every live lender/title user is 'vendor' — which used to fall through to allowed:true
  // here (wave 153, lane 153Q). 'lender' / 'title_agent' stay as canonical permission roles.
  if (role === 'vendor' || role === 'lender' || role === 'title_agent') {
    return { allowed: false, reason: 'External parties cannot view commission details' }
  }

  return { allowed: true }
}

// ─── TOMBSTONE: canActAsExternalParty — DELETED, FUNCTIONALITY LIVES ELSEWHERE ─
//
// It gated a lender / title agent updating a milestone, on a
// `deal_team_members` row matched by `member_id` + member_type 'lender'/'title'.
// It was a DOUBLE orphan and the two halves proved each other dead:
//
//  · NO CALLER. The only reference in the tree was the barrel re-export at
//    lib/transactions/index.ts:39. Nothing ever invoked it.
//  · NO DATA, AND NO WRITER FOR THE DATA. `deal_team_members.member_id` is
//    written by nothing in the repository — the table's sole writer
//    (lib/transactions/vendor-quote-workflow.ts:approveQuote) only ever creates
//    'inspector' / 'insurance_provider' rows and never sets member_id. Measured
//    2026-08-22 on hrvaqgvukzxfskkcrwbt: deal_team_members holds 0 rows, and
//    the column carries no DEFAULT and no trigger. Every arm of this function
//    therefore evaluated to `{ allowed: false }` for its whole life.
//
// THE SURVIVOR is the external-party rail that runs on identities that actually
// exist and is called by the live portals:
//
//   lib/kernel/portal-auth.ts:61   requireLenderVendorActor(transactionId)
//        lender identity via user_role_assignments → vendors (lender category),
//        assignment proven through vendor_assignments for THIS transaction.
//   lib/kernel/portal-auth.ts      requireTitleVendorActor(transactionId)
//        title identity via user_role_assignments → vendors (title category),
//        assignment proven through vendor_assignments for THIS transaction
//        (lane 155T3 — it replaced requireTitleActor, which read the writer-less
//        title_company_users table).

//
// THE MILESTONE ALLOW-LIST IS NOT LOST — it was made unnecessary rather than
// dropped. This function existed to keep an external party away from milestones
// that are not theirs, by filtering a caller-supplied `milestoneType`. The
// surviving actions accept NO milestone parameter at all, which is the stronger
// form of the same rule: app/actions/lender-portal-actions.ts:161
// issueClearToClose writes only `clear_to_close_received`, and
// app/actions/title-portal.ts:436 updateTitleStatus writes only
// `closing_scheduled` / `closed`. The read-side visibility vocabularies are
// app/actions/lender-portal.ts:4 LENDER_VISIBLE_MILESTONES and
// lib/title-portal/constants.ts:8 TITLE_VISIBLE_MILESTONES.

// TOMBSTONE (wave 93 integrator): assertUserHasRole — its one caller (TransactionOrchestrator.advanceToStage,
// a retyped ["admin","broker","tc","agent"] list) moved to canTransitionStage in this file, which derives
// the tiers from TENANT_ADMIN_USER_TYPES and scopes agents / team leads to their own / led team's deals.

/** What requireDealDesk answers: the session's seat on an ADMITTED deal, or why not (a desk refusal code, or one of the two below). */
export type DealDeskSession =
  | { ok: true; userId: string; agentId: string | null; brokerageId: string; userType: string; transactionId: string }
  | { ok: false; code: DealDeskRefusal | "invalid_transaction" | "no_session"; error: string }

const DEAL_ID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * THE DEAL DESK FOR THE SESSION (wave 156, lane 156E) — the ONE way a door that names ONE deal asks decideDealDesk above.
 *
 * Every AI / assistant door that acts on one deal (a model call over its records, a retrieval of its confidential rows, a paid
 * tool call, a write) asks this FIRST, before any of those. The seat and the tenant are the SESSION's (getAgentContext, the
 * effective seat under an impersonation grant) — or, for a door that already resolved the write seam
 * (lib/platform/acting-context.ts resolveWriteContextForTenant), that seam's seat, handed in as `seat`. Never a body value,
 * never a model's output: the deal id is only the thing being asked about, and it must be a uuid.
 *
 * The answer carries the transaction id the desk ADMITTED — writers pin `transaction_id` to it and `brokerage_id` to the
 * session tenant it returns. FAILS CLOSED: no session, no tenant, a malformed id, a refused read, an unreadable session (a throw)
 * are each a refusal. The roster is the desk's (stageTransitionTier); this function carries none.
 *
 * The three older wrappers of the same question keep their own names in their files (they are pinned by test:deal-desk §B–§G):
 * app/actions/ai-transaction-coordinator.ts scopeTransaction, app/actions/transaction-milestones.ts dealDeskFor and
 * app/actions/transactions.ts requireTransactionActor. Each asks decideDealDesk with the same session seat — one decision.
 */
export async function requireDealDesk(
  transactionId: unknown,
  seat?: { userId: string | null | undefined; userType: string | null | undefined; brokerageId: string | null | undefined; agentId?: string | null },
  /** WAVE 159 (lane 159X2, X2-05): the door's act on the deal — see RoleContext.act. Default "review". */
  opts?: { act?: "review" | "deal" },
): Promise<DealDeskSession> {
  const id = typeof transactionId === "string" ? transactionId.trim() : ""
  if (!DEAL_ID_SHAPE.test(id)) return { ok: false, code: "invalid_transaction", error: "Invalid transaction ID" }
  try {
    let s = seat
    if (!s) {
      const { getAgentContext } = await import("@/lib/identity/get-agent-context")
      const ctx = await getAgentContext()
      if (!ctx.isAuthenticated) return { ok: false, code: "no_session", error: "Unauthorized" }
      s = { userId: ctx.userId, userType: ctx.userType, brokerageId: ctx.brokerageId, agentId: ctx.agentId }
    }
    if (!s.userId || !s.brokerageId) return { ok: false, code: "no_session", error: "Unauthorized" }
    const desk = await decideDealDesk({ userId: s.userId, role: s.userType ?? "", brokerageId: s.brokerageId, transactionId: id, act: opts?.act })
    if (!desk.allowed) return { ok: false, code: desk.code, error: desk.reason }
    return { ok: true, userId: s.userId, agentId: s.agentId ?? null, brokerageId: s.brokerageId, userType: String(s.userType ?? ""), transactionId: id }
  } catch {
    return { ok: false, code: "no_session", error: "Unauthorized" }
  }
}

/**
 * THE AGENTS ON A DEAL — every side (agent_id, buyer_agent_id, seller_agent_id), as agents.id values, deduplicated. ONE definition:
 * decideDealDesk's "own deal" asks it, and so does lib/auth/deal-work-ownership.ts (the owning-agent fact) — wave 156, lane 156E,
 * which made the deal-work roster stop admitting only agent_id. Compare against agents.id (via agents.user_id), never users.id.
 */
export function agentsOnDeal(t: { agent_id?: string | null; buyer_agent_id?: string | null; seller_agent_id?: string | null }): string[] {
  return [...new Set([t.agent_id, t.buyer_agent_id, t.seller_agent_id].filter((x): x is string => !!x))]
}
