// lib/kernel/communications.ts
// LAYER 0 — Outbound communication eligibility gate.
//
// Single export: evaluateOutboundEligibility()
//
// Execution order (fail-fast):
//   1. Suppression pre-check (contact flags + contact_suppression_list)
//   2. Full compliance gate via evaluateOutbound() (brand, TCPA, authority, fair housing, them-first)
//
// This file calls evaluateOutbound() with the CORRECT EvaluateOutboundParams shape.
// Never use the flat enforceCompliance() wrapper for real contact sends —
// use this function instead.
//
// Import from '@/lib/kernel' — never import this file directly outside the kernel.

// NOT A SERVER-ACTION MODULE (wave 155, lane 155R20; template lib/lead-readiness/readiness-logger.ts:1-12). The module-level
// "use server" that stood here published all three exports as PUBLIC HTTP DOORS with no gate: evaluateOutboundEligibility took a
// caller-supplied actorContext — brokerageId included (the IDOR shape, CLAUDE.md §4) — so an anonymous caller could probe any
// tenant's suppression list by email / phone and file compliance_events / notifications under a tenant it named;
// loadUniversalInbox and sendInboxReply took the same caller-built actorContext. Every caller is in-process server code:
//   · app/actions/inbox.ts:34-35 ("use server"; it resolves the actor from the SESSION — resolveActorContext — then calls in)
//   · lib/kernel/index.ts:319 (the barrel; itself `import "server-only"`)
// so the directive published nothing anyone needed. `server-only` makes a future client import fail at build time.
import "server-only"

import { evaluateOutbound } from "./compliance"
import { checkSuppression } from "./compliance/check-suppression"
import { contactIntentOf } from "@/lib/contact-types"
import { createClient as createServerClient } from "@/lib/supabase/server"
import { resolveLeadVisibility, applyLeadRowScope, type LeadRowScope } from "@/lib/auth/lead-visibility"
import { evaluateAssignmentEligibility } from "@/lib/lead-assignment/rule-matcher"
import { isLeadRejected } from "@/app/types/lead-management"
import type { InboxThreadOutcome } from "./completion-tracking"
import type {
  EvaluateOutboundParams,
  ComplianceResult,
  KernelContact,
  ActorContext,
  JourneyType,
  Persona,
  MessageType,
} from "./types"

// ─── TYPES ────────────────────────────────────────────────────────────────────

export interface EvaluateOutboundEligibilityParams {
  /** Full actor context (userId, role, brokerageId) */
  actorContext: ActorContext
  /** Contact being messaged — must be a KernelContact shape */
  contact: KernelContact
  /** Content being sent */
  content: string
  /** Channel / message type */
  messageType: MessageType
  /** Journey context for compliance scoring */
  journeyType?: JourneyType
  /** Contact persona for brand voice and fair housing checks */
  persona?: Persona
}

export interface OutboundEligibilityResult {
  /** Whether the message is allowed to be sent */
  eligible: boolean
  /** Human-readable reason when not eligible */
  reason?: string
  /** Suppression-specific block (checked before full compliance) */
  suppressedBy?: string
  /** Full compliance result for logging / UI display */
  compliance: ComplianceResult
}

// ─── MAIN EXPORT ─────────────────────────────────────────────────────────────

/**
 * evaluateOutboundEligibility
 *
 * The canonical gate for any outbound send.
 * Runs suppression pre-check first (fast, DB-only) then full compliance evaluation.
 * Returns a structured result — never throws.
 *
 * Usage in a Server Action:
 * ```ts
 * const eligibility = await evaluateOutboundEligibility({
 *   actorContext: ctx.actorContext,
 *   contact: kernelContact,
 *   content: emailBody,
 *   messageType: "email",
 * })
 * if (!eligibility.eligible) return { error: eligibility.reason }
 * // proceed with send
 * ```
 */
