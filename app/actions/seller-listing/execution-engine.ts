"use server"

/**
 * System 5.2: Seller Listing Lifecycle - Execution Engine
 * 
 * Executes the seller listing lifecycle from appointment through active listing.
 * Enforces sequencing, readiness gates, authority rules.
 * 
 * Domains:
 * 1. Seller Decision & Commitment
 * 2. Listing Readiness (Sequenced: Legal → Property → Media)
 * 3. Market Exposure
 * 4. Termination/Handoff
 * 
 * Constraints:
 * - NO schema changes
 * - NO state storage
 * - Events to activities table ONLY
 * - STOPS at UNDER_CONTRACT
 */
// Agent task (correct location, no changes) — activity_type: seller.appointment.scheduled, seller.cma.started, seller.presentation.*, seller.decision.*, and all seller lifecycle events

import { bestEffort } from "@/lib/db/best-effort"
import { createClient } from "@/lib/supabase/server"
import { requireAuth } from "@/lib/kernel/api-auth"
import { auditListingDocuments } from "@/lib/compliance/required-documents"
// THE LISTING-ACTIVATION COMPLIANCE GATE (owner's ruling, 2026-09-04: "same
// compliance gate when a listing becomes an active listing"). See activateMLS.
import { assertListingActivationAllowed } from "@/lib/listings/listing-activation-gate"
import { scanListingPacketCompleteness } from "@/lib/workflow/intelligence/scan-offer-packet"
import { notifyComplianceFlag } from "@/lib/notifications/notify-helpers"
import { LISTING_AGREEMENT_EXECUTED_STATUS } from "@/lib/transactions/coordination-status"
import { resolveAgentId } from "@/lib/kernel/agent-identity"
import { isValidUUID } from "@/lib/validations"
import { resolveProvider } from "@/lib/kernel/providers"
import { transitionLifecycle } from "@/lib/kernel/lifecycle"
import { processKernelEvent } from "@/lib/kernel/notification-engine"
import { KernelEvent } from "@/lib/kernel/events"
import { emitKernelEvent } from "@/lib/kernel/emit"
import { getStageDefinition, type ListingStage } from "@/lib/listing-lifecycle/lifecycle-definitions"
import {
  ledgerMechanismForReason,
  recipientTypeForReason,
  commissionAdjustmentReasonLabel,
  isCommissionAdjustmentReason,
} from "@/lib/commission/adjustment-vocabulary"
import { resolveTotalCommissionRate } from "@/lib/commission/agreement-total-rate"
import type { ActorRole } from "@/lib/kernel/types"

// The kernel event's actor role, from the SESSION seat's user type (never a role the request names). A kernel role is itself;
// the two broker tiers are "broker"; any other seat is left unset rather than recorded as a role it is not (the compliance
// adapter's normalizer defaults to "agent", which would put the wrong actor on the audit record). Module-private: in a
// "use server" file only exports are endpoints.
const KERNEL_ACTOR_ROLES: readonly ActorRole[] = ["superadmin", "broker", "admin", "team_lead", "agent", "isa", "tc", "compliance_officer", "vendor", "lender", "title_agent", "contact", "system"]
function actorRoleOfSeat(userType: string | null | undefined): ActorRole | undefined {
  const t = String(userType ?? "")
  if ((KERNEL_ACTOR_ROLES as readonly string[]).includes(t)) return t as ActorRole
  if (t === "broker_owner" || t === "broker_admin") return "broker"
  return undefined
}

// ============================================================================
// DOMAIN 1: Seller Decision & Commitment
// ============================================================================

/**
 * Schedule listing appointment and trigger CMA + presentation workflow
 * Minimum drip duration: 5 days before appointment
 */

/**
 * Write a lifecycle activity and SAY SO WHEN IT DOES NOT LAND.
 *
 * This file logs the entire seller listing lifecycle — appointment set, agreement
 * signed, photography booked, live on market — as `activities` rows, and all
 * eighteen writes were `await logLifecycleActivity(supabase, {…})` with the
 * result dropped. supabase-js RESOLVES a rejected insert rather than throwing, so
 * a failed write was indistinguishable from a successful one and the surrounding
 * action returned success either way.
 *
 * That matters more here than almost anywhere: these rows ARE the listing's
 * history. The kernel's conversation memory reads them into the AI's picture of
 * the relationship, and a broker would hand them to a regulator as the record of
 * what happened and when. One helper rather than eighteen repeated checks, so
 * the next writer cannot forget.
 */
async function logLifecycleActivity(
  supabase: any,
  row: Record<string, unknown>,
): Promise<void> {
  const { error } = await supabase.from("activities").insert(row)
  if (error) {
    console.error(
      `[seller-lifecycle] activity "${String(row.activity_type)}" NOT recorded:`,
      error.message,
    )
  }
}

/**
 * THE TENANT GATE. Every export in this file is a `"use server"` action, and every
 * one of them took `userId` and `brokerageId` AS PARAMETERS with no authentication
 * anywhere in the file — 23 actions, zero requireAuth calls. A server action is a
 * POST endpoint: whoever called one chose which brokerage's ledger to write into,
 * whose user id to attribute the act to, and which listing to drive through a
 * kernel stage transition. Nothing checked that the caller belonged to that
 * brokerage or that the listing did either.
 *
 * These rows ARE the listing's history — the kernel reads them into the AI's
 * picture of the relationship and a broker would hand them to a regulator. A
 * forged one is worse than a missing one.
 *
 * Identity now comes from the SESSION and the listing must belong to it. The
 * params are still accepted so existing callers (the voice command map, the
 * lifecycle cards) keep compiling, but the values USED are the resolved ones —
 * a caller cannot widen its own scope by passing a different id.
 */
// UN-EXPORTED (§1.1, 2026-08-31, lane M4): both halves of the gate result are
// named only by the private authorizeListingAction below.
interface ListingActionScope {
  ok: true
  userId: string
  brokerageId: string
  /** WAVE 159 (lane 159A0b): the SESSION seat (users.user_type) and the listing's agent (agents.id) — what authority is judged on. */
  userType: string
  listingAgentId: string | null
}
interface ListingActionDenied {
  ok: false
  error: string
}

async function authorizeListingAction(
  supabase: Awaited<ReturnType<typeof createClient>>,
  listingId: string,
  opts?: { complianceMarketingApproval?: true },
): Promise<ListingActionScope | ListingActionDenied> {
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { ok: false, error: "unauthenticated" }
  if (!isValidUUID(listingId)) return { ok: false, error: "invalid_listing_id" }

  // The listing must be inside the caller's brokerage. Reading through the
  // request-scoped client means RLS applies too — a listing the caller cannot
  // see resolves to no row and is refused rather than silently acted upon.
  const { data: listing, error: listingErr } = await supabase
    .from("listings")
    .select("id, brokerage_id, agent_id")
    .eq("id", listingId)
    .maybeSingle()
  if (listingErr) return { ok: false, error: "listing_unreadable" }
  if (!listing) return { ok: false, error: "listing_not_found" }
  if (listing.brokerage_id !== auth.brokerageId) return { ok: false, error: "listing_not_in_your_brokerage" }

  const userType = String(auth.userType ?? "")
  const listingAgentId = (listing as { agent_id?: string | null }).agent_id ?? null
  // WAVE 159 (lane 159F2 — R2A-05): the tenant is not the reach. 19 of the 23 doors below stopped at the tenant check, so any seat
  // of the tenant (an agent on a colleague's listing, an office broker on another office's, a vendor or contact seat) cancelled,
  // expired, marked under contract or recorded signed another agent's listing. The ONE listing reach now decides — the same rule
  // app/actions/listings.ts requireListingReach asks: the listing's agent, their team lead, an office broker of its office, the
  // tenant owner, or a coordinator on a deal ASSIGNED to them (lib/auth/agent-work-oversight.ts assertWorksAgentRecord). These are
  // DEAL acts (act "deal"): the compliance officer's tenant-wide basis does not move a listing, except the two marketing approvals
  // that route the officer through the one recorded compliance write (complianceMarketingApproval — it places the officer in their
  // grant there). Asked on the service client after the session, before any write. A refused read refuses (fail closed).
  if (opts?.complianceMarketingApproval && (await isComplianceSeat(userType))) {
    return { ok: true, userId: auth.userId, brokerageId: auth.brokerageId, userType, listingAgentId }
  }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { assertWorksAgentRecord } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertWorksAgentRecord(createServiceClient(), { userId: auth.userId, brokerageId: auth.brokerageId, userType }, { kind: "listing", id: listingId, agentId: listingAgentId }, "listing", { act: "deal" })
  if (!reach.ok) return { ok: false, error: reach.error }

  return { ok: true, userId: auth.userId, brokerageId: auth.brokerageId, userType, listingAgentId }
}

/**
 * WAVE 159 (lane 159A0b, §7.1 item 9 — the role-from-parameters doors). approveMedia, activateComingSoon and
 * approveOpenHouseMarketing checked `params.role` ("agent" | "team_lead") and activateMLS checked `params.role !== "admin"` —
 * a REQUEST value. These are public endpoints ("use server"), so any seat of the tenant (a vendor, a contact) passed
 * role: "admin" and took a listing publicly live on MLS, or advanced any colleague's listing; the role was then written to the
 * lifecycle ledger as the actor's role. Authority is now judged on the SESSION seat and the listing's own agent:
 *   · "listing" — the ONE reach rule (lib/auth/agent-work-oversight.ts assertOverseesAgentWork({ agentId })): the listing's
 *     agent, their team lead, an office broker of the listing's office, the tenant owner. The compliance officer does not
 *     take a listing live (activateComingSoon, activateMLS refuse them here); WAVE 159 RESUME (owner ruling OC-4 — REVERSES
 *     this lane's earlier "reviews, never writes" default) they APPROVE a listing's marketing — its media and its open-house
 *     marketing — through complianceMarketingApproval below, never through this rule.
 *   · "mls_admin" — activateMLS's "admin only": a brokerage admin seat (the tenant-admin roster minus team_lead and
 *     compliance_officer, by NAMED SUBTRACTION — CLAUDE.md §4) who also reaches the listing's office.
 * The `role` parameter is accepted for the existing callers and IGNORED. A read that fails refuses (fail closed).
 */
