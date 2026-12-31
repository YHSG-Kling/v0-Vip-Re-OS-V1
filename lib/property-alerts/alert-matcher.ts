// Property alert scoring engine — exact spec weights
// Price+location must match for minimum qualifying score of 40

import { canonicalPropertyType } from "@/lib/constants"
// RENDER BOUNDARY (§6) — `reasons` is BUYER-FACING copy: it renders as the
// match chips on the client portal (app/portal/[contactId]/alerts/[alertId]/
// alert-match-list.tsx) and inside the alert email (lib/property-alerts/
// alert-notifier.ts). The criteria column names below stay internal.
import { priceImprovementLabel } from "@/lib/listings/price-improvement-label"

export interface AlertProperty {
  mls_number: string
  /** listings.id when the match is one of OUR OWN listings (the internal-board
   *  tier in idx-alert-search.ts). External IDX/RentCast matches have none.
   *  Stamped into property_alert_results.listing_id so the "ours" branch of
   *  the per-result actions (alert-actions.ts resultPropertyId) is reachable —
   *  before this, every in-house listing saved from an alert was filed as an
   *  external property. */
  listing_id?: string
  property_address: string
  city?: string
  state?: string
  zip?: string
  list_price?: number
  bedrooms?: number
  bathrooms?: number
  sqft?: number
  property_type?: string
  days_on_market?: number
  listing_url?: string
  primary_photo_url?: string
  is_price_reduction?: boolean
  previous_price?: number
  description?: string
  listed_at?: string
  /** WAVE 158 (158I, T41): the listing's status AS THE SOURCE REPORTED IT (RentCast `status`, the IDX feed's status). */
  listing_status?: string
  /** WAVE 158 (158I, T41): the source says the listing was taken off the market on this date (RentCast `removedDate`). */
  removed_at?: string
  /** WAVE 158 (158I, T41): how the row's currency is known — `own_board_active` = read from this brokerage's own board under
   *  its active lifecycle stages (idx-alert-search.ts), `source_status` = the provider's own status word. */
  current_basis?: "own_board_active" | "source_status"
}

// ── WAVE 158 (lane 158I, T41 — owner ruling 2026-12-03: property alerts are the campaign purpose `property_alert`, no counsel) ──
// A property alert goes ONLY on the buyer's own saved search AND a listing CONFIRMED current. "Confirmed" means a positive
// statement: our own board read under its active lifecycle stages, or the source's own status word naming an active listing with
// no removal date. A listing whose status is unknown is NOT confirmed — it is reported as unconfirmed, never mailed as current.
// OWNER RULING: "active under contract … means that there are contigecies that need to be cleared first" — not current for a buyer.
const CURRENT_STATUS = /^(active|coming soon|new|for sale|price change|back on market|available)$/i

/** PURE — is this alert match CONFIRMED to be a current listing? Returns the reason it is not, or null when it is. */
export function currentListingProblem(p: Pick<AlertProperty, "listing_status" | "removed_at" | "current_basis">): string | null {
  if (p.removed_at && String(p.removed_at).trim()) return `the source reports it removed from the market on ${String(p.removed_at).slice(0, 10)}`
  if (p.current_basis === "own_board_active") return null
  const status = String(p.listing_status ?? "").trim()
  if (!status) return "the source did not state the listing's status — not confirmed current"
  if (!CURRENT_STATUS.test(status)) return `the source reports it ${status} — not a current listing`
  return null
}

/** PURE — the T41 rule as a boolean: the SEND gate (alert-notifier.ts confirmStillCurrent) asks it of every home just before it
 *  goes; the alert engine's match-time filter reads currentListingProblem for the reason. */
export function confirmedCurrentListing(p: Pick<AlertProperty, "listing_status" | "removed_at" | "current_basis">): boolean {
  return currentListingProblem(p) === null
}

/** The lifecycle stages under which a listing on this brokerage's OWN board is a current listing — the one list the alert search
 *  (idx-alert-search.ts) reads the board under and the send gate (alert-notifier.ts) re-reads it under. */
