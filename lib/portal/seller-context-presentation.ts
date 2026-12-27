// lib/portal/seller-context-presentation.ts
//
// THE PRESENTATION HALF OF THE SELLER PORTAL — pure, and deliberately kernel-free.
//
// These types, status/sentiment maps and formatters are rendered by CLIENT components
// (ListingStatsCard, MarketPositionCard, SellerOfferCard, ShowingsFeedCard). They used to
// live in resolve-seller-context.ts alongside the async resolvers, which statically import
// @/lib/kernel/portal → notification-engine → event-reactor, and event-reactor carries
// `import "server-only"`. So importing a colour map dragged the whole kernel into the
// browser bundle and broke `next build` — a failure tsc cannot see, because TypeScript has
// no opinion about which half of a module graph is allowed in a client chunk.
//
// Nothing here may import the kernel, a Supabase client, or anything server-only. The
// async resolvers stay in resolve-seller-context.ts and re-export this module, so every
// existing server caller keeps its single import site and nothing is lost.
//
// Guarded by scripts/client-server-only-guard.ts.

// signal-mapping is a PURE leaf (no kernel, no Supabase, no server-only) — safe here.
import { isPositiveShowingInterest, isNegativeShowingInterest } from "@/lib/behavior-learning/signal-mapping"
// transaction-status is a PURE leaf (no imports at all) — the one in-escrow rule (wave 159 round QZ, lane XB).
import { isInEscrow } from "@/lib/transactions/transaction-status"

export interface ListingData {
  id: string
  seller_contact_id: string
  address: string | null
  /** Not a real listings column — kept optional for consumers that fall back
   *  to it. Always absent from hydrated rows; `address` is canonical. */
  property_address?: string | null
  city: string | null
  state: string | null
  list_price: number | null
  status: string | null
  listing_status: string | null
  listing_date: string | null
  go_live_date: string | null
  /** The MLS live-date evidence (lib/listings/compute-dom.ts MlsLiveDateColumns) — readSellerListing selects all five so a
   *  feed-verified listing can say "Live on the MLS" (wave 159 QZ, lane FP2 — review C). Optional: other hydrators omit them. */
  mls_live_date_actual?: string | null
  go_live_confirmed_at?: string | null
  go_live_confirmed_source?: string | null
  mls_live_date_basis?: string | null
  mls_live_timezone?: string | null
  /** Computed DOM (days on market) — computeDaysOnMarketForListing: from the verified MLS live date, else the planned
   *  go_live_date. Materialized here so consumers can read it directly
   *  without re-computing. NULL when neither date is set. */
  dom: number | null
  bedrooms: number | null
  bathrooms: number | null
  square_feet: number | null
  description: string | null
  primary_photo_url: string | null
}

export interface ListingMetrics {
  id: string
  listing_id: string
  total_views: number
  showing_count: number
  inquiry_count: number
  favorite_count: number
}

export interface ShowingFeedback {
  id: string
  showing_id: string
  created_at: string
  presentation_rating: number | null
  cleanliness_rating: number | null
  price_opinion: 'too_high' | 'priced_right' | 'good_value' | null
  meets_buyer_needs: 'yes' | 'partially' | 'no' | null
  offer_interest: 'very_likely' | 'possible' | 'unlikely' | 'no' | null
  // m568: the ONE showing-verdict vocabulary, shared with showings.buyer_interest_level
  overall_impression: 'love_it' | 'like_it' | 'maybe' | 'no' | null
  buyer_interest_level: 'hot' | 'warm' | 'cool' | 'cold' | null
  buyer_favorite_features: string | null
  specific_concerns: string | null
  additional_notes: string | null
  ai_summary: string | null
  sentiment_score: number | null
  showing?: {
    scheduled_at: string
    contact?: {
      first_name: string | null
    }
  }
}

export interface OfferData {
  id: string
  listing_id: string
  contact_id: string
  offer_amount: number | null
  status: string
  offer_date: string | null
  expiration_date: string | null
  buyer?: {
    id: string
    first_name: string | null
    last_name: string | null
  }
}

export interface SellerContext {
  contactId: string
  contactName: string
  listing: ListingData | null
  metrics: ListingMetrics | null
  /** True when the listing_metrics read was REFUSED — `metrics` is then null because nobody could read it, which is not
   *  "no rollup row" (wave 159 round QZ, lane FQ3: the status card printed 0 views either way). Absent = not refused. */
  metricsUnavailable?: boolean
  transactionId: string | null
  /** The status of the seller's OWN deal on this listing (transactions.status), read through the kernel's deal gate —
   *  null when there is no deal (wave 159 round QZ, lane XB). */
  dealStatus?: string | null
  /** True when that deal read was REFUSED: whether an offer was accepted is then unknown, and the page says so rather than
   *  presenting the listing's own status as the whole story. Absent = not refused. */
  dealUnavailable?: boolean
  /** The words for a stage under contract, by the one rule (lib/transactions/contingency-deadlines.ts underContractLabel), judged
   *  on the server from the seller's own deal (wave 159 round QZ, lane YI). Absent / null: the stage's own label. */
  contractStageLabel?: string | null
  agentId: string | null
}

// ─── LISTING STATUS HELPERS ───────────────────────────────────────────────────