async function listingAuthority(scope: ListingActionScope, need: "listing" | "mls_admin"): Promise<{ ok: true } | { ok: false; error: string }> {
  const seat = scope.userType
  if (await isComplianceSeat(seat)) return { ok: false, error: "A compliance officer approves a listing's marketing (its media and open-house marketing) but does not take a listing live — the listing's agent, their team lead or the office's broker does." }
  if (need === "mls_admin") {
    const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
    const officeAdmins = new Set([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead" && t !== "compliance_officer"))
    if (!officeAdmins.has(seat)) return { ok: false, error: "Only admin can activate MLS" }
  }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const r = await assertOverseesAgentWork(createServiceClient(), { userId: scope.userId, brokerageId: scope.brokerageId, userType: seat }, { agentId: scope.listingAgentId }, "listing")
  return r.ok ? { ok: true } : { ok: false, error: r.error }
}

/** The compliance officer's seat, by the canonical role map (compliance_manager is the same seat) — the test
 *  lib/auth/agent-work-oversight.ts authorizeComplianceWrite applies. */
async function isComplianceSeat(userType: string | null | undefined): Promise<boolean> {
  const { toCanonicalRole } = await import("@/lib/security/types")
  return toCanonicalRole(String(userType ?? "")) === "compliance_officer"
}

/**
 * WAVE 159 RESUME (lane 159A0b — owner ruling OC-4: "Compliance officers may inspect, correct, approve and send campaigns …
 * within their granted tenant/office/deal scope, through recorded role-based writes with version checks, immutable audit").
 * A compliance officer's approval of a listing's MARKETING runs through THE one compliance write
 * (lib/auth/agent-work-oversight.ts withComplianceWrite, lane 159A0): authorized on THIS listing's agent against the officer's
 * CURRENT grant scope (a listing with no agent is a tenant-level act), audited before the write and at most once (the ledger
 * key carries the version), then a compare-and-set on the listing row. The VERSION is the listing's lifecycle stage the
 * approval applies to (the stage the door's transition starts from): the compare-and-set counts the listing still at that
 * stage — 0 rows is a conflict, never a success — and only then does the canonical transition run. Not exported (a "use
 * server" file's exports are public endpoints).
 */
async function complianceMarketingApproval(
  scope: ListingActionScope,
  listingId: string,
  stageApproved: ListingStage,
  what: string,
  transition: () => Promise<{ success: boolean; error?: string }>,
): Promise<{ success: true } | { success: false; error: string }> {
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { data: row, error } = await svc.from("listings").select("lifecycle_stage").eq("id", listingId).eq("brokerage_id", scope.brokerageId).maybeSingle()
  if (error) return { success: false, error: "The listing could not be read — the approval is held until it can." }
  if (!row) return { success: false, error: "listing_not_found" }
  const { withComplianceWrite } = await import("@/lib/auth/agent-work-oversight")
  const r = await withComplianceWrite<null>(
    svc,
    { userId: scope.userId, brokerageId: scope.brokerageId, userType: scope.userType },
    {
      act: "approve_campaign",
      target: scope.listingAgentId ? { kind: "agent_work", owner: { agentId: scope.listingAgentId } } : { kind: "tenant" },
      record: { table: "listings", id: listingId },
      expectedVersion: stageApproved,
      currentVersion: (row as { lifecycle_stage?: string | null }).lifecycle_stage ?? null,
      reason: `${what} approved by the compliance officer`,
    },
    async (g) => {
      const cas = await svc.from("listings").update({ updated_at: new Date().toISOString() })
        .eq("id", listingId).eq("brokerage_id", scope.brokerageId).eq("lifecycle_stage", g.expectedVersion).select("id")
      if (cas.error) return { error: cas.error.message }
      const rows = ((cas.data ?? []) as unknown[]).length
      if (rows !== 1) return { rows, result: null }
      const t = await transition()
      return t.success ? { rows: 1, result: null } : { error: t.error ?? "Stage transition failed" }
    },
  )
  return r.ok ? { success: true } : { success: false, error: r.error }
}

/**
 * THE STAGE PRECONDITION — read the listing's CURRENT stage, not a pile of events.
 *
 * Four stage-advancing actions each hand-rolled their own gate, and all four were
 * broken in the same two ways:
 *
 *   1. THEY MATCHED AN EVENT TYPE NOTHING WRITES. Each queried lifecycle_events
 *      for `event_type = KernelEvent.LISTING_STAGE_CHANGED` — the bare
 *      'listing_stage_changed'. But transitionLifecycle, the ONLY writer of these
 *      rows, stores `lifecycle.${eventType}` (lib/kernel/lifecycle.ts:218). The
 *      prefixed value never equals the bare one, so every one of these gates
 *      matched ZERO rows for every listing, and markMLSReady /
 *      approveOpenHouseMarketing / prepareComingSoonAssets / submitToMLSAdmin
 *      could NEVER SUCCEED. Not "rarely" — never.
 *
 *   2. THEY ASKED THE WRONG QUESTION. "Has an event of this type ever been
 *      recorded" is not "is the listing in the required state". markMLSReady
 *      counted rows of EITHER type and accepted `length >= 2`, so once the prefix
 *      was corrected two ordinary stage changes would have satisfied a gate whose
 *      stated meaning is "media approved AND coming soon activated". Fixing only
 *      the prefix would have turned a gate that blocks everything into a gate
 *      that blocks nothing.
 *
 * And nothing downstream catches it: transitionLifecycle writes the state column
 * UNCONDITIONALLY and records `fromState` in metadata as a claim it never
 * verifies. These pre-gates are the only enforcement of stage order that exists,
 * and listing_stage_machine transitions also sync `listings.status`, so a listing
 * that skipped ahead goes publicly live out of order.
 *
 * So the precondition is read from the entity's own stage column and compared
 * against `allowedFrom` in LISTING_LIFECYCLE_STAGES — the authoritative table
 * that already declares which stage each target may be entered from. Deriving the
 * gate from the definition means the two cannot drift; adding a stage updates
 * both at once.
 */
async function requireCurrentListingStage(
  supabase: Awaited<ReturnType<typeof createClient>>,
  listingId: string,
  allowed: readonly ListingStage[],
  requirementLabel: string,
): Promise<{ ok: true; from: ListingStage } | { ok: false; error: string }> {
  const { data: listing, error } = await supabase
    .from("listings")
    .select("lifecycle_stage")
    .eq("id", listingId)
    .maybeSingle()

  // A gate that could not READ is not a gate that passed. supabase-js resolves a
  // failed query, so without this the refusal would be indistinguishable from a
  // listing sitting in the wrong stage — and the message would send the agent
  // hunting for a stage problem that does not exist.
  if (error) return { ok: false, error: `stage_check_failed:${error.message}` }
  if (!listing) return { ok: false, error: "listing_not_found" }

  const current = (listing.lifecycle_stage as ListingStage | null) ?? null
  if (!current) return { ok: false, error: `listing_has_no_stage; ${requirementLabel} requires ${allowed.join(" or ")}` }
  if (!allowed.includes(current)) {
    return { ok: false, error: `listing is ${current}; ${requirementLabel} requires ${allowed.join(" or ")}` }
  }
  return { ok: true, from: current }
}

/**
 * For an action that ADVANCES the stage: the listing must be in one of the stages
 * the target declares it may be entered from.
 */
async function requireListingStage(
  supabase: Awaited<ReturnType<typeof createClient>>,
  listingId: string,
  target: ListingStage,
): Promise<{ ok: true; from: ListingStage } | { ok: false; error: string }> {
  const def = getStageDefinition(target)
  if (!def) return { ok: false, error: `unknown_stage:${target}` }
  return requireCurrentListingStage(supabase, listingId, def.allowedFrom, target)
}

export async function scheduleListingAppointment(params: {
  listingId: string
  appointmentDate: string // ISO date
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
}) {
  const supabase = await createClient()
  const { listingId, appointmentDate } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  if (!isValidUUID(listingId)) {
    return { success: false, error: "Invalid listing ID" }
  }

  // THE ONE LEAD-TIME POLICY (wave 157, lane 157M.1). This door carried its OWN minimum — five 24-hour days — beside the
  // seven-day rule every other listing-appointment door states (the §6 defect: one idea, three minima). It now asks
  // lib/home-value/listing-appointment.ts decideListingAppointmentBooking in the listing's market zone. No short-notice
  // exception here: that needs the agent's explicit acknowledgment, taken only at the agent calendar door.
  const { data: lstZone, error: lstZoneErr } = await supabase
    .from("listings").select("state").eq("id", listingId).eq("brokerage_id", brokerageId).maybeSingle()
  if (lstZoneErr) return { success: false, error: "Could not read the listing to schedule this appointment." }
  const leadPolicy = await import("@/lib/home-value/listing-appointment")
  const zone = leadPolicy.resolveListingAppointmentTimeZone({ propertyState: (lstZone as { state?: string | null } | null)?.state ?? null })
  const lead = leadPolicy.decideListingAppointmentBooking({ startAt: appointmentDate, timeZone: zone.zone, zoneSource: zone.source })
  if (!lead.ok) {
    return { success: false, error: lead.message }
  }

  // Stage transition: LEAD → APPOINTMENT_SET
  const transitionResult = await transitionLifecycle({
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   "LEAD",
    toState:     "APPOINTMENT_SET",
    eventType:   KernelEvent.LISTING_STAGE_CHANGED,
    actorUserId: userId,
    brokerageId,
    metadata: { appointment_date: appointmentDate },
  })

  if (!transitionResult.success) {
    return { success: false, error: transitionResult.error ?? "Stage transition failed" }
  }

  await processKernelEvent({
    event:      KernelEvent.LISTING_STAGE_CHANGED,
    brokerageId: brokerageId,
    entityType: "listing_stage_machine",
    entityId:   listingId,
  }).catch(() => {})

  // Human-readable CRM activity (agent task log — activities is correct here)
  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.appointment.scheduled",
    title:         "Listing appointment scheduled",
    description:   `Appointment scheduled for ${appointmentDate}`,
    notes:         JSON.stringify({ appointment_date: appointmentDate }),
    status:        "completed",
    entity_type:   "contact",
  })

  // ── THE SEVENTH DOOR REACHES THE ONE TRIGGER (wave 158, lane 158E follow-up 2) ──────────────────────────────────────────
  // This door is the voice assistant's `schedule_appointment` command (app/actions/voice-assistant/helpers/command-executors.ts).
  // It used to write NO calendar row and then emit four audit-only sub-events — seller.cma.started, seller.presentation.created,
  // seller.presentation.video_generated, seller.presentation.drip_prepared — claiming a CMA, a deck, a video and a drip that
  // nothing had started (the prep chain never ran, no seller intake opened). TOMBSTONE (CLAUDE.md §1 case 3): those claims are
  // retired; the work they named lives in the ONE trigger, lib/workflow-orchestrator/chains/listing-appt-prep.ts
  // fireListingAppointmentSetForBooking, which every other booking door already calls. The door now writes the booking the
  // way the agent calendar does (one canonical listing_appointment row, the agent named, the lead-time stamp), keeps the
  // listing in step (recordListingAppointmentOnListing), and hands the row to the trigger — which opens the seller's intake
  // and records the one listing.appointment_set event. Origin "voice_command" (sellerIntakeDoorForOrigin → the ai_isa door).
  const { CalendarEventType } = await import("@/lib/kernel/calendar-types")
  const startIso = new Date(appointmentDate).toISOString()
  const { data: booking, error: bookingErr } = await supabase
    .from("calendar_events")
    .insert({
      entity_type:   "listing",
      entity_id:     listingId,
      event_type:    CalendarEventType.LISTING_APPOINTMENT,
      start_at:      startIso,
      end_at:        new Date(new Date(startIso).getTime() + 60 * 60 * 1000).toISOString(),
      brokerage_id:  brokerageId,
      agent_user_id: userId,
      ...(zone.source === "fallback" ? {} : { timezone_name: zone.zone }),
      metadata: {
        title:            "Listing appointment",
        listing_id:       listingId,
        booked_via:       "voice_command",
        lead_time_policy: leadPolicy.listingAppointmentPolicyStamp(lead, new Date(), "voice_command"),
      },
    })
    .select("id")
    .maybeSingle()
  if (bookingErr || !booking?.id) {
    return { success: false, error: `The listing moved to appointment set, but the appointment was not booked: ${bookingErr?.message ?? "no row returned"}` }
  }
  const { recordListingAppointmentOnListing } = await import("@/lib/application/listing-lifecycle")
  const onListing = await recordListingAppointmentOnListing(supabase, { listingId, brokerageId, appointmentAt: startIso, calendarEventId: booking.id })
  if (!onListing.ok) console.error(`[scheduleListingAppointment] ${onListing.error}`)

  // Gate first (authorizeListingAction above), then the service client — the trigger pins every read to the booking row's
  // tenant and refuses a row outside the SESSION's (expectedBrokerageId).
  let prep: { status: string; reason?: string } | null = null
  try {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { fireListingAppointmentSetForBooking } = await import("@/lib/workflow-orchestrator/chains/listing-appt-prep")
    prep = await fireListingAppointmentSetForBooking(createServiceClient(), {
      calendarEventId:     booking.id,
      expectedBrokerageId: brokerageId,
      listingId,
      origin:              "voice_command",
    }) as { status: string; reason?: string }
    if (prep.status === "error") console.error(`[scheduleListingAppointment] listing prep did not start: ${prep.reason}`)
  } catch (err) {
    // The booking stands; the listing-presentation-prep cron is the safety net for a prep that could not start.
    console.error("[scheduleListingAppointment] listing prep start threw:", err)
  }

  return { success: true, appointmentId: booking.id, prep: prep ? { status: prep.status, ...(prep.reason ? { reason: prep.reason } : {}) } : null, ...(onListing.ok ? {} : { listingWarning: onListing.error }) }

}

/**
 * Mark drip sequence as completed (final segment sent)
 */
export async function markDripCompleted(params: {
  listingId: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
}) {
  const supabase = await createClient()
  const { listingId } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  // Stage transition: PRESENTATION_DRIP_PREP → SELLER_DECISION
  const transitionResult = await transitionLifecycle({
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   "PRESENTATION_DRIP_PREP",
    toState:     "SELLER_DECISION",
    eventType:   KernelEvent.LISTING_DRIP_COMPLETED,
    actorUserId: userId,
    brokerageId,
    metadata: {},
  })

  if (!transitionResult.success) {
    return { success: false, error: transitionResult.error ?? "Stage transition failed" }
  }

  await processKernelEvent({
    event:      KernelEvent.LISTING_DRIP_COMPLETED,
    brokerageId,
    entityType: "listing_stage_machine",
    entityId:   listingId,
  }).catch(() => {})

  // CRM human task record — drip sequence completion (activities correct)
  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.presentation.drip_completed",
    title:         "Seller drip sequence completed",
    description:   "Presentation drip sequence completed",
    status:        "completed",
    entity_type:   "contact",
  })

  // DECISION_PENDING — sub-event within SELLER_DECISION stage (no stage change).
  // This raw insert used the dotted "seller.decision.ready" string, which is not
  // a KernelEvent value — CLAUDE.md §6 (one vocabulary per function) — so it
  // reached the audit table and NOTHING else: notification_rules' live
  // decision_pending row never fired, though LISTING_DRIP_COMPLETED above already
  // covers the drip-finished fact for a different audience. Real moment: right
  // here, the seller now has a decision to make. Tenant/entity from the scope
  // this function already resolved; void/catch so the emit never fails the
  // stage transition above.
  const { data: listingForDecision } = await supabase
    .from("listings")
    .select("seller_contact_id")
    .eq("id", listingId)
    .maybeSingle()
  void emitKernelEvent({
    event:       KernelEvent.DECISION_PENDING,
    brokerageId,
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    listingId,
    contactId:   (listingForDecision as { seller_contact_id?: string | null } | null)?.seller_contact_id ?? undefined,
    sellerContactId: (listingForDecision as { seller_contact_id?: string | null } | null)?.seller_contact_id ?? undefined,
    actorUserId: userId,
    metadata:    { stage: "SELLER_DECISION" },
  }).catch((err) => console.error("[markDripCompleted] DECISION_PENDING emit failed:", err))

  return { success: true }
}

/**
 * Record seller decision (accept or decline listing)
 */
