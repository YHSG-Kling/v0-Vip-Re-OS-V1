import { createServiceClient } from "@/lib/supabase/service"

/**
 * Whisper-bridge status writeback — the WEBHOOK half of what used to be
 * app/actions/voice-call-bridge.ts:updateWhisperBridgeStatus.
 *
 * WHAT WAS BROKEN: that export gated on getAgentContext(), and its ONLY caller
 * was the Twilio status callback (app/api/twiml/whisper-bridge/route.ts POST) —
 * a provider request that carries no user session. The gate refused EVERY real
 * invocation with { success: false, error: "Unauthorized" }, the route never
 * read the resolved refusal (the §3 trap: supabase-js and this action both
 * RESOLVE their refusals), and so voice_calls.status stayed "initiated" forever
 * on every whispered call. The action's own header even directed webhook
 * callers to "use the service client directly" — and its one caller didn't.
 *
 * AUTHORIZATION MODEL (§4, fail closed): the caller MUST have verified the
 * X-Twilio-Signature before invoking this. The signature is the webhook's
 * credential — a stronger one than a session for a caller that is not a
 * browser — and the route rejects unsigned requests before this runs (including
 * when TWILIO_AUTH_TOKEN is unset: no secret → refuse, never pass). The tenant
 * is resolved from the CALL RECORD itself: the CallSid Twilio asserts locates
 * exactly one voice_calls row via vendor_call_id, written when the bridge was
 * placed (app/actions/voice-call-bridge.ts initiateWhisperBridge). No
 * body-supplied tenant is read. This is deliberately NOT a "use server" module:
 * an export here is not a public HTTP endpoint, so dropping the session gate
 * does not open a door — the same pattern the agent_heard stamp one block over
 * in the route already rides.
 */

// voice_calls.status + outcome are enum-constrained; map provider values to the
// allowed sets. (Carried over from the deleted action verbatim.)
const VALID_STATUS = [
  "initiated", "ringing", "in_progress", "completed",
  "failed", "no_answer", "voicemail", "blocked",
]
const VALID_OUTCOME = [
  "appointment_set", "callback_requested", "not_interested", "voicemail_left",
  "no_answer", "transferred", "completed", "authority_blocked",
]

/**
 * PURE: Twilio's status spelling → the voice_calls status vocabulary, or null
 * when this callback carries nothing the ledger can honestly record.
 *
 * Twilio spells its ladder with hyphens ("no-answer", "in-progress"); the
 * ledger spells the same ladder with underscores (§6 — one vocabulary per
 * function, normalized at the boundary the same way agentAnsweredWhisper does
 * in the route). The deleted action compared the RAW spelling against the
 * underscore set, so every hyphenated terminal status — busy, no-answer,
 * canceled — would have fallen through to its "in_progress" fallback and been
 * recorded as a LIVE call, had the dead gate ever let a write through.
 *
 * Module-private: the callback below is this mapper's only caller, and an
 * export with no importer is an orphan the function-level ledger rightly flags.
 */
/** voice_calls statuses that end a call — never overwritten by a non-final one (an out-of-order or replayed callback). */
const FINAL_CALL_STATUSES: ReadonlySet<string> = new Set(["completed", "failed", "no_answer", "voicemail", "blocked"])

