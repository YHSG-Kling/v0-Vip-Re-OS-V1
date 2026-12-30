// lib/intelligence/mobile-approval-queue.ts
//
// MOBILE PUSH-TO-APPROVE — approval latency is the egress's critical path now that every
// loop ends at the gate. This is the broker's thumb-friendly approval surface: the pending
// client-message deliverables across ALL loops, each with its owning manager, age, SLA and
// a preview, plus a notification enqueuer that "pushes" breached/due approvals into the
// broker's notification feed (deep-linked to the mobile queue). Approve/reject reuse the
// existing governed server actions — no new mutation path, same audit trail.

import { createServiceClient } from "@/lib/supabase/service"
import { evaluateApprovalSla, type ApprovalSlaLevel } from "@/lib/kernel/approval-sla"
import { MANAGERS, type ManagerKey } from "@/lib/kernel/manager-registry"

export interface MobileApprovalItem {
  id:           string
  managerKey:   ManagerKey | "unknown"
  managerLabel: string
  audience:     string
  channel:      string
  subject:      string | null
  /** First ~160 chars of the body for the card preview. */
  preview:      string
  proposedAt:   string | null
  ageHours:     number
  slaLevel:     ApprovalSlaLevel
  /** WAVE 159 round QZ (lane QA): the delegated-authority card facts for the viewer (approval-authority.ts
   *  listDecisionCardsForActor) — whose work it is, why the viewer may decide it, who else may, who it is routed to. */
  ownerName?:   string
  whyYou?:      string
  alternates?:  string[]
  routedTo?:    string | null
  /** The version of the message the card shows — the decision door refuses if it changed since (EV-AUTH-04). */
  revision?:    string | null
}

export interface MobileApprovalQueue {
  brokerageId: string
  items:       MobileApprovalItem[]
  counts:      { total: number; breached: number; due: number }
}

/** Load the broker's pending approval deliverables, SLA-sorted (most urgent first). */
export async function loadMobileApprovalQueue(
  brokerageId: string, client?: ReturnType<typeof createServiceClient>,
  /** WAVE 159 round QZ (lane QA): the decisions THIS viewer may take (listDecisionCardsForActor). Given, the queue holds exactly
   *  those — an empty list holds nothing, never the whole tenant. Absent: the tenant's queue (the cron and the simulators). */
  scoped?: { onlyIds: readonly string[]; cards?: Readonly<Record<string, { ownerName: string; whyYou: string; alternates: readonly string[]; routedTo: string | null; revision?: string | null }>> },
): Promise<MobileApprovalQueue> {
  const supabase = client ?? createServiceClient()
  const now = new Date()
  if (scoped && scoped.onlyIds.length === 0) return { brokerageId, items: [], counts: { total: 0, breached: 0, due: 0 } }

  let q = supabase
    .from("agent_client_messages")
    .select("id, agent_kind, audience, channel, subject, body, proposed_at")
    .eq("brokerage_id", brokerageId).eq("status", "proposed")
  if (scoped) q = q.in("id", [...scoped.onlyIds])
  const { data } = await q
    .order("proposed_at", { ascending: true })
    .limit(200)

  const rank: Record<ApprovalSlaLevel, number> = { breached: 0, due: 1, ok: 2 }
  const items: MobileApprovalItem[] = ((data ?? []) as Array<{
    id: string; agent_kind: string | null; audience: string; channel: string | null
    subject: string | null; body: string; proposed_at: string | null
  }>).map((m) => {
    const sla = evaluateApprovalSla(m.proposed_at ?? null, now)
    const key = (m.agent_kind && m.agent_kind in MANAGERS ? m.agent_kind : "unknown") as ManagerKey | "unknown"
    return {
      id: m.id,
      managerKey: key,
      managerLabel: key === "unknown" ? "Unassigned" : MANAGERS[key].label,
      audience: m.audience,
      channel: m.channel ?? "portal",
      subject: m.subject,
      preview: (m.body ?? "").replace(/\s+/g, " ").trim().slice(0, 160),
      proposedAt: m.proposed_at ?? null,
      ageHours: sla.ageHours,
      slaLevel: sla.level,
      ...(scoped?.cards?.[m.id] ? { ownerName: scoped.cards[m.id].ownerName, whyYou: scoped.cards[m.id].whyYou, alternates: [...scoped.cards[m.id].alternates], routedTo: scoped.cards[m.id].routedTo, revision: scoped.cards[m.id].revision ?? null } : {}),
    }
  }).sort((a, b) => rank[a.slaLevel] - rank[b.slaLevel] || (a.proposedAt ?? "").localeCompare(b.proposedAt ?? ""))

  return {
    brokerageId,
    items,
    counts: {
      total: items.length,
      breached: items.filter((i) => i.slaLevel === "breached").length,
      due: items.filter((i) => i.slaLevel === "due").length,
    },
  }
}

