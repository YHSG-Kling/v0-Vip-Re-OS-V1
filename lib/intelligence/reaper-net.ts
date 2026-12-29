// ─── THE REAPER NET ──────────────────────────────────────────────────────────
// "Nothing falls through the cracks" — as ONE governed net instead of five hand-
// wired reapers. Each manager domain that can leave work STUCK (a stalled video,
// an abandoned workflow, an accepted-but-untracked offer, a missed past-client
// touch, a deal past its close date, a stalled handoff on the bus) registers a
// reaper here. The net runs them on a uniform contract, records every sweep to the
// reaper_runs ledger (the autonomous-AI accountability receipt), and exposes a
// coverage map so the Command Center can show — honestly — how much of the team is
// under active reaper coverage.
//
// CONSOLIDATION: the per-domain reaper functions are unchanged (each still owns its
// own pure policy + idempotent escalation). What's consolidated is the CREWING —
// one registry, one runner, one ledger — instead of five copies hand-wired into
// two crons. The crons now call runReaperNet() by lane.

// (sentinelWrite moved with recordReaperRun to lib/intelligence/reaper-runs-ledger.ts — wave 156, lane 156L)
import { createServiceClient } from "@/lib/supabase/service"
import { MANAGERS, type ManagerKey } from "@/lib/kernel/manager-registry"

type Svc = ReturnType<typeof createServiceClient>

/** Which cron drives a reaper (its cadence) — keeps disjoint runs, no double-firing.
 *  "health" (wave 108C): the OS health supervisor, run by the manager-signals cron over EVERY tenant
 *  (the signals lane only visits tenants with open bus traffic). */
export type ReaperLane = "proactive" | "signals" | "health"

export interface ReaperResult {
  domain: string
  manager: ManagerKey
  scanned: number
  /** Items escalated to a human (the "needs attention" count). */
  escalated: number
  /** Items reconciled/expired by the reaper itself (handled autonomously). */
  reaped: number
  detail?: string
}

interface ReaperEntry {
  domain: string
  manager: ManagerKey
  lane: ReaperLane
  /** One broker-readable phrase describing what this reaper protects. */
  protects: string
  run: (brokerageId: string, svc: Svc) => Promise<{ scanned: number; escalated: number; reaped: number }>
}

// Normalizes the (slightly varied) return shapes of the existing reapers into
// {scanned, escalated, reaped}. expired (signal-reaper) counts as reaped.
function norm(r: { scanned?: number; escalated?: number; reaped?: number; expired?: number }) {
  return {
    scanned: r.scanned ?? 0,
    escalated: r.escalated ?? 0,
    reaped: r.reaped ?? r.expired ?? 0,
  }
}

/** The per-tenant cap the proactive plays ran under in the proactive-intelligence cron (its PER_BROKERAGE_CAP). */
const PROACTIVE_PLAY_CAP = 60