export async function recordSellerDecision(params: {
  listingId: string
  decision: "accepted" | "declined"
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
  reason?: string
}) {
  const supabase = await createClient()
  const { listingId, decision, reason } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  // Stage transition varies by decision
  const toState      = decision === "accepted" ? "LISTING_AGREEMENT_INITIATED" : "SELLER_DECLINED"
  const kernelEvent  = decision === "accepted" ? KernelEvent.LISTING_STAGE_CHANGED : KernelEvent.SELLER_DECLINED
  const activityType = decision === "accepted" ? "seller.decision.accepted" : "seller.decision.declined"

  const transitionResult = await transitionLifecycle({
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   "SELLER_DECISION",
    toState,
    eventType:   kernelEvent,
    actorUserId: userId,
    brokerageId,
    metadata: { decision, reason: reason ?? null },
  })

  if (!transitionResult.success) {
    return { success: false, error: transitionResult.error ?? "Stage transition failed" }
  }

  await processKernelEvent({
    event:      kernelEvent,
    brokerageId,
    entityType: "listing_stage_machine",
    entityId:   listingId,
  }).catch(() => {})

  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    activity_type: activityType,
    title:         `Seller decision: ${decision}`,
    description:   reason ?? `Seller decision: ${decision}`,
    notes:         JSON.stringify({ listing_id: listingId, decision, reason: reason ?? null }),
    status:        "completed",
    entity_type:   "contact",
  })

  return { success: true, decision }
}

// ============================================================================
// DOMAIN 2: Listing Readiness (SEQUENCED)
// ============================================================================

/**
 * A. Legal / Agreement Track
 * Initiate listing agreement via Dotloop
 */
export async function initiateListingAgreement(params: {
  listingId: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
}) {
  const supabase = await createClient()
  const { listingId } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  // Gate: the seller must have ACCEPTED.
  //
  // This read used to look in lifecycle_events for event_type
  // 'seller.decision.accepted' — a row nothing has ever written there.
  // recordSellerDecision writes that string as an ACTIVITY_TYPE into `activities`
  // (via logLifecycleActivity); the read was moved to lifecycle_events and the
  // write was not, and the comment that used to sit here ("activities has no
  // listing_id") records someone noticing the table was wrong without following
  // the value. So this gate matched nothing and initiateListingAgreement refused
  // every caller.
  //
  // What acceptance actually PRODUCES is the stage: recordSellerDecision
  // transitions SELLER_DECISION → LISTING_AGREEMENT_INITIATED on accept, and
  // → SELLER_DECLINED on decline. Reading the stage answers the question directly
  // and cannot be desynchronised from the writer.
  const stageGate = await requireCurrentListingStage(
    supabase, listingId, ["LISTING_AGREEMENT_INITIATED"], "starting the listing agreement",
  )
  if (!stageGate.ok) return { success: false, error: stageGate.error }

  // Sub-event: agreement paperwork started inside LISTING_AGREEMENT_INITIATED stage — no state change
  const kernelEmit = await import("@/lib/kernel/emit")
  const { error: leError } = kernelEmit.asWriteResult(await kernelEmit.emitKernelEvent({
    brokerageId:  brokerageId,
    entityType:   "listing_stage_machine",
    entityId:     listingId,
    event:    KernelEvent.LISTING_AGREEMENT_INITIATED,
    actorUserId: userId,
    // Wave 102C: ONE emit (row + fan-out). The reactor's LISTING_AGREEMENT_INITIATED reader publishes
    // a compliance signal with no payload, so the row's metadata reaching it changes nothing;
    // agentUserId: null keeps the attribution the bare fan-out had.
    metadata:      { stage: "LISTING_AGREEMENT_INITIATED" },
    agentUserId: null,
  }))

  if (leError) {
    return { success: false, error: leError.message }
  }

  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.listing_agreement.initiated",
    title:         "Listing agreement initiated",
    description:   `Listing agreement process initiated for listing ${listingId}`,
    notes:         JSON.stringify({ listing_id: listingId }),
    status:        "in_progress",
    entity_type:   "contact",
  })

  return { success: true }
}

/**
 * Mark listing agreement as signed — provider-routed.
 *
 * Steps (per spec):
 * 1. Resolve the esign provider via the provider_overrides cascade. (The spec
 *    said "esign + transaction"; the transaction half was resolved and never
 *    read, so it was deleted 2026-08-22 — see the note at the call site.)
 * 2. (RETIRED 2026-08-22) "Load integration_credentials for resolved
 *    provider_key" — nothing consumed it and this function makes no provider
 *    call. See the tombstone at the former call site; credentials resolve
 *    through lib/connections/resolve-scoped.ts.
 * 3. If manual_upload: store documentUrl to listing_agreements.
 *    If provider_pull: store providerRef to listing_agreements.
 * 4. INSERT listing_agreements (commission terms + document refs).
 * 5. If has commission adjustment: INSERT commission_adjustments.
 * 6. Record the PLANNED MLS live date (never invent one) + calculate open house dates from it.
 * 7. Call transitionLifecycle() → lifecycle_events + processKernelEvent().
 */
