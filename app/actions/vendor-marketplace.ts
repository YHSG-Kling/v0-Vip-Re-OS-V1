"use server"

import { requireStaffCaller } from "@/lib/auth/require-caller"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
// (the bestEffort import left with the inline timeline insert it wrapped — the line goes through addTimelineEntry now)
import { createClient } from "@/lib/supabase/server"
import { KernelEvent } from "@/lib/kernel/events"
import { emitKernelEvent } from "@/lib/kernel/emit"
import { dispatchEmail } from "@/lib/providers/dispatch"
import { compareVendors, pickBestVendor } from "@/lib/vendors/rank"
import { readRoleGrants, selectVendorId } from "@/lib/auth/role-grants"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
// §6 / m561 — ONE vendor-trade vocabulary. Every bench read in this file used to
// filter with `category ILIKE '%serviceType%'` against a CLOSED CHECK'd
// vocabulary; benchCategoryFilter normalizes the caller's spelling to a member
// and REFUSES what it cannot place, so the query is an exact match or there is
// no query. See lib/kernel/vendor-categories.ts :: benchCategoryFilter.
import { benchCategoryFilter } from "@/lib/kernel/vendor-categories"

// ============================================
// VENDOR DIRECTORY & SEARCH
// ============================================

/**
 * ABSORBED (wave 16) from the retired /api/dashboard/data `vendors` branch: a
 * refused read reported as a FAILURE rather than as an empty result.
 *
 * Two reads here resolved without their `error` ever being looked at:
 *   · the identity read. A refusal made `brokerageId` undefined, which silently
 *     demoted the caller to the global-vendors-only branch — the brokerage's own
 *     bench simply vanished and the screen said the marketplace was thin.
 *   · the vendor_ratings read, whose refusal rendered every vendor as unrated.
 * The tenant itself was already session-derived; that part was sound.
 */
export async function searchVendors(filters: {
  serviceType?: string
  name?: string
  city?: string
  minRating?: number
  limit?: number
}) {
  const supabase = await createClient()

  // Get current user's brokerage
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")

  const { data: profile, error: profileError } = await supabase
    .from("users")
    .select("brokerage_id")
    .eq("id", user.id)
    .maybeSingle()

  if (profileError) throw new Error(`Could not resolve your brokerage: ${profileError.message}`)

  const brokerageId = profile?.brokerage_id

  // Build query - show brokerage vendors + global vendors (brokerage_id IS NULL)
  let query = supabase
    .from("vendors")
    .select(`
      id,
      name,
      email,
      phone,
      website,
      category,
      notes,
      brokerage_id,
      created_at
    `)

  // Filter: brokerage vendors OR global vendors
  if (brokerageId) {
    query = query.or(`brokerage_id.eq.${brokerageId},brokerage_id.is.null`)
  } else {
    query = query.is("brokerage_id", null)
  }

  // Apply filters
  //
  // §6 / m561 — WAS `.ilike("category", '%serviceType%')`. The picker that feeds
  // this offered "escrow" and "surveyor", neither of which was a member of the
  // then 39-value CHECK, so both returned an empty directory that read as "your
  // brokerage has no vendors". (`surveyor` became a member at m562 and now
  // matches exactly; `escrow` normalises to `title`.) And `%lender%`
  // over-matched, silently folding
  // every `refinance_lender` into a purchase-lender search. Normalize to a
  // member, then match it exactly; an unplaceable trade is REFUSED and says so
  // rather than rendering as an empty bench.
  if (filters.serviceType) {
    const filter = benchCategoryFilter(filters.serviceType)
    if (!filter.ok) throw new Error(filter.error)
    query = query.eq("category", filter.category)
  }

  if (filters.name) {
    query = query.ilike("name", `%${filters.name}%`)
  }

  // TOMBSTONE: the min-rating filter and the order ran on vendors.rating in SQL. Survivor: withReviewRatings
  // (lib/kernel/vendor-rating-governance.ts) — filtered, ordered and cut to the limit in memory.
  const { data: benchRows, error } = await query.order("name").limit(1000)

  if (error) throw error
  const { withReviewRatings, byReviewRating } = await import("@/lib/kernel/vendor-rating-governance")
  const vendors = (await withReviewRatings(supabase, brokerageId, benchRows))
    .filter((v) => !filters.minRating || (v.rating != null && v.rating >= filters.minRating))
    .sort(byReviewRating)
    .slice(0, filters.limit || 50)

  // Get vendor ratings for each vendor
  const vendorIds = vendors?.map(v => v.id) || []
  
  const { data: ratings, error: ratingsError } = await supabase
    .from("vendor_ratings")
    .select("*")
    .in("vendor_id", vendorIds)

  if (ratingsError) throw new Error(`Could not load vendor ratings: ${ratingsError.message}`)

  const ratingsMap = new Map(ratings?.map(r => [r.vendor_id, r]))

  return (vendors || []).map(v => ({
    ...v,
    vendor_rating: ratingsMap.get(v.id) || null
  }))
}

// ─── MATCHING & AVAILABILITY ────────────────────────────────────────────────
// Moved here from multi-persona.ts, which was a grab-bag: these two are the
// only things in the app that answer "who is actually free" and "who is the
// right one", and they belong on the rail that owns vendors.

/** The brokerage of the signed-in caller. Never taken from the client — a
 *  caller-supplied brokerageId is a tenant boundary the caller controls. */
async function callerBrokerageId(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")
  const { data: profile } = await supabase
    .from("users")
    .select("brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  if (!profile?.brokerage_id) {
    throw new Error("Your account is not linked to a brokerage yet — ask an admin to assign you one.")
  }
  return profile.brokerage_id as string
}

export interface VendorAvailability {
  /** Bench considered: active vendors of this category on the caller's bench. */
  consideredCount: number
  availableCount: number
  availableVendors: Array<{
    id: string
    name: string
    category: string | null
    rating: number | null
    preferred: boolean | null
    estimated_turnaround_days: number | null
  }>
  /** Ids already committed that day, so the UI can say WHY someone is missing. */
  busyVendorIds: string[]
}

/**
 * Who on the bench is free on a given date.
 *
 * scheduled_date is a DATE column, so an exact match on YYYY-MM-DD is right.
 * Two fixes over the version this replaces:
 *   · the existing-bookings read was not brokerage-scoped, so ANOTHER tenant's
 *     booking of the same vendor marked your vendor busy;
 *   · brokerageId arrived as a parameter from the caller.
 */
export async function checkVendorAvailability(input: {
  serviceType: string
  preferredDate: string
}): Promise<VendorAvailability> {
  const supabase = await createClient()
  const brokerageId = await callerBrokerageId(supabase)

  // §6 / m561 — exact membership, not a substring. An unplaceable trade refuses;
  // it must not read as "everyone on the bench is busy".
  const filter = benchCategoryFilter(input.serviceType)
  if (!filter.ok) throw new Error(filter.error)

  const { data: vendors, error } = await supabase
    .from("vendors")
    .select("id, name, category, preferred, display_priority, estimated_turnaround_days") // TOMBSTONE: rating now from withReviewRatings
    .eq("brokerage_id", brokerageId)
    .eq("status", "active")
    .eq("category", filter.category)

  if (error) throw error
  const { withReviewRatings } = await import("@/lib/kernel/vendor-rating-governance") // lib/kernel/vendor-rating-governance.ts
  const bench = await withReviewRatings(supabase, brokerageId, vendors)
  if (bench.length === 0) {
    return { consideredCount: 0, availableCount: 0, availableVendors: [], busyVendorIds: [] }
  }

  const { data: existingBookings, error: bookingsError } = await supabase
    .from("vendor_bookings")
    .select("vendor_id")
    .eq("brokerage_id", brokerageId)
    .in("vendor_id", bench.map((v) => v.id))
    .eq("scheduled_date", input.preferredDate)
    .in("status", ["booked", "confirmed"])

  // A failed read here would silently report the whole bench as free and let an
  // agent double-book. Refuse instead of guessing.
  if (bookingsError) throw bookingsError

  const busyVendorIds = Array.from(new Set((existingBookings ?? []).map((b) => b.vendor_id as string)))
  const available = bench
    .filter((v) => !busyVendorIds.includes(v.id))
    .sort(compareVendors)

  return {
    consideredCount: bench.length,
    availableCount: available.length,
    availableVendors: available.map(({ display_priority: _dp, review_count: _rc, ...v }) => v),
    busyVendorIds,
  }
}

