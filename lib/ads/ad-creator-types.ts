// lib/ads/ad-creator-types.ts
// Types extracted from ad-creator.ts so the latter can be a clean
// "use server" file (Next 16 / Turbopack only allows async function
// exports in "use server" modules — type exports are rejected).

// PURE (wave 159 round QZ, lane XG): the client reads this file, so its one import is another pure module with no imports.
import { readingProvenanceOf } from "./ad-engagement-decay"

/**
 * The ad-creator door's targeting shape. A STRICTER spelling of
 * `TargetingConfig` in lib/kernel/ads.ts (every field required here, all
 * optional there) over the same `ad_campaigns.targeting_config` jsonb; the
 * kernel one is the governing definition and carries the field documentation.
 * The two spellings are a §6 finding this lane REPORTS rather than merges —
 * merging them changes every caller of `createAdCampaign` and belongs in its
 * own change.
 */
export interface TargetingConfig {
  age_min: number
  age_max: number
  locations: Array<{ city: string; state: string; radius_miles: number }>
  interests: string[]
  /** Audiences to TARGET. Read at launch by lib/ads/launch-assembler.ts. */
  custom_audience_ids: string[]
  /**
   * Audiences to SUPPRESS — `facebook_custom_audiences.id` values.
   *
   * REQUIRED, not optional, and that is the point (owner: "capability is vital
   * to this os to have not exclude"). A writer here must say what it suppresses,
   * even when the answer is `[]`. Every id in it is gated at this door
   * (lib/ads/ad-creator.ts step 1b) and again at launch: a
   * protected-characteristic persona audience may not be a suppression list on a
   * housing ad. Before this field existed, an operator did that in Meta's own
   * Exclude box, where this product could not see it.
   */
  excluded_audience_ids: string[]
  lookalike_source_audience_id: string | null
  income_percentile: "top_25" | "top_50" | "any"
  homeowner_status: "renter" | "owner" | "any"
  /**
   * Wave 141 (lane 141E): the LEAD MAGNET this campaign sends the click to (lead_capture_forms.id, same
   * tenant, published). When set, every creative's destination_url is the magnet's /lm/[slug] page
   * carrying campaign / ad-campaign / creative attribution (lib/ads/ad-destination.ts →
   * lib/lead-magnets/attribution.ts leadMagnetLandingUrl), so the capture keeps it end to end.
   * Optional: a listing or brand-site destination is unchanged when absent.
   */
  lead_magnet_id?: string | null
}

export interface CreateAdCampaignParams {
  brokerageId: string
  agentUserId: string
  marketingCampaignId?: string
  campaignName: string
  platform: "facebook" | "instagram" | "google" | "linkedin" | "tiktok"
  objective: "awareness" | "traffic" | "leads" | "conversions"
  dailyBudget?: number
  lifetimeBudget?: number
  startDate?: string
  endDate?: string
  targetingConfig: TargetingConfig
}

export interface GenerateAdCreativeParams {
  adCampaignId: string
  context: {
    listingAddress?: string
    listingPrice?: number
    agentName?: string
    brokerageId: string
  }
}

export interface AdCreativeVariation {
  variationName: string
  headline: string
  primaryText: string
  description: string
  callToAction: string
}

/**
 * THE ONE ad call-to-action label (wave 159 round QZ, lane SF). A creative's `call_to_action` is stored as the provider's
 * enum token ("SIGN_UP", "LEARN_MORE", "CONTACT_US", "GET_OFFER" — lib/ads/ad-creative-engine.ts) because that is what
 * Meta and Google take (lib/ads/connectors/ad-payload.ts upper-cases it on the way out). A PERSON reads the button the ad
 * shows: "Sign up", "Learn more". Every screen that prints an ad's CTA — the Ads Manager creative card
 * (app/dashboard/campaigns/ads/ads-dashboard-client.tsx) and the command-center ad card
 * (app/dashboard/admin/command-center/command-center-client.tsx AdCreativePreview) — prints it through here, never the raw
 * token. Only an ENUM-shaped token (capitals, digits, underscores) is rewritten; free text a person typed into a channel
 * preset ("Book a tour") is theirs and is returned as written. Empty → null, so a card shows no chip rather than a blank one.
 */
