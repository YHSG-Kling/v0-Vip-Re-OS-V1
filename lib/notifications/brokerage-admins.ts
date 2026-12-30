// lib/notifications/brokerage-admins.ts
// ─────────────────────────────────────────────────────────────────────────────
// Brokerage-admin notification — the way a manager raises a BROKERAGE-level alert to
// the broker/broker_admin/admin users who can act on it (activate an agent, fix an
// assignment rule, intervene on a deal). The brokerage-level counterpart to
// notifyPlatformStaff. Resolves recipients by user_type within the brokerage.

import type { SupabaseClient } from "@supabase/supabase-js"

/** The brokerage roles that receive operational alerts. */
const BROKERAGE_ADMIN_ROLES = ["broker", "broker_owner", "broker_admin", "admin"] as const

export interface BrokerageAdminNotification {
  type: string
  title: string
  body: string
  entityType?: string | null
  entityId?: string | null
  /** The notifications.priority vocabulary (scripts/check-vocabularies.ts): critical is an escalation a person must review. */
  priority?: "low" | "medium" | "high" | "critical"
  /** The record the alert is about, when the caller knows it better than (entityType, entityId) says — routes it to that
   *  record's office broker in a multi-office tenant (lib/kernel/org-recipients.ts). */
  record?: import("@/lib/kernel/org-recipients").OrgRecipientRecord | null
  /** Who is asked instead of the broker/admin roles (the lead desk, F7). */
  roles?: readonly string[]
}

/**
 * Resolve the broker/admin user ids for a brokerage, deduped.
 * Module-private since 2026-09-08 — no importer outside this file (category B tranche).
 *
 * WAVE 159 (lane 159A4, §7.2): this was a second recipient roster — `user_type IN (…) LIMIT 50`, unordered and blind to
 * offices, so a multi-office tenant's every broker heard about every office's deal. It now asks the ONE org recipient
 * resolver (lib/kernel/org-recipients.ts resolveOrgRecipients) with this file's role set and the alert's record — the
 * caller's `record`, else the record its (entityType, entityId) names — and keeps no lookup of its own. No producing-agent
 * fallback: a brokerage-level alert must not reach one. The one exception (lane TR3, as taskAssignee does): with no admin
 * seat at all, a SOLO tenant's own agent is the business owner and is told.
 */
async function resolveBrokerageAdminIds(supabase: SupabaseClient, brokerageId: string, n?: BrokerageAdminNotification): Promise<string[]> {
  const { resolveOrgRecipients, orgRecipientRecordForEntity } = await import("@/lib/kernel/org-recipients")
  const svc = supabase as never
  const record = n?.record ?? (await orgRecipientRecordForEntity(svc, brokerageId, n?.entityType, n?.entityId))
  const ids = await resolveOrgRecipients(svc, brokerageId, { roles: n?.roles ?? BROKERAGE_ADMIN_ROLES, record, limit: 50, soloFallback: false })
  if (ids.length) return ids
  try {
    const { resolveSoloAgentOwner } = await import("@/lib/lead-assignment/solo-agent")
    const solo = await resolveSoloAgentOwner(supabase as never, brokerageId)
    if (!solo) return []
    const { data, error } = await supabase.from("agents").select("user_id").eq("id", solo).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) throw new Error(error.message)
    const userId = (data as { user_id?: string | null } | null)?.user_id
    return userId ? [userId] : []
  } catch (e) {
    console.error(`[brokerage-admins] the solo owner of ${brokerageId} could not be resolved:`, e instanceof Error ? e.message : e)
    return []
  }
}

/** Notify every broker/admin of a brokerage in the in-app feed. Returns the count notified. */
export async function notifyBrokerageAdmins(
  supabase: SupabaseClient,
  brokerageId: string,
  n: BrokerageAdminNotification,
): Promise<number> {
  const ids = await resolveBrokerageAdminIds(supabase, brokerageId, n)
  if (ids.length === 0) return 0
  const rows = ids.map((id) => ({
    user_id:      id,
    brokerage_id: brokerageId,
    type:         n.type,
    title:        n.title.slice(0, 200),
    body:         n.body.slice(0, 480),
    entity_type:  n.entityType ?? null,
    entity_id:    n.entityId ?? null,
    priority:     n.priority ?? "high",
    channel:      "in_app",
    is_read:      false,
  }))
  const { error } = await supabase.from("notifications").insert(rows)
  return error ? 0 : ids.length
}

/** A request nobody holds (no agent on the contact, lead or listing) goes to the brokerage's LEAD DESK (CLAUDE.md §5). */
export async function notifyLeadDesk(supabase: SupabaseClient, brokerageId: string, n: BrokerageAdminNotification): Promise<number> {
  const { LEAD_DESK_USER_TYPES } = await import("@/lib/auth/lead-visibility")
  const told = await notifyBrokerageAdmins(supabase, brokerageId, { ...n, roles: [...LEAD_DESK_USER_TYPES] })
  if (told === 0) console.error(`[lead-desk] nobody at ${brokerageId} could be told: ${n.title}`)
  return told
}

/** The notifications.type of a task that could not be written (no agents row to hold it). */
export const TASK_UNWRITTEN_TYPE = "task_unwritten"

export interface TaskAssigneeAsk {
  /** The agents.id the caller already holds, if any — used when it is an active agent of THIS brokerage, else the resolver runs. */
  preferred?: string | null
  /** What the task says — carried into the notice when nobody can hold it. */
  title: string
  body?: string | null
  /** Names the lost write on the self-heal ledger (write-sentinel). */
  flow: string
  entityType?: string | null
  entityId?: string | null
  record?: import("@/lib/kernel/org-recipients").OrgRecipientRecord | null
  /** false when the caller tells the brokerage itself (the ledger row is written either way). */
  notify?: boolean
}