export async function markAgreementSigned(params: {
  listingId: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
  uploadMode: "manual_upload" | "provider_pull"
  documentUrl?: string
  providerRef?: string
  /**
   * `listing_agreements.document_name` — what the executed agreement document is
   * called. Read (with effective_date) on the listing lifecycle page; had no
   * writer until orphan tranche X4 (2026-09-01) added intake for both. Optional:
   * blank writes NULL ("not recorded"), never a name derived or invented here.
   */
  documentName?: string
  /**
   * `listing_agreements.effective_date` — the effective date stated ON the
   * agreement (yyyy-mm-dd). NOT defaulted to today: the signature timestamps
   * below already record when it was executed, and a listing agreement's stated
   * effective date is part of the form, so an uncaptured one is NULL — the same
   * "absent means not recorded" doctrine as seller_transaction_fee.
   */
  effectiveDate?: string
  /**
   * The PLANNED MLS live date (yyyy-mm-dd) — the day the agent and seller plan to go live on the MLS (wave 143, lane
   * 143A). Typed by a person, recorded through lib/listings/mls-live-date.ts as a plan (never verified). Until wave 143
   * this function wrote TODAY's date into `listings.go_live_date` instead — a placeholder that made every listing in prep
   * read as already on the market and let the compliance loop take its MLS-date hop on a date nobody chose. Now: the date
   * given here, else the one already on the listing (intake / timeline), else NONE — the agreement is still approved and
   * executed, the open-house dates wait, and the loop reports `passed_awaiting_date` until a person sets one.
   *
   * @deprecated wave 145 (lane 145B) — the date typed at THIS intake is the date the executed agreement states, so it
   * is read as `sellerRequestedMlsLiveDate` (which wins when both are given). Kept so the existing intake card keeps
   * working until it sends the new key.
   */
  plannedMlsLiveDate?: string
  /**
   * THE SELLER-AGREED MLS LIVE DATE (yyyy-mm-dd) as stated ON the executed listing agreement (wave 145, lane 145B — owner
   * ruling 2: "The listing agreement would have the date the seller wants to go live on the MLS"). Recorded on the
   * agreement (listing_agreements.seller_requested_mls_live_date, write-once — m856), then the listing's planned date
   * FOLLOWS it (lib/listings/mls-live-date.ts followSellerAgreedMlsLiveDate). It is never overwritten afterwards: a
   * change is an executed amendment (app/actions/seller-listing/listing-agreement-amendment.ts). Blank = the agreement
   * states none (NULL, "not recorded"); the existing plan on the listing, if any, is kept.
   */
  sellerRequestedMlsLiveDate?: string
  /**
   * The seller's signed instruction on the STREET ADDRESS in public Coming Soon advertising (owner ruling 1), as the
   * executed agreement states it: true = authorized, false = withheld, undefined = not recorded (→ withheld). Write-once
   * on the agreement (m856); a change is an executed amendment. It is ONE of two conditions — the brokerage's attested
   * MLS rule must permit it too (lib/compliance/coming-soon-policy.ts comingSoonStreetAddressDecision).
   */
  comingSoonStreetAddressAuthorized?: boolean
  commissionTerms?: {
    listingRate?: number
    buyerRate?: number
    /**
     * `listing_agreements.total_commission_rate` — the TOTAL commission percent
     * as it appears on the executed agreement. Owner ruling (2026-08-27):
     * "listing agreement total commission rate is part of the agreement which is
     * a state form and/or seller agreement" — so it is captured at intake, not
     * inferred later. Rules (one vocabulary with the seven readers, see
     * lib/commission/agreement-total-rate.ts): PERCENT values (3 = 3%);
     * total-only agreements are legal (total set, splits blank); when both
     * splits are entered the total must equal their sum and is DERIVED as that
     * sum when left blank; blank everywhere writes NULL, never 0.
     */
    totalRate?: number
    isFlatFee?: boolean
    flatAmount?: number
    /**
     * `listing_agreements.seller_transaction_fee` — the FLAT brokerage
     * transaction fee charged to the SELLER at closing, in dollars, as agreed on
     * this agreement.
     *
     * WHY IT IS HERE (wave 14). m286 built the column and wrote its doctrine, and
     * no writer ever followed. SIX readers price the seller's net against it:
     *   lib/kernel/offer-net-sheet.ts:162          the offer net sheet
     *   lib/workflow/intelligence/multi-offer-matrix.ts:97  the multi-offer matrix
     *   app/actions/cma-presentation/net-sheet-calculator.ts:151
     *   app/actions/seller-cma.ts:215 / :300       the CMA + net-sheet pages
     *   app/actions/portal-seller.ts:573           THE SELLER'S OWN PORTAL
     *   app/dashboard/listings/[id]/offers/page.tsx:150
     * Every one of them read NULL and coerced it to 0, so every net-sheet figure
     * shown to a seller — including in their own portal — OVERSTATED their
     * proceeds by the brokerage's flat fee.
     *
     * NOT agents.transaction_fee / agent_commission_profiles.transaction_fee.
     * Those are AGENT-side (what the agent pays the brokerage out of their own
     * split) and must never reduce the seller's proceeds — m286 says so
     * explicitly, and the temptation to default this from one of them is exactly
     * the mistake that comment exists to prevent. Absent means NONE AGREED, which
     * is written as NULL, not as 0: 0 asserts a fee of zero was negotiated.
     *
     * Flat dollars only. A percentage charge is commission and belongs in the
     * rate fields above.
     */
    sellerTransactionFee?: number
    adjustmentType?: string
    adjustmentValue?: number
    adjustmentValueType?: "percent" | "flat"
    adjustmentNotes?: string
  }
}) {
  const supabase = await createClient()
  const { listingId, uploadMode, documentUrl, providerRef, commissionTerms } = params

  // Validate the OPTIONAL agreement metadata before any work: a malformed date
  // would be refused by Postgres and supabase-js reports that by resolving, so
  // the whole insert would fail late looking like a compliance problem.
  const documentName = params.documentName?.trim() || null
  let effectiveDate: string | null = null
  if (params.effectiveDate != null && params.effectiveDate.trim() !== "") {
    const raw = params.effectiveDate.trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(new Date(raw).getTime())) {
      return { success: false, error: "Effective date must be a valid yyyy-mm-dd date (or left blank if the agreement states none)." }
    }
    effectiveDate = raw
  }
  // The seller-agreed MLS live date (wave 145, lane 145B), validated before any work like effectiveDate: the new key
  // wins, the legacy `plannedMlsLiveDate` key is the same agreement field under its old name.
  const agreedDateRaw = (params.sellerRequestedMlsLiveDate ?? params.plannedMlsLiveDate ?? "").trim()
  const { ymdOf: ymdOfAgreed } = await import("@/lib/listings/compute-dom")
  const agreedMlsLiveDate = agreedDateRaw ? ymdOfAgreed(agreedDateRaw) : null
  if (agreedDateRaw && agreedMlsLiveDate !== agreedDateRaw) {
    return { success: false, error: "The MLS live date the seller requested must be a valid yyyy-mm-dd date (or left blank if the agreement states none)." }
  }
  if (params.comingSoonStreetAddressAuthorized !== undefined && typeof params.comingSoonStreetAddressAuthorized !== "boolean") {
    return { success: false, error: "The seller's Coming Soon street-address instruction is yes or no (or left blank if the agreement states none)." }
  }

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  if (!isValidUUID(listingId)) {
    return { success: false, error: "Invalid listing ID" }
  }

  // ── 1. Resolve providers via kernel cascade ───────────────────────────────
  const actorContext = { userId, brokerageId }

  // ONE resolve, not two. The `transaction` provider was resolved here beside
  // `esign` and then never read — `transactionResolved` appeared on this line and
  // nowhere else in the function. It was not free: `resolveProvider` walks the
  // provider_overrides cascade, so every agreement-signing paid for a second
  // cascade whose answer was discarded. Deleted rather than kept "for symmetry":
  // an unread resolve is an orphan read, and this function makes no transaction-
  // provider call at all (steps 3-7 below touch listing_agreements,
  // commission_adjustments, listings and lifecycle_events only).
  const esignResolved = await resolveProvider({ providerType: "esign", actorContext })

  const activeProviderKey = esignResolved.providerKey

  // ─── TOMBSTONE — step 2, "Load integration_credentials for the resolved
  //     provider_key" (2026-08-22) ──────────────────────────────────────────
  //
  // SURVIVOR — credential resolution for this and every other provider lane:
  //   lib/connections/resolve-scoped.ts  resolveScopedConnectionResult /
  //                                      resolveScopedConnection
  //   which walks agent → team → brokerage → platform and reaches
  //   `integration_credentials` through its last tier,
  //   lib/integrations/connection-manager.ts:resolveConnectionResult.
  //
  // DELETED AS AN ORPHAN READ WITH NO READER. It selected six columns —
  // including `api_key` and `api_secret` — into a `creds` binding that NOTHING
  // in this function ever touched. `markAgreementSigned` does not CALL an e-sign
  // provider: `manual_upload` stores a `documentUrl` the agent already uploaded,
  // `provider_pull` stores a `providerRef` the caller already holds, and the row
  // is written straight to `listing_agreements` with esign_status EXECUTED. So
  // this was a needless secret read on every execution — the worst kind of dead
  // code, because it costs confidentiality rather than cycles.
  //
  // IT ALSO SWALLOWED ITS OWN REFUSAL. It destructured `{ data }` only, so a
  // refused read (supabase-js RESOLVES refusals — CLAUDE.md §3) was byte-for-byte
  // "no credential configured". Rebuilding it correctly was rejected as the fix:
  // that would be a SECOND reader of the credential store with its own
  // brokerage-only lookup, which is exactly the shape the survivor exists to
  // replace — resolve-scoped reports connected | not_connected | unreadable and
  // STOPS on an unreadable tier instead of descending onto another owner's
  // credential (see the ruling at lib/kernel/manager-registry.ts:1010, and the
  // same deletion already made at app/actions/dispatch-showing.ts:219).
  //
  // IF a real e-sign dispatch is ever wired into this function, resolve it
  // through the survivor above — never with a fresh `.from("integration_credentials")`.
  //
  // `resolveProvider` above is NOT the survivor for this: it reads
  // `provider_overrides` and answers WHICH VENDOR, never WITH WHAT CREDENTIAL.

  // ── 2.5 COMPLIANCE GATE (owner's ruling: the same run as the offer side) ──
  //
  // This function used to write `compliance_passed: true` as a LITERAL. Nothing
  // had been checked; the column simply asserted a pass. Per the owner, a signed
  // listing agreement is gated exactly like an accepted offer: every required
  // brokerage / team / agent document present (required-vs-warning coming from
  // the same settings cascade), and no missing signature, initial or field.
  //
  // No MLS number is read here. Per the owner's ruling the MLS number belongs to
  // the listing-LAUNCH checkpoint, not to executing the agreement.
  const { data: listingRow } = await supabase
    .from("listings")
    // metadata: the listing's own contract subtype / representation (wave 144, lane 144A Outside-lane 3)
    .select("state, agent_id, seller_contact_id, contact_id, metadata")
    .eq("id", listingId)
    .maybeSingle()
  // The SAME narrowing the activation gate and the readiness check apply, so the three listing checkpoints judge one checklist.
  const { offerChecklistDimensions } = await import("@/lib/transactions/transaction-creation-gate")
  const listingDims = offerChecklistDimensions(listingRow as { metadata?: unknown } | null)

  const { data: actingUser } = await supabase
    .from("users").select("team_id").eq("id", userId).maybeSingle()

  // The listing agent, RESOLVED agents.id → users.id (never substituted), so a
  // TC or broker executing on their behalf still notifies them.
  const listingAgentUserId = listingRow?.agent_id
    ? ((await supabase.from("agents").select("user_id").eq("id", listingRow.agent_id as string).maybeSingle())
        .data?.user_id as string | null) ?? null
    : null

  // The seller, resolved ONCE and used by both the document audit below and the
  // agreement row itself. `listings.contact_id` is the historical fallback and
  // is not populated live (see the note in the audit call), so seller_contact_id
  // wins when present.
  const sellerContactId = ((listingRow?.seller_contact_id ?? listingRow?.contact_id) as string | null) ?? null

  const docAudit = await auditListingDocuments(supabase as any, {
    brokerageId,
    // The seller lives in seller_contact_id. listings.contact_id exists but is
    // not populated (0 of 3 rows live), so this had been passing null and the
    // audit skipped every document filed against the seller's CONTACT record.
    // Raised in review; the readiness gate carried the same mistake and both
    // were corrected together so the two checkpoints stay in agreement.
    sellerContactId,
    agentUserId:     userId,
    teamId:          (actingUser?.team_id as string | null) ?? null,
    stateCode:       (listingRow?.state as string | null) ?? null,
    listingId,
    contractSubtype: listingDims.contractSubtype,
    representation:  listingDims.representation,
  })

  const packetScan = await scanListingPacketCompleteness({
    listingId,
    raiserUserId: userId,
    brokerageId,
    alsoNotifyUserIds: [listingAgentUserId],
  })

  const blockingDocs    = docAudit.missing_blocking ?? []
  const packetBlockers  = packetScan.blockers ?? []
  const warningDocs     = docAudit.missing_warning ?? []
  const packetWarnings  = packetScan.warnings ?? []

  // An AUDIT that could not run is a block for the same reason a packet scan
  // that could not run is: it verified nothing. auditListingDocuments now says
  // so explicitly instead of returning the all-zero shape of a clean file.
  const auditUnavailable = docAudit.unavailable_reason

  if (blockingDocs.length > 0 || packetBlockers.length > 0 || !packetScan.success || auditUnavailable) {
    const bits: string[] = []
    if (blockingDocs.length > 0)   bits.push(`${blockingDocs.length} required document(s) missing`)
    if (packetBlockers.length > 0) bits.push(`${packetBlockers.length} packet blocker(s)`)
    if (auditUnavailable) bits.push(`required-document check could not run (${auditUnavailable})`)
    // A scan that could not RUN is treated as a block, never as a pass — the
    // same rule the listing-launch gate uses.
    if (!packetScan.success) bits.push(`packet check could not run (${packetScan.error ?? "no reason given"})`)

    await notifyComplianceFlag(supabase as any, {
      brokerageId,
      agentUserId: userId,
      alsoNotifyUserIds: [listingAgentUserId],
      flag: {
        type:       "compliance.listing_agreement_blocked",
        severity:   "high",
        title:      `Listing agreement blocked: ${bits.join(", ")}`,
        body:       `Missing required: ${blockingDocs.join(", ") || "(none)"}.\nPacket blockers: ${packetBlockers.slice(0, 5).map(b => b.title).join("; ") || "(none)"}.`,
        entityType: "document",
        entityId:   listingId,
      },
    })

    return {
      success: false,
      error: `Cannot execute the listing agreement — ${bits.join(" and ")}. Fix the listed items first.`,
      missing_required: blockingDocs,
      packet_blockers:  packetBlockers.map(b => ({ flagType: b.flagType, severity: b.severity, title: b.title })),
    }
  }

  // Warnings do not block, but they are still told to somebody — otherwise the
  // required/warning switch means "stops the deal" or "silence", with nothing
  // in between.
  if (warningDocs.length > 0 || packetWarnings.length > 0) {
    await notifyComplianceFlag(supabase as any, {
      brokerageId,
      agentUserId: userId,
      alsoNotifyUserIds: [listingAgentUserId],
      flag: {
        type:       "compliance.listing_agreement_warnings",
        severity:   "medium",
        title:      `Listing agreement executed with warnings: ${warningDocs.length} optional document(s), ${packetWarnings.length} packet warning(s)`,
        body:       `Missing (warning): ${warningDocs.join(", ") || "(none)"}.`,
        entityType: "document",
        entityId:   listingId,
      },
    })
  }

  // ── 3+4. INSERT listing_agreements ───────────────────────────────────────
  // adjustmentType is typed `string` at the boundary; the reason CHECK on
  // listing_agreements.adjustment_type refuses anything outside the vocabulary,
  // and supabase-js reports that by RESOLVING, not throwing. Validate with the
  // vocabulary's own guard BEFORE writing, so an unknown reason is refused with
  // a message instead of surfacing as a bare constraint violation.
  if (commissionTerms?.adjustmentType && !isCommissionAdjustmentReason(commissionTerms.adjustmentType)) {
    return {
      success: false,
      error: `Unknown commission adjustment reason "${commissionTerms.adjustmentType}" — pick one of the offered reasons (or "custom").`,
    }
  }
  const hasAdjustment = !!(commissionTerms?.adjustmentType && commissionTerms?.adjustmentValue !== undefined)

  // MONEY SHOWN TO A SELLER — validated before it is written, because the six
  // net-sheet readers subtract it from the seller's proceeds without re-checking.
  // A negative fee would ADD to their net; a NaN would render "$NaN" on the
  // seller's own portal. Neither is a number anyone agreed to.
  const rawFee = commissionTerms?.sellerTransactionFee
  if (rawFee !== undefined && rawFee !== null) {
    if (!Number.isFinite(Number(rawFee)) || Number(rawFee) < 0) {
      return { success: false, error: "Seller transaction fee must be a positive dollar amount (or left blank if none was agreed)." }
    }
  }
  const sellerTransactionFee =
    rawFee === undefined || rawFee === null ? null : Number(rawFee)

  // THE AGREEMENT'S TOTAL — validated/derived BEFORE the write (owner ruling
  // 2026-08-27: the total commission rate is part of the state form / seller
  // agreement). resolveAgreedCommission gives a written total precedence over
  // the split sum, so a total that disagrees with the splits must be refused
  // here rather than written and left to silently win downstream.
  const totalRateResolution = resolveTotalCommissionRate({
    listingRate: commissionTerms?.listingRate ?? null,
    buyerRate: commissionTerms?.buyerRate ?? null,
    totalRate: commissionTerms?.totalRate ?? null,
  })
  if (!totalRateResolution.ok) {
    return { success: false, error: totalRateResolution.error }
  }

  // WAVE 159 resume (lane 159A1 — owner ruling OC-13, canary 24): the executed seller's agreement records the LOCATION
  // brokerage that supervises the listing agent (the agent's office), not the parent tenant — resolved by the one resolver
  // (lib/brokerage/compliance-identity.ts resolveResponsibleOfficeBrokerage) after the listing gate above, with the service
  // client pinned to the session tenant. m1365 adds the columns; until it is applied the insert naming them is refused WHOLE
  // (PGRST204 — nothing written): a tenant with fewer than two offices records exactly as before, a multi-office tenant is refused.
  const { createServiceClient: officeServiceClient } = await import("@/lib/supabase/service")
  const { resolveResponsibleOfficeBrokerage, responsibleBrokerageRecord, responsibleBrokerageColumnsAbsent } = await import("@/lib/brokerage/compliance-identity")
  const responsible = await resolveResponsibleOfficeBrokerage(officeServiceClient(), brokerageId, { agentId: scope.listingAgentId })
  if (!responsible.ok) return { success: false, error: responsible.error }

  // THE INSERT'S COLUMNS ARE WRITTEN HERE, AT THE CALL SITE (lane 159A1, after test:writerless-arrivals went blind): this was a
  // `Record<string, unknown>` row spread into the insert — a mass-assignment shape whose keys no reader of the call site can see.
  // Every column is named below; the two m1365 columns ride ONE conditional literal, named only when the office is recorded.
  // The builder is awaited HERE and its { data, error } handed back whole — the refusal is read at the write, never dropped (swallowed-refusal-census).
  const insertAgreement = async (withOffice: boolean) => {
    const { data, error } = await supabase.from("listing_agreements").insert({
      listing_id:                  listingId,
      brokerage_id:                brokerageId,
      // THE SELLER, STAMPED ON THE AGREEMENT. This is the only insert of
      // `listing_agreements` in the tree and it left `seller_contact_id` NULL,
      // while two consumers key on it:
      //
      //   · lib/kernel/compliance/active-representation.ts:59-63 — arm 3 of the
      //     implied-TCPA-consent test is "a fully-signed listing agreement for
      //     this contact". With the column NULL that arm could never match, so
      //     a seller whose agreement THIS FUNCTION had just fully executed
      //     (esign_status is written executed a few lines below) still counted
      //     as unconsented on sms/phone, and the dispatch suppression gate
      //     blocked the servicing team from reaching their own active client.
      //   · lib/kernel/notification-engine.ts:314-323 — reads seller_contact_id
      //     off the agreement to find the seller to notify, and skips silently
      //     on NULL (`if (listingAgreement?.seller_contact_id)`).
      //
      // The value was already in scope: the same id is handed to
      // auditListingDocuments above. It was resolved and then not written down.
      seller_contact_id:           sellerContactId,
      agent_user_id:               userId,
      upload_mode:                 uploadMode,
      provider_name:               activeProviderKey,
      document_url:                uploadMode === "manual_upload" ? (documentUrl ?? null) : null,
      provider_ref:                uploadMode === "provider_pull" ? (providerRef ?? null) : null,
      // Optional intake (see the parameter docs): NULL means "not recorded",
      // and the lifecycle-page reader treats it that way.
      document_name:               documentName,
      effective_date:              effectiveDate,
      esign_status:                LISTING_AGREEMENT_EXECUTED_STATUS,
      agreement_type:              "listing",
      seller_signed_at:            new Date().toISOString(),
      agent_signed_at:             new Date().toISOString(),
      // NO `fully_executed_at` HERE (wave 143, lane 143A — closes 142K finding 5). The stamp belongs to ONE hop, the
      // ladder's `fully_executed`, which the listing compliance loop records after compliance approval a few
      // lines below (lib/listings/listing-compliance-loop.ts). `compliance_passed` stays: this function ran the
      // document audit and packet scan above, so the mark records a check that actually ran.
      listing_commission_rate:     commissionTerms?.listingRate ?? null,
      buyer_commission_rate:       commissionTerms?.buyerRate ?? null,
      // Entered on the form, or derived as listing + buyer when both sides were
      // entered and the total line was left blank; NULL when nothing was
      // recorded. See resolveTotalCommissionRate for the refusal rules.
      total_commission_rate:       totalRateResolution.total,
      commission_is_flat_fee:      commissionTerms?.isFlatFee ?? false,
      commission_flat_amount:      commissionTerms?.flatAmount ?? null,
      // NULL, never 0, when none was agreed — see the doc on the parameter. The
      // six net-sheet readers all treat NULL as "no fee"; writing 0 would be
      // indistinguishable but would ASSERT a negotiated zero.
      seller_transaction_fee:      sellerTransactionFee,
      has_commission_adjustment:   hasAdjustment,
      adjustment_type:             commissionTerms?.adjustmentType ?? null,
      adjustment_value:            commissionTerms?.adjustmentValue ?? null,
      adjustment_value_type:       commissionTerms?.adjustmentValueType ?? null,
      adjustment_notes:            commissionTerms?.adjustmentNotes ?? null,
      // Reached only after the gate above passed, so this now records a check
      // that actually ran instead of asserting one that never did.
      compliance_passed:           true,
      ...(withOffice ? { location_id: responsible.office.locationId, responsible_brokerage: responsibleBrokerageRecord(responsible.office) } : {}),
  }).select("id").single()
    return { data, error }
  }
  let { data: agreement, error: agreementError } = await insertAgreement(true)
  if (agreementError && responsibleBrokerageColumnsAbsent(agreementError)) {
    if (responsible.office.basis === "agent_office") {
      return { success: false, error: "This brokerage has more than one office, and the listing agreement record cannot yet name the office responsible for it — the owner's database update for agreement offices must be applied first. Nothing was recorded." }
    }
    ;({ data: agreement, error: agreementError } = await insertAgreement(false))
  }

  if (agreementError) {
    return { success: false, error: agreementError.message }
  }
  // The insert asks for its row back; a write that returned no row is refused here in words, never carried on as a success
  // (the retry helper above returns { data, error } apart, so "no error" alone does not prove a row exists).
  if (!agreement) {
    return { success: false, error: "The listing agreement could not be confirmed as saved, so nothing else was written. Try again in a moment." }
  }

  // ── 5. INSERT commission_adjustments if applicable ────────────────────────
  //
  // THIS INSERT COULD NEVER SUCCEED, and nothing said so. Three separate live-schema
  // violations, all invisible because the result was never destructured — supabase-js
  // RESOLVES a rejected write, so `await ...insert(...)` with no `error` check reports
  // a constraint violation exactly like a success:
  //
  //   · transaction_id  — NOT NULL, no default. Never supplied.
  //   · recipient_type  — NOT NULL, no default. Never supplied.
  //   · adjustment_type — written straight through from the listing agreement's
  //     REASON vocabulary into the ledger's MECHANISM vocabulary. `military`,
  //     `repeat_client` and `relocation` are valid reasons and are rejected here.
  //
  // What it cost: an agent negotiates a reduced commission, the agreement saves, the
  // UI confirms — and lib/commission/waterfall/03-apply-gross-adjustments.ts, which
  // reads this table filtered on transaction_id, finds nothing. The seller is invoiced
  // the FULL commission the agent promised to discount, at closing, every time.
  let adjustmentWarning: string | null = null
  if (hasAdjustment && commissionTerms) {
    // The ledger row hangs off the TRANSACTION — that is the only key the waterfall
    // reads. Without one there is nothing to attach the concession to, and inventing
    // a transaction here would be a far larger side effect than this action implies.
    const { data: tx } = await supabase
      .from("transactions")
      .select("id")
      .eq("listing_id", listingId)
      .eq("brokerage_id", brokerageId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()

    if (!tx?.id) {
      adjustmentWarning =
        "The commission adjustment is recorded on the listing agreement but NOT in the commission ledger — this listing has no transaction yet, and the ledger entry is what reduces the commission at closing. Open the transaction for this listing and re-apply the adjustment."
    } else {
      const reason = commissionTerms.adjustmentType ?? null
      const { error: adjustmentError } = await supabase
        .from("commission_adjustments")
        .insert({
          brokerage_id:          brokerageId,
          transaction_id:        tx.id,
          created_by_agent_id:   await resolveAgentId(supabase as any, userId),
          // Reason → mechanism. The reason itself stays on
          // listing_agreements.adjustment_type and is carried into the notes below,
          // so translating here loses nothing.
          adjustment_type:       ledgerMechanismForReason(reason),
          recipient_type:        recipientTypeForReason(reason),
          value:                 commissionTerms.adjustmentValue!,
          value_type:            commissionTerms.adjustmentValueType ?? "percent",
          notes:                 [commissionAdjustmentReasonLabel(reason), commissionTerms.adjustmentNotes]
                                   .filter(Boolean).join(" — ") || null,
          // applies_to is (gross|agent|brokerage) — a seller-negotiated listing
          // concession comes off the GROSS commission — and direction is
          // (credit|surcharge); a reduction IS a credit.
          applies_to:            "gross",
          direction:             "credit",
          is_active:             true,
          effective_date:        new Date().toISOString().slice(0, 10),
          // m850 (wave 144, lane 144D Outside-lane 2 — owner ruling 4): this listing-agreement concession IS an agent
          // concession — it comes off THE LISTING AGENT's gross commission (listings.agent_id is agents.id, the FK's
          // target), and it settles as the lower commission rate the seller signed. approval_status keeps its
          // 'not_required' default: the seller signed the agreement that states it. DEPLOY ORDER: m850 before this code
          // (pre-m850 the two columns are absent and PGRST204 refuses the whole insert — reported in adjustmentWarning).
          concession_agent_id:   (listingRow?.agent_id as string | null) ?? null,
          settlement_treatment:  "reduced_commission_rate",
        })

      if (adjustmentError) {
        adjustmentWarning =
          `The commission adjustment is recorded on the listing agreement but NOT in the commission ledger (${adjustmentError.message}). The ledger entry is what reduces the commission at closing.`
      }
    }
  }

  // ── 6. The PLANNED MLS live date + open-house dates derived from it ───────
  // Wave 143, lane 143A: this step used to set `go_live_date = today` — an invented date. A planned date is typed by
  // a person (this call, intake, or the lifecycle timeline); it is recorded through the ONE writer
  // (lib/listings/mls-live-date.ts), and when there is none the open-house dates wait rather than being computed
  // from a day nobody chose.
  //
  // Wave 145 (lane 145B — owner ruling 2): the date typed here is the date THE EXECUTED AGREEMENT STATES. It is recorded
  // ON the agreement first (write-once, m856), and the listing's planned date then FOLLOWS the agreement's governing term
  // (lib/listings/mls-live-date.ts followSellerAgreedMlsLiveDate — the planned date, the alert, the open-house schedule,
  // the lifecycle event). From here on no other path can plan a different date (recordPlannedMlsLiveDate refuses it);
  // a change is an executed amendment. The seller's Coming Soon street-address instruction is recorded the same way.
  const { recordPlannedMlsLiveDate, followSellerAgreedMlsLiveDate, openHouseDatesForPlannedLive } = await import("@/lib/listings/mls-live-date")
  const { recordOriginalListingAgreementTerms } = await import("@/lib/listings/listing-agreement-terms")
  const { createServiceClient: serviceForPlannedDate } = await import("@/lib/supabase/service")
  const termsSvc = serviceForPlannedDate() as any
  let plannedDate: string | null = null
  let termsWarning: string | null = null
  const statedTerms = {
    ...(agreedMlsLiveDate ? { seller_requested_mls_live_date: agreedMlsLiveDate } : {}),
    ...(typeof params.comingSoonStreetAddressAuthorized === "boolean" ? { coming_soon_street_address_authorized: params.comingSoonStreetAddressAuthorized } : {}),
  }
  const termsWrite = Object.keys(statedTerms).length
    ? await recordOriginalListingAgreementTerms(termsSvc, { brokerageId, agreementId: agreement.id as string, terms: statedTerms })
    : ({ ok: true, written: [] } as const)
  if (!termsWrite.ok && !termsWrite.preMigration) {
    return { success: false, error: `The agreement was filed, but its stated terms were refused: ${termsWrite.reason}` }
  }
  if (!termsWrite.ok) {
    termsWarning = "The agreement's MLS live date and Coming Soon address instruction could not be stored on the agreement yet (migration m856 is not applied): the date is kept as the listing's planned date only, and the street address stays withheld from Coming Soon advertising."
  }
  if (termsWrite.ok && agreedMlsLiveDate) {
    // The agreement row is already written, so a refused follow does not undo it: it is REPORTED, never swallowed.
    // The listing is still at LISTING_AGREEMENT_INITIATED here (the stage transition is step 7), so the writer does
    // not re-run the compliance loop itself; the explicit loop run at the end of this function takes the hop.
    const followed = await followSellerAgreedMlsLiveDate(termsSvc, { brokerageId, listingId, actorUserId: userId, via: "agreement" })
    if (!followed.ok) return { success: false, error: `The agreement was filed, but the seller-agreed MLS live date was not applied to the listing: ${followed.reason}` }
    plannedDate = followed.planned
  } else if (agreedMlsLiveDate) {
    // PRE-m856 (legacy, named above): the stated date is the listing's plan, through the ONE planned-date writer.
    const recorded = await recordPlannedMlsLiveDate(termsSvc, {
      brokerageId, listingId, date: agreedMlsLiveDate, actorUserId: userId, source: "agreement",
    })
    if (!recorded.ok) return { success: false, error: `The agreement was filed, but the planned MLS live date was refused: ${recorded.reason}` }
    plannedDate = recorded.planned
  } else {
    const { data: existingPlan, error: existingPlanErr } = await supabase
      .from("listings").select("go_live_date").eq("id", listingId).eq("brokerage_id", brokerageId).maybeSingle()
    if (existingPlanErr) return { success: false, error: existingPlanErr.message }
    plannedDate = (existingPlan?.go_live_date as string | null)?.slice(0, 10) ?? null
  }

  // Open-house dates hang off the PLANNED date; without one nothing is scheduled (and nothing is invented).
  // ONE schedule rule (lib/listings/mls-live-date.ts openHouseDatesForPlannedLive) — the same one an amendment re-derives.
  const ohDays = plannedDate ? openHouseDatesForPlannedLive(plannedDate) : null
  const openHouse = ohDays ? { marketingDate: new Date(`${ohDays.marketingDate}T12:00:00Z`), eventDate: new Date(`${ohDays.eventDate}T12:00:00Z`) } : null
  const plannedDateWarning = plannedDate
    ? null
    : "No planned MLS live date is set. The agreement is filed and the compliance review runs, but the listing waits at LISTING_AGREEMENT_SIGNED and the open-house dates are not scheduled until you set the planned MLS live date on the lifecycle timeline."

  if (openHouse) {
    const { data: ohDatesWritten, error: listingError } = await supabase
      .from("listings")
      .update({
        open_house_marketing_date: openHouse.marketingDate.toISOString().slice(0, 10),
        open_house_event_date:     openHouse.eventDate.toISOString().slice(0, 10),
        updated_at:                new Date().toISOString(),
      })
      .eq("id", listingId)
      .eq("brokerage_id", brokerageId)
      .select("id")

    if (listingError) {
      return { success: false, error: listingError.message }
    }
    if (!ohDatesWritten || ohDatesWritten.length === 0) {
      return { success: false, error: "The open-house dates matched no listing in your brokerage" }
    }
  }

  // The open-house post and event below run only when there is a planned date to hang them on (`openHouse`).
  // Not re-indented on purpose: the diff stays reviewable and the bodies are unchanged.
  // Auto-schedule a DRAFT open-house social post — copy is AI-generated (gateway, brand-voiced,
  // Fair-Housing redrafted) grounded in the real address + event date, with a date-stamped floor as the
  // deterministic fallback (no more "stay tuned" placeholder). approval_status stays 'pending' so a human
  // still reviews before it posts.
  if (openHouse) {
  const { marketingDate, eventDate } = openHouse
  const { data: ohListing } = await supabase
    .from("listings").select("address, city, state").eq("id", listingId).maybeSingle()
  const ohAddress = [ohListing?.address, ohListing?.city, ohListing?.state].filter(Boolean).join(", ")
  const ohDateLabel = eventDate.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })
  const ohFloor = ohAddress
    ? `Open house at ${ohAddress} on ${ohDateLabel}. Come see it in person — details to follow.`
    : `Open house on ${ohDateLabel}. Come see it in person — details to follow.`
  const { generateClientMessage } = await import("@/lib/agents/generate-client-message")
  const ohCopy = await generateClientMessage({
    brokerageId,
    agentUserId: userId,
    audience: "lead",
    purpose:
      "Write a short, inviting open-house announcement for prospective buyers to see on social media. Warm and welcoming, no pressure, no guarantees.",
    facts: [
      ...(ohAddress ? [{ label: "Property", value: ohAddress }] : []),
      { label: "Open house date", value: ohDateLabel },
    ],
    fallback: { subject: "Open house", body: ohFloor },
  })
  const { error: ohSocialErr } = await supabase.from("social_posts").insert({
    brokerage_id:      brokerageId,
    listing_id:        listingId,
    user_id:           userId,
    agent_id:          await resolveAgentId(supabase as any, userId),
    post_type:         "open_house_announcement",
    platform:          "all",
    status:            "scheduled",
    approval_status:   "pending",
    scheduled_for:     new Date(marketingDate.getTime()).toISOString(),
    content:           ohCopy.body,
    created_at:        new Date().toISOString(),
    updated_at:        new Date().toISOString(),
  })
  if (ohSocialErr) console.error(`[execution-engine] open-house social post NOT created: ${ohSocialErr.message}`)

  // INSERT open_house_events for open_house_event_date
  // WAVE 149 (149F — lane 148H Still open 4): THE ONE WRITER. TOMBSTONE: an own open_house_events insert literal stood here;
  // SURVIVOR lib/kernel/open-house.ts produceEventRow (same tenant + listing, the creator, the registry's kind rules).
  const { produceEventRow } = await import("@/lib/kernel/open-house")
  const ohProduced = await produceEventRow(supabase as never, {
    brokerageId, agentId: await resolveAgentId(supabase as any, userId), createdByUserId: userId, kind: "open_house",
    listingId, date: eventDate.toISOString().slice(0, 10),
  })
  if (!ohProduced.ok) console.error(`[execution-engine] open-house event NOT created for the listing: ${ohProduced.error}`)
  }

  // ── 7. transitionLifecycle + processKernelEvent ───────────────────────────
  // WAVE 159 (lane 159F2 — R2A-05): the stage write is counted now (lib/kernel/lifecycle.ts); its answer is READ here, so a stage
  // that did not move is reported beside the saved agreement rather than dropped.
  const signedStage = await transitionLifecycle({
    brokerageId,
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   "LISTING_AGREEMENT_INITIATED",
    toState:     "LISTING_AGREEMENT_SIGNED",
    actorUserId: userId,
    actorRole:   "agent",
    eventType:   KernelEvent.LISTING_AGREEMENT_SIGNED,
    metadata: {
      agreement_id:   agreement.id,
      provider_key:   activeProviderKey,
      upload_mode:    uploadMode,
      has_adjustment: hasAdjustment,
      planned_mls_live_date: plannedDate,
      // wave 145 (lane 145B): what the executed agreement states, beside the plan that follows it
      seller_requested_mls_live_date: agreedMlsLiveDate,
      coming_soon_street_address_authorized: typeof params.comingSoonStreetAddressAuthorized === "boolean" ? params.comingSoonStreetAddressAuthorized : null,
    },
  })

  if (signedStage.success) await processKernelEvent({
    event:            KernelEvent.LISTING_AGREEMENT_SIGNED,
    brokerageId,
  entityType:       "listing_stage_machine",
  entityId:         listingId,
  }).catch(() => {
  // Non-blocking — notification failure must not fail the agreement signing
  })

  // ── THE COMPLIANCE LOOP'S FIRST RUN (owner ruling 2026-09-05) ────────────
  // The audit above decided whether the AGREEMENT could be executed; the loop now
  // asks the ONE listing gate whether the LISTING may go coming-soon. A pass walks
  // it to COMING_SOON_PREP (status coming_soon via the gated map); a fail names the
  // missing documents, signatures and initials — separately — to the TC, the
  // compliance officer and the agent, and every later upload re-enters the loop.
  try {
    const { runListingComplianceLoop } = await import("@/lib/listings/listing-compliance-loop")
    await runListingComplianceLoop(supabase as any, { brokerageId, listingId, trigger: "agreement_executed", actorUserId: userId })
  } catch (err: any) {
    console.error("[markAgreementSigned] listing compliance loop failed (non-fatal):", err?.message ?? err)
  }

  // The agreement itself saved. If the ledger entry did not, the caller is told so
  // explicitly rather than being handed an unqualified success — a concession the
  // money engine never sees is money the seller is charged anyway.
  const stageWarning: string | null = signedStage.success ? null : `The agreement was saved, but the listing's stage did not move to Agreement Signed: ${signedStage.error ?? "the stage change was refused"}`
  const warnings = [adjustmentWarning, plannedDateWarning, termsWarning, stageWarning].filter((w): w is string => !!w)
  return { success: true, agreementId: agreement.id, ...(warnings.length ? { warning: warnings.join(" ") } : {}) }
}

