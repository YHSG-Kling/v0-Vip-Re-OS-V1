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

const US_STATES: Record<string, string> = { AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming" }

/** City / state → Google geoTargetConstants. Fail closed: a place Google does not return exactly is not guessed. */
async function googleGeoTargets(cred: ConnectorCredential, locations: Array<{ city?: string | null; state?: string | null }>): Promise<{ ok: true; ids: string[] } | { ok: false; error: string }> {
  const ids: string[] = []
  for (const l of locations) {
    const state = l.state ? US_STATES[l.state.toUpperCase()] ?? l.state : null
    const name = l.city || state
    if (!name) continue
    const res = await adsPost(cred, "/geoTargetConstants:suggest", { locale: "en", countryCode: "US", locationNames: { names: [name] } })
    const json: any = await res.json().catch(() => null)
    if (!res.ok) return { ok: false, error: json?.error?.message ?? `the location lookup failed (${res.status})` }
    const hit = ((json?.geoTargetConstantSuggestions ?? []) as any[]).map((x) => x.geoTargetConstant)
      .find((g) => String(g?.name ?? "").toLowerCase() === name.toLowerCase() && (!l.city || !state || String(g?.canonicalName ?? "").includes(`,${state},`)))
    if (!hit?.resourceName) return { ok: false, error: `Google has no location called ${[l.city, l.state].filter(Boolean).join(", ")}` }
    ids.push(hit.resourceName)
  }
  return ids.length ? { ok: true, ids } : { ok: false, error: "no city or state to show the ad in" }
}

export const googleConnector: AdConnector = {
  platform: "google",

  async publishCampaign(args): Promise<{ ok: boolean; externalCampaignId?: string; error?: string }> {
    const cred = args.cred
    if (!cred.accessToken || !cred.accountId || !cred.config?.developer_token) return { ok: false, error: "google credential not connected" }
    const customerId = String(cred.accountId).replace(/-/g, "")
    const s = args.structure as { budget?: Record<string, unknown>; campaign?: Record<string, unknown>; adGroup?: Record<string, unknown>; ad?: Record<string, any>; keywordGroups?: Array<{ name: string; keywords: Array<{ text: string; match: string }> }>; negativeKeywords?: string[]; locations?: Array<{ city?: string | null; state?: string | null }> }
    // WAVE 160: the campaign goes out complete or not at all. All creates travel in ONE atomic googleAds:mutate (Google applies
    // all or none), and success needs every result back.
    if (!s.budget || !s.campaign || !s.adGroup || !s.ad) return { ok: false, error: "incomplete ad structure — a campaign is sent with its budget, ad group and ad, never alone" }
    // A display campaign needs a responsive DISPLAY ad (images, logos), which buildGoogleAdStructure does not build.
    if (s.campaign.advertising_channel_type !== "SEARCH") return { ok: false, error: "a Google display campaign needs a responsive display ad with images, which this connector does not build yet — nothing was created" }
    const groups = (s.keywordGroups ?? []).filter((g) => g.keywords?.length)
    if (!groups.length) return { ok: false, error: "this Google campaign has no keywords, so its ad could never serve — nothing was created" }
    const rsa = s.ad.responsive_search_ad as { headlines?: unknown[]; descriptions?: unknown[] } | undefined
    if ((rsa?.headlines?.length ?? 0) < 3 || (rsa?.descriptions?.length ?? 0) < 2) return { ok: false, error: "Google needs at least 3 headlines of 30 characters and 2 descriptions of 90 — nothing was created" }
    if (!s.ad.final_urls?.[0]) return { ok: false, error: "the ad has no page to send people to — nothing was created" }
    if (!s.locations?.length) return { ok: false, error: "this Google campaign names no city or state, so it would show everywhere — nothing was created" }
    try {
      const geo = await googleGeoTargets(cred, s.locations)
      if (!geo.ok) return { ok: false, error: `${geo.error} — nothing was created` }
      const budgetRn = `customers/${customerId}/campaignBudgets/-1`
      const campaignRn = `customers/${customerId}/campaigns/-2`
      const negatives = s.negativeKeywords ?? []
      const operations: Array<Record<string, unknown>> = [
        { campaignBudgetOperation: { create: { ...s.budget, resourceName: budgetRn } } },
        { campaignOperation: { create: { ...s.campaign, resourceName: campaignRn, campaignBudget: budgetRn } } },
        ...geo.ids.map((id) => ({ campaignCriterionOperation: { create: { campaign: campaignRn, location: { geoTargetConstant: id } } } })),
        ...negatives.map((text) => ({ campaignCriterionOperation: { create: { campaign: campaignRn, negative: true, keyword: { text, matchType: "PHRASE" } } } })),
      ]
      groups.forEach((g, i) => {
        const rn = `customers/${customerId}/adGroups/-${3 + i}`
        operations.push(
          { adGroupOperation: { create: { ...s.adGroup, name: `${String(s.adGroup!.name ?? "Ad Group")} · ${g.name}`, resourceName: rn, campaign: campaignRn } } },
          { adGroupAdOperation: { create: { adGroup: rn, status: "PAUSED", ad: s.ad } } },
          ...g.keywords.map((k) => ({ adGroupCriterionOperation: { create: { adGroup: rn, status: "ENABLED", keyword: { text: k.text, matchType: k.match } } } })),
        )
      })
      const res = await adsPost(cred, `/customers/${customerId}/googleAds:mutate`, { mutateOperations: operations })
      const json: any = await res.json().catch(() => null)
      if (!res.ok) return { ok: false, error: json?.error?.message ?? `campaign create failed (${res.status})` }
      const results: any[] = Array.isArray(json?.mutateOperationResponses) ? json.mutateOperationResponses : []
      const made = (key: string) => results.filter((r) => r?.[key]?.resourceName).map((r) => String(r[key].resourceName))
      const campRn = made("campaignResult")[0]
      const want: Array<[string, string, number]> = [["campaign", "campaignResult", 1], ["ad group", "adGroupResult", groups.length], ["ad", "adGroupAdResult", groups.length],
        ["keywords", "adGroupCriterionResult", groups.reduce((n, g) => n + g.keywords.length, 0)], ["locations and negative keywords", "campaignCriterionResult", geo.ids.length + negatives.length]]
      const missing = want.filter(([, key, n]) => made(key).length < n).map(([label]) => label)
      if (missing.length) return { ok: false, externalCampaignId: campRn?.split("/").pop(), error: `Google answered without the ${missing.join(", ")} — the campaign is not recorded as published; check the account before retrying` }
      return { ok: true, externalCampaignId: campRn.split("/").pop() }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  },

  // Search terms report, last 7 days (https://developers.google.com/google-ads/api/fields/latest/search_term_view). SIMULATED only.
  async searchTerms(args: ProviderStatusQuery) {
    const cred = args.cred
    if (!cred.accessToken || !cred.accountId || !cred.config?.developer_token || !/^\d+$/.test(args.campaignExternalId)) return { ok: false as const, reason: "google credential not connected" }
    try {
      const res = await adsPost(cred, `/customers/${String(cred.accountId).replace(/-/g, "")}/googleAds:searchStream`, { query: `SELECT search_term_view.search_term, metrics.clicks, metrics.cost_micros, metrics.conversions FROM search_term_view WHERE campaign.id = ${args.campaignExternalId} AND segments.date DURING LAST_7_DAYS` })
      const json: any = await res.json().catch(() => null)
      if (!res.ok) return { ok: false as const, reason: json?.error?.message ?? `search terms read failed (${res.status})` }
      const rows: any[] = (Array.isArray(json) ? json : [json]).flatMap((b) => b?.results ?? [])
      return { ok: true as const, rows: rows.map((r) => ({ term: String(r?.searchTermView?.searchTerm ?? ""), clicks: Number(r?.metrics?.clicks ?? 0), cost: Number(r?.metrics?.costMicros ?? 0) / 1_000_000, conversions: Number(r?.metrics?.conversions ?? 0) })) }
    } catch (e) {
      return { ok: false as const, reason: (e as Error).message }
    }
  },

  // Approved keyword changes: campaign negatives, and new exact keywords in the campaign's first ad group. One atomic mutate.
  async changeKeywords(args: ProviderStatusQuery & { negatives: string[]; add: string[] }) {
    const cred = args.cred
    if (!cred.accessToken || !cred.accountId || !cred.config?.developer_token || !/^\d+$/.test(args.campaignExternalId)) return { ok: false as const, reason: "google credential not connected" }
    const customer = `customers/${String(cred.accountId).replace(/-/g, "")}`
    try {
      let adGroup: string | null = null
      if (args.add.length) {
        const found = await adsPost(cred, `/${customer}/googleAds:searchStream`, { query: `SELECT ad_group.resource_name FROM ad_group WHERE campaign.id = ${args.campaignExternalId} AND ad_group.status != 'REMOVED'` })
        const json: any = await found.json().catch(() => null)
        adGroup = (Array.isArray(json) ? json : [json]).flatMap((b) => b?.results ?? [])[0]?.adGroup?.resourceName ?? null
        if (!found.ok || !adGroup) return { ok: false as const, reason: "the ad group could not be read" }
      }
      const res = await adsPost(cred, `/${customer}/googleAds:mutate`, { mutateOperations: [
        ...args.negatives.map((text) => ({ campaignCriterionOperation: { create: { campaign: `${customer}/campaigns/${args.campaignExternalId}`, negative: true, keyword: { text, matchType: "EXACT" } } } })),
        ...args.add.map((text) => ({ adGroupCriterionOperation: { create: { adGroup, status: "ENABLED", keyword: { text, matchType: "EXACT" } } } })),
      ] })
      const json: any = await res.json().catch(() => null)
      return res.ok ? { ok: true as const } : { ok: false as const, reason: json?.error?.message ?? `keyword change failed (${res.status})` }
    } catch (e) {
      return { ok: false as const, reason: (e as Error).message }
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
      // the review is reported for a paused ad too, so a fixed disapproval can be seen (the watch loop)
      const review = approval(on[0] ?? rows[0]).toLowerCase() || null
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
