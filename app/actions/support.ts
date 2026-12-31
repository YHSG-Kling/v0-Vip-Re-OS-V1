"use server"

/**
 * app/actions/support.ts
 *
 * User support on the platform. The tables existed (support_tickets — written only
 * by the onboarding-escalation path — knowledge_articles, help_topics_kb) but there
 * was no user-facing surface: no way to raise a ticket, see its status, browse help,
 * or for a broker/admin to triage the queue. This wires that loop to the live tables.
 *
 * Constraints honored (live CHECKs):
 *   support_tickets.status   ∈ open | in_progress | resolved | closed
 *   support_tickets.priority ∈ low | medium | high | urgent
 *   support_tickets.lane     ∈ tenant_to_platform | user_to_brokerage  (NOT NULL, NO DEFAULT)
 *   knowledge_articles.status ∈ draft | published | archived
 *
 * Identity is resolved server-side via getAgentContext. Ticket writes set
 * agent_id = agents.id (FK), submitted_by_user_id = users.id (the submitter fact
 * that works for a user class holding no agents row) and brokerage_id from the
 * caller's context.
 *
 * TWO LANES, NEVER ONE QUEUE (m468, owner ruling). tenant_to_platform is the
 * brokerage raising a ticket TO the platform; user_to_brokerage is an agent or a
 * vendor raising one to their own office. Every insert states its lane and every
 * list filters by it — a list that spans them shows a brokerage its own open
 * questions to the platform as though they were work waiting on its desk.
 */

import { revalidatePath } from "next/cache"
import { DELETION_CATEGORY } from "@/lib/support/support-sla"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { getAgentContext } from "@/lib/identity"
// Constants + types live in a non-"use server" module so clients can import them
// directly (a "use server" file may only export async functions).
import {
  TICKET_STATUSES, TICKET_PRIORITIES, TICKET_CATEGORIES, isTicketLane, ticketAnsweredBy,
  type TicketStatus, type TicketPriority, type TicketLane, type SupportTicket, type HelpArticle,
} from "@/lib/support/ticket-constants"
import { BROKERAGE_ADMIN_USER_TYPES } from "@/lib/auth/require-brokerage-admin"
import { requirePlatformCapability } from "@/lib/auth/platform-guard"
import { presentTenantError } from "@/lib/errors"

/** WAVE 150 (lane 150DAC — "tenant-safe errors"): a refused database read / write is LOGGED in full for staff and the
 *  person is told, in words, what did not happen — never the raw database sentence (a constraint name, a table, a
 *  permission code). Not exported (a "use server" export is a public endpoint).
 *  TOMBSTONE (wave 152, lane 152K — 152A outside-lane 3, §1.1): the body composed its own sentence ("raise it with your
 *  office administrator" — wrong for a solo agent, who has no office); survivor lib/errors/index.ts presentTenantError
 *  (logs the raw refusal with a quotable reference; actor-neutral "an admin on your account"). The name stays — the
 *  a2p-and-invites guard holds this file's refusals to it. */
function tenantSafeError(what: string, raw: string | null | undefined): string {
  return presentTenantError({ what, raw: raw ?? null, next: "account_admin", action: { label: "Try again in a moment" }, context: "support" }).sentence
}
import { decideStatusOverride, statusOverrideDetail } from "@/lib/kernel/status-override"
import {
  resolveTicketQueueScope, scopeTicketQuery, ticketWithinScope,
  type TicketQueueScope,
} from "@/lib/support/ticket-scope"
import { resolveAgentWorkListScope, agentWorkInListScope, applyAgentWorkListScope, type AgentWorkListScope } from "@/lib/auth/agent-work-oversight"
import { getStaffAgentContext } from "@/lib/auth/require-caller"

// TOMBSTONE (wave 142, lane 142A; §6): `const ADMIN_ROLES = new Set(["broker",
// "broker_owner", "broker_admin", "admin", "team_lead", "support"])` stood here, and
// a second copy in app/dashboard/admin/support-tickets/page.tsx:13. Survivor:
// lib/support/ticket-scope.ts:SUPPORT_DESK_USER_TYPES — the operational admin
// roster SPREAD from TENANT_ADMIN_USER_TYPES plus 'support', so the office desk can
// never again disagree with lib/auth/resolve-user-role.ts (compliance_officer was
// missing from both literals while public.is_brokerage_admin() admitted it).

/** The columns every ticket read in this file selects. One list so a lane can
 *  never be dropped from one query and present in another. */
const TICKET_COLUMNS =
  "id, subject, description, status, priority, category, agent_id, lane, vendor_id, submitted_by_user_id, created_at, updated_at, satisfaction_rating, satisfaction_at, satisfaction_comment"

/**
 * Does this caller administer their own brokerage? MIRRORS public.is_brokerage_admin()
 * as m466 left it: users.user_type in the three admin values, OR a tenant role GRANT
 * in user_role_assignments carrying one of those roles for the caller's OWN brokerage.
 *
 * NOT requireBrokerageAdmin(), deliberately, for two reasons. It THROWS, and this is a
 * branch in a normal flow rather than a gate at the top of one. And its first branch
 * returns as soon as users.brokerage_id is set — so an account whose users row says
 * 'agent' and whose authority is a role grant is refused there without the grants ever
 * being read. MEASURED: agent1@yourbrokerage.com is exactly that account, and
 * public.is_brokerage_admin() admits it. An app gate mirrors RLS or sits inside it; a
 * gate NARROWER than the policy silently refuses the owner's second seat.
 *
 * EXISTS-shaped, not a single-row read: user_role_assignments is UNIQUE on
 * (user_id, role) and NOT on user_id, so several grants per user is legal AND LIVE.
 * `error` is destructured because supabase-js RESOLVES a refused query, and reading a
 * refusal as "no grants" would refuse a legitimate admin for the wrong reason.
 */
async function callerAdministersOwnBrokerage(ctx: { userId: string; userType: string; brokerageId: string | null }): Promise<boolean> {
  if (BROKERAGE_ADMIN_USER_TYPES.has(ctx.userType)) return true
  if (!ctx.brokerageId) return false
  const { data, error } = await createServiceClient()
    .from("user_role_assignments")
    .select("role, brokerage_id")
    .eq("user_id", ctx.userId)
  if (error) {
    console.error("[support] role-grant read refused:", error.message)
    return false
  }
  return (data ?? []).some(
    (g: { role?: string | null; brokerage_id?: string | null }) =>
      g.brokerage_id === ctx.brokerageId && BROKERAGE_ADMIN_USER_TYPES.has(String(g.role ?? "")),
  )
}

