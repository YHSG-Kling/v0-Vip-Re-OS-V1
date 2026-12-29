// lib/billing/plan-catalog.ts
// ─────────────────────────────────────────────────────────────────────────────
// Pure validation/normalization for a subscription-tier catalog entry. Kept in a
// plain module (no "use server") so it can be unit-tested without a request. The
// superadmin CRUD action + any importer share this ONE validator so a tier can't
// be saved malformed (negative price, empty name, non-canonical tier).
//
// ─── REMOVED in the orphan burn-down (lane O) ────────────────────────────────
//
// `lib/vendors/billing-calculator.ts` — the whole file — DELETED
// (calculateMonthlyBilling, calculateVendorRevenue, calculateAnnualDiscount).
// `lib/vendors/credit-calculator.ts` — the whole file — DELETED
// (CREDIT_COSTS, calculateCreditsForOperation, calculateMonthlyUsageEstimate,
// recommendPlanByUsage). Neither file was imported by anything, anywhere.
//
// The tombstone is HERE, on the survivor, because this is where someone
// tempted to re-add a hardcoded price table will be standing. SURVIVORS:
//   · plan price → `subscription_tiers.monthly_price_cents` /
//     `annual_price_cents`, administered through this module and read at
//     lib/kernel/billing.ts:318. The deleted `recommendPlanByUsage` returned
//     literal 29 and 99 — the exact numbers this catalog exists so that nobody
//     hardcodes — and `calculateAnnualDiscount` DERIVED the annual price as
//     "monthly × 12 less 10%", when annual_price_cents is an administered field
//     that a tier may set to anything.
//   · overage → `plan_limits.overage_allowed` + `overage_rate_cents_per_1k`,
//     computed by lib/billing/ai-overage.ts. The deleted `calculateMonthlyBilling`
//     re-derived overage against a caller-passed per-credit price and added a
//     flat 8% "tax" that no invoice in this system charges.
//   · usage → `vendor_usage_tracking` (lib/vendor-governance/meter-vendor.ts) and
//     `usage_events` (lib/finance/usage-metering.ts), which record what was
//     ACTUALLY spent. The deleted CREDIT_COSTS table asserted invented per-
//     operation credit prices for operations that meter their real vendor cost.
//   · vendor revenue share → `vendors.default_revenue_share_percent` through
//     lib/commission/waterfall/09-revenue-share.ts, gated on
//     `brokerages.revenue_share_enabled` (see lib/vendors/vendor-validators.ts:16).
//
// Nothing needed merging: every number in both files was a literal invented at
// authoring time, and all of them are administered rows here. MONEY IN THIS
// SYSTEM IS INTEGER CENTS; both deleted files did float dollar arithmetic with
// `Math.round(x * 100) / 100`, which is the other reason neither could be
// adopted as-is.

// THE one metric vocabulary for AI overage. Declared HERE (the pure module) and
// imported by the server-side ai-overage reader — not the other way around:
// this module is reachable from CLIENT chains (coupons manager -> platform
// coupons -> here), and importing the reader would drag the service client
// into a client bundle (caught by the client-server-only guard).
export const AI_OVERAGE_METRIC = "ai_tokens_monthly" as const
/** Video creations meter this metric (lib/video/video-metering.ts); its overage bills
 *  through the SAME writethrough as the AI tokens (lib/billing/ai-overage.ts, m666). */
export const VIDEO_OVERAGE_METRIC = "video_minutes" as const
/** Every metric whose overage the period-close writethrough bills (m479 AI + m666 video). */
export const OVERAGE_BILLED_METRICS = [AI_OVERAGE_METRIC, VIDEO_OVERAGE_METRIC] as const
export type OverageBilledMetric = (typeof OVERAGE_BILLED_METRICS)[number]

/** PURE: is this spelling one of the billed overage metrics? */
export function isOverageBilledMetric(m: unknown): m is OverageBilledMetric {
  return typeof m === "string" && (OVERAGE_BILLED_METRICS as readonly string[]).includes(m)
}

/** What ONE unit of each billed metric is — display copy for the superadmin
 *  terms card and the Stripe metered-price product name (wave 87C). Keyed by
 *  the metric vocabulary above, so a new billed metric without a unit is a
 *  type error rather than a blank label. */
