// app/portal/[contactId]/seller-home.tsx
// Seller portal home page component with all 11 modules.

import Link from "next/link"
import { createClient } from "@/lib/supabase/server"
import { selectClientMilestones } from "@/lib/kernel/portal"
import { SELLER_MILESTONE_LABELS } from "@/lib/portal/resolve-education-context"
import {
  getMarketPosition,
  getSellerDashboardData,
  getSellerVendors,
  getShowingInsights,
} from "@/app/actions/portal-seller"
import { getPortalMessages } from "@/app/actions/portal-messages"
import { SellerPortalViewTracker } from "./components/seller-mode/SellerPortalViewTracker"
import { RecentUpdatesFeed } from "./components/RecentUpdatesFeed"
import { ClientActionCard } from "./components/ClientActionCard"
import { ShareMyHomeCard } from "./components/seller-mode/ShareMyHomeCard"
import { ListingStatsCard } from "@/app/components/portal/ListingStatsCard"
import { ShowingActivityStrip, ShowingFeedbackCard } from "@/app/components/portal/ShowingsFeedCard"
import { SellerOfferCard } from "@/app/components/portal/SellerOfferCard"
import { MarketPositionCard } from "@/app/components/portal/MarketPositionCard"
import { MilestoneProgressBar, type TransactionMilestone } from "@/app/components/portal/MilestoneProgressBar"
import { DealTeamCard } from "@/app/components/portal/DealTeamCard"
import { ContactVendorToolkitCard } from "@/app/components/portal/ContactVendorToolkitCard"
import { HomeValueReportCard } from "@/app/components/portal/HomeValueReportCard"
import { NegotiationMirrorPanel } from "@/app/components/negotiation/negotiation-mirror-panel"
import { MilestoneEducationPanel } from "@/app/components/portal/milestone-education-panel"
import { EducationTutorCard } from "@/app/components/portal/education-tutor-card"
import { Badge } from "@/app/components/ui/badge"
import { Button } from "@/app/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/app/components/ui/card"
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Briefcase,
  Calculator,
  Eye,
  FileText,
  MessageSquare,
  Minus,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react"
// WAVE 159 (159K3, COPY-AUDIT.tsv): stored keys are shown through THE one label map (app/components/layout/plain-label.ts), never as written.
import { plainLabel, STAGE_LABEL, STATUS_LABEL } from "@/app/components/layout/plain-label"
import { listingMarketLine, sellerListingActivity, sellerTitleLine, SELLER_ACCEPTED_OFFER_STAGES } from "@/app/components/features/portal/portal-facts"
// THE one vendor-category vocabulary (§6) — the same label the listing-team card prints (ContactVendorToolkitCard.tsx).
import { VENDOR_CATEGORY_LABELS } from "@/lib/kernel/vendor-categories"
import { sellerListingStage } from "@/lib/portal/seller-context-presentation"

// ─── SELLER STAGE MEANING ─────────────────────────────────────────────────────

// WAVE 159 round QZ (lane FE, measured on the running app): the seller home led with a glossary, and its "Your plan to sell,
// step by step — what you need to do next" named no next step for the seller. Each stage now carries ONE "Next for you" line
// (`forYou`), shown directly under the listing status card at the top of the page.
// Lane AB (the reviewer: "Next for you" has no action of its own): a stage whose line asks the seller to watch or do something
// on a portal page carries that page as its `action`. The portal calendar lists the deal's client-visible milestones and
// deadlines AND the documents waiting on the seller (app/portal/[contactId]/calendar/page.tsx: transaction_milestones,
// transaction_deadlines, client_documents pending_signature / action_required) — both halves of the escrow line. A stage whose
// line says nothing is needed (pre-listing, active) carries no button.
type SellerNextAction = { label: string; page: "calendar" | "documents" }
const SELLER_STAGE_MEANING: Record<
  string,
  { headline: string; whatMeans: string; whatNext: string; responsible: string; forYou: string; action?: SellerNextAction }