/** Managers (broker/admin) escalate only after a deliverable sits unapproved this long.
 *  Agents are the PRIMARY approvers — they own the deal/client the deliverable touches —
 *  so they're alerted immediately; the manager is a 4-hour safety net, not the front line. */
export const MANAGER_ESCALATION_HOURS = 4

/** Resolve the users.id of the AGENT responsible for a deliverable (the agent on the
 *  contact / listing / transaction / recruit it relates to). Null when none resolves
 *  (then only the manager escalation applies). */
export async function resolveResponsibleAgentUserId(
  supabase: ReturnType<typeof createServiceClient>,
  msg: { recipient_contact_id: string | null; entity_type: string | null; entity_id: string | null },
): Promise<string | null> {
  const agentIdToUser = async (agentId: string | null): Promise<string | null> => {
    if (!agentId) return null
    const { data } = await supabase.from("agents").select("user_id").eq("id", agentId).maybeSingle()
    return (data as { user_id: string | null } | null)?.user_id ?? null
  }
  // 1) The recipient contact's agent (covers most client messages).
  if (msg.recipient_contact_id) {
    const { data: c } = await supabase.from("contacts").select("agent_id").eq("id", msg.recipient_contact_id).maybeSingle()
    const u = await agentIdToUser((c as { agent_id?: string | null } | null)?.agent_id ?? null)
    if (u) return u
  }
  // 2) The owning entity's agent.
  if (msg.entity_id) {
    if (msg.entity_type === "listing") {
      const { data } = await supabase.from("listings").select("agent_id").eq("id", msg.entity_id).maybeSingle()
      const u = await agentIdToUser((data as { agent_id?: string | null } | null)?.agent_id ?? null)
      if (u) return u
    } else if (msg.entity_type === "transaction") {
      const { data } = await supabase.from("transactions").select("agent_id").eq("id", msg.entity_id).maybeSingle()
      const u = await agentIdToUser((data as { agent_id?: string | null } | null)?.agent_id ?? null)
      if (u) return u
    } else if (msg.entity_type === "recruit") {
      const { data } = await supabase.from("recruits").select("recruiter_agent_id").eq("id", msg.entity_id).maybeSingle()
      const u = await agentIdToUser((data as { recruiter_agent_id?: string | null } | null)?.recruiter_agent_id ?? null)
      if (u) return u
    } else if (msg.entity_type === "vendor_booking") {
      const { data } = await supabase.from("vendor_bookings").select("contact_id, listing_id, booked_by").eq("id", msg.entity_id).maybeSingle()
      const vb = data as { contact_id?: string | null; listing_id?: string | null; booked_by?: string | null } | null
      const cid = vb?.contact_id ?? null
      if (cid) {
        const { data: c } = await supabase.from("contacts").select("agent_id").eq("id", cid).maybeSingle()
        const u = await agentIdToUser((c as { agent_id?: string | null } | null)?.agent_id ?? null)
        if (u) return u
      }
      // Wave 107B — a PROCUREMENT request (lib/kernel/procurement.ts) has no contact: the human who asked
      // (booked_by, a users.id) approves it, else the listing's agent.
      if (vb?.booked_by) return vb.booked_by
      if (vb?.listing_id) {
        const { data: l } = await supabase.from("listings").select("agent_id").eq("id", vb.listing_id).maybeSingle()
        const u = await agentIdToUser((l as { agent_id?: string | null } | null)?.agent_id ?? null)
        if (u) return u
      }
    }
  }
  return null
}

