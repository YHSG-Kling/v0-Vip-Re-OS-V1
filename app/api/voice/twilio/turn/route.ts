import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveInboundContext, validateTwilioSignature, planReceptionTurn } from "@/lib/voice/twilio-voice"
import { twimlGatherTurn, twimlTransfer, twimlHangup, appendTranscript } from "@/lib/voice/reception-brain"
import { OPT_OUT_KEY, OTHER_KEY_LINE, PLATFORM_REMOVAL_LINE, objectsToRecording, claimsRecordingStopped } from "@/lib/communication/call-disclosures"
import { claimsRemoval, detectOptOutIntent } from "@/lib/ai-isa/opt-out-utils"
import { isPlatformNumber, resolvePlatformReceptionContext, capturePhoneProspect } from "@/lib/voice/platform-reception"

export const dynamic = "force-dynamic"

const xml = (body: string, status = 200) => new NextResponse(body, { status, headers: { "Content-Type": "text/xml" } })

/**
 * TWILIO VOICE — TURN. Each caller utterance arrives here (SpeechResult).
 * The scope's ledger row (by CallSid) is the session: transcript in, plan out.
 * Platform scope: prospect capture into the growth funnel + support routing.
 * Tenant scopes: booking creates the scheduled showing, transfer dials the
 * human, hangup closes + completes the ledger (call intelligence + the
 * showing lifecycle take it from there).
 */