// ── THE REGISTRY — every domain under reaper coverage ────────────────────────
export const REAPER_NET: ReaperEntry[] = [
  {
    domain: "stale_video_workflows",
    manager: "asset_manager",
    lane: "proactive",
    protects: "video renders that stall in the pipeline",
    run: async (b, svc) => {
      const { reapStaleVideoWorkflows } = await import("@/lib/video/video-pipeline-reaper")
      return norm(await reapStaleVideoWorkflows(b, svc))
    },
  },
  {
    domain: "stale_workflow_runs",
    manager: "campaign_orchestrator",
    lane: "proactive",
    protects: "campaign/automation chains that stall mid-run",
    run: async (b, svc) => {
      const { reapStaleWorkflowRuns } = await import("@/lib/workflow-orchestrator/stale-run-reaper")
      return norm(await reapStaleWorkflowRuns(b, svc))
    },
  },
  {
    domain: "stranded_offers",
    manager: "deal_coordinator",
    lane: "proactive",
    protects: "accepted offers that never became tracked deals",
    run: async (b, svc) => {
      const { reapStrandedAcceptedOffers } = await import("@/lib/transactions/stranded-offer-reaper")
      return norm(await reapStrandedAcceptedOffers(b, svc))
    },
  },
  {
    domain: "closing_overdue",
    manager: "deal_coordinator",
    lane: "proactive",
    protects: "deals that blew past their close date and are still open",
    run: async (b, svc) => {
      const { reapOverdueClosings } = await import("@/lib/transactions/closing-overdue-reaper")
      return norm(await reapOverdueClosings(b, svc))
    },
  },
  {
    domain: "cda_undelivered",
    manager: "deal_coordinator",
    lane: "proactive",
    protects: "approved CDAs that never reached title (funds can't disburse)",
    run: async (b, svc) => {
      const { reapUndeliveredCdas } = await import("@/lib/transactions/cda-delivery-reaper")
      return norm(await reapUndeliveredCdas(b, svc))
    },
  },
  {
    // Wave 142 (142C): the DEADLINE on every open CDA — signed + approved + at title before the scheduled
    // closing in the tenant's zone; 48h/24h reminders, then escalation to the admins + finance bus.
    domain: "cda_deadline",
    manager: "deal_coordinator",
    lane: "proactive",
    protects: "open CDAs that must be signed, approved and at title before the scheduled closing",
    run: async (b, svc) => {
      const { reapCdaDeadlines } = await import("@/lib/transactions/cda-delivery-reaper")
      const r = await reapCdaDeadlines(b, svc)
      return norm({ scanned: r.scanned, escalated: r.escalated, reaped: r.reminded })
    },
  },
  {
    domain: "lifetime_touchpoints",
    manager: "sphere_of_influence",
    lane: "proactive",
    protects: "scheduled past-client touches that slipped",
    run: async (b, svc) => {
      const { reapStuckLifetimeTouchpoints } = await import("@/lib/sphere/lifetime-touchpoint-reaper")
      return norm(await reapStuckLifetimeTouchpoints(b, svc))
    },
  },
  {
    domain: "commission_unrecorded",
    manager: "finance_manager",
    lane: "proactive",
    protects: "closed deals with no commission recorded (revenue leak)",
    run: async (b, svc) => {
      const { reapCommissionLeaks } = await import("@/lib/finance/commission-leak-reaper")
      return norm(await reapCommissionLeaks(b, svc))
    },
  },
  {
    domain: "commission_tracking_drift",
    manager: "finance_manager",
    lane: "proactive",
    protects: "closed deals where the earnings record + the disbursement ledger disagree on paid",
    run: async (b, svc) => {
      const { reapCommissionTrackingDrift } = await import("@/lib/finance/commission-tracking-reaper")
      return norm(await reapCommissionTrackingDrift(b, svc))
    },
  },
  {
    // Wave 104, lane 104A — the AMOUNT sibling of commission_tracking_drift: every
    // mutable money summary is a projection of the distributions ledger; this
    // reaper recomputes each from the ledger and ESCALATES drift (never rewrites
    // money — correction goes through correctCommissionDistribution).
    domain: "commission_amount_drift",
    manager: "finance_manager",
    lane: "proactive",
    protects: "money summaries (agent_commissions nets, transaction_commissions stamps, agents.ytd_gci, brokerage_earnings, meter_readings) that disagree with the distributions / cost ledgers",
    run: async (b, svc) => {
      const { reapCommissionAmountDrift } = await import("@/lib/finance/commission-tracking-reaper")
      return norm(await reapCommissionAmountDrift(b, svc))
    },
  },
  {
    domain: "compliance_flags_stuck",
    manager: "compliance_officer",
    lane: "proactive",
    protects: "raised Fair-Housing/consent flags that sat unreviewed past SLA",
    run: async (b, svc) => {
      const { reapStuckComplianceFlags } = await import("@/lib/compliance/compliance-flag-reaper")
      return norm(await reapStuckComplianceFlags(b, svc))
    },
  },
  {
    domain: "stuck_social_posts",
    manager: "campaign_orchestrator", // m618: survivor of the retired marketing_agent seat
    lane: "proactive",
    protects: "scheduled posts that hung publishing or missed their slot",
    run: async (b, svc) => {
      const { reapStuckSocialPosts } = await import("@/lib/marketing/stuck-social-post-reaper")
      return norm(await reapStuckSocialPosts(b, svc))
    },
  },
  {
    domain: "stuck_marketing_campaigns",
    manager: "campaign_orchestrator",
    lane: "proactive",
    protects: "campaigns that stalled (scheduled-never-launched / live-distributed-nothing / draft-forever)",
    run: async (b, svc) => {
      const { reapStuckCampaigns } = await import("@/lib/marketing/stuck-campaign-reaper")
      return norm(await reapStuckCampaigns(b, svc))
    },
  },
  {
    domain: "ad_action_unlaunched",
    manager: "ads_manager",
    lane: "proactive",
    protects: "approved ad spend that never launched",
    run: async (b, svc) => {
      const { reapStuckAdActions } = await import("@/lib/ads/stuck-ad-action-reaper")
      return norm(await reapStuckAdActions(b, svc))
    },
  },
  {
    domain: "recruit_gone_cold",
    manager: "recruiting_manager",
    lane: "proactive",
    protects: "active recruits that stalled in the pipeline past their stage SLA",
    run: async (b, svc) => {
      const { reapStaleRecruits } = await import("@/lib/recruiting/stale-recruit-reaper")
      return norm(await reapStaleRecruits(b, svc))
    },
  },
  // ── Wave 159 QZ (lane QH, QZ17): the three managers that had NO dedicated reaper (they were predictor-backed only — see
  // PREDICTOR_BACKED_COVERAGE). The round's inventory named ads_manager, data_steward, recruiting_manager and compliance_officer
  // as missing; each already had its entry above (ad_action_unlaunched, manager_handoffs + unknown_action_outcomes,
  // recruit_gone_cold, compliance_flags_stuck). The two plays the proactive cron hand-wired (its steps 4 and 8 — tombstones
  // there) ride the net now: the plays are unchanged; what they gain is the net's receipt (reaper_runs) and its failure path.
  {
    domain: "cancelled_tour_unfollowed",
    manager: "shopping_agent",
    lane: "proactive",
    protects: "buyers whose showing was canceled and who were never offered another time (one gated note per showing, never auto-sent)",
    run: async (b, svc) => {
      const { runShowingCancellationFollowups } = await import("@/lib/ai-isa/showing-cancellation-followup")
      const r = await runShowingCancellationFollowups(b, svc, { limit: PROACTIVE_PLAY_CAP })
      return { scanned: r.scanned, escalated: 0, reaped: r.proposed }
    },
  },
  {
    domain: "live_listing_no_mls_number",
    manager: "listing_concierge",
    lane: "proactive",
    protects: "live listings with no MLS number, so the seller's portal cannot show syndication as live (one nudge to the agent)",
    run: async (b, svc) => {
      const { runMlsNumberReminders } = await import("@/lib/listings/mls-number-reminder")
      const r = await runMlsNumberReminders(b, svc, { limit: PROACTIVE_PLAY_CAP })
      return { scanned: r.scanned, escalated: r.reminded, reaped: 0 }
    },
  },
  {
    // The event-time escalation (lib/ai-isa/qualification-evaluator.ts → escalateUnassignedQualifiedLead) is best-effort and
    // had no retry: a refused read or a tenant with nobody to notify left a qualified lead ownerless with nothing re-checking.
    domain: "qualified_lead_ownerless",
    manager: "ai_isa",
    lane: "proactive",
    protects: "AI-ISA-qualified, consented leads that no agent received (re-raised to the broker, at most once a day per lead)",
    run: async (b, svc) => {
      const { reapOwnerlessQualifiedLeads } = await import("@/lib/lead-assignment/unassigned-escalation")
      return norm(await reapOwnerlessQualifiedLeads(b, svc as never))
    },
  },
  {
    domain: "manager_handoffs",
    manager: "data_steward",
    lane: "signals",
    protects: "inter-manager handoffs that stall on the bus",
    run: async (b, svc) => {
      const { reapStuckManagerSignals } = await import("@/lib/kernel/signal-reaper")
      return norm(await reapStuckManagerSignals(b, svc))
    },
  },
  {
    // Wave 98 (lane 98B): agent_action_ledger rows stuck at 'unknown' (the provider never
    // answered) are settled against outcome_reconciliations — the reconciler survivor
    // (lib/outcomes/reconciliation-ledger.ts settleUnknownActions). data_steward observes
    // provider truth. Signals lane = the 30-minute manager-signals cron; no new cron.
    domain: "unknown_action_outcomes",
    manager: "data_steward",
    lane: "signals",
    protects: "AI actions whose provider never answered, settled against the provider's own record",
    // Wave 153 (lane 153S, owner B10): crash-mid-send recovery runs FIRST on the same tick — a dead claim becomes
    // 'unknown', then each persisted send intent is reconciled, re-sent with its SAME key where the provider proves it never
    // accepted (or creates idempotently), or held as a visible exception (recoverOutcomeUnknownSends). The settler then
    // handles what is left; it never abandons a send intent recovery owns.
    run: async (b, svc) => {
      const m = await import("@/lib/outcomes/reconciliation-ledger")
      const rec = await m.recoverOutcomeUnknownSends(b, svc)
      const r = await m.settleUnknownActions(b, svc)
      if (rec.errors.length > 0) console.error(`[reaper-net] unknown_action_outcomes (send recovery) ${b}:`, rec.errors.join("; "))
      if (r.errors.length > 0) console.error(`[reaper-net] unknown_action_outcomes ${b}:`, r.errors.join("; "))
      return {
        scanned: r.scanned + rec.scanned + rec.promoted,
        reaped: r.reaped + rec.reconciled + rec.retried + rec.cancelled,
        escalated: r.escalated + rec.exceptions,
      }
    },
  },
  {
    // Wave 159 (Dec 11 corrections, OI-Y11-2 — owner: "make sure you coded self healing in the complete app"; addendum §5
    // "Operational retries, missed sends, dead-letter queue and recovery → cron_manager"). A kernel event whose REACTION
    // failed is re-driven through processKernelEvent with the SAME cycle: the action ledger re-claims the failed key, and at
    // its cap stamps it loop_stopped, which the os_health entry below (ledger_loop_stops) hands to a person — so this runs
    // FIRST on the health lane (every tenant, the 30-minute manager-signals tick; no new cron).
    domain: "kernel_reaction_replay",
    manager: "cron_manager",
    lane: "health",
    protects: "kernel events whose reaction failed — staff alerts, sequence enrollment, portal cards and every reactor handler they owe",
    // Wave 159 round Z (ZB, Z18/RA13): failed orchestrator reactions are re-driven here too (replayFailedOrchestratorReactions).
    run: async (b, svc) => {
      const { replayFailedKernelReactions, replayFailedOrchestratorReactions } = await import("@/lib/kernel/kernel-reaction-replay")
      const r = await replayFailedKernelReactions(b, svc)
      const o = await replayFailedOrchestratorReactions(b, svc)
      const errors = [...r.errors, ...o.errors]
      if (errors.length > 0) console.error(`[reaper-net] kernel_reaction_replay ${b}:`, errors.slice(0, 5).join("; "))
      // RA13 (wave 159 QZ, lane QH): dead claims promoted this tick count as scanned (they are re-driven, and reaped, next tick).
      return { scanned: r.scanned + o.scanned + r.promoted + o.promoted, reaped: r.reaped + o.reaped, escalated: r.escalated + o.escalated }
    },
  },
  {
    // Wave 108 (lane 108C, owner: "Cron Manager = operational-health coordinator"). The ONE health
    // supervisor rides the net as its own lane: detectors read the survivors (provider health, missions,
    // workflow runs, webhook deliveries, reconcilers, meters, the bus, AI SLO, renders, compliance
    // reaper), a pure recovery policy decides, and the recovery runs THROUGH the survivor that owns it
    // (lib/kernel/os-health.ts). scanned = detectors run, reaped = recovered automatically, escalated =
    // routed to a manager / Finance (+ writer HALT) / a human.
    domain: "os_health",
    manager: "cron_manager",
    lane: "health",
    protects: "the OS itself — provider failures, stale missions, stuck workflows, failed webhooks, missing reconciliations, usage / billing drift, event backlog, AI anomalies, media render failures",
    run: async (b, svc) => {
      const { runOsHealthSupervisor } = await import("@/lib/kernel/os-health")
      const r = await runOsHealthSupervisor(b, svc)
      return { scanned: r.detectorsRun, escalated: r.escalated, reaped: r.recovered }
    },
  },
]

