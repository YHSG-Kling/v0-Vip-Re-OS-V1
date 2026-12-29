"use client"

// components/portal/ListingStatsCard.tsx
// Displays listing status banner with key metrics for seller portal.

import Link from "next/link"
import { Card, CardContent } from "@/app/components/ui/card"
import { Badge } from "@/app/components/ui/badge"
import { Button } from "@/app/components/ui/button"
import { Skeleton } from "@/app/components/ui/skeleton"
import {
  Home,
  Eye,
  Calendar,
  Users,
  ArrowRight,
  Clock,
  TrendingUp,
} from "lucide-react"
import { cn } from "@/lib/utils"
import {
  LISTING_STATUS_CONFIG,
  sellerStageLabel,
  type ListingData,
  type ListingMetrics,
} from "@/lib/portal/seller-context-presentation"
import { usdOrNAOnNullish as formatPrice } from "@/lib/format/money"
import { listingMarketLine, sellerListingActivity, type ActivityCount, type SellerListingActivity } from "@/app/components/features/portal/portal-facts"

interface ListingStatsCardProps {
  listing: ListingData | null
  metrics: ListingMetrics | null
  /** The seller's three counts as the page already judged them (seller-home.tsx: the live showings read, a refused rollup
   *  read) — so the card and the sentence beside it can never disagree. Absent: judged here from `metrics` alone. */
  activity?: SellerListingActivity
  /** The stage the page judged (seller-context-presentation.ts sellerListingStage — "under_contract" when the seller's own deal
   *  is in escrow, else the listing's status), so the badge and the "What this means" card below it say the same thing (wave
   *  159 round QZ, lane XB: the badge read "Active" over a home the lender and title portals showed under contract). Absent:
   *  the listing's own status. */
  stage?: string
  /** The words for a stage under contract, by the one rule, judged on the server (SellerContext.contractStageLabel — lane YI). */
  contractStageLabel?: string | null
  contactId: string
  /** optional by design: the skeleton branch below is for a future
   *  client-driven refresh — the only caller, seller-home.tsx, is a Server
   *  Component that awaits its data before rendering, so it is never mid-load
   *  when this card renders. */
  isLoading?: boolean
}