/**
 * The single best vendor for a job — the one the form pre-selects.
 *
 * `urgency: "urgent"` prefers the fastest turnaround the bench offers, then
 * falls back to normal ranking; a routine job just takes the best-ranked.
 *
 * NOTE ON SCOPE: the version this replaces also took a `propertyCity` and
 * ranked by it. `vendors` has no city column — it never could have, and the
 * parameter was accepted and dropped on the floor. Geography is not something
 * this table can answer, so it is not claimed here.
 */
export async function matchVendorToTransaction(input: {
  serviceType: string
  urgency?: "routine" | "urgent"
  /** Optional: exclude anyone already booked that day. */
  neededOn?: string
}) {
  const supabase = await createClient()
  const brokerageId = await callerBrokerageId(supabase)

  // §6 / m561 — exact membership, not a substring. Returning null because the
  // spelling was wrong is indistinguishable from "nobody on your bench does
  // this"; an unplaceable trade refuses in words instead.
  const filter = benchCategoryFilter(input.serviceType)
  if (!filter.ok) throw new Error(filter.error)

  const { data: vendors, error } = await supabase
    .from("vendors")
    .select("id, name, category, preferred, display_priority, estimated_turnaround_days, phone, email") // TOMBSTONE: rating now from withReviewRatings
    .eq("brokerage_id", brokerageId)
    .eq("status", "active")
    .eq("category", filter.category)

  if (error) throw error
  const { withReviewRatings } = await import("@/lib/kernel/vendor-rating-governance") // lib/kernel/vendor-rating-governance.ts
  let bench = await withReviewRatings(supabase, brokerageId, vendors)
  if (bench.length === 0) return null

  if (input.neededOn) {
    const { data: booked, error: bookedError } = await supabase
      .from("vendor_bookings")
      .select("vendor_id")
      .eq("brokerage_id", brokerageId)
      .in("vendor_id", bench.map((v) => v.id))
      .eq("scheduled_date", input.neededOn)
      .in("status", ["booked", "confirmed"])
    if (bookedError) throw bookedError
    const busy = new Set((booked ?? []).map((b) => b.vendor_id as string))
    const free = bench.filter((v) => !busy.has(v.id))
    // Everyone booked that day → recommend the best one anyway rather than
    // returning null; the availability panel already says they are committed.
    if (free.length > 0) bench = free
  }

  return pickBestVendor(bench, input.urgency ?? "routine")
}

export async function getSuggestedVendorsByStage(stage: string) {
  const supabase = await createClient()

  // Get current user's brokerage
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const { data: profile } = await supabase
    .from("users")
    .select("brokerage_id")
    .eq("id", user.id)
    .maybeSingle()

  const brokerageId = profile?.brokerage_id

  // Map transaction stages to the bench CATEGORY that serves them.
  //
  // §6 / m561 — WAS A FOURTH SPELLING OF THE TAXONOMY, expanded into an OR of
  // substring matches:
  //
  //   INSPECTION:        ["inspector", "home_inspector", "inspection"]
  //   APPRAISAL:         ["appraiser", "appraisal"]
  //   FINANCING_PENDING: ["lender", "mortgage", "loan_officer", "financing"]
  //
  // Of those nine literals only three (`inspector`, `appraiser`, `lender`) are
  // members of the live 39-value CHECK; the other six could never match a row
  // and were carried as insurance against the vocabulary they were already
  // guessing at. Worse, the OR made the over-match unavoidable:
  // `category.ilike.%lender%` returns every `refinance_lender` too, so the
  // FINANCING_PENDING panel offered refinance lenders on a purchase deal.
  //
  // One member per stage now, resolved through the ONE vocabulary — the retired
  // spellings above still resolve there (VENDOR_CATEGORY_SYNONYMS), so nothing a
  // caller could previously match is lost.
  const stageToServiceType: Record<string, string> = {
    INSPECTION: "inspector",
    APPRAISAL: "appraiser",
    FINANCING_PENDING: "lender",
  }

  const filter = benchCategoryFilter(stageToServiceType[stage])
  if (!filter.ok) return []

  let query = supabase
    .from("vendors")
    .select(`
      id,
      name,
      email,
      phone,
      category,
      brokerage_id
    `) // TOMBSTONE: rating now from withReviewRatings (lib/kernel/vendor-rating-governance.ts)
    .eq("category", filter.category)

  // Filter: brokerage vendors OR global vendors
  if (brokerageId) {
    query = query.or(`brokerage_id.eq.${brokerageId},brokerage_id.is.null`)
  } else {
    query = query.is("brokerage_id", null)
  }

  const { data: vendors } = await query.order("name").limit(1000)

  const { withReviewRatings, byReviewRating } = await import("@/lib/kernel/vendor-rating-governance")
  return (await withReviewRatings(supabase, brokerageId, vendors)).sort(byReviewRating).slice(0, 5)
}

// ============================================
// VENDOR BOOKINGS
// ============================================

export async function createVendorBooking(data: {
  vendorId: string
  /** Exactly ONE of transactionId / listingId (wave 107 integration): a listing-stage booking —
   *  photography, staging before a contract — has no transaction yet and carries listing_id. */
  transactionId?: string | null
  listingId?: string | null
  serviceType: string
  scheduledDate: string
  cost?: number
  notes?: string
}) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")
  const transactionId = data.transactionId || null
  const listingId = data.listingId || null
  if ((transactionId ? 1 : 0) + (listingId ? 1 : 0) !== 1) throw new Error("A vendor booking names exactly one of a transaction or a listing")

  const { data: profile } = await supabase
    .from("users")
    .select("brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: profile?.brokerage_id ?? "", action: "vendor.booking.create", actor: { type: "user", userId: user.id }, subject: { type: "vendor", id: data.vendorId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", detail: { transaction_id: transactionId, listing_id: listingId, service_type: data.serviceType } }, async () => {

  const { data: booking, error } = await supabase
    .from("vendor_bookings")
    .insert({
      vendor_id: data.vendorId,
      transaction_id: transactionId,
      listing_id: listingId,
      brokerage_id: profile?.brokerage_id,
      service_type: data.serviceType,
      scheduled_date: data.scheduledDate,
      cost: data.cost,
      notes: data.notes,
      status: "booked",
      booked_by: user.id,
      booked_at: new Date().toISOString(),
    })
    .select()
    .maybeSingle()

  if (error) throw error

  // Add timeline entry (a transaction's timeline only — a listing-stage booking has none yet)
  // Through the ONE timeline writer (lib/application/transactions.ts addTimelineEntry): the deal desk decides for THIS deal in the
  // session's tenant, then the service client writes. It was an insert on the caller's client with an unverified deal id.
  if (transactionId) await (await import("@/lib/application/transactions")).addTimelineEntry(
    transactionId,
    "vendor_booked",
    `Vendor booked for ${data.serviceType}`,
    user.id,
    { vendor_id: data.vendorId, service_type: data.serviceType }) // best-effort: the booking above is the record

  const { revalidatePath } = await import("next/cache")
  if (transactionId) revalidatePath(`/dashboard/transactions/${transactionId}`)
  if (listingId) revalidatePath(`/dashboard/listings/${listingId}`)
  revalidatePath("/dashboard/vendors")
  return booking
  })
}

