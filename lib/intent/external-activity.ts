// lib/intent/external-activity.ts
//
// EXTERNAL ACTIVITY — THE ONE GOVERNED ENTRY (wave 157, lane 157H; owner: "wire external activity action"; ratified D19 + D25).
//
// WHAT IT REPLACES. `trackExternalActivity` was a PUBLIC server action (app/actions/lead-intelligence.ts, "use server" — every
// export a public HTTP endpoint) that took a caller-supplied visitorId, source, behaviour type, property address and search
// criteria, attached them to a VISITOR's behavioral_signals row and raised its intent score by 10. Its only caller attached a
// newly-scraped listing to every visitor who shared a city — a "view" nobody observed. The owner ruled (D19): external activity
// ONLY from an actually observed first-party or contracted integrated event with provenance; (D25): keep the legitimate door
// wired, remove only the fabricated tracking. The door is no longer public: it lives HERE, takes only a source the SERVER verified
// (never a body), and every record carries its evidence.
//
// TWO DOORS IN, BOTH WITH A PRODUCTION CALLER (CLAUDE.md §1 — no admission branch without one):
//   · trackExternalActivity / syncConnectedIdxActivity — the tenant's CONNECTED IDX account (a person who registered on the
//     tenant's IDX site and SAVED a listing). Caller: app/actions/lead-intelligence.ts syncIDXBrokerActivity ← enrichLeadData.
//   · admitPublicFirstPersonPosts — public first-person posts found by the territory hunt or delivered by a registered Exa
//     monitor. Caller: lib/acquisition-plays/runner.ts runEarlyOpportunityPlays (← the Exa monitor webhook
//     app/api/webhooks/exa/route.ts → lib/providers/exa/monitors.ts handleExaWebhookDelivery, and the territory hunt).
//
// TOMBSTONE (wave 157 round 2 — families this entry admitted with no production door; each activity has its canonical path):
//   · user_submitted_property_search → lib/buyer-search/buyer-criteria.ts:262 saveBuyerCriteria / :495 recordBuyerUtterance
//     (the buyer's own search words + criteria changes; the movement manager reads them, lib/intent/movement-signals.ts
//     EXISTING_CONTACT_CHANGE_DOORS criteria_change → reassessExistingContact).
//   · connected_business_reply → lib/communications/inbound-record.ts:434 processInboundCommunication (inbound email / SMS / DM /
//     voice) → lib/communications/inbound-responder.ts:131 respondToInboundCommunication. Routing a reply here too would answer it twice.
//   · authorized_partner_webhook → NONE EXISTS: no partner route in app/api/webhooks/ delivers a verified subject's property
//     activity (GoHighLevel is sync-out only — app/api/webhooks/gohighlevel/route.ts; Meta lead ads create a lead —
//     app/api/webhooks/meta-leadgen/route.ts). Admitting it here would be a door with nothing behind it.
//   · licensed_vendor_event → app/api/webhooks/batchdata-smart-search/route.ts → lib/kernel/scraping.ts ingestRawSourceBatch
//     (the licensed vendor's pushed matches already walk THE RawData producer).
//   · first_party_identified_visit → lib/enrichment/first-party-intent-watcher.ts:99 watchFirstPartyIntent (reads
//     website_visitors once lane 157I links a session to a Contact → the ONE responder). Re-ingesting those rows here would
//     count a visit twice (lane 157I).
//   · anonymous_site_activity → the tenant's own site analytics (lib/lead-intelligence/track-behavior.ts); a cookie / IP /
//     household / device is refused at THIS door as a person (shared_identity_not_a_person).
//   · property_record → lib/intent/public-record-facts.ts (permits / transfers on the PROPERTY) and, for a public page, the
//     public-request play's `public_record_or_permit` class (lib/acquisition-plays/public-request.ts nonPersonIntelligenceClass).
//
// THE SHAPE: allowed source → normalized evidence (normalizeExternalEvidence: source_family, provider, source_record_id,
// evidence_url, observed_at, fetched_at, source_updated_at, confidence, subject_class, subject_id_or_null, consent_rights,
// freshness, territory, tenant, eligible_next_action, cost + a stable evidence digest + a source-specific TTL judged from the
// EVENT's own age; undated → research only) → routed by identity truth → ONE ledger claim per digest (a replay is one signal) →
// recovery (pollExternalSource: an outage is a capped pending retry; a revoked integration fetches nothing and RETRACTS the
// not-yet-acted signals derived from it) → privacy (collect / eraseExternalActivityForSubject reach every person-level row this
// entry and its responder derive).
//
// NOT server-only and NOT "use server": a library module, simulator-driven (scripts/wave157-h-guard.ts).

import { CREDENTIAL_FOUND, type CredentialFound } from "@/lib/connections/connection-truth"
import { createHash } from "node:crypto"
import { BREAKING_MAX_AGE_MS } from "@/lib/content-intel/topic-intake"
import { PUBLIC_REQUEST_MAX_AGE_DAYS, type PlayResult } from "@/lib/acquisition-plays/contract"
import type { ExaHuntClient, ExaHuntResult } from "@/lib/providers/exa/hunting"
import type { PlayMarket } from "@/lib/acquisition-plays/moving-corridor"

type Svc = { from: (t: string) => any }
const DAY_MS = 86_400_000

// ── vocabularies (one spelling each — CLAUDE.md §6) ─────────────────────────────────────────────────────────────────────

/** The source families with a production door (see the header). `topic_material` is internal: a post rerouted by the screen. */
const EXTERNAL_SOURCE_FAMILIES = Object.freeze(["connected_idx_event", "public_first_person_post", "topic_material"] as const)
export type ExternalSourceFamily = (typeof EXTERNAL_SOURCE_FAMILIES)[number]

/** Where each RETIRED family's activity is handled (the tombstone above, as data — said on refusal). */
const RETIRED_FAMILIES: Readonly<Record<string, string>> = Object.freeze({
  user_submitted_property_search: "lib/buyer-search/buyer-criteria.ts saveBuyerCriteria / recordBuyerUtterance",
  connected_business_reply: "lib/communications/inbound-record.ts processInboundCommunication",
  authorized_partner_webhook: "no partner webhook with a verifiable subject exists",
  licensed_vendor_event: "app/api/webhooks/batchdata-smart-search/route.ts → ingestRawSourceBatch",
  first_party_identified_visit: "lib/enrichment/first-party-intent-watcher.ts watchFirstPartyIntent",
  anonymous_site_activity: "the tenant's own site analytics (aggregate only)",
  property_record: "lib/intent/public-record-facts.ts",
})

