"use server"

/**
 * app/actions/inbox.ts
 * Server Action wrappers for the universal inbox kernel commands.
 *
 * Pattern:
 *   1. Authenticate via createClient() (user-scoped, RLS enforced)
 *   2. Resolve brokerageId + role from DB
 *   3. Build ActorContext
 *   4. Call kernel command (lib/kernel/communications.ts)
 *   5. Return plain serializable result
 *
 * Import from this file — never from lib/kernel/communications directly in client components.
 *
 * ─── TOMBSTONE (orphan doctrine §1.1, lane BT 2026-08-27) ────────────────────
 * app/api/inbox/messages/route.ts DELETED. It was a session-gated HTTP door
 * (GET load / POST reply) onto the same two kernel commands, with ZERO callers:
 * no mention of "/api/inbox/messages" anywhere in first-party source (verified
 * on comment-stripped source, positive-controlled finder), no secret lane for an
 * out-of-process caller (cookie session only — unlike /api/errors/collect,
 * which stays for exactly that reason), and no vercel.json / CRON_REGISTRY /
 * provider-console shape. SURVIVOR: getInboxMessages / sendInboxMessage in THIS
 * file — a strict superset of the deleted handlers (adds leadId/party filters
 * and the agents-table brokerage_id fallback the route lacked), wired to
 * app/dashboard/communications/inbox/InboxClient.tsx.
 */

import { createClient } from "@/lib/supabase/server"
import { requireCaller, requireStaffCaller } from "@/lib/auth/require-caller"
import { isCrmContactStaff } from "@/lib/auth/crm-contact-staff"
import { buildActorContext } from "@/lib/kernel/actor-context"
import {
  loadUniversalInbox,
  sendInboxReply,
} from "@/lib/kernel/communications"
// NOTE: This file is a "use server" module — it may ONLY export async
// functions. All inbox types/interfaces live in ./inbox-types and are
// imported here as type-only imports. Consumers that need these types should
// import them from "@/app/actions/inbox-types" (or directly from
// "@/lib/kernel/communications"), never from this module.
import type {
  InboxChannel,
  InboxMessageRow,
  InboxThread,
  GetInboxMessagesParams,
  SendInboxMessageParams,
  ForceComplianceOverrideParams,
} from "@/app/actions/inbox-types"

// GetInboxMessagesParams.channel is a raw string (it comes straight off a query
// string on the API route). Narrow it to a valid InboxChannel before passing it
// to the kernel; anything unrecognized falls back to the "all" lane.
const INBOX_CHANNELS: readonly InboxChannel[] = [
  "all", "sms", "email", "voice", "portal", "chat", "ai", "vendor",
]
function toInboxChannel(value: string | undefined): InboxChannel {
  return value && (INBOX_CHANNELS as readonly string[]).includes(value)
    ? (value as InboxChannel)
    : "all"
}

// ─── RESOLVE ACTOR CONTEXT (shared util) ─────────────────────────────────────

async function resolveActorContext() {
  const supabase = await createClient()

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser()

  if (authErr || !user) {
    throw new Error("Unauthorized")
  }

  const { data: userData } = await supabase
    .from("users")
    .select("brokerage_id, user_type")
    .eq("id", user.id)
    .maybeSingle()

  // Fall back to agents table if users row has no brokerage_id
  let brokerageId = userData?.brokerage_id ?? ""
  const role = userData?.user_type ?? "agent"

  if (!brokerageId) {
    const { data: agentRow } = await supabase
      .from("agents")
      .select("brokerage_id")
      .eq("user_id", user.id)
      .maybeSingle()
    brokerageId = agentRow?.brokerage_id ?? ""
  }

  return buildActorContext({ userId: user.id, brokerageId, role })
}

// ─── ACTION: getInboxMessages ─────────────────────────────────────────────────

export async function getInboxMessages(params: GetInboxMessagesParams = {}): Promise<{
  success: boolean
  messages?: InboxMessageRow[]
  threads?: InboxThread[]
  totalUnread?: number
  error?: string
}> {
  try {
    const actorContext = await resolveActorContext()

    const result = await loadUniversalInbox({
      actorContext,
      channel: toInboxChannel(params.channel),
      contactId: params.contactId,
      unreadOnly: params.unreadOnly ?? false,
      limit: params.limit ?? 50,
      leadId: params.leadId,
      party: params.party,
    })

    if (!result.success || !result.data) {
      return { success: false, error: result.error ?? "Failed to load inbox" }
    }

    return {
      success: true,
      messages: result.data.messages,
      threads: result.data.threads,
      totalUnread: result.data.totalUnread,
    }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to load inbox",
    }
  }
}

