// lib/kernel/ads.ts
// KERNEL OS — Ad Campaigns and Audiences Canonical Layer
// Ownership: Ads & Audiences domain — all ad campaign creation, audience building, sync status,
// creative approval, spend tracking, and ROI visibility flow through these commands.
//
// NO "use server" — this is kernel layer (Layer 1). Server actions wrap these at Layer 2.
// NO direct Supabase client imports from this file — use createServiceClient() passed in as ctx.
//
// Business rules:
//   1. Preview required before launch — no ad launches without at least one approved creative
//   2. Audience sync failures must be visible — audience_sync_runs.run_status records all outcomes
//   3. No fake live state without provider success — always check platform_credentials.is_active
//   4. Spend and ROI must reflect real data sources — ad_performance is single source of truth
//   5. All creatives must pass brand compliance before approval
//   6. Budget validation: daily_budget OR lifetime_budget required, not both null
//   7. Targeting must include at least one location
//   8. Consent basis required for all audience syncs (GDPR/CCPA compliance)
//   9. Provider account connection required before campaign launch
//   10. All ad content subject to real estate compliance gates
//   11. FAIR HOUSING — an ad audience may not be SEGMENTED by a protected class,
//       refused at DEFINE time (createAudienceSegment) and again at POPULATE time
//       (syncAudience). See the block comment above COMMAND 7 for the scope
//       boundary: this gate covers ad TARGETING only. Scraping, enrichment,
//       signals, scoring, sourcing and buyer property search are EXEMPT by owner
//       ruling and nothing here reaches them.

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
// THE canonical ad-audience fair-housing refusal (CLAUDE.md §6 — one vocabulary
// per function). NOT a second classifier: lib/lead-governance/protected-class-signals.ts
// is the single protected-class vocabulary in this repo, and this is its one
// remaining REFUSING arm. Its other arms (defineSellerSignalSources,
// labelProtectedClassFields) are LABELLERS by owner ruling and are deliberately
// not imported here — importing the assertion cannot make an exempt caller refuse,
// because the refusal is a call, not an import.
import { assertAudienceSegmentationAllowed } from "@/lib/lead-governance/protected-class-signals"
// THE POSITIVE HALF (owner ruling: "audience should be segmented on persona").
// The import above says what an audience may NOT be; this one says what it must
// BE. They are deliberately two calls in the same place rather than one merged
// gate: the protected-class refusal must keep refusing rules that declare no
// persona at all (a `contact_tags: ["seniors-55plus"]` rule is still refused),
// and the persona rule must keep refusing an UNRESOLVABLE basis that names no
// protected class (an empty persona list). Neither subsumes the other.
import { assertAudiencePersonaBasis, declaresPersonaBasis, resolveAudiencePersonaBasis } from "@/lib/ads/audience-persona-basis"
// THE OTHER MISSING HALF — what each of the fifteen source-rule types actually
// RESOLVES TO, and a refusal for every one that has no honest definition. See
// that file's header for the defect: fifteen declared types, two narrowed, and
// thirteen silently uploading the whole consented book to Meta/Google. It is
// imported here rather than inlined so the resolution can be proven on FIXTURES
// (the live tenant holds four contacts, at which size a filter that returns
// everyone is indistinguishable from no filter).
import {
  resolveSourceRuleNarrowing,
  type SourceRuleType,
  type NarrowPredicate,
  type SourceRuleNarrowing,
  type SourceRuleNarrowingOk,
} from "@/lib/ads/audience-source-rules"
// THE EXCLUSION SLOT (owner: "capability is vital to this os to have not
// exclude"). `TargetingConfig.excluded_audience_ids` lets an operator DECLARE a
// suppression list in the product instead of performing it invisibly in Meta's
// UI, and this is the gate that makes that declaration governable: every
// audience in the slot is run through the persona gate's EXCLUSION arm and the
// token gate before a campaign may carry it. Not a second classifier — it calls
// both existing ones (CLAUDE.md §6).
import {
  verifyExclusionSlot,
  recordSuppressionUse,
  type GovernedExclusion,
} from "@/lib/ads/audience-exclusion"
import { rawSpellingsForPersona } from "@/lib/campaigns/contact-sources"
import {
  CONNECTABLE_AD_PLATFORMS,
  AD_PLATFORMS_WITHOUT_CONNECTIONS,
  isConnectableAdPlatform,
} from "@/lib/integrations/ad-campaign-vocabulary"
import { incrementFeatureUsage } from "@/lib/kernel/0.1-feature-access"
import { mayUseFeature } from "@/lib/billing/billing-access"
// TYPE ONLY at the top (wave 159 round QZ, lane XG): lib/marketing/social-baselines.ts is `import "server-only"`, which THROWS
// outside a React Server Component build. Read eagerly, it made this whole kernel unloadable by every simulator-driven module that
// must reach the ONE ad_performance reader below (lib/managers/deliberation.ts, lib/kernel/brokerage-twin.ts, … say "NOT
// server-only"). The two values are loaded where they are used, inside loadAdsWorkspace — the same module, the same functions.
import type { SocialBaseline } from "@/lib/marketing/social-baselines"

// ─── TYPES ────────────────────────────────────────────────────────────────────

export interface AdsActorContext {
  brokerageId: string
  agentId: string
  userId: string
}

// Single consolidated audience_type vocabulary (m188). 'contact_list' was a
// duplicate of 'custom' and was merged away. Lookalike is a type AND a relationship
// (lookalike_seed_audience_id); the sync routing keys off the column, not this.
export type AudienceType =
  | "custom" | "lookalike" | "website_visitors" | "engagement"
  | "listing_visitors" | "video_viewers" | "newsletter_openers" | "portal_visitors" | "persona_segment"

export type AdPlatform = "facebook" | "instagram" | "google" | "linkedin" | "tiktok" | "chatgpt"

export type AdObjective = "awareness" | "traffic" | "leads" | "conversions"

export interface TargetingConfig {
  age_min?: number
  age_max?: number
  locations: Array<{
    city?: string
    state?: string
    radius_miles?: number
    zip?: string
  }>
  interests?: string[]
  /**
   * The audiences this campaign TARGETS — `facebook_custom_audiences.id` values.
   *
   * Had NO READER anywhere for its whole life while three writers emitted `[]`
   * (CLAUDE.md §1). The reader is lib/ads/launch-assembler.ts, which resolves
   * these to their platform ids and hands them to the Meta payload as
   * `custom_audiences`.
   */
  custom_audience_ids?: string[]
  /**
   * The audiences this campaign SUBTRACTS — `facebook_custom_audiences.id`
   * values, read through `excludedAudienceIdsIn` (lib/ads/audience-exclusion.ts).
   *
   * ── WHY THIS FIELD EXISTS AT ALL (owner: "capability is vital to this os to
   * have not exclude") ─────────────────────────────────────────────────────
   * It is NOT here to make exclusion easier. It is here so exclusion is
   * VISIBLE. Until this field existed the product governed exclusion only as
   * DECLARED in an audience's own source rule, so an operator who exported a
   * persona audience and pasted it into Meta's "Exclude" box performed a
   * suppression this system could not see, could not gate and could not audit.
   *
   * EVERY ID PLACED HERE IS GATED, at all four doors that can write or act on
   * it (lib/kernel/ads.ts createAdCampaign + updateAdCampaign,
   * lib/ads/ad-creator.ts createAdCampaign, lib/ads/launch-assembler.ts). A
   * protected-characteristic persona audience in this slot is REFUSED —
   * `personaAdsEligibility(persona, "exclusion")`, the arm the owner's
   * 2026-08-23 ruling left in force: a situation persona may TAILOR an ad and
   * may not SUPPRESS one (Fair Housing Act, 42 U.S.C. § 3604(c); HUD v. Meta).
   */
  excluded_audience_ids?: string[]
  lookalike_source_audience_id?: string | null
  income_percentile?: "top_25" | "top_50" | "any"
  homeowner_status?: "renter" | "owner" | "any"
}

export interface SourceRule {
  /**
   * DERIVED, NOT RESTATED (CLAUDE.md §6). The fifteen members and the narrowing
   * each one resolves to live together in `lib/ads/audience-source-rules.ts`,
   * because they must never be able to disagree: for most of this file's life the
   * union here declared FIFTEEN types and `syncAudience` narrowed for TWO, and the
   * other thirteen fell through to "every consented contact in the tenant" —
   * hashed and uploaded to Meta/Google under a name promising a narrow slice.
   *
   * `SOURCE_RULE_TYPES` is now the single roster, and `NARROWERS` over there is a
   * `Record` keyed by it, so adding a type without a definition is a COMPILE
   * error rather than a silent, unnarrowed upload.
   *
   * `persona_segment` is the persona lane's member (owner ruling: "audience should
   * be segmented on persona") and is narrowed by that lane's gate, not re-derived.
   */
  type: SourceRuleType
  /**
   * PROVENANCE: `"derived_persona"` records that the persona basis came from the DERIVED persona layer
   * (lib/contacts/persona-builder.ts derivePersona → contacts.contact_persona). Wave 149 (lane 149A, owner ruling 2026-11-03)
   * removed the wave-148 refusal it used to trigger (TOMBSTONE in lib/ads/audience-persona-basis.ts) — every persona is allowed.
   */
  basis?: "derived_persona"
  filters: {
    days_lookback?: number
    contact_tags?: string[]
    /**
     * THE AUDIENCE'S DECLARED BASIS — canonical `Persona` values only
     * (lib/campaigns/contact-sources.ts CAMPAIGN_PERSONAS, mirroring the union at
     * lib/kernel/types.ts and the live campaign_sequences_persona_check).
     *
     * TYPED AS string[] ON PURPOSE. The compiler cannot see what an operator POSTs
     * or what an old row holds, so narrowing this to `CampaignPersona[]` would buy
     * a false sense of a check that only ever ran on our own literals. The real
     * check is `resolveAudiencePersonaBasis`, which runs at DEFINE time and again
     * at POPULATE time and refuses anything it cannot resolve.
     *
     * EVERY canonical persona but `other` is an INCLUSION basis (owner rulings 2026-08-23 and
     * 2026-11-03, "every persona is allowed"); a protected-characteristic persona (senior, probate,
     * divorce, military) is REFUSED only on an exclusion slot — see lib/ads/audience-persona-basis.ts.
     */
    personas?: string[]
    engagement_type?: string
    url_pattern?: string
    // Prebuilt-rule filters
    min_engagement_score?: number
    /**
     * For lifetime customers — minimum OWNERSHIP TENURE in months.
     *
     * RENAMED from `min_purchase_age_months` (CLAUDE.md §6). Two spellings of
     * "elapsed time" existed and one of them was the word "age", which is the
     * protected-class vocabulary: `tokenizeFieldPath("min_purchase_age_months")`
     * yields ["min","purchase","age","months"], so the fair-housing audience gate
     * added below refused the product's OWN `lifetime_customers` template. The
     * "age" there is the age of a PURCHASE, not of a person — but a gate that has
     * to special-case our own key is a gate the next author weakens. The key is
     * renamed instead, so the token vocabulary stays clean and the gate stays
     * uncarved. Live rows carrying the old key: ZERO (facebook_custom_audiences
     * was empty on 2026-08-22), so no backfill migration is owed.
     */
    min_tenure_months?: number
    zip_codes?: string[]              // narrow by service area
    seed_audience_id?: string         // for lookalike_seed
    seed_country?: string             // for lookalike (default 'US')
    seed_lookalike_size_pct?: number  // 1-10 (FB's lookalike size scale)
    // ── reengagement_parties (wave 146, lane 146E — contract C2) ──
    /** contacts.id of the identity-matched, consented people the request named (lib/ads/audience-reengagement.ts). */
    contact_ids?: string[]
    /** The request's basis (REENGAGEMENT_BASES) — WHY these people, never a characteristic of them. (The request's
     *  idempotency key rides the rule's top level, `source_rule.request_key`, so jsonb @> finds the open request.) */
    reengagement_basis?: string
    /** Optional creative direction for the human who approves (the creative itself rides the ONE approval queue). */
    creative_hint?: string | null
  }
}

export interface KernelAdsResult {
  success: boolean
  error?: string
  /**
   * Why this failed, when it failed. A surface has to tell an entitlement
   * refusal ("your plan does not include this") apart from a read failure
   * ("we could not load it") apart from genuinely-empty — they are three
   * different states and rendering them alike is the defect this exists to
   * prevent. Only set on failure.
   */
  errorKind?: "input" | "entitlement" | "read"
  campaignId?: string
  campaign?: any
  creativeId?: string
  creatives?: any[]
  audienceId?: string
  audience?: any
  syncRunId?: string
  syncRun?: any
  /** loadAdsWorkspace: the whole workspace view (campaigns + audiences + performance). */
  workspace?: AdsWorkspaceData
  /** createAdCampaign: is the ad account connected and active right now? */
  accountConnected?: boolean
  /** createAdCampaign: does a credential path for this platform exist at all? */
  accountConnectable?: boolean
  performance?: any
  accountStatus?: "connected" | "disconnected" | "error"
  accountInfo?: any
  /**
   * createAdCampaign / updateAdCampaign: the campaign WAS created and its
   * exclusion slot WAS gated, but the m538 suppression-use audit stamp did not
   * land (most likely because m538 is not applied yet). Set only when the audit
   * write refused — a swallowed refusal is the trap CLAUDE.md §3 names.
   */
  suppressionAuditWarning?: string
}