/**
 * THE SCOPE a caller reads the office queue in — platform (cross-tenant), their own
 * tenant, or refused. ONE decision for the list, the status flip, the thread read
 * and the reply, so no door can be wider than another.
 *
 * TOMBSTONE (wave 142, lane 142A — owner verbatim: "tenant should not read ticket
 * queue across brokerages, only their tenancy"): `callerReadsAllBrokerages` stood
 * here and opened with `if (ctx.userType === "support") return true`. 'support' is
 * a storable TENANT seat type (users_user_type_check) — so a tenant row typed
 * 'support' with NO platform_role read and wrote every brokerage's tickets through
 * the service client, and no proof covered it. The platform-staff CRUD also writes
 * user_type='support' beside platform_role='support', which is why the arm LOOKED
 * like a staff gate. The arm is gone; a user_type never widens scope.
 *
 * CROSS-TENANT IS THE PLATFORM 'support' CAPABILITY, THROUGH THE ONE GATE the
 * platform console already uses (app/actions/superadmin/support-console.ts
 * requireStaff → requirePlatformCapability("support")): platform_role → the roster
 * predicates (lib/platform/platform-staff-roster.ts) + the superadmin-edited
 * overrides. The previous code admitted only the superadmin here; the console
 * admits every staff role carrying the capability, and two spellings of "who is
 * platform support" is the §6 defect this file was already paying for. Survivor:
 * lib/support/ticket-scope.ts resolveTicketQueueScope (pure; the proof runs it).
 */
async function resolveQueueScope(ctx: { userType: string; brokerageId: string | null }): Promise<TicketQueueScope> {
  // FAIL CLOSED (§4): a gate that did not admit, or admitted nobody, is a refusal —
  // the same two-part test requireStaff applies in the console.
  const gate = await requirePlatformCapability("support")
  return resolveTicketQueueScope({ platformSupport: gate.ok && !!gate.userId, userType: ctx.userType, brokerageId: ctx.brokerageId })
}

// ── WHICH OF THE TENANT'S TICKETS (wave 159, lane 159A4 — Q33: "support queues: tenant-wide only to support roles of that
// tenant") ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// resolveQueueScope pins a desk seat to its tenant, and every seat of the roster then read EVERY ticket of it — a team lead
// of team A read, re-statused and answered team B's agents' tickets, an office-1 broker office 2's. Inside the tenant the
// desk is now: the tenant's own 'support' seat and a tenant-wide seat (the owner; a broker with oversight of every office)
// → every ticket; a team lead → the tickets of the agents of the teams they lead; an office broker → their offices'; the
// compliance officer reads tenant-wide and changes nothing (lib/auth/agent-work-oversight.ts, the one list scope). A ticket
// is judged by its agent (agent_id → agents) or its submitter (submitted_by_user_id → users). Platform support is unchanged.
type DeskReach =
  | { kind: "all"; canWrite: boolean }
  | { kind: "scoped"; scope: AgentWorkListScope; canWrite: boolean }
async function resolveDeskReach(
  ctx: { userId: string | null; userType: string },
  scope: Exclude<TicketQueueScope, { kind: "refused" }>,
): Promise<{ ok: true; reach: DeskReach } | { ok: false; error: string }> {
  if (scope.kind === "platform") return { ok: true, reach: { kind: "all", canWrite: true } }
  if (ctx.userType === "support") return { ok: true, reach: { kind: "all", canWrite: true } }
  const listed = await resolveAgentWorkListScope(createServiceClient(), { userId: ctx.userId ?? "", brokerageId: scope.brokerageId, userType: ctx.userType })
  if (!listed.ok) return { ok: false, error: listed.error }
  if (listed.scope.kind === "tenant") return { ok: true, reach: { kind: "all", canWrite: listed.scope.canWrite } }
  return { ok: true, reach: { kind: "scoped", scope: listed.scope, canWrite: listed.scope.canWrite } }
}
function ticketInDeskReach(reach: DeskReach, t: { agent_id?: string | null; submitted_by_user_id?: string | null }): boolean {
  if (reach.kind === "all") return true
  return agentWorkInListScope(reach.scope, { agentId: t.agent_id ?? null, userId: t.submitted_by_user_id ?? null })
}

function mapTicket(r: Record<string, unknown>): SupportTicket {
  return {
    id: r.id as string,
    subject: r.subject as string,
    description: (r.description as string | null) ?? null,
    status: (r.status as string) ?? "open",
    priority: (r.priority as string) ?? "medium",
    category: (r.category as string | null) ?? null,
    agentId: (r.agent_id as string | null) ?? null,
    lane: (r.lane as string) ?? "user_to_brokerage",
    vendorId: (r.vendor_id as string | null) ?? null,
    submittedByUserId: (r.submitted_by_user_id as string | null) ?? null,
    createdAt: r.created_at as string,
    updatedAt: (r.updated_at as string | null) ?? null,
    satisfactionRating: (r.satisfaction_rating as number | null) ?? null,
    satisfactionAt: (r.satisfaction_at as string | null) ?? null,
    satisfactionComment: (r.satisfaction_comment as string | null) ?? null,
  }
}

/**
 * May this caller raise the tenant_to_platform lane? Asked by the help UI so it can
 * offer the choice only to an account that may take it, and enforced again inside
 * createSupportTicket — the UI decides what to SHOW, never what is ALLOWED.
 */
export async function canRaisePlatformTicket(): Promise<boolean> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) return false
  return callerAdministersOwnBrokerage(ctx)
}

// ─── Raise a ticket, in ONE of the two lanes ─────────────────────────────────
/**
 * `lane` is REQUIRED and is NOT defaulted here. support_tickets.lane is NOT NULL
 * with no default (m468), and a default in this function would put it back: the
 * caller that forgot to say which conversation it is raising would silently get
 * one of them, routed to the wrong audience. An unrecognised lane is refused with
 * a sentence rather than handed to PostgREST to fail as 23514.
 *
 * LANE 1 IS ADMIN-CLASS ONLY, matching the RLS INSERT policy exactly. The tenant
 * speaks to the platform as an organisation; a producing agent raises to their own
 * office. Checked here as well as in the policy because this action writes through
 * the SERVICE client, which bypasses RLS entirely — without this test the policy
 * would never see the insert at all.
 */
