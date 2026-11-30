// lib/intent/external-activity.ts
//
// EXTERNAL ACTIVITY — THE ONE GOVERNED ENTRY (wave 157, lane 157H; owner: "wire external activity action"; ratified D19 + D25).
//
// WHAT IT REPLACES. `trackExternalActivity` was a PUBLIC server action (app/actions/lead-intelligence.ts, "use server" — every
// export a public HTTP endpoint) that took a caller-supplied visitorId, source, behaviour type, property address and search
// criteria, attached them to a VISITOR's behavioral_signals row and raised its intent score by 10. Its only caller (the
// intent-campaign territory phase) attached a newly-scraped Zillow listing to every visitor who shared a city — a "view" nobody
// observed — and was removed in wave 156 (lane 156F); the door stayed, uncalled, with readers still expecting its rows. The
// owner ruled (D19): external activity ONLY from an actually observed first-party or contracted integrated event with
// provenance — never a guessed off-site search, never an anonymous identity; and (D25): keep the legitimate door wired, remove
// only the fabricated tracking. So the door is no longer public: it lives HERE, takes a source the SERVER verified (never a
// body), and every record carries its evidence.
//
// THE SHAPE (directive 157H items 2–6):
//   1. ALLOWED SOURCE FAMILIES only (EXTERNAL_SOURCE_FAMILIES). Anything else is refused by name.
//   2. NORMALIZED EVIDENCE (normalizeExternalEvidence) — source_family, provider, source_record_id, evidence_url, observed_at,
//      fetched_at, source_updated_at, confidence, subject_class, subject_id_or_null, consent_rights, freshness, territory, tenant,
//      eligible_next_action, cost — with a stable evidence digest and a SOURCE-SPECIFIC TTL judged from the EVENT's own age
//      (observed_at, else source_updated_at), never from the day it was fetched. Undated → research-only, lower confidence.
//   3. ROUTING BY IDENTITY TRUTH (trackExternalActivity):
//        (a) an existing Contact of THIS tenant → ONE contact-activity row (the source's own table) + the ONE life-change
//            responder (lib/ai-isa/followup-arbiter.ts respondToLifeChangeSignal) when the activity is explicit interest;
//        (b) a not-yet-qualified person in a public first-person post / a licensed vendor event → RawData through the ONE
//            producer (lib/kernel/scraping.ts ingestRawSourceBatch; a public post walks lib/acquisition-plays/public-request.ts
//            runPublicRequestPlay — its identity / first-person / rights / dedup gates, not a second copy of them);
//        (c) anonymous site activity (a cookie, an IP, a household, a device) → aggregate only: NO person row of any kind;
//        (d) social / competitor / local-event material → the topic pool only (lib/content-intel/topic-intake.ts);
//        (e) a property record / permit with no verified owner → property intelligence (a C9 movement record on the PROPERTY,
//            lib/intent/movement-signals.ts recordMovementSignal) — never a named person.
//   4. RECOVERY: one evidence digest → one ledger claim (lib/kernel/action-ledger.ts withActionLedger), so a webhook replay or a
//      poll that returns the same event yields ONE canonical signal; a provider outage is a CAPPED pending retry
//      (pollExternalSource), never "no activity"; a revoked integration stops collection and the queued retry finds it revoked
//      and does nothing; a contact who was erased or opted out gets no new source-derived signal, and
//      eraseExternalActivityForSubject removes the subject's contact-keyed external activity rows.
//
// Agents still see CONTACTS only: path (b) never writes a contact or a lead, and nothing here makes a raw row visible to an agent.
//
// NOT server-only and NOT "use server": a library module, simulator-driven (scripts/wave157-h-guard.ts). Heavy survivors are
// imported lazily so the guard can inject counted seams.

import { CREDENTIAL_FOUND, type CredentialFound } from "@/lib/connections/connection-truth"
import { createHash } from "node:crypto"
import { BREAKING_MAX_AGE_MS } from "@/lib/content-intel/topic-intake"
import { PUBLIC_REQUEST_MAX_AGE_DAYS } from "@/lib/acquisition-plays/contract"

type Svc = { from: (t: string) => any }
const DAY_MS = 86_400_000

// ── vocabularies (one spelling each — CLAUDE.md §6) ─────────────────────────────────────────────────────────────────────

/** Sources that may carry a PERSON-level observation (directive 157H item 2), plus the tenant's own identified-visit door. */
const EXTERNAL_SOURCE_FAMILIES = Object.freeze([
  /** the tenant's connected IDX / search account, where the person registered (identified themselves) */
  "connected_idx_event",
  /** a property search the person submitted themselves on a connected / partner form */
  "user_submitted_property_search",
  /** a reply on the tenant's connected business email or voice line */
  "connected_business_reply",
  /** an authorized partner's signed webhook whose subject the partner verified */
  "authorized_partner_webhook",
  /** a permitted public post where a named adult, in the first person, states their own real-estate need */
  "public_first_person_post",
  /** a licensed vendor's event delivered under adequate rights */
  "licensed_vendor_event",
  /** a visit on the tenant's OWN site by a person already linked to a Contact by first-party evidence (lane 157I links it) */
  "first_party_identified_visit",
] as const)

/** Material that is never about a person (routes (c), (d), (e)). */
const NON_PERSON_SOURCE_FAMILIES = Object.freeze(["anonymous_site_activity", "topic_material", "property_record"] as const)

export type PersonSourceFamily = (typeof EXTERNAL_SOURCE_FAMILIES)[number]
export type NonPersonSourceFamily = (typeof NON_PERSON_SOURCE_FAMILIES)[number]
export type ExternalSourceFamily = PersonSourceFamily | NonPersonSourceFamily

/** How the event names its subject. Only the first four can ever establish an individual. */
const IDENTITY_BASES = Object.freeze(["record_key", "verified_match", "self_identified", "published_contact", "ip_address", "cookie", "household", "device", "name_only", "none"] as const)
export type IdentityBasis = (typeof IDENTITY_BASES)[number]
/** A shared signal — it identifies a connection, a browser or an address, never one individual. */
const SHARED_IDENTITY: ReadonlySet<IdentityBasis> = new Set(["ip_address", "cookie", "household", "device"])

const EXTERNAL_ACTIVITY_KINDS = Object.freeze([
  "listing_viewed", "listing_saved", "listing_shared", "showing_requested", "search_saved", "search_submitted",
  "valuation_requested", "reply_stated_intent", "public_statement", "vendor_event", "page_view", "topic_post", "property_record",
] as const)
export type ExternalActivityKind = (typeof EXTERNAL_ACTIVITY_KINDS)[number]

/** Explicit interest the person expressed — the kinds that may trigger an immediate, useful answer through the arbiter. */
const EXPLICIT_INTEREST: ReadonlySet<ExternalActivityKind> = new Set(["listing_saved", "listing_shared", "showing_requested", "search_saved", "search_submitted", "valuation_requested", "reply_stated_intent"])

/**
 * SOURCE-SPECIFIC TTL in days — how long an observation of this family stays a reason to act, measured from the EVENT's own time.
 * public_first_person_post rides the play's own window (lib/acquisition-plays/contract.ts PUBLIC_REQUEST_MAX_AGE_DAYS) — read, never restated.
 */
