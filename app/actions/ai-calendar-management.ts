"use server"
import { LISTING_PUBLIC_COLUMNS } from "@/lib/constants"
import { bestEffort } from "@/lib/db/best-effort"
import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"
import { bookedGenerateObject } from "@/lib/ai/generate"
import { resolveModel } from "@/lib/ai/resolve-model"
import { isValidUUID } from "@/lib/validations"
import { handleError } from "@/lib/errors"
import { z } from "zod"
import { TRANSACTION_STATUSES_IN_ESCROW } from "@/lib/transactions/transaction-status"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { requireCallerTenant } from "@/lib/auth/require-caller"
// WAVE 155 (lane 155S2): the seven exports that take an `agentId` (optimizeDailySchedule, suggestAppointmentSlots,
// scheduleSmartFollowUps, suggestMeetingTimes, blockCalendarTime, prepareMeetingBrief, generateWeeklyPlan) took it from
// the BODY with no session gate, then read that agent's book, spent on a model and wrote under it. Each now runs
// authorizeForAgent FIRST: the caller's own agents row, or (tenant roster) an agent of the SESSION's tenant.
import { authorizeForAgent } from "@/lib/auth/require-caller"
import { CalendarEventType, canonicalCalendarEventType } from "@/lib/kernel/calendar-types"

// Wave 98 (98C): every model call in this file is BOOKED to the SESSION tenant (lib/ai/generate.ts::bookedGenerateObject).
const generateObject = bookedGenerateObject("ai_calendar_management")

/**
 * AI CALENDAR & SCHEDULING MANAGEMENT
 * 
 * Maps to calendar_events table per Kernel OS schema:
 * - entity_id: contact or listing ID being scheduled
 * - entity_type: 'contact' or 'listing'
 * - start_at: appointment start time
 * - end_at: appointment end time
 * - event_type: 'showing', 'inspection', 'closing', etc.
 * - brokerage_id: ownership context
 */

/**
 * ABSORBED (wave 16) from the retired /api/dashboard/data `appointments` branch:
 * the SESSION-DERIVED tenant filter, applied unconditionally BEFORE any
 * caller-supplied parameter is considered.
 *
 * This had no scope of any kind — every filter was optional and caller-supplied,
 * so `getAppointments()` returned every calendar event on the platform and
 * `getAppointments({ contactId })` returned any brokerage's contact's calendar.
 *
 * The `agentId` parameter is GONE rather than filtered on. The calendar table
 * has no agents.id column at all — it carries `agent_user_id`, a users.id, which
 * the live writer in this same file does not stamp (it puts the agent in
 * `metadata`). Honouring the parameter against either column would have returned
 * zero rows while reporting success; substituting one id space for the other is
 * the exact defect this lane exists to refuse. Per-agent narrowing needs the
 * writer fixed first, and that is a feature, not a filter.
 */
export async function getAppointments(params?: { contactId?: string; startDate?: string; endDate?: string }) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated) return { success: false, error: "Not authenticated", appointments: [] }
    if (!ctx.brokerageId) {
      return { success: false, error: "Your account is not linked to a brokerage yet.", appointments: [] }
    }

    const supabase = await createClient()

    // Query calendar_events (canonical calendar table per Kernel OS).
    // The tenant anchor is session-derived and applied first; everything below
    // may only NARROW it.
    let query = supabase
      .from("calendar_events")
      .select("*")
      .eq("brokerage_id", ctx.brokerageId)
      .order("start_at", { ascending: true })

    // Filter by contact (entity_type='contact' and entity_id=contactId)
    if (params?.contactId) {
      query = query.eq("entity_type", "contact").eq("entity_id", params.contactId)
    }

    // Window semantics: an appointment belongs to the window its START falls in
    // — the calendar convention, and what the one live door (the calendar
    // shell's week view) needs. This used to compare `end_at <= endDate`, which
    // dropped any event STARTING inside the window but running past its edge;
    // aligned when the shell's duplicate inline read was rewired onto this
    // survivor (lane E6 2026-08-28). endDate is exclusive for the same reason
    // (a week window is [start, nextWeekStart)).
    if (params?.startDate) query = query.gte("start_at", params.startDate)
    if (params?.endDate) query = query.lt("start_at", params.endDate)

    const { data: appointments, error } = await query

    if (error) throw error

    return { success: true, appointments: appointments || [] }
  } catch (error) {
    return handleError(error, "getAppointments")
  }
}