export async function getVendorBookingsForTransaction(transactionId: string) {
  const supabase = await createClient()

  // Auth gate — was previously open, so any caller could enumerate any
  // transaction's vendor bookings (vendor names, emails, phones, costs).
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []
  const { data: u } = await supabase
    .from("users").select("brokerage_id").eq("id", user.id).maybeSingle()
  if (!u?.brokerage_id) return []

  // Verify the transaction belongs to caller's brokerage
  const { data: tx } = await supabase
    .from("transactions").select("brokerage_id").eq("id", transactionId).maybeSingle()
  if (!tx || tx.brokerage_id !== u.brokerage_id) return []

  const { data: bookings, error } = await supabase
    .from("vendor_bookings")
    .select(`
      *,
      vendors:vendor_id(id, name, email, phone, category)
    `)
    .eq("transaction_id", transactionId)
    .eq("brokerage_id", u.brokerage_id)
    .order("scheduled_date", { ascending: false })

  if (error) throw error
  // TOMBSTONE: the embed selected vendors.rating; survivor lib/kernel/vendor-rating-governance.ts withEmbeddedReviewRatings.
  const { withEmbeddedReviewRatings } = await import("@/lib/kernel/vendor-rating-governance")
  return withEmbeddedReviewRatings(supabase, u.brokerage_id, bookings, "vendors")
}

export async function getCompletedBookingsForRating() {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const { data: profile } = await supabase
    .from("users")
    .select("brokerage_id")
    .eq("id", user.id)
    .maybeSingle()

  const { data: bookings } = await supabase
    .from("vendor_bookings")
    .select(`
      *,
      vendors:vendor_id(id, name, category),
      transactions:transaction_id(id, property_address)
    `)
    .eq("brokerage_id", profile?.brokerage_id)
    .eq("status", "completed")
    .is("agent_rating", null)
    .order("completed_at", { ascending: false })
    .limit(20)

  return bookings || []
}

export async function markBookingComplete(bookingId: string) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")
  const { data: u } = await supabase
    .from("users").select("brokerage_id").eq("id", user.id).maybeSingle()
  if (!u?.brokerage_id) throw new Error("Your account is not linked to a brokerage yet — ask an admin to assign you one.")

  // Scope the UPDATE by brokerage_id so caller can't complete bookings
  // outside their tenant.
  const { data: booking, error } = await supabase
    .from("vendor_bookings")
    .update({
      status: "completed",
      completed_at: new Date().toISOString(),
    })
    .eq("id", bookingId)
    .eq("brokerage_id", u.brokerage_id)
    .select("*, transactions:transaction_id(id)")
    .maybeSingle()

  if (error) throw error
  if (!booking) throw new Error("Booking not found in your scope")

  // Fan-out via the transaction kernel so the agent, buyer + seller portals
  // and any post-vendor-completion sequences fire. Previously only revalidate
  // ran — the other deal parties had no signal.
  if (booking.transaction_id) {
    try {
      const { emitTransactionEvent } = await import("@/lib/kernel/transactions")
      const { KernelEvent } = await import("@/lib/kernel/events")
      await emitTransactionEvent({
        event:       KernelEvent.VENDOR_BOOKING_COMPLETED,
        brokerageId: booking.brokerage_id,
        entityId:    booking.transaction_id,
        actorUserId: user.id,
        metadata: {
          booking_id:    bookingId,
          vendor_id:     booking.vendor_id,
          service_type:  booking.service_type,
        },
      })
    } catch (err) {
      console.error("[markBookingComplete] fan-out failed (non-blocking)", err)
    }
  }

  // VENDOR LOOP — service complete → propose a client review request into the gate
  // (Sphere Manager). Best-effort, idempotent. Needs a client contact on the booking.
  if ((booking as any).contact_id) {
    try {
      const { produceVendorReviewRequest } = await import("@/lib/agents/vendor-loop-producer")
      await produceVendorReviewRequest(booking.brokerage_id, bookingId, supabase)
    } catch (err) {
      console.error("[markBookingComplete] vendor review request failed:", err)
    }
  }

  // Revalidate inside function to avoid module-level server dependency
  const { revalidatePath } = await import("next/cache")
  revalidatePath("/dashboard/vendors")
  revalidatePath(`/dashboard/transactions/${booking.transactions.id}`)
  revalidatePath("/vendor/jobs")
  return booking
}

// ============================================
// VENDOR RATINGS & REVIEWS
// ============================================

export async function rateVendorBooking(data: {
  bookingId: string
  rating: number
  review?: string
  headline?: string
  subRatings?: { communication?: number; timeliness?: number; quality?: number; value?: number }
}) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")
  // wave 159 (Dec 22): the staff-seat floor, as at getVendorRecommendations below (159F6). This writes an APPROVED review,
  // and since lane VR the review rollup is the ONE star a vendor shows and is auto-booked on — so a vendor seat (or a
  // client seat, which has its own door: rateVendorBookingAsClient) must not reach it. Refused before any read or write.
  const seat = await requireStaffCaller()
  if (!seat.ok && seat.reason !== "no_brokerage") throw new Error(seat.error)

  const { data: profile } = await supabase
    .from("users")
    .select("brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  if (!profile?.brokerage_id) throw new Error("Your account is not linked to a brokerage yet — ask an admin to assign you one.")

  // Get booking to find vendor — scoped by caller's brokerage so an
  // attacker can't 1-star vendors in another tenant's marketplace.
  const { data: booking } = await supabase
    .from("vendor_bookings")
    .select("vendor_id, transaction_id, brokerage_id, booked_by, contact_id")
    .eq("id", data.bookingId)
    .eq("brokerage_id", profile.brokerage_id)
    .maybeSingle()

  if (!booking) throw new Error("Booking not found in your brokerage")

  // ONE rating per rater per booking: a repeat call used to stack another APPROVED review into the one star a vendor shows
  // (m1595 independent review, P3). The service client reads it — m1595 leaves browser seats only the read they had.
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { data: priorReview, error: priorError } = await svc
    .from("vendor_reviews")
    .select("id")
    .eq("booking_id", data.bookingId)
    .eq("user_id", user.id)
    .eq("brokerage_id", booking.brokerage_id)
    .limit(1)
  if (priorError) throw new Error(`Your earlier rating of this booking could not be checked (${priorError.message}) — nothing was saved.`)
  if ((priorReview ?? []).length > 0) throw new Error("You have already rated this booking — nothing was saved.")

  // Update booking with rating — scoped
  const { error: updateError } = await supabase
    .from("vendor_bookings")
    .update({
      agent_rating: data.rating,
    })
    .eq("id", data.bookingId)
    .eq("brokerage_id", profile.brokerage_id)

  if (updateError) throw updateError

  // Verification is SERVER-computed: the rater is the booking's requester → a verified booking party.
  const { verificationMethod } = await import("@/lib/kernel/vendor-review-moderation")
  const verdict = verificationMethod({
    reviewerUserId: user.id,
    booking: { requestedBy: (booking as any).booked_by, contactId: (booking as any).contact_id },
  })

  // Insert vendor review (agent booking rating — a verified, in-house review; auto-approved). Written on the SERVICE
  // client: the gate is above (staff seat, booking read scoped to the caller's own brokerage), and m1595 takes write
  // access to vendor_reviews / vendor_ratings away from browser seats — the server is their only writer.
  const { error: reviewError } = await svc
    .from("vendor_reviews")
    .insert({
      vendor_id: booking.vendor_id,
      user_id: user.id,
      brokerage_id: booking.brokerage_id,
      booking_id: data.bookingId,
      transaction_id: (booking as any).transaction_id ?? null,
      rating: data.rating,
      review: data.review,
      headline: data.headline ?? null,
      sub_ratings: data.subRatings ?? null,
      is_verified: verdict.isVerified,
      verification_method: verdict.method,
      moderation_status: "approved",
    })

  if (reviewError) throw reviewError

  // Recalculate vendor_ratings aggregate (booking rollup) + the weighted review rollup.
  // Tenant (booking.brokerage_id) is already PROVEN above: the booking row was read
  // scoped to the caller's own brokerage. Same two lines as
  // app/actions/contact-vendor-booking.ts :: rateVendorBookingAsClient — §6, one
  // shared aggregate computation.
  const { recalculateVendorRatingsCore } = await import("@/lib/vendor-marketplace/vendor-ratings")
  await recalculateVendorRatingsCore(svc, booking.vendor_id, booking.brokerage_id)
  await recomputeVendorReviewStats(booking.vendor_id, booking.brokerage_id)

  // Revalidate inside function to avoid module-level server dependency
  const { revalidatePath } = await import("next/cache")
  revalidatePath("/dashboard/vendors")
  return { success: true }
}

