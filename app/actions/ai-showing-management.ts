"use server"
import { LISTING_PUBLIC_COLUMNS } from "@/lib/constants"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveUserIdToAgentRecord } from "@/lib/kernel/agent-identity-resolver"
import { revalidatePath } from "next/cache"
import { generateTextRouted as generateText } from "@/lib/ai/models"
import { isValidUUID } from "@/lib/validations"
import { handleError } from "@/lib/errors"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { bestEffort } from "@/lib/db/best-effort"

// ============================================================================
// AI SHOWING MANAGEMENT SYSTEM
// Smart route optimization, confirmations, feedback collection, and scheduling
// ============================================================================

// ============================================================================
// TOUR MANAGEMENT
// ============================================================================

/**
 * MERGE from the dashboard-data lane (wave 13): the tenant anchor.
 *
 * `hooks/use-dashboard-data.ts` names this as the survivor for the `tours` type,
 * and the endpoint it replaces applied a brokerage filter that this did not —
 * the agent id came from the caller and nothing else narrowed the read.
 *
 * FOUND WHILE MERGING, and worth more than the merge: the RLS policy on `tours`
 * is `tours_agent_own: (agent_id = auth.uid())`. `tours.agent_id` is a FOREIGN
 * KEY TO `agents` (verified against the live schema) and `auth.uid()` is a
 * `users.id` — DISJOINT id spaces, so that policy can never match a single row.
 * Only `tours_broker_admin` grants anything, which means an ordinary agent
 * cannot read their OWN tours at all. That is a database-side fix and is
 * recorded in docs/wave13-outcome.md rather than papered over here; the app-side
 * anchor below is correct either way and does not depend on it.
 */
/**
 * ABSORBED from the retired /api/dashboard/data `tours` branch: the tenant
 * filter and the session gate landed in wave 15; wave 16 finished the pair by
 * resolving the AGENT from the session too.
 *
 * The tenant filter alone bounded the id to one brokerage but did not stop a
 * colleague reading it: any agent could pass any other agent's id and get their
 * tour book back. The id is now the caller's own agents.id unless the caller
 * administers the brokerage, in which case it may only NARROW inside the tenant
 * the filter above already pinned.
 */
export async function getTours(
  agentId?: string,
  /**
   * tour_date window (YYYY-MM-DD, inclusive) — MERGED from the calendar
   * shell's inline tours read when that duplicate was rewired onto this
   * survivor (lane E6 2026-08-28,
   * app/dashboard/calendar/components/os/calendar-shell.tsx). Narrowing only;
   * the session-derived tenant + agent scope below still applies first.
   */
  range?: { from?: string; to?: string },
) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated) return { success: false, error: "Not authenticated", tours: [] }
    if (!ctx.brokerageId) return { success: false, error: "Your account is not linked to a brokerage yet.", tours: [] }

    if (agentId && !isValidUUID(agentId)) {
      return { success: false, error: "Invalid agent ID", tours: [] }
    }

    // agents.id, from the session. Never a users.id, never a caller's claim.
    // WAVE 159 (lane 159X2, X2-07 / R2E-12): an admin's `agentId` was taken as asked — an office broker read another office's
    // agent's tour book, and with no `agentId` the whole tenant's. Now the ONE reach rule decides: a named agent must be one the
    // seat oversees (lib/auth/agent-work-oversight.ts assertOverseesAgentWork — own book, led team, overseen office, the tenant
    // owner, the compliance officer's review); with none named, the list is narrowed to the seat's list scope (own, led teams,
    // overseen offices, the tenant). Every other seat reads its OWN book only. Fail closed, in words.
    let agentFilter: string | undefined
    let tourScope: import("@/lib/auth/agent-work-oversight").AgentWorkListScope | null = null
    const oversightSeat = isAdminOrBroker({ user_type: ctx.userType }) || ["team_lead", "team_leader"].includes(String(ctx.userType ?? ""))
    if (oversightSeat) {
      const tourDb = createServiceClient()
      const oversight = await import("@/lib/auth/agent-work-oversight")
      if (agentId && agentId !== ctx.agentId) {
        const reach = await oversight.assertOverseesAgentWork(tourDb as never, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, { agentId }, "tour book")
        if (!reach.ok) return { success: false, error: reach.error, tours: [] }
      } else if (!agentId) {
        const ls = await oversight.resolveAgentWorkListScope(tourDb as never, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType })
        if (!ls.ok) return { success: false, error: ls.error, tours: [] }
        tourScope = ls.scope
      }
      agentFilter = agentId
    } else {
      if (!ctx.agentId) return { success: false, error: "Agent profile not found", tours: [] }
      agentFilter = ctx.agentId
    }

    const supabase = await createClient()
    // The contacts embed rode in from the calendar shell's read (its agenda
    // rows show who the tour is with). tours→contacts is a single FK
    // (contact_id), so the bare embed is unambiguous.
    let query = supabase
      .from("tours")
      .select("*, showings(*), contacts(first_name, last_name)")
      .eq("brokerage_id", ctx.brokerageId)
      .order("tour_date", { ascending: false })

    if (agentFilter) query = query.eq("agent_id", agentFilter)
    else if (tourScope) {
      const { applyAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
      query = applyAgentWorkListScope(query, tourScope, { agent: "agent_id" })
    }
    if (range?.from) query = query.gte("tour_date", range.from)
    if (range?.to) query = query.lte("tour_date", range.to)

    const { data, error } = await query

    if (error) throw error
    return { success: true, tours: data || [] }
  } catch (error) {
    return handleError(error, "getTours")
  }
}

// TOMBSTONE (wave 26, merge-then-delete under CLAUDE.md §1): `createTour` was
// REMOVED as a duplicate. SURVIVOR: app/actions/tour-planner.ts:249
// createTourPlan, which is already the wired creator — the tour surface
// (app/crm/contacts/[contactId]/tours/components/tour-confirm-tab.tsx:13)
// imports the tour-planner family, and lib/workflow/adapters/schedule-tour.ts:50
// is the workflow-side creator on the same table.
//
// This wrapper was not merely thinner, it was UNSAFE, and wiring it (which is
// what the wave-26 orphan worklist proposed) would have been a product
// regression on three counts:
//   · it took `agentId` as a PARAMETER on a "use server" export — every export
//     of such a file is a public HTTP endpoint, and §4 is explicit that the
//     tenant/actor comes from the SESSION, never a parameter;
//   · it wrote NO brokerage_id, though tours.brokerage_id exists and every
//     reader filters on it — the row would have been untenanted; and
//   · it bypassed the FINANCIAL-VERIFICATION GATE. createTourPlan refuses to
//     create a tour for a buyer with no verified buyer_financial_profiles row
//     (tour-planner.ts:288-300, "Previously this gate was UI-only"), and that
//     refusal is the product ruling, not a nicety.
// The survivor additionally resolves the caller's agents.id from agents.user_id
// (the disjoint-id-space rule, §3 — the exact bug scripts/doc-kernel-simulator.ts
// records as "the createTour bug class"), verifies contact ownership, and
// creates the tour_stops. Nothing this held is missing there: `notes` is already
// a CreateTourParams field. Do not reintroduce a second tours writer here.