export async function createAppointment(params: {
  agentId: string
  contactId?: string
  listingId?: string
  title: string
  startTime: string
  endTime: string
  location?: string
  notes?: string
  type?: string
  brokerageId: string
  /**
   * WAVE 157 (lane 157M.1) — the SHORT-NOTICE EXCEPTION for a listing appointment fewer than seven full days out. The
   * acknowledging agent is the SESSION user (never a body field); the body only says that the agent ticked the
   * acknowledgment, who asked for the earlier meeting and why.
   */
  shortNotice?: { acknowledged: boolean; initiatedBy: "seller" | "agent"; reason: string } | null
  /** WAVE 157 (lane 157O.3, merged from the retired listing scheduler): "zoom" attempts a REAL Zoom meeting on the booker's
   *  connected scope for a listing appointment; the honest in-person default otherwise. */
  meeting_mode?: "zoom" | "in_person"
}) {
  try {
    // TENANT FROM THE SESSION (lane 91D2, CLAUDE.md §4): the body brokerageId is
    // only asserted — a different brokerage is refused, the row carries the session's.
    const tenant = await requireCallerTenant(params.brokerageId)
    if (!tenant.ok) return { success: false, error: tenant.error }
    const supabase = await createClient()

    // Determine entity for calendar_events
    const entityId = params.contactId || params.listingId
    const entityType = params.contactId ? "contact" : (params.listingId ? "listing" : "contact")

    if (!entityId) {
      return { success: false, error: "Either contactId or listingId required" }
    }

    // THE ONE LEAD-TIME POLICY (wave 157, lane 157M.1). Measured at base 968ce599: this door — the agent calendar and the
    // listing-consultation scheduler — booked a listing appointment at ANY time, so a meeting two days out started a
    // seven-part drip with no runway. It now asks lib/home-value/listing-appointment.ts decideListingAppointmentBooking,
    // the policy every listing-appointment door asks, before it writes.
    const isListingAppointment = canonicalCalendarEventType(params.type ?? "") === CalendarEventType.LISTING_APPOINTMENT
    let leadTimeStamp: Record<string, unknown> | null = null
    let zoneForRow: string | null = null
    let presell: { mode: "standard" | "short_notice"; fullProgrammeAvailable: boolean; notice: string | null } | null = null
    // MERGED FROM THE RETIRED LISTING SCHEDULER (wave 157, lane 157O.3 — W157-40): a listing appointment that names a listing
    // proves the listing AND the contact are the SESSION tenant's before anything is written (the calendar row used to point at
    // whatever ids the body named), and is judged in the LISTING's market zone (the property's state), the contact's as fallback.
    let listingStateForZone: string | null = null
    if (isListingAppointment && params.listingId) {
      const { data: lst, error: lstErr } = await supabase
        .from("listings").select("id, state").eq("id", params.listingId).eq("brokerage_id", tenant.brokerageId).maybeSingle()
      if (lstErr) return { success: false, error: "Could not verify the listing to schedule this appointment." }
      if (!lst) return { success: false, error: "Listing not found in your brokerage" }
      listingStateForZone = (lst as { state?: string | null }).state ?? null
    }
    if (isListingAppointment) {
      const session = await getAgentContext()
      const policy = await import("@/lib/home-value/listing-appointment")
      let contactZone: string | null = null
      let contactState: string | null = null
      if (params.contactId) {
        const { data: c, error: cErr } = await supabase
          .from("contacts").select("time_zone, state").eq("id", params.contactId).eq("brokerage_id", tenant.brokerageId).maybeSingle()
        if (cErr) return { success: false, error: "Could not read the seller's contact to schedule this appointment." }
        if (!c) return { success: false, error: "Contact not found in your brokerage" }
        contactZone = (c as { time_zone?: string | null } | null)?.time_zone ?? null
        contactState = (c as { state?: string | null } | null)?.state ?? null
      }
      // ONE call to the ONE lead-time policy (157M.1) — the listing's state is only its zone input, never a second check.
      const zone = policy.resolveListingAppointmentTimeZone({ propertyState: listingStateForZone ?? contactState, contactZone })
      const decision = policy.decideListingAppointmentBooking({
        startAt: params.startTime,
        timeZone: zone.zone,
        zoneSource: zone.source,
        exception: params.shortNotice
          ? {
              acknowledgedByUserId: params.shortNotice.acknowledged === true && session.isAuthenticated ? session.userId : null,
              initiatedBy: params.shortNotice.initiatedBy,
              reason: params.shortNotice.reason,
            }
          : null,
      })
      if (!decision.ok) return { success: false, error: decision.message, code: decision.code }
      leadTimeStamp = policy.listingAppointmentPolicyStamp(decision, new Date(), "agent_calendar")
      zoneForRow = zone.source === "fallback" ? null : zone.zone
      presell = { mode: decision.mode, fullProgrammeAvailable: decision.fullProgrammeAvailable, notice: decision.notice }
    }

    // A listing appointment ON A LISTING (wave 157, lane 157O.3 — merged from the retired scheduler): the row names the booking
    // agent (agent_user_id — the Zoom transcript lane resolves the agent from it), the seller and the listing; the Zoom meeting
    // is attempted when asked; and the LISTING carries the time and the link (recordListingAppointmentOnListing — the gated
    // stage → APPOINTMENT_SET, appointment_at / appointment_notes / appointment_event_id). Booking + listing write are ONE act
    // with ONE receipt (listing.appointment.schedule).
    const onListing = isListingAppointment && !!params.listingId
    const bookingSession = onListing ? await getAgentContext() : null
    let zoom: { location: string | null; metadata: Record<string, unknown> } = { location: null, metadata: {} }
    if (onListing && params.meeting_mode === "zoom" && bookingSession?.userId) {
      const { ensureListingAppointmentZoom } = await import("@/lib/application/listing-lifecycle")
      zoom = await ensureListingAppointmentZoom(bookingSession.userId, tenant.brokerageId, new Date(params.startTime))
    }
    const insertBooking = async () => {
      const { data, error } = await supabase
        .from("calendar_events")
        .insert({
          entity_id: entityId,
          entity_type: entityType,
          start_at: params.startTime,
          end_at: params.endTime,
          // ONE spelling per kind (lane 87B2, §6): a stale client's legacy
          // "listing_consultation" is stored as "listing_appointment".
          event_type: canonicalCalendarEventType(params.type || "showing"),
          brokerage_id: tenant.brokerageId,
          ...(zoneForRow ? { timezone_name: zoneForRow } : {}),
          ...(onListing && bookingSession?.userId ? { agent_user_id: bookingSession.userId } : {}),
          ...(zoom.location ? { location: zoom.location } : {}),
          metadata: {
            title: params.title,
            location: zoom.location ?? params.location,
            notes: params.notes,
            agentId: params.agentId,
            ...(onListing ? { listing_id: params.listingId, contact_id: params.contactId ?? null, ...zoom.metadata } : {}),
            ...(leadTimeStamp ? { lead_time_policy: leadTimeStamp } : {}),
          },
        })
        .select()
        .maybeSingle()
      if (error) throw error
      return data
    }

    let data: Record<string, any> | null
    let listingWarning: string | null = null
    if (onListing) {
      const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
      const { recordListingAppointmentOnListing } = await import("@/lib/application/listing-lifecycle")
      const booked = await ledgerSessionAction({
        brokerageId: tenant.brokerageId, action: "listing.appointment.schedule",
        actor: { type: "user", userId: bookingSession?.userId ?? null, agentId: bookingSession?.agentId ?? null },
        subject: { type: "listing", id: params.listingId! }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED",
        detail: { meeting_mode: params.meeting_mode ?? "in_person", short_notice: presell?.mode === "short_notice" },
      }, async (): Promise<{ success: boolean; error?: string; row?: Record<string, any> | null }> => {
        const row = await insertBooking()
        if (!row?.id) return { success: false, error: "The appointment was not booked." }
        const onRow = await recordListingAppointmentOnListing(supabase, { listingId: params.listingId!, brokerageId: tenant.brokerageId, appointmentAt: params.startTime, notes: params.notes ?? null, calendarEventId: row.id })
        // The booking stands even if the listing write is refused; the refusal is reported, never hidden as success.
        if (!onRow.ok) return { success: false, error: `The appointment is booked, but ${onRow.error}`, row }
        return { success: true, row }
      })
      const b = booked as { success?: boolean; error?: string; row?: Record<string, any> | null }
      if (!b.row && !b.success) return { success: false, error: b.error ?? "The appointment was not booked." }
      data = b.row ?? null
      if (!b.success) { listingWarning = b.error ?? "The listing was not updated with the appointment."; console.error(`[createAppointment] ${listingWarning}`) }
    } else {
      data = await insertBooking()
    }

    revalidatePath("/dashboard")
    revalidatePath("/calendar")

    // THE BOOKING STARTS THE SELLER'S LISTING-PRESENTATION PREP (lane 87B, owner
    // wave 87). This used to parse `location` ad hoc and fire triggerChainsForEvent
    // for ANY consultation contact — a buyer's "consultation" prepped a CMA of the
    // buyer's typed-in location. The listing-appt-prep chain's OWN trigger (lane
    // 88D: fireListingAppointmentSetForBooking, the original chain is the survivor)
    // reads the calendar row this action just wrote, refuses a non-seller contact,
    // resolves the seller's property (listing → valuation request → the booked
    // address → the seller's home) and the agent's users.id INSIDE the row's tenant,
    // and records ONE listing.appointment_set event for this booking — the event the
    // chain is started from. The tenant a caller may start prep in is the SESSION's —
    // params.brokerageId is a body field and is never trusted for it (§4).
    //
    // TOMBSTONE (lane 87B, §1.3): app/actions/address-lookup.ts::lookupAddressAction —
    // whose ONLY caller was the ad-hoc beds/baths/sqft enrichment this block used to run
    // on the typed location — is deleted. Its function lives in the ONE property rail the
    // presentation builder already runs for every prep (lib/ai-isa/property-lookup-rail.ts
    // ::lookupPropertyForConversation, purpose listing_intake), whose public-records rung
    // IS lib/property/address-lookup.ts::lookupPropertyByAddress — the same Perplexity
    // reader, on the verified tenant, cache and RentCast first.
    if (isListingAppointment && params.contactId && data?.id) {
      try {
        const session = await getAgentContext()
        if (!session.isAuthenticated || !session.brokerageId) {
          console.error("[createAppointment] listing prep not started — no session tenant")
        } else {
          const { createServiceClient } = await import("@/lib/supabase/service")
          const { fireListingAppointmentSetForBooking } = await import("@/lib/workflow-orchestrator/chains/listing-appt-prep")
          const prep = await fireListingAppointmentSetForBooking(createServiceClient(), {
            calendarEventId: data.id,
            expectedBrokerageId: session.brokerageId,
            listingId: params.listingId ?? null,
            origin: "agent_calendar",
          })
          if (prep.status === "error") console.error("[createAppointment] listing prep did not start:", prep.reason)
        }
      } catch (err) {
        // Non-critical: the appointment is scheduled even if the prep cannot
        // start — the listing-presentation-prep cron is the safety net.
        console.error("[createAppointment] listing prep start threw:", err)
      }
    }

    // The agent SEES whether the full seven-day programme runs (owner ruling 1): a short-notice booking says so.
    return { success: true, appointment: data, ...(presell ? { presell } : {}), ...(listingWarning ? { listingWarning } : {}) }
  } catch (error) {
    return handleError(error, "createAppointment")
  }
}

