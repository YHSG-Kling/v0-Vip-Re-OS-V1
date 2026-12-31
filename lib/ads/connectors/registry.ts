/**
 * lib/ads/connectors/registry.ts
 *
 * Wave 42 — resolve the right ad connector for a platform + load that platform's
 * stored credential. Adding a vendor (LinkedIn/TikTok) = one entry here. instagram
 * shares Meta's Graph API, so it maps to the Meta connector.
 */
import { CREDENTIAL_FOUND } from "@/lib/connections/connection-truth"
import { createServiceClient } from "@/lib/supabase/service"
import type { AdConnector, ConnectorCredential } from "./types"
import { metaConnector } from "./meta"
import { googleConnector } from "./google"
import { decryptSecret } from "@/lib/security/secret-crypto"
import { adCredentialPlatform, resolveAdAccount, type AdOwner } from "@/lib/ads/connection-status"
import type { PerformanceFetchResult, PerformanceQuery, PublishArgs, PublishResult } from "./types"
import { deriveMetrics } from "./types"
import type { AudiencePushArgs, AudienceSyncResult, ProviderStatusQuery, ProviderStatusResult } from "./types"

// TOMBSTONE: lib/ads/connectors/vibe-ctv.ts merged here (its one importer); this file is the survivor.
/**
 * lib/ads/connectors/vibe-ctv.ts
 *
 * The STREAMING-TV connector (Vibe.co) in the one ad-connector contract, so the
 * Ads Manager's loop — launch → ingest performance → judge on real outcomes →
 * scale/pause — runs for `vibe_ctv` exactly as it does for Meta and Google.
 *
 * This file spells NO Vibe HTTP of its own (§6 — one vocabulary per function).
 * Every call delegates to lib/providers/vibe.ts, the survivor: publish is
 * `dispatchCtvCampaign` (advertiser → creative upload → campaign → strategy →
 * PUBLISH), performance is the async report pair
 * `requestVibeCampaignReport` / `readVibeCampaignReport`.
 *
 * Imports of the provider are DYNAMIC: lib/providers/vibe.ts is `server-only`,
 * and this registry entry is reached from plain `tsx` guard simulators that
 * load lib/ads/connectors/registry.ts (lib/ads/ad-lead-intake.ts records the
 * same reason for the same pattern).
 *
 * HONESTY: audiences on Vibe are hashed-email (HEM) syncs under an advertiser,
 * not Meta-style custom audiences; that lane is not built here, and the two
 * audience methods say so rather than returning a fabricated ok.
 */

export const VIBE_CTV_PLATFORM = "vibe_ctv"

/** The registry credential projection carries the Vibe client secret and the
 *  advertiser config; rebuild the four-field credential the provider needs. */
function toVibeCredential(cred: ConnectorCredential) {
  return {
    apiKey: cred.accessToken,
    apiSecret: (cred.config.api_secret as string | undefined) ?? null,
    accountId: cred.accountId,
    config: cred.config,
    brokerageId: cred.brokerageId ?? null,
  }
}