export const OVERAGE_METRIC_UNIT: Readonly<Record<OverageBilledMetric, { singular: string; plural: string; label: string }>> = Object.freeze({
  ai_tokens_monthly: { singular: "token", plural: "tokens", label: "AI usage" },
  video_minutes: { singular: "minute", plural: "minutes", label: "Video" },
})

export const CANONICAL_TIERS = ["solo_agent", "team", "brokerage", "multi_location"] as const
export type CanonicalTierName = (typeof CANONICAL_TIERS)[number]

// ── THE SEAT BANDS — ONE DERIVATION (wave 79A, owner verbatim 2026-09-23) ─────
//
//   "not charging for staff/admin (non producing) and charging producing
//    seats. solo tier is 2 seats; team tier is 10 seats; brokerage tier is 30
//    seats; multi location tier is custom pricing for seats. the fee is setup
//    fee. there will be an opportunity for buying more seat packages and if
//    the tenant hits a limit they will be able to either upgrade to a higher
//    tier (or lower tier if their business changes) or buy more seats.
//    subscriptions will be setup in stripe so they sync."
//
// SUPERSEDES wave 78A's 2 / 5 / ∞ / ∞ (m655). Wave 78A had already collapsed
// three disagreeing tables (tier-role-matrix 2/5/50, prospect-conversion
// 1/15/75, the live catalogue 2/5/50) onto THIS object; the number moves here
// and nowhere else. Every other seat surface DERIVES from it:
//
//   · lib/kernel/tier-role-matrix.ts  TIER_SEAT_LIMITS  ≡ this object (the
//     gate's fallback when the catalogue cannot be read)
//   · lib/platform/prospect-conversion.ts tierForProspect → tierForSeatCount
//   · supabase/migrations/m660-…sql moves the live catalogue onto it; the
//     seat gate reads the catalogue FIRST (resolveCatalogSeatLimits) and
//     scripts/seat-bands-guard.ts + scripts/seat-packages-guard.ts pin the
//     migration's numbers to this table.
//
// `null` = CUSTOM. multi_location has no band: its seats are negotiated per
// tenant (subscriptions.custom_seat_limit, priced by a tenant-specific Stripe
// price — subscriptions.custom_stripe_price_id) and a multi_location tenant
// with no negotiated count is UNLIMITED for the gate (nobody is refused for
// a number nobody set). The band is a floor, not a ceiling: a tenant's
// EFFECTIVE cap is band + purchased extra seats (seat packages, below), so
// hitting the band is a DOOR — upgrade, downgrade, or buy seats — never a wall.
//
// WHAT A SEAT IS (the second half of the ruling) lives beside the count that
// enforces it: lib/kernel/tier-role-matrix.ts PRODUCER_SEAT_ROLES /
// LICENSED_SEAT_ROLES / SEAT_BY_PRODUCTION_ROLES / FREE_STAFF_ROLES and
// roleConsumesSeat. Short form: a seat is a LICENSED PRODUCER — agent, team
// lead, broker and broker owner (wave 80A, owner: "brokers and broker owners
// can be a producing seat."; a broker the tenant marks non-producing is free),
// the admin owner while they hold an agents record; staff never consume one.
export const TIER_SEAT_BANDS: Readonly<Record<CanonicalTierName, number | null>> = Object.freeze({
  solo_agent:     2,
  team:           10,
  brokerage:      30,
  multi_location: null,
})

/** PURE: the cheapest tier whose band fits this many producer seats, walking
 *  CANONICAL_TIERS in order. 0/NaN/negative reads as one seat (the person
 *  asking). A count above every capped band lands on the custom tier
 *  (multi_location) — the only plan that seats it — which the conversion
 *  path already hands to a person (conversionHumanReasons: enterprise_size). */
export function tierForSeatCount(seats: number | null | undefined): CanonicalTierName {
  const n = typeof seats === "number" && Number.isFinite(seats) && seats > 0 ? Math.round(seats) : 1
  for (const tier of CANONICAL_TIERS) {
    const band = TIER_SEAT_BANDS[tier]
    if (band === null || n <= band) return tier
  }
  // Reached only if every band is capped: the largest tier still answers.
  return CANONICAL_TIERS[CANONICAL_TIERS.length - 1]
}

/** PURE: the first seat count that NO capped band fits — the seat at which a
 *  prospect is an enterprise conversation (custom pricing, a person). Derived
 *  so it moves with the bands instead of drifting from them. */
