/**
 * lib/ads/connectors/ad-payload.ts
 *
 * Wave 43 — assembles the EXACT parameter set each ad platform needs to actually
 * create an ad (campaign → ad set/group → creative → ad), and validates we have
 * everything BEFORE we call the provider. Used by both paths: the Ads Manager
 * auto-creating an ad, and a user creating one in the dashboard — both assemble
 * through here so the payload + the readiness rules are identical.
 *
 * REAL-ESTATE HARD RULE (release-blocker): Meta requires the HOUSING special ad
 * category for any housing ad (Fair Housing / Meta's 2019 settlement). That
 * category DISABLES targeting by age, gender, ZIP radius, and many interests — so
 * the validator both ENFORCES special_ad_categories=['HOUSING'] and REJECTS the
 * forbidden narrowing. Pure + fully unit-tested.
 */

import { protectedClassReasonFor } from "@/lib/lead-governance/protected-class-signals"
import { audienceProxyReasonFor } from "@/lib/compliance-rules/audience-compliance"

export type AdObjective = "leads" | "traffic" | "awareness" | "conversions"

export interface AdCreativeSpec {
  /** Google Search copy from the approved ad plan (wave 160). */
  headlines?: string[]
  descriptions?: string[]
  headline:       string | null
  primaryText:    string | null
  description?:   string | null
  callToAction?:  string | null
  mediaAssetUrl?: string | null     // image/video from the Asset Manager
  destinationUrl?: string | null    // landing page (not needed if leadFormId)
  /** OI-W160-13: the team's or brokerage's logo, composited onto a picture ad at publish. */
  logoUrl?: string | null
  /** A VIDEO AD's placement package (wave 159, lane ZV) — present when the creative was packaged from a beat sheet. */
  videoAd?:       VideoAdPackageSpec | null
}

/**
 * The paid package of one video ad (lib/ads/ad-creative-engine.ts packageVideoAdCreative writes it on the creative's marketing
 * asset; lib/ads/launch-assembler.ts reads it back). Every placement must be rendered, carry its own thumbnail and show the
 * brokerage and the Equal Housing Opportunity line; a real person on camera must have a release that covers PAID use; a
 * partnership / whitelisted ad must have the partner's permission on record. METADATA ONLY — nothing here calls an ad account.
 */
export interface VideoAdPackageSpec {
  format: string
  placements: Array<{ ratio: string; mediaUrl: string | null; thumbnailUrl: string | null; brokerageIdentified: boolean; disclosureShown: boolean }>
  partnership: { mode: "none" | "partnership" | "whitelisted"; ready: boolean; reason?: string | null }
  onCameraRelease: { required: boolean; coversPaid: boolean; reason?: string | null }
}

/**
 * PURE. THE partnership / whitelisting readiness rule — a person's permission on record, never an ad-account call. One rule for
 * both writers of the decision: lib/ads/ad-creative-engine.ts packageVideoAdCreative (when the package is filed) and
 * lib/ads/launch-assembler.ts (re-judged from the stored handle and date at launch; a stored `ready` is never trusted).
 * validateAdReadiness below refuses a package this marks not ready.
 */
export function partnershipReadiness(p: { mode?: string | null; partnerHandle?: string | null; permissionRecordedAt?: string | null } | null | undefined): { mode: "none" | "partnership" | "whitelisted"; ready: boolean; reason: string | null; partner_handle: string | null; permission_recorded_at: string | null; live_account_call: false } {
  const mode = p?.mode === "partnership" || p?.mode === "whitelisted" ? p.mode : "none"
  const handle = String(p?.partnerHandle ?? "").trim() || null
  const at = String(p?.permissionRecordedAt ?? "").trim() || null
  if (mode === "none") return { mode, ready: true, reason: null, partner_handle: null, permission_recorded_at: null, live_account_call: false }
  if (!handle) return { mode, ready: false, reason: "no partner account is named", partner_handle: null, permission_recorded_at: at, live_account_call: false }
  if (!at || Number.isNaN(Date.parse(at))) return { mode, ready: false, reason: "the partner's permission to run ads from their account is not on record", partner_handle: handle, permission_recorded_at: null, live_account_call: false }
  return { mode, ready: true, reason: null, partner_handle: handle, permission_recorded_at: at, live_account_call: false }
}

