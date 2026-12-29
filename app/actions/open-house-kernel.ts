"use server"

/**
 * app/actions/open-house-kernel.ts
 * Server actions for the canonical open house kernel commands.
 *
 * Delegates to lib/kernel/open-house.ts — all business logic lives there.
 *
 * WHAT THIS LAYER OWNS, AND WHY IT IS NOT A PASS-THROUGH ANY MORE.
 *
 * Every export here is a "use server" entry point: its arguments arrive from a
 * browser and are attacker-controlled. The five commands used to be declared as
 * `input: Parameters<typeof kernelFn>[0]`, which meant `brokerage_id` and
 * `agent_id` — the tenant boundary and the identity of the acting agent — were
 * whatever the caller posted. Anyone with a session could have written a contact,
 * an attendee and an autopilot task into ANY brokerage. They are now resolved
 * from the session and the open house event; the caller cannot supply either.
 *
 * IDENTITY CLASSES. contacts.agent_id, ai_autopilot_actions.agent_id and
 * open_house_events.agent_id all FK agents(id) (verified live in pg_constraint).
 * getAgentContext().agentId is that class. getAgentContext().userId is users.id
 * and must never be substituted for it — checked against the live database,
 * ZERO agents rows share an id with a users row, so the substitution is a
 * guaranteed foreign-key rejection rather than a soft mismatch.
 */

import { decideClaimedTenant } from "@/lib/platform/acting-context"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveUserIdToAgentRecord } from "@/lib/kernel/agent-identity-resolver"
import { getStaffAgentContext } from "@/lib/auth/require-caller"
import {
  resolveOrCreateOpenHouseContact,
  createOpenHouseAttendeeFromContact,
  attachOpenHouseSourceAttribution,
  notifyAssignedAgentForOpenHouseLead,
  generateOpenHouseFollowupNextAction,
  type OpenHouseCheckInInput,
} from "@/lib/kernel/open-house"

/** WAVE 155 (lane 155R12): ONE action-ledger receipt per user-initiated write, through the one helper (lib/kernel/action-ledger.ts
 *  ledgerSessionAction) with NO key — recording only, so a second save runs again and leaves a second receipt. Tenant and actor are
 *  the SESSION's (each caller resolves them). The helper answers `{ success, error }` WITHOUT running only when it refused the
 *  claim; callers here read their own result shape, so only that refusal maps through `refused` — a run's value is returned as is.
 *  A caller with NO tenant (platform staff) has no valid receipt row: never invented (CLAUDE.md §4) — it runs exactly as before. */
async function withReceipt<T, R>(rc: { brokerageId: string | null; userId: string; agentId?: string | null; action: string; subject: { type: string; id?: string | null; ref?: string | null }; riskClass: string; detail?: Record<string, unknown> }, run: () => Promise<T>, refused: (error: string) => R): Promise<T | R> {
  if (!rc.brokerageId) return run()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const out = await ledgerSessionAction({ brokerageId: rc.brokerageId, action: rc.action, actor: { type: "user", userId: rc.userId, agentId: rc.agentId ?? null }, subject: rc.subject, riskClass: rc.riskClass, reasonCode: "HUMAN_REQUESTED", detail: rc.detail ?? null }, () => { ran = true; return run() })
  return ran ? out as T : refused((out as { error?: string }).error ?? "The action was not recorded, so it did not run.")
}

// ═════════════════════════════════════════════════════════════════════════════
// ACTOR + EVENT SCOPE
// ═════════════════════════════════════════════════════════════════════════════

interface OpenHouseScope {
  /** agents.id of the signed-in actor. */
  actingAgentId: string
  /** users.id of the signed-in actor (the action-ledger receipt's actor — agents.id and users.id are disjoint). */
  actingUserId: string
  /** The brokerage the actor belongs to. Every write below is stamped with it. */
  brokerageId: string
  /** agents.id of the agent the event is assigned to; falls back to the actor. */
  assignedAgentId: string
  /** listings.id for the event, used as the follow-up's property reference. */
  listingId: string | null
}

/**
 * Resolves the acting agent AND proves the open house belongs to their tenant.
 *
 * Returns a discriminated result rather than throwing: these are server actions
 * called from a client component, and the surface has to be able to render the
 * refusal rather than a generic crash.
 */
