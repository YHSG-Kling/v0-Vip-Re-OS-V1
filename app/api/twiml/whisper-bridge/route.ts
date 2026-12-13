import { NextRequest, NextResponse } from "next/server"
import { validateTwilioSignature } from "@/lib/voice/twilio-voice"
import { updateWhisperBridgeStatus, stampWhisperAgentHeard } from "@/lib/voice/whisper-bridge-status"

/**
 * TwiML Whisper Bridge Endpoint
 * Handles Twilio call flow: Whisper context to agent, then connect to contact.
 * Every request is Twilio-signed (WEBHOOK_CONTRACT row `whisper-bridge-twiml`,
 * lib/providers/webhook-contract.ts).
 *
 * WAVE 139 (lane 139G — closure audit R-4, plus a door with no backend):
 *   · The local signature check this file carried DUPLICATED the canonical
 *     verifier, and worse: `timingSafeEqual` on buffers of unequal length
 *     THROWS, so a short/forged X-Twilio-Signature answered 500, not 401.
 *     Tombstone — survivor `lib/voice/twilio-voice.ts:32` validateTwilioSignature
 *     (length-checked, timing-safe).
 *
 * WAVE 159 (lane 159E1 — bridge-call P0, review R-04). THIS LEG WAS A SECOND WAY IN, and is not any more:
 *   · It <Dial>ed whatever `contactPhone` its URL said and spoke whatever `whisper` it said — a crafted URL, signed by anyone
 *     who could get the platform to place one leg, rang an arbitrary number. The URL now carries no number and no words: the
 *     answer step takes ONE short-lived signed token (lib/voice/whisper-bridge-status.ts verifyWhisperBridgeToken) minted by the
 *     door AFTER the consumer passed the gate stack, and answerWhisperBridge reads the contact's number from the contact row in
 *     the token's tenant and judges the consumer AGAIN before it answers a <Dial>.
 *   · It checked the signature with the PLATFORM's TWILIO_AUTH_TOKEN, because the leg rode the platform account. The leg now
 *     rides the TENANT's own connection (lib/voice/twilio-tenancy.ts), so the signature is checked with that tenant's token —
 *     the tenant named inside the signed answer token, or the `b` the door wrote into its own status-callback URL (that URL is
 *     itself covered by the signature, so it cannot be swapped).
 *   · The GET variant is TOMBSTONED: the door sets `Method: POST` for both URLs, so nothing the OS authors ever fetches GET —
 *     it served only the old query shape. SURVIVOR: POST below.
 *   · A request with no step, or an old `contactPhone` URL, is refused (401) — nothing is dialled.
 */

/** The URL Twilio signed: the app URL this OS authored into the dial + this path + the query. */
function signedUrl(req: NextRequest): string {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")
  if (!appUrl) return req.url
  const u = new URL(req.url)
  return `${appUrl}${u.pathname}${u.search}`
}

/** Fail closed: no tenant connection, no signature, or a mismatch → false (the caller answers 401). */
async function tenantSignatureOk(req: NextRequest, brokerageId: string | null, postParams: Record<string, string>): Promise<boolean> {
  if (!brokerageId) return false
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { resolveTenantTwilioCreds } = await import("@/lib/voice/twilio-tenancy")
  const creds = await resolveTenantTwilioCreds(createServiceClient(), brokerageId)
  if (!creds?.authToken) {
    console.error("[whisper-bridge] no Twilio connection for the call's tenant — rejecting")
    return false
  }
  return validateTwilioSignature(creds.authToken, signedUrl(req), postParams, req.headers.get("x-twilio-signature"))
}

const unauthorized = () => new NextResponse("<Response></Response>", { headers: { "Content-Type": "text/xml" }, status: 401 })

