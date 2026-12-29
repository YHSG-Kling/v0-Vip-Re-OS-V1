/**
 * lib/listing-presentation/presell-approvals.ts — WAVE 157 (lane 157M.3, owner ruling 5; F8 / W157-52).
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * AN APPROVAL SOMEBODY IS ACTUALLY TOLD ABOUT. At 968ce599 the pre-listing release was a Command Center row and nothing else: no
 * task on anyone's board, no notification, and the only escalation was a colour in a queue the agent may never open — "an item
 * parked in a queue nobody is told about". The seller's seven-day runway could evaporate behind it.
 *
 * Now every approval the presell needs from a person (the base-programme release, and each video carrying the agent's cloned face
 * or voice when the tenant's recorded mode needs a person for it) is ALSO a real, assigned task on the existing `tasks` board
 * (assigned to the presentation's agent, due at the touch / meeting it races) plus an in-app notification. Its loudness follows
 * the TIME LEFT (presell-policy escalateApproval: 48h → high, 24h → urgent, and at urgent the brokerage's approvers are told too).
 * When its deadline passes it is CLOSED ON THE RECORD (status cancelled, the reason in the description) — never left open and
 * never sent late. One task per approval (tagged `presell_approval:<kind>:<ref>`); re-running is idempotent.
 *
 * The approval itself happens where it always did: the Command Center release (marketing_agent_actions
 * approve_prelisting_delivery) and the existing video approval door (app/actions/marketing-ai-approvals.ts
 * approveMarketingAssetAction('video', …) → ai_video_projects.approval_status). This module only makes sure a person KNOWS.
 */
import { escalateApproval, type ApprovalEscalation } from "./presell-policy"

type Svc = { from: (t: string) => any }

export const PRESELL_APPROVAL_TASK_SOURCE = "prelisting_presell_approval"
const PRESELL_APPROVAL_NOTIFICATION_TYPE = "prelisting_presell_approval"
export type PresellApprovalKind = "programme_release" | "likeness_release"

export interface EnsurePresellApprovalInput {
  brokerageId: string
  presentationId: string
  contactId: string | null
  /** agents.id of the presentation's agent (listing_presentations.agent_id), when known. */
  agentId: string | null
  /** users.id of the presentation's agent (listing_presentations.agent_user_id) — resolved to agents.id when agentId is absent. */
  agentUserId: string | null
  kind: PresellApprovalKind
  /** The presentation id (programme release) or the artifact id (likeness release). */
  ref: string
  deadlineIso: string | null
  proposedAt: string | null
  now: Date
  title: string
  detail: string
}

export interface EnsurePresellApprovalResult {
  ok: boolean
  taskId: string | null
  created: boolean
  escalated: boolean
  expired: boolean
  escalation: ApprovalEscalation
  notified: number
  error?: string
}

const tagFor = (kind: PresellApprovalKind, ref: string) => `presell_approval:${kind}:${ref}`
const RANK: Record<string, number> = { ok: 0, due: 1, breached: 2 }

async function notify(svc: Svc, row: { brokerageId: string; userId: string; contactId: string | null; presentationId: string; title: string; body: string; level: string }): Promise<boolean> {
  const { error } = await svc.from("notifications").insert({
    brokerage_id: row.brokerageId, user_id: row.userId, contact_id: row.contactId,
    type: PRESELL_APPROVAL_NOTIFICATION_TYPE, title: row.title, body: row.body,
    entity_type: "listing_presentation", entity_id: row.presentationId,
    priority: row.level === "breached" ? "critical" : row.level === "due" ? "high" : "medium", channel: "in_app",
  })
  if (error) console.error(`[presell-approvals] notification to ${row.userId} refused: ${error.message}`)
  return !error
}

/**
 * The brokerage's administrator seats, told only when an approval turns URGENT. Tenant-pinned. SPREAD from the roster tier
 * (CLAUDE.md §4 "never copy the list, spread the Set"): BROKERAGE_FINANCE_ADMIN_USER_TYPES is the operational admin roster minus
 * team_lead and compliance_officer — the approver seats (admin, broker, broker_owner) plus broker_admin, which the hand-typed copy
 * this replaced had silently left out (scripts/role-roster-fold-guard.ts FOLDS records the delta).
 */
async function approverUserIds(svc: Svc, brokerageId: string): Promise<string[]> {
  // The roster is read BEFORE the query, not inside the filter's arguments: a module path inside `.in("user_type", …)` is read by
  // the vocabulary census as a user type the column cannot hold (test:check-vocabulary).
  const { BROKERAGE_FINANCE_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  const { data, error } = await svc.from("users").select("id, user_type").eq("brokerage_id", brokerageId).in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES]).limit(5)
  if (error) { console.error(`[presell-approvals] approver list unreadable for ${brokerageId}: ${error.message}`); return [] }
  return ((data ?? []) as Array<{ id: string }>).map((r) => r.id)
}

/**
 * Make sure the person who must act on a presell approval KNOWS: one assigned task, louder as its deadline nears, closed on the
 * record once the deadline has passed. Never sends anything to the seller.
 */
