import { notFound } from "next/navigation"
import { createServiceClient } from "@/lib/supabase/service"
import { publiclyVisibleListingStatuses } from "@/lib/listings/listing-status-sync"
import type { Metadata } from "next"
import Image from "next/image"
import { Card, CardContent } from "@/components/ui/card"
import { Bed, Bath, Square, Calendar, MapPin, Phone, Mail } from "lucide-react"
import { PublicShowingForm, ScheduleShowingAnchor } from "./public-showing-form"
import { OutsideAgentShowingForm } from "./outside-agent-showing-form"
import { PublicInfoForm } from "./public-info-form"
import { LandingVideo } from "@/app/components/public-site/LandingVideo"
import { SurfaceState } from "@/app/components/shared/role-gate-notice"
// MERGED FROM the retired /listing/[slug] page (wave 159 round QZ, lane SC3c).
import Link from "next/link"
import { getLandingPageBySlug, getNeighborhoodData, getSimilarListings, incrementLandingPageViews, logLandingSession } from "@/app/actions/listing-landing"
import { NeighborhoodWidget } from "@/app/components/listing-landing/NeighborhoodWidget"
import { PropertyPaymentCard } from "@/app/components/listing-landing/PropertyPaymentCard"
import { computeDaysOnMarket } from "@/lib/listings/compute-dom"
import { buildRealEstateListingJsonLd, buildBreadcrumbJsonLd, serializeJsonLd } from "@/lib/geo/video-landing"
import { siteUrl } from "@/lib/platform/site-url"
import { loadProductBrand } from "@/lib/platform/product-brand"

// ─── Types ───────────────────────────────────────────────────────────────────

interface ListingPageProps {
  params: Promise<{ listingId: string }>
  searchParams?: Promise<{ utm_source?: string; utm_medium?: string; utm_campaign?: string; qr_source?: string; lp?: string }>
}

// ─── Coming Soon address rule (wave 145, lane 145Z — owner ruling 1; lane 145B Outside-lane 10) ──────────────────────
// A PUBLIC page for a listing whose status is coming_soon prints only the line the address rule allows: the heading,
// the location line, the metadata title, every alt/title attribute, and the remarks (scrubbed in redact mode). Any
// other status prints the street as before. The rule's two reads (brokerage policy + executed listing agreement) need
// the service client — the visitor is anonymous — and are pinned by the listing row's own brokerage; fail closed inside.
interface PublicAddressDisplay { heading: string; locationLine: string; description: string | null; titleLine: string }
async function publicAddressDisplay(listing: { id?: string | null; brokerage_id?: string | null; address: string | null; city: string | null; state: string | null; zip: string | null; status?: string | null; description?: string | null }): Promise<PublicAddressDisplay> {
  const street: PublicAddressDisplay = {
    heading: listing.address ?? "",
    locationLine: [`${listing.city ?? ""}, ${listing.state ?? ""}`.replace(/^, |, $/g, ""), listing.zip ?? ""].filter(Boolean).join(" "),
    description: listing.description ?? null,
    titleLine: `${listing.address}, ${listing.city}, ${listing.state} ${listing.zip}`,
  }
  if (listing.status !== "coming_soon") return street
  const { resolveComingSoonCreativeAddress, guardComingSoonCreativeText } = await import("@/lib/marketing/listing-public-address")
  if (!listing.id || !listing.brokerage_id) {
    // No row identity to check the rule against → withhold (fail closed).
    const loc = [listing.city, (listing.state ?? "").toUpperCase()].filter(Boolean).join(", ") || "this area"
    return { heading: loc, locationLine: loc, description: null, titleLine: loc }
  }
  const row = { id: listing.id, brokerage_id: listing.brokerage_id, address: listing.address, city: listing.city, state: listing.state, zip: listing.zip }
  const svc = createServiceClient()
  const resolved = await resolveComingSoonCreativeAddress({ policyClient: svc as any, termsClient: svc as any, listing: row })
  if (resolved.decision.disclose) return street
  return {
    heading: resolved.addressLine,
    locationLine: resolved.publicLocation,
    description: listing.description ? guardComingSoonCreativeText(listing.description, row, resolved, "redact").text : null,
    titleLine: resolved.addressLine,
  }
}