export async function evaluateOutboundEligibility(
  params: EvaluateOutboundEligibilityParams
): Promise<OutboundEligibilityResult> {
  const NOT_ELIGIBLE_BASE: ComplianceResult = {
    allowed: false,
    violations: [],
    blockedReason: undefined,
    correctedContent: undefined,
  }

  try {
    // ── STAGE 1: Suppression pre-check ───────────────────────────────────────
    // Fast check against contact flags and contact_suppression_list.
    // If suppressed, skip the full compliance gate (no LLM calls, no writes).
    const suppressionChannel = messageTypeToSuppressionChannel(params.messageType)
    if (suppressionChannel) {
      const suppression = await checkSuppression({
        brokerageId: params.actorContext.brokerageId,
        contactId:   params.contact.id || null,
        email:       params.contact.email ?? null,
        phone:       params.contact.phone ?? null,
        channel:     suppressionChannel,
      })

      if (suppression.suppressed) {
        return {
          eligible:     false,
          reason:       suppression.reason ?? "Contact is suppressed",
          suppressedBy: suppression.reason,
          compliance:   {
            ...NOT_ELIGIBLE_BASE,
            violations:    [suppression.reason ?? "suppressed"],
            blockedReason: suppression.reason,
          },
        }
      }
    }

    // ── STAGE 2: Full compliance gate ─────────────────────────────────────────
    const outboundParams: EvaluateOutboundParams = {
      actorContext: params.actorContext,
      journeyType:  params.journeyType ?? inferJourneyType(params.contact),
      persona:      params.persona ?? (params.contact.persona ?? "other"),
      messageType:  params.messageType,
      content:      params.content,
      contact:      params.contact,
    }

    const compliance = await evaluateOutbound(outboundParams)

    return {
      eligible:  compliance.allowed,
      reason:    compliance.allowed ? undefined : (compliance.blockedReason ?? compliance.violations[0]),
      compliance,
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Eligibility check failed"
    return {
      eligible:  false,
      reason:    message,
      compliance: {
        ...NOT_ELIGIBLE_BASE,
        violations:    [message],
        blockedReason: message,
      },
    }
  }
}

// ─── UNIVERSAL INBOX ─────────────────────────────────────────────────────────

export type InboxChannel = "all" | "sms" | "email" | "voice" | "portal" | "chat" | "ai" | "vendor"

export interface InboxMessageRow {
  id: string
  /** contacts.id for contact threads; "" for lead-lane rows (no contact yet). */
  contact_id: string
  contact_name: string
  channel: InboxChannel | string
  direction: "inbound" | "outbound"
  body: string
  created_at: string
  read: boolean
  /** WHEN it was read, where the source table records it (vendor_messages.read_at). Undefined = lane does not track it. */
  read_at?: string | null
  source_table: "messages" | "client_portal_messages" | "voice_calls" | "chat_messages" | "vendor_messages" | "isa_outreach_log" | "ai_isa_activities" | "lead_conversation_history"
  sentiment?: string | null
  summary?: string | null
  vendor_id?: string | null
  /** vendor_messages.contact_vendor_id — the contact↔vendor relationship the thread rides on. */
  contact_vendor_id?: string | null
  /** contact_vendors.role for that relationship (lender, inspector, …), resolved tenant-scoped; null when the link row is gone. */
  vendor_role?: string | null
  /** "lead" for AI-ISA lead-lane rows (isa_outreach_log sends + lead voice calls). */
  party?: "contact" | "lead"
  /** leads.id when party === "lead". Leads are NOT contacts — separate id class. */
  lead_id?: string | null
}

export interface InboxThread {
  /** contacts.id, or "" for lead threads (keyed by lead_id instead). */
  contact_id: string
  contact_name: string
  contact_type?: string | null
  last_message_at: string
  last_message_body: string
  unread_count: number
  channel: string
  party?: "contact" | "lead"
  lead_id?: string | null
  /** WAVE 159 round Z (ZD3 phase 2): a LEAD thread's verified outcome — the same rule as a contact thread
   *  (lib/kernel/completion-tracking.ts inboxThreadOutcome), read from the obligation the lead door opens. Lead threads only. */
  outcome?: InboxThreadOutcome | null
  /** The arbiter's PROPOSED next action for a lead thread (lib/ai-isa/followup-arbiter.ts proposeLeadThreadNextAction) — words
   *  only; nothing is sent or scheduled by it. Lead threads only. */
  proposal?: { action: string; why: string[]; when: string; notChosen: Array<{ option: string; why: string }> } | null
}

/**
 * THE CLIENT SEAM (wave 155). This module stopped being a server-action module (header above), so it is now a PLAIN module —
 * and the barrel puts it on the calendar-sync cron's import path (for evaluateOutboundEligibility, which builds no client).
 * The two inbox functions build the COOKIE client, which reads nothing where there is no session. Their only callers are the
 * session actions in app/actions/inbox.ts, which take the default; a caller with no session must hand in its own client
 * rather than silently read an empty inbox (the recruit-processor shape scripts/sessionless-use-server-census.ts holds).
 */
export interface InboxClientSeam { client?: Awaited<ReturnType<typeof createServerClient>> }

export interface LoadUniversalInboxInput {
  actorContext: ActorContext
  channel?: InboxChannel
  contactId?: string
  unreadOnly?: boolean
  limit?: number
  /** Restrict to ONE lead's conversation (isa_outreach_log + lead voice_calls only). */
  leadId?: string
  /** "lead" fetches ONLY the AI-ISA lead lane (skips all contact lanes). */
  party?: "lead"
}

export interface UniversalInboxResult {
  messages: InboxMessageRow[]
  threads: InboxThread[]
  totalUnread: number
  /** Set when this seat's lead threads could not be shown (the visibility check could not run, or the lead read was refused).
   *  An empty lead lane with this set is "not checked", never "no leads" (CLAUDE.md §4, fail closed). */
  leadLaneBlocked?: string | null
}

/**
 * loadUniversalInbox
 *
 * Kernel command for loading the unified message inbox.
 * Merges client_portal_messages, messages, voice_calls scoped by brokerage RLS.
 *
 * Input:  { actorContext, channel?, contactId?, unreadOnly?, limit? }
 * Output: { success, data: UniversalInboxResult }
 *
 * Tables read:
 *   messages, client_portal_messages, voice_calls, contacts
 *
 * Business rules:
 *   - All queries scoped by brokerage_id (never cross-brokerage)
 *   - agent role: also filters by agent_id on contacts
 *   - Results merged and sorted newest-first
 */
export async function loadUniversalInbox(
  input: LoadUniversalInboxInput,
  opts?: InboxClientSeam,
): Promise<{ success: boolean; data?: UniversalInboxResult; error?: string }> {
  try {
    const { actorContext, channel = "all", contactId, unreadOnly = false, limit = 50 } = input
    // Lead-lane-only mode: one lead's conversation, or the whole ISA lead lane.
    const leadLaneOnly = !!input.leadId || input.party === "lead"
    const supabase = opts?.client ?? await createServerClient()

    // ── 1. Resolve agent_id from actorContext.userId when role = agent ────────
    let agentId: string | null = null
    if (actorContext.role === "agent" || actorContext.role === "isa") {
      const { data: agent } = await supabase
        .from("agents")
        .select("id")
        .eq("user_id", actorContext.userId)
        .eq("brokerage_id", actorContext.brokerageId)
        .maybeSingle()
      agentId = agent?.id ?? null
    }

    // ── 2. Build base contact filter ──────────────────────────────────────────
    // For agents: only contacts they own; for broker/admin: all brokerage contacts
    let contactIds: string[] | null = null
    if (!leadLaneOnly) {
      if (contactId) {
        contactIds = [contactId]
      } else if (agentId) {
        const { data: agentContacts } = await supabase
          .from("contacts")
          .select("id")
          .eq("agent_id", agentId)
          .eq("brokerage_id", actorContext.brokerageId)
          .limit(500)
        contactIds = (agentContacts ?? []).map((c: any) => c.id)
      }
    }
    // An agent with zero owned contacts still gets the LEAD lane — don't return early.
    const skipContactLanes = leadLaneOnly || (contactIds !== null && contactIds.length === 0)

    // ── 3. contacts lookup for names ──────────────────────────────────────────
    const contactMap = new Map<string, { name: string; type: string | null }>()
    if (!skipContactLanes) {
      const contactNameQuery = supabase
        .from("contacts")
        .select("id, first_name, last_name, contact_type")
        .eq("brokerage_id", actorContext.brokerageId)
      if (contactIds) contactNameQuery.in("id", contactIds)
      const { data: contactRows } = await contactNameQuery.limit(500)
      for (const c of contactRows ?? []) {
        contactMap.set(c.id, {
          name: `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || "Unknown",
          type: c.contact_type ?? null,
        })
      }
    }

    const results: InboxMessageRow[] = []

    // ── 4. client_portal_messages ─────────────────────────────────────────────
    const fetchPortal = !skipContactLanes && (channel === "all" || channel === "portal" || channel === "sms" || channel === "email")
    if (fetchPortal) {
      let q = supabase
        .from("client_portal_messages")
        .select("id, contact_id, channel, direction, body, created_at, read")
        .eq("brokerage_id", actorContext.brokerageId)
        .order("created_at", { ascending: false })
        .limit(limit)
      if (contactIds) q = q.in("contact_id", contactIds)
      if (unreadOnly) q = q.eq("read", false)
      const { data: portalMsgs } = await q
      for (const m of portalMsgs ?? []) {
        const contact = contactMap.get(m.contact_id)
        results.push({
          id: m.id,
          contact_id: m.contact_id,
          contact_name: contact?.name ?? "Unknown",
          channel: m.channel ?? "portal",
          direction: m.direction === "client_to_agent" ? "inbound" : "outbound",
          body: m.body ?? "",
          created_at: m.created_at,
          read: m.read ?? false,
          source_table: "client_portal_messages",
        })
      }
    }

    // ── 5. messages (sms, email, ai, chat) ────────────────────────────────────
    const fetchMessages = !skipContactLanes && (channel === "all" || ["sms", "email", "ai", "chat"].includes(channel))
    if (fetchMessages) {
      // TOMBSTONE — `messages.sentiment` removed from this select.
      //
      // It was READ BY CODE AND WRITTEN BY NOBODY (census 1b): no writer in the
      // tree ever names that column, so `sentiment` on every messages-lane row
      // of this feed was permanently null while the VOICE lane below (step 6)
      // filled the same field from `voice_calls.sentiment`, which IS written.
      // A reader comparing the two lanes would have concluded that text threads
      // are never analysed for sentiment — the opposite of the truth.
      //
      // SURVIVOR: sentiment on a text thread is measured at the THREAD level, not
      // per message — `conversation_insights.overall_sentiment`, written for
      // every analysed conversation at lib/intelligence/conversation-insights.ts:314
      // (insert) and :459 (update), and rendered on the inbox slideout and the
      // communications-intelligence board. Stamping a thread-level reading onto
      // each individual message would be a second, wrong spelling of it (§6),
      // so this lane leaves the field unset rather than filling it with a value
      // that is not about this message.
      let q = supabase
        .from("messages")
        .select("id, contact_id, type, direction, body, created_at, status, agent_id")
        .order("created_at", { ascending: false })
        .limit(limit)
      if (contactIds) q = q.in("contact_id", contactIds)
      if (channel !== "all") q = q.eq("type", channel)
      if (unreadOnly) q = q.eq("status", "unread")
      const { data: msgs } = await q
      for (const m of msgs ?? []) {
        const contact = contactMap.get(m.contact_id)
        results.push({
          id: m.id,
          contact_id: m.contact_id,
          contact_name: contact?.name ?? "Unknown",
          channel: m.type ?? "sms",
          direction: m.direction === "inbound" ? "inbound" : "outbound",
          body: m.body ?? "",
          created_at: m.created_at,
          read: m.status !== "unread",
          source_table: "messages",
          // `sentiment` deliberately unset — see the tombstone on this lane's
          // select. Thread sentiment lives on conversation_insights.overall_sentiment.
        })
      }
    }

    // ── 6. voice_calls (contact-keyed) ────────────────────────────────────────
    const fetchVoice = !skipContactLanes && (channel === "all" || channel === "voice")
    if (fetchVoice) {
      let q = supabase
        .from("voice_calls")
        .select("id, contact_id, direction, summary, ai_notes, created_at, sentiment, status")
        .order("created_at", { ascending: false })
        .limit(limit)
      if (agentId) q = q.eq("agent_id", agentId)
      if (contactId) q = q.eq("contact_id", contactId)
      // Lead-keyed calls (contact_id null, lead_id set) belong to the LEAD lane below.
      q = q.not("contact_id", "is", null)
      const { data: calls } = await q
      for (const v of calls ?? []) {
        const contact = contactMap.get(v.contact_id)
        results.push({
          id: v.id,
          contact_id: v.contact_id,
          contact_name: contact?.name ?? "Unknown",
          channel: "voice",
          direction: v.direction === "inbound" ? "inbound" : "outbound",
          body: v.summary ?? v.ai_notes ?? "Voice call",
          created_at: v.created_at,
          read: true,
          source_table: "voice_calls",
          sentiment: v.sentiment,
          summary: v.summary,
        })
      }
    }

    // ── 6b. vendor_messages (vendor↔contact threads surface in the contact's
    // thread; vendor↔agent threads are not contact-keyed and are shown in the
    // vendor surface, not here) ───────────────────────────────────────────────
    const fetchVendor = !skipContactLanes && (channel === "all" || channel === "vendor")
    if (fetchVendor) {
      let q = supabase
        .from("vendor_messages")
        // channel / contact_vendor_id / read_at were written by
        // app/actions/vendor-messages.ts and read by nobody: this lane
        // hard-coded `channel: "vendor"` from its own PARAMETER and threw the
        // row's column away, `read` survived without its timestamp, and the
        // relationship id was never resolved.
        .select("id, vendor_id, counterparty_type, counterparty_id, sender_type, body, created_at, read, read_at, channel, contact_vendor_id")
        .eq("brokerage_id", actorContext.brokerageId)
        .eq("counterparty_type", "contact")
        .order("created_at", { ascending: false })
        .limit(limit)
      if (contactIds) q = q.in("counterparty_id", contactIds)
      if (unreadOnly) q = q.eq("read", false)
      // PARAMETER AND COLUMN MUST AGREE. The parameter decides whether this
      // LANE runs; the column says what each ROW is. Under the "vendor" filter
      // the two are pinned together here so a row can never be fetched by the
      // vendor filter and labelled something else. Under "all" the row's own
      // channel passes through. vendor_messages.channel carries NO CHECK
      // (scripts/check-vocabularies.ts lists only counterparty_type and
      // sender_type), and its one writer (sendVendorMessage) writes "vendor";
      // a row with any other value is therefore reachable under "all" only —
      // it would be labelled by its own channel and no per-channel filter
      // would fetch it. Today no such row can be written.
      if (channel === "vendor") q = q.eq("channel", "vendor")
      const { data: vendorMsgs, error: vendorErr } = await q
      if (vendorErr) console.error("[communications] inbox vendor_messages lane refused:", vendorErr.message)

      // Resolve contact_vendor_id → the relationship's role (lender, inspector, …),
      // ONE batched read, tenant-anchored. A message whose link row was revoked
      // and deleted resolves to null and still renders — the thread outlives
      // the relationship.
      const linkIds = [...new Set((vendorMsgs ?? []).map((m) => m.contact_vendor_id).filter((v): v is string => !!v))]
      const roleByLink = new Map<string, string | null>()
      if (linkIds.length > 0) {
        const { data: links, error: linkErr } = await supabase
          .from("contact_vendors")
          .select("id, role")
          .eq("brokerage_id", actorContext.brokerageId)
          .in("id", linkIds)
        if (linkErr) console.error("[communications] inbox contact_vendors resolve refused:", linkErr.message)
        for (const l of links ?? []) roleByLink.set(l.id, l.role ?? null)
      }

      for (const m of vendorMsgs ?? []) {
        const contact = contactMap.get(m.counterparty_id)
        results.push({
          id: m.id,
          contact_id: m.counterparty_id,
          contact_name: contact?.name ?? "Unknown",
          channel: m.channel ?? "vendor",
          // A vendor-sent message is inbound to the brokerage side.
          direction: m.sender_type === "vendor" ? "inbound" : "outbound",
          body: m.body ?? "",
          created_at: m.created_at,
          read: m.read ?? false,
          read_at: m.read_at ?? null,
          source_table: "vendor_messages",
          vendor_id: m.vendor_id,
          contact_vendor_id: m.contact_vendor_id ?? null,
          vendor_role: m.contact_vendor_id ? (roleByLink.get(m.contact_vendor_id) ?? null) : null,
        })
      }
    }

    // ── 6c. AI-ISA LEAD LANE — isa_outreach_log sends + lead-keyed voice calls.
    // Leads are NOT contacts: the ISA nurtures them by email / direct mail (no
    // phone or SMS until consent), and leads can CALL IN. Those conversations
    // surface here, keyed by lead_id, until positive intent converts the lead
    // to a contact (then the contact thread owns the story). ──────────────────
    const fetchLeadLane =
      !contactId &&
      (!!input.leadId || channel === "all" || channel === "ai" || channel === "email" || channel === "voice")
    const leadMap = new Map<string, { name: string; state: string | null; row: LeadLaneRow }>()
    let leadLaneBlocked: string | null = null
    /** A lead-lane read that was refused: said, never dropped (a thread missing its rows must not read as complete). */
    const laneBlind = (what: string) => { leadLaneBlocked = leadLaneBlocked ? `${leadLaneBlocked}; ${what}` : what }
    if (fetchLeadLane) {
      // WAVE 159 round Z (ZD3 phase 2) — WHO SEES A LEAD THREAD (CLAUDE.md §5: leads belong to the BROKERAGE; an agent sees a lead
      // only once it was qualified or showed positive intent). MEASURED AT BASE 7a93ed824: an agent saw every lead whose agent_id
      // was theirs, whatever its state, and a single-lead read (getLeadThreadMessages({ leadId })) skipped the agent scope
      // entirely, so any lead id in the tenant opened its thread. Now: the lead desk (lib/auth/lead-visibility.ts — the one
      // roster and its row scope; a team lead sees their team's rows) sees its scope; any other seat sees ONLY leads held by its
      // own agent seat that pass THE assignment gate (lib/lead-assignment/rule-matcher.ts evaluateAssignmentEligibility); a seat
      // with neither sees none; and a check that cannot run shows none and SAYS so (leadLaneBlocked). Converted leads (contact_id
      // set) live on their contact thread — excluded.
      const reach = await leadThreadReach(supabase, actorContext, agentId)
      if (!reach.ok) leadLaneBlocked = reach.reason
      else if (reach.kind !== "none") {
        let leadQ = supabase
          .from("leads")
          .select("id, first_name, last_name, status, lifecycle_state, lead_stage, agent_id, email, email_opt_out, direct_mail_opt_out, dnc_status, ai_outreach_paused, mailing_address_verified")
          .eq("brokerage_id", actorContext.brokerageId)
          .is("contact_id", null)
        leadQ = reach.kind === "desk" ? applyLeadRowScope(leadQ, reach.scope) : leadQ.eq("agent_id", reach.agentId)
        if (input.leadId) leadQ = leadQ.eq("id", input.leadId)
        const { data: leadRows, error: leadErr } = await leadQ.limit(500)
        if (leadErr) leadLaneBlocked = `the lead list could not be read (${leadErr.message})`
        for (const l of (leadRows ?? []) as LeadLaneRow[]) {
          // A rejected lead is closed: not offered to anyone to message (wave 159 QZ pass 11, lane YK).
          if (isLeadRejected((l as { status?: string | null }).status)) continue
          if (reach.kind === "agent" && !evaluateAssignmentEligibility(l.lead_stage, l.lifecycle_state).ok) continue
          leadMap.set(l.id, {
            name: `${l.first_name ?? ""} ${l.last_name ?? ""}`.trim() || "New lead",
            state: l.lifecycle_state ?? null,
            row: l,
          })
        }
      }
      const leadIds = [...leadMap.keys()]
      if (leadIds.length > 0) {
        // ISA sends (email / direct_mail / video / social / voice) — outbound.
        if (channel !== "voice") {
          let q = supabase
            .from("isa_outreach_log")
            .select("id, lead_id, channel, subject, body_snippet, status, created_at")
            .eq("brokerage_id", actorContext.brokerageId)
            .in("lead_id", leadIds)
            .order("created_at", { ascending: false })
            .limit(limit)
          if (channel === "email") q = q.eq("channel", "email")
          const { data: sends, error: sendsErr } = await q
          if (sendsErr) laneBlind(`the AI assistant's messages to these leads could not be read (${sendsErr.message})`)
          for (const s of sends ?? []) {
            results.push({
              id: s.id,
              contact_id: "",
              contact_name: leadMap.get(s.lead_id)?.name ?? "New lead",
              channel: s.channel ?? "email",
              direction: "outbound",
              body:
                [s.subject, s.body_snippet].filter(Boolean).join(" — ") ||
                `${(s.channel ?? "email").replace(/_/g, " ")} outreach sent`,
              created_at: s.created_at,
              read: true,
              source_table: "isa_outreach_log",
              party: "lead",
              lead_id: s.lead_id,
            })
          }
        }
        // The LEAD's replies — inbound turns recorded on ai_isa_activities
        // (outcome 'replied'; the inbound-email handler writes them lead-keyed
        // because leads are NOT contacts and messages is contact-FK'd).
        if (channel !== "voice") {
          const { data: replies, error: repliesErr } = await supabase
            .from("ai_isa_activities")
            .select("id, lead_id, channel, summary, created_at")
            .eq("brokerage_id", actorContext.brokerageId)
            .in("lead_id", leadIds)
            .eq("outcome", "replied")
            .order("created_at", { ascending: false })
            .limit(limit)
          if (repliesErr) laneBlind(`the leads' email replies could not be read (${repliesErr.message})`)
          for (const r of replies ?? []) {
            results.push({
              id: r.id,
              contact_id: "",
              contact_name: leadMap.get(r.lead_id)?.name ?? "New lead",
              channel: r.channel ?? "email",
              direction: "inbound",
              body: r.summary ?? "Lead replied",
              created_at: r.created_at,
              read: false, // decided below: answered (an outbound to this lead after it) or not
              source_table: "ai_isa_activities",
              party: "lead",
              lead_id: r.lead_id,
            })
          }
        }
        // Lead call-ins (and ISA lead calls) — voice_calls keyed by lead_id.
        if (channel === "all" || channel === "ai" || channel === "voice" || !!input.leadId) {
          const { data: leadCalls, error: leadCallsErr } = await supabase
            .from("voice_calls")
            .select("id, lead_id, direction, summary, transcription, created_at, status")
            .eq("brokerage_id", actorContext.brokerageId)
            .in("lead_id", leadIds)
            .order("created_at", { ascending: false })
            .limit(limit)
          if (leadCallsErr) laneBlind(`the leads' calls could not be read (${leadCallsErr.message})`)
          for (const v of leadCalls ?? []) {
            results.push({
              id: v.id,
              contact_id: "",
              contact_name: leadMap.get(v.lead_id)?.name ?? "New lead",
              channel: "voice",
              direction: v.direction === "inbound" ? "inbound" : "outbound",
              body: v.summary ?? (v.transcription ? String(v.transcription).slice(0, 160) : "Voice call"),
              created_at: v.created_at,
              read: true,
              source_table: "voice_calls",
              summary: v.summary,
              party: "lead",
              lead_id: v.lead_id,
            })
          }
        }
        // WAVE 159 round Z (ZD3 phase 2): the lead's OWN texts, emails and calls as THE lead door recorded them
        // (lib/lead-intent/inbound-lead-intent.ts recordInboundLeadMessage → lead_conversation_history, direction inbound). The
        // lane read only the email lane's echo (ai_isa_activities 'replied'), so a lead's text reply never reached the one inbox
        // and its thread could not say whether that text was answered. A row the email echo already shows (same lead, channel and
        // minute) is not listed twice.
        if (channel === "all" || channel === "ai" || channel === "email" || channel === "voice" || channel === "sms" || !!input.leadId) {
          const { data: heard, error: heardErr } = await supabase
            .from("lead_conversation_history")
            .select("id, lead_id, channel, message_content, occurred_at, created_at")
            .eq("brokerage_id", actorContext.brokerageId)
            .in("lead_id", leadIds)
            .eq("direction", "inbound")
            .order("created_at", { ascending: false })
            .limit(limit)
          // WAVE 159 round Z (ZRB B6): the read's error is READ. It was dropped, so a refused history showed a lead's thread
          // WITHOUT the lead's own texts and emails — read as complete. Now the lane says what could not be read
          // (leadLaneBlocked: the lane notice, and a single lead conversation refuses rather than show half of it).
          if (heardErr) laneBlind(`the leads' own texts, emails and calls could not be read (${heardErr.message})`)
          const echoed = new Set(results.filter((m) => m.source_table === "ai_isa_activities").map((m) => `${m.lead_id}|${m.channel}|${String(m.created_at).slice(0, 16)}`))
          for (const h of heard ?? []) {
            const at = h.occurred_at ?? h.created_at
            const ch = h.channel ?? "email"
            if (channel !== "all" && channel !== "ai" && !input.leadId && ch !== channel) continue
            if (echoed.has(`${h.lead_id}|${ch}|${String(at).slice(0, 16)}`)) continue
            results.push({
              id: h.id,
              contact_id: "",
              contact_name: leadMap.get(h.lead_id)?.name ?? "New lead",
              channel: ch,
              direction: "inbound",
              body: String(h.message_content ?? "").slice(0, 500) || "The lead wrote in",
              created_at: at,
              read: false, // decided below: answered (an outbound to this lead after it) or not
              source_table: "lead_conversation_history",
              party: "lead",
              lead_id: h.lead_id,
            })
          }
        }
      }
    }

    // WAVE 159 round Z (ZRB B6): an inbound lead MESSAGE (a text or email reply, the lead door's record or the email echo) is
    // READ once it was ANSWERED — an outbound to the same lead after it, among the rows this lane read. There is no read marker
    // on lead_conversation_history (scripts/schema-snapshot.ts), and every lead reply was stamped `read: true`, so a lead's
    // unanswered text never counted as unread and never raised the thread's count. A lead call-in keeps its own stamp (a call is
    // answered or missed on the call, not by a later message). BLIND SPOT: an answer this lane did not read (the voice-only view
    // reads no outbound messages) leaves the reply unread — the safe side.
    if (fetchLeadLane) {
      const lastOut = new Map<string, number>()
      for (const m of results) {
        if (m.party !== "lead" || !m.lead_id || m.direction !== "outbound") continue
        const t = Date.parse(String(m.created_at))
        if (Number.isFinite(t) && t > (lastOut.get(m.lead_id) ?? -Infinity)) lastOut.set(m.lead_id, t)
      }
      for (const m of results) {
        if (m.party !== "lead" || !m.lead_id || m.direction !== "inbound") continue
        if (m.source_table !== "lead_conversation_history" && m.source_table !== "ai_isa_activities") continue
        const t = Date.parse(String(m.created_at))
        m.read = Number.isFinite(t) && (lastOut.get(m.lead_id) ?? -Infinity) > t
      }
    }

    // ── 7. Sort + deduplicate ─────────────────────────────────────────────────
    const sorted = results
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, limit)

    // ── 8. Build threads (one per contact OR lead, latest message wins) ───────
    const threadMap = new Map<string, InboxThread>()
    for (const m of sorted) {
      const key = m.party === "lead" && m.lead_id ? `lead:${m.lead_id}` : m.contact_id
      if (!threadMap.has(key)) {
        threadMap.set(key, {
          contact_id: m.contact_id,
          contact_name: m.contact_name,
          contact_type:
            m.party === "lead" ? "lead" : contactMap.get(m.contact_id)?.type ?? null,
          last_message_at: m.created_at,
          last_message_body: m.body.slice(0, 80),
          unread_count: m.read ? 0 : 1,
          channel: m.channel,
          party: m.party ?? "contact",
          lead_id: m.party === "lead" ? m.lead_id ?? null : null,
        })
      } else {
        if (!m.read) threadMap.get(key)!.unread_count++
      }
    }

    const threads = [...threadMap.values()].sort(
      (a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime()
    )

    // ── 9. LEAD THREADS: their verified outcome and the arbiter's PROPOSED next action (wave 159 round Z, ZD3 phase 2) ──
    const leadThreads = threads.filter((t) => t.party === "lead" && t.lead_id && leadMap.has(t.lead_id))
    if (leadThreads.length > 0) await attachLeadThreadOutcomes(supabase, actorContext.brokerageId, leadThreads, results, leadMap)

    const totalUnread = sorted.filter((m) => !m.read).length

    return { success: true, data: { messages: sorted, threads, totalUnread, leadLaneBlocked } }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to load inbox",
    }
  }
}

export interface SendInboxReplyInput {
  actorContext: ActorContext
  contactId: string
  body: string
  channel: "sms" | "email" | "portal" | "chat"
}

/**
 * sendInboxReply
 *
 * Kernel command to send an outbound reply from the inbox.
 * Runs full outbound eligibility gate, then ACTUALLY DISPATCHES, then records.
 *
 * ─── THE REPLY THAT WAS NEVER SENT ──────────────────────────────────────────
 * This function used to run the compliance gate and then INSERT a messages row
 * with `status: "sent"` — and stop. For channel 'portal'/'chat' that is correct:
 * an in-app message IS delivered by being stored, and the client portal reads
 * that row. For 'email' and 'sms' it was not: no dispatcher was ever called, no
 * provider ever saw the text, and the row said sent. An agent replying to a
 * client from the universal inbox got a success toast and a message in the
 * thread, and the client got nothing — with no error anywhere to notice.
 *
 * The canonical pattern already existed one directory over: the sequence email
 * adapter tries the agent's own connected mailbox (sendPersonalEmail), falls
 * back to dispatchEmail, and reports 'sent' ONLY on a successful dispatch. This
 * now does the same, in that order, so a reply leaves from the agent's real
 * mailbox when they have connected one — and a refusal is recorded as a FAILED
 * message with the provider's reason rather than a convincing lie.
 *
 * Every gate downstream still applies: dispatchEmail/dispatchSms re-run
 * suppression, compliance, de-conflict and budget. Double-gating is deliberate
 * (both fail closed) and matches the defence-in-depth the rest of the app uses.
 *
 * Tables written:
 *   messages OR client_portal_messages
 */
export async function sendInboxReply(
  input: SendInboxReplyInput,
  opts?: InboxClientSeam,
): Promise<{ success: boolean; messageId?: string; error?: string }> {
  try {
    const { actorContext, contactId, body, channel } = input
    const supabase = opts?.client ?? await createServerClient()

    // Load contact for compliance gate
    const { data: contact } = await supabase
      .from("contacts")
      .select("id, first_name, last_name, email, phone, contact_type, brokerage_id, tcpa_consent_source, tcpa_consent, dnc_status")
      .eq("id", contactId)
      .eq("brokerage_id", actorContext.brokerageId)
      .maybeSingle()

    if (!contact) return { success: false, error: "Contact not found" }

    // Run outbound eligibility gate
    const messageType: MessageType = channel === "sms" ? "sms" : channel === "email" ? "email" : "in_app"
    const eligibility = await evaluateOutboundEligibility({
      actorContext,
      contact: {
        id: contact.id,
        first_name: contact.first_name,
        last_name: contact.last_name,
        email: contact.email,
        phone: contact.phone,
        contact_type: contact.contact_type,
        brokerage_id: contact.brokerage_id,
        consent_type: contact.tcpa_consent_source,
        tcpa_consent: contact.tcpa_consent,
        dnc_status: contact.dnc_status,
      } as unknown as KernelContact,
      content: body,
      messageType,
    })

    if (!eligibility.eligible) {
      return { success: false, error: eligibility.reason ?? "Message blocked by compliance gate" }
    }

    // Resolve agent_id for the insert
    const { data: agentRow } = await supabase
      .from("agents")
      .select("id")
      .eq("user_id", actorContext.userId)
      .eq("brokerage_id", actorContext.brokerageId)
      .maybeSingle()

    const agentId = agentRow?.id ?? null

    // Persist via messages table (outbound)
    if (channel === "portal") {
      // Ledgered portal egress (wave 98, lib/portal/portal-message-egress.ts) — a staff reply.
      const { insertPortalMessage } = await import("@/lib/portal/portal-message-egress")
      const { data: msg, error } = await insertPortalMessage(supabase, {
          contact_id: contactId,
          agent_id: agentId,
          brokerage_id: actorContext.brokerageId,
          body,
          channel: "portal",
          direction: "agent_to_client",
          read: true,
          created_at: new Date().toISOString(),
        }, {
          actor: { type: "user", userId: actorContext.userId, agentId },
          reasonCode: "HUMAN_REQUESTED",
          systemSource: "universal_inbox_reply",
        })
      if (error || !msg) throw new Error(error?.message ?? "portal reply insert returned no row")
      return { success: true, messageId: msg.id }
    } else {
      // messages.conversation_id is NOT NULL (live schema) — this insert
      // silently failed for months without the thread resolved first.
      const { ensureConversationForContact, touchConversation } = await import("@/lib/kernel/conversation-thread")
      const conversationId = await ensureConversationForContact(supabase, {
        contactId, brokerageId: actorContext.brokerageId, agentId,
      })
      if (!conversationId) return { success: false, error: "Could not resolve the conversation thread" }

      // ── DISPATCH FIRST, then record what actually happened ────────────────
      let dispatched = false
      let dispatchError: string | null = null
      let providerKey: string | null = null
      // The provider's id for this send. Stored on the message so the delivery
      // webhook can correlate EXACTLY — without it the truth arrives and has
      // nothing to attach to, and the thread keeps showing an unproven "sent".
      let providerMessageId: string | null = null

      if (channel === "email") {
        if (!contact.email) return { success: false, error: "Contact has no email address" }
        const subject = "Re: your message"
        // 1. The agent's OWN connected mailbox, when they have one — a reply to a
        //    client should come from the agent, not a platform relay.
        if (actorContext.userId) {
          try {
            const { sendPersonalEmail } = await import("@/lib/providers/email/personal-email-adapter")
            const personal = await sendPersonalEmail({
              agentUserId: actorContext.userId,
              to: contact.email,
              subject,
              htmlBody: body.replace(/\n/g, "<br>"),
              textBody: body,
            })
            if (personal.success) { dispatched = true; providerKey = personal.provider ?? "personal" }
          } catch { /* fall through to the platform lane */ }
        }
        // 2. Platform email lane.
        if (!dispatched) {
          const { dispatchEmail } = await import("@/lib/providers/dispatch")
          const result = await dispatchEmail({
            brokerageId: actorContext.brokerageId,
            userId: actorContext.userId,
            agentId: agentId ?? undefined,
            // No invented sender. sendEmail now validates and refuses, so an
            // unresolvable from-address returns a reason instead of failing at
            // the provider with an opaque unverified-sender 403.
            from: (await import("@/lib/providers/outbound-sender"))
              .formatSenderOrUndefined(await (await import("@/lib/providers/outbound-sender"))
                .resolveOutboundSender(supabase as any, actorContext.brokerageId)),
            to: contact.email,
            subject,
            html: body.replace(/\n/g, "<br>"),
            text: body,
            contactId,
            channelPurpose: "conversation",
            systemSource: "inbox_reply",
          })
          dispatched = result.success
          providerKey = result.providerKey
          dispatchError = result.error ?? null
          providerMessageId = result.messageId ?? null
        }
      } else {
        // sms
        if (!contact.phone) return { success: false, error: "Contact has no phone number" }
        const { dispatchSms } = await import("@/lib/providers/dispatch")
        const result = await dispatchSms({
          brokerageId: actorContext.brokerageId,
          userId: actorContext.userId,
          agentId: agentId ?? undefined,
          to: contact.phone,
          message: body,
          contactId,
          systemSource: "inbox_reply",
          channelPurpose: "conversation", // D11 (157R.1): a person's reply in the inbox thread
        })
        dispatched = result.success
        providerKey = result.providerKey
        dispatchError = result.error ?? null
        providerMessageId = result.messageId ?? null
      }

      // Record the attempt either way — an agent must be able to see that the
      // reply they typed did not leave, and why. status carries the truth.
      const { data: msg, error } = await supabase
        .from("messages")
        .insert({
          conversation_id: conversationId,
          contact_id: contactId,
          agent_id: agentId,
          brokerage_id: actorContext.brokerageId,
          type: channel,
          direction: "outbound",
          body,
          status: dispatched ? "sent" : "failed",
          // The correlation key for outcome reconciliation. twilio_sid for sms,
          // sg_message_id for email — each named for the provider that issued it,
          // matching what the corresponding webhook looks for.
          metadata: providerMessageId
            ? (channel === "sms"
                ? { twilio_sid: providerMessageId }
                : { sg_message_id: providerMessageId })
            : {},
          created_at: new Date().toISOString(),
        })
        .select("id")
        .single()
      if (error) throw error

      if (!dispatched) {
        return {
          success: false,
          messageId: msg.id,
          error: dispatchError ?? `Reply could not be sent (${providerKey ?? channel} refused it)`,
        }
      }
      await touchConversation(supabase, conversationId, { inbound: false })
      return { success: true, messageId: msg.id }
    }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to send reply",
    }
  }
}

