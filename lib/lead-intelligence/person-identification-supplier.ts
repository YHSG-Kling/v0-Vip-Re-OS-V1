/**
 * lib/lead-intelligence/person-identification-supplier.ts — THE DORMANT CONTRACT for a licensed person-identification
 * supplier (wave 157, lane 157I). NOT AN INTEGRATION.
 *
 * Owner (2026-11-30): the product must not dismiss the capability of knowing which person is on the site, and must not fake
 * it. The first-party half is BUILT (lib/lead-intelligence/visitor-identity-resolver.ts). The third-party half — an outside
 * identity graph matching a browser to a consumer — has NO supplier that passed the tests in
 * docs/operations/WAVE157-VISITOR-IDENTITY-DECISION.md. The vendor whose description started this lane is excluded by
 * name by the owner and is not named, called, imported or loaded anywhere in the product.
 *
 * What this file is: the exact shape a future supplier must fit, and the gate it must pass, written down as code so a later
 * wave cannot "just add a tag". With NO signed agreement recorded (SIGNED_SUPPLIER_AGREEMENTS is empty and is a code
 * constant, not tenant data — adding one is a reviewed code change carrying the agreement reference):
 *   · requestSupplierPersonMatch makes ZERO transport calls and says why;
 *   · there is no script tag in this file or in the installer snippet — nothing is ever loaded on a tenant site;
 *   · personIdentificationSupplierStatus reports `connected: false`, so no surface can show it as connected;
 *   · PRODUCTION_SUPPLIER_TRANSPORT is null — there is no network code here at all.
 * And even a future, approved supplier's match can only become EVIDENCE (kind probabilistic_vendor_match): it never links a
 * session to a Contact, never creates a Contact or a Raw Lead person, and never starts outbound on its own.
 *
 * Not server-only: pure, driven by scripts/wave157-i-guard.ts.
 */

// ── THE CONTRACT A SUPPLIER MUST FIT ─────────────────────────────────────────────────────────────────────────────────

/** The only signals a supplier adapter may ever receive — minimized, first-party, and only after consent. */
const SUPPLIER_ACCEPTED_SIGNAL_KINDS = ["hashed_email_first_party", "page_category", "coarse_region"] as const
export type SupplierSignalKind = (typeof SUPPLIER_ACCEPTED_SIGNAL_KINDS)[number]

/** Never sent, whatever a supplier asks for: device fingerprints, raw IPs, full user agents, form contents, cross-site ids. */
const SUPPLIER_FORBIDDEN_SIGNALS = ["raw_ip_address", "device_fingerprint", "full_user_agent", "form_field_contents", "third_party_cookie", "cross_site_identifier", "precise_geolocation"] as const

/** A signed agreement, as a reviewed code record. Every field is required; a missing one means "not signed". */
export interface SupplierAgreement {
  supplierKey: string
  /** Where the executed agreement is filed (a contract-system reference), never a URL to the vendor. */
  agreementRef: string
  signedAt: string
  /** Multi-tenant platform use AND resale / embedding into tenants' sites. */
  multiTenantResaleRights: boolean
  /** A data-processing agreement naming each tenant as controller and the platform as processor. */
  dataProcessingAgreement: boolean
  /** The supplier may not reuse tenant visitor data to grow its own graph. */
  noGraphReuse: boolean
  /** Deletion / opt-out / California DROP pass-through within the statutory window. */
  deletionPropagationDays: number
  /** Counsel's written review: state privacy acts, CIPA §631 / §638.51, the federal Wiretap Act, sale/share, GPC. */
  counselReviewRef: string
  /** Independent residential-consumer accuracy evidence (never the vendor's own match-rate claim). */
  independentAccuracy: { studyRef: string; personLevelPrecision: number; falsePositiveRate: number; householdConfusionRate: number; sampleSize: number }
  /** Price per match and the tier economics it was checked against. */
  costPerMatchUsd: number
  /** A bounded, opt-in pilot: which tenants, until when, how many matches. */
  pilot: { tenantIds: string[]; endsAt: string; maxMatches: number }
}

/**
 * THE RECORD OF SIGNED AGREEMENTS. EMPTY: no supplier is contracted. Owner action, never a model's — see the decision memo,
 * "What a supplier would have to prove".
 */
export const SIGNED_SUPPLIER_AGREEMENTS: readonly SupplierAgreement[] = []

/** Per-tenant site authorization: the tenant turned the pilot on for a site it registered, under its own notice. */
export interface SupplierSiteAuthorization {
  brokerageId: string
  siteHost: string
  /** The tenant's privacy-notice version that discloses the supplier, approved by counsel. */
  noticeVersion: string | null
  /** A consent-management prompt shown BEFORE anything loads. */
  consentPromptBeforeLoad: boolean
}