// TOMBSTONE (2026-09-01) — `recalculateVendorRatings(vendorId, brokerageId)` export
// DELETED. In a "use server" file every export is a public HTTP endpoint (§4), and
// this one took its tenant from a PARAMETER with no gate — the exact IDOR shape §4
// names — so any authenticated caller could recompute any brokerage's vendor
// aggregate. Its only real caller was rateVendorBooking above, which now calls the
// survivor directly: lib/vendor-marketplace/vendor-ratings.ts ::
// recalculateVendorRatingsCore, with the tenant it already proved (mirroring
// app/actions/contact-vendor-booking.ts :: rateVendorBookingAsClient).

export async function getVendorReviews(vendorId: string) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const { data: profile } = await supabase
    .from("users")
    .select("brokerage_id, user_type, role")
    .eq("id", user.id)
    .maybeSingle()

  // Only show reviews to agents in brokerage, not to clients
  if (!profile?.brokerage_id) return []

  const { data: reviews, error } = await supabase
    .from("vendor_reviews")
    .select(`
      id,
      rating,
      review,
      headline,
      sub_ratings,
      is_verified,
      verification_method,
      moderation_status,
      flag_count,
      vendor_response,
      vendor_response_at,
      created_at,
      users:user_id(first_name, last_name)
    `)
    .eq("vendor_id", vendorId)
    .eq("brokerage_id", profile.brokerage_id)
    // A rejected review is a moderation decision that has been made. It was
    // still being rendered here, so a review an admin had thrown out kept
    // arguing its case on the vendor's card while counting for nothing in the
    // weighted average.
    .neq("moderation_status", "rejected")
    .order("created_at", { ascending: false })
    .limit(20)

  if (error) {
    console.error("[vendor-marketplace] getVendorReviews failed:", error.message)
    return []
  }
  return reviews || []
}

/**
 * The reviews of the vendor the CALLER OWNS — the vendor portal's side of the
 * marketplace. Canonical vendor linkage is user_role_assignments.vendor_id
 * (`vendors` has no user_id column), the same link /vendor/invoices and
 * /vendor/connections resolve through.
 *
 * Rejected reviews are withheld: a vendor should not be answering a review the
 * brokerage has already removed.
 */
export async function getMyVendorReviews(): Promise<{
  vendorId: string | null
  reviews: Array<Record<string, unknown>>
}> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { vendorId: null, reviews: [] }

  const vendorId = await resolveCallerVendorId(supabase, user.id)
  if (!vendorId) return { vendorId: null, reviews: [] }

  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()

  const { data, error } = await svc
    .from("vendor_reviews")
    .select("id, rating, review, headline, sub_ratings, is_verified, verification_method, moderation_status, flag_count, vendor_response, vendor_response_at, created_at")
    .eq("vendor_id", vendorId)
    .neq("moderation_status", "rejected")
    .order("created_at", { ascending: false })
    .limit(100)

  if (error) {
    console.error("[vendor-marketplace] getMyVendorReviews failed:", error.message)
    return { vendorId, reviews: [] }
  }
  return { vendorId, reviews: (data ?? []) as Array<Record<string, unknown>> }
}

/**
 * The vendors row a signed-in VENDOR user owns, or null for anyone else.
 * `vendors` has no user_id — user_role_assignments.vendor_id is the link.
 */
async function resolveCallerVendorId(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<string | null> {
  // WAS: `.not("vendor_id","is",null).maybeSingle()` with no limit. The error was
  // already checked here — but the check could not save it, because the failure it
  // would catch is one this shape CREATES: user_role_assignments is UNIQUE on
  // (user_id, role), NOT on user_id, so the constraint permits a user to hold two
  // vendor-bearing grants under different roles, and `.maybeSingle()` over two rows
  // errors. This helper would then return null and every caller below would read the
  // vendor as "not a vendor". Read all the grants and choose.
  const grantsResult = await readRoleGrants(supabase, userId)
  if (!grantsResult.ok) {
    console.error("[vendor-marketplace] vendor linkage read failed:", grantsResult.error)
    return null
  }
  const { vendorId, ambiguous } = selectVendorId(grantsResult.grants)
  if (ambiguous) {
    console.error("[vendor-marketplace] user holds grants for MORE THAN ONE vendor; refusing to guess:", userId)
    return null
  }
  return vendorId
}

/**
 * The brokerage's review moderation queue — everything screenReview or a
 * community flag routed to a human. Admin/broker only; without this reader
 * moderateVendorReview had nothing to moderate.
 */
export async function getVendorReviewModerationQueue(): Promise<Array<{
  id: string
  vendor_id: string
  vendor_name: string | null
  rating: number | null
  review: string | null
  headline: string | null
  is_verified: boolean
  verification_method: string | null
  moderation_status: string
  flag_count: number
  /** DISTINCT flaggers (vendor_review_flags.flagged_by, deduped). */
  distinct_flaggers: number
  created_at: string | null
  reviewer_name: string | null
  /**
   * ORPHAN DOCTRINE §1.2 — BUILD THE MISSING HALF (no duplicate existed).
   *
   * `vendor_review_flags.reason` was written by flagVendorReview (:994) — one
   * of five codes: inappropriate | fake | competitor | pii | irrelevant — and
   * read by NOBODY: the only other read of that table is a `count`. So the
   * flag count reached this queue and the REASON never did, and an admin was
   * asked to approve or reject a review while being told that three people
   * objected but not to what. A moderation queue that cannot be worked.
   */
  flag_reasons: Array<{ reason: string; count: number }>
  /**
   * §1.2 — `vendor_reviews.booking_id` and `.transaction_id` were written by
   * rateVendorBooking (:586) and read by NOBODY, so the one fact that
   * distinguishes a real customer's complaint from a drive-by — that this
   * review hangs off an actual booking or an actual deal — was invisible at
   * the exact moment a human decides whether to believe it. `is_verified`
   * carried the boolean; nothing carried the evidence.
   */
  booking_id: string | null
  transaction_id: string | null
}>> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()

  const { data: profile, error: profileError } = await svc
    .from("users").select("brokerage_id, user_type, role").eq("id", user.id).maybeSingle()
  if (profileError) {
    console.error("[vendor-marketplace] moderation queue profile read failed:", profileError.message)
    return []
  }
  const brokerageId = (profile as any)?.brokerage_id
  const isAdmin =
    isAdminOrBroker({ user_type: String((profile as any)?.user_type) }) ||
    isAdminOrBroker({ user_type: String((profile as any)?.role) })
  if (!brokerageId || !isAdmin) return []

  const { data, error } = await svc
    .from("vendor_reviews")
    .select(`
      id, vendor_id, rating, review, headline, is_verified, verification_method,
      moderation_status, flag_count, created_at, booking_id, transaction_id,
      vendors:vendor_id(name),
      users:user_id(first_name, last_name)
    `)
    .eq("brokerage_id", brokerageId)
    .in("moderation_status", ["pending", "under_review"])
    .order("flag_count", { ascending: false })
    .order("created_at", { ascending: true })
    .limit(200)

  if (error) {
    console.error("[vendor-marketplace] moderation queue read failed:", error.message)
    return []
  }

  // §1.2 — the flag REASONS, tallied per review. One extra scoped read rather
  // than a per-row N+1; the tenant predicate is the same brokerage_id already
  // proved above, so a flag filed in another brokerage can never be counted here.
  const queuedIds = (data ?? []).map((r: any) => r.id as string)
  const reasonsByReview = new Map<string, Map<string, number>>()
  // Distinct flaggers per review — moderation-relevant DIFFERENTLY from the
  // raw flag_count above: five distinct staff flagging one review is a strong
  // moderation signal, one person flagging it five times (retries, a UI
  // double-submit) is not, and flag_count alone cannot tell them apart.
  const flaggersByReview = new Map<string, Set<string>>()
  if (queuedIds.length > 0) {
    const { data: flagRows, error: flagError } = await svc
      .from("vendor_review_flags")
      .select("review_id, reason, flagged_by")
      .eq("brokerage_id", brokerageId)
      .in("review_id", queuedIds)
      .limit(2000)
    // §3 — a refused read must not render as "nobody said why": the admin is
    // told the reasons are unavailable rather than shown an empty list.
    if (flagError) {
      console.error("[vendor-marketplace] flag reasons unreadable:", flagError.message)
      for (const id of queuedIds) reasonsByReview.set(id, new Map([["(flag reasons could not be read)", 0]]))
    } else {
      for (const f of (flagRows ?? []) as Array<{ review_id: string; reason: string | null; flagged_by: string | null }>) {
        const perReview = reasonsByReview.get(f.review_id) ?? new Map<string, number>()
        const reason = f.reason ?? "unspecified"
        perReview.set(reason, (perReview.get(reason) ?? 0) + 1)
        reasonsByReview.set(f.review_id, perReview)
        if (f.flagged_by) {
          const flaggers = flaggersByReview.get(f.review_id) ?? new Set<string>()
          flaggers.add(f.flagged_by)
          flaggersByReview.set(f.review_id, flaggers)
        }
      }
    }
  }

  return (data ?? []).map((r: any) => ({
    id: r.id,
    vendor_id: r.vendor_id,
    vendor_name: r.vendors?.name ?? null,
    rating: r.rating,
    review: r.review,
    headline: r.headline,
    is_verified: !!r.is_verified,
    verification_method: r.verification_method ?? null,
    moderation_status: r.moderation_status,
    flag_count: r.flag_count ?? 0,
    distinct_flaggers: flaggersByReview.get(r.id)?.size ?? 0,
    created_at: r.created_at,
    reviewer_name: [r.users?.first_name, r.users?.last_name].filter(Boolean).join(" ") || null,
    flag_reasons: [...(reasonsByReview.get(r.id) ?? new Map<string, number>()).entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([reason, count]) => ({ reason, count })),
    booking_id: r.booking_id ?? null,
    transaction_id: r.transaction_id ?? null,
  }))
}

