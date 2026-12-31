// lib/voice/sms-inbound.ts
// ─────────────────────────────────────────────────────────────────────────────
// INBOUND SMS/WhatsApp → THE UNIFIED INBOX. The consolidation half of the
// owner's "conversational AI with Twilio for our unified inbox including
// social messaging surfaces": the EXISTING provider-inbound ingress
// (app/api/providers/inbound) already verified signatures, detected opt-outs,
// and handed off to the kernel — but it NEVER wrote a `messages` row, so an
// inbound text was invisible in the universal inbox the agents actually read.
// This module closes that: tenant resolution by the CALLED number (the same
// tenant_phone_numbers registry the voice lane uses), per-tenant signature
// tokens (subaccounts sign with their OWN token), the messages-row writer the
// inbox renders, and contact capture for unknown senders with the inquiry
// recorded (wave 159 Dec 23: texting in is a DIRECT INQUIRY — the reply in this
// thread, never blanket marketing consent; see captureTextingContact).

export interface TenantNumberContext {
  brokerageId: string
  agentUserId: string | null
  /** "" when the tenant has no usable account credential (a released line): it is still the tenant a STOP is owed to. */
  authToken: string
  /** The seat / team / brokerage connection whose sending number this is, when it is one. */
  connectionId?: string | null
}

const PAGE = 500
/** Every row of one read, paged: a long number history is never cut off. A refused read THROWS. */
async function everyRow(query: () => any): Promise<any[]> {
  const out: any[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query().order("id", { ascending: true }).range(from, from + PAGE - 1)
    if (error) throw new Error(`the number could not be looked up: ${error.message}`)
    out.push(...(data ?? []))
    if ((data ?? []).length < PAGE) return out
  }
}

async function e164Digits(phone: string | null | undefined): Promise<string | null> {
  // R2C-12 rest (159X3): the ONE stored spelling (lib/ads/connectors/pii.ts normalizePhoneE164), as every writer stores it.
  const { normalizePhoneE164 } = await import("@/lib/ads/connectors/pii")
  return normalizePhoneE164(phone)
}

/** The Twilio accounts that send from this number now (`current`), or ever did (the history, asked by containment). */
/** The tenants a STOP to this number is owed to: whoever HOLDS it now; only when nobody single does, everyone who ever held it. */
export async function stopTenantsFor(svc: any, phone: string | null | undefined): Promise<string[]> {
  const holder = await resolveTenantByOwnNumber(svc, phone)
  return holder ? [holder.brokerageId] : tenantsForNumber(svc, phone)
}

/** A STOP texted to the PLATFORM's own number goes on the platform list. null = the number is not the platform's.
 *  WhatsApp and RCS STOPs are recorded as `sms_stop` too, on purpose: its scope is every automated text and call on every
 *  messaging channel (OI-W160-10, the conservative reading of the FCC's 2024 revocation rules) — never split per channel. */
export async function recordPlatformStop(to: string | null | undefined, from: string, words?: string, surface: "sms" | "whatsapp" | "rcs" = "sms"): Promise<{ added: boolean; reason?: string; forPerson?: boolean } | null> {
  const platform = (process.env.TWILIO_PHONE_NUMBER ?? "").replace(/\D/g, "")
  if (!platform || platform !== String(to ?? "").replace(/\D/g, "")) return null
  // An e-mail or mail ask never writes the phone row (it would refuse every tenant's calls and texts): a person handles it.
  const { detectOptOutIntent } = await import("@/lib/ai-isa/opt-out-utils")
  const read = detectOptOutIntent(words ?? "")
  if (read.channel === "email" || read.channel === "direct_mail") {
    const { raiseStopToConfirm } = await import("@/lib/ai-isa/opt-out-writer")
    const { createServiceClient } = await import("@/lib/supabase/service")
    const filed = await raiseStopToConfirm(createServiceClient(), { brokerageId: null, subject: `number:${from}:address`, words: words ?? "", why: "not_written" })
    return filed ? { added: false, forPerson: true } : { added: false, reason: "the request could not be filed" }
  }
  const { addToSuppressionList } = await import("@/lib/platform/suppression-list")
  // m1602 unapplied: addToSuppressionList records the broader explicit_opt_out instead (fail closed).
  return addToSuppressionList({ phone: from, reason: "sms_stop", notes: `${surface.toUpperCase()} STOP to the platform's own number` })
}

