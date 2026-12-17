import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import Link from "next/link"
import { resolvePortalLayouts } from "@/lib/kernel/portal"
import { Card, CardContent, CardHeader, CardTitle } from "@/app/components/ui/card"
import { Button } from "@/app/components/ui/button"
import { Badge } from "@/app/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { NetSheetCalculator } from "@/components/portal/NetSheetCalculator"
import { InteractiveNetSheet } from "@/components/features/offers/interactive-net-sheet"
import { recordSellerView } from "@/app/actions/seller-offers"
import { getSellerOffers, getSellerNetSheetInputs, getSellerOfferComparison } from "@/app/actions/portal-seller"
import { CheckCircle2, Clock, FileText, ArrowLeft, PartyPopper, DollarSign, Calendar, Home } from "lucide-react"
import { cn } from "@/lib/utils"
import { usdOrNAOnNullish, priceOrPendingReview } from "@/lib/format/money"
// ONE earnest-AMOUNT formatter (wave 26). lib/transactions/earnest-terms.ts exists
// to keep the earnest DEPOSIT (currency) and the earnest DUE DATE (a calendar
// date) typed apart after the round-28 correction where the amount was fed into
// the date slot. Its display half had no caller, so this page hand-rolled
// `$${(offer.earnest_money || 0).toLocaleString()}` — which renders a MISSING
// amount as "$0", the fabricated zero the rest of that module refuses. The
// formatter returns an em dash for null: an absent figure reads as absent.
import { formatEarnestAmount } from "@/lib/transactions/earnest-terms"
import { SignatureStatusBadge } from "@/app/components/shared/SignatureStatusBadge"
import { OfferDecisionButtons } from "@/components/portal/offer-decision-buttons"
import { EsignStatusTracker } from "@/app/components/forms/EsignStatusTracker"