export const vibeCtvConnector: AdConnector = {
  platform: VIBE_CTV_PLATFORM,

  /** The structure names OUR staged campaign row; the provider reads its
   *  creative/geo/budget from that row and publishes on Vibe. */
  async publishCampaign(args: PublishArgs): Promise<PublishResult> {
    const campaignId = String(args.structure.campaign_id ?? "")
    if (!campaignId) return { ok: false, error: "structure.campaign_id required — a CTV publish reads the staged ad_campaigns row" }
    // The SAME broadcast gate the executor/action door runs (wave 144, lane 144H): an approved public video with a READY
    // TV master, set as the creative — or no publish. No tenant on the credential = no publish (fail closed).
    if (!args.cred.brokerageId) return { ok: false, error: "vibe_ctv: the credential names no tenant — the broadcast gate cannot run, so nothing is published" }
    const { ensureCtvBroadcastReady } = await import("@/lib/ads/ctv-campaign")
    const gate = await ensureCtvBroadcastReady({ campaignId, brokerageId: args.cred.brokerageId })
    if (!gate.ok) return { ok: false, error: `vibe_ctv: not published — ${gate.reason}` }
    const { dispatchCtvCampaign } = await import("@/lib/providers/vibe")
    const r = await dispatchCtvCampaign(campaignId)
    return r.dispatched && r.vibeCampaignId
      ? { ok: true, externalCampaignId: r.vibeCampaignId }
      : { ok: false, error: r.reason }
  },

  async pushCustomAudience() {
    return { ok: false, recordsSynced: 0, recordsRejected: 0, error: "vibe_ctv: CRM audiences are HEM syncs under a Vibe advertiser — not wired; targeting is geography + device only (Fair Housing)" }
  },

  async createLookalike() {
    return { ok: false, recordsSynced: 0, recordsRejected: 0, error: "vibe_ctv: lookalike audiences are not offered on the streaming-TV lane" }
  },

  /**
   * Two-phase, because Vibe reporting is async (POST /reports → poll → download):
   *   pass N   — no pending report → request one, return pending {report_id}
   *   pass N+1 — read it; READY → the row (and request the next window);
   *              still processing → pending again; failed → drop the id so the
   *              next pass requests afresh.
   * "clicks" for a TV spot = attributed page views (see VibePerformanceTotals).
   */
  async fetchPerformance(args: PerformanceQuery): Promise<PerformanceFetchResult> {
    const { requestVibeCampaignReport, readVibeCampaignReport } = await import("@/lib/providers/vibe")
    const conn = toVibeCredential(args.cred)
    const pendingId = (args.providerState?.vibe_report_id as string | undefined) ?? null
    if (!pendingId) {
      const { reportId } = await requestVibeCampaignReport({ conn, vibeCampaignId: args.campaignExternalId, sinceIso: args.sinceIso })
      return { pending: true, providerState: { vibe_report_id: reportId, vibe_report_requested_at: new Date().toISOString() } }
    }
    const out = await readVibeCampaignReport(conn, pendingId, args.campaignExternalId)
    if (out.kind === "pending") return { pending: true, providerState: { ...args.providerState, vibe_report_id: pendingId } }
    if (out.kind === "failed") {
      console.error("[vibe-ctv] report failed, will re-request next pass:", out.reason)
      return { pending: true, providerState: { vibe_report_id: null, vibe_report_last_error: out.reason } }
    }
    const t = out.row
    const clicks = t.pageViews
    const leads = t.leads
    const spend = Math.round(t.spend * 100) / 100
    return {
      spend,
      impressions: t.impressions,
      clicks,
      leads,
      conversions: t.purchases + t.signups,
      revenue: Math.round(t.purchaseAmount * 100) / 100,
      ...deriveMetrics({ spend, impressions: t.impressions, clicks, leads }),
    }
  },
}


// TOMBSTONE: lib/ads/connectors/groundtruth.ts merged here (its one importer); this file is the survivor.
/**
 * lib/ads/connectors/groundtruth.ts
 *
 * GroundTruth in the ONE ad-connector contract (wave 146, lane 146E — owner ruling 8: "groundtruth and stackadapt are
 * 2 tv connections"), so the Ads Manager's loop — launch → ingest performance → judge → scale/pause — runs for
 * `groundtruth` exactly as for Meta, Google, Vibe and ChatGPT. This file spells NO GroundTruth HTTP of its own (§6):
 * every call delegates to lib/providers/groundtruth-ads.ts, which is `server-only`, so it is imported DYNAMICALLY
 * (the registry is reached from plain tsx proofs — lib/ads/connectors/vibe-ctv.ts records the same reason).
 *
 * THE TV GATE IS THE SAME ONE: publish runs lib/ads/ctv-campaign.ts ensureCtvBroadcastReady (an approved public
 * video, a READY TV master, an approved topic when the spot has one) BEFORE the provider is asked — no tenant on the
 * credential = no publish (fail closed). Only the CTV format is built; GroundTruth's other formats are not TV and are
 * not offered here (GROUNDTRUTH_DECLARATION.nonTvFormats).
 *
 * HONESTY: the audience methods refuse — GroundTruth publishes no first-party audience upload (declared "unknown"),
 * and a lookalike seeded from OUR audience is not documented either.
 */

export const GROUNDTRUTH_PLATFORM = "groundtruth"

function toGroundtruthCredential(cred: ConnectorCredential) {
  return {
    apiKey: cred.accessToken,
    apiSecret: (cred.config.api_secret as string | undefined) ?? null,
    accountId: cred.accountId,
    config: cred.config,
    brokerageId: cred.brokerageId ?? null,
  }
}

