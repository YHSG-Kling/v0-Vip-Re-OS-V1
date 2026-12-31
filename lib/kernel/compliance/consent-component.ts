/**
 * lib/kernel/compliance/consent-component.ts — CONTRACT C15, THE ONE CONSENT COMPONENT (wave 148, lane 148B).
 * ─────────────────────────────────────────────────────────────────────────────
 * OWNER, verbatim (2026-11-01): "all forms need to have the same consent boxes along with follow up that has an easy way to
 * unsubscribe including on SMS to comply with the law."
 *
 * ONE wording, ONE version, ONE value shape — imported by BOTH the React component every public form renders
 * (app/components/forms/ConsentBoxes.tsx) AND the server door that records what the person ticked
 * (lib/contact-pipeline/contact-capture.ts consentGrantsFromComponent → C8 captureConsentedContact). The words a person saw
 * and the words the consent ledger stores are the same function of the same inputs, so they cannot drift (lane-147A Still
 * open 3: "a shared wording module imported by both the label and the door would remove the drift risk").
 *
 * WHAT THE BOXES SEPARATE (ruling 3: "consent distinguishes portal/service delivery from optional marketing and channel
 * permissions"):
 *   · SERVICE DELIVERY — required for the thing the person asked for (their valuation, the showing, the guide). It names the
 *     channels it covers literally ("by email, phone call or text message"), so the record carries exactly those.
 *   · MARKETING — OPTIONAL, and one EXPLICIT box per channel (email · text · phone call · direct mail). Never pre-checked.
 *     Consent is not a condition of any purchase or service (the TCPA's prior-express-written-consent rule, 47 CFR §64.1200 —
 *     the rule this repo's law registry cites: lib/compliance-rules/law-rule-registry.ts).
 *   · THE WAY OUT — every marketing email carries an unsubscribe link (and a one-click List-Unsubscribe header), and every
 *     text honours STOP (the C16 suppression survivor: lib/kernel/compliance/check-suppression.ts). The footer says so.
 *
 * PURE, CLIENT-SAFE: no node:crypto, no supabase, no next/*. The wording HASH is computed on the server only
 * (require-contact-consent.ts consentTextHash) — the browser never supplies a hash or a wording the server stores.
 */
import type { ConsentKind } from '@/lib/did/contract'

/**
 * Bumped whenever a sentence below changes — the ledger row's consent_text_version.
 *
 * WAVE 159 (159E1, owner ruling G159-14 / addendum §J, 2026-12-07): "Do not lump call, text and e-mail into a single mandatory
 * checkbox." c15:2026-12-07 replaces the one REQUIRED service box with a NOTICE (no box): sending the form is the request, and the
 * reply about it uses the details given. Automated calls and texts, and marketing, come only from the separate, unchecked, optional
 * boxes, and the text and call boxes now each name frequency, rates, how to stop and that agreeing is not a condition of any
 * purchase or service. The words are drafts pending counsel and show the held label; the STRUCTURE ships now (owner ruling).
 */
/*
 * WAVE 159 ROUND Y (lane Y9, addendum §4 and the owner consent pattern, 2026-12-09): c15:2026-12-09 is the TWO-BOX structure.
 * Under the service NOTICE (unchanged) sit two separate, UNCHECKED, optional boxes and a separate marketing-email choice:
 *   · BOX A — service and appointment messages about what the person asked for, by email, phone call or text (consentBoxA);
 *   · BOX B — marketing and promotional calls and texts, including automated technology and artificial, prerecorded or
 *     AI-generated voices, at the number the person entered, "not required to purchase a property or receive services";
 *   · MARKETING EMAIL — its own choice, naming the sender, its postal address and the working unsubscribe.
 * Each names ONE sender: the tenant's business on a tenant form, the platform company on the platform's own forms — never one
 * sender's permission for another's (contact-capture.ts consentGrantsFromComponent refuses a page that rendered another sender).
 * The words are PRODUCT DRAFTS — COUNSEL REVIEW REQUIRED — and render with that label. The vacated 2023 FCC one-to-one rule is
 * not cited as operative: the boxes name the one sender because the owner's structure does, for proof and trust.
 */
export const CONSENT_COMPONENT_VERSION = 'c15:2026-12-09'

/**
 * Earlier C15 versions. Never shown on a new form; still rendered (consentComponentWording with `version`) so a receipt stored
 * under one can be read back in the exact words the person saw, and accepted from a page that was open across the bump. Nothing
 * collected under them is asked again.
 */
export const CONSENT_COMPONENT_PREVIOUS_VERSIONS = ['c15:2026-12-07', 'c15:2026-11-01'] as const

/** The label every C15 two-box form shows leading its words (addendum §4): the rule the boxes meet, with its citation. Cleared
 *  2026-12-30 (owner ruling "clear the counsel wording"): it named a review; it now names the rule. While the wording store holds
 *  the version, CONSENT_WORDING_HELD_LABEL follows it. */
export const CONSENT_RULE_LABEL = 'Prior express written consent for marketing calls and texts (47 CFR 64.1200(a)(2), (f)(9))'
export const CONSENT_COMPONENT_VERSIONS = [CONSENT_COMPONENT_VERSION, ...CONSENT_COMPONENT_PREVIOUS_VERSIONS] as const
export type ConsentComponentVersion = (typeof CONSENT_COMPONENT_VERSIONS)[number]

/** PURE — is this a C15 version the platform can render (the current one or an earlier one)? */
export function isConsentComponentVersion(v: unknown): v is ConsentComponentVersion {
  return typeof v === 'string' && (CONSENT_COMPONENT_VERSIONS as readonly string[]).includes(v)
}

export const CONSENT_COMPONENT_CHANNELS = ['email', 'sms', 'voice', 'direct_mail'] as const
export type ConsentComponentChannel = (typeof CONSENT_COMPONENT_CHANNELS)[number]

/**
 * The doors that render the component, each with the service the person is asking for in plain words. The door key travels
 * with the submission; the server re-renders the wording from the SAME key, never from text the browser sent.
 */
export const CONSENT_DOOR_SERVICE = {
  web_form: 'my request',
  lead_magnet: 'the resource I requested',
  qr_landing: 'the information I asked for',
  embed_widget: 'my question',
  chat_widget: 'my question',
  home_value: 'my home value estimate',
  showing_request: 'the showing I requested',
  listing_inquiry: 'the property I asked about',
  agent_profile: 'my message',
  open_house_kiosk: 'this open house and the homes I asked about',
  event_registration: 'the event I registered for',
  // WAVE 159 ROUND Y (Y9): the platform's own hand-raise forms (/get-started, /demo). The sender is the platform company — never a
  // tenant — and the record lands on the platform prospect row, never on a tenant's contact.
  platform_inquiry: 'my request about the software',
} as const
export type ConsentDoorKey = keyof typeof CONSENT_DOOR_SERVICE

/** What each door's service-delivery consent is ABOUT (the C8 purpose vocabulary: require-contact-consent.ts CONSENT_PURPOSES). */
export const CONSENT_DOOR_PURPOSES: Readonly<Record<ConsentDoorKey, readonly string[]>> = {
  web_form: ['requested_information'],
  lead_magnet: ['requested_information'],
  qr_landing: ['requested_information'],
  embed_widget: ['requested_information'],
  chat_widget: ['requested_information'],
  home_value: ['requested_information', 'home_valuation'],
  showing_request: ['requested_information', 'property_inquiry'],
  listing_inquiry: ['requested_information', 'property_inquiry'],
  agent_profile: ['requested_information'],
  open_house_kiosk: ['requested_information', 'event_followup'],
  event_registration: ['requested_information', 'event_followup'],
  platform_inquiry: ['requested_information'],
}

/** What a MARKETING box covers — the broad real-estate grant plus the two named feeds. */
export const CONSENT_MARKETING_PURPOSES = ['real_estate_services', 'market_updates', 'listing_alerts'] as const

export interface ConsentComponentWording {
  version: string
  door: ConsentDoorKey
  brandName: string
  /**
   * The service line. Since c15:2026-12-07 a NOTICE with no box (`serviceIsNotice`); in c15:2026-11-01 the one REQUIRED box.
   */
  serviceDelivery: string
  /** True when the service line is a notice: nothing to tick, and submitting the request is what it records. */
  serviceIsNotice: boolean
  /** The heading over the optional boxes. */
  marketingLead: string
  /** One sentence per OPTIONAL channel box — each self-contained (it is what that box's consent row stores). */
  marketing: Record<ConsentComponentChannel, string>
  /** The way out, shown under the boxes and appended to every marketing consent's stored text. */
  footer: string
  /**
   * c15:2026-12-09 (addendum §4): BOX A — the optional service / appointment messages box. Null in earlier versions. Box B is
   * `marketing.sms` (= `marketing.voice`: one box covers marketing calls AND texts) and the marketing-email choice is
   * `marketing.email`, so every stored row keeps its one channel.
   */
  boxA: string | null
  /** True when the words carry CONSENT_RULE_LABEL (c15:2026-12-09 onward). */
  carriesRuleLabel: boolean
}

/** The links every two-box form shows beside its boxes ("See the Privacy Notice and Terms"). */
export const CONSENT_TERMS_HREF = '/legal'

/**
 * Box B names the number as "the phone number I entered on this form" — the SAME words on the page and on the server re-render
 * (a number typed into the sentence would make the stored text depend on the browser). The number itself is stored on the
 * consent row as the recipient (contact-capture.ts: CONSENT_PHONE_COVERED_KEY), which is what the send gate matches.
 */
const BOX_B_NUMBER = 'the phone number I entered on this form'

/** Collapse whitespace and trim a display name; never empty (an empty brand would write "from  and its agents"). */
function cleanBrand(brandName: string | null | undefined): string {
  const b = String(brandName ?? '').replace(/\s+/g, ' ').trim()
  return b || 'this brokerage'
}

/** The wording-store key of the service NOTICE that replaced the required service box in c15:2026-12-07 (one text, in the store). */
export const C15_SERVICE_NOTICE_KEY = 'c15_service_notice_next'

/**
 * PURE — THE wording. Same (door, brand, version) → byte-identical sentences on the browser and on the server. `version` defaults
 * to the current one; an earlier version renders its own words exactly, for the receipts stored under it.
 */