const EXTERNAL_SOURCE_TTL_DAYS: Readonly<Record<ExternalSourceFamily, number>> = Object.freeze({
  connected_idx_event: 30, user_submitted_property_search: 45, connected_business_reply: 60, authorized_partner_webhook: 45,
  public_first_person_post: PUBLIC_REQUEST_MAX_AGE_DAYS, licensed_vendor_event: 120, first_party_identified_visit: 30,
  anonymous_site_activity: 30, topic_material: 30, property_record: 365,
})

/** "Breaking" is the topic pool's own policy line (lib/content-intel/topic-intake.ts BREAKING_MAX_AGE_MS) — one number, never two. */
const BREAKING_WINDOW_MS = BREAKING_MAX_AGE_MS

const EXTERNAL_FRESHNESS = Object.freeze(["breaking", "current", "expired", "undated"] as const)
export type ExternalFreshness = (typeof EXTERNAL_FRESHNESS)[number]

const EXTERNAL_CONFIDENCE = Object.freeze(["verified", "reported", "inferred", "research_only", "unknown"] as const)
export type ExternalConfidence = (typeof EXTERNAL_CONFIDENCE)[number]

const EXTERNAL_SUBJECT_CLASSES = Object.freeze(["existing_contact", "unqualified_person", "anonymous", "topic", "property"] as const)
export type ExternalSubjectClass = (typeof EXTERNAL_SUBJECT_CLASSES)[number]

const EXTERNAL_NEXT_ACTIONS = Object.freeze(["offer_service", "record_only", "raw_data_intake", "aggregate_only", "topic_pool", "property_intelligence", "research_only", "none"] as const)
export type ExternalNextAction = (typeof EXTERNAL_NEXT_ACTIONS)[number]

export type ConsentRights = "first_party_notice" | "integration_terms" | "partner_contract" | "public_post_owner_ruling_b4" | "vendor_license" | "none"

/** Retries of one poll cycle before it is HELD as exhausted (a visible state, never "no activity"). */
const EXTERNAL_POLL_MAX_ATTEMPTS = 3

// ── the event and who verified it ───────────────────────────────────────────────────────────────────────────────────────

/** What the SOURCE said. Nothing here can name a tenant. */
export interface ExternalActivityEvent {
  family: ExternalSourceFamily
  provider: string
  /** The source's OWN id for this event (the strongest dedup anchor); null → a content digest is used. */
  sourceRecordId?: string | null
  evidenceUrl?: string | null
  /** When the activity HAPPENED by the source. */
  observedAt?: string | null
  /** When the source last changed the record (a post edit, a permit update). */
  sourceUpdatedAt?: string | null
  activity: { kind: ExternalActivityKind; propertyAddress?: string | null; zip?: string | null; mlsNumber?: string | null; searchCriteria?: Record<string, unknown> | null; side?: "buyer" | "seller" | "unknown"; details?: Record<string, unknown> | null; viewSeconds?: number | null }
  subject: { identity: IdentityBasis; email?: string | null; phone?: string | null; name?: string | null; author?: string | null }
  /** The post / message text (public posts and topic material only). */
  text?: string | null
  title?: string | null
  territory?: { city?: string | null; state?: string | null; zip?: string | null } | null
  consentRights?: ConsentRights
  costUsd?: number | null
}

/**
 * What the SERVER verified before calling — built by the door that checked the source (a session's tenant, a contact row the
 * door read, a signed webhook's registry row, the tenant's own integration). Never parsed from a request body.
 */
export interface ExternalActivityVerification {
  brokerageId: string
  verifiedBy: "integration_poll" | "signed_webhook" | "monitor_registry" | "first_party_session" | "cron"
  /** The integration the event came through (required for the integration families). */
  integration?: { provider: string } | null
  /** The Contact the verifying door already resolved inside this tenant (a record key, not a guess). */
  contactId?: string | null
  /** The territory market a public post was hunted for (from OUR registry row — public posts only). */
  market?: { id: string; name?: string | null; city: string | null; state: string | null; zip_codes?: string[] | null } | null
}

export interface ExternalEvidence {
  source_family: ExternalSourceFamily
  provider: string
  source_record_id: string | null
  evidence_url: string | null
  observed_at: string | null
  fetched_at: string
  source_updated_at: string | null
  confidence: ExternalConfidence
  subject_class: ExternalSubjectClass
  subject_id_or_null: string | null
  consent_rights: ConsentRights
  freshness: ExternalFreshness
  territory: { city: string | null; state: string | null; zip: string | null } | null
  tenant: string
  eligible_next_action: ExternalNextAction
  cost: number | null
  evidence_digest: string
  ttl_days: number
  expires_at: string | null
}

const FAMILY_SET: ReadonlySet<string> = new Set<string>([...EXTERNAL_SOURCE_FAMILIES, ...NON_PERSON_SOURCE_FAMILIES])
const PERSON_FAMILY_SET: ReadonlySet<string> = new Set<string>(EXTERNAL_SOURCE_FAMILIES)
/** Families that only exist through a connected integration — the integration must be live at every admission. */
const INTEGRATION_FAMILIES: ReadonlySet<ExternalSourceFamily> = new Set(["connected_idx_event", "connected_business_reply", "authorized_partner_webhook", "licensed_vendor_event", "user_submitted_property_search"])
const DEFAULT_RIGHTS: Readonly<Record<ExternalSourceFamily, ConsentRights>> = Object.freeze({
  connected_idx_event: "integration_terms", user_submitted_property_search: "integration_terms", connected_business_reply: "integration_terms",
  authorized_partner_webhook: "partner_contract", public_first_person_post: "public_post_owner_ruling_b4", licensed_vendor_event: "vendor_license",
  first_party_identified_visit: "first_party_notice", anonymous_site_activity: "first_party_notice", topic_material: "none", property_record: "none",
})

const isoOrNull = (v: string | null | undefined): string | null => {
  if (!v) return null
  const t = Date.parse(v)
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32)

// ── normalization (PURE) ────────────────────────────────────────────────────────────────────────────────────────────────

export type NormalizeResult = { ok: true; evidence: ExternalEvidence } | { ok: false; code: string; reason: string }

/**
 * PURE. One event + its verification → the normalized evidence, or the reason it may not exist. The subject class here is the
 * class the IDENTITY permits; the router may still downgrade it (an unmatched person, an erased contact).
 * @proofSeam scripts/wave157-h-guard.ts drives the freshness / TTL / digest rules directly; production caller: trackExternalActivity below.
 */