// TOMBSTONE (orphan doctrine §1; wave 156, lane 156L) — recordReaperRun stood here. It moved VERBATIM to
// lib/intelligence/reaper-runs-ledger.ts:19, the reaper_runs ledger's one writer, together with its one reader
// loadRecentReaperActivity (reaper-runs-ledger.ts:47, formerly at the foot of this file). Both are re-exported
// here, so runReaperNet below, the proofs and every existing import keep working unchanged. WHY: the two
// callers that touch only the LEDGER (lib/kernel/os-health.ts records its own sweep, lib/intelligence/
// manager-standup.ts reads the activity) imported this REGISTRY for it — and the registry lazily imports
// about 25 reapers across every manager domain, so each of those reapers sat in the import graph of every
// app page that can reach the health supervisor or the stand-up. They now import the ledger module.
import { recordReaperRun } from "./reaper-runs-ledger"
export { recordReaperRun }
export { loadRecentReaperActivity, type ManagerReaperActivity } from "./reaper-runs-ledger"






export interface ReaperNetReport {
  results: ReaperResult[]
  totals: { scanned: number; escalated: number; reaped: number; domains: number; stuckDomains: number }
}

/**
 * Run every reaper in the given lane for one brokerage, record each to the ledger,
 * and return the aggregate. Best-effort per reaper — one failing reaper never aborts
 * the sweep (the whole point is resilience). Default lane is 'proactive'.
 */
