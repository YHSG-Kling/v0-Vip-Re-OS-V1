// lib/application/listing-lifecycle.ts
// Library service layer — NOT a Server Action entrypoint.
// Imported by both app/actions/ and lib/kernel/. Do NOT add "use server" here.

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"
import {
  getStageDefinition,
  entersFromAnyStage,
  normalizeLifecycleRole,
  type ListingStage,
  type RequiredRole,
} from "@/lib/listing-lifecycle/lifecycle-definitions"
import { validateStageTransition } from "@/lib/listing-lifecycle/transition-validator"
import { evaluateReadinessChecks } from "@/lib/listing-lifecycle/readiness-checker"
import { resolveAgentRecordToUserId } from "@/lib/kernel/agent-identity-resolver"
import { statusForStage, isGatedStage, type ListingStatusGate } from "@/lib/listings/listing-status-sync"
import { LIFETIME_CUSTOMER_TYPE } from "@/lib/contact-types"
import { KernelEvent } from "@/lib/kernel/events"

// =====================================================
// LISTING LIFECYCLE APPLICATION SERVICE
// All business logic lives here
// =====================================================

// ─────────────────────────────────────────────────────────────────────────────
// THE STAGE GATE
// ─────────────────────────────────────────────────────────────────────────────
/**
 * A STAGE GATE THAT PERFORMED NO VALIDATION AT ALL.
 *
 * advanceListingStageService read the listing and then wrote
 * `listings.lifecycle_stage = toStage`. No readiness check, no role check, no
 * stage-machine check — and it is the LIVE path: the stage pipeline
 * (app/components/dashboard/listings/lifecycle/stage-pipeline.tsx) and the AI
 * chat tool both reach it through app/actions/listing-lifecycle.ts. The only
 * gate on a normal advance was the client-side filter in the pipeline
 * component, which is not a gate: any caller can invoke the server action
 * directly with any target stage.
 *
 * Nothing downstream catches it either. lib/kernel/lifecycle.ts's
 * transitionLifecycle writes the state column UNCONDITIONALLY and records
 * `fromState` in metadata as a claim it never verifies — so a pre-gate is the
 * only enforcement of stage order that exists anywhere in the system.
 *
 * THE GATE IS DERIVED FROM THE STAGE TABLE, NEVER HAND-WRITTEN. It reads the
 * listing's OWN `listings.lifecycle_stage` and hands the target's declared
 * `allowedFrom` / `readinessChecks` / `requiredRoles` — straight out of
 * LISTING_LIFECYCLE_STAGES — to the canonical validator. There is no stage list
 * in this file to drift from the table; adding a stage updates both at once.
 * This follows the pattern already established by `requireListingStage` in
 * app/actions/seller-listing/execution-engine.ts.
 *
 * THE OWNER'S RULING IS ENFORCED BY CONSTRUCTION, not by a special case. A
 * listing opens as a DRAFT (lib/kernel/listings.ts::createListingRecord writes
 * status 'draft' at LISTING_AGREEMENT_INITIATED) and every route through the
 * allowedFrom graph to a publicly-live stage — COMING_SOON_ACTIVE or MLS_ACTIVE
 * — passes through LISTING_AGREEMENT_SIGNED, whose own readinessChecks are
 * ["dotloop_signatures", "documents_verified"]. Because every advance on this
 * path is now a single validated step, there is no way to arrive at a live
 * stage without having satisfied that one. NO OVERRIDE PARAMETER IS ADDED HERE:
 * the only override path in the product stays the role-gated, audited one at
 * the action layer (requireOverrideActor).
 *
 * TENANT SCOPE: the listing is read and written with an explicit
 * `brokerage_id` filter, so the gate is still correct if it is ever handed a
 * service-role client (which bypasses RLS entirely).
 */
interface ListingStageGateContext {
  listingId: string
  brokerageId: string
  fromStage: ListingStage | null
  /** The AUTHENTICATED actor — a users.id. Authority never comes from a parameter. */
  actorUserId: string
  actorRole: RequiredRole
  readinessPassed: string[]
  readinessFailed: string[]
  /** listings.agent_id — an AGENTS id (pg_constraint: listings_agent_id_fkey → agents.id). */
  listingAgentRecordId: string | null
  stageEnteredAt: string | null
}

type ListingStageGateResult =
  | ({ ok: true } & ListingStageGateContext)
  | { ok: false; error: string }

async function requireListingStageAdvance(
  supabase: Awaited<ReturnType<typeof createClient>>,
  listingId: string,
  target: string,
): Promise<ListingStageGateResult> {
  // 1. The target must be a stage the TABLE declares. listings_lifecycle_stage_check
  //    admits exactly these values live, so an unknown one is a write the database
  //    would refuse — and an unrefused refusal is how a stage change becomes a no-op.
  const def = getStageDefinition(target as ListingStage)
  if (!def) return { ok: false, error: `Unknown listing stage "${target}"` }

  // 2. Identity from the SESSION. A caller-supplied id can name whoever it likes;
  //    role authority must not be derivable from a parameter.
  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError) return { ok: false, error: `Not authenticated: ${authError.message}` }
  const actor = authData?.user
  if (!actor) return { ok: false, error: "Not authenticated" }

  const { data: profile, error: profileError } = await supabase
    .from("users")
    .select("user_type, role, brokerage_id")
    .eq("id", actor.id)
    .maybeSingle()
  if (profileError) return { ok: false, error: `Could not read your profile: ${profileError.message}` }
  if (!profile) return { ok: false, error: "User profile not found" }
  if (!profile.brokerage_id) return { ok: false, error: "No brokerage found for this user" }

  const rawUserType = (profile.user_type as string | null) || (profile.role as string | null) || ""
  const actorRole = normalizeLifecycleRole(rawUserType)
  if (!actorRole) {
    return {
      ok: false,
      error:
        `Role "${rawUserType || "unknown"}" is not authorized to change a listing's lifecycle stage. ` +
        `Stage authority is held by: agent, team_lead, broker, broker_owner, admin, superadmin.`,
    }
  }

  // 3. The listing's OWN stage — tenant-anchored.
  const { data: listing, error: listingError } = await supabase
    .from("listings")
    .select("id, brokerage_id, agent_id, lifecycle_stage, stage_entered_at")
    .eq("id", listingId)
    .eq("brokerage_id", profile.brokerage_id)
    .maybeSingle()

  // A GATE THAT COULD NOT READ IS NOT A GATE THAT PASSED. supabase-js resolves a
  // failed query, so without this a refusal would be indistinguishable from a
  // listing sitting in the wrong stage.
  if (listingError) return { ok: false, error: `Could not read the listing's stage: ${listingError.message}` }
  if (!listing) return { ok: false, error: "Listing not found in your brokerage" }

  const fromStage = ((listing.lifecycle_stage as string | null)?.trim() || null) as ListingStage | null
  if (!fromStage) {
    // listings.lifecycle_stage is NOT NULL with DEFAULT 'LEAD' live, so an empty
    // one is an anomaly. Defaulting it to LEAD here would invent a predecessor
    // and let the gate pass on a guess.
    return { ok: false, error: "This listing has no lifecycle stage recorded, so it cannot be advanced" }
  }

  // 4. Readiness — the checks the TARGET declares, evaluated against live data.
  const readiness = await evaluateReadinessChecks(supabase, listingId, def.readinessChecks)

  // 5. The canonical validator does role authority + predecessor + readiness, all
  //    read out of the stage definition. `entersFromAnyStage` is the table's own
  //    rule for the terminal exit stages that declare no allowedFrom (see
  //    LISTING_CANCELLED); expressing it as "no predecessor requirement" is
  //    exactly the branch the validator already has, and role + readiness still
  //    apply to those stages.
  const validation = validateStageTransition({
    currentStage: entersFromAnyStage(target as ListingStage) ? null : fromStage,
    targetStage: target as ListingStage,
    userRole: actorRole,
    userId: actor.id,
    listingId,
    completedReadinessChecks: readiness.passedChecks,
    // NO BYPASS ON THIS PATH. The audited override lives at the action layer.
    isAdminOverride: false,
  })
  if (!validation.allowed) {
    return { ok: false, error: validation.reason ?? `Cannot advance from "${fromStage}" to "${target}"` }
  }

  return {
    ok: true,
    listingId,
    brokerageId: profile.brokerage_id as string,
    fromStage,
    actorUserId: actor.id,
    actorRole,
    readinessPassed: readiness.passedChecks,
    readinessFailed: readiness.failedChecks,
    listingAgentRecordId: (listing.agent_id as string | null) ?? null,
    stageEnteredAt: (listing.stage_entered_at as string | null) ?? null,
  }
}