/** The statuses a public visitor may see (the listing row is the gate on this anonymous page). WAVE 147 (lane 147F, C12):
 *  the ONE shared predicate (lib/listings/listing-status-sync.ts publiclyVisibleListingStatuses) — this page's own literal
 *  list is gone; both reads below still pair it with `deleted_at IS NULL` (an archived listing is never public). */
const PUBLIC_LISTING_STATUSES = publiclyVisibleListingStatuses()

/** A read that failed, as opposed to one that found nothing. 22P02 is the address not being a listing id at all. */
function listingReadFailed(error: { code?: string; message: string } | null): boolean {
  return !!error && error.code !== "22P02"
}

/** A published landing page with NO listing behind it (the retired page's standalone case), under its own page id. */
async function standaloneLandingPage(service: ReturnType<typeof createServiceClient>, id: string) {
  const { data, error } = await service
    .from("listing_landing_pages")
    .select("id, brokerage_id, content, view_count")
    .eq("id", id)
    .eq("status", "published")
    .is("listing_id", null)
    .maybeSingle()
  if (error && error.code !== "22P02") console.error("[listings/public] landing page read refused:", error.message)
  const page = data as { id: string; brokerage_id: string | null; view_count: number | null; content: { headline?: string; subheadline?: string; body?: string } | null } | null
  return page?.content?.headline ? page : null
}

/** The tenant's own name for the tab and share tags — read by the row's brokerage, only after that row passed the public
 *  gate. A draft, archived or absent listing never reaches this, so it names no tenant. Never a request header. */
async function publicTenantName(service: ReturnType<typeof createServiceClient>, brokerageId: string | null): Promise<string | null> {
  if (!brokerageId) return null
  const { data, error } = await service.from("brokerages").select("name").eq("id", brokerageId).maybeSingle()
  if (error) console.error("[listings/public] brokerage name read refused:", error.message)
  return (data as { name: string | null } | null)?.name ?? null
}

/** "<page words> · <tenant name>", absolute so the platform's name is never appended. */
const tenantTitle = (words: string, tenant: string | null) => [words, tenant].filter(Boolean).join(" · ")

/** A tab with no listing to name: no tenant, and its own description so the platform's is not inherited. */
const unnamed = (words: string): Metadata => ({ title: { absolute: words }, description: "This listing is not available.", robots: { index: false } })

// ─── Metadata ────────────────────────────────────────────────────────────────