export async function runReaperNet(
  brokerageId: string,
  client?: Svc,
  opts?: { lane?: ReaperLane; record?: boolean },
): Promise<ReaperNetReport> {
  const svc = client ?? createServiceClient()
  const lane = opts?.lane ?? "proactive"
  const record = opts?.record ?? true
  const entries = REAPER_NET.filter((e) => e.lane === lane)
  // Wave 159 QZ (lane QH, QZ17 — the FAILED CRON fault). The catch below said "record a zero row so the ledger shows it ran"
  // and recorded nothing: a reaper that threw left an in-memory result, the cron answered 200 and no person heard. It now
  // lands in reaper_runs (detail `reaper_error: <why>`) AND in the Exception Center (self_heal_events, flow
  // reaper_run_failed, escalated — opened once); that reaper's next clean run appends `resolved`, which closes it (append-only).
  const openFailures = record ? await openReaperFailures(brokerageId, svc) : new Set<string>()

  const results: ReaperResult[] = []
  for (const entry of entries) {
    try {
      const r = await entry.run(brokerageId, svc)
      const result: ReaperResult = { domain: entry.domain, manager: entry.manager, ...r }
      results.push(result)
      if (record) {
        await recordReaperRun(
          { brokerageId, domain: entry.domain, manager: entry.manager, scanned: r.scanned, escalated: r.escalated, reaped: r.reaped },
          svc,
        )
        if (openFailures.has(reaperSubject(entry.domain))) await recordReaperFailure(svc, brokerageId, entry, lane, null)
      }
    } catch (e) {
      // A reaper that throws is itself a failure mode — the ledger row says it ran and why it failed; a person is told.
      const why = (e instanceof Error ? e.message : String(e)).slice(0, 500)
      results.push({ domain: entry.domain, manager: entry.manager, scanned: 0, escalated: 0, reaped: 0, detail: `reaper_error: ${why}` })
      if (record) {
        await recordReaperRun({ brokerageId, domain: entry.domain, manager: entry.manager, scanned: 0, escalated: 0, reaped: 0, detail: `reaper_error: ${why}` }, svc)
        // Opened ONCE: a reaper still failing on its next tick adds its reaper_runs row, not a second open item.
        if (!openFailures.has(reaperSubject(entry.domain))) await recordReaperFailure(svc, brokerageId, entry, lane, why)
      }
    }
  }

  const totals = results.reduce(
    (acc, r) => ({
      scanned: acc.scanned + r.scanned,
      escalated: acc.escalated + r.escalated,
      reaped: acc.reaped + r.reaped,
      domains: acc.domains + 1,
      stuckDomains: acc.stuckDomains + (r.escalated + r.reaped > 0 ? 1 : 0),
    }),
    { scanned: 0, escalated: 0, reaped: 0, domains: 0, stuckDomains: 0 },
  )

  return { results, totals }
}