/** Has `userId` already been notified about `messageId` with this notification type? */
async function alreadyNotified(
  supabase: ReturnType<typeof createServiceClient>, userId: string, messageId: string, type: string,
): Promise<boolean> {
  const { data } = await supabase.from("notifications")
    .select("id").eq("user_id", userId).eq("type", type).eq("entity_id", messageId).limit(1).maybeSingle()
  return !!data
}

/**
 * TWO-TIER approval push:
 *   · TIER 1 (agent) — the responsible agent is alerted on EVERY pending approval (they
 *     own the deal/client; they're the front line). type='approval_needed'.
 *   · TIER 2 (manager) — the broker/admin is escalated ONLY when a deliverable has sat
 *     unapproved ≥ MANAGER_ESCALATION_HOURS (4h). type='approval_escalation', high prio.
 * Idempotent per (user, message, type). Returns the counts for each tier.
 */
export async function enqueueApprovalNotifications(
  brokerageId: string, client?: ReturnType<typeof createServiceClient>,
  opts: { escalationHours?: number } = {},
): Promise<{ agentAlerts: number; managerEscalations: number; machineReleased?: number }> {
  const supabase = client ?? createServiceClient()
  const escalationHours = opts.escalationHours ?? MANAGER_ESCALATION_HOURS
  const now = Date.now()

  const { data } = await supabase
    .from("agent_client_messages")
    .select("id, agent_kind, subject, proposed_at, recipient_contact_id, entity_type, entity_id")
    .eq("brokerage_id", brokerageId).eq("status", "proposed")
    .order("proposed_at", { ascending: true })
    .limit(200)
  const messages = (data ?? []) as Array<{
    id: string; agent_kind: string | null; subject: string | null; proposed_at: string | null
    recipient_contact_id: string | null; entity_type: string | null; entity_id: string | null
  }>
  if (messages.length === 0) return { agentAlerts: 0, managerEscalations: 0 }

  // Brokerage managers (escalation targets) resolved once — tier-safe (a solo agent is their own).
  const { resolveOrgRecipients } = await import("@/lib/kernel/org-recipients")
  const managerIds = await resolveOrgRecipients(supabase, brokerageId, { limit: 20 })

  let agentAlerts = 0, managerEscalations = 0, machineReleased = 0
  const { selectDecisionActor, parseMachineGrants } = await import("@/lib/kernel/approval-authority")
  // WAVE 159 round QZ (lane QA): where the tenant RECORDED a standing grant for the AI ISA, the AI ISA may release a low-risk
  // routine message itself (the sender's machine door re-checks the grant, consent, quiet hours, the cap and the format, and
  // records why it held anything). This sweep is only the EXECUTOR — the grant is the authority, never the schedule. No grant in
  // force: nothing is attempted and every message goes to a person below.
  const { data: st } = await supabase.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
  const t0 = Date.now()
  const grantsInForce = parseMachineGrants((st as { settings?: unknown } | null)?.settings).some((g) => !g.revoked_at && Date.parse(g.effective_from) <= t0 && Date.parse(g.expires_at) > t0)
  for (const m of messages) {
    if (grantsInForce) {
      const { releaseClientMessageAsMachine } = await import("@/lib/agents/agent-client-messages")
      const released = await releaseClientMessageAsMachine({ brokerageId, messageId: m.id, actor: { kind: "ai_isa" } }, supabase).catch(() => null)
      if (released?.ok) { machineReleased += 1; continue }
    }
    const label = (m.agent_kind && m.agent_kind in MANAGERS) ? MANAGERS[m.agent_kind as ManagerKey].label : "A manager"
    const ageHours = m.proposed_at ? (now - new Date(m.proposed_at).getTime()) / 3_600_000 : 0

    // WAVE 159 round QZ (lane QA, directive §13): THE ONE ACTOR SELECTION decides who is alerted — the person the decision is
    // ROUTED to (assigned first; an away primary's recorded backup in scope), recorded on the ledger; tier 2 goes to the OTHER
    // people who may decide it in scope, never the owner by default; nobody eligible = a durable escalation row (the selection
    // writes it). Only when the selection itself cannot run does the legacy responsible-agent alert stand in (a missed bell is
    // never a decision — the door re-checks every approval).
    const selection = await selectDecisionActor(supabase as never, { brokerageId, domain: "routine_message", resource: { kind: "client_message", id: m.id }, record: "route" }).catch(() => null)
    const selected = selection && selection.ok ? selection : null

    // TIER 1 — the person it is routed to (front line).
    const agentUserId = selected ? (selected.decided?.userId ?? null) : await resolveResponsibleAgentUserId(supabase, m)
    if (agentUserId && !(await alreadyNotified(supabase, agentUserId, m.id, "approval_needed"))) {
      const { error } = await supabase.from("notifications").insert({
        user_id: agentUserId, brokerage_id: brokerageId, type: "approval_needed",
        title: `${label} needs your approval`,
        body: m.subject ? `${m.subject} — tap to review & approve.` : "A client message is awaiting your approval — tap to review.",
        entity_type: "agent_client_message", entity_id: m.id, priority: "medium", is_read: false,
      })
      if (!error) agentAlerts += 1
    }

    // TIER 2 — manager escalation, only past the 4h threshold.
    if (ageHours >= escalationHours) {
      // The people who may decide it in scope and are AVAILABLE (an away person is told only when nobody else is).
      const availableEligible = selected ? selected.eligible.filter((c) => c.available).map((c) => c.userId) : []
      const escalateTo = selected ? (availableEligible.length ? availableEligible : selected.eligible.map((c) => c.userId)) : managerIds
      for (const mid of escalateTo) {
        if (mid === agentUserId) continue // the agent is the manager — don't double-notify
        if (await alreadyNotified(supabase, mid, m.id, "approval_escalation")) continue
        const { error } = await supabase.from("notifications").insert({
          user_id: mid, brokerage_id: brokerageId, type: "approval_escalation",
          title: `Overdue approval — ${label}`,
          body: `${m.subject ? `"${m.subject}"` : "A client message"} has waited ${Math.round(ageHours)}h without approval. Tap to step in.`,
          entity_type: "agent_client_message", entity_id: m.id, priority: "high", is_read: false,
        })
        if (!error) managerEscalations += 1
      }
    }
  }
  return { agentAlerts, managerEscalations, machineReleased }
}