const groundtruthConnector: AdConnector = {
  platform: GROUNDTRUTH_PLATFORM,

  async publishCampaign(args: PublishArgs): Promise<PublishResult> {
    const campaignId = String(args.structure.campaign_id ?? "")
    if (!campaignId) return { ok: false, error: "structure.campaign_id required — a GroundTruth publish reads the staged ad_campaigns row" }
    if (!args.cred.brokerageId) return { ok: false, error: "groundtruth: the credential names no tenant — the broadcast gate cannot run, so nothing is published" }
    const { ensureCtvBroadcastReady } = await import("@/lib/ads/ctv-campaign")
    const gate = await ensureCtvBroadcastReady({ campaignId, brokerageId: args.cred.brokerageId })
    if (!gate.ok) return { ok: false, error: `groundtruth: not published — ${gate.reason}` }
    const { launchGroundtruthCampaign } = await import("@/lib/providers/groundtruth-ads")
    const r = await launchGroundtruthCampaign(campaignId)
    return r.dispatched && r.groundtruthCampaignId
      ? { ok: true, externalCampaignId: r.groundtruthCampaignId }
      : { ok: false, error: r.reason }
  },

  async pushCustomAudience() {
    const { GROUNDTRUTH_DECLARATION } = await import("@/lib/providers/groundtruth-ads")
    return { ok: false, recordsSynced: 0, recordsRejected: 0, error: `groundtruth: no first-party audience upload is published — ${GROUNDTRUTH_DECLARATION.capabilities.audience_sync.evidence}` }
  },

  async createLookalike() {
    return { ok: false, recordsSynced: 0, recordsRejected: 0, error: "groundtruth: a lookalike seeded from this OS's audience is not documented (ad groups carry lookalike_audience_scale over GroundTruth's own audiences only)" }
  },

  async fetchPerformance(args: PerformanceQuery): Promise<PerformanceFetchResult> {
    const { fetchGroundtruthCampaignTotals } = await import("@/lib/providers/groundtruth-ads")
    const t = await fetchGroundtruthCampaignTotals(toGroundtruthCredential(args.cred), args.campaignExternalId, args.sinceIso)
    // A TV ad has no lead form: leads are counted where the viewer lands (utm attribution), never invented here.
    const leads = 0
    return {
      spend: t.spend, impressions: t.impressions, clicks: t.clicks, leads, conversions: t.conversions, revenue: 0,
      ...deriveMetrics({ spend: t.spend, impressions: t.impressions, clicks: t.clicks, leads }),
    }
  },

  async fetchStatus(args: ProviderStatusQuery): Promise<ProviderStatusResult> {
    const { readGroundtruthCampaignStatus } = await import("@/lib/providers/groundtruth-ads")
    const r = await readGroundtruthCampaignStatus(toGroundtruthCredential(args.cred), args.campaignExternalId)
    return r.ok ? { ok: true, state: r.status, review: null } : { ok: false, reason: r.reason }
  },
}


// TOMBSTONE: lib/ads/connectors/stackadapt.ts merged here (its one importer); this file is the survivor.
/**
 * lib/ads/connectors/stackadapt.ts
 *
 * StackAdapt in the ONE ad-connector contract (wave 146, lane 146E — owner ruling 8: the second TV connection).
 * Spells NO StackAdapt GraphQL of its own (§6): every call delegates to lib/providers/stackadapt-ads.ts
 * (`server-only`, imported DYNAMICALLY — the registry is reached from plain tsx proofs).
 *
 * THE TV GATE IS THE SAME ONE: publish runs lib/ads/ctv-campaign.ts ensureCtvBroadcastReady before StackAdapt is
 * asked. Only the CTV campaign type is built; StackAdapt's NATIVE / DISPLAY / VIDEO / AUDIO / DOOH are not TV and
 * are not offered here (STACKADAPT_DECLARATION.nonTvFormats).
 *
 * AUDIENCES: StackAdapt documents a CRM segment of hashed identifiers (createCrmSegmentWithPii), so the
 * Customer-Match half of syncAudience (lib/kernel/ads.ts — consent, fair-housing, persona and source-rule gates all
 * run BEFORE a connector is reached) can push to it. Performance is ASYNC (campaignDelivery answers Progress while it
 * computes), so the connector returns the shared pending marker and the ingest asks again next pass.
 */

