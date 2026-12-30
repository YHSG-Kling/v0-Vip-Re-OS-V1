import { notFound } from "next/navigation"
import { createServiceClient } from "@/lib/supabase/service"
import { publiclyVisibleListingStatuses } from "@/lib/listings/listing-status-sync"
import { invitesBackupOffers, readListingContractFacts, underContractLabel, underContractShowingHold, UNDER_CONTRACT_SHOWING_LINE } from "@/lib/transactions/contingency-deadlines"
import type { Metadata } from "next"
import Image from "next/image"
import { Card, CardContent } from "@/components/ui/card"
import { Bed, Bath, Ruler, Calendar, Home, MapPin, Phone, Mail } from "lucide-react"
import { ListingContactCard, ScheduleShowingAnchor } from "./public-showing-form"
import { OutsideAgentShowingForm } from "./outside-agent-showing-form"
import { LandingVideo } from "@/app/components/public-site/LandingVideo"
import { SurfaceState } from "@/app/components/shared/role-gate-notice"
// MERGED FROM the retired /listing/[slug] page (wave 159 round QZ, lane SC3c).
import Link from "next/link"
import { getLandingPageBySlug, getNeighborhoodData, getSimilarListings, incrementLandingPageViews, logLandingSession } from "@/app/actions/listing-landing"
import { NeighborhoodWidget } from "@/app/components/listing-landing/NeighborhoodWidget"
import { PropertyPaymentCard, type PaymentFactsOnFile } from "@/app/components/listing-landing/PropertyPaymentCard"
import { computeDaysOnMarket } from "@/lib/listings/compute-dom"
import { buildRealEstateListingJsonLd, buildBreadcrumbJsonLd, serializeJsonLd } from "@/lib/geo/video-landing"
import { siteUrl } from "@/lib/platform/site-url"
import { listingPhotoUrl, loadProductBrand, readableTextOn, safeBrandColor, siteBrandColor, tenantInitials, tenantMarkFrom, tenantPageMetadata } from "@/lib/platform/product-brand"
import { BrokerageBrand, HomeCover, TenantMarkBadge } from "@/app/components/portal/HomeCover"
import { tenantWebsitePath } from "@/lib/kernel/tenant-creation"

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

/**
 * WHAT IS ON FILE FOR THIS HOME'S PAYMENT ESTIMATE (wave 159 round QZ, lane WB). The calculator's intro said it used "the
 * property-tax bill and HOA dues where they are already on file" and then asked for a tax rate and HOA dues, never saying
 * whether anything was on file for THIS home. The answer comes from the SAME door the card's "Calculate" asks for an anonymous
 * visitor — app/actions/calculators.ts getPublicPropertyFacts → lookupPublicPropertyFacts with STORED_FACTS_ONLY: the
 * brokerage's own listing row (list price, hoa_dues) and a county record the OS already holds. STORED_FACTS_ONLY calls no
 * provider, so a page view still spends nothing. null = not read (the card then claims nothing either way).
 */
async function paymentFactsOnFile(listing: { brokerage_id: string; address: string | null; city: string | null; state: string | null; zip: string | null }): Promise<PaymentFactsOnFile | null> {
  if (!listing.address?.trim()) return null
  try {
    const { lookupPublicPropertyFacts, STORED_FACTS_ONLY } = await import("@/lib/ai-isa/property-lookup-rail")
    const r = await lookupPublicPropertyFacts({ brokerageId: listing.brokerage_id, address: { street: listing.address, city: listing.city, state: listing.state, zip: listing.zip } }, STORED_FACTS_ONLY)
    if (r.rungsTried.length === 0) return null
    const f = r.facts
    return { listPrice: f?.listPrice ?? null, annualPropertyTax: f?.annualPropertyTax ?? null, propertyTaxYear: f?.propertyTaxYear ?? null, hoaMonthly: f?.hoaMonthly ?? null }
  } catch (e) {
    console.warn("[listings/public] the stored payment facts were not read — the calculator claims nothing on file either way:", e instanceof Error ? e.message : String(e))
    return null
  }
}

