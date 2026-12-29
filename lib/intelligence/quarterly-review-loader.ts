/**
 * lib/intelligence/quarterly-review-loader.ts
 *
 * THE ONE QBR LOADER — every trailing-90d count the Quarterly Business
 * Review + adoption pulse stand on, shared by the dashboard action AND
 * the spoken quarterly_review verb (keep-one rule: two front-ends, one
 * loader, no drift). Callers gate access (tier-parity principal);
 * this only loads + composes.
 */

import type { SupabaseClient } from "@supabase/supabase-js"
import { composeQuarterlyReview, type QuarterlyReview } from "@/lib/intelligence/quarterly-review"
import { rankNeedsHelp, type PulseEntry } from "@/lib/intelligence/adoption-pulse"
import { decideExpansionSuggestion } from "@/lib/platform/expansion-advisor"

type Svc = SupabaseClient<any, any, any>

export async function loadQuarterlyReview(svc: Svc, brokerageId: string): Promise<{ review: QuarterlyReview; pulse: PulseEntry[] }> {
  const now = new Date()
  const since = new Date(now.getTime() - 90 * 86_400_000)
  const sinceIso = since.toISOString()

  const [
    { data: brk },
    { data: closedTx },
    { count: activeDeals },
    { count: newContacts },
    { count: approvals },
    { count: autoActs },
    { count: conflicts },
    { count: gifts },
    { count: briefingsOpened },
    { data: social },
    { data: agentRows },
  ] = await Promise.all([
    svc.from("brokerages").select("plan_tier").eq("id", brokerageId).maybeSingle(),
    svc.from("transactions").select("purchase_price").eq("brokerage_id", brokerageId).eq("status", "closed").gte("close_date", sinceIso.slice(0, 10)),
    svc.from("transactions").select("id", { count: "exact", head: true }).eq("brokerage_id", brokerageId).not("status", "in", '("closed","cancelled")'),
    svc.from("contacts").select("id", { count: "exact", head: true }).eq("brokerage_id", brokerageId).gte("created_at", sinceIso),
    svc.from("agent_client_messages").select("id", { count: "exact", head: true }).eq("brokerage_id", brokerageId).not("approved_at", "is", null).gte("created_at", sinceIso),
    svc.from("policy_decisions").select("id", { count: "exact", head: true }).eq("brokerage_id", brokerageId).ilike("recommended_action", "auto_%").gte("created_at", sinceIso),
    svc.from("policy_decisions").select("id", { count: "exact", head: true }).eq("brokerage_id", brokerageId).eq("target_type", "transaction_deadline").eq("decision", "amber").gte("created_at", sinceIso),
    svc.from("client_gifts").select("id", { count: "exact", head: true }).eq("brokerage_id", brokerageId).gte("created_at", sinceIso),
    svc.from("ai_daily_briefings").select("id", { count: "exact", head: true }).eq("brokerage_id", brokerageId).not("opened_at", "is", null).gte("briefing_date", sinceIso.slice(0, 10)),
    svc.from("social_media_accounts").select("id").eq("brokerage_id", brokerageId).eq("is_active", true).limit(1).maybeSingle(),
    svc.from("agents").select("id, user_id, is_active").eq("brokerage_id", brokerageId).eq("is_active", true).limit(50),
  ])

  const agents = (agentRows ?? []) as Array<{ id: string; user_id: string | null }>
  const { data: grants } = await svc.from("managed_agents")
    .select("config").eq("brokerage_id", brokerageId).not("config", "is", null).limit(20)
  let grantsHeld = 0
  for (const g of ((grants ?? []) as Array<{ config: any }>)) {
    grantsHeld += Object.keys(g.config?.doc_kernel_grants ?? {}).length + Object.keys(g.config?.marketing_grants ?? {}).length
  }

  const unusedRails: string[] = []
  if (!social) unusedRails.push("Social publishing isn't connected — the cadence engine is idle.")
  const closedRows = (closedTx ?? []) as Array<{ purchase_price: number | null }>
  // Only a quarter WITH closings has closings queued for a gift (wave 159 round QZ, lane FR-A — the review, empty tenant: "No
  // closings this quarter yet" beside "the Gift Studio has your recent closings queued").
  if ((gifts ?? 0) === 0) {
    unusedRails.push(closedRows.length > 0
      ? `No gifts ordered — the Gift Studio has your ${closedRows.length === 1 ? "recent closing" : `${closedRows.length} recent closings`} queued.`
      : "No closings yet — closing gifts start after your first closing.")
  }
  const { count: locationCount } = await svc.from("locations")
    .select("id", { count: "exact", head: true }).eq("brokerage_id", brokerageId)
  const expansion = decideExpansionSuggestion({
    planTier: (brk as any)?.plan_tier ?? null,
    activeAgents: agents.length,
    locations: locationCount ?? 0,
  })

  // TRUST INCIDENTS (forgotten-items #47) — the moments automation needed a
  // human recovery or an override, READ from ledgers other rails already
  // write: failed sends, shaky flags, major walkthroughs, automation errors.
  let trustIncidents = 0
  try {
    const [{ count: sendFails }, { count: shakyFlags }, { count: majorWt }, { count: autoErrs }] = await Promise.all([
      svc.from("agent_client_messages").select("id", { count: "exact", head: true }).eq("brokerage_id", brokerageId).not("send_error", "is", null).gte("created_at", sinceIso),
      svc.from("lifecycle_events").select("id", { count: "exact", head: true }).eq("brokerage_id", brokerageId).eq("event_type", "deal_marked_shaky").gte("created_at", sinceIso),
      svc.from("lifecycle_events").select("id", { count: "exact", head: true }).eq("brokerage_id", brokerageId).eq("event_type", "walkthrough_outcome").eq("metadata->>outcome", "major_issues").gte("created_at", sinceIso),
      svc.from("automation_errors").select("id", { count: "exact", head: true }).eq("brokerage_id", brokerageId).gte("created_at", sinceIso),
    ])
    trustIncidents = (sendFails ?? 0) + (shakyFlags ?? 0) + (majorWt ?? 0) + (autoErrs ?? 0)
  } catch { /* incident read is best-effort — the QBR stands without it */ }

  // DEAL VELOCITY — the decision→execution stat (honest-null on thin samples).
  let velocityLine: string | null = null
  try {
    const { loadDecisionVelocity, composeVelocityLine } = await import("@/lib/intelligence/decision-velocity")
    velocityLine = composeVelocityLine(await loadDecisionVelocity(svc, brokerageId, now))
  } catch { /* the QBR stands without it */ }

  // AI-SOURCED VALUE — the provenance rollup ("the AI pipeline sourced N
  // relationships that closed M deals worth $X GCI this quarter"). Same
  // ledgers as the per-contact Lifetime Value Receipt, folded brokerage-wide.
  let aiSourcedLine: string | null = null
  try {
    const { loadBrokerageProvenanceRollup, composeAgentValueRollup } = await import("@/lib/contacts/provenance-receipt")
    aiSourcedLine = composeAgentValueRollup(
      await loadBrokerageProvenanceRollup(svc, brokerageId, sinceIso), "this quarter")
  } catch { /* the QBR stands without it */ }

  // TEAMWORK (round 35) — the cross-referral + deliberation ledgers rolled up
  // (referrals crossed, pickup speed, deliberations argued, dissents recorded).
  // Empty on a quarter with no cross-management → the section is omitted.
  let teamworkLines: string[] = []
  try {
    const { loadTeamworkMetrics, composeTeamworkLines } = await import("@/lib/managers/teamwork-metrics")
    teamworkLines = composeTeamworkLines(await loadTeamworkMetrics(brokerageId, { days: 90, now }, svc as Parameters<typeof loadTeamworkMetrics>[2]))
  } catch { /* the QBR stands without it */ }

  // PREDICTION-ACCURACY TRUST CHIP (round 35) — the measured "the system grades
  // itself" line; null until a rail crosses its honest threshold (the composer
  // omits it — same idiom as velocityLine/aiSourcedLine).
  let accuracyTrustLine: string | null = null
  try {
    const { loadPredictionTrustChip } = await import("@/lib/analytics/prediction-accuracy")
    accuracyTrustLine = (await loadPredictionTrustChip(svc, brokerageId))?.line ?? null
  } catch { /* the QBR stands without it */ }

  const review = composeQuarterlyReview({
    windowLabel: `${since.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${now.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`,
    planTier: (brk as any)?.plan_tier ?? null,
    closedDeals: closedRows.length,
    closedVolume: closedRows.reduce((s, t) => s + (t.purchase_price ?? 0), 0),
    activeDeals: activeDeals ?? 0,
    newContacts: newContacts ?? 0,
    approvals: approvals ?? 0,
    autonomousActs: autoActs ?? 0,
    grantsHeld,
    conflictsCaught: conflicts ?? 0,
    giftsOrdered: gifts ?? 0,
    briefingsOpened: briefingsOpened ?? 0,
    unusedRails,
    trustIncidents,
    expansion,
    // item-2 wiring — and a keep-one catch: velocityLine was computed above but
    // never passed in, so the deal-velocity stat silently never reached a QBR.
    velocityLine,
    aiSourcedLine,
    accuracyTrustLine,
    teamworkLines,
  })

  // ADOPTION PULSE — who needs a hand (per-agent, capped, thresholded). Multi-agent accounts only.
  let pulse: PulseEntry[] = []
  if (agents.length > 1) {
    const r = await loadAdoptionPulse(svc, agents, now)
    pulse = r.ok ? r.pulse : []
  }

  return { review, pulse }
}

