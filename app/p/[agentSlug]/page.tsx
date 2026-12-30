import { logoFileReadable } from "@/lib/branding/logo-readable"
import { LogoHeld } from "@/components/branding/logo-held"
import { notFound } from "next/navigation"
import Link from "next/link"
import { createServiceClient } from "@/lib/supabase/service"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Star, Award, Phone, Mail, BadgeCheck, Home as HomeIcon, Sparkles, MessageSquare,
} from "lucide-react"
import { ProfileLeadCaptureForm } from "./profile-lead-capture-form"
import { SiteChatLauncher } from "@/app/components/public-site/SiteChatLauncher"
import { listingPhotoUrl, readableTextOn, siteBrandColor, tenantInitials, tenantMarkFrom, tenantPageMetadata, type TenantMark } from "@/lib/platform/product-brand"
import { resolveBrandLogo } from "@/lib/branding/resolve-brand-context"
import { BrokerageBrand, EqualHousingFooter, HomeCover } from "@/app/components/portal/HomeCover"
import { tenantWebsitePath } from "@/lib/kernel/tenant-creation"
import { readListingContractFacts, underContractLabel } from "@/lib/transactions/contingency-deadlines"

export const dynamic = "force-dynamic"
export const revalidate = 60

interface AgentProfileData {
  agentId: string
  userId: string
  brokerageId: string
  fullName: string
  bio: string | null
  photoUrl: string | null
  licenseNumber: string | null
  licenseState: string | null
  yearsExperience: number | null
  specializations: string[] | null
  phoneMobile: string | null
  phoneOffice: string | null
  /** users.phone — the seat's own number, the one the client portal shows; the last of the agent's own numbers. */
  phoneUser: string | null
  email: string | null
  brokerageName: string | null
  brokeragePhone: string | null
  brokerageLogoUrl: string | null
  /** The brokerage's own website (app/site/[slug]) — null when it has no slug or is archived / deleted (that address 404s). */
  brokerageSiteHref: string | null
  /** The agent's own office (agents.location_id → locations, this brokerage's, active) — "Harbor Office", "Port Wren, FL". */
  officeName: string | null
  officePlace: string | null
  primaryColor: string | null
  totalSalesLifetime: number | null
  listingsActive: number | null
}

interface ListingItem {
  id: string
  address: string
  city: string | null
  state: string | null
  list_price: number | null
  bedrooms: number | null
  bathrooms: number | null
  sqft: number | null
  status: string | null
  primary_photo_url?: string | null
  /** A home under contract: its words by the one rule (underContractLabel); a sold home: "Sold". Absent on an active home. */
  label?: string
}

interface ReviewItem {
  id: string
  rating: number
  review_text: string | null
  reviewer_name: string | null
  platform: string | null
  created_at: string
  /** Where the review lives on the platform it came from — app/actions/agent-reviews.ts. */
  source_url: string | null
}

/** "Read on Google" / "Read on Zillow" — a friendly label from a review's source_url host. */
function reviewSourceHost(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "")
    const label = host.split(".")[0]
    return label.charAt(0).toUpperCase() + label.slice(1)
  } catch {
    return "the original site"
  }
}

