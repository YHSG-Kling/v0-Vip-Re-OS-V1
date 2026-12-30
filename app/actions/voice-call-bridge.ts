"use server"

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { isValidUUID } from "@/lib/validations"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { getStaffAgentContext } from "@/lib/auth/require-caller"
import { priceImprovementLabel } from "@/lib/listings/price-improvement-label"
// TOMBSTONE (dead-import tranche): `callConnector` was imported here and never
// called. Every outbound provider request on this lane already goes through the
// voice chokepoint one layer down — lib/voice/twilio-outbound.ts
// (placeWhisperBridgeCall and placeOutboundAiCall, both dynamically imported
// below). A direct call from here would have been a second Twilio door with
// none of their gates, tenant connection or ledger.
// TOMBSTONE (wave 159, 159E1 — bridge-call P0): the `placeCall` import from
// lib/providers/messaging is gone with the bridge body that used it; SURVIVOR
// lib/voice/twilio-outbound.ts placeWhisperBridgeCall.

/**
 * Call Whisper Bridge & AI Voice Outreach (Twilio-native)
 * - Initiates agent calls with AI-powered context whispers
 * - Triggers autonomous AI voice outreach to hot leads
 *
 * SECURITY: every entry point derives agent/brokerage from the authenticated
 * session. Caller-supplied agentId values are ignored. Contact lookups verify
 * brokerage ownership before any mutation.
 */

// Initiate whisper bridge: Calls agent first, whispers context, then connects to contact.
// WAVE 159 (159E1 — bridge-call P0, review R-04): this door now only resolves WHO is asking from the SESSION and hands the
// request to the voice chokepoint (lib/voice/twilio-outbound.ts placeWhisperBridgeCall), which reads the contact in the
// session tenant, requires the caller to reach it, rings only a VERIFIED line of the session user's own, judges the CONSUMER
// by the ONE gate stack, dials on the tenant's own connection and number, and ledgers every attempt. A body-supplied
// `agentId` (or any number) is never read. The answer comes back in words for the agent.
export async function initiateWhisperBridge(params: {
  contactId: string
  /** ignored — the agent leg is always the SESSION user's own verified line */
  agentId?: string
  context: string // e.g., "viewing 123 Main St 3 times this week"
  /** The agent confirmed the stop-request warning (blockReason "stop_warning_required"). */
  acknowledgedStop?: boolean
}): Promise<{ success: true; callSid: string } | { success: false; error: string; blocked?: boolean; blockReason?: string }> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId || !ctx.userId) {
    return { success: false, error: "Sign in to place a call." }
  }
  // Impersonation is a support-investigation tool (CLAUDE.md §5): an investigator never rings a consumer as someone else.
  if (ctx.isImpersonating) {
    return { success: false, error: "Calls cannot be placed while viewing as another user — nothing was dialed.", blocked: true, blockReason: "impersonation" }
  }
  if (!isValidUUID(params?.contactId)) {
    return { success: false, error: "Invalid contact ID" }
  }
  try {
    const { placeWhisperBridgeCall } = await import("@/lib/voice/twilio-outbound")
    const placed = await placeWhisperBridgeCall(createServiceClient(), {
      viewer: { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType ?? null, agentId: ctx.agentId ?? null },
      targetId: params.contactId,
      context: String(params.context ?? ""),
      acknowledgedStop: params.acknowledgedStop === true,
    })
    if (!placed.ok) return { success: false, error: placed.error, ...(placed.blocked ? { blocked: true, blockReason: placed.blockReason } : {}) }
    return { success: true, callSid: placed.callSid }
  } catch (error: any) {
    console.error("[Whisper Bridge] Error:", error?.message ?? error)
    return { success: false, error: "Something went wrong and the call could not be confirmed — check the call history before trying again." }
  }
}

// TOMBSTONE (§1.3, lane L4 2026-08-31) — `updateWhisperBridgeStatus` moved to
// lib/voice/whisper-bridge-status.ts:updateWhisperBridgeStatus (SURVIVOR),
// invoked from its ONLY caller, the Twilio status callback
// (app/api/twiml/whisper-bridge/route.ts POST).
// WHAT WAS BROKEN: the export lived here gated on getAgentContext(), but a
// provider webhook carries no user session, so the gate refused EVERY real
// invocation with { success: false, error: "Unauthorized" } — and the route
// never read the resolved refusal, so voice_calls.status was never once
// updated from the whisper bridge. A repo-wide census (stripped source) found
// no importer besides that route, so there is no session-gated half to keep:
// the webhook half authenticates as a WEBHOOK (verified Twilio signature →
// service client → tenant resolved from the voice_calls row that
// initiateWhisperBridge above keys by vendor_call_id), the same pattern the
// route's agent_heard stamp already rides. In a "use server" file every
// export is a public HTTP endpoint, which is why the ungated version could
// not simply stay here.

