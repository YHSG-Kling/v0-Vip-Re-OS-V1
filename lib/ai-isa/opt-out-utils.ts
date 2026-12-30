// Pure, synchronous opt-out detection utilities.
// No "use server" — safe to import from both client components and route handlers.

export type OptOutChannel = "email" | "sms" | "phone" | "direct_mail" | "all"

export interface DetectOptOutResult {
  isOptOut: boolean
  channel: OptOutChannel
  confidence: "high" | "medium"
}

/**
 * THE REVOCATION WORDS — ONE vocabulary (CLAUDE.md §6; wave 148, lane 148B — C16). A reply that IS one of these (trailing
 * punctuation and "please" tolerated) revokes consent on every channel. The list is the carrier keyword set (STOP, STOPALL,
 * UNSUBSCRIBE, CANCEL, END, QUIT) plus the words the FCC's 2024 TCPA revocation order (FCC 24-24, 47 CFR §64.1200 — the rule
 * this repo's law registry cites) names as a per-se reasonable revocation: "revoke" and "opt out". app/api/sms/inbound-optout
 * used to keep its OWN regex (without revoke / opt out) — it now reads this one. So do the two other copies found by the
 * orphan census (each merged ONTO this list first, then retired with a tombstone): the communication spine's inbound STOP
 * (lib/communication-spine/ingest-message-service.ts — brought "remove") and the AI ISA's HARD_STOP (lib/kernel/ai-isa.ts —
 * brought "remove me"). Neither knew "revoke", so an FCC revocation sent through either door was not honoured.
 */
export const REVOCATION_KEYWORDS = ["stop", "stopall", "stop all", "unsubscribe", "cancel", "end", "quit", "optout", "opt out", "opt-out", "revoke", "remove", "remove me"] as const

/** PURE — is this whole message a revocation keyword? (the carrier / FCC single-word reply). */
export function isRevocationKeyword(text: string | null | undefined): boolean {
  const t = String(text ?? "").toLowerCase().replace(/[.!?,;:]+$/g, "").replace(/^please\s+|\s+please$/g, "").replace(/\s+/g, " ").trim()
  return (REVOCATION_KEYWORDS as readonly string[]).includes(t)
}