// ─── TOMBSTONE — OPEN HOUSE DATE CALCULATOR (wave 145, lane 145B) ─────────────
// calculateOpenHouseDates (marketing = last Friday before the planned MLS live day, event = next Saturday after it)
// MOVED to lib/listings/mls-live-date.ts openHouseDatesForPlannedLive — so the agreement intake above and an executed
// amendment (followSellerAgreedMlsLiveDate) derive ONE open-house schedule from one rule. It now does calendar-day math
// in UTC instead of the server's local zone, and its "last Friday" step back is corrected (the retired one landed on a
// Thursday for every live day except a Friday — see the survivor's header).

/**
 * B. Property Readiness Track
 * Record pre-listing repair requirement
 */
export async function recordPreListingRepair(params: {
  listingId: string
  repairType: string
  description: string
  vendorId?: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
}) {
  const supabase = await createClient()
  const { listingId, repairType, description, vendorId } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  // Stage transition: LISTING_AGREEMENT_SIGNED → REPAIRS_IN_PROGRESS
  const transitionResult = await transitionLifecycle({
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   "LISTING_AGREEMENT_SIGNED",
    toState:     "REPAIRS_IN_PROGRESS",
    eventType:   KernelEvent.LISTING_REPAIR_REQUIRED,
    actorUserId: userId,
    brokerageId,
    metadata: { repair_type: repairType, description, vendor_id: vendorId ?? null },
  })

  if (!transitionResult.success) {
    return { success: false, error: transitionResult.error ?? "Stage transition failed" }
  }

  await processKernelEvent({
    event:      KernelEvent.LISTING_REPAIR_REQUIRED,
    brokerageId,
    entityType: "listing_stage_machine",
    entityId:   listingId,
  }).catch(() => {})

  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.repair.required.pre_listing",
    title:         `Pre-listing repair required: ${repairType}`,
    description,
    notes:         JSON.stringify({ listing_id: listingId, repair_type: repairType, vendor_id: vendorId ?? null }),
    status:        "in_progress",
    entity_type:   "contact",
  })

  return { success: true }
}