/**
 * PURE (wave 159 round QZ, lane XB) — the stage the seller's portal shows, as a LISTING_STATUS_CONFIG key.
 *
 * `listings.status` moves only through the listing's own lifecycle machine (lib/kernel/lifecycle.ts → statusForStage). An
 * accepted offer that becomes a deal through the compliance gate (app/actions/buyer-offer/submit-to-compliance.ts →
 * lib/transactions/offer-bridge.ts createTransactionFromOffer) moves the TRANSACTION to under contract and leaves the listing
 * row "active" — the agent's listings board already derives its row from the deal for that reason (lane FQ4,
 * app/dashboard/listings/page.tsx dealsByListing). Helen's home read "Active · Your Home Is Live · told when an offer
 * arrives" while the lender and title portals showed the same house under contract with a title item open. So: a deal of the
 * seller's IN ESCROW (isInEscrow — under_contract, pending, clear_to_close) makes the stage "under_contract"; otherwise the
 * listing's own status; no listing at all is "pre_listing".
 */
export function sellerListingStage(listingStatus: string | null | undefined, dealStatus: string | null | undefined, hasListing = true): string {
  if (isInEscrow(dealStatus)) return "under_contract"
  if (!hasListing) return "pre_listing"
  return (listingStatus ?? "").trim() || "active"
}

/** PURE — the words for the seller's stage: a stage under contract (`under_contract`, or the listing's own `pending`) reads the
 *  one rule's label the server judged (contractStageLabel); every other stage its LISTING_STATUS_CONFIG label (wave 159 QZ, YI). */
export function sellerStageLabel(stage: string, contractStageLabel?: string | null): string {
  if ((stage === "under_contract" || stage === "pending") && contractStageLabel) return contractStageLabel
  return (LISTING_STATUS_CONFIG[stage] ?? LISTING_STATUS_CONFIG.active).label
}

export const LISTING_STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  active: { label: "Active", color: "bg-green-100 text-green-800" },
  pending: { label: "Under Contract", color: "bg-amber-100 text-amber-800" }, // wave 159 QZ, lane YD (OI-P10-1): the words when no deal's contingencies are read (fail closed); lane YI: sellerStageLabel prints the one rule's words (underContractLabel) when the server judged them
  under_contract: { label: "Under Contract", color: "bg-blue-100 text-blue-800" },
  coming_soon: { label: "Coming Soon", color: "bg-purple-100 text-purple-800" },
  sold: { label: "Sold", color: "bg-slate-100 text-slate-600" },
  closed: { label: "Closed", color: "bg-slate-100 text-slate-600" },
  withdrawn: { label: "Withdrawn", color: "bg-red-100 text-red-800" },
  expired: { label: "Expired", color: "bg-slate-100 text-slate-600" },
}

export const SENTIMENT_CONFIG: Record<string, { label: string; color: string }> = {
  positive: { label: "Positive", color: "bg-green-100 text-green-700" },
  neutral: { label: "Neutral", color: "bg-amber-100 text-amber-700" },
  negative: { label: "Needs Attention", color: "bg-red-100 text-red-700" },
}

export const OFFER_STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  pending: { label: "Pending", color: "bg-amber-100 text-amber-800" },
  submitted: { label: "Submitted", color: "bg-blue-100 text-blue-800" },
  under_review: { label: "Under Review", color: "bg-purple-100 text-purple-800" },
  countered: { label: "Countered", color: "bg-purple-100 text-purple-800" },
  accepted: { label: "Accepted", color: "bg-green-100 text-green-800" },
  rejected: { label: "Rejected", color: "bg-red-100 text-red-800" },
  expired: { label: "Expired", color: "bg-slate-100 text-slate-600" },
  withdrawn: { label: "Withdrawn", color: "bg-slate-100 text-slate-600" },
}

// ─── SENTIMENT DERIVATION HELPER ──────────────────────────────────────────────

/**
 * Derives overall sentiment from showing_feedback.overall_impression
 * Since there is no direct 'sentiment' column, we map overall_impression values.
 *
 * m568: the column speaks the ONE showing-verdict vocabulary
 * (love_it | like_it | maybe | no), so the split is owned by the ladder's two
 * set-helpers rather than a private spelling of the same ends here.
 */
export function deriveOverallSentiment(
  feedback: Pick<ShowingFeedback, 'overall_impression'>
): 'positive' | 'neutral' | 'negative' {
  if (isPositiveShowingInterest(feedback.overall_impression)) return 'positive'
  if (isNegativeShowingInterest(feedback.overall_impression)) return 'negative'
  return 'neutral'
}

// calculateDOM DELETED (Wave 159 round QZ, orphan doctrine §1.3 — the function already lives elsewhere). It was
// `computeDaysOnMarket(listingDate) ?? 0`, byte-for-byte the survivor lib/listings/compute-dom.ts:45
// `computeDaysOnMarketOrZero`. Its last caller, app/components/portal/ListingStatsCard.tsx, now reads
// app/components/features/portal/portal-facts.ts:116 `listingMarketLine` (over the same compute-dom.ts), which prints NO
// count when no live date is known instead of a fabricated 0.

// formatPrice DELETED (duplicates round 5, lane 59C) — byte-identical to
// lib/format/money.ts:148 `usdOrNAOnNullish()`. Survivor: lib/format/money.ts:148.
// Callers repointed to `import { usdOrNAOnNullish as formatPrice } from "@/lib/format/money"`.