/** How the event names its subject. Only the first four can ever establish an individual. */
const IDENTITY_BASES = Object.freeze(["record_key", "verified_match", "self_identified", "published_contact", "ip_address", "cookie", "household", "device", "name_only", "none"] as const)
export type IdentityBasis = (typeof IDENTITY_BASES)[number]
/** A shared signal — it identifies a connection, a browser or an address, never one individual. */
const SHARED_IDENTITY: ReadonlySet<string> = new Set(["ip_address", "cookie", "household", "device"])

const EXTERNAL_ACTIVITY_KINDS = Object.freeze(["listing_saved", "public_statement", "topic_post"] as const)
export type ExternalActivityKind = (typeof EXTERNAL_ACTIVITY_KINDS)[number]
/** Explicit interest — the kinds that may trigger an immediate, useful answer through the arbiter. */
const EXPLICIT_INTEREST: ReadonlySet<ExternalActivityKind> = new Set(["listing_saved"])

/** SOURCE-SPECIFIC TTL in days, measured from the EVENT's own time. A public post rides the play's own window (read, not restated). */
const EXTERNAL_SOURCE_TTL_DAYS: Readonly<Record<ExternalSourceFamily, number>> = Object.freeze({
  connected_idx_event: 30, public_first_person_post: PUBLIC_REQUEST_MAX_AGE_DAYS, topic_material: 30,
})
/** "Breaking" is the topic pool's own policy line (lib/content-intel/topic-intake.ts BREAKING_MAX_AGE_MS) — one number, never two. */
const BREAKING_WINDOW_MS = BREAKING_MAX_AGE_MS
/** Retries of one poll cycle before it is HELD as exhausted (a visible state, never "no activity"). */
const EXTERNAL_POLL_MAX_ATTEMPTS = 3

export type ExternalFreshness = "breaking" | "current" | "expired" | "undated"
export type ExternalConfidence = "verified" | "reported" | "research_only" | "unknown"
export type ExternalSubjectClass = "existing_contact" | "unqualified_person" | "anonymous" | "topic"
export type ExternalNextAction = "offer_service" | "record_only" | "raw_data_intake" | "aggregate_only" | "topic_pool" | "research_only" | "none"
export type ConsentRights = "integration_terms" | "public_post_owner_ruling_b4" | "none"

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
  /** When the source last changed the record. */
  sourceUpdatedAt?: string | null
  activity: { kind: ExternalActivityKind; propertyAddress?: string | null; mlsNumber?: string | null; details?: Record<string, unknown> | null }
  subject: { identity: IdentityBasis; email?: string | null }
  text?: string | null
  title?: string | null
  territory?: { city?: string | null; state?: string | null; zip?: string | null } | null
  costUsd?: number | null
}

/** What the SERVER verified before calling — never parsed from a request body. A null tenant = the platform territory pool. */
export interface ExternalActivityVerification {
  brokerageId: string | null
  verifiedBy: "integration_poll" | "monitor_registry" | "territory_hunt"
  integration?: { provider: string } | null
  /** The Contact the verifying door already resolved inside this tenant (re-read here). */
  contactId?: string | null
  /** The territory market (public posts) — its id scopes a platform-pool digest. */
  marketId?: string | null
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
  tenant: string | null
  eligible_next_action: ExternalNextAction
  cost: number | null
  evidence_digest: string
  ttl_days: number
  expires_at: string | null
}

const isoOrNull = (v: string | null | undefined): string | null => {
  if (!v) return null
  const t = Date.parse(v)
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32)

// ── normalization (PURE) ────────────────────────────────────────────────────────────────────────────────────────────────

export type NormalizeResult = { ok: true; evidence: ExternalEvidence } | { ok: false; code: string; reason: string }

/**
 * PURE. One event + its verification → the normalized evidence, or the reason it may not exist.
 * @proofSeam scripts/wave157-h-guard.ts drives the freshness / TTL / digest rules directly; production callers: the two doors below.
 */