// ─── INTERNAL HELPERS ────────────────────────────────────────────────────────

function messageTypeToSuppressionChannel(
  messageType: MessageType
): import("./compliance/check-suppression").SuppressionChannel | null {
  switch (messageType) {
    case "email":       return "email"
    case "sms":         return "sms"
    case "phone":       return "phone"
    case "direct_mail": return "mail"
    default:            return null  // in_app, ai, social — no suppression list lookup
  }
}

function inferJourneyType(contact: KernelContact): JourneyType {
  // Owner ruling 3 (wave 149): intent is buyer | seller | both, read through the ONE reader (a relationship class reads null → buyer journey).
  const intent = contactIntentOf(contact.contact_type)
  if (intent === "seller") return "seller"
  if (intent === "both")   return "dual"
  return "buyer"
}

// ── LEAD THREADS (wave 159 round Z, lane ZD3 phase 2) ───────────────────────────────────────────────────────────────────────

/** The leads columns the lead lane reads (live names — scripts/schema-snapshot.ts). */
interface LeadLaneRow {
  id: string
  first_name: string | null
  last_name: string | null
  lifecycle_state: string | null
  lead_stage: string | null
  agent_id: string | null
  email: string | null
  email_opt_out: boolean | null
  direct_mail_opt_out: boolean | null
  dnc_status: boolean | null
  ai_outreach_paused: boolean | null
  mailing_address_verified: boolean | null
}