export function consentComponentWording(input: { door: ConsentDoorKey; brandName: string | null | undefined; version?: string | null }): ConsentComponentWording {
  const brand = cleanBrand(input.brandName)
  const service = CONSENT_DOOR_SERVICE[input.door] ?? CONSENT_DOOR_SERVICE.web_form
  const footer = `Consent to marketing is not a condition of any purchase or service. You can opt out any time: every email has an unsubscribe link, and you can reply STOP to any text (HELP for help).`
  const what = `market updates, new listings and offers to help me buy, sell or own a home`
  const marketingLead = `Optional — keep me in the loop. I agree that ${brand} and its agents may send me ${what}:`
  const email = `By email: ${brand} may send me ${what} by email.`
  const directMail = `By mail: ${brand} may send me ${what} by direct mail (postcards and mailers).`
  const notice = CONSENT_WORDING_STORE.find((e) => e.key === C15_SERVICE_NOTICE_KEY)
  const serviceNotice = notice?.template
    ? notice.template.split('{brand}').join(brand)
    : `When you send this form, ${brand} will reply about your request using the email address or phone number you gave. Giving a phone number does not sign you up for automated or prerecorded calls or texts, or for marketing; only the separate boxes below do that, and they are optional.`
  if (input.version === 'c15:2026-11-01') {
    // The words shown from wave 148 until the c15:2026-12-07 bump — kept byte for byte so a stored receipt reads back exactly.
    return {
      version: 'c15:2026-11-01', door: input.door, brandName: brand, serviceIsNotice: false,
      serviceDelivery: `Yes, ${brand} may contact me about ${service} by email, phone call or text message at the details I provided.`,
      marketingLead,
      marketing: {
        email,
        sms: `By text message: ${brand} may send me ${what} by text message, including by automated technology. Msg & data rates may apply; message frequency varies. Reply STOP to opt out.`,
        voice: `By phone call: ${brand} may call me about ${what}, including calls using automated technology or a prerecorded voice.`,
        direct_mail: directMail,
      },
      footer, boxA: null, carriesRuleLabel: false,
    }
  }
  if (input.version === 'c15:2026-12-07') {
    // c15:2026-12-07 — the service line is the store's notice (one text: C15_SERVICE_NOTICE_KEY), and each automated-contact box
    // names its own sender, purpose, frequency, rates, the way to stop, and that agreeing is not a condition of anything. Kept byte
    // for byte (wave 159 round Y) so a receipt stored under it reads back exactly.
    return {
      version: 'c15:2026-12-07', door: input.door, brandName: brand, serviceIsNotice: true,
      serviceDelivery: serviceNotice,
      marketingLead,
      marketing: {
        email,
        sms: `By text message: ${brand} may send me ${what} by text message, including texts sent with automated technology. Message frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help. Agreeing is not a condition of any purchase or service.`,
        voice: `By phone call: ${brand} may call me about ${what}, including calls made with automated technology or an artificial or prerecorded voice, which can include an AI-generated voice. Call frequency varies. My carrier's call, message and data rates may apply. To stop, say so on any call or reply STOP to any text; I can withdraw this consent at any time. Agreeing is not a condition of any purchase or service.`,
        direct_mail: directMail,
      },
      footer, boxA: null, carriesRuleLabel: false,
    }
  }
  // c15:2026-12-09 — THE TWO BOXES (addendum §4), led by CONSENT_RULE_LABEL. One sender, named in every box.
  const platform = input.door === 'platform_inquiry'
  const topic = platform ? `${brand} and its software for real estate businesses` : 'real estate services'
  const boxB = `By checking this box, I expressly agree to receive marketing and promotional calls and texts about ${topic} from ${brand} at ${BOX_B_NUMBER}, including where permitted using automated technology and artificial, prerecorded or AI-generated voices. My consent is not required to ${platform ? 'buy anything or receive services' : 'purchase a property or receive services'}. Message frequency varies; message and data rates may apply. Reply STOP to opt out or HELP for assistance. See the Privacy Notice and Terms.`
  return {
    version: CONSENT_COMPONENT_VERSION,
    door: input.door,
    brandName: brand,
    serviceIsNotice: true,
    serviceDelivery: serviceNotice,
    marketingLead: `Your choices — each one is optional and separate, and none is needed to get ${service}:`,
    marketing: {
      email: `Marketing email: I would like ${brand} to email me ${platform ? `product news, demos and offers about ${brand}` : what}. Every marketing email names ${brand} as the sender, carries ${brand}'s postal address and a working unsubscribe link, and I can unsubscribe at any time.`,
      sms: boxB,
      voice: boxB,
      direct_mail: directMail,
    },
    footer,
    boxA: `I agree that ${brand} may contact me at the email address and phone number I provided about ${platform ? 'the demo, inquiry or services I requested' : 'the appointment, inquiry, property updates or services I requested'} (${service}), including by email, phone call or text message when permitted. Message frequency may vary. Message and data rates may apply. For texts, reply STOP to opt out or HELP for help. See the Privacy Notice and Terms.`,
    carriesRuleLabel: true,
  }
}

/** The component's state — what the person has ticked. Every box starts UNTICKED (a pre-checked box is not consent). */
export interface ConsentComponentValue {
  /** The c15:2026-11-01 service box. Since c15:2026-12-07 there is no such box; the notice is recorded on submit instead. */
  serviceDelivery: boolean
  marketing: Record<ConsentComponentChannel, boolean>
  /** c15:2026-12-09 BOX A (service and appointment messages). Optional, unchecked by default. */
  serviceUpdates?: boolean
}

export const EMPTY_CONSENT_VALUE: ConsentComponentValue = Object.freeze({
  serviceDelivery: false,
  marketing: Object.freeze({ email: false, sms: false, voice: false, direct_mail: false }),
  serviceUpdates: false,
}) as ConsentComponentValue

/** The boxes of c15:2026-12-09, by the name the tick evidence uses. */
export const CONSENT_TICK_BOXES = ['box_a', 'box_b', 'marketing_email', 'direct_mail'] as const
export type ConsentTickBox = (typeof CONSENT_TICK_BOXES)[number]

/**
 * THE UNCHECKED → CHECKED EVENT (addendum §4: "checkbox unchecked->checked event"). The component starts every box unticked and
 * reports each change the PERSON made — which box, from which state to which, when (the browser's clock, labelled as such; the
 * server's own capture time is the authoritative timestamp) and how (a pointer click or a key press). It is EVIDENCE the browser
 * reports, never proof on its own, and never fabricated: a box with no reported event is recorded as `not_reported`.
 */
export interface ConsentTickEvent {
  box: ConsentTickBox
  from: 'unchecked' | 'checked'
  to: 'unchecked' | 'checked'
  client_at_ms: number
  via: 'pointer' | 'keyboard' | 'unknown'
}

/** What a form POSTS (JSON-safe). The server trusts the booleans and the door key — never a wording, a hash or a brand. */
export interface ConsentComponentSubmission {
  c15: true
  version: string
  door: ConsentDoorKey
  /** The brand the browser rendered — compared to the server's own; a mismatch is EVIDENCE, never the stored wording. */
  rendered_brand: string
  /**
   * c15:2026-11-01: the person ticked the required service box. c15:2026-12-07: the form showed the service NOTICE and the person
   * sent the request — there is no box, so a form always sends true. A body that sends false is refused by the doors as before.
   */
  service_delivery: boolean
  marketing: Record<ConsentComponentChannel, boolean>
  /** The channels the form OFFERED as marketing boxes (a box not offered cannot be ticked). */
  offered: ConsentComponentChannel[]
  /** c15:2026-12-09 BOX A. Absent on earlier versions (read as false). */
  service_updates?: boolean
  /** c15:2026-12-09: the person's own box changes, in order (ConsentTickEvent). Evidence only. */
  ticks?: ConsentTickEvent[]
}

/** PURE — the submission a form sends for its current value. Box B is ONE box: its text and call rows tick together. */
export function consentSubmissionFor(value: ConsentComponentValue, input: { door: ConsentDoorKey; brandName: string; offered?: readonly ConsentComponentChannel[]; ticks?: readonly ConsentTickEvent[] }): ConsentComponentSubmission {
  const offered = [...(input.offered ?? DEFAULT_OFFERED_CHANNELS)]
  return {
    c15: true,
    version: CONSENT_COMPONENT_VERSION,
    door: input.door,
    rendered_brand: cleanBrand(input.brandName),
    // c15:2026-12-07: the service line is a notice, so sending the form IS the request it covers — nothing to tick.
    service_delivery: true,
    marketing: {
      email: offered.includes('email') && value.marketing.email === true,
      sms: offered.includes('sms') && value.marketing.sms === true,
      voice: offered.includes('voice') && value.marketing.voice === true,
      direct_mail: offered.includes('direct_mail') && value.marketing.direct_mail === true,
    },
    offered,
    service_updates: value.serviceUpdates === true,
    ticks: [...(input.ticks ?? [])].slice(-40),
  }
}

/** PURE — strict parse of the reported tick events (anything malformed is dropped, never repaired into a "yes"). */
function parseTicks(raw: unknown): ConsentTickEvent[] {
  if (!Array.isArray(raw)) return []
  const out: ConsentTickEvent[] = []
  for (const t of raw.slice(-40)) {
    if (!t || typeof t !== 'object') continue
    const r = t as Record<string, unknown>
    if (!(CONSENT_TICK_BOXES as readonly unknown[]).includes(r.box)) continue
    if ((r.from !== 'unchecked' && r.from !== 'checked') || (r.to !== 'unchecked' && r.to !== 'checked') || r.from === r.to) continue
    if (typeof r.client_at_ms !== 'number' || !Number.isFinite(r.client_at_ms) || r.client_at_ms <= 0) continue
    out.push({ box: r.box as ConsentTickBox, from: r.from, to: r.to, client_at_ms: Math.floor(r.client_at_ms), via: r.via === 'pointer' || r.via === 'keyboard' ? r.via : 'unknown' })
  }
  return out
}

/** PURE — the evidence of ONE box: its last reported change to `checked` (the unchecked → checked event), or `not_reported`. */
function consentTickEvidence(sub: ConsentComponentSubmission, box: ConsentTickBox): Record<string, unknown> {
  const last = [...(sub.ticks ?? [])].reverse().find((t) => t.box === box)
  if (!last) return { tick_event: 'not_reported', initial_state: 'unchecked' }
  return { tick_event: { box, from: last.from, to: last.to, client_at_ms: last.client_at_ms, via: last.via, clock: 'browser (reported, not authoritative)' }, initial_state: 'unchecked' }
}

/** The marketing channels a form offers when it names none. Direct mail is offered where the form collects an address. */
export const DEFAULT_OFFERED_CHANNELS: readonly ConsentComponentChannel[] = ['email', 'sms', 'voice']

/**
 * PURE — strict parse of an untrusted body field. Anything that is not exactly the shape (booleans as booleans, a known door,
 * the current version) is NULL: the door then records NO consent rather than guessing one (consent is never fabricated).
 */
