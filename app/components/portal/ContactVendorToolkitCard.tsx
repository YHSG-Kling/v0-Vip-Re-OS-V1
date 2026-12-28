/**
 * <ContactVendorToolkitCard> — persona + stage-filtered vendor marketplace
 * preview that renders on every contact's portal home (buyer, seller,
 * lifetime). One server component, three contexts.
 *
 * Each context gets its own headline + icon + empty-state guidance so the
 * customer immediately understands WHY these vendors and not those:
 *
 *   buyer    → "Vendors for your home search"  (pre-contract + deal stages)
 *   seller   → "Pre-Listing Vendor Team"       (staging / photo / prep) before the home is listed,
 *              "Your Listing Team"             once it is — sellerVendorTeam (portal-facts.ts) decides
 *              by the listing's stage and keeps lenders and title companies out of "prep"
 *   lifetime → "Homeowner Toolkit"             (handyman / refi / etc.)
 *
 * Composition with the resolver:
 *   - audienceTags from buildVendorAudienceTags using the right portalView
 *   - stage derived from the contact's transaction + portalView
 *   - team_id picked up automatically when contact's agent is on a team
 *
 * Behavior:
 *   - Renders the top N vendors (default 6) as a compact grid
 *   - "See all" link to /portal/[contactId]/vendors when there are more
 *   - Hidden entirely when nothing matches (avoids empty-state clutter)
 */

import Link from "next/link"
import { createClient } from "@/lib/supabase/server"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/app/components/ui/card"
import { Badge } from "@/app/components/ui/badge"
import { Button } from "@/app/components/ui/button"
import { Wrench, Hammer, Sparkles, ArrowRight, Phone, Star } from "lucide-react"
import {
  resolveContactVendors,
  buildVendorAudienceTags,
} from "@/lib/vendor-marketplace/resolve-contact-vendors"
import { sellerVendorTeam } from "@/app/components/features/portal/portal-facts"
// THE portal's category words (lifetime-home.tsx reads them the same way): "lender" → "Lender", never the stored key.
import { plainLabel } from "@/app/components/layout/plain-label"; import { VENDOR_CATEGORY_LABELS } from "@/lib/kernel/vendor-categories" // QZ FL: the one vendor-category map

interface Props {
  contactId:  string
  portalView: "buyer" | "seller" | "lifetime"
  /** Compact mode used when other context owns the page header. */
  compact?:   boolean
  /** Override the default 6 cap. */
  limit?:     number
  /**
   * The seller's listing status (seller view only). WAVE 159 round QZ (lane FE, measured on the running app): an ACTIVE
   * listing's card read "Pre-Listing Vendor Team — stagers, photographers, cleaners, and prep pros" and listed a lender and
   * a title company. The title now follows this stage, and the prep team leaves transaction-side pros out.
   */
  listingStatus?: string | null
  /** Extra classes for the card (the seller home passes "gap-0": the header's pb-3 plus the card's gap-6 drew a ~36 px empty
   *  band between the title and the pros — wave 159 round QZ, lane XB). */
  className?: string
  /** vendors.id of pros already ON the contact's deal (the seller home passes its vendor_assignments): they show once, with their
   *  status, on the caller's own "Active Vendor Team" card, so this recommendations card leaves them out (wave 159 round QZ,
   *  lane AB). Nothing passed → nothing left out. */
  excludeVendorIds?: readonly string[]
}

type Headline = {
  title:       string
  description: string
  icon:        typeof Wrench
  color:       string
}

const HEADLINES: Record<Props["portalView"], Headline> = {
  buyer:    {
    title:       "Recommended Pros",
    description: "Vetted vendors for your home search, inspection, lending, and more.",
    icon:        Hammer,
    color:       "text-blue-600",
  },
  seller:   {
    title:       "Pre-Listing Vendor Team",
    description: "Stagers, photographers, cleaners, and prep pros recommended by your agent.",
    icon:        Sparkles,
    color:       "text-purple-600",
  },
  lifetime: {
    title:       "Homeowner Toolkit",
    description: "Vetted pros your agent personally recommends — handyman, refi, insurance, more.",
    icon:        Wrench,
    color:       "text-amber-700",
  },
}

