/**
 * lib/agents/agent-client-messages.ts
 *
 * Wave 45 — governed client-message loop for the managed agents. The deal-critical
 * managers (Listing Concierge, Deal Coordinator) PROPOSE a seller/buyer update
 * here instead of sending it autonomously; a human approves (or edits) it in the
 * Command Center; APPROVING sends it (portal card) and records the audit trail.
 * Nothing reaches a client without a human in the loop.
 */
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { inferOutreachReason } from "@/lib/kernel/outreach-reasons"
import { evalManagerMessage } from "@/lib/agents/manager-outbound-eval"

/**
 * AUDIENCE "agent" MEANS THE AGENT DECIDES — AND, UNLESS THE PRODUCER SAYS OTHERWISE, THAT THE WORDS ARE THE AGENT'S (wave 159
 * round QZ, lane YJ). A proposal keeps `recipient_contact_id` as the client it is ABOUT (routing, reach and dedupe read it), so
 * the column alone never said who the words were for: approving an agent note posted it to that client's portal. A note for the
 * agent is now delivered to the responsible agent, never to the client. A draft whose body is written TO the client declares
 * `bodyIsForClient`, recorded as this sentence on the rationale the approver reads; no marker means the agent (fail closed,
 * including rows filed before this lane and model-written proposals).
 */
export const CLIENT_READY_NOTE = "Written for the client: approving sends it to them."
export function isNoteForAgent(m: { audience?: string | null; rationale?: string | null }): boolean {
  // Before lane YJ the portal's "agreement needed" note (lib/portal/client-action-dispatch.ts) was filed audience "buyer" though
  // written to the agent: a row still waiting is recognised by its rationale, so approving it cannot post it to the client.
  if ((m.rationale ?? "").includes("showing blocked, BBA not on file")) return true
  return m.audience === "agent" && !(m.rationale ?? "").includes(CLIENT_READY_NOTE)
}

export interface ProposeClientMessageInput {
  brokerageId:           string
  managedAgentSessionId?: string | null
  agentKind:             string
  entityType:            string
  entityId?:             string | null
  recipientContactId?:   string | null
  /** Pre-conversion LEAD recipient (mutually exclusive with recipientContactId). Leads use the
   *  approved pre-consent channels only — email + direct mail. */
  recipientLeadId?:      string | null
  audience:              "seller" | "buyer" | "lead" | "agent"
  /** audience "agent" only: the body is written TO the client, so approving sends it to them (see CLIENT_READY_NOTE). */
  bodyIsForClient?:      boolean
  subject?:              string | null
  body:                  string
  rationale?:            string | null
  channel?:              "portal" | "portal_push" | "email" | "sms" | "voice_drop" | "direct_mail" | null
  /** the one-word WHY for this touch (concierge A.9; lib/kernel/outreach-reasons).
   *  Omitted = inferred from rationale/subject, honestly null when unclear. */
  outreachReason?:       string | null
  /** WAVE 159 round QZ (lane QA): "authority" routes the proposal through THE ONE ACTOR SELECTION at once
   *  (lib/kernel/approval-authority.ts selectDecisionActor, recorded as a route — or a durable escalation when nobody may) and
   *  rings the person it is routed to; omitted keeps the responsible-agent alert below (the sweep routes it later). */
  routeBy?:              "authority" | null
}

export async function proposeClientMessage(
  input: ProposeClientMessageInput, client?: ReturnType<typeof createServiceClient>,
): Promise<{ ok: boolean; id?: string; error?: string; routedTo?: string | null; escalated?: boolean }> {
  const supabase = client ?? createServiceClient()
  if (!input.brokerageId || !input.body?.trim()) return { ok: false, error: "brokerageId + body required" }

  // REVIEWER NOTES (wired 2026-09-03). evalManagerMessage is the deterministic
  // audit instrument (superlatives / ungrounded numbers vs the rationale's
  // facts / Fair-Housing patterns / auto-send). It is NOT a second gate — the
  // runtime gate is evaluateOutbound, run by the producers and again before
  // dispatch in approveClientMessage — so it never blocks. Its findings are put
  // where the approver READS: appended to the rationale, so the human sees the
  // flags beside the draft they are asked to approve.
  let rationale = input.rationale?.split(CLIENT_READY_NOTE).join("").trim() || null
  try {
    const ev = evalManagerMessage({
      managerKind: input.agentKind, subject: input.subject ?? null, body: input.body,
      status: "proposed", allowedFacts: rationale ? [rationale] : [],
    })
    if (!ev.ok) {
      const notes = ev.findings.map((f) => `[${f.dimension}/${f.severity}] ${f.detail}`).join(" ")
      rationale = `${rationale ?? ""}${rationale ? " " : ""}Reviewer notes (automated, not a block): ${notes}`.slice(0, 4000)
    }
  } catch (e) {
    console.error("[proposeClientMessage] outbound eval annotation failed (proposal continues):", (e as Error).message)
  }

  if (input.audience === "agent" && input.bodyIsForClient) rationale = `${rationale ? `${rationale} ` : ""}${CLIENT_READY_NOTE}`

  const { data, error } = await supabase.from("agent_client_messages").insert({
    brokerage_id: input.brokerageId,
    managed_agent_session_id: input.managedAgentSessionId ?? null,
    agent_kind: input.agentKind,
    entity_type: input.entityType,
    entity_id: input.entityId ?? null,
    recipient_contact_id: input.recipientContactId ?? null,
    recipient_lead_id: input.recipientLeadId ?? null,
    audience: input.audience,
    subject: input.subject ?? null,
    body: input.body,
    rationale,
    channel: input.channel ?? "portal",
    outreach_reason: input.outreachReason ?? inferOutreachReason({ rationale: input.rationale, subject: input.subject }),
    status: "proposed",
  }).select("id").single()
  if (error || !data) return { ok: false, error: error?.message ?? "insert failed" }
  const messageId = (data as { id: string }).id

  // REAL-TIME GATE FIRING — alert the responsible agent THE MOMENT the proposal lands
  // (the approval-push cron remains the safety net + 4h manager escalation). Best-effort
  // and idempotent (the cron's alreadyNotified check covers the same key), so a failure
  // here never fails the proposal.
  let routedTo: string | null = null, escalated = false
  try {
    const { resolveResponsibleAgentUserId } = await import("@/lib/intelligence/mobile-approval-queue")
    const { MANAGERS } = await import("@/lib/kernel/manager-registry")
    let selected: string | null | undefined
    if (input.routeBy === "authority") {
      const { selectDecisionActor } = await import("@/lib/kernel/approval-authority")
      const sel = await selectDecisionActor(supabase as never, { brokerageId: input.brokerageId, domain: "routine_message", resource: { kind: "client_message", id: messageId }, record: "route" }).catch(() => null)
      if (sel && sel.ok) {
        selected = sel.decided?.userId ?? null
        routedTo = sel.decided ? `${sel.decided.name} (${sel.decided.seatWords})` : null
        escalated = sel.escalated
      }
    }
    // The selection's answer when it ran (null = nobody available: the escalation row it wrote is the bell); the legacy
    // responsible-agent alert only where it did not run.
    const agentUserId = selected !== undefined ? selected : await resolveResponsibleAgentUserId(supabase, {
      recipient_contact_id: input.recipientContactId ?? null,
      entity_type: input.entityType ?? null,
      entity_id: input.entityId ?? null,
    })
    if (agentUserId) {
      const label = (input.agentKind in MANAGERS)
        ? MANAGERS[input.agentKind as keyof typeof MANAGERS].label
        : "A manager"
      await sentinelWrite(supabase, supabase.from("notifications").insert({
        user_id: agentUserId, brokerage_id: input.brokerageId, type: "approval_needed",
        title: `${label} needs your approval`,
        body: input.subject ? `${input.subject} — tap to review & approve.` : "A client message is awaiting your approval — tap to review.",
        entity_type: "agent_client_message", entity_id: messageId, priority: "medium", is_read: false,
      }), { table: "notifications", flow: "agent_client_messages_notify", brokerageId: input.brokerageId, reason: "in-app notification — a lost row is a missed bell, never the business write it follows" })
    }
  } catch (e) {
    console.error("[proposeClientMessage] real-time approval alert failed:", e)
  }

  return { ok: true, id: messageId, routedTo, escalated }
}

