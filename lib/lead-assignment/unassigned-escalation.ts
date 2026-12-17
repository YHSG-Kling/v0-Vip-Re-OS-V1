// lib/lead-assignment/unassigned-escalation.ts
// ─────────────────────────────────────────────────────────────────────────────
// The TOP rungs of the assignment cascade. resolveAgentForContact already cascades
// agent → rules → team → team-lead → brokerage load-balance, but when it finds NO
// eligible agent it returns null and the qualified, CONSENTED lead used to sit
// ownerless and invisible (no contact created) until the stale detector noticed 7+
// days later — and if the brokerage still has no active agent, it just loops.
//
// This closes that dead-end: when the AI ISA qualifies a lead but assignment can't
// place it, ESCALATE to the people who can fix it — the brokerage broker/admins
// (activate an agent / fix the assignment rules). If the brokerage has no broker/admin
// either (a provisioning gap), fall through to PLATFORM staff. Deduped to one alert
// per lead per day. A hot, qualified lead is never silently ownerless again.

import type { SupabaseClient } from "@supabase/supabase-js"
import { notifyBrokerageAdmins } from "@/lib/notifications/brokerage-admins"
import { notifyPlatformStaff } from "@/lib/notifications/platform-staff"

export const UNASSIGNED_LEAD_NOTIFICATION_TYPE = "qualified_lead_unassigned"

export interface UnassignedEscalationResult {
  escalated: boolean
  target: "brokerage_admin" | "platform" | "none"
  notified: number
  reason?: string
}

/**
 * escalateUnassignedQualifiedLead — surface a qualified lead that assignment couldn't
 * place. Broker/admins first; platform staff if the brokerage has none. Deduped on a
 * recent notification for this lead. Best-effort, never throws into the ISA flow.
 */
export async function escalateUnassignedQualifiedLead(
  supabase: SupabaseClient,
  params: { leadId: string; brokerageId: string; reason?: string | null; score?: number | null; nowMs?: number },
): Promise<UnassignedEscalationResult> {
  const { leadId, brokerageId, reason, score } = params
  if (!leadId || !brokerageId) return { escalated: false, target: "none", notified: 0, reason: "missing lead/brokerage" }
  try {
    // Dedup: one escalation per lead per day.
    const nowMs = params.nowMs ?? Date.now()
    const since = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString()
    const { data: recent, error: recentErr } = await supabase
      .from("notifications")
      .select("id")
      .eq("type", UNASSIGNED_LEAD_NOTIFICATION_TYPE)
      .eq("entity_id", leadId)
      .gte("created_at", since)
      .limit(1)
      .maybeSingle()
    // A refused dedup read is NOT "no alert today" (CLAUDE.md §3) — nobody is re-notified blind; the reaper re-checks tomorrow.
    if (recentErr) return { escalated: false, target: "none", notified: 0, reason: `dedup read refused (${recentErr.message}) — not re-notified blind` }
    if (recent) return { escalated: false, target: "none", notified: 0, reason: "already escalated today" }

    const scoreNote = typeof score === "number" ? ` (qualification score ${Math.round(score)})` : ""
    const title = "A qualified lead has no agent to receive it"
    const body = `An AI-ISA-qualified, consented lead${scoreNote} couldn't be assigned — no eligible active agent${reason ? ` (${reason})` : ""}. Activate an agent or adjust the assignment rules so this lead is worked before it goes cold.`

    const adminCount = await notifyBrokerageAdmins(supabase, brokerageId, {
      type: UNASSIGNED_LEAD_NOTIFICATION_TYPE,
      title,
      body,
      entityType: "lead",
      entityId: leadId,
      priority: "high",
    })
    if (adminCount > 0) return { escalated: true, target: "brokerage_admin", notified: adminCount }

    // No broker/admin in the brokerage either — a provisioning gap the platform owns.
    const platformCount = await notifyPlatformStaff(supabase, {
      type: UNASSIGNED_LEAD_NOTIFICATION_TYPE,
      title: `Brokerage has no admin to receive a qualified lead`,
      body: `${body} The brokerage has no broker/admin user — platform provisioning attention needed.`,
      entityType: "lead",
      entityId: leadId,
      priority: "high",
    })
    return platformCount > 0
      ? { escalated: true, target: "platform", notified: platformCount }
      : { escalated: false, target: "none", notified: 0, reason: "no broker/admin or platform staff to notify" }
  } catch (e) {
    return { escalated: false, target: "none", notified: 0, reason: `escalation error: ${(e as Error).message}` }
  }
}

