// lib/communication/call-disclosures.ts
// ─────────────────────────────────────────────────────────────────────────────
// PURE disclosure composers for AI calls — importable from simulators and any
// runtime (no server-only guard; nothing here touches secrets or I/O).
//
// UNIFORM NATIONAL POSTURE (the defensible one):
//  · AI disclosure on EVERY AI call — the FCC's 2024 ruling puts AI-generated
//    voices under the TCPA, and state bot laws (CA B.O.T. Act, Utah AI Policy
//    Act, Colorado AI Act) require disclosing the AI. One policy, all states.
//  · Recording announcement on EVERY recorded call — 13 all-party-consent
//    states require it; always announcing removes the state-lookup failure mode.
// Both composers are idempotent — they never stack a second disclosure onto a
// message that already carries one.

export const RECORDING_DISCLOSURE =
  "This call may be recorded for quality and training purposes. "

const AI_MENTION = /\b(AI|A\.I\.|artificial intelligence|virtual assistant|digital assistant|automated assistant)\b/i

/** THE one regex that decides "does this message announce recording". Exported
 *  through hasRecordingDisclosure so the RECORDING PRODUCER
 *  (lib/voice/call-recording.ts) and this COMPOSER agree by construction — two
 *  copies of this test is exactly how a call gets recorded without an
 *  announcement. */
const RECORDING_MENTION = /recorded/i

/** PURE: is the AI already disclosed in this message? */
export function hasAiDisclosure(message: string): boolean {
  return AI_MENTION.test(message)
}

/** PURE: does this message already announce that the call may be recorded?
 *  The RECORDING-POSTURE INVARIANT (lib/voice/call-recording.ts:
 *  disclosureCoversRecording) is stated in terms of this predicate: the spoken
 *  message must announce recording whenever recording is actually armed. */
export function hasRecordingDisclosure(message: string): boolean {
  return RECORDING_MENTION.test(message)
}

/** PURE: guarantee the AI disclosure — prepend only when absent. */
export function ensureAiDisclosure(firstMessage: string): string {
  if (hasAiDisclosure(firstMessage)) return firstMessage
  return `You're speaking with an AI assistant. ${firstMessage}`
}

/** PURE: the full legal preamble for an AI call's first message — AI disclosure
 *  (always) + recording announcement (when the call is recorded, which is the
 *  default). THE one composer both inbound and outbound paths use. */
export function withAiCallDisclosures(
  firstMessage: string,
  opts: { recipientPhone?: string | null; recorded?: boolean } = {},
): string {
  let msg = ensureAiDisclosure(firstMessage)
  if (opts.recorded !== false && !hasRecordingDisclosure(msg)) {
    msg = `${RECORDING_DISCLOSURE}${msg}`
  }
  return msg
}

// ─── Marketing voice messages wait for the toll-free opt-out line (47 C.F.R. § 64.1200(b)(3)) ──────────────────────────────
//
// A prerecorded or artificial-voice (AI) TELEMARKETING message left on a voicemail must give a toll-free number that reaches an
// automated opt-out (64.1200(b)(3); a ringless drop is a call, FCC 22-85). The owner approved ONE shared platform toll-free opt-out
// line (OI-W160-7, "Approve the plan", 2026-12-30) and ruled that campaign drops stay HELD until it is live. This is THE one rule both
// voice-message doors read — the ringless-drop rail (lib/voicedrop/orchestrate-voicedrop-send.ts) and the voicemail an outbound AI
// call leaves when a machine answers (app/api/voice/twilio/outbound/route.ts). A message about the person's own active transaction,
// or a call back the person asked for, is not telemarketing and is never held here (OI-W160-8; 09 A7). Holding is protective: it
// sends nothing, so it needs no approver.

/** What a voice message is FOR. Anything that is not proven to be a transaction message or a requested call back is marketing. */
export type VoiceMessagePurpose = "marketing" | "transaction" | "conversation"

/** PURE: the hold reason for this voice message, or null when it may be left. `line` is the shared platform toll-free opt-out line
 *  (PLATFORM_TOLL_FREE_OPT_OUT_NUMBER, E.164), set by the owner ONLY once it answers 24/7 with the automated opt-out (OI-W160-7) —
 *  never a guess. A purpose that is missing or unknown is treated as marketing (fail closed: held). A line that is not a US
 *  toll-free number (+1 800/833/844/855/866/877/888) holds too.
 *
 *  @proofSeam scripts/wave159-l-guard.ts drives it on marketing, transaction, conversation and unknown purposes, with and without a
 *  line; the production callers are orchestrateVoicedropSend and the outbound answer webhook's machine branch. */
export function marketingVoiceMessageHold(purpose: string | null | undefined, line: string | null | undefined): string | null {
  if (purpose === "transaction" || purpose === "conversation") return null
  const tollFree = /^\+18(00|33|44|55|66|77|88)\d{7}$/.test(String(line ?? "").trim())
  if (tollFree) return null
  return "held: a marketing voice message waits for the shared toll-free opt-out line (47 C.F.R. § 64.1200(b)(3)); nothing was left"
}