/**
 * THE AI ISA'S OWN MESSAGE TO A CLIENT — SENT UNDER A GRANT, OR HELD FOR A PERSON (wave 159 round QZ, lane QA; owner DIRECTIVE §2:
 * "AI ISA is a machine actor under explicit scoped policy grants … never self-grants", and the fail-closed rule). `send` is the
 * real dispatcher call; its autonomy gate (lib/providers/dispatch.ts autonomyGate → machineGrantCoversSend) decides whether a
 * standing grant a person recorded covers this channel, purpose and client. Covered: the send continues through the grant's
 * other gates (suppression, consent, quiet hours, de-conflict, spend) and its result is returned as it is. HELD: the draft is NOT
 * dropped — it becomes a proposal (agent_kind "ai_isa") routed by the one actor selection to the person who decides it (the
 * assigned agent or human ISA first), who approves, edits or rejects it on their decision card; approving sends it as a person's
 * decision. Any other refusal is returned as the refusal — never logged as a send. Nothing here creates a grant.
 */
export async function sendOrHoldMachineMessage(
  input: {
    brokerageId: string
    contactId: string
    channel: "email" | "sms" | "portal"
    audience: "buyer" | "seller"
    subject?: string | null
    /** The draft a person would read — plain text. */
    body: string
    /** Why the AI ISA drafted it, in words (shown on the card). */
    why: string
    outreachReason?: string | null
    send: () => Promise<{ success: boolean; providerKey?: string; error?: string; messageId?: string }>
  },
  client?: ReturnType<typeof createServiceClient>,
): Promise<
  | { outcome: "sent"; providerKey: string | null; messageId: string | null }
  | { outcome: "held"; proposalId: string; routedTo: string | null; escalated: boolean; heldBecause: string }
  | { outcome: "refused"; providerKey: string | null; error: string }
> {
  const r = await input.send()
  if (r.success) return { outcome: "sent", providerKey: r.providerKey ?? null, messageId: r.messageId ?? null }
  if (r.providerKey !== "autonomy_gate") return { outcome: "refused", providerKey: r.providerKey ?? null, error: r.error ?? "the send was refused" }
  const heldBecause = String(r.error ?? "held for a person").replace(/^Outbound held:\s*/, "")
  // One card per client and channel: while an earlier held draft still waits for its person, a later engagement does not stack a
  // second one on them (the stale-contact sweep runs daily). A refused read files the new draft — a duplicate card, never a drop.
  const supabase = client ?? createServiceClient()
  const { data: waiting, error: waitErr } = await supabase.from("agent_client_messages").select("id")
    .eq("brokerage_id", input.brokerageId).eq("recipient_contact_id", input.contactId).eq("agent_kind", "ai_isa").eq("channel", input.channel).eq("status", "proposed")
    .limit(1).maybeSingle()
  if (!waitErr && waiting) return { outcome: "held", proposalId: (waiting as { id: string }).id, routedTo: null, escalated: false, heldBecause: `${heldBecause} (an earlier draft for this client is still waiting for a person)` }
  const proposed = await proposeClientMessage({
    brokerageId: input.brokerageId, agentKind: "ai_isa", entityType: "contact", entityId: input.contactId, recipientContactId: input.contactId,
    audience: input.audience, subject: input.subject ?? null, body: input.body, channel: input.channel, outreachReason: input.outreachReason ?? null,
    rationale: `${input.why} Held for a person: ${heldBecause}`.slice(0, 1500), routeBy: "authority",
  }, supabase)
  if (!proposed.ok || !proposed.id) return { outcome: "refused", providerKey: "autonomy_gate", error: `held, and the draft could not be filed for a person (${proposed.error ?? "insert failed"})` }
  return { outcome: "held", proposalId: proposed.id, routedTo: proposed.routedTo ?? null, escalated: proposed.escalated === true, heldBecause }
}

