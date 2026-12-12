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

/**
 * R2D-P2j (wave 159, lane 159X3) — THE RECORDED BASIS FOR AN AD-AUDIENCE UPLOAD. Staging (lib/audiences/audience-sync.ts) admitted a
 * member on the legacy `tcpa_consent` tick box, and the runner then checked only that no opt-out stood — so the tick box alone put a
 * person's hashed e-mail and phone into a Meta audience. A tick box is a phone-consent claim, and an ad audience is not a phone
 * send. The basis that IS recorded, read through the existing survivors (no second reader):
 *   · consent_record — the person's own consent record for e-mail marketing (lib/kernel/compliance/require-contact-consent.ts
 *     readPromotionalContactDecision, channel e-mail, promotional, the broad real-estate purpose) — a row of theirs, never a staff
 *     attestation and never the flag (`evidence === 'consent_record'`);
 *   · active_representation — a recorded relationship (lib/kernel/compliance/active-representation.ts hasActiveRepresentation:
 *     an open transaction, an active buyer-broker agreement, a signed listing agreement).
 * Neither → the member is LEFT OUT (`no_recorded_basis`), and an unreadable record leaves them out too (fail closed). The runner
 * counts both and says why. The opt-out gates above still run first: a basis never overrides an opt-out.
 */
export type AudienceUploadBasis =
  | { ok: true; basis: "consent_record" | "active_representation" }
  | { ok: false; reason: "no_recorded_basis" | "unreadable"; detail: string }

export async function readAudienceUploadBasis(
  svc: { from: (table: string) => any },
  target: { brokerageId: string; contactId: string },
): Promise<AudienceUploadBasis> {
  try {
    const { readPromotionalContactDecision } = await import("@/lib/kernel/compliance/require-contact-consent")
    const decision = await readPromotionalContactDecision(svc, { brokerageId: target.brokerageId, contactId: target.contactId, channel: "email", purpose: "real_estate_services", promotional: true })
    if (decision.basis === "unreadable") return { ok: false, reason: "unreadable", detail: decision.reason }
    if (decision.allowed && decision.evidence === "consent_record") return { ok: true, basis: "consent_record" }
    const { hasActiveRepresentation } = await import("@/lib/kernel/compliance/active-representation")
    if (await hasActiveRepresentation(svc as never, target.contactId, target.brokerageId)) return { ok: true, basis: "active_representation" }
    return { ok: false, reason: "no_recorded_basis", detail: "no consent record of the person's own for marketing and no active representation — a consent tick box alone is not a basis for an ad audience" }
  } catch (e) {
    return { ok: false, reason: "unreadable", detail: e instanceof Error ? e.message : String(e) }
  }
}