/** The Exception Center subject of one net domain (self_heal_events.subject). */
function reaperSubject(domain: string): string { return `reaper:${domain}` }

/**
 * The net domains whose LATEST Exception Center row for this tenant is an open escalation (inside the center's own 30-day
 * window). A refused read is said and reads as "none open" — the failure path below still records and escalates; only the
 * automatic close waits for a later run.
 */
async function openReaperFailures(brokerageId: string, svc: Svc): Promise<Set<string>> {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
  const { data, error } = await svc.from("self_heal_events").select("subject, outcome, created_at")
    .eq("brokerage_id", brokerageId).eq("domain", "data_flow").like("subject", "reaper:%").gte("created_at", since)
    .order("created_at", { ascending: true }).limit(1000)
  if (error) { console.error(`[reaper-net] open reaper failures could not be read for ${brokerageId}: ${error.message}`); return new Set() }
  const latest = new Map<string, string>()
  for (const r of (data ?? []) as Array<{ subject: string; outcome: string }>) latest.set(r.subject, r.outcome)
  return new Set([...latest].filter(([, outcome]) => outcome === "escalated").map(([subject]) => subject))
}

/**
 * One Exception Center row for a reaper: `why` set → escalated (it threw); null → resolved (a clean run closed it). Written
 * directly, the os-health close-row shape (lib/kernel/os-health.ts — recordSelfHeal's outcome type has no `resolved`), and
 * the refusal is READ and said (CLAUDE.md §3); the flow's contract is FLOW_CONTRACTS.reaper_run_failed (self-heal-ledger.ts).
 */