export function normalizeExternalEvidence(e: ExternalActivityEvent, v: ExternalActivityVerification, now: Date): NormalizeResult {
  const no = (code: string, reason: string): NormalizeResult => ({ ok: false, code, reason })
  if (!v || !v.brokerageId) return no("missing_tenant", "no verified tenant — the tenant comes from the verifying door, never from the event")
  if (!e || !FAMILY_SET.has(e.family)) return no("source_not_allowed", `"${String(e?.family)}" is not an allowed external source family`)
  if (!e.provider || !String(e.provider).trim()) return no("missing_provider", "an observation names the provider that observed it")
  if (!(EXTERNAL_ACTIVITY_KINDS as readonly string[]).includes(e.activity?.kind)) return no("unknown_activity", `"${String(e.activity?.kind)}" is not an external activity kind`)
  if (!(IDENTITY_BASES as readonly string[]).includes(e.subject?.identity)) return no("unknown_identity_basis", `"${String(e.subject?.identity)}" is not an identity basis`)

  const nowMs = now.getTime()
  const observedAt = isoOrNull(e.observedAt)
  const sourceUpdatedAt = isoOrNull(e.sourceUpdatedAt)
  const eventAt = observedAt ?? sourceUpdatedAt
  if (eventAt && Date.parse(eventAt) > nowMs + DAY_MS) return no("future_event", "an event dated in the future is not an observation")
  const ttlDays = EXTERNAL_SOURCE_TTL_DAYS[e.family]
  const ageMs = eventAt ? nowMs - Date.parse(eventAt) : null
  const freshness: ExternalFreshness = ageMs === null ? "undated" : ageMs <= BREAKING_WINDOW_MS ? "breaking" : ageMs <= ttlDays * DAY_MS ? "current" : "expired"

  // WHO the evidence may be about — by identity truth, never by proximity.
  const id = e.subject.identity
  const personIdentity = id === "record_key" || id === "verified_match" || id === "self_identified" || (id === "published_contact" && e.family === "public_first_person_post")
  let subjectClass: ExternalSubjectClass
  if (e.family === "anonymous_site_activity" || SHARED_IDENTITY.has(id)) subjectClass = "anonymous"
  else if (e.family === "topic_material") subjectClass = "topic"
  else if (e.family === "property_record") subjectClass = "property"
  else if (!personIdentity) subjectClass = "anonymous"
  else subjectClass = v.contactId ? "existing_contact" : "unqualified_person"

  const confidence: ExternalConfidence = !eventAt ? "research_only"
    : subjectClass === "anonymous" ? "unknown"
    : e.family === "public_first_person_post" || e.family === "licensed_vendor_event" ? "reported"
    : subjectClass === "topic" || subjectClass === "property" ? "reported"
    : "verified"

  const next: ExternalNextAction =
    subjectClass === "anonymous" ? "aggregate_only"
      : subjectClass === "topic" ? "topic_pool"
      : subjectClass === "property" ? "property_intelligence"
      : freshness === "undated" ? "research_only"
      : subjectClass === "unqualified_person" ? (freshness === "expired" ? "none" : "raw_data_intake")
      : freshness === "expired" || !EXPLICIT_INTEREST.has(e.activity.kind) ? "record_only"
      : "offer_service"

  // THE DIGEST: the source's own id when it has one; else the observation's content (never the fetch time, never a random id).
  const anchor = e.sourceRecordId && String(e.sourceRecordId).trim()
    ? `rec:${String(e.sourceRecordId).trim()}`
    : `content:${eventAt ?? "undated"}|${e.activity.kind}|${(e.activity.propertyAddress ?? "").toLowerCase().trim()}|${(e.activity.mlsNumber ?? "").trim()}|${(e.evidenceUrl ?? "").trim()}|${(e.subject.email ?? "").toLowerCase().trim()}|${sha(String(e.text ?? ""))}`
  const digest = sha(`${v.brokerageId}|${e.family}|${String(e.provider).toLowerCase().trim()}|${anchor}`)
  const t = e.territory ?? null
  return {
    ok: true,
    evidence: {
      source_family: e.family, provider: String(e.provider).toLowerCase().trim(), source_record_id: e.sourceRecordId ? String(e.sourceRecordId) : null,
      evidence_url: e.evidenceUrl && /^https?:\/\//i.test(e.evidenceUrl) ? e.evidenceUrl : null,
      observed_at: observedAt, fetched_at: now.toISOString(), source_updated_at: sourceUpdatedAt,
      confidence, subject_class: subjectClass,
      subject_id_or_null: subjectClass === "existing_contact" ? (v.contactId ?? null) : null,
      consent_rights: e.consentRights ?? DEFAULT_RIGHTS[e.family], freshness,
      territory: t ? { city: t.city ?? null, state: t.state ?? null, zip: t.zip ?? null } : null,
      tenant: v.brokerageId, eligible_next_action: next,
      cost: typeof e.costUsd === "number" && Number.isFinite(e.costUsd) ? e.costUsd : null,
      evidence_digest: digest, ttl_days: ttlDays,
      expires_at: eventAt ? new Date(Date.parse(eventAt) + ttlDays * DAY_MS).toISOString() : null,
    },
  }
}

// ── seams ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

export type IntegrationStatus = { status: CredentialFound; ownerType: string } | { status: "not_connected" } | { status: "unreadable"; detail: string }

export interface ExternalActivityDeps {
  ledger?: typeof import("@/lib/kernel/action-ledger").withActionLedger
  respond?: typeof import("@/lib/ai-isa/followup-arbiter").respondToLifeChangeSignal
  ingest?: typeof import("@/lib/kernel/scraping").ingestRawSourceBatch
  publicRequest?: typeof import("@/lib/acquisition-plays/public-request").runPublicRequestPlay
  publicRequestDeps?: import("@/lib/acquisition-plays/public-request").PublicRequestDeps
  topicIntake?: typeof import("@/lib/content-intel/topic-intake").intakeTopicIdeas
  recordMovement?: typeof import("@/lib/intent/movement-signals").recordMovementSignal
  /** Is the tenant's OWN integration for this provider connected right now? (default: the scoped-connection cascade) */
  integrationStatus?: (svc: Svc, brokerageId: string, provider: string) => Promise<IntegrationStatus>
  now?: Date
}

const defaultIntegrationStatus: NonNullable<ExternalActivityDeps["integrationStatus"]> = async (_svc, brokerageId, provider) => {
  const { resolveScopedConnectionResult } = await import("@/lib/connections/resolve-scoped")
  const r = await resolveScopedConnectionResult(provider, { brokerageId, agentUserId: null, teamId: null })
  if (r.status === CREDENTIAL_FOUND) return { status: CREDENTIAL_FOUND, ownerType: String(r.connection.ownerType) }
  if (r.status === "not_connected") return { status: "not_connected" }
  return { status: "unreadable", detail: r.detail }
}

/** A connection that belongs to the PLATFORM is not this tenant's: a person who registered there identified themselves to nobody here. */
function integrationRefusal(s: IntegrationStatus): { code: string; reason: string; retry: boolean } | null {
  if (s.status === "not_connected") return { code: "integration_not_connected", reason: "the tenant's integration is not connected (never connected, or revoked) — nothing is collected through it", retry: false }
  if (s.status === "unreadable") return { code: "integration_unreadable", reason: `the integration's state could not be read (${s.detail}) — held for a retry, never read as "no activity"`, retry: true }
  if (s.ownerType === "platform") return { code: "platform_feed_not_tenant", reason: "only the PLATFORM's account is configured — a person who registered there did not identify themselves to this tenant", retry: false }
  return null
}

// ── the entry ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export type ExternalRoute = "contact_activity" | "raw_data" | "aggregate_only" | "topic_pool" | "property_intelligence" | "research_only" | "refused"

