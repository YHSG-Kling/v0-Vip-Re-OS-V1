import { notFound, permanentRedirect } from "next/navigation"
import { getLandingPageBySlug } from "@/app/actions/listing-landing"
import { resolvePublicListing } from "@/lib/listings/listing-slug"
import { publiclyVisibleListingStatuses } from "@/lib/listings/listing-status-sync"
import { createServiceClient } from "@/lib/supabase/service"

/**
 * TOMBSTONE (§1 orphan doctrine, wave 159 round QZ, lane SC3c): the second public listing page that stood here was a
 * DUPLICATE. SURVIVOR: app/listings/[listingId]/page.tsx:170, which now also carries its landing-page content,
 * neighborhood, similar listings, payment card, JSON-LD / OpenGraph / Twitter tags and UTM / QR analytics.
 *
 * THE URL STAYS: ads, printed QR codes, seller shares and published landing pages use /listing/<key>. It redirects
 * permanently, keeping the query string. The key (landing-page slug, listing slug, MLS number or id) resolves through the
 * survivor's own gate, so a draft or archived listing is "not found" here as it is there.
 */
export const dynamic = "force-dynamic"
// What the tab says when this address resolves to nothing: no tenant named, and not the platform's description.
export const metadata = { title: { absolute: "Listing Not Found" }, description: "This listing is not available." }

interface PageProps {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function ListingSlugRedirect({ params, searchParams }: PageProps) {
  const { slug } = await params
  const query = new URLSearchParams()
  for (const [name, value] of Object.entries((await searchParams) ?? {})) {
    for (const v of Array.isArray(value) ? value : [value]) if (v !== undefined && name !== "lp") query.append(name, v)
  }

  // A published landing page answers for its own slug first, as the old page did. A refused read throws (the error
  // boundary), never "not found".
  const landing = await getLandingPageBySlug(slug)
  let target: string
  if (landing && !landing.listing_id) {
    // A page with no listing behind it: the survivor renders it under the page's own id.
    target = landing.id
  } else {
    const found = await resolvePublicListing(createServiceClient(), landing?.listing_id ?? slug, publiclyVisibleListingStatuses())
    if (!found.ok) throw new Error(`listing lookup refused: ${found.reason}`)
    if (!found.listing) notFound()
    target = found.listing.id
    if (landing) query.set("lp", landing.slug)
  }
  const qs = query.toString()
  permanentRedirect(`/listings/${target}${qs ? `?${qs}` : ""}`)
}
