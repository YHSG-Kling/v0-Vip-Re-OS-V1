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