/**
 * THE ADOPTION PULSE for a given set of agents — who needs a hand this week, and why (overdue tasks, contacts untouched 30+
 * days, no logged activity in 14 days, the morning briefing unread). Extracted from loadQuarterlyReview (wave 159 round QZ,
 * lane FR-A) so the Command Center can ask it for a TEAM's or an OFFICE's own agents (the review: a team lead's board showed
 * nothing about the team's agents while the owner's quarterly review named two of them). One loader, two front-ends: the QBR
 * passes every active agent of the tenant; the Command Center passes the agents of the viewer's own list scope. The caller
 * picks the agents (from the SESSION's scope); this only reads and ranks. A refused read is { ok: false } — never "no one".
 */
export async function loadAdoptionPulse(
  svc: Svc,
  agents: ReadonlyArray<{ id: string; user_id: string | null }>,
  now: Date = new Date(),
): Promise<{ ok: true; pulse: PulseEntry[] } | { ok: false; error: string }> {
  if (agents.length === 0) return { ok: true, pulse: [] }
  const since14 = new Date(now.getTime() - 14 * 86_400_000).toISOString()
  const since30 = new Date(now.getTime() - 30 * 86_400_000).toISOString()
  try {
    const agentIds = agents.map((a) => a.id)
    const userIds = agents.map((a) => a.user_id).filter(Boolean) as string[]
    const [overdue, stale, acts, briefs, names] = await Promise.all([
      svc.from("tasks").select("assigned_to_agent_id").in("assigned_to_agent_id", agentIds).neq("status", "completed").lt("due_date", now.toISOString()).limit(1000),
      svc.from("contacts").select("agent_id").in("agent_id", agentIds).lt("last_contacted_at", since30).limit(1000),
      svc.from("activities").select("agent_id").in("agent_id", agentIds).gte("created_at", since14).limit(1000),
      svc.from("ai_daily_briefings").select("user_id").in("user_id", userIds).not("opened_at", "is", null).gte("briefing_date", since14.slice(0, 10)).limit(500),
      svc.from("users").select("id, first_name, last_name").in("id", userIds),
    ])
    const refused = [overdue, stale, acts, briefs, names].find((r) => r.error)
    if (refused?.error) return { ok: false, error: refused.error.message }
    const countBy = (rows: any[] | null, key: string) => {
      const m = new Map<string, number>()
      for (const r of (rows ?? [])) { const k = r[key]; if (k) m.set(k, (m.get(k) ?? 0) + 1) }
      return m
    }
    const overdueBy = countBy(overdue.data, "assigned_to_agent_id")
    const staleBy = countBy(stale.data, "agent_id")
    const actsBy = countBy(acts.data, "agent_id")
    const briefedUsers = new Set(((briefs.data ?? []) as any[]).map((b) => b.user_id))
    const nameByUser = new Map(((names.data ?? []) as any[]).map((u) => [u.id, [u.first_name, u.last_name].filter(Boolean).join(" ") || "Agent"]))
    return {
      ok: true,
      pulse: rankNeedsHelp(agents.map((a) => ({
        agentId: a.id,
        name: (a.user_id && nameByUser.get(a.user_id)) || "Agent",
        overdueTasks: overdueBy.get(a.id) ?? 0,
        staleContacts: staleBy.get(a.id) ?? 0,
        activities14d: actsBy.get(a.id) ?? 0,
        briefingOpened14d: a.user_id ? briefedUsers.has(a.user_id) : true,
      }))),
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}
