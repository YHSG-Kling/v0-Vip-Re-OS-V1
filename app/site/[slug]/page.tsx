/**
 * app/site/[slug]/page.tsx — THE TENANT WEBSITE (owner ask: "can tenants
 * build a website on this and not have to host the domain?" — yes: this IS
 * it). Every brokerage with a slug gets a complete, public, SEO/GEO-ready
 * website served on the PLATFORM's origin — zero tenant hosting, zero DNS
 * work, live the moment they sign up. A custom domain can be pointed later
 * without rebuilding anything (the page is origin-agnostic).
 *
 * Assembled 100% from surfaces the OS already runs — the site is a live
 * window into the tenant's real operation, not a static brochure:
 *   · HERO — the brokerage's own brand (name, about, colors, logo, contact)
 *   · FEATURED LISTINGS — active inventory → /listing/[slug] (lead capture)
 *   · OUR AGENTS — the roster → /p/[agentSlug] profiles
 *   · LATEST ARTICLES — the autonomous blog rail → /blog/[slug]
 *   · JOIN US — the recruiting landing → /recruiting/[slug]
 *   · compliance footer (license + EHO + not-a-solicitation)
 *
 * Server-rendered with Organization/RealEstateAgent JSON-LD; indexed by the
 * sitemap + llms.txt so search AND AI search can read the whole storefront.
 */
import { ASSET_PROMISING_MAGNET_TYPES } from "@/lib/lead-magnets/deliverable-asset"
import { notFound, permanentRedirect } from "next/navigation"
import Link from "next/link"
import { createServiceClient } from "@/lib/supabase/service"
import { siteUrl } from "@/lib/platform/site-url"
import { publiclyVisibleListingStatuses } from "@/lib/listings/listing-status-sync"
import { serializeJsonLd } from "@/lib/geo/video-landing"
import { OpenSiteChatButton, SiteChatLauncher } from "@/app/components/public-site/SiteChatLauncher"
import { LandingVideo } from "@/app/components/public-site/LandingVideo"
import { pickSiteHeroVideo } from "@/lib/video/public-video"
import { tenantLandingPagePath, tenantWebsitePath } from "@/lib/kernel/tenant-creation"
import { resolveArchivedSiteSuccessor } from "@/lib/tenant-site/successor"
import { resolveBrandLogo } from "@/lib/branding/resolve-brand-context"
import { publicPageLogoHold } from "@/lib/kernel/marketing/real-estate-compliance-gate"
import { listingPhotoUrl, siteBrandColor, tenantInitials, tenantMarkFrom, tenantPageMetadata } from "@/lib/platform/product-brand"
import { HomeCover } from "@/app/components/portal/HomeCover"
import { formatCalendarDateLong, formatTimeRange12 } from "@/lib/format/dates"

export const dynamic = "force-dynamic"
export const revalidate = 300

interface PageProps { params: Promise<{ slug: string }>; searchParams?: Promise<{ office?: string | string[] }> }

/** The most active-listing rows the roster counts read; a brokerage with more gets no per-agent count rather than a short one. */
const ACTIVE_COUNT_READ_CAP = 2000

/** Columns for the roster grid at md and up (wave 159 round QZ, lane UG): four across, unless that leaves ONE tile alone on the
 *  last row ("6+1" put Darius Kemp on a row of his own at 1280 and 1440) — then three, or five when three would too. Literal
 *  class names, so the stylesheet carries every one. (Not exported: a page file exports only what Next.js reads.) */
function rosterGridColumns(n: number): "md:grid-cols-3" | "md:grid-cols-4" | "md:grid-cols-5" {
  if (n <= 4 || n % 4 !== 1) return "md:grid-cols-4"
  return n % 3 !== 1 ? "md:grid-cols-3" : "md:grid-cols-5"
}

/** THE OFFICE PAGE (wave 159 round QZ, lane QC2 — QZ08; owner: "each branch location too"): `/site/<slug>?office=<office_code>`
 *  is the SAME storefront narrowed to one active office of THIS brokerage — its name in the hero, its agents in the roster
 *  (lib/kernel/tenant-creation.ts buildPresenceBoard prints this address for each office). An unknown or inactive code is a
 *  404, never the whole brokerage under an office's name. One code, one office: office_code is the office's own field. */