/**
 * Mark pre-listing repair as completed
 */
export async function markRepairCompleted(params: {
  listingId: string
  repairId: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
}) {
  const supabase = await createClient()
  const { listingId, repairId } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  // Stage transition: REPAIRS_IN_PROGRESS → COMING_SOON_PREP
  const transitionResult = await transitionLifecycle({
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   "REPAIRS_IN_PROGRESS",
    toState:     "COMING_SOON_PREP",
    eventType:   KernelEvent.LISTING_REPAIR_COMPLETED,
    actorUserId: userId,
    brokerageId,
    metadata: { repair_id: repairId },
  })

  if (!transitionResult.success) {
    return { success: false, error: transitionResult.error ?? "Stage transition failed" }
  }

  await processKernelEvent({
    event:      KernelEvent.LISTING_REPAIR_COMPLETED,
    brokerageId,
    entityType: "listing_stage_machine",
    entityId:   listingId,
  }).catch(() => {})

  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.repair.completed.pre_listing",
    title:         "Pre-listing repair completed",
    notes:         JSON.stringify({ listing_id: listingId, repair_id: repairId }),
    status:        "completed",
    entity_type:   "contact",
  })

  return { success: true }
}

/**
 * Mark pre-listing repair as failed (blocks progression)
 */
export async function markRepairFailed(params: {
  listingId: string
  repairId: string
  reason: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
}) {
  const supabase = await createClient()
  const { listingId, repairId, reason } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  const { error } = await supabase.from("activities").insert({
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.repair.failed.pre_listing",
    title:         "Pre-listing repair failed",
    description:   reason,
    notes:         JSON.stringify({ listing_id: listingId, repair_id: repairId, reason }),
    status:        "completed",
    entity_type:   "contact",
  })

  if (error) {
    return { success: false, error: error.message }
  }

  // Sub-event: kernel event + lifecycle_events row
  // ONE EMIT (wave 101C): this row and its fan-out were two calls (an auditOnly emit, then a bare
  // processKernelEvent). One emitKernelEvent now — the reactor gets the lifecycleEventId. Equivalent:
  // same event/tenant/entity, and the reactor's reader for this event uses no metadata; agentUserId: null keeps the reactor's attribution as the bare fan-out had it.
  await bestEffort(import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    brokerageId: brokerageId,
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    event:   KernelEvent.LISTING_REPAIR_FAILED,
    actorUserId: userId,
    metadata: { repair_id: repairId, reason },
    agentUserId: null,
  }).then(k.asWriteResult)), "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped")

  return { success: true, blocked: true }
}

/**
 * C. Media & Marketing Prep Track
 * Schedule media capture
 */
export async function scheduleMediaCapture(params: {
  listingId: string
  scheduledDate: string
  vendorId?: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
}) {
  const supabase = await createClient()
  const { listingId, scheduledDate, vendorId } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  const { error } = await supabase.from("activities").insert({
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.media.scheduled",
    title:         `Media capture scheduled: ${scheduledDate}`,
    description:   `Media capture session scheduled`,
    notes:         JSON.stringify({ listing_id: listingId, scheduled_date: scheduledDate, vendor_id: vendorId ?? null }),
    status:        "pending",
    entity_type:   "contact",
  })

  if (error) {
    return { success: false, error: error.message }
  }

  // Sub-event: kernel event + lifecycle_events row
  // ONE EMIT (wave 101C): this row and its fan-out were two calls (an auditOnly emit, then a bare
  // processKernelEvent). One emitKernelEvent now — the reactor gets the lifecycleEventId. Equivalent:
  // same event/tenant/entity, and the reactor's reader for this event uses no metadata; agentUserId: null keeps the reactor's attribution as the bare fan-out had it.
  await bestEffort(import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    brokerageId: brokerageId,
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    event:   KernelEvent.LISTING_MEDIA_SCHEDULED,
    actorUserId: userId,
    metadata: { scheduled_date: scheduledDate, vendor_id: vendorId ?? null },
    agentUserId: null,
  }).then(k.asWriteResult)), "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped")

  return { success: true }
}

/**
 * Mark media as captured (photos/video done)
 */
export async function markMediaCaptured(params: {
  listingId: string
  photoCount: number
  hasVideo: boolean
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
}) {
  const supabase = await createClient()
  const { listingId, photoCount, hasVideo } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  // Stage transition: COMING_SOON_PREP → MEDIA_CAPTURE
  const transitionResult = await transitionLifecycle({
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   "COMING_SOON_PREP",
    toState:     "MEDIA_CAPTURE",
    eventType:   KernelEvent.LISTING_STAGE_CHANGED,
    actorUserId: userId,
    brokerageId,
    metadata: { photo_count: photoCount, has_video: hasVideo },
  })

  if (!transitionResult.success) {
    return { success: false, error: transitionResult.error ?? "Stage transition failed" }
  }

  await processKernelEvent({
    event:      KernelEvent.LISTING_STAGE_CHANGED,
    brokerageId,
    entityType: "listing_stage_machine",
    entityId:   listingId,
  }).catch(() => {})

  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.media.captured",
    title:         `Media captured: ${photoCount} photos${hasVideo ? ", video" : ""}`,
    description:   `${photoCount} photos captured${hasVideo ? " with video" : ""}`,
    notes:         JSON.stringify({ listing_id: listingId, photo_count: photoCount, has_video: hasVideo }),
    status:        "completed",
    entity_type:   "contact",
  })

  return { success: true }
}

/**
 * Approve media (agent or team leader)
 */
export async function approveMedia(params: {
  listingId: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
  /** @deprecated ignored (wave 159, lane 159A0b) — authority is the SESSION seat's reach over the listing (listingAuthority). */
  role?: "agent" | "team_lead"
}) {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  const supabase = await createClient()
  const { listingId } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId, { complianceMarketingApproval: true })
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope
  const role = scope.userType

  // Authority check — the session seat's reach over THIS listing (never the `role` parameter); a compliance officer approves
  // the listing's media through the one recorded compliance write instead (OC-4 — complianceMarketingApproval).
  const officer = await isComplianceSeat(role)
  if (!officer) {
    const authority = await listingAuthority(scope, "listing")
    if (!authority.ok) return { success: false, error: authority.error }
  }

  // Stage transition: MEDIA_CAPTURE → MEDIA_APPROVED
  const runTransition = () => transitionLifecycle({
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   "MEDIA_CAPTURE",
    toState:     "MEDIA_APPROVED",
    eventType:   KernelEvent.LISTING_STAGE_CHANGED,
    actorUserId: userId,
    actorRole:   actorRoleOfSeat(role),
    brokerageId,
    metadata: { approved_by_role: role },
  })
  const transitionResult = officer
    ? await complianceMarketingApproval(scope, listingId, "MEDIA_CAPTURE", "Listing media", runTransition)
    : await runTransition()

  if (!transitionResult.success) {
    return { success: false, error: transitionResult.error ?? "Stage transition failed" }
  }

  await processKernelEvent({
    event:      KernelEvent.LISTING_STAGE_CHANGED,
    brokerageId,
    entityType: "listing_stage_machine",
    entityId:   listingId,
  }).catch(() => {})

  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.media.approved",
    title:         "Media approved",
    description:   `Media approved by ${role}`,
    notes:         JSON.stringify({ listing_id: listingId, approved_by_role: role }),
    status:        "completed",
    entity_type:   "contact",
  })

  return { success: true }
}

/**
 * THE COMING SOON ADDRESS RULE for this listing (wave 145, lane 145B — owner ruling 1: "You can advertise a coming soon
 * only if you don't disclose the street address, unless otherwise"). Called by the two Coming Soon doors below AFTER
 * their tenant gate: the listing is re-read tenant-pinned through the caller's client, and only then are the brokerage's
 * attested MLS rule and the executed listing agreement read with the service client (brokerage_settings admits admins
 * only — the readiness checker's documented pattern). FAIL CLOSED: an unreadable listing is ok:false and the doors
 * withhold / refuse; lib/marketing/listing-public-address.ts already withholds on an unreadable policy or agreement.
 * Not exported — a "use server" file's exports are public endpoints.
 */
async function comingSoonCreativeAddressFor(
  supabase: Awaited<ReturnType<typeof createClient>>,
  listingId: string,
  brokerageId: string,
) {
  const { data: l, error } = await supabase
    .from("listings").select("id, brokerage_id, address, city, state, zip")
    .eq("id", listingId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error || !l) return { ok: false as const, error: error ? `the listing could not be read (${error.message})` : "the listing was not found in your brokerage" }
  const listing = l as { id: string; brokerage_id: string; address: string | null; city: string | null; state: string | null; zip: string | null }
  try {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { resolveComingSoonCreativeAddress } = await import("@/lib/marketing/listing-public-address")
    const svc = createServiceClient()
    const resolved = await resolveComingSoonCreativeAddress({ policyClient: svc as any, termsClient: svc as any, listing })
    return { ok: true as const, listing, resolved }
  } catch (err) {
    return { ok: false as const, error: `the Coming Soon address rule could not be read (${(err as Error)?.message ?? err})` }
  }
}