export async function updateTour(tourId: string, updates: any) {
  try {
    const supabase = await createClient()
    // WAVE 155 (155R3): the receipt needs the SESSION actor; a signed-out caller already wrote nothing (RLS), so refusing it changes no outcome.
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) return { success: false, error: "Unauthorized" }
    const tenantId: string = ctx.brokerageId // the checked tenant, held for the ledger callback (a property narrowing does not survive into it)
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    return await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "showing.tour.update", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null }, subject: { type: "tour", id: isValidUUID(tourId) ? tourId : null, ref: isValidUUID(tourId) ? null : "tour" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
    // WAVE 159 (lane 159F2 — R2E-12): `{ ...updates }` was spread into the row, so a caller mass-assigned agent_id or brokerage_id
    // (inside the tours RLS) and edited any colleague's tour. Only the tour's own working fields are written, the tour must be in
    // the SESSION tenant and inside the ONE reach rule over its agent, and the write is pinned and counted (CLAUDE.md §3).
    if (!isValidUUID(tourId)) return { success: false, error: "Invalid tour ID" }
    const TOUR_EDITABLE: readonly string[] = ["status", "notes", "tour_date", "start_time", "start_address", "scheduled_at"]
    const patch: Record<string, unknown> = {}
    for (const [k, v] of Object.entries((updates ?? {}) as Record<string, unknown>)) {
      if (!TOUR_EDITABLE.includes(k)) return { success: false, error: "That change can't be made here — a tour's agent, buyer and brokerage are not edited from the tour panel." }
      patch[k] = v
    }
    if (Object.keys(patch).length === 0) return { success: false, error: "Nothing to change." }
    const { createServiceClient } = await import("@/lib/supabase/service")
    const tourSvc = createServiceClient()
    const { data: tourRow, error: tourReadErr } = await tourSvc.from("tours").select("id, agent_id").eq("id", tourId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (tourReadErr) return { success: false, error: "This tour could not be read — nothing was changed." }
    if (!tourRow) return { success: false, error: "Tour not found in your brokerage" }
    const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
    const tourReach = await assertOverseesAgentWork(tourSvc, { userId: ctx.userId ?? "", brokerageId: tenantId, userType: ctx.userType }, { agentId: (tourRow as { agent_id?: string | null }).agent_id ?? null }, "tour", { act: "deal" })
    if (!tourReach.ok) return { success: false, error: tourReach.error }
    const { data, error } = await supabase
      .from("tours")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", tourId)
      .eq("brokerage_id", ctx.brokerageId)
      .select()
      .maybeSingle()

    if (error) throw error
    if (!data) return { success: false, error: "The tour was not changed — it may have been removed or changed since you opened it." }
    revalidatePath("/dashboard")
    return { success: true, tour: data }
    })
  } catch (error) {
    return handleError(error, "updateTour")
  }
}

/**
 * REWIRED to the canonical Tour Day Optimizer kernel (lib/kernel/tour-optimizer.ts)
 * — the SAME optimizer the cron sweep (app/api/cron/tour-optimizer) and the voice
 * lane (lib/kernel/voice-delegation.ts) already run.
 *
 * The previous body was a parallel implementation: it asked an LLM to guess a
 * stop order from the address strings and then FABRICATED the drive time as
 * `stops.length * 8` minutes. The kernel does the honest version of both jobs —
 * nearest-neighbor sequencing over real geocoded coordinates (free Nominatim,
 * cached), per-leg drive ESTIMATES derived only from real coordinates (30mph
 * straight-line, labeled as an estimate, NULL when a stop can't be geocoded),
 * recomputed per-stop suggested times, tours.total_drive_time_minutes, and a
 * showing_routes audit row with an optimization score. Nothing was merged
 * forward from the old body: every line of it was the less-honest duplicate of
 * a kernel line.
 *
 * Auth: the old body ran on the RLS client with no explicit gate. The kernel
 * needs the service client (it writes showing_routes), so the gate is now
 * explicit — session-resolved caller, tour pinned to the caller's brokerage.
 */
export async function optimizeTourRoute(tourId: string) {
  try {
    if (!isValidUUID(tourId)) return { success: false, error: "Invalid tour ID" }

    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated) return { success: false, error: "Not authenticated" }
    if (!ctx.brokerageId) return { success: false, error: "Your account is not linked to a brokerage yet." }

    const svc = createServiceClient()
    const { data: tour, error: tourError } = await svc
      .from("tours")
      .select("id, brokerage_id, agent_id")
      .eq("id", tourId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()
    if (tourError) return { success: false, error: "The tour could not be read — the route was not changed. Try again in a moment." }
    if (!tour || tour.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Tour not found" }
    }

    // WAVE 159 (lane A2, handed over by 159A3 — audit §7.2 "no role or own-work gate"): a signed-in seat of the tenant is not
    // reach over THIS tour. A tour is its agent's work (tours.agent_id → agents.id) and so is every showing booked on it; the
    // caller must be that agent, or oversee that agent's work under the ONE office-aware rule (lib/auth/agent-work-oversight.ts
    // assertOverseesAgentWork — owner tenant-wide, broker per office, team lead per team). Asked for the tour's agent and for each
    // other agent a showing on the tour carries, BEFORE the optimizer runs: the optimizer geocodes every stop through a provider
    // and rewrites the stop order, the tour's drive total and a route row. Any read it needs that fails refuses (fail closed).
    {
      const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
      const viewer = { userId: ctx.userId ?? "", brokerageId: ctx.brokerageId, userType: ctx.userType }
      const tourAgentId = ((tour as { agent_id?: string | null }).agent_id ?? null) as string | null
      const { data: tourShowings, error: showingsError } = await svc
        .from("showings")
        .select("agent_id")
        .eq("tour_id", tourId)
        .eq("brokerage_id", ctx.brokerageId)
      if (showingsError) return { success: false, error: "This tour's showings could not be read — the route was not changed. Try again in a moment." }
      const owners = new Set<string | null>([tourAgentId])
      for (const s of (tourShowings ?? []) as Array<{ agent_id: string | null }>) if (s.agent_id) owners.add(s.agent_id)
      for (const agentId of owners) {
        const reach = await assertOverseesAgentWork(svc, viewer, { agentId }, "tour")
        if (!reach.ok) return { success: false, error: reach.error }
      }
    }

    const { optimizeTourRoute: runKernelOptimizer } = await import("@/lib/kernel/tour-optimizer")
    const result = await runKernelOptimizer(tourId, svc)

    if (!result.ok) {
      return {
        success: false,
        error:
          result.reason === "no_stops"
            ? "This tour has no stops to optimize."
            : `Route optimization refused: ${result.reason ?? "unknown"}`,
      }
    }

    if (result.reason === "already_optimized") {
      return {
        success: true,
        tourId,
        summary: "Route already optimized — the stop order and drive estimates are unchanged.",
        estimatedDriveMins: undefined,
      }
    }

    // Honest wording: the total is a straight-line ESTIMATE, and stops the
    // geocoder could not place keep their entered order with no invented drive.
    const summary =
      result.stopsSequenced === result.stopsTotal
        ? `Stops reordered by drive time (${result.stopsSequenced}/${result.stopsTotal} geocoded). ~${result.totalDriveMinutes} min total drive (est., straight-line — not traffic-aware).`
        : `${result.stopsSequenced}/${result.stopsTotal} stops geocoded and reordered by drive time; the rest kept their entered order (no address match — no invented drive times). ~${result.totalDriveMinutes} min total drive (est.).`

    return { success: true, tourId, summary, estimatedDriveMins: result.totalDriveMinutes }
  } catch (error) {
    return handleError(error, "optimizeTourRoute")
  }
}

