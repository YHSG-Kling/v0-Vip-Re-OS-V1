"use server"

/**
 * Sphere Resonance — agent-facing read + action surface.
 *
 * Reads:   predictive_listing_actions WHERE triggering_pls_score IS NULL
 *          (NULL means the row was inserted by lib/sphere-resonance/, not by
 *           the regular Predictive Listing auto-send).
 * Writes:  status transitions (send-now, dismiss). Sending is delegated to the
 *          existing PL auto-send path so we don't fork delivery logic.
 */

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveActorNames } from "@/lib/kernel/actor-attribution"

export interface SphereSignal {
  key:         string
  label:       string
  evidenceKey?: string
  source?:     string
  date?:       string
  sensitive?:  boolean
}

export interface SphereRow {
  id:                string
  contactId:         string
  contactName:       string
  contactEmail:      string | null
  contactPhone:      string | null
  actionType:        "auto_touch" | "manual_touch"
  channel:           string | null
  signals:           SphereSignal[]
  primarySignal:    SphereSignal | null
  isSensitive:       boolean
  status:            string
  messageBody:       string | null
  scheduledSendAt:   string | null
  reviewedAt:        string | null
  sentAt:            string | null
  cancelledAt:       string | null
  cancelReason:      string | null
  createdAt:         string
  /** WHO approved / WHO dismissed. `predictive_listing_actions.reviewed_by_user_id`
   *  and `.cancelled_by_user_id` are stamped by approveSphereTouch / dismissSphereTouch
   *  below and were selected by nobody, so on a shared desk the history row read
   *  "dismissed 2d ago (wrong contact)" with no name attached to the call.
   *
   *  IDENTITY CLASS: both columns hold a **users.id** (the writers stamp
   *  `user.id` from the session — see :139 and :196). `agents.id` and `users.id`
   *  are DISJOINT, so these resolve against `users`, never `agents`.
   *
   *  `…ByName` is null in two DIFFERENT situations and the UI must not conflate
   *  them: the id is null (nobody recorded) vs the id is set but did not resolve
   *  inside this brokerage (an actor outside the tenant, or a deleted seat). The
   *  id is carried alongside so the card can tell those apart. */
  reviewedByUserId:  string | null
  reviewedByName:    string | null
  cancelledByUserId: string | null
  cancelledByName:   string | null
  /** The publish gate's verdict (fair housing / tone / channel). FALSE means the
   *  auto-send cron BLOCKED this touch; `complianceViolations` says why. Both
   *  columns were written by lib/predictive-listing/auto-send.ts and read by
   *  nobody, so a blocked message showed to the agent with no reason at all. */
  compliancePassed:  boolean | null
  complianceViolations: unknown | null
}

export interface SphereLoad {
  pendingAuto:    SphereRow[]   // status='pending_review', action_type='auto_touch' — review-window queue
  needsAction:    SphereRow[]   // status='pending_review', action_type='manual_touch' OR sensitive — needs human
  sent:           SphereRow[]   // status='sent' — recent history
  cancelled:      SphereRow[]   // dismissed / cancelled by agent
}

