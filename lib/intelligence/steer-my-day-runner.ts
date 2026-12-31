// lib/intelligence/steer-my-day-runner.ts
//
// Loader for STEER MY DAY — fuses the agent's lead-warmth + lifetime-health work lists and the
// dry-run cockpit into one digest across the WHOLE funnel, scoped to the agent's OWN leads/contacts
// (never broker oversight). Best-effort; never throws.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { getHealthPrioritizedContacts } from "./health-prioritizer-runner"
import { assembleSteerMyDay, type SteerMyDay } from "./steer-my-day"
import { LEAD_REJECTED_STATUS } from "@/app/types/lead-management"
import { scoreLeadWarmth, type LeadWarmth } from "./lead-warmth"
import { NOT_CONVERTED_FILTER } from "@/lib/lead-pipeline/lead-lifecycle"
import { assemblePlannedDay, type PlannedTouchInput, type PlannedDaySummary } from "./dry-run-cockpit"
import { touchpointManagerForChannel } from "@/lib/campaign-sequences/touchpoint-bridge"
import { pickStepVariant } from "@/lib/campaign-sequences/ab-variant"
import { CONTACT_CONSENT_COLUMNS, CONTACT_PREFERENCE_COLUMN } from "@/lib/compliance/contact-channel-gate"

// TOMBSTONE: lib/intelligence/dry-run-cockpit-runner.ts merged here (its one importer); this file is the survivor.
// lib/intelligence/dry-run-cockpit-runner.ts
//
// Loader for DRY-RUN TOMORROW — assembles the planned touches a broker can preview before they fire:
// active enrollments whose next step is due within the window, resolved to a channel + the contact's
// real consent state, then run through the same gates the executor uses. Best-effort; never throws.

async function getPlannedDay(svc: Svc, brokerageId: string, untilHours = 24, limit = 100): Promise<PlannedDaySummary> {
  const cutoff = new Date(Date.now() + untilHours * 3_600_000).toISOString()
  const { data: enrollments } = await svc
    .from("sequence_enrollments")
    .select("id, sequence_id, contact_id, current_step, next_step_at, ab_variant")
    .eq("brokerage_id", brokerageId)
    .eq("status", "active")
    .not("contact_id", "is", null)
    .lte("next_step_at", cutoff)
    .order("next_step_at", { ascending: true })
    .limit(limit)

  const touches: PlannedTouchInput[] = []
  for (const e of (enrollments ?? []) as any[]) {
    const { data: stepRows } = await svc
      .from("campaign_sequence_steps")
      .select("channel, ab_variant")
      .eq("sequence_id", e.sequence_id)
      .eq("step_number", (e.current_step ?? 0) + 1)
      .eq("is_active", true)
    const step = pickStepVariant(stepRows as any[], e.ab_variant)
    if (!step?.channel) continue

    const { data: seq } = await svc.from("campaign_sequences").select("name").eq("id", e.sequence_id).maybeSingle()
    // Wave 159 (159E1 follow-up 3): the contact is read IN THIS TENANT (the caller's session brokerage, app/actions/steer-my-day.ts)
    // and a refused or empty read is "consent not loaded" — never "held by the gates".
    const { data: c, error: cErr } = await svc.from("contacts")
      .select(`first_name, last_name, ${CONTACT_PREFERENCE_COLUMN}, ${CONTACT_CONSENT_COLUMNS}`)
      .eq("id", e.contact_id).eq("brokerage_id", brokerageId).maybeSingle()
    const consent = { ...((c ?? {}) as Record<string, unknown>) } as PlannedTouchInput["consent"]
    // A text or voice-drop step previews the evidence-backed answer (the ONE reader the send gate enforces), never the flag alone.
    if (c && (step.channel === "sms" || step.channel === "voice_drop") && consent.tcpa_consent === true) {
      const { phoneConsentEvidenceFor } = await import("@/lib/kernel/compliance/require-contact-consent")
      consent.phone_consent_evidence = await phoneConsentEvidenceFor(svc as never, { brokerageId, contactId: e.contact_id, promotional: true })
    }

    touches.push({
      contactId: e.contact_id,
      contactName: c ? `${(c as any).first_name ?? ""} ${(c as any).last_name ?? ""}`.trim() || null : null,
      channel: step.channel,
      scheduledAt: e.next_step_at,
      sequenceName: (seq as any)?.name ?? null,
      manager: touchpointManagerForChannel(step.channel),
      consent,
      consentLoaded: !cErr && !!c,
    })
  }
  return assemblePlannedDay(touches)
}


// TOMBSTONE: lib/intelligence/lead-warmth-runner.ts merged here (its one importer); this file is the survivor.
// lib/intelligence/lead-warmth-runner.ts
//
// Live side of LEAD WARMTH — score and rank the brokerage's (or AI-ISA's) leads coldest-first, so
// the team works the lead about to go cold before it dies. Read-only; never throws.

const DAY = 86_400_000

interface RankedLead extends LeadWarmth { leadId: string }

async function getWarmthPrioritizedLeads(
  svc: Svc, brokerageId: string, opts?: { limit?: number; agentId?: string; now?: string },
): Promise<RankedLead[]> {
  const nowMs = new Date(opts?.now ?? new Date().toISOString()).getTime()
  let q = svc.from("leads")
    .select("id, last_contacted_at, last_enriched_at, lead_temperature")
    .eq("brokerage_id", brokerageId)
    .or(NOT_CONVERTED_FILTER)
    .not("status", "in", `("archived","inactive","dead","${LEAD_REJECTED_STATUS}")`) // a rejected lead is closed
    .limit(opts?.limit ?? 300)
  if (opts?.agentId) q = q.eq("agent_id", opts.agentId)
  const { data: leads } = await q

  const daysSince = (iso: string | null | undefined): number | null => {
    if (!iso) return null
    const t = new Date(iso).getTime()
    return Number.isFinite(t) ? Math.floor((nowMs - t) / DAY) : null
  }

  return ((leads ?? []) as any[])
    .map((l) => ({
      leadId: l.id as string,
      ...scoreLeadWarmth({
        daysSinceLastTouch: daysSince(l.last_contacted_at),
        enrichmentAgeDays: daysSince(l.last_enriched_at),
        leadTemperature: l.lead_temperature ?? null,
      }),
    }))
    .sort((a, b) => (b.priority - a.priority) || (a.score - b.score))
}


type Svc = ReturnType<typeof createServiceClient>

export async function getSteerMyDay(
  svc: Svc, brokerageId: string, opts?: { agentId?: string; topN?: number },
): Promise<SteerMyDay> {
  const [healthRanked, leadRanked, plannedDay] = await Promise.all([
    getHealthPrioritizedContacts(svc, brokerageId, { agentId: opts?.agentId, limit: 300 }),
    getWarmthPrioritizedLeads(svc, brokerageId, { agentId: opts?.agentId, limit: 300 }),
    getPlannedDay(svc, brokerageId, 24),
  ])
  return assembleSteerMyDay({ healthRanked, leadRanked, plannedDay, topN: opts?.topN })
}
