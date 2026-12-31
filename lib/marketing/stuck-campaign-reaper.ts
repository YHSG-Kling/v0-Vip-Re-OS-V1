// ─── STUCK-CAMPAIGN REAPER (Campaign Orchestrator) ───────────────────────────
// Nothing-falls-through guard for the Campaign Orchestrator's PRIMARY table. The
// Marketing Manager already reaps stuck social posts; the Orchestrator reaps stale
// workflow runs — but marketing_campaigns itself had NO watcher, so a campaign could
// stall (scheduled-but-never-launched / live-but-distributed-nothing / draft-forever)
// with no human alerted and the whole multi-channel funnel silently hanging. This scans
// campaigns, classifies the stuck ones (pure policy), and escalates to the brokerage's
// broker/admins for review. Escalate-only — campaigns are human-owned; we never auto-fail
// or auto-pause one. Idempotent per campaign via the notifications dedup.

import { createServiceClient } from "@/lib/supabase/service"
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"

// TOMBSTONE: lib/marketing/stuck-campaign-policy.ts merged here (its one importer); this file is the survivor.
// ─── STUCK-CAMPAIGN POLICY (Campaign Orchestrator) ───────────────────────────
// Pure classifier for the stuck-campaign reaper. marketing_campaigns is the Campaign
// Orchestrator's PRIMARY table, but nothing watched it — a campaign could stall
// between scheduled/live/draft with no content ever distributed and no human alerted.
// This decides, per campaign, whether it's silently stuck (and why). Pure → unit-testable.

export type StuckCampaignVerdict = "keep" | "overdue_scheduled" | "live_no_traction" | "stale_draft"

export interface StuckCampaignInput {
  status: string | null
  /** when it was supposed to launch (scheduled campaigns). */
  scheduledStartAt: string | null
  /** when it actually went live. */
  launchedAt: string | null
  /** rolled-up impressions from child assets (0 = nothing distributed/tracked). */
  impressions: number | null
  createdAt: string | null
  now: Date
}

const DAY = 24 * 60 * 60 * 1000

function olderThan(ts: string | null, days: number, now: Date): boolean {
  if (!ts) return false
  const t = Date.parse(ts)
  if (Number.isNaN(t)) return false
  return now.getTime() - t >= days * DAY
}

/**
 * Classify a campaign as silently stuck:
 *   • overdue_scheduled — 'scheduled', its scheduled_start_at passed by >1 day, still not live
 *     (the launch never fired — compliance blocked it, the cron skipped it, or it was forgotten).
 *   • live_no_traction  — 'live' for >30 days with ZERO impressions (launched but nothing was ever
 *     distributed/tracked — every child asset is unsent).
 *   • stale_draft       — 'draft' for >30 days (an abandoned campaign the funnel is still counting on).
 * Everything else keeps (active campaigns, terminal states, recent drafts, in-window schedules).
 */
export function classifyStuckCampaign(input: StuckCampaignInput): StuckCampaignVerdict {
  const status = (input.status ?? "").toLowerCase()

  if (status === "scheduled" && input.scheduledStartAt && olderThan(input.scheduledStartAt, 1, input.now)) {
    return "overdue_scheduled"
  }
  if (status === "live" && olderThan(input.launchedAt, 30, input.now) && (input.impressions ?? 0) === 0) {
    return "live_no_traction"
  }
  if (status === "draft" && olderThan(input.createdAt, 30, input.now)) {
    return "stale_draft"
  }
  return "keep"
}

export type CampaignRecoveryStrategy = "relaunch" | "escalate"

/**
 * How the Campaign Orchestrator AUTONOMOUSLY recovers a stuck campaign — respecting the
 * propose→approve→send gate:
 *   • overdue_scheduled → RELAUNCH. A 'scheduled' campaign was already human-approved; its launch
 *     simply never fired (cron skip / transient), so re-running the compliance-gated publisher
 *     COMPLETES the approved action — not a new unapproved send. The agent never redoes it.
 *   • stale_draft → ESCALATE. A draft was NOT approved; auto-launching it would send unapproved
 *     content, so a human must finish/approve it.
 *   • live_no_traction → ESCALATE. Can't re-launch from 'live'; needs a human/channel-manager look.
 */
export function recoveryStrategyFor(verdict: Exclude<StuckCampaignVerdict, "keep">): CampaignRecoveryStrategy {
  return verdict === "overdue_scheduled" ? "relaunch" : "escalate"
}

/** Human-readable escalation copy per verdict (broker-facing). */
export function stuckCampaignMessage(verdict: Exclude<StuckCampaignVerdict, "keep">): { title: string; body: string } {
  switch (verdict) {
    case "overdue_scheduled":
      return {
        title: "A marketing campaign was scheduled but never launched",
        body: "A campaign's scheduled start date has passed but it never went live — it may be waiting on a compliance approval or the launch was skipped. Review it so the audience actually gets reached.",
      }
    case "live_no_traction":
      return {
        title: "A live campaign has distributed nothing",
        body: "A campaign has been 'live' for over a month with zero activity across its channels — no email, social, blog, or mail appears to have gone out. Review or relaunch it so it isn't silently dead.",
      }
    case "stale_draft":
      return {
        title: "A marketing campaign has been sitting in draft",
        body: "A campaign has been in draft for over a month and never launched. Finish and launch it, or archive it so the funnel isn't counting on a campaign that never ships.",
      }
  }
}


type Svc = ReturnType<typeof createServiceClient>

