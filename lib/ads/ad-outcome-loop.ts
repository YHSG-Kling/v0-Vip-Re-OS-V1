/**
 * lib/ads/ad-outcome-loop.ts
 *
 * THE AD OUTCOME LOOP — the first channel where creative, and budget are
 * driven by the ledger instead of regenerated from first principles every
 * week (the owner-approved pattern: every delivery decision is PROVEN —
 * learned from our own outcomes, with honest floors when evidence is thin).
 * Listing ads go first deliberately: the outcome cycle is days (spend →
 * clicks → consented ad-form leads → CPL), the ledgers already exist
 * (ad_performance snapshots, ad_performance_history per-creative
 * time-series, ad_lead_intake consent contacts), and what was missing is
 * exactly the two control pieces:
 *
 *   1. FEEDBACK-CONDITIONED GENERATION — the next creative leans on the
 *      proven winner: learnedCreativeEmphasis surfaces the best-performing
 *      variation (experiment-gated: real spend/impressions per arm, >25%
 *      lift) and the producer records the decision in
 *      ad_creative_variations.generated_from ('learned:<arm>' vs 'norm')
 *      so the flywheel is auditable like decidedBy/built_by everywhere else.
 *   2. DISTRIBUTION INTELLIGENCE — budget follows CPL: when one live
 *      campaign's cost-per-lead runs ≥2× another's on real spend, the Ads
 *      Manager proposes a GATED rebalance on the inter-manager bus (money
 *      moves only through a human, same governance as every client send).
 *
 * Nothing here spends or publishes (EXCEPT the wave-108F envelope-bound shift of a
 * PROVEN rebalance — autonomousShift below) — it reads ledgers, conditions the next
 * generation, and raises gated proposals. ads_manager owns the loop.
 */
import { publishManagerSignal } from "@/lib/kernel/manager-signals"
import { readingProvenanceOf } from "./ad-engagement-decay"

export interface CreativeArmSample {
  arm: string
  spend: number
  impressions: number
  clicks: number
  leads: number
}

/** PURE: the experiment gate. An arm is READ (≥800 impressions or ≥$50
 *  spend); a winner needs ≥2 read arms and a >25% lift on the score —
 *  leads-per-$100 when the arms have real lead volume, CTR otherwise.
 *  Thin or ambiguous evidence returns null (the norm stands). */
export function decideWinningArm(samples: CreativeArmSample[]): { arm: string; basis: "cpl" | "ctr" } | null {
  const read = samples.filter((s) => s.impressions >= 800 || s.spend >= 50)
  if (read.length < 2) return null
  const totalLeads = read.reduce((s, x) => s + x.leads, 0)
  const useLeads = totalLeads >= 6 && read.every((s) => s.spend > 0)
  const score = (s: CreativeArmSample) =>
    useLeads ? (s.leads / s.spend) * 100 : s.impressions > 0 ? s.clicks / s.impressions : 0
  const ranked = [...read].sort((a, b) => score(b) - score(a))
  const [best, second] = ranked
  if (!best || !second) return null
  const bs = score(best), ss = score(second)
  if (bs <= 0) return null
  if (bs > ss * 1.25) return { arm: best.arm, basis: useLeads ? "cpl" : "ctr" }
  return null
}

/**
 * Aggregate the per-creative time-series into variation arms (last 90
 * days) and run the experiment gate — SCOPE-AWARE (the tier rule: every
 * tenant tier learns from ITS OWN evidence first). The ladder:
 *   1. AGENT arms — only this agent's campaigns (a solo agent's winning
 *      hook is theirs, not the brokerage blend's)
 *   2. TEAM arms — the agent's team's campaigns
 *   3. BROKERAGE arms — everything
 * The first scope whose arms pass the gate wins; the result names the
 * scope so generated_from records WHOSE evidence drove the creative.
 */