export interface ClientMessageResult { status: "sent" | "skipped" | "failed"; result: Record<string, unknown> }

/**
 * Approve + SEND a proposed client message. Claims the row (proposed → approved),
 * delivers it to the recipient's portal (best-effort), stamps sent. `editedBody`
 * lets the human revise before it goes out. Idempotent — only proposed/approved
 * rows send. Never throws.
 *
 * `approverUserId` MAY be null, and null means exactly one thing: NO HUMAN
 * APPROVED THIS. It is the shape a settings-authorised auto-send takes
 * (lib/ai-isa/lead-action-plan.ts — the brokerage's own `require_broker_approval
 * = false` is the standing authorisation, and there is no person to name).
 * Recording the machine's send under some human's user id would be a false audit
 * trail, and `agent_client_messages.approved_by` is a NULLABLE FK to users(id)
 * precisely so the honest answer fits. Every caller that HAS a human still passes
 * one; the release path stamps its own rationale so a null approver is never
 * ambiguous.
 */
export async function approveClientMessage(
  messageId: string, approverUserId: string | null, editedBody?: string,
  client?: ReturnType<typeof createServiceClient>,
  ledgerOpts?: { reasonCode?: import("@/lib/kernel/action-ledger").ActionReasonCode; reasonDetail?: string },
  /** WAVE 159 (lane 159A0b, §7.1 item 1): the SESSION tenant of a human door. Given, the claim matches only a message of that
   *  brokerage, so a message id from another tenant claims nothing and sends nothing. The door asks reach first; this is the floor. */
  pin?: { brokerageId: string },
): Promise<ClientMessageResult> {
  const supabase = client ?? createServiceClient()
  if (pin && !pin.brokerageId) return { status: "failed", result: { error: "no session brokerage — nothing was claimed" } }
  // ACTION LEDGER (wave 98, lane 98B): the proposal IS the unit of "once" — whoever releases it
  // (a human in the Command Center, the lead-plan governor, a voice delegation) and however many
  // times, it sends at most once. WHY: the caller's reason, else HUMAN_REQUESTED when a person
  // approved it; an autonomous release with no stated reason records UNSPECIFIED (a finding).
  const ledger = {
    cycle: `agent_client_message:${messageId}`,
    reasonCode: ledgerOpts?.reasonCode ?? (approverUserId ? "HUMAN_REQUESTED" as const : undefined),
    reasonDetail: ledgerOpts?.reasonDetail,
  }
  const patch: Record<string, unknown> = { status: "approved", approved_by: approverUserId ?? null, approved_at: new Date().toISOString() }
  if (editedBody?.trim()) patch.body = editedBody
  let claim = supabase.from("agent_client_messages")
    .update(patch).eq("id", messageId).in("status", ["proposed", "approved"])
  if (pin) claim = claim.eq("brokerage_id", pin.brokerageId)
  const { data: claimed, error: claimErr } = await claim
    .select("brokerage_id, entity_type, entity_id, recipient_contact_id, recipient_lead_id, audience, subject, body, channel, rationale").single()
  if (claimErr) return { status: "failed", result: { error: `Could not claim the message for sending: ${claimErr.message}` } }
  if (!claimed) return { status: "skipped", result: { reason: "not in proposed/approved state" } }
  const m = claimed as { brokerage_id: string; entity_type: string; entity_id: string | null; recipient_contact_id: string | null; recipient_lead_id: string | null; audience: string; subject: string | null; body: string; channel: string; rationale?: string | null }

  // WAVE 107B — PROCUREMENT APPROVAL. A proposal on a vendor_booking in status 'requested' IS the
  // procurement approval (lib/kernel/procurement.ts requestProcurement put it here): approving it BOOKS
  // the request through the existing booking writer before the approved draft is delivered. A refused
  // booking fails the message — the human must never read "approved" over a request that did not book.
  if (m.entity_type === "vendor_booking" && m.entity_id) {
    const { approveProcurementRequest } = await import("@/lib/kernel/procurement")
    const booked = await approveProcurementRequest(supabase, { brokerageId: m.brokerage_id, bookingId: m.entity_id, approverUserId })
    if (!booked.ok && !booked.notProcurement) return await fail(supabase, messageId, `procurement booking refused: ${booked.error}`)
  }

  // WAVE 83C — a PRINTED client message carries a TRACKED QR (82D open item:
  // agent-client-message direct mail passed no qrScanUrl). ONE registered code
  // per approved message, minted/reused through THE ONE minter; null (and
  // said) when the mint refuses — the piece still mails with its CTA.
  const printedQrScanUrl = async (): Promise<string | null> => {
    try {
      const { mintTrackedQr } = await import("@/lib/marketing/tracked-qr")
      const minted = await mintTrackedQr({ brokerageId: m.brokerage_id, label: `agent_client_message:${messageId}`, purpose: "campaign" }, supabase as any)
      if (!minted) console.error(`[agent-client-messages] no tracked QR for message ${messageId} — the piece mails without one`)
      return minted?.scanUrl ?? null
    } catch (err) {
      console.error(`[agent-client-messages] tracked QR unavailable for message ${messageId}:`, (err as Error)?.message)
      return null
    }
  }

  const channel = m.channel ?? "portal"
  // ACTION LEDGER FOR THE PORTAL HOP (lane 140O, LAW 5). Email / SMS / direct mail already run
  // inside withActionLedger through the dispatcher (`ledger` above); the portal card and the
  // approved-draft notification were the two consequential writes with NO evidence row. Same
  // cycle (the proposal is the unit of once), the portal egress vocabulary
  // (lib/portal/portal-message-egress.ts: action comms.portal.send, provider "portal", risk
  // COMMUNICATION); a replayed claim IS the earlier delivery — never a second card. Each write
  // `.select()`s its row and COUNTS it (§3): a write that returned no row is a failure, not a send.
  const portalHop = async (subject: { type: string; id: string }, write: () => Promise<{ id: string | null; error: string | null }>) => {
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    return withActionLedger<{ id: string | null; error: string | null }>({
      brokerageId: m.brokerage_id, action: "comms.portal.send", channel,
      actor: approverUserId ? { type: "user", userId: approverUserId } : { type: "system" },
      subject, reasonCode: ledger.reasonCode ?? null, reasonDetail: ledger.reasonDetail ?? null, cycle: ledger.cycle,
      riskClass: "COMMUNICATION", systemSource: "agent_client_message",
      detail: { agent_client_message_id: messageId, entity_type: m.entity_type, audience: m.audience },
    }, write, {
      settle: (r) => r.error || !r.id
        ? { status: "failed", outcome: "insert_refused", provider: "portal", error: r.error ?? "no row" }
        : { status: "executed", outcome: "delivered_to_portal", provider: "portal", providerRef: r.id, costUsd: 0 },
      replay: (claim) => claim.kind === "replay"
        ? { id: claim.entry.provider_ref ?? null, error: null }
        : { id: null, error: claim.kind === "refused" ? claim.error : `portal delivery ${claim.kind === "unknown" ? "outcome unknown" : "already in flight"} — not re-sent` },
    }, { client: supabase })
  }

  try {
    if (isNoteForAgent(m)) {
      // A NOTE FOR THE AGENT (recruiting outreach, a partner thank-you, a coaching or risk brief, a client's portal request):
      // approving delivers it to the responsible agent's notifications, on any channel, whoever the row is about. The person
      // sends it themselves; the client gets nothing from this path (lane YJ).
      const { resolveResponsibleAgentUserId } = await import("@/lib/intelligence/mobile-approval-queue")
      const agentUserId = (await resolveResponsibleAgentUserId(supabase, {
        recipient_contact_id: m.recipient_contact_id, entity_type: m.entity_type, entity_id: m.entity_id,
      })) ?? (m.recipient_contact_id ? approverUserId : null)
      if (!agentUserId) return await fail(supabase, messageId, "no responsible agent to deliver the approved draft to")
      const hop = await portalHop({ type: "user", id: agentUserId }, async () => {
        const { data, error } = await supabase.from("notifications").insert({
          user_id: agentUserId, brokerage_id: m.brokerage_id, type: "approved_draft",
          title: m.subject ?? "Approved draft ready to send",
          body: m.body.slice(0, 2000),
          entity_type: "agent_client_message", entity_id: messageId, priority: "medium", is_read: false,
        }).select("id").maybeSingle()
        return { id: (data as { id?: string } | null)?.id ?? null, error: error?.message ?? null }
      })
      if (hop.error || !hop.id) return await fail(supabase, messageId, `draft delivery failed: ${hop.error ?? "no row written"}`)
    } else if (m.recipient_lead_id && !m.recipient_contact_id) {
      // LEAD recipient (pre-conversion, no contact row) — email + direct mail ONLY. Leads carry
      // no phone-consent columns and have no portal surface, so other channels are rejected.
      const { data: ld, error: ldErr } = await supabase.from("leads")
        .select("contact_id, status, email, first_name, last_name, email_opt_out, direct_mail_opt_out, mailing_address, mailing_address_verified, mailing_city, mailing_state, mailing_zip")
        .eq("id", m.recipient_lead_id).maybeSingle()
      // A refused read is a refusal (fail closed) — never "no lead" and never a send on a row we could not see.
      if (ldErr) return await fail(supabase, messageId, `the recipient lead could not be read: ${ldErr.message}`)
      const lead = ld as { contact_id?: string | null; email?: string | null; first_name?: string | null; last_name?: string | null; email_opt_out?: boolean | null; direct_mail_opt_out?: boolean | null; mailing_address?: string | null; mailing_address_verified?: boolean | null; mailing_city?: string | null; mailing_state?: string | null; mailing_zip?: string | null } | null
      if (!lead) return await fail(supabase, messageId, "no recipient lead for this channel")
      // OWNER RULING 15 (wave 145, lane 145Z — lane 145E Outside-lane 4; contract C2): a lead with a contact_id is OUT of the
      // lead domain — communication continues on the contact. Defence in depth beside the conversion deactivator
      // (lib/contact-promotion/lead-deactivator.ts), which supersedes these messages; an approval that races it still refuses.
      const { isInLeadDomain } = await import("@/lib/contact-promotion/lead-domain-boundary")
      // A rejected lead is closed: an approval after the rejection still sends nothing (wave 159 QZ pass 11, lane YK).
      const { isLeadRejected, LEAD_REJECTED_REFUSAL } = await import("@/app/types/lead-management")
      if (isLeadRejected((ld as { status?: string | null }).status)) return await fail(supabase, messageId, LEAD_REJECTED_REFUSAL)
      if (!isInLeadDomain({ id: m.recipient_lead_id, contact_id: lead.contact_id ?? null })) {
        return await fail(supabase, messageId, "superseded: the lead converted to a contact — communication continues on the contact (ruling 15)")
      }

      if (channel === "email") {
        const { canDispatchToContact } = await import("@/lib/compliance/contact-channel-gate")
        const gate = canDispatchToContact({ email_opt_out: lead.email_opt_out }, "email")
        if (!gate.allowed) return await fail(supabase, messageId, gate.reason ?? "blocked by compliance gate")
        if (!lead.email) return await fail(supabase, messageId, "lead has no email")
        const { dispatchEmail } = await import("@/lib/providers/dispatch")
        const r = await dispatchEmail({ brokerageId: m.brokerage_id, leadId: m.recipient_lead_id, from: "", to: lead.email, subject: m.subject ?? "An update from your agent", html: `<p>${m.body.replace(/\n/g, "<br/>")}</p>`, text: m.body, channelPurpose: "update", systemSource: "agent_client_message", ledger })
        if (!r.success) return await fail(supabase, messageId, r.error ?? "email send failed")
      } else if (channel === "direct_mail") {
        if (lead.direct_mail_opt_out) return await fail(supabase, messageId, "lead opted out of direct mail")
        const presetId = (m.subject && /preset:/.test(m.subject)) ? m.subject.replace(/.*preset:/, "").trim() : null
        if (!presetId) return await fail(supabase, messageId, "direct_mail needs a preset (subject 'preset:<id>')")
        if (!lead.mailing_address || !lead.mailing_address_verified || !lead.mailing_city || !lead.mailing_state || !lead.mailing_zip)
          return await fail(supabase, messageId, "no deliverable mailing address on file")
        const { orchestratePresetSend } = await import("@/lib/direct-mail/orchestrate-preset-send")
        const r = await orchestratePresetSend({
          brokerageId: m.brokerage_id, presetId, leadId: m.recipient_lead_id,
          recipientName: `${lead.first_name ?? ""} ${lead.last_name ?? ""}`.trim() || "Neighbor",
          mailingAddress: lead.mailing_address, city: lead.mailing_city, state: lead.mailing_state, zip: lead.mailing_zip,
          qrScanUrl: await printedQrScanUrl(),
          systemSource: "agent_client_message",
          clientMessageId: messageId,
        })
        if (!r.success) return await fail(supabase, messageId, r.error ?? r.fellBackReason ?? "direct mail send failed")
      } else {
        return await fail(supabase, messageId, "leads support email + direct mail only")
      }
    } else if (channel === "sms" || channel === "voice_drop" || channel === "email") {
      // Direct channels need the contact's identifier + the canonical suppression gate
      // (TCPA consent, DNC, per-channel opt-out / unsubscribe) — one source of truth.
      const { canDispatchToContact, honorsChannelPreference, CONTACT_CONSENT_COLUMNS, CONTACT_PREFERENCE_COLUMN } = await import("@/lib/compliance/contact-channel-gate")
      const { data: c } = await supabase.from("contacts")
        .select(`email, phone, first_name, ${CONTACT_PREFERENCE_COLUMN}, ${CONTACT_CONSENT_COLUMNS}`).eq("id", m.recipient_contact_id ?? "").maybeSingle()
      const contact = c as ({ email?: string | null; phone?: string | null; first_name?: string | null; preferred_channel?: string | null } & import("@/lib/compliance/contact-channel-gate").ContactConsentState) | null
      if (!contact) return await fail(supabase, messageId, "no recipient contact for this channel")
      // Wave 159 (159E1, G159-14 follow-up — addendum §J): the gate reads the evidence-backed answer, never the flag alone.
      if (channel !== "email") contact.phone_consent_evidence = await (await import("@/lib/kernel/compliance/require-contact-consent")).phoneConsentEvidenceFor(supabase as any, { brokerageId: m.brokerage_id, contactId: m.recipient_contact_id, phone: contact.phone ?? null })

      // HARD pre-dispatch compliance gate — blocks before any provider is called.
      const gate = canDispatchToContact(contact, channel as import("@/lib/compliance/contact-channel-gate").DispatchChannel)
      if (!gate.allowed) return await fail(supabase, messageId, gate.reason ?? "blocked by compliance gate")

      // CHANNEL PREFERENCE gate — consent says it's legal; this says the contact actually
      // wants this channel. A manager's SMS to an email-only contact is blocked here (the
      // human re-proposes on the preferred rail). Portal/social/no-preference never block.
      const prefGate = honorsChannelPreference(contact.preferred_channel ?? null, channel as import("@/lib/compliance/contact-channel-gate").DispatchChannel)
      if (!prefGate.allowed) return await fail(supabase, messageId, prefGate.reason ?? "blocked by channel preference")

      if (channel === "sms" || channel === "voice_drop") {
        if (!contact.phone) return await fail(supabase, messageId, "contact has no phone")
        if (channel === "sms") {
          const { dispatchSms } = await import("@/lib/providers/dispatch")
          const r = await dispatchSms({ brokerageId: m.brokerage_id, contactId: m.recipient_contact_id ?? undefined, to: contact.phone, message: m.body, systemSource: "agent_client_message", channelPurpose: "update", ledger }) // D11 (157R.1): the client's own matter, as its email twin states
          if (!r.success) return await fail(supabase, messageId, r.error ?? "sms send failed")
        } else {
          // voice_drop: deliver a ringless voicemail when the manager supplied a preset.
          const presetId = (m.subject && /preset:/.test(m.subject)) ? m.subject.replace(/.*preset:/, "").trim() : null
          if (!presetId) return await fail(supabase, messageId, "voice_drop needs a voicemail preset (subject 'preset:<id>')")
          const { orchestrateVoicedropSend } = await import("@/lib/voicedrop/orchestrate-voicedrop-send")
          const r = await orchestrateVoicedropSend({ brokerageId: m.brokerage_id, presetId, contactId: m.recipient_contact_id ?? undefined, toPhone: contact.phone, recipientFirstName: contact.first_name ?? null, systemSource: "agent_client_message" })
          const { CAMPAIGN_VOICEMAIL_HELD } = await import("@/lib/communication/call-disclosures")
          if (!(r as { success?: boolean }).success) return await fail(supabase, messageId, (r as { error?: string }).error === CAMPAIGN_VOICEMAIL_HELD ? "held until a toll-free opt-out line exists" : "voice drop failed")
        }
      } else {
        // email
        if (!contact.email) return await fail(supabase, messageId, "contact has no email")
        const { dispatchEmail } = await import("@/lib/providers/dispatch")
        const r = await dispatchEmail({ brokerageId: m.brokerage_id, contactId: m.recipient_contact_id ?? undefined, from: "", to: contact.email, subject: m.subject ?? "An update from your agent", html: `<p>${m.body.replace(/\n/g, "<br/>")}</p>`, text: m.body, channelPurpose: "update", systemSource: "agent_client_message", ledger })
        if (!r.success) return await fail(supabase, messageId, r.error ?? "email send failed")
      }
    } else if (channel === "direct_mail") {
      // DIRECT MAIL — its own gate (direct_mail_opt_out, not TCPA/CAN-SPAM): resolve the
      // deliverable mailing address, then dispatch the preset (subject 'preset:<id>') through
      // the existing Lob orchestrator. Skips cleanly when there's no preset / no good address.
      if (!m.recipient_contact_id) return await fail(supabase, messageId, "direct mail needs a recipient contact")
      const { data: dmc } = await supabase.from("contacts")
        .select("first_name, last_name, direct_mail_opt_out").eq("id", m.recipient_contact_id).maybeSingle()
      const dm = dmc as { first_name?: string | null; last_name?: string | null; direct_mail_opt_out?: boolean | null } | null
      if (!dm) return await fail(supabase, messageId, "no recipient contact for direct mail")
      if (dm.direct_mail_opt_out) return await fail(supabase, messageId, "contact opted out of direct mail")
      const presetId = (m.subject && /preset:/.test(m.subject)) ? m.subject.replace(/.*preset:/, "").trim() : null
      if (!presetId) return await fail(supabase, messageId, "direct_mail needs a preset (subject 'preset:<id>')")
      const { resolveMailingAddressForContact } = await import("@/lib/contacts/resolve-mailing-address")
      const addr = await resolveMailingAddressForContact({ contactId: m.recipient_contact_id, brokerageId: m.brokerage_id })
      if (!addr) return await fail(supabase, messageId, "no deliverable mailing address on file")
      const { orchestratePresetSend } = await import("@/lib/direct-mail/orchestrate-preset-send")
      const r = await orchestratePresetSend({
        brokerageId: m.brokerage_id, presetId, contactId: m.recipient_contact_id,
        recipientName: `${dm.first_name ?? ""} ${dm.last_name ?? ""}`.trim() || "Neighbor",
        mailingAddress: addr.street, city: addr.city, state: addr.state, zip: addr.zip,
        qrScanUrl: await printedQrScanUrl(),
        systemSource: "agent_client_message",
        clientMessageId: messageId,
      })
      if (!r.success) return await fail(supabase, messageId, r.error ?? r.fellBackReason ?? "direct mail send failed")
    } else {
      // portal / portal_push → write the canonical portal card DIRECTLY.
      // (Previously this emitted the string "agent_message_received" — which is not a
      // KernelEvent enum member, has no PORTAL_UPDATE_TEMPLATES entry, and no portal-stream
      // translation — so an approved portal-channel message NEVER rendered for the client.
      // transparency_updates is the canonical "what happened on my deal" card the portal
      // reads; writing it directly makes the final hop provable.)
      //
      if (!m.recipient_contact_id) return await fail(supabase, messageId, "portal channel needs a recipient contact")
      // MEETING RECAP (round 41): a recap proposal (entity_type 'meeting_recap',
      // entity_id = the voice_calls meeting id) renders as the portal's DISTINCT
      // "Meeting recap" card — its own update_type; the deterministic subject
      // carries the meeting date. Only the human-approved authored recap ships;
      // the transcript never leaves the internal ledger.
      const isMeetingRecap = m.entity_type === "meeting_recap"
      const contactId = m.recipient_contact_id
      const card = await portalHop({ type: "contact", id: contactId }, async () => {
        const { data, error } = await supabase.from("transparency_updates").insert({
          brokerage_id:           m.brokerage_id,
          contact_id:             contactId,
          title:                  m.subject ?? "An update from your agent",
          plain_language_summary: m.body,
          message:                m.body,
          update_type:            isMeetingRecap ? "meeting_recap" : "agent_message",
          is_visible_to_client:   true,
          metadata:               { audience: m.audience, channel, human_approved: true, agent_client_message_id: messageId, ...(isMeetingRecap ? { meeting_voice_call_id: m.entity_id } : {}) },
          created_at:             new Date().toISOString(),
        }).select("id").maybeSingle()
        return { id: (data as { id?: string } | null)?.id ?? null, error: error?.message ?? null }
      })
      if (card.error || !card.id) return await fail(supabase, messageId, `portal card write failed: ${card.error ?? "no row written"}`)

      // SELLER UPDATE VIDEO — also materialize the rich seller_updates row the listing dashboard's
      // AgentUpdateVideoCard reads (nothing wrote that table, so the avatar update never surfaced
      // there). Best-effort: the transparency card above already delivered the update regardless.
      if (m.entity_type === "seller_update_video" && m.entity_id) {
        try {
          const { materializeSellerUpdate } = await import("@/lib/agents/seller-update-reel-producer")
          await materializeSellerUpdate(supabase, {
            brokerageId: m.brokerage_id, listingId: m.entity_id, sellerContactId: m.recipient_contact_id,
            subject: m.subject, body: m.body,
          })
        } catch { /* non-blocking — generic portal card already delivered */ }
      }
    }
  } catch (e) {
    return await fail(supabase, messageId, (e as Error).message)
  }
  await supabase.from("agent_client_messages").update({ status: "sent", sent_at: new Date().toISOString() }).eq("id", messageId)
  // WAVE 153 (lane 153R — owner B11, census row education_pieces): a SENT client lesson is an event downstream can learn from
  // (it emitted nothing). The reactor stamps the delivery receipt on the lesson's assignment (lib/education/education-delivery-
  // outcome.ts). Best-effort: the send already happened; a lost event is logged, never thrown.
  if (m.entity_type === "learning_module" && m.entity_id && m.recipient_contact_id) {
    try {
      const { emitKernelEvent } = await import("@/lib/kernel/emit")
      const { KernelEvent } = await import("@/lib/kernel/events")
      const ev = await emitKernelEvent({
        event: KernelEvent.CLIENT_EDUCATION_DELIVERED, brokerageId: m.brokerage_id, entityType: "contact", entityId: m.recipient_contact_id,
        contactId: m.recipient_contact_id, source: "system",
        metadata: { module_id: m.entity_id, agent_client_message_id: messageId, channel: m.channel },
        dedupeKey: `client_education_delivered:${messageId}`, client: supabase,
      })
      if (ev.error) console.error(`[agent-client-messages] client_education_delivered not recorded for message ${messageId}: ${ev.error}`)
    } catch (e) {
      console.error(`[agent-client-messages] client_education_delivered emit threw for message ${messageId}:`, (e as Error)?.message)
    }
  }
  return { status: "sent", result: { message_id: messageId, channel: m.channel } }
}