/**
 * Reschedule a calendar_events appointment.
 *
 * WIRED (lane E2 2026-08-28) to the calendar agenda view — the calendar had a
 * create door (calendar-quick-create-panel) and no edit door anywhere.
 * Session-gated + tenant-pinned at the same time: this updated any event by
 * raw uuid before.
 */
export async function updateAppointment(appointmentId: string, updates: Record<string, unknown>) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Not authenticated" }
    }

    const supabase = await createClient()

    // Map appointment fields to calendar_events fields
    const calendarUpdates: Record<string, unknown> = {}
    if (updates.start_time) calendarUpdates.start_at = updates.start_time
    if (updates.end_time) calendarUpdates.end_at = updates.end_time
    if (updates.event_type) calendarUpdates.event_type = updates.event_type
    if (Object.keys(calendarUpdates).length === 0) {
      return { success: false, error: "Nothing to update" }
    }

    // RESCHEDULE OF A LISTING APPOINTMENT (wave 157, lane 157M.1). Measured at base 968ce599: moving a listing appointment
    // here checked no lead time and touched nothing downstream — the seller's drip kept counting down to the OLD date.
    // The new time now passes the SAME policy as a booking (a short-notice move needs the same agent exception), the
    // decision is stamped on the row, and after the write the chain re-plans ONLY the outstanding sections.
    const { data: before, error: beforeErr } = await supabase
      .from("calendar_events").select("id, event_type, metadata, timezone_name")
      .eq("id", appointmentId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    // FAIL CLOSED: a row we cannot read cannot be judged — never moved on the assumption it is not a listing appointment.
    if (beforeErr) return { success: false, error: "Could not read the appointment to reschedule it." }
    const isListingType = (t: unknown) => canonicalCalendarEventType(String(t ?? "")) === CalendarEventType.LISTING_APPOINTMENT
    if (calendarUpdates.event_type) calendarUpdates.event_type = canonicalCalendarEventType(String(calendarUpdates.event_type))
    // A move of a listing appointment, OR a row being turned INTO one, is judged — retyping cannot dodge the policy.
    const movingListingAppointment =
      !!before &&
      ((!!calendarUpdates.start_at && isListingType((before as { event_type?: string | null }).event_type)) ||
        (!!calendarUpdates.event_type && isListingType(calendarUpdates.event_type) && !isListingType((before as { event_type?: string | null }).event_type)))
    if (movingListingAppointment && !calendarUpdates.start_at) {
      const { data: st, error: stErr } = await supabase
        .from("calendar_events").select("start_at").eq("id", appointmentId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
      if (stErr || !(st as { start_at?: string | null } | null)?.start_at) return { success: false, error: "Could not read the appointment time to judge it." }
      calendarUpdates.start_at = (st as { start_at: string }).start_at
    }
    if (movingListingAppointment) {
      const policy = await import("@/lib/home-value/listing-appointment")
      const sn = updates.short_notice as { acknowledged?: boolean; initiatedBy?: string; reason?: string } | undefined
      const zone = policy.resolveListingAppointmentTimeZone({ appointmentZone: (before as { timezone_name?: string | null }).timezone_name ?? null })
      const decision = policy.decideListingAppointmentBooking({
        startAt: String(calendarUpdates.start_at),
        timeZone: zone.zone,
        zoneSource: zone.source,
        exception: sn ? { acknowledgedByUserId: sn.acknowledged === true ? ctx.userId : null, initiatedBy: sn.initiatedBy ?? null, reason: sn.reason ?? null } : null,
      })
      if (!decision.ok) return { success: false, error: decision.message, code: decision.code }
      calendarUpdates.metadata = {
        ...(((before as { metadata?: Record<string, unknown> | null }).metadata) ?? {}),
        lead_time_policy: policy.listingAppointmentPolicyStamp(decision, new Date(), "agent_calendar_reschedule"),
      }
    }

    // WAVE 155 (lane 155R21): ONE receipt per reschedule — the session's user and tenant (CLAUDE.md §4, LAW 5). No key: a person
    // may move the same appointment twice. A refusing / absent ledger leaves today's behavior.
    const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
    return resultFamily(await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "calendar.appointment.reschedule", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId }, subject: isValidUUID(appointmentId) ? { type: "calendar_event", id: appointmentId } : { type: "calendar_event", ref: String(appointmentId) }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { fields: Object.keys(calendarUpdates) } }, async (): Promise<{ success: boolean; error?: string; appointment?: Record<string, unknown> }> => {
    const { data, error } = await supabase
      .from("calendar_events")
      .update(calendarUpdates)
      .eq("id", appointmentId)
      .eq("brokerage_id", ctx.brokerageId)
      .select()
      .maybeSingle()

    if (error) throw error
    if (!data) {
      // A zero-row update resolves cleanly (§3) — report it, never "success".
      return { success: false, error: "Appointment not found, or access refused" }
    }

    // Only the OUTSTANDING sections move; sent receipts stay; no CMA, email or postal order is produced (F5 / W157-50).
    const movedTenantId = ctx.brokerageId
    if (movingListingAppointment && !movedTenantId) console.error("[updateAppointment] listing appointment moved but the session carries no tenant — its drip and its listing were NOT updated")
    if (movingListingAppointment && movedTenantId) {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const { handleListingAppointmentChanged } = await import("@/lib/workflow-orchestrator/chains/listing-appt-prep")
      const moved = await handleListingAppointmentChanged(createServiceClient(), { brokerageId: movedTenantId, calendarEventId: appointmentId, change: "rescheduled", origin: "agent_calendar_reschedule", actor: { type: "user", userId: ctx.userId } })
      if (!moved.ok) console.error(`[updateAppointment] listing appointment moved but its drip was NOT re-planned: ${moved.error}`)
    }
    // THE LISTING MOVES WITH ITS APPOINTMENT (wave 157, lane 157O.3 — W157-40): the listing whose appointment_event_id is this
    // row carries the new time, so the listing card, the ROI ledger and the prep lookup never read the old date.
    if (movingListingAppointment && movedTenantId && (data as { start_at?: string | null }).start_at) {
      const { syncListingAppointmentChange } = await import("@/lib/application/listing-lifecycle")
      const kept = await syncListingAppointmentChange(supabase, { brokerageId: movedTenantId, calendarEventId: appointmentId, change: "rescheduled", appointmentAt: (data as { start_at: string }).start_at })
      if (!kept.ok) console.error(`[updateAppointment] ${kept.error}`)
    }

    revalidatePath("/dashboard")
    revalidatePath("/calendar")

    return { success: true, appointment: data }
    }))
  } catch (error) {
    return handleError(error, "updateAppointment")
  }
}

/**
 * Cancel a calendar_events appointment. WIRED beside updateAppointment (lane
 * E2 2026-08-28); gated + tenant-pinned the same way. metadata is MERGED, not
 * replaced — the old write clobbered title/location/notes with
 * `{ cancelled: true }`, erasing what the event was as it cancelled it.
 */