export async function learnedCreativeEmphasis(
  svc: any,
  brokerageId: string,
  scope?: { agentUserId?: string | null; teamId?: string | null },
): Promise<{ arm: string; headline: string | null; primaryText: string | null; basis: string; scope: "agent" | "team" | "brokerage" } | null> {
  try {
    const since = new Date(Date.now() - 90 * 86_400_000).toISOString()
    const { data: hist } = await svc.from("ad_performance_history")
      .select("ad_creative_id, ad_campaign_id, impressions, clicks, leads, cost_per_lead")
      .eq("brokerage_id", brokerageId).gte("captured_at", since)
      .not("ad_creative_id", "is", null).limit(2000)
    const rows = (hist ?? []) as Array<{ ad_creative_id: string; ad_campaign_id: string | null; impressions: number | null; clicks: number | null; leads: number | null; cost_per_lead: number | null }>
    if (rows.length === 0) return null

    const creativeIds = Array.from(new Set(rows.map((r) => r.ad_creative_id)))
    const campaignIds = Array.from(new Set(rows.map((r) => r.ad_campaign_id).filter(Boolean))) as string[]
    // WAVE 159 round QZ (lane QV, RA07) — the campaigns are read INSIDE this tenant (they were read by id alone), and a refused
    // read is no winner (it used to leave every scoped rung empty and fall through to a brokerage-wide claim).
    const [{ data: creatives, error: creativesErr }, { data: campaigns, error: campaignsErr }] = await Promise.all([
      svc.from("ad_creative_variations")
        .select("id, variation_name, headline, primary_text")
        .in("id", creativeIds),
      campaignIds.length
        ? svc.from("ad_campaigns").select("id, agent_user_id, team_id").eq("brokerage_id", brokerageId).in("id", campaignIds)
        : Promise.resolve({ data: [] }),
    ])
    if (creativesErr || campaignsErr) { console.error("[ad-outcome-loop] creative evidence unreadable:", (creativesErr ?? campaignsErr)?.message); return null }
    const byId = new Map(((creatives ?? []) as Array<{ id: string; variation_name: string | null; headline: string | null; primary_text: string | null }>).map((c) => [c.id, c]))
    const campById = new Map(((campaigns ?? []) as Array<{ id: string; agent_user_id: string | null; team_id: string | null }>).map((c) => [c.id, c]))

    const buildArms = (filter: (camp: { agent_user_id: string | null; team_id: string | null } | undefined) => boolean) => {
      const arms = new Map<string, CreativeArmSample>()
      for (const r of rows) {
        const camp = r.ad_campaign_id ? campById.get(r.ad_campaign_id) : undefined
        if (!filter(camp)) continue
        const c = byId.get(r.ad_creative_id)
        if (!c) continue
        const arm = c.variation_name ?? "unnamed"
        const agg = arms.get(arm) ?? { arm, spend: 0, impressions: 0, clicks: 0, leads: 0 }
        agg.impressions += Number(r.impressions) || 0
        agg.clicks += Number(r.clicks) || 0
        agg.leads += Number(r.leads) || 0
        // spend approximated from CPL × leads when the series carries it
        if (r.cost_per_lead && r.leads) agg.spend += Number(r.cost_per_lead) * Number(r.leads)
        arms.set(arm, agg)
      }
      return [...arms.values()]
    }

    const ladder: Array<{ scope: "agent" | "team" | "brokerage"; filter: (camp: { agent_user_id: string | null; team_id: string | null } | undefined) => boolean }> = []
    if (scope?.agentUserId) ladder.push({ scope: "agent", filter: (c) => c?.agent_user_id === scope.agentUserId })
    if (scope?.teamId) ladder.push({ scope: "team", filter: (c) => c?.team_id === scope.teamId })
    ladder.push({ scope: "brokerage", filter: () => true })

    for (const rung of ladder) {
      const winner = decideWinningArm(buildArms(rung.filter))
      if (!winner) continue
      const exemplar = ((creatives ?? []) as any[]).find((c) => (c.variation_name ?? "unnamed") === winner.arm)
      return {
        arm: winner.arm,
        headline: exemplar?.headline ?? null,
        primaryText: exemplar?.primary_text ?? null,
        basis: winner.basis,
        scope: rung.scope,
      }
    }
    return null
  } catch {
    return null
  }
}

export interface CampaignCplRow {
  campaignId: string
  campaignName: string | null
  spend: number
  leads: number
  /** Wave 108F — the proof inputs: clicks (exposures for the significance test) and the live daily budget. */
  clicks?: number
  dailyBudget?: number
}

/** Wave 108F — the share of the lagging campaign's daily budget one autonomous shift may move. */
const AUTONOMOUS_SHIFT_SHARE = 0.25