export interface AdsWorkspaceData {
  /** ad_campaigns rows, each with its marketing campaign name and creative variations. */
  campaigns: any[]
  /** facebook_custom_audiences rows, each with its recent audience_sync_runs. */
  audiences: any[]
  /**
   * ONE ad_performance row per campaign — that campaign's NEWEST reading (newestAdReadingPerCampaign below), newest first.
   * Each is the ad platform's own last-30-days total as of its captured_at, so a surface prints a campaign's figures from its
   * one row and never adds a campaign's rows together (wave 159 round QZ, lane XG: this was every row read, and the screen
   * summed up to 120 snapshots of the same 30 days). The summary is not a substitute: a surface still needs the readings to
   * break spend and clicks down per campaign.
   */
  performance: any[]
  /**
   * Each campaign's newest reading added up ACROSS campaigns (totalNewestAdReadings below) — never one campaign's snapshots —
   * and ONLY the campaigns whose newest reading is CURRENT (wave 159 round QZ, lane YE, OI-P10-7): a reading older than
   * AD_READING_STALE_AFTER_MS leaves these totals and is counted in `campaignsLeftOut`. `performance` still holds it, so the
   * campaign keeps showing its own figures.
   */
  performanceSummary: {
    totalSpend: number
    totalImpressions: number
    totalClicks: number
    totalLeads: number
    avgCtr: number
    avgCpl: number
    /** Campaigns whose newest reading is current and is added into the totals above. */
    campaignsCounted: number
    /** Campaigns with a reading that the totals leave out because it is stale (readingCurrency.staleCampaigns). */
    campaignsLeftOut: number
  }
  /**
   * WHICH READINGS ARE CURRENT (wave 159 round QZ, lane YE, OI-P10-7). `asOf` is the caller's clock (the page's one
   * `new Date()`); a campaign whose newest reading is older than `staleAfterHours` at that instant — eight missed 6-hour syncs —
   * is STALE: listed here with its reading's date, still shown with its own figures, and left out of performanceSummary.
   */
  readingCurrency: {
    asOf: string
    staleAfterHours: number
    staleCampaigns: Array<{ campaignId: string; capturedAt: string | null }>
  }
  /**
   * The bound on the readings read (ADS_WORKSPACE_READING_LIMIT) and whether it cut the read. Null when it did not. When it
   * did, every campaign the bound left without its newest reading was read on its own (newest first), so the figures stay each
   * campaign's newest reading; `note` says so in words the screen prints.
   */
  /** Who paid (OI-W160-12): headline exclusions, readings withheld from this viewer, and this viewer's own paid figures. */
  paidBy: { seesBrokerageSpend: boolean; totalsReadingCount: number; excludedCampaignIds: string[]; privateCampaignIds: string[]; own: { campaigns: number; spend: number; leads: number; cpl: number | null } | null }
  performanceReadCut: { limit: number; rowsRead: number; campaignsReadAlone: number; note: string } | null
  accountConnections: Array<{
    platform: string
    is_active: boolean
    account_name: string | null
  }>
  /**
   * Ad platforms a campaign may target that have NO credential path in this
   * product today. Absent from accountConnections not because the brokerage has
   * not connected them, but because there is nothing to connect — a campaign can
   * be created for these and never launched from here. Named so the workspace
   * can say which it means.
   */
  unconnectableAdPlatforms: readonly string[]
  /**
   * The brokerage's ORGANIC social baselines over the trailing 28 days, one row
   * per (platform, post_type) with measurable activity — read from the
   * `social_post_baselines_28d` view (m167).
   *
   * This is the floor paid spend has to beat. Empty array is a real and common
   * answer ("no measurable organic activity yet"), NOT a failure: a brokerage
   * that has never posted organically has no floor, and the surface must say
   * that rather than render a zero.
   */
  organicBaselines: SocialBaseline[]
  /**
   * Paid-vs-organic click-through comparison, one entry per ad platform that
   * actually has `ad_performance` rows in this workspace.
   *
   * `paidCtr` is the fraction clicks/impressions for that platform's ad rows
   * (NOT the percentage in performanceSummary.avgCtr — the organic view stores a
   * fraction, and comparing a percentage against a fraction would report a 100x
   * lift). `liftRatio` is paid/organic, so 1.5 means paid beats organic by half
   * again. It is null when there is no baseline to divide by, or when the
   * organic rate is zero — a missing comparison is reported as missing, never as
   * a lift of zero or infinity.
   */
  organicLift: Array<{
    platform: string
    hasBaseline: boolean
    organicCtr: number | null
    paidCtr: number
    liftRatio: number | null
  }>
}

// Input types
export interface LoadAdsWorkspaceInput {
  ctx: AdsActorContext
  /**
   * The CALLER's clock — the instant the headline totals are current as of (wave 159 round QZ, lane YE). Required, never read
   * here: the page takes one `new Date()` and a guard passes the preview clock, so there is no second clock. A missing or
   * unreadable value refuses the load (errorKind "input") rather than guessing which readings are current.
   */
  now: Date | string | number
}

export interface CreateAdCampaignInput {
  ctx: AdsActorContext
  campaignName: string
  platform: AdPlatform
  objective: AdObjective
  dailyBudget?: number
  lifetimeBudget?: number
  startDate?: string
  endDate?: string
  targetingConfig: TargetingConfig
  marketingCampaignId?: string
}

export interface UpdateAdCampaignInput {
  ctx: AdsActorContext
  campaignId: string
  updates: {
    campaignName?: string
    dailyBudget?: number
    lifetimeBudget?: number
    startDate?: string
    endDate?: string
    targetingConfig?: TargetingConfig
  }
}

export interface LoadAudienceDefinitionsInput {
  ctx: AdsActorContext
  campaignId?: string
}

export interface SyncAudienceInput {
  ctx: AdsActorContext
  audienceId: string
}

export interface CreateAudienceSegmentInput {
  ctx: AdsActorContext
  audienceName: string
  audienceType: AudienceType
  sourceRule: SourceRule
  consentBasis: string
  adCampaignId?: string
  /** Wave 144 (lane 144Z): the SYNCED audience a lookalike is seeded from (facebook_custom_audiences.id, same tenant). The sync
   *  routes a lookalike on this column (syncAudience) and told the operator to "link a synced audience to seed" — nothing ever
   *  wrote it, so every lookalike was refused at sync. Required for audienceType 'lookalike'; refused on any other type. */
  lookalikeSeedAudienceId?: string | null
  /** Wave 149 (lane 149A, C26): the platform the audience is built for (facebook_custom_audiences.target_platform CHECK —
   *  facebook | google | instagram | linkedin | stackadapt | tiktok). Omitted = the column default (syncAudience reads it, falling
   *  back to facebook). */
  targetPlatform?: "facebook" | "instagram" | "google" | "linkedin" | "stackadapt" | "tiktok"
}

// TOMBSTONE (§1.3, 2026-08-31, lane M4): `LoadAdPerformanceInput` deleted —
// the input shape of a per-campaign performance command that was never built.
// The capability lives in loadAdsWorkspace below, which loads campaigns +
// performance summary in one read for the ads dashboard; a future filtered
// performance query should define its input WITH the command.

// ─── THE ONE ad_performance READER (wave 159 round QZ, lane XG) ──────────────
//
// An ad_performance row is a SNAPSHOT of the ad platform's TRAILING window — never one day's delivery. Every connector asks for
// ONE total over a window that ends when it asks: Meta `date_preset=last_30d` with no time_increment
// (lib/ads/connectors/meta.ts), Google `segments.date DURING LAST_30_DAYS` with the rows folded into one
// (lib/ads/connectors/google.ts), and ChatGPT, StackAdapt, Vibe and GroundTruth each fold their report rows into one total from
// 30 days back (lib/providers/openai-ads.ts, stackadapt-ads.ts, vibe.ts, groundtruth-ads.ts). The ingest INSERTS a new row on
// every pass (lib/ads/ad-performance-ingest.ts insertAdPerformanceReading; lib/kernel/cron-dispatch.ts, every 6 hours), and the
// table has no report-date column and no unique key. So one campaign holds up to 120 snapshots of the SAME 30 days a month,
// and a reader that adds a campaign's rows together counts the same dollars once per pass.
//
// THE RULE: a campaign's figure is its NEWEST reading. Readings of DIFFERENT campaigns may be added together; one campaign's
// readings never are. Every reader of the table reduces through these two functions — there is no second reduction. A reader
// that needs a TIME comparison keeps its rows and takes each campaign's newest reading inside each window; nothing adds
// snapshots. (A report a person imported — lib/ads/chatgpt-campaign.ts importChatgptPerformance — is a snapshot too: one total
// over whatever dates that export covered.)

/** What the reader needs from a row; every other column rides along untouched. */
export interface AdReadingKey {
  id?: string | null
  ad_campaign_id?: string | null
  captured_at?: string | null
}

const adReadingTime = (r: AdReadingKey): number => {
  const t = r.captured_at ? Date.parse(String(r.captured_at)) : Number.NaN
  return Number.isFinite(t) ? t : Number.NEGATIVE_INFINITY
}
const adReadingSerial = (r: AdReadingKey): string =>
  JSON.stringify(Object.keys(r).sort().map((k) => [k, (r as Record<string, unknown>)[k] ?? null]))

/**
 * Newest first, as a TOTAL order: the later captured_at wins; an undated reading ranks below every dated one (it can still be a
 * campaign's only reading); equal times fall to the higher id, and equal ids to the row's own sorted serialization. So the same
 * rows always yield the same reading, in whatever order a page returned them.
 */
function compareAdReadingsNewestFirst(a: AdReadingKey, b: AdReadingKey): number {
  const ta = adReadingTime(a), tb = adReadingTime(b)
  if (ta !== tb) return tb > ta ? 1 : -1
  const ia = String(a.id ?? ""), ib = String(b.id ?? "")
  if (ia !== ib) return ia < ib ? 1 : -1
  const sa = adReadingSerial(a), sb = adReadingSerial(b)
  return sa === sb ? 0 : sa < sb ? 1 : -1
}

// ─── CURRENT TOTALS vs HISTORICAL WINDOWS (wave 159 round QZ, lane YE · OI-P10-7, the integrator's ruling) ─────────────
//
// A campaign whose newest reading is older than 48 hours — eight missed 6-hour syncs (lib/kernel/cron-dispatch.ts runs the
// ingest every 6 hours) — is STALE. A stale campaign stops counting in a CURRENT total: the ads workspace headline figures and
// the Ads Manager's live budget, rotation and rebalance decisions, which never act on a stale reading. It still shows, with its
// own figures, and the total says how many campaigns it leaves out.
//
// A HISTORICAL window is not a current total: the monthly ROI recalculation, a closed period's roll-up, the brokerage twin's
// history, the broker objective's window-to-window comparison and the ROI ledger read the readings INSIDE their own window, and
// staleness relative to now must not change them. So staleness is an OPTION a current reader passes — `{ now, staleAfterMs:
// AD_READING_STALE_AFTER_MS }`, with `now` from the caller (a page's one `new Date()`, a cron's run, the preview clock) — and a
// reader that passes nothing gets exactly the window behaviour above. Nothing here reads a clock.

/** OI-P10-7: a reading older than this, measured from the caller's `now`, is stale for a CURRENT total. 48 h = 8 × 6 h. */
export const AD_READING_STALE_AFTER_MS = 48 * 3_600_000

/** What a CURRENT reader passes. A historical reader passes nothing (and never names AD_READING_STALE_AFTER_MS). */
export interface AdReadingCurrency {
  /** The caller's clock. Never defaulted here — there is no second clock. */
  now: Date | string | number
  /** Always AD_READING_STALE_AFTER_MS: passed, not defaulted, so leaving the option out can only mean "a window". */
  staleAfterMs: number
}

/** The instant of a currency option, or null when it cannot be read (a caller refuses then — never "everything is current"). */
function adReadingCurrencyInstant(now: Date | string | number | null | undefined): number | null {
  if (now == null || now === "") return null
  const t = now instanceof Date ? now.getTime() : typeof now === "number" ? now : Date.parse(String(now))
  return Number.isFinite(t) ? t : null
}

/**
 * PURE — is this reading stale at `current.now`? Older than `staleAfterMs` is stale (exactly 48 h is not); an UNDATED reading is
 * stale (nobody can say it is current — fail closed); a reading dated after `now` is not. Throws on an unreadable option: a
 * current total asked for without a clock it can read is a caller's defect, said loudly rather than read as "all current".
 */
function adReadingIsStale(reading: AdReadingKey, current: AdReadingCurrency): boolean {
  const now = adReadingCurrencyInstant(current?.now)
  const after = Number(current?.staleAfterMs)
  if (now === null || !Number.isFinite(after) || after <= 0) throw new RangeError("adReadingIsStale: a current total needs a readable `now` and a positive `staleAfterMs`")
  const t = adReadingTime(reading)
  if (t === Number.NEGATIVE_INFINITY) return true
  return now - t > after
}

export interface NewestAdReadings<R> {
  /** Campaign id → that campaign's newest reading — STALE ones included (a stale campaign still shows its own figures). */
  byCampaign: Map<string, R>
  /** The same readings, newest first. */
  readings: R[]
  /** Rows handed in. */
  rowsRead: number
  /** Rows with no ad_campaign_id — no campaign's reading, so never counted. The writer always stamps one
   *  (lib/ads/ad-performance-ingest.ts toAdPerformanceRow), so a non-zero count is a finding, not a figure. */
  unattributed: number
  /** Campaign id → its newest reading, for the campaigns whose newest reading is STALE at the currency option's `now`. Always
   *  empty when no option was passed (a historical window): a current reader acts on `byCampaign` minus these. */
  stale: Map<string, R>
}

/** PURE — each campaign's newest reading. The ONE reduction of ad_performance rows. `current` (a CURRENT reader only) marks
 *  which of those newest readings are stale; it never changes which reading is a campaign's newest. */
