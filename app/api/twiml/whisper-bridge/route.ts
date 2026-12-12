import { NextRequest, NextResponse } from "next/server"
import { validateTwilioSignature } from "@/lib/voice/twilio-voice"
import { updateWhisperBridgeStatus } from "@/lib/voice/whisper-bridge-status"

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
    // on the call review page. Unlike most of that census this one does not
    // render blank: the column carries a DDL DEFAULT of `true`, so the review
    // page asserted "the agent heard the briefing" on EVERY whispered call,
    // including calls the agent never picked up. A false claim on a review
    // surface is worse than an empty one.
    //
    // This is where the fact becomes known, and it is knowable exactly. The
    // answer TwiML plays `<Say>{whisper}</Say>` on the AGENT'S leg BEFORE it
    // `<Dial>`s the contact, so the briefing is heard if and only if the agent
    // leg was ANSWERED. Twilio reports that in the terminal call status.
    //
    // AUTHORIZATION: the tenant's Twilio signature verified above is this
    // request's credential; the row is read in that tenant only.
    const heard = agentAnsweredWhisper(callStatus, callDuration)
    if (heard !== null) {
      try {
        const { createServiceClient } = await import("@/lib/supabase/service")
        const svc = createServiceClient()
        // The whisper row hangs off voice_calls, which is keyed by the provider
        // call sid — the pointer lib/voice/twilio-outbound.ts placeWhisperBridgeCall
        // stores when it places the bridge.
        const { data: call } = await svc
          .from("voice_calls")
          .select("id")
          .eq("vendor_call_id", callSid)
          .eq("brokerage_id", brokerageId)
          .maybeSingle()
        if (call?.id) {
          const { error } = await svc
            .from("call_whisper_logs")
            .update({ agent_heard: heard })
            .eq("voice_call_id", (call as { id: string }).id)
          if (error) {
            console.error("[whisper-bridge] agent_heard NOT stamped — the review page keeps the DDL default 'true':", error.message)
          }
        }
      } catch (e: any) {
        console.error("[whisper-bridge] agent_heard stamp threw:", e?.message ?? e)
      }
    }
  }

  return new NextResponse("<Response></Response>", {
    headers: { "Content-Type": "text/xml" },
  })
}

/**
 * PURE: Twilio's terminal call status for the AGENT leg → did the agent hear
 * the whispered briefing?
 *
 * The whisper is the first verb in the TwiML, so an ANSWERED leg heard it and an
 * unanswered one did not. Twilio spells its statuses with hyphens
 * ("no-answer"); the rest of this codebase spells the same ladder with
 * underscores, so both are accepted rather than one silently falling through.
 *
 * Returns null for a NON-TERMINAL status (queued / initiated / ringing). Those
 * arrive before the outcome is decided, and writing `false` on a ringing
 * callback would then be overwritten — or worse, not overwritten — by the
 * terminal one. Undecided stays unwritten.
 */
// NOT exported: a Next.js route module may only export the HTTP verbs and the
// route config keys — anything else fails the generated route type check.
function agentAnsweredWhisper(status: string, durationRaw?: string | null): boolean | null {
  const s = (status ?? "").trim().toLowerCase().replace(/-/g, "_")
  if (["busy", "no_answer", "failed", "canceled", "cancelled"].includes(s)) return false
  if (s === "in_progress" || s === "answered") return true
  if (s === "completed") {
    // A "completed" leg with zero billed seconds never carried audio — Twilio
    // reports a hang-up-during-ring this way on some carriers.
    const seconds = durationRaw != null ? Number.parseInt(durationRaw, 10) : NaN
    if (Number.isFinite(seconds) && seconds <= 0) return false
    return true
  }
  return null // queued / initiated / ringing — not decided yet
}
