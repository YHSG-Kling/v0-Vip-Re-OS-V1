"use server"

/**
 * app/actions/command-center.ts
 *
 * Approve / reject mutations for the Agent Command Center approval queue.
 * Approve routes through the REAL executors (executeAction /
 * executeAssetManagerAction) so the governance contract holds: a human
 * approver's id is stamped (approved_by) before the action executes — there is
 * no autonomous self-execution. Reject transitions a proposed action to
 * 'skipped' with the same approver provenance.
 */
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { revalidatePath } from "next/cache"
import { executeAction } from "@/lib/agents/marketing-agent-actions"
import { executeAssetManagerAction } from "@/lib/agents/asset-manager-actions"
import { executeAdManagerAction } from "@/lib/ads/ad-manager"
import { approveContentSource, rejectContentSource, CONTENT_PIECE_QUEUES, type ContentQueue } from "@/lib/kernel/approval-sources"

type Queue = "marketing" | "asset" | "ads" | "client_message" | "held_send" | ContentQueue
type AgentQueue = "marketing" | "asset" | "ads"
const TABLE: Record<AgentQueue, "marketing_agent_actions" | "asset_manager_actions" | "ad_manager_actions"> = {
  marketing: "marketing_agent_actions",
  asset:     "asset_manager_actions",
  ads:       "ad_manager_actions",
}
/** One of the three agent-action queues (TABLE's keys). Every other queue is decided by its own door before this point; a queue
 *  that is none of them is refused rather than read from an undefined table (fail closed: an exported server action takes any
 *  string). */
const isAgentQueue = (q: unknown): q is AgentQueue => typeof q === "string" && Object.prototype.hasOwnProperty.call(TABLE, q)

/** Resolve the acting user and confirm they may approve agent actions. */
async function requireApprover(): Promise<{ userId: string; brokerageId: string; isSuperadmin: boolean; role: string } | { error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "Not authenticated" }
  const { data: u, error: uErr } = await supabase
    .from("users")
    .select("user_type, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  // WAVE 159 (lane 159A0b): a refused seat read REFUSES (it read as "agent" before — a refusal that only happened to be safe).
  if (uErr) return { error: "Your account could not be read — try again in a moment." }
  const role = u?.user_type ?? "agent"
  // THE APPROVER SEATS, DERIVED (wave 159 resume, lane 159A0b — CLAUDE.md §4: the tenant roster is never copied; the hand-typed
  // three-role list that stood here was a second roster in a file that also decided lead messages, and the Command Center's
  // buttons kept a third copy of it). AGENT_ACTION_APPROVER_USER_TYPES (lib/auth/resolve-user-role.ts) is the brokerage-money
  // tier with `broker_admin` held out by name: the same three seats as before, unchanged, and the SAME constant the buttons read.
  // A message to a LEAD is then decided by the lead rule (clientMessageReach).
  // isSuperadmin below stays dead-false: 0 live rows store user_type 'superadmin' (platform staff live in platform_role).
  const { AGENT_ACTION_APPROVER_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  if (!AGENT_ACTION_APPROVER_USER_TYPES.has(role)) return { error: "Not authorized to approve agent actions" }
  // WAVE 159 (lane 159A0b, §7.1 items 1 and 8): an approver with NO brokerage is refused here, once, for every door below. The
  // tenant checks downstream (loadScopedAction, approveContentSource) were written `brokerageId && row.brokerage_id !== …`, so a
  // null tenant skipped them and approved ANY tenant's action (fail open). There is no tenant to approve in without one.
  if (!u?.brokerage_id) return { error: "Your account has no brokerage — nothing to approve." }
  // N25 (wave 159 round QZ, lane AU — architectural law 4): NO AI SEAT MAY APPROVE, whatever person's seat its row carries
  // (lib/kernel/approval-authority.ts machineDeciderRefusal — a non-human platform_role, the service seat 'system', or any
  // tenant's named AI ISA). Every door behind this gate — approveAgentAction / rejectAgentAction for the marketing, asset, ads,
  // content and held-send queues — inherits the refusal. Fail closed: an unreadable seat refuses.
  const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusal(createServiceClient(), user.id)
  if (machine) return { error: `Not authorized to approve agent actions — ${machine}.` }
  return { userId: user.id, brokerageId: u.brokerage_id, isSuperadmin: role === "superadmin", role }
}

type Approver = { userId: string; brokerageId: string; isSuperadmin: boolean; role: string }

/**
 * WAVE 159 round QZ (lane QA, owner directive 2026-12-15 §2): a ROUTINE CLIENT MESSAGE is decided by whoever the delegated-
 * authority rule admits — the assigned agent, a coordinator or human ISA assigned to the client, an admin, team lead or
 * compliance officer whose scope covers it (lib/kernel/approval-authority.ts DECISION_DOMAINS.routine_message) — not only the
 * three approver seats. The SESSION gives the person and the tenant (never the request body); the seat is the database's.
 */
async function requireSessionSeat(): Promise<Approver | { error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "Not authenticated" }
  const { data: u, error: uErr } = await supabase.from("users").select("user_type, brokerage_id").eq("id", user.id).maybeSingle()
  if (uErr) return { error: "Your account could not be read — try again in a moment." }
  if (!u?.brokerage_id) return { error: "Your account has no brokerage — nothing to approve." }
  // N25 (lane AU): the same machine refusal as requireApprover — every door behind this seat (clientMessageDecision,
  // recordMachineGrantAction, revokeMachineGrantAction, setDecisionCoverageAction) refuses an AI seat before it reads a fact.
  const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusal(createServiceClient(), user.id)
  if (machine) return { error: `Not authorized — ${machine}.` }
  return { userId: user.id, brokerageId: u.brokerage_id, isSuperadmin: false, role: u.user_type ?? "" }
}

/**
 * THE CLIENT-MESSAGE DECISION (approve or reject), for every seat the delegated-authority rule admits:
 *   1. the approver seats keep the office rule they always had (clientMessageReach — its refusals word for word);
 *   2. EVERY seat is then re-checked AT EXECUTION (authorizeDecisionActor): seat active, membership active and covering the
 *      client, canonical reach — a revoked or inactive person's queued decision is refused here and handed on (rerouteDecision);
 *   3. the decision is CLAIMED on the ledger per message revision (decideWithClaim): two people deciding at once produce one
 *      approval and one send, and the loser is told who holds it.
 */