export const OWN_BOARD_ACTIVE_STAGES: readonly string[] = ["MLS_ACTIVE", "COMING_SOON_ACTIVE"]

/**
 * property_alerts.listing_type — the CHECK vocabulary m657 declares
 * (supabase/migrations/m657-property-alerts-listing-type.sql: sale|rent,
 * default sale). ONE spelling for the code side (§6): the AI qualification
 * writer (lib/ai-isa/customer-context-tools.ts) and the sweep's source router
 * (lib/property-alerts/idx-alert-search.ts) both read it from here, and the
 * integrator's regenerated scripts/check-vocabularies.ts must list exactly
 * these two values under property_alerts.listing_type (sorted, as the
 * generator writes them) once m657 is applied.
 */
export const PROPERTY_ALERT_LISTING_TYPES = ["rent", "sale"] as const
type PropertyAlertListingType = (typeof PROPERTY_ALERT_LISTING_TYPES)[number]

/** A saved search's market. Anything not spelled 'rent' — including a row
 *  written before m657 — is a FOR-SALE search: the column defaults to 'sale'. */
export function alertListingType(criteria: Pick<AlertCriteria, "listing_type">): PropertyAlertListingType {
  return criteria.listing_type === "rent" ? "rent" : "sale"
}

export interface AlertCriteria {
  /** m657 — 'rent' means min/max_price are a MONTHLY budget and only the
   *  rental listing source is swept. Absent/'sale' = the for-sale market. */
  listing_type?: PropertyAlertListingType | string | null
  min_price?: number | null
  max_price?: number | null
  bedrooms_min?: number | null
  bathrooms_min?: number | null
  property_types?: string[]
  cities?: string[]
  zip_codes?: string[]
  min_sqft?: number | null
  max_sqft?: number | null
  year_built_min?: number | null
  must_have_features?: string[]
  keywords?: string | null
  max_days_on_market?: number | null
  new_listings_only?: boolean
  include_coming_soon?: boolean
  include_price_reductions?: boolean
  price_reduction_min_percent?: number | null
}

export interface MatchResult {
  score: number
  reasons: string[]
  qualifies: boolean
  priceMatched: boolean
  locationMatched: boolean
}

