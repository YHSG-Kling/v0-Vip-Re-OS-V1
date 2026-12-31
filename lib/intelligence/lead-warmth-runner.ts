// lib/intelligence/lead-warmth-runner.ts
//
// Live side of LEAD WARMTH — score and rank the brokerage's (or AI-ISA's) leads coldest-first, so
// the team works the lead about to go cold before it dies. Read-only; never throws.

import "server-only"
import { LEAD_REJECTED_STATUS } from "@/app/types/lead-management"
import { createServiceClient } from "@/lib/supabase/service"
import { NOT_CONVERTED_FILTER } from "@/lib/lead-pipeline/lead-lifecycle"
import { bandForScore, healthPriority, type HealthBand } from "./relationship-health"
import { clamp as mathClamp } from "@/lib/format/math"

// TOMBSTONE: lib/intelligence/lead-warmth.ts merged here (its one importer); this file is the survivor.
// lib/intelligence/lead-warmth.ts
//
// LEAD WARMTH (pure) — the leads-side counterpart to relationship health. A lead isn't a lifetime
// relationship yet, so the "never replied" penalty that defines a slipping CLIENT would tank every
// lead; warmth is instead about how actively we're working them and how well we know them: touch
// cadence (are we nurturing or letting them go cold?), enrichment freshness (do we even know who
// they are?), the AI ISA's temperature read, and any inbound spark (rare, so it counts double).
// Reuses the health band/priority so leads and contacts reprioritize on one scale. Pure (no I/O).

interface LeadWarmthInput {
  daysSinceLastTouch: number | null
  enrichmentAgeDays: number | null
  /** AI ISA temperature read: "hot" | "warm" | "cold" | null. */
  leadTemperature: string | null
  /** the lead has ever replied/engaged inbound (rare for a lead → strong positive signal). */
  hasReplied?: boolean
}

interface LeadWarmth {
  score: number
  band: HealthBand
  priority: number
  drivers: string[]
}

// TOMBSTONE (§1.1, 2026-09-08): the clamp arithmetic lived here; survivor
// lib/format/math.ts:clamp (0–100 defaults kept as a thin wrapper, same as
// relationship-health.ts and lib/agent-action-queue/composer.ts's copies).
function clamp(n: number, lo = 0, hi = 100): number { return mathClamp(n, lo, hi) }

/** Score a lead's warmth (0–100) on the shared band scale. Pure. */
export function scoreLeadWarmth(input: LeadWarmthInput): LeadWarmth {
  let score = 100
  const drivers: string[] = []

  // Touch cadence — are we actively working this lead? Scales with neglect (deep neglect → at-risk).
  if (input.daysSinceLastTouch === null) { score -= 8; drivers.push("never worked") }
  else {
    const pen = Math.min(35, Math.floor(input.daysSinceLastTouch / 7) * 4)
    if (pen > 0) { score -= pen; if (pen > 10) drivers.push(`untouched ${input.daysSinceLastTouch}d`) }
  }

  // Enrichment freshness — do we know who they are?
  if (input.enrichmentAgeDays === null) { score -= 12; drivers.push("not enriched") }
  else if (input.enrichmentAgeDays > 180) { score -= 6; drivers.push("enrichment stale") }

  // AI ISA temperature read.
  const temp = (input.leadTemperature ?? "").toLowerCase()
  if (temp === "hot") { /* no penalty — keep them hot */ }
  else if (temp === "warm") score -= 6
  else { score -= 16; if (temp !== "cold") drivers.push("no temperature read") }

  // Inbound spark — rare for a lead, so it's a strong signal of a live one.
  if (input.hasReplied) { score += 12; drivers.push("has engaged inbound") }

  const final = clamp(Math.round(score))
  return { score: final, band: bandForScore(final), priority: healthPriority(bandForScore(final)), drivers }
}


type Svc = ReturnType<typeof createServiceClient>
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