async function connectionsForNumber(svc: any, digits: string, which: "current" | "history"): Promise<any[]> {
  const e164 = `+${digits}`
  return everyRow(() => {
    const q = svc.from("platform_credentials").select("id, brokerage_id, owner_type, owner_id, agent_user_id, account_id, config, is_active, platform").eq("platform", "twilio_byo")
    return which === "current" ? q.eq("config->>from_number", e164) : q.contains("config", { number_history: [e164] })
  })
}

/** Every tenant that holds or ever held this number (lines and connected accounts). A refused read throws. */
export async function tenantsForNumber(svc: any, phone: string | null | undefined): Promise<string[]> {
  const digits = await e164Digits(phone)
  if (!digits) return []
  const rows = [
    ...await everyRow(() => svc.from("tenant_phone_numbers").select("id, brokerage_id").eq("phone_digits", digits)),
    ...await connectionsForNumber(svc, digits, "current"),
    ...await connectionsForNumber(svc, digits, "history"),
  ]
  return [...new Set(rows.map((r) => r.brokerage_id).filter(Boolean) as string[])]
}

/** Resolve which ONE tenant a number of ours belongs to: its active line, else the account sending from it, else the only
 *  tenant that ever held it. Two claimants resolve to none. */
export async function resolveTenantByOwnNumber(svc: any, phone: string | null | undefined): Promise<TenantNumberContext | null> {
  const digits = await e164Digits(phone)
  if (!digits) return null
  const ofConnection = (c: any): TenantNumberContext => ({
    brokerageId: c.brokerage_id,
    agentUserId: c.owner_type === "agent" ? c.owner_id ?? c.agent_user_id ?? null : null,
    authToken: c.config?.method === "connect" ? process.env.TWILIO_AUTH_TOKEN ?? "" : "",
    connectionId: c.id,
  })
  const withToken = async (ctx: TenantNumberContext) => {
    if (ctx.authToken) return ctx
    const { resolveTenantTwilioCreds } = await import("@/lib/voice/twilio-tenancy")
    return { ...ctx, authToken: (await resolveTenantTwilioCreds(svc, ctx.brokerageId))?.authToken ?? "" }
  }
  const { data: lines, error } = await svc.from("tenant_phone_numbers").select("brokerage_id, agent_user_id").eq("phone_digits", digits).eq("is_active", true).limit(2)
  if (error) throw new Error(`the number could not be looked up: ${error.message}`)
  if (lines?.length === 1) return withToken({ brokerageId: lines[0].brokerage_id, agentUserId: lines[0].agent_user_id ?? null, authToken: "" })
  if (lines?.length) return null
  const current = (await connectionsForNumber(svc, digits, "current")).filter((c) => c.is_active !== false)
  if (current.length) return new Set(current.map((c) => c.brokerage_id)).size === 1 ? withToken(ofConnection(current[0])) : null
  const tenants = await tenantsForNumber(svc, phone)
  if (tenants.length !== 1) return null
  const held = [...await connectionsForNumber(svc, digits, "current"), ...await connectionsForNumber(svc, digits, "history")]
  return withToken(held[0] ? ofConnection(held[0]) : { brokerageId: tenants[0], agentUserId: null, authToken: "" })
}

/** Candidate Twilio signature tokens for a webhook: the owning tenant's token
 *  (subaccount/BYO) first, the master env token last. */
export async function twilioTokenCandidates(svc: any, params: Record<string, string>, resolve: typeof resolveTenantByOwnNumber = resolveTenantByOwnNumber): Promise<string[]> {
  const to = (params.To ?? "").replace(/^whatsapp:/, "")
  const tokens: string[] = []
  const tenant = await resolve(svc, to)
  if (tenant?.authToken) tokens.push(tenant.authToken)
  if (process.env.TWILIO_AUTH_TOKEN) tokens.push(process.env.TWILIO_AUTH_TOKEN)
  return tokens
}

/**
 * Land an inbound text in the unified inbox: the `messages` row the universal
 * inbox reads (type = the surface; status unread) + a heads-up to the owning
 * agent. Idempotent by MessageSid (a Twilio retry never double-inserts).
 */