async function fail(supabase: ReturnType<typeof createServiceClient>, messageId: string, reason: string): Promise<ClientMessageResult> {
  await sentinelWrite(supabase, supabase.from("agent_client_messages").update({ status: "failed", send_error: reason }).eq("id", messageId), { table: "agent_client_messages", flow: "client_message_failed_stamp", reason: "failure stamp; the failure is returned in the same step" })
  return { status: "failed", result: { error: reason } }
}

export async function rejectClientMessage(
  messageId: string, approverUserId: string, client?: ReturnType<typeof createServiceClient>,
  /** WHY the human said no — one sentence stored on the rejection ("agent feedback: …").
   *  Outcome learning reads it so the managers learn direction, not just a score. */
  reason?: string,
  /** WAVE 159 (lane 159A0b, §7.1 item 1): the SESSION tenant of a human door — the reject matches only that brokerage's message. */
  pin?: { brokerageId: string },
): Promise<{ ok: boolean }> {
  const supabase = client ?? createServiceClient()
  if (pin && !pin.brokerageId) return { ok: false }
  const patch: Record<string, unknown> = { status: "rejected", approved_by: approverUserId, approved_at: new Date().toISOString() }
  if (reason?.trim()) patch.send_error = `agent feedback: ${reason.trim().slice(0, 300)}`
  let rej = supabase.from("agent_client_messages")
    .update(patch)
    .eq("id", messageId).eq("status", "proposed")
  if (pin) rej = rej.eq("brokerage_id", pin.brokerageId)
  const { data, error: rejectErr } = await rej.select("id, brokerage_id, entity_type, entity_id").maybeSingle()
  if (rejectErr) return { ok: false }
  // WAVE 107B — rejecting a procurement approval DECLINES the request (requested → cancelled).
  const r = data as { brokerage_id?: string; entity_type?: string; entity_id?: string | null } | null
  if (r?.entity_type === "vendor_booking" && r.entity_id && r.brokerage_id) {
    const { declineProcurementRequest } = await import("@/lib/kernel/procurement")
    const d = await declineProcurementRequest(supabase, { brokerageId: r.brokerage_id, bookingId: r.entity_id, approverUserId, reason: reason ?? null })
    if (!d.ok && !d.notProcurement) console.error(`[agent-client-messages] procurement decline refused for booking ${r.entity_id}: ${d.error}`)
  }
  return { ok: !!data }
}

