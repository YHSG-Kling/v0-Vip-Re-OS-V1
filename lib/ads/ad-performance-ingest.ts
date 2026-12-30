/**
 * lib/ads/ad-performance-ingest.ts
 *
 * Wave 42 — pulls REAL ad performance from the platforms into ad_performance, so
 * the Ads Manager optimizes on actual cost-per-lead instead of seeded data. For
 * each live campaign, resolve the connector for its platform, fetch performance,
 * and upsert a snapshot row. The provider row → ad_performance column mapping is
 * pure (unit-tested); the fetch is credential-gated (skips cleanly with no token).
 */
import { createServiceClient } from "@/lib/supabase/service"
import { getConnector, loadConnectorCredential } from "./connectors/registry"
import { adOwnerOfCampaign } from "./connection-status"
import { adProviderSaysServing, isPerformancePending, type PerformanceFetchResult, type ProviderPerformanceRow } from "./connectors/types"
import { recordAdPerformanceSnapshot, detectCreativeFatigue } from "./creative-fatigue-runner"
import { stampReadingProvenance } from "./ad-engagement-decay"

/** Pure: provider performance row → ad_performance insert payload. */
export function toAdPerformanceRow(brokerageId: string, campaignId: string, p: ProviderPerformanceRow): Record<string, unknown> {
  return {
    brokerage_id:    brokerageId,
    ad_campaign_id:  campaignId,
    captured_at:     new Date().toISOString(),
    spend:           p.spend,
    impressions:     p.impressions,
    clicks:          p.clicks,
    ctr:             p.ctr,
    leads:           p.leads,
    conversions:     p.conversions,
    cost_per_lead:   p.costPerLead,
    revenue_attributed: p.revenue,
    // VIDEO COUNTS (wave 159, lane ZV; columns from owner packet m1471) — written only when the platform REPORTED them, so a
    // row never claims zero plays it did not count. ingestAdPerformance drops them and retries when the columns are absent.
    ...(p.videoPlays3s != null ? { video_plays_3s: p.videoPlays3s } : {}),
    ...(p.videoThruplays != null ? { video_thruplays: p.videoThruplays } : {}),
    ...(p.linkClicks != null ? { link_clicks: p.linkClicks } : {}),
  }
}

/** The video-count columns m1471 adds — dropped from a row when the database does not have them yet. */
const VIDEO_COUNT_COLUMNS = ["video_plays_3s", "video_thruplays", "link_clicks"] as const

/**
 * Insert one reading. PGRST204 / 42703 refuse the WHOLE row when it names a column the database lacks (CLAUDE.md §3), so a
 * reading carrying video counts before m1471 is applied is retried WITHOUT them — the spend / clicks / leads still land, and
 * the drop is SAID (videoCountsDropped), never silent.
 */
export async function insertAdPerformanceReading(
  supabase: { from: (t: string) => any }, row: Record<string, unknown>,
): Promise<{ error: { message: string; code?: string } | null; videoCountsDropped: boolean }> {
  const first = await supabase.from("ad_performance").insert(row)
  const err = first?.error as { message: string; code?: string } | null
  const hasVideo = VIDEO_COUNT_COLUMNS.some((c) => c in row)
  if (err && hasVideo && (["PGRST204", "42703"].includes(String(err.code ?? "")) || /column/i.test(err.message ?? ""))) {
    const slim = Object.fromEntries(Object.entries(row).filter(([k]) => !(VIDEO_COUNT_COLUMNS as readonly string[]).includes(k)))
    const retry = await supabase.from("ad_performance").insert(slim)
    return { error: (retry?.error as { message: string; code?: string } | null) ?? null, videoCountsDropped: true }
  }
  return { error: err ?? null, videoCountsDropped: false }
}

export interface IngestResult {
  campaigns: number
  ingested: number
  skipped: number
  /** ad_performance_history rows appended this pass (the time-series the fatigue monitor reads). */
  historyRecorded: number
  /** Campaigns whose CTR decay crossed the HIGH-risk bar and raised a gated creative_fatigue signal. */
  fatigued: number
}