/**
 * PURE — is the rebalance PROVEN? The producer's lead rate per click must beat the lagging campaign's at 95 %
 * (strategySignificance — the ONE deterministic statistician, sample floor included). CPL alone is a ratio, not proof.
 * @proofSeam scripts/autonomous-budgeting-guard.ts asserts the proven / unproven controls directly.
 */
export function provenRebalance(rows: CampaignCplRow[], d: { fromCampaignId: string; toCampaignId: string }, significance: (a: { exposures: number; conversions: number }, b: { exposures: number; conversions: number }) => { verdict: string; why: string }): { proven: boolean; why: string } {
  const to = rows.find((r) => r.campaignId === d.toCampaignId), from = rows.find((r) => r.campaignId === d.fromCampaignId)
  if (!to || !from) return { proven: false, why: "campaign rows missing" }
  const s = significance({ exposures: Number(to.clicks ?? 0), conversions: to.leads }, { exposures: Number(from.clicks ?? 0), conversions: from.leads })
  return s.verdict === "a_better" ? { proven: true, why: s.why } : { proven: false, why: `not proven — ${s.why}` }
}

/** PURE: the rebalance decision. Both campaigns need real spend (≥$50) and
 *  the worst CPL must run ≥2× the best (or spend with ZERO leads against a
 *  producing sibling) before a proposal is worth a human's time. */
export function decideBudgetRebalance(rows: CampaignCplRow[]): { fromCampaignId: string; toCampaignId: string; reason: string } | null {
  const read = rows.filter((r) => r.spend >= 50)
  if (read.length < 2) return null
  const cpl = (r: CampaignCplRow) => (r.leads > 0 ? r.spend / r.leads : Number.POSITIVE_INFINITY)
  const ranked = [...read].sort((a, b) => cpl(a) - cpl(b))
  const best = ranked[0], worst = ranked[ranked.length - 1]
  if (best.campaignId === worst.campaignId) return null
  if (best.leads === 0) return null
  const bestCpl = cpl(best), worstCpl = cpl(worst)
  if (worstCpl === Number.POSITIVE_INFINITY) {
    return {
      fromCampaignId: worst.campaignId, toCampaignId: best.campaignId,
      reason: `"${worst.campaignName ?? "campaign"}" has spent $${Math.round(worst.spend)} with zero leads while "${best.campaignName ?? "campaign"}" produces at $${bestCpl.toFixed(0)}/lead`,
    }
  }
  if (worstCpl >= bestCpl * 2) {
    return {
      fromCampaignId: worst.campaignId, toCampaignId: best.campaignId,
      reason: `"${worst.campaignName ?? "campaign"}" runs at $${worstCpl.toFixed(0)}/lead vs $${bestCpl.toFixed(0)}/lead on "${best.campaignName ?? "campaign"}" (${(worstCpl / bestCpl).toFixed(1)}x)`,
    }
  }
  return null
}

/** GATED distribution intelligence: budget-shift proposals ride the
 *  inter-manager bus — a human approves before any money moves. One open
 *  proposal per (from,to) pair (dedup via the signal payload). */
