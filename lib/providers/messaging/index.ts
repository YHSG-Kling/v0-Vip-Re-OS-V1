/**
 * MESSAGING PROVIDER — per-brokerage adapter routing.
 *
 * PROVIDER: each brokerage selects an SMS provider via provider_overrides
 * (scope='brokerage', provider_type='sms') + platform_credentials. sendSMS
 * resolves the brokerage's choice at call time and dispatches through the
 * matching adapter (Twilio / Telnyx / Bandwidth — see sms-adapters.ts).
 *
 * COMPLIANCE: every sendSMS/placeCall passes through enforceTCPACompliance
 * BEFORE hitting the provider. This is the single chokepoint — callers that
 * go through this module cannot bypass TCPA. Decisions are logged to
 * outbound_message_compliance_log for class-action defense + audit.
 *
 * To send a transactional notice (e.g. a "your offer was accepted" SMS to
 * an existing client) that bypasses EWC but NOT DNC/quiet-hours, pass
 * `transactional: true`.
 */

import { enforceTCPACompliance } from "@/lib/communication/tcpa-gate"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { resolveSMSProviderForActor } from "./resolve-sms-provider"
import { callConnector } from "@/lib/agentic-os/connector-gateway"
import { SMS_ADAPTERS } from "./sms-adapters"
import { isUsableSender, NO_SENDER_ERROR, resolveOutboundSender, bareAddress, ForeignSenderRefused, type OutboundSender } from "@/lib/providers/outbound-sender"
import { createServiceClient } from "@/lib/supabase/service"

// ─── PROVIDER LOG (merged onto the survivor, duplicates round 5) ───────────────
//
// lib/services/communication.service.tsx's sendEmail/sendSMS wrappers were the
// ONLY explicit writers of message_provider_logs.provider_response / sent_at
// for the direct (non-sequence) send lanes. Deleting them without first merging
// that half onto this survivor left provider-event-fanout.ts's sent_at window
// and system-health's provider_response audit reading columns nobody wrote
// (opposite-missing census 1b) — the exact §1 order-of-operations mistake
// CLAUDE.md warns about. brokerage_id is NOT NULL on that table, so the row is
// written only when the caller passes the tenant; a tenant-less internal send
// (2FA, platform notices) leaves no row, exactly as the deleted wrapper behaved.
async function recordProviderLog(row: {
  brokerageId?: string | null
  channel: "sms" | "email"
  providerKey: string
  providerMessageId?: string | null
  success: boolean
  error?: string | null
  providerResponse: Record<string, unknown>
}): Promise<void> {
  if (!row.brokerageId) return
  try {
    const svc = createServiceClient()
    const { error } = await svc.from("message_provider_logs").insert({
      brokerage_id: row.brokerageId,
      channel: row.channel,
      direction: "outbound",
      provider_key: row.providerKey,
      provider_message_id: row.providerMessageId ?? null,
      provider_status: row.success ? "sent" : "failed",
      error_message: row.success ? null : (row.error ?? null),
      sent_at: row.success ? new Date().toISOString() : null,
      provider_response: row.providerResponse,
    })
    if (error) console.error(`[messaging] message_provider_logs (${row.channel}) audit row refused:`, error.message)
  } catch (err: any) {
    console.error(`[messaging] message_provider_logs (${row.channel}) audit row threw:`, err?.message ?? err)
  }
}

// ─── TWILIO SMS ────────────────────────────────────────────────────────────────

