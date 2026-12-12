"use server"

/**
 * Brokerage Intelligence Mesh — admin actions.
 *
 *   - getBrokerageInsights({ brokerageId })      — open insights for triage
 *   - adoptInsightAction({ insightId, agentIds }) — apply playbook to N agents
 *   - dismissInsightAction({ insightId, reason }) — broker dismisses pattern
 *   - rescanBrokerageIntelligenceAction({ brokerageId }) — admin on-demand
 *
 * The "adopt" path is the killer move. It translates each insight's
 * playbook_actions array into concrete writes against the live data layer:
 *
 *   - enable_ai_isa_on_new_leads / on_existing_leads → flip
 *     contacts.ai_isa_enabled per agent
 *   - first_touch_target_minutes → record on a per-agent setting (uses
 *     contacts.metadata via a brokerage-level setting in the future;
 *     for now the adoption is logged for analytics + the broker still
 *     gets visible "I told them" attribution)
 *   - enroll_in_drip_within_24h → no-op write today (sequence triggers
 *     are agent-driven via the Workflow Builder); we record the adoption
 *     and surface it to the agent's daily briefing.
 *   - set_sphere_cadence_days / enable_npv_due_alerts → recorded as
 *     adoption preferences in pattern_adoptions; the NPV-due alert is
 *     opt-in by checking pattern_adoptions when surfacing.
 *
 * Each adoption logs to pattern_adoptions for audit + future "actual lift
 * after adoption" follow-up scoring.
 */

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveAgentIdInBrokerage } from "@/lib/kernel/agent-identity"
import { isValidUUID } from "@/lib/validations"
import { revalidatePath } from "next/cache"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"

// ─── Types ────────────────────────────────────────────────────────────────

export interface BrokerageInsight {
  id:                    string
  patternKey:            string
  headline:              string
  metricLabel:           string
  topQuartileValue:      number | null
  medianValue:           number | null
  bottomQuartileValue:   number | null
  outcomeLabel:          string | null
  topQuartileOutcome:    number | null
  medianOutcome:         number | null
  bottomQuartileOutcome: number | null
  liftPct:               number
  sampleSize:            number
  supportingAgentCount:  number
  playbook:              string | null
  playbookActions:       Array<{ type: string; [k: string]: unknown }>
  severity:              "low" | "medium" | "high" | "critical"
  status:                "open" | "dismissed" | "superseded" | "expired"
  computedAt:            string
  /**
   * WHICH MINING RUN PRODUCED THIS INSIGHT.
   *
   * app/api/cron/brokerage-intelligence-mine/route.ts:104 stamps one uuid across every
   * insight a single run writes, and nothing read it. Insights are SUPERSEDED per
   * pattern_key (route.ts:93-98), not per run, so an open board legitimately mixes
   * patterns from several runs — and a pattern that stopped being mined (its miner
   * errored, or the pattern no longer clears its sample threshold) keeps its last row
   * OPEN forever, looking exactly as current as one written this morning. Grouping by
   * run is the only way to see that. Null on a row written before the column existed.
   */
  miningRunId:           string | null
  /**
   * WHO KILLED THIS INSIGHT, WHEN, AND WHY.
   *
   * dismissInsightAction has always written dismissed_at / dismissed_by /
   * dismissal_reason and the reader selected none of them — so the "Recently
   * dismissed" list on /dashboard/admin/intelligence-mesh could say a
   * brokerage-wide pattern had been waved away but not by whom or on what
   * grounds. That is the one thing a second reviewer needs in order to reopen
   * it. Null on an open insight, and null on a dismissal whose actor id no
   * longer resolves to a user.
   */
  dismissedAt:           string | null
  dismissedByName:       string | null
  dismissalReason:       string | null
}