export function parseConsentSubmission(raw: unknown): ConsentComponentSubmission | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  // The current version, or an earlier one from a page that was open across a bump — recorded under the words THAT page showed.
  if (r.c15 !== true || !isConsentComponentVersion(r.version)) return null
  if (typeof r.door !== 'string' || !(r.door in CONSENT_DOOR_SERVICE)) return null
  if (typeof r.service_delivery !== 'boolean') return null
  const m = r.marketing as Record<string, unknown> | null | undefined
  if (!m || typeof m !== 'object') return null
  const offered = Array.isArray(r.offered) ? (r.offered as unknown[]).filter((c): c is ConsentComponentChannel => typeof c === 'string' && (CONSENT_COMPONENT_CHANNELS as readonly string[]).includes(c)) : []
  const marketing = {} as Record<ConsentComponentChannel, boolean>
  for (const c of CONSENT_COMPONENT_CHANNELS) {
    const v = m[c]
    if (v !== undefined && typeof v !== 'boolean') return null
    marketing[c] = v === true && offered.includes(c)
  }
  if (r.service_updates !== undefined && typeof r.service_updates !== 'boolean') return null
  // Box A exists only from c15:2026-12-09 — an earlier version's page never showed it, so it cannot have been ticked there.
  const serviceUpdates = r.version === CONSENT_COMPONENT_VERSION && r.service_updates === true
  return { c15: true, version: r.version, door: r.door as ConsentDoorKey, rendered_brand: cleanBrand(typeof r.rendered_brand === 'string' ? r.rendered_brand : ''), service_delivery: r.service_delivery, marketing, offered, service_updates: serviceUpdates, ticks: parseTicks(r.ticks) }
}

/** One consent box → one C8 grant (the shape lib/contact-pipeline/contact-capture.ts ConsentGrantInput takes). */
export interface ConsentComponentGrant {
  family: 'phone' | 'email' | 'mail'
  slot: 'service_delivery' | 'service_updates' | 'marketing' | 'marketing_sms' | 'marketing_voice'
  given: boolean
  text: string
  textVersion: string
  purposes: string[]
  channels: Array<'sms' | 'voice' | 'email' | 'direct_mail'>
  /** c15:2026-12-09: the box this row came from and its unchecked → checked event (consentTickEvidence). */
  evidence?: Record<string, unknown>
}

/**
 * PURE — the grants a submission records, given the methods the person actually PROVIDED. A channel with no method behind it
 * records nothing (a phone consent with no phone number is not a consent to anything). Unticked boxes produce `given: false`
 * grants, which write nothing (C8: an unticked box is not a withdrawal).
 */
export function consentGrantsFor(sub: ConsentComponentSubmission, wording: ConsentComponentWording, provided: { email: boolean; phone: boolean; address?: boolean }): ConsentComponentGrant[] {
  const v = `${wording.version}:${wording.door}`
  const service = [...(CONSENT_DOOR_PURPOSES[wording.door] ?? ['requested_information'])]
  const mk = [...CONSENT_MARKETING_PURPOSES]
  const tail = ` ${wording.footer}`
  const out: ConsentComponentGrant[] = []
  // c15:2026-11-01's required box named "email, phone call or text message", so its phone record covers texts and calls. The
  // c15:2026-12-07 NOTICE covers the reply about the request only — an email, or a call back from a person at the number given.
  // A phone number is never permission for automated texts or calls (owner ruling G159-14): those rest on the optional boxes alone,
  // and a service record never covers an artificial voice (require-contact-consent.ts decidePromotionalContact).
  const servicePhoneChannels: ConsentComponentGrant['channels'] = wording.serviceIsNotice ? ['voice'] : ['sms', 'voice']
  // c15:2026-12-09 — Box B is ONE box for marketing calls AND texts: the page ticks every offered phone channel together. A
  // submission ticking one offered phone channel without the other is a state that box cannot produce, so it grants NEITHER
  // (consent is never inferred from a half-box; platformCommunicationChoices applies the same rule on the platform's forms).
  const phoneOffered = sub.offered.filter((c) => c === 'sms' || c === 'voice')
  const boxB = phoneOffered.length > 0 && phoneOffered.every((c) => sub.marketing[c] === true)
  const smsGiven = wording.boxA !== null ? boxB && sub.marketing.sms : sub.marketing.sms
  const voiceGiven = wording.boxA !== null ? boxB && sub.marketing.voice : sub.marketing.voice
  // c15:2026-12-09 — BOX A: service and appointment messages about the request, by email / call / text. A SERVICE record: it never
  // covers marketing or an artificial voice (require-contact-consent.ts decidePromotionalContact), and it is optional.
  // It is written FIRST (wave 159, lane Y9, gate N23): then Box B's rows are the newest, and their purposes include the broad
  // real_estate_services grant, which also covers the reply about the request. Since wave 159 lane ZA2 the reader no longer depends
  // on this order: answerConsentQuestion reads each row's consent_box, a box answers only its own question, and a newer row of a
  // DIFFERENT box is read past — so a later Box-A-only submission no longer shadows an earlier Box B. The order stays because it is
  // still what a reader without the box stamp (a legacy or door row) would see as "newest decides".
  if (wording.boxA !== null) {
    const boxA = sub.service_updates === true
    if (provided.email) out.push({ family: 'email', slot: 'service_updates', given: boxA, text: wording.boxA, textVersion: v, purposes: service, channels: ['email'] })
    if (provided.phone) out.push({ family: 'phone', slot: 'service_updates', given: boxA, text: wording.boxA, textVersion: v, purposes: service, channels: ['sms', 'voice'] })
  }
  if (provided.email) out.push({ family: 'email', slot: 'service_delivery', given: sub.service_delivery, text: wording.serviceDelivery, textVersion: v, purposes: service, channels: ['email'] })
  if (provided.phone) out.push({ family: 'phone', slot: 'service_delivery', given: sub.service_delivery, text: wording.serviceDelivery, textVersion: v, purposes: service, channels: servicePhoneChannels })
  if (provided.email) out.push({ family: 'email', slot: 'marketing', given: sub.marketing.email, text: `${wording.marketingLead} ${wording.marketing.email}${tail}`, textVersion: v, purposes: mk, channels: ['email'] })
  if (provided.phone) out.push({ family: 'phone', slot: 'marketing_sms', given: smsGiven, text: `${wording.marketingLead} ${wording.marketing.sms}${tail}`, textVersion: v, purposes: mk, channels: ['sms'] })
  if (provided.phone) out.push({ family: 'phone', slot: 'marketing_voice', given: voiceGiven, text: `${wording.marketingLead} ${wording.marketing.voice}${tail}`, textVersion: v, purposes: mk, channels: ['voice'] })
  if (provided.address) out.push({ family: 'mail', slot: 'marketing', given: sub.marketing.direct_mail, text: `${wording.marketingLead} ${wording.marketing.direct_mail}${tail}`, textVersion: v, purposes: mk, channels: ['direct_mail'] })
  if (wording.boxA === null) return out
  const box =(g: ConsentComponentGrant): ConsentTickBox | null =>
    g.slot === 'service_updates' ? 'box_a' : g.slot === 'marketing_sms' || g.slot === 'marketing_voice' ? 'box_b' : g.slot === 'marketing' ? (g.family === 'mail' ? 'direct_mail' : 'marketing_email') : null
  return out.map((g) => {
    const b = box(g)
    return b ? { ...g, evidence: { consent_box_name: b, ...consentTickEvidence(sub, b) } } : g
  })
}

/** PURE — the full wording as ONE string (what the server hashes for the submission-level wording_hash). */
export function consentWordingText(w: ConsentComponentWording): string {
  return [w.serviceDelivery, ...(w.boxA ? [w.boxA] : []), w.marketingLead, w.marketing.email, w.marketing.sms, w.marketing.voice, w.marketing.direct_mail, w.footer].join('\n')
}

// ─── WAVE 158 (lane 158J) — THE ONE VERSIONED CONSENT-WORDING STORE ─────────────────────────────────────────────────────────
//
// OWNER (2026-12-03): "make sure all forms have proper legal terms for tcpa, collection of data, etc." DIRECTIVE W158-12: "The
// model can draft; it cannot certify legal compliance" — regulated consent wording is DRAFT, versioned, and approval-required
// before live use.
//
// WHAT THIS IS. Every regulated sentence the platform may one day show a person, as DATA: a key, a version, its purpose and
// channels, its jurisdiction and locale, the evidence it was drafted from, and a STATUS. A wording drafted here is
// `draft_requires_approval` and is never shown as live terms. It becomes active ONLY when a recorded approval of THAT EXACT
// VERSION exists: a platform_contract_templates row (contract_type 'consent_wording', m1291) whose name is the key, whose
// version_label is the version, whose content_sha256 is the sha-256 of the exact `template` below, approved, active, with a named
// approver (consentWordingActivation). Nothing here writes that row; nothing in the product can — it is the owner's / counsel's.
//
// THE OTHER WORDINGS ARE REFERENCED, NOT COPIED (one store, CLAUDE.md §6):
//   · C15 (this file, consentComponentWording) is the LIVE form wording since wave 148 and stays live — it is entered here as
//     `live_predates_store` so the inventory can name its version beside the drafts that would replace it.
//   · the voice-clone owner's consent (lane 157G/158G) is lib/did/contract.ts VOICE_CONSENT_WORDING — entered by POINTER
//     (`source`), its version asserted equal by scripts/wave158-j-guard.ts; the text lives once, there.
//   · D-ID's and ElevenLabs' own consent words are PROVIDER TEXT (lib/did/contract.ts VOICE_CLONE_PROVIDER_REQUIREMENTS), quoted
//     verbatim and versioned there; they are entered as `provider_verbatim` pointers and are never ours to edit or approve.
//   · a client's deal-mobility authorization (lane 158A, lib/kernel/brokerage-transfer.ts recordDealMobilityClientAuthorization)
//     is the client's OWN signed or written authorization, held by reference (evidence_ref) — the platform shows no wording of
//     its own for it; entered by pointer so the inventory names it.
//
// EVIDENCE. Every draft cites the research file the lane was given (wave158/research/PROVIDER-EVIDENCE.md §7, retrieved
// 2026-12-03) by its own label. No statute is cited that is not in that file. The research marks each item VERIFIED or PARTIAL;
// a PARTIAL source (the TCPA definition read on a mirror) is carried as PARTIAL. Every draft lists the questions counsel must
// answer before approval — a draft is a starting point for counsel, never a finding of compliance.

/** The words every surface shows for a wording that is held. */
export const CONSENT_WORDING_HELD_LABEL = 'DRAFT — HELD UNTIL VIPAgents.ai APPROVES THIS VERSION'

export const CONSENT_WORDING_STATUSES = ['draft_requires_approval', 'live_predates_store', 'provider_verbatim', 'pointer_pending_approval'] as const
export type ConsentWordingStatus = (typeof CONSENT_WORDING_STATUSES)[number]

/**
 * The 158G consent kinds ARE lib/did/contract.ts CONSENT_KINDS — taken by TYPE, never restated (CLAUDE.md §6: the four
 * names were spelled a second time here, and only a guard held the two lists together). An `import type` is erased when the
 * file is compiled, so this client-safe module still loads nothing. `client_authorization` is the fifth: a client's
 * authorization for their open deal to follow a departing agent (158A), which is not a consent to be contacted or cloned.
 */
export type ConsentWordingKind = ConsentKind | 'client_authorization'