export function seatCountAboveEveryBand(): number {
  let top = 0
  for (const tier of CANONICAL_TIERS) {
    const band = TIER_SEAT_BANDS[tier]
    if (band !== null && band > top) top = band
  }
  return top + 1
}

// ── CUSTOM-PRICED TIERS (wave 87C, owner: "multi location tier is custom
// pricing for seats") ─────────────────────────────────────────────────────────
// A tier whose seat band is null (TIER_SEAT_BANDS above) is CUSTOM-PRICED: a
// person quotes it. Derived from the band table — never a second list — so the
// public price display, the self-serve checkouts and the sales door all agree.
// Whatever subscription_tiers.monthly_price_cents holds for such a tier is a
// catalogue placeholder the owner may keep for internal reference; it is never
// shown as a list price and never charged through a self-serve checkout.

/** PURE: is this tier quoted by a person rather than sold at a list price? */
export function isCustomPricedTier(tierName: string | null | undefined): boolean {
  const t = (tierName ?? "").trim()
  return (CANONICAL_TIERS as readonly string[]).includes(t) && TIER_SEAT_BANDS[t as CanonicalTierName] === null
}

/** PURE: the door a custom-priced tier's call to action opens — the
 *  sales-assisted entrance (/get-started with the tier preselected routes to a
 *  person through lib/platform/subscriber-door.ts planSubscriberEntrance). */
export function customPricingDoorPath(tierName: string): string {
  return `/get-started?tier=${encodeURIComponent(tierName)}`
}

/** PURE: why a self-serve checkout must refuse this tier, or null when it may
 *  proceed. Every checkout creator asks this BEFORE any Stripe call. */
export function customPricingCheckoutRefusal(tierName: string | null | undefined): string | null {
  if (!isCustomPricedTier(tierName)) return null
  return `The ${String(tierName).replace(/_/g, " ")} plan is custom-priced — a person quotes it, so self-serve checkout is closed for it. Request a quote at ${customPricingDoorPath(String(tierName))}.`
}

// ── PRICE NOT CONFIGURED (wave 140J) ─────────────────────────────────────────
//
// Owner (wave 139 ECONOMICS, restated wave 140): "Stripe tier PRICING IS NOT
// SET YET — nothing may hard-code a tier price; unknown price stays explicitly
// unknown, never fabricated." This is the ONE typed state every money move
// resolves an unset price to. A price is CONFIGURED only when an administered
// row holds it (subscription_tiers.*_price_cents, subscription_tiers.features.
// limits.overage_*_cents, brokerage_settings.settings.vendor_tier_pricing); a
// code literal is never a price. A caller that meets this state REFUSES the
// money move with `tenantMessage` (never a guess, never a $0 charge), and
// raises the platform incident through lib/billing/price-not-configured.ts
// raisePriceNotConfiguredIncident so the owner learns which price is missing.
export const PRICE_NOT_CONFIGURED = "price_not_configured" as const

export interface PriceNotConfiguredRefusal {
  code: typeof PRICE_NOT_CONFIGURED
  /** The money surface that refused (stable, for the incident dedupe): e.g. "phone_number_overage". */
  surface: string
  /** What price is missing, for staff: e.g. "team tier overage_number_cents". */
  what: string
  /** The sentence the TENANT / vendor sees. Says what did not happen and that staff know. */
  tenantMessage: string
}

/** PURE: is this value an administered price in integer cents? `null`/`undefined`/
 *  NaN/negative/non-integer are NOT configured. Zero counts only when the caller
 *  says an explicit zero is a decision (a vendor-tier override of $0 is "free",
 *  a plan's recurring price of 0 is an unset catalogue row). */
export function isConfiguredPriceCents(v: unknown, opts: { allowZero?: boolean } = {}): v is number {
  if (typeof v !== "number" || !Number.isFinite(v) || !Number.isInteger(v)) return false
  return opts.allowZero ? v >= 0 : v > 0
}

/** PURE: the refusal for one unset price. `whatIsBlocked` completes the tenant
 *  sentence ("this number was not added", "no checkout was started"). */
export function priceNotConfiguredRefusal(input: { surface: string; what: string; whatIsBlocked: string }): PriceNotConfiguredRefusal {
  return {
    code: PRICE_NOT_CONFIGURED,
    surface: input.surface,
    what: input.what,
    tenantMessage: `The price for this has not been published yet, so ${input.whatIsBlocked} and nothing was charged. Platform support has been notified — contact us and we will finish this with you.`,
  }
}