async function requireAdmin(): Promise<
  | { ok: true; userId: string; brokerageId: string; userType: string }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthorized" }
  const { data: profile } = await supabase
    .from("users")
    .select("user_type, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  const userType = (profile?.user_type as string | undefined) ?? ""
  if (!isAdminOrBroker({ user_type: userType })) return { ok: false, error: "Insufficient privileges" }
  if (!profile?.brokerage_id) return { ok: false, error: "No brokerage" }
  return { ok: true, userId: user.id, brokerageId: profile.brokerage_id as string, userType }
}

// ─── Reads ────────────────────────────────────────────────────────────────

export async function getBrokerageInsights(params?: {
  status?: "open" | "dismissed" | "superseded" | "expired"
  limit?:  number
}): Promise<{ success: boolean; error?: string; insights?: BrokerageInsight[] }> {
  const auth = await requireAdmin()
  if (!auth.ok) return { success: false, error: auth.error }

  const supabase = await createClient()
  const status = params?.status ?? "open"
  const { data, error } = await supabase
    .from("brokerage_intelligence_insights")
    .select("id, pattern_key, headline, metric_label, top_quartile_value, median_value, bottom_quartile_value, outcome_label, top_quartile_outcome, median_outcome, bottom_quartile_outcome, lift_pct, sample_size, supporting_agent_count, playbook, playbook_actions, severity, status, computed_at, mining_run_id, dismissed_at, dismissed_by, dismissal_reason")
    .eq("brokerage_id", auth.brokerageId)
    .eq("status", status)
    .order("lift_pct", { ascending: false })
    .limit(params?.limit ?? 20)

  if (error) return { success: false, error: error.message }

  // dismissed_by is a users.id (written from the admin gate's auth user), never
  // an agents.id — the classes are disjoint (CLAUDE.md §3). Brokerage-scoped,
  // because a dismissal is always made by someone inside the tenant. A failed
  // lookup leaves the name null; the dismissal record still renders.
  const dismisserIds = [...new Set((data ?? []).map((r: any) => r.dismissed_by).filter(Boolean) as string[])]
  const dismisserNameById = new Map<string, string>()
  if (dismisserIds.length > 0) {
    const { data: dismissers, error: dismisserErr } = await supabase
      .from("users")
      .select("id, first_name, last_name, email")
      .in("id", dismisserIds)
      .eq("brokerage_id", auth.brokerageId)
    if (dismisserErr) console.error("[brokerage-intelligence] dismisser lookup failed:", dismisserErr.message)
    for (const u of (dismissers ?? []) as any[]) {
      const label = [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email
      if (label) dismisserNameById.set(u.id as string, label as string)
    }
  }

  return {
    success: true,
    insights: (data ?? []).map((r) => ({
      id:                    r.id as string,
      patternKey:            r.pattern_key as string,
      headline:              r.headline as string,
      metricLabel:           r.metric_label as string,
      topQuartileValue:      r.top_quartile_value == null ? null : Number(r.top_quartile_value),
      medianValue:           r.median_value == null ? null : Number(r.median_value),
      bottomQuartileValue:   r.bottom_quartile_value == null ? null : Number(r.bottom_quartile_value),
      outcomeLabel:          (r.outcome_label as string | null) ?? null,
      topQuartileOutcome:    r.top_quartile_outcome == null ? null : Number(r.top_quartile_outcome),
      medianOutcome:         r.median_outcome == null ? null : Number(r.median_outcome),
      bottomQuartileOutcome: r.bottom_quartile_outcome == null ? null : Number(r.bottom_quartile_outcome),
      liftPct:               Number(r.lift_pct),
      sampleSize:            Number(r.sample_size),
      supportingAgentCount:  Number(r.supporting_agent_count),
      playbook:              (r.playbook as string | null) ?? null,
      playbookActions:       (r.playbook_actions as Array<{ type: string; [k: string]: unknown }>) ?? [],
      severity:              r.severity as BrokerageInsight["severity"],
      status:                r.status as BrokerageInsight["status"],
      computedAt:            r.computed_at as string,
      miningRunId:           (r.mining_run_id as string | null) ?? null,
      dismissedAt:           (r.dismissed_at as string | null) ?? null,
      dismissedByName:       r.dismissed_by ? dismisserNameById.get(r.dismissed_by as string) ?? null : null,
      dismissalReason:       (r.dismissal_reason as string | null) ?? null,
    })),
  }
}

// ─── Adopt ────────────────────────────────────────────────────────────────

export async function adoptInsightAction(params: {
  insightId: string
  /** Agent user_ids to push the playbook to. Empty array → all agents
   *  in the brokerage. */
  /** users.id values. `agentIds` is accepted as the older parameter name. */
  agentUserIds?: string[]
  agentIds?: string[]
}): Promise<{ success: boolean; error?: string; adopted?: number; skippedNoAgentProfile?: number }> {
  if (!isValidUUID(params.insightId)) return { success: false, error: "Invalid insight id" }
  const auth = await requireAdmin()
  if (!auth.ok) return { success: false, error: auth.error }

  const supabase = await createClient()
  const svc = createServiceClient()

  // Load insight + verify it's in this brokerage. median_outcome rides along as
  // the adoption's baseline_metric (see the stamp below).
  const { data: insight, error: insightErr } = await supabase
    .from("brokerage_intelligence_insights")
    .select("id, brokerage_id, playbook_actions, pattern_key, median_outcome")
    .eq("id", params.insightId)
    .maybeSingle()
  if (insightErr) return { success: false, error: "The insight could not be read right now." }
  if (!insight) return { success: false, error: "Insight not found" }
  if (insight.brokerage_id !== auth.brokerageId) {
    return { success: false, error: "Insight is not in your brokerage" }
  }

  // WAVE 159 (lane 159A4): THE ROSTER IS A ROLE, NOT A REACH. A team lead or an office broker adopted a playbook onto any
  // agent of the tenant — an empty list meant EVERY agent — flipping AI outreach autonomy on other teams' and offices' books.
  // The targets are now the ONE list scope's (lib/auth/agent-work-oversight.ts), with write reach: a named agent outside it
  // refuses the whole request; an empty list means every agent the scope holds. Decided before the ledger and every write.
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const listed = await resolveAgentWorkListScope(svc, { userId: auth.userId, brokerageId: auth.brokerageId, userType: auth.userType })
  if (!listed.ok) return { success: false, error: listed.error }
  if (!listed.scope.canWrite) return { success: false, error: "Your seat can review insights but cannot adopt them." }
  const adoptScope = listed.scope

  // Resolve target agent list — if empty, broadcast to all agents
  // NAMED agentUserIds, not agentIds (m352). These are `users.id` — the query
  // below reads the users table — and the name has to say so, because every
  // agent-scoped write in this action (pattern_adoptions, and the contacts
  // update inside applyAction) is agents-class and must resolve first.
  let agentUserIds = (params.agentUserIds ?? params.agentIds ?? []).filter(Boolean)
  if (agentUserIds.length === 0) {
    const { data: allAgents, error: allAgentsErr } = await svc
      .from("users")
      .select("id")
      .eq("brokerage_id", auth.brokerageId)
      .eq("user_type", "agent")
    if (allAgentsErr) return { success: false, error: "Your brokerage's agents could not be read right now." }
    agentUserIds = ((allAgents ?? []) as Array<{ id: string }>).map((a) => a.id).filter((id) => agentWorkInListScope(adoptScope, { userId: id }))
  } else if (agentUserIds.some((id) => !agentWorkInListScope(adoptScope, { userId: id }))) {
    return { success: false, error: "One or more of those agents are outside the teams or offices you oversee." }
  }

  // WAVE 155 (lane 155R12): one receipt per session write (ledgerSessionAction, no key).
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); return ledgerSessionAction({ brokerageId: auth.brokerageId, action: "brokerage_intelligence.insight.adopt", actor: { type: "user", userId: auth.userId }, subject: { type: "brokerage_intelligence_insight", id: params.insightId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { target_agents: agentUserIds.length } }, async () => {
  const actions = (insight.playbook_actions as Array<{ type: string; [k: string]: unknown }>) ?? []
  let appliedCount = 0
  let skippedNoAgentProfile = 0

  for (const agentUserId of agentUserIds) {
    try {
      // Scoped resolve: this is a broker adopting a playbook onto members of ONE
      // brokerage, and a user can hold agents rows in several.
      const agentRecordId = await resolveAgentIdInBrokerage(svc, agentUserId, auth.brokerageId)
      if (!agentRecordId) {
        // No agent profile in this brokerage means there is nothing to adopt
        // against and no id pattern_adoptions.agent_id would accept. Counted,
        // never papered over with the users id.
        skippedNoAgentProfile += 1
        continue
      }

      const applied: typeof actions = []
      for (const action of actions) {
        const ok = await applyAction({ svc, agentUserId, brokerageId: auth.brokerageId, action })
        if (ok) applied.push(action)
      }
      const { error: adoptionError } = await svc.from("pattern_adoptions").insert({
        insight_id:       insight.id,
        brokerage_id:     auth.brokerageId,
        agent_id:         agentRecordId,
        adopted_by:       auth.userId,
        applied_actions:  applied,
        status:           applied.length === actions.length ? "applied" : (applied.length === 0 ? "failed" : "applied"),
        // BASELINE AT ADOPTION (orphan tranche X4, 2026-09-01): the mesh page
        // renders baseline/follow-up/lift per adoption and no writer ever set
        // them. The honest baseline available at adoption time is the insight's
        // own median_outcome — the brokerage-median value of the very metric the
        // miner measured (outcome_label names it). The +30d follow-up pass in
        // app/api/cron/brokerage-intelligence-mine compares the SAME metric from
        // a fresh mining run and derives observed_lift_pct from the two — the
        // number is derived, never pinned (§2). NULL when the insight predates
        // outcome columns or carried none.
        baseline_metric:  insight.median_outcome == null ? null : Number(insight.median_outcome),
      })
      if (adoptionError) {
        console.error(`[adoptInsight] adoption row for agent ${agentUserId}:`, adoptionError.message)
        continue
      }
      appliedCount += 1
    } catch (e) {
      console.error(`[adoptInsight] agent ${agentUserId}:`, e)
    }
  }

  revalidatePath("/dashboard/admin")
  return { success: true, adopted: appliedCount, skippedNoAgentProfile }
  })
}

async function applyAction(input: {
  svc:         ReturnType<typeof createServiceClient>
  /** users.id — resolved to an agents id below for the contacts write. */
  agentUserId: string
  brokerageId: string
  action:      { type: string; [k: string]: unknown }
}): Promise<boolean> {
  const { svc, agentUserId, brokerageId, action } = input

  switch (action.type) {
    case "enable_ai_isa_on_new_leads":
    case "enable_ai_isa_on_existing_leads": {
      // Flip ai_isa_enabled=true on the agent's contacts where eligibility
      // is met (not dnc, not opted out). Bounded write to avoid surprise.
      // Both arms flip the SAME set. For "new leads" we still only flip current
      // leads — net effect is the same; future leads inherit the agent's default
      // elsewhere (a separate brokerage default flag is a v2 surface). The
      // `let q = …` builder that used to stand here existed only to hold the
      // query across an `if (!onlyExisting) { }` block with an empty body, and it
      // hid the write from review: the error check sat far enough below the
      // `.from(` that neither a reader nor scripts/silent-write-guard.ts could
      // see the two belong together.
      //
      // IDENTITY CLASS (m352). agentUserId is a users id —
      // adoptInsightAction reads the target list straight out of `users`. But
      // contacts.agent_id FKs AGENTS, so this update matched ZERO rows for every
      // agent, every time, and still returned true: the playbook reported
      // "applied" and no contact ever had ai_isa_enabled flipped. The two ids
      // sat in the same variable under the same name, which is the whole reason
      // the users-class columns are being renamed.
      const { data: agentRow } = await svc
        .from("agents").select("id").eq("user_id", agentUserId).eq("brokerage_id", brokerageId).maybeSingle()
      if (!agentRow?.id) return false
      // FAIL CLOSED (CLAUDE.md §4). `ai_isa_enabled` is an AUTONOMY flag — it
      // decides whether the AI may reach out to these people on its own. This
      // discarded its result, so a refusal returned true and the playbook told
      // the broker the pattern was "applied" (exactly the shape the id-class bug
      // above already produced once).
      const { error: enableError } = await svc.from("contacts")
        .update({ ai_isa_enabled: true })
        .eq("brokerage_id", brokerageId)
        .eq("agent_id", agentRow.id)
        .neq("dnc_status", true)
        .neq("ai_outreach_paused", true)
        .neq("ai_isa_enabled", true)
      if (enableError) {
        console.error("[brokerage-intelligence] ai_isa_enabled bulk write REFUSED:", enableError.message)
        return false
      }
      return true
    }
    case "first_touch_target_minutes":
    case "set_sphere_cadence_days":
    case "enable_npv_due_alerts":
    case "enroll_in_drip_within_24h": {
      // These are policy/playbook signals — recording the adoption is the
      // contract today; agent-side enforcement is handled by existing
      // surfaces (NPV panel due-this-week, Daily Briefing, etc.) reading
      // pattern_adoptions to know what to surface.
      return true
    }
    default:
      return false
  }
}

// ─── Dismiss ──────────────────────────────────────────────────────────────

export async function dismissInsightAction(params: {
  insightId: string
  reason?:   string
}): Promise<{ success: boolean; error?: string }> {
  if (!isValidUUID(params.insightId)) return { success: false, error: "Invalid insight id" }
  const auth = await requireAdmin()
  if (!auth.ok) return { success: false, error: auth.error }

  const supabase = await createClient()
  // WAVE 155 (lane 155R12): one receipt per session write (ledgerSessionAction, no key).
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); return ledgerSessionAction({ brokerageId: auth.brokerageId, action: "brokerage_intelligence.insight.dismiss", actor: { type: "user", userId: auth.userId }, subject: { type: "brokerage_intelligence_insight", id: params.insightId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
  const { error } = await supabase
    .from("brokerage_intelligence_insights")
    .update({
      status:           "dismissed",
      dismissed_at:     new Date().toISOString(),
      dismissed_by:     auth.userId,
      dismissal_reason: params.reason ?? null,
    })
    .eq("id", params.insightId)
    .eq("brokerage_id", auth.brokerageId)
  if (error) return { success: false, error: error.message }

  revalidatePath("/dashboard/admin")
  return { success: true }
  })
}

// ─── On-demand mine ───────────────────────────────────────────────────────

export async function rescanBrokerageIntelligenceAction(): Promise<{ success: boolean; error?: string; written?: number }> {
  const auth = await requireAdmin()
  if (!auth.ok) return { success: false, error: auth.error }

  const secret = process.env.CRON_SECRET
  if (!secret) return { success: false, error: "CRON_SECRET not configured" }
  const base = process.env.NEXT_PUBLIC_APP_URL ?? process.env.VERCEL_URL
  const url = base
    ? `${base.startsWith("http") ? base : `https://${base}`}/api/cron/brokerage-intelligence-mine`
    : "/api/cron/brokerage-intelligence-mine"

  try {
    const r = await fetch(url, {
      method:  "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body:    JSON.stringify({ brokerage_id: auth.brokerageId }),
      cache:   "no-store",
    })
    const data = await r.json().catch(() => null)
    if (!r.ok) return { success: false, error: data?.error ?? `Mining returned ${r.status}` }
    revalidatePath("/dashboard/admin")
    return { success: true, written: data?.insights_written ?? 0 }
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : "Mining failed" }
  }
}