function officeCodeFrom(v: string | string[] | undefined): string | null {
  const c = (Array.isArray(v) ? v[0] : v)?.trim() ?? ""
  return c && c.length <= 64 ? c : null
}

async function loadSite(slug: string, officeCode: string | null = null) {
  const svc = createServiceClient()
  const { data: b } = await svc.from("brokerages")
    .select("id, name, slug, logo_url, primary_color, about_text, bio_text, phone, email, website, license_number, license_state, city, state, recruiting_pitch, widget_enabled, status")
    .eq("slug", slug).is("deleted_at", null).maybeSingle()
  if (!b) return null
  // AN ARCHIVED WORKSPACE HAS NO STOREFRONT OF ITS OWN (wave 143G): an independent subscriber adopted by a brokerage is
  // archived (lib/kernel/brokerage-transfer.ts) and its website content moved — the old URL forwards to the adopting
  // brokerage's site (lib/tenant-site/successor.ts); with no completed transfer it is a 404. Never a hollow page whose
  // chat and forms file new leads under a tenant nobody reads.
  if ((b as { status?: string | null }).status === "archived") {
    const successor = await resolveArchivedSiteSuccessor(svc, (b as { id: string }).id)
    return { archived: true as const, successorSlug: successor.ok ? successor.successor.slug : null }
  }
  let office: { id: string; name: string; code: string } | null = null
  if (officeCode) {
    const { data: o, error: oErr } = await svc.from("locations").select("id, name, office_code, status")
      .eq("brokerage_id", (b as { id: string }).id).eq("office_code", officeCode).maybeSingle()
    if (oErr) console.warn("[site] office not read — the office page is not served:", oErr.message)
    if (oErr || !o || ((o as { status?: string | null }).status ?? "active") !== "active") return { officeMissing: true as const }
    office = { id: (o as { id: string }).id, name: (o as { name: string | null }).name || "Our office", code: officeCode }
  }
  const { data: identity } = await svc.from("ai_identity_profiles")
    .select("assistant_name").eq("scope_id", b.id).eq("scope_type", "brokerage").maybeSingle()
  const todayIso = new Date().toISOString().slice(0, 10)
  const [{ data: listings }, { data: agents }, { data: posts }, { data: magnets }, { data: openHouses }, { data: events, error: eventsError }, activeRead, teamsRead] = await Promise.all([
    svc.from("listings")
      .select("id, mls_number, address, city, state, list_price, bedrooms, bathrooms, sqft, primary_photo_url")
      .eq("brokerage_id", b.id).eq("status", "active").is("deleted_at", null)
      .order("updated_at", { ascending: false }).limit(6),
    (office
      ? svc.from("agents").select("id, public_slug, photo_url, user_id, users(first_name, last_name)").eq("brokerage_id", b.id).eq("location_id", office.id)
      : svc.from("agents").select("id, public_slug, photo_url, user_id, users(first_name, last_name)").eq("brokerage_id", b.id))
      .not("public_slug", "is", null).limit(12),
    svc.from("blog_posts")
      .select("slug, title, excerpt, published_at")
      .eq("brokerage_id", b.id).eq("publish_status", "published").not("slug", "is", null)
      .order("published_at", { ascending: false }).limit(3),
    // CONVERSION BLOCKS (owner rule): published lead magnets + upcoming open houses.
    svc.from("lead_capture_forms")
      .select("slug, name, magnet_type")
      .eq("brokerage_id", (b as any).id).eq("is_active", true)
      .order("submission_count", { ascending: false }).limit(50),
    // C12 (wave 147, lane 147F — ruling 8): the UPCOMING OPEN HOUSES block had no status and no archive filter, so a
    // withdrawn or ARCHIVED listing with a future open-house date was advertised on the public site. Now the shared public
    // predicate + the archive filter, like every public reader.
    svc.from("listings")
      .select("id, address, city, list_price, open_house_event_date, primary_photo_url")
      .eq("brokerage_id", (b as any).id)
      .in("status", publiclyVisibleListingStatuses())
      .is("deleted_at", null)
      .gte("open_house_event_date", todayIso)
      .order("open_house_event_date", { ascending: true }).limit(6),
    // C32 (wave 149Z — lane 149F Outside-lane 2): the tenant's own UPCOMING EVENTS (seminars, webinars, workshops) whose
    // registration page lives inside this website (app/site/[slug]/events/[eventId] proves the tenant again). Published,
    // registration-taking, not cancelled, dated today or later — this site's brokerage only.
    svc.from("open_house_events")
      .select("id, title, event_type, event_date, start_time, property_address")
      .eq("brokerage_id", (b as any).id)
      .eq("is_published", true).eq("registration_required", true).is("cancelled_at", null)
      .gte("event_date", todayIso)
      .order("event_date", { ascending: true }).limit(6),
    // THE ROSTER'S PUBLIC FACTS (wave 159 round QZ, lane UG): each agent tile was a circle of initials and a name. Its count is
    // the agent's ACTIVE homes under the SAME predicate as "Featured listings" above and the agent's own page's "Active
    // Listings" (app/p/[agentSlug]/page.tsx loadProfile: status active, not archived) — counted from the rows, never from
    // agents.listings_active, which nothing in the repository writes. This brokerage's rows only.
    svc.from("listings").select("agent_id", { count: "exact" })
      .eq("brokerage_id", b.id).eq("status", "active").is("deleted_at", null).limit(ACTIVE_COUNT_READ_CAP),
    // The role: a team lead is anchored on teams.team_lead_id (a users id — agents.user_id crosses to it); this brokerage's
    // live teams only. Everyone else on the roster is an agent.
    svc.from("teams").select("team_lead_id").eq("brokerage_id", b.id).is("deleted_at", null),
  ])
  if (eventsError) console.warn("[site] upcoming events not read — the block is hidden:", eventsError.message)
  // A count that could not be read (or was cut short by the cap) is no count: the tile then says nothing about listings,
  // never "No active listings" (fail closed — "nobody checked" must not read as "checked: none").
  if (activeRead.error) console.warn("[site] active-listing counts not read — the agent tiles omit them:", activeRead.error.message)
  if (teamsRead.error) console.warn("[site] teams not read — every agent tile says Agent:", teamsRead.error.message)
  const activeRows = (activeRead.error ? null : (activeRead.data ?? [])) as Array<{ agent_id: string | null }> | null
  const activeTotal = activeRows === null ? null : (activeRead.count ?? activeRows.length)
  const activeByAgent: Record<string, number> | null = activeRows === null || activeRows.length < (activeTotal ?? 0) ? null : {}
  if (activeByAgent) for (const r of activeRows ?? []) if (r.agent_id) activeByAgent[r.agent_id] = (activeByAgent[r.agent_id] ?? 0) + 1
  const teamLeadUserIds = (teamsRead.error ? [] : (teamsRead.data ?? [])).map((t) => (t as { team_lead_id: string | null }).team_lead_id).filter((v): v is string => !!v)
  const magnetRows = (magnets ?? []) as any[]
  // "Free guides" lists guide / report downloads only (wave 159 round QZ, lane SC3b): every active capture form was
  // listed, the contact form among them. The types are the asset-promising ones (lib/lead-magnets/deliverable-asset.ts)
  // less the valuation, which has its own block above the list. A generic_form is a contact form, not a guide.
  const guideTypes: readonly string[] = ASSET_PROMISING_MAGNET_TYPES.filter((t) => t !== "home_valuation")
  const guides = magnetRows.filter((m) => guideTypes.includes(m.magnet_type)).slice(0, 4)
  // The site's CONTACT form (wave 159 round QZ, lane SE): an active generic_form is the tenant's own "tell us what you need"
  // door — the empty storefront's next step opens it before anything else.
  const contactForm = magnetRows.find((m) => m.magnet_type === "generic_form") ?? null
  const valuationMagnet = magnetRows.find((m) => String(m.magnet_type ?? "").toLowerCase().includes("valuation") || String(m.magnet_type ?? "").toLowerCase().includes("home_value")) ?? null
  // D-ID Express v4 live agent AS AN OPTION on the public website (owner
  // ruling, wave 58) — resolves an active, tenant-configured embed rather
  // than fabricating one; null falls back to text-only unchanged.
  const { resolveSiteLiveAgentEmbed } = await import("@/lib/embed/resolve-site-embed")
  const liveEmbed = await resolveSiteLiveAgentEmbed(svc, { brokerageId: b.id }).catch(() => null)
  // THE SITE'S VIDEO (wave 142, lane 142F; owner: "a landing page should include some type of
  // video"): the newest PUBLISHED public-marketing reel (lib/video/public-video.ts — the /v/[slug]
  // rail's own published rows, re-classified so a client video never reaches the storefront).
  // Null = no slot rendered: a tenant with no approved public reel gets no empty box.
  const heroVideo = await pickSiteHeroVideo(svc, b.id).catch(() => null)
  return { b, office, assistantName: (identity as any)?.assistant_name ?? null, listings: listings ?? [], agents: agents ?? [], activeTotal, activeByAgent, teamLeadUserIds, posts: posts ?? [], guides, contactForm, openHouses: openHouses ?? [], events: (eventsError ? [] : events ?? []) as Array<{ id: string; title: string | null; event_type: string | null; event_date: string | null; start_time: string | null; property_address: string | null }>, valuationMagnet, livePublicId: liveEmbed?.publicId ?? null, heroVideo }
}