export function newestAdReadingPerCampaign<R extends AdReadingKey>(rows: ReadonlyArray<R> | null | undefined, current?: AdReadingCurrency): NewestAdReadings<R> {
  const byCampaign = new Map<string, R>()
  let rowsRead = 0, unattributed = 0
  for (const r of rows ?? []) {
    rowsRead++
    const k = r && r.ad_campaign_id ? String(r.ad_campaign_id) : ""
    if (!k) { unattributed++; continue }
    const held = byCampaign.get(k)
    if (!held || compareAdReadingsNewestFirst(r, held) < 0) byCampaign.set(k, r)
  }
  const stale = new Map<string, R>()
  if (current) for (const [k, r] of byCampaign) if (adReadingIsStale(r, current)) stale.set(k, r)
  return { byCampaign, readings: [...byCampaign.values()].sort(compareAdReadingsNewestFirst), rowsRead, unattributed, stale }
}

export interface AdReadingTotals {
  spend: number
  impressions: number
  clicks: number
  leads: number
  conversions: number
  revenue: number
  /** Campaigns with a reading (each counted once). */
  campaigns: number
  /** Campaigns whose newest reading carries NO spend — that money is unknown, never $0. */
  unpriced: number
  /** The newest and the oldest of the readings added: each campaign's figures are as of its OWN reading. */
  newestAt: string | null
  oldestAt: string | null
  rowsRead: number
  unattributed: number
  /** The readings that were added, newest first (for evidence refs). */
  readings: AdReadingKey[]
  /** CURRENT totals only: campaigns (passing the filter) whose newest reading is stale and so was NOT added. 0 for a window. */
  stale: number
  /** Those stale campaigns' newest readings, newest first — the campaigns a current total says it leaves out. */
  staleReadings: AdReadingKey[]
}

const adReadingNumber = (v: unknown): number | null => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null)

/**
 * PURE — each campaign's newest reading, added up ACROSS campaigns. One campaign's snapshots are never added together, so a
 * campaign synced 120 times counts once. `filter` narrows which campaigns count (e.g. one marketing campaign's ad campaigns).
 * `current` makes it a CURRENT total (OI-P10-7): a campaign whose newest reading is stale is left out and counted in `stale`.
 * A historical window passes no `current` and is unchanged by how old its readings are.
 */
export function totalNewestAdReadings<R extends AdReadingKey>(
  rows: ReadonlyArray<R> | null | undefined,
  filter?: (campaignId: string) => boolean,
  current?: AdReadingCurrency,
): AdReadingTotals {
  const newest = newestAdReadingPerCampaign(rows, current)
  const out: AdReadingTotals = { spend: 0, impressions: 0, clicks: 0, leads: 0, conversions: 0, revenue: 0, campaigns: 0, unpriced: 0, newestAt: null, oldestAt: null, rowsRead: newest.rowsRead, unattributed: newest.unattributed, readings: [], stale: 0, staleReadings: [] }
  for (const [campaignId, r] of newest.byCampaign) {
    if (filter && !filter(campaignId)) continue
    if (newest.stale.has(campaignId)) { out.stale++; out.staleReadings.push(r); continue }
    const row = r as unknown as Record<string, unknown>
    const spend = adReadingNumber(row.spend)
    if (spend == null) out.unpriced++
    out.spend += spend ?? 0
    out.impressions += adReadingNumber(row.impressions) ?? 0
    out.clicks += adReadingNumber(row.clicks) ?? 0
    out.leads += adReadingNumber(row.leads) ?? 0
    out.conversions += adReadingNumber(row.conversions) ?? 0
    out.revenue += adReadingNumber(row.revenue_attributed) ?? 0
    out.campaigns++
    out.readings.push(r)
    const at = r.captured_at ? String(r.captured_at) : null
    if (at && (!out.newestAt || adReadingTime(r) > Date.parse(out.newestAt))) out.newestAt = at
    if (at && (!out.oldestAt || adReadingTime(r) < Date.parse(out.oldestAt))) out.oldestAt = at
  }
  out.readings.sort(compareAdReadingsNewestFirst)
  out.staleReadings.sort(compareAdReadingsNewestFirst)
  return out
}

/** The most readings loadAdsWorkspace reads in its one pass (it asked for every row the brokerage ever synced, unbounded). 1,000
 *  is the PostgREST max-rows a Supabase project ships with: a larger bound would be cut by the server without a word, and the
 *  cut could not be seen here. */
const ADS_WORKSPACE_READING_LIMIT = 1000
/** Readings asked for when ONE campaign's newest is read on its own: the newest few, so a tie at the newest captured_at is
 *  decided by the reader's tie-break rather than by whichever row the database returned first. */
export const AD_READING_TIE_WINDOW = 5

// ─── COMMAND 1: loadAdsWorkspace ──────────────────────────────────────────────
// Loads all campaigns, audiences, performance summary, and account connection status
// for the ads dashboard. Returns unified workspace view.
//
// Tables read: ad_campaigns, facebook_custom_audiences, ad_performance, platform_credentials
// Tables written: none
// Returns: AdsWorkspaceData with campaigns, audiences, performance, account status

const SERVER_OWNED_TARGETING_KEYS = ["payer", "pay_from_own", "pay_from_team", "launch_approved_by", "launched_at", "assembled_ad", "external_campaign_id", "provider_activation", "activation_step", "provider_status", "provider_pause_confirmed_at", "ad_plan"] as const

/** An edit keeps the stored server-owned keys and cannot plant one. */
function keepServerOwnedTargeting(incoming: Record<string, unknown> | null | undefined, stored: Record<string, unknown> | null): Record<string, unknown> | null {
  if (incoming == null) return incoming ?? null
  const out: Record<string, unknown> = { ...incoming }
  for (const k of SERVER_OWNED_TARGETING_KEYS) {
    delete out[k]
    if (stored && stored[k] !== undefined) out[k] = stored[k]
  }
  return out
}