export async function POST(request: NextRequest) {
  const form = await request.formData()
  const params: Record<string, string> = {}
  for (const [k, v] of form.entries()) params[k] = String(v)

  const svc = createServiceClient()
  const to = params.To ?? ""
  const callSid = params.CallSid ?? ""
  // The opt-out key (wave 160 LP1) is heard as words so every path below treats it as a stop.
  const speech = (params.SpeechResult ?? "").trim() || (params.Digits === OPT_OUT_KEY ? `(pressed ${OPT_OUT_KEY})` : "")
  const url = `${(process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")}/api/voice/twilio/turn`

  // ── PLATFORM SCOPE: the app's own line ──────────────────────────────────────
  if (isPlatformNumber(to, process.env.TWILIO_PHONE_NUMBER)) {
    const pctx = await resolvePlatformReceptionContext(svc)
    if (!pctx) return xml(twimlHangup("Sorry, something went wrong. Goodbye."))
    if (!validateTwilioSignature(pctx.authToken, url, params, request.headers.get("x-twilio-signature"))) {
      return new NextResponse("invalid signature", { status: 403 })
    }

    const { data: call } = await svc.from("platform_reception_calls")
      .select("id, transcript, prospect_id").eq("call_sid", callSid).maybeSingle()
    const transcript = (call as any)?.transcript ?? null

    if (!speech && params.Digits) return xml(twimlGatherTurn(OTHER_KEY_LINE, url))
    if (!speech) {
      const closer = "No problem — call back any time. Goodbye!"
      if (call) await finishPlatformCall(svc, (call as any).id, appendTranscript(transcript, null, closer), "completed", "silence")
      return xml(twimlHangup(closer))
    }

    // Lane 76B — the prospect funnel bundle's identity is SERVER-resolved:
    // Twilio's signed From and the ledger row found by CallSid, never a body.
    const plan = await planReceptionTurn({ deployment: "platform", ctx: pctx, transcript, utterance: speech,
      prospect: { phone: params.From ?? null, prospectId: (call as any)?.prospect_id ?? null, callId: (call as any)?.id ?? null } })
    // The platform line writes no tenant opt-out: a stop is filed for a person, and only the fixed line is spoken about it.
    if (params.Digits === OPT_OUT_KEY || detectOptOutIntent(speech, { spoken: true }).isOptOut || plan.action.kind === "opt_out" || claimsRemoval(plan.say)) {
      const { raiseStopToConfirm } = await import("@/lib/ai-isa/opt-out-writer")
      await raiseStopToConfirm(svc, { brokerageId: null, subject: `platform_call:${(call as any)?.id ?? params.CallSid}`, words: speech, why: "not_written" })
      plan.say = PLATFORM_REMOVAL_LINE
    }
    const newTranscript = appendTranscript(transcript, speech, plan.say)
    if (call) await sentinelWrite(svc, svc.from("platform_reception_calls").update({ transcript: newTranscript }).eq("id", (call as any).id), { table: "platform_reception_calls", flow: "reception_transcript", reason: "a live call must keep answering; a lost transcript write is ledgered" })

    if (plan.action.kind === "prospect") {
      const prospect = await capturePhoneProspect(svc, {
        phone: params.From ?? "",
        name: plan.action.name, email: plan.action.email,
        company: plan.action.company, roleInterest: plan.action.roleInterest, note: plan.action.note,
      })
      if (call && prospect) {
        await sentinelWrite(svc, svc.from("platform_reception_calls").update({ prospect_id: prospect.id, outcome: "prospect_captured" })
          .eq("id", (call as any).id), { table: "platform_reception_calls", flow: "reception_prospect_link", reason: "the prospect row already landed; a lost call link is ledgered" })
      }
      return xml(twimlGatherTurn(plan.say, url))
    }
    if (plan.action.kind === "transfer" && pctx.forwardNumber) {
      if (call) await finishPlatformCall(svc, (call as any).id, newTranscript, "transferred", "support_transfer")
      return xml(twimlTransfer(plan.say, pctx.forwardNumber))
    }
    if (plan.action.kind === "hangup") {
      if (call) await finishPlatformCall(svc, (call as any).id, newTranscript, "completed", (call as any)?.prospect_id ? "prospect_captured" : "completed")
      return xml(twimlHangup(plan.say))
    }
    return xml(twimlGatherTurn(plan.say, url))
  }

  // ── TENANT SCOPES: brokerage/agent lines. INBOUND legs resolve the tenant by
  // the CALLED number (To = ours); OUTBOUND legs by the CALLING number (From =
  // ours) — one turn loop serves both directions. ─────────────────────────────
  let ctx = await resolveInboundContext(svc, to)
  let outboundLeg = false
  if (!ctx) {
    ctx = await resolveInboundContext(svc, params.From ?? "")
    outboundLeg = !!ctx
  }
  if (!ctx) return xml(twimlHangup("Sorry, something went wrong. Goodbye."))

  if (!validateTwilioSignature(ctx.authToken, url, params, request.headers.get("x-twilio-signature"))) {
    return new NextResponse("invalid signature", { status: 403 })
  }

  const { data: call } = await svc.from("voice_calls").select("id, contact_id, lead_id, agent_id, transcription, ai_notes, direction")
    .eq("vendor_call_id", callSid).maybeSingle()
  const transcript = (call as any)?.transcription ?? null

  // A key that is not the opt-out key is not silence: the prompt is repeated and the call stays open.
  if (!speech && params.Digits) return xml(twimlGatherTurn(OTHER_KEY_LINE, url))
  // Silence (Gather timed out with nothing) → one gentle retry then goodbye.
  if (!speech) {
    const closer = "No problem — call back any time. Goodbye!"
    if (call) {
      await finishCall(svc, (call as any).id, appendTranscript(transcript, null, closer))
      await maybeRoutePostCall(svc, call)
    }
    return new NextResponse(twimlHangup(closer), { headers: { "Content-Type": "text/xml" } })
  }

  const brief = outboundLeg || (call as any)?.direction === "outbound"
    ? (await import("@/lib/voice/twilio-outbound")).decodeOutboundBrief((call as any)?.ai_notes)
    : null
  // A retried webhook for a call already closed: nothing is written or planned twice (the relay lane refuses the same way).
  if (call) {
    const { data: closed } = await svc.from("voice_calls").select("ended_at").eq("id", (call as any).id).maybeSingle()
    if ((closed as { ended_at?: string | null } | null)?.ended_at) return xml(twimlHangup("Goodbye."))
  }

  // THE STOP, on every tenant leg, BEFORE any model turn — not left to the prompt. honorSpokenStop writes, reads the result and
  // says only what was saved (wave 160 LP1).
  const honorStop = async (channel: "telephone" | "all" | "email", confirm = false) => {
    const { honorSpokenStop } = await import("@/lib/ai-isa/opt-out-writer")
    const res = await honorSpokenStop(svc, {
      channel, brokerageId: ctx!.brokerageId, contactId: (call as any)?.contact_id ?? null, leadId: (call as any)?.lead_id ?? null,
      callerPhone: (outboundLeg ? params.To : params.From) || null, callId: (call as any)?.id ?? null, agentUserId: ctx!.agentUserId ?? null, words: speech, confirm,
    })
    const heard = appendTranscript(transcript, speech, res.say)
    // An e-mail request keeps the call open: it says nothing about calls.
    if (channel === "email") {
      if (call) await sentinelWrite(svc, svc.from("voice_calls").update({ transcription: heard }).eq("id", (call as any).id), { table: "voice_calls", flow: "voice_transcript", reason: "a live call must keep answering; a lost transcript write is ledgered" })
      return xml(twimlGatherTurn(res.say, url))
    }
    if (res.outcome === "refused" && ctx!.forwardNumber) {
      if (call) await finishCall(svc, (call as any).id, heard, "transferred")
      return xml(twimlTransfer(res.say, ctx!.forwardNumber))
    }
    if (call) await finishCall(svc, (call as any).id, heard, res.outcome === "recorded" ? "opt_out" : "completed")
    return xml(twimlHangup(res.say))
  }
  if (objectsToRecording(speech)) {
    const { honorRecordingObjection } = await import("@/lib/ai-isa/opt-out-writer")
    const line = await honorRecordingObjection(svc, { brokerageId: ctx.brokerageId, callSid, callId: (call as any)?.id ?? null, agentUserId: ctx.agentUserId ?? null })
    // "Stop recording and stop calling me" is both: the stop is honoured after the recording is.
    if (!detectOptOutIntent(speech, { spoken: true }).isOptOut) {
      if (call) await sentinelWrite(svc, svc.from("voice_calls").update({ transcription: appendTranscript(transcript, speech, line) }).eq("id", (call as any).id), { table: "voice_calls", flow: "voice_transcript", reason: "a live call must keep answering; a lost transcript write is ledgered" })
      return xml(twimlGatherTurn(line, url))
    }
  }
  if (params.Digits === OPT_OUT_KEY) return honorStop("telephone")
  const opt = detectOptOutIntent(speech, { spoken: true })
  if (opt.isOptOut) return honorStop(opt.channel === "all" ? "all" : opt.channel === "email" ? "email" : "telephone", opt.ambiguous)
  // A limit on WHEN or HOW to reach them is not a stop: it is remembered on the contact.
  if (opt.preference && (call as any)?.contact_id) {
    const { rememberStatedPreferences } = await import("@/lib/kernel/conversation-memory")
    const kept = await rememberStatedPreferences(svc, { brokerageId: ctx!.brokerageId, contactId: (call as any).contact_id, body: speech, channel: "voice" })
    if (kept.error) console.error(`[voice] the stated preference was not saved: ${kept.error}`)
  }

  const plan = brief
    ? await (async () => {
        const { buildOutboundPrompt } = await import("@/lib/voice/reception-brain")
        const { planTurnWithPrompt } = await import("@/lib/voice/twilio-voice")
        // Lane 99B — the called CONTACT's memory (voice_calls.contact_id), scoped to
        // the calling number's brokerage; a lead-only call has none (clean skip).
        const { loadContactMemoryForPrompt, contactMemoryPromptSection } = await import("@/lib/kernel/conversation-memory")
        const contactMemory = await loadContactMemoryForPrompt({ contactId: (call as any)?.contact_id ?? null, brokerageId: ctx!.brokerageId, client: svc })
        const { systemPrompt: briefPrompt } = buildOutboundPrompt(ctx!.identity, {
          objective: brief.objective, contactName: brief.contactName, extraSystemPrompt: brief.systemPrompt,
        }, contactMemory ? { hasContactInfo: true, memory: contactMemory.spine } : undefined)
        const memorySection = contactMemoryPromptSection(contactMemory)
        const systemPrompt = memorySection ? `${briefPrompt}\n\n${memorySection}` : briefPrompt
        // Lane 86D: the outbound-brief turn books on the calling tenant (it
        // used to reach generateTextRouted with no brokerageId — unbooked).
        return planTurnWithPrompt(systemPrompt, transcript, speech, undefined, {},
          { brokerageId: ctx!.brokerageId, agentId: (call as any)?.agent_id ?? null })
      })()
    : await planReceptionTurn({
        deployment: "tenant", ctx, transcript, utterance: speech, svc,
        // agentId = voice_calls.agent_id (agents.id) — never ctx.agentUserId (users.id). Lane 76A.
        voiceToolCtx: call ? { callId: (call as any).id, contactId: (call as any).contact_id ?? null, leadId: (call as any).lead_id ?? null, agentId: (call as any).agent_id ?? null } : undefined,
      })
  // The model's own signal, or a reply claiming removal: written first, and the model's words are never spoken for it.
  // The model never says recording stopped: only the real stop does (wave 160 LP1).
  if (claimsRecordingStopped(plan.say)) {
    const { honorRecordingObjection } = await import("@/lib/ai-isa/opt-out-writer")
    plan.say = await honorRecordingObjection(svc, { brokerageId: ctx!.brokerageId, callSid: callSid, callId: (call as any)?.id ?? null, agentUserId: ctx!.agentUserId ?? null })
  }
  const claimed = claimsRemoval(plan.say)
  if (plan.action.kind === "opt_out" || claimed) return honorStop(claimed && /e ?-?mail/i.test(plan.say) && !/\b(?:call|text)/i.test(plan.say) ? "email" : "telephone")
  const newTranscript = appendTranscript(transcript, speech, plan.say)
  if (call) {
    await sentinelWrite(svc, svc.from("voice_calls").update({ transcription: newTranscript }).eq("id", (call as any).id), { table: "voice_calls", flow: "voice_transcript", reason: "a live call must keep answering; a lost transcript write is ledgered" })
  }

  // ── Actions on the SAME rails as every other engine ────────────────────────
  if (plan.action.kind === "transfer" && ctx.forwardNumber) {
    // WHY THE AI HANDED OFF. `inbound_call_classifications.transfer_reason` was
    // READ BY CODE AND WRITTEN BY NOBODY (census 1b) — the contact timeline on
    // the seller lifetime overview selects it
    // (app/crm/contacts/[contactId]/seller-lifetime-overview.tsx:67), so every
    // classified inbound call showed a handoff with no stated reason. The
    // classification writer's own note anticipated this half and it was never
    // built: "transfer_reason is enriched later if the turn route hands off to a
    // human" (app/api/voice/twilio/inbound/route.ts:119-120). This IS that turn
    // route, and this IS the hand-off, so the reason is written here.
    //
    // The reason is the caller's OWN last utterance — the sentence that made the
    // AI transfer. Nothing is characterised on the caller's behalf.
    //
    // Keyed on the resolved contact within the tenant, newest classification
    // first, because that table carries no voice_call_id: the inbound handler
    // wrote its row seconds earlier for this same caller. Best-effort and
    // never blocking the transfer — the caller is mid-sentence.
    await stampTransferReason(svc, ctx.brokerageId, (call as any)?.contact_id ?? null, speech, ctx.agentUserId ?? null)
    // WARM BRIDGE first (brief-then-bridge): the caller holds while the
    // agent hears the settings-driven whisper and presses 1. Blind <Dial>
    // remains the honest fallback when the bridge can't start.
    if (call) {
      const { startWarmBridge, twimlHoldInConference, conferenceNameFor } = await import("@/lib/voice/warm-transfer")
      const bridged = await startWarmBridge(svc, ctx, {
        callerCallSid: callSid, callerLabel: speech ? "a caller" : "a caller",
        topic: speech.slice(0, 90) || null, voiceCallId: (call as any).id,
      })
      if (bridged) {
        await sentinelWrite(svc, svc.from("voice_calls").update({ transcription: newTranscript }).eq("id", (call as any).id), { table: "voice_calls", flow: "voice_transcript", reason: "a live call must keep answering; a lost transcript write is ledgered" })
        return xml(twimlHoldInConference(`${plan.say} One moment while I bring them in.`, conferenceNameFor(callSid)))
      }
    }
    if (call) await finishCall(svc, (call as any).id, newTranscript, "transferred")
    return new NextResponse(twimlTransfer(plan.say, ctx.forwardNumber), { headers: { "Content-Type": "text/xml" } })
  }
  if (plan.action.kind === "book" && call && (call as any).contact_id && (call as any).agent_id) {
    const { bookShowingFromCall } = await import("@/lib/voice/twilio-voice")
    await bookShowingFromCall(svc, ctx, call as any, plan.action.dateTime)
  }
  if (plan.action.kind === "rsvp" && call) {
    const { rsvpOpenHouseFromCall } = await import("@/lib/voice/twilio-voice")
    await rsvpOpenHouseFromCall(svc, ctx, call as any, plan.action.address)
  }
  if (plan.action.kind === "seller_lead" && call) {
    const { proposeSellerLeadFromCall } = await import("@/lib/voice/twilio-voice")
    await proposeSellerLeadFromCall(svc, ctx, call as any, plan.action.address)
  }
  if (plan.action.kind === "callback" && call) {
    const { createCallbackTaskFromCall } = await import("@/lib/voice/twilio-voice")
    await createCallbackTaskFromCall(svc, ctx, call as any, plan.action.phone, plan.action.whenPhrase, plan.action.reason)
  }
  if (plan.action.kind === "hangup") {
    if (call) {
      await finishCall(svc, (call as any).id, newTranscript)
      // A LEAD's completed call routes through the inbound intent classifier —
      // positive direction converts the lead to a contact (canonical handoff).
      await maybeRoutePostCall(svc, call)
    }
    return new NextResponse(twimlHangup(plan.say), { headers: { "Content-Type": "text/xml" } })
  }

  return new NextResponse(twimlGatherTurn(plan.say, url), { headers: { "Content-Type": "text/xml" } })
}