export function adCallToActionLabel(token: string | null | undefined): string | null {
  const raw = (token ?? "").trim()
  if (!raw) return null
  if (!/^[A-Z0-9_]+$/.test(raw)) return raw
  const words = raw.replace(/_+/g, " ").trim().toLowerCase()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : null
}

/**
 * THE ONE ad objective label, beside the CTA label for the same reason: `ad_campaigns.objective` is a stored token
 * ("leads", "awareness", "traffic", "conversions"; a provider-shaped "OUTCOME_LEADS" reads the same) and the campaign card
 * printed it bare as the first word of a sentence ("leads · Budget …"). The card reads "Goal: leads".
 */
export function adObjectiveLabel(objective: string | null | undefined): string | null {
  const raw = (objective ?? "").trim()
  if (!raw) return null
  const words = raw.replace(/^OUTCOME_/i, "").replace(/[_\s]+/g, " ").trim().toLowerCase()
  return words ? `Goal: ${words}` : null
}

/** The campaign statuses that live ON the provider: they can change there (spend, pause, end) without this product. */
const AD_STATUSES_HELD_BY_PROVIDER: ReadonlySet<string> = new Set(["live", "active", "launching", "paused"])

/**
 * A campaign card whose provider account is no longer connected (wave 159 round QZ, lane SF). `ad_campaigns.status` and
 * the ad_performance rows are what this product last READ from Meta or Google; once the account is disconnected (or saved
 * and never confirmed) nothing refreshes them, while the ad itself may still be running and spending on the provider. The
 * card used to print a green "Live" with its spend beside an "Ad accounts: Not connected" card — two claims that cannot
 * both be current. It now says which one is old: the badge reads "Account disconnected" and the line says the last
 * known status and the date of the last result synced. Spend is never hidden (it is real money already spent).
 *
 * `accountTruth` is the ONE three-way connection truth (lib/connections/connection-truth.ts) of the account the campaign
 * runs on, resolved on the server by lib/ads/connection-status.ts adConnectionForCampaign; undefined means this campaign's
 * platform is not judged by that card (streaming TV, ChatGPT) and no notice is drawn — never a guessed one.
 * Returns null when there is nothing stale to say: a confirmed account, or a status that never reached the provider.
 */
export function adCampaignAccountNotice(input: {
  status: string
  platform: string
  accountTruth: "confirmed" | "saved_unconfirmed" | "not_configured" | null | undefined
  lastResultAt: string | null | undefined
}): { badge: string; detail: string } | null {
  if (!input.accountTruth || input.accountTruth === "confirmed") return null
  if (!AD_STATUSES_HELD_BY_PROVIDER.has(input.status)) return null
  const provider = input.platform === "google" ? "Google Ads" : "Meta"
  const state = input.accountTruth === "saved_unconfirmed" ? "is not confirmed" : "is not connected"
  const known = `Last known status: ${input.status === "active" ? "live" : input.status}.`
  const at = input.lastResultAt ? new Date(input.lastResultAt) : null
  const asOf = at && !Number.isNaN(at.getTime())
    ? ` Results as of ${at.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}, the last sync.`
    : " No results have synced."
  return {
    badge: input.accountTruth === "saved_unconfirmed" ? "Account not confirmed" : "Account disconnected",
    detail: `The ${provider} account ${state}, so this campaign has stopped updating. ${known}${asOf} It may still be running on ${provider} — reconnect the account to see where it stands.`,
  }
}