// ─── HELD SOCIAL ACCOUNTS AND UNASSIGNED LINES (LV-COMMS r5; autonomy loop rules 1-10) ──────────────────────────────────
// Observe and notify only: nothing here lifts a hold, releases or reassigns a line. Run by the approval-push cron. One notice
// per (person, thing, stage), each stage ledgered; a read that fails sends nothing.
export const HELD_ACCOUNT_ESCALATE_HOURS = 48
const HOLD_STAGES = ["social_hold_reminder", "social_hold_escalation", "social_hold_platform"]

async function noticeOnce(svc: any, n: { brokerageId: string; action: string; type: string; entityType: string; entityId: string; userIds: string[]; title: string; body: string; since?: string; now: Date }): Promise<{ sent: number; error?: string }> {
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  let sent = 0
  for (const user_id of [...new Set(n.userIds)]) {
    let q = svc.from("notifications").select("id").eq("user_id", user_id).eq("type", n.type).eq("entity_id", n.entityId)
    if (n.since) q = q.gte("created_at", n.since)
    const { data, error } = await q.limit(1).maybeSingle()
    if (error) return { sent, error: error.message }
    if (data) continue
    // Two ticks can both read "not told": the ledger's unique key is the one claim on this person's notice (a failed one retries).
    const r = await withActionLedger({ brokerageId: n.brokerageId, action: n.action, actor: { type: "system" }, subject: { type: n.entityType, id: n.entityId }, riskClass: "LOW_RISK_WRITE", idempotencyKey: `${n.action}:${n.type}:${n.entityId}:${user_id}:${n.since ?? "once"}`, detail: { stage: n.type } }, async (): Promise<{ sent: number; error?: string }> => {
      const { error: insertError } = await svc.from("notifications").insert({ user_id, brokerage_id: n.brokerageId, type: n.type, title: n.title, body: n.body, entity_type: n.entityType, entity_id: n.entityId, priority: n.type === HOLD_STAGES[0] ? "medium" : "high", is_read: false, created_at: n.now.toISOString() })
      return insertError ? { sent: 0, error: insertError.message } : { sent: 1 }
    }, { settle: (x) => ({ status: x.error ? "failed" : "executed", outcome: x.error ? "notice_failed" : "told", error: x.error ?? null }), replay: (claim) => (claim.kind === "refused" ? { sent: 0, error: `the notice was not ledgered, so it was not sent (${claim.error})` } : { sent: 0 }) }, { client: svc })
    sent += r.sent
    if (r.error) return { sent, error: r.error }
  }
  return { sent }
}