export interface ConsentWordingEntry {
  key: string
  version: string
  status: ConsentWordingStatus
  /** Which of the four (+1) consents this is. One never stands in for another (lib/did/contract.ts CONSENT_KINDS — separate gates, separate stores). */
  consentKind: ConsentWordingKind
  /** What it is FOR, in the C8 purpose vocabulary where one applies (require-contact-consent.ts CONSENT_PURPOSES), else a plain label. */
  purposes: readonly string[]
  channels: readonly ConsentComponentChannel[]
  jurisdiction: 'US' | 'US-FL' | 'US-CA'
  locale: 'en-US'
  /** The exact text with `{brand}` (the seller of record — the brokerage or agent the person is agreeing to hear from). Null = pointer. */
  template: string | null
  /** The recorded-voicemail words ({speaker}, {call_back}, {callback}) — neutral: no name, no subject (wave 160 LP1). */
  voicemailTemplate?: string
  /** For a pointer: where the text lives (file and export). */
  source?: string
  /** PROVIDER-EVIDENCE.md labels this draft rests on. */
  evidence: readonly string[]
  /** What counsel must answer before approving this exact version. */
  counselQuestions: readonly string[]
}

export const CONSENT_WORDING_STORE: readonly ConsentWordingEntry[] = [
  {
    // WAVE 159 (159E1, owner ruling G159-14): c15:2026-12-07 is the version every form renders — the service NOTICE (no box) and
    // the call and text boxes that name frequency, rates, how to stop and "not a condition". Its STRUCTURE is the owner's ruling;
    // its WORDS are pending counsel, so it is a pointer pending approval (the forms show the held label). c15:2026-11-01 stays
    // renderable for the receipts stored under it (consentComponentWording `version`; CONSENT_COMPONENT_PREVIOUS_VERSIONS).
    key: 'c15_form_consent', version: CONSENT_COMPONENT_VERSION, status: 'pointer_pending_approval', consentKind: 'contact_opt_in',
    purposes: ['requested_information', ...CONSENT_MARKETING_PURPOSES], channels: CONSENT_COMPONENT_CHANNELS, jurisdiction: 'US', locale: 'en-US',
    template: null, source: 'lib/kernel/compliance/consent-component.ts consentComponentWording',
    evidence: ['wave 148 owner ruling (2026-11-01)', 'owner ruling G159-14 / addendum §J (2026-12-07): no single mandatory call, text and e-mail box', 'owner addendum 2026-12-09 §4: the two-box structure (Box A service messages, Box B marketing calls and texts), a separate marketing-email choice, one named sender — product draft, COUNSEL REVIEW REQUIRED'],
    counselQuestions: ['Do the c15:2026-12-09 words of Box A and Box B meet the federal TCPA, Do Not Call, state-law and carrier (A2P / CTIA) elements for each box, across the states the tenants operate in?', 'Is the service notice enough for the reply about a request when Box A is left unticked?', 'Consents collected under c15:2026-11-01 and c15:2026-12-07 are not asked again — is that right?', 'The 2023 FCC one-to-one rule was vacated (11th Cir., Jan. 2025) and is not cited; is naming one sender per box still the right drafting for proof?'],
  },
  {
    // SHIPPED in c15:2026-12-07: the call box there carries this line's artificial / AI-voice words, plus frequency, rates, how to
    // stop and "not a condition". This entry stays as the record of 159L's draft 07 §4.1 proposal.
    // WAVE 159 (159L follow-up, from lane 159L's draft 07 §4.1): THE NEXT C15 VERSION, HELD. Only the phone-call line changes — it
    // names "an artificial or prerecorded voice, which can include an AI-generated voice" (FCC 24-17) where the live line says
    // "automated technology or a prerecorded voice"; every other C15 line is unchanged from CONSENT_COMPONENT_VERSION. Its own key,
    // so the live entry above keeps its one key and version. NOTHING renders it: consentComponentWording still builds the live
    // c15:2026-11-01 text and CONSENT_COMPONENT_VERSION is unchanged. It goes live only as a deliberate C15 version bump after a
    // recorded approval of this exact version and text (consentWordingActivation).
    key: 'c15_form_consent_next', version: 'c15:2026-12-04.draft', status: 'draft_requires_approval', consentKind: 'contact_opt_in',
    purposes: [...CONSENT_MARKETING_PURPOSES], channels: ['voice'], jurisdiction: 'US', locale: 'en-US',
    template: 'By phone call: {brand} may call me about market updates, new listings and offers to help me buy, sell or own a home, including calls using automated technology or an artificial or prerecorded voice, which can include an AI-generated voice.',
    evidence: ['§6 FCC 24-17 Declaratory Ruling (Feb. 2024; AI voice is an artificial voice) — VERIFIED', 'lane 159L long-form draft 07 §4.1 (v2026-12-04-draft)'],
    counselQuestions: ['Do consents already collected under c15:2026-11-01 cover calls that use an AI-generated voice, or must they be collected again?', 'Is this line enough for a marketing call with an artificial voice, or must such calls rest only on the separate written-consent box (tcpa_express_written_consent)?'],
  },
  {
    key: 'tcpa_express_written_consent', version: 'tcpa-pewc-2026-12-03.draft', status: 'draft_requires_approval', consentKind: 'marketing_call_tcpa',
    purposes: ['real_estate_services', 'market_updates', 'listing_alerts'], channels: ['sms', 'voice'], jurisdiction: 'US', locale: 'en-US',
    template: 'By checking this box and selecting Submit, I agree that {brand} may send me marketing text messages and make marketing calls to the phone number I provided, including texts and calls made with an automatic telephone dialing system or an artificial or prerecorded voice (which can include an AI-generated voice), about buying, selling or owning a home. I am not required to agree as a condition of buying any property, good or service. Message frequency varies. Message and data rates may apply. Reply STOP to unsubscribe and HELP for help. I can withdraw this consent at any time.',
    evidence: ['§7 TCPA PEWC, 47 CFR 64.1200(f)(9) — PARTIAL (read on a mirror)', '§7 one-to-one consent vacated (11th Cir. 2025) — PARTIAL', '§7 CTIA Messaging Principles (May 2023) — VERIFIED', 'Notes G Twilio A2P 10DLC consent elements — VERIFIED', '§6 FCC 24-17 (AI voice is an artificial voice) — VERIFIED'],
    counselQuestions: ['Does a checkbox plus Submit satisfy the signature element of 64.1200(f)(9) and E-SIGN for this form?', 'The mirror cited an amendment at 91 FR 67219 (Oct. 26, 2026) that was not read — does it change this text?', 'Is naming the brokerage alone enough when an agent of that brokerage sends, or must the agent be named?'],
  },
  {
    key: 'tcpa_express_written_consent_fl', version: 'tcpa-pewc-fl-2026-12-03.draft', status: 'draft_requires_approval', consentKind: 'marketing_call_tcpa',
    purposes: ['real_estate_services'], channels: ['sms', 'voice'], jurisdiction: 'US-FL', locale: 'en-US',
    template: 'If you are in Florida: {brand} will not make a sales call to you before 8 a.m. or after 8 p.m. your local time, or more than three times in 24 hours about the same subject. To stop texts, reply STOP.',
    evidence: ['§7 Florida FTSA, Fla. Stat. § 501.059 (2026) — VERIFIED', '§7 Fla. Stat. § 501.616(6) — VERIFIED'],
    counselQuestions: ['Is a Florida-specific line wanted on the form at all, or only enforced in the dialer?', 'Which number-to-resident rule applies to a non-Florida area code held by a Florida resident?'],
  },
  {
    key: 'email_marketing_opt_in', version: 'email-opt-in-2026-12-03.draft', status: 'draft_requires_approval', consentKind: 'contact_opt_in',
    purposes: ['real_estate_services', 'market_updates', 'listing_alerts'], channels: ['email'], jurisdiction: 'US', locale: 'en-US',
    template: 'I would like {brand} to email me market updates, new listings and offers about buying, selling or owning a home. Every email includes an unsubscribe link and {brand}\'s postal address, and an unsubscribe request is honored within 10 business days.',
    evidence: ['§7 CAN-SPAM compliance guide (FTC) — VERIFIED'],
    counselQuestions: ['CAN-SPAM does not require opt-in; does the owner want email marketing limited to people who ticked this box?'],
  },
  {
    // Wave 158 (158J second follow-up): the PLATFORM's own funnel (/get-started, /demo) sells the software to brokerages, not homes —
    // email_marketing_opt_in above is about buying, selling or owning a home, so it cannot be shown there. {brand} is the platform's
    // own name (platform_settings.product_brand). Held like every draft: the forms show it with the HELD label and record the tick
    // with this key and version; nothing sends on it until an approval of this exact version is recorded.
    key: 'platform_marketing_email_opt_in', version: 'platform-email-opt-in-2026-12-03.draft', status: 'draft_requires_approval', consentKind: 'contact_opt_in',
    purposes: ['platform_product_news'], channels: ['email'], jurisdiction: 'US', locale: 'en-US',
    template: 'I would like {brand} to email me product news, demos and offers about {brand}. Every email includes an unsubscribe link and {brand}\'s postal address, and an unsubscribe request is honored within 10 business days.',
    evidence: ['§7 CAN-SPAM compliance guide (FTC) — VERIFIED'],
    counselQuestions: ['CAN-SPAM does not require opt-in for a business-to-business email; does the owner want platform marketing email limited to people who ticked this box?', 'Is the platform\'s product news to a brokerage prospect commercial email under CAN-SPAM, and does the postal address shown need to be the platform company\'s?'],
  },
  {
    key: 'notice_at_collection', version: 'notice-at-collection-2026-12-03.draft', status: 'draft_requires_approval', consentKind: 'site_privacy',
    purposes: ['notice'], channels: [], jurisdiction: 'US-CA', locale: 'en-US',
    template: '{brand} collects the information you enter on this form — {categories} — to {purposes}. We keep it for {retention}. {sold_or_shared} Read the full privacy notice: {privacy_link}.',
    evidence: ['§7 CCPA/CPRA notice at collection, 11 CCR § 7012(e) — VERIFIED'],
    counselQuestions: ['Retention per category is not stated anywhere in the product — what is it?', 'Is any category sold or shared under the CCPA definitions? The product cannot answer this; the draft leaves it as a blank to be filled.', 'Is a California-only notice wanted, or one notice for every visitor?'],
  },
  {
    key: 'ai_voice_call_disclosure', version: 'ai-voice-disclosure-2026-12-30e.draft', status: 'draft_requires_approval', consentKind: 'marketing_call_tcpa',
    voicemailTemplate: 'This is an AI-generated voice for {speaker}. To stop our calls, call us and say "stop calling" or press 9. Please {call_back} at {callback}.',
    purposes: ['real_estate_services'], channels: ['voice'], jurisdiction: 'US', locale: 'en-US',
    template: 'Hi, this is an automated assistant for {brand}, calling with an AI-generated voice. You can ask for a person at any time, or say "stop calling" and we will not call this number again.',
    evidence: ['§6 FCC 24-17 Declaratory Ruling (Feb. 2024) — VERIFIED', '§6 ElevenLabs Prohibited Use Policy ("clearly disclose when people are interacting with AI") — VERIFIED', '§6 FCC 24-84 NPRM (AI disclosure proposals; no final order found) — NOT VERIFIED as absent'],
    counselQuestions: ['Is a spoken AI disclosure at the start of the call required or only proposed (FCC 24-84 had no final order found)?', 'When the voice is the agent\'s own cloned voice, must the disclosure say it is a cloned voice of a named person?'],
  },
  {
    key: 'voice_clone_owner_consent', version: 'voice-consent-2026-11-30.pending', status: 'pointer_pending_approval', consentKind: 'voice_clone_owner',
    purposes: ['cloned_voice_uses'], channels: [], jurisdiction: 'US', locale: 'en-US',
    template: null, source: 'lib/did/contract.ts VOICE_CONSENT_WORDING',
    evidence: ['§6 voice-clone consent (D-ID, ElevenLabs) — VERIFIED'],
    counselQuestions: ['The voice owner consent wording (lane 157G) is still pending approval by VIPAgents.ai.'],
  },
  {
    key: 'did_clone_voice_statement', version: 'did-clone-voice-consent-2026-12-03', status: 'provider_verbatim', consentKind: 'voice_clone_owner',
    purposes: ['cloned_voice_uses'], channels: [], jurisdiction: 'US', locale: 'en-US',
    template: null, source: 'lib/did/contract.ts VOICE_CLONE_PROVIDER_REQUIREMENTS (did / clone_voice)',
    evidence: ['§6 D-ID clonevoice reference — VERIFIED'], counselQuestions: [],
  },
  {
    key: 'elevenlabs_ivc_attestation', version: 'elevenlabs-ivc-attestation-2026-12-03', status: 'provider_verbatim', consentKind: 'voice_clone_owner',
    purposes: ['cloned_voice_uses'], channels: [], jurisdiction: 'US', locale: 'en-US',
    template: null, source: 'lib/did/contract.ts VOICE_CLONE_PROVIDER_REQUIREMENTS (elevenlabs / ivc)',
    evidence: ['§6 ElevenLabs IVC guide — VERIFIED'], counselQuestions: [],
  },
  {
    key: 'deal_mobility_client_authorization', version: 'evidence-reference-only', status: 'pointer_pending_approval', consentKind: 'client_authorization',
    purposes: ['deal_transfer'], channels: [], jurisdiction: 'US', locale: 'en-US',
    template: null, source: 'lib/kernel/brokerage-transfer.ts recordDealMobilityClientAuthorization',
    evidence: ['directive W158-02'],
    counselQuestions: ['The platform shows the client no wording here: a person records a REFERENCE to the client\'s own signed or written authorization (evidence_ref). Does the brokerage want a standard authorization form, and from which licensed source?'],
  },
  // ── WAVE 159 (lane 159E1) — THE WEBSITE ACKNOWLEDGMENT, THE COOKIE CHOICES AND THE PHONE-FIELD NOTE ──────────────────────
  // Owner (2026-12-04): "leave ip address and cookies for tracking and add the disclosures and website acknowledgement" and
  // "phone should be collected on all forms". These are the SHORT texts the banner (app/components/forms/ConsentBoxes.tsx
  // SiteConsentBanner) and every C15 form show; the long-form privacy notice is counsel's (lane 159L, platform_contract_templates
  // 'privacy_notice'). Each is a DRAFT, shown WITH the held label until a recorded approval of the exact version exists.
  // `{retention_days}` is filled from TRACKING_RAW_IDENTIFIER_RETENTION (below) — the number the code enforces, never a second one.
  // ONE TEXT PER NOTICE: the long forms are lane 159L's draft 04 (privacy notice) and draft 05 (cookie notice and preferences),
  // docs/legal/drafts/v2026-12-04 on the integration branch. These short lines must agree with them and never restate them; draft
  // 05's [[SESSION_IDENTIFIER_LIFETIME]] is SITE_VISITOR_ID_MAX_AGE_DAYS, and the raw-identifier window it should name is
  // TRACKING_RAW_IDENTIFIER_RETENTION (whole visit records are not swept yet — reported, not claimed).
  {
    key: 'website_acknowledgment', version: 'website-acknowledgment-2026-12-04.draft', status: 'draft_requires_approval', consentKind: 'site_privacy',
    purposes: ['notice'], channels: [], jurisdiction: 'US', locale: 'en-US',
    template: '{brand} uses what you type into its forms, and technical details about your visit such as your IP address, device type and cookies, to answer your requests and to keep the site working and secure. It may also count visits and tailor its follow-up to you; you choose whether it does, and you can change that choice at any time. A cookie choice, or a phone number you give, is never permission to call or text you for marketing. That only happens if you tick a separate box on a form.',
    evidence: ['§7 CCPA/CPRA notice at collection, 11 CCR § 7012(e) — VERIFIED', '11 CCR § 7025(b),(c)(1),(c)(3),(c)(6) opt-out preference signals — read on law.cornell.edu (a secondary publisher), retrieved 2026-12-04 — PARTIAL', '§7 TCPA PEWC, 47 CFR 64.1200(f)(9) — PARTIAL (read on a mirror)'],
    counselQuestions: ['Who is named as the business on a tenant\'s page — the tenant, the platform, or both — and must the banner say which?', 'Is a notice-and-choice banner (analytics and marketing on until the visitor turns them off) acceptable for US visitors, or does the owner want everything off until a choice is made?', 'Must the banner carry a "Do Not Sell or Share My Personal Information" link even though the product does not sell or share under the CCPA definitions?'],
  },
  // WAVE 159 RESUME (159E1, gate G159-14, OC-23): the banner's categories now carry the NAMES of lane 159L's draft 05 §3.1
  // (v2026-12-04-draft) — Strictly necessary, Functional, Analytics (including site-visit tracking), Visit linking — in that
  // order (clause map CM-05-06 had the store naming three). Each changed text is a NEW held version; the internal switch id
  // `marketing` (SITE_TRACKING_CATEGORIES, the stored cookie) is what "Visit linking" switches, unchanged.
  {
    key: 'cookie_category_necessary', version: 'cookie-necessary-2026-12-07.draft', status: 'draft_requires_approval', consentKind: 'site_privacy',
    purposes: ['site_operation'], channels: [], jurisdiction: 'US', locale: 'en-US',
    template: 'Strictly necessary: {brand} needs these for sign-in, security limits, sending the forms you fill in, and remembering this choice. They are always on.',
    evidence: ['wave 159 tracking inventory (lane 159E1 report)', 'lane 159L draft 05 §3.1 (v2026-12-04-draft) — the category names'],
    counselQuestions: ['Is the choice cookie itself (kept 180 days) correctly classed as necessary?'],
  },
  {
    key: 'cookie_category_functional', version: 'cookie-functional-2026-12-07.draft', status: 'draft_requires_approval', consentKind: 'site_privacy',
    purposes: ['site_operation'], channels: [], jurisdiction: 'US', locale: 'en-US',
    template: 'Functional: {brand} remembers which partner link brought you here, keeps one chat conversation together, and remembers that this browser already sent its form details so they are not sent twice.',
    evidence: ['lane 159L draft 05 §1 and §3.1 (v2026-12-04-draft) — the referral cookie, the chat visitor identifier and the identify marker'],
    counselQuestions: ['Functional has a switch on this site (on until the visitor turns it off; off in an opt-in region until chosen). The sent-once form marker lives in a tenant\'s own website storage, which this switch does not reach: must the text say so?'],
  },
  {
    key: 'cookie_category_analytics', version: 'cookie-analytics-2026-12-07.draft', status: 'draft_requires_approval', consentKind: 'site_privacy',
    purposes: ['site_analytics'], channels: [], jurisdiction: 'US', locale: 'en-US',
    template: 'Analytics, including site-visit tracking: {brand} counts page views and QR-code scans, with your device type and the site that sent you, to see what is useful. These counts do not keep your raw IP address.',
    evidence: ['wave 159 tracking inventory (lane 159E1 report)', 'wave 152 QR scan minimization (lib/marketing/tracked-qr.ts qrScanEvidence)', 'lane 159L draft 05 §3.1 (v2026-12-04-draft) — the category name'],
    counselQuestions: ['Does the Global Privacy Control signal have to switch first-party analytics off as well (the code does, as the conservative default)?'],
  },
  {
    key: 'cookie_category_marketing', version: 'cookie-visit-linking-2026-12-07.draft', status: 'draft_requires_approval', consentKind: 'site_privacy',
    purposes: ['personalization'], channels: [], jurisdiction: 'US', locale: 'en-US',
    template: 'Visit linking: {brand} recognizes you when you open a personal link or scan a QR code it sent you, and connects the pages you looked at to a form you fill in, so its follow-up fits. It never works out who you are from an IP address or a cookie alone, and it is never permission to call or text you.',
    evidence: ['docs/operations/WAVE157-VISITOR-IDENTITY-DECISION.md (first-party credentials only)', '11 CCR § 7025(c)(1) — PARTIAL (secondary publisher, retrieved 2026-12-04)', 'lane 159L draft 05 §3.1 and §3.4 (v2026-12-04-draft) — the category name; a cookie choice is not a calling or texting permission'],
    counselQuestions: ['Is recognizing a returning person from a link the business itself sent them "sharing" under any state act the owner\'s tenants operate in?'],
  },
  {
    // WAVE 159 ROUND Y (Y9, addendum §4: "cookie scope across external embeds"): what a choice made on this site reaches. The banner
    // shows it under the categories; siteAnalyticsMayLoad is the rule it describes (a framed widget counts only a choice made).
    key: 'cookie_embed_scope', version: 'cookie-embed-scope-2026-12-09.draft', status: 'draft_requires_approval', consentKind: 'site_privacy',
    purposes: ['notice'], channels: [], jurisdiction: 'US', locale: 'en-US',
    template: 'Where it applies: these choices are kept in this browser for this website. A {brand} chat or form placed inside another business\'s website shows no banner of its own; there it counts visits only if you already made a choice here, and the other website\'s own cookies are governed by that website. A cookie, a QR scan or an anonymous visit never tells {brand} who you are.',
    evidence: ['owner addendum 2026-12-09 §4 (cookie scope across external embeds; never equate a cookie, QR scan or anonymous visitor with identity)', 'lib/kernel/compliance/consent-component.ts siteAnalyticsMayLoad (the enforced rule)'],
    counselQuestions: ['Must an embedded widget on a third-party site show its own notice or choices before it sets any first-party storage?'],
  },
  {
    key: 'tracking_retention_notice', version: 'tracking-retention-2026-12-04.draft', status: 'draft_requires_approval', consentKind: 'site_privacy',
    purposes: ['notice'], channels: [], jurisdiction: 'US', locale: 'en-US',
    template: 'How long {brand} keeps it: a raw IP address or browser string recorded with a website chat, a QR scan or an email open is cleared after {retention_days} days. The IP address recorded when you give a consent is kept with that consent as proof of it.',
    evidence: ['lib/privacy/visitor-data-erasure.ts sweepTrackingIdentifierRetention (the enforced window)', 'directive Q17 (wave 159): keep legitimate IP / cookie tracking under an approved retention period'],
    counselQuestions: ['Is the default window right, and may a tenant set a shorter or longer one inside the bounds the code allows?', 'How long must consent evidence (with its IP address) be kept?'],
  },
  {
    key: 'gpc_signal_honored', version: 'gpc-honored-2026-12-07.draft', status: 'draft_requires_approval', consentKind: 'site_privacy',
    purposes: ['opt_out_signal'], channels: [], jurisdiction: 'US', locale: 'en-US',
    template: 'Your browser sent a Global Privacy Control signal, and {brand} honors it: analytics and visit linking are off for this browser unless you turn them on here.',
    evidence: ['11 CCR § 7025(c)(3),(c)(6) — PARTIAL (secondary publisher, retrieved 2026-12-04)', 'Global Privacy Control specification (privacycg.github.io/gpc-spec) — cited by lib/lead-intelligence/visitor-identity-resolver.ts'],
    counselQuestions: ['§ 7025(c)(3) lets a business ask a person who sent the signal to consent anyway — is the "turn them on here" control an acceptable way to ask?'],
  },
  {
    key: 'phone_field_note', version: 'phone-field-note-2026-12-04.draft', status: 'draft_requires_approval', consentKind: 'contact_opt_in',
    purposes: ['requested_information'], channels: [], jurisdiction: 'US', locale: 'en-US',
    template: 'Your phone number lets {brand} reply about this request. Giving it does not sign you up for marketing calls or texts; only the optional boxes you tick do that.',
    evidence: ['§7 TCPA PEWC, 47 CFR 64.1200(f)(9) — PARTIAL (read on a mirror)', 'owner ruling 2026-12-04: phone on every form, and a phone number is not permission to text or call'],
    counselQuestions: ['Does the required service box ("may contact me about my request by email, phone call or text message") need its own reference to automated technology for an informational text?'],
  },
  {
    // Wave 159 (159E1, from lane 159L's clause map CM-06-01): both chat widgets (app/widget/[brokerageSlug]/widget-chat-client.tsx,
    // app/embed/[publicId]/embed-widget.tsx) showed the assistant's chosen name and picture and never said it was automated. The
    // long-form AI disclosure is lane 159L's draft 06 (docs/legal/drafts/v2026-12-04 on the integration branch) — this is only the
    // short line shown when the chat opens, and it must agree with that draft, never restate it.
    key: 'ai_chat_assistant_disclosure', version: 'ai-chat-disclosure-2026-12-04.draft', status: 'draft_requires_approval', consentKind: 'site_privacy',
    purposes: ['ai_disclosure'], channels: [], jurisdiction: 'US', locale: 'en-US',
    template: 'This chat is answered by an automated assistant for {brand} that uses AI. It is not a person, and its answers can be wrong, so check anything important with {brand}.',
    evidence: ['wave 159 lane 159L clause map CM-06-01 (no automated-assistant disclosure in either chat widget)', 'California Business and Professions Code § 17941 (bot disclosure) — not re-fetched in this lane'],
    counselQuestions: ['Must the chat also say how to reach a person, and must the disclosure repeat whenever the visitor asks whether it is a person?'],
  },
  // ── WAVE 159 RESUME (159E1, gate G159-14, owner item 4) — WHO IS RESPONSIBLE FOR WHAT A FORM COLLECTS ─────────────────────
  // On a tenant's page the brokerage is the controller and the platform its processor; on the platform's own pages the platform
  // is the controller. The long forms are lane 159L's draft 04 §1.1 "Who is responsible" (tenant) and its platform part ("We are
  // the business for … visitors to our own website"), v2026-12-04-draft — these short lines must agree with them, never restate
  // them. `{platform}` is PLATFORM_CONTROLLER_NAME (the owner's spelling); the legal entity is draft 04's open
  // [[PLATFORM_LEGAL_ENTITY]], so the counsel question below stays open.
  {
    key: 'controller_statement_tenant', version: 'controller-tenant-2026-12-07.draft', status: 'draft_requires_approval', consentKind: 'site_privacy',
    purposes: ['notice'], channels: [], jurisdiction: 'US', locale: 'en-US',
    template: '{brand} is responsible for the information you give on this form (the controller). {platform} runs this website and its software for {brand} and handles your information only on {brand}\'s instructions (the processor).',
    evidence: ['lane 159L draft 04 §1.1 "Who is responsible" (v2026-12-04-draft)', 'owner directive G159-14 item 4 (2026-12-07): tenant site — brokerage controller, VIPAgents.ai processor'],
    counselQuestions: ['Is "controller" / "processor" the right pair of words for US visitors, or should the line say "business" / "service provider" (CCPA) as draft 04 does?', 'Must the platform be named by its legal entity ([[PLATFORM_LEGAL_ENTITY]], open in draft 04) rather than its product name?'],
  },
  {
    key: 'controller_statement_platform', version: 'controller-platform-2026-12-07.draft', status: 'draft_requires_approval', consentKind: 'site_privacy',
    purposes: ['notice'], channels: [], jurisdiction: 'US', locale: 'en-US',
    // {brand} here is the platform itself (rendered with PLATFORM_CONTROLLER_NAME): on its own pages the seller of record IS the platform.
    template: '{brand} is responsible for the information you give on this form (the controller). It uses it to answer you about {brand} and, only if you tick the box for it, to email you product news.',
    evidence: ['lane 159L draft 04, the platform part: "We are the business for … people who sign up or ask about the service, and visitors to our own website" (v2026-12-04-draft)', 'owner directive G159-14 item 4 (2026-12-07): platform site — VIPAgents.ai controller'],
    counselQuestions: ['Must the platform be named by its legal entity ([[PLATFORM_LEGAL_ENTITY]], open in draft 04) rather than its product name?'],
  },
  {
    key: 'controller_statement_site', version: 'controller-site-2026-12-07.draft', status: 'draft_requires_approval', consentKind: 'site_privacy',
    purposes: ['notice'], channels: [], jurisdiction: 'US', locale: 'en-US',
    // {brand} is the platform (the banner renders it with PLATFORM_CONTROLLER_NAME); every form names its own controller beside it.
    template: '{brand} runs this website. On a brokerage\'s or an agent\'s page, that brokerage is responsible for your information (the controller) and {brand} handles it for them (the processor). On {brand}\'s own pages, {brand} is responsible for it.',
    evidence: ['lane 159L draft 04 §1.1 and its platform part (v2026-12-04-draft)'],
    counselQuestions: ['The banner is shown on every page and cannot always name the brokerage of the page it sits on — is this general line enough beside the named line every form shows?'],
  },
  // ── WAVE 159 RESUME (159E1, gate G159-14, OC-22) — THE C15 SERVICE NOTICE ────────────────────────────────────────────────────
  // OC-22: "Never one bundled mandatory 'call, text and e-mail' box", and "no universal assumption that all consent requires a
  // checkbox". The c15:2026-11-01 service box was one required box naming email, phone call and text message. This NOTICE, not a
  // box, replaced it in c15:2026-12-07 (owner ruling, 2026-12-07: the structure ships now; the words stay pending counsel, so the
  // forms show it with the held label): submitting the form is the request, the reply uses the details given, and automated
  // calls and texts, and marketing, need the separate optional boxes. consentComponentWording renders THIS text — one text.
  {
    key: 'c15_service_notice_next', version: 'c15:2026-12-07.draft', status: 'draft_requires_approval', consentKind: 'contact_opt_in',
    purposes: ['requested_information'], channels: ['email', 'voice'], jurisdiction: 'US', locale: 'en-US',
    template: 'When you send this form, {brand} will reply about your request using the email address or phone number you gave. Giving a phone number does not sign you up for automated or prerecorded calls or texts, or for marketing; only the separate boxes below do that, and they are optional.',
    evidence: ['owner directive G159-14 / OC-22 (2026-12-07)', 'lane 159L draft 07 (v2026-12-04-draft) — messaging consent is a separate, optional box'],
    counselQuestions: ['Without a service box, may a person who left a phone number receive an automated informational text about the request they made (prior express consent), or only a call from a person?', 'Must consents collected under c15:2026-11-01 be collected again once the service box is retired?'],
  },
]