// ── SEAT PACKAGES (wave 79A) ─────────────────────────────────────────────────
//
// A seat package is a Stripe add-on: ONE licensed price per tier
// (subscription_tiers.stripe_seat_price_id) sold by QUANTITY on a second
// subscription item, `seat_package_size` seats per unit at
// `seat_package_price_cents` per unit per month. Stripe is the catalogue
// source — the superadmin "sync from Stripe" action writes these columns from
// the live prices, and the webhook / reconcile write the tenant's purchased
// quantity onto subscriptions.seat_packages / extra_seats. A tier whose seat
// price is NOT linked cannot sell packages: the door then offers the tier
// change only and says why (fail closed — never a "buy" button that charges
// nothing, CLAUDE.md §4).
export interface SeatPackageFacts {
  /** Seats per package unit (≥ 1). */
  size: number
  /** Monthly price per package unit, integer cents; null = not priced yet. */
  priceCents: number | null
  /** The Stripe licensed price the package is sold on; null = not linked. */
  stripePriceId: string | null
}

/** Tier → seat-package facts read from the catalogue. Absent / null = the
 *  tier sells no packages (multi_location: custom pricing, a person). */
export type SeatPackageCatalog = Partial<Record<CanonicalTierName, SeatPackageFacts | null>>

/** PURE: may this tier sell seat packages right now? Requires a size, a
 *  price and a Stripe price — a package with any of the three missing is not
 *  sellable, and the door must not offer it. */
export function seatPackageSellable(facts: SeatPackageFacts | null | undefined): facts is SeatPackageFacts & { priceCents: number; stripePriceId: string } {
  return !!facts && Number.isInteger(facts.size) && facts.size >= 1
    && typeof facts.priceCents === "number" && Number.isInteger(facts.priceCents) && facts.priceCents > 0
    && typeof facts.stripePriceId === "string" && facts.stripePriceId.trim().length > 0
}

/** PURE: how many package units cover `seatsOver` more seats. */
export function seatPackagesNeeded(seatsOver: number, packageSize: number): number {
  if (!(seatsOver > 0) || !(packageSize >= 1)) return 0
  return Math.ceil(seatsOver / packageSize)
}

export interface PlanTierInput {
  tierName: string
  displayName: string
  description?: string | null
  monthlyPriceCents: number
  annualPriceCents?: number | null
  setupFeeCents?: number | null
  marketingBullets?: string[] | null
  isFeatured?: boolean
  isActive?: boolean
  maxAgents?: number | null
  stripePriceId?: string | null
  /** Seat package (wave 79A): seats per unit, cents per unit, the Stripe licensed price. */
  seatPackageSize?: number | null
  seatPackagePriceCents?: number | null
  stripeSeatPriceId?: string | null
}

export interface NormalizedPlanTier {
  tierName: string
  displayName: string
  description: string | null
  monthlyPriceCents: number
  annualPriceCents: number
  setupFeeCents: number
  marketingBullets: string[]
  isFeatured: boolean
  isActive: boolean
  maxAgents: number | null
  stripePriceId: string | null
  seatPackageSize: number | null
  seatPackagePriceCents: number | null
  stripeSeatPriceId: string | null
}

export type ValidationResult =
  | { ok: true; value: NormalizedPlanTier }
  | { ok: false; error: string }

// ── STRIPE DRIFT COMPARE (pure) ──────────────────────────────────────────────
// ONE comparison for "does this catalog tier still match its live Stripe
// price?" — used by the weekly stripe-drift cron. Mirrors the interval logic
// syncPlanTierFromStripeAction uses when it PULLS a price (interval 'year' →
// annual_price_cents, else monthly_price_cents), so cron and manual sync can
// never disagree about what "matches" means.

export interface StripePriceFacts {
  unitAmount: number | null
  interval: "month" | "year" | string | null
  active: boolean
}

export interface PlanDriftFinding {
  drifted: boolean
  reason: "price_inactive" | "amount_mismatch" | null
  /** Which DB column the Stripe price maps onto (by its interval). */
  field: "monthly_price_cents" | "annual_price_cents"
  dbCents: number
  stripeCents: number | null
}