/** A revoked seat account: tell the holder and the nearest seat that may lift it; after HELD_ACCOUNT_ESCALATE_HOURS the other
 *  seats that may; after twice that (or when nobody in the tenant may) platform staff. Closed on lift or holder disconnect. */
export async function enqueueHeldAccountReminders(brokerageId: string, svc: any, opts: { now?: Date } = {}): Promise<{ sent: number; closed: number; requeued: number; errors: string[] }> {
  const out = { sent: 0, closed: 0, requeued: 0, errors: [] as string[] }
  const now = opts.now ?? new Date()
  const [posting, { TELEPHONE_SUPERVISOR_USER_TYPES }, { seatSupervisionRefusal, authorityRankOf }, { holdsWorkingSeatStatus }, { isPlatformStaffIdentity }] = await Promise.all([
    import("@/lib/social/coordinated-posting"), import("@/lib/auth/authorize-for-user"), import("@/lib/auth/role-grants"), import("@/lib/kernel/seat-usage"), import("@/lib/auth/resolve-user-role")])
  const held = await posting.readSocialHolds(svc, brokerageId)
  if (!held.ok) return { ...out, errors: [held.error] }
  if (!Object.keys(held.holds).length) return out
  const accounts = await svc.from("social_media_accounts").select("id, user_id, platform, is_active").eq("brokerage_id", brokerageId)
  const staffRoster = await svc.from("users").select("id, user_type, status, deleted_at").eq("brokerage_id", brokerageId).in("user_type", [...TELEPHONE_SUPERVISOR_USER_TYPES])
  if (accounts.error || staffRoster.error) return { ...out, errors: [(accounts.error ?? staffRoster.error).message] }
  for (const a of (accounts.data ?? []) as Array<{ id: string; user_id: string | null; platform: string; is_active: boolean }>) {
    const h = a.user_id ? held.holds[posting.socialHoldKey(a.user_id, a.platform)] : undefined
    if (!h) continue
    const lifted = !posting.isSocialHeld(h)
    if (lifted || (h.closed_at && !a.is_active)) {
      if (lifted && a.is_active) {
        const back = await posting.requeueHeldPosts(svc, brokerageId, { userId: a.user_id!, platform: a.platform }, { now })
        out.requeued += back.requeued; if (back.error) out.errors.push(back.error)
      }
      const { data, error } = await svc.from("notifications").update({ is_read: true, dismissed_at: now.toISOString() }).eq("brokerage_id", brokerageId).eq("entity_id", a.id).in("type", HOLD_STAGES).is("dismissed_at", null).select("id")
      if (error) { out.errors.push(error.message); continue }
      if (data?.length) {
        out.closed += data.length
        const { withActionLedger } = await import("@/lib/kernel/action-ledger")
        await withActionLedger({ brokerageId, action: "social.account.hold_closed", actor: { type: "system" }, subject: { type: "social_media_account", id: a.id }, riskClass: "LOW_RISK_WRITE", detail: { why: lifted ? "lifted" : "disconnected", notices: data.length } }, async () => true, { settle: () => ({ status: "executed", outcome: "closed" }), replay: (claim) => { if (claim.kind === "refused") out.errors.push(`the closed notices were not ledgered (${claim.error})`); return true } }, { client: svc })
      }
      continue
    }
    // Who may lift it: the one rank rule, nearest first (a larger rank number is nearer the holder).
    const may: Array<{ id: string; rank: number }> = []
    for (const u of (staffRoster.data ?? []) as Array<{ id: string; user_type: string; status?: string | null; deleted_at?: string | null }>) {
      if (!holdsWorkingSeatStatus(u) || u.id === a.user_id) continue
      if ((await seatSupervisionRefusal(svc, { brokerageId, callerUserId: u.id, callerUserType: u.user_type, targetUserId: a.user_id! })) === null) may.push({ id: u.id, rank: authorityRankOf(u.user_type) })
    }
    may.sort((x, y) => y.rank - x.rank)
    const hours = (now.getTime() - new Date(h.revoked_at).getTime()) / 3_600_000
    const tell = async (type: string, userIds: string[]) => {
      const r = await noticeOnce(svc, { brokerageId, action: "social.account.hold_reminder", type, entityType: "social_media_account", entityId: a.id, userIds, since: h.revoked_at, now, title: `A ${a.platform} account is on hold`, body: "A supervisor revoked it. Nothing posts or sends from it until a supervisor who ranks above its holder approves it again, or its holder disconnects it." })
      out.sent += r.sent; if (r.error) out.errors.push(r.error)
    }
    await tell(HOLD_STAGES[0], [a.user_id!, ...may.slice(0, 1).map((m) => m.id)])
    if (hours >= HELD_ACCOUNT_ESCALATE_HOURS && may.length > 1) await tell(HOLD_STAGES[1], may.slice(1).map((m) => m.id))
    if (!may.length || hours >= HELD_ACCOUNT_ESCALATE_HOURS * (may.length > 1 ? 2 : 1)) {
      const platform = await svc.from("users").select("id, user_type, platform_role").not("platform_role", "is", null).limit(20)
      if (platform.error) { out.errors.push(platform.error.message); continue }
      await tell(HOLD_STAGES[2], ((platform.data ?? []) as Array<{ id: string; user_type: string; platform_role: string }>).filter((u) => isPlatformStaffIdentity(u.user_type, u.platform_role)).map((u) => u.id))
    }
  }
  return out
}

