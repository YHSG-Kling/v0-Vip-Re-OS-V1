import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveInboundContext } from "@/lib/voice/twilio-voice"
import { composeWhisperBriefing, twimlWhisperGather, twimlJoinConference, verifyWarmTransferToken } from "@/lib/voice/warm-transfer"

export const dynamic = "force-dynamic"

const xml = (b: string) => new NextResponse(b, { headers: { "Content-Type": "text/xml" } })

/**
 * WARM-TRANSFER — the agent leg's three steps (one route, ?step=):
 *   whisper  → the settings-driven briefing + press-1 gather
 *   join     → keypress 1 bridges the agent into the caller's conference;
 *              the ledger flips to warm_transferred
 *   fallback → agent-leg StatusCallback: ended WITHOUT joining → the caller
 *              gets an honest "they'll call you right back" (REST redirect)
 *              and the agent a missed-bridge notification — never dead air.
 * Token-gated: these URLs are authored by OUR dial at bridge start; nothing else may drive them.
 * WAVE 159 (159E1, review R-07): the token is PER CALL (lib/voice/warm-transfer.ts verifyWarmTransferToken → the ONE
 * purpose-token signer, checked in constant time in lib/security/secret-crypto.ts): it binds the tenant, the caller's call,
 * its conference, its ledger row, the number the agent leg rings and the words of the briefing, and expires in minutes. It
 * replaced `RELAY_SHARED_SECRET ?? CRON_SECRET` — one platform-wide secret that admitted every tenant's calls and sat in a
 * tenant's own Twilio request log. Everything this route acts on comes from the token's claims, never from the rest of the
 * query; a leg that Twilio says rang a different number than the token names is refused; every row is read in the token's
 * tenant.
 */
export async function POST(request: NextRequest) {
  const url = new URL(request.url)
  const form = await request.formData().catch(() => null)
  const claims = await verifyWarmTransferToken(url.searchParams.get("token"), form ? String(form.get("To") ?? "") || null : null)
  if (!claims) {
    return new NextResponse("not found", { status: 404 })
  }

  const step = url.searchParams.get("step") ?? ""
  const { conf, caller: callerSid, b: brokerageId } = claims
  const voiceCallId = claims.vc || null
  const label = claims.label || "a caller"
  const topic = claims.topic || null

  const svc = createServiceClient()

  if (step === "whisper") {
    // Rebuild the settings-driven identity from the caller's OWN call (the To
    // number the caller dialed) — assistant name/agent/brokerage all live in
    // the tenant-editable AI identity profile. Read in the token's tenant only.
    const { data: call } = await svc.from("voice_calls").select("phone_to").eq("vendor_call_id", callerSid).eq("brokerage_id", brokerageId).maybeSingle()
    const ctx = (call as any)?.phone_to ? await resolveInboundContext(svc, (call as any).phone_to) : null
    const briefing = composeWhisperBriefing(ctx && ctx.brokerageId === brokerageId ? ctx.identity : {}, label, topic)
    const joinUrl = `${url.origin}${url.pathname}?${new URLSearchParams({ step: "join", token: url.searchParams.get("token") ?? "" }).toString()}`
    return xml(twimlWhisperGather(briefing, joinUrl))
  }

  if (step === "join") {
    const digit = String(form?.get("Digits") ?? "")
    if (digit !== "1") return xml('<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Joanna-Neural">No problem — I\'ll take a message.</Say><Hangup/></Response>')
    if (voiceCallId) {
      await sentinelWrite(svc, svc.from("voice_calls").update({ outcome: "warm_transferred", status: "completed", ended_at: new Date().toISOString() })
        .eq("id", voiceCallId).eq("brokerage_id", brokerageId), { table: "voice_calls", flow: "voice_warm_transferred", brokerageId, reason: "the bridge proceeds regardless; a lost outcome stamp is ledgered" })
    }
    return xml(twimlJoinConference(conf))
  }

  if (step === "fallback") {
    const status = String(form?.get("CallStatus") ?? "").toLowerCase()
    if (!["completed", "busy", "no-answer", "failed", "canceled"].includes(status)) return NextResponse.json({ ok: true })
    // Joined bridges already marked warm_transferred — only a MISS falls through.
    const { data: vc } = voiceCallId
      ? await svc.from("voice_calls").select("id, outcome, brokerage_id, agent_id").eq("id", voiceCallId).eq("brokerage_id", brokerageId).maybeSingle()
      : { data: null }
    if ((vc as any)?.outcome === "warm_transferred") return NextResponse.json({ ok: true })

    // Honest exit for the waiting caller: REST-redirect their live call.
    try {
      const { resolveTenantTwilioCreds } = await import("@/lib/voice/twilio-tenancy")
      const creds = await resolveTenantTwilioCreds(svc, brokerageId)
      if (creds) {
        const { callConnector } = await import("@/lib/agentic-os/connector-gateway")
        await callConnector({
          connector: "twilio", baseUrl: "https://api.twilio.com",
          path: `/2010-04-01/Accounts/${creds.accountSid}/Calls/${callerSid}.json`, method: "POST", bodyType: "form",
          body: { Twiml: '<Response><Say voice="Polly.Joanna-Neural">They stepped away for a moment — I\'ve let them know, and they\'ll call you right back. Thanks for your patience!</Say><Hangup/></Response>' },
          auth: { style: "basic", username: creds.accountSid, password: creds.authToken },
        })
      }
    } catch { /* the caller's own hangup remains the worst case */ }
    if ((vc as any)?.id) {
      await sentinelWrite(svc, svc.from("voice_calls").update({ outcome: "warm_bridge_missed", status: "completed", ended_at: new Date().toISOString() })
        .eq("id", (vc as any).id).eq("brokerage_id", brokerageId), { table: "voice_calls", flow: "voice_warm_bridge_missed", brokerageId, reason: "the agent is notified below regardless; a lost outcome stamp is ledgered" })
    }
    // The agent hears about the miss immediately.
    if ((vc as any)?.agent_id) {
      const { data: a } = await svc.from("agents").select("user_id").eq("id", (vc as any).agent_id).eq("brokerage_id", brokerageId).maybeSingle()
      if ((a as any)?.user_id) {
        await sentinelWrite(svc, svc.from("notifications").insert({
          user_id: (a as any).user_id, brokerage_id: brokerageId, type: "warm_bridge_missed",
          title: "You missed a live warm transfer",
          body: `${label} was holding for you${topic ? ` about ${topic}` : ""} — they were told you'll call right back. Transcript on the call record.`,
          entity_type: "voice_call", entity_id: voiceCallId, priority: "high", channel: "in_app", is_read: false,
        }), { table: "notifications", flow: "route_notify", brokerageId, reason: "in-app notification — a lost row is a missed bell, never the business write it follows" })
      }
    }
    return NextResponse.json({ ok: true })
  }

  return xml('<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>')
}