export const STACKADAPT_PLATFORM = "stackadapt"

function toStackadaptCredential(cred: ConnectorCredential) {
  return { apiKey: cred.accessToken, accountId: cred.accountId, config: cred.config, brokerageId: cred.brokerageId ?? null }
}

const stackadaptConnector: AdConnector = {
  platform: STACKADAPT_PLATFORM,

  async publishCampaign(args: PublishArgs): Promise<PublishResult> {
    const campaignId = String(args.structure.campaign_id ?? "")
    if (!campaignId) return { ok: false, error: "structure.campaign_id required — a StackAdapt publish reads the staged ad_campaigns row" }
    if (!args.cred.brokerageId) return { ok: false, error: "stackadapt: the credential names no tenant — the broadcast gate cannot run, so nothing is published" }
    const { ensureCtvBroadcastReady } = await import("@/lib/ads/ctv-campaign")
    const gate = await ensureCtvBroadcastReady({ campaignId, brokerageId: args.cred.brokerageId })
    if (!gate.ok) return { ok: false, error: `stackadapt: not published — ${gate.reason}` }
    const { launchStackadaptCampaign } = await import("@/lib/providers/stackadapt-ads")
    const r = await launchStackadaptCampaign(campaignId)
    return r.dispatched && r.stackadaptCampaignId
      ? { ok: true, externalCampaignId: r.stackadaptCampaignId }
      : { ok: false, error: r.reason }
  },

  async pushCustomAudience(args: AudiencePushArgs): Promise<AudienceSyncResult> {
    const { pushStackadaptCrmSegment } = await import("@/lib/providers/stackadapt-ads")
    return pushStackadaptCrmSegment(toStackadaptCredential(args.cred), { name: args.audienceName, externalSegmentId: args.externalAudienceId, members: args.members })
  },

  async createLookalike() {
    return { ok: false, recordsSynced: 0, recordsRejected: 0, error: "stackadapt: lookalike expansion is a CAMPAIGN audience setting (CampaignAudienceInput.lookalikeExpansion), not a standalone seeded audience — not offered on the TV lane" }
  },

  async fetchPerformance(args: PerformanceQuery): Promise<PerformanceFetchResult> {
    const { fetchStackadaptCampaignDelivery } = await import("@/lib/providers/stackadapt-ads")
    const r = await fetchStackadaptCampaignDelivery(toStackadaptCredential(args.cred), args.campaignExternalId, args.sinceIso)
    if (r.pending) return { pending: true, providerState: { ...(args.providerState ?? {}), stackadapt_delivery_pending_at: new Date().toISOString() } }
    const t = r.totals
    const leads = 0
    return {
      spend: t.spend, impressions: t.impressions, clicks: t.clicks, leads, conversions: t.conversions, revenue: t.conversionRevenue,
      ...deriveMetrics({ spend: t.spend, impressions: t.impressions, clicks: t.clicks, leads }),
    }
  },

  async fetchStatus(args: ProviderStatusQuery): Promise<ProviderStatusResult> {
    const { readStackadaptCampaignStatus } = await import("@/lib/providers/stackadapt-ads")
    const r = await readStackadaptCampaignStatus(toStackadaptCredential(args.cred), args.campaignExternalId)
    if (!r.ok) return { ok: false, reason: r.reason }
    const state = (r.state ?? "unknown").toLowerCase()
    return { ok: true, state, review: state === "pending" || state === "rejected" ? state : null }
  },
}


// TOMBSTONE: lib/ads/connectors/chatgpt.ts merged here (its one importer); this file is the survivor.
/**
 * lib/ads/connectors/chatgpt.ts
 *
 * The CHATGPT ADS connector (OpenAI Advertiser API) in the one ad-connector
 * contract, so the Ads Manager's loop — launch → ingest performance → judge on
 * real outcomes → scale/pause — runs for `chatgpt` exactly as for Meta, Google
 * and streaming TV.
 *
 * This file spells NO OpenAI Ads HTTP of its own (§6): publish delegates to
 * lib/providers/openai-ads.ts dispatchChatgptCampaign (the documented chain
 * account → geo lookup → upload → campaign → ad group → ad → activate);
 * performance to fetchOpenaiCampaignInsights. The provider is `server-only`, so
 * it is imported DYNAMICALLY (the registry is reached from plain tsx proofs —
 * lib/ads/connectors/vibe-ctv.ts records the same reason).
 *
 * HONESTY: OpenAI Ads custom audiences exist (Audiences API) but this lane
 * targets geography + intent context only (Fair Housing); the two audience
 * methods say so rather than returning a fabricated ok. Leads are not in the
 * delivery insights (conversions are a separate, gated endpoint), so `leads`
 * is 0 here and the landing page's utm_source=chatgpt attribution is where a
 * ChatGPT lead is counted.
 */