// Trigger the AI voice call for hot leads (Twilio-native lane)
export async function triggerAiVoiceCall(params: {
  contactId: string
  triggerEvent: string // behavioral_spike, hot_lead_score, showing_reminder, price_reduction_alert
  customMessage?: string
}) {
  const { contactId, triggerEvent, customMessage } = params

  const ctx = await getStaffAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }

  if (!isValidUUID(contactId)) {
    return { success: false, error: "Invalid contact ID" }
  }

  const svc = createServiceClient()
  const supabase = await createClient()

  try {
    // Verify the contact belongs to this brokerage
    const { data: contactBroker } = await svc
      .from("contacts")
      .select("brokerage_id")
      .eq("id", contactId)
      .maybeSingle()
    if (!contactBroker || contactBroker.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Forbidden" }
    }

    // Get contact details
    const { data: contact } = await supabase
      .from("contacts")
      .select("first_name, last_name, phone, budget_max, buyer_stage")
      .eq("id", contactId)
      .single()

    if (!contact) {
      return { success: false, error: "Contact not found" }
    }

    if (!contact.phone) {
      return { success: false, error: "Contact phone number not found" }
    }

    // Generate context-aware first message
    let firstMessage = customMessage
    if (!firstMessage) {
      switch (triggerEvent) {
        case "behavioral_spike":
          firstMessage = `Hi ${contact.first_name}, I noticed you've been looking closely at properties in your area. I'm the AI assistant for your agent. Would you like to schedule a showing this weekend?`
          break
        case "hot_lead_score":
          firstMessage = `Hi ${contact.first_name}, your agent wanted me to reach out. I see you're actively searching. Can I help schedule some showings for you?`
          break
        case "showing_reminder":
          firstMessage = `Hi ${contact.first_name}, just calling to confirm your showing tomorrow. Are we still good for the scheduled time?`
          break
        // RENDER BOUNDARY (§6) — `price_reduction_alert` is the internal trigger
        // name and stays; the sentence is SPOKEN to the contact, so it takes the
        // public word.
        case "price_reduction_alert":
          firstMessage = `Hi ${contact.first_name}, great news! A property you viewed just had a ${priceImprovementLabel("sentence")}. Want to schedule another look?`
          break
        default:
          firstMessage = `Hi ${contact.first_name}, I'm the AI assistant for your real estate agent. How can I help you today?`
      }
    }

    // Place the outbound AI call on the TWILIO-NATIVE lane (owner: "no longer vapi").
    // TCPA + vendor-budget gates run inside placeOutboundAiCall; the tenant's own
    // number is the caller ID; the voice_calls row IS the turn session (billed via
    // the usage_logs rail on the status callback). The former Vapi path is retired.
    const { placeOutboundAiCall } = await import("@/lib/voice/twilio-outbound")
    const placed = await placeOutboundAiCall(svc, {
      toNumber: contact.phone,
      contactId,
      brokerageId: ctx.brokerageId,
      agentUserId: ctx.userId ?? null,
      initiatedBy: ctx.userId ?? null,
      objective: `Hot-lead outreach (${triggerEvent}): reconnect, learn where they are, and offer to help or book time.`,
      contactName: contact.first_name,
      firstMessage: firstMessage ?? null,
      // WHY (wave 100A): a signed-in staff member started this dial (initiatedBy = the session user).
      ledger: { reasonCode: "HUMAN_REQUESTED", reasonDetail: `hot-lead outreach (${triggerEvent})` },
    })
    if (!placed.ok) {
      return { success: false, error: placed.error, blocked: (placed as any).blocked }
    }

    // Activity trail (engine-agnostic).
    if (ctx.agentId) {
      // The record that an AI voice call was placed to this contact.
      const { error: voiceActivityError } = await supabase.from("activities").insert({
        agent_id: ctx.agentId,
        brokerage_id: contactBroker.brokerage_id,
        contact_id: contactId,
        entity_type: "contact",
        activity_type: "ai_voice_initiated",
        title: `AI voice call initiated: ${triggerEvent}`,
        description: `Twilio AI call ${placed.callSid} initiated from trigger ${triggerEvent}`,
        metadata: { call_sid: placed.callSid, trigger_event: triggerEvent },
        status: "completed",
      })
      if (voiceActivityError) {
        console.error("[voiceCallBridge] ai_voice_initiated activity REJECTED — the call is live but unrecorded:", voiceActivityError.message)
      }
    }

    return { success: true, callId: placed.callSid, status: "initiated" }
  } catch (error: any) {
    console.error("[AI Voice] Error:", error)
    return { success: false, error: error.message }
  }
}

// Get whisper bridge call history
// TOMBSTONE (§1 keep-one, lane E2 2026-08-28) — `getWhisperBridgeCalls`
// deleted. SURVIVORS: the voice dashboard's own tenant-scoped voice_calls
// reads (app/dashboard/voice/page.tsx:75-82 → VoiceCallHistoryTable, plus the
// mobile voice page's Recent Calls) for the call history, and
// app/dashboard/voice/review/[callId]/page.tsx:152 for the
// call_whisper_logs whisper text. This twin duplicated the same ledger read
// behind an action nothing called; a stripped-source census found zero
// callers outside the app/actions/index.ts barrel, which itself has zero
// importers.

// AI voice-call history is served from voice_calls (the single ledger) via
// getWhisperBridgeCalls and the voice dashboards — the legacy getVapiVoiceCalls
// reader retired with the vapi_voice_calls table.
