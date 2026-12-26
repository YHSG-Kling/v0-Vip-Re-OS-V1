// lib/ads/ad-creator-types.ts
// Types extracted from ad-creator.ts so the latter can be a clean
// "use server" file (Next 16 / Turbopack only allows async function
// exports in "use server" modules — type exports are rejected).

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
 * WHAT THE RESULT TILES TOTAL, AND AS OF WHEN (wave 159 round QZ, lane XD). The six tiles ("Total spend $1,221.15") carried no
 * period, while three campaign cards below said "stopped updating… Results as of Dec 23". The tiles are lib/kernel/ads.ts
 * loadAdsWorkspace's performanceSummary: the sum of EVERY ad_performance row read for the brokerage's campaigns, with no
 * date window. So the line says exactly that — every result synced, for how many of the campaigns, through the latest
 * row's captured_at — and which campaigns have stopped syncing (the same rule and date as each card's notice,
 * adCampaignAccountNotice above), so the owner knows spend since then is not in the totals. Null with no result rows (the
 * kpis note "No ad results yet" covers that). PURE.
 */
export function adResultsScopeLine(input: {
  campaigns: ReadonlyArray<{ id: string; status: string; platform: string }>
  rows: ReadonlyArray<{ ad_campaign_id: string | null; captured_at: string | null }>
  accountTruth: Readonly<Record<string, "confirmed" | "saved_unconfirmed" | "not_configured" | null | undefined>>
}): { totals: string; stale: string | null } | null {
  const ids = new Set(input.campaigns.map((c) => c.id))
  const lastBy = new Map<string, string>()
  for (const r of input.rows) {
    if (!r.ad_campaign_id || !ids.has(r.ad_campaign_id) || !r.captured_at) continue
    const prev = lastBy.get(r.ad_campaign_id)
    if (!prev || r.captured_at > prev) lastBy.set(r.ad_campaign_id, r.captured_at)
  }
  if (lastBy.size === 0) return null
  const latest = [...lastBy.values()].reduce((m, v) => (v > m ? v : m))
  const n = input.campaigns.length
  const who = lastBy.size === n ? (n === 1 ? "your campaign" : `all ${n} campaigns`) : `${lastBy.size} of your ${n} campaigns`
  const latestDay = adResultDate(latest)
  const totals = `Totals of every result synced for ${who}. Last result synced: ${latestDay ?? "date unknown"}.`
  const stale: Array<{ at: string | null; truth: string }> = []
  for (const c of input.campaigns) {
    const truth = input.accountTruth[c.id]
    if (!adCampaignAccountNotice({ status: c.status, platform: c.platform, accountTruth: truth, lastResultAt: null })) continue
    stale.push({ at: lastBy.get(c.id) ?? null, truth: String(truth) })
  }
  if (stale.length === 0) return { totals, stale: null }
  // Newest first, grouped by day; the year is dropped only where it is the latest result's year.
  const year = latestDay?.slice(-4)
  const byDay = new Map<string, number>()
  for (const x of [...stale].filter((x) => x.at).sort((a, b) => (a.at! < b.at! ? 1 : -1))) {
    const d = adResultDate(x.at!) ?? "an unknown date"
    const shown = year && d.endsWith(`, ${year}`) ? d.slice(0, -`, ${year}`.length) : d
    byDay.set(shown, (byDay.get(shown) ?? 0) + 1)
  }
  const parts = [...byDay.entries()].map(([d, k]) => `${k} on ${d}`)
  const never = stale.filter((x) => !x.at).length
  if (never > 0) parts.push(`${never} never synced`)
  const k = stale.length
  const unconfirmed = stale.every((x) => x.truth === "saved_unconfirmed"), mixed = !unconfirmed && stale.some((x) => x.truth === "saved_unconfirmed")
  const state = unconfirmed ? "is not confirmed" : mixed ? "is not connected or not confirmed" : "is not connected"
  const staleLine = `${k} ${k === 1 ? "campaign has" : "campaigns have"} stopped syncing because ${k === 1 ? "its" : "their"} ad account ${state} (last results: ${parts.join(", ")}), so anything spent since then is not in these totals.`
  return { totals, stale: staleLine }
}
