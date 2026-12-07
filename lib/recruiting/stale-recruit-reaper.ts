// ─── STALE-RECRUIT REAPER (Recruiting Manager) ───────────────────────────────
// Nothing-falls-through guard for the talent pipeline: a recruit in an active
// stage that hasn't moved past its stage SLA is escalated to the recruiter so a
// warm candidate (especially one with an offer out) never goes cold from neglect.
// Pure stage-SLA policy in stale-recruit-policy.ts.

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { classifyStaleRecruit, slaDaysForStage, classifyRecruitRetention, recruitRetentionMonths } from "./stale-recruit-policy"

type Svc = ReturnType<typeof createServiceClient>

export interface StaleRecruitReapResult {
  scanned: number
  escalated: number
  /** WAVE 159 (159I): recruit records erased by the retention job this run (the reaper net's `reaped` count). */
  reaped?: number
  /** WAVE 159 (159I): the retention job's own verdict — held when the brokerage set no period. */
  retention?: RecruitRetentionResult
}

export async function reapStaleRecruits(
  brokerageId: string,
  client?: Svc,
  opts?: { now?: Date; limit?: number },
): Promise<StaleRecruitReapResult> {
  const svc = client ?? createServiceClient()
  const now = opts?.now ?? new Date()
  const result: StaleRecruitReapResult = { scanned: 0, escalated: 0 }

  const { data: rows } = await svc
    .from("recruits")
    .select("id, status, updated_at, recruiter_agent_id")
    .eq("brokerage_id", brokerageId)
    .in("status", ["prospect", "contacted", "interviewing", "offer_extended"])
    .limit(opts?.limit ?? 200)

  for (const row of (rows ?? []) as Array<{ id: string; status: string | null; updated_at: string | null; recruiter_agent_id: string | null }>) {
    result.scanned++
    if (classifyStaleRecruit({ status: row.status, updatedAt: row.updated_at, now }) !== "escalate") continue

    // Idempotent: one open stale alert per recruit.
    const { data: prior } = await svc
      .from("notifications")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .eq("type", "recruit_gone_cold")
      .eq("entity_id", row.id)
      .eq("is_read", false)
      .limit(1)
    if (prior && prior.length > 0) continue

    // resolveResponsibleAgentUserId handles entity_type 'recruit' → recruits.recruiter_agent_id → user.
    const { resolveResponsibleAgentUserId } = await import("@/lib/intelligence/mobile-approval-queue")
    const agentUserId = await resolveResponsibleAgentUserId(svc, {
      recipient_contact_id: null,
      entity_type: "recruit",
      entity_id: row.id,
    })
    if (!agentUserId) continue

    const stage = (row.status ?? "pipeline").toString().replace(/_/g, " ")
    const sla = slaDaysForStage(row.status)
    await sentinelWrite(svc, svc.from("notifications").insert({
      user_id: agentUserId,
      brokerage_id: brokerageId,
      type: "recruit_gone_cold",
      title: "🧊 A recruit is going cold",
      body: `A candidate in "${stage}" hasn't moved in over ${sla ?? "the expected"} days. Reach out before they lose interest${(row.status ?? "").toLowerCase() === "offer_extended" ? " — there's an offer on the table" : ""}.`,
      entity_type: "recruit",
      entity_id: row.id,
      priority: (row.status ?? "").toLowerCase() === "offer_extended" ? "high" : "medium",
      is_read: false,
    }), { table: "notifications", flow: "stale_recruit_reaper_notify", brokerageId: brokerageId, reason: "in-app notification — a lost row is a missed bell, never the business write it follows" })
    result.escalated++
  }

  // WAVE 159 (159I): the retention job rides this same Recruiting Manager call — one cron, one reaper entry.
  result.retention = await eraseExpiredRecruits(brokerageId, svc, { now, limit: opts?.limit })
  result.reaped = result.retention.erased
  return result
}