export async function loadAdsWorkspace(input: LoadAdsWorkspaceInput): Promise<KernelAdsResult> {
  const { ctx } = input

  if (!ctx.brokerageId || !ctx.userId) {
    return { success: false, error: "brokerageId and userId required", errorKind: "input" }
  }
  // The caller's clock (wave 159 round QZ, lane YE): without one, no reading can be called current — refuse, never guess.
  const nowMs = adReadingCurrencyInstant(input.now)
  if (nowMs === null) {
    return { success: false, error: "now required: the instant the ad totals are current as of", errorKind: "input" }
  }

  // Feature access check.
  //
  // canAccessFeature THROWS on its own read failures (feature_flags, users,
  // overrides, usage) rather than returning allowed:false. An uncaught throw
  // here would take the whole surface down with a stack trace; worse, it is a
  // READ failure wearing an entitlement failure's clothes. Caught and labelled
  // for what it is, so the caller can say "we could not check" instead of
  // "your plan does not include this".
  let accessCheck
  try {
    accessCheck = await mayUseFeature(ctx.userId, "ads_campaigns")
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Could not check ads access",
      errorKind: "read",
    }
  }
  if (!accessCheck.allowed) {
    return {
      success: false,
      error: accessCheck.reason || accessCheck.disabled_reason || "Feature not available",
      errorKind: "entitlement",
    }
  }

  try {
    const supabase = createServiceClient()

    // Load campaigns.
    //
    // The nested marketing_campaigns / ad_creative_variations selects are not
    // decoration: the workspace surface renders each campaign's creative
    // variations and gates "Approve" on at least one approved creative. A bare
    // select('*') here loads campaigns that look like they have no creatives.
    //
    // NOTE ON TENANCY: this runs on the SERVICE client (RLS bypassed), so the
    // explicit brokerage_id filter below is the ONLY tenant boundary on this
    // read. It is not optional.
    const { data: campaigns, error: campaignsError } = await supabase
      .from("ad_campaigns")
      .select(`
        *,
        marketing_campaigns (campaign_name),
        ad_creative_variations (*)
      `)
      .eq("brokerage_id", ctx.brokerageId)
      .order("created_at", { ascending: false })
      // MERGED from previewAdCreative (see its tombstone at COMMAND 8): the
      // nested variations are ordered oldest-first so A/B variants render in
      // GENERATION order — "variation 1" is the first thing the model produced.
      // Without it Postgres returns them in no guaranteed order and the same
      // campaign can list its variants differently on each load.
      .order("created_at", { referencedTable: "ad_creative_variations", ascending: true })
      .limit(50)

    if (campaignsError) throw campaignsError
    // WHICH campaigns this seat sees: its reach, whatever it paid for, and a tenant-paid ad on its OWN listing (results only —
    // integrator ruling under CLAUDE.md §5, 2026-12-30, "who sees ad spend"). WHETHER it sees the money is adSpendSight.
    const { adCampaignReach, adSpendSight } = await import("@/lib/ads/connection-status")
    const reach = await adCampaignReach(supabase, ctx.brokerageId, ctx.userId)
    const sight = await adSpendSight(supabase, ctx.brokerageId, ctx.userId)
    const listingIdOf = (c: any): string => String(c.targeting_config?.listing_id ?? "")
    const promoted = [...new Set((campaigns ?? []).filter((c: any) => !reach(c) && sight.paidByTenant(c) && listingIdOf(c)).map(listingIdOf))]
    const ownListings = new Set<string>()
    if (promoted.length) {
      const seat = await supabase.from("agents").select("id").eq("user_id", ctx.userId).eq("brokerage_id", ctx.brokerageId)
      if (seat.error) throw seat.error
      const agentIds = (seat.data ?? []).map((a: { id: string }) => a.id)
      if (agentIds.length) {
        const mine = await supabase.from("listings").select("id").eq("brokerage_id", ctx.brokerageId).in("agent_id", agentIds).in("id", promoted)
        if (mine.error) throw mine.error
        for (const l of (mine.data ?? []) as Array<{ id: string }>) ownListings.add(l.id)
      }
    }
    // A team tenant's lead is the payer of the tenant's own money, so that money is theirs to see too.
    const visible = (campaigns ?? []).filter((c: any) => reach(c) || sight.paidByViewer(c) || (sight.seesBrokerageSpend && sight.paidByTenant(c)) || (sight.paidByTenant(c) && ownListings.has(listingIdOf(c))))

    // Load audiences with their sync-run history. Business rule 2 — audience
    // sync failures must be VISIBLE — is only satisfiable if the runs come back
    // with the audience; without them the surface can only say "never synced".
    const { data: audiences, error: audiencesError } = await supabase
      .from("facebook_custom_audiences")
      .select(`
        *,
        audience_sync_runs (
          id,
          run_status,
          records_synced,
          records_rejected,
          completed_at
        )
      `)
      .eq("brokerage_id", ctx.brokerageId)
      .order("created_at", { ascending: false })
      .limit(50)

    if (audiencesError) throw audiencesError

    // Load the readings. Filtered by brokerage_id in its own right (the
    // table carries the column) AND by the brokerage-filtered campaign ids —
    // on the service client the explicit filter is the whole tenant boundary,
    // so it is stated rather than inherited. Newest first and BOUNDED
    // (wave 159 round QZ, lane XG): each campaign needs only its newest
    // reading (newestAdReadingPerCampaign above), and the read had no bound at
    // all. When the bound cuts it, a campaign whose newest reading fell past the
    // bound is read ON ITS OWN, so a disconnected campaign's last reading is
    // never dropped for the live ones' fresher rows — and the cut is SAID.
    const campaignIds = visible.map((c) => c.id)
    let performanceData: any[] = []
    let performanceReadCut: AdsWorkspaceData["performanceReadCut"] = null

    if (campaignIds.length > 0) {
      const { data: performance, error: performanceError } = await supabase
        .from("ad_performance")
        .select("*")
        .eq("brokerage_id", ctx.brokerageId)
        .in("ad_campaign_id", campaignIds)
        .order("captured_at", { ascending: false })
        .limit(ADS_WORKSPACE_READING_LIMIT)

      if (performanceError) throw performanceError

      const read: any[] = performance || []
      if (read.length >= ADS_WORKSPACE_READING_LIMIT) {
        const reached = newestAdReadingPerCampaign(read).byCampaign
        const unreached = campaignIds.filter((id) => !reached.has(String(id)))
        for (const id of unreached) {
          const { data: own, error: ownError } = await supabase
            .from("ad_performance")
            .select("*")
            .eq("brokerage_id", ctx.brokerageId)
            .eq("ad_campaign_id", id)
            .order("captured_at", { ascending: false })
            .limit(AD_READING_TIE_WINDOW)
          if (ownError) throw ownError
          read.push(...(own || []))
        }
        const alone = unreached.filter((id) => newestAdReadingPerCampaign(read).byCampaign.has(String(id))).length
        performanceReadCut = {
          limit: ADS_WORKSPACE_READING_LIMIT,
          rowsRead: read.length,
          campaignsReadAlone: alone,
          note: alone === 0
            ? `Only the newest ${ADS_WORKSPACE_READING_LIMIT.toLocaleString("en-US")} results were read at once; every campaign with a result has its latest one among them.`
            : `Only the newest ${ADS_WORKSPACE_READING_LIMIT.toLocaleString("en-US")} results were read at once; ${alone === 1 ? "1 campaign" : `${alone} campaigns`} whose latest result is older ${alone === 1 ? "was" : "were"} read on ${alone === 1 ? "its" : "their"} own, so every campaign still shows its latest result.`,
        }
        console.warn(`[loadAdsWorkspace] ad_performance read cut at ${ADS_WORKSPACE_READING_LIMIT} for brokerage ${ctx.brokerageId}; ${alone} campaign(s) read alone`)
      }

      // ONE reading per campaign — its newest. Never a campaign's rows added together.
      performanceData = newestAdReadingPerCampaign(read).readings
    }

    // WHO PAID AND WHO SEES IT (OI-W160-12; integrator ruling under CLAUDE.md §5, 2026-12-30). Spend is shown to whoever paid
    // it. A seat that sees the tenant's money gets the tenant's total (agent and team money left out); every other seat's
    // headline covers only what it paid for. `own` is the viewer's own paid figures and nobody else's.
    const { adSpendCounts } = await import("@/lib/lead-assignment/paid-source-owner")
    const excluded = new Set<string>(), hidden = new Set<string>(), own = new Set<string>(), withheld = new Set<string>()
    for (const c of visible as any[]) {
      const id = String(c.id)
      const chosenByAnother = !!c.targeting_config?.pay_from_own && c.targeting_config.pay_from_own !== ctx.userId
      const tenantTotal = !chosenByAnother && adSpendCounts(c.targeting_config, sight.plan)
      if (sight.seesBrokerageSpend ? !tenantTotal : !sight.paidByViewer(c)) excluded.add(id)
      if (sight.paidByViewer(c) && excluded.has(id)) own.add(id)
      else if (sight.paidByViewer(c) && !sight.seesBrokerageSpend) own.add(id)
      if (sight.seesSpend(c)) continue
      withheld.add(id)
      // Results (impressions, clicks, reported leads) stay for a tenant-paid ad and for a lead over their member's ad.
      if (!sight.paidByTenant(c) && !(sight.role === "team_lead" && reach(c))) hidden.add(id)
    }
    performanceData = performanceData.filter((r) => !hidden.has(String(r.ad_campaign_id))).map((r) => !withheld.has(String(r.ad_campaign_id)) ? r : {
      id: r.id, brokerage_id: r.brokerage_id, ad_campaign_id: r.ad_campaign_id, creative_variation_id: r.creative_variation_id, captured_at: r.captured_at,
      impressions: r.impressions, clicks: r.clicks, link_clicks: r.link_clicks, leads: r.leads,
    })
    // The tenant is named by what it is (lib/errors, the one payer wording): brokerage · team · account.
    const { resolveTenantPayer, tenantPayerWords } = await import("@/lib/errors")
    const paidByTenantWords = withheld.size ? `Paid by ${tenantPayerWords(await resolveTenantPayer(supabase, ctx.brokerageId)).payer.replace(/^your /, "the ")}` : ""
    const shown = (visible as any[]).map((c) => {
      if (!withheld.has(String(c.id))) return c
      const paid = { ...c, amount_withheld: sight.paidByTenant(c) ? paidByTenantWords : "Paid by someone else" }
      // A draft this seat wrote itself has spent nothing and carries the figure it typed.
      if (c.status === "draft" && c.created_by === ctx.userId && !c.targeting_config?.auto_kind && !c.targeting_config?.play && sight.paidByTenant(c)) return c
      const { bid: _bid, watch: _watch, ad_plan: _plan, ...targeting } = (c.targeting_config ?? {}) as Record<string, unknown>
      return { ...paid, daily_budget: null, lifetime_budget: null, targeting_config: targeting }
    })
    const counted = performanceData.filter((r) => !excluded.has(String(r.ad_campaign_id)))

    // A CURRENT total (OI-P10-7): a campaign whose newest reading is older than AD_READING_STALE_AFTER_MS at the caller's `now`
    // is left out of the headline figures and listed in readingCurrency — `performanceData` keeps its reading for display.
    const currency: AdReadingCurrency = { now: nowMs, staleAfterMs: AD_READING_STALE_AFTER_MS }
    const totals = totalNewestAdReadings(counted, undefined, currency)
    // Every reading still shown keeps its own staleness notice, counted in the headline or not.
    const staleShown = totalNewestAdReadings(performanceData, undefined, currency).staleReadings
    const staleIds = new Set(staleShown.map((r) => String(r.ad_campaign_id)))
    const ownTotals = totalNewestAdReadings(performanceData.filter((r) => own.has(String(r.ad_campaign_id))), undefined, currency)
    const totalSpend = totals.spend
    const totalImpressions = totals.impressions
    const totalClicks = totals.clicks
    const totalLeads = totals.leads
    const avgCtr = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0
    const avgCpl = totalLeads > 0 ? totalSpend / totalLeads : 0

    // Load account connections.
    //
    // This asked platform_credentials for the ad_campaigns.platform vocabulary —
    // two different columns, two different sets. 'tiktok' is not a value
    // platform_credentials admits and, more to the point, nothing in this
    // codebase could ever write it: there is no TikTok OAuth provider and no
    // TikTok connect form. Querying it produced a permanently absent row that
    // rendered as "not connected", which is a different claim from "cannot be
    // connected here" — see lib/integrations/ad-campaign-vocabulary.ts.
    const { data: accountConnections } = await supabase
      .from("platform_credentials")
      .select("platform, is_active, account_name")
      .eq("brokerage_id", ctx.brokerageId)
      .in("platform", [...CONNECTABLE_AD_PLATFORMS])

    // ── Organic floor (Wave 38 → Wave 40) ────────────────────────────────────
    // Business rule 4 says ad_performance is the single source of truth for
    // spend and ROI. It is — but a CTR with nothing to compare it to is not
    // ROI visibility, it is a number. m167 built `social_post_baselines_28d`
    // precisely so paid could be measured against the brokerage's own free
    // result, and the helper over it had sat unreached since.
    //
    // Brokerage-scoped by construction: listSocialBaselines takes the
    // brokerage id and filters on it, the same explicit boundary every other
    // service-client read in this function states. It logs and returns [] on a
    // view error rather than throwing, so a missing baseline can never take
    // the campaigns tab down with it.
    // Loaded HERE, not at the top of the file: the module is `import "server-only"` (see the type import above).
    const { listSocialBaselines, computeOrganicLift } = await import("@/lib/marketing/social-baselines")
    const organicBaselines = await listSocialBaselines(ctx.brokerageId)

    // One comparison per platform that has paid readings — each campaign's newest, added across that platform's campaigns.
    // Campaign id → platform, because ad_performance carries the campaign, not the platform.
    const platformByCampaign = new Map<string, string>(
      (campaigns || []).map((c): [string, string] => [c.id as string, c.platform as string]),
    )
    const paidByPlatform = new Map<string, { impressions: number; clicks: number }>()
    for (const row of counted) {
      // A stale reading is not today's paid click-through: it stays out of the comparison as it stays out of the totals.
      if (staleIds.has(String(row.ad_campaign_id))) continue
      const platform = platformByCampaign.get(row.ad_campaign_id)
      if (!platform) continue
      const acc = paidByPlatform.get(platform) ?? { impressions: 0, clicks: 0 }
      acc.impressions += row.impressions || 0
      acc.clicks += row.clicks || 0
      paidByPlatform.set(platform, acc)
    }

    const organicLift = [...paidByPlatform.entries()].map(([platform, paid]) => {
      // The organic view is keyed (platform, post_type); an ad has no
      // post_type, so the platform's whole organic volume is the floor. Summed
      // across post types rather than averaging the per-type rates, so a single
      // high-rate post with 12 impressions cannot outvote the real traffic.
      const cells = organicBaselines.filter((b) => b.platform === platform)
      const organicImpressions = cells.reduce((s, b) => s + b.totalImpressions, 0)
      const organicClicks = cells.reduce((s, b) => s + b.totalClicks, 0)
      const merged: SocialBaseline | null =
        cells.length === 0
          ? null
          : {
              ...cells[0],
              postType: "*",
              postsMeasured: cells.reduce((s, b) => s + b.postsMeasured, 0),
              totalImpressions: organicImpressions,
              totalEngagements: cells.reduce((s, b) => s + b.totalEngagements, 0),
              totalClicks: organicClicks,
              engagementRate:
                organicImpressions > 0
                  ? cells.reduce((s, b) => s + b.totalEngagements, 0) / organicImpressions
                  : null,
              clickThroughRate: organicImpressions > 0 ? organicClicks / organicImpressions : null,
            }
      const paidCtr = paid.impressions > 0 ? paid.clicks / paid.impressions : 0
      const lift = computeOrganicLift({
        baseline: merged,
        paidRate: paidCtr,
        metric: "click_through_rate",
      })
      return {
        platform,
        hasBaseline: lift.hasBaseline,
        organicCtr: lift.organicRate,
        paidCtr: lift.paidRate,
        liftRatio: lift.liftRatio,
      }
    })

    const workspaceData: AdsWorkspaceData = {
      campaigns: shown,
      audiences: audiences || [],
      performance: performanceData,
      paidBy: {
        seesBrokerageSpend: sight.seesBrokerageSpend,
        totalsReadingCount: counted.length,
        excludedCampaignIds: [...excluded],
        privateCampaignIds: [...hidden],
        own: own.size ? { campaigns: ownTotals.campaigns, spend: ownTotals.spend, leads: ownTotals.leads, cpl: ownTotals.leads > 0 ? ownTotals.spend / ownTotals.leads : null } : null,
      },
      performanceSummary: {
        totalSpend,
        totalImpressions,
        totalClicks,
        totalLeads,
        avgCtr,
        avgCpl,
        campaignsCounted: totals.campaigns,
        campaignsLeftOut: totals.stale,
      },
      readingCurrency: {
        asOf: new Date(nowMs).toISOString(),
        staleAfterHours: AD_READING_STALE_AFTER_MS / 3_600_000,
        staleCampaigns: staleShown.map((r) => ({ campaignId: String(r.ad_campaign_id), capturedAt: r.captured_at ? String(r.captured_at) : null })),
      },
      performanceReadCut,
      accountConnections: accountConnections || [],
      unconnectableAdPlatforms: AD_PLATFORMS_WITHOUT_CONNECTIONS,
      organicBaselines,
      organicLift,
    }

    return { success: true, workspace: workspaceData }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "loadAdsWorkspace failed",
      errorKind: "read",
    }
  }
}

// ─── COMMAND 2: createAdCampaign ──────────────────────────────────────────────
// Creates a new ad campaign in draft status. Validates budget, targeting, and account connection.
//
// Tables read: platform_credentials
// Tables written: ad_campaigns
// Returns: campaignId

export async function createAdCampaign(input: CreateAdCampaignInput): Promise<KernelAdsResult> {
  const { ctx, campaignName, platform, objective, dailyBudget, lifetimeBudget, startDate, endDate, targetingConfig, marketingCampaignId } = input

  if (!ctx.brokerageId || !ctx.userId) {
    return { success: false, error: "brokerageId and userId required" }
  }

  // Validation: budget required
  if (!dailyBudget && !lifetimeBudget) {
    return { success: false, error: "Either dailyBudget or lifetimeBudget required" }
  }

  // Validation: targeting must include at least one location
  if (!targetingConfig.locations || targetingConfig.locations.length === 0) {
    return { success: false, error: "At least one targeting location required" }
  }

  // Feature access check
  const accessCheck = await mayUseFeature(ctx.userId, "ads_campaigns")
  if (!accessCheck.allowed) {
    return { success: false, error: accessCheck.reason || "Feature not available" }
  }

  try {
    const supabase = createServiceClient()

    // ── THE EXCLUSION SLOT IS GATED BEFORE THE ROW EXISTS ────────────────────
    // DEFINE-SIDE, for the same reason the protected-class refusal was moved to
    // the define side (finding #298): a suppression list that is only checked at
    // launch PERSISTS in targeting_config in the meantime, and the launch path is
    // not the only thing that reads it. Tenant comes from `ctx`, which is
    // session-derived — never from the targeting config (CLAUDE.md §4).
    const exclusionVerdict = await verifyExclusionSlot({
      supabase,
      brokerageId: ctx.brokerageId,
      targeting: targetingConfig,
      campaignLabel: campaignName,
    })
    if (!exclusionVerdict.ok) {
      return { success: false, error: exclusionVerdict.refusal, errorKind: "input" }
    }

    // Check platform account connection.
    //
    // This result was FETCHED AND DISCARDED — the file header's rule 9
    // ("Provider account connection required before campaign launch") was
    // enforced nowhere, which is a large part of why nobody noticed the query
    // could not match for two of the five platforms it was asked about. A draft
    // legitimately does not require a live connection, so this does not block;
    // it now REPORTS, which is the honest version of what the query was for.
    const connectable = isConnectableAdPlatform(platform)
    const { data: platformCred } = connectable
      ? await supabase
          .from("platform_credentials")
          .select("is_active, platform")
          .eq("brokerage_id", ctx.brokerageId)
          .eq("platform", platform)
          .maybeSingle()
      : { data: null }

    // Create campaign in draft status
    const { data: campaign, error } = await supabase
      .from("ad_campaigns")
      .insert({
        brokerage_id: ctx.brokerageId,
        // USERS-class column (ad_campaigns.agent_user_id → users, scripts/schema-fk-map.ts). This wrote ctx.agentId — an
        // agents.id, a DISJOINT id space (CLAUDE.md §3, 23503) — so every campaign created by a seat WITH an agents row was
        // refused by the FK (wave 149, lane 149A). The creating user is the session user.
        agent_user_id: ctx.userId,
        team_id: null,
        marketing_campaign_id: marketingCampaignId || null,
        created_by: ctx.userId,
        campaign_name: campaignName,
        platform,
        objective,
        status: "draft",
        daily_budget: dailyBudget || null,
        lifetime_budget: lifetimeBudget || null,
        start_date: startDate || null,
        end_date: endDate || null,
        targeting_config: keepServerOwnedTargeting(targetingConfig as Record<string, unknown>, null) as any,
        visibility_scope: "agent",
      })
      .select("id, campaign_name, platform, status, created_at")
      .maybeSingle()

    if (error) throw error

    // ── THE AUDIT RECORD (m538) ──────────────────────────────────────────────
    // The fact that an audience was used as a suppression list is now recorded
    // ON THE AUDIENCE, so it is auditable after the campaign is gone. The write
    // is best-effort and its refusal is SURFACED, never swallowed: until the
    // integrator applies m538 these columns do not exist and PostgREST refuses
    // the update entirely (PGRST204). That means "not yet auditable", not "not
    // checked" — the gate above already ran and already refused what it must.
    const suppressionAudit = await recordSuppressionUse({
      supabase,
      brokerageId: ctx.brokerageId,
      campaignId: campaign!.id,
      governed: exclusionVerdict.governed,
    })

    // Increment feature usage
    await incrementFeatureUsage(ctx.userId, "ads_campaigns")

    return {
      success: true,
      campaignId: campaign!.id,
      campaign,
      suppressionAuditWarning: suppressionAudit.error ?? undefined,
      accountConnected: !!platformCred?.is_active,
      // Distinguishes "you have not connected this yet" from "this product has
      // no way to connect it" — a draft for the latter can never be launched
      // from here, and the caller should say so rather than show a connect
      // prompt that leads nowhere.
      accountConnectable: connectable,
    }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "createAdCampaign failed",
    }
  }
}

