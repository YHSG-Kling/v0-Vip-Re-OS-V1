// lib/voice/a2p-registration.ts
// ─────────────────────────────────────────────────────────────────────────────
// A2P 10DLC AUTO-REGISTRATION — carrier compliance as a product feature, not a
// tenant chore. US carriers require every business number texting consumers to
// be registered (brand + campaign); unregistered traffic gets filtered or
// blocked as volume grows. The platform promise is "AI answers your phone",
// not "go file with The Campaign Registry" — so registration is a STEP MACHINE
// the platform walks for each tenant via Twilio's ISV APIs (TrustHub customer
// profile → A2P trust product → brand → messaging service → number attach →
// campaign), with progress persisted on platform_credentials ('twilio_a2p',
// config jsonb) so every step is idempotent and resumable. Twilio reviews
// brands/campaigns asynchronously (hours-days) — status is polled on each
// call, never fabricated. Prerequisite: the tenant's REAL business profile
// (legal name, EIN, address, contact) — validated pure, honest missing-field
// list, nothing submitted until complete.

import {
  normalizeEin, isEmail, isHttpUrl, repTitleForUserType, loadBusinessRegistrationSources, BUSINESS_REGISTRATION_SETTINGS_LABEL,
  REGISTRATION_BUSINESS_TYPES, REGISTRATION_COMPANY_TYPES, REGISTRATION_JOB_POSITIONS, REGISTRATION_DEFAULTS,
  normalizeCompanyType, entityTypeConflict, twilioEntityWireValues, type TollfreeBusinessType,
  type BusinessRegistration, type BrokerageIdentityRow, type RepresentativeSeat,
} from "@/lib/branding/business-registration"

// ── The business profile (what carriers require) ─────────────────────────────

export interface A2pBusinessProfile {
  legalName: string
  /** The trade name the brokerage advertises under (brokerages.dba) — falls
   *  back to the legal name; the name printed in message samples. */
  brandName: string
  ein: string
  /** TrustHub business_type (lib/branding/business-registration.ts
   *  REGISTRATION_BUSINESS_TYPES). Wave 84D: was HARD-CODED to "Limited
   *  Liability Corporation" for every tenant — an invented fact that TCR vets
   *  against the IRS record; it is now the tenant's own answer. */
  businessType: string
  industry: string
  regionsOfOperation: string
  /** us_a2p_messaging_profile_information.company_type (was hard-coded "private"). */
  companyType: string
  stockExchange: string
  stockTicker: string
  socialMediaUrl: string
  website: string
  street: string
  street2: string
  city: string
  region: string
  postalCode: string
  /** The AUTHORIZED REPRESENTATIVE (TrustHub authorized_representative_1). */
  contactFirstName: string
  contactLastName: string
  contactTitle: string
  contactJobPosition: string
  contactEmail: string
  contactPhone: string
  /** The brokerage's public support line (brokerages.email / phone) — named in
   *  the HELP reply carriers require. Optional. */
  supportEmail: string
  supportPhone: string
  /** REQUIRED on every campaign since June 30, 2026 — submissions without
   *  them hard-400 (contract-verified against Twilio's current docs). */
  privacyPolicyUrl: string
  termsUrl: string
  /** Human-readable description of the texting use (goes on the campaign). */
  useCaseDescription: string
}

export type A2pProfileValidation = { ok: true; value: A2pBusinessProfile } | { ok: false; missing: string[] }

const REQUIRED: Array<[keyof A2pBusinessProfile, string]> = [
  ["legalName", "Legal business name"],
  ["ein", "EIN (federal tax ID)"],
  ["businessType", "Business type (LLC, corporation, …)"],
  ["industry", "Industry"],
  ["regionsOfOperation", "Regions of operation"],
  ["companyType", "Company type (private / public / non profit / government)"],
  ["website", "Business website"],
  ["street", "Street address"],
  ["city", "City"],
  ["region", "State"],
  ["postalCode", "ZIP code"],
  ["contactFirstName", "Authorized representative first name"],
  ["contactLastName", "Authorized representative last name"],
  ["contactTitle", "Authorized representative title"],
  ["contactJobPosition", "Authorized representative job position"],
  ["contactEmail", "Authorized representative email"],
  ["contactPhone", "Authorized representative phone"],
  ["privacyPolicyUrl", "Privacy policy URL"],
  ["termsUrl", "Terms & conditions URL"],
]

/** Every profile key the derivation fills (REQUIRED + the optional ones). */
const PROFILE_KEYS: ReadonlyArray<keyof A2pBusinessProfile> = [
  ...REQUIRED.map(([k]) => k), "brandName", "stockExchange", "stockTicker", "socialMediaUrl", "street2", "supportEmail", "supportPhone", "useCaseDescription",
]

/** PURE: validate the merged business profile — an honest missing-field list,
 *  and nothing is submitted to carriers until every required field is present.
 *  Formats go through the ONE set of validators the Branding card saves with
 *  (lib/branding/business-registration.ts), so a value the card accepted can
 *  never be refused here, nor the reverse. */
export function validateA2pProfile(raw: any): A2pProfileValidation {
  const r = raw ?? {}
  const missing: string[] = []
  // companyType is read through the one vocabulary (86C): a legacy "non-profit" is non_profit.
  const get = (k: string) => (typeof r[k] === "string" ? (k === "companyType" ? normalizeCompanyType(r[k]) : r[k].trim()) : "")
  for (const [key, label] of REQUIRED) {
    if (!get(key)) missing.push(label)
  }
  const ein = get("ein") ? normalizeEin(get("ein")) : null
  if (ein && !ein.ok) missing.push(ein.error)
  if (get("contactEmail") && !isEmail(get("contactEmail"))) missing.push("Authorized representative email must be valid")
  if (get("website") && !isHttpUrl(get("website"))) missing.push("Website must be a full web address starting with http(s)://")
  for (const k of ["privacyPolicyUrl", "termsUrl"] as const) {
    if (get(k) && !isHttpUrl(get(k))) missing.push(`${k === "privacyPolicyUrl" ? "Privacy policy" : "Terms"} URL must start with http(s)://`)
  }
  if (get("businessType") && !(REGISTRATION_BUSINESS_TYPES as readonly string[]).includes(get("businessType"))) missing.push(`Business type must be one of: ${REGISTRATION_BUSINESS_TYPES.join(", ")}`)
  if (get("companyType") && !(REGISTRATION_COMPANY_TYPES as readonly string[]).includes(get("companyType"))) missing.push(`Company type must be one of: ${REGISTRATION_COMPANY_TYPES.join(", ")}`)
  if (get("contactJobPosition") && !(REGISTRATION_JOB_POSITIONS as readonly string[]).includes(get("contactJobPosition"))) missing.push(`Representative job position must be one of: ${REGISTRATION_JOB_POSITIONS.join(", ")}`)
  if (get("companyType") === "public" && (!get("stockExchange") || !get("stockTicker"))) missing.push("Stock exchange and ticker (public company)")
  const conflict = entityTypeConflict(get("businessType"), get("companyType"))
  if (conflict) missing.push(conflict)
  if (missing.length > 0 || !ein || !ein.ok) return { ok: false, missing }
  const isPublic = get("companyType") === "public"
  return {
    ok: true,
    value: {
      legalName: get("legalName").slice(0, 100),
      brandName: (get("brandName") || get("legalName")).slice(0, 100),
      ein: ein.value,
      businessType: get("businessType"),
      industry: get("industry"),
      regionsOfOperation: get("regionsOfOperation"),
      companyType: get("companyType"),
      // Twilio: stock_* must be OMITTED unless company_type is public (30796).
      stockExchange: isPublic ? get("stockExchange").slice(0, 10) : "",
      stockTicker: isPublic ? get("stockTicker").slice(0, 10) : "",
      socialMediaUrl: isHttpUrl(get("socialMediaUrl")) ? get("socialMediaUrl").slice(0, 300) : "",
      website: get("website").slice(0, 200),
      street: get("street").slice(0, 100),
      street2: get("street2").slice(0, 100),
      city: get("city").slice(0, 60),
      region: get("region").slice(0, 30),
      postalCode: get("postalCode").slice(0, 12),
      contactFirstName: get("contactFirstName").slice(0, 60),
      contactLastName: get("contactLastName").slice(0, 60),
      contactTitle: get("contactTitle").slice(0, 80),
      contactJobPosition: get("contactJobPosition"),
      contactEmail: get("contactEmail").slice(0, 120),
      contactPhone: get("contactPhone").slice(0, 24),
      supportEmail: isEmail(get("supportEmail")) ? get("supportEmail").slice(0, 120) : "",
      supportPhone: get("supportPhone").slice(0, 24),
      privacyPolicyUrl: get("privacyPolicyUrl").slice(0, 300),
      termsUrl: get("termsUrl").slice(0, 300),
      useCaseDescription: (get("useCaseDescription") || "Real estate brokerage: appointment confirmations, showing reminders, and replies to client-initiated conversations.").slice(0, 400),
    },
  }
}

// ── The profile, PULLED from the brokerage's branding settings (84D) ─────────
// Wave 83D derived blanks from the brokerages row + the owner seat and asked
// the tenant (on the phone-settings card) only for the EIN and the privacy /
// terms URLs, storing what was typed PLUS a derived copy of every other field
// in brokerage_settings.settings.a2p_business_profile.
// Wave 84D (owner: "add the registration info needed for registration in as a
// branding setting so that info is pulled for registration."): the facts only
// registration needs are a BRANDING SETTING —
// brokerage_settings.settings.business_registration, edited on the Branding
// page's "Business registration" card (app/components/settings/
// BusinessRegistrationCard.tsx) — and everything is pulled through its ONE
// reader (lib/branding/business-registration.ts loadBusinessRegistrationSources):
//   registration record → EIN, entity type, industry, regions, company type
//                         (+ stock listing), privacy / terms / social URLs, the
//                         authorized representative
//   brokerages row      → legal name, DBA, address, website, support e-mail/phone
//   owner seat          → the representative when none is on the record
//   defaults            → industry REAL_ESTATE, regions USA_AND_CANADA, company
//                         type private, job position Director (REGISTRATION_DEFAULTS)
//   storefront          → /site/<slug> when no website is on file (wave 81D)
// Nothing is invented: the EIN and the entity type are never guessed, and no
// derived copy is persisted any more — every reader derives from the same
// sources, so there is no second store to drift.

export type A2pFieldSource = "registration" | "brokerage" | "owner_seat" | "default" | "storefront"

export interface A2pProfileSources {
  /** brokerage_settings.settings.business_registration (the branding setting). */
  registration?: Partial<BusinessRegistration> | null
  brokerage?: BrokerageIdentityRow | null
  owner?: RepresentativeSeat | null
  /** NEXT_PUBLIC_APP_URL — the storefront's origin (no trailing slash). */
  appUrl?: string | null
}

export interface A2pDerivation {
  validation: A2pProfileValidation
  draft: Record<string, string>
  /** Profile keys NOT supplied by the registration record (compat with 83D). */
  derivedKeys: string[]
  /** Where each filled key came from — the cards label pulled fields with it. */
  sources: Record<string, A2pFieldSource>
}