export interface ExternalActivityResult {
  status: "admitted" | "replayed" | "routed" | "refused"
  route: ExternalRoute
  code: string
  reason: string
  evidence: ExternalEvidence | null
  /** The contact-activity row written (path a). */
  activityRowId: string | null
  /** The ONE life-change responder's answer (path a, explicit interest only). */
  arbiter: { action: string; reason: string } | null
  /** What happens next — a real trigger, or the reason there is none. */
  nextTrigger: { kind: "arbiter_decision" | "next_observed_event" | "raw_lead_promotion_gate" | "topic_pass" | "none"; detail: string }
}

const out = (r: Partial<ExternalActivityResult> & Pick<ExternalActivityResult, "status" | "route" | "code" | "reason">): ExternalActivityResult =>
  ({ evidence: null, activityRowId: null, arbiter: null, nextTrigger: { kind: "none", detail: r.reason }, ...r })

/** The life-change responder's spelling for an explicit interest (followup-arbiter LIFE_CHANGE_SIGNAL_KINDS). */
function lifeChangeSignalType(e: ExternalActivityEvent): string {
  if (e.activity.kind === "valuation_requested") return "home_value_seller_intent"
  if (e.activity.kind === "reply_stated_intent") return e.activity.side === "seller" ? "home_sale_interest" : e.activity.side === "buyer" ? "buying_intent" : "property_engagement"
  return "buying_intent"
}

/**
 * THE ENTRY. One externally observed event from an ALLOWED source, verified by the server door that calls it, → normalized
 * evidence → routed by identity truth. Never throws. Never accepts a tenant, a person or an interest the verifying door did not
 * establish: the tenant is `verification.brokerageId`; a person is a Contact the door resolved INSIDE that tenant (re-read here),
 * or an identity the source itself carries (email / phone the person gave the integration) matched inside that tenant.
 */
export async function trackExternalActivity(
  svc: Svc,
  event: ExternalActivityEvent,
  verification: ExternalActivityVerification,
  deps: ExternalActivityDeps = {},
): Promise<ExternalActivityResult> {
  const now = deps.now ?? new Date()
  try {
    // ── 0. a person family needs a person-capable identity; a shared signal is never an individual ──
    if (event && PERSON_FAMILY_SET.has(event.family) && SHARED_IDENTITY.has(event.subject?.identity)) {
      return out({ status: "refused", route: "aggregate_only", code: "shared_identity_not_a_person", reason: `a ${event.subject.identity.replace(/_/g, " ")} identifies a connection or a household, never one individual — no person-level record is made` })
    }
    // ── 1. the source must be live for the integration families (revoked → nothing collected) ──
    if (event && INTEGRATION_FAMILIES.has(event.family)) {
      if (!verification?.integration?.provider) return out({ status: "refused", route: "refused", code: "integration_unverified", reason: "an integration event names the integration the verifying door checked" })
      const st = await (deps.integrationStatus ?? defaultIntegrationStatus)(svc, verification.brokerageId, verification.integration.provider)
      const refusal = integrationRefusal(st)
      if (refusal) return out({ status: "refused", route: "refused", code: refusal.code, reason: refusal.reason })
    }
    if (event?.family === "public_first_person_post" && verification?.verifiedBy !== "monitor_registry" && verification?.verifiedBy !== "cron") {
      return out({ status: "refused", route: "refused", code: "post_source_unverified", reason: "a public post enters only from a registered monitor or the tenant's territory hunt" })
    }
    if (event?.family === "first_party_identified_visit" && (verification?.verifiedBy !== "first_party_session" || event.subject?.identity !== "record_key" || !verification.contactId)) {
      return out({ status: "refused", route: "refused", code: "visit_not_linked", reason: "an identified visit is recorded only once first-party evidence has linked the session to a Contact (record key)" })
    }

    // ── 2. a competitor's / promoter's post is topic material at most, never a person ──
    let e = event
    if (e?.family === "public_first_person_post") {
      const { classifyTopicExclusion } = await import("@/lib/content-intel/topic-intake")
      const ex = classifyTopicExclusion({ title: e.title ?? "", text: e.text ?? "", sourceKind: "community_post" })
      if (ex.excluded) e = { ...e, family: "topic_material", subject: { identity: "none" } }
    }

    // ── 3. a Contact named by the verifying door is re-read INSIDE the tenant; an identity the source carries is matched there ──
    let contactId: string | null = null
    if (e && PERSON_FAMILY_SET.has(e.family) && e.family !== "public_first_person_post") {
      if (verification?.contactId) {
        const { data, error } = await svc.from("contacts").select("id, deleted_at, opted_out_at").eq("id", verification.contactId).eq("brokerage_id", verification.brokerageId).maybeSingle()
        if (error) return out({ status: "refused", route: "refused", code: "contact_unreadable", reason: `the contact could not be read (${error.message}) — nothing recorded` })
        if (!data) return out({ status: "refused", route: "refused", code: "contact_not_in_tenant", reason: "that contact is not in this brokerage — nothing recorded" })
        const c = data as { id: string; deleted_at?: string | null; opted_out_at?: string | null }
        if (c.deleted_at) return out({ status: "refused", route: "refused", code: "subject_erased", reason: "the person was deleted — no source-derived signal is recorded" })
        if (c.opted_out_at) return out({ status: "refused", route: "refused", code: "consent_revoked", reason: "the person opted out — no new source-derived signal is recorded about them" })
        contactId = c.id
      } else if (e.subject.identity === "self_identified" || e.subject.identity === "verified_match") {
        const found = await findTenantContact(svc, verification.brokerageId, e.subject.email ?? null, e.subject.phone ?? null)
        if (found.error) return out({ status: "refused", route: "refused", code: "contact_unreadable", reason: found.error })
        if (found.erasedOrOptedOut) return out({ status: "refused", route: "refused", code: "consent_revoked", reason: "the matching contact opted out or was deleted — no new signal is recorded" })
        contactId = found.contactId
      }
    }

    const norm = normalizeExternalEvidence(e, { ...verification, contactId }, now)
    if (!norm.ok) return out({ status: "refused", route: "refused", code: norm.code, reason: norm.reason })
    const ev = norm.evidence
    const ledger = deps.ledger ?? (await import("@/lib/kernel/action-ledger")).withActionLedger

    // ── (c) anonymous: aggregate only ──
    if (ev.subject_class === "anonymous") {
      return out({ status: "routed", route: "aggregate_only", code: "anonymous_aggregate_only", reason: "anonymous activity counts only in aggregate (the tenant's own site analytics) — no person, no Raw Lead, no outreach", evidence: ev })
    }
    // ── (d) topic material: the topic pool only ──
    if (ev.subject_class === "topic") {
      const intake = deps.topicIntake ?? (await import("@/lib/content-intel/topic-intake")).intakeTopicIdeas
      const r = await intake(svc, {
        brokerageId: verification.brokerageId, now,
        ideas: [{
          sourceKind: "community_post", title: String(e.title ?? e.text ?? "").slice(0, 200), sourceUrl: ev.evidence_url,
          publishedAt: ev.observed_at, observedAt: ev.observed_at ?? ev.fetched_at, evidence: { kind: "unknown", note: `external ${ev.provider} observation (${ev.freshness})` },
          rights: "public_citation", dedupKey: `external:${ev.evidence_digest}`,
          geo: ev.territory ? { city: ev.territory.city, state: ev.territory.state, zip: ev.territory.zip } : null,
        }],
      })
      return out({ status: "routed", route: "topic_pool", code: r.inserted + r.merged > 0 ? "topic_stored" : "topic_excluded", reason: r.inserted + r.merged > 0 ? "filed in the topic pool — never a person" : `the topic pool did not store it (${r.excluded.map((x) => x.reason).join(", ") || r.refused || "no reason given"}) — never a person`, evidence: ev, nextTrigger: { kind: "topic_pass", detail: "the topic pass decides whether it becomes original content" } })
    }
    // ── (e) a property record: property intelligence, no named person ──
    if (ev.subject_class === "property") {
      const { normalizeAddressKey } = await import("@/lib/analytics/prediction-accuracy")
      const key = normalizeAddressKey(e.activity.propertyAddress ?? null, e.activity.zip ?? ev.territory?.zip ?? null)
      if (!key) return out({ status: "refused", route: "refused", code: "property_unkeyed", reason: "a property record needs a street address and a ZIP to key the property — nothing recorded", evidence: ev })
      const record = deps.recordMovement ?? (await import("@/lib/intent/movement-signals")).recordMovementSignal
      const r = await record(svc as never, {
        brokerageId: verification.brokerageId, subject: { type: "property", addressKey: key, address: String(e.activity.propertyAddress) },
        sourceKey: "pr_permit_activity", eventRelevance: "property_event", identity: "none", capturedBy: "automation", observedAt: ev.observed_at ?? ev.fetched_at,
        evidence: ev.observed_at && ev.source_record_id
          ? { confidence: "verified", reference: { kind: "permit_record", id: ev.source_record_id, url: ev.evidence_url, retrievedAt: ev.fetched_at }, summary: `a ${ev.provider} property record for this address` }
          : { confidence: "unknown", reason: "undated or unreferenced property record", summary: `a ${ev.provider} property record for this address` },
      }, { route: false, ...(deps.ledger ? { ledger: deps.ledger } : {}), now })
      return out({ status: r.status === "refused" ? "refused" : "routed", route: "property_intelligence", code: r.status === "refused" ? r.code : `property_${r.status}`, reason: r.status === "refused" ? r.reason : "recorded on the PROPERTY — no owner, no person, no outreach", evidence: ev })
    }
    // ── undated person evidence: research only ──
    if (ev.eligible_next_action === "research_only") {
      return out({ status: "routed", route: "research_only", code: "undated_research_only", reason: "the source gave no event time — kept as research only (lower confidence), never a contact activity or a trigger", evidence: ev })
    }
    // ── (b) a not-yet-qualified person ──
    if (ev.subject_class === "unqualified_person") return admitUnqualifiedPerson(svc, e, verification, ev, deps, now)
    // ── (a) an existing Contact ──
    return admitContactActivity(svc, e, verification, ev, contactId as string, ledger, deps, now)
  } catch (err) {
    return out({ status: "refused", route: "refused", code: "threw", reason: err instanceof Error ? err.message : String(err) })
  }
}

