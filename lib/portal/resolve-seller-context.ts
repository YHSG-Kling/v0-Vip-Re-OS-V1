// lib/portal/resolve-seller-context.ts
// Resolves seller-specific context for portal views.
// Uses kernel functions for portal view determination.

import type { SupabaseClient } from "@supabase/supabase-js"

// The presentation half moved to a kernel-free leaf so CLIENT components can import a
// status colour map without dragging server-only code into the browser bundle. It is
// re-exported here so every existing server-side caller keeps its single import site —
// nothing was removed, only relocated.
export * from "./seller-context-presentation"
// `export *` re-exports for callers but creates no local bindings, so the resolvers
// below still need these by name.
import { computeDaysOnMarketForListing } from "@/lib/listings/compute-dom"
import { isInEscrow } from "@/lib/transactions/transaction-status"
import { DEAL_CONTINGENCY_COLUMNS, underContractLabel } from "@/lib/transactions/contingency-deadlines"
import type {
  SellerContext, ListingData, ListingMetrics, OfferData, ShowingFeedback,
} from "./seller-context-presentation"

// ─── SELLER CONTEXT TYPES ─────────────────────────────────────────────────────

// ─── SELLER CONTEXT RESOLUTION ────────────────────────────────────────────────

/**
 * THE seller's listing read: the active or most recent listing for this seller. The `dom` column does NOT exist in the live
 * schema — `go_live_date` is selected and DOM computed via the canonical helper. `error` carries a refused read (§3: supabase-js
 * RESOLVES refusals), so a caller that prints the listing's STAGE can tell "no listing yet" from "could not be read" — the
 * portal vendors page (wave 159 QZ, lane FL) titles itself by this row's status and refuses to name a stage it did not read.
 */
export async function readSellerListing(
  supabase: SupabaseClient,
  contactId: string,
): Promise<{ listing: ListingData | null; error: string | null }> {
  const { data: listings, error } = await supabase
    .from("listings")
    .select("id, seller_contact_id, address, city, state, list_price, status, listing_status:status, listing_date, go_live_date, mls_live_date_actual, go_live_confirmed_at, go_live_confirmed_source, mls_live_date_basis, mls_live_timezone, bedrooms, bathrooms, square_feet:sqft, description:public_remarks, primary_photo_url")
    .eq("seller_contact_id", contactId)
    .order("listing_date", { ascending: false })
    .limit(1)
  if (error) return { listing: null, error: error.message }
  const rawListing = listings?.[0] ?? null
  return { listing: rawListing ? { ...rawListing, dom: computeDaysOnMarketForListing(rawListing).days } : null, error: null }
}

/**
 * Resolves the full seller context for a contact.
 * Returns listing, metrics, and transaction info for seller portal views.
 */