/**
 * The platform's own name in the controller lines (`{platform}`) — the owner's spelling in directive G159-14 item 4. The legal
 * entity that stands behind it is lane 159L's open [[PLATFORM_LEGAL_ENTITY]]; the lines stay held until counsel names it.
 */
export const PLATFORM_CONTROLLER_NAME = 'VIPAgents.ai'

/**
 * PURE — which controller line a form shows: the platform's own (its forms, or a form whose seller of record IS the platform —
 * "VIPAgents.ai" / the default product name "VIP Agents"), otherwise the tenant line naming the brokerage as controller and the
 * platform as its processor.
 */
export function controllerStatementKey(brandName: string | null | undefined): 'controller_statement_platform' | 'controller_statement_tenant' {
  const norm = String(brandName ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
  return norm === 'vipagentsai' || norm === 'vipagents' ? 'controller_statement_platform' : 'controller_statement_tenant'
}

/** PURE — one entry by key (null = not in the store, which a surface must treat as held). */
export function consentWordingEntry(key: string): ConsentWordingEntry | null {
  return CONSENT_WORDING_STORE.find((e) => e.key === key) ?? null
}

/** PURE — the text of a draft for a brand (the seller of record). Placeholders other than {brand} stay as written. */
export function renderConsentWording(entry: ConsentWordingEntry, brandName: string | null | undefined): string | null {
  return entry.template === null ? null : entry.template.split('{brand}').join(cleanBrand(brandName))
}

/** An approval row as the m1291 template read returns it (platform_contract_templates). */
export interface ConsentWordingApprovalRow {
  name: string | null
  version_label: string | null
  content_sha256: string | null
  approval_status: string | null
  is_active: boolean | null
  approved_by: string | null
  approved_at?: string | null
}

export type ConsentWordingActivation =
  | { state: 'active'; key: string; version: string; approvedBy: string; approvedAt: string | null }
  | { state: 'held'; key: string; version: string | null; label: typeof CONSENT_WORDING_HELD_LABEL; reason: string }
  | { state: 'live_predates_store' | 'provider_verbatim'; key: string; version: string }

/** PURE — the exact text an approval's hash covers: every sentence this version may say, the voicemail words included
 *  (wave 160 LP1 — a hash of `template` alone could never approve them). */
export function consentWordingApprovalText(entry: ConsentWordingEntry): string | null {
  if (entry.template === null) return null
  return entry.voicemailTemplate ? `${entry.template}\n${entry.voicemailTemplate}` : entry.template
}

/**
 * PURE — is THIS version of THIS wording active? Only a recorded approval of the exact text: approved, active, a named approver,
 * the same version label, and the sha-256 of the stored template (computed by the caller — this module stays client-safe). A
 * near-miss (another version, a changed sentence, no approver) is HELD and says why. Nothing a model writes can satisfy it: the
 * approval row is the owner's.
 */
export function consentWordingActivation(entry: ConsentWordingEntry | null, approvals: readonly ConsentWordingApprovalRow[], sha256: (text: string) => string): ConsentWordingActivation {
  if (!entry) return { state: 'held', key: '(unknown)', version: null, label: CONSENT_WORDING_HELD_LABEL, reason: 'This wording is not in the consent-wording store.' }
  if (entry.status === 'live_predates_store' || entry.status === 'provider_verbatim') return { state: entry.status, key: entry.key, version: entry.version }
  if (entry.template === null) return { state: 'held', key: entry.key, version: entry.version, label: CONSENT_WORDING_HELD_LABEL, reason: `The text lives at ${entry.source ?? 'its source'} and carries its own approval state there.` }
  const want = sha256(consentWordingApprovalText(entry)!)
  const mine = approvals.filter((a) => a.name === entry.key)
  if (mine.length === 0) return { state: 'held', key: entry.key, version: entry.version, label: CONSENT_WORDING_HELD_LABEL, reason: 'VIPAgents.ai has not recorded its approval of this wording.' }
  const exact = mine.find((a) => a.version_label === entry.version && a.content_sha256 === want)
  if (!exact) return { state: 'held', key: entry.key, version: entry.version, label: CONSENT_WORDING_HELD_LABEL, reason: 'An approval is on record, but not of this exact version and text — a changed sentence needs its own approval.' }
  if (exact.approval_status !== 'approved' || exact.is_active !== true) return { state: 'held', key: entry.key, version: entry.version, label: CONSENT_WORDING_HELD_LABEL, reason: 'The recorded approval of this version is not approved and active.' }
  if (!exact.approved_by) return { state: 'held', key: entry.key, version: entry.version, label: CONSENT_WORDING_HELD_LABEL, reason: 'The recorded approval names no approver.' }
  return { state: 'active', key: entry.key, version: entry.version, approvedBy: exact.approved_by, approvedAt: exact.approved_at ?? null }
}

/**
 * WHAT EACH DOOR COLLECTS AND WHY — the facts a notice at collection is built from, per C15 door. Categories are the fields the
 * door's form asks for; purposes are the door's service (CONSENT_DOOR_SERVICE) plus the optional marketing it offers. Retention
 * and sale/sharing are NOT KNOWN to the product and are left as the questions they are (notice_at_collection counselQuestions).
 */
export const CONSENT_DOOR_COLLECTS: Readonly<Record<ConsentDoorKey, readonly string[]>> = {
  web_form: ['name', 'email', 'phone', 'your message'],
  lead_magnet: ['name', 'email', 'phone'],
  qr_landing: ['name', 'email', 'phone'],
  embed_widget: ['name', 'email', 'phone', 'your question'],
  chat_widget: ['name', 'email', 'phone', 'the chat conversation'],
  home_value: ['name', 'email', 'phone', 'the property address'],
  showing_request: ['name', 'email', 'phone', 'the home and time you asked for'],
  listing_inquiry: ['name', 'email', 'phone', 'the property you asked about'],
  agent_profile: ['name', 'email', 'phone', 'your message'],
  open_house_kiosk: ['name', 'email', 'phone', 'your answers at the open house'],
  event_registration: ['name', 'email', 'phone'],
  platform_inquiry: ['name', 'work email', 'phone', 'company'],
}

/** The public page every consent component links to: the privacy notice (or its honest pending state) and the request form. */
export const PRIVACY_NOTICE_HREF = '/privacy/request#notice'
/**
 * WAVE 159 (lane 159I, from 159L): a person a brokerage is RECRUITING is a business prospect, not a consumer — the consumer notice
 * does not describe them. The same page, opened on the recruiting notice (approved text, or its honest pending state).
 */
export const RECRUITING_PRIVACY_NOTICE_HREF = '/privacy/request?notice=recruiting#recruiting-notice'

// ─── WAVE 159 (lane 159E1) — THE SITE'S COOKIE / TRACKING CHOICES, AS PURE DATA ─────────────────────────────────────────────
//
// OWNER (2026-12-04): "leave ip address and cookies for tracking and add the disclosures and website acknowledgement." The
// first-party tracking STAYS. What this adds is the person's choice over it, decided in ONE pure function that both the banner
// (browser) and the server writers (app/api/qr/scan) call, so the page a visitor clicked and the row a server writes cannot
// disagree about what that visitor chose.
//
// THE THREE CATEGORIES (what each one switches in THIS product — the inventory, never a tool we do not run):
//   necessary  — sign-in session, security / rate limits, form submission, this choice cookie. Always on.
//   analytics  — Vercel Web Analytics page views (app/layout.tsx via the banner) and the QR scan's DEVICE signal (coarse device
//                class, referring host, the per-code-per-day visitor key). Off → a scan is still COUNTED, with none of those.
//   marketing  — recognizing a person from a link or code the business sent them (a personal QR grant, a 1:1 mailing) and
//                tailoring follow-up to it. Off → every scan stays anonymous.
//
// THE DEFAULTS — ENGINEERING DEFAULT, PENDING COUNSEL (website_acknowledgment counselQuestions):
//   · a stored choice wins (a decline is never forgotten when the wording version changes — the banner only asks again);
//   · Global Privacy Control (`Sec-GPC: 1` / navigator.globalPrivacyControl) switches analytics AND marketing off, and a choice made
//     BEFORE the signal does not override it; a choice made WHILE the signal was on (the banner showed the signal-honored notice)
//     does — 11 CCR § 7025(c)(3) lets a business ask (retrieved 2026-12-04, secondary publisher);
//   · no choice, a browser in an opt-in region (a European time zone — a coarse, IP-free heuristic): everything off until chosen;
//   · no choice otherwise: notice-and-choice — on, with the banner shown until the visitor acknowledges or chooses.

export const SITE_TRACKING_CATEGORIES = ['necessary', 'functional', 'analytics', 'marketing'] as const
export type SiteTrackingCategory = (typeof SITE_TRACKING_CATEGORIES)[number]

/** The store key of each category's short text (the banner renders it; the store holds it once). */
export const SITE_TRACKING_CATEGORY_WORDING: Readonly<Record<SiteTrackingCategory, string>> = {
  necessary: 'cookie_category_necessary',
  functional: 'cookie_category_functional',
  analytics: 'cookie_category_analytics',
  marketing: 'cookie_category_marketing',
}

/**
 * WAVE 159 RESUME (159E1, gate G159-14, OC-23): the categories the banner SHOWS, in the order and under the names of lane 159L's
 * draft 05 §3.1 — each text begins with its category name. `switchId` is the stored switch it turns (null = stated, no switch:
 * Strictly necessary is always on and carries no switch). Wave 160 LP2: Functional has its switch — off means the partner-link
 * cookie is not set or used and the chat keeps no identifier in this browser.
 */
export const SITE_NOTICE_CATEGORIES: ReadonlyArray<{ wording: string; switchId: SiteTrackingCategory | null }> = [
  { wording: SITE_TRACKING_CATEGORY_WORDING.necessary, switchId: null },
  { wording: SITE_TRACKING_CATEGORY_WORDING.functional, switchId: 'functional' },
  { wording: SITE_TRACKING_CATEGORY_WORDING.analytics, switchId: 'analytics' },
  { wording: SITE_TRACKING_CATEGORY_WORDING.marketing, switchId: 'marketing' },
]

/** The first-party cookie that holds the choice on the visitor's own device (no server copy for an anonymous visitor). */
export const SITE_CHOICES_COOKIE = 'vip_privacy_choices'
export const SITE_CHOICES_MAX_AGE_DAYS = 180
/** Any page reopens the banner's choices with a link to this hash (the privacy page and footers link it — lane 159L). */
export const SITE_CHOICES_HASH = '#cookie-choices'

/** The version a choice is recorded against — the acknowledgment text's own version (a new text asks again). */
export function siteAcknowledgmentVersion(): string {
  return consentWordingEntry('website_acknowledgment')?.version ?? 'website-acknowledgment-unversioned'
}

/**
 * HOW LONG a raw network identifier (IP address, full browser string, fingerprint) may sit on a TRACKING row before the sweep
 * clears it (lib/privacy/visitor-data-erasure.ts sweepTrackingIdentifierRetention). A tenant may set its own window inside the
 * bounds (brokerage_settings.settings.privacy.tracking_identifier_retention_days); anything outside is clamped. Consent and
 * legal evidence rows are NOT tracking rows and are never swept (their IP is the proof of the consent). ENGINEERING DEFAULT —
 * PENDING COUNSEL (tracking_retention_notice counselQuestions; directive Q17).
 */
export const TRACKING_RAW_IDENTIFIER_RETENTION = { defaultDays: 30, minDays: 7, maxDays: 90 } as const

/**
 * HOW LONG the site-visit identifier the brokerage's installed snippet keeps in that site's own storage (`_vip`,
 * app/dashboard/admin/visitor-tracking/page.tsx) lives before the snippet draws a new one. Before wave 159 it was drawn once and
 * kept forever (lane 159L, draft 05 §5 item 2). The stored value now carries the day it was drawn; an older, undated or
 * future-dated value is replaced. ENGINEERING DEFAULT — PENDING COUNSEL (the draft's SESSION_IDENTIFIER_LIFETIME is open).
 */
export const SITE_VISITOR_ID_MAX_AGE_DAYS = 90

/** PURE — the window a tenant setting asks for, clamped to the bounds; a missing / non-numeric value is the default. */
export function trackingRetentionDays(requested: unknown): number {
  const n = typeof requested === 'number' ? requested : typeof requested === 'string' && requested.trim() ? Number(requested) : NaN
  if (!Number.isFinite(n)) return TRACKING_RAW_IDENTIFIER_RETENTION.defaultDays
  return Math.min(TRACKING_RAW_IDENTIFIER_RETENTION.maxDays, Math.max(TRACKING_RAW_IDENTIFIER_RETENTION.minDays, Math.round(n)))
}

export interface StoredSiteChoices {
  /** The acknowledgment version the person saw when they chose. */
  ackVersion: string
  analytics: boolean
  marketing: boolean
  /** Absent on a choice stored before the switch existed (and read as on). */
  functional?: boolean
  /** True when the choice was made while the browser sent Global Privacy Control (the person saw the signal-honored notice). */
  gpcSeen: boolean
  chosenAtMs: number
}

/** PURE — the cookie value for a choice (URL-safe; nothing personal in it). */
export function serializeSiteChoices(c: StoredSiteChoices): string {
  return encodeURIComponent(['v1', c.ackVersion, c.analytics ? 'a1' : 'a0', c.marketing ? 'm1' : 'm0', c.gpcSeen ? 'g1' : 'g0', String(Math.floor(c.chosenAtMs / 1000)), c.functional === false ? 'f0' : 'f1'].join('|'))
}

/** PURE — strict parse. Anything that is not exactly the shape is NULL (no choice), never a guessed "yes". */
function parseSiteChoices(raw: string | null | undefined): StoredSiteChoices | null {
  if (!raw || typeof raw !== 'string' || raw.length > 300) return null
  let text: string
  try { text = decodeURIComponent(raw) } catch { return null }
  const p = text.split('|')
  if ((p.length !== 6 && p.length !== 7) || p[0] !== 'v1' || !/^[a-z0-9.-]{1,80}$/.test(p[1])) return null
  if (!/^a[01]$/.test(p[2]) || !/^m[01]$/.test(p[3]) || !/^g[01]$/.test(p[4]) || !/^\d{9,11}$/.test(p[5])) return null
  if (p.length === 7 && !/^f[01]$/.test(p[6])) return null
  // A choice stored before Functional had its own switch carries no f flag. Necessary-only then (a0, m0) stays off (r8).
  return { ackVersion: p[1], functional: p[6] ? p[6] !== 'f0' : p[2] === 'a1' || p[3] === 'm1', analytics: p[2] === 'a1', marketing: p[3] === 'm1', gpcSeen: p[4] === 'g1', chosenAtMs: Number(p[5]) * 1000 }
}

/** PURE — this cookie's value out of a `Cookie` header / `document.cookie` string (null when absent). */
export function siteChoicesFromCookieHeader(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null
  for (const part of cookieHeader.split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === SITE_CHOICES_COOKIE) return part.slice(i + 1).trim() || null
  }
  return null
}