async function findTenantContact(svc: Svc, brokerageId: string, email: string | null, phone: string | null): Promise<{ contactId: string | null; erasedOrOptedOut: boolean; error: string | null }> {
  const probe = async (col: "email" | "phone", value: string) => {
    const { data, error } = await svc.from("contacts").select("id, deleted_at, opted_out_at").eq("brokerage_id", brokerageId).eq(col, value).limit(2)
    return { rows: (data ?? []) as Array<{ id: string; deleted_at?: string | null; opted_out_at?: string | null }>, error }
  }
  for (const [col, value] of [["email", email ? email.trim().toLowerCase() : null], ["phone", phone ? phone.replace(/\D/g, "") : null]] as const) {
    if (!value) continue
    const r = await probe(col, value)
    if (r.error) return { contactId: null, erasedOrOptedOut: false, error: `contacts read refused: ${r.error.message}` }
    // Two contacts on one address is a household, not a person — never pick the first.
    if (r.rows.length > 1) return { contactId: null, erasedOrOptedOut: false, error: `two contacts share this ${col} — a shared ${col} identifies no one individual; nothing recorded` }
    if (r.rows.length === 1) {
      const c = r.rows[0]
      if (c.deleted_at || c.opted_out_at) return { contactId: null, erasedOrOptedOut: true, error: null }
      return { contactId: c.id, erasedOrOptedOut: false, error: null }
    }
  }
  return { contactId: null, erasedOrOptedOut: false, error: null }
}

/** (a) — ONE contact-activity row on the source's own table + the ONE responder, inside ONE consumed-once ledger claim. */
async function admitContactActivity(
  svc: Svc, e: ExternalActivityEvent, v: ExternalActivityVerification, ev: ExternalEvidence, contactId: string,
  ledger: NonNullable<ExternalActivityDeps["ledger"]>, deps: ExternalActivityDeps, now: Date,
): Promise<ExternalActivityResult> {
  let result = out({ status: "replayed", route: "contact_activity", code: "replayed", reason: "this observation was already admitted — one event, one signal", evidence: ev })
  const provenance = { evidence_digest: ev.evidence_digest, source_family: ev.source_family, provider: ev.provider, source_record_id: ev.source_record_id, confidence: ev.confidence, consent_rights: ev.consent_rights, freshness: ev.freshness, ttl_days: ev.ttl_days, expires_at: ev.expires_at, fetched_at: ev.fetched_at, source_updated_at: ev.source_updated_at, evidence_url: ev.evidence_url }
  const answered = await ledger<ExternalActivityResult>(
    {
      brokerageId: v.brokerageId, action: "intent.external_activity.admit", actor: { type: "manager", managerKey: "data_steward" },
      subject: { type: "contact", id: contactId }, idempotencyKey: `external_activity:${v.brokerageId}:${ev.evidence_digest}`,
      reasonCode: ev.eligible_next_action === "offer_service" ? (lifeChangeSignalType(e) === "home_value_seller_intent" || lifeChangeSignalType(e) === "home_sale_interest" ? "SELLER_FOLLOWUP_INTENT_INCREASE" : "BUYER_PROPERTY_MATCH") : "NO_ACTION_NEEDED",
      reasonDetail: `${ev.source_family}/${ev.provider} ${e.activity.kind} (${ev.confidence}, ${ev.freshness})`.slice(0, 500),
      systemSource: "external_activity",
      // What the verifying door established (lib/kernel/action-ledger.ts DECISION_TRUST_CLASSES); a partner / vendor claim is not
      // labelled first-party — it is left unstated rather than overstated.
      trustClass: e.family === "connected_business_reply" ? "inbound_message" : e.family === "authorized_partner_webhook" || e.family === "licensed_vendor_event" ? null : "verified_first_party",
      // The ledger row is the evidence RECEIPT: provenance + digest only — no address, no email, no text.
      detail: { ...provenance, evidence_url: null, activity_kind: e.activity.kind, eligible_next_action: ev.eligible_next_action },
    },
    async () => {
      const row = await writeContactActivityRow(svc, e, v, ev, contactId)
      if (!row.ok) return (result = out({ status: "refused", route: "refused", code: "activity_write_refused", reason: row.error, evidence: ev }))
      let arbiter: ExternalActivityResult["arbiter"] = null
      let nextTrigger: ExternalActivityResult["nextTrigger"] = { kind: "next_observed_event", detail: ev.freshness === "expired" ? `older than the ${ev.ttl_days}-day window for ${ev.source_family} — recorded as history; the next observed event re-decides` : "recorded; a view alone is not a reason to reach out — the next observed event re-decides" }
      if (ev.eligible_next_action === "offer_service") {
        const respond = deps.respond ?? (await import("@/lib/ai-isa/followup-arbiter")).respondToLifeChangeSignal
        const r = await respond(svc, { brokerageId: v.brokerageId, subject: { type: "contact", id: contactId }, signalType: lifeChangeSignalType(e), source: `external_activity:${ev.source_family}:${ev.provider}`, now, detail: { evidence_digest: ev.evidence_digest, activity_kind: e.activity.kind, observed_at: ev.observed_at, confidence: ev.confidence } })
        arbiter = { action: r.action, reason: r.reason }
        nextTrigger = { kind: "arbiter_decision", detail: `the ISA's governed engagement decided now (${r.action}) — consent, DNC, quiet hours and frequency still govern the channel` }
      }
      return (result = out({ status: "admitted", route: "contact_activity", code: "contact_activity_recorded", reason: "one verified contact activity recorded with its evidence", evidence: ev, activityRowId: row.id, arbiter, nextTrigger }))
    },
    {
      settle: (r) => ({ status: r.status === "refused" ? "failed" : "executed", outcome: r.code, providerRef: r.activityRowId ? `${e.family === "connected_idx_event" ? "lead_idx_property_interactions" : "external_behavior"}:${r.activityRowId}` : null, error: r.status === "refused" ? r.reason : null }),
      replay: (claim) => claim.kind === "refused" ? out({ status: "refused", route: "refused", code: "ledger_refused", reason: `the action ledger refused the claim: ${claim.error}`, evidence: ev })
        : claim.kind === "unknown" || claim.kind === "in_flight" ? out({ status: "refused", route: "refused", code: "earlier_admission_unsettled", reason: `an earlier admission of this observation is ${claim.kind === "unknown" ? "unsettled" : "in flight"} — not repeated until it settles`, evidence: ev })
        : result,
    },
    { client: svc as never, now },
  )
  return answered ?? result
}