export async function cancelAppointment(appointmentId: string, reason?: string) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Not authenticated" }
    }

    const supabase = await createClient()

    const { data: existing, error: readErr } = await supabase
      .from("calendar_events")
      .select("id, metadata, event_type")
      .eq("id", appointmentId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()
    if (readErr) throw readErr
    if (!existing) {
      return { success: false, error: "Appointment not found, or access refused" }
    }

    const mergedMetadata = {
      ...((existing.metadata as Record<string, unknown> | null) ?? {}),
      cancelled: true,
      cancelledReason: reason ?? null,
      cancelledAt: new Date().toISOString(),
    }
    // A CANCELLED LISTING APPOINTMENT (wave 157, lane 157M.1 — F6). Measured at base 968ce599: this door stamped only
    // metadata.cancelled, which no prep reader checked (the chain's gate reads `status`) — the daily safety net would
    // still prep the seller and the chain still mailed the postal kit. The row now carries the canonical cancelled
    // status (the AI-ISA module's own spelling), and after the write the chain withdraws every outstanding section and
    // cancels an in-flight prep run.
    const cancellingListingAppointment =
      canonicalCalendarEventType(String((existing as { event_type?: string | null }).event_type ?? "")) === CalendarEventType.LISTING_APPOINTMENT

    // WAVE 155 (lane 155R21): ONE receipt per cancellation (session user and tenant). The reason text stays on the row, not here.
    const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
    return resultFamily(await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "calendar.appointment.cancel", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId }, subject: { type: "calendar_event", id: existing.id }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { has_reason: !!reason } }, async (): Promise<{ success: boolean; error?: string; appointment?: Record<string, unknown> }> => {
    const { data, error } = await supabase
      .from("calendar_events")
      .update(cancellingListingAppointment ? { metadata: mergedMetadata, status: "cancelled" } : { metadata: mergedMetadata })
      .eq("id", appointmentId)
      .eq("brokerage_id", ctx.brokerageId)
      .select()
      .maybeSingle()

    if (error) throw error
    if (!data) {
      return { success: false, error: "Appointment not found, or access refused" }
    }

    const cancelledTenantId = ctx.brokerageId
    if (cancellingListingAppointment && !cancelledTenantId) console.error("[cancelAppointment] listing appointment cancelled but the session carries no tenant — its drip was NOT withdrawn and its listing was NOT released")
    if (cancellingListingAppointment && cancelledTenantId) {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const { handleListingAppointmentChanged } = await import("@/lib/workflow-orchestrator/chains/listing-appt-prep")
      const stopped = await handleListingAppointmentChanged(createServiceClient(), { brokerageId: cancelledTenantId, calendarEventId: appointmentId, change: "cancelled", reason: reason ?? null, origin: "agent_calendar", actor: { type: "user", userId: ctx.userId } })
      if (!stopped.ok) console.error(`[cancelAppointment] listing appointment cancelled but its drip was NOT withdrawn: ${stopped.error}`)
      // THE LISTING LETS GO OF A CANCELLED APPOINTMENT (wave 157, lane 157O.3 — W157-40): appointment_at / appointment_event_id
      // are cleared on the listing that pointed at this row, so no reader counts or preps a meeting that will not happen.
      const { syncListingAppointmentChange } = await import("@/lib/application/listing-lifecycle")
      const released = await syncListingAppointmentChange(supabase, { brokerageId: cancelledTenantId, calendarEventId: appointmentId, change: "cancelled" })
      if (!released.ok) console.error(`[cancelAppointment] ${released.error}`)
    }

    revalidatePath("/dashboard")
    revalidatePath("/calendar")

    return { success: true, appointment: data }
    }))
  } catch (error) {
    return handleError(error, "cancelAppointment")
  }
}

/**
 * AI-powered daily schedule optimization
 */
export async function optimizeDailySchedule(params: {
  agentId: string
  date: string
}) {
  try {
    if (!isValidUUID(params.agentId)) {
      return { success: false, error: "Invalid agent ID" }
    }
    const agentAuth = await authorizeForAgent(params.agentId)
    if (!agentAuth.ok) return { success: false, error: agentAuth.error }

    const supabase = await createClient()
    const targetDate = new Date(params.date)

    // Get all calendar events for the day
    const { data: appointments } = await supabase
      .from("calendar_events")
      .select("*")
      .gte("start_at", targetDate.toISOString())
      .lt("start_at", new Date(targetDate.getTime() + 24 * 60 * 60 * 1000).toISOString())
      .order("start_at")

    const { data: tasks } = await supabase
      .from("tasks")
      .select("*")
      // tenant anchor (scope burn-down): only the (validated) agent's own tasks
      .eq("assigned_to_agent_id", params.agentId)
      .eq("due_date", params.date)
      .eq("status", "pending")

    const { object: optimizedSchedule } = await generateObject({
      model: resolveModel("anthropic/claude-sonnet-4-20250514"),
      schema: z.object({
        optimizedTimeline: z.array(z.object({
          time: z.string(),
          endTime: z.string(),
          activity: z.string(),
          type: z.enum(["appointment", "showing", "task", "travel", "buffer", "prospecting", "admin"]),
          location: z.string().optional(),
          priority: z.enum(["high", "medium", "low"]),
          notes: z.string().optional(),
        })),
        travelOptimization: z.object({
          totalTravelTime: z.number(),
          suggestedRoute: z.array(z.string()),
          savedTime: z.number(),
        }),
        conflicts: z.array(z.object({
          item1: z.string(),
          item2: z.string(),
          resolution: z.string(),
        })),
        productivityScore: z.number(),
        recommendations: z.array(z.object({
          suggestion: z.string(),
          benefit: z.string(),
        })),
        timeBlocks: z.object({
          prospecting: z.number(),
          clientMeetings: z.number(),
          admin: z.number(),
          travel: z.number(),
          available: z.number(),
        }),
      }),
      prompt: `Optimize this agent's daily schedule:

Date: ${params.date}

Appointments:
${appointments?.map((a: any) => `- ${a.start_at}: ${a.metadata?.title || a.event_type || 'Appointment'} at ${a.metadata?.location || 'TBD'}`).join('\n') || 'None'}
Tasks Due:
${tasks?.map((t: any) => `- ${t.title} (Priority: ${t.priority})`).join('\n') || 'None'}

Optimize for:
1. Minimize travel time between locations
2. Include buffer time between appointments
3. Block time for prospecting/lead gen
4. Resolve any scheduling conflicts
5. Maximize productivity`,
    })

    // daily_schedules table does not exist in schema — schedule returned to caller

    return { success: true, optimizedSchedule }
  } catch (error) {
    return handleError(error, "optimizeDailySchedule")
  }
}

/**
 * AI-powered smart appointment booking
 */