/** PURE: pull every field from its one home, then validate. */
export function deriveA2pProfile(src: A2pProfileSources): A2pDerivation {
  const reg = (src.registration ?? {}) as Partial<BusinessRegistration>
  const b = src.brokerage ?? {}
  const o = src.owner ?? {}
  const t = (v: unknown) => (typeof v === "string" ? v.trim() : "")
  const layers: Array<[A2pFieldSource, Partial<Record<keyof A2pBusinessProfile, string>>]> = [
    ["registration", {
      ein: t(reg.ein), businessType: t(reg.businessType), industry: t(reg.industry), regionsOfOperation: t(reg.regionsOfOperation),
      companyType: t(reg.companyType), stockExchange: t(reg.stockExchange), stockTicker: t(reg.stockTicker),
      socialMediaUrl: t(reg.socialMediaUrl), privacyPolicyUrl: t(reg.privacyPolicyUrl), termsUrl: t(reg.termsUrl),
      contactFirstName: t(reg.repFirstName), contactLastName: t(reg.repLastName), contactTitle: t(reg.repTitle),
      contactJobPosition: t(reg.repJobPosition), contactEmail: t(reg.repEmail), contactPhone: t(reg.repPhone),
      useCaseDescription: t(reg.useCaseDescription),
    }],
    ["brokerage", {
      legalName: t(b.name), brandName: t(b.dba) || t(b.name),
      website: t(b.website) ? (/^https?:\/\//i.test(t(b.website)) ? t(b.website) : `https://${t(b.website)}`) : "",
      street: t(b.address), street2: t(b.address_line2), city: t(b.city), region: t(b.state), postalCode: t(b.zip),
      supportEmail: t(b.email), supportPhone: t(b.phone),
    }],
    ["owner_seat", {
      contactFirstName: t(o.first_name), contactLastName: t(o.last_name), contactTitle: repTitleForUserType(o.user_type),
      contactEmail: t(o.email) || t(b.email), contactPhone: t(o.phone) || t(b.phone),
    }],
    ["default", {
      industry: REGISTRATION_DEFAULTS.industry, regionsOfOperation: REGISTRATION_DEFAULTS.regionsOfOperation,
      companyType: REGISTRATION_DEFAULTS.companyType, contactJobPosition: REGISTRATION_DEFAULTS.repJobPosition,
    }],
    ["storefront", { website: t(src.appUrl) && t(b.slug) ? `${t(src.appUrl).replace(/\/$/, "")}/site/${t(b.slug)}` : "" }],
  ]
  const draft: Record<string, string> = {}
  const sources: Record<string, A2pFieldSource> = {}
  for (const key of PROFILE_KEYS) {
    for (const [source, layer] of layers) {
      const v = t(layer[key])
      if (v) { draft[key] = v; sources[key] = source; break }
    }
  }
  const derivedKeys = Object.keys(sources).filter((k) => sources[k] !== "registration")
  return { validation: validateA2pProfile(draft), draft, derivedKeys, sources }
}

/**
 * IMPURE: read the registration branding setting + the brokerage row + the
 * representative seat through the ONE reader and derive. READ-ONLY since
 * wave 84D (the 83D persist-a-derived-copy write is retired — every reader
 * derives from the same sources). A refused settings read is a refusal (an
 * unreadable profile is never "incomplete, please type it").
 */
export async function resolveA2pProfile(svc: any, brokerageId: string): Promise<A2pProfileValidation & { draft?: Record<string, string>; derivedKeys?: string[]; sources?: Record<string, A2pFieldSource> }> {
  const src = await loadBusinessRegistrationSources(svc, brokerageId)
  if (!src.ok) return { ok: false, missing: [src.error] }
  const { validation, draft, derivedKeys, sources } = deriveA2pProfile({
    registration: src.registration,
    brokerage: src.brokerage,
    owner: src.owner,
    appUrl: process.env.NEXT_PUBLIC_APP_URL ?? null,
  })
  return { ...validation, draft, derivedKeys, sources }
}

// ── The step machine ──────────────────────────────────────────────────────────

export const A2P_STEPS = [
  "customer_profile", // TrustHub secondary customer profile (business identity)
  "trust_product",    // A2P messaging trust product bundle
  "brand",            // BrandRegistration (The Campaign Registry, async review)
  "messaging_service",// Messaging Service in the tenant's subaccount
  "number_attached",  // tenant number(s) pooled into the service
  "campaign",         // UsAppToPerson campaign (async review)
] as const
export type A2pStep = (typeof A2P_STEPS)[number]

export interface A2pState {
  customer_profile_sid?: string
  trust_product_sid?: string
  brand_sid?: string
  brand_status?: string
  messaging_service_sid?: string
  number_attached?: boolean
  campaign_sid?: string
  campaign_status?: string
  last_error?: string | null
  updated_at?: string
  // ── Voice integrity (CNAM + SHAKEN/STIR) — the step APPENDED after campaign
  // approval. Same store (platform_credentials 'twilio_a2p' config jsonb), same
  // TrustHub customer profile; statuses are Twilio's own bundle statuses
  // (draft | pending-review | in-review | twilio-rejected | twilio-approved),
  // POLLED on every run, never assumed. voice_integrity_error is kept SEPARATE
  // from last_error so assessA2pStall's failed-registration detection
  // (lib/platform/provider-posture) never fires on a caller-ID hiccup.
  cnam_trust_product_sid?: string
  cnam_status?: string
  shaken_trust_product_sid?: string
  shaken_status?: string
  voice_integrity_error?: string | null
  // ── Toll-free verification (wave 81D) — the 8xx lane; same store. Status
  // is Twilio's own (PENDING_REVIEW | IN_REVIEW | TWILIO_APPROVED |
  // TWILIO_REJECTED), polled by sid; tollfree_error is kept SEPARATE from
  // last_error for the same reason voice_integrity_error is.
  tollfree_verification_sid?: string
  tollfree_status?: string
  tollfree_error?: string | null
  // ── Wave 83D: every active number SID pooled into the messaging service.
  // number_attached was a one-shot boolean, so a number bought (or a port that
  // completed) AFTER the first attach never joined the campaign's sender pool;
  // the runner now attaches any active SID missing from this list on every run.
  attached_number_sids?: string[]
  /** Wave 160 F6: the one-run-at-a-time claim taken before any carrier write (claimRegistration); expires after 10 minutes. */
  campaign_claimed_at?: string | null
  /** Wave 83D: the last phase the hourly loop announced
   *  (lib/voice/carrier-registration-loop.ts carrierRegistrationPhase) — the
   *  loop rings the tenant only when this CHANGES. */
  loop_phase?: string
  // ── Wave 140G: WHY the last filing failed, from the provider's answer
  // (classifyCarrierFailure). A credential or compliance failure HALTS the
  // automatic retry — the hourly loop and the readiness repair never re-send a
  // request the provider refused for a reason a retry cannot change; the
  // tenant sees ACTION REQUIRED with the provider's reason. halted_at is the
  // halt; halted_profile_fingerprint is the business profile it halted on, so
  // a compliance halt lifts the moment the tenant corrects the registration
  // (the fingerprint changes) while a credential halt lifts only on an
  // explicit resume (the Run / resume button, platform staff).
  last_error_class?: A2pFailureClass
  halted_at?: string | null
  halted_profile_fingerprint?: string | null
}

// ── Wave 140G: failure classes + the halt rule (PURE) ────────────────────────

/** What kind of refusal the provider gave — decides whether a retry is SAFE.
 *   credential — 401/403, auth / "not configured": the platform's Twilio
 *                credentials; a retry every hour would only repeat it
 *   compliance — TrustHub evaluation "not compliant" or a 4xx validation
 *                refusal (30796 / 30799 …): the SAME request will be refused
 *                again until the business profile changes
 *   input      — nothing filed because something is still missing on OUR side
 *                (profile fields, no subaccount, no number) — resumes on its own
 *   transient  — 408 / 429 / 5xx / network: the next tick retries safely */
export type A2pFailureClass = "credential" | "compliance" | "input" | "transient"

/** PURE: classify a filing failure from the provider's HTTP answer + our message. */
/** @proofSeam pure failure classifier (credential / compliance / transient / input) proven by test:phone-a2p-automation; production reaches it only through the carrier loop in this file. */
export function classifyCarrierFailure(resp: { status?: number | null; error?: string | null }, message: string): A2pFailureClass {
  if (/Business profile incomplete|no Twilio subaccount|No active (tenant|toll-free) number|Twilio not configured for this tenant/i.test(message)) return "input"
  const text = `${message} ${resp.error ?? ""}`
  if (resp.status === 401 || resp.status === 403) return "credential"
  if (/not configured|authenticat|credential|\b2000[38]\b|invalid username|not authorized/i.test(text)) return "credential"
  if (/not compliant|noncompliant/i.test(text)) return "compliance"
  if (resp.status === 408 || resp.status === 429) return "transient"
  if (typeof resp.status === "number" && resp.status >= 400 && resp.status < 500) return "compliance"
  return "transient"
}

/** PURE: a stable fingerprint of the business profile the filing used (FNV-1a
 *  over the sorted draft) — the halt rule compares it, never the fields. */
export function profileFingerprint(draft: Record<string, string> | null | undefined): string {
  const keys = Object.keys(draft ?? {}).sort()
  const text = keys.map((k) => `${k}=${(draft as Record<string, string>)[k] ?? ""}`).join("\u0001")
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return `${keys.length}:${h.toString(16).padStart(8, "0")}`
}

/** PURE: may the machine run for this tenant right now?
 *  Not halted → yes. Halted + explicit resume → yes (the caller clears the
 *  halt). A COMPLIANCE halt lifts when the profile fingerprint differs from the
 *  one it halted on (the tenant corrected the registration). A CREDENTIAL halt
 *  never lifts on its own — "credential failures never auto-heal". */
export function haltVerdict(state: A2pState, fingerprint: string | null, resume?: boolean): { halted: false } | { halted: true; class: A2pFailureClass; reason: string } {
  if (!state.halted_at) return { halted: false }
  if (resume) return { halted: false }
  const cls: A2pFailureClass = state.last_error_class ?? "compliance"
  if (cls === "compliance" && fingerprint && state.halted_profile_fingerprint && fingerprint !== state.halted_profile_fingerprint) return { halted: false }
  const why = state.last_error ?? "the provider refused the last request"
  const next = cls === "credential"
    ? "platform support must correct the carrier credentials, then press Run / resume registration"
    : "correct the Business registration (the provider refused these facts); filing resumes on its own once it changes"
  return { halted: true, class: cls, reason: `Automatic filing halted (${cls}): ${why} — ${next}` }
}

/** Wave 83D: persist the loop's announced phase on the same state row. Loads
 *  fresh (never a stale snapshot) so it cannot clobber a runner's save. */
export async function recordLoopPhase(svc: any, brokerageId: string, phase: string): Promise<boolean> {
  const ref = await loadA2pState(svc, brokerageId)
  const state = ref.state
  return saveA2pState(svc, brokerageId, ref, { ...state, loop_phase: phase })
}

/** Twilio BrandRegistration statuses (twilio.com/docs/messaging/compliance/
 *  a2p-10dlc, 2026-09-26): PENDING | IN_REVIEW (manual vetting, 7+ business
 *  days) | APPROVED | FAILED | SUSPENDED. Terminal = no further review. */
const BRAND_TERMINAL: readonly string[] = ["APPROVED", "FAILED", "SUSPENDED"]
const BRAND_REJECTED: readonly string[] = ["FAILED", "SUSPENDED"]

/** PURE: the next step to run given persisted state (resumable, idempotent). */
export function nextA2pStep(s: A2pState): A2pStep | "done" {
  if (!s.customer_profile_sid) return "customer_profile"
  if (!s.trust_product_sid) return "trust_product"
  if (!s.brand_sid) return "brand"
  if (!s.messaging_service_sid) return "messaging_service"
  if (!s.number_attached) return "number_attached"
  if (!s.campaign_sid) return "campaign"
  return "done"
}

/** PURE: one honest status line for the settings card. */
export function describeA2pState(s: A2pState): string {
  const step = nextA2pStep(s)
  if (step === "done") {
    const c = (s.campaign_status ?? "").toUpperCase()
    if (c === "VERIFIED" || c === "APPROVED") return "Registered — carrier-verified texting is active."
    if (c === "FAILED") return `Campaign review failed${s.last_error ? `: ${s.last_error}` : ""} — fix the profile and re-run.`
    return `Submitted — campaign under carrier review (${s.campaign_status ?? "pending"}). This normally takes hours to a few days.`
  }
  if (s.brand_sid && BRAND_REJECTED.includes((s.brand_status ?? "").toUpperCase())) {
    return `Brand review ${(s.brand_status ?? "").toUpperCase()}${s.last_error ? `: ${s.last_error}` : ""} — the business profile needs correcting.`
  }
  if (step === "brand" || (s.brand_sid && !BRAND_TERMINAL.includes((s.brand_status ?? "").toUpperCase()))) {
    return `Brand ${s.brand_sid ? `under review (${s.brand_status ?? "pending"})` : "not yet submitted"} — registration resumes automatically.`
  }
  return `In progress — next step: ${step.replace(/_/g, " ")}.${s.last_error ? ` Last error: ${s.last_error}` : ""}`
}

// ── The runner (impure — Twilio ISV APIs via the connector gateway) ──────────

const TRUSTHUB = "https://trusthub.twilio.com"
const MESSAGING = "https://messaging.twilio.com"
// Twilio's published policy SIDs (constant across all accounts) —
// CONTRACT-VERIFIED against Twilio's current docs: RNdfbf… is the SECONDARY
// customer-profile policy (the standard/EIN path); RN806dd… is the STARTER
// (sole-prop) policy and would fail evaluation for an EIN registration.
const SECONDARY_PROFILE_POLICY = "RNdfbf3fae0e1107f8aded0e7cead80bf5"
const A2P_TRUST_POLICY = "QE2c6890da8086d771620e9b13fadeba0b"

type Creds = { accountSid: string; authToken: string }

/** The Twilio REST call the step machine makes — the connector gateway in
 *  production. Wave 83D: an INJECTABLE seam (CarrierRunDeps.transport) so the
 *  business-registration-loop proof walks the REAL step machine tick by tick
 *  against a simulated TrustHub / Messaging API instead of asserting source. */
export type TwilioTransport = <T = any>(req: { creds: Creds; baseUrl: string; path: string; method: "GET" | "POST" | "DELETE"; body?: Record<string, unknown> }) =>
  Promise<{ ok: boolean; status?: number | null; data?: T | null; error?: string | null }>

const connectorTransport: TwilioTransport = async <T = any>(req: { creds: Creds; baseUrl: string; path: string; method: "GET" | "POST" | "DELETE"; body?: Record<string, unknown> }) => {
  const { callConnector } = await import("@/lib/agentic-os/connector-gateway")
  return callConnector<T>({
    connector: "twilio", baseUrl: req.baseUrl, path: req.path, method: req.method,
    ...(req.body ? { bodyType: "form" as const, body: req.body } : {}),
    auth: { style: "basic", username: req.creds.accountSid, password: req.creds.authToken },
  })
}

/** Injectable dependencies for the runners (production passes none). */
export interface CarrierRunDeps {
  transport?: TwilioTransport
  /** Master creds (default: TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN). */
  master?: Creds | null
  /** Tenant creds (default: lib/voice/twilio-tenancy resolveTenantTwilioCreds). */
  tenantCreds?: (svc: any, brokerageId: string) => Promise<(Creds & { tier: string }) | null>
}

function bindTwilio(deps?: CarrierRunDeps) {
  const transport = deps?.transport ?? connectorTransport
  return async <T = any>(creds: Creds, baseUrl: string, path: string, method: "GET" | "POST" | "DELETE", body?: Record<string, unknown>) =>
    transport<T>({ creds, baseUrl, path, method, ...(body ? { body } : {}) })
}

/** The production-bound caller for the voice-integrity lane (no deps seam there). */
const twilio = bindTwilio()

function masterCreds(deps?: CarrierRunDeps): Creds | null {
  if (deps && "master" in deps) return deps.master ?? null
  const sid = process.env.TWILIO_ACCOUNT_SID
  const token = process.env.TWILIO_AUTH_TOKEN
  return sid && token ? { accountSid: sid, authToken: token } : null
}

async function tenantCredsFor(svc: any, brokerageId: string, deps?: CarrierRunDeps) {
  if (deps?.tenantCreds) return deps.tenantCreds(svc, brokerageId)
  const { resolveTenantTwilioCreds } = await import("@/lib/voice/twilio-tenancy")
  return resolveTenantTwilioCreds(svc, brokerageId)
}

/** Load the persisted A2P state row (platform_credentials 'twilio_a2p'). */
/** The stored row a run read: `version` is its updated_at, so a save only lands on the row this run actually read. */
type A2pRef = { rowId: string | null; version?: string | null; claimedElsewhere?: boolean; lastError?: string; /** the claim on the row AS READ */ readClaim?: string | null; /** this run took the claim */ holdsClaim?: boolean }

export async function loadA2pState(svc: any, brokerageId: string): Promise<{ rowId: string | null; version: string | null; readClaim: string | null; state: A2pState }> {
  const { data, error } = await svc.from("platform_credentials")
    .select("id, config").eq("brokerage_id", brokerageId)
    .eq("platform", "twilio_a2p").eq("is_active", true).maybeSingle()
  // Wave 83D — FAIL CLOSED. A refused read used to come back as an EMPTY state
  // with rowId null, so the next save INSERTED a second twilio_a2p row and the
  // machine re-filed from step one (a duplicate TrustHub profile + brand fee).
  // With the hourly loop driving it that would repeat every hour; throw instead.
  if (error) throw new Error(`carrier registration state could not be read (${error.message}) — nothing was filed`)
  // A DEEP COPY: a run mutates its state, and must never mutate what was read (or what a caller still holds).
  const config = structuredClone(((data as any)?.config ?? {}) as A2pState)
  return { rowId: (data as any)?.id ?? null, version: config.updated_at ?? null, readClaim: config.campaign_claimed_at ?? null, state: config }
}

/**
 * Persist the A2P state. NOT best-effort: this row IS the OS's memory of the
 * brand/campaign registration with the carrier. Both writes dropped their result,
 * and supabase-js resolves a rejected write, so a failed save left the tenant's
 * registration progress silently un-recorded — the next read would re-derive an
 * earlier state and the operator would be told to redo a step that had already
 * been submitted. Returns whether it landed so callers can stop pretending.
 */
async function saveA2pState(svc: any, brokerageId: string, ref: A2pRef, state: A2pState): Promise<boolean> {
  // Strictly after the version read, so two saves in one millisecond still differ.
  const stamp = new Date(Math.max(Date.now(), (ref.version ? Date.parse(ref.version) : 0) + 1)).toISOString()
  const config = { ...state, updated_at: stamp }
  // A LIVE CLAIM BELONGS TO ITS RUN (wave 160 F6). A poll, a mock run or the loop's phase note that read the claimed row
  // used to save it anyway; that moved the version, the claimant's save after a paid POST was lost, and the next run paid again.
  if (!ref.holdsClaim && claimIsLive(ref.readClaim)) {
    ref.claimedElsewhere = true
    console.warn(`[a2p] state NOT saved for brokerage ${brokerageId}: another run holds the filing claim`)
    return false
  }
  if (ref.rowId) {
    // COMPARE-AND-SET (wave 160 F6): a run that read the row before another run wrote it cannot save over it — a stale
    // save used to erase a just-filed campaign sid, and the next tick filed (and paid) again.
    const { data, error } = ref.version
      ? await svc.from("platform_credentials").update({ config }).eq("id", ref.rowId).eq("config->>updated_at", ref.version).select("id")
      : await svc.from("platform_credentials").update({ config }).eq("id", ref.rowId).is("config->>updated_at", null).select("id")
    if (error) {
      ref.lastError = error.message
      console.error(`[a2p] state NOT saved for brokerage ${brokerageId}:`, error.message)
      return false
    }
    if ((data?.length ?? 0) === 0) {
      ref.claimedElsewhere = true
      console.warn(`[a2p] state NOT saved for brokerage ${brokerageId}: the record changed since it was read`)
      return false
    }
  } else {
    // Wave 83D — the new row's id is carried back on `ref`. Before, rowId stayed
    // null for the whole first run, so EVERY step's save INSERTED another
    // twilio_a2p row (profile, trust product, brand … each on its own row) and
    // the next load's .maybeSingle() hit several rows. Found by the
    // business-registration-loop proof's first tick.
    const { data, error } = await svc.from("platform_credentials").insert({
      brokerage_id: brokerageId, platform: "twilio_a2p",
      owner_type: "brokerage", owner_id: brokerageId, is_active: true, config,
    }).select("id").maybeSingle()
    if (error) {
      ref.lastError = error.message
      console.error(`[a2p] state NOT created for brokerage ${brokerageId}:`, error.message)
      return false
    }
    ref.rowId = (data as any)?.id ?? null
  }
  ref.version = stamp
  return true
}

const claimIsLive = (at: string | null | undefined): boolean => !!at && Date.now() - Date.parse(at) < 10 * 60_000

/**
 * ONE RUN AT A TIME creates, deletes or files at the carrier (wave 160 F6), 10DLC, toll-free and voice integrity alike. The
 * claim is a save like any other, so it is a compare-and-set: of two runs that read the same row, one wins. While it is live,
 * saveA2pState refuses every save by a run that does not hold it, and the compare-and-set refuses a run that read the row
 * before the claim. It expires after ten minutes, so an interrupted run never wedges the tenant; a slower claimant's save is
 * then judged by the compare-and-set alone (keepPaidResult records and escalates a loss). Returns null when this run now holds it, else why nothing may be filed.
 */
async function claimRegistration(svc: any, brokerageId: string, ref: A2pRef, state: A2pState): Promise<string | null> {
  const held = "Another run is filing this now — nothing was changed. Check again in a few minutes."
  if (ref.claimedElsewhere || claimIsLive(state.campaign_claimed_at)) return held
  state.campaign_claimed_at = new Date().toISOString()
  if (await saveA2pState(svc, brokerageId, ref, state)) { ref.holdsClaim = true; return null }
  state.campaign_claimed_at = null
  return ref.lastError ? `Nothing was filed — the registration record could not be claimed (${ref.lastError})` : held
}

const NOT_SAVED = "The registration record changed while this run was working, so this result was not saved."

/**
 * The carrier already has the object. A lost save here is how a second filing fee gets paid, so: put the id on the newest row
 * (never over another id), record it for a person (self_heal_events 'escalated' → the exception center), and never say ok.
 */
async function keepPaidResult(svc: any, brokerageId: string, ref: A2pRef, state: A2pState, what: string, fields: Partial<A2pState>): Promise<string | null> {
  if (await saveA2pState(svc, brokerageId, ref, state)) return null
  let recovered = false
  try {
    const fresh = await loadA2pState(svc, brokerageId)
    const missing = Object.fromEntries(Object.entries(fields).filter(([k]) => (fresh.state as Record<string, unknown>)[k] == null))
    recovered = await saveA2pState(svc, brokerageId, { ...fresh, holdsClaim: true }, { ...fresh.state, ...missing })
  } catch (e) { console.error("[a2p] recovery read failed:", e instanceof Error ? e.message : String(e)) }
  const reason = `${what} was accepted by the carrier but the registration record could not be saved (${JSON.stringify(fields)}); ${recovered ? "the id was then written onto the newest record" : "the id is NOT on the record"}. Check the carrier console before filing again.`
  const { recordSelfHeal } = await import("@/lib/kernel/self-heal-ledger")
  await recordSelfHeal(svc, { brokerageId, domain: "connector", subject: "phone:twilio_a2p", action: "a2p_paid_result_not_saved", outcome: "escalated", detail: { flow: "a2p_paid_result_not_saved", reason, ...fields } })
  return `${what} was filed with the carrier, but it could not be saved cleanly. It has been escalated; do not file it again.`
}

/** EVERY active number with a Twilio record, a page at a time (wave 160 F6: the runners read `.limit(10)`, so an eleventh
 *  line never joined the sender pool while the card said the registration was approved). */
async function activeTwilioNumbers(svc: any, brokerageId: string): Promise<{ ok: true; rows: Array<{ phone_number: string; twilio_number_sid: string }> } | { ok: false; error: string }> {
  const rows: Array<{ phone_number: string; twilio_number_sid: string }> = []
  for (let from = 0; ; from += 500) {
    const { data, error } = await svc.from("tenant_phone_numbers")
      .select("twilio_number_sid, phone_number").eq("brokerage_id", brokerageId).eq("is_active", true)
      .not("twilio_number_sid", "is", null).order("twilio_number_sid").range(from, from + 499)
    if (error) return { ok: false, error: error.message }
    rows.push(...((data ?? []) as Array<{ phone_number: string; twilio_number_sid: string }>).filter((n) => !!n.twilio_number_sid))
    if ((data?.length ?? 0) < 500) return { ok: true, rows }
  }
}

export interface A2pRunResult {
  ok: boolean
  state: A2pState
  advancedTo: A2pStep | "done"
  error?: string
  /** Another run holds the claim, or it could not be taken: nothing was filed or changed. */
  refused?: boolean
}

/**
 * Advance the tenant's A2P registration as far as it can go right now.
 * Idempotent + resumable: completed steps are skipped (their sids persist);
 * async carrier reviews (brand/campaign) are POLLED, never assumed. Any
 * Twilio validation error is persisted verbatim so the tenant sees exactly
 * what the carrier registry rejected. opts.mock makes NO provider write (wave
 * 160 F6): the chain's create calls are real TrustHub objects whatever the
 * brand flag says, so a mock reports the next step and stops.
 */
export async function runA2pRegistration(svc: any, brokerageId: string, opts?: { mock?: boolean; deps?: CarrierRunDeps; resume?: boolean }): Promise<A2pRunResult> {
  // Wave 140G: remember the provider's LAST answer so a failure is classified
  // from what Twilio actually said (status + error), never from our prose alone.
  const bound = bindTwilio(opts?.deps)
  const last: { status: number | null; error: string | null } = { status: null, error: null }
  const twilio = async <T = any>(creds: Creds, baseUrl: string, path: string, method: "GET" | "POST" | "DELETE", body?: Record<string, unknown>) => {
    const r = await bound<T>(creds, baseUrl, path, method, body)
    last.status = r.status ?? null
    last.error = r.error ?? null
    return r
  }
  const ref = await loadA2pState(svc, brokerageId)
  const state = ref.state
  let fingerprint: string | null = null
  let claimed = false
  const fail = async (error: string): Promise<A2pRunResult> => {
    const cls = classifyCarrierFailure(last, error)
    const s: A2pState = { ...state, last_error: error.slice(0, 400), last_error_class: cls, ...(claimed ? { campaign_claimed_at: null } : {}) }
    // A credential / compliance refusal HALTS the automatic retry (haltVerdict).
    if (cls === "credential" || cls === "compliance") { s.halted_at = new Date().toISOString(); s.halted_profile_fingerprint = fingerprint }
    await saveA2pState(svc, brokerageId, ref, s)
    return { ok: false, state: s, advancedTo: nextA2pStep(s), error }
  }

  // Prerequisites: business profile (derived from the brokerage's own profile
  // where the tenant typed nothing — wave 83D) + master + subaccount creds.
  const profileV = await resolveA2pProfile(svc, brokerageId)
  if (!profileV.ok) return fail(`Business profile incomplete — missing: ${profileV.missing.join(", ")}`)
  const profile = profileV.value
  fingerprint = profileFingerprint(profileV.draft)

  // Wave 140G: a halted tenant is NOT retried — no provider call, no save
  // (idempotent); the stored reason is the answer. An explicit resume (the
  // tenant's button / platform staff) or a corrected profile lifts it.
  const halt = haltVerdict(state, fingerprint, opts?.resume)
  if (halt.halted) return { ok: false, state, advancedTo: nextA2pStep(state), error: halt.reason }
  if (state.halted_at) { state.halted_at = null; state.halted_profile_fingerprint = null; state.last_error_class = undefined }

  const master = masterCreds(opts?.deps)
  if (!master) return fail("Twilio master account not configured (TWILIO_ACCOUNT_SID/AUTH_TOKEN)")

  const sub = await tenantCredsFor(svc, brokerageId, opts?.deps)
  if (!sub || sub.tier === "master") return fail("Tenant has no Twilio subaccount yet — provision a phone number first")

  // Every provider write below is behind the claim (claimRegistration).
  const claim = async (): Promise<A2pRunResult | null> => {
    if (claimed) return null
    const why = await claimRegistration(svc, brokerageId, ref, state)
    if (why) return { ok: false, state, advancedTo: nextA2pStep(state), error: why, refused: true }
    claimed = true
    return null
  }
  const release = () => { if (claimed) state.campaign_claimed_at = null }
  const lost = (error: string, refused = false): A2pRunResult => ({ ok: false, state, advancedTo: nextA2pStep(state), error, ...(refused ? { refused: true } : {}) })
  const keep = async (what: string, fields: Partial<A2pState>): Promise<A2pRunResult | null> => {
    const why = await keepPaidResult(svc, brokerageId, ref, state, what, fields)
    return why ? lost(why) : null
  }

  // RE-SUBMIT A FAILED CAMPAIGN, only on a person's resume: the carrier keeps one campaign per messaging service, so the
  // failed one is removed first. The hourly tick never deletes or re-files.
  if (opts?.resume && !opts.mock && state.campaign_sid && state.messaging_service_sid && (state.campaign_status ?? "").toUpperCase() === "FAILED") {
    const busy = await claim()
    if (busy) return busy
    const gone = await twilio({ accountSid: sub.accountSid, authToken: sub.authToken }, MESSAGING, `/v1/Services/${state.messaging_service_sid}/Compliance/Usa2p/${state.campaign_sid}`, "DELETE")
    if (!gone.ok && gone.status !== 404) return fail(`Could not remove the failed campaign (${gone.error ?? gone.status}) — it was not re-filed`)
    state.campaign_sid = undefined
    state.campaign_status = undefined
    state.last_error = null
    if (!(await saveA2pState(svc, brokerageId, ref, state))) return lost(NOT_SAVED)
  }

  // Walk as many steps as possible in one call.
  for (let guard = 0; guard < 8; guard++) {
    const step = nextA2pStep(state)
    if (step === "done") break
    // A MOCK run makes NO provider write (wave 160 F6): every step here creates or files something real at Twilio, so it
    // reports the next step and stops. Filing belongs to the real run.
    if (opts?.mock) {
      if (!(await saveA2pState(svc, brokerageId, ref, state))) return lost(NOT_SAVED, true)
      return { ok: true, state, advancedTo: step }
    }
    const busy = await claim()
    if (busy) return busy

    if (step === "customer_profile") {
      // Secondary customer profile: shell → business info + rep + address docs → evaluate → submit.
      const shell = await twilio<{ sid?: string }>(master, TRUSTHUB, "/v1/CustomerProfiles", "POST", {
        FriendlyName: `${profile.legalName} — A2P`, Email: profile.contactEmail, PolicySid: SECONDARY_PROFILE_POLICY,
      })
      if (!shell.ok || !shell.data?.sid) return fail(`Customer profile create failed: ${shell.error ?? shell.status}`)
      const cpSid = shell.data.sid

      const biz = await twilio<{ sid?: string }>(master, TRUSTHUB, "/v1/EndUsers", "POST", {
        FriendlyName: `${profile.legalName} business info`,
        Type: "customer_profile_business_information",
        // Wave 84D: business_type / industry / regions are the tenant's own
        // answers from the Branding page's Business registration card (they
        // were hard-coded "Limited Liability Corporation" / REAL_ESTATE /
        // USA_AND_CANADA for every tenant — a corporation was filed as an LLC).
        // Wave 86C: business_type / business_industry are the EXACT TrustHub values, from the one
        // mapping (twilioEntityWireValues) — a non-profit or government filer's industry is the
        // NOT_FOR_PROFIT / GOVERNMENT value Twilio requires, whatever the card defaulted.
        Attributes: JSON.stringify({
          business_name: profile.legalName, business_identity: "direct_customer",
          business_type: twilioEntityWireValues(profile).trusthubBusinessType,
          business_industry: twilioEntityWireValues(profile).trusthubIndustry,
          business_registration_identifier: "EIN", business_registration_number: profile.ein,
          business_regions_of_operation: profile.regionsOfOperation, website_url: profile.website,
          ...(profile.socialMediaUrl ? { social_media_profile_urls: profile.socialMediaUrl } : {}),
        }),
      })
      if (!biz.ok || !biz.data?.sid) return fail(`Business info failed: ${biz.error ?? biz.status}`)

      const rep = await twilio<{ sid?: string }>(master, TRUSTHUB, "/v1/EndUsers", "POST", {
        FriendlyName: `${profile.legalName} rep`,
        Type: "authorized_representative_1",
        Attributes: JSON.stringify({
          first_name: profile.contactFirstName, last_name: profile.contactLastName,
          email: profile.contactEmail, phone_number: profile.contactPhone,
          business_title: profile.contactTitle, job_position: profile.contactJobPosition,
        }),
      })
      if (!rep.ok || !rep.data?.sid) return fail(`Authorized rep failed: ${rep.error ?? rep.status}`)

      const addr = await twilio<{ sid?: string }>(master, "https://api.twilio.com", `/2010-04-01/Accounts/${master.accountSid}/Addresses.json`, "POST", {
        CustomerName: profile.legalName, Street: profile.street, ...(profile.street2 ? { StreetSecondary: profile.street2 } : {}), City: profile.city,
        Region: profile.region, PostalCode: profile.postalCode, IsoCountry: "US",
      })
      if (!addr.ok || !addr.data?.sid) return fail(`Address failed: ${addr.error ?? addr.status}`)
      const doc = await twilio<{ sid?: string }>(master, TRUSTHUB, "/v1/SupportingDocuments", "POST", {
        FriendlyName: `${profile.legalName} address`, Type: "customer_profile_address",
        Attributes: JSON.stringify({ address_sids: addr.data.sid }),
      })
      if (!doc.ok || !doc.data?.sid) return fail(`Address document failed: ${doc.error ?? doc.status}`)

      for (const objectSid of [biz.data.sid, rep.data.sid, doc.data.sid]) {
        const assign = await twilio(master, TRUSTHUB, `/v1/CustomerProfiles/${cpSid}/EntityAssignments`, "POST", { ObjectSid: objectSid })
        if (!assign.ok) return fail(`Profile assignment failed: ${assign.error ?? assign.status}`)
      }
      const evalR = await twilio<{ status?: string }>(master, TRUSTHUB, `/v1/CustomerProfiles/${cpSid}/Evaluations`, "POST", { PolicySid: SECONDARY_PROFILE_POLICY })
      if (!evalR.ok || evalR.data?.status !== "compliant") return fail(`Customer profile not compliant — check the business profile fields (Twilio: ${evalR.error ?? evalR.data?.status ?? "noncompliant"})`)
      const submit = await twilio(master, TRUSTHUB, `/v1/CustomerProfiles/${cpSid}`, "POST", { Status: "pending-review" })
      if (!submit.ok) return fail(`Customer profile submit failed: ${submit.error ?? submit.status}`)
      state.customer_profile_sid = cpSid
      state.last_error = null
      { const no = await keep("The customer profile", { customer_profile_sid: cpSid }); if (no) return no }
      continue
    }

    if (step === "trust_product") {
      const shell = await twilio<{ sid?: string }>(master, TRUSTHUB, "/v1/TrustProducts", "POST", {
        FriendlyName: `${profile.legalName} — A2P trust`, Email: profile.contactEmail, PolicySid: A2P_TRUST_POLICY,
      })
      if (!shell.ok || !shell.data?.sid) return fail(`Trust product create failed: ${shell.error ?? shell.status}`)
      const tpSid = shell.data.sid
      const msgProfile = await twilio<{ sid?: string }>(master, TRUSTHUB, "/v1/EndUsers", "POST", {
        FriendlyName: `${profile.legalName} messaging profile`,
        Type: "us_a2p_messaging_profile_information",
        // Wave 84D: company_type from the registration record (was hard-coded
        // "private"); a PUBLIC brand carries its listing and a brand contact
        // e-mail for TCR's 2FA attestation — and ONLY a public one (30796).
        // Wave 86C: the API's own spelling (`non_profit`, not the hyphenated form 84D stored —
        // Twilio error 30799), from the one mapping.
        Attributes: JSON.stringify({
          company_type: twilioEntityWireValues(profile).a2pCompanyType,
          ...(profile.companyType === "public" ? { stock_exchange: profile.stockExchange, stock_ticker: profile.stockTicker, brand_contact_email: profile.contactEmail } : {}),
        }),
      })
      if (!msgProfile.ok || !msgProfile.data?.sid) return fail(`Messaging profile failed: ${msgProfile.error ?? msgProfile.status}`)
      for (const objectSid of [state.customer_profile_sid!, msgProfile.data.sid]) {
        const assign = await twilio(master, TRUSTHUB, `/v1/TrustProducts/${tpSid}/EntityAssignments`, "POST", { ObjectSid: objectSid })
        if (!assign.ok) return fail(`Trust assignment failed: ${assign.error ?? assign.status}`)
      }
      const evalR = await twilio<{ status?: string }>(master, TRUSTHUB, `/v1/TrustProducts/${tpSid}/Evaluations`, "POST", { PolicySid: A2P_TRUST_POLICY })
      if (!evalR.ok || evalR.data?.status !== "compliant") return fail(`A2P trust product not compliant (Twilio: ${evalR.error ?? evalR.data?.status ?? "noncompliant"})`)
      const submit = await twilio(master, TRUSTHUB, `/v1/TrustProducts/${tpSid}`, "POST", { Status: "pending-review" })
      if (!submit.ok) return fail(`Trust product submit failed: ${submit.error ?? submit.status}`)
      state.trust_product_sid = tpSid
      { const no = await keep("The trust product", { trust_product_sid: tpSid }); if (no) return no }
      continue
    }

    if (step === "brand") {
      const brand = await twilio<{ sid?: string; status?: string }>(master, MESSAGING, "/v1/a2p/BrandRegistrations", "POST", {
        CustomerProfileBundleSid: state.customer_profile_sid!,
        A2PProfileBundleSid: state.trust_product_sid!,
      })
      if (!brand.ok || !brand.data?.sid) return fail(`Brand registration failed: ${brand.error ?? brand.status}`)
      state.brand_sid = brand.data.sid
      state.brand_status = brand.data.status ?? "PENDING"
      { const no = await keep("The brand registration", { brand_sid: state.brand_sid, brand_status: state.brand_status }); if (no) return no }
      continue
    }

    if (step === "messaging_service") {
      // Brand must clear review before the campaign; poll it here.
      const brand = await twilio<{ status?: string; failure_reason?: string }>(master, MESSAGING, `/v1/a2p/BrandRegistrations/${state.brand_sid}`, "GET")
      state.brand_status = brand.data?.status ?? state.brand_status
      if ((state.brand_status ?? "").toUpperCase() === "FAILED") {
        return fail(`Brand review FAILED: ${brand.data?.failure_reason ?? "see Twilio console"} — fix the business profile and re-run`)
      }
      const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")
      const ms = await twilio<{ sid?: string }>({ accountSid: sub.accountSid, authToken: sub.authToken }, MESSAGING, "/v1/Services", "POST", {
        FriendlyName: `${profile.legalName} — texting`,
        ...(appUrl ? { InboundRequestUrl: `${appUrl}/api/providers/inbound`, InboundMethod: "POST" } : {}),
      })
      if (!ms.ok || !ms.data?.sid) return fail(`Messaging service create failed: ${ms.error ?? ms.status}`)
      state.messaging_service_sid = ms.data.sid
      { const no = await keep("The messaging service", { messaging_service_sid: ms.data.sid }); if (no) return no }
      continue
    }

    if (step === "number_attached") {
      const numbers = await activeTwilioNumbers(svc, brokerageId)
      if (!numbers.ok) return fail(`Your phone numbers could not be read (${numbers.error}) — nothing was attached`)
      const sids = numbers.rows.map((n) => n.twilio_number_sid)
      if (sids.length === 0) return fail("No active tenant numbers to attach — provision a number first")
      for (const phoneSid of sids) {
        const attach = await twilio({ accountSid: sub.accountSid, authToken: sub.authToken }, MESSAGING, `/v1/Services/${state.messaging_service_sid}/PhoneNumbers`, "POST", { PhoneNumberSid: phoneSid })
        // 409/already-attached is fine — idempotent.
        if (!attach.ok && attach.status !== 409) return fail(`Number attach failed: ${attach.error ?? attach.status}`)
      }
      state.number_attached = true
      state.attached_number_sids = sids
      if (!(await saveA2pState(svc, brokerageId, ref, state))) return lost(NOT_SAVED)
      continue
    }

    if (step === "campaign") {
      // Wave 83D — RE-POLL the brand here. Before this, the brand was read only
      // inside the messaging_service step (once); every later run landed on
      // this step, saw the STALE "PENDING", and returned the honest pause below
      // before the end-of-run poll could execute — so the campaign was never
      // filed, not even by the human button. Found by the business-registration
      // loop proof walking the real machine tick by tick.
      if (!BRAND_TERMINAL.includes((state.brand_status ?? "").toUpperCase())) {
        const brand = await twilio<{ status?: string; failure_reason?: string }>(master, MESSAGING, `/v1/a2p/BrandRegistrations/${state.brand_sid}`, "GET")
        if (brand.ok && brand.data?.status) state.brand_status = brand.data.status
        if (brand.ok && brand.data?.failure_reason) state.last_error = String(brand.data.failure_reason).slice(0, 400)
      }
      if (BRAND_REJECTED.includes((state.brand_status ?? "").toUpperCase())) {
        // Wave 83D: a FAILED / SUSPENDED brand used to sit here as an "honest
        // pause" with last_error cleared — forever, with nothing telling the
        // tenant. It is a needs-input state: name it.
        return fail(`Brand review ${(state.brand_status ?? "").toUpperCase()}${state.last_error ? ` (${state.last_error})` : ""} — correct the business profile (legal name / EIN / address must match the IRS record), then the brand must be re-submitted by platform support (automatic brand re-submission is not built)`)
      }
      if ((state.brand_status ?? "").toUpperCase() !== "APPROVED") {
        // Honest pause: the campaign can't be filed until the brand clears.
        state.last_error = null
        release()
        if (!(await saveA2pState(svc, brokerageId, ref, state))) return lost(NOT_SAVED, !claimed)
        return { ok: true, state, advancedTo: "campaign" }
      }
      // CONTRACT-VERIFIED (Twilio Usa2p resource docs, July 2026):
      // MessageSamples is an ARRAY (2–5 samples, 20–1024 chars each — one
      // sample hard-fails); PrivacyPolicyUrl + TermsAndConditionsUrl are
      // REQUIRED since June 30, 2026 (400 without them); keyword opt-in
      // declared → OptInMessage + OptInKeywords required; SubscriberOptIn /
      // AgeGated / DirectLending are explicit booleans.
      const campaign = await twilio<{ sid?: string; campaign_status?: string }>(
        { accountSid: sub.accountSid, authToken: sub.authToken }, MESSAGING,
        `/v1/Services/${state.messaging_service_sid}/Compliance/Usa2p`, "POST", {
          BrandRegistrationSid: state.brand_sid!,
          Description: profile.useCaseDescription,
          MessageFlow: "Contacts opt in by texting or calling the office first, submitting a web form with consent language, or signing in at an open house with express written consent. Consent language and records are retained. Every message honors opt-out; STOP is processed immediately.",
          MessageSamples: [
            "Hi {first name}, confirming your showing at {address} tomorrow at {time}. Reply C to confirm or R to reschedule. Reply STOP to opt out.",
            `Hi {first name}, this is ${profile.brandName}. The open house at {address} starts at {time} — see you there! Reply STOP to opt out.`,
          ],
          UsAppToPersonUsecase: "LOW_VOLUME",
          HasEmbeddedLinks: true,
          HasEmbeddedPhone: true,
          SubscriberOptIn: true,
          AgeGated: false,
          DirectLending: false,
          OptInMessage: `${profile.brandName}: You're opted in to appointment and listing updates (up to 4 msgs/mo). Msg&data rates may apply. Reply HELP for help, STOP to opt out.`,
          OptInKeywords: ["START", "YES", "UNSTOP"],
          PrivacyPolicyUrl: profile.privacyPolicyUrl,
          TermsAndConditionsUrl: profile.termsUrl,
        })
      if (!campaign.ok || !campaign.data?.sid) return fail(`Campaign create failed: ${campaign.error ?? campaign.status}`)
      state.campaign_sid = campaign.data.sid
      state.campaign_status = campaign.data.campaign_status ?? "PENDING"
      state.last_error = null
      { const no = await keep("The campaign", { campaign_sid: state.campaign_sid, campaign_status: state.campaign_status }); if (no) return no }
      continue
    }
  }

  // Poll async reviews on every run so the status line stays honest. Wave 83D:
  // poll the brand while it is NOT terminal — the old `=== "PENDING"` test
  // never re-read a brand in IN_REVIEW (TCR manual vetting, 7+ business days),
  // so such a tenant's campaign could never be filed.
  if (state.brand_sid && !BRAND_TERMINAL.includes((state.brand_status ?? "").toUpperCase())) {
    const brand = await twilio<{ status?: string }>(master, MESSAGING, `/v1/a2p/BrandRegistrations/${state.brand_sid}`, "GET")
    if (brand.ok && brand.data?.status) state.brand_status = brand.data.status
  }
  // Wave 83D: numbers that arrived AFTER the first attach (a second purchase, a
  // completed port) join the messaging service's sender pool too.
  if (!opts?.mock && state.messaging_service_sid && state.number_attached) {
    const live = await activeTwilioNumbers(svc, brokerageId)
    if (live.ok) {
      const have = new Set(state.attached_number_sids ?? [])
      const fresh = live.rows.filter((n) => !have.has(n.twilio_number_sid) && !isTollFreeNumber(n.phone_number)).map((n) => n.twilio_number_sid)
      if (fresh.length) {
        const busy = await claim()
        if (busy) return busy
      }
      for (const phoneSid of fresh) {
        const attach = await twilio({ accountSid: sub.accountSid, authToken: sub.authToken }, MESSAGING, `/v1/Services/${state.messaging_service_sid}/PhoneNumbers`, "POST", { PhoneNumberSid: phoneSid })
        if (!attach.ok && attach.status !== 409) return fail(`Number attach failed: ${attach.error ?? attach.status}`)
        have.add(phoneSid)
      }
      state.attached_number_sids = [...have]
    }
  }
  if (state.campaign_sid && !["VERIFIED", "APPROVED", "FAILED"].includes((state.campaign_status ?? "").toUpperCase())) {
    // Poll by the campaign's OWN sid (returned at creation) — never a constant.
    const c = await twilio<{ campaign_status?: string }>({ accountSid: sub.accountSid, authToken: sub.authToken }, MESSAGING,
      `/v1/Services/${state.messaging_service_sid}/Compliance/Usa2p/${state.campaign_sid}`, "GET")
    if (c.ok && c.data?.campaign_status) state.campaign_status = c.data.campaign_status
  }
  release()
  if (!(await saveA2pState(svc, brokerageId, ref, state))) return lost(NOT_SAVED, !claimed)
  return { ok: true, state, advancedTo: nextA2pStep(state) }
}

// ── Voice integrity: CNAM + SHAKEN/STIR (appended step, after campaign) ──────
// Carriers now label unsigned/unnamed business calls "Spam Likely" — the voice
// twin of unregistered SMS. Both registrations ride the SAME TrustHub customer
// profile the A2P machine already filed, so this is an APPENDED step of the
// same machine, persisted in the same platform_credentials 'twilio_a2p' jsonb:
//   CNAM         — TrustProduct (policy RNf3db…) + 'cnam_information' EndUser
//                  (cnam_display_name, 15-char carrier cap) + number assignment
//   SHAKEN/STIR  — TrustProduct (policy RN7a97…) + number assignment (no extra
//                  end user; the customer profile IS the identity)
// CONTRACT-VERIFIED against Twilio's current docs (July 2026): both policy SIDs
// are Twilio-published constants; numbers must be ChannelEndpointAssigned to
// the CUSTOMER PROFILE before a trust product will accept them; bundles are
// evaluated then submitted (Status pending-review) and reviewed async — status
// is polled by bundle sid on every run, never fabricated. Unlike the brand,
// TrustHub has NO Mock flag here, so opts.mock stops BEFORE ANY WRITE (wave 160
// F6: it used to create real draft bundles); a draft already on file is
// submitted by the next real run. Without master creds the
// runner fails honestly ("not configured") — nothing is ever marked registered.

const CNAM_TRUST_POLICY = "RNf3db3cd1fe25fcfd3c3ded065c8fea53"
const SHAKEN_TRUST_POLICY = "RN7a97559effdf62d00f4298208492a5ea"
/** Carrier CNAM display-name cap (15 characters). */
export const CNAM_DISPLAY_NAME_MAX = 15

export type VoiceIntegrityStep = "cnam" | "shaken"

/** PURE: voice integrity registers only AFTER the campaign clears review. */
export function a2pCampaignApproved(s: A2pState): boolean {
  const st = (s.campaign_status ?? "").toUpperCase()
  return !!s.campaign_sid && (st === "VERIFIED" || st === "APPROVED")
}

/** PURE: the next voice-integrity step given persisted state (resumable). */
export function nextVoiceIntegrityStep(s: A2pState): VoiceIntegrityStep | "done" {
  if (!s.cnam_trust_product_sid) return "cnam"
  if (!s.shaken_trust_product_sid) return "shaken"
  return "done"
}

/** PURE: one honest status line for the board/settings. */
export function describeVoiceIntegrityState(s: A2pState): string {
  if (!a2pCampaignApproved(s)) return "Awaiting A2P campaign approval — CNAM and SHAKEN/STIR register afterward on the same TrustHub profile."
  const part = (label: string, sid?: string, status?: string) =>
    `${label} ${sid ? (status ?? "pending-review") : "not filed"}`
  const line = `${part("CNAM", s.cnam_trust_product_sid, s.cnam_status)} · ${part("SHAKEN/STIR", s.shaken_trust_product_sid, s.shaken_status)}`
  return s.voice_integrity_error ? `${line} — last error: ${s.voice_integrity_error}` : line
}

export interface VoiceIntegrityRunResult {
  ok: boolean
  state: A2pState
  advancedTo: VoiceIntegrityStep | "done"
  error?: string
}

/** Idempotent: assign each PN to a bundle, skipping ones already assigned. */
async function assignNumbersToBundle(master: Creds, bundlePath: string, phoneSids: string[]): Promise<string | null> {
  const existing = await twilio<{ results?: Array<{ channel_endpoint_sid?: string }> }>(
    master, TRUSTHUB, `${bundlePath}/ChannelEndpointAssignments?PageSize=1000`, "GET")
  const have = new Set(((existing.ok ? existing.data?.results : null) ?? []).map((r) => r.channel_endpoint_sid).filter(Boolean))
  for (const pn of phoneSids) {
    if (have.has(pn)) continue
    const r = await twilio(master, TRUSTHUB, `${bundlePath}/ChannelEndpointAssignments`, "POST", {
      ChannelEndpointType: "phone-number", ChannelEndpointSid: pn,
    })
    // 409/already-assigned is fine — idempotent.
    if (!r.ok && r.status !== 409) return `Number assignment failed on ${bundlePath.split("/").slice(-1)[0]}: ${r.error ?? r.status}`
  }
  return null
}

/**
 * Register CNAM + SHAKEN/STIR for a tenant whose A2P campaign is approved.
 * Resumable and idempotent exactly like runA2pRegistration: completed bundles
 * are skipped (sids persist in the SAME twilio_a2p jsonb), drafts on file
 * are submitted on the next real run, and async reviews are polled.
 */
export async function runVoiceIntegrityRegistration(svc: any, brokerageId: string, opts?: { mock?: boolean }): Promise<VoiceIntegrityRunResult> {
  const ref = await loadA2pState(svc, brokerageId)
  const state = ref.state
  let claimed = false
  const fail = async (error: string): Promise<VoiceIntegrityRunResult> => {
    const s = { ...state, voice_integrity_error: error.slice(0, 400), ...(claimed ? { campaign_claimed_at: null } : {}) }
    await saveA2pState(svc, brokerageId, ref, s)
    return { ok: false, state: s, advancedTo: nextVoiceIntegrityStep(s), error }
  }

  if (!a2pCampaignApproved(state)) return fail("A2P campaign not yet carrier-approved — voice integrity (CNAM + SHAKEN/STIR) registers AFTER campaign approval")
  if (!state.customer_profile_sid) return fail("No TrustHub customer profile on file — run A2P registration first")

  const profileV = await resolveA2pProfile(svc, brokerageId)
  if (!profileV.ok) return fail(`Business profile incomplete — missing: ${profileV.missing.join(", ")}`)
  const profile = profileV.value

  const masterSid = process.env.TWILIO_ACCOUNT_SID
  const masterToken = process.env.TWILIO_AUTH_TOKEN
  if (!masterSid || !masterToken) return fail("Twilio master account not configured (TWILIO_ACCOUNT_SID/AUTH_TOKEN) — nothing was filed")
  const master: Creds = { accountSid: masterSid, authToken: masterToken }

  const numbers = await activeTwilioNumbers(svc, brokerageId)
  if (!numbers.ok) return fail(`Your phone numbers could not be read (${numbers.error}) — nothing was filed`)
  const phoneSids = numbers.rows.map((n) => n.twilio_number_sid)
  if (phoneSids.length === 0) return fail("No active tenant numbers to register — provision a number first")

  // Every step below writes at Twilio: a mock stops here, and a real run takes the claim first (wave 160 F6).
  if (opts?.mock) return { ok: true, state, advancedTo: nextVoiceIntegrityStep(state) }
  const busy = await claimRegistration(svc, brokerageId, ref, state)
  if (busy) return { ok: false, state, advancedTo: nextVoiceIntegrityStep(state), error: busy }
  claimed = true

  // Prerequisite: numbers must belong to the CUSTOMER PROFILE before either
  // trust product will accept them (Twilio eligibility rule).
  const cpAssignErr = await assignNumbersToBundle(master, `/v1/CustomerProfiles/${state.customer_profile_sid}`, phoneSids)
  if (cpAssignErr) return fail(cpAssignErr)

  const registerBundle = async (
    kind: VoiceIntegrityStep,
    policySid: string,
    extraEntitySids: string[],
  ): Promise<{ sid: string; status: string } | { error: string }> => {
    const label = kind === "cnam" ? "CNAM" : "SHAKEN/STIR"
    const shell = await twilio<{ sid?: string; status?: string }>(master, TRUSTHUB, "/v1/TrustProducts", "POST", {
      FriendlyName: `${profile.legalName} — ${label}`, Email: profile.contactEmail, PolicySid: policySid,
    })
    if (!shell.ok || !shell.data?.sid) return { error: `${label} trust product create failed: ${shell.error ?? shell.status}` }
    const tpSid = shell.data.sid
    for (const objectSid of [state.customer_profile_sid!, ...extraEntitySids]) {
      const assign = await twilio(master, TRUSTHUB, `/v1/TrustProducts/${tpSid}/EntityAssignments`, "POST", { ObjectSid: objectSid })
      if (!assign.ok) return { error: `${label} assignment failed: ${assign.error ?? assign.status}` }
    }
    const numErr = await assignNumbersToBundle(master, `/v1/TrustProducts/${tpSid}`, phoneSids)
    if (numErr) return { error: numErr }
    const evalR = await twilio<{ status?: string }>(master, TRUSTHUB, `/v1/TrustProducts/${tpSid}/Evaluations`, "POST", { PolicySid: policySid })
    if (!evalR.ok || evalR.data?.status !== "compliant") return { error: `${label} bundle not compliant (Twilio: ${evalR.error ?? evalR.data?.status ?? "noncompliant"})` }
    const submit = await twilio<{ status?: string }>(master, TRUSTHUB, `/v1/TrustProducts/${tpSid}`, "POST", { Status: "pending-review" })
    if (!submit.ok) return { error: `${label} submit failed: ${submit.error ?? submit.status}` }
    return { sid: tpSid, status: submit.data?.status ?? "pending-review" }
  }

  // ── CNAM ──
  if (!state.cnam_trust_product_sid) {
    const endUser = await twilio<{ sid?: string }>(master, TRUSTHUB, "/v1/EndUsers", "POST", {
      FriendlyName: `${profile.legalName} caller ID`,
      Type: "cnam_information",
      Attributes: JSON.stringify({ cnam_display_name: profile.brandName.slice(0, CNAM_DISPLAY_NAME_MAX).trim() }),
    })
    if (!endUser.ok || !endUser.data?.sid) return fail(`CNAM display-name end user failed: ${endUser.error ?? endUser.status}`)
    const r = await registerBundle("cnam", CNAM_TRUST_POLICY, [endUser.data.sid])
    if ("error" in r) return fail(r.error)
    state.cnam_trust_product_sid = r.sid
    state.cnam_status = r.status
    state.voice_integrity_error = null
    const no = await keepPaidResult(svc, brokerageId, ref, state, "The caller-ID registration", { cnam_trust_product_sid: r.sid, cnam_status: r.status })
    if (no) return { ok: false, state, advancedTo: nextVoiceIntegrityStep(state), error: no }
  }

  // ── SHAKEN/STIR ──
  if (!state.shaken_trust_product_sid) {
    const r = await registerBundle("shaken", SHAKEN_TRUST_POLICY, [])
    if ("error" in r) return fail(r.error)
    state.shaken_trust_product_sid = r.sid
    state.shaken_status = r.status
    state.voice_integrity_error = null
    const no = await keepPaidResult(svc, brokerageId, ref, state, "The call-signing registration", { shaken_trust_product_sid: r.sid, shaken_status: r.status })
    if (no) return { ok: false, state, advancedTo: nextVoiceIntegrityStep(state), error: no }
  }

  // Drafts left by a mock run: submit on a real run; then poll async reviews
  // so the board's status stays honest (terminal: twilio-approved/-rejected).
  const bundles: Array<[VoiceIntegrityStep, string, "cnam_status" | "shaken_status"]> = [
    ["cnam", state.cnam_trust_product_sid!, "cnam_status"],
    ["shaken", state.shaken_trust_product_sid!, "shaken_status"],
  ]
  for (const [kind, sid, key] of bundles) {
    if ((state[key] ?? "draft") === "draft") {
      const submit = await twilio<{ status?: string }>(master, TRUSTHUB, `/v1/TrustProducts/${sid}`, "POST", { Status: "pending-review" })
      if (!submit.ok) return fail(`${kind === "cnam" ? "CNAM" : "SHAKEN/STIR"} submit failed: ${submit.error ?? submit.status}`)
      state[key] = submit.data?.status ?? "pending-review"
    } else if (!["twilio-approved", "twilio-rejected", "draft"].includes(state[key] ?? "")) {
      const poll = await twilio<{ status?: string }>(master, TRUSTHUB, `/v1/TrustProducts/${sid}`, "GET")
      if (poll.ok && poll.data?.status) state[key] = poll.data.status
    }
  }
  state.voice_integrity_error = null
  state.campaign_claimed_at = null
  if (!(await saveA2pState(svc, brokerageId, ref, state))) return { ok: false, state, advancedTo: nextVoiceIntegrityStep(state), error: NOT_SAVED }
  return { ok: true, state, advancedTo: nextVoiceIntegrityStep(state) }
}

// ── TOLL-FREE VERIFICATION (wave 81D) ────────────────────────────────────────
// A toll-free number (8xx) is NOT registered through 10DLC — it is VERIFIED
// through Twilio's Tollfree Verifications resource
// (POST https://messaging.twilio.com/v1/Tollfree/Verifications; Exa,
// 2026-09-24: unverified toll-free traffic is BLOCKED since 2023-11-08 /
// 2024-01-31; statuses PENDING_REVIEW → IN_REVIEW → TWILIO_APPROVED |
// TWILIO_REJECTED, polled by sid). Same business profile, same
// platform_credentials 'twilio_a2p' jsonb, same honesty: nothing is marked
// verified that Twilio did not say.

const TOLLFREE_PREFIXES = ["800", "833", "844", "855", "866", "877", "888"] as const

/** PURE: is this E.164 (or 10/11-digit) number a US toll-free number? */
export function isTollFreeNumber(phone: string | null | undefined): boolean {
  const d = (phone ?? "").replace(/\D/g, "")
  const ten = d.length === 11 && d.startsWith("1") ? d.slice(1) : d
  return ten.length === 10 && (TOLLFREE_PREFIXES as readonly string[]).includes(ten.slice(0, 3))
}

// Module-private (wave 81 integration, opposite-missing C3): no importer existed; the
// terminal list below is its reader, so a status outside the vocabulary cannot be terminal.
type TollfreeStatus = "PENDING_REVIEW" | "IN_REVIEW" | "TWILIO_APPROVED" | "TWILIO_REJECTED"
const TOLLFREE_TERMINAL: readonly TollfreeStatus[] = ["TWILIO_APPROVED", "TWILIO_REJECTED"]

/** PURE: one honest status line for the toll-free lane. */
export function describeTollfreeState(s: A2pState): string {
  if (!s.tollfree_verification_sid) return `Toll-free verification not yet submitted.${s.tollfree_error ? ` Last error: ${s.tollfree_error}` : ""}`
  const st = (s.tollfree_status ?? "PENDING_REVIEW").toUpperCase()
  if (st === "TWILIO_APPROVED") return "Toll-free number verified — carrier-approved texting is active."
  if (st === "TWILIO_REJECTED") return `Toll-free verification REJECTED${s.tollfree_error ? `: ${s.tollfree_error}` : ""} — fix the profile / opt-in evidence and resubmit.`
  return `Toll-free verification under carrier review (${st}). Sending is restricted until approved.`
}

/** PURE (wave 84D): Twilio Tollfree Verifications BusinessType from the
 *  registration record (was hard-coded PRIVATE_PROFIT for every tenant).
 *  Wave 86C: it no longer spells anything itself — it reads the one mapping,
 *  lib/branding/business-registration.ts twilioEntityWireValues, so the toll-free
 *  NON_PROFIT and the A2P `non_profit` can never drift apart again (84D compared
 *  against the hyphenated "non-profit" here). */
export function tollfreeBusinessType(p: Pick<A2pBusinessProfile, "businessType" | "companyType">): TollfreeBusinessType {
  return twilioEntityWireValues({ businessType: p.businessType, industry: "", companyType: p.companyType }).tollfreeBusinessType
}

/** PURE (wave 84D): the HELP reply names the brokerage's support line when the
 *  brokerage record has one (brokerages.phone / email via the branding card). */
function helpContact(p: Pick<A2pBusinessProfile, "supportPhone" | "supportEmail">): string {
  const via = p.supportPhone || p.supportEmail
  return via ? `for help contact ${via}; ` : "reply HELP for help or "
}

export interface TollfreeRunResult { ok: boolean; state: A2pState; status: string | null; error?: string; /** another run holds the claim, or it could not be taken: nothing was filed */ refused?: boolean }

/**
 * Submit (once) and poll the toll-free verification for the tenant's toll-free
 * number(s). Idempotent: an existing verification sid is polled, never
 * re-filed. Needs the SAME complete business profile the 10DLC machine needs.
 */
export async function runTollfreeVerification(svc: any, brokerageId: string, opts?: { mock?: boolean; deps?: CarrierRunDeps; resume?: boolean }): Promise<TollfreeRunResult> {
  // Wave 140G: same classification + halt rule as the 10DLC lane (one tenant,
  // one halt — a credential refusal stops both lanes until a human resumes).
  const bound = bindTwilio(opts?.deps)
  const last: { status: number | null; error: string | null } = { status: null, error: null }
  const twilio = async <T = any>(creds: Creds, baseUrl: string, path: string, method: "GET" | "POST" | "DELETE", body?: Record<string, unknown>) => {
    const r = await bound<T>(creds, baseUrl, path, method, body)
    last.status = r.status ?? null
    last.error = r.error ?? null
    return r
  }
  const ref = await loadA2pState(svc, brokerageId)
  const state = ref.state
  let fingerprint: string | null = null
  let claimed = false
  const fail = async (error: string): Promise<TollfreeRunResult> => {
    const cls = classifyCarrierFailure(last, error)
    const s: A2pState = { ...state, tollfree_error: error.slice(0, 400), last_error_class: cls, ...(claimed ? { campaign_claimed_at: null } : {}) }
    if (cls === "credential" || cls === "compliance") { s.halted_at = new Date().toISOString(); s.halted_profile_fingerprint = fingerprint }
    await saveA2pState(svc, brokerageId, ref, s)
    return { ok: false, state: s, status: s.tollfree_status ?? null, error }
  }

  const profileV = await resolveA2pProfile(svc, brokerageId)
  if (!profileV.ok) return fail(`Business profile incomplete — missing: ${profileV.missing.join(", ")}`)
  const profile = profileV.value
  fingerprint = profileFingerprint(profileV.draft)

  const halt = haltVerdict(state, fingerprint, opts?.resume)
  if (halt.halted) return { ok: false, state, status: state.tollfree_status ?? null, error: halt.reason }
  if (state.halted_at) { state.halted_at = null; state.halted_profile_fingerprint = null; state.last_error_class = undefined }

  const creds = await tenantCredsFor(svc, brokerageId, opts?.deps)
  if (!creds) return fail("Twilio not configured for this tenant — nothing was filed")

  // Poll an existing verification by its own sid (never a constant).
  if (state.tollfree_verification_sid) {
    if (!TOLLFREE_TERMINAL.includes((state.tollfree_status ?? "").toUpperCase() as TollfreeStatus)) {
      const poll = await twilio<{ status?: string; rejection_reason?: string }>({ accountSid: creds.accountSid, authToken: creds.authToken }, MESSAGING, `/v1/Tollfree/Verifications/${state.tollfree_verification_sid}`, "GET")
      if (poll.ok && poll.data?.status) {
        state.tollfree_status = poll.data.status
        if (poll.data.status.toUpperCase() === "TWILIO_REJECTED") state.tollfree_error = (poll.data.rejection_reason ?? "rejected — see Twilio console").slice(0, 400)
      }
    }
    if (!(await saveA2pState(svc, brokerageId, ref, state))) return { ok: false, state, status: state.tollfree_status ?? null, error: NOT_SAVED, refused: true }
    return { ok: true, state, status: state.tollfree_status ?? null }
  }

  const numbers = await activeTwilioNumbers(svc, brokerageId)
  if (!numbers.ok) return fail(`Your phone numbers could not be read (${numbers.error}) — nothing was filed`)
  const tollFree = numbers.rows.find((n) => isTollFreeNumber(n.phone_number))
  if (!tollFree) return fail("No active toll-free number to verify — provision one first")

  if (opts?.mock) {
    // Honest mock: the form is validated and nothing is filed; state records
    // the intent so a later real run submits.
    state.tollfree_error = null
    if (!(await saveA2pState(svc, brokerageId, ref, state))) return { ok: false, state, status: null, error: NOT_SAVED, refused: true }
    return { ok: true, state, status: null }
  }

  // CONTRACT (Twilio Tollfree Verifications, 2026-09-24 docs): business identity
  // + contact + opt-in evidence + use case + samples + volume + the number's SID;
  // Privacy/Terms URLs and the EIN (BusinessRegistrationNumber/Authority) are
  // required for every business type but SOLE_PROPRIETOR.
  const busy = await claimRegistration(svc, brokerageId, ref, state)
  if (busy) return { ok: false, state, status: null, error: busy, refused: true }
  claimed = true
  const created = await twilio<{ sid?: string; status?: string }>({ accountSid: creds.accountSid, authToken: creds.authToken }, MESSAGING, "/v1/Tollfree/Verifications", "POST", {
    BusinessName: profile.legalName,
    BusinessWebsite: profile.website,
    BusinessStreetAddress: profile.street,
    BusinessCity: profile.city,
    BusinessStateProvinceRegion: profile.region,
    BusinessPostalCode: profile.postalCode,
    BusinessCountry: "US",
    BusinessContactFirstName: profile.contactFirstName,
    BusinessContactLastName: profile.contactLastName,
    BusinessContactEmail: profile.contactEmail,
    BusinessContactPhone: profile.contactPhone,
    NotificationEmail: profile.contactEmail,
    UseCaseCategories: ["CUSTOMER_CARE", "ACCOUNT_NOTIFICATIONS"],
    UseCaseSummary: profile.useCaseDescription,
    ProductionMessageSample: `Hi {first name}, this is ${profile.brandName}. Confirming your showing at {address} tomorrow at {time}. Reply C to confirm or R to reschedule. Reply STOP to opt out.`,
    OptInImageUrls: [profile.website],
    OptInType: "WEB_FORM",
    MessageVolume: "1,000",
    TollfreePhoneNumberSid: tollFree.twilio_number_sid,
    PrivacyPolicyUrl: profile.privacyPolicyUrl,
    TermsAndConditionsUrl: profile.termsUrl,
    BusinessRegistrationNumber: profile.ein,
    BusinessRegistrationAuthority: "EIN",
    BusinessRegistrationCountry: "US",
    BusinessType: tollfreeBusinessType(profile),
    OptInKeywords: ["START", "YES"],
    HelpMessageSample: `${profile.brandName}: ${helpContact(profile)}reply STOP to opt out. Msg&data rates may apply.`,
    OptInConfirmationMessage: `${profile.brandName}: You're opted in to appointment and listing updates. Msg&data rates may apply. Reply HELP for help, STOP to opt out.`,
  })
  if (!created.ok || !created.data?.sid) return fail(`Toll-free verification submit failed: ${created.error ?? created.status}`)
  state.tollfree_verification_sid = created.data.sid
  state.tollfree_status = created.data.status ?? "PENDING_REVIEW"
  state.tollfree_error = null
  state.campaign_claimed_at = null
  const notKept = await keepPaidResult(svc, brokerageId, ref, state, "The toll-free verification", { tollfree_verification_sid: state.tollfree_verification_sid, tollfree_status: state.tollfree_status })
  if (notKept) return { ok: false, state, status: state.tollfree_status, error: notKept }
  return { ok: true, state, status: state.tollfree_status }
}

// ── AUTOMATIC KICK-OFF AFTER A PURCHASE / PORT-IN (wave 81D) ─────────────────
// Owner: "automatic registering business after phone number purchase/port over
// so can use the phone/test feature." Until this wave the step machine ran only
// when a human pressed "Run / resume registration". Now the number pipeline
// (lib/voice/number-provisioning.ts provisionNumber) and the port-in door
// (app/actions/phone-provisioning.ts manuallyAddAgentPhone) call this the
// moment a number lands: best-effort, NEVER blocks or undoes the purchase,
// audited on phone_number_events, and HONEST when the business profile is
// incomplete — it says which fields the tenant still owes instead of pretending
// a registration is under way.

export interface CarrierKickoffResult {
  kicked: boolean
  lane: "10dlc" | "tollfree"
  statusLine: string
  reason?: string
}

export async function kickCarrierRegistration(svc: any, args: { brokerageId: string; phoneNumber: string; trigger: "purchased" | "ported_in" | "manually_added"; deps?: CarrierRunDeps }): Promise<CarrierKickoffResult> {
  const lane: CarrierKickoffResult["lane"] = isTollFreeNumber(args.phoneNumber) ? "tollfree" : "10dlc"
  let result: CarrierKickoffResult
  try {
    // Wave 83D: the profile is DERIVED from the brokerage's own record first
    // (resolveA2pProfile); only what no record holds is asked of the tenant.
    const profileV = await resolveA2pProfile(svc, args.brokerageId)
    if (!profileV.ok) {
      result = { kicked: false, lane, statusLine: `Business registration waiting on the business profile — missing: ${profileV.missing.join(", ")} (${BUSINESS_REGISTRATION_SETTINGS_LABEL}). It resumes on its own once these are saved.`, reason: "profile_incomplete" }
    } else if (lane === "tollfree") {
      const r = await runTollfreeVerification(svc, args.brokerageId, { deps: args.deps })
      result = { kicked: r.ok, lane, statusLine: describeTollfreeState(r.state), reason: r.error }
    } else {
      const r = await runA2pRegistration(svc, args.brokerageId, { deps: args.deps })
      // The purchase door says what the card says: an approved campaign that does not cover THIS number yet is still filing.
      const { data: line, error: lineError } = await svc.from("tenant_phone_numbers").select("twilio_number_sid").eq("brokerage_id", args.brokerageId).eq("phone_number", args.phoneNumber).limit(1)
      const sid = lineError ? null : ((line ?? [])[0]?.twilio_number_sid ?? null)
      result = { kicked: r.ok, lane, statusLine: awaitingSenderPool(r.state, args.phoneNumber, sid) ? poolLine(sid) : describeA2pState(r.state), reason: r.error }
    }
  } catch (err) {
    result = { kicked: false, lane, statusLine: "Business registration could not start — it will resume from Phone settings.", reason: (err as Error)?.message ?? "unknown" }
  }
  // Audit line on the SAME table the manual button writes (event_type from the
  // live CHECK — webhooks_bound is the value the a2p_registration source has
  // always used; the source names this automatic path).
  const { error } = await svc.from("phone_number_events").insert({
    brokerage_id: args.brokerageId, phone_number: args.phoneNumber,
    event_type: "webhooks_bound", source: "a2p_auto_kickoff",
    notes: `auto ${lane} registration after ${args.trigger}: ${result.kicked ? "kicked" : "not kicked"} — ${result.statusLine}${result.reason ? ` (${result.reason.slice(0, 160)})` : ""}`.slice(0, 500),
  })
  if (error) console.warn("[a2p] auto-kickoff audit line refused:", error.message)
  return result
}

// ── THE PHONE TEST FEATURE IS GATED ON REGISTRATION (wave 81D) ───────────────

export interface PhoneTestReadiness {
  ready: boolean
  /** Which lanes the tenant's active numbers need, and each lane's status. */
  lanes: Array<{ lane: "10dlc" | "tollfree"; registered: boolean; statusLine: string }>
  reason: string | null
  /** Wave 159 round QZ (lane WE): EVERYTHING still standing between the tenant and the test, in plain words — the card listed
   *  only the missing number while saying it "says what is still outstanding", and the test also waits for the registration
   *  approval. Empty when ready, and when the state could not be read (then `reason` says why). */
  outstanding: string[]
}

/** The number item of the test's outstanding list (step 1 of Phone & ISA Voice). */
export const PHONE_TEST_NEEDS_NUMBER = "A phone number — pick a local number or move your number here (step 1)."

/** PURE, FAIL-CLOSED: the test feature runs only when EVERY lane the tenant's
 *  active numbers need is carrier-registered. No numbers → not ready. With no number, the outstanding list names the number AND
 *  the registration approval the test then waits for — the approval of the lane a local number needs (10DLC, the default kind
 *  step 1 searches) or, when that one is approved already and toll-free is not, the toll-free one; nothing about registration
 *  when both are approved already. */
export function assessPhoneTestReadiness(state: A2pState, numbers: ReadonlyArray<{ phone_number: string; twilio_number_sid?: string | null }>): PhoneTestReadiness {
  if (!numbers.length) {
    const localOk = a2pCampaignApproved(state)
    const tollfreeOk = (state.tollfree_status ?? "").toUpperCase() === "TWILIO_APPROVED"
    const registration = !localOk
      ? ["Business texting registration approved by the carriers (step 2) — filed for you once there is a number and the business details are complete."]
      : !tollfreeOk
        ? ["Only if the number is toll-free: its own texting verification, approved by the carriers (local numbers are approved already)."]
        : []
    return { ready: false, lanes: [], reason: "No active phone number yet — buy a number or move yours here first.", outstanding: [PHONE_TEST_NEEDS_NUMBER, ...registration] }
  }
  const needTollfree = numbers.some((n) => isTollFreeNumber(n.phone_number))
  const needLocal = numbers.some((n) => !isTollFreeNumber(n.phone_number))
  const lanes: PhoneTestReadiness["lanes"] = []
  const waiting = numbers.filter((n) => awaitingSenderPool(state, n.phone_number, n.twilio_number_sid))
  const unpooled = waiting.length
  const stuck = waiting.some((n) => !n.twilio_number_sid)
  if (needLocal) lanes.push({ lane: "10dlc", registered: a2pCampaignApproved(state) && !unpooled, statusLine: unpooled ? `${unpooled} number${unpooled === 1 ? "" : "s"}: ${stuck ? NO_NUMBER_SID_LINE : AWAITING_POOL_LINE}` : describeA2pState(state) })
  if (needTollfree) lanes.push({ lane: "tollfree", registered: (state.tollfree_status ?? "").toUpperCase() === "TWILIO_APPROVED", statusLine: describeTollfreeState(state) })
  const blocked = lanes.filter((l) => !l.registered)
  const outstanding = blocked.map((l) => l.lane === "10dlc" && unpooled && a2pCampaignApproved(state)
    ? (stuck ? `A local number linked to its Twilio record — ${NO_NUMBER_SID_LINE}` : "Your local numbers added to your approved texting registration (step 2) — done for you within the hour.")
    : `${l.lane === "10dlc" ? "Business texting registration for your local numbers" : "Texting verification for your toll-free numbers"}, approved by the carriers (step 2).`)
  return { ready: blocked.length === 0, lanes, reason: blocked.length ? `Registration not complete — ${blocked.map((l) => `${l.lane}: ${l.statusLine}`).join(" · ")}` : null, outstanding }
}

/**
 * Wave 159 · round QZ · lane TW — THE ONE TEXTING-REGISTRATION VOCABULARY a person sees for a sending account (owner, Dec 22:
 * "distinguish registered, approved, pending, rejected; no send before approval"). Four words, derived ONLY from the carrier's
 * own statuses — never written by our code:
 *   approved   the carrier cleared it (10DLC campaign VERIFIED/APPROVED; toll-free TWILIO_APPROVED) — the ONLY state that texts;
 *   registered filed with the carrier and under review (a campaign / verification exists, IN_PROGRESS, PENDING, IN_REVIEW …);
 *   pending    nothing filed yet, or not known;
 *   rejected   the carrier refused or suspended it (FAILED, SUSPENDED, REJECTED, TWILIO_REJECTED).
 * Twilio's Usa2p statuses (twilio.com/docs/messaging/api/usapptoperson-resource): PENDING, IN_PROGRESS, FAILED, VERIFIED, and
 * SUSPENDED in rare cases.
 */
export type TelephoneRegistrationStatus = "approved" | "registered" | "pending" | "rejected"

/** PURE: a 10DLC campaign status (Twilio's word) → the vocabulary. `filed` says whether a campaign exists at all. */
export function registrationFromCampaignStatus(status: string | null | undefined, filed: boolean): TelephoneRegistrationStatus {
  const st = String(status ?? "").trim().toUpperCase()
  if (st === "VERIFIED" || st === "APPROVED" || st === "TWILIO_APPROVED") return "approved"
  if (st === "FAILED" || st === "SUSPENDED" || st === "REJECTED" || st === "TWILIO_REJECTED") return "rejected"
  return filed ? "registered" : "pending"
}

export const AWAITING_POOL_LINE = "Waiting to be added to your texting registration — texts wait until it is added."
/** A line with no Twilio number record can never be attached by the hourly loop — say the true next step, not "within the hour". */
export const NO_NUMBER_SID_LINE = "This line has no Twilio number record, so it cannot be added to your texting registration automatically — contact support to link it."
export const poolLine = (numberSid: string | null | undefined): string => (numberSid ? AWAITING_POOL_LINE : NO_NUMBER_SID_LINE)

/** PURE: an approved 10DLC campaign covers a local number only once that number is in its sender pool. */
export function awaitingSenderPool(state: A2pState, phone: string, numberSid: string | null | undefined): boolean {
  return !isTollFreeNumber(phone) && a2pCampaignApproved(state) && !(numberSid && (state.attached_number_sids ?? []).includes(numberSid))
}

/** PURE: the registration that governs texting FROM one number held by the brokerage's account (its 'twilio_a2p' state):
 *  a toll-free number by its toll-free verification, every other number by the 10DLC campaign. */
export function registrationOfNumber(state: A2pState, phone: string, numberSid: string | null | undefined): TelephoneRegistrationStatus {
  if (isTollFreeNumber(phone)) return registrationFromCampaignStatus(state.tollfree_status, !!state.tollfree_verification_sid)
  if (a2pCampaignApproved(state)) return numberSid && (state.attached_number_sids ?? []).includes(numberSid) ? "approved" : "registered"
  return registrationFromCampaignStatus(state.campaign_status, !!state.campaign_sid)
}
