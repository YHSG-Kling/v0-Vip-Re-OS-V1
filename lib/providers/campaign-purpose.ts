// lib/providers/campaign-purpose.ts — THE typed campaign purposes (WAVE 158, lane 158I). PURE: no server-only import, so any
// reader (the review engine, the alert notifier, the post-close conductor, a simulator) consults the ONE rule without loading the
// egress gate. lib/providers/dispatch.ts imports it and re-exports every name, so the gate and its importers read the same object.

import type { ConsentPurpose } from "@/lib/kernel/compliance/require-contact-consent"

// ─── CAMPAIGN PURPOSE — the typed refinement of `campaign` (WAVE 158, lane 158I) ─────────────────────────────────────────────
//
// OWNER RULING (2026-12-03, verbatim): "lifetime touchpoints, review requests, property alerts need to be campaign purpose. any
// of these does not need counsel." Decisions W158-11 (distinct typed purposes in the EXISTING grammar — lib/providers/dispatch.ts
// ChannelPurpose is that grammar; a campaign purpose refines `campaign`, it is not a second list) and W158-12 (no blanket counsel gate for an
// ordinary campaign purpose). Before this, each of these senders carried a "(PENDING COUNSEL)" classification label and a
// hand-picked purpose: the review ask was `update` by email and `campaign` by text, the lifetime touch the same, and the property
// alert `update` by text and, by email, an inferred `conversation` (no unsubscribe footer). Now every one of them states its
// campaign purpose and the rule below decides the channel purpose and the consent purpose for every channel alike.
//
// WHAT STAYS (nothing here loosens a gate): consent (the campaign-text consent-purpose gate asks the rule's consentPurpose),
// suppression / DNC / opt-out, the TCPA rules of the channel, quiet hours, de-confliction, fair housing (contentSafetyBackstop) and
// the autonomy gate. The model drafts; it certifies nothing. `counselHold: false` is the ruling recorded as data, so a reader can
// prove no counsel step sits on these three purposes.

/** THE campaign purposes (one spelling each, CLAUDE.md §6). */
export const CAMPAIGN_PURPOSES = ["lifetime_touchpoint", "review_request", "property_alert"] as const
export type CampaignPurpose = (typeof CAMPAIGN_PURPOSES)[number]
const CAMPAIGN_PURPOSE_SET: ReadonlySet<string> = new Set(CAMPAIGN_PURPOSES)

export interface CampaignPurposeRule {
  /** Every campaign purpose is a campaign: promotional consent, never a representation agreement standing in for it. */
  channelPurpose: "campaign"
  /** The consent purpose (require-contact-consent.ts CONSENT_PURPOSES) the campaign-text gate asks about. */
  consentPurpose: ConsentPurpose
  /** The ONE existing manager accountable for sending it (W158-16). */
  manager: "sphere_of_influence" | "shopping_agent"
  /** The systemSource spellings its senders already pass (the ledger's REASON_CODE_MAP keys them). */
  systemSources: readonly string[]
  /** The evidence that must exist before it may go — an event with evidence, never a timer alone. */
  trigger: string
  /** Who receives it. */
  recipient: string
  /** The measurable terminal outcomes a send of this purpose settles to. */
  terminalOutcomes: readonly string[]
  /** W158-12: no counsel step on this purpose. Consent, suppression, TCPA and fair housing still apply. */
  counselHold: false
  /** A reply from the person ends the automated series for this purpose: a person answers, the schedule does not continue. */
  stopsOnReply: boolean
}

