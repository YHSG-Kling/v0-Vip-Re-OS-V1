import { redirect, notFound } from "next/navigation"
import Link                   from "next/link"
import { createClient }       from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { loadOfferWorkspace }  from "@/lib/kernel/offers"
import { OfferWorkspace }      from "@/app/components/features/offers/offer-workspace"
import { OfferActionsBar, BackupOffersPanel } from "./offer-actions-bar"
import { SignatureHold } from "./signature-hold"
import { CounterOfferHistory } from "@/app/components/features/offers/counteroffer-history"
import { executedContractLabel } from "@/lib/transactions/transaction-creation-gate"
import { offerRowToActionsState } from "@/app/components/offer/offer-actions-state"
import { ChevronLeft }         from "lucide-react"
import { Button } from "@/components/ui/button"
import type { ContingencyState } from "@/lib/transactions/contingency-deadlines"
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

  // Backup offers: the seller's recorded answer on this listing, and this offer's place in line.
  let backups: React.ComponentProps<typeof BackupOffersPanel> | null = null
  if (listing?.id && offer.brokerage_id) {
    const { data: home, error: homeError } = await supabase.from("listings").select("status, metadata").eq("id", listing.id).eq("brokerage_id", offer.brokerage_id).maybeSingle()
    if (homeError) console.error("[offer-page] listing backup setting read refused:", homeError.message)
    const position = Number((offer.metadata as { backup?: { position?: number } } | null | undefined)?.backup?.position ?? 0)
    if (home && (home.status === "pending" || position > 1)) {
      const setting = (home.metadata as { backup_offers?: { accepting?: boolean; showings?: boolean; set_by?: string; set_at?: string } } | null)?.backup_offers
      const { data: setter } = setting?.set_by ? await supabase.from("users").select("first_name, last_name").eq("id", setting.set_by).eq("brokerage_id", offer.brokerage_id).maybeSingle() : { data: null }
      backups = {
        listingId: listing.id, offerId: offer.id, accepting: setting?.accepting === true, showings: setting?.showings === true,
        setBy: setter ? `${setter.first_name ?? ""} ${setter.last_name ?? ""}`.trim() || null : null, setAt: setting?.set_at ?? null,
        position: position > 1 && !offer.transaction_id ? position : null, listingUnderContract: home.status === "pending",
      }
    }
  }

  // A signed deal has no contract actions left on the offer: what it needs next is on the deal (contingencies and dates).
  let next: React.ComponentProps<typeof DealNextStep> | null = null
  if (offer.transaction_id) {
    const { DEAL_CONTINGENCY_COLUMNS, dealContingencyStates } = await import("@/lib/transactions/contingency-deadlines")
    const { data: deal, error: dealError } = await supabase.from("transactions").select(`id, status, contract_closing_date, estimated_close_date, ${DEAL_CONTINGENCY_COLUMNS}`).eq("id", offer.transaction_id).eq("brokerage_id", offer.brokerage_id as string).maybeSingle()
    if (dealError) console.error("[offer-page] deal read refused:", dealError.message)
    const d = deal as unknown as Record<string, unknown> | null
    next = { dealId: offer.transaction_id as string, unread: !d, states: d ? dealContingencyStates(d).filter((c) => c.inContract || c.waived) : [], closing: (d?.contract_closing_date ?? d?.estimated_close_date ?? null) as string | null }
  }

  const unformed = offer.status === "accepted" && !offer.transaction_id && !!offer.brokerage_id
  return (
    <div className="flex flex-col h-full overflow-auto">
      {/* Breadcrumb + agent action toolbar */}
      <div className="border-b border-border bg-background sticky top-0 z-10">
        <div className="flex flex-wrap items-center gap-2 px-4 sm:px-6 py-4">
          <Link
            href={`/crm/contacts/${contactId}/offers`}
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <ChevronLeft className="h-4 w-4" />
            {contactName}
          </Link>
          <span className="text-muted-foreground">/</span>
          <span className="text-sm font-medium text-foreground">
            {propertyLabel}
          </span>
          {/* A countered deal says what its executed contract is (lib/transactions/transaction-creation-gate.ts). */}
          {offer.transaction_id && history.length > 1 && (
            <span className="text-xs font-medium rounded-full border px-2 py-0.5" data-executed-contract="">{executedContractLabel(history.length - 1)}</span>
          )}
        </div>
        {/* Agent action toolbar — submit to compliance, record seller response,
            record counter, upload document, run packet scan, flag issue.
            Gated by offer state; client-side. */}
        <div className="px-4 sm:px-6 pb-4">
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
          aboveTabs={(next || history.length > 1 || backups || unformed) && (
            <div className="px-4 py-4 sm:px-6 w-full shrink-0 grid gap-4 items-start max-w-3xl lg:max-w-6xl lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
              {(next || backups || unformed) && (
                <div className="space-y-4 lg:order-2">
                  {unformed && <SignatureHold offerId={offer.id} brokerageId={offer.brokerage_id as string} listingId={listing?.id ?? null} />}
                  {next && <DealNextStep {...next} />}
                  {backups && <BackupOffersPanel {...backups} />}
                </div>
              )}
              {history.length > 1 && <div className="lg:order-1 min-w-0"><CounterOfferHistory history={history} currentOfferId={offer.id} /></div>}
            </div>
          )}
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

/** The signed deal's next step: the contingency that falls due first, every contingency with its date, and closing. */
function DealNextStep({ dealId, unread, states, closing }: { dealId: string; unread: boolean; states: ContingencyState[]; closing: string | null }) {
  const day = (v: string | null) => (v ? new Date(`${v.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : null)
  const open = states.filter((c) => c.open).sort((a, b) => String(a.deadline ?? "9999").localeCompare(String(b.deadline ?? "9999")))
  const first = open[0]
  const left = first?.deadline ? Math.round((Date.parse(first.deadline) - Date.parse(new Date().toISOString().slice(0, 10))) / 86_400_000) : null
  const headline = unread ? "The deal could not be read. Open it to check its deadlines."
    : first ? `${first.deadlinePassed ? "Overdue" : "Next"}: clear the ${first.label.toLowerCase()} contingency${first.deadline ? ` by ${day(first.deadline)}` : ""}`
    : states.length ? "Every contingency is cleared. Next: closing." : "No contingency dates are recorded on this deal. Add them on the deal."
  return (
    <section aria-label="Next step on this deal" data-deal-next-step="" className="rounded-lg border-2 border-primary/60 p-3 sm:p-4 space-y-3">
      <div>
        <h2 className="text-base font-semibold text-foreground text-balance">{headline}</h2>
        {left !== null && left >= 0 && <p className="text-sm text-muted-foreground">{left === 0 ? "Due today." : `${left} ${left === 1 ? "day" : "days"} left.`}</p>}
      </div>
      {states.length > 0 && (
        <dl className="divide-y divide-border text-sm">
          {states.map((c) => (
            <div key={c.kind} className="flex items-baseline justify-between gap-3 py-2">
              <dt className="font-medium capitalize">{c.label}</dt>
              <dd className={c.deadlinePassed ? "text-right font-semibold text-destructive" : "text-right text-muted-foreground"}>
                {c.waived ? "Waived" : c.removedAt ? `Cleared ${day(c.removedAt)}` : c.deadline ? `${c.deadlinePassed ? "Was due" : "Due"} ${day(c.deadline)}` : "Open, no date recorded"}
              </dd>
            </div>
          ))}
          {closing && (
            <div className="flex items-baseline justify-between gap-3 py-2"><dt className="font-medium">Closing</dt><dd className="text-right text-muted-foreground">{day(closing)}</dd></div>
          )}
        </dl>
      )}
      <Button asChild className="w-full sm:w-auto"><Link href={`/dashboard/transactions/${dealId}`}>Open the deal</Link></Button>
    </section>
  )
}