export async function createSupportTicket(input: {
  subject: string
  description: string
  lane: TicketLane
  category?: string
  priority?: TicketPriority
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { ok: false, error: "Unauthorized" }
  const brokerageId: string = ctx.brokerageId

  if (!isTicketLane(input.lane)) return { ok: false, error: "A support lane is required" }
  const lane: TicketLane = input.lane

  const subject = input.subject?.trim()
  if (!subject) return { ok: false, error: "A subject is required" }
  const priority: TicketPriority = (TICKET_PRIORITIES as readonly string[]).includes(input.priority ?? "")
    ? (input.priority as TicketPriority)
    : "medium"
  const category = (TICKET_CATEGORIES as readonly string[]).includes(input.category ?? "")
    ? input.category
    : "general"

  if (lane === "tenant_to_platform" && !(await callerAdministersOwnBrokerage(ctx))) {
    return { ok: false, error: "Only a brokerage admin may raise a ticket with the platform" }
  }

  const svc = createServiceClient()
  const { data, error } = await svc
    .from("support_tickets")
    .insert({
      brokerage_id: brokerageId,
      agent_id: ctx.agentId,
      // The submitter, recorded at the AUTH level. agents.id answers this only for
      // users who have an agents row; a tc, an isa or an office admin does not, and
      // their ticket would then be invisible to the person who raised it.
      submitted_by_user_id: ctx.userId,
      lane,
      subject,
      description: input.description?.trim() || null,
      category,
      priority,
      status: "open",
    })
    .select("id")
    .single()
  if (error || !data) return { ok: false, error: tenantSafeError("Your ticket could not be created", error?.message) }

  // Alert the side that actually answers this lane. Before the lane existed BOTH
  // lanes alerted platform staff, so a brokerage-internal ticket paged the platform
  // and the brokerage's own office was never told. ONE notifier since wave 147 (lane
  // 147H): lib/support/ticket-triage.ts notifyTicketAnsweringSide — the inbound door
  // (openInboundSupportTicket) uses the same one. Best-effort; it never throws.
  {
    const { notifyTicketAnsweringSide } = await import("@/lib/support/ticket-triage")
    await notifyTicketAnsweringSide(svc, { lane, brokerageId, ticketId: data.id as string, subject, description: input.description?.trim() || null, priority })
  }

  // AI TRIAGE (wave 142, lane 142G — owner: TICKET → AI TRIAGE → registered owner → safe repair or answer →
  // human where required). In-request, so nobody waits for a tick to learn the ticket was read; best-effort,
  // so a dark model lane never blocks the ticket (the triage falls back to its deterministic classifier and
  // says so in its evidence row). Pinned to the SESSION tenant resolved above — never a body-supplied id.
  try {
    const { triageSupportTicket } = await import("@/lib/support/ticket-triage")
    await triageSupportTicket(svc, {
      ticketId: data.id as string, brokerageId, lane, subject, description: input.description?.trim() || null,
      category: category ?? "general", priority, submitterUserId: ctx.userId, actor: { userType: ctx.userType },
    })
  } catch (e) { console.error("[support] AI triage did not run:", e instanceof Error ? e.message : String(e)) }

  revalidatePath("/dashboard/help")
  return { ok: true, id: data.id as string }
}

/**
 * Is this caller the person who raised that ticket? Mirrors
 * public.is_support_ticket_submitter: the AUTH-level submitter first, the agents
 * linkage beside it.
 *
 * WAS `agent_id === ctx.agentId` alone, which answers "no" for every tenant user
 * with no agents row — a tc, an isa, an office admin — so those users could raise a
 * ticket through this very file and then never reply to it.
 *
 * `error` is destructured: supabase-js RESOLVES a refused read, and `{ data }` alone
 * turns "permission denied" into "ticket not found", which is the same sentence for
 * two entirely different failures.
 */
async function callerIsTicketSubmitter(
  svc: ReturnType<typeof createServiceClient>,
  ticketId: string,
  ctx: { userId: string; agentId: string | null },
): Promise<{ ok: true; ticket: Record<string, unknown> } | { ok: false; error: string }> {
  const { data: t, error } = await svc
    .from("support_tickets")
    .select("id, agent_id, submitted_by_user_id, lane, status, satisfaction_rating")
    .eq("id", ticketId)
    .maybeSingle()
  if (error) return { ok: false, error: tenantSafeError("The ticket could not be read", error.message) }
  if (!t) return { ok: false, error: "Ticket not found" }
  const row = t as Record<string, unknown>
  const mine =
    (row.submitted_by_user_id != null && row.submitted_by_user_id === ctx.userId) ||
    (row.agent_id != null && ctx.agentId != null && row.agent_id === ctx.agentId)
  if (!mine) return { ok: false, error: "Ticket not found" }
  return { ok: true, ticket: row }
}

// ─── Agent: reply to my own ticket + read its thread (two-way conversation) ──────
export async function replyToMyTicket(input: { ticketId: string; body: string }): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getStaffAgentContext()
  if (!ctx.isAuthenticated) return { ok: false, error: "Unauthorized" }
  const svc = createServiceClient()
  const mine = await callerIsTicketSubmitter(svc, input.ticketId, ctx)
  if (!mine.ok) return { ok: false, error: mine.error }
  const { postTicketReply } = await import("@/lib/support/support-thread")
  const r = await postTicketReply(svc, { ticketId: input.ticketId, authorUserId: ctx.userId, authorKind: "tenant", body: input.body })
  if (!r.ok) return { ok: false, error: r.error }
  revalidatePath("/dashboard/help")
  return { ok: true }
}

export async function getMyTicketThread(ticketId: string): Promise<import("@/lib/support/support-thread").TicketThread | null> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) return null
  const svc = createServiceClient()
  const mine = await callerIsTicketSubmitter(svc, ticketId, ctx)
  if (!mine.ok) return null
  const { loadTicketThread } = await import("@/lib/support/support-thread")
  return loadTicketThread(svc, ticketId)
}