/** A released line, or a line still assigned to a departed seat, is put in front of the brokerage's admin once. Never released. */
export async function enqueueUnassignedLineNotices(brokerageId: string, svc: any, opts: { now?: Date } = {}): Promise<{ sent: number; errors: string[] }> {
  const out = { sent: 0, errors: [] as string[] }
  const now = opts.now ?? new Date()
  const [{ holdsWorkingSeatStatus }, { resolveOrgRecipients }, { BROKERAGE_FINANCE_ADMIN_USER_TYPES }] = await Promise.all([
    import("@/lib/kernel/seat-usage"), import("@/lib/kernel/org-recipients"), import("@/lib/auth/resolve-user-role")])
  const lines = await svc.from("tenant_phone_numbers").select("id, phone_number, is_active, agent_user_id").eq("brokerage_id", brokerageId)
  if (lines.error) return { ...out, errors: [lines.error.message] }
  const rows = (lines.data ?? []) as Array<{ id: string; phone_number: string | null; is_active: boolean | null; agent_user_id: string | null }>
  const seatIds = [...new Set(rows.map((l) => l.agent_user_id).filter(Boolean))]
  const seats = seatIds.length ? await svc.from("users").select("id, status, deleted_at").in("id", seatIds) : { data: [], error: null }
  if (seats.error) return { ...out, errors: [seats.error.message] }
  const working = new Set(((seats.data ?? []) as Array<{ id: string; status?: string | null; deleted_at?: string | null }>).filter(holdsWorkingSeatStatus).map((u) => u.id))
  const gone = rows.filter((l) => l.is_active === false || (l.agent_user_id && !working.has(l.agent_user_id)))
  if (!gone.length) return out
  const admins = await resolveOrgRecipients(svc, brokerageId, { roles: [...BROKERAGE_FINANCE_ADMIN_USER_TYPES], limit: 10 })
  for (const l of gone) {
    const released = l.is_active === false
    const r = await noticeOnce(svc, { brokerageId, action: "platform.phone_line.unassigned_notice", type: "phone_line_unassigned", entityType: "tenant_phone_number", entityId: l.id, userIds: admins, now,
      title: released ? "A phone line was released" : "A departed seat still holds a phone line",
      body: `${l.phone_number ?? "A line"} ${released ? "is released" : "is assigned to someone who no longer works here"}. Nothing is released or reassigned automatically; decide in Telephone settings.` })
    out.sent += r.sent; if (r.error) out.errors.push(r.error)
  }
  return out
}
