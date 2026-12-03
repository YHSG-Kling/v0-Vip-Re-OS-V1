/**
 * lib/ai-isa/book-seller-appointment.ts
 *
 * THE listing-APPOINTMENT milestone — a SEPARATE, LATER step from conversion.
 *
 * CORRECTED business process: a seller LEAD converts to a CONTACT on POSITIVE
 * INTENT (a positive ISA conversation, or a CMA / info request) via the canonical
 * handoff — see convert-seller-lead-on-intent.ts. By the time a listing
 * appointment is booked, conversion has USUALLY ALREADY HAPPENED. This module is
 * therefore the APPOINTMENT milestone, NOT the conversion gate:
 *
 *   1. CONVERT (safety only) the lead → contact IF it isn't a contact yet.
 *      Most of the time the contact already exists (converted on intent), so this
 *      is a no-op idempotent safety net — never a double-convert, never a second
 *      welcome. We only fire the welcome (CONTACT_AGENT_ASSIGNED) when THIS call
 *      is the one that actually performs a fresh conversion.
 *   2. SCHEDULE the listing appointment (reuse scheduleISAAppointment — it
 *      honestly REFUSES a lead under representation, logs the ISA activity, and
 *      emits ISA_APPOINTMENT_SCHEDULED).
 *   3. CHAIN — fire listing.appointment_set → the flagship listing-appt-prep
 *      chain (CMA → presentation → D-ID chapters → drip) against the contact.
 *      Idempotent via the engine's run-dedupe keyed on (chain, entity, trigger).
 *
 * Reuse, don't rebuild: every converter/event/chain here already existed — this
 * module only CONNECTS them in the right order for the appointment milestone with
 * honest guards and idempotency. No new tables.
 */

import "server-only"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { scheduleISAAppointment } from "./appointment-scheduler"
import { promoteLeadToContactService } from "@/lib/contact-promotion/promote-lead-to-contact" // the module, not the barrel (proxy-graph budget)
import { processKernelEvent } from "@/lib/kernel/notification-engine"
import { KernelEvent } from "@/lib/kernel/events"
import { resolveAgentRecordToUserId } from "@/lib/kernel/agent-identity-resolver"
import { fireListingAppointmentSetForBooking } from "@/lib/workflow-orchestrator/chains/listing-appt-prep"
import { CalendarEventType } from "@/lib/kernel/calendar-types"

export interface BookSellerListingAppointmentParams {
  brokerageId: string
  /** The seller LEAD being booked. Usually ALREADY converted to a contact. */
  leadId: string
  /** agents.id of the agent the relationship begins with (contacts.agent_id space). */
  agentId: string
  startAt: Date
  endAt: Date
  timezoneName: string
  location?: string
  notes?: string
  /** Property data the listing-appt-prep chain runs its CMA / presentation against.
   *  When absent we derive a minimal {address} from `location` so the chain still
   *  runs (its CMA step surfaces missing data to the agent rather than silently
   *  skipping). */
  propertyData?: Record<string, any>
}

export interface BookSellerListingAppointmentResult {
  success: boolean
  /** calendar_events.id of the booked appointment. */
  calendarEventId?: string
  /** contacts.id the appointment belongs to. */
  contactId?: string
  /** workflow_runs.id of the listing-appt-prep chain run (or the reused run). */
  chainRunId?: string
  /** True when the chain run was reused (idempotent rerun) rather than freshly started. */
  chainDeduped?: boolean
  /** True when the contact already existed (converted on intent earlier) — no second
   *  conversion / welcome happened here. */
  alreadyConverted?: boolean
  error?: string
}

