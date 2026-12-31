// lib/intelligence/steer-my-day-runner.ts
//
// Loader for STEER MY DAY — fuses the agent's lead-warmth + lifetime-health work lists and the
// dry-run cockpit into one digest across the WHOLE funnel, scoped to the agent's OWN leads/contacts
// (never broker oversight). Best-effort; never throws.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { getHealthPrioritizedContacts } from "./health-prioritizer-runner"
import { getPlannedDay } from "./dry-run-cockpit-runner"
import { assembleSteerMyDay, type SteerMyDay } from "./steer-my-day"
import { LEAD_REJECTED_STATUS } from "@/app/types/lead-management"
import { scoreLeadWarmth, type LeadWarmth } from "./lead-warmth"
import { NOT_CONVERTED_FILTER } from "@/lib/lead-pipeline/lead-lifecycle"

// TOMBSTONE: lib/intelligence/lead-warmth-runner.ts merged here (its one importer); this file is the survivor.
// lib/intelligence/lead-warmth-runner.ts
//
// Live side of LEAD WARMTH — score and rank the brokerage's (or AI-ISA's) leads coldest-first, so
// the team works the lead about to go cold before it dies. Read-only; never throws.

const DAY = 86_400_000

export interface RankedLead extends LeadWarmth { leadId: string }

export async function getWarmthPrioritizedLeads(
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
