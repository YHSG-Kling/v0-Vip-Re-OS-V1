import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { CoachingDashboardClient } from "./coaching-dashboard-client"
// WAVE 159 round Z (lane ZD3, punch list P14 — the CLAUDE.md §6 same-name pair). Two exports are called getBuyerCoaching: the
// survivor engine (lib/intelligence/coaching-engine.ts:53, positional stage/persona/brokerage) and the session DOOR in front of it
// (app/actions/buyer-coaching.ts:36, a contact id). They are one function in two layers, and this page was the only app/ caller that
// skipped the door: it reached the engine directly, so a cache miss paid for a model call with no staff gate, no requesting user on
// the AI cost row, and no receipt. TOMBSTONE: the direct engine import that stood here is removed; the page now goes through the
// door (gate → receipt → survivor), the same path the CRM contact card takes. The engine is the survivor and keeps its name.
import { getBuyerCoaching } from "@/app/actions/buyer-coaching"
import { withCoachingViewReceipt } from "@/lib/intelligence/coaching-view"
// Weekly Report card is now fed by the OUTCOME-BASED agent-coaching loop (single source
// of truth). getAgentWeeklyReport returns the exact dashboard shape the retired
// getLatestWeeklyReport did ({overall_score, headline, wins, gaps, ...id, created_at}).
import { getAgentWeeklyReport, listMyCoachingMoments, listClientsSharedWithMe, listTeamCoachingMoments } from "@/lib/kernel/agent-coaching"
import { MentorSharePanel, MyArticlesPanel, SharedWithMePanel } from "./coaching-extras"
import { createServiceClient } from "@/lib/supabase/service"
import { getSellerCoaching } from "@/lib/seller-coaching/coaching-generator"
// Call-behaviour tips derived from the last 7 days of call_coaching_insights
// (them-first score, talk/listen ratio). Distinct from the per-call insight list
// on /dashboard/voice/isa: this is the aggregate pattern across the week.
import { getCoachingTips } from "@/app/actions/assistant"
import { byPriorityDesc } from "@/lib/kernel/priority-rank"
// The ONE AI-off line and who can turn AI on (wave 159 round QZ, lane FR-C).
import { aiOffNotice, AI_OFF_SUPPORT_HREF } from "@/lib/ai/ai-error"
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"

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
      // Over-fetch: the brokerage's rows are narrowed to this agent's own deals below, then cut to 10.
      .limit(50),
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
  // THE AGENT'S OWN DEALS ONLY (wave 159 round QZ, integrator, from lane UB's note). proactive_interventions' one policy
  // (brok_proactive_interventions, live 2026-12-24) admits every row of the brokerage, and this read asked for nothing
  // narrower — so an agent's coaching page listed other agents' at-risk deals under "No deal needs you to step in"'s card,
  // with a "Mark resolved" on each. Narrowed exactly as the agent's action queue already narrows the same table
  // (lib/agent-action-queue/composer.ts fetchDealHealthActions: transactions.agent_id = agents.id). A refused read of
  // either table is said on the card (interventionsUnread), never shown as "nothing needs you".
  let interventions: NonNullable<typeof interventionsResult.data> = []
  let interventionsUnread = false
  if (interventionsResult.error) {
    interventionsUnread = true
    console.error("[coaching] interventions not read:", interventionsResult.error.message)
  } else if (agentId && (interventionsResult.data ?? []).length > 0) {
    const rows = interventionsResult.data ?? []
    const txnIds = [...new Set(rows.map((r: { transaction_id?: string | null }) => r.transaction_id).filter((v): v is string => !!v))]
    const { data: ownTxns, error: ownTxnsError } = txnIds.length
      ? await supabase.from("transactions").select("id").in("id", txnIds).eq("agent_id", agentId)
      : { data: [] as { id: string }[], error: null }
    if (ownTxnsError) {
      interventionsUnread = true
      console.error("[coaching] intervention deals not read:", ownTxnsError.message)
    } else {
      const own = new Set((ownTxns ?? []).map((t: { id: string }) => t.id))
      interventions = rows.filter((r: { transaction_id?: string | null }) => !!r.transaction_id && own.has(r.transaction_id)).slice(0, 10)
    }
  }
  const suggestions = [...(suggestionsResult.data || [])].sort(byPriorityDesc).slice(0, 5)

  // Fetch coaching content for each buyer and seller
  // Through the session door (see the tombstone at the import): the tenant, the staff gate and the receipt are the door's. A card the
  // door refuses is left off and COUNTED (buyerCoachingUnread below — a number, no name or id), never filled with a stand-in.
  const buyerCoachingPromises = () => buyerContacts.map(async (contact) => {
    const r = await getBuyerCoaching({ contactId: contact.id })
    if (!r.success || !r.coaching) {
      console.error("[coaching] buyer card not loaded:", r.error ?? "no coaching returned")
      return null
    }
    const c = r.coaching
    return {
      contact,
      coaching: {
        coaching_headline: c.coaching_headline,
        suggested_talking_points: c.suggested_talking_points,
        common_objections: c.common_objections,
        next_action_prompt: c.next_action_prompt ?? "",
        success_signals: c.success_signals,
        risk_signals: c.risk_signals,
      },
    }
  })

  const sellerCoachingPromises = () => activeListings.map(async (listing) => {
    // seller persona lives on the seller CONTACT (PostgREST embed → array); strip the
    // embed off the listing object so it matches the downstream SellerCoachingItem shape.
    const sellerEmbed = (listing as any).seller
    const sellerPersona = (Array.isArray(sellerEmbed) ? sellerEmbed[0] : sellerEmbed)?.contact_persona ?? null
    const { seller: _omit, ...listingRow } = listing as any
    // WAVE 159 round QZ (lane FR-C): a seller card that cannot be written (a model call that failed) is left off and COUNTED,
    // as the buyer cards are — it used to THROW out of the page and take every section with it to the error screen.
    try {
      const coaching = await getSellerCoaching(
        listingRow.lifecycle_stage ?? "pre_listing",
        sellerPersona as any,
        brokerageId
      )
      return { listing: listingRow, coaching }
    } catch (err) {
      console.error("[coaching] seller card not loaded:", (err as Error)?.message ?? err)
      return null
    }
  })

  // WAVE 159 (Y4, addendum §2B): this agent's own teachable moments — tenant and person from the SESSION above.
  const moments = brokerageId
    ? await listMyCoachingMoments(createServiceClient(), { brokerageId, userId: user.id })
    : []
  // WAVE 159 round QZ (lane QE, QZ20): a team lead sees the coaching of the agents on the teams they lead (topics and progress,
  // never a client's detail) so they can step in. Anyone who leads no team gets nothing extra.
  const teamCoaching = brokerageId ? await listTeamCoachingMoments(createServiceClient(), { brokerageId, leadUserId: user.id }) : null
  const teamMoments = teamCoaching && (!teamCoaching.ok || teamCoaching.teams > 0) ? (teamCoaching.ok ? { rows: teamCoaching.rows, error: null } : { rows: [], error: teamCoaching.error }) : null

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
  // WAVE 159 round Z (ZD3, P14): the shares that are LIVE right now, so the agent who opened a look can close it early.
  const contactName = new Map(ownContacts.map((c) => [c.id, c.name]))
  const liveShares = moments.flatMap((m) => (m.sharedClients ?? []).map((g) => ({ momentId: m.momentId, contactId: g.contactId, contactName: contactName.get(g.contactId) ?? "A client", mentorName: m.mentor?.name ?? "your mentor", expiresAt: g.expiresAt })))
  const myArticles = myArticleRows.map((a) => ({ id: a.id, title: a.title, summary: a.summary, body: a.body, status: a.status, teamScoped: !!a.team_id }))

  // F7 (wave 160): ONE receipt for this view, naming every card it loads; the door records nothing of its own inside it.
  const viewed = await withCoachingViewReceipt(
    { brokerageId, userId: user.id },
    [...buyerContacts.map((c) => `contact:${c.id}`), ...activeListings.map((l) => `listing:${l.id}`)],
    () => Promise.all([Promise.all(buyerCoachingPromises()), Promise.all(sellerCoachingPromises())]),
  )
  if (!viewed.ok) console.error("[coaching] view not recorded, cards not loaded:", viewed.error)
  // A view that could not be recorded loads nothing, and every card is COUNTED as unread below.
  const [buyerCoachingRows, sellerCoachingRows] = viewed.ok ? viewed.value : [buyerContacts.map(() => null), activeListings.map(() => null)]
  const sellerCoachingResults = sellerCoachingRows.filter((r): r is NonNullable<typeof r> => r !== null)
  const sellerCoachingUnread = sellerCoachingRows.length - sellerCoachingResults.length
  const buyerCoachingResults = buyerCoachingRows.filter((r): r is NonNullable<typeof r> => r !== null)
  // round Z review (C6): the comment above promised a count and nothing counted — the cards the door refused, as a number only
  const buyerCoachingUnread = buyerCoachingRows.length - buyerCoachingResults.length
  // supabase-js RESOLVES a refused read (CLAUDE.md §3): a refused buyer list is said on the page, never shown as an empty pipeline
  if (buyerContactsResult.error) console.error("[coaching] buyer list not read:", buyerContactsResult.error.message)
  const buyerListUnread = !!buyerContactsResult.error

  // AI OFF IS SAID, ONCE, AND THE PAGE STILL RENDERS (wave 159 round QZ, lane FR-C). With no AI provider the playbooks are the
  // static ones (the coaching engines no longer call — or throw — without a provider) and the page says so in one plain line
  // that names who can turn it on: an agent asks their broker; a tenant admin asks support. Role and brokerage name are the
  // SESSION's own rows; a refused read only drops the name ("your brokerage") and the support link — never the notice.
  // WHAT IS OFF, EXACTLY (wave 159 round QZ pass 7, lane UB — the review: "AI coaching is turned off" stood over a live report
  // button, an "AI Insights" tab and call notes). With no AI_GATEWAY_API_KEY every model call throws (lib/ai/generate.ts
  // resolveGatewayModel, lib/ai/models.ts), and on this page three things call one: refreshing a stage playbook
  // (lib/intelligence/coaching-engine.ts, lib/seller-coaching/coaching-generator.ts — the playbook on file or the standard one
  // is served instead), goal coaching (app/actions/ai-agent-goals.ts aiCoachGoalProgress — refused), and the analysis of a call or
  // conversation that feeds Call Behavior and the insights tab (lib/voice/call-analysis.ts, app/actions/ai-voice-transcription.ts,
  // app/actions/ai-predictions.ts analyzeConversation — no new notes). The Weekly Report calls none
  // (lib/kernel/agent-coaching.ts runAgentCoachingForAgent), so it is not named and its button stays live.
  let aiOff: { line: string; supportHref: string | null } | null = null
  if (!process.env.AI_GATEWAY_API_KEY) {
    const [{ data: me }, { data: firm }] = await Promise.all([
      service.from("users").select("user_type").eq("id", user.id).maybeSingle(),
      brokerageId ? service.from("brokerages").select("name").eq("id", brokerageId).maybeSingle() : Promise.resolve({ data: null }),
    ])
    const viewerIsTenantAdmin = TENANT_ADMIN_USER_TYPES.has(String((me as { user_type?: string | null } | null)?.user_type ?? "").toLowerCase())
    aiOff = {
      line: aiOffNotice("AI playbook updates, goal coaching and conversation analysis", { plural: true, brokerageName: (firm as { name?: string | null } | null)?.name ?? null, viewerIsTenantAdmin }),
      supportHref: viewerIsTenantAdmin ? AI_OFF_SUPPORT_HREF : null,
    }
  }

  // THE OPEN TASK ON EACH FINDING'S DEAL, ITS TENSE WORKED OUT NOW (wave 159 round QZ pass 9, lane XA — the review: the card said
  // "Your open task … covers this — due Dec 24" on Dec 25, and never that the task was overdue). A finding is written once
  // (app/api/cron/deal-health-scan/route.ts: the scorer's issues and a model narrative, never a task or its due date), so the step
  // is read here, from the agent's own open task on that deal, and its words come from the briefing's ONE rule
  // (lib/intelligence/daily-briefing-generator.ts taskDueWords / isTaskOverdue) on the brokerage's own day (tenantLocalDay, from
  // brokerages.state). Deals are the agent's own (`interventions` is already narrowed above); the tenant is the session's. A refused
  // read leaves the card without the task line — it never invents one.
  const interventionsWithTasks = await (async () => {
    const dealIds = [...new Set(interventions.map((i: { transaction_id?: string | null }) => i.transaction_id).filter((v): v is string => !!v))]
    if (!agentId || !brokerageId || dealIds.length === 0) return interventions
    const [{ taskDueWords, tenantLocalDay, isTaskOverdue }, tasksRes, firmRes] = await Promise.all([
      import("@/lib/intelligence/daily-briefing-generator"),
      supabase.from("tasks").select("id, title, due_date, transaction_id").eq("brokerage_id", brokerageId).eq("assigned_to_agent_id", agentId)
        .in("transaction_id", dealIds).neq("status", "completed").order("due_date", { ascending: true }),
      supabase.from("brokerages").select("state").eq("id", brokerageId).maybeSingle(),
    ])
    if (tasksRes.error) { console.error("[coaching] intervention tasks not read:", tasksRes.error.message); return interventions }
    if (firmRes.error) console.warn("[coaching] brokerage state unreadable — judging due dates on the UTC day:", firmRes.error.message)
    const today = tenantLocalDay(firmRes.error ? null : ((firmRes.data as { state?: string | null } | null)?.state ?? null))
    const firstByDeal = new Map<string, { id: string; title: string; due_date: string | null }>()
    for (const t of (tasksRes.data ?? []) as Array<{ id: string; title: string | null; due_date: string | null; transaction_id: string | null }>) {
      if (t.transaction_id && !firstByDeal.has(t.transaction_id)) firstByDeal.set(t.transaction_id, { id: t.id, title: t.title ?? "Open task", due_date: t.due_date })
    }
    return interventions.map((i) => {
      const t = i.transaction_id ? firstByDeal.get(String(i.transaction_id)) : undefined
      return t ? { ...i, open_task: { id: t.id, title: t.title, due_words: taskDueWords(t.due_date, today), overdue: isTaskOverdue(t.due_date, today) } } : i
    })
  })()

  return (
    <>
    <CoachingDashboardClient
      agentId={agentId}
      brokerageId={brokerageId}
      userId={user.id}
      weeklyReport={weeklyReportResult}
      teamMoments={teamMoments}
      buyerCoaching={buyerCoachingResults}
      buyerCoachingUnread={buyerCoachingUnread}
      buyerListUnread={buyerListUnread}
      sellerCoaching={sellerCoachingResults}
      sellerCoachingUnread={sellerCoachingUnread}
      aiOff={aiOff}
      interventions={interventionsWithTasks}
      interventionsUnread={interventionsUnread}
      suggestions={suggestions}
      callCoachingTips={coachingTipsResult?.tips ?? []}
      moments={moments}
    />
    <div className="flex flex-col gap-6 px-4 pb-10 sm:px-6">
      <MentorSharePanel moments={shareable} contacts={ownContacts} liveShares={liveShares} />
      <SharedWithMePanel items={sharedWithMe} />
      <MyArticlesPanel articles={myArticles} />
    </div>
    </>
  )
}