export async function bookSellerListingAppointment(
  params: BookSellerListingAppointmentParams,
): Promise<BookSellerListingAppointmentResult> {
  const svc = createServiceClient()

  // ── Step -1: THE ONE LEAD-TIME POLICY (wave 157, lane 157M.1) ─────────────────
  // Measured at base 968ce599: this AI-ISA milestone booked a listing appointment at whatever time it was handed — no
  // minimum at all — and started the seven-part drip against it. It now asks the policy every listing-appointment door
  // asks, in the zone the conversation recorded, BEFORE anything is converted or written. The ISA can never grant the
  // short-notice exception (that is the agent's explicit acknowledgment): a too-soon request is refused with words the
  // ISA relays — the seller's wish is not lost, it goes to the agent, who can book it through the calendar door.
  {
    const { decideListingAppointmentBooking, resolveListingAppointmentTimeZone } = await import("@/lib/home-value/listing-appointment")
    const zone = resolveListingAppointmentTimeZone({ appointmentZone: params.timezoneName, propertyState: (params.propertyData?.state as string | undefined) ?? null })
    const lead = decideListingAppointmentBooking({ startAt: params.startAt, timeZone: zone.zone, zoneSource: zone.source })
    if (!lead.ok) {
      return { success: false, error: `${lead.message} (An earlier meeting can only be booked by the agent as a short-notice exception.)` }
    }
  }

  // ── Step 0: REFUSE a lead under representation (honest guard) ────────────────
  // scheduleISAAppointment owns this guard for leads, but once converted we book on
  // the contact (the lead may already be inactive). Check the lead's representation
  // state up front so a lead under representation is refused either way.
  const { data: preLead } = await svc
    .from("leads")
    .select("contact_id, is_active, lifecycle_state, lead_stage")
    .eq("id", params.leadId)
    .eq("brokerage_id", params.brokerageId)
    .maybeSingle()
  if (preLead?.lifecycle_state === "representation") {
    return { success: false, error: "Cannot book listing appointment: lead is under representation" }
  }

  // ── Step 1: CONVERT (idempotent safety only) ────────────────────────────────
  // Most of the time the contact ALREADY exists (converted on positive intent via
  // convertSellerLeadOnIntent). promoteLeadToContactService is idempotent: a
  // re-run on an already-inactive lead returns the existing contact, never a second.
  // We detect a FRESH conversion (to gate the one-time welcome) by reading whether
  // the lead was already linked to a contact BEFORE this call.
  const wasAlreadyConverted = !!preLead?.contact_id

  // QUALIFICATION STAMP — a booked listing appointment IS a qualification
  // outcome ('appointment_set' in the ai_isa_qualifications result enum). The
  // canonical converter now REFUSES unqualified leads (owner round 37: leads
  // convert once qualified), so record the qualification the appointment
  // evidences before the safety-convert — same stamp acceptAIISAHandoff writes.
  if (!wasAlreadyConverted && (preLead as { lead_stage?: string | null } | null)?.lead_stage !== "qualified") {
    const { error: qualifyErr } = await svc
      .from("leads")
      .update({ lead_stage: "qualified", ai_isa_owner: false, updated_at: new Date().toISOString() })
      .eq("id", params.leadId)
      .eq("brokerage_id", params.brokerageId)
    if (qualifyErr) console.error(`[book-seller-appointment] lead NOT stamped qualified before the safety-convert: ${qualifyErr.message}`)
  }

  const promotion = await promoteLeadToContactService(params.leadId)
  if (!promotion.success || !promotion.contactId) {
    return {
      success: false,
      error: `Lead conversion failed: ${promotion.message}`,
    }
  }
  const contactId = promotion.contactId
  const alreadyConverted = wasAlreadyConverted

  // Link the lead → its contact on the canonical leads.contact_id column (best-effort).
  if (!alreadyConverted) {
    await sentinelWrite(svc, svc
      .from("leads")
      .update({ contact_id: contactId })
      .eq("id", params.leadId), { table: "leads", flow: "lead_contact_link", reason: "canonical lead→contact link (best-effort by design)" })
  }

  // ── Step 2: WELCOME — fire CONTACT_AGENT_ASSIGNED ONLY on a fresh safety-convert ─
  // When the contact already existed (the common path — converted on intent), the
  // welcome / meet-your-agent intro already fired at conversion time; we MUST NOT
  // fire it again here (no double-welcome). Only a fresh safety-convert needs it.
  if (!alreadyConverted) {
    try {
      await processKernelEvent({
        event: KernelEvent.CONTACT_AGENT_ASSIGNED,
        brokerageId: params.brokerageId,
        entityType: "contact",
        entityId: contactId,
        metadata: { agent_id: params.agentId, source: "seller_appt_safety_convert" },
      })
    } catch (err) {
      console.error("[book-seller-appointment] CONTACT_AGENT_ASSIGNED dispatch failed:", err)
    }
  }

  // ── Step 3: SCHEDULE the listing appointment ────────────────────────────────
  // Book on the CONTACT once it exists (post-conversion the lead is inactive and the
  // appointment belongs to the relationship). scheduleISAAppointment emits
  // ISA_APPOINTMENT_SCHEDULED and logs the ISA activity.
  // pass 12: the scheduler stamps calendar_events.agent_user_id, a USERS-class
  // column (agent-coaching/no-show autopilot key on it, and the direct schedule
  // action passes users.id). params.agentId here is agents.id — resolve first.
  const agentUserId = await resolveAgentRecordToUserId(params.agentId)
  // NOT `?? params.agentId` (m362). The comment above states the requirement —
  // calendar_events.agent_user_id is USERS-class and params.agentId is
  // agents.id — and the fallback then supplied exactly the agents id the
  // resolve existed to convert. It fired only when the resolve failed, i.e.
  // when there was no users id to be had, so it never rescued a working case:
  // it put a wrong-class id on the appointment that agent-coaching and the
  // no-show autopilot both key on.
  if (!agentUserId) {
    return {
      success: false,
      contactId,
      alreadyConverted,
      error: "Could not resolve the agent's user account — the appointment was not scheduled.",
    }
  }
  let calendarEventId: string
  try {
    calendarEventId = await scheduleISAAppointment({
      brokerageId: params.brokerageId,
      contactId,
      agentUserId,
      startAt: params.startAt,
      endAt: params.endAt,
      timezoneName: params.timezoneName,
      location: params.location,
      notes: params.notes,
      // The ONE listing-appointment spelling (lane 87B2, §6) — this milestone IS one.
      eventType: CalendarEventType.LISTING_APPOINTMENT,
    })
  } catch (err) {
    return {
      success: false,
      contactId,
      alreadyConverted,
      error: err instanceof Error ? err.message : "Failed to schedule appointment",
    }
  }

  // ── Step 4: CHAIN — fire listing.appointment_set → listing-appt-prep ─────────
  // The contact exists, so the chain's prep_seller_portal + CMA steps have a target.
  // ONE listing.appointment_set event per booking, and the engine's run-dedupe on that
  // event's id, make a rerun reuse the same run instead of double-rendering the
  // (expensive) D-ID chapter videos.
  // (agentUserId resolved above, before the schedule step.)
  const propertyData =
    params.propertyData ??
    (params.location ? { address: params.location } : {})

  // THROUGH THE CHAIN'S OWN TRIGGER (lane 88D — the original listing-appt-prep chain is
  // the survivor; lane 87B's second starter is retired onto it). It reads the row just
  // scheduled (its tenant is params.brokerageId, asserted), proves the contact is a
  // SELLER (this milestone's converted contact carries contact_type='seller' from the
  // lead's intent), takes the seller's property from what this call captured, and
  // records ONE listing.appointment_set event per booking — the event the orchestrator
  // starts the chain from. This file used to call startRun with triggerEventId =
  // calendarEventId; workflow_runs.trigger_event_id FKs lifecycle_events(id), so that
  // insert was a 23503 and no run was ever created here. The row is stored as
  // 'listing_appointment' (lane 87B2 — the one spelling).
  let chainRunId: string | undefined
  let chainDeduped: boolean | undefined
  // WAVE 105A: the ISA is a MANAGER asking another manager for a capability — the prep is REQUESTED
  // from the Listing Concierge as a structured delegation (listing_appointment_prep), returned through
  // it when the chain completes. The ISA never runs the Concierge's prep itself.
  const prep = await fireListingAppointmentSetForBooking(svc, {
    calendarEventId,
    expectedBrokerageId: params.brokerageId,
    propertyHint: propertyData,
    origin: "ai_isa_seller_milestone",
    delegate: { requestingManager: "ai_isa" },
  })
  if (prep.status === "started" || prep.status === "deduped") {
    chainRunId = prep.runId ?? undefined
    chainDeduped = prep.status === "deduped"
  } else if ("reason" in prep) {
    console.error(`[book-seller-appointment] listing prep not started (${prep.status}): ${prep.reason}`)
  }

  // THE ISA OUTCOME 'appointment_set' (wave 91 lane 91A) — a booked listing appointment is the
  // outcome the radar / analytics / managers count; stamped through the ONE writer on the
  // lead's latest qualification row (the contact side is filled in on the same row).
  {
    const { stampQualificationOutcome } = await import("@/lib/ai-isa/qualification-outcome-stamp")
    const stamped = await stampQualificationOutcome(svc, { brokerageId: params.brokerageId, leadId: params.leadId, contactId, result: "appointment_set" })
    if (!stamped.ok) {
      console.error(`[book-seller-appointment] appointment_set NOT stamped on the ISA qualification: ${stamped.error}`)
      // Lane 92A: surfaced where refusals are shown (self_heal_events → the repair digest /
      // Exception Center), not only logged.
      const { recordBestEffortLoss } = await import("@/lib/kernel/write-sentinel")
      await recordBestEffortLoss(svc, { table: "ai_isa_qualifications", flow: "isa_outcome_stamp", brokerageId: params.brokerageId,
        reason: "the booking itself stands; the ISA radar / analytics / managers' appointment_set count misses this person until the qualification row is re-stamped" }, stamped.error)
    }
  }

  return {
    success: true,
    calendarEventId,
    contactId,
    chainRunId,
    chainDeduped,
    alreadyConverted,
  }
}
