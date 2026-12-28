import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { NextRequest, NextResponse } from "next/server"
import { timingSafeEqual } from "node:crypto"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveInboundContext, planReceptionTurn, planTurnWithPrompt, bookShowingFromCall, rsvpOpenHouseFromCall, proposeSellerLeadFromCall, createCallbackTaskFromCall } from "@/lib/voice/twilio-voice"
import { appendTranscript, buildOutboundPrompt } from "@/lib/voice/reception-brain"
import { parseRelayPlanRequest, composePacingRule, type RelayPlanResponse } from "@/lib/voice/conversation-relay"
import { isPlatformNumber, resolvePlatformReceptionContext, capturePhoneProspect } from "@/lib/voice/platform-reception"
import { decodeOutboundBrief } from "@/lib/voice/twilio-outbound"

export const dynamic = "force-dynamic"

/**
 * CONVERSATIONRELAY — PLAN. The streaming companion holds the socket; the
 * BRAIN LIVES HERE. Each caller utterance arrives as one authenticated POST
 * (shared secret, timing-safe) and gets the SAME scope resolution, prompts,
 * side-effects, and legal posture as the <Gather> turn webhook: platform
 * prospects, tenant bookings, deterministic opt-out honor, human transfer
 * (executed server-side via a live-call REST redirect — the companion never
 * touches Twilio credentials). Two transports, one brain — zero drift by
 * construction: this route calls the exact planners/actors the turn route calls.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.RELAY_SHARED_SECRET
  const given = request.headers.get("x-relay-secret") ?? ""
  if (!secret || !given || Buffer.from(secret).length !== Buffer.from(given).length
    || !timingSafeEqual(Buffer.from(secret), Buffer.from(given))) {
    return new NextResponse("unauthorized", { status: 401 })
  }

  const req = parseRelayPlanRequest(await request.json().catch(() => null))
  if (!req) return NextResponse.json({ error: "bad request" }, { status: 400 })

  const svc = createServiceClient()
  const json = (r: RelayPlanResponse) => NextResponse.json(r)

  // ── PLATFORM SCOPE ──────────────────────────────────────────────────────────
  if (isPlatformNumber(req.to, process.env.TWILIO_PHONE_NUMBER)) {
    const pctx = await resolvePlatformReceptionContext(svc)
    if (!pctx) return json({ say: "Sorry, something went wrong. Goodbye.", endSession: true })
    const { data: call } = await svc.from("platform_reception_calls")
      .select("id, transcript, prospect_id").eq("call_sid", req.callSid).maybeSingle()
    const transcript = (call as any)?.transcript ?? null
    // Lane 76B — same server-resolved prospect identity the <Gather> turn passes.
    const plan = await planReceptionTurn({ deployment: "platform", ctx: pctx, transcript, utterance: req.utterance, extraRules: composePacingRule(req.interrupts),
      prospect: { phone: req.from ?? null, prospectId: (call as any)?.prospect_id ?? null, callId: (call as any)?.id ?? null } })
    const newTranscript = appendTranscript(transcript, req.utterance, plan.say)
    if (call) await sentinelWrite(svc, svc.from("platform_reception_calls").update({ transcript: newTranscript }).eq("id", (call as any).id), { table: "platform_reception_calls", flow: "reception_transcript", reason: "a live call must keep answering; a lost transcript write is ledgered" })

    if (plan.action.kind === "prospect") {
      const prospect = await capturePhoneProspect(svc, {
        phone: req.from, name: plan.action.name, email: plan.action.email,
        company: plan.action.company, roleInterest: plan.action.roleInterest, note: plan.action.note,
      })
      if (call && prospect) {
        await sentinelWrite(svc, svc.from("platform_reception_calls").update({ prospect_id: prospect.id, outcome: "prospect_captured" })
          .eq("id", (call as any).id), { table: "platform_reception_calls", flow: "reception_prospect_link", reason: "the prospect row already landed; a lost call link is ledgered" })
      }
      return json({ say: plan.say, endSession: false })
    }
    if (plan.action.kind === "transfer" && pctx.forwardNumber) {
      const transferred = await redirectLiveCallToDial(req.callSid, plan.say, pctx.forwardNumber, {
        accountSid: process.env.TWILIO_ACCOUNT_SID ?? "", authToken: pctx.authToken,
      })
      if (call) await sentinelWrite(svc, svc.from("platform_reception_calls").update({ status: "transferred", outcome: "support_transfer", ended_at: new Date().toISOString() }).eq("id", (call as any).id), { table: "platform_reception_calls", flow: "reception_transfer_stamp", reason: "a live call must keep answering; a lost status stamp is ledgered" })
      return json({ say: transferred ? "" : plan.say, endSession: true, transferred })
    }
    return json({ say: plan.say, endSession: plan.action.kind === "hangup" })
  }

  // ── TENANT SCOPES (inbound by To; outbound by From) ─────────────────────────
  let ctx = await resolveInboundContext(svc, req.to)
  if (!ctx) ctx = await resolveInboundContext(svc, req.from)
  if (!ctx) return json({ say: "Sorry, something went wrong. Goodbye.", endSession: true })

  const { data: call } = await svc.from("voice_calls").select("id, contact_id, lead_id, agent_id, transcription, ai_notes, direction")
    .eq("vendor_call_id", req.callSid).maybeSingle()
  const transcript = (call as any)?.transcription ?? null
  const brief = (call as any)?.direction === "outbound" ? decodeOutboundBrief((call as any)?.ai_notes) : null

  // Deterministic opt-out on outbound — same law, same writer as the turn route.
  // Lane 76A identity fix: a LEAD-only outbound leg (voice_calls.lead_id, no
  // contact_id) was skipped here entirely — the turn route already honoured it
  // under entityType "lead". Same rule, same entity class, both transports.
  if (brief && call && ((call as any).contact_id || (call as any).lead_id)) {
    const { detectOptOutIntent } = await import("@/lib/ai-isa/opt-out-utils")
    const opt = detectOptOutIntent(req.utterance)
    if (opt.isOptOut && opt.confidence === "high") {
      const ack = "Understood — I've recorded that, and we won't call again. Sorry to have bothered you. Goodbye."
      // The secret-verified door's writer (wave 146) — not the "use server" action. Wave 160 F1b: the result is READ,
      // and a refused (or thrown) write is never closed or counted as honoured.
      const { processOptOutFromVerifiedInbound, raiseSpokenOptOutNotRecorded, OPT_OUT_NOT_RECORDED_LINE, OPT_OUT_HANGUP_LINE } = await import("@/lib/ai-isa/opt-out-writer")
      // Leads are NOT contacts — the opt-out lands on the right entity class.
      const entity = { entityType: (call as any).contact_id ? "contact" as const : "lead" as const, entityId: ((call as any).contact_id ?? (call as any).lead_id) as string }
      let refusal: string | null = null
      try {
        const result = await processOptOutFromVerifiedInbound({
          ...entity, channel: opt.channel === "all" ? "all" : "phone",
          source: "inbound_call", rawMessage: req.utterance.slice(0, 300), brokerageId: ctx.brokerageId,
        })
        if (!result.success) refusal = result.error ?? "refused"
      } catch (e) { refusal = e instanceof Error ? e.message : String(e) }
      if (refusal) {
        await raiseSpokenOptOutNotRecorded(svc, { ...entity, brokerageId: ctx.brokerageId, callId: (call as any).id, agentUserId: ctx.agentUserId ?? null, error: refusal })
        const { resolveTenantTwilioCreds } = await import("@/lib/voice/twilio-tenancy")
        const creds = ctx.forwardNumber ? await resolveTenantTwilioCreds(svc, ctx.brokerageId) : null
        const transferred = creds && ctx.forwardNumber ? await redirectLiveCallToDial(req.callSid, OPT_OUT_NOT_RECORDED_LINE, ctx.forwardNumber, creds) : false
        const heard = appendTranscript(transcript, req.utterance, transferred ? OPT_OUT_NOT_RECORDED_LINE : OPT_OUT_HANGUP_LINE)
        await sentinelWrite(svc, svc.from("voice_calls").update({ status: "completed", outcome: transferred ? "transferred" : "completed", ended_at: new Date().toISOString(), transcription: heard }).eq("id", (call as any).id), { table: "voice_calls", flow: "voice_transcript", reason: "a live call must keep answering; a lost transcript write is ledgered" })
        return json(transferred ? { say: "", endSession: true, transferred } : { say: OPT_OUT_HANGUP_LINE, endSession: true })
      }
      await sentinelWrite(svc, svc.from("voice_calls").update({ status: "completed", outcome: "opt_out", ended_at: new Date().toISOString(), transcription: appendTranscript(transcript, req.utterance, ack) }).eq("id", (call as any).id), { table: "voice_calls", flow: "voice_opt_out_close", reason: "the opt-out is recorded on the suppression rails above; the call-row close is ledgered if lost" })
      return json({ say: ack, endSession: true })
    }
  }

  const pacing = composePacingRule(req.interrupts)
  const plan = brief
    ? await planTurnWithPrompt(
        `${buildOutboundPrompt(ctx.identity, { objective: brief.objective, contactName: brief.contactName, extraSystemPrompt: brief.systemPrompt }).systemPrompt}${pacing ? `\n\n${pacing}` : ""}`,
        transcript, req.utterance, undefined, {},
        // Lane 86D: the outbound-brief turn books on the calling tenant.
        { brokerageId: ctx.brokerageId, agentId: (call as any)?.agent_id ?? null })
    : await planReceptionTurn({
        deployment: "tenant", ctx, transcript, utterance: req.utterance, svc, extraRules: pacing,
        // agentId = voice_calls.agent_id (agents.id) — never ctx.agentUserId (users.id). Lane 76A.
        voiceToolCtx: call ? { callId: (call as any).id, contactId: (call as any).contact_id ?? null, leadId: (call as any).lead_id ?? null, agentId: (call as any).agent_id ?? null } : undefined,
      })
  const newTranscript = appendTranscript(transcript, req.utterance, plan.say)
  if (call) await sentinelWrite(svc, svc.from("voice_calls").update({ transcription: newTranscript }).eq("id", (call as any).id), { table: "voice_calls", flow: "voice_transcript", reason: "a live call must keep answering; a lost transcript write is ledgered" })

  if (plan.action.kind === "transfer" && ctx.forwardNumber) {
    // WARM BRIDGE first — same brief-then-bridge as the Gather lane: redirect
    // the caller's live call into the hold conference, ring the agent with
    // the whisper. Blind redirect stays the honest fallback.
    const { resolveTenantTwilioCreds } = await import("@/lib/voice/twilio-tenancy")
    const creds = await resolveTenantTwilioCreds(svc, ctx.brokerageId)
    if (call && creds) {
      const { startWarmBridge, twimlHoldInConference, conferenceNameFor } = await import("@/lib/voice/warm-transfer")
      const bridged = await startWarmBridge(svc, ctx, {
        callerCallSid: req.callSid, callerLabel: "a caller",
        topic: req.utterance.slice(0, 90) || null, voiceCallId: (call as any).id,
      })
      if (bridged) {
        const { callConnector } = await import("@/lib/agentic-os/connector-gateway")
        const hold = await callConnector({
          connector: "twilio", baseUrl: "https://api.twilio.com",
          path: `/2010-04-01/Accounts/${creds.accountSid}/Calls/${req.callSid}.json`, method: "POST", bodyType: "form",
          body: { Twiml: twimlHoldInConference(`${plan.say} One moment while I bring them in.`, conferenceNameFor(req.callSid)) },
          auth: { style: "basic", username: creds.accountSid, password: creds.authToken },
        })
        if (hold.ok) return json({ say: "", endSession: true, transferred: true })
      }
    }
    const transferred = creds ? await redirectLiveCallToDial(req.callSid, plan.say, ctx.forwardNumber, creds) : false
    if (call) await sentinelWrite(svc, svc.from("voice_calls").update({ status: "completed", outcome: "transferred", ended_at: new Date().toISOString(), transcription: newTranscript }).eq("id", (call as any).id), { table: "voice_calls", flow: "voice_transfer_close", reason: "a live call must keep answering; a lost status stamp is ledgered" })
    return json({ say: transferred ? "" : plan.say, endSession: true, transferred })
  }
  if (plan.action.kind === "book" && call && (call as any).contact_id && (call as any).agent_id) {
    await bookShowingFromCall(svc, ctx, call as any, plan.action.dateTime)
  }
  if (plan.action.kind === "rsvp" && call) {
    await rsvpOpenHouseFromCall(svc, ctx, call as any, plan.action.address)
  }
  if (plan.action.kind === "seller_lead" && call) {
    await proposeSellerLeadFromCall(svc, ctx, call as any, plan.action.address)
  }
  if (plan.action.kind === "callback" && call) {
    await createCallbackTaskFromCall(svc, ctx, call as any, plan.action.phone, plan.action.whenPhrase, plan.action.reason)
  }
  if (plan.action.kind === "hangup" && call) {
    await sentinelWrite(svc, svc.from("voice_calls").update({ status: "completed", outcome: "completed", ended_at: new Date().toISOString(), transcription: newTranscript }).eq("id", (call as any).id), { table: "voice_calls", flow: "voice_hangup_close", reason: "a live call must keep answering; a lost status stamp is ledgered" })
  }
  return json({ say: plan.say, endSession: plan.action.kind === "hangup" })
}

/** Re-point the LIVE call at a human via Twilio's call-update REST API — the
 *  server does the transfer so the companion never holds credentials. */
async function redirectLiveCallToDial(
  callSid: string, say: string, forwardNumber: string,
  creds: { accountSid: string; authToken: string },
): Promise<boolean> {
  if (!creds.accountSid || !creds.authToken) return false
  const { twimlTransfer } = await import("@/lib/voice/reception-brain")
  const { callConnector } = await import("@/lib/agentic-os/connector-gateway")
  const res = await callConnector({
    connector: "twilio",
    baseUrl: "https://api.twilio.com",
    path: `/2010-04-01/Accounts/${creds.accountSid}/Calls/${callSid}.json`,
    method: "POST",
    bodyType: "form",
    body: { Twiml: twimlTransfer(say, forwardNumber) },
    auth: { style: "basic", username: creds.accountSid, password: creds.authToken },
  })
  return res.ok
}