// ─── Agent: rate a resolved ticket (CSAT — once, 1–5) ────────────────────────
export async function rateMyTicket(input: {
  ticketId: string
  rating: number
  comment?: string
}): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getStaffAgentContext()
  if (!ctx.isAuthenticated) return { ok: false, error: "Unauthorized" }
  const svc = createServiceClient()
  const mine = await callerIsTicketSubmitter(svc, input.ticketId, ctx)
  if (!mine.ok) return { ok: false, error: mine.error }

  const { canRateTicket } = await import("@/lib/support/support-sla")
  const gate = canRateTicket(mine.ticket as any, input.rating)
  if (!gate.ok) return { ok: false, error: gate.reason }
  // WAVE 155 (lane 155R4, G12): ONE agent_action_ledger receipt through ledgerSessionAction (lib/kernel/action-ledger.ts, the one
  // helper) — the submitter (the SESSION user) and the session's tenant, the ticket, the rating number; never the comment text.
  // NO cycle / idempotencyKey (canRateTicket already decides whether a rating may be given). No session tenant → unrecorded.
  const rateRun = async (): Promise<{ ok: boolean; error?: string }> => {

  // `.select("id")` and a length check, not `error === null`: a zero-row RLS
  // refusal comes back as error:null with no rows, so an unchecked update
  // reports a rating that was never stored.
  const { data: rated, error } = await svc.from("support_tickets").update({
    satisfaction_rating: input.rating,
    satisfaction_comment: input.comment?.trim() || null,
    satisfaction_at: new Date().toISOString(),
  }).eq("id", input.ticketId).select("id")
  if (error) return { ok: false, error: tenantSafeError("Your rating could not be saved", error.message) }
  if ((rated?.length ?? 0) === 0) return { ok: false, error: "The rating was not stored" }
  revalidatePath("/dashboard/help")
  return { ok: true }
  }
  if (!ctx.brokerageId || !ctx.userId) return rateRun()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const r = await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "support.ticket.rate", actor: { type: "user", userId: ctx.userId }, subject: { type: "support_ticket", id: input.ticketId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { rating: input.rating, comment_given: !!input.comment?.trim() } }, () => { ran = true; return rateRun() })
  return ran ? (r as { ok: boolean; error?: string }) : { ok: false, error: (r as { error?: string }).error ?? "The rating was not recorded and was not saved." }
}

// ─── My tickets — the ones I RAISED, in either lane ──────────────────────────
/**
 * Keyed on the SUBMITTER, not on agent_id. Two reasons, and neither is cosmetic:
 * agent_id is null for every tenant user with no agents row (so their own tickets
 * were invisible to them), and a lane 1 ticket is normally raised by an office
 * admin who has none.
 *
 * Returns a DISCRIMINATED result. This used to return `SupportTicket[]` off `{ data }`
 * alone, so a refused read rendered as "you have no tickets" — the exact shape that
 * makes a permissions failure look like an empty state.
 */
export async function listMyTickets(): Promise<
  { ok: true; tickets: SupportTicket[] } | { ok: false; error: string }
> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) return { ok: false, error: "Unauthorized" }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("support_tickets")
    .select(TICKET_COLUMNS)
    .eq("submitted_by_user_id", ctx.userId)
    .order("created_at", { ascending: false })
    .limit(100)
  if (error) return { ok: false, error: tenantSafeError("Your tickets could not be loaded", error.message) }
  return { ok: true, tickets: (data ?? []).map(mapTicket) }
}

// ─── Admin/support: the queue, for ONE lane ──────────────────────────────────
/**
 * `lane` is REQUIRED. The two lanes are two different queues answered by two
 * different organisations, and a list that spans them shows a brokerage its own
 * tickets to the platform mixed in with its agents' tickets to itself. Every caller
 * states which queue it is drawing.
 */
export async function listBrokerageTickets(filters: {
  lane: TicketLane
  status?: TicketStatus
}): Promise<{ ok: true; tickets: SupportTicket[] } | { ok: false; error: string }> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) return { ok: false, error: "Unauthorized" }
  if (!isTicketLane(filters?.lane)) return { ok: false, error: "A support lane is required" }
  // Platform support reads every brokerage; a desk seat reads ITS OWN tenant; anyone
  // else is refused BEFORE the service client is created (gate first, §4).
  const scope = await resolveQueueScope(ctx)
  if (scope.kind === "refused") return { ok: false, error: "Forbidden" }
  const desk = await resolveDeskReach(ctx, scope)
  if (!desk.ok) return { ok: false, error: desk.error }

  const svc = createServiceClient()
  let base = scopeTicketQuery(
    svc
      .from("support_tickets")
      .select(TICKET_COLUMNS)
      .eq("lane", filters.lane),
    scope,
  )
  if (desk.reach.kind === "scoped") base = applyAgentWorkListScope(base, desk.reach.scope, { agent: "agent_id", user: "submitted_by_user_id" })
  let query = base
    .order("created_at", { ascending: false })
    .limit(300)
  if (filters.status) query = query.eq("status", filters.status)

  const { data, error } = await query
  if (error) return { ok: false, error: tenantSafeError("The ticket queue could not be loaded", error.message) }
  return { ok: true, tickets: (data ?? []).map(mapTicket) }
}

