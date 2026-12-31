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
import { adAccountOwnerOf, adCredentialPlatform, adOwnerOfCampaign, resolveAdAccount, type AdPayerLevel } from "./connection-status"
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

  await settleAdLaunchRequests(supabase, brokerageId, undefined, now)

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
  // SCALING is releasing spend, so a payer-paid campaign's scale goes to its payer; a pause stays open to the broker.
  const held = await payerHeldCampaigns(supabase, brokerageId, decisions.filter((d) => d.verdict === "scale").map((d) => d.campaignId))
    .catch((e: Error) => { console.error("[ad-manager]", e.message); return null })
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
    // one that expired unanswered is not filed again for another period (nothing repeats every sweep)
    const { data: lapsed, error: lapsedErr } = await supabase.from("ad_manager_actions").select("action_input")
      .eq("brokerage_id", brokerageId).eq("action_type", actionType).contains("action_input", { campaign_id: d.campaignId }).eq("status", "skipped").limit(50)
    if (lapsedErr || (lapsed ?? []).some((r) => now.getTime() - Date.parse((r as { action_input?: { expired_at?: string } }).action_input?.expired_at ?? "") < AD_REQUEST_EXPIRY_DAYS * 86_400_000)) continue
    if (d.verdict === "scale" && (!held || (held.has(d.campaignId) && !held.get(d.campaignId)!.release_user_id))) continue
    const input: Record<string, unknown> = { campaign_id: d.campaignId, ...(d.verdict === "scale" ? held!.get(d.campaignId) : {}) }
    if (d.verdict === "scale" && d.suggestedDailyBudget) input.new_daily_budget = d.suggestedDailyBudget
    const { error } = await supabase.from("ad_manager_actions").insert({
      brokerage_id: brokerageId, action_type: actionType, action_input: input,
      rationale: d.reason, status: "proposed", proposed_at: now.toISOString(),
    })
    if (!error) proposed++
    const payer = d.verdict === "scale" ? held!.get(d.campaignId) : undefined
    if (!error && payer?.release_user_id) await tellPayer(supabase, brokerageId, payer.release_user_id, d.campaignId, payer.campaign_name, d.suggestedDailyBudget ? `daily budget $${d.suggestedDailyBudget}` : "a higher budget")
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
export async function executeAdManagerAction(actionId: string, approverUserId: string, brokerageId: string): Promise<AdActionResult> {
  const svc = createServiceClient()
  // THE CALLER'S TENANT (every session door passes it): another tenant's action id reads nothing, is not settled and is not claimed.
  // A request addressed to one payer is left waiting for them (OI-W160-1): not claimed, so not consumed.
  if (!brokerageId) return { status: "skipped", result: { reason: "no tenant was named, so nothing was run" } }
  const readQueued = () => svc.from("ad_manager_actions").select("brokerage_id, action_type, action_input").eq("id", actionId).eq("brokerage_id", brokerageId).maybeSingle()
  let { data: queued, error: queuedErr } = await readQueued()
  const q = queued as { brokerage_id?: string; action_type?: string; action_input?: { campaign_id?: string } | null } | null
  if (!queuedErr && q?.action_type === "launch_ad_campaign" && q.brokerage_id && q.action_input?.campaign_id) {
    await settleAdLaunchRequests(svc, q.brokerage_id, q.action_input.campaign_id)
    ;({ data: queued, error: queuedErr } = await readQueued())
  }
  if (queuedErr) return { status: "skipped", result: { reason: `the request could not be read: ${queuedErr.message}` } }
  const addressed = (queued as { action_input?: { release_user_id?: string; waits_for?: string; kind?: string; campaign_id?: string } | null } | null)?.action_input
  if (addressed?.release_user_id && addressed.release_user_id !== approverUserId) return { status: "skipped", result: { reason: addressed.waits_for === "your team lead" ? "this is paid from the team's ad account, so only that team's lead can release this spend" : "only the agent whose own ad account pays can release this spend" } }
  if (addressed?.kind && q?.brokerage_id) {
    const { data: c, error } = await svc.from("ad_campaigns").select("platform, agent_user_id, team_id, targeting_config").eq("id", addressed.campaign_id ?? "").eq("brokerage_id", q.brokerage_id).maybeSingle()
    if (error || !c) return { status: "skipped", result: { reason: "the campaign could not be read" } }
    const authority = await adSpendAuthority(svc, q.brokerage_id, approverUserId, c)
    if (!authority.mayRelease) return { status: "skipped", result: { reason: authority.reason ?? `only ${authority.waitsFor} can approve this` } }
  }
  // Another payer's spend: only they release it (asked BEFORE the claim, so a refusal leaves their proposal waiting).
  const { adPayerVerdict } = await import("@/lib/kernel/approval-authority")
  const verdict = await adPayerVerdict(svc, { actionId, userId: approverUserId, brokerageId: q?.brokerage_id ?? "" })
  if (verdict && !verdict.ok) return { status: "skipped", result: { reason: verdict.reason } }
  const { data: claimed, error: actionClaimErr } = await svc.from("ad_manager_actions")
    .update({ status: "executing", approved_at: new Date().toISOString(), approved_by: approverUserId })
    .eq("id", actionId)
    .in("status", ["proposed", "approved"])
    .select("brokerage_id, action_type, action_input")
    .single()
  if (actionClaimErr) console.error(`[ad-manager] action claim refused: ${actionClaimErr.message}`)
  if (!claimed) return { status: "skipped", result: { reason: "not in proposed/approved state" } }
  const claim = claimed as { brokerage_id: string; action_type: string; action_input: Record<string, unknown> }

  let outcome: AdActionResult
  try {
    outcome = await runAdHandler(claim.action_type, claim.brokerage_id, claim.action_input, svc, approverUserId)
  } catch (e) {
    outcome = { status: "failed", result: { error: (e as Error).message } }
  }
  const { error: actionOutcomeErr } = await svc.from("ad_manager_actions").update({ status: outcome.status, result: outcome.result, executed_at: new Date().toISOString() }).eq("id", actionId)
  if (actionOutcomeErr) console.error(`[ad-manager] action outcome NOT recorded: ${actionOutcomeErr.message}`)
  return outcome
}

/** THE ONE LAUNCH DOOR for a person's own click: the same gates the approved manager action runs. The dashboard button used to
 *  flip the row to 'launching' with nothing assembled, so it was never published. */
export async function launchCampaignAsApprover(
  brokerageId: string, campaignId: string, approverUserId: string, client?: ReturnType<typeof createServiceClient>,
): Promise<AdActionResult> {
  return runAdHandler("launch_ad_campaign", brokerageId, { campaign_id: campaignId }, client ?? createServiceClient(), approverUserId)
}

/** Why this may not be recorded as the payer, or null. Fail closed: an owner that cannot be read is not written. */
async function payerOwnerProblem(svc: ReturnType<typeof createServiceClient>, brokerageId: string, payer: { owner_type: string; owner_id: string }): Promise<string | null> {
  if (payer.owner_type === "brokerage") return payer.owner_id === brokerageId ? null : "this ad account is recorded to another brokerage"
  if (payer.owner_type === "team") {
    const { data, error } = await svc.from("teams").select("id, deleted_at").eq("id", payer.owner_id).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return `the team that owns this ad account could not be read (${error.message})`
    return data && !(data as { deleted_at?: string | null }).deleted_at ? null : "the team that owns this ad account is not an active team of this brokerage — reconnect the account"
  }
  const { data: user, error } = await svc.from("users").select("id, deleted_at").eq("id", payer.owner_id).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return `the person who owns this ad account could not be read (${error.message})`
  const { data: agent, error: agentErr } = await svc.from("agents").select("is_active").eq("user_id", payer.owner_id).eq("brokerage_id", brokerageId).maybeSingle()
  if (agentErr) return `the person who owns this ad account could not be read (${agentErr.message})`
  return user && !(user as { deleted_at?: string | null }).deleted_at && (agent as { is_active?: boolean | null } | null)?.is_active !== false
    ? null : "the person who owns this ad account is not an active member of this brokerage — reconnect the account"
}

/**
 * WHOSE MONEY A LAUNCH SPENDS, AND WHO MAY RELEASE IT (ads are brokerage, team or agent level). THE ONE level-aware check: the
 * card, the queue's handler, Try again and the switch-on all ask it. brokerage → AGENT_ACTION_APPROVER_USER_TYPES; team → THAT
 * team's lead only; agent → the account's owner only (OI-W160-1). An AI seat is refused. Fail closed.
 */
export interface AdSpendAuthority {
  level: AdPayerLevel
  waitsFor: "your broker" | "your team lead" | "the agent"
  account: { owner_type: AdPayerLevel; owner_id: string } | null
  payer: { owner_type: AdPayerLevel; owner_id: string; credential_id: string | null; plan_tier: string | null } | null
  mayRelease: boolean
  mayRequest: boolean
  reason?: string
}

export async function adSpendAuthority(
  svc: ReturnType<typeof createServiceClient>, brokerageId: string, userId: string,
  campaign: { platform: string; agent_user_id?: string | null; team_id?: string | null; targeting_config?: unknown },
): Promise<AdSpendAuthority> {
  const out: AdSpendAuthority = { level: "brokerage", waitsFor: "your broker", account: null, payer: null, mayRelease: false, mayRequest: false }
  const no = (reason: string): AdSpendAuthority => ({ ...out, mayRelease: false, reason })
  const { data: me, error: meErr } = await svc.from("users").select("user_type, platform_role").eq("id", userId).eq("brokerage_id", brokerageId).maybeSingle()
  if (meErr) return no(`your seat could not be read (${meErr.message})`)
  if (!me) return no("you are not a member of this brokerage")
  const { data: brk, error: brkErr } = await svc.from("brokerages").select("ai_isa_system_user_id, plan_tier").eq("id", brokerageId).maybeSingle()
  if (brkErr) return no(`the brokerage could not be read (${brkErr.message})`)
  const u = me as { user_type?: string | null; platform_role?: string | null }
  if (isMachineActorSeat(u.user_type, u.platform_role) || (brk as { ai_isa_system_user_id?: string | null } | null)?.ai_isa_system_user_id === userId) return no("an AI seat cannot release ad spend")
  // A solo tenant's one agent IS the brokerage, whatever their seat is typed.
  const approver = AGENT_ACTION_APPROVER_USER_TYPES.has(String(u.user_type)) || (u.user_type === "agent" && (brk as { plan_tier?: string | null } | null)?.plan_tier === "solo_agent")
  if (["facebook", "instagram", "google"].includes(campaign.platform)) {
    const found = await resolveAdAccount(svc, brokerageId, adCredentialPlatform(campaign.platform), adOwnerOfCampaign(campaign))
    if (!found.ok) return no(found.error)
    if (!found.row && adOwnerOfCampaign(campaign).payFromOwn) {
      out.level = "agent"
      out.waitsFor = "the agent"
      return { ...no("Connect your own ad account to start: this ad is paid from it, never from anyone else's."), mayRequest: userId === campaign.agent_user_id }
    }
    if (found.row) {
      const planTier = found.planTier
      out.account = adAccountOwnerOf(found.row, brokerageId)
      const paid = planTier === "solo_agent" || planTier === "team" ? { owner_type: "brokerage" as const, owner_id: brokerageId } : { owner_type: out.account.owner_type, owner_id: out.account.owner_id }
      // owner_id is users.id for an agent (NEVER agents.id — disjoint, CLAUDE.md §3), teams.id for a team, brokerages.id for the
      // brokerage; and it must be an active one of THIS tenant before it is written.
      const wrong = await payerOwnerProblem(svc, brokerageId, paid)
      if (wrong) return no(wrong)
      out.payer = { ...paid, credential_id: found.row.id ?? null, plan_tier: planTier }
    }
  }
  const type = out.account?.owner_type, owner = out.account?.owner_id ?? null
  if (type === "agent" && owner) {
    // AUTHORITY FOLLOWS THE MONEY (OI-W160-1): only the account's owner releases their own money. A broker or team lead
    // keeps pause and creative review, never release.
    out.level = "agent"
    out.waitsFor = "the agent"
    if (userId === owner) return { ...out, mayRelease: true, mayRequest: true }
    return no("this campaign is paid from another agent's own ad account — only that agent can release the spend. You can still pause it and review the ad.")
  }
  if (type === "team" && owner) {
    const { data: team, error } = await svc.from("teams").select("team_lead_id").eq("id", owner).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return no(`the team that owns this ad account could not be read (${error.message})`)
    if (!team) return no("the team that owns this ad account is not a team of this brokerage")
    // The same rule for a team's money (OI-W160-1): only THAT team's lead releases it. The broker may still ask, and pause.
    out.level = "team"
    out.waitsFor = "your team lead"
    return { ...out, mayRelease: (team as { team_lead_id?: string | null }).team_lead_id === userId, mayRequest: true }
  }
  return { ...out, mayRelease: approver, mayRequest: true, ...(approver ? {} : { reason: "only your broker can release this spend" }) }
}