export function ListingStatsCard({
  listing,
  metrics,
  activity,
  stage,
  contractStageLabel,
  contactId,
  isLoading = false,
}: ListingStatsCardProps) {
  if (isLoading) {
    return <ListingStatsCardSkeleton />
  }

  // No listing state
  if (!listing) {
    return (
      <Card className="bg-gradient-to-r from-amber-50 to-orange-50 border-amber-200">
        <CardContent className="py-8">
          <div className="flex flex-col items-center text-center space-y-4">
            <div className="h-16 w-16 rounded-full bg-amber-100 flex items-center justify-center">
              <Home className="h-8 w-8 text-amber-600" />
            </div>
            <div className="space-y-2">
              <h3 className="text-lg font-semibold text-amber-900">
                Your Listing Will Appear Here
              </h3>
              <p className="text-sm text-amber-700 max-w-md">
                Once your home is listed, you will see all the important details,
                activity metrics, and market insights right here.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    )
  }

  const stageKey = stage ?? listing.listing_status ?? listing.status ?? "active"
  const status = { ...(LISTING_STATUS_CONFIG[stageKey] ?? LISTING_STATUS_CONFIG.active), label: sellerStageLabel(stageKey, contractStageLabel) }
  const address = listing.address || listing.property_address || "Your Property"
  // WAVE 159 round QZ (lane FE, measured on the running app): this line read "Listed Nov 4, 2026 · 0 days on market" on
  // Dec 16 — the date printed was listings.listing_date (the day the agent pressed Launch), while the count came from
  // go_live_date, which was unrecorded, and an unrecorded date became 0. ONE reader now gives both halves from ONE date
  // (portal-facts.ts listingMarketLine over lib/listings/compute-dom.ts): the MLS live date and the days since it, the
  // planned date said as planned, and NO count at all when no live date is known.
  const market = listingMarketLine(listing)
  // WAVE 159 round QZ (lane FQ3): a count nobody took printed as 0 — "0 views · 0 showings · 0 inquiries" six weeks in, from a
  // listing_metrics rollup no one had written, beside "buyers are seeing it". Each count now says what it is: the number when
  // it was measured, "Not measured" when there is no rollup, "Unavailable" when the read was refused (portal-facts.ts).
  const counts = activity ?? sellerListingActivity({ metrics, daysOnMarket: market.days })
  // WAVE 159 round QZ (lane YA): two of three tiles read "Not measured" — a tile is where a number goes, so a count nobody took
  // still sat where a measurement sits. A count that was taken (a measured 0 included) or whose read was refused ("Unavailable")
  // keeps its tile; the counts nobody takes are named together in ONE line instead, and never as 0.
  const tiles: Array<{ icon: typeof Eye; label: string; count: ActivityCount }> = [
    { icon: Eye, label: "Views", count: counts.views },
    { icon: Users, label: "Showings", count: counts.showings },
    { icon: TrendingUp, label: "Inquiries", count: counts.inquiries },
  ]
  const unmeasured = tiles.filter((t) => t.count.state === "not_measured").map((t) => t.label.toLowerCase())
  const unmeasuredLine = unmeasured.length
    ? `${(unmeasured.length === 1 ? unmeasured[0] : `${unmeasured.slice(0, -1).join(", ")} and ${unmeasured[unmeasured.length - 1]}`).replace(/^./, (c) => c.toUpperCase())} are not measured for this listing yet.`
    : null

  // Determine banner color based on status
  const isUnderContract = stageKey === "under_contract" || stageKey === "pending"
  const isSold = stageKey === "sold" || stageKey === "closed"

  // py-0 on the card: its content carries its own py-5, and the card's own py-6 on top of it drew a ~44 px empty band above
  // the address at every width (lane XB, F09 identity note).
  const bannerClass = isSold
    ? "bg-gradient-to-r from-emerald-50 to-green-50 border-emerald-200"
    : isUnderContract
    ? "bg-gradient-to-r from-blue-50 to-indigo-50 border-blue-200"
    : "bg-gradient-to-r from-amber-50 to-orange-50 border-amber-200"

  return (
    <Card className={cn(bannerClass, "py-0")} data-seller-stage={stageKey}>
      <CardContent className="py-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Listing Info */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Home className="h-5 w-5 text-foreground/70" />
              <h2 className="font-semibold text-lg">{address}</h2>
              <Badge className={cn("shrink-0", status.color)}>{status.label}</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">
                {formatPrice(listing.list_price)}
              </span>
              {market.dateLabel && (
                <span className="flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" />
                  {/* WAVE 159 round Z (lane ZP, running app): a DATE column is formatted as its stored calendar day in UTC on both
                      sides (no "Nov 3" in the browser beside "Nov 4" from the server) — listingMarketLine keeps that rule. */}
                  {market.dateLabel}
                </span>
              )}
              {market.days !== null && (
                <span className="flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  {market.days} {market.days === 1 ? "day" : "days"} on market
                </span>
              )}
            </div>
          </div>

          {/* Metrics */}
          <div className="flex flex-wrap items-center gap-6">
            {tiles.filter((t) => t.count.state !== "not_measured").map((t) => (
              <MetricBadge key={t.label} icon={t.icon} label={t.label} count={t.count} />
            ))}
            {unmeasuredLine && (
              <p className="max-w-[16rem] text-xs text-muted-foreground" data-activity-unmeasured="">{unmeasuredLine}</p>
            )}
            <Button variant="outline" asChild>
              <Link href={`/portal/${contactId}/listing`}>
                View Details
                <ArrowRight className="h-4 w-4 ml-2" />
              </Link>
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

function MetricBadge({
  icon: Icon,
  label,
  count,
}: {
  icon: any
  label: string
  count: ActivityCount
}) {
  return (
    <div className="text-center" data-activity-count={count.state}>
      <div className="flex items-center justify-center gap-1.5">
        <Icon className="h-4 w-4 text-muted-foreground" />
        {count.state === "measured" ? (
          <span className="text-xl font-semibold">{count.value.toLocaleString("en-US")}</span>
        ) : (
          <span className="text-sm font-medium text-muted-foreground">{count.state === "unavailable" ? "Unavailable" : "Not measured"}</span>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  )
}

function ListingStatsCardSkeleton() {
  return (
    <Card className="bg-gradient-to-r from-slate-50 to-gray-50 border-slate-200">
      <CardContent className="py-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Skeleton className="h-5 w-5 rounded" />
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
            <div className="flex items-center gap-4">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-4 w-28" />
            </div>
          </div>
          <div className="flex items-center gap-6">
            <Skeleton className="h-12 w-16" />
            <Skeleton className="h-12 w-16" />
            <Skeleton className="h-12 w-16" />
            <Skeleton className="h-9 w-28" />
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export { ListingStatsCardSkeleton }