export async function updateTicketStatus(
  ticketId: string,
  status: TicketStatus,
  priority?: TicketPriority,
  /** C23 (wave 148, lane 148I — owner ruling 13): the desk's REASON for the status change (the resolution note on resolve). */
  change?: { reason?: string | null },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) return { ok: false, error: "Forbidden" }
  if (!(TICKET_STATUSES as readonly string[]).includes(status)) return { ok: false, error: "Invalid status" }
  const scope = await resolveQueueScope(ctx)
  if (scope.kind === "refused") return { ok: false, error: "Forbidden" }

  const svc = createServiceClient()
  const nowIso = new Date().toISOString()
  const update: Record<string, unknown> = { status, updated_at: nowIso }
  if (priority && (TICKET_PRIORITIES as readonly string[]).includes(priority)) update.priority = priority
  // CLOSURE WITH EVIDENCE (wave 147, lane 147H — ruling 15). This door never stamped resolved_at (the platform
  // console's setTicketStatusAction always did), so an office-resolved ticket had no resolution time: the close
  // clock could not start and resolution metrics read it as unresolved. Same rule as the console now.
  if (status === "resolved" || status === "closed") update.resolved_at = nowIso
  else update.resolved_at = null

  // The prior state, read through the SAME pinned scope — it keys the ledger (a double-click replays; a later
  // reopen-and-resolve is a new cycle) and names the submitter the closure is reported to.
  const { data: prior, error: priorErr } = await scopeTicketQuery(svc.from("support_tickets").select("id, brokerage_id, lane, category, status, updated_at, subject, submitted_by_user_id, agent_id").eq("id", ticketId), scope).maybeSingle()
  if (priorErr) return { ok: false, error: tenantSafeError("The ticket could not be read", priorErr.message) }
  if (!prior) return { ok: false, error: "Ticket not found" }
  const before = prior as { id: string; brokerage_id: string | null; lane: string | null; status: string | null; updated_at: string | null; subject: string | null; submitted_by_user_id: string | null; agent_id: string | null }
  if (!before.brokerage_id) return { ok: false, error: "Ticket has no tenant" }
  // The desk reach (wave 159, 159A4) — a ticket of an agent the caller answers for, and a seat that may change it — before
  // the ledger claim and the write.
  const desk = await resolveDeskReach(ctx, scope)
  if (!desk.ok) return { ok: false, error: desk.error }
  if (!desk.reach.canWrite) return { ok: false, error: "Your seat can read the support queue but not change it." }
  if (!ticketInDeskReach(desk.reach, before)) return { ok: false, error: "Ticket not found" }
  // A deletion request is completed or refused by platform staff, from their console, with the reason.
  if ((before as { category?: string | null }).category === "account_deletion") return { ok: false, error: "VIPAgents.ai support closes an account deletion request." }
  // C23 — a status CHANGE carries its reason (lib/kernel/status-override.ts decideStatusOverride, the ONE decision); a
  // priority-only edit (status unchanged) is not a status pick and needs none.
  const statusChange = before.status !== status
    ? decideStatusOverride({ entity: "support_ticket", from: before.status, to: status, reason: change?.reason ?? null, actor: { userId: ctx.userId ?? null, userType: ctx.userType ?? null } })
    : null
  if (statusChange && !statusChange.ok) return { ok: false, error: statusChange.message }

  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const result = await withActionLedger<{ ok: true } | { ok: false; error: string }>(
    {
      brokerageId: before.brokerage_id, action: "support.ticket.status_change",
      actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null },
      subject: { type: "support_ticket", id: ticketId },
      reasonDetail: `${before.status ?? "?"} → ${status} from the support desk${statusChange?.ok ? `: ${statusChange.reason}` : ""}`.slice(0, 500),
      idempotencyKey: `support_status:${ticketId}:${before.status ?? "?"}->${status}:${before.updated_at ?? "never"}`,
      riskClass: "LOW_RISK_WRITE", channel: "support", detail: { lane: before.lane, from: before.status, to: status, priority: update.priority ?? null, ...(statusChange?.ok ? statusOverrideDetail(statusChange, { userId: ctx.userId ?? null, userType: ctx.userType ?? null }) : {}) },
    },
    async () => {
      // A tenant scope pins the write to the session tenant; only platform support is unpinned.
      // PROVE the write. A brokerage-scoped update that matches no row returns
      // error:null with zero rows — indistinguishable from success unless the rows
      // are counted, which is how the optimistic status flip in the queue UI could
      // report "Ticket marked resolved" for a ticket in another tenant. The write and
      // its { error } read are ONE statement (swallowed-refusal-census reads per statement).
      const { data: updated, error } = await scopeTicketQuery(svc.from("support_tickets").update(update).eq("id", ticketId), scope).select("id")
      if (error) return { ok: false, error: tenantSafeError("The ticket status could not be changed", error.message) }
      if ((updated?.length ?? 0) === 0) return { ok: false, error: "Ticket not found" }
      // The requester learns the outcome (a resolved ticket invites a reply, which reopens it — support-thread.ts).
      if ((status === "resolved" || status === "closed") && before.submitted_by_user_id && before.submitted_by_user_id !== ctx.userId) {
        const { error: nErr } = await svc.from("notifications").insert({
          user_id: before.submitted_by_user_id, brokerage_id: before.brokerage_id, type: status === "resolved" ? "support_ticket_resolved" : "support_ticket_closed",
          title: `${status === "resolved" ? "Resolved" : "Closed"}: ${(before.subject ?? "your support ticket").slice(0, 80)}`,
          body: status === "resolved" ? "Your office marked this ticket resolved. If it is not fixed, reply on the ticket and it reopens." : "Your office closed this ticket. Reply on the ticket any time to reopen it.",
          entity_type: "support_ticket", entity_id: ticketId, priority: "medium", is_read: false,
        })
        if (nErr) console.error("[support] closure bell refused:", nErr.message)
      }
      return { ok: true }
    },
    {
      settle: (r) => ({ status: r.ok ? "executed" : "failed", outcome: r.ok ? `status:${status}` : "not_changed", error: r.ok ? null : r.error }),
      // A replay means this exact transition already ran from this exact prior state — report it done, never re-write.
      replay: (claim) => (claim.kind === "refused" ? { ok: false, error: `Not recorded: ${claim.error}` } : { ok: true }),
    },
    { client: svc },
  )
  if (!result.ok) return result

  revalidatePath("/dashboard/admin/support-tickets")
  return { ok: true }
}

// ─── Ask for an account to be deleted (wave 160 LP2) ─────────────────────────
// The request door only: it records who asked, for what, and puts it on the platform's clock (lib/support/support-sla.ts,
// acknowledge in 2 business days, complete or explain in 30). NOTHING here deletes; deletion is the two-person procedure in
// docs/operations/POST-TERMINATION-DATA-DELETION-PROCEDURE.md. Retention expiry never deletes on its own ("Keep no clock").
type DeletionScope = "tenant" | "seat"
const DELETION_SUBJECT: Record<DeletionScope, string> = {
  tenant: "Account deletion request: the brokerage account",
  seat: "Account deletion request: one person's account",
}