// ─── ACTION: sendInboxMessage ─────────────────────────────────────────────────

export async function sendInboxMessage(params: SendInboxMessageParams): Promise<{
  success: boolean
  messageId?: string
  error?: string
}> {
  try {
    // WAVE 159 (lane 159F3, R2B-03): REACH OVER THIS CONTACT before anything is sent. The send ran on the session client, and the
    // contacts SELECT policies admit a coordinator and an office broker tenant-wide (and the compliance officer reads the tenant),
    // so any of them could e-mail or text ANY contact of the brokerage from the inbox. The ONE contact rule decides
    // (lib/auth/contact-access.ts assertCanActOnContact, write intent: the contact's agent, their team lead, their office's
    // broker, the owner of record, an assigned coordinator; a read-only act-as grant refused). The compliance officer reviews
    // conversations and never replies as the brokerage; non-acting platform staff do not either. The consent and suppression
    // gates run after this, unchanged (lib/kernel/communications.ts sendInboxReply → evaluateOutboundEligibility, whose stage 1
    // reads the suppression list BEFORE either e-mail lane — the agent's own mailbox included).
    const { assertCanActOnContact } = await import("@/lib/auth/contact-access")
    const access = await assertCanActOnContact(params.contactId, { intent: "write" })
    if (!access.ok) {
      return { success: false, error: `This message was not sent: ${access.error}. Only the contact's agent, their team lead or their broker can message this contact.` }
    }
    if (access.basis === "compliance_review" || access.basis === "platform_staff_read") {
      return { success: false, error: "This message was not sent: a compliance officer reviews conversations — the contact's agent or their broker replies." }
    }

    const actorContext = await resolveActorContext()

    const result = await sendInboxReply({
      actorContext,
      contactId: params.contactId,
      body: params.body,
      channel: params.channel,
    })

    return result
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to send message",
    }
  }
}

// ─── ACTION: forceComplianceOverrideAndSend ─────────────────────────────────
//
// Broker / admin / compliance bypass for the 6-rules compliance gate. When
// an outbound message is blocked by evaluateOutbound (brand voice, fair
// housing wording, them-first ratio, etc.), an elevated user_type can
// force-send with a written reason. Every override writes a
// compliance_events audit row.
//
// Authority: requireOverrideActor restricts to broker / broker_admin /
// admin / superadmin / compliance_officer / compliance_manager and
// enforces a minimum 10-character reason.
//
// Hard legal stops (CANNOT be overridden):
//   - dnc_status = true   (contact has explicitly opted out)
//   - tcpa_consent != true for sms/email channels
// These remain enforced because they're legal boundaries, not gating
// suggestions. The override only bypasses brand voice / them-first /
// fair-housing-wording gates.

