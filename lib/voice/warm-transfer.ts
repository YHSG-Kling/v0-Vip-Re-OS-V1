// lib/voice/warm-transfer.ts
// ─────────────────────────────────────────────────────────────────────────────
// WARM-TRANSFER BRIDGING — the brief-then-bridge mechanic (the one Felix edge):
// instead of a blind <Dial>, the caller HOLDS in a conference while the agent's
// phone rings with a WHISPER BRIEFING — "{assistant name}, the assistant for
// {agent/brokerage}: I have {caller} on the line about {topic}. Press 1 to
// take the call." — and the agent's keypress bridges both legs. Every spoken
// word composes from the tenant's AI identity SETTINGS (assistant_name /
// agent / brokerage — user-adjustable in the AI identity editor; owner rule:
// it says "assistant for", never impersonates). No-answer or no-keypress →
// the caller gets an honest "they'll call you right back" + the agent a
// missed-bridge notification — never dead air. voice_calls.call_type flips to
// 'warm_transfer' (the CHECK anticipated this). All call-control REST rides
// the tenant's own creds; the whisper endpoints are gated by a PER-CALL token
// (signWarmTransferToken below — we set these URLs ourselves at dial time;
// nothing else may drive them).

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import type { InboundCallContext } from "./twilio-voice"

const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/** PURE: the whisper — settings-driven, says "the assistant for", short. */
export function composeWhisperBriefing(identity: { assistantName?: string | null; agentName?: string | null; brokerageName?: string | null }, callerLabel: string, topic: string | null): string {
  const name = (identity.assistantName ?? "Your assistant").slice(0, 40)
  const forWhom = identity.agentName ?? identity.brokerageName ?? "your office"
  const about = (topic ?? "").trim() ? ` about ${topic!.trim().slice(0, 90)}` : ""
  return `This is ${name}, the assistant for ${forWhom}. I have ${callerLabel} on the line${about}. Press 1 to take the call, or hang up and I'll take a message.`
}

/** PURE: caller holds in the named conference (joins muted-start; the bridge
 *  opens when the agent enters). */
export function twimlHoldInConference(say: string, conferenceName: string, voice = "Polly.Joanna-Neural"): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="${voice}">${xmlEscape(say)}</Say><Dial><Conference startConferenceOnEnter="false" endConferenceOnExit="false" beep="false">${xmlEscape(conferenceName)}</Conference></Dial></Response>`
}

/** PURE: the agent-leg whisper — gather ONE digit to accept. */
export function twimlWhisperGather(briefing: string, joinUrl: string, voice = "Polly.Joanna-Neural"): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Gather numDigits="1" timeout="8" action="${xmlEscape(joinUrl)}" method="POST"><Say voice="${voice}">${xmlEscape(briefing)}</Say></Gather><Say voice="${voice}">No problem — I'll take a message.</Say><Hangup/></Response>`
}