async function loadProfile(slug: string): Promise<{
  profile: AgentProfileData
  listings: ListingItem[]
  /** The agent's homes under contract (status `pending`) and recently sold — the track record, in their own bands. */
  underContract: { homes: ListingItem[]; count: number | null }
  sold: { homes: ListingItem[]; count: number | null }
  reviews: ReviewItem[]
  averageRating: number
  chat: { brokerageSlug: string | null; widgetEnabled: boolean; assistantName: string | null; livePublicId: string | null }
} | null> {
  const svc = createServiceClient()

  const { data: agentRow } = await svc
    .from("agents")
    .select(
      "id, user_id, brokerage_id, license_number, license_state, photo_url, " +
      "bio, specializations, years_experience, phone_mobile, phone_office, " +
      "total_sales_lifetime, location_id"
    )
    .eq("public_slug", slug)
    .maybeSingle()

  if (!agentRow) return null
  const agent = agentRow as any

  // THE TRACK RECORD (wave 159 round QZ, lane YI — owner ruling 2026-12-26): an agent's page shows the homes under contract and
  // the homes sold too, each in its own band and never with a showing button. The same predicate as the active read (this
  // agent, unarchived), one status each — `pending` is the listing under contract (statusForStage("UNDER_CONTRACT")).
  const homesIn = (status: "pending" | "sold") => svc
    .from("listings")
    .select("id, address, city, state, list_price, bedrooms, bathrooms, sqft, status, primary_photo_url", { count: "exact" })
    .eq("agent_id", agent.id)
    .eq("status", status)
    .is("deleted_at", null)
    .order("listing_date", { ascending: false })
    .limit(6)
  const [{ data: user }, { data: brokerage }, { data: listings, count: activeListingCount, error: listingsError }, { data: reviews }, contractRead, soldRead] =
    await Promise.all([
      svc.from("users").select("first_name, last_name, email, phone").eq("id", agent.user_id).maybeSingle(),
      svc.from("brokerages").select("name, phone, logo_url, primary_color, slug, widget_enabled, status, deleted_at").eq("id", agent.brokerage_id).maybeSingle(),
      svc
        .from("listings")
        .select("id, address, city, state, list_price, bedrooms, bathrooms, sqft, status, primary_photo_url", { count: "exact" })
        .eq("agent_id", agent.id)
        // C12 (wave 147, lane 147F — owner ruling 8): the public profile NARROWS the shared public set to `active` and,
        // like every public reader, never shows an ARCHIVED listing (`deleted_at` — it was missing here).
        .eq("status", "active")
        .is("deleted_at", null)
        .order("listing_date", { ascending: false })
        .limit(6),
      svc
        .from("agent_reviews")
        .select("id, rating, review_text, reviewer_name, platform, created_at, source_url")
        .eq("agent_id", agent.id)
        .eq("is_published", true)
        .order("created_at", { ascending: false })
        .limit(8),
      homesIn("pending"),
      homesIn("sold"),
    ])
  // A refused read shows no band (and says so in the log) — never an empty track record presented as "none".
  if (contractRead.error) console.warn("[p/agent] the homes under contract were not read — no band:", contractRead.error.message)
  if (soldRead.error) console.warn("[p/agent] the sold homes were not read — no band:", soldRead.error.message)
  const contractHomes = (contractRead.error ? [] : (contractRead.data ?? [])) as ListingItem[]
  // Each home under contract is worded by the ONE rule, from its deal in escrow in this agent's own brokerage (contingency
  // columns only). No deal read, or a refused one, reads "Under Contract".
  const facts = contractHomes.length > 0 ? await readListingContractFacts(svc, agent.brokerage_id, contractHomes.map((l) => l.id)) : { byListing: {}, error: null }
  if (facts.error) console.warn("[p/agent] the deals' contingencies were not read — the homes read \"Under Contract\":", facts.error)

  // The agent's office, for the line that says where they work when no bio is stored: only this brokerage's, only an active one.
  // A refused read is said and shows no office — never another brokerage's.
  const { data: office, error: officeErr } = agent.location_id
    ? await svc.from("locations").select("name, city, state, status").eq("id", agent.location_id).eq("brokerage_id", agent.brokerage_id).maybeSingle()
    : { data: null, error: null }
  if (officeErr) console.warn("[p/agent] the agent's office was not read — no office named:", officeErr.message)
  const liveOffice = office && ((office as { status?: string | null }).status ?? "active") === "active" ? (office as { name?: string | null; city?: string | null; state?: string | null }) : null

  const { data: agentIdentity } = await svc.from("ai_identity_profiles")
    .select("assistant_name").eq("scope_type", "agent").eq("scope_id", agent.id).maybeSingle()

  // D-ID Express v4 live agent AS AN OPTION on the agent's own public profile
  // (owner ruling, wave 58) — prefers an embed scoped to THIS agent so it is
  // their own twin/voice, never another agent's borrowed by a brokerage-wide
  // fallback (lib/embed/resolve-site-embed.ts).
  const { resolveSiteLiveAgentEmbed } = await import("@/lib/embed/resolve-site-embed")
  const liveEmbed = await resolveSiteLiveAgentEmbed(svc, { brokerageId: agent.brokerage_id, agentId: agent.id }).catch(() => null)

  const fullName = [user?.first_name, user?.last_name].filter(Boolean).join(" ") || "Your Agent"
  const reviewArr = reviews ?? []
  const averageRating =
    reviewArr.length > 0
      ? reviewArr.reduce((s, r) => s + r.rating, 0) / reviewArr.length
      : 0

  return {
    profile: {
      agentId: agent.id,
      userId: agent.user_id,
      brokerageId: agent.brokerage_id,
      fullName,
      bio: agent.bio ?? null,
      photoUrl: agent.photo_url ?? null,
      licenseNumber: agent.license_number ?? null,
      licenseState: agent.license_state ?? null,
      yearsExperience: agent.years_experience ?? null,
      specializations: agent.specializations ?? null,
      phoneMobile: agent.phone_mobile ?? null,
      phoneOffice: agent.phone_office ?? null,
      phoneUser: (user as { phone?: string | null } | null)?.phone ?? null,
      email: user?.email ?? null,
      brokerageName: brokerage?.name ?? null,
      brokeragePhone: brokerage?.phone ?? null,
      brokerageLogoUrl: (await resolveBrandLogo({ brokerageId: agent.brokerage_id, agentUserId: agent.user_id })) ?? (brokerage as { logo_url?: string | null } | null)?.logo_url ?? null,
      // THE WAY BACK TO THE BROKERAGE (wave 159 round QZ, lane WB): the tenant website every brokerage with a slug has
      // (tenantWebsitePath, the one spelling). An archived or deleted brokerage's address does not serve its site, so no link.
      brokerageSiteHref: (() => {
        const b = brokerage as { slug?: string | null; status?: string | null; deleted_at?: string | null } | null
        return b?.slug && !b.deleted_at && b.status !== "archived" ? tenantWebsitePath(b.slug) : null
      })(),
      officeName: liveOffice?.name?.trim() || null,
      officePlace: [liveOffice?.city?.trim(), liveOffice?.state?.trim()].filter(Boolean).join(", ") || null,
      // The website's own rule (siteBrandColor): a #rrggbb value, else the neutral navy — an unchecked stored value was painted as is.
      primaryColor: siteBrandColor(brokerage?.primary_color).color,
      totalSalesLifetime: agent.total_sales_lifetime ?? null,
      // COUNTED FROM THE ROWS (wave 159 round QZ, integrator, from lane UG's note): this read agents.listings_active, which
      // nothing writes (live 2026-12-24: 0 of 5 rows set), so the stat never showed. It is now the exact count of the same
      // active, unarchived rows the "Active Listings" section shows six of — the predicate the site's agent tiles use
      // (app/site/[slug]/page.tsx). A refused read shows no count, never 0.
      listingsActive: listingsError ? null : (activeListingCount ?? null),
    },
    listings: (listings ?? []) as ListingItem[],
    underContract: { homes: contractHomes.map((l) => ({ ...l, label: underContractLabel(facts.byListing[l.id] ?? null) })), count: contractRead.error ? null : (contractRead.count ?? null) },
    sold: { homes: ((soldRead.error ? [] : (soldRead.data ?? [])) as ListingItem[]).map((l) => ({ ...l, label: "Sold" })), count: soldRead.error ? null : (soldRead.count ?? null) },
    reviews: reviewArr as ReviewItem[],
    averageRating,
    chat: {
      brokerageSlug: (brokerage as any)?.slug ?? null,
      widgetEnabled: (brokerage as any)?.widget_enabled !== false,
      assistantName: (agentIdentity as any)?.assistant_name ?? null,
      livePublicId: liveEmbed?.publicId ?? null,
    },
  }
}

