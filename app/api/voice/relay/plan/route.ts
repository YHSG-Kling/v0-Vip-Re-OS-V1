import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { NextRequest, NextResponse } from "next/server"
import { timingSafeEqual } from "node:crypto"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveInboundContext, planReceptionTurn, planTurnWithPrompt, bookShowingFromCall, validateTwilioSignature, rsvpOpenHouseFromCall, proposeSellerLeadFromCall, createCallbackTaskFromCall } from "@/lib/voice/twilio-voice"
import { appendTranscript, buildOutboundPrompt } from "@/lib/voice/reception-brain"
import { parseRelayPlanRequest, composePacingRule, relayCallUrl, type RelayPlanResponse } from "@/lib/voice/conversation-relay"
import { PLATFORM_REMOVAL_LINE, OPT_OUT_KEY, objectsToRecording, claimsRecordingStopped } from "@/lib/communication/call-disclosures"
import { claimsRemoval, detectOptOutIntent } from "@/lib/ai-isa/opt-out-utils"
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

  const body = await request.json().catch(() => null)
  if (body?.verify) return verifyHandshake(createServiceClient(), body.verify)
  const req = parseRelayPlanRequest(body)
  if (!req) return NextResponse.json({ error: "bad request" }, { status: 400 })

  const svc = createServiceClient()
  const json = (r: RelayPlanResponse) => NextResponse.json(r)

  // ── WHO IS ON THE CALL — from OUR ledger, by CallSid ─────────────────────────
  // The row was opened by a signature-checked Twilio webhook (or by our own dial). A CallSid with no open row, or a
  // ledger that cannot be read, plans nothing: no model turn, no prospect, no tenant.
  const refuse = () => json({ say: "Sorry, something went wrong. Goodbye.", endSession: true })
  const { data: platformCall, error: platformErr } = await svc.from("platform_reception_calls")
    .select("id, transcript, prospect_id, phone_from, phone_to, ended_at").eq("call_sid", req.callSid).maybeSingle()
  if (platformErr) { console.error(`[voice/relay] reception ledger unreadable for CallSid ${req.callSid}: ${platformErr.message}`); return refuse() }

  // ── PLATFORM SCOPE ──────────────────────────────────────────────────────────
  if (platformCall) {
    const call = platformCall as { id: string; transcript: string | null; prospect_id: string | null; phone_from: string | null; phone_to: string | null; ended_at: string | null }
    if (call.ended_at || !call.phone_from || !call.phone_to || !isPlatformNumber(call.phone_to, process.env.TWILIO_PHONE_NUMBER)) return refuse()
    const callerPhone = call.phone_from
    const pctx = await resolvePlatformReceptionContext(svc)
    if (!pctx) return json({ say: "Sorry, something went wrong. Goodbye.", endSession: true })
    const transcript = call.transcript ?? null
    // Lane 76B — same server-resolved prospect identity the <Gather> turn passes.
    const plan = await planReceptionTurn({ deployment: "platform", ctx: pctx, transcript, utterance: req.utterance, extraRules: composePacingRule(req.interrupts),
      prospect: { phone: callerPhone, prospectId: call.prospect_id ?? null, callId: call.id } })
    // The platform line writes no tenant opt-out: a stop is filed for a person, and only the fixed line is spoken about it.
    if (req.utterance === `(pressed ${OPT_OUT_KEY})` || detectOptOutIntent(req.utterance, { spoken: true }).isOptOut || plan.action.kind === "opt_out" || claimsRemoval(plan.say)) {
      const { raiseStopToConfirm } = await import("@/lib/ai-isa/opt-out-writer")
      await raiseStopToConfirm(svc, { brokerageId: null, subject: `platform_call:${call.id}`, words: req.utterance, why: "not_written" })
      plan.say = PLATFORM_REMOVAL_LINE
    }
    const newTranscript = appendTranscript(transcript, req.utterance, plan.say)
    if (call) await sentinelWrite(svc, svc.from("platform_reception_calls").update({ transcript: newTranscript }).eq("id", (call as any).id), { table: "platform_reception_calls", flow: "reception_transcript", reason: "a live call must keep answering; a lost transcript write is ledgered" })

    if (plan.action.kind === "prospect") {
      const prospect = await capturePhoneProspect(svc, {
        phone: callerPhone, name: plan.action.name, email: plan.action.email,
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
  const { data: call, error: callErr } = await svc.from("voice_calls").select("id, contact_id, lead_id, agent_id, transcription, ai_notes, direction, brokerage_id, phone_from, phone_to, ended_at")
    .eq("vendor_call_id", req.callSid).maybeSingle()
  if (callErr) console.error(`[voice/relay] call ledger unreadable for CallSid ${req.callSid}: ${callErr.message}`)
  const ledger = call as { brokerage_id: string | null; phone_from: string | null; phone_to: string | null; direction: string | null; ended_at: string | null } | null
  if (callErr || !ledger || ledger.ended_at) return refuse()
  // OUR number on the leg: the dialed number inbound, the caller id outbound.
  const ourNumber = ledger.direction === "outbound" ? ledger.phone_from : ledger.phone_to
  const ctx = ourNumber ? await resolveInboundContext(svc, ourNumber) : null
  if (!ctx || ctx.brokerageId !== ledger.brokerage_id) return refuse()
  const transcript = (call as any)?.transcription ?? null
  const brief = (call as any)?.direction === "outbound" ? decodeOutboundBrief((call as any)?.ai_notes) : null

  // THE STOP, both directions, BEFORE any model turn — the same one path as the turn route (honorSpokenStop).
  const honorStop = async (channel: "telephone" | "all" | "email", confirm = false) => {
    const { honorSpokenStop } = await import("@/lib/ai-isa/opt-out-writer")
    const res = await honorSpokenStop(svc, {
      channel, brokerageId: ctx.brokerageId, contactId: (call as any).contact_id ?? null, leadId: (call as any).lead_id ?? null,
      callerPhone: (ledger.direction === "outbound" ? ledger.phone_to : ledger.phone_from) || null, callId: (call as any).id, agentUserId: ctx.agentUserId ?? null, words: req.utterance, confirm,
    })
    const heard = appendTranscript(transcript, req.utterance, res.say)
    if (channel === "email") {
      await sentinelWrite(svc, svc.from("voice_calls").update({ transcription: heard }).eq("id", (call as any).id), { table: "voice_calls", flow: "voice_transcript", reason: "a live call must keep answering; a lost transcript write is ledgered" })
      return json({ say: res.say, endSession: false })
    }
    let transferred = false
    if (res.outcome === "refused" && ctx.forwardNumber) {
      const { resolveTenantTwilioCreds } = await import("@/lib/voice/twilio-tenancy")
      const creds = await resolveTenantTwilioCreds(svc, ctx.brokerageId)
      transferred = creds ? await redirectLiveCallToDial(req.callSid, res.say, ctx.forwardNumber, creds) : false
    }
    await sentinelWrite(svc, svc.from("voice_calls").update({ status: "completed", outcome: res.outcome === "recorded" ? "opt_out" : transferred ? "transferred" : "completed", ended_at: new Date().toISOString(), transcription: heard }).eq("id", (call as any).id), { table: "voice_calls", flow: "voice_opt_out_close", reason: "the opt-out is recorded on the suppression rails; the call-row close is ledgered if lost" })
    return json(transferred ? { say: "", endSession: true, transferred } : { say: res.say, endSession: true })
  }
  const pressed = req.utterance === `(pressed ${OPT_OUT_KEY})`
  if (objectsToRecording(req.utterance)) {
    const { honorRecordingObjection } = await import("@/lib/ai-isa/opt-out-writer")
    const line = await honorRecordingObjection(svc, { brokerageId: ctx.brokerageId, callSid: req.callSid, callId: (call as any).id, agentUserId: ctx.agentUserId ?? null })
    if (!detectOptOutIntent(req.utterance, { spoken: true }).isOptOut) {
      await sentinelWrite(svc, svc.from("voice_calls").update({ transcription: appendTranscript(transcript, req.utterance, line) }).eq("id", (call as any).id), { table: "voice_calls", flow: "voice_transcript", reason: "a live call must keep answering; a lost transcript write is ledgered" })
      return json({ say: line, endSession: false })
    }
  }
  if (pressed) return honorStop("telephone")
  const opt = detectOptOutIntent(req.utterance, { spoken: true })
  if (opt.isOptOut) return honorStop(opt.channel === "all" ? "all" : opt.channel === "email" ? "email" : "telephone", opt.ambiguous)
  // A limit on WHEN or HOW to reach them is not a stop: it is remembered on the contact.
  if (opt.preference && (call as any)?.contact_id) {
    const { rememberStatedPreferences } = await import("@/lib/kernel/conversation-memory")
    const kept = await rememberStatedPreferences(svc, { brokerageId: ctx.brokerageId, contactId: (call as any).contact_id, body: req.utterance, channel: "voice" })
    if (kept.error) console.error(`[voice] the stated preference was not saved: ${kept.error}`)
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
  // The model never says recording stopped: only the real stop does (wave 160 LP1).
  if (claimsRecordingStopped(plan.say)) {
    const { honorRecordingObjection } = await import("@/lib/ai-isa/opt-out-writer")
    plan.say = await honorRecordingObjection(svc, { brokerageId: ctx.brokerageId, callSid: req.callSid, callId: (call as any).id, agentUserId: ctx.agentUserId ?? null })
  }
  const claimed = claimsRemoval(plan.say)
  if (plan.action.kind === "opt_out" || claimed) return honorStop(claimed && /e ?-?mail/i.test(plan.say) && !/\b(?:call|text)/i.test(plan.say) ? "email" : "telephone")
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

/**
 * THE SOCKET HANDSHAKE, verified here because the companion holds no Twilio token. The token is the one belonging to the
 * account of the CALL's owner (our ledger, by CallSid): platform master for the platform line, else the tenant resolver
 * (bring-your-own / Connect, managed subaccount, master). The claimed AccountSid must be that account, so a signature from
 * one account cannot be replayed onto another account's call. Anything unknown, unreadable or mismatched refuses.
 */
async function verifyHandshake(svc: ReturnType<typeof createServiceClient>, v: { signature?: unknown; url?: unknown; accountSid?: unknown; callSid?: unknown }) {
  const no = (why: string) => {
    console.warn(`[voice/relay] handshake refused for CallSid ${String(v.callSid ?? "")}: ${why}`)
    return NextResponse.json({ verified: false }, { status: 403 })
  }
  const signature = String(v.signature ?? "")
  const accountSid = String(v.accountSid ?? "")
  const callSid = String(v.callSid ?? "")
  const url = process.env.CONVERSATION_RELAY_WSS_URL ?? ""
  if (!signature || !accountSid || !callSid) return no("incomplete")
  // The signed URL names the call (?call=<CallSid>): it must be the call in "setup", which the ledger is read by below.
  if (!url || v.url !== relayCallUrl(url, callSid)) return no("the signed URL is not this app's relay URL for this call")

  let owner: { accountSid: string; authToken: string } | null = null
  const { data: platformCall, error: platformErr } = await svc.from("platform_reception_calls")
    .select("phone_to, ended_at").eq("call_sid", callSid).maybeSingle()
  if (platformErr) return no("reception ledger unreadable")
  if (platformCall) {
    const c = platformCall as { phone_to: string | null; ended_at: string | null }
    if (c.ended_at || !c.phone_to || !isPlatformNumber(c.phone_to, process.env.TWILIO_PHONE_NUMBER)) return no("not an open platform call")
    owner = { accountSid: process.env.TWILIO_ACCOUNT_SID ?? "", authToken: process.env.TWILIO_AUTH_TOKEN ?? "" }
  } else {
    const { data: call, error } = await svc.from("voice_calls").select("brokerage_id, ended_at").eq("vendor_call_id", callSid).maybeSingle()
    const c = call as { brokerage_id: string | null; ended_at: string | null } | null
    if (error || !c?.brokerage_id || c.ended_at) return no("not an open call")
    const { resolveTenantTwilioCreds } = await import("@/lib/voice/twilio-tenancy")
    owner = await resolveTenantTwilioCreds(svc, c.brokerage_id)
  }
  if (!owner?.authToken || owner.accountSid !== accountSid) return no("unknown account for this call")
  if (!validateTwilioSignature(owner.authToken, relayCallUrl(url, callSid), {}, signature)) return no("signature mismatch")
  return NextResponse.json({ verified: true })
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