/** PURE: the agent joins → conference starts → both legs bridged. */
export function twimlJoinConference(conferenceName: string, voice = "Polly.Joanna-Neural"): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="${voice}">Connecting you now.</Say><Dial><Conference startConferenceOnEnter="true" endConferenceOnExit="true" beep="false">${xmlEscape(conferenceName)}</Conference></Dial></Response>`
}

// TOMBSTONE (wave 159, 159E1, review R-07): `whisperToken()` — `RELAY_SHARED_SECRET ?? CRON_SECRET` — deleted. It put ONE
// platform-wide secret (and, when the first was unset, the secret that unlocks every cron) into the query string of a URL a
// TENANT's own Twilio account fetches and logs, and the same value admitted every call of every tenant. SURVIVOR: the per-call
// token right below, minted through the ONE purpose-token signer (lib/security/secret-crypto.ts signPurposeToken /
// verifyPurposeToken — the subkey construction the signed unsubscribe link uses).

/** The purpose the warm-transfer token is minted for — a token for anything else never opens these steps. */
const WARM_TRANSFER_TOKEN_PURPOSE = "voice-warm-transfer:v1"
/** Minutes, not hours: the agent leg rings for 20s, the gather waits 8s, and a MISSED bridge's status callback follows within a
 *  minute. A joined bridge's own end-of-call callback may arrive after this and is then refused — it has nothing left to do. */
const WARM_TRANSFER_TOKEN_TTL_SECONDS = 10 * 60

/** What one warm-transfer call's token binds: the tenant, the caller's call, its conference, its ledger row, the number the agent
 *  leg rings, and the words the briefing will say. */
export interface WarmTransferClaims { b: string; caller: string; conf: string; vc: string; to: string; label: string; topic: string }

/** Mint the token for ONE warm transfer, or null when no signing key is configured (the bridge then does not start — fail closed). */
export async function signWarmTransferToken(claims: WarmTransferClaims, now?: number): Promise<string | null> {
  const { signPurposeToken } = await import("@/lib/security/secret-crypto")
  return signPurposeToken(WARM_TRANSFER_TOKEN_PURPOSE, { ...claims }, { ttlSeconds: WARM_TRANSFER_TOKEN_TTL_SECONDS, now })
}

/**
 * Open a warm-transfer token: its claims, or null when it is forged, tampered, expired, minted for another purpose, or names a
 * different number than the one Twilio says this leg called (`calledTo` — the posted `To`, when there is one).
 */
export async function verifyWarmTransferToken(token: string | null | undefined, calledTo?: string | null, now?: number): Promise<WarmTransferClaims | null> {
  const { verifyPurposeToken } = await import("@/lib/security/secret-crypto")
  const c = verifyPurposeToken(WARM_TRANSFER_TOKEN_PURPOSE, token, { now })
  if (!c || !c.b || !c.caller || !c.conf || !c.to) return null
  if (calledTo) {
    const { consentPhoneDigits } = await import("@/lib/kernel/compliance/require-contact-consent")
    if (consentPhoneDigits(calledTo) !== consentPhoneDigits(c.to)) return null
  }
  return { b: c.b, caller: c.caller, conf: c.conf, vc: c.vc ?? "", to: c.to, label: c.label ?? "", topic: c.topic ?? "" }
}

export function conferenceNameFor(callSid: string): string {
  return `warm_${callSid}`
}

/**
 * Wave 159 (159E1 follow-up 3 — integrator ruling): a transfer leg stays OUTSIDE the TCPA gate ONLY because it rings the
 * brokerage's OWN STAFF during a call the consumer started. So the number must BE staff's: it is on the CALL tenant's roster,
 * read in that brokerage. Anything else (a number typed into the assistant's settings that is on no one's line: a client's, a
 * stranger's) is refused, as is any number when the roster cannot be read (fail closed). Never throws.
 * Before this, the forward number was whatever the assistant's settings held (ai_identity_profiles.ai_call_forward_number) —
 * any number at all, and any tenant member may write that column.
 * Review R-04 (same wave): the roster counts only lines an OFFICE controls — the brokerage's own phone (written by a platform or
 * finance admin) and its teams' phones (a finance admin or the team lead). A person's own line (users.phone, agents.phone_mobile /
 * phone_office) is written by that person on their own row under the live row security, so "it is on my agent row" proves
 * nothing: a user could put a stranger's number there and have the briefing — which names the caller — spoken to that stranger.
 * Those lines come back when the platform can VERIFY a staff line for calls (the owner item recorded with the whisper bridge,
 * lib/voice/twilio-outbound.ts verifiedVoiceLineFor).
 */
export async function forwardNumberOnTenantRoster(
  svc: any, brokerageId: string | null | undefined, number: string | null | undefined,
): Promise<{ ok: true; line: "brokerage" | "team" } | { ok: false; reason: string }> {
  try {
    const { consentPhoneDigits } = await import("@/lib/kernel/compliance/require-contact-consent")
    const want = consentPhoneDigits(number)
    if (!brokerageId || !want) return { ok: false, reason: "no tenant or no dialable number" }
    const [br, tm] = await Promise.all([
      svc.from("brokerages").select("phone").eq("id", brokerageId),
      svc.from("teams").select("phone, deleted_at").eq("brokerage_id", brokerageId),
    ])
    const refused = [br, tm].find((r: { error?: { message?: string } | null }) => r?.error)
    if (refused) return { ok: false, reason: `the roster could not be read (${refused.error.message}) — nobody is dialled` }
    const is = (v: unknown) => consentPhoneDigits(typeof v === "string" ? v : null) === want
    if (((br.data ?? []) as any[]).some((r) => is(r.phone))) return { ok: true, line: "brokerage" }
    if (((tm.data ?? []) as any[]).some((r) => !r.deleted_at && is(r.phone))) return { ok: true, line: "team" }
    return { ok: false, reason: "that number is not the brokerage's or one of its teams' lines — a transfer only ever rings a line the office controls (a person's own phone needs to be verified for calling first)" }
  } catch (e) {
    return { ok: false, reason: `the roster check failed (${e instanceof Error ? e.message : String(e)}) — nobody is dialled` }
  }
}

/**
 * Ring the agent with the whisper while the caller holds. Returns false when
 * the bridge can't start (no creds/agent number/app URL) — the caller then
 * gets the classic blind transfer, an honest degradation.
 */
export async function startWarmBridge(svc: any, ctx: InboundCallContext, input: {
  callerCallSid: string
  callerLabel: string
  topic: string | null
  voiceCallId: string | null
}): Promise<boolean> {
  try {
    const base = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")
    if (!base || !ctx.forwardNumber) return false
    const { resolveTenantTwilioCreds } = await import("@/lib/voice/twilio-tenancy")
    const creds = await resolveTenantTwilioCreds(svc, ctx.brokerageId)
    if (!creds) return false

    const conf = conferenceNameFor(input.callerCallSid)
    // ONE per-call token carries everything the three steps act on (review R-07) — no shared secret, nothing else in the query.
    // No signing key → no bridge (fail closed): the caller gets the honest fallback, never a URL anyone could replay.
    const token = await signWarmTransferToken({
      b: ctx.brokerageId, caller: input.callerCallSid, conf, vc: input.voiceCallId ?? "", to: ctx.forwardNumber,
      label: input.callerLabel.slice(0, 60), topic: (input.topic ?? "").slice(0, 90),
    })
    if (!token) return false
    const q = `token=${encodeURIComponent(token)}`

    // Our number rings the agent — recognizable caller ID, tenant creds.
    // Official Twilio SDK adapter (lib/providers/twilio/client.ts) — same
    // POST /Calls.json endpoint, same price.
    const { placeCall } = await import("@/lib/providers/twilio/client")
    const { data: numRow } = await svc.from("tenant_phone_numbers").select("phone_number")
      .eq("id", ctx.numberRowId).maybeSingle()
    // NOT THROUGH THE TCPA GATE — integrator ruling (wave 159, 159E1 follow-up 3): this call rings the brokerage's OWN AGENT while
    // the consumer who STARTED the call holds. The TCPA consent and quiet-hours rules protect the person being called; the person
    // called here is staff, and quiet hours would cut a live transfer the caller asked for. That reasoning holds only for a staff
    // number, so the number is proven to be on the CALL tenant's roster first (forwardNumberOnTenantRoster, above) — never a
    // number from the caller or a request body, never a contact's. Off the roster → no bridge, nobody dialled.
    const roster = await forwardNumberOnTenantRoster(svc, ctx.brokerageId, ctx.forwardNumber)
    if (!roster.ok) return false
    const res = await placeCall(creds, {
      to: ctx.forwardNumber,
      from: (numRow as any)?.phone_number ?? ctx.forwardNumber,
      url: `${base}/api/voice/twilio/whisper?step=whisper&${q}`,
      method: "POST",
      timeout: 20,
      statusCallback: `${base}/api/voice/twilio/whisper?step=fallback&${q}`,
      statusCallbackMethod: "POST",
    })
    if (!res.ok || !res.data?.sid) return false

    if (input.voiceCallId) {
      await sentinelWrite(svc, svc.from("voice_calls").update({ call_type: "warm_transfer", outcome: "warm_bridge_ringing" })
        .eq("id", input.voiceCallId), { table: "voice_calls", flow: "warm_transfer_ringing", reason: "the bridge is already ringing; a lost outcome stamp is ledgered" })
    }
    return true
  } catch { return false }
}