export interface SupplierMatchRequest {
  supplierKey: string
  brokerageId: string
  site: SupplierSiteAuthorization | null
  /** The visitor affirmatively agreed on this site (the CMP's recorded consent). */
  visitorConsented: boolean
  /** Global Privacy Control on the request. */
  gpc: boolean
  signals: Array<{ kind: string; value: string }>
}

/** What a supplier's answer is allowed to be. */
export interface SupplierMatchAnswer {
  supplierKey: string
  /** The supplier's raw score — never trusted as a probability until calibrated against the independent study. */
  rawScore: number
  /** One candidate only; several candidates for one browser is a household and is dropped. */
  candidateCount: number
  /** Provenance: the supplier's own record reference (never stored as a person id of ours). */
  supplierRecordRef: string
  observedAt: string
}

/** The injected transport — the ONLY place a network call could ever live. Production has none. */
export type SupplierTransport = (req: { supplierKey: string; brokerageId: string; signals: Array<{ kind: SupplierSignalKind; value: string }> }) => Promise<SupplierMatchAnswer | null>
export const PRODUCTION_SUPPLIER_TRANSPORT: SupplierTransport | null = null

/** Floor a calibrated match must clear before it is even kept as evidence. Owner-adjustable policy, not a measurement. */
const SUPPLIER_MIN_CALIBRATED_PRECISION = 0.95
/** The most a pilot will tolerate on the independent wrong-person test (household confusion included). */
const SUPPLIER_MAX_FALSE_POSITIVE_RATE = 0.02

export type SupplierGateRefusal =
  | "no_signed_agreement" | "agreement_incomplete" | "accuracy_not_independently_proven" | "tenant_not_in_pilot" | "pilot_ended"
  | "site_not_authorized" | "notice_not_approved" | "no_visitor_consent" | "gpc_signal" | "forbidden_signal" | "no_transport"

/** PURE — is this agreement complete enough to even be considered? Every right and every number must be present. */
function agreementIsComplete(a: SupplierAgreement | null | undefined): boolean {
  if (!a) return false
  const acc = a.independentAccuracy
  return !!a.agreementRef && !!a.signedAt && a.multiTenantResaleRights && a.dataProcessingAgreement && a.noGraphReuse
    && a.deletionPropagationDays > 0 && a.deletionPropagationDays <= 45 && !!a.counselReviewRef
    && !!acc?.studyRef && acc.sampleSize > 0 && Number.isFinite(acc.personLevelPrecision) && Number.isFinite(acc.falsePositiveRate) && Number.isFinite(acc.householdConfusionRate)
    && Number.isFinite(a.costPerMatchUsd) && a.costPerMatchUsd >= 0 && a.pilot?.tenantIds?.length > 0 && !!a.pilot.endsAt && a.pilot.maxMatches > 0
}

/**
 * PURE — THE GATE, in order. With SIGNED_SUPPLIER_AGREEMENTS empty the first rule always refuses. `agreements` is a
 * parameter only so the proof can show every later rule refusing on its own (positive controls); production callers pass
 * nothing and get the constant.
 */
function supplierMatchGate(req: SupplierMatchRequest, now: Date, agreements: readonly SupplierAgreement[] = SIGNED_SUPPLIER_AGREEMENTS): { allowed: true; agreement: SupplierAgreement; signals: Array<{ kind: SupplierSignalKind; value: string }> } | { allowed: false; reason: SupplierGateRefusal } {
  const agreement = agreements.find((a) => a.supplierKey === req.supplierKey) ?? null
  if (!agreement) return { allowed: false, reason: "no_signed_agreement" }
  if (!agreementIsComplete(agreement)) return { allowed: false, reason: "agreement_incomplete" }
  const acc = agreement.independentAccuracy
  if (acc.personLevelPrecision < SUPPLIER_MIN_CALIBRATED_PRECISION || acc.falsePositiveRate > SUPPLIER_MAX_FALSE_POSITIVE_RATE || acc.householdConfusionRate > SUPPLIER_MAX_FALSE_POSITIVE_RATE) return { allowed: false, reason: "accuracy_not_independently_proven" }
  if (!agreement.pilot.tenantIds.includes(req.brokerageId)) return { allowed: false, reason: "tenant_not_in_pilot" }
  if (Date.parse(agreement.pilot.endsAt) <= now.getTime()) return { allowed: false, reason: "pilot_ended" }
  if (!req.site || req.site.brokerageId !== req.brokerageId || !req.site.siteHost) return { allowed: false, reason: "site_not_authorized" }
  if (!req.site.noticeVersion || !req.site.consentPromptBeforeLoad) return { allowed: false, reason: "notice_not_approved" }
  if (req.gpc) return { allowed: false, reason: "gpc_signal" }
  if (!req.visitorConsented) return { allowed: false, reason: "no_visitor_consent" }
  const accepted = new Set<string>(SUPPLIER_ACCEPTED_SIGNAL_KINDS)
  const forbidden = new Set<string>(SUPPLIER_FORBIDDEN_SIGNALS)
  if (req.signals.some((s) => forbidden.has(s.kind) || !accepted.has(s.kind))) return { allowed: false, reason: "forbidden_signal" }
  return { allowed: true, agreement, signals: req.signals as Array<{ kind: SupplierSignalKind; value: string }> }
}