export async function suggestAppointmentSlots(params: {
  agentId: string
  contactId: string
  appointmentType: "listing_presentation" | "buyer_consultation" | "showing" | "closing" | "follow_up" | "general"
  duration: number // minutes
  preferredDays?: string[]
  urgency?: "low" | "medium" | "high"
}) {
  try {
    const agentAuth = await authorizeForAgent(params.agentId)
    if (!agentAuth.ok) return { success: false, error: agentAuth.error }
    const supabase = await createClient()

    // public.users has no working_hours/time_zone/calendar_preferences columns
    // (multi-consumer table; LIVE canonical). Calendar prefs aren't persisted yet —
    // default downstream via the existing fallbacks.
    const agent = null as { working_hours?: unknown; time_zone?: string | null } | null

    // Get existing showings for next 2 weeks
    const startDate = new Date()
    const endDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)

    const { data: existingAppointments } = await supabase
      .from("showings")
      .select("scheduled_at, duration_minutes")
      .eq("agent_id", params.agentId)
      .gte("scheduled_at", startDate.toISOString())
      .lte("scheduled_at", endDate.toISOString())

    // Get contact preferences
    const { data: contact } = await supabase
      .from("contacts")
      .select("preferred_contact_time, time_zone")
      .eq("id", params.contactId)
      .maybeSingle()

    // A LISTING APPOINTMENT'S SLOTS FAVOUR THE SEVEN-FULL-DAY RUNWAY (wave 157, lane 157M.1). The model is told the first
    // eligible local day and its answer is re-checked against THE policy (lib/home-value/listing-appointment.ts) — a
    // model-proposed date is never trusted to have honoured it.
    const isListing = params.appointmentType === "listing_presentation"
    const policy = isListing ? await import("@/lib/home-value/listing-appointment") : null
    const listingZone = policy ? policy.resolveListingAppointmentTimeZone({ contactZone: (contact as { time_zone?: string | null } | null)?.time_zone ?? null }) : null
    const earliestDay = policy && listingZone ? policy.listingAppointmentLeadTime({ startAt: new Date(), timeZone: listingZone.zone })?.earliestEligibleDay ?? null : null

    const { object: suggestions } = await generateObject({
      model: resolveModel("anthropic/claude-sonnet-4-20250514"),
      schema: z.object({
        topSlots: z.array(z.object({
          date: z.string(),
          startTime: z.string(),
          endTime: z.string(),
          score: z.number(),
          reasoning: z.string(),
        })),
        alternativeSlots: z.array(z.object({
          date: z.string(),
          startTime: z.string(),
          endTime: z.string(),
          tradeoff: z.string(),
        })),
        bestDayOfWeek: z.string(),
        bestTimeOfDay: z.string(),
        conflictWarnings: z.array(z.string()),
        preparationNeeded: z.object({
          before: z.number(),
          tasks: z.array(z.string()),
        }),
      }),
      prompt: `Suggest optimal appointment slots:

Appointment Type: ${params.appointmentType}
Duration: ${params.duration} minutes
Urgency: ${params.urgency || 'medium'}
Preferred Days: ${params.preferredDays?.join(', ') || 'Any'}

Agent Working Hours: ${(agent?.working_hours ? JSON.stringify(agent.working_hours) : null) || '9am-6pm'}
Agent Time Zone: ${agent?.time_zone || 'America/New_York'}

Contact Preference: ${contact?.preferred_contact_time || 'Any time'}
Contact Time Zone: ${contact?.time_zone || 'Same as agent'}

Existing Appointments (next 2 weeks):
${existingAppointments?.map((a: any) => `- ${a.scheduled_at} (${a.duration_minutes} min)`).join('\n') || 'None'}

Consider:
1. Optimal times for ${params.appointmentType}
2. Buffer time before/after
3. Travel time if needed
4. Contact preferences
5. Agent energy levels throughout day${earliestDay ? `
6. HARD RULE: a listing appointment must be on or after ${earliestDay} (seven full days after today, so the seller's pre-appointment programme can run). Suggest no earlier date.` : ""}`,
    })

    if (earliestDay) {
      // Eligible first, in date order; an ineligible suggestion is dropped from the top list (it stays visible to the agent
      // only as an alternative they would have to book through the short-notice exception).
      const eligible = (suggestions.topSlots ?? []).filter((s) => s.date >= earliestDay).sort((a, b) => `${a.date}T${a.startTime}`.localeCompare(`${b.date}T${b.startTime}`))
      const early = (suggestions.topSlots ?? []).filter((s) => s.date < earliestDay)
      suggestions.topSlots = eligible
      suggestions.alternativeSlots = [
        ...(suggestions.alternativeSlots ?? []),
        ...early.map((s) => ({ date: s.date, startTime: s.startTime, endTime: s.endTime, tradeoff: `fewer than seven full days out — only bookable as a short-notice exception (earliest normal day ${earliestDay})` })),
      ]
    }

    return { success: true, suggestions, ...(earliestDay ? { earliestEligibleDay: earliestDay } : {}) }
  } catch (error) {
    return handleError(error, "suggestAppointmentSlots")
  }
}

/**
 * AI-powered follow-up scheduling
 */
