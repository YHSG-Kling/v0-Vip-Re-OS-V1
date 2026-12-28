import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveInboundContext, validateTwilioSignature } from "@/lib/voice/twilio-voice"
import { buildReceptionPrompt, twimlGatherTurn, twimlHangup, appendTranscript } from "@/lib/voice/reception-brain"
import { isPlatformNumber, resolvePlatformReceptionContext, buildPlatformReceptionPrompt } from "@/lib/voice/platform-reception"
import { relayConfigured, twimlConnectRelay, gatedPhoneVoiceAttrs, relayCallUrl } from "@/lib/voice/conversation-relay"

export const dynamic = "force-dynamic"

const xml = (body: string, status = 200) => new NextResponse(body, { status, headers: { "Content-Type": "text/xml" } })

/**
 * TRANSPORT SWITCH: ConversationRelay (streaming, sub-second) when the
 * companion is configured; the serverless <Gather> lane otherwise. Same
 * brain, same disclosed greeting — only the transport differs.
 *
 * WAVE 57: the ConversationRelay leg now speaks ElevenLabs (the resolved
 * brokerage/team/agent clone id when one exists, else ElevenLabs' own stock
 * voice) instead of always defaulting to Twilio-native Google — see
 * lib/voice/conversation-relay.ts's file header for the full research and
 * why this is a wire-the-existing-resolution fix, not a new setting.
 * `elevenlabsVoiceId` is optional/omittable (the PLATFORM scope has none) —
 * conversationRelayTtsAttrs falls back to the stock ElevenLabs voice, never
 * to Google, unless ElevenLabs itself is unreachable.
 */
//
// WAVE 158 (158G, §9 #3): the voice is GATED — gatedPhoneVoiceAttrs speaks a tenant clone only under its owner's live
// consent for `ai_isa_phone` in THIS tenant, else the neutral stock voice (logged with its label). The platform scope
// passes no voice id (stock voice, nothing to gate).
const answerTwiml = async (svc: unknown, tenantId: string | null, firstMessage: string, turnUrl: string, callSid: string, elevenlabsVoiceId?: string | null) => {
  if (!relayConfigured()) return twimlGatherTurn(firstMessage, turnUrl)
  // Wave 159 (Y8, DG-02): the grant names inbound calls (customer service) apart from outbound ones.
  const gated = await gatedPhoneVoiceAttrs(svc, { voiceId: elevenlabsVoiceId, tenantId, direction: "inbound" })
  if (gated.neutralVoiceLabel) console.warn(`[voice/inbound] cloned voice refused (${gated.refusedCode}); speaking ${gated.neutralVoiceLabel}`)
  const tts = gated.attrs
  return twimlConnectRelay(
    relayCallUrl(process.env.CONVERSATION_RELAY_WSS_URL!, callSid),
    firstMessage,
    tts.voice,
    process.env.TWILIO_INTELLIGENCE_SERVICE_SID,
    tts.ttsProvider,
    tts.elevenlabsTextNormalization,
  )
}

/**
 * TWILIO VOICE — INBOUND (the Twilio-native lane; no Vapi). The number's
 * VoiceUrl points here. THREE scopes share this webhook: the PLATFORM's own
 * line (master account — sell the product, capture prospects, route support)
 * and tenant brokerage/agent lines (subaccounts — the reception brain).
 * Every request validates X-Twilio-Signature against the OWNING account's
 * auth token, opens the scope's ledger row (the session state), and answers
 * with the legal preamble + greeting, then listens (<Gather> → /turn).
 */
