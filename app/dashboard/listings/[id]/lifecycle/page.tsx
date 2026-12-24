import { createClient } from "@/lib/supabase/server"
import { resolveUserIdToAgentRecord } from "@/lib/kernel/agent-identity-resolver"
import { notFound, redirect } from "next/navigation"
import { mayUseFeature } from "@/lib/billing/billing-access"
import { getAllStages, getStageDefinition, getEnabledSystemGates } from "@/lib/listing-lifecycle/lifecycle-definitions"
import type { ListingStage } from "@/lib/listing-lifecycle/lifecycle-definitions"
import { StagePipeline }       from "@/app/components/dashboard/listings/lifecycle/stage-pipeline"
import { TasksPanel }           from "@/app/components/dashboard/listings/lifecycle/tasks-panel"
import { StageTimeline }        from "@/app/components/dashboard/listings/lifecycle/stage-timeline"
import { SellerCoachingCard }   from "@/app/components/dashboard/listings/lifecycle/seller-coaching-card"
import { ListingHealthRadarPanel } from "@/app/components/features/listings/listing-health-radar-panel"
import { RESOLVED_HISTORY_LIMIT, RESOLVED_HISTORY_WINDOW_DAYS } from "@/lib/listing-health/resolved-history-bounds"
import { getListingMedia, getVideoProjects } from "@/app/actions/listing-media"
import { getListingTasks } from "@/app/actions/listing-lifecycle"
import { getListingTimeline } from "@/app/actions/listings"
import { getOpenHouseDashboard, getPostEventIntelligence } from "@/app/actions/seller-open-house"
// Imported from their own files, not the launch barrel (../components/launch/index.ts re-exports ten panels; this page renders
// two — the barrel edge made the other eight part of this entry's module graph, scripts/proxy-graph-budget-guard.ts).
import { LaunchReadinessChecklist } from "../components/launch/launch-readiness-checklist"
import { LaunchActionsPanel } from "../components/launch/launch-actions-panel"
import { OpenHousePostEventPanel } from "../components/open-house-post-event-panel"
import { VendorBookingsPanel } from "@/app/dashboard/components/vendor-bookings-panel"
import { VendorBookingButton } from "@/app/components/dashboard/listings/lifecycle/vendor-booking-button"
import { VendorCoordinationPanel } from "@/app/components/dashboard/listings/lifecycle/vendor-coordination-panel"
import { DecisionHistoryPanel } from "@/app/components/dashboard/listings/lifecycle/decision-history-panel"
import { ComingSoonCommandCard } from "@/app/components/dashboard/listings/lifecycle/coming-soon-command-card"
import { PreListingWorkflowPanel } from "@/app/components/dashboard/listings/lifecycle/pre-listing-workflow-panel"
import { RecordEventCard } from "@/app/components/dashboard/listings/lifecycle/record-event-card"
import { ListingIntelligenceCard } from "@/app/components/dashboard/listings/lifecycle/listing-intelligence-card"
import { getListingCopyComplianceGate } from "@/app/actions/ai-listing-intake"
import { MatchingBuyersPanel } from "@/app/components/dashboard/listings/lifecycle/matching-buyers-panel"
import { InvestorBuyboxPreviewCard } from "@/app/components/dashboard/listings/lifecycle/investor-buybox-preview-card"
import { DescriptionApprovalCard } from "@/app/components/dashboard/listings/lifecycle/description-approval-card"
import { PriceReductionSheet } from "../components/price-reduction-sheet"
import { NeighborNotificationCard } from "../components/neighbor-notification-card"
import { ListingPacketPanel } from "@/app/components/dashboard/listings/lifecycle/listing-packet-panel"
import { AiOptimizationPanel, type AiListingOptimizationRow } from "../components/ai-optimization-panel"
import { MlsCheckPanel } from "../components/mls-check-panel"
import { ListingFormsPanel } from "@/app/components/dashboard/listings/lifecycle/listing-forms-panel"
import { resolveTransactionFormsProvider } from "@/lib/kernel/forms"
import { CompletedDocumentsPanel } from "@/app/components/dashboard/listings/lifecycle/completed-documents-panel"
// THE MLS LIVE DATE, ONE READER (wave 143, lane 143A): planned vs verified is decided in compute-dom, never re-derived here.
import { resolveMlsLiveDates, resolveComingSoonWindow } from "@/lib/listings/compute-dom"
import { isListingPubliclyVisible } from "@/lib/listings/listing-status-sync"
import { ArchiveListingControl } from "@/app/components/dashboard/listings/lifecycle/archive-listing-control"
// THE LISTING AGREEMENT'S GOVERNING TERMS + THE COMING SOON ADDRESS RULE (wave 145, lane 145B — owner rulings 1 + 2).
import { governingListingAgreementTerms } from "@/lib/listings/listing-agreement-terms"
import { resolveComingSoonCreativeAddress } from "@/lib/marketing/listing-public-address"
import { ListingAgreementTermsPanel } from "./listing-agreement-terms-panel"
// WAVE 153 (153C + 153B, integrator): compliance review notes / coordinator flags on the listing, and its governed commission terms.
import { CheckCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import Link from "next/link"
import { ensureAgentContextInPlace } from "@/lib/identity/ensure-agent-context"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { isPlatformSuperadminIdentity } from "@/lib/platform/platform-staff-roster"
import { designGalleryHref } from "@/lib/design-studio/gallery-link"

interface PageProps {
  params: Promise<{ id: string }>
}

export default async function ListingLifecyclePage({ params }: PageProps) {
  const { id: listingId } = await params
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")


  // Self-healing identity: provision a missing brokerage/agents row IN PLACE before
  // reading the profile, so an incomplete account renders this page instead of being
  // bounced away (the "bounce" class in the live walkthrough). The redirect below now
  // only fires for an account that genuinely cannot self-provision — a pending
  // brokerage invite, or a staff user whose brokerage comes from their org.
  await ensureAgentContextInPlace()
  const { data: userRow } = await supabase
    .from("users")
    .select("brokerage_id, user_type, platform_role")
    .eq("id", user.id)
    .single()

  if (!userRow?.brokerage_id) redirect("/dashboard/onboarding")

  // Load listing — auth scope: agent=own, team_lead=team, broker/admin=any.
  // Default to the restrictive ("agent") path when user_type is absent.
  let listingQuery = supabase
    .from("listings")
    // The trailing columns feed the listing-intelligence card: public_remarks is
    // the copy the Fair Housing / MLS review reads, the property facts are what
    // the pricing model prices, and dotloop_loop_id is written by two paths and
    // was read by NOTHING for document status.
    // deleted_at (wave 147, lane 147F — ruling 8): this is the AUTHORIZED internal record page, so an archived listing
    // still opens here (history, transactions, reporting) — and it must SAY it is archived (the banner below).
    .select("id, address, city, state, zip, lifecycle_stage, go_live_date, mls_live_date_actual, go_live_confirmed_at, go_live_confirmed_source, mls_live_date_basis, mls_live_timezone, metadata, open_house_marketing_date, open_house_event_date, agent_id, brokerage_id, list_price, seller_contact_id, marketing_tier_id, status, mls_number, mls_link, public_remarks, property_type, bedrooms, bathrooms, sqft, year_built, lot_size, has_pool, dotloop_loop_id, deleted_at")
    .eq("id", listingId)
    .eq("brokerage_id", userRow.brokerage_id)

  if ((userRow.user_type ?? "agent") === "agent") {
    // IDENTITY CLASS. listings.agent_id FKs AGENTS, and user.id is a USERS id —
    // filtering one by the other matches nothing, so an agent could never open
    // the lifecycle page for their own listing. Resolved through the canonical
    // resolver; a caller with no agents row keeps the restrictive path and is
    // given an id that matches nothing on purpose rather than being widened to
    // the whole brokerage.
    const agentRecordId = await resolveUserIdToAgentRecord(user.id, userRow.brokerage_id)
    listingQuery = listingQuery.eq("agent_id", agentRecordId ?? "00000000-0000-0000-0000-000000000000")
  }

  const { data: listing } = await listingQuery.single()
  if (!listing) notFound()

  // Fetch seller contact (needed for closed celebration card + forms pre-fill)
  const sellerContact = listing.seller_contact_id
    ? await supabase
        .from("contacts")
        .select("id, first_name, last_name, contact_type, email")
        .eq("id", listing.seller_contact_id)
        .maybeSingle()
        .then(r => r.data)
    : null

  // TIME IN EACH STAGE (wave 144, lane 144Z): listing_stage_history is written on every stage advance
  // (lib/application/listing-lifecycle.ts) and was read by NOTHING on a screen — getListingTimeline (app/actions/listings.ts,
  // the survivor lane 144I kept, tenant-pinned in its service) is that reader. A refused read is said, never shown as "none".
  const stageTimeline = (await getListingTimeline(listingId)) as { success: boolean; timeline?: any[]; error?: string }
  if (!stageTimeline.success) console.error("[listing-lifecycle] stage-duration read failed:", stageTimeline.error)
  const stageDurations = stageTimeline.success
    ? (stageTimeline.timeline ?? []).map((h: any) => ({ stage: String(h.stage_name ?? ""), enteredAt: h.entered_at ?? null, exitedAt: h.exited_at ?? null, days: typeof h.duration_days === "number" ? h.duration_days : null, isOverride: h.is_override === true }))
    : null

  // Load lifecycle events for completed stages + timeline
  const { data: lifecycleEvents } = await supabase
    .from("lifecycle_events")
    .select("id, event_type, metadata, actor_user_id, created_at")
    .eq("entity_type", "listing_stage_machine")
    .eq("entity_id", listingId)
    .order("created_at", { ascending: true })

  // Load tasks.
  //
  // Through the server action rather than inline. The inline read this replaces
  // carried NO brokerage predicate — it selected `tasks` by listing_id alone and
  // leaned entirely on RLS — and it destructured only `data`, so a refused read
  // rendered as "this listing has no tasks". getListingTasks delegates to
  // getListingTasksService, which resolves the caller's brokerage and filters on
  // it explicitly, and returns the refusal instead of swallowing it. The
  // auto_generated narrowing and the owner_role naming the panel expects are
  // applied here, where they belong — the service is the shared reader.
  const listingTasksResult = (await getListingTasks(listingId)) as {
    tasks?: any[]
    error?: string
  }
  if (listingTasksResult.error) {
    console.error("[listing-lifecycle] task read failed:", listingTasksResult.error)
  }
  const tasks = (listingTasksResult.tasks ?? [])
    .filter((t: any) => t.auto_generated === true)
    .map((t: any) => ({
      id:             t.id,
      title:          t.title,
      description:    t.description ?? null,
      status:         t.status,
      priority:       t.priority ?? null,
      due_date:       t.due_date ?? null,
      owner_role:     t.assignee_type ?? null,
      auto_generated: t.auto_generated,
      completed_at:   t.completed_at ?? null,
    }))

  // Fetch listing agreement esign status (most recent agreement for this listing)
  //
  // The error is READ (§3). Destructuring `{ data }` alone made a REFUSED query
  // byte-identical to "this listing has no agreement", and the checklist then
  // stated "Not yet sent" about a legal document it had simply failed to read.
  // A refusal now renders as an honest unknown on the checklist row
  // (agreementReadFailed below) instead of a false negative. NOTE: it is not
  // promoted to a launch blocker — agreement state has never gated launch here
  // (see `blockers` below: media, fields, MLS number, compliance, tier), and
  // inventing a new stop condition is the broker's call, not this read's.
  const { data: listingAgreement, error: listingAgreementError } = await supabase
    .from("listing_agreements")
    // compliance_passed is only ever written TRUE after the execution engine's
    // real document/signature audit (execution-engine.ts §2.5 gate) — it was
    // written on every executed agreement and read by nobody, so the checklist
    // could not distinguish "executed through the gate" from a legacy row.
    // document_name / effective_date are OPTIONAL intake on the
    // markAgreementSigned card (wired 2026-09-01, orphan tranche X4) — NULL on
    // every agreement recorded before that, and on any where the agent left the
    // fields blank: NULL means "not recorded", never a default.
    .select("id, agreement_type, esign_status, provider_name, provider_ref, seller_signed_at, agent_signed_at, fully_executed_at, document_url, document_name, effective_date, compliance_passed")
    .eq("listing_id", listingId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  const agreementReadFailed = !!listingAgreementError
  if (listingAgreementError) {
    console.error("[listing lifecycle] listing_agreements read failed:", listingAgreementError.message)
  }

  // THE LISTING AGREEMENT'S GOVERNING TERMS (wave 145, lane 145B — owner rulings 1 + 2): the seller-agreed MLS live date
  // and the seller's Coming Soon street-address instruction, as the executed agreement and its executed amendments state
  // them (lib/listings/listing-agreement-terms.ts, the ONE reader). The listing row above came through the session's
  // tenant gate (RLS + brokerage predicate); the reads below are pinned to that row's brokerage and use the service
  // client only after it (contract_term_versions / brokerage_settings are read-restricted). A refused read is UNKNOWN.
  const { createServiceClient: serviceForAgreementTerms } = await import("@/lib/supabase/service")
  const termsSvc = serviceForAgreementTerms()
  const agreementTerms = await governingListingAgreementTerms(termsSvc as any, { brokerageId: listing.brokerage_id as string, listingId })
  const amendmentDocsRead = await supabase
    .from("documents")
    .select("id, document_type, classification, metadata, created_at")
    .eq("listing_id", listingId)
    .eq("brokerage_id", userRow.brokerage_id)
    .order("created_at", { ascending: false })
    .limit(50)
  if (amendmentDocsRead.error) console.error("[listing lifecycle] documents read for the amendment picker failed:", amendmentDocsRead.error.message)
  const amendmentDocuments = ((amendmentDocsRead.data ?? []) as Array<{ id: string; document_type: string | null; classification: string | null; metadata: any; created_at: string | null }>).map((d) => ({
    id: d.id,
    label: `${d.metadata?.file_name ?? d.metadata?.name ?? d.classification ?? d.document_type ?? "document"} — ${String(d.created_at ?? "").slice(0, 10)}`,
  }))
  // What PUBLIC Coming Soon creative may print (owner ruling 1) — the full street address only when the seller
  // authorized it AND the brokerage's attested MLS rule permits it; otherwise "City, ST". Fail closed.
  const comingSoonCreative = await resolveComingSoonCreativeAddress({
    policyClient: termsSvc as any,
    termsClient: termsSvc as any,
    listing: { id: listingId, brokerage_id: listing.brokerage_id as string, address: listing.address ?? null, city: listing.city ?? null, state: listing.state ?? null, zip: listing.zip ?? null },
  })

  // The brokerage's CONFIGURED e-sign/forms provider (never assume dotloop — wave-47 ruling,
  // lib/kernel/forms.ts resolveTransactionFormsProvider, platform_credentials source of truth).
  // ListingFormsPanel's "open <provider> directly" link needs the real one; undefined when the
  // brokerage hasn't connected a provider yet (the panel already hides that link on undefined).
  const formsProviderResult = await resolveTransactionFormsProvider({ brokerage_id: userRow.brokerage_id })
  const configuredFormsProvider =
    formsProviderResult.success && formsProviderResult.data?.is_configured
      ? formsProviderResult.data.provider_name
      : undefined

  // Coming soon state — media approved gate + transaction ID for email campaigns
  const [mediaApprovedResult, recordedEventsResult, transactionResult] = await Promise.all([
    supabase
      .from("activities")
      .select("id")
      .eq("listing_id", listingId)
      .eq("activity_type", "seller.media.approved")
      .maybeSingle(),
    // RECORDED lifecycle facts — what the agent actually told the OS happened.
    // The workflow panel used to infer two of its steps from vendor service_type
    // and task-title keywords; a recorded fact now wins over the guess.
    supabase
      .from("activities")
      .select("activity_type")
      .eq("listing_id", listingId)
      .like("activity_type", "seller.%")
      .limit(200),
    supabase
      .from("transactions")
      .select("id")
      .eq("listing_id", listingId)
      .maybeSingle(),
  ])

  const mediaApproved = !!mediaApprovedResult.data
  const recordedEvents = Array.from(
    new Set(((recordedEventsResult.data ?? []) as Array<{ activity_type: string | null }>)
      .map((a) => a.activity_type)
      .filter((t): t is string => !!t)),
  )
  const transactionId = transactionResult.data?.id ?? null

  // AI listing optimization recommendations — written one row per category by
  // app/actions/marketing-package-automation.ts, keyed on transaction_id (the
  // table has no listing_id column). Latest batch first.
  let aiOptimizations: AiListingOptimizationRow[] = []
  if (transactionId) {
    const { data: optRows, error: optError } = await supabase
      .from("ai_listing_optimizations")
      .select("id, optimization_category, recommendation, reasoning, priority, estimated_impact, status, generated_at")
      .eq("transaction_id", transactionId)
      .order("generated_at", { ascending: false })
      .limit(5)

    if (!optError && optRows) {
      aiOptimizations = optRows as AiListingOptimizationRow[]
    }
  }

  // Listing Health Radar data — runs in parallel with the launch-readiness
  // fetches below. All four queries are gated by RLS to this brokerage.
  //
  // RESOLVED HISTORY (4th query). resolveListingInterventionAction stamps
  // resolved / resolved_at / resolved_by / resolution_note
  // (app/actions/listing-health-actions.ts:88) and EVERY reader in the product
  // filtered those rows out with `.eq("resolved", false)` — here, on
  // /dashboard/listings/health, and in the risk agent. So a broker could never
  // audit who cleared a seller_impacted flag. The open list below is deliberately
  // left open-only; this is a SECOND, bounded read beside it.
  //
  // BOUNDS: RESOLVED_HISTORY_LIMIT / RESOLVED_HISTORY_WINDOW_DAYS, imported from
  // lib/listing-health/resolved-history-bounds.ts, which carries the rationale.
  // They stood here as function-local consts (and were restated verbatim in
  // app/dashboard/listings/health/actions.ts) until the hoist on 2026-09-03.
  // The panel prints both numbers beside the list.
  const resolvedSince = new Date(Date.now() - RESOLVED_HISTORY_WINDOW_DAYS * 86_400_000).toISOString()
  const [healthScoreRes, openInterventionsRes, scoreHistoryRes, resolvedInterventionsRes] = await Promise.all([
    supabase
      .from("listing_health_scores")
      .select("id, overall_score, risk_level, flags, ai_narrative, previous_score, score_delta, days_on_market, scored_at, recommended_actions")
      .eq("listing_id", listingId)
      .order("scored_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("listing_health_interventions")
      .select("id, issue_detected, severity, ai_recommendation, category, created_at")
      .eq("listing_id", listingId)
      .eq("resolved", false)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase
      .from("listing_health_scores")
      .select("overall_score, risk_level, scored_at")
      .eq("listing_id", listingId)
      .order("scored_at", { ascending: false })
      .limit(7),
    supabase
      .from("listing_health_interventions")
      .select("id, issue_detected, severity, ai_recommendation, category, created_at, seller_impacted, resolved_at, resolved_by, resolution_note")
      .eq("listing_id", listingId)
      .eq("resolved", true)
      .gte("resolved_at", resolvedSince)
      .order("resolved_at", { ascending: false })
      .limit(RESOLVED_HISTORY_LIMIT),
  ])
  const healthScore = healthScoreRes.data ?? null
  const openInterventions = openInterventionsRes.data ?? []
  const scoreHistory = scoreHistoryRes.data ?? []
  if (resolvedInterventionsRes.error) {
    // §3: supabase-js RESOLVES refusals. A swallowed error here would render the
    // audit trail as "nothing has ever been cleared", which is the opposite of
    // the truth this section exists to tell.
    console.error("[listing lifecycle] resolved-intervention history read failed:", resolvedInterventionsRes.error.message)
  }
  const resolvedInterventionRows = (resolvedInterventionsRes.data ?? []) as Array<{
    id: string; issue_detected: string; severity: string; ai_recommendation: string | null
    category: string | null; created_at: string; seller_impacted: boolean | null
    resolved_at: string | null; resolved_by: string | null; resolution_note: string | null
  }>

  // WHO CLEARED IT. `listing_health_interventions.resolved_by` FKs users(id)
  // (scripts/schema-fk-map.ts:458) — a USERS-class id; agents.id and users.id are
  // disjoint, so this never resolves against `agents`. One batched `.in()`,
  // anchored to the caller's brokerage (resolved from the SESSION above, §4), so
  // a foreign id stays unresolved rather than borrowing a name from another
  // tenant. Gate first, service client second: the listing was already proven to
  // belong to userRow.brokerage_id by the query at :80-94.
  const resolverNames = new Map<string, string>()
  const resolverIds = Array.from(new Set(
    resolvedInterventionRows.map((r) => r.resolved_by).filter((v): v is string => !!v),
  ))
  if (resolverIds.length > 0) {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { data: resolvers, error: resolverErr } = await createServiceClient()
      .from("users")
      .select("id, first_name, last_name, email")
      .in("id", resolverIds)
      .eq("brokerage_id", userRow.brokerage_id)
    if (resolverErr) {
      console.error("[listing lifecycle] resolver name lookup failed:", resolverErr.message)
    }
    for (const u of (resolvers ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null }>) {
      const full = [u.first_name, u.last_name].filter(Boolean).join(" ").trim()
      resolverNames.set(u.id, full || u.email || "Teammate")
    }
  }
  const resolvedInterventions = resolvedInterventionRows.map((r) => ({
    ...r,
    resolvedByName: r.resolved_by ? (resolverNames.get(r.resolved_by) ?? null) : null,
  }))

  // Parallel fetch for launch readiness data
  const [mediaResult, videosResult, openHouseResult, tierResult, neighborhoodResult, packetResult] =
    await Promise.all([
      getListingMedia(listingId),
      getVideoProjects(listingId),
      getOpenHouseDashboard(listingId),
      listing.marketing_tier_id
        ? supabase
            .from("listing_marketing_tiers")
            .select("id, tier_name, description")
            .eq("id", listing.marketing_tier_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      supabase
        .from("neighborhood_reports")
        .select("id, neighborhood_name, market_trend, median_home_price, ai_summary")
        .eq("listing_id", listingId)
        .maybeSingle(),
      supabase
        .from("listing_packet_jobs")
        .select("id, status")
        .eq("listing_id", listingId)
        .eq("status", "completed")
        .maybeSingle(),
    ])

  // Compute readiness signals
  const media = mediaResult.data ?? []
  const videos = videosResult.data ?? []
  const photoCount = media.filter((m: any) => m.media_type === "photo").length
  const videoCount = videos.length
  // Spec: minimum 5 photos to launch. Single spelling of the threshold
  // (CLAUDE.md §6) — passed to LaunchReadinessChecklist as minPhotosRequired
  // below instead of leaving that prop unwired to fall back on the component's
  // own default (also 5 today, but a SEPARATE number free to drift). Hidden-wire
  // census category (c), 2026-09-10 wave 50.
  const MIN_LAUNCH_PHOTOS = 5
  const mediaReady = photoCount >= MIN_LAUNCH_PHOTOS

  const currentTier = tierResult.data
  // Gate: check if this user's plan includes listing_marketing_tiers.
  // The superadmin controls which tier plan each brokerage is on; features are
  // determined by that plan. canAccessFeature handles trial overrides, disabled
  // overrides, and per-tier access columns from the feature_flags table.
  const marketingAccess = await mayUseFeature(user.id, "listing_marketing_tiers")
  const marketingReady = marketingAccess.allowed

  const neighborhoodReport = neighborhoodResult.data
  const hasNeighborhoodReport = !!neighborhoodReport
  const pricingNarrativeReady = !!neighborhoodReport?.ai_summary

  const packetReady = !!packetResult.data

  // Required fields check (simplified - based on listing data)
  const requiredFields = [
    { field: "Address", complete: !!listing.address },
    { field: "List Price", complete: !!listing.list_price },
    { field: "City", complete: !!listing.city },
    { field: "State", complete: !!listing.state },
    { field: "ZIP", complete: !!listing.zip },
  ]
  const publishReady = requiredFields.every(f => f.complete)

  // Open house data
  const openHouseData = openHouseResult
  const scheduledEvent = openHouseData?.events?.[0]

  // Past/completed open houses with their attendees attached.
  //
  // Sourced from getPostEventIntelligence rather than re-derived from the
  // dashboard payload. Two reasons, both defects the inline derivation caused:
  //   · the dashboard's attendee select omits feedback_collected_at, so the panel's
  //     "awaiting feedback" list counted EVERY attendee forever;
  //   · getPostEventIntelligence returns attendees ordered by ai_lead_score, which
  //     is the order the hot-prospect section is meant to be read in.
  // It was a complete, tenant-scoped action with no caller.
  const postEvent = await getPostEventIntelligence(listingId)
  const postEventAttendees = postEvent?.attendees ?? []
  const pastOpenHouses = (postEvent?.events ?? []).map((e: any) => ({
    ...e,
    attendees: postEventAttendees.filter((a: any) => a.event_id === e.id),
  }))
  const openHousePromotionStatus: "not_started" | "scheduled" | "published" =
    openHouseData?.socialPosts?.some((p: any) => p.status === "published") ? "published" :
    openHouseData?.socialPosts?.some((p: any) => p.status === "scheduled") ? "scheduled" : "not_started"
  const rsvpCount = openHouseData?.invitations?.filter((i: any) => i.rsvp_response === "yes").length ?? 0

// Eligible buyer/lead contacts for the single-buyer fit check — the SAME filter
// the bulk matcher applies server-side, so the picker offers exactly the pool
// scoreSingleBuyerForListing will accept. Names only; scoring stays on demand.
const { data: buyerContacts } = await supabase
  .from("contacts")
  .select("id, first_name, last_name")
  .eq("brokerage_id", userRow.brokerage_id)
  .in("contact_type", ["buyer", "both"]) // buyer-side intent, the bulk matcher's filter (owner ruling 3, wave 149A — 'lead' is not a contact type)
  .in("status", ["active", "qualified", "nurture"])
  .is("deleted_at", null)
  .order("first_name", { ascending: true })
  .limit(200)
const buyerOptions = (buyerContacts ?? []).map((c: any) => ({
  id: c.id as string,
  name: [c.first_name, c.last_name].filter(Boolean).join(" ") || "(unnamed)",
}))

// The newest unapproved AI-drafted listing description, if the content engine
// has produced one for this listing (ai_generated_content, property_id-keyed).
// generated_content is the parsed model JSON; medium_description is the
// MLS-length cut, with the longer/shorter cuts as fallbacks.
const { data: pendingDescRow } = await supabase
  .from("ai_generated_content")
  .select("id, generated_content, compliance_status, created_at")
  .eq("property_id", listingId)
  .eq("content_type", "listing_description")
  .eq("compliance_approved", false)
  .order("created_at", { ascending: false })
  .limit(1)
  .maybeSingle()
const pendingDescContent = (pendingDescRow?.generated_content ?? null) as Record<string, unknown> | null
const pendingDescText = [
  pendingDescContent?.medium_description,
  pendingDescContent?.long_description,
  pendingDescContent?.description,
  pendingDescContent?.short_description,
].find((v): v is string => typeof v === "string" && v.trim().length > 0) ?? null
const pendingDescription = pendingDescRow && pendingDescText
  ? {
      id: pendingDescRow.id as string,
      text: pendingDescText,
      createdAt: (pendingDescRow.created_at as string | null) ?? null,
      complianceStatus: (pendingDescRow.compliance_status as string | null) ?? null,
    }
  : null

// Fetch vendors for the "Assign Vendor" modal
// TOMBSTONE: rating now from withReviewRatings (lib/kernel/vendor-rating-governance.ts), not vendors.rating.
const { data: listingVendorRows } = await supabase
  .from("vendors")
  .select("id, name, category")
  .eq("brokerage_id", userRow.brokerage_id)
  .order("name", { ascending: true })
  .limit(100)
const { withReviewRatings } = await import("@/lib/kernel/vendor-rating-governance")
const listingVendors = await withReviewRatings(supabase, userRow.brokerage_id, listingVendorRows)

// Fetch vendor bookings directly by listing_id (column now exists after migration)
const { data: listingVendorBookings } = await supabase
  .from("vendor_bookings")
  .select("id, service_type, status, scheduled_date, notes, contact_id, listing_id, vendors(name)")
    .eq("listing_id", listingId)
    .not("status", "in", "(cancelled,no_show)")
    .order("scheduled_date", { ascending: true })

  const canOverride = isAdminOrBroker({ user_type: userRow.user_type ?? "" })
  // BOTH identity columns. `userRow.user_type === "superadmin"` was FALSE for the
  // platform's only superadmin (user_type='admin', platform_role='superadmin'),
  // and this flag is the SOLE route to the marketing-tier controls: the tier
  // selector on the readiness card, the tier row in the launch checklist
  // (`hidden: !isSuperAdmin`) and the tier action in the launch panel were all
  // invisible to the only account allowed to set a tier — while the launch gate
  // still required `marketingReady`, so the listing was blocked by a control
  // nobody could see. Same shape as public.is_platform_admin() in RLS; see
  // app/actions/vendor-budget.ts:136-147.
  // ONE DEFINITION (owner ruling 1, 2026-08-24): the both-columns test was spelled
  // out here. Survivor: lib/platform/platform-staff-roster.ts:isPlatformSuperadminIdentity.
  const isSuperAdmin = isPlatformSuperadminIdentity(userRow.user_type, (userRow as any).platform_role)

  // MLS NUMBER — the kernel's launch gate blocks on it (validateListingLaunchReadiness),
  // but this page never read the column, so the checklist showed "ready to launch"
  // while the kernel refused. The blocker the agent hits was invisible until they
  // hit it. It is readable from three places, in this order of authority:
  //   1. listings.mls_number — entered by the agent or stamped by launchListing.
  //   2. a RentCast property search that matched this address (mlsNumber/mlsName).
  //   3. an IDX feed the brokerage connected (raw field mlsID).
  // Only (1) is stored. (2) and (3) are SUGGESTIONS surfaced at launch time —
  // never auto-written, because matching an address to a feed row is a fuzzy
  // key and syndicating the wrong MLS number is not a recoverable mistake.
  const mlsNumber = ((listing as any).mls_number as string | null)?.trim() || null
  const mlsLink = ((listing as any).mls_link as string | null)?.trim() || null
  const hasMlsNumber = !!mlsNumber

  // ── COMPLIANCE BLOCKERS ────────────────────────────────────────────────────
  //
  // This was `complianceBlockers={[]}` — a hardcoded empty array — so the launch
  // checklist ALWAYS reported "0 compliance issues" and the compliance gate could
  // never block a launch. The capability was already there: auditListingDocuments
  // resolves the seller-side required-document checklist for the brokerage/team/
  // state and reports what is missing, splitting BLOCKING from warning.
  //
  // Only `missing_blocking` becomes a launch blocker. A `missing_warning` is a
  // document the brokerage wants but has explicitly not made a stop condition —
  // promoting it to a blocker here would be the OS inventing a rule the broker
  // did not set.
  //
  // A brokerage with no required-document config produces zero required docs and
  // therefore zero blockers, which is correct rather than a silent pass: it means
  // nothing has been declared required, not that everything is present.
  let complianceBlockers: string[] = []
  try {
    const { auditListingDocuments } = await import("@/lib/compliance/required-documents")
    const audit = await auditListingDocuments(supabase, {
      brokerageId:     userRow.brokerage_id,
      sellerContactId: listing.seller_contact_id ?? null,
      agentUserId:     user.id,
      stateCode:       listing.state ?? null,
      listingId:       listingId,
    })
    complianceBlockers = audit.missing_blocking.map(
      (c) => `Missing required document: ${String(c).replace(/_/g, " ")}`,
    )
  } catch (err) {
    // A failed audit must NOT read as "compliant". Surface it as a blocker so a
    // launch is held rather than waved through on an error — the whole point of
    // the gate is that silence is not consent.
    console.error("[listing lifecycle] compliance audit failed:", err)
    complianceBlockers = ["Compliance check could not run — resolve before launching"]
  }

  // ── THE COPY GATE ─────────────────────────────────────────────────────────
  //
  // auditListingDocuments above checks DOCUMENTS. Nothing in the product ever
  // read the listing's MARKETING COPY for Fair Housing or MLS violations, so a
  // listing could be syndicated with discriminatory language in its public
  // remarks and no surface would have said a word. aiCheckListingCompliance
  // could do exactly that and had no caller anywhere.
  //
  // The verdict is recorded against the listing, and only a verdict made against
  // the copy AS IT STANDS NOW becomes a blocker — rewriting the remarks marks the
  // old finding stale rather than holding a launch for a violation already fixed.
  const copyGate = await getListingCopyComplianceGate(listingId)
  if (!copyGate.success) {
    // Same rule as the document audit: a gate that could not run is not a pass.
    complianceBlockers.push("Listing copy review could not run — resolve before launching")
  } else {
    complianceBlockers.push(...copyGate.blockers)
  }

  // Blockers
  const blockers: string[] = []
  if (!mediaReady) blockers.push(`Need at least ${MIN_LAUNCH_PHOTOS} photos (${photoCount} uploaded)`)
  if (!publishReady) blockers.push("Missing required listing fields")
  if (!hasMlsNumber) blockers.push("No MLS number entered")
  blockers.push(...complianceBlockers)
  // THE PLANNED MLS LIVE DATE (wave 143, lane 143A): the same rule validateListingLaunchReadiness enforces at the door —
  // a listing whose planned go-live date has not arrived is coming soon, not active; a VERIFIED live date lifts it.
  const mlsLive = resolveMlsLiveDates(listing as any)
  // C12 (wave 147, lane 147F — owner ruling 10): Coming Soon starts on the day the listing agreement was EXECUTED and ends
  // on the FEED-VERIFIED MLS live day — never on a date arriving.
  const comingSoonWindow = resolveComingSoonWindow({ agreementExecutedAt: agreementTerms.ok ? agreementTerms.agreementExecutedAt : null, listing: listing as any })
  const plannedDateBlocked = mlsLive.basis === "planned" && mlsLive.plannedInFuture
  if (plannedDateBlocked) blockers.push(`The planned MLS live date (${mlsLive.planned}) has not arrived — coming soon until then`)
  // Marketing tier is superadmin-controlled — only surface the blocker to superadmins
  if (!marketingReady && isSuperAdmin) blockers.push("No marketing tier selected")

  const currentStage = (listing.lifecycle_stage ?? "LEAD") as ListingStage
  const allStages = getAllStages()
  const currentStageDef = getStageDefinition(currentStage)
  const enabledGates = getEnabledSystemGates(currentStage)

  // Derive completed stages from lifecycle_events metadata.to_state
  const completedStages = new Set<string>(
    (lifecycleEvents ?? [])
      .map(e => e.metadata?.to_state as string)
      .filter(Boolean)
  )

  // Valid next stages from current stage definition
  const validNextStages = allStages
    .filter(s => s.allowedFrom.includes(currentStage))
    .map(s => s.stage)

  return (
    <div className="flex h-[calc(100vh-4rem)] overflow-hidden bg-background">
      {/* LEFT — Stage Pipeline (280px) */}
      <aside className="w-[280px] flex-shrink-0 border-r border-border overflow-y-auto bg-card">
        <StagePipeline
          listingId={listingId}
          currentStage={currentStage}
          completedStages={completedStages}
          validNextStages={validNextStages}
          allStages={allStages}
          enabledGates={enabledGates}
          lifecycleEvents={lifecycleEvents ?? []}
          canOverride={canOverride}
          userId={user.id}
          brokerageId={userRow.brokerage_id}
        />
      </aside>

      {/* CENTER — Tasks (flex) */}
      <main className="flex-1 overflow-y-auto p-6">
        <div className="mb-4">
          {/* THE HISTORICAL PAGE SAYS ARCHIVED (wave 147, lane 147F — owner ruling 8: "archived listings should still show"
              internally; "no archived listing should still be seen publicly"). Public surfaces exclude it entirely
              (lib/listings/listing-status-sync.ts isListingPubliclyVisible); this authorized page keeps the record and
              labels it. */}
          {(listing as { deleted_at?: string | null }).deleted_at && (
            <div role="status" className="mb-3 rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground">
              <span className="mr-2 rounded border border-border bg-background px-1.5 py-0.5 text-xs font-semibold tracking-wide">ARCHIVED</span>
              Archived {String((listing as { deleted_at?: string | null }).deleted_at).slice(0, 10)} — kept for history, transactions and reporting; hidden from every public page, feed and search. Its status still reads <span className="font-medium">{String(listing.status ?? "unknown")}</span>.
            </div>
          )}
          <h1 className="text-xl font-semibold text-foreground">
            {listing.address}, {listing.city} {listing.state}
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Stage: <span className="font-medium text-foreground">{currentStageDef?.label ?? currentStage}</span>
            {/* C12 (wave 147, lane 147F): the ONE public predicate, read for the agent — whether the public listing page,
                the storefront, feeds and search show this record at all. */}
            {" · "}Public pages: <span className="font-medium text-foreground">{isListingPubliclyVisible(listing as { status?: string | null; deleted_at?: string | null }) ? "shown" : "hidden"}</span>
          </p>
          {/* ARCHIVE / RESTORE (wave 147, lane 147Z — lane 147F "Still open": the archive action had no UI caller). Under the
              record page's EXISTING override authority (canOverride — the brokerage's admin roster); the actions re-check the
              session tenant. Nothing is deleted; the way back is the same control. */}
          {canOverride && (
            <div className="mt-2">
              <ArchiveListingControl listingId={listing.id} archived={!!(listing as { deleted_at?: string | null }).deleted_at} />
            </div>
          )}
        </div>

        {/* ── LISTING SUB-ROUTE BAR (orphan-route sweep, lane G) ───────────────
            /dashboard/listings/[id] REDIRECTS here, so this page is the listing's
            detail hub — and it linked to none of its own siblings. Two of them
            were outright orphans on test:orphan-routes:

              · /offers    — the seller's decision room: the multi-offer matrix,
                             the interactive net sheet, `presentOffersToSeller`.
                             Its only "references" were two revalidatePath calls,
                             which the sweep no longer counts as reachability.
              · /showings  — the showing request queue, feedback cards, AI showing
                             insights and the seller sentiment panel.

            The rest are listed with them because a hub that links two of its nine
            children is how the next one goes dark. Every href below was checked
            against app/dashboard/listings/[id]/ — no invented routes. */}
        <nav className="mb-6 flex flex-wrap gap-2 border-b border-border pb-3">
          {[
            { href: `/dashboard/listings/${listingId}/lifecycle`,           label: "Lifecycle" },
            { href: `/dashboard/listings/${listingId}/offers`,              label: "Offers" },
            { href: `/dashboard/listings/${listingId}/showings`,            label: "Showings" },
            { href: `/dashboard/listings/${listingId}/media`,               label: "Media" },
            { href: `/dashboard/listings/${listingId}/cma`,                 label: "CMA" },
            { href: `/dashboard/listings/${listingId}/open-house`,          label: "Open House" },
            { href: `/dashboard/listings/${listingId}/marketing-tier`,      label: "Marketing Tier" },
            { href: `/dashboard/listings/${listingId}/neighborhood-report`, label: "Neighborhood" },
            { href: `/dashboard/listings/${listingId}/seller-updates`,      label: "Seller Updates" },
            { href: `/dashboard/listings/${listingId}/share`,               label: "Share" },
          ].map((tab) => (
            <Button key={tab.href} size="sm" variant="outline" asChild>
              <Link href={tab.href}>{tab.label}</Link>
            </Button>
          ))}
        </nav>

        {/* Closed: Seller-to-Lifetime Celebration Card */}
        {currentStage === "CLOSED" && (
          <div className="rounded-lg border border-green-300 bg-green-50 p-4 mb-6">
            <div className="flex items-center gap-2 mb-1">
              <CheckCircle className="h-5 w-5 text-green-600 shrink-0" />
              <p className="font-semibold text-green-900">Listing Closed!</p>
            </div>
            <p className="text-sm text-green-700">
              {sellerContact?.first_name
                ? `${sellerContact.first_name} has been converted to a lifetime customer.`
                : "The seller has been converted to a lifetime customer."}{" "}
              Post-close touchpoints scheduled (3-day, 30-day, 6-month).
            </p>
            <div className="flex gap-2 mt-3 flex-wrap">
              {sellerContact?.id && (
                <Button size="sm" asChild>
                  <Link href={`/crm?contact=${sellerContact.id}`}>
                    View in CRM as Lifetime
                  </Link>
                </Button>
              )}
              <Button size="sm" variant="outline" asChild>
                <Link href="/lifetime-customers">Lifetime Customers</Link>
              </Button>
            </div>
          </div>
        )}

        {/* Matching Buyers — on-demand listing→buyer smart match (System 5.1A) */}
        <div className="mb-4">
          <MatchingBuyersPanel listingId={listingId} buyerOptions={buyerOptions} />
        </div>

        {/* Investor Buy Box preview — on-demand "N investor buyers matched" (wave 69
            orphan-export wire-up, lib/external/batchdata-mcp.ts::investorBuyboxPreview).
            Agent/brokerage-side only; never on a buyer/investor-facing surface. */}
        <div className="mb-4">
          <InvestorBuyboxPreviewCard listingId={listingId} />
        </div>

        {/* AI-drafted description awaiting the agent's Approve & Publish
            (saveDescriptionToListing over ai_generated_content — the composer
            in the intelligence card below covers only the public_remarks half). */}
        {pendingDescription && (
          <DescriptionApprovalCard listingId={listingId} draft={pendingDescription} />
        )}

        {/* Listing Health Radar — daily-scored health for this active listing */}
        <div className="mb-4">
          <ListingHealthRadarPanel
            listingId={listingId}
            healthScore={healthScore as unknown as Parameters<typeof ListingHealthRadarPanel>[0]["healthScore"]}
            openInterventions={openInterventions as unknown as Parameters<typeof ListingHealthRadarPanel>[0]["openInterventions"]}
            scoreHistory={scoreHistory as unknown as Parameters<typeof ListingHealthRadarPanel>[0]["scoreHistory"]}
            resolvedInterventions={resolvedInterventions as unknown as Parameters<typeof ListingHealthRadarPanel>[0]["resolvedInterventions"]}
            resolvedWindowDays={RESOLVED_HISTORY_WINDOW_DAYS}
            resolvedLimit={RESOLVED_HISTORY_LIMIT}
          />
        </div>

        {/* AI optimization recommendations. The panel owns its own generate
            control (it needs the transaction id — the table keys on it), and
            hides itself when there is neither a transaction nor a row. */}
        {(aiOptimizations.length > 0 || transactionId) && (
          <div className="mb-4">
            <AiOptimizationPanel optimizations={aiOptimizations} transactionId={transactionId} />
          </div>
        )}

        {/* MLS pre-submission check — runs lib/listings/mls-rule-check.ts on
            demand and renders the per-rule fixHints the validator has always
            returned. Lives beside the launch checklist because this is the
            pre-submission surface: the agent fixes rule violations here BEFORE
            the listing goes to the MLS. */}
        <div className="mb-4">
          <MlsCheckPanel listingId={listingId} />
        </div>

        {/* Consolidated Launch Readiness Checklist (replaces strip + 6 cards).

            CARRIED LOOP CLOSED (orphan tranche X4 → W2). The listing_agreements
            select at :152 projects TWELVE columns and only three ever reached a
            prop — existence, fully_executed_at, compliance_passed. document_name
            and effective_date are written end-to-end by the markAgreementSigned
            intake and surfaced NOWHERE, so the checklist said "Fully executed"
            about a document it could not name. document_url makes the executed
            row link to the document itself rather than back to /forms ("go send
            it", on a row already complete); seller_signed_at / agent_signed_at
            turn the generic "awaiting signatures" into which side is holding it
            up. All of these are NULL on pre-intake rows and wherever the agent
            left the field blank: the checklist renders NULL as ABSENCE and never
            manufactures a filename or a date.

            STILL NOT SURFACED, deliberately, and why (an inert projection is
            noise, so each one is accounted for rather than left dangling):
              · id            — the row key; used to fetch, never displayed.
              · agreement_type— the checklist row is already labelled "Listing
                                Agreement"; this page only ever loads the listing's
                                own agreement, so the type would restate the label.
              · esign_status  — the provider's internal state string. The signature
                                stamps now passed down say the same thing in the
                                agent's vocabulary (§6: one spelling per idea);
                                showing both invites the two to disagree on screen.
              · provider_name /
                provider_ref  — vendor plumbing for support, not agent-facing
                                readiness. They belong on a support surface, not on
                                the "can I launch?" checklist. */}
        {/* THE AGREED TERMS (wave 145, lane 145B — owner rulings 1 + 2): seller-agreed MLS live date vs the plan vs the
            VERIFIED MLS status, the seller's Coming Soon address instruction, and the ONE correction path (an executed
            amendment). */}
        <ListingAgreementTermsPanel
          listingId={listingId}
          agreementId={agreementTerms.ok ? agreementTerms.agreementId : null}
          readError={agreementTerms.ok ? null : agreementTerms.reason}
          termsRecordable={agreementTerms.ok ? agreementTerms.termsRecordable : false}
          agreedDate={{
            value: agreementTerms.ok ? agreementTerms.sellerRequestedMlsLiveDate : null,
            source: agreementTerms.ok ? agreementTerms.resolved.terms.seller_requested_mls_live_date?.source ?? null : null,
            versionNo: agreementTerms.ok ? agreementTerms.resolved.terms.seller_requested_mls_live_date?.versionNo ?? null : null,
          }}
          addressInstruction={{
            value: agreementTerms.ok ? agreementTerms.comingSoonStreetAddressAuthorized : null,
            source: agreementTerms.ok ? agreementTerms.resolved.terms.coming_soon_street_address_authorized?.source ?? null : null,
            versionNo: agreementTerms.ok ? agreementTerms.resolved.terms.coming_soon_street_address_authorized?.versionNo ?? null : null,
          }}
          supersededCount={agreementTerms.ok ? agreementTerms.resolved.conflicts.length : 0}
          mls={{ planned: mlsLive.planned ?? null, verified: mlsLive.basis === "verified", actual: mlsLive.actual ?? null, verifiedSource: mlsLive.verifiedSource ?? null }}
          comingSoonWindow={{ start: comingSoonWindow.start, days: comingSoonWindow.days, open: comingSoonWindow.open, verifiedLive: comingSoonWindow.verifiedLive }}
          comingSoon={{ disclose: comingSoonCreative.decision.disclose, addressLine: comingSoonCreative.addressLine, withheldBecause: comingSoonCreative.decision.withheldBecause }}
          amendmentDocuments={amendmentDocuments}
          canAmend={isAdminOrBroker({ user_type: userRow.user_type }) || (userRow.user_type ?? "agent") === "agent"}
        />

        {/* WAVE 153 (153B + 153C): the listing's deal team, review notes and commission terms live on their own page
            (app/dashboard/listings/[id]/deal-team/page.tsx) — this page sits at the module-graph budget. */}
        <div className="mb-6 rounded-lg border p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">Deal team and commission</p>
            <p className="text-sm text-muted-foreground">Who works this listing, compliance review notes, and the commission terms (changeable until close).</p>
          </div>
          <Link href={`/dashboard/listings/${listingId}/deal-team`} className="text-sm font-medium underline underline-offset-4">Open</Link>
        </div>

        {/* WAVE 159 round QZ (lane QT): the listing's print and social pieces start here — the Design Studio gallery — the link is built by lib/design-studio/gallery-link.ts designGalleryHref (test:wave159-qt reads this href back through readDesignGalleryRequest). A plain
            link: this page sits at the module-graph budget, and the studio reads the listing through the actor's listing scope. */}
        <div className="mb-6 rounded-lg border p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">Design pieces for this listing</p>
            <p className="text-sm text-muted-foreground">Flyers, brochures, property sheets, signs, postcards and posts in your brand kit, started already bound to this listing&apos;s facts.</p>
          </div>
          <Link href={designGalleryHref("listing", { listingId })} className="text-sm font-medium underline underline-offset-4">Open the template gallery</Link>
        </div>

        {/* WAVE 156 (156B): the executed listing agreement's compliance review — its own page, for the same budget reason. */}
        <div className="mb-6 rounded-lg border p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">Listing agreement compliance review</p>
            <p className="text-sm text-muted-foreground">What the signed agreement says beside the listing, what holds it and how each item ends, and the reviewer&apos;s decision.</p>
          </div>
          <Link href={`/dashboard/listings/${listingId}/compliance-review`} className="text-sm font-medium underline underline-offset-4">Open</Link>
        </div>

        <div className="mb-6">
          <LaunchReadinessChecklist
            listingId={listingId}
            currentStage={currentStage}
            photoCount={photoCount}
            videoCount={videoCount}
            minPhotosRequired={MIN_LAUNCH_PHOTOS}
            hasBranded={media.some((m: any) => m.is_branded)}
            hasUnbranded={media.some((m: any) => !m.is_branded)}
            requiredFields={requiredFields}
            complianceBlockers={complianceBlockers}
            packetReady={packetReady}
            currentTier={currentTier}
            isSuperAdmin={isSuperAdmin}
            sellerUpdateHasPendingDraft={false}
            openHouseEvent={scheduledEvent}
            openHousePromotionStatus={openHousePromotionStatus}
            openHouseRsvpCount={rsvpCount}
            hasNeighborhoodReport={hasNeighborhoodReport}
            neighborhoodName={neighborhoodReport?.neighborhood_name}
            pricingNarrativeReady={pricingNarrativeReady}
            hasListingAgreement={!!listingAgreement}
            agreementFullyExecuted={!!listingAgreement?.fully_executed_at}
            agreementCompliancePassed={listingAgreement ? listingAgreement.compliance_passed === true : null}
            agreementDocumentName={listingAgreement?.document_name ?? null}
            agreementEffectiveDate={listingAgreement?.effective_date ?? null}
            agreementDocumentUrl={listingAgreement?.document_url ?? null}
            agreementSellerSignedAt={listingAgreement?.seller_signed_at ?? null}
            agreementAgentSignedAt={listingAgreement?.agent_signed_at ?? null}
            agreementReadFailed={agreementReadFailed}
            mlsNumber={mlsNumber}
            mlsLink={mlsLink}
            listingAddress={`${listing.address}${listing.city ? `, ${listing.city}` : ""}`}
            blockers={blockers}
            // mediaReady/publishReady/marketingReady stopped being passed here —
            // LaunchReadinessChecklist never read them (hidden-wire census category
            // c, 2026-09-10 wave 49; tombstone on its Props interface). The consts
            // stay defined above for `blockers` itself and the launch-dialog
            // `canLaunch` gate further down this file.
          />
        </div>

        {/* Listing Forms Panel — loads listing-context forms for e-sign flow */}
        <div className="mb-6">
          <ListingFormsPanel
            listingId={listingId}
            state={listing.state ?? undefined}
            sellerName={sellerContact
              ? `${sellerContact.first_name ?? ""} ${sellerContact.last_name ?? ""}`.trim()
              : undefined}
            sellerEmail={(sellerContact as any)?.email ?? undefined}
            providerName={configuredFormsProvider}
          />
        </div>

        {/* The inbound side of the same file: completed paperwork coming BACK.
            ListingFormsPanel above sends forms out for signature; this is where
            the signed copies land, get classified, and — when the agreement is
            fully executed and the required documents are all in — take the
            listing on. */}
        <div className="mb-6">
          <CompletedDocumentsPanel
            listingId={listingId}
            listingStatus={listing.status ?? undefined}
          />
        </div>

        {/* Post-event action centers for completed open houses */}
        {pastOpenHouses.length > 0 && (
          <div className="space-y-4 mb-6">
            {pastOpenHouses.map((event: any) => (
              <OpenHousePostEventPanel
                key={event.id}
                event={event}
                attendees={event.attendees ?? []}
                listingId={listingId}
              />
            ))}
          </div>
        )}

        {/* Vendor section: assign button + bookings list */}
        <div className="mb-6 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
              Vendors
            </h3>
            <VendorBookingButton
              listingId={listingId}
              brokerageId={userRow.brokerage_id}
              vendors={listingVendors ?? []}
            />
          </div>
          {(listingVendorBookings ?? []).length > 0 && (
            <VendorBookingsPanel bookings={(listingVendorBookings ?? []) as any} />
          )}

          {/* COORDINATION, REACHABLE. app/actions/ai-vendor-management.ts holds a
              vendor coordination planner — ordering constraints, critical path,
              conflicts, per-vendor outreach — that had no caller anywhere, so
              sequencing four vendors on one listing was left to the agent's
              memory. It plans; VendorBookingButton above still owns the booking. */}
          <VendorCoordinationPanel
            listingId={listingId}
            agentId={listing.agent_id as string}
            vendors={(listingVendors ?? []) as { id: string; name: string | null; category: string | null }[]}
          />
        </div>

        {(currentStage === "COMING_SOON_PREP" ||
          currentStage === "COMING_SOON_ACTIVE" ||
          currentStage === "MEDIA_APPROVED" ||
          (currentStage as string) === "PRE_LISTING") && (
          <div className="mb-6">
            <ComingSoonCommandCard
              listingId={listingId}
              userId={user.id}
              brokerageId={userRow.brokerage_id}
              role={userRow.user_type ?? "agent"}
              currentStage={currentStage}
              // The ONE address line public Coming Soon creative may print (wave 145, lane 145B — owner ruling 1): the
              // card feeds it to the AI copy and the posts, so the street address never reaches them unless disclosed.
              listingAddress={comingSoonCreative.addressLine}
              plannedMlsLiveDate={listing.go_live_date ?? null}
              listingStatus={(listing as any).status ?? ""}
              mediaApproved={mediaApproved}
              transactionId={transactionId}
            />
          </div>
        )}

        {/* RECORD WHAT ACTUALLY HAPPENED. Twelve governed recorders — the repair
            loop, the media shoot, showing feedback, the seller's decision, MLS
            readiness, and all three ways a listing ends — had no caller anywhere,
            so the agent could see the listing's progress but never tell the OS
            what had occurred. The controls are derived from the current stage. */}
        <RecordEventCard listingId={listingId} currentStage={currentStage} />

        {/* THE INTAKE ENGINE, REACHABLE. app/actions/ai-listing-intake.ts holds a
            Fair Housing / MLS review of the public copy, a list-price
            recommendation and the loop's document status — all complete, all
            called from nowhere. The copy review's findings feed the launch
            blockers computed above. */}
        <ListingIntelligenceCard
          listingId={listingId}
          publicRemarks={(listing as any).public_remarks ?? null}
          dotloopLoopId={(listing as any).dotloop_loop_id ?? null}
          lastReview={{
            reviewed:   copyGate.reviewed,
            stale:      copyGate.stale,
            reviewedAt: copyGate.reviewedAt,
            blockers:   copyGate.blockers,
            error:      copyGate.success ? undefined : (copyGate.error ?? "gate unavailable"),
          }}
          property={{
            address:      listing.address,
            city:         listing.city ?? null,
            state:        listing.state ?? null,
            zip:          listing.zip ?? null,
            propertyType: (listing as any).property_type ?? null,
            bedrooms:     (listing as any).bedrooms ?? null,
            bathrooms:    (listing as any).bathrooms ?? null,
            sqft:         (listing as any).sqft ?? null,
            yearBuilt:    (listing as any).year_built ?? null,
            lotSize:      (listing as any).lot_size ?? null,
            hasPool:      (listing as any).has_pool ?? null,
            listPrice:    listing.list_price ?? null,
          }}
        />

        {/* Pre-listing workflow panel — shown for pre-active stages */}
        <PreListingWorkflowPanel
          listingId={listingId}
          currentStage={currentStage}
          vendorBookings={(listingVendorBookings ?? []).map((b: any) => ({
            service_type: b.service_type,
            status: b.status,
          }))}
          tasks={(tasks ?? []).map((t: any) => ({ title: t.title, status: t.status }))}
          recordedEvents={recordedEvents}
          goLiveDate={listing.go_live_date ?? null}
        />

        <DecisionHistoryPanel listingId={listingId} />

        <div className="mb-6">
          <ListingPacketPanel
            listingId={listingId}
            agentId={user.id}
            brokerageId={userRow.brokerage_id}
            listing={listing}
          />
        </div>

        <SellerCoachingCard
          listingId={listingId}
          listingStage={currentStage}
          brokerageId={userRow.brokerage_id}
          agentUserId={user.id}
        />
        <TasksPanel tasks={tasks ?? []} listingId={listingId} />
      </main>

      {/* RIGHT — Timeline + Actions (300px) */}
      <aside className="w-[300px] flex-shrink-0 border-l border-border overflow-y-auto bg-card p-4 space-y-4">
        <LaunchActionsPanel
          listingId={listingId}
          agentId={user.id}
          brokerageId={userRow.brokerage_id}
          canLaunch={mediaReady && publishReady && marketingReady && hasMlsNumber && complianceBlockers.length === 0 && !plannedDateBlocked}
          blockers={blockers}
          isSuperAdmin={isSuperAdmin}
        />
        <PriceReductionSheet
          listingId={listingId}
          currentPrice={listing.list_price ?? 0}
          listingAddress={`${listing.address}, ${listing.city}`}
          agentId={user.id}
          brokerageId={userRow.brokerage_id}
          status={(listing as any).status ?? null}
        />
        <NeighborNotificationCard
          listingId={listingId}
          brokerageId={userRow.brokerage_id}
          agentUserId={user.id}
          sellerContactId={listing.seller_contact_id ?? null}
        />
        <StageTimeline
          listing={listing as any}
          lifecycleEvents={lifecycleEvents ?? []}
          agreement={listingAgreement ? { esign_status: (listingAgreement as any).esign_status ?? null, fully_executed_at: (listingAgreement as any).fully_executed_at ?? null } : null}
          lifecycleStage={currentStage}
          stageDurations={stageDurations}
        />
      </aside>
    </div>
  )
}
