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
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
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
    .select("brokerage_id, user_type")
    .eq("id", user.id)
    .maybeSingle()

  const brokerageId = userRow?.brokerage_id
  if (!brokerageId) notFound()
  // Who the AI-off line tells to act (lib/ai/ai-error.ts aiOffNotice): an agent asks their broker, a tenant admin asks support.
  const viewerIsTenantAdmin = TENANT_ADMIN_USER_TYPES.has(String((userRow as { user_type?: string | null } | null)?.user_type ?? "").toLowerCase())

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
  // Is an AI model reachable at all? The same test the listings and deals pages make (a model call without the gateway key
  // throws "AI_GATEWAY_API_KEY is not configured"). WAVE 159 round QZ (lane FR-D): with no key the insights card printed
  // "unavailable right now" — a missing setup read as a passing outage — and every render logged the failed call. Without a
  // key the call is not made and the card says the feature is not set up, with the next step.
  const aiConfigured = !!process.env.AI_GATEWAY_API_KEY

  const [mode, requests, showings, analytics, feedbackCards, insightsResult] = await Promise.all([
    resolveShowingMode({ listingId, agentUserId, brokerageId }),
    getShowingRequests(listingId),
    getListingShowings(listingId),
    getShowingAnalytics(listingId),
    getShowingFeedbackCards(listingId),
    aiConfigured ? getAIShowingInsights(insightsAgentId, { start: thirtyDaysAgo, end: today }, { listingId }) : null,
  ])
  const sentimentWindow = sentimentWindowFacts(showings.success ? showings.showings ?? [] : null)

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
      // With no AI model the card is only a setup line — it folds into the page's setup note.
      setupNote={aiConfigured ? undefined : <ShowingIntelligenceCard result={null} listingId={listingId} aiConfigured={false} viewerIsTenantAdmin={viewerIsTenantAdmin} />}
      intelligence={
        <>
          {aiConfigured && <ShowingIntelligenceCard result={insightsResult} listingId={listingId} windowDays={30} aiConfigured={aiConfigured} viewerIsTenantAdmin={viewerIsTenantAdmin} />}
          {/* On-demand seller sentiment. The action behind it re-checks the
              caller's brokerage against the listing's; this page has already done
              the same, but the gate lives in the action, not here. It needs no AI
              model (ratings, counts and keyword themes without one), so it stays
              when AI is not set up — it is offered only when its window holds feedback. */}
          <SellerSentimentPanel
            listingId={listingId}
            aiConfigured={aiConfigured}
            feedbackInWindow={sentimentWindow.feedbackInWindow}
            awaitingFeedbackAt={sentimentWindow.awaitingFeedbackAt}
            className={aiConfigured ? undefined : "lg:col-span-2"}
          />
        </>
      }
    />
  )
}

/**
 * PURE. What the seller-sentiment summary's 7-day window holds, read from the showings this page already loaded — the SAME
 * window the builder reads (lib/listings/showing-sentiment.ts buildShowingSentimentSummary: showings whose scheduled_at is in
 * the last 7 days, and the showing_feedback rows under them). WAVE 159 round QZ (lane FR-D): "Build summary" was offered
 * beside "1 completed showing, no feedback collected yet" — a summary of feedback the page itself said did not exist.
 * `awaitingFeedbackAt` is the latest completed showing with no feedback (the one to collect on first). A refused read
 * (`null`) is UNKNOWN, not zero: the button then stays offered and the action's own gate answers.
 */
function sentimentWindowFacts(
  rows: Array<{ scheduled_at?: string | null; status?: string | null; showing_feedback?: unknown }> | null,
  now: number = Date.now(),
): { feedbackInWindow: number | null; awaitingFeedbackAt: string | null } {
  if (!rows) return { feedbackInWindow: null, awaitingFeedbackAt: null }
  const start = now - 7 * 86_400_000
  const feedbackOf = (r: { showing_feedback?: unknown }) => (Array.isArray(r.showing_feedback) ? r.showing_feedback.length : r.showing_feedback ? 1 : 0)
  let feedbackInWindow = 0
  let awaitingFeedbackAt: string | null = null
  for (const r of rows) {
    const t = r.scheduled_at ? Date.parse(r.scheduled_at) : NaN
    if (Number.isFinite(t) && t >= start && t <= now) feedbackInWindow += feedbackOf(r)
    if (r.status === "completed" && feedbackOf(r) === 0 && r.scheduled_at && Number.isFinite(t) && (!awaitingFeedbackAt || t > Date.parse(awaitingFeedbackAt))) awaitingFeedbackAt = r.scheduled_at
  }
  return { feedbackInWindow, awaitingFeedbackAt }
}