export const CAMPAIGN_PURPOSE_RULES: Readonly<Record<CampaignPurpose, CampaignPurposeRule>> = Object.freeze({
  lifetime_touchpoint: {
    channelPurpose: "campaign", consentPurpose: "real_estate_services", manager: "sphere_of_influence",
    systemSources: ["lifetime_touchpoints", "thank_you_note"],
    trigger: "a VERIFIED closing (transactions.status closed or funded) this person was a client on, then a moment the tenant's followup_policy opens (home anniversary, post-close guide)",
    recipient: "the agent's past client on that closing",
    terminalOutcomes: ["sent", "pending_review", "skipped"],
    counselHold: false, stopsOnReply: true,
  },
  review_request: {
    channelPurpose: "campaign", consentPurpose: "real_estate_services", manager: "sphere_of_influence",
    systemSources: ["review_request", "review_automation"],
    trigger: "a VERIFIED closing (closed or funded, with a close date) plus the tenant's review_request_delay_days",
    recipient: "the agent's client(s) on that closing (seller side, buyer side, or both on a dual)",
    terminalOutcomes: ["sent", "staged", "skipped"],
    counselHold: false, stopsOnReply: true,
  },
  property_alert: {
    channelPurpose: "campaign", consentPurpose: "listing_alerts", manager: "shopping_agent",
    systemSources: ["property_alert", "property_alerts"],
    trigger: "the buyer's OWN saved search (an active property_alerts row) and a listing CONFIRMED current (lib/property-alerts/alert-matcher.ts confirmedCurrentListing) that is new or repriced for this buyer",
    recipient: "the buyer who saved the search",
    terminalOutcomes: ["sent", "no_match", "refused"],
    counselHold: false, stopsOnReply: false,
  },
})

/** PURE — the campaign purpose a send serves: the caller's stated one, else the one its systemSource names, else none. */
export function campaignPurposeFor(p: { campaignPurpose?: string | null; systemSource?: string | null }): CampaignPurpose | null {
  if (p.campaignPurpose && CAMPAIGN_PURPOSE_SET.has(p.campaignPurpose)) return p.campaignPurpose as CampaignPurpose
  const src = p.systemSource ?? ""
  for (const purpose of CAMPAIGN_PURPOSES) if (CAMPAIGN_PURPOSE_RULES[purpose].systemSources.includes(src)) return purpose
  return null
}

/**
 * PURE — T42: may an AUTOMATED send of this purpose continue the series? Not when the person replied after the series' last
 * send (or, before any send, after the series opened): a reply is answered by a person, never by the next scheduled touch. A
 * human-approved send is the person's own answer and is never held here. Returns the plain reason, or null to proceed.
 */
export function campaignPurposeReplyHold(a: { purpose: CampaignPurpose; lastInboundAt: string | null; seriesSince: string | null; humanApproved?: boolean }): string | null {
  if (a.humanApproved === true || !CAMPAIGN_PURPOSE_RULES[a.purpose].stopsOnReply || !a.lastInboundAt) return null
  const inbound = Date.parse(a.lastInboundAt)
  if (!Number.isFinite(inbound)) return null
  const since = a.seriesSince ? Date.parse(a.seriesSince) : Number.NEGATIVE_INFINITY
  if (Number.isFinite(since) && inbound <= since) return null
  return "the person replied — a person answers them; the automated series does not send another scheduled touch"
}

// ─── PRIMARY PURPOSE OF AN EMAIL — commercial or transactional (WAVE 159, lane 159E2) ─────────────────────────────────────────
//
// THE LAW THIS ENCODES (FTC, "CAN-SPAM Act: A Compliance Guide for Business", retrieved 2026-12-04; 16 CFR 316.3): a message is
// judged by its PRIMARY PURPOSE. A commercial message carries a working opt-out, the sender's identity and a valid physical
// postal address, and an opt-out is honoured within 10 business days. A transactional or relationship message (the five
// categories of 15 U.S.C. 7702(17), TRANSACTIONAL_BASES below) is exempt from the opt-out — a person who unsubscribed from
// marketing still receives the closing notice on their own deal. "When an email contains both kinds of content, the primary
// purpose of the message is the deciding factor": a transaction update that carries a promotional block is marketing.
//
// WHAT WAS WRONG AT BASE (55dac3d38): the email's purpose was a string inference (`systemSource.includes("campaign")`), so
//   · a newsletter sent with no stated purpose, every workflow-sequence drip ("sequence") and an unstated "newsletter" send were
//     `conversation` — and an address-only newsletter (no contact row) carried NO footer and NO List-Unsubscribe header at all;
//   · "transactional" was whatever a caller wrote, and was suppressed by a marketing unsubscribe exactly like a newsletter;
//   · nothing said WHY a transactional send was transactional, so a promo dressed as a transaction notice went footer-less.
// Now: ONE pure classifier (classifyEmailPrimaryPurpose) the dispatcher asks before every email. A transactional claim is
// VERIFIED only when its systemSource is registered below with the statutory basis it rests on; an unregistered claim keeps the
// base behaviour (no footer, and a marketing opt-out still binds — it is never handed the exemption it did not prove).

