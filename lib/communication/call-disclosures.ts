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
  opts: { recipientPhone?: string | null; recorded?: boolean; /** composeCallNotice — spoken first. */ notice?: string | null } = {},
): string {
  let msg = ensureAiDisclosure(firstMessage)
  if (opts.recorded !== false && !hasRecordingDisclosure(msg)) {
    msg = `${RECORDING_DISCLOSURE}${msg}`
  }
  return opts.notice && !msg.startsWith(opts.notice) ? `${opts.notice}${msg}` : msg
}

/** The key that stops calls (wave 160 LP1): spoken in every notice, honoured by both transports. */
export const OPT_OUT_KEY = "9"
/** Spoken after any OTHER key press (wave 160 LP1): only the opt-out key acts, and no key ends the call. */
export const OTHER_KEY_LINE = `I'm still here. Tell me how I can help, or press ${OPT_OUT_KEY} to stop our calls.`

/** PURE: a callback number as it is spoken ("+13055550111" → "305-555-0111"); null when there is none to speak. */
export function spokenCallbackNumber(phone: string | null | undefined): string | null {
  const d = String(phone ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "")
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : null
}

/** PURE: the identification and opt-out every AI call opens with — the business, that the voice is AI, the number, then how
 *  to stop (wave 160 LP1; 47 CFR 64.1200(b)). The recording and AI notices follow (withAiCallDisclosures), then the greeting. */
export function composeCallNotice(brokerageName: string | null | undefined, callbackNumber: string | null | undefined): string {
  const num = spokenCallbackNumber(callbackNumber)
  return `This is ${brokerageName?.trim() || "your real estate office"}, using an AI-generated voice.${num ? ` Our number is ${num}.` : ""} To stop these calls, say "stop calling" or press ${OPT_OUT_KEY}. `
}

/** The platform's own line records no tenant opt-out, so a claim of removal is replaced by this (wave 160 LP1). */
export const PLATFORM_REMOVAL_LINE = "I've noted your request and a team member will confirm it."

/** THE ONE SWITCH of the campaign-drop hold (wave 160 LP1): read by the drop rail and by the held-campaign loop. It stays on:
 *  the owner ruled (relayed 2026-12-31) that there is no toll-free line, so no voice message that 47 CFR 64.1200(b)(3) reaches
 *  is ever left. Open-deal calls are not marketing and are not gated by it (the outbound route's nonTelemarketing branch). */
export const CAMPAIGN_DROP_HOLD_IN_FORCE: boolean = true
/** Shown where a campaign voicemail or ringless drop is held: 47 CFR 64.1200(b)(3) requires a toll-free number connecting to
 *  an automated opt-out on every marketing voice message left in a voicemail box, and by the owner's ruling there is none. */
export const CAMPAIGN_VOICEMAIL_HELD = "held: marketing voice messages stay off, because there is no toll-free opt-out line (47 CFR 64.1200(b)(3))"
export const VOICEMAIL_WORDING_HELD = "held: the voicemail wording awaits approval"

/** PURE: the caller objects to the recording (wave 160 LP1). */
export function objectsToRecording(words: string): boolean {
  const t = words.replace(/\u2019/g, "'")
  return /\b(?:(?:stop|turn off|quit) (?:the )?record(?:ing)?|(?:do ?n[o']t|do not) record|(?:i )?(?:do ?n[o']t|do not) (?:want (?:to be|this) |consent to (?:being |this |the )?)record|no recording|i object to (?:the |this |being )?record)/i.test(t)
    || /\b(?:(?:i am|i'm) not (?:comfortable|ok|okay|happy|fine) (?:with )?(?:being |this (?:call )?being |the |this )?record|(?:i would|i'd) rather not be recorded)/i.test(t)
}
/** PURE: a reply of the model's that says recording has stopped. Only honorRecordingObjection may say that. */
export function claimsRecordingStopped(reply: string | null | undefined): boolean {
  return /\b(?:i(?:'ve| have|'ll| will)? (?:stop(?:ped)?|turn(?:ed)? off|pause(?:d)?) (?:the )?record|recording (?:is|has been) (?:now )?(?:stopped|off|paused|turned off)|(?:this|the) call is (?:no longer|not) (?:being )?recorded)/i.test(String(reply ?? "").replace(/\u2019/g, "'"))
}
export const RECORDING_STOPPED_LINE = "Okay, I've stopped the recording."
export const RECORDING_STOP_FAILED_LINE = "I couldn't stop the recording just now. You're welcome to hang up, and I've flagged this for a person."