// ─── COMMAND 3: updateAdCampaign ──────────────────────────────────────────────
// Updates an existing ad campaign. Only drafts and paused campaigns can be updated.
//
// Tables read: ad_campaigns
// Tables written: ad_campaigns
// Returns: campaign

export async function updateAdCampaign(input: UpdateAdCampaignInput): Promise<KernelAdsResult> {
  const { ctx, campaignId, updates } = input

  if (!ctx.brokerageId || !campaignId) {
    return { success: false, error: "brokerageId and campaignId required" }
  }

  try {
    const supabase = createServiceClient()

    // Check campaign exists and is editable.
    // `error` is destructured and checked: a supabase-js query RESOLVES on a
    // permission denial with data === null, so `if (!existing)` alone reports an
    // RLS refusal to the caller as "Campaign not found" — a different claim.
    const { data: existing, error: existingError } = await supabase
      .from("ad_campaigns")
      .select("status")
      .eq("id", campaignId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()

    if (existingError) throw existingError

    if (!existing) {
      return { success: false, error: "Campaign not found" }
    }

    // SCHEMA DRIFT (same defect lib/ads/ad-creator.ts:updateCampaignStatus already
    // records): the guard used to read `status === "active"`, but
    // ad_campaigns_status_check is CHECK (status IN ('draft','pending_review',
    // 'approved','launching','live','paused','ended','failed')) — there is no
    // 'active'. That branch was false for every row that will ever exist, so a
    // campaign that was already SPENDING ('live') passed straight through and had
    // its budget and targeting rewritten underneath it. 'live' is the real
    // vocabulary for the state the guard was written to protect.
    if (existing.status === "live" || existing.status === "launching") {
      return { success: false, error: "Cannot update live or launching campaigns" }
    }

    // ── THE EXCLUSION SLOT IS GATED ON EVERY REWRITE TOO ─────────────────────
    // The define-side gate is worth nothing if a second command can swap a clean
    // targeting config for one carrying a protected-characteristic suppression
    // list. This is that second command, and it is the one the ads dashboard's
    // edit dialog calls.
    let suppressionGoverned: GovernedExclusion[] = []
    if (updates.targetingConfig) {
      const exclusionVerdict = await verifyExclusionSlot({
        supabase,
        brokerageId: ctx.brokerageId,
        targeting: updates.targetingConfig,
        campaignLabel: updates.campaignName ?? campaignId,
      })
      if (!exclusionVerdict.ok) {
        return { success: false, error: exclusionVerdict.refusal, errorKind: "input" }
      }
      suppressionGoverned = exclusionVerdict.governed
    }

    // Build update object
    const updateObj: any = { updated_at: new Date().toISOString() }
    if (updates.campaignName) updateObj.campaign_name = updates.campaignName
    if (updates.dailyBudget !== undefined) updateObj.daily_budget = updates.dailyBudget
    if (updates.lifetimeBudget !== undefined) updateObj.lifetime_budget = updates.lifetimeBudget
    if (updates.startDate) updateObj.start_date = updates.startDate
    if (updates.endDate) updateObj.end_date = updates.endDate
    if (updates.targetingConfig) {
      // Who pays, who approved and what the platform holds are written by the launch path only, never by an edit (wave 160).
      const { data: stored, error: storedErr } = await supabase.from("ad_campaigns").select("targeting_config").eq("id", campaignId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
      if (storedErr) return { success: false, error: `Nothing was saved: the campaign could not be read (${storedErr.message})` }
      updateObj.targeting_config = keepServerOwnedTargeting(updates.targetingConfig as Record<string, unknown>, (stored?.targeting_config ?? null) as Record<string, unknown> | null)
    }

    const { data: campaign, error } = await supabase
      .from("ad_campaigns")
      .update(updateObj)
      .eq("id", campaignId)
      .select()
      .maybeSingle()

    if (error) throw error

    // Same audit stamp, same honesty about it, as the create door (m538).
    const suppressionAudit = await recordSuppressionUse({
      supabase,
      brokerageId: ctx.brokerageId,
      campaignId,
      governed: suppressionGoverned,
    })

    return { success: true, campaign, suppressionAuditWarning: suppressionAudit.error ?? undefined }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "updateAdCampaign failed",
    }
  }
}

// ─── COMMAND 4: pauseAdCampaign — DELETED (orphan burn-down w44) ──────────────
//
// REPLACED BY: lib/ads/ad-creator.ts:updateCampaignStatus(userId, campaignId,
// brokerageId, "paused") — session-gated, tenant-predicated on the WRITE, and
// zero-row-checked.
//
// This was not merely unwired, it could never have worked. It computed
// `existing.status === "active" ? "paused" : "active"`, but ad_campaigns_status_check
// is CHECK (status IN ('draft','pending_review','approved','launching','live',
// 'paused','ended','failed')) — there is no 'active'. The left branch was false for
// every row that will ever exist, so the function's only reachable behaviour was to
// write 'active' and take a guaranteed 23514. Nothing is lost: the survivor writes
// the real vocabulary and the toggle direction belongs to the caller, which knows
// whether the agent pressed Pause or Resume.

// ─── COMMAND 5: loadAudienceDefinitions ───────────────────────────────────────
// Loads all audience definitions for the brokerage, optionally filtered by campaign.
//
// Tables read: facebook_custom_audiences, audience_sync_runs
// Tables written: none
// Returns: audiences array with sync run history

export async function loadAudienceDefinitions(input: LoadAudienceDefinitionsInput): Promise<KernelAdsResult> {
  const { ctx, campaignId } = input

  if (!ctx.brokerageId) {
    return { success: false, error: "brokerageId required" }
  }

  try {
    const supabase = createServiceClient()

    let query = supabase
      .from("facebook_custom_audiences")
      .select(`
        *,
        audience_sync_runs (
          id,
          run_status,
          records_synced,
          records_rejected,
          error_message,
          completed_at
        )
      `)
      .eq("brokerage_id", ctx.brokerageId)

    if (campaignId) {
      query = query.eq("ad_campaign_id", campaignId)
    }

    const { data: audiences, error } = await query.order("created_at", { ascending: false })

    if (error) throw error

    return { success: true, audience: audiences }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "loadAudienceDefinitions failed",
    }
  }
}

// ─── THE ONE PLACE A SOURCE RULE BECOMES A CONTACT LIST ───────────────────────
//
// Shared by COMMAND 6 (syncAudience — the path that actually uploads) and
// COMMAND 6b (previewAudienceResolution — the path that lets an operator SEE the
// answer before it leaves). One implementation on purpose (CLAUDE.md §6): a
// preview that resolved differently from the sync would be worse than no preview,
// because it would be a reassurance about a set that was never delivered.
//
// EVERY EXIT IS A DEFINITION OR A REFUSAL. There is no arm that returns the base
// query unnarrowed — that arm is what uploaded thirteen rule types' worth of
// "everybody" to Meta and Google, and its absence is the fix.

/** What one contact contributes to a hashed Customer-Match upload. */
interface AudienceContactRow {
  id: string
  email: string | null
  phone: string | null
  first_name: string | null
  last_name: string | null
  /** The Versium online-audience append lives here (lib/enrichment/online-audience-store.ts) — read for MATCH KEYS only. */
  enrichment_profile?: Record<string, unknown> | null
}

type AudiencePopulation =
  | {
      ok: true
      narrowing: SourceRuleNarrowingOk
      /** null ONLY when the rule uploads no CRM contacts (`lookalike_seed`). */
      contacts: AudienceContactRow[] | null
      /** The persona spellings the persona gate narrowed on, when it did. */
      personaSpellings: string[] | null
    }
  | { ok: false; error: string; errorKind: "input" | "read"; narrowing: SourceRuleNarrowing }

/** Apply one declarative predicate to a PostgREST query builder. */
function applyPredicate<Q extends { [k: string]: any }>(query: Q, p: NarrowPredicate): Q {
  switch (p.op) {
    case "eq":
      return query.eq(p.column, p.value)
    case "in":
      return query.in(p.column, p.value as unknown[])
    case "not_in": {
      // PostgREST has no "not in OR null" primitive. Written as an explicit OR so
      // a row whose stage was never set is INCLUDED — a buyer with a null
      // buyer_stage has not gone under contract, and dropping them would make
      // "active buyers" quietly exclude every contact the buyer pipeline has not
      // touched yet. `rowMatchesPredicates` in the pure module implements the
      // identical rule, so the fixture evaluator and this query cannot disagree.
      const list = (p.value as unknown[]).map((v) => String(v)).join(",")
      return query.or(`${p.column}.is.null,${p.column}.not.in.(${list})`)
    }
    case "gte":
      return query.gte(p.column, p.value)
    case "lte":
      return query.lte(p.column, p.value)
    case "contains":
      return query.contains(p.column, p.value as unknown[])
    case "not_null":
      return query.not(p.column, "is", null)
  }
}