export function normalizeExternalEvidence(e: ExternalActivityEvent, v: ExternalActivityVerification, now: Date): NormalizeResult {
  const no = (code: string, reason: string): NormalizeResult => ({ ok: false, code, reason })
  if (!e || !(EXTERNAL_SOURCE_FAMILIES as readonly string[]).includes(e.family)) {
    const where = e && RETIRED_FAMILIES[String(e.family)]
    return no("source_not_allowed", where ? `"${String(e.family)}" is not admitted here — it is handled by ${where}` : `"${String(e?.family)}" is not an allowed external source family`)
  }
  if (!v) return no("missing_verification", "no verifying door")
  if (!v.brokerageId && !(e.family !== "connected_idx_event" && v.marketId)) return no("missing_tenant", "no verified tenant — the tenant comes from the verifying door, never from the event")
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

  const id = e.subject.identity
  const personIdentity = id === "record_key" || id === "verified_match" || id === "self_identified" || (id === "published_contact" && e.family === "public_first_person_post")
  const subjectClass: ExternalSubjectClass = e.family === "topic_material" ? "topic"
    : SHARED_IDENTITY.has(id) || !personIdentity ? "anonymous"
    : v.contactId ? "existing_contact" : "unqualified_person"
  const confidence: ExternalConfidence = !eventAt ? "research_only" : subjectClass === "anonymous" ? "unknown" : e.family === "connected_idx_event" ? "verified" : "reported"
  const next: ExternalNextAction =
    subjectClass === "anonymous" ? "aggregate_only"
      : subjectClass === "topic" ? "topic_pool"
      : freshness === "undated" ? "research_only"
      : subjectClass === "unqualified_person" ? (freshness === "expired" ? "none" : "raw_data_intake")
      : freshness === "expired" || !EXPLICIT_INTEREST.has(e.activity.kind) ? "record_only"
      : "offer_service"

  // THE DIGEST: the source's own id when it has one; else the observation's content (never the fetch time, never a random id).
  const anchor = e.sourceRecordId && String(e.sourceRecordId).trim()
    ? `rec:${String(e.sourceRecordId).trim()}`
    : `content:${eventAt ?? "undated"}|${e.activity.kind}|${(e.activity.propertyAddress ?? "").toLowerCase().trim()}|${(e.activity.mlsNumber ?? "").trim()}|${(e.evidenceUrl ?? "").trim()}|${(e.subject.email ?? "").toLowerCase().trim()}|${sha(String(e.text ?? ""))}`
  const scope = v.brokerageId ?? `platform_market:${v.marketId}`
  const digest = sha(`${scope}|${e.family}|${String(e.provider).toLowerCase().trim()}|${anchor}`)
  const t = e.territory ?? null
  return {
    ok: true,
    evidence: {
      source_family: e.family, provider: String(e.provider).toLowerCase().trim(), source_record_id: e.sourceRecordId ? String(e.sourceRecordId) : null,
      evidence_url: e.evidenceUrl && /^https?:\/\//i.test(e.evidenceUrl) ? e.evidenceUrl : null,
      observed_at: observedAt, fetched_at: now.toISOString(), source_updated_at: sourceUpdatedAt,
      confidence, subject_class: subjectClass, subject_id_or_null: subjectClass === "existing_contact" ? (v.contactId ?? null) : null,
      consent_rights: e.family === "connected_idx_event" ? "integration_terms" : e.family === "public_first_person_post" ? "public_post_owner_ruling_b4" : "none",
      freshness, territory: t ? { city: t.city ?? null, state: t.state ?? null, zip: t.zip ?? null } : null,
      tenant: v.brokerageId ?? null, eligible_next_action: next,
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
  publicRequest?: typeof import("@/lib/acquisition-plays/public-request").runPublicRequestPlay
  publicRequestDeps?: import("@/lib/acquisition-plays/public-request").PublicRequestDeps
  topicIntake?: typeof import("@/lib/content-intel/topic-intake").intakeTopicIdeas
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

// ── door 1: one connected-integration event for a Contact ───────────────────────────────────────────────────────────────

export type ExternalRoute = "contact_activity" | "aggregate_only" | "research_only" | "refused"

export interface ExternalActivityResult {
  status: "admitted" | "replayed" | "routed" | "refused"
  route: ExternalRoute
  code: string
  reason: string
  evidence: ExternalEvidence | null
  activityRowId: string | null
  arbiter: { action: string; reason: string } | null
  nextTrigger: { kind: "arbiter_decision" | "next_observed_event" | "none"; detail: string }
}

const out = (r: Partial<ExternalActivityResult> & Pick<ExternalActivityResult, "status" | "route" | "code" | "reason">): ExternalActivityResult =>
  ({ evidence: null, activityRowId: null, arbiter: null, nextTrigger: { kind: "none", detail: r.reason }, ...r })

/** The responder's `signal_data.source` for one source — also the key revocation retracts by (one spelling). */
const derivedSource = (family: string, provider: string) => `external_activity:${family}:${provider}`

/**
 * THE ENTRY for one connected-integration event. Never throws. Never accepts a tenant, a person or an interest the verifying door
 * did not establish: the tenant is `verification.brokerageId`; the person is the Contact the door resolved INSIDE that tenant
 * (re-read here). Production caller: syncConnectedIdxActivity below.
 */
export async function trackExternalActivity(
  svc: Svc,
  event: ExternalActivityEvent,
  verification: ExternalActivityVerification,
  deps: ExternalActivityDeps = {},
): Promise<ExternalActivityResult> {
  const now = deps.now ?? new Date()
  try {
    if (!event || event.family !== "connected_idx_event") {
      const where = event && RETIRED_FAMILIES[String(event.family)]
      return out({ status: "refused", route: "refused", code: "source_not_allowed", reason: where ? `"${String(event.family)}" is not admitted here — it is handled by ${where}` : `"${String(event?.family)}" is not a connected-integration source (public posts enter through admitPublicFirstPersonPosts)` })
    }
    if (SHARED_IDENTITY.has(event.subject?.identity)) {
      return out({ status: "refused", route: "aggregate_only", code: "shared_identity_not_a_person", reason: `a ${event.subject.identity.replace(/_/g, " ")} identifies a connection or a household, never one individual — no person-level record is made` })
    }
    if (!verification?.brokerageId || verification.verifiedBy !== "integration_poll" || !verification.integration?.provider) {
      return out({ status: "refused", route: "refused", code: "integration_unverified", reason: "an integration event needs the tenant and the integration the verifying door checked" })
    }
    const st = await (deps.integrationStatus ?? defaultIntegrationStatus)(svc, verification.brokerageId, verification.integration.provider)
    const refusal = integrationRefusal(st)
    if (refusal) return out({ status: "refused", route: "refused", code: refusal.code, reason: refusal.reason })
    if (!verification.contactId) return out({ status: "refused", route: "refused", code: "not_a_contact", reason: "the integration's registrant is not a Contact of this brokerage — a registrant enters through the tenant's own lead capture, not this door" })

    const { data, error } = await svc.from("contacts").select("id, deleted_at, opted_out_at").eq("id", verification.contactId).eq("brokerage_id", verification.brokerageId).maybeSingle()
    if (error) return out({ status: "refused", route: "refused", code: "contact_unreadable", reason: `the contact could not be read (${error.message}) — nothing recorded` })
    if (!data) return out({ status: "refused", route: "refused", code: "contact_not_in_tenant", reason: "that contact is not in this brokerage — nothing recorded" })
    const c = data as { id: string; deleted_at?: string | null; opted_out_at?: string | null }
    if (c.deleted_at) return out({ status: "refused", route: "refused", code: "subject_erased", reason: "the person was deleted — no source-derived signal is recorded" })
    if (c.opted_out_at) return out({ status: "refused", route: "refused", code: "consent_revoked", reason: "the person opted out — no new source-derived signal is recorded about them" })

    const norm = normalizeExternalEvidence(event, { ...verification, contactId: c.id }, now)
    if (!norm.ok) return out({ status: "refused", route: "refused", code: norm.code, reason: norm.reason })
    const ev = norm.evidence
    if (ev.subject_class !== "existing_contact") return out({ status: "refused", route: "aggregate_only", code: "identity_not_a_person", reason: "the event does not identify one person — no person-level record", evidence: ev })
    if (ev.eligible_next_action === "research_only") {
      return out({ status: "routed", route: "research_only", code: "undated_research_only", reason: "the source gave no event time — kept as research only (lower confidence), never a contact activity or a trigger", evidence: ev })
    }
    const ledger = deps.ledger ?? (await import("@/lib/kernel/action-ledger")).withActionLedger
    return admitContactActivity(svc, event, verification.brokerageId, ev, c.id, ledger, deps, now)
  } catch (err) {
    return out({ status: "refused", route: "refused", code: "threw", reason: err instanceof Error ? err.message : String(err) })
  }
}

/** ONE contact-activity row (the IDX survivor table) + the ONE responder, inside ONE consumed-once ledger claim. */
async function admitContactActivity(
  svc: Svc, e: ExternalActivityEvent, brokerageId: string, ev: ExternalEvidence, contactId: string,
  ledger: NonNullable<ExternalActivityDeps["ledger"]>, deps: ExternalActivityDeps, now: Date,
): Promise<ExternalActivityResult> {
  let result = out({ status: "replayed", route: "contact_activity", code: "replayed", reason: "this observation was already admitted — one event, one signal", evidence: ev })
  const answered = await ledger<ExternalActivityResult>(
    {
      brokerageId, action: "intent.external_activity.admit", actor: { type: "manager", managerKey: "data_steward" },
      subject: { type: "contact", id: contactId }, idempotencyKey: `external_activity:${brokerageId}:${ev.evidence_digest}`,
      reasonCode: ev.eligible_next_action === "offer_service" ? "BUYER_PROPERTY_MATCH" : "NO_ACTION_NEEDED",
      reasonDetail: `${ev.source_family}/${ev.provider} ${e.activity.kind} (${ev.confidence}, ${ev.freshness})`.slice(0, 500),
      systemSource: "external_activity", trustClass: "verified_first_party",
      // The ledger row is the evidence RECEIPT: provenance + digest only — no address, no email, no text.
      detail: { evidence_digest: ev.evidence_digest, source_family: ev.source_family, provider: ev.provider, source_record_id: ev.source_record_id, confidence: ev.confidence, consent_rights: ev.consent_rights, freshness: ev.freshness, ttl_days: ev.ttl_days, expires_at: ev.expires_at, fetched_at: ev.fetched_at, source_updated_at: ev.source_updated_at, activity_kind: e.activity.kind, eligible_next_action: ev.eligible_next_action },
    },
    async () => {
      const row = await writeContactActivityRow(svc, e, brokerageId, ev, contactId)
      if (!row.ok) return (result = out({ status: "refused", route: "refused", code: "activity_write_refused", reason: row.error, evidence: ev }))
      let arbiter: ExternalActivityResult["arbiter"] = null
      let nextTrigger: ExternalActivityResult["nextTrigger"] = { kind: "next_observed_event", detail: `older than the ${ev.ttl_days}-day window for ${ev.source_family} — recorded as history; the next observed event re-decides` }
      if (ev.eligible_next_action === "offer_service") {
        const respond = deps.respond ?? (await import("@/lib/ai-isa/followup-arbiter")).respondToLifeChangeSignal
        const r = await respond(svc, { brokerageId, subject: { type: "contact", id: contactId }, signalType: "buying_intent", source: derivedSource(ev.source_family, ev.provider), now, detail: { evidence_digest: ev.evidence_digest, activity_kind: e.activity.kind, observed_at: ev.observed_at, confidence: ev.confidence, expires_at: ev.expires_at } })
        arbiter = { action: r.action, reason: r.reason }
        nextTrigger = { kind: "arbiter_decision", detail: `the governed responder decided now (${r.action}) — consent, DNC, quiet hours and frequency still govern the channel` }
      }
      return (result = out({ status: "admitted", route: "contact_activity", code: "contact_activity_recorded", reason: "one verified contact activity recorded with its evidence", evidence: ev, activityRowId: row.id, arbiter, nextTrigger }))
    },
    {
      settle: (r) => ({ status: r.status === "refused" ? "failed" : "executed", outcome: r.code, providerRef: r.activityRowId ? `lead_idx_property_interactions:${r.activityRowId}` : null, error: r.status === "refused" ? r.reason : null }),
      replay: (claim) => claim.kind === "refused" ? out({ status: "refused", route: "refused", code: "ledger_refused", reason: `the action ledger refused the claim: ${claim.error}`, evidence: ev })
        : claim.kind === "unknown" || claim.kind === "in_flight" ? out({ status: "refused", route: "refused", code: "earlier_admission_unsettled", reason: `an earlier admission of this observation is ${claim.kind === "unknown" ? "unsettled" : "in flight"} — not repeated until it settles`, evidence: ev })
        : result,
    },
    { client: svc as never, now },
  )
  return answered ?? result
}

/** The IDX survivor table (contact-keyed, m630). external_behavior is NOT written: see the tombstone at its old writers. */
async function writeContactActivityRow(svc: Svc, e: ExternalActivityEvent, brokerageId: string, ev: ExternalEvidence, contactId: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { data, error } = await svc.from("lead_idx_property_interactions").insert({
    contact_id: contactId, brokerage_id: brokerageId, mls_number: e.activity.mlsNumber ?? null, property_address: e.activity.propertyAddress ?? null,
    property_details: e.activity.details ?? null, interaction_type: e.activity.kind,
    // `shared` is left to its column default (false): no admitted activity kind is a share, and a write nobody reads is noise.
    requested_showing: false, saved: e.activity.kind === "listing_saved",
    interaction_metadata: { provenance: { evidence_digest: ev.evidence_digest, provider: ev.provider, source_record_id: ev.source_record_id, confidence: ev.confidence, freshness: ev.freshness, fetched_at: ev.fetched_at, consent_rights: ev.consent_rights } },
    occurred_at: ev.observed_at,
  }).select("id").single()
  if (error) return { ok: false, error: `lead_idx_property_interactions insert refused: ${error.message}` }
  return { ok: true, id: String((data as { id: string }).id) }
}

// ── door 2: public first-person posts (the hunt and the Exa monitor webhook) ────────────────────────────────────────────

/**
 * THE ENTRY for public posts, for BOTH production callers (the territory hunt and a registered Exa monitor's delivery, through
 * lib/acquisition-plays/runner.ts). Per post: normalized evidence (digest, the post's own age against the play's window); a
 * competitor's / promoter's material goes to the topic pool ONLY; everything else walks the public-request play (its identity /
 * first-person / rights / pre-pull dedup gates → THE RawData producer, or the arbiter for an existing Contact) inside ONE ledger
 * claim keyed by the evidence digest, so the same post delivered twice is ONE candidate. A platform-pool territory (no tenant) has
 * no ledger row to claim: there the producer's own C35 key (the statement copy key) is the replay guard — said in the blind spots.
 */
export async function admitPublicFirstPersonPosts(
  svc: Svc,
  a: { market: PlayMarket; hunt: ExaHuntClient | null; results?: ExaHuntResult[] | null; now?: Date; verifiedBy?: "monitor_registry" | "territory_hunt" },
  deps: ExternalActivityDeps = {},
): Promise<PlayResult> {
  const now = a.now ?? deps.now ?? new Date()
  const play = deps.publicRequest ?? (await import("@/lib/acquisition-plays/public-request")).runPublicRequestPlay
  const merged: PlayResult = { play: "public_request_assist", status: "nothing_found", evidence: [], actions: [], refused: [], blindSpots: [], costUsd: 0 }
  let results: ExaHuntResult[]
  if (a.results) results = a.results
  else {
    const [{ huntTerritory }, { publicRequestSearches }] = await Promise.all([import("@/lib/providers/exa/hunting"), import("@/lib/acquisition-plays/public-request")])
    const hunt = await huntTerritory(a.hunt, publicRequestSearches(a.market), now)
    merged.costUsd = hunt.costUsd
    merged.blindSpots.push(...hunt.errors)
    if (hunt.status === "provider_unconfigured") return { ...merged, status: "provider_unconfigured" }
    results = hunt.results
  }
  const tenant = a.market.brokerage_id ?? null
  const share = results.length > 0 && merged.costUsd > 0 ? merged.costUsd / results.length : 0
  const ledger = deps.ledger ?? (await import("@/lib/kernel/action-ledger")).withActionLedger
  const { classifyTopicExclusion } = await import("@/lib/content-intel/topic-intake")
  if (!tenant) merged.blindSpots.push("platform-pool territory: no tenant ledger — a redelivered post is held by the RawData producer's statement key, not by the evidence digest")

  for (const r of results) {
    const event: ExternalActivityEvent = {
      family: "public_first_person_post", provider: "exa", sourceRecordId: r.id, evidenceUrl: r.url, observedAt: r.publishedDate, title: r.title, text: r.text,
      activity: { kind: "public_statement" }, subject: { identity: "published_contact" },
      territory: { city: a.market.city, state: a.market.state, zip: a.market.zip_codes?.[0] ?? null }, costUsd: share || null,
    }
    const v: ExternalActivityVerification = { brokerageId: tenant, verifiedBy: a.verifiedBy ?? (a.results ? "monitor_registry" : "territory_hunt"), marketId: a.market.id }
    const norm = normalizeExternalEvidence(event, v, now)
    if (!norm.ok) { merged.refused.push({ what: `post ${r.url ?? r.id}`, why: norm.reason }); continue }
    const ev = norm.evidence
    if (ev.freshness === "expired") { merged.refused.push({ what: `post ${r.url ?? r.id}`, why: `posted ${ev.observed_at} — older than the ${ev.ttl_days}-day window: history, not a person asking now` }); continue }

    // A competitor's / promoter's material is a TOPIC at most — never a person, never outreach.
    const ex = classifyTopicExclusion({ title: r.title ?? "", text: r.text ?? "", sourceKind: "community_post" })
    if (ex.excluded) {
      merged.refused.push({ what: `person path for ${r.url ?? r.id}`, why: `competitor / promotional material (${ex.reason}) — the topic pool only` })
      if (!tenant) { merged.blindSpots.push("a platform-pool competitor post is not filed as a topic (the pool needs a tenant source)"); continue }
      const intake = deps.topicIntake ?? (await import("@/lib/content-intel/topic-intake")).intakeTopicIdeas
      const t = await intake(svc, { brokerageId: tenant, now, ideas: [{ sourceKind: "community_post", title: String(r.title ?? r.text ?? "").slice(0, 200), sourceUrl: ev.evidence_url, publishedAt: ev.observed_at, observedAt: ev.observed_at ?? ev.fetched_at, evidence: { kind: "unknown", note: `public post (${ev.freshness})` }, rights: "public_citation", dedupKey: `external:${ev.evidence_digest}` }] })
      merged.actions.push({ kind: "none", target: "intakeTopicIdeas", detail: { topic_stored: t.inserted + t.merged, excluded: t.excluded.map((x) => x.reason), url: ev.evidence_url } })
      continue
    }

    const runOne = () => play(svc, { market: a.market, hunt: null, results: [r], now, costUsd: share }, deps.publicRequestDeps ?? {})
    let one: PlayResult | null = null
    if (tenant) {
      let replayedAs: string | null = null
      one = await ledger<PlayResult | null>(
        {
          brokerageId: tenant, action: "intent.external_activity.admit", actor: { type: "manager", managerKey: "data_steward" },
          subject: { type: "public_post", ref: ev.evidence_digest }, idempotencyKey: `external_activity:${tenant}:${ev.evidence_digest}`,
          reasonCode: "NO_ACTION_NEEDED", reasonDetail: `public post via ${v.verifiedBy} (${ev.freshness})`, systemSource: "external_activity", trustClass: "public_web_text",
          detail: { evidence_digest: ev.evidence_digest, source_family: ev.source_family, provider: ev.provider, source_record_id: ev.source_record_id, freshness: ev.freshness, ttl_days: ev.ttl_days, expires_at: ev.expires_at, fetched_at: ev.fetched_at, verified_by: v.verifiedBy },
        },
        runOne,
        {
          settle: (p) => ({ status: p && p.status !== "refused" ? "executed" : "failed", outcome: p ? `${p.status}:${p.actions.map((x) => x.kind).join("+") || "none"}` : "none", error: p && p.status === "refused" ? p.refused.map((x) => x.why).join("; ").slice(0, 400) : null }),
          replay: (claim) => { replayedAs = claim.kind === "refused" ? `the ledger refused: ${claim.error}` : `already admitted (${claim.kind})`; return null },
        },
        { client: svc as never, now },
      )
      if (!one) { merged.refused.push({ what: `post ${r.url ?? r.id}`, why: `${replayedAs ?? "not run"} — one post, one candidate` }); continue }
    } else one = await runOne()
    merged.evidence.push(...one.evidence)
    merged.actions.push(...one.actions)
    merged.refused.push(...one.refused)
    merged.blindSpots.push(...one.blindSpots)
  }
  merged.status = merged.actions.some((x) => x.kind !== "none") ? "acted" : "nothing_found"
  return merged
}

// ── polling with a capped retry, and revocation ─────────────────────────────────────────────────────────────────────────

export type PollFetch<T> = () => Promise<{ status: "ok"; items: T[] } | { status: "not_found" } | { status: "unavailable"; error: string } | { status: "refused"; reason: string }>

export type PollResult<T> =
  | { status: "fetched"; items: T[] }
  | { status: "no_activity" }
  | { status: "pending_retry"; attempts: number; error: string }
  | { status: "retry_exhausted"; attempts: number }
  | { status: "already_polled"; detail: string }
  | { status: "integration_not_connected"; reason: string; retracted: number }
  | { status: "platform_feed_not_tenant" | "integration_unreadable"; reason: string }
  | { status: "refused"; reason: string }

/**
 * REVOCATION RETRACTS DERIVED ELIGIBILITY. The responder files a not-yet-acted signal (signal_reactivations, isa_reactivated =
 * false) that the nurture / Sphere / arbiter loops act on later; every one of those readers acts on a row that EXISTS, so the
 * retraction is the delete of exactly the not-yet-acted rows this source derived (signal_data.source = derivedSource), counted.
 * An acted row is history and stays. The source's own activity rows stay as history too (dated; they decay on their age).
 */
async function retractDerivedSignals(svc: Svc, brokerageId: string, source: string): Promise<{ ok: true; retracted: number } | { ok: false; error: string }> {
  const { data, error } = await svc.from("signal_reactivations").select("id").eq("brokerage_id", brokerageId).eq("isa_reactivated", false).eq("signal_data->>source", source).limit(500)
  if (error) return { ok: false, error: `signal_reactivations read refused: ${error.message}` }
  const ids = ((data ?? []) as Array<{ id: string }>).map((r) => r.id)
  if (ids.length === 0) return { ok: true, retracted: 0 }
  const { data: del, error: dErr } = await svc.from("signal_reactivations").delete().eq("brokerage_id", brokerageId).eq("isa_reactivated", false).in("id", ids).select("id")
  if (dErr) return { ok: false, error: `signal_reactivations retraction refused: ${dErr.message}` }
  return { ok: true, retracted: ((del ?? []) as unknown[]).length }
}

/**
 * One poll of a connected source for one subject, once per UTC day, behind ONE ledger claim. An outage settles `failed` with
 * outcome `pending_retry` — the next sync re-claims it (attempts + 1) — until EXTERNAL_POLL_MAX_ATTEMPTS, then HELD
 * `retry_exhausted`. The integration is re-checked INSIDE every claim: a revoked source fetches nothing and retracts what it derived.
 */
async function pollExternalSource<T>(
  svc: Svc,
  a: { brokerageId: string; provider: string; derivedFrom: string; subject: { type: "contact"; id: string } },
  fetch: PollFetch<T>,
  deps: ExternalActivityDeps,
): Promise<PollResult<T>> {
  const now = deps.now ?? new Date()
  const key = `external_poll:${a.brokerageId}:${a.provider}:${a.subject.type}:${a.subject.id}:${now.toISOString().slice(0, 10)}`
  const { data: prior, error: priorErr } = await svc.from("agent_action_ledger").select("status, attempts, outcome").eq("brokerage_id", a.brokerageId).eq("idempotency_key", key).maybeSingle()
  if (priorErr && !/42P01|PGRST205|does not exist/i.test(`${priorErr.code ?? ""} ${priorErr.message ?? ""}`)) return { status: "refused", reason: `the poll's ledger could not be read (${priorErr.message}) — not polled (fail closed)` }
  // Named for what it is (a ledger row): `p` elsewhere in this file is a plan result, and a shared name made the vocabulary
  // census judge the plan's "refused" against the ledger's status CHECK (test:check-vocabulary).
  const priorRow = prior as { status?: string; attempts?: number; outcome?: string } | null
  if (priorRow && priorRow.status === "failed" && priorRow.outcome === "pending_retry" && (priorRow.attempts ?? 1) >= EXTERNAL_POLL_MAX_ATTEMPTS) return { status: "retry_exhausted", attempts: priorRow.attempts ?? EXTERNAL_POLL_MAX_ATTEMPTS }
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
        if (refusal.retry) return (res = { status: "pending_retry", attempts: (priorRow?.attempts ?? 0) + 1, error: refusal.reason })
        if (refusal.code === "integration_not_connected") {
          const r = await retractDerivedSignals(svc, a.brokerageId, a.derivedFrom)
          return (res = r.ok ? { status: "integration_not_connected", reason: refusal.reason, retracted: r.retracted } : { status: "refused", reason: `${refusal.reason}; ${r.error} — the retraction did not run (said, not assumed)` })
        }
        return (res = { status: "platform_feed_not_tenant", reason: refusal.reason })
      }
      const f = await fetch()
      if (f.status === "unavailable") return (res = { status: "pending_retry", attempts: (priorRow?.attempts ?? 0) + 1, error: f.error })
      if (f.status === "refused") return (res = { status: "refused", reason: f.reason })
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

/** One saved listing as lib/idxbroker-client.ts fetchLeadActivity returns it (IDX `GET /leads/property/{leadID}`). */
export interface IdxLeadActivityRow {
  id?: string | null; mlsID?: string | null; address?: string | null; listPrice?: number | null; bedrooms?: number | null; bathrooms?: number | null
  sqft?: number | null; propType?: string | null; type?: string | null; timestamp?: string | null; metadata?: Record<string, unknown> | null
}

/** Only an activity the integration itself calls a save is a save (wave 160 F6); anything else is not guessed into one. */
function idxActivityKind(type: string | null | undefined): ExternalActivityKind | null {
  return String(type ?? "").trim().toLowerCase() === "saved" ? "listing_saved" : null
}

export interface ConnectedIdxSyncResult {
  synced: boolean
  reason?: string
  admitted: number
  replayed: number
  researchOnly: number
  arbiterCalls: number
  retracted: number
  poll: PollResult<IdxLeadActivityRow>["status"]
}

/**
 * The tenant's connected IDX account → this Contact's saved listings, through THE entry. Called by
 * app/actions/lead-intelligence.ts syncIDXBrokerActivity (the contact row and the tenant were read by that door; the IDX client was
 * resolved for that tenant by IDXBrokerClient.forBrokerage). The person is matched by the email they REGISTERED with.
 */
export async function syncConnectedIdxActivity(
  svc: Svc,
  a: { brokerageId: string; contactId: string; email: string; idx: { fetchLeadActivity: (email: string) => ReturnType<PollFetch<IdxLeadActivityRow>> } },
  deps: ExternalActivityDeps = {},
): Promise<ConnectedIdxSyncResult> {
  const empty = { admitted: 0, replayed: 0, researchOnly: 0, arbiterCalls: 0, retracted: 0 }
  const base = deps.integrationStatus ?? defaultIntegrationStatus
  let memo: Promise<IntegrationStatus> | null = null
  const memoDeps: ExternalActivityDeps = { ...deps, integrationStatus: (s, b, p) => (memo ??= base(s, b, p)) }
  const poll = await pollExternalSource<IdxLeadActivityRow>(svc, { brokerageId: a.brokerageId, provider: "idxbroker", derivedFrom: derivedSource("connected_idx_event", "idx_broker"), subject: { type: "contact", id: a.contactId } }, () => a.idx.fetchLeadActivity(a.email), memoDeps)
  if (poll.status !== "fetched") {
    const reason = poll.status === "pending_retry" ? `idx_unavailable_pending_retry (attempt ${poll.attempts} of ${EXTERNAL_POLL_MAX_ATTEMPTS}): ${poll.error}`
      : poll.status === "retry_exhausted" ? `idx_retry_exhausted after ${poll.attempts} attempts — held, not "no activity"`
      : poll.status === "no_activity" ? "no_idx_activity_found"
      : "reason" in poll ? `${poll.status}: ${poll.reason}` : "detail" in poll ? `${poll.status}: ${poll.detail}` : String((poll as { status: string }).status)
    return { synced: false, reason, ...empty, retracted: poll.status === "integration_not_connected" ? poll.retracted : 0, poll: poll.status }
  }
  const tally = { ...empty }
  let lastRefusal: string | null = null
  for (const act of poll.items) {
    const kind = idxActivityKind(act.type)
    if (!kind) { lastRefusal = `unrecognized_idx_activity: the IDX account reported "${String(act.type ?? "no type")}", which is not a saved listing — not recorded as one`; continue }
    const r = await trackExternalActivity(svc, {
      family: "connected_idx_event", provider: "idx_broker", sourceRecordId: act.id ?? null, observedAt: act.timestamp ?? null,
      activity: { kind, propertyAddress: act.address ?? null, mlsNumber: act.mlsID ?? null, details: { listPrice: act.listPrice ?? null, bedrooms: act.bedrooms ?? null, bathrooms: act.bathrooms ?? null, sqft: act.sqft ?? null, propType: act.propType ?? null } },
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

// ── the scheduled sweep (wave 160, F7) ──────────────────────────────────────────────────────────────────────────────────

/** Contacts polled per tenant per run; the window rotates by day, so a larger book is covered over several days. */
export const IDX_SWEEP_CONTACTS_PER_TENANT = 100

export interface IdxSweepResult { tenants: number; notConnected: number; polled: number; admitted: number; retracted: number; escalated: number }

/**
 * The scheduled door to syncConnectedIdxActivity (it had only a manual caller). Caller: app/api/cron/intent-campaign
 * ?phase=idx-activity. A tenant with no IDX account of its own is counted "not connected" and nothing is fetched. An
 * unreadable read or an unreachable provider stops that tenant and files an exception — never read as "no activity".
 * Idempotent: one poll per (tenant, contact, UTC day) and one admission per evidence digest, both on the action ledger.
 */
export async function sweepConnectedIdxActivity(
  svc: Svc,
  brokerageIds: string[],
  deps: ExternalActivityDeps & { idxFor?: (brokerageId: string) => Promise<{ fetchLeadActivity: (email: string) => ReturnType<PollFetch<IdxLeadActivityRow>> }> } = {},
): Promise<IdxSweepResult> {
  const now = deps.now ?? new Date()
  const totals: IdxSweepResult = { tenants: 0, notConnected: 0, polled: 0, admitted: 0, retracted: 0, escalated: 0 }
  const escalate = async (brokerageId: string, reason: string) => {
    totals.escalated++
    const { recordSelfHeal } = await import("@/lib/kernel/self-heal-ledger")
    await recordSelfHeal(svc, { brokerageId, domain: "data_flow", subject: `idx_activity_sync:${brokerageId}`, action: "none", outcome: "escalated", detail: { reason } })
  }
  for (const brokerageId of brokerageIds) {
    totals.tenants++
    try {
      const refusal = integrationRefusal(await (deps.integrationStatus ?? defaultIntegrationStatus)(svc, brokerageId, "idxbroker"))
      if (refusal) {
        if (refusal.retry) { await escalate(brokerageId, `could not check: ${refusal.reason}`); continue }
        totals.notConnected++
        if (refusal.code === "integration_not_connected") {
          const r = await retractDerivedSignals(svc, brokerageId, derivedSource("connected_idx_event", "idx_broker"))
          if (r.ok) totals.retracted += r.retracted
          else await escalate(brokerageId, r.error)
        }
        continue
      }
      const contacts = () => svc.from("contacts").select("id, email", { count: "exact" }).eq("brokerage_id", brokerageId).is("deleted_at", null).is("opted_out_at", null).not("email", "is", null).order("id")
      const head = await contacts().range(0, 0)
      if (head.error) { await escalate(brokerageId, `could not check: contacts read refused (${head.error.message})`); continue }
      const pages = Math.max(1, Math.ceil((head.count ?? 0) / IDX_SWEEP_CONTACTS_PER_TENANT))
      const from = (Math.floor(now.getTime() / DAY_MS) % pages) * IDX_SWEEP_CONTACTS_PER_TENANT
      const { data, error } = await contacts().range(from, from + IDX_SWEEP_CONTACTS_PER_TENANT - 1)
      if (error) { await escalate(brokerageId, `could not check: contacts read refused (${error.message})`); continue }
      const idx = deps.idxFor ? await deps.idxFor(brokerageId) : await (await import("@/lib/idxbroker-client")).IDXBrokerClient.forBrokerage(brokerageId)
      for (const c of (data ?? []) as Array<{ id: string; email: string }>) {
        const r = await syncConnectedIdxActivity(svc, { brokerageId, contactId: c.id, email: c.email, idx }, deps)
        totals.polled++
        totals.admitted += r.admitted
        totals.retracted += r.retracted
        if (r.poll === "pending_retry" || r.poll === "retry_exhausted" || r.poll === "integration_unreadable" || r.poll === "refused") {
          await escalate(brokerageId, r.reason ?? r.poll)
          break // the provider or the ledger is not answering: the next contact would only repeat it
        }
      }
    } catch (e) {
      await escalate(brokerageId, e instanceof Error ? e.message : String(e))
    }
  }
  return totals
}

// ── privacy: every person-level row this source chain derives ───────────────────────────────────────────────────────────

/**
 * The subject's rows, per table, and how each is keyed. external_behavior and the visitor tables are covered by
 * lib/privacy/visitor-data-erasure.ts (not repeated). contacts.metadata (the context spine / contact memory) is nulled by the
 * contact anonymization itself (lib/privacy/contact-pii-redaction.ts CONTACT_PII_NULL_COLUMNS "metadata").
 *   lead_idx_property_interactions — the IDX activity this entry admits (contact_id);
 *   signal_reactivations           — what the responder derived from it, acted or not (contact_id / the subject's lead ids);
 *   movement_signals               — PERSON-subject C9 records (contact_id / lead_id); property / territory rows stay;
 *   unified_lead_profile           — the intent / confidence summary scored from these signals (contact_id / lead ids).
 */
const SUBJECT_TABLES = ["lead_idx_property_interactions", "signal_reactivations", "movement_signals", "unified_lead_profile"] as const
type SubjectTable = (typeof SUBJECT_TABLES)[number]
const LEAD_KEYED: ReadonlySet<SubjectTable> = new Set(["signal_reactivations", "movement_signals", "unified_lead_profile"])

async function subjectRows(svc: Svc, brokerageId: string, contactIds: string[]): Promise<{ ok: true; rows: Record<SubjectTable, Array<Record<string, unknown> & { id: string }>> } | { ok: false; error: string }> {
  const rows = Object.fromEntries(SUBJECT_TABLES.map((t) => [t, []])) as unknown as Record<SubjectTable, Array<Record<string, unknown> & { id: string }>>
  const { data: leads, error: lErr } = await svc.from("leads").select("id").eq("brokerage_id", brokerageId).in("contact_id", contactIds)
  if (lErr) return { ok: false, error: `leads read refused: ${lErr.message ?? "refused"}` }
  const leadIds = ((leads ?? []) as Array<{ id: string }>).map((l) => l.id)
  for (const t of SUBJECT_TABLES) {
    const seen = new Set<string>()
    const reads: Array<["contact_id" | "lead_id", string[]]> = [["contact_id", contactIds], ...(LEAD_KEYED.has(t) && leadIds.length ? [["lead_id", leadIds] as ["lead_id", string[]]] : [])]
    for (const [col, ids] of reads) {
      const { data, error } = await svc.from(t).select("*").eq("brokerage_id", brokerageId).in(col, ids)
      if (error) return { ok: false, error: `${t} read refused: ${error.message ?? "refused"}` }
      for (const r of (data ?? []) as Array<Record<string, unknown> & { id: string }>) {
        if (t === "movement_signals" && r.subject_type !== "contact" && r.subject_type !== "lead") continue // property / territory rows stay
        if (!seen.has(r.id)) { seen.add(r.id); rows[t].push(r) }
      }
    }
  }
  return { ok: true, rows }
}

/** RIGHT TO KNOW — the subject's source-derived rows in this tenant (a refused read fails closed). */
export async function collectExternalActivityForSubject(svc: Svc, a: { brokerageId: string; contactIds: string[] }): Promise<{ ok: true; rows: Record<string, unknown[]> } | { ok: false; error: string }> {
  const ids = [...new Set(a.contactIds.filter(Boolean))]
  if (!a.brokerageId) return { ok: false, error: "no tenant — nothing read" }
  if (ids.length === 0) return { ok: true, rows: Object.fromEntries(SUBJECT_TABLES.map((t) => [t, []])) }
  const found = await subjectRows(svc, a.brokerageId, ids)
  return found.ok ? { ok: true, rows: found.rows } : found
}

/**
 * RIGHT TO DELETE — deletes exactly the subject's rows inside the tenant. Every delete is `.select('id')`ed and COUNTED against
 * what was found: a delete that matches fewer rows than it should (a delete that matches nothing also resolves — CLAUDE.md §3)
 * fails the erasure closed. A movement row's watcher pointer (movement_source_items.last_signal_id) is cleared first.
 */
export async function eraseExternalActivityForSubject(svc: Svc, a: { brokerageId: string; contactIds: string[] }): Promise<{ ok: true; deleted: Record<string, number> } | { ok: false; error: string }> {
  const ids = [...new Set(a.contactIds.filter(Boolean))]
  const deleted: Record<string, number> = Object.fromEntries(SUBJECT_TABLES.map((t) => [t, 0]))
  if (!a.brokerageId) return { ok: false, error: "no tenant — nothing erased" }
  if (ids.length === 0) return { ok: true, deleted }
  const found = await subjectRows(svc, a.brokerageId, ids)
  if (!found.ok) return found
  const mvIds = found.rows.movement_signals.map((r) => r.id)
  if (mvIds.length > 0) {
    const { error } = await svc.from("movement_source_items").update({ last_signal_id: null }).eq("brokerage_id", a.brokerageId).in("last_signal_id", mvIds).select("id")
    if (error && !/42P01|PGRST205|does not exist/i.test(`${error.code ?? ""} ${error.message ?? ""}`)) return { ok: false, error: `movement_source_items pointer clear refused: ${error.message}` }
  }
  for (const t of SUBJECT_TABLES) {
    const rowIds = found.rows[t].map((r) => r.id)
    if (rowIds.length === 0) continue
    const { data, error } = await svc.from(t).delete().eq("brokerage_id", a.brokerageId).in("id", rowIds).select("id")
    if (error) return { ok: false, error: `${t} delete refused: ${error.message ?? "refused"}` }
    const n = ((data ?? []) as unknown[]).length
    if (n !== rowIds.length) return { ok: false, error: `${t} delete matched ${n} of ${rowIds.length} row(s) — the erasure is incomplete and was not marked done` }
    deleted[t] = n
  }
  return { ok: true, deleted }
}
