"use server"

// ★ ACT-AS WRITE SEAM ★ — resolveWriteContext now comes from the PLATFORM seam
// (lib/platform/acting-context). The kernel homonym in lib/kernel/identity is now
// DELETED (§1.1 tombstone at lib/platform/acting-context.ts:38); it never checked
// the impersonation MODE, so a read_only act-as grant could create notifications
// through the service client below.
// The seam refuses read_only outright (re-validated on the call) and hands the
// writers an acting db, so the mark-read updates — which rode the bare cookie
// client keyed on the EFFECTIVE userId and silently zero-rowed under act-as —
// now land, with row counts as the proof.
import { resolveActingContext, resolveWriteContext } from "@/lib/platform/acting-context"
// (The service client and the roster test were imported here only for createNotification, retired below — the two mark-read
// writers ride the acting db the seam hands them.)

// ── Types ─────────────────────────────────────────────────────────────────────

// TOMBSTONE (wave 155, integrator — CLAUDE.md §1 case 3 and §6). A seven-value `NotificationType` union stood on these eight
// lines: lead_alert, deal_update, task_due, message_received, system_alert, market_update, ai_insight. It typed ONE thing —
// the `type` argument of createNotification, the public endpoint retired at the end of this file — and nothing imported it.
// It was also a second vocabulary: the notifications a tenant actually receives are named by the kernel's notification
// engine (lib/kernel/notification-engine.ts, the survivor the retirement tombstone below names), and a row read back here
// carries `type: string` (the Notification interface below), so no reader ever narrowed on this list.
// The block is kept at the same height on purpose: tombstones in lib/kernel/index.ts and lib/kernel/notification-center.ts
// name markNotificationRead and markAllRead in this file by line.

export interface Notification {
  id: string
  title: string
  body: string | null
  type: string
  is_read: boolean
  read_at: string | null
  created_at: string
  entity_type: string | null
  entity_id: string | null
  priority: string | null
}

// ── getNotifications ──────────────────────────────────────────────────────────

export async function getNotifications(
  limit = 20,
): Promise<{ success: boolean; notifications: Notification[] }> {
  const ctx = await resolveActingContext()
  if (!ctx.ok) {
    return { success: false, notifications: [] }
  }

  const supabase = ctx.db

  const { data, error } = await supabase
    .from("notifications")
    .select(
      "id, title, body, type, is_read, read_at, created_at, entity_type, entity_id, priority",
    )
    .eq("user_id", ctx.userId)
    .order("created_at", { ascending: false })
    .limit(Math.min(limit, 100))

  if (error) {
    console.warn("[notifications] getNotifications query failed:", error.message)
    return { success: false, notifications: [] }
  }

  const notifications: Notification[] = (data ?? []).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    title: String(row.title ?? ""),
    body: row.body != null ? String(row.body) : null,
    type: String(row.type ?? "system_alert"),
    is_read: Boolean(row.is_read),
    read_at: row.read_at != null ? String(row.read_at) : null,
    created_at: String(row.created_at ?? new Date().toISOString()),
    entity_type: row.entity_type != null ? String(row.entity_type) : null,
    entity_id: row.entity_id != null ? String(row.entity_id) : null,
    priority: row.priority != null ? String(row.priority) : null,
  }))

  return { success: true, notifications }
}

// ── markNotificationRead ──────────────────────────────────────────────────────

export async function markNotificationRead(
  notificationId: string,
): Promise<{ success: boolean; error?: string }> {
  // ACT-AS WRITE SEAM — read_only refused; the update rides the acting db and
  // stays pinned to the EFFECTIVE user's own rows.
  const ctx = await resolveWriteContext()
  if (!ctx.ok) {
    return { success: false, error: ctx.error }
  }

  // Zero rows is a refusal (not this user's notification), not success.
  const { data: marked, error } = await ctx.db
    .from("notifications")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("id", notificationId)
    .eq("user_id", ctx.userId)
    .select("id")

  if (error) {
    console.warn("[notifications] markNotificationRead failed:", error.message)
    return { success: false, error: error.message }
  }
  if (!marked || marked.length === 0) {
    return { success: false, error: "Notification not found" }
  }

  return { success: true }
}

// ── markAllRead ───────────────────────────────────────────────────────────────

export async function markAllRead(): Promise<{
  success: boolean
  error?: string
}> {
  // ACT-AS WRITE SEAM — read_only refused. Zero rows here is legitimate
  // (nothing unread), so no row-count assertion.
  const ctx = await resolveWriteContext()
  if (!ctx.ok) {
    return { success: false, error: ctx.error }
  }

  const { error } = await ctx.db
    .from("notifications")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("user_id", ctx.userId)
    .eq("is_read", false)

  if (error) {
    console.warn("[notifications] markAllRead failed:", error.message)
    return { success: false, error: error.message }
  }

  return { success: true }
}