// aiOptimizeTourRoute was REMOVED here. It was a pure alias —
// `return optimizeTourRoute(...args)`, nothing else — kept "for backward
// compatibility" with a caller that no longer exists anywhere in the tree.
//
// Survivor: optimizeTourRoute directly above, which is what everything actually
// calls (app/crm/contacts/[contactId]/tours/components/tour-confirm-tab.tsx,
// tour-plan-tab.tsx, and the app/actions/index.ts barrel).
//
// Compared both bodies before deleting, per the rule: the alias forwarded every
// argument and the whole return value and added nothing — no auth, no
// validation, no reshaping. There was genuinely nothing to merge. It was also a
// second public HTTP endpoint onto a paid model call, for no benefit.

interface ShowingRequest {
  propertyId: string
  contactId: string
  agentId: string
  // Accept either a single date/time or an array of preferred dates (first is used)
  requestedDate?: string
  requestedTime?: string
  preferredDates?: string[]
  notes?: string
  buyerPreQualified?: boolean
}

interface ShowingRoute {
  id: string
  date: string
  showings: Array<{
    propertyId: string
    address: string
    time: string
    duration: number
    travelTime: number
    contactName: string
    notes?: string
  }>
  totalDuration: number
  totalMiles: number
  optimizationScore: number
}

/**
 * AI-Powered Showing Scheduler
 * Intelligently schedules showings based on buyer preferences, property availability,
 * and optimal routing
 */