/** The EU / EEA, the United Kingdom, Switzerland and their territories, as ISO 3166-1 alpha-2. */
const OPT_IN_COUNTRIES = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GB UK CH AX GF GP MQ RE YT MF GI GG JE IM'.split(' '))
/** PURE — the same question at a server door, from the hosting platform's country header (x-vercel-ip-country; no address is
 *  read or kept). An unknown region counts as opt-in: Functional stays off until the visitor chooses (wave 160 LP2 r8). */
export function isOptInRegionCountry(country: string | null | undefined): boolean {
  const c = String(country ?? '').trim().toUpperCase()
  return !/^[A-Z]{2}$/.test(c) || c === 'XX' || OPT_IN_COUNTRIES.has(c)
}

/** PURE — a coarse, IP-free opt-in-region heuristic from the browser's own time zone (Europe / UK / EU Atlantic islands). */
export function isOptInRegionTimeZone(timeZone: string | null | undefined): boolean {
  const tz = String(timeZone ?? '')
  return /^Europe\//.test(tz) || /^Atlantic\/(Reykjavik|Canary|Madeira|Azores|Faroe|Faeroe)$/.test(tz)
}

export type SiteChoiceBasis = 'chosen' | 'chosen_over_gpc' | 'gpc' | 'opt_in_region_default' | 'notice_default'