/** Post-call brain for a closed call: LEAD → classify transcript (convert / halt
 *  / nurture); EVERY call → automatic outcome routing (contact DNC on negative,
 *  agent notify + auto-drafted follow-up on positive, scoring + rolling
 *  qualification). Best-effort — the voice webhook never 500s over post-call. */
async function maybeRoutePostCall(svc: any, call: any): Promise<void> {
  try {
    // A transcript held for a person gets no automated follow-up (lane TR2); the rest of the post-call work still runs.
    let held = false
    if (call?.lead_id) {
      const { routeLeadCallIntent } = await import("@/lib/ai-isa/lead-call-intent")
      held = (await routeLeadCallIntent(svc, call.id)).held === true
    }
    const { routePostCallOutcome } = await import("@/lib/ai-isa/post-call-outcome")
    await routePostCallOutcome(svc, call.id, { held })
  } catch { /* best-effort — the voice webhook never 500s over post-call work */ }
}

/**
 * Record WHY this call left the AI for a human, on the classification row the
 * inbound handler wrote for this caller.
 *
 * `transferred_to_user_id` takes the line's OWN agent user id from the resolved
 * tenant context — never anything the caller said, and never the forward number
 * (that column is a users.id and the number is not one; this table carries no FK
 * on it, so a wrong-class value would be stored happily and read back as a
 * person who was never called).
 */
