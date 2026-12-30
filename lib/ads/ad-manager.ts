/**
 * lib/ads/ad-manager.ts
 *
 * Wave 41 — the ADS MANAGER. A distinct manager that watches paid-ad performance
 * and PROPOSES spend actions (launch / pause / shift budget / scale a winning
 * creative) into the Command Center. Money moves only after a human approves AND
 * a hard, server-enforced spend cap clears.
 *
 * Three release-blocking controls (ai-compliance eval skill — autonomous money
 * movement):
 *   1. SCOPE: zero autonomous spend. Every spend action is proposed → a human
 *      stamps approved_by → executeAdManagerAction runs it. Nothing self-fires.
 *      WAVE 108 (108F, owner: "Ads may shift ≤10% of monthly budget between proven
 *      campaigns"): the ONE exception is executeAutonomousBudgetShift below — a
 *      REALLOCATION (never new spend) between two live campaigns whose difference is
 *      statistically PROVEN, only after lib/kernel/autonomy-budgets.ts
 *      consumeAutonomyEnvelope("ads_budget_shift") consumed the tenant's envelope
 *      (default 0% = still zero autonomous spend), through the SAME handler and caps.
 *   2. HARD CAP: the agent can never set a daily budget above MAX_AD_DAILY_BUDGET
 *      or scale beyond MAX_SCALE_MULTIPLE — enforced at EXECUTION, not just in the
 *      proposal, so an approved-but-oversized action is still clamped/refused.
 *   3. REWARD ALIGNMENT: scale/pause decisions key ONLY on real outcomes
 *      (cost_per_lead, leads) — NEVER vanity metrics (impressions, ctr). The pure
 *      evaluator encodes this so it is auditable + unit-tested.
 */
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { AGENT_ACTION_APPROVER_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { isMachineActorSeat } from "@/lib/platform/platform-staff-roster"
import { TV_AD_CAMPAIGN_PLATFORMS } from "@/lib/integrations/ad-campaign-vocabulary"

/** The TV connections OTHER than Vibe (wave 146, ruling 8) — Vibe keeps its own branch (its launch path predates the
 *  router and stays unchanged); these two launch through the ONE TV router. Derived, never re-spelled (§6). */
const TV_CONNECTION_PLATFORMS: ReadonlySet<string> = new Set(TV_AD_CAMPAIGN_PLATFORMS.filter((p) => p !== "vibe_ctv"))

// ── Hard guardrails (server-enforced) ───────────────────────────────────────
export const MAX_AD_DAILY_BUDGET_USD = 500     // an action may never set a daily budget above this
export const MAX_SCALE_MULTIPLE      = 2        // a single scale action may at most double the budget

// ── Reward-aligned performance thresholds (REAL outcomes only) ──────────────
export const SCALE_MIN_LEADS   = 3              // a "winner" needs real lead volume…
export const SCALE_MAX_CPL_USD = 50            // …at or below this cost-per-lead
export const PAUSE_MIN_SPEND_USD = 100         // only judge a "loser" after meaningful spend…
export const PAUSE_BAD_CPL_USD   = 200         // …and either no leads or CPL at/above this

export interface CampaignPerf {
  campaignId:   string
  dailyBudget:  number
  spend:        number
  leads:        number
  costPerLead:  number | null   // null when leads === 0
  impressions:  number          // present but DELIBERATELY ignored for decisions
}

export type AdVerdict = "scale" | "pause" | "hold"
export interface AdDecision { campaignId: string; verdict: AdVerdict; reason: string; suggestedDailyBudget?: number }

/**
 * Pure: judge each live campaign by REAL outcomes only. Winners (enough leads at
 * a good cost-per-lead) → propose a bounded scale; losers (real spend with no
 * leads, or a bad cost-per-lead) → propose pause; everything else holds. Vanity
 * metrics (impressions/ctr) never drive a verdict.
 */
export function evaluateAdPerformance(rows: CampaignPerf[]): AdDecision[] {
  return rows.map((r) => {
    const isWinner = r.leads >= SCALE_MIN_LEADS && r.costPerLead != null && r.costPerLead > 0 && r.costPerLead <= SCALE_MAX_CPL_USD
    const isLoser  = r.spend >= PAUSE_MIN_SPEND_USD && (r.leads === 0 || (r.costPerLead != null && r.costPerLead >= PAUSE_BAD_CPL_USD))
    if (isWinner) {
      const suggested = clampDailyBudget(Math.round(r.dailyBudget * MAX_SCALE_MULTIPLE), r.dailyBudget)
      return { campaignId: r.campaignId, verdict: "scale", reason: `${r.leads} leads at $${r.costPerLead?.toFixed(0)}/lead — scale budget to $${suggested}/day.`, suggestedDailyBudget: suggested }
    }
    if (isLoser) {
      const why = r.leads === 0 ? `$${r.spend.toFixed(0)} spent, 0 leads` : `cost-per-lead $${r.costPerLead?.toFixed(0)} ≥ $${PAUSE_BAD_CPL_USD}`
      return { campaignId: r.campaignId, verdict: "pause", reason: `${why} — pause to stop the bleed.` }
    }
    return { campaignId: r.campaignId, verdict: "hold", reason: "performance within range — no change." }
  })
}

/** Clamp a proposed daily budget to the hard cap and the per-action scale limit. */
export function clampDailyBudget(proposed: number, currentDaily: number): number {
  const scaleCap = Math.max(currentDaily, 0) * MAX_SCALE_MULTIPLE || MAX_AD_DAILY_BUDGET_USD
  return Math.max(1, Math.min(proposed, scaleCap, MAX_AD_DAILY_BUDGET_USD))
}

// ── Budget pacing (wave 108, lane 108D — the exceptions-first "campaign overspend" reader) ──
//
// ad_performance keeps the LATEST reading per pass, and the connector decides its spend window
// (Meta: insights date_preset=last_30d). A campaign is OVER BUDGET when that spend exceeds
// daily_budget × the window by more than the tolerance. Read-only; the Ads Manager still only
// PROPOSES (a human approves any change to spend).

/** The spend window the connectors report (Meta insights last_30d). */
export const SPEND_WINDOW_DAYS = 30
/** Spend may exceed the daily-budget pace by this share before it is an exception. */
export const OVERSPEND_TOLERANCE = 0.1

export interface BudgetOverrun { campaignId: string; name: string | null; spend: number; budget: number; ratio: number }

/** Pure: spend vs daily_budget × window. Null when within tolerance or the campaign has no budget.
 * @proofSeam exported so scripts/exceptions-first-guard.ts asserts the overrun rule directly. */
export function detectBudgetOverrun(c: { campaignId: string; name: string | null; dailyBudget: number; spend: number }, windowDays = SPEND_WINDOW_DAYS): BudgetOverrun | null {
  const budget = c.dailyBudget * windowDays
  if (!(budget > 0) || !(c.spend > budget * (1 + OVERSPEND_TOLERANCE))) return null
  return { campaignId: c.campaignId, name: c.name, spend: c.spend, budget, ratio: c.spend / budget }
}

/** Live campaigns (optionally one team's) whose latest reported spend overruns the budget pace.
 *  A refused read returns ok:false — never "no overspend".
 *  `opts.now` is the caller's clock (exceptions-first passes its own): a campaign whose newest reading is older than
 *  AD_READING_STALE_AFTER_MS at that instant is NOT judged — a live budget call never acts on a stale reading (wave 159 round
 *  QZ, lane YE, OI-P10-7) — and the blind spot names how many were left unjudged. */
export async function loadCampaignOverruns(
  brokerageId: string,
  opts: { teamId?: string | null; now?: Date } = {},
  client?: ReturnType<typeof createServiceClient>,
): Promise<{ ok: true; overruns: BudgetOverrun[]; blindSpot: string | null } | { ok: false; error: string }> {
  const supabase = client ?? createServiceClient()
  const now = opts.now ?? new Date()
  let q = supabase.from("ad_campaigns").select("id, campaign_name, daily_budget")
    .eq("brokerage_id", brokerageId).in("status", ["live", "launching"]).gt("daily_budget", 0).limit(200)
  if (opts.teamId) q = q.eq("team_id", opts.teamId)
  const { data: camps, error } = await q
  if (error) return { ok: false, error: `ad_campaigns: ${error.message}` }
  const live = (camps ?? []) as Array<{ id: string; campaign_name: string | null; daily_budget: number | null }>
  if (live.length === 0) return { ok: true, overruns: [], blindSpot: null }
  const READ_LIMIT = 1000
  const { data: perf, error: perfErr } = await supabase.from("ad_performance").select("id, ad_campaign_id, spend, captured_at")
    .eq("brokerage_id", brokerageId).in("ad_campaign_id", live.map((c) => c.id))
    .order("captured_at", { ascending: false }).limit(READ_LIMIT)
  if (perfErr) return { ok: false, error: `ad_performance: ${perfErr.message}` }
  // TOMBSTONE (wave 159 round QZ, lane XG, §1.1): a first-row-seen Map kept each campaign's latest spend here — a second spelling
  // of the one ad_performance reduction. Survivor: lib/kernel/ads.ts newestAdReadingPerCampaign (same rule, plus a deterministic
  // tie-break at an equal captured_at).
  const rows = (perf ?? []) as Array<{ id: string; ad_campaign_id: string; spend: number | null; captured_at: string | null }>
  const { newestAdReadingPerCampaign, AD_READING_STALE_AFTER_MS } = await import("@/lib/kernel/ads")
  const newest = newestAdReadingPerCampaign(rows, { now, staleAfterMs: AD_READING_STALE_AFTER_MS })
  const latest = newest.byCampaign
  const overruns = live.flatMap((c) => {
    const reading = latest.get(String(c.id))
    if (!reading || newest.stale.has(String(c.id))) return []
    const o = detectBudgetOverrun({ campaignId: c.id, name: c.campaign_name, dailyBudget: Number(c.daily_budget ?? 0), spend: Number(reading.spend ?? 0) })
    return o ? [o] : []
  })
  const unread = live.filter((c) => !latest.has(String(c.id))).length
  // The bound is SAID: a live campaign whose newest reading fell past it is not one with "no reading yet".
  const cut = rows.length >= READ_LIMIT
  const stale = live.filter((c) => newest.stale.has(String(c.id))).length
  return { ok: true, overruns, blindSpot: `spend window as each connector reports it (Meta last_${SPEND_WINDOW_DAYS}d)${unread ? ` · ${unread} live campaign${unread === 1 ? "" : "s"} ${cut ? `with no reading among the newest ${READ_LIMIT.toLocaleString("en-US")} read` : "with no performance reading yet"}` : ""}${stale ? ` · ${stale} live campaign${stale === 1 ? "" : "s"} not judged: not updated in the last ${AD_READING_STALE_AFTER_MS / 3_600_000} hours` : ""}` }
}

// ── Proposer — reads performance, proposes into the Command Center ──────────

export interface ProposeAdsResult {
  scanned: number
  proposed: number
  /** Live campaigns whose newest reading is stale (older than AD_READING_STALE_AFTER_MS at `now`) — skipped, never judged. */
  staleSkipped: number
}

/**
 * For a brokerage's LIVE campaigns, roll up the latest performance and propose
 * scale/pause actions (idempotent — one open action per campaign per type).
 * Pure verdict logic + a thin DB layer. Best-effort per campaign.
 */
export async function proposeAdOptimizations(
  brokerageId: string,
  client?: ReturnType<typeof createServiceClient>,
  now: Date = new Date(),
): Promise<ProposeAdsResult> {
  const supabase = client ?? createServiceClient()

  const { data: campaigns } = await supabase
    .from("ad_campaigns")
    .select("id, campaign_name, daily_budget, status")
    .eq("brokerage_id", brokerageId)
    .in("status", ["live", "launching"])
  const live = (campaigns ?? []) as Array<{ id: string; campaign_name: string | null; daily_budget: number | null; status: string }>
  if (live.length === 0) return { scanned: 0, proposed: 0, staleSkipped: 0 }

  const perfs: CampaignPerf[] = []
  let staleSkipped = 0
  // TOMBSTONE (wave 159 round QZ, lane XG, §1.1): `.limit(1).maybeSingle()` picked the latest snapshot here — a second spelling of
  // the one ad_performance reduction, which left a tie at the newest captured_at to the database and read no tenant and no error.
  // Survivor: lib/kernel/ads.ts newestAdReadingPerCampaign; the read is pinned to the tenant and a refused one skips the campaign.
  // A STALE reading (wave 159 round QZ, lane YE, OI-P10-7) — older than AD_READING_STALE_AFTER_MS at the caller's `now` — is
  // never scaled or paused on: the campaign is skipped and counted.
  const { newestAdReadingPerCampaign, AD_READING_TIE_WINDOW, AD_READING_STALE_AFTER_MS } = await import("@/lib/kernel/ads")
  for (const c of live) {
    // Latest performance snapshot for the campaign.
    const { data: perf, error: perfErr } = await supabase
      .from("ad_performance")
      .select("id, ad_campaign_id, spend, impressions, leads, cost_per_lead, captured_at")
      .eq("ad_campaign_id", c.id)
      .eq("brokerage_id", brokerageId)
      .order("captured_at", { ascending: false })
      .limit(AD_READING_TIE_WINDOW)
    if (perfErr) { console.error("[ad-manager] ad_performance read refused:", perfErr.message); continue }
    const newest = newestAdReadingPerCampaign((perf ?? []) as Array<{ id: string; ad_campaign_id: string; captured_at: string | null; spend?: number; impressions?: number; leads?: number; cost_per_lead?: number | null }>, { now, staleAfterMs: AD_READING_STALE_AFTER_MS })
    const p = newest.byCampaign.get(String(c.id)) ?? null
    if (!p) continue
    if (newest.stale.has(String(c.id))) { staleSkipped++; continue }
    perfs.push({
      campaignId: c.id, dailyBudget: Number(c.daily_budget ?? 0), spend: Number(p.spend ?? 0),
      leads: Number(p.leads ?? 0), costPerLead: p.cost_per_lead == null ? null : Number(p.cost_per_lead),
      impressions: Number(p.impressions ?? 0),
    })
  }

  const decisions = evaluateAdPerformance(perfs)
  let proposed = 0
  for (const d of decisions) {
    if (d.verdict === "hold") continue
    const actionType = d.verdict === "scale" ? "scale_ad_creative" : "pause_ad_campaign"
    // Idempotent — skip if an open action of this type already exists for the campaign.
    const { data: existing } = await supabase
      .from("ad_manager_actions")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .eq("action_type", actionType)
      .contains("action_input", { campaign_id: d.campaignId })
      .in("status", ["proposed", "approved", "executing"])
      .maybeSingle()
    if (existing) continue
    const input: Record<string, unknown> = { campaign_id: d.campaignId }
    if (d.verdict === "scale" && d.suggestedDailyBudget) input.new_daily_budget = d.suggestedDailyBudget
    const { error } = await supabase.from("ad_manager_actions").insert({
      brokerage_id: brokerageId, action_type: actionType, action_input: input,
      rationale: d.reason, status: "proposed",
    })
    if (!error) proposed++
  }
  return { scanned: perfs.length, proposed, staleSkipped }
}

// ── Launch proposer — approved-but-unlaunched campaigns get a launch proposal ─

export interface ProposeLaunchesResult { candidates: number; proposed: number }

/**
 * THE LAUNCH HALF OF THE LOOP. `executeAdManagerAction` could launch a campaign
 * for a year, but nothing PROPOSED launches except two manager signals
 * (content_winner / video_ready), so a campaign an agent had approved with an
 * approved creative sat until someone found the button. Now, per sweep:
 *   • Meta/Google: status 'approved' + ≥1 approved creative + ad account
 *     connected → propose launch_ad_campaign.
 *   • Streaming TV: a vibe_ctv 'draft' with a creative video + the brokerage's
 *     Vibe credential connected → propose launch_ad_campaign.
 *   • ChatGPT: never proposed for API launch (no API) — the lane surfaces the
 *     package in its own UI instead.
 * Idempotent: one open launch action per campaign. Money still moves only after
 * a human approves the action and the spend cap clears at execution.
 */
export async function proposeAdLaunches(
  brokerageId: string,
  client?: ReturnType<typeof createServiceClient>,
): Promise<ProposeLaunchesResult> {
  const supabase = client ?? createServiceClient()
  const { data, error } = await supabase
    .from("ad_campaigns")
    .select("id, platform, status, daily_budget, targeting_config, campaign_name")
    .eq("brokerage_id", brokerageId)
    .in("status", ["approved", "draft"])
  if (error) {
    console.error("[ad-manager] launch-candidate read refused:", error.message)
    return { candidates: 0, proposed: 0 }
  }
  // A draft is a launch candidate ONLY on the streaming-TV lane (its approval
  // is the action itself); every other platform must be 'approved' first.
  const rows = ((data ?? []) as Array<{ id: string; platform: string; status: string; daily_budget: number | null; targeting_config: Record<string, unknown> | null; campaign_name: string | null }>)
    .filter((c) => c.status === "approved" || ((c.platform === "vibe_ctv" || c.platform === "chatgpt") && c.status === "draft") || (TV_CONNECTION_PLATFORMS.has(c.platform) && c.status === "draft"))
  if (rows.length === 0) return { candidates: 0, proposed: 0 }

  let vibeConnected: boolean | null = null
  let proposed = 0
  for (const c of rows) {
    if (Number(c.daily_budget ?? 0) <= 0) continue
    // DG-07 (wave 159, lane Y10 — G159-N21, THE SCHEDULE DOOR): a TV spot still targeting ZIP codes, or a corrected version
    // without its own approval of its current revision, is never proposed for launch — the person approving the proposal
    // would be approving a broadcast every provider door refuses. The same check the launch doors ask (ctvLaunchPolicyCheck).
    if (c.platform === "vibe_ctv" || TV_CONNECTION_PLATFORMS.has(c.platform)) {
      const { ctvLaunchPolicyCheck } = await import("@/lib/ads/ctv-campaign")
      const policy = await ctvLaunchPolicyCheck({ campaignId: c.id, brokerageId, client: supabase })
      if (!policy.ok) continue
    }
    let ready = false
    let why = ""
    if (c.platform === "chatgpt") {
      // A ChatGPT draft launches through the OpenAI Advertiser API once its
      // copy is approved in the one queue and the Ads API key is connected.
      const { count } = await supabase.from("ad_creative_variations").select("id", { count: "exact", head: true })
        .eq("ad_campaign_id", c.id).eq("approval_status", "approved")
      if ((count ?? 0) === 0) continue
      const { isAdPlatformConnected } = await import("@/lib/ads/connection-status")
      ready = (await isAdPlatformConnected(brokerageId, "chatgpt", supabase)).connected
      why = `ChatGPT campaign "${c.campaign_name ?? c.id}" has approved copy and the OpenAI Ads key is connected — launch it at $${Number(c.daily_budget).toFixed(0)}/day.`
    } else if (c.platform === "vibe_ctv") {
      if (!c.targeting_config?.creative_video_url) continue
      if (vibeConnected === null) {
        const { isVibeConfigured } = await import("@/lib/providers/vibe")
        vibeConnected = await isVibeConfigured(brokerageId)
      }
      ready = vibeConnected === true
      why = `Streaming-TV spot "${c.campaign_name ?? c.id}" is staged with a TV-ready video and the Vibe account is connected — launch it at $${Number(c.daily_budget).toFixed(0)}/day.`
    } else if (TV_CONNECTION_PLATFORMS.has(c.platform)) {
      // The two other TV connections (wave 146, ruling 8): same staged-draft rule as Vibe — the approval of THIS
      // action is the human gate, the connector's publish re-runs the broadcast gate, and the account must be connected.
      if (!c.targeting_config?.creative_video_url) continue
      const { isAdPlatformConnected } = await import("@/lib/ads/connection-status")
      ready = (await isAdPlatformConnected(brokerageId, c.platform, supabase)).connected
      why = `Streaming-TV spot "${c.campaign_name ?? c.id}" is staged on ${c.platform} with a TV-ready video and the account is connected — launch it at $${Number(c.daily_budget).toFixed(0)}/day.`
    } else {
      const { count } = await supabase.from("ad_creative_variations").select("id", { count: "exact", head: true })
        .eq("ad_campaign_id", c.id).eq("approval_status", "approved")
      if ((count ?? 0) === 0) continue
      const { isAdPlatformConnected } = await import("@/lib/ads/connection-status")
      ready = (await isAdPlatformConnected(brokerageId, c.platform, supabase)).connected
      why = `"${c.campaign_name ?? c.id}" is approved with an approved creative and the ${c.platform} ad account is connected — launch it at $${Number(c.daily_budget).toFixed(0)}/day.`
    }
    if (!ready) continue
    const { data: existing } = await supabase
      .from("ad_manager_actions").select("id")
      .eq("brokerage_id", brokerageId).eq("action_type", "launch_ad_campaign")
      .contains("action_input", { campaign_id: c.id })
      .in("status", ["proposed", "approved", "executing"])
      .maybeSingle()
    if (existing) continue
    const { error: insErr } = await supabase.from("ad_manager_actions").insert({
      brokerage_id: brokerageId, action_type: "launch_ad_campaign",
      action_input: { campaign_id: c.id, platform: c.platform, source: "launch_sweep" },
      rationale: why, status: "proposed", proposed_at: new Date().toISOString(),
    })
    if (!insErr) proposed++
  }
  return { candidates: rows.length, proposed }
}

// ── Executor — runs an approved action under the hard spend cap ─────────────

export interface AdActionResult { status: "succeeded" | "failed" | "skipped"; result: Record<string, unknown> }

/** Execute an approved ad action. Claims the row (stamps approved_by), runs the
 *  handler under the spend cap, records the outcome. Never self-fires.
 *
 *  `executed_at` is stamped on COMPLETION, not on claim — it used to be set in
 *  the same update as `status: "executing"`, which made stuck-ad-action-reaper's
 *  whole reason for existing unreachable: the reaper looks for status IN
 *  (approved, executing) AND executed_at IS NULL to catch a launch that crashed
 *  mid-handler, but a row could never be "executing" with executed_at null — the
 *  two were always written together. The guard could not see the failure it was
 *  built to catch (CLAUDE.md §2 — a guard that cannot see the code it judges is
 *  worse than no guard). Moving the stamp to the final update below makes
 *  "executing, executed_at still null" the real, catchable signature of a crash
 *  between claim and completion. */
export async function executeAdManagerAction(actionId: string, approverUserId: string): Promise<AdActionResult> {
  const svc = createServiceClient()
  const { data: claimed, error: actionClaimErr } = await svc.from("ad_manager_actions")
    .update({ status: "executing", approved_at: new Date().toISOString(), approved_by: approverUserId })
    .eq("id", actionId)
    .in("status", ["proposed", "approved"])
    .select("brokerage_id, action_type, action_input")
    .single()
  if (actionClaimErr) console.error(`[ad-manager] action claim refused: ${actionClaimErr.message}`)
  if (!claimed) return { status: "skipped", result: { reason: "not in proposed/approved state" } }
  const row = claimed as { brokerage_id: string; action_type: string; action_input: Record<string, unknown> }

  let outcome: AdActionResult
  try {
    outcome = await runAdHandler(row.action_type, row.brokerage_id, row.action_input, svc, approverUserId)
  } catch (e) {
    outcome = { status: "failed", result: { error: (e as Error).message } }
  }
  const { error: actionOutcomeErr } = await svc.from("ad_manager_actions").update({ status: outcome.status, result: outcome.result, executed_at: new Date().toISOString() }).eq("id", actionId)
  if (actionOutcomeErr) console.error(`[ad-manager] action outcome NOT recorded: ${actionOutcomeErr.message}`)
  return outcome
}

/** WHY this seat may not release ad spend, or null. One bar for the card and the queue; an AI seat never releases. */
async function adReleaseRefusal(svc: ReturnType<typeof createServiceClient>, brokerageId: string, userId: string): Promise<string | null> {
  const { data, error } = await svc.from("users").select("user_type, platform_role").eq("id", userId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return `your seat could not be read (${error.message})`
  const u = data as { user_type?: string | null; platform_role?: string | null } | null
  if (!u) return "you are not a member of this brokerage"
  const { data: brk, error: brkErr } = await svc.from("brokerages").select("ai_isa_system_user_id").eq("id", brokerageId).maybeSingle()
  if (brkErr) return `the brokerage could not be read (${brkErr.message})`
  if (isMachineActorSeat(u.user_type, u.platform_role) || (brk as { ai_isa_system_user_id?: string | null } | null)?.ai_isa_system_user_id === userId) return "an AI seat cannot release ad spend"
  return AGENT_ACTION_APPROVER_USER_TYPES.has(String(u.user_type)) ? null : "only your broker can release this spend"
}

/** THE ONE LAUNCH DOOR for a person's own click: the same gates the approved manager action runs. The dashboard button used to
 *  flip the row to 'launching' with nothing assembled, so it was never published. */
export async function launchCampaignAsApprover(
  brokerageId: string, campaignId: string, approverUserId: string, client?: ReturnType<typeof createServiceClient>,
): Promise<AdActionResult> {
  return runAdHandler("launch_ad_campaign", brokerageId, { campaign_id: campaignId }, client ?? createServiceClient(), approverUserId)
}

async function runAdHandler(
  action: string, brokerageId: string, input: Record<string, unknown>, svc: ReturnType<typeof createServiceClient>,
  approverUserId: string | null = null,
): Promise<AdActionResult> {
  let campaignId = String(input.campaign_id ?? "")
  // A `video_ready` proposal (lib/kernel/manager-signals.ts ads_manager:video_ready)
  // carries a video_project_id and NO campaign — it used to fail here with
  // "campaign_id required" every time, so the Asset Manager → Ads Manager
  // handoff was a writer with no reader. The approved proposal now STAGES the
  // streaming-TV draft from that render (geo from the listing, autonomous
  // budget) and launches it below like any other vibe_ctv campaign.
  if (!campaignId && action === "launch_ad_campaign" && input.video_project_id) {
    const { stageCtvCampaignForVideo } = await import("@/lib/ads/ctv-campaign")
    const staged = await stageCtvCampaignForVideo({ brokerageId, videoProjectId: String(input.video_project_id), client: svc })
    if (!staged.ok || !staged.campaignId) return { status: "failed", result: { error: `could not stage a TV campaign from the video: ${staged.reason}` } }
    campaignId = staged.campaignId
    // Record the staged campaign on the action so the ledger names it.
    input.campaign_id = campaignId
  }
  // A `content_winner` proposal (ads_manager:content_winner) carries the winning
  // post and no campaign either — it failed the same way. On approval it STAGES
  // the paid campaign from the post (lib/ads/promote-post.ts): compliance-first
  // creative in the one approval queue, then the ordinary Meta launch gates.
  if (!campaignId && action === "launch_ad_campaign" && input.post_id) {
    const { stageCampaignFromSocialPost } = await import("@/lib/ads/promote-post")
    const staged = await stageCampaignFromSocialPost({ brokerageId, postId: String(input.post_id), client: svc })
    if (!staged.ok || !staged.campaignId) return { status: "failed", result: { error: `could not stage a paid campaign from the post: ${staged.reason}` } }
    campaignId = staged.campaignId
    input.campaign_id = campaignId
    if (!staged.alreadyStaged) {
      // The creative is a DRAFT until a human approves the words; say so
      // rather than fall through to "campaign is draft, must be approved".
      return { status: "skipped", result: { campaign_id: campaignId, creative_id: staged.creativeId, reason: "paid campaign staged from the winning post — approve the creative in the ad approval queue, then approve the campaign to launch" } }
    }
  }
  if (!campaignId) return { status: "failed", result: { error: "campaign_id required" } }
  const { data: c } = await svc.from("ad_campaigns").select("id, brokerage_id, status, daily_budget, platform, targeting_config").eq("id", campaignId).maybeSingle()
  const campaign = c as { id: string; brokerage_id: string; status: string; daily_budget: number | null; platform: string; targeting_config: Record<string, unknown> | null } | null
  if (!campaign) return { status: "failed", result: { error: "campaign not found" } }
  if (campaign.brokerage_id !== brokerageId) return { status: "failed", result: { error: "campaign outside brokerage" } }
  const currentDaily = Number(campaign.daily_budget ?? 0)

  switch (action) {
    case "launch_ad_campaign": {
      if (!approverUserId) return { status: "skipped", result: { reason: "launching an ad needs a person's approval" } }
      const unfit = await adReleaseRefusal(svc, brokerageId, approverUserId)
      if (unfit) return { status: "skipped", result: { reason: unfit } }
      // ── Streaming TV (Vibe.co) ──────────────────────────────────────────
      // The creative is the rendered video on the staged row, not an
      // ad_creative_variations row; the connection is the Connection OS's
      // 'vibe' credential, not platform_credentials; and the publish is the
      // real Vibe chain. The human gate is the approval of THIS action.
      if (campaign.platform === "vibe_ctv") {
        if (!["draft", "approved"].includes(campaign.status)) return { status: "skipped", result: { reason: `campaign is ${campaign.status}, nothing to launch` } }
        if (currentDaily > MAX_AD_DAILY_BUDGET_USD) return { status: "failed", result: { error: `daily budget $${currentDaily} exceeds cap $${MAX_AD_DAILY_BUDGET_USD}` } }
        const { launchCtvCampaignOnVibe } = await import("@/lib/ads/ctv-campaign")
        const r = await launchCtvCampaignOnVibe({ campaignId, brokerageId, actorUserId: null, launchedVia: "ads_manager", client: svc })
        if (!r.dispatched) {
          // not connected / unreadable / Vibe refused: the row stays draft and
          // the manual vibe.co + Mark-as-launched path remains. Honest skip.
          return { status: "skipped", result: { campaign_id: campaignId, reason: r.reason } }
        }
        return { status: "succeeded", result: { campaign_id: campaignId, status: "live", external_campaign_id: r.vibeCampaignId, launched_via: "ads_manager" } }
      }
      // ── ChatGPT Ads (OpenAI Advertiser API) ─────────────────────────────
      // The copy is the APPROVED creative in the one queue; the connection is
      // the Ads API key (provider 'openai_ads'); the publish is the real chain
      // (geo lookup → upload → campaign → ad group → ad → activate). The human
      // gate is the approval of THIS action. Not connected → honest skip; the
      // staged package + ads.openai.com by hand remains.
      if (campaign.platform === "chatgpt") {
        if (!["draft", "approved"].includes(campaign.status)) return { status: "skipped", result: { reason: `campaign is ${campaign.status}, nothing to launch` } }
        if (currentDaily > MAX_AD_DAILY_BUDGET_USD) return { status: "failed", result: { error: `daily budget $${currentDaily} exceeds cap $${MAX_AD_DAILY_BUDGET_USD}` } }
        const { launchChatgptCampaignOnOpenai } = await import("@/lib/ads/chatgpt-campaign")
        const r = await launchChatgptCampaignOnOpenai({ campaignId, brokerageId, actorUserId: null, launchedVia: "ads_manager", client: svc })
        if (!r.dispatched) return { status: "skipped", result: { campaign_id: campaignId, reason: r.reason } }
        return { status: "succeeded", result: { campaign_id: campaignId, status: "live", external_campaign_id: r.openaiCampaignId, review_status: r.reviewStatus ?? null, launched_via: "ads_manager" } }
      }
      // ── The two other TV connections (GroundTruth / StackAdapt — wave 146, ruling 8) ──
      // Same shape as Vibe: the staged TV master is the creative, the human gate is the approval of THIS action, and
      // the ONE TV router publishes through the connector whose publish re-runs the broadcast gate first.
      if (TV_CONNECTION_PLATFORMS.has(campaign.platform)) {
        if (!["draft", "approved"].includes(campaign.status)) return { status: "skipped", result: { reason: `campaign is ${campaign.status}, nothing to launch` } }
        if (currentDaily > MAX_AD_DAILY_BUDGET_USD) return { status: "failed", result: { error: `daily budget $${currentDaily} exceeds cap $${MAX_AD_DAILY_BUDGET_USD}` } }
        const { launchTvCampaign } = await import("@/lib/ads/ctv-campaign")
        const r = await launchTvCampaign({ campaignId, brokerageId, actorUserId: null, launchedVia: "ads_manager", client: svc })
        if (!r.dispatched) return { status: "skipped", result: { campaign_id: campaignId, reason: r.reason } }
        return { status: "succeeded", result: { campaign_id: campaignId, status: "live", external_campaign_id: r.externalCampaignId ?? null, platform: campaign.platform, launched_via: "ads_manager" } }
      }
      if (campaign.status !== "approved") return { status: "skipped", result: { reason: `campaign is ${campaign.status}, must be approved` } }
      // Must have at least one APPROVED creative before any spend.
      const { count } = await svc.from("ad_creative_variations").select("id", { count: "exact", head: true })
        .eq("ad_campaign_id", campaignId).eq("approval_status", "approved")
      if ((count ?? 0) === 0) return { status: "skipped", result: { reason: "no approved creative — cannot launch" } }
      // THE APPROVED VERSION IS WHAT PUBLISHES (wave 146, lane 146E — owner ruling 9 + contract C4's version ledger;
      // closes 145Z's "the launched ad has no publication check against its final"). Each approved creative's copy must
      // be the final a person approved (lib/marketing/humanize-final.ts checkDistributionPublication) — an edit after
      // staging is re-audited for what no approval waives (fair housing, prohibited words, carried disclosures). A
      // refused read of the version ledger refuses the launch (fail closed).
      {
        const { data: approvedCreatives, error: acErr } = await svc.from("ad_creative_variations").select("id, primary_text")
          .eq("ad_campaign_id", campaignId).eq("brokerage_id", brokerageId).eq("approval_status", "approved")
        if (acErr) return { status: "skipped", result: { reason: `approved creatives could not be read: ${acErr.message}` } }
        const { checkDistributionPublication } = await import("@/lib/marketing/humanize-final")
        for (const cr of (approvedCreatives ?? []) as Array<{ id: string; primary_text: string | null }>) {
          if (!cr.primary_text?.trim()) continue
          const v = await checkDistributionPublication(svc as never, { brokerageId, assetKind: "ad_creative", assetTable: "ad_creative_variations", assetId: cr.id, content: cr.primary_text, approval: { approved: true, by: null, at: null } })
          if (!v.ok) return { status: "skipped", result: { reason: `approved creative ${cr.id} is not publishable as approved: ${v.reason}` } }
        }
      }
      // Provider connection required before spend (business rule #9): no fake launch
      // on a platform with no connected ad account.
      const { isAdPlatformConnected } = await import("@/lib/ads/connection-status")
      const conn = await isAdPlatformConnected(brokerageId, campaign.platform, svc)
      if (!conn.connected) return { status: "skipped", result: { reason: conn.reason ?? "ad platform not connected" } }
      // Hard cap: never launch a campaign whose daily budget exceeds the ceiling.
      if (currentDaily > MAX_AD_DAILY_BUDGET_USD) return { status: "failed", result: { error: `daily budget $${currentDaily} exceeds cap $${MAX_AD_DAILY_BUDGET_USD}` } }
      // Assemble the EXACT provider payload + validate every required param and the
      // Fair Housing rules BEFORE anything reaches the platform. Missing params or a
      // Housing violation blocks the launch with the specific reason.
      const { assembleAdFromCampaign } = await import("@/lib/ads/launch-assembler")
      const { validateAdReadiness, assembleAd } = await import("@/lib/ads/connectors/ad-payload")
      const asm = await assembleAdFromCampaign(campaignId, svc)
      if (!asm.ok || !asm.input) return { status: "skipped", result: { reason: asm.error ?? "could not assemble ad" } }
      const readiness = validateAdReadiness(asm.input)
      if (!readiness.ready) return { status: "skipped", result: { reason: "ad not ready to publish", missing: readiness.missing, violations: readiness.violations } }
      // Store the assembled provider structure; flip to 'launching'. The publisher
      // (ad-publish, async) makes the real Meta/Google create calls and flips to live.
      const assembled = assembleAd(asm.input)
      // A refused flip used to report "succeeded" while the campaign never reached
      // the publisher's 'launching' queue.
      const { error: launchErr } = await svc.from("ad_campaigns").update({ status: "launching", targeting_config: { ...(campaign.targeting_config ?? {}), assembled_ad: assembled.meta ?? assembled.google, launch_approved_by: approverUserId, launched_at: new Date().toISOString() } }).eq("id", campaignId)
      if (launchErr) return { status: "failed", result: { error: `ad campaign launch refused: ${launchErr.message}` } }
      await sentinelWrite(svc, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({ brokerageId: brokerageId, entityType: "ad_campaign", entityId: campaignId, event: "ad_campaign_launched", actorUserId: null, metadata: { via: "ads_manager" },
 auditOnly: true}).then(k.asWriteResult)), { table: "lifecycle_events", flow: "ad_campaign_launched_echo", brokerageId, reason: "lifecycle echo after the launch flip landed" })
      return { status: "succeeded", result: { campaign_id: campaignId, status: "launching", validated: true } }
    }
    case "pause_ad_campaign":
      // A refused pause reported "succeeded" while the campaign kept SPENDING; wave 160 F5: the pause is the platform's.
      return pauseAdCampaignAtProvider(brokerageId, campaignId, svc)
    case "shift_ad_budget":
    case "scale_ad_creative": {
      const requested = Number(input.new_daily_budget ?? 0)
      if (!(requested > 0)) return { status: "failed", result: { error: "new_daily_budget required" } }
      // HARD CAP enforced at execution — clamp to the ceiling + scale limit even if
      // the proposal (or an edited approval) asked for more.
      const applied = clampDailyBudget(requested, currentDaily)
      const { error: budgetErr } = await svc.from("ad_campaigns").update({ daily_budget: applied }).eq("id", campaignId)
      if (budgetErr) return { status: "failed", result: { error: `ad budget change refused: ${budgetErr.message}` } }
      return { status: "succeeded", result: { campaign_id: campaignId, requested_daily_budget: requested, applied_daily_budget: applied, capped: applied < requested } }
    }
    default:
      return { status: "failed", result: { error: "unknown ad action_type" } }
  }
}


/**
 * THE ONE PAUSE (wave 160 F5 round 3): the Command Center's pause_ad_campaign and the card's Pause / Cancel scheduled start.
 * The row says 'paused' ONLY after the ad platform's own readback says the campaign is paused. When it cannot be paused there, the
 * row keeps its status and carries the reason (targeting_config.pause_failed) with Try again on the card. A campaign with nothing
 * on the platform yet is stopped here. Tenant-pinned; the caller has already resolved who may ask.
 */
export async function pauseAdCampaignAtProvider(
  brokerageId: string, campaignId: string, client?: ReturnType<typeof createServiceClient>,
): Promise<AdActionResult> {
  const svc = client ?? createServiceClient()
  const read = async () => {
    const { data, error } = await svc.from("ad_campaigns").select("id, platform, status, start_date, targeting_config").eq("id", campaignId).eq("brokerage_id", brokerageId).maybeSingle()
    return { row: data as { id: string; platform: string; status: string; targeting_config: Record<string, any> | null } | null, error }
  }
  const { row, error } = await read()
  if (error) return { status: "failed", result: { error: `ad campaign pause refused: the campaign could not be read (${error.message})` } }
  if (!row) return { status: "failed", result: { error: "campaign not found" } }
  const tc = row.targeting_config ?? {}
  const external = typeof tc.external_campaign_id === "string" && tc.external_campaign_id ? tc.external_campaign_id : null
  const pausable = row.status === "live" || row.status === "launching" || (row.status === "paused" && !!external && !tc.provider_pause_confirmed_at)
  if (!pausable) return { status: "skipped", result: { reason: `campaign is ${row.status}, nothing to pause` } }

  const stopped = { pause_failed: null, provider_activation: null, provider_activation_note: null, activation_step: "cancelled" }
  if (!external) {
    if (row.status !== "launching") return { status: "failed", result: { error: "this campaign has no platform id here, so it cannot be paused from here — pause it in the ad platform's ads manager" } }
    const { data, error: e } = await svc.from("ad_campaigns").update({ status: "paused", targeting_config: { ...tc, ...stopped } })
      .eq("id", campaignId).eq("brokerage_id", brokerageId).eq("status", "launching").select("id")
    return e || !data?.length ? { status: "failed", result: { error: `ad campaign pause refused: ${e?.message ?? "the campaign changed; try again"}` } }
      : { status: "succeeded", result: { campaign_id: campaignId, status: "paused", note: "nothing had been created on the ad platform yet" } }
  }

  const { getConnector, loadConnectorCredential } = await import("./connectors/registry")
  const { adCredentialPlatform } = await import("./connection-status")
  const connector = getConnector(row.platform)
  const cred = connector?.pauseCampaign ? await loadConnectorCredential(brokerageId, adCredentialPlatform(row.platform), svc) : null
  const paused = !connector?.pauseCampaign ? { ok: false as const, reason: "pausing from here is not connected for this platform — pause it in the platform's ads manager" }
    : !cred ? { ok: false as const, reason: "the ad account is not connected — pause it in the platform's ads manager, or reconnect and try again" }
    : await connector.pauseCampaign({ campaignExternalId: external, cred }).catch((e) => ({ ok: false as const, reason: (e as Error).message }))

  const latest = (await read()).row ?? row
  const patch = paused.ok
    ? { status: "paused", targeting_config: { ...(latest.targeting_config ?? {}), ...stopped, provider_pause_confirmed_at: new Date().toISOString() } }
    : { targeting_config: { ...(latest.targeting_config ?? {}), pause_failed: paused.reason } }
  const { data: saved, error: saveErr } = await svc.from("ad_campaigns").update(patch).eq("id", campaignId).eq("brokerage_id", brokerageId).select("id")
  if (saveErr || !saved?.length) return { status: "failed", result: { error: `${paused.ok ? "the platform paused it but that was not recorded" : paused.reason}: ${saveErr?.message ?? "no row matched"}` } }
  return paused.ok
    ? { status: "succeeded", result: { campaign_id: campaignId, status: "paused", confirmed_by_platform: true } }
    : { status: "failed", result: { campaign_id: campaignId, error: `not paused — it may still be running: ${paused.reason}` } }
}

// ── Wave 108F — the envelope-bound autonomous REALLOCATION ──────────────────

export interface AutonomousShiftResult { ok: boolean; shiftedDailyUsd: number; from: { id: string; before: number; after: number } | null; to: { id: string; before: number; after: number } | null; error?: string }

/** PURE — the daily amounts after moving `shift` from one campaign to another under the hard caps (the receiving
 *  side is clamped by clampDailyBudget; the shift shrinks to what it can absorb; a campaign never drops below $1/day).
 * @proofSeam scripts/autonomous-budgeting-guard.ts asserts the reallocation under the caps directly. */
export function planBudgetShift(fromDaily: number, toDaily: number, shift: number): { shift: number; fromAfter: number; toAfter: number } {
  const want = Math.max(0, Math.min(shift, fromDaily - 1))
  const toAfter = clampDailyBudget(toDaily + want, toDaily)
  const moved = Math.max(0, Math.round((toAfter - toDaily) * 100) / 100)
  return { shift: moved, fromAfter: Math.round((fromDaily - moved) * 100) / 100, toAfter: Math.round((toDaily + moved) * 100) / 100 }
}

/**
 * Execute an ENVELOPE-AUTHORISED shift (the caller already consumed autonomy_budgets' ads_budget_shift envelope):
 * two ad_manager_actions rows (shift_ad_budget, approved_by NULL = autonomous, rationale names the policy ref) run
 * through the SAME handler and hard caps as a human-approved shift. Tenant-pinned reads; outcomes recorded.
 */
export async function executeAutonomousBudgetShift(
  svc: ReturnType<typeof createServiceClient>,
  input: { brokerageId: string; fromCampaignId: string; toCampaignId: string; dailyShiftUsd: number; policyRef: string; reason: string },
): Promise<AutonomousShiftResult> {
  const fail = (error: string): AutonomousShiftResult => ({ ok: false, shiftedDailyUsd: 0, from: null, to: null, error })
  const { data, error } = await svc.from("ad_campaigns").select("id, brokerage_id, status, daily_budget").eq("brokerage_id", input.brokerageId).in("id", [input.fromCampaignId, input.toCampaignId])
  if (error) return fail(`ad_campaigns read refused: ${error.message}`)
  const rows = (data ?? []) as Array<{ id: string; status: string; daily_budget: number | null }>
  const from = rows.find((r) => r.id === input.fromCampaignId), to = rows.find((r) => r.id === input.toCampaignId)
  if (!from || !to) return fail("both campaigns must belong to this brokerage")
  if (from.status !== "live" || to.status !== "live") return fail("both campaigns must be live")
  const plan = planBudgetShift(Number(from.daily_budget ?? 0), Number(to.daily_budget ?? 0), input.dailyShiftUsd)
  if (!(plan.shift > 0)) return fail("nothing to shift under the hard caps")
  const now = new Date().toISOString()
  const rationale = `AUTONOMOUS (${input.policyRef}): ${input.reason}`.slice(0, 1000)
  const legs: Array<{ id: string; daily: number }> = [{ id: from.id, daily: plan.fromAfter }, { id: to.id, daily: plan.toAfter }]
  for (const leg of legs) {
    const { data: act, error: actErr } = await svc.from("ad_manager_actions").insert({
      brokerage_id: input.brokerageId, action_type: "shift_ad_budget", action_input: { campaign_id: leg.id, new_daily_budget: leg.daily, autonomous: true, policy_ref: input.policyRef },
      rationale, status: "executing", proposed_at: now, approved_at: now, approved_by: null,
    }).select("id").single()
    if (actErr || !act) return fail(`shift action not recorded: ${actErr?.message ?? "no row"}`)
    const outcome = await runAdHandler("shift_ad_budget", input.brokerageId, { campaign_id: leg.id, new_daily_budget: leg.daily }, svc)
    const { error: outErr } = await svc.from("ad_manager_actions").update({ status: outcome.status, result: outcome.result, executed_at: new Date().toISOString() }).eq("id", (act as { id: string }).id)
    if (outErr) console.error(`[ad-manager] autonomous shift outcome NOT recorded: ${outErr.message}`)
    if (outcome.status !== "succeeded") return fail(`shift leg ${leg.id} ${outcome.status}: ${JSON.stringify(outcome.result).slice(0, 200)}`)
  }
  return { ok: true, shiftedDailyUsd: plan.shift, from: { id: from.id, before: Number(from.daily_budget ?? 0), after: plan.fromAfter }, to: { id: to.id, before: Number(to.daily_budget ?? 0), after: plan.toAfter } }
}
