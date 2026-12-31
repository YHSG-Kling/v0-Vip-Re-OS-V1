import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import PersonaPropertiesDashboard from "@/app/components/portal/PersonaPropertiesDashboard"
import { getPersonaConfig } from "@/lib/portal/persona-config"
import { resolvePortalLayouts, portalShowsLayout, portalListingsInEscrow } from "@/lib/kernel/portal"
import { savedHomeMarketState } from "@/lib/portal/saved-homes"
import { getRecommendedProperties } from "@/app/actions/ai-client-portal"
import { getBuyerPortalMatches } from "@/app/actions/buyer-portal-matches"
import { CompareHomesCard } from "./CompareHomesCard"
import { buildPortalShowingFeed } from "@/lib/portal/portal-showing-feed"
import { buyerCriteria } from "@/app/components/features/portal/portal-facts"
import { resolveContactOwnerAgent } from "@/lib/identity/resolve-contact-owner"
import { resolveBrandContext } from "@/lib/branding/resolve-brand-context"
import { tenantMarkFrom } from "@/lib/platform/product-brand"
import Link from "next/link"
import { Badge } from "@/app/components/ui/badge"
import { Button } from "@/app/components/ui/button"
import { Sparkles, Clock } from "lucide-react"
import type { BuyerPortalMatch } from "@/app/actions/buyer-portal-matches"
import { HomeCover, type TenantMark } from "@/app/components/portal/HomeCover"
import { homeFitForBuyer, type BuyerCriteria } from "@/app/components/features/portal/portal-facts"

// TOMBSTONE: app/portal/[contactId]/components/TopMatchesPanel.tsx merged here (its one importer); this file is the survivor.
/**
 * TopMatchesPanel — renders the buyer's cached AI property matches on the
 * portal Properties page.
 *
 * Data source: getBuyerPortalMatches() (app/actions/buyer-portal-matches.ts),
 * which reads the property_matches upserts written by generatePropertyMatches()
 * and joins them — via the unified resolvePropertyFacts resolver — against BOTH
 * our own brokerage listings AND cached external/MLS snapshots. Each row carries
 * a match score, the AI's match reasons, address/price/beds/baths, and (for our
 * listings) days-on-market.
 *
 * This panel is the rendered surface that makes that action live: before it, the
 * action was imported by nothing. Presentational only — it takes already-resolved
 * matches as a prop. Hides itself when there are no matches.
 *
 * Wave 159 round QZ (lane FQ3): each match is judged against the buyer's OWN budget and areas (portal-facts.ts
 * homeFitForBuyer over the page's one buyerCriteria) — outside them the "% match" is withheld and the card says why — and a
 * match with no photo gets the titled cover (HomeCover), not a grey box with a house glyph.
 */

interface TopMatchesPanelProps {
  contactId: string
  matches: BuyerPortalMatch[]
  criteria?: BuyerCriteria | null
  brand?: TenantMark | null
}