export function scorePropertyForAlert(
  property: AlertProperty,
  criteria: AlertCriteria
): MatchResult {
  let score = 0
  const reasons: string[] = []
  let priceMatched = false
  let locationMatched = false

  // ── Price match: 30pts exact, 15pts within 5% ─────────────────────────────
  if (property.list_price != null && (criteria.min_price != null || criteria.max_price != null)) {
    const inRange =
      (criteria.min_price == null || property.list_price >= criteria.min_price) &&
      (criteria.max_price == null || property.list_price <= criteria.max_price)
    if (inRange) {
      score += 30
      priceMatched = true
      reasons.push(`Price ${formatPrice(property.list_price)} fits budget`)
    } else {
      // within 5% of range boundary
      const buffer = (criteria.max_price ?? criteria.min_price!) * 0.05
      const nearRange =
        (criteria.max_price != null && property.list_price <= criteria.max_price + buffer) ||
        (criteria.min_price != null && property.list_price >= criteria.min_price - buffer)
      if (nearRange) {
        score += 15
        priceMatched = true
        reasons.push(`Price ${formatPrice(property.list_price)} close to budget`)
      }
    }
  } else if (!criteria.min_price && !criteria.max_price) {
    // no price filter — treat as matched
    priceMatched = true
  }

  // ── Beds: 10pts ───────────────────────────────────────────────────────────
  if (criteria.bedrooms_min != null && property.bedrooms != null) {
    if (property.bedrooms >= criteria.bedrooms_min) {
      score += 10
      reasons.push(`${property.bedrooms} beds meets minimum`)
    }
  } else if (!criteria.bedrooms_min) {
    score += 0 // not penalized
  }

  // ── Baths: 10pts ──────────────────────────────────────────────────────────
  if (criteria.bathrooms_min != null && property.bathrooms != null) {
    if (Number(property.bathrooms) >= Number(criteria.bathrooms_min)) {
      score += 10
      reasons.push(`${property.bathrooms} baths meets minimum`)
    }
  }

  // ── City match: 15pts / ZIP match: 10pts ──────────────────────────────────
  const hasCityFilter = criteria.cities && criteria.cities.length > 0
  const hasZipFilter  = criteria.zip_codes && criteria.zip_codes.length > 0

  if (hasCityFilter && property.city) {
    const cityMatch = criteria.cities!.some(
      c => c.toLowerCase() === property.city!.toLowerCase()
    )
    if (cityMatch) {
      score += 15
      locationMatched = true
      reasons.push(`Located in ${property.city}`)
    }
  }

  if (hasZipFilter && property.zip) {
    const zipMatch = criteria.zip_codes!.includes(property.zip)
    if (zipMatch) {
      score += 10
      locationMatched = true
      reasons.push(`ZIP ${property.zip} matches search area`)
    }
  }

  if (!hasCityFilter && !hasZipFilter) {
    locationMatched = true // no location filter — treat as matched
  }

  // ── Property type: 10pts ──────────────────────────────────────────────────
  if (criteria.property_types && criteria.property_types.length > 0 && property.property_type) {
    // Compare CANONICAL values on both sides. The previous `.toLowerCase()` on each side
    // looked defensive but only normalised case — saved criteria hold display strings
    // ("Single Family", "Multi-Family") while listings hold canonical values
    // ("single_family"), so the separator still differed. Condo/Townhouse/Land/Commercial
    // matched because they are single words; Single Family and Multi-Family — the two most
    // common residential types — silently scored zero on every listing. Normalising both
    // sides also keeps ALREADY-SAVED rows working without a data migration.
    const wanted = criteria.property_types.map(canonicalPropertyType).filter(Boolean)
    const actual = canonicalPropertyType(property.property_type)
    const typeMatch = actual !== null && wanted.includes(actual)
    if (typeMatch) {
      score += 10
      reasons.push(`${property.property_type} matches type preference`)
    }
  }

  // ── New listing bonus: 5pts ───────────────────────────────────────────────
  if (!property.is_price_reduction && (!property.days_on_market || property.days_on_market <= 3)) {
    score += 5
    reasons.push("New listing")
  }

  // ── Keywords in description: 10pts ────────────────────────────────────────
  if (criteria.keywords && property.description) {
    const kw = criteria.keywords.toLowerCase()
    if (property.description.toLowerCase().includes(kw)) {
      score += 10
      reasons.push(`Matches keyword "${criteria.keywords}"`)
    }
  }

  // ── DOM filter ────────────────────────────────────────────────────────────
  if (
    criteria.max_days_on_market != null &&
    property.days_on_market != null &&
    property.days_on_market > criteria.max_days_on_market
  ) {
    // Disqualify entirely
    return { score: 0, reasons: [], qualifies: false, priceMatched, locationMatched }
  }

  // Price reduction gate
  if (property.is_price_reduction && criteria.include_price_reductions === false) {
    return { score: 0, reasons: [], qualifies: false, priceMatched, locationMatched }
  }

  if (property.is_price_reduction && property.previous_price && property.list_price) {
    const pct = ((property.previous_price - property.list_price) / property.previous_price) * 100
    const minPct = criteria.price_reduction_min_percent ?? 2
    if (pct < minPct) {
      return { score: 0, reasons: [], qualifies: false, priceMatched, locationMatched }
    }
    reasons.push(`${priceImprovementLabel("badge")} ${pct.toFixed(1)}%`)
  }

  // Minimum qualifying: price AND location must match (score >= 40)
  const qualifies = score >= 40 && priceMatched && locationMatched

  return { score, reasons, qualifies, priceMatched, locationMatched }
}

function formatPrice(price: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(price)
}