function mapTwilioCallStatus(raw: string): string | null {
  const s = (raw ?? "").trim().toLowerCase().replace(/-/g, "_")
  if (VALID_STATUS.includes(s)) return s
  if (s === "queued") return "initiated"
  if (s === "answered") return "in_progress"
  if (s === "busy") return "no_answer" // the agent's leg was never answered
  if (s === "canceled" || s === "cancelled") return "failed"
  return null // unknown spelling — leave the stored status alone rather than fabricate one
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// WAVE 159 (159E1, bridge-call P0 + review R-04) — THE ANSWER LEG IS NOT A SECOND WAY IN.
// Before: the agent leg's TwiML URL carried `?contactPhone=<any number>&whisper=<any words>` and the route <Dial>ed whatever the
// query said, judged by nobody — the door that placed the leg never judged the consumer either. Now the URL carries ONE token,
// minted by lib/voice/twilio-outbound.ts placeWhisperBridgeCall AFTER the consumer passed the gate stack, through the ONE
// purpose-token signer (lib/security/secret-crypto.ts signPurposeToken): it binds the tenant, the voice_calls row, the contact,
// the user and the agent line it rang, it is single-purpose and expires in minutes. The consumer's number is never in a URL: it
// is read here from the contact row, in the token's tenant, and the consumer is judged AGAIN by the same gate stack at answer
// time (a STOP or a do-not-call recorded while the agent's phone rang still stops the bridge). The route also requires the
// tenant's own Twilio signature (app/api/twiml/whisper-bridge/route.ts).
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** The systemSource every whisper-bridge gate decision, log row and ledger row carries. */
export const WHISPER_BRIDGE_SYSTEM_SOURCE = "agent_whisper_bridge"
const WHISPER_BRIDGE_TOKEN_PURPOSE = "voice-whisper-bridge-answer:v1"
/** The agent leg rings for 25s; Twilio fetches the answer TwiML the moment it is picked up. Five minutes is generous. */
const WHISPER_BRIDGE_TOKEN_TTL_SECONDS = 5 * 60

/** What one bridge's answer token binds: tenant, voice_calls row, contact, the user who asked, the agent line rung (10 digits). */
export interface WhisperBridgeClaims { b: string; vc: string; c: string; u: string; a: string }

/** Mint the answer token, or null when no signing key is configured (the door then places nothing — fail closed). */
export async function signWhisperBridgeToken(claims: WhisperBridgeClaims, now?: number): Promise<string | null> {
  const { signPurposeToken } = await import("@/lib/security/secret-crypto")
  return signPurposeToken(WHISPER_BRIDGE_TOKEN_PURPOSE, { ...claims }, { ttlSeconds: WHISPER_BRIDGE_TOKEN_TTL_SECONDS, now })
}

/** Open an answer token: its claims, or null when forged, tampered, expired, or minted for another purpose. */
export async function verifyWhisperBridgeToken(token: string | null | undefined, now?: number): Promise<WhisperBridgeClaims | null> {
  const { verifyPurposeToken } = await import("@/lib/security/secret-crypto")
  const c = verifyPurposeToken(WHISPER_BRIDGE_TOKEN_PURPOSE, token, { now })
  if (!c || !c.b || !c.vc || !c.c || !c.u || !c.a) return null
  return { b: c.b, vc: c.vc, c: c.c, u: c.u, a: c.a }
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;")
const twimlRefusal = (words: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="alice">${xml(words)}</Say><Hangup/></Response>`

/**
 * The answered agent leg asks what to do. Called ONLY by the route after it verified the token and the tenant's Twilio
 * signature. Everything is read in the token's tenant: the call row (it must be this contact's agent call, and — once the dial
 * recorded it — carry this CallSid), the leg must be the agent line the token names, the contact's number comes from the contact
 * row, and the consumer is re-judged by the ONE gate stack (live human call) before a <Dial> is ever answered. A refusal speaks to
 * the AGENT in words and hangs up — the consumer is never rung. Never throws.
 */
export async function answerWhisperBridge(
  claims: WhisperBridgeClaims,
  leg: { callSid: string | null; calledTo: string | null },
): Promise<{ twiml: string; bridged: boolean; refusal: string | null }> {
  const refuse = (words: string) => ({ twiml: twimlRefusal(words), bridged: false, refusal: words })
  try {
    const svc = createServiceClient()
    const { consentPhoneDigits } = await import("@/lib/kernel/compliance/require-contact-consent")
    if (leg.calledTo && consentPhoneDigits(leg.calledTo) !== claims.a) return refuse("This call was not placed to this phone. Nobody will be connected.")
    const { data: call, error: callErr } = await svc.from("voice_calls")
      .select("id, brokerage_id, contact_id, call_type, vendor_call_id, phone_from, status")
      .eq("id", claims.vc).eq("brokerage_id", claims.b).maybeSingle()
    if (callErr) return refuse("The call record could not be read, so nobody will be connected.")
    const row = call as { id: string; contact_id: string | null; call_type: string | null; vendor_call_id: string | null; phone_from: string | null; status: string | null } | null
    if (!row || row.contact_id !== claims.c || row.call_type !== "agent_call") return refuse("This call is not on record, so nobody will be connected.")
    if (row.vendor_call_id && leg.callSid && row.vendor_call_id !== leg.callSid) return refuse("This call is not on record, so nobody will be connected.")
    if (row.status && row.status !== "initiated" && row.status !== "ringing") return refuse("This call has already been handled. Nobody will be connected.")
    const { data: contact, error: contactErr } = await svc.from("contacts").select("id, phone, deleted_at")
      .eq("id", claims.c).eq("brokerage_id", claims.b).maybeSingle()
    if (contactErr) return refuse("The contact could not be read, so nobody will be connected.")
    const phone = (contact as { phone?: string | null; deleted_at?: string | null } | null)
    if (!phone?.phone || phone.deleted_at) return refuse("The contact has no phone number on record. Nobody will be connected.")

    // THE RE-JUDGE — the same stack the door ran, at the moment the consumer would be rung.
    const { runOutboundCallGates } = await import("@/lib/voice/outbound-call-gates")
    const refusal = await runOutboundCallGates({
      brokerageId: claims.b, toNumber: phone.phone, contactId: claims.c, leadId: null,
      initiatedBy: claims.u, transactional: false, systemSource: WHISPER_BRIDGE_SYSTEM_SOURCE, liveHumanCall: true, excludeVoiceCallId: row.id,
    })
    if (refusal) {
      const { error: stampErr } = await svc.from("voice_calls").update({ status: "blocked", compliance_passed: false, compliance_flags: [refusal.blockReason ?? "gate"] })
        .eq("id", row.id).eq("brokerage_id", claims.b)
      if (stampErr) console.error("[whisper-bridge] the bridge-time refusal was not stamped on voice_calls:", stampErr.message)
      return refuse(`The contact will not be connected: ${refusal.error}`)
    }

    const { data: whisperRow } = await svc.from("call_whisper_logs").select("whisper_text").eq("voice_call_id", row.id).maybeSingle()
    const whisper = String((whisperRow as { whisper_text?: string | null } | null)?.whisper_text ?? "Connecting you to your contact now.").slice(0, 400)
    if (leg.callSid && !row.vendor_call_id) {
      const { error: sidErr } = await svc.from("voice_calls").update({ vendor_call_id: leg.callSid }).eq("id", row.id).eq("brokerage_id", claims.b)
      if (sidErr) console.error("[whisper-bridge] the call sid was not stamped at answer time:", sidErr.message)
    }
    const callerId = row.phone_from ? ` callerId="${xml(row.phone_from)}"` : ""
    return {
      twiml: `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="alice">${xml(whisper)}</Say><Dial${callerId}>${xml(phone.phone)}</Dial></Response>`,
      bridged: true,
      refusal: null,
    }
  } catch (e) {
    console.error("[whisper-bridge] answer threw:", e instanceof Error ? e.message : String(e))
    return refuse("Something went wrong, so nobody will be connected.")
  }
}

/**
 * Update the whisper-bridge voice_calls row from a VERIFIED Twilio status
 * callback. See the module header for the authorization model.
 * Wave 159 (159E1): `brokerageId` pins the row to the tenant whose Twilio account signed the callback — a sid from one tenant's
 * account can never move another tenant's row.
 */
export async function updateWhisperBridgeStatus(params: {
  callSid: string
  status: string
  duration?: number
  outcome?: string
  brokerageId: string
}): Promise<{ success: boolean; error?: string }> {
  // The tenant is REQUIRED and the predicate is unconditional (the integrator, after 159E1): the only caller verified this
  // tenant's Twilio signature first, so it always has one. A blank id is refused here — it never decays into "any tenant's row
  // with this sid" (conditional-tenant-predicate).
  const brokerageId = typeof params.brokerageId === "string" ? params.brokerageId.trim() : ""
  if (!brokerageId) return { success: false, error: "no tenant on the status callback — nothing was written" }
  const svc = createServiceClient()
  try {
    const { data: callRow, error: findError } = await svc
      .from("voice_calls")
      .select("id, status")
      .eq("vendor_call_id", params.callSid)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (findError) {
      return { success: false, error: findError.message }
    }
    if (!callRow) {
      // A signed callback for a sid this ledger never recorded — reported, not
      // swallowed, so the route can log it.
      return { success: false, error: `no voice_calls row carries vendor_call_id ${params.callSid}` }
    }

    const voiceUpdate: Record<string, unknown> = {}
    const status = mapTwilioCallStatus(params.status)
    // WAVE 159 round Z (lane ZB, RA13): a callback can arrive OUT OF ORDER (or be replayed from the dead letter later) — a final
    // status is never moved back to ringing / in progress by an older one.
    const current = (callRow as { status?: string | null }).status ?? null
    if (status && !(current && FINAL_CALL_STATUSES.has(current) && !FINAL_CALL_STATUSES.has(status))) voiceUpdate.status = status
    // CallDuration only arrives on the terminal callback. The deleted action
    // wrote `params.duration ?? null`, which would have NULLED a recorded
    // duration on any callback that arrived after the terminal one — only
    // write the column when this callback actually carries a reading.
    if (params.duration != null && Number.isFinite(params.duration)) {
      voiceUpdate.duration_seconds = params.duration
    }
    if (params.outcome) {
      const outcome = params.outcome.trim().toLowerCase().replace(/-/g, "_")
      if (VALID_OUTCOME.includes(outcome)) voiceUpdate.outcome = outcome
    }
    if (Object.keys(voiceUpdate).length === 0) {
      return { success: true } // nothing this callback can honestly write
    }

    // §3: an UPDATE that matches nothing also resolves with a null error, so
    // .select() the write and COUNT what came back. Zero rows here means the
    // row this function just located is gone — a failure, and somebody is told.
    const { data: updated, error } = await svc
      .from("voice_calls")
      .update(voiceUpdate)
      .eq("id", callRow.id)
      .select("id")
    if (error) {
      return { success: false, error: error.message }
    }
    if (!updated || updated.length === 0) {
      return { success: false, error: `voice_calls ${callRow.id} vanished between lookup and update` }
    }

    return { success: true }
  } catch (error: any) {
    return { success: false, error: error?.message ?? String(error) }
  }
}

/**
 * PURE: Twilio's terminal call status for the AGENT leg → did the agent hear the whispered briefing?
 *
 * The whisper is the first verb in the TwiML, so an ANSWERED leg heard it and an unanswered one did not. Twilio spells its
 * statuses with hyphens ("no-answer"); the rest of this codebase spells the same ladder with underscores, so both are accepted
 * rather than one silently falling through. Returns null for a NON-TERMINAL status (queued / initiated / ringing): those arrive
 * before the outcome is decided, and writing `false` on a ringing callback would then be overwritten — or worse, not
 * overwritten — by the terminal one. Undecided stays unwritten.
 * Wave 159 round Z (lane ZB): moved here verbatim from app/api/twiml/whisper-bridge/route.ts so the route and the dead-letter
 * replay (lib/kernel/ingress-reconciliation.ts) share ONE answer. Module-private: stampWhisperAgentHeard is its one caller.
 */
function agentAnsweredWhisper(status: string, durationRaw?: string | null): boolean | null {
  const s = (status ?? "").trim().toLowerCase().replace(/-/g, "_")
  if (["busy", "no_answer", "failed", "canceled", "cancelled"].includes(s)) return false
  if (s === "in_progress" || s === "answered") return true
  if (s === "completed") {
    // A "completed" leg with zero billed seconds never carried audio — Twilio reports a hang-up-during-ring this way on some carriers.
    const seconds = durationRaw != null ? Number.parseInt(durationRaw, 10) : NaN
    if (Number.isFinite(seconds) && seconds <= 0) return false
    return true
  }
  return null // queued / initiated / ringing — not decided yet
}

/**
 * Stamp call_whisper_logs.agent_heard from a VERIFIED status callback (moved from the route, wave 159 round Z, lane ZB, so the
 * dead-letter replay runs the same write). The row is found through voice_calls in THIS tenant only. ok:false when the write
 * could not land (a refusal, or no call row yet — the sid is stamped at answer time, so a fast callback can precede it): the
 * caller parks the callback and the reconciler replays it.
 */
export async function stampWhisperAgentHeard(params: { callSid: string; brokerageId: string; callStatus: string; callDuration?: string | null }): Promise<{ ok: boolean; written: boolean; error?: string }> {
  const heard = agentAnsweredWhisper(params.callStatus, params.callDuration ?? null)
  if (heard === null) return { ok: true, written: false }
  const brokerageId = typeof params.brokerageId === "string" ? params.brokerageId.trim() : ""
  if (!brokerageId) return { ok: false, written: false, error: "no tenant on the status callback — nothing was written" }
  try {
    const svc = createServiceClient()
    // The whisper row hangs off voice_calls, which is keyed by the provider call sid — the pointer
    // lib/voice/twilio-outbound.ts placeWhisperBridgeCall stores when it places the bridge.
    const { data: call, error: callErr } = await svc.from("voice_calls").select("id")
      .eq("vendor_call_id", params.callSid).eq("brokerage_id", brokerageId).maybeSingle()
    if (callErr) return { ok: false, written: false, error: callErr.message }
    if (!call) return { ok: false, written: false, error: `no voice_calls row carries vendor_call_id ${params.callSid} yet` }
    // WAVE 159 round Z (ZRB A9): the update reads its rows back (CLAUDE.md §3 — an update that matches NOTHING resolves exactly
    // like one that worked). The whisper row is inserted BEFORE the bridge is placed (lib/voice/twilio-outbound.ts), so zero rows
    // here is a real miss, not "nothing to do": ok:false, and the caller parks the callback for the replay.
    const { data: stamped, error } = await svc.from("call_whisper_logs").update({ agent_heard: heard }).eq("voice_call_id", (call as { id: string }).id).select("id")
    if (error) return { ok: false, written: false, error: error.message }
    const rows = Array.isArray(stamped) ? stamped.length : 0
    if (rows === 0) return { ok: false, written: false, error: `no call_whisper_logs row hangs off voice call ${(call as { id: string }).id} — nothing was written` }
    return { ok: true, written: rows > 0 }
  } catch (e) {
    return { ok: false, written: false, error: e instanceof Error ? e.message : String(e) }
  }
}