/**
 * WAVE 159 round QZ (lane QA, directive §2 — "AI ISA may prepare, edit, approve/release low-risk routine communications when a
 * recorded standing policy permits it and all consent, rights, brand, quiet hours, spend and audience gates pass"): the AI ISA's
 * RELEASE of a routine client message, as a MACHINE actor. The kernel gathers every fact live and decides
 * (lib/kernel/approval-authority.ts gatherMachineReleaseFacts → decideMachineRelease); this sender then releases through
 * approveClientMessage with approved_by EMPTY — the machine never stamps a person's approval — and the grant, its digest and
 * revision, the message version, the purpose and the machine identity on the ledger receipt (its own key — MN2b, below). The
 * DECISION inside it takes the SAME claim key a person's decision card takes (decideWithClaim), so a person and the machine
 * deciding at once produce one decision. A
 * held release is ledgered with every reason and the message stays waiting for a person. `actor.kind` other than "ai_isa" (a
 * scheduler, a cron, a person) is refused: a scheduler is never an approver.
 */
export async function releaseClientMessageAsMachine(input: {
  brokerageId: string; messageId: string; actor: { kind: string }; stampApprovedBy?: string | null; preparedRevision?: string | null; now?: Date
}, client?: ReturnType<typeof createServiceClient>): Promise<{ ok: true; status: ClientMessageResult["status"]; grantId: string; revision: string } | { ok: false; reasons: string[] }> {
  const supabase = client ?? createServiceClient()
  const now = input.now ?? new Date()
  const authority = await import("@/lib/kernel/approval-authority")
  const gathered = await authority.gatherMachineReleaseFacts(supabase, { ...input, now })
  if (!gathered.ok) return { ok: false, reasons: gathered.reasons }
  const decision = authority.decideMachineRelease(gathered.facts)
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  if (decision.decision === "held") {
    const holdReceipt = await withActionLedger({
      brokerageId: input.brokerageId, action: authority.MACHINE_GRANT_ACTIONS.held, actor: { type: "manager", managerKey: "ai_isa" },
      subject: { type: "agent_client_message", id: input.messageId },
      idempotencyKey: `authority:machine_hold:${input.messageId}:${decision.revision}:${authority.approvalFingerprint({ r: decision.reasons, a: input.actor.kind })}`,
      reasonCode: "NO_ACTION_NEEDED", reasonDetail: decision.reasons.join("; ").slice(0, 500),
      detail: { revision: decision.revision, reasons: decision.reasons, asked_by: input.actor.kind, held_for: "a person on the decision card" },
    }, async (): Promise<{ ok: boolean; error?: string }> => ({ ok: true }), {
      settle: () => ({ status: "skipped", outcome: "held_for_a_person" }),
      // A refused claim is not a recorded hold — the reasons say the hold left no receipt.
      replay: (claim) => (claim.kind === "refused" ? { ok: false, error: claim.error } : { ok: true }),
    }, { client: supabase, now })
    if (holdReceipt && holdReceipt.ok === false) return { ok: false, reasons: [...decision.reasons, `the hold could not be recorded on the action ledger (${holdReceipt.error ?? "refused"})`] }
    return { ok: false, reasons: decision.reasons }
  }
  const REASON: Record<string, import("@/lib/kernel/action-ledger").ActionReasonCode> = { deal_coordinator: "TRANSACTION_MILESTONE", listing_concierge: "SERVICE_NOTICE", shopping_agent: "BUYER_PROPERTY_MATCH" }
  // THE RELEASE HAS ITS OWN RECEIPT (wave 159 Dec 23 round B, lane MN2b — review B P1-3). The grant's release receipt (action
  // authority.machine_release.approve, the grant id on it — what the daily cap counts) is claimed on the MACHINE's own key, never
  // the decision key a person's card takes: a cap hold there settles `skipped` and leaves the person's key untouched, so the
  // person who later approves is recorded as themselves, never as the AI ISA and never against the grant, and the machine's held
  // or failed attempts never count toward the ledger's loop stop on the person's key. Inside it the decision is still claimed on
  // that shared key (decideWithClaim — a person and the machine deciding at once produce ONE decision), which the machine takes
  // only when no person has acted on the message.
  // THE GRANT IS PART OF THE KEY (lane MN3 — review FIX2 P1-1). A re-claim (lib/kernel/action-ledger.ts rereadWinner) rewrites
  // status and attempts, never detail: keyed on the message alone, a release held under grant A and re-claimed after A was replaced
  // by grant B still said grant A — so B's daily cap (machineGrantReleaseWithinCap, readMachineGrantFacts releasedToday, both
  // filtered on detail.grant_id) never counted it, a whole backlog went out under B, and the receipts named the revoked grant. A
  // grant is never edited in place (app/actions/command-center.ts recordMachineGrantAction mints a new id for every signing), so
  // one key per message version per grant means the row in flight always names the grant that is actually running.
  const held: { cap: string | null; decision: string | null } = { cap: null, decision: null }
  const releaseKey = `authority:machine_release:${input.messageId}:${decision.revision}:${decision.grantId}`
  const released = await withActionLedger<{ ok: boolean; ran: boolean; status: ClientMessageResult["status"] | null }>({
    brokerageId: input.brokerageId, action: authority.MACHINE_GRANT_ACTIONS.release, actor: { type: "manager", managerKey: "ai_isa" },
    subject: { type: "agent_client_message", id: input.messageId }, idempotencyKey: releaseKey, riskClass: "COMMUNICATION",
    detail: { verdict: "approve", revision: decision.revision, grant_id: decision.grantId, grant_digest: decision.grantDigest, grant_revision: decision.grantRevision, machine_user_id: decision.machineUserId, purpose: gathered.message.agentKind, approved_by: null },
  }, async () => {
    // THE DAILY CAP, COUNTED INSIDE THE CLAIM (lane MN2 — review A P2-4): this release's receipt is inserted first; counted with
    // every other executed or in-flight release under the grant (by when each was claimed or settled), over the cap it releases
    // nothing and the message keeps waiting for a person (lib/kernel/approval-authority.ts machineGrantReleaseWithinCap).
    const maxPerDay = gathered.facts.grants.find((x) => x.grant.id === decision.grantId)?.grant.max_per_day ?? null
    const cap = await authority.machineGrantReleaseWithinCap(supabase, { brokerageId: input.brokerageId, grantId: decision.grantId, maxPerDay, now })
    if (!cap.ok) { held.cap = cap.reason; return { ok: false, ran: false, status: null } }
    const claimed = await authority.decideWithClaim(supabase, {
      brokerageId: input.brokerageId, actor: { type: "manager", managerKey: "ai_isa" },
      resource: { kind: "client_message", id: input.messageId, revision: decision.revision }, verdict: "approve",
      detail: { released_under: releaseKey, approved_by: null }, now,
    }, async (): Promise<{ ok: boolean; status: ClientMessageResult["status"] }> => {
      const res = await approveClientMessage(input.messageId, null, undefined, supabase, {
        reasonCode: REASON[String(gathered.message.agentKind ?? "")] ?? "SERVICE_NOTICE",
        reasonDetail: `AI ISA release under standing grant ${decision.grantId} (revision ${decision.grantRevision}) for message version ${decision.revision}`,
      }, { brokerageId: input.brokerageId })
      return { ok: res.status === "sent", status: res.status }
    })
    if (!claimed.ok) { held.decision = claimed.reason; return { ok: false, ran: false, status: null } }
    return { ok: claimed.result.ok, ran: true, status: claimed.result.status }
  }, {
    settle: (r) => r.ok ? { status: "executed", outcome: "released" }
      : held.cap ? { status: "skipped", outcome: "daily_cap_reached", error: held.cap }
      : held.decision ? { status: "skipped", outcome: "decision_held", error: held.decision }
      : { status: "failed", outcome: "release_failed", error: `the release did not send (${r.status ?? "no status"})` },
    replay: (claim) => {
      held.decision = claim.kind === "replay" ? "The AI ISA already released this message."
        : claim.kind === "in_flight" ? "The AI ISA is already releasing this message."
        : claim.kind === "unknown" ? "An earlier release of this message is still settling — nothing more was done."
        : `Nothing was released — ${claim.kind === "refused" ? claim.error : "the release could not be claimed"}`
      return { ok: false, ran: false, status: null }
    },
  }, { client: supabase, now })
  if (held.cap) return { ok: false, reasons: [held.cap] }
  if (held.decision) return { ok: false, reasons: [held.decision] }
  if (!released.ran || !released.status) return { ok: false, reasons: ["the release did not run"] }
  return { ok: true, status: released.status, grantId: decision.grantId, revision: decision.revision }
}