// ── revokeWeekReviewAudioLinkAction ───────────────────────────────────────────
//
// WAVE 159 RESUME (lane 159A0b — owner ruling OC-9: "revocation invalidates it immediately"). The weekly brief's notification
// carries the open-door link to the agent's own audio (lib/kernel/week-in-review.ts registerWeekReviewAudio); this is the bell's
// "Revoke link". The act-as write seam gates first (read_only refused); the revoker then admits only the brief's RECIPIENT in
// the session tenant, so the service client it writes on is reached after the gate, and its one update is counted. Each revoke
// leaves evidence (CLAUDE.md §1 law 5): the revoker runs it under withActionLedger, claimed once per brief, naming the
// accountable human (the real staff actor when acting-as), the document id, the rule (OC-9) and the outcome.
export async function revokeWeekReviewAudioLinkAction(
  ref: string,
): Promise<{ success: boolean; error?: string }> {
  const ctx = await resolveWriteContext()
  if (!ctx.ok) {
    return { success: false, error: ctx.error }
  }
  if (!ctx.brokerageId) {
    return { success: false, error: "Your brokerage could not be confirmed, so nothing was changed." }
  }
  const { revokeWeekReviewAudioLink } = await import("@/lib/kernel/week-in-review")
  const { createServiceClient } = await import("@/lib/supabase/service")
  const r = await revokeWeekReviewAudioLink(createServiceClient(), { userId: ctx.userId, actorUserId: ctx.actorUserId, brokerageId: ctx.brokerageId }, String(ref ?? ""))
  return r.ok ? { success: true } : { success: false, error: r.error }
}

// TOMBSTONE (CLAUDE.md §1 case 3 — wave 155, integrator). `createNotification` DELETED: a public "use server" endpoint that wrote
// a notification of any type for any agent of the caller's brokerage through the service client. Its last caller,
// app/actions/communications.ts sendNotificationToAgent, was itself retired this wave (lane 155B2 — an ungated door), which left
// this export reachable only as an endpoint nobody calls. Nothing to merge: in-app notices are written where the fact is known —
// SURVIVOR lib/kernel/notification-engine.ts:206 (processKernelEvent's rule-driven insert, now decided and receipted at the one
// fan-out) and the kernel modules that own a notice (os-health, referral-radar, document-compliance-audit …). The bell's readers
// and the two mark-read writers below are unchanged.
//
// TOMBSTONE (wave 155, lane 155R20; §1 case 1 — a DUPLICATE; moved here when the emptied file app/actions/notification-actions.ts
// was deleted). Its markAllRead and markOneRead re-implemented the two writers below on the cookie client WITHOUT the act-as
// write seam (a read_only impersonation grant was not refused) and read a zero-row mark as success. SURVIVORS: markNotificationRead
// and markAllRead in this file; the one caller, app/notifications/page.tsx, calls them. The kernel helpers the duplicate wrapped
// (lib/kernel/notification-center.ts markNotificationRead / markAllNotificationsRead) were retired with it.

// ── confirmPaidLeadWorking ────────────────────────────────────────────────────
// The bell's one tap on a `paid_lead_watch_ask`: a PERSON'S ledger row about the contact, which the idle-lead watch
// (lib/lead-assignment/paid-lead-watch.ts) reads as a touch. Only the agent who holds the contact may say it.
export async function confirmPaidLeadWorking(contactId: string): Promise<{ success: boolean; error?: string }> {
  const ctx = await resolveWriteContext()
  if (!ctx.ok) return { success: false, error: ctx.error }
  if (!ctx.brokerageId) return { success: false, error: "Your brokerage could not be confirmed, so nothing was changed." }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const seat = await svc.from("agents").select("id").eq("user_id", ctx.userId).eq("brokerage_id", ctx.brokerageId).limit(1)
  if (seat.error) return { success: false, error: "Your agent seat could not be checked, so nothing was recorded." }
  const agentId = (seat.data as Array<{ id: string }> | null)?.[0]?.id
  const held = agentId ? await svc.from("contacts").select("id").eq("id", String(contactId)).eq("brokerage_id", ctx.brokerageId).eq("agent_id", agentId).limit(1) : null
  if (!held || held.error || !held.data?.length) return { success: false, error: "This contact is not yours, so nothing was recorded." }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<{ success: boolean; error?: string }>(
    { brokerageId: ctx.brokerageId, action: "lead_routing.paid_watch.working", actor: { type: "user", userId: ctx.actorUserId, agentId }, subject: { type: "contact", id: String(contactId) }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { tap: "working_it" } },
    async () => ({ success: true }), { client: svc as never })
}