export const CHATGPT_PLATFORM = "chatgpt"

function toOpenaiCredential(cred: ConnectorCredential) {
  return { apiKey: cred.accessToken, accountId: cred.accountId, config: cred.config, brokerageId: cred.brokerageId ?? null }
}

export const chatgptConnector: AdConnector = {
  platform: CHATGPT_PLATFORM,

  async publishCampaign(args: PublishArgs): Promise<PublishResult> {
    const campaignId = String(args.structure.campaign_id ?? "")
    if (!campaignId) return { ok: false, error: "structure.campaign_id required — a ChatGPT publish reads the staged ad_campaigns row" }
    const { dispatchChatgptCampaign } = await import("@/lib/providers/openai-ads")
    const r = await dispatchChatgptCampaign(campaignId)
    return r.dispatched && r.openaiCampaignId
      ? { ok: true, externalCampaignId: r.openaiCampaignId }
      : { ok: false, error: r.reason }
  },

  async pushCustomAudience() {
    return { ok: false, recordsSynced: 0, recordsRejected: 0, error: "chatgpt: CRM audiences are not pushed — the lane targets geography + intent context only (Fair Housing)" }
  },

  async createLookalike() {
    return { ok: false, recordsSynced: 0, recordsRejected: 0, error: "chatgpt: lookalike audiences are not offered on the ChatGPT lane" }
  },

  async fetchPerformance(args: PerformanceQuery): Promise<PerformanceFetchResult> {
    const { fetchOpenaiCampaignInsights } = await import("@/lib/providers/openai-ads")
    const t = await fetchOpenaiCampaignInsights(toOpenaiCredential(args.cred), args.campaignExternalId, args.sinceIso)
    const leads = 0
    return {
      spend: t.spend, impressions: t.impressions, clicks: t.clicks, leads, conversions: 0, revenue: 0,
      ...deriveMetrics({ spend: t.spend, impressions: t.impressions, clicks: t.clicks, leads }),
    }
  },
}


const CONNECTORS: Record<string, AdConnector> = {
  facebook:  metaConnector,
  instagram: metaConnector,
  google:    googleConnector,
  // Streaming TV (Vibe.co). Its credential is NOT a platform_credentials row —
  // the Connection OS resolves provider 'vibe' — see loadConnectorCredential.
  vibe_ctv:  vibeCtvConnector,
  // ChatGPT Ads (OpenAI Advertiser API, developers.openai.com/ads). Its
  // credential is the Ads API key under Connection OS provider 'openai_ads' —
  // see loadConnectorCredential. (Until 2026-09-07 this read "no public API";
  // the owner linked the quickstart and ruled build.)
  chatgpt:   chatgptConnector,
  // The two TV connections the owner ruled on 2026-10-29 (ruling 8). Same fabric, same TV gate
  // (ensureCtvBroadcastReady) as vibe_ctv; credentials resolved by the Connection OS under provider
  // 'groundtruth' / 'stackadapt' (lib/providers/groundtruth-ads.ts, lib/providers/stackadapt-ads.ts).
  groundtruth: groundtruthConnector,
  stackadapt:  stackadaptConnector,
}

export function getConnector(platform: string): AdConnector | null {
  return CONNECTORS[platform] ?? null
}