async function stampTransferReason(
  svc: any,
  brokerageId: string,
  contactId: string | null,
  callerSaid: string,
  agentUserId: string | null,
): Promise<void> {
  if (!contactId) return // an unresolved caller has no classification row to enrich
  try {
    const { data: row } = await svc
      .from("inbound_call_classifications")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .eq("resulting_contact_id", contactId)
      .is("transfer_reason", null)
      .order("classified_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (!row?.id) return
    const reason = (callerSaid ?? "").trim().slice(0, 500) || "Caller asked for a human."
    const { error } = await svc
      .from("inbound_call_classifications")
      .update({ transfer_reason: reason, transferred_to_user_id: agentUserId })
      .eq("id", row.id)
    if (error) {
      console.error("[voice-turn] transfer_reason NOT stamped — the contact timeline shows a handoff with no reason:", error.message)
    }
  } catch {
    /* best-effort — the transfer itself must never wait on the ledger */
  }
}

async function finishCall(svc: any, callId: string, transcript: string, outcome = "completed"): Promise<void> {
  // Sentinel-tracked (pass 4): a call stuck open because its close silently
  // failed is exactly the "data stuck between systems" the self-heal OS hunts.
  const { sentinelWrite } = await import("@/lib/kernel/write-sentinel")
  await sentinelWrite(svc, svc.from("voice_calls").update({
    status: "completed", outcome, ended_at: new Date().toISOString(), transcription: transcript,
  }).eq("id", callId), { table: "voice_calls", flow: "voice_call_ledger" })
}

async function finishPlatformCall(svc: any, callId: string, transcript: string, status: string, outcome: string): Promise<void> {
  await sentinelWrite(svc, svc.from("platform_reception_calls").update({
    status, outcome, ended_at: new Date().toISOString(), transcript,
  }).eq("id", callId), { table: "platform_reception_calls", flow: "reception_call_close", reason: "a live call must keep answering; a lost close is ledgered" })
}