/** The four ratios a packaged video ad carries (lib/remotion/composition-geometry.ts AD_PLACEMENTS). */
const VIDEO_AD_REQUIRED_RATIOS = ["9:16", "4:5", "1:1", "16:9"] as const

export interface AdTargetingSpec {
  locations: Array<{ city?: string; state?: string; zip?: string; radiusMiles?: number }>
  ageMin?:   number
  ageMax?:   number
  genders?:  Array<"male" | "female">
  interests?: string[]
  /** Google Search only (wave 160): the ad groups' keywords and the searches to stay off, from the approved ad plan. */
  keywordGroups?: GoogleKeywordGroup[]
  negativeKeywords?: string[]
  audienceExternalId?: string | null   // a synced custom/lookalike audience to target
  /**
   * Synced audiences to TARGET, as platform audience ids. The plural form of
   * `audienceExternalId`, which stays for the single-audience callers.
   * Resolved by lib/ads/launch-assembler.ts from
   * `targeting_config.custom_audience_ids` — the field that had three writers
   * and, until this lane, no reader at all (CLAUDE.md §1).
   */
  audienceExternalIds?: string[]
  /**
   * Synced audiences to SUPPRESS, as platform audience ids — Meta's
   * `excluded_custom_audiences`.
   *
   * A HOUSING AD MAY NOT SUPPRESS PEOPLE FOR A PROTECTED CHARACTERISTIC (Fair
   * Housing Act, 42 U.S.C. § 3604(c); HUD's 2019-2022 actions against Meta).
   * This module is pure and cannot see who an audience contains, so it does not
   * decide that — `lib/ads/audience-exclusion.ts` does, at every door. What this
   * module enforces is that the decision was MADE: see `exclusionGovernance`.
   */
  excludedAudienceExternalIds?: string[]
  /**
   * Set to `"gated"` ONLY by lib/ads/launch-assembler.ts, and only after
   * `verifyExclusionSlot` returned ok for this campaign. `validateAdReadiness`
   * turns an exclusion list without it into a VIOLATION, so an ad assembled by
   * some future path that forgot the gate cannot reach a platform: "nobody
   * checked" must never render as "checked and fine" (CLAUDE.md §4).
   */
  exclusionGovernance?: "gated"
  /**
   * WAVE 148 (lane 148C, owner ruling 1 — compliance checks audience SELECTION and DELIVERY). Set to `"gated"` ONLY by
   * lib/ads/launch-assembler.ts after every TARGETED audience (the singular and plural ids) was re-gated at the delivery door —
   * resolved to a governed audience row of this tenant, its source rule re-checked by the selection gates, and no platform
   * look-alike under HOUSING. `validateAdReadiness` turns targeted audiences without it into a VIOLATION, exactly as it does for
   * the exclusion slot: "nobody checked" must never render as "checked and fine".
   */
  inclusionGovernance?: "gated"
}

export interface GoogleKeywordGroup { name: string; keywords: Array<{ text: string; match: "EXACT" | "PHRASE" }> }

/** Google responsive search ad limits: 3-15 headlines of 30, 2-4 descriptions of 90. */
export const RSA_LIMITS = { headlineChars: 30, descriptionChars: 90, minHeadlines: 3, minDescriptions: 2, maxHeadlines: 15, maxDescriptions: 4 } as const

export interface AdBuildInput {
  platform:        "facebook" | "instagram" | "google"
  objective:       AdObjective
  campaignName:    string
  dailyBudgetUsd:  number
  pageId?:         string | null       // Meta page (from the connection)
  leadFormId?:     string | null       // Meta lead form (required for objective=leads)
  creative:        AdCreativeSpec
  targeting:       AdTargetingSpec
  /** Real estate is always HOUSING. Defaulted + enforced by the validator. */
  specialAdCategory?: "HOUSING" | "NONE"
}

export interface ValidationResult { ready: boolean; missing: string[]; violations: string[] }

const META_OBJECTIVE: Record<AdObjective, string> = {
  leads: "OUTCOME_LEADS", traffic: "OUTCOME_TRAFFIC", awareness: "OUTCOME_AWARENESS", conversions: "OUTCOME_SALES",
}

