// Pure, synchronous opt-out detection utilities.
// No "use server" — safe to import from both client components and route handlers.

/** "telephone" = automated calls AND texts: what a request to stop either one means (OI-W160-10). */
export type OptOutChannel = "email" | "sms" | "phone" | "telephone" | "direct_mail" | "all"

export interface DetectOptOutResult {
  isOptOut: boolean
  channel: OptOutChannel
  confidence: "high" | "medium"
  /** The request is unclear: calls and texts stop (the safe direction) and a person confirms what was meant. */
  ambiguous?: boolean
  /** Not a stop: WHEN or HOW the person wants to be reached, to record as their preference. */
  preference?: StopPreference
}

export interface StopPreference {
  key: "preferred_contact_time" | "channel_preference" | "contact_frequency"
  value: string
  quote: string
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

// ── ONE STOP DETECTOR (wave 160 LP1, OI-W160-10) ─────────────────────────────
// Texts, speech, the platform line and the model backstop all read this one function (CLAUDE.md §6). A stop names the
// contact itself; "stop by", "cancel my showing" and "the end of the month" are everyday speech. Three classes never stop:
// a request about a third party, a channel swap, and a time (or place) limit, which is returned as a preference.
// A stop of calls or texts is "telephone" (both). E-mail and mail are untouched unless the words name them.
// THE ONE CHANNEL VOCABULARY: what names e-mail or mail, and what names everything. The detector, stopRequestChannels and the
// writer (lib/ai-isa/opt-out-writer.ts, namesEverything) read these; there is no second list.
// TOMBSTONE (§1.1, wave 160 LP1): the clause-by-clause channel check in stopRequestChannels, and lane LV-COMMS's regex list
// under the same name (w160-lvc lib/ai-isa/opt-out-utils.ts:175), merged here; SURVIVOR namedChannels below.
const EMAIL_NOUN = "\\be-?mail(?:s|ing)?\\b"
const MAIL_NOUN = "(?<![-a-z])(?:mail(?:s|ing)?|mailers?|postcards?|letters?|flyers)\\b"
const SEND_VERB = "(?:(?:stop|quit)(?: sending(?: me| us)?| with the)?|do not send(?: me| us)?|no more|unsubscribe(?: me| us)?(?: from)?|opt (?:me |us )?out of|(?:take|remove) (?:me|us) (?:off of|off|from))"
/** "stop calling, texting and emailing me": a channel listed after calls or texts. */
const LISTED = "(?:stop|quit|no more|no|do not|never) (?:(?:call|text|messag|phon)(?:e|es|s|ing)?(?: me| us)?(?:,? (?:and |or |nor )|, )?)+(?<=(?:and|or|nor) )(?:no )?"
const channelStops = (noun: string, extra: string) => new RegExp(`\\b(?:${SEND_VERB}(?: the| your| these| any)?(?:(?!\\b(?:text|call|messag|phon|just|instead))[^.?!,]){0,20}${noun}|${LISTED}${noun}(?! (?:is|are)\\b)(?!(?<=mail) (?:me|us|it|them)\\b)|${extra})|${noun} (?:need to|have to|has to|must|should) stop\\b`)
const EMAIL_STOPS = channelStops(EMAIL_NOUN, "(?:stop|quit|do not|never) e-?mail(?:ing)?\\b(?! (?:is|are)\\b)|(?:remove|take) my e-?mail\\b|(?:stop|do not|never) (?:contact|messag|reach)\\w*(?: out)?(?: to)?(?: me| us)? (?:by|via|through) e-?mail")
const MAIL_STOPS = channelStops(MAIL_NOUN, "(?:stop|quit) mailing\\b|do not (?:mail (?:me|us)\\b)|(?:stop|do not|never) (?:contact|messag|reach)\\w*(?: out)?(?: to)?(?: me| us)? (?:by|via|through) (?:post|mail)")
/** Words that name EVERY channel. The first set stops on its own; the second also needs the detector to read who it is about. */
const UNMISTAKABLE = /\bdnc\b|\bunsubscribe (?:me |us )?(?:from )?(?:everything\b|all\b(?! (?:the |your |these )?(?:e-?mail|mail|text|call)))/
const ALSO_EVERYTHING = /\bfrom everything\b|\bstop all\b(?! (?:the |these |your )?(?:calls|texts|e-?mail|mail))|\bdo not contact\b(?!(?: me| us)? (?:by|via|through|before|after|at|until)\b)/

export function namesEverything(words: string | null | undefined): boolean {
  const t = String(words ?? "").toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\bdon'?t\b/g, "do not")
  return UNMISTAKABLE.test(t) || ALSO_EVERYTHING.test(t)
}
/** PURE: the written channels (e-mail, mail) a stop request NAMES. Read sentence by sentence, so "letters are fine but stop
 *  texting" names none. */
export function namedChannels(words: string): Array<"email" | "direct_mail"> {
  const t = words.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\bdon'?t\b/g, "do not")
  const parts = t.split(/[.;!?]|\b(?:but|however|though|although)\b/)
  return [...(parts.some((s) => EMAIL_STOPS.test(s)) ? ["email" as const] : []), ...(parts.some((s) => MAIL_STOPS.test(s)) ? ["direct_mail" as const] : [])]
}
/** A message that IS one of these is a stop (the FCC "any reasonable means" words are on REVOCATION_KEYWORDS above). */
const WHOLE_STOPS = new Set(["stop it", "stop it now", "please stop it", "stop now", "no more calls", "no more", "do not contact me", "do not call", "do not call me", "unsubscribe me", "opt me out", "take me off", "remove us"])

/** Stops no qualifier softens: a list, a number, a consent. */
const FIRM_STOPS: readonly RegExp[] = [
  /\bopt (?:me|us) out\b|\b(?:i (?:want|wish|would like|need) to |let me )opt(?:ing)? out\b(?! of (?:the|this|that) (?!calls|texts|messages|list))/,
  /\bi (?:am )?(?:revok(?:e|ing)|withdraw(?:ing)?) (?:my |our )?(?:consent|permission)\b/,
  /\b(?:put|add) (?:me|us|my number) (?:on|to) (?:your |the |a )?(?:no[- ]call|do[- ]not[- ](?:call|contact))(?: list| registry)?\b/,
  /\b(?:i am|we are|my number is) on (?:the |a )?(?:national )?(?:do[- ]not[- ]call|no[- ]call) (?:list|registry)\b/,
  /\b(?:take|remove|delete|get) my (?:phone |cell )?number (?:off|from|out of)\b/,
  /\b(?:delete|erase|forget) (?:my|this) (?:phone |cell )?number\b|(?<!\bi (?:will|might|may|am going to|could) )\blose (?:my|this) number\b/,
  /\bunsubscribe (?:me|us)\b(?! from (?:the )?(?:group|thread))/,
  /\b(?:stop|quit) (?:bothering|harassing|pestering) (?:me|us)\b/,
  /\b(?:stop|quit) (?:the |these |those |your |all (?:the |these )?)(?:phone )?(?:calls|texts|messages)\b|\b(?:calls|texts) (?:need|have|has|got) to stop\b|\b(?:calls|texts) must stop\b/,
]
/** Verb stops: what FOLLOWS decides whether it is a stop, a preference or about somebody else. */
const VERB_STOPS: ReadonlyArray<{ re: RegExp; channel: "all" | "telephone"; soft?: boolean }> = [
  { re: /\b(?:do not|never|stop|quit) contact(?:ing)?(?: (?:me|us)\b)?/, channel: "all" },
  { re: /\bi do not (?:want|wish) to be contacted\b/, channel: "all" },
  { re: /\bdo not reach out(?: to (?:me|us)\b)?/, channel: "all" },
  { re: /\bstop all (?:communications?|contact|messages)\b|\bunsubscribe from (?:all|everything)\b|\bleave (?:me|us) alone\b/, channel: "all" },
  { re: /\b(?:stop|quit) (?:calling|texting|messaging|phoning|ringing)(?: and (?:calling|texting))?(?: (?:me|us|this number|my (?:number|phone|cell)|here)\b)?(?: and (?:calling|texting)(?: (?:me|us)\b)?)?/, channel: "telephone" },
  { re: /\b(?:do not|never) (?:call|text|phone|message|ring)(?: (?:or|and) (?:call|text))?(?: back\b)?(?: (?:me|us|this number|my (?:number|phone|cell)|here)\b)?(?: (?:or|and) (?:call|text)(?: (?:me|us)\b)?)?/, channel: "telephone", soft: true },
  { re: /\bno more (?:phone )?(?:calls?|texts?|messages?)(?: from (?:you|your (?:company|office)))?\b/, channel: "telephone" },
  { re: /\bi do not want (?:to (?:get|receive|be getting) )?(?:any ?more |any |more )?(?:of (?:your|these) )?(?:phone )?(?:calls|texts|messages)\b/, channel: "telephone" },
  { re: /\bi do not want (?:to be (?:called|texted|phoned)|(?:you|anyone|anybody) (?:to )?(?:call|text)(?:ing)?(?: (?:me|us)\b)?)/, channel: "telephone" },
  { re: /\b(?:take|remove) (?:me|us) (?:off of|off|from) (?:your |the |this )?(?:call |calling |contact |phone |marketing )?(?:list|calls?|database|system)\b/, channel: "telephone" },
  { re: /\b(?:take|remove) (?:me|us)(?=(?: please)?$)/, channel: "telephone" },
  { re: /\bi (?:want|would like|wish) (?:to be )?(?:removed|taken off)(?:(?: from| off of| off)? (?:your |the |this )?(?:call |calling |contact |phone )?(?:list|calls|database|system)\b|(?=(?: please)?$))/, channel: "telephone" },
  { re: /\bi want off (?:of )?(?:your |the |this )?(?:call |calling |contact |phone )?list\b/, channel: "telephone" },
  { re: /\bplease stop(?=(?: now| it)?$)|\bi (?:said|told you|asked you)(?: to)? stop(?=(?: calling| texting)?(?: me| us)?$)/, channel: "telephone" },
]
/** A stop-like request nothing above could read for certain. */
const UNCLEAR_STOPS = /\btake (?:me|us) off\b(?!.*\b(?:loan|title|deed|text|thread|lease|mortgage|for)\b)|\bdo not bother (?:me|us)\b|\benough (?:with|of) (?:the |these |your )?(?:calls|texts|messages)\b|\b(?:these|your|the) (?:calls|texts) (?:are|is) (?:too much|annoying|harassment)\b|\bwhy (?:do you keep|are you still|do you people keep) (?:calling|texting)\b|\b(?:you are|you're|this is) harass(?:ing|ment)\b|\bi am done with (?:these |the |your )(?:calls|texts)\b/

const TIME_LIMIT = /^(?:before|after(?! (?:this|that|today|now)\b)|until|till|past|at night|late at night|in the (?:morning|evening|afternoon)s?|on (?:the )?(?:weekends?|(?:mon|tues|wednes|thurs|fri|satur|sun)days?)|during|while|so (?:early|late)|today|tonight|this (?:morning|week))\b/
const PLACE_LIMIT = /^(?:at|on) (?:my |the )?(?:work|office|home|cell|land ?line|other)\b/
const OTHER_OBJECT = /^(?:(?:to|by|with|from) )?(?:the|him|her|them|it|that|my|our|a|an|his|their|for (?!good\b|ever\b|now\b))\b|^for (?!good\b|ever\b|now\b)/

type SentenceRead = { stop: "all" | "telephone"; ambiguous?: boolean } | { preference: StopPreference } | null

/** PURE: one sentence through the verb stops and their qualifiers. */
function readSentence(sentence: string): SentenceRead {
  // A sentence that names e-mail or mail and nothing of the telephone is about that channel only.
  if (namedChannels(sentence).length && !/\b(?:call|calls|calling|text|texts|texting|phone|number)\b/.test(sentence)) return null
  if (FIRM_STOPS.some((re) => re.test(sentence))) return { stop: "telephone" }
  let preference: StopPreference | null = null
  for (const rule of VERB_STOPS) {
    const m = rule.re.exec(sentence)
    if (!m) continue
    const tail = sentence.slice(m.index + m[0].length).replace(/^[\s,]+/, "").replace(/^(?:please|sir|ma'am)\b[\s,]*/, "").replace(/ yet$/, "")
    const quote = sentence.slice(0, 160)
    if (/^(?:again|anymore|any more|ever|at all|period)\b/.test(tail)) return { stop: rule.channel }
    if (/^so (?:much|often)\b/.test(tail)) { preference = { key: "contact_frequency", value: "fewer", quote }; continue }
    if (TIME_LIMIT.test(tail)) { preference = { key: "preferred_contact_time", value: `not ${tail.replace(/ please$/, "")}`.slice(0, 80), quote }; continue }
    if (PLACE_LIMIT.test(tail)) { preference = { key: "preferred_contact_time", value: `not ${tail}`.slice(0, 80), quote }; continue }
    if (OTHER_OBJECT.test(tail) && !/\b(?:again|anymore|any more)$/.test(tail)) continue
    // A channel swap is only ever the "do not X, do Y" form; "stop calling me" is a stop whatever follows it.
    const swap = rule.soft ? /\b(?:just )?(call|text|e-?mail)(?: me| us| it| my)?\b/.exec(tail) : null
    // "do not call me, email me" leaves no telephone channel and may mean a revocation: stopped, and a person confirms.
    if (swap && swap[1].startsWith("e")) return { stop: rule.channel, ambiguous: true }
    if (swap) { preference = { key: "channel_preference", value: swap[1] === "call" ? "phone" : "sms", quote }; continue }
    return { stop: rule.channel }
  }
  return preference ? { preference } : null
}

/** PURE: a reply of OURS (the model's) that tells the person they are removed, recorded or will not be contacted. Nothing may
 *  say that before the stop is saved, and the model never says it at all (wave 160 LP1). */
export function claimsRemoval(reply: string | null | undefined): boolean {
  const t = String(reply ?? "").toLowerCase().replace(/[\u2018\u2019]/g, "'")
  return REMOVAL_CLAIMS.some((re) => re.test(t))
}
const REMOVAL_CLAIMS: readonly RegExp[] = [
  /\b(?:i|we)(?:'ve|'ll| have| will| am going to| are going to)? (?:now )?(?:remove[d]?|take[n]?|taken|took|unsubscribe[d]?|opt(?:ed)?) you\b(?! (?:through|to the))/,
  /\b(?:i|we)(?:'ve|'ll| have| will)? (?:removed|taken off|deleted|unsubscribed) your (?:e-?mail|address|number)\b/,
  /\byou(?:'ve| have|'ll| will| are|'re)(?: now)?(?: been| be)? (?:removed|unsubscribed|opted[- ]out|taken off)\b/,
  /\byou(?:'re| are) (?:now )?off (?:our|the) (?:list|call list)\b/,
  /\badded (?:you|your number) to (?:our |the )?(?:internal )?(?:do[- ]not[- ](?:call|contact)|no[- ]call)\b/,
  /\b(?:i|we)(?:'ll| will) stop (?:calling|texting|contacting|messaging|reaching out)\b/,
  /\b(?:i|we) (?:won't|will not) (?:be )?(?:call(?:ing)?|text(?:ing)?|contact(?:ing)?|bother(?:ing)?|reach(?:ing)? out)(?: you)?(?: again| anymore| any more)?(?=\s*(?:[.!,]|$))/,
  /\byou (?:will not|won't) (?:be )?(?:called|contacted|texted|hear from (?:us|me)|get (?:any more|more) (?:calls|texts))\b/,
  /\bno more (?:calls|texts) from (?:us|me)\b/,
  /\b(?:your|the) request (?:is|has been|was) (?:now )?(?:recorded|noted|logged|processed)\b/,
  /\bi(?:'ve| have) (?:recorded|noted|logged)(?: that| this| your request)(?=\s*(?:[.!,]|$)| you (?:do not|don't) want)/,
  /^(?:(?:ok(?:ay)?|sure|understood|got it|absolutely|alright)[,.!]? )?consider it done[.!]?$/,
  /\b(?:make|making) sure you(?:'re| are) not (?:called|contacted)\b/,
]

export function detectOptOutIntent(text: string, opts: { spoken?: boolean } = {}): DetectOptOutResult {
  const lower = String(text ?? "").toLowerCase().replace(/[\u2018\u2019]/g, "'")
    .replace(/\bdon'?t\b/g, "do not").replace(/\bi'?ll\b(?=\s+(?:lose|be)\b)/g, "i will").replace(/\bi'?d like\b/g, "i would like").replace(/\bi'm\b/g, "i am")
    .replace(/\s+/g, " ").trim()
  const stop = (channel: OptOutChannel, extra: Partial<DetectOptOutResult> = {}): DetectOptOutResult => ({ isOptOut: true, channel, confidence: "high", ...extra })
  const none: DetectOptOutResult = { isOptOut: false, channel: "all", confidence: "high" }

  // A whole message that is a keyword. A texted one revokes every channel (the carrier / FCC reply); a spoken one is about
  // the calls and texts.
  const word = lower.replace(/[.!?,;:]+/g, " ").replace(/\s+/g, " ").trim().replace(/^(?:(?:no|yeah|ok|okay|please),? )+|(?: please| thanks| thank you)+$/g, "")
  if (isRevocationKeyword(lower) || (opts.spoken && isRevocationKeyword(word))) return stop(opts.spoken ? "telephone" : "all")
  if (WHOLE_STOPS.has(word)) return stop(word === "do not contact me" ? "all" : "telephone")
  if (UNMISTAKABLE.test(lower)) return stop("all")

  let telephone = false
  let unclear = false
  let preference: StopPreference | undefined
  const sentences = lower.split(/[.?!;]+/).map((s) => s.trim()).filter(Boolean)
  for (const sentence of sentences) {
    const read = readSentence(sentence)
    if (!read) continue
    if ("preference" in read) { preference ??= read.preference; continue }
    // A texted request to leave the list revokes every channel (kept: the text door's standing ruling).
    if (read.stop === "all" || (!opts.spoken && /\b(?:take|remove) (?:me|us) (?:off|from) (?:your |the )?list\b/.test(sentence))) return stop("all")
    telephone = true
    if (read.ambiguous) unclear = true
  }
  if (telephone) return stop("telephone", { ...(preference ? { preference } : {}), ...(unclear ? { ambiguous: true } : {}) })
  const [written] = namedChannels(lower)
  if (written) return stop(written)
  if (preference) return { ...none, preference }
  if (UNCLEAR_STOPS.test(lower)) return stop("telephone", { ambiguous: true })
  return none
}

/**
 * THE ONE STOP RULE (OI-W160-10; also read by lane LV-COMMS's doors). PURE. The channels a TEXTED or SPOKEN stop writes:
 * texts AND calls; e-mail and mail only when the words name them, or name everything ("do not contact me"). Read as speech, so
 * a bare keyword is about the telephone. The e-mail and social doors keep the detector's own channel.
 */
export function stopRequestChannels(words: string | null | undefined): Array<"sms" | "phone" | "email" | "direct_mail"> {
  const t = String(words ?? "")
  const read = detectOptOutIntent(t, { spoken: true })
  if ((read.isOptOut && read.channel === "all") || namesEverything(t)) return ["sms", "phone", "email", "direct_mail"]
  const out: Array<"sms" | "phone" | "email" | "direct_mail"> = ["sms", "phone", ...namedChannels(t)]
  return out
}