/**
 * IDENTITY CLASSES. `listing_stage_history.completed_by` FKs users(id)
 * (pg_constraint: listing_stage_history_completed_by_fkey), while
 * `listings.agent_id` FKs agents(id). Callers of advanceListingStage pass
 * whichever they have — the stage pipeline passes a users id, the AI-chat tool
 * passes `listing.agent_id`, an AGENTS id — so the supplied value is RESOLVED
 * through the canonical helper instead of being written straight into a users
 * FK, where it would be refused and (undestructured) leave no history at all.
 * `supplied ?? session.id` without the resolution step is the bug this avoids.
 */
/**
 * The signed-in caller's brokerage, or null.
 *
 * These services take only an entity id, and the request-scoped client means RLS
 * applies — but RLS is not a sufficient tenant boundary in this schema: several
 * policies read `(brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())`,
 * so an untenanted row satisfies the predicate for EVERY brokerage. The explicit
 * filter is the boundary; the policy is the backstop, not the reverse.
 */
async function callerBrokerageId(
  supabase: Awaited<ReturnType<typeof createClient>>,
): Promise<string | null> {
  const { data: auth } = await supabase.auth.getUser()
  if (!auth?.user) return null
  const { data: profile, error } = await supabase
    .from("users").select("brokerage_id").eq("id", auth.user.id).maybeSingle()
  if (error || !profile?.brokerage_id) return null
  return profile.brokerage_id as string
}