/** The source's OWN contact-keyed table: IDX activity stays on its survivor table; every other family on external_behavior. */
async function writeContactActivityRow(svc: Svc, e: ExternalActivityEvent, v: ExternalActivityVerification, ev: ExternalEvidence, contactId: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const kind = e.activity.kind
  if (e.family === "connected_idx_event") {
    const { data, error } = await svc.from("lead_idx_property_interactions").insert({
      contact_id: contactId, brokerage_id: v.brokerageId, mls_number: e.activity.mlsNumber ?? null, property_address: e.activity.propertyAddress ?? null,
      property_details: e.activity.details ?? null, interaction_type: kind,
      requested_showing: kind === "showing_requested", saved: kind === "listing_saved" || kind === "search_saved", shared: kind === "listing_shared",
      view_duration_seconds: e.activity.viewSeconds ?? null,
      interaction_metadata: { provenance: { evidence_digest: ev.evidence_digest, provider: ev.provider, source_record_id: ev.source_record_id, confidence: ev.confidence, freshness: ev.freshness, fetched_at: ev.fetched_at, consent_rights: ev.consent_rights } },
      occurred_at: ev.observed_at,
    }).select("id").single()
    if (error) return { ok: false, error: `lead_idx_property_interactions insert refused: ${error.message}` }
    return { ok: true, id: String((data as { id: string }).id) }
  }
  const { data, error } = await svc.from("external_behavior").insert({
    brokerage_id: v.brokerageId, contact_id: contactId, behavioral_signal_id: null,
    source: ev.provider, activity_type: kind,
    property_addresses_viewed: e.activity.propertyAddress ? [e.activity.propertyAddress] : [],
    search_criteria_json: e.activity.searchCriteria ?? null,
    location: ev.territory?.city ?? null,
    detected_interest_level: EXPLICIT_INTEREST.has(kind) ? "high" : "medium",
    detected_via_zenrows: ev.provider === "zenrows",
    confidence_score: ev.confidence === "verified" ? 90 : 70,
    occurred_at: ev.observed_at, scraped_at: ev.fetched_at,
  }).select("id").single()
  if (error) return { ok: false, error: `external_behavior insert refused: ${error.message}` }
  return { ok: true, id: String((data as { id: string }).id) }
}