export async function ensurePresellApprovalTask(svc: Svc, i: EnsurePresellApprovalInput): Promise<EnsurePresellApprovalResult> {
  const esc = escalateApproval(i.proposedAt, i.deadlineIso, i.now)
  const base: EnsurePresellApprovalResult = { ok: true, taskId: null, created: false, escalated: false, expired: esc.expired, escalation: esc, notified: 0 }
  const tag = tagFor(i.kind, i.ref)
  const { data: open, error: readErr } = await svc.from("tasks").select("id, tags, title, description")
    .eq("brokerage_id", i.brokerageId).eq("source", PRESELL_APPROVAL_TASK_SOURCE).contains("tags", [tag]).in("status", ["pending", "in_progress"]).limit(1)
  if (readErr) return { ...base, ok: false, error: `approval task unreadable: ${readErr.message}` }
  const task = ((open ?? []) as Array<{ id: string; tags: string[] | null; title: string; description: string | null }>)[0] ?? null

  if (esc.expired) {
    if (!task) return base
    const { data: closed, error } = await svc.from("tasks").update({ status: "cancelled", description: `${task.description ?? ""}\n\nCLOSED ${i.now.toISOString()}: the deadline passed with no decision — nothing unapproved was sent.` }).eq("id", task.id).select("id")
    if (error) return { ...base, ok: false, taskId: task.id, error: `expired approval task not closed: ${error.message}` }
    return { ...base, taskId: task.id, ok: Array.isArray(closed) && closed.length === 1 }
  }

  const title = `${esc.urgent ? "URGENT — " : ""}${i.title}`
  const when = i.deadlineIso ? ` Needed by ${i.deadlineIso}${esc.hoursLeft !== null ? ` (about ${Math.max(0, Math.round(esc.hoursLeft))}h left)` : ""}.` : ""
  if (!task) {
    let assignee = i.agentId
    if (!assignee && i.agentUserId) {
      const { data: ag, error: agErr } = await svc.from("agents").select("id").eq("user_id", i.agentUserId).eq("brokerage_id", i.brokerageId).maybeSingle()
      if (agErr) console.error(`[presell-approvals] agent seat unreadable for ${i.agentUserId}: ${agErr.message}`)
      assignee = (ag as { id?: string } | null)?.id ?? null
    }
    const who = await (await import("@/lib/notifications/brokerage-admins")).taskAssignee(svc, i.brokerageId, { preferred: assignee, title, body: `${i.detail}${when}`, flow: "presell_approval_task", entityType: "contact", entityId: i.contactId })
    if (!who.agentId) return { ...base, ok: false, error: `approval task not created: ${who.error}` }
    const { data: ins, error } = await svc.from("tasks").insert({
      brokerage_id: i.brokerageId, contact_id: i.contactId, assigned_to_agent_id: who.agentId, assignee_type: "agent",
      title, description: `${i.detail}${when}`, due_date: i.deadlineIso, priority: esc.priority, status: "pending",
      source: PRESELL_APPROVAL_TASK_SOURCE, auto_generated: true, tags: [tag, `level:${esc.level}`],
    }).select("id").single()
    if (error || !ins) return { ...base, ok: false, error: `approval task not created: ${error?.message ?? "no row"}` }
    let notified = 0
    if (i.agentUserId && await notify(svc, { brokerageId: i.brokerageId, userId: i.agentUserId, contactId: i.contactId, presentationId: i.presentationId, title, body: `${i.detail}${when}`, level: esc.level })) notified++
    if (esc.urgent) for (const uid of await approverUserIds(svc, i.brokerageId)) if (uid !== i.agentUserId && await notify(svc, { brokerageId: i.brokerageId, userId: uid, contactId: i.contactId, presentationId: i.presentationId, title, body: `${i.detail}${when}`, level: esc.level })) notified++
    return { ...base, taskId: (ins as { id: string }).id, created: true, notified }
  }

  const prev = (task.tags ?? []).find((t) => t.startsWith("level:"))?.slice(6) ?? "ok"
  if ((RANK[esc.level] ?? 0) <= (RANK[prev] ?? 0)) return { ...base, taskId: task.id }
  const tags = [...(task.tags ?? []).filter((t) => !t.startsWith("level:")), `level:${esc.level}`]
  const { error: upErr } = await svc.from("tasks").update({ title, priority: esc.priority, tags, due_date: i.deadlineIso }).eq("id", task.id)
  if (upErr) return { ...base, ok: false, taskId: task.id, error: `approval task not escalated: ${upErr.message}` }
  let notified = 0
  if (i.agentUserId && await notify(svc, { brokerageId: i.brokerageId, userId: i.agentUserId, contactId: i.contactId, presentationId: i.presentationId, title, body: `${i.detail}${when}`, level: esc.level })) notified++
  if (esc.urgent) for (const uid of await approverUserIds(svc, i.brokerageId)) if (uid !== i.agentUserId && await notify(svc, { brokerageId: i.brokerageId, userId: uid, contactId: i.contactId, presentationId: i.presentationId, title, body: `${i.detail}${when}`, level: esc.level })) notified++
  return { ...base, taskId: task.id, escalated: true, notified }
}

/** Close a presell approval task once the decision is made (completed) or the thing it was for is gone (cancelled). Counted. */
export async function closePresellApprovalTask(svc: Svc, i: { brokerageId: string; kind: PresellApprovalKind; ref: string; outcome: "completed" | "cancelled"; note: string; now: Date }): Promise<number> {
  const { data, error } = await svc.from("tasks").update({ status: i.outcome, completed_at: i.outcome === "completed" ? i.now.toISOString() : null })
    .eq("brokerage_id", i.brokerageId).eq("source", PRESELL_APPROVAL_TASK_SOURCE).contains("tags", [tagFor(i.kind, i.ref)]).in("status", ["pending", "in_progress"]).select("id")
  if (error) { console.error(`[presell-approvals] approval task not closed (${i.note}): ${error.message}`); return 0 }
  return Array.isArray(data) ? data.length : 0
}
