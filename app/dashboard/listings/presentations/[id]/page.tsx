/**
 * /dashboard/listings/presentations/[id]
 *
 * Listing presentation viewer. Renders the slide deck assembled by the
 * Sprint J builder (lib/workflow/intelligence/listing-presentation-builder.ts).
 * Server component fetches the presentation row + handoffs to the client
 * viewer for slide navigation.
 */

import { notFound, redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import PresentationViewer, { type Presentation } from "./presentation-viewer"

export const dynamic = "force-dynamic"

interface PageProps {
  params: Promise<{ id: string }>
}

/**
 * WAVE 159 (159K3 — the 159D handoff): THE SELLER'S PRIVATE LINK, issued to the agent who can read this plan (the session client:
 * RLS is the tenant gate). It names this tenant, plan, seller and the CURRENT kit version (readSellerPacketAccess), signed under the
 * platform key; pricing on the plan page still also needs the agent's recorded share of the approved estimate for that version.
 * A buyer consultation, a closed plan or no signing key → no link, and the reason is said.
 */
async function sellerShare(
  supabase: Awaited<ReturnType<typeof createClient>>,
  pres: Record<string, any>,
  facts: { listing: { id: string } | null; seller: { id: string; name: string | null } | null },
): Promise<{ sellerShareUrl: string | null; sellerShareNote: string | null; sellerShareNext?: { label: string; href: string } | null; sellerLinkLabel?: string | null }> {
  const { isBuyerConsultationType, signSellerPlanShare, sellerPlanShareUrl, presentationSellerLinkState } = await import("@/lib/listing-presentation/presell-policy")
  if (isBuyerConsultationType(pres.presentation_type)) return { sellerShareUrl: null, sellerShareNote: null }
  // round QZ pass 2 (lane FQ2): "No seller on record — no private link." was a status with no next step (reviewer S3). The link is
  // signed for the seller ON this presentation (contact_id). Round QZ pass 6 (lane TB): "Book the listing appointment" was offered
  // for a home already listed, its seller on the listing — the next step now follows the listing the address names
  // (presentationSellerLinkState): link that seller, add one on the listing, or (no listing) book the appointment that makes the
  // presentation FOR its seller.
  if (!pres.contact_id) {
    const state = presentationSellerLinkState(facts)
    return state.next.kind === "link_seller"
      ? { sellerShareUrl: null, sellerShareNote: state.note, sellerLinkLabel: state.next.label }
      : { sellerShareUrl: null, sellerShareNote: state.note, sellerShareNext: { label: state.next.label, href: state.next.href } }
  }
  const { readSellerPacketAccess } = await import("@/lib/listing-presentation/box-kit-pieces")
  const access = await readSellerPacketAccess(supabase as never, { presentationId: String(pres.id), linkVersion: null })
  if (!access.open || !access.currentVersion) return { sellerShareUrl: null, sellerShareNote: `No private link yet: ${access.reason}.` }
  const token = signSellerPlanShare({ brokerageId: String(pres.brokerage_id), presentationId: String(pres.id), contactId: String(pres.contact_id), kitVersion: access.currentVersion, now: new Date() })
  const url = sellerPlanShareUrl(process.env.NEXT_PUBLIC_APP_URL ?? null, String(pres.id), access.currentVersion, token)
  return url ? { sellerShareUrl: url, sellerShareNote: null } : { sellerShareUrl: null, sellerShareNote: "The private link cannot be signed here (no signing key or app address configured)." }
}

export default async function ListingPresentationPage({ params }: PageProps) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect(`/login?redirect=/dashboard/listings/presentations/${id}`)

  const { data: pres } = await supabase
    .from("listing_presentations")
    .select("*")
    .eq("id", id)
    .maybeSingle()

  if (!pres) notFound()

  // Resolve agent name + brokerage name for the title slide
  let agentName: string | null = null
  if (pres.agent_user_id) {
    const { data: u } = await supabase
      .from("users").select("first_name, last_name").eq("id", pres.agent_user_id).maybeSingle()
    if (u) agentName = `${u.first_name ?? ""} ${u.last_name ?? ""}`.trim() || null
  }
  let brokerageName: string | null = null
  // round QZ pass 2 (lane FQ2): the cover is TITLED in the brokerage's own color and logo (or its initials) — it was a white card
  // with an address on it (reviewer S3). A refused read leaves the cover in the neutral ink and says nothing false: no color or
  // logo is invented.
  let brandColor: string | null = null
  let brandLogoUrl: string | null = null
  if (pres.brokerage_id) {
    const { data: b, error: bErr } = await supabase
      .from("brokerages").select("name, logo_url, primary_color").eq("id", pres.brokerage_id).maybeSingle()
    if (bErr) console.error(`[presentation] brokerage brand unreadable: ${bErr.message}`)
    if (b) {
      brokerageName = b.name ?? null
      brandColor = typeof b.primary_color === "string" ? b.primary_color : null
      brandLogoUrl = typeof b.logo_url === "string" && /^https:\/\//.test(b.logo_url) ? b.logo_url : null
    }
  }

  // Round QZ pass 6 (lane TB): the listing this presentation is about (its address, in this tenant) — for the seller's next step
  // and for the cover, which carries the photo the listing already publishes. A refused read is logged and the screen offers
  // neither: nothing is guessed.
  const { loadPresentationListing, listingCoverPhoto } = await import("@/lib/listing-presentation/presell-policy")
  const listingFacts = await loadPresentationListing(supabase, { brokerage_id: pres.brokerage_id ?? null, property_address: pres.property_address ?? null })
  if (!listingFacts.ok) console.error(`[presentation] listing unreadable: ${listingFacts.reason}`)
  const facts = listingFacts.ok ? listingFacts : { listing: null, seller: null }

  const presentation: Presentation = {
    id:                pres.id,
    propertyAddress:   pres.property_address ?? null,
    state:             pres.state ?? null,
    appointmentAt:     pres.appointment_at ?? null,
    builtAt:           pres.built_at ?? pres.created_at,
    cmaSnapshot: {
      low:  Number(pres.cma_low_value  ?? 0),
      mid:  Number(pres.cma_mid_value  ?? 0),
      high: Number(pres.cma_high_value ?? 0),
      confidence: Number(pres.cma_confidence ?? 0),
      narrative: pres.cma_narrative ?? "",
    },
    netSheet:          (pres.net_sheet      as Presentation["netSheet"]) ?? [],
    marketingPlan:     (pres.marketing_plan as Presentation["marketingPlan"]),
    slideDeck:         (pres.slide_deck     as Presentation["slideDeck"]) ?? [],
    packetDocumentId:  pres.packet_document_id ?? null,
    status:            pres.status ?? "ready",
    agentName,
    brokerageName,
    brandColor,
    brandLogoUrl,
    presentationType:  pres.presentation_type ?? null,
    listingId:         facts.listing?.id ?? null,
    coverPhotoUrl:     listingCoverPhoto(facts.listing),
    ...(await sellerShare(supabase, pres, facts)),
  }

  return <PresentationViewer presentation={presentation} />
}
