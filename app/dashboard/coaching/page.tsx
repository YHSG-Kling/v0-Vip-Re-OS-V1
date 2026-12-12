import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { CoachingDashboardClient } from "./coaching-dashboard-client"
import { getBuyerCoaching } from "@/lib/intelligence/coaching-engine"
// Weekly Report card is now fed by the OUTCOME-BASED agent-coaching loop (single source
// of truth). getAgentWeeklyReport returns the exact dashboard shape the retired
// getLatestWeeklyReport did ({overall_score, headline, wins, gaps, ...id, created_at}).
import { getAgentWeeklyReport, listMyCoachingMoments, listClientsSharedWithMe } from "@/lib/kernel/agent-coaching"
import { MentorSharePanel, MyArticlesPanel, SharedWithMePanel } from "./coaching-extras"
import { createServiceClient } from "@/lib/supabase/service"
import { getSellerCoaching } from "@/lib/seller-coaching/coaching-generator"
// Call-behaviour tips derived from the last 7 days of call_coaching_insights
// (them-first score, talk/listen ratio). Distinct from the per-call insight list
// on /dashboard/voice/isa: this is the aggregate pattern across the week.
import { getCoachingTips } from "@/app/actions/assistant"
import { byPriorityDesc } from "@/lib/kernel/priority-rank"

export const dynamic = "force-dynamic"

export const metadata = {
  title: "Coaching | Dashboard",
  description: "AI-powered strategic coaching and playbooks",
}

export default async function CoachingPage() {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect("/login")
  }

  const { agentId: rawAgentId, brokerageId: rawBrokerageId } = await getAgentContext()
  const agentId = rawAgentId ?? ""
  const brokerageId = rawBrokerageId ?? ""

  // Fetch data in parallel
  const [
    weeklyReportResult,
    buyerContactsResult,
    activeListingsResult,
    interventionsResult,
    suggestionsResult,
    coachingTipsResult,
  ] = await Promise.all([
    getAgentWeeklyReport(agentId),
    supabase
      .from("contacts")
      .select("id, first_name, last_name, buyer_stage, contact_persona")
      .eq("agent_id", agentId)
      .not("buyer_stage", "is", null)
      .order("updated_at", { ascending: false })
      .limit(10),
    supabase
      .from("listings")
      .select("id, property_address:address, lifecycle_stage, seller:seller_contact_id(contact_persona)")
      .eq("agent_id", agentId)
      .eq("status", "active")
      .order("updated_at", { ascending: false })
      .limit(10),
    supabase
      .from("proactive_interventions")
      .select("*")
      .eq("brokerage_id", brokerageId)
      .eq("resolved", false)
      .order("severity", { ascending: true }) // critical first
      .order("created_at", { ascending: false })
      .limit(10),
    // priority is TEXT (low|medium|high): an SQL ORDER BY sorts it alphabetically
    // and put `high` last. Secondary created_at order stays; over-fetch here,
    // rank in code below (lib/kernel/priority-rank.ts), slice to 5.
    supabase
      .from("smart_assistant_suggestions")
      .select("*")
      .eq("agent_id", agentId)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(50),
    // agents.id class — call_coaching_insights.agent_id is filtered with exactly
    // this id on /dashboard/voice/isa, and getAgentContext() is the same source.
    getCoachingTips(agentId),
  ])

  const buyerContacts = buyerContactsResult.data || []
  const activeListings = activeListingsResult.data || []
  const interventions = interventionsResult.data || []
  const suggestions = [...(suggestionsResult.data || [])].sort(byPriorityDesc).slice(0, 5)

  // Fetch coaching content for each buyer and seller
  const buyerCoachingPromises = buyerContacts.map(async (contact) => {
    const coaching = await getBuyerCoaching(
      contact.buyer_stage ?? "",
      contact.contact_persona as any,
      brokerageId
    )
    return { contact, coaching }
  })

  const sellerCoachingPromises = activeListings.map(async (listing) => {
    // seller persona lives on the seller CONTACT (PostgREST embed → array); strip the
    // embed off the listing object so it matches the downstream SellerCoachingItem shape.
    const sellerEmbed = (listing as any).seller
    const sellerPersona = (Array.isArray(sellerEmbed) ? sellerEmbed[0] : sellerEmbed)?.contact_persona ?? null
    const { seller: _omit, ...listingRow } = listing as any
    const coaching = await getSellerCoaching(
      listingRow.lifecycle_stage ?? "pre_listing",
      sellerPersona as any,
      brokerageId
    )
    return { listing: listingRow, coaching }
  })

  // WAVE 159 (Y4, addendum §2B): this agent's own teachable moments — tenant and person from the SESSION above.
  const moments = brokerageId
    ? await listMyCoachingMoments(createServiceClient(), { brokerageId, userId: user.id })
    : []

  // The agent's own clients (for the mentor share), what is shared WITH them as a mentor, and their own articles. All three are
  // read for the SESSION user in the SESSION tenant; none carries another person's record.
  const service = createServiceClient()
  type OwnContact = { id: string; first_name: string | null; last_name: string | null }
  type OwnArticle = { id: string; title: string; summary: string | null; body: string | null; status: string; team_id: string | null }
  let ownContactRows: OwnContact[] = []
  let myArticleRows: OwnArticle[] = []
  let sharedWithMe: Awaited<ReturnType<typeof listClientsSharedWithMe>> = []
  if (brokerageId) {
    if (agentId) {
      const { data } = await service.from("contacts").select("id, first_name, last_name").eq("brokerage_id", brokerageId).eq("agent_id", agentId).is("deleted_at", null).order("updated_at", { ascending: false }).limit(25)
      ownContactRows = (data ?? []) as OwnContact[]
    }
    sharedWithMe = await listClientsSharedWithMe(service, { brokerageId, mentorUserId: user.id })
    const { data: arts } = await service.from("learning_modules").select("id, title, summary, body, status, team_id").eq("brokerage_id", brokerageId).eq("authored_by", user.id).order("updated_at", { ascending: false }).limit(20)
    myArticleRows = (arts ?? []) as OwnArticle[]
  }
  const ownContacts = ownContactRows.map((c) => ({ id: c.id, name: [c.first_name, c.last_name].filter(Boolean).join(" ") || "Client" }))
  const shareable = moments.filter((m) => m.state === "accepted" && m.mentor).map((m) => ({ momentId: m.momentId, label: m.label, mentorName: m.mentor!.name }))
  const myArticles = myArticleRows.map((a) => ({ id: a.id, title: a.title, summary: a.summary, body: a.body, status: a.status, teamScoped: !!a.team_id }))

  const [buyerCoachingResults, sellerCoachingResults] = await Promise.all([
    Promise.all(buyerCoachingPromises),
    Promise.all(sellerCoachingPromises),
  ])

  return (
    <>
    <CoachingDashboardClient
      agentId={agentId}
      brokerageId={brokerageId}
      userId={user.id}
      weeklyReport={weeklyReportResult}
      buyerCoaching={buyerCoachingResults}
      sellerCoaching={sellerCoachingResults}
      interventions={interventions}
      suggestions={suggestions}
      callCoachingTips={coachingTipsResult?.tips ?? []}
      moments={moments}
    />
    <div className="mx-auto flex max-w-5xl flex-col gap-6 px-6 pb-10">
      <MentorSharePanel moments={shareable} contacts={ownContacts} />
      <SharedWithMePanel items={sharedWithMe} />
      <MyArticlesPanel articles={myArticles} />
    </div>
    </>
  )
}