function TopMatchesPanel({ contactId, matches, criteria = null, brand = null }: TopMatchesPanelProps) {
  if (!matches || matches.length === 0) return null

  return (
    <section className="mb-2">
      <div className="flex items-center gap-2 mb-4">
        <Sparkles className="h-5 w-5 text-primary" />
        <h2 className="text-base font-semibold">Your Top Matches</h2>
        <Badge className="bg-primary/10 text-primary text-xs border-0">AI Matched</Badge>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {matches.map((m) => {
          const scorePct = Math.round((m.match_score ?? 0) <= 1 ? (m.match_score ?? 0) * 100 : (m.match_score ?? 0))
          const fit = homeFitForBuyer({ price: m.list_price, city: m.city, score: scorePct }, criteria)
          const reasons = [...new Set([...fit.reasons, ...m.match_reasons.filter((r) => !/price|budget|afford/i.test(r))])].slice(0, 2)
          return (
            <div
              key={m.id}
              className="rounded-xl border border-border overflow-hidden hover:shadow-md transition-shadow bg-card"
            >
              <HomeCover photoUrl={m.primary_photo_url} title={m.address ?? "Matched home"} subtitle={m.city} brand={brand} className="aspect-[4/3]">
                <div className="absolute top-2 left-2 right-20 flex flex-wrap gap-1.5">
                  {fit.score != null ? (
                    <Badge className="bg-primary text-primary-foreground text-xs">{fit.score}% match</Badge>
                  ) : (
                    fit.notes.map((note) => (
                      <span key={note} className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900 shadow-sm" data-fit-note="">{note}</span>
                    ))
                  )}
                </div>
                {m.status && (
                  <div className="absolute top-2 right-2">
                    <Badge variant="secondary" className="text-xs capitalize">
                      {m.status.replace(/_/g, " ")}
                    </Badge>
                  </div>
                )}
              </HomeCover>
              <div className="p-4">
                <p className="font-semibold truncate">{m.address ?? "Property"}</p>
                {(m.city || m.state) && (
                  <p className="text-xs text-muted-foreground truncate">
                    {[m.city, m.state].filter(Boolean).join(", ")}
                  </p>
                )}
                {m.list_price != null && (
                  <p className="text-xl font-bold text-primary mt-1">
                    ${m.list_price.toLocaleString()}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  {m.bedrooms != null ? `${m.bedrooms} bd` : "—"} &middot;{" "}
                  {m.bathrooms != null ? `${m.bathrooms} ba` : "—"}
                  {m.sqft != null ? ` · ${m.sqft.toLocaleString()} sqft` : ""}
                </p>
                {m.days_on_market != null && (
                  <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {m.days_on_market} {m.days_on_market === 1 ? "day" : "days"} on market
                  </p>
                )}
                {reasons.map((reason) => (
                  <p key={reason} className="text-xs text-primary mt-2 font-medium border-l-2 border-primary/40 pl-2">
                    {reason}
                  </p>
                ))}
                {m.attribution && (
                  <p className="text-[11px] text-muted-foreground mt-1">{m.attribution}</p>
                )}
                <div className="flex gap-2 mt-3">
                  <Button size="sm" className="flex-1 text-xs" asChild>
                    <Link href={`/portal/${contactId}/properties/${m.property_id}`}>View</Link>
                  </Button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}


export default async function PropertiesPage({ params }: { params: Promise<{ contactId: string }> }) {
  const { contactId } = await params
  const supabase = await createClient()
  const { data: contact } = await supabase.from("contacts").select("*").eq("id", contactId).single()

  if (!contact) {
    redirect("/")
  }
  const persona = contact.contact_persona || contact.persona || "first_time_buyer"
  const personaConfig = getPersonaConfig(persona)

  // Fetch saved properties — with the listing's own live state for a saved TENANT listing (the `listings` embed, as the search
  // page reads it: app/portal/[contactId]/search/page.tsx), so each card can say what the board says (lane XB, below).
  const { data: savedProperties } = await supabase
    .from("saved_properties")
    .select("*, listings(status, deleted_at)")
    .eq("contact_id", contactId)
    .order("saved_at", { ascending: false })

  // Fetch showing requests. THE REQUEST IS ONLY HALF THE ROW: the dashboard
  // renders confirmed_date / buyer_name / buyer_feedback / buyer_concerns /
  // buyer_interest_level, and `showing_requests` has none of the five — they live
  // on `showings`, joined by converted_showing_id. Both halves are merged into the
  // ONE portal shape by lib/portal/portal-showing-feed.ts:169.
  const { data: showingRequests } = await supabase
    .from("showing_requests")
    .select("id, listing_id, contact_id, property_address, requested_date, requested_start_time, status, converted_showing_id, buyer_agent_name")
    .eq("contact_id", contactId)
    .order("created_at", { ascending: false })

  // Fetch offers — THE BUYER'S OWN COLUMNS ONLY. WAVE 159 round Z (lane ZP, measured on the running app): this read was
  // `select("*")`, and the whole row went to the browser in the page payload — the offer row also carries the SELLER's side
  // (seller_net_estimate, seller_presentation_note, the seller's response documents), so the seller's figures reached the
  // buyer's browser on every load. Rendered nowhere, but sent. The projection now names only what a buyer may see.
  const { data: offers } = await supabase
    .from("offers")
    .select("id, listing_id, property_address, offer_price, offer_type, status, submitted_at, response_deadline, closing_date, created_at")
    .eq("contact_id", contactId)
    .order("created_at", { ascending: false })

  // Fetch property alerts
  const { data: propertyAlerts } = await supabase
    .from("property_alerts")
    .select("id, alert_name, frequency, is_active, created_at, min_price, max_price, bedrooms_min, bathrooms_min, cities")
    .eq("contact_id", contactId)
    .order("created_at", { ascending: false })

  // Saved + dismissed listings — `saved_properties` is the canonical table
  // (NOT `property_interests`, which holds search criteria, not properties).
  const { data: propertyInterests } = await supabase
    .from("saved_properties")
    .select("id, listing_id, property_address, list_price, bedrooms, bathrooms, primary_photo_url, dismissed, dismissed_reason, notes, saved_at")
    .eq("contact_id", contactId)
    .order("saved_at", { ascending: false })

  // Fetch coming soon listings from the brokerage — these are agent-managed listings
  // not yet on the MLS, surfaced to buyers as an exclusive preview
  const { data: comingSoonAlertResults } = contact.brokerage_id
    ? await supabase
        .from("listings")
        .select("id, address, city, state, zip, list_price, bedrooms, bathrooms, sqft, lifecycle_stage, created_at")
        .eq("brokerage_id", contact.brokerage_id)
        .in("lifecycle_stage", ["COMING_SOON_PREP", "COMING_SOON_ACTIVE"])
        .order("created_at", { ascending: false })
        .limit(6)
    : { data: [] }

  // Determine portal view via kernel gate — buyer vs seller vs lifetime
  // The KERNEL's layouts (wave 94): a dual client gets BOTH the buyer half (searches,
  // matches) and the seller half (their listing) of this page.
  const portalLayouts = await resolvePortalLayouts(supabase, { contactId })
  const showsBuyer = portalShowsLayout(portalLayouts, "buyer")

  // BUYER PATH: Surface the buyer's own smart searches (property_alerts) and
  // inferred preferences (property_preferences). Buyers own their searches —
  // they do NOT browse brokerage listings directly.
  let buyerSmartSearches: Array<{
    id: string
    alert_name: string | null
    bedrooms_min: number | null
    bathrooms_min: number | null
    min_price: number | null
    max_price: number | null
    zip_codes: string[] | null
    cities: string[] | null
    property_types: string[] | null
    frequency: string | null
    is_active: boolean
    last_run_at: string | null
    last_match_count: number | null
  }> = []

  let buyerInferredPrefs: {
    inferred_min_price: number | null
    inferred_max_price: number | null
    inferred_beds_min: number | null
    inferred_baths_min: number | null
    inferred_cities: string[] | null
    inferred_zip_codes: string[] | null
    inferred_property_types: string[] | null
    inferred_must_have_features: string[] | null
    confidence_score: number | null
  } | null = null

  // SELLER PATH: Resolve brokerage-represented listing for this seller contact
  let sellerListing: {
    id: string
    address: string | null
    city: string | null
    state: string | null
    zip: string | null
    list_price: number | null
    bedrooms: number | null
    bathrooms: number | null
    sqft: number | null
    lifecycle_stage: string | null
    status: string | null
    showing_count: number | null
    mls_number: string | null
    listing_date: string | null
  } | null = null

  if (showsBuyer) {
    // Fetch all active smart searches (property_alerts) for this buyer
    const { data: alerts } = await supabase
      .from("property_alerts")
      .select(
        "id, alert_name, bedrooms_min, bathrooms_min, min_price, max_price, zip_codes, cities, property_types, frequency, is_active, last_run_at, last_match_count"
      )
      .eq("contact_id", contactId)
      .order("created_at", { ascending: false })
      .limit(10)

    buyerSmartSearches = alerts ?? []

    // Fetch AI-inferred preferences from buyer behavior signals
    const { data: prefs } = await supabase
      .from("property_preferences")
      .select(
        "inferred_min_price, inferred_max_price, inferred_beds_min, inferred_baths_min, inferred_cities, inferred_zip_codes, inferred_property_types, inferred_must_have_features, confidence_score"
      )
      .eq("contact_id", contactId)
      .order("last_calculated_at", { ascending: false })
      .limit(1)
      .maybeSingle()

    buyerInferredPrefs = prefs ?? null
  }

  if (portalShowsLayout(portalLayouts, "seller") || contact.contact_type === "seller") {
    // Resolve brokerage-represented listing for this seller
    const { data: listing } = await supabase
      .from("listings")
      .select(
        "id, address, city, state, zip, list_price, bedrooms, bathrooms, sqft, lifecycle_stage, status, showing_count, mls_number, listing_date"
      )
      .eq("seller_contact_id", contactId)
      .in("status", ["active", "pending", "coming_soon"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()

    sellerListing = listing ?? null
  }

  // THE OUTCOME HALF. `showings` carries what actually happened — status,
  // scheduled_at/completed_at, buyer_agent_name, feedback, notes, rating and the
  // canonical buyer_interest_level (love_it|like_it|maybe|no). Scoped by view:
  //   buyer  → the buyer's own walk-throughs (showings.contact_id)
  //   seller → every showing on THEIR listing (showings.listing_id), because a
  //            seller must see walk-throughs their agent booked directly, not
  //            only the ones a portal request preceded.
  const SHOWING_COLUMNS =
    "id, listing_id, contact_id, scheduled_at, completed_at, status, feedback, notes, rating, buyer_interest_level, buyer_agent_name, external_address"

  const { data: showingRows } = sellerListing
    ? await supabase
        .from("showings")
        .select(SHOWING_COLUMNS)
        .eq("listing_id", sellerListing.id)
        .order("scheduled_at", { ascending: false })
    : await supabase
        .from("showings")
        .select(SHOWING_COLUMNS)
        .eq("contact_id", contactId)
        .order("scheduled_at", { ascending: false })

  // A seller's board is about THEIR listing, so the requests are the ones against
  // that listing — not the seller contact's own buyer-side requests.
  const { data: sellerShowingRequests } = sellerListing
    ? await supabase
        .from("showing_requests")
        .select("id, listing_id, contact_id, property_address, requested_date, requested_start_time, status, converted_showing_id, buyer_agent_name")
        .eq("listing_id", sellerListing.id)
        .order("created_at", { ascending: false })
    : { data: null }

  const showings = buildPortalShowingFeed(
    (sellerListing ? sellerShowingRequests : showingRequests) ?? [],
    showingRows ?? [],
  )

  // Load AI-recommended properties for buyers only — uses buyer preferences
  // and budget from contacts table to surface matched active listings.
  const recommendedResult = showsBuyer
    ? await getRecommendedProperties({ contactId, limit: 6 }).catch(() => ({ success: false, properties: [] }))
    : { success: false, properties: [] }
  const recommendedProperties = recommendedResult.properties ?? []
  // The persona's order and its ONE next step (lib/portal/persona-config.ts planPersonaRecommendations, wave 159 ZD3 P11).
  const recommendationPlan = ("plan" in recommendedResult ? recommendedResult.plan : null) ?? null

  // Buyer's cached AI property matches (property_matches upserts). Resolved via
  // the unified property-facts resolver so external-MLS matches surface too.
  // Buyer-only; auth + brokerage ownership are enforced inside the action.
  const topMatchesResult = showsBuyer
    ? await getBuyerPortalMatches(contactId, 6).catch(() => ({ success: false, matches: [] }))
    : { success: false, matches: [] }
  const topMatches = topMatchesResult.matches ?? []

  // Persona settings (investor cap-rate/strategy/portfolio, etc.) live on contacts.metadata.
  // NOTE: there is NO contacts.custom_fields column — reading it always yielded {}, silently
  // defaulting every persona widget. Sourced from the real metadata jsonb column.
  const customFields = typeof contact.metadata === "string"
    ? (() => { try { return JSON.parse(contact.metadata || "{}") } catch { return {} } })()
    : contact.metadata || {}

  // THE BUYER'S OWN CRITERIA (wave 159 round QZ, lane FQ3) — the budget and areas from their saved searches, else what was
  // learned (portal-facts.ts buyerCriteria). The reviewer read a $758,000 home crowned "Best fit for you" under the page's
  // own "$380,000 – $640,000" budget card. The compare card and the top matches get THIS object; the dashboard is handed the
  // same two inputs and reads them through the same function, so the budget card, every fit badge and the Coming Soon row
  // agree.
  const criteria = buyerCriteria({ smartSearches: buyerSmartSearches, inferredPrefs: buyerInferredPrefs })

  // WAVE 159 · ROUND QZ · LANE XB — WHAT THE BOARD SAYS ABOUT EACH HOME. 157 Tidewater Drive and 231 Old Ferry Road were offered
  // with "Request a showing", nothing on their cards saying otherwise, while the title and lender portals showed them under
  // contract. A listing's row lags its deal when the deal came through the compliance gate (lib/kernel/portal.ts
  // portalListingsInEscrow), so each saved TENANT listing — and each coming-soon listing — is judged by its row AND by whether a
  // deal is in escrow on it. The read returns listing ids only (never a deal, party, price or date: CLAUDE.md §5), gated by the
  // contact's own access; a refused read leaves every card on its listing's own status.
  const escrow = showsBuyer
    ? await portalListingsInEscrow(supabase, contactId, [...(savedProperties ?? []).map((r: any) => r.listing_id), ...(comingSoonAlertResults ?? []).map((l: any) => l.id)])
    : { ids: new Set<string>(), unavailable: false }
  const savedHomes = (savedProperties ?? []).map((row: any) => ({ ...row, market: savedHomeMarketState(row, escrow.ids) }))
  const comingSoonHomes = (comingSoonAlertResults ?? []).map((l: any) => ({ ...l, under_contract: escrow.ids.has(l.id) }))

  // THE TENANT'S MARK for a home with no photo (a titled cover — HomeCover.tsx): the one brand cascade, called with the
  // same arguments the portal layout uses (the contact's OWN brokerage, read through the session above; the contact's own
  // agent for a multi-office tenant). A brand read that fails leaves the cover in the neutral color with no mark — never
  // another tenant's.
  const ownerAgent = contact.agent_id ? await resolveContactOwnerAgent(supabase, contact.agent_id).catch(() => null) : null
  const brand = contact.brokerage_id
    ? tenantMarkFrom(await resolveBrandContext({ brokerageId: contact.brokerage_id as string, agentUserId: ownerAgent?.user_id ?? null }).catch(() => null))
    : null

  return (
    <>
      {/* WAVE 159 round QZ (lane FE, measured on the running app): the Properties page had no heading of its own — it opened
          on "Your top matches" and its only h1-sized title, "Property Search", sat three cards down. Every other portal page
          names itself (My Tours, Your Offers, Home Search); this one now does too, and the dashboard's title is an h2.
          Lane FQ3: no second container. The page already sits in the portal layout's <main className="container mx-auto
          px-4">; a max-w-6xl wrapper inside it put the heading and the compare card 64 px right of the header and the
          dashboard at 1440 (three left edges). Everything below now shares the layout's one edge and one gap. */}
      <div className="space-y-6">
      <header data-portal-page-heading="">
        <h1 className="text-3xl font-bold">Properties</h1>
        <p className="text-muted-foreground mt-1">Homes picked for you, the homes you saved, and your showings in one place.</p>
      </header>
      {topMatches.length > 0 && <TopMatchesPanel contactId={contactId} matches={topMatches} criteria={criteria} brand={brand} />}
      {/* Compare your finalists — handed to the dashboard, which draws it UNDER the matched homes it compares (wave 159 round QZ,
          lane XB — F09: it sat above them, and its button out-weighed every card's own action). */}
      <PersonaPropertiesDashboard
        contact={contact}
      customFields={customFields}
      persona={persona}
      // WAVE 159 round Z (lane ZP, measured on the running app): the WHOLE PersonaConfig used to cross here, and it 500ed this
      // page for every buyer — it carries LucideIcon components (icon, quickActions, tabs…), and a component cannot be passed
      // into a "use client" component ("Functions cannot be passed directly to Client Components … render: function House").
      // Only plain strings cross now. The dashboard reads propertySearchTitle / propertySearchDescription, keys PersonaConfig
      // has never had, so its header shows its own "Property Search" default either way (listed for the integrator).
      personaConfig={{ id: personaConfig.id, label: personaConfig.label, title: personaConfig.title }}
      savedProperties={savedHomes}
      showings={showings}
      offers={offers || []}
      propertyAlerts={propertyAlerts || []}
      propertyInterests={propertyInterests || []}
      contactId={contactId}
      comingSoonListings={comingSoonHomes}
      recommendedProperties={recommendedProperties}
      recommendationPlan={recommendationPlan}
      portalView={portalLayouts.primary}
      buyerSmartSearches={buyerSmartSearches}
      buyerInferredPrefs={buyerInferredPrefs}
      sellerListing={sellerListing}
      brand={brand}
      agentFirstName={ownerAgent?.full_name?.trim().split(/\s+/)[0] || null}
      // compareSlot is keyed (pass 12 rescore): the element crosses into the dashboard's tab panel (a Radix Primitive.div), where
      // React read it as a list child and warned "Each child in a list should have a unique key … passed a child from PropertiesPage".
      compareSlot={showsBuyer && (savedProperties?.length ?? 0) >= 2
        ? <CompareHomesCard key="compare-homes" contactId={contactId} savedHomes={savedHomes as any} criteria={criteria} />
        : null}
      />
      </div>
    </>
  )
}