export async function POST(req: NextRequest) {
  const formData = await req.formData()
  const params: Record<string, string> = {}
  formData.forEach((v, k) => { params[k] = String(v) })
  const { searchParams } = new URL(req.url)
  const step = searchParams.get("step")

  // ── THE ANSWERED AGENT LEG ASKS WHAT TO DO ────────────────────────────────
  if (step === "answer") {
    const { verifyWhisperBridgeToken, answerWhisperBridge } = await import("@/lib/voice/whisper-bridge-status")
    const claims = await verifyWhisperBridgeToken(searchParams.get("token"))
    if (!claims) return unauthorized()
    if (!(await tenantSignatureOk(req, claims.b, params))) return unauthorized()
    const answer = await answerWhisperBridge(claims, { callSid: params["CallSid"] ?? null, calledTo: params["To"] ?? params["Called"] ?? null })
    return new NextResponse(answer.twiml, { headers: { "Content-Type": "text/xml" } })
  }

  if (step !== "status") return unauthorized()
  const brokerageId = searchParams.get("b")
  if (!brokerageId || !(await tenantSignatureOk(req, brokerageId, params))) return unauthorized()

  const callSid = params["CallSid"]
  const callStatus = params["CallStatus"]
  const callDuration = params["CallDuration"]

  if (callSid && callStatus) {
    // ── voice_calls STATUS WRITEBACK ────────────────────────────────────────
    //
    // This used to call app/actions/voice-call-bridge.ts:updateWhisperBridgeStatus,
    // a "use server" export that gated on getAgentContext() — and a provider
    // webhook carries no user session, so that gate refused EVERY invocation
    // with { success: false, error: "Unauthorized" }. The refusal RESOLVED
    // (the §3 shape), the result was never read, and voice_calls.status stayed
    // "initiated" forever on every whispered call. The write now lives at
    // lib/voice/whisper-bridge-status.ts on this route's own authorization —
    // the tenant's Twilio signature verified above, service client, the row
    // pinned to that tenant (wave 159).
    const writeback = await updateWhisperBridgeStatus({
      callSid,
      status: callStatus,
      duration: callDuration ? parseInt(callDuration) : undefined,
      outcome: callStatus,
      brokerageId,
    })
    if (!writeback.success) {
      console.error("[whisper-bridge] status writeback refused — voice_calls keeps its last status:", writeback.error)
    }

    // ── DID THE AGENT ACTUALLY HEAR THE WHISPER? ────────────────────────────
    //
    // `call_whisper_logs.agent_heard` was READ BY CODE AND WRITTEN BY NOBODY
    // (census 1b) — app/dashboard/voice/review/[callId]/page.tsx:152 renders it
    // on the call review page. The column carries a DDL DEFAULT of `true`, so
    // the review page asserted "the agent heard the briefing" on EVERY
    // whispered call, including calls the agent never picked up. The answer
    // TwiML plays `<Say>{whisper}</Say>` on the AGENT'S leg BEFORE it `<Dial>`s
    // the contact, so the briefing is heard if and only if the agent leg was
    // ANSWERED. AUTHORIZATION: the tenant's Twilio signature verified above is
    // this request's credential; the row is read in that tenant only.
    // Wave 159 round Z (lane ZB): the pure answer and the write now live at
    // lib/voice/whisper-bridge-status.ts (agentAnsweredWhisper, stampWhisperAgentHeard)
    // so the dead-letter replay below runs the same code.
    const heard = await stampWhisperAgentHeard({ callSid, brokerageId, callStatus, callDuration: callDuration ?? null })
    if (!heard.ok) {
      console.error("[whisper-bridge] agent_heard NOT stamped — the review page keeps the DDL default 'true':", heard.error)
    }

    // ── A WRITE THAT DID NOT LAND IS KEPT, NOT LOST (wave 159 round Z, lane ZB — Z18 / RA13) ──
    // Twilio does not redeliver a status callback, so a refused write used to be a log line and nothing else. It is parked
    // as an ingress dead letter (unique per tenant + call + status, so a duplicate delivery parks nothing new) and the daily
    // reconciler (lib/kernel/ingress-reconciliation.ts) replays it through the same two writes; one that never lands ages
    // to abandonment and reaches a person (self_heal_events + platform staff) after INGRESS_MAX_ATTEMPTS.
    if (!writeback.success || !heard.ok) {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const { parkIngressEvent } = await import("@/lib/kernel/ingress-continuity")
      await parkIngressEvent(createServiceClient(), {
        provider: "twilio", eventKind: "whisper_bridge_status", externalRef: `${brokerageId}:${callSid}:${callStatus}`,
        payload: { brokerage_id: brokerageId, call_sid: callSid, call_status: callStatus, call_duration: callDuration ?? null, status_error: writeback.success ? null : writeback.error ?? null, heard_error: heard.ok ? null : heard.error ?? null },
      })
    }
  }

  return new NextResponse("<Response></Response>", {
    headers: { "Content-Type": "text/xml" },
  })
}

// TOMBSTONE (wave 159 round Z, lane ZB): agentAnsweredWhisper moved verbatim to lib/voice/whisper-bridge-status.ts
// (module-private there) with the agent_heard write (stampWhisperAgentHeard) — the route and the dead-letter replay share it.