export async function POST(request: NextRequest) {
  const form = await request.formData()
  const params: Record<string, string> = {}
  for (const [k, v] of form.entries()) params[k] = String(v)

  const svc = createServiceClient()
  const to = params.To ?? ""
  const from = params.From ?? ""
  const callSid = params.CallSid ?? ""
  const url = `${(process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")}/api/voice/twilio/inbound`

  // ── PLATFORM SCOPE: the app's own line ──────────────────────────────────────
  if (isPlatformNumber(to, process.env.TWILIO_PHONE_NUMBER)) {
    const pctx = await resolvePlatformReceptionContext(svc)
    if (!pctx) return xml(twimlHangup("This line isn't configured yet. Goodbye."))
    if (!validateTwilioSignature(pctx.authToken, url, params, request.headers.get("x-twilio-signature"))) {
      return new NextResponse("invalid signature", { status: 403 })
    }
    const { firstMessage } = buildPlatformReceptionPrompt({
      brandName: pctx.brandName, tagline: pctx.tagline, tierLines: pctx.tierLines, hasTransfer: !!pctx.forwardNumber,
      voicePitch: pctx.voicePitch, receptionGreeting: pctx.receptionGreeting,
    })
    await sentinelWrite(svc, svc.from("platform_reception_calls").insert({
      call_sid: callSid, phone_from: from, phone_to: to,
      transcript: appendTranscript(null, null, firstMessage),
    }), { table: "platform_reception_calls", flow: "reception_call_open", reason: "the call must be answered; a lost call row is ledgered" })
    return xml(await answerTwiml(svc, null, firstMessage, url.replace(/\/inbound$/, "/turn"), callSid))
  }

  // ── TENANT SCOPES: brokerage/agent lines ────────────────────────────────────
  const ctx = await resolveInboundContext(svc, to)
  if (!ctx) return xml(twimlHangup("This number isn't configured yet. Goodbye."))

  // Signature: the request must be signed with THIS tenant's auth token.
  if (!validateTwilioSignature(ctx.authToken, url, params, request.headers.get("x-twilio-signature"))) {
    return new NextResponse("invalid signature", { status: 403 })
  }

  const { firstMessage } = buildReceptionPrompt(ctx.identity)

  // voice_calls contact_id + agent_id are nullable (live-verified): resolve the
  // caller in precedence order — CONTACT match, then LEAD match (a lead the AI
  // ISA is nurturing can CALL IN; the call rides voice_calls.lead_id and its
  // transcript is intent-classified on completion — positive direction converts
  // the lead via the canonical handoff, never a duplicate "Caller ####" contact),
  // then capture a NEW contact with the call recorded as a DIRECT INQUIRY.
  //
  // WAVE 159 DEC 23 (lane ID, owner: "correct the remaining household identity-matching defect"; §5/§6). TOMBSTONE — what stood
  // here: a contact read `.eq("phone_digits", digits).maybeSingle()` with the error unread (two contacts on one household number
  // made it REFUSE, PGRST116, the refusal read as "no contact", and a duplicate "Caller ####" was minted); a lead read that took
  // the FIRST open lead on the number (`.limit(1)`, an `.or()` string carrying the raw From value); a try/catch that swallowed
  // every failure; and the new caller stamped `tcpa_consent: true` (blanket express consent from a phone call). The survivor is
  // THE sender verdict (lib/contact-pipeline/contact-capture.ts resolveSenderIdentity → findCaptureCandidates /
  // findOpenLeadsForPerson → bestCaptureMatch): one record on the number is that record; a number shared by two records is
  // AMBIGUOUS — the call attaches to NEITHER and the candidate ids ride the call row and the Data Steward's identity review; a
  // refused read is UNRESOLVED — nobody is captured (fail closed), the call is still answered. A first-time caller is captured
  // with tcpa_consent FALSE and the inquiry recorded (lib/referrals/referral-record.ts recordDirectInquiryScope: channel voice,
  // purpose requested_information, marketing false, the number it came from): this conversation and a person's callback stand on
  // it; an AI or marketing call does not (lib/kernel/compliance/require-contact-consent.ts decidePromotionalContact).
  let contactId: string | null = null
  let leadId: string | null = null
  let agentRowId: string | null = null
  const callerDigits = from.replace(/\D/g, "")
  let classification = "unknown"
  let identityHeld: { verdict: "ambiguous" | "unresolved"; candidates: Array<{ type: string; id: string }>; reason: string; reasons: string[] } | null = null
  try {
    const { resolveSenderIdentity } = await import("@/lib/contact-pipeline/contact-capture")
    const who = await resolveSenderIdentity(svc as never, { brokerageId: ctx.brokerageId, phone: from, leads: "open" })
    if (who.kind === "match" && who.type === "contact") { contactId = who.id; classification = "existing_contact" }
    else if (who.kind === "match" && who.type === "lead") {
      leadId = who.id
      agentRowId = (who.row as { agent_id?: string | null }).agent_id ?? null // leads.agent_id FKs agents(id)
    } else if (who.kind === "held") {
      identityHeld = { verdict: who.verdict, candidates: who.candidates, reason: who.reason, reasons: who.reasons }
    } else if (callerDigits.length >= 10) {
      const { captureContact } = await import("@/lib/contact-pipeline/contact-capture")
      const r = await captureContact({
        brokerageId: ctx.brokerageId,
        agentUserId: ctx.agentUserId,
        source: "inbound_call",
        first_name: "Caller", last_name: callerDigits.slice(-4),
        phone: from,
        tcpa_consent: false,
      })
      contactId = r.contactId
      classification = "unknown" // a first-time caller — intent is learned in-conversation
      if (contactId) {
        const ten = callerDigits.length === 11 && callerDigits.startsWith("1") ? callerDigits.slice(1) : callerDigits
        const { recordDirectInquiryScope } = await import("@/lib/referrals/referral-record")
        const scoped = await recordDirectInquiryScope(svc as never, {
          brokerageId: ctx.brokerageId, contactId, agentId: null, channel: "voice",
          consentText: "Called the office line and spoke with the AI reception assistant — this conversation and a callback about it; not consent to marketing texts or calls.",
          evidence: { phone_covered: ten, inbound_provider_ref: callSid || null },
          idempotencyKey: `direct-inquiry:voice:${contactId}:${ten}`,
        })
        if (scoped.warning) console.warn(`[voice/inbound] contact ${contactId}: ${scoped.warning}`)
      }
    }
  } catch (err) {
    // The call is still answered; who the caller is stays unknown and nothing is attached (said, never swallowed).
    console.error(`[voice/inbound] caller identity not resolved for CallSid ${callSid}: ${err instanceof Error ? err.message : String(err)}`)
  }
  if (identityHeld) {
    console.warn(`[voice/inbound] caller identity ${identityHeld.verdict} for CallSid ${callSid} — the call attaches to nobody: ${identityHeld.reason}`)
    if (identityHeld.verdict === "ambiguous" && identityHeld.candidates.length > 0) {
      try {
        const first = identityHeld.candidates[0] as { type: "contact" | "lead"; id: string }
        const { recordIdentityReview } = await import("@/lib/contact-pipeline/contact-capture")
        const review = await recordIdentityReview(svc as never, {
          brokerageId: ctx.brokerageId, entity: first, verdict: "ambiguous", reasons: identityHeld.reasons,
          candidates: identityHeld.candidates as Array<{ type: "contact" | "lead"; id: string }>, source: "inbound_call",
        })
        for (const w of review.warnings) console.warn(`[voice/inbound] identity review: ${w}`)
      } catch (err) {
        console.error(`[voice/inbound] identity review threw (nothing was attached): ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }
  if (!agentRowId && ctx.agentUserId) {
    // agents.id ≠ users.id (CLAUDE.md §3): the number's owner is a users.id, crossed once. A refused read is said, not swallowed.
    const { data: agent, error: agentErr } = await svc.from("agents").select("id").eq("user_id", ctx.agentUserId).maybeSingle()
    if (agentErr) console.error(`[voice/inbound] the line's agent could not be read: ${agentErr.message}`)
    agentRowId = (agent as { id?: string } | null)?.id ?? null
  }

  // INBOUND CALL CLASSIFICATION — the caller-routing decision, keyed to the
  // resolved contact so it merges into the contact-timeline (seller-lifetime
  // overview reads resulting_contact_id). The AI answered (ai_handled=true);
  // transfer_reason is enriched later if the turn route hands off to a human.
  // Best-effort — never blocks the answer. (This write moved from the retired
  // Vapi function-tools onto the Twilio-native lane.)
  if (contactId) {
    try {
      await sentinelWrite(svc, svc.from("inbound_call_classifications").insert({
        brokerage_id: ctx.brokerageId,
        caller_phone: from,
        caller_phone_digits: callerDigits,
        classification,
        ai_handled: true,
        resulting_contact_id: contactId,
        classified_at: new Date().toISOString(),
      }), { table: "inbound_call_classifications", flow: "inbound_call_classification", reason: "the call must be answered; a lost classification row is ledgered" })
    } catch { /* best-effort — never block the answer */ }
  }

  if (contactId || leadId || identityHeld) {
    // ── IDEMPOTENCE (m464) ────────────────────────────────────────────────────
    // Twilio retries any webhook it believes failed, so this handler must be
    // safe to run twice for ONE call. It previously was not: a retry inserted a
    // SECOND ledger row carrying the same vendor call id, and since every later
    // stage of the call resolves its row with maybeSingle(), the duplicate did
    // not merely litter the ledger — it broke the rest of that call outright.
    //
    // m464's uq_voice_calls_vendor_call_id makes the DATABASE the arbiter
    // instead of an application check-then-insert, which is a race with a nicer
    // shape rather than a fix. The second delivery now loses at SQLSTATE 23505.
    //
    // 23505 on that index means exactly one thing — "this call is already
    // recorded" — which is the IDEMPOTENT OUTCOME, not a lost write. It must
    // therefore never reach the self-heal ledger, or every retried call would
    // surface in the weekly repair digest as phantom data loss. Every OTHER
    // error still goes to the sentinel, exactly as before.
    const { data: insertedCall, error: callInsertError } = await svc
      .from("voice_calls")
      .insert({
        brokerage_id: ctx.brokerageId,
        contact_id: contactId,
        lead_id: leadId,
        agent_id: agentRowId,
        direction: "inbound",
        call_type: "ai_inbound", // CHECK value for AI inbound; ai_notes carries the real engine
        status: "in_progress",
        phone_from: from, phone_to: to,
        started_at: new Date().toISOString(),
        vendor_call_id: callSid, // vendor call id (Twilio CallSid here)
        transcription: appendTranscript(null, null, firstMessage),
        // A HELD caller (wave 159 Dec 23, lane ID): the call row attaches to nobody and carries the candidate ids (ids only) for the
        // person who reviews it; voice_calls has no metadata column, so the engine note carries them (decodeOutboundBrief reads an
        // OUTBOUND brief only and answers null for this shape).
        ai_notes: identityHeld
          ? JSON.stringify({ engine: "twilio", identity_review: { verdict: identityHeld.verdict, candidates: identityHeld.candidates, reasons: identityHeld.reasons } })
          : "engine:twilio",
      })
      .select("id")
      .maybeSingle()

    const alreadyRecorded = (callInsertError as any)?.code === "23505"

    if (callInsertError && !alreadyRecorded) {
      // Sentinel-tracked (pass 4): a lost call-ledger row used to vanish
      // silently — now it lands on the self-heal ledger for the repair digest.
      const { sentinelWrite } = await import("@/lib/kernel/write-sentinel")
      await sentinelWrite(svc, Promise.resolve({ error: callInsertError }), {
        table: "voice_calls", flow: "voice_call_ledger", brokerageId: ctx.brokerageId,
      })
    }

    // ai_isa_calls lifecycle: an INBOUND AI call gets its scoring row now
    // (outbound calls get theirs at placement) so the post-call brain can persist
    // appointment_set + lead_quality_score against it. Best-effort.
    //
    // GATED ON "DID THIS DELIVERY CREATE THE CALL?", not on "does a call row
    // exist?". ai_isa_calls carries no uniqueness of its own, so the old shape —
    // re-read the call by its vendor id, then insert — moved the fork from one
    // table to the next: a retry found the FIRST delivery's row and wrote a
    // second scoring row against it. The insert's own returned id is the only
    // answer that distinguishes the two cases, and the unique index above is
    // what makes that answer trustworthy.
    if (insertedCall?.id && !alreadyRecorded && (contactId || leadId)) {
      // supabase-js RESOLVES a rejected write with { error } — it does not
      // throw — so the try/catch that used to wrap this could never have seen a
      // rejected row. Best-effort stays best-effort; the loss becomes observable.
      const { error: isaError } = await svc.from("ai_isa_calls").insert({
        brokerage_id: ctx.brokerageId,
        contact_id: contactId,
        lead_id: leadId,
        voice_call_id: insertedCall.id,
        script_used: "inbound",
        appointment_set: false,
      })
      if (isaError) {
        const { sentinelWrite } = await import("@/lib/kernel/write-sentinel")
        await sentinelWrite(svc, Promise.resolve({ error: isaError }), {
          table: "ai_isa_calls", flow: "voice_call_ledger", brokerageId: ctx.brokerageId,
        })
      }
    }
  }

  // ConversationRelay only: /api/voice/relay/plan takes the call's identity from this ledger, so a caller who matched
  // nobody (withheld number, identity unreadable) still needs a row. It attaches to no person.
  if (!(contactId || leadId || identityHeld) && relayConfigured()) {
    const { error } = await svc.from("voice_calls").insert({
      brokerage_id: ctx.brokerageId, agent_id: agentRowId, direction: "inbound", call_type: "ai_inbound", status: "in_progress",
      phone_from: from, phone_to: to, started_at: new Date().toISOString(), vendor_call_id: callSid,
      transcription: appendTranscript(null, null, firstMessage), ai_notes: "engine:twilio",
    })
    // 23505 = Twilio retried this webhook and the call is already recorded (uq_voice_calls_vendor_call_id).
    if (error && (error as { code?: string }).code !== "23505") {
      await sentinelWrite(svc, Promise.resolve({ error }), { table: "voice_calls", flow: "voice_call_ledger", brokerageId: ctx.brokerageId })
    }
  }

  // ── RECORDING (opt-in per brokerage, DEFAULT OFF) ───────────────────────────
  // The greeting we are about to speak already announces recording
  // (buildReceptionPrompt passes `recorded: true` — the uniform national
  // posture), so ANNOUNCED ⊇ RECORDED holds either way and arming this can never
  // record a caller who was not told. <Gather> has no record attribute and
  // <Record> is a blocking single-shot verb that would replace the conversation,
  // so an inbound call is recorded by creating a Recording against the LIVE call
  // — one Twilio round trip, and only for a tenant that opted in. A failure
  // means the call is simply not recorded; it is logged, never assumed away.
  if (callSid) {
    const { resolveCallRecordingPolicy, startCallRecording } = await import("@/lib/voice/call-recording")
    const recordingPolicy = await resolveCallRecordingPolicy(svc, ctx.brokerageId)
    if (recordingPolicy.enabled) {
      const started = await startCallRecording(svc, ctx.brokerageId, callSid, url.replace(/\/api\/voice\/twilio\/inbound$/, ""))
      if (!started.ok) {
        console.error(`[voice/inbound] recording NOT armed for CallSid ${callSid}: ${started.error}`)
      }
    }
  }

  const turnUrl = `${url.replace(/\/inbound$/, "/turn")}`
  return xml(await answerTwiml(svc, ctx.brokerageId, firstMessage, turnUrl, callSid, ctx.identity.elevenlabsVoiceId))
}