export async function forceComplianceOverrideAndSend(
  params: ForceComplianceOverrideParams,
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  let overrideCtx
  try {
    const { requireOverrideActor } = await import("@/lib/kernel/portal-auth")
    overrideCtx = await requireOverrideActor(params.overrideReason)
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Override authorization failed",
    }
  }

  const supabase = await createClient()

  const { data: contact, error: contactErr } = await supabase
    .from("contacts")
    .select("id, first_name, last_name, email, phone, brokerage_id, agent_id, dnc_status, tcpa_consent")
    .eq("id", params.contactId)
    .eq("brokerage_id", overrideCtx.brokerageId)
    .maybeSingle()

  if (contactErr) {
    return { success: false, error: "The contact could not be read, so nothing was sent." }
  }
  if (!contact) {
    return { success: false, error: "Contact not found in your brokerage" }
  }

  // WAVE 159 (lane 159A3, audit row lib/kernel/portal-auth.ts requireOverrideActor:474): the override gate names WHO may
  // override (a seat list) and carries no record, so a broker scoped to one office forced a blocked message out to another
  // office's client. The record is here: the overrider's REACH over the contact's agent is asked through the ONE rule
  // (lib/auth/agent-work-oversight.ts assertOverseesAgentWork — the compliance officer is tenant-wide, as the override intends)
  // before anything is evaluated or sent. A refused read refuses (fail closed).
  {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
    const reach = await assertOverseesAgentWork(createServiceClient() as never, { userId: overrideCtx.userId, brokerageId: overrideCtx.brokerageId, userType: overrideCtx.userType }, { agentId: (contact as { agent_id?: string | null }).agent_id ?? null }, "contact")
    if (!reach.ok) return { success: false, error: reach.error }
  }

  if (contact.dnc_status === true) {
    return {
      success: false,
      error: "Cannot override DNC — contact has explicitly opted out. This is a legal boundary, not a compliance suggestion.",
    }
  }
  // Wave 159 (159E1, G159-14 follow-up — addendum §J): a text also needs the evidence-backed answer the ONE TCPA gate enforces
  // (service client, the contact's own tenant) — the flag alone authorizes nothing. Fails closed.
  if (((params.channel === "sms" || params.channel === "email") && contact.tcpa_consent !== true)
    || (params.channel === "sms" && !(await (await import("@/lib/kernel/compliance/require-contact-consent")).phoneConsentEvidenced((await import("@/lib/supabase/service")).createServiceClient() as any, { brokerageId: contact.brokerage_id, contactId: contact.id, channel: "sms", phone: contact.phone ?? null })))) {
    return {
      success: false,
      error: `Cannot override TCPA — contact has not consented to ${params.channel.toUpperCase()} contact.`,
    }
  }

  // Capture the original violations for the audit row
  let originalViolations: string[] = []
  let originalBlockedReason: string | null = null
  try {
    const { evaluateOutbound } = await import("@/lib/kernel/compliance")
    const messageType =
      params.channel === "sms" ? "sms" :
      params.channel === "email" ? "email" : "in_app"
    const result = await evaluateOutbound({
      actorContext: {
        userId:      overrideCtx.userId,
        brokerageId: overrideCtx.brokerageId,
        role:        overrideCtx.userType as never,
      },
      journeyType: "buyer",
      persona:     "other",
      messageType: messageType as never,
      content:     params.body,
      contact:     contact as never,
    })
    originalViolations    = result.violations ?? []
    originalBlockedReason = result.blockedReason ?? null
  } catch {
    // non-fatal — write the audit row with what we have
  }

  // Audit row: allowed=false because the original gate failed, with the
  // OVERRIDE_REASON appended to violations + OVERRIDDEN prefix on
  // blocked_reason so compliance reports can filter for these.
  //
  // FAIL CLOSED (CLAUDE.md §4). This row was written with
  // `.then(() => null, () => null)` — a fair-housing / brand-voice gate being
  // BYPASSED by a broker, with its written reason, thrown on the floor. If the
  // record of the override cannot be written, the override does not happen: an
  // unrecorded compliance bypass is the one thing this action must never
  // produce. The send below is skipped by returning here.
  const { error: overrideAuditError } = await supabase
    .from("compliance_events")
    .insert({
      brokerage_id:   overrideCtx.brokerageId,
      actor_user_id:  overrideCtx.userId,
      actor_role:     overrideCtx.userType,
      entity_type:    "contact",
      entity_id:      params.contactId,
      message_type:   params.channel,
      gate_name:      "evaluateOutbound",
      allowed:        false,
      violations:     [
        ...originalViolations,
        `OVERRIDE_REASON: ${overrideCtx.reason}`,
      ],
      blocked_reason: originalBlockedReason
        ? `OVERRIDDEN: ${originalBlockedReason}`
        : `OVERRIDDEN by ${overrideCtx.userType}`,
    })

  if (overrideAuditError) {
    console.error(
      "[inbox] compliance override audit row REFUSED — refusing to send:",
      overrideAuditError.message,
    )
    return {
      success: false,
      error: "The compliance-override audit record could not be written, so the message was not sent. Nothing may bypass the gate without a record.",
    }
  }

  // Resolve agent_id for the insert (mirrors sendInboxReply)
  const { data: agentRow } = await supabase
    .from("agents")
    .select("id")
    .eq("user_id", overrideCtx.userId)
    .eq("brokerage_id", overrideCtx.brokerageId)
    .maybeSingle()
  const agentId = agentRow?.id ?? null

  const now = new Date().toISOString()
  if (params.channel === "portal" || params.channel === "chat") {
    const { data: msg, error } = await supabase
      .from("client_portal_messages")
      .insert({
        contact_id:   params.contactId,
        agent_id:     contact.agent_id ?? agentId,
        brokerage_id: overrideCtx.brokerageId,
        direction:    "agent_to_client",
        channel:      "portal",
        body:         params.body,
        read:         false,
        read_at:      null,
        created_at:   now,
        metadata:     { compliance_override: true, override_actor: overrideCtx.userId },
      })
      .select("id")
      .maybeSingle()
    if (error || !msg) {
      return { success: false, error: error?.message ?? "Failed to insert message" }
    }
    return { success: true, messageId: msg.id }
  }

  // sms / email path — messages table. conversation_id is NOT NULL (live
  // schema): resolve the thread first via the ONE canonical helper.
  const { ensureConversationForContact } = await import("@/lib/kernel/conversation-thread")
  const conversationId = await ensureConversationForContact(supabase, {
    contactId: params.contactId, brokerageId: overrideCtx.brokerageId, agentId,
  })
  if (!conversationId) return { success: false, error: "Could not resolve the conversation thread" }
  const { data: msg, error } = await supabase
    .from("messages")
    .insert({
      conversation_id: conversationId,
      contact_id:      params.contactId,
      agent_id:        agentId,
      brokerage_id:    overrideCtx.brokerageId,
      type:            params.channel,
      direction:       "outbound",
      body:            params.body,
      status:          "sent",
      created_at:      now,
      updated_at:      now,
    })
    .select("id")
    .maybeSingle()
  if (error || !msg) {
    return { success: false, error: error?.message ?? "Failed to insert message" }
  }
  return { success: true, messageId: msg.id }
}