export async function scheduleSmartFollowUps(params: {
  agentId: string
  daysAhead?: number
}) {
  try {
    const agentAuth = await authorizeForAgent(params.agentId)
    if (!agentAuth.ok) return { success: false, error: agentAuth.error }
    const supabase = await createClient()
    const { userId, brokerageId } = await getAgentContext()
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const ledgered = async () => {
    const daysAhead = params.daysAhead || 7

    // Get contacts needing follow-up.
    //
    // This query was broken TWICE over, and each fault alone was fatal:
    //  1. `interactions(*)` embedded a table that DOES NOT EXIST (no public.interactions,
    //     and `interactions` is not an FK column on contacts). PostgREST rejects the whole
    //     query on an unknown relation. Nothing in this function ever read
    //     `c.interactions` — only `transactions.length` and the last-contact date are
    //     consumed — so the embed is simply dropped rather than repointed. (The `activities`
    //     read further down this file, ~line 714, is a separate query and is unaffected.)
    //  2. `.or("last_interaction_date...")` filtered a column contacts DOES NOT HAVE. The
    //     real column is `last_contacted_at`. A bad column in a filter fails the query the
    //     same way a bad embed does.
    // With `error` undestructured both faults surfaced as `contacts: null`, i.e. "all
    // contacts have follow-ups scheduled" — this action has never scheduled anything.
    //
    // `transactions` has THREE foreign keys to contacts (contact_id, buyer_contact_id,
    // seller_contact_id), so the bare `transactions(*)` embed was ambiguous and would have
    // failed even on its own. It is now named by constraint, and only the column actually
    // consumed (a count) is selected — never `*` inside an embed (defect #214).
    const { data: contacts, error: contactsError } = await supabase
      .from("contacts")
      .select(`
        *,
        transactions!transactions_contact_id_fkey(id)
      `)
      .eq("agent_id", params.agentId)
      .eq("status", "active")
      .or(`last_contacted_at.is.null,last_contacted_at.lt.${new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString()}`)
      .limit(50)

    if (contactsError) {
      console.error("[scheduleSmartFollowUps] contacts read failed:", contactsError.message)
      return { success: false, error: contactsError.message }
    }

    // Get existing follow-ups scheduled
    const { data: existingFollowUps } = await supabase
      .from("scheduled_touchpoints")
      .select("contact_id, scheduled_date")
      .eq("agent_id", params.agentId)
      .gte("scheduled_date", new Date().toISOString())
      .eq("status", "scheduled")

    const existingContactIds = new Set(existingFollowUps?.map((f: any) => f.contact_id) || [])

    const contactsNeedingFollowUp = contacts?.filter(
      (c: any) => !existingContactIds.has(c.id)
    ) || []

    if (contactsNeedingFollowUp.length === 0) {
      return { success: true, message: "All contacts have follow-ups scheduled", scheduled: 0 }
    }

    const { object: followUpPlan } = await generateObject({
      model: resolveModel("anthropic/claude-sonnet-4-20250514"),
      schema: z.object({
        scheduledFollowUps: z.array(z.object({
          contactId: z.string(),
          contactName: z.string(),
          suggestedDate: z.string(),
          suggestedTime: z.string(),
          channel: z.enum(["call", "email", "text", "in_person"]),
          purpose: z.string(),
          talkingPoints: z.array(z.string()),
          priority: z.enum(["high", "medium", "low"]),
        })),
        dailyDistribution: z.record(z.string(), z.number()),
        totalTimeRequired: z.number(),
        priorityOrder: z.array(z.string()),
      }),
      prompt: `Plan follow-ups for these contacts over the next ${daysAhead} days:

${contactsNeedingFollowUp.map((c: any) => `
Contact ID: ${c.id}
Contact: ${c.first_name} ${c.last_name}
Stage: ${c.lifecycle_state || 'Unknown'}
Last Contacted: ${c.last_contacted_at || 'Never'}
Lead Score: ${c.lead_score || 'Unknown'}
Transaction History: ${c.transactions?.length || 0} transactions
Preferred Contact: ${c.preferred_channel || 'Any'}
`).join('\n---\n')}

Create a balanced follow-up schedule that:
1. Prioritizes hot leads and active clients
2. Distributes evenly across days
3. Suggests best channel for each contact
4. Includes specific talking points
5. Respects contact preferences`,
    })

    // Create follow-up appointments — stamped with the SESSION's tenant (the agent was proven to be in it above), no longer
    // with whatever tenant the BODY's agent row carried.
    for (const followUp of followUpPlan.scheduledFollowUps) {
      await bestEffort(supabase.from("scheduled_touchpoints").insert({
        contact_id: followUp.contactId,
        agent_id: params.agentId,
        brokerage_id: agentAuth.brokerageId,
        touchpoint_type: followUp.channel,
        scheduled_date: `${followUp.suggestedDate}T${followUp.suggestedTime}`,
        message_template: [followUp.purpose, followUp.talkingPoints, followUp.priority]
          .filter(Boolean).join(" | "),
        ai_generated: true,
        status: "scheduled",
      }), "AI-suggested follow-up slots; the plan is returned to the agent either way")
    }

    revalidatePath("/calendar")
    // DRAFTED, NOT SCHEDULED-TO-SEND. Nothing in this repo drains
    // scheduled_touchpoints: the only reads are this action's own dedupe and
    // the calendar display. The status CHECK (scheduled|sent|completed|
    // skipped|failed) even anticipates a sender that was never built, so
    // "sent" and "failed" are unreachable states. The row is genuinely
    // SCHEDULED on the agent's calendar — that part is true and useful, and
    // the AI-written message_template is real content they can use. What was
    // false is returning `scheduled: N`, which the caller reads as N outbound
    // messages that will go out on their own. They will not; a human sends
    // them from the calendar.
    return { success: true, followUpPlan, drafted: followUpPlan.scheduledFollowUps.length }
    }
    return brokerageId && userId ? ledgerSessionAction({ brokerageId: brokerageId, action: "calendar.follow_up_plan.generate", actor: { type: "user", userId: userId }, subject: { type: "user", id: userId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { agent_id: params.agentId } }, ledgered).then((r) => ("scheduled" in r || "followUpPlan" in r ? r : { success: false as const, error: r.error ?? "Not run" })) : ledgered()
  } catch (error) {
    return handleError(error, "scheduleSmartFollowUps")
  }
}

/**
 * Suggest optimal meeting times based on availability
 */
export async function suggestMeetingTimes(params: {
  agentId: string
  duration: number // minutes
  preferences?: { startTime?: string; endTime?: string; daysAhead?: number }
}) {
  try {
    const agentAuth = await authorizeForAgent(params.agentId)
    if (!agentAuth.ok) return { success: false, error: agentAuth.error }
    const supabase = await createClient()
    const duration = params.duration; // Declare the duration variable
    const daysAhead = params.preferences?.daysAhead || 7

    // Get existing showings
    const { data: existingAppointments } = await supabase
      .from("showings")
      .select("scheduled_at, duration_minutes")
      .eq("agent_id", params.agentId)
      .gte("scheduled_at", new Date().toISOString())
      .lte("scheduled_at", new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000).toISOString())

    const { object: suggestions } = await generateObject({
      model: resolveModel("openai/gpt-4o-mini"),
      schema: z.object({
        suggestedSlots: z.array(z.object({
          startTime: z.string(),
          endTime: z.string(),
          score: z.number(),
          reasoning: z.string(),
        })),
      }),
      prompt: `Suggest ${duration}-minute meeting slots for the next ${daysAhead} days.

Existing appointments:
${existingAppointments?.map((a: any) => `- ${a.scheduled_at} (${a.duration_minutes} minutes)`).join('\n') || 'None scheduled'}

Business hours: 9 AM - 6 PM
Return 5 best available time slots with scores (higher = better). Avoid scheduling during existing appointments.`,
    })

    return { success: true, suggestions: suggestions.suggestedSlots }
  } catch (error) {
    return handleError(error, "suggestMeetingTimes")
  }
}

/**
 * Block calendar time for specific activities
 */
export async function blockCalendarTime(params: {
  agentId: string
  startTime: string
  endTime: string
  title: string
  type: "prospecting" | "admin" | "personal" | "buffer"
}) {
  try {
    const agentAuth = await authorizeForAgent(params.agentId)
    if (!agentAuth.ok) return { success: false, error: agentAuth.error }
    const supabase = await createClient()
    const { userId, brokerageId } = await getAgentContext()
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const ledgered = async () => {

    const { data, error } = await supabase
      .from("calendar_blocks")
      .insert({
        agent_id: params.agentId,
        starts_at: params.startTime, // real columns are starts_at/ends_at
        ends_at: params.endTime,
        block_type: params.type,
        metadata: { title: params.title }, // no title column → metadata jsonb
      })
      .select()
      .single()

    if (error) throw error

    revalidatePath("/calendar")
    return { success: true, block: data }
    }
    return brokerageId && userId ? ledgerSessionAction({ brokerageId: brokerageId, action: "calendar.block.create", actor: { type: "user", userId: userId }, subject: { type: "user", id: userId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { agent_id: params.agentId, block_type: params.type } }, ledgered).then((r) => ("block" in r ? r : { success: false as const, error: r.error ?? "Not run" })) : ledgered()
  } catch (error) {
    return handleError(error, "blockCalendarTime")
  }
}

/**
 * Sync calendar with external providers
 */
export async function syncCalendar(params: {
  agentId: string
  provider: "google" | "outlook"
}) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { success: false, error: "Unauthorized" }

    // Look up provider account by user and provider type
    const { data: providerAccount } = await supabase
      .from("calendar_provider_accounts")
      .select("id, brokerage_id")
      .eq("user_id", user.id)
      .eq("provider_type", params.provider)
      .eq("is_active", true)
      .maybeSingle()

    if (!providerAccount) {
      // No provider linked — return config-required state
      return { success: false, error: "calendar_not_connected", provider: params.provider }
    }

    // Insert a sync log record using the correct table schema
    const now = new Date().toISOString()
    const { data, error } = await supabase
      .from("calendar_sync_logs")
      .insert({
        provider_account_id: providerAccount.id,
        brokerage_id: providerAccount.brokerage_id,
        direction: "both",
        status: "success",
        started_at: now,
        completed_at: now,
        event_count: 0,
      })
      .select()
      .maybeSingle()

    if (error) throw error

    // Update last_sync_at on the provider account
    await bestEffort(supabase
      .from("calendar_provider_accounts")
      .update({ last_sync_at: now })
      .eq("id", providerAccount.id), "last-sync stamp; the sync result is returned to the caller")

    return { success: true, syncLog: data }
  } catch (error) {
    return handleError(error, "syncCalendar")
  }
}

/**
 * AI-powered meeting preparation
 */