// ─── THE AI ISA'S REAPER (wave 159 QZ, lane QH — QZ17) ────────────────────────────────────────────────────────────────────────
// The escalation above runs ONCE, at qualification time, best-effort: a refused read, a throw or a tenant with nobody to notify
// left the qualified lead ownerless with nothing re-checking it. This sweep rides the reaper net (lib/intelligence/reaper-net.ts
// domain `qualified_lead_ownerless`, the proactive lane — the daily proactive-intelligence cron). It RE-READS each candidate
// lead before acting (an owner that arrived since, a conversion, a deactivation → nothing is sent) and re-raises through the
// SAME escalation, so its one-per-lead-per-day dedup bounds it. Never claims, never assigns: leads belong to the brokerage
// (CLAUDE.md §5) — a person activates an agent or fixes the rules.
// BLIND SPOTS: a qualification older than OWNERLESS_LOOKBACK_DAYS is left to the stale-lead monitor (processStaleLeadsAndSLA);
// a lead assigned without its qualification row's assigned_at being stamped is still re-checked here, and skipped because the
// LEAD reads an owner.

/** A qualification younger than this is the event-time escalation's (no race with it). */
const OWNERLESS_GRACE_HOURS = 1
/** Older than this, the stale-lead monitor owns the lead. */
const OWNERLESS_LOOKBACK_DAYS = 7

export async function reapOwnerlessQualifiedLeads(
  brokerageId: string,
  supabase: SupabaseClient,
  opts: { now?: Date; limit?: number } = {},
): Promise<{ scanned: number; escalated: number; reaped: number }> {
  const now = opts.now ?? new Date()
  const out = { scanned: 0, escalated: 0, reaped: 0 }
  const { data, error } = await supabase.from("ai_isa_qualifications")
    .select("lead_id, qualification_score, qualified_at")
    .eq("brokerage_id", brokerageId).eq("qualification_result", "qualified").is("assigned_at", null)
    .not("lead_id", "is", null)
    .lte("qualified_at", new Date(now.getTime() - OWNERLESS_GRACE_HOURS * 3_600_000).toISOString())
    .gte("qualified_at", new Date(now.getTime() - OWNERLESS_LOOKBACK_DAYS * 86_400_000).toISOString())
    .order("qualified_at", { ascending: true }).limit(opts.limit ?? 100)
  // A refused read throws: the net records it (reaper_runs + the Exception Center) instead of reading "nothing ownerless".
  if (error) throw new Error(`qualified leads could not be read: ${error.message}`)
  const scoreByLead = new Map<string, number | null>()
  for (const r of (data ?? []) as Array<{ lead_id: string; qualification_score: number | null }>) if (!scoreByLead.has(r.lead_id)) scoreByLead.set(r.lead_id, r.qualification_score ?? null)
  if (scoreByLead.size === 0) return out
  // RE-READ the leads themselves, tenant-pinned: the qualification row is history, the lead is the state.
  const { data: leads, error: lErr } = await supabase.from("leads").select("id, agent_id, converted_at, is_active")
    .eq("brokerage_id", brokerageId).in("id", [...scoreByLead.keys()])
  if (lErr) throw new Error(`qualified leads could not be re-read: ${lErr.message}`)
  for (const l of (leads ?? []) as Array<{ id: string; agent_id: string | null; converted_at: string | null; is_active: boolean | null }>) {
    if (l.agent_id || l.converted_at || l.is_active === false) continue // owned, converted or retired since — nothing is stuck
    out.scanned++
    const r = await escalateUnassignedQualifiedLead(supabase, {
      leadId: l.id, brokerageId, score: scoreByLead.get(l.id) ?? null, nowMs: now.getTime(),
      reason: "still unassigned after qualification — re-raised by the AI ISA's daily check",
    })
    if (r.escalated) out.escalated++
  }
  return out
}