// ─── ACTION: getLeadInboxThreads ──────────────────────────────────────────────
//
// The AI-ISA LEAD lane of the unified inbox. Leads are NOT contacts: the ISA
// nurtures them by email / direct mail (no phone or SMS before consent), and
// leads can call in. Their conversations surface as lead-keyed threads until
// positive intent converts the lead to a contact.

export async function getLeadInboxThreads(params: { limit?: number } = {}): Promise<{
  success: boolean
  threads?: InboxThread[]
  /** Wave 159 round Z (ZD3 phase 2): why this seat's lead threads could not be shown — an empty lane with this set was NOT checked. */
  leadLaneBlocked?: string | null
  error?: string
}> {
  try {
    const actorContext = await resolveActorContext()
    const result = await loadUniversalInbox({
      actorContext,
      channel: "all",
      party: "lead",
      limit: params.limit ?? 50,
    })
    if (!result.success || !result.data) {
      return { success: false, error: result.error ?? "Failed to load lead lane" }
    }
    return { success: true, threads: result.data.threads.filter((t) => t.party === "lead"), leadLaneBlocked: result.data.leadLaneBlocked ?? null }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to load lead lane" }
  }
}

// ─── ACTION: getLeadThreadMessages ────────────────────────────────────────────

export async function getLeadThreadMessages(params: { leadId: string }): Promise<{
  success: boolean
  messages?: InboxMessageRow[]
  error?: string
}> {
  try {
    const actorContext = await resolveActorContext()
    const result = await loadUniversalInbox({
      actorContext,
      channel: "all",
      leadId: params.leadId,
      limit: 100,
    })
    if (!result.success || !result.data) {
      return { success: false, error: result.error ?? "Failed to load lead conversation" }
    }
    // Wave 159 round Z (ZD3 phase 2): a lead outside this seat's visibility returns no rows — and a check that could not run says so.
    if (result.data.leadLaneBlocked) return { success: false, error: `This lead conversation cannot be shown: ${result.data.leadLaneBlocked}` }
    // Thread view reads oldest-first (kernel returns newest-first).
    return { success: true, messages: [...result.data.messages].reverse() }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Failed to load lead conversation" }
  }
}

// ─── ACTION: convertLeadFromInbox ─────────────────────────────────────────────
//
// The human affordance mirroring the ISA's automated intent conversion: the
// agent read the lead's thread, judged the direction positive, and converts.
// Rides the ONE canonical handoff (acceptAIISAHandoff) — consent → qualified →
// lossless contact, ISA dormant, agent notified. Same honest guard as the
// automated path: a lead under representation is never converted.