export async function requestAccountDeletion(input: { scope: "tenant" | "seat"; confirmEmail: string }): Promise<{ ok: true; id: string; already: boolean } | { ok: false; error: string }> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.userId || !ctx.brokerageId) return { ok: false, error: "Please sign in." }
  const userId = ctx.userId, brokerageId = ctx.brokerageId
  const scope: DeletionScope | null = input?.scope === "tenant" || input?.scope === "seat" ? input.scope : null
  if (!scope) return { ok: false, error: "Say which account: the brokerage account, or your own." }
  const { data: auth } = await (await createClient()).auth.getUser()
  const email = String(auth?.user?.email ?? "").trim().toLowerCase()
  if (!email || String(input.confirmEmail ?? "").trim().toLowerCase() !== email) return { ok: false, error: "Type your account email exactly to confirm. Nothing was recorded." }

  const svc = createServiceClient()
  const unreadable = { ok: false as const, error: "Your account could not be checked, so nothing was recorded. Please try again." }
  const { data: tenant, error: tenantError } = await svc.from("brokerages").select("plan_tier, billing_metadata").eq("id", brokerageId).maybeSingle()
  if (tenantError) return unreadable
  const planTier = (tenant as { plan_tier?: string | null } | null)?.plan_tier ?? null
  const { resolveOwnerOfRecordSeat } = await import("@/lib/kernel/resolve-user-office")
  const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  const owner = await resolveOwnerOfRecordSeat(svc, brokerageId, { roster: ["agent", ...TENANT_ADMIN_USER_TYPES], billingMetadata: (tenant as { billing_metadata?: unknown } | null)?.billing_metadata ?? null })
  if (!owner.ok) return unreadable
  const ownerOfRecord = owner.seat?.id === userId && (owner.basis === "owner_of_record" || planTier === "solo_agent")
  if (scope === "tenant" && !ownerOfRecord && ctx.userType !== "broker_owner") return { ok: false, error: "Only the brokerage owner can ask for the brokerage account to be deleted. Nothing was recorded." }

  // The account that pays owes first, whichever button was pressed.
  if (scope === "tenant" || ownerOfRecord || planTier === "solo_agent") {
    const { data: unpaid, error: unpaidError } = await svc.from("billing_invoices").select("id").eq("brokerage_id", brokerageId).eq("status", "open").limit(1)
    const { data: late, error: lateError } = await svc.from("subscriptions").select("id").eq("brokerage_id", brokerageId).eq("status", "past_due").limit(1)
    if (unpaidError || lateError) return unreadable
    if ((unpaid ?? []).length || (late ?? []).length) return { ok: false, error: "There is an outstanding balance on this account. Pay or resolve it first. Nothing was recorded." }
  }
  let dsr = svc.from("data_subject_requests").select("id").eq("brokerage_id", brokerageId).in("status", ["received", "in_progress"])
  if (scope === "seat") dsr = dsr.eq("subject_user_id", userId)
  const { data: openRequests, error: dsrError } = await dsr.limit(1)
  if (dsrError) return unreadable
  if ((openRequests ?? []).length) return { ok: false, error: "A data request on this account is still open. It has to be answered before a deletion can be recorded." }

  const subject = DELETION_SUBJECT[scope]
  const { data: mineData, error: mineError } = await svc.from("support_tickets").select("id, status").eq("lane", "tenant_to_platform").eq("brokerage_id", brokerageId).eq("submitted_by_user_id", userId).eq("subject", subject).limit(200)
  if (mineError) return { ok: false, error: "Your earlier requests could not be checked, so nothing was recorded. Please try again." }
  const rows = (mineData ?? []) as Array<{ id: string; status: string }>
  const open = rows.find((t) => t.status === "open" || t.status === "in_progress")
  if (open) return { ok: true, id: open.id, already: true }
  // ONE TICKET PER REQUEST under concurrency, with no new table and no migration: the ticket's primary key is derived from who
  // asks, for what, and how many requests they have closed, so two simultaneous calls compute the same id and the second is
  // refused 23505 by the key.
  const { createHash, randomUUID } = await import("node:crypto")
  const idFor = (salt: string) => {
    const h = createHash("sha256").update(`account-deletion:${brokerageId}:${userId}:${scope}:${rows.length}${salt}`).digest("hex")
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
  }
  const ticketId = idFor("")

  const description = [
    `Requested by user ${userId} (account email typed to confirm). Scope: ${scope === "tenant" ? "the brokerage account" : "this person's own account only; the brokerage's records are not theirs to delete"}.`,
    "Nothing has been deleted. Run docs/operations/POST-TERMINATION-DATA-DELETION-PROCEDURE.md with two platform staff.",
    "Check by hand first: legal hold and regulator request (no field records either).",
  ].join("\n")
  let ran = false
  const run = async (): Promise<{ ok: true; id: string; already: boolean } | { ok: false; error: string }> => {
    ran = true
    const insert = async (id: string) => {
      const { data, error } = await svc.from("support_tickets").insert({
        id, brokerage_id: brokerageId, agent_id: ctx.agentId, submitted_by_user_id: userId, lane: "tenant_to_platform",
        subject, description, category: DELETION_CATEGORY, priority: "high", status: "open",
      }).select("id").single()
      return { data, error }
    }
    let id = ticketId
    let { data, error } = await insert(ticketId)
    // "Already requested" ONLY when the row holding the key is this person's OPEN platform-lane deletion request in this tenant.
    // A submitter may insert any id (m468), and an old ticket can be resolved or re-subjected. The second key is derived too,
    // so two concurrent calls on a squatted id still converge; a random id last, so a request is never lost.
    for (const next of [idFor(":squatted"), randomUUID()]) {
      if ((error as { code?: string } | null)?.code !== "23505") break
      const { data: holder, error: holderError } = await svc.from("support_tickets").select("brokerage_id, submitted_by_user_id, lane, subject, status").eq("id", id).maybeSingle()
      if (holderError) return { ok: false, error: "Your earlier requests could not be checked, so nothing was recorded. Please try again." }
      const h = holder as { brokerage_id?: string; submitted_by_user_id?: string; lane?: string; subject?: string; status?: string } | null
      if (!h && id !== ticketId) break // the fallback key was refused with nobody holding it: report the refusal
      if (h && h.brokerage_id === brokerageId && h.submitted_by_user_id === userId && h.lane === "tenant_to_platform" && h.subject === subject && (h.status === "open" || h.status === "in_progress")) return { ok: true, id, already: true }
      id = next
      ;({ data, error } = await insert(id))
    }
    if (error || !data) return { ok: false, error: tenantSafeError("Your request could not be recorded", error?.message) }
    const { notifyTicketAnsweringSide, triageSupportTicket } = await import("@/lib/support/ticket-triage")
    await notifyTicketAnsweringSide(svc, { lane: "tenant_to_platform", brokerageId, ticketId: data.id as string, subject, description, priority: "high" })
    // The request records its own triage (no model; the fixed wording), so the hourly sweep never re-triages it.
    const triage = await triageSupportTicket(svc, { ticketId: data.id as string, brokerageId, lane: "tenant_to_platform", subject, description, category: DELETION_CATEGORY, priority: "high", submitterUserId: userId })
    if (triage.error) console.error("[account-deletion] triage:", triage.error)
    return { ok: true, id: data.id as string, already: false }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const result = await ledgerSessionAction(
    { brokerageId, action: "account.deletion.request", actor: { type: "user", userId }, subject: { type: "user", id: userId }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED", idempotencyKey: `account_deletion:${ticketId}`, detail: { scope } },
    run,
    { client: svc },
  )
  if (!ran) {
    const refused = result as { success?: boolean; ok?: boolean; error?: string }
    if (refused.success === false || refused.ok === false) return { ok: false, error: "Your request could not be recorded. Please try again." }
    return { ok: true, id: ticketId, already: true }
  }
  revalidatePath("/dashboard/profile")
  return result as { ok: true; id: string; already: boolean } | { ok: false; error: string }
}

// ─── Office intake from every channel (wave 147, lane 147H — ruling 15) ───────
/**
 * The office LOGS a support request it received by phone, email, text or in person, on the requester's behalf — the
 * same ticket, AI triage, SLA clock and closure as one raised in the app (lib/support/ticket-triage.ts
 * openInboundSupportTicket, the one non-session intake door). Gate first: the caller must hold the office desk scope
 * of their OWN tenant (resolveQueueScope → kind "tenant"; platform support is not a party to this lane). The requester
 * is resolved by email INSIDE the session tenant and must be a member of it (proved again in the door). A double
 * submit of the same request replays to the same ticket (the ledger key is the request's own fingerprint).
 */
export async function logSupportRequestOnBehalf(input: {
  submitterEmail: string
  channel: "phone" | "email" | "sms" | "in_person"
  subject: string
  body: string
}): Promise<{ ok: true; ticketId: string; created: boolean } | { ok: false; error: string }> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) return { ok: false, error: "Unauthorized" }
  const scope = await resolveQueueScope(ctx)
  if (scope.kind !== "tenant") return { ok: false, error: scope.kind === "platform" ? "Platform support does not log tickets into a brokerage's office queue" : "Forbidden" }
  const channel = (["phone", "email", "sms", "in_person"] as const).includes(input.channel) ? input.channel : null
  if (!channel) return { ok: false, error: "Say how the request was received" }
  const email = String(input.submitterEmail ?? "").trim().toLowerCase()
  const body = String(input.body ?? "").trim()
  if (!email || !body) return { ok: false, error: "The requester's email and what they asked are required" }

  // The desk reach (wave 159, 159A4): a seat that may write, logging for a person it answers for — the tenant's support seat
  // and a tenant-wide seat for anyone of the tenant, a team lead / office broker for the people of their teams / offices.
  const desk = await resolveDeskReach(ctx, scope)
  if (!desk.ok) return { ok: false, error: desk.error }
  if (!desk.reach.canWrite) return { ok: false, error: "Your seat can read the support queue but not log requests into it." }

  const svc = createServiceClient()
  const { data: requester, error: rErr } = await svc.from("users").select("id").eq("brokerage_id", scope.brokerageId).ilike("email", email).limit(1).maybeSingle()
  if (rErr) return { ok: false, error: tenantSafeError("The requester could not be looked up", rErr.message) }
  if (!requester) return { ok: false, error: "No one with that email works with this office" }
  if (desk.reach.kind === "scoped" && !desk.reach.scope.userIds.includes((requester as { id: string }).id)) {
    return { ok: false, error: "No one with that email works with this office" }
  }
  const { createHash } = await import("node:crypto")
  const fingerprint = createHash("sha256").update(`${(requester as { id: string }).id}|${channel}|${input.subject ?? ""}|${body}`).digest("hex").slice(0, 24)
  const { openInboundSupportTicket } = await import("@/lib/support/ticket-triage")
  const r = await openInboundSupportTicket(svc, {
    brokerageId: scope.brokerageId, senderUserId: (requester as { id: string }).id, channel,
    provider: "office_log", providerRef: `${ctx.userId}:${fingerprint}`, subject: input.subject ?? null, body,
  })
  if (!r.ok || !r.ticketId) return { ok: false, error: r.error ?? "The request could not be logged" }
  revalidatePath("/dashboard/admin/support-tickets")
  return { ok: true, ticketId: r.ticketId, created: r.created }
}