export async function ContactVendorToolkitCard({ contactId, portalView, compact, limit, listingStatus, className, excludeVendorIds }: Props) {
  const supabase = await createClient()
  const TOP_N = limit ?? 6

  // Load contact with full audience signal + active transaction stage
  const { data: contact } = await supabase
    .from("contacts")
    .select("id, brokerage_id, team_id, contact_type, contact_persona, buyer_stage")
    .eq("id", contactId)
    .maybeSingle()
  if (!contact) return null

  // Resolve current transaction (used for buyer-stage tagging only;
  // sellers + lifetime don't need it for stage derivation)
  let txnStatus: string | null = null
  if (portalView === "buyer") {
    const { data: txn } = await supabase
      .from("transactions")
      .select("status")
      .or(`buyer_contact_id.eq.${contactId},contact_id.eq.${contactId}`)
      .not("status", "in", "(cancelled)")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    txnStatus = (txn?.status as string | null) ?? null
  }

  const { audienceTags, stage } = buildVendorAudienceTags({
    contactType:        contact.contact_type ?? null,
    contactPersona:     contact.contact_persona ?? null,
    buyerStage:         contact.buyer_stage ?? null,
    portalView,
    transactionStatus:  txnStatus,
  })

  const resolved = await resolveContactVendors(supabase, {
    contactId,
    brokerageId:  contact.brokerage_id ?? null,
    teamId:       contact.team_id ?? null,
    stage,
    audienceTags,
  })
  const engaged = new Set(excludeVendorIds ?? [])
  const vendors = engaged.size ? resolved.filter((v) => !engaged.has(v.id)) : resolved

  // The seller's card is titled by the listing's stage, and the prep team holds prep pros only (sellerVendorTeam).
  const team = portalView === "seller" ? sellerVendorTeam(listingStatus ?? null, vendors) : null
  const shown = team ? team.vendors : vendors
  if (shown.length === 0) return null

  const top = shown.slice(0, TOP_N)
  const headline = team ? { ...HEADLINES.seller, title: team.title, description: team.description } : HEADLINES[portalView]
  const Icon = headline.icon

  // RATINGS FROM RECORDED REVIEWS ONLY (wave 159 round QZ, lane FR-D). The card printed vendors.rating — "★ 4.8" on every
  // pro, with no count and no source a seller could weigh. A star now shows only beside the approved reviews it averages
  // (vendor_ratings.review_avg / review_count, the rollup app/actions/vendor-marketplace.ts keeps from vendor_reviews), in
  // the contact's own brokerage; no review on record, or a read that is refused, shows no rating — never an invented one.
  const reviews = new Map<string, { avg: number; count: number }>()
  if (contact.brokerage_id && top.length > 0) {
    const { data: rows, error: ratingsError } = await supabase
      .from("vendor_ratings")
      .select("vendor_id, review_avg, review_count")
      .eq("brokerage_id", contact.brokerage_id)
      .in("vendor_id", top.map((v) => v.id))
    if (!ratingsError) {
      for (const r of (rows ?? []) as Array<{ vendor_id: string; review_avg: number | null; review_count: number | null }>) {
        const avg = Number(r.review_avg), count = Number(r.review_count)
        if (Number.isFinite(avg) && avg > 0 && Number.isFinite(count) && count > 0) reviews.set(r.vendor_id, { avg, count })
      }
    }
  }

  return (
    <Card className={className}>
      <CardHeader className={compact ? "pb-2" : "pb-3"}>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className={`flex items-center gap-2 ${compact ? "text-sm" : "text-base"}`}>
              <Icon className={`${compact ? "h-3.5 w-3.5" : "h-4 w-4"} ${headline.color}`} />
              {headline.title}
            </CardTitle>
            {!compact && (
              <CardDescription className="text-xs">{headline.description}</CardDescription>
            )}
          </div>
          {shown.length > TOP_N && (
            <Button variant="ghost" size="sm" className="text-xs gap-1 shrink-0" asChild>
              <Link href={`/portal/${contactId}/vendors`}>
                See all {shown.length} <ArrowRight className="h-3 w-3" />
              </Link>
            </Button>
          )}
        </div>
      </CardHeader>
      {/* Two columns only when the CARD is wide enough (a container query), not the viewport: in the seller home's one-third
          column at 1440 a viewport breakpoint drew two columns 150 px wide and cut every name ("Harborline Lendin"). */}
      <CardContent className="@container">
        {/* @3xl: three columns when the card spans a wide row alone (wave 159 round QZ, lane FQ3 — the seller home's bottom row
            now gives a lone card the whole width instead of a third of it beside two empty columns). */}
        <div className={`grid gap-2 ${compact ? "" : "@md:grid-cols-2 @3xl:grid-cols-3"}`}>
          {/* Each pro: the name opens the vendors page; the phone is its OWN call button (it was a bare 16 px icon inside the
              link, which dialled nothing) — two controls side by side, never one link nested in another. */}
          {top.map((v) => {
            const review = reviews.get(v.id)
            return (
              <div key={v.id} className="flex items-start justify-between gap-2 p-3 border rounded-lg hover:bg-muted/40 transition-colors">
                <Link href={`/portal/${contactId}/vendors`} className="min-w-0 flex-1">
                  <p className="text-sm font-medium flex flex-wrap items-center gap-x-1.5 gap-y-0.5 break-words">
                    <span className="min-w-0">{v.name ?? "Vendor"}</span>
                    {v.preferred && (
                      <Badge className="bg-amber-100 text-amber-800 text-xs border-amber-200 px-1.5" data-vendor-preferred="">Preferred</Badge>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground truncate">{plainLabel(VENDOR_CATEGORY_LABELS, v.category, "Service")}</p>
                  {review && (
                    <p className="text-xs flex items-center gap-1 mt-0.5" data-vendor-review="">
                      <Star className="h-3 w-3 fill-yellow-400 text-yellow-700" aria-hidden="true" />
                      <span>{review.avg.toFixed(1)}</span>
                      <span className="text-muted-foreground">· {review.count} {review.count === 1 ? "review" : "reviews"}</span>
                    </p>
                  )}
                </Link>
                {v.phone && (
                  <a
                    href={`tel:${String(v.phone).replace(/[^\d+]/g, "")}`}
                    aria-label={`Call ${v.name ?? "this vendor"}`}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border bg-background text-blue-700 hover:bg-muted"
                  >
                    <Phone className="h-4 w-4" aria-hidden="true" />
                  </a>
                )}
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}