> = {
  pre_listing: {
    headline: "Getting Your Home Ready",
    whatMeans:
      "Your agent is preparing everything needed to bring your home to market.",
    whatNext:
      "Media capture, pricing review, and launch preparations are underway.",
    responsible: "Your agent",
    forYou: "Get the home ready for photos and showings — your agent will confirm the dates with you.",
  },
  active: {
    headline: "Your Home Is Live",
    // Replaced on the page by sellerListingActivity(...).activeLine (wave 159 round QZ, lane FQ3): the sentence follows the
    // counts printed above it. The constant read "buyers are seeing it" beside 0 views, 0 showings and 0 inquiries.
    whatMeans:
      "Your listing is live.",
    whatNext:
      "Your agent will send updates after showings and when offers arrive.",
    responsible: "Your agent",
    forYou: "Keep the home ready for showings. Nothing else is needed from you today — your agent will tell you when an offer arrives.",
  },
  pending: {
    headline: "You Have an Accepted Offer!",
    whatMeans:
      "A buyer's offer has been accepted. Now comes inspections, appraisals, and closing prep.",
    whatNext:
      "Your agent and the transaction team are working through the contract milestones.",
    responsible: "Your agent and the transaction team",
    forYou: "Watch for the inspection and appraisal dates, and answer your agent's document requests quickly.",
    action: { label: "See your dates and requests", page: "calendar" },
  },
  under_contract: {
    headline: "You Have an Accepted Offer!",
    whatMeans:
      "A buyer's offer has been accepted. Now comes inspections, appraisals, and closing prep.",
    whatNext:
      "Your agent and the transaction team are working through the contract milestones.",
    responsible: "Your agent and the transaction team",
    forYou: "Watch for the inspection and appraisal dates, and answer your agent's document requests quickly.",
    action: { label: "See your dates and requests", page: "calendar" },
  },
  closed: {
    headline: "Congratulations — Sold!",
    whatMeans:
      "The sale is complete. Your proceeds have been distributed per the closing statement.",
    whatNext:
      "Your agent will follow up. You're now a valued lifetime customer.",
    responsible: "Completed",
    forYou: "Keep your closing statement with your tax records.",
    action: { label: "Open your documents", page: "documents" },
  },
}

interface SellerHomeProps {
  contactId: string
}