// ─── Admin/support: brokerage ticket thread (view + reply) ───────────────────
// Same postTicketReply/loadTicketThread rail the platform console and the
// tenant help UI use — here gated to admin roles and pinned to the caller's
// brokerage (tenant anchor) unless the caller is platform staff.

/** Resolve a ticket the caller is allowed to touch, WITH ITS LANE, or nothing. */
async function resolveAdminTicketScope(ticketId: string, mode: "read" | "write" = "read"): Promise<
  | { ok: true; svc: ReturnType<typeof createServiceClient>; userId: string; lane: string }
  | { ok: false }
> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) return { ok: false }
  const scope = await resolveQueueScope(ctx)
  if (scope.kind === "refused") return { ok: false }
  // The desk reach (wave 159, 159A4) — resolved before the ticket is read; a reply needs a seat that may write.
  const desk = await resolveDeskReach(ctx, scope)
  if (!desk.ok) return { ok: false }
  if (mode === "write" && !desk.reach.canWrite) return { ok: false }
  const svc = createServiceClient()
  const { data: t, error } = await svc
    .from("support_tickets")
    .select("id, brokerage_id, lane, agent_id, submitted_by_user_id")
    .eq("id", ticketId)
    .maybeSingle()
  // The refusal is READ and SAID: a refused ticket read is a permissions/outage event, never "no ticket".
  if (error) { console.error("[support] ticket thread scope read refused:", error.message); return { ok: false } }
  if (!t) return { ok: false }
  // The thread (support_ticket_messages) inherits the parent's scope — m468's rule —
  // so the ONE predicate decides here, before any message is read or posted.
  if (!ticketWithinScope(t as { brokerage_id?: string | null }, scope)) return { ok: false }
  if (!ticketInDeskReach(desk.reach, t as { agent_id?: string | null; submitted_by_user_id?: string | null })) return { ok: false }
  return { ok: true, svc, userId: ctx.userId, lane: String((t as { lane?: string | null }).lane ?? "") }
}

export async function getBrokerageTicketThread(
  ticketId: string,
): Promise<import("@/lib/support/support-thread").TicketThread | null> {
  const scope = await resolveAdminTicketScope(ticketId, "read")
  if (!scope.ok) return null
  const { loadTicketThread } = await import("@/lib/support/support-thread")
  return loadTicketThread(scope.svc, ticketId)
}