type LeadThreadReach =
  | { ok: true; kind: "desk"; scope: LeadRowScope }
  | { ok: true; kind: "agent"; agentId: string }
  | { ok: true; kind: "none" }
  | { ok: false; reason: string }

/**
 * Which lead threads THIS seat may see. The seat's user_type and platform_role are read for the SESSION user (actorContext comes
 * from the session — app/actions/inbox.ts resolveActorContext); actorContext.role alone cannot answer, because buildActorContext
 * folds broker_owner / broker_admin into "agent". Desk → its row scope; an agent seat → its own leads (gated per row by the
 * caller); neither → none; a check that cannot run → refused with the reason (fail closed).
 */
async function leadThreadReach(supabase: { from: (t: string) => any }, actorContext: ActorContext, agentId: string | null): Promise<LeadThreadReach> {
  if (!actorContext.userId || !actorContext.brokerageId) return { ok: false, reason: "no signed-in seat and tenant to check lead visibility against" }
  const { data: me, error } = await supabase.from("users").select("user_type, platform_role").eq("id", actorContext.userId).maybeSingle()
  if (error) return { ok: false, reason: "your seat could not be verified" }
  const vis = await resolveLeadVisibility(supabase as never, {
    userId: actorContext.userId,
    userType: (me as { user_type?: string | null } | null)?.user_type ?? null,
    platformRole: (me as { platform_role?: string | null } | null)?.platform_role ?? null,
    brokerageId: actorContext.brokerageId,
  })
  if (vis.allowed) return { ok: true, kind: "desk", scope: vis.scope }
  if (vis.status === "unresolved") return { ok: false, reason: `lead visibility could not be checked (${vis.reason})` }
  return agentId ? { ok: true, kind: "agent", agentId } : { ok: true, kind: "none" }
}