export async function generateMetadata({ params, searchParams }: PageProps) {
  const { slug } = await params
  const data = await loadSite(slug, officeCodeFrom((await searchParams)?.office))
  // The tenant's own tab (wave 159 round QZ, lane SC1d — lib/platform/product-brand.ts tenantPageMetadata): never the platform's.
  if (!data || "archived" in data || "officeMissing" in data) return { ...tenantPageMetadata(null, null), robots: { index: false, follow: false } }
  const desc = (data.b.about_text ?? data.b.bio_text ?? `${data.b.name} — real estate.`).slice(0, 160)
  return {
    ...tenantPageMetadata(data.office?.name ?? null, data.b.name, desc),
    openGraph: { title: data.b.name, description: desc, type: "website" },
  }
}

const money = (n: number | null) => (n ? `$${Number(n).toLocaleString("en-US")}` : "")

export default async function TenantSitePage({ params, searchParams }: PageProps) {
  const { slug } = await params
  const data = await loadSite(slug, officeCodeFrom((await searchParams)?.office))
  if (!data) notFound()
  if ("archived" in data) {
    if (data.successorSlug) permanentRedirect(tenantWebsitePath(data.successorSlug))
    notFound()
  }
  if ("officeMissing" in data) notFound()
  const { b, office, assistantName, listings, agents, activeTotal, activeByAgent, teamLeadUserIds, posts, guides, contactForm, openHouses, events, valuationMagnet, livePublicId, heroVideo } = data as any
  const teamLeads = new Set<string>(teamLeadUserIds ?? [])
  const primary = siteBrandColor(b.primary_color).color
  // The tenant's mark on a listing with no photo (the ONE sanitizer, lib/platform/product-brand.ts tenantMarkFrom).
  const logoUrl = (await resolveBrandLogo({ brokerageId: b.id })) ?? b.logo_url
  // OI-W160-13: the website is not published without the brokerage's logo (the same hold as a landing page).
  const noLogo = await publicPageLogoHold(b.id, "landing_page")
  if (noLogo) {
    console.warn(`[site] ${slug}: ${noLogo}`)
    return <main className="mx-auto max-w-md px-6 py-24 text-center"><h1 className="text-lg font-semibold">This page is on hold</h1><p className="mt-2 text-sm">If this is your page: add your logo under Settings, Branding.</p></main>
  }
  const mark = tenantMarkFrom({ displayName: b.name, visual: { logoUrl, primaryColor: primary } })
  const chatOn = b.widget_enabled !== false
  const place = [b.city, b.state].filter(Boolean).join(", ")
  const about = (b.about_text ?? b.bio_text ?? "").trim()
  const base = siteUrl()
  const pageUrl = `${base}/site/${b.slug}`

  const orgJsonLd = {
    "@context": "https://schema.org",
    "@type": "RealEstateAgent",
    name: b.name,
    url: pageUrl,
    ...(logoUrl ? { logo: logoUrl } : {}),
    ...(b.phone ? { telephone: b.phone } : {}),
    ...(b.email ? { email: b.email } : {}),
    ...(b.city || b.state ? { address: { "@type": "PostalAddress", ...(b.city ? { addressLocality: b.city } : {}), ...(b.state ? { addressRegion: b.state } : {}), addressCountry: "US" } } : {}),
  }

  return (
    <div className="min-h-screen bg-background">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(orgJsonLd) }} />

      {/* HERO — the tenant's brand, full bleed */}
      <header style={{ backgroundColor: primary }} className="text-white">
        <div className="container mx-auto px-6 py-20">
          {logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt={b.name} className="h-14 mb-8 object-contain" />
          )}
          <h1 className="text-4xl md:text-6xl font-black tracking-tight text-balance">{b.name}</h1>
          {office && <p className="mt-3 text-xl md:text-2xl font-semibold text-white/90">{office.name}</p>}
          {/* The tenant's own words when it wrote some; else one honest line from the place it entered — never an invented
              tagline (wave 159 round QZ, lane SE: the hero was a name, a phone and an email with nothing to do). */}
          {about ? (
            <p className="mt-6 max-w-2xl text-lg text-white/85 leading-relaxed">{about.slice(0, 300)}</p>
          ) : place ? (
            <p className="mt-6 max-w-2xl text-lg text-white/85 leading-relaxed" data-site-place-line="">Buying, selling or just starting to look in {place}? Start here.</p>
          ) : null}
          <div className="mt-8 flex flex-wrap gap-3 text-sm font-semibold">
            {listings.length > 0 && (
              <a href="#listings" className="rounded-full bg-white px-5 py-2.5 hover:opacity-90" style={{ color: primary }} data-site-primary-action="">
                Browse homes
              </a>
            )}
            {/* The site's assistant, asked in words (wave 159 round QZ, lane TE): the floating launcher is a round icon now — its
                "Ask us anything" pill sat over listing text on the first screen at 390, 768 and 1280 — so the invitation lives
                here, in flow, and opens that same launcher. */}
            {chatOn && (
              <OpenSiteChatButton className="rounded-full bg-white/15 px-5 py-2.5 hover:bg-white/25">
                Ask {assistantName ?? "us"} a question
              </OpenSiteChatButton>
            )}
            {b.phone && <a href={`tel:${b.phone}`} className="rounded-full bg-white/15 px-5 py-2.5 hover:bg-white/25">{b.phone}</a>}
            {b.email && <a href={`mailto:${b.email}`} className="rounded-full bg-white/15 px-5 py-2.5 hover:bg-white/25">{b.email}</a>}
            {b.recruiting_pitch && (
              <Link href={`/recruiting/${b.slug}`} className="rounded-full bg-white px-5 py-2.5 hover:opacity-90" style={{ color: primary }}>
                Agents: join our team →
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* VIDEO — the brokerage's newest approved public reel (wave 142, lane 142F). Rendered only
          when one exists; the player falls back to its poster / a link that still plays: the
          YouTube copy when the reel is on the channel (the write-back's reader), else the reel's
          own page. */}
      {heroVideo && (
        <section className="container mx-auto px-6 py-12" aria-label="Featured video">
          <div className="mx-auto max-w-3xl">
            <LandingVideo
              src={heroVideo.videoUrl}
              poster={heroVideo.thumbnailUrl}
              title={heroVideo.title}
              fallbackHref={heroVideo.youtubeUrl ?? `/v/${heroVideo.slug}`}
              className="w-full aspect-video rounded-xl border bg-black shadow-sm"
            />
            <p className="mt-3 text-sm text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1">
              <Link href={`/v/${heroVideo.slug}`} className="hover:underline" style={{ color: primary }}>{heroVideo.title} →</Link>
              {heroVideo.youtubeUrl && (
                <a href={heroVideo.youtubeUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">Watch on YouTube</a>
              )}
            </p>
          </div>
        </section>
      )}

      {/* FEATURED LISTINGS — live inventory, each a lead-capture page. A listing with no photo yet is a TYPOGRAPHIC card (wave
          159 round QZ, lane UG): a thin band in the tenant's color carrying its mark, the street and "Photos coming soon", then
          the price large, the city and the home's facts, and the way in. The tall gradient tile it replaced held only the
          street — three of them were the whole homepage (score-S5 public-site, substance 3). */}
      {listings.length > 0 ? (
        <section id="listings" className="container mx-auto scroll-mt-6 px-6 py-16">
          <h2 className="text-2xl font-bold mb-8">Featured listings</h2>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {listings.map((l: any) => {
              // The address once per card (wave 159 round QZ, lane TE): with no photo the band prints the street, so the body
              // carries the price, the city and the home's facts; under a PHOTO the body names the home.
              const photo = listingPhotoUrl(l.primary_photo_url)
              const cityLine = [l.city, l.state].filter(Boolean).join(", ")
              const facts = [cityLine, l.bedrooms ? `${l.bedrooms} bd` : "", l.bathrooms ? `${l.bathrooms} ba` : "", l.sqft ? `${Number(l.sqft).toLocaleString()} sqft` : ""].filter(Boolean)
              return (
                <Link key={l.id} href={`/listings/${l.id}`} className="group flex flex-col rounded-xl border overflow-hidden hover:shadow-lg transition-shadow" data-home-card="">
                  <HomeCover
                    photoUrl={photo}
                    title={l.address ?? "Home for sale"}
                    subtitle={cityLine || null}
                    brand={mark}
                    compact={{ note: "Photos coming soon" }}
                    className="aspect-[4/3]"
                  />
                  <div className="flex flex-1 flex-col p-4">
                    <div className={`${photo ? "text-lg" : "text-2xl"} font-bold`} style={{ color: primary }} data-home-card-price="">{money(l.list_price)}</div>
                    {photo && l.address ? <div className="font-medium">{l.address}</div> : null}
                    {facts.length > 0 ? <div className="mt-1 text-sm text-muted-foreground" data-home-card-facts="">{facts.join(" · ")}</div> : null}
                    <div className="mt-auto pt-3 text-sm font-semibold group-hover:underline" style={{ color: primary }}>See the home →</div>
                  </div>
                </Link>
              )
            })}
          </div>
          {/* WHAT THE GRID HOLDS (lane UG): the section showed up to six homes and never said whether that was all of them. There
              is no all-homes page for a brokerage to link to, so the line says the count, from the same active-listing read the
              roster counts; with more than are shown it offers the site's assistant for the rest. Unknown count: no line. */}
          {activeTotal != null && activeTotal > 0 && (
            <p className="mt-6 text-sm text-muted-foreground" data-site-listing-total="">
              {activeTotal <= listings.length
                ? `${activeTotal === 1 ? "That's our one home" : `These are all ${activeTotal} of our homes`} for sale right now.`
                : `Showing ${listings.length} of our ${activeTotal} homes for sale.`}
              {activeTotal > listings.length && chatOn ? (
                <>
                  {" "}
                  <OpenSiteChatButton className="font-semibold text-foreground underline underline-offset-2">Ask about the others</OpenSiteChatButton>
                </>
              ) : null}
            </p>
          )}
        </section>
      ) : (
        /* NOTHING LISTED (wave 159 round QZ, lane SE): the page was a name and a legal footer. It says so, and gives the next
           step this tenant actually has — its contact form, else its assistant — plus any phone and email on file. */
        <section className="container mx-auto px-6 py-16" aria-labelledby="site-empty-title" data-site-empty="">
          <div className="mx-auto max-w-2xl rounded-2xl border bg-muted/30 px-6 py-10 text-center">
            <h2 id="site-empty-title" className="text-2xl font-bold">No homes listed right now</h2>
            <p className="mt-3 text-muted-foreground leading-relaxed">
              New listings appear here as soon as they go live. In the meantime, tell us what you&apos;re looking for and we&apos;ll get back to you.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3 text-sm font-semibold">
              {contactForm ? (
                <a href={tenantLandingPagePath(b.slug, contactForm.slug)} className="rounded-full px-5 py-2.5 text-white hover:opacity-90" style={{ backgroundColor: primary }}>
                  Tell us what you&apos;re looking for
                </a>
              ) : chatOn ? (
                <OpenSiteChatButton className="rounded-full px-5 py-2.5 text-white hover:opacity-90" accentColor={primary}>
                  Tell us what you&apos;re looking for
                </OpenSiteChatButton>
              ) : null}
              {b.phone && <a href={`tel:${b.phone}`} className="rounded-full border px-5 py-2.5 hover:bg-muted">Call {b.phone}</a>}
              {b.email && <a href={`mailto:${b.email}`} className="rounded-full border px-5 py-2.5 hover:bg-muted">Email {b.email}</a>}
            </div>
          </div>
        </section>
      )}

      {/* OPEN HOUSES (owner rule) — real upcoming dates from the live inventory */}
      {openHouses.length > 0 && (
        <section className="container mx-auto px-6 py-16">
          <h2 className="text-2xl font-bold mb-8">Upcoming open houses</h2>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {openHouses.map((o: any) => (
              <a key={o.id} href={`/listings/${o.id}`} className="rounded-lg border p-5 hover:bg-muted/40">
                <p className="text-sm font-semibold">{o.address}{o.city ? `, ${o.city}` : ""}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {o.open_house_event_date ? formatCalendarDateLong(String(o.open_house_event_date)) : ""}
                  {o.list_price ? ` · $${Number(o.list_price).toLocaleString("en-US")}` : ""}
                </p>
                <p className="mt-2 text-xs font-medium text-primary">See the home →</p>
              </a>
            ))}
          </div>
        </section>
      )}

      {/* UPCOMING EVENTS (C32) — the tenant's own registration pages, inside this website */}
      {events.length > 0 && (
        <section className="container mx-auto px-6 py-16" aria-label="Upcoming events">
          <h2 className="text-2xl font-bold mb-8">Upcoming events</h2>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {events.map((e: { id: string; title: string | null; event_type: string | null; event_date: string | null; start_time: string | null; property_address: string | null }) => (
              <Link key={e.id} href={`${tenantWebsitePath(b.slug)}/events/${e.id}`} className="rounded-lg border p-5 hover:bg-muted/40">
                <p className="text-sm font-semibold">{e.title ?? (e.event_type ?? "Event").replace(/_/g, " ")}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {e.event_date ? formatCalendarDateLong(e.event_date) : ""}
                  {e.start_time ? ` · ${formatTimeRange12(e.start_time, null)}` : ""}
                  {e.property_address ? ` · ${e.property_address}` : ""}
                </p>
                <p className="mt-2 text-xs font-medium text-primary">Register →</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* HOME EVALUATION + FREE GUIDES (owner rule) — the site's lead engines */}
      {(valuationMagnet || guides.length > 0) && (
        <section className="bg-muted/40">
          <div className="container mx-auto px-6 py-16">
            <div className="grid gap-10 lg:grid-cols-2">
              {/* Only with a valuation form to open (wave 159 round QZ, lane SC3): the button fell back to whatever form
                  was first (or to "#contact", which this page does not have), so "Get my home evaluation" opened another form. */}
              {valuationMagnet && (
              <div>
                <h2 className="text-2xl font-bold">What's your home worth?</h2>
                <p className="mt-2 text-muted-foreground">A real answer for your exact address — not a generic estimate.</p>
                <a
                  href={tenantLandingPagePath(b.slug, valuationMagnet.slug)}
                  className="mt-4 inline-flex rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground"
                >
                  Get my home evaluation
                </a>
              </div>
              )}
              {guides.length > 0 && (
                <div>
                  <h2 className="text-lg font-semibold">Free guides</h2>
                  <ul className="mt-3 space-y-2">
                    {guides.map((m: any) => (
                      <li key={m.slug}>
                        <a href={tenantLandingPagePath(b.slug, m.slug)} className="text-sm text-primary hover:underline">{m.name} →</a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* AGENTS — the roster, each a CARD with the agent's public facts (wave 159 round QZ, lane UG): the role, how many
          homes they have for sale now, and the way to their profile. They were seven circles of initials and a name. Only
          what the agent's own public page shows: no contact detail, no figure but the count of their public listings. One
          column of rows on a phone; at md and up a grid whose last row is never one tile alone. */}
      {agents.length > 0 && (
        <section className="bg-muted/40">
          <div className="container mx-auto px-6 py-16">
            <h2 className="text-2xl font-bold mb-8">{office ? `Our agents at ${office.name}` : "Our agents"}</h2>
            <div className={`grid gap-4 grid-cols-1 ${rosterGridColumns(agents.length)}`} data-site-roster="">
              {agents.map((a: any) => {
                const u = Array.isArray(a.users) ? a.users[0] : a.users
                const name = [u?.first_name, u?.last_name].filter(Boolean).join(" ") || "Agent"
                const role = a.user_id && teamLeads.has(a.user_id) ? "Team Lead" : "Agent"
                const active: number | null = activeByAgent ? (a.id ? activeByAgent[a.id] ?? 0 : null) : null
                return (
                  <Link key={a.public_slug} href={`/p/${a.public_slug}`} className="group flex items-center gap-4 rounded-xl border bg-background p-4 text-left hover:shadow-md transition-shadow md:flex-col md:text-center" data-agent-tile="">
                    {a.photo_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.photo_url} alt={name} className="w-14 h-14 shrink-0 rounded-full object-cover border-2" style={{ borderColor: primary }} />
                    ) : (
                      <div className="w-14 h-14 shrink-0 rounded-full flex items-center justify-center text-lg font-bold text-white" style={{ backgroundColor: primary }} aria-hidden="true" data-agent-initials="">
                        {tenantInitials(name) || name[0]}
                      </div>
                    )}
                    <div className="min-w-0 flex-1 md:flex md:w-full md:flex-col md:items-center">
                      <div className="font-semibold leading-snug break-words">{name}</div>
                      <div className="text-sm text-muted-foreground" data-agent-role="">{role}</div>
                      {active !== null && (
                        <div className="text-sm text-muted-foreground" data-agent-active-listings={active}>
                          {active > 0 ? `${active} active listing${active === 1 ? "" : "s"}` : "No active listings"}
                        </div>
                      )}
                      <div className="mt-2 text-sm font-semibold group-hover:underline" style={{ color: primary }}>View profile →</div>
                    </div>
                  </Link>
                )
              })}
            </div>
          </div>
        </section>
      )}

      {/* ARTICLES — the autonomous blog rail */}
      {posts.length > 0 && (
        <section className="container mx-auto px-6 py-16">
          <h2 className="text-2xl font-bold mb-8">Latest from us</h2>
          <div className="grid gap-6 md:grid-cols-3">
            {posts.map((p: any) => (
              <Link key={p.slug} href={`/blog/${p.slug}`} className="rounded-xl border p-6 hover:shadow-lg transition-shadow">
                <div className="font-semibold text-balance">{p.title}</div>
                {p.excerpt && <p className="mt-2 text-sm text-muted-foreground line-clamp-3">{p.excerpt}</p>}
                <div className="mt-4 text-sm font-semibold" style={{ color: primary }}>Read →</div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* COMPLIANCE FOOTER */}
      <footer className="border-t">
        <div className="container mx-auto px-6 py-10 text-sm text-muted-foreground space-y-1">
          <div className="font-medium text-foreground">{b.name}</div>
          <div>
            {b.license_number ? `License #${b.license_number}${b.license_state ? ` (${b.license_state})` : ""} · ` : ""}
            Equal Housing Opportunity
          </div>
          <div>If your home is currently listed with another broker, this is not a solicitation. Information deemed reliable but not guaranteed.</div>
          {/* Orphan-route sweep: the CCPA/GDPR data-subject-request form was
              unreachable — this public footer is its required surface. */}
          <div>
            <Link href="/privacy/request" className="underline underline-offset-2 hover:text-foreground">
              Privacy request (CCPA / GDPR)
            </Link>
          </div>
          {/* The platform software's DISPLAYED rights notice (wave 144 — owner ruling 18; lane 144H Outside-lane 5). */}
          <div>
            <Link href="/legal" className="underline underline-offset-2 hover:text-foreground">
              Site software: copyright and licensing notice
            </Link>
          </div>
        </div>
      </footer>

      {/* LIVE AI — the site ANSWERS questions (the tenant's own assistant,
          same inventory-aware gated chat that answers their phone). Mounted LAST: its clearance block is the page's bottom
          margin, so the footer's links scroll clear of the bubble (wave 159 round QZ, lane SE). */}
      {chatOn && (
        <SiteChatLauncher brokerageSlug={b.slug} accentColor={primary} assistantLabel={assistantName} livePublicId={livePublicId} />
      )}
    </div>
  )
}