export async function aiScheduleShowing(params: ShowingRequest) {
  if (!isValidUUID(params.agentId) || !isValidUUID(params.propertyId)) {
    return { success: false, error: "Invalid agent or property ID" }
  }

  // Normalize date/time — support both single-date and preferredDates[] call signatures
  const resolvedDate = params.requestedDate
    ?? params.preferredDates?.[0]
    ?? new Date().toISOString().split("T")[0]
  const resolvedTime = params.requestedTime ?? "10:00"
  // Rebuild params with resolved values so the rest of the function uses consistent fields
  params = { ...params, requestedDate: resolvedDate, requestedTime: resolvedTime }

  // Tenant for the AI cost ledger — SESSION, never `params.agentId` (§4).
  const spendActor = await getAgentContext()
  const supabase = await createClient()

  try {
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    return await ledgerSessionAction({ brokerageId: spendActor.brokerageId ?? "", action: "showing.appointment.schedule", actor: { type: "user", userId: spendActor.userId || null, agentId: spendActor.agentId ?? null }, subject: { type: "contact", id: isValidUUID(params.contactId) ? params.contactId : null, ref: isValidUUID(params.contactId) ? null : "contact" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { property_ref: params.propertyId, requested_date: params.requestedDate ?? null } }, async () => {
    // Determine if propertyId is a UUID (agent seller listing) or an MLS number (buyer MLS search).
    // For MLS properties, skip the listings table lookup — it will not match.
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    const propertyIsUuid = uuidRe.test(params.propertyId)

    const [listingResult, contactResult] = await Promise.all([
      propertyIsUuid
        ? supabase.from("listings").select("address, city, state, list_price, bedrooms, bathrooms").eq("id", params.propertyId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      supabase.from("contacts").select("first_name, last_name, contact_persona, city, state").eq("id", params.contactId).maybeSingle(),
    ])

    const listing = listingResult.data
    const contact = contactResult.data

    // For MLS buyer properties the address comes in via showing_instructions / external source —
    // we just need the contact to exist.
    if (!contact) {
      return { success: false, error: "Contact not found" }
    }

    // Check for scheduling conflicts on the same date
    const { data: existingShowings } = await supabase
      .from("showings")
      .select("scheduled_date, status")
      .eq("agent_id", params.agentId)
      .eq("scheduled_date", params.requestedDate)
      .neq("status", "cancelled")

    // AI Analysis for optimal scheduling
    const { text: aiAnalysis } = await generateText({
      brokerageId: spendActor.brokerageId,
      userId: spendActor.userId || null,
      model: "openai/gpt-4o-mini",
      prompt: `You are a real estate showing scheduling assistant. Analyze and recommend.

PROPERTY: ${listing ? `${listing.address}, ${listing.city} — $${listing.list_price?.toLocaleString() ?? "N/A"}, ${listing.bedrooms}bd/${listing.bathrooms}ba` : `MLS # ${params.propertyId}`}
BUYER: ${contact.first_name} ${contact.last_name} (${contact.contact_persona ?? "buyer"})
REQUESTED TIME: ${params.requestedDate} at ${params.requestedTime}
PRE-QUALIFIED: ${params.buyerPreQualified ? "Yes" : "No/Unknown"}
AGENT SHOWINGS THAT DAY: ${existingShowings?.length ?? 0}

Return JSON only:
{
  "recommendedTime": "HH:MM",
  "alternativeTimes": ["HH:MM"],
  "conflictRisk": "low|medium|high",
  "preparationTips": ["tip1"],
  "talkingPoints": ["point1"],
  "followUpStrategy": "string"
}`,
    })

    let aiRecommendations
    try {
      const jsonMatch = aiAnalysis.match(/\{[\s\S]*\}/)
      aiRecommendations = jsonMatch ? JSON.parse(jsonMatch[0]) : {}
    } catch {
      aiRecommendations = { recommendedTime: params.requestedTime }
    }

    // Resolve brokerage_id from the agent's user record. params.agentId is a
    // USERS id — the caller (tour-confirm-tab) passes agentUserId — so this
    // lookup is the correct half.
    const { data: agentUser } = await supabase
      .from("users")
      .select("brokerage_id")
      .eq("id", params.agentId)
      .maybeSingle()

    // IDENTITY CLASS. showings.agent_id and activities.agent_id both FK AGENTS,
    // not users — so writing params.agentId straight into them is a foreign-key
    // violation and every AI-scheduled showing failed at the insert. The same
    // value was being used as BOTH classes inside this one function, which is
    // the self-contradiction test:identity-class now fails on.
    const agentRecordId = agentUser?.brokerage_id
      ? await resolveUserIdToAgentRecord(params.agentId, agentUser.brokerage_id)
      : null
    if (!agentRecordId) {
      return { success: false, error: "No agent record for this user — can't book the showing to them." }
    }

    const recommendedTime = aiRecommendations.recommendedTime || params.requestedTime
    const scheduledAt = params.requestedDate && recommendedTime
      ? `${params.requestedDate}T${recommendedTime}:00`
      : null

    // listing_id is a UUID FK — only set it when the propertyId is actually a UUID.
    // For MLS buyer properties, propertyId is an MLS number string; store it in notes instead.
    const notesText = [
      params.notes,
      !propertyIsUuid ? `MLS: ${params.propertyId}` : null,
    ].filter(Boolean).join(' | ') || null

    // No showing on a home under contract (owner, 2026-12-29 — lib/transactions/contingency-deadlines.ts readShowingHold).
    const { readShowingHold } = await import("@/lib/transactions/contingency-deadlines")
    const held = await readShowingHold(supabase, propertyIsUuid ? params.propertyId : null, agentUser?.brokerage_id)
    if (held) return { success: false, error: held }

    // Create the showing using verified live schema columns
    const { data: showing, error } = await supabase
      .from("showings")
      .insert({
        listing_id:     propertyIsUuid ? params.propertyId : null,
        contact_id:     params.contactId,
        agent_id:       agentRecordId,
        brokerage_id:   agentUser?.brokerage_id ?? null,
        scheduled_date: params.requestedDate,
        scheduled_at:   scheduledAt,
        status:         "scheduled",
        notes:          notesText,
        sync_source:    "ai_scheduler",
        is_confirmed:   false,
        created_at:     new Date().toISOString(),
      })
      .select()
      .single()

    if (error) throw error

    // Write an activities row so the showing appears on the agent's activity feed as pending.
    // No calendar_event yet — that is written only when the agent confirms the showing time.
    await bestEffort(
      supabase.from("activities").insert({
        brokerage_id:  agentUser?.brokerage_id ?? null,
        agent_id:      agentRecordId,
        contact_id:    params.contactId,
        activity_type: "showing",
        title:         `Showing scheduled — ${params.requestedDate} at ${resolvedTime}`,
        description:   notesText ?? undefined,
        scheduled_at:  scheduledAt,
        status:        "pending",
        priority:      "high",
      }),
      "the showings row above is the booking and its error is already checked; this feed row only surfaces the booking to the agent and must not fail a showing that is already scheduled",
    )

    revalidatePath("/showings")
    revalidatePath("/dashboard")

    return {
      success: true,
      showing,
      aiRecommendations,
    }
    })
  } catch (error) {
    return handleError(error, "aiScheduleShowing")
  }
}

/**
 * THE AGENT'S WHOLE SHOWING DAY, SEQUENCED BY THE ONE ROUTE ENGINE.
 *
 * SCOPE — why this is not a duplicate of optimizeTourRoute above: that one
 * orders the stops of ONE buyer's tour; this one orders every showing on an
 * agent's calendar for a date, which may span several buyers and several tours.
 * Same fact (order + drive time), different SET of stops.
 *
 * REWIRED onto lib/kernel/tour-optimizer.ts (this wave). The previous body was
 * the third parallel implementation of drive time in the tree: it asked
 * gpt-4o to invent `travelTimeFromPrevious`, `estimatedMiles` and an
 * `optimizationScore`, then wrote those invented numbers into `showing_routes`
 * and PUSHED THEM ONTO `showings.scheduled_time` — real appointments moved by a
 * guess. The kernel does the honest version: nearest-neighbor over coordinates
 * the free Nominatim geocoder actually resolved, per-leg estimates at a
 * documented assumed speed labeled as ESTIMATES, and NO number at all for a
 * showing whose address could not be placed.
 *
 * TWO DEFECTS FIXED WITH IT:
 *   · IDENTITY CLASS. It filtered `showings.agent_id` — an agents.id — with the
 *     users.id its only caller had (the CRM day-of tab). Disjoint spaces (§3),
 *     so the read matched NOTHING and every click answered "No showings found
 *     for this date". The agent is resolved from the SESSION now; the parameter
 *     survives only as an admin's narrowing claim, exactly as in getTours.
 *   · TENANT. The `showing_routes` insert omitted `brokerage_id`, so the audit
 *     row it wrote was unreadable by every tenant-scoped policy, and the read
 *     was not tenant-pinned either.
 *
 * A SHOWING IS ONLY MOVED WHEN THE MOVE IS MEASURED. Un-geocoded showings keep
 * their booked time untouched — a confirmed appointment must never be rewritten
 * on the strength of a stop we could not place.
 */
export async function aiOptimizeShowingRoute(params: {
  /**
   * OPTIONAL narrowing claim, honored only for an admin/broker seat — never the
   * authority. An ordinary agent is scoped to their own agents.id from session.
   */
  agentId?: string
  date: string
  showingIds?: string[]
}) {
  if (params.agentId && !isValidUUID(params.agentId)) {
    return { success: false, error: "Invalid agent ID" }
  }

  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated) return { success: false, error: "Not authenticated" }
    if (!ctx.brokerageId) return { success: false, error: "Your account is not linked to a brokerage yet." }

    // agents.id, from the session. Never a users.id, never a caller's claim.
    let agentFilter: string | undefined
    if (isAdminOrBroker({ user_type: ctx.userType })) {
      // Wave 159 lane A2: a roster seat is not tenant-wide reach. The named agent must be inside the seat's oversight (the ONE
      // rule, lib/auth/agent-work-oversight.ts — office-aware), asked BEFORE any read, geocode or write; and a route is one
      // agent's day — with no agent named, the seat's own day, never the whole brokerage's showings re-timed at once.
      if (params.agentId) {
        const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
        const reach = await assertOverseesAgentWork(createServiceClient(), { userId: ctx.userId ?? "", brokerageId: ctx.brokerageId, userType: ctx.userType }, { agentId: params.agentId }, "showing route")
        if (!reach.ok) return { success: false, error: reach.error }
        agentFilter = params.agentId
      } else if (ctx.agentId) {
        agentFilter = ctx.agentId
      } else {
        return { success: false, error: "Choose the agent whose showings to route — a route is one agent's day." }
      }
    } else {
      if (!ctx.agentId) return { success: false, error: "Agent profile not found" }
      agentFilter = ctx.agentId
    }

    // The route write needs the service client (showing_routes); the tenant and
    // agent scope above are the gate, applied to every statement below.
    const supabase = createServiceClient()

    // showings→listings is a SINGLE foreign key (listing_id), so this embed is
    // unambiguous — no PGRST201 risk, and the columns are named so the schema
    // guard can see drift.
    let query = supabase
      .from("showings")
      .select("id, scheduled_time, scheduled_date, duration_minutes, listing_id, listings(address, city, state, zip)")
      .eq("brokerage_id", ctx.brokerageId)
      .eq("scheduled_date", params.date)
      .in("status", ["scheduled", "confirmed"])

    if (agentFilter) query = query.eq("agent_id", agentFilter)
    if (params.showingIds?.length) query = query.in("id", params.showingIds)

    // THE ERROR IS READ. A refused read and an empty day are byte-identical if
    // only `data` is destructured, and telling an agent they have no showings
    // when we simply could not look is the failure this whole guard family
    // exists to prevent.
    const { data: showings, error: showingsError } = await query
    if (showingsError) {
      return { success: false, error: `Could not read the day's showings: ${showingsError.message}` }
    }
    if (!showings || showings.length === 0) {
      return { success: false, error: "No showings found for this date" }
    }

    const kernel = await import("@/lib/kernel/tour-optimizer")
    const geocode = (await import("@/lib/external/nominatim-geocode")).createCachedGeocoder()

    const rows = showings as unknown as Array<{
      id: string
      scheduled_time: string | null
      duration_minutes: number | null
      listings: { address: string | null; city: string | null; state: string | null; zip: string | null } | null
    }>

    // Original order = the booked clock, so the optimization score compares the
    // new sequence against the day as it actually stands.
    const byClock = [...rows].sort((a, b) => String(a.scheduled_time ?? "").localeCompare(String(b.scheduled_time ?? "")))

    const geoStops = []
    for (let i = 0; i < byClock.length; i++) {
      const s = byClock[i]
      const point = s.listings?.address
        ? await geocode({
            address: s.listings.address,
            city: s.listings.city,
            state: s.listings.state,
            zip: s.listings.zip,
          })
        : null
      geoStops.push({
        id: s.id,
        order_index: i,
        lat: point?.lat ?? null,
        lng: point?.lng ?? null,
        address: s.listings?.address ?? null,
      })
    }

    // ORIGIN — the brokerage's own city/state, the only address the schema
    // carries for an agent's day (users has no address columns). Un-geocodable →
    // the sequence anchors on the first booked showing instead.
    const { data: brokerage } = await supabase
      .from("brokerages")
      .select("name, city, state")
      .eq("id", ctx.brokerageId)
      .maybeSingle()
    const office = brokerage as { name?: string | null; city?: string | null; state?: string | null } | null
    const origin = office?.city
      ? await geocode({ address: office.name ?? null, city: office.city, state: office.state })
      : null

    const sequenced = kernel.sequenceStopsByDriveTime(geoStops, origin)
    const stopsSequenced = sequenced.filter((s) => s.sequenced).length
    const measuredLegs = sequenced.filter((s) => s.driveMinutes != null).length
    const totalDriveMinutes = measuredLegs > 0 ? kernel.totalEstimatedDriveMinutes(sequenced) : null
    const score = kernel.optimizationScore(geoStops, sequenced, origin)
    const estimatedMiles = sequenced.reduce((sum, s) => sum + (s.haversineMiles ?? 0), 0)

    // The day starts at the earliest time already on the books — we re-order the
    // day, we do not decide when the agent starts working.
    const dayStart = byClock.find((s) => s.scheduled_time)?.scheduled_time ?? null
    const durations = new Map(
      byClock.map((s) => [s.id, Number(s.duration_minutes ?? 30)] as [string, number]),
    )
    const newTimes = kernel.recomputeStopTimes(sequenced, dayStart, durations)

    const optimizedOrder = sequenced.map((s) => ({
      showingId: s.id,
      order: s.order_index,
      address: (s as { address?: string | null }).address ?? null,
      recommendedTime: s.sequenced ? (newTimes.get(s.id) ?? null) : null,
      estimatedDuration: durations.get(s.id) ?? 30,
      travelTimeFromPrevious: s.driveMinutes,
      milesFromPrevious: s.haversineMiles != null ? Number(s.haversineMiles.toFixed(2)) : null,
      placedByGeocoder: s.sequenced,
    }))

    const { data: route, error: routeError } = await supabase
      .from("showing_routes")
      .insert({
        agent_id: agentFilter ?? ctx.agentId,
        // Without this the audit row is unreadable by every tenant-scoped policy.
        brokerage_id: ctx.brokerageId,
        route_date: params.date,
        showings: rows.map((s) => s.id),
        optimized_order: optimizedOrder,
        total_duration: totalDriveMinutes,
        estimated_miles: Number(estimatedMiles.toFixed(2)),
        optimization_score: score,
        route_notes: `Agent day route — nearest-neighbor over geocoded addresses. Drive times are ESTIMATES at ${kernel.ASSUMED_AVG_MPH}mph straight-line (haversine), not traffic-aware. ${stopsSequenced}/${rows.length} showings had a placeable address; the rest kept their booked time.`,
      })
      .select("id")
      .maybeSingle()
    if (routeError) {
      return { success: false, error: `The route could not be saved: ${routeError.message}` }
    }

    // ONLY MEASURED MOVES ARE WRITTEN BACK.
    let moved = 0
    for (const item of optimizedOrder) {
      if (!item.placedByGeocoder || !item.recommendedTime) continue
      const { error: moveError } = await supabase
        .from("showings")
        .update({ scheduled_time: item.recommendedTime })
        .eq("id", item.showingId)
        .eq("brokerage_id", ctx.brokerageId)
      if (!moveError) moved += 1
    }

    revalidatePath("/showings")

    const summary =
      stopsSequenced === rows.length
        ? `${rows.length} showings reordered by drive time${
            totalDriveMinutes != null ? ` (~${totalDriveMinutes} min total drive, est., straight-line)` : ""
          }.`
        : `${stopsSequenced}/${rows.length} showings had a placeable address and were reordered; the rest kept their booked time (no drive invented).`

    return {
      success: true,
      route,
      summary,
      moved,
      stopsSequenced,
      stopsTotal: rows.length,
      totalDriveMinutes,
      optimizedOrder,
    }
  } catch (error) {
    return handleError(error, "aiOptimizeShowingRoute")
  }
}

/**
 * AI Showing Confirmation System
 * Sends smart confirmations via preferred channel
 */
export async function aiSendShowingConfirmation(showingId: string) {
  if (!isValidUUID(showingId)) {
    return { success: false, error: "Invalid showing ID" }
  }

  // Tenant for the AI cost ledger — SESSION (§4).
  const spendActor = await getAgentContext()
  const supabase = await createClient()
  // WAVE 159 (lane 159X2, X2-06 / R2E-13): the showing is read INSIDE the session tenant and the sender must have reach over the
  // showing's agent (the ONE rule, act "deal": a confirmation to a buyer is an act on the showing, never the compliance officer's
  // review) — BEFORE the paid model call or any send. Fail closed.
  if (!spendActor.isAuthenticated || !spendActor.brokerageId || !spendActor.userId) return { success: false, error: "Please sign in again — nothing was sent." }
  {
    const reachDb = createServiceClient()
    const { data: own, error: ownErr } = await reachDb.from("showings").select("id, agent_id").eq("id", showingId).eq("brokerage_id", spendActor.brokerageId).maybeSingle()
    if (ownErr) return { success: false, error: "The showing could not be read right now — nothing was sent." }
    if (!own) return { success: false, error: "Showing not found" }
    const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
    const reach = await assertOverseesAgentWork(reachDb as never, { userId: spendActor.userId, brokerageId: spendActor.brokerageId, userType: spendActor.userType }, { agentId: (own as { agent_id?: string | null }).agent_id ?? null }, "showing", { act: "deal" })
    if (!reach.ok) return { success: false, error: `${reach.error} Nothing was sent.` }
  }

  try {
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    return await ledgerSessionAction({ brokerageId: spendActor.brokerageId ?? "", action: "showing.confirmation.draft", actor: { type: "user", userId: spendActor.userId || null, agentId: spendActor.agentId ?? null }, subject: { type: "showing", id: showingId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
    // The agent's name and contact details live on users, reached through showings.agent_id → agents.user_id (the integrator,
    // after 159X2's OPEN: a bare `users(...)` embed has no join path from showings, so PostgREST refused the whole read and every
    // call answered "Showing not found"). A refused read is reported as a refusal, never as an absent showing.
    const { data: showing, error: showingErr } = await supabase
      .from("showings")
      .select(`
        *,
        listings(${LISTING_PUBLIC_COLUMNS}),
        contacts(*),
        agents(users(first_name, last_name, phone, email))
      `)
      .eq("id", showingId)
      .eq("brokerage_id", spendActor.brokerageId)
      .maybeSingle()

    if (showingErr) {
      return { success: false, error: `The showing could not be read (${showingErr.message}). Nothing was drafted or sent.` }
    }
    if (!showing) {
      return { success: false, error: "Showing not found" }
    }

    // READER for showing_communications.sent_at (readerless-write-census) —
    // dedupe guard. A confirmation already on file for this showing means a
    // duplicate call (a re-click, a retried request, or a future shopping_agent
    // tool call) would burn a second paid model call AND double-send the
    // buyer the same confirmation. Explicit columns only.
    const { data: existingConfirmation } = await supabase
      .from("showing_communications")
      .select("id, sent_at, email_content, sms_content")
      .eq("showing_id", showingId)
      .eq("communication_type", "confirmation")
      .eq("status", "sent")
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle()

    if (existingConfirmation) {
      return {
        success: true,
        alreadySent: true,
        sentAt: existingConfirmation.sent_at,
        confirmationMessages: existingConfirmation.email_content,
      }
    }

    // Generate personalized confirmation message
    const { text: confirmationContent } = await generateText({
      brokerageId: spendActor.brokerageId,
      userId: spendActor.userId || null,
      model: "openai/gpt-4o-mini",
      prompt: `Create a friendly, professional showing confirmation message.

SHOWING DETAILS:
- Property: ${showing.listings?.address}, ${showing.listings?.city}, ${showing.listings?.state}
- Date: ${new Date(showing.scheduled_date).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
- Time: ${showing.scheduled_time}
- Agent: ${showing.agents?.users?.first_name ?? ""} ${showing.agents?.users?.last_name ?? ""}

BUYER DETAILS:
- Name: ${showing.contacts?.first_name}
- Persona: ${showing.contacts?.contact_persona || "buyer"}

Create JSON with both email and SMS versions:
{
  "emailSubject": "subject line",
  "emailBody": "full email body with property details and what to expect",
  "smsMessage": "brief SMS under 160 chars",
  "preparationTips": ["tip1", "tip2"]
}`,
    })

    let confirmationMessages
    try {
      const jsonMatch = confirmationContent.match(/\{[\s\S]*\}/)
      confirmationMessages = jsonMatch ? JSON.parse(jsonMatch[0]) : {}
    } catch {
      confirmationMessages = {
        emailSubject: `Showing Confirmation - ${showing.listings?.address}`,
        smsMessage: `Your showing at ${showing.listings?.address} is confirmed for ${showing.scheduled_date} at ${showing.scheduled_time}`,
      }
    }

    // WAVE 159 (lane 159X2, X2-06 / R2E-13): THE CONFIRMATION IS SENT, OR IT IS NOT — and the record says which. This used to write
    // showing_communications status 'sent' (and mark the showing confirmed) with NO dispatch at all: a message that never left the
    // building read as delivered, and the dedupe above then refused ever to send the real one. Now the ONE dispatcher
    // (lib/providers/dispatch.ts dispatchEmail — consent, suppression, DNC, quiet hours, de-confliction, the vendor budget) is called,
    // and 'sent' is written only when it returns a provider message id. Otherwise the row is 'failed' with the dispatcher's reason,
    // the showing is NOT marked confirmed, and the caller gets an honest "not sent" with that reason.
    const buyer = (showing.contacts ?? null) as { id?: string | null; email?: string | null } | null
    const buyerEmail = String(buyer?.email ?? "").trim()
    let notSentReason: string | null = null
    let providerMessageId: string | null = null
    if (!buyerEmail) {
      notSentReason = "The buyer has no e-mail address on file."
    } else {
      const { dispatchEmail } = await import("@/lib/providers/dispatch")
      const escapeHtml = (v: unknown): string => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      const sent = await dispatchEmail({
        to: buyerEmail,
        subject: String(confirmationMessages.emailSubject ?? `Showing Confirmation - ${showing.listings?.address ?? ""}`).slice(0, 180),
        html: `<p>${escapeHtml(confirmationMessages.emailBody ?? confirmationMessages.smsMessage ?? "").replace(/\n/g, "<br>")}</p>`,
        brokerageId: spendActor.brokerageId as string,
        contactId: buyer?.id ?? showing.contact_id ?? undefined,
        userId: spendActor.userId,
        ledger: { reasonCode: "HUMAN_REQUESTED", reasonDetail: "staff sent the showing confirmation to the buyer" },
      })
      if (sent.success && sent.messageId) providerMessageId = sent.messageId
      else notSentReason = sent.error ?? "The e-mail provider did not accept the message."
    }

    const { error: logErr } = await supabase.from("showing_communications").insert({
      showing_id: showingId,
      communication_type: "confirmation",
      email_content: confirmationMessages,
      sms_content: confirmationMessages.smsMessage,
      sent_at: providerMessageId ? new Date().toISOString() : null,
      status: providerMessageId ? "sent" : "failed",
    })
    if (logErr) console.error("[aiSendShowingConfirmation] confirmation log NOT written:", logErr.message)

    if (!providerMessageId) {
      return { success: false, notSent: true, error: `The confirmation was NOT sent: ${notSentReason}`, confirmationMessages }
    }

    // Update showing status — only once the buyer has actually been sent the confirmation.
    const { error: confirmErr } = await supabase.from("showings").update({ status: "confirmed", confirmed_at: new Date().toISOString() }).eq("id", showingId).eq("brokerage_id", spendActor.brokerageId)
    if (confirmErr) return { success: false, error: `Confirmation sent, but the showing was not marked confirmed: ${confirmErr.message}` }

    revalidatePath("/showings")

    return {
      success: true,
      confirmationMessages,
    }
    })
  } catch (error) {
    return handleError(error, "aiSendShowingConfirmation")
  }
}

/**
 * READER for showing_communications.email_content / .sms_content / .sent_at
 * (readerless-write-census) — the showing detail communications timeline: what
 * was sent to the buyer/agent for this showing and when. TENANT-SCOPED (§4):
 * the showing must belong to the caller's own brokerage before any row is
 * returned — the showing_id filter alone is not a tenant boundary.
 */
export async function getShowingCommunicationsAction(showingId: string) {
  if (!isValidUUID(showingId)) {
    return { success: false, error: "Invalid showing ID" }
  }
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }
  const supabase = await createClient()

  const { data: showing } = await supabase
    .from("showings")
    .select("id, brokerage_id")
    .eq("id", showingId)
    .eq("brokerage_id", ctx.brokerageId)
    .maybeSingle()
  if (!showing) return { success: false, error: "Showing not found" }

  const { data, error } = await supabase
    .from("showing_communications")
    .select("id, communication_type, status, email_content, sms_content, sent_at")
    .eq("showing_id", showingId)
    .order("sent_at", { ascending: false })

  if (error) return { success: false, error: error.message }
  return { success: true, communications: data ?? [] }
}

/** The feedback request's form when no AI model is configured — the five things the personalised prompt below asks for, in
 *  plain words. Module-private (not exported: every export of a "use server" file is a public endpoint). */
function standardFeedbackForm() {
  return {
    subject: "How was the showing?",
    message: "Thanks for showing the home. A few quick answers help the seller and me a great deal.",
    questions: [
      { id: "q1", text: "Overall impression (1–10)?", type: "rating" },
      { id: "q2", text: "What did your buyers like, and what did they not?", type: "text" },
      { id: "q3", text: "How interested are they?", type: "multiple_choice", options: ["Very", "Somewhat", "Not at all"] },
      { id: "q4", text: "Any questions or concerns about the home or the price?", type: "text" },
      { id: "q5", text: "Would they like to see it again or make an offer?", type: "multiple_choice", options: ["See it again", "Make an offer", "No"] },
    ],
  }
}

/**
 * AI Showing Feedback Collection
 * Generates personalized feedback requests and analyzes responses
 */
export async function aiCollectShowingFeedback(showingId: string) {
  if (!isValidUUID(showingId)) {
    return { success: false, error: "Invalid showing ID" }
  }

  // Tenant for the AI cost ledger — SESSION (§4).
  const spendActor = await getAgentContext()
  const supabase = await createClient()

  try {
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    return await ledgerSessionAction({ brokerageId: spendActor.brokerageId ?? "", action: "showing.feedback_request.create", actor: { type: "user", userId: spendActor.userId || null, agentId: spendActor.agentId ?? null }, subject: { type: "showing", id: showingId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
    const { data: showing } = await supabase
      .from("showings")
      .select(`
        *,
        listings(${LISTING_PUBLIC_COLUMNS}),
        contacts(*)
      `)
      .eq("id", showingId)
      .single()

    if (!showing) {
      return { success: false, error: "Showing not found" }
    }

    // Generate personalized feedback request. WAVE 159 round QZ (lane FR-D): "Collect Feedback" is the showings page's
    // primary action on a completed showing, and without an AI model it THREW ("AI_GATEWAY_API_KEY is not configured") —
    // the request was never recorded. With no model the request carries the plain standard form below instead (degrade,
    // never throw); with one, the personalised form as before.
    const { text: feedbackRequest } = !process.env.AI_GATEWAY_API_KEY ? { text: JSON.stringify(standardFeedbackForm()) } : await generateText({
      brokerageId: spendActor.brokerageId,
      userId: spendActor.userId || null,
      model: "openai/gpt-4o-mini",
      prompt: `Create a personalized showing feedback request.

PROPERTY SHOWN:
- Address: ${showing.listings?.address}
- Price: $${showing.listings?.price?.toLocaleString()}
- Features: ${showing.listings?.bedrooms} bed, ${showing.listings?.bathrooms} bath

BUYER:
- Name: ${showing.contacts?.first_name}
- Looking for: ${showing.contacts?.contact_persona || "home"}

Create a warm, conversational feedback request that asks about:
1. Overall impression (1-10 scale)
2. Likes and dislikes
3. Interest level
4. Questions or concerns
5. Would they like to see it again or make an offer

JSON response:
{
  "subject": "email subject",
  "message": "personalized message",
  "questions": [
    {"id": "q1", "text": "question", "type": "rating|text|multiple_choice", "options": ["opt1"]}
  ]
}`,
    })

    let feedbackForm
    try {
      const jsonMatch = feedbackRequest.match(/\{[\s\S]*\}/)
      feedbackForm = jsonMatch ? JSON.parse(jsonMatch[0]) : {}
    } catch {
      feedbackForm = { subject: "How was your showing?", questions: [] }
    }

    // Create feedback request record
    // Live schema: showing_id, brokerage_id, sent_at, ai_analysis. The generated
    // form has no dedicated column → store under ai_analysis.feedback_form.
    const { data: feedback, error } = await supabase
      .from("showing_feedback_requests")
      .insert({
        showing_id: showingId,
        brokerage_id: (showing as any).brokerage_id ?? null,
        ai_analysis: { feedback_form: feedbackForm },
        sent_at: new Date().toISOString(),
      })
      .select()
      .single()

    if (error) throw error

    revalidatePath("/showings")

    return {
      success: true,
      feedbackForm,
      feedbackId: feedback.id,
    }
    })
  } catch (error) {
    return handleError(error, "aiCollectShowingFeedback")
  }
}

/**
 * AI Analyze Showing Feedback
 * Analyzes collected feedback to determine buyer interest and next steps
 */
export async function aiAnalyzeShowingFeedback(feedbackId: string) {
  if (!isValidUUID(feedbackId)) {
    return { success: false, error: "Invalid feedback ID" }
  }

  // Tenant for the AI cost ledger — SESSION (§4).
  const spendActor = await getAgentContext()
  const supabase = await createClient()

  try {
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    return await ledgerSessionAction({ brokerageId: spendActor.brokerageId ?? "", action: "showing.feedback.analyze", actor: { type: "user", userId: spendActor.userId || null, agentId: spendActor.agentId ?? null }, subject: { type: "showing_feedback_request", id: feedbackId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async () => {
    const { data: feedback } = await supabase
      .from("showing_feedback_requests")
      .select(`
        *,
        showings(*, listings(${LISTING_PUBLIC_COLUMNS}), contacts(*), showing_feedback(*))
      `)
      .eq("id", feedbackId)
      .single()

    // Feedback content lives on showing_feedback (joined via showing_id).
    const responses = (feedback as any)?.showings?.showing_feedback?.[0] ?? null
    if (!feedback || !responses) {
      return { success: false, error: "No feedback responses found" }
    }

    // AI Analysis of feedback
    const { text: analysis } = await generateText({
      brokerageId: spendActor.brokerageId,
      userId: spendActor.userId || null,
      model: "openai/gpt-4o",
      prompt: `Analyze this showing feedback and recommend next steps.

PROPERTY: ${feedback.showings?.listings?.address}
PRICE: $${feedback.showings?.listings?.list_price?.toLocaleString()}

BUYER FEEDBACK:
${JSON.stringify(responses, null, 2)}

Analyze and provide:
{
  "interestLevel": "high|medium|low|none",
  "interestScore": 0-100,
  "keyLikes": ["like1", "like2"],
  "keyConcerns": ["concern1", "concern2"],
  "buyerSentiment": "positive|neutral|negative",
  "recommendedActions": [
    {"action": "description", "priority": "high|medium|low", "timeline": "immediate|this_week|later"}
  ],
  "followUpMessage": "personalized follow-up message",
  "offerLikelihood": 0-100,
  "nextPropertySuggestions": ["criteria for similar properties"]
}`,
    })

    let analysisResult
    try {
      const jsonMatch = analysis.match(/\{[\s\S]*\}/)
      analysisResult = jsonMatch ? JSON.parse(jsonMatch[0]) : {}
    } catch {
      analysisResult = { interestLevel: "medium" }
    }

    // Update feedback with analysis
    await bestEffort(supabase
      .from("showing_feedback_requests")
      .update({
        ai_analysis: { ...analysisResult, analyzed_at: new Date().toISOString() },
        interest_score: analysisResult.interestScore,
      })
      .eq("id", feedbackId), "AI analysis annotation; the analysis is returned to the caller")

    // Update contact's lead score based on showing feedback
    const feedbackContactId = (feedback as any).showings?.contacts?.id ?? (feedback as any).showings?.contact_id
    // 159B / 159X3 (CLAUDE.md §3): supabase-js RESOLVES a refusal — the score write's { error } is read and the outcome is
    // REPORTED BY VALUE (leadScore), never swallowed: the analysis still returns, and the caller is told the score did not move.
    let leadScore: { adjusted: boolean; error: string | null } | null = null
    if (analysisResult.interestScore && feedbackContactId) {
      const scoreAdjustment = Math.round((analysisResult.interestScore - 50) / 5)
      const { error: scoreErr } = await supabase.rpc("adjust_lead_score", {
        p_contact_id: feedbackContactId,
        p_adjustment: scoreAdjustment,
        p_reason: "showing_feedback",
      })
      leadScore = scoreErr
        ? { adjusted: false, error: `The contact's lead score was not updated: ${scoreErr.message}` }
        : { adjusted: true, error: null }
    }

    revalidatePath("/showings")

    return {
      success: true,
      analysis: analysisResult,
      leadScore,
    }
    })
  } catch (error) {
    return handleError(error, "aiAnalyzeShowingFeedback")
  }
}

/**
 * Get AI-Powered Showing Insights
 * Dashboard analytics for showing performance
 *
 * `scope.listingId` (WAVE 159 round QZ, lane FE, measured on the running app): the single-listing showings page fed this the
 * agent's WHOLE book for 30 days and printed it as that listing's intelligence. With a listing named, the listing must be in the
 * SESSION tenant (read, error read) and only its showings are counted. The showings read now reads its error too: a refused read
 * used to come back as `{ success: true, totalShowings: 0 }` — "nothing yet" — and now it is a failure the page says out loud.
 */
export async function getAIShowingInsights(agentId: string, dateRange?: { start: string; end: string }, scope?: { listingId?: string | null }) {
  if (!isValidUUID(agentId)) {
    return { success: false, error: "Invalid agent ID" }
  }
  const listingId = scope?.listingId ?? null
  if (listingId !== null && !isValidUUID(listingId)) {
    return { success: false, error: "Invalid listing ID" }
  }

  // Tenant for the AI cost ledger — SESSION, never `agentId` (§4).
  const spendActor = await getAgentContext()
  const supabase = await createClient()
  // WAVE 159 (lane 159X2, X2-07 / R2E-12): `agentId` is a REQUEST value — any seat read (and spent the AI meter on) any agent's
  // showing book. The ONE reach rule now decides, inside the SESSION tenant, before the read or the model: the seat's own agents
  // row, or an agent it oversees (assertOverseesAgentWork — led team, overseen office, the tenant owner, the compliance review).
  if (!spendActor.isAuthenticated || !spendActor.brokerageId || !spendActor.userId) return { success: false, error: "Please sign in again." }
  if (agentId !== spendActor.agentId) {
    const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
    const reach = await assertOverseesAgentWork(createServiceClient() as never, { userId: spendActor.userId, brokerageId: spendActor.brokerageId, userType: spendActor.userType }, { agentId }, "showing book")
    if (!reach.ok) return { success: false, error: reach.error }
  }
  if (listingId !== null) {
    // The listing named must be in the SESSION's tenant — never the caller's word for it (§4). A refused read is a failure.
    const { data: ownListing, error: listingErr } = await supabase
      .from("listings")
      .select("id")
      .eq("id", listingId)
      .eq("brokerage_id", spendActor.brokerageId)
      .maybeSingle()
    if (listingErr) return { success: false, error: `The listing could not be read: ${listingErr.message}` }
    if (!ownListing) return { success: false, error: "Listing not found" }
  }

  try {
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    return await ledgerSessionAction({ brokerageId: spendActor.brokerageId ?? "", action: "showing.insights.generate", actor: { type: "user", userId: spendActor.userId || null, agentId: spendActor.agentId ?? null }, subject: { type: "ai_tool_usage", ref: "showing_insights" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { agent_id: agentId, ...(listingId !== null ? { listing_id: listingId } : {}) } }, async () => {
    let query = supabase
      .from("showings")
      .select(`
        *,
        showing_feedback_requests(interest_score, ai_analysis)
      `)
      .eq("agent_id", agentId)
      .eq("brokerage_id", spendActor.brokerageId)

    if (listingId !== null) query = query.eq("listing_id", listingId)

    if (dateRange) {
      query = query.gte("scheduled_date", dateRange.start).lte("scheduled_date", dateRange.end)
    }

    const { data: showings, error: showingsErr } = await query
    if (showingsErr) return { success: false, error: `Showings could not be read: ${showingsErr.message}` }

    if (!showings || showings.length === 0) {
      return { success: true, insights: { totalShowings: 0 } }
    }

    // Calculate metrics
    const totalShowings = showings.length
    const completedShowings = showings.filter((s: any) => s.status === "completed").length
    const cancelledShowings = showings.filter((s: any) => s.status === "cancelled").length
    const feedbackReceived = showings.filter((s: any) => s.showing_feedback_requests?.length > 0).length

    const avgInterestScore =
      showings
        .filter((s: any) => s.showing_feedback_requests?.[0]?.interest_score)
        .reduce((sum: number, s: any) => sum + (s.showing_feedback_requests[0].interest_score || 0), 0) /
        (feedbackReceived || 1)

    // AI Generate insights
    const { text: aiInsights } = await generateText({
      brokerageId: spendActor.brokerageId,
      userId: spendActor.userId || null,
      model: "openai/gpt-4o-mini",
      prompt: `Analyze showing performance and provide insights.

METRICS:
- Total Showings: ${totalShowings}
- Completed: ${completedShowings}
- Cancelled: ${cancelledShowings}
- Feedback Rate: ${((feedbackReceived / totalShowings) * 100).toFixed(1)}%
- Average Interest Score: ${avgInterestScore.toFixed(1)}

Provide brief, actionable insights:
{
  "performanceSummary": "one sentence summary",
  "strengths": ["strength1"],
  "improvements": ["improvement1"],
  "recommendations": ["recommendation1"],
  "predictedConversions": number
}`,
    })

    let insights
    try {
      const jsonMatch = aiInsights.match(/\{[\s\S]*\}/)
      insights = jsonMatch ? JSON.parse(jsonMatch[0]) : {}
    } catch {
      insights = {}
    }

    return {
      success: true,
      insights: {
        totalShowings,
        completedShowings,
        cancelledShowings,
        feedbackReceived,
        avgInterestScore,
        conversionRate: completedShowings > 0 ? ((feedbackReceived / completedShowings) * 100).toFixed(1) : 0,
        ...insights,
      },
    }
    })
  } catch (error) {
    return handleError(error, "getAIShowingInsights")
  }
}