/** (b) — a not-yet-qualified person: RawData through the ONE producer (a public post walks the public-request play's gates). */
async function admitUnqualifiedPerson(svc: Svc, e: ExternalActivityEvent, v: ExternalActivityVerification, ev: ExternalEvidence, deps: ExternalActivityDeps, now: Date): Promise<ExternalActivityResult> {
  if (ev.eligible_next_action !== "raw_data_intake") {
    return out({ status: "routed", route: "research_only", code: "expired_person_evidence", reason: `older than the ${ev.ttl_days}-day window for ${ev.source_family} — history, not a person asking now`, evidence: ev })
  }
  if (e.family === "public_first_person_post") {
    if (!v.market) return out({ status: "refused", route: "refused", code: "post_market_unverified", reason: "a public post needs the territory market its monitor / hunt is registered for", evidence: ev })
    const play = deps.publicRequest ?? (await import("@/lib/acquisition-plays/public-request")).runPublicRequestPlay
    const r = await play(svc, {
      market: { id: v.market.id, brokerage_id: v.brokerageId, name: v.market.name ?? v.market.city ?? "territory", city: v.market.city, state: v.market.state, zip_codes: v.market.zip_codes ?? null } as never,
      hunt: null, now,
      results: [{ id: ev.source_record_id ?? ev.evidence_digest, url: ev.evidence_url, title: e.title ?? null, text: e.text ?? null, author: e.subject.author ?? null, publishedDate: ev.observed_at, highlights: e.text ? [e.text.slice(0, 280)] : null, extracted: null, publisher: null }],
    }, { ...(deps.publicRequestDeps ?? {}), ...(deps.ingest ? { ingest: deps.ingest } : {}), ...(deps.respond ? { respond: deps.respond } : {}) })
    const person = r.actions.find((a) => a.kind === "ingest_person")
    const contact = r.actions.find((a) => a.kind === "arbiter")
    return out({
      status: "routed", route: person ? "raw_data" : contact ? "contact_activity" : "research_only",
      code: person ? "raw_data_candidate" : contact ? "existing_contact_answered" : "not_a_person_candidate",
      reason: person ? "one RawData candidate through the ONE producer — the promotion gate and the AI ISA decide; no agent sees it" : contact ? "the author is already a Contact — answered through the arbiter" : (r.refused.map((x) => x.why).join("; ") || "the play found no person in it"),
      evidence: ev, nextTrigger: person ? { kind: "raw_lead_promotion_gate", detail: "dedup → enrichment budget → identity gate → Raw Lead → AI ISA" } : { kind: "none", detail: "no person" },
    })
  }
  if (e.family === "licensed_vendor_event") {
    const ingest = deps.ingest ?? (await import("@/lib/kernel/scraping")).ingestRawSourceBatch
    const r = await ingest({
      brokerageId: v.brokerageId, marketId: v.market?.id ?? null, source: ev.provider, sourceFamily: "vendor_event", sourceChannel: ev.provider, sourceSubtype: e.activity.kind,
      executionId: null, marketGeo: ev.territory ? { city: ev.territory.city, state: ev.territory.state, zip_codes: ev.territory.zip ? [ev.territory.zip] : null } : null,
      batchCostUsd: ev.cost,
      records: [{
        sourceRecordId: ev.source_record_id ?? `ext-${ev.evidence_digest}`, source: ev.provider, behaviorType: e.activity.kind, intentType: e.activity.side === "seller" ? "seller" : e.activity.side === "buyer" ? "buyer" : "unknown",
        intentSignals: ["external_activity", ev.source_family], email: e.subject.email ?? null, phone: e.subject.phone ?? null,
        city: ev.territory?.city ?? null, state: ev.territory?.state ?? null, zip: ev.territory?.zip ?? null, propertyAddress: e.activity.propertyAddress ?? null, sourceUrl: ev.evidence_url,
        rawPayload: { external_evidence: ev },
        envelope: { subjectKind: "person", externalEventId: `${ev.provider}:${ev.evidence_digest}`, proofUrls: ev.evidence_url ? [ev.evidence_url] : [], ttlDays: ev.ttl_days, evidence: { external_evidence: { ...ev } } },
      } as never],
    } as never)
    return out({ status: "routed", route: "raw_data", code: r.inserted > 0 ? "raw_data_candidate" : r.replayed > 0 ? "raw_data_replayed" : "raw_data_not_inserted", reason: `RawData through the ONE producer (inserted ${r.inserted}, replayed ${r.replayed}, refused for rights ${r.skipped_rights})`, evidence: ev, nextTrigger: { kind: "raw_lead_promotion_gate", detail: "dedup → enrichment budget → identity gate → Raw Lead → AI ISA" } })
  }
  // Every other person family is the tenant's own integration: a person it names who is not a Contact entered no door here.
  return out({ status: "refused", route: "refused", code: "not_a_contact", reason: `the person is not a Contact of this brokerage — a ${ev.source_family} registrant enters through the tenant's own lead capture, not this door`, evidence: ev })
}

// ── polling with a capped retry ─────────────────────────────────────────────────────────────────────────────────────────

export type PollFetch<T> = () => Promise<{ status: "ok"; items: T[] } | { status: "not_found" } | { status: "unavailable"; error: string }>

export type PollResult<T> =
  | { status: "fetched"; items: T[] }
  | { status: "no_activity" }
  | { status: "pending_retry"; attempts: number; error: string }
  | { status: "retry_exhausted"; attempts: number }
  | { status: "already_polled"; detail: string }
  | { status: "integration_not_connected" | "platform_feed_not_tenant" | "integration_unreadable"; reason: string }
  | { status: "refused"; reason: string }

/**
 * One poll of a connected source for one subject, once per UTC day, behind ONE ledger claim. An outage settles `failed` with
 * outcome `pending_retry` — the next sync re-claims it (attempts + 1) — until EXTERNAL_POLL_MAX_ATTEMPTS, after which the cycle
 * is HELD `retry_exhausted` (visible, never "no activity"). The integration is re-checked INSIDE every claim: a revoked source
 * turns a queued retry into nothing (no fetch, no derived action).
 */
async function pollExternalSource<T>(
  svc: Svc,
  a: { brokerageId: string; provider: string; subject: { type: "contact"; id: string } },
  fetch: PollFetch<T>,
  deps: ExternalActivityDeps,
): Promise<PollResult<T>> {
  const now = deps.now ?? new Date()
  const key = `external_poll:${a.brokerageId}:${a.provider}:${a.subject.type}:${a.subject.id}:${now.toISOString().slice(0, 10)}`
  const { data: prior, error: priorErr } = await svc.from("agent_action_ledger").select("status, attempts, outcome").eq("brokerage_id", a.brokerageId).eq("idempotency_key", key).maybeSingle()
  if (priorErr && !/42P01|PGRST205|does not exist/i.test(`${priorErr.code ?? ""} ${priorErr.message ?? ""}`)) return { status: "refused", reason: `the poll's ledger could not be read (${priorErr.message}) — not polled (fail closed)` }
  const p = prior as { status?: string; attempts?: number; outcome?: string } | null
  if (p && p.status === "failed" && p.outcome === "pending_retry" && (p.attempts ?? 1) >= EXTERNAL_POLL_MAX_ATTEMPTS) return { status: "retry_exhausted", attempts: p.attempts ?? EXTERNAL_POLL_MAX_ATTEMPTS }
  const ledger = deps.ledger ?? (await import("@/lib/kernel/action-ledger")).withActionLedger
  let res: PollResult<T> = { status: "already_polled", detail: "this source was already polled for this person today" }
  const answered = await ledger<PollResult<T>>(
    {
      brokerageId: a.brokerageId, action: "intent.external_activity.poll", actor: { type: "manager", managerKey: "data_steward" },
      subject: a.subject, idempotencyKey: key, reasonCode: "NO_ACTION_NEEDED", systemSource: "external_activity",
      reasonDetail: `poll ${a.provider} for one ${a.subject.type}`, detail: { provider: a.provider, max_attempts: EXTERNAL_POLL_MAX_ATTEMPTS },
    },
    async () => {
      const st = await (deps.integrationStatus ?? defaultIntegrationStatus)(svc, a.brokerageId, a.provider)
      const refusal = integrationRefusal(st)
      if (refusal) {
        if (refusal.retry) return (res = { status: "pending_retry", attempts: (p?.attempts ?? 0) + 1, error: refusal.reason })
        return (res = { status: refusal.code as "integration_not_connected" | "platform_feed_not_tenant", reason: refusal.reason })
      }
      const f = await fetch()
      if (f.status === "unavailable") return (res = { status: "pending_retry", attempts: (p?.attempts ?? 0) + 1, error: f.error })
      if (f.status === "not_found" || f.items.length === 0) return (res = { status: "no_activity" })
      return (res = { status: "fetched", items: f.items })
    },
    {
      settle: (r) => r.status === "pending_retry" ? { status: "failed", outcome: "pending_retry", error: r.error }
        : r.status === "fetched" || r.status === "no_activity" ? { status: "executed", outcome: r.status }
        : { status: "skipped", outcome: r.status },
      replay: (claim) => claim.kind === "refused" ? { status: "refused", reason: `the action ledger refused: ${claim.error}` } : claim.kind === "unknown" || claim.kind === "in_flight" ? { status: "already_polled", detail: `an earlier poll is ${claim.kind === "unknown" ? "unsettled" : "in flight"} — not repeated` } : res,
    },
    { client: svc as never, now },
  )
  return answered ?? res
}

// ── the connected-IDX source (the first production caller) ──────────────────────────────────────────────────────────────