async function clientMessageDecision(verdict: "approve" | "reject", actionId: string, editedBody?: string, seenRevision?: string) {
  const actor = await requireSessionSeat()
  if ("error" in actor) return { ok: false, error: actor.error }
  const { AGENT_ACTION_APPROVER_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  if (AGENT_ACTION_APPROVER_USER_TYPES.has(actor.role)) {
    const reach = await clientMessageReach(actor, actionId)
    if (!reach.ok) return { ok: false, error: reach.error }
  }
  const svc = createServiceClient()
  const authority = await import("@/lib/kernel/approval-authority")
  const resource = { kind: "client_message" as const, id: actionId }
  const may = await authority.authorizeDecisionActor(svc, { brokerageId: actor.brokerageId, userId: actor.userId, domain: "routine_message", resource })
  if (!may.ok) {
    if (may.unreadable) return { ok: false, error: `Nothing was decided — ${may.reason}. Try again in a moment.` }
    // A decision that had been ROUTED to this person (queued for them) is handed on now — never left with someone who may not take it.
    const { data: routed } = await svc.from("agent_action_ledger").select("id, detail").eq("brokerage_id", actor.brokerageId)
      .eq("action", authority.DECISION_LEDGER_ACTIONS.route).eq("subject_id", actionId).limit(50)
    const wasMine = ((routed ?? []) as Array<{ detail?: { assignee_user_id?: string } | null }>).some((r) => r.detail?.assignee_user_id === actor.userId)
    if (wasMine) {
      const next = await authority.rerouteDecision(svc, { brokerageId: actor.brokerageId, domain: "routine_message", resource, refusedUserId: actor.userId })
      const handed = next.ok ? (next.decided ? ` It was handed to ${next.decided.name}.` : " Nobody else in scope may decide it, so it was escalated.") : ""
      return { ok: false, error: `Not decided — ${may.reason}.${handed}` }
    }
    return { ok: false, error: `Not decided — ${may.reason}.` }
  }
  // BOUND TO THE VERSION THE PERSON SAW (EV-AUTH-04): a card carries the revision it showed; a substantive change since then is
  // a different message and needs its own decision. A whitespace or tracking-parameter change keeps the revision (EV-AUTH-05).
  if (typeof seenRevision === "string" && seenRevision && may.revision && seenRevision !== may.revision) {
    return { ok: false, status: "skipped", error: "Not decided — this message changed after you opened it. Review the new version and decide again." }
  }
  const decided = await authority.decideWithClaim(svc, {
    brokerageId: actor.brokerageId, actor: { type: "user", userId: actor.userId },
    resource: { kind: "client_message", id: actionId, revision: may.revision ?? "unversioned" }, verdict,
    detail: { decider_seat: may.candidate.seat, why: may.candidate.why },
  }, async () => {
    if (verdict === "approve") {
      const { approveClientMessage } = await import("@/lib/agents/agent-client-messages")
      const res = await approveClientMessage(actionId, actor.userId, editedBody, undefined, undefined, { brokerageId: actor.brokerageId })
      return { ok: res.status === "sent", status: res.status as string, result: res.result as Record<string, unknown> | undefined }
    }
    const { rejectClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await rejectClientMessage(actionId, actor.userId, undefined, undefined, { brokerageId: actor.brokerageId })
    return { ok: !!res.ok, status: "rejected", result: undefined }
  })
  if (!decided.ok) return { ok: false, status: "skipped", error: decided.reason }
  await recordClientMessageDecision(actionId, actor, verdict === "approve" ? "approved" : "rejected", verdict === "approve" ? editedBody : undefined)
  revalidatePath("/dashboard/admin/command-center")
  return verdict === "approve"
    ? { ok: decided.result.status === "sent", status: decided.result.status, result: decided.result.result }
    : { ok: decided.result.ok, status: "rejected" as const }
}
type Reach = { ok: true } | { ok: false; error: string }

/** WAVE 159 (lane 159A0b) — the agent (agents.id) who works ONE contact, read inside the SESSION tenant. A refused read refuses. */
async function contactAgentInTenant(svc: ReturnType<typeof createServiceClient>, brokerageId: string, contactId: string): Promise<{ ok: true; agentId: string | null } | { ok: false; error: string }> {
  const { data, error } = await svc.from("contacts").select("agent_id").eq("id", contactId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The recipient could not be read — nothing was decided. Try again in a moment." }
  if (!data) return { ok: false, error: "This message's recipient is not in your brokerage." }
  return { ok: true, agentId: (data as { agent_id: string | null }).agent_id ?? null }
}

/** The ONE reach rule (lib/auth/agent-work-oversight.ts assertOverseesAgentWork) for an approver over an agent's client work:
 *  an office broker decides the work of their offices' agents, the tenant owner (or a one-office tenant) every agent's; work
 *  with no agent only a tenant-wide seat. */
async function approverReaches(svc: ReturnType<typeof createServiceClient>, actor: Approver, agentId: string | null, what: string): Promise<Reach> {
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const r = await assertOverseesAgentWork(svc, { userId: actor.userId, brokerageId: actor.brokerageId, userType: actor.role }, { agentId }, what)
  return r.ok ? { ok: true } : { ok: false, error: r.error }
}

/**
 * WAVE 159 (lane 159A0b, §7.1 item 1 — cross-tenant approve-and-send). approveAgentAction / rejectAgentAction handed the
 * client_message id straight to approveClientMessage, which claimed the row by id alone on the service client: a broker of
 * brokerage A who learned a message id of brokerage B approved it, and the message SENT to B's client (and the compliance
 * ledger recorded A's broker in B's books). Now, BEFORE any ledger write, claim or send: the message is read inside the
 * SESSION tenant (not found = refused), its owning agent is the recipient contact's agent (else the listing's / deal's it is
 * about), and the approver must reach that agent's work (the office rule). A message to a LEAD that never became a contact
 * belongs to the brokerage (§5 — leads are the brokerage's) and is decided by any approver of its tenant. The claim itself is
 * pinned to the tenant too (approveClientMessage / rejectClientMessage `pin`), the floor under this gate.
 */
async function clientMessageReach(actor: Approver, actionId: string): Promise<Reach> {
  const svc = createServiceClient()
  const { data: m, error } = await svc.from("agent_client_messages")
    .select("id, recipient_contact_id, recipient_lead_id, entity_type, entity_id")
    .eq("id", actionId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The message could not be read — nothing was sent. Try again in a moment." }
  if (!m) return { ok: false, error: "This message is not in your brokerage." }
  const msg = m as { recipient_contact_id: string | null; recipient_lead_id: string | null; entity_type: string | null; entity_id: string | null }
  let agentId: string | null = null
  if (msg.recipient_contact_id) {
    const c = await contactAgentInTenant(svc, actor.brokerageId, msg.recipient_contact_id)
    if (!c.ok) return c
    agentId = c.agentId
  }
  if (!agentId && msg.entity_id && (msg.entity_type === "listing" || msg.entity_type === "transaction")) {
    const table = msg.entity_type === "listing" ? "listings" : "transactions"
    const { data: e, error: eErr } = await svc.from(table).select("agent_id").eq("id", msg.entity_id).eq("brokerage_id", actor.brokerageId).maybeSingle()
    if (eErr) return { ok: false, error: "The record this message is about could not be read — nothing was sent." }
    if (!e) return { ok: false, error: "The record this message is about is not in your brokerage." }
    agentId = (e as { agent_id: string | null }).agent_id ?? null
  }
  if (!agentId && !msg.recipient_contact_id && msg.recipient_lead_id) {
    // A message to a LEAD is lead work, so THE lead rule decides it (lib/auth/lead-visibility.ts: the seat's lead-desk admission
    // and row scope, then the one lead read inside the session tenant) — not this file's approver list, which only says who may
    // open the approvals queue at all (test:lead-visibility-roster: no second lead roster beside the one resolver).
    const { resolveLeadVisibility, leadIdInScope } = await import("@/lib/auth/lead-visibility")
    const vis = await resolveLeadVisibility(svc, { userId: actor.userId, userType: actor.role, brokerageId: actor.brokerageId })
    if (!vis.allowed) {
      return { ok: false, error: vis.status === "unresolved"
        ? "Your Lead Desk access could not be confirmed — nothing was sent. Try again in a moment."
        : "A message to a lead is decided on the Lead Desk, and your seat is not on it." }
    }
    const judged = await leadIdInScope(svc, vis.scope, actor.brokerageId, msg.recipient_lead_id)
    if (judged.ok) return { ok: true }
    return { ok: false, error: judged.status === "unreadable" ? "The recipient lead could not be read — nothing was sent."
      : judged.status === "not_found" ? "This message's recipient is not in your brokerage."
      : "This message's recipient lead is not on your Lead Desk." }
  }
  return approverReaches(svc, actor, agentId, "client message")
}

/**
 * WAVE 159 (lane 159A0b, candidate row listHeldSendPageAction + the held-send decision behind it). A held send is a message to
 * ONE client; the office rule decides who may read or release it, exactly as for a client message. The hold names its contact in
 * its envelope (detail.held_send.params.contactId); a hold that names none is decided only by a tenant-wide seat.
 */
async function heldSendReach(actor: Approver, holdId: string): Promise<Reach> {
  const svc = createServiceClient()
  const { data, error } = await svc.from("agent_action_ledger").select("id, detail")
    .eq("id", holdId).eq("brokerage_id", actor.brokerageId).eq("action", "comms.decision.wait").maybeSingle()
  if (error) return { ok: false, error: "The held message could not be read — nothing was sent. Try again in a moment." }
  // Not a hold of THIS tenant: the kernel path below is pinned to the session tenant and refuses it itself ("not in your
  // brokerage"), leaving the attempt's receipt in the CALLER's own books (test:wave156-m K pins that receipt). Nothing of
  // another tenant is read, reserved or written on that path.
  if (!data) return { ok: true }
  const contactId = ((data as { detail?: any }).detail?.held_send?.params?.contactId as string | undefined) ?? null
  let agentId: string | null = null
  if (contactId) {
    const c = await contactAgentInTenant(svc, actor.brokerageId, contactId)
    if (!c.ok) return c
    agentId = c.agentId
  }
  return approverReaches(svc, actor, agentId, "held message")
}

/**
 * Record an outbound client-message decision to the Compliance Officer's audit ledger — the
 * verdict is recomputed SERVER-SIDE from the final copy + the recipient's live consent, so the
 * record is tamper-proof. Best-effort: never blocks or fails the approve/reject it documents.
 */
async function recordClientMessageDecision(
  actionId: string,
  actor: { userId: string; role: string; brokerageId: string },
  decision: "approved" | "rejected",
  editedBody?: string,
): Promise<void> {
  try {
    // WAVE 159 (lane 159A0b): pinned to the approver's tenant — the ledger row is written only into the approver's own books.
    // The predicate is UNCONDITIONAL (test:conditional-tenant-predicate): requireApprover already refused a seat with no
    // brokerage, and a missing tenant here records nothing rather than reading every tenant's message by id.
    if (!actor.brokerageId) return
    const svc = createServiceClient()
    const { data: m } = await svc.from("agent_client_messages")
      .select("brokerage_id, channel, body, recipient_contact_id")
      .eq("id", actionId)
      .eq("brokerage_id", actor.brokerageId)
      .maybeSingle()
    if (!m) return
    let consent = { recipientWithdrawn: false, emailRevoked: false, smsRevoked: false }
    if ((m as any).recipient_contact_id) {
      const { data: c } = await svc.from("contacts")
        .select("nurture_status, email_opt_out, email_unsubscribed, sms_opt_out")
        .eq("id", (m as any).recipient_contact_id).maybeSingle()
      if (c) consent = {
        recipientWithdrawn: (c as any).nurture_status === "withdrawn",
        emailRevoked: !!(c as any).email_opt_out || !!(c as any).email_unsubscribed,
        smsRevoked: !!(c as any).sms_opt_out,
      }
    }
    const { recordEgressComplianceDecision } = await import("@/lib/kernel/compliance-ledger")
    await recordEgressComplianceDecision({
      brokerageId: (m as any).brokerage_id ?? actor.brokerageId ?? "",
      actorUserId: actor.userId, actorRole: actor.role,
      queue: "client_message", entityId: actionId, channel: (m as any).channel ?? "portal",
      text: editedBody ?? (m as any).body ?? "", consent, decision,
    }, svc)
  } catch { /* audit is best-effort — never breaks the decision */ }
}

/**
 * Record a BROADCAST content decision (social/newsletter/blog/…) to the compliance ledger — the
 * Fair Housing verdict recomputed server-side from the item's copy (no per-recipient consent, so
 * advisory-only). Completes the ledger: every outbound copy decision is recorded, not just 1:1
 * messages. Best-effort; only the outbound-copy queues (skips internal transaction/task queues).
 */
async function recordContentDecision(
  queue: Queue,
  actionId: string,
  actor: { userId: string; role: string; brokerageId: string | null },
  decision: "approved" | "rejected",
): Promise<void> {
  try {
    const { OUTBOUND_COPY_QUEUES, extractProposalCopy } = await import("@/lib/kernel/command-center")
    if (!OUTBOUND_COPY_QUEUES.has(queue)) return
    const svc = createServiceClient()
    const { loadOneContentAction } = await import("@/lib/kernel/approval-sources")
    const action = await loadOneContentAction(queue as ContentQueue, actionId, svc)
    if (!action) return
    // WAVE 159 (lane 159A0b): the ledger row goes only into the approver's OWN books (the item is read by id here).
    if (action.brokerageId && action.brokerageId !== actor.brokerageId) return
    const text = extractProposalCopy(action.actionInput)
    if (!text) return
    const { recordEgressComplianceDecision } = await import("@/lib/kernel/compliance-ledger")
    await recordEgressComplianceDecision({
      brokerageId: action.brokerageId ?? actor.brokerageId ?? "",
      actorUserId: actor.userId, actorRole: actor.role,
      queue, entityId: actionId, channel: "content",
      text, consent: { recipientWithdrawn: false, emailRevoked: false, smsRevoked: false }, decision,
    }, svc)
  } catch { /* audit is best-effort — never breaks the decision */ }
}

/** The approver-facing sentence for a kernel refusal code (the code itself stays on the ledger row). */
function heldSendRefusal(error: string | undefined): string {
  const e = error ?? ""
  if (/hold_not_found|approval_not_found/.test(e)) return "This held message is not in your brokerage."
  if (/hold_closed/.test(e)) return "This held message was already closed — it was not sent."
  if (/already_approved/.test(e)) return "This held message was already approved — declining it now changes nothing."
  if (/no_envelope/.test(e)) return "This hold kept no message to send — ask for a new draft."
  if (/thread_unreadable/.test(e)) return "The conversation could not be read, so nothing was sent. Try again in a moment."
  if (/hold_expired/.test(e)) return "This held message passed its review window unreviewed, so it was NOT sent. Re-draft it against the current conversation, or dismiss it."
  if (/already_resolved/.test(e)) return "This expired message was already re-drafted or dismissed."
  return e || "Not sent."
}

/**
 * WAVE 156 (lane 156M, round 3) — release or close ONE held send from the approval queue. The tenant and the approver come from the
 * SESSION (requireApprover — the same rule every approve here uses: admin / broker / broker_owner of the session's brokerage; a contact,
 * vendor, ISA or agent seat is refused before this runs). Approve: approveHeldSend (one expiring decision bound to the conversation the
 * proposal was drafted against) → releaseApprovedSend (re-dispatched CARRYING that decision; the sink refuses it if the thread moved on
 * or the approval lapsed, and the hold is then closed). Decline: declineHeldSend (a terminal decision). Both under ledgerSessionAction,
 * keyed on the hold, so a double click acts once. Module-private: the two exported doors above are the only entry points.
 */
async function heldSendDecision(kind: "approve" | "decline", holdId: string, actor: Approver, editedBody?: string) {
  if (!actor.brokerageId) return { ok: false, error: "Your account has no brokerage — nothing to approve." }
  const brokerageId = actor.brokerageId
  // WAVE 159 (lane 159A0b): the office rule BEFORE the ledger reservation, the release or the decline.
  const reach = await heldSendReach(actor, holdId)
  if (!reach.ok) return { ok: false, error: reach.error }
  const svc = createServiceClient()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const D = await import("@/lib/providers/dispatch")
  // WAVE 157 (157R.2, D08 / W157-32): an EXPIRED hold (past its tenant's review window, or already recorded expired) is never sent.
  // On it the same two doors become the repair path: approve → re-draft (optionally edited) into a NEW hold bound to the conversation
  // as it stands now, which then needs its own approval; decline → dismiss (recorded). An unrecorded expiry is recorded first.
  const now = new Date()
  const st = await D.heldSendQueueState(svc, { brokerageId, holdId, now })
  const { HELD_SEND_EXPIRED_UNREVIEWED } = await import("@/lib/kernel/held-send-expiry")
  if (st.found && ((st.closure === null && st.expiredByPolicy) || st.closure === HELD_SEND_EXPIRED_UNREVIEWED)) {
    if (st.resolution) return { ok: false, error: heldSendRefusal("already_resolved") }
    const mode = kind === "approve" ? "repair" : "dismiss"
    const rr = await ledgerSessionAction({
      brokerageId, action: `comms.held_send.${mode}`, actor: { type: "user", userId: actor.userId },
      subject: { type: "held_send", id: holdId }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED", cycle: holdId,
    }, async (): Promise<{ success: boolean; error?: string; status?: string }> => {
      if (st.closure === null) {
        const ex = await D.expireHeldSend(svc, { brokerageId, holdId, now, policyDays: st.policyDays, trigger: "approval queue", attemptedByUserId: actor.userId })
        if (!ex.ok) return { success: false, error: heldSendRefusal(ex.error) }
      }
      if (mode === "dismiss") {
        const d = await D.dismissExpiredHeldSend(svc, { brokerageId, holdId, userId: actor.userId })
        return d.ok ? { success: true, status: "dismissed" } : { success: false, error: heldSendRefusal(d.error) }
      }
      const rp = await D.repairExpiredHeldSend(svc, { brokerageId, holdId, userId: actor.userId, editedBody: editedBody ?? null })
      return rp.ok ? { success: true, status: "requeued" } : { success: false, error: heldSendRefusal(rp.error) }
    })
    revalidatePath("/dashboard/admin/command-center")
    return { ok: rr.success === true, status: (rr as { status?: string }).status ?? (mode === "repair" ? "requeued" : "dismissed"), error: rr.success ? undefined : rr.error }
  }
  const r = await ledgerSessionAction({
    brokerageId, action: kind === "approve" ? "comms.held_send.approve" : "comms.held_send.decline", actor: { type: "user", userId: actor.userId },
    subject: { type: "held_send", id: holdId }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED", cycle: holdId,
  }, async (): Promise<{ success: boolean; error?: string; status?: string }> => {
    if (kind === "decline") {
      const d = await D.declineHeldSend(svc, { brokerageId, holdId, deciderUserId: actor.userId, reason: "declined" })
      return d.ok ? { success: true, status: "declined" } : { success: false, error: heldSendRefusal(d.error) }
    }
    const ap = await D.approveHeldSend(svc, { brokerageId, holdId, approverUserId: actor.userId, authority: `command-center approver (${actor.role})` })
    if (!ap.ok) return { success: false, error: heldSendRefusal(ap.error) }
    const sent = await D.releaseApprovedSend(svc, { brokerageId, approvalId: ap.approvalId })
    return sent.success ? { success: true, status: "sent" } : { success: false, error: heldSendRefusal(sent.error) }
  })
  revalidatePath("/dashboard/admin/command-center")
  return { ok: r.success === true, status: (r as { status?: string }).status ?? (kind === "approve" ? "sent" : "declined"), error: r.success ? undefined : r.error }
}

/**
 * WAVE 157 (157R.2, D08) — the held-message REVIEW WINDOW, read and set by the people who approve held messages. Tenant from the
 * SESSION (requireApprover — the same approver seats every door here uses). The value is held to the restriction (7–90 whole days,
 * lib/kernel/held-send-expiry.ts); the write is the one settings writer (mergeBrokerageSettings) and versions the policy key with the
 * session actor. A value outside the restriction is refused in words, never silently clamped on write.
 */
export async function getHeldSendExpiryPolicyAction(): Promise<{ ok: true; days: number; source: string; min: number; max: number; defaultDays: number; version: number | null } | { ok: false; error: string }> {
  const actor = await requireApprover()
  if ("error" in actor) return { ok: false, error: actor.error }
  if (!actor.brokerageId) return { ok: false, error: "Your account has no brokerage." }
  const X = await import("@/lib/kernel/held-send-expiry")
  const svc = createServiceClient()
  const p = await X.loadHeldSendExpiryPolicy(svc, actor.brokerageId)
  // The policy key's live version (0 = never changed: the owner default). A refused read is `null` — shown as unknown, never guessed.
  const { currentPolicyVersion } = await import("@/lib/kernel/tenant-policy")
  const v = await currentPolicyVersion(svc, actor.brokerageId, X.HELD_SEND_EXPIRY_POLICY_KEY)
  return { ok: true, days: p.days, source: p.source, min: X.HELD_SEND_EXPIRY_MIN_DAYS, max: X.HELD_SEND_EXPIRY_MAX_DAYS, defaultDays: X.HELD_SEND_EXPIRY_DEFAULT_DAYS, version: v.ok ? v.version : null }
}

export async function setHeldSendExpiryDaysAction(input: { days: number }): Promise<{ ok: true; days: number } | { ok: false; error: string }> {
  const actor = await requireApprover()
  if ("error" in actor) return { ok: false, error: actor.error }
  if (!actor.brokerageId) return { ok: false, error: "Your account has no brokerage — nothing was saved." }
  const X = await import("@/lib/kernel/held-send-expiry")
  const days = Number(input?.days)
  if (!Number.isInteger(days) || days < X.HELD_SEND_EXPIRY_MIN_DAYS || days > X.HELD_SEND_EXPIRY_MAX_DAYS) {
    return { ok: false, error: `The review window is a whole number of days from ${X.HELD_SEND_EXPIRY_MIN_DAYS} to ${X.HELD_SEND_EXPIRY_MAX_DAYS} — nothing was saved.` }
  }
  const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
  const r = await mergeBrokerageSettings(createServiceClient(), actor.brokerageId, { held_send_expiry: { days, set_by: actor.userId, set_at: new Date().toISOString() } },
    { policy: { type: "user", userId: actor.userId, reason: `held-message review window set to ${days} days` } })
  if (!r.ok) return { ok: false, error: r.error }
  revalidatePath("/dashboard/admin/command-center")
  return { ok: true, days }
}

/**
 * WAVE 157 (157M.3, owner rulings 5 + 7) — THE TENANT'S RECORDED PRE-LISTING PRESELL RELEASE MODE (the policy the release proposer,
 * the section drip and the postal-kit step read through lib/listing-presentation/presell-policy.ts loadPresellPolicy). An approver
 * seat sets the release modes; the postal-kit SPEND part additionally needs a seat that may obligate the brokerage to pay
 * (TENANT_COMMERCE_ADMIN_USER_TYPES). The tenant comes from the session, never the input. Versioned by mergeBrokerageSettings.
 */
export async function getPrelistingPresellPolicyAction(): Promise<{
  ok: true
  policy: import("@/lib/listing-presentation/presell-policy").PresellPolicy
  defaults: import("@/lib/listing-presentation/presell-policy").PresellPolicy
  source: string
  /** The policy key's live version (0 = never changed); null = it could not be read. */
  version: number | null
  /** What THIS seat may change — answered by the same rule the save enforces, so the panel and the action agree. */
  canEditReleaseMode: boolean
  canEditPostalKit: boolean
  /** The letter + postcard cost a kit's ceiling must cover, and what is still missing before any kit can be mailed. */
  kitCostUsd: number
  kitStillNeeded: string[]
} | { ok: false; error: string }> {
  const actor = await requireApprover()
  if ("error" in actor) return { ok: false, error: actor.error }
  if (!actor.brokerageId) return { ok: false, error: "Your account has no brokerage." }
  const brokerageId: string = actor.brokerageId
  const P = await import("@/lib/listing-presentation/presell-policy")
  const svc = createServiceClient()
  const p = await P.loadPresellPolicy(svc, brokerageId)
  const { currentPolicyVersion } = await import("@/lib/kernel/tenant-policy")
  const v = await currentPolicyVersion(svc, brokerageId, P.PRELISTING_PRESELL_POLICY_KEY)
  const { TENANT_COMMERCE_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  const { DIRECT_MAIL_PIECE_COST_USD } = await import("@/lib/vendor-governance/cost-normalizer")
  const kitCostUsd = DIRECT_MAIL_PIECE_COST_USD.letter + DIRECT_MAIL_PIECE_COST_USD.postcard
  const { routeMailFormat } = await import("@/lib/direct-mail/piece-type")
  const letter = routeMailFormat("letter"), postcard = routeMailFormat("postcard")
  const kitStillNeeded: string[] = []
  if (!p.policy.postalKit.enabled) kitStillNeeded.push("turn the kit on and set a per-kit spending cap")
  else if ((p.policy.postalKit.maxUsdPerKit ?? 0) < kitCostUsd) kitStillNeeded.push(`raise the per-kit cap to at least $${kitCostUsd.toFixed(2)} (a letter and a postcard)`)
  if (!(letter.ok && letter.templates.templateId) && !(postcard.ok && postcard.templates.templateId)) kitStillNeeded.push("the platform's letter / postcard mail templates are not configured — nothing can be printed yet")
  kitStillNeeded.push("for each seller: a verified mailing address, and a meeting far enough out that the kit arrives at least a day before it (up to 8 days in the mail)")
  return {
    ok: true, policy: p.policy, defaults: P.resolvePresellPolicy(null).policy, source: p.source, version: v.ok ? v.version : null,
    canEditReleaseMode: true, canEditPostalKit: TENANT_COMMERCE_ADMIN_USER_TYPES.has(actor.role), kitCostUsd, kitStillNeeded,
  }
}

export async function setPrelistingPresellPolicyAction(input: {
  baseProgramme: "human_release" | "autonomous"
  likeness: "human_release" | "autonomous_with_consent"
  unapprovedArtifact: "send_alternate" | "hold_touch"
  postalKit?: { enabled: boolean; maxUsdPerKit: number | null } | null
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const actor = await requireApprover()
  if ("error" in actor) return { ok: false, error: actor.error }
  if (!actor.brokerageId) return { ok: false, error: "Your account has no brokerage — nothing was saved." }
  const okBase = input?.baseProgramme === "human_release" || input?.baseProgramme === "autonomous"
  const okLike = input?.likeness === "human_release" || input?.likeness === "autonomous_with_consent"
  const okUn = input?.unapprovedArtifact === "send_alternate" || input?.unapprovedArtifact === "hold_touch"
  if (!okBase || !okLike || !okUn) return { ok: false, error: "Choose one of the listed release modes — nothing was saved." }
  const value: Record<string, unknown> = { base_programme: input.baseProgramme, likeness: input.likeness, unapproved_artifact: input.unapprovedArtifact, set_by: actor.userId, set_at: new Date().toISOString() }
  if (input.postalKit) {
    const { TENANT_COMMERCE_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
    if (!TENANT_COMMERCE_ADMIN_USER_TYPES.has(actor.role)) return { ok: false, error: "Only a seat that may commit the brokerage's spend can turn the postal kit on or set its ceiling — nothing was saved." }
    if (typeof input.postalKit.enabled !== "boolean") return { ok: false, error: "Say whether the postal kit is on or off — nothing was saved." }
    const cap = input.postalKit.maxUsdPerKit
    if (input.postalKit.enabled && !(typeof cap === "number" && Number.isFinite(cap) && cap > 0)) return { ok: false, error: "A postal kit needs a per-kit spending cap in dollars, above zero — nothing was saved." }
    value.postal_kit = { enabled: input.postalKit.enabled === true, max_usd_per_kit: input.postalKit.enabled ? cap : null }
  } else {
    // The spend part is not the approver's to change: keep whatever the commerce seat recorded.
    const { loadPresellPolicy } = await import("@/lib/listing-presentation/presell-policy")
    const cur = await loadPresellPolicy(createServiceClient(), actor.brokerageId)
    if (cur.source === "default_unreadable") return { ok: false, error: "The current policy could not be read — nothing was saved." }
    value.postal_kit = { enabled: cur.policy.postalKit.enabled, max_usd_per_kit: cur.policy.postalKit.maxUsdPerKit }
  }
  const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
  const r = await mergeBrokerageSettings(createServiceClient(), actor.brokerageId, { prelisting_presell: value },
    { policy: { type: "user", userId: actor.userId, reason: `pre-listing presell release: base ${input.baseProgramme}, likeness ${input.likeness}, unapproved video ${input.unapprovedArtifact}` } })
  if (!r.ok) return { ok: false, error: r.error }
  revalidatePath("/dashboard/admin/command-center")
  return { ok: true }
}

/**
 * WAVE 157 (157R.2 round 2, D08) — THE NEXT PAGE of the held-send queue. The queue is state-defined (every held message listed until
 * resolved, however old); the Command Center shows the first page and its totals, and this returns any later page. Same gate as
 * every approve door here; tenant from the session; a refused read is said, never an empty page that reads as "nothing left".
 */
export async function listHeldSendPageAction(input: { offset: number; limit?: number }) {
  const actor = await requireApprover()
  if ("error" in actor) return { ok: false as const, error: actor.error }
  if (!actor.brokerageId) return { ok: false as const, error: "Your account has no brokerage." }
  const { loadHeldSendQueue } = await import("@/lib/kernel/command-center")
  const { resolveActionManager } = await import("@/lib/kernel/manager-registry")
  const q = await loadHeldSendQueue(createServiceClient(), actor.brokerageId, new Date(), { offset: Number(input?.offset) || 0, limit: Math.min(100, Number(input?.limit) || 50) })
  if (!q.ok) return { ok: false as const, error: "The held messages could not be read right now — nothing is hidden; try again." }
  // WAVE 159 (lane 159A0b, candidate row): the page holds only the held messages whose client's agent the approver reaches (the
  // office rule — lib/auth/agent-work-oversight.ts resolveAgentWorkListScope, the list form of the single-record rule the
  // decision asks). A tenant-wide seat sees every one; a hold that names no client only a tenant-wide seat. Fail closed.
  const svc = createServiceClient()
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const ls = await resolveAgentWorkListScope(svc, { userId: actor.userId, brokerageId: actor.brokerageId, userType: actor.role })
  if (!ls.ok) return { ok: false as const, error: "Your office assignment could not be read — nothing is hidden; try again." }
  let visible = q.items
  if (ls.scope.kind !== "tenant") {
    const contactIds = [...new Set(q.items.map((a) => (a.actionInput?.recipient_contact_id as string | null | undefined) ?? null).filter((x): x is string => !!x))]
    const agentOf = new Map<string, string | null>()
    for (let i = 0; i < contactIds.length; i += 200) {
      const { data, error } = await svc.from("contacts").select("id, agent_id").eq("brokerage_id", actor.brokerageId).in("id", contactIds.slice(i, i + 200))
      if (error) return { ok: false as const, error: "The held messages' clients could not be read — nothing is hidden; try again." }
      for (const c of (data ?? []) as Array<{ id: string; agent_id: string | null }>) agentOf.set(c.id, c.agent_id ?? null)
    }
    visible = q.items.filter((a) => {
      const cid = (a.actionInput?.recipient_contact_id as string | null | undefined) ?? null
      const agentId = cid ? agentOf.get(cid) ?? null : null
      return !!agentId && agentWorkInListScope(ls.scope, { agentId })
    })
  }
  const items = visible.map((a) => { const mgr = resolveActionManager("client_message", (a.actionInput?.agent_kind as string | null) ?? null); return { ...a, managerKey: mgr.key, managerLabel: mgr.label } })
  const totals = ls.scope.kind === "tenant" ? q.totals : {
    ...q.totals, listed: items.length, held: items.filter((i) => i.status === "held").length,
    dueToExpire: items.filter((i) => i.status === "due_to_expire").length, expired: items.filter((i) => i.status === "expired").length,
  }
  return { ok: true as const, items, totals }
}

/** Confirm the action exists, is still proposed, and is in the approver's scope. */
async function loadScopedAction(queue: AgentQueue, actionId: string, brokerageId: string | null, isSuperadmin: boolean) {
  const svc = createServiceClient()
  const { data, error } = await svc.from(TABLE[queue])
    .select("id, brokerage_id, status")
    .eq("id", actionId)
    .maybeSingle()
  if (error) return { error: "The action could not be read — try again in a moment." as const }
  if (!data) return { error: "Action not found" as const }
  // WAVE 159 (lane 159A0b): a null tenant REFUSES (it skipped the check before — fail open).
  if (!isSuperadmin && (!brokerageId || data.brokerage_id !== brokerageId)) return { error: "Action outside your brokerage" as const }
  if (data.status !== "proposed") return { error: `Action already ${data.status}` as const }
  return { ok: true as const, brokerageId: data.brokerage_id as string }
}

/**
 * A MARKETING PIECE'S DECISION AT THIS CARD (wave 159 round QZ pass 11, lane YF — owner ruling OI-P7-3: "The Command Center card,
 * /approvals, and the Studio story's Approve button decide through ONE function in the existing approval-authority kernel … No door
 * keeps its own role list"). A newsletter, blog post, podcast episode, mailer or ad creative (CONTENT_PIECE_QUEUES) is decided by
 * lib/kernel/approval-authority.ts decideContentPieceApproval, inside approveContentSource / rejectContentSource — the SESSION seat
 * (requireSessionSeat: person, tenant, machine refusal; no role list) is handed in as it is. The Command Center's roster
 * (requireApprover) still admits every other queue. The compliance ledger records a decision only once the rule admitted it.
 */
async function contentPieceDecision(verdict: "approve" | "reject", queue: ContentQueue, actionId: string) {
  const actor = await requireSessionSeat()
  if ("error" in actor) return { ok: false, error: actor.error }
  const ctx = { userId: actor.userId, brokerageId: actor.brokerageId, isSuperadmin: false, userType: actor.role }
  const res = verdict === "approve" ? await approveContentSource(queue, actionId, ctx) : await rejectContentSource(queue, actionId, ctx)
  if (res.ok) await recordContentDecision(queue, actionId, actor, verdict === "approve" ? "approved" : "rejected")
  revalidatePath("/dashboard/admin/command-center")
  return verdict === "approve" ? { ok: res.ok, status: res.status, error: res.error } : { ok: res.ok, status: "rejected" as const, error: res.error }
}

export async function approveAgentAction(params: { queue: Queue; actionId: string; editedBody?: string; revision?: string }) {
  // Deal-critical managers' client messages: approving SENDS the seller/buyer update — decided by the delegated-authority rule
  // (wave 159 round QZ, lane QA), tenant + office + assignment reach BEFORE the claim, the send and the ledger row.
  if (params?.queue === "client_message") return clientMessageDecision("approve", params.actionId, params.editedBody, params.revision)
  // OI-P7-3 (lane YF): a marketing piece is decided by THE ONE function, for every seat it admits — never by this card's roster.
  if (CONTENT_PIECE_QUEUES.has(params?.queue as ContentQueue)) return contentPieceDecision("approve", params.queue as ContentQueue, params.actionId)
  // An ad somebody else pays for is decided by the PAYER, whatever their seat, and by no broker (approval-authority adPayerVerdict).
  if (params?.queue === "ads") {
    const seat = await requireSessionSeat()
    if ("error" in seat) return { ok: false, error: seat.error }
    const { adPayerVerdict } = await import("@/lib/kernel/approval-authority")
    const verdict = await adPayerVerdict(createServiceClient(), { actionId: params.actionId, userId: seat.userId, brokerageId: seat.brokerageId })
    if (verdict && !verdict.ok) return { ok: false, error: verdict.reason }
    if (verdict) {
      const run = await executeAdManagerAction(params.actionId, seat.userId, seat.brokerageId)
      revalidatePath("/dashboard/admin/command-center")
      return { ok: run.status === "succeeded", status: run.status, result: run.result }
    }
  }
  const actor = await requireApprover()
  if ("error" in actor) return { ok: false, error: actor.error }

  // Social posts approve through the existing, self-scoping social action — the
  // Command Center is just a second (unified) surface onto the SAME write.
  if (params.queue === "social") {
    await recordContentDecision(params.queue, params.actionId, actor, "approved")
    const { approveSocialPost } = await import("@/app/actions/social-media-automation")
    const res = await approveSocialPost(params.actionId)
    revalidatePath("/dashboard/admin/command-center")
    return { ok: !!res.success, status: res.success ? "approved" : "failed", error: res.error }
  }
  // Predictive-touch + transaction-task + follow-up all release through the content-approval registry (the marketing pieces —
  // newsletter, direct mail, ad creative, blog, podcast — were decided above, by the ONE function: contentPieceDecision).
  if (params.queue === "predictive_listing" || params.queue === "transaction_task" || params.queue === "transaction_smart_task" || params.queue === "agent_followup") {
    // WAVE 159 (lane 159A0b, §7.1 item 8): the session seat rides as userType (the reach rule inside approveContentSource), and
    // the compliance ledger records the decision only once the gate admitted it — never a refused attempt as "approved".
    const res = await approveContentSource(params.queue, params.actionId, { userId: actor.userId, brokerageId: actor.brokerageId, isSuperadmin: actor.isSuperadmin, userType: actor.role })
    if (res.ok) await recordContentDecision(params.queue, params.actionId, actor, "approved")
    revalidatePath("/dashboard/admin/command-center")
    return { ok: res.ok, status: res.status, error: res.error }
  }
  // WAVE 156 (156M, round 3): a send the sink HELD for a person — approving releases it CARRYING the approval's decision.
  if (params.queue === "held_send") return heldSendDecision("approve", params.actionId, actor, params.editedBody)

  if (!isAgentQueue(params.queue)) return { ok: false, error: "This item cannot be decided here." }
  const scope = await loadScopedAction(params.queue, params.actionId, actor.brokerageId, actor.isSuperadmin)
  if ("error" in scope) return { ok: false, error: scope.error }

  const result = params.queue === "marketing"
    ? await executeAction(params.actionId, actor.userId)
    : params.queue === "ads"
    ? await executeAdManagerAction(params.actionId, actor.userId, scope.brokerageId)
    : await executeAssetManagerAction(params.actionId, actor.userId)

  revalidatePath("/dashboard/admin/command-center")
  return { ok: result.status !== "failed", status: result.status, result: result.result }
}

export async function rejectAgentAction(params: { queue: Queue; actionId: string; revision?: string }) {
  if (params?.queue === "client_message") return clientMessageDecision("reject", params.actionId, undefined, params.revision)
  if (CONTENT_PIECE_QUEUES.has(params?.queue as ContentQueue)) return contentPieceDecision("reject", params.queue as ContentQueue, params.actionId)
  // The payer closes a proposal on their own ad whatever their seat; nobody else does (approval-authority adPayerVerdict).
  if (params?.queue === "ads") {
    const seat = await requireSessionSeat()
    if ("error" in seat) return { ok: false, error: seat.error }
    const { adPayerVerdict } = await import("@/lib/kernel/approval-authority")
    const verdict = await adPayerVerdict(createServiceClient(), { actionId: params.actionId, userId: seat.userId, brokerageId: seat.brokerageId })
    if (verdict && !verdict.ok) return { ok: false, error: verdict.reason }
    if (verdict) {
      const { data, error } = await createServiceClient().from("ad_manager_actions").update({ status: "skipped", approved_by: seat.userId, approved_at: new Date().toISOString() })
        .eq("id", params.actionId).eq("brokerage_id", seat.brokerageId).eq("status", "proposed").select("id")
      if (error || !data?.length) return { ok: false, error: error?.message ?? "This proposal is no longer waiting." }
      revalidatePath("/dashboard/admin/command-center")
      return { ok: true, status: "skipped" as const }
    }
  }
  const actor = await requireApprover()
  if ("error" in actor) return { ok: false, error: actor.error }

  if (params.queue === "social") {
    await recordContentDecision(params.queue, params.actionId, actor, "rejected")
    const { rejectSocialPost } = await import("@/app/actions/social-media-automation")
    const res = await rejectSocialPost(params.actionId, undefined, "Rejected in Command Center")
    revalidatePath("/dashboard/admin/command-center")
    return { ok: !!res.success, status: "rejected" as const, error: res.error }
  }
  if (params.queue === "predictive_listing" || params.queue === "transaction_task" || params.queue === "transaction_smart_task" || params.queue === "agent_followup") {
    const res = await rejectContentSource(params.queue, params.actionId, { userId: actor.userId, brokerageId: actor.brokerageId, isSuperadmin: actor.isSuperadmin, userType: actor.role })
    if (res.ok) await recordContentDecision(params.queue, params.actionId, actor, "rejected")
    revalidatePath("/dashboard/admin/command-center")
    return { ok: res.ok, status: "rejected" as const, error: res.error }
  }
  if (params.queue === "held_send") return heldSendDecision("decline", params.actionId, actor)

  if (!isAgentQueue(params.queue)) return { ok: false, error: "This item cannot be decided here." }
  const scope = await loadScopedAction(params.queue, params.actionId, actor.brokerageId, actor.isSuperadmin)
  if ("error" in scope) return { ok: false, error: scope.error }

  const svc = createServiceClient()
  const { error } = await svc.from(TABLE[params.queue])
    .update({ status: "skipped", approved_by: actor.userId, approved_at: new Date().toISOString() })
    .eq("id", params.actionId)
    .eq("status", "proposed")
  if (error) return { ok: false, error: error.message }

  revalidatePath("/dashboard/admin/command-center")
  return { ok: true, status: "skipped" as const }
}

/**
 * COMMAND YOUR TEAM (text) — the One Command Center capstone: the human types a plain-language
 * instruction and it routes through the SAME dispatcher the voice admin uses (no second brain).
 * The deterministic parser maps the text to a { name, params }; read-only commands return the
 * team's spoken answer, ACTING verbs delegate to backends that each enforce their own gate
 * (proposal→approval + consent re-check for follow-ups, Fair Housing pre-flight for promos, etc.)
 * — nothing sends autonomously. Ambiguous text returns a rephrase prompt rather than mis-route.
 */
export async function runTeamCommand(
  text: string,
): Promise<{ ok: boolean; spoken: string; command?: string; acting?: boolean }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, spoken: "You're not signed in." }
  const { data: u } = await supabase
    .from("users")
    .select("brokerage_id, first_name, user_type, platform_role")
    .eq("id", user.id)
    .maybeSingle()
  if (!u?.brokerage_id) return { ok: false, spoken: "I can't find your brokerage — contact your admin." }

  // C17 FIRST (wave 148, lane 148D): the ONE intent interface hears the sentence before the team-command
  // floor. A request the OS answers through a domain capability — an ad, a market blog, an open house, a
  // buyer search, who may need help — is said back as its plan (what I'll do, what I still need, that it
  // waits for a yes) and finished on the one affordance, instead of "I didn't catch a team command".
  // Rules only here (no model spend on the bar). Everything else is the team-command floor — and since wave
  // 148Z C17 names THAT too (interpretation.teamCommand), so this bar picks nothing itself.
  const { interpretIntent } = await import("@/lib/voice-admin/intent-interface")
  const { resolveAgentId } = await import("@/lib/kernel/agent-identity")
  const agentId = await resolveAgentId(supabase as never, user.id)
  // Wave 149 (149J): tenant capability GRANTS join the seat — read on the session client (a person reads their own
  // grant rows); a refused read leaves the seat alone (fail closed).
  const { withTenantRoleGrants } = await import("@/lib/auth/role-grants")
  const granted = await withTenantRoleGrants(supabase as never, { userId: user.id, userType: (u as { user_type?: string | null }).user_type ?? null, platformRole: (u as { platform_role?: string | null }).platform_role ?? null, agentId }, u.brokerage_id)
  if (granted.note) console.warn(`[command-center] ${granted.note}`)
  const interpretation = interpretIntent({
    utterance: text, modality: "text", screen: "assistant",
    actor: granted.actor,
    tenant: { brokerageId: u.brokerage_id },
  })
  if (interpretation.family === "domain") {
    const spoken = interpretation.authority_check.allowed
      ? `${interpretation.plan.summary} Finish it on the assistant bar — it asks for anything missing and waits for your yes.`
      : (interpretation.authority_check.reasons[0] ?? interpretation.plan.summary)
    return { ok: interpretation.authority_check.allowed, spoken, command: "intent_interface", acting: false }
  }

  // TOMBSTONE (wave 148, 148Z): this bar called `parseTeamCommandText(text)` (lib/voice/parse-team-command.ts) itself — a
  // second place that picked commands outside the one module. SURVIVOR: lib/voice-admin/intent-interface.ts interpretIntent →
  // `teamCommand` (teamCommandFloor), read here; dispatchTeamCommand below is unchanged and keeps its own gates.
  const parsed = interpretation.teamCommand
  if (!parsed) {
    return { ok: false, spoken: "I didn't catch a team command in that. Try \"what should I do today\", \"what do you know about <name>\", \"anything near <address>\", or \"cut a reel for <listing>\"." }
  }

  const { dispatchTeamCommand } = await import("@/lib/voice/team-commands")
  const { TEAM_ACTION_COMMANDS } = await import("@/lib/voice/team-command-names")
  const r = await dispatchTeamCommand(
    parsed.name,
    parsed.params,
    { brokerageId: u.brokerage_id, agentUserId: user.id, firstName: u.first_name ?? null },
  )
  const acting = TEAM_ACTION_COMMANDS.has(parsed.name)
  if (acting && r.ok) revalidatePath("/dashboard/admin/command-center")
  return { ok: r.ok, spoken: r.spoken, command: parsed.name, acting }
}

// ═══ DELEGATED AUTHORITY — the doors that RECORD what the decision rule reads (wave 159 round QZ, lane QA) ═══════════════════
// Every door below: person and tenant from the SESSION (requireSessionSeat), gate first, then the service client; the write is a
// counted merge into the existing JSON column, and the ledger carries the receipt (ledgerSessionAction).

/**
 * Record a STANDING GRANT for the AI ISA (directive §2: "AI ISA acts under explicit, scoped policy grants as a machine actor").
 * Signed by a person who holds a signer seat (standingPolicySignerPermitted — a broker, owner or admin; never a compliance officer) — never by the machine itself; scoped to
 * the kinds of routine message, channels and audiences named, with a daily cap and a window; digest-signed, with the ledger
 * receipt the release door checks. The AI ISA releases nothing on its own without one.
 */
export async function recordMachineGrantAction(input: { purposes: string[]; channels: string[]; audiences: string[]; maxPerDay: number; effectiveFrom: string; expiresAt: string }): Promise<{ ok: true; grantId: string; digest: string } | { ok: false; error: string }> {
  const actor = await requireSessionSeat()
  if ("error" in actor) return { ok: false, error: actor.error }
  const svc = createServiceClient()
  const authority = await import("@/lib/kernel/approval-authority")
  // The same question the offer asks (lib/kernel/approval-authority.ts machineGrantSignerPermitted — wave 159 round QZ, lane FQ1):
  // an approver seat whose routine reach is the whole brokerage, because a grant covers every client of it.
  const signer = await authority.machineGrantSignerPermitted(svc, actor.brokerageId, actor.userId)
  if (!signer.ok) return { ok: false, error: `Not recorded — ${signer.reason}.` }
  const { data: br, error: brErr } = await svc.from("brokerages").select("ai_isa_system_user_id").eq("id", actor.brokerageId).maybeSingle()
  if (brErr) return { ok: false, error: "Not recorded — the AI ISA's identity could not be read." }
  const machineUserId = (br as { ai_isa_system_user_id?: string | null } | null)?.ai_isa_system_user_id ?? null
  if (!machineUserId) return { ok: false, error: "Not recorded — this brokerage's AI ISA identity is not set up." }
  if (machineUserId === actor.userId) return { ok: false, error: "Not recorded — the AI ISA cannot grant itself anything." }
  const now = new Date()
  const v = authority.validateMachineGrantClass({ machine: "ai_isa", purposes: input?.purposes, channels: input?.channels, audiences: input?.audiences, max_per_day: input?.maxPerDay, effective_from: input?.effectiveFrom, expires_at: input?.expiresAt }, now)
  if (!v.ok) return { ok: false, error: `Not recorded — ${v.errors.join("; ")}.` }
  const { data: st, error: stErr } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (stErr) return { ok: false, error: "Not recorded — the brokerage's settings could not be read." }
  const revision = authority.parseMachineGrants((st as { settings?: unknown } | null)?.settings).length + 1
  const body = { id: crypto.randomUUID(), revision, ...v.value, machine_user_id: machineUserId, consent_rule: authority.MACHINE_GRANT_CONSENT_RULE, signed_by: actor.userId, signer_user_type: actor.role, signed_at: now.toISOString() }
  const digest = await authority.machineGrantDigest(body)
  const grant = { ...body, digest }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const out = await ledgerSessionAction({
    brokerageId: actor.brokerageId, action: authority.MACHINE_GRANT_ACTIONS.record, actor: { type: "user", userId: actor.userId },
    subject: { type: "brokerage", id: actor.brokerageId }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED",
    detail: { grant_id: grant.id, digest, revision, class: v.value, machine_user_id: machineUserId },
  }, async () => {
    const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
    const key = authority.PUBLICATION_APPROVAL_POLICY_KEY
    const w = await mergeBrokerageSettings(svc, actor.brokerageId, (cur: Record<string, unknown>) => {
      const pa = cur[key] && typeof cur[key] === "object" && !Array.isArray(cur[key]) ? (cur[key] as Record<string, unknown>) : {}
      const list = Array.isArray(pa[authority.MACHINE_GRANTS_KEY]) ? (pa[authority.MACHINE_GRANTS_KEY] as unknown[]) : []
      return { [key]: { ...pa, [authority.MACHINE_GRANTS_KEY]: [...list, grant] } }
    }, { policy: { type: "user", userId: actor.userId, reason: "standing grant for the AI ISA recorded" } })
    return w.ok ? { success: true } : { success: false, error: `Not recorded — ${w.error}` }
  })
  if (!("success" in out) || !out.success) return { ok: false, error: ("error" in out && out.error) || "Not recorded." }
  revalidatePath("/dashboard/admin/command-center")
  return { ok: true, grantId: grant.id, digest }
}

/**
 * ADD VOICE DROPS TO THE STANDING POLICY (lane TR5) — one explicit action for a tenant whose routine grant was signed before voice
 * drops joined it; nothing widens silently. Same signer question as recording; it records a NEW grant (same clients, cap and end
 * date, plus voice drop, `supersedes` signed) and revokes the old one in ONE settings write, each with its receipt naming both ids.
 * Today's releases under the old grant count against the new one's cap (the chain walk in lib/kernel/approval-authority.ts).
 */
export async function addVoiceDropsToStandingPolicyAction(grantId: string): Promise<{ ok: true; grantId: string; supersededGrantId: string } | { ok: false; error: string }> {
  const actor = await requireSessionSeat()
  if ("error" in actor) return { ok: false, error: actor.error }
  const svc = createServiceClient()
  const authority = await import("@/lib/kernel/approval-authority")
  const signer = await authority.machineGrantSignerPermitted(svc, actor.brokerageId, actor.userId)
  if (!signer.ok) return { ok: false, error: `Not recorded — ${signer.reason}.` }
  const { data: br, error: brErr } = await svc.from("brokerages").select("ai_isa_system_user_id").eq("id", actor.brokerageId).maybeSingle()
  if (brErr) return { ok: false, error: "Not recorded — the AI ISA's identity could not be read." }
  const machineUserId = (br as { ai_isa_system_user_id?: string | null } | null)?.ai_isa_system_user_id ?? null
  if (!machineUserId) return { ok: false, error: "Not recorded — this brokerage's AI ISA identity is not set up." }
  if (machineUserId === actor.userId) return { ok: false, error: "Not recorded — the AI ISA cannot grant itself anything." }
  const now = new Date()
  const { data: st, error: stErr } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (stErr) return { ok: false, error: "Not recorded — the brokerage's settings could not be read." }
  const grants = authority.parseMachineGrants((st as { settings?: unknown } | null)?.settings)
  const old = authority.voiceDropUpgradeCandidate(grants, now)
  if (!old || old.id !== grantId) return { ok: false, error: "Not recorded — that grant is no longer the one to extend. Reload and look again." }
  const { digest: oldDigest, revoked_at: _r, revoked_by: _b, revoke_reason: _w, ...oldSigned } = old
  // Never re-sign terms that were changed after signing.
  if ((await authority.machineGrantDigest(oldSigned)) !== oldDigest) return { ok: false, error: "Not recorded — that grant's stored terms no longer match what was signed. Revoke it and record a new one." }
  const v = authority.validateMachineGrantClass({ machine: "ai_isa", purposes: old.purposes, channels: [...old.channels, "voice_drop"], audiences: old.audiences, max_per_day: old.max_per_day, effective_from: now.toISOString(), expires_at: old.expires_at }, now)
  if (!v.ok) return { ok: false, error: `Not recorded — ${v.errors.join("; ")}.` }
  const body = { id: crypto.randomUUID(), revision: grants.length + 1, ...v.value, machine_user_id: machineUserId, consent_rule: authority.MACHINE_GRANT_CONSENT_RULE, signed_by: actor.userId, signer_user_type: actor.role, signed_at: now.toISOString(), supersedes: old.id }
  const digest = await authority.machineGrantDigest(body)
  const grant = { ...body, digest }
  const why = "replaced by a grant that adds voice drops"
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const receipt = { brokerageId: actor.brokerageId, actor: { type: "user" as const, userId: actor.userId }, subject: { type: "brokerage" as const, id: actor.brokerageId }, riskClass: "COMMUNICATION" as const, reasonCode: "HUMAN_REQUESTED" as const }
  const write = async () => {
    const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
    const key = authority.PUBLICATION_APPROVAL_POLICY_KEY
    let replaced = false
    const w = await mergeBrokerageSettings(svc, actor.brokerageId, (cur: Record<string, unknown>) => {
      const pa = cur[key] && typeof cur[key] === "object" && !Array.isArray(cur[key]) ? (cur[key] as Record<string, unknown>) : {}
      const list = Array.isArray(pa[authority.MACHINE_GRANTS_KEY]) ? (pa[authority.MACHINE_GRANTS_KEY] as Array<Record<string, unknown>>) : []
      replaced = list.some((g) => g?.id === old.id && !g.revoked_at)
      if (!replaced) return {}
      return { [key]: { ...pa, [authority.MACHINE_GRANTS_KEY]: [...list.map((g) => (g?.id === old.id ? { ...g, revoked_at: now.toISOString(), revoked_by: actor.userId, revoke_reason: why } : g)), grant] } }
    }, { policy: { type: "user", userId: actor.userId, reason: "voice drops added to the AI ISA's standing grant" } })
    if (!w.ok) return { success: false, error: `Not recorded — ${w.error}` }
    return replaced ? { success: true } : { success: false, error: "Not recorded — that grant was already replaced or revoked." }
  }
  const out = await ledgerSessionAction({
    ...receipt, action: authority.MACHINE_GRANT_ACTIONS.record,
    detail: { grant_id: grant.id, digest, revision: grant.revision, class: v.value, machine_user_id: machineUserId, supersedes: old.id },
  }, () => ledgerSessionAction({
    ...receipt, action: authority.MACHINE_GRANT_ACTIONS.revoke,
    detail: { grant_id: old.id, superseded_by: grant.id, reason: why },
  }, write))
  if (!("success" in out) || !out.success) return { ok: false, error: ("error" in out && out.error) || "Not recorded." }
  revalidatePath("/dashboard/admin/command-center")
  return { ok: true, grantId: grant.id, supersededGrantId: old.id }
}

/** Revoke a standing grant for the AI ISA — by a person who holds a brokerage approver seat, with a reason; ledgered. */
export async function revokeMachineGrantAction(grantId: string, reason: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const why = String(reason ?? "").trim()
  if (!why) return { ok: false, error: "Say why the grant is revoked." }
  const actor = await requireSessionSeat()
  if ("error" in actor) return { ok: false, error: actor.error }
  const svc = createServiceClient()
  const authority = await import("@/lib/kernel/approval-authority")
  const signer = await authority.standingPolicySignerPermitted(svc, actor.brokerageId, actor.userId, "revoke")
  if (!signer.ok) return { ok: false, error: `Not revoked — ${signer.reason}.` }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const out = await ledgerSessionAction({
    brokerageId: actor.brokerageId, action: authority.MACHINE_GRANT_ACTIONS.revoke, actor: { type: "user", userId: actor.userId },
    subject: { type: "brokerage", id: actor.brokerageId }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED",
    detail: { grant_id: String(grantId ?? ""), reason: why.slice(0, 500) },
  }, async () => {
    const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
    const key = authority.PUBLICATION_APPROVAL_POLICY_KEY
    let found = false
    const w = await mergeBrokerageSettings(svc, actor.brokerageId, (cur: Record<string, unknown>) => {
      const pa = cur[key] && typeof cur[key] === "object" && !Array.isArray(cur[key]) ? (cur[key] as Record<string, unknown>) : {}
      const list = Array.isArray(pa[authority.MACHINE_GRANTS_KEY]) ? (pa[authority.MACHINE_GRANTS_KEY] as Array<Record<string, unknown>>) : []
      found = list.some((g) => g?.id === grantId)
      return { [key]: { ...pa, [authority.MACHINE_GRANTS_KEY]: list.map((g) => (g?.id === grantId && !g.revoked_at ? { ...g, revoked_at: new Date().toISOString(), revoked_by: actor.userId, revoke_reason: why.slice(0, 500) } : g)) } }
    }, { policy: { type: "user", userId: actor.userId, reason: `standing grant for the AI ISA revoked: ${why.slice(0, 200)}` } })
    if (!w.ok) return { success: false, error: `Not revoked — ${w.error}` }
    return found ? { success: true } : { success: false, error: "No such grant in your brokerage." }
  })
  if (!("success" in out) || !out.success) return { ok: false, error: ("error" in out && out.error) || "Not revoked." }
  revalidatePath("/dashboard/admin/command-center")
  return { ok: true }
}

/**
 * Record a person's AVAILABILITY for decisions (away window), their recorded BACKUPS and their COMPETENCIES — the facts the
 * actor selection ranks by. On the person's own ACTIVE membership(s) in the session tenant (organization_members.permissions
 * .decision_coverage). The person themselves, or a tenant admin seat whose reach covers them, may set it. Each backup must hold
 * a seat of this tenant; whether a backup may decide a given item is still judged per item (a backup never widens reach).
 */
export async function setDecisionCoverageAction(input: { userId?: string | null; awayFrom?: string | null; awayUntil?: string | null; backupUserIds?: string[]; competencies?: string[] }): Promise<{ ok: true; memberships: number } | { ok: false; error: string }> {
  const actor = await requireSessionSeat()
  if ("error" in actor) return { ok: false, error: actor.error }
  const target = input?.userId && input.userId !== actor.userId ? input.userId : actor.userId
  const svc = createServiceClient()
  if (target !== actor.userId) {
    const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
    if (!TENANT_ADMIN_USER_TYPES.has(actor.role)) return { ok: false, error: "Only the person themselves or an admin of their scope records their availability." }
    const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
    const reach = await assertOverseesAgentWork(svc, { userId: actor.userId, brokerageId: actor.brokerageId, userType: actor.role }, target, "availability")
    if (!reach.ok) return { ok: false, error: reach.error }
    // A COMPLIANCE REVIEW IS NOT MANAGEMENT (wave 159 round QZ, fix lane FP1 — independent review B). The compliance officer's
    // reach is tenant-wide for REVIEWING an agent's work (assertOverseesAgentWork answers it with complianceReview), and this
    // door read that reach as authority to mark another agent away and name the backup who then decides their clients' messages
    // — the compliance officer could route an agent's decisions to themselves. Availability is the person's own, their team
    // lead's or their office's broker's to record.
    if (reach.complianceReview) return { ok: false, error: "A compliance officer reviews an agent's work but does not set their availability or backups — the person themselves, their team lead or the office's broker does." }
  }
  const authority = await import("@/lib/kernel/approval-authority")
  const backups =[...new Set((input?.backupUserIds ?? []).map(String).filter((b) => b && b !== target))].slice(0, 5)
  if (backups.length) {
    const { data: seats, error: sErr } = await svc.from("users").select("id").eq("brokerage_id", actor.brokerageId).in("id", backups)
    if (sErr) return { ok: false, error: "The backups could not be checked — nothing was saved." }
    if ((seats ?? []).length !== backups.length) return { ok: false, error: "A backup is not a member of your brokerage — nothing was saved." }
    // The AI ISA is a machine actor: it decides only under a standing grant, never as someone's stand-in.
    const { data: brk, error: bErr } = await svc.from("brokerages").select("ai_isa_system_user_id").eq("id", actor.brokerageId).maybeSingle()
    if (bErr) return { ok: false, error: "The backups could not be checked — nothing was saved." }
    const machine = (brk as { ai_isa_system_user_id?: string | null } | null)?.ai_isa_system_user_id ?? null
    if (machine && backups.includes(machine)) return { ok: false, error: "The AI ISA cannot stand in for a person — pick a person as the backup. Nothing was saved." }
  }
  const domains = Object.keys(authority.DECISION_DOMAINS)
  const competencies = [...new Set((input?.competencies ?? []).map(String))].filter((d) => domains.includes(d))
  const from = input?.awayFrom ? Date.parse(input.awayFrom) : NaN, until = input?.awayUntil ? Date.parse(input.awayUntil) : NaN
  if (input?.awayUntil && !Number.isFinite(until)) return { ok: false, error: "The end of the away window is not a date — nothing was saved." }
  if (Number.isFinite(from) && Number.isFinite(until) && until <= from) return { ok: false, error: "The away window must end after it starts — nothing was saved." }
  const coverage = {
    away_from: Number.isFinite(from) ? new Date(from).toISOString() : null, away_until: Number.isFinite(until) ? new Date(until).toISOString() : null,
    backup_user_ids: backups, competencies, set_by: actor.userId, set_at: new Date().toISOString(),
  }
  const { data: rows, error: rErr } = await svc.from("organization_members").select("id, permissions").eq("brokerage_id", actor.brokerageId).eq("user_id", target).is("revoked_at", null)
  if (rErr) return { ok: false, error: "Their membership could not be read — nothing was saved." }
  const active = (rows ?? []) as Array<{ id: string; permissions: unknown }>
  if (active.length === 0) return { ok: false, error: "They hold no active membership in your brokerage — nothing was saved." }
  // The receipt: who recorded whose availability, backups and competencies (LAW 5) — the ledger row settles on the write's result.
  let written = 0
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const out = await ledgerSessionAction({
    brokerageId: actor.brokerageId, action: authority.DECISION_LEDGER_ACTIONS.coverage, actor: { type: "user", userId: actor.userId },
    subject: { type: "user", id: target }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED",
    detail: { target_user_id: target, self: target === actor.userId, away_from: coverage.away_from, away_until: coverage.away_until, backup_user_ids: backups, competencies },
  }, async () => {
    for (const r of active) {
      const perms = r.permissions && typeof r.permissions === "object" && !Array.isArray(r.permissions) ? (r.permissions as Record<string, unknown>) : {}
      const { data: up, error: uErr } = await svc.from("organization_members").update({ permissions: { ...perms, [authority.DECISION_COVERAGE_KEY]: coverage }, updated_at: new Date().toISOString() })
        .eq("id", r.id).eq("brokerage_id", actor.brokerageId).is("revoked_at", null).select("id")
      if (uErr) return { success: false, error: `Saved on ${written} of ${active.length} memberships — ${uErr.message}.` }
      written += (up ?? []).length
    }
    return written === active.length ? { success: true } : { success: false, error: `Saved on ${written} of ${active.length} memberships — one changed while saving.` }
  })
  if (!("success" in out) || !out.success) return { ok: false, error: ("error" in out && out.error) || "Not saved." }
  revalidatePath("/dashboard/admin/command-center")
  return { ok: true, memberships: written }
}