export interface SendSMSParams {
  /** WHOSE LINE this text is sent from (lane TR2): the seat (users.id) and team the send is attributed to. Kept apart from
   *  initiatedBy, which is who PRESSED SEND (the TCPA log). Absent → initiatedBy, as before. */
  senderUserId?: string | null
  senderTeamId?: string | null
  to: string
  message: string
  contactId?: string
  /** Wave 91 (lane 91B): the LEAD this send is keyed to — the TCPA gate refuses it (no SMS to a lead). */
  leadId?: string | null
  brokerageId?: string
  initiatedBy?: string
  /** Wave 101C: the send's systemSource / human approval — an unattended AI-ISA SMS is logged in
   *  the TCPA log as the ISA's system user (lib/communication/tcpa-gate.ts). */
  systemSource?: string
  humanApproved?: boolean
  /** Bypass EWC (still enforces DNC + quiet hours + opt-out + RND staleness) */
  transactional?: boolean
  /** Wave 159 (159E1, G159-14 follow-up): the send's stated purpose, forwarded to the ONE gate — 'campaign' is promotional, and
   *  then the consent must cover a marketing purpose on top of the evidence every non-transactional text needs. */
  channelPurpose?: string | null
  /** Caller can opt out of the gate ONLY for system-internal flows where TCPA
   *  doesn't apply (e.g. carrier-to-carrier 2FA via SendGrid email-to-SMS).
   *  Logged + flagged for audit when used. */
  skipTCPAGate?: boolean
}

export interface SendSMSResult {
  success: boolean
  messageId?: string
  status?: string
  error?: string
  mock?: boolean
  blocked?: boolean
  blockReason?: string
  complianceLogId?: string
  /** The tenant sender decision refused (no line / no account / inactive seat …): its reason. */
  senderRefused?: string
}

export async function sendSMS(params: SendSMSParams): Promise<SendSMSResult> {
  // ── TCPA gate (mandatory) ────────────────────────────────────────────────
  if (!params.skipTCPAGate) {
    const gate = await enforceTCPACompliance({
      channel:       "sms",
      phone:         params.to,
      contactId:     params.contactId   ?? null,
      leadId:        params.leadId      ?? null,
      brokerageId:   params.brokerageId ?? null,
      initiatedBy:   params.initiatedBy ?? null,
      systemSource:  params.systemSource ?? null,
      humanApproved: params.humanApproved === true,
      transactional: params.transactional ?? false,
      channelPurpose: params.channelPurpose ?? null,
    })
    if (!gate.allowed) {
      return {
        success:         false,
        blocked:         true,
        blockReason:     gate.blockReason,
        error:           gate.message ?? "TCPA compliance check blocked send",
        complianceLogId: gate.logEntryId,
      }
    }
  }

  // ── Resolve provider via the actor cascade (user → team → brokerage) ───
  // email/SMS/phone are what the USER uses — their personal credentials win.
  let resolved: Awaited<ReturnType<typeof resolveSMSProviderForActor>>
  try {
    resolved = await resolveSMSProviderForActor({
      brokerageId: params.brokerageId ?? null,
      userId:      params.senderUserId !== undefined ? params.senderUserId : params.initiatedBy ?? null,
      teamId:      params.senderTeamId ?? null,
      // Lane TR: only a listed platform source (resolve-sms-provider.ts PLATFORM_SMS_SOURCES) may leave from the platform's number.
      systemSource: params.systemSource ?? null,
    })
  } catch (err: any) {
    return { success: false, error: err?.message ?? "No SMS provider configured", senderRefused: err?.name === "TenantSmsSenderRefused" ? err.reason : undefined }
  }

  const adapter = SMS_ADAPTERS[resolved.providerName]
  const result  = await adapter(
    { to: params.to, message: params.message },
    resolved.credentials,
  )

  await recordProviderLog({
    brokerageId: params.brokerageId ?? null,
    channel: "sms",
    providerKey: resolved.providerName,
    providerMessageId: result.messageId ?? null,
    success: result.success,
    error: result.error ?? null,
    providerResponse: { recipient: params.to, message_excerpt: params.message.slice(0, 200), contact_id: params.contactId ?? null },
  })
  if (!result.success) {
    throw new Error(result.error ?? `${result.provider} send failed`)
  }
  return {
    success:   true,
    messageId: result.messageId,
    status:    result.status,
  }
}

// ─── TWILIO CALLS ──────────────────────────────────────────────────────────────