/**
 * Pure: do we have every provider-required parameter, and does the ad obey the
 * Housing rules? `missing` = required params absent; `violations` = present-but-
 * illegal (e.g. age narrowing under HOUSING). ready = both empty.
 */
export function validateAdReadiness(input: AdBuildInput): ValidationResult {
  const missing: string[] = []
  const violations: string[] = []
  const isMeta = input.platform === "facebook" || input.platform === "instagram"
  const category = input.specialAdCategory ?? "HOUSING"

  // Universal creative + budget requirements.
  if (!input.campaignName?.trim()) missing.push("campaignName")
  if (!(input.dailyBudgetUsd > 0)) missing.push("dailyBudgetUsd")
  if (!input.creative.headline?.trim()) missing.push("creative.headline")
  if (!input.creative.primaryText?.trim()) missing.push("creative.primaryText")
  if (input.platform !== "google" && !input.creative.mediaAssetUrl?.trim()) missing.push("creative.mediaAssetUrl") // a search ad carries no image
  if ((input.targeting.locations ?? []).length === 0) missing.push("targeting.locations")

  // AN UNGOVERNED SUPPRESSION LIST IS A VIOLATION ON EVERY PLATFORM, not only
  // Meta — Google Customer Match carries the same exposure. Checked outside the
  // `isMeta` branch on purpose: a housing ad that withholds itself from an
  // unchecked list of people is the restricted act wherever it runs.
  if ((input.targeting.excludedAudienceExternalIds ?? []).length > 0
      && input.targeting.exclusionGovernance !== "gated") {
    violations.push(
      "excluded audiences are present but were never gated — every audience in an exclusion slot must " +
      "pass lib/ads/audience-exclusion.ts (a protected-characteristic persona audience may not suppress " +
      "a housing ad). Assemble through lib/ads/launch-assembler.ts, which runs that gate.",
    )
  }

  // ── WAVE 148 (lane 148C): FAIR HOUSING ON DELIVERY, every platform — not only the wording ───────────────────────────────
  // Every audience this product runs is a HOUSING audience (protected-class-signals.ts header: there is no "is this housing?"
  // branch to get wrong), so these hold on Meta AND Google:
  //   · targeted audiences must have been re-gated at the delivery door (inclusionGovernance — set only by launch-assembler);
  //   · an interest that names a protected class or a proxy for one is refused (the field-token classifier + the audience proxy
  //     vocabulary, lib/compliance-rules/audience-compliance.ts) — an interest the payload builder would drop silently is still
  //     the operator's intent, so it is refused in words rather than quietly ignored.
  const targeted = !!input.targeting.audienceExternalId || (input.targeting.audienceExternalIds ?? []).length > 0
  if (targeted && input.targeting.inclusionGovernance !== "gated") {
    violations.push(
      "targeted audiences are present but were never gated at delivery — every targeted audience must resolve to a governed " +
      "audience of this tenant whose source rule passes the selection gates (no protected characteristic or proxy, no platform " +
      "look-alike under HOUSING). Assemble through lib/ads/launch-assembler.ts, which runs that gate.",
    )
  }
  for (const interest of input.targeting.interests ?? []) {
    const why = protectedClassReasonFor(interest) ?? audienceProxyReasonFor(interest)
    if (why) violations.push(`HOUSING ads cannot target the interest "${interest}" — ${why}`)
  }

  // ── WAVE 159 (lane ZV): A VIDEO AD'S PACKAGE — every placement rendered, thumbnailed and identified; the release covers paid
  // use; a partnership ad has its permission on record. The audience rules above apply to it unchanged (same door).
  const pkg = input.creative.videoAd
  if (pkg) {
    for (const ratio of VIDEO_AD_REQUIRED_RATIOS) {
      const p = pkg.placements.find((x) => x.ratio === ratio)
      if (!p) { missing.push(`creative.videoAd.placement ${ratio}`); continue }
      if (!p.mediaUrl?.trim()) missing.push(`creative.videoAd.placement ${ratio} render`)
      if (!p.thumbnailUrl?.trim()) missing.push(`creative.videoAd.placement ${ratio} thumbnail`)
      if (!p.brokerageIdentified) violations.push(`the ${ratio} placement does not identify the brokerage — every ad does`)
      if (!p.disclosureShown) violations.push(`the ${ratio} placement does not show the Equal Housing Opportunity line — every housing ad does`)
    }
    if (pkg.onCameraRelease.required && !pkg.onCameraRelease.coversPaid) {
      violations.push(`a real person appears in this ad without a recorded on-camera release that covers paid advertising${pkg.onCameraRelease.reason ? ` — ${pkg.onCameraRelease.reason}` : ""}`)
    }
    if (pkg.partnership.mode !== "none" && !pkg.partnership.ready) {
      violations.push(`this ${pkg.partnership.mode === "whitelisted" ? "whitelisted" : "partnership"} ad is not ready — ${pkg.partnership.reason ?? "the partner's permission is not on record"}`)
    }
  }

  if (isMeta) {
    // Lead ads need a page + a lead form; everything else needs a destination url.
    if (input.objective === "leads") {
      if (!input.pageId?.trim()) missing.push("pageId")
      if (!input.leadFormId?.trim()) missing.push("leadFormId")
    } else if (!input.creative.destinationUrl?.trim()) {
      missing.push("creative.destinationUrl")
    }
    // HOUSING enforcement (Fair Housing / Meta settlement).
    if (category !== "HOUSING") {
      violations.push("specialAdCategory must be HOUSING for real-estate ads")
    } else {
      // WAVE 148 (148C): the header always said the category disables ZIP targeting; the validator never checked it. A ZIP list
      // is the classic redlining proxy — refused, not silently dropped by the payload builder. 159F5: the one shared rule below.
      violations.push(...housingTargetingViolations("meta", { ageMin: input.targeting.ageMin, ageMax: input.targeting.ageMax, genders: input.targeting.genders, locations: input.targeting.locations }))
    }
  } else {
    // Google: every ad needs a final URL; responsive ads need real copy.
    if (!input.creative.destinationUrl?.trim()) missing.push("creative.destinationUrl")
    // WAVE 148 (148C): Google's housing personalized-advertising policy (US / Canada) restricts the same narrowing Meta's HOUSING
    // category does — age, gender, ZIP code (parental / marital status have no field here). The Google branch checked NONE of it.
    if (!(input.targeting.keywordGroups ?? []).some((g) => g.keywords.length)) missing.push("search keywords (open the campaign's ad plan and approve it)")
    if (!input.targeting.locations.some((l) => l.city || l.state)) missing.push("a city or state to show the ad in")
    violations.push(...housingTargetingViolations("google", { ageMin: input.targeting.ageMin, ageMax: input.targeting.ageMax, genders: input.targeting.genders, locations: input.targeting.locations }))
  }

  return { ready: missing.length === 0 && violations.length === 0, missing, violations }
}