async function recordReaperFailure(svc: Svc, brokerageId: string, entry: ReaperEntry, lane: ReaperLane, why: string | null): Promise<void> {
  const { error } = await svc.from("self_heal_events").insert({
    brokerage_id: brokerageId, domain: "data_flow", subject: reaperSubject(entry.domain), action: "reaper_run",
    outcome: why === null ? "resolved" : "escalated",
    detail: why === null
      ? { flow: "reaper_run_failed", manager: entry.manager, lane, reason: "the same sweep ran clean on a later pass", by: "reaper_net" }
      : { flow: "reaper_run_failed", manager: entry.manager, lane, error: why, by: "reaper_net", reason: `The ${entry.domain.replace(/_/g, " ")} sweep (${entry.protects}) failed on this run, so nothing it protects was checked. It runs again on its next tick; this closes when a run succeeds.` },
  })
  if (error) console.error(`[reaper-net] exception row for ${entry.domain} refused (${why === null ? "close" : "open"}): ${error.message}`)
}

// ── COVERAGE MAP — honest "how much of the team is reaped" ────────────────────
// Product reader: app/dashboard/admin/manager-trust/page.tsx (reaperCoverage → the
// "Nothing falls through — reaper coverage" card). Proof: scripts/reaper-net-simulator.ts.
/** Managers that have at least one registered reaper in the net (internal-live: reaperCoverage). */
export function managersUnderReaperCoverage(): ManagerKey[] {
  return Array.from(new Set(REAPER_NET.map((e) => e.manager)))
}