function rowToView(row: any, actorNames: Map<string, string>): SphereRow {
  const contact = row.contact ?? {}
  const signals = Array.isArray(row.triggering_signals) ? (row.triggering_signals as SphereSignal[]) : []
  const primarySignal = signals[0] ?? null
  return {
    id:               row.id,
    contactId:        row.contact_id,
    contactName:      `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim() || "Contact",
    contactEmail:     contact.email ?? null,
    contactPhone:     contact.phone ?? null,
    actionType:       row.action_type as "auto_touch" | "manual_touch",
    channel:          row.channel ?? null,
    signals,
    primarySignal,
    isSensitive:      Boolean(primarySignal?.sensitive),
    status:           row.status,
    messageBody:      row.message_body ?? null,
    scheduledSendAt:  row.scheduled_send_at ?? null,
    reviewedAt:       row.reviewed_at ?? null,
    sentAt:           row.sent_at ?? null,
    cancelledAt:      row.cancelled_at ?? null,
    cancelReason:     row.cancel_reason ?? null,
    createdAt:        row.created_at,
    reviewedByUserId:  row.reviewed_by_user_id ?? null,
    reviewedByName:    row.reviewed_by_user_id ? (actorNames.get(row.reviewed_by_user_id) ?? null) : null,
    cancelledByUserId: row.cancelled_by_user_id ?? null,
    cancelledByName:   row.cancelled_by_user_id ? (actorNames.get(row.cancelled_by_user_id) ?? null) : null,
    compliancePassed: typeof row.compliance_check_passed === "boolean" ? row.compliance_check_passed : null,
    complianceViolations: row.compliance_violations ?? null,
  }
}

export async function loadSphereResonance(): Promise<{ data: SphereLoad } | { error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "Not authenticated" }

  const svc = createServiceClient()
  // brokerage_id comes with the agent record because the actor name-map below is
  // TENANT-ANCHORED on it — never on a parameter (§4).
  const { data: agentRow, error: agentErr } = await svc
    .from("agents").select("id, brokerage_id").eq("user_id", user.id).maybeSingle()
  if (agentErr) return { error: `Could not resolve your agent profile: ${agentErr.message}` }
  if (!agentRow?.id) return { error: "No agent profile" }

  // Only rows seeded by sphere-resonance (no PLS score attached).
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const { data: rows, error: rowsErr } = await svc
    .from("predictive_listing_actions")
    .select(`
      id, contact_id, agent_id, action_type, channel, triggering_signals,
      status, message_subject, message_body, scheduled_send_at,
      reviewed_at, reviewed_by_user_id, cancelled_at, cancelled_by_user_id,
      cancel_reason, sent_at, created_at,
      compliance_check_passed, compliance_violations,
      contact:contact_id (first_name, last_name, email, phone)
    `)
    .is("triggering_pls_score", null)
    .eq("agent_id", agentRow.id)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(300)
  // A refused read must not render as "no sphere signals" (§3 — supabase-js
  // RESOLVES refusals; a swallowed error reads as an empty sphere).
  if (rowsErr) return { error: `Could not load your sphere queue: ${rowsErr.message}` }

  // ── WHO REVIEWED / WHO CANCELLED ────────────────────────────────────────────
  // One batched `.in()` against `users`, anchored to the caller's brokerage. An
  // id that does not resolve inside the tenant stays unresolved on purpose —
  // the card says "outside this brokerage" rather than borrowing a name from
  // another tenant. Names are additive; the queue itself is not: a refused
  // lookup is logged and the map stays EMPTY, so every actor renders as "name
  // not resolved" (the null fallback in rowToView), never as "nobody did this".
  // TOMBSTONE (§1.1, 2026-09-03): the inline users lookup that stood here was
  // one of four copies; survivor lib/kernel/actor-attribution.ts:91
  // (resolveActorNames). Its "Teammate" label for a user with neither name nor
  // email is gone — such a row is simply absent from the map, and the render
  // site's null reads as "name not resolved", which is the truth.
  const actorIds = ((rows ?? []) as any[])
    .flatMap((r) => [r.reviewed_by_user_id, r.cancelled_by_user_id])
    .filter((v): v is string => typeof v === "string" && v.length > 0)
  const { names: actorNames, error: actorErr } = await resolveActorNames(svc, actorIds, {
    brokerageId: agentRow.brokerage_id,
  })
  if (actorErr) console.error("[sphere] actor name resolution failed:", actorErr)

  const data: SphereLoad = { pendingAuto: [], needsAction: [], sent: [], cancelled: [] }
  for (const r of (rows ?? []) as any[]) {
    const v = rowToView(r, actorNames)
    if (v.status === "sent") data.sent.push(v)
    else if (v.status === "cancelled") data.cancelled.push(v)
    else if (v.actionType === "auto_touch" && !v.isSensitive) data.pendingAuto.push(v)
    else data.needsAction.push(v)
  }
  return { data }
}

/**
 * Approve a queued auto-touch — clears the review window so it sends on the
 * next sequence-executor tick. We don't queue our own send job; we just
 * stamp reviewed_at + status='approved' so the existing pipeline picks it up.
 */
export async function approveSphereTouch(actionId: string): Promise<{ success: boolean; error?: string }> {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated" }

  const svc = createServiceClient()
  const { data: agentRow } = await svc.from("agents").select("id, brokerage_id").eq("user_id", user.id).maybeSingle()
  if (!agentRow?.id) return { success: false, error: "No agent profile" }

  // WAVE 155 (lane 155R12): one receipt per session write — ledgerSessionAction, no key (a second click runs again).
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); return ledgerSessionAction({ brokerageId: agentRow.brokerage_id as string, action: "sphere.touch.approve", actor: { type: "user", userId: user.id, agentId: agentRow.id as string }, subject: { type: "predictive_listing_action", id: actionId }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED" }, async () => {
  const { error } = await svc
    .from("predictive_listing_actions")
    .update({
      // predictive_listing_actions.status has no 'approved'; approving a
      // proposed action means it is now queued to send.
      status:               "queued",
      reviewed_at:          new Date().toISOString(),
      reviewed_by_user_id:  user.id,
      // Move the send time to NOW so the dispatcher picks it up on the next tick
      scheduled_send_at:    new Date().toISOString(),
    })
    .eq("id", actionId)
    .eq("agent_id", agentRow.id)
    .eq("status", "pending_review")
  if (error) return { success: false, error: error.message }
  return { success: true }
  })
}

/**
 * Edit message body before sending — only valid while still pending_review.
 */
export async function updateSphereMessage(actionId: string, messageBody: string): Promise<{ success: boolean; error?: string }> {
  if (!messageBody.trim()) return { success: false, error: "Message cannot be empty" }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated" }

  const svc = createServiceClient()
  const { data: agentRow } = await svc.from("agents").select("id, brokerage_id").eq("user_id", user.id).maybeSingle()
  if (!agentRow?.id) return { success: false, error: "No agent profile" }

  // WAVE 155 (lane 155R12): one receipt per session write — ledgerSessionAction, no key (a second click runs again).
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); return ledgerSessionAction({ brokerageId: agentRow.brokerage_id as string, action: "sphere.touch.edit_message", actor: { type: "user", userId: user.id, agentId: agentRow.id as string }, subject: { type: "predictive_listing_action", id: actionId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
  const { error } = await svc
    .from("predictive_listing_actions")
    .update({ message_body: messageBody })
    .eq("id", actionId)
    .eq("agent_id", agentRow.id)
    .eq("status", "pending_review")
  if (error) return { success: false, error: error.message }
  return { success: true }
  })
}

/**
 * Dismiss — agent decided not to act. Records reason for audit + ML signal.
 */
export async function dismissSphereTouch(actionId: string, reason: string): Promise<{ success: boolean; error?: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated" }

  const svc = createServiceClient()
  const { data: agentRow } = await svc.from("agents").select("id, brokerage_id").eq("user_id", user.id).maybeSingle()
  if (!agentRow?.id) return { success: false, error: "No agent profile" }

  // WAVE 155 (lane 155R12): one receipt per session write — ledgerSessionAction, no key (a second click runs again).
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); return ledgerSessionAction({ brokerageId: agentRow.brokerage_id as string, action: "sphere.touch.dismiss", actor: { type: "user", userId: user.id, agentId: agentRow.id as string }, subject: { type: "predictive_listing_action", id: actionId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
  const { error } = await svc
    .from("predictive_listing_actions")
    .update({
      status:                "cancelled",
      cancelled_at:          new Date().toISOString(),
      cancelled_by_user_id:  user.id,
      cancel_reason:         reason || "agent_dismissed",
    })
    .eq("id", actionId)
    .eq("agent_id", agentRow.id)
  if (error) return { success: false, error: error.message }
  return { success: true }
  })
}