/** Load the brokerage's stored credential for a platform from platform_credentials. */
export async function loadConnectorCredential(
  brokerageId: string, platform: string, client?: ReturnType<typeof createServiceClient>,
  /** Wave 160: the account the campaign pays from. `credentialId` pins the one already launched on; else the owner decides. */
  payer?: { credentialId?: string | null; owner?: AdOwner } | null,
): Promise<ConnectorCredential | null> {
  // Vibe is resolved by the Connection OS (integration_credentials /
  // platform_credentials / agent_api_credentials under provider 'vibe'), never
  // by the ads-only platform_credentials read below — its platform CHECK does
  // not even admit 'vibe'. One resolver (lib/providers/vibe.ts) for every caller.
  if (platform === "vibe_ctv") {
    const { resolveVibeCredential } = await import("@/lib/providers/vibe")
    const r = await resolveVibeCredential(brokerageId)
    if (r.status !== CREDENTIAL_FOUND) {
      if (r.status === "unreadable") console.error("[ad-connectors] vibe credential unreadable:", r.reason)
      return null
    }
    return { accessToken: r.conn.apiKey as string, accountId: r.conn.accountId, config: { ...r.conn.config, api_secret: r.conn.apiSecret }, brokerageId }
  }
  if (platform === "chatgpt") {
    const { resolveOpenaiAdsCredential } = await import("@/lib/providers/openai-ads")
    const r = await resolveOpenaiAdsCredential(brokerageId)
    if (r.status !== CREDENTIAL_FOUND) {
      if (r.status === "unreadable") console.error("[ad-connectors] openai_ads credential unreadable:", r.reason)
      return null
    }
    return { accessToken: r.conn.apiKey as string, accountId: r.conn.accountId, config: r.conn.config ?? {}, brokerageId }
  }
  if (platform === "groundtruth") {
    const { resolveGroundtruthCredential } = await import("@/lib/providers/groundtruth-ads")
    const r = await resolveGroundtruthCredential(brokerageId)
    if (r.status !== CREDENTIAL_FOUND) {
      if (r.status === "unreadable") console.error("[ad-connectors] groundtruth credential unreadable:", r.reason)
      return null
    }
    // X-GT-USER-ID rides the config under the same key the Vibe projection uses for its secret half.
    return { accessToken: r.conn.apiKey as string, accountId: r.conn.accountId, config: { ...r.conn.config, api_secret: r.conn.apiSecret }, brokerageId }
  }
  if (platform === "stackadapt") {
    const { resolveStackadaptCredential } = await import("@/lib/providers/stackadapt-ads")
    const r = await resolveStackadaptCredential(brokerageId)
    if (r.status !== CREDENTIAL_FOUND) {
      if (r.status === "unreadable") console.error("[ad-connectors] stackadapt credential unreadable:", r.reason)
      return null
    }
    return { accessToken: r.conn.apiKey as string, accountId: r.conn.accountId, config: r.conn.config ?? {}, brokerageId }
  }
  const supabase = client ?? createServiceClient()
  // instagram auth lives under the facebook (Meta) credential; Google Ads under 'google_ads'.
  // TOMBSTONE (wave 145, lane 145D): the inline `platform === "instagram" ? "facebook" : platform` copy is gone —
  // survivor lib/ads/connection-status.ts adCredentialPlatform (the ONE campaign → credential mapping, §6).
  const lookup = adCredentialPlatform(platform)
  // supabase-js RESOLVES a refusal (CLAUDE.md §3) — read it; a refused read is logged, not "not connected" in silence.
  let c: { access_token?: string | null; account_id?: string | null; config?: Record<string, unknown> | null } | null
  if (payer?.credentialId) {
    const { data, error } = await supabase.from("platform_credentials").select("access_token, account_id, config")
      .eq("id", payer.credentialId).eq("brokerage_id", brokerageId).eq("platform", lookup).eq("is_active", true).maybeSingle()
    if (error) { console.error(`[ad-connectors] ${lookup} credential read refused:`, error.message); return null }
    c = data as typeof c
  } else {
    // Several accounts may exist (brokerage, team, agent); the payer rule picks one and never borrows another's.
    const found = await resolveAdAccount(supabase, brokerageId, lookup, payer?.owner ?? { agentUserId: null, teamId: null, payFromOwn: false, payFromTeam: false })
    if (!found.ok) { console.error(`[ad-connectors] ${lookup} credential: ${found.error}`); return null }
    c = found.row
  }
  if (!c?.access_token) return null
  // the developer token is sealed at rest; a legacy plaintext row passes through decryptSecret unchanged
  const config = { ...(c.config ?? {}) }
  if (typeof config.developer_token === "string") {
    try { config.developer_token = decryptSecret(config.developer_token) } catch (e) { console.error(`[ad-connectors] ${lookup} developer token could not be opened:`, (e as Error).message); return null }
  }
  return { accessToken: decryptSecret(c.access_token) as string, accountId: c.account_id ?? null, config, brokerageId }
}
