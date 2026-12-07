// lib/ads/audience-eligibility.ts
//
// PII-SHARE GATE for ad audiences — uploading a contact's email/phone to a Meta Custom Audience is
// a MARKETING DATA-SHARE (CCPA "do not sell/share"), not just an internal use. A contact who has
// WITHDRAWN, or who can no longer be lawfully marketed to on ANY channel (opted out of both email
// and SMS), has revoked that share — their identifiers must not be uploaded for ad targeting.
//
// Pure. Reuses the CANONICAL consent gate (canDispatchToContact) so there is exactly ONE consent
// interpretation across the dispatch path and the audience-sync path — no drift.

// WAVE 159 (lane 159E1): AND THE OPT-OUT OF SALE / SHARING. A fulfilled "opt out of sale" or "opt out of sharing" request
// (app/actions/privacy/data-subject-requests.ts fulfillOptOutRequestAction → revokeVisitorIdentity) and a consented capture made
// while the browser sent Global Privacy Control (lib/contact-pipeline/contact-capture.ts captureConsentedContact) both record the
// SAME marker on the contact (opt_out_channels, recordRecognitionOptOut). Before this, neither stopped an audience upload: the gate
// read only the dispatch channels. Now the marker is an outright block, read by THE ONE reader (hasRecognitionOptOut), and an
// opt_out_channels value that is not a list is unreadable — the contact is not shared (fail closed).

import { canDispatchToContact, type ContactConsentState } from "@/lib/compliance/contact-channel-gate"
import { hasRecognitionOptOut } from "@/lib/lead-intelligence/visitor-identity-resolver"

export interface AudienceEligibilityState extends ContactConsentState {
  nurture_status?: string | null
}

/** The contact columns the eligibility check needs — for the audience-sync `.select()`. */
export const AUDIENCE_CONSENT_COLUMNS =
  "nurture_status, tcpa_consent, dnc_status, email_opt_out, email_unsubscribed, sms_opt_out, sms_unsubscribed, phone_opt_out, opt_out_channels"

/**
 * PURE: has this person (a contact OR a lead — both carry opt_out_channels) opted out of the sale / sharing of their data? True on
 * the recorded marker, and true when the value is present but not a list (unreadable → not shared). An absent value is no marker.
 * The audience-sync runner asks it for LEAD rows too, which carry no other consent columns.
 */
export function hasAudienceShareOptOut(row: { opt_out_channels?: unknown }): boolean {
  const optOuts: unknown = row.opt_out_channels
  if (optOuts !== undefined && optOuts !== null && !Array.isArray(optOuts)) return true
  return hasRecognitionOptOut(optOuts)
}

/**
 * PURE: may we share this contact's PII with an ad platform? A withdrawn relationship is an
 * outright block; otherwise the contact must still be lawfully marketable on at least one channel
 * (email OR sms) — if they've opted out of every marketing channel, sharing their identifiers for
 * cross-context ad targeting is inconsistent with that opt-out, so we exclude them.
 */
export function isAudienceUploadEligible(c: AudienceEligibilityState): boolean {
  if ((c.nurture_status ?? "").toLowerCase() === "withdrawn") return false
  if (hasAudienceShareOptOut(c)) return false
  const emailOk = canDispatchToContact(c, "email").allowed
  const smsOk = canDispatchToContact(c, "sms").allowed
  return emailOk || smsOk
}