// The tab's shape is the ONE tenant vocabulary (tenantPageMetadata, lib/platform/product-brand.ts).
/** A tab with no listing to name: no tenant, and its own description so the platform's is not inherited. */
const unnamed = (words: string): Metadata => ({ ...tenantPageMetadata(words, null, "This listing is not available."), robots: { index: false } })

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
    const about = (alone.content!.subheadline ?? alone.content!.body ?? "Real estate listing").slice(0, 160)
    const tab = tenantPageMetadata(alone.content!.headline, await publicTenantName(service, alone.brokerage_id), about)
    const words = tab.title.absolute
    return { ...tab, openGraph: { title: words, description: about, type: "website" }, twitter: { card: "summary", title: words, description: about } }
  }

  const price = listing.list_price
    ? `$${Number(listing.list_price).toLocaleString()}`
    : "Price on Request"

  const shown = await publicAddressDisplay(listing as any)
  const tenant = await publicTenantName(service, listing.brokerage_id)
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

  const tab = tenantPageMetadata(`${shown.titleLine} — ${price}`, tenant, description.slice(0, 160))
  const title = tab.title.absolute

  return {
    ...tab,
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
      "id, address, city, state, zip, list_price, bedrooms, bathrooms, sqft, description:public_remarks, property_type, year_built, mls_number, status, agent_id, brokerage_id, created_at, go_live_date, lot_size, lot_size_unit, hoa_dues, has_pool, has_septic, has_solar, metadata"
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
  // UNDER CONTRACT (wave 159 round QZ, lane YD — owner, OI-P10-1: "Listing status after a compliance-gate deal should go
  // active-under contract."). Every door that puts a deal under contract writes `pending` (lib/transactions/offer-bridge.ts
  // moveListingUnderContract — the stage machine's UNDER_CONTRACT). Such a home is never offered as if open: no showing request
  // (header link, hero link, contact card, outside-agent form) and no "InStock" claim in its schema.org Offer — the visitor can
  // ask about it, or about a backup offer, through the inquiry door with its own consent wording.
  const underContract = listing.status === "pending"
  // SOLD (wave 159 round QZ, lane YI — owner ruling 2026-12-26): a sold home never offers a showing either. It says Sold and
  // offers "Ask about homes like this" through the same inquiry door (`listing_inquiry`) and consent wording.
  const sold = listing.status === "sold"
  const sessionToken = crypto.randomUUID()
  // The same analytics writer (smart_landing_sessions + listing_page_analytics); fire-and-forget.
  void logLandingSession({ listingId: listing.id, utmSource: search.utm_source, utmMedium: search.utm_medium, utmCampaign: search.utm_campaign, qrSource: search.qr_source, sessionToken })
  // The generated landing page the visitor came by (?lp=<slug>, set by the /listing/<slug> redirect): published, and of
  // THIS listing and brokerage. Never for Coming Soon — its words were not held to the address rule.
  const landing = search.lp && listing.status !== "coming_soon" ? await getLandingPageBySlug(search.lp).catch(() => null) : null
  const generated = landing && landing.listing_id === listing.id && landing.brokerage_id === listing.brokerage_id ? landing.content : null
  if (generated) void incrementLandingPageViews(landing!.id, landing!.view_count)
  const [neighborhood, similarListings, paymentOnFile] = isActive && listing.brokerage_id
    ? await Promise.all([
        getNeighborhoodData(listing.id),
        getSimilarListings(listing.id),
        paymentFactsOnFile({ ...listing, brokerage_id: listing.brokerage_id }),
      ])
    : [null, [], null]
  const daysOnMarket = isActive ? computeDaysOnMarket(listing.go_live_date ?? null) : null
  // "PROPERTY DETAILS" LISTS ONLY WHAT THE TILES DO NOT (wave 159 round QZ, lane WJ): it repeated bedrooms, bathrooms, square
  // feet and year built from the four tiles directly above it, and the MLS number the footer's listing line already carries.
  // Stored columns only; a blank, a zero or a lot with no unit is not stated. listings.hoa_dues is MONTHLY (the payment rail).
  const lotSize = Number(listing.lot_size ?? 0)
  const lotUnit = listing.lot_size_unit === "acres" ? (lotSize === 1 ? "acre" : "acres") : listing.lot_size_unit === "square_feet" ? "sq ft" : null
  const hoaDues = Number(listing.hoa_dues ?? 0)
  const details: Array<[string, string]> = ([
    ["Property Type", listing.property_type ? listing.property_type.replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase()) : null],
    ["Lot Size", lotSize > 0 && lotUnit ? `${lotSize.toLocaleString()} ${lotUnit}` : null],
    ["HOA Dues", hoaDues > 0 ? `$${hoaDues.toLocaleString()} / month` : null],
    ["Pool", listing.has_pool === true ? "Yes" : null],
    ["Solar Panels", listing.has_solar === true ? "Yes" : null],
    ["Septic System", listing.has_septic === true ? "Yes" : null],
    ["Days on Market", daysOnMarket !== null ? String(daysOnMarket) : null],
  ] as Array<[string, string | null]>).filter((d): d is [string, string] => !!d[1])
  // ONE fact is a tile, not a section of one row (lane WJ, round two).
  const lone = details.length === 1 ? details[0] : null
  const tileCount = [listing.bedrooms, listing.bathrooms, listing.sqft, listing.year_built].filter((v) => v != null).length + (lone ? 1 : 0)
  // TOMBSTONE (wave 159 round QZ, lane XF): `tallRail` (two or more similar homes stood beside the request form, which then
  // spanned two columns) is gone — the similar homes are the grid's last, full-width row now and the form always spans it.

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
      const { data: agentRow, error: agentErr } = await service
        .from("agents")
        .select("user_id, profile_image_url, phone_office, phone_mobile")
        .eq("id", listing.agent_id)
        .eq("brokerage_id", listing.brokerage_id)
        .maybeSingle()
      // A refused read is said, not swallowed (CLAUDE.md §3): the card then shows no agent rather than a wrong one.
      if (agentErr) console.warn("[listing] the listing agent was not read — no agent card:", agentErr.message)
      if (!agentRow?.user_id) return agentRow ? { agentRow, userRow: null } : null
      const { data: userRow } = await service
        .from("users")
        .select("first_name, last_name, email, phone")
        .eq("id", agentRow.user_id)
        .maybeSingle()
      return { agentRow, userRow }
    })(),

    listing.brokerage_id
      ? service.from("brokerages").select("name, logo_url, primary_color, phone, slug, status, deleted_at").eq("id", listing.brokerage_id).maybeSingle()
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
  // THE AGENT'S OWN NUMBER, in the brand cascade's order (lib/branding/resolve-brand-context.ts `phone`, lane SH — SH13):
  // agents.phone_office, agents.phone_mobile, then users.phone — the same order the agent's public page reads
  // (app/p/[agentSlug]/page.tsx phoneDisplay). This card read users.phone alone, so an agent with only an office or mobile line
  // showed an email and no phone here while their own page offered "Call" (wave 159 round QZ, lane TE). A blank is not a number.
  const agentPhone: string | null = [
    (agentInfo?.agentRow as { phone_office?: string | null } | null)?.phone_office,
    (agentInfo?.agentRow as { phone_mobile?: string | null } | null)?.phone_mobile,
    (agentInfo?.userRow as { phone?: string | null } | null)?.phone,
  ].map((p) => (p ?? "").trim()).find((p) => p.length > 0) ?? null
  const agentEmail: string | null = agentInfo?.userRow?.email ?? null
  const agentPhoto: string | null =
    agentInfo?.agentRow?.profile_image_url ?? null

  if ((brokerageResult as { error?: { message?: string } | null })?.error) console.warn("[listing] the brokerage was not read — no name, mark or office line:", (brokerageResult as { error?: { message?: string } }).error?.message)
  const brokerageName: string | null = (brokerageResult as any)?.data?.name ?? null
  // With no number of the agent's own, the card offers the OFFICE's line — labelled as the office's, never passed off as theirs.
  const officePhone: string | null = agentPhone ? null : (((brokerageResult as any)?.data?.phone ?? "") as string).trim() || null
  // The tenant's mark and color for a home with no photo yet (the ONE sanitizer, lib/platform/product-brand.ts tenantMarkFrom).
  const brokerageRow = (brokerageResult as { data?: { logo_url?: string | null; primary_color?: string | null } | null })?.data ?? null
  const mark = tenantMarkFrom(brokerageName ? { displayName: brokerageName, visual: { logoUrl: brokerageRow?.logo_url ?? null, primaryColor: brokerageRow?.primary_color ?? null } } : null)
  const coverColor = safeBrandColor(brokerageRow?.primary_color)
  // THE WAY TO THE BROKERAGE'S SITE (lane WJ) — the agent page's rule: no slug, archived or deleted → no link (it serves no site).
  const siteRow = (brokerageResult as { data?: { slug?: string | null; status?: string | null; deleted_at?: string | null } | null })?.data ?? null
  const brokerageSiteHref = siteRow?.slug && !siteRow.deleted_at && siteRow.status !== "archived" ? tenantWebsitePath(siteRow.slug) : null
  // THE BUTTONS' COLOUR (wave 159 round QZ, lane VD): the agent page's and the website's own rule (siteBrandColor). Set once
  // on the page root as --tenant / --on-tenant; the header link, the contact card and "Calculate" paint from it.
  const brand = siteBrandColor(brokerageRow?.primary_color).color
  const hasHeroPhoto = !!(heroPhoto?.file_url || heroPhoto?.thumbnail_url)

  const price = listing.list_price
    ? `$${Number(listing.list_price).toLocaleString()}`
    : "Price on Request"

  const shown = await publicAddressDisplay(listing as any)

  // THE ONE LABEL RULE for a home under contract (lib/transactions/contingency-deadlines.ts underContractLabel — lane YI): its deal
  // in escrow, read pinned to the listing's own brokerage, says which — "Active Under Contract" while a contingency is open,
  // "Pending" once every one is removed or waived, "Under Contract" when the deal records nothing or could not be read. Only the
  // contingency columns are read; nothing financial reaches this public page.
  const contract = underContract ? await readListingContractFacts(service, listing.brokerage_id, [listing.id]) : null
  if (contract?.error) console.warn("[listing] the deal's contingencies were not read — the label reads \"Under Contract\":", contract.error)
  const contractLabel = underContractLabel(contract?.byListing[listing.id] ?? null)
  // Backup offers are invited only on the seller's recorded yes, while the home is Active Under Contract (the ONE rule).
  const takesBackups = invitesBackupOffers(listing as { status?: string | null; metadata?: unknown }, contractLabel)
  // No showing on a home under contract (owner, 2026-12-29), unless the agent opened showings for backup offers (the ONE rule).
  const showingsForBackups = underContract && !underContractShowingHold(listing as { metadata?: unknown }, contractLabel)
  const showingsHeld = underContract && !showingsForBackups
  const noShowing = showingsHeld || sold

  const statusLabel =
    listing.status === "active"
      ? "For Sale"
      : listing.status === "pending"
      ? contractLabel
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
    description: (shown.description ?? "").slice(0, 300) || `${shown.heading} ${sold ? "sold" : underContract ? "under contract" : "for sale"}`,
    url: pageUrl,
    imageUrl: heroPhoto?.file_url ?? null,
    streetAddress: shown.heading === listing.address ? listing.address : null,
    city: listing.city,
    state: listing.state,
    price: listing.list_price,
    bedrooms: listing.bedrooms,
    bathrooms: listing.bathrooms,
    available: !noShowing,
  })
  const breadcrumbJsonLd = buildBreadcrumbJsonLd({
    siteName: (await loadProductBrand(service)).name, siteUrl: siteUrl(),
    agentName, pageName: shown.heading || "Listing", pageUrl,
  })

  return (
    <div className="min-h-screen bg-white" style={{ "--tenant": brand, "--on-tenant": readableTextOn(brand) } as React.CSSProperties}>
      {listingJsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(listingJsonLd) }} />}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }} />
      {/* The brokerage bar — the agent page's treatment (lane WJ): its color on the top edge, its mark and name, its site. */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-gray-200 shadow-sm" style={{ borderTopColor: brand, borderTopWidth: 4 }} data-listing-brokerage-bar="">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            {brokerageName && <BrokerageBrand name={brokerageName} mark={mark} href={brokerageSiteHref} siteAttr="data-listing-brokerage-site" />}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <ScheduleShowingAnchor listingId={listing.id} sessionToken={sessionToken} underContract={showingsHeld} sold={sold} />
          </div>
        </div>
      </header>

      {/* Hero — full-width photo. With no approved photo yet (wave 159 round QZ, lane SE) it is a SHORTER titled cover in the
          brokerage's color with its mark, saying photos are coming and offering the tour — not 540 px of an empty-square icon
          over "No photos available". SHORTER AGAIN from lg up (lane WB): at 1440 the 340 px cover was mostly empty gradient
          above one line of title; its words need ~250 px once the title and price share a row, as they do from lg. A phone and a
          tablet keep 340 px, where the price can wrap under the title. SHORTER STILL from lg (lane XF): 260 px was still ~110 px of
          bare color above the title at 1440 and pushed the request below the first screen; the top line and the title need ~210.
          TIGHTER (lane YB): 200 px from lg and 300 px below it — what the top line, the title and a wrapped price need. */}
      <div className={`relative w-full bg-gray-900 ${hasHeroPhoto ? "" : "h-[300px] lg:h-[200px]"}`} style={hasHeroPhoto ? { height: "min(60vh, 540px)" } : undefined} data-listing-hero-frame="">
        {hasHeroPhoto ? (
          <Image
            src={heroPhoto!.file_url || heroPhoto!.thumbnail_url}
            alt={`${shown.heading} — hero photo`}
            fill
            className="object-cover"
            priority
            sizes="100vw"
          />
        ) : (
          <div
            className="absolute inset-0"
            style={{ backgroundColor: coverColor, backgroundImage: "linear-gradient(135deg, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0) 55%, rgba(0,0,0,0.18) 100%)", color: readableTextOn(coverColor) }}
            data-listing-hero="titled"
          >
            {/* ON THE PAGE'S COLUMN (lane WB): the same max-w-6xl + px-4 sm:px-6 as the header bar and the body below. */}
            <div className="max-w-6xl mx-auto flex flex-wrap items-center gap-x-3 gap-y-1 px-4 sm:px-6 pt-3 text-sm font-medium">
              {mark ? <TenantMarkBadge brand={mark} /> : null}
              <span className="uppercase tracking-wide text-xs font-semibold opacity-90">Photos coming soon</span>
              <a href="#schedule" className="inline-flex min-h-11 items-center underline underline-offset-2 opacity-95 hover:opacity-100">{sold ? "Sold — ask about homes like this" : showingsHeld ? "Under contract — ask about this home" : "Request a showing to see it in person"}</a>
            </div>
          </div>
        )}

        {/* Gradient overlay + price badge */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
        {/* THE TITLE AND PRICE ON THE PAGE'S COLUMN (wave 159 round QZ, lane WB): the padding sat OUTSIDE the max-w-6xl box, so at
            1440 the title began at x≈144 and the price ended at x≈1296, 24 px outside the 168–1272 edges of the header bar and
            the body. The padding is inside the box now, as the header's is. */}
        <div className="absolute bottom-0 left-0 right-0 pb-6 pt-12">
          <div className="max-w-6xl mx-auto px-4 sm:px-6" data-listing-hero-column="">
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
              <div className="text-left sm:text-right shrink-0">
                <p className="text-3xl sm:text-5xl font-extrabold text-white drop-shadow-md">
                  {price}
                </p>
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

      {/* Main content grid. REBALANCED (wave 159 round QZ, lane VD): the contact card, consent words and all, stood in the
          third-width column and ran ~1,300 px past the home's details at 1440, leaving that much blank beside it. It is now a
          full-width band under the two columns; the similar homes sit under the agent card. Every block is PLACED at lg (column
          and row), so source order is only the phone's order — THIS home first (lane WB: another home came before this home's
          agent and inquiry at 390): details, agent, request, outside agent, then similar homes.
          ROWS, NOT A RAIL (lane XF): the similar homes stood under the agent card in the third column, so at 1440 the details'
          row grew to the rail's height and the request band began after a ~210 px blank under "About This Property", below the
          first screen. They are the grid's last row now, across its width; the request band starts right under the details. */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* LEFT — Details */}
        <div className="lg:col-span-2 lg:col-start-1 lg:row-start-1 space-y-8">
          {/* Property stats */}
          <section>
            <div className={`grid grid-cols-2 gap-4 ${tileCount === 5 ? "sm:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.4fr)]" : "sm:grid-cols-4"}`} data-listing-tiles="">
              {listing.bedrooms != null && (
                <div className="flex flex-col items-center gap-1 p-4 rounded-xl border border-gray-200 bg-gray-50">
                  <Bed className="h-6 w-6 text-[var(--tenant)]" />
                  <span className="text-2xl font-bold text-gray-900">{listing.bedrooms}</span>
                  <span className="text-xs text-gray-500">Bedrooms</span>
                </div>
              )}
              {listing.bathrooms != null && (
                <div className="flex flex-col items-center gap-1 p-4 rounded-xl border border-gray-200 bg-gray-50">
                  <Bath className="h-6 w-6 text-[var(--tenant)]" />
                  <span className="text-2xl font-bold text-gray-900">{listing.bathrooms}</span>
                  <span className="text-xs text-gray-500">Bathrooms</span>
                </div>
              )}
              {listing.sqft != null && (
                <div className="flex flex-col items-center gap-1 p-4 rounded-xl border border-gray-200 bg-gray-50">
                  {/* An area measure, not a bare square (lane WB): the empty square read as an unticked box or a missing icon. */}
                  <Ruler className="h-6 w-6 text-[var(--tenant)]" aria-hidden="true" />
                  <span className="text-2xl font-bold text-gray-900">
                    {Number(listing.sqft).toLocaleString()}
                  </span>
                  <span className="text-xs text-gray-500">Sq Ft</span>
                </div>
              )}
              {listing.year_built != null && (
                <div className="flex flex-col items-center gap-1 p-4 rounded-xl border border-gray-200 bg-gray-50">
                  <Calendar className="h-6 w-6 text-[var(--tenant)]" />
                  <span className="text-2xl font-bold text-gray-900">{listing.year_built}</span>
                  <span className="text-xs text-gray-500">Year Built</span>
                </div>
              )}
              {lone && (
                <div className={`flex flex-col items-center justify-center gap-1 px-2 py-4 rounded-xl border border-gray-200 bg-gray-50 text-center ${tileCount % 2 === 1 ? "col-span-2 sm:col-span-1" : ""}`} data-listing-lone-fact="">
                  <Home className="h-6 w-6 text-[var(--tenant)]" aria-hidden="true" />
                  <span className="text-lg font-bold leading-tight text-gray-900">{lone[1]}</span>
                  <span className="text-xs text-gray-500">{lone[0]}</span>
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

          {/* Property details table — only facts not shown above (`details`); with fewer than two, no section (one is a tile). The MLS number is stated once,
              in the footer's listing line. */}
          {details.length > 1 && (
            <section data-property-details="">
              <h2 className="text-lg font-semibold text-gray-900 mb-3">Property Details</h2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-y-2 gap-x-8 text-sm">
                {details.map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-3 border-b border-gray-100 py-2">
                    <dt className="text-gray-500">{label}</dt>
                    <dd className="font-medium text-gray-900">{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {/* The published landing page's own words (listing_landing_pages). */}
          {generated?.headline && (
            <section data-landing-content="">
              <h2 className="text-2xl font-bold text-gray-900 mb-2">{generated.headline}</h2>
              {generated.subheadline && <p className="text-lg text-gray-600 mb-2">{generated.subheadline}</p>}
              {generated.body && <p className="text-gray-700 leading-relaxed whitespace-pre-wrap">{generated.body}</p>}
            </section>
          )}

          {/* TOMBSTONE (wave 159 round QZ, lane SE): the "Request More Information" section that stood here is gone — its form
              (app/listings/[listingId]/public-info-form.tsx, the listing_inquiry door, unchanged) is now one of the two requests
              of the ONE contact card in the band below (ListingContactCard, ./public-showing-form.tsx), so the page shows ONE
              consent block, not two full walls of it. */}
        </div>

        {/* RIGHT — Agent card (beside the details at lg) */}
        <div className="min-w-0 lg:col-start-3 lg:row-start-1">
          {/* Agent card. The Card's own py-6 sat on top of the content's p-5 (and a trailing mb-4), so the card was ~45 px of
              padding above its two lines and ~60 px below them (wave 159 round QZ, lane TE): the content's padding is the card's. */}
          <Card className="gap-0 border border-gray-200 py-0 overflow-hidden" data-listing-agent-card="">
            <CardContent className="p-5">
              <div className="flex items-center gap-4">
                {agentPhoto ? (
                  <div className="relative h-16 w-16 rounded-full overflow-hidden shrink-0 border-2 border-gray-100">
                    <Image
                      src={agentPhoto}
                      alt={agentName ?? "Agent"}
                      fill
                      className="object-cover"
                      sizes="64px"
                    />
                  </div>
                ) : (
                  <div className="h-16 w-16 rounded-full bg-[var(--tenant)] flex items-center justify-center shrink-0" aria-hidden="true">
                    <span className="text-xl font-bold text-[var(--on-tenant)]" data-agent-initials="">
                      {agentName ? tenantInitials(agentName) || agentName[0].toUpperCase() : "A"}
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

              {(agentPhone || officePhone || agentEmail) && (
                <div className="mt-4 space-y-2">
                  {agentPhone && (
                    <a
                      href={`tel:${agentPhone}`}
                      className="flex items-center gap-2 text-sm text-gray-700 hover:underline group"
                    >
                      <Phone className="h-4 w-4 text-gray-400 shrink-0" aria-hidden="true" />
                      {agentPhone}
                    </a>
                  )}
                  {officePhone && (
                    <a
                      href={`tel:${officePhone}`}
                      className="flex items-center gap-2 text-sm text-gray-700 hover:underline group"
                      data-listing-office-phone=""
                    >
                      <Phone className="h-4 w-4 text-gray-400 shrink-0" aria-hidden="true" />
                      {/* The number, then whose line it is on its own line (lane XF): "· Larkhaven Realty office" wrapped, leaving
                          "office" alone on a line in the third-width card. */}
                      <span className="flex flex-col leading-tight">{officePhone}<span className="text-xs text-gray-600">{brokerageName ? `${brokerageName} office` : "Office"}</span></span>
                    </a>
                  )}
                  {agentEmail && (
                    <a
                      href={`mailto:${agentEmail}`}
                      className="flex min-w-0 items-center gap-2 text-sm text-gray-700 hover:underline group"
                    >
                      <Mail className="h-4 w-4 text-gray-400 shrink-0" aria-hidden="true" />
                      <span className="break-all">{agentEmail}</span>
                    </a>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* THE REQUESTS — a full-width band under both columns. ON THE PAGE'S COLUMN EDGES (wave 159 round QZ, lane WB): it was
            held to a centred max-w-3xl (336–1104 at 1440) with blank on both sides; it now spans the column like the header, hero
            and details, and the forms inside lay their fields out in two columns at lg (./public-showing-form.tsx). */}
        <div className="w-full space-y-6 lg:col-span-3 lg:col-start-1 lg:row-start-2" data-listing-contact-band="">
          {/* THE contact card: request a showing OR ask a question — one form at a time, one consent block (wave 159 round
              QZ, lane SE). Each request keeps its own door and its own consent wording (showing_request / listing_inquiry). */}
          <Card className="gap-0 border border-gray-200 border-t-[3px] border-t-[var(--tenant)] bg-gray-50 py-0 overflow-hidden scroll-mt-20" id="schedule">
            <CardContent className="p-5">
              <ListingContactCard listingId={listingId} sessionToken={sessionToken} agentName={agentName} underContract={underContract} takesBackups={takesBackups} backupShowings={showingsForBackups} holdLine={contractLabel === "Active Under Contract" ? UNDER_CONTRACT_SHOWING_LINE : "This home is under contract"} sold={sold} />
            </CardContent>
          </Card>

          {/* Outside-agent path — buyer agents at other brokerages can submit
              an agent-to-agent showing request without portal access. Not for a home under contract (lane YD, above) or sold (lane YI). */}
          {!noShowing && (
            <div>
              <OutsideAgentShowingForm listingId={listingId} />
            </div>
          )}
        </div>

        {/* THE ESTIMATE AND THE NEIGHBORHOOD (wave 159 round QZ, lane WJ): their own block, the full width
            of the grid. AFTER the requests (round two): lane WB's phone order kept this home first but left the calculator, inside the
            details, ahead of the agent card and the form; a phone, a keyboard and the wide layout now all meet the form first. */}
        {(isActive || neighborhood) && (
          <div className="min-w-0 space-y-8 lg:col-span-3 lg:col-start-1 lg:row-start-3" data-listing-estimate="">
            {/* Payment from this home's own tax bill + HOA; the estimate runs only on click. The card is told what is on file (the
                stored-facts read above), so its intro says that for THIS home. "Calculate" is an OUTLINE in the brokerage's color
                (lane WB): filled, it competed with the page's one primary, the showing request. */}
            {isActive && (
              <div className="[&_[data-slot=button]]:border-[var(--tenant)] [&_[data-slot=button]]:text-[var(--tenant)] [&_[data-slot=button]:hover]:bg-gray-50">
                <PropertyPaymentCard listingSlug={listing.id} onFile={paymentOnFile} />
              </div>
            )}

            {neighborhood && <NeighborhoodWidget data={neighborhood} />}
          </div>
        )}

        {similarListings.length > 0 && (
          <section className={`min-w-0 lg:col-span-3 lg:col-start-1 ${isActive || neighborhood ? "lg:row-start-4" : "lg:row-start-3"}`} data-similar-listings="">
            <h2 className="text-lg font-semibold text-gray-900 mb-3">Similar Listings Nearby</h2>
            {/* TWO across at most (wave 159 round QZ, lane TE: three made a ~230 px card); two across at lg too now that the row
                spans the grid (lane XF: one across was for the third-width rail), so a card is ~540 px; the cover lays out in flow
                (HomeCover.tsx). */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {similarListings.map((similar) => {
                const photo = listingPhotoUrl(similar.photo_url)
                return (
                  <Link key={similar.id} href={`/listings/${similar.id}`} className="block rounded-lg border border-gray-200 overflow-hidden hover:shadow-md transition-shadow" data-home-card="">
                    {photo ? (
                      <div className="relative aspect-[4/3] bg-gray-100">
                        <Image src={photo} alt={similar.address ?? "Listing"} fill className="object-cover" sizes="(min-width: 640px) 360px, 100vw" />
                      </div>
                    ) : (
                      // TYPOGRAPHIC with no photo (wave 159 round QZ, lane UG): a thin band in the brokerage's color with its
                      // mark, the street and "Photos coming soon"; the body carries the price large, the city and the facts.
                      <HomeCover title={similar.address ?? "Home for sale"} brand={mark} compact={{ note: "Photos coming soon" }} />
                    )}
                    <div className="p-3">
                      <p className={`${photo ? "" : "text-xl "}font-semibold text-gray-900`} data-home-card-price="">{similar.list_price ? `$${Number(similar.list_price).toLocaleString()}` : "Price on Request"}</p>
                      {/* The street once: under a photo the body names the home; the band already prints it. */}
                      {photo && similar.address ? <p className="text-sm text-gray-500">{similar.address}</p> : null}
                      {(() => {
                        // The same facts line as the homepage's card for the same home (lane UG): it dropped the square feet.
                        const facts = [photo ? "" : [similar.city, similar.state].filter(Boolean).join(", "), similar.bedrooms != null ? `${similar.bedrooms} bd` : "", similar.bathrooms != null ? `${similar.bathrooms} ba` : "", similar.sqft != null ? `${Number(similar.sqft).toLocaleString()} sqft` : ""].filter(Boolean)
                        return facts.length > 0 ? <p className="text-sm text-gray-500" data-home-card-facts="">{facts.join(" · ")}</p> : null
                      })()}
                      <p className="mt-1 flex min-h-11 items-center text-xs font-semibold text-[var(--tenant)]">See the home →</p>
                    </div>
                  </Link>
                )
              })}
            </div>
          </section>
        )}
      </div>

      {/* Footer */}
      <footer className="border-t border-gray-200 mt-12 py-8 bg-gray-50">
        {/* Readable (lane WB): the disclaimer and MLS line were gray-400 on gray-50 (~2.4:1); gray-600 reads at ~7:1. */}
        <div className="max-w-6xl mx-auto px-4 sm:px-6 text-center text-xs text-gray-600" data-listing-footer="">
          {brokerageName && <p className="font-medium text-gray-800 mb-1">{brokerageName}</p>}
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