/** The assignment gate's verdict in words a person reads (its own `reason` carries column spellings). */
function handoffWords(l: LeadLaneRow): { eligible: boolean; why: string } {
  const e = evaluateAssignmentEligibility(l.lead_stage, l.lifecycle_state)
  if (!e.ok) return { eligible: false, why: "the AI ISA has not qualified this lead and the lead has not shown positive intent" }
  return { eligible: true, why: e.via === "qualified" ? "the AI ISA qualified this lead" : "the lead gave a positive signal" }
}

/**
 * Each LEAD thread's outcome — THE rule a contact thread uses (lib/kernel/completion-tracking.ts inboxThreadOutcome) over the
 * obligations the lead door opens (lib/communications/inbound-record.ts: manager_completions, kind inbound_response, subject
 * lead) — and the arbiter's proposal (proposeLeadThreadNextAction: a proposal, never an act). Read through the caller's client in
 * the session tenant; a refused read marks every lead thread "not checked" and proposes nothing on it.
 */
async function attachLeadThreadOutcomes(
  supabase: { from: (t: string) => any },
  brokerageId: string,
  leadThreads: InboxThread[],
  messages: InboxMessageRow[],
  leadMap: Map<string, { name: string; state: string | null; row: LeadLaneRow }>,
): Promise<void> {
  const [{ inboxThreadOutcome, humanWords }, { MANAGERS }, { proposeLeadThreadNextAction }, { LEGAL_SEND_WINDOW }] = await Promise.all([
    import("./completion-tracking"), import("./manager-registry"), import("@/lib/ai-isa/followup-arbiter"), import("@/lib/ai-isa/followup-policy"),
  ])
  const ids = leadThreads.map((t) => String(t.lead_id))
  const { data: rows, error } = await supabase
    .from("manager_completions")
    .select("id, subject_type, subject_id, status, stage, due_at, detection, owner_manager, what, evidence, context, closed_at, created_at, attempts")
    .eq("brokerage_id", brokerageId)
    .eq("kind", "inbound_response")
    .eq("subject_type", "lead")
    .in("subject_id", ids)
    .order("created_at", { ascending: false })
    .limit(500)
  const ownerLabel = (k: string | null) => (k && (MANAGERS as Record<string, { label: string } | undefined>)[k]?.label) || (k ? humanWords(k) : "the owning manager")
  const now = new Date()
  for (const t of leadThreads) {
    const leadId = String(t.lead_id)
    const inbound = messages.filter((m) => m.party === "lead" && m.lead_id === leadId && m.direction === "inbound")
    const outcome = inboxThreadOutcome({
      conversationId: `lead:${leadId}`, hasInbound: inbound.length > 0, readError: error ? error.message : null,
      rows: error ? null : ((rows ?? []) as Array<{ subject_id: string | null }>).filter((r) => r.subject_id === leadId) as never,
      ownerLabel, now,
    })
    t.outcome = outcome
    const l = leadMap.get(leadId)?.row
    if (!l) { t.proposal = null; continue }
    const open = ((rows ?? []) as Array<{ subject_id: string | null; status: string; stage: string | null }>).find((r) => r.subject_id === leadId && (r.status === "open" || r.status === "stalled" || r.status === "escalated"))
    const last = [...inbound].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0] ?? null
    const p = proposeLeadThreadNextAction({
      brokerageId,
      lead: {
        id: leadId, hasEmail: !!(l.email ?? "").trim(), mailingVerified: l.mailing_address_verified === true,
        emailOptOut: l.email_opt_out === true, directMailOptOut: l.direct_mail_opt_out === true, dnc: l.dnc_status === true,
        outreachPaused: l.ai_outreach_paused === true, assigned: !!l.agent_id,
      },
      handoff: handoffWords(l),
      outcome: { status: outcome.status, label: outcome.label, stage: open?.stage ?? null },
      inboundAts: inbound.map((m) => m.created_at),
      lastInbound: last ? { at: last.created_at, channel: String(last.channel) } : null,
      sendWindow: LEGAL_SEND_WINDOW,
      now,
    })
    t.proposal = { action: p.action, why: p.why, when: p.when, notChosen: p.notChosen }
  }
}