/**
 * THE ONE HOUSING-GEOGRAPHY / DEMOGRAPHY RULE (wave 159, lane 159F5 — R2D-06). A housing ad never narrows by age, by gender or
 * by ZIP code, on ANY channel: a ZIP list is the classic redlining / steering proxy, and age and gender are protected
 * characteristics (FHA; the Meta settlement's HOUSING category; Google's housing personalized-advertising policy). Meta and Google
 * each carried their own inline copy of these checks and the CTV builder (lib/ads/ctv-campaign.ts stageCtvCampaign) carried none,
 * so a housing TV spot took a ZIP list the other two refused. One rule, three callers — validateAdReadiness's Meta and Google
 * branches and stageCtvCampaign. Meta alone adds its 15-mile minimum radius (its settlement's own term). PURE.
 */
export type HousingAdChannel = "meta" | "google" | "ctv"
export function housingTargetingViolations(
  channel: HousingAdChannel,
  t: { ageMin?: number | null; ageMax?: number | null; genders?: readonly string[] | null; zips?: readonly string[] | null; locations?: ReadonlyArray<{ zip?: string | null; radiusMiles?: number | null }> | null },
): string[] {
  const who = channel === "meta" ? "HOUSING ads" : channel === "google" ? "housing ads on Google" : "housing ads on connected TV"
  const out: string[] = []
  if (t.ageMin != null && t.ageMin > 18) out.push(`${who} cannot narrow by age (ageMin must be 18)`)
  if (t.ageMax != null && t.ageMax < 65) out.push(`${who} cannot narrow by age (ageMax must be 65+)`)
  if ((t.genders ?? []).length > 0) out.push(`${who} cannot target by gender`)
  if (channel === "meta" && (t.locations ?? []).some((l) => (l.radiusMiles ?? 0) > 0 && (l.radiusMiles ?? 0) < 15)) out.push(`${who} cannot use a radius under 15 miles`)
  if ((t.locations ?? []).some((l) => !!String(l.zip ?? "").trim()) || (t.zips ?? []).some((z) => !!String(z ?? "").trim())) {
    out.push(channel === "meta" ? `${who} cannot target by ZIP code — use a city / region with a radius of 15 miles or more` : `${who} cannot target by ZIP code — use a city, DMA or region`)
  }
  return out
}