export async function resolveSellerContext(
  supabase: SupabaseClient,
  contactId: string
): Promise<SellerContext> {
  // Get contact basic info
  const { data: contact } = await supabase
    .from("contacts")
    .select("id, first_name, last_name, agent_id")
    .eq("id", contactId)
    .single()

  const contactName = contact?.first_name || "there"

  const { listing } = await readSellerListing(supabase, contactId)

  // Get listing metrics if listing exists
  // A refused read is SAID (metricsUnavailable), never folded into "no row" — the status card prints "Unavailable" for one and
  // "Not measured" for the other, and neither as 0 (wave 159 round QZ, lane FQ3; portal-facts.ts sellerListingActivity).
  let metrics: ListingMetrics | null = null
  let metricsUnavailable = false
  if (listing) {
    const { data: metricsData, error: metricsError } = await supabase
      .from("listing_metrics")
      .select("id, listing_id, total_views:views, showing_count:showings, inquiry_count:inquiries, favorite_count:saves")
      .eq("listing_id", listing.id)
      .maybeSingle()

    metricsUnavailable = !!metricsError
    metrics = metricsError ? null : (metricsData ?? null)
  }

  // The seller's OWN deal on this listing — through the kernel's deal gate (WAVE 159 · ROUND QZ · LANE XB). This read used the
  // seller's session, and public.transactions has no contact policy, so for the seller themselves it came back successfully
  // EMPTY (lib/kernel/portal.ts portalLayoutClient says the same of every portal deal read): no transactionId, so no milestones,
  // and the stage was the listing row's own status even with an accepted offer in escrow. portalDealClient gates
  // (requireContactAccess) and pins the read to THIS contact's deals (clientTransactionFilter — the writer,
  // lib/transactions/offer-bridge.ts, stamps the listing's seller as seller_contact_id) and to the gate's tenant. A refused gate
  // or read is SAID (dealUnavailable) and the stage stays the listing's own. Dynamic import: lib/kernel/portal reaches server-only
  // modules, and this module's pure readers are loaded on their own (seller-context-presentation.ts header).
  let transactionId: string | null = null
  let dealStatus: string | null = null
  let dealUnavailable = false
  let contractStageLabel: string | null = null
  if (listing) {
    let rows: Array<{ id: string; status: string | null } & Record<string, unknown>> = []
    try {
      const { portalDealClient, clientTransactionFilter, scopeToDealTenant } = await import("@/lib/kernel/portal")
      const { client: dealDb, brokerageId: dealTenant } = await portalDealClient(supabase, contactId)
      const { data: transactions, error: dealError } = await scopeToDealTenant(
        dealDb
          .from("transactions")
          .select(`id, status, ${DEAL_CONTINGENCY_COLUMNS}`)
          .eq("listing_id", listing.id)
          .or(clientTransactionFilter(contactId))
          .not("status", "in", "(cancelled)")
          .order("created_at", { ascending: false })
          .limit(5),
        dealTenant,
      )
      if (dealError) {
        console.error("[resolveSellerContext] the seller's deal read was refused:", dealError.message)
        dealUnavailable = true
      } else rows = (transactions ?? []) as unknown as typeof rows
    } catch (e) {
      // Fail closed: a gate or read that could not run is "unknown", said on the page — never "no offer yet".
      console.error("[resolveSellerContext] the seller's deal read could not run:", (e as Error)?.message ?? e)
      dealUnavailable = true
    }
    // The deal in escrow leads (a newer lost deal must not hide an accepted offer); else the newest.
    const deal = rows.find((t) => isInEscrow(t.status)) ?? rows[0] ?? null
    transactionId = deal?.id ?? null
    dealStatus = deal?.status ?? null
    // THE ONE LABEL RULE (wave 159 round QZ, lane YI — lib/transactions/contingency-deadlines.ts underContractLabel): the words for
    // a home under contract, from the seller's own deal in escrow — "Active Under Contract", "Pending" or "Under Contract" (no
    // deal, a refused read, or a deal that records nothing). Only the LABEL leaves this server module; no deal term does.
    contractStageLabel = underContractLabel(deal && isInEscrow(deal.status) ? deal : null)
  }

  return {
    contactId,
    contactName,
    listing,
    metrics,
    metricsUnavailable,
    transactionId,
    dealStatus,
    dealUnavailable,
    contractStageLabel,
    agentId: contact?.agent_id ?? null,
  }
}

/**
 * Calculates days on market from listings.go_live_date.
 *
 * Delegates to the canonical `lib/listings/compute-dom.ts`. Parameter
 * name preserved as `listingDate` for caller back-compat — but the value
 * MUST be `go_live_date`, NOT the listing agreement signature date.
 */
/**
 * Calculates showing activity stats for a listing.
 * Uses scheduled_at column (not showing_date) and presentation_rating/cleanliness_rating for avg.
 */
export async function getShowingStats(
  supabase: SupabaseClient,
  listingId: string
): Promise<{ thisWeek: number; total: number; avgRating: number | null; unavailable: boolean; ratingUnavailable: boolean }> {
  const now = new Date()
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)

  // Get all showings for this listing - use scheduled_at column
  const { data: showings, error: showingsError } = await supabase
    .from("showings")
    .select("id, scheduled_at")
    .eq("listing_id", listingId)

  // A REFUSED read is not "0 showings" (wave 159 QZ, FP2 residual): the counts are unknown, and the caller says so.
  if (showingsError) return { thisWeek: 0, total: 0, avgRating: null, unavailable: true, ratingUnavailable: true }

  const total = showings?.length ?? 0
  const thisWeek = showings?.filter(
    (s) => new Date(s.scheduled_at) >= weekAgo
  ).length ?? 0

  // Get average feedback rating from presentation_rating and cleanliness_rating
  const showingIds = showings?.map((s) => s.id) ?? []
  let avgRating: number | null = null
  let ratingUnavailable = false

  if (showingIds.length > 0) {
    const { data: feedback, error: feedbackError } = await supabase
      .from("showing_feedback")
      .select("presentation_rating, cleanliness_rating")
      .in("showing_id", showingIds)
      .not("presentation_rating", "is", null)

    // The counts above are real; only the rating is unknown — never "no rating yet".
    if (feedbackError) ratingUnavailable = true
    else if (feedback && feedback.length > 0) {
      const sum = feedback.reduce((acc, f) => {
        const avg = ((f.presentation_rating ?? 0) + (f.cleanliness_rating ?? 0)) / 2
        return acc + avg
      }, 0)
      avgRating = sum / feedback.length
    }
  }

  return { thisWeek, total, avgRating, unavailable: false, ratingUnavailable }
}