/** A launch request nobody answered in this long is closed, so nothing waits forever. */
const AD_REQUEST_EXPIRY_DAYS = 14

/** THE ONE PERSON a launch request is addressed to (OI-W160-1): the agent or the team lead whose own account pays. `userId` null =
 *  the brokerage pays, so the approver seats' queue. Not ok = it cannot be decided, and nothing is addressed. */
async function soleReleaser(
  svc: ReturnType<typeof createServiceClient>, brokerageId: string,
  campaign: { platform: string; agent_user_id?: string | null; team_id?: string | null; targeting_config?: unknown },
): Promise<{ ok: false } | { ok: true; userId: string | null; waitsFor: "the agent" | "your team lead" | null }> {
  if (!["facebook", "instagram", "google"].includes(campaign.platform)) return { ok: true, userId: null, waitsFor: null }
  const found = await resolveAdAccount(svc, brokerageId, adCredentialPlatform(campaign.platform), adOwnerOfCampaign(campaign))
  if (!found.ok) return { ok: false }
  const at = found.row ? adAccountOwnerOf(found.row, brokerageId) : null
  if (at?.owner_type === "agent") return { ok: true, userId: at.owner_id, waitsFor: "the agent" }
  if (at?.owner_type !== "team") return { ok: true, userId: null, waitsFor: null }
  const { data, error } = await svc.from("teams").select("team_lead_id").eq("id", at.owner_id).eq("brokerage_id", brokerageId).maybeSingle()
  const lead = (data as { team_lead_id?: string | null } | null)?.team_lead_id ?? null
  return error || !lead ? { ok: false } : { ok: true, userId: lead, waitsFor: "your team lead" }
}

/**
 * AN OPEN REQUEST FOLLOWS THE MONEY: when who pays changes it is closed and filed again under the new releaser; one older than
 * AD_REQUEST_EXPIRY_DAYS is closed ('skipped', stamped expired_at) and the asker is told. The sweep never re-files an expired
 * one by itself; a person's press files a new one.
 */
export async function settleAdLaunchRequests(
  svc: ReturnType<typeof createServiceClient>, brokerageId: string, campaignId?: string, now: Date = new Date(),
): Promise<void> {
  let q = svc.from("ad_manager_actions").select("id, action_type, action_input, proposed_at").eq("brokerage_id", brokerageId).eq("status", "proposed")
  if (campaignId) q = q.contains("action_input", { campaign_id: campaignId })
  const { data, error } = await q.limit(200)
  if (error) { console.error("[ad-manager] open ad requests could not be read:", error.message); return }
  for (const r of (data ?? []) as Array<{ id: string; action_type: string; action_input: Record<string, unknown> | null; proposed_at: string | null }>) {
    const input = r.action_input ?? {}
    const { data: c, error: cErr } = await svc.from("ad_campaigns").select("id, campaign_name, platform, agent_user_id, team_id, targeting_config").eq("id", String(input.campaign_id ?? "")).eq("brokerage_id", brokerageId).maybeSingle()
    if (cErr || !c) continue
    const age = r.proposed_at ? now.getTime() - Date.parse(r.proposed_at) : 0
    if (age > AD_REQUEST_EXPIRY_DAYS * 86_400_000) {
      const reason = `expired: nobody approved it in ${AD_REQUEST_EXPIRY_DAYS} days`
      const { error: upErr } = await svc.from("ad_manager_actions").update({ status: "skipped", result: { reason }, action_input: { ...input, expired_at: now.toISOString() } }).eq("id", r.id).eq("brokerage_id", brokerageId).eq("status", "proposed")
      const asker = (input.requested_by as string | undefined) ?? (input.release_user_id as string | undefined) ?? c.agent_user_id
      if (!upErr) await adLoopLedger(svc, brokerageId, "ads.proposal.expire", c.id, { type: r.action_type, kind: input.kind ?? null, action_id: r.id })
      if (!upErr && asker) await tellInApp(svc, brokerageId, [asker], c.id, "ad_spend_approval_reminder", "Your ad request expired", `"${c.campaign_name ?? "A campaign"}" was not approved in ${AD_REQUEST_EXPIRY_DAYS} days, so the request was closed. Nothing was spent. Open Ad campaigns to ask again.`)
      continue
    }
    // unanswered for three days: the broker is told once (the next accountable seat)
    if (age > AD_ESCALATE_AFTER_MS && !input.escalated_at) {
      const { error: stampErr } = await svc.from("ad_manager_actions").update({ action_input: { ...input, escalated_at: now.toISOString() } }).eq("id", r.id).eq("brokerage_id", brokerageId).eq("status", "proposed")
      if (!stampErr) { await escalateAd(svc, brokerageId, c.id, "An ad decision is still waiting", `"${c.campaign_name ?? "A campaign"}" has had a decision waiting for three days. It closes by itself after ${AD_REQUEST_EXPIRY_DAYS} days.`); input.escalated_at = now.toISOString() }
    }
    if (r.action_type !== "launch_ad_campaign") continue
    // a daily reminder to the person it waits for (never twice in a day)
    const today = now.toISOString().slice(0, 10)
    if (age > 86_400_000 && input.reminded_on !== today) {
      const { data: stamped, error: remindErr } = await svc.from("ad_manager_actions").update({ action_input: { ...input, reminded_on: today } }).eq("id", r.id).eq("brokerage_id", brokerageId).eq("status", "proposed").select("id")
      if (remindErr) console.error("[ad-manager] reminder not stamped, so not sent:", remindErr.message)
      const who = !stamped?.length ? [] : typeof input.release_user_id === "string" ? [input.release_user_id]
        : (await adSpendReleasers(svc, brokerageId, c, await adSpendAuthority(svc, brokerageId, String(input.requested_by ?? c.agent_user_id ?? ""), c))).userIds
      if (who.length) { input.reminded_on = today; await tellInApp(svc, brokerageId, who, c.id, "ad_spend_approval_reminder", "Still waiting for your approval", `"${c.campaign_name ?? "A campaign"}" is waiting for you. Nothing is spent until you approve.`) }
    }
    const to = await soleReleaser(svc, brokerageId, c)
    if (!to.ok || (to.userId ?? undefined) === input.release_user_id) continue
    // closed and filed again under the person who can release it now
    const { data: closed, error: closeErr } = await svc.from("ad_manager_actions").update({ status: "skipped", result: { reason: "who pays changed, so the request was filed again" } }).eq("id", r.id).eq("brokerage_id", brokerageId).eq("status", "proposed").select("id")
    if (closeErr || !closed?.length) continue
    const { release_user_id: _old, waits_for: _w, ...rest } = input
    const waits = to.waitsFor ?? "your broker"
    const { error: refileErr } = await svc.from("ad_manager_actions").insert({
      brokerage_id: brokerageId, action_type: "launch_ad_campaign", status: "proposed", proposed_at: now.toISOString(),
      action_input: { ...rest, waits_for: waits, ...(to.userId ? { release_user_id: to.userId } : {}) },
      rationale: `A request to launch "${c.campaign_name ?? c.id}", for ${waits.replace("your ", "the ")} to release. Approving releases the spend.`,
    })
    if (refileErr) console.error("[ad-manager] the request was closed but NOT re-filed:", refileErr.message)
    else if (to.userId) await tellInApp(svc, brokerageId, [to.userId], c.id, "ad_spend_approval_reminder", "Ad spend is waiting for your approval", `"${c.campaign_name ?? "A campaign"}" is waiting for you, and only you can approve it. Open Ad campaigns.`)
  }
}

/** File the request from the card (an agent asks; the payer releases). One open request per campaign. */
export async function requestAdLaunchApproval(
  brokerageId: string, campaignId: string, requestedByUserId: string, client?: ReturnType<typeof createServiceClient>,
  waitsFor: AdSpendAuthority["waitsFor"] = "your broker",
): Promise<{ ok: true; alreadyWaiting: boolean } | { ok: false; error: string }> {
  const svc = client ?? createServiceClient()
  const { data: c, error } = await svc.from("ad_campaigns").select("campaign_name, platform, daily_budget, status, targeting_config")
    .eq("id", campaignId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, error: `The campaign could not be read: ${error.message}` }
  if (!c) return { ok: false, error: "Campaign not found" }
  if (c.status !== "approved" && !(c.status === "paused" && isRetryableActivation(c.targeting_config))) return { ok: false, error: `Cannot launch campaign. Current status is '${c.status}', must be 'approved'` }
  await settleAdLaunchRequests(svc, brokerageId, campaignId)
  const { data: open, error: openErr } = await svc.from("ad_manager_actions").select("id")
    .eq("brokerage_id", brokerageId).eq("action_type", "launch_ad_campaign").contains("action_input", { campaign_id: campaignId })
    .in("status", ["proposed", "approved", "executing"]).limit(1)
  if (openErr) return { ok: false, error: `The approval queue could not be read: ${openErr.message}` }
  if (open?.length) return { ok: true, alreadyWaiting: true }
  const { data: full, error: fullErr } = await svc.from("ad_campaigns").select("platform, agent_user_id, team_id, targeting_config").eq("id", campaignId).eq("brokerage_id", brokerageId).maybeSingle()
  if (fullErr || !full) return { ok: false, error: `The request was not filed: the campaign could not be read` }
  const to = await soleReleaser(svc, brokerageId, full)
  if (!to.ok) return { ok: false, error: "The request was not filed: who can release this spend could not be decided (check the team lead on record)." }
  const { error: insErr } = await svc.from("ad_manager_actions").insert({
    brokerage_id: brokerageId, action_type: "launch_ad_campaign",
    action_input: { campaign_id: campaignId, platform: c.platform, source: "card_request", requested_by: requestedByUserId, waits_for: waitsFor, ...(to.userId ? { release_user_id: to.userId } : {}) },
    rationale: `A request to launch "${c.campaign_name ?? campaignId}" at $${Number(c.daily_budget ?? 0).toFixed(0)}/day, for ${waitsFor.replace("your ", "the ")} to release. Approving releases the spend.`,
    status: "proposed", proposed_at: new Date().toISOString(),
  })
  if (!insErr && to.userId && to.userId !== requestedByUserId) await tellInApp(svc, brokerageId, [to.userId], campaignId, "ad_spend_approval_reminder", "Ad spend is waiting for your approval", `"${c.campaign_name ?? "A campaign"}" is waiting for you, and only you can approve it. Open Ad campaigns.`)
  return insErr ? { ok: false, error: `The request was not filed: ${insErr.message}` } : { ok: true, alreadyWaiting: false }
}