export async function recordInboundMessage(svc: any, input: {
  brokerageId: string
  contactId: string
  agentUserId: string | null
  channel: "sms" | "whatsapp" | "rcs"
  body: string
  messageSid: string | null
  fromPhone: string | null
  toPhone: string | null
}, chainDeps: import("@/lib/communications/inbound-record").InboundProcessDeps = {}): Promise<{ recorded: boolean; messageId?: string; conversationId?: string; agentUserId?: string | null; chain?: import("@/lib/communications/inbound-record").InboundProcessResult }> {
  // A row written BEFORE wave 146 carries only metadata.message_sid (no provider / provider_ref) — the C1 record's own
  // dedup cannot see it, so this legacy check stays in front of it (read errors are read: a refused check is not "new").
  if (input.messageSid) {
    const { data: dup, error: dupErr } = await svc.from("messages").select("id, metadata")
      .eq("contact_id", input.contactId).eq("brokerage_id", input.brokerageId)
      .contains("metadata", { message_sid: input.messageSid })
      .limit(1).maybeSingle()
    if (dupErr) console.warn("[sms-inbound] legacy MessageSid check refused — the C1 record's (provider, provider_ref) dedup still holds:", dupErr.message)
    // Wave 147: only a PRE-146 row (no provider_ref) stops here. A C1 row goes on into the chain, which reports the retry as a
    // duplicate itself — and is the only place that can re-drive a decision the first delivery never finished (C14).
    else if (dup && !((dup as { metadata?: Record<string, unknown> | null }).metadata ?? {}).provider_ref) return { recorded: false }
  }

  let agentRowId: string | null = null
  if (input.agentUserId) {
    const { data: agent } = await svc.from("agents").select("id").eq("user_id", input.agentUserId).eq("brokerage_id", input.brokerageId).maybeSingle()
    agentRowId = (agent as any)?.id ?? null
  }

  // TOMBSTONE (orphan doctrine §1.1, wave 146 lane 146Z on lane 146B's Outside-lane 1) — REMOVED: this recorder's own
  // `messages` insert (+ its thread resolution and conversation touch). It was a SECOND recorder on the same key as the ONE
  // canonical inbound record, so a Twilio text could be written twice under two spellings. The insert now rides contract C1 —
  // lib/communications/inbound-record.ts:177 recordInboundCommunication (tenant-pinned contact, the one thread resolver,
  // idempotent on (provider 'twilio', provider_ref = MessageSid) backed by m876's unique index, and it still writes
  // metadata.message_sid for back-compat). The SMS-only side effects below (the agent's bell, the draft owner) stay here.
  // WAVE 147 (lane 147G, owner ruling 12 — "sms needs to reach the arbiter's responder"; contract C13): the text rides the
  // WHOLE C1 chain, not just the record — processInboundCommunication = the record (recordInboundCommunication, idempotent on
  // (twilio, MessageSid), m876) → the completion it owes (C14) → opt-out → the response-driven sequence stop → the kernel
  // event → intent (classifyIntent) → the owed promise → the arbiter's responder (lib/communications/inbound-responder.ts —
  // an authorized reply through dispatchSms, or a person with the draft) → the decision as completion evidence. A Twilio
  // retry is a duplicate: nothing runs twice (a stranded decision is re-driven once, at-most-once by the responder's ledger).
  const { processInboundCommunication } = await import("@/lib/communications/inbound-record")
  const chain = await processInboundCommunication({
    brokerageId: input.brokerageId,
    // RCS threads with texts in the inbox; `surface` keeps what it came in on.
    channel: input.channel === "rcs" ? "sms" : input.channel,
    provider: "twilio",
    providerRef: input.messageSid,
    party: { kind: "contact", id: input.contactId },
    agentId: agentRowId,
    body: input.body,
    surface: input.channel,
    threadRef: { from: input.fromPhone, to: input.toPhone },
  }, { client: svc, ...chainDeps })
  const rec = chain.record
  if (!rec.recorded) {
    if (rec.error) console.error("[sms-inbound] the inbound record refused:", rec.error)
    return { recorded: false, chain }
  }
  const conversationId = rec.conversationId ?? undefined
  const inserted = { id: rec.recordId }

  // Resolve WHO the draft belongs to when the number has no agent scope —
  // the contact's assigned agent works the thread.
  let draftAgentUserId = input.agentUserId
  if (!draftAgentUserId) {
    const { data: contact } = await svc.from("contacts").select("agent_id").eq("id", input.contactId).maybeSingle()
    if ((contact as any)?.agent_id) {
      const { data: owner } = await svc.from("agents").select("user_id").eq("id", (contact as any).agent_id).maybeSingle()
      draftAgentUserId = (owner as any)?.user_id ?? null
    }
  }

  if (draftAgentUserId) {
    const { error: notifyError } = await svc.from("notifications").insert({
      user_id: draftAgentUserId,
      brokerage_id: input.brokerageId,
      type: "inbound_text_received",
      title: input.channel === "whatsapp" ? "New WhatsApp message" : "New text message",
      body: `"${input.body.slice(0, 140)}" — reply from the inbox.`,
      entity_type: "contact",
      entity_id: input.contactId,
      priority: "high",
      channel: "in_app",
      is_read: false,
    }).then(undefined, () => {})
    if (notifyError) console.warn("[sms-inbound.ts] notifications insert refused — the bell will not ring:", notifyError.message)
  }
  return { recorded: true, messageId: (inserted as any)?.id, conversationId, agentUserId: draftAgentUserId, chain }
}