export function comparePlanPriceToStripe(
  tier: { monthly_price_cents: number | null; annual_price_cents: number | null },
  price: StripePriceFacts,
): PlanDriftFinding {
  const field = price.interval === "year" ? "annual_price_cents" : "monthly_price_cents"
  const dbCents = Number(tier[field] ?? 0)
  const stripeCents = price.unitAmount == null ? null : Number(price.unitAmount)
  if (!price.active) return { drifted: true, reason: "price_inactive", field, dbCents, stripeCents }
  if (stripeCents !== dbCents) return { drifted: true, reason: "amount_mismatch", field, dbCents, stripeCents }
  return { drifted: false, reason: null, field, dbCents, stripeCents }
}

// ── OVERAGE TERMS (pure) — ONE mechanism for every billed metric ─────────────
// The m479 overage terms (plan_limits.overage_allowed + overage_rate_cents_per_1k)
// are PLATFORM-CONFIGURABLE the same way tier pricing is — this is the ONE
// validator the superadmin upsert action goes through, so malformed terms can
// never be saved: non-canonical tier, negative / non-integer rate, and any
// metric OUTSIDE OVERAGE_BILLED_METRICS is REFUSED outright. Rate is integer
// CENTS per 1K units (the same integer-cents discipline as monthly_price_cents):
// tokens for AI, minutes for video.
//
// WAVE 87C (owner verbatim 2026-09-28: "make video overage rate and option that
// the platform could charge on stripe billing subscriptions"). m479 kept the
// terms AI-only by construction; m666 (APPLIED LIVE, wave 86) then enabled
// video_minutes overage at 50000 ¢ per 1K minutes on the capped tiers WITHOUT
// widening this validator — so the video rate lived in a migration and no
// surface could change it. The metric vocabulary is now OVERAGE_BILLED_METRICS
// (the same list the period-close writethrough bills, and exactly the values
// ai_overage_invoices_metric_check admits), so AI and video are administered
// through one validator, one action and one card. The function keeps its
// historical name (validateAIOverageTermsInput) because renaming it would move
// every proof anchored on it without changing what it does.

export interface AIOverageTermsInput {
  planTier: string
  overageAllowed: boolean
  /** Integer CENTS per 1,000 units of the metric (m479 column contract). */
  overageRateCentsPer1k: number
  /** Optional (default ai_tokens_monthly); anything outside OVERAGE_BILLED_METRICS is refused. */
  metric?: string
}

export interface NormalizedAIOverageTerms {
  planTier: (typeof CANONICAL_TIERS)[number]
  metric: OverageBilledMetric
  overageAllowed: boolean
  overageRateCentsPer1k: number
}

export type AIOverageTermsValidation =
  | { ok: true; value: NormalizedAIOverageTerms }
  | { ok: false; error: string }

/** PURE: validate + normalize per-tier overage terms for one billed metric. */
export function validateAIOverageTermsInput(input: AIOverageTermsInput): AIOverageTermsValidation {
  // Metric: overage exists ONLY for the billed metrics. Any other spelling is a
  // refusal — not a normalization — so no unbilled metric can be switched on.
  const metric = (input.metric ?? AI_OVERAGE_METRIC).trim()
  if (!isOverageBilledMetric(metric)) {
    return { ok: false, error: `overage terms exist only for ${OVERAGE_BILLED_METRICS.map((m) => `'${m}'`).join(" and ")} — no other metric may be overage-enabled` }
  }

  const planTier = (input.planTier ?? "").trim()
  if (!(CANONICAL_TIERS as readonly string[]).includes(planTier)) {
    return { ok: false, error: `plan_tier must be one of: ${CANONICAL_TIERS.join(", ")}` }
  }

  if (typeof input.overageAllowed !== "boolean") {
    return { ok: false, error: "overage_allowed must be a boolean" }
  }

  // Rate: integer cents, never negative, never silently rounded — money terms
  // are refused when malformed, not repaired.
  const rate = input.overageRateCentsPer1k
  if (typeof rate !== "number" || !Number.isFinite(rate) || !Number.isInteger(rate)) {
    return { ok: false, error: `overage_rate_cents_per_1k must be an integer (cents per 1K ${OVERAGE_METRIC_UNIT[metric].plural})` }
  }
  if (rate < 0) {
    return { ok: false, error: "overage_rate_cents_per_1k must be >= 0" }
  }
  // Enabled terms need a real rate: allowed with a 0 rate would SERVE overage
  // that bills nothing (the writethrough skips zero_amount) — free unlimited
  // usage by accident. Turning overage on is agreeing to a price.
  if (input.overageAllowed && rate === 0) {
    return { ok: false, error: `overage_allowed requires a rate > 0 — enabling overage with a 0 rate would serve unlimited ${OVERAGE_METRIC_UNIT[metric].label} unbilled` }
  }

  return {
    ok: true,
    value: {
      planTier: planTier as (typeof CANONICAL_TIERS)[number],
      metric,
      overageAllowed: input.overageAllowed,
      overageRateCentsPer1k: rate,
    },
  }
}