/** WHO CAN RELEASE a waiting spend. `named` only when the records name exactly one person — never a guess between two. */
async function adSpendReleasers(
  svc: ReturnType<typeof createServiceClient>, brokerageId: string,
  campaign: { team_id?: string | null }, spend: AdSpendAuthority,
): Promise<{ userIds: string[]; named: { name: string; role: "broker" | "team lead" | "agent" } | null }> {
  const none = { userIds: [], named: null }
  const role = spend.waitsFor === "the agent" ? "agent" as const : spend.waitsFor === "your team lead" ? "team lead" as const : "broker" as const
  let userIds: string[] = role === "agent" && spend.account?.owner_id ? [spend.account.owner_id] : []
  if (role === "agent" && !userIds.length) return none
  const teamId = spend.level === "team" ? spend.account?.owner_id : campaign.team_id
  if (role === "team lead" && teamId) {
    const { data, error } = await svc.from("teams").select("team_lead_id").eq("id", teamId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return none
    const lead = (data as { team_lead_id?: string | null } | null)?.team_lead_id
    if (lead) userIds = [lead]
  }
  // nobody else can release a team account's money, so nobody else is offered when its team has no lead on record
  if (spend.level === "team" && !userIds.length) return none
  if (!userIds.length) {
    const { resolveOrgRecipients } = await import("@/lib/kernel/org-recipients")
    for (const roles of [...(role === "team lead" ? [["team_lead"]] : []), ["broker", "broker_owner"], ["broker_admin", "admin"]]) {
      userIds = await resolveOrgRecipients(svc as never, brokerageId, { roles, soloFallback: false })
      if (userIds.length) break
    }
  }
  if (userIds.length !== 1) return { userIds, named: null }
  const { data: u, error } = await svc.from("users").select("first_name, last_name").eq("id", userIds[0]).eq("brokerage_id", brokerageId).maybeSingle()
  const name = error || !u ? "" : [u.first_name, u.last_name].filter(Boolean).join(" ")
  return { userIds, named: name ? { name, role } : null }
}

/**
 * THE REMINDER for a filed spend request: the same in-app notifications feed, to the people who can release it, at most once a
 * day per campaign (the action ledger's unique key). Only the person who asked, or the campaign's own agent, may send it.
 * `told` is absent when today's reminder had already gone. The caller resolved the tenant and the seat from the session.
 */
export async function remindAdSpendApprover(
  svc: ReturnType<typeof createServiceClient>, who: { brokerageId: string; userId: string }, campaignId: string, now: Date = new Date(),
): Promise<{ success: boolean; error?: string; told?: number }> {
  const { data: c, error } = await svc.from("ad_campaigns").select("campaign_name, platform, daily_budget, agent_user_id, team_id, targeting_config")
    .eq("id", campaignId).eq("brokerage_id", who.brokerageId).maybeSingle()
  if (error || !c) return { success: false, error: error ? `The campaign could not be read: ${error.message}` : "Campaign not found" }
  const { data: open, error: openErr } = await svc.from("ad_manager_actions").select("action_input")
    .eq("brokerage_id", who.brokerageId).eq("action_type", "launch_ad_campaign").contains("action_input", { campaign_id: campaignId })
    .eq("status", "proposed").limit(1)
  if (openErr) return { success: false, error: `The approval queue could not be read: ${openErr.message}` }
  if (!open?.length) return { success: false, error: "Nothing is waiting for approval on this campaign." }
  const asked = (open[0] as { action_input?: { requested_by?: string } | null }).action_input?.requested_by
  if (who.userId !== asked && who.userId !== c.agent_user_id) return { success: false, error: "Only the person who asked, or the campaign's agent, can send a reminder." }
  const spend = await adSpendAuthority(svc, who.brokerageId, who.userId, c)
  const { userIds } = await adSpendReleasers(svc, who.brokerageId, c, spend)
  if (!userIds.length) return { success: false, error: "Nobody who can approve this spend could be found." }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<{ success: boolean; error?: string; told?: number }>({ brokerageId: who.brokerageId, action: "ads.spend.remind", actor: { type: "user", userId: who.userId }, subject: { type: "ad_campaign", id: campaignId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", idempotencyKey: `ads.spend.remind:${who.brokerageId}:${campaignId}:${now.toISOString().slice(0, 10)}` }, async () => {
    const failed = await tellInApp(svc, who.brokerageId, userIds, campaignId, "ad_spend_approval_reminder", "Ad spend is waiting for your approval", `"${c.campaign_name ?? "A campaign"}" at $${Number(c.daily_budget ?? 0).toFixed(0)}/day is waiting for you. Open Ad campaigns to approve it.`)
    return failed ? { success: false, error: `The reminder was not sent: ${failed}` } : { success: true, told: userIds.length }
  }, { client: svc as never })
}

export async function adPayerOptions(svc: ReturnType<typeof createServiceClient>, who: { brokerageId: string; userId: string }, campaignId: string): Promise<{ own: boolean; team: boolean }> {
  const { data: c, error } = await svc.from("ad_campaigns").select("agent_user_id, team_id, created_by, targeting_config").eq("id", campaignId).eq("brokerage_id", who.brokerageId).maybeSingle()
  if (error || !c) return { own: false, team: false }
  const made = (c.targeting_config ?? {}) as { auto_kind?: unknown; play?: unknown }
  const { data: team } = c.team_id ? await svc.from("teams").select("team_lead_id").eq("id", c.team_id).eq("brokerage_id", who.brokerageId).maybeSingle() : { data: null }
  // OI-W160-12: only the agent, on a campaign the agent made; never a brokerage-made or automatic one
  return { own: c.agent_user_id === who.userId && c.created_by === who.userId && !made.auto_kind && !made.play, team: (team as { team_lead_id?: string | null } | null)?.team_lead_id === who.userId }
}

/** "Pay with my own / the team's ad account" (OI-W160-3). */
export async function setAdPayerChoice(
  svc: ReturnType<typeof createServiceClient>, who: { brokerageId: string; userId: string }, campaignId: string, own: boolean, as: "agent" | "team" = "agent",
): Promise<{ success: boolean; error?: string }> {
  const { data: c, error } = await svc.from("ad_campaigns").select("status, agent_user_id, team_id, created_by, targeting_config").eq("id", campaignId).eq("brokerage_id", who.brokerageId).maybeSingle()
  if (error || !c) return { success: false, error: error ? `The campaign could not be read: ${error.message}` : "Campaign not found" }
  const tc = (c.targeting_config ?? {}) as Record<string, unknown>
  if (as === "team") {
    const { data: team, error: teamErr } = await svc.from("teams").select("team_lead_id").eq("id", c.team_id ?? "").eq("brokerage_id", who.brokerageId).maybeSingle()
    if (teamErr || (team as { team_lead_id?: string | null } | null)?.team_lead_id !== who.userId) return { success: false, error: "Only this campaign's team lead can put it on the team's ad account." }
  } else if (c.agent_user_id !== who.userId || c.created_by !== who.userId || tc.auto_kind || tc.play) return { success: false, error: "You can pay only for an ad you made yourself." }
  if (!["draft", "pending_review", "approved"].includes(c.status) || tc.external_campaign_id) return { success: false, error: "This ad has already been sent, so who pays cannot change." }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<{ success: boolean; error?: string }>({ brokerageId: who.brokerageId, action: "ads.campaign.payer_choice", actor: { type: "user", userId: who.userId }, subject: { type: "ad_campaign", id: campaignId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", detail: { pays: own ? as : "tenant" } }, async () => {
    const { pay_from_own: _was, pay_from_team: _team, ...rest } = tc
    const { data, error: saveErr } = await svc.from("ad_campaigns").update({ targeting_config: !own ? rest : as === "team" ? { ...rest, pay_from_team: c.team_id } : { ...rest, pay_from_own: who.userId } }).eq("id", campaignId).eq("brokerage_id", who.brokerageId).select("id")
    if (saveErr || !data?.length) return { success: false, error: `Nothing was saved: ${saveErr?.message ?? "no row matched"}` }
    await settleAdLaunchRequests(svc, who.brokerageId, campaignId)
    return { success: true }
  }, { client: svc as never })
}

async function tellInApp(svc: ReturnType<typeof createServiceClient>, brokerageId: string, userIds: readonly string[], campaignId: string | null, type: string, title: string, body: string): Promise<string | null> {
  const { error } = await svc.from("notifications").insert(userIds.map((id) => ({
    user_id: id, brokerage_id: brokerageId, type, title: title.slice(0, 200), body: body.slice(0, 480),
    entity_type: "ad_campaign", entity_id: campaignId, priority: "medium", channel: "in_app", is_read: false,
  })))
  if (error) console.error(`[ad-manager] ${type} notice NOT written:`, error.message)
  return error?.message ?? null
}

/** NO ACCOUNT FOR THE DECIDED PAYER (OI-W160-3): tell someone who can connect it, once while unread. Never another card. A solo
 *  tenant's one user may be typed `agent`, so the notice goes to the campaign's own person, never only to broker seats.
 */
async function requestAdAccountConnection(
  svc: ReturnType<typeof createServiceClient>, brokerageId: string,
  campaign: { id: string; platform: string; campaign_name?: string | null; agent_user_id?: string | null; team_id?: string | null; targeting_config?: unknown },
  asking: string | null = null,
): Promise<{ told: number }> {
  if (!["facebook", "instagram", "google"].includes(campaign.platform)) return { told: 0 }
  const { data: prior, error: priorErr } = await svc.from("notifications").select("id").eq("brokerage_id", brokerageId)
    .eq("type", "ad_account_connect_needed").eq("entity_id", campaign.id).eq("is_read", false).limit(1)
  if (priorErr || prior?.length) return { told: 0 }
  const paying = adOwnerOfCampaign(campaign)
  const { data: tenant, error: tierErr } = await svc.from("brokerages").select("plan_tier").eq("id", brokerageId).maybeSingle()
  if (tierErr) return { told: 0 }
  const tier = (tenant as { plan_tier?: string | null } | null)?.plan_tier ?? null
  let ids: string[] = []
  if (tier === "solo_agent" || (tier === "team" && paying.payFromOwn)) ids = [paying.agentUserId ?? asking].filter((x): x is string => !!x)
  else if (paying.payFromTeam || (tier === "team" && paying.teamId)) {
    const { data } = await svc.from("teams").select("team_lead_id").eq("id", paying.teamId ?? "").eq("brokerage_id", brokerageId).maybeSingle()
    ids = [(data as { team_lead_id?: string | null } | null)?.team_lead_id].filter((x): x is string => !!x)
  }
  if (!ids.length) {
    const { resolveOrgRecipients } = await import("@/lib/kernel/org-recipients")
    ids = await resolveOrgRecipients(svc as never, brokerageId, { roles: ["broker", "broker_owner", "broker_admin", "admin"], soloFallback: true })
  }
  // nobody on the roster: the person who asked still hears it
  if (!ids.length && (asking ?? paying.agentUserId)) ids = [String(asking ?? paying.agentUserId)]
  if (!ids.length) return { told: 0 }
  const failed = await tellInApp(svc, brokerageId, ids, campaign.id, "ad_account_connect_needed", "Connect your ad account", `"${campaign.campaign_name ?? "A campaign"}" is ready, but the account that pays for it is not connected. Open Settings, then Connections.`)
  return { told: failed ? 0 : ids.length }
}

const isRetryableActivation = (targetingConfig: unknown) => {
  const tc = (targetingConfig ?? {}) as { provider_activation?: unknown; activation_step?: unknown }
  return tc.provider_activation === "awaiting" && ["held", "failed"].includes(String(tc.activation_step ?? ""))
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
  const { data: c } = await svc.from("ad_campaigns").select("id, brokerage_id, status, daily_budget, platform, targeting_config, agent_user_id, team_id").eq("id", campaignId).maybeSingle()
  const campaign = c as { id: string; brokerage_id: string; status: string; daily_budget: number | null; platform: string; targeting_config: Record<string, unknown> | null; agent_user_id: string | null; team_id: string | null } | null
  if (!campaign) return { status: "failed", result: { error: "campaign not found" } }
  if (campaign.brokerage_id !== brokerageId) return { status: "failed", result: { error: "campaign outside brokerage" } }
  const currentDaily = Number(campaign.daily_budget ?? 0)

  switch (action) {
    case "launch_ad_campaign": {
      if (!approverUserId) return { status: "skipped", result: { reason: "launching an ad needs a person's approval" } }
      const authority = await adSpendAuthority(svc, brokerageId, approverUserId, campaign)
      if (!authority.mayRelease) return { status: "skipped", result: { reason: authority.reason ?? `only ${authority.waitsFor} can release this spend` } }
      if (input.kind === "resume") return resumeAdCampaign(svc, brokerageId, campaignId, approverUserId, authority)
      // TRY AGAIN on a campaign that exists on the platform but was not switched on: due again, under this person.
      if (campaign.status === "paused" && isRetryableActivation(campaign.targeting_config)) {
        const { data: due, error: dueErr } = await svc.from("ad_campaigns")
          .update({ targeting_config: { ...(campaign.targeting_config ?? {}), activation_step: "due", launch_approved_by: approverUserId, payer: authority.payer ?? campaign.targeting_config?.payer } })
          .eq("id", campaignId).eq("brokerage_id", brokerageId).eq("status", "paused").select("id")
        if (dueErr || !due?.length) return { status: "failed", result: { error: dueErr?.message ?? "campaign not found" } }
        const { publishLaunchingCampaigns } = await import("@/lib/ads/launch-assembler")
        await publishLaunchingCampaigns(brokerageId, svc)
        return { status: "succeeded", result: { campaign_id: campaignId, status: "switch_on_tried" } }
      }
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
      if (["facebook", "instagram", "google"].includes(campaign.platform) && !authority.account) {
        await requestAdAccountConnection(svc, brokerageId, { ...campaign, id: campaignId }, approverUserId)
        return { status: "skipped", result: { reason: "the ad account that pays for this campaign is not connected — connect it in Settings → Connections" } }
      }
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
        const { data: approvedCreatives, error: acErr } = await svc.from("ad_creative_variations").select("id, headline, primary_text, description")
          .eq("ad_campaign_id", campaignId).eq("brokerage_id", brokerageId).eq("approval_status", "approved")
        if (acErr) return { status: "skipped", result: { reason: `approved creatives could not be read: ${acErr.message}` } }
        const { checkDistributionPublication } = await import("@/lib/marketing/humanize-final")
        // FAIR HOUSING on every text that will be published, not only the body: headlines, descriptions, the searches and the labels.
        const { data: said, error: saidErr } = await svc.from("ad_campaigns").select("campaign_name, targeting_config").eq("id", campaignId).eq("brokerage_id", brokerageId).maybeSingle()
        if (saidErr) return { status: "skipped", result: { reason: `the campaign's words could not be read: ${saidErr.message}` } }
        const plan = (said?.targeting_config as { ad_plan?: { channel?: { groups?: Array<{ name?: string; keywords: Array<{ text: string }> }> }; copy?: { headlines?: string[]; descriptions?: string[] } } } | null)?.ad_plan
        const texts = [said?.campaign_name, ...((approvedCreatives ?? []) as Array<Record<string, string | null>>).flatMap((cr) => [cr.headline, cr.primary_text, cr.description]),
          ...(plan?.channel?.groups ?? []).flatMap((g) => [g.name, ...g.keywords.map((k) => k.text)]), ...(plan?.copy?.headlines ?? []), ...(plan?.copy?.descriptions ?? [])]
        const { adFairHousingReason } = await import("./ad-plan")
        for (const text of texts) {
          const why = text && !text.startsWith("Presented by ") ? await adFairHousingReason(text) : null
          if (!why) continue
          await escalateAd(svc, brokerageId, campaignId, "Fair housing: an ad was stopped before publishing", `"${String(text).slice(0, 120)}". ${why}`)
          return { status: "skipped", result: { reason: why } }
        }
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
      const { error: launchErr } = await svc.from("ad_campaigns").update({ status: "launching", targeting_config: { ...(campaign.targeting_config ?? {}), assembled_ad: assembled.meta ?? assembled.google, launch_approved_by: approverUserId, launched_at: new Date().toISOString(), payer: authority.payer } }).eq("id", campaignId)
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
      if (input.kind === "keywords") {
        if (!approverUserId) return { status: "skipped", result: { reason: "new keywords need a person's approval" } }
        return applyAdKeywords(svc, brokerageId, campaignId, (input.negatives as string[] | undefined) ?? [], (input.add as string[] | undefined) ?? [])
      }
      const requested = Number(input.new_daily_budget ?? 0)
      if (!(requested > 0)) return { status: "failed", result: { error: "new_daily_budget required" } }
      // HARD CAP enforced at execution — clamp to the ceiling + scale limit even if
      // the proposal (or an edited approval) asked for more.
      const applied = clampDailyBudget(requested, currentDaily)
      // RE-CHECKED AT THE WRITE, fail closed: no budget moves on another payer's ad without that payer.
      const { adSpendReleaser } = await import("@/lib/kernel/approval-authority")
      try {
        const payer = await adSpendReleaser(svc, brokerageId, campaignId)
        if (payer && (!approverUserId || payer.releaseUserId !== approverUserId)) return { status: "failed", result: { error: `only ${payer.waitsFor} can change this ad's budget` } }
      } catch (e) { return { status: "failed", result: { error: (e as Error).message } } }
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
    const { data, error } = await svc.from("ad_campaigns").select("id, platform, status, start_date, targeting_config, agent_user_id, team_id").eq("id", campaignId).eq("brokerage_id", brokerageId).maybeSingle()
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
  const connector = getConnector(row.platform)
  const cred = connector?.pauseCampaign ? await loadConnectorCredential(brokerageId, adCredentialPlatform(row.platform), svc, { credentialId: row.targeting_config?.payer?.credential_id, owner: adOwnerOfCampaign(row) }) : null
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

/**
 * WHO ALONE RELEASES (OI-W160-12): the campaigns somebody other than the tenant pays for, each with that person (the paying
 * agent; a paying team's lead). THE ONE payer filter (lib/lead-assignment/paid-source-owner.ts adSpendCounts). Throws when who
 * paid cannot be read — no money moves on a guess. The rule itself is lib/kernel/approval-authority.ts adSpendReleaser.
 */
async function payerHeldCampaigns(svc: any, brokerageId: string, campaignIds: string[]): Promise<Map<string, { release_user_id?: string; waits_for: string; campaign_name?: string }>> {
  const { adSpendReleaser } = await import("@/lib/kernel/approval-authority")
  const held = new Map<string, { release_user_id?: string; waits_for: string; campaign_name?: string }>()
  for (const id of campaignIds) {
    const who = await adSpendReleaser(svc, brokerageId, id)
    if (who) held.set(id, { campaign_name: who.campaignName, waits_for: who.waitsFor, ...(who.releaseUserId ? { release_user_id: who.releaseUserId } : {}) })
  }
  return held
}

/** A proposal nobody sees is a dead loop: the payer is told in the bell (the `notifications` rail), by campaign and change. */
async function tellPayer(svc: any, brokerageId: string, userId: string, campaignId: string, name: string | undefined, change: string): Promise<void> {
  const { error } = await svc.from("notifications").insert({
    user_id: userId, brokerage_id: brokerageId, type: "ad_payer_proposal", title: `Your ad "${name ?? "campaign"}": a budget change waits for you`.slice(0, 200),
    body: `Proposed: ${change}. Nothing changes until you approve it.`.slice(0, 480), entity_type: "ad_campaign", entity_id: campaignId, priority: "high", channel: "in_app", is_read: false,
  })
  if (error) console.error(`[ad-manager] the payer was NOT told of their proposal: ${error.message}`)
}

/**
 * A budget shift touching a payer-paid campaign moves NOTHING: each such leg becomes a proposal addressed to its payer
 * (release_user_id). executeAdManagerAction and the budget writer in runAdHandler refuse anybody else (approval-authority
 * adPayerVerdict / adSpendReleaser). Returns whether the shift was held.
 */
export async function holdShiftForPayer(svc: any, brokerageId: string, legs: Array<{ id: string; daily: number }>, reason: string): Promise<boolean> {
  const held = await payerHeldCampaigns(svc, brokerageId, legs.map((l) => l.id))
  for (const leg of legs) {
    const who = held.get(leg.id)
    if (!who?.release_user_id) continue
    const open = await svc.from("ad_manager_actions").select("id").eq("brokerage_id", brokerageId).eq("action_type", "shift_ad_budget")
      .contains("action_input", { campaign_id: leg.id }).in("status", ["proposed", "approved", "executing"]).limit(1)
    if (open.error || (open.data ?? []).length) continue
    const { error } = await svc.from("ad_manager_actions").insert({
      brokerage_id: brokerageId, action_type: "shift_ad_budget", action_input: { campaign_id: leg.id, new_daily_budget: leg.daily, ...who },
      rationale: `Your money, your call: ${reason}`.slice(0, 1000), status: "proposed", proposed_at: new Date().toISOString(),
    })
    if (error) console.error(`[ad-manager] payer proposal NOT recorded: ${error.message}`)
    else await tellPayer(svc, brokerageId, who.release_user_id, leg.id, who.campaign_name, `daily budget $${leg.daily}`)
  }
  return held.size > 0
}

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
  const { data, error } = await svc.from("ad_campaigns").select("id, brokerage_id, status, daily_budget, targeting_config").eq("brokerage_id", input.brokerageId).in("id", [input.fromCampaignId, input.toCampaignId])
  if (error) return fail(`ad_campaigns read refused: ${error.message}`)
  const rows = (data ?? []) as Array<{ id: string; status: string; daily_budget: number | null; targeting_config: { payer?: { owner_type?: string; owner_id?: string } | null } | null }>
  const from = rows.find((r) => r.id === input.fromCampaignId), to = rows.find((r) => r.id === input.toCampaignId)
  if (!from || !to) return fail("both campaigns must belong to this brokerage")
  if (from.status !== "live" || to.status !== "live") return fail("both campaigns must be live")
  const payerKey = (c: typeof from) => `${c.targeting_config?.payer?.owner_type ?? "brokerage"}:${c.targeting_config?.payer?.owner_id ?? input.brokerageId}`
  const plan = planBudgetShift(Number(from.daily_budget ?? 0), Number(to.daily_budget ?? 0), input.dailyShiftUsd)
  if (!(plan.shift > 0)) return fail("nothing to shift under the hard caps")
  const now = new Date().toISOString()
  const rationale = `AUTONOMOUS (${input.policyRef}): ${input.reason}`.slice(0, 1000)
  const legs: Array<{ id: string; daily: number }> = [{ id: from.id, daily: plan.fromAfter }, { id: to.id, daily: plan.toAfter }]
  try {
    if (await holdShiftForPayer(svc, input.brokerageId, legs, input.reason)) return fail("one of these campaigns is paid by an agent or a team; only they can move its budget")
  } catch (e) { return fail((e as Error).message) }
  // Nothing above moved money. Whatever the payer hold did not catch still never moves between two ad accounts.
  if (payerKey(from) !== payerKey(to)) return fail("money never moves between payers: these campaigns are paid from different ad accounts")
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

// ── AFTER LAUNCH: WATCH AND STOP (wave 160 ads r6b — owner 2026-12-30; AUTONOMY-LOOP-RULES 1-10) ──────────────────────────────
// Tick: app/api/cron/ad-performance-sync (6-hourly). Stopping spend needs no person; anything that spends again is a proposal the
// releaser presses. AI held (platform / tenant halt, or ads_manager 'approval_required') → it observes, proposes and tells.

const isApprovedReview = (review: string | null) => !!review && ["approved", "approved_limited", "area_of_interest_only"].includes(review)
const AD_ESCALATE_AFTER_MS = 72 * 3_600_000
const AD_TICK_MS = 6 * 3_600_000
/** A campaign paused this many times is not offered Resume again. */
const AD_MAX_AUTO_PAUSES = 3

type AdSvc = ReturnType<typeof createServiceClient>
type WatchRow = { id: string; platform: string; status: string; campaign_name: string | null; daily_budget: number | null; lifetime_budget?: number | null; start_date?: string | null; agent_user_id: string | null; team_id: string | null; targeting_config: Record<string, any> | null }
export interface AdWatchDeps { checkUrl?: (url: string) => Promise<{ ok: true } | { ok: false; reason: string }> }

async function adLoopLedger(svc: AdSvc, brokerageId: string, action: string, campaignId: string, detail: Record<string, unknown>, key?: string): Promise<void> {
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  await ledgerSessionAction<{ success: boolean }>({ brokerageId, action, actor: { type: "system" }, subject: { type: "ad_campaign", id: campaignId }, riskClass: "LOW_RISK_WRITE", reasonCode: "CAMPAIGN_STEP", systemSource: "ads_manager", detail, ...(key ? { idempotencyKey: key } : {}) }, async () => ({ success: true }), { client: svc as never })
}

export async function escalateAd(svc: AdSvc, brokerageId: string, campaignId: string | null, title: string, body: string): Promise<void> {
  const { resolveOrgRecipients } = await import("@/lib/kernel/org-recipients")
  const to = await resolveOrgRecipients(svc as never, brokerageId, { roles: ["broker", "broker_owner", "broker_admin", "admin"], soloFallback: true })
  if (to.length) await tellInApp(svc, brokerageId, to, campaignId, "ad_spend_approval_reminder", title, body)
}

/** Who pays and who releases: the one payer for their own or their team's account, else the brokerage's approvers. */
async function adLoopPeople(svc: AdSvc, brokerageId: string, c: WatchRow): Promise<{ releaser: string | null; waitsFor: "the agent" | "your team lead" | null; userIds: string[] }> {
  const to = await soleReleaser(svc, brokerageId, c)
  if (to.ok && to.userId) return { releaser: to.userId, waitsFor: to.waitsFor, userIds: [to.userId] }
  const { resolveOrgRecipients } = await import("@/lib/kernel/org-recipients")
  return { releaser: null, waitsFor: null, userIds: await resolveOrgRecipients(svc as never, brokerageId, { roles: ["broker", "broker_owner", "broker_admin", "admin"], soloFallback: true }) }
}

/** Merge into the campaign's targeting_config as it is now. False = nothing was saved. */
async function patchAdConfig(svc: AdSvc, brokerageId: string, campaignId: string, patch: (tc: Record<string, any>) => Record<string, unknown>): Promise<boolean> {
  const { data, error } = await svc.from("ad_campaigns").select("targeting_config").eq("id", campaignId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error || !data) return false
  const tc = ((data as { targeting_config?: Record<string, any> | null }).targeting_config ?? {}) as Record<string, any>
  const { data: saved, error: e } = await svc.from("ad_campaigns").update({ targeting_config: { ...tc, ...patch(tc) } }).eq("id", campaignId).eq("brokerage_id", brokerageId).select("id")
  return !e && !!saved?.length
}

/** Tell once per campaign, per subject, per day. */
async function tellOnceADay(svc: AdSvc, brokerageId: string, c: WatchRow, userIds: string[], subject: string, now: Date, title: string, body: string): Promise<void> {
  const day = now.toISOString().slice(0, 10)
  if (c.targeting_config?.watch?.told?.[subject] === day || !userIds.length) return
  if (!(await patchAdConfig(svc, brokerageId, c.id, (tc) => ({ watch: { ...(tc.watch ?? {}), told: { ...(tc.watch?.told ?? {}), [subject]: day } } })))) return
  await tellInApp(svc, brokerageId, userIds, c.id, "ad_spend_approval_reminder", title, body)
}

/** Only public http(s) hosts are fetched: a tenant types the address. */
async function checkLandingUrl(url: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  let at = url
  for (let hop = 0; hop < 4; hop++) {
    const u = new URL(at)
    if (!/^https?:$/.test(u.protocol) || /^(localhost|127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[)|\.(local|internal)$/i.test(u.hostname)) return { ok: false, reason: "the page address is not a public web address" }
    const res = await fetch(u, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(8000) })
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) { at = new URL(res.headers.get("location") as string, u).toString(); continue }
    return res.ok ? { ok: true } : { ok: false, reason: `the page answered ${res.status}` }
  }
  return { ok: false, reason: "the page redirects too many times" }
}

/** Is the ad's page up and its listing still on the market? 'unknown' = it could not be checked, which is never 'fine'. */
async function adPageState(svc: AdSvc, brokerageId: string, c: WatchRow, deps: AdWatchDeps): Promise<{ state: "ok" | "unknown" | "dead"; why: string }> {
  const listingId = c.targeting_config?.listing_id as string | undefined
  if (listingId) {
    const { data, error } = await svc.from("listings").select("status, deleted_at").eq("id", listingId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { state: "unknown", why: "the listing could not be read" }
    const l = data as { status?: string; deleted_at?: string | null } | null
    if (!l || l.deleted_at || !["coming_soon", "active"].includes(String(l.status))) return { state: "dead", why: `the listing is ${l?.deleted_at || !l ? "gone" : String(l.status).replace(/_/g, " ")}` }
  }
  const { data: cr, error: crErr } = await svc.from("ad_creative_variations").select("destination_url").eq("ad_campaign_id", c.id).eq("brokerage_id", brokerageId).eq("approval_status", "approved").limit(1)
  if (crErr) return { state: "unknown", why: "the ad could not be read" }
  const url = (cr?.[0] as { destination_url?: string | null } | undefined)?.destination_url
  if (!url) return { state: "ok", why: "" }
  try {
    const r = await (deps.checkUrl ?? checkLandingUrl)(url)
    return r.ok ? { state: "ok", why: "" } : { state: "dead", why: r.reason }
  } catch (e) {
    return { state: "dead", why: `the page did not answer (${(e as Error).message})` }
  }
}

async function adProviderStatusNow(svc: AdSvc, brokerageId: string, c: WatchRow): Promise<{ ok: true; review: string | null } | { ok: false; reason: string }> {
  const { getConnector, loadConnectorCredential } = await import("./connectors/registry")
  const connector = getConnector(c.platform), external = c.targeting_config?.external_campaign_id
  if (!connector?.fetchStatus || !external) return { ok: false, reason: "no status readback" }
  const cred = await loadConnectorCredential(brokerageId, adCredentialPlatform(c.platform), svc, { credentialId: c.targeting_config?.payer?.credential_id, owner: adOwnerOfCampaign(c) })
  if (!cred) return { ok: false, reason: "the ad account is not connected" }
  const st = await connector.fetchStatus({ campaignExternalId: String(external), cred }).catch((e) => ({ ok: false as const, reason: (e as Error).message }))
  return st.ok ? { ok: true, review: st.review ?? (st.state === "disapproved" ? "disapproved" : null) } : st
}

/** ONE TICK for a brokerage's sent Meta / Google campaigns: disapproved, over the approved spend, or a dead page twice → paused. */
export async function watchLiveAdCampaigns(svc: AdSvc, brokerageId: string, now: Date = new Date(), deps: AdWatchDeps = {}): Promise<{ checked: number; paused: number; proposed: number; unchecked: number }> {
  const out = { checked: 0, paused: 0, proposed: 0, unchecked: 0 }
  await settleAdLaunchRequests(svc, brokerageId, undefined, now)
  const { data, error } = await svc.from("ad_campaigns").select("id, platform, status, campaign_name, daily_budget, lifetime_budget, start_date, agent_user_id, team_id, targeting_config")
    .eq("brokerage_id", brokerageId).in("status", ["live", "launching", "paused"]).limit(500)
  if (error) { console.error("[ad-watch] campaigns could not be read:", error.message); return { ...out, unchecked: 1 } }
  const { resolveManagerAutonomy } = await import("@/lib/managers/autonomy-gate")
  const posture = await resolveManagerAutonomy(brokerageId, "ads_manager", svc as never)
  const bucket = Math.floor(now.getTime() / AD_TICK_MS)

  for (const c of (data ?? []) as WatchRow[]) {
    const tc = c.targeting_config ?? {}
    if (!["facebook", "instagram", "google"].includes(c.platform) || !tc.external_campaign_id) continue
    const name = `"${c.campaign_name ?? "A campaign"}"`
    const people = await adLoopPeople(svc, brokerageId, c)
    // the recorded payer of a running ad stopped being readable or active: one exception, never a silent re-label
    const wrong = tc.payer && !tc.watch?.payer_raised ? await payerOwnerProblem(svc, brokerageId, tc.payer) : null
    if (wrong && await patchAdConfig(svc, brokerageId, c.id, (t) => ({ watch: { ...(t.watch ?? {}), payer_raised: now.toISOString() } }))) {
      await escalateAd(svc, brokerageId, c.id, "Check who pays for this ad", `${name}: ${wrong}.`)
    }

    // PAUSED BY US: offer Resume once the cause is cleared; say so again to the broker when it stays stuck.
    if (c.status === "paused" && tc.auto_pause) {
      const fixed = tc.auto_pause.kind === "dead_page" ? (await adPageState(svc, brokerageId, c, deps)).state === "ok"
        : tc.auto_pause.kind === "disapproved" ? await adProviderStatusNow(svc, brokerageId, c).then((s) => s.ok && isApprovedReview(s.review)) : true
      if (fixed) out.proposed += await proposeAdResume(svc, brokerageId, c, people, now)
      else if (now.getTime() - Date.parse(tc.auto_pause.at) > AD_REQUEST_EXPIRY_DAYS * 86_400_000) {
        // Never paused for ever: after the request window the campaign is closed and both the payer and the broker are told.
        const { data: closed, error: closeErr } = await svc.from("ad_campaigns").update({ status: "ended", targeting_config: { ...tc, closed_reason: `not fixed in ${AD_REQUEST_EXPIRY_DAYS} days: ${tc.auto_pause.why}` } }).eq("id", c.id).eq("brokerage_id", brokerageId).eq("status", "paused").select("id")
        if (!closeErr && closed?.length) {
          const body = `${name} stayed paused for ${AD_REQUEST_EXPIRY_DAYS} days (${tc.auto_pause.why}) and is now closed. Nothing more is spent. Start a new ad once it is fixed.`
          await tellInApp(svc, brokerageId, people.userIds, c.id, "ad_spend_approval_reminder", "We closed a paused ad", body)
          await escalateAd(svc, brokerageId, c.id, "We closed a paused ad", body)
          await adLoopLedger(svc, brokerageId, "ads.campaign.close_unfixed", c.id, { why: tc.auto_pause.why })
        }
      }
      else if (now.getTime() - Date.parse(tc.auto_pause.at) > AD_ESCALATE_AFTER_MS && !tc.auto_pause.escalated && await patchAdConfig(svc, brokerageId, c.id, (t) => ({ auto_pause: { ...t.auto_pause, escalated: true } }))) {
        await escalateAd(svc, brokerageId, c.id, "A paused ad is still not fixed", `${name} has been paused for three days: ${tc.auto_pause.why}.`)
      }
      continue
    }
    const awaiting = c.status === "paused" && tc.provider_activation === "awaiting"
    if (c.status === "paused" && !awaiting) continue
    out.checked++

    let cause: { kind: "disapproved" | "overspend" | "dead_page"; why: string } | null = null
    const ps = tc.provider_status as { state?: string | null; review?: string | null; read_error?: string; read_at?: string } | undefined
    const unreadable: string[] = []
    if (!ps?.read_at || ps.read_error || now.getTime() - Date.parse(ps.read_at) > 2 * AD_TICK_MS) unreadable.push("the ad platform's status")
    else if (ps.state === "disapproved" || ps.review === "disapproved") cause = { kind: "disapproved", why: "the ad platform disapproved the ad" }

    if (!cause && !awaiting) {
      const { data: perf, error: perfErr } = await svc.from("ad_performance").select("id, ad_campaign_id, spend, captured_at").eq("ad_campaign_id", c.id).eq("brokerage_id", brokerageId).order("captured_at", { ascending: false }).limit(20)
      const { newestAdReadingPerCampaign, AD_READING_STALE_AFTER_MS } = await import("@/lib/kernel/ads")
      const newest = perfErr ? null : newestAdReadingPerCampaign((perf ?? []) as Array<{ id: string; ad_campaign_id: string; captured_at: string | null; spend: number | null }>, { now, staleAfterMs: AD_READING_STALE_AFTER_MS })
      const reading = newest?.byCampaign.get(c.id)
      if (!newest || newest.stale.has(c.id)) unreadable.push("spend")
      else if (reading) {
        // spend since the last approval to run (launch, or a resume that accepted what was already spent), against the daily cap for those days
        const base = tc.watch?.spend_base as { spend: number; at: string } | undefined
        const since = Date.parse(base?.at ?? tc.launched_at ?? c.start_date ?? "")
        const days = Number.isFinite(since) ? Math.min(SPEND_WINDOW_DAYS, Math.max(1, Math.ceil((now.getTime() - since) / 86_400_000))) : SPEND_WINDOW_DAYS
        const spend = Math.max(0, Number(reading.spend ?? 0) - (base?.spend ?? 0))
        const total = Number(c.lifetime_budget ?? 0)
        if (detectBudgetOverrun({ campaignId: c.id, name: c.campaign_name, dailyBudget: Number(c.daily_budget ?? 0), spend }, days)) cause = { kind: "overspend", why: `it spent $${spend.toFixed(0)} in ${days} day${days === 1 ? "" : "s"} against $${Number(c.daily_budget).toFixed(0)}/day approved` }
        else if (total > 0 && Number(reading.spend ?? 0) > total) cause = { kind: "overspend", why: `it spent $${Number(reading.spend).toFixed(0)} of a $${total.toFixed(0)} total budget` }
      }
    }
    if (!cause) {
      const page = await adPageState(svc, brokerageId, c, deps)
      if (page.state === "unknown") unreadable.push(page.why)
      else if (page.state === "ok") { if (tc.watch?.page_fails) await patchAdConfig(svc, brokerageId, c.id, (t) => ({ watch: { ...(t.watch ?? {}), page_fails: 0, page_bucket: null } })) }
      else {
        // one failure does not count; the second must be a later tick
        const fails = tc.watch?.page_bucket === bucket ? Number(tc.watch.page_fails) : Number(tc.watch?.page_fails ?? 0) + 1
        await patchAdConfig(svc, brokerageId, c.id, (t) => ({ watch: { ...(t.watch ?? {}), page_fails: fails, page_bucket: bucket } }))
        if (fails >= 2) cause = { kind: "dead_page", why: page.why }
      }
    }
    if (unreadable.length) {
      out.unchecked++
      const n = tc.watch?.unread_bucket === bucket ? Number(tc.watch.unread) : Number(tc.watch?.unread ?? 0) + 1
      await patchAdConfig(svc, brokerageId, c.id, (t) => ({ watch: { ...(t.watch ?? {}), unread: n, unread_bucket: bucket } }))
      await tellOnceADay(svc, brokerageId, c, people.userIds, "unchecked", now, "We could not check your ad", `${name}: ${unreadable.join(" and ")} could not be read, so we cannot say it is fine. Check it in the ad platform.`)
      if (n === 4) await escalateAd(svc, brokerageId, c.id, "An ad has not been checkable for a day", `${name}: ${unreadable.join(" and ")} could not be read for four checks in a row.`)
    } else if (tc.watch?.unread) await patchAdConfig(svc, brokerageId, c.id, (t) => ({ watch: { ...(t.watch ?? {}), unread: 0 } }))

    if (!cause && c.platform === "google" && c.status === "live" && !unreadable.length) out.proposed += await reviewAdSearchTerms(svc, brokerageId, c, people, now)
    if (cause) {
      if (posture === "approval_required") {
        const { data: open, error: openErr } = await svc.from("ad_manager_actions").select("id").eq("brokerage_id", brokerageId).eq("action_type", "pause_ad_campaign").contains("action_input", { campaign_id: c.id }).eq("status", "proposed").limit(1)
        if (openErr || open?.length) continue
        const { error: insErr } = await svc.from("ad_manager_actions").insert({ brokerage_id: brokerageId, action_type: "pause_ad_campaign", action_input: { campaign_id: c.id, cause: cause.kind }, rationale: `Pause ${name}: ${cause.why}. Automatic actions are held, so it is still running.`, status: "proposed", proposed_at: now.toISOString() })
        if (insErr) { console.error("[ad-watch] pause proposal not filed:", insErr.message); continue }
        out.proposed++
        await adLoopLedger(svc, brokerageId, "ads.proposal.create", c.id, { type: "pause_ad_campaign", cause: cause.kind, why: cause.why })
        await tellInApp(svc, brokerageId, people.userIds, c.id, "ad_spend_approval_reminder", "Your ad needs to be paused", `${name}: ${cause.why}. Automatic actions are off, so nothing was changed. Approve the pause.`)
        continue
      }
      const paused = await pauseAdCampaignAtProvider(brokerageId, c.id, svc)
      await adLoopLedger(svc, brokerageId, "ads.campaign.auto_pause", c.id, { cause: cause.kind, why: cause.why, outcome: paused.status, result: paused.result }, `ads.auto_pause:${c.id}:${bucket}`)
      if (paused.status !== "succeeded") {
        await tellOnceADay(svc, brokerageId, c, people.userIds, "pause_failed", now, "We could not pause your ad", `${name} may still be spending: ${cause.why}. Pause it in the ad platform now.`)
        await escalateAd(svc, brokerageId, c.id, "An ad could not be paused", `${name} may still be spending: ${cause.why}.`)
        continue
      }
      out.paused++
      await patchAdConfig(svc, brokerageId, c.id, (t) => ({ auto_pause: { kind: cause!.kind, why: cause!.why, at: now.toISOString() }, auto_pause_count: Number(t.auto_pause_count ?? 0) + 1, watch: { ...(t.watch ?? {}), page_fails: 0 } }))
      await tellInApp(svc, brokerageId, people.userIds, c.id, "ad_spend_approval_reminder", "We paused your ad", `${name} was paused because ${cause.why}. Nothing more is being spent. Once it is fixed we will ask you to resume it.`)
      continue
    }
  }
  return out
}

async function proposeAdResume(svc: AdSvc, brokerageId: string, c: WatchRow, people: Awaited<ReturnType<typeof adLoopPeople>>, now: Date): Promise<number> {
  if (Number(c.targeting_config?.auto_pause_count ?? 0) >= AD_MAX_AUTO_PAUSES) return 0
  const since = c.targeting_config?.auto_pause?.at as string
  const { data: prior, error } = await svc.from("ad_manager_actions").select("status, action_input").eq("brokerage_id", brokerageId).eq("action_type", "launch_ad_campaign").contains("action_input", { campaign_id: c.id, kind: "resume" }).limit(50)
  // one resume request per pause (an expired one is not filed again; a new pause asks again)
  if (error || (prior ?? []).some((r) => (r as { action_input?: { paused_at?: string } }).action_input?.paused_at === since)) return 0
  const { error: insErr } = await svc.from("ad_manager_actions").insert({
    brokerage_id: brokerageId, action_type: "launch_ad_campaign",
    action_input: { campaign_id: c.id, kind: "resume", cause: c.targeting_config?.auto_pause?.kind, paused_at: since, waits_for: people.waitsFor ?? "your broker", ...(people.releaser ? { release_user_id: people.releaser } : {}) },
    rationale: `Resume "${c.campaign_name ?? "a campaign"}" at $${Number(c.daily_budget ?? 0).toFixed(0)}/day. It was paused because ${c.targeting_config?.auto_pause?.why}. Approving starts the spend again.`, status: "proposed", proposed_at: now.toISOString(),
  })
  if (insErr) { console.error("[ad-watch] resume proposal not filed:", insErr.message); return 0 }
  await adLoopLedger(svc, brokerageId, "ads.proposal.create", c.id, { type: "resume", paused_at: since })
  await tellInApp(svc, brokerageId, people.userIds, c.id, "ad_spend_approval_reminder", "Your paused ad can be resumed", `"${c.campaign_name ?? "A campaign"}" is ready. It starts spending again only when you press Resume.`)
  return 1
}

/** THE RELEASER'S PRESS: the cause is checked again, then the publisher's own switch-on runs with all its spend checks. */
async function resumeAdCampaign(svc: AdSvc, brokerageId: string, campaignId: string, approverUserId: string, authority: AdSpendAuthority): Promise<AdActionResult> {
  const { data, error } = await svc.from("ad_campaigns").select("id, platform, status, campaign_name, daily_budget, agent_user_id, team_id, targeting_config").eq("id", campaignId).eq("brokerage_id", brokerageId).maybeSingle()
  const c = data as WatchRow | null
  if (error || !c) return { status: "failed", result: { error: "the campaign could not be read" } }
  const tc = c.targeting_config ?? {}
  if (c.status !== "paused" || !tc.auto_pause) return { status: "skipped", result: { reason: "this campaign is not waiting to be resumed" } }
  if (tc.auto_pause.kind === "dead_page") {
    const page = await adPageState(svc, brokerageId, c, {})
    if (page.state !== "ok") return { status: "skipped", result: { reason: `not resumed: ${page.why}` } }
  }
  if (tc.auto_pause.kind === "disapproved") {
    const st = await adProviderStatusNow(svc, brokerageId, c)
    if (!st.ok || !isApprovedReview(st.review)) return { status: "skipped", result: { reason: st.ok ? "not resumed: the platform does not show the ad as approved" : `not resumed: the ad's status could not be read (${st.reason})` } }
  }
  const { data: perf, error: perfErr } = await svc.from("ad_performance").select("spend, captured_at").eq("ad_campaign_id", campaignId).eq("brokerage_id", brokerageId).order("captured_at", { ascending: false }).limit(1)
  if (perfErr) return { status: "failed", result: { error: "spend could not be read, so it was not resumed" } }
  const spent = Number((perf?.[0] as { spend?: number } | undefined)?.spend ?? 0)
  const { data: due, error: dueErr } = await svc.from("ad_campaigns")
    .update({ targeting_config: { ...tc, auto_pause: null, watch: { spend_base: { spend: spent, at: new Date().toISOString() } }, provider_status: null, provider_pause_confirmed_at: null, provider_activation: "awaiting", activation_step: "due", launch_approved_by: approverUserId, payer: authority.payer ?? tc.payer } })
    .eq("id", campaignId).eq("brokerage_id", brokerageId).eq("status", "paused").select("id")
  if (dueErr || !due?.length) return { status: "failed", result: { error: dueErr?.message ?? "campaign not found" } }
  const { publishLaunchingCampaigns } = await import("@/lib/ads/launch-assembler")
  await publishLaunchingCampaigns(brokerageId, svc)
  const { data: after, error: afterErr } = await svc.from("ad_campaigns").select("status, targeting_config").eq("id", campaignId).eq("brokerage_id", brokerageId).maybeSingle()
  const step = (after as { targeting_config?: { activation_step?: string } } | null)?.targeting_config?.activation_step
  const on = !afterErr && (after?.status === "live" || step === "requested")
  await adLoopLedger(svc, brokerageId, "ads.campaign.resume", campaignId, { approved_by: approverUserId, switched_on: on })
  return on
    ? { status: "succeeded", result: { campaign_id: campaignId, status: "switched_on" } }
    : { status: "failed", result: { error: "It could not be switched on. The reason is on the campaign." } }
}


/** THE PAYER'S WEEK, once per payer per ISO week: spend against cap, leads, cost per lead, what was changed or is waiting. */
export async function sendWeeklyAdSummaries(
  svc: AdSvc, brokerageId: string, now: Date = new Date(),
  deps: { email?: (a: { brokerageId: string; to: string; subject: string; text: string }) => Promise<{ success: boolean; error?: string }> } = {},
): Promise<{ sent: number; failed: number }> {
  const out = { sent: 0, failed: 0 }
  const { data, error } = await svc.from("ad_campaigns").select("id, platform, status, campaign_name, daily_budget, agent_user_id, team_id, targeting_config").eq("brokerage_id", brokerageId).in("status", ["live", "launching", "paused"]).limit(500)
  if (error) return { ...out, failed: 1 }
  const sentCampaigns = ((data ?? []) as WatchRow[]).filter((c) => c.targeting_config?.external_campaign_id)
  if (!sentCampaigns.length) return out
  const byPayer = new Map<string, WatchRow[]>()
  for (const c of sentCampaigns) for (const u of (await adLoopPeople(svc, brokerageId, c)).userIds) byPayer.set(u, [...(byPayer.get(u) ?? []), c])
  const { isoWeekOf } = await import("@/lib/format/dates")
  const subject = `Your ads this week (${isoWeekOf(now)})`
  for (const [userId, campaigns] of byPayer) {
    const { data: prior, error: priorErr } = await svc.from("notifications").select("id").eq("brokerage_id", brokerageId).eq("user_id", userId).eq("type", "ad_weekly_summary").eq("title", subject).limit(1)
    if (priorErr || prior?.length) continue
    const lines: string[] = []
    for (const c of campaigns) {
      const { data: perf, error: perfErr } = await svc.from("ad_performance").select("spend, leads, captured_at").eq("ad_campaign_id", c.id).eq("brokerage_id", brokerageId).order("captured_at", { ascending: false }).limit(1)
      const p = perf?.[0] as { spend?: number; leads?: number } | undefined
      const { data: acts, error: actErr } = await svc.from("ad_manager_actions").select("status, rationale, proposed_at").eq("brokerage_id", brokerageId).contains("action_input", { campaign_id: c.id }).limit(50)
      const waiting = (acts ?? []).filter((a) => (a as { status: string }).status === "proposed").map((a) => (a as { rationale: string }).rationale)
      const changed = [
        ...(c.targeting_config?.auto_pause ? [`Paused by us: ${c.targeting_config.auto_pause.why}.`] : []),
        ...((c.targeting_config?.keyword_changes ?? []) as Array<{ at: string; negatives: string[]; add: string[] }>).filter((k) => now.getTime() - Date.parse(k.at) < 7 * 86_400_000).map((k) => `Keywords changed: ${[...k.add.map((t) => `added ${t}`), ...k.negatives.map((t) => `stopped ${t}`)].join(", ")}.`),
      ]
      const money = perfErr || !p ? "spend and leads could not be read" : `$${Number(p.spend ?? 0).toFixed(0)} spent in the last 30 days against a cap of $${Number(c.daily_budget ?? 0).toFixed(0)}/day; ${Number(p.leads ?? 0)} lead${Number(p.leads ?? 0) === 1 ? "" : "s"}; ${Number(p.leads ?? 0) > 0 ? `$${(Number(p.spend ?? 0) / Number(p.leads)).toFixed(0)} per lead` : "no cost per lead yet"}`
      lines.push(`${c.campaign_name ?? "A campaign"}: ${money}.${changed.length ? ` ${changed.join(" ")}` : ""}${actErr ? " Waiting decisions could not be read." : waiting.length ? ` Waiting for you: ${waiting.join(" ")}` : ""}`)
    }
    const text = lines.join("\n")
    const failed = await tellInApp(svc, brokerageId, [userId], campaigns[0].id, "ad_weekly_summary", subject, text)
    if (failed) { out.failed++; continue }
    const { data: user, error: userErr } = await svc.from("users").select("email").eq("id", userId).eq("brokerage_id", brokerageId).maybeSingle()
    const to = (user as { email?: string | null } | null)?.email
    const email = deps.email ?? (async (a) => (await import("@/lib/providers/dispatch")).dispatchEmail({ brokerageId: a.brokerageId, to: a.to, subject: a.subject, text: a.text, html: a.text.split("\n").map((l) => `<p>${l.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</p>`).join(""), channelPurpose: "transactional", systemSource: "ads_weekly_summary", ledger: { reasonCode: "STAFF_ALERT" } }))
    const mailed = userErr || !to ? { success: false, error: "no email address" } : await email({ brokerageId, to, subject, text }).catch((e) => ({ success: false, error: (e as Error).message }))
    await adLoopLedger(svc, brokerageId, "ads.summary.weekly", campaigns[0].id, { user_id: userId, campaigns: campaigns.length, emailed: mailed.success, error: mailed.success ? null : mailed.error })
    out.sent++
    if (!mailed.success) out.failed++
  }
  return out
}

/** SEARCH TERMS, once a week: wasted or wrong-intent searches are proposed as negatives and converting ones as exact keywords.
 *  Nothing changes until the payer approves; the request expires like every ad proposal. */
async function reviewAdSearchTerms(svc: AdSvc, brokerageId: string, c: WatchRow, people: Awaited<ReturnType<typeof adLoopPeople>>, now: Date): Promise<number> {
  const { isoWeekOf } = await import("@/lib/format/dates")
  const week = isoWeekOf(now)
  const tc = c.targeting_config ?? {}
  if (tc.watch?.terms_week === week || !tc.ad_plan) return 0
  const { getConnector, loadConnectorCredential } = await import("./connectors/registry")
  const connector = getConnector(c.platform)
  if (!connector?.searchTerms) return 0
  const cred = await loadConnectorCredential(brokerageId, adCredentialPlatform(c.platform), svc, { credentialId: tc.payer?.credential_id, owner: adOwnerOfCampaign(c) })
  const report = cred ? await connector.searchTerms({ campaignExternalId: String(tc.external_campaign_id), cred }) : { ok: false as const, reason: "the ad account is not connected" }
  if (!report.ok) { await tellOnceADay(svc, brokerageId, c, people.userIds, "terms", now, "We could not check your ad's searches", `"${c.campaign_name ?? "A campaign"}": ${report.reason}.`); return 0 }
  const { screenAdSearchTerms } = await import("./ad-plan")
  const rows = report.rows.map((r) => ({ ...r, term: r.term.toLowerCase().trim() })).filter((r) => r.term)
  const s = await screenAdSearchTerms(svc as never, brokerageId, c.id, rows.map((r) => r.term))
  if (!s.ok) return 0
  const known = (t: string) => s.keywords.has(t) || (tc.keyword_changes ?? []).some((k: { add: string[]; negatives: string[] }) => k.add.includes(t) || k.negatives.includes(t))
  const add = rows.filter((r) => r.conversions >= 1 && s.usable.has(r.term) && !known(r.term)).map((r) => r.term).slice(0, 5)
  const negatives = rows.filter((r) => r.conversions === 0 && !known(r.term) && !s.fair.has(r.term) && ([...s.negatives].some((n) => ` ${r.term} `.includes(` ${n} `)) || (r.clicks >= 5 && r.cost >= 10))).map((r) => r.term).slice(0, 10)
  await patchAdConfig(svc, brokerageId, c.id, (t) => ({ watch: { ...(t.watch ?? {}), terms_week: week } }))
  if (!add.length && !negatives.length) return 0
  const { data: open, error: openErr } = await svc.from("ad_manager_actions").select("id").eq("brokerage_id", brokerageId).eq("action_type", "scale_ad_creative").contains("action_input", { campaign_id: c.id, kind: "keywords" }).eq("status", "proposed").limit(1)
  if (openErr || open?.length) return 0
  const words = [add.length ? `add ${add.map((t) => `"${t}"`).join(", ")} (they brought leads)` : null, negatives.length ? `stop paying for ${negatives.map((t) => `"${t}"`).join(", ")} (no leads)` : null].filter(Boolean).join("; ")
  const { error } = await svc.from("ad_manager_actions").insert({ brokerage_id: brokerageId, action_type: "scale_ad_creative", status: "proposed", proposed_at: now.toISOString(), rationale: `"${c.campaign_name ?? "A campaign"}": ${words}.`,
    action_input: { campaign_id: c.id, kind: "keywords", add, negatives, waits_for: people.waitsFor ?? "your broker", ...(people.releaser ? { release_user_id: people.releaser } : {}) } })
  if (error) { console.error("[ad-watch] keyword proposal not filed:", error.message); return 0 }
  await adLoopLedger(svc, brokerageId, "ads.proposal.create", c.id, { type: "keywords", add, negatives })
  await tellInApp(svc, brokerageId, people.userIds, c.id, "ad_spend_approval_reminder", "Better searches are ready for your ad", `"${c.campaign_name ?? "A campaign"}": ${words}. One press approves it.`)
  return 1
}

async function applyAdKeywords(svc: AdSvc, brokerageId: string, campaignId: string, negatives: string[], add: string[]): Promise<AdActionResult> {
  const { data, error } = await svc.from("ad_campaigns").select("id, platform, status, agent_user_id, team_id, targeting_config").eq("id", campaignId).eq("brokerage_id", brokerageId).maybeSingle()
  const c = data as WatchRow | null
  if (error || !c?.targeting_config?.external_campaign_id) return { status: "failed", result: { error: "the campaign could not be read" } }
  const { getConnector, loadConnectorCredential } = await import("./connectors/registry")
  const connector = getConnector(c.platform)
  const cred = await loadConnectorCredential(brokerageId, adCredentialPlatform(c.platform), svc, { credentialId: c.targeting_config.payer?.credential_id, owner: adOwnerOfCampaign(c) })
  if (!connector?.changeKeywords || !cred) return { status: "failed", result: { error: "the ad account is not connected" } }
  const done = await connector.changeKeywords({ campaignExternalId: String(c.targeting_config.external_campaign_id), cred, negatives, add })
  if (!done.ok) return { status: "failed", result: { error: done.reason } }
  await patchAdConfig(svc, brokerageId, campaignId, (t) => ({ keyword_changes: [...(t.keyword_changes ?? []), { at: new Date().toISOString(), add, negatives }] }))
  return { status: "succeeded", result: { campaign_id: campaignId, added: add, negatives } }
}

/** What waits on a person for one campaign (the card's one-press list). Tenant-pinned by the caller's session. */
export async function adLoopItems(svc: AdSvc, brokerageId: string, userId: string, campaignId: string): Promise<Array<{ id: string; kind: string; text: string }>> {
  const { data: c, error: cErr } = await svc.from("ad_campaigns").select("agent_user_id, team_id").eq("id", campaignId).eq("brokerage_id", brokerageId).maybeSingle()
  const { adCampaignReach } = await import("./connection-status")
  if (cErr || !c || !(await adCampaignReach(svc, brokerageId, userId).catch(() => null))?.(c)) return []
  const { data, error } = await svc.from("ad_manager_actions").select("id, action_input, rationale").eq("brokerage_id", brokerageId).eq("status", "proposed").contains("action_input", { campaign_id: campaignId }).limit(10)
  if (error) throw new Error(error.message)
  return ((data ?? []) as Array<{ id: string; action_input: { kind?: string } | null; rationale: string }>).filter((a) => a.action_input?.kind).map((a) => ({ id: a.id, kind: a.action_input!.kind as string, text: a.rationale }))
}

/** WHAT THE APPROVAL PANEL SHOWS, every line computed from records: which account pays, who approves, the home's photo, the
 *  logo, the checks, and an estimate only from this brokerage's own past Google results. */
export async function adDecisionBrief(svc: AdSvc, who: { brokerageId: string; userId: string }, campaignId: string) {
  const { data: c, error } = await svc.from("ad_campaigns").select("id, platform, status, daily_budget, agent_user_id, team_id, targeting_config").eq("id", campaignId).eq("brokerage_id", who.brokerageId).maybeSingle()
  const { adCampaignReach } = await import("./connection-status")
  const reach = await adCampaignReach(svc, who.brokerageId, who.userId).catch(() => null)
  if (error || !c || !reach?.(c)) return null
  const tc = (c.targeting_config ?? {}) as Record<string, any>
  const spend = await adSpendAuthority(svc, who.brokerageId, who.userId, c)
  const releasers = spend.account ? await adSpendReleasers(svc, who.brokerageId, c, spend) : null
  const [account, brk, listing, past, open] = await Promise.all([
    spend.payer?.credential_id ? svc.from("platform_credentials").select("account_name, account_id").eq("id", spend.payer.credential_id).eq("brokerage_id", who.brokerageId).maybeSingle() : Promise.resolve({ data: null }),
    svc.from("brokerages").select("name").eq("id", who.brokerageId).maybeSingle(),
    tc.listing_id ? svc.from("listings").select("address, city, primary_photo_url").eq("id", tc.listing_id).eq("brokerage_id", who.brokerageId).maybeSingle() : Promise.resolve({ data: null }),
    svc.from("ad_performance").select("spend, leads, ad_campaign_id, captured_at").eq("brokerage_id", who.brokerageId).order("captured_at", { ascending: false }).limit(200),
    svc.from("ad_manager_actions").select("proposed_at").eq("brokerage_id", who.brokerageId).eq("action_type", "launch_ad_campaign").eq("status", "proposed").contains("action_input", { campaign_id: campaignId }).limit(1),
  ])
  const approvedBy = tc.ad_plan?.approved_by ? await svc.from("users").select("first_name, last_name").eq("id", tc.ad_plan.approved_by).eq("brokerage_id", who.brokerageId).maybeSingle() : { data: null }
  const nameOf = (u: unknown) => { const x = u as { first_name?: string | null; last_name?: string | null } | null; return [x?.first_name, x?.last_name].filter(Boolean).join(" ") || null }
  // the estimate is built only from spend this seat may see (who sees ad spend, ruling 2026-12-30); agent-paid ads stay the agent's
  const sight = await (await import("./connection-status")).adSpendSight(svc, who.brokerageId, who.userId)
  const { data: ads } = await svc.from("ad_campaigns").select("id, targeting_config").eq("brokerage_id", who.brokerageId).limit(500)
  const seen = new Set(((ads ?? []) as Array<{ id: string; targeting_config: { pay_from_own?: string } | null }>).filter((x) => !(x.targeting_config?.pay_from_own && x.targeting_config.pay_from_own !== who.userId) && sight.seesSpend(x)).map((x) => x.id))
  const newest = new Map<string, { spend?: number; leads?: number }>()
  for (const p of ((past as { data: unknown }).data ?? []) as Array<{ ad_campaign_id: string; spend?: number; leads?: number }>) if (seen.has(p.ad_campaign_id) && !newest.has(p.ad_campaign_id)) newest.set(p.ad_campaign_id, p)
  const spent = [...newest.values()].reduce((n, p) => n + Number(p.spend ?? 0), 0), leads = [...newest.values()].reduce((n, p) => n + Number(p.leads ?? 0), 0)
  const a = (account as { data: unknown }).data as { account_name?: string | null; account_id?: string | null } | null
  const b = (brk as { data: unknown }).data as { name?: string | null } | null
  const l = (listing as { data: unknown }).data as { address?: string | null; city?: string | null; primary_photo_url?: string | null } | null
  const lines: string[] = [...(tc.ad_plan?.copy?.descriptions ?? [])]
  const places = (tc.locations ?? []) as Array<{ zip?: string; city?: string; state?: string }>
  return {
    accountName: a ? a.account_name || `ad account ${a.account_id}` : null,
    payerWord: spend.level === "agent" ? "the agent's own" : spend.level === "team" ? "the team's" : "the brokerage's",
    mayApprove: spend.mayRelease,
    approver: releasers?.named ?? null,
    waitingSince: ((open as { data: unknown }).data as Array<{ proposed_at?: string }> | null)?.[0]?.proposed_at ?? null,
    problem: spend.account ? null : spend.level === "agent"
      ? "Connect your own Google Ads account before this can start. It is billed to you, never to the brokerage."
      : "No ad account is connected for whoever pays. Connect Google Ads before this can start.",
    approvedBy: nameOf((approvedBy as { data: unknown }).data),
    brokerageName: b?.name ?? null, logo: await (await import("./launch-assembler")).adLogoFor(svc, who.brokerageId, c), // team over brokerage, as the ad will carry it
   
    home: l ? { address: l.address ?? null, city: l.city ?? null, photo: l.primary_photo_url ?? null } : null,
    estimate: leads > 0 ? `Your past ads: about $${(spent / leads).toFixed(0)} for each lead.` : "No cost-per-lead estimate yet: we show one after your own ads have results.",
    checks: [
      { label: "The brokerage is named on the ad", ok: !!b?.name && lines.some((d) => d.startsWith("Presented by ")) },
      { label: "Shown by city, never by ZIP code", ok: places.length > 0 && places.every((p) => !p.zip && (p.city || p.state)) },
      { label: "An ad account is ready to pay", ok: !!spend.account },
    ],
  }
}
export type AdDecisionBrief = NonNullable<Awaited<ReturnType<typeof adDecisionBrief>>>