export interface SiteTrackingChoices {
  necessary: true
  functional: boolean
  analytics: boolean
  marketing: boolean
  basis: SiteChoiceBasis
  /** The browser sent Global Privacy Control on this request / page. */
  gpc: boolean
  /** The banner should be shown: no choice yet, an older wording, or a signal that now overrides an earlier "yes". */
  needsAcknowledgment: boolean
  stored: StoredSiteChoices | null
}

/** PURE — THE decision. Same inputs → same answer on the banner and on every server writer. */
export function siteTrackingChoices(input: { cookieValue?: string | null; gpc: boolean; optInRegion?: boolean }): SiteTrackingChoices {
  const stored = parseSiteChoices(input.cookieValue ?? null)
  const gpc = input.gpc === true
  if (stored) {
    const current = stored.ackVersion === siteAcknowledgmentVersion()
    if (gpc && !stored.gpcSeen) {
      return { necessary: true, functional: stored.functional !== false, analytics: false, marketing: false, basis: 'gpc', gpc, needsAcknowledgment: !current || stored.analytics || stored.marketing, stored }
    }
    return { necessary: true, functional: stored.functional !== false, analytics: stored.analytics, marketing: stored.marketing, basis: gpc ? 'chosen_over_gpc' : 'chosen', gpc, needsAcknowledgment: !current, stored }
  }
  if (gpc) return { necessary: true, functional: true, analytics: false, marketing: false, basis: 'gpc', gpc, needsAcknowledgment: true, stored: null }
  if (input.optInRegion === true) return { necessary: true, functional: false, analytics: false, marketing: false, basis: 'opt_in_region_default', gpc, needsAcknowledgment: true, stored: null }
  return { necessary: true, functional: true, analytics: true, marketing: true, basis: 'notice_default', gpc, needsAcknowledgment: true, stored: null }
}