const nonNeg = (n: unknown): number => {
  const v = typeof n === "number" ? n : Number(n ?? 0)
  return Number.isFinite(v) && v >= 0 ? Math.round(v) : NaN
}

/** PURE: validate + normalize a tier catalog entry. */
export function validatePlanTierInput(input: PlanTierInput): ValidationResult {
  const tierName = (input.tierName ?? "").trim()
  if (!tierName) return { ok: false, error: "tier_name is required" }
  // tier_name is the canonical plan key — keep it to the 4 tiers so plan_tier /
  // cap-enforcement / routing stay coherent.
  if (!(CANONICAL_TIERS as readonly string[]).includes(tierName)) {
    return { ok: false, error: `tier_name must be one of: ${CANONICAL_TIERS.join(", ")}` }
  }
  const displayName = (input.displayName ?? "").trim()
  if (!displayName) return { ok: false, error: "display_name is required" }

  const monthly = nonNeg(input.monthlyPriceCents)
  if (Number.isNaN(monthly)) return { ok: false, error: "monthly_price_cents must be a non-negative integer" }
  const annual = input.annualPriceCents == null ? monthly * 12 : nonNeg(input.annualPriceCents)
  if (Number.isNaN(annual)) return { ok: false, error: "annual_price_cents must be a non-negative integer" }
  const setup = input.setupFeeCents == null ? 0 : nonNeg(input.setupFeeCents)
  if (Number.isNaN(setup)) return { ok: false, error: "setup_fee_cents must be a non-negative integer" }

  const bullets = Array.isArray(input.marketingBullets)
    ? input.marketingBullets.map((b) => String(b).trim()).filter(Boolean).slice(0, 12)
    : []

  const maxAgents = input.maxAgents == null ? null : (Number.isFinite(Number(input.maxAgents)) && Number(input.maxAgents) >= 0 ? Math.round(Number(input.maxAgents)) : null)

  // Seat package: size ≥ 1 when given; price non-negative integer cents when
  // given. Malformed money is REFUSED, not repaired (same discipline as the
  // overage rate). A 0-cent price is stored as null — "not priced", never
  // "free seats" (a free package would sell producers unbilled).
  const seatPackageSize = input.seatPackageSize == null ? null : Number(input.seatPackageSize)
  if (seatPackageSize !== null && (!Number.isInteger(seatPackageSize) || seatPackageSize < 1)) {
    return { ok: false, error: "seat_package_size must be an integer >= 1 (seats per package)" }
  }
  const seatPrice = input.seatPackagePriceCents == null ? null : nonNeg(input.seatPackagePriceCents)
  if (seatPrice !== null && Number.isNaN(seatPrice)) return { ok: false, error: "seat_package_price_cents must be a non-negative integer" }

  return {
    ok: true,
    value: {
      tierName,
      displayName,
      description: (input.description ?? "").trim() || null,
      monthlyPriceCents: monthly,
      annualPriceCents: annual,
      setupFeeCents: setup,
      marketingBullets: bullets,
      isFeatured: !!input.isFeatured,
      isActive: input.isActive !== false,
      maxAgents,
      stripePriceId: (input.stripePriceId ?? "").trim() || null,
      seatPackageSize,
      seatPackagePriceCents: seatPrice === null || seatPrice === 0 ? null : seatPrice,
      stripeSeatPriceId: (input.stripeSeatPriceId ?? "").trim() || null,
    },
  }
}

// ── ONE BILLING VOCABULARY (wave 159 round QZ, lane FQ7) ────────────────────────────────────────────────────────────────
//
// The review: three billing surfaces (the tenant's /settings/billing, Business administration's Billing & Tiering, the platform's
// Subscriptions console and tenant directory) named the same facts differently — "Custom pricing" on one, "No price on record" on
// another for the same tenant; "Active" on the directory's detail and "Paying" on its list; "Trial", "In trial" and "On trial";
// "No invoices found for this period." beside "No invoices yet — your first one is issued when your plan renews". Scorers and
// people cannot match writers across two spellings (CLAUDE.md §6). These are the ONE set of words; each surface imports them.
// Pure and client-safe (no imports beyond this module), like the rest of this file.