// TOMBSTONE (orphan doctrine §1.3, wave 147 lane 147G) — MOVED: draftProactiveReply now lives at
// lib/communications/inbound-reply-executors.ts:22 (the arbiter's responder's default `replyCoach`). It used to fire the
// reply-coach generator on EVERY inbound text; the responder now DECIDES first and drafts only when a reply is the right
// answer and a person sends it — calling both would have written two drafts per text. Nothing auto-sends without the
// tenant's explicit autonomy grant (inboundReplyAutonomy there), so the build-1 rule "the agent accepts / edits / sends"
// still holds by default.

/**
 * Unknown sender texting OUR line → a contact assigned to the number's agent, with the person's DIRECT INQUIRY recorded.
 * Returns the contact id, or null when capture is impossible (no agent scope at all, or a refused write).
 *
 * WAVE 159 DEC 23 (lane ID, owner §5): texting the office line is a direct inquiry — INQUIRY-SCOPED permission, never blanket
 * marketing consent. TOMBSTONE: this used to stamp `tcpa_consent: true` ("texting in IS consent for the thread"), which every
 * later sender read as express written consent for campaigns too. The contact is now captured with tcpa_consent FALSE and the
 * inquiry recorded through the one direct-inquiry writer (lib/referrals/referral-record.ts recordDirectInquiryScope: channel sms,
 * purpose requested_information, marketing false, the number it came from) — the record the TCPA gate reads to let the reply
 * inside this thread go (lib/communication/tcpa-gate.ts IN_THREAD_REPLY_SOURCES) while a campaign text stays refused.
 * IDENTITY: the caller asks THE sender verdict first (lib/contact-pipeline/contact-capture.ts resolveSenderIdentity); this runs
 * only when no record holds the number, so the placeholder name below is a label, never a name the verdict compares.
 */
export async function captureTextingContact(ctx: TenantNumberContext, fromPhone: string, channel: "sms" | "whatsapp" | "rcs", opts: { providerRef?: string | null } = {}): Promise<string | null> {
  try {
    const digits = fromPhone.replace(/\D/g, "")
    const { captureContact } = await import("@/lib/contact-pipeline/contact-capture")
    const r = await captureContact({
      brokerageId: ctx.brokerageId,
      agentUserId: ctx.agentUserId,
      source: "inbound_sms",
      first_name: channel === "whatsapp" ? "WhatsApp" : "Texter",
      last_name: digits.slice(-4),
      phone: fromPhone,
      tcpa_consent: false,
    })
    const contactId = r.contactId ?? null
    if (!contactId) return null
    // THE INQUIRY, recorded once per contact and number (a Twilio retry replays the same row).
    const ten = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { recordDirectInquiryScope } = await import("@/lib/referrals/referral-record")
    const scoped = await recordDirectInquiryScope(createServiceClient() as never, {
      brokerageId: ctx.brokerageId, contactId, agentId: null, channel: "sms",
      consentText: "Texted the office line first — the reply to this conversation only; not consent to marketing texts or calls.",
      evidence: { phone_covered: ten, surface: channel, inbound_provider_ref: opts.providerRef ?? null },
      idempotencyKey: `direct-inquiry:sms:${contactId}:${ten}`,
    })
    if (scoped.warning) console.warn(`[sms-inbound] contact ${contactId}: ${scoped.warning}`)
    return contactId
  } catch (err) {
    console.error("[sms-inbound] texting contact not captured:", err instanceof Error ? err.message : String(err))
    return null
  }
}