/**
 * Prepare coming soon assets (WITHOUT the street address unless the seller AND the attested MLS rule both permit it —
 * wave 145, lane 145B; the claim below is now the computed decision, not a constant)
 */
export async function prepareComingSoonAssets(params: {
  listingId: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
}) {
  const supabase = await createClient()
  const { listingId } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  // Gate: the listing must actually be in the stage COMING_SOON_PREP is entered from.
  const stageGate = await requireListingStage(supabase, listingId, "COMING_SOON_PREP")
  if (!stageGate.ok) return { success: false, error: stageGate.error }

  // THE ADDRESS RULE, decided — not asserted. This door used to record `includes_address: false` as a literal; it now
  // records what the rule actually answered (and why), so the evidence says which creative may name the street.
  const addr = await comingSoonCreativeAddressFor(supabase, listingId, brokerageId)
  const addressEvidence = addr.ok
    ? {
        includes_address: addr.resolved.decision.disclose,
        public_address_line: addr.resolved.addressLine,
        address_withheld_because: addr.resolved.decision.withheldBecause,
        seller_address_authorization: addr.resolved.decision.sellerAuthorization,
        address_policy_source: addr.resolved.decision.policySource,
      }
    : { includes_address: false, address_withheld_because: [addr.error] }

  // Stage transition: MEDIA_APPROVED → COMING_SOON_PREP
  const transitionResult = await transitionLifecycle({
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   "MEDIA_APPROVED",
    toState:     "COMING_SOON_PREP",
    eventType:   KernelEvent.LISTING_COMING_SOON_ASSETS_PREPARED,
    actorUserId: userId,
    brokerageId,
    metadata: addressEvidence,
  })

  if (!transitionResult.success) {
    return { success: false, error: transitionResult.error ?? "Stage transition failed" }
  }

  await processKernelEvent({
    event:      KernelEvent.LISTING_COMING_SOON_ASSETS_PREPARED,
    brokerageId,
    entityType: "listing_stage_machine",
    entityId:   listingId,
  }).catch(() => {})

  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.coming_soon.assets_prepared",
    title:         addressEvidence.includes_address ? "Coming soon assets prepared (street address authorized)" : "Coming soon assets prepared (without street address)",
    description:   addressEvidence.includes_address
      ? "Coming soon marketing assets prepared; the seller authorized the street address and the attested MLS rule permits it"
      : `Coming soon marketing assets prepared, street address withheld: ${addressEvidence.address_withheld_because.join("; ")}`,
    notes:         JSON.stringify({ listing_id: listingId, ...addressEvidence }),
    status:        "completed",
    entity_type:   "contact",
  })

  return { success: true, includesStreetAddress: addressEvidence.includes_address, publicAddressLine: addr.ok ? addr.resolved.addressLine : null }
}

/**
 * Activate coming soon marketing
 */
export async function activateComingSoon(params: {
  listingId: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
  /** @deprecated ignored (wave 159, lane 159A0b) — authority is the SESSION seat's reach over the listing (listingAuthority). */
  role?: "agent" | "team_lead"
  /**
   * The person-reviewed PUBLIC Coming Soon copy that goes out on activation (wave 145, lane 145B — owner ruling 1).
   * When given, activation is REFUSED if it names the listing's street address without the seller's authorization AND
   * the attested MLS rule permitting it; the refusal says what to change (nothing is rewritten behind the person).
   */
  creative?: { socialPost?: string | null; emailBody?: string | null }
}) {
  const supabase = await createClient()
  const { listingId } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope
  const role = scope.userType

  // Authority check — the session seat's reach over THIS listing (never the `role` parameter).
  const authority = await listingAuthority(scope, "listing")
  if (!authority.ok) return { success: false, error: authority.error }

  // Gate (wave 144, lane 144B outside-lane item): the listing must actually be in the stage
  // COMING_SOON_ACTIVE is entered from — a listing whose agreement never passed compliance could
  // otherwise be announced as coming soon. Same pattern as the sibling transitions in this file.
  const stageGate = await requireListingStage(supabase, listingId, "COMING_SOON_ACTIVE")
  if (!stageGate.ok) return { success: false, error: stageGate.error }

  // Readiness (wave 144, lane 144A Outside-lane 5): the checks COMING_SOON_ACTIVE itself declares
  // (lifecycle-definitions.ts — repairs_completed + coming_soon_policy), DERIVED from the stage table so this
  // door and the validator doors (lib/application/listing-lifecycle.ts, app/actions/listing-lifecycle-core.ts)
  // judge one rule. coming_soon_policy is the MLS's compliance-attested coming-soon rule: an unknown or
  // unattested policy BLOCKS — the closed default — and the refusal names why.
  {
    const { evaluateReadinessChecks } = await import("@/lib/listing-lifecycle/readiness-checker")
    const readiness = await evaluateReadinessChecks(
      supabase as any, listingId, getStageDefinition("COMING_SOON_ACTIVE")?.readinessChecks ?? ["coming_soon_policy"],
    )
    if (!readiness.allPassed) {
      const why = readiness.results.filter((r) => !r.passed).map((r) => r.reason ?? r.check).join("; ")
      return { success: false, error: `Coming soon cannot be activated: ${why}` }
    }
  }

  // THE ADDRESS RULE AT THE CREATIVE DOOR (wave 145, lane 145B — owner ruling 1). The copy a person reviewed is checked
  // in REFUSE mode: an unauthorized street address stops the activation and names the public location to use instead.
  // An unreadable listing with creative to check is a refusal (fail closed) — "nobody checked" is never "fine".
  const addr = await comingSoonCreativeAddressFor(supabase, listingId, brokerageId)
  if (params.creative) {
    if (!addr.ok) return { success: false, error: `Coming soon cannot be activated: the copy could not be checked for the street address — ${addr.error}` }
    const { guardComingSoonCreativeText } = await import("@/lib/marketing/listing-public-address")
    const findings = [params.creative.socialPost, params.creative.emailBody]
      .map((t) => guardComingSoonCreativeText(t, addr.listing, addr.resolved, "refuse"))
      .flatMap((g) => (g.ok ? [] : g.findings))
    if (findings.length) return { success: false, error: `Coming soon cannot be activated: ${findings.join(" ")}` }
  }

  // Stage transition: COMING_SOON_PREP → COMING_SOON_ACTIVE
  const transitionResult = await transitionLifecycle({
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   stageGate.from,
    toState:     "COMING_SOON_ACTIVE",
    eventType:   KernelEvent.COMING_SOON_SENT,
    actorUserId: userId,
    actorRole:   actorRoleOfSeat(role),
    brokerageId,
    metadata: {
      activated_by_role: role,
      includes_address: addr.ok ? addr.resolved.decision.disclose : false,
      creative_checked: !!params.creative,
      ...(addr.ok ? { address_withheld_because: addr.resolved.decision.withheldBecause } : { address_withheld_because: [addr.error] }),
    },
  })

  if (!transitionResult.success) {
    return { success: false, error: transitionResult.error ?? "Stage transition failed" }
  }

  await processKernelEvent({
    event:      KernelEvent.COMING_SOON_SENT,
    brokerageId,
    entityType: "listing_stage_machine",
    entityId:   listingId,
  }).catch(() => {})

  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.coming_soon.activated",
    title:         "Coming soon marketing activated",
    description:   `Coming soon activated by ${role}`,
    notes:         JSON.stringify({ listing_id: listingId, activated_by_role: role, includes_address: addr.ok ? addr.resolved.decision.disclose : false, creative_checked: !!params.creative }),
    status:        "completed",
    entity_type:   "contact",
  })

  // The ONE address line the Coming Soon marketing that fires next may print (the public location unless disclosed).
  return { success: true, publicAddressLine: addr.ok ? addr.resolved.addressLine : null }
}

/**
 * Mark listing as MLS ready (computed, not stored)
 */
export async function markMLSReady(params: {
  listingId: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
}) {
  const supabase = await createClient()
  const { listingId } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  // Gate: the listing must actually be in the stage MLS_READY is entered from
  // (MEDIA_APPROVED), which is only reachable through COMING_SOON_ACTIVE and
  // MEDIA_CAPTURE — so the stage itself carries "media approved AND coming soon
  // activated". The old two-row count could not express that and never matched.
  const stageGate = await requireListingStage(supabase, listingId, "MLS_READY")
  if (!stageGate.ok) return { success: false, error: stageGate.error }

  // Stage transition: COMING_SOON_ACTIVE → MLS_READY
  const transitionResult = await transitionLifecycle({
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   "COMING_SOON_ACTIVE",
    toState:     "MLS_READY",
    eventType:   KernelEvent.LISTING_STAGE_CHANGED,
    actorUserId: userId,
    brokerageId,
    metadata: {},
  })

  if (!transitionResult.success) {
    return { success: false, error: transitionResult.error ?? "Stage transition failed" }
  }

  await processKernelEvent({
    event:      KernelEvent.LISTING_STAGE_CHANGED,
    brokerageId,
    entityType: "listing_stage_machine",
    entityId:   listingId,
  }).catch(() => {})

  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.mls.ready",
    title:         "Listing MLS ready",
    description:   "Listing cleared all gates and is ready for MLS submission",
    notes:         JSON.stringify({ listing_id: listingId }),
    status:        "completed",
    entity_type:   "contact",
  })

  return { success: true }
}

// ============================================================================
// DOMAIN 3: Market Exposure
// ============================================================================

/**
 * Approve open house marketing (REQUIRED weekend before MLS activation)
 */
export async function approveOpenHouseMarketing(params: {
  listingId: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
  /** @deprecated ignored (wave 159, lane 159A0b) — authority is the SESSION seat's reach over the listing (listingAuthority). */
  role?: "agent" | "team_lead"
}) {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  const supabase = await createClient()
  const { listingId } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId, { complianceMarketingApproval: true })
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope
  const role = scope.userType

  // Authority check — the session seat's reach over THIS listing (never the `role` parameter), before the stage read; a
  // compliance officer approves open-house marketing through the one recorded compliance write (OC-4).
  const officer = await isComplianceSeat(role)
  if (!officer) {
    const authority = await listingAuthority(scope, "listing")
    if (!authority.ok) return { success: false, error: authority.error }
  }

  // Gate: the listing must actually be MLS_READY, the stage OPEN_HOUSE_MARKETING
  // is entered from.
  const stageGate = await requireListingStage(supabase, listingId, "OPEN_HOUSE_MARKETING")
  if (!stageGate.ok) return { success: false, error: stageGate.error }

  // Stage transition: MLS_READY → OPEN_HOUSE_MARKETING
  const runTransition = () => transitionLifecycle({
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   "MLS_READY",
    toState:     "OPEN_HOUSE_MARKETING",
    eventType:   KernelEvent.OPEN_HOUSE_MARKETING_STARTED,
    actorUserId: userId,
    actorRole:   actorRoleOfSeat(role),
    brokerageId,
    metadata: { approved_by_role: role },
  })
  const transitionResult = officer
    ? await complianceMarketingApproval(scope, listingId, "MLS_READY", "Open-house marketing", runTransition)
    : await runTransition()

  if (!transitionResult.success) {
    return { success: false, error: transitionResult.error ?? "Stage transition failed" }
  }

  await processKernelEvent({
    event:      KernelEvent.OPEN_HOUSE_MARKETING_STARTED,
    brokerageId,
    entityType: "listing_stage_machine",
    entityId:   listingId,
  }).catch(() => {})

  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.open_house_marketing.approved",
    title:         "Open house marketing approved",
    description:   `Open house marketing approved by ${role}`,
    notes:         JSON.stringify({ listing_id: listingId, approved_by_role: role }),
    status:        "completed",
    entity_type:   "contact",
  })

  return { success: true }
}

/**
 * Submit listing to admin for MLS entry
 */
export async function submitToMLSAdmin(params: {
  listingId: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
}) {
  const supabase = await createClient()
  const { listingId } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  // Gate: open house marketing must be approved — i.e. the listing is sitting in
  // OPEN_HOUSE_MARKETING, the stage MLS_ACTIVE is entered from. Expressed against
  // the target so the requirement stays tied to the stage table rather than to a
  // hand-copied literal.
  const stageGate = await requireListingStage(supabase, listingId, "MLS_ACTIVE")
  if (!stageGate.ok) return { success: false, error: stageGate.error }

  const { error } = await supabase.from("activities").insert({
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.mls.submitted_to_admin",
    title:         "Listing submitted to MLS admin",
    description:   "Listing submitted to admin for MLS entry",
    notes:         JSON.stringify({ listing_id: listingId }),
    status:        "pending",
    entity_type:   "contact",
  })

  if (error) {
    return { success: false, error: error.message }
  }

  // Sub-event: kernel event + lifecycle_events row
  // ONE EMIT (wave 101C): this row and its fan-out were two calls (an auditOnly emit, then a bare
  // processKernelEvent). One emitKernelEvent now — the reactor gets the lifecycleEventId. Equivalent:
  // same event/tenant/entity, and the reactor's reader for this event uses no metadata; agentUserId: null keeps the reactor's attribution as the bare fan-out had it.
  await bestEffort(import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    brokerageId: brokerageId,
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    event:   KernelEvent.LISTING_MLS_SUBMITTED_TO_ADMIN,
    actorUserId: userId,
    metadata: {},
    agentUserId: null,
  }).then(k.asWriteResult)), "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped")

  return { success: true }
}