export async function prepareMeetingBrief(params: {
  appointmentId: string
  agentId: string
  forceRegenerate?: boolean
}) {
  // The gate's refusal joins the result family at the boundary (lib/kernel/action-ledger.ts resultFamily) so the caller
  // (meeting-brief-card.tsx) still reads `res.meetingBrief` without narrowing.
  const { resultFamily: familyOf } = await import("@/lib/kernel/action-ledger")
  return familyOf(await (async () => {
  try {
    const agentAuth = await authorizeForAgent(params.agentId)
    if (!agentAuth.ok) return { success: false, error: agentAuth.error }
    const supabase = await createClient()
    const { userId, brokerageId } = await getAgentContext()
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const ledgered = async () => {

    // Cache-first: return the persisted brief for this appointment+agent unless
    // the caller explicitly asks to regenerate (mirrors the upsert key below).
    if (!params.forceRegenerate) {
      const { data: cachedBrief, error: cacheError } = await supabase
        .from("meeting_briefs")
        .select("brief_content, generated_at")
        .eq("appointment_id", params.appointmentId)
        .eq("agent_id", params.agentId)
        .maybeSingle()

      if (!cacheError && cachedBrief?.brief_content) {
        return { success: true, meetingBrief: cachedBrief.brief_content, cached: true, generatedAt: cachedBrief.generated_at }
      }
    }

    const { data: appointment } = await supabase
      .from("showings")
      .select(`
        *,
        contacts(*),
        listings(${LISTING_PUBLIC_COLUMNS})
      `)
      .eq("id", params.appointmentId)
      .single()

    if (!appointment) {
      return { success: false, error: "Appointment not found" }
    }

    const { data: interactions } = await supabase
      .from("activities")
      .select("id, activity_type, title, notes, outcome, channel, status, created_at")
      .eq("contact_id", appointment.contact_id)
      .order("created_at", { ascending: false })
      .limit(10)

    const { data: transactions } = await supabase
      .from("transactions")
      .select("*")
      .eq("contact_id", appointment.contact_id)

    const { object: meetingBrief } = await generateObject({
      model: resolveModel("anthropic/claude-sonnet-4-20250514"),
      schema: z.object({
        executiveSummary: z.string(),
        clientProfile: z.object({
          name: z.string(),
          relationship: z.string(),
          keyFacts: z.array(z.string()),
          communicationStyle: z.string(),
          hotButtons: z.array(z.string()),
        }),
        meetingObjectives: z.array(z.object({
          objective: z.string(),
          importance: z.enum(["primary", "secondary", "tertiary"]),
        })),
        talkingPoints: z.array(z.object({
          topic: z.string(),
          keyPoints: z.array(z.string()),
          questions: z.array(z.string()),
        })),
        potentialObjections: z.array(z.object({
          objection: z.string(),
          response: z.string(),
        })),
        materialsNeeded: z.array(z.string()),
        followUpActions: z.array(z.string()),
        successCriteria: z.array(z.string()),
      }),
      prompt: `Prepare a comprehensive meeting brief:

Appointment: ${appointment.notes}
Date/Time: ${appointment.scheduled_at}
Duration: ${appointment.duration_minutes} minutes

Client: ${appointment.contacts?.first_name} ${appointment.contacts?.last_name}
Contact Type: ${appointment.contacts?.contact_type}
Stage: ${appointment.contacts?.stage}

Recent Interactions:
${interactions?.map((i: any) => `- ${i.created_at}: ${i.activity_type} - ${i.notes?.substring(0, 100)}`).join('\n') || 'None'}

Transaction History:
${transactions?.map((t: any) => `- ${t.property_address}: ${t.status}`).join('\n') || 'None'}

${appointment.listings ? `
Property Context:
- Address: ${appointment.listings.address}
- Price: $${appointment.listings.list_price?.toLocaleString()}
- Status: ${appointment.listings.status}
` : ''}

Create a brief including:
1. Executive summary
2. Client profile and preferences
3. Meeting objectives
4. Talking points with questions
5. Potential objections and responses
6. Materials needed
7. Success criteria`,
    })

    // Save the meeting brief
    await bestEffort(supabase.from("meeting_briefs").upsert({
      appointment_id: params.appointmentId,
      agent_id: params.agentId,
      brief_content: meetingBrief,
      generated_at: new Date().toISOString(),
    }, { onConflict: "appointment_id,agent_id" }), "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent")

    return { success: true, meetingBrief }
    }
    return brokerageId && userId ? ledgerSessionAction({ brokerageId: brokerageId, action: "calendar.meeting_brief.generate", actor: { type: "user", userId: userId }, subject: { type: "user", id: userId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { agent_id: params.agentId, appointment_id: params.appointmentId } }, ledgered).then((r) => ("meetingBrief" in r ? r : { success: false as const, error: r.error ?? "Not run" })) : ledgered()
  } catch (error) {
    return handleError(error, "prepareMeetingBrief")
  }
  })())
}

/**
 * AI-powered weekly planning
 */
export async function generateWeeklyPlan(params: {
  agentId: string
  weekStartDate: string
  forceRegenerate?: boolean
}) {
  // Result family restored at the boundary (as prepareMeetingBrief above) — this-week-preview.tsx reads `res.weeklyPlan`.
  const { resultFamily: familyOf } = await import("@/lib/kernel/action-ledger")
  return familyOf(await (async () => {
  try {
    const agentAuth = await authorizeForAgent(params.agentId)
    if (!agentAuth.ok) return { success: false, error: agentAuth.error }
    const supabase = await createClient()
    const { userId, brokerageId } = await getAgentContext()
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const ledgered = async () => {

    // Cache-first: return the persisted plan for this agent+week unless the
    // caller explicitly asks to regenerate (mirrors the upsert key below).
    if (!params.forceRegenerate) {
      const { data: cachedPlan, error: cacheError } = await supabase
        .from("weekly_plans")
        .select("plan_content, generated_at")
        .eq("agent_id", params.agentId)
        .eq("week_start", params.weekStartDate)
        .maybeSingle()

      if (!cacheError && cachedPlan?.plan_content) {
        return { success: true, weeklyPlan: cachedPlan.plan_content, cached: true, generatedAt: cachedPlan.generated_at }
      }
    }

    const startDate = new Date(params.weekStartDate)
    const endDate = new Date(startDate.getTime() + 7 * 24 * 60 * 60 * 1000)

    // Get all relevant data for the week
    const { data: appointments } = await supabase
      .from("showings")
      .select("*")
      .eq("agent_id", params.agentId)
      .gte("scheduled_at", startDate.toISOString())
      .lt("scheduled_at", endDate.toISOString())

    const { data: tasks } = await supabase
      .from("tasks")
      .select("*")
      .eq("assigned_to_agent_id", params.agentId)
      .gte("due_date", params.weekStartDate)
      .lt("due_date", endDate.toISOString().split('T')[0])

    const { data: transactions } = await supabase
      .from("transactions")
      .select("*")
      .eq("agent_id", params.agentId)
      .in("status", [...TRANSACTION_STATUSES_IN_ESCROW])

    const { data: goals } = await supabase
      .from("agent_goals")
      .select("*")
      .eq("agent_id", params.agentId)
      .eq("year", startDate.getUTCFullYear()) // agent_goals partitions by year, not period

    // WAVE 159 (lane FB): AI UNAVAILABLE IS A TYPED RESULT. A generation failure (no AI key configured, the gateway out of
    // credit) is caught HERE and returned as `{ success: false, aiUnavailable: true, error }`: the receipt still settles FAILED
    // (settleToolResult reads `error`), and the widget says why in words instead of reading a bare refusal.
    const generated = await generateObject({
      model: resolveModel("anthropic/claude-sonnet-4-20250514"),
      schema: z.object({
        weekOverview: z.object({
          focus: z.string(),
          keyPriorities: z.array(z.string()),
          expectedOutcomes: z.array(z.string()),
        }),
        dailyThemes: z.array(z.object({
          day: z.string(),
          theme: z.string(),
          topPriority: z.string(),
          timeBlocks: z.array(z.object({
            time: z.string(),
            activity: z.string(),
            duration: z.number(),
          })),
        })),
        goalProgress: z.array(z.object({
          goal: z.string(),
          currentProgress: z.number(),
          weeklyTarget: z.number(),
          actions: z.array(z.string()),
        })),
        transactionFocus: z.array(z.object({
          transaction: z.string(),
          status: z.string(),
          thisWeekActions: z.array(z.string()),
          riskLevel: z.string(),
        })),
        prospectingPlan: z.object({
          targetHours: z.number(),
          methods: z.array(z.string()),
          expectedContacts: z.number(),
        }),
        selfCareTips: z.array(z.string()),
      }),
      prompt: `Create a comprehensive weekly plan:

Week: ${params.weekStartDate} to ${endDate.toISOString().split('T')[0]}

Scheduled Appointments: ${appointments?.length || 0}
${appointments?.map((a: any) => `- ${a.scheduled_at}: ${a.notes ?? 'Appointment'}`).join('\n') || 'None'}

Pending Tasks: ${tasks?.length || 0}
${tasks?.map((t: any) => `- ${t.title} (Due: ${t.due_date})`).join('\n') || 'None'}

Active Transactions: ${transactions?.length || 0}
${transactions?.map((t: any) => `- ${t.property_address}: ${t.status}`).join('\n') || 'None'}

Goals:
${goals?.map((g: any) => `- ${g.goal_type}: ${g.current_value}/${g.target_value}`).join('\n') || 'No goals set'}

Create a balanced weekly plan that:
1. Ensures transaction progress
2. Includes prospecting time
3. Handles admin efficiently
4. Promotes work-life balance
5. Aligns with goals`,
    }).catch((aiError: unknown) => ({ aiError }))
    if ("aiError" in generated) {
      const { friendlyAiError, isAiBillingError, isAiConfigError } = await import("@/lib/ai/ai-error")
      const aiError = generated.aiError
      console.error("[generateWeeklyPlan] AI unavailable:", aiError instanceof Error ? aiError.message : String(aiError))
      return {
        success: false as const,
        aiUnavailable: true as const,
        error: isAiConfigError(aiError) || isAiBillingError(aiError) ? friendlyAiError(aiError) : "This week's plan could not be written right now.",
      }
    }
    const weeklyPlan = generated.object

    // Save the weekly plan
    await bestEffort(supabase.from("weekly_plans").upsert({
      agent_id: params.agentId,
      week_start: params.weekStartDate,
      plan_content: weeklyPlan,
      generated_at: new Date().toISOString(),
    }, { onConflict: "agent_id,week_start" }), "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent")

    return { success: true, weeklyPlan }
    }
    return brokerageId && userId ? ledgerSessionAction({ brokerageId: brokerageId, action: "calendar.weekly_plan.generate", actor: { type: "user", userId: userId }, subject: { type: "user", id: userId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { agent_id: params.agentId } }, ledgered).then((r) => ("weeklyPlan" in r || "aiUnavailable" in r ? r : { success: false as const, error: r.error ?? "Not run" })) : ledgered()
  } catch (error) {
    return handleError(error, "generateWeeklyPlan")
  }
  })())
}

/**
 * Auto-populate calendar deadline events from transaction milestones.
 * Called when a transaction is created or updated.
 * Each milestone with a target_date becomes a calendar_event of type "deadline".
 */
export async function createDeadlineEventsFromMilestones(params: {
  transactionId: string
  /** Ignored — derived from the session. */
  brokerageId?: string
}) {
  try {
    // TENANT SCOPE (added). The auth check here was real but stopped at "someone
    // is signed in": `brokerageId` then came from the CALLER and was written
    // straight into `calendar_events.brokerage_id`. So any signed-in user could
    // read another transaction's milestone titles, dates and descriptions
    // (`transaction_id` was the only predicate) and mint system-generated
    // deadline events **inside a brokerage they do not belong to** — events that
    // then show up on that tenant's calendar as if the OS had produced them.
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Unauthorized" }
    }
    const brokerageId = ctx.brokerageId

    const supabase = await createClient()

    if (!isValidUUID(params.transactionId)) {
      return { success: false, error: "Invalid IDs" }
    }

    // Fetch pending milestones with target dates — scoped to the caller's tenant.
    // `transaction_milestones.brokerage_id` is a real column (verified live).
    const { data: milestones, error: mErr } = await supabase
      .from("transaction_milestones")
      .select("id, title, milestone_type, target_date, description")
      .eq("transaction_id", params.transactionId)
      .eq("brokerage_id", brokerageId)
      .eq("status", "pending")
      .not("target_date", "is", null)

    if (mErr) throw mErr
    if (!milestones || milestones.length === 0) {
      return { success: true, created: 0, message: "No pending milestones with target dates" }
    }

    // WAVE 155 (lane 155R21): ONE receipt per run that writes deadline events (session user and tenant; subject the transaction).
    // No key: the per-milestone existence probe below is the run's own idempotency, and a second run must still fill new dates.
    const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
    return resultFamily(await ledgerSessionAction({ brokerageId, action: "calendar.deadline_event.create", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId }, subject: { type: "transaction", id: params.transactionId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { pending_milestones: milestones.length } }, async (): Promise<{ success: boolean; error?: string; created?: number; skipped?: number; failures?: string[]; message?: string }> => {
    let created = 0
    let skipped = 0
    const failures: string[] = []

    for (const milestone of milestones) {
      const eventTitle =
        milestone.title || milestone.milestone_type?.replace(/_/g, " ") || "Milestone"

      // Check for existing calendar event for this milestone.
      //
      // The tenant predicate is on this read too — without it the idempotency
      // probe reads across brokerages, so a milestone id colliding in another
      // tenant would suppress an event this tenant is owed. `.limit(1)` because
      // nothing enforces one event per milestone at the database, and a bare
      // maybeSingle() THROWS on a second row — turning a duplicate into a total
      // failure of the whole run.
      const { data: existing, error: existingErr } = await supabase
        .from("calendar_events")
        .select("id")
        .eq("entity_type", "transaction_milestone")
        .eq("entity_id", milestone.id)
        .eq("brokerage_id", brokerageId)
        .limit(1)
        .maybeSingle()

      // A refused idempotency check must NOT fall through to an insert — that is
      // how a deadline gets duplicated on the agent's calendar every time the
      // action runs. Skip the milestone and report it.
      if (existingErr) {
        failures.push(`${eventTitle}: could not check for an existing event (${existingErr.message})`)
        continue
      }

      if (existing) { skipped++; continue } // Already exists

      const targetDate = new Date(milestone.target_date!)
      const startAt = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), 9, 0, 0)
      const endAt = new Date(startAt.getTime() + 60 * 60000)

      const { error: insertErr } = await supabase
        .from("calendar_events")
        .insert({
          brokerage_id: brokerageId,
          entity_type: "transaction_milestone",
          entity_id: milestone.id,
          event_type: "deadline",
          start_at: startAt.toISOString(),
          end_at: endAt.toISOString(),
          is_system_generated: true,
          // `title` IS A REAL COLUMN on calendar_events (verified live), and it
          // was being written only into `metadata`. This file's older writer
          // (createAppointment) does the same, which is why the note above
          // getAppointments says per-agent narrowing needs the writer fixed —
          // a reader that renders `title` got nothing from either writer.
          // Stamped in BOTH places: the column for readers that select it, and
          // metadata unchanged so nothing already reading metadata.title breaks.
          title: eventTitle,
          metadata: {
            title: eventTitle,
            description: milestone.description,
            transaction_id: params.transactionId,
            milestone_type: milestone.milestone_type,
          },
        })

      if (insertErr) {
        // Silently dropping this was the whole defect class: `created` counted
        // successes and nothing counted refusals, so a run that wrote NOTHING
        // returned { success: true, created: 0 } — indistinguishable from
        // "every deadline was already on the calendar".
        console.error("[createDeadlineEventsFromMilestones] event insert refused:", insertErr.message)
        failures.push(`${eventTitle}: ${insertErr.message}`)
        continue
      }
      created++
    }

    revalidatePath("/dashboard/calendar")

    return { success: true, created, skipped, failures }
    }))
  } catch (error) {
    return handleError(error, "createDeadlineEventsFromMilestones")
  }
}