/** What a subscription's stored status reads as, everywhere (subscriptions.status is CHECK-constrained to these five). */
export const SUBSCRIPTION_STATUS_WORDS: Readonly<Record<"active" | "trialing" | "past_due" | "paused" | "cancelled" | "none", string>> = Object.freeze({
  active: "Active",
  trialing: "On trial",
  past_due: "Payment past due",
  paused: "Paused",
  cancelled: "Cancelled",
  none: "No subscription",
})

/** PURE — the words for one stored status. No status (no subscription row) is "No subscription"; a spelling outside the
 *  CHECK is never dressed as one of the five. */
export function subscriptionStatusWords(status: string | null | undefined): string {
  const s = String(status ?? "").trim().toLowerCase()
  if (!s || s === "none") return SUBSCRIPTION_STATUS_WORDS.none
  if (s === "canceled") return SUBSCRIPTION_STATUS_WORDS.cancelled
  return (SUBSCRIPTION_STATUS_WORDS as Record<string, string>)[s] ?? "Status not recognized"
}

/** The words for a plan with no administered monthly price — the same sentence on the tenant's page and the platform's. */
export const NO_PRICE_ON_RECORD = "No price on record" as const

/** PURE — whole dollars when the amount is whole, cents otherwise ("$1,200", "$49.50"). Integer cents in, never floats out. */
export function formatPlanCents(cents: number): string {
  const whole = cents % 100 === 0
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })}`
}

/**
 * PURE — THE ONE RULE for "what does this subscription cost a month, ON RECORD": the subscription's own catalogue row
 * (subscriptions.tier_id), else the catalogue row of the plan the brokerage is on (brokerages.plan_tier); null when that row
 * holds no administered price (isConfiguredPriceCents — 0 is an unset catalogue row, never "free"). The tenant's billing reader
 * (app/actions/billing.ts getBillingAdminAction) and the platform console (lib/platform/subscription-oversight.ts) both ask this,
 * so a tenant can never read a price the platform says is missing, or the reverse.
 */
export function monthlyPriceOnRecord(
  tiers: ReadonlyArray<{ id?: string | null; tier_name?: string | null; monthly_price_cents?: number | string | null }>,
  pick: { tierId?: string | null; planTier?: string | null },
): number | null {
  const byId = pick.tierId ? tiers.find((t) => t.id === pick.tierId) : undefined
  const row = byId ?? (pick.planTier ? tiers.find((t) => t.tier_name === pick.planTier) : undefined)
  const cents = row?.monthly_price_cents == null ? null : Number(row.monthly_price_cents)
  return isConfiguredPriceCents(cents) ? cents : null
}

/**
 * PURE — the monthly price in words. No price on record is SAID, never printed as $0. `customPriced` (a tier a person quotes,
 * isCustomPricedTier) shows no catalogue figure to the tenant — the catalogue amount for such a tier is a placeholder (wave 87C)
 * — but it still says "No price on record" when none is set, exactly when the platform says it: "Custom pricing" no longer tells
 * an owner a negotiated price exists when the records hold none.
 */
export function planPriceWords(monthlyCents: number | null | undefined, opts: { customPriced?: boolean } = {}): string {
  if (!isConfiguredPriceCents(monthlyCents)) return NO_PRICE_ON_RECORD
  return opts.customPriced ? "Custom pricing" : `${formatPlanCents(monthlyCents)}/month`
}

/**
 * PURE — the invoice list's empty state: why there are none and when the first one comes (the next step, never just "none").
 * `renewsOn` is the plan's renewal (or trial end) date as the billing reader reports it; `planChosen` false = no plan yet.
 */
export function noInvoicesYetWords(input: { renewsOn?: string | null; status?: string | null; planChosen?: boolean }): string {
  if (input.planChosen === false) return "No invoices yet — your first one is issued when you choose a plan."
  const when = input.renewsOn && !Number.isNaN(Date.parse(input.renewsOn))
    ? ` on ${new Date(input.renewsOn).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`
    : ""
  return input.status === "trialing"
    ? `No invoices yet — your first one is issued when your trial ends${when}.`
    : `No invoices yet — your first one is issued when your plan renews${when}.`
}