/** The five statutory transactional / relationship categories (15 U.S.C. 7702(17)(A)(i)–(v)). One spelling each (§6). */
export const TRANSACTIONAL_BASES = [
  "complete_agreed_transaction",   // (i) facilitate, complete or confirm a transaction the recipient already agreed to
  "safety_or_security",            // (ii) warranty, recall, safety or security information about a product or service used
  "account_or_relationship_notice",// (iii) change in terms / status of an account, subscription or ongoing relationship
  "employment_relationship",       // (iv) employment relationship or related benefit plan
  "deliver_agreed_goods",          // (v) deliver goods or services the recipient is entitled to under an agreed transaction
] as const
export type TransactionalBasis = (typeof TRANSACTIONAL_BASES)[number]

/** Plain-English label per basis — what a person reading the ledger or an approval card sees (never the key). */
export const TRANSACTIONAL_BASIS_LABEL: Readonly<Record<TransactionalBasis, string>> = Object.freeze({
  complete_agreed_transaction: "completes or confirms a transaction the person already agreed to",
  safety_or_security: "safety or security information about a service the person uses",
  account_or_relationship_notice: "a change to an account or ongoing relationship the person has",
  employment_relationship: "about the person's employment or benefits",
  deliver_agreed_goods: "delivers something the person asked for or is entitled to",
})

/**
 * THE REGISTRY OF VERIFIED TRANSACTIONAL EMAIL SOURCES — systemSource → the statutory basis it rests on. A sender that states
 * `channelPurpose: "transactional"` AND appears here is exempt from a marketing unsubscribe; one that is not here is not.
 * Adding a row is a compliance decision: name the basis, and keep the message's primary content that kind.
 */
export const TRANSACTIONAL_EMAIL_SOURCES: Readonly<Record<string, TransactionalBasis>> = Object.freeze({
  transaction_parties_notice: "complete_agreed_transaction",
  transaction_communication: "complete_agreed_transaction",
  outside_offer_loop: "complete_agreed_transaction",
  cooperating_agent_copy_transactional: "complete_agreed_transaction",
  listing_appointment: "complete_agreed_transaction",
  demo_appointment: "complete_agreed_transaction",
  event_registration: "complete_agreed_transaction",
  open_house_weather_alert: "safety_or_security",
  vendor_booking: "complete_agreed_transaction",
  vendor_booking_confirmation: "complete_agreed_transaction",
  vendor_service_reminder: "deliver_agreed_goods",
  vendor_assignment: "complete_agreed_transaction",
  vendor_charge: "account_or_relationship_notice",
  vendor_client_invoice: "complete_agreed_transaction",
  vendor_w9_reminder: "account_or_relationship_notice",
  vendor_deal_issue_notify: "complete_agreed_transaction",
  vendor_cda_delivery: "complete_agreed_transaction",
  lender_status_request: "complete_agreed_transaction",
  billing_lifecycle: "account_or_relationship_notice",
  platform_prospect_signup_link: "deliver_agreed_goods",
  platform_prospect_activation_checkout: "complete_agreed_transaction",
  home_value_report: "deliver_agreed_goods",
  lead_magnet_notify: "deliver_agreed_goods",
  lead_magnet_delivery: "deliver_agreed_goods",
})

/**
 * Senders whose PRIMARY purpose is commercial whatever they state (or fail to state): a newsletter, a drip / workflow sequence, a
 * bulk campaign, a pre-listing drip (an email preset is NOT here: it states its own purpose, default `campaign`), an open-house invitation, a ghost re-engagement, an AI-ISA outreach. Each was `conversation`
 * (or unstated) somewhere at base; each now carries the full marketing footer or does not go.
 */