export interface PlaceCallParams {
  /** Phone number to call (E.164 format recommended) */
  to: string
  /** TwiML URL that Twilio will request to control the call flow */
  twimlUrl: string
  contactId?: string
  /** Wave 91 (lane 91B): the LEAD this dial is keyed to — the TCPA gate refuses it (no calls to a lead). */
  leadId?: string | null
  brokerageId?: string
  initiatedBy?: string
  /** Bypass EWC (still enforces DNC + quiet hours + RND staleness) */
  transactional?: boolean
  skipTCPAGate?: boolean
}

export interface PlaceCallResult {
  success: boolean
  callSid?: string
  status?: string
  error?: string
  mock?: boolean
  blocked?: boolean
  blockReason?: string
  complianceLogId?: string
}

export async function placeCall(params: PlaceCallParams): Promise<PlaceCallResult> {
  // ── TCPA gate (mandatory) ────────────────────────────────────────────────
  if (!params.skipTCPAGate) {
    const gate = await enforceTCPACompliance({
      channel:       "call",
      phone:         params.to,
      contactId:     params.contactId   ?? null,
      leadId:        params.leadId      ?? null,
      brokerageId:   params.brokerageId ?? null,
      initiatedBy:   params.initiatedBy ?? null,
      transactional: params.transactional ?? false,
    })
    if (!gate.allowed) {
      return {
        success:         false,
        blocked:         true,
        blockReason:     gate.blockReason,
        error:           gate.message ?? "TCPA compliance check blocked call",
        complianceLogId: gate.logEntryId,
      }
    }
  }

  const accountSid = process.env.TWILIO_ACCOUNT_SID
  const authToken = process.env.TWILIO_AUTH_TOKEN
  const fromNumber = process.env.TWILIO_PHONE_NUMBER

  if (!accountSid || !authToken || !fromNumber) {
    return {
      success: false,
      error:
        "Twilio not configured. Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_PHONE_NUMBER to environment variables.",
      mock: true,
    }
  }

  const response = await callConnector<{ sid?: string; status?: string }>({
    connector: "twilio",
    baseUrl: "https://api.twilio.com",
    path: `/2010-04-01/Accounts/${accountSid}/Calls.json`,
    method: "POST",
    auth: { style: "basic", username: accountSid, password: authToken },
    bodyType: "form",
    body: { To: params.to, From: fromNumber, Url: params.twimlUrl },
  })

  if (!response.ok) {
    throw new Error(response.error || "Twilio Calls API error")
  }

  return {
    success: true,
    callSid: response.data?.sid,
    status: response.data?.status,
  }
}

// ─── TWILIO LOOKUPS ────────────────────────────────────────────────────────────

export interface LookupPhoneParams {
  /** E.164 formatted phone number, e.g. +14155551234 */
  phoneNumber: string
}

export interface LookupPhoneResult {
  success: boolean
  valid?: boolean
  formattedNumber?: string
  lineType?: string  // mobile, landline, voip, etc.
  carrierName?: string
  countryCode?: string
  error?: string
  mock?: boolean
}

export async function lookupPhone(params: LookupPhoneParams): Promise<LookupPhoneResult> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID
  const authToken = process.env.TWILIO_AUTH_TOKEN

  if (!accountSid || !authToken) {
    return {
      success: false,
      error:
        "Twilio not configured. Add TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN to environment variables.",
      mock: true,
    }
  }

  const response = await callConnector<any>({
    connector: "twilio",
    baseUrl: "https://lookups.twilio.com",
    path: `/v2/PhoneNumbers/${encodeURIComponent(params.phoneNumber)}`,
    method: "GET",
    query: { Fields: "line_type_intelligence" },
    auth: { style: "basic", username: accountSid, password: authToken },
  })

  if (!response.ok) {
    throw new Error(response.error || "Twilio Lookups API error")
  }
  const data = response.data ?? {}

  return {
    success: true,
    valid: data.valid,
    formattedNumber: data.phone_number,
    lineType: data.line_type_intelligence?.type,
    carrierName: data.line_type_intelligence?.carrier_name,
    countryCode: data.country_code,
  }
}

// ─── SENDGRID EMAIL ────────────────────────────────────────────────────────────