/**
 * For every LIVE campaign in a brokerage, fetch performance from its platform and
 * write an ad_performance snapshot. Best-effort per campaign. A campaign with no
 * external id or no connected credential is skipped (not an error).
 */
export async function ingestAdPerformance(
  brokerageId: string, client?: ReturnType<typeof createServiceClient>,
): Promise<IngestResult> {
  const supabase = client ?? createServiceClient()
  const { data: campaigns, error: campaignsError } = await supabase
    .from("ad_campaigns")
    .select("id, platform, status, targeting_config, campaign_name, agent_user_id, team_id")
    .eq("brokerage_id", brokerageId)
    .in("status", ["live", "launching", "paused"]) // paused: only those awaiting activation at the provider (filtered below)
  if (campaignsError) {
    // supabase-js RESOLVES a refusal; an un-read error here reported "0 live
    // campaigns" for a tenant whose read was refused.
    console.error("[ad-performance-ingest] ad_campaigns read refused:", campaignsError.message)
    return { campaigns: 0, ingested: 0, skipped: 0, historyRecorded: 0, fatigued: 0 }
  }
  // WAVE 160 (lane F5): a campaign created paused at the provider is asked for its status each pass and becomes 'live' only when
  // the provider says it is serving. A campaign someone paused here is not one of them.
  const live = ((campaigns ?? []) as Array<{ id: string; platform: string; status?: string; targeting_config: Record<string, unknown> | null; campaign_name: string | null }>)
    // Round 3: a campaign paused here keeps having its spend recorded until the platform has confirmed the pause.
    .filter((c) => c.status !== "paused" || c.targeting_config?.provider_activation === "awaiting"
      || (!!c.targeting_config?.external_campaign_id && !c.targeting_config?.provider_pause_confirmed_at))

  let ingested = 0, skipped = 0, historyRecorded = 0, fatigued = 0
  const ingestedCampaigns: Array<{ id: string; name: string | null }> = []
  // Cache one credential per platform per brokerage.
  const credCache = new Map<string, Awaited<ReturnType<typeof loadConnectorCredential>>>()

  for (const c of live) {
    const connector = getConnector(c.platform)
    if (!connector) { skipped++; continue }
    // The platform's campaign id is stored on targeting_config.external_campaign_id once launched.
    const externalId = (c.targeting_config?.external_campaign_id as string | undefined) ?? null
    if (!externalId) { skipped++; continue }
    // Read on the account that paid.
    const pin = (c.targeting_config?.payer as { credential_id?: string | null } | undefined)?.credential_id
    const owner = adOwnerOfCampaign(c as { agent_user_id?: string | null; team_id?: string | null; targeting_config?: unknown })
    const account = `${c.platform}:${pin ?? JSON.stringify(owner)}`
    if (!credCache.has(account)) credCache.set(account, await loadConnectorCredential(brokerageId, c.platform, supabase, { credentialId: pin, owner }))
    const cred = credCache.get(account)
    if (!cred) { skipped++; continue }

    // THE PROVIDER'S OWN STATUS (wave 146, lane 146E — ruling 8 "submission/status, approval" readback): a connector
    // that publishes one (GroundTruth, StackAdapt) is asked each pass and its word is RECORDED on the campaign
    // (targeting_config.provider_status) — never mapped onto our status ladder silently. A refused read is recorded as
    // such, not as a state. Best-effort: the performance pull below runs either way.
    if (connector.fetchStatus) {
      try {
        const st = await connector.fetchStatus({ campaignExternalId: externalId, cred })
        const providerStatus = st.ok
          ? { state: st.state, review: st.review, read_at: new Date().toISOString() }
          : { state: null, review: null, read_error: st.reason, read_at: new Date().toISOString() }
        const nextCfg = { ...(c.targeting_config ?? {}), provider_status: providerStatus }
        const { error: statusErr } = await supabase.from("ad_campaigns").update({ targeting_config: nextCfg }).eq("id", c.id).eq("brokerage_id", brokerageId)
        if (statusErr) console.error("[ad-performance-ingest] provider_status write refused:", statusErr.message)
        else c.targeting_config = nextCfg
      } catch (e) {
        console.error("[ad-performance-ingest] provider status read failed for", c.id, (e as Error).message)
      }
    }

    if (c.status === "paused") {
      const state = (c.targeting_config?.provider_status as { state?: string | null } | undefined)?.state
      const awaiting = c.targeting_config?.provider_activation === "awaiting"
      const serving = adProviderSaysServing(state)
      // Switched on (or unconfirmed paused) → its spend is recorded. Created-paused and waiting to be turned on → nothing to read.
      if (awaiting && !serving && !["requested", "switching_on"].includes(String(c.targeting_config?.activation_step))) { skipped++; continue }
      const patch: Record<string, unknown> | null = serving
        // The platform says it is serving: the OS does not go on calling it paused.
        ? { provider_activation: null, provider_activation_note: null, ...(awaiting ? {} : { pause_failed: "the ad platform still reports it running" }) }
        : !awaiting && state === "paused" ? { provider_pause_confirmed_at: new Date().toISOString() } : null
      if (patch) {
        const nextCfg = { ...(c.targeting_config ?? {}), ...patch }
        const { data: moved, error: moveErr } = await supabase.from("ad_campaigns").update({ status: serving ? "live" : "paused", targeting_config: nextCfg })
          .eq("id", c.id).eq("brokerage_id", brokerageId).eq("status", "paused").select("id")
        if (moveErr || !Array.isArray(moved) || moved.length !== 1) {
          console.error("[ad-performance-ingest] the provider's status for this campaign was not recorded:", c.id, moveErr?.message ?? "no row matched")
          skipped++; continue
        }
        c.targeting_config = nextCfg
      }
    }

    const providerState = (c.targeting_config?.provider_state as Record<string, unknown> | undefined) ?? undefined
    let perf: PerformanceFetchResult
    try {
      perf = await connector.fetchPerformance({ campaignExternalId: externalId, sinceIso: new Date(Date.now() - 30 * 86_400_000).toISOString(), cred, providerState })
    } catch (e) {
      console.error("[ad-performance-ingest] fetch failed for", c.id, (e as Error).message)
      skipped++; continue
    }
    if (isPerformancePending(perf)) {
      // An async provider (Vibe reports) answers on a later pass; carry its
      // state on the row. A refused write is logged, not read as "carried".
      const { error: stateError } = await supabase.from("ad_campaigns")
        .update({ targeting_config: { ...(c.targeting_config ?? {}), provider_state: perf.providerState } })
        .eq("id", c.id).eq("brokerage_id", brokerageId)
      if (stateError) console.error("[ad-performance-ingest] provider_state write refused:", stateError.message)
      skipped++; continue
    }
    if (!perf) { skipped++; continue }
    const { error, videoCountsDropped } = await insertAdPerformanceReading(supabase, toAdPerformanceRow(brokerageId, c.id, perf))
    if (videoCountsDropped) console.error("[ad-performance-ingest] video counts not stored — ad_performance has no video columns yet (owner packet m1471)")
    if (!error) ingested++; else skipped++
    if (error) continue

    // WAVE 159 round QZ (lane QV, RA07) — WHERE THIS READING CAME FROM. The newest reading of this campaign is now the ad
    // platform's own report; the Ads Manager rotates, learns and moves budget only on such readings
    // (lib/ads/ad-engagement-decay.ts readingProvenanceOf). A refused or unmatched stamp is said, never read as recorded.
    {
      const nextCfg = stampReadingProvenance(c.targeting_config, { source: "provider_api", platform: c.platform, at: new Date().toISOString() })
      const { data: stamped, error: stampErr } = await supabase.from("ad_campaigns").update({ targeting_config: nextCfg }).eq("id", c.id).eq("brokerage_id", brokerageId).select("id")
      if (stampErr) console.error("[ad-performance-ingest] reading provenance write refused:", stampErr.message)
      else if (!Array.isArray(stamped) || stamped.length !== 1) console.error("[ad-performance-ingest] reading provenance write matched no campaign:", c.id)
      else c.targeting_config = nextCfg
    }

    // Wave 106 (106C) — the Ads Manager WRITES PERFORMANCE BACK to the asset it tested: every creative
    // variation of this campaign that was backed by an Asset Manager asset (source_marketing_asset_id)
    // folds this reading into marketing_assets.performance, and the Asset Manager learns from it
    // (lib/kernel/media-intelligence.ts learnFromPerformance → media-kind improvement proposal,
    // recommendation mode). Best-effort per asset; a refused read is logged, never read as "no assets".
    try {
      const { data: variations, error: varErr } = await supabase.from("ad_creative_variations")
        .select("id, source_marketing_asset_id").eq("ad_campaign_id", c.id).eq("brokerage_id", brokerageId)
        .not("source_marketing_asset_id", "is", null).limit(20)
      if (varErr) console.error("[ad-performance-ingest] ad_creative_variations read refused:", varErr.message)
      const assetIds = [...new Set(((variations ?? []) as Array<{ source_marketing_asset_id: string | null }>).map((v) => v.source_marketing_asset_id).filter((x): x is string => !!x))]
      if (assetIds.length > 0) {
        const { learnFromPerformance } = await import("@/lib/kernel/media-intelligence")
        const geo = (c.targeting_config?.geo ?? null) as { city?: string; cities?: string[] } | null
        for (const assetId of assetIds) {
          const learned = await learnFromPerformance(supabase, { brokerageId, assetId, sample: { impressions: perf.impressions, clicks: perf.clicks, leads: perf.leads, spendUsd: perf.spend, market: geo?.city ?? geo?.cities?.[0] ?? null, source: `ad_performance:${c.platform}`, snapshotKey: `ad_campaign:${c.id}` } })
          if (!learned.ok) console.error("[ad-performance-ingest] asset performance not learned:", assetId, learned.error)
        }
      }
    } catch (e) { console.error("[ad-performance-ingest] media learning failed:", (e as Error).message) }

    // THE TIME-SERIES HALF (wired 2026-09-03). ad_performance keeps only the
    // latest reading per pass; ad_performance_history is what
    // lib/ads/creative-fatigue-runner.ts detectCreativeFatigue and
    // lib/ads/ad-outcome-loop.ts read — and NOTHING wrote it, so the fatigue
    // monitor (manager-registry creative_fatigue) always saw an empty series.
    const recorded = await recordAdPerformanceSnapshot({
      brokerageId, adCampaignId: c.id,
      ctr: perf.ctr, impressions: perf.impressions, clicks: perf.clicks,
      leads: perf.leads, costPerLead: perf.costPerLead,
    }, supabase)
    if (recorded) historyRecorded++
    ingestedCampaigns.push({ id: c.id, name: c.campaign_name ?? null })
  }

  // FATIGUE DETECTION runs AFTER this pass's readings land, per campaign. It
  // proposes a GATED refresh on the inter-manager bus only on HIGH risk and is
  // honest on thin data (the pure engine refuses to alarm on < MIN_SAMPLE points).
  for (const c of ingestedCampaigns) {
    try {
      const r = await detectCreativeFatigue({ brokerageId, adCampaignId: c.id, campaignName: c.name }, supabase)
      if (r.flagged) fatigued++
    } catch (e) {
      console.error("[ad-performance-ingest] fatigue detection failed for", c.id, (e as Error).message)
    }
  }
  return { campaigns: live.length, ingested, skipped, historyRecorded, fatigued }
}