export async function convertLeadFromInbox(params: { leadId: string }): Promise<{
  success: boolean
  contactId?: string
  error?: string
}> {
  try {
    // wave 159 (159F6 pass 2): the staff-seat floor — a client or vendor seat is refused before any read, write, send or spend
    const seat = await requireStaffCaller()
    if (!seat.ok) return { success: false, error: seat.error }
    const actorContext = await resolveActorContext()
    const supabase = await createClient()

    const { data: lead } = await supabase
      .from("leads")
      .select("id, brokerage_id, lifecycle_state, contact_id")
      .eq("id", params.leadId)
      .eq("brokerage_id", actorContext.brokerageId)
      .maybeSingle()
    if (!lead) return { success: false, error: "Lead not found in your brokerage" }
    if (lead.lifecycle_state === "representation") {
      return { success: false, error: "This lead is under representation — cannot convert" }
    }
    if (lead.contact_id) return { success: true, contactId: lead.contact_id }

    const { acceptAIISAHandoff } = await import("@/app/actions/ai-isa/accept-handoff")
    const result = await acceptAIISAHandoff({
      leadId: params.leadId,
      brokerageId: actorContext.brokerageId,
      actorUserId: actorContext.userId,
    })
    if (!result.success || !result.contactId) {
      return { success: false, error: result.error ?? "Conversion failed" }
    }
    return { success: true, contactId: result.contactId }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Conversion failed" }
  }
}

// ─── ACTION: markInboxRead ────────────────────────────────────────────────────

export async function markInboxRead(params: {
  contactId: string
  channel?: string
}): Promise<{ success: boolean; error?: string }> {
  try {
    // Resolve caller's brokerage_id — earlier code authed the caller but then
    // mutated by contact_id only, letting anyone mark another tenant's messages
    // read.
    //
    // ── AND IT STILL HAD NO ROLE TEST (wave 26, lane SEC3) ────────────────────
    //
    // Two brokerage_ids compared, admitted on EQUALITY ALONE. `users.user_type`
    // can hold `contact`, `vendor` and `lender` on rows that carry a
    // brokerage_id, so any of those seats could reach into the AGENT's inbox and
    // mark another client's unread conversation as read — destroying the signal
    // the agent triages by, on a contact they have no business touching. This is
    // the communications inbox (its only caller is InboxClient), so the
    // back-office roster is the question, asked before any row is touched.
    //
    // The `users` read discarded `error` (§3 — a refusal RESOLVES, so an RLS
    // denial read as "Unauthorized"); `requireCaller()` reads it.
    const caller = await requireCaller()
    if (!caller.ok) {
      return { success: false, error: caller.reason === "unauthenticated" ? "Unauthorized" : caller.error }
    }
    if (!isCrmContactStaff(caller.userType)) return { success: false, error: "Forbidden" }
    const supabase = caller.supabase

    // Verify the contact belongs to the caller's brokerage. A refused read is
    // NOT "Forbidden" — that reads as a decision when it was an outage.
    const { data: contact, error: contactError } = await supabase
      .from("contacts").select("brokerage_id").eq("id", params.contactId).maybeSingle()
    if (contactError) return { success: false, error: "Access check failed" }
    if (!contact || contact.brokerage_id !== caller.brokerageId) {
      return { success: false, error: "Forbidden" }
    }

    // Both updates dropped their `error` entirely. supabase-js RESOLVES a
    // refusal, so a denied write returned nothing and this reported
    // `success: true` over two mutations that never happened — the inbox then
    // re-rendered the thread as read and the badge came back on the next load
    // with no explanation anywhere. Zero rows matched is NOT an error here (a
    // contact with nothing unread is the ordinary case), so these are
    // error-checked rather than counted.
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    return await ledgerSessionAction({ brokerageId: caller.brokerageId, action: "inbox.thread.mark_read", actor: { type: "user", userId: caller.userId }, subject: { type: "contact", id: params.contactId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { channel: params.channel ?? null } }, async () => {
    const { error: portalReadError } = await supabase
      .from("client_portal_messages")
      .update({ read: true, read_at: new Date().toISOString() })
      .eq("contact_id", params.contactId)
      .eq("brokerage_id", caller.brokerageId)
      .eq("read", false)
    if (portalReadError) {
      return { success: false, error: portalReadError.message }
    }

    // Mark messages table — scoped by brokerage
    const { error: messagesReadError } = await supabase
      .from("messages")
      .update({ status: "read" })
      .eq("contact_id", params.contactId)
      .eq("brokerage_id", caller.brokerageId)
      .eq("status", "unread")
    if (messagesReadError) {
      return { success: false, error: messagesReadError.message }
    }

    return { success: true }
    })
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to mark read",
    }
  }
}