export type SupplierMatchOutcome =
  | { called: false; reason: SupplierGateRefusal }
  | { called: true; evidence: SupplierMatchEvidence | null; dropped: "below_calibrated_floor" | "household_ambiguous" | "no_answer" | null }

/**
 * What an admitted answer becomes: EVIDENCE about a browser, never a person record. `mayLinkRecord`, `mayCreateContact`
 * and `mayStartOutbound` are false by type.
 */
export interface SupplierMatchEvidence {
  identityKind: "probabilistic_vendor_match"
  brokerageId: string
  supplierKey: string
  agreementRef: string
  calibratedPrecision: number
  supplierRecordRef: string
  observedAt: string
  costUsd: number
  mayLinkRecord: false
  mayCreateContact: false
  mayStartOutbound: false
}

/**
 * THE ONE DOOR a future supplier call would go through. Today: the gate refuses (no signed agreement) and the transport —
 * production's is null — is never touched. A refusal of ANY rule is zero calls.
 */
export async function requestSupplierPersonMatch(req: SupplierMatchRequest, deps: { transport?: SupplierTransport | null; now?: Date; agreements?: readonly SupplierAgreement[] } = {}): Promise<SupplierMatchOutcome> {
  const gate = supplierMatchGate(req, deps.now ?? new Date(), deps.agreements ?? SIGNED_SUPPLIER_AGREEMENTS)
  if (!gate.allowed) return { called: false, reason: gate.reason }
  const transport = deps.transport === undefined ? PRODUCTION_SUPPLIER_TRANSPORT : deps.transport
  if (!transport) return { called: false, reason: "no_transport" }
  const answer = await transport({ supplierKey: req.supplierKey, brokerageId: req.brokerageId, signals: gate.signals })
  if (!answer) return { called: true, evidence: null, dropped: "no_answer" }
  if (answer.candidateCount !== 1) return { called: true, evidence: null, dropped: "household_ambiguous" }
  // Calibration: the supplier's raw score is capped by the independently measured precision — never above it.
  const calibrated = Math.min(Math.max(0, Math.min(1, answer.rawScore)), gate.agreement.independentAccuracy.personLevelPrecision)
  if (calibrated < SUPPLIER_MIN_CALIBRATED_PRECISION) return { called: true, evidence: null, dropped: "below_calibrated_floor" }
  return {
    called: true, dropped: null,
    evidence: {
      identityKind: "probabilistic_vendor_match", brokerageId: req.brokerageId, supplierKey: req.supplierKey, agreementRef: gate.agreement.agreementRef,
      calibratedPrecision: calibrated, supplierRecordRef: answer.supplierRecordRef, observedAt: answer.observedAt, costUsd: gate.agreement.costPerMatchUsd,
      mayLinkRecord: false, mayCreateContact: false, mayStartOutbound: false,
    },
  }
}

/** What a tenant surface may say. `connected` is false unless an agreement is signed AND the tenant is in its pilot. */
export function personIdentificationSupplierStatus(brokerageId: string | null, now: Date = new Date(), agreements: readonly SupplierAgreement[] = SIGNED_SUPPLIER_AGREEMENTS): { connected: boolean; state: "no_signed_agreement" | "not_in_pilot" | "pilot_active"; plainLanguage: string } {
  const live = agreements.filter((a) => agreementIsComplete(a) && Date.parse(a.pilot.endsAt) > now.getTime())
  if (live.length === 0) return { connected: false, state: "no_signed_agreement", plainLanguage: "Identifying people from an outside data supplier is not connected. No supplier has a signed agreement, so nothing is sent to one and no supplier script runs on your site." }
  if (!brokerageId || !live.some((a) => a.pilot.tenantIds.includes(brokerageId))) return { connected: false, state: "not_in_pilot", plainLanguage: "An outside identification supplier is in a limited pilot that does not include your account. Nothing is sent to it." }
  return { connected: true, state: "pilot_active", plainLanguage: "Your account is in a limited, opt-in identification pilot. Matches are shown only as unconfirmed evidence, never as a known person." }
}