export interface StuckCampaignReapResult {
  scanned: number
  escalated: number
  reaped: number
}

export async function reapStuckCampaigns(
  brokerageId: string,
  client?: Svc,
  opts?: { now?: Date; limit?: number },
): Promise<StuckCampaignReapResult> {
  const svc = client ?? createServiceClient()
  const now = opts?.now ?? new Date()
  const result: StuckCampaignReapResult = { scanned: 0, escalated: 0, reaped: 0 }

  const { data: rows } = await svc
    .from("marketing_campaigns")
    .select("id, campaign_name, status, scheduled_start_at, launched_at, impressions, created_at")
    .eq("brokerage_id", brokerageId)
    .in("status", ["draft", "scheduled", "live"])
    .limit(opts?.limit ?? 300)

  const campaigns = (rows ?? []) as Array<{
    id: string; campaign_name: string | null; status: string | null
    scheduled_start_at: string | null; launched_at: string | null; impressions: number | null; created_at: string | null
  }>
  if (campaigns.length === 0) return result

  // Resolve the brokerage's broker/admins ONCE — a campaign is a brokerage-level asset.
  const { data: admins } = await svc
    .from("users")
    .select("id")
    .eq("brokerage_id", brokerageId)
    // RECIPIENT FILTER: 'superadmin' dropped (matches zero users.user_type rows);
    // broker_owner added — storable seat that owns the brokerage.
    .in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES])
    .limit(10)
  const adminIds = ((admins ?? []) as Array<{ id: string }>).map((a) => a.id)
  if (adminIds.length === 0) {
    // No one to escalate to — still count the scan honestly.
    for (const c of campaigns) { if (classifyStuckCampaign({ status: c.status, scheduledStartAt: c.scheduled_start_at, launchedAt: c.launched_at, impressions: c.impressions, createdAt: c.created_at, now }) !== "keep") result.scanned++ }
    return result
  }

  for (const c of campaigns) {
    const verdict = classifyStuckCampaign({
      status: c.status, scheduledStartAt: c.scheduled_start_at, launchedAt: c.launched_at,
      impressions: c.impressions, createdAt: c.created_at, now,
    })
    if (verdict === "keep") continue
    result.scanned++

    // ── AUTONOMOUS RECOVERY (multi-manager, on the bus) ──────────────────────
    // A 'scheduled' campaign was already approved; its launch just never fired. RE-RUN the
    // compliance-gated publisher to COMPLETE the approved action — the agent never redoes it.
    // Only escalates to a human if the relaunch itself can't proceed (compliance/audience).
    if (recoveryStrategyFor(verdict) === "relaunch") {
      try {
        const { publishMarketingCampaignSafe } = await import("./campaign-publisher")
        const r = await publishMarketingCampaignSafe(c.id)
        if (r.ok) {
          result.reaped++
          // Announce the autonomous recovery on the manager bus — the AI team caught + relaunched
          // it, visible in the Command Center's "managers talking" feed (feed_only).
          // TOMBSTONE (m618) — was campaign_orchestrator -> marketing_agent (retired, and now a
          // same-manager route since campaign_orchestrator is the emitter too). Routed to
          // cron_manager instead: this IS a REAPER recovery (lib/intelligence/reaper-net.ts's
          // stuck_marketing_campaigns domain), and cron_manager owns loop-health/self-heal
          // visibility for exactly this class of autonomous catch.
          try {
            const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
            await publishManagerSignal({
              brokerageId,
              fromManager: "campaign_orchestrator",
              toManager: "cron_manager",
              signalType: "campaign_recovered",
              message: `Auto-relaunched a stalled campaign${c.campaign_name ? ` "${c.campaign_name}"` : ""} — reached ${r.audienceSize ?? 0} contacts (${r.complianceStatus ?? "ok"})`,
              entityType: "marketing_campaign",
              entityId: c.id,
              payload: { audience_size: r.audienceSize ?? 0, compliance_status: r.complianceStatus ?? null },
            }, svc)
          } catch { /* visibility is best-effort — the campaign already relaunched */ }
          continue
        }
        // Relaunch couldn't proceed (compliance held / audience empty) → fall through to escalate,
        // carrying the SPECIFIC reason so the human knows exactly what to fix.
        if (r.error) (c as { _recoverError?: string })._recoverError = r.error
      } catch { /* fall through to escalate */ }
    }

    // Idempotent per campaign: skip if an unread stuck-campaign alert already exists for it.
    const { data: prior } = await svc
      .from("notifications")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .eq("type", "campaign_stuck")
      .eq("entity_id", c.id)
      .eq("is_read", false)
      .limit(1)
    if (prior && prior.length > 0) continue

    const recoverError = (c as { _recoverError?: string })._recoverError
    const msg = stuckCampaignMessage(verdict)
    const name = c.campaign_name ? `"${c.campaign_name}"` : "A campaign"
    let escalatedThis = false
    for (const uid of adminIds) {
      const { error } = await svc.from("notifications").insert({
        user_id: uid,
        brokerage_id: brokerageId,
        type: "campaign_stuck",
        title: msg.title,
        body: recoverError
          ? `${name}: your AI team tried to relaunch it but couldn't — ${recoverError} Fix that and it'll go out.`
          : `${name}: ${msg.body}`,
        entity_type: "marketing_campaign",
        entity_id: c.id,
        priority: "medium",
        is_read: false,
      })
      if (!error) escalatedThis = true
    }
    if (escalatedThis) result.escalated++
  }

  return result
}