export interface SendEmailParams {
  to: string
  subject: string
  html: string
  text?: string
  from?: string
  /** Where a reply goes. Default: the person (else brokerage) the resolved sender speaks for. */
  replyTo?: string
  /** users.id the mail speaks for, and their team — the sender resolver's agent and team levels (brokerageId is the tenant). */
  senderUserId?: string | null
  senderTeamId?: string | null
  contactId?: string
  /** Tenant for the message_provider_logs audit row (brokerage_id NOT NULL there); no tenant → no row. */
  brokerageId?: string
  /**
   * When set, attempt to send through THIS agent's personal Gmail/Outlook
   * mailbox via their OAuth token. Falls back to SendGrid if no personal
   * account is connected (or refresh fails).
   */
  agentUserId?: string
  /** Bypass the outbound EMAIL-VERIFICATION gate below — for system/transactional mail
   *  with no contact relationship (platform notices, receipts). Default false: any send
   *  naming a contactId is gated (wave 68 owner ruling verbatim: "we do want to make sure
   *  that the phone/scrub and email before using it"). */
  skipVerificationGate?: boolean
  /** Attach an ICS calendar invite (lib/ai-isa/listing-appointment.ts's auto calendar
   *  emails). Wired ONLY through the Tier-2 SendGrid path below — SendGrid's
   *  /v3/mail/send accepts a base64 `attachments[]` entry directly. The Tier-1
   *  personal-mailbox path (Gmail/Outlook send) would need a raw MIME multipart
   *  body neither adapter builds today, so a send carrying an ICS SKIPS the
   *  personal-mailbox tier and goes straight to SendGrid — never a silently
   *  dropped attachment. */
  icsAttachment?: { filename: string; content: string }
  /**
   * Wave 148 (lane 148B — C16): extra MIME headers — the List-Unsubscribe / List-Unsubscribe-Post pair assembleEmail builds for
   * a non-transactional send (RFC 8058 one-click). Carried by the SendGrid tier (`headers` on /v3/mail/send) and, since wave 149
   * (lane 149J), by the Tier-1 Gmail send (lib/providers/email/personal-email-adapter.ts personalMailUnsubscribeHeaders).
   * BLIND SPOT, named: Microsoft Graph admits only x- custom headers, so an Outlook send carries the footer link alone
   * (the adapter returns unsubscribeHeaders: "provider_cannot").
   */
  headers?: Record<string, string>
}

export interface SendEmailResult {
  success: boolean
  status?: string
  error?: string
  mock?: boolean
  /** Which provider actually sent the message */
  provider?: "gmail" | "outlook" | "sendgrid"
  /** Provider message id (SendGrid x-message-id) — store in messages.metadata.sg_message_id
   *  for EXACT delivered/read correlation in the event webhook. */
  providerMessageId?: string | null
}

const EMAIL_VERIFICATION_STALENESS_DAYS = 180

/**
 * FRESH EMAIL VERIFICATION GATE — the email-side twin of the DNC/TCPA fresh scrub in
 * lib/communication/tcpa-gate.ts (wave 68). Reuses the EXISTING email verifier
 * (lib/external/email-verifier.ts) rather than a second implementation: a stored
 * `email_verified` verdict younger than the staleness window is trusted as-is; otherwise
 * Tier 1+2 (syntax + MX, free — no vendor key needed, so there is no "unconfigured"
 * failure mode here the way BatchData has) run live and the verdict is persisted.
 */