// Module-private since 2026-09-08 — no importer outside this file (category B tranche).
async function proposeBudgetRebalance(svc: any, brokerageId: string, now: Date): Promise<{ proposed: boolean; shifted?: boolean; staleLeftOut: number }> {
  const since = new Date(now.getTime() - 30 * 86_400_000).toISOString()
  // WAVE 159 round QZ (lane QV, RA07) — a refused campaign read is SAID (it used to read as "no live campaigns"), and money
  // follows only readings the ad platform reported: a campaign with a person's imported report inside the 30-day window is
  // left out of the comparison (lib/ads/ad-engagement-decay.ts readingProvenanceOf) — never a budget shift on a CSV.
  const { data: campaigns, error: campaignsErr } = await svc.from("ad_campaigns")
    .select("id, campaign_name, daily_budget, targeting_config")
    .eq("brokerage_id", brokerageId).eq("status", "live").limit(50)
  if (campaignsErr) { console.error("[ad-outcome-loop] live campaigns unreadable:", campaignsErr.message); return { proposed: false, staleLeftOut: 0 } }
  const rows: CampaignCplRow[] = []
  let staleLeftOut = 0
  // EACH CAMPAIGN'S NEWEST READING (wave 159 round QZ, lane XG). An ad_performance row is the platform's last-30-days total as of
  // its sync (lib/kernel/ads.ts newestAdReadingPerCampaign); adding the window's rows weighted each campaign by how often it
  // synced, so the $50 floor and the CPL ratio judged up to 120× the real spend. A campaign with no reading in the window still
  // enters at $0, exactly as before (the floor drops it; its daily budget stays in the envelope's basis).
  // A STALE reading is not a current one (wave 159 round QZ, lane YE, OI-P10-7): a campaign whose newest reading is older than
  // AD_READING_STALE_AFTER_MS at the loop's `now` enters at $0 like a campaign with no reading — money never moves on it — and
  // is counted in staleLeftOut.
  const { newestAdReadingPerCampaign, AD_READING_TIE_WINDOW, AD_READING_STALE_AFTER_MS } = await import("@/lib/kernel/ads")
  for (const c of ((campaigns ?? []) as Array<{ id: string; campaign_name: string | null; daily_budget: number | null; targeting_config?: unknown }>)) {
    if (!readingProvenanceOf(c.targeting_config).verifiedSince(since)) continue
    const { data: perf, error: perfErr } = await svc.from("ad_performance")
      .select("id, ad_campaign_id, captured_at, spend, leads, clicks")
      .eq("ad_campaign_id", c.id).eq("brokerage_id", brokerageId).gte("captured_at", since)
      .order("captured_at", { ascending: false }).limit(AD_READING_TIE_WINDOW)
    // A refused reading is not a campaign with no spend — no comparison is made on a partial set.
    if (perfErr) { console.error("[ad-outcome-loop] readings unreadable:", perfErr.message); return { proposed: false, staleLeftOut } }
    const newest = newestAdReadingPerCampaign((perf ?? []) as any[], { now, staleAfterMs: AD_READING_STALE_AFTER_MS })
    const stale = newest.stale.has(String(c.id))
    if (stale) staleLeftOut++
    const reading = (stale ? null : newest.byCampaign.get(String(c.id)) ?? null) as any
    rows.push({ campaignId: c.id, campaignName: c.campaign_name, spend: Number(reading?.spend) || 0, leads: Number(reading?.leads) || 0, clicks: Number(reading?.clicks) || 0, dailyBudget: Number(c.daily_budget ?? 0) })
  }
  const decision = decideBudgetRebalance(rows)
  if (!decision) return { proposed: false, staleLeftOut }

  // An agent's or a team's own money is never compared into the brokerage's envelope or its approval queue (OI-W160-12).
  const { holdShiftForPayer } = await import("@/lib/ads/ad-manager")
  const daily = (id: string) => Number(rows.find((r) => r.campaignId === id)?.dailyBudget ?? 0)
  const step = Math.floor(daily(decision.fromCampaignId) * AUTONOMOUS_SHIFT_SHARE)
  try {
    if (await holdShiftForPayer(svc, brokerageId, [{ id: decision.fromCampaignId, daily: daily(decision.fromCampaignId) - step }, { id: decision.toCampaignId, daily: daily(decision.toCampaignId) + step }], decision.reason)) return { proposed: false, staleLeftOut }
  } catch (e) { console.error("[ad-outcome-loop]", (e as Error).message); return { proposed: false, staleLeftOut } }

  // Wave 108F — CONTROLLED AUTONOMOUS BUDGETING: a PROVEN rebalance inside the tenant's ads_budget_shift envelope
  // (≤ pct of the live monthly budget, consumed atomically through the ONE enforcement function) moves without a
  // human; anything unproven, over the envelope, or refused falls through to the gated proposal below — unchanged.
  const shifted = await autonomousShift(svc, brokerageId, rows, decision)
  if (shifted) return { proposed: false, shifted: true, staleLeftOut }

  // Dedup: an unactioned rebalance for the same pair inside 14 days stands.
  const dedupSince = new Date(now.getTime() - 14 * 86_400_000).toISOString()
  const { data: dup } = await svc.from("manager_signals")
    .select("id")
    .eq("brokerage_id", brokerageId).eq("signal_type", "budget_rebalance")
    .contains("payload", { from_campaign_id: decision.fromCampaignId, to_campaign_id: decision.toCampaignId })
    .gte("created_at", dedupSince).limit(1).maybeSingle()
  if (dup) return { proposed: false, staleLeftOut }

  await publishManagerSignal({
    brokerageId, fromManager: "ads_manager", toManager: "campaign_orchestrator",
    signalType: "budget_rebalance",
    message: `Budget follows performance: ${decision.reason}. Approve shifting daily budget from the lagging campaign to the producer.`,
    entityType: "ad_campaign", entityId: decision.toCampaignId,
    payload: { from_campaign_id: decision.fromCampaignId, to_campaign_id: decision.toCampaignId, reason: decision.reason },
  }, svc)
  return { proposed: true, staleLeftOut }
}