export async function replyToBrokerageTicket(input: {
  ticketId: string
  body: string
}): Promise<{ ok: boolean; error?: string }> {
  const scope = await resolveAdminTicketScope(input.ticketId, "write")
  if (!scope.ok) return { ok: false, error: "Ticket not found" }
  const { postTicketReply } = await import("@/lib/support/support-thread")
  // WHICH SIDE OF THE THREAD THIS IS DEPENDS ON THE LANE, and it used to be
  // hard-coded to "tenant".
  //
  //   user_to_brokerage — the brokerage's office staff ARE the answering side.
  //     Their reply is the one that stamps first_response_at and moves the ticket
  //     open→in_progress, and it must notify the SUBMITTER. Posting it as "tenant"
  //     stamped nothing and notified the platform, which is not a party to this
  //     lane at all.
  //   tenant_to_platform — the brokerage is the ASKING side, replying to the
  //     platform. "tenant" is correct there, and unchanged.
  const authorKind = ticketAnsweredBy(scope.lane) === "brokerage_office" ? "staff" : "tenant"
  const r = await postTicketReply(scope.svc, {
    ticketId: input.ticketId,
    authorUserId: scope.userId,
    authorKind,
    body: input.body,
  })
  if (!r.ok) return { ok: false, error: r.error }
  revalidatePath("/dashboard/admin/support-tickets")
  return { ok: true }
}

// ─── Help center: knowledge articles + KB topics ─────────────────────────────
export async function searchHelp(query?: string): Promise<HelpArticle[]> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) return []
  const supabase = await createClient()
  const q = query?.trim()

  // Published knowledge articles (brokerage-scoped or platform-wide).
  let artQ = supabase
    .from("knowledge_articles")
    .select("id, title, excerpt, category, slug, helpful_count, view_count, brokerage_id")
    .eq("status", "published")
    .order("helpful_count", { ascending: false })
    .limit(50)
  if (q) artQ = artQ.or(`title.ilike.%${q}%,content.ilike.%${q}%`)
  const { data: articles } = await artQ

  // Active KB help topics.
  let kbQ = supabase
    .from("help_topics_kb")
    .select("id, title, content, category, is_active, brokerage_id")
    .eq("is_active", true)
    .limit(50)
  if (q) kbQ = kbQ.or(`title.ilike.%${q}%,content.ilike.%${q}%`)
  const { data: topics } = await kbQ

  const fromArticles: HelpArticle[] = (articles ?? [])
    .filter((a: Record<string, unknown>) => !a.brokerage_id || a.brokerage_id === ctx.brokerageId)
    .map((a: Record<string, unknown>) => ({
      id: a.id as string,
      source: "article" as const,
      title: a.title as string,
      excerpt: (a.excerpt as string | null) ?? null,
      category: (a.category as string | null) ?? null,
      slug: (a.slug as string | null) ?? null,
      helpfulCount: (a.helpful_count as number | null) ?? 0,
      viewCount: (a.view_count as number | null) ?? 0,
    }))

  const fromTopics: HelpArticle[] = (topics ?? [])
    .filter((t: Record<string, unknown>) => !t.brokerage_id || t.brokerage_id === ctx.brokerageId)
    .map((t: Record<string, unknown>) => ({
      id: t.id as string,
      source: "kb" as const,
      title: t.title as string,
      excerpt: ((t.content as string | null) ?? "").slice(0, 160) || null,
      category: (t.category as string | null) ?? null,
      slug: null,
      helpfulCount: 0,
      viewCount: 0,
    }))

  return [...fromArticles, ...fromTopics]
}

export async function getHelpArticle(
  id: string,
  source: "article" | "kb",
): Promise<{ title: string; content: string; category: string | null } | null> {
  const ctx = await getStaffAgentContext()
  if (!ctx.isAuthenticated) return null
  const supabase = await createClient()

  if (source === "kb") {
    const { data } = await supabase
      .from("help_topics_kb")
      .select("title, content, category, is_active, brokerage_id")
      .eq("id", id)
      .maybeSingle()
    if (!data || !data.is_active) return null
    if (data.brokerage_id && data.brokerage_id !== ctx.brokerageId) return null
    return { title: data.title as string, content: (data.content as string) ?? "", category: (data.category as string | null) ?? null }
  }

  const svc = createServiceClient()
  const { data } = await svc
    .from("knowledge_articles")
    .select("title, content, category, status, brokerage_id")
    .eq("id", id)
    .maybeSingle()
  if (!data || data.status !== "published") return null
  if (data.brokerage_id && data.brokerage_id !== ctx.brokerageId) return null
  // Best-effort view bump.
  try { await svc.rpc("increment_knowledge_article_view", { p_article_id: id }) } catch { /* optional RPC */ }
  return { title: data.title as string, content: (data.content as string) ?? "", category: (data.category as string | null) ?? null }
}

export async function voteArticleHelpful(
  id: string,
  helpful: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await getStaffAgentContext()
  if (!ctx.isAuthenticated) return { ok: false, error: "Unauthorized" }
  const svc = createServiceClient()
  const col = helpful ? "helpful_count" : "not_helpful_count"

  // CROSS-TENANT (wave 159, lane 159A4, §7.2). The counter took ANY article id: a signed-in seat of tenant A moved the
  // helpful / not-helpful counts on tenant B's own articles (and on drafts nobody may see). The article is now read first
  // and must be one getHelpArticle would show this caller — published, and the platform's or the caller's own tenant's —
  // before the counter moves. A refused read refuses.
  if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return { ok: false, error: "Article not found" }
  const { data: article, error: articleErr } = await svc
    .from("knowledge_articles")
    .select("id, status, brokerage_id")
    .eq("id", id)
    .maybeSingle()
  if (articleErr) return { ok: false, error: tenantSafeError("Your vote could not be recorded", articleErr.message) }
  const a = article as { status: string | null; brokerage_id: string | null } | null
  if (!a || a.status !== "published" || (a.brokerage_id !== null && a.brokerage_id !== ctx.brokerageId)) {
    return { ok: false, error: "Article not found" }
  }

  // ATOMIC. This was a read-modify-write: two people voting on the same article
  // in the same moment both read N and both wrote N+1, so one vote was lost.
  // public.increment is the counter primitive built for exactly this — it is
  // SECURITY DEFINER but NOT a generic increment: it hard-allowlists four
  // (table, column) pairs (ai_video_projects.view_count and the three
  // knowledge_articles counters), raises on anything else, and quotes the
  // identifiers with format(%I). One statement, no lost update.
  const { error } = await svc.rpc("increment", {
    table_name:  "knowledge_articles",
    row_id:      id,
    column_name: col,
  })

  if (error) {
    // The allowlist rejects anything unexpected, so a failure here is real —
    // report it rather than silently falling back to the racy path.
    return { ok: false, error: tenantSafeError("Your vote could not be recorded", error.message) }
  }
  return { ok: true }
}
