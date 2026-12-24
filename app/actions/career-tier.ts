"use server"

import { createServiceClient } from "@/lib/supabase/service"
import { resolveTenantAdmin } from "@/lib/auth/resolve-user-role"
import { requireCaller } from "@/lib/auth/require-caller"
import { displayedCareerTier, gatherTierStats, tierProgress, TIER_GATES, TIER_ORDER, type CareerTier, type TierProgress } from "@/lib/recruiting/career-tier"

export interface AgentCareerProgress {
  current: CareerTier
  currentLabel: string
  /** The shown tier is earned by the stats but the weekly evaluation has not written it to the record yet. */
  earnedNotRecorded: boolean
  ladder: Array<{ tier: CareerTier; label: string; reached: boolean; requiresApproval: boolean }>
  progress: TierProgress
  nextLabel: string | null
  nextRequiresApproval: boolean
}

// TOMBSTONE: local requireCaller merged onto lib/auth/require-caller.ts:159
// requireCaller (imported above) — §1/§6 SAME BODY census round 3, 2026-09-09.
// `userType` is now `string | null` (was `String(u.user_type ?? "")`); every
// downstream reader here (resolveTenantAdmin) already accepts null.

/**
 * Load an agent's career tier + progress (real production/tenure/team stats). Read-only.
 *
 * GATED ON THE SESSION (§4). This ran on the SERVICE client with `agentId` straight from
 * the parameter and no auth at all — any caller could read any agent's production and
 * tenure stats across every tenant. `agentId` is kept (the card passes the agent's own
 * id; an admin may look at a teammate) but it is now AUTHORISED, not trusted:
 *
 *   · the agent is the caller's OWN agent row (`agents.user_id` = session user — the
 *     agents.id / users.id spaces are disjoint, §3, so the cross is via user_id), OR
 *   · the agent is in the caller's brokerage AND the caller administers that tenant
 *     (resolveTenantAdmin — the ONE roster, isAdminOrBroker's user_type half plus the
 *     role-grant half, tenant-pinned).
 *
 * Anything that cannot be verified refuses (null). The agent row is read BEFORE the
 * verdict only to learn whose it is; no stat is computed until the gate answers.
 */
export async function getAgentCareerProgress(agentId: string): Promise<AgentCareerProgress | null> {
  if (!agentId) return null
  const caller = await requireCaller()
  if (!caller.ok) return null

  const svc = createServiceClient()
  const { data: agent, error } = await svc
    .from("agents")
    .select("id, created_at, team_id, career_tier, brokerage_id, user_id")
    .eq("id", agentId)
    .maybeSingle()
  if (error) {
    console.error("[career-tier] agent read refused:", error.message)
    return null
  }
  if (!agent) return null
  const a = agent as any

  const isOwn = a.user_id === caller.userId
  if (!isOwn) {
    if (a.brokerage_id !== caller.brokerageId) return null
    const admin = await resolveTenantAdmin(caller.supabase, caller.userId, {
      user_type: caller.userType,
      brokerage_id: caller.brokerageId,
    })
    if (!admin.ok || !admin.isTenantAdmin) return null
    // WAVE 159 (lane 159A4): the roster is a role, not a reach — another agent's production and tenure are read only when the
    // agent sits in the caller's list scope (lib/auth/agent-work-oversight.ts: the owner's tenant, an office broker's office,
    // a team lead's team; compliance reads tenant-wide). Unreadable → null, before any stat is computed.
    const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
    const listed = await resolveAgentWorkListScope(svc, { userId: caller.userId, brokerageId: caller.brokerageId, userType: caller.userType })
    if (!listed.ok || !agentWorkInListScope(listed.scope, { agentId: a.id })) return null
  }

  const stats = await gatherTierStats(svc, a, new Date())
  // The SHOWN tier is the stored one or the one the stats already earn, whichever is higher (wave 159, lane FB): the
  // weekly evaluation writes the column, and until it runs "Rookie · Next: Associate 100%" told the agent the opposite
  // of the truth. Progress is measured from the shown tier, so an earned step never reads as 100% still to go.
  const shown = displayedCareerTier(a.career_tier, stats)
  const current = shown.tier
  const progress = tierProgress(current, stats)
  return {
    current,
    currentLabel: TIER_GATES[current].label,
    earnedNotRecorded: shown.earnedNotRecorded,
    ladder: TIER_ORDER.map((t) => ({ tier: t, label: TIER_GATES[t].label, reached: TIER_ORDER.indexOf(t) <= TIER_ORDER.indexOf(current), requiresApproval: TIER_GATES[t].requiresApproval })),
    progress,
    nextLabel: progress.nextTier ? TIER_GATES[progress.nextTier].label : null,
    nextRequiresApproval: progress.nextTier ? TIER_GATES[progress.nextTier].requiresApproval : false,
  }
}