export default async function SellerHome({ contactId }: SellerHomeProps) {
  const supabase = await createClient()

  // ONE authorized aggregate for the seller's home screen:
  // app/actions/portal-seller.ts:getSellerDashboardData. This page used to
  // resolve the context and then call getShowingStats / getRecentFeedback /
  // getOfferSummary inline — the same four calls the action makes, minus the
  // action's requireContactAccess check. Every OTHER module on this page
  // (getMarketPosition, getSellerVendors, getShowingInsights) already goes
  // through that gate; these four were the ones that did not.
  const dashboard = await getSellerDashboardData(contactId)
  const context = {
    contactId:     dashboard.contactId,
    contactName:   dashboard.contactName,
    listing:       dashboard.listing,
    metrics:       dashboard.metrics,
    transactionId: dashboard.transactionId,
    agentId:       dashboard.agentId,
  }
  const showingStats   = dashboard.showingStats
  const recentFeedback = dashboard.recentFeedback
  const offerSummary   = dashboard.offerSummary

  // Fetch richer insight data — only when a listing exists, errors silently swallowed
  let showingInsights: Awaited<ReturnType<typeof getShowingInsights>> | null = null

  if (context.listing) {
    showingInsights = await getShowingInsights(contactId).catch(() => null)
  }

  // Parallel data fetches
  const [
    marketPosition,
    vendorData,
    milestonesResult,
    dealTeamResult,
    agentResult,
    messagesResult,
    educationResult,
    recentUpdatesResult,
  ] = await Promise.all([
    // Market position
    getMarketPosition(contactId),
    // Vendors
    getSellerVendors(contactId, context.transactionId),
    // Milestones
    context.transactionId
      ? supabase
          .from("transaction_milestones")
          .select("id, milestone_name, milestone_type, target_date, completed_at, status, is_client_visible")
          .eq("transaction_id", context.transactionId)
          .order("target_date", { ascending: true, nullsFirst: false })
      : Promise.resolve({ data: [] }),
    // Deal team members
    context.transactionId
      ? supabase
          .from("deal_team_members")
          .select("id, member_type, external_name:name, external_company:company, external_phone:phone, external_email:email")
          .eq("transaction_id", context.transactionId)
      : Promise.resolve({ data: [] }),
    // Primary agent
    context.agentId
      ? supabase
          .from("agents")
          .select("id, profile_image_url, users(first_name, last_name, phone, email)")
          .eq("id", context.agentId)
          .single()
      : Promise.resolve({ data: null }),
    // Messages: the newest three, through the Messages page's own gated reader (getPortalMessages: requireContactAccess, then
    // the service client scoped to the gate's brokerage). A session read would answer only for a seat the contacts row is
    // LINKED to (m1601), and the gate also admits the contact by email or accepted invite — the layout writes that link in
    // parallel with this page on a first visit — so the preview would read an empty thread, with no error, for a seller the
    // Messages page shows the whole thread to. A refused read stays an error: the page says it couldn't load the messages.
    getPortalMessages(contactId).then((r) =>
      r.success
        ? { data: (r.messages ?? []).slice(-3).reverse(), error: null }
        : { data: null, error: { message: r.error ?? "messages unavailable" } },
    ),
    // Post-1043: completed customer modules from learning_assignments.
    supabase
      .from("learning_assignments")
      .select("module_id, completed_at")
      .eq("contact_id", contactId)
      .eq("status", "completed"),
    // Recent transparency updates — kernel fan-out writes here when
    // listing milestones fire (LISTING_PUBLISHED, OFFER_ACCEPTED, etc.)
    supabase
      .from("transparency_updates")
      .select("id, title, plain_language_summary, message, next_step, next_step_date, responsible_party, responsible_party_name, update_type, is_visible_to_client, created_at, transaction_id, metadata")
      .eq("contact_id", contactId)
      .eq("is_visible_to_client", true)
      .order("created_at", { ascending: false })
      .limit(20),
  ])

  // Client-visible milestones — the KERNEL decides (by canonical milestone_type,
  // with the is_client_visible flag as the transition fallback). Single source of
  // truth: lib/kernel/portal.ts. Filtering here on milestone_name vs the canonical
  // snake_case set silently dropped every human-named live milestone.
  const milestones = selectClientMilestones<TransactionMilestone>((milestonesResult.data ?? []) as TransactionMilestone[])

  // deal_team_members has no agent_id/FK to agents — members render as external contacts.
  const dealTeamMembers = (dealTeamResult.data ?? []).map((m: any) => ({ ...m, agent: null }))
  const primaryAgent = agentResult.data
    ? {
        id: (agentResult.data as any).id,
        profile_photo_url: (agentResult.data as any).profile_image_url,
        first_name: ((agentResult.data as any).users as any)?.first_name ?? null,
        last_name: ((agentResult.data as any).users as any)?.last_name ?? null,
        phone: ((agentResult.data as any).users as any)?.phone ?? null,
        email: ((agentResult.data as any).users as any)?.email ?? null,
      }
    : null
  // A refused messages read is SAID, never folded into "Nothing new yet in messages" (wave 159 QZ, lane FP2 — review C).
  const messagesUnavailable = !!messagesResult.error
  const messages = messagesUnavailable ? [] : (messagesResult.data ?? [])
  const completedLessonKeys = educationResult.data?.map((p: any) => p.module_id) ?? []
  const recentUpdates = (recentUpdatesResult as any).data ?? []
  const hasCompletedLessons = completedLessonKeys.length > 0
  const vendorAssignments = vendorData.assignments ?? []
  // "No vendors on this deal" and "we could not read your vendors" are different
  // statements. getSellerVendors now reports which one happened.
  const vendorError = vendorData.error ?? null

  // Computed values
  // The agent's unread messages to this seller: client_portal_messages.direction is "agent_to_client" | "client_to_agent" (the
  // CHECK, scripts/check-vocabularies.ts), and markMessagesRead stamps read_at when the seller opens Messages
  // (app/actions/portal-messages.ts). This read "inbound", a spelling no writer stores, so the Messages card's count was always 0
  // (wave 159 round QZ, lane AB — §6, one vocabulary).
  const unreadMessageCount = messages.filter((m: any) => m.direction === "agent_to_client" && !m.read_at).length

  // Days on market — THE one reader (portal-facts.ts listingMarketLine), the same one the status card prints beside its date
  // line, so this tile can never show a count that the card above it does not (null when no live date is known).
  const daysOnMarket: number | null = context.listing ? listingMarketLine(context.listing).days : null
  // The listing's buyer activity, judged ONCE (portal-facts.ts sellerListingActivity) and handed to both the status card's
  // counts and the "What this means" sentence, so the two cannot disagree. Showings come from the live showings read (the
  // count the activity strip prints); views and inquiries from the listing_metrics rollup — "not measured" when it has no row.
  const activity = sellerListingActivity({
    metrics: context.metrics,
    metricsUnavailable: !!dashboard.metricsUnavailable,
    showings: context.listing ? { total: showingStats.total, unavailable: !!showingStats.unavailable } : null,
    daysOnMarket,
  })

  // Derived values from getShowingInsights
  const sentimentBreakdown = showingInsights?.sentimentBreakdown ?? null
  const totalSentimentCount = sentimentBreakdown
    ? sentimentBreakdown.positive + sentimentBreakdown.neutral + sentimentBreakdown.negative
    : 0

  // The seller's stage — the listing's own status, unless the seller's OWN deal on it is in escrow (wave 159 round QZ, lane XB:
  // seller-context-presentation.ts sellerListingStage). The deal is read through the kernel's deal gate in
  // resolveSellerContext; the status card's badge and this "What this means" card both take this one value.
  const listingStatus = sellerListingStage(context.listing?.status, dashboard.dealStatus, !!context.listing)
  const inEscrow = listingStatus === "under_contract"
  // An accepted offer — the seller's own deal in escrow, or the listing status the lifecycle writes at UNDER_CONTRACT ("pending",
  // "accepted offer, off the active market": lib/listings/listing-status-sync.ts). The request card then offers no price review
  // (wave 159 round QZ, lane YA).
  const acceptedOffer = SELLER_ACCEPTED_OFFER_STAGES.has(listingStatus)
  const stageMeaning: (typeof SELLER_STAGE_MEANING)[string] = SELLER_STAGE_MEANING[listingStatus] ?? {
    headline: "Your Listing",
    whatMeans: "Your agent is managing your listing and working to get you the best result.",
    whatNext: "Check in with your agent for the latest updates.",
    responsible: "Your agent",
    forYou: "Ask your agent in Messages what they need from you this week.",
  }
  const sellerStageCtx = listingStatus === "active" && context.listing ? { ...stageMeaning, whatMeans: activity.activeLine } : stageMeaning

  // OWNER RULING (wave 159 round QZ): sections with nothing new are not shown. Five empty cards (feedback, offers, market
  // position, messages, vendor assignments) took more room than the facts; each now renders only when it has something.
  // A vendor read that FAILED still renders (it says so) — a refused read must never look like "nothing yet".
  const hasFeedback = (recentFeedback?.length ?? 0) > 0
  const hasOffers = (offerSummary?.total ?? 0) > 0
  const hasMarketPosition = !!marketPosition?.report
  const hasMessages = messages.length > 0
  const showVendorAssignments = !!vendorError || vendorAssignments.length > 0
  // …and a section whose read was REFUSED is not "nothing new": it leaves the quiet line and is named in its own sentence
  // (review C, lane FP2 — getSellerDashboardData's feedbackUnavailable / offerSummary.unavailable, and the messages read above).
  const feedbackUnavailable = !!dashboard.feedbackUnavailable
  const offersUnavailable = !!offerSummary?.unavailable
  // With an accepted offer in escrow, "nothing new yet in offers" would read as "no offer" beside the accepted one (lane XB).
  // "messages with your agent" (lane AB): what this line measured is the Messages thread with the agent (client_portal_messages,
  // read above) — not the AI assistant's chat, whose own unread replies the chat launcher counts and names in words
  // (PortalAIAssistant.tsx assistantUnreadLabel). A bare "messages" sat beside the launcher's count and read as the same thing.
  const quietSections = [!hasFeedback && !feedbackUnavailable && "showing feedback", !hasOffers && !offersUnavailable && !inEscrow && "offers", !hasMessages && !messagesUnavailable && "messages with your agent"].filter(Boolean) as string[]
  // A refused showings read hides the activity strip (it shows only once there is a showing to count) — so it is named here,
  // never left looking like "no showings yet" (FP2 residual: getShowingStats now says `unavailable`).
  const showingsUnavailable = !!showingStats?.unavailable
  // A refused deal read leaves the stage at the listing's own status — so it is named, never left looking like "no offer yet" (XB).
  // The seller's open title items (owner ruling 2026-12-26, OI-P10-2 — lane YA): getSellerDashboardData read them through the one
  // title-issue reader and kept only those about the property or the seller. None → no card (the ruling above); a refused read
  // is named in the sentence below, never drawn as "no open items" (portal-facts.ts sellerTitleLine).
  const titleLine = sellerTitleLine(dashboard.titleItems)
  const unreadSections = [!!dashboard.dealUnavailable && "sale status", showingsUnavailable && "showing activity", feedbackUnavailable && "showing feedback", offersUnavailable && "offers", messagesUnavailable && "messages", titleLine?.kind === "unread" && "title items"].filter(Boolean) as string[]
  const sayList = (xs: string[]) => (xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`)
  // A row of cards is as wide as the cards it HAS (wave 159 round QZ, lane FQ3): one card spans the row, two split it — the
  // reviewer read an empty third column at 1440 beside "Seller Resources | Your Listing Team".
  const rowCols = (n: number) => (n >= 3 ? "md:grid-cols-2 lg:grid-cols-3" : n === 2 ? "md:grid-cols-2" : "")
  const mainCount = [hasFeedback, hasOffers, hasMarketPosition].filter(Boolean).length
  // TOMBSTONE (lane AB): `bottomCount` sized the bottom row by counting the vendor toolkit as always drawn — but the toolkit decides
  // for itself (it draws nothing when no recommended pro is left), so the row now lays out by the cards it actually holds (an
  // auto-fit grid, below), the rule rowCols states for the main row.
  const showFeedbackLink = hasFeedback || showingStats.total > 0
  // The pros already ON this deal (vendor_assignments, getSellerVendors). They show once, with their status, under "Active Vendor
  // Team"; the recommendations card leaves them out (lane AB — the reviewer read Harborline Lending and Keystone Title & Escrow in
  // both adjacent cards). A refused assignments read leaves nothing out.
  const engagedVendorIds = vendorError ? [] : (vendorAssignments.map((va: any) => va.vendor?.id).filter(Boolean) as string[])

  return (
    <div className="space-y-6">
      {/* Analytics: fires once on the client after mount — never during SSR/prefetch */}
      <SellerPortalViewTracker contactId={contactId} page="seller_home" />

      {/* 1. LISTING STATUS BANNER — the seller's main fact LEADS the page (wave 159 round QZ, lane FE: it sat ~1,130 px down
           at 1440 and ~1,880 px down at 390, under a glossary). */}
      <ListingStatsCard
        listing={context.listing}
        metrics={context.metrics}
        activity={activity}
        stage={listingStatus}
        contractStageLabel={dashboard.contractStageLabel}
        contactId={contactId}
      />

      {/* 1b. WHAT THIS MEANS + ONE "NEXT FOR YOU" LINE — directly under the status card. py-0: the content's p-5 is the padding
           (the card's own py-6 on top of it drew a ~44 px empty band above the heading — lane XB). */}
      <Card className="py-0">
        <CardContent className="p-5 space-y-3">
          <div>
            <p className="text-xs font-semibold text-emerald-700 uppercase tracking-wide mb-1">
              What This Means For You
            </p>
            <p className="text-base font-semibold text-foreground">{sellerStageCtx.headline}</p>
            <p className="text-sm text-muted-foreground leading-relaxed mt-1">
              {sellerStageCtx.whatMeans}
            </p>
          </div>
          <div className="flex flex-col gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 sm:flex-row sm:items-center sm:justify-between sm:gap-4" data-next-for-you="">
            <p>
              <span className="font-semibold">Next for you:</span> {sellerStageCtx.forYou}
            </p>
            {/* The stage's own action, when its line asks for one (SELLER_STAGE_MEANING `action`, lane AB). */}
            {sellerStageCtx.action && (
              <Button size="sm" variant="outline" asChild className="h-auto min-h-touch shrink-0 self-start whitespace-normal border-emerald-300 bg-background text-emerald-900 hover:bg-emerald-100 sm:min-h-8 sm:self-auto">
                <Link href={`/portal/${contactId}/${sellerStageCtx.action.page}`} data-next-for-you-action="">
                  {sellerStageCtx.action.label}
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </Button>
            )}
          </div>
          <div className="border-t pt-3 space-y-2">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              What Happens Next
            </p>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {sellerStageCtx.whatNext}
            </p>
            <Badge variant="outline" className="text-xs">
              Responsible: {sellerStageCtx.responsible}
            </Badge>
          </div>
        </CardContent>
      </Card>

      {/* 1c. TITLE — the seller's open title items in plain words, with who will say what is needed (OI-P10-2, lane YA). Not drawn
           when there is none; a refused read is named in the "couldn't load" sentence instead. */}
      {titleLine?.kind === "items" && (
        <Card className="py-0" data-seller-title-items="">
          <CardContent className="p-4 space-y-1 text-sm">
            <p className="font-medium text-foreground">{titleLine.text}</p>
            <p className="text-muted-foreground">{titleLine.next}</p>
          </CardContent>
        </Card>
      )}

      {/* Sprint 8 — Negotiation mirror: when a strategy exists for an
          offer on this seller's listing, the customer-mirror panel
          renders here. Hides on empty. */}
      <NegotiationMirrorPanel contactId={contactId} />

      {/* 0. WHAT'S NEW — kernel fan-out feeds milestones from listing
           transitions (LISTING_PUBLISHED, OFFER_ACCEPTED, OPEN_HOUSE_SCHEDULED).
           Hidden when nothing client-visible yet. */}
      <RecentUpdatesFeed contactId={contactId} updates={recentUpdates} hideWhenEmpty />

      {/* 0b. THE HOME VALUE REPORT — the seller asked "what's my home worth",
           got a report, and this is where it lives in the portal. Carries the
           portal's way in to the ≥7-day listing appointment. Renders nothing
           when this contact has no home_value_estimates row, so it is invisible
           to every seller who arrived by another door. */}
      <HomeValueReportCard contactId={contactId} />

      {/* CLIENT-AS-ACTOR (manager-registry.ts:778) — the seller asks for a price
          review or listing change and it is PROPOSED into the agent's approval
          queue via the gated /api/portal/client-action route — never executed
          by the portal (a seller action is the agent's decision). */}
      {/* Folded to one button (lane XB, F09 task note: the open form — a textarea, a price field and two mode pills — outweighed
          the status above it). One tap opens the same form; nothing is removed. */}
      {/* With an accepted offer the home is off the active market, so the card offers no price review: it says so and points to the
          door that carries a contract or closing question to the agent (lane YA). */}
      <ClientActionCard contactId={contactId} audience="seller" folded underContract={acceptedOffer} />

      {/* TOMBSTONE (wave 159 round QZ, lane FQ3): the "Days on Market" / "Offers Received" tiles were removed — both repeated a
          fact printed on this page by its survivor: the days on market by the status card (ListingStatsCard.tsx, its
          `market.days` line, the same listingMarketLine reader), the offer count by SellerOfferCard (rendered below with
          `total={offerSummary.total}`). With no offers the row was one tile in a two-column grid, its right half empty. */}

      {/* Agent Next Actions — transparency for seller */}
      {milestones.filter((m: any) => m.status === 'pending').length > 0 && (
        <Card>
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
              Your Agent Is Working On
            </p>
            {milestones.filter((m: any) => m.status === 'pending').slice(0, 3).map((m: any) => (
              <div key={m.id} className="flex items-center gap-2 text-sm py-1">
                <div className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                <span className="text-foreground">{plainLabel(STAGE_LABEL, m.milestone_name)}</span>
              </div>
            ))}
            <div className="mt-3">
              <Button size="sm" variant="outline" asChild>
                <Link href={`/portal/${contactId}/journey`}>
                  View Full Timeline
                  <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 2. SHOWING ACTIVITY STRIP — once there is a showing to count (the status card above already says 0 showings) */}
      {context.listing && showingStats.total > 0 && (
        <ShowingActivityStrip
          thisWeek={showingStats.thisWeek}
          total={showingStats.total}
          avgRating={showingStats.avgRating}
          ratingUnavailable={showingStats.ratingUnavailable}
          contactId={contactId}
        />
      )}

      {/* SHOWING INTELLIGENCE — from getShowingInsights */}
      {context.listing && showingInsights && totalSentimentCount > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <BarChart3 className="h-4 w-4" />
              Showing Intelligence
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Sentiment breakdown */}
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                Buyer Feedback Sentiment
              </p>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2 rounded-lg bg-green-50 border border-green-100">
                  <ThumbsUp className="h-4 w-4 text-green-600 mx-auto mb-1" />
                  <p className="text-lg font-semibold text-green-700">
                    {sentimentBreakdown!.positive}
                  </p>
                  <p className="text-xs text-green-700">Positive</p>
                </div>
                <div className="p-2 rounded-lg bg-amber-50 border border-amber-100">
                  <Minus className="h-4 w-4 text-amber-600 mx-auto mb-1" />
                  <p className="text-lg font-semibold text-amber-700">
                    {sentimentBreakdown!.neutral}
                  </p>
                  <p className="text-xs text-amber-700">Neutral</p>
                </div>
                <div className="p-2 rounded-lg bg-red-50 border border-red-100">
                  <ThumbsDown className="h-4 w-4 text-red-600 mx-auto mb-1" />
                  <p className="text-lg font-semibold text-red-700">
                    {sentimentBreakdown!.negative}
                  </p>
                  <p className="text-xs text-red-600">Needs Attention</p>
                </div>
              </div>
            </div>

            {/* Weekly trend mini-chart */}
            {showingInsights.weeklyStats.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                  Weekly Showing Activity
                </p>
                <div className="flex items-end gap-1 h-10">
                  {showingInsights.weeklyStats.map((wk, i) => {
                    const maxCount = Math.max(...showingInsights.weeklyStats.map((w) => w.count), 1)
                    const heightPct = wk.count === 0 ? 4 : Math.max(10, (wk.count / maxCount) * 100)
                    return (
                      <div
                        key={i}
                        className="flex-1 bg-emerald-200 rounded-sm"
                        style={{ height: `${heightPct}%` }}
                        title={`${wk.week}: ${wk.count} showing${wk.count !== 1 ? "s" : ""}`}
                      />
                    )
                  })}
                </div>
                <p className="text-xs text-muted-foreground mt-1">Last 8 weeks</p>
              </div>
            )}

            <div className="flex justify-end">
              <Button variant="ghost" size="sm" asChild>
                <Link href={`/portal/${contactId}/insights`}>
                  Full Insights
                  <ArrowRight className="h-4 w-4 ml-1" />
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Main Content Grid — each card only when it has something (owner ruling above) */}
      {(hasFeedback || hasOffers || hasMarketPosition) && (
      <div className={`grid gap-6 ${rowCols(mainCount)}`.trim()}>
        {/* 3. SHOWING FEEDBACK SUMMARY */}
        {hasFeedback && (
        <ShowingFeedbackCard
          feedback={recentFeedback}
          contactId={contactId}
        />
        )}

        {/* 4. OFFER STATUS CARD */}
        {hasOffers && (
        <SellerOfferCard
          total={offerSummary.total}
          highest={offerSummary.highest}
          accepted={offerSummary.accepted}
          pending={offerSummary.pending}
          contactId={contactId}
          listPrice={context.listing?.list_price}
        />
        )}

        {/* 7. MARKET POSITION CARD */}
        {hasMarketPosition && (
        <MarketPositionCard
          report={marketPosition.report}
          comparison={marketPosition.comparison}
          listPrice={context.listing?.list_price ?? null}
        />
        )}
      </div>
      )}
      {context.listing && quietSections.length > 0 && (
        <p className="text-sm text-muted-foreground" data-quiet-sections="">
          Nothing new yet in {sayList(quietSections)} — each appears here as soon as it arrives.
        </p>
      )}
      {unreadSections.length > 0 && (
        <p role="status" className="text-sm text-amber-700" data-unread-sections="">
          We couldn&apos;t load your {sayList(unreadSections)} just now. Nothing was changed — reload the page to try again.
        </p>
      )}

      {/* 5. MILESTONE PROGRESS BAR */}
      {context.transactionId && milestones.length > 0 && (
        <MilestoneProgressBar
          milestones={milestones}
          contactId={contactId}
          labelMap={SELLER_MILESTONE_LABELS}
        />
      )}

      {/* 6. DEAL TEAM CARD */}
      {/* gap-0: the header's own pb-3 separates it from the list; the card's gap-6 on top of it drew a ~36 px empty band (XB). */}
      <DealTeamCard
        primaryAgent={primaryAgent}
        teamMembers={dealTeamMembers as any}
        variant="full"
        className="gap-0"
      />

      {/* Bottom Row — auto-fit: as many equal columns as cards actually render (each at least 18rem), so one card spans the row and
          two split it, whatever the vendor toolkit decides to draw (lane AB; the same rule as rowCols above). */}
      <div className="grid gap-6 md:grid-cols-[repeat(auto-fit,minmax(18rem,1fr))]" data-seller-bottom-row="">
        {/* 8. MESSAGES PREVIEW — only when there is a message (owner ruling above) */}
        {hasMessages && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <MessageSquare className="h-4 w-4" />
                Messages
                {/* The count in words: unread messages from the agent (lane AB). */}
                {unreadMessageCount > 0 && (
                  <Badge variant="destructive" className="ml-1" data-unread-agent-messages={unreadMessageCount}>{unreadMessageCount} new</Badge>
                )}
              </CardTitle>
              <Button variant="ghost" size="sm" asChild>
                <Link href={`/portal/${contactId}/messages`}>
                  View All
                  <ArrowRight className="h-4 w-4 ml-1" />
                </Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {messages.slice(0, 2).map((msg: any) => (
                <div key={msg.id} className="p-2 rounded-lg bg-muted/50">
                  <p className="text-sm line-clamp-2">
                    {msg.body?.substring(0, 80)}{msg.body?.length > 80 ? "..." : ""}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {new Date(msg.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                  </p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
        )}

        {/* TOMBSTONE (wave 159 round QZ, lane FQ3): the "Seller Resources" card (~400 px tall for one sentence and one link) was
            removed; its link survives as "Seller guides" in the Quick links card below (same /learn route, the same
            completed-lessons wording). The guide itself renders at the end of the page (MilestoneEducationPanel). */}

        {/* 10a. VENDOR TOOLKIT — persona+stage-filtered marketplace preview. Titled by the LISTING's stage: the prep team
                  (stagers, photographers, cleaners — no lender or title company) before the home is listed, the sale team
                  once it is (portal-facts.ts sellerVendorTeam). */}
        {/* The page's ONE stage (sellerListingStage above), not the listing row's own status: with an accepted offer in escrow the
            row can still read "active", and the card said "while your home is on the market" (lane YA). */}
        {/* excludeVendorIds: a pro already on this deal is shown once, under "Active Vendor Team" with its status (lane AB). */}
        <ContactVendorToolkitCard contactId={contactId} portalView="seller" listingStatus={listingStatus} className="gap-0" excludeVendorIds={engagedVendorIds} />

        {/* 10b. ACTIVE VENDOR ASSIGNMENTS — pros already engaged on this
                  listing/transaction (assignment-status focused). Shown when
                  someone is assigned, or when the read FAILED (it says so). */}
        {showVendorAssignments && (
        <Card className="gap-0">
          {/* gap-0: the card's own gap-6 under the header's pb-3 drew a ~36 px empty band above the first vendor (lane YA). */}
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <Briefcase className="h-4 w-4" />
                Active Vendor Team
              </CardTitle>
              <Button variant="ghost" size="sm" asChild>
                <Link href={`/portal/${contactId}/vendors`}>
                  View All
                  <ArrowRight className="h-4 w-4 ml-1" />
                </Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {vendorError ? (
              <p className="text-sm text-muted-foreground text-center py-4">
                We could not load your vendors just now. Your agent can confirm who is on this deal.
              </p>
            ) : (
              <div className="space-y-2">
                {vendorAssignments.slice(0, 3).map((va: any) => (
                  <div key={va.id} className="flex items-center justify-between p-2 rounded-lg border">
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate">{va.vendor?.business_name || "Vendor"}</p>
                      {/* The stored category through THE one label function (lane YA: it printed "lender", "title" beside the
                          listing team's "Lender", "Title company"). */}
                      <p className="text-xs text-muted-foreground">{plainLabel(VENDOR_CATEGORY_LABELS, va.vendor?.vendor_type || va.assignment_type, "Service")}</p>
                    </div>
                    <Badge variant="secondary">{plainLabel(STATUS_LABEL, va.status)}</Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        )}
      </div>

      {/* 11. QUICK LINKS — headed, and only to pages that have something: "View Showing Feedback" once there is a showing or
           feedback, "See Offers" once an offer exists (wave 159 round QZ, lane FQ3: two of six links led to empty pages). */}
      {/* py-0: the content's py-4 is the padding (the card's own py-6 on top of it drew a ~40 px band above the heading — lane YA). */}
      <Card data-quick-links="" className="py-0">
        <CardContent className="py-4 space-y-3">
          <h2 className="text-sm font-semibold text-foreground">Quick links</h2>
          <div className="flex flex-wrap gap-3">
            {showFeedbackLink && (
              <Button variant="outline" asChild>
                <Link href={`/portal/${contactId}/insights`}>
                  <Eye className="h-4 w-4 mr-2" />
                  View Showing Feedback
                </Link>
              </Button>
            )}
            {hasOffers && (
              <Button variant="outline" asChild>
                <Link href={`/portal/${contactId}/offers`}>
                  <FileText className="h-4 w-4 mr-2" />
                  See Offers
                </Link>
              </Button>
            )}
            {/* With an accepted offer the "Questions about your sale" card above is the page's one door to Messages — the survivor is
                its "Ask about the contract or closing" link, app/portal/[contactId]/components/ClientActionCard.tsx:164; this link said
                the same thing again a screen lower (lane AB — the reviewer counted four places to ask). Otherwise the request card holds
                no Messages link, so it stays. */}
            {!acceptedOffer && (
              <Button variant="outline" asChild>
                <Link href={`/portal/${contactId}/messages`}>
                  <MessageSquare className="h-4 w-4 mr-2" />
                  Message your agent
                </Link>
              </Button>
            )}
            <Button variant="outline" asChild>
              <Link href={`/portal/${contactId}/documents`}>
                <FileText className="h-4 w-4 mr-2" />
                View Documents
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href={`/portal/${contactId}/calculators`}>
                <Calculator className="h-4 w-4 mr-2" />
                Estimate my net
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href={`/portal/${contactId}/learn`}>
                <BookOpen className="h-4 w-4 mr-2" />
                {hasCompletedLessons ? "Continue your seller guides" : "Seller guides"}
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 12. SHARE MY HOME — social posts about this listing pushed by agent */}
      {context.listing?.id && (
        <ShareMyHomeCard
          listingId={context.listing.id}
          listingAddress={context.listing.address ?? "your home"}
          contactId={contactId}
        />
      )}

      {/* 13. EDUCATION — after the facts, not before them (wave 159 round QZ, lane FE). The seller's guide keeps its focus
           list and folds the glossary behind "Words you will hear" (PortalPersonaGuide); milestone-gated lessons unlock as the
           listing moves through stages (listing_live → first_showing → offer_received → under_contract → closing_prep) and
           the panel hides on empty. */}
      <MilestoneEducationPanel contactId={contactId} view="seller" />
      <EducationTutorCard contactId={contactId} />
    </div>
  )
}