// ─── WAVE 159 (lane 159I) — THE RECRUIT RETENTION JOB ─────────────────────────────────────────────────────────────────────────
// 159L cross-lane: "add a recruit data-retention/deletion job (RECRUIT_STAGE_SLA_DAYS only escalates today)". It rides the same
// Recruiting Manager reaper call (lib/intelligence/reaper-net.ts recruit_gone_cold → reapStaleRecruits), so it needs no new cron.
// The period is the brokerage's setting (stale-recruit-policy.ts recruitRetentionMonths); unset → HELD, nothing erased, said so.
// ERASE, not DELETE: the recruit's personal details are cleared on the row and the scraped source rows that hold them are deleted;
// the anonymous row stays so recruiting cost and ROI counts (recruiting_costs / recruiting_analytics reference it) do not change.
// A joined or provisioned person is never touched — their record is their agent file. Every write is counted (§3).

export interface RecruitRetentionResult {
  state: "held_no_period" | "ran" | "unreadable"
  retentionMonths: number | null
  scanned: number
  erased: number
  failures: string[]
}

/** The personal details a recruit row carries (scripts/schema-snapshot.ts recruits). All nullable (the business-card door writes nulls). */
export const RECRUIT_PERSONAL_FIELDS = ["first_name", "last_name", "email", "phone", "notes", "current_brokerage", "annual_volume", "years_experience", "license_state", "referral_source"] as const

export async function eraseExpiredRecruits(
  brokerageId: string,
  client?: Svc,
  opts?: { now?: Date; limit?: number },
): Promise<RecruitRetentionResult> {
  const svc = client ?? createServiceClient()
  const now = opts?.now ?? new Date()
  const out: RecruitRetentionResult = { state: "held_no_period", retentionMonths: null, scanned: 0, erased: 0, failures: [] }

  const { data: settingsRow, error: settingsErr } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
  if (settingsErr) return { ...out, state: "unreadable", failures: [`brokerage settings could not be read: ${settingsErr.message}`] }
  const months = recruitRetentionMonths(((settingsRow as { settings?: Record<string, unknown> | null } | null)?.settings) ?? null)
  if (months === null) return out
  out.retentionMonths = months
  out.state = "ran"

  const { data: rows, error } = await svc
    .from("recruits")
    .select("id, status, provisioned, last_contact_date, updated_at, first_name, last_name, email, phone")
    .eq("brokerage_id", brokerageId)
    .in("status", ["prospect", "contacted", "interviewing", "offer_extended", "declined"])
    .limit(opts?.limit ?? 200)
  if (error) return { ...out, state: "unreadable", failures: [`recruits could not be read: ${error.message}`] }

  type Row = { id: string; status: string | null; provisioned: boolean | null; last_contact_date: string | null; updated_at: string | null; first_name: string | null; last_name: string | null; email: string | null; phone: string | null }
  for (const row of (rows ?? []) as Row[]) {
    out.scanned++
    if (!row.first_name && !row.last_name && !row.email && !row.phone) continue // already erased
    const verdict = classifyRecruitRetention({ status: row.status, provisioned: row.provisioned, lastContactDate: row.last_contact_date, updatedAt: row.updated_at, retentionMonths: months, now })
    if (verdict !== "erase") continue

    // The scraped source rows first (they repeat the same person), then the card scan's extracted text, then the row itself.
    const { error: rawErr } = await svc.from("raw_recruit_prospects").delete().eq("brokerage_id", brokerageId).eq("recruit_id", row.id).select("id")
    if (rawErr) { out.failures.push(`${row.id}: scraped source rows not deleted (${rawErr.message}) — the record was left as it was`); continue }
    const { error: cardErr } = await svc.from("business_card_scans").update({ extracted_data: {}, subject_notes: null }).eq("brokerage_id", brokerageId).eq("recruit_id", row.id).select("id")
    if (cardErr) { out.failures.push(`${row.id}: business card text not cleared (${cardErr.message}) — the record was left as it was`); continue }
    const cleared = Object.fromEntries(RECRUIT_PERSONAL_FIELDS.map((f) => [f, null]))
    const { data: erased, error: eraseErr } = await svc.from("recruits").update({ ...cleared, updated_at: now.toISOString() })
      .eq("id", row.id).eq("brokerage_id", brokerageId).neq("status", "joined").or("provisioned.is.null,provisioned.eq.false").select("id")
    if (eraseErr) { out.failures.push(`${row.id}: not erased (${eraseErr.message})`); continue }
    if ((erased ?? []).length === 0) { out.failures.push(`${row.id}: the erase matched no row (it may have joined in the meantime)`); continue }
    out.erased++
  }
  return out
}