async function resolveFreshEmailVerification(contactId: string, email: string): Promise<{ ok: boolean; reason?: string }> {
  const svc = createServiceClient()
  const { data: contact, error } = await svc
    .from("contacts")
    .select("email_verified, email_verification_date")
    .eq("id", contactId)
    .maybeSingle()
  if (error) {
    return { ok: false, reason: `Could not read this contact's email verification state (${error.message}) — nothing was sent.` }
  }
  const verifiedAt = (contact as { email_verification_date?: string | null } | null)?.email_verification_date ?? null
  const fresh = (contact as { email_verified?: boolean | null } | null)?.email_verified === true
    && verifiedAt != null
    && (Date.now() - new Date(verifiedAt).getTime()) / (1000 * 60 * 60 * 24) <= EMAIL_VERIFICATION_STALENESS_DAYS
  if (fresh) return { ok: true }

  const { checkEmailMx } = await import("@/lib/external/email-verifier")
  const result = await checkEmailMx(email)
  if (!result.verified) {
    return { ok: false, reason: `Email did not pass verification (${result.reason ?? "unverified"}) — nothing was sent.` }
  }
  await sentinelWrite(
    svc,
    svc.from("contacts").update({ email_verified: true, email_verification_date: new Date().toISOString() }).eq("id", contactId),
    {
      table: "contacts",
      flow: "email_send_verification_stamp",
      reason: "the address already passed a live verification for this send; the stamp only lets the next send inside the 180-day window skip the check, so a lost stamp costs one extra verification, never an unverified send",
    },
  )
  return { ok: true }
}