/**
 * WHO HOLDS A TASK (wave 159 lane TR2c). `tasks.assigned_to_agent_id` is uuid NOT NULL and there is no user-assignee column
 * (live information_schema, 2026-12-23), so an insert with no agent is refused and the work is lost. The assignee is, in order:
 * the agent the caller holds; the agents row of the brokerage's responsible person (broker / broker_owner / broker_admin /
 * admin, ordered by the record's office — lib/kernel/org-recipients.ts scopeOrgRecipients); the solo tenant's own agent
 * (lib/lead-assignment/solo-agent.ts). NEVER invented. When there is none, `agentId` is null and the caller writes NO task:
 * the loss is ledgered here and the brokerage's admins are told once (unread dedupe on the title).
 */
export async function taskAssignee(
  svc: any,
  brokerageId: string,
  ask: TaskAssigneeAsk,
): Promise<{ agentId: string; error: null } | { agentId: null; error: string }> {
  let why = "nobody in this brokerage holds an agent record to assign it to"
  try {
    if (ask.preferred) {
      // The same tenant and is_active checks the resolved one passes (lane TR3). A refused read writes no task: a
      // legitimate owner's work is never moved on a read that did not run.
      const { data: own, error } = await svc.from("agents").select("id, is_active").eq("id", ask.preferred).eq("brokerage_id", brokerageId).maybeSingle()
      if (error) throw new Error(`the assigned agent could not be read (${error.message})`)
      if (own && (own as { is_active?: boolean | null }).is_active !== false) return { agentId: ask.preferred, error: null }
    }
    const { data: seats, error: seatErr } = await svc.from("users").select("id, user_type, location_id, created_at").eq("brokerage_id", brokerageId).in("user_type", [...BROKERAGE_ADMIN_ROLES]).limit(500)
    if (seatErr) throw new Error(`the admin roster could not be read (${seatErr.message})`)
    const { scopeOrgRecipients } = await import("@/lib/kernel/org-recipients")
    const userIds = await scopeOrgRecipients(svc, brokerageId, seats ?? [], { record: ask.record ?? null, limit: 500 })
    if (userIds.length) {
      const { data: rows, error } = await svc.from("agents").select("id, user_id, is_active").eq("brokerage_id", brokerageId).in("user_id", userIds)
      if (error) throw new Error(`the agents could not be read (${error.message})`)
      const held = ((rows ?? []) as Array<{ id: string; user_id: string; is_active: boolean | null }>).filter((a) => a.is_active !== false)
      for (const u of userIds) {
        const a = held.find((r) => r.user_id === u)
        if (a) return { agentId: a.id, error: null }
      }
    }
    const { resolveSoloAgentOwner } = await import("@/lib/lead-assignment/solo-agent")
    const solo = await resolveSoloAgentOwner(svc, brokerageId)
    if (solo) return { agentId: solo, error: null }
  } catch (e) {
    why = e instanceof Error ? e.message : String(e)
  }
  const { recordBestEffortLoss } = await import("@/lib/kernel/write-sentinel")
  await recordBestEffortLoss(svc, { table: "tasks", flow: ask.flow, brokerageId, reason: "tasks.assigned_to_agent_id is NOT NULL; no assignee is invented" }, `${ask.title.slice(0, 160)}: ${why}`)
  let told = 0
  if (ask.notify !== false) {
    const title = `A task could not be written: ${ask.title}`.slice(0, 200)
    try {
      const prior = await svc.from("notifications").select("id").eq("brokerage_id", brokerageId).eq("type", TASK_UNWRITTEN_TYPE).eq("title", title).eq("is_read", false).limit(1)
      // A refused dedupe read never silences the notice — a repeat is better than none.
      if (!prior.error && (prior.data ?? []).length > 0) told = 1
      else told = await notifyBrokerageAdmins(svc, brokerageId, { type: TASK_UNWRITTEN_TYPE, title, body: ask.body || ask.title, entityType: ask.entityType ?? null, entityId: ask.entityId ?? null, record: ask.record ?? null, priority: "high" })
    } catch (e) {
      console.error(`[tasks] the unwritten-task notice for ${brokerageId} failed:`, e instanceof Error ? e.message : e)
    }
  }
  return { agentId: null, error: `no task was written — ${why}${ask.notify === false ? "" : told > 0 ? "; the brokerage's admins were told" : "; nobody could be told"}` }
}

/** The sentence a caller owes the person when their task went to somebody else's list (lane TR3): whose it is, by name. */
export async function taskHeldByNote(svc: any, brokerageId: string, agentId: string): Promise<string> {
  let name = ""
  try {
    const { data: a, error } = await svc.from("agents").select("user_id").eq("id", agentId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) throw new Error(error.message)
    if (a?.user_id) {
      const { data: u, error: uErr } = await svc.from("users").select("first_name, last_name, email").eq("id", a.user_id).eq("brokerage_id", brokerageId).maybeSingle()
      if (uErr) throw new Error(uErr.message)
      name = [u?.first_name, u?.last_name].filter(Boolean).join(" ").trim() || (u?.email ?? "")
    }
  } catch (e) {
    console.error(`[tasks] the task holder's name could not be read for ${brokerageId}:`, e instanceof Error ? e.message : e)
  }
  return `I put it on ${name ? `${name}'s` : "your broker's"} list because you have no active agent seat.`
}