export interface MetaAdStructure { campaign: Record<string, unknown>; adSet: Record<string, unknown>; adCreative: Record<string, unknown>; ad: Record<string, unknown>; media: { url: string | null; logoUrl?: string | null } }

/** Pure: build the Meta Marketing API objects (campaign → ad set → creative → ad). */
export function buildMetaAdStructure(input: AdBuildInput): MetaAdStructure {
  const budgetCents = Math.round(input.dailyBudgetUsd * 100)
  const cta = (input.creative.callToAction ?? "LEARN_MORE").toUpperCase()
  // HOUSING: broad age 18-65+, no gender; geo allowed but not tight radius.
  // ONE list of targeted audiences, from the singular field and the plural one,
  // de-duplicated — two spellings of "the audience to target" existed and Meta
  // takes one array (CLAUDE.md §6).
  const includeIds = Array.from(new Set([
    ...(input.targeting.audienceExternalId ? [input.targeting.audienceExternalId] : []),
    ...(input.targeting.audienceExternalIds ?? []),
  ]))
  const excludeIds = Array.from(new Set(input.targeting.excludedAudienceExternalIds ?? []))
  const targeting = {
    geo_locations: {
      cities: input.targeting.locations.filter((l) => l.city).map((l) => ({ name: l.city })),
      regions: input.targeting.locations.filter((l) => l.state && !l.city).map((l) => ({ name: l.state })),
    },
    age_min: 18, age_max: 65,
    ...(includeIds.length > 0 ? { custom_audiences: includeIds.map((id) => ({ id })) } : {}),
    // Meta's own Exclude field. It is emitted ONLY when the campaign declared a
    // suppression list in the product AND that list was gated — which is the
    // whole point of the field existing: an exclusion this system can see is an
    // exclusion this system can refuse.
    ...(excludeIds.length > 0 ? { excluded_custom_audiences: excludeIds.map((id) => ({ id })) } : {}),
  }
  const linkData = input.objective === "leads"
    ? { call_to_action: { type: cta, value: { lead_gen_form_id: input.leadFormId } }, message: input.creative.primaryText, name: input.creative.headline, description: input.creative.description ?? undefined }
    : { link: input.creative.destinationUrl, message: input.creative.primaryText, name: input.creative.headline, description: input.creative.description ?? undefined, call_to_action: { type: cta, value: { link: input.creative.destinationUrl } } }

  return {
    campaign: { name: input.campaignName, objective: META_OBJECTIVE[input.objective], special_ad_categories: ["HOUSING"], status: "PAUSED" },
    adSet: {
      name: `${input.campaignName} — Ad Set`, daily_budget: budgetCents,
      billing_event: "IMPRESSIONS",
      optimization_goal: input.objective === "leads" ? "LEAD_GENERATION" : "LINK_CLICKS",
      bid_strategy: "LOWEST_COST_WITHOUT_CAP",
      ...(input.objective === "leads" && input.pageId ? { promoted_object: { page_id: input.pageId } } : {}),
      targeting, status: "PAUSED",
    },
    adCreative: { name: `${input.campaignName} — Creative`, object_story_spec: { page_id: input.pageId, link_data: linkData } },
    ad: { name: `${input.campaignName} — Ad`, status: "PAUSED" },
    media: { url: input.creative.mediaAssetUrl ?? null, logoUrl: input.creative.logoUrl ?? null },
  }
}

export interface GoogleAdStructure { budget: Record<string, unknown>; campaign: Record<string, unknown>; adGroup: Record<string, unknown>; ad: Record<string, unknown>; keywordGroups: GoogleKeywordGroup[]; negativeKeywords: string[]; locations: Array<{ city: string | null; state: string | null }> }

