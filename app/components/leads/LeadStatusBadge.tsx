"use client"

interface LeadStatusBadgeProps {
  lead: {
    agent_id?: string | null
    lifecycle_state?: string | null
    reengagement_status?: string | null
    lead_stage?: string | null
    is_active?: boolean
  }
}

interface StatusConfig {
  label: string
  color: string
}

const UNASSIGNED: StatusConfig = { label: "Unassigned", color: "bg-amber-100 text-amber-800 border border-amber-200" }

/** What is happening to the lead — the AI-ISA, re-engagement, or its stage — or null when nothing beyond its stage is. */
function activityConfig(lead: LeadStatusBadgeProps["lead"]): StatusConfig | null {
  if (lead.reengagement_status === "active") {
    return { label: "AI-ISA Active", color: "bg-purple-100 text-purple-800 border border-purple-200" }
  }
  if (lead.reengagement_status === "completed") {
    return { label: "Recovered", color: "bg-green-100 text-green-800 border border-green-200" }
  }
  if (lead.reengagement_status === "paused") {
    return { label: "AI-ISA Paused", color: "bg-amber-50 text-amber-800 border border-amber-200" }
  }
  if (lead.lifecycle_state === "isa_qualifying") {
    return { label: "ISA Qualifying", color: "bg-blue-100 text-blue-800 border border-blue-200" }
  }
  if (lead.lead_stage === "stale") {
    return { label: "Stale", color: "bg-amber-100 text-amber-700 border border-amber-200" }
  }
  if (lead.lead_stage === "qualified") {
    return { label: "Qualified", color: "bg-green-100 text-green-800 border border-green-200" }
  }
  if (lead.lead_stage === "claimed" && lead.agent_id) {
    return { label: "Claimed", color: "bg-indigo-100 text-indigo-800 border border-indigo-200" }
  }
  return null
}

/**
 * The chips a lead row shows, in order. WAVE 159 · ROUND QZ · LANE FQ4 — an UNASSIGNED lead says "Unassigned" FIRST, whatever
 * else is true of it. The chip used to pick ONE label and put "AI-ISA Active", "ISA Qualifying" or "Stale" ahead of
 * "Unassigned", so a desk whose tile counted 24 unassigned leads showed "Unassigned" on 4 of its 10 rows. The tile counts
 * `agent_id IS NULL` (app/leads/lead-desk-view.tsx readLeadDeskStats); every such row now carries that word, plus a second
 * chip for what the AI-ISA or the pipeline is doing with it. An assigned lead keeps its one chip.
 * @proofSeam scripts/wave159-fq4-guard.ts drives this pure chip rule; LeadStatusBadge below renders what it returns.
 */
export function leadStatusChips(lead: LeadStatusBadgeProps["lead"]): StatusConfig[] {
  if (!lead.is_active) {
    return [{ label: "Converted", color: "bg-gray-100 text-gray-600 border border-gray-200" }]
  }
  const activity = activityConfig(lead)
  if (!lead.agent_id) return activity ? [UNASSIGNED, activity] : [UNASSIGNED]
  if (activity) return [activity]
  const rawStage = lead.lead_stage || "New"
  const label = rawStage.charAt(0).toUpperCase() + rawStage.slice(1)
  return [{ label, color: "bg-slate-100 text-slate-700 border border-slate-200" }]
}

export function LeadStatusBadge({ lead }: LeadStatusBadgeProps) {
  const chips = leadStatusChips(lead)
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {chips.map((config) => (
        <span
          key={config.label}
          className={`inline-block max-w-full truncate text-xs px-2 py-0.5 rounded-full font-medium ${config.color}`}
        >
          {config.label}
        </span>
      ))}
    </span>
  )
}
