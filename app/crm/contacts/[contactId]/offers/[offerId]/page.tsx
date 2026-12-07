import { redirect, notFound } from "next/navigation"
import Link                   from "next/link"
import { createClient }       from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { loadOfferWorkspace }  from "@/lib/kernel/offers"
import { OfferWorkspace }      from "@/app/components/features/offers/offer-workspace"
import { OfferActionsBar }     from "./offer-actions-bar"
import { offerRowToActionsState } from "@/app/components/offer/offer-agent-actions"
import { ChevronLeft }         from "lucide-react"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"

/**
 * /crm/contacts/[contactId]/offers/[offerId]
 *
 * Offer detail page — RSC shell that loads server data via loadOfferWorkspace()
 * then renders the OfferWorkspace client component.
 *
 * Auth rules:
 *   - Must be the owning agent OR a broker/admin in the same brokerage.
 *   - Offer contact_id must match the [id] route param (prevents cross-buyer access).
 */

interface PageProps {
  params: Promise<{ contactId: string; offerId: string }>
}

export default async function OfferDetailPage({ params }: PageProps) {
  const { contactId, offerId } = await params

  // ── Auth ──────────────────────────────────────────────────────────────────
  const serverClient = await createClient()
  const { data: { user } } = await serverClient.auth.getUser()
  if (!user) redirect("/login")

  const supabase = createServiceClient()

  const { data: agentProfile } = await supabase
    .from("users")
    .select("id, brokerage_id, user_type")
    .eq("id", user.id)
    .maybeSingle()

  if (!agentProfile) redirect("/login")

  // ── Load offer workspace via kernel ──────────────────────────────────────
  const result = await loadOfferWorkspace(offerId)

  if (!result.success || !result.data) {
    notFound()
  }

  const { offer, listing, contact, history } = result.data

  // ── Ownership gate ────────────────────────────────────────────────────────
  // Offer must belong to the contact in the URL param
  if (offer.contact_id !== contactId) {
    redirect(`/crm/contacts/${contactId}/offers`)
  }

  // Wave 159 lane A2. ACCESS DEFECT FIXED (CLAUDE.md §3, agents.id and users.id are DISJOINT): this compared offers.agent_id
  // (an agents.id) to user.id (a users.id), so the offer's own agent was always refused and only the roster got in. The
  // caller's agents.id is resolved INSIDE the offer's tenant first. And a roster seat in the same tenant is not reach over THIS
  // offer: the ONE oversight rule over the offer's agent (lib/auth/agent-work-oversight.ts — office-aware) decides.
  const inTenant = !!agentProfile.brokerage_id && agentProfile.brokerage_id === offer.brokerage_id
  const { resolveAgentIdInBrokerage } = await import("@/lib/kernel/agent-identity")
  const callerAgentId = inTenant ? await resolveAgentIdInBrokerage(supabase as any, user.id, offer.brokerage_id as string) : null
  const isOwner  = !!callerAgentId && offer.agent_id === callerAgentId
  let isBroker = !isOwner && inTenant && isAdminOrBroker({ user_type: agentProfile.user_type ?? "" })
  if (isBroker) {
    const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
    const reach = await assertOverseesAgentWork(supabase, { userId: user.id, brokerageId: offer.brokerage_id as string, userType: agentProfile.user_type as string | null }, { agentId: (offer.agent_id as string | null) ?? null }, "offer")
    isBroker = reach.ok
  }

  if (!isOwner && !isBroker) {
    redirect(`/crm/contacts/${contactId}/offers`)
  }

  // ── Back-link breadcrumb ─────────────────────────────────────────────────
  const contactName = contact
    ? `${contact.first_name} ${contact.last_name}`
    : "Buyer"

  const propertyLabel = offer.property_address ?? listing?.address ?? "Offer"

  // ── State the action toolbar needs (mapped from offer columns) ──
  const actionsState = offerRowToActionsState(offer as any)

  // WAVE 158 (lane 158F, owner ruling "commission rate should only be for an example"). TOMBSTONE: the BROKERAGE's default
  // structure (getDefaultCommissionStructure(...).grossRateDecimal) was passed here as the seller's commission on this offer — a house
  // rate with no signed agreement behind it. SURVIVOR: the EXECUTED listing agreement on the offer's listing, read under the offer's
  // tenant (lib/offers/net-sheet-calc.ts signedCommissionFromAgreement); none → undefined, and the view says "not provided".
  let commissionRatePct: number | undefined
  if (listing?.id && offer.brokerage_id) {
    const { signedCommissionFromAgreement, EXECUTED_AGREEMENT_COLUMNS } = await import("@/lib/offers/net-sheet-calc")
    const { data: agreement, error: agreementError } = await supabase.from("listing_agreements").select(EXECUTED_AGREEMENT_COLUMNS).eq("listing_id", listing.id).eq("brokerage_id", offer.brokerage_id).not("fully_executed_at", "is", null).order("fully_executed_at", { ascending: false }).limit(1).maybeSingle()
    if (agreementError) console.error("[offer-page] listing agreement read refused:", agreementError.message)
    const signed = agreementError ? null : signedCommissionFromAgreement(agreement as any, Number(offer.offer_price ?? 0))
    if (signed?.ratePct != null) commissionRatePct = signed.ratePct
  }

  return (
    <div className="flex flex-col h-full overflow-auto">
      {/* Breadcrumb + agent action toolbar */}
      <div className="border-b border-border bg-background sticky top-0 z-10">
        <div className="flex items-center gap-2 px-6 py-4">
          <Link
            href={`/crm/contacts/${contactId}/offers`}
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <ChevronLeft className="h-4 w-4" />
            {contactName}
          </Link>
          <span className="text-muted-foreground">/</span>
          <span className="text-sm font-medium text-foreground truncate max-w-xs">
            {propertyLabel}
          </span>
        </div>
        {/* Agent action toolbar — submit to compliance, record seller response,
            record counter, upload document, run packet scan, flag issue.
            Gated by offer state; client-side. */}
        <div className="px-6 pb-4">
          <OfferActionsBar
            offerId={offer.id}
            agentUserId={agentProfile.id}
            initialState={actionsState}
          />
        </div>
      </div>

      {/* Workspace */}
      <div className="flex-1 overflow-auto">
        <OfferWorkspace
          offer={offer}
          listing={listing}
          contact={contact}
          history={history}
          agentId={agentProfile.id}
          brokerageId={agentProfile.brokerage_id ?? ""}
          buyerPath={`/crm/contacts/${contactId}/offers`}
          commissionRate={commissionRatePct}
        />
      </div>
    </div>
  )
}