/**
 * Recompute the WEIGHTED review rollup for a vendor (verified reviews at 1.5×) over its APPROVED reviews,
 * and write review_avg / review_count / verified_review_count onto vendor_ratings. Runs after any review
 * insert / moderation decision. Uses the service client so it isn't blocked by the reviewer's RLS scope.
 *
 * UN-EXPORTED (2026-09-01): this was a public HTTP endpoint (§4 — every export in a
 * "use server" file is one) that took its tenant from a PARAMETER and wrote
 * vendor_ratings on the SERVICE client, RLS bypassed — any authenticated caller
 * could overwrite any brokerage's aggregates. Those aggregates are LOAD-BEARING:
 * lib/kernel/vendor-rating-governance.ts suppresses vendors off vendor_ratings, so
 * a forged rollup silently benches or un-benches a vendor. Now a module-private
 * helper; its three callers (rateVendorBooking, submitVendorReview,
 * moderateVendorReview) each pass a vendorId/brokerageId they PROVED from the
 * session-derived profile or a brokerage-scoped row read, behind their own gates.
 */
async function recomputeVendorReviewStats(vendorId: string, brokerageId: string) {
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { weightedReviewAverage } = await import("@/lib/kernel/vendor-review-moderation")

  const { data: rows } = await svc
    .from("vendor_reviews")
    .select("rating, is_verified")
    .eq("vendor_id", vendorId)
    .eq("brokerage_id", brokerageId)
    .eq("moderation_status", "approved")
    .limit(5000)

  const stats = weightedReviewAverage(((rows ?? []) as Array<{ rating: number | null; is_verified: boolean }>).map((r) => ({ rating: r.rating, isVerified: !!r.is_verified })))

  // vendor_ratings is unique on vendor_id — upsert the review columns without disturbing the booking rollup.
  const { data: existing } = await svc.from("vendor_ratings").select("id, brokerage_id").eq("vendor_id", vendorId).maybeSingle()
  // Unique on vendor_id ALONE: a rollup row that belongs to ANOTHER tenant is never overwritten from this tenant's reviews
  // (m1595 independent review, P2) — this tenant's reviews still stand; only the other tenant's star is left alone.
  if (existing && (existing as { brokerage_id: string | null }).brokerage_id !== brokerageId) {
    console.error(`[vendor-review] vendor ${vendorId}'s rollup belongs to another brokerage — not overwritten`)
    return stats
  }
  if (existing) {
    await sentinelWrite(svc, svc.from("vendor_ratings").update({
      review_avg: stats.avg, review_count: stats.count, verified_review_count: stats.verifiedCount, last_updated: new Date().toISOString(),
    }).eq("id", (existing as any).id), { table: "vendor_ratings", flow: "vendor_ratings_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
  } else {
    await sentinelWrite(svc, svc.from("vendor_ratings").insert({
      vendor_id: vendorId, brokerage_id: brokerageId,
      review_avg: stats.avg, review_count: stats.count, verified_review_count: stats.verifiedCount, total_bookings: 0, last_updated: new Date().toISOString(),
    }), { table: "vendor_ratings", flow: "vendor_ratings_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
  }
  return stats
}

/**
 * Submit a vendor review from a CLIENT (transaction-linked or organic homeowner). Verification is
 * SERVER-enforced — the client cannot self-assert it: the reviewer must be a party to the referenced
 * transaction/booking. The review is screened (screenReview) and either auto-approved or queued for a
 * human. Scoped to the caller's brokerage.
 */
export async function submitVendorReview(data: {
  vendorId: string
  rating: number
  body: string
  headline?: string
  subRatings?: { communication?: number; timeliness?: number; quality?: number; value?: number }
  transactionId?: string
  bookingId?: string
}): Promise<{ id: string; moderationStatus: string; isVerified: boolean }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")

  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()

  const { data: profile } = await svc.from("users").select("brokerage_id, created_at").eq("id", user.id).maybeSingle()
  const brokerageId = (profile as any)?.brokerage_id
  if (!brokerageId) throw new Error("Your account is not linked to a brokerage yet — ask an admin to assign you one.")

  const { verificationMethod, screenReview } = await import("@/lib/kernel/vendor-review-moderation")

  // Load the referenced transaction / booking parties (brokerage-scoped) for server-side verification.
  let transaction: any = null, booking: any = null
  if (data.transactionId) {
    const { data: t } = await svc.from("transactions").select("id, agent_id, buyer_contact_id, contact_id, brokerage_id").eq("id", data.transactionId).eq("brokerage_id", brokerageId).maybeSingle()
    transaction = t ? { agentId: t.agent_id, buyerContactId: t.buyer_contact_id, contactId: t.contact_id } : null
  }
  if (data.bookingId) {
    const { data: b } = await svc.from("vendor_bookings").select("id, booked_by, contact_id, brokerage_id").eq("id", data.bookingId).eq("brokerage_id", brokerageId).maybeSingle()
    booking = b ? { requestedBy: b.booked_by, contactId: b.contact_id } : null
  }

  // The reviewer may be a staff user OR a contact — resolve their contact id if any (portal reviewers).
  const { data: asContact } = await svc.from("contacts").select("id").eq("user_id", user.id).eq("brokerage_id", brokerageId).maybeSingle()
  const verdict = verificationMethod({
    reviewerUserId: user.id, reviewerContactId: (asContact as any)?.id ?? null, transaction, booking,
  })

  const accountAgeDays = (profile as any)?.created_at ? Math.floor((Date.now() - new Date((profile as any).created_at).getTime()) / 86_400_000) : null
  const screen = screenReview({ rating: data.rating, body: data.body, accountAgeDays })

  const { data: inserted, error } = await svc.from("vendor_reviews").insert({
    vendor_id: data.vendorId, user_id: user.id, brokerage_id: brokerageId,
    transaction_id: data.transactionId ?? null, booking_id: data.bookingId ?? null,
    rating: data.rating, review: data.body, headline: data.headline ?? null, sub_ratings: data.subRatings ?? null,
    is_verified: verdict.isVerified, verification_method: verdict.method,
    moderation_status: screen.moderationStatus,
  }).select("id").single()
  if (error || !inserted) throw new Error(`Failed to submit review: ${error?.message ?? "no row"}`)

  // Only approved reviews affect the vendor's public average.
  if (screen.moderationStatus === "approved") await recomputeVendorReviewStats(data.vendorId, brokerageId)
  return { id: (inserted as any).id, moderationStatus: screen.moderationStatus, isVerified: verdict.isVerified }
}

/**
 * A vendor posts its ONE public response to a review. Immutable — a response can be set once and never
 * edited or deleted by the vendor (only auto-screened for profanity/PII). Vendor-scoped by ownership.
 */
export async function respondToVendorReview(reviewId: string, response: string): Promise<{ ok: true }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")

  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()

  // The caller must own the REVIEWED vendor — a vendor can only respond to reviews of itself.
  //
  // The check this replaces was `if (!profileVendor && !ownsVendor)`, where
  // `ownsVendor` was `vendors.select(id).eq("id", review.vendor_id)` — i.e. "does
  // the reviewed vendor exist". For any real review that is always true, so the
  // gate passed for EVERY authenticated user and anyone could post the vendor's
  // one immutable public reply. `vendors` has no user_id column;
  // user_role_assignments.vendor_id is the canonical linkage (same one
  // /vendor/invoices and getAllVendorBookings resolve through).
  const { data: review } = await svc.from("vendor_reviews").select("id, vendor_id, vendor_response, brokerage_id").eq("id", reviewId).maybeSingle()
  if (!review) throw new Error("Review not found")
  if ((review as any).vendor_response) throw new Error("A response has already been submitted (responses are immutable).")

  const callerVendorId = await resolveCallerVendorId(supabase, user.id)
  if (!callerVendorId || callerVendorId !== (review as any).vendor_id) {
    throw new Error("Not authorized to respond to this review")
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const r = await ledgerSessionAction({ brokerageId: String((review as any).brokerage_id ?? ""), action: "vendor.review.respond", actor: { type: "user", userId: user.id }, subject: { type: "vendor_review", id: reviewId }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ ok: true }> => {

  const { screenReview } = await import("@/lib/kernel/vendor-review-moderation")
  const screen = screenReview({ rating: 5, body: response.length < 50 ? response.padEnd(50, " ") : response, accountAgeDays: 999 })
  if (screen.reasons.includes("profanity") || screen.reasons.includes("pii")) {
    throw new Error("Response contains profanity or personal information and was not posted.")
  }

  const { error } = await svc.from("vendor_reviews").update({ vendor_response: response, vendor_response_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", reviewId)
  if (error) throw error

  const { revalidatePath } = await import("next/cache")
  revalidatePath("/vendor/reviews")
  return { ok: true }
  }); if (!("ok" in r)) throw new Error(r.error ?? "Not recorded"); return r
}

/**
 * Any authenticated user (except the vendor) can flag a review. Flags dedupe per (review, user); at
 * FLAG_UNDER_REVIEW the review moves to `under_review` for a human. Returns the new flag count.
 */
export async function flagVendorReview(reviewId: string, reason: string): Promise<{ flagCount: number; status: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")

  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()

  // WAVE 159 (lane 159A0b, §7.1 item 3 — cross-tenant review flag). The review was read by id alone on the service client and
  // then flagged, re-counted and moved to `under_review` by id alone: any signed-in user of ANY tenant who knew a review id
  // could push another brokerage's vendor review into its moderation queue (three flags from three accounts hid it). The
  // tenant now comes from the caller's own seat (the SESSION user's users row) and the review is read, counted and written
  // only inside it. A caller with no brokerage cannot flag (fail closed). getVendorReviews already lists only the tenant's own.
  const { data: seat, error: seatErr } = await svc.from("users").select("brokerage_id").eq("id", user.id).maybeSingle()
  if (seatErr) throw new Error("Your account could not be read — try again in a moment.")
  const callerBrokerageId = (seat as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
  if (!callerBrokerageId) throw new Error("Your account is not linked to a brokerage, so it cannot flag a review.")
  const { data: review, error: reviewErr } = await svc.from("vendor_reviews").select("id, vendor_id, brokerage_id, moderation_status, flag_count").eq("id", reviewId).eq("brokerage_id", callerBrokerageId).maybeSingle()
  if (reviewErr) throw new Error("The review could not be read — try again in a moment.")
  if (!review) throw new Error("Review not found")

  // "Any authenticated user EXCEPT the vendor" — the reviewed vendor cannot flag
  // its own bad review into the human queue. The docstring claimed this; the code
  // did not enforce it.
  const callerVendorId = await resolveCallerVendorId(supabase, user.id)
  if (callerVendorId && callerVendorId === (review as any).vendor_id) {
    throw new Error("A vendor cannot flag a review of itself — respond to it instead.")
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const r = await ledgerSessionAction({ brokerageId: String((review as any).brokerage_id ?? ""), action: "vendor.review.flag", actor: { type: "user", userId: user.id }, subject: { type: "vendor_review", id: reviewId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {

  const allowed = ["inappropriate", "fake", "competitor", "pii", "irrelevant"]
  const reasonCode = allowed.includes(reason) ? reason : "inappropriate"

  // Dedupe per (review, user) via the unique constraint — a repeat flag is a no-op.
  const { error: flagErr } = await svc.from("vendor_review_flags").insert({
    review_id: reviewId, flagged_by: user.id, brokerage_id: (review as any).brokerage_id, reason: reasonCode,
  })
  // Unique-violation (already flagged) is not an error for the caller.
  if (flagErr && !/duplicate key|unique/i.test(flagErr.message)) throw flagErr

  const { count, error: countErr } = await svc.from("vendor_review_flags").select("id", { count: "exact", head: true }).eq("review_id", reviewId).eq("brokerage_id", callerBrokerageId)
  if (countErr) throw new Error("The flags could not be counted — your flag is saved; try again in a moment.")
  const flagCount = count ?? 0

  const { moderationAfterFlag } = await import("@/lib/kernel/vendor-review-moderation")
  const newStatus = moderationAfterFlag((review as any).moderation_status, flagCount)
  const { data: moved, error: flagCountErr } = await svc.from("vendor_reviews").update({ flag_count: flagCount, moderation_status: newStatus, updated_at: new Date().toISOString() }).eq("id", reviewId).eq("brokerage_id", callerBrokerageId).select("id")
  if (flagCountErr) console.error(`[vendor-marketplace] review flag/moderation NOT saved: ${flagCountErr.message}`)
  else if (((moved ?? []) as unknown[]).length !== 1) console.error(`[vendor-marketplace] review flag/moderation matched ${((moved ?? []) as unknown[]).length} rows in the caller's brokerage — not saved`)
  return { flagCount, status: newStatus }
  }); if ("success" in r) throw new Error(r.error ?? "Not recorded"); return r
}

/**
 * Admin moderation decision on a review (approve / reject). Only brokerage admins/brokers. On a status
 * change the vendor's weighted review rollup is recomputed so a rejected review stops counting.
 */
export async function moderateVendorReview(reviewId: string, decision: "approve" | "reject"): Promise<{ ok: true }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")

  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { data: profile } = await svc.from("users").select("brokerage_id, user_type, role").eq("id", user.id).maybeSingle()
  const brokerageId = (profile as any)?.brokerage_id
  const isAdmin = isAdminOrBroker({ user_type: String((profile as any)?.user_type) }) || isAdminOrBroker({ user_type: String((profile as any)?.role) })
  if (!brokerageId || !isAdmin) throw new Error("Not authorized")

  const { data: review } = await svc.from("vendor_reviews").select("id, vendor_id, brokerage_id").eq("id", reviewId).eq("brokerage_id", brokerageId).maybeSingle()
  if (!review) throw new Error("Review not found in your brokerage")

  const { error: decisionError } = await svc.from("vendor_reviews")
    .update({ moderation_status: decision === "approve" ? "approved" : "rejected", updated_at: new Date().toISOString() })
    .eq("id", reviewId)
  // A refused UPDATE resolves rather than throwing — reporting ok:true here
  // would tell an admin the review was decided while it sat in the queue.
  if (decisionError) throw decisionError

  await recomputeVendorReviewStats((review as any).vendor_id, brokerageId)

  const { revalidatePath } = await import("next/cache")
  revalidatePath("/dashboard/admin/vendor-approvals")
  revalidatePath("/dashboard/vendors")
  return { ok: true }
}

// ============================================
// VENDOR COST COMPARISON
// ============================================

export async function getVendorCostComparison(serviceType: string) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const { data: profile } = await supabase
    .from("users")
    .select("brokerage_id")
    .eq("id", user.id)
    .maybeSingle()

  if (!profile?.brokerage_id) return []

  // §6 / m561 — exact membership, not a substring. This one is a COST report
  // (§5): `%lender%` folded refinance lenders into a purchase-lender comparison,
  // so the per-trade averages it published were computed over a bench that was
  // not the trade being asked about.
  const filter = benchCategoryFilter(serviceType)
  if (!filter.ok) return []

  // Get vendors matching the service type
  // TOMBSTONE: rating now from withReviewRatings (lib/kernel/vendor-rating-governance.ts), not vendors.rating.
  const { data: vendors } = await supabase
    .from("vendors")
    .select("id, name, category")
    .or(`brokerage_id.eq.${profile.brokerage_id},brokerage_id.is.null`)
    .eq("category", filter.category)

  if (!vendors || vendors.length === 0) return []

  const vendorIds = vendors.map(v => v.id)

  // Get past bookings with costs for these vendors in this brokerage
  const { data: bookings } = await supabase
    .from("vendor_bookings")
    .select("vendor_id, cost, service_type, completed_at")
    .eq("brokerage_id", profile.brokerage_id)
    .in("vendor_id", vendorIds)
    .eq("status", "completed")
    .not("cost", "is", null)
    .order("completed_at", { ascending: false })
    .limit(100)

  // Aggregate costs per vendor
  const costMap = new Map<string, { total: number, count: number, costs: number[] }>()
  
  for (const booking of bookings || []) {
    const existing = costMap.get(booking.vendor_id) || { total: 0, count: 0, costs: [] }
    existing.total += booking.cost
    existing.count += 1
    existing.costs.push(booking.cost)
    costMap.set(booking.vendor_id, existing)
  }

  const { withReviewRatings } = await import("@/lib/kernel/vendor-rating-governance")
  return (await withReviewRatings(supabase, profile.brokerage_id, vendors)).map(vendor => {
    const stats = costMap.get(vendor.id)
    return {
      ...vendor,
      avg_cost: stats ? stats.total / stats.count : null,
      min_cost: stats ? Math.min(...stats.costs) : null,
      max_cost: stats ? Math.max(...stats.costs) : null,
      booking_count: stats?.count || 0,
    }
  }).sort((a, b) => {
    // Sort by rating first, then by avg cost
    if (b.rating !== a.rating) return (b.rating ?? -1) - (a.rating ?? -1)
    return (a.avg_cost || Infinity) - (b.avg_cost || Infinity)
  })
}

export async function getAllVendorBookings(
  limit: number = 50,
  /**
   * failClosed (wave 159 round QZ, lane TG): a read that could not run THROWS instead of returning [] — for a caller that
   * prints "No jobs yet" from an empty list (the vendor dashboard), where a refusal shown as [] is "nobody checked"
   * rendered as "checked and found nothing" (CLAUDE.md §4). Without it the old contract stands: [] on any miss, for the
   * brokerage's vendor directory, which degrades in place.
   */
  opts: { failClosed?: boolean } = {},
) {
  const supabase = await createClient()
  const refuse = (why: string): any[] => {
    if (opts.failClosed) throw new Error(`vendor bookings could not be read: ${why}`)
    return []
  }

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const { data: profile, error: profileError } = await supabase
    .from("users")
    .select("brokerage_id, user_type")
    .eq("id", user.id)
    .maybeSingle()

  if (profileError) return refuse(`users read refused: ${profileError.message}`)
  if (!profile?.brokerage_id) return refuse("this login has no brokerage")

  // Vendor user_type → restrict to bookings for THIS vendor's vendor_id only.
  // Without this guard, any vendor sees every other vendor's bookings in the brokerage.
  // For brokerage members (broker/admin/agent/tc/isa) the brokerage-wide read is correct.
  let vendorIdFilter: string | null = null
  if (profile.user_type === "vendor") {
    // Repointed onto resolveCallerVendorId above rather than repeating the read:
    // this was the SECOND copy of the same `.not("vendor_id","is",null).maybeSingle()`
    // shape in this one file, and it is the copy that carried no error check at all.
    // Since it gates a tenant-wide bookings read down to this vendor's own rows, a
    // read failure that resolved to `null` here would NOT have opened the query — the
    // `return []` closes it — but it would have shown a working vendor an empty
    // bookings list with no explanation. UNIQUE is on (user_id, role), not user_id.
    vendorIdFilter = await resolveCallerVendorId(supabase, user.id)
    if (!vendorIdFilter && opts.failClosed) refuse("this login's vendor link could not be resolved")
    if (!vendorIdFilter) return []
  }

  let query = supabase
    .from("vendor_bookings")
    .select(`
      *,
      vendors:vendor_id(id, name, category),
      transactions:transaction_id(id, property_address)
    `)
    .eq("brokerage_id", profile.brokerage_id)
    .order("created_at", { ascending: false })
    .limit(limit)

  if (vendorIdFilter) query = query.eq("vendor_id", vendorIdFilter)

  const { data: bookings, error: bookingsError } = await query
  if (bookingsError) {
    console.error("[vendor-marketplace] vendor_bookings read refused:", bookingsError.message)
    return refuse(`vendor_bookings read refused: ${bookingsError.message}`)
  }
  // TOMBSTONE: the embed selected vendors.rating; survivor lib/kernel/vendor-rating-governance.ts withEmbeddedReviewRatings.
  const { withEmbeddedReviewRatings } = await import("@/lib/kernel/vendor-rating-governance")
  return withEmbeddedReviewRatings(supabase, profile.brokerage_id, bookings, "vendors")
}

// ============================================
// VENDOR ASSIGNMENTS
// ============================================

// TOMBSTONE (wave 155, lane 155B2 — CLAUDE.md §1/§4; wave 154 gap row 20): `assignVendorToTransaction(data)` LIVED HERE — a public
// "use server" endpoint with NO caller anywhere (stripped-source census: no import, form action, dynamic import or same-origin
// fetch). SURVIVOR: lib/kernel/vendors.ts assignVendorToTransaction (COMMAND 5), reached through the session-gated door
// app/actions/vendors-kernel.ts (tenant + users.id from the session) — the same vendor_assignments + vendor_jobs writes with the
// tenant stamp, the VENDOR_ASSIGNED_TO_TRANSACTION event, the vendor email, AND the governed second-look referral this copy
// never raised. The one thing this copy had that the survivor lacks: its vendor email went through dispatchEmail (the outbound
// sink — suppression read + ledger) while the survivor calls the raw sendEmail under egress-send-guard's reviewed
// "b2b-transactional" class. That move spans the guard's allowlist, so it is filed as an exact diff (lane 155B2 notes,
// Outside-lane requests) rather than half-done here.

export async function createVendorBookingWithKernelEvent(data: {
  vendorId: string
  transactionId: string
  serviceType: string
  scheduledDate: string
  cost?: number
  notes?: string
}) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error("Not authenticated")
  // wave 159 (159F6): the staff-seat floor — a client or vendor seat is refused before any read, write or send
  const seat = await requireStaffCaller()
  if (!seat.ok && seat.reason !== "no_brokerage") throw new Error(seat.error)

  const { data: profile } = await supabase
    .from("users")
    .select("brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  if (!profile?.brokerage_id) throw new Error("Your account is not linked to a brokerage yet — ask an admin to assign you one.")

  // Verify vendor + transaction belong to caller's brokerage before any
  // inserts or vendor-email fan-out.
  const [{ data: vendorRow }, { data: txRow }] = await Promise.all([
    supabase.from("vendors").select("brokerage_id").eq("id", data.vendorId).maybeSingle(),
    supabase.from("transactions").select("brokerage_id").eq("id", data.transactionId).maybeSingle(),
  ])
  if (!vendorRow || vendorRow.brokerage_id !== profile.brokerage_id) {
    throw new Error("Forbidden: vendor not in your brokerage")
  }
  if (!txRow || txRow.brokerage_id !== profile.brokerage_id) {
    throw new Error("Forbidden: transaction not in your brokerage")
  }

  // Create booking
  const { data: booking, error } = await supabase
    .from("vendor_bookings")
    .insert({
      vendor_id: data.vendorId,
      transaction_id: data.transactionId,
      brokerage_id: profile?.brokerage_id,
      service_type: data.serviceType,
      scheduled_date: data.scheduledDate,
      cost: data.cost,
      notes: data.notes,
      status: "booked",
      booked_by: user.id,
      booked_at: new Date().toISOString(),
    })
    .select()
    .maybeSingle()

  if (error) throw error

  // Emit kernel event — audit row + reactor.
  await emitKernelEvent({
    brokerageId: profile?.brokerage_id ?? null,
    event: KernelEvent.VENDOR_BOOKING_CREATED,
    entityType: "vendor_booking",
    entityId: booking.id,
    transactionId: data.transactionId,
    actorUserId: user.id,
    metadata: {
      vendor_id: data.vendorId,
      transaction_id: data.transactionId,
      service_type: data.serviceType,
      scheduled_date: data.scheduledDate,
    },
  })

  // Auto-email vendor with booking details (fire and forget).
  ;(async () => {
    try {
      const { data: vendor } = await supabase
        .from("vendors")
        .select("name, email")
        .eq("id", data.vendorId)
        .maybeSingle()

      if (!vendor?.email) return

      const { data: txn } = await supabase
        .from("transactions")
        .select("property_address, city:property_city, state:property_state, close_date")
        .eq("id", data.transactionId)
        .maybeSingle()

      const propertyLine = txn?.property_address
        ? `${txn.property_address}${txn.city ? `, ${txn.city}` : ""}${txn.state ? `, ${txn.state}` : ""}`
        : "(property address pending)"
      const closeDateLine = txn?.close_date
        ? new Date(txn.close_date).toLocaleDateString()
        : "TBD"
      const scheduledLine = data.scheduledDate
        ? new Date(data.scheduledDate).toLocaleString()
        : "Will be coordinated separately"
      const costLine = typeof data.cost === "number"
        ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(data.cost)
        : "Quote pending"

      const subject = `New booking: ${data.serviceType} for ${propertyLine}`
      const html = `<!DOCTYPE html><html><body style="font-family:system-ui,sans-serif;background:#f9fafb;padding:32px 0">
        <table width="560" style="margin:0 auto;background:#fff;border-radius:8px;overflow:hidden">
          <tr><td style="padding:20px;background:#1f2937;color:#fff">
            <h2 style="margin:0">New booking confirmed</h2>
            <p style="margin:4px 0 0;opacity:.85;font-size:13px">Hi ${vendor.name ?? "there"},</p>
          </td></tr>
          <tr><td style="padding:20px">
            <p style="margin:0 0 12px;font-size:14px">A new <strong>${data.serviceType}</strong> booking has been created for you.</p>
            <table style="width:100%;font-size:13px">
              <tr><td style="padding:6px 0;color:#6b7280;width:140px">Property</td><td>${propertyLine}</td></tr>
              <tr><td style="padding:6px 0;color:#6b7280">Scheduled</td><td>${scheduledLine}</td></tr>
              <tr><td style="padding:6px 0;color:#6b7280">Close date</td><td>${closeDateLine}</td></tr>
              <tr><td style="padding:6px 0;color:#6b7280">Cost</td><td>${costLine}</td></tr>
              ${data.notes ? `<tr><td style="padding:6px 0;color:#6b7280;vertical-align:top">Notes</td><td>${data.notes.replace(/</g, "&lt;")}</td></tr>` : ""}
            </table>
            <p style="margin:16px 0 0;font-size:13px">View and confirm in your vendor portal.</p>
          </td></tr>
        </table></body></html>`

      const fromEmail = process.env.SENDGRID_FROM_EMAIL ?? "noreply@vip-re.com"
      await dispatchEmail({
        brokerageId: profile?.brokerage_id ?? "",
        userId: user.id,
        systemSource: "vendor_booking",
        // WAVE 159 (159I, owner OC-27): the platform address sends as the COMPANY (VIPAgents.ai), never as the unnamed product.
        from: `${(await import("@/lib/kernel/compliance/consent-component")).PLATFORM_CONTROLLER_NAME} <${fromEmail}>`,
        to: vendor.email,
        subject,
        html,
        channelPurpose: "transactional",
      })
    } catch (err: any) {
      console.error("[vendor-marketplace] booking auto-email failed:", err?.message)
    }
  })()

  // Revalidate inside function to avoid module-level server dependency
  const { revalidatePath } = await import("next/cache")
  revalidatePath(`/dashboard/transactions/${data.transactionId}`)
  revalidatePath("/dashboard/vendors")
  return booking
}

export async function getAssignedVendorsForTransaction(transactionId: string) {
  const supabase = await createClient()

  // Auth gate — was previously open and leaked vendor contact info +
  // job costs for any transaction.
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []
  const { data: u } = await supabase
    .from("users").select("brokerage_id").eq("id", user.id).maybeSingle()
  if (!u?.brokerage_id) return []

  const { data: tx } = await supabase
    .from("transactions").select("brokerage_id").eq("id", transactionId).maybeSingle()
  if (!tx || tx.brokerage_id !== u.brokerage_id) return []

  const { data: assignments, error } = await supabase
    .from("vendor_assignments")
    .select(`
      id,
      vendor_id,
      assignment_type,
      scheduled_date,
      status,
      vendors:vendor_id(id, name, category, phone, email),
      vendor_jobs!vendor_jobs_assignment_id_fkey(id, job_title, status, cost_estimate, cost_actual)
    `)
    .eq("transaction_id", transactionId)
    .eq("brokerage_id", u.brokerage_id)
    .order("scheduled_date", { ascending: false, nullsFirst: false })

  if (error) throw error
  return assignments || []
}

export async function getAgentAssignedVendors(limit: number = 50) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const { data: agent } = await supabase
    .from("agents")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle()

  let query = supabase
    .from("vendor_assignments")
    .select(`
      id,
      transaction_id,
      vendor_id,
      assignment_type,
      scheduled_date,
      status,
      transactions:transaction_id(id, property_address),
      vendors:vendor_id(id, name, category)
    `)

  if (agent) {
    query = query.eq("assigned_by_agent_id", agent.id)
  } else {
    // Fallback: return empty if no agent row found
    return []
  }

  const { data: assignments } = await query
    .order("scheduled_date", { ascending: false, nullsFirst: false })
    .limit(limit)

  return assignments || []
}
