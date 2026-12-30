/**
 * lib/ads/connectors/google.ts
 *
 * Wave 42 — the GOOGLE ADS connector. Customer Match (hashed CRM upload via an
 * offline user-data job), Similar/Lookalike segments, and search/PMax reporting →
 * our normalized performance row. Never throws; credential-gated.
 *
 * The report MAPPER (mapReport) is pure + exported for unit tests.
 */
import type { AdConnector, AudiencePushArgs, AudienceSyncResult, ConnectorCredential, LookalikeArgs, PerformanceQuery, ProviderPerformanceRow, ProviderStatusQuery, ProviderStatusResult } from "./types"
import { callConnector } from "@/lib/agentic-os/connector-gateway"
import { VENDOR_CONTRACTS } from "@/lib/agentic-os/connector-registry"
import { deriveMetrics } from "./types"

// Wave 140 (140I): ONE version — GOOGLE_ADS_API_VERSION (connector-registry.ts) folded into
// VENDOR_CONTRACTS.google_ads.baseUrl; the literal "v17" here was past its 2025 sunset (every call
// was failing). The adapter declaration and the sunset date read the same constant.
const ADS_API = VENDOR_CONTRACTS.google_ads.baseUrl

/** Pure: map a Google Ads searchStream report row → our normalized performance row.
 *  Google reports micros for cost/value; metrics are nested under `metrics`. */
/** @proofSeam pure mapper, already wired internally by googleConnector.fetchPerformance below; exported for scripts/ad-connector-simulator.ts */
export function mapReport(row: Record<string, any> | null | undefined): ProviderPerformanceRow {
  const m = (row?.metrics ?? {}) as Record<string, unknown>
  const num = (v: unknown) => (v == null ? 0 : Number(v) || 0)
  const spend = num(m.costMicros) / 1_000_000
  const impressions = num(m.impressions)
  const clicks = num(m.clicks)
  const leads = Math.round(num(m.conversions))           // conversions configured as "lead" actions
  const conversions = Math.round(num(m.conversions))
  const revenue = num(m.conversionsValue)
  const { ctr, costPerLead } = deriveMetrics({ spend, impressions, clicks, leads })
  return { spend, impressions, clicks, leads, conversions, ctr, costPerLead, revenue }
}

function headers(cred: { accessToken: string; config: Record<string, unknown> }): Record<string, string> {
  const h: Record<string, string> = {}
  const devToken = cred.config?.developer_token as string | undefined
  const loginCustomerId = cred.config?.login_customer_id as string | undefined
  if (devToken) h["developer-token"] = devToken
  if (loginCustomerId) h["login-customer-id"] = String(loginCustomerId).replace(/-/g, "")
  return h
}

/** The ONE Google Ads egress — every call leaves through the connector gateway (wave 139, lane 139B:
 *  was six raw fetches, published as "no ads call path exists yet", which the raw-fetch census proved
 *  false). The gateway adds the timeout, the tenant-scoped api_response_logs outcome row (health
 *  state) and the applied declared alternate; POSTs stay single-shot (a replayed mutate would
 *  duplicate a campaign). Returns the Response-shaped answer the call sites already read, so the
 *  connector's own error mapping is unchanged (the vendor's error envelope comes back as errorBody). */
async function adsPost(cred: ConnectorCredential, path: string, body: unknown): Promise<{ ok: boolean; status: number; json: () => Promise<any> }> {
  const res = await callConnector({
    connector: "google_ads", brokerageId: cred.brokerageId ?? null,
    baseUrl: ADS_API, path, method: "POST",
    auth: { style: "bearer", token: cred.accessToken }, headers: headers(cred), body,
  })
  return { ok: res.ok, status: res.status ?? 0, json: async () => (res.ok ? res.data : res.errorBody ?? null) }
}