export async function generateMetadata({ params }: ListingPageProps): Promise<Metadata> {
  const { listingId } = await params
  const service = createServiceClient()

  const { data: listing, error: listingError } = await service
    .from("listings")
    .select("id, brokerage_id, status, address, city, state, zip, list_price, bedrooms, bathrooms, sqft, description:public_remarks")
    .eq("id", listingId)
    .in("status", PUBLIC_LISTING_STATUSES)
    .is("deleted_at", null)
    .maybeSingle()

  if (listingReadFailed(listingError)) {
    return unnamed("Listing temporarily unavailable")
  }
  if (!listing) {
    const alone = await standaloneLandingPage(service, listingId)
    if (!alone) return unnamed("Listing Not Found")
    const words = tenantTitle(alone.content!.headline!, await publicTenantName(service, alone.brokerage_id))
    const about = (alone.content!.subheadline ?? alone.content!.body ?? "Real estate listing").slice(0, 160)
    return { title: { absolute: words }, description: about, openGraph: { title: words, description: about, type: "website" }, twitter: { card: "summary", title: words, description: about } }
  }

  const price = listing.list_price
    ? `$${Number(listing.list_price).toLocaleString()}`
    : "Price on Request"

  const shown = await publicAddressDisplay(listing as any)
  const tenant = await publicTenantName(service, listing.brokerage_id)
  const title = tenantTitle(`${shown.titleLine} — ${price}`, tenant)
  const description =
    shown.description ||
    `${listing.bedrooms ?? "?"} bed, ${listing.bathrooms ?? "?"} bath home in ${listing.city}, ${listing.state}. ${price}.`

  // The share image: the first APPROVED photo only, the rule the page itself prints by.
  const { data: media, error: mediaError } = await service
    .from("listing_media")
    .select("file_url, is_approved, approval_required")
    .eq("listing_id", listing.id)
    .eq("brokerage_id", listing.brokerage_id)
    .eq("media_type", "photo")
    .order("sort_order", { ascending: true })
  if (mediaError) console.error("[listings/public] share image read refused:", mediaError.message)
  const image = (media ?? []).find((m) => m.file_url && (m.is_approved === true || m.approval_required === false))?.file_url ?? null

  return {
    title: { absolute: title },
    description: description.slice(0, 160),
    alternates: { canonical: `${siteUrl()}/listings/${listing.id}` },
    openGraph: {
      title,
      description: description.slice(0, 160),
      type: "website",
      ...(tenant ? { siteName: tenant } : {}),
      images: image ? [{ url: image, width: 1200, height: 630, alt: title }] : [],
    },
    twitter: {
      card: image ? ("summary_large_image" as const) : ("summary" as const),
      title,
      description: description.slice(0, 160),
      images: image ? [image] : [],
    },
  }
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function PublicListingPage({ params, searchParams }: ListingPageProps) {
  const { listingId } = await params
  const search = (await searchParams) ?? {}
  // THE PUBLIC READ (wave 146, lane 146H — ruling 18 "validate each on its real surface"). This page is
  // the ANONYMOUS visitor's listing page: the QR "View the listing" / "Book a time" targets
  // (lib/marketing/qr-contract.ts listing_detail → /listings/<id>) and the public agent profile's listing
  // cards (app/p/[agentSlug]/page.tsx) land here, and it carries the public showing-request form. It read
  // through the SESSION client while its own comment said "service client": live RLS on `listings`
  // admits only agents / brokers / TC / compliance / team leads / platform admin of the row's brokerage
  // (pg_policies, read 2026-10-29) and `listing_media` only `authenticated` same-brokerage — so an
  // anonymous visitor got notFound() and a signed-in visitor from another brokerage did too.
  // The service client is safe HERE because the row itself is the gate: the id plus a PUBLIC status; every
  // child read is pinned to that row's own id / brokerage.
  // ARCHIVED IS HIDDEN (wave 146, lane 146Z): once the proxy made this page PUBLIC (app/constants/auth.ts
  // classifyProxyPath), it stopped being a staff retention surface — the staff record page is
  // app/dashboard/listings/[id] and getListingById, which still read archived rows. Whether an ARCHIVED
  // listing should stay PUBLIC at its link is an OWNER question (lane 146H notes, Still open 5); until the owner
  // answers, an archived listing is not shown to an anonymous visitor (`deleted_at` filtered — fail closed).
  const service = createServiceClient()

  const { data: listing, error: listingError } = await service
    .from("listings")
    .select(
      "id, address, city, state, zip, list_price, bedrooms, bathrooms, sqft, description:public_remarks, property_type, year_built, mls_number, status, agent_id, brokerage_id, created_at, go_live_date"
    )
    .eq("id", listingId)
    .in("status", PUBLIC_LISTING_STATUSES)
    .is("deleted_at", null)
    .maybeSingle()

  // NOT FOUND ONLY WHEN THE ROW IS CONFIRMED ABSENT (wave 159 round QZ, lane SC3b): a refused read was a 404, which told
  // the person holding a printed QR code the home no longer exists. It now says try again, and prints nothing of the row.
  if (listingReadFailed(listingError)) {
    console.error("[listings/public] listing read refused:", listingError!.message)
    return (
      <main className="min-h-screen flex items-center justify-center bg-white p-6">
        <SurfaceState kind="error" title="This listing could not be loaded" detail="The problem is on our side. Please try again in a moment."
          next={{ label: "Try again", href: `/listings/${encodeURIComponent(listingId)}` }} />
      </main>
    )
  }
  if (!listing) {
    const alone = await standaloneLandingPage(service, listingId)
    if (!alone) notFound()
    void incrementLandingPageViews(alone.id, alone.view_count ?? 0)
    return (
      <main className="min-h-screen bg-white px-4 py-16">
        <Card className="max-w-3xl mx-auto">
          <CardContent className="space-y-4 pt-6">
            <h1 className="text-3xl font-bold text-gray-900">{alone.content!.headline}</h1>
            {alone.content!.subheadline && <p className="text-lg text-gray-600">{alone.content!.subheadline}</p>}
            {alone.content!.body && <p className="text-gray-700 whitespace-pre-wrap leading-relaxed">{alone.content!.body}</p>}
          </CardContent>
        </Card>
      </main>
    )
  }

  // ── WHAT THE RETIRED /listing/[slug] PAGE CARRIED ──────────────────────────
  // Every read below is behind the row gate above. The extras run for an ACTIVE listing only (the retired page served no
  // other status), so nothing about a Coming Soon address can leave through them.
  const isActive = listing.status === "active"
  const sessionToken = crypto.randomUUID()
  // The same analytics writer (smart_landing_sessions + listing_page_analytics); fire-and-forget.
  void logLandingSession({ listingId: listing.id, utmSource: search.utm_source, utmMedium: search.utm_medium, utmCampaign: search.utm_campaign, qrSource: search.qr_source, sessionToken })
  // The generated landing page the visitor came by (?lp=<slug>, set by the /listing/<slug> redirect): published, and of
  // THIS listing and brokerage. Never for Coming Soon — its words were not held to the address rule.
  const landing = search.lp && listing.status !== "coming_soon" ? await getLandingPageBySlug(search.lp).catch(() => null) : null
  const generated = landing && landing.listing_id === listing.id && landing.brokerage_id === listing.brokerage_id ? landing.content : null
  if (generated) void incrementLandingPageViews(landing!.id, landing!.view_count)
  const [neighborhood, similarListings] = isActive && listing.brokerage_id
    ? await Promise.all([
        getNeighborhoodData(listing.id),
        getSimilarListings(listing.id),
      ])
    : [null, []]
  const daysOnMarket = isActive ? computeDaysOnMarket(listing.go_live_date ?? null) : null

  // Fetch media, agent info, and brokerage in parallel
  const [mediaResult, agentInfo, brokerageResult] = await Promise.all([
    service
      .from("listing_media")
      .select("id, file_url, thumbnail_url, media_type, sort_order, is_approved, approval_required")
      .eq("listing_id", listing.id)
      .eq("brokerage_id", listing.brokerage_id)
      .order("sort_order", { ascending: true }),

    (async () => {
      if (!listing.agent_id) return null
      // listings.agent_id is an AGENTS id (m348); agents.id and users.id are DISJOINT (CLAUDE.md §3). This
      // matched `agents.user_id = listing.agent_id`, which never matches, so the listing agent's card never
      // rendered for anyone. Cross via agents.user_id, never by reusing one id as the other.
      const { data: agentRow } = await service
        .from("agents")
        .select("user_id, profile_image_url")
        .eq("id", listing.agent_id)
        .eq("brokerage_id", listing.brokerage_id)
        .maybeSingle()
      if (!agentRow?.user_id) return agentRow ? { agentRow, userRow: null } : null
      const { data: userRow } = await service
        .from("users")
        .select("first_name, last_name, email, phone")
        .eq("id", agentRow.user_id)
        .maybeSingle()
      return { agentRow, userRow }
    })(),

    listing.brokerage_id
      ? service.from("brokerages").select("name").eq("id", listing.brokerage_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  // Only show media that's been approved (or doesn't require approval).
  // Skips the auto-drafted-but-unreviewed video/photo entries from the
  // marketing pipeline until the agent approves them in Listing Media.
  const approvedMedia = (mediaResult.data ?? []).filter(
    (m) => m.is_approved === true || m.approval_required === false
  )
  const photos = approvedMedia.filter(
    (m) => m.media_type === "photo" && (m.file_url || m.thumbnail_url)
  )
  const videos = approvedMedia.filter(
    (m) => m.media_type === "video" && m.file_url
  )
  const heroPhoto = photos[0]

  const agentName: string | null =
    [agentInfo?.userRow?.first_name, agentInfo?.userRow?.last_name].filter(Boolean).join(" ") || null
  const agentPhone: string | null = (agentInfo?.userRow as any)?.phone ?? null
  const agentEmail: string | null = agentInfo?.userRow?.email ?? null
  const agentPhoto: string | null =
    agentInfo?.agentRow?.profile_image_url ?? null

  const brokerageName: string | null = (brokerageResult as any)?.data?.name ?? null

  const price = listing.list_price
    ? `$${Number(listing.list_price).toLocaleString()}`
    : "Price on Request"

  const shown = await publicAddressDisplay(listing as any)

  const statusLabel =
    listing.status === "active"
      ? "For Sale"
      : listing.status === "pending"
      ? "Under Contract"
      : listing.status === "sold"
      ? "Sold"
      : listing.status === "coming_soon"
      ? "Coming Soon"
      : listing.status === "under_contract"
      ? "Under Contract"
      : listing.status ?? "Active"

  const statusColor =
    listing.status === "active"
      ? "bg-green-100 text-green-800 border-green-200"
      : listing.status === "pending" || listing.status === "under_contract"
      ? "bg-yellow-100 text-yellow-800 border-yellow-200"
      : listing.status === "sold"
      ? "bg-gray-100 text-gray-800 border-gray-200"
      : "bg-blue-100 text-blue-800 border-blue-200"

  // GEO — schema.org listing + breadcrumb. The street is named only when the address rule printed it.
  const pageUrl = `${siteUrl()}/listings/${listing.id}`
  const listingJsonLd = buildRealEstateListingJsonLd({
    name: shown.heading || "Listing",
    description: (shown.description ?? "").slice(0, 300) || `${shown.heading} for sale`,
    url: pageUrl,
    imageUrl: heroPhoto?.file_url ?? null,
    streetAddress: shown.heading === listing.address ? listing.address : null,
    city: listing.city,
    state: listing.state,
    price: listing.list_price,
    bedrooms: listing.bedrooms,
    bathrooms: listing.bathrooms,
  })
  const breadcrumbJsonLd = buildBreadcrumbJsonLd({
    siteName: (await loadProductBrand(service)).name, siteUrl: siteUrl(),
    agentName, pageName: shown.heading || "Listing", pageUrl,
  })

  return (
    <div className="min-h-screen bg-white">
      {listingJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(listingJsonLd) }} />}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }} />
      {/* Minimal nav bar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-gray-200 shadow-sm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            {brokerageName && (
              <span className="text-sm font-semibold text-gray-900 truncate">{brokerageName}</span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <ScheduleShowingAnchor listingId={listing.id} sessionToken={sessionToken} />
          </div>
        </div>
      </header>

      {/* Hero — full-width photo */}
      <div className="relative w-full bg-gray-900" style={{ height: "min(60vh, 540px)" }}>
        {heroPhoto?.file_url || heroPhoto?.thumbnail_url ? (
          <Image
            src={heroPhoto.file_url || heroPhoto.thumbnail_url}
            alt={`${shown.heading} — hero photo`}
            fill
            className="object-cover"
            priority
            sizes="100vw"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-blue-900 to-slate-800">
            <div className="text-center text-white opacity-60">
              <Square className="h-16 w-16 mx-auto mb-2" />
              <p className="text-sm">No photos available</p>
            </div>
          </div>
        )}

        {/* Gradient overlay + price badge */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
        <div className="absolute bottom-0 left-0 right-0 px-4 sm:px-8 pb-6 pt-12">
          <div className="max-w-6xl mx-auto">
            <div className="flex items-end justify-between gap-4 flex-wrap">
              <div>
                <span
                  className={`inline-block text-xs font-semibold px-2.5 py-0.5 rounded-full border mb-2 ${statusColor}`}
                >
                  {statusLabel}
                </span>
                <h1 className="text-2xl sm:text-4xl font-bold text-white drop-shadow-md leading-tight">
                  {shown.heading}
                </h1>
                <p className="text-white/90 text-sm sm:text-base mt-1 flex items-center gap-1">
                  <MapPin className="h-4 w-4 shrink-0" />
                  {shown.locationLine}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-3xl sm:text-5xl font-extrabold text-white drop-shadow-md">
                  {price}
                </p>
                {listing.mls_number && (
                  <p className="text-white/70 text-xs mt-1">MLS# {listing.mls_number}</p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Photo strip: every approved photo after the hero, each opening full size.
          TOMBSTONE (wave 159 round QZ, lane SC3c): app/components/listing-landing/ListingHero.tsx deleted — this page's
          hero, this strip and the video block below are its survivor; its CTA tracking is ScheduleShowingAnchor. */}
      {photos.length > 1 && (
        <div className="max-w-6xl mx-auto px-4 sm:px-6 mt-4">
          <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
            {photos.slice(1).map((photo, i) => (
              <a
                key={photo.id}
                href={photo.file_url || photo.thumbnail_url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Open photo ${i + 2} of ${photos.length}`}
                className="relative flex-shrink-0 w-28 h-20 sm:w-36 sm:h-24 rounded-lg overflow-hidden bg-gray-100"
              >
                <Image
                  src={photo.file_url || photo.thumbnail_url || ""}
                  alt="Property photo"
                  fill
                  className="object-cover"
                  sizes="144px"
                />
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Property videos — drone tour, walkthrough, neighborhood. Auto-drafted
          via handleVideoGenerated when an agent renders a listing_promo or
          neighborhood_tour, surfaces here once the agent approves the media. */}
      {videos.length > 0 && (
        <div className="max-w-6xl mx-auto px-4 sm:px-6 mt-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-3">Property videos</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {videos.map((video) => (
              <div key={video.id} className="rounded-xl overflow-hidden bg-black aspect-video">
                {/* ONE video slot (wave 142, lane 142F): poster + a functional fallback, never a broken player. */}
                <LandingVideo
                  src={video.file_url}
                  poster={video.thumbnail_url ?? null}
                  title={`${shown.heading || "Property"} video`}
                  className="w-full h-full object-cover"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main content grid */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* LEFT — Details */}
        <div className="lg:col-span-2 space-y-8">
          {/* Property stats */}
          <section>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {listing.bedrooms != null && (
                <div className="flex flex-col items-center gap-1 p-4 rounded-xl border border-gray-200 bg-gray-50">
                  <Bed className="h-6 w-6 text-blue-600" />
                  <span className="text-2xl font-bold text-gray-900">{listing.bedrooms}</span>
                  <span className="text-xs text-gray-500">Bedrooms</span>
                </div>
              )}
              {listing.bathrooms != null && (
                <div className="flex flex-col items-center gap-1 p-4 rounded-xl border border-gray-200 bg-gray-50">
                  <Bath className="h-6 w-6 text-blue-600" />
                  <span className="text-2xl font-bold text-gray-900">{listing.bathrooms}</span>
                  <span className="text-xs text-gray-500">Bathrooms</span>
                </div>
              )}
              {listing.sqft != null && (
                <div className="flex flex-col items-center gap-1 p-4 rounded-xl border border-gray-200 bg-gray-50">
                  <Square className="h-6 w-6 text-blue-600" />
                  <span className="text-2xl font-bold text-gray-900">
                    {Number(listing.sqft).toLocaleString()}
                  </span>
                  <span className="text-xs text-gray-500">Sq Ft</span>
                </div>
              )}
              {listing.year_built != null && (
                <div className="flex flex-col items-center gap-1 p-4 rounded-xl border border-gray-200 bg-gray-50">
                  <Calendar className="h-6 w-6 text-blue-600" />
                  <span className="text-2xl font-bold text-gray-900">{listing.year_built}</span>
                  <span className="text-xs text-gray-500">Year Built</span>
                </div>
              )}
            </div>
          </section>

          {/* Description */}
          {shown.description && (
            <section>
              <h2 className="text-lg font-semibold text-gray-900 mb-3">About This Property</h2>
              <p className="text-gray-700 leading-relaxed whitespace-pre-line">
                {shown.description}
              </p>
            </section>
          )}

          {/* Property details table */}
          <section>
            <h2 className="text-lg font-semibold text-gray-900 mb-3">Property Details</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-2 gap-x-8 text-sm">
              {listing.property_type && (
                <div className="flex justify-between border-b border-gray-100 py-2">
                  <span className="text-gray-500">Property Type</span>
                  <span className="font-medium text-gray-900 capitalize">
                    {listing.property_type.replace(/_/g, " ")}
                  </span>
                </div>
              )}
              {listing.bedrooms != null && (
                <div className="flex justify-between border-b border-gray-100 py-2">
                  <span className="text-gray-500">Bedrooms</span>
                  <span className="font-medium text-gray-900">{listing.bedrooms}</span>
                </div>
              )}
              {listing.bathrooms != null && (
                <div className="flex justify-between border-b border-gray-100 py-2">
                  <span className="text-gray-500">Bathrooms</span>
                  <span className="font-medium text-gray-900">{listing.bathrooms}</span>
                </div>
              )}
              {listing.sqft != null && (
                <div className="flex justify-between border-b border-gray-100 py-2">
                  <span className="text-gray-500">Square Feet</span>
                  <span className="font-medium text-gray-900">
                    {Number(listing.sqft).toLocaleString()}
                  </span>
                </div>
              )}
              {listing.year_built != null && (
                <div className="flex justify-between border-b border-gray-100 py-2">
                  <span className="text-gray-500">Year Built</span>
                  <span className="font-medium text-gray-900">{listing.year_built}</span>
                </div>
              )}
              {daysOnMarket !== null && (
                <div className="flex justify-between border-b border-gray-100 py-2">
                  <span className="text-gray-500">Days on Market</span>
                  <span className="font-medium text-gray-900">{daysOnMarket}</span>
                </div>
              )}
              {listing.mls_number && (
                <div className="flex justify-between border-b border-gray-100 py-2">
                  <span className="text-gray-500">MLS#</span>
                  <span className="font-medium text-gray-900">{listing.mls_number}</span>
                </div>
              )}
            </div>
          </section>

          {/* The published landing page's own words (listing_landing_pages). */}
          {generated?.headline && (
            <section data-landing-content="">
              <h2 className="text-2xl font-bold text-gray-900 mb-2">{generated.headline}</h2>
              {generated.subheadline && <p className="text-lg text-gray-600 mb-2">{generated.subheadline}</p>}
              {generated.body && <p className="text-gray-700 leading-relaxed whitespace-pre-wrap">{generated.body}</p>}
            </section>
          )}

          {/* Payment from this home's own tax bill + HOA; runs only on click. */}
          {isActive && <PropertyPaymentCard listingSlug={listing.id} />}

          {neighborhood && <NeighborhoodWidget data={neighborhood} />}

          {similarListings.length > 0 && (
            <section data-similar-listings="">
              <h2 className="text-lg font-semibold text-gray-900 mb-3">Similar Listings Nearby</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {similarListings.map((similar) => (
                  <Link key={similar.id} href={`/listings/${similar.id}`} className="block rounded-lg border border-gray-200 overflow-hidden hover:shadow-md transition-shadow">
                    <div className="relative aspect-[4/3] bg-gray-100">
                      {similar.photo_url && <Image src={similar.photo_url} alt={similar.address ?? "Listing"} fill className="object-cover" sizes="(min-width: 640px) 200px, 100vw" />}
                    </div>
                    <div className="p-3">
                      <p className="font-semibold text-gray-900">{similar.list_price ? `$${Number(similar.list_price).toLocaleString()}` : "Price on Request"}</p>
                      <p className="text-sm text-gray-500 truncate">{similar.address}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Request More Info form */}
          <section id="info">
            <h2 className="text-lg font-semibold text-gray-900 mb-3">Request More Information</h2>
            <Card className="border border-gray-200">
              <CardContent className="pt-5">
                <PublicInfoForm listingId={listingId} />
              </CardContent>
            </Card>
          </section>
        </div>

        {/* RIGHT — Agent card + Schedule CTA */}
        <div className="space-y-6">
          {/* Agent card */}
          <Card className="border border-gray-200 overflow-hidden">
            <CardContent className="p-5">
              <div className="flex items-center gap-4 mb-4">
                {agentPhoto ? (
                  <div className="relative h-16 w-16 rounded-full overflow-hidden shrink-0 border-2 border-blue-100">
                    <Image
                      src={agentPhoto}
                      alt={agentName ?? "Agent"}
                      fill
                      className="object-cover"
                      sizes="64px"
                    />
                  </div>
                ) : (
                  <div className="h-16 w-16 rounded-full bg-blue-100 flex items-center justify-center shrink-0">
                    <span className="text-2xl font-bold text-blue-600">
                      {agentName ? agentName[0].toUpperCase() : "A"}
                    </span>
                  </div>
                )}
                <div className="min-w-0">
                  <p className="font-semibold text-gray-900 text-base leading-tight">
                    {agentName ?? "Listing Agent"}
                  </p>
                  {brokerageName && (
                    <p className="text-xs text-gray-500 mt-0.5 truncate">{brokerageName}</p>
                  )}
                </div>
              </div>

              {agentPhone && (
                <a
                  href={`tel:${agentPhone}`}
                  className="flex items-center gap-2 text-sm text-gray-700 hover:text-blue-600 mb-2 group"
                >
                  <Phone className="h-4 w-4 text-gray-400 group-hover:text-blue-500" />
                  {agentPhone}
                </a>
              )}
              {agentEmail && (
                <a
                  href={`mailto:${agentEmail}`}
                  className="flex items-center gap-2 text-sm text-gray-700 hover:text-blue-600 mb-4 group truncate"
                >
                  <Mail className="h-4 w-4 text-gray-400 group-hover:text-blue-500 shrink-0" />
                  <span className="truncate">{agentEmail}</span>
                </a>
              )}
            </CardContent>
          </Card>

          {/* Schedule a Showing CTA */}
          <Card className="border border-blue-200 bg-blue-50 overflow-hidden" id="schedule">
            <CardContent className="p-5">
              <h3 className="font-semibold text-blue-900 mb-1">Schedule a Showing</h3>
              <p className="text-xs text-blue-700 mb-4">
                Request a private tour of this property.
              </p>
              <PublicShowingForm listingId={listingId} sessionToken={sessionToken} />
            </CardContent>
          </Card>

          {/* Outside-agent path — buyer agents at other brokerages can submit
              an agent-to-agent showing request without portal access. */}
          <div>
            <OutsideAgentShowingForm listingId={listingId} />
          </div>
        </div>
      </div>

      {/* Footer */}
      <footer className="border-t border-gray-200 mt-12 py-8 bg-gray-50">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 text-center text-xs text-gray-400">
          {brokerageName && <p className="font-medium text-gray-600 mb-1">{brokerageName}</p>}
          <p>
            All information is deemed reliable but not guaranteed. Equal housing opportunity.
          </p>
          {listing.mls_number && (
            <p className="mt-1">MLS Listing #{listing.mls_number}</p>
          )}
        </div>
      </footer>
    </div>
  )
}