export async function sendEmail(params: SendEmailParams): Promise<SendEmailResult> {
  // ── EMAIL VERIFICATION GATE (mandatory for contact-facing sends) ────────────
  // Gate applies to CONTACTS — agents/ISA only ever touch contacts (§ scope). A send with
  // no contactId (system/transactional mail) is unaffected.
  if (params.contactId && !params.skipVerificationGate) {
    const verdict = await resolveFreshEmailVerification(params.contactId, params.to)
    if (!verdict.ok) {
      return { success: false, error: verdict.reason ?? "Email verification failed — nothing was sent." }
    }
  }

  // Tier 1: when agentUserId is provided, try the agent's personal mailbox.
  // This makes agent→contact email come from sarah@kw.com instead of platform
  // noreply, so contacts can reply naturally and threads stay in agent's inbox.
  // SKIPPED when an ICS is attached — see icsAttachment's own doc comment.
  if (params.agentUserId && !params.icsAttachment) {
    try {
      const { sendPersonalEmail } = await import("@/lib/providers/email/personal-email-adapter")
      const result = await sendPersonalEmail({
        agentUserId: params.agentUserId,
        to: params.to,
        subject: params.subject,
        htmlBody: params.html,
        textBody: params.text,
        // Wave 149 (149J): the C16 one-click unsubscribe pair rides the agent's Gmail too (Outlook says it cannot).
        headers: params.headers,
      })
      if (result.success) {
        await recordProviderLog({
          brokerageId: params.brokerageId ?? null,
          channel: "email",
          providerKey: result.provider ?? "personal_email",
          providerMessageId: result.messageId ?? null,
          success: true,
          providerResponse: { recipient: params.to, subject: params.subject, contact_id: params.contactId ?? null },
        })
        // The provider's OWN reference travels back. It was being dropped here,
        // so an agent-mailbox send was the one lane that produced no evidence at
        // all — a caller could record "sent" and hold nothing it could take to
        // Gmail/Outlook to check. The SendGrid tier below already returns one.
        return {
          success: true,
          status: "sent",
          provider: result.provider,
          providerMessageId: result.messageId ?? null,
        }
      }
      // Only fall through on no_personal_account — other failures should bubble up
      if (result.reason !== "no_personal_account") {
        return { success: false, error: result.error ?? "Personal email send failed" }
      }
    } catch (err: any) {
      // If the personal adapter itself crashes, fall back to SendGrid quietly
      console.error("[sendEmail] Personal-email path errored, falling back:", err?.message ?? err)
    }
  }

  // Tier 2: SendGrid (transactional / no personal account configured)
  //
  // THE FROM ADDRESS IS NEVER INVENTED. This line used to read
  //   params.from || SENDGRID_FROM_EMAIL || "noreply@yourdomain.com"
  // which had two failures stacked on each other: it would send from a
  // documentation placeholder, AND a caller passing its own placeholder as a
  // fallback (four of the five call sites did) OVERRODE the tenant's real,
  // verified, configured sender. SendGrid rejects an unverified sender
  // identity, so the result was an opaque provider 403 on a brokerage that had
  // actually configured everything correctly.
  //
  // Now a placeholder from EITHER source is treated as absent — a typo'd env
  // var is exactly how one reaches production — and with no usable sender we
  // refuse with a reason instead of spending the tenant's quota to fail.
  const apiKey = process.env.SENDGRID_API_KEY
  const callerFrom = isUsableSender(params.from) ? (params.from as string) : null
  const envFrom = isUsableSender(process.env.SENDGRID_FROM_EMAIL) ? (process.env.SENDGRID_FROM_EMAIL as string) : null
  // F7: the caller's address is a REQUEST, not a verification — the ONE resolver (outbound-sender.ts) picks the most
  // specific VERIFIED sender. If it cannot run, only the platform's own address leaves.
  let sender: OutboundSender | null = null
  try {
    sender = await resolveOutboundSender(params.brokerageId ? createServiceClient() : (null as never), params.brokerageId, {
      userId: params.senderUserId, teamId: params.senderTeamId, preferredFrom: callerFrom, apiKey,
    })
  } catch (err) {
    if (err instanceof ForeignSenderRefused) return { success: false, error: err.message }
    console.error("[sendEmail] sender resolution failed, platform address only:", err instanceof Error ? err.message : err)
    sender = envFrom ? { email: bareAddress(envFrom), name: null, source: "platform_env" } : null
  }
  const resolvedFrom = sender?.email ?? null
  const fromName = sender?.name ?? null
  const replyTo = isUsableSender(params.replyTo) ? bareAddress(params.replyTo as string) : sender?.replyTo ?? null

  if (!resolvedFrom) {
    return { success: false, error: NO_SENDER_ERROR }
  }

  if (!apiKey) {
    return {
      success: false,
      error: "SendGrid not configured. Add SENDGRID_API_KEY to environment variables.",
      mock: true,
    }
  }

  const response = await callConnector({
    connector: "sendgrid",
    baseUrl: "https://api.sendgrid.com",
    path: "/v3/mail/send",
    method: "POST",
    auth: { style: "bearer", token: apiKey },
    body: {
      personalizations: [{ to: [{ email: params.to }] }],
      from: fromName ? { email: resolvedFrom, name: fromName } : { email: resolvedFrom },
      ...(replyTo ? { reply_to: { email: replyTo } } : {}),
      subject: params.subject,
      content: [
        { type: "text/plain", value: params.text || params.html.replace(/<[^>]*>/g, "") },
        { type: "text/html", value: params.html },
      ],
      ...(params.headers && Object.keys(params.headers).length ? { headers: params.headers } : {}),
      attachments: params.icsAttachment
        ? [{
            content: Buffer.from(params.icsAttachment.content, "utf-8").toString("base64"),
            filename: params.icsAttachment.filename,
            type: "text/calendar; method=REQUEST",
            disposition: "attachment",
          }]
        : undefined,
    },
  })

  // The provider id enables EXACT delivered/read correlation in the event
  // webhook (messages writers store it in metadata.sg_message_id).
  const sgMessageId = response.ok ? ((response as any).headers?.["x-message-id"] ?? null) : null
  await recordProviderLog({
    brokerageId: params.brokerageId ?? null,
    channel: "email",
    providerKey: "sendgrid",
    providerMessageId: sgMessageId,
    success: response.ok,
    error: response.ok ? null : (response.error || "SendGrid API error"),
    providerResponse: { recipient: params.to, subject: params.subject, contact_id: params.contactId ?? null },
  })
  if (!response.ok) {
    throw new Error(response.error || "SendGrid API error")
  }
  return { success: true, status: "sent", provider: "sendgrid", providerMessageId: sgMessageId }
}

// TOMBSTONES (duplicates round 5, lane 59C — CLAUDE.md §1, ambiguous-name rule):
//   lib/services/communication.service.tsx:sendEmail DELETED → survivor sendEmail in this file.
//   lib/services/communication.service.tsx:sendSMS DELETED → survivor sendSMS in this file.
//   Their message_provider_logs audit row was MERGED onto both survivors first (recordProviderLog above), per §1 order.