export const COMMERCIAL_EMAIL_SOURCES: ReadonlySet<string> = new Set([
  "newsletter", "sequence", "email_campaign", "prelisting_drip", "open_house_invitation", "ghost_recovery", "ai_isa_contact",
  // 159E2 (resume — OC-21): the platform's own follow-up ladder (lib/platform/prospect-followup.ts) — an intro and one nudge
  // selling the software to a prospective subscriber are marketing, whoever raised their hand first.
  "platform_prospect_intro", "platform_prospect_nudge",
  // 159I merge: the platform's newsletter to a subscriber-prospect who opted in (platform-marketing-loop.ts PLATFORM_SEND_KIND_RULES).
  "platform_newsletter",
])

/**
 * WAVE 159 (lane 159E2 resume — OC-21: two marketing systems on one infrastructure). WHOSE email it is. A systemSource listed
 * here is VIPAgents.ai's own mail to a prospective SUBSCRIBER, whichever brokerage carries it as a delivery key (the sales rep's
 * home brokerage — lib/platform/sales-rep.ts): its sender name and postal address are the platform's (lib/platform/product-brand.ts),
 * and no brokerage signature, License # or real-estate disclosure rides it. The dispatcher admits it only from platform staff
 * (users.platform_role), so a tenant cannot publish as the platform; every other source is the tenant's own mail.
 */
export const PLATFORM_EMAIL_SOURCES: ReadonlySet<string> = new Set([
  "platform_prospect_signup_link", "platform_prospect_activation_checkout", "platform_prospect_intro", "platform_prospect_nudge",
  "platform_newsletter",
])
export type EmailPublisher = "tenant" | "platform"

/** PURE — the publisher of an email, from its systemSource (never from a caller's free-form claim). */
export function emailPublisherFor(p: { systemSource?: string | null }): EmailPublisher {
  return PLATFORM_EMAIL_SOURCES.has(p.systemSource ?? "") ? "platform" : "tenant"
}

/**
 * The attribute a sender puts on a PROMOTIONAL block inside an otherwise transactional email — `<div data-email-promotional="1">`.
 * A transactional email that carries one is judged commercial (primary purpose). The other way to say it is
 * dispatchEmail's `promotionalContent: true`.
 */
export const PROMOTIONAL_BLOCK_ATTR = "data-email-promotional"

/** PURE — does this HTML carry a marked promotional block? */
function hasPromotionalBlock(html: string | null | undefined): boolean {
  return typeof html === "string" && html.includes(`${PROMOTIONAL_BLOCK_ATTR}=`)
}

export type EmailPurposeChannel = "conversation" | "campaign" | "update" | "transactional"

export interface EmailPrimaryPurpose {
  /** TRUE → the message is commercial: the dispatcher requires the complete marketing footer and honours every opt-out. */
  commercial: boolean
  /** The channel purpose the assembler and every gate read (the existing four-word vocabulary). */
  channelPurpose: EmailPurposeChannel
  /** Set only for a VERIFIED transactional send — the statutory basis that exempts it from a marketing opt-out. */
  transactionalBasis: TransactionalBasis | null
  /** Plain English: why this classification (recorded on the send's ledger row). */
  why: string
}

/**
 * PURE — THE classification of an email by PRIMARY purpose (WAVE 159, 159E2). Order matters; the first rule that speaks decides:
 *   1. a typed campaign purpose (lifetime touch, review request, property alert) → commercial `campaign`;
 *   2. a marked promotional block, or the caller's `promotionalContent: true` → commercial (a promo inside a transaction notice
 *      makes the message marketing — never the reverse);
 *   3. a stated `campaign` / `update` → commercial as stated;
 *   4. a commercial source (COMMERCIAL_EMAIL_SOURCES) → commercial `campaign`, whatever was stated;
 *   5. a stated `transactional` → transactional; VERIFIED (basis set) only when the source is registered;
 *   6. a stated `conversation` stays one; otherwise the inference the email path always used (`inferred` — dispatch.ts
 *      channelPurposeFor, handed in, never re-spelled here).
 */