async function resolveAudiencePopulation(args: {
  supabase: ReturnType<typeof createServiceClient>
  brokerageId: string
  sourceRule: SourceRule | null
  audienceLabel: string
  now?: Date
}): Promise<AudiencePopulation> {
  const { supabase, brokerageId, sourceRule, audienceLabel } = args

  const narrowing = resolveSourceRuleNarrowing(sourceRule, args.now ?? new Date())
  if (!narrowing.ok) {
    return {
      ok: false,
      narrowing,
      errorKind: "input",
      error: `[audience-source-rule] REFUSED: audience "${audienceLabel}" ${narrowing.refusal}`,
    }
  }

  // A rule that uploads no CRM contacts resolves to no contact list at all. Null,
  // not []: "this rule does not produce a list" and "this rule produced an empty
  // list" are different answers and the caller routes on the difference.
  if (!narrowing.uploadsContacts) {
    return { ok: true, narrowing, contacts: null, personaSpellings: null }
  }

  let contactsQuery = supabase
    .from("contacts")
    // enrichment_profile: the appended online-audience identifiers (wave 144, lane 144E Outside-lane 1) — read by the
    // custom-audience upload for match keys only; the gates that decide WHO is in the audience are unchanged.
    .select("id, email, phone, first_name, last_name, enrichment_profile, email_unsubscribed, email_opt_out")
    .eq("brokerage_id", brokerageId)
    .not("email", "is", null)
    // CONSENT GATE: an ad-platform custom audience may only contain contacts who
    // gave marketing consent (e.g. via an ad lead form). m165 already blocks
    // unconsented leads; this is the per-contact enforcement the policy requires.
    //
    // A FLOOR, NEVER A DEFINITION. This was the ONLY filter on thirteen of the
    // fifteen rule types, and consent to be contacted BY THE BROKERAGE is not
    // consent to be uploaded to Meta. It stays, underneath the narrowing.
    .eq("tcpa_consent", true)

  // ── The id-set prefetch, when the rule is true of a contact because of a row
  //    in ANOTHER table (a qualified lead, an open-house check-in, a live deal) ─
  if (narrowing.join) {
    const j = narrowing.join
    let joinQuery = supabase
      .from(j.table)
      .select(j.contactIdColumns.join(", "))
      // TENANCY (CLAUDE.md §4). This runs on the SERVICE client, so the explicit
      // brokerage filter is the whole boundary — and it is on the JOIN table too,
      // not merely on `contacts`. Without it a foreign tenant's transaction ids
      // would be collected and then intersected away silently, which works today
      // and stops working the moment two tenants share a contact id.
      .eq("brokerage_id", brokerageId)
    for (const p of j.predicates) joinQuery = applyPredicate(joinQuery, p)

    const { data: joinRows, error: joinError } = await joinQuery.limit(20000)
    // READ THE ERROR (CLAUDE.md §3 — supabase-js RESOLVES refusals). A swallowed
    // refusal here would leave `ids` empty; an empty id set must never be allowed
    // to mean "skip the filter", and it must not be reported as a legitimately
    // empty audience either.
    if (joinError) {
      return {
        ok: false,
        narrowing,
        errorKind: "read",
        error:
          `[audience-source-rule] could not resolve audience "${audienceLabel}": reading ${j.table} ` +
          `failed (${joinError.message}). Refusing rather than syncing an audience we could not resolve.`,
      }
    }

    const ids = new Set<string>()
    // `as unknown as` because the column list is built at runtime from the
    // narrowing, so supabase-js cannot type the row shape and falls back to its
    // GenericStringError union. The values are read defensively below (a
    // non-string id is skipped), which is the check the cast gives up.
    for (const row of (joinRows ?? []) as unknown as Array<Record<string, unknown>>) {
      for (const col of j.contactIdColumns) {
        const v = row[col]
        if (typeof v === "string" && v.length > 0) ids.add(v)
      }
    }
    // AN EMPTY PREFETCH IS AN EMPTY AUDIENCE. Returning early rather than skipping
    // `.in("id", [])` — the original defect in miniature: "I found nothing to
    // filter on, so I will not filter".
    if (ids.size === 0) {
      return { ok: true, narrowing, contacts: [], personaSpellings: null }
    }
    // `contacts.id` is the PK. NOT `contacts.contact_id`, which is a SECOND uuid
    // column on this table and is what every FK above points at — no: verified on
    // the live schema, leads.contact_id / transactions.*_contact_id / listings.
    // seller_contact_id all reference `contacts.id`. Picking the other one
    // produces a query that always returns nothing (CLAUDE.md §3).
    contactsQuery = contactsQuery.in("id", [...ids])
  }

  for (const p of narrowing.predicates) contactsQuery = applyPredicate(contactsQuery, p)

  // ── THE PERSONA BASIS ACTUALLY NARROWS ────────────────────────────────────
  // Unchanged from the persona lane and deliberately NOT re-implemented in the
  // source-rule module (CLAUDE.md §6). The define-time and populate-time
  // assertions above prove the basis is resolvable and ads-eligible; this is the
  // query that makes the declaration true.
  //
  // WHY RAW SPELLINGS AND NOT THE CANONICAL VALUE. `contacts.contact_persona` is
  // free text with no CHECK and has drifted — every live row on 2026-08-22 held
  // a non-canonical spelling (first_time_buyer, luxury_buyer, listing_seller,
  // past_client). Querying the canonical value alone would return zero rows and
  // report drift as "you have no first-time buyers". `rawSpellingsForPersona`
  // inverts the ONE existing alias map (lib/campaigns/contact-sources.ts), so the
  // reader and this query can never disagree. m531 (written, NOT applied)
  // normalises the column and puts a CHECK on it; until it is applied this
  // widening is what makes the audience non-empty.
  //
  // Runs for ANY rule that declares a persona filter, not only `persona_segment` —
  // a persona smuggled onto another type is still a persona basis, and the type
  // string is not an opt-out.
  let personaSpellings: string[] | null = null
  if (declaresPersonaBasis(sourceRule)) {
    const basis = resolveAudiencePersonaBasis(sourceRule)
    if (!basis.ok) {
      // Reached only if the assertion and the resolver ever disagree. The answer
      // is a refusal, never an unnarrowed upload of the whole roster.
      return {
        ok: false,
        narrowing,
        errorKind: "input",
        error: `[audience-persona-basis] REFUSED: ${basis.refusal}`,
      }
    }
    // Local `spellings` deliberately, and the call written out in full: the
    // persona lane's simulator pins this exact call shape
    // (scripts/audience-persona-basis-simulator.ts — ".in on contact_persona"),
    // and that assertion is how it proves the persona gate is not theatre. Moving
    // the query into this shared helper must not cost that proof.
    const spellings = basis.personas.flatMap((p) => rawSpellingsForPersona(p))
    personaSpellings = spellings
    contactsQuery = contactsQuery.in("contact_persona", spellings)
  } else if (narrowing.narrowedByPersonaGate) {
    // `type: "persona_segment"` with no persona filter at all. The persona gate
    // keys on `declaresPersonaBasis`, which is true for that type — so this is
    // belt-and-braces rather than a live hole. It is here because the ONE thing
    // this whole change exists to prevent is a rule type reaching the query with
    // nothing narrowing it.
    return {
      ok: false,
      narrowing,
      errorKind: "input",
      error:
        `[audience-source-rule] REFUSED: audience "${audienceLabel}" is a persona segment but declares ` +
        `no persona basis, so nothing would narrow it.`,
    }
  }

  const { data: contacts, error: contactsError } = await contactsQuery.limit(10000)
  if (contactsError) {
    return {
      ok: false,
      narrowing,
      errorKind: "read",
      error:
        `[audience-source-rule] could not resolve audience "${audienceLabel}": reading contacts failed ` +
        `(${contactsError.message}). Refusing rather than syncing an audience we could not resolve.`,
    }
  }

  // ── THE SUPPRESSION FLOOR (wave 149, lane 149A — contract C26 "consent + suppression") ─────────────────────────────────
  // Consent was the only floor: a contact who unsubscribed from marketing email or sits on the tenant's C16 suppression list
  // (contact_suppression_list — the ONE list every revocation lands in, lib/kernel/compliance/check-suppression.ts) was still
  // hashed and uploaded to Meta / Google. Both now leave the upload. One bulk read for the tenant (the per-send checker is
  // per-contact); FAIL CLOSED — an unreadable list refuses the sync rather than uploading people who may have revoked.
  const rows = (contacts ?? []) as unknown as Array<AudienceContactRow & { email_unsubscribed?: boolean | null; email_opt_out?: boolean | null }>
  const { data: suppressed, error: suppressedError } = await supabase
    .from("contact_suppression_list")
    .select("contact_id, email")
    .eq("brokerage_id", brokerageId)
    .limit(20000)
  if (suppressedError) {
    return {
      ok: false,
      narrowing,
      errorKind: "read",
      error:
        `[audience-source-rule] could not resolve audience "${audienceLabel}": reading contact_suppression_list failed ` +
        `(${suppressedError.message}). Refusing rather than uploading people who may have revoked.`,
    }
  }
  const suppressedIds = new Set<string>()
  const suppressedEmails = new Set<string>()
  for (const r of (suppressed ?? []) as Array<{ contact_id?: string | null; email?: string | null }>) {
    if (r.contact_id) suppressedIds.add(r.contact_id)
    if (r.email) suppressedEmails.add(r.email.trim().toLowerCase())
  }
  const kept = rows.filter((c) =>
    !c.email_unsubscribed && !c.email_opt_out
    && !suppressedIds.has(c.id)
    && !(c.email && suppressedEmails.has(c.email.trim().toLowerCase())))

  return {
    ok: true,
    narrowing,
    contacts: kept.map(({ email_unsubscribed: _u, email_opt_out: _o, ...c }) => c as AudienceContactRow),
    personaSpellings,
  }
}

// ─── COMMAND 6: syncAudience ──────────────────────────────────────────────────
// Syncs an audience to the ad platform. Creates audience_sync_runs record with real status.
// NO fake success — always records actual sync outcome.
//
// Tables read: facebook_custom_audiences, contacts
// Tables written: audience_sync_runs
// Returns: syncRunId, syncRun