/** THE FREE TEXT A SELLER IS NOT SHOWN (wave 160 F6): a visitor's own words and the notes about them are unreviewed and can
 *  carry a buyer's private circumstances or protected-class remarks. Ratings and the fixed-vocabulary verdicts still travel. */
const WITHHELD_FEEDBACK_TEXT = { buyer_favorite_features: null, specific_concerns: null, additional_notes: null, ai_summary: null } as const

/**
 * Gets recent showing feedback for a listing, and whether either read was REFUSED (`error`) — never an empty list for a refusal.
 * Uses scheduled_at column and Supabase showing_feedback columns.
 */
export async function readRecentFeedback(
  supabase: SupabaseClient,
  listingId: string,
  limit: number = 3
): Promise<{ feedback: ShowingFeedback[]; error: string | null }> {
  // First get showings for this listing - use scheduled_at column
  const { data: showings, error: showingsError } = await supabase
    .from("showings")
    .select("id, scheduled_at")
    .eq("listing_id", listingId)
    .order("scheduled_at", { ascending: false })

  if (showingsError) return { feedback: [], error: showingsError.message }
  if (!showings || showings.length === 0) return { feedback: [], error: null }

  const showingIds = showings.map((s) => s.id)

  // Get feedback for these showings - use Supabase columns
  const { data: feedback, error: feedbackError } = await supabase
    .from("showing_feedback")
    .select(`id, showing_id, created_at,
             presentation_rating, cleanliness_rating,
             price_opinion, meets_buyer_needs, offer_interest,
             overall_impression, buyer_interest_level,
             buyer_favorite_features, specific_concerns,
             additional_notes, ai_summary, sentiment_score`)
    .in("showing_id", showingIds)
    .order("created_at", { ascending: false })
    .limit(limit)

  if (feedbackError) return { feedback: [], error: feedbackError.message }
  if (!feedback) return { feedback: [], error: null }

  // Attach showing info to each feedback
  return {
    error: null,
    feedback: feedback.map((f) => {
      const showing = showings.find((s) => s.id === f.showing_id)
      return {
        ...f,
        ...WITHHELD_FEEDBACK_TEXT,
        showing: showing ? { scheduled_at: showing.scheduled_at } : undefined,
      }
    }),
  }
}

// TOMBSTONE (wave 159 QZ, FP2 residual): getRecentFeedback — the plain-list wrapper that folded a REFUSED feedback read into
// an empty list — is retired. Its last caller, the seller listing page (app/portal/[contactId]/listing/page.tsx), now reads
// through the survivor readRecentFeedback above (this file), which keeps the refusal apart so the card says "couldn't load"
// instead of "No feedback yet". Every feedback reader goes through readRecentFeedback.

/**
 * Gets offer summary for a listing.
 */
export async function getOfferSummary(
  supabase: SupabaseClient,
  listingId: string
): Promise<{
  total: number
  highest: number | null
  accepted: OfferData | null
  pending: number
  /** The offers read was REFUSED (wave 159 QZ, lane FP2 — review C): the zeros are not a count, and no surface may say "no offers". */
  unavailable?: boolean
}> {
  const { data: offers, error } = await supabase
    .from("offers")
    .select("id, listing_id, contact_id, offer_amount:offer_price, status, offer_date:submitted_at, expiration_date:response_deadline, buyer:contacts(id, first_name, last_name)")
    .eq("listing_id", listingId)
    .order("offer_price", { ascending: false })

  if (error) return { total: 0, highest: null, accepted: null, pending: 0, unavailable: true }
  if (!offers || offers.length === 0) {
    return { total: 0, highest: null, accepted: null, pending: 0 }
  }

  const total = offers.length
  const highest = offers[0]?.offer_amount ?? null
  const accepted = offers.find((o) => o.status === "accepted") as OfferData | undefined ?? null
  const pending = offers.filter((o) =>
    ["pending", "submitted", "under_review", "countered"].includes(o.status)
  ).length

  return { total, highest, accepted, pending }
}
