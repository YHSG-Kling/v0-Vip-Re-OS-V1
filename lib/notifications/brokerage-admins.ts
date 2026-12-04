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
}

/**
 * Resolve the broker/admin user ids for a brokerage, deduped.
 * Module-private since 2026-09-08 — no importer outside this file (category B tranche).
 *
 * WAVE 159 (lane 159A4, §7.2): this was a second recipient roster — `user_type IN (…) LIMIT 50`, unordered and blind to
 * offices, so a multi-office tenant's every broker heard about every office's deal. It now asks the ONE org recipient
 * resolver (lib/kernel/org-recipients.ts resolveOrgRecipients) with this file's role set and the alert's record — the
 * caller's `record`, else the record its (entityType, entityId) names — and keeps no lookup of its own. No solo fallback:
 * this helper never had one, and a brokerage-level alert must not reach a producing agent.
 */
async function resolveBrokerageAdminIds(supabase: SupabaseClient, brokerageId: string, n?: BrokerageAdminNotification): Promise<string[]> {
  const { resolveOrgRecipients, orgRecipientRecordForEntity } = await import("@/lib/kernel/org-recipients")
  const svc = supabase as never
  const record = n?.record ?? (await orgRecipientRecordForEntity(svc, brokerageId, n?.entityType, n?.entityId))
  return resolveOrgRecipients(svc, brokerageId, { roles: BROKERAGE_ADMIN_ROLES, record, limit: 50, soloFallback: false })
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