export async function syncAudience(input: SyncAudienceInput): Promise<KernelAdsResult> {
  const { ctx, audienceId } = input

  if (!ctx.brokerageId || !audienceId) {
    return { success: false, error: "brokerageId and audienceId required" }
  }

  try {
    const supabase = createServiceClient()

    // Load audience definition
    const { data: audience } = await supabase
      .from("facebook_custom_audiences")
      .select("*")
      .eq("id", audienceId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()

    if (!audience) {
      return { success: false, error: "Audience not found" }
    }

    // Validate consent basis present
    if (!audience.consent_basis) {
      return { success: false, error: "Consent basis required for audience sync (GDPR/CCPA compliance)" }
    }

    // FAIR HOUSING — the POPULATE side, on the path that actually uploads.
    //
    // This is the second populate path the define-side finding (#298) named. The
    // four staging sites in lib/audiences/audience-sync.ts guard the drip that
    // fills audience_members; THIS command reads source_rule directly, builds the
    // contact query below from it, and hands the result to a Meta/Google
    // connector. A row defined before this gate existed, or defined by any writer
    // that bypasses createAudienceSegment (app/actions/campaign-presets.ts writes
    // this same column), reaches Meta through here and nowhere else.
    //
    // Sits BESIDE the consent-basis refusal, in the same shape and the same
    // place, for the same reason: both are compliance refusals of the audience
    // DEFINITION, both must happen before a single contact is read, and both are
    // returned as an error the caller surfaces. FAILS CLOSED — any throw out of
    // the assertion, including a classifier that cannot walk the rule, refuses.
    const fairHousingRefusal = ((): string | null => {
      try {
        assertAudienceSegmentationAllowed(
          audience.source_rule,
          (audience.audience_name as string) || audienceId,
        )
        return null
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    })()
    if (fairHousingRefusal) {
      return { success: false, error: fairHousingRefusal }
    }

    // THE PERSONA BASIS — the POPULATE side (owner ruling: "audience should be
    // segmented on persona"). Runs BESIDE the fair-housing refusal above, before a
    // single contact is read, for the same reason both of those do.
    //
    // THIS IS THE HALF THAT WAS ACTUALLY DANGEROUS. `persona_segment` has been a
    // live `audience_type` CHECK value with no populate branch, so an audience
    // named "First-Time Buyers" fell straight through the query below — which
    // narrows for `contact_list` and NOTHING else — and uploaded EVERY consented
    // contact in the brokerage to Meta under a name promising a narrow slice.
    // FAILS CLOSED (CLAUDE.md §4): a basis that cannot be resolved refuses here
    // rather than populating with everyone.
    const personaBasisRefusal = ((): string | null => {
      try {
        assertAudiencePersonaBasis(
          audience.source_rule,
          (audience.audience_name as string) || audienceId,
        )
        return null
      } catch (err) {
        return err instanceof Error ? err.message : String(err)
      }
    })()
    if (personaBasisRefusal) {
      return { success: false, error: personaBasisRefusal }
    }

    // ── AN AI-REQUESTED RE-ENGAGEMENT AUDIENCE UPLOADS ONLY AFTER A PERSON APPROVED IT (contract C2 + C5) ──
    // requestAudienceReengagement (lib/ads/audience-reengagement.ts) files the request for a human; THIS is the upload
    // door, so it re-reads the decision: the latest decision on the request is 'approved' AND the reviewer is a
    // permitted approver (lib/kernel/approval-authority.ts). Pending, rejected, unreadable or approved by the wrong
    // seat → refused before a single contact is read. Every other audience is unchanged.
    if ((audience.source_rule as { type?: unknown } | null)?.type === "reengagement_parties") {
      const { reengagementApprovalGate } = await import("@/lib/ads/audience-reengagement")
      const gate = await reengagementApprovalGate(supabase, { brokerageId: ctx.brokerageId, audienceId })
      if (!gate.ok) return { success: false, errorKind: "input", error: `[audience-reengagement] REFUSED: ${gate.reason}` }
    }

    // ── WHO THIS AUDIENCE ACTUALLY RESOLVES TO ────────────────────────────────
    // THE fix for the thirteen unnarrowed rule types. `resolveAudiencePopulation`
    // is the ONE place a source rule becomes a contact list, and it has no
    // permissive default: a rule it cannot resolve REFUSES here, before a single
    // row is read and long before anything is hashed and handed to Meta/Google.
    //
    // Refusal is returned as an ordinary command error so every existing caller
    // surfaces it (lib/ads/facebook-audience-sync.ts → the ads dashboard's
    // toast.error, and the six-hourly cron's per-audience result line).
    const sourceRule = audience.source_rule as SourceRule | null
    const population = await resolveAudiencePopulation({
      supabase,
      brokerageId: ctx.brokerageId,
      sourceRule,
      audienceLabel: (audience.audience_name as string) || audienceId,
    })
    if (!population.ok) {
      return { success: false, error: population.error, errorKind: population.errorKind }
    }

    const contacts = population.contacts
    const recordsAttempted = contacts?.length ?? 0

    // A SEED RULE WITH NO SEED IS NOT A CUSTOM AUDIENCE. `lookalike_seed` uploads
    // no CRM contacts at all — the connector seeds from an already-synced
    // audience's EXTERNAL id. Routing below keys off `lookalike_seed_audience_id`,
    // so before this refusal a `lookalike_seed` rule on a row where that column is
    // null missed the lookalike branch and fell into the Customer-Match branch,
    // which uploaded every consented contact as the "seed". Refuse instead: this
    // is a broken definition, and the fail-closed answer to a broken definition is
    // never a wider audience.
    if (!population.narrowing.uploadsContacts && !audience.lookalike_seed_audience_id) {
      return {
        success: false,
        errorKind: "input",
        error:
          `[audience-source-rule] REFUSED: audience "${(audience.audience_name as string) || audienceId}" ` +
          `${population.narrowing.label} — but no seed audience is linked ` +
          `(facebook_custom_audiences.lookalike_seed_audience_id is null). Link a synced audience to seed ` +
          `from; this refuses rather than uploading your whole consented contact list in its place.`,
      }
    }

    // ── REAL provider sync via the connector for this audience's platform ──────
    // Routes by audience_type: custom/Customer-Match (upload hashed consented
    // contacts), lookalike (seed from a synced custom audience), or platform-native
    // (website_visitors/engagement — created on-platform, no CRM upload). Raw PII is
    // SHA-256 hashed before it leaves our server.
    const platform = (audience.target_platform as string) ?? "facebook"
    const audienceType = (audience.audience_type as string) ?? "custom"
    const { getConnector, loadConnectorCredential } = await import("@/lib/ads/connectors/registry")
    const { hashAudienceMembers } = await import("@/lib/ads/connectors/pii")
    const connector = getConnector(platform)

    // CHECK VOCABULARY (live-verified, lane C): audience_sync_runs_run_status_check
    // is CHECK (run_status IN ('queued','running','completed','failed')) — it admits
    // NEITHER 'success' NOR 'error', which is what this variable used to hold and
    // what was written straight into the insert below. Every sync run INSERT was
    // therefore refused with 23514, and because that insert IS error-checked
    // (`if (syncError) throw syncError`) the whole command returned "syncAudience
    // failed" — AFTER the connector had already uploaded the tenant's consented
    // contacts to Meta/Google. So the upload happened, the ledger row that is the
    // only record of it did not, and business rule 2 ("audience sync failures must
    // be visible") could never hold. The real vocabulary is used now.
    let syncStatus: "completed" | "failed" = "failed"
    let recordsSynced = 0
    let recordsRejected = 0
    let providerResponse: Record<string, unknown> = {}
    let errorMessage: string | null = null
    let externalAudienceId: string | null = (audience.external_audience_id as string | null) ?? null

    if (!connector) {
      errorMessage = `No connector for platform '${platform}'`
    } else {
      const cred = await loadConnectorCredential(ctx.brokerageId, platform, supabase)
      if (!cred) {
        errorMessage = `${platform} account not connected`
        providerResponse = { not_connected: true, contacts_found: recordsAttempted }
      } else if (audience.lookalike_seed_audience_id) {
        // LOOKALIKE / similar (cold prospecting) — seeded from a synced custom audience.
        const { data: seed } = await supabase.from("facebook_custom_audiences")
          .select("external_audience_id").eq("id", audience.lookalike_seed_audience_id).maybeSingle()
        const seedExternalId = (seed as { external_audience_id?: string | null } | null)?.external_audience_id ?? null
        if (!seedExternalId) {
          errorMessage = "lookalike seed audience has not synced yet"
        } else {
          const res = await connector.createLookalike({
            audienceName: audience.audience_name, seedExternalId,
            country: sourceRule?.filters?.seed_country ?? "US", sizePct: sourceRule?.filters?.seed_lookalike_size_pct ?? 1, cred,
          })
          syncStatus = res.ok ? "completed" : "failed"
          externalAudienceId = res.externalAudienceId ?? externalAudienceId
          errorMessage = res.error ?? null
          providerResponse = { type: "lookalike", ...res }
        }
      } else {
        // CUSTOM / Customer Match — every live audience_type (listing_visitors,
        // video_viewers, persona_segment, custom, …) is a CRM segment, uploaded as
        // hashed consented contacts.
        const { hashed, rejected } = hashAudienceMembers((contacts ?? []).map((c: any) => ({ email: c.email, phone: c.phone })))
        // THE VERSIUM ONLINE-AUDIENCE MATCH KEYS (wave 144 — lane 144E Outside-lane 1, owner ruling 10): the identifiers the
        // append stored for THIS platform, already SHA-256 HashedMatchKeys, for contacts the gates above already admitted
        // (consent basis, fair-housing refusal, persona basis, the consent floor) — they raise the match rate and never add
        // a person. They are ad-tech identifiers only: never an e-mail / SMS address (owner ruling 10).
        const { onlineAudienceMatchKeysFor } = await import("@/lib/enrichment/online-audience-store")
        const appended = (contacts ?? []).flatMap((c) => onlineAudienceMatchKeysFor(c.enrichment_profile ?? null, platform))
        const members = [...hashed, ...appended]
        const res = await connector.pushCustomAudience({ audienceName: audience.audience_name, externalAudienceId, members, cred })
        syncStatus = res.ok ? "completed" : "failed"
        recordsSynced = res.recordsSynced
        recordsRejected = res.recordsRejected + rejected
        externalAudienceId = res.externalAudienceId ?? externalAudienceId
        errorMessage = res.error ?? null
        providerResponse = { type: "custom", platform, audience_type: audienceType, ...res }
        // WAVE 150 (lane 150QTV — owner ruling R4, "the provider's acknowledgment … read back"): right after an accepted upload,
        // the platform's OWN view of the audience (Meta operation / delivery status + approximate size) is read and recorded
        // verbatim on this run. A refused read is recorded as such — never as an acknowledgment.
        if (res.ok && externalAudienceId && connector.fetchAudienceStatus) {
          const ack = await connector.fetchAudienceStatus({ externalAudienceId, cred }).catch((e: unknown) => ({ ok: false as const, reason: e instanceof Error ? e.message : String(e) }))
          providerResponse = { ...providerResponse, provider_ack: ack.ok ? { state: ack.state, delivery: ack.delivery, approx_size: ack.approxSize, read_at: new Date().toISOString() } : { read_error: ack.reason, read_at: new Date().toISOString() } }
        }
      }
    }

    // THE DELIVERED SET, RECORDED BESIDE THE PROMISE. `records_attempted` alone
    // is a number with no denominator — it says 4 went, never that the rule that
    // produced the 4 was "every consented contact". The resolved rule type and its
    // operator-facing label go into the run ledger so an audit after the fact can
    // read what the audience MEANT, not merely how many rows left.
    providerResponse = {
      ...providerResponse,
      resolved_rule_type: population.narrowing.ruleType,
      resolved_rule_label: population.narrowing.label,
      resolved_records: recordsAttempted,
    }

    const { data: syncRun, error: syncError } = await supabase
      .from("audience_sync_runs")
      .insert({
        brokerage_id: ctx.brokerageId,
        audience_id: audienceId,
        run_status: syncStatus,
        records_attempted: recordsAttempted,
        records_synced: recordsSynced,
        records_rejected: recordsRejected,
        provider_response: providerResponse,
        error_message: errorMessage,
        completed_at: new Date().toISOString(),
      })
      .select()
      .maybeSingle()

    if (syncError) throw syncError

    // Persist the provider audience id + status so retargeting/lookalike can reference it.
    await sentinelWrite(supabase, supabase
      .from("facebook_custom_audiences")
      .update({
        last_synced_at: new Date().toISOString(),
        // facebook_custom_audiences_status_check admits
        // draft|pending_review|approved|synced|failed|deleted — 'error' was in
        // none of them, and this update's error is not destructured, so a failed
        // sync silently left the audience sitting at its previous status.
        status: syncStatus === "completed" ? "synced" : "failed",
        ...(externalAudienceId ? { external_audience_id: externalAudienceId } : {}),
      })
      .eq("id", audienceId), { table: "facebook_custom_audiences", flow: "facebook_custom_audiences_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })

    return { success: true, syncRunId: syncRun!.id, syncRun }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "syncAudience failed",
    }
  }
}

// ─── COMMAND 6b: previewAudienceResolution ────────────────────────────────────
// THE REASON THIS DEFECT SURVIVED IN ONE COMMAND.
//
// Nothing ever showed the DELIVERED count against the PROMISED one. An operator
// picked "Investors", the sync reported "4 records synced", and 4 was in fact the
// entire consented contact book — the two numbers are identical and the surface
// had no way to say so. `records_attempted` after the fact is not the same thing:
// by then the rows have left, and this is an egress path with no undo.
//
// So: resolve the audience through the SAME code path the sync uses, count it,
// name the rule that produced the count, and upload NOTHING. Cheap enough to sit
// behind a button on the audience card, and it answers the one question the
// surface could not: "is this actually a slice, or is this everybody?"
//
// Tables read: facebook_custom_audiences, contacts (+ the rule's join table)
// Tables written: none
// Returns: resolution { ruleType, ruleLabel, resolvedCount, totalConsented, uploadsContacts }

export interface PreviewAudienceResolutionInput {
  ctx: AdsActorContext
  audienceId: string
}

export interface AudienceResolutionPreview {
  audienceId: string
  audienceName: string
  /** The resolved `SourceRule.type`, or null when the rule was refused. */
  ruleType: SourceRuleType | null
  /** The operator-facing sentence: what this audience actually selects. */
  ruleLabel: string
  /** How many contacts would be uploaded RIGHT NOW. Null when the rule refuses. */
  resolvedCount: number | null
  /**
   * Every consented, emailable contact in the brokerage — the DENOMINATOR
   * (CLAUDE.md §2: a count without its denominator is not a measurement). When
   * `resolvedCount === totalConsented` the audience is not a slice, whatever its
   * name says, and the surface says so in those words.
   */
  totalConsented: number | null
  /** False for `lookalike_seed`: no CRM contacts are uploaded by that rule. */
  uploadsContacts: boolean
  /** Set iff the rule was refused. The same sentence the sync would refuse with. */
  refusal: string | null
}

export async function previewAudienceResolution(
  input: PreviewAudienceResolutionInput,
): Promise<KernelAdsResult> {
  const { ctx, audienceId } = input

  if (!ctx.brokerageId || !audienceId) {
    return { success: false, error: "brokerageId and audienceId required", errorKind: "input" }
  }

  try {
    const supabase = createServiceClient()

    // TENANCY on the READ, not on a parameter (CLAUDE.md §4). The brokerage comes
    // from ctx and is applied here; an audience id belonging to another tenant is
    // simply not in the result.
    const { data: audience, error: audienceError } = await supabase
      .from("facebook_custom_audiences")
      .select("id, audience_name, source_rule")
      .eq("id", audienceId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()

    if (audienceError) throw audienceError
    if (!audience) return { success: false, error: "Audience not found", errorKind: "input" }

    const audienceName = (audience.audience_name as string) || audienceId
    const population = await resolveAudiencePopulation({
      supabase,
      brokerageId: ctx.brokerageId,
      sourceRule: audience.source_rule as SourceRule | null,
      audienceLabel: audienceName,
    })

    // THE DENOMINATOR. Counted with the same floor the population starts from, so
    // "resolved 4 of 4 consented" is a true statement about the same base set.
    // head:true → the rows are counted server-side and never travel.
    const { count: totalConsented } = await supabase
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .eq("brokerage_id", ctx.brokerageId)
      .not("email", "is", null)
      .eq("tcpa_consent", true)

    if (!population.ok) {
      const resolution: AudienceResolutionPreview = {
        audienceId,
        audienceName,
        ruleType: population.narrowing.ok ? population.narrowing.ruleType : null,
        ruleLabel: population.narrowing.ok
          ? population.narrowing.label
          : `refused — ${population.narrowing.refusalKind}`,
        resolvedCount: null,
        totalConsented: totalConsented ?? null,
        uploadsContacts: population.narrowing.ok ? population.narrowing.uploadsContacts : false,
        refusal: population.error,
      }
      // success:true — the PREVIEW succeeded. It successfully determined that this
      // audience would refuse, which is exactly what an operator asked it to find
      // out. Reporting a working preview as a failed command would push the
      // surface into rendering "we could not check" over "we checked, and this
      // will not sync" — the confusion `errorKind` exists to prevent.
      return { success: true, audience: resolution }
    }

    const resolution: AudienceResolutionPreview = {
      audienceId,
      audienceName,
      ruleType: population.narrowing.ruleType,
      ruleLabel: population.narrowing.label,
      resolvedCount: population.contacts?.length ?? 0,
      totalConsented: totalConsented ?? null,
      uploadsContacts: population.narrowing.uploadsContacts,
      refusal: null,
    }
    return { success: true, audience: resolution }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "previewAudienceResolution failed",
      errorKind: "read",
    }
  }
}

// ─── COMMAND 7: createAudienceSegment ─────────────────────────────────────────
// Creates a new audience segment with source rules. Validates consent basis AND
// fair-housing segmentation.
//
// Tables read: none
// Tables written: facebook_custom_audiences
// Returns: audienceId, audience
//
// ── THE DEFINE-SIDE FAIR-HOUSING REFUSAL (finding #298) ──────────────────────
// The refusal used to sit ONLY on the populate side
// (lib/audiences/audience-sync.ts, four staging sites). That is the wrong half to
// guard alone, and the asymmetry was recorded as open in that file's header and
// in lib/kernel/manager-registry.ts (compliance_scope_boundary) — both of which
// now record the closure instead. Three concrete costs it carried:
//   · the refusal was discoverable only at populate time, so an operator got a
//     saved audience that later came back empty — an audience that silently
//     fails to fill is its own defect;
//   · the offending definition PERSISTED in facebook_custom_audiences.source_rule,
//     which is the record a Meta-side or manual sync reads;
//   · a SECOND populate path existed and was ungated — syncAudience, right above
//     this, reads source_rule and uploads the resulting contact list to
//     Meta/Google. It is gated now too.
//
// ── SCOPE: WHAT THIS GATE DOES NOT TOUCH (owner ruling, wave 15) ─────────────
// Verbatim: "do not run the compliance or fair housing on scrapping, enrichment,
// scoring, sourcing because we determine the kind of education in channels by the
// age group". This gate reads ONE input — `sourceRule`, the ad-audience
// segmentation rule — and it is reached only from the two ad-audience commands in
// this file. Lead scraping, enrichment, signal scoring, sourcing and buyer
// property search never call it and never can: they do not build a SourceRule.
// The classifier itself stays a CLASSIFIER for those lanes (it labels, it does
// not refuse); only the ads path calls the asserting arm.

export async function createAudienceSegment(input: CreateAudienceSegmentInput): Promise<KernelAdsResult> {
  const { ctx, audienceName, audienceType, sourceRule, consentBasis, adCampaignId } = input

  if (!ctx.brokerageId || !ctx.userId) {
    return { success: false, error: "brokerageId and userId required" }
  }

  if (!consentBasis || !consentBasis.trim()) {
    return { success: false, error: "Consent basis required for legal compliance (GDPR/CCPA)" }
  }

  // FAIR HOUSING — refuse BEFORE the row exists. Deliberately outside the try
  // below so the refusal cannot be relabelled as an insert failure.
  //
  // FAILS CLOSED (CLAUDE.md §4): the catch takes ANY throw out of the assertion,
  // not only the refusal it raises itself. A classifier that cannot walk this
  // rule — a shape nobody anticipated, a getter that throws — refuses too.
  // "Nobody checked" must never render as "checked and fine".
  //
  // LEGIBLE: the thrown message names the audience and the exact offending
  // attributes, and it is returned as `error`, which every caller already
  // surfaces (lib/ads/facebook-audience-sync.ts:92-94 →
  // app/dashboard/campaigns/ads/ads-dashboard-client.tsx:614 `toast.error`). The
  // operator is told which attribute to remove, not merely that something failed.
  const segmentationRefusal = ((): string | null => {
    try {
      assertAudienceSegmentationAllowed(sourceRule, audienceName || "(unnamed audience)")
      return null
    } catch (err) {
      return err instanceof Error ? err.message : String(err)
    }
  })()
  if (segmentationRefusal) {
    // errorKind "input" — this is a refusal of what was SENT, not an entitlement
    // problem and not a read failure. The three are different states and the
    // surface renders them differently (see KernelAdsResult.errorKind).
    return { success: false, error: segmentationRefusal, errorKind: "input" }
  }

  // THE PERSONA BASIS — the DEFINE side (owner ruling: "audience should be
  // segmented on persona"). Same fail-closed shape as the refusal above and in the
  // same place, for the reason finding #298 established: refusing only at populate
  // time leaves the offending definition PERSISTED in `source_rule`, which is the
  // row a Meta-side or manual sync reads, and the operator discovers it as an
  // audience that mysteriously comes back empty.
  //
  // Runs AFTER the protected-class assertion deliberately. When an operator names
  // `personas: ["senior"]` both would refuse, and the protected-class message is
  // the one that should be quoted first: it is the statutory refusal, and this
  // module must never be able to become the place that answer gets softened.
  const personaBasisRefusal = ((): string | null => {
    try {
      assertAudiencePersonaBasis(sourceRule, audienceName || "(unnamed audience)")
      return null
    } catch (err) {
      return err instanceof Error ? err.message : String(err)
    }
  })()
  if (personaBasisRefusal) {
    return { success: false, error: personaBasisRefusal, errorKind: "input" }
  }

  // THE SOURCE RULE MUST RESOLVE — refused at DEFINE time for the reason finding
  // #298 established, now for the third rule in this file. Refusing only at
  // populate time leaves the unresolvable definition PERSISTED in `source_rule`,
  // which is the row a Meta-side or manual sync reads, and the operator meets it
  // as an audience that mysteriously errors months later.
  //
  // This is a PURE shape check — `resolveSourceRuleNarrowing` touches no database
  // — so it can run before the insert without a read. FAILS CLOSED: any throw out
  // of the resolver is a refusal, like the two gates above it.
  const sourceRuleRefusal = ((): string | null => {
    try {
      const narrowing = resolveSourceRuleNarrowing(sourceRule)
      return narrowing.ok
        ? null
        : `[audience-source-rule] REFUSED: audience "${audienceName || "(unnamed audience)"}" ${narrowing.refusal}`
    } catch (err) {
      return `[audience-source-rule] REFUSED (unevaluable): ${err instanceof Error ? err.message : String(err)}`
    }
  })()
  if (sourceRuleRefusal) {
    return { success: false, error: sourceRuleRefusal, errorKind: "input" }
  }

  // THE LOOKALIKE SEED (wave 144, lane 144Z — the column's missing WRITER). A lookalike is seeded from ONE of this tenant's own
  // audiences — never a caller-named foreign row (the read is pinned to the session tenant and its refusal is read) and never
  // another lookalike (a lookalike of a lookalike has no consented seed of its own). Refused before the row exists.
  const seedId = input.lookalikeSeedAudienceId?.trim() || null
  if (audienceType === "lookalike" && !seedId) {
    return { success: false, error: "A lookalike audience needs a seed: choose one of your synced audiences to model it on.", errorKind: "input" }
  }
  if (seedId && audienceType !== "lookalike") {
    return { success: false, error: "Only a lookalike audience takes a seed audience.", errorKind: "input" }
  }

  try {
    const supabase = createServiceClient()

    if (seedId) {
      const { data: seed, error: seedErr } = await supabase
        .from("facebook_custom_audiences")
        .select("id, audience_type, lookalike_seed_audience_id")
        .eq("id", seedId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
      if (seedErr) return { success: false, error: `The seed audience could not be verified (${seedErr.message}) — nothing was created.` }
      if (!seed) return { success: false, error: "That seed audience is not one of this brokerage's audiences.", errorKind: "input" }
      if ((seed as { audience_type?: string }).audience_type === "lookalike" || (seed as { lookalike_seed_audience_id?: string | null }).lookalike_seed_audience_id) {
        return { success: false, error: "A lookalike cannot be seeded from another lookalike — choose a customer-list audience.", errorKind: "input" }
      }
    }

    const { data: audience, error } = await supabase
      .from("facebook_custom_audiences")
      .insert({
        brokerage_id: ctx.brokerageId,
        ad_campaign_id: adCampaignId || null,
        audience_name: audienceName,
        audience_type: audienceType,
        source_rule: sourceRule as any,
        consent_basis: consentBasis,
        status: "draft",
        lookalike_seed_audience_id: seedId,
        // ATTRIBUTION (wave 149, lane 149A — C26): the CREATING user (users-class FK). The column existed with no writer on
        // this door, so no audience could say who built it. Solo agent, team or brokerage alike: the creator owns it.
        agent_user_id: ctx.userId,
        ...(input.targetPlatform ? { target_platform: input.targetPlatform } : {}),
      })
      .select()
      .maybeSingle()

    if (error) throw error

    return { success: true, audienceId: audience!.id, audience }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "createAudienceSegment failed",
    }
  }
}

// ─── COMMAND 8: previewAdCreative — MERGED-THEN-DELETED (orphan burn-down lane C)
//
// SURVIVOR: lib/kernel/ads.ts:261 (loadAdsWorkspace) — the ONE read behind the ads
// dashboard (app/dashboard/campaigns/ads/page.tsx:146). It already nests
// `ad_creative_variations (*)` under every campaign for the caller's brokerage, so
// the surface holds each campaign's variations before anything is clicked; this
// command re-fetched, per campaign, rows the page had already loaded.
//
// MERGED FIRST, then deleted. The one capability this had that the workspace read
// lacked was the deterministic `.order("created_at", { ascending: true })` on the
// variations — the ordering that w2s2 moved here from
// lib/ads/ad-creator.ts:getCampaignCreatives and recorded as the precondition for
// deleting that one. It is NOT dropped: loadAdsWorkspace now orders the nested
// embed with `referencedTable: "ad_creative_variations"`, so generation order
// survives on the read the dashboard actually performs. The w2s2 precondition is
// still met.
//
// Its other axis — refusing a campaign id that is not the caller's before returning
// creatives — is structural in the survivor: the workspace only ever selects rows
// under `.eq("brokerage_id", ctx.brokerageId)`, so a foreign campaign id is not in
// the result to begin with. There is no id to probe with.

// ─── COMMAND 9: approveAdCreative — MERGED-THEN-DELETED (orphan burn-down w44) ─
//
// SURVIVOR: lib/ads/ad-creator.ts:approveCreativeVariation — the surface the ads
// dashboard actually calls (app/dashboard/campaigns/ads/ads-dashboard-client.tsx).
// It is strictly stronger on every axis this one had, so NOTHING was merged
// forward; the list below is what the survivor already did that this did not:
//   · resolves the actor from the SESSION (resolveAdActor) instead of trusting a
//     caller-supplied ctx.brokerageId — the identity rule, not an option;
//   · idempotent: an already-approved variation returns success instead of
//     re-running the compliance gate;
//   · ledgers a compliance_events row AND flips approval_status to "rejected" on
//     a failed gate, so the refusal is visible on the screen and in the audit
//     trail — this one returned an error string and left the row untouched;
//   · `.update(...).eq("brokerage_id", …).select("id")` with a zero-row check, so
//     an RLS-hidden row reports failure instead of a silent success;
//   · messageType "social" (an ad IS social) and a real broadcastAdContact(),
//     where this one passed messageType "email" and a FABRICATED contact literal
//     with `tcpa_consent: true` and an empty id — inventing consent to get past
//     the gate is the one thing the compliance layer must never be handed.

// ─── WAVE 108 — the `ad_campaign_launch` CAPABILITY (ads_manager) ─────────────────────────────────
// The owner-approved gap of the 107E Listing Launch strategy ("ads_manager owns no APP_CAPABILITY key").
// Worked from a manager delegation (lib/kernel/manager-delegation.ts DELEGATION_WORKERS) once a HUMAN
// accepts it on the Missions card — that human is the acting user (entitlement + created_by). It rides
// createAdCampaign above and nothing else: the campaign is written as a DRAFT with its budget (going live
// is the ads workspace's own approval). Targeting locations are DERIVED from the tenant's own
// farm_territories (zip / city / state as stored) — never a literal place (wave 108 ruling: tenants are
// nationwide). The budget is the delegation's — no budget, no campaign (no unlimited spend).
const AD_PLATFORMS_FOR_LAUNCH: readonly AdPlatform[] = ["facebook", "instagram", "google", "linkedin", "tiktok", "chatgpt"]
const AD_OBJECTIVES_FOR_LAUNCH: readonly AdObjective[] = ["awareness", "traffic", "leads", "conversions"]

export async function adCampaignLaunchCapability(input: {
  brokerageId: string
  userId: string
  delegationInput: Record<string, unknown>
  budgetUsd: number | null
  objective: string
}): Promise<{ ok: true; campaignId: string; locations: number; lifetimeBudget: number } | { ok: false; reason: string }> {
  const svc = createServiceClient() as any
  const di = input.delegationInput ?? {}
  const lifetimeBudget = Number(di.lifetimeBudget ?? input.budgetUsd ?? 0)
  if (!(lifetimeBudget > 0)) return { ok: false, reason: "no budget on the delegation — an ad campaign needs an explicit envelope" }
  const { data: agent, error: aErr } = await svc.from("agents").select("id").eq("user_id", input.userId).eq("brokerage_id", input.brokerageId).maybeSingle()
  if (aErr) return { ok: false, reason: `agents read refused: ${aErr.message}` }
  if (!agent?.id) return { ok: false, reason: "the accepting user has no agent seat in this brokerage" }
  let fq = svc.from("farm_territories").select("name, zip_codes, city, state").eq("brokerage_id", input.brokerageId).eq("is_active", true)
  const names = Array.isArray(di.territories) ? di.territories.map(String).filter(Boolean) : []
  if (names.length) fq = fq.in("name", names)
  const { data: farms, error: fErr } = await fq.limit(200)
  if (fErr) return { ok: false, reason: `farm_territories read refused: ${fErr.message}` }
  const locations: TargetingConfig["locations"] = []
  for (const f of (farms ?? []) as Array<{ zip_codes: string[] | null; city: string | null; state: string | null }>) {
    for (const z of f.zip_codes ?? []) if (String(z).trim()) locations.push({ zip: String(z).trim() })
    if (!(f.zip_codes ?? []).length && f.city) locations.push({ city: f.city, state: f.state ?? undefined })
  }
  if (!locations.length) return { ok: false, reason: "no active farm territory on file — targeting comes from the tenant's own territories, never a guessed place" }
  const platform = AD_PLATFORMS_FOR_LAUNCH.includes(di.platform as AdPlatform) ? (di.platform as AdPlatform) : "facebook"
  const objective = AD_OBJECTIVES_FOR_LAUNCH.includes(di.objective as AdObjective) ? (di.objective as AdObjective) : "leads"
  const r = await createAdCampaign({
    ctx: { brokerageId: input.brokerageId, agentId: agent.id as string, userId: input.userId },
    campaignName: String(di.campaignName ?? input.objective).slice(0, 120),
    platform, objective, lifetimeBudget, targetingConfig: { locations },
    marketingCampaignId: typeof di.marketingCampaignId === "string" ? di.marketingCampaignId : undefined,
  })
  return r.success && r.campaignId ? { ok: true, campaignId: r.campaignId, locations: locations.length, lifetimeBudget } : { ok: false, reason: r.error ?? "createAdCampaign refused" }
}

// ─── THE KPI TILES — the summary above, WORDED (wave 159 round QZ, lane R4) ───────────────────────────────────────────
// Pure: no read, no write, no provider. The Ads workspace (app/dashboard/campaigns/ads) used to compute these a second
// time in the client from the same rows, and printed "Avg CTR 0.00%" and "CPL $0.00" for a brokerage with no campaigns —
// a ratio with nothing under it read as a measured result. "Nobody checked" never renders as fine (CLAUDE.md §4): with no
// ad results every tile says "—", and a ratio whose base is zero (click-through with no impressions, cost per lead with
// no leads) is "—", never 0. The page words them here and hands the tiles down; the client only prints them.

export type AdsKpiKey = "spend" | "impressions" | "clicks" | "ctr" | "leads" | "cpl"

export interface AdsKpiTile {
  key: AdsKpiKey
  label: string
  /** What the tile prints: a measured value, or ADS_KPI_NOT_MEASURED. */
  value: string
  /** false when there is nothing to measure — the tile prints "—", not a zero. */
  measured: boolean
}

/** The one spelling of "not measured" on these tiles. */
export const ADS_KPI_NOT_MEASURED = "—"

/**
 * The tiles, in order. `resultRows` is how many readings the summary was computed from — one per campaign, its newest
 * (AdsWorkspaceData.performance) — and zero means no ad has produced a result yet, so nothing on the row is a measurement.
 * When there ARE readings but every one is stale (summary.campaignsCounted 0 — lane YE, OI-P10-7), the totals hold nothing
 * current: every tile is "—" and the note says why, while each campaign below still shows its own last figures.
 */
export function presentAdsKpis(summary: AdsWorkspaceData["performanceSummary"] | null | undefined, resultRows: number): { tiles: AdsKpiTile[]; note: string | null } {
  const s = summary ?? null
  const allStale = !!s && resultRows > 0 && s.campaignsCounted === 0
  const any = !!s && resultRows > 0 && !allStale
  const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const count = (n: number) => Math.round(n).toLocaleString("en-US")
  const tile = (key: AdsKpiKey, label: string, measured: boolean, value: () => string): AdsKpiTile =>
    ({ key, label, measured, value: measured ? value() : ADS_KPI_NOT_MEASURED })
  const tiles: AdsKpiTile[] = [
    tile("spend", "Total spend", any, () => usd(s!.totalSpend)),
    tile("impressions", "Impressions", any, () => count(s!.totalImpressions)),
    tile("clicks", "Clicks", any, () => count(s!.totalClicks)),
    tile("ctr", "Click-through rate", any && s!.totalImpressions > 0, () => `${s!.avgCtr.toFixed(2)}%`),
    tile("leads", "Leads", any, () => count(s!.totalLeads)),
    tile("cpl", "Cost per lead", any && s!.totalLeads > 0, () => usd(s!.avgCpl)),
  ]
  return {
    tiles,
    note: any ? null
      : allStale ? `No campaign has updated in the last ${AD_READING_STALE_AFTER_MS / 3_600_000} hours, so these totals count none of them — each campaign below shows its own last figures.`
      : "No ad results yet — these fill in once a campaign runs.",
  }
}