async function resolveOpenHouseScope(
  openHouseId: string,
): Promise<{ ok: true; scope: OpenHouseScope } | { ok: false; error: string }> {
  if (!openHouseId) return { ok: false, error: "An open house id is required." }

  const ctx = await getStaffAgentContext()
  if (!ctx.isAuthenticated) return { ok: false, error: "Not authenticated." }
  if (!ctx.brokerageId) return { ok: false, error: "Your sign-in has no brokerage attached." }
  if (!ctx.agentId) {
    return {
      ok: false,
      error: "Your sign-in has no agent profile, so an open house check-in cannot be attributed.",
    }
  }

  const service = createServiceClient()
  // TENANT: service-role bypasses RLS, so the brokerage equality check below is
  // the boundary. It is deliberately next to the query that fetches the row.
  const { data: event, error: eventErr } = await service
    .from("open_house_events")
    .select("id, brokerage_id, agent_id, listing_id")
    .eq("id", openHouseId)
    .maybeSingle()

  if (eventErr) return { ok: false, error: `Open house lookup failed: ${eventErr.message}` }
  if (!event) return { ok: false, error: "Open house not found." }
  if (event.brokerage_id !== ctx.brokerageId) {
    return { ok: false, error: "This open house belongs to another brokerage." }
  }

  return {
    ok: true,
    scope: {
      actingAgentId: ctx.agentId,
      actingUserId: ctx.userId,
      brokerageId: ctx.brokerageId,
      // open_house_events.agent_id FKs agents(id), same class as ctx.agentId, so
      // this is a preference between two agents ids — never a class hop.
      assignedAgentId: (event.agent_id as string | null) ?? ctx.agentId,
      listingId: (event.listing_id as string | null) ?? null,
    },
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// EXPORTED SERVER ACTIONS — one per kernel command
// ═════════════════════════════════════════════════════════════════════════════

export async function resolveOrCreateOpenHouseContactAction(input: {
  open_house_id: string
  first_name: string
  last_name?: string
  email?: string
  phone?: string
}) {
  const scoped = await resolveOpenHouseScope(input.open_house_id)
  if (!scoped.ok) return { success: false as const, contact_id: null, was_created: false, error: scoped.error }

  return resolveOrCreateOpenHouseContact({
    brokerage_id: scoped.scope.brokerageId,
    agent_id: scoped.scope.assignedAgentId,
    first_name: input.first_name,
    last_name: input.last_name,
    email: input.email,
    phone: input.phone,
    open_house_id: input.open_house_id,
  })
}

export async function createOpenHouseAttendeeFromContactAction(input: {
  open_house_id: string
  contact_id: string
  first_name: string
  last_name?: string
  email?: string
  phone?: string
  check_in_method?: string
  interest_level?: number
  notes?: string
  /** The walk-in form's box, ticked by STAFF — the kernel records it as the signed-in staff member's ATTESTATION (wave 159), never
   *  as the visitor's consent. Without it the kernel records the attendance but retains no phone number on the check-in. */
  tcpa_consent?: boolean
}) {
  const scoped = await resolveOpenHouseScope(input.open_house_id)
  if (!scoped.ok) return { success: false as const, attendee_id: null, error: scoped.error }

  return withReceipt({ brokerageId: scoped.scope.brokerageId, userId: scoped.scope.actingUserId, agentId: scoped.scope.actingAgentId, action: "open_house.attendee.create", subject: { type: "contact", id: input.contact_id }, riskClass: "LOW_RISK_WRITE", detail: { open_house_id: input.open_house_id, consent_attested_by_staff: !!input.tcpa_consent } }, () => createOpenHouseAttendeeFromContact({
    open_house_id: input.open_house_id,
    contact_id: input.contact_id,
    brokerage_id: scoped.scope.brokerageId,
    first_name: input.first_name,
    last_name: input.last_name,
    email: input.email,
    phone: input.phone,
    check_in_method: input.check_in_method,
    interest_level: input.interest_level,
    notes: input.notes,
    tcpa_consent: input.tcpa_consent,
    // The attesting seat is the SESSION's (CLAUDE.md §4) — never a body field.
    attested_by_user_id: scoped.scope.actingUserId,
  }), (error) => ({ success: false as const, error }))
}

export async function attachOpenHouseSourceAttributionAction(input: {
  open_house_id: string
  contact_id: string
  attendee_id: string
}) {
  const scoped = await resolveOpenHouseScope(input.open_house_id)
  if (!scoped.ok) return { success: false as const, error: scoped.error }

  return attachOpenHouseSourceAttribution({
    contact_id: input.contact_id,
    open_house_id: input.open_house_id,
    attendee_id: input.attendee_id,
    brokerage_id: scoped.scope.brokerageId,
    agent_id: scoped.scope.assignedAgentId,
  })
}

export async function notifyAssignedAgentForOpenHouseLeadAction(input: {
  open_house_id: string
  contact_id: string
  attendee_id: string
  first_name: string
  email?: string
  interest_level?: number
}) {
  const scoped = await resolveOpenHouseScope(input.open_house_id)
  if (!scoped.ok) return { success: false as const, error: scoped.error }

  return withReceipt({ brokerageId: scoped.scope.brokerageId, userId: scoped.scope.actingUserId, agentId: scoped.scope.actingAgentId, action: "open_house.lead.notify_agent", subject: { type: "contact", id: input.contact_id }, riskClass: "COMMUNICATION", detail: { open_house_id: input.open_house_id, attendee_id: input.attendee_id } }, () => notifyAssignedAgentForOpenHouseLead({
    contact_id: input.contact_id,
    attendee_id: input.attendee_id,
    agent_id: scoped.scope.assignedAgentId,
    brokerage_id: scoped.scope.brokerageId,
    open_house_id: input.open_house_id,
    first_name: input.first_name,
    email: input.email,
    interest_level: input.interest_level ?? 3,
  }), (error) => ({ success: false as const, error }))
}

export async function generateOpenHouseFollowupNextActionAction(input: {
  open_house_id: string
  contact_id: string
  attendee_id: string
  first_name: string
  interest_level?: number
  property_id?: string
}) {
  const scoped = await resolveOpenHouseScope(input.open_house_id)
  if (!scoped.ok) return { success: false as const, error: scoped.error }

  return withReceipt({ brokerageId: scoped.scope.brokerageId, userId: scoped.scope.actingUserId, agentId: scoped.scope.actingAgentId, action: "open_house.followup.generate", subject: { type: "contact", id: input.contact_id }, riskClass: "LOW_RISK_WRITE", detail: { open_house_id: input.open_house_id, attendee_id: input.attendee_id } }, () => generateOpenHouseFollowupNextAction({
    contact_id: input.contact_id,
    attendee_id: input.attendee_id,
    open_house_id: input.open_house_id,
    // The event already knows its listing; the caller does not have to.
    property_id: input.property_id ?? scoped.scope.listingId ?? undefined,
    first_name: input.first_name,
    interest_level: input.interest_level ?? 3,
    agent_id: scoped.scope.assignedAgentId,
    brokerage_id: scoped.scope.brokerageId,
  }), (error) => ({ success: false as const, error }))
}

/**
 * Convenience wrapper: complete end-to-end open house check-in flow
 *
 * This orchestrates all 5 kernel commands in order:
 * 1. Resolve or create contact
 * 2. Create attendee record
 * 3. Attach source attribution
 * 4. Notify assigned agent
 * 5. Generate follow-up next action
 *
 * SIGNATURE IS DELIBERATELY UNCHANGED — it has two server-side callers
 * (app/actions/open-house-automation.ts and app/api/open-house/convert-attendee)
 * that pass ids they have already resolved.
 *
 * WHAT DID CHANGE: both of those callers pass `agent_id: user.id`, a USERS id,
 * into a parameter every downstream write treats as an AGENTS id
 * (contacts.agent_id and ai_autopilot_actions.agent_id both FK agents(id)).
 * Zero agents rows share an id with a users row in this database, so that was a
 * guaranteed foreign-key rejection on every call — the check-in reported the
 * failure of step 1 and never got further. normaliseAgentId below accepts either
 * class and resolves a users id through the canonical resolver, refusing when
 * the user has no agents row rather than substituting the id it was handed.
 */
async function normaliseAgentId(
  candidateAgentId: string,
  brokerageId: string,
): Promise<{ ok: true; agentId: string } | { ok: false; error: string }> {
  if (!candidateAgentId) return { ok: false, error: "agent_id is required" }
  const service = createServiceClient()

  const { data: agentRow, error: agentErr } = await service
    .from("agents")
    .select("id")
    .eq("id", candidateAgentId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (agentErr) return { ok: false, error: `Agent lookup failed: ${agentErr.message}` }
  if (agentRow?.id) return { ok: true, agentId: agentRow.id }

  const resolved = await resolveUserIdToAgentRecord(candidateAgentId, brokerageId)
  if (resolved) return { ok: true, agentId: resolved }

  return {
    ok: false,
    error:
      "The acting user has no agent profile in this brokerage, so an open house check-in cannot be attributed to them.",
  }
}

// Typed by the kernel's own contract (§6, 2026-08-31, lane M4): this signature
// used to respell OpenHouseCheckInInput field-for-field inline, leaving the
// exported contract type with no reader and this copy free to drift from it.
export async function completeOpenHouseCheckInAction(input: OpenHouseCheckInInput): Promise<{
  success: boolean
  attendee_id?: string
  contact_id?: string
  next_action_id?: string
  message?: string
  error?: string
}> {
  try {
    if (!input.brokerage_id) {
      return { success: false, error: "brokerage_id is required — an untenanted check-in is a cross-tenant leak." }
    }
    // TENANT FROM THE SESSION (wave 147, lane 147F — CLAUDE.md §4). This is a "use server" export, so it is a public
    // endpoint — and it trusted the body's brokerage_id + agent_id on a service client (the IDOR shape: anyone could file
    // contacts and attendees into any tenant's open house). It now runs the SAME gate as its five sibling actions
    // (resolveOpenHouseScope: signed-in agent + the open house belongs to their brokerage); a body brokerage that disagrees
    // is refused, never used.
    const scoped = await resolveOpenHouseScope(input.open_house_id)
    if (!scoped.ok) return { success: false, error: scoped.error }
    // The ONE claimed-tenant decision (lib/platform/acting-context.ts decideClaimedTenant — CLAUDE.md §6), never a copy.
    const claim = decideClaimedTenant({ actingBrokerageId: scoped.scope.brokerageId, claimedBrokerageId: input.brokerage_id })
    if (!claim.ok) return { success: false, error: "This open house belongs to another brokerage." }

    const normalised = await normaliseAgentId(input.agent_id, claim.brokerageId)
    if (!normalised.ok) return { success: false, error: normalised.error }
    const agentId = normalised.agentId

    // Step 1: Resolve or create contact
    const contactResult = await resolveOrCreateOpenHouseContact({
      brokerage_id: input.brokerage_id,
      agent_id: agentId,
      first_name: input.first_name,
      last_name: input.last_name,
      email: input.email,
      phone: input.phone,
      open_house_id: input.open_house_id,
    })

    if (!contactResult.success || !contactResult.contact_id) {
      return {
        success: false,
        error: `Failed to resolve or create contact: ${contactResult.error}`,
      }
    }

    const contactId = contactResult.contact_id

    // Step 2: Create attendee record
    const attendeeResult = await createOpenHouseAttendeeFromContact({
      open_house_id: input.open_house_id,
      contact_id: contactId,
      brokerage_id: input.brokerage_id,
      first_name: input.first_name,
      last_name: input.last_name,
      email: input.email,
      phone: input.phone,
      check_in_method: input.check_in_method,
      interest_level: input.interest_level,
      notes: input.notes,
    })

    if (!attendeeResult.success || !attendeeResult.attendee_id) {
      return {
        success: false,
        contact_id: contactId,
        error: `Failed to create attendee: ${attendeeResult.error}`,
      }
    }

    const attendeeId = attendeeResult.attendee_id

    // (Step 2's writer, lib/kernel/open-house.ts createOpenHouseAttendeeFromContact, links the contact + attendee to the
    //  person record — wave 147, lane 147F.)

    // Step 3: Attach source attribution
    const attributionResult = await attachOpenHouseSourceAttribution({
      contact_id: contactId,
      open_house_id: input.open_house_id,
      attendee_id: attendeeId,
      brokerage_id: input.brokerage_id,
      agent_id: agentId,
    })

    // Step 4: Notify assigned agent
    const notifyResult = await notifyAssignedAgentForOpenHouseLead({
      contact_id: contactId,
      attendee_id: attendeeId,
      agent_id: agentId,
      brokerage_id: input.brokerage_id,
      open_house_id: input.open_house_id,
      first_name: input.first_name,
      email: input.email,
      interest_level: input.interest_level ?? 3,
    })

    // Step 5: Generate follow-up next action
    const followupResult = await generateOpenHouseFollowupNextAction({
      contact_id: contactId,
      attendee_id: attendeeId,
      open_house_id: input.open_house_id,
      property_id: input.property_id,
      first_name: input.first_name,
      interest_level: input.interest_level ?? 3,
      agent_id: agentId,
      brokerage_id: input.brokerage_id,
    })

    // The person IS checked in once steps 1-2 land, so this stays a success —
    // but the enrichment steps are no longer discarded. A caller that reports
    // "check-in complete" while the follow-up silently failed to schedule is
    // exactly the optimistic-success failure this rail is being fixed for.
    const degraded = [
      attributionResult.success ? null : `attribution: ${attributionResult.error}`,
      notifyResult.success ? null : `agent notification: ${notifyResult.error}`,
      followupResult.success ? null : `follow-up: ${followupResult.error}`,
    ].filter((m): m is string => Boolean(m))

    return {
      success: true,
      attendee_id: attendeeId,
      contact_id: contactId,
      next_action_id: followupResult.success ? followupResult.next_action_id : undefined,
      message: followupResult.message || "Check-in complete. Follow-up scheduled.",
      error: degraded.length > 0 ? `Checked in, but ${degraded.join("; ")}` : undefined,
    }
  } catch (error: any) {
    console.error("[completeOpenHouseCheckInAction] Error:", error?.message)
    return {
      success: false,
      error: error?.message || "Unknown error during check-in",
    }
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// AUTOPILOT ACTION TRANSITIONS — the missing half of the state machine
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Marks an AI Autopilot suggestion done or skipped from the agent dashboard.
 *
 * WHY (§1, 2026-09-01): ai_autopilot_actions rows are born 'pending'
 * (lib/kernel/open-house.ts inserts) and the agent dashboard feed reads
 * .eq("status","pending") (app/dashboard/agent/page.tsx) — but the only
 * transition writer was the admin Command Center (lib/kernel/approval-sources.ts
 * agent_followup: approve → executed, reject → skipped). The AGENT surface that
 * renders the suggestions had no way to clear them, so an agent's feed could
 * only grow. This is the minimal transition on that surface, speaking the same
 * vocabulary the Command Center writes and the live CHECK admits
 * (pending | executed | skipped | cancelled — scripts/check-vocabularies.ts).
 *
 * Identity: ai_autopilot_actions.agent_id FKs agents(id); ctx.agentId is that
 * class (see the header note). Tenant + ownership ride the UPDATE predicate,
 * and the write is verified by counting what came back (§3): an UPDATE that
 * matches nothing resolves cleanly, and here zero rows means the gate refused
 * (wrong tenant, not the agent's row, or already transitioned) — which must
 * surface as a refusal, not render as "done".
 */
export async function resolveAutopilotActionStatus(input: {
  actionId: string
  outcome: "executed" | "skipped"
}): Promise<{ success: boolean; error?: string }> {
  if (!input?.actionId) return { success: false, error: "An action id is required." }
  if (input.outcome !== "executed" && input.outcome !== "skipped") {
    return { success: false, error: "Outcome must be 'executed' or 'skipped'." }
  }

  const ctx = await getStaffAgentContext()
  if (!ctx.isAuthenticated) return { success: false, error: "Not authenticated." }
  if (!ctx.brokerageId) return { success: false, error: "Your sign-in has no brokerage attached." }
  if (!ctx.agentId) return { success: false, error: "Your sign-in has no agent profile." }

  const service = createServiceClient()
  return withReceipt({ brokerageId: ctx.brokerageId, userId: ctx.userId, agentId: ctx.agentId, action: "open_house.autopilot_action.resolve", subject: { type: "ai_autopilot_action", id: input.actionId }, riskClass: "LOW_RISK_WRITE", detail: { outcome: input.outcome } }, async () => {
  const { data: updated, error } = await service
    .from("ai_autopilot_actions")
    .update({ status: input.outcome, executed_at: new Date().toISOString() })
    .eq("id", input.actionId)
    .eq("brokerage_id", ctx.brokerageId)
    .eq("agent_id", ctx.agentId)
    .eq("status", "pending")
    .select("id")

  if (error) return { success: false, error: error.message }
  if (!updated || updated.length === 0) {
    return { success: false, error: "Suggestion not found, not yours, or already resolved." }
  }
  return { success: true }
  }, (error) => ({ success: false as const, error }))
}