async function resolveHistoryActorUserId(
  supabase: Awaited<ReturnType<typeof createClient>>,
  suppliedId: string | null | undefined,
  sessionUserId: string,
  brokerageId: string,
): Promise<string> {
  if (!suppliedId || suppliedId === sessionUserId) return sessionUserId

  const { data: asUser, error: userError } = await supabase
    .from("users")
    .select("id")
    .eq("id", suppliedId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (!userError && asUser?.id) return asUser.id as string

  const resolved = await resolveAgentRecordToUserId(suppliedId)
  if (!resolved) return sessionUserId

  // The resolved user must be in the same tenant before it is written.
  const { data: sameTenant, error: tenantError } = await supabase
    .from("users")
    .select("id")
    .eq("id", resolved)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (tenantError || !sameTenant?.id) return sessionUserId
  return sameTenant.id as string
}

/**
 * The Zoom meeting for a listing appointment on the booker's connected scope (agent → team → brokerage). Never blocks a
 * booking: a scope with no Zoom (or an API error) returns the honest outcome in `metadata.zoom_outcome` and no location.
 */
export async function ensureListingAppointmentZoom(
  agentUserId: string,
  brokerageId: string,
  startAt: Date,
): Promise<{ location: string | null; metadata: Record<string, unknown> }> {
  try {
    const { ensureZoomMeetingForAppointment } = await import("@/lib/connections/zoom")
    const { connectionScopeForUserType } = await import("@/lib/connections/field-spec")
    const { createServiceClient } = await import("@/lib/supabase/service")
    const svc = createServiceClient()
    // TENANT SCOPE: the service client bypasses RLS, so the booker lookup carries the brokerage; platform_role rides along (§4).
    const { data: booker, error: bookerError } = await svc
      .from("users").select("user_type, platform_role, team_id, brokerage_id")
      .eq("id", agentUserId).eq("brokerage_id", brokerageId).maybeSingle()
    if (bookerError) throw new Error(`booker lookup failed: ${bookerError.message}`)
    const scope = connectionScopeForUserType((booker?.user_type as string) ?? "", (booker?.platform_role as string | null) ?? null).scope
    const outcome = await ensureZoomMeetingForAppointment(svc, {
      host: { scope: scope as any, agentUserId, teamId: (booker?.team_id as string | null) ?? null, brokerageId: (booker?.brokerage_id as string | null) ?? brokerageId },
      topic: "Listing Appointment",
      startAt,
      endAt: new Date(startAt.getTime() + 60 * 60_000),
    })
    if (outcome.created) {
      return { location: outcome.joinUrl, metadata: { zoom: { meeting_id: outcome.meetingId, join_url: outcome.joinUrl, start_url: outcome.startUrl, host_owner_type: outcome.hostOwnerType, host_owner_id: outcome.hostOwnerId } } }
    }
    return { location: null, metadata: { zoom_outcome: { created: false, reason: outcome.reason, detail: outcome.detail } } }
  } catch (e: any) {
    return { location: null, metadata: { zoom_outcome: { created: false, reason: "api_error", detail: e?.message ?? "Zoom lane error" } } }
  }
}

/**
 * THE LISTING SIDE OF A BOOKED LISTING APPOINTMENT (merged from the retired service). The listing carries the denormalized time
 * and a link to the calendar row (the listing card, the prep chain's lookup, the ROI ledger and the lifecycle award read them).
 * Only the STAGE write is gated (requireListingStageAdvance): it moves to APPOINTMENT_SET when the table admits the edge and is
 * left alone otherwise — never regressed, never invented. Tenant-pinned; a zero-row update is a refusal (§3).
 */
export async function recordListingAppointmentOnListing(
  supabase: Awaited<ReturnType<typeof createClient>>,
  input: { listingId: string; brokerageId: string; appointmentAt: string; notes?: string | null; calendarEventId: string },
): Promise<{ ok: true; stageAdvanced: boolean } | { ok: false; error: string }> {
  const gate = await requireListingStageAdvance(supabase, input.listingId, "APPOINTMENT_SET")
  if (!gate.ok) console.warn(`[recordListingAppointmentOnListing] listing ${input.listingId}: appointment booked, lifecycle_stage left as-is — ${gate.error}`)
  const { data, error } = await supabase
    .from("listings")
    .update({
      appointment_at:       new Date(input.appointmentAt).toISOString(),
      appointment_notes:    input.notes ?? null,
      appointment_event_id: input.calendarEventId,
      ...(gate.ok ? { lifecycle_stage: "APPOINTMENT_SET" } : {}),
      updated_at:           new Date().toISOString(),
    })
    .eq("id", input.listingId)
    .eq("brokerage_id", input.brokerageId)
    .select("id")
  if (error) return { ok: false, error: `The listing was not updated with the appointment: ${error.message}` }
  if (!data || data.length === 0) return { ok: false, error: "The listing was not updated with the appointment (not found in your brokerage)" }
  return { ok: true, stageAdvanced: gate.ok }
}

/**
 * A RESCHEDULED or CANCELLED listing appointment keeps the listing in step (wave 157, lane 157O.3 — W157-40 negative: "an
 * appointment changed but the listing / its readers left stale"). Only the listing whose appointment_event_id IS this calendar
 * row is touched (tenant-pinned): a reschedule moves listings.appointment_at; a cancel clears appointment_at, appointment_notes
 * and appointment_event_id, so the ROI ledger stops counting it, the prep chain's listing lookup no longer finds a dead row,
 * and the lifecycle award has no appointment evidence. The lifecycle STAGE is NOT moved back on a cancel: the stage table has
 * no governed edge out of APPOINTMENT_SET other than the listing's own exit stages, and inventing one would be an ungated stage
 * writer (§6) — the agent re-books (which keeps the stage) or advances / withdraws the listing through advanceListingStage.
 * A booking with no listing link is "none" (nothing to keep in step), never a failure.
 */
export async function syncListingAppointmentChange(
  supabase: Awaited<ReturnType<typeof createClient>>,
  input: { brokerageId: string; calendarEventId: string; change: "rescheduled" | "cancelled"; appointmentAt?: string | null },
): Promise<{ ok: true; listingsUpdated: number } | { ok: false; error: string }> {
  const patch = input.change === "rescheduled"
    ? (input.appointmentAt ? { appointment_at: new Date(input.appointmentAt).toISOString(), updated_at: new Date().toISOString() } : null)
    : { appointment_at: null, appointment_notes: null, appointment_event_id: null, updated_at: new Date().toISOString() }
  if (!patch) return { ok: false, error: "A rescheduled appointment needs its new time" }
  const { data, error } = await supabase
    .from("listings")
    .update(patch)
    .eq("appointment_event_id", input.calendarEventId)
    .eq("brokerage_id", input.brokerageId)
    .select("id")
  if (error) return { ok: false, error: `The listing was not kept in step with the ${input.change} appointment: ${error.message}` }
  return { ok: true, listingsUpdated: Array.isArray(data) ? data.length : 0 }
}

export async function scheduleListingAppointmentService(
  params: {
    listing_id: string
    contact_id: string
    appointment_date: string
    appointment_time: string
    notes?: string
    /** "zoom" → attempt a REAL Zoom meeting on the booking agent's connected
     *  scope (agent → team → brokerage). Honest in-person default otherwise. */
    meeting_mode?: "zoom" | "in_person"
  },
  agentId: string,
  brokerageId: string
) {
  const supabase = await createClient()

  // The seller listing-presentation appointment is a FIRST-CLASS calendar event
  // (flows to the agent's daily briefing, calendar view, and Google sync), with the
  // listing carrying the denormalized time + a FK to the event for the listing card.
  // (Previously written to phantom listings.appointment_date/_time/notes — silently failed.)
  const appointmentAt = new Date(`${params.appointment_date}T${params.appointment_time}`).toISOString()

  // THE ONE LEAD-TIME POLICY (wave 157, lane 157M.1). Measured at base 968ce599: the listing consult (and the agent's voice
  // assistant, whose schedule_appointment command lands here) booked at any time. Judged in the LISTING's market zone. This
  // door carries no short-notice exception — an exception needs the agent's explicit acknowledgment, which only the agent
  // calendar door takes (a voice command or a model-filled field can never supply it).
  const { data: lstForZone, error: lstZoneErr } = await supabase
    .from("listings").select("state").eq("id", params.listing_id).eq("brokerage_id", brokerageId).maybeSingle()
  if (lstZoneErr) throw new Error(`Could not read the listing to schedule this appointment: ${lstZoneErr.message}`)
  const leadPolicy = await import("@/lib/home-value/listing-appointment")
  const apptZone = leadPolicy.resolveListingAppointmentTimeZone({ propertyState: (lstForZone as { state?: string | null } | null)?.state ?? null })
  const leadDecision = leadPolicy.decideListingAppointmentBooking({ startAt: appointmentAt, timeZone: apptZone.zone, zoneSource: apptZone.source })
  if (!leadDecision.ok) throw new Error(leadDecision.message)
  const leadTimeStamp = leadPolicy.listingAppointmentPolicyStamp(leadDecision, new Date(), "listing_consult")

  // ── Zoom branch (additive, round 39) — never blocks the booking ────────────
  let zoomLocation: string | null = null
  let zoomMetadata: Record<string, unknown> = {}
  if (params.meeting_mode === "zoom") {
    try {
      const { ensureZoomMeetingForAppointment } = await import("@/lib/connections/zoom")
      const { connectionScopeForUserType } = await import("@/lib/connections/field-spec")
      const { createServiceClient } = await import("@/lib/supabase/service")
      const svc = createServiceClient()
      // TENANT SCOPE: `svc` is a service-role client and bypasses RLS, so the
      // booker lookup carries the brokerage explicitly. A refused read used to
      // fall through to an empty user_type and silently pick the wrong Zoom
      // host scope.
      // platform_role rides along (§4): a platform-staff booker resolves to the
      // platform host scope only through BOTH identity columns.
      const { data: booker, error: bookerError } = await svc
        .from("users").select("user_type, platform_role, team_id, brokerage_id")
        .eq("id", agentId).eq("brokerage_id", brokerageId).maybeSingle()
      if (bookerError) throw new Error(`booker lookup failed: ${bookerError.message}`)
      const scope = connectionScopeForUserType(
        (booker?.user_type as string) ?? "",
        (booker?.platform_role as string | null) ?? null,
      ).scope
      const start = new Date(appointmentAt)
      const outcome = await ensureZoomMeetingForAppointment(svc, {
        host: {
          scope: scope as any,
          agentUserId: agentId,
          teamId: (booker?.team_id as string | null) ?? null,
          brokerageId: (booker?.brokerage_id as string | null) ?? brokerageId,
        },
        topic: "Listing Appointment",
        startAt: start,
        endAt: new Date(start.getTime() + 60 * 60_000),
      })
      if (outcome.created) {
        zoomLocation = outcome.joinUrl
        zoomMetadata = {
          zoom: {
            meeting_id: outcome.meetingId,
            join_url: outcome.joinUrl,
            start_url: outcome.startUrl,
            host_owner_type: outcome.hostOwnerType,
            host_owner_id: outcome.hostOwnerId,
          },
        }
      } else {
        zoomMetadata = { zoom_outcome: { created: false, reason: outcome.reason, detail: outcome.detail } }
      }
    } catch (e: any) {
      zoomMetadata = { zoom_outcome: { created: false, reason: "api_error", detail: e?.message ?? "Zoom lane error" } }
    }
  }

  const { data: calEvent, error: calErr } = await supabase
    .from("calendar_events")
    .insert({
      brokerage_id: brokerageId,
      entity_type: "listing",
      entity_id: params.listing_id,
      event_type: "listing_appointment",
      start_at: appointmentAt,
      is_system_generated: false,
      // agent_user_id lets the Zoom transcript lane resolve the agent later.
      agent_user_id: agentId,
      ...(zoomLocation ? { location: zoomLocation } : {}),
      ...(apptZone.source === "fallback" ? {} : { timezone_name: apptZone.zone }),
      metadata: { contact_id: params.contact_id, agent_id: agentId, notes: params.notes ?? null, ...zoomMetadata, lead_time_policy: leadTimeStamp },
    })
    .select("id")
    .single()
  if (calErr) throw calErr

  // FOUND 2026-09-09 by scripts/lifecycle-lib-defects-simulator.ts once
  // d1.both-stage-writers-are-gated DERIVED its writer list from the source instead
  // of a hand-kept pair: this was a THIRD writer of listings.lifecycle_stage that ran
  // no gate and pinned no tenant. The booking itself must still land (a seller who
  // re-books from CMA_GENERATION is not "advancing"), so only the STAGE write is
  // gated: it moves to APPOINTMENT_SET when the table admits the edge and is left
  // alone otherwise — never regressed, never invented.
  const gate = await requireListingStageAdvance(supabase, params.listing_id, "APPOINTMENT_SET")
  if (!gate.ok) {
    console.warn(`[scheduleListingAppointmentService] listing ${params.listing_id}: appointment booked, lifecycle_stage left as-is — ${gate.error}`)
  }
  const { data, error } = await supabase
    .from("listings")
    .update({
      appointment_at:       appointmentAt,
      appointment_notes:    params.notes ?? null,
      appointment_event_id: calEvent.id,
      ...(gate.ok ? { lifecycle_stage: "APPOINTMENT_SET" } : {}),
      updated_at:           new Date().toISOString(),
    })
    .eq("id", params.listing_id)
    .eq("brokerage_id", brokerageId)
    .select()
    .single()

  if (error) throw error

  // NOTE: orchestration (the listing-appt-prep chain: CMA → presentation → chapter videos → drip →
  // pre-listing postcard) is triggered explicitly by the scheduleListingAppointment server action via
  // triggerChainsForEvent("listing.appointment_set"), which carries the listing's property_data. This
  // service used to emit a separate logListingAppointmentSet('listing_appointment_scheduled') event
  // that matched NO chain/handler — removed (drift consolidated onto the single canonical trigger).
  return { success: true, listing: data, appointmentEventId: calEvent.id }
}

// markListingSignedService + markListingLiveService were RETIRED — they duplicated the stage spine but
// fired orphaned underscore events the dotted dispatcher never matched. The UI drives every stage
// change through advanceListingStage; canonical-stage automations run at the action layer
// (fireStageAutomations), and the MLS packet queues there on MLS_ACTIVE. No remaining caller.

/**
 * The SECOND ungated writer of listings.lifecycle_stage in this file. It is
 * reachable from the exported server action app/actions/listing-lifecycle.ts
 * ::updateListingStage, so gating only advanceListingStageService would have
 * left the front door locked and this one open. Same derived gate, same rules.
 * Kept (not folded into advance) because it is a distinct exported capability
 * with its own caller — this is a fix, not a consolidation.
 */
// updateListingStageService RETIRED (2026-09-09, wave 46) — duplicate writer of listings.lifecycle_stage.
// Survivor: advanceListingStageService below (same requireListingStageAdvance gate, same statusForStage
// lockstep, plus stage history, kernel events and the seller-to-lifetime transition the duplicate never had).
// Caller app/actions/listing-lifecycle.ts::updateListingStage was retired with it.

/**
 * Resolve the gate verdict the status map needs — ONCE, for both writers in this file.
 *
 * WHY IT IS A FUNCTION AND NOT TWO INLINE BLOCKS: this file has two writers of
 * listings.lifecycle_stage, and a second copy of "did compliance pass?" is exactly the
 * two-spellings defect §6 forbids. The verdict itself is not computed here either — it comes
 * from lib/listings/listing-activation-gate.ts, which owns the question.
 *
 * COST: returns undefined immediately for an ungated stage, so the overwhelming majority of
 * transitions do no I/O at all. isGatedStage is derived from the map, never a hardcoded stage
 * name (§2 — a hardcoded name is a waypoint that stops paying attention the day the map grows).
 *
 * FAIL CLOSED (§4): a refused read yields `false`, which the pure map treats as NOT PROVEN and
 * answers with undefined — status untouched. The refusal is logged as UNKNOWN and explicitly not
 * as "compliance has not passed", because the two send a transaction coordinator to different
 * places and only one of them is a real errand.
 */
async function resolveListingStatusGate(
  supabase: Awaited<ReturnType<typeof createClient>>,
  toStage: string,
  listingId: string,
  brokerageId: string,
): Promise<ListingStatusGate | undefined> {
  if (!isGatedStage(toStage)) return undefined
  const { listingAgreementComplianceState } = await import("@/lib/listings/listing-activation-gate")
  const state = await listingAgreementComplianceState(supabase as any, { listingId, brokerageId })
  if (state === "unknown") {
    console.error(
      `[listing-lifecycle] listing ${listingId} → ${toStage}: the listing-agreement compliance read was REFUSED, so the gate could not run. listings.status is left untouched — this is NOT "compliance has not passed" and must not be chased as one`,
    )
  }
  return { listingAgreementCompliancePassed: state === "passed" }
}

/**
 * SELLER → LIFETIME CUSTOMER, on the survivor.
 *
 * MERGED FROM app/actions/listing-lifecycle-core.ts::executeListingTransition (the
 * TWO-WRITER hazard the kernel path carried — see the note on updateListingStageAction,
 * app/actions/listings-kernel.ts:774). That path is the orphan: nothing calls it
 * (scripts/listings-kernel-wiring-simulator.ts only names the symbols). This is the
 * ONLY writer of listings.lifecycle_stage the UI actually reaches
 * (stage-pipeline.tsx → app/actions/listing-lifecycle.ts:advanceListingStage → here),
 * so the CLOSED side effect belongs on this path or it never runs at all — moved, not
 * copied: app/actions/listing-lifecycle-core.ts:691 now imports this export instead of
 * keeping its own body, so there is exactly one seller→lifetime writer (§6).
 */
export async function handleSellerToLifetimeTransition(
  supabase: Awaited<ReturnType<typeof createClient>>,
  listingId: string,
  agentId: string,
  brokerageId: string,
): Promise<{ contactId: string | null }> {
  // agentId here is an agents.id (listings.agent_id → agents(id)), and both
  // client_portal_messages.agent_id and agents.id below are the SAME id space —
  // verified via pg_constraint (cpm_agent_id_fkey → agents(id)). "" means the
  // listing has no agent record; it must become NULL, not an empty uuid string
  // that fails the FK.
  const agentRecordId: string | null = agentId?.trim() ? agentId : null

  // Fetch listing with seller contact and address
  const { data: listingWithContact, error: listingError } = await supabase
    .from("listings")
    .select("seller_contact_id, address, city, state")
    .eq("id", listingId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  if (listingError) {
    console.error("[handleSellerToLifetimeTransition] listing read failed — seller NOT converted:", listingError.message)
    return { contactId: null }
  }
  // Returns the resolved contactId (or null) so the caller can hand the SAME
  // contact to the sphere_of_influence manager without a second listings read —
  // one query answers both "who is the seller" and "did we find them" (§6: one
  // fetch, one vocabulary for "the seller on this listing").
  if (!listingWithContact?.seller_contact_id) return { contactId: null }

  const { seller_contact_id: contactId, address, city, state } = listingWithContact
  const propertyAddress = [address, city, state].filter(Boolean).join(", ")
  const now = new Date().toISOString()
  const closedDate = new Date().toLocaleDateString()

  // 1. Convert contact to lifetime customer. THIS IS THE WHOLE POINT OF CLOSING A
  //    LISTING — tenant-anchored and checked, never fire-and-forget. See the full
  //    history of this write at the moved-from site (git blame on the tombstone
  //    below names it); unchanged here, only relocated.
  const { error: convertError } = await supabase
    .from("contacts")
    .update({
      contact_type: LIFETIME_CUSTOMER_TYPE,
      lifecycle_state: LIFETIME_CUSTOMER_TYPE,
      notes: `Converted to lifetime customer on ${closedDate} after closing at ${propertyAddress}`,
      updated_at: now,
    })
    .eq("id", contactId)
    .eq("brokerage_id", brokerageId)

  if (convertError) {
    console.error(
      "[handleSellerToLifetimeTransition] seller was NOT converted to a lifetime customer:",
      convertError.message,
    )
  }

  // 2. Send portal message — brand-voiced via the AI gateway (them-first, Fair-Housing
  //    redrafted), with the canned line as the deterministic FALLBACK floor.
  const { generateSellerHandlerCopy } = await import("@/lib/agents/seller-handler-copy")
  const { createServiceClient } = await import("@/lib/supabase/service")
  const closingCopy = await generateSellerHandlerCopy({
    brokerageId,
    contactId,
    purpose:
      "Warmly congratulate the seller on their successful closing, let them know their portal now reflects their new status, and that you remain their lifetime real estate resource. Short, genuine, no pressure.",
    facts: propertyAddress ? [{ label: "Property just sold", value: propertyAddress }] : undefined,
    fallback: {
      subject: "Congratulations on your closing!",
      body: `Congratulations on your successful closing! Your portal is now updated to reflect your homeowner status. We look forward to being your lifetime real estate resource.`,
    },
  }, createServiceClient())
  const { error: portalError } = await supabase
    .from("client_portal_messages")
    .insert({
      contact_id: contactId,
      brokerage_id: brokerageId,
      // agents.id — same id space as the FK. NOT a users.id.
      agent_id: agentRecordId,
      body: closingCopy.body,
      direction: "agent_to_client",
    })

  if (portalError) {
    console.error(
      "[handleSellerToLifetimeTransition] closing message never reached the seller's portal:",
      portalError.message,
    )
  }

  // 3. THE CANONICAL EVENT (wave 104, lane 104E). This transition emitted nothing — the buyer side's
  //    lifetime move reaches the kernel as LIFETIME_CUSTOMER (lib/kernel/lifecycle.ts, the lifecycle
  //    logger) and the seller side was dark; the SELLER_LIFETIME_TRANSITION award sat here as a direct
  //    call-site award. Now ONE emit carries both: metadata.side 'seller' + metadata.agent_id, and the
  //    event reactor's lifecycle rule (lib/gamification/award-points.ts, `when: "seller_side"`) awards
  //    the agent once per contact. TOMBSTONE: the awardAgentPoints call that stood here — survivor
  //    lib/gamification/lifecycle-awards.ts via lib/kernel/event-reactor.ts '(L6)'.
  try {
    const { emitKernelEvent } = await import("@/lib/kernel/emit")
    const res = await emitKernelEvent({
      event: KernelEvent.LIFETIME_CUSTOMER,
      brokerageId,
      entityType: "contact",
      entityId: contactId,
      contactId,
      listingId,
      agentId: agentRecordId || null,
      metadata: { side: "seller", agent_id: agentRecordId || null, listing_id: listingId },
    })
    if (res.error) console.error("[handleSellerToLifetimeTransition] LIFETIME_CUSTOMER did not emit (portal message already sent):", res.error)
  } catch (err) {
    console.error("[handleSellerToLifetimeTransition] LIFETIME_CUSTOMER emit threw (portal message already sent):", err instanceof Error ? err.message : String(err))
  }

  return { contactId }
}

export async function advanceListingStageService(
  listingId: string,
  toStage: string,
  agentId: string,
  notes?: string
) {
  const supabase = await createClient()

  // THE GATE. Derived from LISTING_LIFECYCLE_STAGES — see
  // requireListingStageAdvance above. Everything below this line runs only on a
  // transition the stage table, the readiness checks and the actor's role all
  // admit.
  const gate = await requireListingStageAdvance(supabase, listingId, toStage)
  if (!gate.ok) {
    return { success: false, error: gate.error }
  }

  const now = new Date().toISOString()
  const completedBy = await resolveHistoryActorUserId(supabase, agentId, gate.actorUserId, gate.brokerageId)

  // Close the currently-open history row. Every write below is error-checked:
  // an unchecked write is how a stage advance reports success while the audit
  // trail it claims to keep was refused. Live proof that this mattered:
  // listing_stage_history holds 0 rows.
  const { error: closeError } = await supabase
    .from("listing_stage_history")
    .update({
      exited_at: now,
      duration_days: Math.floor(
        (new Date().getTime() - new Date(gate.stageEnteredAt || now).getTime()) / (1000 * 60 * 60 * 24),
      ),
    })
    .eq("listing_id", listingId)
    .eq("brokerage_id", gate.brokerageId)
    .is("exited_at", null)
  if (closeError) {
    return { success: false, error: `Could not close the previous stage record: ${closeError.message}` }
  }

  // listing_stage_history is a separate table — its own entered_at/exited_at
  // columns are NOT the listings.* columns being deprecated; keep these.
  // brokerage_id was omitted, so every row this path wrote was tenant-unscoped
  // (its RLS insert policy permits a NULL brokerage_id, which is why nobody
  // noticed). from_stage / readiness_passed / readiness_failed are real columns
  // that nothing was filling; the gate now has honest values for all three.
  const { error: historyError } = await supabase.from("listing_stage_history").insert({
    brokerage_id: gate.brokerageId,
    listing_id: listingId,
    stage_name: toStage,
    from_stage: gate.fromStage,
    entered_at: now,
    completed_by: completedBy, // FK → users(id); resolved, never the raw agents id
    is_override: false,
    readiness_passed: gate.readinessPassed,
    readiness_failed: gate.readinessFailed,
    notes,
  })
  if (historyError) {
    return { success: false, error: `Could not record the stage change: ${historyError.message}` }
  }

  // ── THE RULING'S GATE (owner 2026-09-05) ────────────────────────────────────
  // Only a GATED target stage pays for a read; isGatedStage is derived from the map
  // itself, so an ungated advance costs exactly what it did before. `gate.brokerageId`
  // here is the one this service already authorized against — the tenant is not
  // re-derived from anything a caller supplied (§4).
  const statusGate = await resolveListingStatusGate(supabase, toStage, listingId, gate.brokerageId)

  const { error: stageError } = await supabase
    .from("listings")
    .update({
      lifecycle_stage:   toStage,
      stage_entered_at:  now,
      // Keep the coarse listings.status in lockstep with the stage machine —
      // the same rule lib/kernel/lifecycle.ts applies on its path, from the
      // same shared map, so the two writers cannot disagree about whether a
      // listing is publicly live. `statusGate` is resolved above, and only when
      // the target stage is gated.
      ...(statusForStage(toStage, statusGate) ? { status: statusForStage(toStage, statusGate) } : {}),
      updated_at:        now,
    })
    .eq("id", listingId)
    .eq("brokerage_id", gate.brokerageId)
  if (stageError) {
    return { success: false, error: `Could not advance the listing's stage: ${stageError.message}` }
  }

  // Stage automations run at the ACTION layer keyed on the CANONICAL stages
  // (app/actions/listing-lifecycle.ts::fireStageAutomations). The old triggerStageActions switch +
  // its exclusively-used helpers (generateSellerVideo / postListingToSocial / enrollLifetimeCustomer /
  // scheduleReviewRequests / trackClosingGift / notifySeller) were RETIRED: they never fired (legacy
  // lowercase stage vocabulary vs the canonical UPPERCASE stages) and were redundant with the canonical
  // flows (kernel transaction-close owns lifetime/reviews; marketing agents + crons own social/video).

  // ── Convert the seller to a lifetime customer, on whichever stage the TABLE
  // ── declares triggers it ─────────────────────────────────────────────────
  // MERGED FROM THE ORPHANED KERNEL PATH (app/actions/listings-kernel.ts:934
  // closeListingAction → lib/kernel/listings.ts:863 closeListingLifecycle →
  // updateListingStage → executeListingTransition). Nothing calls that chain —
  // scripts/listings-kernel-wiring-simulator.ts only names the symbols — so the
  // seller-to-lifetime handoff never ran for a listing closed the only way a
  // user actually can, through this service. Best-effort: the stage write above
  // already committed, so a failure here must not be reported as a failed close.
  //
  // DERIVED, NOT HAND-WRITTEN: `toStage === "CLOSED"` would be exactly the
  // stage-list-copied-out-of-the-table drift this file's own gate exists to
  // prevent (see requireListingStageAdvance above, and
  // scripts/lifecycle-lib-defects-simulator.ts, d1.service-holds-no-hand-
  // written-stage-list). The flag lives on the stage's own row in
  // LISTING_LIFECYCLE_STAGES (lib/listing-lifecycle/lifecycle-definitions.ts),
  // same place allowedFrom/readinessChecks/requiredRoles live.
  if (getStageDefinition(toStage as ListingStage)?.triggersLifetimeTransition) {
    try {
      const { contactId } = await handleSellerToLifetimeTransition(supabase, listingId, gate.listingAgentRecordId ?? "", gate.brokerageId)

      // ── OWNER RULING 2026-09-09: "lifetime transition should not send back on the
      // ── market to the shopping manager, should be closed and sent to sphere. the
      // ── back on market is only when the listing doesnt close." ────────────────
      // handleSellerToLifetimeTransition above converts the seller record; this is
      // the SECOND half — handing the client to the manager who owns the ongoing
      // relationship. SAME signal vocabulary the transaction-close path already
      // publishes (app/actions/transaction-stage-machine.ts:237, consumed by
      // "sphere_of_influence:deal_closed" in lib/kernel/manager-signals.ts) — not a
      // second spelling of "a deal closed" (§6). The back-on-market handoff below is
      // structurally unreachable from this stage (see isBackOnMarket's terminal-stage
      // filter in lib/listings/back-on-market.ts) so there is no branch to suppress —
      // this IS the replacement for it on the path that actually closes.
      //
      // DEDUPE ACROSS THE TWO deal_closed PRODUCERS (this lane's item 3): once a
      // listing has a linked transaction, that transaction's OWN stage machine is
      // the richer producer (it also closes referrals and resolves consult
      // outcomes — see transaction-stage-machine.ts:212-259) and owns this handoff
      // when the TRANSACTION reaches ITS OWN closed stage. Publishing here too would
      // hand the same client to Sphere twice for one deal. So this path publishes
      // ONLY when no transaction is linked to this listing — the one case the
      // transaction-close producer can never fire for. A REFUSED lookup fails
      // CLOSED (skips the publish, logs loudly) rather than risking a duplicate
      // welcome — "nobody checked" must not render as "checked and fine" (§4).
      if (contactId) {
        const { createServiceClient } = await import("@/lib/supabase/service")
        const svc = createServiceClient()
        const { data: linkedTransaction, error: txnLookupError } = await svc
          .from("transactions")
          .select("id")
          .eq("listing_id", listingId)
          .eq("brokerage_id", gate.brokerageId)
          .limit(1)
          .maybeSingle()
        if (txnLookupError) {
          console.error(
            "[advanceListingStageService] transaction lookup for the deal_closed dedupe was REFUSED — sphere handoff skipped rather than risking a duplicate welcome:",
            txnLookupError.message,
          )
        } else if (!linkedTransaction) {
          const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
          const dealClosed = await publishManagerSignal({
            brokerageId: gate.brokerageId,
            fromManager: "listing_concierge",
            toManager: "sphere_of_influence",
            signalType: "deal_closed",
            entityType: "listing",
            entityId: listingId,
            contactId,
            message: "A listing just closed — this client is now lifetime territory. Over to you for the welcome.",
          }, svc)
          if (!dealClosed.ok) {
            console.error("[advanceListingStageService] deal_closed signal to Sphere failed:", dealClosed.reason)
          }
        }
        // else: a transaction is already linked — its own stage machine owns the
        // deal_closed handoff (app/actions/transaction-stage-machine.ts:212-259).
      }
    } catch (err) {
      console.error("[advanceListingStageService] seller-to-lifetime transition threw:", err)
    }
  }

  // ── Fan out the lifecycle event ───────────────────────────────────────────
  // MERGED FROM THE SAME ORPHANED KERNEL PATH
  // (app/actions/listing-lifecycle-core.ts:546-613 executeListingTransition).
  // Maps stage → kernel event so brokerages can wire campaign_sequences AND the
  // seller portal gets a transparency_update card automatically (the reactor
  // this feeds also fires the listing_concierge → campaign_orchestrator manager
  // handoff on COMING_SOON_SENT / LISTING_PUBLISHED). Every transition also
  // fires the generic LISTING_STAGE_CHANGED so brokerages can listen on the
  // catch-all. entityType stays "listing" (NOT "listing_stage_machine") —
  // that second entity type belongs to transitionLifecycle's own audit row,
  // which this path does not call; writing it here would be a second, disagreeing
  // producer of the same stream (see the note on setMilestonePortalVisibility,
  // app/actions/listing-lifecycle.ts:473, on why both streams must never merge
  // into one write path).
  try {
    const { emitKernelEvent } = await import("@/lib/kernel/emit")

    // Verified against the live listings_lifecycle_stage_check (scripts/check-vocabularies.ts) —
    // every key below is one of the 34 admitted values, same list executeListingTransition uses.
    const STAGE_TO_EVENT: Partial<Record<string, string | undefined>> = {
      COMING_SOON_PREP:   KernelEvent.COMING_SOON_SENT,
      COMING_SOON_ACTIVE: KernelEvent.COMING_SOON_SENT,
      MLS_ACTIVE:         KernelEvent.LISTING_PUBLISHED,
      UNDER_CONTRACT:     KernelEvent.LISTING_UNDER_CONTRACT,
      LISTING_CANCELLED:  KernelEvent.LISTING_CANCELLED,
      LISTING_EXPIRED:    KernelEvent.LISTING_EXPIRED,
    }
    const stageEvent = STAGE_TO_EVENT[toStage]
    const sharedCtx = {
      brokerageId:  gate.brokerageId,
      entityType:   "listing" as const,
      entityId:     listingId,
      listingId,
      agentUserId:  gate.actorUserId,
      actorUserId:  gate.actorUserId,
      metadata: {
        from_stage: gate.fromStage,
        to_stage:   toStage,
        notes:      notes ?? null,
      },
    }
    if (stageEvent) {
      await emitKernelEvent({ event: stageEvent, ...sharedCtx })
    }
    await emitKernelEvent({
      event: KernelEvent.LISTING_STAGE_CHANGED,
      ...sharedCtx,
      metadata: { ...sharedCtx.metadata, mapped_event: stageEvent ?? null },
    })
  } catch (err) {
    console.error("[advanceListingStageService] emitKernelEvent failed", err)
  }

  // ── BACK ON MARKET — a deal fell through (a contract stage → active transition) ─
  // MERGED FROM THE SAME ORPHANED KERNEL PATH. The normal go-live marketing is
  // idempotent per (listing, just_listed), so a re-list silently re-markets
  // NOTHING and the buyers who SAVED the home are never told it's available
  // again. Best-effort; never affects the transition result.
  try {
    const { isBackOnMarket } = await import("@/lib/listings/back-on-market")
    if (isBackOnMarket(gate.fromStage, toStage)) {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const svc = createServiceClient()
      const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
      await publishManagerSignal({
        brokerageId: gate.brokerageId, fromManager: "listing_concierge", toManager: "shopping_agent",
        signalType: "listing_back_on_market", entityType: "listing", entityId: listingId,
        message: "A deal fell through — the listing is back on market. Re-engage the buyers who saved it.",
      }, svc)
      const agentUserId = gate.listingAgentRecordId
        ? await resolveAgentRecordToUserId(gate.listingAgentRecordId)
        : null
      if (!agentUserId && gate.listingAgentRecordId) {
        console.error(
          "[advanceListingStageService] back-on-market: no users.id for agents.id",
          gate.listingAgentRecordId,
          "— re-marketing skipped rather than dispatched against the wrong id space",
        )
      }
      if (agentUserId) {
        const { dispatchListingPromoVideo } = await import("@/lib/video/listing-promo-reactor")
        void dispatchListingPromoVideo({ brokerageId: gate.brokerageId, listingId, agentUserId, eventType: "back_on_market" })
        const { dispatchLifecycleMail } = await import("@/lib/direct-mail/listing-lifecycle-mail-reactor")
        void dispatchLifecycleMail({ brokerageId: gate.brokerageId, listingId, agentUserId, eventType: "back_on_market" })
      }
    }
  } catch (err) {
    console.error("[advanceListingStageService] back-on-market handoff failed", err)
  }

  revalidatePath(`/listings/${listingId}`)

  return { success: true, stage: toStage, fromStage: gate.fromStage }
}

// TOMBSTONE (lane 86F, orphan doctrine §1.1) — `scheduleClosingGift(listingId)`
// LIVED HERE and is gone. Its only caller was the orchestrator's
// transaction.closing_soon invoker (lib/orchestrator/internal.ts), which runs with
// no cookie — and this function's first act was callerBrokerageId(), i.e.
// auth.getUser(), so every unattended dispatch was refused "Not authenticated".
// SURVIVOR: lib/listing-lifecycle/lifecycle-event-tasks.ts::scheduleClosingGiftForListing
// — the same insert on the service client with the EVENT row's tenant, now also
// stamping closing_gifts.brokerage_id (a live column this never wrote).

/**
 * THE ONE LISTING-TIMELINE READ.
 *
 * There were TWO. app/actions/listings.ts carried a byte-for-byte copy of this
 * query against a service-role client, and because they were two the fix landed
 * on one of them: this twin had already been repointed off `profiles`, while the
 * action twin still embedded it and therefore still failed on every call. The
 * action is now a thin wrapper over this function, so there is one query to fix
 * and one place a phantom relation can hide.
 *
 * ABSORBED FROM THE ACTION TWIN — its tenant ownership check. That twin read
 * with a SERVICE-ROLE client (RLS bypassed), so its `listings.brokerage_id !==
 * caller's brokerage -> Forbidden` gate was the only thing standing between a
 * caller and any brokerage's stage history. Delegating without carrying that
 * gate here would have deleted a real access control. It is kept — and made
 * stronger, because listing_stage_history's RLS SELECT policy is
 * `brokerage_id IS NULL OR brokerage_id = current_user_brokerage_id()`: a row
 * written without the tenant stamp is readable by EVERY tenant, so the explicit
 * `.eq("brokerage_id", …)` below is what actually scopes this read.
 *
 * `completed_by:profiles(...)` embedded a table that DOES NOT EXIST in the live
 * database (information_schema has no public.profiles) — so this query failed on
 * every call, and with the error undestructured the caller received
 * `{ timeline: undefined }`, which every consumer renders as "no history".
 * listing_stage_history.completed_by FKs users(id), so users is the embed.
 */
export async function getListingTimelineService(
  listingId: string,
): Promise<{ timeline: any[]; error?: string }> {
  const supabase = await createClient()
  const brokerageId = await callerBrokerageId(supabase)
  if (!brokerageId) {
    return { timeline: [], error: "Not authenticated, or no brokerage on this account" }
  }

  const { data: listing, error: listingError } = await supabase
    .from("listings")
    .select("id")
    .eq("id", listingId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  // A refused read is not "no such listing" — reporting it as Forbidden would
  // tell the caller their own listing is somebody else's.
  if (listingError) {
    console.error("[getListingTimelineService] listing lookup failed:", listingError.message)
    return { timeline: [], error: listingError.message }
  }
  if (!listing) return { timeline: [], error: "Forbidden" }

  const { data: history, error } = await supabase
    .from("listing_stage_history")
    .select("*, completed_by:users(first_name, last_name)")
    .eq("listing_id", listingId)
    .eq("brokerage_id", brokerageId)
    .order("entered_at", { ascending: true })

  if (error) {
    console.error("[getListingTimelineService] timeline read failed:", error.message)
    return { timeline: [], error: error.message }
  }

  return { timeline: history ?? [] }
}

export async function getListingTasksService(listingId: string) {
  const supabase = await createClient()
  const brokerageId = await callerBrokerageId(supabase)
  if (!brokerageId) return { tasks: [], error: "Not authenticated, or no brokerage on this account" }
  const { data: tasks, error } = await supabase
    .from("tasks")
    .select("*")
    .eq("listing_id", listingId)
    .eq("brokerage_id", brokerageId)
    .order("due_date", { ascending: true })

  // A refused read is not an empty task list.
  if (error) {
    console.error("[getListingTasksService] task read failed:", error.message)
    return { tasks: [], error: error.message }
  }

  return { tasks: tasks ?? [] }
}

export async function completeListingTaskService(taskId: string) {
  const supabase = await createClient()
  const brokerageId = await callerBrokerageId(supabase)
  if (!brokerageId) return { success: false, error: "Not authenticated, or no brokerage on this account" }
  const { error } = await supabase
    .from("tasks")
    .update({ status: "completed", completed_at: new Date().toISOString() })
    .eq("id", taskId)
    .eq("brokerage_id", brokerageId)

  // The UI ticked the task off on an unchecked write; a refused update looked
  // exactly like a completed one until the page reloaded.
  if (error) {
    console.error("[completeListingTaskService] task update failed:", error.message)
    return { success: false, error: error.message }
  }

  revalidatePath("/dashboard")
  return { success: true }
}


// TOMBSTONE (lane 86F, orphan doctrine §1.1) — the orchestrator's listing /
// transaction event reactions LIVED HERE and are gone: listingTaskContext,
// insertListingTasks, handleListingAppointmentBookedService,
// handleListingAgreementSignedService, handleListingLiveService,
// handlePriceReductionService, handleOfferReceivedService,
// handleContingencyClearedService, handleClosingApproachingService and
// triggerReviewSequenceService. Each built the COOKIE client, and their only
// caller — the orchestrator's EVENT_HANDLERS, dispatched from cron and webhooks
// with no session — therefore read no listing under RLS and reported every
// correct listing as "no agent/brokerage — tasks not created".
// SURVIVOR: lib/listing-lifecycle/lifecycle-event-tasks.ts — the same writes,
// server-only, on the service client with the EVENT row's brokerage_id pinned
// on every read (listingTaskContext / insertListingTasks moved with them; the
// PASS 5 NOT NULL contract — brokerage_id + assigned_to_agent_id on every task —
// is kept there, and review_requests now carries its brokerage_id too).

export async function sendReviewRequestService(requestId: string, platform: string) {
  const supabase = await createClient()

  const { data: request, error: requestError } = await supabase
    .from("review_requests")
    .select("*, contact:contacts(*), transaction:listings(*)")
    .eq("id", requestId)
    .maybeSingle()

  if (requestError) {
    console.error("[sendReviewRequestService] review_requests read failed:", requestError.message)
    return { success: false, error: requestError.message }
  }
  if (!request) return { success: false, error: "Review request not found" }

  // WAVE 143 (lane 143E) — this was the human "Send" button of the Reputation panel, and it (1) sent
  // `https://g.page/r/YOUR_GOOGLE_PLACE_ID/review` (a placeholder) to a real client, (2) marked the request `sent`
  // even when the contact had no phone or the SMS gate refused it, (3) could be double-clicked into two asks, and
  // (4) was SMS-only. It now rides the same rules as the autonomous ask (lib/reputation/review-ask-policy.ts): a REAL
  // platform link or a refusal, the channel the contact can actually receive, the copy screen, the action ledger's
  // at-most-once cycle, and `sent` only when the gate dispatched.
  const policy = await import("@/lib/reputation/review-ask-policy")
  const askable = platform === "realtor" ? "realtor_com" : platform
  if (!(policy.ASKABLE_REVIEW_PLATFORMS as readonly string[]).includes(askable)) {
    return { success: false, error: `${platform} is not a platform review requests can point at` }
  }
  if (request.status === "sent" || request.status === "completed" || request.sent_at) {
    return { success: false, error: "This review request was already sent — a client is asked once per closing." }
  }
  const link = policy.validateReviewLink(askable as import("@/lib/reputation/review-ask-policy").AskableReviewPlatform, request.review_url)
  if (!link.ok) {
    return { success: false, error: `This request has no real ${askable} review link (${link.reason}). Add the link on the Referrals page (Where review requests point), then draft the request again.` }
  }
  const channel = policy.chooseReviewChannel(request.contact ?? {})
  if (!channel) return { success: false, error: "This client has no email or text-consented phone on file that can receive a review request." }

  const ask = policy.composeManualReviewAsk({ firstName: request.contact?.first_name, address: request.transaction?.address, url: link.url })
  const violations = policy.screenReviewAskCopy(ask)
  if (violations.length > 0) return { success: false, error: `The message was held back (${violations.map((v) => v.code).join(", ")}).` }

  const brokerageId = (request.brokerage_id ?? (request.contact as any)?.brokerage_id ?? "") as string
  if (!brokerageId) return { success: false, error: "This review request has no brokerage — it cannot be sent untenanted." }
  const ledger = {
    reasonCode: "HUMAN_REQUESTED" as const,
    cycle: `review_ask:manual:${requestId}`,
    subject: { type: "contact" as const, id: request.contact_id as string },
    detail: { review_request_id: requestId, platform: askable },
    policyKey: "reputation_profiles",
  }
  // Route through the gate (consent/opt-out/DNC/quiet-hours/de-confliction) — no raw send.
  const dispatch = await import("@/lib/providers/dispatch")
  const sent = channel === "email"
    ? await dispatch.dispatchEmail({ brokerageId, to: request.contact.email, subject: ask.subject, html: ask.body, text: ask.body, contactId: request.contact_id, agentId: request.agent_id ?? undefined, channelPurpose: "update", systemSource: "review_request", humanApproved: true, ledger })
    : await dispatch.dispatchSms({ brokerageId, to: request.contact.phone, message: ask.body, contactId: request.contact_id, agentId: request.agent_id ?? undefined, systemSource: "review_request", humanApproved: true, ledger })
  if (!sent.success) {
    console.error("[listing-lifecycle] review request send refused:", sent.error)
    return { success: false, error: sent.error ?? "The send gate refused this review request." }
  }

  const { data: marked, error: markSentError } = await supabase
    .from("review_requests")
    .update({ sent_at: new Date().toISOString(), status: "sent", platform: askable })
    .eq("id", requestId)
    .select("id")

  // The message is out; if this write is refused or matches nothing the row would read unsent — the ledger cycle above
  // prevents a second send, and the failure is said, not swallowed.
  if (markSentError || !marked || marked.length !== 1) {
    const why = markSentError?.message ?? `the update matched ${marked?.length ?? 0} rows`
    console.error("[sendReviewRequestService] could not mark the request sent:", why)
    return { success: false, error: `Sent, but the request could not be marked sent (${why}).` }
  }

  return { success: true }
}
