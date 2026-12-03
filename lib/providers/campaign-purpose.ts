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