/**
 * PURE — may the page load its analytics script? Only while analytics is on — and, inside a frame (an embedded widget on another
 * site, where this banner is never shown), only on a choice the visitor actually made: a default nobody saw is not a choice.
 */
export function siteAnalyticsMayLoad(choices: SiteTrackingChoices | null, framed: boolean): boolean {
  if (!choices || !choices.analytics) return false
  return !framed || choices.basis === 'chosen' || choices.basis === 'chosen_over_gpc'
}

/** PURE — a site wording (the store's text) with its brand and the enforced retention window filled in; null = not a text entry. */
export function renderSiteWording(key: string, input: { brandName?: string | null; retentionDays?: number }): { key: string; version: string; text: string; held: boolean } | null {
  const entry = consentWordingEntry(key)
  if (!entry) return null
  const text = renderConsentWording(entry, input.brandName)
  if (text === null) return null
  return {
    key: entry.key,
    version: entry.version,
    text: text.split('{retention_days}').join(String(input.retentionDays ?? TRACKING_RAW_IDENTIFIER_RETENTION.defaultDays)).split('{platform}').join(PLATFORM_CONTROLLER_NAME),
    // A browser surface cannot read the approval row, so a draft reads HELD there until an approved version is wired in.
    held: entry.status === 'draft_requires_approval',
  }
}

// ─── WAVE 159 (lane 159E1) — THE PHONE FIELD EVERY CAPTURE FORM CARRIES ─────────────────────────────────────────────────────
// OWNER (2026-12-04): "phone should be collected on all forms." A phone number is collected, validated and OPTIONAL unless the
// form's own service needs it — and it is NEVER consent: only a ticked, unchecked-by-default C15 marketing box is (the
// phone_field_note says so beside every C15 form). Not on unsubscribe, privacy-rights or complaint forms as a requirement.

/** The submission key every capture door reads a phone number from (lib/kernel/lead-magnets.ts captureFormSubmission: data.phone). */
export const PHONE_FIELD_KEY = 'phone'

/** PURE — does a configured form already ask for a phone number (a `tel` field, or a field named like one)? */
export function formHasPhoneField(fields: ReadonlyArray<{ type?: string | null; key?: string | null; name?: string | null }>): boolean {
  return fields.some((f) => f?.type === 'tel' || /^(phone|phone_number|mobile|mobile_phone|cell|cell_phone)$/i.test(String(f?.key ?? f?.name ?? '')))
}

/**
 * PURE — reasonable validation of an OPTIONAL phone entry. Empty is fine (optional). Otherwise a US number of 10 digits (an
 * optional leading 1, an area code that does not start with 0 or 1) or an international number written with + and 8–15 digits.
 * Returns the plain-English problem, or null when the entry is acceptable.
 */
export function phoneFieldProblem(raw: string | null | undefined): string | null {
  const v = String(raw ?? '').trim()
  if (!v) return null
  if (!/^[0-9+().\-\s]+$/.test(v) || v.indexOf('+') > 0) return 'Use digits only in the phone number, for example 305 555 0123.'
  const digits = v.replace(/\D/g, '')
  if (v.startsWith('+')) return digits.length >= 8 && digits.length <= 15 && !digits.startsWith('0') ? null : 'That international number looks incomplete — include the country code after the +.'
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  if (national.length !== 10) return 'That phone number looks incomplete — use 10 digits, for example 305 555 0123.'
  if (/^[01]/.test(national)) return 'That area code is not valid — check the first three digits.'
  return null
}

// ─── WAVE 159 ROUND Y (lane Y9) — THE PLATFORM'S OWN FORMS NAME THE PLATFORM, NEVER A TENANT ──────────────────────────────────
// The platform's hand-raise forms (/get-started, /demo) render the same two boxes under the platform_inquiry door, naming the
// platform company. What a person ticks there is the PLATFORM's permission, recorded on the platform prospect row — it never
// becomes a tenant's consent, and a tenant form's consent never becomes the platform's (addendum §4: "Never substitute one
// sender's permission for another's").

export interface PlatformCommunicationChoice {
  box: 'box_a' | 'box_b'
  given: boolean
  sender: string
  text: string
  textVersion: string
  channels: Array<'email' | 'sms' | 'voice'>
  purpose: 'service_updates' | 'platform_marketing_calls_texts'
  evidence: Record<string, unknown>
}

/**
 * PURE — the platform form's Box A / Box B as the server re-renders them (sender = PLATFORM_CONTROLLER_NAME, words from the door
 * key and the version the page showed). A submission that is not the platform door, or that rendered another sender, records
 * NOTHING and says why. A box with no method behind it (Box B with no phone) records nothing.
 */
export function platformCommunicationChoices(raw: unknown, provided: { email: boolean; phone: string | null }):
  { ok: true; choices: PlatformCommunicationChoice[] } | { ok: false; reason: string } {
  const sub = parseConsentSubmission(raw)
  if (!sub) return { ok: false, reason: 'no consent choices were sent with this form' }
  if (sub.door !== 'platform_inquiry') return { ok: false, reason: `these choices were made on another form (${sub.door}), not the platform's own` }
  if (sub.rendered_brand !== cleanBrand(PLATFORM_CONTROLLER_NAME)) return { ok: false, reason: 'the page named another business as the sender — a permission given to one business is never recorded for another' }
  const w = consentComponentWording({ door: 'platform_inquiry', brandName: PLATFORM_CONTROLLER_NAME, version: sub.version })
  if (w.boxA === null) return { ok: false, reason: 'this version of the form had no communication boxes' }
  const v = `${w.version}:${w.door}`
  const hasPhone = !!String(provided.phone ?? '').replace(/\D/g, '')
  const out: PlatformCommunicationChoice[] = []
  if (provided.email || hasPhone) {
    out.push({ box: 'box_a', given: sub.service_updates === true, sender: w.brandName, text: w.boxA, textVersion: v,
      channels: [...(provided.email ? ['email' as const] : []), ...(hasPhone ? ['sms' as const, 'voice' as const] : [])], purpose: 'service_updates', evidence: consentTickEvidence(sub, 'box_a') })
  }
  if (hasPhone) {
    out.push({ box: 'box_b', given: sub.marketing.sms === true && sub.marketing.voice === true, sender: w.brandName, text: `${w.marketingLead} ${w.marketing.sms} ${w.footer}`, textVersion: v,
      channels: ['sms', 'voice'], purpose: 'platform_marketing_calls_texts', evidence: consentTickEvidence(sub, 'box_b') })
  }
  return { ok: true, choices: out }
}