// Buyer offer card component
function OfferCard({ offer, contactId }: { offer: any; contactId: string }) {
  const status = STATUS_CONFIG[offer.status] || STATUS_CONFIG.draft
  const address = offer.listing?.address || offer.listing?.property_address || "Property"
  const listPrice = offer.listing?.list_price

  return (
    <Card className="hover:border-primary/50 transition-colors">
      <CardContent className="p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="h-12 w-12 rounded-lg bg-muted flex items-center justify-center shrink-0">
              <Home className="h-6 w-6 text-muted-foreground" />
            </div>
            <div className="space-y-1">
              <h3 className="font-semibold">{address}</h3>
              <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                <span className="flex items-center gap-1">
                  <DollarSign className="h-3.5 w-3.5" />
                  {priceOrPendingReview(offer.offer_price)}
                </span>
                {listPrice && offer.offer_price && (
                  <span className={cn(
                    offer.offer_price > listPrice ? "text-green-600" : "text-amber-600"
                  )}>
                    {offer.offer_price > listPrice ? "+" : ""}
                    {(((offer.offer_price - listPrice) / listPrice) * 100).toFixed(1)}% vs list
                  </span>
                )}
                <span className="flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" />
                  {new Date(offer.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                </span>
              </div>
              {offer.expiration_date && new Date(offer.expiration_date) > new Date() && (
                <p className="text-xs text-amber-600">
                  Expires: {new Date(offer.expiration_date).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <Badge variant="secondary" className={cn("shrink-0", status.color)}>
              {status.label}
            </Badge>
            {(offer.esign_status || offer.esign_sent_at) && (
              <SignatureStatusBadge
                esignStatus={offer.esign_status}
                esignProvider={offer.esign_provider}
                esignSentAt={offer.esign_sent_at}
                esignCompletedAt={offer.esign_completed_at}
                buyerSignedAt={offer.buyer_signed_at}
                compact
              />
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

// Status badge config
const STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  draft: { label: "Draft", color: "bg-gray-100 text-gray-700" },
  submitted: { label: "Submitted", color: "bg-blue-100 text-blue-800" },
  pending: { label: "Pending", color: "bg-amber-100 text-amber-800" },
  under_review: { label: "Under Review", color: "bg-purple-100 text-purple-800" },
  countered: { label: "Countered", color: "bg-purple-100 text-purple-800" },
  accepted: { label: "Accepted", color: "bg-green-100 text-green-800" },
  rejected: { label: "Rejected", color: "bg-red-100 text-red-800" },
  expired: { label: "Expired", color: "bg-slate-100 text-slate-600" },
  withdrawn: { label: "Withdrawn", color: "bg-slate-100 text-slate-600" },
}

// `formatCurrency` — same-body census, round 4 (2026-09-09, lane FC):
// DELETED, byte-identical to lib/format/money.ts `usdOrNAOnNullish`
// (imported above).

/**
 * THE INTERACTIVE NET SHEET, ON THE SELLER'S SCREEN (wave 12, R4b).
 *
 * `app/components/features/offers/interactive-net-sheet.tsx` has always declared
 * itself "reusable by the seller portal (read-only mode via `readOnly`)" and has
 * always taken the prop — and its only importer was the AGENT's offer view. This
 * is the wire. It sits ALONGSIDE `NetSheetCalculator`, which is a different
 * thing and stays: the calculator is the seller's single-offer what-if they
 * drive with sliders; this ranks every RELEASED offer by what the seller
 * actually keeps after costs, which is the number that decides the deal.
 *
 * The commission provenance travels with it. On the agent's page a defaulted
 * rate is labelled as an estimate rather than presented as the agreed rate; the
 * seller's screen is where that honesty matters most, so the same banner renders
 * here from the same resolver.
 */
function SellerInteractiveNetSheet({
  inputs,
}: {
  inputs: Awaited<ReturnType<typeof getSellerNetSheetInputs>>
}) {
  if (inputs.error) {
    return (
      <Card className="border-amber-200 bg-amber-50">
        <CardContent className="py-4 text-sm text-amber-900">
          The interactive net sheet could not be loaded: {inputs.error}. Nothing below is missing because you have no
          offers — the figures simply could not be read.
        </CardContent>
      </Card>
    )
  }
  if (!inputs.costs || inputs.offers.length === 0) return null

  return (
    <div className="space-y-2">
      <div
        className={cn(
          "flex items-center gap-2 text-xs rounded px-3 py-2 border",
          inputs.commission?.isEstimate
            ? "text-amber-800 bg-amber-50 border-amber-200"
            : "text-blue-700 bg-blue-50 border-blue-200",
        )}
      >
        {inputs.commission?.isEstimate ? "⚠ Commission is an estimate — " : "Commission per listing agreement — "}
        {inputs.commission?.label}
        {inputs.commission && !inputs.commission.isFlatFee && ` (${(inputs.commission.rate * 100).toFixed(2)}% total)`}
      </div>
      <InteractiveNetSheet
        listingAddress={inputs.listingAddress}
        offers={inputs.offers}
        initialCosts={inputs.costs}
        closingCostSection={inputs.closingCostSection}
        readOnly
      />
      <p className="text-xs text-muted-foreground">
        Read-only: these are your agent&apos;s working assumptions. Ask them to adjust the payoff, taxes or HOA with you
        and this will update.
      </p>
    </div>
  )
}

export default async function OffersPage({ params }: { params: Promise<{ contactId: string }> }) {
  const { contactId } = await params
  const supabase = await createClient()

  // Check portal view
  // The KERNEL's layouts (wave 94). A dual client's PRIMARY layout is seller, so this page
  // shows the offers on their home; their own buyer offers are on the Buy tab of the home.
  const portalLayouts = await resolvePortalLayouts(supabase, { contactId })

  // Get contact
  const { data: contact, error: contactError } = await supabase
    .from("contacts")
    .select("id, first_name, last_name, contact_type")
    .eq("id", contactId)
    .maybeSingle()

  if (!contact || contactError) {
    redirect("/portal?error=contact_not_found")
  }

  // BUYER VIEW: Show offers the buyer has submitted (using canonical offer_price)
  if (portalLayouts.primary === "buyer") {
    // offers → listings carries a SINGLE FK (offers_listing_id_fkey), so this embed is
    // unambiguous and needs no hint — but the error still has to be checked, because
    // supabase-js resolves a failure and an unchecked read shows a buyer "no offers".
    const { data: buyerOffers, error: buyerOffersError } = await supabase
      .from("offers")
      .select("id, listing_id, transaction_id, offer_price, status, created_at, expiration_date:response_deadline, esign_status, esign_provider, esign_sent_at, esign_completed_at, buyer_signed_at, listing:listings(id, address, list_price)")
      .eq("contact_id", contactId)
      .order("created_at", { ascending: false })

    if (buyerOffersError) {
      return (
        <div className="space-y-6">
          <h1 className="text-3xl font-bold">Your Offers</h1>
          <Card>
            <CardContent className="py-12 text-center">
              <Clock className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-lg font-semibold mb-2">We couldn&apos;t load your offers</h3>
              <p className="text-muted-foreground">Please refresh in a moment, or contact your agent.</p>
            </CardContent>
          </Card>
        </div>
      )
    }

    const offers = buyerOffers ?? []
    const acceptedOffer = offers.find((o) => o.status === "accepted")
    const activeOffers = offers.filter((o) => ["submitted", "pending", "under_review", "countered"].includes(o.status))
    const pastOffers = offers.filter((o) => ["accepted", "rejected", "expired", "withdrawn"].includes(o.status))

    return (
      <div className="space-y-6">
        {/* Header */}
        <div>
          <Button variant="ghost" size="sm" className="mb-2" asChild>
            <Link href={`/portal/${contactId}`}>
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back to Dashboard
            </Link>
          </Button>
          <h1 className="text-3xl font-bold">Your Offers</h1>
          <p className="text-muted-foreground mt-1">Track the status of offers you have submitted</p>
        </div>

        {/* Accepted Offer Banner */}
        {acceptedOffer && (
          <Card className="bg-green-50 border-green-200">
            <CardContent className="py-6">
              <div className="flex items-start gap-4">
                <PartyPopper className="h-8 w-8 text-green-600 shrink-0" />
                <div className="space-y-2">
                  <h3 className="text-lg font-semibold text-green-800">
                    Congratulations! Your offer was accepted!
                  </h3>
                  <p className="text-green-700">
                    {((acceptedOffer.listing as any)?.address || (acceptedOffer.listing as any)?.property_address) || "Property"} - {priceOrPendingReview(acceptedOffer.offer_price)}
                  </p>
                  <Button className="bg-green-600 hover:bg-green-700" asChild>
                    <Link href={`/portal/${contactId}/journey`}>
                      View Your Transaction Journey
                    </Link>
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* E-sign status tracker — shown when any offer has an active esign envelope */}
        {offers.some((o: any) => o.esign_status && o.esign_status !== "completed" && o.transaction_id) && (
          <EsignStatusTracker
            transactionId={offers.find((o: any) => o.esign_status && o.esign_status !== "completed" && o.transaction_id)!.transaction_id}
            compact={false}
          />
        )}

        {/* Tabs for filtering */}
        <Tabs defaultValue="all" className="space-y-4">
          <TabsList>
            <TabsTrigger value="all">All ({offers.length})</TabsTrigger>
            <TabsTrigger value="active">Active ({activeOffers.length})</TabsTrigger>
            <TabsTrigger value="past">Past ({pastOffers.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="all" className="space-y-3">
            {offers.length === 0 ? (
              <Card>
                <CardContent className="py-12 text-center">
                  <FileText className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                  <h3 className="text-lg font-semibold mb-2">No offers yet</h3>
                  <p className="text-muted-foreground">
                    When you find a home and submit an offer, it will appear here
                  </p>
                </CardContent>
              </Card>
            ) : (
              offers.map((offer: any) => (
                <OfferCard key={offer.id} offer={offer} contactId={contactId} />
              ))
            )}
          </TabsContent>

          <TabsContent value="active" className="space-y-3">
            {activeOffers.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center">
                  <p className="text-muted-foreground">No active offers</p>
                </CardContent>
              </Card>
            ) : (
              activeOffers.map((offer: any) => (
                <OfferCard key={offer.id} offer={offer} contactId={contactId} />
              ))
            )}
          </TabsContent>

          <TabsContent value="past" className="space-y-3">
            {pastOffers.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center">
                  <p className="text-muted-foreground">No past offers</p>
                </CardContent>
              </Card>
            ) : (
              pastOffers.map((offer: any) => (
                <OfferCard key={offer.id} offer={offer} contactId={contactId} />
              ))
            )}
          </TabsContent>
        </Tabs>
      </div>
    )
  }

  // SELLER VIEW: Original logic for receiving offers on listing
  let listing: any = null
  let offers: any[] = []

  // contacts ↔ listings carries TWO FKs (listings_contact_id_fkey,
  // listings_seller_contact_id_fkey), so the bare `listings(*)` was ambiguous and
  // PostgREST refused the ENTIRE request (PGRST201). supabase-js resolves that, so
  // `contactWithListings` was null and every seller hit the "No listing found" card
  // below — the whole seller offer surface was unreachable.
  // Named seller_contact_id: this is the SELLER VIEW (see the branch above), the
  // listing is the home this contact is selling, and seller_contact_id is the column
  // the listing rails write (listing-lifecycle-core.ts, present-to-seller.ts,
  // kernel-bridges.ts); legacy listings.contact_id is unset.
  // Embed names the columns read below (no `*` inside an embed, #214).
  const { data: contactWithListings, error: contactWithListingsError } = await supabase
    .from("contacts")
    .select("*, listings!listings_seller_contact_id_fkey(id, address, city, state, list_price, status, brokerage_id)")
    .eq("id", contactId)
    .maybeSingle()

  // Check the error: an unchecked read reports a refusal as an absence, so a broken
  // query and a genuinely listing-less seller told the same story.
  if (contactWithListingsError) {
    return (
      <div className="space-y-6">
        <h2 className="text-3xl font-bold">Offers</h2>
        <Card>
          <CardContent className="py-12 text-center">
            <Clock className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-semibold mb-2">We couldn&apos;t load your listing</h3>
            <p className="text-muted-foreground">Please refresh in a moment, or contact your agent.</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (!contactWithListings?.listings || contactWithListings.listings.length === 0) {
    return (
      <div className="space-y-6">
        <h2 className="text-3xl font-bold">Offers</h2>
        <Card>
          <CardContent className="py-12 text-center">
            <Clock className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-semibold mb-2">No listing found</h3>
            <p className="text-muted-foreground">You need an active listing to receive offers</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  listing = contactWithListings.listings[0]

  // NEGOTIATION CONTEXT — the brokerage's OWN closed-deal accept-vs-ask band
  // for this ZIP (honest-null on thin samples; aggregate only, no PII).
  let negotiationLine: string | null = null
  let momentumLine: string | null = null
  const futureLensLines: string[] = []
  try {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { loadNegotiationContext, composeSellerBandLine, composeMomentumLine, zipFromAddress } = await import("@/lib/intelligence/negotiation-bands")
    if (listing?.brokerage_id) {
      const svc = createServiceClient()
      const ctx = await loadNegotiationContext(svc, listing.brokerage_id, listing.address ?? null)
      negotiationLine = composeSellerBandLine(ctx.band)
      momentumLine = composeMomentumLine(ctx.momentum)

      const zip = zipFromAddress(listing.address ?? null)
      if (zip) {
        // COLD START (owner: a new solo agent holds no closed history) + FUTURE
        // LENS — both ride FREE public records (Census + OSINT permits).
        const { loadFutureLensSignals, composeFutureLens, composeColdStartBandLine } = await import("@/lib/intelligence/neighborhood-future-lens")
        const signals = await loadFutureLensSignals(svc, zip, listing.city ?? null, listing.state ?? null)
        if (!negotiationLine) negotiationLine = composeColdStartBandLine(signals.appreciation)
        futureLensLines.push(...composeFutureLens(signals).signals)
      }
    }
  } catch { /* context is best-effort — the page stands without it */ }

  // Check for recent unacknowledged offer notifications (last 48h)
  // activities has no acknowledged_at column — filter by created_at window only
  const fortyEightHoursAgo = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString()
  const { data: recentOfferActivities } = await supabase
    .from("activities")
    .select("id, title, description, created_at, notes")
    .eq("contact_id", contactId)
    .eq("activity_type", "portal_offer_notification")
    .gte("created_at", fortyEightHoursAgo)
    .order("created_at", { ascending: false })
    .limit(5)

  // ONE READER for the seller's offers: app/actions/portal-seller.ts:getSellerOffers.
  // This used to be an inline `select("*, buyer:contacts(*)")` — the buyer's
  // ENTIRE contact record pulled for a card that renders their first name — and
  // `select("*")` silently hid three column-name mismatches below
  // (offer.close_date, offer.expires_at, listing.price do not exist), which is
  // why the closing date read "TBD" and the vs-asking figure was NaN. The action
  // selects real columns, aliases them to the names this page renders, and
  // narrows the buyer to first name + last initial for a portal (seller) caller.
  const sellerOfferResult = await getSellerOffers(contactId)
  const sellerOffersLoadError = sellerOfferResult.error
  const listPrice = sellerOfferResult.listPrice ?? listing.list_price ?? null
  // THE RELEASE GATE (wave 12, R4a). `presented_to_seller_at` is stamped only by
  // app/actions/offers/present-to-seller.ts:presentOfferToSeller — the listing
  // agent approving this offer for this seller. NULL means it must not be here.
  // getSellerOffers already applies this for a seller's own session; repeating it
  // on the render means an agent PREVIEWING this page sees exactly what the
  // seller sees, and a future caller of that reader cannot widen this screen by
  // accident. Status stays a separate, weaker filter — it is not the gate, and
  // it never was: `offers.status` carries no CHECK constraint, so an inbound row
  // written as "submitted" would otherwise be on this screen before any agent
  // had opened it.
  offers = (sellerOfferResult.offers ?? [])
    .filter((o: any) => !!o.presented_to_seller_at)
    .filter((o: any) => ["pending", "submitted", "under_review", "countered"].includes(o.status))

  // Both are read once, in parallel, and only when there is something released.
  const [netSheetInputs, persistedComparison] = offers.length > 0
    ? await Promise.all([getSellerNetSheetInputs(contactId), getSellerOfferComparison(contactId)])
    : [null, null]

  // SELLER VIEWED. `offers.seller_viewed_at` is what the agent-side offers
  // manager reads to say "your seller has seen this offer", and
  // app/actions/seller-offers.ts:recordSellerView is its only writer — which
  // nothing called, so the column was permanently NULL and the agent's
  // "not yet viewed" badge was a constant, not a fact. This IS the moment it
  // describes: the seller is looking at their offers right now. The action
  // re-verifies the caller (seller-self or agent in the listing's brokerage)
  // and only stamps rows that are still unviewed.
  if (offers.length > 0) {
    await recordSellerView(listing.id).catch(() => {
      /* the stamp is telemetry — it must never stop a seller seeing their offers */
    })
  }

  if (!offers || offers.length === 0) {
    return (
      <div className="space-y-6">
        <h2 className="text-3xl font-bold">Offers</h2>
        {recentOfferActivities && recentOfferActivities.length > 0 && (
          <div className="rounded-xl border-2 border-green-400 bg-green-50 p-5">
            <div className="flex items-center gap-3">
              <div className="bg-green-500 rounded-full p-2 shrink-0">
                <PartyPopper className="h-6 w-6 text-white" />
              </div>
              <div>
                <p className="text-lg font-bold text-green-900">
                  You have {recentOfferActivities.length} new offer{recentOfferActivities.length > 1 ? "s" : ""}!
                </p>
                <p className="text-sm text-green-700">
                  Your agent is reviewing and will present the details to you.
                </p>
              </div>
            </div>
            <p className="text-xs text-green-600 mt-2">
              Your agent will reach out soon to discuss terms and next steps.
            </p>
          </div>
        )}
        <Card>
          <CardContent className="py-12 text-center">
            <Clock className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            {/* A refused read must not be shown as "no offers" — supabase-js
                resolves a denied query, so an empty list and a failure look
                identical unless the error is carried through and said out loud. */}
            {sellerOffersLoadError ? (
              <>
                <h3 className="text-lg font-semibold mb-2">Could not load your offers</h3>
                <p className="text-muted-foreground">{sellerOffersLoadError}</p>
              </>
            ) : (
              <>
                <h3 className="text-lg font-semibold mb-2">No offers yet</h3>
                <p className="text-muted-foreground">When you receive offers, they will appear here</p>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    )
  }

  // Single offer view (using canonical offer_price)
  if (offers.length === 1) {
    const offer = offers[0]
    const contingencies =
      typeof offer.contingencies === "string" ? JSON.parse(offer.contingencies || "{}") : offer.contingencies || {}
    // listPrice comes from getSellerOffers (listings.list_price). `listing.price`
    // is not a column — this computed NaN and rendered "NaN% below asking".
    const priceVsList = listPrice ? ((offer.offer_price - listPrice) / listPrice) * 100 : null

    return (
      <div className="space-y-6">
        <h2 className="text-3xl font-bold">Your Offer</h2>

        {recentOfferActivities && recentOfferActivities.length > 0 && (
          <div className="rounded-xl border-2 border-green-400 bg-green-50 p-5">
            <div className="flex items-center gap-3">
              <div className="bg-green-500 rounded-full p-2 shrink-0">
                <PartyPopper className="h-6 w-6 text-white" />
              </div>
              <div>
                <p className="text-lg font-bold text-green-900">
                  You have {recentOfferActivities.length} new offer{recentOfferActivities.length > 1 ? "s" : ""}!
                </p>
                <p className="text-sm text-green-700">
                  Your agent has released it below, with the interactive net sheet.
                </p>
              </div>
            </div>
            <p className="text-xs text-green-600 mt-2">
              Your agent will reach out soon to discuss terms and next steps.
            </p>
          </div>
        )}

        <Card className="border-blue-200 bg-blue-50">
          <CardContent className="p-4">
            <p className="text-sm font-semibold text-blue-900">Your Offer Posture</p>
            <div className="grid grid-cols-3 gap-3 mt-3 text-center">
              <div>
                <p className="text-2xl font-bold text-blue-900">1</p>
                <p className="text-xs text-blue-700">Total Offers</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-green-700">
                  {priceOrPendingReview(offer.offer_price)}
                </p>
                <p className="text-xs text-blue-700">Highest Offer</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-blue-900">1</p>
                <p className="text-xs text-blue-700">Awaiting Response</p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground mt-3 text-center">
              Your agent will guide you through each offer. This is a summary only.
            </p>
          </CardContent>
        </Card>

        <div className="grid md:grid-cols-2 gap-6">
          {/* Offer Details */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between">
                {/* `contacts` has no `name` column — first_name/last_name are the
                    real ones. getSellerOffers narrows a portal caller's view to
                    first name + last initial. */}
                <span>Offer from {[offer.buyer?.first_name, offer.buyer?.last_name].filter(Boolean).join(" ") || "Buyer A"}</span>
                {offer.expires_at && (
                  <Badge variant="outline">
                    Expires in{" "}
                    {Math.max(0, Math.floor((new Date(offer.expires_at).getTime() - Date.now()) / (1000 * 60 * 60)))}h
                  </Badge>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <div className="text-4xl font-bold text-green-600 mb-1">
                  {priceOrPendingReview(offer.offer_price)}
                </div>
                <div className="text-sm text-muted-foreground">
                  {priceVsList === null
                    ? "No asking price on file to compare against"
                    : priceVsList > 0
                      ? `${priceVsList.toFixed(1)}% above asking`
                      : `${Math.abs(priceVsList).toFixed(1)}% below asking`}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-sm text-muted-foreground">Financing</p>
                  <Badge>{offer.financing_type || "Financing not specified"}</Badge>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Earnest Money</p>
                  <p className="font-semibold">{formatEarnestAmount(offer.earnest_money)}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Down Payment</p>
                  <p className="font-semibold">{offer.down_payment_percent || 20}%</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Closing Date</p>
                  <p className="font-semibold">
                    {offer.close_date ? new Date(offer.close_date).toLocaleDateString() : "TBD"}
                  </p>
                </div>
              </div>

              <div>
                <p className="text-sm text-muted-foreground mb-2">Contingencies:</p>
                <div className="space-y-2">
                  {contingencies.inspection && (
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-orange-600" />
                      <span className="text-sm">Inspection ({contingencies.inspectionDays || 10} days)</span>
                    </div>
                  )}
                  {contingencies.appraisal && (
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-orange-600" />
                      <span className="text-sm">Appraisal</span>
                    </div>
                  )}
                  {contingencies.financing && (
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-orange-600" />
                      <span className="text-sm">Financing ({contingencies.financingDays || 21} days)</span>
                    </div>
                  )}
                  {!contingencies.inspection && !contingencies.appraisal && !contingencies.financing && (
                    <p className="text-sm text-muted-foreground">No contingencies</p>
                  )}
                </div>
              </div>

              {(negotiationLine || futureLensLines.length > 0) && (
                <div className="rounded-md border border-blue-200 bg-blue-50 dark:bg-blue-950/20 p-3 text-sm text-blue-900 dark:text-blue-200 space-y-2">
                  {negotiationLine && <p>{negotiationLine}</p>}
                  {momentumLine && <p>{momentumLine}</p>}
                  {futureLensLines.map((l, i) => <p key={i}>{l}</p>)}
                </div>
              )}

              <div className="pt-4">
                <OfferDecisionButtons contactId={contactId} offerId={offer.id} kind="seller" />
              </div>
            </CardContent>
          </Card>

          {/* Net Sheet Calculator using canonical offer_price.
              `listings` has no mortgage_balance column — the old
              `listing.mortgage_balance || 0` was reading undefined, so this is
              the same 0 with the fiction removed; the seller enters their real
              payoff in the calculator itself. WAVE 158 (158F follow-up): the
              payoff is UNKNOWN here, so it is passed as null (not provided) —
              a 0 printed "-$0 mortgage payoff" on every seller's sheet. */}
          <NetSheetCalculator
            offerPrice={offer.offer_price || 0}
            listPrice={listPrice || 0}
            currentMortgageBalance={null}
            propertyAddress={listing.address || ""}
            state={listing.state ?? null}
          />
        </div>

        {/* The agent's net-proceeds breakdown for THIS offer, read-only. The
            calculator above is the seller's own what-if; this is the line-by-line
            the agent is working from, so the two screens quote one set of costs. */}
        {netSheetInputs && <SellerInteractiveNetSheet inputs={netSheetInputs} />}
      </div>
    )
  }

  // Multiple offers view.
  //
  // THE COMPARISON IS READ, NOT RECOMPUTED (wave 12, R4c). This used to call
  // analyzeMultipleOffers(listing.id, "") on EVERY page load — re-burning paid
  // inference on each refresh, and, for an actual seller, never returning
  // anything at all: that action authenticates through a brokerage-staff gate a
  // portal contact cannot pass, so the "AI Analysis" card was permanently blank
  // for the only person it was written for. The comparison the agent generated is
  // persisted; getSellerOfferComparison reads that row back behind the portal's
  // own authorization and reports honestly when it does not line up with the
  // offers this seller is allowed to see.

  // Net-to-you insight: the highest offer isn't always the most money in the seller's pocket.
  const offersWithNet = offers.filter((o: any) => o.seller_net_estimate != null)
  const topNetOffer = offersWithNet.length
    ? offersWithNet.reduce((a: any, b: any) => ((b.seller_net_estimate ?? 0) > (a.seller_net_estimate ?? 0) ? b : a))
    : null
  const topPriceOffer = offers.length
    ? offers.reduce((a: any, b: any) => ((b.offer_price ?? 0) > (a.offer_price ?? 0) ? b : a), offers[0])
    : null
  const netBeatsPrice = !!(topNetOffer && topPriceOffer && topNetOffer.id !== topPriceOffer.id)

  return (
    <div className="space-y-6">
      <h2 className="text-3xl font-bold">Compare Offers ({offers.length})</h2>

      {recentOfferActivities && recentOfferActivities.length > 0 && (
        <div className="rounded-xl border-2 border-green-400 bg-green-50 p-5">
          <div className="flex items-center gap-3">
            <div className="bg-green-500 rounded-full p-2 shrink-0">
              <PartyPopper className="h-6 w-6 text-white" />
            </div>
            <div>
              <p className="text-lg font-bold text-green-900">
                You have {recentOfferActivities.length} new offer{recentOfferActivities.length > 1 ? "s" : ""}!
              </p>
              <p className="text-sm text-green-700">
                Your agent has released them below, with the full comparison and net sheet.
              </p>
            </div>
          </div>
          <p className="text-xs text-green-600 mt-2">
            Your agent will reach out soon to discuss terms and next steps.
          </p>
        </div>
      )}

      {offers.length > 0 && (
        <Card className="border-blue-200 bg-blue-50">
          <CardContent className="p-4">
            <p className="text-sm font-semibold text-blue-900">Your Offer Posture</p>
            <div className="grid grid-cols-3 gap-3 mt-3 text-center">
              <div>
                <p className="text-2xl font-bold text-blue-900">{offers.length}</p>
                <p className="text-xs text-blue-700">Total Offers</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-green-700">
                  {Math.max(...offers.map((o: any) => o.offer_price || 0)).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })}
                </p>
                <p className="text-xs text-blue-700">Highest Offer</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-blue-900">
                  {offers.filter((o: any) => o.status === "pending").length}
                </p>
                <p className="text-xs text-blue-700">Awaiting Response</p>
              </div>
            </div>
            {topNetOffer && (
              <div className="mt-3 rounded-lg border border-green-300 bg-white p-3">
                <p className="text-sm font-semibold text-green-900">
                  Most money in your pocket: {usdOrNAOnNullish(topNetOffer.seller_net_estimate)} <span className="font-normal text-green-700">(net, after costs)</span>
                </p>
                {netBeatsPrice && (
                  <p className="text-xs text-green-700 mt-1">
                    💡 The highest offer ({priceOrPendingReview(topPriceOffer.offer_price)}) isn&apos;t the most you&apos;d keep — a different offer nets you more after commission, payoff, and fees. Your agent will walk you through why.
                  </p>
                )}
              </div>
            )}
            <p className="text-xs text-muted-foreground mt-3 text-center">
              Your agent will guide you through each offer. This is a summary only.
            </p>
          </CardContent>
        </Card>
      )}

      {/* THE FULL COMPARISON — the one the agent generated, read back from where
          it was persisted. Never regenerated here, and never shown at all when it
          reaches offers this seller has not been released. */}
      {persistedComparison?.error && (
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="py-4 text-sm text-amber-900">
            Your agent&apos;s full comparison could not be loaded: {persistedComparison.error}. That is a read failure,
            not an empty comparison — the table below still shows the terms of each offer.
          </CardContent>
        </Card>
      )}

      {persistedComparison?.coverage === "withheld" && (
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="py-4 text-sm text-amber-900">
            Your agent has a full comparison in progress that includes an offer they have not walked you through yet, so
            it is not shown here. Ask them to release it and it will appear.
          </CardContent>
        </Card>
      )}

      {persistedComparison?.coverage === "none" && !persistedComparison.error && (
        <Card className="border-blue-200 bg-blue-50">
          <CardContent className="py-4 text-sm text-blue-900">
            Your agent has not generated the full side-by-side comparison for these offers yet. The table below is the
            headline terms only — it is not the complete analysis.
          </CardContent>
        </Card>
      )}

      {persistedComparison && (persistedComparison.coverage === "exact" || persistedComparison.coverage === "stale") && (
        <Card className="border-blue-200 bg-blue-50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <span className="text-2xl">📊</span>
              Your Agent&apos;s Full Comparison
            </CardTitle>
            {persistedComparison.generatedAt && (
              <p className="text-xs text-blue-800">
                Prepared {new Date(persistedComparison.generatedAt).toLocaleString()}
              </p>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {persistedComparison.coverage === "stale" && (
              <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                ⚠ This comparison was prepared before {persistedComparison.missingOfferCount} of the offer
                {persistedComparison.missingOfferCount > 1 ? "s" : ""} now on your screen. Ask your agent to refresh it
                before you decide.
              </p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left">
                    <th className="py-2 font-semibold">Offer</th>
                    <th className="py-2 text-right font-semibold">Price</th>
                    <th className="py-2 text-right font-semibold">Net to you</th>
                    <th className="py-2 text-right font-semibold">Financing</th>
                    <th className="py-2 text-right font-semibold">Down</th>
                    <th className="py-2 text-right font-semibold">Contingencies</th>
                    <th className="py-2 text-right font-semibold">Days to close</th>
                  </tr>
                </thead>
                <tbody>
                  {persistedComparison.rows.map((row) => (
                    <tr key={row.offerId} className="border-b border-border/40">
                      <td className="py-2 font-medium">
                        {row.buyerLabel}
                        {row.isRecommended && (
                          <Badge variant="outline" className="ml-2 text-[10px] text-green-700 border-green-300">
                            your agent&apos;s pick
                          </Badge>
                        )}
                      </td>
                      <td className="py-2 text-right tabular-nums">{usdOrNAOnNullish(row.offerPrice)}</td>
                      <td className="py-2 text-right tabular-nums font-semibold text-green-700">
                        {usdOrNAOnNullish(row.netToSeller)}
                      </td>
                      <td className="py-2 text-right">{row.financingType ?? "Not specified"}</td>
                      <td className="py-2 text-right">
                        {row.downPaymentPercent != null ? `${row.downPaymentPercent}%` : "—"}
                      </td>
                      <td className="py-2 text-right">{row.contingenciesCount ?? "—"}</td>
                      <td className="py-2 text-right">{row.daysToClose ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {persistedComparison.recommendation && (
              <div>
                <p className="font-semibold text-sm mb-1 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-green-600" />
                  What your agent found
                </p>
                <p className="text-sm whitespace-pre-line">{persistedComparison.recommendation}</p>
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Your agent holds the full write-up and will walk you through it. Nothing here is a decision.
            </p>
          </CardContent>
        </Card>
      )}

      {/* THE OFFER DOCUMENTS (wave 94) — what your agent released WITH the offer:
          the contract the buyer's agent sent and anything that came with it. */}
      {(offers.some((o: any) => (o.documents ?? []).length > 0) || sellerOfferResult.documentsError) && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Offer documents</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {sellerOfferResult.documentsError && (
              <p className="text-amber-800">
                The documents your agent shared could not be loaded ({sellerOfferResult.documentsError}). That is a read
                failure, not a missing document — ask your agent for a copy.
              </p>
            )}
            {offers.filter((o: any) => (o.documents ?? []).length > 0).map((o: any) => (
              <div key={o.id}>
                <p className="font-medium">
                  {o.buyer?.first_name ?? "Buyer"} {o.buyer?.last_name ?? ""} — {usdOrNAOnNullish(o.offer_price)}
                </p>
                <ul className="mt-1 list-disc pl-5">
                  {(o.documents as Array<{ id: string; name: string; url: string }>).map((d) => (
                    <li key={d.id}>
                      <a href={d.url} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline">
                        {d.name}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Interactive net sheet — every released offer ranked by what you KEEP. */}
      {netSheetInputs && <SellerInteractiveNetSheet inputs={netSheetInputs} />}

      {/* Headline terms at a glance. Deliberately NOT presented as the complete
          comparison — the card above is that, and when it is missing the notice
          above says so rather than letting this stand in for it silently. */}
      <Card>
        <CardHeader className="pb-0">
          <CardTitle className="text-sm text-muted-foreground">Headline terms at a glance</CardTitle>
        </CardHeader>
        <CardContent className="p-6 overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b">
                <th className="text-left py-3 font-semibold">Feature</th>
                {offers.map((offer, i) => (
                  <th key={offer.id} className="text-center py-3 font-semibold">
                    Offer {String.fromCharCode(65 + i)}
                  </th>
                ))}
                <th className="text-center py-3 font-semibold">Best</th>
              </tr>
            </thead>
            <tbody>
              {/* Offer Price (using canonical offer_price) */}
              <tr className="border-b">
                <td className="py-3">Offer Price</td>
                {offers.map((offer) => (
                  <td key={offer.id} className="text-center py-3">
                    {priceOrPendingReview(offer.offer_price)}
                    {offer.offer_price === Math.max(...offers.map((o: any) => o.offer_price || 0)) && " ⭐"}
                  </td>
                ))}
                <td className="text-center py-3 font-semibold">
                  {String.fromCharCode(
                    65 +
                      offers.findIndex(
                        (o: any) => o.offer_price === Math.max(...offers.map((o: any) => o.offer_price || 0)),
                      ),
                  )}
                </td>
              </tr>
              {/* Financing */}
              <tr className="border-b">
                <td className="py-3">Financing</td>
                {offers.map((offer) => (
                  <td key={offer.id} className="text-center py-3">
                    {offer.financing_type || "Not specified"}
                    {offer.financing_type === "cash" && " ⭐"}
                  </td>
                ))}
                <td className="text-center py-3 font-semibold">
                  {offers.find((o: any) => o.financing_type === "cash")
                    ? String.fromCharCode(65 + offers.findIndex((o: any) => o.financing_type === "cash"))
                    : "-"}
                </td>
              </tr>
              {/* Earnest Money */}
              <tr className="border-b">
                <td className="py-3">Earnest Money</td>
                {offers.map((offer) => (
                  <td key={offer.id} className="text-center py-3">
                    {formatEarnestAmount(offer.earnest_money)}
                  </td>
                ))}
                <td className="text-center py-3 font-semibold">
                  {String.fromCharCode(
                    65 +
                      offers.findIndex(
                        (o: any) => o.earnest_money === Math.max(...offers.map((o: any) => o.earnest_money || 0)),
                      ),
                  )}
                </td>
              </tr>
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Highest & Best — the click is a signal; the agent runs the call to all buyers */}
      {offers.length > 1 && (
        <OfferDecisionButtons contactId={contactId} offerId={offers[0].id} kind="multi" />
      )}
    </div>
  )
}