// ── SPOKEN STOPS (wave 160 LP1) ──────────────────────────────────────────────
// A call is not a text thread: "stop by", "cancel my showing" and "the end of the month" are everyday speech, so a spoken
// request is matched on phrases that name the contact itself, never on the bare-keyword or "stop.*X" patterns above.
// ONE STOP VOCABULARY (integrator ruling under CLAUDE.md §6; the owner may override): a stop blocks automated texts AND
// automated calls ("phone" here = both telephone channels); e-mail and mail only when the words name them.
const SPOKEN_EMAIL_STOPS = /\b(?:(?:stop|quit)(?: sending(?: me)?| with the)?|do ?n[o']t (?:send|e-?mail)(?: me)?|unsubscribe(?: me)?(?: from)?(?: your| the| these)?|no more)\b[^.?!]{0,20}\be-?mail(?:s|ing)?\b|\b(?:remove|take) my e-?mail\b|\btake me off (?:your |the )?e-?mail(?: list)?\b/
const SPOKEN_MAIL_STOPS = /\b(?:stop|quit) (?:sending(?: me)? )?(?:the )?(?:mail|mailers|postcards|letters|flyers)\b|\b(?:stop|quit) mailing\b/
const SPOKEN_ALL_STOPS = /\b(?:do ?n[o']t|never|stop) contact(?:ing)? me\b|\bstop all (?:communication|contact|messages)\b|\bleave me alone\b|\bunsubscribe (?:me )?from (?:all|everything)\b|\bi do not want to be contacted\b|\bdo not reach out\b/
const SPOKEN_LIST_STOPS = /\b(?:i (?:want|would like|'?d like|wish) to be (?:removed|taken off)|(?:can|could|would|will) you (?:please )?(?:remove me|take me off)|(?:take|remove) me off (?:of )?(?:your|the|this) (?:list|call list|calling list)|(?:take|remove) me from (?:your|the|this) (?:list|calls?|call list)|remove me(?=\s*(?:please)?\s*(?:[.?!]|$))|i (?:revoke|withdraw) (?:my )?consent|put me on (?:your |the )?do[- ]not[- ]call list)\b/
const SPOKEN_CALL_STOPS = /\b(?:stop (?:calling|texting|messaging|these (?:calls|texts))(?! (?:the|my|our|him|her|them)\b)|(?:do ?n[o']t|never) (?:call|text) (?:me\b|this number|here\b|us\b|again\b|back\b|anymore\b)|(?:do ?n[o']t|never) call back|quit (?:calling|texting)|no more (?:calls|texts)|i said stop|i (?:told|asked) you to stop(?: calling)?\b|lose (?:my|this) number)/
const SPOKEN_WHOLE = new Set(["stop", "unsubscribe", "opt out", "optout", "revoke", "remove me", "please stop", "stop it now please"])

/** PURE: a reply of OURS (the model's) that tells the caller they are removed or will not be contacted. Nothing may say
 *  that before the stop is saved (wave 160 LP1). */
export function claimsRemoval(reply: string | null | undefined): boolean {
  const t = String(reply ?? "").toLowerCase().replace(/[\u2018\u2019]/g, "'")
  return /\b(?:i(?:'ve| have)? (?:removed|taken) you|you(?:'ve been| have been| are|'re) (?:now )?(?:removed|off (?:our|the) (?:list|call list)|unsubscribed)|(?:we|i) (?:won't|will not) (?:be )?(?:call|calling|text|texting|contact|contacting|bother)|you won't (?:hear from us|get (?:any more|more) (?:calls|texts))|(?:make|making) sure you(?:'re| are) not (?:called|contacted))\b/.test(t)
}

export function detectOptOutIntent(text: string, opts: { spoken?: boolean } = {}): DetectOptOutResult {
  const lower = text.toLowerCase().trim().replace(/[\u2018\u2019]/g, "'")
  if (opts.spoken) {
    const is = (channel: OptOutChannel): DetectOptOutResult => ({ isOptOut: true, channel, confidence: "high" })
    const word = lower.replace(/[.!?,;:]+/g, " ").replace(/^\s*(?:please|no|yeah|ok|okay)\s+|\s+please\s*$/g, "").replace(/\s+/g, " ").trim()
    if (SPOKEN_ALL_STOPS.test(lower)) return is("all")
    if (SPOKEN_EMAIL_STOPS.test(lower) && !/\b(?:call|text)/.test(lower)) return is("email")
    if (SPOKEN_MAIL_STOPS.test(lower) && !/\b(?:call|text)/.test(lower)) return is("direct_mail")
    if (SPOKEN_CALL_STOPS.test(lower) || SPOKEN_LIST_STOPS.test(lower) || SPOKEN_WHOLE.has(word)) return is("phone")
    return { isOptOut: false, channel: "all", confidence: "high" }
  }

  // TCPA-standard single-word commands + the FCC revocation words — highest confidence (the ONE list above)
  if (isRevocationKeyword(lower)) {
    return { isOptOut: true, channel: "all", confidence: "high" }
  }

  // High-confidence global phrases
  const globalPhrases = [
    "do not contact me",
    "do not call me",
    "remove me from your list",
    "stop all messages",
    "unsubscribe from all",
    "take me off your list",
    "stop contacting me",
    "please stop",
    "leave me alone",
    "i do not want to be contacted",
    "do not reach out",
  ]
  if (globalPhrases.some((p) => lower.includes(p))) {
    return { isOptOut: true, channel: "all", confidence: "high" }
  }

  // Channel-specific patterns
  if (/stop.*email|no.*email|unsubscribe.*email|email.*stop/i.test(lower)) {
    return { isOptOut: true, channel: "email", confidence: "medium" }
  }
  if (/stop.*text|stop.*sms|no.*text|no.*sms|stop.*message/i.test(lower)) {
    return { isOptOut: true, channel: "sms", confidence: "high" }
  }
  if (/stop.*call|no.*call|do not call|don't call/i.test(lower)) {
    return { isOptOut: true, channel: "phone", confidence: "high" }
  }
  if (/stop.*mail|no.*mail|remove.*mail/i.test(lower)) {
    return { isOptOut: true, channel: "direct_mail", confidence: "medium" }
  }

  return { isOptOut: false, channel: "all", confidence: "high" }
}