/**
 * Activate MLS (admin only)
 */
export async function activateMLS(params: {
  listingId: string
  mlsNumber: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
  /** @deprecated ignored (wave 159, lane 159A0b) — authority is the SESSION seat (a brokerage admin who reaches the listing). */
  role?: string
}) {
  const supabase = await createClient()
  const { listingId, mlsNumber } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope
  const role = scope.userType

  // Authority check: Admin only — the SESSION seat is a brokerage admin who reaches the listing's office (never `params.role`).
  const authority = await listingAuthority(scope, "mls_admin")
  if (!authority.ok) return { success: false, error: authority.error }

  // ── THE COMPLIANCE GATE (owner's ruling, 2026-09-04) ─────────────────────
  //
  // "same compliance gate when a listing becomes an active listing."
  //
  // This is the moment. Until now the ONLY conditions on making a listing
  // publicly live through this door were `authorizeListingAction` (tenancy) and
  // `role !== "admin"` (authority) — no document check, no signature check, no
  // initial check, and not even a stage precondition. An admin could take a
  // listing with an empty file straight to MLS_ACTIVE, and because
  // transitionLifecycle syncs listings.status ('active' via
  // lib/listings/listing-status-sync.ts), it went publicly live on the spot.
  //
  // The gate is the listing-side twin of assertTransactionCreationAllowed and
  // asks the same four questions against the BROKERAGE'S OWN checklist. It runs
  // BEFORE the transition, and a refusal returns the reason verbatim — it names
  // the missing documents, the missing signatures and the missing initials
  // separately, because those are three different jobs for whoever fixes them.
  const complianceGate = await assertListingActivationAllowed(supabase as any, {
    brokerageId,
    listingId,
    door: "MLS activation",
  })
  if (!complianceGate.allowed) {
    // A refused MLS door used to tell only the CALLER. The three roles who can fix it
    // are told what is missing (deduped on the blocker set), and the loop re-runs on
    // upload. It never advances from here — MLS_READY is past the coming-soon window.
    try {
      const { runListingComplianceLoop } = await import("@/lib/listings/listing-compliance-loop")
      await runListingComplianceLoop(supabase as any, { brokerageId, listingId, trigger: "activation_refused", actorUserId: userId })
    } catch (err: any) {
      console.error("[activateMLS] compliance-loop notification failed (non-fatal):", err?.message ?? err)
    }
    return {
      success: false,
      error: complianceGate.reason,
      refusals: complianceGate.refusals,
      missing_required: complianceGate.detail.missingRequired,
      unexecuted: complianceGate.detail.unexecuted,
    }
  }

  // ── THE PLANNED MLS LIVE DATE (wave 146, lane 146I — closes lane 143A Still open 2) ──────────────────────────────
  // The launch door (lib/kernel/listings.ts validateListingLaunchReadiness → launchListing) has refused, since wave 143,
  // to mark a listing active before its seller-agreed MLS live date; this door — the other way to MLS_ACTIVE — never
  // asked. The ONE rule (lib/listings/mls-live-date.ts plannedMlsLiveDateLaunchBlocker: a verified live date from a feed
  // lifts it, the comparison is in the listing's own zone) now answers here too, so the two doors cannot disagree.
  {
    const { plannedMlsLiveDateLaunchBlocker } = await import("@/lib/listings/mls-live-date")
    const plannedBlock = await plannedMlsLiveDateLaunchBlocker(supabase as any, listingId)
    if (plannedBlock) return { success: false, error: plannedBlock }
  }

  // Stage transition: MLS_READY → MLS_ACTIVE
  const transitionResult = await transitionLifecycle({
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   "MLS_READY",
    toState:     "MLS_ACTIVE",
    eventType:   KernelEvent.LISTING_PUBLISHED,
    actorUserId: userId,
    actorRole:   actorRoleOfSeat(role),
    brokerageId,
    metadata: { mls_number: mlsNumber },
  })

  if (!transitionResult.success) {
    return { success: false, error: transitionResult.error ?? "Stage transition failed" }
  }

  await processKernelEvent({
    event:      KernelEvent.LISTING_PUBLISHED,
    brokerageId,
    entityType: "listing_stage_machine",
    entityId:   listingId,
  }).catch(() => {})

  // CRM human task record for MLS activation (activities correct)
  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.mls.activated",
    title:         `Listing activated on MLS: ${mlsNumber}`,
    description:   `Listing published to MLS with number ${mlsNumber}`,
    notes:         JSON.stringify({ listing_id: listingId, mls_number: mlsNumber }),
    status:        "completed",
    entity_type:   "contact",
  })

  // Sub-event within MLS_ACTIVE stage — no stage change → lifecycle_events
  await bestEffort(import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    brokerageId:  brokerageId,
    entityType:   "listing_stage_machine",
    entityId:     listingId,
    event:    "seller.listing.syndicated",
    actorUserId: userId,
    metadata:      { mls_number: mlsNumber },
  }).then(k.asWriteResult)), "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped")

  return { success: true }
}

/**
 * Schedule open house event
 */
export async function scheduleOpenHouse(params: {
  listingId: string
  eventDate: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
}) {
  const supabase = await createClient()
  const { listingId, eventDate } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  // Stage transition: MLS_ACTIVE → OPEN_HOUSE_EVENT
  const transitionResult = await transitionLifecycle({
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   "MLS_ACTIVE",
    toState:     "OPEN_HOUSE_EVENT",
    eventType:   KernelEvent.OPEN_HOUSE_SCHEDULED,
    actorUserId: userId,
    brokerageId,
    metadata: { event_date: eventDate },
  })

  if (!transitionResult.success) {
    return { success: false, error: transitionResult.error ?? "Stage transition failed" }
  }

  await processKernelEvent({
    event:      KernelEvent.OPEN_HOUSE_SCHEDULED,
    brokerageId,
    entityType: "listing_stage_machine",
    entityId:   listingId,
  }).catch(() => {})

  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.open_house.scheduled",
    title:         `Open house scheduled: ${eventDate}`,
    description:   `Open house event scheduled for ${eventDate}`,
    notes:         JSON.stringify({ listing_id: listingId, event_date: eventDate }),
    status:        "pending",
    entity_type:   "contact",
    scheduled_at:  eventDate,
  })

  return { success: true }
}

/**
 * Mark open house as completed
 */
export async function markOpenHouseCompleted(params: {
  listingId: string
  attendeeCount: number
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
}) {
  const supabase = await createClient()
  const { listingId, attendeeCount } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  // Stage transition: OPEN_HOUSE_EVENT → SHOWINGS_ACTIVE
  const transitionResult = await transitionLifecycle({
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   "OPEN_HOUSE_EVENT",
    toState:     "SHOWINGS_ACTIVE",
    eventType:   KernelEvent.LISTING_OPEN_HOUSE_COMPLETED,
    actorUserId: userId,
    brokerageId,
    metadata: { attendee_count: attendeeCount },
  })

  if (!transitionResult.success) {
    return { success: false, error: transitionResult.error ?? "Stage transition failed" }
  }

  await processKernelEvent({
    event:      KernelEvent.LISTING_OPEN_HOUSE_COMPLETED,
    brokerageId,
    entityType: "listing_stage_machine",
    entityId:   listingId,
  }).catch(() => {})

  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.open_house.completed",
    title:         `Open house completed: ${attendeeCount} attendees`,
    description:   `Open house completed with ${attendeeCount} attendees`,
    notes:         JSON.stringify({ listing_id: listingId, attendee_count: attendeeCount }),
    status:        "completed",
    entity_type:   "contact",
  })

  return { success: true }
}

/**
 * Record showing completion
 */
export async function recordShowingCompleted(params: {
  listingId: string
  showingId: string
  feedback?: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
}) {
  const supabase = await createClient()
  const { listingId, showingId, feedback } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  const { error } = await supabase.from("activities").insert({
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.showing.completed",
    title:         "Showing completed",
    description:   feedback ?? "Showing completed",
    notes:         JSON.stringify({ listing_id: listingId, showing_id: showingId, feedback: feedback ?? null }),
    status:        "completed",
    entity_type:   "contact",
  })

  if (error) {
    return { success: false, error: error.message }
  }

  // Sub-event: kernel event + lifecycle_events row
  // ONE EMIT (wave 101C): this row and its fan-out were two calls (an auditOnly emit, then a bare
  // processKernelEvent). One emitKernelEvent now — the reactor gets the lifecycleEventId. Equivalent:
  // same event/tenant/entity, and the reactor's reader for this event uses no metadata; agentUserId: null keeps the reactor's attribution as the bare fan-out had it.
  await bestEffort(import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    brokerageId: brokerageId,
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    event:   KernelEvent.LISTING_SHOWING_COMPLETED,
    actorUserId: userId,
    metadata: { showing_id: showingId, feedback: feedback ?? null },
    agentUserId: null,
  }).then(k.asWriteResult)), "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped")

  return { success: true }
}

// ============================================================================
// DOMAIN 4: Termination / Handoff
// ============================================================================

/**
 * Mark listing as under contract (TERMINAL - stops System 5.2)
 */
export async function markUnderContract(params: {
  listingId: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
}) {
  const supabase = await createClient()
  const { listingId } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  // Stage transition: OFFERS_RECEIVED → UNDER_CONTRACT (terminal — stops System 5.2)
  const transitionResult = await transitionLifecycle({
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   "OFFERS_RECEIVED",
    toState:     "UNDER_CONTRACT",
    eventType:   KernelEvent.CONTRACT_SIGNED,
    actorUserId: userId,
    brokerageId,
    metadata: { terminal: true, handoff_to: "transaction_system" },
  })

  if (!transitionResult.success) {
    return { success: false, error: transitionResult.error ?? "Stage transition failed" }
  }

  await processKernelEvent({
    event:      KernelEvent.CONTRACT_SIGNED,
    brokerageId,
    entityType: "listing_stage_machine",
    entityId:   listingId,
  }).catch(() => {})

  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.under_contract",
    title:         "Listing under contract",
    description:   "Listing moved to under contract — handed off to transaction system",
    notes:         JSON.stringify({ listing_id: listingId, terminal: true, handoff_to: "transaction_system" }),
    status:        "completed",
    entity_type:   "contact",
  })

  return { success: true, terminal: true }
}

/**
 * Cancel listing
 */
export async function cancelListing(params: {
  listingId: string
  reason: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
}) {
  const supabase = await createClient()
  const { listingId, reason } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  // Fetch current stage to use as fromState
  const { data: listingRow } = await supabase
    .from("listings")
    .select("lifecycle_stage")
    .eq("id", listingId)
    .single()

  const currentStage = listingRow?.lifecycle_stage ?? "UNKNOWN"

  // Stage transition: [current] → LISTING_CANCELLED (terminal)
  const transitionResult = await transitionLifecycle({
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   currentStage,
    toState:     "LISTING_CANCELLED",
    eventType:   KernelEvent.LISTING_CANCELLED,
    actorUserId: userId,
    brokerageId,
    metadata: { reason, terminal: true },
  })

  if (!transitionResult.success) {
    return { success: false, error: transitionResult.error ?? "Stage transition failed" }
  }

  await processKernelEvent({
    event:      KernelEvent.LISTING_CANCELLED,
    brokerageId,
    entityType: "listing_stage_machine",
    entityId:   listingId,
  }).catch(() => {})

  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.listing.cancelled",
    title:         "Listing cancelled",
    description:   reason,
    notes:         JSON.stringify({ listing_id: listingId, reason, terminal: true }),
    status:        "completed",
    entity_type:   "contact",
  })

  return { success: true, terminal: true }
}

/**
 * Mark listing as expired
 */
export async function markListingExpired(params: {
  listingId: string
  /** @deprecated ignored — identity is resolved from the session by the tenant gate. */
  userId?: string
  /** @deprecated ignored — resolved from the session; passing one cannot widen scope. */
  brokerageId?: string
}) {
  const supabase = await createClient()
  const { listingId } = params

  // TENANT GATE — identity from the SESSION, and the listing must belong to it.
  // The userId / brokerageId params are ignored in favour of these; a caller
  // cannot write into another brokerage's ledger by passing its id.
  const scope = await authorizeListingAction(supabase, listingId)
  if (!scope.ok) return { success: false, error: scope.error }
  const { userId, brokerageId } = scope

  // Stage transition: MLS_ACTIVE → LISTING_EXPIRED (terminal)
  const transitionResult = await transitionLifecycle({
    entityType:  "listing_stage_machine",
    entityId:    listingId,
    fromState:   "MLS_ACTIVE",
    toState:     "LISTING_EXPIRED",
    eventType:   KernelEvent.LISTING_EXPIRED,
    actorUserId: userId,
    brokerageId,
    metadata: { terminal: true },
  })

  if (!transitionResult.success) {
    return { success: false, error: transitionResult.error ?? "Stage transition failed" }
  }

  await processKernelEvent({
    event:      KernelEvent.LISTING_EXPIRED,
    brokerageId,
    entityType: "listing_stage_machine",
    entityId:   listingId,
  }).catch(() => {})

  await logLifecycleActivity(supabase, {
    brokerage_id:  brokerageId,
    agent_id:      await resolveAgentId(supabase as any, userId),
    listing_id:    listingId,
    activity_type: "seller.listing.expired",
    title:         "Listing expired",
    description:   "Listing expired without a contract",
    notes:         JSON.stringify({ listing_id: listingId, terminal: true }),
    status:        "completed",
    entity_type:   "contact",
  })

  return { success: true, terminal: true }
}