/** One IDX activity as lib/idxbroker-client.ts fetchLeadActivity returns it. */
export interface IdxLeadActivityRow {
  id?: string | null; mlsID?: string | null; address?: string | null; listPrice?: number | null; bedrooms?: number | null; bathrooms?: number | null
  sqft?: number | null; propType?: string | null; type?: string | null; timeSpent?: number | null; timestamp?: string | null; metadata?: Record<string, unknown> | null
}

/** PURE. IDX's action word → the one activity vocabulary. */
function idxActivityKind(type: string | null | undefined): ExternalActivityKind {
  const t = String(type ?? "").toLowerCase()
  if (/showing|tour/.test(t)) return "showing_requested"
  if (/save.*search|search.*save/.test(t)) return "search_saved"
  if (/save|favorite|favourite/.test(t)) return "listing_saved"
  if (/share/.test(t)) return "listing_shared"
  return "listing_viewed"
}

export interface ConnectedIdxSyncResult {
  synced: boolean
  reason?: string
  admitted: number
  replayed: number
  researchOnly: number
  arbiterCalls: number
  poll: PollResult<IdxLeadActivityRow>["status"]
}

/**
 * The tenant's connected IDX account → this Contact's activity, through THE entry. Called by app/actions/lead-intelligence.ts
 * syncIDXBrokerActivity (the contact row and the tenant were read by that door; the IDX client was resolved for that tenant by
 * IDXBrokerClient.forBrokerage). The person is matched by the email they REGISTERED with on the tenant's IDX site.
 */
export async function syncConnectedIdxActivity(
  svc: Svc,
  a: { brokerageId: string; contactId: string; email: string; idx: { fetchLeadActivity: (email: string) => ReturnType<PollFetch<IdxLeadActivityRow>> } },
  deps: ExternalActivityDeps = {},
): Promise<ConnectedIdxSyncResult> {
  const empty = { admitted: 0, replayed: 0, researchOnly: 0, arbiterCalls: 0 }
  // One integration read per sync (the entry re-checks per event through this memo, never through a body value).
  const base = deps.integrationStatus ?? defaultIntegrationStatus
  let memo: Promise<IntegrationStatus> | null = null
  const memoDeps: ExternalActivityDeps = { ...deps, integrationStatus: (s, b, p) => (memo ??= base(s, b, p)) }
  const poll = await pollExternalSource<IdxLeadActivityRow>(svc, { brokerageId: a.brokerageId, provider: "idxbroker", subject: { type: "contact", id: a.contactId } }, () => a.idx.fetchLeadActivity(a.email), memoDeps)
  if (poll.status !== "fetched") {
    const reason = poll.status === "pending_retry" ? `idx_unavailable_pending_retry (attempt ${poll.attempts} of ${EXTERNAL_POLL_MAX_ATTEMPTS}): ${poll.error}`
      : poll.status === "retry_exhausted" ? `idx_retry_exhausted after ${poll.attempts} attempts — held, not "no activity"`
      : poll.status === "no_activity" ? "no_idx_activity_found"
      : "reason" in poll ? `${poll.status}: ${poll.reason}` : "detail" in poll ? `${poll.status}: ${poll.detail}` : poll.status
    return { synced: false, reason, ...empty, poll: poll.status }
  }
  const tally = { ...empty }
  let lastRefusal: string | null = null
  for (const act of poll.items) {
    const r = await trackExternalActivity(svc, {
      family: "connected_idx_event", provider: "idx_broker", sourceRecordId: act.id ?? (act.metadata && typeof (act.metadata as { id?: unknown }).id === "string" ? String((act.metadata as { id: string }).id) : null),
      observedAt: act.timestamp ?? null,
      activity: { kind: idxActivityKind(act.type), propertyAddress: act.address ?? null, mlsNumber: act.mlsID ?? null, viewSeconds: act.timeSpent ?? null, details: { listPrice: act.listPrice ?? null, bedrooms: act.bedrooms ?? null, bathrooms: act.bathrooms ?? null, sqft: act.sqft ?? null, propType: act.propType ?? null } },
      subject: { identity: "self_identified", email: a.email },
    }, { brokerageId: a.brokerageId, verifiedBy: "integration_poll", integration: { provider: "idxbroker" }, contactId: a.contactId }, memoDeps)
    if (r.status === "admitted") tally.admitted++
    else if (r.status === "replayed") tally.replayed++
    else if (r.route === "research_only") tally.researchOnly++
    else lastRefusal = `${r.code}: ${r.reason}`
    if (r.arbiter) tally.arbiterCalls++
  }
  const synced = tally.admitted + tally.replayed > 0
  return { synced, reason: synced ? undefined : lastRefusal ?? (tally.researchOnly > 0 ? "idx_activity_undated_research_only" : "no_rows_admitted"), ...tally, poll: poll.status }
}

// ── privacy: the subject's contact-keyed external activity ──────────────────────────────────────────────────────────────

/**
 * Tables this entry writes person-level rows to that the website-visitor selector (lib/privacy/visitor-data-erasure.ts) does
 * NOT already cover. external_behavior is covered there (by contact_id and by behavioral_signal_id) and is not repeated here.
 */
const SUBJECT_TABLES = ["lead_idx_property_interactions"] as const

/** RIGHT TO KNOW — the subject's external activity rows in this tenant (a refused read fails closed). */
export async function collectExternalActivityForSubject(svc: Svc, a: { brokerageId: string; contactIds: string[] }): Promise<{ ok: true; rows: Record<string, unknown[]> } | { ok: false; error: string }> {
  const ids = [...new Set(a.contactIds.filter(Boolean))]
  const rows: Record<string, unknown[]> = Object.fromEntries(SUBJECT_TABLES.map((t) => [t, []]))
  if (!a.brokerageId || ids.length === 0) return { ok: true, rows }
  for (const t of SUBJECT_TABLES) {
    const { data, error } = await svc.from(t).select("*").eq("brokerage_id", a.brokerageId).in("contact_id", ids)
    if (error) return { ok: false, error: `${t} read refused: ${error.message ?? "refused"}` }
    rows[t] = (data ?? []) as unknown[]
  }
  return { ok: true, rows }
}

/** RIGHT TO DELETE — deletes exactly the subject's rows inside the tenant, each delete selected and COUNTED (CLAUDE.md §3). */
export async function eraseExternalActivityForSubject(svc: Svc, a: { brokerageId: string; contactIds: string[] }): Promise<{ ok: true; deleted: Record<string, number> } | { ok: false; error: string }> {
  const ids = [...new Set(a.contactIds.filter(Boolean))]
  const deleted: Record<string, number> = Object.fromEntries(SUBJECT_TABLES.map((t) => [t, 0]))
  if (!a.brokerageId) return { ok: false, error: "no tenant — nothing erased" }
  if (ids.length === 0) return { ok: true, deleted }
  for (const t of SUBJECT_TABLES) {
    const { data, error } = await svc.from(t).delete().eq("brokerage_id", a.brokerageId).in("contact_id", ids).select("id")
    if (error) return { ok: false, error: `${t} delete refused: ${error.message ?? "refused"}` }
    deleted[t] = ((data ?? []) as unknown[]).length
  }
  return { ok: true, deleted }
}