export function classifyEmailPrimaryPurpose(p: {
  channelPurpose?: EmailPurposeChannel | null
  /** The dispatcher's existing inference for an unstated purpose (dispatch.ts channelPurposeFor(params)). */
  inferred?: EmailPurposeChannel | null
  campaignPurpose?: string | null
  systemSource?: string | null
  html?: string | null
  promotionalContent?: boolean | null
}): EmailPrimaryPurpose {
  const src = p.systemSource ?? ""
  const typed = campaignPurposeFor({ campaignPurpose: p.campaignPurpose, systemSource: p.systemSource })
  if (typed) return { commercial: true, channelPurpose: "campaign", transactionalBasis: null, why: `a ${typed.replace(/_/g, " ")} is a marketing message` }
  if (p.promotionalContent === true || hasPromotionalBlock(p.html)) {
    return { commercial: true, channelPurpose: p.channelPurpose === "update" ? "update" : "campaign", transactionalBasis: null, why: "it carries promotional content, so its primary purpose is marketing" }
  }
  if (p.channelPurpose === "campaign" || p.channelPurpose === "update") return { commercial: true, channelPurpose: p.channelPurpose, transactionalBasis: null, why: "the sender states it is a marketing message" }
  if (COMMERCIAL_EMAIL_SOURCES.has(src)) return { commercial: true, channelPurpose: "campaign", transactionalBasis: null, why: "this kind of send is a marketing message" }
  if (p.channelPurpose === "transactional") {
    const basis = TRANSACTIONAL_EMAIL_SOURCES[src] ?? null
    return basis
      ? { commercial: false, channelPurpose: "transactional", transactionalBasis: basis, why: `a transactional message: it ${TRANSACTIONAL_BASIS_LABEL[basis]}` }
      : { commercial: false, channelPurpose: "transactional", transactionalBasis: null, why: "stated transactional by a sender not registered as one — marketing opt-outs still apply" }
  }
  // Rule 6 — the ONE existing inference (lib/providers/dispatch.ts channelPurposeFor, passed in as `inferred`; this module never
  // re-spells it, §6). An inferred transactional is not verified unless its source is registered.
  const inferred: EmailPurposeChannel = p.inferred ?? p.channelPurpose ?? "conversation"
  if (inferred === "campaign" || inferred === "update") return { commercial: true, channelPurpose: inferred, transactionalBasis: null, why: "this kind of send is a marketing message" }
  if (inferred === "transactional") {
    const basis = TRANSACTIONAL_EMAIL_SOURCES[src] ?? null
    return basis
      ? { commercial: false, channelPurpose: "transactional", transactionalBasis: basis, why: `a transactional message: it ${TRANSACTIONAL_BASIS_LABEL[basis]}` }
      : { commercial: false, channelPurpose: "transactional", transactionalBasis: null, why: "inferred transactional from a sender not registered as one — marketing opt-outs still apply" }
  }
  return { commercial: false, channelPurpose: "conversation", transactionalBasis: null, why: "a one-to-one conversation" }
}

/**
 * The newest INBOUND message from this contact (messages, direction inbound — the row lib/communications/inbound-record.ts writes)
 * after `sinceIso`. Tenant-pinned. A refused read FAILS CLOSED as a reply (`unreadable: true`): "we could not tell whether they
 * answered" never sends the next automated touch.
 */
export async function readLastInboundReply(svc: { from: (t: string) => any }, a: { brokerageId: string; contactId: string; sinceIso?: string | null }): Promise<{ at: string | null; unreadable: boolean }> {
  let q = svc.from("messages").select("created_at").eq("brokerage_id", a.brokerageId).eq("contact_id", a.contactId).eq("direction", "inbound")
  if (a.sinceIso) q = q.gt("created_at", a.sinceIso)
  const { data, error } = await q.order("created_at", { ascending: false }).limit(1)
  if (error) return { at: null, unreadable: true }
  const at = ((data ?? []) as Array<{ created_at?: string | null }>)[0]?.created_at ?? null
  return { at, unreadable: false }
}
