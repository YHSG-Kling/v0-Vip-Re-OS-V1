import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { readListingPrivateTerms } from "@/lib/auth/agent-work-oversight"
import { notFound } from "next/navigation"
import { resolveAgentId } from "@/lib/kernel/agent-identity"
import {
  resolveShowingMode,
  getShowingRequests,
  getListingShowings,
  getShowingAnalytics,
  getShowingFeedbackCards,
} from "@/app/actions/seller-showings"
import { getAIShowingInsights } from "@/app/actions/ai-showing-management"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import ShowingsClient from "./showings-client"
import { SellerSentimentPanel } from "./seller-sentiment-panel"
import { ShowingIntelligenceCard } from "./showings-client" // MOVED from ./showing-intelligence-card.tsx (wave 159 QZ lane FK, import budget)

interface Props {
  params: Promise<{ id: string }>
}

export default async function ShowingsPage({ params }: Props) {
  const { id: listingId } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) notFound()

  const { data: userRow } = await supabase
    .from("users")
    .select("brokerage_id")
    .eq("id", user.id)
    .maybeSingle()

  const brokerageId = userRow?.brokerage_id
  if (!brokerageId) notFound()

  const { data: listing } = await supabase
    .from("listings")
    .select("id, address, city, state, agent_id, lifecycle_stage")
    .eq("id", listingId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  if (!listing) notFound()

  // showing_instructions is a PRIVATE TERM of the listing (OWNER SQL m1388, R2E-04): read through the ONE reach rule on the
  // service client, after the session gate above (lib/auth/agent-work-oversight.ts readListingPrivateTerms). Withheld or
  // unreadable reads as null — the page names no instructions it may not show.
  const privateTerms = await readListingPrivateTerms(createServiceClient(), { userId: user.id, brokerageId }, [listing.id])
  const showingInstructions = privateTerms.ok ? privateTerms.terms.get(listing.id)?.showing_instructions ?? null : null

  // Resolve agent ID - use listing's agent_id or resolve from current user
  const agentUserId = listing.agent_id ?? await resolveAgentId(supabase, user.id)
  if (!agentUserId) notFound()

  // Resolve agentId for insights. WAVE 159 round QZ (lane FE, measured on the running app): this card was fed the SIGNED-IN
  // agent's whole book for 30 days on a single-listing page. It reads THIS listing's showings now — under the listing's own
  // agent (the action's one reach rule decides whether this seat may read that agent's book; a refusal renders as
  // "unavailable", never as "nothing yet") and scoped by listing_id inside the session tenant.
  const { agentId } = await getAgentContext()
  const insightsAgentId = listing.agent_id ?? agentId ?? ""
  const thirtyDaysAgo = new Date(Date.now() - 30*24*60*60*1000).toISOString().split('T')[0]
  const today = new Date().toISOString().split('T')[0]

  const [mode, requests, showings, analytics, feedbackCards, insightsResult] = await Promise.all([
    resolveShowingMode({ listingId, agentUserId, brokerageId }),
    getShowingRequests(listingId),
    getListingShowings(listingId),
    getShowingAnalytics(listingId),
    getShowingFeedbackCards(listingId),
    getAIShowingInsights(insightsAgentId, { start: thirtyDaysAgo, end: today }, { listingId }),
  ])

  // Both AI cards render INSIDE ShowingsClient's padded layout, below the title (they sat above it, flush to the screen edges
  // — wave 159 round QZ, lane FE). The card states a failed read as a failure (ShowingIntelligenceCard, showings-client.tsx).
  return (
    <ShowingsClient
      listing={{ ...listing, showing_instructions: showingInstructions }}
      brokerageId={brokerageId}
      agentUserId={agentUserId}
      mode={mode}
      initialRequests={requests.requests ?? []}
      initialShowings={showings.showings ?? []}
      analytics={analytics}
      feedbackCards={feedbackCards}
      intelligence={
        <>
          <ShowingIntelligenceCard result={insightsResult} listingId={listingId} windowDays={30} />
          {/* On-demand seller sentiment. The action behind it re-checks the
              caller's brokerage against the listing's; this page has already done
              the same, but the gate lives in the action, not here. */}
          <SellerSentimentPanel listingId={listingId} />
        </>
      }
    />
  )
}