/** Pure: build the Google Ads API objects (budget → campaign → ad group → responsive ad). */
export function buildGoogleAdStructure(input: AdBuildInput): GoogleAdStructure {
  const budgetMicros = Math.round(input.dailyBudgetUsd * 1_000_000)
  return {
    budget: { name: `${input.campaignName} — Budget`, amount_micros: budgetMicros, delivery_method: "STANDARD" },
    campaign: {
      name: input.campaignName, status: "PAUSED",
      advertising_channel_type: input.objective === "leads" ? "SEARCH" : "DISPLAY",
      maximize_conversions: {}, // bidding strategy
    },
    adGroup: { name: `${input.campaignName} — Ad Group`, status: "PAUSED", type: input.objective === "leads" ? "SEARCH_STANDARD" : "DISPLAY_STANDARD" },
    ad: {
      final_urls: [input.creative.destinationUrl],
      responsive_search_ad: {
        // Only lines inside Google's sizes are sent; the publisher refuses when too few remain (it never cuts words for us).
        headlines: searchLines(input.creative.headlines ?? [input.creative.headline, "Local Real Estate Experts", "Your Move Starts Here"], RSA_LIMITS.headlineChars, RSA_LIMITS.maxHeadlines),
        descriptions: searchLines(input.creative.descriptions ?? [input.creative.primaryText, input.creative.description], RSA_LIMITS.descriptionChars, RSA_LIMITS.maxDescriptions)
          // Google rotates unpinned lines; the brokerage name must show in every ad served.
          .map((d) => (d.text.startsWith("Presented by ") ? { ...d, pinned_field: "DESCRIPTION_1" } : d)),
      },
    },
    keywordGroups: (input.targeting.keywordGroups ?? []).filter((g) => g.keywords.length > 0),
    negativeKeywords: Array.from(new Set((input.targeting.negativeKeywords ?? []).map((k) => k.trim().toLowerCase()).filter(Boolean))),
    // City and state only: a ZIP or a demographic never reaches the structure (Google's US housing policy).
    locations: (input.targeting.locations ?? []).filter((l) => l.city || l.state).map((l) => ({ city: l.city?.trim() || null, state: l.state?.trim() || null })),
  }
}

const searchLines = (lines: ReadonlyArray<string | null | undefined>, max: number, count: number) =>
  Array.from(new Set(lines.map((t) => (t ?? "").trim()).filter((t) => t && t.length <= max))).slice(0, count).map((text) => ({ text }))

/** Build the right provider structure + its readiness in one call (used by both
 *  the Ads Manager and the user dashboard). */
export function assembleAd(input: AdBuildInput): { validation: ValidationResult; meta?: MetaAdStructure; google?: GoogleAdStructure } {
  const validation = validateAdReadiness(input)
  if (input.platform === "google") return { validation, google: buildGoogleAdStructure(input) }
  return { validation, meta: buildMetaAdStructure(input) }
}

/**
 * PURE. THE SWITCH-ON MONEY CHECK (wave 160 F5): the daily budget on the campaign row NOW against what the assembled structure
 * SENT to the platform, plus a total budget or end date the row has and the platform was never told. [] = they match.
 */
export function spendControlDifferences(
  platform: string, row: { daily_budget?: number | null; lifetime_budget?: number | null; end_date?: string | null }, sent: unknown,
): string[] {
  const s = (sent ?? {}) as { budget?: { amount_micros?: number }; adSet?: { daily_budget?: number; lifetime_budget?: number; end_time?: string }; campaign?: { end_date_time?: string } }
  const out: string[] = []
  const sentDaily = platform === "google" ? Number(s.budget?.amount_micros ?? 0) / 1_000_000 : Number(s.adSet?.daily_budget ?? 0) / 100
  const daily = Number(row.daily_budget ?? 0)
  if (Math.round(daily * 100) !== Math.round(sentDaily * 100)) out.push(`the card says $${daily}/day and the platform was sent $${sentDaily}/day`)
  if (Number(row.lifetime_budget ?? 0) > 0 && !s.adSet?.lifetime_budget) out.push("the card has a total budget the platform was not sent")
  if (row.end_date && !(platform === "google" ? s.campaign?.end_date_time : s.adSet?.end_time)) out.push("the card has an end date the platform was not sent")
  return out
}