function fmtPrice(n: number | null): string {
  if (n == null) return "—"
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n)
}

/** The tab names the agent and their brokerage (wave 159 round QZ, lane SC3 — it carried the platform's default title), through
 *  the one tenant-page shape (lane SC1d — lib/platform/product-brand.ts tenantPageMetadata): absolute, never the platform's. */
export async function generateMetadata({ params }: { params: Promise<{ agentSlug: string }> }) {
  const { agentSlug } = await params
  const data = await loadProfile(agentSlug)
  if (!data) return { ...tenantPageMetadata("Agent not found", null), robots: { index: false, follow: false } }
  return tenantPageMetadata(data.profile.fullName, data.profile.brokerageName, data.profile.bio ? data.profile.bio.slice(0, 160) : null)
}

export default async function AgentPublicProfilePage({
  params,
}: {
  params: Promise<{ agentSlug: string }>
}) {
  const { agentSlug } = await params
  const data = await loadProfile(agentSlug)
  if (!data) notFound()

  const { profile, listings, underContract, sold, reviews, averageRating, chat } = data
  const brand = siteBrandColor(profile.primaryColor).color
  // THE AGENT'S OWN NUMBER, in the one order the brand cascade uses (lib/branding/resolve-brand-context.ts `phone`, lane SH —
  // SH13): agents.phone_office, then agents.phone_mobile, then users.phone (the number the client portal shows). This page read
  // mobile-then-office and dropped users.phone it had selected, so an agent whose only number is their seat's showed no Call
  // action here while the listing page printed that number (wave 159 round QZ, lane TE). A blank is not a number.
  const phoneDisplay = [profile.phoneOffice, profile.phoneMobile, profile.phoneUser].map((p) => (p ?? "").trim()).find((p) => p.length > 0) ?? null
  const initials = tenantInitials(profile.fullName)
  const firstName = profile.fullName.split(" ")[0]
  // The brokerage's mark on a listing with no photo yet (the ONE sanitizer, lib/platform/product-brand.ts tenantMarkFrom).
  if (profile.brokerageName) if (!profile.brokerageLogoUrl) return <LogoHeld />
  if (profile.brokerageName) if (!(await logoFileReadable(profile.brokerageLogoUrl))) return <LogoHeld unreadable />
  const mark: TenantMark | null = tenantMarkFrom(profile.brokerageName ? { displayName: profile.brokerageName, visual: { logoUrl: profile.brokerageLogoUrl, primaryColor: brand } } : null)
  // ONE FILLED ACTION IN THE HEADER (wave 159 round QZ, lane WB): Call, Email and the home-value link were three equal outlines,
  // so the header had no primary. The first way to reach the agent directly is filled in the brokerage's color — Call when a
  // number is on file, else Email; the home-value link stays an outline (lane UG). The form's "Send Message" is the other
  // filled control, at the foot of the form, never in the same view as the header's.
  const primaryContact: "call" | "email" | null = phoneDisplay ? "call" : profile.email ? "email" : null
  const filledStyle = { backgroundColor: brand, color: readableTextOn(brand), borderColor: brand }
  // ONE home card for every band (active, under contract, sold): the cover, the price, the facts and the way to the home's page.
  const homeCard = (l: ListingItem) => {
    // The address once per card (lane TE). With no photo the card is TYPOGRAPHIC (lane UG): a thin band in the
    // brokerage's color with its mark, the street and "Photos coming soon", then the price large, the city and
    // the home's facts — the tall gradient tile it replaced held only the street.
    const photo = listingPhotoUrl(l.primary_photo_url)
    const cityLine = [l.city, l.state].filter(Boolean).join(", ")
    const facts = [photo ? "" : cityLine, l.bedrooms != null ? `${l.bedrooms} bd` : "", l.bathrooms != null ? `${l.bathrooms} ba` : "", l.sqft != null ? `${l.sqft.toLocaleString()} sqft` : ""].filter(Boolean)
    return (
      <Link
        key={l.id}
        href={`/listings/${l.id}`}
        className="group block overflow-hidden rounded-lg border hover:shadow-md transition-shadow text-sm"
        data-home-card=""
      >
        <HomeCover
          photoUrl={photo}
          title={l.address}
          subtitle={cityLine || null}
          brand={mark}
          compact={{ note: "Photos coming soon" }}
          className="aspect-[4/3]"
        />
        <div className="p-3">
          <p className={`${photo ? "" : "text-xl "}font-semibold`} style={{ color: brand }} data-home-card-price="">
            {fmtPrice(l.list_price)}
          </p>
          {photo ? <p className="text-xs text-gray-700 mt-0.5">{l.address}</p> : null}
          {facts.length > 0 ? <p className="text-xs text-gray-600 mt-1" data-home-card-facts="">{facts.join(" · ")}</p> : null}
          {l.label ? <p className="mt-1 text-xs font-semibold text-gray-800" data-home-card-label="">{l.label}</p> : null}
          <p className="mt-2 text-xs font-semibold group-hover:underline" style={{ color: brand }}>See the home →</p>
        </div>
      </Link>
    )
  }
  // WHERE THEY WORK AND WHOM THEY HELP, WHEN NO BIO IS STORED (wave 159 round QZ, lane WB). The bio is agents.bio — the agent
  // writes it (app/actions/user-profile.ts updateMyAgentIdentity) and the About card below prints it. Without one the header
  // said only years, license and two tags. This line is built ONLY from stored facts: the brokerage's name, the agent's own
  // active office (agents.location_id) and the agent's own specializations. It takes the place of the grey brokerage line and
  // the tag row, which it restates; with a bio stored, those two show as before. With none of the three facts, no line.
  const focus = (profile.specializations ?? []).map((s) => s.trim()).filter(Boolean)
  const where = profile.brokerageName
    ? ` with ${profile.officeName ? `${profile.brokerageName}'s ${profile.officeName}${profile.officePlace ? ` in ${profile.officePlace}` : ""}` : profile.brokerageName}`
    : ""
  const aboutLine = profile.bio || (!where && focus.length === 0)
    ? null
    : `${profile.fullName} is a real estate agent${where}${focus.length ? `, focused on ${new Intl.ListFormat("en-US", { style: "long", type: "conjunction" }).format(focus)}` : ""}.`

  return (
    <div className="min-h-screen bg-gray-50">
      {/* THE BROKERAGE BAR (wave 159 round QZ, lane WB): the listing page opens with the brokerage's bar; this page opened on the
          agent, with the brand a small grey line under the name and no way back to the brokerage. The bar names the brokerage
          with its mark and links to its website. */}
      {profile.brokerageName && (
        <header className="sticky top-0 z-40 border-b border-gray-200 bg-white/95 shadow-sm backdrop-blur" style={{ borderTopColor: brand, borderTopWidth: 4 }} data-agent-brokerage-bar="">
          <div className="max-w-5xl mx-auto flex h-14 items-center px-6">
            <BrokerageBrand name={profile.brokerageName} mark={mark} href={profile.brokerageSiteHref} siteAttr="data-agent-brokerage-site" />
          </div>
        </header>
      )}

      {/* Hero */}
      <section className="bg-white border-b" aria-label={profile.fullName} style={profile.brokerageName ? undefined : { borderTopColor: brand, borderTopWidth: 4 }}>
        <div className="max-w-5xl mx-auto px-6 py-8 flex flex-col sm:flex-row gap-6 items-start">
          {profile.photoUrl ? (
            <img
              src={profile.photoUrl}
              alt={profile.fullName}
              className="h-28 w-28 rounded-full object-cover shrink-0"
            />
          ) : (
            <div
              className="h-28 w-28 rounded-full flex items-center justify-center text-white text-3xl font-semibold shrink-0"
              style={{ backgroundColor: brand }}
            >
              {initials}
            </div>
          )}

          <div className="w-full min-w-0 flex-1 sm:w-auto">
            <h1 className="text-3xl font-bold">{profile.fullName}</h1>
            {aboutLine ? (
              <p className="mt-1 max-w-prose text-sm leading-relaxed text-gray-700" data-agent-about-line="">{aboutLine}</p>
            ) : profile.brokerageName ? (
              <p className="text-sm text-gray-600 mt-0.5">{profile.brokerageName}</p>
            ) : null}

            <div className="flex flex-wrap gap-3 mt-3 text-sm text-gray-600">
              {profile.yearsExperience != null && (
                <span className="flex items-center gap-1">
                  <Award className="h-3.5 w-3.5" />
                  {profile.yearsExperience} year{profile.yearsExperience === 1 ? "" : "s"} experience
                </span>
              )}
              {/* The agent's license, ONCE, and named as a license (wave 159 round QZ, lane TE): it read "FL · #SL-000004" beside a
                  map pin here and again as "License: SL-000004 · FL" under the BROKERAGE heading, where it read as the firm's. */}
              {profile.licenseState && (
                <span className="flex items-center gap-1" data-agent-license="">
                  <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  {profile.licenseNumber ? `${profile.licenseState} license #${profile.licenseNumber}` : `Licensed in ${profile.licenseState}`}
                </span>
              )}
              {averageRating > 0 && (
                <span className="flex items-center gap-1">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                  {averageRating.toFixed(1)} · {reviews.length} review{reviews.length === 1 ? "" : "s"}
                </span>
              )}
            </div>

            {!aboutLine && profile.specializations && profile.specializations.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-3">
                {profile.specializations.map((s) => (
                  <Badge key={s} variant="outline" className="text-xs">{s}</Badge>
                ))}
              </div>
            )}

            {/* Each action IS its link (Button asChild): a <button> inside an <a> was a dead control to a keyboard and a screen
                reader — the capture's dead-control scan named "Email" (wave 159 round QZ, lane SE). The address is the one this
                page publishes for the agent (users.email); with none on file there is no Email action.
                TWO BUTTONS, THE REST AS LINKS (wave 159 round QZ, lane YB): four equal buttons wrapped into a ragged stack at
                390, and "Email" and "Send a message" were two near-duplicate ways to write at the same weight. The buttons are
                the first direct contact (filled) and the way to the form; the other contacts and the home-value page are text
                links under them. Every control is 44 px; on a phone the buttons are full width. */}
            <div className="mt-4" data-agent-actions="">
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                {phoneDisplay && (
                  <Button asChild size="sm" variant="default" className="min-h-11 gap-1.5 px-4" style={filledStyle}>
                    <a href={`tel:${phoneDisplay}`} data-agent-primary-action="">
                      <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                      Call {firstName}
                    </a>
                  </Button>
                )}
                {primaryContact === "email" && (
                  <Button asChild size="sm" variant="default" className="min-h-11 gap-1.5 px-4" style={filledStyle}>
                    <a href={`mailto:${profile.email}`} data-agent-email="" data-agent-primary-action="">
                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                      Email {firstName}
                    </a>
                  </Button>
                )}
                {/* THE WAY TO THE FORM (wave 159 round QZ, lane XF): at 390 the form is the page's last block, below every listing,
                    and the header offered no way to it. An OUTLINE link to it (#contact), so the header keeps its one filled action. */}
                <Button asChild size="sm" variant="outline" className="min-h-11 gap-1.5 px-4">
                  <a href="#contact" data-agent-message-link="">
                    <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                    Send {firstName} a message
                  </a>
                </Button>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-6" data-agent-more-actions="">
                {primaryContact === "call" && profile.email && (
                  <a href={`mailto:${profile.email}`} data-agent-email="" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-gray-800 underline underline-offset-4">
                    <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                    Email {firstName}
                  </a>
                )}
                {/* ONE PRIMARY PER VIEW (wave 159 round QZ, lane UG): never filled — the page's main block, the contact form,
                    ends in its own filled "Send Message". */}
                <Link href={`/home-value/${agentSlug}`} data-agent-home-value="" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-gray-800 underline underline-offset-4">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  What&apos;s My Home Worth?
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* THE PAGE, REBALANCED (wave 159 round QZ, lane SE). At 1440 the contact form sat in the narrow right third, where its
          consent text (held verbatim — counsel's copy) wrapped to ~1,900 px while the left two thirds held two small listing
          cards over empty space. The form now has the WIDE column, where the same words take half the height; the listings
          (now with a cover each) and the brokerage card take the right one. On a phone the listings still come first and the
          form last.
          STACKED, NOT SIDE BY SIDE (wave 159 round QZ, lane XF). Two columns left a blank one: at 1440 the listings and the
          brokerage card ended at y≈870 while the form beside them ran to y≈1600, ~730 px of nothing in the right third — and with no
          bio, stats or reviews stored the form was the wide column's ONLY block, so no rebalancing could fill it. The listings and
          the brokerage card are now one band across the page (the listings two across, the brokerage card beside them from lg),
          and the form below it takes the page's whole width, its fields two across from md (./profile-lead-capture-form.tsx).
          ONE COLUMN (wave 159 round QZ, lane YB): beside the listings the brokerage card held two lines and left the rest of its
          column blank at 1440. The listings take the page's width and the brokerage is one row under them.
          Source order is unchanged: the listings first, the form last. */}
      <main className="max-w-5xl mx-auto px-6 py-8 space-y-6" data-agent-page-body="">
        <aside className="space-y-4" aria-label={`${firstName}'s listings and brokerage`} data-agent-listings-band="">
          {/* Active Listings — a listing with no photo yet shows the titled cover, never a blank box */}
          {listings.length > 0 && (
            <Card className="gap-0 py-0" data-agent-home-band="active">
              <CardContent className="p-5">
                <h2 className="text-base font-semibold mb-3 flex items-center gap-2">
                  <HomeIcon className="h-4 w-4" aria-hidden="true" />
                  {/* THE COUNT, in the heading (wave 159 round QZ, lane VD): the query's exact count of the active homes (the
                      list shows six of them); a refused read prints no number. */}
                  {profile.listingsActive != null ? `Active Listings (${profile.listingsActive})` : "Active Listings"}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:[&>*:only-child]:col-span-2">
                  {listings.map(homeCard)}
                </div>
              </CardContent>
            </Card>
          )}

          {/* UNDER CONTRACT and SOLD — the agent's track record (wave 159 round QZ, lane YI — owner ruling 2026-12-26), each in its
              own band, each home under its label (the one rule for a home under contract; "Sold"), and no showing button: a
              card opens the home's page, which offers only questions for these. */}
          {([
            ["Under Contract", underContract, "under_contract"],
            ["Recently Sold", sold, "sold"],
          ] as const).map(([title, band, key]) => band.homes.length > 0 && (
            <Card key={key} className="gap-0 py-0" data-agent-home-band={key}>
              <CardContent className="p-5">
                <h2 className="text-base font-semibold mb-3 flex items-center gap-2">
                  <HomeIcon className="h-4 w-4" aria-hidden="true" />
                  {band.count != null ? `${title} (${band.count})` : title}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:[&>*:only-child]:col-span-2">
                  {band.homes.map(homeCard)}
                </div>
              </CardContent>
            </Card>
          ))}

          <Card className="gap-0 py-0" data-agent-brokerage-card="">
            <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 py-2 text-xs text-gray-600">
              <p className="font-semibold uppercase tracking-wide text-gray-700">Brokerage</p>
              <p>{profile.brokerageName ?? "—"}</p>
              {profile.brokeragePhone && (
                <p>
                  <a href={`tel:${profile.brokeragePhone}`} className="inline-flex min-h-11 items-center gap-1 hover:underline">
                    <Phone className="h-3 w-3" aria-hidden="true" /> {profile.brokeragePhone}
                  </a>
                </p>
              )}
              {/* TOMBSTONE (wave 159 round QZ, lane TE): "License: <agents.license_number> · <state>" stood here, under the
                  BROKERAGE heading — the AGENT's license, printed a second time. Survivor: the header's license line
                  (data-agent-license, above). */}
            </CardContent>
          </Card>
        </aside>

        <div className="space-y-6" data-agent-page-main="">
          {/* About */}
          {profile.bio && (
            <Card className="gap-0 py-0">
              <CardContent className="p-6">
                <h2 className="text-base font-semibold mb-2">About</h2>
                <p className="text-sm text-gray-700 whitespace-pre-line leading-relaxed">{profile.bio}</p>
              </CardContent>
            </Card>
          )}

          {/* Stats. TOMBSTONE (§1, wave 159 round QZ, lane VD): the "Active Listings" tile stood here — on an agent with no
              recorded sales it was a whole card holding one number. Survivor: the count in the listings heading (above). The
              rating is also in the header line, so the card is drawn for lifetime sales. */}
          {profile.totalSalesLifetime != null && (
            <Card className="gap-0 py-0">
              <CardContent className="p-5 flex flex-wrap gap-x-12 gap-y-3">
                <div>
                  <p className="text-2xl font-bold" style={{ color: brand }}>
                    ${(profile.totalSalesLifetime / 1_000_000).toFixed(1)}M
                  </p>
                  <p className="text-xs text-gray-500 mt-0.5">Lifetime Sales</p>
                </div>
                {averageRating > 0 && (
                  <div>
                    <p className="text-2xl font-bold flex items-center gap-1" style={{ color: brand }}>
                      {averageRating.toFixed(1)}
                      <Star className="h-5 w-5 fill-amber-400 text-amber-400" />
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5">Average Rating</p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Reviews */}
          {reviews.length > 0 && (
            <Card className="gap-0 py-0">
              <CardContent className="p-6">
                <h2 className="text-base font-semibold mb-3 flex items-center gap-2">
                  <Star className="h-4 w-4 text-amber-400" />
                  Reviews
                </h2>
                <div className="space-y-4">
                  {reviews.map((r) => (
                    <div key={r.id} className="border-b last:border-0 pb-3 last:pb-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          {Array.from({ length: 5 }).map((_, i) => (
                            <Star
                              key={i}
                              className={`h-3.5 w-3.5 ${i < r.rating ? "fill-amber-400 text-amber-400" : "text-gray-300"}`}
                            />
                          ))}
                          <span className="text-xs text-gray-600 ml-1">
                            {r.reviewer_name ?? "Anonymous"}
                          </span>
                        </div>
                        {r.platform && (
                          <Badge variant="outline" className="text-xs capitalize">{r.platform}</Badge>
                        )}
                      </div>
                      {r.review_text && (
                        <p className="text-sm text-gray-700 mt-1.5 leading-relaxed">{r.review_text}</p>
                      )}
                      {r.source_url && (
                        <a
                          href={r.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-blue-600 hover:underline mt-1 inline-block"
                        >
                          Read on {reviewSourceHost(r.source_url)}
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Get in touch — the one form on this page, the page's whole width (the header's "Send … a message" lands here) */}
          <Card id="contact" className="gap-0 py-0 scroll-mt-20" style={{ borderTopColor: brand, borderTopWidth: 3 }}>
            <CardContent className="p-5 sm:p-6">
              <h2 className="text-lg font-semibold mb-1">Get in touch with {firstName}</h2>
              <p className="text-sm text-gray-600 mb-4">
                Tell {firstName} a little about what you&apos;re looking for, and {firstName} will reply by email or phone.
              </p>
              <ProfileLeadCaptureForm
                agentId={profile.agentId}
                agentUserId={profile.userId}
                brokerageId={profile.brokerageId}
                agentName={profile.fullName}
                brand={brand}
                consentBrandName={profile.brokerageName ?? null}
              />
            </CardContent>
          </Card>
        </div>
      </main>

      {/* THE FOOTER'S GROUND RUNS TO THE PAGE'S END (wave 159 round QZ, lane XF): the launcher's clearance block came after the
          white footer on the page's grey, so every capture ended in a ~96 px grey band holding only the bubble. The footer and
          the launcher share one white ground now; the launcher is still mounted after the footer and still last. */}
      <div className="bg-white" data-agent-page-end="">
        <EqualHousingFooter brokerageName={profile.brokerageName} />

        {/* LIVE AI — the agent's OWN assistant answers here (tier rule:
            agent site/call → agent identity; cascade falls back team →
            brokerage only when the agent hasn't configured one). Mounted LAST: its clearance block is the page's bottom margin,
            so the Equal Housing line scrolls clear of the bubble at 390 (wave 159 round QZ, lane SE). */}
        {chat.brokerageSlug && chat.widgetEnabled && (
          <SiteChatLauncher
            brokerageSlug={chat.brokerageSlug}
            accentColor={brand}
            assistantLabel={chat.assistantName}
            widgetQuery={`agent=${agentSlug}`}
            livePublicId={chat.livePublicId}
          />
        )}
      </div>
    </div>
  )
}