/**
 * THE STATUS FILTER of the Ads Manager's campaign list (wave 159 round QZ, lane TF). The tabs read "All (5)" over
 * Draft 1 + Approved 0 + Live 2 + Paused 1 = 4 — an ENDED campaign had no tab — and "Live (2)" counted two campaigns whose
 * cards said "Account disconnected" (their status is the last one read before the account went away). A tab is now exactly
 * what a card's badge says, from the same rule (adCampaignAccountNotice above): every campaign falls in ONE tab, so the tabs
 * always sum to All, and a campaign whose account is not confirmed is counted under the badge it shows, never as "Live".
 * Tabs with nothing in them are left out ("All" and the selected tab always show).
 */
export type AdCampaignFilterKey =
  | "draft" | "pending_review" | "approved" | "launching" | "live" | "paused" | "ended" | "failed"
  | "account_disconnected" | "account_unconfirmed" | "other"

const AD_FILTER_ORDER: readonly AdCampaignFilterKey[] = [
  "draft", "pending_review", "approved", "launching", "live", "paused", "account_disconnected", "account_unconfirmed", "ended", "failed", "other",
]
/** The stored ad_campaigns.status values that are a tab of their own (scripts/check-vocabularies.ts ad_campaigns.status). */
const AD_STORED_STATUS_KEYS: ReadonlySet<string> = new Set(["draft", "pending_review", "approved", "launching", "live", "paused", "ended", "failed"])
const AD_FILTER_LABEL: Record<AdCampaignFilterKey, string> = {
  draft: "Draft", pending_review: "Pending review", approved: "Approved", launching: "Launching", live: "Live", paused: "Paused",
  ended: "Ended", failed: "Failed", account_disconnected: "Account disconnected", account_unconfirmed: "Account not confirmed", other: "Other",
}

/** PURE — the one tab a campaign is counted under: the badge its card shows. */
export function adCampaignFilterKey(input: {
  status: string
  platform: string
  accountTruth: "confirmed" | "saved_unconfirmed" | "not_configured" | null | undefined
}): AdCampaignFilterKey {
  const notice = adCampaignAccountNotice({ ...input, lastResultAt: null })
  if (notice) return input.accountTruth === "saved_unconfirmed" ? "account_unconfirmed" : "account_disconnected"
  if (AD_STORED_STATUS_KEYS.has(input.status)) return input.status as AdCampaignFilterKey
  // 'active' is never written (ad_campaigns_status_check stores 'live'); read as live if an old row holds it.
  return input.status === "active" ? "live" : "other"
}