/** Wave 108F — try the envelope-bound shift; true only when money moved. Never throws. */
async function autonomousShift(svc: any, brokerageId: string, rows: CampaignCplRow[], decision: { fromCampaignId: string; toCampaignId: string; reason: string }): Promise<boolean> {
  try {
    const { strategySignificance } = await import("@/lib/intelligence/strategy-learning")
    const proof = provenRebalance(rows, decision, strategySignificance)
    if (!proof.proven) return false
    const from = rows.find((r) => r.campaignId === decision.fromCampaignId)!
    const basisUsd = rows.reduce((s, r) => s + Number(r.dailyBudget ?? 0), 0) * 30
    const dailyShift = Math.floor(Number(from.dailyBudget ?? 0) * AUTONOMOUS_SHIFT_SHARE)
    if (!(dailyShift >= 1)) return false
    const { consumeAutonomyEnvelope, releaseAutonomyEnvelope } = await import("@/lib/kernel/autonomy-budgets")
    const env = await consumeAutonomyEnvelope(svc, {
      brokerageId, envelope: "ads_budget_shift", amount: dailyShift * 30, basisUsd, reasonCode: "CAMPAIGN_STEP",
      reasonDetail: `shift $${dailyShift}/day: ${decision.reason}; ${proof.why}`, subject: { type: "ad_campaign", id: decision.toCampaignId },
      idempotencyKey: `ads.shift:${decision.fromCampaignId}:${decision.toCampaignId}:${new Date().toISOString().slice(0, 10)}`,
    })
    if (!env.allowed) return false
    const { executeAutonomousBudgetShift } = await import("@/lib/ads/ad-manager")
    const r = await executeAutonomousBudgetShift(svc, { brokerageId, fromCampaignId: decision.fromCampaignId, toCampaignId: decision.toCampaignId, dailyShiftUsd: dailyShift, policyRef: env.policyRef, reason: `${decision.reason}; ${proof.why}` })
    if (!r.ok) {
      const rel = await releaseAutonomyEnvelope(svc, { brokerageId, consumptionId: env.consumptionId, reason: `shift not executed: ${r.error ?? "refused"}` })
      if (!rel.ok) console.error(`[ad-outcome-loop] envelope not released after a failed shift: ${rel.error}`)
      return false
    }
    return true
  } catch (e) {
    console.error(`[ad-outcome-loop] autonomous shift skipped: ${(e as Error).message}`)
    return false
  }
}

/** The weekly loop pass per brokerage with live campaigns. `now` is the caller's clock (the sweep's one read, or a guard's
 *  fixed instant): the 30-day window, the stale-reading rule (lane YE) and the dedup window all measure from it. */
export async function runAdOutcomeLoop(svc: any, now: Date = new Date()): Promise<{ rebalancesProposed: number; loopErrors: number; staleCampaignsLeftOut: number }> {
  const out = { rebalancesProposed: 0, loopErrors: 0, staleCampaignsLeftOut: 0 }
  const { data: rows } = await svc.from("ad_campaigns")
    .select("brokerage_id").eq("status", "live").limit(1000)
  const brokerages = Array.from(new Set(((rows ?? []) as Array<{ brokerage_id: string }>).map((r) => r.brokerage_id)))
  for (const brokerageId of brokerages) {
    try {
      const r = await proposeBudgetRebalance(svc, brokerageId, now)
      if (r.proposed) out.rebalancesProposed++
      out.staleCampaignsLeftOut += r.staleLeftOut
    } catch { out.loopErrors++ }
  }
  return out
}