// Managers whose "stuck work" is caught NOT by a dedicated net reaper but by an
// existing PREDICTOR → handler chain, with the signals-lane reaper (manager_handoffs)
// as the safety net for anything the handler leaves unhandled. Documented here so the
// coverage map tells the truth: these domains ARE covered, just by a different
// mechanism — and we don't bolt on a duplicate reaper (that would be drift).
// Wave 159 QZ (lane QH, QZ17): all three now ALSO have a dedicated entry (cancelled_tour_unfollowed, live_listing_no_mls_number,
// qualified_lead_ownerless) — different stuck work than the predictor chains catch, not a copy of them. A manager with both is
// counted once, as dedicated (reaperCoverage filters); the chains stay listed here as the second mechanism they are.
export const PREDICTOR_BACKED_COVERAGE: { manager: ManagerKey; via: string }[] = [
  { manager: "shopping_agent", via: "buyer_stall_predicted → gated reset handler (safety net: manager_handoffs reaper)" },
  { manager: "listing_concierge", via: "listing_stall_predicted → marketing-refresh + re-prospect handlers (safety net: manager_handoffs reaper)" },
  { manager: "ai_isa", via: "escalateUnassignedQualifiedLead → broker/admin escalation when no agent can be assigned" },
]

export interface ReaperCoverage {
  totalManagers: number
  /** Managers with a DEDICATED reaper in the net. */
  coveredManagers: ManagerKey[]
  /** Managers covered via a predictor+handler chain (not a dedicated reaper). */
  predictorBackedManagers: ManagerKey[]
  /** Union of dedicated + predictor-backed — the honest "effective coverage". */
  effectiveCoveredManagers: ManagerKey[]
  /** Managers with NO coverage of any kind — the real remaining gaps. */
  uncoveredManagers: ManagerKey[]
  domains: { domain: string; manager: ManagerKey; protects: string }[]
}

export function reaperCoverage(): ReaperCoverage {
  const all = Object.keys(MANAGERS) as ManagerKey[]
  const dedicated = managersUnderReaperCoverage()
  const predictorBacked = Array.from(new Set(PREDICTOR_BACKED_COVERAGE.map((p) => p.manager)))
    .filter((m) => !dedicated.includes(m))
  const effective = Array.from(new Set([...dedicated, ...predictorBacked]))
  return {
    totalManagers: all.length,
    coveredManagers: dedicated,
    predictorBackedManagers: predictorBacked,
    effectiveCoveredManagers: effective,
    uncoveredManagers: all.filter((m) => !effective.includes(m)),
    domains: REAPER_NET.map((e) => ({ domain: e.domain, manager: e.manager, protects: e.protects })),
  }
}

// ── STANDUP FEED — moved (wave 156, lane 156L): ManagerReaperActivity and loadRecentReaperActivity live in
// lib/intelligence/reaper-runs-ledger.ts (see the tombstone at line 271 of this file); both are re-exported there.