/** PURE — the tabs to draw: All, then each bucket that holds a campaign (or is selected), with counts that sum to All. */
export function adCampaignStatusTabs(
  campaigns: ReadonlyArray<{ status: string; platform: string; accountTruth: "confirmed" | "saved_unconfirmed" | "not_configured" | null | undefined }>,
  selected: string = "all",
): Array<{ key: "all" | AdCampaignFilterKey; label: string; count: number }> {
  const counts = new Map<AdCampaignFilterKey, number>()
  for (const c of campaigns) {
    const k = adCampaignFilterKey(c)
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  return [
    { key: "all" as const, label: "All", count: campaigns.length },
    ...AD_FILTER_ORDER.filter((k) => (counts.get(k) ?? 0) > 0 || k === selected).map((k) => ({ key: k, label: AD_FILTER_LABEL[k], count: counts.get(k) ?? 0 })),
  ]
}

/** PURE — money spent on a campaign card, always to the cent ("$207.90 spent", never "$207.9"). */
export function adSpendLabel(dollars: number | null | undefined): string {
  const n = typeof dollars === "number" && Number.isFinite(dollars) ? dollars : 0
  // The same format as the KPI row's "Total spend" tile (lib/kernel/ads.ts presentAdsKpis), so the two agree to the cent.
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/**
 * THE ONE ad platform label (wave 159 round QZ, lane XD). The campaign cards and the performance table printed
 * `ad_campaigns.platform` bare — "facebook", "instagram", "google" (scripts/check-vocabularies.ts ad_campaigns.platform).
 * A stored value outside the map reads as its own words, capitalized, never as a blank chip.
 */
const AD_PLATFORM_LABEL: Readonly<Record<string, string>> = {
  facebook: "Facebook", instagram: "Instagram", google: "Google", linkedin: "LinkedIn", tiktok: "TikTok",
  vibe_ctv: "Streaming TV (Vibe)", chatgpt: "ChatGPT", groundtruth: "GroundTruth", stackadapt: "StackAdapt",
}
export function adPlatformLabel(platform: string | null | undefined): string {
  const raw = (platform ?? "").trim()
  if (!raw) return "Unknown platform"
  const known = AD_PLATFORM_LABEL[raw.toLowerCase()]
  if (known) return known
  const words = raw.replace(/[_\s]+/g, " ").trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * THE ONE ad status label (wave 159 round QZ, lane XD), for a campaign's status (the same words as its filter tab,
 * AD_FILTER_LABEL above) and a creative variation's approval_status ("draft", "pending_review", "approved", "rejected" —
 * scripts/check-vocabularies.ts ad_creative_variations.approval_status). The variation chip printed "draft"/"approved" raw.
 */
export function adStatusLabel(status: string | null | undefined): string {
  const raw = (status ?? "").trim().toLowerCase()
  if (raw === "active") return AD_FILTER_LABEL.live
  if (raw === "rejected") return "Rejected"
  if (AD_STORED_STATUS_KEYS.has(raw)) return AD_FILTER_LABEL[raw as AdCampaignFilterKey]
  const words = raw.replace(/_+/g, " ").trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Unknown"
}

/** "Dec 23, 2026" — the date format of adCampaignAccountNotice's "Results as of …", in UTC. */
function adResultDate(iso: string): string | null {
  const at = new Date(iso)
  return Number.isNaN(at.getTime()) ? null : at.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
}

/**
 * THE PERIOD ONE AD READING COVERS, in days (wave 159 round QZ, lane XG). Every ad_performance row is the ad platform's OWN
 * total for the trailing window the sync asks for — lib/ads/ad-performance-ingest.ts passes `sinceIso` 30 days back, and Meta
 * (`date_preset=last_30d`), Google (`DURING LAST_30_DAYS`), StackAdapt, GroundTruth and ChatGPT's API each return one total over
 * it; Vibe reads the same span (it caps at 45 days). So a row is a SNAPSHOT of the last 30 days as of its captured_at, never
 * one day's increment, and the screen says which 30 days. test:wave159-xg holds this number to the ingest's own literal.
 */
export const AD_READING_WINDOW_DAYS = 30

/**
 * PURE — the period a campaign's figures cover, in words, from its newest reading (wave 159 round QZ, lane XG). The platform's
 * own sync reads "Last 30 days, as of Dec 10, 2026". A report a person imported (lib/ads/chatgpt-campaign.ts — the CSV's own
 * date range, which the import does not record) reads "From the report imported Dec 10, 2026, over its own dates" — never "last
 * 30 days", which nothing measured. Null with no reading. The source is the campaign's own record (readingProvenanceOf).
 */
export function adReadingWindowLabel(input: { capturedAt: string | null | undefined; targetingConfig?: unknown }): string | null {
  if (!input.capturedAt) return null
  const day = adResultDate(input.capturedAt)
  if (!day) return null
  if (readingProvenanceOf(input.targetingConfig).source === "report_import") return `From the report imported ${day}, over its own dates`
  return `Last ${AD_READING_WINDOW_DAYS} days, as of ${day}`
}

/**
 * WHAT THE RESULT TILES ADD UP, AND AS OF WHEN (wave 159 round QZ, lane XD; reworded by lane XG). The six tiles ("Total spend
 * $1,221.15") carried no period. They are lib/kernel/ads.ts loadAdsWorkspace's performanceSummary: EACH CAMPAIGN'S NEWEST
 * READING — the platform's last 30 days as of that sync — added across the campaigns (lane XD's words, "Totals of every result
 * synced", described the old sum of every 6-hour snapshot, which counted the same dollars once per sync). So the line says
 * that — each campaign's last 30 days as of its own latest reading, for how many of the campaigns, and the newest reading's
 * date — and which campaigns have stopped syncing (the same rule and date as each card's notice, adCampaignAccountNotice
 * above), so the owner knows their 30 days end at that older reading. Null with no result rows (the kpis note "No ad results
 * yet" covers that). PURE.
 * Lane YE (OI-P10-7): given the server's `staleness`, the totals are said over the CURRENT campaigns only — the headline figures
 * leave out a campaign whose newest reading is older than 48 hours — and `leftOut` says how many campaigns they leave out.
 */
export function adResultsScopeLine(input: {
  campaigns: ReadonlyArray<{ id: string; status: string; platform: string; targeting_config?: unknown }>
  rows: ReadonlyArray<{ ad_campaign_id: string | null; captured_at: string | null }>
  accountTruth: Readonly<Record<string, "confirmed" | "saved_unconfirmed" | "not_configured" | null | undefined>>
  /**
   * The server's currency verdict (lib/kernel/ads.ts loadAdsWorkspace readingCurrency — wave 159 round QZ, lane YE, OI-P10-7):
   * the campaigns whose newest reading is stale. Given, the totals are said over the CURRENT campaigns only — the ones the
   * headline figures add — and `leftOut` says how many they leave out. Absent, the line reads as it did (no currency judged).
   */
  staleness?: { staleAfterHours: number; staleCampaigns: ReadonlyArray<{ campaignId: string; capturedAt: string | null }> } | null
}): { totals: string; leftOut: string | null; stale: string | null } | null {
  const ids = new Set(input.campaigns.map((c) => c.id))
  const lastBy = new Map<string, string>()
  for (const r of input.rows) {
    if (!r.ad_campaign_id || !ids.has(r.ad_campaign_id) || !r.captured_at) continue
    const prev = lastBy.get(r.ad_campaign_id)
    if (!prev || r.captured_at > prev) lastBy.set(r.ad_campaign_id, r.captured_at)
  }
  // The stale campaigns of THIS list (the server judged them; this file reads no clock).
  const staleOf = new Map<string, string | null>()
  for (const x of input.staleness?.staleCampaigns ?? []) if (ids.has(x.campaignId)) staleOf.set(x.campaignId, x.capturedAt)
  if (lastBy.size === 0 && staleOf.size === 0) return null
  const counted = new Map([...lastBy].filter(([cid]) => !staleOf.has(cid)))
  const n = input.campaigns.length
  const W = AD_READING_WINDOW_DAYS
  const latest = [...(counted.size > 0 ? counted : lastBy).values()].reduce((m, v) => (v > m ? v : m), "")
  const latestDay = (latest && adResultDate(latest)) || "date unknown"
  const H = input.staleness?.staleAfterHours ?? 48
  const totals = counted.size === 0
    ? `These totals count no campaign: ${n === 1 ? "yours has not" : `none of your ${n} has`} updated in the last ${H} hours.`
    : counted.size === 1
    ? `These totals are the last ${W} days of ${n === 1 ? "your campaign" : `1 of your ${n} campaigns`}, as of its latest reading on ${latestDay}.`
    : `These totals add up the last ${W} days of ${counted.size === n ? `all ${n} campaigns` : `${counted.size} of your ${n} campaigns`}, each as of its own latest reading (the newest: ${latestDay}).`
  const imported = input.campaigns.filter((c) => counted.has(c.id) && readingProvenanceOf(c.targeting_config).source === "report_import").length
  const importNote = imported > 0 ? ` ${imported === 1 ? "One campaign's figures are" : `${imported} campaigns' figures are`} from an imported report, over that report's own dates.` : ""
  // Newest first, grouped by day; the year is dropped only where it is the latest result's year.
  const year = latestDay === "date unknown" ? null : latestDay.slice(-4)
  const dayParts = (ats: ReadonlyArray<string | null>, undatedWord: string): string[] => {
    const byDay = new Map<string, number>()
    for (const at of ats.filter((a): a is string => !!a).sort((a, b) => (a < b ? 1 : -1))) {
      const d = adResultDate(at) ?? "an unknown date"
      const shown = year && d.endsWith(`, ${year}`) ? d.slice(0, -`, ${year}`.length) : d
      byDay.set(shown, (byDay.get(shown) ?? 0) + 1)
    }
    const parts = [...byDay.entries()].map(([d, k]) => `${k} on ${d}`)
    const undated = ats.filter((a) => !a).length
    if (undated > 0) parts.push(`${undated} ${undatedWord}`)
    return parts
  }
  const s = staleOf.size
  const leftOut = s === 0 ? null
    : `They leave out ${s === 1 ? "1 campaign" : `${s} campaigns`} not updated in the last ${H} hours (latest ${s === 1 ? "reading" : "readings"}: ${dayParts([...staleOf.values()], "with no date").join(", ")}); ${s === 1 ? "it still shows its" : "each still shows its"} own figures below.`
  const stale: Array<{ at: string | null; truth: string }> = []
  for (const c of input.campaigns) {
    const truth = input.accountTruth[c.id]
    if (!adCampaignAccountNotice({ status: c.status, platform: c.platform, accountTruth: truth, lastResultAt: null })) continue
    stale.push({ at: lastBy.get(c.id) ?? null, truth: String(truth) })
  }
  if (stale.length === 0) return { totals: totals + importNote, leftOut, stale: null }
  const parts = dayParts(stale.map((x) => x.at), "never synced")
  const k = stale.length
  const unconfirmed = stale.every((x) => x.truth === "saved_unconfirmed"), mixed = !unconfirmed && stale.some((x) => x.truth === "saved_unconfirmed")
  const state = unconfirmed ? "is not confirmed" : mixed ? "is not connected or not confirmed" : "is not connected"
  const staleLine = `${k} ${k === 1 ? "campaign has" : "campaigns have"} stopped syncing because ${k === 1 ? "its" : "their"} ad account ${state} (latest readings: ${parts.join(", ")}), so ${k === 1 ? "its figures are" : "their figures are"} the last ${W} days as of ${k === 1 ? "that reading" : "those readings"} — anything spent since then is not in them.`
  return { totals: totals + importNote, leftOut, stale: staleLine }
}

/** The statuses the 6-hour ingest reads results for — lib/ads/ad-performance-ingest.ts ingestAdPerformance
 *  `.in("status", ["live", "launching"])`. A campaign in any other status gets no new reading, connected or not. */
const AD_STATUSES_SYNCED: ReadonlySet<string> = new Set(["live", "launching"])

/**
 * A STALE campaign's line (wave 159 round QZ, lane YE, OI-P10-7): its newest reading is older than 48 hours, so its figures —
 * still shown — are left out of the headline totals. "Not updated since <date>: reconnect the ad account" is the ruling's
 * sentence and holds for a campaign the ingest syncs (AD_STATUSES_SYNCED). For a paused or ended campaign reconnecting would
 * change nothing (the ingest never reads it), so the remedy says what does; for an imported report, a newer report. PURE: the
 * server decides WHICH campaigns are stale (lib/kernel/ads.ts loadAdsWorkspace readingCurrency); this only words one.
 */
export function adReadingStaleNotice(input: { status: string; capturedAt: string | null | undefined; targetingConfig?: unknown }): string {
  const day = input.capturedAt ? adResultDate(input.capturedAt) : null
  const since = day ? `Not updated since ${day}` : "Not updated since a result with no date"
  const remedy = readingProvenanceOf(input.targetingConfig).source === "report_import" ? "import a newer report"
    : AD_STATUSES_SYNCED.has(input.status) ? "reconnect the ad account"
    : "results sync only while a campaign is live"
  return `${since}: ${remedy}. These figures are left out of the totals.`
}