export const googleConnector: AdConnector = {
  platform: "google",

  async publishCampaign(args): Promise<{ ok: boolean; externalCampaignId?: string; error?: string }> {
    const cred = args.cred
    if (!cred.accessToken || !cred.accountId || !cred.config?.developer_token) return { ok: false, error: "google credential not connected" }
    const customerId = String(cred.accountId).replace(/-/g, "")
    const s = args.structure as { budget?: Record<string, unknown>; campaign?: Record<string, unknown>; adGroup?: Record<string, unknown>; ad?: Record<string, unknown> }
    // WAVE 160 (Batch 0, truth before features): the campaign goes out WITH its ad group and ad, or not at all. This used to
    // send only the budget and the campaign and return ok, so the Ads Manager recorded a published campaign that had no ad
    // group and no ad — nothing that could ever serve. The four creates now travel in ONE atomic googleAds:mutate (Google
    // applies all or none), linked by temporary resource names, and success needs all four results back.
    if (!s.budget || !s.campaign || !s.adGroup || !s.ad) return { ok: false, error: "incomplete ad structure — a campaign is sent with its budget, ad group and ad, never alone" }
    // A display campaign needs a responsive DISPLAY ad (images, logos), which buildGoogleAdStructure does not build: refuse it
    // rather than send a search ad Google will reject, or a campaign that cannot serve.
    if (s.campaign.advertising_channel_type !== "SEARCH") return { ok: false, error: "a Google display campaign needs a responsive display ad with images, which this connector does not build yet — nothing was created" }
    const budgetRn = `customers/${customerId}/campaignBudgets/-1`
    const campaignRn = `customers/${customerId}/campaigns/-2`
    const adGroupRn = `customers/${customerId}/adGroups/-3`
    try {
      const res = await adsPost(cred, `/customers/${customerId}/googleAds:mutate`, { mutateOperations: [
          { campaignBudgetOperation: { create: { ...s.budget, resourceName: budgetRn } } },
          { campaignOperation: { create: { ...s.campaign, resourceName: campaignRn, campaignBudget: budgetRn } } },
          { adGroupOperation: { create: { ...s.adGroup, resourceName: adGroupRn, campaign: campaignRn } } },
          { adGroupAdOperation: { create: { adGroup: adGroupRn, status: "PAUSED", ad: s.ad } } },
        ] })
      const json: any = await res.json().catch(() => null)
      if (!res.ok) return { ok: false, error: json?.error?.message ?? `campaign create failed (${res.status})` }
      const results: any[] = Array.isArray(json?.mutateOperationResponses) ? json.mutateOperationResponses : []
      const campRn = results.find((r) => r?.campaignResult)?.campaignResult?.resourceName
      const missing = [["campaign", campRn], ["ad group", results.find((r) => r?.adGroupResult)?.adGroupResult?.resourceName], ["ad", results.find((r) => r?.adGroupAdResult)?.adGroupAdResult?.resourceName]]
        .filter(([, rn]) => !rn).map(([label]) => label)
      if (missing.length) return { ok: false, error: `Google answered without the ${missing.join(", ")} — the campaign is not recorded as published; check the account before retrying` }
      return { ok: true, externalCampaignId: String(campRn).split("/").pop() }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  },

  async pushCustomAudience(args: AudiencePushArgs): Promise<AudienceSyncResult> {
    const cred = args.cred
    if (!cred.accessToken || !cred.accountId || !cred.config?.developer_token) {
      return { ok: false, recordsSynced: 0, recordsRejected: args.members.length, error: "google credential not connected (need token + customer id + developer_token)" }
    }
    const customerId = String(cred.accountId).replace(/-/g, "")
    try {
      // 1. Ensure a Customer Match user list (or reuse the external id).
      let userListResource = args.externalAudienceId
      if (!userListResource) {
        const create = await adsPost(cred, `/customers/${customerId}/userLists:mutate`, { operations: [{ create: { name: args.audienceName, crmBasedUserList: { uploadKeyType: "CONTACT_INFO", dataSourceType: "FIRST_PARTY" }, membershipLifeSpan: 540 } }] })
        const cj: any = await create.json().catch(() => null)
        if (!create.ok || !cj?.results?.[0]?.resourceName) return { ok: false, recordsSynced: 0, recordsRejected: args.members.length, error: cj?.error?.message ?? `userList create failed (${create.status})` }
        userListResource = cj.results[0].resourceName
      }
      // 2. Offline user-data job: create → add hashed members → run.
      const jobCreate = await adsPost(cred, `/customers/${customerId}/offlineUserDataJobs:create`, { job: { type: "CUSTOMER_MATCH_USER_LIST", customerMatchUserListMetadata: { userList: userListResource } } })
      const jj: any = await jobCreate.json().catch(() => null)
      const jobResource = jj?.resourceName
      if (!jobCreate.ok || !jobResource) return { ok: false, externalAudienceId: userListResource ?? undefined, recordsSynced: 0, recordsRejected: args.members.length, error: jj?.error?.message ?? `job create failed (${jobCreate.status})` }

      const operations = args.members.map((mb) => ({ create: { userIdentifiers: [
        ...(mb.email_sha256 ? [{ hashedEmail: mb.email_sha256 }] : []),
        ...(mb.phone_sha256 ? [{ hashedPhoneNumber: mb.phone_sha256 }] : []),
      ] } }))
      // WAVE 150 (lane 150QTV — owner ruling R4, "revocations sync the same way"): an EXISTING Customer Match list is REPLACED —
      // Google's OfflineUserDataJobOperation `removeAll` (first operation of the job) empties the list before the resolved,
      // consented, unsuppressed set is added, so a person who opted out leaves on the next sync. Documented field, not yet read
      // back from a live account by this OS (WAITING_EXTERNAL: a connected Google Ads account with Customer Match).
      const replacing = !!args.externalAudienceId
      const add = await adsPost(cred, `/${jobResource}:addOperations`, { operations: replacing ? [{ removeAll: true }, ...operations] : operations, enablePartialFailure: true })
      if (!add.ok) { const aj: any = await add.json().catch(() => null); return { ok: false, externalAudienceId: userListResource ?? undefined, recordsSynced: 0, recordsRejected: args.members.length, error: aj?.error?.message ?? `addOperations failed (${add.status})` } }
      await adsPost(cred, `/${jobResource}:run`, {})
      return { ok: true, externalAudienceId: userListResource ?? undefined, recordsSynced: args.members.length, recordsRejected: 0, mode: replacing ? "replace" : "create" }
    } catch (e) {
      return { ok: false, recordsSynced: 0, recordsRejected: args.members.length, error: (e as Error).message }
    }
  },

  async createLookalike(args: LookalikeArgs): Promise<AudienceSyncResult> {
    // Google auto-generates "Similar segments" from a Customer Match seed (no
    // explicit create call); the seed list is targeted with optimized targeting.
    if (!args.cred.accessToken) return { ok: false, recordsSynced: 0, recordsRejected: 0, error: "google credential not connected" }
    return { ok: true, externalAudienceId: `similar:${args.seedExternalId}`, recordsSynced: 0, recordsRejected: 0 }
  },

  async fetchPerformance(args: PerformanceQuery): Promise<ProviderPerformanceRow | null> {
    const cred = args.cred
    if (!cred.accessToken || !cred.accountId || !cred.config?.developer_token) return null
    const customerId = String(cred.accountId).replace(/-/g, "")
    try {
      const query = `SELECT metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value FROM campaign WHERE campaign.id = ${args.campaignExternalId} AND segments.date DURING LAST_30_DAYS`
      const res = await adsPost(cred, `/customers/${customerId}/googleAds:searchStream`, { query })
      if (!res.ok) return null
      const json: any = await res.json().catch(() => null)
      const batches = Array.isArray(json) ? json : [json]
      // Sum all returned rows (searchStream can paginate by row).
      let agg: Record<string, number> = {}
      for (const b of batches) for (const r of (b?.results ?? [])) {
        const mapped = mapReport(r)
        agg.spend = (agg.spend ?? 0) + mapped.spend
        agg.impressions = (agg.impressions ?? 0) + mapped.impressions
        agg.clicks = (agg.clicks ?? 0) + mapped.clicks
        agg.leads = (agg.leads ?? 0) + mapped.leads
        agg.conversions = (agg.conversions ?? 0) + mapped.conversions
        agg.revenue = (agg.revenue ?? 0) + mapped.revenue
      }
      if (Object.keys(agg).length === 0) return null
      const { ctr, costPerLead } = deriveMetrics({ spend: agg.spend ?? 0, impressions: agg.impressions ?? 0, clicks: agg.clicks ?? 0, leads: agg.leads ?? 0 })
      return { spend: agg.spend ?? 0, impressions: agg.impressions ?? 0, clicks: agg.clicks ?? 0, leads: agg.leads ?? 0, conversions: agg.conversions ?? 0, ctr, costPerLead, revenue: agg.revenue ?? 0 }
    } catch { return null }
  },

  // WAVE 160 (lane F5): what Google says about the campaign, its ad group and its ad
  // (https://developers.google.com/google-ads/api/fields/latest/ad_group_ad). "enabled" only when all three are ENABLED AND
  // Google's policy review approved the ad: ENABLED alone is the switch WE flipped, read back (round 3).
  async fetchStatus(args: ProviderStatusQuery): Promise<ProviderStatusResult> {
    const cred = args.cred
    if (!cred.accessToken || !cred.accountId || !cred.config?.developer_token) return { ok: false, reason: "google credential not connected" }
    if (!/^\d+$/.test(args.campaignExternalId)) return { ok: false, reason: "not a Google campaign id" }
    try {
      const res = await adsPost(cred, `/customers/${String(cred.accountId).replace(/-/g, "")}/googleAds:searchStream`, { query: `SELECT campaign.status, ad_group.status, ad_group_ad.status, ad_group_ad.policy_summary.approval_status FROM ad_group_ad WHERE campaign.id = ${args.campaignExternalId}` })
      const json: any = await res.json().catch(() => null)
      if (!res.ok) return { ok: false, reason: json?.error?.message ?? `campaign read failed (${res.status})` }
      const rows: any[] = (Array.isArray(json) ? json : [json]).flatMap((b) => b?.results ?? [])
      if (!rows.length) return { ok: false, reason: "Google returned no ad for this campaign" }
      const on = rows.filter((r) => r?.campaign?.status === "ENABLED" && r?.adGroup?.status === "ENABLED" && r?.adGroupAd?.status === "ENABLED")
      const approval = (r: any) => String(r?.adGroupAd?.policySummary?.approvalStatus ?? "")
      const approved = on.some((r) => ["APPROVED", "APPROVED_LIMITED", "AREA_OF_INTEREST_ONLY"].includes(approval(r)))
      const review = on.length ? approval(on[0]).toLowerCase() || null : null
      return { ok: true, state: approved ? "enabled" : on.length ? (review === "disapproved" ? "disapproved" : "in_review") : "paused", review }
    } catch (e) {
      return { ok: false, reason: (e as Error).message }
    }
  },

  // WAVE 160 (lane F5): switch on what publishCampaign created PAUSED — campaign, ad group and ad in ONE atomic mutate
  // (https://developers.google.com/google-ads/api/docs/mutating/overview — update with updateMask "status"). Idempotent.
  async activateCampaign(args: ProviderStatusQuery): Promise<{ ok: true } | { ok: false; reason: string }> {
    const cred = args.cred
    if (!cred.accessToken || !cred.accountId || !cred.config?.developer_token) return { ok: false, reason: "google credential not connected" }
    if (!/^\d+$/.test(args.campaignExternalId)) return { ok: false, reason: "not a Google campaign id" }
    const customer = `/customers/${String(cred.accountId).replace(/-/g, "")}`
    try {
      const read = await adsPost(cred, `${customer}/googleAds:searchStream`, { query: `SELECT campaign.resource_name, ad_group.resource_name, ad_group_ad.resource_name FROM ad_group_ad WHERE campaign.id = ${args.campaignExternalId}` })
      const json: any = await read.json().catch(() => null)
      if (!read.ok) return { ok: false, reason: json?.error?.message ?? `campaign read failed (${read.status})` }
      const rows: any[] = (Array.isArray(json) ? json : [json]).flatMap((b) => b?.results ?? [])
      const names = (key: string) => [...new Set(rows.map((r) => r?.[key]?.resourceName).filter(Boolean) as string[])]
      const ops = ([["campaignOperation", "campaign"], ["adGroupOperation", "adGroup"], ["adGroupAdOperation", "adGroupAd"]] as const)
        .flatMap(([op, key]) => names(key).map((resourceName) => ({ [op]: { update: { resourceName, status: "ENABLED" }, updateMask: "status" } })))
      if (ops.length < 3) return { ok: false, reason: "Google returned no ad for this campaign, so it was not switched on" }
      const res = await adsPost(cred, `${customer}/googleAds:mutate`, { mutateOperations: ops })
      const out: any = await res.json().catch(() => null)
      if (!res.ok) return { ok: false, reason: out?.error?.message ?? `switching on failed (${res.status})` }
      return { ok: true }
    } catch (e) {
      return { ok: false, reason: (e as Error).message }
    }
  },

  // Stop spend: the campaign is set PAUSED and read back; only the readback says it is paused.
  async pauseCampaign(args: ProviderStatusQuery): Promise<{ ok: true } | { ok: false; reason: string }> {
    const cred = args.cred
    if (!cred.accessToken || !cred.accountId || !cred.config?.developer_token) return { ok: false, reason: "google credential not connected" }
    if (!/^\d+$/.test(args.campaignExternalId)) return { ok: false, reason: "not a Google campaign id" }
    const customer = `/customers/${String(cred.accountId).replace(/-/g, "")}`
    try {
      const res = await adsPost(cred, `${customer}/googleAds:mutate`, { mutateOperations: [{ campaignOperation: { update: { resourceName: `${customer.slice(1)}/campaigns/${args.campaignExternalId}`, status: "PAUSED" }, updateMask: "status" } }] })
      const out: any = await res.json().catch(() => null)
      if (!res.ok) return { ok: false, reason: out?.error?.message ?? `pause failed (${res.status})` }
      const read = await adsPost(cred, `${customer}/googleAds:searchStream`, { query: `SELECT campaign.status FROM campaign WHERE campaign.id = ${args.campaignExternalId}` })
      const json: any = await read.json().catch(() => null)
      const state = (Array.isArray(json) ? json : [json]).flatMap((b) => b?.results ?? [])[0]?.campaign?.status
      return read.ok && state === "PAUSED" ? { ok: true } : { ok: false, reason: `Google still reports the campaign ${state ?? "unreadable"}` }
    } catch (e) {
      return { ok: false, reason: (e as Error).message }
    }
  },

}
